// 导入第 1 步“题录”：只交给强模型、按固定指令、程序校验、不过就让它改一次、再不过退回规则识别。
//   node --test test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

process.env.PATH = path.join(__dirname, 'fake-bin') + path.delimiter + process.env.PATH;
process.env.SHELL = '/bin/false';

const { Settings } = require('../app/lib/settings');
const { Library } = require('../app/lib/library');
const { Pipeline } = require('../app/lib/pipeline');
const { AiHub } = require('../app/lib/ai');
const python = require('../app/lib/python');
const { checkBiblio, parseFrontAi } = require('../app/lib/frontpage');

function findPython() {
  const d = python.detect(process.env.LITREADER_PYTHON, { allowBundled: false });
  if (d.ready) return d.python;
  const mineru = path.join(os.homedir(), '.litreader', 'mineru-env', 'bin', 'python');
  if (fs.existsSync(mineru) && python.detect(mineru).ready) return mineru;
  throw new Error('测试需要装了 PyMuPDF 的 Python：pip install pymupdf，或设置 LITREADER_PYTHON=/path/to/python');
}

async function importToy(mode, extra = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-bib-'));
  const py = findPython();
  const pdf = path.join(tmp, 'toy.pdf');
  execFileSync(py, [path.join(__dirname, 'make-sample-pdf.py'), pdf], { stdio: 'ignore' });
  const settings = new Settings(path.join(tmp, 'settings.json'));
  settings.update({ libraryDir: path.join(tmp, 'lib'), engine: 'ai', translateAbstractOnImport: false, aiProvider: 'claude-code', pythonPath: py, ...extra });
  const library = new Library(settings.get('libraryDir'));
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(tmp, 'sb') });
  await ai.detect();
  const log = path.join(tmp, 'calls.log');
  process.env.FAKE_LOG = log;
  process.env.FAKE_BIBLIO = mode;
  const pipeline = new Pipeline({ library, settings, emit: () => {}, ai });
  try {
    const { paper } = await pipeline.importPdf(pdf);
    const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
    return { p: library.get(paper.id), calls, tmp };
  } finally { delete process.env.FAKE_BIBLIO; delete process.env.FAKE_LOG; }
}

test('校验：题名/作者要在首页文字里，DOI、年份格式要对', () => {
  const text = 'A Toy Study of Transient Stability Assessment with Deep Learning\nAlice Example, Bob Sample\n' + 'Abstract—'.padEnd(300, 'x') + ' doi:10.1109/TPWRS.2024.123';
  assert.deepEqual(checkBiblio({ lang: 'en', title: 'A Toy Study of Transient Stability Assessment with Deep Learning', authors: ['Alice Example', 'Bob Sample'], doi: '10.1109/TPWRS.2024.123', year: '2024' }, text), []);
  const bad = checkBiblio({ lang: 'en', title: 'Quantum Grid Hallucination', authors: ['Nobody Here'], doi: 'abc', year: '1700' }, text);
  assert.equal(bad.length, 4, bad.join('\n'));
  assert.deepEqual(parseFrontAi('claude-code:opus, codex，gemini'), [{ id: 'claude-code', model: 'opus' }, { id: 'codex', model: undefined }, { id: 'gemini', model: undefined }]);
});

test('题录交给强模型（Claude Code 用 Opus），按固定指令；正文另起一步', async () => {
  const { p, calls, tmp } = await importToy('');
  assert.equal(p.frontState, 'done');
  assert.equal(p.title, 'A Toy Study of Transient Stability Assessment with Deep Learning');
  assert.match(p.frontBy, /题录 AI：Claude Code（opus）/);
  const bib = calls.find(c => /题录整理员/.test(c.sys));
  assert.ok(bib, '应按 prompts/题录.md 的固定指令调用');
  assert.equal(bib.model, 'opus', '题录应指定 Opus');
  assert.ok(calls.some(c => /首页正文/.test(c.sys) && c.model === ''), '正文整理用普通设置，不强制 Opus');
  assert.match(p.titleZh, /假 AI/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('题名对不上首页 → 把问题告诉模型重做一次，改对了就用', async () => {
  const { p, calls, tmp } = await importToy('bad-once');
  assert.equal(p.frontState, 'done');
  assert.equal(p.title, 'A Toy Study of Transient Stability Assessment with Deep Learning');
  assert.equal(calls.filter(c => /题录整理员/.test(c.sys)).length, 2);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('一直不对 → 不用 AI 的题录，退回规则识别，标成待重新解析', async () => {
  const { p, tmp } = await importToy('bad');
  assert.equal(p.frontState, 'failed');
  assert.ok(!/Hallucinated/.test(p.title), '错的题名不能进库');
  assert.match(p.frontError, /题录没抽成/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('设置里没有可用的强模型 → 题录不交给 AI，走规则识别', async () => {
  const { p, calls, tmp } = await importToy('', { frontAi: 'gemini' });
  assert.equal(p.frontState, 'rules');
  assert.ok(!calls.some(c => /题录整理员/.test(c.sys)));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('用户改过的题录指令优先', async () => {
  const tmp0 = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-own-'));
  const own = path.join(tmp0, 'prompts', '题录.md');
  fs.mkdirSync(path.dirname(own), { recursive: true });
  fs.writeFileSync(own, fs.readFileSync(path.join(__dirname, '..', 'app', 'lib', 'prompts', '题录.md'), 'utf8').replace('严谨的学术文献题录整理员', '我自己改的题录整理员'));
  const biblioPromptFor = require('../app/lib/frontpage').__biblioPrompt;
  assert.match(biblioPromptFor(tmp0), /我自己改的/);
  assert.match(biblioPromptFor(path.join(tmp0, 'none')), /严谨的学术文献题录整理员/);
  fs.rmSync(tmp0, { recursive: true, force: true });
});
