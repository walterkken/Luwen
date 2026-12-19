// 探测本机已经装好的 AI 工具。
//
// 难点：从 Finder / 程序坞打开的 Electron 应用拿不到终端里的 PATH（只有 /usr/bin:/bin…），
// 而 claude / codex / gemini 多半装在 Homebrew、npm 全局目录或 nvm 下面。
// 所以先向登录 shell 要一次真实 PATH，再补上常见安装目录，之后所有 CLI 都用这个 PATH 运行
// （这些 CLI 大多是 Node 程序，运行时也需要能找到 node）。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { TOOLS } = require('./registry');

const home = os.homedir();
const isWin = process.platform === 'win32';

function run(cmd, args, { timeout = 8000, env } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, env: env || process.env, windowsHide: true, maxBuffer: 4 << 20 }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? err.code : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function globDirs(base, sub) {
  try { return fs.readdirSync(base).map(d => path.join(base, d, sub)); } catch (_) { return []; }
}

let shellPathCache = null;
async function shellPath() {
  if (shellPathCache) return shellPathCache;
  let p = process.env.PATH || '';
  if (!isWin) {
    const sh = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
    const r = await run(sh, ['-ilc', 'printf "__LITPATH__%s__END__" "$PATH"'], { timeout: 6000 });
    const m = r.stdout.match(/__LITPATH__(.*?)__END__/s);
    if (m && m[1]) p = m[1] + path.delimiter + p;
  }
  const extra = isWin
    ? [path.join(process.env.APPDATA || '', 'npm'), path.join(home, '.local', 'bin'), path.join(home, 'scoop', 'shims')]
    : ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local', 'bin'), path.join(home, '.npm-global', 'bin'),
      path.join(home, '.bun', 'bin'), path.join(home, '.volta', 'bin'), path.join(home, '.claude', 'local'),
      path.join(home, 'Library', 'pnpm'), path.join(home, '.cargo', 'bin'),
      ...globDirs(path.join(home, '.nvm', 'versions', 'node'), 'bin'),
      ...globDirs(path.join(home, '.fnm', 'node-versions'), path.join('installation', 'bin'))];
  const seen = new Set();
  shellPathCache = [...p.split(path.delimiter), ...extra].filter(d => d && !seen.has(d) && seen.add(d)).join(path.delimiter);
  return shellPathCache;
}

function which(bin, PATH, extraPaths = []) {
  const exts = isWin ? ['.cmd', '.exe', '.bat', ''] : [''];
  for (const f of extraPaths) if (fs.existsSync(f)) return f;
  for (const dir of PATH.split(path.delimiter)) {
    for (const e of exts) {
      const f = path.join(dir, bin + e);
      try { if (fs.statSync(f).isFile()) return f; } catch (_) {}
    }
  }
  return null;
}

// “ollama version is 0.40.2” → “0.40.2”；“2.1.335 (Claude Code)” 保持原样
function cleanVersion(out) {
  const line = String(out || '').split('\n').map(x => x.trim()).find(Boolean) || '';
  return line.replace(/^.*?\bversion\s+(?:is\s+)?(?=v?\d)/i, '');
}

async function probeHttp(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) { return null; }
}

/**
 * 返回每个已知工具的状态：
 *   { id, name, vendor, kind, installed, path?, version?, models?, configured?, note, login, install }
 * 只看“装没装/有没有 Key/服务开没开”，不会真的发请求消耗额度。登录是否有效要用 test()。
 */
async function detect(settings = {}) {
  const PATH = await shellPath();
  const env = { ...process.env, PATH };
  const out = await Promise.all(TOOLS.map(async (t) => {
    const base = { id: t.id, name: t.name, vendor: t.vendor, kind: t.kind, local: !!t.local, note: t.note || '', login: t.login || '', install: t.install || '' };
    if (t.kind === 'cli') {
      let file = null;
      for (const b of t.bins) { file = which(b, PATH, t.extraPaths); if (file) break; }
      let bundled = false;
      if (!file && t.fallbackPaths) { file = t.fallbackPaths().find(f => { try { return fs.statSync(f).isFile(); } catch (_) { return false; } }) || null; bundled = !!file; }
      if (!file) return { ...base, installed: false };
      const v = await run(file, ['--version'], { env });
      const version = cleanVersion(v.stdout || v.stderr);
      // 有本地登录状态命令的（Codex）顺便查一下：没登录就标出来，调度时直接跳过
      let loggedIn;
      if (t.statusArgs && v.ok) {
        const s = await run(file, t.statusArgs, { env });
        const txt = s.stdout + '\n' + s.stderr;
        loggedIn = t.loggedOutRe && t.loggedOutRe.test(txt) ? false : s.ok && t.loggedInRe.test(txt) ? true : s.ok ? undefined : false;
      }
      return { ...base, installed: true, path: file, version: version.slice(0, 60), runnable: v.ok,
        ...(loggedIn !== undefined ? { loggedIn } : {}),
        ...(bundled ? { bundled: true, note: (t.bundledNote || '用的是桌面版自带的命令行工具。') + base.note } : {}) };
    }
    if (t.probe) {
      const bin = (t.bins || []).map(b => which(b, PATH)).find(Boolean) || '';
      const j = await probeHttp(t.probe);
      if (!j) return { ...base, installed: false, path: bin, notRunning: !!bin };
      const models = (t.models ? t.models(j) : []).slice(0, 50);
      let version = '';
      if (bin) { const v = await run(bin, ['--version'], { env }); version = cleanVersion(v.stdout || v.stderr); }
      return { ...base, installed: true, running: true, models, path: bin, version: version.slice(0, 60) };
    }
    // 云端 Key
    const fromSettings = t.keySetting && settings[t.keySetting];
    const envName = (t.env || []).find(n => process.env[n]);
    return { ...base, installed: !!(fromSettings || envName), configured: fromSettings ? '设置里的 Key' : envName ? '环境变量 ' + envName : '' };
  }));
  return { at: Date.now(), PATH, tools: out };
}

module.exports = { detect, shellPath, which, run };
