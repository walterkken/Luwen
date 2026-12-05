<div align="center">

# 路文 Luwen

**Read research papers with your own AI — bilingual side-by-side translation, mentor-style annotations, and a library that organizes itself.**

AI paper reader · PDF translator · literature manager for macOS & Windows

[**Download**](https://github.com/walterkken/Luwen/releases/latest) · [Website](https://walterkken.github.io/Luwen/) · [中文说明](README.zh-CN.md)

<img src="docs/images/modes.gif" alt="Luwen switches between English, side-by-side bilingual, Chinese and AI-annotated views of a paper" width="860">

</div>

## Why Luwen

Reading papers in a second language means solving two puzzles at once: the science and the language. Full machine translation hides what the authors actually wrote, and a wrong word in a key sentence can change a result. **Luwen keeps the original next to the translation**, adds an AI "mentor" that marks up the argument like a teacher with a red pen, and keeps your PDFs tidy without manual filing.

- **No API key needed.** Luwen drives the AI tools you are already signed in to — **Claude Code** (including the one bundled with the Claude desktop app), **Codex CLI**, Gemini CLI, Qwen Code — or a local model in **Ollama** / LM Studio. You use your own subscription; Luwen never touches your credentials.
- **Bilingual side-by-side reading.** Switch between English, Chinese, side-by-side and the original PDF (⌘1–⌘5). Equations, figures and tables are kept; hover a formula to copy it as LaTeX, or copy any figure to the clipboard.
- **AI annotations, inline.** Five-color highlights (claim, concept, evidence, concession, method), a note on what each paragraph does and where it is weak, and an argument map at the end.
- **Drop a PDF, get a clean record.** Luwen reads only the first page on import — title, authors, journal, abstract (translated), keywords and a cover figure — and files the paper into the right project automatically. Full translation runs only when you click.
- **Your own marks.** Underline, wavy line, circle, highlight and handwritten-style notes right in the text.
- **Citations in one click.** GB/T 7714, IEEE, APA, MLA, BibTeX and RIS.
- **Chinese papers too.** CNKI-style journal papers and theses are recognized and shown without translation.
- **Local-first.** Your library is a plain folder of PDFs and HTML files. Nothing is uploaded except the text you send to your own AI tool.

## Screenshots

| Library | Projects as cards |
|---|---|
| ![Library table](docs/images/library.jpg) | ![Cards](docs/images/cards.jpg) |
| **Side-by-side reading** | **AI annotations** |
| ![Bilingual](docs/images/bilingual.jpg) | ![AI annotation](docs/images/ai-annotation.jpg) |
| **Argument overview** | **Connect your AI in one step** |
| ![Overview](docs/images/overview.jpg) | ![AI setup](docs/images/ai-setup.jpg) |

<sub>All screenshots use a fictional demo paper and invented data.</sub>

## Install

Download from [**Releases**](https://github.com/walterkken/Luwen/releases/latest):

- **macOS (Apple Silicon)** — `Luwen-x.y.z-mac-arm64.dmg`. The beta is not notarized: right-click the app → **Open** the first time, or run `xattr -dr com.apple.quarantine /Applications/Luwen.app`.
- **Windows 10/11 (64-bit)** — `Luwen-x.y.z-win-x64.exe`. If SmartScreen appears, click **More info → Run anyway**.

The PDF engine is bundled, so you don't need Python. On first launch Luwen finds the AI tools on your computer; click **Sign in** next to Claude Code or Codex and approve in the browser.

## How it compares

| | Luwen | Zotero + translate plugin | Web translators |
|---|---|---|---|
| Side-by-side original + translation | ✅ paragraph by paragraph | ⚠️ selection or sidebar | ✅ |
| Uses your existing AI subscription, no API key | ✅ | ❌ usually needs a key | ❌ |
| AI mentor annotations of the argument | ✅ | ❌ | ❌ |
| Auto metadata + auto filing on drop | ✅ AI first-page read | ✅ via identifiers | ❌ |
| Copy formulas as LaTeX | ✅ | ❌ | ❌ |
| Offline single-file HTML per paper | ✅ | ❌ | ❌ |

Luwen is not a replacement for a full reference manager; it focuses on *reading*. Export citations to BibTeX/RIS to use with Zotero.

## Build from source

Requires Node.js 20+ and Python 3 with PyMuPDF.

```bash
git clone https://github.com/walterkken/Luwen.git
cd Luwen
npm install
npm start
npm test        # end-to-end test with a fake PDF and a fake AI CLI
```

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Good first issues: an English UI, Linux builds, more citation styles.

## License

Source-available, **free for personal and non-commercial use** ([PolyForm Noncommercial 1.0.0](LICENSE)). Commercial use needs a paid license — see [COMMERCIAL.md](COMMERCIAL.md). The PDF engine in `python/` is AGPL-3.0 because it is built on PyMuPDF.

<sub>Keywords: AI paper reader, PDF translator, bilingual PDF, side-by-side translation, academic paper translation, literature management, reference manager, Zotero alternative, research paper annotation, Claude Code, Codex, Ollama, 论文翻译, 文献阅读, 文献管理, 中英对照.</sub>
