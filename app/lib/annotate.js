// AI 批注：给已整理全文的论文生成“双栏批注版”。
//
//   ① 逐段分析（分批，每批 ~8 段）：段落功能、逻辑角色、技巧/漏洞，以及英文原文里的五色高亮片段
//   ② 全文总览：论证骨架、一句话主张、最强处与最弱处
//   ③ 拼装（build-annotated.js）：左栏英文（高亮）+ 中文意译，右栏逐段批注，底部总览
//
// 中间结果存在论文文件夹的 annotation.json，中途失败重跑会从断点继续。
//
// Annotation = {
//   paragraphs: { "<段落 id>": { func, role, note, highlights: [{ text, kind }] } },
//   overview: { skeleton: { problem, thesis, evidence, rebuttal, conclusion }, claim, strongest, weakest },
//   providers: [...]
// }

const KINDS = ['thesis', 'concept', 'evidence', 'concession', 'method'];
const KIND_ZH = { thesis: '论点', concept: '概念', evidence: '证据', concession: '让步/反驳', method: '方法' };

const SYSTEM = `你是研究生导师，带学生精读学术论文（英文或中文）（电力系统、机器学习方向）。逐段分析论证结构，用中文写批注，简洁、具体、有判断。
对每一段给出：
- func：段落功能（4–8 字，如 引出问题、提出方法、提供证据、对比前人、让步反驳、总结贡献、交代实验设置）
- role：这段在全文论证链中的位置和作用（一两句）
- note：值得学的写作/论证技巧，或潜在漏洞、可质疑处（一两句；没有就写空字符串）
- highlights：从原文里逐字摘出 0–4 个关键片段（每个 3–25 个词，必须与原文一字不差），并标类别：
  thesis=论点/主张，concept=核心概念/定义，evidence=证据/数据/结果，concession=让步或反驳，method=方法/技术手段
只输出 JSON。`;

async function analyseBatch(ai, paper, batch, { provider }) {
  const items = batch.map(u => ({ id: u.id, en: u.en.slice(0, 2400) }));
  const r = await ai.completeJson({
    label: 'AI 批注',
    system: SYSTEM,
    prompt: `论文：${paper.title}\n\n下面是按顺序排列的段落（JSON）：\n${JSON.stringify(items)}\n\n` +
      '输出 {"items":[{"id":"段落 id","func":"…","role":"…","note":"…","highlights":[{"text":"原文片段","kind":"thesis|concept|evidence|concession|method"}]}]}，每段一项，id 原样返回。',
    provider, timeoutMs: 300000,
  });
  const out = {};
  for (const it of (r.data.items || [])) {
    if (!it || !it.id) continue;
    out[it.id] = {
      func: String(it.func || '').slice(0, 20), role: String(it.role || ''), note: String(it.note || ''),
      highlights: (it.highlights || []).filter(h => h && h.text && KINDS.includes(h.kind)).slice(0, 5),
    };
  }
  return { out, providerName: r.providerName };
}

async function overview(ai, paper, paras, ann, { provider }) {
  const digest = paras.map(u => {
    const a = ann.paragraphs[u.id] || {};
    return `[${u.id}] ${a.func || ''}：${u.en.slice(0, 220)}`;
  }).join('\n').slice(0, 14000);
  const r = await ai.completeJson({
    label: 'AI 批注总览',
    system: '你是研究生导师，帮学生把握一篇论文的整体论证结构。用中文，具体、有判断，只输出 JSON。',
    prompt: `论文：${paper.title}\n摘要：${(paper.abstract || '').slice(0, 1800)}\n\n各段功能与开头：\n${digest}\n\n` +
      '输出 {"skeleton":{"problem":"要解决的问题","thesis":"核心论点","evidence":"主要证据","rebuttal":"如何回应可能的质疑/局限","conclusion":"结论"},' +
      '"claim":"作者核心主张，一句话","strongest":"论证最强处及原因","weakest":"论证最弱处及原因"}',
    provider, timeoutMs: 300000,
  });
  return { data: r.data || {}, providerName: r.providerName };
}

/**
 * @param ai     AiHub
 * @param ex     extract.json
 * @param paper  文献
 * @param opts   { cache, save(ann), onProgress(pct, msg), provider }
 */
async function annotate(ai, ex, paper, opts = {}) {
  if (!ai || !ai.pickOrder().length) throw new Error('没有可用的本机 AI 工具。到 设置 → AI 工具 检测或登录后再试。');
  const ann = opts.cache && opts.cache.paragraphs ? opts.cache : { paragraphs: {}, overview: null, providers: [] };
  const used = new Set(ann.providers || []);
  const paras = ex.blocks.filter(b => b.type === 'para' && String(b.text || '').trim().length > 40).map(b => ({ id: b.id, en: b.text }));
  const todo = paras.filter(u => !ann.paragraphs[u.id]);
  const prog = opts.onProgress || (() => {});

  // 分批：每批最多 8 段 / 9000 字符
  const batches = [];
  let cur = [], len = 0;
  for (const u of todo) {
    if (cur.length && (cur.length >= 8 || len + u.en.length > 9000)) { batches.push(cur); cur = []; len = 0; }
    cur.push(u); len += u.en.length;
  }
  if (cur.length) batches.push(cur);

  let done = paras.length - todo.length;
  for (const b of batches) {
    prog(5 + Math.round(80 * done / Math.max(1, paras.length)), `① 逐段批注 ${done}/${paras.length}${used.size ? '（' + [...used].join('、') + '）' : ''}`);
    let res;
    try { res = await analyseBatch(ai, paper, b, opts); } catch (e) {
      // 一批失败：拆成单段再试一次，还不行就跳过这段（不让整篇失败）
      res = { out: {}, providerName: '' };
      for (const u of b) { try { const r1 = await analyseBatch(ai, paper, [u], opts); Object.assign(res.out, r1.out); res.providerName = r1.providerName; } catch (_) {} }
    }
    if (res.providerName) used.add(res.providerName);
    Object.assign(ann.paragraphs, res.out);
    done += b.length;
    ann.providers = [...used];
    opts.save && opts.save(ann);
  }
  if (!Object.keys(ann.paragraphs).length) throw new Error('AI 没有返回可用的批注');

  if (!ann.overview) {
    prog(88, '② 论证结构总览');
    try {
      const o = await overview(ai, paper, paras, ann, opts);
      ann.overview = o.data;
      if (o.providerName) used.add(o.providerName);
    } catch (e) { ann.overview = null; prog(90, '总览没做成（不影响逐段批注）：' + e.message.slice(0, 80)); }
    ann.providers = [...used];
    opts.save && opts.save(ann);
  }
  return ann;
}

module.exports = { annotate, KINDS, KIND_ZH };
