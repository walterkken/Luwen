#!/usr/bin/env python3
"""
PDF → 结构化 JSON（离线，只依赖 PyMuPDF）。

用法:
    python3 extract.py <paper.pdf> <输出文件夹>

输出文件夹里会生成:
    extract.json      元数据 + 按阅读顺序排列的内容块
    figures/*.jpg     图、表、公式截图（裁自原 PDF）

extract.json 结构:
{
  "meta":   {"title", "doi", "arxiv", "year", "abstract", "pages"},
  "cover":  "figures/fig1.jpg" | null,     # 卡片封面（优先框架/结构图）
  "blocks": [
     {"type": "heading", "level": 1|2, "text": "I. INTRODUCTION", "id": "s1"},
     {"type": "para",    "text": "...", "id": "p3"},
     {"type": "eq",      "file": "figures/eq3.jpg", "w": 312, "h": 40},
     {"type": "fig",     "n": "1", "file": "figures/fig1.jpg", "caption": "Fig. 1. ...", "w":..,"h":..},
     {"type": "table",   "n": "I", "file": "figures/tab1.jpg", "caption": "TABLE I ...", "w":..,"h":..}
  ]
}

这是启发式解析，针对 IEEE / Elsevier 常见双栏版式调过。想改规则时，
各步骤都是独立函数，按函数名找即可。
"""
import json
import os
import re
import sys
from collections import Counter

try:
    import pymupdf as fitz
except ImportError:  # 老版本 PyMuPDF
    import fitz

DPI = 200
JPG_Q = 82

# ---------------------------------------------------------------- 正则
RE_FIGCAP = re.compile(r'^\s*(?:Fig\.?|Figure|FIGURE|FIG\.?)\s*(\d+)\s*[.:|—–-]', re.I)
RE_TABCAP = re.compile(r'^\s*(?:TABLE|Table)\s+([IVXLC]+|\d+)\b\s*[.:|—–-]?')
RE_ROMAN_H = re.compile(r'^([IVX]{1,5})\.\s+([A-Z].{1,90})$')
RE_NUM_H = re.compile(r'^(\d{1,2})\.?\s*([A-Z\u4e00-\u9fff][^\n]{1,90})$')
RE_NUM2_H = re.compile(r'^(\d{1,2}\.\d{1,2}(?:\.\d{1,2})?)\.?\s*([A-Z\u4e00-\u9fff][^\n]{1,100})$')
RE_ALPHA_H = re.compile(r'^([A-H])\.\s+([A-Z][^\n]{1,90})$')
RE_FOOTNOTE = re.compile(r'^\s*[*∗]?\s*Corresponding author|E-mail address|Manuscript received|Received \d{1,2} \w+ \d{4}|©\s*\d{4}|All rights reserved|Digital Object Identifier|This work (was|is) supported|Color versions of one or more', re.I)
RE_EQNUM = re.compile(r'\((\d{1,3}[a-z]?)\)\s*$')
RE_DOI = re.compile(r'\b(10\.\d{4,9}/[^\s"<>()\[\]]+)', re.I)
RE_ARXIV = re.compile(r'arXiv:\s*(\d{4}\.\d{4,5})', re.I)
STOP_HEADS = re.compile(r'^(references|bibliography|r\s*e\s*f\s*e\s*r\s*e\s*n\s*c\s*e\s*s|参考文献|参\s*考\s*文\s*献)$', re.I)
MATHCH = set('=+−-×·∑∫∂√≤≥≈∈→←∞θδωξτλαβγμσΔΣΩφψρηϕ^_∥‖⊙⊗∇∀∃|')
TERMINAL = re.compile(r'([.?!:;]["\')\]]?|[。！？；：][”」）]?)$')


# ---------------------------------------------------------------- 基本数据
class Blk:
    __slots__ = ('page', 'rect', 'lines', 'size', 'bold', 'italic', 'text', 'kind')

    def __init__(self, page, rect, lines, size, bold, italic):
        self.page, self.rect, self.lines = page, rect, lines
        self.size, self.bold, self.italic = size, bold, italic
        self.text = ' '.join(l['text'] for l in lines).strip()
        self.kind = None  # header / caption / fig / heading / eq / text / skip


def _line_text(l):
    """按字符位置重建一行文字：有的 PDF 两端对齐时不写空格，只靠间距，这里按间距补空格。"""
    out, prev = [], None
    for s in l['spans']:
        size = s['size'] or 10
        for ch in s.get('chars', []):
            c = ch['c']
            if prev is not None and c != ' ' and out and out[-1] != ' ':
                gap = ch['bbox'][0] - prev[2]
                if gap > size * .1:
                    out.append(' ')
            out.append(c)
            prev = ch['bbox']
    return ''.join(out)


def _line_info(l):
    t = _line_text(l) if l['spans'] and 'chars' in l['spans'][0] else ''.join(s['text'] for s in l['spans'])
    for s in l['spans']:
        if 'chars' in s and 'text' not in s:
            s['text'] = ''.join(c['c'] for c in s['chars'])
    sizes, n_all, bold, ital = Counter(), 0, 0, 0
    for s in l['spans']:
        n = len(s['text'].strip())
        n_all += n
        sizes[round(s['size'], 1)] += n
        if s['flags'] & 16 or 'Bold' in s['font'] or 'bold' in s['font']:
            bold += n
        if s['flags'] & 2 or 'Italic' in s['font'] or 'Oblique' in s['font']:
            ital += n
    return {'text': t.strip(), 'bbox': l['bbox'], 'n': n_all, 'sizes': sizes, 'bold': bold, 'ital': ital}


def _heading_line(li):
    t = li['text']
    if len(t) > 100 or li['n'] == 0:
        return False
    styled = li['bold'] > li['n'] * .6 or li['ital'] > li['n'] * .6 or (t.upper() == t and len(t) > 6)
    pat = RE_ROMAN_H.match(t) or RE_NUM_H.match(t) or RE_NUM2_H.match(t) or RE_ALPHA_H.match(t) \
        or re.match(r'^\d{1,2}(\.\d{1,2})*\s+\.\s*[A-Z]', t)
    return bool(pat and styled and not TERMINAL.search(t.rstrip('.')) and not t.endswith(','))


def _mk_blk(pno, lis):
    sizes, n, bold, ital = Counter(), 0, 0, 0
    for li in lis:
        sizes.update(li['sizes']); n += li['n']; bold += li['bold']; ital += li['ital']
    r = fitz.Rect(lis[0]['bbox'])
    for li in lis[1:]:
        r |= fitz.Rect(li['bbox'])
    return Blk(pno, r, [{'text': li['text'], 'bbox': li['bbox']} for li in lis],
               sizes.most_common(1)[0][0], bold > n * .6, ital > n * .6)


def read_blocks(doc):
    """每页的文字块（带字号、粗体、斜体信息）。块内若夹着小节标题行，会单独切出来。"""
    pages = []
    for pno, page in enumerate(doc):
        d = page.get_text('rawdict', flags=fitz.TEXT_PRESERVE_LIGATURES | fitz.TEXT_PRESERVE_WHITESPACE)
        out = []
        for b in d['blocks']:
            if b.get('type') != 0:
                continue
            lis = [_line_info(l) for l in b['lines']]
            lis = [li for li in lis if li['text'] and li['n']]
            if not lis:
                continue
            group = []
            for li in lis:
                if len(lis) > 1 and _heading_line(li):
                    if group:
                        out.append(_mk_blk(pno, group))
                    out.append(_mk_blk(pno, [li]))
                    group = []
                else:
                    group.append(li)
            if group:
                out.append(_mk_blk(pno, group))
        pages.append(out)
    return pages


def body_size(pages):
    c = Counter()
    for blks in pages[1:] or pages:
        for b in blks:
            c[b.size] += len(b.text)
    return c.most_common(1)[0][0] if c else 10.0


# ---------------------------------------------------------------- 页眉页脚
def mark_headers(pages, doc):
    norm = lambda t: re.sub(r'\d+', '#', t.lower())[:60]
    seen = Counter()
    for blks in pages:
        for t in {norm(b.text) for b in blks}:
            seen[t] += 1
    npg = len(pages)
    for pno, blks in enumerate(pages):
        H = doc[pno].rect.height
        for b in blks:
            edge = b.rect.y1 < H * .075 or b.rect.y0 > H * .93
            rep = npg >= 3 and seen[norm(b.text)] >= max(3, npg * .4) and len(b.text) < 160
            if (edge and len(b.text) < 200) or rep:
                b.kind = 'header'


# ---------------------------------------------------------------- 阅读顺序
def reading_order(blks, W):
    mid = W / 2
    span, left, right = [], [], []
    for b in blks:
        if b.rect.x0 < mid - 12 and b.rect.x1 > mid + 12:
            span.append(b)
        elif b.rect.x1 <= mid + 12:
            left.append(b)
        else:
            right.append(b)
    # 单栏文档：大部分块横跨中线
    if len(span) > (len(left) + len(right)):
        return sorted(blks, key=lambda b: (round(b.rect.y0), b.rect.x0))
    span.sort(key=lambda b: b.rect.y0)
    out, prev = [], -1
    cuts = [s.rect.y0 for s in span] + [1e9]
    for i, cut in enumerate(cuts):
        band = lambda b: prev <= b.rect.y0 < cut
        out += sorted([b for b in left if band(b)], key=lambda b: b.rect.y0)
        out += sorted([b for b in right if band(b)], key=lambda b: b.rect.y0)
        if i < len(span):
            out.append(span[i])
            prev = span[i].rect.y0
    return out


# ---------------------------------------------------------------- 图形区域
def graphics_rects(page):
    rs = []
    try:
        for d in page.get_drawings():
            r = fitz.Rect(d['rect'])
            if r.width < 2 and r.height < 2:
                continue
            rs.append(r)
    except Exception:
        pass
    imgs = []
    try:
        for img in page.get_images(full=True):
            for r in page.get_image_rects(img[0]):
                imgs.append(fitz.Rect(r))
    except Exception:
        pass
    return rs, imgs


def is_body_text(b, bsize, W):
    return (b.kind in (None, 'text') and b.size >= bsize * .92 and len(b.text) > 70
            and b.rect.width > W * .28)


def column_range(cap, W, margin):
    mid = W / 2
    if cap.rect.x0 < mid - 15 and cap.rect.x1 > mid + 15:
        return margin, W - margin
    if cap.rect.x1 <= mid + 15:
        return margin, mid
    return mid, W - margin


def find_regions(doc, pages, bsize):
    """找图注/表题，推出图片和表格的裁剪区域。"""
    regions = []  # (pno, kind, n, rect, caption_blk)
    for pno, blks in enumerate(pages):
        page = doc[pno]
        W, H = page.rect.width, page.rect.height
        margin = min([b.rect.x0 for b in blks] + [W * .08])
        top_lim, bot_lim = H * .06, H * .95
        draws, imgs = graphics_rects(page)
        tab_areas = []
        # 先处理表格（向下长），再处理图（向上长，并避开已识别的表格）
        caps = sorted(blks, key=lambda b: 0 if RE_TABCAP.match(b.text) else 1)
        for cap in caps:
            if cap.kind == 'header':
                continue
            mf, mt = RE_FIGCAP.match(cap.text), RE_TABCAP.match(cap.text)
            if not (mf or mt):
                continue
            if mf and cap.size > bsize * 1.02 and len(cap.text) > 300:
                continue  # 正文里 "Fig. 3: ..." 的误判
            x0, x1 = column_range(cap, W, margin)
            col = fitz.Rect(x0 - 2, 0, x1 + 2, H)
            others = [b for b in blks if b is not cap and b.kind != 'header'
                      and (RE_FIGCAP.match(b.text) or RE_TABCAP.match(b.text) or is_body_text(b, bsize, W))
                      and b.rect.intersects(col)]
            cap.kind = 'caption'
            if mf:
                above = [b.rect.y1 for b in others if b.rect.y1 <= cap.rect.y0 + 1]
                top = max(above + [top_lim])
                area = fitz.Rect(x0, top + 1, x1, cap.rect.y0 - 1)
                kind, n = 'fig', mf.group(1)
            else:
                below = [b.rect.y0 for b in others if b.rect.y0 >= cap.rect.y1 - 1]
                bot = min(below + [bot_lim])
                area = fitz.Rect(x0, cap.rect.y1 + 1, x1, bot - 1)
                # 表题在表下方的情况
                if area.height < 20:
                    above = [b.rect.y1 for b in others if b.rect.y1 <= cap.rect.y0 + 1]
                    area = fitz.Rect(x0, max(above + [top_lim]) + 1, x1, cap.rect.y0 - 1)
                kind, n = 'table', mt.group(1)
            if area.height < 15 or area.width < 30:
                continue
            # 用图形/文字的实际外接框收紧区域；从图注往外“生长”，遇到大空白就停（避免吞掉相邻的图/表）
            txt = [b.rect & area for b in blks if b is not cap and b.rect.intersects(area) and b.kind != 'header']
            if kind == 'table':
                inside = [g & area for g in draws if g.intersects(area)] + txt
                if not inside:
                    inside = [g & area for g in imgs if g.intersects(area)]
            else:
                inside = [g & area for g in draws + imgs if g.intersects(area)] + txt
                inside = [r for r in inside if not any(_inside(r, t, .3) for t in tab_areas)]
            inside = [r for r in inside if not r.is_empty and r.height < H * .9]
            if kind == 'fig':
                inside = grow(inside, cap.rect.y0, True, 24)
            else:
                anchor = cap.rect.y1 if area.y0 >= cap.rect.y1 - 2 else cap.rect.y0
                inside = grow(inside, anchor, area.y0 >= cap.rect.y1 - 2, 20)
            if inside:
                u = fitz.Rect(inside[0])
                for r in inside[1:]:
                    u |= r
                area = (u + (-4, -4, 4, 4)) & (area + (-4, -4, 4, 4))
            if area.height < 15:
                continue
            regions.append({'page': pno, 'kind': kind, 'n': n, 'rect': area, 'cap': cap})
            if kind == 'table':
                tab_areas.append(area)
            for b in blks:
                if b is not cap and b.kind != 'header' and _inside(b.rect, area):
                    b.kind = 'fig'
    # 同一编号只保留第一个（续表等）
    seen, out = set(), []
    for r in regions:
        k = (r['kind'], r['n'])
        if k in seen:
            continue
        seen.add(k)
        out.append(r)
    return out


def grow(rects, anchor, upward, gap):
    """从 anchor（图注边缘）开始，向上（图）或向下（表）收集相互间隔小于 gap 的元素。"""
    if upward:
        rs = sorted(rects, key=lambda r: -r.y1)
        edge, out = anchor, []
        for r in rs:
            if r.y1 < edge - gap:
                break
            out.append(r)
            edge = min(edge, r.y0)
    else:
        rs = sorted(rects, key=lambda r: r.y0)
        edge, out = anchor, []
        for r in rs:
            if r.y0 > edge + gap:
                break
            out.append(r)
            edge = max(edge, r.y1)
    return out


def _area(r):
    # Rect.get_area() 在部分 PyMuPDF 版本里没有，自己算
    return max(0.0, r.width) * max(0.0, r.height)


def _inside(a, b, frac=.6):
    i = fitz.Rect(a) & b
    return not i.is_empty and _area(i) >= _area(a) * frac


# ---------------------------------------------------------------- 标题 / 公式
def heading_of(b, bsize):
    t = re.sub(r'^(\d{1,2}(?:\.\d{1,2})*)\s+\.\s*', r'\1. ', b.text)  # Elsevier: “1 . Introduction”
    if len(t) > 110 or len(b.lines) > 3 or t.endswith('.') and not RE_ROMAN_H.match(t):
        return None
    if STOP_HEADS.match(t.replace(' ', '')) or t.strip().lower() in ('references', 'reference'):
        return ('stop', 1)
    m = RE_ROMAN_H.match(t)
    if m and (t.upper() == t or b.size >= bsize):
        return (t, 1)
    m = RE_NUM2_H.match(t)
    if m and (b.bold or b.italic or b.size > bsize * 1.02):
        return (t, 2)
    m = RE_NUM_H.match(t)
    if m and (b.bold or b.size > bsize * 1.05 or t.upper() == t) and len(t.split()) <= 12:
        return (t, 1)
    m = RE_ALPHA_H.match(t)
    if m and (b.italic or b.bold) and len(t.split()) <= 14:
        return (t, 2)
    low = re.sub(r'\s+', '', t).lower()
    if low in ('acknowledgment', 'acknowledgments', 'acknowledgement', 'acknowledgements',
               'conclusion', 'conclusions', 'introduction', 'appendix', 'nomenclature',
               'declarationofcompetinginterest', 'creditauthorshipcontributionstatement',
               'dataavailability', 'declarationofgenerativeaiandai-assistedtechnologiesinthewritingprocess'):
        return (t, 1)
    return None


def prose_score(t):
    t = t.strip()
    if not t:
        return 0
    ch = len(re.sub(r'\s', '', t))
    words = re.findall(r'[A-Za-z][a-z]{2,}', t)
    return sum(len(w) for w in words) / max(ch, 1)


def is_math_line(t):
    t = t.strip()
    if re.search(r'https?://|doi|www\.|@|©', t, re.I):
        return False
    if re.fullmatch(r'\(\d{1,3}[a-z]?\)', t):
        return True
    if re.fullmatch(r'[\u3000-\u303f\uff00-\uffef]+', t):   # 只有中文标点（换行落单的“。”）
        return False
    if len(re.findall(r'[\u4e00-\u9fff]', t)) >= 4:   # 中文正文：几个汉字就是文字（公式里最多出现“式中”之类）
        return False
    if len(re.findall(r'[A-Za-z][a-z]{3,}', t)) >= 3:   # 有好几个正常单词：是文字（如 “where … define two operations …”）
        return False
    ps = prose_score(t)
    sym = sum(1 for c in t if c in MATHCH or c in '⎛⎞⎝⎠⎡⎤⎣⎦⎧⎨⎩⎪�')
    if ps < .35 and len(t) < 160:
        return True
    if ps < .55 and sym >= 2 and len(t) < 120 and not TERMINAL.search(t):
        return True
    return False


def segment_block(b):
    """把块拆成 [('text', lines) | ('math', lines)]。"""
    segs = []
    for l in b.lines:
        k = 'math' if is_math_line(l['text']) else 'text'
        if segs and segs[-1][0] == k:
            segs[-1][1].append(l)
        else:
            segs.append((k, [l]))
    # 紧挨公式的极短“文字”（下标、max、1 + Dkh 之类）并入公式
    for i, (k, ls) in enumerate(segs):
        if k == 'text' and sum(len(l['text']) for l in ls) < 28 and len(ls) <= 2:
            if (i > 0 and segs[i - 1][0] == 'math') or (i + 1 < len(segs) and segs[i + 1][0] == 'math'):
                segs[i] = ('math', ls)
    merged = []
    for k, ls in segs:
        if merged and merged[-1][0] == k:
            merged[-1][1].extend(ls)
        else:
            merged.append((k, list(ls)))
    return merged


def looks_eq(b, bsize, W):
    t = b.text
    if len(t) > 400 or not t:
        return False
    if len(re.findall(r'[\u4e00-\u9fff]', t)) >= 6:
        return False
    sym = sum(1 for c in t if c in MATHCH)
    words = re.findall(r'[A-Za-z]{4,}', t)
    wordch = sum(len(w) for w in words)
    if RE_EQNUM.search(t) and (sym >= 1 or wordch < len(t) * .5) and not TERMINAL.search(t.rstrip(')').rstrip('(0123456789abc ')):
        return True
    if len(t) < 120 and sym >= 2 and wordch < len(t) * .35 and b.rect.width < W * .45:
        return True
    return False


# ---------------------------------------------------------------- 文字清理
def clean(t):
    t = t.replace('­', '').replace('ﬁ', 'fi').replace('ﬂ', 'fl').replace('ﬀ', 'ff').replace('ﬃ', 'ffi')
    t = re.sub(r'\s+', ' ', t)
    return t.strip()


CJK = re.compile(r'[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]')


def join_lines(lines):
    out = ''
    for l in lines:
        s = l.strip()
        if not s:
            continue
        if out.endswith(('\u00ad', '\u2010', '\u2011')) or (out.endswith('-') and s[:1].islower() and not out.endswith(' -')):
            out = out[:-1] + s
        elif out and (CJK.match(out[-1]) or CJK.match(s[0])):
            out += s          # 中文换行不加空格
        elif out:
            out += ' ' + s
        else:
            out = s
    if out.endswith(('\u00ad', '\u2010', '\u2011')):
        out = out[:-1] + '-'
    return clean(out)


def split_paragraphs_lines(lines):
    """块内按首行缩进再切段。"""
    if len(lines) < 3:
        return [lines]
    xs = sorted(l['bbox'][0] for l in lines)
    base = xs[len(xs) // 4]
    groups, cur = [], []
    for i, l in enumerate(lines):
        indent = l['bbox'][0] - base
        if cur and 6 < indent < 30 and TERMINAL.search(cur[-1]['text']):
            groups.append(cur)
            cur = []
        cur.append(l)
    groups.append(cur)
    return groups


# ---------------------------------------------------------------- 裁图
def crop(doc, pno, rect, path, max_w=1600):
    page = doc[pno]
    rect = rect & page.rect
    zoom = DPI / 72
    if rect.width * zoom > max_w:
        zoom = max_w / rect.width
    pix = page.get_pixmap(clip=rect, matrix=fitz.Matrix(zoom, zoom), alpha=False)
    pix.save(path, jpg_quality=JPG_Q) if path.endswith('.jpg') else pix.save(path)
    return pix.width, pix.height


# ---------------------------------------------------------------- 元数据
AUTHORS = []


def split_authors(t):
    t = re.sub(r',?\s*(Student |Senior |Life |Graduate )*(Member|Fellow),?\s*IEEE', '', t)
    t = re.sub(r'[∗*†‡✉§¶#]|\biD\b|\d', ' ', t)
    t = re.sub(r'\b[a-z]{1,2}\b(?=\s*(,|and\b|$))', ' ', t)
    if re.search(r'[\u4e00-\u9fff]', t):   # 中文作者行：张三1，李四2*，王五
        return [p for p in (re.sub(r'\s+', '', x) for x in re.split(r'[,，、;；]', t)) if 2 <= len(p) <= 6 and re.fullmatch(r'[\u4e00-\u9fff·]+', p)]
    parts = re.split(r',|\band\b|;', t)
    out = []
    for p in parts:
        p = re.sub(r'\s+', ' ', p).strip(' .')
        if 3 <= len(p) <= 40 and re.match(r'^[A-Z]', p) and len(p.split()) <= 5:
            out.append(p)
    return out


def guess_title(doc, pages):
    """第一页字号最大、又不像作者行/期刊名的那段文字。Crossref 查到标题时以 Crossref 为准。"""
    if not pages:
        return ''
    H = doc[0].rect.height
    blks = [b for b in pages[0] if b.kind != 'header' and b.rect.y0 < H * .6]
    def author_like(t):
        if re.fullmatch(r'[\u4e00-\u9fff·\s\d,，、;；*∗†‡]+', t) and len(re.findall(r'[\u4e00-\u9fff]', t)) <= 40 and re.search(r'[,，、]|\d', t):
            return True   # 中文作者行
        return bool(re.search(r'[∗*†‡@✉]|\biD\b|Member,|IEEE', t)) or (t.count(',') >= 2 and ':' not in t)
    wlen = lambda t: len(t) + len(re.findall(r'[\u4e00-\u9fff]', t))   # 一个汉字按两个字母算
    cand = [b for b in blks if wlen(b.text) >= 20 and not author_like(b.text)
            and not re.match(r'^(abstract|a r t i c l e|article info|keywords|contents lists|摘\s*要|关键词|中图分类号|文献标(识|志)码)', b.text, re.I)]
    if cand:
        top = max(b.size for b in cand)
        first = min((b for b in cand if b.size >= top - .3), key=lambda b: b.rect.y0)
        same = sorted([b for b in blks if abs(b.size - top) < .35 and not author_like(b.text)], key=lambda b: b.rect.y0)
        run, last = [], None
        for b in same:
            if b.rect.y0 < first.rect.y0 - 1:
                continue
            if last is not None and b.rect.y0 - last.rect.y1 > top * 1.6:
                break
            run.append(b)
            last = b
        t = clean(' '.join(b.text for b in run))
        # 作者：标题下方第一段像作者行的文字
        below = sorted([b for b in blks if b.rect.y0 > run[-1].rect.y1 - 1], key=lambda b: b.rect.y0)[:3]
        for b in below:
            if re.match(r'^([IVX]+|\d+)\.?\s+[A-Z\u4e00-\u9fff]', b.text) and not author_like(b.text):
                continue   # 章节标题（I. INTRODUCTION / 1 引言）不是作者
            if author_like(b.text) or re.fullmatch(r"[A-Z][\w.'\- ]+(,? and [A-Z][\w.'\- ]+)?", b.text):
                AUTHORS[:] = split_authors(b.text)
                break
        if 15 <= wlen(t) <= 300:
            return t
    meta = (doc.metadata or {}).get('title') or ''
    return meta if len(meta) > 12 else ''


def find_doi(doc):
    txt = ''
    for p in list(doc)[:2]:
        txt += p.get_text()
    m = RE_DOI.search(txt)
    doi = m.group(1).rstrip('.,;') if m else ''
    a = RE_ARXIV.search(txt)
    return doi, (a.group(1) if a else ''), txt


# ---------------------------------------------------------------- 主流程
def extract(pdf, outdir):
    os.makedirs(os.path.join(outdir, 'figures'), exist_ok=True)
    doc = fitz.open(pdf)
    pages = read_blocks(doc)
    bsize = body_size(pages)
    mark_headers(pages, doc)
    regions = find_regions(doc, pages, bsize)
    doi, arxiv, head_txt = find_doi(doc)
    title = guess_title(doc, pages)

    # --- 裁图（图、表）
    figs = []
    for r in regions:
        name = f"{'fig' if r['kind'] == 'fig' else 'tab'}{r['n']}.jpg"
        w, h = crop(doc, r['page'], r['rect'], os.path.join(outdir, 'figures', name))
        figs.append({'type': r['kind'], 'n': r['n'], 'file': 'figures/' + name, 'w': w, 'h': h,
                     'caption': clean(r['cap'].text), 'page': r['page']})

    # --- 按阅读顺序走一遍，生成标题 / 段落 / 公式
    blocks, cur, cur_page = [], None, 0
    started = False
    in_abstract = False
    eqi = 0
    stop = False
    sec_n = 0
    abstract = ''

    pend_eq = {}
    dropcap = ['']

    def flush():
        nonlocal cur
        if cur and len(cur['text']) > 1:
            blocks.append(cur)
        cur = None

    def flush_eq():
        nonlocal eqi
        if not pend_eq:
            return
        r = pend_eq['rect']
        if r.width > 8 and r.height > 5:
            eqi += 1
            name = f'eq{eqi}.jpg'
            w, h_ = crop(doc, pend_eq['page'], r + (-3, -3, 3, 3), os.path.join(outdir, 'figures', name), max_w=1400)
            blocks.append({'type': 'eq', 'file': 'figures/' + name, 'w': w, 'h': h_,
                           'pt_w': round(r.width), 'label': pend_eq['label']})
        pend_eq.clear()

    for pno, blks in enumerate(pages):
        if stop:
            break
        W = doc[pno].rect.width
        order = reading_order([b for b in blks if b.kind not in ('header', 'caption', 'fig')], W)
        i = 0
        while i < len(order):
            b = order[i]
            i += 1
            t = b.text
            low = re.sub(r'\s+', '', t).lower()
            # 摘要起点
            if not started:
                if low.startswith('abstract') or low.startswith('a b s t r a c t'.replace(' ', '')) or low.startswith('摘要'):
                    started = in_abstract = True
                    blocks.append({'type': 'heading', 'level': 1, 'text': '摘要' if low.startswith('摘要') else 'Abstract', 'id': 'abs'})
                    ls = [l['text'] for l in b.lines]
                    ls[0] = re.sub(r'^\s*(A\s*B\s*S\s*T\s*R\s*A\s*C\s*T|Abstract|摘\s*要)\s*[—–:：.\-]*\s*', '', ls[0], flags=re.I)
                    rest = join_lines(ls)
                    if len(rest) > 30 or (re.search(r'[\u4e00-\u9fff]', rest) and len(rest) > 10):
                        cur = {'type': 'para', 'text': rest}
                    continue
                if heading_of(b, bsize) and RE_ROMAN_H.match(t) or re.match(r'^1\.?\s+Introduction', t, re.I) or re.match(r'^[01]\.?\s*(引言|绪论|前言)', t):
                    started = True  # 没有 Abstract 标题的论文
                else:
                    continue
            h = heading_of(b, bsize)
            if h and h[0] == 'stop':
                if pno >= len(doc) * .4:   # 表格里也可能有 “References” 字样，前面几页不当真
                    stop = True
                    break
                h = None
            if h:
                flush_eq(); flush()
                in_abstract = False
                md = re.match(r'^(.+?)\s+([A-Z])$', h[0])
                if md and h[1] == 1:  # 首字下沉：“I. INTRODUCTION T” + “HE increasing…”
                    h = (md.group(1), 1)
                    dropcap[0] = md.group(2)
                if h[1] == 1:
                    sec_n += 1
                    blocks.append({'type': 'heading', 'level': 1, 'text': clean(h[0]), 'id': f's{sec_n}'})
                else:
                    blocks.append({'type': 'heading', 'level': 2, 'text': clean(h[0])})
                continue
            if b.text.startswith('Index Terms') or b.text.lower().startswith('keywords') or re.match(r'^\s*关\s*键\s*(词|字)', b.text):
                flush_eq(); flush()
                blocks.append({'type': 'para', 'text': join_lines([l['text'] for l in b.lines]), 'kw': True})
                continue
            if len(b.text) < 400 and RE_FOOTNOTE.search(b.text):
                continue
            segs = segment_block(b)
            # 字号太小且不是公式：脚注、作者简介、图中文字
            small = b.size < bsize * (0.78 if in_abstract else 0.86)
            if small and any(k == 'text' and sum(len(l['text']) for l in ls) > 40 for k, ls in segs):
                continue
            # 紧接在公式下方的极短文字块，也并进公式
            if pend_eq and pend_eq['page'] == pno and len(b.text) < 28 and len(b.lines) <= 2 \
                    and b.rect.y0 - pend_eq['rect'].y1 < 14:
                segs = [('math', b.lines)]
            for k, lines in segs:
                if k == 'math':
                    r = fitz.Rect(lines[0]['bbox'])
                    for l in lines[1:]:
                        r |= fitz.Rect(l['bbox'])
                    lab = next((RE_EQNUM.search(l['text']).group(1) for l in lines if RE_EQNUM.search(l['text'])), '')
                    if pend_eq and pend_eq['page'] == pno and r.y0 - pend_eq['rect'].y1 < 14 \
                            and r.y1 > pend_eq['rect'].y0 - 2:
                        pend_eq['rect'] |= r
                        pend_eq['label'] = pend_eq['label'] or lab
                    else:
                        flush_eq()
                        flush()
                        pend_eq.update({'page': pno, 'rect': r, 'label': lab})
                    continue
                if b.size < bsize * (0.78 if in_abstract else 0.86):
                    continue
                flush_eq()
                for gi, plines in enumerate(split_paragraphs_lines(lines)):
                    txt = join_lines([l['text'] for l in plines])
                    if not txt:
                        continue
                    if cur and (gi > 0 or TERMINAL.search(cur['text'])):
                        if gi > 0 or not txt[:1].islower():
                            flush()
                    if cur is None:
                        if dropcap[0]:
                            w0, _, rest_ = (dropcap[0] + txt).partition(' ')
                            txt = (w0.capitalize() if w0.isupper() and len(w0) > 1 else w0) + ' ' + rest_
                            dropcap[0] = ''
                        cur = {'type': 'para', 'text': txt}
                    elif cur['text'].endswith('-') and txt[:1].islower():
                        cur['text'] = cur['text'][:-1] + txt
                    else:
                        cur['text'] += ('' if CJK.match(cur['text'][-1:] or ' ') or CJK.match(txt[:1]) else ' ') + txt
            if in_abstract and cur:
                abstract = cur['text'] if not abstract else abstract
    flush_eq(); flush()

    # 段落编号 & 摘要
    pi = 0
    for bl in blocks:
        if bl['type'] == 'para':
            pi += 1
            bl['id'] = f'p{pi}'
    abs_paras = []
    for k, bl in enumerate(blocks):
        if bl['type'] == 'heading' and bl.get('id') == 'abs':
            for bl2 in blocks[k + 1:]:
                if bl2['type'] == 'heading':
                    break
                if bl2['type'] == 'para' and not bl2.get('kw'):
                    abs_paras.append(bl2['text'])
            break
    abstract = ' '.join(abs_paras)

    # --- 图表插到首次引用它的段落之后
    blocks = place_figures(blocks, figs)

    cover = pick_cover(figs)
    year = ''
    import datetime
    # 去掉 IEEE Xplore 的下载水印（"Downloaded on … 2026"），否则会把下载年当成出版年
    yt = re.sub(r'(Authorized licensed use|Downloaded on|Restrictions apply)[^\n]*', ' ', head_txt)
    # 优先：期刊页眉 "VOL. 39, NO. 1, JANUARY 2024"、Elsevier "137 (2022) 107738"、"© 2024"
    m = (re.search(r'VOL\.?\s*\d+,\s*NO\.?\s*\d+,\s*[A-Z]*\s*(?:\d{1,2}\s*)?((?:19|20)\d{2})', yt, re.I)
         or re.search(r'\b\d{1,4}\s*\(((?:19|20)\d{2})\)\s*\d{4,}', yt)
         or re.search(r'©\s*((?:19|20)\d{2})', yt))
    ys = [int(y) for y in re.findall(r'\b(19[89]\d|20[0-4]\d)\b', yt) if int(y) <= datetime.date.today().year + 1]
    if m:
        year = m.group(1)
    elif ys:
        year = str(max(ys))   # 首页里出现的最晚年份，一般就是出版年
    meta = {'title': title, 'authors': AUTHORS[:], 'doi': doi, 'arxiv': arxiv, 'year': year, 'abstract': abstract,
            'pages': len(doc), 'n_fig': sum(f['type'] == 'fig' for f in figs),
            'n_table': sum(f['type'] == 'table' for f in figs), 'n_para': pi}
    res = {'meta': meta, 'cover': cover, 'blocks': blocks}
    with open(os.path.join(outdir, 'extract.json'), 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    return res


RE_REF = re.compile(r'\b(Figs?\.?|Figures?|Tables?|TABLES?)\s*((?:[\dIVXL]+[a-z]?(?:\([a-z]\))?\s*(?:,|and|&|–|-|to)?\s*)+)')


def refs_in(text):
    """段落里引用了哪些图/表：返回 {('fig','3'), ('table','II'), ...}，支持 “Figs. 10 and 11”“Figs. 3–5”。"""
    out = set()
    for m in RE_REF.finditer(text):
        kind = 'table' if m.group(1).lower().startswith('tab') else 'fig'
        nums = re.findall(r'[\dIVXL]+', m.group(2))
        if kind == 'fig':
            nums = [n for n in nums if n.isdigit()]
        rng = re.search(r'(\d+)\s*(?:–|-|to)\s*(\d+)', m.group(2))
        if rng and kind == 'fig':
            a, b = int(rng.group(1)), int(rng.group(2))
            if 0 < b - a < 15:
                nums += [str(x) for x in range(a, b + 1)]
        out |= {(kind, n) for n in nums}
    return out


def place_figures(blocks, figs):
    """图表放在首次引用它的段落之后；找不到引用就放在同页最近的段落之后（这里简化为文末）。"""
    after = {}
    paras = [i for i, b in enumerate(blocks) if b['type'] == 'para']
    first = {}
    for i in paras:
        for k in refs_in(blocks[i]['text']):
            first.setdefault(k, i)
    for f in figs:
        idx = first.get((f['type'], f['n']))
        if idx is None:
            idx = paras[-1] if paras else len(blocks) - 1
        after.setdefault(idx, []).append(f)
    out = []
    for i, b in enumerate(blocks):
        out.append(b)
        fs = sorted(after.get(i, []), key=lambda f: (f['type'] != 'fig', _num(f['n'])))
        out += fs
    return out


def _num(n):
    roman = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100}
    if n.isdigit():
        return int(n)
    v = 0
    for i, ch in enumerate(n):
        x = roman.get(ch, 0)
        v += -x if i + 1 < len(n) and roman.get(n[i + 1], 0) > x else x
    return v


def pick_cover(figs):
    fs = [f for f in figs if f['type'] == 'fig']
    if not fs:
        return None
    key = re.compile(r'framework|architecture|overview|structure|proposed|flow\s*chart|pipeline|schematic|diagram|illustration|workflow|procedure', re.I)
    for f in fs:
        if key.search(f['caption']) and f['w'] > 300:
            return f['file']
    big = [f for f in fs if f['w'] > 400] or fs
    return big[0]['file']


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    r = extract(sys.argv[1], sys.argv[2])
    m = r['meta']
    print(json.dumps({'ok': True, 'title': m['title'], 'doi': m['doi'], 'paras': m['n_para'],
                      'figs': m['n_fig'], 'tables': m['n_table']}, ensure_ascii=False))
