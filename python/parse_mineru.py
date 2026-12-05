#!/usr/bin/env python3
"""
PDF → extract.json，用 MinerU（本地模型）做版面解析；输出格式与 extract.py 相同，另加：
    para.text 里的行内公式用 $…$ 包住（LaTeX）
    eq    多了 "latex"（行间公式 LaTeX，不含 $$），仍保留 "file" 截图作兜底
    table 多了 "html"（MinerU 识别的 <table>，可逐格翻译），仍保留 "file" 截图
题录（标题、作者、年份、DOI、摘要）和封面仍用 extract.py 的规则（PyMuPDF，快且已调好）。

用法（必须在装了 MinerU 的 Python 里运行，如 ~/.litreader/mineru-env/bin/python）:
    python parse_mineru.py <paper.pdf> <输出文件夹> [--tier standard] [--force]

MinerU 原始结果缓存在 <输出文件夹>/mineru/middle_json.json；只改了本脚本的转换规则时不必重跑模型，
不加 --force 就会直接读缓存。
"""
import argparse
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extract as X  # noqa: E402  同目录的 PyMuPDF 解析器：题录、裁图、图表定位规则都复用它

fitz = X.fitz

SKIP_TYPES = {'header', 'footer', 'page_number', 'aside_text', 'page_footnote', 'index', 'phonetic'}
RE_ABS = re.compile(r'^\s*(?:abstract|a\s*b\s*s\s*t\s*r\s*a\s*c\s*t)\s*[—–:.-]?\s*', re.I)
RE_KW = re.compile(r'^\s*(?:index terms|keywords|key words|k\s*e\s*y\s*w\s*o\s*r\s*d\s*s)\b', re.I)
RE_TAG = re.compile(r'\\tag\*?\{([^}]*)\}')
RE_TRAIL_NUM = re.compile(r'(?:\\quad|\\qquad|\s)*\(\s*(\d{1,3}[a-z]?)\s*\)\s*$')
RE_L2_HEAD = re.compile(r'^(?:[A-H]\.|\d{1,2}\.\d{1,2}(?:\.\d{1,2})?\.?)\s+\S')
RE_FIGCAP_ANY = re.compile(r'(?:^|\s)((?:Fig\.?|Figure|FIGURE|FIG\.?)\s*(\d+)\s*[.:|—–-])')
RE_L1_HEAD = re.compile(r'^(?:[IVX]{1,5}\.|\d{1,2}\.?)\s+\S')


# ---------------------------------------------------------------- 运行 MinerU（带缓存）
def run_mineru(pdf, cache_dir, tier, force):
    from mineru import parse
    from mineru.parser.base import ParseResult
    cache = os.path.join(cache_dir, 'middle_json.json')
    if not force and os.path.exists(cache):
        with open(cache, encoding='utf-8') as f:
            return ParseResult.from_json(f.read()), 0.0
    t0 = time.time()
    res = parse(pdf, tier=tier)
    dt = time.time() - t0
    os.makedirs(cache_dir, exist_ok=True)
    with open(cache, 'w', encoding='utf-8') as f:
        f.write(res.to_json())
    return res, dt


def content_items(res):
    """MinerU 结果 → 扁平条目（Content List V1 格式），每条附 body_bbox（图/表本体，不含图题）。"""
    from mineru.render.content_list import render_content_list
    items = render_content_list(res.middle_json)
    # 尽量拿到图/表“本体”的框（不含图题），裁出来的图更干净；内部接口拿不到就用整块框
    try:
        from mineru.render._internal.content_list.common import iter_page_units, visual_body, normalize_bbox
        bodies = []
        for page in res.middle_json.pages:
            for unit in iter_page_units(page.blocks):
                try:
                    bodies.append(normalize_bbox(visual_body(unit).bbox))
                except Exception:
                    bodies.append(None)
        if len(bodies) == len(items):
            for it, b in zip(items, bodies):
                if b:
                    it['body_bbox'] = b
    except Exception:
        pass
    return items


# ---------------------------------------------------------------- 工具
def page_rect(doc, pno, bbox):
    """0–1000 归一化框 → PDF 坐标"""
    r = doc[pno].rect
    x0, y0, x1, y1 = bbox
    return fitz.Rect(x0 / 1000 * r.width, y0 / 1000 * r.height, x1 / 1000 * r.width, y1 / 1000 * r.height)


def caption_text(parts):
    if isinstance(parts, str):
        return X.clean(parts)
    return X.clean(' '.join(p for p in (parts or []) if p))


def eq_label(latex):
    m = RE_TAG.search(latex)
    if m:
        return m.group(1).strip(), RE_TAG.sub('', latex).strip()
    m = RE_TRAIL_NUM.search(latex)
    if m:
        return m.group(1), latex[:m.start()].strip()
    return '', latex.strip()


def strip_display(latex):
    t = latex.strip()
    for a, b in (('$$', '$$'), ('\\[', '\\]')):
        if t.startswith(a) and t.endswith(b):
            t = t[len(a):-len(b)].strip()
    return t


def union(a, b):
    if not a:
        return list(b) if b else None
    if not b:
        return list(a)
    return [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]


def norm_table(html):
    """表格单元格里的 <sub>/<sup>、Markdown 粗体等统一成 $…$ 公式与纯文字"""
    return re.sub(r'(<t[dh][^>]*>)([\s\S]*?)(</t[dh]>)', lambda m: m.group(1) + norm_text(m.group(2)) + m.group(3), html)


def fix_dropcap(blocks, doc):
    """IEEE 首字下沉：MinerU 和规则解析都会丢掉首字母（'OWER systems…'）。
    在前 3 页找字号特别大的单个大写字母补回第一节的第一段。"""
    first = None
    seen_s1 = False
    for b in blocks:
        if b['type'] == 'heading' and b.get('id') == 's1':
            seen_s1 = True
        elif seen_s1 and b['type'] == 'para':
            first = b
            break
    if not first or not re.match(r'^[A-Z]{2,}\s', first['text']):
        return
    sizes, caps = [], []
    for page in list(doc)[:3]:
        for bl in page.get_text('dict')['blocks']:
            for ln in bl.get('lines', []):
                for sp in ln['spans']:
                    t = sp['text'].strip()
                    if t:
                        sizes.append(sp['size'])
                    if len(t) == 1 and t.isupper():
                        caps.append((sp['size'], t))
    if not sizes or not caps:
        return
    body = sorted(sizes)[len(sizes) // 2]
    big = [t for sz, t in caps if sz > body * 1.8]
    if big:
        first['text'] = big[0] + first['text']


def number_tables(figs):
    """MinerU 偶尔漏掉 “TABLE II” 这一行：按前后表号补上（罗马/阿拉伯数字跟随全文风格）"""
    roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV']
    tabs = [f for f in figs if f['type'] == 'table']
    style = 'roman' if any(re.fullmatch(r'[IVX]+', t['n']) for t in tabs) else 'arabic'
    word = 'TABLE' if any(t['caption'].startswith('TABLE') for t in tabs) else 'Table'
    k = 0
    for t in tabs:
        if not t['n'].startswith('u'):
            k = X._num(t['n'])
            continue
        k += 1
        n = roman[k - 1] if style == 'roman' and k <= len(roman) else str(k)
        t['n'] = n
        t['caption'] = f'{word} {n} ' + t['caption'] if t['caption'] else f'{word} {n}'
        old = os.path.basename(t['file'])
        t['_rename'] = (old, f'tab{n}.jpg')


def suspicious_matrix(latex):
    """array/matrix 里一个 & 都没有、但每行有多个元素（\\dots 或多个下标量）→ 识别丢了列分隔符"""
    m = re.search(r'\\begin\{(array|[pbvBV]?matrix)\}(?:\{[^}]*\})?([\s\S]*?)\\end\{\1\}', latex)
    if not m or '&' in m.group(2):
        return False
    rows = [r for r in m.group(2).split('\\\\') if r.strip()]
    return len(rows) > 1 and any(len(re.findall(r'_\s*\{', r)) > 1 or '\\dots' in r for r in rows)


def heading_level(text, text_level):
    if RE_L2_HEAD.match(text):
        return 2
    if RE_L1_HEAD.match(text):
        return 1
    return 1 if (text_level or 1) <= 1 else 2


RE_SUBSUP = re.compile(r'([A-Za-z0-9]+)\s*<(sub|sup)>\s*([^<]{1,30}?)\s*</\2>')


def norm_text(t):
    """MinerU 文字里的 Markdown 粗斜体、<sub>/<sup> 等清理成纯文字 + $…$ 公式"""
    t = str(t or '')
    t = RE_SUBSUP.sub(lambda m: '$\\mathrm{%s}%s{%s}$' % (m.group(1), '_' if m.group(2) == 'sub' else '^', m.group(3)), t)
    t = re.sub(r'</?(?:sub|sup|b|i|em|strong|span)[^>]*>', '', t)
    t = re.sub(r'\*\*(.+?)\*\*', r'\1', t)
    t = t.replace('**', '')
    t = re.sub(r'\[([^\]]+)\]\((?:https?://)[^)]+\)', r'\1', t)   # Markdown 链接只留文字
    return re.sub(r'\s+', ' ', t).strip()


def looks_plain_heading(t):
    """MinerU 偶尔把章节标题当成普通段落：'IV. TEST NETWORK …' 这种全大写、无句号的短行"""
    return len(t) < 140 and bool(re.match(r'^[IVX]{1,5}\.\s+[A-Z]', t)) and t.upper() == t and not t.endswith('.')


def ends_sentence(t):
    return bool(X.TERMINAL.search(t.strip()))


def place(blocks, figs):
    """有编号的图表放到首次引用它的段落之后（跳过紧跟该段的公式）；没被引用或无编号的留在版面原位置。"""
    first = {}
    for i, b in enumerate(blocks):
        if b['type'] == 'para':
            for k in X.refs_in(b['text']):
                first.setdefault(k, i)
    after = {}
    for f in figs:
        i = first.get((f['type'], f['n']))
        if i is None:
            i = f['after']
        else:
            while i + 1 < len(blocks) and blocks[i + 1]['type'] == 'eq':
                i += 1
        after.setdefault(i, []).append(f)
    out = list(after.get(-1, []))
    for i, b in enumerate(blocks):
        out.append(b)
        out += sorted(after.get(i, []), key=lambda f: (f['type'] != 'fig', X._num(f['n']) if not f['n'].startswith('u') else 0))
    return out


# ---------------------------------------------------------------- 主流程
def convert(pdf, outdir, tier='standard', force=False):
    os.makedirs(os.path.join(outdir, 'figures'), exist_ok=True)
    base = X.extract(pdf, outdir)          # 先跑规则解析：拿题录；MinerU 失败时这就是结果
    res, secs = run_mineru(pdf, os.path.join(outdir, 'mineru'), tier, force)
    items = content_items(res)
    doc = fitz.open(pdf)

    blocks, figs = [], []
    started = False
    stop = False
    sec_n = eq_n = 0
    fig_auto = 0

    def add_para(text, kw=False):
        text = text.strip()
        if not text:
            return
        prev = blocks[-1] if blocks else None
        # 跨栏/跨页被切开的段落：上一段没收句、这段小写开头 → 接上
        if prev and prev['type'] == 'para' and not prev.get('kw') and not kw \
                and not ends_sentence(prev['text']) and (re.match(r'^[a-z(\[$,;]', text) or re.search(r'[A-Za-z,]$', prev['text'])):
            prev['text'] += ' ' + text
            return
        b = {'type': 'para', 'text': text}
        if kw:
            b['kw'] = True
        blocks.append(b)

    def crop_item(it, name, max_w=1600, pad=2):
        bbox = it.get('body_bbox') or it.get('bbox')
        if not bbox:
            return 0, 0
        r = page_rect(doc, it['page_idx'], bbox) + (-pad, -pad, pad, pad)
        return X.crop(doc, it['page_idx'], r, os.path.join(outdir, 'figures', name), max_w=max_w)

    pending = []

    def make_fig(group, n, cap):
        nonlocal fig_auto
        if n is None:
            fig_auto += 1
            n = f'u{fig_auto}'                # 无图号（子图、算法框）：用占位号，按位置放
        # 同页的子图合成一个框裁一张；跨页的分开裁
        pages = {}
        for g in group:
            bb = g.get('body_bbox') or g.get('bbox')
            if bb:
                pages[g['page_idx']] = union(pages.get(g['page_idx']), bb)
        files = []
        for k, (pg, bb) in enumerate(sorted(pages.items())):
            name = f'fig{n}.jpg' if k == 0 else f'fig{n}_{k + 1}.jpg'
            w, h = X.crop(doc, pg, page_rect(doc, pg, bb) + (-2, -2, 2, 2), os.path.join(outdir, 'figures', name))
            files.append({'file': 'figures/' + name, 'w': w, 'h': h})
        if not files:
            return
        f = {'type': 'fig', 'n': n, 'file': files[0]['file'], 'w': files[0]['w'], 'h': files[0]['h'], 'caption': cap,
             'page': group[0]['page_idx'], 'after': len(blocks) - 1}
        if len(files) > 1:
            f['more'] = files[1:]
        figs.append(f)

    def flush_visual():
        if pending:
            make_fig(list(pending), None, '')
            pending.clear()

    for it in items:
        if stop:
            break
        typ = it.get('type')
        if typ in SKIP_TYPES:
            continue
        text = norm_text(it.get('text'))
        if typ == 'text' and not it.get('text_level') and started and looks_plain_heading(text):
            it['text_level'] = 1

        if pending and (it.get('text_level') or it['page_idx'] != pending[-1]['page_idx']):
            flush_visual()

        # ---- 标题 / 段落
        if typ == 'text' and it.get('text_level'):
            if X.STOP_HEADS.match(text.strip(' .:')):
                stop = True
                break
            if RE_ABS.match(text) and len(text) < 20:
                blocks.append({'type': 'heading', 'level': 1, 'text': 'Abstract', 'id': 'abs'})
                started = True
                continue
            if not started:
                continue                      # 论文标题、作者等题录区，不进正文
            lvl = heading_level(text, it.get('text_level'))
            if lvl == 1:
                sec_n += 1
                blocks.append({'type': 'heading', 'level': 1, 'text': X.clean(text), 'id': f's{sec_n}'})
            else:
                blocks.append({'type': 'heading', 'level': 2, 'text': X.clean(text)})
            continue

        if typ == 'text':
            if not started:
                m = RE_ABS.match(text)
                if m and len(text) > 80:      # IEEE：“Abstract—…” 摘要直接成段
                    blocks.append({'type': 'heading', 'level': 1, 'text': 'Abstract', 'id': 'abs'})
                    started = True
                    add_para(text[m.end():])
                continue
            if X.RE_FOOTNOTE.search(text) and len(text) < 400:
                continue
            add_para(text, kw=bool(RE_KW.match(text)))
            continue

        if typ == 'list':
            if it.get('sub_type') == 'ref_text':
                stop = True
                break
            if started:
                for li in it.get('list_items') or []:
                    add_para(norm_text(li))
            continue

        if not started:
            continue

        # ---- 公式
        if typ == 'equation':
            flush_visual()
            latex = strip_display(it.get('text') or '')
            label, latex = eq_label(latex)
            prev = blocks[-1] if blocks else None
            # 一个公式被拆成两行（上一行没编号、这一行以运算符开头）→ 合成一个多行公式
            if prev and prev['type'] == 'eq' and not prev['label'] and re.match(r'^\s*[+\-=<>]|^\s*\\(?:times|cdot|leq|geq)', latex):
                prev['lines'] = prev.get('lines', [prev['latex']]) + [latex]
                prev['latex'] = '\\begin{aligned}&' + '\\\\&\\quad '.join(prev['lines']) + '\\end{aligned}'
                prev['label'] = label
                prev['_bbox'] = union(prev['_bbox'], it.get('bbox')) if prev.get('_page') == it['page_idx'] else prev['_bbox']
                continue
            eq_n += 1
            b = {'type': 'eq', 'latex': latex, 'label': label, 'file': f'figures/eq{eq_n}.jpg',
                 '_bbox': it.get('bbox'), '_page': it['page_idx']}
            if suspicious_matrix(latex):
                b['prefer_img'] = True        # 矩阵丢了列分隔符，MathML 会挤成一列：显示原文截图
            blocks.append(b)
            continue

        # ---- 图 / 表 / 图表 / 算法
        cap = ''
        if typ == 'table':
            cap = caption_text(it.get('table_caption'))
            # 下一张表的 “TABLE II” 被并进了这张表的表题末尾 → 去掉
            cap = re.sub(r'(?<=\S)\s+(?:TABLE|Table)\s+(?:[IVXLC]+|\d+)\s*$', '', cap) if X.RE_TABCAP.match(cap) else cap
            if X.RE_FIGCAP.match(cap):        # 被误判成表格的示意图：按图处理
                typ = 'image'
        if typ in ('image', 'chart', 'code'):
            cap = cap or caption_text(it.get('image_caption') or it.get('chart_caption') or it.get('code_caption'))
            m = RE_FIGCAP_ANY.search(cap)
            if m:
                cap = cap[m.start(1):]         # 去掉前面子图标记 “(a) (b)”
            # 多子图：没有图号的块先攒着，遇到带 “Fig. N” 的块一起并成一张图
            pending.append(it)
            if m:
                make_fig(pending, m.group(2), cap)
                pending.clear()
            continue

        if typ == 'table':
            flush_visual()
            m = X.RE_TABCAP.match(cap)
            n = m.group(1) if m else f'u{len(figs) + 1}'
            name = f'tab{n}.jpg'
            w, h = crop_item(it, name)
            t = {'type': 'table', 'n': n, 'file': 'figures/' + name, 'w': w, 'h': h, 'caption': cap,
                 'page': it['page_idx'], 'after': len(blocks) - 1}
            if it.get('table_body'):
                t['html'] = norm_table(it['table_body'])
            foot = caption_text(it.get('table_footnote'))
            if foot:
                t['footnote'] = foot
            figs.append(t)
            continue

    flush_visual()

    # 公式截图（合并多行后再裁）
    for b in blocks:
        if b['type'] == 'eq':
            bb, pg = b.pop('_bbox', None), b.pop('_page', None)
            b.pop('lines', None)
            if bb is not None:
                r = page_rect(doc, pg, bb) + (-3, -3, 3, 3)
                b['w'], b['h'] = X.crop(doc, pg, r, os.path.join(outdir, b['file']), max_w=1400)
                b['pt_w'] = round(r.width)

    fix_dropcap(blocks, doc)
    number_tables(figs)
    for t in figs:
        if '_rename' in t:
            a, b = t.pop('_rename')
            try:
                os.replace(os.path.join(outdir, 'figures', a), os.path.join(outdir, 'figures', b))
                t['file'] = 'figures/' + b
            except OSError:
                pass

    if not any(b['type'] == 'para' for b in blocks):
        raise RuntimeError('MinerU 没解析出正文段落')

    # 段落编号
    pi = 0
    for b in blocks:
        if b['type'] == 'para':
            pi += 1
            b['id'] = f'p{pi}'

    # 有编号的图表放到首次引用它的段落之后（同 extract.py）；无编号的留在原位置
    out = place(blocks, figs)
    for f in figs:
        f.pop('after', None)

    # 规则解析留下、MinerU 结果没用到的截图删掉
    used = {b['file'].split('/')[-1] for b in out if b.get('file')}
    figdir = os.path.join(outdir, 'figures')
    keep_cover = (base.get('cover') or '').split('/')[-1]
    for fn in os.listdir(figdir):
        if fn not in used and fn != keep_cover:
            try:
                os.remove(os.path.join(figdir, fn))
            except OSError:
                pass

    meta = dict(base['meta'])
    abs_paras = []
    for k, b in enumerate(out):
        if b['type'] == 'heading' and b.get('id') == 'abs':
            for b2 in out[k + 1:]:
                if b2['type'] == 'heading':
                    break
                if b2['type'] == 'para' and not b2.get('kw'):
                    abs_paras.append(b2['text'])
            break
    if abs_paras:
        meta['abstract'] = ' '.join(abs_paras)
    meta.update({'n_fig': sum(f['type'] == 'fig' for f in figs), 'n_table': sum(f['type'] == 'table' for f in figs),
                 'n_para': pi, 'n_eq': eq_n, 'parser': 'mineru', 'mineru_tier': tier, 'mineru_seconds': round(secs, 1)})
    result = {'meta': meta, 'cover': X.pick_cover([f for f in figs if f['type'] == 'fig']) or base.get('cover'),
              'blocks': out}
    with open(os.path.join(outdir, 'extract.json'), 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pdf')
    ap.add_argument('outdir')
    ap.add_argument('--tier', default='standard')
    ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    r = convert(a.pdf, a.outdir, a.tier, a.force)
    m = r['meta']
    print(json.dumps({'ok': True, 'parser': 'mineru', 'title': m['title'], 'doi': m['doi'], 'paras': m['n_para'],
                      'figs': m['n_fig'], 'tables': m['n_table'], 'eqs': m['n_eq'],
                      'seconds': m['mineru_seconds']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
