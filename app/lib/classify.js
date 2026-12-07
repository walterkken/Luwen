// 自动归类：新论文的大分类（领域）和小分类（课题）。
//   优先用强模型按固定指令 prompts/分类.md 判断（看题名、摘要 + 已有领域/课题和里面的论文），都不合适时建议新建；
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

const clean = (v, n) => String(v || '').replace(/[\s"“”'‘’《》【】]+/g, ' ').trim().slice(0, n);
const BAD_NAME = /^(其他|其它|综合|未分类|杂项|misc|others?|none|无)$/i;

/**
 * AI 定大分类（领域）和小分类（课题）：强模型 + 固定指令 prompts/分类.md。
 * 已有课题合适就归进去；都不合适时给出建议的新领域/新课题名（是否真的新建由调用方按设置决定）。
 */
async function byAi(ai, paper, profs, { areas = [], order = [], userDir } = {}) {
  const { loadPrompt } = require('./frontpage');
  const byArea = new Map();
  areas.forEach(a => byArea.set(a.name, []));
  profs.forEach((p, i) => { const k = p.area || '未分领域'; if (!byArea.has(k)) byArea.set(k, []); byArea.get(k).push([i, p]); });
  const list = byArea.size
    ? [...byArea].map(([a, items]) => `【领域：${a}】\n` + (items.length ? items.map(([i, p]) => `${i + 1}. ${p.name}\n${p.papers.slice(0, 8).map(x => '   - ' + x.title).join('\n')}`).join('\n') : '   （还没有课题）')).join('\n\n')
    : '（文献库还没有任何领域和课题）';
  const ask = (provider, model, noFallback) => ai.completeJson({
    label: '分类',
    system: loadPrompt('分类', userDir),
    prompt: `已有的领域和课题（课题前是编号）：\n${list}\n\n新论文：\n题名：${paper.title}${paper.titleZh ? `（${paper.titleZh}）` : ''}\n` +
      `${paper.journal ? `期刊：${paper.journal}\n` : ''}${(paper.keywords || []).length ? `关键词：${paper.keywords.join('；')}\n` : ''}${paper.method ? `方法类别：${paper.method}\n` : ''}` +
      `摘要：${(paper.abstract || '').slice(0, 2000)}\n${paper.abstractZh && paper.abstractZh !== paper.abstract ? `中文摘要：${paper.abstractZh.slice(0, 800)}\n` : ''}` +
      `\n课题编号范围 1–${profs.length || 0}；按指令只输出 JSON。`,
    provider, model, noFallback, timeoutMs: 180000,
  });
  let r, lastErr;
  const tries = order.length ? order : [{}];
  for (let i = 0; i < tries.length; i++) {
    try { r = await ask(tries[i].id, tries[i].model, !!tries[i].id && i < tries.length - 1); break; } catch (e) { lastErr = e; }
  }
  if (!r) throw lastErr;
  const d = r.data || {};
  const k = parseInt(d.project, 10);
  const hit = k >= 1 && k <= profs.length ? profs[k - 1] : null;
  const area = clean(d.area, 16);
  const newProject = hit ? '' : clean(d.newProject, 20);
  return {
    projectId: hit ? hit.id : null,
    area: hit ? hit.area : area,
    newArea: !hit && !!d.newArea && !!area && !BAD_NAME.test(area) && !areas.some(a => a.name === area) ? area : '',
    newProject: newProject && !BAD_NAME.test(newProject) && newProject.length >= 2 ? newProject : '',
    topic: clean(d.topic, 80), reason: clean(d.reason, 160),
    method: 'ai', provider: r.providerName,
  };
}

/**
 * 返回 { projectId|null, method: 'ai'|'keywords'|'none', created?: {area?, project?}, suggest?: {area, project} }
 * opts.areaId：拖进某个领域的文献夹时，只在这个领域里选；opts.order：强模型顺序（frontAiOrder）。
 */
async function classify({ library, ai, settings }, paper, { areaId, order, userDir } = {}) {
  let profs = profiles(library, paper.id);
  const snap = library.snapshot();
  let areas = snap.areas || [];
  if (areaId) { profs = profs.filter(p => (snap.projects.find(x => x.id === p.id) || {}).areaId === areaId); areas = areas.filter(a => a.id === areaId); }
  const useAi = ai && settings.get('aiClassify') !== false && order && order.length;
  if (useAi) {
    try {
      const c = await byAi(ai, paper, profs, { areas, order, userDir });
      if (c.projectId || !c.newProject) return c;
      // 都不合适：按设置自动新建，或只记下建议
      if (settings.get('classifyNew') === false) return { ...c, suggest: { area: c.newArea || c.area, project: c.newProject } };
      let ar = areaId ? areas[0] : (areas.find(a => a.name === c.area) || null);
      const created = {};
      if (!ar) { ar = library.addArea(c.newArea || c.area || '未分领域'); created.area = ar.name; }
      const exist = library.snapshot().projects.find(x => x.areaId === ar.id && x.name === c.newProject);
      const pr = exist || library.addProject(c.newProject, ar.id);
      if (!exist) created.project = pr.name;
      return { ...c, projectId: pr.id, area: ar.name, created };
    } catch (_) { /* 退回关键词 */ }
  }
  if (!profs.length) return { projectId: null, method: 'none' };
  return byKeywords(paper, profs);
}

module.exports = { classify, byKeywords, profiles };
