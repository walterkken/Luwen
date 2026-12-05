<div align="center">

# 路文 Luwen

### 重新定义文献管理与阅读，AI 引擎驱动。

**路文是一款桌面软件（Mac / Windows），把“管文献”和“读文献”放进同一个窗口，杂活交给 AI。**
拖进 PDF：AI 读首页，自动补全题录、归到对应课题。
点一下：AI 翻成逐段中英对照，再像导师拿红笔一样批注论证。

[**⬇ 下载 Mac / Windows 版**](https://github.com/walterkken/Luwen/releases/latest) · [介绍页](https://walterkken.github.io/Luwen/zh/) · [English](README.md)

<img src="docs/images/hero.jpg" alt="路文：左边管理文献库，右边阅读 AI 批注过的论文" width="900">

<sub>AI 文献管理 · AI 读论文 · PDF 论文翻译 · 不用 API Key，直接用你已有的 Claude Code / Codex / Ollama</sub>

</div>

## 它能做什么

| | **1. 拖进 PDF** | **2. AI 自动整理** | **3. 和 AI 一起读** |
|---|---|---|---|
| 你 | 把 PDF 拖进窗口 | — | 点“AI 翻译” |
| 路文 | 只读首页，几秒就好 | 题目、作者、期刊、翻译好的摘要、关键词、代表图；自动归到 领域 → 课题 | 逐段中英对照、导师式批注、自己的标记、一键引用 |

## ① 管理文献

**会自己整理的文献库。** 领域 → 课题 → 论文；全部文献用表格看，每个课题用卡片看，整个库还能看成一张脉络图。

<img src="docs/images/library.jpg" alt="文献库：领域、课题、标签和翻译状态" width="860">

| 拖进 PDF → AI 读首页出题录 | 课题卡片，单击翻面看中文摘要 |
|---|---|
| ![导入](docs/images/import.jpg) | ![卡片](docs/images/card-flip.jpg) |
| **脉络图：拖动论文就能重新归类** | **引用：GB/T 7714 · IEEE · APA · MLA · BibTeX · RIS** |
| ![脉络图](docs/images/mindmap.jpg) | ![引用](docs/images/citation.jpg) |

- **导入即有题录**：AI 读首页，拿到题目、作者、单位、期刊、年份、DOI、摘要（附中文）、关键词，并挑出最有代表性的图做卡片封面。
- **自动归类**：新论文自动放进对应的领域和课题，拿不准的放“其他”。
- **全文按需处理**：导入不等待，要读全文时点一下，有进度条。
- **中文论文**：能识别知网期刊论文和学位论文，不用翻译，直接排成阅读版。
- **普通文件夹**：每篇论文一个文件夹，里面是 PDF 和离线 HTML，不绑架你的数据。

## ② 和 AI 一起读论文

<img src="docs/images/modes.gif" alt="在英文、对照、中文和 AI 批注之间切换" width="860">

| 逐段中英对照 | AI 批注：五色高亮 + 逐段点评 |
|---|---|
| ![对照](docs/images/bilingual.jpg) | ![AI 批注](docs/images/ai-annotation.jpg) |
| **自己的标记，像老师批改作文** | **文末论证结构总览** |
| ![标记](docs/images/marks.jpg) | ![总览](docs/images/overview.jpg) |

- **五种视图，一键切换**：中文 / 对照 / English / AI 批注 / PDF 原文（⌘1–⌘5）。
- **AI 导师**：标出论点、概念、证据、让步反驳、方法；每段说清“在干什么、好在哪、漏洞在哪”；文末给出论证骨架、一句话主张、最强处和最弱处。
- **随手标记**：划线、波浪线、圈出、荧光笔，红色楷体批语直接写在行间。
- **公式和图片**：公式一键复制为 LaTeX，图片一键复制到剪贴板。

## ③ AI 引擎：不用 API Key

<img src="docs/images/ai-setup.jpg" alt="第一次打开自动找到你电脑上的 AI 工具" width="760">

路文直接驱动你**已经登录**的 AI：**Claude Code**（Claude 桌面版自带的也行）、**Codex CLI**、Gemini CLI、Qwen Code，或 **Ollama** / LM Studio 本机模型。点一次“登录”，用的就是你自己的订阅额度。路文不读取、不保存任何登录信息，每次调用都在空的临时文件夹里进行，某个工具失败会自动换下一个。DeepSeek、智谱、千问等 API Key 放在“高级”里，一般用不到。

| 工具 | 方式 | 用谁的额度 |
|---|---|---|
| Claude Code | `claude -p`（非交互） | 你的 Claude 订阅或 API Key |
| Codex CLI | `codex exec` | ChatGPT 套餐里的 Codex 用量 |
| Gemini CLI / Qwen Code | `gemini -p` / `qwen -p` | 各自账号（有免费额度） |
| Ollama / LM Studio | 本机接口 | 本机，完全离线 |

计费以各家最新条款为准。路文只是在你的电脑上替你运行你自己装的工具；如果要做成面向他人的服务，请改用各家 API 并遵守其商业条款。

## 安装

到 [**Releases**](https://github.com/walterkken/Luwen/releases/latest) 下载：

- **Mac（Apple 芯片）**：`Luwen-x.y.z-mac-arm64.dmg`。测试版没有苹果公证，第一次打开请右键 → **打开**；提示“已损坏”就在终端运行 `xattr -dr com.apple.quarantine /Applications/Luwen.app`。
- **Windows 10/11（64 位）**：`Luwen-x.y.z-win-x64.exe`。出现 SmartScreen 提示时点 **更多信息 → 仍要运行**。

PDF 解析组件已经打包，不用装 Python。

## 和其他工具比

| | 路文 | Zotero + 翻译插件 | 网页翻译工具 |
|---|---|---|---|
| 文献库：领域、课题、标签、脉络图 | ✅ | ✅ 分类和标签 | ❌ |
| 拖入 PDF，AI 补全题录并自动归类 | ✅ | ⚠️ 依赖 DOI 等标识 | ❌ |
| 逐段中英对照 | ✅ | ⚠️ 划词或侧栏 | ✅ |
| AI 批注论证结构 | ✅ | ❌ | ❌ |
| 用已有 AI 订阅，不用 API Key | ✅ | ❌ 一般要 Key | ❌ |
| 公式复制为 LaTeX | ✅ | ❌ | ❌ |

随时可以导出 BibTeX / RIS，和 Zotero 一起用。

## 从源码运行

需要 Node.js 20+ 和装了 PyMuPDF 的 Python 3。

```bash
git clone https://github.com/walterkken/Luwen.git && cd Luwen
npm install
npm start
npm test        # 端到端测试：假 PDF + 假 AI 命令行
```

- 可选：`bash scripts/setup-mineru.sh` 安装 MinerU 高精度版面解析（约 2 GB 模型）。
- 模块说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，参与开发见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

源码公开，**个人和非商业使用免费**（[PolyForm Noncommercial 1.0.0](LICENSE)）；**商业使用需要付费授权**，见 [COMMERCIAL.md](COMMERCIAL.md)。`python/` 里的 PDF 解析组件基于 PyMuPDF，以 AGPL-3.0 发布。

<sub>截图中的论文和数据均为虚构演示内容。关键词：文献管理、文献阅读、AI 文献管理、AI 读论文、论文翻译、PDF 翻译、中英对照、双语阅读、AI 批注、Zotero 替代、知网论文、学位论文、paper reader、pdf translator、literature management。</sub>
