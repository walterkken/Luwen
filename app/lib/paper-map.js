// AI 思维导图：放在阅读页题目和摘要之间。不是“题目 + 小标题”，而是论文讲了什么。
//
//   方法类论文（提出新方法 / 模型 / 系统）：中心 = 一句话核心主张，五枝 = 问题缺口、方法（含步骤流程）、关键概念、证据结果、局限
//   综述类论文（review / survey / 综述）：中心 = 综述范围与核心观点，五枝 = 背景范围、方法分类（多层）、对比共识、挑战与方向、关键概念
//
// 先由 AI 判断是哪一类（标题含 review/survey/综述 时给提示），再按对应结构输出。
// 每个叶子带 ref（原文段落 id），点一下跳回原文。结果存在论文文件夹的 mindmap.json。
//
// PaperMap = {
//   kind: 'method' | 'review', root: '一句话',
//   branches: [{ key, label, items: [{ t, tag?, ref?, children?: [...] }] }],
//   flow?: [{ t, ref? }],          // 方法类：方法步骤（输入 → … → 输出）
//   provider, at
// }

const BRANCHES = {
  method: [
    ['problem', '问题 / 缺口'], ['method', '方法'], ['concept', '关键概念'], ['evidence', '证据 / 结果'], ['limit', '局限 / 让步'],
  ],
  review: [
    ['scope', '背景 / 范围'], ['taxonomy', '方法分类'], ['compare', '对比 / 共识'], ['challenge', '挑战 / 方向'], ['concept', '关键概念'],
  ],
};

const looksReview = (p) => /\b(review|survey|overview|state[- ]of[- ]the[- ]art|tutorial|perspective|outlook)\b|综述|述评|展望/i.test(`${p.title || ''} ${p.titleZh || ''}`);

const SYSTEM = `你是研究生导师，帮学生在读论文之前先看懂“这篇论文讲了什么、怎么论证的”。用中文写，具体、有信息量，只输出 JSON。
硬性要求：
- 不要用章节名当节点（如“引言”“实验”“结论”这种没信息的词不许出现）；每个节点都要写出具体内容：具体问题、具体做法、具体数字、具体结论。
- 每个节点 ≤ 40 个汉字；能给数字就给数字（准确率、误差、算例规模、提速倍数…），数字必须来自原文。
- ref 填该内容最主要出处的段落 id（就是输入里方括号里的 id，原样照抄）；tag 可选，写“图5”“表2”“式(3)”“§IV”这类定位。
- 只写原文里有的内容，不编造；原文没讨论局限时，局限可以写你作为导师看出的可质疑处，但要在 t 开头加“[导师]”。`;

function schema(kind) {
  if (kind === 'review') {
    return `{"kind":"review","root":"这篇综述覆盖什么、核心观点是什么（一句话）",
"branches":[
 {"key":"scope","items":[{"t":"综述的动机、覆盖范围、文献筛选方式","ref":"…"}]},
 {"key":"taxonomy","items":[{"t":"一级类别（如：基于时域仿真的方法）","ref":"…","children":[{"t":"二级类别或代表方法 + 一句话特点/优缺点","ref":"…","tag":"[12]–[15]"}]}]},
 {"key":"compare","items":[{"t":"不同类别的对比结论、共识或争议（尽量有指标）","ref":"…","tag":"表3"}]},
 {"key":"challenge","items":[{"t":"开放问题 / 未来方向","ref":"…"}]},
 {"key":"concept","items":[{"t":"术语：一句话解释","ref":"…"}]}
]}
taxonomy 要按作者的分类体系分 2–3 层，是这张图的主干（3–6 个一级类别，每个 2–5 个子项）；其余每枝 2–5 项。`;
  }
  return `{"kind":"method","root":"作者核心主张（一句话：用什么方法解决了什么问题、效果如何）",
"branches":[
 {"key":"problem","items":[{"t":"要解决的具体问题 / 现有方法的缺口","ref":"…"}]},
 {"key":"method","items":[{"t":"关键设计 / 创新点（每项一个）","ref":"…","tag":"§III"}]},
 {"key":"concept","items":[{"t":"术语：一句话解释","ref":"…"}]},
 {"key":"evidence","items":[{"t":"实验设置或关键结果（带数字）","ref":"…","tag":"表2"}]},
 {"key":"limit","items":[{"t":"局限、假设、作者的让步，或[导师]可质疑处","ref":"…"}]}
],
"flow":[{"t":"方法步骤 1（输入是什么）","ref":"…"},{"t":"步骤 2","ref":"…"},{"t":"…输出 / 决策","ref":"…"}]}
每枝 2–5 项；method 枝里的项可以有 children（子步骤或细节）；flow 是 3–7 步的方法流程，按数据/计算顺序排。`;
}

/** paras: [{ id, sec, en }]（阅读页里按顺序取出的段落），返回 PaperMap */
async function buildPaperMap(ai, paper, paras, { kind: forceKind } = {}) {
  if (!ai || !ai.pickOrder().length) throw new Error('没有可用的本机 AI 工具。到 设置 → AI 工具 检测或登录后再试。');
  const ids = new Set(paras.map(p => p.id));
  // 摘要和前后部分（引言、结论）多给一点，中间每段截短，总长控制在 ~26000 字
  let budget = 26000;
  const per = Math.max(160, Math.min(900, Math.floor(budget / Math.max(1, paras.length))));
  let lastSec = '';
  const lines = [];
  for (const p of paras) {
    if (p.sec && p.sec !== lastSec) { lines.push(`\n## ${p.sec}`); lastSec = p.sec; }
    const t = String(p.en || '').replace(/\s+/g, ' ').trim();
    const s = `[${p.id}] ${t.slice(0, per)}${t.length > per ? '…' : ''}`;
    if (budget - s.length < 0) break;
    budget -= s.length; lines.push(s);
  }
  const hint = forceKind || (looksReview(paper) ? 'review' : '');
  const prompt = `论文标题：${paper.title}${paper.titleZh ? `（${paper.titleZh}）` : ''}\n${paper.journal ? `期刊：${paper.journal}\n` : ''}` +
    `\n正文（按顺序，方括号里是段落 id）：\n${lines.join('\n')}\n\n` +
    `第一步：判断这篇是“综述类”（review/survey，主要梳理别人的工作）还是“方法类”（提出自己的方法/模型/系统/分析并做实验）。` +
    (hint ? `标题看起来像${hint === 'review' ? '综述' : '方法类论文'}，但以正文为准。` : '') +
    `\n第二步：按对应结构输出 JSON。\n\n方法类：\n${schema('method')}\n\n综述类：\n${schema('review')}`;
  const r = await ai.completeJson({ label: 'AI 思维导图', system: SYSTEM, prompt, timeoutMs: 300000 });
  return normalize(r.data || {}, ids, r.providerName, forceKind);
}

function normalize(d, ids, provider, forceKind) {
  const kind = forceKind || (d.kind === 'review' ? 'review' : 'method');
  const ref = (x) => (x && ids.has(String(x)) ? String(x) : '');
  const item = (it, depth) => {
    if (!it) return null;
    if (typeof it === 'string') it = { t: it };
    const t = String(it.t || it.text || '').trim().slice(0, 80);
    if (!t) return null;
    const out = { t, ref: ref(it.ref) };
    if (it.tag) out.tag = String(it.tag).slice(0, 24);
    const ch = depth < 2 && Array.isArray(it.children) ? it.children.map(c => item(c, depth + 1)).filter(Boolean).slice(0, 8) : [];
    if (ch.length) out.children = ch;
    return out;
  };
  const got = new Map((Array.isArray(d.branches) ? d.branches : []).filter(b => b && b.key).map(b => [String(b.key), b]));
  const branches = BRANCHES[kind].map(([key, label]) => ({
    key, label, items: ((got.get(key) || {}).items || []).map(it => item(it, 0)).filter(Boolean).slice(0, kind === 'review' && key === 'taxonomy' ? 8 : 6),
  })).filter(b => b.items.length);
  const flow = kind === 'method' && Array.isArray(d.flow) ? d.flow.map(s => item(s, 2)).filter(Boolean).slice(0, 8) : [];
  if (!branches.length) throw new Error('AI 没有返回可用的思维导图');
  return { kind, root: String(d.root || '').trim().slice(0, 120), branches, ...(flow.length ? { flow } : {}), provider: provider || '', at: Date.now() };
}

module.exports = { buildPaperMap, normalize, looksReview, BRANCHES };
