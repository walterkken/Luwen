// 读者自己的标记和批语，直接画在正文里（像老师批改作文：红笔划线、波浪线、圈出，批语用红色手写体紧跟在后面）。
// 选中文字 → 弹出小工具条；点已有标记 → 改批语 / 换笔 / 删除。存在论文文件夹的 marks.json。
//
// 定位方式：段落（带 id 的元素）+ 语言（l-en / l-zh）+ 第几个同语言块 + 字符起止位置。
// 字符位置只数正文文字，不数批语，所以多个标记叠在一起也不会乱。
import { api } from './api.js';
import { menu, prompt, toast } from './util.js';

export const PENS = {
  line: '红笔划线',
  wave: '波浪线',
  circle: '圈出',
  hl: '荧光笔',
};

const CSS = `
.lm{cursor:pointer;color:inherit;background:none;border-radius:2px}
.lm-line{text-decoration:underline;text-decoration-color:#d0342c;text-decoration-thickness:1.6px;text-underline-offset:4px;-webkit-text-decoration-skip:none;text-decoration-skip-ink:none}
.lm-wave{text-decoration:underline wavy #d0342c;text-decoration-thickness:1.2px;text-underline-offset:4px;text-decoration-skip-ink:none}
.lm-circle{outline:1.6px solid #d0342c;outline-offset:1px;border-radius:10px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.lm-hl{background:linear-gradient(transparent 52%,rgba(255,206,0,.5) 52%)}
.lm.lm-on{background-color:rgba(208,52,44,.08)}
.lm-note{font-family:"Kaiti SC","STKaiti","KaiTi","楷体",cursive;color:#c8241b;font-size:1.02em;margin:0 3px 0 4px;cursor:pointer;letter-spacing:.02em;font-style:normal;white-space:normal}
.lm-note::before{content:"✎";font-size:.8em;margin-right:2px;opacity:.75}
.lm-bar{position:fixed;z-index:99;display:flex;gap:2px;padding:4px;background:#2b2b2e;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.25);font:13px -apple-system,"PingFang SC",sans-serif;user-select:none}
.lm-bar button{border:0;background:transparent;color:#fff;padding:5px 9px;border-radius:7px;cursor:pointer;font:inherit;white-space:nowrap}
.lm-bar button:hover{background:rgba(255,255,255,.14)}
.lm-bar .s-line{text-decoration:underline;text-decoration-color:#ff6b5e;text-underline-offset:3px}
.lm-bar .s-wave{text-decoration:underline wavy #ff6b5e;text-underline-offset:3px}
.lm-bar .s-circle span{outline:1.4px solid #ff6b5e;border-radius:8px;padding:0 3px}
.lm-bar .s-hl span{background:linear-gradient(transparent 50%,rgba(255,206,0,.7) 50%)}
.lm-bar .s-note{color:#ff8f86;font-family:"Kaiti SC","STKaiti","KaiTi",cursive;font-size:14px}
`;

let ctx = null;   // { id, frame, doc, marks }

const uid = () => 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------------------------------------------------------------- 定位
function containerOf(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  return el && el.closest('.l-en, .l-zh');
}
function anchorOf(c) {
  const a = c.parentElement && c.parentElement.closest('[id]');
  if (!a) return null;
  const lang = c.classList.contains('l-zh') ? 'zh' : 'en';
  const idx = [...a.querySelectorAll('.l-' + lang)].indexOf(c);
  return { aid: a.id, lang, idx };
}
function containerFor(m) {
  const a = ctx.doc.getElementById(m.aid);
  return a && a.querySelectorAll('.l-' + m.lang)[m.idx];
}
function textNodes(c) {
  const out = [];
  const w = ctx.doc.createTreeWalker(c, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement.closest('.lm-note') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
  return out;
}
function offsetIn(c, node, off) {
  let n = 0;
  for (const t of textNodes(c)) {
    if (t === node) return n + off;
    if (node.nodeType === 1 && node.contains(t)) return n;   // 落在元素边界上
    n += t.data.length;
  }
  return n;
}

// ---------------------------------------------------------------- 画 / 擦
function paint(m) {
  const c = containerFor(m);
  if (!c) return false;
  let pos = 0, last = null;
  for (const t of textNodes(c)) {
    const s = pos, e = pos + t.data.length;
    pos = e;
    if (e <= m.start || s >= m.end) continue;
    let node = t;
    const a = Math.max(0, m.start - s), b = Math.min(t.data.length, m.end - s);
    if (b < node.data.length) node.splitText(b);
    if (a > 0) node = node.splitText(a);
    const w = ctx.doc.createElement('mark');
    w.className = 'lm lm-' + m.pen;
    w.dataset.mid = m.id;
    node.parentNode.insertBefore(w, node);
    w.appendChild(node);
    last = w;
  }
  if (last && m.note) {
    const n = ctx.doc.createElement('span');
    n.className = 'lm-note';
    n.dataset.mid = m.id;
    n.textContent = m.note;
    last.after(n);
  }
  return !!last;
}
function clearAll() {
  const d = ctx.doc;
  d.querySelectorAll('.lm-note').forEach(n => n.remove());
  const parents = new Set();
  d.querySelectorAll('mark.lm').forEach(w => { parents.add(w.parentNode); w.replaceWith(...w.childNodes); });
  parents.forEach(p => p.normalize && p.normalize());
}
function repaint() {
  clearAll();
  // 先画长的再画短的，嵌套更自然
  [...ctx.marks].sort((a, b) => (b.end - b.start) - (a.end - a.start)).forEach(paint);
}
async function save() {
  try { await api.saveMarks(ctx.id, ctx.marks); } catch (e) { toast('标记没存上：' + e.message, { error: true }); }
}

// ---------------------------------------------------------------- 交互
function hideBar() { ctx && ctx.doc.querySelectorAll('.lm-bar').forEach(b => b.remove()); }

function showBar(range) {
  hideBar();
  const d = ctx.doc, win = d.defaultView;
  const r = range.getBoundingClientRect();
  const bar = d.createElement('div');
  bar.className = 'lm-bar';
  bar.innerHTML = `<button data-pen="line" class="s-line">划线</button><button data-pen="wave" class="s-wave">波浪线</button>` +
    `<button data-pen="circle" class="s-circle"><span>圈出</span></button><button data-pen="hl" class="s-hl"><span>荧光笔</span></button>` +
    `<button data-pen="note" class="s-note">写批语</button>`;
  d.body.appendChild(bar);
  const x = Math.max(8, Math.min(r.left + r.width / 2 - bar.offsetWidth / 2, win.innerWidth - bar.offsetWidth - 8));
  const y = r.top > 54 ? r.top - bar.offsetHeight - 8 : r.bottom + 8;
  bar.style.left = x + 'px';
  bar.style.top = y + 'px';
  const saved = range.cloneRange();
  bar.addEventListener('mousedown', (e) => e.preventDefault());   // 不让点按钮把选区弄没
  bar.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pen]');
    if (!b) return;
    e.stopPropagation();
    hideBar();
    await addMark(saved, b.dataset.pen);
  });
}

async function addMark(range, pen) {
  const c = containerOf(range.startContainer);
  const anc = c && anchorOf(c);
  if (!anc) return toast('这里不能标记（只支持正文段落和标题）');
  const start = offsetIn(c, range.startContainer, range.startOffset);
  let end = c.contains(range.endContainer) ? offsetIn(c, range.endContainer, range.endOffset) : textNodes(c).reduce((n, t) => n + t.data.length, 0);
  if (end <= start) return;
  const text = textNodes(c).map(t => t.data).join('').slice(start, end);
  let note = '';
  if (pen === 'note') {
    note = await prompt('写批语', '', '会用红色手写体直接写在这段话后面');
    if (!note) return;
    pen = 'wave';
  }
  ctx.doc.getSelection().removeAllRanges();
  ctx.marks.push({ id: uid(), ...anc, start, end, text, pen, note, at: Date.now() });
  repaint();
  save();
}

function markMenu(id, e) {
  const m = ctx.marks.find(x => x.id === id);
  if (!m) return;
  const fr = ctx.frame.getBoundingClientRect();
  const x = fr.left + e.clientX, y = fr.top + e.clientY;
  ctx.doc.querySelectorAll(`[data-mid="${id}"]`).forEach(el => el.classList.add('lm-on'));
  const done = () => { repaint(); save(); };
  menu([
    { header: `“${m.text.slice(0, 18)}${m.text.length > 18 ? '…' : ''}”` },
    { label: m.note ? '改批语…' : '写批语…', action: async () => { const v = await prompt(m.note ? '改批语' : '写批语', m.note || '', '会用红色手写体直接写在这段话后面'); if (v != null) { m.note = v.trim(); done(); } } },
    ...(m.note ? [{ label: '去掉批语（保留划线）', action: () => { m.note = ''; done(); } }] : []),
    '-',
    ...Object.entries(PENS).map(([k, v]) => ({ label: (m.pen === k ? '✓ ' : '　') + v, action: () => { m.pen = k; done(); } })),
    '-',
    { label: '删除这个标记', action: () => { ctx.marks = ctx.marks.filter(z => z.id !== id); done(); } },
  ], x, y);
  setTimeout(() => ctx && ctx.doc.querySelectorAll('.lm-on').forEach(el => el.classList.remove('lm-on')), 2500);
}

/** 中英版页面加载完后调用：画出已有标记，开启选中即标记。 */
export async function initMarks(frame, p) {
  const doc = frame.contentDocument;
  ctx = { id: p.id, frame, doc, marks: [] };
  const st = doc.createElement('style'); st.id = 'lm-css'; st.textContent = CSS; doc.head.appendChild(st);
  try { ctx.marks = (await api.readMarks(p.id)) || []; } catch (_) { ctx.marks = []; }
  if (ctx.doc !== doc) return;
  repaint();

  doc.addEventListener('mouseup', (e) => {
    if (e.target.closest('.lm-bar')) return;
    setTimeout(() => {
      const sel = doc.getSelection();
      if (!sel || sel.isCollapsed || !String(sel).trim()) return hideBar();
      const r = sel.getRangeAt(0);
      if (!containerOf(r.startContainer)) return hideBar();
      showBar(r);
    }, 0);
  });
  // 点已有标记 / 批语：弹菜单（捕获阶段拦下，不触发段落的中英翻面）
  doc.addEventListener('click', (e) => {
    const t = e.target.closest('[data-mid]');
    if (!t || String(doc.getSelection())) return;
    e.stopPropagation(); e.preventDefault();
    markMenu(t.dataset.mid, e);
  }, true);
  doc.addEventListener('mousedown', (e) => { if (!e.target.closest('.lm-bar')) hideBar(); });
  doc.addEventListener('scroll', hideBar, { passive: true });
}
