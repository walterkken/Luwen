#!/usr/bin/env node
// 造一个演示用文献库（虚构的论文条目 + 一篇用假 AI 跑通的样例），用来截图、调界面，不含任何真实论文。
//   node scripts/demo-library.js /tmp/lit-demo
//   LIT_LIB=/tmp/lit-demo/lib LIT_SETTINGS=/tmp/lit-demo/settings.json PATH=test/fake-bin:$PATH npm run preview
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const out = path.resolve(process.argv[2] || '/tmp/lit-demo');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
process.env.PATH = path.join(__dirname, '..', 'test', 'fake-bin') + path.delimiter + process.env.PATH;
process.env.SHELL = '/bin/false';

const { Settings } = require('../app/lib/settings');
const { Library } = require('../app/lib/library');
const { Pipeline } = require('../app/lib/pipeline');
const { AiHub } = require('../app/lib/ai');

(async () => {
  const settings = new Settings(path.join(out, 'settings.json'));
  settings.update({ libraryDir: path.join(out, 'lib'), engine: 'ai', translateAbstractOnImport: false, aiOnboarded: true });
  const lib = new Library(settings.get('libraryDir'));
  const P = ['轨迹预测', '稳定评估', '控制与综述'].map(n => lib.addProject(n));
  const tags = { 'LSTM': '#FF9F0A', 'GNN': '#30B0C7', 'Transformer': '#AF52DE', '物理引导': '#34C759', '综述': '#8E8E93', '不确定性': '#FF2D55' };
  Object.entries(tags).forEach(([n, c]) => lib.setTagColor(n, c));
  const fake = [
    ['Toy Trajectory Forecasting with Recurrent Networks', '用循环网络做轨迹预测（示例）', 2024, 0, ['LSTM']],
    ['Toy Graph Learning for Post-Fault Dynamics', '故障后动态的图学习（示例）', 2025, 0, ['GNN']],
    ['Toy Attention Model for Rotor Angle Curves', '功角曲线的注意力模型（示例）', 2025, 0, ['Transformer']],
    ['Toy Bayesian Trajectory Prediction', '贝叶斯轨迹预测（示例）', 2023, 0, ['不确定性']],
    ['Toy Conformal Intervals for Voltage', '电压的保形区间（示例）', 2025, 0, ['不确定性']],
    ['Toy Physics-Guided Stability Screening', '物理引导的稳定筛查（示例）', 2024, 1, ['物理引导']],
    ['Toy Temporal Shapelets for Assessment', '用于评估的时序形状片段（示例）', 2022, 1, ['LSTM']],
    ['Toy Ensemble Assessment with State Estimation', '结合状态估计的集成评估（示例）', 2023, 1, []],
    ['Toy Structure-Aware Graph Assessment', '结构感知图评估（示例）', 2024, 1, ['GNN']],
    ['Toy Survey of Learning-Based Control', '基于学习的控制综述（示例）', 2025, 2, ['综述']],
    ['Toy Lyapunov-Guided Corrective Control', '李雅普诺夫引导的校正控制（示例）', 2024, 2, ['物理引导']],
    ['Toy Notes on Stochastic Loads', '随机负荷笔记（示例）', 2021, null, []],
  ];
  fake.forEach(([title, titleZh, year, pi, tg], i) => {
    const id = lib.newId();
    const folder = `${year}_Demo_${i}`;
    fs.mkdirSync(path.join(lib.dir, folder), { recursive: true });
    lib.add({ id, folder, title, titleZh, authors: ['Ada Demo', 'Ben Sample'], year, journal: 'Journal of Examples', journalShort: 'J. Ex.',
      abstract: 'A fictional abstract used only for interface screenshots.', abstractZh: '这是一段虚构的摘要，只用于界面截图和调试，不对应任何真实论文。',
      tags: tg, projects: pi == null ? [] : [P[pi].id], status: i % 3 === 0 ? 'ready' : 'new', html: '', added: Date.now() - i * 1e6, lastRead: 0, readPct: 0 });
  });
  // 一篇真正跑通 AI 流程的样例
  const pdf = path.join(out, 'toy.pdf');
  const py = require('../app/lib/python').detect(process.env.LITREADER_PYTHON).python || 'python3';
  execFileSync(py, [path.join(__dirname, '..', 'test', 'make-sample-pdf.py'), pdf], { stdio: 'ignore' });
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(out, 'sandbox') });
  await ai.detect();
  const pipe = new Pipeline({ library: lib, settings, emit: () => {}, ai });
  const { paper } = await pipe.importPdf(pdf, { projectId: P[0].id });
  await pipe.generate(paper.id, { engine: 'ai' });
  lib.update(paper.id, { tags: ['LSTM'], titleZh: '深度学习暂态稳定评估的玩具研究（AI 流程样例）', authors: ['Alice Example', 'Bob Sample'], year: 2025, journal: 'Journal of Examples', journalShort: 'J. Ex.' });
  // 其余 “ready” 的条目借用这篇的页面
  const src = lib.get(paper.id);
  for (const p of lib.list()) if (p.status === 'ready' && p.id !== paper.id) {
    fs.copyFileSync(path.join(lib.paperDir(src), src.html), path.join(lib.paperDir(p), src.html));
    lib.update(p.id, { html: src.html, engine: 'ai' });
  }
  console.log('演示文献库：', lib.dir);
})().catch(e => { console.error(e); process.exit(1); });
