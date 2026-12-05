// 中英版里的复制小工具：鼠标移到公式上出“复制 LaTeX”，移到图片上出“复制图片”；右键也有同样的选项。
// 公式的 LaTeX 来自 MathML / KaTeX 里的 <annotation encoding="application/x-tex">，或元素上的 data-latex。
// 图片按图像本身写进剪贴板（主进程 clipboard.writeImage），可直接粘到 Word / PPT。
import { api } from './api.js';
import { menu, toast } from './util.js';

const CSS = `
.ct-btn{position:absolute;z-index:98;border:0;border-radius:7px;background:rgba(32,33,36,.86);color:#fff;font:12px/1 -apple-system,"PingFang SC",sans-serif;padding:6px 9px;cursor:pointer;box-shadow:0 3px 12px rgba(0,0,0,.2);opacity:0;transition:opacity .12s;pointer-events:auto;user-select:none}
.ct-btn.show{opacity:1}.ct-btn:hover{background:#0a60c8}
.ct-hover{outline:1.5px dashed rgba(10,96,200,.55);outline-offset:3px;border-radius:4px}
`;
const MATH = '.katex-display, .katex, .eq, .eqi, mjx-container, math';

function mathOf(el) {
  if (!el || !el.closest) return null;
  let m = el.closest(MATH);
  if (!m) return null;
  // 取最外层的公式容器（.eq 包着 math）
  for (let p = m.parentElement; p; p = p.parentElement) { if (p.matches && p.matches('.eq, .eqi, .katex-display')) m = p; else if (p.matches && !p.matches(MATH)) break; }
  return m;
}
export function latexOf(m) {
  if (!m) return '';
  const a = m.querySelector('annotation[encoding*="tex"]') || (m.matches('annotation') ? m : null);
  if (a) return a.textContent.trim();
  const d = m.closest('[data-latex], [data-tex]');
  if (d) return (d.dataset.latex || d.dataset.tex || '').trim();
  const s = m.querySelector('script[type^="math/tex"]');
  return s ? s.textContent.trim() : '';
}
function imgOf(el) {
  if (!el || !el.closest) return null;
  const img = el.closest('img');
  return img && img.naturalWidth >= 24 ? img : null;
}
function imgName(img) {
  const f = img.closest('figure, .tbl, .eq');
  if (!f) return '图片';
  if (f.matches('.eq')) return '公式图片';
  return f.id ? f.id.replace(/^fig/, '图 ').replace(/^tab/, '表 ') : '图片';
}

async function copyImage(img) {
  try {
    let src = img.src;
    if (!src.startsWith('data:')) {
      // 非内嵌图片：画到 canvas 再取 dataURL
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      src = c.toDataURL('image/png');
    }
    await api.copyImage(src);
    toast(`已复制${imgName(img)}，可以直接粘贴到 Word / PPT`);
  } catch (e) { toast('复制图片失败：' + e.message, { error: true }); }
}
let paperId = null;
const formulaText = (m) => m.textContent.replace(/\s+/g, ' ').trim();
const canAi = (m) => !latexOf(m) && !m.querySelector('img') && formulaText(m).length > 1;

// 旧版中英页的公式只有 Unicode 文字：让 AI 转写成 LaTeX（结果存在论文文件夹，下次直接用）
async function aiLatex(m) {
  toast('AI 正在把公式转成 LaTeX…', { key: 'ftex', pct: 30 });
  try {
    const tex = await api.formulaLatex(paperId, formulaText(m));
    m.dataset.latex = tex;
    return tex;
  } catch (e) {
    toast('转 LaTeX 失败：' + e.message, { key: 'ftex', error: true });
    return '';
  }
}

async function copyLatex(m, display) {
  let tex = latexOf(m);
  if (!tex && canAi(m)) tex = await aiLatex(m);
  if (!tex) return toast('这个公式没有 LaTeX 源码（是图片），可以用“复制图片”', { error: true });
  const text = display === 'block' ? `\\[\n${tex}\n\\]` : display === 'inline' ? `$${tex}$` : tex;
  await api.copyText(text);
  toast('已复制 LaTeX：' + (tex.length > 40 ? tex.slice(0, 40) + '…' : tex), { key: 'ftex' });
}

/** 中英版页面加载完后调用 */
export function initCopyTools(frame, p) {
  paperId = p && p.id;
  const doc = frame.contentDocument, win = frame.contentWindow;
  const st = doc.createElement('style'); st.textContent = CSS; doc.head.appendChild(st);
  const btn = doc.createElement('button');
  btn.className = 'ct-btn';
  doc.body.appendChild(btn);
  let target = null, kind = '', hideT = 0;

  const place = (el) => {
    const r = el.getBoundingClientRect();
    btn.style.left = (r.right + win.scrollX - btn.offsetWidth) + 'px';
    btn.style.top = (Math.max(r.top, 0) + win.scrollY - btn.offsetHeight - 4) + 'px';
    if (r.top < btn.offsetHeight + 8) btn.style.top = (r.top + win.scrollY + 4) + 'px';
  };
  const show = (el, k) => {
    clearTimeout(hideT);
    if (target === el) return;
    if (target) target.classList.remove('ct-hover');
    target = el; kind = k;
    el.classList.add('ct-hover');
    btn.textContent = k === 'math' ? (latexOf(el) || canAi(el) ? '复制 LaTeX' : '复制公式图片') : '复制图片';
    place(el);
    btn.classList.add('show');
  };
  const hide = () => {
    hideT = setTimeout(() => { btn.classList.remove('show'); if (target) target.classList.remove('ct-hover'); target = null; }, 250);
  };

  doc.addEventListener('mouseover', (e) => {
    if (e.target === btn) { clearTimeout(hideT); return; }
    const m = mathOf(e.target);
    if (m) return show(m, 'math');
    const img = imgOf(e.target);
    if (img) return show(img, 'img');
    if (target && !target.contains(e.target)) hide();
  });
  doc.addEventListener('mouseleave', hide);
  btn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!target) return;
    if (kind === 'math') {
      if (latexOf(target) || canAi(target)) copyLatex(target);
      else { const img = target.querySelector('img'); if (img) copyImage(img); }
    } else copyImage(target);
  });
  win.addEventListener('scroll', () => { if (target) place(target); }, { passive: true });

  // 右键：公式 / 图片
  doc.addEventListener('contextmenu', (e) => {
    const m = mathOf(e.target), img = imgOf(e.target);
    if (!m && !img) return;
    e.preventDefault();
    const fr = frame.getBoundingClientRect();
    const items = [];
    if (m && (latexOf(m) || canAi(m))) {
      items.push({ label: '复制 LaTeX', action: () => copyLatex(m) });
      items.push({ label: '复制 LaTeX（带 $…$）', action: () => copyLatex(m, 'inline') });
      items.push({ label: '复制 LaTeX（带 \\[ … \\]）', action: () => copyLatex(m, 'block') });
    }
    const im = img || (m && m.querySelector('img'));
    if (im) items.push({ label: '复制图片', action: () => copyImage(im) });
    if (m && !latexOf(m)) items.push({ label: '复制公式文字', action: async () => { await api.copyText(formulaText(m)); toast('已复制公式文字'); } });
    if (items.length) menu(items, fr.left + e.clientX, fr.top + e.clientY);
  });
}
