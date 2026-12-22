## 路文 Luwen 0.4 测试版 · beta

文献管理 + 中英对照阅读。导入 PDF 后自动读首页题录，点一下就让你电脑上已登录的 AI（Claude Code / Codex 等）翻译全文、做批注。中文论文不用翻译，可以直接生成阅读版。

### 0.4 新功能
- **AI 思维导图**：阅读页题目下面，一键让 AI 读完全文画导图。方法类论文画「核心主张 → 问题 / 方法流程 / 关键概念 / 证据 / 局限」，综述类论文画「综述观点 → 方法分类 / 对比 / 挑战方向」；节点写具体内容和数字，点一下跳回原文。
- **MinerU 解析 + AI 校对**：装了 MinerU 会自动用它解析，AI 再接断段、去页眉、对照截图核对公式和表格。
- **导入自动归类**：不管在哪个页面导入都按内容归到「领域 → 课题」，导入完提示归到了哪里；右键可「重新自动归类」；把 PDF 拖到侧栏的课题上可直接指定。
- **卡片封面**：导入时抽出全文的图，由 AI 挑框架图 / 流程图当封面。
- **Codex**：没单独装 Codex 也能用 ChatGPT 桌面版自带的那份，登录状态秒查。
- 领域、其他、标签页改成卡片显示；阅读页「返回文献库」按钮更醒目；去掉页面里的「课程信息」占位。

### 下载哪个
- **Mac（Apple 芯片 M1–M4）**：`Luwen-0.4.x-mac-arm64.dmg`
- **Windows 10/11（64 位）**：`Luwen-0.4.x-win-x64.exe`

### 安装
**Mac**：打开 dmg，把 Luwen 拖进“应用程序”。这个测试版没有苹果开发者签名，第一次打开会提示“无法验证开发者”。处理办法：在“应用程序”里**右键 Luwen → 打开 → 再点“打开”**。如果提示“已损坏”，在终端运行一次：
```
xattr -dr com.apple.quarantine /Applications/Luwen.app
```
**Windows**：双击 exe 安装。SmartScreen 提示“已保护你的电脑”时，点 **更多信息 → 仍要运行**（测试版没有代码签名证书）。

### 不用另外装 Python
PDF 解析组件（PyMuPDF）已经打包在软件里。
MinerU 高精度解析（公式转 LaTeX、复杂表格）是可选的，它需要约 2 GB 模型，所以没有打包进来：
- Mac：用仓库里的 `scripts/setup-mineru.sh` 安装。
- Windows：手动 `pip install mineru` 后，在设置里填写那个 Python 的路径。

### 接入 AI（不用 API Key）
第一次打开会弹出接入向导。只要电脑上装了 Claude（包括 Claude 桌面版自带的 Claude Code）或 Codex，点“登录”，用你自己的账号登录一次就能用。没有这两个也可以装 Ollama 用本机模型。API Key 放在“高级”里，一般用不到。

### 许可
个人和非商业使用免费，商业使用需要付费授权，见仓库里的 LICENSE 和 COMMERCIAL.md。附带的 PDF 解析组件 litreader-pdf 基于 PyMuPDF，以 AGPL-3.0 发布，源码在仓库的 python/ 文件夹。

---

**English** — Luwen reads research papers with the AI you already use (Claude Code, Codex, Ollama…): side-by-side bilingual translation, mentor-style annotations and an auto-organized library. macOS: right-click → Open on first launch (not notarized). Windows: SmartScreen → More info → Run anyway. Free for personal and non-commercial use.
