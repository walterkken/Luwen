#!/usr/bin/env node
// 不开 Electron，在浏览器里跑同一套界面和后端（调界面、在没有桌面环境时用）。
//   npm run preview  →  打开 http://localhost:5178
// 环境变量 LIT_LIB 可指定文献库文件夹，LIT_SETTINGS 指定设置文件。
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const { Settings } = require('../app/lib/settings');
const { Library } = require('../app/lib/library');
const { Pipeline } = require('../app/lib/pipeline');
const python = require('../app/lib/python');
const { AiHub } = require('../app/lib/ai');
const refs = require('../app/lib/refs');

const PORT = +process.env.PORT || 5178;
const UI = path.join(__dirname, '..', 'app', 'ui');
const settings = new Settings(process.env.LIT_SETTINGS || path.join(os.homedir(), '.litreader', 'settings.json'));
if (process.env.LIT_LIB) settings.data.libraryDir = process.env.LIT_LIB;
const library = new Library(settings.get('libraryDir'));
const clients = new Set();
const emit = (event, payload) => clients.forEach(res => res.write(`data: ${JSON.stringify({ event, payload })}\n\n`));
const ai = new AiHub({ settings, emit, workDir: path.join(os.homedir(), '.litreader', 'ai-sandbox') });
const pipeline = new Pipeline({ library, settings, emit, ai, changed: () => emit('changed', snapshot()) });
const snapshot = () => ({ library: library.snapshot(), libraryDir: library.dir, settings: settings.all(), platform: process.platform, ai: ai.snapshot() });
ai.detect().catch(() => {});
const changed = () => emit('changed', snapshot());

const API = {
  state: () => snapshot(),
  async importPdfs(paths, opts) {
    const out = [];
    for (const p of paths) { try { out.push(await pipeline.importPdf(p, opts || {})); } catch (e) { out.push({ error: e.message, file: p }); } changed(); }
    return out;
  },
  updatePaper: (id, patch) => { const p = library.update(id, patch); changed(); return p; },
  removePaper: (id, del) => { library.remove(id, del); changed(); return true; },
  async generate(id, opts) { const j = pipeline.generate(id, opts || {}); changed(); try { return await j; } finally { changed(); } },
  reparseFront: (id) => pipeline.reparseFront(id),
  readHtml: (id, which) => { const p = library.get(id); if (which === 'front') return fs.readFileSync(path.join(library.paperDir(p), 'front.html'), 'utf8'); if (which === 'annotated' && p.annotated) return fs.readFileSync(path.join(library.paperDir(p), p.annotated), 'utf8'); if (!p.html) throw new Error('还没有生成中英版'); library.update(id, { lastRead: Date.now() }); return fs.readFileSync(path.join(library.paperDir(p), p.html), 'utf8'); },
  readExtract: (id) => JSON.parse(fs.readFileSync(path.join(library.paperDir(id), 'extract.json'), 'utf8')),
  openPdf: () => true, openHtmlInBrowser: () => true, reveal: () => true, openExternal: () => true,
  async lookupMetrics(id) { const m = await pipeline.lookupMetrics(id); changed(); return m; },
  setJournalMetrics(j, m) {
    library.setJournal(j, m);
    for (const q of library.list()) if (library.journalKey(q.journal) === library.journalKey(j)) library.update(q.id, { metrics: { ...m } });
    changed(); return true;
  },
  addProject: (n, a) => { const r = library.addProject(n, a); changed(); return r; },
  setProjectArea: (id, a) => { library.setProjectArea(id, a); changed(); return true; },
  addArea: (n) => { const r = library.addArea(n); changed(); return r; },
  renameArea: (id, n) => { library.renameArea(id, n); changed(); return true; },
  removeArea: (id) => { library.removeArea(id); changed(); return true; },
  renameProject: (id, n) => { library.renameProject(id, n); changed(); return true; },
  removeProject: (id) => { library.removeProject(id); changed(); return true; },
  setTagColor: (n, c) => { library.setTagColor(n, c); changed(); return true; },
  removeTag: (n) => { library.removeTag(n); changed(); return true; },
  async annotate(id, opts) { try { return await pipeline.annotatePaper(id, opts || {}); } finally { changed(); } },
  formulaLatex: (id, t) => 'x^2 % 预览里的假结果：' + String(t).slice(0, 20),
  copyText: () => true, copyImage: () => true, saveText: (n) => '/tmp/' + n,
  logReading: (id, r) => { library.addReading(id, r || {}); return true; },
  idleSeconds: () => 0,
  readRefs: () => refs.readAll(library),
  fetchRefs: () => refs.fetchMissing(library, (i, n) => emit('refs', { done: i, total: n })),
  readMarks: (id) => library.readMarks(id),
  saveMarks: (id, m) => library.saveMarks(id, m),
  setPaperTags: (id, t) => { library.setPaperTags(id, t); changed(); return true; },
  updateSettings: (patch) => { const s = settings.update(patch); if (patch.libraryDir && patch.libraryDir !== library.dir) library.setDir(patch.libraryDir); changed(); return s; },
  pythonStatus: () => python.detect(settings.get('pythonPath')),
  aiStatus: () => ai.snapshot(),
  aiDetect: () => ai.detect(),
  aiTest: (id) => ai.test(id),
  aiLogin: (id) => ai.openLogin(id),
  async installPython() { const d = python.detect(settings.get('pythonPath')); return python.installDeps(d.python, l => emit('pylog', l)); },
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf', '.json': 'application/json' };

function sendFile(res, file) {
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = decodeURIComponent(u.pathname);
  if (p === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': hi\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
  }
  if (p.startsWith('/api/') && req.method === 'POST') {
    let body = ''; req.on('data', d => body += d);
    req.on('end', async () => {
      const fn = API[p.slice(5)];
      try {
        if (!fn) throw new Error('unknown api ' + p);
        const data = await fn(...JSON.parse(body || '[]'));
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, data }));
      } catch (e) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: e.message })); }
    });
    return;
  }
  if (p === '/upload' && req.method === 'POST') {
    const dir = path.join(os.tmpdir(), 'litreader-upload'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, Date.now() + '_' + path.basename(u.searchParams.get('name') || 'paper.pdf'));
    const ws = fs.createWriteStream(file); req.pipe(ws);
    ws.on('finish', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ path: file })); });
    return;
  }
  if (p.startsWith('/lit/')) return sendFile(res, path.join(library.dir, path.normalize(p.slice(5)).replace(/^(\.\.[/\\])+/, '')));
  if (p.startsWith('/export/')) { const q = library.get(p.slice(8)); return sendFile(res, path.join(library.paperDir(q), q.html)); }
  sendFile(res, path.join(UI, p === '/' ? 'index.html' : path.normalize(p).replace(/^(\.\.[/\\])+/, '')));
}).listen(PORT, () => console.log(`LitReader 预览：http://localhost:${PORT}   文献库：${library.dir}`));
