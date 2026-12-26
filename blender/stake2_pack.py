"""blender/stake2_pack.py — складає запечене світло «Крейзи» у файли гри (звичайний Python).
     python blender/stake2_pack.py <тека роботи> <public/stake2> [env curtain light wood cards]
   env.webp     — відблиски: кубічна карта, грані 64…4, розмиті за шорсткістю (GGX), RGBE;   light.json — розсіяне світло (SH)
   curtain.webp — складки завіси (сірі);   light.webp — світло 4 сцен: угорі завіса, внизу підлога (корінь із c / LMAX)
   wood.webp    — дошки паркету й волокно дерева (сірі);   cards/*.webp — колода «52-Card Deck» (CC BY 4.0, див. CREDITS.md), ті самі картинки, легші"""
import sys, os, json, numpy as np
from PIL import Image
W, OUT = sys.argv[1], sys.argv[2]; DO = sys.argv[3:] or ['env', 'curtain', 'light', 'wood', 'cards']
SZ = [64, 32, 16, 8, 4]; ROUGH = [.06 + .94 * (l / 4) ** 1.6 for l in range(5)]; LMAX = 1.0
size = lambda f: print(f, os.path.getsize(f'{OUT}/{f}'))
def face(n, f):
    a = (np.arange(n) + .5) / n * 2 - 1; s, t = np.meshgrid(a, a); o = np.ones_like(s); d = np.stack([(o, -t, -s), (-o, -t, s), (s, o, t), (s, -o, -t), (s, -t, o), (-s, -t, -o)][f], -1); return (d / np.linalg.norm(d, axis=-1, keepdims=True)).astype(np.float32)
def shrink(p, H, W2): k = p.shape[0] // H; return p[:H * k, :W2 * k].reshape(H, k, W2, k, 3).mean((1, 3)) if k > 1 else p
def dirs(H, W2): u = (np.arange(W2) + .5) / W2; v = (np.arange(H) + .5) / H; P, T = np.meshgrid((u - .5) * 2 * np.pi, (.5 - v) * np.pi); return np.stack([np.cos(P) * np.cos(T), np.sin(T), np.sin(P) * np.cos(T)], -1).astype(np.float32)
def prefilter(pano):
    out = []
    for l, n in enumerate(SZ):
        if not l:
            q = shrink(pano, 256, 512); q = (q + np.roll(q, 1, 1) + np.roll(q, -1, 1) + np.concatenate([q[1:], q[-1:]]) + np.concatenate([q[:1], q[:-1]])) / 5; F = []
            for f in range(6): R = face(n, f); u = ((np.arctan2(R[..., 2], R[..., 0]) / (2 * np.pi) + .5) * 512 - .5) % 512; v = np.clip((.5 - np.arcsin(R[..., 1]) / np.pi) * 256 - .5, 0, 254.99); i, j = np.floor(u).astype(int), np.floor(v).astype(int); a, b = (u - i)[..., None], (v - j)[..., None]; F.append((q[j, i % 512] * (1 - a) + q[j, (i + 1) % 512] * a) * (1 - b) + (q[j + 1, i % 512] * (1 - a) + q[j + 1, (i + 1) % 512] * a) * b)
            out.append(F); continue
        H = 128 if l < 3 else 64; q = shrink(pano, H, H * 2); D = dirs(*q.shape[:2]).reshape(-1, 3); th = (.5 - (np.arange(H) + .5) / H) * np.pi; w = np.repeat(np.cos(th), H * 2).astype(np.float32); C = q.reshape(-1, 3).astype(np.float32); a2 = max(ROUGH[l] ** 2, .02) ** 2; F = []
        for f in range(6):
            R = face(n, f).reshape(-1, 3); r = np.zeros((len(R), 3), np.float32)
            for s in range(0, len(R), 256): c = np.clip(R[s:s + 256] @ D.T, -1, 1); k = a2 / ((1 + c) * .5 * (a2 - 1) + 1) ** 2 * np.maximum(c, 0) * w; k /= k.sum(1, keepdims=True); r[s:s + 256] = k @ C
            F.append(r.reshape(n, n, 3))
        out.append(F)
    return out
def sh9(pano):
    q = shrink(pano, 64, 128); D = dirs(64, 128); x, y, z = D[..., 0], D[..., 1], D[..., 2]; th = (.5 - (np.arange(64) + .5) / 64) * np.pi; w = np.cos(th)[:, None] * (np.pi / 64) ** 2
    B = [.282095 * np.ones_like(x), .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y)]; A = [np.pi] + [2.094395] * 3 + [.785398] * 5
    return [[round(float((q[..., c] * b * w).sum() * a / np.pi), 4) for c in range(3)] for a, b in zip(A, B)]
def rgbe(c): m = np.maximum(c.max(-1), 1e-9); e = np.clip(np.ceil(np.log2(m)), -14, 15); return np.round(np.clip(c / (2. ** e)[..., None], 0, 1) * 255).astype(np.uint8), (e + 128).astype(np.uint8)
def blur(a, r):
    k = np.exp(-.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2); k /= k.sum(); f = lambda x, ax: np.apply_along_axis(lambda v: np.convolve(np.pad(v, 3 * r, mode='edge'), k, 'valid'), ax, x); return f(f(a, 0), 1)
if 'env' in DO:
    pano = np.minimum(np.load(W + '/env.npy').astype(np.float32), 14); env = prefilter(pano); Hh = sum(SZ); M = np.zeros((Hh * 2, 64 * 6, 3), np.uint8); y = 0
    for F, n in zip(env, SZ):
        for f, c in enumerate(F): m, e = rgbe(c); M[y:y + n, f * n:f * n + n] = m; M[Hh + y:Hh + y + n, f * n:f * n + n] = e[..., None]
        y += n
    Image.fromarray(M).save(OUT + '/env.webp', lossless=True, quality=100, method=6); size('env.webp'); json.dump({'sh': sh9(np.minimum(pano, 6))}, open(OUT + '/light.json', 'w')); print(sh9(np.minimum(pano, 6))[0])
if 'curtain' in DO:
    c = np.load(W + '/cur.npy').mean(-1)[:-6]; c = c / np.percentile(c, 99.5); im = Image.fromarray((np.clip(c, 0, 1) ** .5 * 255).astype(np.uint8)).resize((1280, 640), Image.LANCZOS); im.save(OUT + '/curtain.webp', quality=74, method=6); size('curtain.webp'); print('сер', c.mean())
if 'light' in DO:
    S = ['main', 'tower', 'dice', 'cards']; A = np.zeros((64 + 80, 512, 3))
    fit = lambda a, w, h: np.stack([np.asarray(Image.fromarray(a[..., k].astype(np.float32)).resize((w, h), Image.BOX)) for k in range(3)], -1)
    for i, s in enumerate(S):
        w = np.load(f'{W}/lw_{s}.npy'); w[-7:] = w[-8]; A[:64, i * 128:i * 128 + 128] = fit(np.minimum(w, 1.4), 128, 64)
        f = np.load(f'{W}/lf_{s}.npy').copy(); H, Wd = f.shape[:2]; x = (np.arange(Wd) + .5) / Wd * 26 - 13; z = (np.arange(H) + .5) / H * 16 - 4.6; X, Z = np.meshgrid(x, z); r = np.hypot(X, Z); ok = ((r < 6.35) | (r > 7.1)).astype(float); f = np.minimum(f, .9)
        n = np.stack([blur(f[..., k] * ok, 3) for k in range(3)], -1) / np.maximum(blur(ok, 3), 1e-3)[..., None]; f = np.where(ok[..., None] > 0, f, n); A[64:, i * 128:i * 128 + 128] = fit(f, 128, 80)
    Image.fromarray((np.clip(A / LMAX, 0, 1) ** .5 * 255 + .5).astype(np.uint8)).save(OUT + '/light.webp', quality=92, method=6); size('light.webp')
if 'wood' in DO:                                             # 512² = 8 дощок упоперек (x) × 2 довжини (y); плитка без шва
    N = 512; r = np.random.RandomState(3); Y, X = np.mgrid[0:N, 0:N].astype(float); p = N / 8; k = (X // p).astype(int); u = X / p - k; off = r.uniform(0, 1, 8)[k]; v = (Y / N * 2 + off) % 2; j = v.astype(int); t = v - j; tone = r.uniform(-1, 1, (8, 2))[k, j]; seed = r.uniform(0, 1, (8, 2))[k, j]
    def noise(fx, fy, s): q = np.random.RandomState(s).rand(fy, fx); a = np.asarray(Image.fromarray(np.tile(q, (3, 3)).astype(np.float32)).resize((N * 3, N * 3), Image.BICUBIC)); return a[N:2 * N, N:2 * N]
    sh = (seed * N).astype(int); pick = lambda n: n[(Y.astype(int) + sh) % N, (X.astype(int) + sh * 3) % N]; warp = pick(noise(16, 4, 1)); g = pick(noise(170, 7, 2)) * .6 + pick(noise(256, 16, 5)) * .4
    ring = .5 + .5 * np.sin((u * 5 + warp * 3.4 + seed * 9) * 6.28); c = .56 + .13 * tone + .16 * (g - .5) + .09 * (ring - .5) + .05 * (pick(noise(60, 60, 8)) - .5)
    gap = np.minimum(np.minimum(u, 1 - u) * p, np.minimum(t, 1 - t) * N / 2); c *= .30 + .70 * np.clip(gap / 1.6, 0, 1) ** .7; Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8)).save(OUT + '/wood.webp', quality=78, method=6); size('wood.webp')
if 'cards' in DO:
    os.makedirs(OUT + '/cards', exist_ok=True); n = 0
    for r in range(13):
        for s in range(4): im = Image.open(f'{OUT}/../img/stake/cards/{r}_{s}.jpg').convert('RGB').transpose(Image.FLIP_LEFT_RIGHT); f = f'{OUT}/cards/{r}_{s}.webp'; im.save(f, quality=80, method=6); n += os.path.getsize(f)
    print('карти', n, 'найбільша', max(os.path.getsize(f'{OUT}/cards/{f}') for f in os.listdir(OUT + '/cards')))
