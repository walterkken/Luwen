# 生成展示用的虚构论文 PDF（内容见 content.json，数据全是编的，没有任何真实论文内容）
#   python3 scripts/showcase/make-paper.py out.pdf
import json, os, sys
import fitz
C = json.load(open(os.path.join(os.path.dirname(__file__), 'content.json'), encoding='utf-8'))
doc = fitz.open()
W, H, M = 612, 792, 64
page = doc.new_page(width=W, height=H)
y = 60
def newpage():
    global page, y
    page = doc.new_page(width=W, height=H); y = 60
def put(text, size=10, bold=False, align=0, gap=8, indent=0):
    global y
    font = 'tibo' if bold else 'tiro'
    for _ in range(2):
        r = fitz.Rect(M + indent, y, W - M, H - 50)
        h = page.insert_textbox(r, text, fontsize=size, fontname=font, align=align, lineheight=1.25)
        if h >= 0:
            y += (r.height - h) + gap
            return
        newpage()
    raise SystemExit('text too long')
def fig(f):
    global y
    if y > H - 260: newpage()
    x0, w, h = M + 60, W - 2 * M - 120, 160
    top = y + 10
    page.draw_line((x0, top + h), (x0 + w, top + h), width=0.8)
    page.draw_line((x0, top), (x0, top + h), width=0.8)
    mx = 25.0
    bw = w / (len(f['bars']) * 2 + 1)
    colors = [(0.55, 0.6, 0.7), (0.85, 0.55, 0.3), (0.2, 0.45, 0.8)]
    for i, v in enumerate(f['bars']):
        bx = x0 + bw * (1 + 2 * i)
        bh = h * v / mx
        page.draw_rect(fitz.Rect(bx, top + h - bh, bx + bw, top + h), color=None, fill=colors[i])
        page.insert_text((bx + 4, top + h - bh - 4), f'{v}', fontsize=8, fontname='helv')
        page.insert_text((bx - 6, top + h + 12), f['labels'][i], fontsize=8, fontname='helv')
    for t in (0, 10, 20):
        ty = top + h - h * t / mx
        page.insert_text((x0 - 16, ty + 3), str(t), fontsize=7, fontname='helv')
    y = top + h + 26
    put(f['caption'], 8.5, align=1, gap=12)
m = C['meta']
put(m['journal'] + ' · Vol. 1 · ' + m['year'] + '  (DEMO - fictional paper)', 7.5, gap=14)
put(m['title'], 17, True, align=1, gap=10)
put(', '.join(m['authors']), 10, align=1, gap=2)
put(m['affil'], 8.5, align=1, gap=16)
put('Abstract-' + m['abstract'], 9, gap=6)
put('Index Terms-' + ', '.join(m['keywords']) + '.', 9, gap=14)
for i, p in enumerate(C['paras']):
    if p.get('sec'):
        put(p['sec'], 10, True, gap=6)
    put(p['en'], 10, gap=8)
    for f in C['figs']:
        if f['after'] == i: fig(f)
doc.set_metadata({'title': m['title'], 'author': ', '.join(m['authors'])})
doc.save(sys.argv[1])
