# Батл Рояль: власний атлас дерев (замість карток-гілок із o_leaves.webp).   python tools/br_textures_trees.py → public/models/br/tex/o_trees.webp
# 2×2 плитки по 512: [0] листяний клубок (дуб), [1] «спідниця» ялини (зверху стовбур, знизу бахрома гілок; краї дзеркаляться), [2] клубок берези, [3] пучки соснової хвої
# Усе — «множник» довкола 0.5 (колір дає вершина), альфа — обрізка.
import math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'public', 'models', 'br', 'tex'); T = 1536
def col(k, w=0.0): k = max(0.12, min(1.0, k)); return (int(255 * min(1, k * (1 + 0.10 * w))), int(255 * k), int(255 * min(1, k * (1 - 0.22 * w))), 255)
def leaf(d, x, y, a, L, W, k, w):
    c, s = math.cos(a), math.sin(a); P = lambda t, q: (x + c * t * L - s * q * W, y + s * t * L + c * q * W)
    up = [P(0, 0), P(0.25, 0.42), P(0.55, 0.46), P(0.82, 0.25), P(1, 0)]; dn = [P(0, 0), P(0.25, -0.42), P(0.55, -0.46), P(0.82, -0.25), P(1, 0)]
    d.polygon(up, fill=col(k * 0.90, w)); d.polygon(dn, fill=col(k * 1.08, w)); d.line([P(0, 0), P(0.95, 0)], fill=col(k * 0.72, w), width=3)
def clump(seed, n_sub, leafL, per, rad, droop=0.0, hole=0.0):
    """клубок із під-клубків: кожен світліший зверху й темніший знизу, дальні — темніші"""
    R = random.Random(seed); im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im); subs = []
    for i in range(n_sub):
        t = (i + 0.5) / n_sub; r = rad * math.sqrt(t); a = i * 2.39996 + R.uniform(-0.2, 0.2); subs.append((T / 2 + math.cos(a) * r, T / 2 + math.sin(a) * r, R.uniform(0.85, 1.15) * T * 0.150, R.random()))
    for lay in range(3):                                                                          # від темного споду до світлого верху
        R.shuffle(subs)
        for (sx, sy, sr, sz) in subs:
            L = []
            for k in range(per):
                a = R.random() * math.tau; r = math.sqrt(R.random()) * sr * (1.12 - lay * 0.16); x, y = sx + math.cos(a) * r, sy + math.sin(a) * r - lay * sr * 0.14
                if hole and R.random() < hole and lay == 0: continue
                v = (y - sy) / sr; lit = (0.30, 0.50, 0.72)[lay] * (1.0 - 0.28 * v) * R.uniform(0.80, 1.20); ang = math.atan2(y - T / 2, x - T / 2) + R.uniform(-1.1, 1.1)
                if droop: ang = ang * (1 - droop) + math.pi / 2 * droop + R.uniform(-0.3, 0.3)
                L.append((y, x, ang, lit, R.random()))
            for (y, x, ang, lit, w) in sorted(L, key=lambda q: -q[0]): leaf(d, x, y, ang, leafL * R.uniform(0.8, 1.25), leafL * 0.62, lit, w)
    return im
def needles(d, x, y, a, L, k, R, w=4, spread=0.75):
    """гілочка з хвоєю: від (x, y) у напрямку a"""
    n = max(4, int(L / 9)); c, s = math.cos(a), math.sin(a)
    for i in range(n):
        t = i / n; px, py = x + c * L * t, y + s * L * t; nl = L * 0.34 * (1 - 0.62 * t) + 14
        for q in (-1, 1): b = a + q * (spread + R.uniform(-0.15, 0.15)); d.line([(px, py), (px + math.cos(b) * nl, py + math.sin(b) * nl)], fill=col(k * R.uniform(0.78, 1.2) * (1.10 if q < 0 else 0.90) * (0.85 + 0.3 * t), R.random()), width=w)
    d.line([(x + c * L * 0.8, y + s * L * 0.8), (x + c * (L + 16), y + s * (L + 16))], fill=col(k * 1.15, 0.5), width=w)
def skirt(seed):
    """розгортка ярусу: верх — біля стовбура (щільно й темно), низ — кінчики лап. Лівий і правий край симетричні, тож дзеркальне повторення без шва"""
    R = random.Random(seed); im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for lay, (k, nb, l0, l1) in enumerate(((0.26, 7, 0.55, 0.68), (0.44, 5, 0.66, 0.86), (0.68, 4, 0.74, 0.92))):
        xs = [(i / nb) * T for i in range(nb + 1)] if lay != 2 else [((i + 0.5) / nb) * T for i in range(nb)]
        for bx in xs:
            ln = T * R.uniform(l0, l1); edge = bx < 1 or bx > T - 1
            if edge: ln = T * (l0 + l1) / 2
            sw = 0 if edge else R.uniform(-0.07, 0.07); nseg = 15
            for i in range(nseg):                                                                  # бічні гілочки: біля стовбура короткі, посередині найдовші
                t = (i + 0.4) / nseg; y = -30 + t * ln; x = bx + sw * y; tl = T * (0.035 + 0.135 * math.sin(math.pi * min(1, t * 0.86 + 0.14))) * (T / nb / (T / 5)) ** 0.5; shade_ = k * (0.55 + 0.62 * t)
                st = R.getstate()
                for q in (-1, 1):
                    if edge: R.setstate(st)                                                        # на краю плитки обидві половини — дзеркальні
                    a = math.pi / 2 + q * (0.95 - 0.35 * t + (0 if edge else R.uniform(-0.1, 0.1))); needles(d, x, y, a, tl * R.uniform(0.85, 1.15), shade_, R, w=6)
            needles(d, bx + sw * ln * 0.9, ln * 0.9, math.pi / 2, T * 0.085, k * 1.2, R, w=6, spread=0.6)
    a = np.asarray(im).copy(); yy = np.linspace(0, 1, T)[:, None]; base = (yy < 0.30) & (a[..., 3] == 0); a[base] = (46, 50, 42, 255); return Image.fromarray(a)      # суцільна темна підкладка біля стовбура
def tufts(seed):
    R = random.Random(seed); im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for lay, (k, n, rad) in enumerate(((0.28, 28, 0.36), (0.48, 22, 0.33), (0.74, 15, 0.28))):
        P = []
        for i in range(n): r = rad * T * math.sqrt((i + 0.5) / n); a = i * 2.39996 + lay; P.append((T / 2 + r * math.cos(a) + R.uniform(-25, 25), T / 2 + r * math.sin(a) + R.uniform(-25, 25) - lay * 18))
        for (x, y) in sorted(P, key=lambda p: -p[1]):
            rr = T * R.uniform(0.085, 0.115); v = (y - T / 2) / (T * 0.4)
            for j in range(86): a = R.random() * math.tau; L = rr * R.uniform(0.65, 1.1); d.line([(x, y), (x + math.cos(a) * L, y + math.sin(a) * L)], fill=col(k * (1 - 0.25 * math.sin(a)) * (1 - 0.15 * v) * R.uniform(0.75, 1.2), R.random()), width=6)
    return im
def tile(im, keep=0.75):
    """до 512, множник із середнім 0.5; прозоре заливається сусіднім кольором, альфа трохи щільніша — щоб здалеку крона не «дірявіла»"""
    im = im.resize((512, 512), Image.LANCZOS); a = np.asarray(im, float) / 255; al = a[..., 3]; m = (a[..., :3] * al[..., None]).sum((0, 1)) / al.sum(); rgb = np.clip(0.5 * (a[..., :3] / m.mean()) ** 0.92, 0.10, 1.0)
    acc = rgb * al[..., None]; w = al.copy()
    for rad in (2, 4, 8, 16, 32, 64):
        B = lambda q: np.asarray(Image.fromarray(np.uint8(np.clip(q, 0, 1) * 255)).filter(ImageFilter.GaussianBlur(rad)), float) / 255
        bc, bw = B(rgb * al[..., None]), B(al); s = (w < 0.02) & (bw > 0.004); acc[s] = bc[s]; w[s] = bw[s]
    rgb = np.where(w[..., None] > 0, acc / np.maximum(w[..., None], 1e-4), 0.4); return Image.fromarray(np.uint8(np.clip(np.dstack([rgb, np.clip(al * 1.15, 0, 1)]), 0, 1) * 255 + 0.5), 'RGBA')
A = Image.new('RGBA', (1024, 1024)); tiles = [clump(3, 15, 92, 44, T * 0.265), skirt(11), clump(8, 13, 70, 46, T * 0.275, droop=0.45, hole=0.25), tufts(5)]
for k, t in enumerate(tiles): A.paste(tile(t), ((k % 2) * 512, (k // 2) * 512))
p = os.path.join(OUT, 'o_trees.webp'); A.save(p, quality=84, method=6, exact=True); print('o_trees', os.path.getsize(p))
if os.environ.get('PREVIEW'): b = Image.new('RGB', A.size, (120, 160, 200)); b.paste(A.convert('RGB'), mask=A.split()[3].point(lambda v: 255 if v > 92 else 0)); b.save(os.environ['PREVIEW'])
