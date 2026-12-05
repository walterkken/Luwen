<div align="center">

# 路文 Luwen

### Literature management and reading, reimagined — powered by AI.

**Luwen is a desktop app (macOS & Windows) that puts managing papers and reading papers in one window, with an AI engine doing the busywork.**
Drop in a PDF: AI reads the first page, fills in the record and files it into the right project.
Click once: AI translates it into a side-by-side bilingual page and annotates it like a supervisor with a red pen.

[**⬇ Download for Mac / Windows**](https://github.com/walterkken/Luwen/releases/latest) · [Website](https://walterkken.github.io/Luwen/) · [中文说明](README.zh-CN.md)

<img src="docs/images/hero.jpg" alt="Luwen: manage your literature library on the left, read an AI-annotated paper on the right" width="900">

<sub>AI paper reader · PDF translator · literature manager · no API key — uses the Claude Code / Codex / Ollama you already have</sub>

</div>

## What it does

| | **1. Drop a PDF** | **2. AI organizes it** | **3. Read with AI** |
|---|---|---|---|
| You | drag PDFs into the window | — | click **AI Translate** |
| Luwen | reads the first page only — fast | title, authors, journal, translated abstract, keywords, cover figure; files it into the right area → project | side-by-side translation, mentor-style annotations, your own marks, one-click citations |

## ① Manage your literature

**A library that organizes itself.** Areas → projects → papers, a table for everything, cards for each project, and a mind map of the whole library.

<img src="docs/images/library.jpg" alt="Library table with areas, projects, tags and translation status" width="860">

| Drop a PDF → AI reads the first page | Projects as cards — flip for the abstract |
|---|---|
| ![Import: AI extracts the record from the first page](docs/images/import.jpg) | ![Cards](docs/images/card-flip.jpg) |
| **Mind map of your library — drag to re-file** | **Citations: GB/T 7714 · IEEE · APA · MLA · BibTeX · RIS** |
| ![Mind map](docs/images/mindmap.jpg) | ![Citation](docs/images/citation.jpg) |

- **Auto metadata on import** — AI reads the first page: title, authors, affiliations, journal, year, DOI, abstract (with translation), keywords and the most representative figure for the card.
- **Auto filing** — new papers land in the right area and project; anything unsure goes to *Other*.
- **Full text only when you want it** — importing is instant; translation runs when you click, with a progress bar.
- **Chinese papers** — CNKI journal papers and theses are recognized and shown without translation.
- **Plain folders** — every paper is a folder with its PDF and offline HTML pages. No lock-in.

## ② Read papers with an AI by your side

<img src="docs/images/modes.gif" alt="Switching between English, side-by-side, Chinese and AI-annotated views" width="860">

| Side-by-side bilingual reading | AI annotations: five-color highlights + paragraph notes |
|---|---|
| ![Bilingual](docs/images/bilingual.jpg) | ![AI annotation](docs/images/ai-annotation.jpg) |
| **Your own marks, like a teacher's red pen** | **Argument overview at the end** |
| ![Marks](docs/images/marks.jpg) | ![Overview](docs/images/overview.jpg) |

- **Five views, one shortcut each** — Chinese, side-by-side, English, AI annotation, original PDF (⌘1–⌘5).
- **AI mentor** — highlights claims, concepts, evidence, concessions and methods; says what each paragraph does, what is clever and where it is weak; ends with the argument skeleton, the one-sentence claim, the strongest and weakest points.
- **Mark it up** — underline, wavy line, circle, highlighter, and red handwritten-style notes right in the text.
- **Formulas and figures** — copy any formula as LaTeX, copy any figure to the clipboard.

## ③ The AI engine — no API key

<img src="docs/images/ai-setup.jpg" alt="First-run setup finds the AI tools on your computer" width="760">

Luwen drives the AI you are **already signed in to**: **Claude Code** (including the copy inside the Claude desktop app), **Codex CLI**, Gemini CLI, Qwen Code — or a local model in **Ollama** / LM Studio. Click **Sign in** once; your own subscription does the work. Luwen never reads or stores your credentials, runs every call in an empty sandbox folder, and falls back to the next tool if one fails. API keys (DeepSeek, Zhipu, Qwen…) are optional, under *Advanced*.

## Install

Download from [**Releases**](https://github.com/walterkken/Luwen/releases/latest):

- **macOS (Apple Silicon)** — `Luwen-x.y.z-mac-arm64.dmg`. The beta is not notarized: right-click the app → **Open** the first time, or run `xattr -dr com.apple.quarantine /Applications/Luwen.app`.
- **Windows 10/11 (64-bit)** — `Luwen-x.y.z-win-x64.exe`. If SmartScreen appears, click **More info → Run anyway**.

The PDF engine is bundled — no Python needed.

## How it compares

| | Luwen | Zotero + translate plugin | Web translators |
|---|---|---|---|
| Library: areas, projects, tags, mind map | ✅ | ✅ collections & tags | ❌ |
| AI fills in metadata and files new PDFs | ✅ | ⚠️ needs DOI/identifiers | ❌ |
| Paragraph-by-paragraph side-by-side translation | ✅ | ⚠️ selection or sidebar | ✅ |
| AI annotations of the argument | ✅ | ❌ | ❌ |
| Uses your existing AI subscription, no API key | ✅ | ❌ usually needs a key | ❌ |
| Copy formulas as LaTeX | ✅ | ❌ | ❌ |

Export to BibTeX/RIS anytime to keep using Zotero alongside.

## Build from source

Requires Node.js 20+ and Python 3 with PyMuPDF.

```bash
git clone https://github.com/walterkken/Luwen.git && cd Luwen
npm install
npm start
npm test        # end-to-end test with a fake PDF and a fake AI CLI
```

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Contributing: [CONTRIBUTING.en.md](CONTRIBUTING.en.md) · Good first issues: English UI, Linux build, more citation styles.

## License

Source-available, **free for personal and non-commercial use** ([PolyForm Noncommercial 1.0.0](LICENSE)). Commercial use needs a paid license — see [COMMERCIAL.md](COMMERCIAL.md). The PDF engine in `python/` is AGPL-3.0 (built on PyMuPDF).

<sub>All screenshots use a fictional demo paper and invented data. Keywords: AI paper reader, AI literature management, reference manager, PDF translator, bilingual PDF, side-by-side translation, academic paper translation, research paper annotation, Zotero alternative, Claude Code, Codex, Ollama, 文献管理, 文献阅读, 论文翻译, PDF翻译, 中英对照, AI批注.</sub>
