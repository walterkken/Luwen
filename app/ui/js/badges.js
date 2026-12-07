// 期刊指标徽章（IF / SCIE / JCI / Q 分区 / 中科院分区 / Top / 年份 …），配色仿 easyScholar
import { esc } from './util.js';
import { tagColor as tc } from './store.js';

export function badgeList(p) {
  const m = p.metrics || {};
  const out = [];
  const isConf = /proceedings-article|conference/i.test(p.type || '') || /conference|proceedings|symposium|IECON|workshop/i.test(p.journal || '');
  if (m.if) out.push(['if', 'IF ' + m.if, 'if']);
  if (m.scie) out.push(['', 'SCIE', 'scie']);
  if (m.ssci) out.push(['', 'SSCI', 'ssci']);
  if (m.jci) out.push(['jci', 'JCI ' + m.jci, 'jci']);
  if (m.jcr) out.push(['', String(m.jcr).toUpperCase().replace(/^([1-4])$/, 'Q$1'), 'jcr']);
  if (m.cas) out.push(['', m.cas, 'cas']);
  if (m.top) out.push(['', m.top === true ? 'Top' : m.top, 'top']);
  if (m.ei) out.push(['', 'EI', 'ei']);
  if (m.pku) out.push(['', '北大核心', 'pku']);
  if (m.cscd) out.push(['', 'CSCD', 'cscd']);
  if (m.cssci) out.push(['', 'CSSCI', 'cssci']);
  if (m.ccf) out.push(['ccf', 'CCF ' + String(m.ccf).replace(/^CCF\s*/i, ''), 'ccf']);
  (m.extra || []).forEach(x => out.push(['gray', x]));
  if (isConf && !m.if) out.push(['gray', '会议']);
  if (p.year) out.push(['year', p.year]);
  return out;
}

/** 鼠标停在徽章上显示来源：easyScholar / 手动 / 联网查到的网页 */
function srcTitle(m, f) {
  if (!m || !f) return '';
  if (m.web && m.by && m.by[f]) return '来源：' + m.by[f].map(i => (m.sources[i - 1] || {}).title || (m.sources[i - 1] || {}).url).filter(Boolean).join('；');
  return m.source ? '来源：' + m.source : '';
}

export function badgesHtml(p, { tags = false, cls = 'badges' } = {}) {
  const b = badgeList(p).map(([k, t, f]) => `<span class="badge ${k}"${srcTitle(p.metrics, f) ? ` title="${esc(srcTitle(p.metrics, f))}"` : ''}>${esc(t)}</span>`);
  if (tags) (p.tags || []).forEach(t => b.push(`<span class="badge tag"><i class="dot" style="background:${tc(t)}"></i>${esc(t)}</span>`));
  return `<div class="${cls}">${b.join('')}</div>`;
}
