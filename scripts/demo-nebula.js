#!/usr/bin/env node
// 造一个给文献星云图截图、调界面用的文献库：80 篇虚构论文，带标签、关键词和互相引用。不含任何真实论文，不联网、不用 AI。
//   node scripts/demo-nebula.js /tmp/nebula-demo [篇数]
//   LIT_LIB=/tmp/nebula-demo/lib LIT_SETTINGS=/tmp/nebula-demo/settings.json npm run preview
const fs = require('fs');
const path = require('path');
const { Settings } = require('../app/lib/settings');
const { Library } = require('../app/lib/library');
const refs = require('../app/lib/refs');

const out = path.resolve(process.argv[2] || '/tmp/nebula-demo');
const total = +process.argv[3] || 80;
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let seed = 42;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const TOPICS = [
  { area: '电力系统', name: '暂态轨迹预测', en: 'Post-Fault Trajectory Prediction', zh: '故障后轨迹预测', kw: ['功角轨迹', '故障后动态', '相量测量', '多步预测'], tags: ['LSTM', 'Transformer', '图神经网络', '不确定性'] },
  { area: '电力系统', name: '暂态稳定评估', en: 'Transient Stability Assessment', zh: '暂态稳定评估', kw: ['稳定裕度', '样本不平衡', '在线评估', '相量测量'], tags: ['图神经网络', '集成学习', 'LSTM', '物理引导'] },
  { area: '电力系统', name: '稳定控制', en: 'Emergency Stability Control', zh: '紧急稳定控制', kw: ['切机切负荷', '校正控制', '安全约束', '稳定裕度'], tags: ['强化学习', '物理引导', '综述'] },
  { area: '机器学习', name: '时序基础模型', en: 'Time-Series Foundation Models', zh: '时间序列基础模型', kw: ['预训练', '零样本预测', '多步预测', '分词方式'], tags: ['Transformer', '不确定性', '综述'] },
];
const EN = { LSTM: 'Recurrent', Transformer: 'Attention-Based', 图神经网络: 'Graph', 不确定性: 'Probabilistic', 集成学习: 'Ensemble', 物理引导: 'Physics-Guided', 强化学习: 'Reinforcement', 综述: 'A Survey of' };
const HOW = [['with Sparse Measurements', '稀疏量测下的'], ['under Topology Changes', '拓扑变化下的'], ['for Renewable-Rich Grids', '高比例新能源场景的'], ['with Few Labels', '少标签条件下的'], ['at Scale', '大规模'], ['with Missing Data', '数据缺失时的'], ['in Real Time', '实时']];
const PEOPLE = ['Ada Demo', 'Ben Sample', 'Chen Example', 'Dana Mock', 'Eli Placeholder', 'Fang Specimen', 'Gus Fictional', 'Hua Testcase', 'Ivy Dummy', 'Jun Prototype', 'Kai Sketch', 'Lin Template'];

// 一半没看过，大多数看过一两次，少数反复精读
function reading() {
  if (rnd() < .5) return { lastRead: 0 };
  const n = 1 + Math.floor(rnd() ** 4 * 14);
  return { lastRead: Date.now() - Math.floor(rnd() * 1e9), readCount: n, readSec: Math.round(n * (120 + rnd() * 1500)) };
}

const settings = new Settings(path.join(out, 'settings.json'));
settings.update({ libraryDir: path.join(out, 'lib'), engine: 'none', aiOnboarded: true, aiSetupDone: true });
const lib = new Library(settings.get('libraryDir'));
const areas = Object.fromEntries([...new Set(TOPICS.map(t => t.area))].map(n => [n, lib.addArea(n)]));
const projects = TOPICS.map(t => lib.addProject(t.name, areas[t.area].id));
lib.addProject('还没放论文的课题', areas['机器学习'].id);

const made = [];
for (let i = 0; i < total; i++) {
  const ti = Math.floor(rnd() ** 1.3 * TOPICS.length), t = TOPICS[ti];
  const tag = pick(t.tags), [hEn, hZh] = pick(HOW), year = 2015 + Math.floor(rnd() ** .6 * 11);
  const kw = t.kw.filter(() => rnd() < .55);
  const id = lib.newId(), folder = `${year}_Demo_${i}`;
  fs.mkdirSync(path.join(lib.dir, folder), { recursive: true });
  const loose = i % 23 === 7;
  lib.add({
    id, folder, lang: 'en', title: `${EN[tag]} ${t.en} ${hEn} (Demo ${i + 1})`, titleZh: `${hZh}${t.zh}${tag === '综述' ? '综述' : '：' + tag + '方法'}`,
    authors: [pick(PEOPLE.slice(ti * 2, ti * 2 + 6)), pick(PEOPLE)].filter((a, j, all) => all.indexOf(a) === j), year: String(year), journal: 'Journal of Examples', journalShort: 'J. Ex.',
    doi: `10.0000/demo.${i}`, keywords: kw, abstract: '',
    abstractZh: `（虚构示例）本文研究${hZh}${t.zh}问题，采用${tag}方法，重点讨论${kw.join('、') || t.kw[0]}，并在示例系统上比较了不同方法的效果。`,
    tags: [tag], projects: loose ? [] : [projects[ti].id], status: rnd() < .4 ? 'ready' : 'new', html: '', added: Date.now() - i * 1e6, ...reading(), readPct: 0,
  });
  lib.setPaperTags(id, [tag]);
  made.push({ id, ti, tag, year, doi: `10.0000/demo.${i}` });
}
// 引用：多数引同课题里更早的论文，少数跨课题；另外每个课题有几篇大家都引、但不在库里的经典
for (const p of made) {
  const older = made.filter(q => q.year < p.year);
  const near = older.filter(q => q.ti === p.ti);
  const list = new Set();
  for (let k = 0; k < 4 && near.length; k++) if (rnd() < .6) list.add(pick(near));
  if (older.length && rnd() < .3) list.add(pick(older));
  const classics = [0, 1, 2].filter(() => rnd() < .3).map(k => ({ d: `10.0000/classic.${p.ti}.${k}`, t: `Foundations of ${TOPICS[p.ti].en}, Part ${k + 1}`, y: String(2003 + k * 3), a: 'Classic' }));
  refs.save(lib, p.id, [...[...list].map(q => ({ d: q.doi, t: '', y: String(q.year) })), ...classics]);
}
console.log('演示文献库：', lib.dir);
