"""Текстури землі гонки (усе своє): смуга шарів 1024×1024 → public/gp/tex/ground_c.webp (колір, sRGB) і ground_n.webp (нормалі шарів 0–2 сірим: ліва половина — x, права — y; так webp не псує їх стисненням кольору).
Шари: 0 асфальт (2×2 м), 1 підстрижена трава (3×3 м, із blender/gp_grass.py), 2 гравій (2×2 м), 3 плямистість/потертість (безшовний шум, для макроваріацій).
Запуск: python tools/gp_ground_tex.py <grass.npz> [папка зі сканом асфальту: diff.jpg, nor.jpg, disp.jpg]"""
import sys, os
import numpy as np
from PIL import Image, ImageFilter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'public', 'gp', 'tex'); S = 1024
srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-6), 1 / 2.4) - .055)

def fbm(n, seed, lo=2, hi=128, beta=1.0):      # безшовний шум через спектр
    r = np.random.default_rng(seed); f = np.fft.fft2(r.standard_normal((n, n))); k = np.hypot(*np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n)); w = np.where((k >= lo) & (k <= hi), 1 / np.maximum(k, 1) ** (beta + .5), 0)
    v = np.fft.ifft2(f * w).real; return (v - v.mean()) / v.std()
def blur(a, s): k = np.fft.fftfreq(a.shape[0]); g = np.exp(-2 * (np.pi * s) ** 2 * (k[:, None] ** 2 + k[None] ** 2)); return np.fft.ifft2(np.fft.fft2(a) * g).real
def normal(h, k):                               # висота (у пікселях) → нормаль
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .5 * k; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .5 * k; z = 1 / np.sqrt(1 + dx * dx + dy * dy); return np.stack([-dx * z, -dy * z], -1)

def stones(n, cells, seed, jit=.92):            # камінці: найближча і друга відстань (у клітинках) + номер камінця
    r = np.random.default_rng(seed); P = r.random((cells, cells, 2)) * jit; Z = r.random((cells, cells)); ax = (np.arange(n) + .5) / n * cells; X, Y = np.meshgrid(ax, ax); ix, iy = np.floor(X).astype(int), np.floor(Y).astype(int)
    a = r.random((cells, cells)) * np.pi; e = .72 + .56 * r.random((cells, cells)); d1 = np.full((n, n), 9.0); d2 = d1.copy(); cid = np.zeros((n, n), int)
    for oy in range(-2, 3):
        for ox in range(-2, 3):
            jx, jy = (ix + ox) % cells, (iy + oy) % cells; p = P[jy, jx]; dx, dy = ix + ox + p[..., 0] - X, iy + oy + p[..., 1] - Y; ca, sa, q = np.cos(a[jy, jx]), np.sin(a[jy, jx]), e[jy, jx]
            d = np.hypot((dx * ca + dy * sa) * q, (-dx * sa + dy * ca) / q) * (1.12 - .3 * Z[jy, jx]); m = d < d1; d2 = np.where(m, d1, np.minimum(d2, d)); cid = np.where(m, jy * cells + jx, cid); d1 = np.where(m, d, d1)
    return d1, d2, cid, r

def asphalt():
    d1, d2, cid, r = stones(S, 250, 3); e1, e2, eid, q = stones(S, 560, 4); n = 250 * 250
    edge = np.clip((d2 - d1) * 2.6, 0, 1); lift = r.random(n)[cid]; big = lift > .42                    # частина камінців втоплена в бітум
    dome = np.sqrt(np.clip(1 - (d1 * 1.35) ** 2, 0, 1)) * edge ** .5; fine = np.clip((e2 - e1) * 2.2, 0, 1) * (.4 + .6 * q.random(560 * 560)[eid])
    h = np.where(big, .45 + .55 * dome * (.65 + .5 * lift), .30 + .22 * fine) + .05 * fbm(S, 5, 40, 400, .4) + .07 * fbm(S, 6, 2, 12, 1); h = blur(h, .55)
    hue = r.random((n, 3)) * .16 - .08; val = .058 * np.exp(r.standard_normal(n) * .42); st = np.stack([val * (1.03 + hue[:, 0] * .8), val * (1 + hue[:, 1] * .4), val * (.95 + hue[:, 2] * .9)], -1)
    white = r.random(n) > .975; st[white] = st[white] * 2.6 + .03; bit = np.array([.017, .0168, .0172]) * (1 + .5 * fine[..., None])
    c = np.where(big[..., None], st[cid] * (.42 + .75 * edge[..., None]), bit * 1.35 + st[cid] * .16); c *= (1 + .10 * fbm(S, 7, 2, 10, 1))[..., None]; c = np.stack([blur(c[..., i], .5) for i in range(3)], -1)
    return np.clip(c, 0, 1), normal(h, 2.2), h
def gravel():
    d1, d2, cid, r = stones(S, 74, 11); e1, e2, eid, q = stones(S, 170, 12); n = 74 * 74; dome = np.sqrt(np.clip(1 - (d1 * 1.18) ** 2, 0, 1)) * np.clip((d2 - d1) * 4, 0, 1) ** .5; dm2 = np.sqrt(np.clip(1 - (e1 * 1.2) ** 2, 0, 1)) * np.clip((e2 - e1) * 4, 0, 1) ** .5
    sz = r.random(n)[cid]; top = dome * (.35 + .65 * sz); low = .32 * dm2; h = np.maximum(top, low); m = (top >= low)[..., None]
    pal = np.array([[.36, .30, .22], [.44, .39, .31], [.30, .27, .23], [.50, .45, .37], [.38, .29, .20]]); c1 = pal[r.integers(0, 5, n)] * (.75 + .5 * r.random((n, 1))); c2 = pal[q.integers(0, 5, 170 * 170)] * (.6 + .5 * q.random((170 * 170, 1)))
    c = np.where(m, c1[cid], c2[eid] * .8) * (.30 + .85 * np.clip(h, 0, 1))[..., None]; return c, normal(blur(h, .7), 5.0), h
def grass(p):
    z = np.load(p); f = lambda k: z[k].astype(np.float32).reshape(S, 2, S, 2, 3).mean((1, 3)); lit, col, nr, hg = f('lit'), f('color'), f('normal') * 2 - 1, f('pos')[..., 2]
    ao = np.clip(lit.mean(2) / np.maximum(col.mean(2), .01), 0, 1.2); c = col * (.25 + .85 * ao[..., None]); g = c.mean((0, 1)); c = c * np.array([.066, .112, .026]) / g; L = c @ np.array([.21, .72, .07]); c = L[..., None] + (c - L[..., None]) * 1.05   # соковитіше, менше жовтого
    return np.clip(c, 0, 1), nr[..., :2] * .8, np.clip(hg, 0, 1)
def scan(d):                                    # справжній скан асфальту замість свого
    o = lambda f, s: np.asarray(Image.open(os.path.join(d, f)).convert('RGB').resize((S, S), Image.LANCZOS), np.float32) / 255; c = o('diff.jpg', S); c = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); n = o('nor.jpg', S)[..., :2] * 2 - 1; n[..., 1] *= -1; return c, n, o('disp.jpg', S)[..., 0]
if __name__ == '__main__':
    a = sys.argv[1:]; wear = np.stack([.5 + .2 * fbm(S, 21, 1, 200, 1.1), .5 + .2 * fbm(S, 22, 3, 300, .7), .5 + .2 * fbm(S, 23, 1, 24, 1.2)], -1)
    L = [scan(a[1]) if len(a) > 1 else asphalt(), grass(a[0]), gravel(), (np.clip(wear, 0, 1), normal(fbm(S, 24, 2, 60, 1) * .8, 1.2), wear[..., 0])]
    C = np.concatenate([srgb(np.clip(c, 0, 1)) if i < 3 else c for i, (c, n, h) in enumerate(L)]); N = np.concatenate([np.stack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, np.clip((h - np.percentile(h, .5)) / (np.percentile(h, 99.5) - np.percentile(h, .5)), 0, 1)], -1) for c, n, h in L])
    b = lambda x: (np.clip(x, 0, 1) * 255 + .5).astype(np.uint8); Image.fromarray(b(C)).save(os.path.join(OUT, 'ground_c.webp'), quality=84, method=6); Image.fromarray(b(np.concatenate([N[:3 * S, :, 0], N[:3 * S, :, 1]], 1))).convert('RGB').save(os.path.join(OUT, 'ground_n.webp'), quality=56, method=6)
    for f in ('ground_c.webp', 'ground_n.webp'): print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, 'KB')
    for i, (c, n, h) in enumerate(L): print(i, 'albedo', c.mean((0, 1)).round(4), 'slope', np.hypot(n[..., 0], n[..., 1]).mean().round(3))
