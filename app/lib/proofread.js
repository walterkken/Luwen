// MinerU 解析结果的 AI 校对：MinerU 负责版面结构，AI 只复核它容易错的地方。
//
//   ① 文字   规则先挑出可疑处，再交给 AI 判断：
//            - 拼接：上一段没收句就断开的相邻两段（换页、换栏、跨图表）→ 要不要接上
//            - 杂质：混进正文的页眉、页脚、版权行、下载水印 → 要不要删
//            - 断词：行末连字符没接上的词（“trans- form”）→ 应该写成什么
//   ② 公式   能看图的 AI（Claude Code / Codex）对照公式截图检查 MinerU 识别的 LaTeX，错了就改；
//            实在认不清的标成“显示截图”
//   ③ 表格   同样对照表格截图检查 MinerU 还原的 HTML 表格
//
// 结果存在论文文件夹的 proofread.json，不改 extract.json（MinerU 原始结果）；
// 读 extract.json 一律走 loadExtract()，自动套上校对结果。重新解析后 extract.json 变了，旧的校对作废。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = 1;
const MAX_EQ = 80;          // 公式太多的论文只校前 80 个（按出现顺序）
const MAX_TABLE = 15;
const EQ_BATCH = 6;         // 每次给 AI 看几张公式截图

const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const clone = (o) => JSON.parse(JSON.stringify(o));

const ENDS_SENTENCE = /[.!?:;。！？：；]["”’)\]]*\s*$|\$\s*$/;
const NOISE = /\b(IEEE\s+TRANSACTIONS|TRANSACTIONS\s+ON|JOURNAL\s+OF|VOL\.\s*\d|NO\.\s*\d|Authorized licensed use|Downloaded (?:on|from)|All rights reserved|Copyright|©|arXiv:\d|Personal use is permitted|Manuscript received|This article has been accepted)/i;
const HYPHEN = /\b([A-Za-z]{2,})- ([a-z]{2,})\b/g;

function fingerprint(ex) {
  return sha(JSON.stringify(ex.blocks || []));
}

/** 只有 MinerU 解析的结果才需要（也才值得）AI 校对 */
function wanted(ex) {
  return !!(ex && ex.meta && ex.meta.parser === 'mineru');
}

// ------------------------------------------------------------------ ① 文字：规则挑可疑处
function textCandidates(ex) {
  const blocks = ex.blocks || [];
  const joins = [], noise = [], hyphens = [];
  const seen = new Map();
  for (const b of blocks) if (b.type === 'para') seen.set(b.text.trim(), (seen.get(b.text.trim()) || 0) + 1);

  let prev = null;          // 上一个正文段（中间只隔着图表时仍算相邻）
  for (const b of blocks) {
    if (b.type === 'heading' || b.type === 'eq') { prev = null; continue; }
    if (b.type !== 'para') continue;
    const t = b.text.trim();
    if (t.length < 200 && (NOISE.test(t) || /^\d{1,4}$/.test(t) || seen.get(t) > 1)) {
      noise.push({ id: 'n' + noise.length, pid: b.id, text: t });
      continue;             // 夹在断段中间的页眉页脚不挡住接段：上一段仍和它后面那段比
    }
    if (prev && !prev.kw && !b.kw && !ENDS_SENTENCE.test(prev.text)) {
      joins.push({ id: 'j' + joins.length, a: prev.id, b: b.id, end: prev.text.slice(-220), start: b.text.slice(0, 220) });
    }
    HYPHEN.lastIndex = 0;
    let m;
    while ((m = HYPHEN.exec(b.text)) && hyphens.length < 120) {
      hyphens.push({ id: 'h' + hyphens.length, pid: b.id, piece: m[0], context: b.text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40) });
    }
    prev = b;
  }
  return { joins, noise, hyphens };
}

async function proofText(ai, ex, { provider, title }) {
  const c = textCandidates(ex);
  const out = { joins: [], drops: [], hyphens: [], checked: c.joins.length + c.noise.length + c.hyphens.length };
  if (!out.checked) return out;
  const system = '你是学术论文排版校对员。论文 PDF 已被版面模型解析成段落，下面是规则挑出的可疑处，请逐条判断。只输出 JSON。';
  const prompt = `论文：${title || ''}\n\n` +
    '1. joins：相邻两段，上一段没有收句。如果下一段是上一段同一句话或同一段的继续（被换页、换栏或插图切断），merge=true；如果确实是两段（如上一段以列表项、标题、公式引导语结束而下一段另起话题），merge=false。\n' +
    '2. noise：疑似混进正文的页眉、页脚、页码、版权声明、下载水印。确实是杂质 drop=true；是正文内容 drop=false。\n' +
    '3. hyphens：行末断词留下的“词- 词”。给出正确写法 fix：本来就是连字符复合词的写 "data-driven"，被断开的普通词写 "transform"。\n\n' +
    '输入：\n' + JSON.stringify({ joins: c.joins.map(({ id, end, start }) => ({ id, end, start })), noise: c.noise.map(({ id, text }) => ({ id, text })), hyphens: c.hyphens.map(({ id, piece, context }) => ({ id, piece, context })) }) +
    '\n\n输出格式：{"joins":[{"id":"j0","merge":true}],"noise":[{"id":"n0","drop":true}],"hyphens":[{"id":"h0","fix":"transform"}]}';
  const r = await ai.completeJson({ system, prompt, provider, label: 'MinerU 文字校对' });
  out.provider = r.providerName;
  const d = r.data || {};
  const byId = (arr) => new Map((Array.isArray(arr) ? arr : []).filter(x => x && x.id).map(x => [String(x.id), x]));
  const J = byId(d.joins), N = byId(d.noise), H = byId(d.hyphens);
  for (const j of c.joins) if (J.get(j.id) && J.get(j.id).merge === true) out.joins.push([j.a, j.b]);
  for (const n of c.noise) if (N.get(n.id) && N.get(n.id).drop === true) out.drops.push(n.pid);
  for (const h of c.hyphens) {
    const fix = H.get(h.id) && String(H.get(h.id).fix || '').trim();
    // 只接受“去掉空格”或“去掉连字符和空格”两种改法，防止 AI 顺手改词
    const [w1, w2] = h.piece.split('- ');
    if (fix && fix !== h.piece && (fix === `${w1}-${w2}` || fix === w1 + w2)) out.hyphens.push({ pid: h.pid, from: h.piece, to: fix });
  }
  return out;
}

// ------------------------------------------------------------------ ② 公式 ③ 表格：看图对照
async function proofEquations(ai, ex, dir, { provider, onProgress }) {
  const eqs = (ex.blocks || []).map((b, i) => ({ b, i }))
    .filter(({ b }) => b.type === 'eq' && b.latex && b.file && fs.existsSync(path.join(dir, b.file))).slice(0, MAX_EQ);
  const out = { fixed: {}, unreadable: [], checked: 0, total: eqs.length };
  const system = '你是数学排版校对员。每张图是论文里的一个行间公式，旁边是公式识别模型给出的 LaTeX。对照图片检查 LaTeX：' +
    '符号、上下标、括号、矩阵行列是否和图一致。完全一致写 ok=true；有错给出改正后的完整 LaTeX（不含 $$、不含公式编号）；' +
    '图片本身看不清写 unreadable=true。只输出 JSON。';
  for (let k = 0; k < eqs.length; k += EQ_BATCH) {
    const group = eqs.slice(k, k + EQ_BATCH);
    const prompt = `按顺序共 ${group.length} 张图，对应下面的 LaTeX（i 是序号，从 0 开始，与图片顺序一致）：\n` +
      JSON.stringify(group.map(({ b }, i) => ({ i, latex: b.latex }))) +
      '\n\n输出格式：{"eqs":[{"i":0,"ok":true},{"i":1,"ok":false,"latex":"…"},{"i":2,"unreadable":true}]}';
    try {
      const r = await ai.completeJson({ system, prompt, provider, vision: true, images: group.map(({ b }) => path.join(dir, b.file)), label: 'MinerU 公式校对' });
      out.provider = r.providerName;
      for (const x of (r.data && r.data.eqs) || []) {
        const g = group[x && x.i];
        if (!g) continue;
        if (x.unreadable === true) out.unreadable.push(g.i);
        else if (x.ok === false && typeof x.latex === 'string' && x.latex.trim() && x.latex.trim() !== g.b.latex) out.fixed[g.i] = x.latex.trim().replace(/^\$+|\$+$/g, '');
      }
      out.checked += group.length;
    } catch (e) {
      out.error = e.message.slice(0, 200);
      break;                                    // 没有能看图的工具或额度用完：后面的也不用试了
    }
    onProgress && onProgress(out.checked, eqs.length);
  }
  return out;
}

const cellCount = (html) => (String(html).match(/<t[dh][\s>]/gi) || []).length;

async function proofTables(ai, ex, dir, { provider }) {
  const tabs = (ex.blocks || []).map((b, i) => ({ b, i }))
    .filter(({ b }) => b.type === 'table' && b.html && b.file && fs.existsSync(path.join(dir, b.file))).slice(0, MAX_TABLE);
  const out = { fixed: {}, checked: 0, total: tabs.length };
  const system = '你是表格校对员。图片是论文里的一张表，下面是表格识别模型还原的 HTML。对照图片检查：行列数、合并单元格（rowspan/colspan）、' +
    '数字和文字是否一致。完全一致写 ok=true；有错给出改正后的完整 <table>…</table>（只用 table/tr/th/td 和 rowspan/colspan，单元格里行内公式用 $…$）。只输出 JSON。';
  for (const { b, i } of tabs) {
    try {
      const r = await ai.completeJson({ system, prompt: `表格 HTML：\n${b.html}\n\n输出格式：{"ok":true} 或 {"ok":false,"html":"<table>…</table>"}`,
        provider, vision: true, images: [path.join(dir, b.file)], label: 'MinerU 表格校对' });
      out.provider = r.providerName;
      const h = r.data && r.data.ok === false && typeof r.data.html === 'string' ? r.data.html.trim() : '';
      // 改出来的表格必须还是表格，且单元格数不能差太多（防止 AI 只回了一部分）
      if (/^<table[\s>]/i.test(h) && /<\/table>\s*$/i.test(h) && cellCount(h) >= cellCount(b.html) * 0.6) out.fixed[i] = h;
      out.checked++;
    } catch (e) {
      out.error = e.message.slice(0, 200);
      break;
    }
  }
  return out;
}

// ------------------------------------------------------------------ 套用结果
function apply(ex, pr) {
  if (!pr || pr.v !== VERSION || pr.fp !== fingerprint(ex)) return ex;
  const out = clone(ex);
  const blocks = out.blocks;
  // 公式、表格按下标改（先改，后面删段落会挪下标）
  for (const [i, latex] of Object.entries((pr.eq && pr.eq.fixed) || {})) if (blocks[i] && blocks[i].type === 'eq') { blocks[i].latex = latex; blocks[i].aiFixed = true; delete blocks[i].prefer_img; }
  for (const i of (pr.eq && pr.eq.unreadable) || []) if (blocks[i] && blocks[i].type === 'eq') blocks[i].prefer_img = true;
  for (const [i, html] of Object.entries((pr.table && pr.table.fixed) || {})) if (blocks[i] && blocks[i].type === 'table') { blocks[i].html = html; blocks[i].aiFixed = true; }
  const t = pr.text || {};
  const byPid = new Map(blocks.filter(b => b.type === 'para').map(b => [b.id, b]));
  for (const h of t.hyphens || []) { const b = byPid.get(h.pid); if (b) b.text = b.text.split(h.from).join(h.to); }
  const remove = new Set(t.drops || []);
  // 接段：b 接到 a 后面；a 自己可能已经被接到更前面的段里了（链式），找到最终的那段
  const into = new Map();
  const root = (id) => { while (into.has(id)) id = into.get(id); return id; };
  for (const [a, b] of t.joins || []) {
    const A = byPid.get(root(a)), B = byPid.get(b);
    if (!A || !B || remove.has(b) || remove.has(A.id)) continue;
    A.text = A.text.replace(/\s+$/, '') + ' ' + B.text.replace(/^\s+/, '');
    into.set(b, A.id);
    remove.add(b);
  }
  out.blocks = blocks.filter(b => !(b.type === 'para' && remove.has(b.id)));
  out.meta = { ...out.meta, n_para: out.blocks.filter(b => b.type === 'para').length, proofread: pr.summary || true };
  return out;
}

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } }

/** 读论文文件夹里的 extract.json，有校对结果就套上 */
function loadExtract(dir) {
  const ex = JSON.parse(fs.readFileSync(path.join(dir, 'extract.json'), 'utf8'));
  return apply(ex, readJson(path.join(dir, 'proofread.json')));
}

/**
 * 跑一遍 AI 校对（已有且对得上的结果直接复用，中断后再跑会接着做没做完的部分）。
 * @returns {pr, ex}  pr 写进 proofread.json；ex 是套用后的结果
 */
async function proofread(ai, ex, dir, { provider, title, redo, onProgress } = {}) {
  const file = path.join(dir, 'proofread.json');
  const fp = fingerprint(ex);
  let pr = redo ? null : readJson(file);
  if (!pr || pr.v !== VERSION || pr.fp !== fp) pr = { v: VERSION, fp };
  const save = () => fs.writeFileSync(file, JSON.stringify(pr, null, 1));
  const used = new Set();

  if (!pr.text) {
    onProgress && onProgress(0, '文字：检查断开的段落、页眉页脚、断词');
    try { pr.text = await proofText(ai, ex, { provider, title }); if (pr.text.provider) used.add(pr.text.provider); save(); }
    catch (e) { onProgress && onProgress(30, '文字校对没做成（不影响后面）：' + e.message.slice(0, 120)); }
  }
  if (!pr.eq || pr.eq.error) {
    onProgress && onProgress(30, '公式：对照截图检查 LaTeX');
    pr.eq = await proofEquations(ai, ex, dir, { provider, onProgress: (n, total) => onProgress && onProgress(30 + Math.round(50 * n / Math.max(total, 1)), `公式 ${n}/${total}`) });
    if (pr.eq.provider) used.add(pr.eq.provider);
    save();
  }
  if (!pr.table || pr.table.error) {
    onProgress && onProgress(80, '表格：对照截图检查行列和数字');
    pr.table = await proofTables(ai, ex, dir, { provider });
    if (pr.table.provider) used.add(pr.table.provider);
    save();
  }
  const T = pr.text || { joins: [], drops: [], hyphens: [] };
  pr.summary = {
    joins: (T.joins || []).length, drops: (T.drops || []).length, hyphens: (T.hyphens || []).length,
    eqFixed: Object.keys(pr.eq.fixed).length, eqImg: pr.eq.unreadable.length, eqChecked: pr.eq.checked, eqTotal: pr.eq.total,
    tableFixed: Object.keys(pr.table.fixed).length, tableChecked: pr.table.checked, tableTotal: pr.table.total,
    noVision: !!(pr.eq.error || pr.table.error),
    by: [...new Set([T.provider, pr.eq.provider, pr.table.provider].filter(Boolean))],
    at: Date.now(),
  };
  save();
  return { pr, ex: apply(ex, pr) };
}

function summaryText(s) {
  if (!s) return '';
  const parts = [];
  if (s.joins) parts.push(`接上 ${s.joins} 处断段`);
  if (s.drops) parts.push(`删去 ${s.drops} 处页眉页脚`);
  if (s.hyphens) parts.push(`修 ${s.hyphens} 处断词`);
  if (s.eqChecked) parts.push(`核对公式 ${s.eqChecked} 个、改 ${s.eqFixed} 个`);
  if (s.tableChecked) parts.push(`核对表格 ${s.tableChecked} 张、改 ${s.tableFixed} 张`);
  if (s.noVision) parts.push('公式/表格没核对完（需要能看图的 Claude Code 或 Codex）');
  return parts.join('，') || '没发现要改的地方';
}

module.exports = { proofread, apply, loadExtract, wanted, textCandidates, fingerprint, summaryText, VERSION };
