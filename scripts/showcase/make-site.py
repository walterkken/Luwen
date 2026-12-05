import os, json
BASE = 'https://walterkken.github.io/Luwen/'
REL = 'https://github.com/walterkken/Luwen/releases/latest'
REPO = 'https://github.com/walterkken/Luwen'
T = {
 'en': dict(lang='en', path='', img='images/', other='zh/', otherLabel='中文',
   title='Luwen 路文 — AI paper reader & PDF translator with side-by-side bilingual reading',
   desc='Read research papers with the AI you already use (Claude Code, Codex, Ollama): side-by-side bilingual translation, mentor-style AI annotations, auto-organized literature library. Free for personal use, macOS & Windows.',
   h1='Read papers with your own AI', lead='Side-by-side bilingual translation, mentor-style annotations, and a library that organizes itself. No API key — Luwen uses the AI you are already signed in to.',
   dl='Download for Mac & Windows', gh='View on GitHub', free='Free for personal & non-commercial use',
   feats=[('No API key','Works with Claude Code (including the one inside the Claude desktop app), Codex CLI, Gemini CLI, Qwen Code, or a local model in Ollama. Your subscription, your credentials — Luwen never touches them.'),
          ('Original + translation, side by side','Paragraph-by-paragraph bilingual view. Switch between English, Chinese, side-by-side and the PDF. Copy formulas as LaTeX and figures to the clipboard.'),
          ('An AI mentor in the margin','Five-color highlights for claims, concepts, evidence, concessions and methods, a note on what every paragraph does and where it is weak, and an argument map at the end.'),
          ('Drop a PDF, get a clean record','Title, authors, journal, translated abstract, keywords and a cover figure from the first page, filed into the right project automatically.'),
          ('Mark it like a teacher','Underline, wavy line, circle, highlight and red-ink notes right in the text.'),
          ('Citations and Chinese papers','GB/T 7714, IEEE, APA, MLA, BibTeX, RIS in one click. CNKI journal papers and theses are recognized too.')],
   shots=[('bilingual.jpg','Side-by-side reading'),('ai-annotation.jpg','AI annotations'),('library.jpg','Library'),('overview.jpg','Argument overview')],
   note='Screenshots use a fictional demo paper.', foot='Source-available under PolyForm Noncommercial 1.0.0. Commercial license: guozhiyong@proton.me'),
 'zh': dict(lang='zh-CN', path='zh/', img='../images/', other='../', otherLabel='English',
   title='路文 Luwen — AI 读论文：PDF 论文翻译、中英对照阅读、AI 批注、文献管理',
   desc='用你电脑上已有的 AI（Claude Code、Codex、Ollama）读论文：逐段中英对照翻译、像导师一样的 AI 批注、拖入 PDF 自动题录与归类。个人免费，支持 Mac 和 Windows，不用 API Key。',
   h1='用你自己的 AI 读论文', lead='中英对照翻译、导师式逐段批注、文献自动整理。不用 API Key，直接用你已经登录的 Claude Code 或 Codex。',
   dl='下载 Mac / Windows 版', gh='GitHub 主页', free='个人和非商业使用免费',
   feats=[('不用 API Key','支持 Claude Code（Claude 桌面版自带的也行）、Codex CLI、Gemini CLI、Qwen Code，或 Ollama 本机模型。用你自己的订阅，路文不碰你的登录信息。'),
          ('原文和译文并排','逐段中英对照，中文 / 对照 / English / PDF 原文一键切换。公式可复制为 LaTeX，图片可复制到剪贴板。'),
          ('页边坐着一位 AI 导师','五色高亮标出论点、概念、证据、让步反驳和方法，每段点评“在干什么、好在哪、漏洞在哪”，文末给论证结构总览。'),
          ('拖进 PDF 就有完整题录','只读首页：题目、作者、期刊、翻译好的摘要、关键词和代表图，自动归到对应课题。'),
          ('像老师一样做标记','划线、波浪线、圈出、荧光笔，红色楷体批语直接写在行间。'),
          ('引用格式和中文论文','GB/T 7714、IEEE、APA、MLA、BibTeX、RIS 一键复制；知网期刊论文和学位论文也能识别。')],
   shots=[('bilingual.jpg','中英对照'),('ai-annotation.jpg','AI 批注'),('library.jpg','文献库'),('overview.jpg','论证结构总览')],
   note='截图中的论文和数据均为虚构演示内容。', foot='源码以 PolyForm Noncommercial 1.0.0 公开。商用授权：guozhiyong@proton.me'),
}
CSS = """*{box-sizing:border-box}body{margin:0;font:16px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC","Segoe UI",sans-serif;color:#1d1d1f;background:#fbfaf7}
a{color:#0a60c8;text-decoration:none}header{max-width:1100px;margin:0 auto;padding:20px 24px;display:flex;align-items:center;gap:16px}
header b{font-size:20px}header .sp{flex:1}.hero{max-width:1100px;margin:0 auto;padding:48px 24px 24px;text-align:center}
.hero h1{font-size:clamp(34px,6vw,60px);line-height:1.1;margin:0 0 16px;letter-spacing:-.02em}.hero p{font-size:20px;color:#555;max-width:760px;margin:0 auto 28px}
.btn{display:inline-block;padding:12px 22px;border-radius:12px;background:#0a60c8;color:#fff;font-weight:600;margin:6px}.btn.g{background:#fff;color:#1d1d1f;border:1px solid #ddd}
.free{color:#777;font-size:14px;margin-top:10px}.gif{max-width:1100px;margin:28px auto 0;padding:0 24px}.gif img,.shots img{width:100%;height:auto;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.15)}
.feats{max-width:1100px;margin:64px auto;padding:0 24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px}
.feats div{background:#fff;border:1px solid #eee;border-radius:16px;padding:22px}.feats h3{margin:0 0 8px;font-size:18px}.feats p{margin:0;color:#555}
.shots{max-width:1100px;margin:0 auto;padding:0 24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:28px}.shots figure{margin:0}.shots figcaption{text-align:center;color:#666;margin-top:8px}
.note{text-align:center;color:#999;font-size:13px;margin:16px}footer{text-align:center;color:#888;font-size:14px;padding:48px 24px}"""
for k, t in T.items():
    url = BASE + t['path']
    ld = {"@context":"https://schema.org","@type":"SoftwareApplication","name":"Luwen 路文","operatingSystem":"macOS, Windows","applicationCategory":"EducationalApplication",
          "offers":{"@type":"Offer","price":"0","priceCurrency":"USD"},"description":t['desc'],"url":url,"downloadUrl":REL}
    html = f"""<!doctype html><html lang="{t['lang']}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{t['title']}</title><meta name="description" content="{t['desc']}">
<meta name="keywords" content="AI paper reader, PDF translator, bilingual PDF, side-by-side translation, literature management, Zotero alternative, Claude Code, Codex, Ollama, 论文翻译, 文献阅读, 文献管理, PDF翻译, 中英对照, AI批注, 读论文">
<link rel="canonical" href="{url}"><link rel="alternate" hreflang="en" href="{BASE}"><link rel="alternate" hreflang="zh-CN" href="{BASE}zh/"><link rel="alternate" hreflang="x-default" href="{BASE}">
<meta property="og:type" content="website"><meta property="og:title" content="{t['title']}"><meta property="og:description" content="{t['desc']}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{BASE}images/social.jpg"><meta property="og:image:width" content="1280"><meta property="og:image:height" content="640">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{t['title']}"><meta name="twitter:description" content="{t['desc']}"><meta name="twitter:image" content="{BASE}images/social.jpg">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script><style>{CSS}</style></head><body>
<header><b>路文 Luwen</b><span class="sp"></span><a href="{REPO}">GitHub</a><a href="{t['other']}">{t['otherLabel']}</a></header>
<section class="hero"><h1>{t['h1']}</h1><p>{t['lead']}</p>
<a class="btn" href="{REL}">{t['dl']}</a><a class="btn g" href="{REPO}">{t['gh']}</a><div class="free">{t['free']} · macOS (Apple Silicon) · Windows 10/11</div></section>
<div class="gif"><img src="{t['img']}modes.gif" alt="{t['shots'][0][1]}" width="1200" height="750"></div>
<section class="feats">{''.join(f'<div><h3>{a}</h3><p>{b}</p></div>' for a, b in t['feats'])}</section>
<section class="shots">{''.join(f'<figure><img src="{t["img"]}{f}" alt="{c}" loading="lazy" width="1600" height="1000"><figcaption>{c}</figcaption></figure>' for f, c in t['shots'])}</section>
<p class="note">{t['note']}</p><footer>{t['foot']}</footer></body></html>
"""
    os.makedirs('docs/' + t['path'], exist_ok=True)
    open('docs/' + t['path'] + 'index.html', 'w').write(html)
open('docs/sitemap.xml','w').write(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>{BASE}</loc></url>\n<url><loc>{BASE}zh/</loc></url>\n</urlset>\n')
open('docs/robots.txt','w').write(f'User-agent: *\nAllow: /\nSitemap: {BASE}sitemap.xml\n')
open('docs/.nojekyll','w').write('')
