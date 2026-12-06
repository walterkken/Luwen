// 自动归类：新论文属于哪个课题（项目）。
//   优先用本机 AI（看项目名 + 每个项目里已有论文的标题，判断归属）；
//   AI 不可用或失败时，按关键词相似度；都不够像就返回 null（界面上放进“其他”）。

const STOP = new Set(('a an the of for and or in on to with by from via at as is are be based using use new study approach method methods ' +
  'towards toward analysis model models system systems power paper data learning deep machine network networks').split(' '));

function words(s) {
  const t = String(s || '').toLowerCase();
  const out = t.replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/).filter(w => w.length > 2 && !STOP.has(w));
  // 中文没有空格：取相邻两字（二元组）当词，"暂态稳定评估" → 暂态/态稳/稳定/定评/评估
  for (const run of t.match(/[\u3400-\u9fff]+/g) || []) for (let i = 0; i + 1 < run.length; i++) out.push(run.slice(i, i + 2));
  return out;
}
function bag(texts) {
  const m = new Map();
  for (const t of texts) for (const w of words(t)) m.set(w, (m.get(w) || 0) + 1);
  return m;
}
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (const [, v] of a) na += v * v;
  for (const [, v] of b) nb += v * v;
  for (const [w, v] of a) if (b.has(w)) dot += v * b.get(w);
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function profiles(library, excludeId) {
  const { projects, papers } = library.snapshot();
  const areas = library.snapshot().areas || [];
  return projects.map(pr => {
    const area = areas.find(a => a.id === pr.areaId);
    const ps = papers.filter(p => p.id !== excludeId && (p.projects || []).includes(pr.id));
    return { id: pr.id, name: pr.name, area: area ? area.name : '', papers: ps, bag: bag([pr.name, pr.name, area ? area.name : '', ...ps.map(p => [p.title, p.titleZh, (p.tags || []).join(' '), (p.abstract || '').slice(0, 600)].join(' '))]) };
  });
}

function byKeywords(paper, profs) {
  const kw = [...(paper.keywords || []), ...(paper.keywordsZh || [])].join(' ');
  const me = bag([paper.title, paper.title, paper.titleZh, paper.titleZh, kw, kw, paper.method || '', (paper.abstract || '').slice(0, 1500), (paper.abstractZh || '').slice(0, 800)]);
  const scored = profs.map(p => ({ id: p.id, name: p.name, score: cosine(me, p.bag) })).sort((a, b) => b.score - a.score);
  const best = scored[0];
  // 太不像、或前两名几乎一样 → 不硬分
  if (!best || best.score < 0.08 || (scored[1] && best.score - scored[1].score < 0.01)) return { projectId: null, method: 'keywords', score: best ? best.score : 0 };
  return { projectId: best.id, method: 'keywords', score: +best.score.toFixed(3) };
}

async function byAi(ai, paper, profs) {
  // 按领域分组列出课题：先判断领域，再判断课题
  const byArea = new Map();
  profs.forEach((p, i) => { const k = p.area || '未分领域'; if (!byArea.has(k)) byArea.set(k, []); byArea.get(k).push([i, p]); });
  const list = [...byArea].map(([a, items]) => `【领域：${a}】\n` + items.map(([i, p]) => `${i + 1}. ${p.name}\n${p.papers.slice(0, 8).map(x => '   - ' + x.title).join('\n')}`).join('\n')).join('\n\n');
  const r = await ai.completeJson({
    label: '归类',
    system: '你帮研究生整理文献库。文献库分“领域 → 课题 → 论文”三层。先判断新论文属于哪个领域，再在该领域里根据课题名和课题里已有的论文判断属于哪个课题。只输出 JSON。',
    prompt: `课题：\n${list}\n\n新论文（AI 解析首页得到的信息）：\n标题：${paper.title}${paper.titleZh ? `（${paper.titleZh}）` : ''}\n` +
      `${paper.journal ? `期刊：${paper.journal}\n` : ''}${(paper.keywords || []).length ? `关键词：${paper.keywords.join('；')}\n` : ''}${paper.method ? `方法类别：${paper.method}\n` : ''}` +
      `摘要：${(paper.abstract || '').slice(0, 1500)}\n\n` +
      `输出 {"area": "领域名，都不合适填空字符串", "project": 课题编号（1–${profs.length}），领域对了但没有合适的课题、或都不合适填 0, "reason": "一句话理由"}`,
    timeoutMs: 120000,
  });
  const k = parseInt(r.data.project, 10);
  return { projectId: k >= 1 && k <= profs.length ? profs[k - 1].id : null, area: String(r.data.area || ''), method: 'ai', provider: r.providerName, reason: String(r.data.reason || '').slice(0, 120) };
}

/** 返回 { projectId|null, method: 'ai'|'keywords', ... } */
async function classify({ library, ai, settings }, paper, { areaId } = {}) {
  let profs = profiles(library, paper.id);
  if (areaId) { const pr = library.snapshot().projects; profs = profs.filter(p => (pr.find(x => x.id === p.id) || {}).areaId === areaId); }
  if (!profs.length) return { projectId: null, method: 'none' };
  const useAi = ai && settings.get('aiClassify') !== false && ai.pickOrder().length;
  if (useAi) {
    try { return await byAi(ai, paper, profs); } catch (_) { /* 退回关键词 */ }
  }
  return byKeywords(paper, profs);
}

module.exports = { classify, byKeywords, profiles };
