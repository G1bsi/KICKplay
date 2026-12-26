"""blender/plinko2_wood.py — власний шпон темної фанери для дошки «Плинко» (чистий numpy, без Blender і без чужих фото).
     python blender/plinko2_wood.py <тека виходу> [--ppu 112]
   Модель — справжня: аркуш зрізаний з колоди, лінії — перетин річних кілець (циліндрів із конусністю й хвилями) площиною зрізу, звідси «собори».
   Три листи шпону поруч із майже невидимим швом; пори й волокна вздовж росту; виходи: wood_c.png (колір, sRGB), wood_h.png (висота), wood_r.png (шорсткість)."""
import sys, numpy as np
from PIL import Image
OUT = sys.argv[1]; PPU = int(sys.argv[sys.argv.index('--ppu') + 1]) if '--ppu' in sys.argv else 112
W, H = 19.2, 30.15; w, h = int(W * PPU), int(H * PPU); R = np.random.default_rng(41)
def noise(sx, sy, seed=None):      # гладкий шум: зерно sx×sy одиниць, від −1 до 1
    r = R if seed is None else np.random.default_rng(seed); a = r.random((max(2, int(H / sy) + 3), max(2, int(W / sx) + 3))).astype(np.float32)
    im = Image.fromarray(a).resize((int(w * a.shape[1] * sx / W) + 1, int(h * a.shape[0] * sy / H) + 1), Image.BICUBIC); q = np.asarray(im)[:h, :w]; return q * 2 - 1
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
X, Y = np.meshgrid((np.arange(w) + .5) / PPU - W / 2, (np.arange(h) + .5) / PPU); X = X.astype(np.float32); Y = Y.astype(np.float32)
wob = noise(3.2, 9) * .42 + noise(1.3, 4.5) * .13 + noise(.5, 2.6) * .035          # колода не ідеальна: кільця хвилясті
ring = np.zeros_like(X); tint = np.zeros_like(X); seam = np.zeros_like(X)
cuts = [-9.6, -3.35, 3.05, 9.6]; logs = [(-7.4, 2.1, .088, .3), (-.25, 1.35, .074, 7.7), (6.9, 2.4, -.081, 3.1)]          # де серцевина, як далеко зріз, конусність, зсув
for (a, b), (cx, d, tp, off) in zip(zip(cuts, cuts[1:]), logs):
    m = (X >= a) & (X < b); x = X - cx + wob * 1.5; dd = d + .5 * np.sin(Y * .13 + off) ; r = np.sqrt(x * x * .62 + dd * dd) + tp * (Y - 14) + wob * .35 + off
    ring = np.where(m, r, ring); tint = np.where(m, (off * 7.3 % 1 - .5), tint); seam += np.exp(-((X - b) / .018) ** 2) + np.exp(-((X - a) / .018) ** 2)
u = ring / .148 + noise(2.2, 12) * .45 + noise(.3, 5) * .10; year = np.floor(u); t = u - year; rg = np.random.default_rng(5).random(4096)[(year.astype(int) % 4096)]
late = sm(.18, .88, t) ** 1.3 * (1 - sm(.90, 1., t)); late = late * (.25 + .85 * rg)                                             # пізня деревина — темний край кільця
fib = noise(.022, 3.2) * .5 + noise(.05, 6) * .5; fine = noise(.012, .9)
po = noise(.0125, .30) * .62 + noise(.018, .62) * .55; pore = sm(.40, .78, po + .22 * (1 - late) - .10)                         # пори — темні рисочки вздовж росту
fig = noise(5, 3.5) * .5 + noise(1.7, .55) * .28 + noise(2.5, 11) * .5                                                     # перелив і нерівна морилка
L = .50 - .25 * late + .075 * fib + .05 * fine + .13 * fig + .10 * tint - .20 * pore - .26 * np.clip(seam, 0, 1); L = np.clip(L, 0, 1)
stops = np.float32([[.016, .0085, .0055], [.052, .0255, .0145], [.128, .056, .026], [.225, .106, .050], [.33, .172, .088]]); k = L * 4; i = np.clip(k.astype(int), 0, 3); f = (k - i)[..., None]
C = stops[i] * (1 - f) + stops[i + 1] * f; C *= 1 + .06 * noise(4, 8)[..., None] * np.float32([1, .2, -.6])
srgb = lambda c: np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-6) ** (1 / 2.4) - .055)
sv = lambda a, n: Image.fromarray(np.clip(a * 255 + .5, 0, 255).astype(np.uint8)).save(OUT + '/' + n)
sv(srgb(C), 'wood_c.png'); sv(.62 - .10 * late - .45 * pore + .05 * fib + .03 * fine - .3 * np.clip(seam, 0, 1), 'wood_h.png'); sv(.34 + .10 * late + .22 * pore + .04 * fib, 'wood_r.png')
print(w, h, 'середній лінійний', C.mean((0, 1)))
