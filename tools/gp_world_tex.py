# Текстури світу нової гонки (public/gp/world.js) — усе власне, процедурне, сухий вечір: рівне альбедо без тіней і мокрих плям.
#   python tools/gp_world_tex.py [world|crowd|all] [--prev тека]
# → public/gp/tex/world.webp  — стрічка з K квадратних безшовних шарів 512 px (RGBA; порядок = LAYERS у world.js, шар 0 — угорі,
#                               рядок 0 картинки шару — її ВЕРХ; прозорість має лише листя leafA/leafB — для вирізання по альфі);
# → public/gp/tex/crowd.webp  — атлас глядачів 8×4 (SDF-фігури, порахунок променями в numpy).
# «Матеріальні» шари (бетон, метал, фарба…) зведені до середнього 0.86 sRGB: справжній колір дає відтінок вершини.
import os, sys, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); OUT = os.path.join(ROOT, 'public', 'gp', 'tex'); BR = os.path.join(ROOT, 'public', 'models', 'br', 'tex')
os.makedirs(OUT, exist_ok=True); S = 512; Q = 1024                          # S — розмір шару, Q — робочий розмір (потім зменшуємо вдвічі)
yy, xx = np.mgrid[0:Q, 0:Q].astype(np.float32) / Q                          # y — згори вниз

# ── шум і дрібні помічники ──
def vn(cx, cy, seed, n=Q):
    """безшовний шум значень: cx × cy комірок"""
    r = np.random.default_rng(seed).random((cy, cx)).astype(np.float32)
    def ax(c): t = np.arange(n) / n * c; i = np.floor(t).astype(int); f = (t - i).astype(np.float32); return i % c, (i + 1) % c, f * f * (3 - 2 * f)
    x0, x1, fx = ax(cx); y0, y1, fy = ax(cy); fx = fx[None]; fy = fy[:, None]
    return (r[y0][:, x0] * (1 - fx) + r[y0][:, x1] * fx) * (1 - fy) + (r[y1][:, x0] * (1 - fx) + r[y1][:, x1] * fx) * fy
def fbm(cx, cy, n, seed, g=0.55, size=Q):
    o = 0; t = 0; a = 1.0
    for k in range(n): o = o + vn(cx * 2 ** k, cy * 2 ** k, seed + k, size) * a; t += a; a *= g
    return o / t
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def rgb(m, c=(1, 1, 1)): return m[..., None] * np.array(c, np.float32)
def mix(a, b, t):
    a = np.asarray(a, np.float32); b = np.asarray(b, np.float32); t = np.asarray(t, np.float32)
    return a * (1 - t[..., None]) + b * t[..., None]
def hexc(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255
def blur(a, s):                                                             # безшовне розмиття (FFT)
    if a.ndim == 3: return np.stack([blur(a[..., k], s) for k in range(a.shape[2])], -1)
    h, w = a.shape; fy = np.fft.fftfreq(h)[:, None]; fx = np.fft.rfftfreq(w)[None]; return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * s) ** 2 * (fx * fx + fy * fy)), s=(h, w)).astype(np.float32)
def norm(m, mean=0.86):                                                     # середнє → mean (sRGB)
    m = m if m.ndim == 3 else rgb(m); return np.clip(m * (mean / m.mean()), 0, 1)
def half(a): return a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2, -1).mean((1, 3))
def down(a, n=S):
    while a.shape[0] > n: a = half(a)
    return a
def cells(nx, ny, jit, seed, wx=None, wy=None):
    """безшовні комірки Вороного: (номер, відстань до центра, відстань до межі)"""
    R = np.random.default_rng(seed); P = R.random((ny, nx, 2)) * jit + (1 - jit) / 2; X = (xx if wx is None else wx) * nx; Y = (yy if wy is None else wy) * ny
    ix = np.floor(X).astype(int); iy = np.floor(Y).astype(int); d1 = np.full(X.shape, 9, np.float32); d2 = d1.copy(); idd = np.zeros(X.shape, int)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx = ix + dx; cy = iy + dy; p = P[cy % ny, cx % nx]; d = np.hypot(cx + p[..., 0] - X, cy + p[..., 1] - Y).astype(np.float32); n = d < d1
            d2 = np.where(n, d1, np.minimum(d2, d)); idd = np.where(n, (cy % ny) * nx + cx % nx, idd); d1 = np.where(n, d, d1)
    return idd, d1, d2 - d1
def img(a): return Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + 0.5))
def arr(im): return np.asarray(im, np.float32) / 255
def wrap_dots(n, seed, rmin, rmax):                                          # дрібні крапки: маска 0…1
    im = Image.new('L', (Q, Q), 0); d = ImageDraw.Draw(im); R = random.Random(seed)
    for _ in range(n):
        x, y, r = R.random() * Q, R.random() * Q, rmin + (rmax - rmin) * R.random() ** 3; v = int(110 + 145 * R.random())
        for ox in (-Q, 0, Q):
            for oy in (-Q, 0, Q):
                if -r < x + ox < Q + r and -r < y + oy < Q + r: d.ellipse([x + ox - r, y + oy - r, x + ox + r, y + oy + r], fill=v)
    return arr(im.filter(ImageFilter.GaussianBlur(0.8)))

# ══ матеріали (плитка в метрах — у LAYERS world.js) ══
def concrete():                                                             # збірний бетон, 3 м: м'які плями, пори, сліди опалубки
    m = 0.95 + 0.11 * (fbm(3, 3, 5, 1) - 0.5) * 2 * 0.62; m = m * (0.985 + 0.03 * vn(300, 300, 9)); m *= 1 - 0.05 * sm(0.55, 0.9, fbm(20, 3, 3, 20))
    m *= 1 - 0.30 * wrap_dots(620, 4, 0.8, 4.2); cr = np.abs(fbm(3, 3, 5, 30) - 0.5); m *= 1 - 0.14 * (1 - sm(0.0, 0.004, cr)) * sm(0.55, 0.68, vn(4, 4, 37))
    e = np.minimum(yy * 4 % 1, 1 - yy * 4 % 1) / 4; m *= 1 - 0.07 * (1 - sm(0.0006, 0.003, e)); return norm(mix(rgb(m), rgb(m, (1.0, 0.975, 0.93)), sm(0.45, 0.7, fbm(5, 5, 4, 41))))
def metal():                                                                # оцинкована сталь, 2 м: «морозні» кристали й тонкі риски
    i, d, e = cells(26, 26, 0.9, 5, xx + 0.012 * (fbm(9, 9, 3, 6) - 0.5), yy + 0.012 * (fbm(9, 9, 3, 7) - 0.5)); t = np.random.default_rng(8).random(26 * 26)[i]
    m = 0.95 + 0.075 * (t - 0.5) + 0.03 * (vn(4, 420, 11) - 0.5) + 0.05 * (fbm(3, 3, 4, 13) - 0.5); m *= 1 - 0.035 * sm(0.60, 0.85, fbm(26, 2, 3, 15)); return norm(rgb(m, (0.985, 0.995, 1.0)))
def paint():                                                                # фарбована поверхня, 4 м: майже рівна
    m = 0.97 + 0.030 * (fbm(3, 3, 5, 21) - 0.5) * 2 + 0.012 * (vn(256, 256, 22) - 0.5); m *= 1 - 0.028 * sm(0.58, 0.9, fbm(34, 2, 3, 23)); sc = sm(0.86, 0.9, vn(8, 300, 24)) * sm(0.62, 0.72, vn(6, 6, 25)); m *= 1 - 0.05 * sc
    return norm(rgb(m), 0.90)
def corr():                                                                 # профлист, 2 м: 8 хвиль, стик листів і саморізи
    c = xx * 8 % 1; e = np.abs(c - 0.5) * 2; top = sm(0.40, 0.56, e); m = 0.80 + 0.17 * top                          # верхня полиця світліша за западину
    m += 0.05 * np.exp(-((e - 0.60) / 0.035) ** 2) - 0.12 * np.exp(-((e - 0.40) / 0.05) ** 2); lap = np.minimum(yy, 1 - yy); m *= 1 - 0.30 * (1 - sm(0.0008, 0.0045, lap)); m *= 0.975 + 0.05 * fbm(3, 3, 4, 31)
    sx = np.minimum(np.abs((xx * 8) % 1 - 0.0), 1 - (xx * 8) % 1) / 8; sy = np.abs((yy * 2 + 0.02) % 1 - 0.06) / 2; m *= 1 - 0.38 * (np.hypot(sx, sy) < 0.0042); return norm(rgb(m))
def panel():                                                                # касетний фасад, 4 м: 2 × 4 касети зі швами 2 см
    cx = xx * 2; cy = yy * 4; i = np.floor(cx).astype(int) + 2 * np.floor(cy).astype(int); t = np.random.default_rng(41).random(8)[i]; ex = np.minimum(cx % 1, 1 - cx % 1) / 2 * 4; ey = np.minimum(cy % 1, 1 - cy % 1) / 4 * 4; e = np.minimum(ex, ey)
    m = 0.95 + 0.045 * (t - 0.5) + 0.018 * (fbm(4, 4, 4, 42) - 0.5); m = m + 0.035 * np.exp(-((e - 0.028) / 0.009) ** 2); m *= 0.40 + 0.60 * sm(0.008, 0.017, e); return norm(rgb(m), 0.88)
def louvre():                                                               # жалюзі / ролета, 1 м: 10 ламелей
    c = yy * 10 % 1; m = 0.99 - 0.20 * c + 0.05 * np.exp(-((c - 0.08) / 0.05) ** 2); m *= 1 - 0.55 * np.exp(-((np.minimum(c, 1 - c)) / 0.055) ** 2); m *= 0.98 + 0.04 * fbm(3, 3, 4, 51); return norm(rgb(m), 0.80)
def wood():                                                                 # кедрова рейка, 2.4 м: 16 дощок уздовж v
    N = 16; c = xx * N; i = np.floor(c).astype(int) % N; f = c % 1; R = np.random.default_rng(61); tone = R.random(N); hue = R.random(N); sh = R.integers(0, Q, N)
    g = np.take_along_axis(fbm(90, 3, 4, 62), (np.arange(Q)[:, None] + sh[i]) % Q, 0); m = 0.80 + 0.17 * tone[i] + 0.22 * (g - 0.5); m = mix(rgb(m, hexc('#cf9a63') * 1.12), rgb(m, hexc('#a96f3f') * 1.15), 0.55 * hue[i] + 0.45 * sm(0.35, 0.7, g))
    e = np.minimum(f, 1 - f); m *= (0.36 + 0.64 * sm(0.02, 0.085, e))[..., None]; cut = (yy + sh[i] / Q) % 1; m *= (0.6 + 0.4 * sm(0.0, 0.0022, np.minimum(cut, 1 - cut)))[..., None]; return np.clip(m, 0, 1)
def fabric():                                                               # тентова тканина / мембрана, 3 м: шви й ледь помітні хвилі
    m = 0.965 + 0.05 * (fbm(3, 2, 4, 71) - 0.5) * 2 + 0.02 * np.where((np.floor(xx * 256) + np.floor(yy * 256)) % 2 == 0, 1, -1) * 0.5; e = np.minimum(xx * 2 % 1, 1 - xx * 2 % 1) / 2 * 3; m *= 1 - 0.07 * np.exp(-((e - 0.03) / 0.006) ** 2) - 0.05 * (e < 0.03); return norm(rgb(m), 0.90)
def paving():                                                               # службова дорога, 4 м: сухий світлий асфальт із зерном
    n = vn(512, 512, 81) * 0.6 + vn(300, 300, 82) * 0.4; m = 0.86 + 0.24 * (n - 0.5) + 0.10 * (fbm(3, 3, 5, 83) - 0.5); m += 0.12 * sm(0.80, 0.9, vn(400, 400, 84)); cr = np.abs(fbm(3, 3, 5, 86) - 0.5); m *= 1 - 0.22 * (1 - sm(0.0, 0.0035, cr)) * sm(0.52, 0.62, vn(3, 3, 87))
    return norm(rgb(m, (1.0, 0.985, 0.965)), 0.80)
def seats():                                                                # ряд крісел, 4 м = 8 місць: нижня половина картинки — спинки, верхня — сидіння
    o = np.zeros((Q, Q, 3), np.float32) + 0.055; R = np.random.default_rng(91); t = 0.80 + 0.20 * R.random(8); t[[2, 5]] = [0.60, 0.68]; c = xx * 8; i = np.floor(c).astype(int) % 8; f = (c % 1 - 0.5)
    v = (yy * 2) % 1                                                         # у кожній половині 0 — верх
    def rr(w, h, cy, r): qx = np.abs(f) * 0.5 - w / 2 + r; qy = np.abs(v - cy) * 0.5 - h / 2 + r; return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r       # метри
    d = rr(0.445, 0.44, 0.47, 0.075); a = 1 - sm(-0.004, 0.004, d); k = np.abs(f) * 2; sh = 0.86 + 0.10 * k ** 2 - 0.10 * sm(0.55, 0.95, v) + 0.12 * np.exp(-((d + 0.012) / 0.012) ** 2)      # легка ввігнутість і світліший край
    hole = 1 - sm(-0.003, 0.003, np.hypot(np.maximum(np.abs(f) * 0.5 - 0.055, 0), (v - 0.17) * 0.5) - 0.016); back = sh * (1 - 0.82 * hole)
    d2 = rr(0.44, 0.46, 0.50, 0.06); a2 = 1 - sm(-0.004, 0.004, d2); pan = 0.90 + 0.10 * k ** 2 - 0.16 * np.exp(-((v - 0.42) / 0.22) ** 2) + 0.10 * np.exp(-((d2 + 0.012) / 0.012) ** 2)
    low = yy >= 0.5; A = np.where(low, a, a2); B = np.where(low, back, pan); return np.clip(o * (1 - A[..., None]) + rgb(B * t[i]) * A[..., None], 0, 1)
def tyre():                                                                 # штабель шин збоку, 2 м: 3 колони × 9 шин
    c = xx * 3; i = np.floor(c).astype(int) % 3; f = np.abs(c % 1 - 0.5) * 2; r = yy * 9 + np.array([0.0, 0.03, -0.02])[i]; j = np.floor(r).astype(int) % 9; g = r % 1; R = np.random.default_rng(101); t = R.random((9, 3))[j, i]
    side = np.sqrt(np.clip(1 - (f / 0.985) ** 2, 0, 1)); prof = np.sqrt(np.clip(1 - (np.abs(g - 0.5) * 2 / 0.98) ** 6, 0, 1)); m = 0.23 + 0.07 * t; m = m * (0.42 + 0.58 * side) * (0.30 + 0.70 * prof)
    tr = np.abs((np.arcsin(np.clip(c % 1 * 2 - 1, -1, 1)) * 9 + 0.6 * np.sign(g - 0.5) * np.abs(g - 0.5) * 6) % 1 - 0.5) * 2; m *= 1 - 0.28 * sm(0.72, 0.95, tr) * sm(0.48, 0.38, np.abs(g - 0.5)); m *= 1 - 0.25 * np.exp(-((np.abs(g - 0.5) - 0.16) / 0.03) ** 2)
    m *= 0.86 + 0.26 * fbm(6, 6, 4, 104); return np.clip(mix(rgb(m), rgb(m, (1.18, 1.08, 0.93)), sm(0.45, 0.75, fbm(5, 5, 4, 108))), 0, 1)
def tyretop():                                                              # шини згори, 2 м: 3 × 3
    cx = xx * 3 % 1 - 0.5; cy = yy * 3 % 1 - 0.5; r = np.hypot(cx, cy) * 2; j = np.floor(yy * 3).astype(int) * 3 + np.floor(xx * 3).astype(int); t = np.random.default_rng(111).random(9)[j]
    m = np.where(r < 0.985, 0.215 + 0.05 * t, 0.035); w = (r - 0.52) / 0.46; m = np.where((r > 0.52) & (r < 0.985), m * (0.72 + 0.42 * np.clip(np.sin(np.clip(w, 0, 1) * np.pi), 0, 1) ** 0.7), m); m += 0.035 * np.exp(-((r - 0.80) / 0.012) ** 2) + 0.03 * np.exp(-((r - 0.60) / 0.014) ** 2)
    m = np.where(r < 0.52, 0.030 + 0.05 * sm(0.36, 0.52, r), m); m *= 0.85 + 0.3 * fbm(8, 8, 3, 113); return np.clip(mix(rgb(m), rgb(m, (1.16, 1.07, 0.94)), sm(0.4, 0.7, fbm(4, 4, 4, 118))), 0, 1)
def bark():                                                                 # кора, 1 м: повздовжні пасма з нерівними борознами
    wx = (xx + 0.05 * (fbm(6, 5, 4, 121) - 0.5) + 0.012 * (fbm(24, 16, 3, 126) - 0.5)) % 1; wy = (yy + 0.10 * (fbm(5, 4, 3, 128) - 0.5)) % 1; idd, d1, e = cells(22, 5, 1.0, 122, wx, wy); r = np.random.default_rng(123).random(110).astype(np.float32); cr = sm(0.0, 0.26, e + 0.30 * (fbm(18, 10, 4, 130) - 0.42)); m = (0.46 + 0.34 * cr) * (0.80 + 0.34 * r[idd]); m *= 0.74 + 0.52 * fbm(60, 9, 4, 124); m *= 0.86 + 0.28 * fbm(3, 5, 3, 125)
    return np.clip(mix(rgb(m, (1.0, 0.88, 0.76)), rgb(m, (0.90, 0.90, 0.82)), sm(0.45, 0.8, fbm(4, 4, 4, 129))), 0, 1)

# ── листя: малюємо листочки поштучно у 4× і зменшуємо; під прозорим фоном лишається колір сусіднього листя (без темних облямівок) ──
def leafpoly(x, y, a, l, w, bend=0.0):
    c, s = math.cos(a), math.sin(a); P = []
    for t, k in ((0, 0), (0.18, 0.62), (0.42, 1), (0.70, 0.74), (1, 0), (0.70, -0.74), (0.42, -1), (0.18, -0.62)):
        u = t * l; v = k * w / 2 + bend * l * t * t; P.append((x + c * u - s * v, y + s * u + c * v))
    return P
def spray(n, seed, kind):
    """одна картинка гілочки у квадраті n×n: rgb + a"""
    R = random.Random(seed); im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im); C = n / 2
    def col(l, warm):                                                        # світлий нейтрально-зелений: колір породи дає відтінок дерева
        return (int(np.clip((0.86 + 0.14 * warm) * l, 0, 1) * 255), int(np.clip(0.98 * l, 0, 1) * 255), int(np.clip((0.66 - 0.16 * warm) * l, 0, 1) * 255), 255)
    if kind == 'broad' or kind == 'small':
        N, L0, W = (330, n * 0.088, 0.52) if kind == 'broad' else (780, n * 0.050, 0.36)
        for b in range(9):                                                   # гілочки
            a = b / 9 * 2 * math.pi + R.uniform(-0.3, 0.3); r = n * R.uniform(0.32, 0.44); d.line([(C, C), (C + math.cos(a) * r, C + math.sin(a) * r)], fill=(120, 96, 66, 255), width=max(2, n // 200))
        for k in range(N):
            z = k / N; a = R.uniform(0, 2 * math.pi); lob = 0.80 + 0.20 * math.sin(a * 3 + seed) * math.cos(a * 5 + seed * 2); r = n * 0.44 * lob * math.sqrt(R.random()) * (0.86 if z < 0.4 else 1.0); x = C + math.cos(a) * r; y = C + math.sin(a) * r
            l = L0 * R.uniform(0.7, 1.15); o = a + R.uniform(-1.0, 1.0) + 0.35 * math.sin(a); lum = (0.46 + 0.50 * z) * R.uniform(0.82, 1.08); P = leafpoly(x - math.cos(o) * l * 0.5, y - math.sin(o) * l * 0.5, o, l, l * W * R.uniform(0.8, 1.1), R.uniform(-0.15, 0.15))
            w = R.random(); d.polygon(P, fill=col(lum, w))
            if kind == 'broad' and z > 0.35: d.line([P[0], P[4]], fill=col(min(1, lum * 1.16), w), width=max(1, n // 420))
    elif kind == 'pine':                                                     # пучки довгої хвої
        for k in range(46):
            z = k / 46; a = R.uniform(0, 2 * math.pi); r = n * 0.36 * math.sqrt(R.random()); x = C + math.cos(a) * r; y = C + math.sin(a) * r; lum = (0.44 + 0.50 * z) * R.uniform(0.88, 1.05); w = R.random() * 0.6
            for q in range(44): b = R.uniform(0, 2 * math.pi); l = n * R.uniform(0.07, 0.125); lm = lum * R.uniform(0.78, 1.12); d.line([(x, y), (x + math.cos(b) * l, y + math.sin(b) * l)], fill=col(lm, w), width=max(2, n // 230))
    elif kind == 'tall':                                                     # тополя / кипарис: штрихи вгору
        for k in range(560):
            z = k / 560; u = R.uniform(-1, 1); y = n * R.uniform(0.06, 0.94); half_w = n * 0.40 * (0.62 + 0.38 * math.sin(y / n * math.pi)); x = C + u * half_w; l = n * R.uniform(0.05, 0.10); o = -math.pi / 2 + u * 0.55 + R.uniform(-0.45, 0.45); lum = (0.42 + 0.54 * z) * R.uniform(0.82, 1.08); d.polygon(leafpoly(x, y + l / 2, o, l, l * 0.34), fill=col(lum, R.random() * 0.8))
    a = arr(im); c = a[..., :3] * a[..., 3:]; return c, a[..., 3]
def leaflayer(kinds, seed):
    n = 1024; C = np.zeros((2 * n, 2 * n, 3), np.float32); A = np.zeros((2 * n, 2 * n), np.float32)
    for k, kd in enumerate(kinds): c, a = spray(n, seed + k * 7, kd); y, x = (k // 2) * n, (k % 2) * n; C[y:y + n, x:x + n] = c; A[y:y + n, x:x + n] = a
    C = down(C); A = down(A[..., None])[..., 0]; full = C.copy(); w = A.copy()                              # заливка під прозорим: пірамідальне розмиття кольору
    for s in (2, 5, 12, 30, 80): b = blur(C, s); bw = blur(A, s); t = np.clip(w, 0, 1); full = full + (1 - t)[..., None] * (b / np.maximum(bw, 1e-3)[..., None]) * np.clip(bw * 6, 0, 1)[..., None]; w = w + (1 - t) * np.clip(bw * 6, 0, 1)
    return np.dstack([np.clip(full / np.maximum(w, 1e-3)[..., None], 0, 1), np.clip((A - 0.06) * 1.15, 0, 1)])
def hedge():                                                                # щільне дрібне листя (живопліт, кущі, плющ), 1.6 м — суцільне
    n = 2048; im = Image.new('RGB', (n, n), (58, 66, 40)); d = ImageDraw.Draw(im); R = random.Random(141); N = 9000
    for k in range(N):
        z = k / N; x, y = R.random() * n, R.random() * n; l = n * R.uniform(0.018, 0.031); o = R.uniform(0, 2 * math.pi); lum = (0.34 + 0.60 * z) * R.uniform(0.80, 1.10); w = R.random(); c = (int(min(1, (0.84 + 0.16 * w) * lum) * 255), int(min(1, 0.98 * lum) * 255), int(min(1, (0.62 - 0.14 * w) * lum) * 255))
        for ox in ((0, -n) if x > n * 0.95 else (0, n) if x < n * 0.05 else (0,)):
            for oy in ((0, -n) if y > n * 0.95 else (0, n) if y < n * 0.05 else (0,)): d.polygon(leafpoly(x + ox, y + oy, o, l, l * 0.55), fill=c)
    return down(arr(im))
def flowers():                                                              # клумба, 2.4 м: світлі квіти в темній зелені (колір — відтінком)
    n = 2048; im = Image.new('RGB', (n, n), (44, 58, 30)); d = ImageDraw.Draw(im); R = random.Random(151)
    def put(x, y, f):
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                if -60 < x + ox < n + 60 and -60 < y + oy < n + 60: f(x + ox, y + oy)
    for k in range(5200): l = n * R.uniform(0.014, 0.026); o = R.uniform(0, 6.28); v = R.uniform(0.35, 0.8); put(R.random() * n, R.random() * n, lambda x, y: d.polygon(leafpoly(x, y, o, l, l * 0.4), fill=(int(120 * v), int(150 * v), int(70 * v))))
    for k in range(1700):
        r = n * R.uniform(0.007, 0.0135); v = R.uniform(0.78, 1.0) * (0.72 + 0.28 * k / 1700); a0 = R.uniform(0, 6.28)
        def fl(x, y):
            for p in range(6): a = a0 + p * math.pi / 3; px, py = x + math.cos(a) * r * 0.62, y + math.sin(a) * r * 0.62; d.ellipse([px - r * 0.52, py - r * 0.52, px + r * 0.52, py + r * 0.52], fill=(int(255 * v), int(250 * v), int(244 * v)))
            d.ellipse([x - r * 0.3, y - r * 0.3, x + r * 0.3, y + r * 0.3], fill=(int(250 * v), int(205 * v), int(90 * v)))
        put(R.random() * n, R.random() * n, fl)
    return down(arr(im))
def grass():                                                                # стрижений схил, 4 м
    n = 2048; im = Image.new('RGB', (n, n), (78, 96, 42)); d = ImageDraw.Draw(im); R = random.Random(161); big = fbm(4, 4, 4, 162, size=n)
    for k in range(60000):
        x, y = R.random() * n, R.random() * n; l = n * R.uniform(0.010, 0.022); o = -math.pi / 2 + R.uniform(-1.3, 1.3); v = (0.62 + 0.38 * k / 60000) * R.uniform(0.78, 1.12) * (0.78 + 0.44 * float(big[int(y), int(x)])); w = R.random() ** 3
        d.line([(x, y), (x + math.cos(o) * l, y + math.sin(o) * l)], fill=(int(min(255, (104 + 66 * w) * v)), int(min(255, (136 + 14 * w) * v)), int(min(255, (52 + 10 * w) * v))), width=3)
    a = down(arr(im)); return np.clip(a * 1.04, 0, 1)
def forest():                                                               # далекий ліс на пагорбах, 90 м: крони згори-збоку
    n = Q; h = np.zeros((n, n), np.float32) - 1; C = np.zeros((n, n, 3), np.float32); R = np.random.default_rng(171)
    for k in range(560):                                                     # крони-півсфери (висотне накладання)
        cx, cy = R.random(2); r = R.uniform(0.026, 0.050); dx = ((xx - cx + 0.5) % 1 - 0.5) / r; dy = ((yy - cy + 0.5) % 1 - 0.5) / (r * R.uniform(0.75, 1.05)); q = 1 - dx * dx - dy * dy; z = np.sqrt(np.clip(q, 0, 1)) * r * 9 + R.random() * 0.22; m = (q > 0) & (z > h); h[m] = z[m]
        t = R.random(); base = hexc('#5f7434') * (1 - t) + hexc('#7d8a3c') * t; base = hexc('#a98f3f') if R.random() < 0.07 else hexc('#46602f') if R.random() < 0.25 else base; l = 0.42 + 0.62 * np.clip(0.62 - 0.55 * dy, 0, 1.2) * np.sqrt(np.clip(q, 0, 1)) ** 0.6; C[m] = (base * l[..., None])[m] * R.uniform(0.86, 1.1)
    g = fbm(48, 48, 3, 175); C *= (0.72 + 0.56 * g)[..., None]; C[h < 0] = hexc('#2f3b1e'); return np.clip(C, 0, 1)
def vines():                                                                # виноградник, 60 м: 20 рядів уздовж v
    c = xx * 20; f = np.abs(c % 1 - 0.5) * 2; g = fbm(40, 60, 3, 181); w = 0.60 + 0.26 * (g - 0.5) * 2; a = sm(w + 0.10, w - 0.08, f); soil = rgb(0.86 + 0.24 * fbm(24, 24, 3, 184), hexc('#a08a66')) * 0.90; soil = mix(soil, rgb(0.8 + 0.4 * g, hexc('#868a58')), 0.55 * sm(0.40, 0.60, fbm(10, 10, 3, 187)))
    t = fbm(20, 6, 3, 188); leaf = mix(rgb(0.70 + 0.62 * g, hexc('#5f7340')), rgb(0.70 + 0.62 * g, hexc('#86824a')), sm(0.42, 0.68, t)); leaf *= (0.74 + 0.40 * (1 - f))[..., None]; o = soil * (1 - a[..., None]) + leaf * a[..., None]; return np.clip(o * 0.78 + 0.22 * o.mean(-1, keepdims=True), 0, 1)

# ══ світні шари: салон за склом, бокс, монітори, далеке місто ══
def glow(a, s, k): return a + k * np.stack([np.asarray(Image.fromarray(np.uint8(np.clip(a[..., q], 0, 1) * 255)).filter(ImageFilter.GaussianBlur(s)), np.float32) / 255 for q in range(3)], -1)
def person2d(d, x, y, h, c, R, glass=True):                                  # силует людини (x, y — ступні), h — зріст у пікселях
    w = h * 0.135; hd = h * 0.066; sk = R.choice(['#c9966f', '#e0b08a', '#8d5f43', '#d8a47c']); hair = R.choice(['#2b211b', '#4a3526', '#7a5a35', '#1c1a1a']); lean = R.uniform(-0.03, 0.03) * h; leg = R.choice(['#23262d', '#3a3f4a', '#7c705c', '#20242c'])
    d.polygon([(x - w * 0.62, y), (x - w * 0.12, y), (x + lean * 0.4, y - h * 0.47), (x + w * 0.12, y), (x + w * 0.62, y), (x + w * 0.72 + lean, y - h * 0.50), (x - w * 0.72 + lean, y - h * 0.50)], fill=leg)
    d.rounded_rectangle([x - w + lean, y - h * 0.835, x + w + lean, y - h * 0.455], radius=w * 0.55, fill=c); s = R.choice([-1, 1]); ax = x + lean + s * w * 0.95
    d.line([(ax, y - h * 0.79), (ax + s * w * 0.45, y - h * 0.63), (ax - s * w * 0.1, y - h * 0.60 - R.uniform(0, 0.07) * h)], fill=c, width=int(w * 0.52)); d.line([(x + lean - s * w * 0.9, y - h * 0.79), (x + lean - s * w * 1.05, y - h * 0.50)], fill=c, width=int(w * 0.5))
    d.rectangle([x + lean - hd * 0.35, y - h * 0.87, x + lean + hd * 0.35, y - h * 0.82], fill=sk); d.ellipse([x + lean - hd * 0.86, y - h, x + lean + hd * 0.86, y - h * 0.86], fill=sk); d.pieslice([x + lean - hd, y - h * 1.012, x + lean + hd, y - h * 0.875], 180, 360, fill=hair)
def lounge():                                                               # засклений другий поверх, 8 × 4 м: дерево, підсвічений бар, люди з келихами (SDF-фігури)
    W = H = 1024; Y, X = np.mgrid[0:H, 0:W].astype(np.float32); X = (X + 0.5) / W * 8; Y = 4 - (Y + 0.5) / H * 4; R = random.Random(207); C = np.zeros((H, W, 3), np.float32); n1 = np.asarray(Image.fromarray(np.uint8(fbm(6, 40, 3, 201) * 255)).rotate(90), np.float32) / 255
    def wr(dx): return (dx + 4) % 8 - 4
    # стіна: рейка + плями світла від точкових світильників під стелею
    top = 3.05; dn = np.clip(top - Y, 0, 9); L = 0.16 + 0.10 * np.exp(-dn * 0.8)
    for k in range(8): q = wr(X - (0.5 + k)); L = L + 0.95 * np.exp(-(q / (0.10 + 0.34 * np.sqrt(dn + 0.02))) ** 2) * np.exp(-dn * 0.85) * (dn > 0)
    slat = X * 16 % 1; wd = hexc('#a9713f') * (0.82 + 0.36 * n1)[..., None]; wd = wd * np.where(slat < 0.12, 0.25, 0.95 + 0.1 * np.sin(np.floor(X * 16) * 7.7))[..., None]; C[:] = wd * L[..., None] * _v(1, 0.90, 0.74)
    # підсвічений бар із полицями
    def rect(x0, x1, y0, y1): return (X > x0) & (X < x1) & (Y > y0) & (Y < y1)
    m = rect(2.5, 5.1, 1.12, 2.72); g = 0.62 + 0.38 * np.cos((Y - 1.4) * 2 * np.pi / 0.52); C[m] = (hexc('#ffc680') * (0.50 + 0.42 * g)[..., None])[m]
    for sh in range(3):
        y = 1.22 + sh * 0.52; C[rect(2.5, 5.1, y - 0.035, y)] = _v(0.10, 0.065, 0.04); x = 2.56
        while x < 5.02:
            w = R.uniform(0.035, 0.06); h = R.uniform(0.17, 0.31); c = hexc(R.choice(['#31492c', '#6e3216', '#a57f36', '#22303c', '#5a1f1b', '#b8ab90'])) * 0.75; C[rect(x, x + w, y, y + h * 0.72)] = c; C[rect(x + w * 0.32, x + w * 0.68, y, y + h)] = c; x += w + R.uniform(0.012, 0.05)
    C[rect(2.42, 5.18, 0, 1.06)] = _v(0.30, 0.25, 0.20); q = rect(2.42, 5.18, 0.96, 1.06); C[q] = _v(0.62, 0.52, 0.40); C[rect(2.5, 5.1, 0.90, 0.955)] = _v(1.0, 0.74, 0.42)
    # екран, картина, зелень
    q = rect(5.75, 7.45, 1.55, 2.5); C[q] = _v(0.03, 0.035, 0.04); q = rect(5.79, 7.41, 1.59, 2.46); t = np.clip((Y - 1.59) / 0.87, 0, 1); pic = mix(np.broadcast_to(_v(0.09, 0.17, 0.08), C.shape), np.broadcast_to(_v(0.26, 0.40, 0.55), C.shape), sm(0.45, 0.62, t)); road = np.abs(X - 6.6) < 0.10 + 0.95 * np.clip(0.52 - t, 0, 1); pic[road & (t < 0.5)] = _v(0.13, 0.13, 0.14); pic[(np.abs(X - 6.62) < 0.10) & (np.abs(t - 0.26) < 0.07)] = _v(0.62, 0.10, 0.05); C[q] = pic[q]
    for (x0, h) in ((0.55, 1.5), (5.42, 1.15)):
        for k in range(210): a = R.uniform(0, math.pi); l = h * R.uniform(0.25, 0.62); u = R.uniform(0.2, 1); px = x0 + math.cos(a) * l * u * 0.62; py = 0.55 + math.sin(a) * l * u + 0.1; r = R.uniform(0.03, 0.075); q = (wr(X - px) / r) ** 2 + ((Y - py) / (r * 0.55)) ** 2 < 1; C[q] = hexc('#4a6a34') * R.uniform(0.22, 0.72)
        C[rect(x0 - 0.2, x0 + 0.2, 0, 0.6)] = _v(0.42, 0.38, 0.33)
    # стеля в перспективі: темне дерево, два ряди точкових світильників, світлова лінія
    q = Y > top; t = np.clip((Y - top) / (4 - top), 0, 1); C[q] = (_v(0.30, 0.205, 0.125) * (1.0 - 0.45 * t)[..., None] * (0.88 + 0.24 * n1)[..., None])[q]; ln = np.abs(Y - 3.09) < 0.022; C[ln] = _v(1, 0.80, 0.52)
    for k in range(8):
        for (y, r) in ((3.27, 0.050), (3.66, 0.075)): e = (wr(X - (0.5 + k + (0.5 if y > 3.5 else 0))) / r) ** 2 + ((Y - y) / (r * 0.42)) ** 2; C += (np.exp(-e * 0.12) * 0.22)[..., None] * _v(1, 0.78, 0.5); C[e < 1] = _v(1.5, 1.3, 1.0)
    # люди: у глибині — у теплому світлі, біля скла — темніші силуети
    def put(sp, x0, y0, hh, k, dim):
        h, w = sp.shape[:2]; hN = int(hh / 4 * H); wN = int(hh * 0.5 / 8 * W); im = np.asarray(Image.fromarray(np.uint8(np.clip(sp, 0, 1) * 255)).resize((wN, hN), Image.LANCZOS), np.float32) / 255; iy = int(H - y0 / 4 * H) - hN; ix = int(x0 / 8 * W) - wN // 2; ys = np.arange(hN) + iy; xs = (np.arange(wN) + ix) % W; ok = (ys >= 0) & (ys < H); al = im[ok][..., 3:]; lt = (0.62 + 0.38 * np.linspace(1, 0, hN))[ok][:, None, None]
        C[np.ix_(ys[ok], xs)] = C[np.ix_(ys[ok], xs)] * (1 - al) + im[ok][..., :3] ** 1.15 * _v(1.0, 0.86, 0.68) * k * lt * al
    P = ['cup', 'cross', 'cup', 'side', 'phone', 'cup', 'side', 'cross', 'cup', 'side']; sh = ['#e9e6de', '#2b3442', '#b9c6d3', '#6e3a30', '#d8c8a4', '#22262b', '#8aa6bf', '#efece4', '#3d5a4a', '#c8b79a']; T = [0.55, -0.6, 0.4, -0.35, 0.2, -0.7, 0.75, -0.45, 0.6, -0.2]; sp = []
    for k in range(10): z = person_spec(16 + k % 16); z.update(pose=P[k], shirt=sh[k], shirt2=sh[(k + 3) % 10], pat=0, hat=0, glasses=False, turn=T[k], pant=['#23272e', '#30343c', '#5a5245'][k % 3], full=True); sp.append(person_cell(16 + k, z, (0.0, 2.0, 128, 512, 1)))
    for (k, x0) in ((0, 1.35), (1, 1.78), (3, 3.15), (7, 4.45), (4, 7.62)): put(sp[k], x0, 0.10, 2.12 * R.uniform(0.96, 1.03), 0.74, 0)
    for (k, x0) in ((2, 2.25), (5, 2.72), (6, 5.85), (8, 6.32), (9, 0.18)): put(sp[k], x0, 0.0, 2.2 * R.uniform(0.97, 1.05), 0.34, 1)
    for x0 in (2.48, 6.08): C[rect(x0 - 0.28, x0 + 0.28, 1.06, 1.11)] = _v(0.40, 0.34, 0.27); C[rect(x0 - 0.02, x0 + 0.02, 0, 1.06)] = _v(0.05, 0.045, 0.04)
    a = glow(np.clip(C, 0, 1), 26, 0.22); a = np.clip(a * (0.78 + 0.22 * sm(0.0, 0.9, Y))[..., None], 0, 1); return half(np.clip(a, 0, 1) ** (1 / 1.35))
def garage():                                                               # задня стіна боксу, 8 × 4 м
    W, H = 2048, 1024; im = Image.new('RGB', (W, H), '#dfe3e6'); d = ImageDraw.Draw(im); R = random.Random(211); px = lambda m: int(m * W / 8); py = lambda m: int(H - m * H / 4)
    for k in range(9): d.line([(px(k), 0), (px(k), H)], fill='#c3c8cc', width=4)
    d.rectangle([0, py(2.72), W, py(2.28)], fill='#2a2f35'); d.rectangle([0, py(0.10), W, H], fill='#4a4e52'); d.rectangle([0, py(3.62), W, py(3.50)], fill='#ffffff')
    d.rectangle([px(3.35), py(2.25), px(4.65), py(0.1)], fill='#14181c'); d.rectangle([px(3.45), py(2.18), px(4.55), py(0.1)], fill='#39424b')                                      # прохід углиб
    for bx, n in ((0.18, 5), (4.85, 2)):                                                                                                                                           # інструментальні шафи
        for k in range(n):
            x0 = px(bx + k * 0.61); x1 = x0 + px(0.585); c = R.choice(['#24282d', '#24282d', '#b3261c', '#2d3b4d']); d.rectangle([x0, py(1.02), x1, py(0.10)], fill=c)
            for r in range(6): y = py(0.95 - r * 0.137); d.rectangle([x0 + 8, y, x1 - 8, y + 25], outline='#0d0f12', width=2); d.rectangle([x0 + 24, y + 8, x1 - 24, y + 13], fill='#c9ced3')
        d.rectangle([px(bx) - 6, py(1.08), px(bx + n * 0.61), py(1.02)], fill='#c7ccd0')
    for k in range(7): x = px(0.3 + k * 0.42); h = R.uniform(0.12, 0.30); d.rectangle([x, py(1.08 + h), x + px(R.uniform(0.16, 0.3)), py(1.08)], fill=R.choice(['#e9ecee', '#c0392b', '#2f3b47', '#53b51c', '#f0b429', '#7f8c95']))
    for s in range(3):                                                                                                                                                             # стелаж із колесами
        y = py(0.42 + s * 0.70); d.rectangle([px(6.15), y + 74, px(7.9), y + 82], fill='#7d858c')
        for k in range(3): x = px(6.45 + k * 0.56); r = px(0.265); d.ellipse([x - r, y - r, x + r, y + r], fill='#17181a'); c = ['#e23b2e', '#f2c21b', '#eef1f3'][s]; d.ellipse([x - r * 0.80, y - r * 0.80, x + r * 0.80, y + r * 0.80], outline=c, width=7); d.ellipse([x - r * 0.62, y - r * 0.62, x + r * 0.62, y + r * 0.62], fill='#3f454b'); d.ellipse([x - r * 0.16, y - r * 0.16, x + r * 0.16, y + r * 0.16], fill='#aeb5bb')
    for k in range(6):                                                                                                                                                             # монітори під стелею
        x0 = px(0.35 + k * 0.50 + (3.35 if k > 2 else 0)); d.rectangle([x0, py(3.38), x0 + px(0.46), py(2.98)], fill='#0b0e12'); d.rectangle([x0 + 8, py(3.35), x0 + px(0.46) - 8, py(3.01)], fill=R.choice(['#123a5a', '#0f2f22', '#1d2433']))
        for q in range(4): y = py(3.31 - q * 0.075); pts = [(x0 + 14 + t * 12, y + R.randint(-6, 6)) for t in range(8)]; d.line(pts, fill=R.choice(['#6ff04a', '#ffd23d', '#57b7ff', '#ff6a5a', '#e8edf2']), width=4)
    a = arr(im.filter(ImageFilter.GaussianBlur(1.0))); y = np.linspace(0, 1, H)[:, None, None]; a = np.clip(glow(a * (1.03 - 0.30 * y), 30, 0.14) * 0.93, 0, 1); return arr(img(a).resize((S, S), Image.LANCZOS))
def monitors():                                                             # 4 × 4 екрани: телеметрія, таблиця, карта, кадр із траси
    n = 1024; im = Image.new('RGB', (n, n), '#07090c'); d = ImageDraw.Draw(im); R = random.Random(221); c = n // 4
    for k in range(16):
        x0, y0 = (k % 4) * c + 6, (k // 4) * c + 6; x1, y1 = x0 + c - 12, y0 + c - 12; t = (k * 7 + k // 4) % 4; d.rectangle([x0, y0, x1, y1], fill=['#0d1a26', '#101418', '#0c1d16', '#6c8a9c'][t])
        if t == 0:
            for r in range(5):
                y = y0 + 26 + r * 45; col = ['#57b7ff', '#6ff04a', '#ffd23d', '#ff6a5a', '#e8edf2'][r]; v = 0; P = []
                for q in range(40): v = 0.86 * v + R.uniform(-7, 7); P.append((x0 + 8 + q * 5.8, y + v + (16 if (q * 3 + r) % 17 < 3 else 0)))
                d.line(P, fill=col, width=3)
        elif t == 1:
            for r in range(12): y = y0 + 9 + r * 19; d.rectangle([x0 + 10, y, x0 + 22, y + 11], fill=R.choice(['#ffd000', '#1d5fd0', '#d2200f', '#53fc18', '#ff6a13', '#17b5a6', '#c9a6ff', '#ff6fa8'])); d.rectangle([x0 + 32, y + 1, x0 + 32 + R.randint(50, 90), y + 10], fill='#dfe5ea'); d.rectangle([x1 - 78, y + 1, x1 - 14, y + 10], fill=R.choice(['#9aa5af', '#9aa5af', '#6ff04a', '#d28cff']))
        elif t == 2:
            P = [(0.12, 0.3), (0.5, 0.26), (0.88, 0.3), (0.84, 0.46), (0.92, 0.66), (0.72, 0.72), (0.58, 0.54), (0.46, 0.74), (0.2, 0.78), (0.18, 0.6), (0.1, 0.5), (0.12, 0.3)]; d.line([(x0 + p[0] * c * 0.95, y0 + p[1] * c * 0.95) for p in P], fill='#e8edf2', width=7, joint='curve')
            for _ in range(9): p, q = R.choice(list(zip(P, P[1:]))); u = R.random(); X, Y = x0 + (p[0] + (q[0] - p[0]) * u) * c * 0.95, y0 + (p[1] + (q[1] - p[1]) * u) * c * 0.95; d.ellipse([X - 8, Y - 8, X + 8, Y + 8], fill=R.choice(['#ffd000', '#ff3b2f', '#53fc18', '#38b6ff', '#ff6fa8']))
        else:
            d.rectangle([x0, y0 + c * 0.42, x1, y1], fill='#5d6a45'); d.polygon([(x0 + c * 0.42, y0 + c * 0.44), (x0 + c * 0.55, y0 + c * 0.44), (x1, y1), (x0 + 10, y1)], fill='#4b4d50'); d.rectangle([x0 + c * 0.40, y0 + c * 0.62, x0 + c * 0.60, y0 + c * 0.74], fill='#d2200f'); d.rectangle([x0 + 10, y0 + 10, x0 + 86, y0 + 60], fill='#11151a')
    return down(arr(im))
def city():                                                                 # фасади далекого міста, 48 м: 16 × 16 вікон, частина світиться
    n = Q; o = np.zeros((n, n, 3), np.float32) + hexc('#5b5d62'); R = np.random.default_rng(231); c = xx * 16; r = yy * 16; i = np.floor(c).astype(int); j = np.floor(r).astype(int); f = c % 1; g = r % 1; w = (np.abs(f - 0.5) < 0.36) & (np.abs(g - 0.5) < 0.31); t = R.random((16, 16)); hu = R.random((16, 16)); u = R.random((16, 16))
    sky = mix(rgb(np.ones_like(xx), hexc('#4d5a68')), rgb(np.ones_like(xx), hexc('#6f7c88')), u[j, i]); warm = mix(rgb(np.ones_like(xx), hexc('#ffd79a')), rgb(np.ones_like(xx), hexc('#fff0d2')), hu[j, i]); lit = t[j, i] < 0.24; o = np.where(w[..., None], np.where(lit[..., None], warm * (0.80 + 0.20 * u[j, i])[..., None], sky), o); return np.clip(o, 0, 1)
def strokes(n, base, cnt, length, lean, dark, light, seed, w=3, up=True):    # густі штрихи-стебла: темні знизу стосу, світлі зверху
    im = Image.new('RGB', (n, n), base); d = ImageDraw.Draw(im); R = random.Random(seed); big = fbm(4, 4, 4, seed + 1, size=n)
    for k in range(cnt):
        x, y = R.random() * n, R.random() * n; l = n * R.uniform(*length); o = -math.pi / 2 + R.uniform(-lean, lean); t = R.random() ** 1.6; v = (0.60 + 0.40 * k / cnt) * R.uniform(0.80, 1.10) * (0.76 + 0.48 * float(big[int(y), int(x)])); c = tuple(int(min(255, (dark[q] + (light[q] - dark[q]) * t) * v)) for q in range(3)); x1, y1 = x + math.cos(o) * l, y + math.sin(o) * l
        for ox in ((0, -n) if x1 > n else (0, n) if x1 < 0 else (0,)):
            for oy in ((0, n) if y1 < 0 else (0,)): d.line([(x + ox, y + oy), (x1 + ox, y1 + oy)], fill=c, width=w)
    return arr(im)
def wheat():                                                                # стигла пшениця, 5 м: стебла й колосся
    a = strokes(2048, (120, 92, 44), 46000, (0.012, 0.026), 0.75, (168, 132, 66), (236, 205, 128), 251); return np.clip(down(a) * 1.02, 0, 1)
def lavender():                                                             # кущ лаванди, 2 м: колоски над сіро-зеленим листям
    a = strokes(2048, (58, 60, 50), 9000, (0.014, 0.030), 0.9, (84, 96, 66), (128, 140, 98), 261); b = strokes(2048, (0, 0, 0), 15000, (0.012, 0.024), 0.55, (112, 78, 184), (190, 150, 246), 262, 8); m = (b.max(-1) > 0.02)[..., None]; return np.clip(down(np.where(m, b, a)), 0, 1)

# ══ шари полегшеного світу (quality 0, телефони): готові ряди глядачів і цілі дерева-картинки ══
def people():                                                               # 4 ряди по 8 × 2 м (16 місць): 0 — сидять, 1 — мішано, 2 — із прапорами, 3 — стоять
    n = 2048; A = Image.open(os.path.join(OUT, 'crowd.webp')).convert('RGBA'); R = random.Random(611); cv = Image.new('RGBA', (n, n), (0, 0, 0, 0)); CW, CH = 256, 320
    def cell(k):
        c = A.crop((k % 8 * CW, k // 8 * CH, k % 8 * CW + CW, k // 8 * CH + CH)); c = c.transpose(Image.FLIP_LEFT_RIGHT) if R.random() < 0.5 else c; q = R.uniform(0.86, 1.06); r, g, b, a = c.split(); return Image.merge('RGBA', [ch.point(lambda v: min(255, int(v * q))) for ch in (r, g, b)] + [a])
    for row, (sit, stand, flag) in enumerate(((0.92, 0.02, 0.0), (0.60, 0.32, 0.02), (0.62, 0.14, 0.18), (0.0, 0.84, 0.06))):
        S = list(range(16)); R.shuffle(S); base = (row + 1) * 512
        for i in S:
            t = R.random(); k = R.randrange(16) if t < sit else 16 + R.randrange(8) if t < sit + stand else 24 + R.randrange(8) if t < sit + stand + flag else -1
            if k < 0: continue
            c = cell(k); x = int((i + 0.5) * 128 - 128 + R.uniform(-14, 14)); y = base - CH - (0 if k < 16 else 150) + int(R.uniform(-6, 6)); y0 = max(y, base - 510); c = c.crop((0, y0 - y, CW, min(CH, base - y)))
            for ox in (-n, 0, n):                                            # ряд замикається по ширині
                if -CW < x + ox < n:
                    a = max(0, x + ox); cv.alpha_composite(c.crop((a - x - ox, 0, min(CW, n - x - ox), c.size[1])), (a, y0))
    a = arr(cv); c = a[..., :3] * a[..., 3:]; return fillalpha(down(c), down(a[..., 3:])[..., 0])
def fillalpha(C, A):                                                        # колір під прозорим: пірамідальне розмиття (щоб краї не темніли)
    full = C.copy(); w = A.copy()
    for s in (2, 5, 12, 30, 80): b = blur(C, s); bw = blur(A, s); t = np.clip(w, 0, 1); full = full + (1 - t)[..., None] * (b / np.maximum(bw, 1e-3)[..., None]) * np.clip(bw * 6, 0, 1)[..., None]; w = w + (1 - t) * np.clip(bw * 6, 0, 1)
    return np.dstack([np.clip(full / np.maximum(w, 1e-3)[..., None], 0, 1), np.clip(A, 0, 1)])
SPR = {}
def sprite(kind, v, n=384):                                                 # гілочка для складання крони
    if (kind, v) not in SPR: c, a = spray(n, 700 + v * 13 + len(kind), kind); SPR[kind, v] = Image.fromarray(np.uint8(np.clip(np.dstack([c / np.maximum(a, 1e-3)[..., None], a]), 0, 1) * 255))
    return SPR[kind, v]
def impostor(kind, W, H, w, h, seed):
    """дерево збоку: полотно W×H пікселів = w×h метрів; колір — нейтральний зелений × затінення (породу дає відтінок вершини), стовбур підібрано під цей відтінок"""
    R = random.Random(seed); K = 4; pm = H * K / h / 4 * 1.0; cw, ch = int(w * pm), int(H); cv = Image.new('RGBA', (cw, ch), (0, 0, 0, 0)); d = ImageDraw.Draw(cv); X = lambda x: cw / 2 + x * pm; Y = lambda y: ch - y * pm
    def limb(x0, y0, x1, y1, r0, r1, c, l0, l1):
        N = 10
        for i in range(N):
            f = i / N; g = (i + 1.15) / N; l = l0 + (l1 - l0) * f; xa, ya, xb, yb = x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, x0 + (x1 - x0) * g, y0 + (y1 - y0) * g; ra, rb = r0 + (r1 - r0) * f, r0 + (r1 - r0) * g; L = math.hypot(xb - xa, yb - ya) or 1; nx, ny = (yb - ya) / L, -(xb - xa) / L
            for q, m in ((1, 0.72), (0.62, 1.0), (0.2, 0.86)): d.polygon([(X(xa - nx * ra), Y(ya - ny * ra)), (X(xb - nx * rb), Y(yb - ny * rb)), (X(xb + nx * rb * (2 * q - 1)), Y(yb + ny * rb * (2 * q - 1))), (X(xa + nx * ra * (2 * q - 1)), Y(ya + ny * ra * (2 * q - 1)))], fill=tuple(int(min(255, v * l * m)) for v in c) + (255,))
    def put(sp, x, y, s, rot, sq, lum):                                      # картка: розмір s метрів, стиснута sq по напряму rot
        n = max(8, int(s * pm)); m = sp.resize((max(4, int(n * sq)), n), Image.BILINEAR).rotate(math.degrees(rot), expand=True, resample=Image.BILINEAR); r, g, b, a = m.split(); m = Image.merge('RGBA', [q.point(lambda v: min(255, int(v * lum))) for q in (r, g, b)] + [a]); x0, y0 = int(X(x) - m.size[0] / 2), int(Y(y) - m.size[1] / 2); a0, b0 = max(0, x0), max(0, y0); m = m.crop((a0 - x0, b0 - y0, min(m.size[0], cw - x0), min(m.size[1], ch - y0)))
        if m.size[0] > 0 and m.size[1] > 0: cv.alpha_composite(m, (a0, b0))
    def crown(puffs, kinds, cx, cy, rr, n, sz, ky, low=-0.6):                  # жмутки карток на кулях; сортуємо від дальніх до ближніх
        L = []
        for (px, py, pz, r) in puffs:
            a0 = R.uniform(0, 6.28)
            for i in range(n):
                ny = 1 - 2 * (i + 0.5) / n; ny = max(ny, low + R.random() * 0.3); t = a0 + i * 2.39996 + R.uniform(-0.3, 0.3); q = math.sqrt(max(0, 1 - ny * ny)); dx, dz = math.cos(t) * q, math.sin(t) * q; x, y, z = px + dx * r * 0.74, py + ny * r * ky * 0.74, pz + dz * r * 0.74
                e = min(1, math.sqrt((x - cx) ** 2 + ((y - cy) * 1.1) ** 2 + (z * 1.0) ** 2) / rr); g = min(1, max(0, (y - cy) / rr * 0.5 + 0.5)); o = (0.26 + 0.74 * e ** 1.3) * (0.56 + 0.44 * g) * (0.80 + 0.20 * min(1, max(0, 0.5 + 0.5 * z / rr))); L.append((z, x, y, r * sz * R.uniform(0.85, 1.2), R.uniform(0, 6.28), max(0.45, abs(dz) * 0.6 + 0.4), o, kinds[R.randrange(len(kinds))]))
        L.sort(key=lambda q: q[0]); return L
    G = lambda L: [put(sprite(*k), x, y, s, r, q, min(1.12, o * 1.12)) for (z, x, y, s, r, q, o, k) in L]
    if kind == 'oak':
        c = (222, 160, 226); hh, rad = h * 0.93, w * 0.41; yc = hh * 0.61; ry = hh - yc; puffs = [(0, yc + 0.62 * ry, 0, rad * 0.46)]
        for i in range(17): a = i * 2.4 + R.uniform(0, 0.6); up = 0.52 - 1.02 * i / 16; q = rad * 0.72 * math.sqrt(1 - (up * 0.95) ** 2); puffs.append((math.cos(a) * q, yc + up * ry * 0.98, math.sin(a) * q, rad * R.uniform(0.30, 0.42)))
        L = crown(puffs, [('broad', 0), ('broad', 1), ('small', 0)], 0, yc - ry * 0.15, rad * 1.10, 9, 1.34, 0.86); m = len(L) // 3; G(L[:m]); limb(0, 0, rad * 0.05, hh * 0.44, h * 0.030, h * 0.019, c, 0.80, 0.50)
        for a, y in ((-0.62, 0.30), (0.55, 0.33), (-0.24, 0.38), (0.22, 0.40)): limb(0.02, hh * y, a * rad, yc + 0.1 * ry, h * 0.013, h * 0.005, c, 0.62, 0.40)
        G(L[m:])
    elif kind == 'pine':
        c = (255, 190, 232); hh, rad = h * 0.93, w * 0.43; ty = hh * 0.72; puffs = [(0, hh * 0.905, 0, rad * 0.46)]
        for i in range(15): a = i / 15 * 6.283 * 2 + R.uniform(-0.2, 0.2); q = rad * (0.74 if i % 2 else 0.44); puffs.append((math.cos(a) * q, hh * (0.825 if i % 2 else 0.885) + R.uniform(-0.25, 0.25), math.sin(a) * q, rad * R.uniform(0.30, 0.40)))
        L = crown(puffs, [('pine', 0), ('pine', 1)], 0, hh * 0.80, rad * 1.02, 8, 1.50, 0.55, -0.4); m = len(L) // 3; G(L[:m]); limb(-0.25, 0, 0.14, ty * 0.55, h * 0.032, h * 0.024, c, 0.95, 0.85); limb(0.14, ty * 0.53, 0.0, ty, h * 0.024, h * 0.016, c, 0.85, 0.55)
        for a, y in ((-0.66, 0.60), (0.62, 0.62), (-0.36, 0.66), (0.34, 0.68), (0.05, 0.70)): limb(0.03, hh * y, a * rad, hh * 0.82, h * 0.012, h * 0.005, c, 0.62, 0.45)
        G(L[m:])
    elif kind in ('cyp', 'poplar'):
        cy = kind == 'cyp'; c = (238, 196, 255) if cy else (226, 196, 250); hh = h * 0.975; rad = w * 0.40; limb(0, 0, 0, hh * 0.5, w * (0.055 if cy else 0.045), w * 0.02, c, 0.72, 0.4); L = []; N = 62 if cy else 74
        for i in range(N * 3):
            f = (i + 0.5) / (N * 3); y = hh * (0.05 + 0.91 * f if cy else 0.12 + 0.85 * f); q = rad * (math.sin(math.pi * min(0.985, 0.24 + f * 0.75)) ** 0.8 if cy else math.sin(math.pi * min(0.985, 0.18 + f * 0.81)) ** 0.62 * 1.05); a = i * 2.39996 + R.uniform(-0.3, 0.3); x, z = math.cos(a) * q * 0.72, math.sin(a) * q * 0.72; e = abs(x) / max(q, 0.01); o = (0.34 + 0.40 * (z / max(q, 0.01) * 0.5 + 0.5) + 0.26 * e) * (0.66 + 0.34 * f) * (0.80 + 0.28 * math.sin(a * 5 + f * 9) ** 2); L.append((z, x, y, (0.95 if cy else 1.5) * R.uniform(0.8, 1.15) * (1 - 0.52 * f), R.uniform(-0.22, 0.22) - x / rad * 0.22, R.uniform(0.75, 1), min(1.05, o * 1.12), ('tall', i % 2)))
        L.sort(key=lambda q: q[0]); G(L)
    elif kind == 'olive':
        c = (196, 172, 214); hh = h * 0.96; rad = w * 0.42; yc = hh * 0.62; ry = hh - yc; puffs = [(0, yc + 0.5 * ry, 0, rad * 0.5)]
        for i in range(12): a = i * 2.4 + R.uniform(0, 0.6); up = 0.40 - 0.95 * i / 11; q = rad * 0.66; puffs.append((math.cos(a) * q, yc + up * ry, math.sin(a) * q, rad * R.uniform(0.36, 0.48)))
        L = crown(puffs, [('small', 0), ('small', 1)], 0, yc, rad * 1.05, 8, 1.25, 0.85); m = len(L) // 3; G(L[:m])
        for a, b in ((-0.10, -0.42), (0.08, 0.40), (0.0, 0.05)): limb(a * rad * 0.6, 0, a * rad, hh * 0.24, h * 0.034, h * 0.024, c, 0.85, 0.7); limb(a * rad, hh * 0.22, b * rad, hh * 0.55, h * 0.022, h * 0.010, c, 0.7, 0.45)
        G(L[m:])
    else:                                                                    # кущ
        hh = h * 0.95; rad = w * 0.42; puffs = []
        for i in range(11): a = i * 2.4 + R.uniform(0, 0.6); q = rad * 0.62 * math.sqrt((i + 0.5) / 11); puffs.append((math.cos(a) * q, hh * (0.56 - 0.36 * (q / rad)), math.sin(a) * q, rad * R.uniform(0.34, 0.46)))
        G(crown(puffs, [('small', 0), ('broad', 1)], 0, hh * 0.30, rad * 1.05, 10, 1.25, 0.95, -1))
    return cv.resize((W, H), Image.LANCZOS)
def treelayer(L):                                                           # L: [(вид, x, y, W, H, метри w, h, сід)…] у пікселях полотна 1024
    cv = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
    for (k, x, y, W, H, w, h, sd) in L: q = impostor(k, W - 16, H - 8, w, h, sd); cv.alpha_composite(q, (x + 8, y + 8))
    a = arr(cv); al = np.clip((a[..., 3] - 0.04) * 1.1, 0, 1); return fillalpha(a[..., :3] * al[..., None], al)
def treeA(): return treelayer([('oak', 0, 0, 512, 1024, 8.8, 10.5, 21), ('pine', 512, 0, 512, 1024, 10.4, 12.5, 22)])
def treeB(): return treelayer([('cyp', 0, 0, 256, 1024, 2.7, 10, 23), ('poplar', 256, 0, 256, 1024, 5.0, 14.5, 24), ('olive', 512, 0, 512, 512, 6.4, 5.2, 25), ('bush', 512, 512, 512, 512, 3.6, 2.4, 26)])

LAYERS = [('concrete', concrete), ('metal', metal), ('paint', paint), ('corr', corr), ('panel', panel), ('louvre', louvre), ('wood', wood), ('fabric', fabric), ('seats', seats), ('tyre', tyre), ('tyretop', tyretop), ('bark', bark),
          ('leafA', lambda: leaflayer(['broad', 'broad', 'small', 'broad'], 301)), ('leafB', lambda: leaflayer(['pine', 'pine', 'tall', 'small'], 401)), ('hedge', hedge), ('grass', grass), ('flowers', flowers), ('paving', paving), ('forest', forest), ('vines', vines),
          ('lounge', lounge), ('garage', garage), ('monitors', monitors), ('city', city), ('wheat', wheat), ('lavender', lavender), ('people', people), ('treeA', treeA), ('treeB', treeB)]
def build_world(prev=None, only=None):
    K = len(LAYERS); st = np.ones((K * S, S, 4), np.float32); old = os.path.join(OUT, 'world.webp')
    if only and os.path.exists(old): o = arr(Image.open(old).convert('RGBA')); st[:min(len(o), len(st))] = o[:len(st)]
    for k, (n, f) in enumerate(LAYERS):
        if only and n not in only: continue
        a = f(); a = down(a); st[k * S:(k + 1) * S, :, :a.shape[2]] = a; print(k, n, 'середнє', np.round(a[..., :3].mean((0, 1)), 3)); sys.stdout.flush()
        if prev: img(a).save(os.path.join(prev, 'lay_%02d_%s.png' % (k, n)))
    im = img(st); im.save(old, quality=80, method=6, alpha_quality=90, exact=True); print('world.webp', im.size, os.path.getsize(old))

# ══ глядачі: 32 фігури як поля відстаней (SDF), промені в numpy; світло м'яке, без напрямних тіней ══
# клітинка — 1.0 × 1.3 м (256 × 320 px). Ряди 0–1 (клітинки 0–15) — сидять, низ картки = підлога під ногами;
# ряд 2 (16–23) — стоять і вболівають, ряд 3 (24–31) — з прапорами й табличками: низ картки = 0.70 м над ступнями (див. fan() у world.js).
CW, CH, SS = 256, 320, 2
def _v(*a): return np.array(a, np.float32)
def _cap(p, a, b, r, r2=None):
    pa = p - a; ba = b - a; h = np.clip(pa @ ba / (ba @ ba), 0, 1); d = np.linalg.norm(pa - h[:, None] * ba, axis=1); return d - (r if r2 is None else r + (r2 - r) * h)
def _ell(p, c, r): q = (p - c) / r; k0 = np.linalg.norm(q, axis=1); k1 = np.linalg.norm(q / r, axis=1); return k0 * (k0 - 1) / np.maximum(k1, 1e-5)
def _rbox(p, c, h, r, R=None):
    q = p - c; q = q @ R if R is not None else q; q = np.abs(q) - (h - r); return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r
def _smin(a, b, k): h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def _rot(ax, a):
    c, s = math.cos(a), math.sin(a); return np.array({'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[ax], np.float32)
SKIN = ['#f0c3a0', '#e3ad86', '#d69c74', '#b97c55', '#8a5a3e', '#6b4530', '#eab894', '#c98d66']; HAIR = ['#2a1f19', '#3f2c20', '#6a4a2e', '#a5793f', '#1b1919', '#8a8580', '#7a3f22', '#c9a45e']
SHIRT = ['#f2f1ec', '#22262b', '#3f9022', '#c8361f', '#1f3f77', '#e9b41f', '#8fb6d8', '#dcd3c0', '#e9752a', '#5a6068', '#f2f1ec', '#7b2f52', '#2f7d78', '#b9bec2', '#d9e6c8', '#f0a7b4']; PANT = ['#3a5276', '#2a2e36', '#a4967a', '#6f7a86', '#4d6386', '#5c5a4a', '#d8d3c6', '#23354f']
def person_spec(k):
    R = random.Random(5000 + k * 17); stand = k >= 16; s = dict(k=k, stand=stand, skin=R.choice(SKIN), hair=R.choice(HAIR), shirt=SHIRT[(k * 7 + 3) % len(SHIRT)], shirt2=R.choice(SHIRT), pant=R.choice(PANT), fem=R.random() < 0.42, wide=R.uniform(0.92, 1.16), turn=R.uniform(-0.32, 0.32), lean=R.uniform(-0.05, 0.05), pat=R.choice([0, 0, 1, 2, 3, 0, 4]), long=False, hat=R.choice([0, 1, 1, 0, 2, 0, 1, 3]), hatc=R.choice(['#f2f1ec', '#22262b', '#3f9022', '#c8361f', '#1f3f77', '#e9b41f']), glasses=R.random() < 0.4, beard=False)
    s['long'] = s['fem'] and R.random() < 0.85; s['beard'] = (not s['fem']) and R.random() < 0.35
    s['pose'] = (['lap', 'phone', 'clap', 'lap', 'cup', 'cross', 'point', 'lap', 'chin', 'phone', 'lap', 'clap', 'binoc', 'up1', 'cup', 'lap'][k] if k < 16 else ['up2', 'up1', 'phone', 'clap', 'fist', 'up2', 'binoc', 'cross'][k - 16] if k < 24 else ['board', 'flagR', 'scarf', 'flagC', 'flagL', 'foam', 'flagL', 'flagR'][k - 24])
    if s['pose'] in ('binoc',): s['glasses'] = False
    return s
def person_sdf(s):
    """→ список (матеріал, функція відстані); осі: x — праворуч, y — угору, z — до глядача; для тих, хто стоїть, усе піднято"""
    st = s['stand']; w = s['wide']; o = 0.36 if st else 0.0; ln = s['lean']; hy = 0.50 + o; T = lambda x, y, z: _v(x * w + ln * (y - 0.5), y + o, z); L = []; fem = s['fem']; Hc = _v(ln * 0.75, 1.165 + o, 0.0); RY = _rot('y', s['turn']); hp = lambda p: (p - Hc) @ RY
    def torso(p):
        q = p.copy(); f = 0.0042 * np.sin(p[:, 1] * 46 + p[:, 0] * 22 + 2.0 * np.sin(p[:, 0] * 17 + s['k'])) * np.sin(p[:, 0] * 30 + p[:, 1] * 9) ; d = _rbox(q, T(0, 0.74, -0.045), _v(0.150 * w, 0.225, 0.098), 0.085); d = _smin(d, _cap(q, T(-0.150, 0.945, -0.05), T(0.150, 0.945, -0.05), 0.058), 0.07)
        if fem: d = _smin(d, np.minimum(_ell(q, T(-0.062, 0.865, 0.045), _v(0.062, 0.06, 0.055)), _ell(q, T(0.062, 0.865, 0.045), _v(0.062, 0.06, 0.055))), 0.05)
        else: d = _smin(d, _ell(q, T(0, 0.66, 0.03), _v(0.125 * w, 0.12, 0.085 * w)), 0.07)
        lo = T(0, 0.475 if st else 0.50, 0)[1]; d = _smin(d, _rbox(q, T(0, 0.60, -0.045), _v(0.148 * w, 0.17, 0.098), 0.07), 0.05); return np.maximum(d + f, lo - p[:, 1] + 0.010 * np.sin(p[:, 0] * 21 + s['k']))
    L.append((1, torso)); L.append((2, lambda p: _rbox(p, T(0, 0.50, -0.05), _v(0.142 * w, 0.085, 0.092), 0.07))); L.append((0, lambda p: _cap(p, T(0, 0.96, -0.035), T(0, 1.07, -0.02), 0.047)))
    def head(p): q = hp(p); d = _ell(q, _v(0, 0.012, -0.008), _v(0.076, 0.098, 0.092)); d = _smin(d, _ell(q, _v(0, -0.052, 0.018), _v(0.055, 0.058, 0.066)), 0.035); d = _smin(d, _cap(q, _v(0, 0.012, 0.082), _v(0, -0.020, 0.100), 0.0095, 0.0135), 0.014); d = np.maximum(d, -_ell(q, _v(-0.031, 0.013, 0.098), _v(0.019, 0.011, 0.016))); d = np.maximum(d, -_ell(q, _v(0.031, 0.013, 0.098), _v(0.019, 0.011, 0.016))); return np.minimum(d, np.minimum(_ell(q, _v(-0.078, -0.005, -0.005), _v(0.012, 0.028, 0.018)), _ell(q, _v(0.078, -0.005, -0.005), _v(0.012, 0.028, 0.018))))
    L.append((0, head))
    def hair(p):
        q = hp(p); d = _ell(q, _v(0, 0.026, -0.018), _v(0.087, 0.104, 0.101)); d = np.maximum(d, -(q[:, 1] - 0.045 + 0.9 * (0.055 - q[:, 2]) * (q[:, 2] < 0.055) - 0.35 * np.abs(q[:, 0])) * 0.8 - 0.0); d += 0.003 * np.sin(q[:, 0] * 160 + q[:, 1] * 40)
        if s['long']: d = _smin(d, np.minimum(_cap(q, _v(-0.078, 0.02, -0.03), _v(-0.092, -0.17, -0.02), 0.030, 0.024), _cap(q, _v(0.078, 0.02, -0.03), _v(0.092, -0.17, -0.02), 0.030, 0.024)), 0.03); d = np.minimum(d, _rbox(q, _v(0, -0.07, -0.082), _v(0.085, 0.13, 0.032), 0.03))
        return d
    L.append((3, hair))
    if s['beard']: L.append((3, lambda p: np.maximum(_ell(hp(p), _v(0, -0.055, 0.020), _v(0.060, 0.055, 0.0705)), hp(p)[:, 1] + 0.036 - 0.25 * np.abs(hp(p)[:, 0]) * 0)))
    if s['glasses']: L.append((5, lambda p: np.minimum(np.minimum(_rbox(hp(p), _v(-0.033, 0.014, 0.093), _v(0.026, 0.0165, 0.008), 0.007), _rbox(hp(p), _v(0.033, 0.014, 0.093), _v(0.026, 0.0165, 0.008), 0.007)), _rbox(hp(p), _v(0, 0.022, 0.045), _v(0.083, 0.004, 0.052), 0.003))))
    if s['hat'] == 1: L.append((4, lambda p: np.minimum(np.maximum(_ell(hp(p), _v(0, 0.036, -0.012), _v(0.093, 0.094, 0.106)), -(hp(p)[:, 1] - 0.040)), _rbox(hp(p), _v(0, 0.045, 0.120), _v(0.066, 0.006, 0.055), 0.006, _rot('x', 0.16)))))
    if s['hat'] == 2: L.append((4, lambda p: np.minimum(np.maximum(_ell(hp(p), _v(0, 0.040, -0.012), _v(0.094, 0.100, 0.104)), -(hp(p)[:, 1] - 0.045)), _ell(hp(p), _v(0, 0.050, -0.005), _v(0.185, 0.013, 0.190)))))
    if s['hat'] == 3: L.append((4, lambda p: np.maximum(_ell(hp(p), _v(0, 0.030, -0.016), _v(0.095, 0.108, 0.109)), -(hp(p)[:, 1] - 0.034 - 0.25 * (hp(p)[:, 2] < 0) * hp(p)[:, 2]))))
    # руки: плече → лікоть → кисть
    P = {'lap': ((0.235, 0.70, 0.00), (0.075, 0.575, 0.22)), 'clap': ((0.245, 0.74, 0.10), (0.030, 0.90, 0.27)), 'cross': ((0.235, 0.72, 0.06), (-0.10, 0.80, 0.135)), 'up': ((0.265, 1.12, 0.02), (0.205, 1.38, 0.05)), 'phone': ((0.215, 0.83, 0.17), (0.085, 1.075, 0.26)), 'cup': ((0.235, 0.72, 0.08), (0.12, 0.93, 0.24)), 'point': ((0.30, 0.98, 0.10), (0.42, 1.12, 0.18)), 'chin': ((0.17, 0.70, 0.18), (0.045, 1.055, 0.125)), 'bin': ((0.225, 0.93, 0.15), (0.062, 1.165, 0.155)), 'side': ((0.235, 0.70, -0.03), (0.225, 0.47, 0.05)), 'fist': ((0.285, 1.04, 0.07), (0.215, 1.30, 0.10)), 'hold': ((0.255, 0.80, 0.12), (0.17, 1.03, 0.20)), 'high': ((0.265, 1.13, 0.05), (0.115, 1.36, 0.10))}
    rest = 'side' if st else 'lap'; ps = s['pose']; right, left = {'side': ('side', 'side'), 'lap': (rest, rest), 'phone': ('phone', rest), 'clap': ('clap', 'clap'), 'cup': ('cup', rest), 'cross': ('cross', 'cross'), 'point': ('point', rest), 'chin': ('chin', rest), 'binoc': ('bin', 'bin'), 'up1': ('up', rest), 'up2': ('up', 'up'), 'fist': ('fist', 'fist'), 'flagL': ('high', 'hold'), 'flagR': ('high', 'hold'), 'flagC': ('up', 'up'), 'scarf': ('high', 'high'), 'board': ('high', 'high'), 'foam': ('up', rest)}[ps]
    for sg, nm in ((1, right), (-1, left)):
        e, h = P[nm]; sh = T(sg * 0.178, 0.945, -0.05); el = T(sg * e[0], e[1], e[2]); ha = T(sg * h[0], h[1], h[2] + (0.03 if sg < 0 and nm == 'cross' else 0)); mid = sh * 0.38 + el * 0.62
        L.append((1, lambda p, a=sh, b=mid: _cap(p, a, b, 0.056, 0.055) + 0.003 * np.sin(p[:, 1] * 60 + p[:, 0] * 25))); L.append((0, lambda p, a=mid, b=el, c=ha: _smin(_cap(p, a, b, 0.040, 0.037), _cap(p, b, c, 0.037, 0.027), 0.02))); L.append((0, lambda p, c=ha, d=(ha - el) / np.linalg.norm(ha - el): _cap(p, c, c + d * 0.055, 0.032, 0.026)))
        if nm == 'phone': L.append((5, lambda p, c=ha + _v(-0.01, 0.045, 0.02): _rbox(p, c, _v(0.078, 0.039, 0.006), 0.006)))
        if nm == 'cup': L.append((8, lambda p, c=ha + _v(0, 0.045, 0.02): _cap(p, c - _v(0, 0.05, 0), c + _v(0, 0.05, 0), 0.034, 0.040)))
        if nm == 'bin' and sg > 0: L.append((5, lambda p, c=Hc + _v(0, 0.012, 0.125): np.minimum(_cap(p, c + _v(-0.032, 0, -0.03), c + _v(-0.036, 0, 0.06), 0.024, 0.029), _cap(p, c + _v(0.032, 0, -0.03), c + _v(0.036, 0, 0.06), 0.024, 0.029))))
    # ноги
    if st:
        lo, rl = (-0.27, 0.050) if s.get('full') else (0.06, 0.064)
        for sg in (1, -1):
            L.append((2, lambda p, a=T(sg * 0.074, 0.50, -0.05), b=T(sg * 0.092, lo, -0.04): _cap(p, a, b, 0.088, rl) + 0.0016 * np.sin(p[:, 1] * 31 + p[:, 0] * 40)))
            if s.get('full'): L.append((6, lambda p, a=T(sg * 0.094, -0.315, -0.05), b=T(sg * 0.115, -0.320, 0.10): _cap(p, a, b, 0.046, 0.040)))
    else:
        for sg in (1, -1): kx = sg * (0.105 if fem else 0.145); L.append((2, lambda p, a=T(sg * 0.085, 0.515, -0.04), b=T(kx, 0.505, 0.34): _cap(p, a, b, 0.088, 0.070))); L.append((2 if s['k'] % 3 else 0, lambda p, a=T(kx, 0.49, 0.35), b=T(kx * 1.05, 0.11, 0.31): _cap(p, a, b, 0.060, 0.045))); L.append((6, lambda p, a=T(kx * 1.05, 0.045, 0.28), b=T(kx * 1.12, 0.035, 0.44): _cap(p, a, b, 0.045, 0.040)))
    # реквізит
    if ps in ('flagL', 'flagR', 'flagC'):
        d = {'flagL': -1, 'flagR': 1, 'flagC': 1}[ps]; hb = T(0.115, 1.36, 0.10) if ps != 'flagC' else T(0.205, 1.38, 0.05); a = hb - _v(d * 0.05, 0.22, 0); b = hb + _v(d * 0.03, 0.18, 0.0); L.append((8, lambda p, a=a, b=b: _cap(p, a, b, 0.0085)))
        c = b + _v(-0.21 * 1, -0.075, 0.0); L.append((7, lambda p, c=c: _rbox(p + np.stack([np.zeros(len(p)), 0.020 * np.sin(p[:, 0] * 16), 0.030 * np.sin(p[:, 0] * 19 + p[:, 1] * 6)], 1).astype(np.float32), c, _v(0.205, 0.128, 0.006), 0.004) * 0.75)); s['fc'] = c
    if ps == 'scarf': c = T(0, 1.42, 0.10); L.append((7, lambda p, c=c: _rbox(p + np.stack([np.zeros(len(p)), 0.10 * (p[:, 0] ** 2) * 6 - 0.02, 0.012 * np.sin(p[:, 0] * 30)], 1).astype(np.float32), c, _v(0.265, 0.062, 0.010), 0.008) * 0.8)); s['fc'] = c
    if ps == 'board': c = T(0, 1.40, 0.13); L.append((7, lambda p, c=c: _rbox(p, c, _v(0.255, 0.135, 0.008), 0.005))); s['fc'] = c
    if ps == 'foam': c = T(0.205, 1.42, 0.06); L.append((7, lambda p, c=c: np.minimum(_smin(_rbox(p, c, _v(0.085, 0.085, 0.035), 0.03), _cap(p, c + _v(-0.03, 0.05, 0), c + _v(-0.035, 0.165, 0), 0.030, 0.027), 0.02), _cap(p, c + _v(0.05, 0.0, 0), c + _v(0.12, 0.055, 0), 0.026, 0.024)))); s['fc'] = c
    return L
def person_cell(k, spec=None, win=None):                                    # win = (низ, висота вікна, ширина, висота в пікселях, згладжування)
    s = spec or person_spec(k); L = person_sdf(s); cw, ch, ss = (CW, CH, SS) if win is None else win[2:]; W, H = cw * ss, ch * ss; y0 = 0.70 if s['stand'] else 0.0                  # хто стоїть, той видний від стегон: угорі місце для рук і прапорів
    y0, hw = (y0, 1.3) if win is None else win[:2]; X, Y = np.meshgrid((np.arange(W) + 0.5) / W - 0.5, y0 + hw * (1 - (np.arange(H) + 0.5) / H)); n = X.size; ro = np.stack([X.ravel(), Y.ravel() + 0.05, np.full(n, 0.62)], 1).astype(np.float32); rd = _v(0, -0.085, -1); rd /= np.linalg.norm(rd)
    def f(p):
        d = np.full(len(p), 9, np.float32); m = np.zeros(len(p), int)
        for i, (mt, g) in enumerate(L): q = g(p); a = q < d; d = np.where(a, q, d); m[a] = mt
        return d, m
    t = np.zeros(n, np.float32); act = np.arange(n); hit = np.zeros(n, bool)
    for it in range(90):
        d, _ = f(ro[act] + rd * t[act][:, None]); h = d < 0.0012; hit[act[h]] = True; t[act] += np.maximum(d, 0.0008) * 0.88; act = act[~h & (t[act] < 1.15)]
        if not len(act): break
    P = (ro + rd * t[:, None])[hit]; _, M = f(P); e = 0.0016; N = np.stack([f(P + np.eye(3, dtype=np.float32)[i] * e)[0] - f(P - np.eye(3, dtype=np.float32)[i] * e)[0] for i in range(3)], 1); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    ao = np.ones(len(P), np.float32)
    for h, w in ((0.012, 5.0), (0.035, 3.4), (0.08, 2.0), (0.16, 1.0)): ao -= w * np.maximum(h - f(P + N * h)[0], 0)
    ao = np.clip(ao, 0.22, 1); up = N[:, 1] * 0.5 + 0.5; key = np.clip(N @ (_v(-0.35, 0.62, 0.70) / np.linalg.norm(_v(-0.35, 0.62, 0.70))) * 0.5 + 0.5, 0, 1); sh = (0.40 + 0.30 * up + 0.42 * key ** 1.4) * (0.38 + 0.62 * ao)
    C = np.zeros((len(P), 3), np.float32); o = 0.36 if s['stand'] else 0.0; x, y, z = P[:, 0], P[:, 1] - o, P[:, 2]; Hc = _v(s['lean'] * 0.75, 1.165 + o, 0); q = (P - Hc) @ _rot('y', s['turn'])
    def put(mt, col): a = M == mt; C[a] = (col if np.ndim(col) == 2 else np.broadcast_to(col, (len(P), 3)))[a]
    sk = hexc(s['skin']); blush = np.exp(-(((np.abs(q[:, 0]) - 0.043) / 0.022) ** 2 + ((q[:, 1] + 0.028) / 0.02) ** 2))[:, None] * (q[:, 2] > 0.03)[:, None]; face = sk * (1 - 0.10 * blush * _v(0, 1, 0.9)); isf = (q[:, 2] > 0.045) & (np.abs(q[:, 1]) < 0.12); cheer = s['pose'] in ('up2', 'fist', 'flagC', 'up1', 'flagL', 'flagR', 'scarf', 'foam', 'clap'); my = -0.0615 + 11.0 * q[:, 0] ** 2; lip = isf & (np.abs(q[:, 0]) < 0.0245) & (np.abs(q[:, 1] - my) < 0.0050); gap = isf & (np.abs(q[:, 0]) < 0.0215) & (q[:, 1] < my + 0.004) & (q[:, 1] > my * 1.0 - 0.0125 * (1 - (q[:, 0] / 0.0225) ** 2)) if cheer else np.zeros(len(P), bool); ex = np.abs(q[:, 0]) - 0.031; eye = isf & (((ex / 0.0150) ** 2 + ((q[:, 1] - 0.012) / 0.0078) ** 2) < 1); iris = isf & (np.hypot(ex, q[:, 1] - 0.0125) < 0.0062); brow = isf & (np.abs(ex - 0.001) < 0.018) & (np.abs(q[:, 1] - 0.0345 + 5.0 * ex ** 2) < 0.0036)
    face = np.broadcast_to(face, (len(P), 3)).copy(); face[lip] = sk * _v(0.80, 0.52, 0.50); face[gap] = np.where((q[:, 1] > my - 0.0045)[:, None], _v(0.93, 0.92, 0.89), _v(0.30, 0.08, 0.08))[gap]; face[eye] = _v(0.86, 0.85, 0.83); face[iris] = _v(0.12, 0.09, 0.07); face[brow] = hexc(s['hair']) * 0.85; put(0, face)
    c1, c2 = hexc(s['shirt']), hexc(s['shirt2']); sh1 = np.broadcast_to(c1, (len(P), 3)).copy(); pt = s['pat']
    if pt == 1: sh1[(np.floor(y * 19) % 2) == 0] = c2
    if pt == 2: sh1[np.abs(x) > 0.105] = c2
    if pt == 3: sh1[(np.abs(x + 0.055) < 0.035) & (np.abs(y - 0.875) < 0.016) & (z > 0)] = c2
    if pt == 4: sh1[(np.abs(x) < 0.075) & (np.abs(y - 0.83) < 0.045) & (z > 0)] = c2
    put(1, sh1); put(2, hexc(s['pant'])); put(3, hexc(s['hair']) * (0.85 + 0.3 * (np.sin(q[:, 0] * 210 + q[:, 1] * 30) * 0.5 + 0.5))[:, None]); hc = hexc(s['hatc'] if s['hat'] != 2 else '#dcc79a'); hh = np.broadcast_to(hc, (len(P), 3)).copy()
    if s['hat'] == 2: hh[(q[:, 1] > 0.056) & (q[:, 1] < 0.080) & (np.hypot(q[:, 0], q[:, 2]) < 0.112)] = _v(0.18, 0.14, 0.11)
    if s['hat'] == 1: hh[(np.abs(q[:, 0]) < 0.024) & (np.abs(q[:, 1] - 0.082) < 0.017) & (q[:, 2] > 0.03)] = hexc('#f2f1ec' if s['hatc'] != '#f2f1ec' else '#3f9022')
    put(4, hh); put(5, _v(0.055, 0.058, 0.065)); put(6, hexc(['#eceae4', '#2a2c30', '#b9b4a8'][k % 3])); put(8, _v(0.86, 0.84, 0.80))
    if 'fc' in s:
        c = s['fc']; u = P[:, 0] - c[0]; v = P[:, 1] - c[1]; F = np.zeros((len(P), 3), np.float32); ps = s['pose']; G, Wt, Dk = hexc('#3f9022'), hexc('#f2f1ec'), hexc('#1b1e22')
        if ps == 'flagL': F[:] = np.where((((np.floor((u + 1) / 0.052) + np.floor((v + 1) / 0.052)) % 2) == 0)[:, None], Wt, Dk)
        elif ps in ('flagR', 'foam'): F[:] = G; 
        elif ps == 'flagC': F[:] = np.where((v > 0.042)[:, None], hexc('#c8361f'), np.where((v > -0.042)[:, None], Wt, hexc('#1f3f77')))
        elif ps == 'scarf': F[:] = np.where((np.floor((u + 1) / 0.075) % 2 == 0)[:, None], G, Wt)
        else: F[:] = Wt
        if ps in ('flagR', 'board'):                                         # блочна «K», як у знаку сайту
            sz = 0.034 if ps == 'flagR' else 0.036; gu = np.floor(u / sz + 3); gv = np.floor(3 - v / sz); on = ((gu >= 0) & (gu < 2) & (gv >= 0) & (gv < 6)) | ((gu == 2) & (gv >= 2) & (gv < 4)) | ((gu == 3) & ((gv == 1) | (gv == 4))) | ((gu >= 4) & (gu < 6) & ((gv == 0) | (gv == 5))) | ((gu == 4) & ((gv == 1) | (gv == 4))); F[on & (N[:, 2] > 0.2)] = Dk if ps == 'flagR' else G
        put(7, F)
    out = np.zeros((n, 4), np.float32); out[hit, :3] = np.clip(C * sh[:, None] * 1.06, 0, 1); out[hit, 3] = 1; o4 = out.reshape(H, W, 4); o4[..., :3] *= o4[..., 3:]; o4 = o4.reshape(ch, ss, cw, ss, 4).mean((1, 3)); o4[:2] = 0; o4[-1:] = 0; o4[:, :2] = 0; o4[:, -2:] = 0
    C2, A = o4[..., :3], o4[..., 3]; full, w = C2.copy(), A.copy()
    for r in (1.2, 3, 8, 24): im = [blur(q, r) for q in (C2[..., 0], C2[..., 1], C2[..., 2], A)]; bw = np.clip(im[3] * 8, 0, 1); t = np.clip(1 - w, 0, 1); full += (t * bw)[..., None] * np.stack(im[:3], -1) / np.maximum(im[3], 1e-3)[..., None]; w = w + t * bw
    return np.dstack([np.clip(full / np.maximum(w, 1e-3)[..., None], 0, 1), A])
def build_crowd(prev=None):
    from multiprocessing import Pool
    with Pool(12) as P: C = P.map(person_cell, range(32), 1)
    A = np.zeros((CH * 4, CW * 8, 4), np.float32)
    for k, c in enumerate(C): A[(k // 8) * CH:(k // 8 + 1) * CH, (k % 8) * CW:(k % 8 + 1) * CW] = c
    im = img(A); q = os.path.join(OUT, 'crowd.webp'); im.save(q, quality=84, method=6, alpha_quality=92, exact=True); print('crowd.webp', im.size, os.path.getsize(q))
    if prev: bg = Image.new('RGBA', im.size, (96, 104, 112, 255)); bg.alpha_composite(im); bg.convert('RGB').save(os.path.join(prev, 'crowd_prev.png'))

if __name__ == '__main__':
    A = sys.argv[1:]; prev = A[A.index('--prev') + 1] if '--prev' in A else None; what = A[0] if A and not A[0].startswith('-') else 'all'; only = A[A.index('--only') + 1].split(',') if '--only' in A else None
    if what in ('world', 'all'): build_world(prev, only)
    if what in ('crowd', 'all'): build_crowd(prev)
