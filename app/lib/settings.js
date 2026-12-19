// 设置：保存在 Electron userData/settings.json（不在文献库里，换库也保留 API Key）
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULTS = {
  libraryDir: '',              // 文献库位置；空 = 自动选择（见 defaultLibraryDir）
  engine: 'ai',                // 默认翻译引擎：ai（本机 AI 工具）| zhipu | google-free | google | deepl | claude | deepseek | qwen | local | custom | none
  importantEngine: 'ai',       // “重要论文”用的引擎（生成时可勾选）
  aiProvider: 'auto',          // AI 流程用哪个工具：auto = 按优先级自动选；或 claude-code / codex / gemini / qwen-code / ollama …
  aiOrder: null,               // 自动选择的优先顺序（null = 默认顺序，见 lib/ai/registry.js）
  aiGlossary: true,            // AI 流程：先做术语表
  aiReview: true,              // AI 流程：翻译后校对可疑段
  aiCliConcurrency: 2,         // 同时运行几个 CLI 进程
  aiOnboarded: false,
  aiSetupDone: false,          // 第一次打开的“接入你自己的 AI”向导是否完成
  aiClassify: true,            // 放进文献夹的 PDF 用 AI 自动归类（不可用时按关键词）          // 首次检测到 AI 工具时是否已询问过用户
  aiFrontPage: true,           // 导入时让 AI 读首页抽题录、译标题摘要（全文等点“AI 整理全文”再做）
  deeplKey: '',
  googleKey: '',
  anthropicKey: '',
  claudeModel: 'claude-opus-5-5',
  claudeEffort: 'medium',
  zhipuKey: '',
  zhipuModel: 'glm-4-flash',
  deepseekKey: '',
  deepseekModel: 'deepseek-flash',
  qwenKey: '',
  qwenModel: 'qwen-plus',
  qwenBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  localBase: 'http://127.0.0.1:11434/v1',
  localModel: 'qwen3:14b',
  customBase: '',
  customModel: '',
  customKey: '',
  parser: 'auto',              // PDF 解析：auto（装了 MinerU 就用它）| pymupdf（规则）| mineru（本地模型）
  parserChosen: false,         // 用户自己在设置里选过解析引擎（没选过的老用户从 pymupdf 升级成 auto）
  aiProofread: true,           // MinerU 解析后让 AI 校对断段、页眉页脚、断词，并对照截图核对公式和表格
  mineruPython: '',            // 空 = ~/.litreader/mineru-env/bin/python
  annotationEngine: 'claude',  // 批注接口预留（未启用）
  easyScholarKey: '',
  pythonPath: '',              // 空 = 自动查找
  courseInfo: '',
  translateAbstractOnImport: true,
  theme: 'auto',               // auto | light | dark
  readerFontScale: 1,
  readerLineHeight: 1.8,
  readerZhFont: 'serif',       // serif | sans
};

const DOCS_LIB = path.join(os.homedir(), 'Documents', 'LitReader文献库');
const hasLib = (d) => { try { return fs.existsSync(path.join(d, 'library.json')); } catch (_) { return false; } };

// 已有文献库的常见位置：~/Documents，以及 macOS 每个外接/第二块盘根目录下的 LitReader文献库
function existingLibraries() {
  const list = [DOCS_LIB];
  if (process.platform === 'darwin') {
    try { for (const v of fs.readdirSync('/Volumes')) list.push(path.join('/Volumes', v, 'LitReader文献库')); } catch (_) {}
  }
  return list.filter(hasLib);
}

function defaultLibraryDir() {
  if (process.env.LITREADER_LIBRARY) return process.env.LITREADER_LIBRARY;
  return existingLibraries()[0] || DOCS_LIB;
}

class Settings {
  constructor(file) {
    this.file = file;
    this.data = { ...DEFAULTS };
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (_) { /* 第一次运行 */ }
    // 老版本默认 pymupdf 且会写进 settings.json：用户没自己选过就升级成 auto
    if (this.data.parser === 'pymupdf' && !this.data.parserChosen) this.data.parser = 'auto';
    // 没设过文献库，或者设的是默认的 ~/Documents 但那里是空的、别处已有文献库（老版本默认放在外接盘上）→ 用已有的
    const cur = this.data.libraryDir;
    if (!cur || (path.resolve(cur) === path.resolve(DOCS_LIB) && !hasLib(cur) && !process.env.LITREADER_LIBRARY)) {
      const found = defaultLibraryDir();
      if (found !== cur) {
        this.data.libraryDir = found;
        try { this.update({}); } catch (_) {}   // 立刻写盘：以后改默认值也不会把文献库“换掉”
      }
    }
  }
  get(k) { return this.data[k]; }
  all() { return { ...this.data }; }
  update(patch) {
    Object.assign(this.data, patch || {});
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    return this.all();
  }
}

module.exports = { Settings, DEFAULTS };
