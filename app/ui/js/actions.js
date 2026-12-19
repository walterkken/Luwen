// 对文献的操作：导入、打开阅读、生成、右键菜单、编辑信息/标签/项目/期刊指标
import { api } from './api.js';
import { state, go, paper, render, refresh } from './store.js';
import { esc, menu, modal, toast, confirmBox, prompt } from './util.js';

const ENGINE_LABEL = { 'google-free': 'Google 免费', google: 'Google', deepl: 'DeepL', claude: 'Claude', zhipu: '智谱 GLM', deepseek: 'DeepSeek', qwen: '通义千问', local: '本机模型', custom: '自定义接口', none: '不翻译', manual: '人工精译', ai: 'AI 流程' };
export const engineLabel = (e) => (e === 'ai' && aiActiveName() ? 'AI：' + aiActiveName() : ENGINE_LABEL[e] || e);

/** 当前 AI 流程会用的工具名（没检测到返回空） */
export function aiActiveName() {
  const ai = state.ai;
  if (!ai || !ai.active) return '';
  const t = (ai.tools || []).find(x => x.id === ai.active);
  return t ? t.name : '';
}

// ---------------- 导入
export async function importPaths(paths, projectId, extra = {}) {
  paths = (paths || []).filter(p => /\.pdf$/i.test(p));
  if (!paths.length) return;
  toast(`开始导入 ${paths.length} 篇 PDF…`, { key: 'import', pct: 1 });
  // 只导入一篇时：放进库后马上打开，看着 AI 解析首页
  const res = await api.importPdfs(paths, { projectId, open: paths.length === 1, ...extra });
  const ok = res.filter(r => r.paper && !r.duplicate).length;
  const dup = res.filter(r => r.duplicate).length;
  const bad = res.filter(r => r.error);
  toast(`导入完成：新增 ${ok} 篇${dup ? `，${dup} 篇已在库中` : ''}${bad.length ? `，${bad.length} 篇失败` : ''}`, { key: 'import', error: !!bad.length });
  // 告诉用户每篇归到了哪里
  const where = (pp) => { const pr = (pp.projects || []).map(i => state.lib.projects.find(x => x.id === i)).find(Boolean); return pr ? `“${pr.name}”` : '“其他（未归类）”'; };
  const added = res.filter(r => r.paper && !r.duplicate).map(r => r.paper);
  if (added.length === 1) toast(`已归到${where(added[0])}。不对的话右键论文 → 重新自动归类，或在“加入项目”里改`);
  else if (added.length > 1) {
    const cnt = new Map(); added.forEach(pp => cnt.set(where(pp), (cnt.get(where(pp)) || 0) + 1));
    toast('归类结果：' + [...cnt].map(([k, n]) => `${k} ${n} 篇`).join('，'));
  }
  bad.forEach(b => toast(`${b.file.split(/[\\/]/).pop()}：${b.error}`, { error: true }));
  const first = res.find(r => r.paper);
  if (first) state.selected = first.paper.id;
  render();
}

export async function reclassify(id) {
  toast('正在自动归类…', { key: 'cls-' + id, pct: 30 });
  try {
    const r = await api.classifyPaper(id);
    toast(r.project ? `已归到“${r.project.name}”${r.reason ? '：' + r.reason : ''}` : '没找到合适的课题，放进了“其他（未归类）”', { key: 'cls-' + id });
  } catch (e) { toast('自动归类失败：' + e.message, { key: 'cls-' + id, error: true }); }
}

export async function importDialog(projectId) {
  const paths = await api.pickPdfs();
  return importPaths(paths, projectId);
}

// ---------------- 阅读 / 生成
export function openReader(id) {
  const p = paper(id);
  if (!p) return;
  go({ view: 'reader', id });   // 还没整理全文的：先看首页题录，要全文再点“AI 翻译全文”
}

export async function generate(id, opts = {}) {
  const p = paper(id);
  if (!p) return;
  if (p.engine === 'manual' && !(await confirmBox('覆盖人工精译版？',
    '这篇的中英版是之前人工精译导入的。重新生成会用机器翻译覆盖它（双栏批注版不受影响）。', '仍然重新生成', true))) return;
  state.jobs[id] = { stage: 'generate', pct: 1, message: '排队中' };
  render();
  try {
    await api.generate(id, opts);
    toast('已生成：' + (paper(id).titleZh || paper(id).title));
  } catch (e) {
    toast('生成失败：' + e.message, { error: true });
  } finally {
    delete state.jobs[id];
    await refresh();
  }
}

export function generateMenu(id, x, y) {
  const s = state.settings;
  menu([
    { header: '选择翻译方式' },
    ...(aiActiveName() && s.engine !== 'ai' ? [{ label: `AI 流程：${aiActiveName()}（术语表→翻译→校对）`, action: () => generate(id, { engine: 'ai' }) }] : []),
    { label: `快速：${engineLabel(s.engine)}（默认）`, action: () => generate(id, { engine: s.engine }) },
    { label: `精翻：${engineLabel(s.importantEngine || 'claude')}`, action: () => generate(id, { engine: s.importantEngine || 'claude' }) },
    '-',
    { label: '重新解析 PDF 后再生成', action: () => generate(id, { reextract: true }) },
    { label: '忽略缓存，全部重新翻译', action: () => generate(id, { retranslate: true }) },
  ], x, y);
}

// ---------------- 右键菜单
export function paperMenu(id, x, y) {
  const p = paper(id);
  if (!p) return;
  state.selected = id; render();
  const projects = state.lib.projects;
  const inProj = new Set(p.projects || []);
  menu([
    { label: p.status === 'ready' ? '打开阅读' : '看首页题录', key: '↵', action: () => openReader(id) },
    ...(p.status !== 'ready' && aiActiveName() ? [{ label: `AI 翻译全文（${aiActiveName()}）`, action: () => generate(id, { engine: 'ai' }) }] : []),
    { label: p.status === 'ready' ? '重新生成…' : '其他生成方式…', action: () => generateMenu(id, x + 20, y + 20) },
    '-',
    { label: '编辑信息、标签、指标…', action: () => editPaper(id) },
    { label: '重新自动归类', disabled: !projects.length, action: () => reclassify(id) },
    ...(projects.length ? [{ header: '加入项目' }] : []),
    ...projects.map(pr => ({ label: (inProj.has(pr.id) ? '✓ ' : '　') + pr.name, action: () => toggleProject(id, pr.id) })),
    { label: '　新建项目并加入…', action: async () => { const n = await prompt('新项目名称'); if (n) { const pr = await api.addProject(n); await toggleProject(id, pr.id); } } },
    '-',
    { label: '查询期刊指标（easyScholar）', disabled: !p.journal, action: () => lookupMetrics(id) },
    { label: '打开原文 PDF', action: () => api.openPdf(id) },
    { label: '在 Finder 中显示', action: () => api.reveal(id) },
    { label: '用浏览器打开中英版', disabled: !p.html, action: () => api.openHtmlInBrowser(id) },
    ...(p.annotated ? [{ label: '用浏览器打开双栏批注版', action: () => api.openHtmlInBrowser(id, 'annotated') }] : []),
    { label: '导出中英版 HTML…', disabled: !p.html, action: () => api.exportHtml(id) },
    '-',
    { label: '从文献库移除…', action: () => removePaper(id) },
  ], x, y);
}

export async function toggleProject(id, projectId) {
  const p = paper(id);
  const set = new Set(p.projects || []);
  set.has(projectId) ? set.delete(projectId) : set.add(projectId);
  await api.updatePaper(id, { projects: [...set] });
}

export async function lookupMetrics(id) {
  try {
    toast('查询期刊指标…', { key: 'metric' });
    await api.lookupMetrics(id);
    toast('期刊指标已更新', { key: 'metric' });
  } catch (e) { toast(e.message, { key: 'metric', error: true }); }
}

export async function removePaper(id) {
  const p = paper(id);
  const r = await modal({
    title: '移除这篇文献？',
    body: `<p>${esc(p.title)}</p><label class="check"><input type="checkbox" id="delFiles" checked> 同时删除文献库里的文件夹（PDF、图片、中英版）</label>`,
    buttons: [{ label: '取消', value: null }, { label: '移除', danger: true, value: (b) => ({ del: b.querySelector('#delFiles').checked }) }],
  });
  if (!r) return;
  await api.removePaper(id, r.del);
  if (state.route.view === 'reader' && state.route.id === id) go({ view: 'all' }, { replace: true });
}

// ---------------- 编辑信息
export async function editPaper(id) {
  const p = paper(id);
  const m = p.metrics || {};
  const allTags = state.lib.tags.map(t => t.name);
  const body = `
    <div class="field"><label>标题</label><input type="text" name="title" value="${esc(p.title)}"></div>
    <div class="field"><label>中文标题</label><input type="text" name="titleZh" value="${esc(p.titleZh)}"></div>
    <div class="field"><label>作者（逗号分隔）</label><input type="text" name="authors" value="${esc((p.authors || []).join(', '))}"></div>
    <div class="grid2">
      <div class="field"><label>期刊 / 会议</label><input type="text" name="journal" value="${esc(p.journal)}"></div>
      <div class="field"><label>期刊简称（列表里显示）</label><input type="text" name="journalShort" value="${esc(p.journalShort)}"></div>
    </div>
    <div class="grid4">
      <div class="field"><label>年份</label><input type="text" name="year" value="${esc(p.year)}"></div>
      <div class="field"><label>卷</label><input type="text" name="volume" value="${esc(p.volume)}"></div>
      <div class="field"><label>期</label><input type="text" name="issue" value="${esc(p.issue)}"></div>
      <div class="field"><label>页码</label><input type="text" name="pages" value="${esc(p.pages)}"></div>
    </div>
    <div class="field"><label>DOI</label><input type="text" name="doi" value="${esc(p.doi)}"></div>
    <div class="field"><label>标签（逗号分隔，可新建）</label><input type="text" name="tags" value="${esc((p.tags || []).join(', '))}">
      <div class="chips" style="margin-top:6px">${allTags.map(t => `<span class="chip" data-tag="${esc(t)}">${esc(t)}</span>`).join('')}</div></div>
    <div class="field"><label>期刊指标（同一期刊的论文共用；留空不显示）</label>
      <div class="grid4">
        <div class="field"><label>影响因子 IF</label><input type="text" name="m_if" value="${esc(m.if || '')}"></div>
        <div class="field"><label>JCI</label><input type="text" name="m_jci" value="${esc(m.jci || '')}"></div>
        <div class="field"><label>JCR 分区</label><input type="text" name="m_jcr" value="${esc(m.jcr || '')}" placeholder="Q1"></div>
        <div class="field"><label>中科院分区</label><input type="text" name="m_cas" value="${esc(m.cas || '')}" placeholder="工程技术1区"></div>
      </div>
      <div class="grid4">
        <label class="check"><input type="checkbox" name="m_scie" ${m.scie ? 'checked' : ''}> SCIE</label>
        <label class="check"><input type="checkbox" name="m_top" ${m.top ? 'checked' : ''}> Top</label>
        <label class="check"><input type="checkbox" name="m_ei" ${m.ei ? 'checked' : ''}> EI</label>
        <div class="field"><input type="text" name="m_ccf" value="${esc(m.ccf || '')}" placeholder="CCF 等级"></div>
      </div>
      <div class="help">${state.settings.easyScholarKey ? '可在右键菜单“查询期刊指标”自动填写。' : '在设置里填 easyScholar SecretKey 后可自动查询。'}</div>
    </div>
    <div class="field"><label>中文摘要（卡片背面显示）</label><textarea name="abstractZh">${esc(p.abstractZh)}</textarea></div>`;
  const r = await modal({
    title: '编辑文献信息', body,
    onOpen: (b) => {
      b.querySelectorAll('[data-tag]').forEach(c => c.onclick = () => {
        const inp = b.querySelector('[name=tags]');
        const cur = inp.value.split(/[,，]/).map(s => s.trim()).filter(Boolean);
        const t = c.dataset.tag;
        inp.value = (cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]).join(', ');
      });
    },
    buttons: [{ label: '取消', value: null }, {
      label: '保存', primary: true, value: (b) => {
        const v = (n) => (b.querySelector(`[name=${n}]`) || {}).value?.trim() ?? '';
        const c = (n) => b.querySelector(`[name=${n}]`).checked;
        return {
          patch: {
            title: v('title'), titleZh: v('titleZh'), journal: v('journal'), journalShort: v('journalShort'),
            year: v('year'), volume: v('volume'), issue: v('issue'), pages: v('pages'), doi: v('doi'),
            authors: v('authors').split(/[,，;；]/).map(s => s.trim()).filter(Boolean), abstractZh: v('abstractZh'),
          },
          tags: v('tags').split(/[,，]/).map(s => s.trim()).filter(Boolean),
          metrics: {
            ...m, if: v('m_if'), jci: v('m_jci'), jcr: v('m_jcr'), cas: v('m_cas'), ccf: v('m_ccf'),
            scie: c('m_scie') ? 'SCIE' : '', top: c('m_top') ? 'Top' : '', ei: c('m_ei') ? 'EI' : '', source: m.source || '手动',
          },
        };
      },
    }],
  });
  if (!r) return;
  await api.updatePaper(id, r.patch);
  await api.setPaperTags(id, r.tags);
  const changed = ['if', 'jci', 'jcr', 'cas', 'ccf', 'scie', 'top', 'ei'].some(k => (r.metrics[k] || '') !== (m[k] || ''));
  if (changed) {
    if (r.patch.journal) await api.setJournalMetrics(r.patch.journal, r.metrics);
    else await api.updatePaper(id, { metrics: r.metrics });
  }
  toast('已保存');
}

export async function newProject(areaId) {
  const n = await prompt('新课题名称', '', '例如：暂态轨迹预测');
  if (!n) return;
  const pr = await api.addProject(n, areaId || undefined);
  await refresh();
  go({ view: 'project', id: pr.id });
}
