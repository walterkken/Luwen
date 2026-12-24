<div align="center">

# 路文 Luwen

### Literature management and reading, reimagined — powered by AI.

**Luwen is a desktop app (macOS & Windows) that puts managing papers and reading papers in one window, with an AI engine doing the busywork.**
Drop in a PDF: AI reads the first page, fills in the record and files it into the right project.
Click once: AI translates it into a side-by-side bilingual page and annotates it like a supervisor with a red pen.

[**⬇ Download for Mac / Windows**](https://github.com/walterkken/Luwen/releases/latest) · [Website](https://walterkken.github.io/Luwen/) · [中文说明](README.zh-CN.md)


<sub>AI paper reader · PDF translator · literature manager · no API key — uses the Claude Code / Codex / Ollama you already have</sub>

</div>

## Screenshots

All screenshots below are from the running app (the papers are fictional demo content).

## ① Manage your literature

### 1. The library

<img src="docs/images/library.jpg" alt="1. The library" width="860">

Areas → projects on the left, every paper in a table on the right: title, authors, year, journal, project and translation status. Drop PDFs onto the shelf at the top and AI files them into the right project; anything unsure goes to Other.

### 2. Drop a PDF, AI fills in the record

<img src="docs/images/import.jpg" alt="2. Drop a PDF, AI fills in the record" width="860">

Import reads only the first page, so it takes seconds: title, authors, affiliations, journal, year, DOI, abstract (with translation) and keywords are filled in by AI. Translate the full text when you need it.

### 3. Project cards

<img src="docs/images/card-flip.jpg" alt="3. Project cards" width="860">

Each project is a set of cards with the paper's most representative figure as the cover. Click to flip for the abstract, double-click to read.

### 4. Literature nebula

<img src="docs/images/nebula.jpg" alt="4. Literature nebula" width="860">

Every paper is a dot; related papers pull together into clusters. Links come from citations, shared references, authors, tags and similar content. Bigger = more connected, more vivid = read more often and for longer. Drag a paper onto another group's name to re-file it, replay the library year by year, or export to Gephi (GEXF). Uses the same ForceAtlas2 layout and Louvain communities as Gephi, via the MIT-licensed [graphology](https://github.com/graphology/graphology).

### 5. One-click citations

<img src="docs/images/citation.jpg" alt="5. One-click citations" width="860">

GB/T 7714, IEEE, APA, MLA, BibTeX and RIS.

## ② Read papers

### 6. Five views, one shortcut each

<img src="docs/images/modes.gif" alt="6. Five views, one shortcut each" width="860">

Chinese, side-by-side, English, AI annotation and the original PDF (⌘1–⌘5).

### 7. Side-by-side translation

<img src="docs/images/bilingual.jpg" alt="7. Side-by-side translation" width="860">

Original and translation aligned paragraph by paragraph, with formulas and figures in place. Copy any formula as LaTeX or any figure to the clipboard.

### 8. AI annotations

<img src="docs/images/ai-annotation.jpg" alt="8. AI annotations" width="860">

The AI reads like a supervisor: five-color highlights for claims, concepts, evidence, concessions and methods, plus a note on every paragraph saying what it does, what is clever and where it is weak.

### 9. Your own marks

<img src="docs/images/marks.jpg" alt="9. Your own marks" width="860">

Select text to underline, add a wavy line, circle, highlight or write a red note, right in the text.

### 10. Argument overview

<img src="docs/images/overview.jpg" alt="10. Argument overview" width="860">

At the end: the argument skeleton, the one-sentence claim, and the strongest and weakest points.

## ③ The AI engine — no API key

### 11. First run finds the AI on your computer

<img src="docs/images/ai-setup.jpg" alt="11. First run finds the AI on your computer" width="760">



Luwen drives the AI you are **already signed in to**: **Claude Code** (including the copy inside the Claude desktop app), **Codex CLI**, Gemini CLI, Qwen Code — or a local model in **Ollama** / LM Studio. Click **Sign in** once; your own subscription does the work. Luwen never reads or stores your credentials, runs every call in an empty sandbox folder, and falls back to the next tool if one fails. API keys (DeepSeek, Zhipu, Qwen…) are optional, under *Advanced*.

## Install

Download from [**Releases**](https://github.com/walterkken/Luwen/releases/latest):

- **macOS (Apple Silicon)** — `Luwen-x.y.z-mac-arm64.dmg`. The beta is not notarized: right-click the app → **Open** the first time, or run `xattr -dr com.apple.quarantine /Applications/Luwen.app`.
- **Windows 10/11 (64-bit)** — `Luwen-x.y.z-win-x64.exe`. If SmartScreen appears, click **More info → Run anyway**.

The PDF engine is bundled — no Python needed.

## How it compares

| | Luwen | Zotero + translate plugin | Web translators |
|---|---|---|---|
| Library: areas, projects, tags, literature nebula | ✅ | ✅ collections & tags | ❌ |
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
