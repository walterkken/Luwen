// MinerU 解析结果的 AI 校对：用假 Claude Code，不需要 MinerU 和 Python。
//   node --test test/proofread.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.PATH = path.join(__dirname, 'fake-bin') + path.delimiter + process.env.PATH;
process.env.SHELL = '/bin/false';

const { Settings } = require('../app/lib/settings');
const { AiHub } = require('../app/lib/ai');
const proof = require('../app/lib/proofread');

function sampleExtract() {
  return {
    meta: { parser: 'mineru', title: 'Toy', n_para: 5 },
    blocks: [
      { type: 'heading', level: 1, text: 'I. Introduction', id: 's1' },
      { type: 'para', id: 'p1', text: 'Transient stability assessment is a core task and the trans- form of the trajectory is computed on the' },
      { type: 'fig', n: '1', file: 'figures/fig1.jpg', caption: 'Fig. 1. A figure.' },
      { type: 'para', id: 'p2', text: 'next page, which MinerU split into two paragraphs.' },
      { type: 'para', id: 'p3', text: 'IEEE TRANSACTIONS ON POWER SYSTEMS, VOL. 40, NO. 2' },
      { type: 'para', id: 'p4', text: 'A data- driven model is proposed. The loss is defined as' },
      { type: 'eq', latex: 'x^2 + l', label: '1', file: 'figures/eq1.jpg' },
      { type: 'eq', latex: 'y = 2x', label: '2', file: 'figures/eq2.jpg' },
      { type: 'para', id: 'p5', text: 'where x is the state.' },
      { type: 'table', n: 'I', file: 'figures/tabI.jpg', caption: 'TABLE I', html: '<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>3</td></tr></table>' },
    ],
  };
}

function setup(provider) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-proof-'));
  const dir = path.join(tmp, 'paper');
  fs.mkdirSync(path.join(dir, 'figures'), { recursive: true });
  for (const f of ['fig1', 'eq1', 'eq2', 'tabI']) fs.writeFileSync(path.join(dir, 'figures', f + '.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  const ex = sampleExtract();
  fs.writeFileSync(path.join(dir, 'extract.json'), JSON.stringify(ex));
  const settings = new Settings(path.join(tmp, 'settings.json'));
  settings.update({ libraryDir: path.join(tmp, 'lib'), aiProvider: provider || 'claude-code' });
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(tmp, 'sandbox') });
  return { dir, ex, ai };
}

test('规则挑出断段、页眉、断词，公式中间隔开的不算', () => {
  const c = proof.textCandidates(sampleExtract());
  assert.deepEqual(c.joins.map(j => [j.a, j.b]), [['p1', 'p2']], '跨图的断段应被挑出，页眉不参与接段');
  assert.ok(!c.joins.some(j => j.a === 'p4'), '公式前的“defined as”不算断段');
  assert.deepEqual(c.noise.map(n => n.pid), ['p3']);
  assert.deepEqual(c.hyphens.map(h => h.piece), ['trans- form', 'data- driven']);
});

test('AI 校对：接段、删页眉、修断词、改公式和表格，结果单独存放', async () => {
  const { dir, ex, ai } = setup();
  await ai.detect();
  const { pr, ex: out } = await proof.proofread(ai, ex, dir, { title: 'Toy' });
  const paras = out.blocks.filter(b => b.type === 'para');
  assert.ok(paras[0].text.endsWith('computed on the next page, which MinerU split into two paragraphs.'), paras[0].text);
  assert.match(paras[0].text, /the transform of/);
  assert.ok(!paras.some(b => /IEEE TRANSACTIONS/.test(b.text)), '页眉应被删掉');
  assert.ok(out.blocks.some(b => b.type === 'fig'), '图不能丢');
  const eqs = out.blocks.filter(b => b.type === 'eq');
  assert.equal(eqs[0].latex, 'x^{2}+1');
  assert.equal(eqs[1].latex, 'y = 2x');
  assert.match(out.blocks.find(b => b.type === 'table').html, /<td>2<\/td>/);
  assert.equal(pr.summary.eqFixed, 1);
  assert.equal(pr.summary.tableFixed, 1);
  assert.deepEqual(pr.summary.by, ['Claude Code']);
  assert.match(proof.summaryText(pr.summary), /接上 \d+ 处断段/);
  // extract.json 原样不动；loadExtract 读出来是校对后的
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'extract.json'), 'utf8')), sampleExtract());
  assert.deepEqual(proof.loadExtract(dir).blocks, out.blocks);
  // 重新解析后（extract.json 变了）旧校对作废
  const ex2 = sampleExtract(); ex2.blocks[1].text += ' changed';
  assert.equal(proof.apply(ex2, pr), ex2);
});

test('PyMuPDF 的结果不校对', () => {
  const ex = sampleExtract(); ex.meta.parser = 'pymupdf';
  assert.equal(proof.wanted(ex), false);
});
