// 本机 AI 工具的界面部分：侧边栏状态点、首次检测到时的提示、设置页里的“AI 工具”一节。
import { api } from './api.js';
import { state, go } from './store.js';
import { esc, modal, toast } from './util.js';

const $ = (id) => document.getElementById(id);

export function aiTools() { return (state.ai && state.ai.tools) || []; }
export function activeTool() { const a = state.ai && state.ai.active; return aiTools().find(t => t.id === a) || null; }

export function renderAiChip() {
  const chip = $('aiChip');
  if (!chip) return;
  const a = activeTool();
  const detecting = !state.ai || state.ai.detecting;
  chip.classList.toggle('ok', !!a);
  chip.classList.toggle('none', !a && !detecting);
  chip.querySelector('.name').textContent = detecting ? 'AI：检测中…' : a ? `AI：${a.name}` : 'AI：未检测到';
  chip.onclick = () => go({ view: 'settings', id: 'ai' });
}

// ---------------------------------------------------------------- 首次打开：接入你自己的 AI
// 第一次打开（或还没完成设置时）每次启动都会出现；“稍后设置”只关掉这一次。
let wizardOpen = false, skippedThisSession = false;

export function maybeOnboardAi(force) {
  const s = state.settings;
  if (!s || wizardOpen) return;
  if (!force && (s.aiSetupDone || skippedThisSession)) return;
  if (!state.ai || state.ai.detecting) return;   // 等探测完
  openAiSetup();
}

function rowHtml(t) {
  const ok = t.test && t.test.ok, bad = t.test && t.test.ok === false;
  let st, act = '';
  if (ok) st = `<span class="ok">✓ 可以用</span>`;
  else if (bad) st = `<span class="err">✕ ${esc(t.test.message.slice(0, 120))}</span>`;
  else if (t.installed) st = t.kind === 'cli' ? `已安装 ${esc(t.version || '')}，还没确认登录` : t.local ? `运行中 · ${t.models.length} 个模型` : '已填 Key';
  else st = `<span class="muted">${t.kind === 'cli' ? '没装' : t.local ? '没在运行（或没装）' : '没填 Key'}</span>`;
  if (t.installed) act += `<button class="btn" data-wtest="${t.id}">${ok ? '再测一次' : '测试'}</button>`;
  if (t.installed && t.kind === 'cli' && !ok) act += `<button class="btn primary" data-wlogin="${t.id}">登录</button>`;
  let extra = '';
  if (t.kind === 'http' && !t.local) {
    extra = `<div class="w-key"><input type="password" placeholder="粘贴 ${esc(t.name)} 的 Key" data-wkey="${t.id}" data-setting="${esc(t.keySetting || '')}"><button class="btn" data-wsave="${t.id}">保存并测试</button></div>`;
  } else if (!t.installed && t.install) {
    extra = `<div class="muted w-inst">安装：<code>${esc(t.install)}</code></div>`;
  }
  return `<div class="w-row${ok ? ' good' : ''}${t.installed ? '' : ' off'}"><div class="w-n"><b>${esc(t.name)}</b><div class="muted">${t.kind === 'cli' ? esc(t.vendor) + ' · 用你自己的账号登录' : t.local ? '本机模型，不联网、免费' : esc(t.vendor) + ' · API Key'}</div></div>
    <div class="w-st">${st}${extra}</div><div class="w-act">${act}</div></div>`;
}

function wizardHtml() {
  const tools = aiTools();
  const okOne = tools.find(t => t.test && t.test.ok);
  const order = (t) => (t.test && t.test.ok ? 0 : t.installed ? 1 : 2);
  // 主推“账号登录”的本机工具（Claude Code / Codex …）和本机模型；API Key 收进高级选项
  const main = [...tools].filter(t => t.kind === 'cli' || t.local).sort((a, b) => order(a) - order(b));
  const keyed = tools.filter(t => !(t.kind === 'cli' || t.local));
  const keyOpen = keyed.some(t => t.installed);
  return `<div class="w-card">
    <h2>先接入你自己的 AI</h2>
    <p class="w-lead">不用 API Key。只要电脑上有 Claude（含 Claude 桌面版自带的 Claude Code）或 Codex，路文 就直接借用它们，用你自己的账号和订阅额度。下面是在你电脑上找到的：点“登录”用账号登一次，再点“测试”，变成 <span class="ok">✓ 可以用</span> 就好了。</p>
    <div class="w-list">${main.map(rowHtml).join('')}</div>
    <p class="muted w-tip">推荐 Claude Code 或 Codex（翻译、批注质量最好）。没有这两个也可以装 Ollama 用本机模型（免费，质量一般）。路文 不读取、不保存这些工具的登录信息。</p>
    ${keyed.length ? `<details class="w-adv"${keyOpen ? ' open' : ''}><summary>高级：用 API Key（DeepSeek / 智谱 / 千问等，需另外付费，一般用不到）</summary><div class="w-list">${keyed.map(rowHtml).join('')}</div></details>` : ''}
    <div class="w-foot"><button class="btn" id="wRedetect">重新检测</button><span class="spacer"></span>
      <button class="btn" id="wLater">稍后设置</button>
      <button class="btn primary" id="wDone" ${okOne ? '' : 'disabled title="先让至少一个变成 ✓ 可以用"'}>${okOne ? `完成，用 ${esc(okOne.name)}` : '完成'}</button></div>
  </div>`;
}

function openAiSetup() {
  wizardOpen = true;
  let box = document.getElementById('aiSetup');
  if (!box) { box = document.createElement('div'); box.id = 'aiSetup'; box.className = 'w-bg'; document.body.appendChild(box); }
  const draw = () => { box.innerHTML = wizardHtml(); bind(); };
  const refresh = async () => { try { state.ai = await api.aiStatus(); } catch (_) {} draw(); renderAiChip(); };
  const close = () => { wizardOpen = false; box.remove(); document.removeEventListener('ai-status', onStatus); };
  const onStatus = () => draw();
  document.addEventListener('ai-status', onStatus);
  const test = async (id, btn) => {
    if (btn) { btn.disabled = true; btn.textContent = '测试中…'; }
    try { await api.aiTest(id); } catch (e) { toast(e.message, { error: true }); }
    await refresh();
  };
  // 点了“登录”后每 5 秒悄悄测一次，登好了自动变 ✓（最多 3 分钟）
  let watching = null, busy = false;
  function watchLogin(id) {
    clearInterval(watching);
    let n = 0;
    watching = setInterval(async () => {
      if (!wizardOpen || ++n > 30) return clearInterval(watching);
      if (busy) return;
      busy = true;
      try { const r = await api.aiTest(id); if (r && r.ok) { clearInterval(watching); await refresh(); toast('登录成功，可以用了。'); } } catch (_) {}
      busy = false;
    }, 6000);
  }
  function bind() {
    box.querySelectorAll('[data-wtest]').forEach(b => b.onclick = () => test(b.dataset.wtest, b));
    box.querySelectorAll('[data-wlogin]').forEach(b => b.onclick = async () => {
      try { await api.aiLogin(b.dataset.wlogin); toast('已在“终端”里打开登录，浏览器会弹出账号授权页，点同意即可。登好后回到这里点“测试”。', { key: 'wlogin' }); watchLogin(b.dataset.wlogin); }
      catch (e) { toast(e.message, { error: true }); }
    });
    box.querySelectorAll('[data-wsave]').forEach(b => b.onclick = async () => {
      const inp = box.querySelector(`[data-wkey="${b.dataset.wsave}"]`);
      const v = inp.value.trim();
      if (!v || !inp.dataset.setting) return;
      b.disabled = true; b.textContent = '保存中…';
      await api.updateSettings({ [inp.dataset.setting]: v });
      state.settings[inp.dataset.setting] = v;
      try { state.ai = await api.aiDetect(); } catch (_) {}
      await test(b.dataset.wsave);
    });
    box.querySelector('#wRedetect').onclick = async (e) => { e.target.disabled = true; e.target.textContent = '检测中…'; try { state.ai = await api.aiDetect(); } catch (_) {} draw(); renderAiChip(); };
    box.querySelector('#wLater').onclick = () => { skippedThisSession = true; close(); toast('之后可以在 设置 → AI 工具 里接入，或点左下角的 AI 标签。'); };
    box.querySelector('#wDone').onclick = async () => {
      const okOne = aiTools().find(t => t.test && t.test.ok);
      if (!okOne) return;
      const patch = { aiSetupDone: true, aiOnboarded: true, engine: 'ai', importantEngine: 'ai' };
      await api.updateSettings(patch);
      Object.assign(state.settings, patch);
      close();
      toast(`好了，之后会用 ${okOne.name} 来读首页、翻译和批注。`);
    };
  }
  draw();
}

// ---------------------------------------------------------------- 设置页
function statusText(t) {
  if (t.test && t.test.ok === false) return `<span class="err">✕ ${esc(t.test.message)}</span>`;
  if (t.test && t.test.ok) return `<span class="ok">✓ ${esc(t.test.message)}</span>`;
  if (!t.installed) return `<span class="muted">${t.kind === 'cli' ? '未安装' : t.local ? (t.notRunning ? '已安装但没在运行（打开它即可）' : '没在运行（或未安装）') : '未配置 Key（在下方“翻译”里填）'}</span>`;
  if (t.kind === 'cli') return `<span>已安装 ${esc(t.version || '')}</span>${t.runnable === false ? ' <span class="err">（--version 运行失败）</span>' : ''}`;
  if (t.local) return `<span>运行中 · ${t.models.length} 个模型${t.models.length ? '（' + esc(t.models.slice(0, 3).join('、')) + '）' : ''}</span>`;
  return `<span>${esc(t.configured || '已配置')}</span>`;
}

export function aiSectionHtml() {
  const s = state.settings;
  const tools = aiTools();
  const act = activeTool();
  const opts = [['auto', '自动（按下表顺序，失败自动换下一个）'], ...tools.filter(t => t.installed).map(t => [t.id, t.name])];
  return `<section id="sec-ai"><h3>AI 工具（自动检测本机已装的）</h3>
    <div class="ai-head"><span>${act ? `当前使用：<b>${esc(act.name)}</b>` : state.ai && !state.ai.detecting ? '<b class="err">没检测到可用的 AI 工具</b>' : '检测中…'}</span>
      <span><button class="btn" id="aiWizard">接入向导</button> <button class="btn" id="aiRedetect">重新检测</button></span></div>
    <table class="ai-table"><tbody>${tools.map(t => `<tr class="${t.installed ? '' : 'off'}">
      <td class="n"><b>${esc(t.name)}</b><div class="muted">${t.kind === 'cli' ? esc(t.vendor) + ' · 命令行' : t.local ? '本机服务，不联网' : esc(t.vendor) + ' · API'}</div></td>
      <td class="st">${statusText(t)}${t.note ? `<div class="muted note">${esc(t.note)}</div>` : ''}${!t.installed && t.install ? `<div class="muted note">安装：${esc(t.install)}</div>` : ''}</td>
      <td class="act">${t.installed ? `<button class="btn" data-aitest="${t.id}">测试</button>` : ''}${t.installed && t.kind === 'cli' && t.test && t.test.ok === false ? `<button class="btn" data-ailogin="${t.id}" style="margin-top:6px">登录</button>` : ''}</td></tr>`).join('')}</tbody></table>
    <div class="grid2">
      <div class="field"><label>AI 流程使用</label><select data-k="aiProvider">${opts.map(([k, v]) => `<option value="${k}" ${k === (s.aiProvider || 'auto') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field"><label>同时运行的 CLI 数</label><select data-k="aiCliConcurrency">${[1, 2, 3, 4].map(n => `<option ${+s.aiCliConcurrency === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>导入时抽题录用哪些 AI（按顺序，冒号后写模型）</label><input type="text" data-k="frontAi" value="${esc(s.frontAi || 'claude-code:opus, codex, gemini')}" placeholder="claude-code:opus, codex, gemini">
      <div class="help">导入时这几步只交给这里列的强模型，各按一份固定指令做：<b>题录</b>（题名、作者、期刊、DOI、摘要…，程序核对题名/作者是否真在首页上、DOI 和年份格式，不对就让它改一次，再不对换下一个，都不行用规则识别并标成“待重新解析”）、<b>期刊信息</b>（联网查影响因子、分区、Top、EI，每项要有网页来源）、<b>分类</b>（按题名和摘要定大分类“领域”和小分类“课题”）。本机小模型（Ollama、LM Studio）不参与。
      <div style="margin-top:6px"><button class="btn" data-prompt="题录">编辑题录指令</button> <button class="btn" data-prompt="分类">编辑分类指令</button> <button class="btn ghost" id="resetPrompts">恢复默认指令</button></div></div></div>
    <label class="check"><input type="checkbox" data-k="classifyNew" ${s.classifyNew !== false ? 'checked' : ''}> 已有领域/课题都不合适时，按 AI 的建议自动新建（关掉则放进“其他”，在论文首页显示建议）</label>
    <label class="check"><input type="checkbox" data-k="aiGlossary" ${s.aiGlossary !== false ? 'checked' : ''}> 先让 AI 定术语表（全文译法一致，多一次调用）</label>
    <label class="check"><input type="checkbox" data-k="aiReview" ${s.aiReview !== false ? 'checked' : ''}> 翻译后校对：规则挑出数字/图号对不上、漏译的段，交给 AI 复核</label>
    <div class="help">“测试”会真的发一个很小的请求，确认登录有效。CLI 在一个空的临时文件夹里运行，不开放任何工具，看不到你的文件。
    Claude Code 订阅账号的 claude -p 调用计入“程序化用量”额度；Codex 计入 ChatGPT 套餐的 Codex 用量；Gemini CLI / Qwen Code 登录账号有免费额度。</div>
  </section>`;
}

export function bindAiSection(view, rerender) {
  const w = view.querySelector('#aiWizard');
  if (w) w.onclick = () => maybeOnboardAi(true);
  view.querySelectorAll('[data-prompt]').forEach(btn => btn.onclick = async () => {
    try { const f = await api.editPrompt(btn.dataset.prompt, false); toast(`已打开${btn.dataset.prompt}指令：${f}。改完保存，下次导入就按新指令。`); } catch (e) { toast(e.message, { error: true }); }
  });
  const rp = view.querySelector('#resetPrompts');
  if (rp) rp.onclick = async () => { try { await api.editPrompt('题录', true); await api.editPrompt('分类', true); toast('题录、分类指令已恢复默认'); } catch (e) { toast(e.message, { error: true }); } };
  const b = view.querySelector('#aiRedetect');
  if (b) b.onclick = async () => { b.disabled = true; b.textContent = '检测中…'; try { state.ai = await api.aiDetect(); } finally { rerender(); } };
  view.querySelectorAll('[data-ailogin]').forEach(btn => btn.onclick = async () => {
    try { await api.aiLogin(btn.dataset.ailogin); toast('已在终端里打开。登录完成后回来点“测试”。'); }
    catch (e) { toast(e.message, { error: true }); }
  });
  view.querySelectorAll('[data-aitest]').forEach(btn => btn.onclick = async () => {
    btn.disabled = true; btn.textContent = '测试中…';
    try { await api.aiTest(btn.dataset.aitest); state.ai = await api.aiStatus(); } catch (e) { toast(e.message, { error: true }); }
    rerender();
  });
}
