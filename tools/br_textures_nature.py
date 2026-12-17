# Власні текстури природи для Батл Рояля (замість Poly Haven): трава, лісова підстилка, земля, пісок, скеля, сніг, камінь брил, атлас листя.
#   python tools/br_textures_nature.py     → public/models/br/tex/o_t_*.jpg, o_rock.jpg, o_leaves.webp
# Усе намальовано кодом. Формат спільний: 0.5 = «без змін» (множник кольору вершини), плитка безшовна.
import os, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
_s = open(os.path.join(HERE, 'br_textures_own.py'), encoding='utf-8').read(); exec(compile(_s[:_s.index('# штукатурка')].replace('__file__', repr(os.path.abspath(__file__))), 'own_head', 'exec'))
def fr(cx, cy, n, seed, g=0.75):
    o = 0; t = 0; a = 1.0
    for k in range(n): o = o + vn(cx * 2 ** k, cy * 2 ** k, seed + k) * a; t += a; a *= g
    return o / t
def hi(m, r):                                                         # прибрати великі плями: вони на рельєфі помітно повторюються
    f = np.fft.fftfreq(S) * S; k = np.hypot(f[None], f[:, None]); w = (k > r) | (k == 0); g = m if m.ndim == 3 else m[..., None]
    out = np.stack([np.real(np.fft.ifft2(np.fft.fft2(g[..., c]) * w)) for c in range(g.shape[2])], -1); return out if m.ndim == 3 else out[..., 0]
K = 2; W = S * K                                                      # малюємо вдвічі більшим
def strokes(base, n, length, width, tones, seed, curve=0.0, ang=None):
    """n рисок-травинок; кожна дублюється через край плитки; tones — функція(R) → колір-множник"""
    R = random.Random(seed); im = Image.fromarray(np.uint8(np.clip(base * 0.5, 0, 1) * 255)).resize((W, W), Image.BICUBIC); d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y = R.random() * W, R.random() * W; a = R.random() * 6.283 if ang is None else ang + R.uniform(-0.6, 0.6); L = R.uniform(*length) * K; c = tuple(int(max(0, min(255, v * 127.5))) for v in tones(R)); w = R.uniform(*width) * K; b = R.uniform(-curve, curve)
        pts = []
        for t in (0, 0.35, 0.7, 1): aa = a + b * t; pts.append((x + math.cos(aa) * L * t, y + math.sin(aa) * L * t, w * (1 - t * 0.75)))
        lf = [(px - math.sin(a) * q / 2, py + math.cos(a) * q / 2) for px, py, q in pts]; rt = [(px + math.sin(a) * q / 2, py - math.cos(a) * q / 2) for px, py, q in pts]; poly = lf + rt[::-1]
        for ox in (-W, 0, W):
            if not (-L - 9 < x + ox < W + L + 9): continue
            for oy in (-W, 0, W):
                if -L - 9 < y + oy < W + L + 9: d.polygon([(u + ox, v + oy) for u, v in poly], fill=c)
    return np.asarray(im.resize((S, S), Image.LANCZOS), float) / 127.5
def tint(l, w, g): return (l * (1 + w), l * (1 + g), l * (1 - w))       # яскравість, тепло, зелень
def soft(m, gain): m = m / m.mean((0, 1)); return 1 + (m - 1) * gain

# ── трава: темний низ, кілька шарів травинок дедалі світліших, де-не-де суха
b = rgb(0.62 + 0.22 * fr(24, 24, 3, 1))
for q, (n, l0, l1) in enumerate(((9000, 0.55, 0.85), (9000, 0.75, 1.10), (5200, 0.95, 1.45))): b = strokes(b, n, (9, 22), (1.3, 2.6), lambda R, l0=l0, l1=l1: tint(R.uniform(l0, l1), R.uniform(-0.05, 0.10), R.uniform(0.0, 0.06)), 10 + q, 0.9)
b = strokes(b, 420, (8, 18), (1.2, 2.0), lambda R: tint(R.uniform(1.2, 1.6), 0.16, 0.02), 20, 0.6); save('o_t_grass', np.clip(soft(hi(b, 5), 0.85) * (0.93 + 0.14 * fr(3, 3, 4, 25))[..., None], 0.35, 1.9))

# ── лісова підстилка: земля, глиця, гілочки, опале листя, латки моху
b = rgb(0.62 + 0.5 * fr(12, 12, 5, 30)); mo = sm(0.52, 0.66, fr(6, 6, 5, 40)); b = b * mix(np.ones((S, S, 3)), np.ones((S, S, 3)) * np.array([0.86, 1.08, 0.74]), mo)
b = strokes(b, 7000, (7, 15), (0.8, 1.4), lambda R: tint(R.uniform(0.6, 1.35), R.uniform(0.02, 0.14), 0.0), 41, 0.15); b = strokes(b, 900, (4, 8), (2.5, 4.5), lambda R: tint(R.uniform(0.7, 1.5), R.uniform(0.05, 0.2), 0.0), 42, 0.5); b = strokes(b, 150, (18, 46), (1.6, 3.0), lambda R: tint(R.uniform(0.5, 1.25), 0.06, 0.0), 43, 0.5)
save('o_t_forest', np.clip(soft(hi(b, 5), 0.80), 0.35, 1.9))

def pebbles(b, n, r0, r1, seed, lo, hi_):
    """камінці: світла вершина, тінь знизу-праворуч"""
    R = random.Random(seed); im = Image.fromarray(np.uint8(np.clip(b * 0.5, 0, 1) * 255)).resize((W, W), Image.BICUBIC); d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y = R.random() * W, R.random() * W; r = (r0 + (r1 - r0) * R.random() ** 3) * K; e = R.uniform(0.65, 1.0); a0 = R.random() * 6.28; l = R.uniform(lo, hi_); wv = [R.uniform(0.8, 1.12) for _ in range(8)]; wm = R.uniform(-0.03, 0.08)
        P = [(math.cos(k * 0.785) * r * wv[k], math.sin(k * 0.785) * r * e * wv[k]) for k in range(8)]; P = [(p * math.cos(a0) - q * math.sin(a0), p * math.sin(a0) + q * math.cos(a0)) for p, q in P]
        for ox in (-W, 0, W):
            for oy in (-W, 0, W):
                if not (-r < x + ox < W + r and -r < y + oy < W + r): continue
                for s, dx, f in ((1.12, 0.22, 0.45), (1.0, 0.0, 0.86), (0.72, -0.14, 1.0)): d.polygon([(x + ox + p * s + r * dx, y + oy + q * s + r * dx) for p, q in P], fill=tuple(int(max(0, min(255, v * 127.5 * f))) for v in tint(l, wm, 0)))
    return np.asarray(im.resize((S, S), Image.LANCZOS), float) / 127.5
# ── земля: грудки, тріщинки, камінці
b = rgb((0.66 + 0.62 * fr(10, 10, 6, 50)) * (0.9 + 0.2 * vn(200, 200, 59))); c = np.abs(fr(7, 7, 5, 60) - 0.5); b = b * (1 - 0.30 * (1 - sm(0, 0.012, c)))[..., None]; b = pebbles(b, 1500, 1.2, 7, 61, 0.8, 1.5); save('o_t_dirt', np.clip(soft(hi(b, 5), 0.85), 0.35, 1.9))
# ── пісок: зерно, слабкі брижі, рідкі камінці
rp = np.sin((yy * 22 + 1.6 * fr(3, 3, 3, 70)) * 2 * np.pi); b = rgb((0.93 + 0.14 * np.random.default_rng(71).random((S, S))) * (0.88 + 0.24 * fr(12, 12, 5, 72)) * (1 + 0.035 * rp)); b = pebbles(b, 160, 0.8, 3.2, 73, 0.75, 1.3); save('o_t_sand', np.clip(soft(hi(b, 4), 0.9), 0.35, 1.9))
# ── скеля рельєфу й брили: сколи (комірки з різним тоном), тріщини, зерно
def cells(nx, ny, seed, warp):
    R = np.random.default_rng(seed); P = (np.stack(np.meshgrid(np.arange(nx), np.arange(ny)), -1).reshape(-1, 2) + R.random((nx * ny, 2)) * 0.9) / [nx, ny]; T = R.random(nx * ny); d1 = np.full((S, S), 9.0); d2 = d1.copy(); iid = np.zeros((S, S), int); wx = xx + warp * (fr(4, 4, 5, seed + 1) - 0.5); wy = yy + warp * (fr(4, 4, 5, seed + 9) - 0.5)
    G = R.random((nx * ny, 2)) * 2 - 1; gx = np.zeros((S, S)); gy = gx.copy()
    for k, (a, q) in enumerate(P):
        ux = ((wx - a + 0.5) % 1 - 0.5) * nx; uy = ((wy - q + 0.5) % 1 - 0.5) * ny; dd = np.hypot(ux, uy); n1 = dd < d1; d2 = np.where(n1, d1, np.minimum(d2, dd)); iid = np.where(n1, k, iid); gx = np.where(n1, ux, gx); gy = np.where(n1, uy, gy); d1 = np.where(n1, dd, d1)
    return T[iid], d2 - d1, gx * G[iid, 0] + gy * G[iid, 1]
def stone(nx, ny, seed, warp, lay=0.0):
    t, e, sl = cells(nx, ny, seed, warp); m = (0.88 + 0.22 * t) * (1 + 0.34 * sl) * (0.66 + 0.68 * fr(6, 6 + int(lay * 22), 7, seed + 20, 0.8)); m = m * (1 - 0.30 * (1 - sm(0.0, 0.07, e)) * sm(0.35, 0.65, fr(5, 5, 4, seed + 60))); c = np.abs(fr(4, 5, 6, seed + 30) - 0.5); m = m * (1 - 0.42 * (1 - sm(0, 0.010, c))); m = m * (0.93 + 0.14 * vn(180, 180, seed + 40))
    M = rgb(m); return M * mix(np.ones((S, S, 3)), np.ones((S, S, 3)) * np.array([1.06, 0.98, 0.88]), sm(0.45, 0.65, fr(5, 5, 5, seed + 50)))
save('o_t_rock', np.clip(soft(hi(stone(6, 9, 80, 0.16, 0.5), 2), 0.95), 0.3, 1.9)); save('o_rock', np.clip(soft(stone(4, 4, 200, 0.22), 0.75), 0.35, 1.9))
# ── сніг: м'які намети, блискітки
b = (0.94 + 0.12 * fr(4, 6, 5, 300, 0.6)) * (0.98 + 0.04 * vn(220, 220, 309)); save('o_t_snow', b)

# ── атлас листя: 2×2 (листяне, хвоя, пальма, папороть); хвоя й пальма — з tools/br_textures.py, листок і вайя намальовані тут
_t = open(os.path.join(HERE, 'br_textures.py'), encoding='utf-8').read()
exec(compile('def to_lin(a): return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)\n' + _t[_t.index('# ── атлас гілок'):_t.index('sp = leaf_sprites()')], 'leaves_head', 'exec'))
def leaf_img(R):
    w, h = 110, 230; im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im); g = R.randint(112, 165); col = lambda k: (int(g * 0.74 * k), int(g * k), int(g * 0.55 * k), 255); E = []
    for i in range(25): t = i / 24; E.append((math.sin(math.pi * t ** 0.8) ** 0.85 * (w / 2 - 5) * (1 + 0.06 * (i % 2)), h - 26 - t * (h - 32)))
    d.polygon([(w / 2 - a, y) for a, y in E] + [(w / 2, y) for a, y in E[::-1]], fill=col(0.86)); d.polygon([(w / 2 + a, y) for a, y in E] + [(w / 2, y) for a, y in E[::-1]], fill=col(1.1))
    for i in range(3, 21, 3):
        for q in (-1, 1): d.line([(w / 2, E[i][1]), (w / 2 + q * E[i][0] * 0.8, E[i][1] - 22)], fill=col(0.72), width=3)
    d.line([(w / 2, h), (w / 2, 14)], fill=col(0.62), width=5); return im
def tile_fern_own(seed=4):
    R.seed(seed); im = Image.new('RGBA', (T, T), (0, 0, 0, 0))
    for ang in (-1.02, 0.98, -0.66, 0.64, -0.32, 0.34, 0.0):
        n = 34; h = 620; fr_ = Image.new('RGBA', (300, h), (0, 0, 0, 0)); d = ImageDraw.Draw(fr_); g0 = R.randint(104, 150)
        for i in range(3, n):
            t = i / n; y = h - 6 - t * (h - 16); L = 138 * math.sin(math.pi * min(1, t * 0.9 + 0.12)) ** 0.8 * (1 - t * 0.45)
            for q in (-1, 1): g = g0 * R.uniform(0.85, 1.15); ex, ey = 150 + q * L, y - L * 0.42; d.polygon([(150, y + 7), (150 + q * L * 0.5, y - L * 0.15 + 8), (ex, ey), (150 + q * L * 0.45, y - L * 0.28 - 5), (150, y - 7)], fill=(int(g * 0.74), int(g), int(g * 0.52), 255))
        d.line([(150, h), (150, 14)], fill=(84, 92, 48, 255), width=7); paste_rot(im, fr_, T / 2, T - 8, ang + R.uniform(-0.05, 0.05), T * R.uniform(0.8, 0.97), R.uniform(0.85, 1.1))
    return im
Q = random.Random(9); sp = [leaf_img(Q) for _ in range(8)]; tiles = [tile_broadleaf(sp), tile_conifer(), tile_palm(), tile_fern_own()]; atlas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for k, t in enumerate(tiles): atlas.paste(normalise(t, 0.2).resize((512, 512), Image.LANCZOS), ((k % 2) * 512, (k // 2) * 512))
p = os.path.join(OUT, 'o_leaves.webp'); atlas.save(p, quality=86, method=6, exact=True); print('o_leaves', os.path.getsize(p))

# пучок трави: два варіанти поруч (512×256), стебла віялом; множник (0.5 = колір землі), низ темніший, кінчики світліші
from PIL import ImageDraw
Rg = np.random.default_rng(77); K = 4; W, Hh = 512, 256; acc = np.zeros((Hh, W, 4), np.float32)
big = Image.new('RGBA', (W * K, Hh * K), (112, 118, 92, 0)); dr = ImageDraw.Draw(big)
for v in range(2):
    nb = 46 if v == 0 else 34
    for b in range(nb):
        u = Rg.random(); x0 = 0.5 + (u - 0.5) * 0.62; hh = (0.5 + 0.48 * Rg.random()) * (1 - 0.9 * (u - 0.5) ** 2); lean = (u - 0.5) * 0.5 + (Rg.random() - 0.5) * 0.28; w0 = 0.016 + 0.012 * Rg.random(); tone = 0.84 + 0.3 * Rg.random(); dry = Rg.random() < 0.14
        pts = [(x0 + lean * t ** 1.8, t * hh) for t in np.linspace(0, 1, 12)]
        for (xa, ya), (xb, yb), t in zip(pts, pts[1:], np.linspace(0, 1, 11)):
            wa, wb = w0 * (1 - t ** 2.2) + 0.002, w0 * (1 - min(1, t + 0.09) ** 2.2) + 0.002; g = (92 + 62 * t) * tone; c = (int(min(255, g * (1.16 if dry else 1.02))), int(min(255, g * (1.0 if dry else 1.06))), int(g * (0.78 if dry else 0.84)), 255)
            X = lambda x: min(max((v + x) * 256, v * 256 + 3), v * 256 + 252) * K
            Y = lambda y: (1 - y) * Hh * K
            dr.polygon([(X(xa - wa), Y(ya)), (X(xa + wa), Y(ya)), (X(xb + wb), Y(yb)), (X(xb - wb), Y(yb))], fill=c)
im = big.resize((W, Hh), Image.LANCZOS); A = np.asarray(im).astype(np.float32); al = A[..., 3:] / 255
# під прозорим — колір пучка, щоб край не темнів
M = np.array([118, 124, 98], np.float32); col_ = np.where(al > 0.5, A[..., :3], M)
p_ = os.path.join(OUT, 'o_tuft.webp'); Image.fromarray(np.uint8(np.concatenate([col_, A[..., 3:]], 2)), 'RGBA').save(p_, quality=88, exact=True); print('o_tuft', os.path.getsize(p_))
