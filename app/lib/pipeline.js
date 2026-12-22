// 导入 PDF 与生成中英切换页的完整流程。界面只调这里的 importPdf / generate。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const python = require('./python');
const crossref = require('./crossref');
const refs = require('./refs');
const metrics = require('./metrics');
const { translate, ENGINE_NAMES } = require('./translate');
const { build, translationUnits } = require('./build-html');
const workflow = require('./ai/workflow');
const { classify } = require('./classify');
const { pangu } = require('./translate');
const { aiFrontMeta, aiJournalInfo, buildFrontHtml } = require('./frontpage');
const { annotate } = require('./annotate');
const buildAnnotated = require('./build-annotated');
const proof = require('./proofread');

const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

function safeName(s, max = 60) {
  return String(s || '').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() || 'paper';
}

function lastName(full) {
  const parts = String(full || '').trim().split(/\s+/);
  return parts[parts.length - 1] || '';
}

class Pipeline {
  /** @param ctx {library, settings, emit(event, payload)} */
  constructor(ctx) {
    this.ctx = ctx;
    this.queue = Promise.resolve();
    // 上次退出时还在解析首页的：标成失败，界面上可以重试
    try { for (const p of ctx.library.list()) if (p.frontState === 'parsing') ctx.library.update(p.id, { frontState: 'failed', frontMsg: '' }); } catch (_) {}
  }
  get lib() { return this.ctx.library; }
  get set() { return this.ctx.settings; }

  progress(id, stage, pct, message) {
    this.ctx.emit('job', { id, stage, pct, message });
  }

  pythonPath() {
    const d = python.detect(this.set.get('pythonPath'));
    if (!d.ready) throw new Error(d.message);
    return d.python;
  }

  // ------------------------------------------------------------------ 导入
  async importPdf(src, opts = {}) {
    const lib = this.lib;
    const id = lib.newId();
    const tmpFolder = '_importing_' + id;
    const dir = path.join(lib.dir, tmpFolder);
    fs.mkdirSync(dir, { recursive: true });
    const pdf = path.join(dir, 'paper.pdf');
    fs.copyFileSync(src, pdf);
    this.progress(id, 'import', 5, '读取首页：' + path.basename(src));

    // ① 只读首页：截图（给 AI 看、解析期间先显示）+ 文字。不解析全文
    let ex;
    try {
      ex = await python.frontPage(this.pythonPath(), pdf, dir);
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw new Error('PDF 首页读取失败：' + e.message);
    }
    const m = ex.meta;
    const dup0 = lib.findByDoi(m.doi);
    if (dup0) {
      fs.rmSync(dir, { recursive: true, force: true });
      this.progress(id, 'import', 100, '已在库中：' + dup0.title);
      return { duplicate: true, paper: dup0 };
    }

    // ② 先放进文献库：界面马上能看到首页原图和“AI 正在解析”，解析完再换成整理好的 HTML
    const useAi = this.set.get('aiFrontPage') !== false && !!(this.ctx.ai && this.ctx.ai.pickOrder().length);
    lib.add({
      id, folder: tmpFolder, pdfName: path.basename(src), lang: m.lang === 'zh' ? 'zh' : 'en',
      title: m.title || path.basename(src, '.pdf'), titleZh: '', titleEn: '', authors: m.authors || [], affiliations: [],
      year: m.year || '', journal: '', journalShort: '', volume: '', issue: '', pages: '', doi: m.doi || '', type: '', school: '',
      abstract: m.abstract || '', abstractEn: '', abstractZh: '', keywords: m.keywords || [], method: '',
      cover: ex.thumb || '', frontImg: ex.page || ex.thumb || '', front: '',
      frontState: useAi ? 'parsing' : 'rules', frontMsg: '', frontBy: '',
      nPages: m.pages, tags: [], projects: opts.projectId ? [opts.projectId] : [],
      status: 'new', html: '', engine: '', added: Date.now(), lastRead: 0, readPct: 0, metrics: null,
    });
    this.changed();
    this.ctx.emit('front-start', { id, open: !!opts.open });
    const setMsg = (msg, pct) => { lib.update(id, { frontMsg: msg }); this.changed(); this.progress(id, 'import', pct, (useAi && pct < 45 ? 'AI 正在解析首页：' : '') + msg); };

    // ③ 本地抽图（不经过 AI，几秒钟）：挑出框架/结构图做卡片封面，顺便数出段落、图、表
    let full = null;
    try {
      setMsg(useAi ? '先抽取论文里的图' : '抽取论文主图', 12);
      full = await python.extract(this.pythonPath(), pdf, dir);
    } catch (_) { /* 抽不出图就先用首页缩略图 */ }

    // ④ AI 解析首页：先判断中文/英文，再抽题录、整理首页正文（英文附中文意译）
    let am = null;
    if (useAi) {
      setMsg('判断中文还是英文、抽题录、整理正文' + (m.lang === 'zh' ? '' : '并翻译'), 25);
      const figures = full ? full.blocks.filter(b => b.type === 'fig' && b.caption).map(b => ({ n: b.n, caption: b.caption, file: b.file })) : [];
      const img = ex.page && path.join(dir, ex.page);
      try {
        am = await aiFrontMeta(this.ctx.ai, ex, { figures, images: img && fs.existsSync(img) ? [img] : null });
      } catch (e) {
        this.progress(id, 'import', 35, 'AI 解析首页没成功，改用规则识别：' + e.message.slice(0, 80));
        lib.update(id, { frontError: e.message.slice(0, 300) });
      }
    }
    const pick = (...v) => v.find(x => x && (!Array.isArray(x) || x.length)) || '';
    const zh = am ? am.lang === 'zh' : m.lang === 'zh';   // 中文文献：不翻译，题名/作者以原文为准

    // ⑤ 元数据：DOI → Crossref；没有 DOI 就按标题搜（Crossref 查到的为准）
    setMsg('查询题录信息（Crossref）', 45);
    let cr = null;
    const doi0 = pick(m.doi, am && am.doi);
    try {
      // 中文文献按英文题名查（Crossref 没有中文题名索引），没有英文题名就只按 DOI
      cr = doi0 ? await crossref.byDoi(doi0) : zh ? (am && am.titleEn ? await crossref.byTitle(am.titleEn) : null) : await crossref.byTitle(pick(am && am.title, m.title));
    } catch (_) { /* 离线也能导入 */ }

    const dupDoi = pick(cr && cr.doi, doi0);
    const dup = dupDoi && lib.list().find(q => q.id !== id && (q.doi || '').toLowerCase() === dupDoi.toLowerCase());
    if (dup) {
      lib.remove(id, true);
      this.changed();
      this.progress(id, 'import', 100, '已在库中：' + dup.title);
      return { duplicate: true, paper: dup };
    }

    // 中文文献：Crossref 只补卷期页和 DOI，不覆盖中文题名、作者、刊名
    const C = zh ? {} : (cr || {});
    const patch = {
      lang: zh ? 'zh' : 'en',
      title: pick(C.title, am && am.title, m.title, path.basename(src, '.pdf')),
      titleZh: zh ? '' : (am && am.titleZh) || '',
      titleEn: zh ? (am && am.titleEn) || (cr && cr.title) || '' : '',
      authors: pick(C.authors, am && am.authors, m.authors) || [],
      affiliations: (am && am.affiliations) || [],
      year: pick(C.year, am && am.year, m.year, cr && cr.year),
      journal: pick(C.journal, am && am.journal, cr && cr.journal),
      journalShort: (C.journalShort) || '',
      volume: pick(cr && cr.volume, am && am.volume), issue: pick(cr && cr.issue, am && am.issue), pages: pick(cr && cr.pages, am && am.pages),
      doi: pick(cr && cr.doi, doi0),
      type: (C.type) || (am && am.docType === 'thesis' ? 'thesis' : am && am.docType === 'conference' ? 'proceedings-article' : ''),
      school: (am && am.school) || '', fund: (am && am.fund) || '',
      abstract: pick(am && am.abstract, m.abstract, cr && cr.abstractCrossref),
      abstractEn: '',
      abstractZh: zh ? pick(am && am.abstract, m.abstract) : (am && am.abstractZh) || '',
      keywords: pick(am && am.keywords, m.keywords) || [],
      keywordsZh: (am && am.keywordsZh) || [],
      method: (am && am.method) || '',
      cover: ((am && am.coverFig && full && (full.blocks.find(b => b.type === 'fig' && String(b.n) === am.coverFig) || {}).file)) || (full && full.cover) || ex.thumb || '',
      frontBy: am ? `AI：${am.provider}${am.sawImage ? '，看了首页截图' : ''}` : '规则识别',
      frontState: am ? 'done' : (useAi ? 'failed' : 'rules'), frontMsg: '', frontV: 2,
      nPara: full ? full.meta.n_para : null, nFig: full ? full.meta.n_fig : null, nTable: full ? full.meta.n_table : null,
      tags: am && am.method ? [am.method] : [],   // AI 给的方法类别，作为卡片上的小标签
    };

    // 文件夹改成可读名字：2024_Cui_A Frequency Domain Approach…
    const nice = safeName(`${patch.year || 'n.d.'}_${lastName(patch.authors[0]) || 'Unknown'}_${patch.title}`, 70);
    let folder = nice, k = 2;
    while (fs.existsSync(path.join(lib.dir, folder))) folder = `${nice}_${k++}`;
    fs.renameSync(dir, path.join(lib.dir, folder));
    patch.folder = folder;
    patch.metrics = this.journalMetricsCached(patch);
    lib.update(id, patch);
    if (cr) refs.save(lib, id, cr.references);   // 参考文献列表，文献星云图连线用
    if (am) { try { fs.writeFileSync(path.join(lib.dir, folder, 'front-ai.json'), JSON.stringify({ body: am.body, provider: am.provider }, null, 1)); } catch (_) {} }
    if (patch.tags.length) lib.setPaperTags(id, patch.tags);   // 新标签登记颜色
    this.writeFront(id);
    this.changed();
    this.progress(id, 'import', 60, am ? '首页已整理好' : '已加入文献库');

    // ⑥ 期刊信息：先看本地缓存，再查 easyScholar（填了 Key 时），都没有就让 AI 给参考信息
    if (!patch.metrics && patch.journal) {
      this.progress(id, 'import', 65, '联网查期刊信息：' + patch.journal);
      try {
        if (this.set.get('easyScholarKey')) await this.lookupMetrics(id);
        else if (useAi) {
          const jm = await aiJournalInfo(this.ctx.ai, patch.journal, { lang: patch.lang, issn: cr && cr.issn });
          if (jm) this.applyMetrics(patch.journal, jm);
        }
        this.writeFront(id);
        this.changed();
      } catch (_) { /* 查不到不影响导入 */ }
    }

    // ⑦ 按首页信息（题名、关键词、期刊、摘要）自动归到“领域 → 课题”，归不了的留在“其他”（没有项目）。
    //    导入时已指定课题的不动；设置里关掉“导入时自动归类”且不是拖进文献夹的，也不动
    if (!opts.projectId && !opts.noClassify && (opts.autoClassify || this.set.get('classifyOnImport') !== false)) {
      this.progress(id, 'import', 75, '自动归类');
      try {
        const { project } = await this.classifyPaper(id, { areaId: opts.areaId });
        this.progress(id, 'import', 78, project ? `归到“${project.name}”` : '没找到合适的课题，放进“其他”');
      } catch (e) { this.progress(id, 'import', 78, '自动归类失败，放进“其他”：' + e.message.slice(0, 80)); }
    }

    // ⑧ AI 没解析成功时，用翻译引擎补译标题和摘要（卡片翻面要用）
    const cur = lib.get(id);
    if (!zh && !cur.titleZh && this.set.get('translateAbstractOnImport') && this.set.get('engine') !== 'none') {
      this.progress(id, 'import', 80, '翻译标题和摘要');
      try {
        const [tz, az] = await translate([cur.title, cur.abstract || ' '], {
          engine: this.set.get('engine'), settings: this.set.all(), context: cur.title, ai: this.ctx.ai,
        });
        lib.update(id, { titleZh: tz, abstractZh: cur.abstract ? az : '' });
        this.writeFront(id);
      } catch (e) {
        this.progress(id, 'import', 90, '摘要翻译失败（不影响导入）：' + e.message);
      }
    }
    this.changed();
    this.progress(id, 'import', 100, '导入完成');
    return { paper: lib.get(id) };
  }

  changed() { if (this.ctx.changed) this.ctx.changed(); }

  /** 自动归类一篇论文：归到最像的课题（替换原来的课题）；归不了就清空课题，放进“其他” */
  async classifyPaper(id, { areaId } = {}) {
    const lib = this.lib;
    const c = await classify(this.ctx, lib.get(id), { areaId });
    lib.update(id, { classified: { ...c, at: Date.now() }, projects: c.projectId ? [c.projectId] : [] });
    this.changed();
    const project = c.projectId && lib.snapshot().projects.find(x => x.id === c.projectId);
    return { ...c, project: project ? { id: project.id, name: project.name } : null };
  }

  /** 写首页 HTML（front.html）：题录 + 摘要 + AI 整理的首页正文（front-ai.json） */
  writeFront(id) {
    const p = this.lib.get(id);
    try {
      let page = null;
      try { page = JSON.parse(fs.readFileSync(path.join(this.lib.paperDir(p), 'front-ai.json'), 'utf8')); } catch (_) {}
      fs.writeFileSync(path.join(this.lib.paperDir(p), 'front.html'), buildFrontHtml(p, page));
      if (p.front !== 'front.html') this.lib.update(id, { front: 'front.html' });
    } catch (_) { /* 写不了不影响导入 */ }
  }

  /** 期刊信息写进缓存，同一期刊的论文一起更新 */
  applyMetrics(journal, m) {
    this.lib.setJournal(journal, m);
    for (const q of this.lib.list()) {
      if (this.lib.journalKey(q.journal) === this.lib.journalKey(journal)) this.lib.update(q.id, { metrics: { ...m } });
    }
  }

  /** 重新让 AI 解析首页（解析失败、或旧版导入的论文想要首页 HTML 时用） */
  async reparseFront(id) {
    const lib = this.lib;
    let p = lib.get(id);
    if (!p) throw new Error('文献不存在');
    const dir = lib.paperDir(p);
    const ex = await python.frontPage(this.pythonPath(), path.join(dir, 'paper.pdf'), dir);
    lib.update(id, { frontState: 'parsing', frontMsg: '', frontImg: ex.page || ex.thumb || p.frontImg || '' });
    this.changed();
    // 还没抽过图（比如导入时抽图失败）：先抽一次，好让 AI 挑封面
    let full = null;
    try { full = JSON.parse(fs.readFileSync(path.join(dir, 'extract.json'), 'utf8')); } catch (_) {}
    if (!full) { try { full = await python.extract(this.pythonPath(), path.join(dir, 'paper.pdf'), dir); } catch (_) {} }
    try {
      const img = ex.page && path.join(dir, ex.page);
      const figures = full ? full.blocks.filter(b => b.type === 'fig' && b.caption).map(b => ({ n: b.n, caption: b.caption, file: b.file })) : [];
      const am = await aiFrontMeta(this.ctx.ai, ex, { figures, images: img && fs.existsSync(img) ? [img] : null });
      if (!am) throw new Error('没检测到可用的 AI 工具');
      p = lib.get(id);
      const zh = am.lang === 'zh';
      const keep = (v, old) => (v && (!Array.isArray(v) || v.length) ? v : old);
      lib.update(id, {
        lang: am.lang,
        titleZh: zh ? '' : keep(am.titleZh, p.titleZh), titleEn: zh ? keep(am.titleEn, p.titleEn) : '',
        abstract: keep(p.abstract, am.abstract), abstractZh: zh ? keep(p.abstract, am.abstract) : keep(am.abstractZh, p.abstractZh),
        keywords: keep(p.keywords, am.keywords), keywordsZh: am.keywordsZh || [],
        affiliations: keep(am.affiliations, p.affiliations || []), fund: am.fund || p.fund || '',
        journal: p.journal || am.journal, year: p.year || am.year,
        volume: p.volume || am.volume, issue: p.issue || am.issue, pages: p.pages || am.pages,
        frontBy: `AI：${am.provider}${am.sawImage ? '，看了首页截图' : ''}`, frontState: 'done', frontMsg: '', frontV: 2, frontError: '',
        ...(full ? { nPara: full.meta.n_para, nFig: full.meta.n_fig, nTable: full.meta.n_table } : {}),
      });
      // 封面还是首页截图时，换成 AI 挑的代表图（框架/结构/流程图），挑不出就用规则挑的
      const coverFile = full && ((am.coverFig && (full.blocks.find(b => b.type === 'fig' && String(b.n) === am.coverFig) || {}).file) || full.cover);
      if (coverFile && (!p.cover || /^front/.test(p.cover))) lib.update(id, { cover: coverFile });
      fs.writeFileSync(path.join(dir, 'front-ai.json'), JSON.stringify({ body: am.body, provider: am.provider }, null, 1));
      p = lib.get(id);
      if ((!p.metrics || (p.metrics.ai && !p.metrics.web)) && p.journal && !this.set.get('easyScholarKey')) {
        try { const jm = await aiJournalInfo(this.ctx.ai, p.journal, { lang: p.lang }); if (jm) this.applyMetrics(p.journal, jm); } catch (_) {}
      }
    } catch (e) {
      lib.update(id, { frontState: 'failed', frontMsg: '', frontError: e.message.slice(0, 300) });
      this.changed();
      throw e;
    }
    this.writeFront(id);
    this.changed();
    return lib.get(id);
  }

  journalMetricsCached(paper) {
    const j = this.lib.getJournal(paper.journal);
    if (j && j.ai && !j.web) return null;   // 早先 AI 凭记忆给的不算，重新联网查
    return j ? { ...j } : null;
  }

  async lookupMetrics(id) {
    const p = this.lib.get(id);
    let m;
    if (this.set.get('easyScholarKey')) m = await metrics.lookup(p.journal, this.set.get('easyScholarKey'));
    else {
      // 没有 easyScholar Key：让 Claude Code / Codex 联网搜索，查不到就不显示
      m = await aiJournalInfo(this.ctx.ai, p.journal, { lang: p.lang });
      if (!m) throw new Error('联网没查到这本期刊的收录和分区信息');
    }
    this.applyMetrics(p.journal, m);
    try { this.writeFront(id); } catch (_) {}
    return m;
  }

  // ------------------------------------------------------------------ 生成
  generate(id, opts = {}) {
    // 排队：一次只生成一篇，避免翻译接口限流
    const job = this.queue.then(() => this._generate(id, opts));
    this.queue = job.catch(() => {});
    return job;
  }

  // ------------------------------------------------------------------ AI 批注
  annotatePaper(id, opts = {}) {
    const job = this.queue.then(() => this._annotate(id, opts));
    this.queue = job.catch(() => {});
    return job;
  }

  async _annotate(id, opts) {
    const lib = this.lib;
    const p = lib.get(id);
    if (!p) throw new Error('文献不存在');
    if (p.status !== 'ready') throw new Error('请先点“AI 翻译全文”，再做 AI 批注');
    const dir = lib.paperDir(p);
    const prog = (pct, msg) => this.progress(id, 'annotate', pct, 'AI 批注 ' + msg);
    try {
      prog(2, '准备');
      const ex = proof.loadExtract(dir);   // 带上 MinerU 的 AI 校对结果，和翻译时用的一致
      // 中文意译：用整理全文时的翻译缓存
      let cache = {};
      try { cache = JSON.parse(fs.readFileSync(path.join(dir, 'translation.json'), 'utf8')); } catch (_) {}
      const mem = cache[p.engine] || Object.values(cache)[0] || {};
      const tr = {};
      for (const u of translationUnits(ex, p)) { const z = mem[sha(u.en)]; if (z != null) tr[u.key] = z; }

      const annFile = path.join(dir, 'annotation.json');
      let cached = null;
      if (!opts.redo) { try { cached = JSON.parse(fs.readFileSync(annFile, 'utf8')); } catch (_) {} }
      const ann = await annotate(this.ctx.ai, ex, p, {
        cache: cached, provider: opts.provider,
        save: (a) => fs.writeFileSync(annFile, JSON.stringify(a, null, 1)),
        onProgress: prog,
      });
      prog(95, '③ 拼装双栏批注页');
      const html = buildAnnotated.build({ dir, ex, tr, ann, paper: p });
      const file = safeName(p.titleZh || p.title, 30) + '_AI批注.html';
      if (p.annotatedBy && p.annotated && p.annotated !== file && fs.existsSync(path.join(dir, p.annotated))) fs.rmSync(path.join(dir, p.annotated));
      fs.writeFileSync(path.join(dir, file), html);
      lib.update(id, { annotated: file, annotatedBy: 'AI：' + (ann.providers || []).join('、'), annotatedAt: Date.now() });
      this.progress(id, 'annotate', 100, 'AI 批注完成');
      return lib.get(id);
    } catch (e) {
      this.progress(id, 'annotate', -1, 'AI 批注失败：' + e.message);
      throw e;
    }
  }

  async _generate(id, opts) {
    const lib = this.lib;
    const p = lib.get(id);
    if (!p) throw new Error('文献不存在');
    const dir = lib.paperDir(p);
    const engine = opts.engine || this.set.get('engine');
    lib.update(id, { status: 'generating' });
    this.progress(id, 'generate', 2, '准备');
    try {
      const exFile = path.join(dir, 'extract.json');
      const readEx = () => { try { return JSON.parse(fs.readFileSync(exFile, 'utf8')); } catch (_) { return null; } };
      let ex = readEx();
      // 解析引擎：auto = 装了 MinerU 就用它，没装用 PyMuPDF
      const parser = opts.parser || this.set.get('parser') || 'auto';
      const wantMinerU = parser === 'mineru' || (parser === 'auto' && !!python.mineruPython(this.set.get('mineruPython')));
      if (wantMinerU && (opts.reextract || !ex || (ex.meta && ex.meta.parser) !== 'mineru')) {
        const mpy = python.mineruPython(this.set.get('mineruPython'));
        if (!mpy) {
          if (parser === 'mineru') this.progress(id, 'generate', 5, '没找到 MinerU 环境，改用 PyMuPDF 解析');
        } else {
          this.progress(id, 'generate', 4, 'MinerU 本地解析中（每页数秒，首次加载模型较慢）');
          try {
            ex = await python.extractMinerU(mpy, path.join(dir, 'paper.pdf'), dir, { force: !!opts.reextract });
          } catch (e) {
            this.progress(id, 'generate', 6, 'MinerU 解析失败，改用 PyMuPDF：' + e.message.split('\n').pop());
            ex = null;
          }
        }
      }
      if (!ex || (opts.reextract && !(ex.meta && ex.meta.parser === 'mineru' && wantMinerU))) {
        this.progress(id, 'generate', 5, '重新解析 PDF');
        await python.extract(this.pythonPath(), path.join(dir, 'paper.pdf'), dir);
        ex = readEx();
      }
      // MinerU 结果交给 AI 校对：断段、页眉页脚、断词；能看图的工具再对照截图核对公式和表格
      let proofInfo = null;
      if (proof.wanted(ex) && this.set.get('aiProofread') !== false) {
        try {
          const r = await proof.proofread(this.ctx.ai, ex, dir, {
            provider: opts.provider, title: p.title, redo: !!opts.reproof,
            onProgress: (pct, msg) => this.progress(id, 'generate', 6 + Math.round(pct * 0.03), 'AI 校对解析结果：' + msg),
          });
          ex = r.ex;
          proofInfo = r.pr.summary;
          this.progress(id, 'generate', 9, 'AI 校对解析结果：' + proof.summaryText(proofInfo));
        } catch (e) {
          this.progress(id, 'generate', 9, 'AI 校对没做成（不影响翻译）：' + e.message.slice(0, 120));
        }
      } else {
        ex = proof.loadExtract(dir);       // 关了校对：仍沿用以前做过的校对结果
      }
      // 导入时只扫了首页：全文解析后补上图表数和封面（框架图优先）
      const upd = { ...(proofInfo ? { proofread: proofInfo } : {}), nPara: ex.meta.n_para ?? p.nPara, nFig: ex.meta.n_fig ?? p.nFig, nTable: ex.meta.n_table ?? p.nTable };
      if (ex.cover && (!p.cover || p.cover === 'front.jpg')) upd.cover = ex.cover;
      lib.update(id, upd);
      const units = translationUnits(ex, p);
      const isAi = engine === 'ai' && p.lang !== 'zh';   // 中文论文不调 AI 做术语表/校对
      const used = new Set();                       // AI 流程实际用到的工具
      const onInfo = (r) => { if (r && r.providerName) used.add(r.providerName); };

      // 翻译缓存：translation.json = { "<engine>": { "<sha(英文)>": "中文" } }
      const cacheFile = path.join(dir, 'translation.json');
      let cache = {};
      try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (_) {}
      if (opts.retranslate) cache[engine] = {};
      const mem = cache[engine] = cache[engine] || {};
      // 中文文献不用翻译：“译文”就是原文，直接拼成阅读版（之后照样能做 AI 批注）
      const isZh = p.lang === 'zh';
      if (isZh) units.forEach(u => { mem[sha(u.en)] = u.en; });
      const todo = units.filter(u => mem[sha(u.en)] == null);

      // ② 术语表（只在 AI 流程里做；结果存 glossary.json，可手改）
      let glossary = null;
      if (isAi && this.set.get('aiGlossary') !== false && todo.length) {
        const gFile = path.join(dir, 'glossary.json');
        try { if (!opts.retranslate) glossary = JSON.parse(fs.readFileSync(gFile, 'utf8')); } catch (_) {}
        if (!glossary) {
          this.progress(id, 'generate', 8, 'AI 流程 ② 术语表：通读标题、摘要和开头，统一术语译法');
          try {
            glossary = await workflow.buildGlossary(this.ctx.ai, { title: p.title, units, provider: opts.provider });
            onInfo(glossary);
            fs.writeFileSync(gFile, JSON.stringify(glossary, null, 1));
          } catch (e) {
            this.progress(id, 'generate', 9, '术语表没做成（不影响翻译）：' + e.message.slice(0, 120));
          }
        }
      }

      // ③ 翻译
      let done = units.length - todo.length;
      this.progress(id, 'generate', 10, `${isAi ? 'AI 流程 ③ ' : ''}翻译 ${todo.length} 段（${ENGINE_NAMES[engine] || engine}）`);
      const BATCH = isAi ? 120 : 30;
      for (let i = 0; i < todo.length; i += BATCH) {
        const group = todo.slice(i, i + BATCH);
        const zh = await translate(group.map(u => u.en), {
          engine, settings: this.set.all(), context: p.title, ai: this.ctx.ai, glossary, provider: opts.provider, onInfo,
          onProgress: (n) => {
            done += n;
            this.progress(id, 'generate', 10 + Math.round((isAi ? 72 : 80) * done / units.length), `${isAi ? 'AI 流程 ③ ' : ''}翻译中 ${done}/${units.length}${used.size ? '（' + [...used].join('、') + '）' : ''}`);
          },
        });
        group.forEach((u, k) => { mem[sha(u.en)] = zh[k]; });
        fs.writeFileSync(cacheFile, JSON.stringify(cache));   // 每批都存，断了也不白翻
      }

      // ④ 校对：规则挑出可疑段，只把这些交给 AI
      let reviewInfo = null;
      if (isAi && this.set.get('aiReview') !== false && todo.length) {
        this.progress(id, 'generate', 85, 'AI 流程 ④ 校对：检查数字、图表号、漏译');
        const pairs = todo.map(u => ({ en: u.en, zh: mem[sha(u.en)] }));
        reviewInfo = await workflow.review(this.ctx.ai, pairs, { glossary, provider: opts.provider });
        for (const [i, zh] of Object.entries(reviewInfo.fixed)) mem[sha(todo[+i].en)] = pangu(zh);
        fs.writeFileSync(cacheFile, JSON.stringify(cache));
        this.progress(id, 'generate', 91, `校对完成：检查 ${reviewInfo.checked} 段，可疑 ${reviewInfo.flagged} 段，改了 ${Object.keys(reviewInfo.fixed).length} 段`);
      }
      const tr = {};
      units.forEach(u => { tr[u.key] = mem[sha(u.en)]; });

      this.progress(id, 'generate', 93, isAi ? 'AI 流程 ⑤ 拼装页面' : '拼装页面');
      const titleZh = tr.title || p.titleZh;
      const absIds = [];
      let inAbs = false;
      for (const b of ex.blocks) {
        if (b.type === 'heading' && b.level === 1) inAbs = b.id === 'abs';
        else if (inAbs && b.type === 'para' && !b.kw) absIds.push(b.id);
      }
      const abstractZh = absIds.map(k => tr['p:' + k]).filter(Boolean).join('\n') || p.abstractZh;
      const shortZh = safeName(titleZh, 24);
      const html = build({
        dir, ex, tr,
        paper: { ...p, shortZh, engineName: isZh ? '中文原文（无需翻译）' : isAi && used.size ? `AI 流程（${[...used].join('、')}）` : ENGINE_NAMES[engine] },
      });
      // 旧文件删掉，写新文件
      if (p.html && fs.existsSync(path.join(dir, p.html))) fs.rmSync(path.join(dir, p.html));
      const file = safeName(shortZh, 40) + '_中英切换.html';
      fs.writeFileSync(path.join(dir, file), html);
      const aiInfo = isAi ? { providers: [...used], terms: glossary ? glossary.terms.length : 0, review: reviewInfo && { checked: reviewInfo.checked, flagged: reviewInfo.flagged, fixed: Object.keys(reviewInfo.fixed).length } } : undefined;
      lib.update(id, { status: 'ready', html: file, engine, titleZh: isZh ? (p.titleZh || '') : titleZh, abstractZh: isZh ? (p.abstractZh || abstractZh) : abstractZh, generated: Date.now(), error: '', ...(aiInfo ? { aiInfo } : {}) });
      this.progress(id, 'generate', 100, '生成完成');
      return lib.get(id);
    } catch (e) {
      lib.update(id, { status: p.html ? 'ready' : 'error', error: e.message });
      this.progress(id, 'generate', -1, '生成失败：' + e.message);
      throw e;
    }
  }
}

module.exports = { Pipeline };
