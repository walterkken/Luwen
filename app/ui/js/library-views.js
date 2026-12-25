// 两种列表视图：全部文献 = 表格；项目 = 卡片网格（单击翻面看中文摘要，双击打开阅读）
import { api } from './api.js';
import { state, visiblePapers, projectNames, render, project, area, paper, go } from './store.js';
import { esc, icon, shortAuthors } from './util.js';
import { badgesHtml } from './badges.js';
import { openReader, paperMenu, generateMenu, importDialog, generate, aiActiveName } from './actions.js';

const SORTS = { year: '按年份排序', added: '按添加时间', title: '按标题', read: '按最近阅读' };

export function toolbarForList() {
  const r = state.route;
  const list = visiblePapers();
  const title = r.view === 'all' ? '全部文献' : r.view === 'recent' ? '最近阅读'
    : r.view === 'project' ? (project(r.id) || {}).name : r.view === 'area' ? (area(r.id) || {}).name
    : r.view === 'other' ? '其他（未归类）' : r.view === 'tag' ? '标签：' + r.id : '';
  const hint = ['area', 'project', 'other', 'tag'].includes(r.view) ? '单击卡片看中文摘要，双击打开阅读' : '双击打开阅读 · 右键更多操作 · 可把文献拖到左侧项目';
  return `<h1>${esc(title)}</h1><span class="sub">${list.length} 篇</span><span class="spacer"></span>
    <span class="hint">${hint}</span>
    ${r.view !== 'recent' ? `<select class="sortsel" id="sortSel">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${state.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select>` : ''}
    ${r.view === 'project' ? `<button class="btn" id="btnMap" title="用文献关系网络图查看这个课题">${icon('map')} 文献关系网络图</button>` : ''}
    <button class="btn primary" id="btnImport">${icon('plus')} 导入 PDF</button>`;
}

export function bindListToolbar(tb) {
  const s = tb.querySelector('#sortSel');
  if (s) s.onchange = () => { state.sort = s.value; render(); };
  tb.querySelector('#btnImport').onclick = () => importDialog(null);
  const m = tb.querySelector('#btnMap');
  if (m) m.onclick = () => { localStorage.setItem('projectView', 'map'); go({ view: 'map', id: state.route.id }); };
}

function statusCell(p) {
  const job = state.jobs[p.id];
  if (p.frontState === 'parsing') return `<span class="st st-run">AI 解析首页…</span><button class="linkbtn" data-open="${p.id}">查看</button>`;
  if (p.status === 'generating' || (job && job.stage !== 'annotate')) {
    const pct = job ? Math.max(0, job.pct) : 5;
    return `<span class="st st-run">翻译中 ${pct}%</span><div class="mini-prog"><i style="width:${pct}%"></i></div>`;
  }
  if (p.status === 'ready') return `<span class="st st-ok">已翻译</span><button class="linkbtn" data-open="${p.id}">阅读</button>`;
  if (p.status === 'error') return `<span class="st st-err">翻译失败</span><button class="linkbtn err" data-gen="${p.id}" title="${esc(p.error)}">重试</button>`;
  if (p.lang === 'zh') return `<span class="st">中文</span><button class="linkbtn" data-gen="${p.id}" data-zh="1" title="中文论文不用翻译，直接解析全文生成阅读版">生成阅读版</button>`;
  return `<span class="st">未翻译</span><button class="linkbtn btn-tr" data-gen="${p.id}" title="让本机 AI 按固定流程翻译全文，生成中英版">AI 翻译</button>`;
}

function emptyState() {
  const proj = state.route.view === 'project';
  return `<div class="empty-state"><span class="ico">${icon('doc')}</span>
    <div class="big">${state.search ? '没有匹配的文献' : proj ? '这个项目还没有文献' : '把 PDF 拖到窗口里开始'}</div>
    <div>${state.search ? '换个关键词试试' : proj ? '把 PDF 拖进来会直接加入这个项目，也可以在“全部文献”里把论文拖到左侧项目上。' : '导入时只扫首页：AI 读出题目、作者、期刊和摘要（附中文），全文等你点“AI 翻译”再做。'}</div>
    ${state.search ? '' : '<button class="btn primary" id="emptyImport">导入 PDF</button>'}</div>`;
}

// ---------------------------------------------------------------- 表格
export function renderTable(view) {
  const list = visiblePapers();
  // 首页（全部文献、没在搜索时）顶上是“文献夹”
  if (!list.length) { view.innerHTML = emptyState(); bindEmpty(view); return; }
  view.innerHTML = `<div class="tablewrap"><table class="lib">
    <colgroup><col style="width:auto"><col style="width:120px"><col style="width:64px"><col style="width:150px"><col style="width:130px"><col style="width:118px"></colgroup>
    <thead><tr><th>标题</th><th>作者</th><th>年份</th><th>来源</th><th>项目</th><th>翻译</th></tr></thead>
    <tbody>${list.map(p => `<tr data-id="${p.id}" draggable="true" class="${state.selected === p.id ? 'sel' : ''}">
      <td><div class="t-title">${esc(p.title)}</div>${p.lang === 'zh' ? (p.titleEn ? `<div class="t-zh">${esc(p.titleEn)}</div>` : '') : p.titleZh ? `<div class="t-zh">${esc(p.titleZh)}</div>` : ''}
        ${badgesHtml(p, { tags: true, cls: 't-badges' })}</td>
      <td class="col-authors">${esc(shortAuthors(p.authors))}</td>
      <td class="col-year">${esc(p.year)}</td>
      <td class="col-src">${esc(p.journalShort || p.journal)}</td>
      <td class="col-proj">${esc(projectNames(p))}</td>
      <td>${statusCell(p)}</td></tr>`).join('')}</tbody></table></div>`;
  bindRows(view, 'tr[data-id]');
}

// ---------------------------------------------------------------- 卡片
export function renderCards(view) {
  const list = visiblePapers();
  if (!list.length) { view.innerHTML = emptyState(); bindEmpty(view); return; }
  const card = (p) => {
    const job = state.jobs[p.id];
    const st = job || p.status === 'generating' ? `翻译中 ${job ? Math.max(0, job.pct) : ''}%` : p.status === 'ready' ? '' : p.lang === 'zh' ? '中文' : '未翻译';
    const cover = p.cover ? `<img src="${api.fileUrl(p.folder, p.cover)}" alt="" loading="lazy" draggable="false">` : '<span class="noimg">无图</span>';
    const meta = [shortAuthors(p.authors), p.year, p.journalShort || p.journal].filter(Boolean).join(' · ');
    return `<div class="card${state.selected === p.id ? ' sel' : ''}${flipped.has(p.id) ? ' flipped' : ''}" data-id="${p.id}" draggable="true">
      <div class="flip">
        <div class="face front">
          <div class="thumb">${cover}</div>
          ${st ? `<span class="cstatus">${st}</span>` : ''}
          ${badgesHtml(p, { tags: true })}
          <div class="ctitle" title="${esc(p.title)}">${esc(p.title)}</div>
          <div class="cmeta">${esc(meta)}</div>
        </div>
        <div class="face back">
          <h4>${esc(p.titleZh || (p.lang === 'zh' ? p.title : '') || '中文摘要')}</h4>
          ${p.abstractZh ? `<p>${esc(p.abstractZh)}</p>` : `<div class="empty">还没有中文摘要。AI 翻译全文后会自动填上；也可以右键“编辑信息”手动写。</div>`}
        </div>
      </div></div>`;
  };
  // 领域：按课题分组，每组一个小标题
  if (state.route.view === 'area') {
    const prs = state.lib.projects.filter(pr => pr.areaId === state.route.id);
    view.innerHTML = prs.map(pr => {
      const ps = list.filter(p => (p.projects || []).includes(pr.id));
      return ps.length ? `<div class="card-group"><h3 data-goproj="${pr.id}">${esc(pr.name)}<span>${ps.length} 篇</span></h3><div class="cards">${ps.map(card).join('')}</div></div>` : '';
    }).join('');
    view.querySelectorAll('[data-goproj]').forEach(h => h.onclick = () => go({ view: 'project', id: h.dataset.goproj }));
  } else view.innerHTML = `<div class="cards">${list.map(card).join('')}</div>`;
  bindRows(view, '.card[data-id]', true);
}
const flipped = new Set();

// ---------------------------------------------------------------- 交互
function bindEmpty(view) {
  const b = view.querySelector('#emptyImport');
  if (b) b.onclick = () => importDialog(null);
}

function bindRows(view, sel, isCard) {
  let clickTimer = null;
  view.querySelectorAll(sel).forEach(row => {
    const id = row.dataset.id;
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-open]')) return openReader(id);
      if (e.target.closest('[data-gen]')) return paper(id)?.lang === 'zh' ? generate(id, { engine: state.settings.engine || 'google-free' }) : aiActiveName() ? generate(id, { engine: 'ai' }) : generateMenu(id, e.clientX, e.clientY);
      state.selected = id;
      if (isCard) {
        // 单击翻面；等一下，确认不是双击
        clearTimeout(clickTimer);
        clickTimer = setTimeout(() => {
          flipped.has(id) ? flipped.delete(id) : flipped.add(id);
          row.classList.toggle('flipped', flipped.has(id));
        }, 230);
        view.querySelectorAll('.card.sel').forEach(c => c.classList.remove('sel'));
        row.classList.add('sel');
      } else {
        view.querySelectorAll('tr.sel').forEach(c => c.classList.remove('sel'));
        row.classList.add('sel');
      }
    });
    row.addEventListener('dblclick', (e) => {
      clearTimeout(clickTimer);
      if (e.target.closest('.back') && window.getSelection().toString()) return;
      openReader(id);
    });
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); paperMenu(id, e.clientX, e.clientY); });
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('application/x-lit-paper', id);
      e.dataTransfer.effectAllowed = 'copy';
    });
  });
}

/** 生成进度变化时只更新进度条，不整页重画 */
export function patchProgress(view, id) {
  const p = paper(id);
  if (!p) return false;
  const job = state.jobs[id];
  const row = view.querySelector(`[data-id="${id}"]`);
  if (!row || !job) return false;
  const bar = row.querySelector('.mini-prog i');
  if (bar) { bar.style.width = Math.max(0, job.pct) + '%'; return true; }
  const st = row.querySelector('.cstatus');
  if (st) { st.textContent = `生成中 ${Math.max(0, job.pct)}%`; return true; }
  return false;
}
