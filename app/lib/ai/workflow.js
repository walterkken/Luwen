// AI 流程化生成：PDF → 中英切换版 HTML 中由 AI 负责的几步。
//
//   ① 解析        本地（MinerU / PyMuPDF），不经过 AI —— 版面、公式、图表交给专门模型更准也更省
//   ② 术语表      AI 通读标题、摘要、各级标题和前几段，定出全篇术语译法 → glossary.json
//   ③ 翻译        AI 按批意译，每批都带上术语表，保证前后一致；公式用占位符保护
//   ④ 校对        先用规则找可疑段（数字/图号对不上、没翻、长度异常），只把这些交给 AI 复核
//   ⑤ 拼装        本地生成单文件 HTML
//   ⑥ 批注        接口预留（annotate.js），暂不启用
//
// 每一步的结果都缓存在论文文件夹里，中途失败重跑会从断点继续。

const { STYLE_RULES } = require('../translate');

const STAGES = [
  { id: 'parse', name: '解析 PDF', ai: false },
  { id: 'glossary', name: '术语表', ai: true },
  { id: 'translate', name: '翻译', ai: true },
  { id: 'review', name: '校对', ai: true },
  { id: 'build', name: '拼装页面', ai: false },
  { id: 'annotate', name: '批注（预留）', ai: true, reserved: true },
];

// ------------------------------------------------------------------ ② 术语表
async function buildGlossary(ai, { title, units, provider }) {
  const heads = units.filter(u => /^(h|title)/.test(u.key) || u.key === 'title').map(u => u.en).slice(0, 60);
  const paras = units.filter(u => u.key.startsWith('p:')).map(u => u.en);
  let sample = ''; for (const p of paras) { if (sample.length > 9000) break; sample += p + '\n\n'; }
  const system = '你是电力系统与机器学习方向的学术编辑，负责为一篇英文论文的中译定出统一术语表。只输出 JSON。';
  const prompt = `论文：${title}\n\n各级标题：\n${heads.join('\n')}\n\n正文开头：\n${sample}\n\n` +
    '列出这篇论文中需要统一译法的专业术语、缩写和固定说法（30–80 条），按中文学术界通行译法给出。' +
    '缩写写出全称并给出中文，例如 {"en":"transient stability assessment (TSA)","zh":"暂态稳定评估（TSA）"}。' +
    '模型名、数据集名等通常不译的写 "zh":"保留原文"。\n输出格式：{"terms":[{"en":"…","zh":"…"}]}';
  const r = await ai.completeJson({ system, prompt, provider, label: '术语表' });
  const terms = (r.data.terms || []).filter(t => t && t.en && t.zh).slice(0, 120);
  return { terms, provider: r.provider, providerName: r.providerName };
}

function glossaryText(g) {
  if (!g || !g.terms || !g.terms.length) return '';
  return '\n\n本文术语表（必须遵守）：\n' + g.terms.map(t => `- ${t.en} → ${t.zh}`).join('\n');
}

// ------------------------------------------------------------------ ③ 翻译（translate.js 的 ai 引擎调用这里）
function batches(texts, maxItems, maxChars) {
  const out = []; let cur = []; let len = 0;
  texts.forEach((t, i) => {
    if (cur.length && (cur.length >= maxItems || len + t.length > maxChars)) { out.push(cur); cur = []; len = 0; }
    cur.push(i); len += t.length;
  });
  if (cur.length) out.push(cur);
  return out;
}

async function translateTexts(ai, texts, { glossary, context, provider, onProgress, onInfo }) {
  const system = STYLE_RULES + glossaryText(glossary) + (context ? `\n\n论文：${context}` : '') +
    '\n\n输入是 JSON 数组，输出 {"zh":[…]}，与输入一一对应、条数相同、顺序相同。⟦0⟧ 这类占位符是公式，必须原样保留。只输出 JSON。';
  const out = new Array(texts.length);
  // CLI 每次启动有几秒开销，所以一批放多一点
  const groups = batches(texts, 24, 9000);
  let firstErr = null;
  await Promise.all(groups.map(async (idx) => {
    const group = idx.map(i => texts[i]);
    let arr = null, lastErr = null;
    for (let attempt = 0; attempt < 2 && !arr; attempt++) {
      try {
        const r = await ai.completeJson({ system, prompt: JSON.stringify(group), provider, label: '翻译' });
        const zh = Array.isArray(r.data) ? r.data : r.data.zh;
        if (!Array.isArray(zh) || zh.length !== group.length) throw new Error(`返回 ${zh ? zh.length : 0} 条，应为 ${group.length} 条`);
        arr = zh.map(String);
        onInfo && onInfo(r);
      } catch (e) { lastErr = e; }
    }
    if (!arr && group.length > 1) {
      // 整批失败：拆成单条再试，至少不让一段坏数据拖垮全篇
      arr = [];
      for (const t of group) {
        try { const r = await ai.completeJson({ system, prompt: JSON.stringify([t]), provider, label: '翻译' }); const z = Array.isArray(r.data) ? r.data : r.data.zh; arr.push(String(z[0])); }
        catch (e) { lastErr = e; arr.push(null); }
      }
    }
    if (!arr) { firstErr = firstErr || lastErr; return; }
    idx.forEach((i, k) => { out[i] = arr[k]; });
    onProgress && onProgress(group.length);
  }));
  if (out.some(x => x == null)) throw firstErr || new Error('部分段落没有翻译成功');
  return out;
}

// ------------------------------------------------------------------ ④ 校对
const NUM = /\d+(?:\.\d+)?%?/g;
function suspicious(en, zh) {
  if (!zh || !zh.trim()) return '译文为空';
  const z = zh.replace(/\s/g, ''), e = en.replace(/\s/g, '');
  if (e.length > 40 && !/[一-鿿]/.test(z)) return '没有翻译';
  if (e.length > 80 && z.length < e.length * 0.12) return '译文明显过短，可能漏译';
  const nums = (en.replace(/⟦\d+⟧/g, '').replace(/\$(?:[^$\\]|\\.)+?\$/g, '').replace(/\[\d+(?:[,–-]\s*\d+)*\]/g, '').match(NUM) || []).filter(n => n.length > 1 || /%/.test(n));
  const miss = [...new Set(nums)].filter(n => !zh.includes(n));
  if (miss.length) return '数字对不上：' + miss.slice(0, 5).join('、');
  return '';
}

async function review(ai, pairs, { glossary, provider, max = 40 }) {
  const flagged = pairs.map((p, i) => ({ i, ...p, issue: suspicious(p.en, p.zh) })).filter(p => p.issue).slice(0, max);
  if (!flagged.length) return { fixed: {}, checked: pairs.length, flagged: 0 };
  const system = STYLE_RULES + glossaryText(glossary) +
    '\n\n你是校对。下面每条给出英文原文、现有译文和规则检查发现的问题。若问题属实就给出改正后的完整译文，若现有译文其实没问题就原样返回。⟦0⟧ 等占位符必须保留。只输出 JSON：{"fixed":[{"i":编号,"zh":"…"}]}';
  const fixed = {};
  for (let k = 0; k < flagged.length; k += 12) {
    const group = flagged.slice(k, k + 12).map(f => ({ i: f.i, en: f.en, zh: f.zh, issue: f.issue }));
    try {
      const r = await ai.completeJson({ system, prompt: JSON.stringify(group), provider, label: '校对' });
      for (const f of (r.data.fixed || [])) if (f && Number.isInteger(f.i) && typeof f.zh === 'string' && f.zh.trim()) fixed[f.i] = f.zh;
    } catch (_) { /* 校对失败不影响出页面 */ }
  }
  return { fixed, checked: pairs.length, flagged: flagged.length };
}

module.exports = { STAGES, buildGlossary, glossaryText, translateTexts, review, suspicious };
