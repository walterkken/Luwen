// 小工具：图标、转义、提示条、右键菜单、弹出框、对话框
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const P = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
export const ICONS = {
  sidebar: P('<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M9 4.5v15"/>'),
  search: P('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
  list: P('<path d="M4 7h16M4 12h16M4 17h10"/>'),
  clock: P('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  grid: P('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  back: P('<path d="m15 18-6-6 6-6"/>'),
  fwd: P('<path d="m9 18 6-6-6-6"/>'),
  toc: P('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".9" fill="currentColor"/><circle cx="4.5" cy="12" r=".9" fill="currentColor"/><circle cx="4.5" cy="18" r=".9" fill="currentColor"/>'),
  focus: P('<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>'),
  share: P('<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
  doc: P('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
  more: P('<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>'),
  down: P('<path d="m6 9 6 6 6-6"/>'),
  nebula: P('<circle cx="12" cy="12" r="2.4"/><circle cx="5" cy="7" r="1.4"/><circle cx="18.5" cy="5.5" r="1.6"/><circle cx="19" cy="16.5" r="1.3"/><circle cx="7" cy="18.5" r="1.7"/><path d="m6.2 7.9 3.8 2.6M13.8 10.3l3.5-3.6M14.2 13l3.6 2.8M10.6 13.9l-2.6 3.3"/>'),
  spark: P('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>'),
  x: P('<path d="M6 6l12 12M18 6 6 18"/>'),
  sun: P('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: P('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>'),
  folder: P('<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  tray: P('<path d="M4 13.5 6.2 6.3A1.5 1.5 0 0 1 7.6 5.2h8.8a1.5 1.5 0 0 1 1.4 1.1L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z"/><path d="M4 13.5h4.5l1 2h5l1-2H20"/>'),
  pdf: P('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
};
export const icon = (n) => ICONS[n] || '';

export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-ico]').forEach(el => { if (!el.innerHTML) el.innerHTML = icon(el.dataset.ico); });
}

export function html(strings, ...vals) {
  return strings.reduce((a, s, i) => a + s + (i < vals.length ? vals[i] : ''), '');
}

export function el(htmlStr) {
  const t = document.createElement('template');
  t.innerHTML = htmlStr.trim();
  return t.content.firstElementChild;
}

// ---------------- 提示条
export function toast(msg, opts = {}) {
  const box = document.getElementById('toasts');
  let t = opts.key && box.querySelector(`[data-key="${opts.key}"]`);
  if (!t) {
    t = el(`<div class="toast"></div>`);
    if (opts.key) t.dataset.key = opts.key;
    box.appendChild(t);
  }
  t.className = 'toast' + (opts.error ? ' error' : '');
  t.innerHTML = esc(msg) + (opts.pct != null && opts.pct >= 0 ? `<div class="tp"><i style="width:${opts.pct}%"></i></div>` : '');
  clearTimeout(t._timer);
  const keep = opts.pct != null && opts.pct >= 0 && opts.pct < 100;
  if (!keep) t._timer = setTimeout(() => t.remove(), opts.error ? 7000 : 2600);
  return t;
}

// ---------------- 关闭所有浮层
export function closeLayers() {
  document.getElementById('layer').innerHTML = '';
}
document.addEventListener('mousedown', (e) => {
  const layer = document.getElementById('layer');
  if (!layer || !layer.firstChild) return;
  if (e.target.closest('.menu, .popover, .modal')) return;
  if (layer.querySelector('.modal-bg')) return;
  closeLayers();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLayers(); });

function place(node, x, y) {
  document.getElementById('layer').appendChild(node);
  const r = node.getBoundingClientRect();
  node.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  node.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
}

/** 右键菜单。items: [{label, key?, action, disabled?} | '-' | {header}] */
export function menu(items, x, y) {
  closeLayers();
  const m = el('<div class="menu"></div>');
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { m.appendChild(el('<div class="sep"></div>')); continue; }
    if (it.header) { m.appendChild(el(`<div class="mh">${esc(it.header)}</div>`)); continue; }
    const mi = el(`<div class="mi${it.disabled ? ' disabled' : ''}"><span>${esc(it.label)}</span>${it.key ? `<span class="k">${esc(it.key)}</span>` : ''}</div>`);
    mi.onclick = () => { closeLayers(); it.action && it.action(); };
    m.appendChild(mi);
  }
  place(m, x, y);
  return m;
}

/** 锚在按钮下方的弹出框 */
export function popover(anchor, content) {
  closeLayers();
  const p = el('<div class="popover"></div>');
  if (typeof content === 'string') p.innerHTML = content; else p.appendChild(content);
  const r = anchor.getBoundingClientRect();
  place(p, r.right - 260, r.bottom + 8);
  return p;
}

/** 对话框。返回 Promise<按钮值>；buttons: [{label, value, primary, danger}] */
export function modal({ title, body, buttons = [{ label: '好', value: true, primary: true }], onOpen }) {
  closeLayers();
  return new Promise((resolve) => {
    const bg = el(`<div class="modal-bg"><div class="modal"><header>${esc(title)}</header><div class="body"></div><footer></footer></div></div>`);
    const b = bg.querySelector('.body');
    if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body);
    const f = bg.querySelector('footer');
    const done = (v) => { bg.remove(); resolve(v); };
    for (const btn of buttons) {
      const x = el(`<button class="btn${btn.primary ? ' primary' : ''}${btn.danger ? ' danger' : ''}">${esc(btn.label)}</button>`);
      x.onclick = () => done(typeof btn.value === 'function' ? btn.value(b) : btn.value);
      f.appendChild(x);
    }
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) done(null); });
    bg.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') done(null);
      if (e.key === 'Enter' && !e.target.matches('textarea')) { const p = buttons.find(x => x.primary); if (p) done(typeof p.value === 'function' ? p.value(b) : p.value); }
    });
    document.getElementById('layer').appendChild(bg);
    onOpen && onOpen(b);
    const first = b.querySelector('input, textarea, select');
    if (first) setTimeout(() => first.focus(), 30);
  });
}

export async function prompt(title, value = '', placeholder = '') {
  return modal({
    title,
    body: `<div class="field"><input type="text" value="${esc(value)}" placeholder="${esc(placeholder)}"></div>`,
    buttons: [{ label: '取消', value: null }, { label: '好', primary: true, value: (b) => b.querySelector('input').value.trim() }],
  });
}

export function confirmBox(title, text, okLabel = '好', danger = false) {
  return modal({ title, body: `<p>${esc(text)}</p>`, buttons: [{ label: '取消', value: false }, { label: okLabel, value: true, primary: !danger, danger }] });
}

export function shortAuthors(authors) {
  const a = authors || [];
  const last = (s) => { const p = String(s).trim().split(/\s+/); return p[p.length - 1]; };
  if (!a.length) return '';
  if (a.length === 1) return last(a[0]);
  if (a.length === 2) return last(a[0]) + ', ' + last(a[1]);
  return last(a[0]) + ' 等';
}

export function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
