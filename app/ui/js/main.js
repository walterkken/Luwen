// 入口：路由、总渲染、拖入 PDF、快捷键、后端事件
import { api } from './api.js';
import { state, subscribe, render, refresh, applySnapshot, go } from './store.js';
import { hydrateIcons, icon, toast, debounce } from './util.js';
import { initSidebar, renderSidebar } from './sidebar.js';
import { toolbarForList, bindListToolbar, renderTable, renderCards, patchProgress } from './library-views.js';
import { readerToolbar, bindReaderToolbar, renderReader, patchGenProgress, applyTheme, onKey } from './reader.js';
import { settingsToolbar, renderSettings } from './settings-view.js';
import { importPaths, openReader, paperMenu } from './actions.js';
import { initSheet, setReading, updatePeek } from './sheet.js';
import { cleanupNetwork, mapToolbar, bindMapToolbar, renderMap } from './mindmap.js';
import { renderAiChip, maybeOnboardAi } from './ai-ui.js';
import { paper } from './store.js';
// 拖 PDF 到侧栏：课题上 = 直接放进这个课题；领域上 = 在这个领域里自动归类；“其他”上 = 不归类
function sidebarDropTarget(target) {
  const b = target && target.closest && target.closest('#sidebar [data-proj], #sidebar [data-area]:not([data-noarea]), #sidebar [data-other]');
  if (!b) return null;
  if (b.dataset.proj) { const pr = state.lib.projects.find(x => x.id === b.dataset.proj); return { el: b, projectId: b.dataset.proj, label: `放进课题“${pr ? pr.name : ''}”` }; }
  if (b.dataset.area) { const a = (state.lib.areas || []).find(x => x.id === b.dataset.area); return { el: b, autoClassify: true, areaId: b.dataset.area, label: `在“${a ? a.name : ''}”里自动归类` }; }
  return { el: b, noClassify: true, label: '放进“其他（未归类）”' };
}

const $ = (id) => document.getElementById(id);
let lastViewKey = '';

function viewKey(r) {
  return r.view + '|' + (r.id || '');
}

// 文献库（管理模式）一直在底下，阅读页是盖在上面的一张纸（sheet.js）
function libRoute() {
  return state.route.view === 'reader' ? (state.readerFrom || { view: 'all', id: null }) : state.route;
}

const SB_BTN = () => `<button class="icon-btn nodrag tb-sb" data-sbshow title="显示侧边栏（⌘\\）">${icon('sidebar')}</button>`;

function renderLibrary() {
  const r = libRoute();
  const tb = $('toolbar'), view = $('view');
  const key = viewKey(r);
  const saved = state.route;
  state.route = r;                  // 列表视图都按 state.route 取数据
  try {
    if (r.view !== 'map') cleanupNetwork();
    if (r.view === 'settings') {
      tb.innerHTML = settingsToolbar();
      if (key !== lastViewKey) renderSettings(view);
    } else if (r.view === 'map') {
      tb.innerHTML = mapToolbar(); bindMapToolbar(tb);
      renderMap(view, key !== lastViewKey);
    } else {
      tb.innerHTML = toolbarForList(); bindListToolbar(tb);
      const scroll = key === lastViewKey ? view.scrollTop : 0;
      if (['project', 'area', 'other', 'tag'].includes(r.view)) renderCards(view); else renderTable(view);
      view.scrollTop = scroll;
    }
  } finally { state.route = saved; }
  tb.insertAdjacentHTML('afterbegin', SB_BTN());   // 侧边栏收起时显示（CSS 控制）
  lastViewKey = key;
}

let lastReaderKey = '';
function renderAll() {
  const r = state.route;
  if (r.view !== 'reader') state.readerFrom = r;
  renderSidebar();
  const reading = r.view === 'reader';
  // 阅读时底下的文献库不用每次都重画（省掉大表格重排），回来时再画
  if (!reading || !lastViewKey) renderLibrary();
  if (reading) {
    state.readerId = r.id;
    const tb = $('rToolbar');
    tb.innerHTML = readerToolbar(); bindReaderToolbar(tb);
    renderReader($('rView'));
    lastReaderKey = r.id;
  }
  setReading(reading);
  const rp = state.readerId && paper(state.readerId);
  updatePeek(!reading && rp ? (rp.titleZh || rp.title) : '');
  renderAiChip();
  hydrateIcons();
}

/** 管理 ⇄ 阅读 */
export function toggleMode() {
  if (state.route.view === 'reader') go(state.readerFrom || { view: 'all' });
  else if (state.readerId && paper(state.readerId)) go({ view: 'reader', id: state.readerId });
}

// ---------------- 拖入 PDF
function initDrop() {
  let depth = 0;
  const dz = $('dropzone');
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++; dz.classList.add('on');
    $('dropHint').textContent = '按内容自动归类';
  });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) { dz.classList.remove('on'); document.querySelectorAll('#sidebar .drop-target').forEach(x => x.classList.remove('drop-target')); } });
  let lastHint = '';
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const sh = sidebarDropTarget(e.target);
    const hint = sh ? sh.label : '按内容自动归类（要指定课题，拖到左侧栏的课题上）';
    if (hint !== lastHint) { $('dropHint').textContent = hint; lastHint = hint; }
    document.querySelectorAll('#sidebar .drop-target').forEach(x => x !== (sh && sh.el) && x.classList.remove('drop-target'));
    if (sh) sh.el.classList.add('drop-target');
  });
  window.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; dz.classList.remove('on');
    const files = [...e.dataTransfer.files].filter(f => /\.pdf$/i.test(f.name));
    if (!files.length) return toast('只能导入 PDF 文件', { error: true });
    const paths = api.pathForFile ? files.map(f => api.pathForFile(f)) : await api.uploadFiles(files);
    document.querySelectorAll('#sidebar .drop-target').forEach(x => x.classList.remove('drop-target'));
    const sh = sidebarDropTarget(e.target);
    if (sh) return importPaths(paths, sh.projectId || null, { autoClassify: !!sh.autoClassify, areaId: sh.areaId || null, noClassify: !!sh.noClassify });
    importPaths(paths, null, { autoClassify: true });   // 不管在哪个视图，都按内容自动归类；要指定课题就拖到左侧栏的课题上
  });
}

// 侧边栏收起后，左上角会出现一个“显示侧边栏”按钮（原按钮在侧边栏里，会跟着藏起来）
let lastKeyToggle = 0;   // ⌘\ 可能同时被网页和原生菜单收到，菜单那次要跳过
function toggleSidebar(hide) {
  $('app').classList.toggle('sb-hidden', hide);
  render();   // 工具栏里的“显示侧边栏”按钮跟着出现/消失
}

// ---------------- 快捷键
function initKeys() {
  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); if (state.route.view === 'reader') return; $('search').focus(); $('search').select(); return; }
    // 用 e.code：中文输入法下 ⌘\ 的 e.key 会变成“、”
    if (mod && (e.key === '\\' || e.code === 'Backslash')) { e.preventDefault(); lastKeyToggle = Date.now(); toggleSidebar(); return; }
    if (mod && e.key === ',') { e.preventDefault(); go({ view: 'settings' }); return; }
    if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); toggleMode(); return; }
    if (e.target.closest('input, textarea, select')) return;
    if (state.route.view === 'reader') return onKey(e, toggleMode);
    if (e.key === 'Enter' && state.selected) { openReader(state.selected); e.preventDefault(); }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && state.route.view !== 'settings') {
      const rows = [...document.querySelectorAll('#view tr[data-id], #view .card[data-id]')];
      if (!rows.length) return;
      let i = rows.findIndex(r => r.dataset.id === state.selected);
      i = e.key === 'ArrowDown' ? Math.min(rows.length - 1, i + 1) : Math.max(0, i - 1);
      state.selected = rows[i].dataset.id;
      rows.forEach(r => r.classList.toggle('sel', r === rows[i]));
      rows[i].scrollIntoView({ block: 'nearest' });
      e.preventDefault();
    }
  });
}

async function boot() {
  document.body.classList.add('platform-' + (navigator.platform.startsWith('Mac') ? 'mac' : 'win'));
  hydrateIcons();
  $('btnSidebar').innerHTML = icon('sidebar');
  $('btnSidebar').onclick = () => toggleSidebar(true);
  $('toolbar').addEventListener('click', (e) => { if (e.target.closest('[data-sbshow]')) toggleSidebar(false); });
  $('btnSettings').onclick = () => go({ view: 'settings' });
  $('search').addEventListener('input', debounce((e) => {
    state.search = e.target.value.trim();
    if (state.route.view === 'reader' || state.route.view === 'settings') go({ view: 'all' }); else render();
  }, 150));
  initSidebar(); initDrop(); initKeys();
  initSheet({
    open: () => toggleMode(),
    close: () => toggleMode(),
    canOpen: () => !!(state.readerId && paper(state.readerId)),
  });
  window.__toggleMode = toggleMode;   // reader.js 的按钮和 iframe 里的快捷键用
  subscribe(renderAll);

  api.on('toggle-sidebar', () => { if (Date.now() - lastKeyToggle > 300) toggleSidebar(); });
  api.on('changed', (snap) => { applySnapshot(snap); render(); });
  api.on('front-start', ({ id, open }) => { if (open) openReader(id); });
  api.on('ai', (ai) => { state.ai = ai; renderAiChip(); maybeOnboardAi(); document.dispatchEvent(new CustomEvent('ai-status')); });
  api.on('job', (j) => {
    if (j.stage === 'import') {
      toast(j.message, { key: 'import', pct: j.pct, error: j.pct < 0 });
      return;
    }
    if (j.pct < 0 || j.pct >= 100) delete state.jobs[j.id]; else state.jobs[j.id] = j;
    // 只更新进度条，不整页重画（避免卡片翻面状态、滚动位置丢失）
    const done = state.route.view === 'reader' ? patchGenProgress($('rView'), j.id) : patchProgress($('view'), j.id);
    if (!done && j.pct >= 0 && j.pct < 100) render();
  });

  await refresh();
  applyTheme();
  maybeOnboardAi();
  if (!state.lib.projects.length && !state.lib.papers.length) toast('欢迎！先把几篇 PDF 拖进窗口试试。');
}

boot().catch(e => { document.body.innerHTML = `<pre style="padding:30px;color:#c00">启动失败：${e.message}\n${e.stack}</pre>`; });
