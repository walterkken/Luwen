// 记录每篇论文看了几次、看了多久（存在论文记录的 readCount / readSec），文献星云图用它决定星星的亮度。
// 只算真的在看的时间：阅读页开着、窗口在最前面、电脑没有闲置。数据只留在本机文献库里。
import { api } from './api.js';
import { state, subscribe, paper } from './store.js';

const TICK = 15;                    // 每 15 秒记一次
const FLUSH = 60;                   // 攒够 1 分钟写一次盘
const IDLE = 180;                   // 超过 3 分钟没碰鼠标键盘，当作人走开了
const MIN_VISIT = 10;               // 停留不到 10 秒是点错了，不算看过
const SAME_VISIT = 10 * 60 * 1000;  // 10 分钟内回到同一篇，算同一次

let cur = null;                     // { id, since, sec, counted }
const lastVisit = new Map();        // 论文 id → 上次离开的时间
const reading = () => document.visibilityState === 'visible' && document.hasFocus();

function add(until) {
  if (cur.since) cur.sec += (until - cur.since) / 1000;
  cur.since = reading() ? until : 0;
}

/** 攒下的时间记到论文上。界面里的记录同步更新，这样回到星云图时马上变亮 */
function flush() {
  const visit = !cur.counted && cur.sec >= MIN_VISIT;
  if (!cur.counted && !visit) return;
  const seconds = Math.round(cur.sec), p = paper(cur.id);
  cur.sec = 0; cur.counted = true;
  if (!p || (!seconds && !visit)) return;
  p.readSec = (p.readSec || 0) + seconds;
  if (visit) p.readCount = (p.readCount || 0) + 1;
  api.logReading(cur.id, { seconds, visit }).catch(() => {});
}

function onRoute() {
  const id = state.route.view === 'reader' ? state.route.id : null;
  if ((cur && cur.id) === id) return;
  if (cur) { add(Date.now()); flush(); if (cur.counted) lastVisit.set(cur.id, Date.now()); }
  cur = id ? { id, since: reading() ? Date.now() : 0, sec: 0, counted: Date.now() - (lastVisit.get(id) || 0) < SAME_VISIT } : null;
}

async function tick() {
  if (!cur) return;
  const c = cur, idle = await api.idleSeconds().catch(() => 0);
  if (cur !== c) return;
  if (idle > IDLE) c.since = 0; else add(Date.now());
  if (c.sec >= FLUSH) flush();
}

/** 要在总渲染订阅之前调用：离开阅读页时先记账，再画文献库 */
export function initReadingLog() {
  subscribe(onRoute);
  setInterval(tick, TICK * 1000);
  const pause = () => { if (cur) { add(Date.now()); flush(); } };
  document.addEventListener('visibilitychange', pause);
  window.addEventListener('beforeunload', pause);
}

/** “看过 3 次 · 共 1 小时 5 分” */
export function readingText(p) {
  const n = p.readCount || (p.lastRead ? 1 : 0), min = Math.round((p.readSec || 0) / 60);
  if (!n) return '还没看过';
  const time = min >= 60 ? `${Math.floor(min / 60)} 小时${min % 60 ? ` ${min % 60} 分` : ''}` : min ? `${min} 分钟` : '';
  return `看过 ${n} 次${time ? ' · 共 ' + time : ''}`;
}
