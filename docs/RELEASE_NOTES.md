## 路文 Luwen 0.3 测试版 · beta

文献管理 + 中英对照阅读。导入 PDF 后自动读首页题录，点一下就让你电脑上已登录的 AI（Claude Code / Codex 等）翻译全文、做批注。中文论文不用翻译，可以直接生成阅读版。

### 下载哪个
- **Mac（Apple 芯片 M1–M4）**：`Luwen-0.3.x-mac-arm64.dmg`
- **Windows 10/11（64 位）**：`Luwen-0.3.x-win-x64.exe`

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
