#!/usr/bin/env node
// 展示用的“AI 替身”：模仿 claude -p 的输入输出，答案来自 content.json（事先写好的译文和批注），用来给 README 截图。
if (process.argv.includes('--version')) { console.log('2.1.0 (showcase)'); process.exit(0); }
const C = require('./content.json');
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const ZH = new Map();
const add = (en, zh) => en && ZH.set(norm(en), zh);
add(C.meta.title, C.meta.titleZh); add(C.meta.abstract, C.meta.abstractZh);
add('Abstract', '摘要'); add('Fig. 1', '图 1');
C.paras.forEach(p => { add(p.en, p.zh); if (p.sec) { add(p.sec, p.secZh); add(p.sec.replace(/^[IVX]+\.\s*/, ''), p.secZh.replace(/^.+?、/, '')); const t = p.sec.replace(/^[IVX]+\.\s*/, ''); add(t[0] + t.slice(1).toLowerCase(), p.secZh.replace(/^.+?、/, '')); } });
C.figs.forEach(f => { add(f.caption, f.captionZh); add(f.caption.replace(/^Fig\. \d+\.\s*/, ''), f.captionZh.replace(/^图 \d+\s*/, '')); });
add('Index Terms-' + C.meta.keywords.join(', ') + '.', '关键词：' + ['双语阅读', '眼动追踪', '机器翻译', '学术阅读'].join('；'));
function zhOf(en) {
  const k = norm(en);
  if (ZH.has(k)) return ZH.get(k);
  for (const [e, z] of ZH) if (e.length > 20 && (k.startsWith(e.slice(0, 40)) || e.startsWith(k.slice(0, 40)))) return z;
  return en;
}
function paraOf(en) {
  const k = norm(en);
  return C.paras.find(p => norm(p.en) === k || k.startsWith(norm(p.en).slice(0, 40)));
}
let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
  const args = process.argv.slice(2);
  if (args.includes('--input-format')) {   // 带首页截图的调用：取出文字部分
    const msg = JSON.parse(input.trim().split('\n')[0]);
    input = msg.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
  }
  const sys = args[args.indexOf('--system-prompt') + 1] || '';
  let reply;
  if (/术语表/.test(sys) && /统一术语/.test(sys)) reply = { terms: C.terms };
  else if (/逐段分析论证结构/.test(sys)) {
    const items = JSON.parse(input.split('\n').find(l => l.startsWith('[{')));
    reply = { items: items.map(x => { const p = paraOf(x.en);
      return p ? { id: x.id, func: p.func, role: p.role, note: p.note, highlights: p.hl.map(([text, kind]) => ({ text, kind })) }
        : /^Index Terms/.test(x.en) ? { id: x.id, func: '关键词', role: '给出检索用的关键词，帮助读者判断论文范围。', note: '关键词覆盖了方法（眼动）和主题（双语阅读），检索友好。', highlights: [] }
        : { id: x.id, func: '摘要', role: '概括全文：问题、方法、主要数字和主张。', note: '摘要把核心数字都给出来了，读者 30 秒就能判断要不要细读。', highlights: [{ text: 'cut reading time by 31%', kind: 'evidence' }] }; }) };
  } else if (/整体论证结构/.test(sys)) reply = C.overview;
  else if (/题录整理/.test(sys)) {
    const m = C.meta;
    reply = { lang: 'en', title: m.title, titleZh: m.titleZh, authors: m.authors, affiliations: [m.affil], year: m.year, journal: m.journal, docType: 'journal',
      doi: '', abstract: m.abstract, abstractZh: m.abstractZh, keywords: m.keywords, keywordsZh: m.keywordsZh || ['双语阅读', '眼动追踪', '机器翻译', '学术阅读'], method: m.method,
      volume: '12', issue: '3', pages: '101-112', body: [] };
    let sec = '';
    for (const q of C.paras.slice(0, 3)) {
      if (q.sec && q.sec !== sec) { reply.body.push({ type: 'h', text: q.sec, zh: q.secZh || '' }); sec = q.sec; }
      reply.body.push({ type: 'p', text: q.en, zh: q.zh });
    }
    const delay = +process.env.SHOWCASE_FRONT_DELAY || 0;
    if (delay) { const r = reply; reply = null; return setTimeout(() => out(r), delay); }
  } else if (/期刊信息查询助手/.test(sys)) {
    reply = { if: '4.2', ifYear: '2024', jcr: 'Q1', cas: '中科院2区', scie: 'SCIE', ssci: 'SSCI', publisher: 'Demo Academic Press（虚构）',
      sources: [{ url: 'https://example.org/demo-journal', title: 'Journal of Demonstration Science（虚构）', fields: ['if', 'jcr', 'cas'] }] };
  } else if (/整理文献库/.test(sys)) reply = { project: 1, reason: '研究的是怎么读论文' };
  else if (/你是校对/.test(sys)) reply = { fixed: [] };
  else if (input.trim().startsWith('[')) reply = { zh: JSON.parse(input).map(zhOf) };
  else reply = { en: 'transient stability' };
  out(reply);
});
function out(reply) {
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '```json\n' + JSON.stringify(reply) + '\n```' }));
}
