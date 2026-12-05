// 找 Python、运行 extract.py、一键安装 PyMuPDF（装在 userData/pyenv 虚拟环境里，不污染系统）
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

let app = null;
if (process.versions.electron) { try { app = require('electron').app; } catch (_) {} }

function scriptsDir() {
  if (app && app.isPackaged) return path.join(process.resourcesPath, 'python');
  return path.join(__dirname, '..', '..', 'python');
}

/** 打包版自带的 PDF 解析程序（PyInstaller 冻结，含 PyMuPDF）：有它就不需要用户装 Python */
function bundledTool() {
  const dirs = [];
  if (app && app.isPackaged) dirs.push(path.join(process.resourcesPath, 'pdftool'));
  dirs.push(path.join(__dirname, '..', '..', 'dist-py', 'litreader-pdf'));   // 本地 npm run build:py 之后
  for (const d of dirs) {
    const exe = path.join(d, process.platform === 'win32' ? 'litreader-pdf.exe' : 'litreader-pdf');
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}
const isBundled = (p) => !!p && /litreader-pdf(\.exe)?$/.test(p);

function venvDir() {
  const base = app ? app.getPath('userData') : path.join(require('os').homedir(), '.litreader');
  return path.join(base, 'pyenv');
}

function venvPython() {
  return process.platform === 'win32'
    ? path.join(venvDir(), 'Scripts', 'python.exe')
    : path.join(venvDir(), 'bin', 'python3');
}

function candidates(custom) {
  const list = [];
  if (custom) list.push(custom);
  list.push(venvPython());
  if (process.platform === 'win32') list.push('python', 'py');
  else list.push('/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3', 'python3');
  return list;
}

function hasPyMuPDF(py) {
  try {
    execFileSync(py, ['-c', 'import pymupdf'], { stdio: 'ignore', timeout: 20000 });
    return true;
  } catch (_) {
    try { execFileSync(py, ['-c', 'import fitz'], { stdio: 'ignore', timeout: 20000 }); return true; } catch (_) { return false; }
  }
}

function pythonOk(py) {
  try { execFileSync(py, ['--version'], { stdio: 'ignore', timeout: 10000 }); return true; } catch (_) { return false; }
}

/** 返回 {python, ready, message} */
function detect(custom, { allowBundled = true } = {}) {
  const b = allowBundled && bundledTool();
  if (b && !custom) return { python: b, ready: true, bundled: true, message: '使用软件自带的 PDF 解析组件' };
  let firstPython = null;
  for (const py of candidates(custom)) {
    if (!pythonOk(py)) continue;
    firstPython = firstPython || py;
    if (hasPyMuPDF(py)) return { python: py, ready: true, message: `使用 ${py}` };
  }
  if (firstPython) return { python: firstPython, ready: false, message: `找到 Python（${firstPython}），但还没装 PyMuPDF。点“安装依赖”即可。` };
  return { python: null, ready: false, message: '没找到 Python 3。macOS 可在终端运行 xcode-select --install，或从 python.org 安装。' };
}

function run(cmd, args, onLine) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; if (onLine) String(d).split('\n').forEach(l => l.trim() && onLine(l)); });
    p.stderr.on('data', d => { err += d; if (onLine) String(d).split('\n').forEach(l => l.trim() && onLine(l)); });
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve(out) : reject(new Error((err || out).trim().split('\n').slice(-4).join('\n') || ('退出码 ' + code))));
  });
}

/** 建虚拟环境并安装 PyMuPDF */
async function installDeps(basePython, onLine) {
  const v = venvDir();
  if (!fs.existsSync(venvPython())) {
    onLine && onLine('创建虚拟环境 ' + v);
    await run(basePython, ['-m', 'venv', v], onLine);
  }
  onLine && onLine('安装 PyMuPDF …');
  await run(venvPython(), ['-m', 'pip', 'install', '--upgrade', 'pip'], onLine).catch(() => {});
  await run(venvPython(), ['-m', 'pip', 'install', '-r', path.join(scriptsDir(), 'requirements.txt')], onLine);
  return detect('');
}

/** 解析 PDF：python extract.py pdf outDir → 读 extract.json */
async function extract(python, pdf, outDir) {
  await run(python, isBundled(python) ? ['extract', pdf, outDir] : [path.join(scriptsDir(), 'extract.py'), pdf, outDir]);
  return JSON.parse(fs.readFileSync(path.join(outDir, 'extract.json'), 'utf8'));
}

/** 只扫首页：python frontpage.py pdf outDir → 读 front.json（题目、作者、摘要、首页文字、缩略图） */
async function frontPage(python, pdf, outDir) {
  await run(python, isBundled(python) ? ['frontpage', pdf, outDir] : [path.join(scriptsDir(), 'frontpage.py'), pdf, outDir]);
  return JSON.parse(fs.readFileSync(path.join(outDir, 'front.json'), 'utf8'));
}

/** MinerU 所在的 Python：设置里填的，或默认 ~/.litreader/mineru-env */
function mineruPython(custom) {
  const home = require('os').homedir();
  const list = [];
  if (custom) list.push(custom.replace(/^~(?=\/)/, home));
  list.push(path.join(home, '.litreader', 'mineru-env', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'));
  for (const py of list) {
    if (!fs.existsSync(py)) continue;
    try { execFileSync(py, ['-c', 'import mineru'], { stdio: 'ignore', timeout: 60000 }); return py; } catch (_) {}
  }
  return null;
}

/** MinerU 解析：python parse_mineru.py pdf outDir → 读 extract.json（格式同 extract.py，多了 latex / html） */
async function extractMinerU(python, pdf, outDir, { tier = 'standard', force = false, onLine } = {}) {
  const args = [path.join(scriptsDir(), 'parse_mineru.py'), pdf, outDir, '--tier', tier];
  if (force) args.push('--force');
  await run(python, args, onLine);
  return JSON.parse(fs.readFileSync(path.join(outDir, 'extract.json'), 'utf8'));
}

module.exports = { bundledTool, detect, installDeps, extract, frontPage, extractMinerU, mineruPython, scriptsDir };
