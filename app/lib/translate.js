// 翻译引擎。统一接口：translate(texts: string[], opts) → Promise<string[]>（顺序与输入一致）
//
//   google-free  Google 网页版免费接口：不用 Key，适合试用；量大可能被限流
//   google       Google Cloud Translation v2：需 API Key
//   deepl        DeepL API：需 Key（Free 版 Key 以 :fx 结尾，自动走 api-free 域名）
//   claude       Claude（Anthropic API）：需 Key，学术意译质量最好，适合重要论文
//   zhipu        智谱 GLM（OpenAI 兼容接口）：需 Key，GLM-4-Flash 免费（限速约 5 次/分钟）
//   deepseek     DeepSeek（OpenAI 兼容接口）：需 Key，便宜，中文好
//   qwen         通义千问（阿里云百炼 OpenAI 兼容接口）：需 Key
//   local        本机大模型（Ollama / LM Studio 的 OpenAI 兼容接口）：不联网、不要 Key
//   custom       任意 OpenAI 兼容接口（自填地址、Key、模型）
//   ai           本机已登录的 AI 工具（Claude Code / Codex / Gemini CLI / Qwen Code / Ollama…），见 lib/ai/
//   none         不翻译（中文处显示英文原文），用来只看排版
//
// 公式保护：送去翻译前把 $…$ 行内公式换成 ⟦0⟧ ⟦1⟧ 占位符，译完再换回，任何引擎都不会改动公式。
//
// 新增引擎：在 ENGINES 里加一个函数即可。

const STYLE_RULES = `你是电力系统与机器学习领域的学术翻译。把英文论文片段译成中文学术论文风格的简体中文：
- 意译为主，读起来像中文学术论文；不逐字直译，语序按中文习惯重排，长句可拆。
- 一段英文对应一段中文，不增不减信息，不加译者评论。
- 术语首次出现写“中文（英文缩写）”，如“暂态稳定评估（TSA）”；之后可直接用缩写。全篇术语前后一致。
- 通行缩写、模型名（LSTM、GNN、Transformer 等）、变量名、数值、单位、文献编号 [5] 保持原样。
- 数字、百分比、表号、图号、式号必须与原文一致。
- 全角标点；中英文、数字之间留半角空格。
- 常用译法：transient stability 暂态稳定；contingency 预想事故/故障；operating condition 运行工况；post-fault 故障后；fault clearing 故障切除；rotor angle 功角；damping 阻尼；penetration 渗透率；robustness 鲁棒性；ablation 消融；baseline 基线；zero-shot 零样本；fine-tune 微调。
- 小节标题保留原编号（如 “A. 问题设定”）；图注写成“图 N：…”，表题写成“表 N　…”。`;

// 中英文之间加空格
function pangu(s) {
  return String(s || '')
    .replace(/([一-鿿])([A-Za-z0-9\[(⟦])/g, '$1 $2')
    .replace(/([A-Za-z0-9\])%⟧])([一-鿿])/g, '$1 $2');
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  });
  await Promise.all(workers);
  return out;
}

function chunks(arr, size, maxChars) {
  const out = []; let cur = []; let len = 0;
  for (const x of arr) {
    if (cur.length && (cur.length >= size || len + x.length > maxChars)) { out.push(cur); cur = []; len = 0; }
    cur.push(x); len += x.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

async function withRetry(fn, tries = 3) {
  let e;
  for (let k = 0; k < tries; k++) {
    try { return await fn(); } catch (err) { e = err; await new Promise(r => setTimeout(r, 1500 * (k + 1))); }
  }
  throw e;
}

// ---------------------------------------------------------------- Google 免费
async function googleFree(texts, opts) {
  return pool(texts, 3, (t) => withRetry(async () => {
    const body = new URLSearchParams({ q: t });
    const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t', {
      method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw new Error('Google 免费接口 ' + r.status + '（可能被限流，稍后再试或改用 DeepL/Claude）');
    const j = await r.json();
    opts.onProgress && opts.onProgress(1);
    return (j[0] || []).map(x => x[0]).join('');
  }));
}

// ---------------------------------------------------------------- Google Cloud
async function google(texts, opts) {
  if (!opts.settings.googleKey) throw new Error('请先在设置里填 Google Cloud Translation API Key');
  const out = [];
  for (const group of chunks(texts, 50, 25000)) {
    const res = await withRetry(async () => {
      const r = await fetch('https://translation.googleapis.com/language/translate/v2?key=' + encodeURIComponent(opts.settings.googleKey), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: group, source: 'en', target: 'zh-CN', format: 'text' }),
        signal: AbortSignal.timeout(60000),
      });
      const j = await r.json();
      if (!r.ok) throw new Error('Google 翻译出错：' + ((j.error && j.error.message) || r.status));
      return j.data.translations.map(x => x.translatedText);
    });
    out.push(...res);
    opts.onProgress && opts.onProgress(group.length);
  }
  return out;
}

// ---------------------------------------------------------------- DeepL
async function deepl(texts, opts) {
  const key = opts.settings.deeplKey;
  if (!key) throw new Error('请先在设置里填 DeepL API Key');
  const host = key.trim().endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const out = [];
  for (const group of chunks(texts, 40, 60000)) {
    const res = await withRetry(async () => {
      const r = await fetch(host + '/v2/translate', {
        method: 'POST',
        headers: { 'Authorization': 'DeepL-Auth-Key ' + key.trim(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: group, source_lang: 'EN', target_lang: 'ZH-HANS', formality: 'prefer_more' }),
        signal: AbortSignal.timeout(90000),
      });
      if (r.status === 456) throw new Error('DeepL 本月额度已用完');
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error('DeepL 出错：' + (j.message || r.status));
      return j.translations.map(x => x.text);
    });
    out.push(...res);
    opts.onProgress && opts.onProgress(group.length);
  }
  return out;
}

// ---------------------------------------------------------------- Claude
async function claude(texts, opts) {
  const s = opts.settings;
  if (!s.anthropicKey) throw new Error('请先在设置里填 Anthropic API Key');
  const Anthropic = require('@anthropic-ai/sdk');
  const AnthropicClass = Anthropic.default || Anthropic;
  const client = new AnthropicClass({ apiKey: s.anthropicKey });
  const system = STYLE_RULES + (opts.context ? `\n\n论文：${opts.context}` : '');
  const schema = {
    type: 'object',
    properties: { zh: { type: 'array', items: { type: 'string' } } },
    required: ['zh'],
    additionalProperties: false,
  };
  const groups = chunks(texts, 20, 14000);
  const results = await pool(groups, 3, (group) => withRetry(async () => {
    const user = '把下面 JSON 数组中的每一项译成中文，按相同顺序返回同样长度的数组（字段 zh）。\n\n' +
      JSON.stringify(group);
    const stream = client.beta.messages.stream({
      model: s.claudeModel || 'claude-opus-5-5',
      max_tokens: 64000,
      system,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: s.claudeEffort || 'medium', format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: user }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Claude 拒绝了这段内容');
    if (msg.stop_reason === 'max_tokens') throw new Error('Claude 输出被截断');
    const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
    const arr = JSON.parse(text).zh;
    if (!Array.isArray(arr) || arr.length !== group.length) throw new Error('Claude 返回条数不对');
    opts.onProgress && opts.onProgress(group.length);
    return arr;
  }, 2));
  return results.flat();
}

// ---------------------------------------------------------------- OpenAI 兼容（DeepSeek / 千问 / 本地 / 自定义）
const OPENAI_PRESETS = {
  zhipu: { name: '智谱 GLM', base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', keyField: 'zhipuKey', baseField: '', modelField: 'zhipuModel', slow: true },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com', model: 'deepseek-flash', keyField: 'deepseekKey', baseField: '', modelField: 'deepseekModel' },
  qwen: { name: '通义千问', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', keyField: 'qwenKey', baseField: 'qwenBase', modelField: 'qwenModel' },
  local: { name: '本机大模型', base: 'http://127.0.0.1:11434/v1', model: 'qwen3:14b', keyField: '', baseField: 'localBase', modelField: 'localModel', local: true },
  custom: { name: '自定义接口', base: '', model: '', keyField: 'customKey', baseField: 'customBase', modelField: 'customModel' },
};

/** 从模型回复里取出 JSON（容忍 ```json 包裹、前后废话、<think> 段） */
function parseJsonReply(text) {
  let t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('模型没有返回 JSON');
  return JSON.parse(t.slice(a, b + 1));
}

function openaiCompat(preset) {
  return async (texts, opts) => {
    const s = opts.settings;
    const P = OPENAI_PRESETS[preset];
    const key = P.keyField ? String(s[P.keyField] || '').trim() : '';
    const base = String((P.baseField && s[P.baseField]) || P.base).replace(/\/+$/, '');
    const model = (P.modelField && s[P.modelField]) || P.model;
    if (P.keyField && !key && !P.local) throw new Error(`请先在设置里填 ${P.name} 的 API Key`);
    if (!base || !model) throw new Error(`请先在设置里填 ${P.name} 的接口地址和模型名`);
    const system = STYLE_RULES + '\n- 形如 ⟦0⟧、⟦1⟧ 的占位符是公式，原样保留在译文对应位置，不得删改。' +
      (opts.context ? `\n\n论文：${opts.context}` : '');
    const groups = chunks(texts, P.local ? 6 : P.slow ? 25 : 15, P.local ? 4000 : P.slow ? 12000 : 9000);
    const results = await pool(groups, (P.local || P.slow) ? 1 : 3, (group) => withRetry(async () => {
      const user = '把下面 JSON 数组中的每一项译成中文。只输出一个 JSON 对象 {"zh": [...]}，数组与输入等长、顺序一致，不要输出其它文字。\n\n' +
        JSON.stringify(group);
      const body = { model, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
      if (P.local) body.think = false;            // Ollama：关掉 Qwen3 的思考段，快很多
      const r = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(P.local ? 600000 : 180000),
      }).catch(e => { throw new Error(P.local ? `连不上本机模型（${base}）。请确认 Ollama 或 LM Studio 已启动并下载了 ${model}` : `${P.name} 连接失败：${e.message}`); });
      if (r.status === 429) { await new Promise(res => setTimeout(res, 15000)); throw new Error(`${P.name} 限流，稍后重试`); }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${P.name} 出错：` + ((j.error && (j.error.message || j.error)) || r.status));
      const arr = parseJsonReply(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content).zh;
      if (!Array.isArray(arr) || arr.length !== group.length) throw new Error(`${P.name} 返回条数不对`);
      opts.onProgress && opts.onProgress(group.length);
      return arr.map(String);
    }, P.slow ? 4 : 2));
    return results.flat();
  };
}

async function none(texts) { return texts.slice(); }

// ---------------------------------------------------------------- 本机 AI 工具（Claude Code / Codex / Gemini CLI …）
// opts.ai = AiHub；opts.glossary = 术语表；opts.provider = 指定工具（不指定按优先级自动选）
async function ai(texts, opts) {
  if (!opts.ai) throw new Error('AI 模块未初始化');
  const { translateTexts } = require('./ai/workflow');
  return translateTexts(opts.ai, texts, { glossary: opts.glossary, context: opts.context, provider: opts.provider, onProgress: opts.onProgress, onInfo: opts.onInfo });
}

// ---------------------------------------------------------------- 公式占位
const RE_INLINE_MATH = /\$(?:[^$\\]|\\.)+?\$/g;
function protectMath(t) {
  const math = [];
  const text = String(t).replace(RE_INLINE_MATH, (m) => `⟦${math.push(m) - 1}⟧`);
  return { text, math };
}
function restoreMath(zh, math) {
  const used = new Set();
  let out = String(zh).replace(/⟦\s*(\d+)\s*⟧/g, (m, k) => { used.add(+k); return math[+k] != null ? math[+k] : m; });
  const lost = math.filter((_, k) => !used.has(k));
  if (lost.length) out += '（' + lost.join('，') + '）';   // 模型弄丢的公式补在句末，至少不丢信息
  return out;
}

const ENGINES = {
  'google-free': googleFree, google, deepl, claude,
  zhipu: openaiCompat('zhipu'), deepseek: openaiCompat('deepseek'), qwen: openaiCompat('qwen'), local: openaiCompat('local'), custom: openaiCompat('custom'),
  ai, none,
};
const ENGINE_NAMES = {
  'google-free': 'Google 免费接口（无需 Key）',
  google: 'Google Cloud 翻译',
  deepl: 'DeepL',
  claude: 'Claude（大模型意译）',
  zhipu: '智谱 GLM',
  deepseek: 'DeepSeek',
  qwen: '通义千问',
  local: '本机大模型（Ollama / LM Studio）',
  custom: '自定义 OpenAI 兼容接口',
  ai: 'AI 流程（本机 AI 工具）',
  none: '不翻译',
};

async function translate(texts, opts) {
  const fn = ENGINES[opts.engine];
  if (!fn) throw new Error('未知翻译引擎：' + opts.engine);
  if (!texts.length) return [];
  if (opts.engine === 'none') return texts.slice();
  const prot = texts.map(protectMath);
  const out = await fn(prot.map(p => p.text), opts);
  return out.map((x, k) => restoreMath(pangu(x), prot[k].math));
}

module.exports = { translate, ENGINE_NAMES, OPENAI_PRESETS, STYLE_RULES, pangu, protectMath, restoreMath, parseJsonReply };
