// 导入时只处理首页：把 PDF 第一页（截图 + 抽出的文字）交给本机 AI 解析，分两步——
//   ① 题录：只交给强模型（默认 Claude Code 用 Opus → Codex → Gemini），按固定指令 prompts/题录.md 抽取，
//      程序校验（题名/作者要在首页文字里、DOI/年份格式），不过就让它改一次，再不过换下一个；
//   ② 正文：把这一页整理成干净的 HTML（去页眉页脚、分段、公式写成 LaTeX）；英文论文每段下接中文意译，中文论文不翻译。
// 全文（中英切换版）要等用户点“AI 翻译全文”才做，见 pipeline._generate。
const { rich } = require('./build-html');
let temml = null;
try { temml = require('temml'); } catch (_) { /* 没装 temml 时公式显示 LaTeX 源码 */ }

const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------- 第 1 步：题录（只交给强模型，按固定指令）
// 指令在 prompts/题录.md；用户可以在设置里点“编辑题录指令”，改的是 <userData>/prompts/题录.md，优先用它。
const PROMPTS = ['题录', '分类'];   // app/lib/prompts/<名>.md；用户改过的放 <userData>/prompts/<名>.md，优先用
const builtinPrompt = (name) => path.join(__dirname, 'prompts', name + '.md');
const BUILTIN_PROMPT = builtinPrompt('题录');
const DEFAULT_FRONT_AI = 'claude-code:opus, codex, gemini';

function loadPrompt(name, userDir) {
  const own = userDir && path.join(userDir, 'prompts', name + '.md');
  try { if (own && fs.existsSync(own)) { const t = fs.readFileSync(own, 'utf8'); if (t.trim()) return t; } } catch (_) {}
  return fs.readFileSync(builtinPrompt(name), 'utf8');
}
const biblioPrompt = (userDir) => loadPrompt('题录', userDir);

/** 设置里的“题录用哪些 AI”：'claude-code:opus, codex, gemini' → [{id:'claude-code', model:'opus'}, …] */
function parseFrontAi(v) {
  return String(v == null || v === '' ? DEFAULT_FRONT_AI : v).split(/[,，\n]+/).map(x => x.trim()).filter(Boolean)
    .map(x => { const [id, model] = x.split(/[:：]/).map(y => (y || '').trim()); return { id, model: model || undefined }; });
}

/** 题录可用的强模型（已安装、没被标成登录失败），按设置的顺序 */
function frontAiOrder(ai, setting) {
  if (!ai) return [];
  const avail = new Set(ai.pickOrder());
  return parseFrontAi(setting).filter(x => avail.has(x.id));
}

const str = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : typeof v === 'number' ? String(v) : '');
const arr = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const hasZh = (s) => /[一-鿿]/.test(s || '');
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9㐀-鿿]+/g, '');

/**
 * 校验 AI 抽的题录：题名、作者要真的出现在首页文字里；DOI、年份格式要对。返回问题清单（空 = 通过）。
 * 首页抽不出文字（扫描版）时只查格式。
 */
function checkBiblio(d, text) {
  const probs = [];
  const T = squash(text);
  const hasText = T.length > 200;
  if (!['en', 'zh'].includes(d.lang)) probs.push('lang 只能是 en 或 zh');
  const title = str(d.title);
  if (!title) probs.push('题名为空');
  else if (hasText) {
    const toks = hasZh(title) ? (title.match(/[㐀-鿿]{2}/g) || []) : title.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
    const hit = toks.filter(w => T.includes(squash(w))).length;
    if (toks.length && hit / toks.length < 0.7) probs.push(`题名“${title.slice(0, 80)}”在首页文字里找不到，请照抄首页上的题名`);
  }
  const authors = arr(d.authors);
  if (!authors.length) probs.push('作者为空');
  else if (hasText) {
    const miss = authors.filter(a => {
      const parts = hasZh(a) ? [a.replace(/\s+/g, '')] : a.split(/[\s.]+/).filter(w => w.length > 1);
      const last = parts[parts.length - 1] || a;
      return !T.includes(squash(last));
    });
    if (miss.length > authors.length / 2) probs.push(`这些作者在首页文字里找不到：${miss.slice(0, 5).join('、')}`);
  }
  const doi = str(d.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  if (doi) {
    if (!/^10\.\d{4,9}\/\S+$/.test(doi)) probs.push(`DOI“${doi}”格式不对（应为 10.xxxx/…）`);
    else if (hasText && !T.includes(squash(doi))) probs.push(`DOI“${doi}”在首页文字里找不到，看不到就留空`);
  }
  const y = str(d.year);
  if (y) {
    const n = +(y.match(/\d{4}/) || [0])[0];
    if (!n || n < 1900 || n > new Date().getFullYear() + 1) probs.push(`年份“${y}”不合理`);
  }
  return probs;
}

function biblioTask(front, withImage, problems) {
  return (withImage ? '附图是这篇论文 PDF 第一页的截图。\n' : '（这次没有截图，只有文字。）\n') +
    `第一页抽出的文字：\n"""\n${String(front.text || '').slice(0, 9000)}\n"""\n` +
    (problems && problems.length ? `\n你上一次给的结果有这些问题，请对照截图和文字逐项改正后重新输出完整 JSON：\n- ${problems.join('\n- ')}\n` : '') +
    '\n按指令逐项核对，只输出 JSON。';
}

/**
 * 第 1 步：题录。按设置的强模型顺序（默认 Claude Code[Opus] → Codex → Gemini）逐个试：
 *   结果校验不过 → 把问题告诉同一个模型重做一次 → 还不过就换下一个；全部失败抛错（调用方退回规则识别，标成“待重新解析”）。
 */
async function aiBiblio(ai, front, { order, images, userDir, onStep } = {}) {
  if (!order || !order.length) throw new Error('没有可用的强模型来抽题录（设置里“题录用哪些 AI”）');
  const system = biblioPrompt(userDir);
  const errors = [];
  for (const { id, model } of order) {
    const ask = async (problems) => {
      let used = images && images.length ? images : null;
      try {
        return { r: await ai.completeJson({ label: '题录', system, prompt: biblioTask(front, !!used, problems), provider: id, model, noFallback: true, images: used, timeoutMs: 300000 }), used };
      } catch (e) {
        if (!used) throw e;
        used = null;   // 带图失败（老版本 CLI 不支持图片输入等）：同一个模型只给文字再试
        return { r: await ai.completeJson({ label: '题录', system, prompt: biblioTask(front, false, problems), provider: id, model, noFallback: true, timeoutMs: 300000 }), used };
      }
    };
    try {
      if (onStep) onStep(id, model);
      let { r, used } = await ask(null);
      let probs = checkBiblio(r.data || {}, front.text);
      if (probs.length) {
        ({ r, used } = await ask(probs));
        probs = checkBiblio(r.data || {}, front.text);
      }
      if (probs.length) { errors.push(`${r.providerName}：${probs.join('；')}`); continue; }
      return { data: r.data, provider: r.provider, providerName: r.providerName + (model ? `（${model}）` : ''), sawImage: !!(used && ['claude-code', 'codex'].includes(r.provider)) };
    } catch (e) {
      errors.push(e.message.slice(0, 200));
    }
  }
  throw new Error('题录没抽成：' + errors.join('；'));
}

// ---------------------------------------------------------------- 第 2 步：卡片（主图 + 摘要学术中文），强模型
const CARD_SYSTEM = '你是电力系统与机器学习方向的资深学术编辑，为文献卡片挑主图、写中文摘要。只依据给出的内容，不编造。只输出 JSON。';

function cardPrompt(bib, figures, withImages) {
  const zh = bib.lang === 'zh';
  const figs = (figures || []).length
    ? '论文里的图（编号：图题）' + (withImages ? '，按顺序附了前几张图的截图' : '') + '：\n' + figures.map(f => `${f.n}: ${String(f.caption || '').slice(0, 300)}`).join('\n') + '\n\n' : '';
  return `题名：${bib.title}\n关键词：${(bib.keywords || []).join('；')}\n摘要：\n"""\n${String(bib.abstract || '').slice(0, 4000)}\n"""\n\n${figs}` +
    '请做：\n' +
    (figs ? '1. 主图 coverFig：选最能代表本文方法或核心贡献的那张图的编号。优先框架图、模型结构图、方法流程图；不要选算例系统接线图、数据分布图、结果曲线或对比柱状图；只有结果图时选最能说明核心结论的那张。\n' : '') +
    (zh ? '2. 这是中文论文：摘要不用翻译（titleZh、abstractZh 留空，keywordsZh 留空数组）。\n'
      : '2. 把题名、摘要、关键词译成好的学术中文：按中文期刊摘要的文风意译，句子通顺、逻辑清楚，不逐词直译；术语用电力系统/机器学习领域的通行译法，' +
        '首次出现的缩写写成“中文全称（英文缩写）”；数字、单位、公式原样保留；不增删信息。\n') +
    '3. method：方法类别的简短中文标签（如 图神经网络、物理引导、综述）。\n' +
    '输出 JSON：{' + (figs ? '"coverFig": "图编号", "coverWhy": "一句话说明为什么选它", ' : '') + '"titleZh": "", "abstractZh": "", "keywordsZh": [], "method": ""}';
}

/**
 * 卡片要用的：主图（从全文本地抽出的图里挑）+ 题名/摘要/关键词的学术中文（中文论文直接用原摘要，不译）。
 * 强模型按顺序试；Claude Code / Codex 会看图的截图（最多 8 张），其它只看图题。
 * 都失败返回 null：调用方用规则挑的封面（框架图优先）和翻译引擎兜底。
 */
async function aiCard(ai, bib, { figures, order, figDir } = {}) {
  if (!ai || !order || !order.length) return null;
  const figs = (figures || []).slice(0, 12);
  const imgs = figDir ? figs.slice(0, 8).map(f => f.file && path.join(figDir, f.file)).filter(f => f && fs.existsSync(f)) : [];
  const zh = bib.lang === 'zh';
  for (const { id, model } of order) {
    const ask = (withImg) => ai.completeJson({ label: '卡片', system: CARD_SYSTEM, prompt: cardPrompt(bib, figs, withImg), provider: id, model, noFallback: true, images: withImg ? imgs : null, timeoutMs: 300000 });
    try {
      let r;
      try { r = await ask(imgs.length > 0); } catch (e) { if (!imgs.length) throw e; r = await ask(false); }
      const d = r.data || {};
      const cf = str(String(d.coverFig == null ? '' : d.coverFig)).replace(/^(fig(ure)?\.?|图)\s*/i, '');
      const out = {
        coverFig: figs.some(f => String(f.n) === cf) ? cf : '', coverWhy: str(d.coverWhy).slice(0, 120),
        titleZh: zh ? '' : str(d.titleZh), abstractZh: zh ? '' : str(d.abstractZh), keywordsZh: zh ? [] : arr(d.keywordsZh).slice(0, 12),
        method: str(d.method).slice(0, 16), provider: r.providerName + (model ? `（${model}）` : ''),
      };
      if (!zh && bib.abstract && !hasZh(out.abstractZh)) throw new Error('摘要没译成中文');
      return out;
    } catch (_) { /* 换下一个强模型 */ }
  }
  return null;
}

// ---------------------------------------------------------------- 第 3 步：首页正文整理 + 翻译（普通 AI 顺序即可）
const BODY_SYSTEM = '你负责把论文首页正文整理成干净的阅读版，并给英文论文配中文意译。题录已经由上一步抽好，给你作参考。' +
  '只依据给出的内容，不要编造。只输出 JSON。';

function bodyPrompt(front, bib, figures, withImage) {
  const zh = bib.lang === 'zh';
  const figs = (figures || []).length
    ? '\n论文里的图（编号：图题）：\n' + figures.map(f => `${f.n}: ${String(f.caption || '').slice(0, 200)}`).join('\n') + '\n' : '';
  return (withImage ? '附图是这篇论文 PDF 第一页的截图，版面、分栏以截图为准；文字以下面抽出的为准。\n' : '') +
    `已抽好的题录：${JSON.stringify({ lang: bib.lang, title: bib.title, abstract: bib.abstract, keywords: bib.keywords })}\n\n` +
    `第一页抽出的文字：\n"""\n${String(front.text || '').slice(0, 9000)}\n"""\n${figs}\n` +
    '把第一页整理成阅读版正文 body：从摘要、关键词之后开始（摘要和关键词不要重复），按版面顺序分段；' +
    '去掉页眉、页脚、页码、版权声明、期刊名横幅、收稿/修回日期、作者简介、基金脚注；跨栏、跨页、断行切开的句子接起来，连字符断词合并；' +
    '章节标题单独一条（type 为 h）；独立公式单独一条（type 为 eq，text 写 LaTeX，不带 $）；段内公式用 $...$ 写成 LaTeX。' +
    (zh ? '这是中文论文：不翻译，zh 留空，titleZh、abstractZh 留空、keywordsZh 留空数组。\n'
      : '这是英文论文：每条 body 都给 zh，写学术、通顺的中文意译，术语准确，公式原样保留；并给出题名、摘要、关键词的中文译文。\n') +
    '输出 JSON：{"titleZh": "题名中文译文", "abstractZh": "摘要中文译文", "keywordsZh": ["关键词中文译文"], ' +
    '"method": "方法类别的简短中文标签，例如 图神经网络、物理引导、综述", ' +
    '"body": [{"type": "h|p|eq", "text": "原文", "zh": "中文意译"}, ...]' +
    (figures && figures.length ? ', "coverFig": "最能代表本文方法的那张图的编号（优先选框架图、结构图、流程图，不要选算例系统图或结果曲线）"' : '') + '}';
}

/**
 * 用 AI 解析首页，两步：① 题录（强模型 + 固定指令 + 校验）② 正文整理与翻译（普通顺序，失败不影响题录）。
 * opts.order：frontAiOrder() 的结果；为空时返回 null（调用方用规则识别）。
 */
async function aiFrontMeta(ai, front, { provider, figures, images, order, userDir, onStep, figDir } = {}) {
  if (!ai || !order || !order.length) return null;
  const b = await aiBiblio(ai, front, { order, images, userDir, onStep });
  const d = b.data || {};
  // 语言：AI 判断为主；AI 没说就看抽出的文字里中文多不多
  const zh = d.lang === 'zh' || (d.lang !== 'en' && front.meta && front.meta.lang === 'zh');
  const bib = {
    lang: zh ? 'zh' : 'en',
    title: str(d.title), titleEn: zh ? str(d.titleEn) : '', affiliations: arr(d.affiliations).slice(0, 10),
    docType: ['journal', 'conference', 'thesis', 'other'].includes(d.docType) ? d.docType : '', school: str(d.school),
    authors: arr(d.authors), year: (str(d.year).match(/(19|20)\d{2}/) || [''])[0],
    journal: str(d.journal), volume: str(d.volume), issue: str(d.issue), pages: str(d.pages), fund: str(d.fund),
    doi: str(d.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, ''),
    abstract: str(d.abstract).replace(/^(abstract|摘\s*要)\W*/i, ''), keywords: arr(d.keywords).slice(0, 12),
  };

  // ② 卡片：主图 + 摘要学术中文（强模型）
  if (onStep) onStep('card');
  const card = await aiCard(ai, bib, { figures, order, figDir }).catch(() => null);

  // ③ 正文整理 + 翻译
  let e = {}, bodyBy = '';
  if (onStep) onStep('body');
  try {
    const ask = (imgs) => ai.completeJson({ label: '首页正文', system: BODY_SYSTEM, prompt: bodyPrompt(front, bib, figures, !!(imgs && imgs.length)), provider, images: imgs, timeoutMs: 300000 });
    let r;
    try { r = await ask(images && images.length ? images : null); } catch (err) { if (!(images && images.length)) throw err; r = await ask(null); }
    e = r.data || {};
    bodyBy = r.providerName;
  } catch (_) { /* 正文没整理成：首页只显示题录和摘要 */ }
  const body = (Array.isArray(e.body) ? e.body : []).map(x => ({
    type: ['h', 'p', 'eq'].includes(x && x.type) ? x.type : 'p',
    text: String((x && x.text) || '').trim(),
    zh: zh ? '' : String((x && x.zh) || '').trim(),
  })).filter(x => x.text).slice(0, 80);
  const c = card || {};
  return {
    ...bib,
    // 卡片的中文摘要与主图以强模型（②）为准，没做成再用正文那一步顺带给的
    keywordsZh: zh ? [] : (c.keywordsZh && c.keywordsZh.length ? c.keywordsZh : arr(e.keywordsZh).slice(0, 12)),
    coverFig: c.coverFig || str(String(e.coverFig == null ? '' : e.coverFig)).replace(/^(fig(ure)?\.?|图)\s*/i, ''),
    coverWhy: c.coverWhy || '',
    titleZh: zh ? '' : (c.titleZh || str(e.titleZh)), abstractZh: zh ? '' : (c.abstractZh || str(e.abstractZh)),
    method: c.method || str(e.method).slice(0, 16),
    body, sawImage: b.sawImage,
    provider: b.providerName, bodyProvider: bodyBy, cardProvider: c.provider || '',
  };
}

// ---------------------------------------------------------------- 期刊信息（联网查）
const JOURNAL_SYSTEM = '你是学术期刊信息查询助手。必须用网页搜索查到期刊的收录与分区信息，每一项都要有查到的网页作依据；' +
  '查不到、或网页之间说法冲突又无法确认的字段留空，绝不凭记忆或推测填写。只输出 JSON。';
const JOURNAL_KEYS = ['if', 'ifYear', 'jcr', 'cas', 'top', 'scie', 'ei', 'ssci', 'ccf', 'pku', 'cscd', 'cssci'];

// 某个网页能支撑哪些字段：if 的网页也能证明 ifYear；有 JCR 影响因子/分区就说明是 SCIE 期刊
const FIELD_COVER = { ifYear: ['ifYear', 'if'], scie: ['scie', 'if', 'jcr'], top: ['top', 'cas'] };

/**
 * 让能联网的本机 AI（Claude Code / Codex，只开网页搜索工具）按期刊名搜索影响因子、分区、Top、EI 等。
 * 核对：每个字段都要有网页明确支撑（sources[].fields 里列了它），没有来源的字段丢掉；一个来源都没有就返回 null。
 * order：题录用的强模型顺序（frontAiOrder），只取能联网的，带上模型名（如 Claude Code 用 Opus）。
 */
async function aiJournalInfo(ai, journal, { lang, provider, issn, order } = {}) {
  if (!ai || !ai.pickOrder().length || !journal) return null;
  const { byId } = require('./ai/registry');
  const strong = (order || []).filter(x => byId(x.id) && byId(x.id).web);
  const tries = provider ? [{ id: provider }] : strong.length ? strong : [{}];
  let r, lastErr;
  for (const t of tries) {
    try { r = await askJournal(ai, journal, { lang, issn, provider: t.id, model: t.model, noFallback: !!t.id && tries.length > 1 && t !== tries[tries.length - 1] }); break; }
    catch (e) { lastErr = e; }
  }
  if (!r) throw lastErr || new Error('联网查期刊信息失败');
  return checkJournal(r.data || {}, r.providerName);
}

function askJournal(ai, journal, { lang, issn, provider, model, noFallback }) {
  return ai.completeJson({
    label: '期刊信息（联网）', system: JOURNAL_SYSTEM, provider, model, noFallback, web: true, timeoutMs: 300000,
    prompt: `用网页搜索查这本期刊/会议的信息：${journal}${issn ? `（ISSN ${issn}）` : ''}${lang === 'zh' ? '（中文期刊）' : ''}\n` +
      '可参考：Clarivate JCR / Web of Science Master Journal List、中科院文献情报中心期刊分区表、Elsevier/IEEE/Springer 等出版社期刊主页、LetPub、easyScholar、知网/万方期刊页、北大核心目录、CSCD 来源期刊目录、CCF 推荐目录。\n' +
      '只填你在网页上确认过的值，查不到就留空：\n' +
      '{"if": "最近一年 JCR 影响因子（数字）", "ifYear": "这个影响因子对应的 JCR 年份，如 2024", "jcr": "JCR 分区 Q1–Q4", ' +
      '"cas": "中科院分区，写成 中科院1区 这样", "top": "中科院 Top 期刊写 Top，否则留空", ' +
      '"scie": "SCIE 收录写 SCIE", "ei": "EI 收录写 EI", "ssci": "SSCI 收录写 SSCI", "ccf": "CCF 推荐等级 A/B/C", ' +
      '"pku": "北大核心写 北大核心", "cscd": "CSCD 写 CSCD", "cssci": "CSSCI 写 CSSCI", ' +
      '"publisher": "出版社/主办单位", "issn": "ISSN", ' +
      '"sources": [{"url": "查到信息的网页地址", "title": "网页标题", "fields": ["这个网页上明确写着的字段，用上面的字段名：if、ifYear、jcr、cas、top、scie、ei、ssci、ccf、pku、cscd、cssci"]}]}\n' +
      '注意：每个填了值的字段，都必须至少有一个 sources 的 fields 里列出它，否则程序会把这个字段当成没查到。',
  });
}

/** 核对 AI 联网查回来的期刊信息：格式不对的丢掉，没有网页支撑的字段丢掉，记下每个字段的来源编号 */
function checkJournal(d, providerName) {
  const sources = (Array.isArray(d.sources) ? d.sources : [])
    .map(x => ({ url: str(x && x.url), title: str(x && x.title).slice(0, 80), fields: arr(x && x.fields).map(f => f.toLowerCase()) }))
    .filter(x => /^https?:\/\//.test(x.url)).slice(0, 8);
  if (!sources.length) return null;   // 没有来源 = 没查到，不显示
  const m = {};
  for (const k of JOURNAL_KEYS) { const v = str(d[k]); if (v && !/^(无|否|没有|不确定|未知|unknown|n\/?a|none|-)$/i.test(v)) m[k] = v; }
  if (m.if && !/^\d+(\.\d+)?$/.test(m.if)) delete m.if;
  if (m.ifYear && !/^(19|20)\d{2}$/.test(m.ifYear)) delete m.ifYear;
  if (m.jcr && !/^Q[1-4]$/i.test(m.jcr)) delete m.jcr;
  if (m.top && !/top/i.test(m.top)) delete m.top;
  if (m.top) m.top = 'Top';
  if (m.cas && !/^中科院/.test(m.cas)) m.cas = '中科院' + m.cas.replace(/^(中国科学院|中科院)?/, '');
  // 每个字段要有网页支撑；by 记下支撑它的来源编号（从 1 开始），界面上鼠标停在徽章上能看到
  const by = {};
  for (const k of Object.keys(m)) {
    const cover = FIELD_COVER[k] || [k];
    const idx = sources.map((s, i) => (s.fields.some(f => cover.some(c => c.toLowerCase() === f)) ? i + 1 : 0)).filter(Boolean);
    if (idx.length) by[k] = idx; else delete m[k];
  }
  if (!Object.keys(m).length) return null;
  m.by = by;
  ['publisher', 'issn'].forEach(k => { const v = str(d[k]); if (v) m[k] = v.slice(0, 80); });
  m.source = '联网查询：' + providerName;
  m.sources = sources;
  m.web = true;
  m.at = Date.now();
  return m;
}

// ---------------------------------------------------------------- 首页 HTML
const esc = (s) => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function eqHtml(tex) {
  let ml = '';
  try { ml = temml ? temml.renderToString(tex, { displayMode: true, throwOnError: true, annotate: true }) : ''; } catch (_) { ml = ''; }
  return `<div class="eq" data-tex="${esc(tex)}" title="点一下复制 LaTeX">${ml || `<code>${esc(tex)}</code>`}</div>`;
}

function metricsLine(m, year) {
  if (!m) return '';
  const b = [];
  if (m.if) b.push(['if', 'IF ' + m.if]);
  if (m.scie) b.push(['', 'SCIE']);
  if (m.ssci) b.push(['', 'SSCI']);
  if (m.jcr) b.push(['', String(m.jcr).toUpperCase()]);
  if (m.cas) b.push(['', m.cas]);
  if (m.top) b.push(['', 'Top']);
  if (m.ei) b.push(['', 'EI']);
  if (m.pku) b.push(['', '北大核心']);
  if (m.cscd) b.push(['', 'CSCD']);
  if (m.cssci) b.push(['', 'CSSCI']);
  if (m.ccf) b.push(['ccf', 'CCF ' + String(m.ccf).replace(/^CCF\s*/i, '')]);
  if (!b.length) return '';
  if (year) b.push(['year', year]);
  const src = (m.sources || []).map((x, i) => `<a href="${esc(x.url)}" target="_blank" rel="noopener" title="${esc(x.title || x.url)}">${i + 1}</a>`).join(' ');
  return `<div class="jr">${b.map(([k, t]) => `<span class="${k}">${esc(t)}</span>`).join('')}` +
    `${m.source ? `<small>${esc(m.source)}${m.ifYear ? `，影响因子为 ${esc(m.ifYear)} 年 JCR` : ''}${src ? ` · 来源 ${src}` : ''}</small>` : ''}</div>`;
}

/** 首页 HTML（单文件，可直接用浏览器打开）。page：AI 解析出的首页正文 { body }，没有就只出题录和摘要。 */
function buildFrontHtml(p, page) {
  const zh = p.lang === 'zh';
  const src = [p.journal, p.year, p.volume && (zh ? `第 ${p.volume} 卷` : `Vol. ${p.volume}`), p.issue && (zh ? `第 ${p.issue} 期` : `No. ${p.issue}`), p.pages].filter(Boolean).join(' · ');
  const body = (page && page.body) || [];
  const pair = (en, cn, cls = '') => `<div class="u ${cls}"><div class="o${zh ? ' cn' : ''}">${en}</div>${!zh && cn ? `<div class="t">${cn}</div>` : ''}</div>`;
  const blocks = body.map(b => b.type === 'eq' ? eqHtml(b.text)
    : b.type === 'h' ? `<h3>${rich(b.text)}${!zh && b.zh ? `<span>${rich(b.zh)}</span>` : ''}</h3>`
      : pair(rich(b.text), b.zh ? rich(b.zh) : '')).join('\n');
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><title>${esc(p.titleZh || p.title)}</title>
<style>
body{margin:0;background:#FBFAF7;color:#1d1d1f;font:16px/1.8 -apple-system,"PingFang SC","Noto Sans SC",sans-serif}
main{max-width:760px;margin:40px auto 60px;padding:0 28px}
h1{font:600 26px/1.35 "New York",Lora,Georgia,"Songti SC",serif;margin:0 0 8px}
.sub{font-size:19px;color:#3a3a3c;margin:0 0 14px}
.meta{color:#6e6e73;font-size:14px;line-height:1.7}.meta a{color:#0A60C8}
.jr{margin:12px 0 0;font-size:12.5px;color:#6e6e73}.jr span{display:inline-block;font:600 11.5px/1 -apple-system,sans-serif;color:#fff;background:#2e7d32;border-radius:4px;padding:4px 6px;margin:0 4px 6px 0}
.jr span.if{background:#c8174f}.jr span.year{background:#9c27b0}.jr span.ccf{background:#0b7285}.jr small{color:#a1a1a6;margin-left:4px}.jr small a{color:#0A60C8}
h2{font-size:13px;letter-spacing:.06em;color:#6e6e73;margin:30px 0 8px;font-weight:600}
h3{font:600 18px/1.4 "New York",Lora,Georgia,"Songti SC",serif;margin:28px 0 10px}h3 span{display:block;font:500 15px/1.5 -apple-system,"PingFang SC",sans-serif;color:#555;margin-top:2px}
.u{margin:0 0 16px}.o{font-family:"New York",Lora,Georgia,serif;font-size:16.5px;text-align:justify;hyphens:auto}.o.cn{font-family:-apple-system,"PingFang SC","Noto Sans SC",sans-serif;font-size:16px;text-indent:2em}
.t{background:#f0ece2;border-left:3px solid #c9bfa6;padding:8px 12px;margin-top:6px;font-size:15px;color:#333;text-align:justify}
.eq{margin:12px 0;text-align:center;cursor:copy;border-radius:8px;padding:4px}.eq:hover{background:#f0ece2}.eq code{font-size:13px}
.kw span{display:inline-block;background:#eceae4;border-radius:6px;padding:1px 8px;margin:0 6px 6px 0;font-size:13px}
.kw.zh span{background:#f0ece2}
.fund{font-size:13px;color:#6e6e73;margin-top:8px}
.sep{margin:34px 0 0;border:0;border-top:1px solid #e5e3dd}
.note{margin-top:36px;color:#8e8e93;font-size:13px;border-top:1px solid #e5e3dd;padding-top:14px}
#copied{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1d1d1f;color:#fff;border-radius:8px;padding:6px 12px;font-size:13px;display:none}
</style></head><body><main>
<h1>${esc(p.title)}</h1>${!zh && p.titleZh ? `<p class="sub">${esc(p.titleZh)}</p>` : ''}
<div class="meta">${esc((p.authors || []).join(zh ? '，' : ', '))}${(p.affiliations || []).length ? `<br>${esc(p.affiliations.join(zh ? '；' : '; '))}` : ''}${p.school ? `<br>${esc(p.school)}（学位论文）` : ''}${src ? `<br>${esc(src)}` : ''}${p.doi ? `<br>DOI: <a href="https://doi.org/${esc(p.doi)}" target="_blank" rel="noopener">${esc(p.doi)}</a>` : ''}</div>
${metricsLine(p.metrics, p.year)}
${p.abstract ? (zh ? `<h2>摘要</h2><div class="o cn">${rich(p.abstract)}</div>` : `<h2>ABSTRACT · 摘要</h2>${pair(rich(p.abstract), p.abstractZh ? rich(p.abstractZh) : '')}`) : ''}
${(p.keywords || []).length ? `<h2>${zh ? '关键词' : 'KEYWORDS · 关键词'}</h2><div class="kw">${p.keywords.map(k => `<span>${esc(k)}</span>`).join('')}</div>${!zh && (p.keywordsZh || []).length ? `<div class="kw zh">${p.keywordsZh.map(k => `<span>${esc(k)}</span>`).join('')}</div>` : ''}` : ''}
${zh && p.fund ? `<div class="fund">基金项目：${esc(p.fund)}</div>` : ''}
${blocks ? `<hr class="sep"><h2>${zh ? '首页正文' : '首页正文 · FIRST PAGE'}</h2>\n${blocks}` : ''}
<p class="note">这是导入时 AI 从 PDF 第一页整理出的内容${p.frontBy ? `（${esc(p.frontBy)}）` : ''}。${zh ? '全文阅读版' : '全文中英版'}在路文里点“${zh ? '生成阅读版' : 'AI 翻译全文'}”生成。</p>
</main><div id="copied">已复制 LaTeX</div>
<script>document.addEventListener('click',function(e){var q=e.target.closest('.eq');if(!q)return;var t=q.getAttribute('data-tex');
(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).catch(function(){var a=document.createElement('textarea');a.value=t;document.body.appendChild(a);a.select();document.execCommand('copy');a.remove();});
var c=document.getElementById('copied');c.style.display='block';setTimeout(function(){c.style.display='none'},1200);});</script>
</body></html>`;
}

module.exports = { aiFrontMeta, aiJournalInfo, buildFrontHtml, frontAiOrder, parseFrontAi, checkBiblio, BUILTIN_PROMPT, DEFAULT_FRONT_AI, __biblioPrompt: biblioPrompt, checkJournal, aiCard, loadPrompt, builtinPrompt, PROMPTS };
