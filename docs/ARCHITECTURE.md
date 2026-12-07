# 架构与模块

路文 Luwen 是一个 Electron 应用。业务逻辑都在 `app/lib/`（Node，主进程），界面在 `app/ui/`（浏览器 ES 模块，只通过 `window.lit` 调后端），PDF 解析在 `python/`（独立进程）。

```
app/
  main.js            Electron 主进程：窗口、lit:// 文件协议、IPC 注册
  preload.js         把 IPC 暴露成 window.lit（界面唯一的后端入口）
  lib/
    settings.js      设置（userData/settings.json），所有默认值在 DEFAULTS
    library.js       文献库：library.json 索引 + 每篇一个文件夹
    pipeline.js      导入 PDF、生成中英版的总流程（解析 → 翻译 → 拼装）
    python.js        调 python/ 下的解析脚本
    translate.js     翻译引擎统一接口 translate(texts, opts)；公式占位保护
    build-html.js    extract.json + 译文 → 单文件中英切换 HTML（模板在 template/）
    frontpage.js     导入时解析首页：① 题录（只用强模型 + 固定指令 prompts/题录.md + 程序校验）② 正文整理与翻译
    prompts/         固定指令：题录.md、分类.md；用户改的副本在 userData/prompts/，优先使用
    classify.js      分类：强模型定“领域 → 课题”，不合适时建议/新建；关键词兜底
    annotate.js      AI 批注（逐段分析 + 全文总览）
    crossref.js / metrics.js   题录补全 / 期刊指标
    ai/              ← 本机 AI 工具模块（与界面、文献库无关，可单独复用）
      registry.js    已知工具清单：怎么找、怎么调用、怎么解析输出
      detect.js      探测：登录 shell 的 PATH + 常见安装目录；本机模型端口；已配 Key
      index.js       AiHub：选工具、并发限制、超时、失败换下一个；complete()/completeJson()/test()
      workflow.js    AI 流程的各步：术语表、分批翻译、规则 + AI 校对
  ui/
    index.html       外壳：#app（管理模式）+ #readerSheet（阅读模式）+ #peek（继续阅读）
    js/main.js       路由与总渲染、快捷键、拖入 PDF
    js/store.js      全局状态
    js/sheet.js      管理 ⇄ 阅读 的拉动手势和动画
    js/library-views.js   表格、卡片
    js/mindmap.js    脉络图（思维导图）
    js/reader.js     阅读器（iframe + 皮肤）
    js/ai-ui.js      AI 状态点、首次检测提示、设置页“AI 工具”
    js/settings-view.js / sidebar.js / actions.js / util.js / badges.js / api.js
python/
  extract.py         PyMuPDF 规则解析
  parse_mineru.py    MinerU 本地模型解析（输出同一格式的 extract.json）
scripts/             预览服务器、演示文献库、MinerU 安装、批量导入
test/                端到端测试（假 PDF + 假 AI 命令行）
```

## AI 流程的数据流

```
paper.pdf ──(python 本地解析)──► extract.json
                                   │ translationUnits()
                                   ▼
                    AiHub.completeJson(术语表) ──► glossary.json
                                   │
              translate(engine='ai') ─ 分批 ─► AiHub.completeJson(翻译, 带术语表)
                                   │                         └─ 工具失败 → 自动换下一个
                                   ▼
                     workflow.review()：规则挑可疑段 → AI 复核
                                   │
                    translation.json（缓存） ──► build-html ──► xxx_中英切换.html
```

`AiHub` 只认识“给一段 system + prompt，拿回文本/JSON”，不知道论文是什么；`workflow.js` 只认识文本数组，不知道文献库；`pipeline.js` 负责把两者和文件夹串起来。以后的批注（`annotate.js`）也走 `AiHub`。

## 界面：两种模式

- `#app` 是管理模式（侧边栏 + 表格/卡片/脉络图/设置），`#readerSheet` 是盖在上面的阅读页。
- `body.reading` 决定终点，CSS 变量 `--pull`（0…1）决定中间状态；`sheet.js` 在拖动时实时改 `--pull`，松手后按距离和速度决定打开还是收回。
- 回到文献库时阅读页不销毁（iframe 保留），所以“继续阅读”是瞬间回到原来的位置。
