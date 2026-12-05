// 期刊指标：easyScholar 开放接口（需要在 easyscholar.cc 个人中心申请 SecretKey）。
// 查到后按期刊名缓存在 library.json 的 journals 里；也可以在界面里手动改。
//
// 统一字段（徽章就按这些画）：
//   if   影响因子        jcr  JCR 分区 Q1–Q4      jci  JCI
//   cas  中科院分区（如“工程技术1区”）            top  是否 Top
//   scie / ssci / ei     收录                      ccf  CCF 等级
//   extra  其它想显示的自定义徽章 [{label, color}]

const KEYMAP = {
  sciif: 'if', sci: 'jcr', jci: 'jci', sciUp: 'cas', sciUpTop: 'top', sciBase: 'casBase',
  eii: 'ei', ssci: 'ssci', ccf: 'ccf', esi: 'esi', cscd: 'cscd', pku: 'pku', cssci: 'cssci',
};

function normalize(rank) {
  const all = (rank && rank.officialRank && (rank.officialRank.all || rank.officialRank.select)) || {};
  const m = {};
  for (const [k, v] of Object.entries(all)) {
    if (KEYMAP[k] && v) m[KEYMAP[k]] = String(v);
  }
  if (m.if || m.jcr) m.scie = 'SCIE';
  if (m.top) m.top = /top/i.test(m.top) || m.top === '是' ? 'Top' : m.top;
  m.source = 'easyScholar';
  m.raw = all;
  return m;
}

async function lookup(journal, key) {
  if (!key) throw new Error('未设置 easyScholar SecretKey（设置 → 期刊指标）');
  if (!journal) throw new Error('这篇文献没有期刊名');
  const url = 'https://www.easyscholar.cc/open/getPublicationRank?secretKey=' + encodeURIComponent(key) +
    '&publicationName=' + encodeURIComponent(journal);
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (j.code !== 200 || !j.data) throw new Error('easyScholar：' + (j.msg || r.status));
  return normalize(j.data);
}

module.exports = { lookup, normalize };
