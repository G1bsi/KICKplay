"""tools/br3_tex_fx.py — картинка ефектів бою public/br3/tex/fx.webp (і fx-lite.webp для телефонів). Усе власне: тривимірна рідина на numpy, викид ґрунту, трісканий тиньк, кров — нічого не завантажується.

  python tools/br3_tex_fx.py puff 0|1        клуб диму/пилу: рідина 160³, 8 кадрів життя, світло з боків, вектори руху    (≈ 2 хв кожен, можна поруч)
  python tools/br3_tex_fx.py cells           з рідини — готові клітинки клубів                                          (≈ 15 с)
  python tools/br3_tex_fx.py flash           розжарений газ біля дула: 4 форми спереду, 3 збоку                          (≈ 5 с)
  python tools/br3_tex_fx.py burst           викид ґрунту від удару в землю, збоку: 2 миті                               (≈ 20 с)
  python tools/br3_tex_fx.py marks           сліди: тиньк, бетон, дерево, метал, земля, солома, вирва, кров              (≈ 10 с)
  python tools/br3_tex_fx.py pack [якість]   зібрати все в один аркуш, надрукувати розкладку й вагу                       (≈ 3 с)
Проміжні дані — у теці BR3_WORK (типово <тимчасова>/br3fx). Потрібні numpy і Pillow. Зерна сталі: той самий виклик дає ту саму картинку.

Аркуш сірий (WebP зберігає колір удвічі грубіше, тож колір лише марнував би байти), канали лежать окремими клітинками; render/fx.js на старті збирає з них текстури.
  клуб і викид, 4 клітинки: X — світло справа мінус зліва, Y — згори мінус знизу, S — середнє з боків, A — густина (1 − exp(−τ))
  вектори руху, 2 клітинки: куди зсувається кожна точка кадру до наступного (частка картки)
  слід, 2 клітинки: H — рельєф (.5 — поверхня), M — множник кольору поверхні (.5 — без змін)"""
import sys, os, json, math, tempfile, time
import numpy as np
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
WORK = os.environ.get('BR3_WORK') or os.path.join(tempfile.gettempdir(), 'br3fx'); os.makedirs(WORK, exist_ok=True)
TH = 12; EX = ThreadPoolExecutor(TH)


def chunks(n, f):
    s = np.linspace(0, n, TH + 1).astype(int); list(EX.map(lambda i: f(s[i], s[i + 1]), range(TH)))


# ───────────────────────── рідина ─────────────────────────
class Fluid:
    """Нестислива рідина в кубі N³ (періодична, проєкція через FFT). u — швидкість (клітинок за крок), f — поля, що пливуть разом."""

    def __init__(self, N):
        self.N = N; self.u = np.zeros((3, N, N, N), np.float32); self.g = np.mgrid[0:N, 0:N, 0:N].astype(np.float32)   # вісь 0 = x, 1 = y (угору), 2 = z (до камери)
        k = np.fft.fftfreq(N).astype(np.float32) * 2 * np.pi; kz = np.fft.rfftfreq(N).astype(np.float32) * 2 * np.pi; self.k = [k[:, None, None], k[None, :, None], kz[None, None, :]]
        self.k2 = self.k[0] ** 2 + self.k[1] ** 2 + self.k[2] ** 2; self.ik2 = 1 / np.where(self.k2 > 0, self.k2, 1)

    def sample(self, F, P, mm=False):
        """трилінійна вибірка полів F (m, N, N, N) у точках P (3, N, N, N); mm — ще й межі восьми сусідів"""
        N = self.N; OFS = (0, 1, N, N + 1, N * N, N * N + 1, N * N + N, N * N + N + 1); m = F.shape[0]; out = np.empty_like(F); lo = np.empty_like(F) if mm else None; hi = np.empty_like(F) if mm else None; flat = F.reshape(m, -1)

        def run(a, b):
            p = np.clip(P[:, a:b], 0, N - 1.001); i = p.astype(np.int32); w = p - i; base = i[0].astype(np.intp); base *= N; base += i[1]; base *= N; base += i[2]; w0, w1, w2 = w; ix = base.copy(); c = [None] * 8
            for q in range(m):
                f = flat[q]
                for e, d in enumerate(OFS): np.add(base, d, out=ix); c[e] = np.take(f, ix, mode='clip')      # take(mode='clip') відпускає GIL — потоки працюють справді паралельно
                if mm:
                    l = np.minimum(c[0], c[1]); h = np.maximum(c[0], c[1])
                    for e in range(2, 8): np.minimum(l, c[e], out=l); np.maximum(h, c[e], out=h)
                    lo[q, a:b] = l; hi[q, a:b] = h
                for A, B in ((0, 1), (2, 3), (4, 5), (6, 7)): c[B] -= c[A]; c[B] *= w2; c[A] += c[B]
                for A, B in ((0, 2), (4, 6)): c[B] -= c[A]; c[B] *= w1; c[A] += c[B]
                c[4] -= c[0]; c[4] *= w0; c[0] += c[4]; out[q, a:b] = c[0]
        chunks(N, run); return (out, lo, hi) if mm else out

    def advect(self, F, dt=1.0):
        """МакКормак з обмеженням: тонкі пасма не розпливаються"""
        u = self.u; mid = self.sample(u, self.g - .5 * dt * u); back = self.g - dt * mid; A, lo, hi = self.sample(F, back, True); B = self.sample(A, self.g + dt * mid); return np.clip(A + .5 * (F - B), lo, hi)

    def project(self, div=None, visc=0.0):
        """лишає тільки нестисливу частину; div — заданий розпір (газ, що розширюється)"""
        U = list(EX.map(lambda i: np.fft.rfftn(self.u[i]), range(3))); K = self.k; d = (K[0] * U[0] + K[1] * U[1] + K[2] * U[2]) * self.ik2
        if div is not None: d = d + 1j * np.fft.rfftn(div) * self.ik2   # ∇·u = div  →  добавка −i k div / k²
        damp = np.exp(-visc * self.k2 ** 2) if visc else 1.0; self.u = np.stack(list(EX.map(lambda i: np.fft.irfftn((U[i] - K[i] * d) * damp, s=(self.N,) * 3, axes=(0, 1, 2)).astype(np.float32), range(3))))

    def curl(self):
        u = self.u; d = lambda f, a: (np.roll(f, -1, a) - np.roll(f, 1, a)) * .5; return np.stack([d(u[2], 1) - d(u[1], 2), d(u[0], 2) - d(u[2], 0), d(u[1], 0) - d(u[0], 1)])

    def confine(self, eps):
        """підживлення вихорів, які з'їдає сітка"""
        w = self.curl(); m = np.sqrt((w ** 2).sum(0)); d = lambda f, a: (np.roll(f, -1, a) - np.roll(f, 1, a)) * .5; n = np.stack([d(m, 0), d(m, 1), d(m, 2)]); n /= np.sqrt((n ** 2).sum(0)) + 1e-5
        self.u += eps * np.stack([n[1] * w[2] - n[2] * w[1], n[2] * w[0] - n[0] * w[2], n[0] * w[1] - n[1] * w[0]])


def noise3(N, rng, k0, k1, slope):
    """випадкове поле зі спектром k^slope у смузі k0…k1 хвиль на куб, −1…1 (σ = 1)"""
    F = np.fft.rfftn(rng.standard_normal((N, N, N)).astype(np.float32)); k = np.fft.fftfreq(N) * N; kz = np.fft.rfftfreq(N) * N; r = np.sqrt(k[:, None, None] ** 2 + k[None, :, None] ** 2 + kz[None, None, :] ** 2)
    r[0, 0, 0] = 1; F *= r ** slope * (r >= k0) * np.exp(-(r / k1) ** 4); f = np.fft.irfftn(F, s=(N,) * 3, axes=(0, 1, 2)).astype(np.float32); return (f - f.mean()) / f.std()


# ───────────────────────── світло крізь об'єм ─────────────────────────
def shade(d, sig):
    """d — густина (x, y, z), камера дивиться з +z. Повертає густину вздовж погляду (τ) і світло з шести боків: +x, −x, +y, −y, +z (з боку камери), −z"""
    def trans(t): return .62 * np.exp(-t) + .27 * np.exp(-.32 * t) + .11 * np.exp(-.10 * t)     # одне розсіяння + наближення багатьох
    s = d * sig; w = np.empty_like(s); cz = np.cumsum(s[:, :, ::-1], 2)[:, :, ::-1]; front = cz - s * .5; w = np.exp(-(cz - s)) * (1 - np.exp(-s)); W = w.sum(2) + 1e-6; L = []
    for ax, sg in ((0, 1), (0, -1), (1, 1), (1, -1), (2, 1), (2, -1)):
        if ax == 2 and sg == 1: t = front
        else:
            c = np.cumsum(s, ax) if sg < 0 else np.flip(np.cumsum(np.flip(s, ax), ax), ax); t = c - s * .5
        L.append((w * trans(t)).sum(2) / W)
    return cz[:, :, 0], L


def resize(a, n):
    """усереднення до n×n через площі (a — квадрат, довільний розмір)"""
    from PIL import Image
    return np.asarray(Image.fromarray(a.astype(np.float32)).resize((n, n), Image.BOX if a.shape[0] % n == 0 else Image.LANCZOS), np.float32)


def window(a, c, r, n):
    """вирізати квадрат із центром c (клітинки) і пів стороною r та привести до n×n (білінійно, з усередненням 3×3)"""
    k = 3; q = (np.arange(n * k) + .5) / (n * k) * 2 - 1; X = np.clip(c[0] + q * r, 0, a.shape[0] - 1.001); Y = np.clip(c[1] + q * r, 0, a.shape[1] - 1.001); i = X.astype(int); j = Y.astype(int); u = (X - i)[:, None]; v = (Y - j)[None, :]
    g = lambda p, q2: a[np.ix_(p, q2)]; b = (g(i, j) * (1 - v) + g(i, j + 1) * v) * (1 - u) + (g(i + 1, j) * (1 - v) + g(i + 1, j + 1) * v) * u; return b.reshape(n, k, n, k).mean((1, 3)).astype(np.float32)


# ───────────────────────── 1. клуб диму ─────────────────────────
SEEDS = (5, 8); FR = 8


def puff(v, N=160):
    t0 = time.time(); R = np.random.default_rng(SEEDS[v]); F = Fluid(N); g = F.g - (N - 1) / 2; r = np.sqrt((g ** 2).sum(0)); K = N / 128
    edge = np.clip((N / 2 - np.abs(g).max(0)) / (.10 * N), 0, 1); n0 = noise3(N, R, 1.5, 9, -1.8); n1 = noise3(N, R, 5, 44, -1.4); r0 = .118 * N; e = r + n0 * .040 * N; d = np.clip((r0 - e) / (.032 * N), 0, 1) * np.clip(1 + .35 * n1, .15, 2)
    F.u = np.stack([noise3(N, R, 1.6, 24, -2.6) for _ in range(3)]); F.u = F.curl(); F.u *= np.exp(-(r / (.25 * N)) ** 4); F.u *= 1.75 * K / np.sqrt((F.u ** 2).sum(0))[r < r0].mean(); F.project()
    at = np.array([3, 9, 16, 25, 36, 49, 64, 82]); keep = []; last = 0; acc = np.zeros_like(F.u)
    for step in range(1, at[-1] + 1):
        q = F.advect(np.concatenate([F.u, d[None]])); F.u = q[:3] * edge * (.997 if step > 40 else 1); d = q[3] * edge; s = .15 * math.exp(-step / 6) * np.clip(d, 0, 1); d *= np.exp(-s * .8)          # газ ще розпирає — густина падає
        d = np.maximum(d - .0008 - .0016 * (step / 90), 0) * .9975; F.u[1] += .013 * K * np.clip(d, 0, 1.2); F.confine(.20 * math.exp(-step / 40)); F.project(s - s.mean(), .014); acc += F.u              # тонке випаровується першим
        if step in at:
            m = d.sum(); c = [float((g[i] * d).sum() / m) for i in range(3)]; rr = math.sqrt((((g[0] - c[0]) ** 2 + (g[1] - c[1]) ** 2) * d).sum() / m); keep.append((d.copy(), acc.astype(np.float16), c, rr)); last = step; acc = np.zeros_like(F.u)
            print(step, 'маса %.0f' % (m / K ** 3), 'радіус %.1f' % (rr / K), 'max %.2f' % d.max(), '%.0f c' % (time.time() - t0), flush=True)
    np.savez(os.path.join(WORK, 'puff%d.npz' % v), d=np.stack([k[0] for k in keep]).astype(np.float16), v=np.stack([k[1] for k in keep]), c=np.array([k[2] for k in keep]), r=np.array([k[3] for k in keep]), at=at)


def fade(n, p=.10):
    """край клітинки завжди порожній"""
    q = np.abs((np.arange(n) + .5) / n * 2 - 1); f = np.clip((1 - q) / p, 0, 1); f = f * f * (3 - 2 * f); return f[:, None] * f[None, :]


def lit4(d, sig, ce, R, n):
    """густина → (X, Y, S, A) клітинка n×n; масив [x, y]"""
    tau, L = shade(d, sig); W = [window(L[i] * np.minimum(tau, 1), ce, R, n) / (window(np.minimum(tau, 1), ce, R, n) + 1e-4) for i in range(4)]; t = window(tau, ce, R, n) * fade(n)
    X, Y, S = (W[0] - W[1]) * .5 + .5, (W[2] - W[3]) * .5 + .5, (W[0] + W[1] + W[2] + W[3]) * .25; a = np.clip(t / .06, 0, 1)
    def fill(c, base):      # де диму нема — рівне тло: стиснення не марнує байтів, а краї не тягнуть чужого кольору
        k = blur(a, 5); return c * a + (1 - a) * (blur(c * a, 5) / (k + .02) * np.clip(k * 3, 0, 1) + base * (1 - np.clip(k * 3, 0, 1)))
    return fill(X, .5), fill(Y, .5), fill(S, .6), 1 - np.exp(-t)


def blur(a, r):
    from PIL import Image, ImageFilter
    lo, hi = float(a.min()), float(a.max()); k = max(hi - lo, 1e-6); f = np.fft.rfft2(np.pad(a, r * 3, mode='edge')); y = np.fft.fftfreq(a.shape[0] + r * 6); x = np.fft.rfftfreq(a.shape[1] + r * 6); G = np.exp(-2 * (math.pi * r * .5) ** 2 * (y[:, None] ** 2 + x[None, :] ** 2)); b = np.fft.irfft2(f * G, s=(a.shape[0] + r * 6, a.shape[1] + r * 6)); return np.clip(b[r * 3:-r * 3, r * 3:-r * 3], lo, hi).astype(np.float32)


def cells(n=128, m=32):
    out = {}
    for v in range(2):
        q = np.load(os.path.join(WORK, 'puff%d.npz' % v)); D = q['d']; V = q['v']; C = q['c']; Rr = q['r']; N = D.shape[1]; h = (N - 1) / 2; sig = .36 * 96 / N * 1.15; R = [float(x) * 2.35 for x in Rr]; ax = np.arange(N) - h
        for i in range(FR):
            d = D[i].astype(np.float32); ce = (C[i][0] + h, C[i][1] + h); 
            for k, c in zip('XYSA', lit4(d, sig * (1 + .22 * i), ce, R[i], n)): out['p%d%d%s' % (v, i, k)] = c
            if i < FR - 1:
                u = V[i + 1].astype(np.float32); w = d.sum(2) + 1e-3; mv = []
                for a, xx in ((0, ax[:, None]), (1, ax[None, :])): D1 = blur((d * u[a]).sum(2) / w * np.clip(w / .5, 0, 1), 6); mv.append(((xx + D1 - C[i + 1][a]) / R[i + 1] - (xx - C[i][a]) / R[i]) * np.clip(w / .5, 0, 1))
                for k, c in zip('UV', mv): out['m%d%d%s' % (v, i, k)] = window(blur(c, 5), ce, R[i], m) * fade(m, .15)
        print('клуб', v, 'радіуси', [round(x / N, 3) for x in R], 'зсув ±%.3f' % max(np.abs(c).max() for k, c in out.items() if k[0] == 'm'), flush=True)
    np.savez(os.path.join(WORK, 'cells.npz'), **out)


# ───────────────────────── 2. газ біля дула ─────────────────────────
def noise2(n, rng, k0, k1, slope):
    F = np.fft.rfft2(rng.standard_normal((n, n)).astype(np.float32)); k = np.fft.fftfreq(n) * n; kx = np.fft.rfftfreq(n) * n; r = np.sqrt(k[:, None] ** 2 + kx[None, :] ** 2); r[0, 0] = 1; f = np.fft.irfft2(F * r ** slope * (r >= k0) * np.exp(-(r / k1) ** 4), s=(n, n)); return ((f - f.mean()) / f.std()).astype(np.float32)


def samp(a, x, y):
    n = a.shape[0]; x = np.clip(x, 0, n - 1.001); y = np.clip(y, 0, n - 1.001); i = x.astype(int); j = y.astype(int); u = x - i; v = y - j; return (a[i, j] * (1 - v) + a[i, j + 1] * v) * (1 - u) + (a[i + 1, j] * (1 - v) + a[i + 1, j + 1] * v) * u


def stir(a, rng, amp, steps, k0=2, k1=26, slope=-2.4, out=0.0, c=None):
    """перемішує картинку a вихровим полем: краї стають рваними, як у живого газу. out — розліт від центра c (0…1)"""
    n = a.shape[0]; p = noise2(n, rng, k0, k1, slope); ux = (np.roll(p, -1, 1) - np.roll(p, 1, 1)); uy = -(np.roll(p, -1, 0) - np.roll(p, 1, 0)); k = amp * n / 256 / np.sqrt((ux ** 2 + uy ** 2).mean()); X, Y = np.mgrid[0:n, 0:n].astype(np.float32); x, y = X.copy(), Y.copy(); c = c or (.5, .5)
    for _ in range(steps): vx = samp(ux, x, y) * k + (x - c[0] * n) * out; vy = samp(uy, x, y) * k + (y - c[1] * n) * out; x -= vx; y -= vy
    return samp(a, x, y)


def streaks(rng, n, ka, kr, slope=-.8):
    """смугастий шум (кут × відстань): газ летить від дула, тож усі нитки витягнуті вздовж польоту"""
    a = rng.standard_normal((n, n)).astype(np.float32); F = np.fft.rfft2(a); y = np.fft.fftfreq(n)[:, None] * n; x = np.fft.rfftfreq(n)[None, :] * n; F *= np.maximum(np.abs(y), 1) ** slope * np.exp(-(y / ka) ** 2 - (x / kr) ** 2) * (np.abs(y) > .5); f = np.fft.irfft2(F, s=(n, n)); return ((f - f.mean()) / f.std()).astype(np.float32)


def flash(n=128):
    out = {}; M = 384; X, Y = (np.mgrid[0:M, 0:M].astype(np.float32) + .5) / M * 2 - 1; wrap = lambda a: np.angle(np.exp(1j * a))
    def pol(P, th, r): return samp(P, (th / (2 * np.pi) % 1) * (M - 2), np.clip(r, 0, 1) * (M - 2))
    # спереду: язики з прорізів гасника — різної довжини, нерівні; форма 3 — коротка куля без гасника
    for v, (lobes, wide, core) in enumerate((((( .3, .98), (1.62, .60), (2.75, .82), (4.05, .74), (5.35, .50)), .20, .15), (((.9, .72), (2.95, .96), (4.95, .58)), .27, .17), (((.1, .46), (1.05, .92), (2.15, .42), (3.3, .78), (4.25, .52), (5.5, .88)), .16, .13), (((.6, .42), (2.4, .54), (4.4, .46)), .62, .24))):
        R = np.random.default_rng(40 + v); w = [noise2(M, R, 1.5, 7, -2.0) * .055 + noise2(M, R, 6, 26, -1.8) * .016 for _ in range(2)]; x, y = X + w[0] * np.clip(np.hypot(X, Y) * 2, 0, 1), Y + w[1] * np.clip(np.hypot(X, Y) * 2, 0, 1); r = np.hypot(x, y) + 1e-6; th = np.arctan2(y, x)
        S1 = pol(streaks(R, M, 60, 5), th, r); f = np.exp(-(r / core) ** 2) * 1.5 + np.exp(-(r / (core * 2.4)) ** 2) * .30
        for a, l in lobes:
            q = wrap(th - a); wd = wide * (1.25 - .55 * np.clip(r / l, 0, 1)); k = np.clip(r / l, 0, 1.2); body = np.exp(-(q / wd) ** 2) * np.clip(1 - k ** 1.7, 0, 1) ** 1.3 * (.40 + .60 * np.exp(-((k - .42) / .26) ** 2)); f += body * R.uniform(.75, 1.1)
        f *= np.clip(1 + .42 * S1 * np.clip(r / .25, 0, 1), .12, 2.0); f = np.maximum(f - .05 * np.clip(r, 0, 1), 0); out['f%d' % v] = np.sqrt(np.clip(blur(f, 2) / 1.5, 0, 1)) * fade(M, .12)
    # збоку: дуло зліва (x = −.86), газ летить праворуч: яскрава цівка, темніший проміжок, друга рвана куля; короткі бічні язики
    for v, (l1, l2, w2) in enumerate(((.40, .86, .17), (.26, .58, .20), (.60, 1.22, .13))):
        R = np.random.default_rng(60 + v); w = [noise2(M, R, 1.5, 7, -2.0) * .05 + noise2(M, R, 6, 28, -1.8) * .017 for _ in range(2)]; k = np.clip((X + .86) * 2.2, 0, 1); x = X + .86 + w[0] * k; y = Y + w[1] * k; r = np.hypot(x, y) + 1e-6; th = np.arctan2(y, x); S1 = pol(streaks(R, M, 90, 5), th * 2.2, r * .55); up = np.clip(x / .025, 0, 1)
        f = np.exp(-(y / (.030 + .19 * np.clip(x, 0, 2))) ** 2) * up * np.exp(-(x / l1) ** 2) * 1.4 + np.exp(-((x - l2 * .80) / (l2 * .36)) ** 2 - (y / (w2 * (.7 + .5 * np.clip(x / l2, 0, 1.4)))) ** 2) * .75 * np.clip(x / .1, 0, 1)
        for sg in (-1, 1): a = sg * R.uniform(.55, .95); q = wrap(th - a); f += np.exp(-(q / .20) ** 2) * up * np.exp(-(r / R.uniform(.20, .34)) ** 2) * .55
        f *= np.clip(1 + .45 * S1 * np.clip(r / .2, 0, 1), .10, 2.0); f = np.maximum(f - .05 * np.clip(x, 0, 1), 0); out['f%d' % (4 + v)] = np.sqrt(np.clip(blur(f, 2) / 1.45, 0, 1)) * np.clip((X + .93) / .06, 0, 1) * fade(M, .07)
    np.savez(os.path.join(WORK, 'flash.npz'), **{k: resize(a, n) for k, a in out.items()})


# ───────────────────────── 3. викид ґрунту ─────────────────────────
def burst(n=192, N=168):
    out = {}; rng = np.random.default_rng(77); J = 95; az = rng.uniform(0, 2 * np.pi, J); po = np.abs(rng.normal(.0, .52, J)).clip(.02, 1.25); sp = rng.lognormal(0, .33, J) * (1.15 - .38 * po); th = rng.uniform(.6, 1.5, J); sh = noise3(N, rng, 3, 60, -1.25); big = noise3(N, rng, 1.5, 10, -1.7)
    for f, (T, vel, drop, wid, dens) in enumerate(((1.0, .55, .035, .0125, .8), (1.0, .64, .110, .021, .40))):
        d = np.zeros((N, N, N), np.float32); base = .045 * N; wob = np.random.default_rng(5)
        for j in range(J):
            di = np.array([math.sin(po[j]) * math.cos(az[j]), math.cos(po[j]), math.sin(po[j]) * math.sin(az[j])]); wv = wob.normal(0, 1, (6, 3)); m = 74
            for k in range(m):
                s = (k + wob.random()) / m; L = vel * sp[j] * s * N; p = di * L; p[1] -= drop * N * (.4 + s * .6); side = (wv[int(s * 5)] * (1 - s * 5 % 1) + wv[min(5, int(s * 5) + 1)] * (s * 5 % 1)) * .012 * N * s * (1 + 2.5 * f); p = p + side; p[0] += N / 2; p[1] += base; p[2] += N / 2
                rr = wid * N * th[j] * (.55 + 1.7 * s) * (1 + .4 * wob.random()); a = dens * (1.25 - s) * (.35 + .9 * wob.random()) / (rr / (wid * N)) ** 1.1
                if p[1] < -rr: continue
                h = int(rr * 2.2) + 1; i0 = [int(round(c)) for c in p]; lo = [max(0, c - h) for c in i0]; hi = [min(N, c + h + 1) for c in i0]
                if any(l >= b for l, b in zip(lo, hi)): continue
                g = [np.exp(-((np.arange(l, b) - c) / rr) ** 2).astype(np.float32) for l, b, c in zip(lo, hi, p)]; d[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]] += a * g[0][:, None, None] * g[1][None, :, None] * g[2][None, None, :]
        g = np.mgrid[0:N, 0:N, 0:N].astype(np.float32); x = (g[0] - N / 2) / N; y = (g[1] - base) / N; z = (g[2] - N / 2) / N; rad = np.sqrt(x * x + z * z); low = np.exp(-(rad / (.13 + .11 * f)) ** 2 - (np.clip(y, 0, 9) / (.10 + .10 * f)) ** 2) * (.9 - .45 * f); d += low
        d *= np.clip(.75 + .75 * sh + .35 * big, 0, 3.2); d *= np.clip((g[1] - .012 * N) / (.03 * N), 0, 1) * np.clip((1.04 - y) / .22, 0, 1) * np.clip((.50 - np.maximum(np.abs(x), np.abs(z))) / .10, 0, 1); d = np.maximum(d - .035, 0)
        for k, c in zip('XYSA', lit4(d, .17 if f == 0 else .15, (N / 2, N / 2), N / 2, n)): out['b%d%s' % (f, k)] = c
        print('викид', f, 'густина', round(float(d.max()), 2), flush=True)
    np.savez(os.path.join(WORK, 'burst.npz'), **out)


# ───────────────────────── 4. сліди на поверхнях ─────────────────────────
def grid(n):
    X, Y = (np.mgrid[0:n, 0:n].astype(np.float32) + .5) / n * 2 - 1; return X, Y, np.hypot(X, Y), np.arctan2(Y, X)


def voro(X, Y, P):
    """номер найближчої точки, відстань до неї й до межі клітинки"""
    d = (X[..., None] - P[:, 0]) ** 2 + (Y[..., None] - P[:, 1]) ** 2; o = np.argpartition(d, 1, -1)[..., :2]; a = np.take_along_axis(d, o, -1); sw = a[..., 0] > a[..., 1]; i = np.where(sw, o[..., 1], o[..., 0]); j = np.where(sw, o[..., 0], o[..., 1]); d1 = np.sqrt(np.minimum(a[..., 0], a[..., 1])); d2 = np.sqrt(np.maximum(a[..., 0], a[..., 1])); L = np.hypot(P[i, 0] - P[j, 0], P[i, 1] - P[j, 1]) + 1e-6
    return i, d1, (d2 ** 2 - d1 ** 2) / (2 * L)


def chipped(n, rng, r0, spread, cellsN=90, warp=.03):
    """маска вибитого шматка з ламаними краями: клітинки Вороного, що ближчі за свій випадковий радіус; повертає маску й відстань до краю клітинок"""
    X, Y, r, th = grid(n); w = [noise2(n, rng, 2, 16, -2) * warp for _ in range(2)]; a = rng.uniform(0, 2 * np.pi, cellsN); q = rng.uniform(0, 1, cellsN) ** .7 * (r0 + spread) * 1.7; P = np.stack([np.cos(a) * q, np.sin(a) * q], 1).astype(np.float32); P[0] = 0
    lob = r0 * (1 + .28 * np.cos(a * 2 + rng.uniform(0, 6)) + .2 * np.cos(a * 3 + rng.uniform(0, 6))); on = np.hypot(P[:, 0], P[:, 1]) < lob + rng.uniform(-1, 1, cellsN) * spread; i, d1, e = voro(X + w[0], Y + w[1], P); return on[i].astype(np.float32), e, i


def cracks(n, rng, k, l0, l1, wd=.012):
    X, Y, r, th = grid(n); c = np.zeros((n, n), np.float32)
    for _ in range(k):
        a = rng.uniform(0, 2 * np.pi); L = rng.uniform(l0, l1); p = np.zeros(2); s = np.linspace(0, 1, 26); pts = []
        for t in s: a += rng.normal(0, .16); p = p + np.array([math.cos(a), math.sin(a)]) * L / 26; pts.append(p.copy())
        for t, q in zip(s, pts): c = np.maximum(c, np.exp(-(((X - q[0]) ** 2 + (Y - q[1]) ** 2) / (wd * (1.25 - t)) ** 2)) * (1 - t * .6))
    return c


def marks(n=128):
    out = {}; M = n * 3; X, Y, r, th = grid(M)
    def put(k, H, C, s=n, edge=.16): f = fade(M, edge); out[k + 'H'] = resize(np.clip(.5 + H * f, 0, 1), s); out[k + 'M'] = resize(np.clip(.5 + (C - 1) * .5 * f, 0, 1), s)
    S = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
    # тиньк: біла сколота чаша, глибше — сіра штукатурка й темна дірка
    for v in range(3):
        R = np.random.default_rng(100 + v); m, e, i = chipped(M, R, .42 + .07 * v, .16, 110); m2, e2, _ = chipped(M, R, .22, .07, 60); hole = 1 - S(.05, .105, r + noise2(M, R, 3, 14, -1.5) * .012); fine = noise2(M, R, 12, 90, -.9); big = noise2(M, R, 3, 14, -1.6); rnd = R.uniform(-1, 1, 400)[i]; ms = blur(m, 2); cr = cracks(M, R, 4 + v, .55, .95)
        H = -.13 * ms * (1 + .25 * rnd + .12 * big) - .20 * blur(m2, 3) - .17 * hole - .05 * cr + .015 * fine * ms; rim = np.clip(blur(m, 4) - ms, 0, 1); dust = np.exp(-(r / .62) ** 2) * (1 - ms) * .22
        C = 1 + ms * (.10 + .10 * rnd * .5 + .06 * fine) - blur(m2, 2) * (.42 + .10 * big) - hole * .75 - cr * .45 + dust + rim * .35; put('d%d' % v, H, C)
    # камінь і бетон: мілка світла вм'ятина з порошком
    for v in range(2):
        R = np.random.default_rng(120 + v); m, e, i = chipped(M, R, .33, .06, 190, .06); fine = noise2(M, R, 12, 100, -.8); big = noise2(M, R, 3, 14, -1.6); hole = 1 - S(.04, .13, r); ms = blur(m, 3); rnd = R.uniform(-1, 1, 400)[i]; sp = np.exp(-(r / .55) ** 2) * np.clip(.6 + .6 * noise2(M, R, 4, 40, -1.1), 0, 1.5)
        put('d%d' % (3 + v), -.12 * ms * (1 + .3 * rnd) - .12 * np.exp(-(r / .18) ** 2) - .10 * hole + .02 * fine * ms, 1 + ms * (.32 + .14 * fine + .12 * rnd) + sp * .22 * (1 - ms) - hole * .55 - np.exp(-(r / .15) ** 2) * .22)
    # дерево: волокна вздовж Y, свіжа світла деревина, довгі скалки
    for v in range(2):
        R = np.random.default_rng(140 + v); fx = noise2(M, R, 2, 120, -.6); k = np.fft.fftfreq(M)[None, :] * M; F = np.fft.fft2(fx) * np.exp(-(k / 5) ** 2); fib = np.real(np.fft.ifft2(F)).astype(np.float32); fib /= fib.std(); w = .16 + .05 * fib; L = .62 + .22 * fib; m = S(1.0, .72, np.sqrt((X / np.clip(w, .05, .4)) ** 2 + (Y / np.clip(L, .2, 1)) ** 2)); hole = S(1.0, .7, np.sqrt((X / .085) ** 2 + (Y / .125) ** 2) + .06 * fib); sp = S(1.0, .55, np.sqrt((X / .30) ** 2 + (Y / .85) ** 2)) * S(1.15, 1.7, fib)
        put('d%d' % (5 + v), -.10 * m * (1 + .5 * fib * .5) - .28 * hole + .10 * sp * (1 - m), 1 + m * (.55 + .22 * fib) + sp * .35 - hole * 1.25 - np.exp(-((r - .15) / .05) ** 2) * .25)
    # метал: рівна дірка, вивернутий блискучий край, обдерта фарба
    for v in range(2):
        R = np.random.default_rng(160 + v); m, e, i = chipped(M, R, .27, .07, 90, .02); hole = 1 - S(.105, .135, r * (1 + .05 * np.cos(th * 3 + v))); ring = np.exp(-((r - .165) / .035) ** 2); dent = np.exp(-(r / .36) ** 2); scr = np.clip(noise2(M, R, 8, 90, -.7) - 1.0, 0, 2) * np.exp(-(r / .5) ** 2)
        put('d%d' % (7 + v), -.16 * dent - .25 * hole + .10 * ring, 1 + blur(m, 1) * (.75 + .2 * noise2(M, R, 10, 90, -.7)) * (1 - hole) + ring * .35 - hole * 1.35 + scr * .3 - np.exp(-((r - .29) / .05) ** 2) * .15)
    # земля: темна свіжа ямка, ламані грудки довкола (клітинки Вороного з випадковою висотою, не кульки)
    def clods(R, X, Y, N, spread, s0, s1, p, core=.3):
        n = X.shape[0]; wx = noise2(n, R, 6, 50, -1.4) * .010; wy = noise2(n, R, 6, 50, -1.4) * .010; a = R.uniform(0, 2 * np.pi, N); q = R.uniform(0, 1, N) ** .62 * 1.05; P = np.stack([np.cos(a) * q, np.sin(a) * q], 1).astype(np.float32); i, d1, e = voro(X + wx, Y + wy, P); rs = R.uniform(s0, s1, N) * (1.3 - .75 * q); on = R.random(N) < np.exp(-(np.clip(q - core, 0, 2) / spread) ** 2) * p; tilt = R.normal(0, 1, (N, 2)); ed = np.minimum(e, np.clip(rs[i] - d1, 0, 1)); return (np.clip(ed / (rs[i] * .42), 0, 1) * (.75 + .25 * np.clip(((X - P[i, 0]) * tilt[i, 0] + (Y - P[i, 1]) * tilt[i, 1]) / rs[i], -1, 1)) * on[i] * np.clip(rs[i] / s1 * 1.3, .3, 1)).astype(np.float32), R.uniform(-1, 1, N)[i] * on[i]
    for v in range(2):
        R = np.random.default_rng(180 + v); big = noise2(M, R, 3, 18, -1.5); fine = noise2(M, R, 12, 110, -.8); c1, t1 = clods(R, X, Y, 230, .36, .022, .085, .95, .25); pit = np.exp(-((r + .06 * big) / .22) ** 2); soil = np.clip(np.exp(-((r + .13 * big) / .47) ** 2) * 1.5 - .12, 0, 1)
        put('d%d' % (9 + v), -.26 * pit + .20 * c1 + .030 * fine * soil + .05 * np.exp(-((r - .32) / .12) ** 2) * (1 + .6 * big), 1 - soil * (.46 + .07 * fine + .06 * big) - np.clip(c1 * 3, 0, 1) * (1 - soil) * (.34 + .1 * t1) + c1 * soil * .12 - pit * .26)
    # солома: темна діра в стеблах
    R = np.random.default_rng(200); ln = np.zeros((M, M), np.float32); hs = np.zeros((M, M), np.float32)
    for _ in range(130):
        a = R.uniform(0, np.pi); c = R.normal(0, .42, 2); L = R.uniform(.15, .42); dx, dy = math.cos(a), math.sin(a); u = (X - c[0]) * dx + (Y - c[1]) * dy; q = -(X - c[0]) * dy + (Y - c[1]) * dx; s = np.clip(1 - (np.abs(u) / L) ** 8, 0, 1) * np.clip(1 - (q / .014) ** 2, 0, 1); k = s > hs * .9; ln = np.where(k & (s > .05), s * R.uniform(.4, 1.5), ln); hs = np.maximum(hs, s)
    pit = np.exp(-(r / .26) ** 2); al = np.clip(np.exp(-(r / .5) ** 2) * 1.5, 0, 1); put('d11', -.26 * pit + .10 * hs * al, 1 - pit * .75 + (ln - .55) * .42 * al)
    # вирва від гранати: чорна середина, м'які промені кіптяви, викинута земля
    n2 = n * 2; M2 = n2 * 2; X, Y, r, th = grid(M2); R = np.random.default_rng(220); big = noise2(M2, R, 2, 14, -1.7); mid = noise2(M2, R, 6, 50, -1.4); fine = noise2(M2, R, 14, 150, -.9); P = streaks(R, 512, 26, 3, -.9); P2 = streaks(R, 512, 90, 6, -.6); u = (th / (2 * np.pi) % 1) * 510; ry = samp(P, u, np.clip(r, 0, 1) * 510); rf = samp(P2, u, np.clip(r, 0, 1) * 510)
    R0 = .60 + .13 * ry + .06 * big; soot = np.clip(1 - S(R0 * .22, R0 * 1.35, r), 0, 1) ** 1.15 * np.clip(.95 + .10 * rf * np.clip(r / .3, 0, 1) + .10 * mid + .06 * fine, 0, 1.25); cl, t1 = clods(R, X, Y, 520, .30, .010, .050, .75, .28); bowl = np.exp(-((r + .03 * mid) / .19) ** 2); lip = np.exp(-((r - .29 - .03 * big) / .085) ** 2) * (1 + .4 * mid)
    fd = fade(M2, .16); far = np.clip(cl * 3, 0, 1) * (1 - np.clip(soot * 1.6, 0, 1)); out['d12H'] = resize(np.clip(.5 + (-.32 * bowl + .10 * lip + .17 * cl + .03 * fine * np.clip(soot * 2, 0, 1)) * fd, 0, 1), n2); out['d12M'] = resize(np.clip(.5 + (-np.clip(soot, 0, 1) * .80 - far * (.42 + .15 * t1) + cl * soot * .16 - bowl * .08) * .5 * fd, 0, 1), n2)
    # кров: дрібні темні краплі на стіні (0, 1), пляма на землі (2)
    X, Y, r, th = grid(M)
    for v in range(3):
        R = np.random.default_rng(240 + v); a = np.zeros((M, M), np.float32); K = (150, 105, 34)[v]; wx = noise2(M, R, 3, 30, -1.6) * .010; wy = noise2(M, R, 3, 30, -1.6) * .010
        for _ in range(K):
            t = R.uniform(0, 2 * np.pi); q = abs(R.normal(0, (.34, .42, .36)[v])); rr = R.lognormal(-3.9, .62) * (1, 1.15, 1.35)[v] * (1.2 - .6 * min(1, q)); cx, cy = q * math.cos(t), q * math.sin(t) * (1, .75, 1)[v]; e = 1 + R.random() * 1.6 * q; u = (X + wx - cx) * math.cos(t) + (Y + wy - cy) * math.sin(t); w = -(X + wx - cx) * math.sin(t) + (Y + wy - cy) * math.cos(t); a = np.maximum(a, np.clip(1.6 * (1 - np.sqrt((u / e) ** 2 + w ** 2) / rr), 0, 1))
        if v == 2: q = .30 + .10 * np.cos(th * 2 + .8) + .07 * np.cos(th * 3 + 2.1) + .035 * np.cos(th * 5 + 1.) + .030 * noise2(M, R, 3, 26, -1.7); a = np.maximum(a, S(.022, -.022, r - q) * (.86 + .14 * S(-.10, 0, r - q)))
        else:
            a = np.maximum(a, S(.17, .06, r + .045 * noise2(M, R, 2, 16, -1.6)) * .95)
            for _ in range(3 - v): x0 = R.normal(0, .09); L = R.uniform(.2, .55); a = np.maximum(a, S(.016, .006, np.abs(X - x0 - .01 * np.sin(Y * 9))) * S(-L, -L + .06, Y) * (Y < .02))
        out['g%d' % v] = resize(np.clip(blur(a, 1), 0, 1) * fade(M, .1), n)
    np.savez(os.path.join(WORK, 'marks.npz'), **out)


# ───────────────────────── 5. аркуш ─────────────────────────
def layout(n=128, m=32, b=192):
    """ім'я → (x, y, сторона) на аркуші 2048 завширшки. ТА САМА розкладка в render/fx.js (SHEET)"""
    L = {}; y = 0
    for c, k in enumerate('XYSA'):
        for v in range(2):
            for i in range(FR): L['p%d%d%s' % (v, i, k)] = ((v * FR + i) * n, y + c * n, n)
    y += 4 * n; x = 0
    for f in range(2):
        for k in 'XYSA': L['b%d%s' % (f, k)] = (x, y, b); x += b
    x = 8 * b; 
    for v in range(2):
        for c, k in enumerate('UV'):
            for i in range(FR - 1): L['m%d%d%s' % (v, i, k)] = (x + i * m, y + (v * 2 + c) * m, m)
    L['d12H'] = (0, y + b, 2 * n); L['d12M'] = (2 * n, y + b, 2 * n); y2 = y + b; q = [k for d in range(12) for k in ('d%dH' % d, 'd%dM' % d)] + ['f%d' % i for i in range(7)] + ['g%d' % i for i in range(3)]; i = 0
    for k in q:
        col = i % 12; row = i // 12; L[k] = (4 * n + col * n, y2 + row * n, n); i += 1
        if row >= 2: L[k] = ((i - 25) * n, y2 + 2 * n, n)
    return L, 2048, y2 + 3 * n


def pack(q=62):
    from PIL import Image
    C = {}
    for f in ('cells', 'flash', 'burst', 'marks'):
        z = np.load(os.path.join(WORK, f + '.npz')); C.update({k: z[k] for k in z.files})
    L, W, H = layout(); mv = max(np.abs(a).max() for k, a in C.items() if k[0] == 'm'); S = np.full((H, W), 128, np.float32)
    for k, (x, y, s) in L.items():
        a = C[k]; a = a / mv * .5 + .5 if k[0] == 'm' else a; bad = a.shape[0] != s; assert not bad, (k, a.shape, s); S[y:y + s, x:x + s] = np.clip(a.T[::-1], 0, 1) * 255      # масиви [x, y угору] → рядки картинки
    im = Image.fromarray(np.round(S).astype(np.uint8)); d = os.path.join(ROOT, 'public', 'br3', 'tex'); os.makedirs(d, exist_ok=True); im.save(os.path.join(WORK, 'sheet.png'))
    im.convert('RGB').save(os.path.join(d, 'fx.webp'), quality=q, method=6); lite = im.resize((W // 2, H // 2), Image.BOX); lite.convert('RGB').save(os.path.join(d, 'fx-lite.webp'), quality=q, method=6)
    for f in ('fx.webp', 'fx-lite.webp'): p = os.path.join(d, f); b = np.asarray(Image.open(p).convert('L'), np.float32); a = S if f == 'fx.webp' else np.asarray(lite, np.float32); print(f, b.shape[::-1], '%.1f КБ' % (os.path.getsize(p) / 1024), 'похибка %.2f' % np.sqrt(((a - b) ** 2).mean()))
    print('множник векторів руху MV = %.4f' % mv, '· розмір', W, H)


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a: print(__doc__); sys.exit(0)
    {'puff': lambda: puff(int(a[1])), 'cells': cells, 'flash': flash, 'burst': burst, 'marks': marks, 'pack': lambda: pack(int(a[1]) if len(a) > 1 else 62)}[a[0]]()
