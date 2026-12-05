// 脉络图：用思维导图的样子管理文献。
//   文献库 → 项目 → 分组（按标签 / 按年份 / 不分组）→ 论文
//   · 拖论文到另一个项目或分组上 = 重新归类（项目和标签都会跟着改）
//   · 单击论文看摘要卡片，双击进入阅读，右键更多操作
//   · 拖空白处平移，触控板捏合 / ⌘+滚轮缩放，点节点右侧的圆点收起/展开
// 纯 DOM + SVG，不依赖第三方库。
import { api } from './api.js';
import { state, render, project, matches, tagColor, go } from './store.js';
import { esc, icon, shortAuthors, toast } from './util.js';
import { openReader, paperMenu, generate, importDialog } from './actions.js';

const PALETTE = ['#0a60c8', '#c2410c', '#15803d', '#7e22ce', '#be123c', '#0e7490', '#a16207', '#4d7c0f'];
const COL = { root: 0, area: 190, project: 380, group: 610, paper: 810 };
const H = { root: 46, area: 42, project: 40, group: 32, paper: 50 };
const GAP = 10;

let view_ = null;
let tf = { x: 40, y: 40, k: 1 };
const tfByKey = {};
let detailId = null;

try { Object.assign(state.mapCollapsed, JSON.parse(localStorage.getItem('mapCollapsed') || '{}')); } catch (_) {}
const groupMode = () => localStorage.getItem('mapGroup') || 'tag';

// ---------------------------------------------------------------- 工具栏
export function mapToolbar() {
  const r = state.route;
  const pr = r.id && project(r.id);
  const g = groupMode();
  return `<h1>${pr ? esc(pr.name) : '脉络图'}</h1><span class="sub">${pr ? '脉络图' : '全部项目'}</span><span class="spacer"></span>
    <span class="hint">拖动论文到别的分支即可重新归类 · 双击阅读</span>
    <div class="seg" id="mmGroup">${[['tag', '按标签'], ['year', '按年份'], ['none', '不分组']].map(([k, v]) => `<button data-g="${k}" class="${g === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <button class="icon-btn" id="mmFit" title="适应窗口">${icon('focus')}</button>
    ${pr ? `<button class="btn" id="mmCards">${icon('grid')} 卡片</button>` : ''}
    <button class="btn primary" id="btnImport">${icon('plus')} 导入 PDF</button>`;
}

export function bindMapToolbar(tb) {
  tb.querySelector('#mmGroup').onclick = (e) => { const b = e.target.closest('[data-g]'); if (!b) return; localStorage.setItem('mapGroup', b.dataset.g); render(); };
  tb.querySelector('#mmFit').onclick = () => fit(true);
  const c = tb.querySelector('#mmCards'); if (c) c.onclick = () => { localStorage.setItem('projectView', 'cards'); go({ view: 'project', id: state.route.id }); };
  tb.querySelector('#btnImport').onclick = () => importDialog(state.route.id || null);
}

// ---------------------------------------------------------------- 数据 → 树
function buildTree() {
  const r = state.route;
  const papers = state.lib.papers.filter(p => matches(p, state.search));
  const g = groupMode();
  const mkPaper = (p, parentKey, projId) => ({ type: 'paper', key: parentKey + '/' + p.id, paper: p, projId, children: [] });
  const groupsOf = (list, parentKey, projId) => {
    const sorted = list.slice().sort((a, b) => (b.year || 0) - (a.year || 0) || (a.title || '').localeCompare(b.title || ''));
    if (g === 'none') return sorted.map(p => mkPaper(p, parentKey, projId));
    const buckets = new Map(), loose = [];
    for (const p of sorted) {
      const k = g === 'year' ? String(p.year || '年份未知') : (p.tags || [])[0];
      if (!k) { loose.push(p); continue; }
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(p);
    }
    const keys = [...buckets.keys()].sort((a, b) => (g === 'year' ? b.localeCompare(a) : buckets.get(b).length - buckets.get(a).length));
    return [
      ...keys.map(k => {
        const key = parentKey + '/#' + k;
        return { type: 'group', key, label: k, tag: g === 'tag' ? k : null, projId, count: buckets.get(k).length, children: buckets.get(k).map(p => mkPaper(p, key, projId)) };
      }),
      ...loose.map(p => mkPaper(p, parentKey, projId)),
    ];
  };
  const projNode = (pr, i) => {
    const key = 'p:' + pr.id;
    const list = papers.filter(p => (p.projects || []).includes(pr.id));
    return { type: 'project', key, label: pr.name, projId: pr.id, color: PALETTE[i % PALETTE.length], count: list.length, children: groupsOf(list, key, pr.id) };
  };
  if (r.id && project(r.id)) {
    const i = state.lib.projects.findIndex(p => p.id === r.id);
    const n = projNode(project(r.id), i);
    return { ...n, type: 'root', color: n.color };
  }
  const projNodes = state.lib.projects.map(projNode);
  const kids = (state.lib.areas || []).map(a => {
    const ps = projNodes.filter(n => (project(n.projId) || {}).areaId === a.id);
    return { type: 'area', key: 'a:' + a.id, label: a.name, count: ps.reduce((s, n) => s + n.count, 0), children: ps };
  });
  projNodes.filter(n => !(state.lib.areas || []).some(a => a.id === (project(n.projId) || {}).areaId)).forEach(n => kids.push(n));
  const loose = papers.filter(p => !(p.projects || []).length);
  if (loose.length) kids.push({ type: 'project', key: 'p:_none', label: '其他', projId: null, color: '#8e8e93', count: loose.length, children: groupsOf(loose, 'p:_none', null) });
  return { type: 'root', key: 'root', label: '我的文献库', count: papers.length, children: kids };
}

// ---------------------------------------------------------------- 布局（从左到右的树）
function layout(root) {
  const nodes = [], links = [];
  const C = state.route.id ? { root: 0, area: 0, project: 0, group: 230, paper: 440 } : COL;   // 单个课题时没有领域层，列靠拢
  let y = 0;
  const walk = (n, parent) => {
    const collapsed = n.type !== 'root' && state.mapCollapsed[n.key];
    const kids = collapsed ? [] : n.children;
    n.x = C[n.type]; n.h = H[n.type]; n.collapsed = collapsed;
    if (!kids.length) { n.y = y; y += n.h + GAP; }
    else {
      kids.forEach(c => walk(c, n));
      const first = kids[0], last = kids[kids.length - 1];
      n.y = (first.y + first.h / 2 + last.y + last.h / 2) / 2 - n.h / 2;
      if (n.y < first.y - 2 && n.type !== 'root') { /* 居中即可 */ }
    }
    nodes.push(n);
    if (parent) links.push([parent, n]);
  };
  walk(root, null);
  return { nodes, links, height: y, width: C.paper + 330 };
}

// ---------------------------------------------------------------- 渲染
function nodeHtml(n) {
  const tog = n.type !== 'root' && n.type !== 'paper' && n.children.length
    ? `<button class="mm-tog" data-tog="${esc(n.key)}" title="${n.collapsed ? '展开' : '收起'}">${n.collapsed ? n.children.length : '−'}</button>` : '';
  const style = `left:${n.x}px;top:${n.y}px;height:${n.h}px`;
  if (n.type === 'paper') {
    const p = n.paper;
    const st = state.jobs[p.id] ? 'gen' : p.status;
    return `<div class="mm-node mm-paper${state.selected === p.id ? ' sel' : ''}" style="${style}" data-pid="${p.id}" data-key="${esc(n.key)}" data-proj="${n.projId || ''}">
      <i class="st ${st}"></i><div class="tt"><div class="t1">${esc(p.titleZh || p.title)}</div>
      <div class="t2">${esc([p.year, shortAuthors(p.authors), p.journalShort || p.journal].filter(Boolean).join(' · '))}</div></div></div>`;
  }
  if (n.type === 'group') {
    const dot = n.tag ? `<i class="dot" style="background:${tagColor(n.tag)}"></i>` : '';
    return `<div class="mm-node mm-group" style="${style}" data-key="${esc(n.key)}" data-drop="group" data-proj="${n.projId || ''}" data-tag="${esc(n.tag || '')}">${dot}<span>${esc(n.label)}</span><span class="c">${n.count}</span>${tog}</div>`;
  }
  const cls = n.type === 'root' ? 'mm-root' : n.type === 'area' ? 'mm-area' : 'mm-project';
  const drop = n.type === 'project' || (n.type === 'root' && n.projId) ? `data-drop="project" data-proj="${n.projId || ''}"` : '';
  return `<div class="${'mm-node ' + cls}" style="${style};--c:${n.color || '#1d1d1f'}" data-key="${esc(n.key)}" ${drop}><span>${esc(n.label)}</span><span class="c">${n.count}</span>${tog}</div>`;
}

function linkPath(a, b) {
  const x1 = a.x + (a.w || 0), y1 = a.y + a.h / 2, x2 = b.x - 4, y2 = b.y + b.h / 2;
  const mx = (x1 + x2) / 2;
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
}

export function renderMap(view, fresh) {
  view_ = view;
  const key = state.route.id || 'all';
  if (!state.lib.papers.length) {
    view.innerHTML = `<div class="empty-state"><span class="ico">${icon('map')}</span><div class="big">还没有文献</div><div>导入 PDF 后，这里会按“项目 → 标签 → 论文”画成一张脉络图。</div></div>`;
    return;
  }
  const tree = buildTree();
  const L = layout(tree);
  view.innerHTML = `<div class="mm" id="mm"><div class="mm-canvas" id="mmCanvas" style="width:${L.width}px;height:${L.height}px">
      <svg class="mm-links" width="${L.width}" height="${L.height}"></svg>
      ${L.nodes.map(nodeHtml).join('')}</div>
    <div class="mm-zoom"><button data-z="-">−</button><span id="mmK"></span><button data-z="+">＋</button></div>
    <aside class="mm-detail" id="mmDetail" hidden></aside></div>`;
  // 量出节点实际宽度再画连线
  const canvas = view.querySelector('#mmCanvas');
  const byKey = {};
  canvas.querySelectorAll('.mm-node').forEach(el => { byKey[el.dataset.key] = el.offsetWidth; });
  L.nodes.forEach(n => { n.w = byKey[n.key] || 0; });
  canvas.querySelector('svg').innerHTML = L.links.map(([a, b]) => {
    const c = (b.type === 'project' ? b.color : null) || colorOf(a, L) || '#b9b6ad';
    return `<path d="${linkPath(a, b)}" stroke="${c}" />`;
  }).join('');

  if (fresh || !tfByKey[key]) { tfByKey[key] = tf = { x: 40, y: 30, k: 1 }; requestAnimationFrame(() => fit(false)); }
  else tf = tfByKey[key];
  apply();
  bind(view);
  if (detailId && state.lib.papers.some(p => p.id === detailId)) showDetail(detailId); else detailId = null;
}

function colorOf(n, L) {
  // 往上找项目颜色
  let cur = n;
  const parentOf = new Map(L.links.map(([a, b]) => [b, a]));
  while (cur && cur.type !== 'project' && cur.type !== 'root') cur = parentOf.get(cur);
  return cur && cur.color;
}

function apply() {
  const c = view_ && view_.querySelector('#mmCanvas');
  if (!c) return;
  c.style.transform = `translate(${tf.x}px, ${tf.y}px) scale(${tf.k})`;
  const k = view_.querySelector('#mmK'); if (k) k.textContent = Math.round(tf.k * 100) + '%';
}

function fit(animate) {
  const mm = view_ && view_.querySelector('#mm'), c = view_ && view_.querySelector('#mmCanvas');
  if (!mm || !c) return;
  const W = mm.clientWidth - 60, Hh = mm.clientHeight - 60;
  const k = Math.max(0.35, Math.min(1.1, W / c.offsetWidth, Hh / c.offsetHeight));
  tf.k = k; tf.x = 30 + Math.max(0, (W - c.offsetWidth * k) / 2); tf.y = 30 + Math.max(0, (Hh - c.offsetHeight * k) / 2);
  if (animate) { c.style.transition = 'transform .35s ease'; setTimeout(() => { c.style.transition = ''; }, 380); }
  apply();
}

function zoomAt(cx, cy, factor) {
  const k = Math.max(0.25, Math.min(2.5, tf.k * factor));
  tf.x = cx - (cx - tf.x) * (k / tf.k); tf.y = cy - (cy - tf.y) * (k / tf.k); tf.k = k;
  apply();
}

// ---------------------------------------------------------------- 交互
function bind(view) {
  const mm = view.querySelector('#mm');
  mm.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = mm.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.01));
    else { tf.x -= e.deltaX; tf.y -= e.deltaY; apply(); }
  }, { passive: false });
  view.querySelector('.mm-zoom').onclick = (e) => {
    const b = e.target.closest('[data-z]'); if (!b) return;
    zoomAt(mm.clientWidth / 2, mm.clientHeight / 2, b.dataset.z === '+' ? 1.2 : 1 / 1.2);
  };

  mm.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.mm-zoom, .mm-detail, .mm-tog')) return;
    const paperEl = e.target.closest('.mm-paper');
    const x0 = e.clientX, y0 = e.clientY, tx = tf.x, ty = tf.y;
    let moved = false, ghost = null, over = null;
    mm.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      if (!paperEl) { tf.x = tx + dx; tf.y = ty + dy; apply(); mm.classList.add('panning'); return; }
      // 拖论文
      if (!ghost) {
        ghost = paperEl.cloneNode(true); ghost.classList.add('mm-ghost');
        ghost.style.left = ghost.style.top = '0'; ghost.style.width = paperEl.offsetWidth + 'px';
        document.body.appendChild(ghost); paperEl.classList.add('dragging'); mm.classList.add('dragging-paper');
      }
      ghost.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY - 18}px)`;
      ghost.style.display = 'none';
      const t = document.elementFromPoint(ev.clientX, ev.clientY);
      ghost.style.display = '';
      const target = t && t.closest('[data-drop]');
      if (over && over !== target) over.classList.remove('drop-on');
      over = target; if (over) over.classList.add('drop-on');
    };
    const up = async () => {
      mm.removeEventListener('pointermove', move); mm.removeEventListener('pointerup', up); mm.removeEventListener('pointercancel', up);
      mm.classList.remove('panning', 'dragging-paper');
      if (ghost) { ghost.remove(); paperEl.classList.remove('dragging'); }
      if (over) over.classList.remove('drop-on');
      if (!moved) { if (paperEl) select(paperEl.dataset.pid); else hideDetail(); return; }
      if (paperEl && over) await moveTo(paperEl.dataset.pid, paperEl.dataset.proj || null, over);
    };
    mm.addEventListener('pointermove', move); mm.addEventListener('pointerup', up); mm.addEventListener('pointercancel', up);
  });

  mm.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tog]');
    if (!t) return;
    const k = t.dataset.tog;
    if (state.mapCollapsed[k]) delete state.mapCollapsed[k]; else state.mapCollapsed[k] = 1;
    try { localStorage.setItem('mapCollapsed', JSON.stringify(state.mapCollapsed)); } catch (_) {}
    renderMap(view_, false);
  });
  mm.addEventListener('dblclick', (e) => { const p = e.target.closest('.mm-paper'); if (p) openReader(p.dataset.pid); });
  mm.addEventListener('contextmenu', (e) => { const p = e.target.closest('.mm-paper'); if (p) { e.preventDefault(); paperMenu(p.dataset.pid, e.clientX, e.clientY); } });
}

function select(id) {
  state.selected = id;
  let sel = null;
  view_.querySelectorAll('.mm-paper').forEach(el => { const on = el.dataset.pid === id; el.classList.toggle('sel', on); if (on && !sel) sel = el; });
  showDetail(id);
  // 卡片挡住了选中的论文：把图往左挪一点
  const d = view_.querySelector('#mmDetail');
  if (sel && d && !d.hidden) {
    const a = sel.getBoundingClientRect(), b = d.getBoundingClientRect();
    if (a.right > b.left - 16 && a.top < b.bottom && a.bottom > b.top) {
      tf.x -= a.right - b.left + 28;
      const c = view_.querySelector('#mmCanvas');
      c.style.transition = 'transform .3s ease'; setTimeout(() => { c.style.transition = ''; }, 320);
      apply();
    }
  }
}

function hideDetail() { detailId = null; const d = view_ && view_.querySelector('#mmDetail'); if (d) d.hidden = true; }

function showDetail(id) {
  const p = state.lib.papers.find(x => x.id === id);
  const d = view_.querySelector('#mmDetail');
  if (!p || !d) return;
  detailId = id;
  const ready = p.status === 'ready';
  d.hidden = false;
  d.innerHTML = `<button class="icon-btn x" data-act="close">${icon('x')}</button>
    <h4>${esc(p.title)}</h4>${p.titleZh ? `<div class="zh">${esc(p.titleZh)}</div>` : ''}
    <div class="meta">${esc([shortAuthors(p.authors), p.year, p.journalShort || p.journal].filter(Boolean).join(' · '))}</div>
    ${(p.tags || []).length ? `<div class="chips">${p.tags.map(t => `<span class="chip"><i class="dot" style="background:${tagColor(t)}"></i>${esc(t)}</span>`).join('')}</div>` : ''}
    <p class="abs">${esc(p.abstractZh || p.abstract || '（没有摘要）')}</p>
    <div class="row"><button class="btn primary" data-act="open">${ready ? '打开阅读' : '生成并阅读'}</button>${ready ? '' : '<button class="btn" data-act="gen">只生成</button>'}</div>`;
  d.onclick = (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'close') hideDetail();
    if (a.dataset.act === 'open') openReader(id);
    if (a.dataset.act === 'gen') generate(id);
  };
}

/** 拖到某个项目/分组上：从原项目移到新项目；落在标签分组上顺便打上该标签 */
async function moveTo(pid, fromProj, el) {
  const p = state.lib.papers.find(x => x.id === pid);
  if (!p) return;
  const toProj = el.dataset.proj || null;
  const tag = el.dataset.drop === 'group' ? el.dataset.tag : '';
  let projects = (p.projects || []).slice();
  if (fromProj !== toProj) {
    if (fromProj) projects = projects.filter(x => x !== fromProj);
    if (toProj && !projects.includes(toProj)) projects.push(toProj);
  }
  const changes = [];
  if (projects.join() !== (p.projects || []).join()) { await api.updatePaper(pid, { projects }); changes.push(toProj ? '移到“' + (project(toProj) || {}).name + '”' : '移出项目'); }
  if (tag && (p.tags || [])[0] !== tag) {
    const tags = [tag, ...(p.tags || []).filter(t => t !== tag)];
    await api.setPaperTags(pid, tags); changes.push('标签“' + tag + '”');
  }
  if (changes.length) toast((p.titleZh || p.title).slice(0, 24) + '：' + changes.join('，'));
}
