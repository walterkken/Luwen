// AI 调度中心：探测 → 选工具 → 调用（含并发限制、超时、失败换下一个）。
//
//   const ai = new AiHub({ settings, emit, workDir });
//   await ai.detect();                         // 启动时在后台跑一次
//   const text = await ai.complete({ system, prompt });
//   const obj  = await ai.completeJson({ system, prompt });   // 自动从回复里抠出 JSON
//
// 业务代码（翻译、术语表、校对、以后的批注）只调 complete/completeJson，不关心背后是哪个工具。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { TOOLS, DEFAULT_ORDER, byId, parseLoginStatus } = require('./registry');
const { detect, shellPath, run } = require('./detect');

function parseJson(text) {
  const s = String(text || '').trim()
    .replace(/^<think>[\s\S]*?<\/think>/, '').trim()
    .replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  try { return JSON.parse(s); } catch (_) {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (_) {} }
  const c = s.indexOf('['), d = s.lastIndexOf(']');
  if (c >= 0 && d > c) { try { return JSON.parse(s.slice(c, d + 1)); } catch (_) {} }
  throw new Error('AI 返回的不是合法 JSON：' + s.slice(0, 160));
}

class Limiter {
  constructor(n) { this.n = n; this.active = 0; this.q = []; }
  async run(fn) {
    if (this.active >= this.n) await new Promise(r => this.q.push(r));
    this.active++;
    try { return await fn(); } finally { this.active--; const next = this.q.shift(); if (next) next(); }
  }
}

class AiHub {
  constructor({ settings, emit, workDir }) {
    this.settings = settings;            // 有 get/all 的对象
    this.emit = emit || (() => {});
    this.workDir = workDir || path.join(os.tmpdir(), 'litreader-ai');
    this.status = null;                  // detect() 的结果 + 测试结果
    this.tested = {};                    // id → { ok, at, message, ms }
    this.limiters = {};
    this.children = new Set();
  }

  // ------------------------------------------------------------ 探测
  async detect() {
    const st = await detect(this.settings.all());
    st.tools.forEach(t => this.applyLogin(t));
    st.tools.forEach(t => { if (this.tested[t.id]) t.test = this.tested[t.id]; });
    this.status = st;
    this.emit('ai', this.snapshot());
    return this.snapshot();
  }
  /**
   * 探测时顺带读到的登录状态（claude auth status / codex login status，本地命令、不花额度）：
   * 没登录的直接标成不可用 —— 自动选择会立刻跳过它，不用等一次调用失败或超时；
   * 已登录的标成可用，界面上直接显示“已登录”，不必先点“测试”。
   */
  applyLogin(info) {
    const t = byId(info.id);
    if (!t || info.kind !== 'cli' || !info.installed) return;
    const prev = this.tested[info.id];
    if (info.loggedIn === false) {
      this.tested[info.id] = { ok: false, at: Date.now(), loggedOut: true, message: '还没登录' + (t.login ? '。' + t.login : '') };
    } else if (info.loggedIn === true && !(prev && prev.ok)) {
      this.tested[info.id] = { ok: true, at: Date.now(), fromStatus: true, message: '已登录' + (info.loginHow ? `（${info.loginHow}）` : '') + (info.bundled ? ' · 桌面版自带' : '') };
    }
  }

  /** 只重查一个工具的登录状态（登录窗口打开后轮询用），不发请求 */
  async checkLogin(id) {
    const t = byId(id);
    const info = this.status && this.status.tools.find(x => x.id === id);
    if (!t || !t.statusArgs || !info || !info.path) return null;
    const PATH = await shellPath();
    const r = parseLoginStatus(await run(info.path, t.statusArgs, { env: { ...process.env, PATH }, timeout: 10000 }));
    info.loggedIn = r.loggedIn; info.loginHow = r.how || '';
    return r.loggedIn;
  }

  snapshot() {
    if (!this.status) return { detecting: true, tools: [], active: null };
    const active = this.pickOrder()[0] || null;
    return { at: this.status.at, tools: this.status.tools.map(t => ({ ...t, test: this.tested[t.id] || null })), active };
  }

  /** 可用工具，按优先级排好。设置 aiProvider = 'auto' 或某个工具 id */
  pickOrder(prefer) {
    if (!this.status) return [];
    const ok = (id) => { const t = this.status.tools.find(x => x.id === id); return t && t.installed && !(this.tested[id] && this.tested[id].ok === false); };
    const want = prefer || this.settings.get('aiProvider') || 'auto';
    const order = (this.settings.get('aiOrder') || DEFAULT_ORDER).filter(id => byId(id));
    DEFAULT_ORDER.forEach(id => { if (!order.includes(id)) order.push(id); });
    const list = order.filter(ok);
    if (want !== 'auto' && ok(want)) return [want, ...list.filter(x => x !== want)];
    return list;
  }

  // ------------------------------------------------------------ 调用
  limiter(id) {
    const t = byId(id);
    const n = t.kind === 'cli' ? (+this.settings.get('aiCliConcurrency') || 2) : t.local ? 1 : 4;
    return (this.limiters[id] = this.limiters[id] || new Limiter(n));
  }

  async runCli(t, opts) {
    try {
      return await this.runCliOnce(t, { ...opts, legacy: !!(this.legacy && this.legacy[t.id]) });
    } catch (e) {
      // 旧版本 CLI 不认新参数：去掉这些参数再试一次，并记住（本次运行内都用旧参数）
      if (t.legacyRetry && !(this.legacy && this.legacy[t.id]) && t.legacyRetry.test(e.message)) {
        (this.legacy = this.legacy || {})[t.id] = true;
        return this.runCliOnce(t, { ...opts, legacy: true });
      }
      throw e;
    }
  }

  async runCliOnce(t, { system, prompt, model, timeoutMs, images, web, legacy }) {
    const info = this.status.tools.find(x => x.id === t.id);
    fs.mkdirSync(this.workDir, { recursive: true });
    const effort = t.id === 'codex' ? (this.settings.get('codexEffort') || 'low') : undefined;
    const job = t.build({ system, prompt, model, tmp: this.workDir, images: t.vision ? images : null, web: !!(web && t.web), effort, legacy });
    const PATH = await shellPath();
    const t0 = Date.now();
    const stdout = await new Promise((resolve, reject) => {
      const child = spawn(info.path, job.args, {
        cwd: this.workDir,                 // 空目录：CLI 看不到你的任何文件
        env: { ...process.env, PATH, NO_COLOR: '1', CI: '1' },
        windowsHide: true, shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(info.path),
      });
      this.children.add(child);
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill('SIGINT'); setTimeout(() => child.kill('SIGKILL'), 3000); reject(new Error(`${t.name} 超时（${Math.round(timeoutMs / 1000)} 秒）`)); }, timeoutMs);
      child.stdout.on('data', d => { out += d; });
      child.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-20000); });
      child.on('error', e => { clearTimeout(timer); this.children.delete(child); reject(new Error(`${t.name} 启动失败：${e.message}`)); });
      child.on('close', (code) => {
        clearTimeout(timer); this.children.delete(child);
        if (code === 0) return resolve(out);
        try { const m = t.parse(out, job); if (m && m.trim() && !m.trim().startsWith('{')) return reject(new Error(`${t.name}：${m.trim().slice(0, 300)}`)); } catch (e) { return reject(new Error(`${t.name}：${e.message.slice(0, 300)}`)); }
        const msg = (out.trim() || err.trim()).split('\n').slice(-4).join(' ').slice(0, 400);
        reject(new Error(`${t.name} 出错（退出码 ${code}）：${msg || '无输出'}`));
      });
      child.stdin.on('error', () => {});
      child.stdin.end(job.stdin);
    });
    const text = t.parse(stdout, job);
    return { text, ms: Date.now() - t0 };
  }

  async runHttp(t, { system, prompt, model, timeoutMs, json }) {
    const s = this.settings.all();
    const key = (t.keySetting && s[t.keySetting]) || (t.env || []).map(n => process.env[n]).find(Boolean) || '';
    const base = ((t.baseSetting && s[t.baseSetting]) || t.base).replace(/\/+$/, '');
    let m = model || (t.modelSetting && s[t.modelSetting]) || '';
    if (t.local && !m) {
      const info = this.status.tools.find(x => x.id === t.id);
      const pref = s.localModel;
      m = (info.models || []).find(x => x === pref) || (info.models || [])[0];
      if (!m) throw new Error(`${t.name} 里还没有模型`);
    }
    const t0 = Date.now();
    const body = { model: m, temperature: 0.2, messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: prompt }] };
    if (json && !t.local) body.response_format = { type: 'json_object' };
    const r = await fetch(base + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${t.name} 出错：` + ((j.error && (j.error.message || j.error)) || r.status));
    return { text: (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '', ms: Date.now() - t0 };
  }

  /**
   * 调一次 AI。opts: { system, prompt, provider?, model?, json?, timeoutMs?, label? }
   * provider 不给就按优先级；某个工具失败（没登录、额度用完…）会自动换下一个，并在返回里注明用了谁。
   */
  async complete(opts) {
    if (!this.status) await this.detect();
    let order = opts.provider ? this.pickOrder(opts.provider) : this.pickOrder();
    // 需要联网搜索的任务只交给能联网的工具（Claude Code、Codex）
    if (opts.web) {
      order = order.filter(id => byId(id).web);
      if (!order.length) throw new Error('需要联网搜索，但没检测到可用的 Claude Code 或 Codex');
    }
    if (!order.length) throw new Error('没检测到可用的 AI 工具。请安装并登录 Claude Code / Codex / Gemini CLI 之一，或在设置里填一个 API Key，或打开 Ollama。');
    const errors = [];
    for (const id of order.slice(0, opts.noFallback ? 1 : 3)) {
      const t = byId(id);
      try {
        const timeoutMs = opts.timeoutMs || (t.kind === 'cli' ? 8 * 60000 : t.local ? 10 * 60000 : 3 * 60000);
        const r = await this.limiter(id).run(() => (t.kind === 'cli' ? this.runCli(t, { ...opts, timeoutMs }) : this.runHttp(t, { ...opts, timeoutMs })));
        return { ...r, provider: id, providerName: t.name };
      } catch (e) {
        errors.push(e.message);
        this.emit('ai-log', { provider: id, error: e.message, label: opts.label || '' });
        // 没登录这类错误重试也没用：本次运行内先跳过这个工具（设置里点“测试”可重新检查）
        if (/not logged|log ?in|auth|unauthori[sz]ed|api key|退出码 41|登录/i.test(e.message)) {
          this.tested[id] = { ok: false, at: Date.now(), message: e.message.slice(0, 300) + (t.login ? '。' + t.login : '') };
          this.emit('ai', this.snapshot());
        }
      }
    }
    throw new Error(errors.join('；'));
  }

  async completeJson(opts) {
    const r = await this.complete({ ...opts, json: true });
    return { ...r, data: parseJson(r.text) };
  }

  /** 启动后在后台确认排在最前的工具真能用（装了但没登录的会被跳过），让界面上显示的是实际会用的那个 */
  async verifyActive(max = 3) {
    for (let i = 0; i < max; i++) {
      const id = this.pickOrder()[0];
      if (!id || (this.tested[id] && this.tested[id].ok)) return id || null;
      await this.test(id);
      if (this.tested[id] && this.tested[id].ok) return id;
    }
    return this.pickOrder()[0] || null;
  }

  /** 真发一个很小的请求，确认登录有效 */
  async test(id) {
    if (!this.status) await this.detect();
    const t = byId(id);
    // 先用登录状态命令看一眼：没登录就直接说，不去真调一次（也不会卡到超时）
    const logged = await this.checkLogin(id).catch(() => null);
    if (logged === false) {
      this.tested[id] = { ok: false, at: Date.now(), loggedOut: true, message: '还没登录' + (t.login ? '。' + t.login : '') };
      this.emit('ai', this.snapshot());
      return this.tested[id];
    }
    delete this.tested[id];   // 这次是专门重测它：先清掉旧结论，否则自动选择会绕过它去测别的工具
    try {
      const r = await this.complete({ provider: id, noFallback: true, system: '只回复 JSON。', prompt: '把“暂态稳定”译成英文，回复 {"en":"..."}', json: true, timeoutMs: 120000 });
      const d = parseJson(r.text);
      this.tested[id] = { ok: true, at: Date.now(), ms: r.ms, message: `连通（${(r.ms / 1000).toFixed(1)} 秒）：${d.en || r.text.slice(0, 30)}` };
    } catch (e) {
      this.tested[id] = { ok: false, at: Date.now(), message: e.message.slice(0, 300) + (t.login ? '。' + t.login : '') };
    }
    this.emit('ai', this.snapshot());
    return this.tested[id];
  }

  /** 打开系统终端，运行该工具自己的登录流程（登录始终由工具本身完成，路文不经手凭据） */
  async openLogin(id) {
    if (!this.status) await this.detect();
    const t = byId(id), info = this.status.tools.find(x => x.id === id);
    if (!t || t.kind !== 'cli' || !info || !info.installed) throw new Error('这个工具不需要或无法在终端登录');
    const q = (x) => "'" + String(x).replace(/'/g, "'\\''") + "'";
    // 旧版本没有登录子命令时退回到交互界面（再输入 /login）
    const cmd = t.loginArgs ? `${[q(info.path), ...t.loginArgs].join(' ')} || ${q(info.path)}` : q(info.path);
    if (process.platform === 'darwin') {
      const script = cmd.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      spawn('osascript', ['-e', `tell application "Terminal" to do script "${script}"`, '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'win32') {
      const w = `"${info.path}"`;
      const line = t.loginArgs ? `${w} ${t.loginArgs.join(' ')} || ${w}` : w;
      spawn('cmd.exe', ['/c', 'start', '"路文 登录"', 'cmd.exe', '/k', line], { detached: true, stdio: 'ignore', windowsHide: false, windowsVerbatimArguments: true }).unref();
    } else {
      throw new Error('请在终端里运行：' + cmd);
    }
    return { command: cmd };
  }

  cancelAll() { for (const c of this.children) { try { c.kill('SIGINT'); } catch (_) {} } }
}

module.exports = { AiHub, parseJson, TOOLS, DEFAULT_ORDER };
