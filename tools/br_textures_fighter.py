# Власні текстури бійця й автомата (замість Mixamo SWAT і HK416 зі Sketchfab):
#   python tools/br_textures_fighter.py   → blender/src/own_body.png, blender/src/own_gun_1k.jpg
# Атлас = клаптики поверхонь (тканина, нейлон, гума, шолом, очі…); розкладка — та сама, що REG у blender/br_fighter.py.
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'blender', 'src'); S = 1024
def vn(w, h, cx, cy, seed):
    r = np.random.default_rng(seed).random((int(cy) + 2, int(cx) + 2)); x = np.arange(w) / w * cx; y = np.arange(h) / h * cy
    i, j = x.astype(int), y.astype(int); u, v = x - i, (y - j)[:, None]; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
    return (r[j][:, i] * (1 - u) + r[j][:, i + 1] * u) * (1 - v) + (r[j + 1][:, i] * (1 - u) + r[j + 1][:, i + 1] * u) * v
def fbm(w, h, cx, cy, n, seed, g=0.55):
    o = 0; t = 0; a = 1.0
    for k in range(n): o = o + vn(w, h, cx * 2 ** k, cy * 2 ** k, seed + k) * a; t += a; a *= g
    return o / t
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def C(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float) / 255
def tint(m, c): return m[..., None] * c
def mix(a, b, t): return a * (1 - t[..., None]) + b * t[..., None]
def grid(w, h): return np.meshgrid(np.arange(w), np.arange(h))
img = np.zeros((S, S, 3)); img[:] = C('#2a2c2e')
def put(x, y, a): img[y:y + a.shape[0], x:x + a.shape[1]] = a
def folds(w, h, seed, cx=5, cy=7):
    """складки тканини: викривлені хребти, освітлені згори"""
    a = fbm(w, h, cx, cy, 3, seed); b = fbm(w, h, cx * 0.8, cy * 1.6, 3, seed + 9); rd = 1 - np.abs(2 * ((a * 2.2 + b * 1.1) % 1) - 1); rd = np.asarray(Image.fromarray(np.uint8(rd * 255)).filter(ImageFilter.GaussianBlur(5)), float) / 255
    gy, gx = np.gradient(rd); return np.clip(-gy * 9 + gx * 4, -1, 1), rd

# тканина форми 1.25 м: синьо-сіра, саржа, складки, потертості
w = h = 640; X, Y = grid(w, h); fl, rd = folds(w, h, 10)
f2, r2 = folds(w, h, 14, 9, 13); m = 1 + 0.50 * fl + 0.28 * f2 + 0.42 * (rd - 0.5); m *= 0.80 + 0.40 * fbm(w, h, 6, 6, 5, 30); m *= 1 + 0.045 * np.sign(np.sin((X + Y) * np.pi / 2 + 0.4)) + 0.05 * (np.random.default_rng(1).random((h, w)) - 0.5)
c = tint(m, C('#465a69')); c = mix(c, tint(m, C('#22303b')), sm(0.48, 0.56, fbm(w, h, 7, 9, 3, 40))); c = mix(c, tint(m, C('#62747f')), sm(0.54, 0.66, fbm(w, h, 9, 11, 4, 50)) * 0.85)
put(0, 0, c)
# нейлон жилета .75 м: темний, ряди строп MOLLE зі стібками
w = h = 384; X, Y = grid(w, h); n = 0.92 + 0.16 * fbm(w, h, 5, 5, 4, 60) + 0.05 * (np.random.default_rng(2).random((h, w)) - 0.5); n *= 1 + 0.05 * np.sign(np.sin(X * np.pi / 1.5)) * np.sign(np.sin(Y * np.pi / 1.5))
r = Y % 26; st = (r < 13); n = np.where(st, n * 1.16, n); n *= np.where(r == 0, 1.18, 1) * np.where((r == 13) | (r == 14), 0.55, 1); n = np.where(st & (X % 20 < 1), n * 0.80, n); n *= 0.70 + 0.60 * fbm(w, h, 4, 4, 5, 61); put(640, 0, tint(n, C('#26282a')))
w, h = 384, 140; X, Y = grid(w, h); fl, rd = folds(w, h, 65, 5, 3); n = (1 + 0.35 * fl) * (0.70 + 0.60 * fbm(w, h, 6, 4, 5, 66)) * (1 + 0.05 * np.sign(np.sin(X * np.pi / 1.5)) * np.sign(np.sin(Y * np.pi / 1.5))); put(640, 244, tint(n, C('#2a2d2f')))   # гладкий нейлон — підсумки, ремені
# гума/пластик: гладке темне, дрібні подряпини
w, h = 384, 192; n = 0.72 + 0.35 * fbm(w, h, 6, 4, 4, 70) + 1.5 * sm(0.56, 0.74, fbm(w, h, 9, 7, 3, 72)) + 0.04 * (np.random.default_rng(3).random((h, w)) - 0.5); sc = sm(0.86, 0.9, vn(w, h, 8, 120, 75)) * sm(0.55, 0.7, vn(w, h, 6, 4, 76)); put(640, 384, tint(n * (1 + 0.5 * sc), C('#1e2021')))
# шолом: чохол із тканини, шви
w, h = 384, 288; X, Y = grid(w, h); fl, rd = folds(w, h, 80, 4, 4); n = (1 + 0.22 * fl) * (0.76 + 0.48 * fbm(w, h, 5, 4, 5, 85)) * (1 + 0.04 * np.sign(np.sin((X + Y) * np.pi / 2 + 0.4)))
c = tint(n, C('#465a69')); c = mix(c, tint(n, C('#293843')), sm(0.49, 0.56, fbm(w, h, 6, 5, 3, 90))); sx = np.abs((X % 96) - 48); c *= np.where(sx < 1, 0.62, np.where((sx < 4) & (Y % 6 < 3) & (sx > 2), 1.22, 1))[..., None]; put(0, 640, c)
# в'язана балаклава
w, h = 256, 160; X, Y = grid(w, h); n = (0.92 + 0.16 * fbm(w, h, 5, 4, 4, 95)) * (1 + 0.10 * np.sin(X * 2 * np.pi / 4)) * (1 + 0.04 * np.sin(Y * np.pi)); put(384, 768, tint(n, C('#2c3640')))
# рукавиця: тканина+шкіра
w, h = 256, 192; n = (0.6 + 0.8 * fbm(w, h, 7, 5, 4, 100)) * (1 + 0.06 * (np.random.default_rng(4).random((h, w)) - 0.5)); put(640, 640, tint(n, C('#232526')))
# підошва, скло окулярів, метал
w, h = 256, 64; X, Y = grid(w, h); put(768, 576, tint(np.where(X % 14 < 4, 0.6, 1.0) * (0.95 + 0.1 * fbm(w, h, 9, 3, 3, 110)), C('#1d1e1f')))
w, h = 128, 64; X, Y = grid(w, h); g = 0.35 + 0.5 * sm(0.8, 0.1, Y / h) ; g += 0.55 * np.exp(-((X - 34 - Y * 0.4) / 9.0) ** 2) * sm(0.9, 0.2, Y / h) + 0.25 * np.exp(-((X - 52 - Y * 0.4) / 4.0) ** 2); put(640, 576, g[..., None] * C('#6f8796') * 0.8)
w, h = 64, 64; put(896, 640, tint(0.9 + 0.2 * fbm(w, h, 6, 6, 3, 120), C('#74787a')))
# очі: малюємо вчетверо більшими
K = 4; w, h = 256 * K, 128 * K; im = Image.new('RGB', (w, h), (190, 140, 112)); d = ImageDraw.Draw(im); cx = w / 2
def el(x, y, a, b, c_): d.ellipse([x - a, y - b, x + a, y + b], fill=c_)
for s in (-1, 1):
    x = cx + s * 46 * K; y = 66 * K; el(x, y - 2 * K, 34 * K, 24 * K, (158, 108, 86)); el(x, y, 25 * K, 13 * K, (120, 76, 60))
im = im.filter(ImageFilter.GaussianBlur(7 * K)); d = ImageDraw.Draw(im)
for s in (-1, 1):
    x = cx + s * 46 * K; y = 66 * K
    d.polygon([(x - 21 * K, y + 1 * K), (x - 11 * K, y - 8 * K), (x + 2 * K, y - 8 * K), (x + 13 * K, y - 6 * K), (x + 21 * K, y + 1 * K), (x + 10 * K, y + 5 * K), (x - 8 * K, y + 5 * K)], fill=(222, 214, 206))
    el(x, y - K, 8.5 * K, 8.5 * K, (62, 84, 92)); el(x, y - K, 4 * K, 4 * K, (12, 12, 14)); el(x + 3 * K, y - 4 * K, 1.8 * K, 1.8 * K, (245, 245, 245))
    d.line([(x - 22 * K, y + 1 * K), (x - 11 * K, y - 9 * K), (x + 2 * K, y - 11 * K), (x + 14 * K, y - 8 * K), (x + 22 * K, y + 1 * K)], fill=(44, 28, 24), width=4 * K, joint='curve')
    d.line([(x - s * 20 * K, y - 21 * K), (x, y - 27 * K), (x + s * 24 * K, y - 22 * K)], fill=(48, 33, 27), width=11 * K, joint='curve')
im = im.filter(ImageFilter.GaussianBlur(1.2 * K)).resize((256, 128), Image.LANCZOS); a = np.asarray(im, float) / 255
Xe, Ye = grid(256, 128); e = np.minimum(Ye, 127 - Ye); a = mix(a, np.broadcast_to(C('#2c3640'), a.shape), sm(15, 6, np.minimum(e, np.minimum(Xe, 255 - Xe) * 0.7))); put(384, 640, a)
Image.fromarray(np.uint8(np.clip(img, 0, 1) * 255 + 0.5)).save(os.path.join(OUT, 'own_body.png'))

# ── автомат ── полімер, анодований метал, гума, сталь, потерте ребро, чорний отвір
img = np.zeros((S, S, 3)); R = np.random.default_rng(9)
def base(w, h, c, seed, gr, sp): return tint((0.93 + 0.14 * fbm(w, h, 5, 5, 4, seed)) * (1 + gr * (R.random((h, w)) - 0.5)) * (1 + 0.45 * sm(0.87, 0.92, vn(w, h, 9, 150, seed + 5)) * sm(0.6, 0.75, vn(w, h, 6, 5, seed + 6)) * sp), C(c))
put(0, 0, base(512, 512, '#3b3d3c', 200, 0.16, 0.4)); put(512, 0, base(512, 512, '#424546', 210, 0.06, 1.0)); put(0, 512, base(512, 256, '#232425', 220, 0.10, 0.2)); put(512, 512, base(256, 256, '#54575a', 230, 0.05, 1.2))
put(768, 512, base(128, 128, '#6d7173', 240, 0.10, 0.5)); put(896, 512, base(128, 128, '#0e0f10', 250, 0.05, 0)); put(768, 640, base(128, 128, '#8a6a35', 260, 0.06, 0.6))
Image.fromarray(np.uint8(np.clip(img, 0, 1) * 255 + 0.5)).save(os.path.join(OUT, 'own_gun_1k.jpg'), quality=90); print('ok')
