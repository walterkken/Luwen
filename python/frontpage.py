#!/usr/bin/env python3
"""
只扫首页（题目、作者、摘要、期刊所在的那一页），导入时用。全文解析交给 extract.py / MinerU。

用法:
    python3 frontpage.py <paper.pdf> <输出文件夹>

输出:
    front.json   {"meta": {title, authors, doi, arxiv, year, abstract, keywords, pages},
                  "text": "首页文字（按阅读顺序）", "thumb": "front.jpg"}
    front.jpg    首页缩略图（卡片封面先用它，生成全文后换成框架图）
    front-hi.jpg 首页高清图（给 AI 看版面，解析期间界面先显示它）
"""
import json
import os
import re
import sys
import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extract as X  # noqa: E402  复用标题/作者/DOI 的启发式规则

fitz = X.fitz

RE_ABS = re.compile(r'(?:^|\n)\s*(?:Abstract|ABSTRACT|A\s?B\s?S\s?T\s?R\s?A\s?C\s?T|摘\s*要)\s*[—–:：.\-]?\s*', re.M)
RE_ABS_END = re.compile(r'\n\s*(?:Index Terms|Keywords|Key words|KEYWORDS|K\s?E\s?Y\s?W\s?O\s?R\s?D\s?S|Nomenclature|NOMENCLATURE|关键词|关键字|中图分类号|[01]\.?\s*(?:引言|绪论|前言)|'
                        r'(?:1|I)\.?\s+Introduction|(?:1|I)\.?\s+INTRODUCTION|©|Article history)', re.M)
RE_KW = re.compile(r'(?:Index\s*Terms|Keywords|Key\s*words|KEYWORDS|K\s?E\s?Y\s?W\s?O\s?R\s?D\s?S|关键词|关键字)\s*[\W_]{0,3}\s*([^\n]{2,600})')


def first_page(pdf):
    doc = fitz.open(pdf)
    one = fitz.open()
    one.insert_pdf(doc, from_page=0, to_page=0)
    return doc, one


def page_text(one):
    pages = X.read_blocks(one)
    W = one[0].rect.width
    blks = X.reading_order(pages[0], W) if pages and pages[0] else []
    return pages, '\n'.join(X.clean(b.text) for b in blks)


def find_year(txt):
    yt = re.sub(r'(Authorized licensed use|Downloaded on|Restrictions apply)[^\n]*', ' ', txt)
    yt = re.split(r'\n\s*(参考文献|References|REFERENCES)\s*\n', yt)[0]   # 参考文献里的年份不算
    m = (re.search(r'VOL\.?\s*\d+,\s*NO\.?\s*\d+,\s*[A-Z]*\s*(?:\d{1,2}\s*)?((?:19|20)\d{2})', yt, re.I)
         or re.search(r'\b\d{1,4}\s*\(((?:19|20)\d{2})\)\s*\d{4,}', yt)
         or re.search(r'©\s*((?:19|20)\d{2})', yt)
         or re.search(r'((?:19|20)\d{2})\s*年\s*第?\s*\d+\s*(卷|期)', yt)          # 中文刊：2024 年第 44 卷
         or re.search(r'第\s*\d+\s*卷\s*第\s*\d+\s*期\s*((?:19|20)\d{2})', yt))
    if m:
        return m.group(1)
    ys = [int(y) for y in re.findall(r'\b(19[89]\d|20[0-4]\d)\b', yt) if int(y) <= datetime.date.today().year + 1]
    return str(max(ys)) if ys else ''


def find_abstract(txt):
    m = RE_ABS.search(txt)
    if not m:
        return ''
    rest = txt[m.end():]
    e = RE_ABS_END.search(rest)
    a = rest[:e.start()] if e else rest[:2500]
    return re.sub(r'^[^\w(]+', '', re.sub(r'\s+', ' ', a).strip())[:3000]


def find_keywords(txt):
    m = RE_KW.search(txt)
    if not m:
        return []
    parts = re.split(r'[;,·•；，、]|\n|\s{2,}', m.group(1))
    return [re.sub(r'\s+', ' ', p).strip(' .') for p in parts if 2 <= len(p.strip()) <= 60][:12]


def main(pdf, outdir):
    os.makedirs(outdir, exist_ok=True)
    doc, one = first_page(pdf)
    pages, text = page_text(one)
    X.AUTHORS[:] = []
    title = X.guess_title(one, pages)
    doi, arxiv, _ = X.find_doi(one)
    # 首页缩略图
    page = doc[0]
    zoom = 900 / max(page.rect.width, 1)
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
    pix.save(os.path.join(outdir, 'front.jpg'), jpg_quality=X.JPG_Q) if hasattr(pix, 'save') else None
    # 高清版：导入时给 AI 看（小字也认得清），解析期间界面上也先显示它
    zoom = 1500 / max(page.rect.width, 1)
    page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False).save(os.path.join(outdir, 'front-hi.jpg'), jpg_quality=85)
    meta = {'title': title, 'authors': X.AUTHORS[:], 'doi': doi, 'arxiv': arxiv, 'year': find_year(text),
            'abstract': find_abstract(text), 'keywords': find_keywords(text), 'pages': len(doc),
            'lang': 'zh' if len(re.findall(r'[\u4e00-\u9fff]', text)) > 0.3 * max(1, len(re.findall(r'[A-Za-z\u4e00-\u9fff]', text))) else 'en'}
    res = {'meta': meta, 'text': text[:12000], 'thumb': 'front.jpg', 'page': 'front-hi.jpg'}
    with open(os.path.join(outdir, 'front.json'), 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    return res


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    r = main(sys.argv[1], sys.argv[2])
    print(json.dumps({'ok': True, 'title': r['meta']['title'], 'doi': r['meta']['doi']}, ensure_ascii=False))
