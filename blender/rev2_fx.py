# rev2_fx.py — атлас диму й спалаху для сцени револьвера: справжня (двовимірна) течія газу, а не намальовані плями.
# Звичайний python (numpy + OpenCV):  python blender/rev2_fx.py <тека> [--view]
# fx.webp 1024×512, один канал: 0–3 клуби диму, 4 — спалах спереду, 5 — язик полум'я вздовж ствола (праворуч від центру), 6 — бічний струмінь із зазору барабана, 7 — м'яка пляма.
import sys, os, time
import numpy as np, cv2
from PIL import Image
F4 = np.float32
def noise(n, f, r): return cv2.resize(cv2.copyMakeBorder(r.standard_normal((f, f)).astype(F4), 2, 2, 2, 2, cv2.BORDER_WRAP), None, fx=n / f, fy=n / f, interpolation=cv2.INTER_CUBIC)[int(2 * n / f):int(2 * n / f) + n, int(2 * n / f):int(2 * n / f) + n]
def fbm(n, f, r, o=5, g=.55): return sum(noise(n, min(f << k, n), r) * g ** k for k in range(o))
class Gas:
    def __init__(s, n): s.n = n; s.d = np.zeros((n, n), F4); s.u = np.zeros((n, n), F4); s.v = np.zeros((n, n), F4); s.X, s.Y = np.meshgrid(np.arange(n, dtype=F4), np.arange(n, dtype=F4)); k = np.fft.fftfreq(n).astype(F4); s.kx = np.fft.rfftfreq(n).astype(F4)[None]; s.ky = k[:, None]; s.k2 = s.kx ** 2 + s.ky ** 2; s.k2[0, 0] = 1
    def adv(s, a, dt): return cv2.remap(a, (s.X - s.u * dt) % s.n, (s.Y - s.v * dt) % s.n, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    def proj(s, div=None):
        U, V = np.fft.rfft2(s.u), np.fft.rfft2(s.v); q = (s.kx * U + s.ky * V)
        if div is not None: q = q - np.fft.rfft2(div) / (2j * np.pi)          # потрібне розширення газу (порох горить)
        q = q / s.k2; s.u = np.fft.irfft2(U - s.kx * q, s=(s.n, s.n)).astype(F4); s.v = np.fft.irfft2(V - s.ky * q, s=(s.n, s.n)).astype(F4)
    def curl(s, e):   # підсилити дрібні вири
        w = (np.roll(s.v, -1, 1) - np.roll(s.v, 1, 1) - np.roll(s.u, -1, 0) + np.roll(s.u, 1, 0)) * .5; a = np.abs(w); gx = np.roll(a, -1, 1) - np.roll(a, 1, 1); gy = np.roll(a, -1, 0) - np.roll(a, 1, 0); l = np.sqrt(gx * gx + gy * gy) + 1e-5; s.u += e * gy / l * w; s.v -= e * gx / l * w
    def step(s, dt=1., e=.25, buoy=0., div=None): u, v = s.adv(s.u, dt), s.adv(s.v, dt); s.d = np.clip(s.adv(s.d, dt), 0, None); s.u, s.v = u, v - buoy * s.d; s.curl(e); s.proj(div)

def puff(seed, n=512):
    r = np.random.default_rng(seed); g = Gas(n); c = n / 2; q = np.hypot(g.X - c, g.Y - c) / n; g.d = (np.clip(1.15 - q / .23 + .30 * fbm(n, 4, r), 0, 1)).astype(F4); p = cv2.GaussianBlur(fbm(n, 4, r, 4, .5), (0, 0), 3) * n * .030; g.u = (np.roll(p, -1, 0) - np.roll(p, 1, 0)).astype(F4); g.v = -(np.roll(p, -1, 1) - np.roll(p, 1, 1)).astype(F4); g.proj()
    for i in range(72):
        g.step(1., .10, .006, div=(np.exp(-(q / .19) ** 2) * .008 * np.exp(-i / 40)).astype(F4))
        if i % 8 == 7: g.d = cv2.GaussianBlur(g.d, (0, 0), .8); g.u = cv2.GaussianBlur(g.u, (0, 0), 1.); g.v = cv2.GaussianBlur(g.v, (0, 0), 1.)
    a = g.d; a = a / np.percentile(a, 99); a = .42 * np.clip(cv2.GaussianBlur(a, (0, 0), 20) * 1.5, 0, 1) + .25 * np.clip(cv2.GaussianBlur(a, (0, 0), 6) * 1.2, 0, 1) + .42 * np.clip(a, 0, 1); w = np.clip((.5 - q) / .20, 0, 1); return np.clip(a, 0, 1) * w * w * (3 - 2 * w)
def look(a, x, y): n = a.shape[0]; return cv2.remap(a, (x % n).astype(F4), (y % n).astype(F4), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
def star(seed, n=512):   # спалах спереду: гаряче ядро, рвані язики на всі боки
    r = np.random.default_rng(seed); y, x = np.mgrid[0:n, 0:n].astype(F4) / (n / 2) - 1; w1, w2 = fbm(n, 5, r, 5, .55) * .055, fbm(n, 5, r, 5, .55) * .055; q0 = np.hypot(x, y); x, y = x + w1 * (.4 + q0), y + w2 * (.4 + q0); q = np.hypot(x, y) + 1e-4; t = np.arctan2(y, x); J = np.zeros((n, n), F4); K = 6
    for k in range(K): a = k / K * 6.283 + r.uniform(-.32, .32); l, wd = r.uniform(.24, .46), r.uniform(.15, .26); d = np.angle(np.exp(1j * (t - a))); J = np.maximum(J, np.exp(-(d / (wd * (1 + .5 * q))) ** 2) * np.exp(-(q / l) ** 1.5))
    nn = fbm(n, 9, r, 5, .6); st = look(nn, (t / 6.283 + .5) * n * 1.0, np.log(q + .05) * n * .16 + n); f = np.exp(-(q / .23) ** 1.6) * 1.05 + J * .95; f = f * np.clip(.80 + .36 * st + .22 * nn, .08, 2) - .055 * (1 + .6 * nn); return np.clip(f, 0, 1.2)
def tongue(seed, n=512, half=.20, fan=0., ln=.80):   # язик полум'я вправо від точки (.12, .5)
    r = np.random.default_rng(seed); y, x = np.mgrid[0:n, 0:n].astype(F4) / n; x = (x - .12) / ln; y = y - .5; wx, wy = fbm(n, 5, r, 5, .55), fbm(n, 5, r, 5, .55); g = np.clip(x, 0, 1); y = y + wy * .030 * (.15 + g * 1.5); x = x + wx * .045 * (.2 + g); g = np.clip(x, 0, 1); w = .018 + half * g ** .62 * np.clip(1.06 - g, 0, 1) ** .42; base = np.exp(-np.abs(y / w) ** 2.4)
    if fan: a = np.arctan2(y, np.clip(x, 1e-3, 9) * ln); base = np.maximum.reduce([np.exp(-((a - k) / .085) ** 2) * (1 - .35 * abs(k) / fan) for k in (-fan, -fan * .35, fan * .3, fan)]) * ss_(0, .06, x)
    nn = fbm(n, 6, r, 5, .6); st = look(nn, x * n * .55, y * n * 2.4 + n); f = base * (1 - g) ** 1.1 * np.clip(.86 + .42 * st, .05, 2) * ss_(-.03, .03, x) * 1.35 + np.exp(-((x * ln / .05) ** 2 + (y / .035) ** 2)); return np.clip(f - .03, 0, 1.2)
def ss_(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def edge(a, n, m=.10): q = np.maximum(np.abs(np.arange(n) - n / 2 + .5) / (n / 2), 0); w = np.clip((1 - q) / m, 0, 1); w = w * w * (3 - 2 * w); return a * w[None] * w[:, None]

if __name__ == '__main__':
    out = sys.argv[1]; t0 = time.time(); n = 512; C = np.zeros((512, 1024), F4); dn = lambda a: cv2.resize(a, (256, 256), interpolation=cv2.INTER_AREA)
    for i in range(4): C[:256, i * 256:i * 256 + 256] = dn(puff(11 + i * 7)); print('дим', i, '%.0f с' % (time.time() - t0), flush=True)
    C[256:, :256] = dn(edge(star(21), n)); C[256:, 256:512] = dn(edge(tongue(33), n)); C[256:, 512:768] = dn(edge(tongue(47, half=.10, fan=.42, ln=.74), n))
    y, x = np.mgrid[0:256, 0:256] / 128 - 1 + 1 / 256; q = np.hypot(x, y); C[256:, 768:] = np.clip(1 - q, 0, 1) ** 2.4
    Image.fromarray((np.clip(C, 0, 1) * 255 + .5).astype(np.uint8)).convert('RGB').save(out + '/fx.webp', quality=66, method=6); print('fx.webp', os.path.getsize(out + '/fx.webp'), 'Б, %.0f с' % (time.time() - t0))
    if '--view' in sys.argv: Image.fromarray((np.clip(C, 0, 1) * 255).astype(np.uint8)).save(out + '/fx_view.png')
