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
const { aiFrontMeta, buildFrontHtml } = require('./frontpage');
const { annotate } = require('./annotate');
const buildAnnotated = require('./build-annotated');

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
    this.progress(id, 'import', 5, '扫描首页：' + path.basename(src));

    // ① 只扫首页（题目、作者、摘要所在页），不解析全文
    let ex;
    try {
      ex = await python.frontPage(this.pythonPath(), pdf, dir);
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw new Error('PDF 首页解析失败：' + e.message);
    }

    // ①b 本地抽图（不经过 AI，几秒钟）：挑出框架/结构图做卡片封面，顺便数出段落、图、表
    let full = null;
    try {
      this.progress(id, 'import', 15, '抽取论文主图');
      full = await python.extract(this.pythonPath(), pdf, dir);
    } catch (_) { /* 抽不出图就先用首页缩略图 */ }

    // ② 本机 AI 读首页：题录 + 中文标题/摘要（没有 AI 就只用规则抽的）
    let am = null;
    if (this.set.get('aiFrontPage') !== false) {
      this.progress(id, 'import', 25, 'AI 读首页：题目、作者、期刊、摘要');
      const figures = full ? full.blocks.filter(b => b.type === 'fig' && b.caption).map(b => ({ n: b.n, caption: b.caption, file: b.file })) : [];
      try { am = await aiFrontMeta(this.ctx.ai, ex, { figures }); } catch (e) {
        this.progress(id, 'import', 35, 'AI 读首页没成功，改用规则识别：' + e.message.slice(0, 80));
      }
    }
    const m = ex.meta;
    const pick = (...v) => v.find(x => x && (!Array.isArray(x) || x.length)) || '';
    const zh = am ? am.lang === 'zh' : m.lang === 'zh';   // 中文文献：不翻译摘要，题名/作者以原文为准

    // ③ 元数据：DOI → Crossref；没有 DOI 就按标题搜（Crossref 查到的为准）
    this.progress(id, 'import', 45, '查询题录信息（Crossref）');
    let cr = null;
    const doi0 = pick(m.doi, am && am.doi);
    try {
      // 中文文献按英文题名查（Crossref 没有中文题名索引），查不到也没关系
      cr = doi0 ? await crossref.byDoi(doi0) : await crossref.byTitle(zh ? pick(am && am.titleEn) : pick(am && am.title, m.title));
    } catch (_) { /* 离线也能导入 */ }

    const dup = lib.findByDoi(pick(cr && cr.doi, doi0));
    if (dup) {
      fs.rmSync(dir, { recursive: true, force: true });
      this.progress(id, 'import', 100, '已在库中：' + dup.title);
      return { duplicate: true, paper: dup };
    }

    // 中文文献：Crossref 只补卷期页和 DOI，不覆盖中文题名、作者、刊名
    const C = zh ? {} : (cr || {});
    const paper = {
      id,
      folder: tmpFolder,
      pdfName: path.basename(src),
      lang: zh ? 'zh' : 'en',
      title: pick(C.title, am && am.title, m.title, path.basename(src, '.pdf')),
      titleZh: zh ? '' : (am && am.titleZh) || '',
      titleEn: zh ? (am && am.titleEn) || (cr && cr.title) || '' : '',
      authors: pick(C.authors, am && am.authors, m.authors) || [],
      affiliations: (am && am.affiliations) || [],
      year: pick(C.year, am && am.year, m.year, cr && cr.year),
      journal: pick(C.journal, am && am.journal, cr && cr.journal),
      journalShort: (C.journalShort) || '',
      volume: (cr && cr.volume) || '', issue: (cr && cr.issue) || '', pages: (cr && cr.pages) || '',
      doi: pick(cr && cr.doi, doi0),
      type: (C.type) || (am && am.docType === 'thesis' ? 'thesis' : am && am.docType === 'conference' ? 'proceedings-article' : ''),
      school: (am && am.school) || '',
      abstract: pick(am && am.abstract, m.abstract, cr && cr.abstractCrossref),
      abstractEn: zh ? (am && am.abstractEn) || '' : '',
      abstractZh: zh ? pick(am && am.abstract, m.abstract) : (am && am.abstractZh) || '',
      keywords: pick(am && am.keywords, m.keywords) || [],
      method: (am && am.method) || '',
      cover: ((am && am.coverFig && full && (full.blocks.find(b => b.type === 'fig' && String(b.n) === am.coverFig) || {}).file)) || (full && full.cover) || ex.thumb || '',
      front: '',                 // 首页 HTML
      frontBy: am ? `AI：${am.provider}` : '规则识别',
      nPara: full ? full.meta.n_para : null, nFig: full ? full.meta.n_fig : null, nTable: full ? full.meta.n_table : null, nPages: m.pages,
      tags: am && am.method ? [am.method] : [],   // AI 给的方法类别，作为卡片上的小标签
      projects: opts.projectId ? [opts.projectId] : [],
      status: 'new',            // new（只有首页）| generating | ready | error
      html: '',                 // 全文中英版的文件名
      engine: '',
      added: Date.now(),
      lastRead: 0,
      readPct: 0,
      metrics: null,
    };

    // 文件夹改成可读名字：2024_Cui_A Frequency Domain Approach…
    const nice = safeName(`${paper.year || 'n.d.'}_${lastName(paper.authors[0]) || 'Unknown'}_${paper.title}`, 70);
    let folder = nice, k = 2;
    while (fs.existsSync(path.join(lib.dir, folder))) folder = `${nice}_${k++}`;
    fs.renameSync(dir, path.join(lib.dir, folder));
    paper.folder = folder;

    // 期刊指标：先看本地缓存，再查 easyScholar
    paper.metrics = this.journalMetricsCached(paper);
    lib.add(paper);
    if (paper.tags.length) lib.setPaperTags(id, paper.tags);   // 新标签登记颜色
    this.writeFront(id);
    this.progress(id, 'import', 70, '已加入文献库');

    if (!paper.metrics && this.set.get('easyScholarKey') && paper.journal) {
      try { await this.lookupMetrics(id); } catch (_) {}
    }

    // 放进“文献夹”的 PDF：自动归到某个课题，归不了的留在“其他”（没有项目）
    if (opts.autoClassify && !opts.projectId) {
      this.progress(id, 'import', 75, '自动归类');
      try {
        const c = await classify(this.ctx, lib.get(id), { areaId: opts.areaId });
        lib.update(id, { classified: { ...c, at: Date.now() } });
        if (c.projectId) lib.update(id, { projects: [c.projectId] });
        const pr = c.projectId && lib.snapshot().projects.find(x => x.id === c.projectId);
        this.progress(id, 'import', 78, pr ? `归到“${pr.name}”（${c.method === 'ai' ? 'AI 判断' : '关键词'}）` : '没找到合适的课题，放进“其他”');
      } catch (e) { this.progress(id, 'import', 78, '自动归类失败，放进“其他”：' + e.message.slice(0, 80)); }
    }

    // 顺手翻译标题和摘要（卡片翻面要用）
    if (!zh && !paper.titleZh && this.set.get('translateAbstractOnImport') && this.set.get('engine') !== 'none') {
      this.progress(id, 'import', 80, '翻译标题和摘要');
      try {
        const [tz, az] = await translate([paper.title, paper.abstract || ' '], {
          engine: this.set.get('engine'), settings: this.set.all(), context: paper.title, ai: this.ctx.ai,
        });
        lib.update(id, { titleZh: tz, abstractZh: paper.abstract ? az : '' });
        this.writeFront(id);
      } catch (e) {
        this.progress(id, 'import', 90, '摘要翻译失败（不影响导入）：' + e.message);
      }
    }
    this.progress(id, 'import', 100, '导入完成');
    return { paper: lib.get(id) };
  }

  /** 写首页 HTML（front.html） */
  writeFront(id) {
    const p = this.lib.get(id);
    try {
      fs.writeFileSync(path.join(this.lib.paperDir(p), 'front.html'), buildFrontHtml(p));
      if (p.front !== 'front.html') this.lib.update(id, { front: 'front.html' });
    } catch (_) { /* 写不了不影响导入 */ }
  }

  journalMetricsCached(paper) {
    const j = this.lib.getJournal(paper.journal);
    return j ? { ...j } : null;
  }

  async lookupMetrics(id) {
    const p = this.lib.get(id);
    const m = await metrics.lookup(p.journal, this.set.get('easyScholarKey'));
    this.lib.setJournal(p.journal, m);
    // 同一期刊的其它论文一起更新
    for (const q of this.lib.list()) {
      if (this.lib.journalKey(q.journal) === this.lib.journalKey(p.journal)) this.lib.update(q.id, { metrics: { ...m } });
    }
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
