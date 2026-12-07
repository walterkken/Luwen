// 登录状态：探测时用 “codex login status / claude auth status” 判断，不花额度；没登录的立刻跳过。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseLoginStatus } = require('../app/lib/ai/registry');

test('解析登录状态命令的输出', () => {
  assert.deepStrictEqual(parseLoginStatus({ ok: true, stdout: 'Logged in using ChatGPT\n' }), { loggedIn: true, how: 'ChatGPT' });
  assert.strictEqual(parseLoginStatus({ ok: false, stdout: 'Not logged in\n' }).loggedIn, false);
  assert.strictEqual(parseLoginStatus({ ok: false, stdout: JSON.stringify({ loggedIn: false, authMethod: 'none' }) }).loggedIn, false);
  assert.deepStrictEqual(parseLoginStatus({ ok: true, stdout: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' }) }), { loggedIn: true, how: 'claude.ai' });
  assert.strictEqual(parseLoginStatus({ ok: false, stdout: '', stderr: "error: unrecognized subcommand 'status'" }).loggedIn, null);
});

test('没登录的 Codex：探测后直接跳过，“测试”也不去真调用', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'luwen-login-'));
  const log = path.join(dir, 'calls.log');
  // 假 codex：只认 --version 和 login status（没登录），被真调用（exec）就记一笔
  fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh
echo "$@" >> "${log}"
case "$1" in
  --version) echo "codex-cli 0.0.1-fake";;
  login) [ "$2" = status ] && { echo "Not logged in"; exit 1; };;
  *) echo "should not be called" >&2; exit 3;;
esac
`, { mode: 0o755 });
  const oldPath = process.env.PATH, oldShell = process.env.SHELL;
  process.env.PATH = dir + path.delimiter + path.join(__dirname, 'fake-bin') + path.delimiter + oldPath;
  process.env.SHELL = '/bin/false';
  try {
    // detect 的 PATH 有缓存，换一份新的模块
    for (const k of Object.keys(require.cache)) if (k.includes(path.join('app', 'lib', 'ai'))) delete require.cache[k];
    const { AiHub } = require('../app/lib/ai');
    const store = {};
    const ai = new AiHub({ settings: { get: k => store[k], all: () => store }, workDir: dir });
    const snap = await ai.detect();
    const codex = snap.tools.find(t => t.id === 'codex');
    assert.strictEqual(codex.installed, true);
    assert.strictEqual(codex.loggedIn, false);
    assert.strictEqual(codex.test.ok, false);
    assert.ok(/还没登录/.test(codex.test.message));
    // Codex 排第一，但没登录 → 自动选择直接用下一个（假 claude，已登录）
    assert.strictEqual(ai.pickOrder()[0], 'claude-code');
    const claude = snap.tools.find(t => t.id === 'claude-code');
    assert.strictEqual(claude.loggedIn, true);
    assert.strictEqual(claude.test.ok, true);
    const r = await ai.test('codex');
    assert.strictEqual(r.ok, false);
    assert.ok(!/exec/.test(fs.readFileSync(log, 'utf8')), '没登录时不应真的调用 codex exec');
  } finally {
    process.env.PATH = oldPath; process.env.SHELL = oldShell;
    for (const k of Object.keys(require.cache)) if (k.includes(path.join('app', 'lib', 'ai'))) delete require.cache[k];
  }
});

test('Codex 调用参数：默认提速参数；联网时推理强度至少 medium；旧版本去掉新参数', () => {
  const { byId } = require('../app/lib/ai/registry');
  const codex = byId('codex');
  const a = codex.build({ prompt: 'x', tmp: os.tmpdir() }).args;
  assert.ok(a.includes('--ephemeral') && a.includes('--ignore-user-config') && a.includes('model_reasoning_effort="low"'));
  assert.ok(codex.build({ prompt: 'x', tmp: os.tmpdir(), web: true }).args.includes('model_reasoning_effort="medium"'));
  assert.ok(codex.build({ prompt: 'x', tmp: os.tmpdir(), effort: 'high' }).args.includes('model_reasoning_effort="high"'));
  const old = codex.build({ prompt: 'x', tmp: os.tmpdir(), legacy: true }).args;
  assert.ok(!old.includes('--ephemeral') && !old.some(x => /reasoning/.test(x)));
  assert.ok(codex.legacyRetry.test("error: unexpected argument '--ignore-rules' found"));
});
