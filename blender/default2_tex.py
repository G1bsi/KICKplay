# default2_tex.py — карти матеріалів барабана «Дефолт» (public/default2): grit.webp і wood.webp. Усе рахується тут, без готових картинок.
#   python blender/default2_tex.py <тека public/default2>
# grit (плитка 512, усе безшовне): R, G — дрібна нерівність емалі й литва (нахил), B — хмарність тону, A — рвана потертість країв.
# wood (4 × 1 одиниці сцени, безшовна вздовж): темний горіх під матовою олією; колір sRGB, у прозорості — блиск (світліше = матовіше).
import sys, numpy as np
from PIL import Image
out = sys.argv[1]; rng = np.random.default_rng(11)

def noise(h, w, fx, fy, beta=2.0, seed=0):      # безшовний шум: спектр 1/f^beta, розтягнутий: fx, fy — скільки найбільших хвиль лягає на плитку
    r = np.random.default_rng(seed); s = np.fft.rfft2(r.standard_normal((h, w))); ky = np.fft.fftfreq(h)[:, None] * h / fy; kx = np.fft.rfftfreq(w)[None] * w / fx
    k = np.sqrt(kx * kx + ky * ky); f = np.where(k < 1, k ** 2, 1.0 / np.maximum(k, 1e-6) ** beta); f[0, 0] = 0; n = np.fft.irfft2(s * f, s=(h, w)); return (n - n.mean()) / n.std()
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
u8 = lambda x: (np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)
def save(name, ch, size, **k): Image.merge('RGBA', [Image.fromarray(c).resize(size, Image.LANCZOS) for c in ch]).save(out + '/' + name, method=6, exact=True, **k)      # канали зменшуємо окремо: прозорість тут — просто четверта карта

# ── grit ──
N = 512
h = noise(N, N, 26, 26, 1.5, 1) * .7 + noise(N, N, 70, 70, 1.2, 2) * .3
gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)), (np.roll(h, -1, 0) - np.roll(h, 1, 0)); k = .16 / np.sqrt((gx ** 2 + gy ** 2).mean())
cloud = noise(N, N, 3, 3, 1.35, 3); scr = np.zeros((N, N))      # подряпини: короткі, майже горизонтальні — таблички знімають і протирають
for i in range(70):
    x, y, a, L = rng.uniform(0, N), rng.uniform(0, N), rng.normal(0, .5), rng.uniform(14, 120); t = np.arange(0, L, .4); X = (x + np.cos(a) * t + np.sin(t * .02) * 3) % N; Y = (y + np.sin(a) * t) % N; v = rng.uniform(.25, 1) * np.sin(np.pi * t / L) ** .5
    xi, yi, fx_, fy_ = X.astype(int), Y.astype(int), X % 1, Y % 1
    for dx, dy, w in ((0, 0, (1 - fx_) * (1 - fy_)), (1, 0, fx_ * (1 - fy_)), (0, 1, (1 - fx_) * fy_), (1, 1, fx_ * fy_)): np.maximum.at(scr, ((yi + dy) % N, (xi + dx) % N), v * w)
B = .5 + .17 * cloud + .10 * noise(N, N, 14, 14, 1.4, 4) + .22 * scr; A = .5 + .24 * noise(N, N, 9, 9, 1.25, 5) + .10 * noise(N, N, 40, 40, 1.0, 6)
save('grit.webp', [u8(.5 + gx * k), u8(.5 + gy * k), u8(B), u8(.1 + A * .9)], (320, 320), quality=62, alpha_quality=50)

# ── горіх: розпил колоди; річні кільця — відстань до серцевини, що сама хвиляється ──
H, W = 768, 3072; y, x = np.mgrid[0:H, 0:W].astype(float); y /= H; x /= W; p2 = 2 * np.pi
bend = noise(H, W, 1.3, .9, 2.9, 21) * .040 + noise(H, W, 4, 2, 2.6, 22) * .006; core = .30 + .05 * np.sin(p2 * x + 1) + .02 * np.sin(p2 * 2 * x + .4)
d = np.sqrt((y - core + bend) ** 2 + (.055 + .045 * np.sin(p2 * x + 2.2) + .02 * np.sin(p2 * 3 * x)) ** 2); ring = d * 44 + noise(H, W, 1.6, 6, 2.8, 23) * .22 + noise(H, W, 12, 160, 1.8, 31) * .03
f = ring % 1; late = ss(.35, .93, f) * (1 - ss(.95, 1, f)); band = noise(1, 64, 1, 1, .6, 24)[0][(ring.astype(int)) % 64] * .5      # пізнє дерево темніше, кожне кільце трохи своє
fib = noise(H, W, 9, 260, 1.05, 25); fine = noise(H, W, 40, 380, .8, 26); tone = noise(H, W, 2.2, 3.5, 1.7, 27)
pore = ss(1.55, 2.5, noise(H, W, 44, 300, .7, 28) + .5 * late)                                            # пори — короткі темні риски вздовж волокна
hexc = lambda s: (np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)]) / 255.0) ** 2.2
lum = .46 - .17 * late + .06 * band + .085 * fib + .035 * fine + .055 * tone; stops = [(0, '1c1510'), (.28, '372920'), (.55, '574334'), (.8, '755c48'), (1, '8d725b')]
C = np.dstack([np.interp(lum, [s[0] for s in stops], [hexc(s[1])[c] for s in stops]) for c in range(3)]) * (1 - .62 * pore)[..., None]
chat = noise(H, W, 26, 1.6, 1.6, 29); C *= (1 + .05 * chat * ss(-.5, 1, tone))[..., None]                       # легкий «перелив» упоперек волокна
rough = .40 + .10 * fib + .22 * pore + .08 * noise(H, W, 3, 3, 1.5, 30) - .06 * late
c = u8(C ** (1 / 2.2)); save('wood.webp', [c[..., 0], c[..., 1], c[..., 2], u8(np.clip(rough, .1, 1))], (1408, 352), quality=66, alpha_quality=30)
import os
for n in ('grit.webp', 'wood.webp'): print(n, os.path.getsize(out + '/' + n))
