// 双栏批注版 HTML：左栏英文原文（五色高亮）+ 中文意译块，右栏逐段批注，顶部图例与章节导航，底部论证结构总览。
// 单文件，图表内嵌，可直接用浏览器打开。
const fs = require('fs');
const path = require('path');
const { rich, splitHeading, splitCaption } = require('./build-html');
const { KIND_ZH } = require('./annotate');

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const RE_MATH = /\$((?:[^$\\]|\\.)+?)\$/g;

function dataUri(dir, file) {
  const p = path.join(dir, file || '');
  if (!file || !fs.existsSync(p)) return '';
  const ext = path.extname(p).slice(1).toLowerCase();
  return `data:${ext === 'png' ? 'image/png' : 'image/jpeg'};base64,` + fs.readFileSync(p).toString('base64');
}

/** 英文段落 + 高亮片段 → HTML（公式照常转 MathML，高亮不跨公式） */
function highlight(text, hls) {
  const s = String(text || '');
  const math = [];
  RE_MATH.lastIndex = 0;
  for (let m; (m = RE_MATH.exec(s));) math.push([m.index, m.index + m[0].length]);
  const spans = [];
  for (const h of hls || []) {
    const t = String(h.text || '').trim();
    if (t.length < 3) continue;
    let i = s.indexOf(t);
    if (i < 0) i = s.toLowerCase().indexOf(t.toLowerCase());
    if (i < 0) continue;
    const e = i + t.length;
    if (spans.some(([a, b]) => i < b && e > a)) continue;           // 不重叠
    if (math.some(([a, b]) => i < b && e > a)) continue;            // 不切公式
    spans.push([i, e, h.kind]);
  }
  spans.sort((a, b) => b[0] - a[0]);
  let out = s;
  for (const [a, b, k] of spans) out = out.slice(0, a) + '\u0001' + k + '\u0002' + out.slice(a, b) + '\u0003' + out.slice(b);
  return rich(out)
    .replace(/\u0001(\w+)\u0002/g, (_, k) => `<mark class="hl hl-${k}" title="${KIND_ZH[k] || ''}">`)
    .replace(/\u0003/g, '</mark>');
}

function build({ dir, ex, tr, ann, paper }) {
  const P = ann.paragraphs || {};
  const T = (k, fb) => (tr[k] != null && tr[k] !== '' ? tr[k] : fb);
  const nav = [];
  let body = '';
  let secOpen = false;
  const closeSec = () => { if (secOpen) { body += '</section>\n'; secOpen = false; } };

  ex.blocks.forEach((b, i) => {
    if (b.type === 'heading' && b.level === 1) {
      closeSec();
      const isAbs = b.id === 'abs';
      const h = isAbs ? { num: '', text: 'Abstract' } : splitHeading(b.text);
      const zh = isAbs ? '摘要' : T('h:' + i, h.text);
      const id = b.id || 's' + i;
      nav.push(`<a href="#${id}">${esc((h.num ? h.num + ' ' : '') + zh)}</a>`);
      body += `<section id="${id}"><h2 class="sec"><span class="n">${esc(h.num || '§')}</span>${esc(h.text)}<small>${esc(zh)}</small></h2>\n`;
      secOpen = true;
      return;
    }
    if (!secOpen) { body += '<section id="s0">\n'; secOpen = true; }
    if (b.type === 'heading') {
      const h = splitHeading(b.text);
      body += `<h3 class="sub">${esc((h.num ? h.num + '. ' : '') + h.text)}<small>${esc(T('h:' + i, h.text))}</small></h3>\n`;
    } else if (b.type === 'para') {
      const a = P[b.id];
      const zh = T('p:' + b.id, '');
      body += `<div class="row" id="${b.id}"><div class="l"><div class="en">${highlight(b.text, a && a.highlights)}</div>${zh ? `<div class="zh">${rich(zh)}</div>` : ''}</div>`;
      body += `<aside class="r">${a ? `<div class="ann"><span class="func">${esc(a.func || '段落')}</span>${a.role ? `<p class="role">${esc(a.role)}</p>` : ''}${a.note ? `<p class="note"><b>技巧 / 漏洞</b>${esc(a.note)}</p>` : ''}</div>` : ''}</aside></div>\n`;
    } else if (b.type === 'fig' || b.type === 'table') {
      const c = splitCaption(b.caption, b.type);
      const zh = T(`cap:${b.type}${b.n}`, '');
      const img = dataUri(dir, b.file);
      body += `<div class="row"><div class="l"><figure>${img ? `<img loading="lazy" src="${img}" alt="">` : ''}<figcaption>${rich(b.caption || '')}${zh ? `<span>${b.type === 'fig' ? '图' : '表'} ${esc(b.n)}：${rich(zh || c.body)}</span>` : ''}</figcaption></figure></div><aside class="r"></aside></div>\n`;
    }
  });
  closeSec();

  const o = ann.overview || {};
  const sk = o.skeleton || {};
  const skRows = [['问题', sk.problem], ['论点', sk.thesis], ['证据', sk.evidence], ['回应质疑', sk.rebuttal], ['结论', sk.conclusion]].filter(([, v]) => v);
  const overviewHtml = ann.overview ? `<section class="overview" id="overview"><h2 class="sec"><span class="n">∑</span>论证结构总览</h2>
${o.claim ? `<p class="claim"><b>一句话主张</b>${esc(o.claim)}</p>` : ''}
${skRows.length ? `<table class="skel">${skRows.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}
<div class="sw">${o.strongest ? `<div class="strong"><b>最强处</b>${esc(o.strongest)}</div>` : ''}${o.weakest ? `<div class="weak"><b>最弱处</b>${esc(o.weakest)}</div>` : ''}</div></section>` : '';
  if (ann.overview) nav.push('<a href="#overview">总览</a>');

  const src = [paper.journal, paper.year].filter(Boolean).join(' · ');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(paper.titleZh || paper.title)} · AI 批注</title>
<style>
:root{--bg:#faf7f0;--ink:#1f2328;--mute:#6b6f76;--line:#e6e0d2;--navy:#1d2a44;--zhbg:#f0ece2;--zhbar:#b9a77d;--ui:"IBM Plex Sans",-apple-system,"PingFang SC","Noto Sans SC",sans-serif;--serif:Lora,"New York",Georgia,serif;--zh:"Songti SC","Noto Serif SC","PingFang SC",serif}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.7 var(--ui)}
.top{background:var(--navy);color:#fff;padding:28px 0 18px}.wrap{max-width:1240px;margin:0 auto;padding:0 28px}
.top h1{font:600 24px/1.35 var(--serif);margin:0 0 4px}.top .tzh{color:#cfd6e6;font-size:16px;margin:0 0 8px}.top .meta{color:#aab4c8;font-size:13px}
.legend{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;font-size:12.5px}.legend span{padding:1px 8px;border-radius:4px;color:#1f2328}
.secnav{position:sticky;top:0;z-index:5;background:rgba(250,247,240,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.secnav .wrap{display:flex;gap:4px;overflow-x:auto;padding-top:8px;padding-bottom:8px}.secnav a{white-space:nowrap;color:var(--mute);text-decoration:none;font-size:13px;padding:3px 10px;border-radius:6px}.secnav a:hover{background:#efe9db;color:var(--ink)}
main{padding-bottom:60px}
h2.sec{font:600 21px/1.4 var(--serif);margin:42px 0 14px;padding-bottom:8px;border-bottom:1px solid var(--line);display:flex;align-items:baseline;gap:12px}
h2.sec .n{color:#2c5aa0;font-family:var(--ui);font-size:16px}h2.sec small,h3.sub small{font:500 14px var(--ui);color:var(--mute);margin-left:6px}
h3.sub{font:600 17px/1.4 var(--serif);margin:26px 0 10px}
.row{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:28px;margin:0 0 18px}
.en{font:16px/1.8 var(--serif)}.zh{margin-top:8px;background:var(--zhbg);border-left:3px solid var(--zhbar);padding:10px 14px;border-radius:0 6px 6px 0;font:15px/1.85 var(--zh);color:#3a3a36}
.ann{border-left:2px solid #d8cfbb;padding:2px 0 2px 14px;font-size:13.5px;line-height:1.7;color:#33363b;position:sticky;top:52px}
.func{display:inline-block;background:var(--navy);color:#fff;font-size:12px;border-radius:4px;padding:0 8px;margin-bottom:6px}
.ann p{margin:4px 0}.note b{display:block;font-size:12px;color:#a2552b}
mark.hl{color:inherit;border-radius:3px;padding:0 1px}.hl-thesis,.lg-thesis{background:#fde68a}.hl-concept,.lg-concept{background:#fecaca}.hl-evidence,.lg-evidence{background:#bfdbfe}.hl-concession,.lg-concession{background:#bbf7d0}.hl-method,.lg-method{background:#e9d5ff}
figure{margin:6px 0;background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px}figure img{display:block;max-width:100%;margin:0 auto}figcaption{font-size:12.5px;color:#4a4d55;margin-top:6px}figcaption span{display:block;color:var(--mute)}
.overview{background:#fff;border:1px solid var(--line);border-radius:12px;padding:6px 26px 22px;margin-top:40px}
.claim{font:600 16px/1.7 var(--zh);background:#fff7e0;border-radius:8px;padding:10px 14px}.claim b,.sw b{display:block;font:600 12px var(--ui);color:var(--mute);margin-bottom:2px}
.skel{width:100%;border-collapse:collapse;margin:12px 0}.skel th{width:96px;text-align:left;color:var(--mute);font-weight:500;vertical-align:top;padding:7px 0;border-top:1px solid var(--line)}.skel td{padding:7px 0;border-top:1px solid var(--line)}
.sw{display:grid;grid-template-columns:1fr 1fr;gap:14px}.strong,.weak{border-radius:8px;padding:10px 14px}.strong{background:#ecf7ef}.weak{background:#fbeeee}
.foot{color:var(--mute);font-size:12px;margin-top:30px}
@media(max-width:900px){.row{grid-template-columns:1fr;gap:6px}.ann{position:static}.sw{grid-template-columns:1fr}}
</style></head><body>
<header class="top"><div class="wrap"><h1>${esc(paper.title)}</h1>${paper.titleZh ? `<p class="tzh">${esc(paper.titleZh)}</p>` : ''}
<div class="meta">${esc((paper.authors || []).join(', '))}${src ? ' · ' + esc(src) : ''}</div>
<div class="legend">${Object.entries(KIND_ZH).map(([k, v]) => `<span class="lg-${k}">${v}</span>`).join('')}</div></div></header>
<nav class="secnav"><div class="wrap">${nav.join('')}</div></nav>
<main class="wrap">${body}${overviewHtml}
<p class="foot">AI 批注${ann.providers && ann.providers.length ? '（' + esc(ann.providers.join('、')) + '）' : ''}，仅供精读参考。由 路文 Luwen 生成。</p></main>
</body></html>`;
}

module.exports = { build, highlight };
