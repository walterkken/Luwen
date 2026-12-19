// 把 extract.json + 译文拼成“中英切换版”单文件 HTML（图片 base64 内嵌，离线可开）。
// 版式与《工作流程_中英切换版.md》和参考样张一致：样式/脚本取自 app/template/。
const fs = require('fs');
const path = require('path');

const TPL = path.join(__dirname, '..', 'template');
const tpl = (f) => fs.readFileSync(path.join(TPL, f), 'utf8');

let temml = null;
try { temml = require('temml'); } catch (_) { /* 没装 temml 时公式退回截图 */ }

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const SMALL = new Set('a an and as at by for from in into of on or the to via with versus vs'.split(' '));
let ACRONYMS = new Set();   // 正文里以全大写出现过的缩写（LSTM、RNN、PMU…），标题里保持大写
function titleCase(s) {
  if (s !== s.toUpperCase()) return s;
  return s.split(/(\s+)/).map((w, i) => {
    if (/^\s+$/.test(w)) return w;
    return w.split('-').map((part, j) => {
      const bare = part.replace(/[^A-Za-z0-9]/g, '');
      if (bare.length > 1 && ACRONYMS.has(bare)) return part;
      const low = part.toLowerCase();
      if (i > 0 && j === 0 && SMALL.has(low)) return low;
      return low.replace(/^([^a-z]*)([a-z])/, (m, a, c) => a + c.toUpperCase());
    }).join('-');
  }).join('');
}

/** "II. PRELIMINARIES AND …" → {num:'II', text:'Preliminaries and …'} */
function splitHeading(t) {
  const m = String(t).match(/^((?:[IVX]{1,5}|\d{1,2}(?:\.\d{1,2}){0,2}|[A-H])\.?)\s+(.+)$/);
  if (!m) return { num: '', text: titleCase(t) };
  return { num: m[1].replace(/\.$/, ''), text: titleCase(m[2]) };
}

/** "Fig. 3. The structure …" → {label:'Fig. 3.', n:'3', body:'The structure …'} */
function splitCaption(c, type) {
  const re = type === 'fig'
    ? /^\s*((?:Fig\.?|Figure|FIGURE|FIG\.?)\s*(\d+)\s*[.:|—–-]?)\s*/i
    : /^\s*((?:TABLE|Table)\s+([IVXLC]+|\d+)\b\s*[.:|—–-]?)\s*/;
  const m = String(c).match(re);
  if (!m) return { label: '', body: c };
  return { label: m[1].trim(), body: c.slice(m[0].length).trim() };
}

// ---------------------------------------------------------------- 公式（LaTeX → MathML）
function mathml(latex, display) {
  if (!temml) return null;
  try {
    const out = temml.renderToString(latex, { displayMode: !!display, throwOnError: true, annotate: true });
    return out;
  } catch (_) { return null; }
}

const RE_MATH = /\$((?:[^$\\]|\\.)+?)\$/g;
/** 带 $…$ 行内公式的文字 → 安全 HTML（公式转 MathML，其余转义） */
function rich(t) {
  const s = String(t == null ? '' : t);
  let out = '', last = 0, m;
  RE_MATH.lastIndex = 0;
  while ((m = RE_MATH.exec(s))) {
    out += esc(s.slice(last, m.index));
    const ml = mathml(m[1], false);
    out += ml ? `<span class="eqi">${ml}</span>` : `<code class="tex">${esc(m[1])}</code>`;
    last = m.index + m[0].length;
  }
  return out + esc(s.slice(last));
}

// ---------------------------------------------------------------- 表格（MinerU 的 <table>）
const RE_CELL = /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
const cellText = (inner) => String(inner).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const needsTr = (t) => /[A-Za-z]{3,}/.test(String(t).replace(RE_MATH, ' '));

/** 表格里需要翻译的单元格文字（按出现顺序） */
function tableCells(html) {
  const out = [];
  String(html || '').replace(RE_CELL, (m, tag, attrs, inner) => { out.push(cellText(inner)); return m; });
  return out;
}

/** 重建表格：只保留 table/thead/tbody/tr/td/th 和 colspan/rowspan；可翻译的格子做成中英两份 */
function tableHtml(html, zhOf) {
  let k = -1;
  const cells = [];
  const span = (attrs) => (String(attrs).match(/\b(colspan|rowspan)\s*=\s*["']?\d+["']?/gi) || [])
    .map(a => a.replace(/["'\s]/g, '').replace('=', '="') + '"').map(a => ' ' + a.toLowerCase()).join('');
  const body = String(html || '')
    .replace(RE_CELL, (m, tag, attrs, inner) => {
      k++;
      const en = cellText(inner);
      cells.push(needsTr(en) ? `<span class="l-en">${rich(en)}</span><span class="l-zh">${rich(zhOf(k, en))}</span>` : rich(en));
      return `\u0001${tag.toLowerCase()}${span(attrs)}\u0002\u0003${cells.length - 1}\u0003\u0001/${tag.toLowerCase()}\u0002`;
    })
    .replace(/<\/?(table|thead|tbody|tr)\b[^>]*>/gi, (m) => m.replace(/^<(\/?)(\w+)[\s\S]*$/, '\u0001$1$2\u0002').toLowerCase())
    .replace(/<[^>]*>/g, '')
    .replace(/\u0002[^\u0001\u0003]*\u0001/g, '\u0002\u0001')   // 表格结构之间的散落文字（脚本残留等）丢掉
    .replace(/^[^\u0001]*|[^\u0002]*$/g, '')
    .replace(/\u0001/g, '<').replace(/\u0002/g, '>')
    .replace(/\u0003(\d+)\u0003/g, (m, i) => cells[+i]);
  return /<table/.test(body) ? body : `<table>${body}</table>`;
}

/** 列出需要翻译的条目：[{key, en}] */
function translationUnits(ex, paper) {
  const units = [{ key: 'title', en: paper.title || ex.meta.title }];
  ex.blocks.forEach((b, i) => {
    if (b.type === 'heading') {
      const h = splitHeading(b.text);
      if (/^abstract$/i.test(h.text)) return;
      units.push({ key: 'h:' + i, en: h.text });
    } else if (b.type === 'para') {
      units.push({ key: 'p:' + b.id, en: b.text });
    } else if (b.type === 'fig' || b.type === 'table') {
      const c = splitCaption(b.caption, b.type);
      if (c.body) units.push({ key: `cap:${b.type}${b.n}`, en: c.body });
      if (b.type === 'table' && b.html) {
        tableCells(b.html).forEach((t, k) => { if (needsTr(t)) units.push({ key: `td:${b.n}:${k}`, en: t }); });
      }
    }
  });
  return units;
}

function dataUri(dir, file) {
  const p = path.join(dir, file);
  if (!fs.existsSync(p)) return '';
  const ext = path.extname(p).slice(1).toLowerCase();
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,` + fs.readFileSync(p).toString('base64');
}

const bi = (en, zh) => `<span class="l-en">${en}</span><span class="l-zh">${zh}</span>`;

function build({ dir, ex, tr, paper, courseInfo }) {
  ACRONYMS = new Set();
  for (const b of ex.blocks) if (b.type === 'para') for (const m of String(b.text).replace(/\$[^$]*\$/g, ' ').matchAll(/\b[A-Z][A-Z0-9]{1,7}s?\b/g)) ACRONYMS.add(m[0].replace(/s$/, ''));
  const raw = (k, fallback) => (tr[k] != null && tr[k] !== '' ? tr[k] : fallback);
  const T = (k, fallback) => esc(raw(k, fallback));
  const R = (k, fallback) => rich(raw(k, fallback));   // 带行内公式的译文
  const title = paper.title || ex.meta.title;
  const zhTitle = T('title', title);

  // ---------- 正文
  const nav = [];
  let body = '';
  let open = false;
  let paraOpen = false;
  const closePara = () => { if (paraOpen) { body += '</div>\n'; paraOpen = false; } };
  const closeSec = () => { closePara(); if (open) { body += '</section>\n'; open = false; } };

  ex.blocks.forEach((b, i) => {
    if (b.type === 'heading' && b.level === 1) {
      closeSec();
      const isAbs = b.id === 'abs';
      const h = isAbs ? { num: '§', text: 'Abstract' } : splitHeading(b.text);
      const zh = isAbs ? '摘要' : T('h:' + i, h.text);
      const id = b.id || ('s' + i);
      nav.push(`<a data-sec="${id}" href="#${id}">${isAbs ? '摘要' : esc((h.num ? h.num + ' ' : '') + zh)}</a>`);
      body += `<section class="sec" id="${id}">\n<header class="sec-h"><span class="sec-n">${esc(h.num || '·')}</span><div><h2>${bi(esc(h.text), zh)}</h2></div></header>\n`;
      open = true;
      return;
    }
    if (!open) { body += `<section class="sec" id="s0">\n`; open = true; }
    if (b.type === 'heading') {
      closePara();
      const h = splitHeading(b.text);
      const num = h.num ? h.num + '. ' : '';
      body += `<h3 class="sub">${bi(esc(num + h.text), esc(num) + T('h:' + i, h.text))}</h3>\n`;
    } else if (b.type === 'para') {
      closePara();
      body += `<div class="para" id="${b.id}"><div class="txt" title="点击切换中/英">${bi(rich(b.text), R('p:' + b.id, b.text))}</div>`;
      paraOpen = true;
    } else if (b.type === 'eq') {
      const w = Math.round((b.pt_w || b.w / 2.8) * 1.35);
      const ml = b.latex && !b.prefer_img ? mathml(b.latex, true) : null;
      const eq = ml
        ? `<div class="eq eq-ml">${ml}${b.label ? `<span class="eqn">(${esc(b.label)})</span>` : ''}</div>`
        : `<div class="eq eq-img"><img alt="式${esc(b.label)}" src="${dataUri(dir, b.file)}" style="width:${w}px"></div>`;
      if (paraOpen) body += eq; else body += `<div class="para">${eq}</div>\n`;
    } else if (b.type === 'fig') {
      const c = splitCaption(b.caption, 'fig');
      const numbered = !/^u/.test(b.n);
      const capHtml = b.caption ? `<figcaption>${bi(rich(b.caption), (numbered ? `图 ${esc(b.n)}：` : '') + R(`cap:fig${b.n}`, c.body))}</figcaption>` : '';
      const imgs = [b, ...(b.more || [])].map(x => `<img alt="Fig. ${esc(b.n)}" loading="lazy" src="${dataUri(dir, x.file)}" style="max-width:min(100%,${Math.round(x.w / 2.78 * 2.1)}px)">`).join('');
      const fig = `<figure class="fig" id="fig${esc(b.n)}">${imgs}${capHtml}</figure>`;
      if (paraOpen) body += fig; else body += `<div class="para">${fig}</div>\n`;
    } else if (b.type === 'table') {
      const c = splitCaption(b.caption, 'table');
      const numbered = !/^u/.test(b.n);
      const cap = b.caption ? `<div class="tcap">${bi(rich(b.caption), (numbered ? `表 ${esc(b.n)}　` : '') + R(`cap:table${b.n}`, c.body))}</div>` : '';
      const img = `<img alt="Table ${esc(b.n)}" loading="lazy" src="${dataUri(dir, b.file)}" style="max-width:min(100%,${Math.round(b.w / 2.78 * 1.9)}px)">`;
      const tb = b.html
        ? `<div class="tbl tbl-ml txt" id="tab${esc(b.n)}" title="点击切换中/英">${cap}<div class="tscroll">${tableHtml(b.html, (k, en) => raw(`td:${b.n}:${k}`, en))}</div>${b.footnote ? `<div class="tfoot">${rich(b.footnote)}</div>` : ''}<details class="tsrc"><summary>原文截图</summary>${img}</details></div>`
        : `<div class="tbl tbl-img" id="tab${esc(b.n)}">${cap}${img}</div>`;
      if (paraOpen) body += tb; else body += `<div class="para">${tb}</div>\n`;
    }
  });
  closeSec();

  // ---------- 头部信息
  const authors = (paper.authors || []).join(', ');
  const vol = [paper.volume && `${paper.volume}${paper.issue ? `(${paper.issue})` : ''}`, paper.pages].filter(Boolean).join(': ');
  const journal = paper.journal ? `<span><i>${esc(paper.journal)}</i>${vol ? ' ' + esc(vol) : ''}${paper.year ? ', ' + esc(paper.year) : ''}</span>` : (paper.year ? `<span>${esc(paper.year)}</span>` : '');

  const css = tpl('page.css') + `
/* 生成器补充：公式、表格用原文截图 */
.eq.eq-img{background:#fff;text-align:center;padding:6px 10px;white-space:normal}
.eq.eq-img img{max-width:100%;height:auto;vertical-align:middle}
.tbl.tbl-img img{display:block;max-width:100%;height:auto;margin:4px auto 0;background:#fff}
.tbl.tbl-img{background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px 12px}
/* MinerU：公式为 MathML，表格为可翻译的 HTML */
math{font-family:"STIX Two Math","Cambria Math","Noto Sans Math",math;font-size:1.05em}
.eq.eq-ml{display:flex;align-items:center;justify-content:center;gap:18px;background:transparent;white-space:normal;overflow-x:auto}
.eq.eq-ml math{flex:1 1 auto;text-align:center}
.eq .eqn{flex:none;color:var(--muted,#6b7280);font-family:var(--serif);margin-left:auto}
.eqi{white-space:nowrap}
code.tex{font-size:.9em;color:#9a3412}
.tbl.tbl-ml{background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px 12px;cursor:pointer;overflow:hidden}
.tbl.tbl-ml table{width:100%}
.tbl.tbl-ml.txt{margin:0;padding:10px 12px;position:relative}
.tbl.tbl-ml.txt::after{right:6px;top:6px}
.tbl.tbl-ml .l-en,.tbl.tbl-ml .l-zh{font:inherit;line-height:1.5;text-align:inherit}
.tbl.tbl-ml .tscroll{overflow-x:auto}
.tbl.tbl-ml td,.tbl.tbl-ml th{white-space:normal;min-width:3em;border-bottom:1px solid var(--line)}
.tbl.tbl-ml thead th,.tbl.tbl-ml tr:first-child td{font-weight:600;background:var(--paper-2)}
.tbl .tfoot{font-size:12px;color:#6b7280;margin-top:6px}
.tbl details.tsrc{margin-top:8px;font-size:12px;color:#6b7280}
.tbl details.tsrc img{display:block;max-width:100%;height:auto;margin:6px auto 0}`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta content="width=device-width, initial-scale=1" name="viewport"/>
<title>${esc(paper.shortZh || zhTitle)} · 中英对照</title>
${tpl('fonts.html')}
<style>
${css}
</style></head>
<body>
<div class="top"><div class="wrap">
<div class="kicker">文献精读 · 中英对照（点击段落切换语言）</div>
<h1>${bi(esc(title), zhTitle)}</h1>
<div class="meta">
${authors ? `<span>${esc(authors)}</span>` : ''}
${journal}
${paper.doi ? `<span>doi:${esc(paper.doi)}</span>` : ''}
${courseInfo && !/待填写/.test(courseInfo) ? `<span class="course">课程信息：<em>${esc(courseInfo)}</em></span>` : ''}
</div>
<div class="hint"><span>默认显示英文原文。点击任意一段，可在英文与中文之间切换；也可一键切换全文。</span><button class="langbtn" id="langAll" type="button">全部切换为中文</button></div>
</div></div>
<nav aria-label="章节导航" class="secnav"><div class="wrap">
${nav.join('\n')}
</div><div class="progress" id="prog"></div></nav>
<main><div class="wrap">
${body}
<p class="foot-note">${ex.meta && ex.meta.parser === 'mineru'
  ? `英文由 MinerU 本地模型从 PDF 识别，中文为${esc(paper.engineName || '机器')}翻译。公式由模型识别为 LaTeX 后转为 MathML，表格为识别结果（点表格可切换中英，“原文截图”可核对），图片按版面裁自原文。${ex.meta.proofread ? 'AI 已对照原文截图校对过断段、页眉页脚、公式和表格。' : ''}`
  : `英文为原文转录（由 PDF 自动提取），中文为${esc(paper.engineName || '机器')}翻译。公式、表格和图片为原文截图，在两种语言下都显示。`}</p>
</div></main>
<script>${tpl('page.js')}</script></body>
</html>
`;
}

module.exports = { build, translationUnits, splitHeading, splitCaption, rich, tableHtml, tableCells };
