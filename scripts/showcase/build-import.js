#!/usr/bin/env node
// 只导入不翻译：给“拖进 PDF → AI 读首页”截图用。  node scripts/showcase/build-import.js /tmp/luwen-import
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const out = path.resolve(process.argv[2] || '/tmp/luwen-import');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
process.env.PATH = path.join(__dirname, 'bin') + path.delimiter + process.env.PATH; process.env.SHELL = '/bin/false';
const { Settings } = require(ROOT + '/app/lib/settings'), { Library } = require(ROOT + '/app/lib/library');
const { Pipeline } = require(ROOT + '/app/lib/pipeline'), { AiHub } = require(ROOT + '/app/lib/ai'), python = require(ROOT + '/app/lib/python');
(async () => {
  const py = python.detect(process.env.LITREADER_PYTHON, { allowBundled: false }).python || 'python3';
  const settings = new Settings(path.join(out, 'settings.json'));
  settings.update({ libraryDir: path.join(out, 'lib'), engine: 'ai', importantEngine: 'ai', aiOnboarded: true, aiSetupDone: true, aiProvider: 'claude-code', pythonPath: py, translateAbstractOnImport: false });
  const lib = new Library(settings.get('libraryDir'));
  const A = lib.addArea('学习与阅读科学'); lib.addProject('读论文的方法', A.id); lib.addProject('人机交互', A.id);
  const pdf = path.join(out, 'showcase.pdf');
  execFileSync(py, [path.join(__dirname, 'make-paper.py'), pdf], { stdio: 'ignore' });
  const ai = new AiHub({ settings, emit: () => {}, workDir: path.join(out, 'sandbox') }); await ai.detect(); await ai.test('claude-code');
  const pipe = new Pipeline({ library: lib, settings, emit: () => {}, ai });
  const { paper } = await pipe.importPdf(pdf, { autoClassify: true });
  console.log(JSON.stringify(lib.get(paper.id).projects));
})().catch(e => { console.error(e); process.exit(1); });
