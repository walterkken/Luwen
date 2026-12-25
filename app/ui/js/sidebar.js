// 侧边栏（一栏，像访达侧栏）：文献（全部 / 最近阅读 / 文献关系网络图）、可折叠的“领域 ▸ 课题”树、其他（未归类）、标签。
// 点领域看这个领域的全部论文，点 ▸ 收起/展开课题。可把文献拖到课题上，把课题拖到领域上。
import { api } from './api.js';
import { state, go, project, area } from './store.js';
import { esc, icon, menu, prompt, confirmBox, toast } from './util.js';
import { newProject, toggleProject } from './actions.js';

const nav = () => document.getElementById('sbNav');

function item({ ico, dot, name, count, on, attrs = '', chevron }) {
  return `<button class="sb-item${on ? ' on' : ''}" ${attrs}>
    ${dot ? `<i class="dot" style="background:${dot}"></i>` : `<span class="ico">${icon(ico)}</span>`}
    <span class="name">${esc(name)}</span>${count != null ? `<span class="count">${count}</span>` : ''}${chevron ? '<span class="chev">›</span>' : ''}</button>`;
}

const areas = () => state.lib.areas || [];
const papersIn = (pid) => state.lib.papers.filter(p => (p.projects || []).includes(pid)).length;
const curRoute = () => state.route.view === 'reader' ? (state.readerFrom || {}) : state.route;

// 领域可折叠（记在 localStorage），默认展开
const collapsed = () => new Set(JSON.parse(localStorage.getItem('sbCollapsed') || '[]'));
function toggleArea(id) {
  const c = collapsed();
  c.has(id) ? c.delete(id) : c.add(id);
  localStorage.setItem('sbCollapsed', JSON.stringify([...c]));
  renderSidebar();
}

export function renderSidebar() {
  const cur = curRoute();
  const P = state.lib.papers;
  const closed = collapsed();

  let h = `<div class="sb-group">文献</div>`;
  h += item({ ico: 'list', name: '全部文献', count: P.length, on: cur.view === 'all', attrs: 'data-go="all"' });
  h += item({ ico: 'clock', name: '最近阅读', count: P.filter(p => p.lastRead).length, on: cur.view === 'recent', attrs: 'data-go="recent"' });
  h += item({ ico: 'map', name: '文献关系网络图', on: cur.view === 'map' && !cur.id, attrs: 'data-go="map"' });

  h += `<div class="sb-group">领域 · 课题<button title="新建领域" data-act="newarea">＋</button></div>`;
  for (const a of areas()) {
    const list = state.lib.projects.filter(pr => pr.areaId === a.id);
    const ids = new Set(list.map(pr => pr.id));
    const n = P.filter(p => (p.projects || []).some(id => ids.has(id))).length;
    const open = !closed.has(a.id);
    h += `<div class="sb-tree${open ? ' open' : ''}">`;
    h += `<button class="sb-item sb-areaitem${cur.view === 'area' && cur.id === a.id ? ' on' : ''}" data-go="area" data-id="${a.id}" data-area="${a.id}">
      <span class="disc" data-act="fold" data-id="${a.id}" title="${open ? '收起' : '展开'}">▸</span>
      <span class="ico">${icon('folder')}</span><span class="name">${esc(a.name)}</span><span class="count">${n}</span></button>`;
    if (open) {
      h += list.map(pr => item({ ico: 'grid', name: pr.name, count: papersIn(pr.id),
        on: (cur.view === 'project' || cur.view === 'map') && cur.id === pr.id,
        attrs: `data-go="project" data-id="${pr.id}" data-proj="${pr.id}" draggable="true"` }).replace('class="sb-item', 'class="sb-item sb-sub')).join('');
      h += `<button class="sb-item sb-sub sb-add" data-act="newproj" data-area="${a.id}" data-noarea="1"><span class="ico">${icon('plus')}</span><span class="name">新建课题</span></button>`;
    }
    h += `</div>`;
  }
  const other = P.filter(p => !(p.projects || []).some(id => project(id))).length;
  h += item({ ico: 'tray', name: '其他（未归类）', count: other, on: cur.view === 'other', attrs: 'data-go="other" data-other="1"' });

  if (state.lib.tags.length) {
    h += `<div class="sb-group">标签</div>`;
    for (const t of state.lib.tags) {
      const n = P.filter(p => (p.tags || []).includes(t.name)).length;
      h += item({ dot: t.color, name: t.name, count: n, on: cur.view === 'tag' && cur.id === t.name, attrs: `data-go="tag" data-id="${esc(t.name)}" data-tag="${esc(t.name)}"` });
    }
  }
  nav().innerHTML = h;
}

function onClick(e) {
  const fold = e.target.closest('[data-act="fold"]');
  if (fold) { e.stopPropagation(); return toggleArea(fold.dataset.id); }
  const b = e.target.closest('[data-go], [data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'newproj') return newProject(b.dataset.area);
  if (act === 'newarea') return (async () => { const n = await prompt('新领域名称', '', '例如：电力系统、机器学习'); if (n) { const a = await api.addArea(n); if (a && a.id) go({ view: 'area', id: a.id }); } })();
  let v = b.dataset.go;
  // 课题记住上次用的是卡片还是文献关系网络图
  if (v === 'project' && localStorage.getItem('projectView') === 'map') v = 'map';
  go({ view: v, id: b.dataset.id || null });
}

function onMenu(e) {
  const b = e.target.closest('[data-proj], [data-tag], [data-area]:not([data-noarea])');
  if (!b) return;
  e.preventDefault();
  if (b.dataset.proj) {
    const id = b.dataset.proj, pr = project(id);
    menu([
      { label: '重命名…', action: async () => { const v = await prompt('重命名课题', pr.name); if (v) api.renameProject(id, v); } },
      { header: '移到领域' },
      ...areas().map(a => ({ label: (a.id === pr.areaId ? '✓ ' : '　') + a.name, action: () => api.setProjectArea(id, a.id) })),
      '-',
      { label: '删除课题（不删文献）…', action: async () => { if (await confirmBox('删除课题', `删除“${pr.name}”？其中的文献仍保留在“全部文献”里。`, '删除', true)) { await api.removeProject(id); go({ view: 'all' }, { replace: true }); } } },
    ], e.clientX, e.clientY);
  } else if (b.dataset.area) {
    const id = b.dataset.area, a = area(id);
    menu([
      { label: '重命名领域…', action: async () => { const n = await prompt('重命名领域', a.name); if (n) api.renameArea(id, n); } },
      { label: '在这个领域新建课题…', action: () => newProject(id) },
      '-',
      { label: '删除领域（课题移到别的领域）…', disabled: areas().length <= 1, action: async () => { if (await confirmBox('删除领域', `删除“${a.name}”？里面的课题会移到“${areas().find(x => x.id !== id).name}”，论文不受影响。`, '删除', true)) { await api.removeArea(id).catch(err => toast(err.message, { error: true })); go({ view: 'all' }, { replace: true }); } } },
    ], e.clientX, e.clientY);
  } else {
    const name = b.dataset.tag;
    const colors = ['#FF9F0A', '#30B0C7', '#AF52DE', '#34C759', '#FF3B30', '#0A84FF', '#FF2D55', '#8E8E93'];
    menu([
      { header: '标签颜色' },
      ...colors.map(c => ({ label: '● ' + c, action: () => api.setTagColor(name, c) })),
      '-',
      { label: '删除标签', action: async () => { if (await confirmBox('删除标签', `从所有文献上去掉“${name}”？`, '删除', true)) api.removeTag(name); } },
    ], e.clientX, e.clientY);
  }
}

// 拖放：文献 → 课题（加入课题）/ 其他（移出所有课题）；课题 → 领域（换领域）
const PAPER = 'application/x-lit-paper', PROJ = 'application/x-lit-project';
function target(e) {
  const t = e.dataTransfer.types;
  if (t.includes(PAPER)) return e.target.closest('[data-proj], [data-other]');
  if (t.includes(PROJ)) return e.target.closest('[data-area]:not([data-noarea])');
  return null;
}
function onDragOver(e) {
  const b = target(e);
  if (b) { e.preventDefault(); b.classList.add('drop-target'); }
}
function onDragLeave(e) { const b = e.target.closest('.drop-target'); b && b.classList.remove('drop-target'); }
async function onDrop(e) {
  const b = target(e);
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  b.classList.remove('drop-target');
  const pid = e.dataTransfer.getData(PAPER), prj = e.dataTransfer.getData(PROJ);
  if (pid) {
    const p = state.lib.papers.find(x => x.id === pid);
    if (!p) return;
    if (b.dataset.proj) { if (!(p.projects || []).includes(b.dataset.proj)) await toggleProject(pid, b.dataset.proj); }
    else for (const id of (p.projects || [])) await toggleProject(pid, id);
  } else if (prj && b.dataset.area) {
    await api.setProjectArea(prj, b.dataset.area);
    toast(`课题“${(project(prj) || {}).name}”移到“${(area(b.dataset.area) || {}).name}”`);
  }
}

export function initSidebar() {
  for (const el of [nav()]) {
    el.addEventListener('click', onClick);
    el.addEventListener('contextmenu', onMenu);
    el.addEventListener('dragover', onDragOver);
    el.addEventListener('dragleave', onDragLeave);
    el.addEventListener('drop', onDrop);
  }
  nav().addEventListener('dragstart', (e) => {
    const b = e.target.closest('[data-proj]');
    if (b) { e.dataTransfer.setData(PROJ, b.dataset.proj); e.dataTransfer.effectAllowed = 'move'; }
  });
}
