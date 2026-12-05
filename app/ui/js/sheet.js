// 管理模式 ⇄ 阅读模式：阅读页是一张从底部拉上来的“纸”，盖住文献库。
//   打开文献 → 纸从下往上滑入，文献库往后退（缩小、变暗）
//   抓住顶部小横条往下拉 → 跟手；松手超过 1/4 或甩得快 → 回到文献库，否则弹回
//   回到文献库后，底部留一个“继续阅读”胶囊，点它或往上拉 → 回到刚才读的位置（页面不重新加载）
//   键盘：⌘E 来回切换；Esc（非专注模式）回文献库
// 只负责动画和手势；真正的路由切换由调用方传入的 open()/close() 完成。

const body = document.body;
let opts = { open: () => {}, close: () => {}, canOpen: () => false };

function setPull(v) { body.style.setProperty('--pull', String(Math.max(0, Math.min(1, v)))); }

export function setReading(on) {
  body.classList.toggle('reading', !!on);
  body.style.removeProperty('--pull');
}

function drag(startEl, fromOpen) {
  startEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (!fromOpen && !opts.canOpen()) return;
    const y0 = e.clientY, t0 = performance.now();
    const H = window.innerHeight;
    let moved = false, lastY = y0, lastT = t0, vy = 0;
    startEl.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dy = ev.clientY - y0;
      if (!moved && Math.abs(dy) < 4) return;
      if (!moved) { moved = true; body.classList.add('pulling'); }
      const now = performance.now();
      vy = (ev.clientY - lastY) / Math.max(1, now - lastT); lastY = ev.clientY; lastT = now;
      // 打开状态：往下拉 pull 从 1 → 0；关闭状态（从胶囊往上拉）：0 → 1
      setPull(fromOpen ? 1 - Math.max(0, dy) / H : Math.max(0, -dy) / H);
    };
    const up = (ev) => {
      startEl.removeEventListener('pointermove', move);
      startEl.removeEventListener('pointerup', up);
      startEl.removeEventListener('pointercancel', up);
      body.classList.remove('pulling');
      const dy = ev.clientY - y0;
      if (!moved) { body.style.removeProperty('--pull'); if (!fromOpen) opts.open(); return; }
      if (fromOpen) {
        if (dy > H * 0.25 || vy > 0.6) opts.close(); else setReading(true);
      } else {
        if (-dy > H * 0.2 || vy < -0.6) opts.open(); else setReading(false);
      }
    };
    startEl.addEventListener('pointermove', move);
    startEl.addEventListener('pointerup', up);
    startEl.addEventListener('pointercancel', up);
  });
}

export function initSheet(o) {
  opts = { ...opts, ...o };
  drag(document.getElementById('sheetGrip'), true);
  drag(document.getElementById('peek'), false);
}

export function updatePeek(title) {
  const pk = document.getElementById('peek');
  pk.hidden = !title;
  document.getElementById('peekTitle').textContent = title ? '继续阅读：' + title : '';
}
