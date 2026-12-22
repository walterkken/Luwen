// 文献库：<libraryDir>/library.json 是索引；每篇论文一个子文件夹，里面有
//   paper.pdf / extract.json / figures/ / translation.json / <短名>_中英切换.html / meta.json
// meta.json 是该论文记录的副本，索引丢了也能靠扫描子文件夹恢复（见 rebuildFromFolders）。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TAG_COLORS = ['#FF9F0A', '#30B0C7', '#AF52DE', '#34C759', '#FF3B30', '#0A84FF', '#FF2D55', '#A2845E'];

function emptyLib() {
  return {
    version: 1,
    papers: [],
    areas: [],             // {id, name}  领域（最上层，如“电力系统”）
    projects: [],          // {id, name, areaId}  课题
    tags: [],              // {name, color}
    journals: {},          // 期刊名(小写) -> 指标 {if, jcr, jci, cas, top, ei, scie, ...}
  };
}

class Library {
  constructor(dir) {
    this.setDir(dir);
  }

  setDir(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'library.json');
    try {
      this.data = { ...emptyLib(), ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch (_) {
      this.data = emptyLib();
      this.rebuildFromFolders();
    }
    this.fixStale();
    this.ensureAreas();
  }

  /** 老文献库没有“领域”这一层：建一个“电力系统”，把没归属的课题都放进去 */
  ensureAreas() {
    const d = this.data;
    if (!Array.isArray(d.areas)) d.areas = [];
    const loose = d.projects.filter(pr => !pr.areaId || !d.areas.some(a => a.id === pr.areaId));
    if (!loose.length) return;
    let area = d.areas[0];
    if (!area) { area = { id: 'ar_' + this.newId(), name: '电力系统' }; d.areas.push(area); }
    loose.forEach(pr => { pr.areaId = area.id; });
    this.save();
  }

  /** 上次异常退出时停在“生成中”的，恢复成可重试状态 */
  fixStale() {
    let n = 0;
    for (const p of this.data.papers) {
      if (p.status === 'generating') { p.status = p.html ? 'ready' : 'new'; n++; }
    }
    if (n) this.save();
  }

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  rebuildFromFolders() {
    for (const name of fs.readdirSync(this.dir)) {
      const m = path.join(this.dir, name, 'meta.json');
      if (fs.existsSync(m)) {
        try { this.data.papers.push(JSON.parse(fs.readFileSync(m, 'utf8'))); } catch (_) {}
      }
    }
    if (this.data.papers.length) this.save();
  }

  // ---------- 论文
  list() { return this.data.papers; }
  get(id) { return this.data.papers.find(p => p.id === id); }
  paperDir(p) { return path.join(this.dir, (typeof p === 'string' ? this.get(p) : p).folder); }

  newId() { return crypto.randomBytes(5).toString('hex'); }

  add(paper) {
    this.data.papers.unshift(paper);
    this.writeMeta(paper);
    this.save();
    return paper;
  }

  update(id, patch) {
    const p = this.get(id);
    if (!p) throw new Error('找不到这篇文献：' + id);
    Object.assign(p, patch);
    this.writeMeta(p);
    this.save();
    return p;
  }

  /** 累计阅读次数和时间（界面的 reading-log.js 上报） */
  addReading(id, { seconds = 0, visit = false }) {
    const p = this.get(id);
    if (!p) return null;
    return this.update(id, { readSec: (p.readSec || 0) + Math.max(0, Math.round(+seconds || 0)), readCount: (p.readCount || 0) + (visit ? 1 : 0) });
  }

  remove(id, deleteFiles) {
    const p = this.get(id);
    if (!p) return;
    this.data.papers = this.data.papers.filter(x => x.id !== id);
    this.save();
    if (deleteFiles) fs.rmSync(this.paperDir(p), { recursive: true, force: true });
  }

  writeMeta(p) {
    const d = this.paperDir(p);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify(p, null, 1));
  }

  findByDoi(doi) {
    if (!doi) return null;
    const d = doi.toLowerCase();
    return this.data.papers.find(p => (p.doi || '').toLowerCase() === d) || null;
  }

  // ---------- 项目
  addProject(name, areaId) {
    const areas = this.data.areas || [];
    const pr = { id: 'pr_' + this.newId(), name: name || '新项目', areaId: areas.some(a => a.id === areaId) ? areaId : (areas[0] || this.addArea('电力系统')).id };
    this.data.projects.push(pr);
    this.save();
    return pr;
  }
  renameProject(id, name) {
    const pr = this.data.projects.find(x => x.id === id);
    if (pr) { pr.name = name; this.save(); }
    return pr;
  }
  removeProject(id) {
    this.data.projects = this.data.projects.filter(x => x.id !== id);
    for (const p of this.data.papers) {
      if ((p.projects || []).includes(id)) { p.projects = p.projects.filter(x => x !== id); this.writeMeta(p); }
    }
    this.save();
  }
  setProjectArea(id, areaId) {
    const pr = this.data.projects.find(x => x.id === id);
    if (pr && this.data.areas.some(a => a.id === areaId)) { pr.areaId = areaId; this.save(); }
    return pr;
  }

  // ---------- 领域（课题的上一层）
  addArea(name) {
    const a = { id: 'ar_' + this.newId(), name: name || '新领域' };
    this.data.areas.push(a);
    this.save();
    return a;
  }
  renameArea(id, name) {
    const a = this.data.areas.find(x => x.id === id);
    if (a) { a.name = name; this.save(); }
    return a;
  }
  /** 删除领域：里面的课题移到第一个剩下的领域（课题和论文都不删） */
  removeArea(id) {
    if (this.data.areas.length <= 1) throw new Error('至少要保留一个领域');
    this.data.areas = this.data.areas.filter(a => a.id !== id);
    const to = this.data.areas[0].id;
    this.data.projects.forEach(pr => { if (pr.areaId === id) pr.areaId = to; });
    this.save();
  }

  setPaperProjects(paperId, projectIds) {
    return this.update(paperId, { projects: projectIds });
  }

  // ---------- 标签
  ensureTag(name) {
    let t = this.data.tags.find(x => x.name === name);
    if (!t) {
      t = { name, color: TAG_COLORS[this.data.tags.length % TAG_COLORS.length] };
      this.data.tags.push(t);
      this.save();
    }
    return t;
  }
  setTagColor(name, color) {
    const t = this.ensureTag(name); t.color = color; this.save(); return t;
  }
  removeTag(name) {
    this.data.tags = this.data.tags.filter(t => t.name !== name);
    for (const p of this.data.papers) {
      if ((p.tags || []).includes(name)) { p.tags = p.tags.filter(x => x !== name); this.writeMeta(p); }
    }
    this.save();
  }
  // 读者自己的划线和批语：存在论文文件夹的 marks.json
  readMarks(id) {
    const p = this.get(id);
    if (!p) return [];
    try { return JSON.parse(require('fs').readFileSync(require('path').join(this.paperDir(p), 'marks.json'), 'utf8')); } catch (_) { return []; }
  }
  saveMarks(id, marks) {
    const fs = require('fs'), path = require('path');
    const p = this.get(id);
    if (!p) throw new Error('文献不存在');
    const f = path.join(this.paperDir(p), 'marks.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(marks || [], null, 1));
    fs.renameSync(f + '.tmp', f);
    this.update(id, { nMarks: (marks || []).length });
    return true;
  }
  // 公式文字 → LaTeX 的缓存（AI 转写过的就不再问）：论文文件夹的 formulas.json
  readFormulas(id) {
    const p = this.get(id);
    try { return JSON.parse(require('fs').readFileSync(require('path').join(this.paperDir(p), 'formulas.json'), 'utf8')); } catch (_) { return {}; }
  }
  saveFormula(id, text, latex) {
    const fs = require('fs'), path = require('path');
    const m = this.readFormulas(id);
    m[text] = latex;
    fs.writeFileSync(path.join(this.paperDir(this.get(id)), 'formulas.json'), JSON.stringify(m, null, 1));
  }
  setPaperTags(paperId, tags) {
    tags.forEach(t => this.ensureTag(t));
    return this.update(paperId, { tags });
  }

  // ---------- 期刊指标（按期刊名共享）
  journalKey(name) { return (name || '').trim().toLowerCase(); }
  getJournal(name) { return this.data.journals[this.journalKey(name)] || null; }
  setJournal(name, metrics) {
    if (!name) return null;
    this.data.journals[this.journalKey(name)] = { ...metrics, name };
    this.save();
    return this.data.journals[this.journalKey(name)];
  }

  snapshot() { return this.data; }
}

module.exports = { Library };
