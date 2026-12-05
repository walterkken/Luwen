# 给展示用的虚构论文画封面小图（简单图表），不含任何真实论文内容
import sys, random, math
from PIL import Image, ImageDraw
def cover(path, kind, seed):
    random.seed(seed)
    W, H = 640, 400
    im = Image.new('RGB', (W, H), (252, 251, 248)); d = ImageDraw.Draw(im)
    pal = [(10, 96, 200), (255, 149, 0), (52, 199, 89), (175, 82, 222), (255, 45, 85), (48, 176, 199)]
    d.line((60, 340, 600, 340), fill=(60, 60, 60), width=2); d.line((60, 40, 60, 340), fill=(60, 60, 60), width=2)
    if kind == 'line':
        for k in range(3):
            c = pal[(seed + k) % 6]; pts = []
            for i in range(40):
                x = 60 + i * 13.5
                y = 300 - 200 * (1 - math.exp(-i / (6 + 4 * k))) + random.uniform(-8, 8)
                pts.append((x, y))
            d.line(pts, fill=c, width=4)
    elif kind == 'bar':
        n = 6
        for i in range(n):
            h = random.uniform(60, 280); c = pal[(seed + i) % 6]
            d.rectangle((90 + i * 85, 340 - h, 140 + i * 85, 340), fill=c)
    elif kind == 'scatter':
        for i in range(160):
            x = random.uniform(70, 590); y = 330 - (x - 60) * 0.45 + random.gauss(0, 30)
            c = pal[(seed + (i % 2) * 3) % 6]; d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=c)
    elif kind == 'graph':
        nodes = [(random.uniform(90, 570), random.uniform(60, 320)) for _ in range(14)]
        for i in range(14):
            for j in range(i + 1, 14):
                if random.random() < 0.18: d.line((nodes[i], nodes[j]), fill=(170, 170, 170), width=2)
        for i, (x, y) in enumerate(nodes):
            c = pal[(seed + i) % 6]; d.ellipse((x - 13, y - 13, x + 13, y + 13), fill=c)
    elif kind == 'heat':
        for i in range(12):
            for j in range(8):
                v = (math.sin(i / 2 + seed) + math.cos(j / 1.5)) / 4 + .5
                d.rectangle((70 + i * 44, 50 + j * 36, 112 + i * 44, 84 + j * 36), fill=(int(255 * v), int(120 + 80 * (1 - v)), int(255 * (1 - v))))
    im.save(path, quality=88)
if __name__ == '__main__':
    cover(sys.argv[1], sys.argv[2], int(sys.argv[3]))
