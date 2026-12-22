// 文献星云图的数据层：文献 → 关系图 → 布局。纯函数，不碰界面，test/nebula.test.js 直接测它。
// 算法和 Gephi 一致：ForceAtlas2 力导向布局 + Louvain 社群发现（graphology 的 MIT 实现，见 ../vendor/）。
import { UndirectedGraph, forceAtlas2, noverlap, louvain } from '../vendor/graph-kit.js';

/** 关系种类。weight 决定布局里拉得多近；显示时可以逐类开关 */
export const KINDS = {
  cite: { label: '引用', color: '#ffcf70' },
  couple: { label: '共同引用', color: '#7fb0ff' },
  author: { label: '同作者', color: '#ff9ec4' },
  tag: { label: '同标签/关键词', color: '#74d9bf' },
  text: { label: '内容相近', color: '#a9a4e6' },
};

const MAX_TEXT_NEIGHBORS = 3;     // 内容相近只连最像的几篇，否则同一方向的论文会连成一团
const MIN_TEXT_SIM = 0.08;
const WIDE = 1.15;                // 窗口是横的，星云也稍微拉宽一点
const STRONG_PER_PAPER = 3;
const MIN_SHARED_REFS = 2;        // 只共同引用一篇（往往是教科书）不算有关系

const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const STOP = new Set(('a an and are as at based be been between both by can for from has have in into is it its method methods more new not of on or our paper '
  + 'proposed propose results show study such than that the their these this through to under using used via was we were which while with approach').split(' '));

/** 英文按词、中文按相邻两字切，中英文文献能通过中文摘要连到一起 */
export function tokens(s) {
  const out = [];
  for (const run of norm(s).match(/\p{Script=Han}+|[a-z0-9]{3,}/gu) || []) {
    if (/\p{Script=Han}/u.test(run)) { for (let i = 0; i + 1 < run.length; i++) out.push(run.slice(i, i + 2)); }
    else if (!STOP.has(run) && !/^\d+$/.test(run)) out.push(run.length > 4 ? run.replace(/s$/, '') : run);
  }
  return out;
}

/** 每篇的 TF-IDF 向量（已归一化）。标题和关键词比摘要更说明问题，计 3 次 */
function vectors(papers) {
  const tfs = papers.map(p => {
    const tf = new Map();
    const add = (s, w) => tokens(s).forEach(t => tf.set(t, (tf.get(t) || 0) + w));
    add([p.title, p.titleZh, p.titleEn, ...(p.keywords || []), ...(p.keywordsZh || [])].join(' '), 3);
    add([p.abstract, p.abstractZh, p.abstractEn].join(' '), 1);
    return tf;
  });
  const df = new Map();
  tfs.forEach(tf => tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
  return tfs.map(tf => {
    const v = new Map();
    let sum = 0;
    tf.forEach((n, t) => {
      const w = (1 + Math.log(n)) * Math.log(papers.length / df.get(t));
      if (w > 0) { v.set(t, w); sum += w * w; }
    });
    const len = Math.sqrt(sum);
    v.forEach((w, t) => v.set(t, w / len));
    return v;
  });
}

/** 按“谁有这个东西”倒排，再对每一项里的论文两两回调。太常见的项没有区分度，跳过 */
function eachPair(papers, itemsOf, maxShare, cb) {
  const holders = new Map();
  papers.forEach((p, i) => new Set(itemsOf(p, i)).forEach(k => { if (k) (holders.get(k) || holders.set(k, []).get(k)).push(i); }));
  const limit = Math.max(4, papers.length * maxShare);
  holders.forEach((list, key) => {
    if (list.length < 2 || list.length > limit) return;
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) cb(list[a], list[b], key, list.length);
  });
}

/**
 * 算出论文之间的全部关系。
 * @param papers 文献记录
 * @param refs   { 论文 id: [{d,t,y,a}] }，见 app/lib/refs.js；可以是空的
 * @returns { edges: [{a, b, weight, parts, why, strong}], outside: [{key, title, year, author, doi, citedBy}] }
 *   parts: 每种关系的强度；why: 给人看的理由；cite 边的 a 引用了 b
 */
export function relations(papers, refs = {}) {
  const pairs = new Map();
  const link = (i, j, kind, weight, why) => {
    const key = i < j ? i + '-' + j : j + '-' + i;
    let e = pairs.get(key);
    if (!e) pairs.set(key, e = { a: papers[i].id, b: papers[j].id, parts: {}, why: {} });
    if (kind === 'cite') { e.a = papers[i].id; e.b = papers[j].id; }     // 引用有方向
    e.parts[kind] = (e.parts[kind] || 0) + weight;
    (e.why[kind] = e.why[kind] || []).push(why);
  };

  // 引用：先对 DOI，没有 DOI 的条目对题名
  const byDoi = new Map(), byTitle = new Map();
  papers.forEach((p, i) => {
    if (p.doi) byDoi.set(p.doi.toLowerCase(), i);
    [p.title, p.titleEn].forEach(t => { if (norm(t).length > 15) byTitle.set(norm(t), i); });
  });
  const inLibrary = (r) => (r.d && byDoi.has(r.d) ? byDoi.get(r.d) : byTitle.get(norm(r.t)));
  const outside = new Map();
  papers.forEach((p, i) => {
    const seen = new Set();
    for (const r of refs[p.id] || []) {
      const j = inLibrary(r);
      const key = j != null ? j : r.d || norm(r.t);
      if (j === i || seen.has(key)) continue;
      seen.add(key);
      if (j != null) { link(i, j, 'cite', 3, ''); continue; }
      const o = outside.get(key) || { key, doi: r.d || '', title: '', year: '', author: '', citedBy: [] };
      o.title = o.title || r.t || ''; o.year = o.year || r.y || ''; o.author = o.author || r.a || '';
      o.citedBy.push(p.id);
      outside.set(key, o);
    }
  });
  const shared = new Map();
  eachPair(papers, p => (refs[p.id] || []).map(r => r.d || norm(r.t)), 0.6, (i, j) => shared.set(i + '-' + j, (shared.get(i + '-' + j) || 0) + 1));
  shared.forEach((n, key) => {
    if (n < MIN_SHARED_REFS) return;
    const [i, j] = key.split('-').map(Number);
    link(i, j, 'couple', Math.min(2.5, 0.35 * n), n);
  });

  eachPair(papers, p => (p.authors || []).map(norm).filter(a => a.length > 1), 1, (i, j, name) => {
    link(i, j, 'author', 0.8, (papers[i].authors || []).find(a => norm(a) === name));
  });
  // 标签越少见，说明的关系越具体
  const n = papers.length;
  const labels = new Map();
  eachPair(papers, p => [...(p.tags || []), ...(p.keywords || []), ...(p.keywordsZh || [])].map(t => { labels.set(norm(t), t); return norm(t); }), 0.6,
    (i, j, key, holders) => link(i, j, 'tag', 0.35 + 0.65 * (1 - holders / n), labels.get(key)));

  if (n > 2) {
    const vec = vectors(papers);
    const index = new Map();
    vec.forEach((v, i) => v.forEach((w, t) => (index.get(t) || index.set(t, []).get(t)).push([i, w])));
    vec.forEach((v, i) => {
      const sim = new Float64Array(n);
      v.forEach((w, t) => index.get(t).forEach(([j, u]) => { sim[j] += w * u; }));
      [...sim.keys()].filter(j => j !== i && sim[j] >= MIN_TEXT_SIM).sort((a, b) => sim[b] - sim[a]).slice(0, MAX_TEXT_NEIGHBORS)
        .forEach(j => { const e = pairs.get(i < j ? i + '-' + j : j + '-' + i); if (!e || !e.parts.text) link(i, j, 'text', Math.min(2, 3 * sim[j]), sim[j]); });
    });
  }

  const edges = [...pairs.values()];
  edges.forEach(e => { e.weight = Object.values(e.parts).reduce((s, w) => s + w, 0); });
  markStrong(papers, edges);
  return { edges, outside: [...outside.values()].filter(o => o.citedBy.length >= 2 && o.title).sort((a, b) => b.citedBy.length - a.citedBy.length) };
}

/** 同课题的论文往往两两都有点关系，全画出来是一团毛线。直接引用、以及每篇最强的几条标为 strong，布局和平时显示只用它们 */
function markStrong(papers, edges) {
  const mine = new Map(papers.map(p => [p.id, []]));
  edges.forEach(e => { e.strong = !!e.parts.cite; mine.get(e.a).push(e); mine.get(e.b).push(e); });
  mine.forEach(list => list.sort((a, b) => b.weight - a.weight).slice(0, STRONG_PER_PAPER).forEach(e => { e.strong = true; }));
}

/** 固定种子的随机数：同一个文献库每次打开，星云的形状都一样 */
function seeded(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Louvain 社群发现，返回 { 论文 id: 群号 }，群号按大小排；没有任何关联的论文是 -1 */
export function communities(papers, edges) {
  const g = new UndirectedGraph();
  papers.forEach(p => g.addNode(p.id));
  edges.forEach(e => g.addEdge(e.a, e.b, { weight: e.weight }));
  const raw = edges.length ? louvain(g, { rng: seeded(7) }) : {};
  const size = new Map();
  papers.forEach(p => { if (g.degree(p.id)) size.set(raw[p.id], (size.get(raw[p.id]) || 0) + 1); });
  const rank = new Map([...size.keys()].sort((a, b) => size.get(b) - size.get(a) || a - b).map((c, i) => [c, i]));
  return Object.fromEntries(papers.map(p => [p.id, g.degree(p.id) ? rank.get(raw[p.id]) : -1]));
}

/** 给一群论文起名：群里多、群外少的标签或关键词，取前两个 */
export function communityName(members, all) {
  const labelsOf = (p) => new Set([...(p.tags || []), ...((p.keywordsZh || []).length ? p.keywordsZh : p.keywords || [])]);
  const count = (list) => { const m = new Map(); list.forEach(p => labelsOf(p).forEach(l => m.set(l, (m.get(l) || 0) + 1))); return m; };
  const inside = count(members), total = count(all);
  const best = [...inside].filter(([, k]) => k >= 2 || members.length === 1)
    .map(([l, k]) => [l, k * k / total.get(l)]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return best.slice(0, 2).map(b => b[0]).join(' · ');
}

/**
 * ForceAtlas2 布局。每个分组有一个看不见的“引力中心”，把同组的论文轻轻拢成一团；组内远近仍由真实关系决定。
 * @param nodes  [{id, r, group}]，r 是星星半径；group 为 null 表示不归拢
 * @param links  [{a, b, weight}]
 * @param groups 分组 key 列表（空的分组也占一个位置，方便把论文拖进去）
 * @returns { pos: {id: {x,y}}, centers: {groupKey: {x,y}} }
 */
export function layout(nodes, links, groups) {
  const rand = seeded(nodes.length + 1);
  const g = new UndirectedGraph();
  const R = 60 * Math.sqrt(nodes.length + 1);
  const seat = new Map(groups.map((k, i) => [k, (i / groups.length) * Math.PI * 2]));
  groups.forEach(k => g.addNode('group:' + k, { x: Math.cos(seat.get(k)) * R, y: Math.sin(seat.get(k)) * R, size: 1 }));
  nodes.forEach(n => {
    const at = seat.has(n.group) ? g.getNodeAttributes('group:' + n.group) : { x: 0, y: 0 };
    g.addNode(n.id, { x: at.x + (rand() - .5) * R * .6, y: at.y + (rand() - .5) * R * .6, size: n.r });
    if (seat.has(n.group)) g.addEdge(n.id, 'group:' + n.group, { weight: 1.6 });
  });
  links.forEach(l => g.mergeEdge(l.a, l.b, { weight: l.weight }));

  const big = g.order > 600;
  forceAtlas2.assign(g, {
    iterations: big ? 150 : 500,
    getEdgeWeight: 'weight',
    settings: { ...forceAtlas2.inferSettings(g), gravity: .05, strongGravityMode: true, scalingRatio: 12, barnesHutOptimize: big, slowDown: 2, linLogMode: true },
  });

  // 力导向算出来的尺度随论文数和连线数变，统一成“平均每颗星占这么大一块”
  const pts = nodes.map(n => g.getNodeAttributes(n.id));
  const mid = (k) => pts.reduce((s, p) => s + p[k], 0) / (pts.length || 1);
  const cx = mid('x'), cy = mid('y');
  const spread = Math.sqrt(pts.reduce((s, p) => s + (p.x - cx) ** 2 + (p.y - cy) ** 2, 0) / (pts.length || 1)) || 1;
  const k = 46 * Math.sqrt(nodes.length) / spread;
  g.updateEachNodeAttributes((_, a) => ({ ...a, x: (a.x - cx) * k * WIDE, y: (a.y - cy) * k / WIDE }));
  noverlap.assign(g, { maxIterations: 120, inputReducer: (_, a) => ({ x: a.x, y: a.y, size: a.size }), settings: { margin: 14, ratio: 1.1, expansion: 1.1 } });

  const pick = (key) => { const { x, y } = g.getNodeAttributes(key); return { x, y }; };
  return { pos: Object.fromEntries(nodes.map(n => [n.id, pick(n.id)])), centers: Object.fromEntries(groups.map(gk => [gk, pick('group:' + gk)])) };
}

/**
 * 星星的亮度 0…1：看的次数和时间越多越亮。看一次折合 3 分钟；取对数，免得一篇精读把其他的都压暗。
 * 至少以 30 分钟为“最亮”的标准，刚开始用时随便点开一篇不会就成了最亮的星。
 */
export function brightness(papers) {
  const heat = (p) => (p.readSec || 0) / 60 + 3 * (p.readCount || (p.lastRead ? 1 : 0));   // 老记录只有 lastRead，算看过一次
  const top = Math.log1p(Math.max(30, ...papers.map(heat)));
  return new Map(papers.map(p => [p.id, (Math.log1p(heat(p)) / top) ** 1.6]));
}

/** 导出成 Gephi 的 GEXF 1.3，带位置、颜色、大小和关系种类 */
export function toGexf({ nodes, edges }) {
  const x = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cols = [['titleZh', '中文标题'], ['authors', '作者'], ['year', '年份'], ['journal', '期刊'], ['doi', 'DOI'], ['tags', '标签'], ['group', '分组'], ['reads', '阅读次数'], ['minutes', '阅读分钟']];
  const rgb = (h) => { const n = parseInt(h.slice(1), 16); return `r="${n >> 16}" g="${(n >> 8) & 255}" b="${n & 255}"`; };
  return `<?xml version="1.0" encoding="UTF-8"?>
<gexf xmlns="http://gexf.net/1.3" xmlns:viz="http://gexf.net/1.3/viz" version="1.3">
<meta><creator>Luwen</creator></meta>
<graph defaultedgetype="undirected" mode="static">
<attributes class="node">${cols.map(([k, t]) => `<attribute id="${k}" title="${t}" type="string"/>`).join('')}</attributes>
<attributes class="edge"><attribute id="kinds" title="关系" type="string"/></attributes>
<nodes>
${nodes.map(n => `<node id="${x(n.id)}" label="${x(n.label)}"><attvalues>${cols.map(([k]) => `<attvalue for="${k}" value="${x(n[k])}"/>`).join('')}</attvalues><viz:size value="${n.r.toFixed(1)}"/><viz:position x="${n.x.toFixed(1)}" y="${(-n.y).toFixed(1)}"/><viz:color ${rgb(n.color)}/></node>`).join('\n')}
</nodes>
<edges>
${edges.map((e, i) => `<edge id="${i}" source="${x(e.a)}" target="${x(e.b)}" weight="${e.weight.toFixed(3)}"${e.parts.cite ? ' type="directed"' : ''}><attvalues><attvalue for="kinds" value="${x(Object.keys(e.parts).map(k => KINDS[k].label).join('、'))}"/></attvalues></edge>`).join('\n')}
</edges>
</graph>
</gexf>
`;
}
