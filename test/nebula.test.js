// 文献星云图的数据层：关系、社群、布局、亮度、GEXF；以及引用数据和阅读记录的存取。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { Library } = require('../app/lib/library');
const refs = require('../app/lib/refs');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'app', 'ui', 'js', 'nebula-graph.js')).href);
const P = (id, o = {}) => ({ id, title: 'Paper ' + id, authors: [], tags: [], keywords: [], projects: [], ...o });
const between = (r, a, b) => r.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));

test('引用：按 DOI（不分大小写）和题名匹配，方向是引用者 → 被引者', async () => {
  const { relations } = await load();
  const papers = [P('a'), P('b', { doi: '10.1/ABC' }), P('c', { title: 'A Sufficiently Long Paper Title' })];
  const r = relations(papers, { a: [{ d: '10.1/abc' }, { t: 'A sufficiently long paper title.' }] });
  for (const to of ['b', 'c']) { const e = between(r, 'a', to); assert.ok(e.parts.cite); assert.deepEqual([e.a, e.b], ['a', to]); assert.ok(e.strong); }
  // 被引的那篇排在前面时方向也不能反
  const e = between(relations([papers[1], papers[0]], { a: [{ d: '10.1/abc' }] }), 'a', 'b');
  assert.deepEqual([e.a, e.b], ['a', 'b']);
});

test('共同引用至少两篇才算关系；库外文献被两篇以上引用才列出', async () => {
  const { relations } = await load();
  const x = { d: '10.9/x', t: 'Classic X' }, y = { d: '10.9/y', t: 'Classic Y' }, z = { d: '10.9/z', t: 'Only once' };
  const papers = ['a', 'b', 'c', 'd', 'e'].map(id => P(id));
  const r = relations(papers, { a: [x, y, z], b: [x, y, x], c: [x] });
  assert.equal(between(r, 'a', 'b').why.couple[0], 2);
  assert.equal(between(r, 'a', 'c'), undefined);
  assert.deepEqual(r.outside.map(o => [o.title, o.citedBy.length]), [['Classic X', 3], ['Classic Y', 2]]);
});

test('同作者、同标签、中文内容相近都能连上；没有共同点的不连', async () => {
  const { relations } = await load();
  const papers = [
    P('a', { authors: ['Ada Demo'], tags: ['LSTM'], abstractZh: '故障后功角轨迹预测与暂态稳定' }),
    P('b', { authors: ['ada  demo'], abstractZh: '利用功角轨迹预测暂态稳定' }),
    P('c', { tags: ['LSTM'], abstractZh: '负荷削减优化' }),
    P('d', { title: 'Zebra', abstractZh: '完全无关' }), P('e', { title: 'Quartz' }), P('f', { title: 'Violin' }),
  ];
  const r = relations(papers);
  assert.ok(between(r, 'a', 'b').parts.author); assert.ok(between(r, 'a', 'b').parts.text);
  assert.ok(between(r, 'a', 'c').parts.tag);
  assert.ok(!r.edges.some(e => e.a === 'e' || e.b === 'e'));
});

test('社群发现和布局：两组分得开，结果可重复，孤立和空文献库不出错', async () => {
  const { relations, communities, layout } = await load();
  const papers = [...Array(12)].map((_, i) => P('p' + i, { tags: [i < 6 ? 'X' : 'Y'] })).concat(P('alone', { title: 'Zebra' }));
  const { edges } = relations(papers);
  const c = communities(papers, edges);
  assert.equal(new Set([0, 1, 2, 3, 4, 5].map(i => c['p' + i])).size, 1);
  assert.notEqual(c.p0, c.p6); assert.equal(c.alone, -1);
  const nodes = papers.map(p => ({ id: p.id, r: 6, group: 'c' + c[p.id] }));
  const run = () => layout(nodes, edges, ['c0', 'c1', 'c-1', 'empty']);
  const one = run();
  assert.deepEqual(one, run());
  assert.ok(Object.values(one.pos).concat(Object.values(one.centers)).every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
  const none = relations([]);
  assert.deepEqual([none.edges, layout([], [], []).pos], [[], {}]);
  assert.ok(Number.isFinite(layout([nodes[0]], [], []).pos.p0.x));
});

test('亮度：看得越多越亮，没看过的是 0，老记录只有 lastRead 也算看过', async () => {
  const { brightness } = await load();
  const b = brightness([P('no'), P('old', { lastRead: 1 }), P('some', { readCount: 2, readSec: 600 }), P('lots', { readCount: 9, readSec: 9000 })]);
  assert.equal(b.get('no'), 0);
  assert.ok(b.get('old') > 0 && b.get('some') > b.get('old') && b.get('lots') > b.get('some'));
  assert.ok(brightness([P('first', { readCount: 1 })]).get('first') < .5);
});

test('GEXF 转义特殊字符', async () => {
  const { toGexf } = await load();
  const n = { id: 'a', label: 'P < Q & "R"\u0001', r: 5, x: 1, y: 2, color: '#ff8000' };
  const xml = toGexf({ nodes: [n, { ...n, id: 'b' }], edges: [{ a: 'a', b: 'b', weight: 3, parts: { cite: 3 } }] });
  assert.match(xml, /label="P &lt; Q &amp; &quot;R&quot;"/);
  assert.match(xml, /source="a" target="b" weight="3.000" type="directed"/);
  assert.match(xml, /r="255" g="128" b="0"/);
});

test('引用数据：只查缺的，失败的下次还能再查；阅读记录累计', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'luwen-refs-'));
  try {
    const lib = new Library(dir);
    for (const id of ['a', 'b', 'c']) { fs.mkdirSync(path.join(dir, id)); lib.add({ id, folder: id, title: id, doi: id === 'c' ? '' : '10.1/' + id }); }
    let down = true; const asked = [];
    const byDoi = async (d) => { asked.push(d); if (d === '10.1/b' && down) throw new Error('offline'); return { references: [{ d: '10.9/x' }] }; };
    assert.deepEqual(await refs.fetchMissing(lib, () => {}, byDoi), { total: 2, ok: 1, withRefs: 1, failed: 1 });
    down = false; asked.length = 0;
    await refs.fetchMissing(lib, () => {}, byDoi);
    assert.deepEqual(asked, ['10.1/b']);
    assert.deepEqual(Object.keys(refs.readAll(lib)).sort(), ['a', 'b']);
    lib.addReading('a', { seconds: 60, visit: true }); lib.addReading('a', { seconds: 30 });
    const a = new Library(dir).get('a');
    assert.deepEqual([a.readSec, a.readCount], [90, 1]);
    assert.equal(lib.addReading('gone', { seconds: 5 }), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
