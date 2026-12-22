// 引用关系：每篇论文的参考文献列表（来自 Crossref，免费、无需 Key），存在论文文件夹的 refs.json。
// 只给文献星云图用：谁引用了谁、哪些论文引了同样的文献、哪些文献常被引用但还不在库里。
// 不放进 library.json：几百篇论文的参考文献加起来有几 MB，而界面每次改动都会收到整个索引。
const fs = require('fs');
const path = require('path');
const crossref = require('./crossref');

const fileOf = (library, p) => path.join(library.paperDir(p), 'refs.json');

function save(library, id, refs) {
  fs.writeFileSync(fileOf(library, library.get(id)), JSON.stringify(refs || []));
}

/** { 论文 id: [{d: DOI, t: 题名, y: 年份, a: 第一作者}] }；没查过的论文不出现，查过但没有的是 [] */
function readAll(library) {
  const out = {};
  for (const p of library.list()) {
    try { out[p.id] = JSON.parse(fs.readFileSync(fileOf(library, p), 'utf8')); } catch (_) { /* 还没查过 */ }
  }
  return out;
}

/** 给有 DOI、还没查过的论文补参考文献。单篇失败跳过，下次还能再补 */
async function fetchMissing(library, onProgress = () => {}, byDoi = crossref.byDoi) {
  const todo = library.list().filter(p => p.doi && !fs.existsSync(fileOf(library, p))).map(p => ({ id: p.id, doi: p.doi }));
  let ok = 0, failed = 0, withRefs = 0;
  for (const [i, { id, doi }] of todo.entries()) {
    onProgress(i, todo.length);
    try {
      const { references } = await byDoi(doi);
      if (!library.get(id)) continue;      // 查询期间被用户移除了
      save(library, id, references);
      ok++; if (references.length) withRefs++;
    } catch (_) { failed++; }
  }
  onProgress(todo.length, todo.length);
  return { total: todo.length, ok, withRefs, failed };
}

module.exports = { save, readAll, fetchMissing };
