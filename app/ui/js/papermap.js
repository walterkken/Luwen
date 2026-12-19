// 阅读页的 AI 思维导图：插在题目（.top）和正文（摘要）之间。
//   方法类：核心主张 → 问题 / 方法（含流程）/ 概念 / 证据 / 局限
//   综述类：综述观点 → 背景范围 / 方法分类（多层）/ 对比共识 / 挑战方向 / 概念
// 叶子带段落 id，点一下滚到原文那段并闪一下。生成的结果存在论文文件夹（mindmap.json），下次直接读。
import { api } from './api.js';
import { esc, toast } from './util.js';
import { aiActiveName } from './actions.js';

const COLOR = {
  problem: 'gray', scope: 'gray', method: 'purple', taxonomy: 'purple', concept: 'red',
  evidence: 'blue', compare: 'blue', limit: 'green', challenge: 'green',
};
const KIND_ZH = { method: '方法类论文', review: '综述类论文' };
const running = new Map();   // 论文 id → Promise（切走再回来也能接上）

const CSS = `
.pmap{--pm-gray:#8e8e93;--pm-purple:#8b5cf6;--pm-red:#e5484d;--pm-blue:#2f7de1;--pm-green:#2e9d57;--pm-amber:#d99a06;
  position:relative;width:min(1080px,calc(100vw - 48px));left:50%;transform:translateX(-50%);margin:18px 0 8px;
  border:1px solid var(--app-line,#e7e4dc);border-radius:14px;background:color-mix(in srgb,var(--app-bg,#fbfaf7) 70%,#fff);
  font:13.5px/1.5 -apple-system,"PingFang SC","IBM Plex Sans",sans-serif;color:var(--app-text,#1d1d1f);box-sizing:border-box}
body.dark .pmap{background:rgba(255,255,255,.03)}
.pmap *{box-sizing:border-box}
.pm-head{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--app-line,#e7e4dc)}
.pmap.closed .pm-head{border-bottom:0}
.pm-head b{font-size:13.5px;font-weight:600}
.pm-head .k{font-size:12px;color:var(--app-text2,#6e6e73);border:1px solid var(--app-line,#e7e4dc);border-radius:20px;padding:0 8px}
.pm-head .sp{flex:1}
.pm-head .by{font-size:11.5px;color:var(--app-text2,#6e6e73)}
.pm-btn{font:inherit;font-size:12.5px;border:1px solid var(--app-line,#e7e4dc);background:transparent;color:var(--app-accent,#0a60c8);border-radius:7px;padding:3px 10px;cursor:default}
.pm-btn:hover{background:var(--app-hover,rgba(0,0,0,.04))}
.pm-btn.primary{background:var(--app-accent,#0a60c8);border-color:var(--app-accent,#0a60c8);color:#fff}
.pm-body{padding:16px 16px 18px}
.pmap.closed .pm-body{display:none}
.pm-empty{color:var(--app-text2,#6e6e73);font-size:13px;line-height:1.7}
.pm-empty .row{margin-top:10px;display:flex;gap:10px;align-items:center}
.pm-tree{display:grid;grid-template-columns:minmax(170px,220px) 1fr;gap:0 26px;align-items:start}
.pm-root{border-radius:12px;padding:12px 14px;background:color-mix(in srgb,var(--pm-amber) 16%,transparent);border:1.5px solid color-mix(in srgb,var(--pm-amber) 60%,transparent);
  font-family:"New York","Lora","Songti SC",Georgia,serif;font-size:15px;line-height:1.55;font-weight:600;position:sticky;top:16px}
.pm-root small{display:block;font:600 11px/1 -apple-system,sans-serif;color:var(--pm-amber);letter-spacing:.06em;margin-bottom:6px}
.pm-root:after{content:"";position:absolute;right:-27px;top:22px;width:26px;border-top:1.5px solid var(--app-line,#d8d4ca)}
.pm-branches{border-left:1.5px solid var(--app-line,#d8d4ca);padding-left:0;display:flex;flex-direction:column;gap:10px}
.pm-br{display:grid;grid-template-columns:104px 1fr;gap:12px;align-items:start;position:relative;padding-left:18px}
.pm-br:before{content:"";position:absolute;left:0;top:15px;width:16px;border-top:1.5px solid var(--app-line,#d8d4ca)}
.pm-lab{--c:var(--pm-gray);border-radius:8px;padding:5px 9px;font-weight:600;font-size:13px;color:var(--c);background:color-mix(in srgb,var(--c) 12%,transparent);
  border-left:3px solid var(--c);cursor:default;user-select:none;white-space:nowrap}
.pm-lab .n{font-weight:400;opacity:.7;margin-left:4px;font-size:11.5px}
.pm-br.fold .pm-items{display:none}
.pm-br.fold .pm-lab:after{content:" ▸";opacity:.6}
.pm-items{display:flex;flex-direction:column;gap:5px;min-width:0}
.pm-it{--c:var(--pm-gray);display:flex;gap:8px;align-items:baseline;padding:4px 9px;border-radius:7px;border:1px solid transparent;cursor:default;min-width:0}
.pm-it.ref:hover{border-color:color-mix(in srgb,var(--c) 45%,transparent);background:color-mix(in srgb,var(--c) 7%,transparent)}
.pm-it:before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:var(--c);transform:translateY(-1px)}
.pm-it .t{flex:1;min-width:0}
.pm-it .tag{flex:none;font-size:11px;color:var(--c);border:1px solid color-mix(in srgb,var(--c) 35%,transparent);border-radius:5px;padding:0 5px;white-space:nowrap}
.pm-it .mentor{color:var(--pm-amber);font-weight:600;margin-right:3px}
.pm-sub{margin:2px 0 4px 12px;padding-left:10px;border-left:1.5px dashed color-mix(in srgb,var(--c,#999) 40%,transparent);display:flex;flex-direction:column;gap:3px}
.pm-sub .pm-it{font-size:12.8px;padding:2px 8px}
.pm-sub .pm-it:before{width:4px;height:4px;opacity:.7}
.pm-grp{display:flex;flex-direction:column}
.pm-grp>.pm-it{font-weight:600}
.pm-flow{display:flex;flex-wrap:wrap;align-items:stretch;gap:6px 0;margin:0 0 6px}
.pm-step{--c:var(--pm-purple);border:1px solid color-mix(in srgb,var(--c) 40%,transparent);background:color-mix(in srgb,var(--c) 8%,transparent);border-radius:8px;
  padding:4px 9px;font-size:12.8px;max-width:220px;cursor:default}
.pm-step.ref:hover{background:color-mix(in srgb,var(--c) 16%,transparent)}
.pm-step i{font-style:normal;color:var(--c);font-weight:700;margin-right:4px}
.pm-arrow{align-self:center;color:var(--pm-purple);padding:0 5px;opacity:.7}
.pm-flowlab{font-size:11.5px;color:var(--pm-purple);margin:2px 0 4px;font-weight:600}
.pm-flash{animation:pmflash 1.8s ease}
@keyframes pmflash{0%,40%{background:color-mix(in srgb,#f5c542 38%,transparent)}100%{background:transparent}}
.pm-busy{display:flex;align-items:center;gap:10px;color:var(--app-text2,#6e6e73)}
.pm-busy:before{content:"";width:14px;height:14px;border-radius:50%;border:2px solid var(--app-line,#ddd);border-top-color:var(--app-accent,#0a60c8);animation:pmspin .8s linear infinite}
@keyframes pmspin{to{transform:rotate(360deg)}}
@media (max-width:760px){.pm-tree{grid-template-columns:1fr;gap:12px}.pm-root:after{display:none}.pm-br{grid-template-columns:1fr;gap:6px}}
`;

/** 从阅读页里按顺序取段落：[{ id, sec, en }] */
function collectParas(doc) {
  const out = [];
  for (const sec of doc.querySelectorAll('section.sec')) {
    const h = sec.querySelector('.sec-h h2');
    const name = h ? ((h.querySelector('.l-en') || h).textContent || '').trim() : '';
    if (/^(references|参考文献|bibliography|acknowledg)/i.test(name)) continue;
    for (const p of sec.querySelectorAll('.para[id]')) {
      const en = p.querySelector('.l-en') || p.querySelector('.l-zh') || p;
      const t = (en.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length > 30) out.push({ id: p.id, sec: name, en: t });
    }
  }
  return out;
}

function itemHtml(it, key) {
  const c = `--c:var(--pm-${COLOR[key] || 'gray'})`;
  const mentor = /^\[导师\]/.test(it.t);
  const t = mentor ? it.t.replace(/^\[导师\]\s*/, '') : it.t;
  const one = `<div class="pm-it${it.ref ? ' ref' : ''}" style="${c}" ${it.ref ? `data-ref="${esc(it.ref)}" title="点击跳到原文"` : ''}>
    <span class="t">${mentor ? '<span class="mentor" title="原文没写，是 AI 以导师视角看出的可质疑处">导师：</span>' : ''}${esc(t)}</span>${it.tag ? `<span class="tag">${esc(it.tag)}</span>` : ''}</div>`;
  if (!it.children || !it.children.length) return one;
  return `<div class="pm-grp">${one}<div class="pm-sub" style="${c}">${it.children.map(ch => itemHtml(ch, key)).join('')}</div></div>`;
}

function mapHtml(m) {
  const flow = m.flow && m.flow.length ? `<div class="pm-flowlab">方法流程</div><div class="pm-flow">${m.flow.map((s, i) =>
    `${i ? '<span class="pm-arrow">→</span>' : ''}<div class="pm-step${s.ref ? ' ref' : ''}" ${s.ref ? `data-ref="${esc(s.ref)}" title="点击跳到原文"` : ''}><i>${i + 1}</i>${esc(s.t)}</div>`).join('')}</div>` : '';
  const br = m.branches.map(b => `<div class="pm-br" data-key="${b.key}">
      <div class="pm-lab" style="--c:var(--pm-${COLOR[b.key] || 'gray'})" title="点击收起/展开">${esc(b.label)}<span class="n">${b.items.length}</span></div>
      <div class="pm-items">${b.key === 'method' ? flow : ''}${b.items.map(it => itemHtml(it, b.key)).join('')}</div></div>`).join('');
  return `<div class="pm-tree"><div class="pm-root"><small>${m.kind === 'review' ? '综述观点' : '核心主张'}</small>${esc(m.root || '')}</div>
    <div class="pm-branches">${br}</div></div>`;
}

export async function initPaperMap(frame, p) {
  const doc = frame.contentDocument;
  if (!doc || doc.getElementById('pmap')) return;
  const top = doc.querySelector('.top');
  if (!top) return;
  const st = doc.createElement('style'); st.textContent = CSS; doc.head.appendChild(st);
  const box = doc.createElement('section');
  box.className = 'pmap'; box.id = 'pmap';
  top.after(box);
  const closed = () => localStorage.getItem('pmapClosed') === '1';

  const head = (m, extra = '') => `<div class="pm-head"><b>AI 思维导图</b>${m ? `<span class="k">${KIND_ZH[m.kind] || ''}</span>` : ''}<span class="sp"></span>
    ${m && m.provider ? `<span class="by">${esc(m.provider)}</span>` : ''}${extra}
    ${m ? '<button class="pm-btn" data-act="redo" title="让 AI 重新读一遍再画">重新生成</button>' : ''}
    <button class="pm-btn" data-act="toggle">${closed() ? '展开' : '收起'}</button></div>`;

  const show = (m) => {
    box.classList.toggle('closed', closed());
    box.innerHTML = head(m) + `<div class="pm-body">${mapHtml(m)}</div>`;
  };
  const showEmpty = (err) => {
    const ai = aiActiveName();
    box.classList.toggle('closed', closed());
    box.innerHTML = head(null) + `<div class="pm-body"><div class="pm-empty">
      先看懂结构再读：让 AI 读完全文，把这篇论文画成一张图。方法类论文画“核心主张 → 问题 / 方法流程 / 关键概念 / 证据 / 局限”，综述类论文画“综述观点 → 方法分类 / 对比 / 挑战方向”。每个节点都写具体内容和数字，点一下跳回原文。
      ${err ? `<div style="color:#d70015;margin-top:6px">上次没生成成功：${esc(err.slice(0, 160))}</div>` : ''}
      <div class="row">${ai ? `<button class="pm-btn primary" data-act="go">生成思维导图（${esc(ai)}）</button><span style="font-size:12px">读全文大约要 1–2 分钟</span>`
        : '<span>没检测到可用的本机 AI 工具，到 设置 → AI 工具 登录后再来。</span>'}</div></div></div>`;
  };
  const showBusy = () => {
    box.classList.remove('closed');
    box.innerHTML = head(null) + `<div class="pm-body"><div class="pm-busy">AI 正在读全文、判断是综述还是方法类论文、画思维导图…（1–2 分钟）</div></div>`;
  };

  const generate = async () => {
    if (!running.has(p.id)) {
      running.set(p.id, api.buildPaperMap(p.id, collectParas(doc)).finally(() => running.delete(p.id)));
    }
    showBusy();
    try {
      const m = await running.get(p.id);
      if (box.isConnected) show(m);
    } catch (e) {
      if (box.isConnected) showEmpty(e.message);
      toast('思维导图没生成成功：' + e.message.slice(0, 120), { error: true });
    }
  };

  box.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (a) {
      if (a.dataset.act === 'toggle') {
        localStorage.setItem('pmapClosed', closed() ? '0' : '1');
        box.classList.toggle('closed', closed()); a.textContent = closed() ? '展开' : '收起';
      } else if (a.dataset.act === 'go' || a.dataset.act === 'redo') generate();
      return;
    }
    const lab = e.target.closest('.pm-lab');
    if (lab) { lab.parentElement.classList.toggle('fold'); return; }
    const r = e.target.closest('[data-ref]');
    if (r) {
      const el = doc.getElementById(r.dataset.ref);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const t = el.querySelector('.txt') || el;
      t.classList.remove('pm-flash'); void t.offsetWidth; t.classList.add('pm-flash');
    }
  });

  if (running.has(p.id)) return generate();
  const m = await api.readPaperMap(p.id).catch(() => null);
  if (!box.isConnected) return;
  if (m && m.branches) show(m); else showEmpty();
}
