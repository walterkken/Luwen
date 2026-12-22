// 文献星云图：每篇论文是一颗星，有关系的论文互相吸引，同一方向的聚成一团星云。
//   · 星星越大 = 和库里其他论文的联系越多；越亮 = 看的次数和时间越多；星云颜色 = 课题 / 标签 / 自动发现的星团 / 年份
//   · 单击看摘要和最相关的论文，双击阅读，右键更多操作
//   · 按课题或标签看时，把星星拖到另一团星云的名字上 = 重新归类
//   · 滚轮 / 触控板捏合缩放，拖空白处平移；底部可以按关系种类筛选、按年份回放
// 数据和布局在 nebula-graph.js，这里只管画和交互（Canvas 2D，不依赖第三方库）。
import { api } from './api.js';
import { state, render, project, matches, tagColor, go } from './store.js';
import { esc, icon, shortAuthors, toast } from './util.js';
import { openReader, paperMenu, generate, importDialog } from './actions.js';
import { readingText } from './reading-log.js';
import { KINDS, relations, communities, communityName, layout, brightness, toGexf } from './nebula-graph.js';

const PALETTE = ['#5b9bff', '#ff7d8f', '#45d6a4', '#b98cff', '#ffb454', '#43cdf5', '#f783d0', '#a9dc62', '#ff9466', '#8f9bff'];
const GRAY = '#8d96ad';
const OUTSIDE_MAX = 15;                  // 最多显示几颗“库外常引文献”
const MODES = [['project', '课题'], ['tag', '标签'], ['cluster', '星团'], ['year', '年份']];
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

const store = {
  get mode() { return localStorage.getItem('nebulaMode') || 'project'; },
  set mode(v) { localStorage.setItem('nebulaMode', v); },
  get off() { try { return new Set(JSON.parse(localStorage.getItem('nebulaOff') || '[]')); } catch (_) { return new Set(); } },
  set off(s) { localStorage.setItem('nebulaOff', JSON.stringify([...s])); },
};

let root = null, cv = null, ctx = null;  // 画布只建一次，切走再回来还是同一张图
let W = 0, H = 0, dpr = 1;
let cam = { x: 0, y: 0, k: 1 };
let whole = true;                        // 现在是不是“看全图”：是的话窗口变大变小时跟着重新铺满
let scope = null;                        // 只看某个课题时是课题 id
let sig = '';                            // 数据没变就不重新布局
let nodes = [], byId = new Map(), edges = [], groups = [], neighbors = new Map();
let refs = null, refsFor = '';           // 参考文献列表，见 app/lib/refs.js
let hover = null, detailId = null, drag = null;
let year = null, years = null, playing = 0;
let tween = null, raf = 0;

const modeNow = () => (scope && store.mode === 'project' ? 'cluster' : store.mode);   // 单个课题里再按课题上色没有意义
const nodeTitle = (p) => p.titleZh || p.title || '';

// ---------------------------------------------------------------- 工具栏
export function mapToolbar() {
  const pr = state.route.id && project(state.route.id);
  const m = pr && store.mode === 'project' ? 'cluster' : store.mode;
  return `<h1>${pr ? esc(pr.name) : '文献星云图'}</h1><span class="sub" id="nbSub"></span><span class="spacer"></span>
    <span class="hint">${m === 'project' || m === 'tag' ? '把星星拖到星云名字上即可重新归类 · ' : ''}双击阅读</span>
    <div class="seg" id="nbMode" title="星云按什么分组和上色">${MODES.filter(([k]) => !(pr && k === 'project')).map(([k, v]) => `<button data-m="${k}" class="${m === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <button class="btn" id="nbRefs" hidden></button>
    ${pr ? `<button class="btn" id="nbCards">${icon('grid')} 卡片</button>` : ''}
    <button class="btn primary" id="btnImport">${icon('plus')} 导入 PDF</button>`;
}

export function bindMapToolbar(tb) {
  tb.querySelector('#nbMode').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { store.mode = b.dataset.m; render(); } };
  tb.querySelector('#nbRefs').onclick = fetchRefs;
  const c = tb.querySelector('#nbCards');
  if (c) c.onclick = () => { localStorage.setItem('projectView', 'cards'); go({ view: 'project', id: state.route.id }); };
  const pid = state.route.id || null;
  tb.querySelector('#btnImport').onclick = () => importDialog(pid);
}

function updateToolbar() {
  const sub = document.getElementById('nbSub'), b = document.getElementById('nbRefs');
  if (!sub || !b) return;
  sub.textContent = `${nodes.filter(n => n.paper).length} 篇 · ${edges.filter(e => !e.outside).length} 条关联`;
  const missing = refs ? state.lib.papers.filter(p => p.doi && !refs[p.id]).length : 0;
  b.hidden = !missing && !fetching;
  b.disabled = !!fetching;
  b.textContent = fetching || `补全引用关系（${missing}）`;
  b.title = '按 DOI 到 Crossref 查这些论文的参考文献，画出谁引用了谁（免费，不用 AI）';
}

// ---------------------------------------------------------------- 引用数据
let fetching = '';
async function loadRefs() {
  const key = state.libraryDir + '|' + state.lib.papers.map(p => p.id + (p.doi ? 1 : 0)).join();
  if (key === refsFor) return;
  refsFor = key;
  try { refs = await api.readRefs(); } catch (_) { refs = {}; }
  refresh();
}

async function fetchRefs() {
  fetching = '查询中…'; updateToolbar();
  try {
    const r = await api.fetchRefs();
    toast(r.ok ? `查到 ${r.withRefs} 篇的参考文献${r.ok > r.withRefs ? `，${r.ok - r.withRefs} 篇出版社没有公开` : ''}${r.failed ? `，${r.failed} 篇没查成，可以再点一次` : ''}`
      : '没连上 Crossref，检查网络后再试', { error: !r.ok });
  } catch (e) { toast('查询失败：' + e.message, { error: true }); }
  fetching = ''; refsFor = '';
  await loadRefs();
  updateToolbar();
}
api.on('refs', ({ done, total }) => { if (fetching) { fetching = `查询中 ${done}/${total}`; updateToolbar(); } });

/** 数据变了但不是由总渲染触发的（引用数据是异步来的） */
function refresh() { if (root && root.isConnected) build(); }

// ---------------------------------------------------------------- 文献 → 星星
function groupOf(p, mode, clusterOf) {
  if (mode === 'project') return (p.projects || []).find(id => project(id)) || '';
  if (mode === 'tag') return (p.tags || [])[0] || '';
  if (mode === 'cluster') return clusterOf[p.id] < 0 ? '' : 'c' + clusterOf[p.id];
  return null;
}

function yearColor(y) {     // 像恒星的颜色：老的偏红，新的偏蓝
  if (!y || !years) return GRAY;
  const stops = [[255, 118, 92], [255, 196, 120], [236, 238, 255], [104, 160, 255]];
  const t = years[1] === years[0] ? 1 : (y - years[0]) / (years[1] - years[0]);
  const i = Math.min(2, Math.floor(t * 3)), f = t * 3 - i;
  return '#' + stops[i].map((c, j) => Math.round(c + (stops[i + 1][j] - c) * f).toString(16).padStart(2, '0')).join('');
}

function makeGroups(papers, mode, groupKey) {
  if (mode === 'year') return [];
  const members = new Map();
  papers.forEach(p => { const k = groupKey.get(p.id); (members.get(k) || members.set(k, []).get(k)).push(p); });
  let list;
  if (mode === 'project') list = state.lib.projects.map((pr, i) => ({ key: pr.id, label: pr.name, color: PALETTE[i % PALETTE.length], drop: 'project' }));
  else if (mode === 'tag') list = [...members.keys()].filter(Boolean).sort((a, b) => members.get(b).length - members.get(a).length).map(t => ({ key: t, label: t, color: tagColor(t), drop: 'tag' }));
  else {
    const used = new Set();
    list = [...members.keys()].filter(Boolean).sort((a, b) => a.slice(1) - b.slice(1)).map((k, i) => {
      let label = communityName(members.get(k), papers);
      if (!label || used.has(label)) label = `星团 ${i + 1}`;
      used.add(label);
      return { key: k, label, color: PALETTE[i % PALETTE.length] };
    });
  }
  if (members.has('')) list.push({ key: '', label: mode === 'project' ? '其他（未归类）' : mode === 'tag' ? '没有标签' : '独立的星', color: GRAY, drop: mode === 'project' ? 'project' : '' });
  return list.map(g => ({ ...g, count: (members.get(g.key) || []).length }));
}

function build() {
  const mode = modeNow();
  const papers = state.lib.papers.filter(p => !scope || (p.projects || []).includes(scope));
  const next = JSON.stringify([scope, mode, refsFor, refs && Object.keys(refs).length, state.lib.projects.map(p => p.name), state.lib.tags,
    papers.map(p => [p.id, p.title, p.titleZh, p.year, p.doi, p.projects, p.tags, p.keywords, (p.abstract || '').length, (p.abstractZh || '').length])]);
  if (next === sig) {                    // 只是阅读状态之类变了：换上新记录，重画一遍
    papers.forEach(p => { byId.get(p.id).paper = p; });
    return after();
  }
  const oldScope = sig && JSON.parse(sig)[0];
  const first = !sig || oldScope !== scope;
  sig = next;

  const rel = relations(papers, refs || {});
  const ys = papers.map(p => +p.year).filter(y => y > 1000);
  years = ys.length ? [Math.min(...ys), Math.max(...ys)] : null;
  if (year != null && (!years || year < years[0] || year >= years[1])) year = null;
  const clusterOf = mode === 'cluster' ? communities(papers, rel.edges) : {};
  const groupKey = new Map(papers.map(p => [p.id, groupOf(p, mode, clusterOf)]));
  groups = makeGroups(papers, mode, groupKey);
  const colorOf = new Map(groups.map(g => [g.key, g.color]));

  // 星星大小：联系越多越大；被引用比引用别人更能说明重要
  const power = new Map(papers.map(p => [p.id, 0]));
  rel.edges.forEach(e => { power.set(e.a, power.get(e.a) + e.weight); power.set(e.b, power.get(e.b) + e.weight + (e.parts.cite || 0)); });
  const top = Math.max(1, ...power.values());
  const old = byId;
  nodes = papers.map(p => ({ id: p.id, paper: p, group: groupKey.get(p.id), r: 3.5 + 11 * (power.get(p.id) / top) ** 1.4, year: +p.year || 0,
    color: mode === 'year' ? yearColor(+p.year) : colorOf.get(groupKey.get(p.id)) }));
  const outside = rel.outside.slice(0, OUTSIDE_MAX);
  outside.forEach(o => nodes.push({ id: 'out:' + o.key, out: o, group: null, r: 3 + Math.min(5, o.citedBy.length), year: 0, color: '#ffffff' }));
  edges = rel.edges.map(e => ({ ...e, main: Object.keys(e.parts).sort((a, b) => e.parts[b] - e.parts[a])[0] }));
  outside.forEach(o => o.citedBy.forEach(id => edges.push({ a: id, b: 'out:' + o.key, weight: .7, strong: true, parts: { cite: .7 }, why: { cite: [''] }, main: 'cite', outside: true })));

  const L = layout(nodes, edges.filter(e => e.strong), groups.map(g => g.key));
  byId = new Map(nodes.map(n => [n.id, n]));
  neighbors = new Map(nodes.map(n => [n.id, []]));
  edges.forEach(e => { e.na = byId.get(e.a); e.nb = byId.get(e.b); neighbors.get(e.a).push(e); neighbors.get(e.b).push(e); });
  neighbors.forEach(list => list.sort((a, b) => b.weight - a.weight));
  groups.forEach(g => { g.center = L.centers[g.key]; g.members = nodes.filter(n => n.group === g.key); });
  const from = new Map(nodes.map(n => { const o = !first && old.get(n.id); return [n.id, o ? { x: o.x, y: o.y } : { x: L.pos[n.id].x * .25, y: L.pos[n.id].y * .25 }]; }));
  nodes.forEach(n => { const o = !first && old.get(n.id); n.a = o ? o.a : 0; Object.assign(n, from.get(n.id)); });
  setHover(null);
  if (detailId && !byId.has(detailId)) hideDetail();

  // 星星从原来的位置飘到新位置
  tween = { t0: performance.now(), ms: REDUCED.matches ? 0 : 900, from, to: L.pos, cam0: { ...cam }, cam1: fitAll(L.pos) };
  whole = true;
  if (first) { cam = { ...tween.cam1 }; tween.cam0 = { ...cam }; }
  renderChrome();
  after();
}

/** 每次总渲染都要同步的：工具栏数字、详情卡、当前选中 */
function after() {
  const lum = brightness(state.lib.papers);
  nodes.forEach(n => { if (n.paper) n.lum = lum.get(n.id) || 0; });
  updateToolbar();
  if (detailId) showDetail(detailId);
  paint();
}

// ---------------------------------------------------------------- 外壳
export function renderMap(view) {
  if (!state.lib.papers.length) {
    view.innerHTML = `<div class="empty-state"><span class="ico">${icon('nebula')}</span><div class="big">还没有文献</div><div>导入 PDF 后，每篇论文会变成一颗星，相关的论文会聚成星云。</div></div>`;
    return;
  }
  if (!root) createRoot();
  if (!view.contains(root)) view.replaceChildren(root);
  scope = state.route.id && project(state.route.id) ? state.route.id : null;
  resize();
  build();
  loadRefs();
}

function createRoot() {
  root = document.createElement('div');
  root.className = 'nb';
  root.innerHTML = `<canvas></canvas><div class="nb-groups"></div>
    <div class="nb-key">越大：和其他论文联系越多<br>越亮：看的次数和时间越多</div>
    <div class="nb-bar">
      <div class="nb-box nb-zoom"><button data-z="-" title="缩小">−</button><button data-z="fit" title="看全图">${icon('focus')}</button><button data-z="+" title="放大">＋</button></div>
      <div class="nb-box nb-kinds"></div>
      <div class="nb-box nb-time"></div>
      <div class="nb-box"><button data-z="gexf" title="导出 GEXF 文件，可以用 Gephi 打开继续分析">导出到 Gephi</button></div>
    </div>
    <aside class="nb-detail" hidden></aside>`;
  cv = root.querySelector('canvas');
  ctx = cv.getContext('2d');
  new ResizeObserver(() => { if (resize()) { if (whole && nodes.length) { if (tween && tween.cam1) tween.cam1 = fitAll(); else cam = fitAll(); } paint(); } }).observe(root);
  bind();
}

function resize() {
  const w = root.clientWidth, h = root.clientHeight, d = devicePixelRatio || 1;
  if (!w || !h || (w === W && h === H && d === dpr)) return false;
  W = w; H = h; dpr = d;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  sky = null;
  return true;
}

function renderChrome() {
  const drops = groups.map((g, i) => `<button class="nb-group" data-i="${i}" ${g.drop ? `data-drop="${g.drop}"` : ''} style="--c:${g.color}" title="看这一团">${esc(g.label)}<span>${g.count}</span></button>`);
  root.querySelector('.nb-groups').innerHTML = drops.join('');
  groups.forEach((g, i) => { g.el = root.querySelector(`.nb-group[data-i="${i}"]`); g.w = g.el.offsetWidth; g.h = g.el.offsetHeight; });
  const off = store.off;
  const count = (k) => edges.filter(e => e.parts[k] && !e.outside).length;
  const outs = nodes.filter(n => n.out).length;
  root.querySelector('.nb-kinds').innerHTML = Object.entries(KINDS).filter(([k]) => count(k))
    .map(([k, v]) => `<button data-kind="${k}" class="${off.has(k) ? '' : 'on'}" style="--c:${v.color}" title="显示或隐藏这种关系"><i></i>${v.label} ${count(k)}</button>`).join('')
    + (outs ? `<button data-kind="outside" class="${off.has('outside') ? '' : 'on'}" style="--c:#fff" title="被库里至少两篇论文引用、但还没收进来的文献"><i class="ring"></i>库外常引 ${outs}</button>` : '')
    || '<span>论文之间还没有关联</span>';
  renderTime();
}

function renderTime() {
  const box = root.querySelector('.nb-time');
  box.hidden = !years || years[0] === years[1];
  if (box.hidden) return;
  box.innerHTML = `<button data-play title="按年份回放文献怎样一步步增多">${playing ? '❚❚' : '▶'}</button><input type="range" min="${years[0]}" max="${years[1]}" value="${year ?? years[1]}" aria-label="只看这一年及以前的论文"><span>${year == null ? `${years[0]}–${years[1]}` : '到 ' + year}</span>`;
}

function setYear(y) {
  year = y == null || y >= years[1] ? null : y;
  root.querySelector('.nb-time input').value = year ?? years[1];
  root.querySelector('.nb-time span').textContent = year == null ? `${years[0]}–${years[1]}` : '到 ' + year;
  paint();
}

function togglePlay() {
  if (playing) { clearInterval(playing); playing = 0; return renderTime(); }
  let y = year == null ? years[0] : year;
  setYear(y);
  playing = setInterval(() => {
    if (!root.isConnected) return togglePlay();
    setYear(++y);
    if (y >= years[1]) togglePlay();
  }, 800);
  renderTime();
}

// ---------------------------------------------------------------- 镜头
function fitCam(pts) {
  if (!pts.length) return { x: 0, y: 0, k: 1 };
  const x0 = Math.min(...pts.map(p => p.x - p.r)), x1 = Math.max(...pts.map(p => p.x + p.r));
  const y0 = Math.min(...pts.map(p => p.y - p.r)), y1 = Math.max(...pts.map(p => p.y + p.r));
  const padX = 90, top = 70, bottom = 100;        // 上面留给星云名字，下面留给控制条
  const k = Math.max(.12, Math.min(1.9, (W - 2 * padX) / (x1 - x0 || 1), (H - top - bottom) / (y1 - y0 || 1)));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (bottom - top) / 2 / k, k };
}
/** 看全图（包括还没有论文的课题的位置） */
const fitAll = (pos) => fitCam(nodes.filter(nodeOn).map(n => ({ ...(pos ? pos[n.id] : { x: n.x, y: n.y }), r: n.r })).concat(groups.map(g => ({ ...g.center, r: 20 }))));
function flyTo(to, all = false) { whole = all; tween = { t0: performance.now(), ms: REDUCED.matches ? 0 : 450, cam0: { ...cam }, cam1: to }; paint(); }
function zoomAt(sx, sy, f) {
  const k = Math.max(.1, Math.min(6, cam.k * f));
  cam.x += (sx - W / 2) * (1 / cam.k - 1 / k); cam.y += (sy - H / 2) * (1 / cam.k - 1 / k); cam.k = k;
  if (tween) tween.cam1 = null;
  whole = false;
  paint();
}
const X = (x) => (x - cam.x) * cam.k + W / 2;
const Y = (y) => (y - cam.y) * cam.k + H / 2;

// ---------------------------------------------------------------- 画
const sprites = new Map();
/** 预先画好的光斑：glow = 星星的光晕，cloud = 带絮状纹理的星云 */
function sprite(kind, color) {
  const key = kind + color;
  if (sprites.has(key)) return sprites.get(key);
  const S = kind === 'glow' ? 64 : 192, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), n = parseInt(color.slice(1), 16);
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - S / 2 + .5, y - S / 2 + .5) / (S / 2), i = (y * S + x) * 4;
    let a = d >= 1 ? 0 : (1 - d) ** 2;
    if (kind === 'glow') a = d >= 1 ? 0 : (1 - d) ** 2.6;
    else a *= .25 + 1.5 * fbm(x / S * 6, y / S * 6) ** 2.6 * 1.6;
    img.data[i] = n >> 16; img.data[i + 1] = (n >> 8) & 255; img.data[i + 2] = n & 255; img.data[i + 3] = Math.min(255, a * 255);
  }
  g.putImageData(img, 0, 0);
  sprites.set(key, c);
  return c;
}
function hash(x, y) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = (t) => t * t * (3 - 2 * t);
  const m = (a, b, t) => a + (b - a) * t;
  return m(m(hash(i, j), hash(i + 1, j), s(u)), m(hash(i, j + 1), hash(i + 1, j + 1), s(u)), s(v));
}
function fbm(x, y) { return noise(x, y) * .5 + noise(x * 2 + 9, y * 2 + 3) * .28 + noise(x * 4 + 5, y * 4 + 8) * .15 + noise(x * 8, y * 8) * .07; }

let sky = null;
function drawSky() {
  if (!sky) {
    sky = document.createElement('canvas'); sky.width = cv.width; sky.height = cv.height;
    const g = sky.getContext('2d');
    const bg = g.createRadialGradient(sky.width * .5, sky.height * .42, 0, sky.width * .5, sky.height * .5, Math.max(sky.width, sky.height) * .75);
    bg.addColorStop(0, '#131a35'); bg.addColorStop(.55, '#0b1024'); bg.addColorStop(1, '#060814');
    g.fillStyle = bg; g.fillRect(0, 0, sky.width, sky.height);
    for (let i = 0, n = W * H / 3200; i < n; i++) {       // 远处的小星点，只是背景
      g.fillStyle = `rgba(205,215,255,${.08 + .3 * hash(i, 3) ** 3})`;
      const s = (.5 + .7 * hash(i, 4)) * dpr;
      g.fillRect(hash(i, 1) * sky.width, hash(i, 2) * sky.height, s, s);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(sky, 0, 0);
}

let mist = null;
function drawClouds() {
  // 星云本来就是糊的，在四分之一大小的画布上画再放大
  mist = mist || document.createElement('canvas');
  const mw = Math.ceil(W / 4), mh = Math.ceil(H / 4);
  if (mist.width !== mw || mist.height !== mh) { mist.width = mw; mist.height = mh; }
  const g = mist.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, mw, mh); g.globalCompositeOperation = 'lighter';
  nodes.forEach((n, i) => {
    if (n.out || n.a < .02) return;
    const R = (125 + n.r * 6) * cam.k / 4, x = X(n.x) / 4, y = Y(n.y) / 4;
    if (x < -R || y < -R || x > mw + R || y > mh + R) return;
    g.setTransform(1, 0, 0, 1, x, y); g.rotate(hash(i, 11) * 6.28);
    g.globalAlpha = .42 * n.a; g.drawImage(sprite('cloud', n.color), -R, -R, R * 2, R * 2);
  });
  ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(mist, 0, 0, W, H); ctx.restore();
}

/** 现在该突出哪些星星；null 表示都正常显示 */
function focusSet() {
  if (!hover && state.search) return new Set(nodes.filter(n => n.paper && matches(n.paper, state.search)).map(n => n.id));
  const id = hover || detailId;
  return id && byId.has(id) ? new Set([id, ...litEdges(id).map(e => (e.a === id ? e.b : e.a))]) : null;
}
/** 点中一颗星时点亮的线：所有引用关系，加上最强的十来条；全点亮会糊成一片 */
const litEdges = (id) => neighbors.get(id).filter(edgeOn).filter((e, i) => i < 12 || e.parts.cite);
let offKinds = store.off;
const edgeOn = (e) => (e.outside ? !offKinds.has('outside') : Object.keys(e.parts).some(k => !offKinds.has(k)));
const nodeOn = (n) => (n.out ? !offKinds.has('outside') && year == null : year == null || !n.year || n.year <= year);

function paint() { if (!raf) raf = requestAnimationFrame(frame); }

function frame(now) {
  raf = 0;
  if (!root.isConnected || !W) return;
  let moving = false;
  if (tween) {
    const t = tween.ms ? Math.min(1, (now - tween.t0) / tween.ms) : 1, s = 1 - (1 - Math.max(0, t)) ** 3;
    if (tween.to) nodes.forEach(n => { if (drag && drag.node === n) return; const a = tween.from.get(n.id), b = tween.to[n.id]; n.x = a.x + (b.x - a.x) * s; n.y = a.y + (b.y - a.y) * s; });
    if (tween.cam1) for (const k of ['x', 'y', 'k']) cam[k] = tween.cam0[k] + (tween.cam1[k] - tween.cam0[k]) * s;
    if (t >= 1) tween = null; else moving = true;
  }
  const focus = focusSet(), lit = hover || detailId;
  for (const n of nodes) {
    const want = nodeOn(n) ? (focus && !focus.has(n.id) ? .16 : 1) : 0;
    if (REDUCED.matches || Math.abs(want - n.a) < .02) n.a = want; else { n.a += (want - n.a) * .18; moving = true; }
  }

  drawSky();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawClouds();
  drawEdges(lit);
  drawStars(lit);
  const boxes = placeGroups();
  drawLabels(lit, focus, boxes);
  if (moving) paint();
}

function drawEdges(lit) {
  ctx.lineCap = 'round';
  const bright = new Set(lit && byId.has(lit) ? litEdges(lit) : []);
  const strong = edges.reduce((n, e) => n + (e.strong ? 1 : 0), 0);
  const base = Math.max(.03, Math.min(.3, 1.6 / Math.sqrt(strong))), gain = Math.min(1, Math.sqrt(500 / strong));   // 线少时画亮一点，线多时画淡一点
  const batches = new Map();             // 颜色和浓淡相同的线一次画完，上千条也不卡
  for (const e of edges) {
    const on = bright.has(e);
    if ((!on && !e.strong) || !edgeOn(e)) continue;      // 平时只画主要的线；点中一颗星时把它的线点亮
    const { na, nb } = e;
    let a = Math.min(na.a, nb.a) * (on ? .85 : lit ? .5 * base : Math.min(.5, base + .07 * e.weight * gain));
    if (e.outside && !on) a *= .5;
    if (a < .015) continue;
    const x1 = X(na.x), y1 = Y(na.y), x2 = X(nb.x), y2 = Y(nb.y);
    if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > W || Math.max(y1, y2) < 0 || Math.min(y1, y2) > H) continue;
    const kind = !offKinds.has(e.main) || e.outside ? e.main : Object.keys(e.parts).find(k => !offKinds.has(k));
    const alpha = Math.ceil(a * 20) / 20, key = kind + alpha + on + !!e.outside;
    let batch = batches.get(key);
    if (!batch) batches.set(key, batch = { path: new Path2D(), kind, alpha, on, dash: e.outside, arrows: [] });
    const cx = (x1 + x2) / 2 + (y2 - y1) * .12, cy = (y1 + y2) / 2 - (x2 - x1) * .12;
    batch.path.moveTo(x1, y1); batch.path.quadraticCurveTo(cx, cy, x2, y2);
    if (on && e.parts.cite && !offKinds.has('cite')) batch.arrows.push([x2, y2, Math.atan2(y2 - cy, x2 - cx), nb.r * star() + 5]);
  }
  for (const b of [...batches.values()].sort((p, q) => p.on - q.on)) {
    ctx.globalAlpha = b.alpha; ctx.strokeStyle = KINDS[b.kind].color; ctx.lineWidth = b.on ? 1.6 : .7 + b.alpha;
    ctx.setLineDash(b.dash ? [3, 4] : []);
    ctx.stroke(b.path);
    ctx.fillStyle = KINDS.cite.color;
    for (const [x, y, ang, r] of b.arrows) {             // 箭头指向被引用的那篇
      const px = x - Math.cos(ang) * r, py = y - Math.sin(ang) * r;
      ctx.beginPath(); ctx.moveTo(px, py);
      ctx.lineTo(px - 9 * Math.cos(ang - .4), py - 9 * Math.sin(ang - .4)); ctx.lineTo(px - 9 * Math.cos(ang + .4), py - 9 * Math.sin(ang + .4)); ctx.fill();
    }
  }
  ctx.setLineDash([]); ctx.globalAlpha = 1;
}

/** 放大时星星长得比距离慢，缩小时也不会小到看不见 */
const star = () => Math.max(.3, Math.min(1.5, cam.k ** .6));

function drawStars(lit) {
  for (const n of nodes) {
    if (n.a < .02) continue;
    const x = X(n.x), y = Y(n.y), r = n.r * star();
    if (x < -80 || y < -80 || x > W + 80 || y > H + 80) continue;
    ctx.globalAlpha = n.a;
    if (n.out) {
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.2; ctx.setLineDash([2.5, 2.5]);
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    } else {
      ctx.globalCompositeOperation = 'lighter';
      const L = n.lum, g = r * (2.6 + 4.6 * L);                   // 没看过的只有淡淡一点光，看得越多光晕越大越亮
      ctx.globalAlpha = n.a * (.4 + .6 * L); ctx.drawImage(sprite('glow', n.color), x - g, y - g, g * 2, g * 2);
      if (L > .45) {                                              // 常看的论文带十字星芒
        const s = r * (1.5 + 5 * L), w = Math.max(.8, r * .13);
        ctx.globalAlpha = n.a * (L - .3); ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(x - s, y); ctx.lineTo(x, y - w); ctx.lineTo(x + s, y); ctx.lineTo(x, y + w); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x - w, y); ctx.lineTo(x, y + s); ctx.lineTo(x + w, y); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = n.a * (.5 + .5 * L); ctx.fillStyle = n.color; ctx.beginPath(); ctx.arc(x, y, r * .7, 0, 7); ctx.fill();
      if (L) { ctx.globalAlpha = n.a * Math.min(1, .35 + L); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r * (.25 + .5 * L), 0, 7); ctx.fill(); }
    }
    if (n.id === lit || n.id === state.selected) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 7); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/** 星云的名字放在这一团的上沿，互相挤到时往上让 */
function placeGroups() {
  const boxes = [];
  for (const g of groups) {
    const ms = g.members.filter(n => n.a > .02);
    // 以离中心最近的七成星星为准，个别跑到别处去的不会把名字带偏
    const core = ms.sort((p, q) => Math.hypot(p.x - g.center.x, p.y - g.center.y) - Math.hypot(q.x - g.center.x, q.y - g.center.y)).slice(0, Math.ceil(ms.length * .7));
    const c = core.length ? { x: core.reduce((s, n) => s + n.x, 0) / core.length, y: Math.min(...core.map(n => n.y - n.r)) } : g.center;
    const b = { x: X(c.x) - g.w / 2, y: Y(c.y) - g.h - 12, w: g.w, h: g.h };
    for (let i = 0; i < 12 && boxes.some(o => hit(o, b)); i++) b.y -= g.h / 2 + 2;
    g.el.style.transform = `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px)`;
    g.el.classList.toggle('dim', !ms.length && !drag);
    boxes.push(b);
  }
  return boxes;
}
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function drawLabels(lit, focus, boxes) {
  const rank = (n) => (n.id === lit ? 1e6 : 0) + (focus && focus.has(n.id) ? 1e3 : 0) + (n.out ? -50 : 0) + n.r;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
  let room = Math.max(12, 14 * cam.k ** 2);           // 缩小时只写大星星的名字，放大了再逐渐写全
  for (const n of nodes.filter(n => n.a > .5).sort((a, b) => rank(b) - rank(a))) {
    const x = X(n.x), y = Y(n.y) + n.r * star() + 6, main = n.id === lit;
    if (x < 0 || y < 0 || x > W || y > H) continue;
    if (n.out && !main && !(focus && focus.has(n.id)) && cam.k < 1.3) continue;
    ctx.font = `${main ? 600 : 400} ${main ? 13.5 : 12}px ${FONT}`;
    const text = clip(n.out ? n.out.title : nodeTitle(n.paper), main ? 340 : 170);
    const w = ctx.measureText(text).width, b = { x: x - w / 2 - 4, y: y - 2, w: w + 8, h: 18 };
    if (!main && (boxes.some(o => hit(o, b)) || (!(focus && focus.has(n.id)) && room-- <= 0))) continue;
    boxes.push(b);
    ctx.globalAlpha = n.a * (n.out && !main ? .7 : 1);
    ctx.strokeStyle = 'rgba(6,9,22,.85)'; ctx.lineWidth = 3.5; ctx.strokeText(text, x, y);
    ctx.fillStyle = main ? '#fff' : '#d5dbef'; ctx.fillText(text, x, y);
  }
  ctx.globalAlpha = 1;
}
const FONT = getComputedStyle(document.documentElement).getPropertyValue('--ui') || 'sans-serif';
const clips = new Map();
function clip(s, max) {
  const key = ctx.font + max + s;
  if (!clips.has(key)) {
    let t = s;
    if (ctx.measureText(s).width > max) { while (t && ctx.measureText(t + '…').width > max) t = t.slice(0, -1); t = t.trimEnd() + '…'; }
    clips.set(key, t);
  }
  return clips.get(key);
}

// ---------------------------------------------------------------- 交互
function at(ev) { const r = root.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; }
function pickNode(sx, sy) {
  let best = null, bd = Infinity;
  for (const n of nodes) {
    if (!nodeOn(n)) continue;
    const d = Math.hypot(X(n.x) - sx, Y(n.y) - sy);
    if (d < Math.max(12, n.r * star() + 5) && d < bd) { best = n; bd = d; }
  }
  return best;
}

function setHover(id) { if (id !== hover) { hover = id; cv.style.cursor = id ? 'pointer' : ''; paint(); } }

function bind() {
  root.addEventListener('wheel', (e) => {
    if (e.target.closest('.nb-detail')) return;
    e.preventDefault();
    // 触控板双指滑动 = 平移；捏合（系统会带上 ctrl）、⌘+滚轮、普通鼠标滚轮 = 缩放
    const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100);
    if (e.ctrlKey || e.metaKey) zoomAt(...at(e), Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * .01));
    else if (mouse) zoomAt(...at(e), e.deltaY < 0 ? 1.18 : 1 / 1.18);
    else { cam.x += e.deltaX / cam.k; cam.y += e.deltaY / cam.k; whole = false; if (tween) tween.cam1 = null; paint(); }
  }, { passive: false });

  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const [sx, sy] = at(e), node = pickNode(sx, sy);
    drag = { node, sx, sy, cx: cam.x, cy: cam.y, x: node && node.x, y: node && node.y, moved: false, over: null };
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    const [sx, sy] = at(e);
    if (!drag) {
      const n = pickNode(sx, sy), id = n ? n.id : null;
      setHover(id);
      return;
    }
    if (!drag.moved && Math.hypot(sx - drag.sx, sy - drag.sy) < 5) return;
    if (!drag.moved) { drag.moved = true; hover = drag.node && drag.node.id; root.classList.add(drag.node ? 'dragging' : 'panning'); }
    if (tween) tween.cam1 = null;
    if (!drag.node) { whole = false; cam.x = drag.cx - (sx - drag.sx) / cam.k; cam.y = drag.cy - (sy - drag.sy) / cam.k; return paint(); }
    drag.node.x = drag.x + (sx - drag.sx) / cam.k; drag.node.y = drag.y + (sy - drag.sy) / cam.k;
    const over = drag.node.paper ? dropAt(e.clientX, e.clientY, drag.node) : null;
    if (over !== drag.over) {
      if (drag.over) drag.over.el.classList.remove('drop-on');
      if (over) over.el.classList.add('drop-on');
      drag.over = over;
    }
    paint();
  });
  const end = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    root.classList.remove('dragging', 'panning');
    if (d.over) d.over.el.classList.remove('drop-on');
    if (e.type === 'pointercancel') { if (d.node) { d.node.x = d.x; d.node.y = d.y; } }
    else if (!d.moved) { if (d.node) select(d.node); else { hideDetail(); state.selected = null; } }
    else if (d.over) moveTo(d.node.paper, d.node.group || null, d.over);
    if (d.moved && tween && tween.to && d.node) tween.to[d.node.id] = { x: d.node.x, y: d.node.y };
    setHover(null); paint();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', () => { if (!drag) setHover(null); });
  cv.addEventListener('dblclick', (e) => { const n = pickNode(...at(e)); if (n && n.paper) openReader(n.id); else if (n) openOutside(n.out); });
  cv.addEventListener('contextmenu', (e) => { const n = pickNode(...at(e)); if (n && n.paper) { e.preventDefault(); paperMenu(n.id, e.clientX, e.clientY); } });

  root.addEventListener('click', (e) => {
    const g = e.target.closest('.nb-group'), z = e.target.closest('[data-z]'), k = e.target.closest('[data-kind]');
    if (g) { const { members, center } = groups[+g.dataset.i]; flyTo(fitCam(members.length ? members : [{ ...center, r: 60 }])); }
    else if (k) {
      const kind = k.dataset.kind; offKinds.has(kind) ? offKinds.delete(kind) : offKinds.add(kind);
      store.off = offKinds; k.classList.toggle('on', !offKinds.has(kind)); after();
    } else if (e.target.closest('[data-play]')) togglePlay();
    else if (z && z.dataset.z === 'fit') flyTo(fitAll(), true);
    else if (z && z.dataset.z === 'gexf') exportGexf();
    else if (z) zoomAt(W / 2, H / 2, z.dataset.z === '+' ? 1.3 : 1 / 1.3);
  });
  root.querySelector('.nb-time').addEventListener('input', (e) => { if (playing) togglePlay(); setYear(+e.target.value); });
}

function dropAt(cx, cy, node) {
  const el = document.elementsFromPoint(cx, cy).find(x => x.matches('.nb-group[data-drop]'));
  const g = el && groups[+el.dataset.i];
  return g && g.key !== node.group ? g : null;
}

/** 拖到某团星云的名字上：课题视图 = 从原课题移过去，标签视图 = 换成这个主标签 */
async function moveTo(p, from, g) {
  const name = nodeTitle(p).slice(0, 24);
  try {
    if (g.drop === 'project') {
      const projects = (p.projects || []).filter(x => x !== from);
      if (g.key && !projects.includes(g.key)) projects.unshift(g.key);
      await api.updatePaper(p.id, { projects });
      toast(g.key ? `${name}：移到“${g.label}”` : `${name}：移出课题`);
    } else {
      await api.setPaperTags(p.id, [g.key, ...(p.tags || []).filter(t => t !== g.key)]);
      toast(`${name}：标签“${g.label}”`);
    }
  } catch (e) { toast('没有移动成功：' + e.message, { error: true }); }
}

async function exportGexf() {
  const label = new Map(groups.map(g => [g.key, g.label]));
  const list = nodes.filter(n => n.paper).map(n => ({ id: n.id, label: n.paper.title, titleZh: n.paper.titleZh, authors: (n.paper.authors || []).join('; '), year: n.paper.year,
    journal: n.paper.journal, doi: n.paper.doi, tags: (n.paper.tags || []).join('; '), group: label.get(n.group) || '', reads: n.paper.readCount || 0, minutes: Math.round((n.paper.readSec || 0) / 60), x: n.x, y: n.y, r: n.r, color: n.color }));
  try {
    const f = await api.saveText('文献星云图.gexf', toGexf({ nodes: list, edges: edges.filter(e => !e.outside) }));
    if (f) toast('已导出，可以用 Gephi 打开：' + f.split(/[\\/]/).pop());
  } catch (e) { toast('导出失败：' + e.message, { error: true }); }
}

// ---------------------------------------------------------------- 详情卡
function select(n) {
  state.selected = n.paper ? n.id : null;
  showDetail(n.id);
  // 卡片会挡住右侧：选中的星星在卡片底下时把画面往左挪
  const left = W - 340 - 48, sx = X(n.x);
  if (sx > left) flyTo({ ...cam, x: cam.x + (sx - left + 40) / cam.k });
}

function hideDetail() { detailId = null; root.querySelector('.nb-detail').hidden = true; paint(); }

function openOutside(o) { api.openExternal(o.doi ? 'https://doi.org/' + o.doi : 'https://scholar.google.com/scholar?q=' + encodeURIComponent(o.title)); }

function reasons(e, id) {
  const out = [];
  if (e.parts.cite) out.push(e.a === id ? '这篇引用了它' : '它引用了这篇');
  if (e.parts.couple) out.push(`共同引用 ${e.why.couple[0]} 篇`);
  if (e.parts.author) out.push('同作者 ' + e.why.author.slice(0, 2).join('、'));
  if (e.parts.tag) out.push(e.why.tag.slice(0, 3).join('、'));
  if (e.parts.text) out.push(`内容相近 ${Math.round(e.why.text[0] * 100)}%`);
  return out.join(' · ');
}

function showDetail(id) {
  const n = byId.get(id), d = root.querySelector('.nb-detail');
  if (!n) return hideDetail();
  const keep = detailId === id ? d.scrollTop : 0;
  detailId = id;
  d.hidden = false;
  const close = `<button class="icon-btn x" data-act="close" title="关闭">${icon('x')}</button>`;
  const row = (m, sub) => `<button class="nb-rel" data-to="${esc(m.id)}"><i style="background:${m.color}"></i><span><b>${esc(nodeTitle(m.paper))}</b><small>${esc(sub)}</small></span></button>`;
  if (n.out) {
    const o = n.out;
    d.innerHTML = `${close}<div class="meta">库外常引文献 · 库里 ${o.citedBy.length} 篇引用了它</div><h4>${esc(o.title)}</h4>
      <div class="meta">${esc([o.author, o.year, o.doi].filter(Boolean).join(' · '))}</div>
      <div class="row"><button class="btn primary" data-act="web">${o.doi ? '打开原文网页' : '在 Google 学术里找'}</button></div>
      <h5>引用它的论文</h5>${o.citedBy.map(x => row(byId.get(x), [shortAuthors(byId.get(x).paper.authors), byId.get(x).paper.year].filter(Boolean).join(' · '))).join('')}`;
  } else {
    const p = n.paper, ready = p.status === 'ready';
    const rel = neighbors.get(id).filter(e => !e.outside).slice(0, 6);
    d.innerHTML = `${close}<h4>${esc(p.title)}</h4>${p.titleZh ? `<div class="zh">${esc(p.titleZh)}</div>` : ''}
      <div class="meta">${esc([shortAuthors(p.authors), p.year, p.journalShort || p.journal].filter(Boolean).join(' · '))}<br>${readingText(p)}</div>
      ${(p.tags || []).length ? `<div class="chips">${p.tags.map(t => `<span class="chip"><i class="dot" style="background:${tagColor(t)}"></i>${esc(t)}</span>`).join('')}</div>` : ''}
      <p class="abs">${esc(p.abstractZh || p.abstract || '（没有摘要）')}</p>
      <div class="row"><button class="btn primary" data-act="open">${ready ? '打开阅读' : '看首页题录'}</button>${ready ? '' : `<button class="btn" data-act="gen">${p.lang === 'zh' ? '生成阅读版' : '翻译全文'}</button>`}</div>
      ${rel.length ? `<h5>最相关的论文</h5>${rel.map(e => row(e.a === id ? e.nb : e.na, reasons(e, id))).join('')}` : ''}`;
  }
  d.scrollTop = keep;
  d.onclick = (e) => {
    const to = e.target.closest('[data-to]'), a = e.target.closest('[data-act]');
    if (to) { const m = byId.get(to.dataset.to); select(m); flyTo({ ...cam, x: m.x + 170 / cam.k, y: m.y }); }
    else if (a && a.dataset.act === 'close') { state.selected = null; hideDetail(); }
    else if (a && a.dataset.act === 'open') openReader(id);
    else if (a && a.dataset.act === 'gen') generate(id);
    else if (a && a.dataset.act === 'web') openOutside(n.out);
  };
  paint();
}
