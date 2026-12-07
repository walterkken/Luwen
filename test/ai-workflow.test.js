// 端到端测试：假 PDF → 导入 → AI 流程（假 Claude Code）→ 中英版 HTML。
//   node --test test/
// 需要 Python 3 + PyMuPDF（pip install pymupdf）。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const FAKE_BIN = path.join(__dirname, 'fake-bin');
process.env.PATH = FAKE_BIN + path.delimiter + process.env.PATH;   // 让探测先找到假的 claude
process.env.SHELL = '/bin/false';                                    // 不读真实登录 shell 的 PATH

const { Settings } = require('../app/lib/settings');
const { Library } = require('../app/lib/library');
const { Pipeline } = require('../app/lib/pipeline');
const { AiHub } = require('../app/lib/ai');
const python = require('../app/lib/python');

// 用哪个 Python：LITREADER_PYTHON → 软件自己的 pyenv / 常见位置 → ~/.litreader/mineru-env
function findPython() {
  const d = python.detect(process.env.LITREADER_PYTHON, { allowBundled: false });   // 测试要跑 .py 脚本，不用打包好的解析程序
  if (d.ready) return d.python;
  const mineru = path.join(os.homedir(), '.litreader', 'mineru-env', 'bin', 'python');
  if (fs.existsSync(mineru) && python.detect(mineru).ready) return mineru;
  throw new Error('测试需要装了 PyMuPDF 的 Python：pip install pymupdf，或设置 LITREADER_PYTHON=/path/to/python');
}

test('AI 流程：术语表 → 翻译 → 校对 → 页面', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-test-'));
  const pdf = path.join(tmp, 'toy.pdf');
  const py = findPython();
  execFileSync(py, [path.join(__dirname, 'make-sample-pdf.py'), pdf], { stdio: 'ignore' });
  const settings = new Settings(path.join(tmp, 'settings.json'));
  settings.update({ libraryDir: path.join(tmp, 'lib'), engine: 'ai', translateAbstractOnImport: false, aiProvider: 'claude-code', pythonPath: py });
  const library = new Library(settings.get('libraryDir'));
  const events = [];
  const emit = (e, p) => events.push([e, p]);
  const ai = new AiHub({ settings, emit, workDir: path.join(tmp, 'sandbox') });
  const st = await ai.detect();
  const cc = st.tools.find(t => t.id === 'claude-code');
  assert.ok(cc.installed, '应探测到假 claude');
  assert.match(cc.version, /fake/);

  const t = await ai.test('claude-code');
  assert.ok(t.ok, t.message);

  const pipeline = new Pipeline({ library, settings, emit, ai });
  const { paper } = await pipeline.importPdf(pdf);
  // 导入只扫首页：有题录、中文标题、首页 HTML，但还没有全文
  const front = library.get(paper.id);
  assert.equal(front.status, 'new');
  assert.match(front.titleZh, /暂态稳定评估玩具研究/, '卡片中文题名来自强模型');
  assert.equal(front.journal, 'Journal of Examples');
  assert.ok(front.cover, '应有卡片封面');
  assert.deepEqual(front.tags, ['深度学习']);
  assert.ok(!fs.existsSync(path.join(library.paperDir(front), 'translation.json')), '导入时不应翻译全文');
  const fh = fs.readFileSync(path.join(library.paperDir(front), 'front.html'), 'utf8');
  assert.match(fh, /本文研究暂态稳定评估/);
  assert.match(fh, /一、引言/, '首页正文应有中文意译');
  assert.match(fh, /<math/, '段内公式应转成 MathML');
  assert.equal(front.frontState, 'done');
  assert.match(front.frontBy, /看了首页截图/, 'Claude Code 应收到首页截图');
  assert.equal(front.metrics && front.metrics.jcr, 'Q1', '应查到期刊信息');
  assert.ok(front.metrics.web && front.metrics.sources.length, '没有 easyScholar Key 时联网查期刊信息，并带来源');
  assert.equal(front.metrics.cas, '中科院工程技术2区');
  const { aiJournalInfo } = require('../app/lib/frontpage');
  assert.equal(await aiJournalInfo(ai, 'No Source Journal'), null, '没有来源网页的结果不采用');
  const done = await pipeline.generate(paper.id, { engine: 'ai' });
  assert.equal(done.status, 'ready');
  assert.deepEqual(done.aiInfo.providers, ['Claude Code']);
  assert.ok(done.aiInfo.terms >= 2);
  assert.ok(done.aiInfo.review.flagged >= 1, '数字被改错的段应被校对挑出');
  const dir = library.paperDir(done);
  const html = fs.readFileSync(path.join(dir, done.html), 'utf8');
  assert.match(html, /译文：/);
  assert.match(html, /已校对/);
  assert.ok(fs.existsSync(path.join(dir, 'glossary.json')));
  const msgs = events.filter(e => e[0] === 'job').map(e => e[1].message);
  assert.ok(msgs.some(m => /术语表/.test(m)) && msgs.some(m => /校对/.test(m)));

  // AI 批注：逐段五色高亮 + 批注 + 总览 → 双栏批注页
  const an = await pipeline.annotatePaper(paper.id);
  assert.match(an.annotated, /_AI批注\.html$/);
  assert.match(an.annotatedBy, /Claude Code/);
  const ah = fs.readFileSync(path.join(dir, an.annotated), 'utf8');
  assert.match(ah, /<mark class="hl hl-evidence"/);
  assert.match(ah, /假 AI：支撑核心论点/);
  assert.match(ah, /假 AI：深度学习能快速评估暂态稳定/);
  assert.match(ah, /class="zh"/);
  assert.ok(fs.existsSync(path.join(dir, 'annotation.json')));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('放进文献夹自动归类：AI 判断 / 关键词兜底 / 归不了放“其他”', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-cls-'));
  const py = findPython();
  const pdf = path.join(tmp, 'toy.pdf');
  execFileSync(py, [path.join(__dirname, 'make-sample-pdf.py'), pdf], { stdio: 'ignore' });
  const settings = new Settings(path.join(tmp, 'settings.json'));
  settings.update({ libraryDir: path.join(tmp, 'lib'), translateAbstractOnImport: false, pythonPath: py });
  const library = new Library(settings.get('libraryDir'));
  const a = library.addProject('轨迹预测'), b = library.addProject('暂态稳定评估');
  library.add({ id: 'x1', folder: 'x1', title: 'Transient stability assessment with graph networks', projects: [b.id], tags: [] });
  library.add({ id: 'x2', folder: 'x2', title: 'Rotor angle trajectory forecasting', projects: [a.id], tags: [] });
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(tmp, 'sb') });
  await ai.detect();
  const pipeline = new Pipeline({ library, settings, emit: () => {}, ai });
  const r = await pipeline.importPdf(pdf, { autoClassify: true });
  assert.deepEqual(library.get(r.paper.id).projects, [b.id]);
  assert.equal(library.get(r.paper.id).classified.method, 'ai');
  // 关键词兜底
  const { byKeywords, profiles } = require('../app/lib/classify');
  const k = byKeywords({ title: 'Deep learning transient stability assessment of power grids', abstract: '' }, profiles(library, 'none'));
  assert.equal(k.projectId, b.id);
  const n = byKeywords({ title: 'A recipe for sourdough bread', abstract: '' }, profiles(library, 'none'));
  assert.equal(n.projectId, null);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('中文文献：首页识别中文题录，不翻译，直接生成阅读版；引用用中文全名', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-zh-'));
  const py = findPython();
  const pdf = path.join(tmp, 'zh.pdf');
  execFileSync(py, [path.join(__dirname, 'make-sample-pdf.py'), pdf, 'zh'], { stdio: 'ignore' });
  const settings = new Settings(path.join(tmp, 'settings.json'));
  settings.update({ libraryDir: path.join(tmp, 'lib'), engine: 'ai', translateAbstractOnImport: true, aiProvider: 'claude-code', pythonPath: py });
  const library = new Library(settings.get('libraryDir'));
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(tmp, 'sb') });
  await ai.detect();
  const pipeline = new Pipeline({ library, settings, emit: () => {}, ai });
  const { paper } = await pipeline.importPdf(pdf);
  const p = library.get(paper.id);
  assert.equal(p.lang, 'zh');
  assert.equal(p.title, '基于深度学习的电力系统暂态稳定玩具评估');
  assert.deepEqual(p.authors, ['张三', '李四']);
  assert.equal(p.journal, '电网技术');
  assert.match(p.titleEn, /Toy Deep-Learning/);
  assert.match(p.abstractZh, /^本文研究电力系统/);
  assert.deepEqual(p.keywords, ['暂态稳定', '深度学习', '功角预测']);
  const zf = fs.readFileSync(path.join(library.paperDir(p), 'front.html'), 'utf8');
  assert.ok(!/ABSTRACT/.test(zf), '中文论文首页不要英文对照');
  assert.ok(!/class="t"/.test(zf), '中文论文首页不应有译文块');
  assert.match(zf, /暂态稳定评估是电力系统安全分析的核心问题/);
  assert.match(zf, /基金项目：示例基金/);
  assert.equal(p.metrics && p.metrics.pku, '北大核心');
  const done = await pipeline.generate(paper.id, { engine: 'ai' });
  assert.equal(done.status, 'ready');
  const html = fs.readFileSync(path.join(library.paperDir(done), done.html), 'utf8');
  assert.ok(!/译文：/.test(html), '中文论文不应送去翻译');
  assert.match(html, /电力系统不确定性日益增加/);
  const { words } = require('../app/lib/classify');
  if (words) assert.ok(words('暂态稳定评估').includes('暂态'));
  fs.rmSync(tmp, { recursive: true, force: true });
});
