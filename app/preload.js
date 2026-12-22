// 把主进程能力以 window.lit 暴露给界面。界面代码只通过它访问文件和网络。
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = (name) => async (...args) => {
  const r = await ipcRenderer.invoke(name, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

const names = ['state', 'pickPdfs', 'importPdfs', 'updatePaper', 'removePaper', 'generate', 'readHtml', 'readExtract', 'reparseFront',
  'openPdf', 'openHtmlInBrowser', 'reveal', 'exportHtml', 'lookupMetrics', 'setJournalMetrics',
  'addProject', 'renameProject', 'removeProject', 'setTagColor', 'removeTag', 'setPaperTags',
  'updateSettings', 'chooseLibraryDir', 'pythonStatus', 'installPython', 'openExternal',
  'aiStatus', 'aiDetect', 'aiTest', 'aiLogin', 'setProjectArea', 'addArea', 'renameArea', 'removeArea', 'readMarks', 'saveMarks', 'copyText', 'saveText', 'annotate', 'copyImage', 'formulaLatex', 'classifyPaper', 'readPaperMap', 'buildPaperMap', 'readRefs', 'fetchRefs', 'logReading', 'idleSeconds'];

const api = {};
names.forEach(n => { api[n] = call(n); });
api.on = (event, cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(event, fn);
  return () => ipcRenderer.removeListener(event, fn);
};
api.pathForFile = (file) => webUtils.getPathForFile(file);
api.fileUrl = (folder, file) => 'lit://lib/' + encodeURIComponent(folder) + '/' + file.split('/').map(encodeURIComponent).join('/');

contextBridge.exposeInMainWorld('lit', api);
