// 首页顶部的“文献夹”：像访达里的文件夹。
//   第一层：每个课题一个文件夹 + “其他”（没归进任何课题的）
//   第二层：点开文件夹，里面摆着论文（封面缩略图 + 标题），双击阅读
//   把 PDF 拖到这块区域 → 导入并自动归类（AI，不可用时按关键词）；拖到某个文件夹上 → 直接放进那个课题
//   把论文图标拖到别的文件夹上 → 换课题
import { api } from './api.js';
import { state, render, project, area } from './store.js';
import { esc, toast, menu, prompt, confirmBox } from './util.js';
import { openReader, paperMenu, importPaths } from './actions.js';

const OTHER = '_other';
// 位置：{ area, project }；都为空 = 第一层（领域）；area = '_other' 表示“其他”
let at = { area: null, project: null };
let collapsed = false;
try { collapsed = localStorage.getItem('shelfCollapsed') === '1'; at = JSON.parse(localStorage.getItem('shelfAt') || 'null') || at; } catch (_) {}
const saveAt = () => { try { localStorage.setItem('shelfAt', JSON.stringify(at)); } catch (_) {} };

const FOLDER_SVG = `<svg viewBox="0 0 64 52" class="fold-svg"><path class="fb" d="M4 8a4 4 0 0 1 4-4h15l5 5h28a4 4 0 0 1 4 4v31a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path class="ff" d="M4 16a4 4 0 0 1 4-4h48a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/></svg>`;
const PDF_SVG = `<svg viewBox="0 0 40 52" class="pdf-svg"><path d="M4 2h22l12 12v34a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#fff" stroke="#c9c6bf"/><path d="M26 2v12h12" fill="#eceae5" stroke="#c9c6bf"/><rect x="6" y="30" width="20" height="10" rx="2" fill="#e5484d"/><text x="16" y="38" font-size="7" font-weight="700" fill="#fff" text-anchor="middle" font-family="-apple-system,sans-serif">PDF</text></svg>`;

const areas = () => state.lib.areas || [];
const projectsIn = (areaId) => state.lib.projects.filter(pr => pr.areaId === areaId);
const papersIn = (projectId) => state.lib.papers.filter(p => (p.projects || []).includes(projectId));
const loosePapers = () => state.lib.papers.filter(p => !(p.projects || []).length);
const papersInArea = (areaId) => { const ids = new Set(projectsIn(areaId).map(p => p.id)); return state.lib.papers.filter(p => (p.projects || []).some(x => ids.has(x))); };

function fileTile(p) {
  const img = p.cover ? `<img src="${api.fileUrl(p.folder, p.cover)}" alt="" loading="lazy" draggable="false">` : PDF_SVG;
  const job = state.jobs[p.id];
  const badge = job || p.status === 'generating' ? '<i class="fbadge gen">翻译中</i>' : p.status === 'ready' ? '' : '<i class="fbadge">未翻译</i>';
  return `<div class="ftile${state.selected === p.id ? ' sel' : ''}" data-fid="${p.id}" draggable="true" title="${esc(p.title)}">
    <div class="fthumb${p.cover ? ' img' : ''}">${img}${badge}</div>
    <div class="fname">${esc(p.titleZh || p.title)}</div><div class="fmeta">${esc([p.year, p.journalShort].filter(Boolean).join(' · '))}</div></div>`;
}
const folderTile = (attrs, name, meta, cls = '') => `<div class="folder ${cls}" ${attrs}>${FOLDER_SVG}<div class="fname">${esc(name)}</div><div class="fmeta">${esc(meta)}</div></div>`;
const addTile = (act, label) => `<div class="folder add" data-shelf="${act}"><div class="add-ico">＋</div><div class="fname">${label}</div></div>`;

function validate() {
  if (at.area && at.area !== OTHER && !area(at.area)) at = { area: null, project: null };
  if (at.project && !project(at.project)) at.project = null;
}

export function shelfHtml() {
  validate();
  const ar = at.area && at.area !== OTHER ? area(at.area) : null;
  const pr = at.project ? project(at.project) : null;
  let crumb = '<a data-shelf="root">文献夹</a>';
  if (at.area === OTHER) crumb += ' <span class="sep">›</span> <b>其他</b>';
  if (ar) crumb += ` <span class="sep">›</span> ${pr ? `<a data-shelf="area">${esc(ar.name)}</a>` : `<b>${esc(ar.name)}</b>`}`;
  if (pr) crumb += ` <span class="sep">›</span> <b>${esc(pr.name)}</b> <span class="muted">${papersIn(pr.id).length} 篇</span>`;
  const hint = pr ? `拖进来的 PDF 直接放进“${esc(pr.name)}”` : ar ? `拖进来的 PDF 会在“${esc(ar.name)}”里自动归类` : '把 PDF 拖进来会自动归类';
  const head = `<div class="shelf-head">
      <button class="shelf-tog" data-shelf="toggle" title="${collapsed ? '展开' : '收起'}"><svg viewBox="0 0 12 12" width="11" height="11" style="transform:rotate(${collapsed ? -90 : 0}deg);transition:transform .15s"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <span class="crumb">${crumb}</span><span class="spacer"></span><span class="hint">${hint}</span></div>`;
  if (collapsed) return `<section class="shelf collapsed" id="shelf">${head}</section>`;
  let body;
  if (pr) body = `<div class="shelf-grid files" data-dropfolder="p:${pr.id}">${papersIn(pr.id).map(fileTile).join('') || '<div class="shelf-empty">这个课题还没有论文，把 PDF 拖进来</div>'}</div>`;
  else if (at.area === OTHER) body = `<div class="shelf-grid files" data-dropfolder="other">${loosePapers().map(fileTile).join('') || '<div class="shelf-empty">没有未归类的论文</div>'}</div>`;
  else if (ar) body = `<div class="shelf-grid" data-dropfolder="a:${ar.id}">${projectsIn(ar.id).map(p => folderTile(`data-open-project="${p.id}" data-dropfolder="p:${p.id}" data-proj-folder="${p.id}"`, p.name, papersIn(p.id).length + ' 篇')).join('')}${addTile('newproj', '新建课题')}</div>`;
  else body = `<div class="shelf-grid">${areas().map(a => folderTile(`data-open-area="${a.id}" data-dropfolder="a:${a.id}" data-area-folder="${a.id}"`, a.name, `${projectsIn(a.id).length} 个课题 · ${papersInArea(a.id).length} 篇`, 'area')).join('')}
      ${folderTile(`data-open-area="${OTHER}" data-dropfolder="other"`, '其他', loosePapers().length + ' 篇', 'other')}${addTile('newarea', '新建领域')}</div>`;
  return `<section class="shelf" id="shelf">${head}${body}</section>`;
}

/** 拖入 PDF 时由 main.js 调：返回导入参数；不在文献夹里返回 null */
export function shelfDropTarget(target) {
  const sh = target && target.closest && target.closest('#shelf');
  if (!sh) return null;
  const f = target.closest('[data-dropfolder]');
  const v = f ? f.dataset.dropfolder : '';
  if (v.startsWith('p:')) return { projectId: v.slice(2), label: '放进课题“' + ((project(v.slice(2)) || {}).name || '') + '”' };
  if (v.startsWith('a:')) return { autoClassify: true, areaId: v.slice(2), label: '在“' + ((area(v.slice(2)) || {}).name || '') + '”里自动归类' };
  if (v === 'other') return { projectId: null, label: '放进“其他”' };
  return { autoClassify: true, label: '自动归类（先判断领域，再判断课题）' };
}

async function moveToProject(id, projectId) {
  const p = state.lib.papers.find(x => x.id === id);
  if (!p) return;
  const projects = projectId ? [projectId] : [];
  if ((p.projects || []).join() === projects.join()) return;
  await api.updatePaper(id, { projects });
  toast(`${(p.titleZh || p.title).slice(0, 24)} → ${projectId ? (project(projectId) || {}).name : '其他'}`);
}

function folderMenu(e) {
  const pf = e.target.closest('[data-proj-folder]'), af = e.target.closest('[data-area-folder]');
  if (!pf && !af) return false;
  e.preventDefault();
  if (pf) {
    const id = pf.dataset.projFolder, cur = project(id);
    menu([
      { label: '重命名课题…', action: async () => { const n = await prompt('重命名课题', cur.name); if (n) api.renameProject(id, n); } },
      { header: '移到领域' },
      ...areas().map(a => ({ label: (a.id === cur.areaId ? '✓ ' : '　') + a.name, action: () => api.setProjectArea(id, a.id) })),
      '-',
      { label: '删除课题（论文移到“其他”）…', action: async () => { if (await confirmBox('删除课题', `删除“${cur.name}”？其中的论文会移到“其他”，文件不删。`, '删除', true)) api.removeProject(id); } },
    ], e.clientX, e.clientY);
  } else {
    const id = af.dataset.areaFolder, cur = area(id);
    menu([
      { label: '重命名领域…', action: async () => { const n = await prompt('重命名领域', cur.name); if (n) api.renameArea(id, n); } },
      { label: '在这里新建课题…', action: async () => { const n = await prompt('新课题名称', '', '例如：暂态轨迹预测'); if (n) api.addProject(n, id); } },
      '-',
      { label: '删除领域（课题移到别的领域）…', disabled: areas().length <= 1, action: async () => { if (await confirmBox('删除领域', `删除“${cur.name}”？里面的课题会移到“${areas().find(a => a.id !== id).name}”，论文不受影响。`, '删除', true)) api.removeArea(id).catch(err => toast(err.message, { error: true })); } },
    ], e.clientX, e.clientY);
  }
  return true;
}

export function bindShelf(root) {
  const sh = root.querySelector('#shelf');
  if (!sh) return;
  const go = (next) => { at = next; saveAt(); render(); };
  sh.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-shelf]');
    if (a) {
      const act = a.dataset.shelf;
      if (act === 'toggle') { collapsed = !collapsed; localStorage.setItem('shelfCollapsed', collapsed ? '1' : '0'); render(); }
      else if (act === 'root') go({ area: null, project: null });
      else if (act === 'area') go({ area: at.area, project: null });
      else if (act === 'newarea') { const n = await prompt('新领域名称', '', '例如：电力系统、机器学习'); if (n) await api.addArea(n); }
      else if (act === 'newproj') { const n = await prompt('新课题名称', '', '例如：暂态轨迹预测'); if (n) await api.addProject(n, at.area); }
      return;
    }
    const fa = e.target.closest('[data-open-area]'); if (fa) return go({ area: fa.dataset.openArea, project: null });
    const fp = e.target.closest('[data-open-project]'); if (fp) return go({ area: at.area, project: fp.dataset.openProject });
    const t = e.target.closest('[data-fid]');
    if (t) { state.selected = t.dataset.fid; sh.querySelectorAll('.ftile').forEach(x => x.classList.toggle('sel', x === t)); }
  });
  sh.addEventListener('dblclick', (e) => { const t = e.target.closest('[data-fid]'); if (t) openReader(t.dataset.fid); });
  sh.addEventListener('contextmenu', (e) => {
    if (folderMenu(e)) return;
    const t = e.target.closest('[data-fid]'); if (t) { e.preventDefault(); paperMenu(t.dataset.fid, e.clientX, e.clientY); }
  });
  // 论文拖到课题文件夹 / “其他”；课题文件夹拖到领域文件夹（在面包屑“文献夹”上松手 = 回第一层再放）
  sh.addEventListener('dragstart', (e) => {
    const t = e.target.closest('[data-fid]');
    if (t) { e.dataTransfer.setData('application/x-lit-paper', t.dataset.fid); e.dataTransfer.effectAllowed = 'move'; return; }
    const pf = e.target.closest('[data-proj-folder]');
    if (pf) { e.dataTransfer.setData('application/x-lit-project', pf.dataset.projFolder); e.dataTransfer.effectAllowed = 'move'; }
  });
  sh.querySelectorAll('[data-proj-folder]').forEach(el => { el.draggable = true; });
  const targetFor = (e) => {
    const types = e.dataTransfer.types;
    if (types.includes('application/x-lit-paper')) return e.target.closest('.folder[data-open-project], .folder[data-dropfolder="other"]');
    if (types.includes('application/x-lit-project')) return e.target.closest('.folder[data-area-folder]');
    return null;
  };
  sh.addEventListener('dragover', (e) => {
    const f = targetFor(e);
    sh.querySelectorAll('.drop-on').forEach(x => x !== f && x.classList.remove('drop-on'));
    if (f) { e.preventDefault(); f.classList.add('drop-on'); }
  });
  sh.addEventListener('drop', async (e) => {
    const f = targetFor(e);
    sh.querySelectorAll('.drop-on').forEach(x => x.classList.remove('drop-on'));
    if (!f) return;
    e.preventDefault(); e.stopPropagation();
    const pid = e.dataTransfer.getData('application/x-lit-paper');
    const prj = e.dataTransfer.getData('application/x-lit-project');
    if (pid) await moveToProject(pid, f.dataset.openProject || null);
    else if (prj) { await api.setProjectArea(prj, f.dataset.areaFolder); toast(`课题“${(project(prj) || {}).name}”移到“${(area(f.dataset.areaFolder) || {}).name}”`); }
  });
}

export { importPaths };
