// 导入 PDF 与生成中英切换页的完整流程。界面只调这里的 importPdf / generate。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const python = require('./python');
const crossref = require('./crossref');
const metrics = require('./metrics');
const { translate, ENGINE_NAMES } = require('./translate');
const { build, translationUnits } = require('./build-html');
const workflow = require('./ai/workflow');
const { classify } = require('./classify');
const { pangu } = require('./translate');
const { aiFrontMeta, aiJournalInfo, buildFrontHtml, frontAiOrder } = require('./frontpage');
const { annotate } = require('./annotate');
const buildAnnotated = require('./build-annotated');

/** 期刊信息是否核实过：easyScholar 查的，或联网查到且带来源网页 */
const isVerified = (m) => !!(m && (m.source === 'easyScholar' || m.source === '手动' || (m.web && (m.sources || []).length)));
const metricsSummary = (m) => [m.if && 'IF ' + m.if, m.jcr, m.cas, m.top, m.scie, m.ei && 'EI', m.pku && '北大核心'].filter(Boolean).join(' · ') || '已更新';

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

  /** 题录用的强模型（设置“题录用哪些 AI”里已安装可用的） */
  frontOrder() { return this.set.get('aiFrontPage') === false ? [] : frontAiOrder(this.ctx.ai, this.set.get('frontAi')); }
  /** 用户自己改过的题录指令放在 <userData>/prompts/题录.md */
  userDir() { return this.set.file ? path.dirname(this.set.file) : null; }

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
    // 强模型（Claude Code / Codex / Gemini）一个都用不了时，题录走规则识别 + Crossref，不交给本机小模型
    const order = this.frontOrder();
    const useAi = order.length > 0;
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
        am = await aiFrontMeta(this.ctx.ai, ex, {
          figures, images: img && fs.existsSync(img) ? [img] : null, order, userDir: this.userDir(), figDir: dir,
          onStep: (pid, model) => setMsg(pid === 'body' ? '整理首页正文' + (m.lang === 'zh' ? '' : '并翻译')
            : pid === 'card' ? '挑主图' + (m.lang === 'zh' ? '' : '、把摘要译成学术中文')
            : `抽题录（${pid}${model ? ' · ' + model : ''}，按固定指令，逐项校验）`, pid === 'body' ? 36 : pid === 'card' ? 30 : 25),
        });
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
      method: (am && am.method) || '', coverWhy: (am && am.coverWhy) || '',
      cover: ((am && am.coverFig && full && (full.blocks.find(b => b.type === 'fig' && String(b.n) === am.coverFig) || {}).file)) || (full && full.cover) || ex.thumb || '',
      frontBy: am ? `题录 AI：${am.provider}${am.sawImage ? '，看了首页截图' : ''}${am.bodyProvider && am.bodyProvider !== am.provider.replace(/（.*$/, '') ? `；正文 ${am.bodyProvider}` : ''}` : '规则识别',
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
    if (am) { try { fs.writeFileSync(path.join(lib.dir, folder, 'front-ai.json'), JSON.stringify({ body: am.body, provider: am.provider }, null, 1)); } catch (_) {} }
    if (patch.tags.length) lib.setPaperTags(id, patch.tags);   // 新标签登记颜色
    this.writeFront(id);
    this.changed();
    this.progress(id, 'import', 60, am ? '首页已整理好' : '已加入文献库');

    // ⑥ 期刊信息（影响因子、JCR/中科院分区、Top、SCIE/EI…）：先看本地缓存 → easyScholar（填了 Key 时）
    //    → 没 Key 或 easyScholar 没查到，让强模型联网搜，每项都要有网页来源，没来源的字段不显示
    if (!patch.metrics && patch.journal && (this.set.get('easyScholarKey') || useAi)) {
      this.progress(id, 'import', 65, '联网查期刊信息（影响因子、分区、Top、EI）：' + patch.journal);
      try {
        const jm = await this.lookupMetrics(id, { issn: cr && cr.issn });
        this.progress(id, 'import', 70, '期刊信息：' + metricsSummary(jm));
        this.changed();
      } catch (e) { this.progress(id, 'import', 70, '期刊信息没查到（不影响导入）：' + e.message.slice(0, 80)); }
    }

    // ⑦ 分类：强模型按固定指令 prompts/分类.md，根据题名和摘要定大分类（领域）和小分类（课题）；
    //    已有的不合适时按 AI 建议新建（设置 classifyNew 关掉则放“其他”并记下建议）；没强模型时按关键词。
    //    导入时已指定课题的不动；设置里关掉“导入时自动归类”且不是拖进文献夹的，也不动
    if (!opts.projectId && (opts.autoClassify || this.set.get('classifyOnImport') !== false)) {
      this.progress(id, 'import', 75, 'AI 分类：按题名和摘要定领域和课题');
      try {
        const c = await classify(this.ctx, lib.get(id), { areaId: opts.areaId, order: this.frontOrder(), userDir: this.userDir() });
        lib.update(id, { classified: { ...c, at: Date.now() } });
        if (c.projectId) lib.update(id, { projects: [c.projectId] });
        const pr = c.projectId && lib.snapshot().projects.find(x => x.id === c.projectId);
        const ar = pr && (lib.snapshot().areas || []).find(a => a.id === pr.areaId);
        const how = c.method === 'ai' ? 'AI 判断' : '关键词';
        const isNew = c.created && (c.created.project || c.created.area) ? '，新建' : '';
        this.progress(id, 'import', 78, pr ? `归到“${ar ? ar.name + ' › ' : ''}${pr.name}”（${how}${isNew}）`
          : c.suggest ? `放进“其他”；AI 建议新建“${c.suggest.area ? c.suggest.area + ' › ' : ''}${c.suggest.project}”` : '没找到合适的课题，放进“其他”');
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
    try {
      const img = ex.page && path.join(dir, ex.page);
      const order = frontAiOrder(this.ctx.ai, this.set.get('frontAi'));
      const am = await aiFrontMeta(this.ctx.ai, ex, { images: img && fs.existsSync(img) ? [img] : null, order, userDir: this.userDir() });
      if (!am) throw new Error('没检测到可用的强模型（Claude Code / Codex / Gemini）来抽题录，可在设置“题录用哪些 AI”里调整');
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
        frontBy: `题录 AI：${am.provider}${am.sawImage ? '，看了首页截图' : ''}`, frontState: 'done', frontMsg: '', frontV: 2, frontError: '',
      });
      fs.writeFileSync(path.join(dir, 'front-ai.json'), JSON.stringify({ body: am.body, provider: am.provider }, null, 1));
      p = lib.get(id);
      if ((!p.metrics || !isVerified(p.metrics)) && p.journal) {
        try { await this.lookupMetrics(id); } catch (_) {}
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
    if (j && !isVerified(j)) return null;   // 手填的、早先 AI 凭记忆给的不算，重新联网查
    return j ? { ...j } : null;
  }

  /**
   * 查期刊信息：easyScholar（填了 Key）优先；没 Key 或它没查到 → 强模型联网搜（Claude Code 用 Opus / Codex），
   * 每个字段要有网页来源（见 frontpage.checkJournal）。查不到抛错，界面上就不显示。
   */
  async lookupMetrics(id, { issn } = {}) {
    const p = this.lib.get(id);
    if (!p.journal) throw new Error('这篇文献没有期刊名');
    let m = null, err = null;
    if (this.set.get('easyScholarKey')) {
      try { m = await metrics.lookup(p.journal, this.set.get('easyScholarKey')); } catch (e) { err = e; }
    }
    if (!m) {
      m = await aiJournalInfo(this.ctx.ai, p.journal, { lang: p.lang, issn, order: frontAiOrder(this.ctx.ai, this.set.get('frontAi')) });
      if (!m) throw new Error((err ? err.message + '；' : '') + '联网没查到有网页来源的收录和分区信息');
    }
    this.applyMetrics(p.journal, m);
    try { this.writeFront(id); } catch (_) {}
    return m;
  }

  /**
   * 核对全部期刊：库里每本期刊查一次。默认只查还没核实过的（手填、旧版凭记忆给的）；all=true 全部重查。
   * 返回 { total, updated, failed: [期刊名…] }
   */
  async refreshJournals({ all = false, onProgress } = {}) {
    const byJournal = new Map();
    for (const p of this.lib.list()) {
      if (!p.journal) continue;
      const k = this.lib.journalKey(p.journal);
      if (!byJournal.has(k)) byJournal.set(k, p);
    }
    const todo = [...byJournal.values()].filter(p => all || !isVerified(this.lib.getJournal(p.journal) || p.metrics));
    const out = { total: todo.length, updated: 0, failed: [] };
    for (let i = 0; i < todo.length; i++) {
      if (onProgress) onProgress(i, todo.length, todo[i].journal);
      try { await this.lookupMetrics(todo[i].id); out.updated++; } catch (_) { out.failed.push(todo[i].journal); }
      this.changed();
    }
    return out;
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
      const ex = JSON.parse(fs.readFileSync(path.join(dir, 'extract.json'), 'utf8'));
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
      const wantMinerU = (opts.parser || this.set.get('parser')) === 'mineru';
      if (wantMinerU && (opts.reextract || !ex || (ex.meta && ex.meta.parser) !== 'mineru')) {
        const mpy = python.mineruPython(this.set.get('mineruPython'));
        if (!mpy) {
          this.progress(id, 'generate', 5, '没找到 MinerU 环境，改用 PyMuPDF 解析');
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
      // 导入时只扫了首页：全文解析后补上图表数和封面（框架图优先）
      const upd = { nPara: ex.meta.n_para ?? p.nPara, nFig: ex.meta.n_fig ?? p.nFig, nTable: ex.meta.n_table ?? p.nTable };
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
        courseInfo: this.set.get('courseInfo'),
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
