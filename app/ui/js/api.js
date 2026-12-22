// 界面访问后端的唯一入口。
// 在 Electron 里用 preload 暴露的 window.lit；
// 用 `npm run preview` 在浏览器里调试时，走 scripts/preview-server.js 的 HTTP 接口（功能相同）。

function httpApi() {
  const call = (name) => async (...args) => {
    const r = await fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error);
    return j.data;
  };
  const api = new Proxy({}, { get: (_t, k) => call(k) });
  const listeners = {};
  const es = new EventSource('/events');
  es.onmessage = (m) => {
    const { event, payload } = JSON.parse(m.data);
    (listeners[event] || []).forEach(cb => cb(payload));
  };
  return {
    ...['state', 'importPdfs', 'updatePaper', 'removePaper', 'generate', 'readHtml', 'readExtract', 'reparseFront', 'openPdf',
      'openHtmlInBrowser', 'reveal', 'lookupMetrics', 'setJournalMetrics', 'addProject', 'renameProject',
      'removeProject', 'setTagColor', 'removeTag', 'setPaperTags', 'updateSettings', 'pythonStatus',
      'installPython', 'openExternal', 'aiStatus', 'aiDetect', 'aiTest', 'aiLogin', 'setProjectArea', 'addArea', 'renameArea', 'removeArea', 'readMarks', 'saveMarks', 'copyText', 'saveText', 'annotate', 'copyImage', 'formulaLatex', 'classifyPaper', 'readPaperMap', 'buildPaperMap', 'readRefs', 'fetchRefs', 'logReading', 'idleSeconds'].reduce((o, n) => (o[n] = api[n], o), {}),
    on(event, cb) { (listeners[event] = listeners[event] || []).push(cb); return () => {}; },
    // 浏览器里拿不到本地路径：先上传到预览服务器，再按服务器上的路径导入
    async uploadFiles(files) {
      const paths = [];
      for (const f of files) {
        const r = await fetch('/upload?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
        paths.push((await r.json()).path);
      }
      return paths;
    },
    pathForFile: null,
    async pickPdfs() {
      return new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.pdf'; inp.multiple = true;
        inp.onchange = async () => resolve(await this.uploadFiles([...inp.files]));
        inp.click();
      });
    },
    async exportHtml(id) { window.open('/export/' + id); return null; },
    async chooseLibraryDir() { return prompt('文献库文件夹路径'); },
    fileUrl: (folder, file) => '/lit/' + encodeURIComponent(folder) + '/' + file.split('/').map(encodeURIComponent).join('/'),
    preview: true,
  };
}

export const api = window.lit || httpApi();
