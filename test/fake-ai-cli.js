#!/usr/bin/env node
// 测试用的“假 AI 命令行”：模仿 claude -p --output-format json 的输入输出，不联网。
// 放进 PATH 并命名为 claude，就能在没有真账号的机器上跑通整个 AI 流程。
if (process.argv.includes('--version')) { console.log('9.9.9 (fake)'); process.exit(0); }
let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
  const args = process.argv.slice(2);
  // 带图片的调用：stream-json 一行消息，取出文字部分（记下收到了几张图）
  let nImages = 0;
  if (args.includes('--input-format')) {
    const msg = JSON.parse(input.trim().split('\n')[0]);
    nImages = msg.message.content.filter(c => c.type === 'image').length;
    input = msg.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
  }
  const sys = args[args.indexOf('--system-prompt') + 1] || '';
  if (process.env.FAKE_LOG) require('fs').appendFileSync(process.env.FAKE_LOG, JSON.stringify({ sys: sys.slice(0, 30), model: args.includes('--model') ? args[args.indexOf('--model') + 1] : '' }) + '\n');
  let reply;
  if (/术语表/.test(sys) && /统一术语/.test(sys)) {
    reply = { terms: [{ en: 'transient stability assessment (TSA)', zh: '暂态稳定评估（TSA）' }, { en: 'rotor angle', zh: '功角' }] };
  } else if (/逐段分析论证结构/.test(sys)) {
    const items = JSON.parse(input.split('\n').find(l => l.startsWith('[{')));
    reply = { items: items.map(x => ({ id: x.id, func: '提供证据', role: '假 AI：支撑核心论点', note: '样本量偏小',
      highlights: [{ text: x.en.split(' ').slice(0, 4).join(' '), kind: 'evidence' }, { text: 'not in text at all', kind: 'thesis' }] })) };
  } else if (/整体论证结构/.test(sys)) {
    reply = { skeleton: { problem: '暂态评估慢', thesis: '小网络可快速预测', evidence: '准确率 99%', rebuttal: '', conclusion: '可行' },
      claim: '假 AI：深度学习能快速评估暂态稳定', strongest: '数据清楚', weakest: '系统太小' };
  } else if (/题录整理员/.test(sys)) {
    // 第 1 步：题录（固定指令）。FAKE_BIBLIO=bad-once：第一次给错题名，看程序会不会让它改；=bad：一直给错
    const retry = /上一次给的结果有这些问题/.test(input);
    const mode = process.env.FAKE_BIBLIO || '';
    const bad = mode === 'bad' || (mode === 'bad-once' && !retry);
    if (/示例大学/.test(input)) reply = { lang: 'zh', title: '基于深度学习的电力系统暂态稳定玩具评估', authors: ['张三', '李四'], affiliations: ['示例大学电气工程学院', '样例研究院'],
      year: '2024', journal: '电网技术', docType: 'journal', doi: '', abstract: '本文研究电力系统暂态稳定评估。用一个小型网络预测故障后的功角轨迹。',
      titleEn: 'A Toy Deep-Learning Assessment of Power System Transient Stability',
      keywords: ['暂态稳定', '深度学习', '功角预测'], fund: '示例基金（12345）' };
    else reply = { title: bad ? 'Hallucinated Title About Quantum Grids' : 'A Toy Study of Transient Stability Assessment with Deep Learning',
      authors: ['Alice Example', 'Bob Sample'], year: '2025', journal: 'Journal of Examples', doi: bad ? 'not-a-doi' : '',
      abstract: 'This paper studies transient stability assessment (TSA).', keywords: ['TSA', 'deep learning'], lang: 'en', saw: nImages,
      evidence: { title: '截图顶部最大字号', model: args.includes('--model') ? args[args.indexOf('--model') + 1] : '' } };
  } else if (/资深学术编辑/.test(sys)) {
    // 卡片：主图 + 摘要学术中文
    reply = /中文论文：摘要不用翻译/.test(input) ? { method: '深度学习' }
      : { titleZh: '基于深度学习的暂态稳定评估玩具研究', abstractZh: '本文研究暂态稳定评估（TSA）问题，提出一种小型网络（强模型译）。', keywordsZh: ['暂态稳定评估', '深度学习'], method: '深度学习' };
  } else if (/首页正文整理成干净的阅读版/.test(sys)) {
    // 第 2 步：正文整理 + 翻译
    if (/示例大学|"lang":"zh"/.test(input)) reply = { method: '深度学习',
      body: [{ type: 'h', text: '0 引言' }, { type: 'p', text: '暂态稳定评估是电力系统安全分析的核心问题。' }, { type: 'eq', text: '\\delta(t)=\\omega t' }] };
    else reply = { titleZh: '假 AI：深度学习暂态稳定评估的玩具研究', abstractZh: '本文研究暂态稳定评估（TSA）。', method: '深度学习',
      keywordsZh: ['暂态稳定评估', '深度学习'],
      body: [{ type: 'h', text: 'I. Introduction', zh: '一、引言' }, { type: 'p', text: 'Transient stability matters ($x^2$).', zh: '暂态稳定很重要（$x^2$）。' }] };
  } else if (/期刊信息查询助手/.test(sys)) {
    if (!(args.includes('--tools') && args[args.indexOf('--tools') + 1] === 'WebSearch,WebFetch')) reply = { error: '没开联网工具' };
    else if (/No Source Journal/.test(input)) reply = { if: '9.9', jcr: 'Q1', sources: [] };   // 没有来源：不该被采用
    else reply = /电网技术/.test(input) ? { pku: '北大核心', ei: 'EI', cscd: 'CSCD', publisher: '国家电网公司', if: '', sources: [{ url: 'https://example.org/dwjs', title: '电网技术 期刊页', fields: ['pku', 'ei'] }] }
      : { if: '3.1', ifYear: '2024', jcr: 'Q1', cas: '工程技术2区', scie: 'SCIE', publisher: 'Example Press', sources: [{ url: 'https://example.org/joe', title: 'Journal of Examples', fields: ['if', 'jcr', 'cas', 'scie'] }] };
  } else if (/文献库管理员/.test(sys)) {
    // 分类：FAKE_CLASSIFY=new 时说已有的都不合适，建议新领域/新课题
    if (process.env.FAKE_CLASSIFY === 'new') reply = { topic: '暂态稳定评估', area: '人工智能应用', newArea: true, project: 0, newProject: '暂态稳定深度学习评估', reason: '假 AI：已有课题不合适' };
    else reply = { topic: '暂态稳定评估', area: '电力系统', project: /stability assessment/i.test(input) ? 2 : 0, newProject: '', reason: '假 AI：按题名和摘要' };
  } else if (/你是校对/.test(sys)) {
    const items = JSON.parse(input);
    reply = { fixed: items.map(x => ({ i: x.i, zh: x.zh + '（已校对）' })) };
  } else if (input.trim().startsWith('[')) {
    const arr = JSON.parse(input);
    // 故意把含 “99.1%” 的段落数字译错，看校对能不能抓到
    reply = { zh: arr.map(t => '译文：' + t.replace('99.1%', '99.7%')) };
  } else {
    reply = { en: 'transient stability' };
  }
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '```json\n' + JSON.stringify(reply) + '\n```' }));
});
