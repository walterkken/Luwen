// 期刊指标徽章（IF / SCIE / JCI / Q 分区 / 中科院分区 / Top / 年份 …），配色仿 easyScholar
import { esc } from './util.js';
import { tagColor as tc } from './store.js';

export function badgeList(p) {
  const m = p.metrics || {};
  const out = [];
  const isConf = /proceedings-article|conference/i.test(p.type || '') || /conference|proceedings|symposium|IECON|workshop/i.test(p.journal || '');
  if (m.if) out.push(['if', 'IF ' + m.if]);
  if (m.scie) out.push(['', 'SCIE']);
  if (m.ssci) out.push(['', 'SSCI']);
  if (m.jci) out.push(['jci', 'JCI ' + m.jci]);
  if (m.jcr) out.push(['', String(m.jcr).toUpperCase().replace(/^([1-4])$/, 'Q$1')]);
  if (m.cas) out.push(['', m.cas]);
  if (m.top) out.push(['', m.top === true ? 'Top' : m.top]);
  if (m.ei) out.push(['', 'EI']);
  if (m.pku) out.push(['', '北大核心']);
  if (m.cscd) out.push(['', 'CSCD']);
  if (m.cssci) out.push(['', 'CSSCI']);
  if (m.ccf) out.push(['ccf', 'CCF ' + String(m.ccf).replace(/^CCF\s*/i, '')]);
  (m.extra || []).forEach(x => out.push(['gray', x]));
  if (isConf && !m.if) out.push(['gray', '会议']);
  if (p.year) out.push(['year', p.year]);
  return out;
}

export function badgesHtml(p, { tags = false, cls = 'badges' } = {}) {
  const b = badgeList(p).map(([k, t]) => `<span class="badge ${k}">${esc(t)}</span>`);
  if (tags) (p.tags || []).forEach(t => b.push(`<span class="badge tag"><i class="dot" style="background:${tc(t)}"></i>${esc(t)}</span>`));
  return `<div class="${cls}">${b.join('')}</div>`;
}
