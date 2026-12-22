// 已知的本机 AI 工具。新增一个工具 = 在 TOOLS 里加一项，不用改别处。
//
// 两类：
//   kind: 'cli'   命令行工具（Claude Code、Codex、Gemini CLI、Qwen Code…）。
//                 用它们自己的“非交互模式”调用，沿用用户在这些工具里已经登录的账号，
//                 路文不读取、不保存它们的任何登录凭据。
//   kind: 'http'  本机模型服务（Ollama、LM Studio），或用户在设置/环境变量里配了 Key 的 OpenAI 兼容接口。
//
// CLI 的 build(): 返回 { args, stdin, outFile? }；parse(stdout, ctx) 返回最终文本。
// 所有 CLI 都在一个空的临时工作目录里运行，提示词走标准输入，不给它们读写你文件的机会。

const fs = require('fs');
const os = require('os');
const path = require('path');

const home = os.homedir();

// Claude 桌面版自带一份 Claude Code：~/Library/Application Support/Claude/claude-code/<版本>/…/claude
// 用户没单独装 CLI 时也能找到它（取最新版本）。
function desktopClaudeCode() {
  const base = process.platform === 'darwin'
    ? path.join(home, 'Library', 'Application Support', 'Claude', 'claude-code')
    : process.platform === 'win32' ? path.join(process.env.APPDATA || '', 'Claude', 'claude-code') : '';
  if (!base) return [];
  let vers = [];
  try { vers = fs.readdirSync(base).filter(v => /^\d/.test(v)); } catch (_) { return []; }
  const num = (v) => v.split(/[.-]/).map(n => +n || 0);
  vers.sort((a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; });
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  // 实际布局：<版本>/<哈希>/claude.app/Contents/MacOS/claude；也兼容 <版本>/claude、<版本>/bin/claude 等。往下找 5 层。
  const out = [];
  const walk = (dir, depth) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents) if (e.isFile() && e.name === exe) out.push(path.join(dir, e.name));
    if (depth <= 0) return;
    for (const e of ents) if (e.isDirectory() && !/^(node_modules|Resources|Frameworks)$/.test(e.name)) walk(path.join(dir, e.name), depth - 1);
  };
  for (const v of vers) { const before = out.length; walk(path.join(base, v), 5); if (out.length > before) break; }
  return out;
}

// ChatGPT 桌面版（以及单独的 Codex 桌面版）自带一份 Codex CLI，但不放进 PATH：
//   /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex
// 用户没单独装 codex 时也能用上它（沿用 ChatGPT 桌面版里已经登录的账号）。
function desktopCodex() {
  if (process.platform !== 'darwin') return [];
  const out = [];
  for (const dir of ['/Applications', path.join(home, 'Applications')]) {
    for (const app of ['ChatGPT.app', 'Codex.app']) {
      const res = path.join(dir, app, 'Contents', 'Resources');
      out.push(path.join(res, 'codex-cli', 'bin', 'codex'), path.join(res, 'codex'), path.join(res, 'bin', 'codex'));
    }
  }
  return out;
}

// 把 system + user 合成一段（不支持单独 system 参数的 CLI 用）
const joinPrompt = (system, prompt) => (system ? `【要求】\n${system}\n\n【任务】\n${prompt}` : prompt);

// 各 CLI 的 json 输出不太一样：claude → {result}；gemini → {response}；qwen 可能是消息数组
function pickText(out) {
  const s = String(out || '').trim();
  try {
    const j = JSON.parse(s);
    if (Array.isArray(j)) {
      const r = [...j].reverse().find(m => m && (m.type === 'result' || m.result != null));
      if (r) return String(r.result != null ? r.result : r.response || '');
    } else if (j && typeof j === 'object') {
      if (j.is_error) throw new Error(String(j.result || j.error || 'CLI 返回错误'));
      if (j.error && !j.response && !j.result) throw new Error(typeof j.error === 'string' ? j.error : (j.error.message || JSON.stringify(j.error)));
      if (j.result != null) return String(j.result);
      if (j.response != null) return String(j.response);
    }
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    // 不是 JSON：可能是 JSON Lines，取最后一个 result
    const lines = s.split('\n').map(l => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
    const r = lines.reverse().find(m => m.type === 'result' || m.result != null || m.response != null);
    if (r) return String(r.result != null ? r.result : r.response);
  }
  return s;
}

const TOOLS = [
  {
    id: 'claude-code', name: 'Claude Code', vendor: 'Anthropic', kind: 'cli', loginArgs: ['auth', 'login'],
    bins: ['claude'], extraPaths: [path.join(home, '.claude', 'local', 'claude'), path.join(home, '.local', 'bin', 'claude')],
    fallbackPaths: desktopClaudeCode,   // PATH 里没有时，再找 Claude 桌面版自带的那份
    bundledNote: '用的是 Claude 桌面版自带的 Claude Code。',
    login: '点“登录”会在终端里打开 Claude 账号登录（浏览器里点同意即可；桌面版 App 的登录不会共享给它，需要单独登录一次）',
    install: 'https://code.claude.com',
    note: '订阅账号下，非交互调用（claude -p）从“程序化用量”额度里扣，不占聊天额度；额度用完按 API 价计费（需开启 extra usage）。',
    vision: true, web: true,
    build: ({ system, prompt, model, images, web }) => {
      // --tools "" 不给任何工具（不读写文件、不联网）；--strict-mcp-config 不加载你配置的 MCP；不留会话记录。
      // 查期刊信息时（web）只开网页搜索和网页读取两个工具，仍然不能读写文件、不能运行命令
      const common = ['--strict-mcp-config', '--no-session-persistence',
        ...(system ? ['--system-prompt', system] : []), ...(model ? ['--model', model] : []),
        ...(web ? ['--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch', 'WebFetch'] : ['--tools', ''])];
      if (!images || !images.length) return { args: ['-p', '--output-format', 'json', ...common], stdin: prompt };
      // 带图片：用 stream-json 输入，把图片（base64）和文字放进同一条消息；工具仍然全部关闭
      const content = images.map(f => ({ type: 'image', source: { type: 'base64', media_type: /\.png$/i.test(f) ? 'image/png' : 'image/jpeg', data: fs.readFileSync(f).toString('base64') } }));
      content.push({ type: 'text', text: prompt });
      return {
        args: ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...common],
        stdin: JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n',
      };
    },
    parse: (out) => pickText(out),
  },
  {
    id: 'codex', name: 'Codex CLI', vendor: 'OpenAI', kind: 'cli', loginArgs: ['login'],
    bins: ['codex'], extraPaths: [],
    fallbackPaths: desktopCodex,        // PATH 里没有时，用 ChatGPT 桌面版自带的那份
    bundledNote: '用的是 ChatGPT 桌面版自带的 Codex。',
    // 本地查登录状态（不发请求、不耗额度）：没登录就直接跳过，不用等超时
    statusArgs: ['login', 'status'], loggedInRe: /logged in/i, loggedOutRe: /not logged in|logged out/i,
    login: '点“登录”会在终端里打开 Codex 登录，用 ChatGPT 账号登录',
    install: 'https://developers.openai.com/codex/cli',
    note: 'codex exec 沿用 ChatGPT 登录，按你的 ChatGPT 套餐计入 Codex 用量。',
    vision: true, web: true,
    build: ({ system, prompt, model, tmp, images, web }) => {
      const outFile = path.join(tmp, 'codex-last-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.txt');
      return {
        // --ephemeral 不留会话记录；--ignore-user-config / --ignore-rules 不加载你的 config.toml（MCP、插件等）和规则文件，
        // 登录仍沿用 ~/.codex；推理强度调低：翻译、抽取这类任务够用，速度快、额度省（实测一次小请求 token 少一半以上）
        args: ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--ephemeral', '--ignore-user-config', '--ignore-rules',
          '-c', `model_reasoning_effort="${web ? 'medium' : 'low'}"`,
          '-o', outFile, ...(model ? ['-m', model] : []),
          ...(web ? ['-c', 'web_search="live"'] : []),
          ...(images || []).flatMap(f => ['-i', f]), '-'],
        stdin: joinPrompt(system, prompt),
        outFile,
      };
    },
    parse: (out, ctx) => {
      if (ctx.outFile && fs.existsSync(ctx.outFile)) {
        const t = fs.readFileSync(ctx.outFile, 'utf8');
        try { fs.rmSync(ctx.outFile); } catch (_) {}
        return t;
      }
      return String(out || '');
    },
  },
  {
    id: 'gemini', name: 'Gemini CLI', vendor: 'Google', kind: 'cli',
    bins: ['gemini'], extraPaths: [],
    login: '点“登录”在终端里打开 Gemini CLI，选 Login with Google（有免费额度）',
    install: 'https://geminicli.com',
    note: '用 Google 账号登录有免费额度。',
    build: ({ system, prompt, model }) => ({
      args: ['-p', '请严格按照标准输入中的【要求】完成【任务】，只输出结果。', '--output-format', 'json', ...(model ? ['-m', model] : [])],
      stdin: joinPrompt(system, prompt),
    }),
    parse: (out) => pickText(out),
  },
  {
    id: 'qwen-code', name: 'Qwen Code', vendor: '阿里通义', kind: 'cli',
    bins: ['qwen'], extraPaths: [],
    login: '点“登录”在终端里打开 Qwen Code，按提示用 Qwen 账号登录',
    install: 'https://qwenlm.github.io/qwen-code-docs/',
    note: '用通义账号登录有免费额度。',
    build: ({ system, prompt, model }) => ({
      args: ['-p', '请严格按照标准输入中的【要求】完成【任务】，只输出结果。', '--output-format', 'json', ...(model ? ['-m', model] : [])],
      stdin: joinPrompt(system, prompt),
    }),
    parse: (out) => pickText(out),
  },
  // ---- 本机模型服务（不联网）
  {
    id: 'ollama', name: 'Ollama 本机模型', vendor: '本机', kind: 'http', local: true, bins: ['ollama'],
    probe: 'http://127.0.0.1:11434/api/tags', base: 'http://127.0.0.1:11434/v1',
    models: (j) => (j.models || []).map(m => m.name),
    install: 'https://ollama.com',
    note: '完全离线。小模型（4B 左右）翻译质量和 JSON 稳定性一般；16 GB 内存建议 qwen3:14b 一类的模型。',
  },
  {
    id: 'lmstudio', name: 'LM Studio 本机模型', vendor: '本机', kind: 'http', local: true, bins: ['lms'],
    probe: 'http://127.0.0.1:1234/v1/models', base: 'http://127.0.0.1:1234/v1',
    models: (j) => (j.data || []).map(m => m.id),
    install: 'https://lmstudio.ai',
    note: '完全离线。需要在 LM Studio 里打开 Local Server。',
  },
  // ---- 有 Key 的云端接口（设置里填，或已在环境变量里配好）
  { id: 'deepseek-api', name: 'DeepSeek API', vendor: 'DeepSeek', kind: 'http', keySetting: 'deepseekKey', env: ['DEEPSEEK_API_KEY'], base: 'https://api.deepseek.com/v1', modelSetting: 'deepseekModel', note: 'DeepSeek 没有能用网页账号登录的官方命令行工具，只能用 API Key（价格很低）。' },
  { id: 'zhipu-api', name: '智谱 GLM API', vendor: '智谱', kind: 'http', keySetting: 'zhipuKey', env: ['ZHIPUAI_API_KEY', 'ZHIPU_API_KEY'], base: 'https://open.bigmodel.cn/api/paas/v4', modelSetting: 'zhipuModel' },
  { id: 'qwen-api', name: '通义千问 API', vendor: '阿里云百炼', kind: 'http', keySetting: 'qwenKey', env: ['DASHSCOPE_API_KEY'], baseSetting: 'qwenBase', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', modelSetting: 'qwenModel' },
];

// 自动选择时的优先顺序：账号登录的 CLI → 有 Key 的接口 → 本机模型
const DEFAULT_ORDER = ['claude-code', 'codex', 'gemini', 'qwen-code', 'deepseek-api', 'qwen-api', 'zhipu-api', 'ollama', 'lmstudio'];

const byId = (id) => TOOLS.find(t => t.id === id);

module.exports = { TOOLS, DEFAULT_ORDER, byId, pickText, joinPrompt };
