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
  assert.match(p.abstractZh, /强模型译/, '卡片摘要用强模型的学术中文');
  assert.ok(calls.some(c => /资深学术编辑/.test(c.sys) && c.model === 'opus'), '主图和摘要翻译用强模型');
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

test('期刊信息：每项都要有网页来源，没来源的字段丢掉，记下来源编号', () => {
  const { checkJournal } = require('../app/lib/frontpage');
  const m = checkJournal({ if: '7.2', ifYear: '2024', jcr: 'Q1', cas: '工程技术1区', top: 'Top', ei: 'EI', scie: 'SCIE',
    sources: [{ url: 'https://jcr.example/x', title: 'JCR', fields: ['if', 'jcr'] }, { url: 'https://cas.example/x', title: '分区表', fields: ['cas', 'top'] }] }, 'Claude Code');
  assert.equal(m.if, '7.2');
  assert.equal(m.ifYear, '2024', 'if 的网页也能证明 ifYear');
  assert.equal(m.scie, 'SCIE', '有 JCR 分区即 SCIE');
  assert.equal(m.cas, '中科院工程技术1区');
  assert.equal(m.top, 'Top');
  assert.ok(!m.ei, '没有网页支撑的 EI 不能显示');
  assert.deepEqual(m.by.cas, [2]);
  assert.equal(checkJournal({ if: '9.9', sources: [] }, 'x'), null, '没有来源整份不用');
  assert.equal(checkJournal({ if: '9.9', sources: [{ url: 'https://a.example', fields: ['ei'] }] }, 'x'), null, '字段都没来源也不用');
});

test('导入时联网查期刊信息用强模型，带来源；分类按题名摘要归到已有课题', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-cls2-'));
  const py = findPython();
  const pdf = path.join(tmp, 'toy.pdf');
  execFileSync(py, [path.join(__dirname, 'make-sample-pdf.py'), pdf], { stdio: 'ignore' });
  const settings = new Settings(path.join(tmp, 'settings.json'));
  settings.update({ libraryDir: path.join(tmp, 'lib'), translateAbstractOnImport: false, pythonPath: py });
  const library = new Library(settings.get('libraryDir'));
  const ar = library.addArea('电力系统');
  library.addProject('轨迹预测', ar.id); const b = library.addProject('暂态稳定评估', ar.id);
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(tmp, 'sb') });
  await ai.detect();
  const log = path.join(tmp, 'calls.log');
  process.env.FAKE_LOG = log;
  try {
    const r = await new Pipeline({ library, settings, emit: () => {}, ai }).importPdf(pdf);
    const p = library.get(r.paper.id);
    assert.deepEqual(p.projects, [b.id]);
    assert.equal(p.classified.method, 'ai');
    assert.match(p.classified.reason, /题名和摘要/);
    assert.equal(p.metrics.jcr, 'Q1');
    assert.ok(p.metrics.sources.length && p.metrics.by.jcr);
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    for (const re of [/文献库管理员/, /期刊信息查询/]) {
      const c = calls.find(x => re.test(x.sys));
      assert.ok(c, '应调用 ' + re);
      assert.equal(c.model, 'opus', re + ' 应用强模型');
    }
  } finally { delete process.env.FAKE_LOG; }
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function importNew(classifyNew, seed) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-cls3-'));
  const py = findPython();
  const pdf = path.join(tmp, 'toy.pdf');
  execFileSync(py, [path.join(__dirname, 'make-sample-pdf.py'), pdf], { stdio: 'ignore' });
  const settings = new Settings(path.join(tmp, 'settings.json'));
  settings.update({ libraryDir: path.join(tmp, 'lib'), translateAbstractOnImport: false, pythonPath: py, classifyNew });
  const library = new Library(settings.get('libraryDir'));
  if (seed) { const ar = library.addArea('电力系统'); library.addProject('低频振荡', ar.id); }
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(tmp, 'sb') });
  await ai.detect();
  process.env.FAKE_CLASSIFY = 'new';
  try {
    const r = await new Pipeline({ library, settings, emit: () => {}, ai }).importPdf(pdf);
    return { library, p: library.get(r.paper.id), tmp };
  } finally { delete process.env.FAKE_CLASSIFY; }
}

test('已有课题都不合适 → 按 AI 建议新建领域和课题', async () => {
  const { library, p, tmp } = await importNew(true, true);
  const pr = library.snapshot().projects.find(x => x.id === p.projects[0]);
  assert.equal(pr.name, '暂态稳定深度学习评估');
  assert.equal(library.snapshot().areas.find(a => a.id === pr.areaId).name, '人工智能应用');
  assert.deepEqual(p.classified.created, { area: '人工智能应用', project: '暂态稳定深度学习评估' });
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('关掉自动新建 → 放进“其他”，记下 AI 的建议；空文献库也能由 AI 建第一个分类', async () => {
  const off = await importNew(false, true);
  assert.deepEqual(off.p.projects, []);
  assert.deepEqual(off.p.classified.suggest, { area: '人工智能应用', project: '暂态稳定深度学习评估' });
  fs.rmSync(off.tmp, { recursive: true, force: true });
  const empty = await importNew(true, false);
  assert.equal(empty.p.projects.length, 1, '空库时 AI 建议的分类应被建出来');
  fs.rmSync(empty.tmp, { recursive: true, force: true });
});

test('卡片：强模型挑主图（看图），英文摘要译成学术中文；中文论文不译', async () => {
  const { aiCard } = require('../app/lib/frontpage');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-card-'));
  fs.mkdirSync(path.join(tmp, 'figures'));
  ['fig1.jpg', 'fig2.jpg', 'fig3.jpg'].forEach(f => fs.writeFileSync(path.join(tmp, 'figures', f), 'x'));
  const seen = [];
  const ai = { completeJson: async (o) => { seen.push(o); return { providerName: 'Claude Code', data: /中文论文/.test(o.prompt) ? { coverFig: 'Fig. 2', method: '深度学习' } : { coverFig: '图2', coverWhy: '框架图', titleZh: '题名', abstractZh: '本文提出……', keywordsZh: ['暂态'], method: '深度学习' } }; } };
  const figures = [{ n: '1', caption: 'IEEE 39-bus system', file: 'figures/fig1.jpg' }, { n: '2', caption: 'Framework of the proposed method', file: 'figures/fig2.jpg' }, { n: '3', caption: 'Accuracy curves', file: 'figures/fig3.jpg' }];
  const order = [{ id: 'claude-code', model: 'opus' }];
  const en = await aiCard(ai, { lang: 'en', title: 'T', abstract: 'We propose…', keywords: [] }, { figures, order, figDir: tmp });
  assert.equal(en.coverFig, '2');
  assert.equal(en.abstractZh, '本文提出……');
  assert.equal(seen[0].model, 'opus');
  assert.equal(seen[0].images.length, 3, '应把图的截图给模型看');
  assert.match(seen[0].prompt, /学术中文/);
  const zh = await aiCard(ai, { lang: 'zh', title: '题', abstract: '本文…', keywords: [] }, { figures, order, figDir: tmp });
  assert.equal(zh.coverFig, '2');
  assert.equal(zh.abstractZh, '', '中文论文摘要直接用原文，不译');
  // 英文论文摘要没译出中文 → 当作失败，换下一个/兜底
  const bad = { completeJson: async () => ({ providerName: 'x', data: { coverFig: '2', abstractZh: '' } }) };
  assert.equal(await aiCard(bad, { lang: 'en', title: 'T', abstract: 'We…' }, { figures, order }), null);
  fs.rmSync(tmp, { recursive: true, force: true });
});
