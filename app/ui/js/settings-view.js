// 设置页
import { api } from './api.js';
import { state, refresh } from './store.js';
import { esc, toast } from './util.js';
import { aiSectionHtml, bindAiSection } from './ai-ui.js';

const ENGINES = [
  ['ai', 'AI 流程 · 本机已登录的 AI 工具（Claude Code / Codex / Gemini CLI …，不用另买 API）'],
  ['zhipu', '智谱 GLM（GLM-4-Flash 免费，需 Key）'],
  ['google-free', 'Google 免费接口（无需 Key，适合日常）'],
  ['deepl', 'DeepL（需 Key，Free 版每月 50 万字符）'],
  ['google', 'Google Cloud 翻译（需 Key）'],
  ['claude', 'Claude 大模型意译（需 Key，最贴近学术中文）'],
  ['deepseek', 'DeepSeek（需 Key，便宜，中文好）'],
  ['qwen', '通义千问 · 阿里云百炼（需 Key）'],
  ['local', '本机大模型 · Ollama / LM Studio（不联网）'],
  ['custom', '自定义 OpenAI 兼容接口'],
  ['none', '不翻译（只看英文和图表）'],
];
const opt = (list, v) => list.map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('');

export function settingsToolbar() { return '<h1>设置</h1><span class="spacer"></span>'; }

export function renderSettings(view) {
  const s = state.settings;
  view.innerHTML = `<div class="settings">
  <h2>设置</h2><div class="muted">修改后自动保存。API Key 只保存在本机。</div>

  ${aiSectionHtml()}

  <section><h3>文献库</h3>
    <div class="field"><label>文献库文件夹（每篇论文一个子文件夹：PDF、图片、中英版 HTML）</label>
      <div class="inline"><input type="text" id="sLib" value="${esc(state.libraryDir)}"><button class="btn" id="sLibPick">选择…</button></div>
      <div class="help">换到另一个文件夹会打开那里的文献库；原来的文件不会被移动。</div></div>
  </section>

  <section><h3>翻译</h3>
    <div class="grid2">
      <div class="field"><label>默认（快速生成）</label><select data-k="engine">${opt(ENGINES, s.engine)}</select></div>
      <div class="field"><label>重要论文（精翻）</label><select data-k="importantEngine">${opt(ENGINES, s.importantEngine)}</select></div>
    </div>
    <div class="field"><label>DeepL API Key</label><input type="password" data-k="deeplKey" value="${esc(s.deeplKey)}" placeholder="xxxxxxxx-xxxx-…:fx"><div class="help">在 deepl.com/pro-api 注册，Free 版 Key 以 :fx 结尾。</div></div>
    <div class="field"><label>Google Cloud Translation API Key</label><input type="password" data-k="googleKey" value="${esc(s.googleKey)}"></div>
    <div class="field"><label>Anthropic API Key（Claude）</label><input type="password" data-k="anthropicKey" value="${esc(s.anthropicKey)}" placeholder="sk-ant-…"><div class="help">在 console.anthropic.com 创建。一篇 10 页左右的论文用 Claude Opus 5.5 大约花费 0.3–0.6 美元。</div></div>
    <div class="grid2">
      <div class="field"><label>Claude 模型</label><select data-k="claudeModel">${opt([['claude-opus-5-5', 'Claude Opus 5.5（质量最好）'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5（便宜一半）'], ['claude-haiku-5-5', 'Claude Haiku 5.5（最便宜）']], s.claudeModel)}</select></div>
      <div class="field"><label>思考强度</label><select data-k="claudeEffort">${opt([['low', '低（快）'], ['medium', '中（推荐）'], ['high', '高']], s.claudeEffort)}</select></div>
    </div>
    <div class="grid2">
      <div class="field"><label>智谱 API Key</label><input type="password" data-k="zhipuKey" value="${esc(s.zhipuKey)}" placeholder="xxxxxxxx.xxxxxxxx"></div>
      <div class="field"><label>智谱模型</label><input type="text" data-k="zhipuModel" value="${esc(s.zhipuModel)}"></div>
    </div>
    <div class="help">在 open.bigmodel.cn 注册 → API Keys 创建。GLM-4-Flash 免费但限速（约每分钟 5 次），一篇论文翻译约需 5–15 分钟；想快可换 DeepSeek 或千问。</div>
    <details class="field"><summary>DeepSeek / 通义千问 / 本机大模型 / 自定义接口</summary>
      <div class="grid2">
        <div class="field"><label>DeepSeek API Key</label><input type="password" data-k="deepseekKey" value="${esc(s.deepseekKey)}" placeholder="sk-…"></div>
        <div class="field"><label>DeepSeek 模型</label><input type="text" data-k="deepseekModel" value="${esc(s.deepseekModel)}"></div>
      </div>
      <div class="help">在 platform.deepseek.com 创建 Key。模型名以官方文档为准。</div>
      <div class="grid2">
        <div class="field"><label>通义千问 API Key（百炼）</label><input type="password" data-k="qwenKey" value="${esc(s.qwenKey)}" placeholder="sk-…"></div>
        <div class="field"><label>千问模型</label><input type="text" data-k="qwenModel" value="${esc(s.qwenModel)}"></div>
      </div>
      <div class="field"><label>千问接口地址</label><input type="text" data-k="qwenBase" value="${esc(s.qwenBase)}"><div class="help">在阿里云百炼控制台创建 Key；默认是北京地域的 OpenAI 兼容地址。</div></div>
      <div class="grid2">
        <div class="field"><label>本机模型接口</label><input type="text" data-k="localBase" value="${esc(s.localBase)}"></div>
        <div class="field"><label>本机模型名</label><input type="text" data-k="localModel" value="${esc(s.localModel)}"></div>
      </div>
      <div class="help">Ollama 默认 http://127.0.0.1:11434/v1（先运行 ollama pull ${esc(s.localModel || 'qwen3:14b')}）；LM Studio 默认 http://127.0.0.1:1234/v1。完全离线，速度取决于内存和模型大小。</div>
      <div class="grid2">
        <div class="field"><label>自定义接口地址</label><input type="text" data-k="customBase" value="${esc(s.customBase)}" placeholder="https://…/v1"></div>
        <div class="field"><label>自定义模型名</label><input type="text" data-k="customModel" value="${esc(s.customModel)}"></div>
      </div>
      <div class="field"><label>自定义接口 Key</label><input type="password" data-k="customKey" value="${esc(s.customKey)}"></div>
    </details>
    <label class="check"><input type="checkbox" data-k="translateAbstractOnImport" ${s.translateAbstractOnImport ? 'checked' : ''}> 导入时自动翻译标题和摘要（卡片背面显示）</label>
  </section>

  <section><h3>期刊指标</h3>
    <div class="field"><label>easyScholar SecretKey</label><input type="password" data-k="easyScholarKey" value="${esc(s.easyScholarKey)}">
      <div class="help">登录 easyscholar.cc → 个人中心 → 开放接口，复制 SecretKey。填了 Key 以 easyScholar 为准；没填或它没查到，导入时让强模型（Claude Code / Codex）联网查影响因子、JCR/中科院分区、Top、SCIE/EI，每一项都要有网页来源，没来源的不显示（鼠标停在徽章上可看来源）。已有论文可右键“联网查期刊信息”，也可以在“编辑信息”里手动填写。</div></div>
    <div class="row"><button class="btn" id="refreshJournals">核对库里所有期刊信息</button> <label class="check" style="display:inline-flex;margin:0 0 0 8px"><input type="checkbox" id="refreshAll"> 已核实过的也重查</label></div>
    <div class="help" id="refreshMsg">默认只重查还没核实过的（没有 easyScholar 或网页来源的，例如早先凭印象填的）；手动填写的保留不动。每本期刊一次联网查询。</div>
  </section>

  <section><h3>生成的阅读页</h3>
    <div class="field"><label>课程信息（显示在页面顶部）</label><input type="text" data-k="courseInfo" value="${esc(s.courseInfo)}"></div>
  </section>

  <section><h3>PDF 解析引擎</h3>
    <div class="field"><select data-k="parser">${opt([['pymupdf', 'PyMuPDF 规则解析（快，公式和表格用截图）'], ['mineru', 'MinerU 本地模型解析（公式转 MathML、表格可翻译、图片按版面裁切）']], s.parser)}</select></div>
    <div class="field"><label>MinerU 所在 Python（留空用 ~/.litreader/mineru-env）</label><input type="text" data-k="mineruPython" value="${esc(s.mineruPython)}" placeholder="~/.litreader/mineru-env/bin/python"></div>
    <div class="help">MinerU 解析失败时会自动退回 PyMuPDF。改了解析引擎后，对已有论文点“重新生成”并勾选“重新解析”才会生效。</div>
  </section>

  <section><h3>批注（预留）</h3>
    <div class="muted">双栏批注的自动生成接口已预留（app/lib/annotate.js），暂未启用。已有的人工双栏批注版照常可在阅读器“批注”模式查看。</div>
  </section>

  <section><h3>PDF 解析环境（Python + PyMuPDF）</h3>
    <div id="pyStatus" class="muted">检测中…</div>
    <div class="field"><label>Python 路径（留空自动查找）</label><input type="text" data-k="pythonPath" value="${esc(s.pythonPath)}" placeholder="/opt/homebrew/bin/python3"></div>
    <button class="btn" id="pyInstall">安装 / 修复依赖</button>
    <pre id="pyLog" hidden></pre>
  </section>

  <section><h3>外观</h3>
    <div class="field"><select data-k="theme">${opt([['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']], s.theme)}</select></div>
  </section>
  <p class="muted" style="font-size:12px">路文 Luwen v0.3 · 个人和非商业使用免费，商用需授权（PolyForm Noncommercial 1.0.0）</p>
  </div>`;

  bindInputs(view);
  const rerenderAi = () => {
    const sec = view.querySelector('#sec-ai'); if (!sec) return;
    sec.outerHTML = aiSectionHtml();
    const ns = view.querySelector('#sec-ai');
    bindInputs(ns); bindAiSection(ns, rerenderAi);
  };
  bindAiSection(view.querySelector('#sec-ai'), rerenderAi);
  if (curAiListener) document.removeEventListener('ai-status', curAiListener);
  curAiListener = () => { if (view.querySelector('#sec-ai')) rerenderAi(); };
  document.addEventListener('ai-status', curAiListener);
  if (state.route.id === 'ai') setTimeout(() => view.querySelector('#sec-ai').scrollIntoView({ block: 'start' }), 0);

  const lib = view.querySelector('#sLib');
  const setLib = async (dir) => { if (!dir) return; await api.updateSettings({ libraryDir: dir }); await refresh(); toast('已切换文献库'); };
  lib.addEventListener('change', () => setLib(lib.value.trim()));
  view.querySelector('#sLibPick').onclick = async () => { const d = await api.chooseLibraryDir(); if (d) { lib.value = d; setLib(d); } };
  view.querySelector('#pyInstall').onclick = async () => {
    const log = view.querySelector('#pyLog'); log.hidden = false; log.textContent = '开始安装…\n';
    const off = api.on('pylog', (l) => { log.textContent += l + '\n'; log.scrollTop = 1e9; });
    try { const r = await api.installPython(); log.textContent += '\n' + r.message; toast(r.ready ? '依赖已就绪' : r.message, { error: !r.ready }); }
    catch (e) { log.textContent += '\n失败：' + e.message; toast(e.message, { error: true }); }
    off && off(); checkPython(view);
  };
  checkPython(view);
  const rj = view.querySelector('#refreshJournals');
  if (rj) rj.onclick = async () => {
    const msg = view.querySelector('#refreshMsg');
    rj.disabled = true; rj.textContent = '核对中…';
    const off = api.on('job', (j) => { if (j && j.stage === 'journals') msg.textContent = j.message; });
    try {
      const r = await api.refreshJournals({ all: view.querySelector('#refreshAll').checked });
      msg.textContent = r.total ? `核对了 ${r.total} 本期刊：更新 ${r.updated} 本${r.failed.length ? `；没查到有来源的：${r.failed.join('、')}` : ''}` : '所有期刊都已核实过';
      toast('期刊信息核对完成');
    } catch (e) { toast(e.message, { error: true }); }
    off && off(); rj.disabled = false; rj.textContent = '核对库里所有期刊信息';
  };
}

let curAiListener = null;
function bindInputs(root) {
  root.querySelectorAll('[data-k]').forEach(inp => {
    inp.addEventListener('change', async () => {
      const v = inp.type === 'checkbox' ? inp.checked : inp.value.trim();
      await api.updateSettings({ [inp.dataset.k]: v });
      state.settings[inp.dataset.k] = v;
      toast('已保存');
      if (inp.dataset.k === 'theme') import('./reader.js').then(m => m.applyTheme());
      if (inp.dataset.k === 'pythonPath') checkPython(document);
      if (inp.dataset.k === 'aiProvider') { state.ai = await api.aiStatus(); document.dispatchEvent(new CustomEvent('ai-status')); }
    });
  });
}

async function checkPython(view) {
  const el = view.querySelector('#pyStatus');
  try {
    const r = await api.pythonStatus();
    el.innerHTML = (r.ready ? '✅ ' : '⚠️ ') + esc(r.message);
  } catch (e) { el.textContent = e.message; }
}
