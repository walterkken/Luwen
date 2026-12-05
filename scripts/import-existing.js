#!/usr/bin/env node
// 把已经做好的中英切换页（和原 PDF）批量导入文献库。
// 用法：
//   node scripts/import-existing.js <文献库文件夹> <清单.json>
// 清单格式（数组）：
//   [{ "pdf": "原文.pdf", "html": "xxx_中英切换.html", "annotated": "xxx_双栏批注.html(可选)", "project": "暂态轨迹预测(可选)" }]
// 题录（作者、期刊、卷期页、DOI、中文标题、中文摘要）直接从中英切换页的顶栏和摘要里读。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Settings } = require('../app/lib/settings');
const { Library } = require('../app/lib/library');
const { Pipeline } = require('../app/lib/pipeline');

const SHORT = [
  [/IEEE Transactions on Power Systems/i, 'IEEE TPWRS'],
  [/IEEE Transactions on Industrial Informatics/i, 'IEEE TII'],
  [/IEEE Transactions on Smart Grid/i, 'IEEE TSG'],
  [/IEEE Access/i, 'IEEE Access'],
  [/International Journal of Electrical Power/i, 'IJEPES'],
  [/CSEE Journal of Power and Energy Systems/i, 'CSEE JPES'],
  [/Journal of Modern Power Systems and Clean Energy/i, 'JMPSCE'],
  [/IECON/i, 'IECON'],
];

const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

function readHtmlMeta(html) {
  const h1 = html.match(/<h1>([\s\S]*?)<\/h1>/);
  const en = h1 && h1[1].match(/<span class="l-en">([\s\S]*?)<\/span>/);
  const zh = h1 && h1[1].match(/<span class="l-zh">([\s\S]*?)<\/span>/);
  const metaBlock = (html.match(/<div class="meta">([\s\S]*?)<\/div>/) || [])[1] || '';
  const spans = [...metaBlock.matchAll(/<span(?: class="[^"]*")?>([\s\S]*?)<\/span>/g)].map(m => strip(m[1]));
  const out = { title: en && strip(en[1]), titleZh: zh && strip(zh[1]) };
  out.authors = (spans[0] || '').replace(/（[^）]*）/g, '').split(/,\s*/).map(s => s.trim()).filter(Boolean);
  const src = spans.find(s => /\d{4}/.test(s) && !/^doi/i.test(s) && !/课程信息/.test(s)) || '';
  let m;
  if ((m = src.match(/^(.*?)\s+(\d+)\((\d+)\):\s*([\d–-]+),\s*(?:[A-Za-z]+\s+)?(\d{4})/))) {
    Object.assign(out, { journal: m[1], volume: m[2], issue: m[3], pages: m[4], year: m[5] });
  } else if ((m = src.match(/^(.*?)\s+(\d+)\s*\((\d{4})\)\s*(\d+)/))) {
    Object.assign(out, { journal: m[1], volume: m[2], year: m[3], pages: m[4] });
  } else if ((m = src.match(/^(.*?)\s+(\d+):\s*([\d–-]+),\s*(\d{4})/))) {
    Object.assign(out, { journal: m[1], volume: m[2], pages: m[3], year: m[4] });
  } else {
    out.journal = src.replace(/\s*[（(].*$/, '').replace(/\s+\d{4}.*$/, '').replace(/\s+[–-]\s+\d+.*$/, '').trim();
    out.year = (src.match(/(19|20)\d{2}/) || [''])[0];
  }
  out.journal = (out.journal || '').replace(/\s*[–-]\s*\d+(st|nd|rd|th)\b.*$/, '').trim();
  out.journalShort = (SHORT.find(([re]) => re.test(out.journal)) || [])[1] || '';
  out.type = /IECON|Conference|会议/.test(src) ? 'proceedings-article' : '';
  const doi = spans.find(s => /^doi:/i.test(s));
  out.doi = doi ? doi.replace(/^doi:\s*/i, '') : '';
  // 中文摘要：摘要一节里的 .l-zh 段落
  const abs = (html.match(/<section class="sec" id="abs">([\s\S]*?)<\/section>/) || [])[1] || '';
  out.abstractZh = [...abs.matchAll(/<div class="txt"[^>]*>[\s\S]*?<div class="l-zh">([\s\S]*?)<\/div>/g)].map(x => strip(x[1])).join('\n');
  return out;
}

async function main() {
  const [libDir, listFile] = process.argv.slice(2);
  if (!libDir || !listFile) { console.log('用法：node scripts/import-existing.js <文献库文件夹> <清单.json>'); process.exit(1); }
  const items = JSON.parse(fs.readFileSync(listFile, 'utf8'));
  const settings = new Settings(path.join(os.tmpdir(), 'litreader-import-settings.json'));
  settings.data.translateAbstractOnImport = false;
  settings.data.libraryDir = libDir;
  const library = new Library(libDir);
  const pipeline = new Pipeline({ library, settings, emit: () => {} });
  const projects = {};
  for (const pr of library.data.projects) projects[pr.name] = pr.id;

  for (const it of items) {
    const html = fs.readFileSync(it.html, 'utf8');
    const meta = readHtmlMeta(html);
    // 去重：同一 DOI 或同一英文标题只保留一条（库里已有的就只更新它的阅读页和项目）
    const norm = (t) => (t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const existing = library.findByDoi(meta.doi) || library.list().find(x => meta.title && norm(x.title) === norm(meta.title));
    let r;
    try { r = existing ? { duplicate: true, paper: existing } : await pipeline.importPdf(it.pdf); } catch (e) { console.log('✗', path.basename(it.html), e.message); continue; }
    const p = r.paper;
    const dir = library.paperDir(p);
    const file = path.basename(it.html);
    fs.copyFileSync(it.html, path.join(dir, file));
    let annotated = '';
    if (it.annotated && fs.existsSync(it.annotated)) { annotated = path.basename(it.annotated); fs.copyFileSync(it.annotated, path.join(dir, annotated)); }
    let pid = null;
    if (it.project) pid = projects[it.project] || (projects[it.project] = library.addProject(it.project).id);
    const patch = { ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v && (!Array.isArray(v) || v.length))),
      html: file, annotated, status: 'ready', engine: 'manual', generated: Date.now(), error: '' };
    if (pid && !(p.projects || []).includes(pid)) patch.projects = [...(p.projects || []), pid];
    library.update(p.id, patch);
    // 文件夹名按页面里的准确题录重命名：<年份>_<第一作者姓>_<英文标题>
    const last = ((patch.authors || p.authors || [])[0] || '').trim().split(/\s+/).pop() || '';
    const nice = [patch.year || p.year, last, patch.title || p.title].filter(Boolean).join('_')
      .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
    if (!r.duplicate && nice && nice !== p.folder) {
      let folder = nice, k = 2;
      while (fs.existsSync(path.join(library.dir, folder))) folder = `${nice}_${k++}`;
      fs.renameSync(dir, path.join(library.dir, folder));
      library.update(p.id, { folder });
    }
    console.log(r.duplicate ? '＝' : '✓', meta.year, meta.journalShort || meta.journal, '|', meta.titleZh);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
