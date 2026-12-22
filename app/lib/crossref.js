// 用 DOI（或标题）到 Crossref 查标题、作者、年份、期刊、卷期页。免费、无需 Key。
const UA = 'Luwen/0.3 (desktop paper reader)';

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Crossref ' + r.status);
  return r.json();
}

function stripJats(s) {
  return (s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/^\s*Abstract\s*/i, '').trim();
}

function fromMessage(m) {
  const date = (m.issued && m.issued['date-parts'] && m.issued['date-parts'][0]) ||
    (m['published-print'] && m['published-print']['date-parts'][0]) || [];
  return {
    title: (m.title || [])[0] || '',
    authors: (m.author || []).map(a => [a.given, a.family].filter(Boolean).join(' ') || a.name).filter(Boolean),
    year: date[0] ? String(date[0]) : '',
    month: date[1] || null,
    journal: (m['container-title'] || [])[0] || '',
    journalShort: (m['short-container-title'] || [])[0] || '',
    volume: m.volume || '',
    issue: m.issue || '',
    pages: m.page || '',
    doi: m.DOI || '',
    publisher: m.publisher || '',
    type: m.type || '',
    issn: (m.ISSN || [])[0] || '',
    abstractCrossref: stripJats(m.abstract),
    references: (m.reference || []).map(fromReference).filter(r => r.d || r.t),
  };
}

/** 参考文献条目，字段名取短是因为一篇有几十上百条：d=DOI t=题名 y=年份 a=第一作者 */
function fromReference(r) {
  const out = {};
  if (r.DOI) out.d = r.DOI.toLowerCase();
  const t = stripJats(r['article-title'] || r['volume-title'] || r.unstructured).slice(0, 240);
  if (t) out.t = t;
  if (r.year) out.y = r.year;
  if (r.author) out.a = r.author;
  return out;
}

async function byDoi(doi) {
  const j = await getJson('https://api.crossref.org/works/' + encodeURIComponent(doi));
  return fromMessage(j.message);
}

function norm(s) { return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

function similar(a, b) {
  const A = new Set(norm(a).split(' ')), B = new Set(norm(b).split(' '));
  if (!A.size || !B.size) return 0;
  let n = 0; A.forEach(w => { if (B.has(w)) n++; });
  return n / Math.max(A.size, B.size);
}

async function byTitle(title) {
  if (!title || title.length < 15) return null;
  const j = await getJson('https://api.crossref.org/works?rows=3&query.bibliographic=' + encodeURIComponent(title));
  const items = (j.message && j.message.items) || [];
  for (const it of items) {
    const t = (it.title || [])[0] || '';
    if (similar(t, title) > 0.8) return fromMessage(it);
  }
  return null;
}

module.exports = { byDoi, byTitle, similar };
