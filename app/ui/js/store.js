// 全局状态：后端快照 + 界面状态。各视图订阅 render。
import { api } from './api.js';

export const state = {
  lib: { papers: [], areas: [], projects: [], tags: [], journals: {} },
  libraryDir: '',
  settings: {},
  platform: '',
  route: { view: 'all', id: null },     // all | recent | project | tag | map | reader | settings
  history: [],
  forward: [],
  search: '',
  sort: 'year',                          // year | added | title | read
  selected: null,
  jobs: {},                              // paperId -> {stage, pct, message}
  readerMode: 'en',                      // en | both | zh
  readerId: null,                        // 阅读页里打开着的文献（回到文献库后仍保留，可“继续阅读”）
  readerFrom: null,                      // 进入阅读前所在的文献库视图
  ai: null,                              // 本机 AI 工具探测结果（lib/ai）
  mapCollapsed: {},                      // 脉络图里收起的节点
};

const subs = new Set();
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export function render() { subs.forEach(fn => fn(state)); }

export function applySnapshot(s) {
  state.lib = s.library;
  state.libraryDir = s.libraryDir;
  state.settings = s.settings;
  state.platform = s.platform;
  if (s.ai) state.ai = s.ai;
}

export async function refresh() {
  applySnapshot(await api.state());
  render();
}

export function go(route, { replace = false } = {}) {
  if (!replace) { state.history.push(state.route); state.forward = []; }
  state.route = route;
  render();
}
export function back() {
  if (!state.history.length) return;
  state.forward.push(state.route);
  state.route = state.history.pop();
  render();
}
export function forward() {
  if (!state.forward.length) return;
  state.history.push(state.route);
  state.route = state.forward.pop();
  render();
}

// ---------------- 查询
export const paper = (id) => state.lib.papers.find(p => p.id === id);
export const project = (id) => state.lib.projects.find(p => p.id === id);
export const area = (id) => (state.lib.areas || []).find(a => a.id === id);
export const areaOf = (projectId) => area((project(projectId) || {}).areaId);
export const tagColor = (name) => (state.lib.tags.find(t => t.name === name) || {}).color || '#8e8e93';

export function matches(p, q) {
  if (!q) return true;
  const hay = [p.title, p.titleZh, (p.authors || []).join(' '), p.journal, p.journalShort, p.year, p.doi,
    (p.tags || []).join(' '), (p.keywords || []).join(' '), p.titleEn, p.abstract, p.abstractZh, p.abstractEn, p.school].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}

export function sorted(list) {
  const by = state.sort;
  const arr = list.slice();
  if (by === 'year') arr.sort((a, b) => (b.year || 0) - (a.year || 0) || (b.added - a.added));
  else if (by === 'added') arr.sort((a, b) => b.added - a.added);
  else if (by === 'title') arr.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  else if (by === 'read') arr.sort((a, b) => (b.lastRead || 0) - (a.lastRead || 0));
  return arr;
}

/** 当前路由下要显示的文献 */
export function visiblePapers() {
  const r = state.route;
  let list = state.lib.papers;
  if (r.view === 'recent') list = list.filter(p => p.lastRead).sort((a, b) => b.lastRead - a.lastRead).slice(0, 30);
  else if (r.view === 'project') list = list.filter(p => (p.projects || []).includes(r.id));
  else if (r.view === 'area') {
    const ids = new Set(state.lib.projects.filter(pr => pr.areaId === r.id).map(pr => pr.id));
    list = list.filter(p => (p.projects || []).some(id => ids.has(id)));
  } else if (r.view === 'other') list = list.filter(p => !(p.projects || []).some(id => project(id)));
  else if (r.view === 'tag') list = list.filter(p => (p.tags || []).includes(r.id));
  list = list.filter(p => matches(p, state.search));
  return r.view === 'recent' ? list : sorted(list);
}

export function projectNames(p) {
  return (p.projects || []).map(id => (project(id) || {}).name).filter(Boolean).join('、');
}
