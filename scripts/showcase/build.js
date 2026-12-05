#!/usr/bin/env node
// 造一个展示用文献库（全部是虚构论文），给 README / 介绍页截图用。
//   node scripts/showcase/build.js /tmp/luwen-showcase
// 主样例论文用 scripts/showcase/ai-cli.js 当“AI”，译文和批注是事先写好的（content.json），不联网、不花额度。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const out = path.resolve(process.argv[2] || '/tmp/luwen-showcase');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
process.env.PATH = path.join(__dirname, 'bin') + path.delimiter + process.env.PATH;
process.env.SHELL = '/bin/false';
const { Settings } = require(ROOT + '/app/lib/settings');
const { Library } = require(ROOT + '/app/lib/library');
const { Pipeline } = require(ROOT + '/app/lib/pipeline');
const { AiHub } = require(ROOT + '/app/lib/ai');
const python = require(ROOT + '/app/lib/python');

(async () => {
  const py = python.detect(process.env.LITREADER_PYTHON, { allowBundled: false }).python || 'python3';
  const settings = new Settings(path.join(out, 'settings.json'));
  settings.update({ libraryDir: path.join(out, 'lib'), engine: 'ai', importantEngine: 'ai', translateAbstractOnImport: false,
    aiOnboarded: true, aiSetupDone: true, aiProvider: 'claude-code', pythonPath: py });
  const lib = new Library(settings.get('libraryDir'));
  const A1 = lib.addArea('学习与阅读科学'), A2 = lib.addArea('机器学习'), A3 = lib.addArea('生命科学');
  const P = { read: lib.addProject('读论文的方法', A1.id), hci: lib.addProject('人机交互', A1.id), llm: lib.addProject('大模型', A2.id),
    graph: lib.addProject('图神经网络', A2.id), sleep: lib.addProject('睡眠与记忆', A3.id) };
  const tagc = { '实验研究': '#0A60C8', '综述': '#8E8E93', 'Transformer': '#AF52DE', 'GNN': '#30B0C7', '眼动': '#FF9F0A', '可解释性': '#34C759', '神经科学': '#FF2D55' };
  Object.entries(tagc).forEach(([n, c]) => lib.setTagColor(n, c));
  const fake = [
    ['Highlighting Habits of Expert Readers: A Fictional Diary Study', '专家读者的划线习惯：一项虚构的日记研究', 2025, 'read', ['实验研究'], 'bar'],
    ['Skimming Versus Deep Reading in Graduate School (Demo)', '研究生阶段的略读与精读（示例）', 2024, 'read', ['综述'], 'line'],
    ['Gaze-Aware Interfaces for Long Documents (Demo)', '面向长文档的视线感知界面（示例）', 2026, 'hci', ['眼动'], 'heat'],
    ['Margins Matter: Annotation Tools Revisited (Demo)', '页边很重要：再看批注工具（示例）', 2023, 'hci', ['实验研究'], 'scatter'],
    ['Tiny Transformers for Long Context (Demo)', '面向长上下文的小型 Transformer（示例）', 2026, 'llm', ['Transformer'], 'line'],
    ['When Do Language Models Hallucinate Citations? (Demo)', '大模型什么时候会编造引用？（示例）', 2025, 'llm', ['可解释性'], 'bar'],
    ['Message Passing on Citation Graphs (Demo)', '引文图上的消息传递（示例）', 2024, 'graph', ['GNN'], 'graph'],
    ['Explaining Graph Predictions with Subgraphs (Demo)', '用子图解释图模型的预测（示例）', 2025, 'graph', ['GNN', '可解释性'], 'graph'],
    ['Afternoon Naps and Word Learning (Demo)', '午睡与词汇学习（示例）', 2024, 'sleep', ['神经科学'], 'scatter'],
    ['Replay During Sleep: A Fictional Review', '睡眠中的记忆重放：一篇虚构综述', 2023, 'sleep', ['综述', '神经科学'], 'heat'],
  ];
  fake.forEach(([title, titleZh, year, pk, tags, kind], i) => {
    const id = lib.newId(), folder = `${year}_Demo_${i}`;
    const dir = path.join(lib.dir, folder);
    fs.mkdirSync(dir, { recursive: true });
    execFileSync(py, [path.join(__dirname, 'covers.py'), path.join(dir, 'cover.jpg'), kind, String(i + 1)]);
    lib.add({ id, folder, title, titleZh, authors: ['Ada Demo', 'Ben Sample', 'Cy Placeholder'], year, journal: 'Journal of Demonstration Science', journalShort: 'J. Demo Sci.',
      abstract: 'A fictional abstract used only for screenshots. It does not describe any real study.',
      abstractZh: '这是一段虚构的摘要，只用于界面展示，不对应任何真实研究。', keywords: [], cover: 'cover.jpg',
      tags, projects: [P[pk].id], status: i % 3 === 1 ? 'new' : 'ready', html: '', added: Date.now() - (i + 2) * 36e5, lastRead: 0, readPct: 0, lang: 'en' });
  });
  // 主样例：真正跑一遍 导入 → 翻译 → AI 批注
  const pdf = path.join(out, 'showcase.pdf');
  execFileSync(py, [path.join(__dirname, 'make-paper.py'), pdf], { stdio: 'ignore' });
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(out, 'sandbox') });
  await ai.detect();
  await ai.test('claude-code');
  const pipe = new Pipeline({ library: lib, settings, emit: () => {}, ai });
  const { paper } = await pipe.importPdf(pdf, { projectId: P.read.id });
  await pipe.generate(paper.id, { engine: 'ai' });
  await pipe.annotatePaper(paper.id);
  lib.update(paper.id, { tags: ['实验研究', '眼动'], journalShort: 'J. Demo Sci.', added: Date.now(), lastRead: Date.now() });
  // 其他 ready 条目借用主样例的页面（只为了能点开）
  const src = lib.get(paper.id);
  for (const p of lib.list()) if (p.status === 'ready' && p.id !== paper.id) {
    fs.copyFileSync(path.join(lib.paperDir(src), src.html), path.join(lib.paperDir(p), src.html));
    lib.update(p.id, { html: src.html, engine: 'ai' });
  }
  // 一篇中文论文（不用翻译）
  const zpdf = path.join(out, 'zh.pdf');
  execFileSync(py, [path.join(ROOT, 'test', 'make-sample-pdf.py'), zpdf, 'zh'], { stdio: 'ignore' });
  console.log(JSON.stringify({ lib: lib.dir, main: paper.id }));
})().catch(e => { console.error(e); process.exit(1); });
