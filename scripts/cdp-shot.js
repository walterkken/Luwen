#!/usr/bin/env node
// 开发用：给用 --remote-debugging-port 启动的 LitReader 截图 / 执行一段 JS（不需要系统“屏幕录制”权限）。
//   npx electron . --remote-debugging-port=9333 &
//   node scripts/cdp-shot.js out.png "document.getElementById('btnSidebar').click()"
// 需要 Node 22+（自带 WebSocket）。
const fs = require('fs');
const [out = 'shot.png', js = '', port = '9333'] = process.argv.slice(2);

(async () => {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = list.find(t => t.type === 'page' && /index\.html/.test(t.url)) || list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let n = 0; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
  await new Promise(r => { ws.onopen = r; });
  const call = (method, params = {}) => new Promise(r => { const id = ++n; wait.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  if (js) {
    const r = await call('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true });
    console.log('eval:', JSON.stringify(r.result && r.result.result && r.result.result.value));
    await new Promise(r => setTimeout(r, 600));
  }
  const s = await call('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(s.result.data, 'base64'));
  console.log('saved', out);
  ws.close();
})().catch(e => { console.error(e.message); process.exit(1); });
