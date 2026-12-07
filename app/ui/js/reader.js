// 阅读器：把生成好的中英切换页放进 iframe，并注入“应用皮肤”（苹果风格排版、深色、字号、三种语言模式）。
// 生成的 HTML 文件本身不改动，导出/双击打开时仍是原样张样式。
import { api } from './api.js';
import { state, paper, back, forward, render } from './store.js';
import { esc, icon, popover, menu, debounce, toast } from './util.js';
import { generate, generateMenu, engineLabel, aiActiveName } from './actions.js';
import { initMarks } from './marks.js';
import { initCopyTools } from './copytools.js';
import { STYLES, cite, citeKey } from './cite.js';

let cur = { id: null, key: null, frame: null, toc: [] };

const SKIN = `
:root{--app-bg:#fbfaf7;--app-text:#1d1d1f;--app-text2:#6e6e73;--app-line:#e7e4dc;--app-accent:#0a60c8;--app-hover:rgba(0,0,0,.035);--rs:1;--lh:1.8}
body.dark{--app-bg:#1c1c1e;--app-text:#ebebf0;--app-text2:#98989d;--app-line:#38383a;--app-accent:#0a84ff;--app-hover:rgba(255,255,255,.05);--paper-2:#2a2a2c;--line:#38383a;--navy:#ebebf0;--mute:#98989d;--ink:#ebebf0}
html{scroll-behavior:auto!important;scroll-padding-top:20px}
body{background:var(--app-bg)!important;color:var(--app-text)}
.wrap{max-width:740px!important}
.top{background:transparent!important;color:var(--app-text)!important;padding:54px 0 6px!important}
.top .kicker,.hint,.secnav{display:none!important}
.top h1{color:var(--app-text);font-family:"New York","Lora","Songti SC",Georgia,serif;font-size:clamp(26px,3.2vw,36px)!important;line-height:1.2!important;font-weight:600;margin-bottom:14px!important}
.meta{color:var(--app-text2)!important;font-size:14px!important}
.meta .course{color:var(--app-text2)!important}
.meta .course em{border-color:var(--app-line)!important}
main{padding-bottom:120px!important}
.sec-h{border-bottom:1px solid var(--app-line)!important;margin-top:46px!important}
.sec-n{background:transparent!important;color:var(--app-accent)!important;width:auto!important;height:auto!important;font-size:21px!important;padding-right:2px}
.sec-h h2{color:var(--app-text)!important;font-size:24px!important}
.sub{color:var(--app-text)!important;font-size:17.5px!important}
.txt{margin:0 -14px!important}
.txt:hover{background:var(--app-hover)!important}
.flip{background:transparent!important}
.txt::after{display:none!important}
.txt .l-en{font-family:"New York","Lora",Georgia,serif!important;font-size:calc(18px*var(--rs))!important;line-height:var(--lh)!important;color:var(--app-text)!important}
.txt .l-zh{font-size:calc(17px*var(--rs))!important;line-height:calc(var(--lh) + .12)!important;color:var(--app-text)!important}
body.zh-sans .txt .l-zh, body.zh-sans .sec-h h2 .l-zh, body.zh-sans .sub .l-zh{font-family:"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif!important}
.fig,.tbl.tbl-img{border-color:var(--app-line)!important;border-radius:12px!important}
.fig figcaption{color:var(--app-text2)!important}
.foot-note{color:var(--app-text2)!important}
body.dark .fig, body.dark .tbl.tbl-img, body.dark .eq.eq-img{background:#f2f2f2!important;filter:brightness(.9)}
body.dark .fig figcaption, body.dark .tcap{color:#333!important}
/* 对照：中英同时显示 */
body.both .l-en, body.both .l-zh, body.both .flip .l-en, body.both .flip .l-zh{display:revert!important}
body.both .txt{cursor:text}
body.both .txt .l-zh{display:block!important;margin-top:12px;color:var(--app-text2)!important;font-size:calc(16px*var(--rs))!important}
body.both .top h1 .l-zh{display:block!important;font-size:.6em;font-weight:400;color:var(--app-text2);margin-top:12px;font-family:"PingFang SC","Noto Sans SC",sans-serif}
body.both .sec-h h2 .l-zh{margin-left:12px;color:var(--app-text2);font-size:.78em;font-weight:500}
body.both .sub .l-zh{margin-left:10px;color:var(--app-text2)}
body.both figcaption .l-zh, body.both .tcap .l-zh{display:block!important;margin-top:2px}
`;

function engineOptions(p = {}) {
  const s = state.settings;
  const ai = aiActiveName();
  const btns = [];
  // 中文论文不用翻译：直接按原文排成阅读版（解析全文、图表公式），不调用 AI
  if (p.lang === 'zh') return `<button class="btn primary big" data-eng="${s.engine || 'google-free'}">生成阅读版（中文论文，无需翻译）</button>`;
  if (ai) btns.push(`<button class="btn primary big" data-eng="ai">AI 翻译全文（${esc(ai)}）</button>`);
  if (s.engine !== 'ai') btns.push(`<button class="btn ${ai ? '' : 'primary'}" data-eng="${s.engine}">快速翻译全文（${engineLabel(s.engine)}）</button>`);
  if (s.importantEngine && s.importantEngine !== 'ai' && s.importantEngine !== s.engine) btns.push(`<button class="btn" data-eng="${s.importantEngine}">精翻（${engineLabel(s.importantEngine)}）</button>`);
  if (!btns.length) btns.push(`<button class="btn primary" data-eng="google-free">用 Google 免费接口生成</button>`);
  return btns.join('') + (ai ? '' : `<p class="muted" style="width:100%;font-size:12.5px;margin-top:14px">没检测到本机 AI 工具（Claude Code / Codex / Gemini CLI…）。装好并登录后到 设置 → AI 工具 点“重新检测”。</p>`);
}

// ---------------------------------------------------------------- 工具栏
export function readerToolbar() {
  const p = paper(state.route.id) || {};
  const m = state.readerMode;
  const ready = p.status === 'ready';
  return `
    <button class="btn ghost lib-btn" id="rLib" title="回到文献库（⌘E，或抓住顶部横条往下拉）">${icon('down')}<span>文献库</span></button>
    <h1 style="font-size:15px;max-width:calc(50% - 240px)">${esc(p.titleZh || p.title || '')}</h1>
    <span class="spacer"></span>
    ${ready ? `<div class="seg center" id="rSeg">
      ${p.lang === 'zh' ? `<button data-m="zh" class="${['zh', 'both', 'en'].includes(m) ? 'on' : ''}" title="中文论文：原文就是中文，不用翻译">原文</button>` : `<button data-m="zh" class="${m === 'zh' ? 'on' : ''}">中文</button>
      <button data-m="both" class="${m === 'both' ? 'on' : ''}">对照</button>
      <button data-m="en" class="${m === 'en' ? 'on' : ''}">English</button>`}
      <button data-m="ann" class="${m === 'ann' ? 'on' : ''}" title="AI 批注：五色高亮 + 逐段批注 + 论证总览（⌘4）">AI 批注</button>
      <button data-m="pdf" class="${m === 'pdf' ? 'on' : ''}" title="PDF 原文（⌘5）">PDF 原文</button></div>` : ''}
    <button class="icon-btn" id="rType" title="排版" ${ready ? '' : 'disabled'} style="font-size:16px;width:34px">Aa</button>
    <button class="icon-btn" id="rToc" title="目录" ${ready ? '' : 'disabled'}>${icon('toc')}</button>
    <button class="icon-btn" id="rFocus" title="专注模式（F）" ${ready ? '' : 'disabled'}>${icon('focus')}</button>
    <button class="btn ghost cite-btn" id="rCite" title="复制或导出这篇的参考文献">引用</button>
    <button class="icon-btn" id="rShare" title="分享与导出">${icon('share')}</button>
    <div class="readprog" id="rProg"></div>`;
}

export function bindReaderToolbar(tb) {
  const id = state.route.id;
  tb.querySelector('#rLib').onclick = () => window.__toggleMode && window.__toggleMode();
  const seg = tb.querySelector('#rSeg');
  if (seg) seg.onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m); };
  tb.querySelector('#rType').onclick = (e) => typePanel(e.currentTarget);
  tb.querySelector('#rToc').onclick = () => { document.querySelector('.reader')?.classList.toggle('toc-hidden'); };
  tb.querySelector('#rFocus').onclick = () => toggleFocus();
  tb.querySelector('#rCite').onclick = (e) => citePanel(e.currentTarget, id);
  tb.querySelector('#rShare').onclick = (e) => {
    const p = paper(id); const r = e.currentTarget.getBoundingClientRect();
    menu([
      { label: '导出中英版 HTML…', disabled: !p.html, action: () => api.exportHtml(id) },
      { label: '用浏览器打开', disabled: !p.html, action: () => api.openHtmlInBrowser(id) },
      { label: '打开原文 PDF', action: () => api.openPdf(id) },
      { label: '在 Finder 中显示', action: () => api.reveal(id) },
      '-',
      { label: '重新生成…', action: () => generateMenu(id, r.left - 120, r.bottom + 30) },
      ...(p.annotatedBy ? [{ label: '重新做 AI 批注', action: () => { setMode('ann'); runAnnotate(id, { redo: true }); } }] : []),
    ], r.left - 150, r.bottom + 6);
  };
  updateProgressBar();
}

// ---------------------------------------------------------------- 主体
export function renderReader(view) {
  const id = state.route.id;
  const p = paper(id);
  if (!p) { view.innerHTML = '<div class="empty-state">文献不存在</div>'; cur = { id: null }; return; }
  const job = state.jobs[id];
  if (p.status !== 'ready' || (job && !p.html)) {
    // 导入时只读了首页：AI 解析期间先显示首页原图；解析好后显示整理成 HTML 的首页（英文附中文意译），要全文再点“AI 翻译全文”
    const parsing = p.frontState === 'parsing';
    const v2 = p.frontV >= 2 && !parsing;
    const fkey = ['front', id, (p.projects || []).join(','), p.frontState, p.frontMsg, p.status, !!job, p.frontBy, p.titleZh, JSON.stringify(p.metrics || null), p.folder].join('|');
    if (cur.fkey === fkey && view.querySelector('.gen-panel.front')) return;
    const src = [p.journal, p.year, p.volume && `Vol. ${p.volume}`, p.pages].filter(Boolean).join(' · ');
    const act = `<div class="fp-act">
      ${job || p.status === 'generating'
        ? `<div class="muted" id="gMsg">${esc(job ? job.message : '生成中…')}</div><div class="prog"><i id="gBar" style="width:${job ? Math.max(0, job.pct) : 3}%"></i></div>`
        : `${p.status === 'error' ? `<p class="err">上次翻译失败：${esc(p.error || '')}</p>` : (p.lang === 'zh' ? '<p class="muted">中文论文：下面是 AI 整理好的首页。要读全文时点下面按钮把全文解析成阅读版（正文、图表、公式），不用翻译。</p>' : '<p class="muted">下面是 AI 整理好的首页（英文段下接中文意译）。需要全文时点“AI 翻译全文”：解析全文 → 术语表 → 翻译 → 校对 → 中英切换版，有进度条，做完直接显示。</p>')}<div class="row">${engineOptions(p)}</div>`}
      </div>`;
    const prj = (state.lib.projects || []).find(x => (p.projects || [])[0] === x.id);
    const area = prj && (state.lib.areas || []).find(a => a.id === prj.areaId);
    const where = parsing ? '' : prj ? ` · 归在 ${esc((area ? area.name + ' › ' : '') + prj.name)}${p.classified && p.classified.method ? `（${p.classified.method === 'ai' ? 'AI 判断' + (p.classified.created && p.classified.created.project ? '，新建' : '') : '关键词'}）` : ''}` : p.classified ? (p.classified.suggest ? ` · 放在“其他”，AI 建议新建“${esc((p.classified.suggest.area ? p.classified.suggest.area + ' › ' : '') + p.classified.suggest.project)}”` : ' · 没找到合适的课题，放在“其他”') : '';
    const label = `<div class="fp-label">首页${p.lang === 'zh' ? ' · 中文论文' : ' · 英文论文'}${p.frontBy && !parsing ? ` · ${esc(p.frontBy)}` : ''}${where}
      ${!parsing && !job && p.status !== 'generating' ? ` · <a href="#" id="fpRe">${v2 ? '重新解析首页' : '用 AI 整理首页'}</a>` : ''} · <a href="#" id="fpPdf">打开原文 PDF</a></div>`;
    if (parsing) {
      view.innerHTML = `<div class="gen-panel front wide">${label}
        <div class="fp-wait"><span class="spin"></span><b>AI 正在解析首页</b><span class="muted" id="fpMsg">${esc(p.frontMsg || '')}</span></div>
        <div class="fp-page"><img src="${api.fileUrl(p.folder, p.frontImg || p.cover || 'front.jpg')}" alt="PDF 第一页"></div></div>`;
    } else if (v2) {
      view.innerHTML = `<div class="gen-panel front wide">${label}${act}
        ${p.frontState === 'failed' ? `<p class="err" style="font-size:13px">AI 解析首页没成功${p.frontError ? '：' + esc(p.frontError.slice(0, 160)) : ''}。下面是规则识别的结果，可以点“重新解析首页”再试。</p>` : ''}
        <iframe class="fp-frame" id="fpFrame" title="首页"></iframe></div>`;
      const frame = view.querySelector('#fpFrame');
      api.readHtml(id, 'front').then((html) => {
        frame.srcdoc = html;
        frame.onload = () => { try { const d = frame.contentDocument; frame.style.height = d.documentElement.scrollHeight + 'px'; } catch (_) {} };
      }).catch(() => { frame.remove(); });
    } else {
      view.innerHTML = `<div class="gen-panel front">${label}
      <h2>${esc(p.title)}</h2><div class="zh">${esc(p.lang === 'zh' ? '' : (p.titleZh || ''))}</div>
      <div class="fp-meta">${esc((p.authors || []).join(p.lang === 'zh' ? '，' : ', '))}${(p.affiliations || []).length ? `<br><span class="muted">${esc(p.affiliations.join('；'))}</span>` : ''}${p.school ? `<br>${esc(p.school)}（学位论文）` : ''}${src ? `<br>${esc(src)}` : ''}${p.doi ? `<br>DOI ${esc(p.doi)}` : ''}</div>
      ${p.frontState === 'failed' ? `<p class="err" style="font-size:13px;margin-top:14px">AI 解析首页没成功${p.frontError ? '：' + esc(p.frontError.slice(0, 160)) : ''}。可以点上面的“用 AI 整理首页”再试。</p>` : ''}
      ${act}
      ${p.abstractZh || (p.lang === 'zh' && p.abstract) ? `<div class="fp-h">摘要</div><div class="fp-zh">${esc(p.abstractZh || p.abstract)}</div>` : ''}
      ${p.lang === 'zh' ? '' : p.abstract ? `<div class="fp-h">Abstract</div><div class="fp-en">${esc(p.abstract)}</div>` : ''}
      ${(p.keywords || []).length ? `<div class="fp-h">关键词</div><div class="fp-kw">${p.keywords.map(k => `<span>${esc(k)}</span>`).join('')}</div>` : ''}
      <p class="muted" style="margin-top:28px;font-size:12.5px">${p.nPara ? `${p.nPara} 段 · ${p.nFig || 0} 张图 · ${p.nTable || 0} 张表 · ` : ''}${p.nPages || '?'} 页</p></div>`;
    }
    cur = { id: null, fkey };
    const pdfLink = view.querySelector('#fpPdf');
    if (pdfLink) pdfLink.onclick = (e) => { e.preventDefault(); api.openPdf(id); };
    const re = view.querySelector('#fpRe');
    if (re) re.onclick = (e) => {
      e.preventDefault();
      if (!aiActiveName()) { toast('没检测到可用的本机 AI 工具。到 设置 → AI 工具 检测或登录后再试。', { error: true }); return; }
      api.reparseFront(id).catch(err => toast('AI 解析首页失败：' + err.message.slice(0, 160), { error: true }));
    };
    view.querySelectorAll('[data-eng]').forEach(b => b.onclick = () => generate(id, { engine: b.dataset.eng }));
    return;
  }
  // AI 批注：还没做（或正在做）就显示按钮和进度
  if (state.readerMode === 'ann' && (!p.annotated || (job && job.stage === 'annotate'))) {
    cur = { id: null, ann: true };
    const ai = aiActiveName();
    const running = job && job.stage === 'annotate';
    view.innerHTML = `<div class="gen-panel front">
      <div class="fp-label">AI 批注</div>
      <h2>${esc(p.title)}</h2><div class="zh">${esc(p.titleZh || '')}</div>
      <div class="fp-act">
        ${running ? `<div class="muted" id="gMsg">${esc(job.message)}</div><div class="prog"><i id="gBar" style="width:${Math.max(0, job.pct)}%"></i></div>`
          : `<p class="muted">这篇还没有批注。让本机 AI 按固定规范来做：英文原文五色高亮（黄=论点、红=概念、蓝=证据、绿=让步反驳、紫=方法），每段配中文意译和批注（段落功能、逻辑角色、技巧或漏洞），最后给出论证结构总览（骨架、一句话主张、最强处与最弱处）。</p>
          ${ai ? `<div class="row"><button class="btn primary big" id="annGo">让 AI 做批注（${esc(ai)}）</button></div><p class="muted" style="margin-top:10px;font-size:12px">一篇大约要调用 AI 十几次，按段分批，中途断了下次会接着做。</p>`
            : '<p class="err">没检测到可用的本机 AI 工具。到 设置 → AI 工具 检测或登录后再来。</p>'}`}
      </div></div>`;
    document.querySelectorAll('#rSeg button, #rCapsule .seg button').forEach(b => b.classList.toggle('on', b.dataset.m === 'ann'));
    const go = view.querySelector('#annGo');
    if (go) go.onclick = () => runAnnotate(id);
    return;
  }
  // 双栏批注版：页面自带版式和导航，不套阅读皮肤
  const ann = state.readerMode === 'ann' && !!p.annotated;
  const pdf = state.readerMode === 'pdf';
  const key = id + '|' + (pdf ? 'pdf' : ann ? p.annotated : p.html) + '|' + (p.generated || '');
  if (cur.key === key && view.contains(cur.frame)) return;   // 已经打开，不重载
  const capsule = `<div class="capsule" id="rCapsule">
      <div class="seg"><button data-m="zh">中文</button><button data-m="both">对照</button><button data-m="en">English</button><button data-m="ann">AI 批注</button><button data-m="pdf">PDF</button></div>
      <button class="icon-btn" data-act="exit" title="退出专注（Esc）">${icon('x')}</button></div>`;
  if (pdf) {
    // PDF 原文：用内置 PDF 查看器直接显示文献库里的 paper.pdf
    view.innerHTML = `<div class="reader toc-hidden pdf-mode"><iframe id="rFrame" title="PDF 原文" src="${api.fileUrl(p.folder, 'paper.pdf')}"></iframe></div>${capsule}`;
    cur = { id, key, frame: view.querySelector('#rFrame'), toc: [], ann: false, pdf: true };
    view.querySelector('#rCapsule').onclick = (e) => {
      const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m);
      if (e.target.closest('[data-act=exit]')) toggleFocus(false);
    };
    document.querySelectorAll('#rSeg button, #rCapsule .seg button').forEach(b => b.classList.toggle('on', b.dataset.m === 'pdf'));
    return;
  }
  view.innerHTML = `<div class="reader${cur.tocHidden ? ' toc-hidden' : ''}"><iframe id="rFrame" title="阅读"></iframe><nav class="toc" id="rTocList"></nav></div>
    ${capsule}`;
  const frame = view.querySelector('#rFrame');
  cur = { id, key, frame, toc: [], ann };
  view.querySelector('#rCapsule').onclick = (e) => {
    const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m);
    if (e.target.closest('[data-act=exit]')) toggleFocus(false);
  };
  api.readHtml(id, ann ? 'annotated' : 'main').then((html) => {
    if (cur.frame !== frame) return;
    frame.srcdoc = html;
    frame.onload = () => (ann ? setupAnnotated(frame) : setupFrame(frame, p));
  }).catch(e => { view.innerHTML = `<div class="empty-state"><div class="big">打不开</div><div>${esc(e.message)}</div></div>`; });
}

export function patchGenProgress(view, id) {
  const job = state.jobs[id];
  const bar = view.querySelector('#gBar'), msg = view.querySelector('#gMsg');
  if (!bar || !job) return false;
  bar.style.width = Math.max(0, job.pct) + '%';
  if (msg) msg.textContent = job.message;
  return true;
}

function setupFrame(frame, p) {
  const doc = frame.contentDocument, win = frame.contentWindow;
  const st = doc.createElement('style'); st.id = 'app-skin'; st.textContent = SKIN; doc.head.appendChild(st);
  applyLook();
  setMode(state.readerMode, true);
  // 目录
  const toc = [...doc.querySelectorAll('section.sec')].map(s => ({
    id: s.id, n: (s.querySelector('.sec-n') || {}).textContent || '',
    zh: (s.querySelector('h2 .l-zh') || {}).textContent || '', en: (s.querySelector('h2 .l-en') || {}).textContent || '',
  }));
  cur.toc = toc;
  const list = document.getElementById('rTocList');
  list.innerHTML = toc.map(t => `<a data-sec="${t.id}"><span class="n">${esc(t.n === '§' ? '' : t.n)}</span><span>${esc(t.zh || t.en)}</span></a>`).join('');
  list.onclick = (e) => { const a = e.target.closest('[data-sec]'); if (a) doc.getElementById(a.dataset.sec).scrollIntoView({ block: 'start' }); };
  // 恢复阅读位置
  if (p.scrollY) win.scrollTo(0, p.scrollY);
  const save = debounce(() => {
    const h = doc.documentElement.scrollHeight - win.innerHeight;
    const pct = h > 0 ? Math.round(win.scrollY / h * 100) : 0;
    api.updatePaper(p.id, { scrollY: Math.round(win.scrollY), readPct: pct, lastRead: Date.now() }).catch(() => {});
  }, 800);
  win.addEventListener('scroll', () => { updateProgressBar(); highlightToc(); save(); }, { passive: true });
  highlightToc(); updateProgressBar();
  // 快捷键在 iframe 里也生效
  doc.addEventListener('keydown', (e) => onKey(e));
  initMarks(frame, p);   // 读者自己的划线和批语
  initCopyTools(frame, p);  // 公式复制 LaTeX、图片复制到剪贴板
}

function setupAnnotated(frame) {
  const doc = frame.contentDocument, win = frame.contentWindow;
  document.querySelector('.reader')?.classList.add('toc-hidden');   // 批注版自带章节导航
  document.querySelectorAll('#rSeg button, #rCapsule .seg button').forEach(b => b.classList.toggle('on', b.dataset.m === 'ann'));
  win.addEventListener('scroll', () => updateProgressBar(), { passive: true });
  updateProgressBar();
  doc.addEventListener('keydown', (e) => onKey(e));
}

function highlightToc() {
  const f = cur.frame; if (!f || !f.contentDocument) return;
  const y = f.contentWindow.scrollY + 120;
  let on = cur.toc[0] && cur.toc[0].id;
  for (const t of cur.toc) { const s = f.contentDocument.getElementById(t.id); if (s && s.offsetTop <= y) on = t.id; }
  document.querySelectorAll('#rTocList a').forEach(a => a.classList.toggle('on', a.dataset.sec === on));
}

function updateProgressBar() {
  const bar = document.getElementById('rProg'); const f = cur.frame;
  if (!bar || !f || !f.contentDocument || !f.contentDocument.documentElement) return;
  const h = f.contentDocument.documentElement.scrollHeight - f.contentWindow.innerHeight;
  bar.style.width = (h > 0 ? f.contentWindow.scrollY / h * 100 : 0) + '%';
}

// ---------------------------------------------------------------- 模式 / 外观
export function setMode(m, silent) {
  const p = paper(state.route.id) || {};
  const kind = (x) => (x === 'ann' ? 'ann' : x === 'pdf' ? 'pdf' : 'main');
  const was = cur.pdf ? 'pdf' : cur.ann ? 'ann' : 'main';
  state.readerMode = m;
  if (cur.frame && kind(m) !== was) {   // 中英版 ⇄ 批注版 ⇄ PDF 原文：换页面
    if (!silent) try { localStorage.setItem('readerMode', m); } catch (_) {}
    const view = cur.frame.closest('.reader')?.parentElement;
    cur.key = null;
    if (view) renderReader(view);
    return;
  }
  const f = cur.frame;
  if (f && f.contentDocument && f.contentDocument.body) {
    const b = f.contentDocument.body;
    const zhDoc = p.lang === 'zh';   // 中文论文：l-en/l-zh 都是原文，只显示一份
    b.classList.toggle('lang-zh', !zhDoc && m === 'zh');
    b.classList.toggle('both', !zhDoc && m === 'both');
    b.querySelectorAll('.flip').forEach(x => x.classList.remove('flip'));
  }
  document.querySelectorAll('#rSeg button, #rCapsule .seg button').forEach(b => b.classList.toggle('on', b.dataset.m === m || (p.lang === 'zh' && b.dataset.m === 'zh' && kind(m) === 'main')));
  if (!silent) try { localStorage.setItem('readerMode', m); } catch (_) {}
}

export function applyLook() {
  const s = state.settings;
  const f = cur.frame;
  if (!f || !f.contentDocument || !f.contentDocument.body) return;
  const b = f.contentDocument.body, r = f.contentDocument.documentElement;
  r.style.setProperty('--rs', s.readerFontScale || 1);
  r.style.setProperty('--lh', s.readerLineHeight || 1.8);
  b.classList.toggle('zh-sans', s.readerZhFont === 'sans');
  b.classList.toggle('dark', document.documentElement.dataset.theme === 'dark');
}

// AI 批注：排队执行，进度走 job 事件
async function runAnnotate(id, opts = {}) {
  state.jobs[id] = { id, stage: 'annotate', pct: 1, message: 'AI 批注 排队中' };
  render();
  try {
    await api.annotate(id, opts);
    toast('AI 批注完成');
  } catch (e) {
    toast('AI 批注失败：' + e.message, { error: true });
  } finally {
    delete state.jobs[id];
    render();
  }
}

// 引用：选格式 → 预览 → 一键复制；BibTeX / RIS 可另存为文件
function citePanel(anchor, id) {
  const p = paper(id);
  if (!p) return;
  let cur = localStorage.getItem('citeStyle') || 'gbt';
  const pop = popover(anchor, `<h5>引用这篇</h5>
    <div class="seg cite-seg">${STYLES.map(s => `<button data-s="${s.id}">${s.name}</button>`).join('')}</div>
    <pre class="cite-out" id="cOut"></pre>
    <div class="cite-row"><span class="muted" id="cHint"></span><span class="spacer"></span>
      <button class="btn" id="cSave" hidden>导出文件…</button><button class="btn primary" id="cCopy">复制</button></div>`);
  pop.classList.add('cite-pop');
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.max(12, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 12)) + 'px';
  const show = () => {
    const st = STYLES.find(s => s.id === cur) || STYLES[0];
    pop.querySelectorAll('.cite-seg button').forEach(b => b.classList.toggle('on', b.dataset.s === st.id));
    const out = pop.querySelector('#cOut');
    out.textContent = cite(p, st.id);
    out.classList.toggle('code', !!st.code);
    pop.querySelector('#cSave').hidden = !st.ext;
    const miss = [!p.journal && '期刊', !p.volume && '卷', !p.pages && '页码', !p.doi && 'DOI'].filter(Boolean);
    pop.querySelector('#cHint').textContent = miss.length ? `题录缺${miss.join('、')}，可右键“编辑信息”补上` : '';
  };
  pop.querySelector('.cite-seg').onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; cur = b.dataset.s; localStorage.setItem('citeStyle', cur); show(); };
  pop.querySelector('#cCopy').onclick = async () => { await api.copyText(cite(p, cur)); toast('已复制 ' + (STYLES.find(s => s.id === cur) || {}).name + ' 格式'); };
  pop.querySelector('#cSave').onclick = async () => {
    const st = STYLES.find(s => s.id === cur);
    const f = await api.saveText(citeKey(p) + '.' + st.ext, cite(p, cur));
    if (f) toast('已导出：' + f);
  };
  show();
}

function typePanel(anchor) {
  const s = state.settings;
  const p = popover(anchor, `<h5>排版</h5>
    <div class="prow"><span>字号</span><input type="range" min="0.8" max="1.5" step="0.05" id="tSize" value="${s.readerFontScale || 1}"></div>
    <div class="prow"><span>行距</span><input type="range" min="1.4" max="2.3" step="0.05" id="tLh" value="${s.readerLineHeight || 1.8}"></div>
    <div class="prow"><span>中文字体</span><div class="seg" id="tZh"><button data-v="serif" class="${s.readerZhFont !== 'sans' ? 'on' : ''}">宋体</button><button data-v="sans" class="${s.readerZhFont === 'sans' ? 'on' : ''}">苹方</button></div></div>
    <div class="prow"><span>外观</span><div class="seg" id="tTheme">${[['auto', '自动'], ['light', '浅色'], ['dark', '深色']].map(([k, v]) => `<button data-v="${k}" class="${(s.theme || 'auto') === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>`);
  const save = debounce((patch) => api.updateSettings(patch), 300);
  const upd = (patch) => { Object.assign(state.settings, patch); applyTheme(); applyLook(); save(patch); };
  p.querySelector('#tSize').oninput = (e) => upd({ readerFontScale: +e.target.value });
  p.querySelector('#tLh').oninput = (e) => upd({ readerLineHeight: +e.target.value });
  p.querySelector('#tZh').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; p.querySelectorAll('#tZh button').forEach(x => x.classList.toggle('on', x === b)); upd({ readerZhFont: b.dataset.v }); };
  p.querySelector('#tTheme').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; p.querySelectorAll('#tTheme button').forEach(x => x.classList.toggle('on', x === b)); upd({ theme: b.dataset.v }); };
}

export function applyTheme() {
  const t = state.settings.theme || 'auto';
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  applyLook();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

export function toggleFocus(on) {
  const app = document.body;
  const v = on == null ? !app.classList.contains('focus') : on;
  app.classList.toggle('focus', v);
  if (v) toast('专注模式：按 Esc 退出');
}

export function onKey(e, toggleMode = window.__toggleMode) {
  if (state.route.view !== 'reader') return;
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === 'Escape' && document.body.classList.contains('focus')) { toggleFocus(false); e.preventDefault(); }
  else if (e.key === 'Escape' || (mod && e.key.toLowerCase() === 'e')) { toggleMode && toggleMode(); e.preventDefault(); }
  else if (mod && e.key === '1') { setMode('zh'); e.preventDefault(); }
  else if (mod && e.key === '2') { setMode('both'); e.preventDefault(); }
  else if (mod && e.key === '3') { setMode('en'); e.preventDefault(); }
  else if (mod && e.key === '4') { setMode('ann'); e.preventDefault(); }
  else if (mod && e.key === '5') { setMode('pdf'); e.preventDefault(); }
  else if (!mod && (e.key === 'f' || e.key === 'F') && !e.target.closest?.('input,textarea')) { toggleFocus(); e.preventDefault(); }
  else if (mod && e.key === '[') { back(); e.preventDefault(); }
  else if (mod && e.key === ']') { forward(); e.preventDefault(); }
}

try { const m = localStorage.getItem('readerMode'); if (m) state.readerMode = m; } catch (_) {}
