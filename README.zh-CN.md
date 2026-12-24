<div align="center">

# 路文 Luwen

### 重新定义文献管理与阅读，AI 引擎驱动。

**路文是一款桌面软件（Mac / Windows），把“管文献”和“读文献”放进同一个窗口，杂活交给 AI。**
拖进 PDF：AI 读首页，自动补全题录、归到对应课题。
点一下：AI 翻成逐段中英对照，再像导师拿红笔一样批注论证。

[**⬇ 下载 Mac / Windows 版**](https://github.com/walterkken/Luwen/releases/latest) · [介绍页](https://walterkken.github.io/Luwen/zh/) · [English](README.md)


<sub>AI 文献管理 · AI 读论文 · PDF 论文翻译 · 不用 API Key，直接用你已有的 Claude Code / Codex / Ollama</sub>

</div>

## 软件截图

以下都是路文实际运行时的截图（论文为虚构演示内容）。

## ① 管理文献

### 1. 文献库总览

<img src="docs/images/library.jpg" alt="1. 文献库总览" width="860">

左边是“领域 → 课题”树，右边是全部文献表格：题目、作者、年份、期刊、所属课题、翻译状态一目了然。顶部的文献夹可以直接拖入 PDF，AI 会自动归到对应课题，拿不准的放“其他”。

### 2. 拖进 PDF，AI 自动补全题录

<img src="docs/images/import.jpg" alt="2. 拖进 PDF，AI 自动补全题录" width="860">

导入时只读首页，几秒就好：题目、作者、单位、期刊、年份、DOI、摘要（附中文翻译）、关键词都由 AI 填好。全文要读的时候再点“AI 翻译”。

### 3. 课题卡片

<img src="docs/images/card-flip.jpg" alt="3. 课题卡片" width="860">

每个课题一组卡片，封面是论文里最有代表性的图。单击翻面看中文摘要，双击打开阅读。

### 4. 文献星云图

<img src="docs/images/nebula.jpg" alt="4. 文献星云图" width="860">

每篇论文是一个圆点，有关系的论文互相吸引，聚成一团。连线来自引用、共同引用、同作者、同标签和内容相近。圆点越大，和其他论文的联系越多；颜色越鲜亮，看的次数和时间越多。把论文拖到另一组的名字上就能重新归类，还能按年份回放、导出到 Gephi（GEXF）。布局和社群算法与 Gephi 相同（ForceAtlas2、Louvain），用的是 MIT 许可的 [graphology](https://github.com/graphology/graphology)。

### 5. 一键引用

<img src="docs/images/citation.jpg" alt="5. 一键引用" width="860">

支持 GB/T 7714、IEEE、APA、MLA、BibTeX、RIS 六种格式，中文论文和学位论文按国标格式输出。

## ② 阅读文献

### 6. 五种视图一键切换

<img src="docs/images/modes.gif" alt="6. 五种视图一键切换" width="860">

中文 / 对照 / English / AI 批注 / PDF 原文，快捷键 ⌘1–⌘5。

### 7. 逐段中英对照

<img src="docs/images/bilingual.jpg" alt="7. 逐段中英对照" width="860">

英文原文和中文译文逐段对齐，公式、图表保留在原位。公式可一键复制为 LaTeX，图片可一键复制。

### 8. AI 批注

<img src="docs/images/ai-annotation.jpg" alt="8. AI 批注" width="860">

AI 像导师一样读论文：五色高亮标出论点、概念、证据、让步反驳、方法；右栏逐段点评“这段在干什么、好在哪、漏洞在哪”。

### 9. 自己的标记

<img src="docs/images/marks.jpg" alt="9. 自己的标记" width="860">

选中文字就能划线、波浪线、圈出、荧光笔，或写红色批语，直接显示在正文里，像老师批改作文。

### 10. 论证结构总览

<img src="docs/images/overview.jpg" alt="10. 论证结构总览" width="860">

文末给出全文论证骨架、一句话主张、最强处和最弱处，读完马上能复述。

## ③ AI 引擎：不用 API Key

### 11. 第一次打开：自动找到你电脑上的 AI

<img src="docs/images/ai-setup.jpg" alt="11. 第一次打开：自动找到你电脑上的 AI" width="760">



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
| 文献库：领域、课题、标签、文献星云图 | ✅ | ✅ 分类和标签 | ❌ |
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

- 可选：`bash scripts/setup-mineru.sh` 安装 MinerU 高精度版面解析（约 2 GB 模型）。装好后路文自动改用它解析全文，并让 AI 校对断开的段落、页眉页脚，能看图的 Claude Code / Codex 还会对照截图核对公式和表格（设置里可关）。
- 模块说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，参与开发见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

源码公开，**个人和非商业使用免费**（[PolyForm Noncommercial 1.0.0](LICENSE)）；**商业使用需要付费授权**，见 [COMMERCIAL.md](COMMERCIAL.md)。`python/` 里的 PDF 解析组件基于 PyMuPDF，以 AGPL-3.0 发布。

<sub>截图中的论文和数据均为虚构演示内容。关键词：文献管理、文献阅读、AI 文献管理、AI 读论文、论文翻译、PDF 翻译、中英对照、双语阅读、AI 批注、Zotero 替代、知网论文、学位论文、paper reader、pdf translator、literature management。</sub>
