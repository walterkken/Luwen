<div align="center">

# 路文 Luwen

**用你自己的 AI 读论文：中英对照翻译、像导师一样逐段批注、文献自动整理。**

AI 论文阅读器 · PDF 论文翻译 · 文献管理，支持 macOS 和 Windows

[**下载**](https://github.com/walterkken/Luwen/releases/latest) · [介绍页](https://walterkken.github.io/Luwen/zh/) · [English](README.md)

<img src="docs/images/modes.gif" alt="路文在英文、中英对照、中文和 AI 批注之间切换" width="860">

</div>

## 为什么做路文

用非母语读论文，等于同时解两道题：一道是科学，一道是语言。整篇机翻看不到作者原话，关键句一个词译错，结论就变了。**路文把原文和译文并排放**，再请 AI 像导师拿红笔一样批注论证结构，PDF 拖进来就自动归好类。

- **不用 API Key。** 直接用你电脑上已经登录的 AI：**Claude Code**（Claude 桌面版自带的也行）、**Codex CLI**、Gemini CLI、Qwen Code，或者 **Ollama** / LM Studio 本机模型。用的是你自己的订阅额度，路文不碰你的登录信息。
- **中英对照阅读。** 中文 / 对照 / English / AI 批注 / PDF 原文一键切换（⌘1–⌘5）。公式、图、表都保留；鼠标移到公式上可直接复制 LaTeX，图片可复制到剪贴板。
- **AI 批注直接写在正文里。** 五色高亮（论点、概念、证据、让步反驳、方法），每段写明“这段在干什么、哪里写得好、哪里有漏洞”，文末给出论证结构总览。
- **拖进 PDF 就有完整题录。** 导入时只读首页：题目、作者、期刊、摘要（自动翻译）、关键词、代表图，并自动归到对应课题。全文翻译等你点按钮才做，有进度条。
- **自己的标记。** 划线、波浪线、圈出、荧光笔，批语用红色楷体写在行间，像老师批改作文。
- **一键引用。** GB/T 7714、IEEE、APA、MLA、BibTeX、RIS。
- **中文论文也支持。** 能识别知网期刊论文和学位论文，不用翻译，直接排成阅读版。
- **数据在本地。** 文献库就是一个普通文件夹（PDF + HTML），除了发给你自己 AI 工具的文字，什么都不上传。

## 截图

| 文献库 | 课题卡片 |
|---|---|
| ![文献库](docs/images/library.jpg) | ![卡片](docs/images/cards.jpg) |
| **中英对照** | **AI 批注** |
| ![对照](docs/images/bilingual.jpg) | ![AI 批注](docs/images/ai-annotation.jpg) |
| **论证结构总览** | **一步接入你的 AI** |
| ![总览](docs/images/overview.jpg) | ![接入 AI](docs/images/ai-setup.jpg) |

<sub>截图里的论文和数据都是虚构的演示内容。</sub>

## 安装

到 [**Releases**](https://github.com/walterkken/Luwen/releases/latest) 下载：

- **Mac（Apple 芯片）**：`Luwen-x.y.z-mac-arm64.dmg`。测试版没有苹果公证，第一次打开请右键 → **打开**；提示“已损坏”就在终端运行 `xattr -dr com.apple.quarantine /Applications/Luwen.app`。
- **Windows 10/11（64 位）**：`Luwen-x.y.z-win-x64.exe`。出现 SmartScreen 提示时点 **更多信息 → 仍要运行**。

PDF 解析组件已经打包，不用装 Python。第一次打开会自动找到你电脑上的 AI 工具，在 Claude Code 或 Codex 旁边点“登录”，浏览器里点同意就行。

## 和其他工具比

| | 路文 | Zotero + 翻译插件 | 网页翻译工具 |
|---|---|---|---|
| 逐段原文 + 译文并排 | ✅ | ⚠️ 划词或侧栏 | ✅ |
| 用已有 AI 订阅，不用 API Key | ✅ | ❌ 一般要 Key | ❌ |
| AI 导师式批注论证结构 | ✅ | ❌ | ❌ |
| 拖入自动题录 + 自动归类 | ✅ AI 读首页 | ✅ 靠 DOI 等标识 | ❌ |
| 公式复制为 LaTeX | ✅ | ❌ | ❌ |
| 每篇一个离线 HTML | ✅ | ❌ | ❌ |

路文专注“读”，不打算取代完整的文献管理软件；引用可导出 BibTeX / RIS 给 Zotero 用。

## 本机 AI 工具：能接哪些

| 工具 | 方式 | 用谁的额度 |
|---|---|---|
| Claude Code | `claude -p`（非交互） | 你的 Claude 订阅或 API Key |
| Codex CLI | `codex exec` | ChatGPT 套餐里的 Codex 用量，或 API Key |
| Gemini CLI | `gemini -p` | Google 账号（有免费额度） |
| Qwen Code | `qwen -p` | 通义账号（有免费额度） |
| Ollama / LM Studio | 本机 HTTP 接口 | 本机，完全离线 |
| DeepSeek / 智谱 / 千问 API | OpenAI 兼容接口 | 你在设置“高级”里填的 Key |

- 只调用官方原版命令行程序，**不读取、不复制、不保存**任何登录凭据；每次调用都在空的临时文件夹里，提示词走标准输入，AI 碰不到你的文件。
- 某个工具失败（没登录、额度用完、超时）会自动换下一个。
- 计费以各家最新条款为准：例如 Claude 订阅下 `claude -p` 这类程序化调用计入单独的程序化用量额度，Codex 计入 ChatGPT 套餐的 Codex 用量。
- 路文只是在你的电脑上替你运行你自己装的工具。如果要做成面向他人的服务，请改用各家的 API 并遵守其商业条款。

## 从源码运行

需要 Node.js 20+ 和装了 PyMuPDF 的 Python 3。

```bash
git clone https://github.com/walterkken/Luwen.git
cd Luwen
npm install
npm start
npm test        # 端到端测试：假 PDF + 假 AI 命令行
```

- 可选：`bash scripts/setup-mineru.sh` 安装 MinerU 高精度版面解析（约 2 GB 模型）。
- 文献库默认在 `~/Documents/LitReader文献库`，可在设置里改。
- 模块说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，参与开发见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

源码公开，**个人和非商业使用免费**（[PolyForm Noncommercial 1.0.0](LICENSE)）；**商业使用需要付费授权**，见 [COMMERCIAL.md](COMMERCIAL.md)。`python/` 里的 PDF 解析组件基于 PyMuPDF，以 AGPL-3.0 发布。

<sub>关键词：论文翻译、文献阅读、文献管理、PDF 翻译、中英对照、双语阅读、AI 批注、AI 读论文、Zotero 替代、知网论文、学位论文、paper reader、pdf translator、literature management。</sub>
