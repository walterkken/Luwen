// 导入时只处理首页：让本机 AI 读首页文字，抽出题录信息并顺手译好标题和摘要，再拼一页“首页 HTML”。
// 全文（中英切换版）要等用户点“AI 翻译全文”才做，见 pipeline._generate。

const SYSTEM = '你是学术文献的题录整理助手。给你一篇论文 PDF 首页的文字（可能有页眉、脚注、版权声明混在里面；论文可能是英文，也可能是中文期刊/学位论文），' +
  '抽出题录信息。只依据给出的文字，不要编造；没有的字段留空字符串或空数组。只输出 JSON。';

function prompt(front, figures) {
  const figs = (figures || []).length
    ? '\n论文里的图（编号：图题）：\n' + figures.map(f => `${f.n}: ${String(f.caption || '').slice(0, 200)}`).join('\n') + '\n' : '';
  return `PDF 首页文字：\n"""\n${String(front.text || '').slice(0, 9000)}\n"""\n${figs}\n` +
    '输出 JSON：{"lang": "论文正文语言：en 或 zh", "title": "原文题名（英文论文写英文题名，中文论文写中文题名；去掉换行和脚注符号）", ' +
    '"titleEn": "英文题名（中文论文首页常附英文题名；没有就把中文题名译成英文）", "titleZh": "中文题名（英文论文就译成中文）", ' +
    '"authors": ["作者全名，中文作者写中文姓名", ...], "affiliations": ["作者单位", ...], "year": "出版年", ' +
    '"journal": "期刊或会议全称（中文期刊写中文刊名）", "docType": "journal|conference|thesis|other（学位论文写 thesis）", "school": "学位论文的授予单位，没有留空", ' +
    '"doi": "DOI（没有就空）", "abstract": "原文摘要（去掉开头的 Abstract/摘要 字样）", "abstractEn": "英文摘要（中文论文首页附的英文摘要；没有留空）", ' +
    '"abstractZh": "中文摘要（中文论文就是原摘要；英文论文译成学术、通顺的中文，术语准确）", ' +
    '"keywords": ["原文关键词", ...], ' +
    '"method": "方法类别的简短中文标签，例如 图神经网络、物理引导、综述"' +
    (figures && figures.length ? ', "coverFig": "最能代表本文方法的那张图的编号（优先选框架图、结构图、流程图，不要选算例系统图或结果曲线）"' : '') + '}';
}

const str = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const arr = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

/** 用 AI 读首页。没有可用的 AI 时返回 null。 */
async function aiFrontMeta(ai, front, { provider, figures } = {}) {
  if (!ai || !ai.pickOrder().length) return null;
  const r = await ai.completeJson({ label: '首页', system: SYSTEM, prompt: prompt(front, figures), provider, timeoutMs: 180000 });
  const d = r.data || {};
  const zh = d.lang === 'zh' || (d.lang !== 'en' && front.meta && front.meta.lang === 'zh');
  return {
    lang: zh ? 'zh' : 'en',
    title: str(d.title), titleEn: str(d.titleEn), affiliations: arr(d.affiliations).slice(0, 10),
    docType: ['journal', 'conference', 'thesis', 'other'].includes(d.docType) ? d.docType : '', school: str(d.school),
    abstractEn: str(d.abstractEn).replace(/^abstract\W*/i, ''),
    authors: arr(d.authors), year: (str(d.year).match(/(19|20)\d{2}/) || [''])[0],
    journal: str(d.journal), doi: str(d.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''),
    abstract: str(d.abstract).replace(/^(abstract|摘\s*要)\W*/i, ''), keywords: arr(d.keywords).slice(0, 12),
    coverFig: str(String(d.coverFig == null ? '' : d.coverFig)).replace(/^(fig(ure)?\.?|图)\s*/i, ''),
    titleZh: str(d.titleZh), abstractZh: str(d.abstractZh), method: str(d.method).slice(0, 16),
    provider: r.providerName,
  };
}

const esc = (s) => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 首页 HTML：题录 + 中英摘要，单文件，可直接用浏览器打开。 */
function buildFrontHtml(p) {
  const src = [p.journal, p.year, p.volume && `Vol. ${p.volume}`, p.pages].filter(Boolean).join(' · ');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(p.titleZh || p.title)}</title>
<style>
body{margin:0;background:#FBFAF7;color:#1d1d1f;font:16px/1.75 -apple-system,"PingFang SC","Noto Sans SC",sans-serif}
main{max-width:720px;margin:48px auto;padding:0 28px}
h1{font:600 26px/1.35 "New York",Lora,Georgia,serif;margin:0 0 8px}
.zh{font-size:19px;color:#3a3a3c;margin:0 0 16px}
.meta{color:#6e6e73;font-size:14px}.meta a{color:#0A60C8}
h2{font-size:13px;letter-spacing:.06em;color:#6e6e73;margin:34px 0 8px;font-weight:600}
.en{font-family:"New York",Lora,Georgia,serif;font-size:16.5px}
.kw span{display:inline-block;background:#eceae4;border-radius:6px;padding:1px 8px;margin:0 6px 6px 0;font-size:13px}
.note{margin-top:40px;color:#8e8e93;font-size:13px;border-top:1px solid #e5e3dd;padding-top:14px}
</style></head><body><main>
<h1>${esc(p.title)}</h1>${p.lang === 'zh' ? (p.titleEn ? `<p class="zh">${esc(p.titleEn)}</p>` : '') : p.titleZh ? `<p class="zh">${esc(p.titleZh)}</p>` : ''}
<div class="meta">${esc((p.authors || []).join(', '))}${src ? `<br>${esc(src)}` : ''}${p.doi ? `<br>DOI: <a href="https://doi.org/${esc(p.doi)}">${esc(p.doi)}</a>` : ''}</div>
${p.lang === 'zh'
  ? `${p.abstract ? `<h2>摘要</h2><div>${esc(p.abstract)}</div>` : ''}${p.abstractEn ? `<h2>ABSTRACT</h2><div class="en">${esc(p.abstractEn)}</div>` : ''}`
  : `${p.abstract ? `<h2>ABSTRACT</h2><div class="en">${esc(p.abstract)}</div>` : ''}${p.abstractZh ? `<h2>摘要</h2><div>${esc(p.abstractZh)}</div>` : ''}`}
${(p.keywords || []).length ? `<h2>关键词</h2><div class="kw">${p.keywords.map(k => `<span>${esc(k)}</span>`).join('')}</div>` : ''}
<p class="note">这是导入时从 PDF 首页整理出的题录${p.frontBy ? `（${esc(p.frontBy)}）` : ''}。全文中英版在路文里点“AI 翻译全文”生成。</p>
</main></body></html>`;
}

module.exports = { aiFrontMeta, buildFrontHtml };
