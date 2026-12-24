// Electron 主进程：窗口、本地文件协议、IPC。业务逻辑都在 lib/ 里。
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, nativeTheme, clipboard, nativeImage, powerMonitor } = require('electron');
// 改名“路文 Luwen”后仍沿用原来的 LitReader 数据目录：老用户的设置、文献库位置、AI 设置都不丢
app.setPath('userData', require('path').join(app.getPath('appData'), 'LitReader'));
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const { Settings } = require('./lib/settings');
const { Library } = require('./lib/library');
const { Pipeline } = require('./lib/pipeline');
const python = require('./lib/python');
const refs = require('./lib/refs');
const { AiHub } = require('./lib/ai');

// lit://lib/<论文文件夹>/<文件>  → 文献库里的文件（封面图、PDF 等）
protocol.registerSchemesAsPrivileged([
  { scheme: 'lit', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let win, settings, library, pipeline, ai;

function emit(event, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(event, payload);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 620,
    title: '路文 Luwen',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#fbfaf7',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      plugins: true,             // 内置 PDF 查看器（阅读页“PDF 原文”）
    },
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // 外链用系统浏览器打开
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function snapshot() {
  return { library: library.snapshot(), libraryDir: library.dir, settings: settings.all(), platform: process.platform, ai: ai.snapshot() };
}

function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; } catch (err) { return { ok: false, error: err.message || String(err) }; }
  });
}

function registerIpc() {
  handle('state', () => snapshot());

  // ---- 导入 / 文献
  handle('pickPdfs', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    return r.canceled ? [] : r.filePaths;
  });
  handle('importPdfs', async (paths, opts) => {
    const results = [];
    for (const p of paths) {
      try { results.push(await pipeline.importPdf(p, opts || {})); } catch (e) { results.push({ error: e.message, file: p }); }
      emit('changed', snapshot());
    }
    return results;
  });
  handle('updatePaper', (id, patch) => { const p = library.update(id, patch); emit('changed', snapshot()); return p; });
  handle('removePaper', (id, deleteFiles) => { library.remove(id, deleteFiles); emit('changed', snapshot()); return true; });
  handle('generate', async (id, opts) => {
    const job = pipeline.generate(id, opts || {});
    emit('changed', snapshot());
    try { return await job; } finally { emit('changed', snapshot()); }
  });
  handle('reparseFront', async (id) => pipeline.reparseFront(id));
  handle('classifyPaper', async (id) => pipeline.classifyPaper(id));
  // AI 思维导图（阅读页题目和摘要之间）：段落由阅读页从当前页面里取出来传过来，结果存 mindmap.json
  handle('readPaperMap', (id) => { try { return JSON.parse(fs.readFileSync(path.join(library.paperDir(id), 'mindmap.json'), 'utf8')); } catch (_) { return null; } });
  handle('buildPaperMap', async (id, paras, opts) => {
    const m = await require('./lib/paper-map').buildPaperMap(ai, library.get(id), paras || [], opts || {});
    fs.writeFileSync(path.join(library.paperDir(id), 'mindmap.json'), JSON.stringify(m, null, 1));
    return m;
  });
  handle('readHtml', (id, which) => {
    const p = library.get(id);
    if (which === 'front') return fs.readFileSync(path.join(library.paperDir(p), 'front.html'), 'utf8');
    if (which === 'annotated' && p && p.annotated) return fs.readFileSync(path.join(library.paperDir(p), p.annotated), 'utf8');
    if (!p || !p.html) throw new Error('还没有生成中英版');
    library.update(id, { lastRead: Date.now() });
    return fs.readFileSync(path.join(library.paperDir(p), p.html), 'utf8');
  });
  handle('readExtract', (id) => require('./lib/proofread').loadExtract(library.paperDir(id)));
  handle('openPdf', (id) => shell.openPath(path.join(library.paperDir(id), 'paper.pdf')));
  handle('openHtmlInBrowser', (id, which) => { const p = library.get(id); return shell.openPath(path.join(library.paperDir(p), which === 'annotated' ? p.annotated : p.html)); });
  handle('reveal', (id) => shell.showItemInFolder(path.join(library.paperDir(id), 'paper.pdf')));
  handle('exportHtml', async (id) => {
    const p = library.get(id);
    const r = await dialog.showSaveDialog(win, { defaultPath: p.html });
    if (r.canceled) return null;
    fs.copyFileSync(path.join(library.paperDir(p), p.html), r.filePath);
    return r.filePath;
  });
  handle('lookupMetrics', async (id) => { const m = await pipeline.lookupMetrics(id); emit('changed', snapshot()); return m; });
  handle('setJournalMetrics', (journal, m) => {
    library.setJournal(journal, m);
    for (const q of library.list()) if (library.journalKey(q.journal) === library.journalKey(journal)) library.update(q.id, { metrics: { ...m } });
    emit('changed', snapshot());
    return true;
  });

  // ---- 项目、标签
  handle('addProject', (name, areaId) => { const r = library.addProject(name, areaId); emit('changed', snapshot()); return r; });
  handle('setProjectArea', (id, areaId) => { library.setProjectArea(id, areaId); emit('changed', snapshot()); return true; });
  handle('addArea', (name) => { const r = library.addArea(name); emit('changed', snapshot()); return r; });
  handle('renameArea', (id, name) => { library.renameArea(id, name); emit('changed', snapshot()); return true; });
  handle('removeArea', (id) => { library.removeArea(id); emit('changed', snapshot()); return true; });
  handle('renameProject', (id, name) => { library.renameProject(id, name); emit('changed', snapshot()); return true; });
  handle('removeProject', (id) => { library.removeProject(id); emit('changed', snapshot()); return true; });
  handle('setTagColor', (name, color) => { library.setTagColor(name, color); emit('changed', snapshot()); return true; });
  handle('removeTag', (name) => { library.removeTag(name); emit('changed', snapshot()); return true; });
  handle('annotate', async (id, opts) => {
    const job = pipeline.annotatePaper(id, opts || {});
    try { return await job; } finally { emit('changed', snapshot()); }
  });
  // 旧版中英页里的公式只有 Unicode 文字：按需让 AI 转成 LaTeX，结果缓存
  handle('formulaLatex', async (id, text) => {
    const key = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 2000);
    const cached = library.readFormulas(id)[key];
    if (cached) return cached;
    const r = await ai.complete({
      label: '公式转 LaTeX',
      system: '把论文里用 Unicode 文字排出来的数学公式还原成标准 LaTeX。只输出 LaTeX 本身，不要 $ 符号、不要解释、不要代码块；去掉末尾的公式编号如 (1)；多行公式用 aligned 环境。',
      prompt: key, timeoutMs: 120000,
    });
    const tex = String(r.text || '').replace(/^```(?:latex|tex)?\s*|```$/g, '').replace(/^\$+|\$+$/g, '').replace(/^\\\[|\\\]$/g, '').trim();
    if (!tex) throw new Error('AI 没有返回 LaTeX');
    library.saveFormula(id, key, tex);
    return tex;
  });
  handle('copyImage', (dataUrl) => {
    const img = nativeImage.createFromDataURL(String(dataUrl || ''));
    if (img.isEmpty()) throw new Error('图片是空的');
    clipboard.writeImage(img);
    return true;
  });
  handle('copyText', (text) => { clipboard.writeText(String(text || '')); return true; });
  handle('saveText', async (name, text) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: name });
    if (r.canceled) return null;
    fs.writeFileSync(r.filePath, String(text || ''));
    return r.filePath;
  });
  handle('logReading', (id, r) => { library.addReading(id, r || {}); return true; });
  handle('idleSeconds', () => powerMonitor.getSystemIdleTime());
  handle('readRefs', () => refs.readAll(library));
  handle('fetchRefs', () => refs.fetchMissing(library, (i, n) => emit('refs', { done: i, total: n })));
  handle('readMarks', (id) => library.readMarks(id));
  handle('saveMarks', (id, m) => library.saveMarks(id, m));
  handle('setPaperTags', (id, tags) => { library.setPaperTags(id, tags); emit('changed', snapshot()); return true; });

  // ---- 设置
  handle('updateSettings', (patch) => {
    const s = settings.update(patch);
    if (patch.libraryDir && patch.libraryDir !== library.dir) library.setDir(patch.libraryDir);
    if (patch.theme) nativeTheme.themeSource = patch.theme === 'auto' ? 'system' : patch.theme;
    emit('changed', snapshot());
    return s;
  });
  handle('chooseLibraryDir', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('pythonStatus', () => python.detect(settings.get('pythonPath')));
  handle('installPython', async () => {
    const d = python.detect(settings.get('pythonPath'));
    if (!d.python) throw new Error(d.message);
    return python.installDeps(d.python, (line) => emit('pylog', line));
  });
  handle('openExternal', (url) => shell.openExternal(url));

  // ---- 本机 AI 工具
  handle('aiStatus', () => ai.snapshot());
  handle('aiDetect', () => ai.detect());
  handle('aiTest', (id) => ai.test(id));
  handle('aiLogin', (id) => ai.openLogin(id));
}

app.whenReady().then(() => {
  settings = new Settings(path.join(app.getPath('userData'), 'settings.json'));
  nativeTheme.themeSource = settings.get('theme') === 'auto' ? 'system' : settings.get('theme');
  library = new Library(settings.get('libraryDir'));
  ai = new AiHub({ settings, emit, workDir: path.join(app.getPath('userData'), 'ai-sandbox') });
  pipeline = new Pipeline({ library, settings, emit, ai, changed: () => emit('changed', snapshot()) });

  protocol.handle('lit', (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const full = path.normalize(path.join(library.dir, rel));
    if (!full.startsWith(path.normalize(library.dir))) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(full).toString());
  });

  registerIpc();
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }, { role: 'fileMenu' }] : [{ label: '文件', submenu: [{ role: 'quit', label: '退出' }] }]),
    { role: 'editMenu' },
    { label: '视图', submenu: [
      // 原生菜单快捷键：不受中文输入法影响，网页里的按钮点不到时也能用
      { label: '显示/隐藏侧边栏', accelerator: 'CmdOrCtrl+\\', click: () => emit('toggle-sidebar') },
      { type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    ...(mac ? [{ role: 'windowMenu' }] : []),
  ]));
  createWindow();
  // 启动时在后台探测本机 AI 工具，并确认排在最前的那个真能用（没登录的跳过），结果通过 'ai' 事件推给界面
  ai.detect().then(() => ai.verifyActive()).catch(() => {});
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => { if (ai) ai.cancelAll(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
