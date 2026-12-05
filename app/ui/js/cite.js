// 参考文献格式：用文献库里的题录（作者、期刊、卷期页、DOI）生成 GB/T 7714、IEEE、APA、MLA、BibTeX、RIS。
// 纯函数，方便以后在别处（文献库右键、批量导出）复用。

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** "Cunhao Zhu" / "Zhu, Cunhao" → { family: 'Zhu', given: 'Cunhao' } */
export function splitName(full) {
  const s = clean(full);
  // 中文姓名（张三 / 张 三 / 欧阳 修）整体作为姓，不拆、不倒置
  if (/[\u3400-\u9fff]/.test(s)) return { family: s.replace(/\s+/g, ''), given: '', cjk: true };
  if (s.includes(',')) { const [f, g] = s.split(',', 2); return { family: clean(f), given: clean(g) }; }
  const parts = s.split(' ');
  if (parts.length === 1) return { family: s, given: '' };
  // 姓前缀：van der / de / von …
  let i = parts.length - 1;
  while (i > 1 && /^(van|von|der|de|da|di|del|la|le)$/i.test(parts[i - 1])) i--;
  return { family: parts.slice(i).join(' '), given: parts.slice(0, i).join(' ') };
}
const initials = (given, dot = true, sep = ' ') => given.split(/[\s-]+/).filter(Boolean)
  .map(g => g[0].toUpperCase() + (dot ? '.' : '')).join(dot ? sep : sep === ' ' ? ' ' : sep);

function info(p) {
  const authors = (p.authors || []).map(splitName).filter(a => a.family);
  const isThesis = /thesis|dissertation|学位/i.test(p.type || '');
  const isConf = /proceedings|conference/i.test(p.type || '') || /conference|proceedings|symposium|congress/i.test(p.journal || '');
  return {
    authors, isConf, isThesis, school: clean(p.school),
    degree: /硕士|master/i.test(p.degree || p.type || '') ? 'master' : 'phd',
    title: clean(p.title).replace(/\.$/, ''),
    journal: clean(p.journal),
    // 只有像正式缩写（带点，如 IEEE Trans. Power Syst.）才用缩写；库里的简称（如 IEEE TPWRS）不是 IEEE 认可的写法
    short: /\./.test(p.journalShort || '') ? clean(p.journalShort) : clean(p.journal),
    year: clean(p.year), vol: clean(p.volume), no: clean(p.issue), pages: clean(p.pages).replace(/--?/g, '–'),
    doi: clean(p.doi),
  };
}

// GB/T 7714—2015：ZHU C, MEI S, ZHANG X, 等. 题名[J]. 刊名, 2024, 39(1): 1-13. DOI:…
function gbt(p) {
  const x = info(p);
  const zh = /[一-龥]/.test(x.title);
  const names = x.authors.map(a => /[一-龥]/.test(a.family) ? a.family + a.given : `${a.family.toUpperCase()} ${initials(a.given, false, ' ')}`.trim());
  const au = names.length > 3 ? names.slice(0, 3).join(', ') + (zh ? ', 等' : ', et al') : names.join(', ');
  if (x.isThesis) return `${au}. ${x.title}[D]. ${x.school || x.journal}${x.year ? ', ' + x.year : ''}.`;
  let s = `${au}. ${x.title}[${x.isConf ? 'C' : 'J'}]. ${x.journal}`;
  if (x.year) s += `, ${x.year}`;
  if (x.vol) s += `, ${x.vol}`;
  if (x.no) s += `(${x.no})`;
  if (x.pages) s += `: ${x.pages.replace('–', '-')}`;
  s += '.';
  if (x.doi) s += ` DOI:${x.doi}.`;
  return s;
}

// IEEE：C. Zhu, S. Mei, and X. Zhang, “Title,” IEEE Trans. Power Syst., vol. 39, no. 1, pp. 1–13, 2024, doi: ….
function ieee(p) {
  const x = info(p);
  const names = x.authors.map(a => `${initials(a.given)} ${a.family}`.trim());
  const au = names.length > 6 ? names[0] + ' et al.' : names.length > 1 ? names.slice(0, -1).join(', ') + (names.length > 2 ? ',' : '') + ' and ' + names[names.length - 1] : names[0] || '';
  const parts = [`${au}, “${x.title},” ${x.isConf ? 'in ' : ''}${x.short}`];
  if (x.vol) parts.push(`vol. ${x.vol}`);
  if (x.no) parts.push(`no. ${x.no}`);
  if (x.pages) parts.push(`${/[–-]/.test(x.pages) ? 'pp.' : 'p.'} ${x.pages}`);
  if (x.year) parts.push(x.year);
  if (x.doi) parts.push(`doi: ${x.doi}`);
  return parts.join(', ') + '.';
}

// APA 第 7 版：Zhu, C., Mei, S., & Zhang, X. (2024). Title. Journal, 39(1), 1–13. https://doi.org/…
function apa(p) {
  const x = info(p);
  const names = x.authors.map(a => `${a.family}, ${initials(a.given)}`.replace(/, $/, ''));
  let au;
  if (names.length <= 1) au = names[0] || '';
  else if (names.length <= 20) au = names.slice(0, -1).join(', ') + ', & ' + names[names.length - 1];
  else au = names.slice(0, 19).join(', ') + ', … ' + names[names.length - 1];
  let s = `${au} (${x.year || 'n.d.'}). ${x.title}. ${x.journal}`;
  if (x.vol) s += `, ${x.vol}`;
  if (x.no) s += `(${x.no})`;
  if (x.pages) s += `, ${x.pages}`;
  s += '.';
  if (x.doi) s += ` https://doi.org/${x.doi}`;
  return s;
}

// MLA 第 9 版：Zhu, Cunhao, et al. “Title.” Journal, vol. 39, no. 1, 2024, pp. 1–13, https://doi.org/….
function mla(p) {
  const x = info(p);
  const a = x.authors;
  const first = a[0] ? `${a[0].family}, ${a[0].given}`.replace(/, $/, '') : '';
  const au = a.length > 2 ? first + ', et al' : a.length === 2 ? `${first}, and ${a[1].given} ${a[1].family}` : first;
  const parts = [x.journal];
  if (x.vol) parts.push(`vol. ${x.vol}`);
  if (x.no) parts.push(`no. ${x.no}`);
  if (x.year) parts.push(x.year);
  if (x.pages) parts.push(`pp. ${x.pages}`);
  if (x.doi) parts.push(`https://doi.org/${x.doi}`);
  return `${au}. “${x.title}.” ${parts.join(', ')}.`;
}

export function citeKey(p) {
  const x = info(p);
  const fam = (x.authors[0] ? x.authors[0].family : 'anon').toLowerCase().replace(/[^a-z\u3400-\u9fff]/g, '') || 'anon';
  const word = (x.title.toLowerCase().match(/[a-z]{4,}/g) || ['paper']).find(w => !/^(with|from|based|using|towards?|novel|study|approach)$/.test(w)) || 'paper';
  return fam + (x.year || '') + word;
}

function bibtex(p) {
  const x = info(p);
  const b = (s) => String(s).replace(/([&%$#_])/g, '\\$1');
  const f = [
    ['author', x.authors.map(a => `${a.family}, ${a.given}`.replace(/, $/, '')).join(' and ')],
    ['title', `{${b(x.title)}}`],
    x.isThesis ? ['school', b(x.school || x.journal)] : [x.isConf ? 'booktitle' : 'journal', b(x.journal)],
    ['year', x.year], ['volume', x.vol], ['number', x.no], ['pages', x.pages.replace('–', '--')], ['doi', x.doi],
  ].filter(([, v]) => v);
  const kind = x.isThesis ? (x.degree === 'master' ? 'mastersthesis' : 'phdthesis') : x.isConf ? 'inproceedings' : 'article';
  return `@${kind}{${citeKey(p)},\n${f.map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}`;
}

function ris(p) {
  const x = info(p);
  const [sp, ep] = x.pages.split('–');
  const l = [['TY', x.isThesis ? 'THES' : x.isConf ? 'CONF' : 'JOUR'], ...x.authors.map(a => ['AU', `${a.family}, ${a.given}`.replace(/, $/, '')]),
    ['TI', x.title], [x.isConf ? 'T2' : 'JO', x.journal], ['PY', x.year], ['VL', x.vol], ['IS', x.no], ['SP', sp], ['EP', ep], ['DO', x.doi], ['ER', '']];
  return l.filter(([k, v]) => v || k === 'ER').map(([k, v]) => `${k}  - ${v || ''}`.trimEnd()).join('\n');
}

export const STYLES = [
  { id: 'gbt', name: 'GB/T 7714', fn: gbt },
  { id: 'ieee', name: 'IEEE', fn: ieee },
  { id: 'apa', name: 'APA', fn: apa },
  { id: 'mla', name: 'MLA', fn: mla },
  { id: 'bibtex', name: 'BibTeX', fn: bibtex, ext: 'bib', code: true },
  { id: 'ris', name: 'RIS', fn: ris, ext: 'ris', code: true },
];

export function cite(p, style) {
  const s = STYLES.find(x => x.id === style);
  return s ? s.fn(p) : '';
}
