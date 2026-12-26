# br3_tex_lib.py — інструменти «ліплення» матеріалів br3 (numpy + OpenCV, звичайний python): шум, зерна, тріщини, патьоки, фарба, що лущиться.
# Сам не запускається; користується blender/br3_tex_build.py. Усі карти періодичні (шви сходяться), розміри — у міліметрах, висоти — у метрах.
# Рядок 0 карти — верх стіни. Шум nz() має середнє 0 і відхилення 1: понад 1 — 16 % площі, понад 1.65 — 5 %, понад 2.3 — 1 %.
import numpy as np, cv2, math, os
from br3_scan import ss, lerp, lin, srgb, hexc
F4 = np.float32; MM_ = .001
def pad(a, p): return cv2.copyMakeBorder(a, p, p, p, p, cv2.BORDER_WRAP)
def gb(a, s):                                           # розмиття Гауса з повтором, s — сигма в пікселях
    a = np.asarray(a, F4)
    if s < .3: return a
    n = a.shape[0]
    if s > 24 and n >= 256 and n % 2 == 0: return up2(gb(cv2.resize(a, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA), s / 2))
    p = min(int(s * 3.2) + 2, n - 1); return cv2.GaussianBlur(pad(a, p), (0, 0), s)[p:-p, p:-p]
def up2(a): p = 4; return cv2.resize(pad(a, p), None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)[2 * p:-2 * p, 2 * p:-2 * p]
def warp(a, dx, dy, mode=cv2.INTER_LINEAR):             # узяти значення з точки (x + dx, y + dy), пікселі
    n = a.shape[0]; X = np.arange(n, dtype=F4)[None] + dx; Y = np.arange(n, dtype=F4)[:, None] + dy
    return cv2.remap(pad(np.asarray(a, F4), 4), np.broadcast_to(X % n, (n, n)).astype(F4) + 4, np.broadcast_to(Y % n, (n, n)).astype(F4) + 4, mode)
def take(a, u, v, mode=cv2.INTER_LINEAR):               # значення карти a в координатах u, v (частки плитки, рядок 0 — верх)
    n = a.shape[0]; u, v = np.broadcast_arrays(u, v); return cv2.remap(pad(np.asarray(a, F4), 4), ((u % 1) * n - .5 + 4).astype(F4), ((v % 1) * n - .5 + 4).astype(F4), mode)
_W = {}
def _w(n, f):                                           # матриця згладжування: f випадкових вузлів → n точок (кубічний B-сплайн)
    if (n, f) not in _W:
        t = (np.arange(n) + .5) / n * f - .5; i = np.floor(t).astype(int); u = (t - i); w = [(1 - u) ** 3 / 6, (3 * u ** 3 - 6 * u ** 2 + 4) / 6, (-3 * u ** 3 + 3 * u ** 2 + 3 * u + 1) / 6, u ** 3 / 6]; M = np.zeros((n, f), F4)
        for k in range(4): np.add.at(M, (np.arange(n), (i - 1 + k) % f), w[k].astype(F4))
        if len(_W) > 60: _W.clear()
        _W[n, f] = (M, float((M ** 2).sum(1).mean()) ** .5)
    return _W[n, f]
def vn(n, fx, fy, seed):                                # один шар плавного шуму: fx × fy вузлів на плитку, відхилення 1
    L = np.random.default_rng([seed, fx, fy]).standard_normal((fy, fx)).astype(F4)
    if fx >= n and fy >= n: return L[:n, :n]
    A, a = _w(n, fy); B, b = _w(n, fx); return (A @ L @ B.T) / (a * b)

class Tile:
    """Плитка S×S метрів, n×n точок. x, y — метри від лівого верхнього кута (y — вниз)"""
    def __init__(t, S, n, seed=0): t.S, t.n, t.px, t.seed = float(S), int(n), S / n, int(seed); t.x = ((np.arange(n) + .5) * t.px).astype(F4)[None]; t.y = ((np.arange(n) + .5) * t.px).astype(F4)[:, None]; t.one = np.ones((n, n), F4)
    def f(t, mm): return max(1, int(round(t.S * 1000 / mm)))
    def rng(t, s): return np.random.default_rng([t.seed, s, 991])
    def nz(t, mm, oct=5, s=0, gain=.5, asp=(1, 1), ridged=False):
        """Шум σ = 1; mm — розмір найбільшої плями, asp — у скільки разів витягнути по X, Y, oct — шарів"""
        o = np.zeros((t.n, t.n), F4); a, q = 1., 0.; fx, fy = t.S * 1000 / mm / asp[0], t.S * 1000 / mm / asp[1]
        for i in range(oct):
            X, Y = max(1, int(round(fx))), max(1, int(round(fy)))
            if min(X, Y) > t.n * .75 or (X > t.n * 1.5) or (Y > t.n * 1.5): break
            v = vn(t.n, min(X, t.n), min(Y, t.n), t.seed * 7919 + s * 101 + i); v = (.8 - np.abs(v)) * 1.66 if ridged else v; o += a * v; q += a * a; a *= gain; fx *= 2; fy *= 2
        return o / math.sqrt(max(q, 1e-9))
    def white(t, s=0, blur=.6): w = np.random.default_rng([t.seed, s, 3]).standard_normal((t.n, t.n)).astype(F4); w = gb(w, blur); return w / w.std()
    def b(t, a, mm): return gb(a, mm / 1000 / t.px)     # розмиття в мм
    def cav(t, h, mm): return t.b(h, mm) - h            # > 0 у западині, метри
    def vor(t, mm, s=0, jit=1., asp=(1, 1), wx=0., wy=0.):
        """Комірки ~mm: (F1, F2−F1, випадкове комірки 0..1, друге випадкове), відстані в мм; wx, wy — викривлення (метри)"""
        n = t.n; fx, fy = max(1, int(round(t.S * 1000 / mm / asp[0]))), max(1, int(round(t.S * 1000 / mm / asp[1]))); r = np.random.default_rng([t.seed, s, fx, fy, 5]); P = r.random((fy, fx, 4)).astype(F4); P[..., :2] = .5 + (P[..., :2] - .5) * jit
        cx, cy = t.S / fx * 1000, t.S / fy * 1000; X = np.broadcast_to((t.x + wx) * 1000 / cx, (n, n)); Y = np.broadcast_to((t.y + wy) * 1000 / cy, (n, n)); xi, yi = np.floor(X).astype('i4'), np.floor(Y).astype('i4'); xf, yf = (X - xi).astype(F4), (Y - yi).astype(F4)
        d1 = np.full((n, n), 1e9, F4); d2 = d1.copy(); A = np.zeros((n, n), F4); B = A.copy()
        for j in (-1, 0, 1):
            for i in (-1, 0, 1):
                q = P[(yi + j) % fy, (xi + i) % fx]; d = ((q[..., 0] + i - xf) * cx) ** 2 + ((q[..., 1] + j - yf) * cy) ** 2; m = d < d1; d2 = np.where(m, d1, np.minimum(d2, d)); A = np.where(m, q[..., 2], A); B = np.where(m, q[..., 3], B); d1 = np.where(m, d, d1)
        d1, d2 = np.sqrt(d1), np.sqrt(d2); return d1, d2 - d1, A, B
    def grains(t, mm, s=0, fill=.5, rmin=.18, rmax=.46, sq=.25):
        """Окремі зернятка ~mm: (купол 0..1, випадкове зерна 0..1). fill — частка комірок із зерном, sq — неправильність форми"""
        w = mm / 1000 * sq; d, _, a, b = t.vor(mm, s, wx=t.nz(mm * 1.1, 1, s + 501) * w * .5, wy=t.nz(mm * 1.1, 1, s + 502) * w * .5); r = mm * (rmin + (rmax - rmin) * a ** 2); g = np.clip(1 - (d / r) ** 2, 0, 1) * (b < fill); return np.sqrt(g), a
    def cracks(t, mm, s=0, w=.6, rough=.18, part=0., asp=(1, 1), oct=4):
        """Сітка тріщин ~mm завширшки w (мм): 1 у тріщині. part — поріг шуму, що стирає частину ліній (σ), −9 — усі лишаються"""
        k = mm / 1000 * rough; W2 = lambda q: t.nz(mm * .9, 2, s + q) * k * .8 + t.nz(mm * .3, oct, s + q + 20, gain=.6) * k * .30; _, e, a, _ = t.vor(mm, s, 1., asp, W2(11), W2(12)); pm = t.px * 1000; W = np.maximum(w * (1 + .5 * t.nz(mm * .7, 3, s + 13)), .02); hw = np.maximum(W * .5, .55 * pm)
        m = np.clip(.5 + (hw - e * .5) / pm, 0, 1) * np.minimum(1, W / (1.1 * pm)) ** .7; return m * ss(part - .35, part + .35, t.nz(mm * 1.6, 3, s + 14)) if part > -9 else m
    # ---- малювання ліній з повтором через край ----
    def lines(t, L, val=None, w=1., soft=0.):
        """L — список ламаних [(k,2) метри], w — ширина мм (число або список), val — яскравість; повертає 0..1"""
        n = t.n; k = 2 if n <= 2048 else 1; N = n * k; im = np.zeros((N, N), np.uint8); sh = 4; sc = k / t.px * (1 << sh)
        for i, p in enumerate(L):
            p = np.asarray(p, float); ww = max(1, int(round((w if np.isscalar(w) else w[i]) / 1000 / t.px * k))); v = int(255 * (1 if val is None else val if np.isscalar(val) else val[i])); lo, hi = p.min(0), p.max(0)
            for ox in range(int(np.floor(lo[0] / t.S)), int(np.floor(hi[0] / t.S)) + 1):
                for oy in range(int(np.floor(lo[1] / t.S)), int(np.floor(hi[1] / t.S)) + 1):
                    q = np.round((p - (ox * t.S, oy * t.S)) * sc).astype(np.int32); cv2.polylines(im, [q.reshape(-1, 1, 2)], False, v, ww, cv2.LINE_AA, sh)
        o = im.astype(F4) / 255; o = cv2.resize(o, (n, n), interpolation=cv2.INTER_AREA) if k > 1 else o; return gb(o, soft) if soft else o
    def walks(t, m, length, step, s=0, wander=.35, ang=None, spread=6.28, branch=0., start=None, jag=0.):
        """m ламаних-«тріщин» завдовжки length (м або пара): кут блукає; ang — головний напрям (рад), jag — зламистість (частка кроку)"""
        r = t.rng(s); L = []
        def go(p, a, ln, dep):
            P_ = [p]; k = max(2, int(ln / step)); da = 0.
            for i in range(k):
                da = da * .6 + r.normal(0, wander); a += da * .5
                if ang is not None: a += (ang0 - a) * .12
                p = p + step * np.array([math.cos(a), math.sin(a)]) + r.normal(0, jag * step, 2); P_.append(p)
                if dep < 2 and r.random() < branch / k: go(p, a + r.choice([-1, 1]) * r.uniform(.5, 1.2), ln * r.uniform(.25, .6) * (1 - i / k), dep + 1)
            L.append(np.array(P_))
        for i in range(m):
            p = r.uniform(0, t.S, 2) if start is None else np.array(start[i % len(start)], float); ang0 = (ang + r.normal(0, spread)) if ang is not None else r.uniform(0, 6.283); go(p, ang0, length if np.isscalar(length) else r.uniform(*length), 0)
        return L
    def run(t, src, mm=400, wob=0., s=0, turns=2):
        """Патьоки вниз: src 0..1 стікає, слабшаючи в e разів на mm; wob — бічне блукання (мм)"""
        n = t.n; k = math.exp(-t.px * 1000 / mm); o = np.zeros_like(src); c = np.zeros(n, F4); X = np.arange(n, dtype=F4)
        W = t.nz(90, 3, s + 32, asp=(.5, 2.)) * wob / 1000 / t.px * .02 if wob else None
        for z in range(turns):
            for y in range(n):
                if W is not None: q = X + W[y]; i = np.floor(q).astype(int); f = q - i; i %= n; c = c[i] * (1 - f) + c[(i + 1) % n] * f
                c = np.maximum(c * k, src[y]); 
                if z == turns - 1: o[y] = c
        return o
    def streaks(t, s=0, w=26, ln=900, cov=.6):          # водяні патьоки: пучки тонких нерівних вертикальних смуг, 0..1
        a = t.nz(w, 5, s, gain=.72, asp=(1, ln / w)); a = warp(a, (t.nz(260, 3, s + 3, asp=(.7, 1.4)) * 5 + t.nz(40, 3, s + 5) * .8) / 1000 / t.px, 0); e = t.nz(ln * .7, 3, s + 1, asp=(.45, 1.3)) * .8 + t.nz(ln * .22, 4, s + 2, asp=(.35, 1.8), gain=.65) * .6
        return np.clip(ss(-.4, 2.4, a + .3) * ss(cov - .6, cov + 1.7, e + .3) * (1 + .35 * t.nz(30, 3, s + 4, asp=(.4, 2))) * 1.4, 0, 1)
    def crk(t, L, w=1., s=0, amp=2.5, mm=14, thin=.6):  # намальовані тріщини L з природною зламистістю: зсув шумом amp (мм), ширина гуляє
        k = MM_ / t.px; m = t.lines(L, w=max(w, t.px * 1000 * 1.01)); m = warp(m, t.nz(mm, 4, s, gain=.6) * amp * k, t.nz(mm, 4, s + 1, gain=.6) * amp * k); return np.clip(m * (1 + .9 * t.nz(35, 4, s + 2)) - thin * ss(.3, 1.4, t.nz(60, 3, s + 3)), 0, 1)
    def edt(t, m, lim=60):                              # відстань (мм) до найближчої точки, де m == True; далі lim мм — lim
        p = min(int(lim / 1000 / t.px) + 2, t.n); d = cv2.distanceTransform(pad((~m).astype(np.uint8), p), cv2.DIST_L2, 5)[p:-p, p:-p]; return np.minimum(d * t.px * 1000, lim).astype(F4)
    def nrm(t, h): dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * t.px); dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * t.px); k = 1 / np.sqrt(dx * dx + dy * dy + 1); return np.stack([-dx * k, -dy * k, k], -1)

# ---- колір (усюди лінійний) ----
def H(*s): return np.array([hexc(q) for q in s], F4) if len(s) > 1 else np.array(hexc(s[0]), F4)
def col(c, n): return np.broadcast_to(np.asarray(c, F4), (n, n, 3)).copy()
def mulc(C, m): return C * (m[..., None] if np.ndim(m) == 2 else m)
def pal(P_, u):                                          # палітра P_ (k,3) за u 0..1 з плавним переходом
    P_ = np.asarray(P_, F4); q = np.clip(u, 0, 1) * (len(P_) - 1); i = np.minimum(q.astype(int), len(P_) - 2); f = (q - i)[..., None]; return P_[i] * (1 - f) + P_[i + 1] * f
def lum(C): return C @ np.array([.2126, .7152, .0722], F4)
def sat(C, k): L = lum(C)[..., None]; return np.clip(L + (C - L) * (k[..., None] if np.ndim(k) == 2 else k), 0, 1)
def over(C, c, a): return lerp(C, c, np.clip(a, 0, 1))   # покрити кольором c із силою a (карта)
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
