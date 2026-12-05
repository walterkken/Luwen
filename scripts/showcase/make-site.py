# 生成 GitHub Pages 介绍页（docs/index.html 英文、docs/zh/index.html 中文）、sitemap、robots。
#   python3 scripts/showcase/make-site.py
import os, json
BASE = 'https://walterkken.github.io/Luwen/'
REL = 'https://github.com/walterkken/Luwen/releases/latest'
REPO = 'https://github.com/walterkken/Luwen'
T = {
 'en': dict(lang='en', path='', img='images/', other='zh/', otherLabel='中文',
   title='Luwen 路文 — AI literature manager & paper reader: auto-organize PDFs, side-by-side translation, AI annotations',
   desc='Luwen reimagines literature management and reading, powered by AI. Drop in PDFs and AI fills in metadata and files them; read papers side by side in two languages with mentor-style AI annotations. Uses Claude Code, Codex or Ollama — no API key. Free for personal use, macOS & Windows.',
   kicker='Literature management and reading, reimagined', h1='Powered by an AI engine',
   what='Luwen is a desktop app for macOS and Windows that puts <b>managing papers</b> and <b>reading papers</b> in one window. Drop in a PDF and AI fills in the record and files it. Click once and AI turns it into a side-by-side bilingual page, annotated like a supervisor with a red pen.',
   dl='Download for Mac & Windows', gh='View on GitHub', free='Free for personal & non-commercial use · macOS (Apple Silicon) · Windows 10/11',
   steps=[('Drop a PDF','Drag papers into the window. Luwen reads only the first page, so it takes seconds.'),
          ('AI organizes it','Title, authors, journal, translated abstract, keywords and a cover figure — filed into the right area and project.'),
          ('Read with AI','One click for side-by-side translation and mentor-style annotations. Mark it up, cite it, copy formulas as LaTeX.')],
   s1='① Manage your literature', s1d='A library that organizes itself: areas → projects → papers, a table for everything, cards per project and a mind map of the whole library.',
   s1shots=[('import.jpg','Drop a PDF — AI reads the first page'),('card-flip.jpg','Projects as cards — flip for the abstract'),('mindmap.jpg','Mind map — drag to re-file'),('citation.jpg','Citations: GB/T 7714, IEEE, APA, MLA, BibTeX, RIS')],
   s1list=['Auto metadata and auto filing on import','Full text only when you ask, with a progress bar','Chinese journal papers and theses recognized','Plain folders of PDFs and offline HTML — no lock-in'],
   s2='② Read with an AI by your side', s2d='Five views, one shortcut each: Chinese, side-by-side, English, AI annotation and the original PDF.',
   s2shots=[('bilingual.jpg','Side-by-side bilingual reading'),('ai-annotation.jpg','AI annotations: five-color highlights + paragraph notes'),('marks.jpg','Your own marks, like a red pen'),('overview.jpg','Argument overview')],
   s2list=['Highlights claims, concepts, evidence, concessions and methods','Says what each paragraph does — and where it is weak','Underline, wavy line, circle, highlight, red-ink notes','Copy formulas as LaTeX and figures to the clipboard'],
   s3='③ The AI engine — no API key', s3d='Luwen drives the AI you are already signed in to: Claude Code (including the one inside the Claude desktop app), Codex CLI, Gemini CLI, Qwen Code, or a local model in Ollama. Your subscription does the work; Luwen never touches your credentials.',
   note='All screenshots use a fictional demo paper.', foot='Source-available under PolyForm Noncommercial 1.0.0 · Commercial license: guozhiyong@proton.me'),
 'zh': dict(lang='zh-CN', path='zh/', img='../images/', other='../', otherLabel='English',
   title='路文 Luwen — 重新定义文献管理与阅读，AI 引擎驱动 | AI 文献管理、论文翻译、中英对照、AI 批注',
   desc='路文重新定义文献管理与阅读，由 AI 引擎驱动：拖进 PDF，AI 自动补全题录并归类；点一下，逐段中英对照翻译，像导师一样批注论证。直接用你的 Claude Code、Codex 或 Ollama，不用 API Key。个人免费，支持 Mac 和 Windows。',
   kicker='重新定义文献管理与阅读', h1='AI 引擎驱动',
   what='路文是一款桌面软件（Mac / Windows），把<b>管文献</b>和<b>读文献</b>放进同一个窗口。拖进 PDF，AI 自动补全题录、归到对应课题；点一下，AI 翻成逐段中英对照，再像导师拿红笔一样批注论证。',
   dl='下载 Mac / Windows 版', gh='GitHub 主页', free='个人和非商业使用免费 · macOS（Apple 芯片）· Windows 10/11',
   steps=[('拖进 PDF','把论文拖进窗口。只读首页，几秒就好。'),
          ('AI 自动整理','题目、作者、期刊、翻译好的摘要、关键词、代表图，自动归到对应的领域和课题。'),
          ('和 AI 一起读','一键逐段中英对照、导师式批注；随手标记、一键引用、公式复制为 LaTeX。')],
   s1='① 管理文献', s1d='会自己整理的文献库：领域 → 课题 → 论文；全部文献用表格看，每个课题用卡片看，整个库还能看成一张脉络图。',
   s1shots=[('import.jpg','拖进 PDF，AI 读首页出题录'),('card-flip.jpg','课题卡片，单击翻面看中文摘要'),('mindmap.jpg','脉络图：拖动论文就能重新归类'),('citation.jpg','引用：GB/T 7714、IEEE、APA、MLA、BibTeX、RIS')],
   s1list=['导入即有题录，自动归类','全文按需处理，有进度条','能识别知网期刊论文和学位论文','普通文件夹 + 离线 HTML，不绑架数据'],
   s2='② 和 AI 一起读论文', s2d='五种视图一键切换：中文 / 对照 / English / AI 批注 / PDF 原文。',
   s2shots=[('bilingual.jpg','逐段中英对照'),('ai-annotation.jpg','AI 批注：五色高亮 + 逐段点评'),('marks.jpg','自己的标记，像老师批改作文'),('overview.jpg','文末论证结构总览')],
   s2list=['标出论点、概念、证据、让步反驳、方法','每段点评“在干什么、好在哪、漏洞在哪”','划线、波浪线、圈出、荧光笔、红色批语','公式复制为 LaTeX，图片复制到剪贴板'],
   s3='③ AI 引擎：不用 API Key', s3d='路文直接驱动你已经登录的 AI：Claude Code（Claude 桌面版自带的也行）、Codex CLI、Gemini CLI、Qwen Code，或 Ollama 本机模型。用你自己的订阅额度，路文不碰你的登录信息。',
   note='截图中的论文和数据均为虚构演示内容。', foot='源码以 PolyForm Noncommercial 1.0.0 公开 · 商用授权：guozhiyong@proton.me'),
}
CSS = """*{box-sizing:border-box}body{margin:0;font:16px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC","Segoe UI",sans-serif;color:#1d1d1f;background:#fbfaf7}
a{color:#0a60c8;text-decoration:none}header{max-width:1140px;margin:0 auto;padding:20px 24px;display:flex;align-items:center;gap:18px}
header b{font-size:20px}header .sp{flex:1}.hero{max-width:1140px;margin:0 auto;padding:40px 24px 8px;text-align:center}
.kicker{font-size:clamp(28px,4.6vw,48px);font-weight:700;letter-spacing:-.01em;margin:0}.hero h1{font-size:clamp(34px,6vw,64px);line-height:1.1;margin:6px 0 20px;letter-spacing:-.02em;color:#0a60c8}
.what{font-size:19px;color:#444;max-width:820px;margin:0 auto 26px}.btn{display:inline-block;padding:12px 22px;border-radius:12px;background:#0a60c8;color:#fff;font-weight:600;margin:6px}.btn.g{background:#fff;color:#1d1d1f;border:1px solid #ddd}
.free{color:#777;font-size:14px;margin-top:10px}.wide{max-width:1140px;margin:30px auto 0;padding:0 24px}img{width:100%;height:auto;border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.13)}
.steps{max-width:1140px;margin:56px auto;padding:0 24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:18px}
.steps div{background:#fff;border:1px solid #eee;border-radius:16px;padding:22px}.steps i{display:inline-block;width:30px;height:30px;border-radius:50%;background:#0a60c8;color:#fff;font-style:normal;text-align:center;line-height:30px;font-weight:700;margin-right:8px}
.steps h3{margin:0 0 8px;font-size:19px}.steps p{margin:0;color:#555}
section.part{max-width:1140px;margin:80px auto 0;padding:0 24px}section.part h2{font-size:clamp(26px,3.6vw,38px);margin:0 0 8px}section.part>p{color:#555;font-size:18px;max-width:860px;margin:0 0 18px}
ul.pts{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:6px 24px;padding-left:20px;color:#333;margin:0 0 24px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:26px;margin-top:26px}.grid figure{margin:0}.grid figcaption{text-align:center;color:#666;margin-top:8px}
.note{text-align:center;color:#999;font-size:13px;margin:40px 16px 0}footer{text-align:center;color:#888;font-size:14px;padding:30px 24px 48px}
.cta{text-align:center;margin:60px 0 0}"""
def figs(t, items):
    return '<div class="grid">' + ''.join(f'<figure><img src="{t["img"]}{f}" alt="{c}" loading="lazy" width="1600" height="1000"><figcaption>{c}</figcaption></figure>' for f, c in items) + '</div>'
for k, t in T.items():
    url = BASE + t['path']
    ld = {"@context": "https://schema.org", "@type": "SoftwareApplication", "name": "Luwen 路文", "operatingSystem": "macOS, Windows",
          "applicationCategory": "EducationalApplication", "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
          "description": t['desc'], "url": url, "downloadUrl": REL, "image": BASE + "images/social.jpg"}
    html = f"""<!doctype html><html lang="{t['lang']}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{t['title']}</title><meta name="description" content="{t['desc']}">
<meta name="keywords" content="AI literature management, AI paper reader, reference manager, PDF translator, bilingual PDF, side-by-side translation, Zotero alternative, Claude Code, Codex, Ollama, 文献管理, 文献阅读, AI文献管理, 论文翻译, PDF翻译, 中英对照, AI批注, 读论文">
<link rel="canonical" href="{url}"><link rel="alternate" hreflang="en" href="{BASE}"><link rel="alternate" hreflang="zh-CN" href="{BASE}zh/"><link rel="alternate" hreflang="x-default" href="{BASE}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Luwen 路文"><meta property="og:title" content="{t['title']}"><meta property="og:description" content="{t['desc']}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{BASE}images/social.jpg"><meta property="og:image:width" content="1280"><meta property="og:image:height" content="640">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{t['title']}"><meta name="twitter:description" content="{t['desc']}"><meta name="twitter:image" content="{BASE}images/social.jpg">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script><style>{CSS}</style></head><body>
<header><b>路文 Luwen</b><span class="sp"></span><a href="{REPO}">GitHub</a><a href="{t['other']}">{t['otherLabel']}</a></header>
<section class="hero"><p class="kicker">{t['kicker']}</p><h1>{t['h1']}</h1><p class="what">{t['what']}</p>
<a class="btn" href="{REL}">{t['dl']}</a><a class="btn g" href="{REPO}">{t['gh']}</a><div class="free">{t['free']}</div></section>
<div class="wide"><img src="{t['img']}hero.jpg" alt="{t['s1']} / {t['s2']}" width="2000" height="900"></div>
<section class="steps">{''.join(f'<div><h3><i>{i+1}</i>{a}</h3><p>{b}</p></div>' for i, (a, b) in enumerate(t['steps']))}</section>
<section class="part"><h2>{t['s1']}</h2><p>{t['s1d']}</p><ul class="pts">{''.join(f'<li>{x}</li>' for x in t['s1list'])}</ul>
<img src="{t['img']}library.jpg" alt="{t['s1']}" loading="lazy" width="1600" height="1000">{figs(t, t['s1shots'])}</section>
<section class="part"><h2>{t['s2']}</h2><p>{t['s2d']}</p><ul class="pts">{''.join(f'<li>{x}</li>' for x in t['s2list'])}</ul>
<img src="{t['img']}modes.gif" alt="{t['s2']}" loading="lazy" width="1200" height="750">{figs(t, t['s2shots'])}</section>
<section class="part"><h2>{t['s3']}</h2><p>{t['s3d']}</p><img src="{t['img']}ai-setup.jpg" alt="{t['s3']}" loading="lazy" width="1600" height="1000"></section>
<div class="cta"><a class="btn" href="{REL}">{t['dl']}</a><a class="btn g" href="{REPO}">{t['gh']}</a></div>
<p class="note">{t['note']}</p><footer>{t['foot']}</footer></body></html>
"""
    os.makedirs('docs/' + t['path'], exist_ok=True)
    open('docs/' + t['path'] + 'index.html', 'w').write(html)
open('docs/sitemap.xml', 'w').write(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n<url><loc>{BASE}</loc></url>\n<url><loc>{BASE}zh/</loc></url>\n</urlset>\n')
open('docs/robots.txt', 'w').write(f'User-agent: *\nAllow: /\nSitemap: {BASE}sitemap.xml\n')
open('docs/.nojekyll', 'w').write('')
