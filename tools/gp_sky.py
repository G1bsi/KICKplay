"""Небо гонки: фото-HDRI (.hdr, Radiance RGBE) або власне пораховане небо з хмарами → public/gp/tex/sky.jpg + sky.json.
Картинка — розгортка по азимуту (ширина 360°) і висоті: верхній рядок — зеніт, нижній — LOW градусів під обрієм; біля обрію рядки густіші (v = sqrt).
Яскравість стиснута логарифмом: c = log2(1 + x/A) / log2(1 + M/A) — 8 біт вистачає на небо із сонячним сяйвом. Розкодовує render/glsl.js (skyDecode).
Запуск: python tools/gp_sky.py [шлях до .hdr] [--sun-u 0..1]   (sun-u — де на розгортці сонце; без нього шукаємо найяскравіше місце)"""
import sys, json, os
import numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'public', 'gp', 'tex')
W, H, LOW, A, M = 4096, 1024, 5.0, 0.02, 90.0

def read_hdr(p):
    f = open(p, 'rb'); assert f.readline().startswith(b'#?')
    while f.readline().strip(): pass
    s = f.readline().split(); h, w = int(s[1]), int(s[3]); d = np.frombuffer(f.read(), np.uint8); out = np.zeros((h, w, 4), np.uint8); i = 0
    for y in range(h):
        assert d[i] == 2 and d[i + 1] == 2; i += 4
        for c in range(4):
            x = 0; row = out[y, :, c]
            while x < w:
                n = int(d[i]); i += 1
                if n > 128: n -= 128; row[x:x + n] = d[i]; i += 1
                else: row[x:x + n] = d[i:i + n]; i += n
                x += n
    e = out[:, :, 3].astype(np.float32); return out[:, :, :3].astype(np.float32) * np.exp2(e - 136)[:, :, None]

elev = lambda v: 90 - (90 + LOW) * (1 - (1 - v) ** 1.6)          # v 0…1 зверху вниз → висота у градусах
# ── власне небо: розсіяння світла в атмосфері (Релей + Мі, числове інтегрування) і дві верстви хмар ──────────────────────
RE, RA = 6371.0, 6471.0                                                    # км
BR, BM, HR, HM = np.array([5.8e-3, 13.5e-3, 33.1e-3]), 9.0e-3, 8.0, 1.1   # коефіцієнти розсіяння, 1/км
SUN_EL = np.radians(9.0); SUND = np.array([np.cos(SUN_EL), np.sin(SUN_EL), 0.0]); LOWER = np.radians(4.2)   # x — азимут сонця, y — вгору; LOWER — на скільки нижчим вважати сонце для КОЛЬОРУ світла (золота година)
def ray_len(h, mu, top): r = RE + h; b = r * mu; return -b + np.sqrt(np.maximum(b * b - r * r + top * top, 0))
def depth(h, mu, n=14):   # оптична товща до краю атмосфери: (Релей, Мі)
    L = ray_len(h, mu, RA); t = (np.arange(n) + .5) / n; t = t ** 2; dt = np.gradient(t); r = RE + h; o = [0, 0]
    for k in range(n): x = L * t[k]; q = np.sqrt(r * r + x * x + 2 * r * x * mu) - RE; o[0] = o[0] + np.exp(-q / HR) * dt[k] * L; o[1] = o[1] + np.exp(-q / HM) * dt[k] * L
    return o
def trans(h, mu): a, b = depth(h, mu); oz = np.array([.65e-3, 1.88e-3, .085e-3]) * 18 / np.maximum(mu, .12)[..., None]; return np.exp(-(a[..., None] * BR + b[..., None] * BM * 1.11 + oz * .35))
def atmosphere(D, n=26):
    mu = np.clip(D[..., 1], -.02, 1); L = ray_len(.05, mu, RA); c = D @ SUND; pr = 3 / (16 * np.pi) * (1 + c * c); g = .78; pm = 3 / (8 * np.pi) * ((1 - g * g) * (1 + c * c)) / ((2 + g * g) * (1 + g * g - 2 * g * c) ** 1.5)
    t = ((np.arange(n) + .5) / n) ** 2; dt = np.gradient(t); od = [0, 0]; S = 0; r = RE + .05
    for k in range(n):
        x = L * t[k]; q = np.sqrt(r * r + x * x + 2 * r * x * mu) - RE; dr, dm = np.exp(-q / HR), np.exp(-q / HM); od[0] = od[0] + dr * dt[k] * L; od[1] = od[1] + dm * dt[k] * L
        P = D * x[..., None]; P[..., 1] += r; ms = (P @ SUND) / np.linalg.norm(P, axis=-1); Ts = trans(q, np.sin(np.arcsin(np.clip(ms, -1, 1)) - LOWER)); Tv = np.exp(-(od[0][..., None] * BR + od[1][..., None] * BM * 1.11)); w = (dt[k] * L)[..., None]
        S = S + Tv * w * (Ts * (dr[..., None] * BR * pr[..., None] + dm[..., None] * BM * pm[..., None]) + .055 * np.array([.62, .82, 1.0]) * (dr[..., None] * BR + dm[..., None] * BM))   # другий доданок — багаторазове розсіяння
    return S * 24
def noise(n, beta, seed, ax=1, az=1):   # безшовний шум зі спектром 1/f^beta, 0…1 за рангом
    R = np.random.default_rng(seed); fx = np.fft.fftfreq(n)[None] * n * ax; fz = np.fft.fftfreq(n)[:, None] * n * az; f = np.sqrt(fx * fx + fz * fz); f[0, 0] = 1; a = np.where(f < 2.5, 0, f ** (-beta)); q = np.fft.ifft2(np.fft.fft2(R.standard_normal((n, n))) * a).real.astype(np.float32); q = (q - q.mean()) / q.std(); return .5 + .5 * np.tanh(q * .75)
def pyr(q): o = [q]; [o.append(o[-1].reshape(o[-1].shape[0] // 2, 2, -1, 2).mean((1, 3))) for _ in range(7)]; return o
def tap(P, u, w, lod):   # білінійна вибірка з піраміди, u і w — у частках плитки
    out = np.zeros(u.shape, np.float32); lod = np.clip(lod, 0, len(P) - 1.01)
    for L in range(len(P)):
        k = np.clip(1 - np.abs(lod - L), 0, 1); m = k > 0
        if not m.any(): continue
        q = P[L]; n = q.shape[0]; x = u[m] * n - .5; y = w[m] * n - .5; i, j = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = (x - i).astype(np.float32), (y - j).astype(np.float32); a = q[j % n, i % n] * (1 - fx) + q[j % n, (i + 1) % n] * fx; b = q[(j + 1) % n, i % n] * (1 - fx) + q[(j + 1) % n, (i + 1) % n] * fx; out[m] += (a * (1 - fy) + b * fy) * k[m]
    return out
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def fallback():
    v = (np.arange(H) + .5) / H; el = np.radians(elev(v)); az = ((np.arange(W) + .5) / W - .5) * 2 * np.pi; E, Z = np.meshgrid(el, az, indexing='ij')
    k = 16; e2 = np.radians(elev((np.arange(H // 8) + .5) / (H // 8))); a2 = ((np.arange(W // k) + .5) / (W // k) - .5) * 2 * np.pi; Q, P = np.meshgrid(e2, a2, indexing='ij'); D = np.stack([np.cos(Q) * np.cos(P), np.sin(Q), np.cos(Q) * np.sin(P)], -1); S = np.minimum(atmosphere(D), 60)
    up = lambda q: np.stack([np.asarray(Image.fromarray(np.log(q[..., c] + 1e-4).astype(np.float32)).resize((W, H), Image.BICUBIC)) for c in range(3)], -1); R = np.exp(up(np.concatenate([S, S[:, :1]], 1)[:, :-1])) - 1e-4
    R0 = R; w2 = W // 2; R = R[:, ::2]; az = ((np.arange(w2) + .5) / w2 - .5) * 2 * np.pi; E, Z = np.meshgrid(el.astype(np.float32), az.astype(np.float32), indexing='ij'); base = R
    c = np.cos(E) * np.cos(Z) * np.cos(SUN_EL) + np.sin(E) * np.sin(SUN_EL); hg = lambda g: (1 - g * g) / (4 * np.pi * (1 + g * g - 2 * g * c) ** 1.5); se = np.maximum(np.sin(E), 1e-3)
    def layer(h, tile, fn):   # площина хмар на висоті h км: координати у плитках і рівень деталізації
        t = -RE * se + np.sqrt((RE * se) ** 2 + 2 * RE * h + h * h); x, z = t * np.cos(E) * np.cos(Z), t * np.cos(E) * np.sin(Z); de = np.gradient(el)[:, None]; fp = np.abs(t / np.maximum(se, .02) * de) * .5 + t * 2 * np.pi / W * .5; return fn(x / tile, z / tile, np.log2(np.maximum(fp / tile * NN, 1e-3)), t)
    NN = 2048; n1, n2, n3 = pyr(noise(NN, 1.55, 5)), pyr(noise(NN, 1.25, 11)), pyr(noise(NN, 1.75, 23)); sunc = lambda h: trans(np.array([h]), np.array([np.sin(SUN_EL - LOWER)]))[0] * 21
    amb = S[: H // 16].mean((0, 1)); vis = np.clip((np.degrees(E) - .4) / 3.2, 0, 1)
    def cirrus(x, z, L, t):   # високі пір'ясті: тонкі волокна, витягнуті за вітром, з рідкими розривами
        a = .62; u, w = x * np.cos(a) + z * np.sin(a), -x * np.sin(a) + z * np.cos(a); wx = tap(n1, u * .5 + .3, w * .5, L) - .5; f = tap(n2, u * .16 + wx * .05, w * 1.5 + wx * .20, L + .6) * .55 + tap(n2, u * .42 + wx * .1, w * 4.1 + wx * .45, L + 2) * .30 + tap(n2, u * 1.1, w * 9.3 + wx * .6, L + 3.2) * .15; m = tap(n3, u * .30 + .1, w * .52 + .7, L); return sm(.40, .78, f) * sm(.40, .74, m)
    d = layer(9.5, 120, cirrus) * vis; al = 1 - np.exp(-d * .95); L1 = sunc(9.5)[None, None] * (hg(.74) * .62 + hg(.15) * .62)[..., None] + amb * .95; R = R * (1 - al[..., None] * .85) + L1 * al[..., None] * .85
    def alto(x, z, L, t):     # середні: поодинокі гряди дрібних купок, освітлені збоку
        wx = tap(n1, x * .4, z * .4 + .5, L) - .5; g = lambda o: tap(n1, (x + o) * .9 + wx * .05, z * .9 + wx * .05, L) * .5 + tap(n1, (x + o) * 2.7 + .4, z * 2.7, L + 1.4) * .32 + tap(n1, (x + o) * 7.1, z * 7.1 + .2, L + 2.8) * .18; m = tap(n3, x * .36 + .55, z * .36 + .2, L); th = .74 - .24 * sm(.46, .80, m); q0 = sm(0, .24, g(0) - th); s = sum(sm(0, .24, g(o) - th) for o in (.012, .03)) / 2; return np.stack([q0, s])
    q, s = layer(4.6, 70, alto); al = (1 - np.exp(-q * 1.7)) * vis; lit = np.exp(-s * 1.5) * .85 + .15; L2 = sunc(4.6)[None, None] * (lit * (hg(.6) * .6 + .062))[..., None] + amb * (.92 - .30 * q)[..., None]; dist = np.exp(-np.clip(4.6 / se, 0, 400) / 110)[..., None]; L2 = L2 * dist + base * (1 - dist); R = R * (1 - al[..., None]) + L2 * al[..., None]
    k = R / np.maximum(base, 1e-4); k = np.stack([np.asarray(Image.fromarray(np.concatenate([k[:, -1:, c], k[..., c], k[:, :1, c]], 1).astype(np.float32)).resize((W + 4, H), Image.BICUBIC))[:, 2:-2] for c in range(3)], -1); R = R0 * k
    return np.maximum(R, 0).astype(np.float32), .5

if __name__ == '__main__':
    a = [q for q in sys.argv[1:] if not q.startswith('--')]; su = float(sys.argv[sys.argv.index('--sun-u') + 1]) if '--sun-u' in sys.argv else None
    if su is not None: a = [q for q in a if q != sys.argv[sys.argv.index('--sun-u') + 1]]
    if a:
        E = read_hdr(a[0]); h, w = E.shape[:2]
        if su is None: q = E[:h // 2].sum(2); k = h // 128; q = q[:q.shape[0] // k * k, :w // k * k].reshape(-1, k, w // k, k).mean((1, 3)); su = (np.unravel_index(q.argmax(), q.shape)[1] + .5) / q.shape[1]
        v = (np.arange(H) + .5) / H; y = (90 - elev(v)) / 180 * h - .5; y0 = np.clip(np.floor(y).astype(int), 0, h - 2); f = np.clip(y - y0, 0, 1)[:, None, None]
        R = E[y0] * (1 - f) + E[y0 + 1] * f
        if w != W: R = R[:, :w // W * W].reshape(H, W, w // W, 3).mean(2)
        k = .55 / float(np.median(R[H // 4:H // 2].mean(2))) if '--raw' not in sys.argv else 1; R = R * k   # однакова середня яскравість для будь-якого неба
    else: R, su = fallback()
    np.random.seed(1); c = np.log2(1 + np.clip(R, 0, M) / A) / np.log2(1 + M / A) * 255; c += np.random.rand(*c.shape) - .5   # дизеринг проти смуг
    Image.fromarray(np.clip(c + .5, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'sky.jpg'), quality=93, subsampling=0)
    json.dump({'low': LOW, 'a': A, 'm': M, 'sunU': round(float(su), 4), 'pow': 1.6}, open(os.path.join(OUT, 'sky.json'), 'w'))
    print('небо', R.shape, 'макс', R.max(), 'середнє', R.mean((0, 1)), 'сонце u', su, os.path.getsize(os.path.join(OUT, 'sky.jpg')) // 1024, 'КБ')
