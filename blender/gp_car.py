# ══════════════════════════════════════════════════════════════════════════════
#  gp_car.py — ВЛАСНИЙ болід для режиму «Гонка» (public/gp). Моделі немає у вигляді «зліпленого» .blend:
#  увесь кузов порахований тут, у коді, — B-сплайнові поверхні (перерізи вздовж машини), товсті аеродинамічні
#  профілі, труби, листи з карбону. Жодних чужих моделей, назв чи логотипів.
#
#  Запуск:  "E:/Blender/blender.exe" -b --factory-startup --python blender/gp_car.py -- [ключі]
#     --out DIR     куди писати car.json, car.bin, tex/carshadow.webp   (типово public/gp)
#     --blend FILE  зберегти сцену для перегляду (типово не зберігає)
#     --spp N       семплів на AO (типово 48; 0 — без запікання, швидка перевірка форми)
#     --lods 012    які рівні деталізації будувати
#     --livery FILE звідки взяти таблицю наліпок DECALS (типово public/gp/livery.js)
#
#  Осі тут і в грі: +Z — вперед, +Y — вгору, +X — ЛІВИЙ бік машини; метри; y = 0 — асфальт.
#  У Blender: (x, y, z)_гра → (x, −z, y)_blender.
#
#  Формат car.bin описано в public/gp/carload.js. Номери матеріалів і зон — нижче (MAT, ZONE).
# ══════════════════════════════════════════════════════════════════════════════
import sys, os, json, math, re, time
import numpy as np
try:
    import bpy, mathutils
except ImportError:
    bpy = mathutils = None

T0 = time.time()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def opt(name, default=None):
    return ARGS[ARGS.index('--' + name) + 1] if '--' + name in ARGS else default
OUT = opt('out', os.path.join(ROOT, 'public', 'gp'))
LIVERY = opt('livery', os.path.join(ROOT, 'public', 'gp', 'livery.js'))
BLEND = opt('blend')
SPP = int(opt('spp', 48))
LODS = opt('lods', '012')
def log(*a): print('[car %6.1f]' % (time.time() - T0), *a, flush=True)

PAINT, CARBON, TYRE, METAL, GLASS, RAINLIGHT, LED, CLOTH, BLACK, MIRROR, HELMET, DISPLAY = range(12)
Z_NOSE, Z_POD, Z_COVER, Z_FWMAIN, Z_FWFLAP, Z_FWEND, Z_RW, Z_RWEND, Z_HALO, Z_MIRR, Z_HELM, Z_FLOOR, Z_SUSP, Z_OTHER = range(14)

FZ, RZ = 1.80, -1.80                       # осі коліс
WF = dict(x=0.8475, y=0.36, z=FZ, r=0.36, w=0.305)
WR = dict(x=0.7975, y=0.36, z=RZ, r=0.36, w=0.405)
SUIT, GLOVE = 20, 21                       # зони тканини (CLOTH): колір команди c1 і c2; будь-яка інша зона — темно-сіра
LOD = 0                                    # поточний рівень деталізації (міняє build())
QK = {0: .87, 1: .38, 2: .20}
def q(n, mn=3):
    """кількість сегментів для поточного LOD"""
    return max(mn, int(round(n * QK[LOD])))

# ══════════════════════════════════════════════════════════════════════════════
#  1. ЯДРО: криві й поверхні
# ══════════════════════════════════════════════════════════════════════════════
def A(*a): return np.array(a, float)
def unit(v, axis=-1):
    v = np.asarray(v, float); l = np.linalg.norm(v, axis=axis, keepdims=True); return v / np.where(l < 1e-12, 1, l)
def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t

def L(*pairs):
    """L(z0, v0, z1, v1, …) → функція v(z): монотонний кубічний інтерполянт (PCHIP) — без викидів і хвиль"""
    p = sorted(zip(pairs[0::2], pairs[1::2])); x = np.array([a for a, _ in p], float); y = np.array([b for _, b in p], float)
    if len(x) == 1: return lambda t: np.full(np.shape(t), y[0])
    h = np.diff(x); d = np.diff(y) / h; m = np.zeros(len(x))
    if len(x) > 2:
        same = d[:-1] * d[1:] > 0; w1 = 2 * h[1:] + h[:-1]; w2 = h[1:] + 2 * h[:-1]
        a, b = np.where(same, d[:-1], 1), np.where(same, d[1:], 1)
        m[1:-1] = np.where(same, (w1 + w2) / (w1 / a + w2 / b), 0)
        def end(h0, h1, d0, d1):
            e = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1)
            if e * d0 <= 0: return 0.0
            return 3 * d0 if d0 * d1 < 0 and abs(e) > 3 * abs(d0) else e
        m[0], m[-1] = end(h[0], h[1], d[0], d[1]), end(h[-1], h[-2], d[-1], d[-2])
    else: m[:] = d[0]
    def f(t):
        t = np.clip(np.asarray(t, float), x[0], x[-1]); i = np.clip(np.searchsorted(x, t, side='right') - 1, 0, len(h) - 1)
        s = (t - x[i]) / h[i]; s2, s3 = s * s, s * s * s
        return (2 * s3 - 3 * s2 + 1) * y[i] + (s3 - 2 * s2 + s) * h[i] * m[i] + (-2 * s3 + 3 * s2) * y[i + 1] + (s3 - s2) * h[i] * m[i + 1]
    return f

def cox(kn, n, t, p=3):
    t = np.asarray(t, float)[:, None]; k = np.asarray(kn, float)
    B = ((t >= k[None, :-1]) & (t < k[None, 1:])).astype(float)
    hi = k[n]; last = np.nonzero((k[:-1] < k[1:]) & (k[1:] <= hi + 1e-12))[0][-1]; e = t[:, 0] >= hi - 1e-12; B[e] = 0; B[e, last] = 1
    for d in range(1, p + 1):
        m = B.shape[1] - 1; a = k[d:d + m] - k[:m]; b = k[d + 1:d + 1 + m] - k[1:1 + m]
        A1 = np.where(a > 1e-12, (t - k[None, :m]) / np.where(a > 1e-12, a, 1), 0); B1 = np.where(b > 1e-12, (k[None, d + 1:d + 1 + m] - t) / np.where(b > 1e-12, b, 1), 0)
        B = A1 * B[:, :-1] + B1 * B[:, 1:]
    return B[:, :n]

def bbase(n, t, mode='cc'):
    """матриця кубічних B-сплайнів (len(t), n), t ∈ [0,1]. mode: 'p' — періодична; інакше дві літери — початок і кінець:
       c — затиснутий кінець (крива проходить через крайню точку), f — вільний (для дзеркального продовження)"""
    t = np.clip(np.asarray(t, float).ravel(), 0, 1)
    if mode == 'p':
        x = t * n; i = np.floor(x).astype(int); f = x - i; B = np.zeros((len(t), n)); r = np.arange(len(t))
        for k, w in enumerate([(1 - f) ** 3, 3 * f ** 3 - 6 * f ** 2 + 4, -3 * f ** 3 + 3 * f ** 2 + 3 * f + 1, f ** 3]): np.add.at(B, (r, (i - 1 + k) % n), w / 6)
        return B
    m = n - 3; a = [0, 0, 0] if mode[0] == 'c' else [-3, -2, -1]; b = [m, m, m] if mode[1] == 'c' else [m + 1, m + 2, m + 3]
    return cox(np.r_[a, np.arange(m + 1), b], n, t * m)

class Srf:
    """бікубічна B-сплайнова поверхня за сіткою керуючих точок C[i][j] (i — уздовж, j — упоперек)"""
    def __init__(s, C, mu='cc', mv='cc'): s.C = np.asarray(C, float); s.mu, s.mv = mu, mv
    def P(s, u, v): return np.einsum('ui,ijk,vj->uvk', bbase(s.C.shape[0], u, s.mu), s.C, bbase(s.C.shape[1], v, s.mv), optimize=True)
    def N(s, u, v, e=2e-4):
        u, v = np.atleast_1d(np.asarray(u, float)), np.atleast_1d(np.asarray(v, float)); per = s.mv == 'p'
        ua, ub = np.clip(u - e, 0, 1), np.clip(u + e, 0, 1); du = s.P(ub, v) - s.P(ua, v)
        va, vb = ((v - e) % 1, (v + e) % 1) if per else (np.clip(v - e, 0, 1), np.clip(v + e, 0, 1)); dv = s.P(u, vb) - s.P(u, va)
        return unit(np.cross(du, dv))
    def su(s, n, lo=0, hi=1, k=0.5, extra=(), v=None):
        """n+1 параметрів u, рівномірних за сумішшю «довжина дуги + кривина»"""
        D = np.linspace(lo, hi, 400); G = s.P(D, np.linspace(0, 1, 25) if v is None else v); return even(D, G, n, k, extra)
    def sv(s, n, lo=0, hi=1, k=0.5, extra=(), u=None):
        D = np.linspace(lo, hi, 400); G = np.swapaxes(s.P(np.linspace(0, 1, 25) if u is None else u, D), 0, 1); return even(D, G, n, k, extra)
    def u_at_z(s, z, v=0.5):
        a, b = 0.0, 1.0; za = s.P([a], [v])[0, 0, 2]; zb = s.P([b], [v])[0, 0, 2]
        for _ in range(48):
            m = (a + b) / 2; zm = s.P([m], [v])[0, 0, 2]
            if (zm - z) * (za - zb) > 0: a = m
            else: b = m
        return (a + b) / 2

def even(D, G, n, k=0.5, extra=()):
    """рівномірно розставити n+1 точок по кривих G (len(D), m, 3); k — вага кривини; extra — обовʼязкові значення"""
    d = np.diff(G, axis=0); l = np.linalg.norm(d, axis=2); T = unit(d); ang = np.zeros_like(l); ang[1:] = np.arccos(np.clip((T[1:] * T[:-1]).sum(2), -1, 1))
    L1 = l / np.maximum(l.sum(0), 1e-9) * (l.sum(0) / l.sum(0).max()); A1 = ang / max(ang.sum(0).max(), 1e-9)
    w = (1 - k) * L1.mean(1) / max(L1.mean(1).sum(), 1e-9) + k * A1.mean(1) / max(A1.mean(1).sum(), 1e-9) + 1e-4
    w = np.convolve(np.r_[w[:6][::-1], w, w[-6:][::-1]], np.hanning(13) / np.hanning(13).sum(), 'valid'); c = np.r_[0, np.cumsum(w)]; c /= c[-1]
    r = np.interp(np.linspace(0, 1, n + 1), c, D)
    for e in extra:                       # найближчу внутрішню точку пересуваємо рівно на потрібне місце
        i = int(np.argmin(abs(r - e))); i = min(max(i, 1), n - 1); r[i] = e
    return np.unique(r)

def curve(pts, n, mode='cc', k=0.35):
    """гладка просторова крива через B-сплайн; n+1 точка рівномірно"""
    C = np.asarray(pts, float); D = np.linspace(0, 1, 600); G = bbase(len(C), D, mode) @ C; return bbase(len(C), even(D, G[:, None], n, k), mode) @ C
def through(pts, n, k=0.3):
    """гладка крива, що ПРОХОДИТЬ через задані точки (природний кубічний сплайн за довжиною хорди)"""
    X = np.asarray(pts, float); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(X, axis=0), axis=1))]; m = len(X); h = np.diff(s)
    M = np.zeros((m, m)); R = np.zeros((m, X.shape[1])); M[0, 0] = M[-1, -1] = 1
    for i in range(1, m - 1): M[i, i - 1], M[i, i], M[i, i + 1] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]; R[i] = 6 * ((X[i + 1] - X[i]) / h[i] - (X[i] - X[i - 1]) / h[i - 1])
    K = np.linalg.solve(M, R)
    def f(t):
        t = np.clip(t, 0, s[-1]); i = np.clip(np.searchsorted(s, t, side='right') - 1, 0, m - 2); a = (s[i + 1] - t)[:, None]; b = (t - s[i])[:, None]; g = h[i][:, None]
        return (K[i] * a ** 3 + K[i + 1] * b ** 3) / (6 * g) + (X[i] / g - K[i] * g / 6) * a + (X[i + 1] / g - K[i + 1] * g / 6) * b
    D = np.linspace(0, s[-1], 800); return f(even(D, f(D)[:, None], n, k))

# ══════════════════════════════════════════════════════════════════════════════
#  2. ЯДРО: деталі (трикутники)
# ══════════════════════════════════════════════════════════════════════════════
class Part:
    ghost = False                              # True — не затіняє сусідів під час запікання AO (дрібні антени тощо)
    skirt = None                               # звідки вершині брати AO (сховані під поверхнею краї)
    def __init__(s, P, F, N=None, mat=PAINT, zone=Z_OTHER, UV=None, ang=38, misc=0):
        s.P = np.asarray(P, float).reshape(-1, 3); s.F = np.asarray(F, int).reshape(-1, 3); s.N = None if N is None else np.asarray(N, float).reshape(-1, 3)
        s.mat, s.zone, s.misc = mat, zone, misc; s.UV = np.zeros((len(s.P), 2)) if UV is None else np.asarray(UV, float); s.clean()
        if s.N is None: s.crease(ang)
        else: s.orient()
    def clean(s):
        a, b, c = s.P[s.F[:, 0]], s.P[s.F[:, 1]], s.P[s.F[:, 2]]; ok = np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10; s.F = s.F[ok]
    def fn(s): a, b, c = s.P[s.F[:, 0]], s.P[s.F[:, 1]], s.P[s.F[:, 2]]; return np.cross(b - a, c - a)
    def orient(s):
        """обхід трикутників — за нормалями поверхні"""
        d = (s.fn() * s.N[s.F].sum(1)).sum(1); s.F[d < 0] = s.F[d < 0][:, [0, 2, 1]]
    def crease(s, ang):
        """нормалі з вагою площі: ребра, гостріші за ang градусів, лишаються гострими"""
        key = np.round(s.P * 2e5).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); fn = s.fn(); ar = np.linalg.norm(fn, axis=1); fu = fn / np.maximum(ar, 1e-14)[:, None]
        cv = inv[s.F].ravel(); cf = np.repeat(np.arange(len(s.F)), 3); o = np.argsort(cv, kind='stable'); st = np.r_[0, np.nonzero(np.diff(cv[o]))[0] + 1, len(o)]; ct = math.cos(math.radians(ang)); CN = np.zeros((len(cv), 3))
        # кут при вершині — щоб довгі тонкі трикутники не тягнули нормаль на себе
        tri = s.P[s.F]; e1 = unit(np.roll(tri, -1, 1) - tri); e2 = unit(np.roll(tri, 1, 1) - tri); wa = np.arccos(np.clip((e1 * e2).sum(2), -1, 1)).ravel()
        for i in range(len(st) - 1):
            g = o[st[i]:st[i + 1]]; f = cf[g]; D = fu[f] @ fu[f].T > ct; CN[g] = (D * (ar[f] * wa[g])[None]) @ fu[f]
        CN = unit(CN); P = s.P[s.F].reshape(-1, 3); UV = s.UV[s.F].reshape(-1, 2)
        k2 = np.concatenate([np.round(P * 2e5), np.round(CN * 400), np.round(UV * 65535)], 1).astype(np.int64); _, idx, iv = np.unique(k2, axis=0, return_index=True, return_inverse=True)
        s.P, s.N, s.UV, s.F = P[idx], CN[idx], UV[idx], iv.reshape(-1, 3); return s
    def flip(s): s.N = -s.N; s.F = s.F[:, [0, 2, 1]]; return s
    def face(s, d):
        """перевернути, якщо деталь здебільшого дивиться не в бік d"""
        if (s.fn() @ np.asarray(d, float)).sum() < 0: s.flip()
        return s
    def outward(s):
        """замкнена оболонка: нормалі назовні (знак обʼєму)"""
        c = s.P.mean(0); a, b, d = s.P[s.F[:, 0]] - c, s.P[s.F[:, 1]] - c, s.P[s.F[:, 2]] - c
        if (np.cross(a, b) * d).sum() < 0: s.flip()
        return s
    def copy(s): r = object.__new__(Part); r.P, r.N, r.F, r.UV, r.mat, r.zone, r.misc = s.P.copy(), s.N.copy(), s.F.copy(), s.UV.copy(), s.mat, s.zone, s.misc; r.ghost, r.skirt = s.ghost, s.skirt; return r
    def mirror(s): r = s.copy(); r.P[:, 0] *= -1; r.N[:, 0] *= -1; r.F = r.F[:, [0, 2, 1]]; return r
    def xf(s, M=None, t=(0, 0, 0)):
        if M is not None: s.P = s.P @ np.asarray(M).T; s.N = unit(s.N @ np.asarray(M).T)
        s.P = s.P + np.asarray(t, float); return s
    def sub(s, keep, **kw):
        """частина деталі: лише трикутники з маски; kw — нові mat/zone"""
        r = s.copy(); r.F = s.F[keep]; used, iv = np.unique(r.F, return_inverse=True); r.F = iv.reshape(-1, 3); r.P, r.N, r.UV = s.P[used], s.N[used], s.UV[used]
        for k, v in kw.items(): setattr(r, k, v)
        return r

def ghost(*ps):
    for p in ps:
        if isinstance(p, Part): p.ghost = True
        elif p is not None: ghost(*p)
    return ps

def rot(axis, a):
    c, s = math.cos(a), math.sin(a)
    return np.array({'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[axis], float)

def dfs(X, ax, c):
    """похідна вздовж сітки, точна й для нерівного кроку (вагові різниці за довжиною хорди)"""
    X = np.moveaxis(X, ax, 0); f = np.roll(X, -1, 0) - X; b = X - np.roll(X, 1, 0); hf, hb = np.linalg.norm(f, axis=-1, keepdims=True), np.linalg.norm(b, axis=-1, keepdims=True)
    uf, ub = f / np.where(hf < 1e-12, 1, hf), b / np.where(hb < 1e-12, 1, hb); w = np.where(hf + hb < 1e-12, .5, hb / np.maximum(hf + hb, 1e-12)); d = uf * w + ub * (1 - w)
    if not c:
        if len(X) > 2: d[0] = 2 * uf[0] - d[1]; d[-1] = 2 * ub[-1] - d[-2]
        else: d[0], d[-1] = uf[0], ub[-1]
    return np.moveaxis(d, 0, ax)
def gridN(P, cu=False, cv=False):
    """нормалі сітки скінченними різницями"""
    P = np.asarray(P, float); return unit(np.cross(dfs(P, 0, cu), dfs(P, 1, cv)))
def fsurf(f, u, v, e=1e-4):
    """точки й нормалі поверхні f(U, V) → (…, 3)"""
    U, V = np.meshgrid(u, v, indexing='ij') if np.ndim(u) == 1 else (u, v); return f(U, V), unit(np.cross(f(U + e, V) - f(U - e, V), f(U, V + e) - f(U, V - e)))

def quads(a, b, cu=False, cv=False, mask=None, P=None):
    """індекси трикутників сітки a×b; діагональ — коротша (для гладких відблисків)"""
    i, j = np.meshgrid(np.arange(a if cu else a - 1), np.arange(b if cv else b - 1), indexing='ij'); i, j = i.ravel(), j.ravel()
    if mask is not None: k = np.asarray(mask, bool).ravel(); i, j = i[k], j[k]
    i1, j1 = (i + 1) % a, (j + 1) % b; A0, B0, C0, D0 = i * b + j, i1 * b + j, i1 * b + j1, i * b + j1
    if P is None: s = np.zeros(len(A0), bool)
    else: X = P.reshape(-1, 3); s = np.linalg.norm(X[A0] - X[C0], axis=1) > np.linalg.norm(X[B0] - X[D0], axis=1) * 1.0001
    t1 = np.where(s[:, None], np.stack([A0, B0, D0], 1), np.stack([A0, B0, C0], 1)); t2 = np.where(s[:, None], np.stack([B0, C0, D0], 1), np.stack([A0, C0, D0], 1))
    return np.stack([t1, t2], 1).reshape(-1, 3)

def grid(P, mat, zone, N=None, cu=False, cv=False, mask=None, face=None, **kw):
    P = np.asarray(P, float); a, b = P.shape[:2]; N = gridN(P, cu, cv) if N is None else N
    p = Part(P, quads(a, b, cu, cv, mask, P), N, mat, zone, **kw); return p.face(face) if face is not None else p

def poly_fan(ring, mat, zone, face, mid=None):
    """плоска кришка: ring (n,3) → віяло з центром"""
    R = np.asarray(ring, float); c = R.mean(0) if mid is None else np.asarray(mid, float); n = len(R); P = np.vstack([R, c]); F = [[i, (i + 1) % n, n] for i in range(n)]
    return Part(P, F, np.repeat(unit(A(*face))[None], n + 1, 0), mat, zone)

def flat_poly(pts, mat, zone, face):
    """плоский багатокутник (можна увігнутий)"""
    R = np.asarray(pts, float); T = mathutils.geometry.tessellate_polygon([[mathutils.Vector(p) for p in R]]); return Part(R, T, np.repeat(unit(A(*face))[None], len(R), 0), mat, zone)

# ── профілі крил ──────────────────────────────────────────────────────────────
def foil(n, te=0.0):
    """профіль: параметр уздовж хорди x (0 — носик, 1 — хвіст) і товщина; обхід: хвіст зверху → носик → хвіст знизу. Повертає x, знак, форма товщини (макс = 1)"""
    b = np.linspace(0, math.pi, n + 1); x = (1 - np.cos(b)) / 2; y = (0.2969 * np.sqrt(x) - 0.1260 * x - 0.3516 * x ** 2 + 0.2843 * x ** 3 - 0.1036 * x ** 4) / 0.3; y = y / y.max() * 0.5
    X = np.r_[x[::-1], x[1:]]; S = np.r_[np.ones(n + 1), -np.ones(n)]; Y = np.r_[y[::-1], y[1:]]; return X, S, Y

def wing(st, mat, zone, n=10, te=0.0018, caps=(True, True), **kw):
    """крило/стійка: st — список перерізів dict(le, te, up, t, c): носик, хвіст (точки), up — «верх», t — товщина (м), c — прогин середньої лінії (м, + вгору).
       Повертає список деталей: шкірка, задня кромка, торці"""
    n = 2 if LOD == 2 else q(n, 3); X, S, Y = foil(n); m = len(X); LE = np.array([s['le'] for s in st], float); TE = np.array([s['te'] for s in st], float); UP = unit(np.array([s['up'] for s in st], float))
    t = np.array([s['t'] for s in st], float)[:, None]; c = np.array([s.get('c', 0) for s in st], float)[:, None]; CH = TE - LE; UP = unit(UP - CH * ((UP * CH).sum(1) / (CH * CH).sum(1))[:, None])
    h = 4 * c * X[None] * (1 - X[None]) + S[None] * (Y[None] * t + te * 0.5 * X[None] ** 2)
    P = LE[:, None] + CH[:, None] * X[None, :, None] + UP[:, None] * h[..., None]; N = gridN(P)
    # напрям: верх профілю — у бік up
    if (N[:, n // 2] * UP).sum() < 0: N = -N
    out = [grid(P, mat, zone, N, **kw)]
    if LOD: return out
    b = P[:, [0, -1]]; bn = np.repeat(unit(CH)[:, None], 2, 1); out.append(grid(b, mat, zone, bn, **kw))
    for e, i in ((caps[0], 0), (caps[1], -1)):
        if not e: continue
        r = P[i]; k = n; F = []
        for j in range(k):
            a0, a1, b0, b1 = j, j + 1, m - 1 - j, m - 2 - j
            F += [[a0, a1, b1], [a0, b1, b0]] if a1 != b1 else [[a0, a1, b0]]
        d = unit(LE[0] - LE[1]) if i == 0 else unit(LE[-1] - LE[-2]); out.append(Part(r, F, np.repeat(d[None], m, 0), mat, zone, **kw))
    return out

def strut(a, b, chord, thick, mat=CARBON, zone=Z_SUSP, axis=(0, 0, 1), n=6, flare=0.0, mids=2, up=None):
    """важіль підвіски: плаский аеродинамічний профіль між точками a і b; axis — напрям хорди (носик уперед)"""
    a, b = A(*a), A(*b); d = unit(b - a); ax = A(*axis); ax = unit(ax - d * (ax @ d)); up = unit(np.cross(d, ax)); st = []; mids, flare = (0, 0) if LOD else (mids, flare)
    for i in range(mids + 2):
        s = i / (mids + 1); k = 1 + flare * (abs(2 * s - 1) ** 4); m = a + (b - a) * s; st.append(dict(le=m + ax * chord * 0.42 * k, te=m - ax * chord * 0.58 * k, up=up, t=thick * k))
    return wing(st, mat, zone, n, te=0.0012, caps=(False, False))

# ── труби, тіла обертання, листи, бруски ──────────────────────────────────────
def frames(C, up=(0, 1, 0), closed=False):
    """рухомий тригранник уздовж кривої: дотична, бік, верх"""
    T = unit(dfs(C, 0, closed)); U = np.zeros_like(C); u = np.asarray(up, float)
    for i in range(len(C)): u = u - T[i] * (u @ T[i]); u = u / max(np.linalg.norm(u), 1e-9); U[i] = u
    return T, np.cross(U, T), U
def sweep(C, sec, mat, zone, up=(0, 1, 0), scale=None, closed=False, caps=(False, False), fixup=False, **kw):
    """протягнути замкнений переріз sec (m,2) [бік, верх] уздовж кривої C; scale(i) — масштаб перерізу"""
    C = np.asarray(C, float); T, S, U = frames(C, up, closed)
    if fixup: U = unit(np.asarray(up, float)[None] - T * (T @ np.asarray(up, float))[:, None]); S = np.cross(U, T)
    k = np.ones((len(C), 2)) if scale is None else np.asarray(scale, float).reshape(len(C), -1) * np.ones((1, 2)); sec = np.asarray(sec, float)
    P = C[:, None] + S[:, None] * (sec[None, :, 0] * k[:, 0:1])[..., None] + U[:, None] * (sec[None, :, 1] * k[:, 1:2])[..., None]
    p = grid(P, mat, zone, None, closed, True, **kw).outward() if closed else None
    if p is None:
        N = gridN(P, False, True); r = P - C[:, None]
        if (N * r).sum() < 0: N = -N
        p = grid(P, mat, zone, N, False, True, **kw)
    out = [p]
    if caps[0]: out.append(poly_fan(P[0], mat, zone, -T[0]))
    if caps[1]: out.append(poly_fan(P[-1], mat, zone, T[-1]))
    return out
def ell(n, a, b, p=2.0):
    """супереліпс: p = 2 — еліпс, більше — «квадратніший»"""
    t = np.arange(n) * 2 * math.pi / n; c, s = np.cos(t), np.sin(t); return np.stack([a * np.sign(c) * abs(c) ** (2 / p), b * np.sign(s) * abs(s) ** (2 / p)], 1)
def tube(pts, r, mat, zone, n=10, seg=12, caps=(False, False), smoothp=True, **kw):
    C = through(pts, q(seg, 2)) if smoothp and len(pts) > 2 else np.asarray(pts, float); return sweep(C, ell(q(n, 5), 1, 1) * r, mat, zone, caps=caps, **kw)
def lathe(prof, n, mat, zone, axis='x', c=(0, 0, 0), ang=30, N=None, arc=None):
    """тіло обертання навколо осі: prof — [(уздовж осі, радіус), …]; гострі злами профілю (> ang) лишаються гострими"""
    pr = np.asarray(prof, float); a = np.arange(n) * 2 * math.pi / n; out = []; d = np.diff(pr, axis=0); t = unit(d); cut = [0]
    for i in range(1, len(pr) - 1):
        if math.degrees(math.acos(max(-1, min(1, t[i - 1] @ t[i])))) > ang: cut.append(i)
    cut.append(len(pr) - 1)
    for s, e in zip(cut[:-1], cut[1:]):
        p = pr[s:e + 1]; dt = unit(dfs(p, 0, False)) if len(p) > 2 else np.repeat(unit(p[1] - p[0])[None], 2, 0); nn = np.stack([-dt[:, 1], dt[:, 0]], 1)
        P = np.stack([np.repeat(p[:, 0:1], n, 1), p[:, 1:2] * np.cos(a)[None], p[:, 1:2] * np.sin(a)[None]], 2); Q = np.stack([np.repeat(nn[:, 0:1], n, 1), nn[:, 1:2] * np.cos(a)[None], nn[:, 1:2] * np.sin(a)[None]], 2)
        out.append(grid(P, mat, zone, Q, False, True))
    if axis == 'z':
        for p in out: p.P = p.P[:, [1, 2, 0]]; p.N = p.N[:, [1, 2, 0]]
    if axis == 'y':
        for p in out: p.P = p.P[:, [2, 0, 1]]; p.N = p.N[:, [2, 0, 1]]
    for p in out: p.P = p.P + np.asarray(c, float)
    return out
def sheet(M, th, mat, zone, N=None, rim=None, rimzone=None, edges='1111', taper=0, out=None, **kw):
    """лист товщини th за серединною сіткою M (a,b,3): два боки + заокруглений торець. edges — які з країв [u0,u1,v0,v1] закривати.
       taper — на скільки рядів від країв стоншувати (загострені кромки), out — куди дивиться лице, коли лист спрощено до однієї площини"""
    M = np.asarray(M, float); a, b = M.shape[:2]; N = gridN(M) if N is None else N
    if LOD == 2 or (LOD == 1 and mat == CARBON and zone in (Z_FLOOR, Z_SUSP)): return [grid(M, mat, zone, N, face=out, **kw)]      # здалеку досить однієї площини (рендер двобічний)
    h = (np.full((a, b), 1.0) * np.asarray(th)) / 2
    if taper:
        w = np.minimum.reduce([np.minimum(np.arange(a), np.arange(a)[::-1])[:, None] * np.ones((1, b)), np.minimum(np.arange(b), np.arange(b)[::-1])[None] * np.ones((a, 1))]); h = h * (0.35 + 0.65 * np.clip(w / taper, 0, 1) ** 0.6)
    T, B = M + N * h[..., None], M - N * h[..., None]; out = [grid(T, mat, zone, N, **kw), grid(B, mat, zone, -N, **kw)]
    rm = mat if rim is None else rim; rz = zone if rimzone is None else rimzone
    sl = slice(None); ED = {}
    for i, (idx, inn) in enumerate((((0, sl), (1, sl)), ((-1, sl), (-2, sl)), ((sl, 0), (sl, 1)), ((sl, -1), (sl, -2)))):
        if edges[i] == '1': E = unit(M[idx] - M[inn]); ED[i] = (idx, unit(E - N[idx] * (E * N[idx]).sum(1)[:, None]))
    for i, j, a1, b1 in ((0, 2, 0, 0), (0, 3, -1, 0), (1, 2, 0, -1), (1, 3, -1, -1)):      # у куті листа обидва торці сходяться в одній точці
        if i in ED and j in ED: e = ED[i][1][a1] + ED[j][1][b1]; ED[i][1][a1] = ED[j][1][b1] = e
    for idx, E in ED.values():
        C = M[idx] + E * h[idx][:, None] * 0.85; E = unit(E); k = [0, 2] if LOD else [0, 1, 2]; out.append(grid(np.stack([T[idx], C, B[idx]], 1)[:, k], rm, rz, np.stack([unit(N[idx] + E * 0.35), E, unit(-N[idx] + E * 0.35)], 1)[:, k], **kw))
    return out
def box(c, s, mat, zone, ch=0.0, M=None, **kw):
    """брусок з фасками ch (вага площі робить фаски «скругленими»)"""
    sx, sy, sz = [v / 2 for v in s]; ch = 0 if LOD else min(ch, 0.49 * min(s)); P, F = [], []
    if ch <= 0:
        for ax in range(3):
            for sg in (-1, 1):
                b = len(P); u, v = (ax + 1) % 3, (ax + 2) % 3; h = [sx, sy, sz]
                for a1, a2 in ((-1, -1), (1, -1), (1, 1), (-1, 1)): p = [0, 0, 0]; p[ax] = sg * h[ax]; p[u] = a1 * h[u]; p[v] = a2 * h[v]; P.append(p)
                F += [[b, b + 1, b + 2], [b, b + 2, b + 3]] if sg > 0 else [[b, b + 2, b + 1], [b, b + 3, b + 2]]
    else:
        h = np.array([sx, sy, sz]); V = {}
        for x in (-1, 1):
            for y in (-1, 1):
                for z in (-1, 1):
                    for ax in range(3): p = np.array([x, y, z]) * (h - ch); p[ax] = [x, y, z][ax] * h[ax]; V[(x, y, z, ax)] = len(P); P.append(p)
        for ax in range(3):
            u, v = (ax + 1) % 3, (ax + 2) % 3
            for sg in (-1, 1):
                def k(a1, a2): t = [0, 0, 0]; t[ax] = sg; t[u] = a1; t[v] = a2; return V[(*t, ax)]
                a, b, c1, d = k(-1, -1), k(1, -1), k(1, 1), k(-1, 1); F += [[a, b, c1], [a, c1, d]]
            for s1 in (-1, 1):                                    # фаски на ребрах уздовж осі ax
                for s2 in (-1, 1):
                    def e(s0, w): t = [0, 0, 0]; t[ax] = s0; t[u] = s1; t[v] = s2; return V[(*t, w)]
                    F += [[e(-1, u), e(1, u), e(1, v)], [e(-1, u), e(1, v), e(-1, v)]]
        for x in (-1, 1):
            for y in (-1, 1):
                for z in (-1, 1): F.append([V[(x, y, z, 0)], V[(x, y, z, 1)], V[(x, y, z, 2)]])
    P = np.array(P, float); F = np.array(F, int); n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); m = P[F].mean(1); bad = (n * m).sum(1) < 0; F[bad] = F[bad][:, [0, 2, 1]]
    if M is not None: P = P @ np.asarray(M, float).T
    return Part(P + np.asarray(c, float), F, None, mat, zone, ang=60, **kw)

def stud(c, s, mat, zone):
    """світлодіод: зрізана пірамідка лицем до −Z"""
    x, y, z = s; q4 = ((-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5)); P = [(a * x, b * y, 0) for a, b in q4] + [(a * x * .76, b * y * .72, -z) for a, b in q4]
    F = [[4, 6, 5], [4, 7, 6]] + [t for i in range(4) for j in [(i + 1) % 4] for t in ([i, 4 + j, j], [i, 4 + i, 4 + j])]; return Part(np.array(P) + np.asarray(c, float), F, None, mat, zone, ang=60).outward()

# ── обрізання поверхні за функцією (отвори) ───────────────────────────────────
def clip(p, f):
    """лишити частину деталі, де f ≥ 0 (f — значення у вершинах). Повертає деталь і впорядковані петлі країв нового отвору (індекси вершин)"""
    f = np.asarray(f, float); f = np.where(abs(f) < 1e-9, 1e-9, f); P, N, UV = list(p.P), list(p.N), list(p.UV); F = []; cut = {}; seg = []
    def cr(a, b):
        k = (min(a, b), max(a, b))
        if k not in cut: t = f[k[0]] / (f[k[0]] - f[k[1]]); cut[k] = len(P); P.append(p.P[k[0]] * (1 - t) + p.P[k[1]] * t); N.append(unit(p.N[k[0]] * (1 - t) + p.N[k[1]] * t)); UV.append(p.UV[k[0]] * (1 - t) + p.UV[k[1]] * t)
        return cut[k]
    for a, b, c in p.F:
        s = (f[a] > 0, f[b] > 0, f[c] > 0)
        if all(s): F.append([a, b, c]); continue
        if not any(s): continue
        while not (s[0] and not s[2]) : a, b, c = b, c, a; s = (s[1], s[2], s[0])
        if s[1]: x, y = cr(b, c), cr(c, a); F += [[a, b, x], [a, x, y]]; seg.append((x, y))
        else: x, y = cr(a, b), cr(c, a); F.append([a, x, y]); seg.append((x, y))
    nx = dict(seg); loops = []
    while nx:
        k = next(iter(nx)); l = [k]
        while l[-1] in nx: l.append(nx.pop(l[-1]))
        loops.append(l)
    r = p.copy(); r.P, r.N, r.UV = np.array(P), np.array(N), np.array(UV); r.F = np.array(F, int); return r, loops

class Mesh(list):
    """накопичувач деталей одного меша"""
    def add(s, *ps):
        for p in ps:
            if isinstance(p, Part): s.append(p)
            elif p is not None: s.add(*p)
        return s
    def mir(s, *ps):
        """деталь і її дзеркальна копія"""
        for p in ps:
            if isinstance(p, Part): s.append(p); s.append(p.mirror())
            elif p is not None: s.mir(*p)
        return s
    def tris(s): return sum(len(p.F) for p in s)

# ══════════════════════════════════════════════════════════════════════════════
#  3. КУЗОВ: монокок із носом, капот двигуна з бічними понтонами, повітрозабірники
# ══════════════════════════════════════════════════════════════════════════════
# ── монокок: лінії вздовж машини (z: значення) ──
TUB = dict(
    top=L(2.93, .232, 2.80, .272, 2.6, .330, 2.4, .386, 2.2, .440, 2.0, .490, 1.8, .533, 1.6, .567, 1.4, .593, 1.2, .613, 1.0, .630, .8, .644, .6, .653, .3, .660, .0, .661, -.15, .655, -.28, .634, -.45, .585),
    bot=L(2.93, .176, 2.80, .158, 2.6, .164, 2.4, .186, 2.2, .216, 2.0, .244, 1.8, .258, 1.6, .248, 1.4, .214, 1.2, .160, 1.0, .105, .8, .068, .6, .052, -.45, .052),
    w=L(2.93, .104, 2.80, .110, 2.6, .121, 2.4, .134, 2.2, .149, 2.0, .166, 1.8, .186, 1.6, .207, 1.4, .230, 1.2, .254, 1.0, .279, .8, .303, .6, .325, .4, .340, .2, .347, .0, .347, -.15, .338, -.28, .318, -.45, .27),
    vee=L(2.93, .86, 2.6, .80, 2.2, .70, 1.9, .60, 1.5, .56, 1.1, .62, .8, .74, .5, .85, -.45, .85),      # ширина низу відносно ширини верху (V-подібний кіль)
    flat=L(2.93, .55, 2.6, .60, 2.2, .70, 1.8, .78, 1.2, .82, .6, .84, -.45, .80))                          # наскільки широкий плаский верх
TIPZ, TIPR = 2.815, .115
def tub_srf():
    zs = [TIPZ + TIPR * math.sin(math.radians(a)) for a in (90, 84, 72, 57, 40, 20, 0)] + [2.73, 2.62, 2.5, 2.37, 2.24, 2.11, 1.98, 1.85, 1.72, 1.59, 1.46, 1.33, 1.2, 1.07, .94, .81, .68, .55, .42, .29, .16, .03, -.10, -.23, -.35, -.45]
    C = []
    for z in zs:
        T = {k: float(f(z)) for k, f in TUB.items()}; k = math.sqrt(max(0, 1 - ((z - TIPZ) / TIPR) ** 2)) if z > TIPZ else 1.0; k = max(k, .02)
        yc = mix(.5, .42, 0) * (T['top'] + T['bot']); h = (T['top'] - T['bot']) * mix(.25, 1, k) if k < 1 else T['top'] - T['bot']; h = (T['top'] - T['bot']) * k; yt, yb = yc + h / 2, yc - h / 2; w = T['w'] * k; b = w * T['vee']; f = T['flat']
        half = [(0, yt), (.5 * f * w, yt), (f * w, yt - .012 * h), (1.0 * w, yt - .105 * h), (1.03 * w, yt - .36 * h), (mix(w, b, .55) * 1.01, yt - .68 * h), (b * .97, yb + .10 * h), (b * .62, yb), (0, yb)]
        C.append([(x, y, z) for x, y in half] + [(-x, y, z) for x, y in half[-2:0:-1]])
    C = np.array(C)
    for k in range(3): D = C.copy(); D[8:-1] = (C[7:-2] + 2 * C[8:-1] + C[9:]) / 4; C = D
    return Srf(C, 'cc', 'p')

# ── отвір кабіни (вид зверху): > 0 — зовні ──
def cockpit_f(P):
    x, y, z = abs(P[:, 0]), P[:, 1], P[:, 2]; w = L(.56, .186, .3, .222, .1, .238, -.1, .240, -.36, .225)(z)
    f = np.where(z > .52, (np.sqrt((x / .190) ** 2 + ((z - .52) / .185) ** 2) - 1) * .185, x - w); f = np.maximum(f, -.36 - z); return np.where(y < .5, 1.0, f)

# ── капот + понтон: рядки керуючих точок від осі машини вниз до підлоги; кожен — (x(z), y(z)) ──
ROWS = [
    (L(0, 0), L(-.29, .974, -.36, .986, -.50, .986, -.70, .970, -1.0, .942, -1.4, .903, -1.9, .856)),
    (L(-.29, .074, -.50, .060, -.70, .034, -.90, .012, -1.1, .0050, -1.9, .0042), L(-.29, .973, -.36, .985, -.50, .985, -.70, .969, -1.0, .941, -1.4, .902, -1.9, .855)),
    (L(-.29, .116, -.50, .100, -.70, .066, -.90, .030, -1.1, .0105, -1.3, .0062, -1.9, .0048), L(-.29, .950, -.36, .958, -.50, .952, -.70, .925, -.9, .892, -1.1, .862, -1.4, .822, -1.9, .768)),
    (L(-.29, .134, -.50, .130, -.70, .108, -.90, .070, -1.1, .040, -1.3, .024, -1.6, .015, -1.9, .010), L(-.29, .880, -.50, .872, -.70, .842, -.9, .800, -1.1, .765, -1.3, .735, -1.6, .694, -1.9, .655)),
    (L(-.29, .148, -.50, .160, -.70, .160, -.90, .136, -1.1, .108, -1.3, .086, -1.6, .066, -1.9, .056), L(-.29, .782, -.50, .766, -.70, .730, -.9, .690, -1.1, .650, -1.3, .617, -1.6, .580, -1.9, .556)),
    (L(-.29, .196, -.50, .216, -.70, .226, -.90, .206, -1.1, .178, -1.3, .149, -1.6, .117, -1.9, .096), L(-.29, .676, -.50, .662, -.70, .630, -.9, .588, -1.1, .545, -1.3, .510, -1.6, .476, -1.9, .462)),
    (L(.45, .285, .10, .285, -.29, .272, -.50, .288, -.70, .288, -.90, .258, -1.1, .220, -1.3, .182, -1.6, .138, -1.9, .107), L(.45, .612, .10, .618, -.10, .632, -.29, .646, -.50, .626, -.70, .586, -.9, .539, -1.1, .493, -1.3, .457, -1.6, .425, -1.9, .417)),
    (L(.45, .335, .0, .345, -.3, .345, -.50, .352, -.70, .345, -.90, .308, -1.1, .262, -1.3, .214, -1.6, .158, -1.9, .118), L(.45, .618, .2, .624, 0, .626, -.15, .624, -.3, .612, -.50, .582, -.70, .540, -.9, .490, -1.1, .442, -1.3, .404, -1.6, .374, -1.9, .372)),
    (L(.45, .520, .2, .540, .0, .555, -.3, .562, -.50, .546, -.70, .500, -.90, .430, -1.1, .350, -1.3, .274, -1.6, .184, -1.9, .128), L(.45, .616, .2, .614, 0, .602, -.3, .566, -.50, .524, -.70, .470, -.9, .406, -1.1, .344, -1.3, .296, -1.6, .272, -1.9, .295)),
    (L(.45, .690, .2, .722, .0, .738, -.3, .738, -.50, .714, -.70, .660, -.90, .570, -1.1, .455, -1.3, .342, -1.6, .213, -1.9, .134), L(.45, .612, .2, .607, 0, .586, -.3, .532, -.50, .478, -.70, .408, -.9, .333, -1.1, .264, -1.3, .216, -1.6, .208, -1.9, .318)),
    (L(.45, .762, .2, .782, .0, .792, -.3, .790, -.50, .765, -.70, .710, -.90, .618, -1.1, .492, -1.3, .368, -1.6, .228, -1.9, .134), L(.45, .572, .2, .556, 0, .525, -.3, .456, -.50, .396, -.70, .322, -.9, .248, -1.1, .188, -1.3, .152, -1.6, .166, -1.9, .292)),
    (L(.45, .762, .2, .745, .0, .736, -.3, .733, -.50, .722, -.70, .686, -.90, .608, -1.1, .492, -1.3, .374, -1.6, .238, -1.9, .124), L(.45, .490, .2, .446, 0, .395, -.3, .322, -.50, .270, -.70, .212, -.9, .162, -1.1, .127, -1.3, .114, -1.6, .142, -1.75, .196, -1.9, .272)),
    (L(.45, .600, .2, .530, .0, .530, -.3, .585, -.50, .636, -.70, .648, -.90, .598, -1.1, .492, -1.3, .378, -1.6, .243, -1.9, .105), L(.45, .440, .2, .365, 0, .285, -.3, .204, -.50, .166, -.70, .136, -.9, .114, -1.1, .100, -1.3, .098, -1.6, .132, -1.75, .186, -1.9, .260)),
    (L(.45, .338, .2, .360, .0, .400, -.3, .500, -.50, .590, -.70, .634, -.90, .596, -1.1, .492, -1.3, .380, -1.6, .246, -1.9, .070), L(.45, .436, .2, .270, 0, .176, -.3, .122, -.50, .106, -.70, .096, -.9, .088, -1.1, .082, -1.3, .084, -1.6, .126, -1.75, .182, -1.9, .255)),
    (L(.45, .318, .2, .335, .0, .385, -.3, .498, -.50, .592, -.70, .640, -.90, .596, -1.1, .492, -1.3, .380, -1.6, .246, -1.9, .0), L(.45, .420, .2, .150, 0, .058, -1.3, .062, -1.6, .122, -1.75, .180, -1.9, .253))]
ZUP = [-.290, -.302, -.322, -.350, -.388, -.436, -.494, -.560, -.632, -.708, -.786, -.866, -.946, -1.026, -1.106, -1.186, -1.266, -1.346, -1.426, -1.506, -1.588, -1.670, -1.752, -1.830, -1.900, -1.960]
ZLO = [.450, .438, .410, .360, .290, .200, .095, -.025, -.155, -.295, -.435, -.565, -.685, -.795, -.895, -.990, -1.080, -1.167, -1.254, -1.342, -1.432, -1.526, -1.626, -1.732, -1.846, -1.960]
WLO = [0, 0, 0, 0, 0, 0, .5] + [1] * 8                          # до якого з двох списків станцій належить рядок
ZEND = [-1.800, -1.803, -1.838, -1.880, -1.925, -1.955] + [-1.96] * 9    # задня кромка плавника скошена
LIPZ = [0] * 7 + [-.022, -.028, -.044, -.046, -.016, .012, .020, .020]     # нижня губа забірника трохи попереду верхньої
DIVE = {5: .014, 6: .036}                                          # передній край капота вздовж кабіни пірнає під поверхню монокока — чиста лінія перетину
def cover_srf():
    C = []; M = len(ZUP)
    for i in range(M):
        row = []
        for k, (fx, fy) in enumerate(ROWS):
            z = mix(ZUP[i], ZLO[i], WLO[k]) + LIPZ[k] * max(0, 1 - (ZLO[0] - ZLO[i]) / .40) ** 2; z += (ZEND[k] + 1.96) * float(smooth(17, M - 1, i)); row.append((float(fx(z)), float(fy(z)) - DIVE.get(k, 0) * (1, .5, .12)[i] if i < 3 else float(fy(z)), z))
        C.append(row)
    C = np.array(C)
    for k in range(9): D = C.copy(); D[1:-1] = (C[:-2] + 2 * C[1:-1] + C[2:]) / 4; w = (np.clip((np.arange(M) - 2) / 4, 0, 1) * np.clip((M - 1 - np.arange(M)) / 3, 0, 1))[:, None, None]; C = C * (1 - w) + D * w
    C[:, 0, 0] = 0; return Srf(np.concatenate([C[:, 1:2] * A(-1, 1, 1), C], 1), 'cc', 'fc')
NR = len(ROWS); KA, KT = 4.62, 3.7                             # рядок, де закінчується отвір над головою; рядок, нижче якого хвіст відкритий
def vrow(k): m = NR - 2; return float(np.interp(k, list(range(m)) + [m, m + 1], list(range(m)) + [m - 1 / 3, m])) / m      # параметр v (точка Гревіля), біля якого поверхня проходить повз рядок k

def ring_normals(R):
    """зовнішні нормалі замкненої плоскої петлі (площина xy)"""
    d = np.roll(R, -1, 0) - np.roll(R, 1, 0); n = np.stack([d[:, 1], -d[:, 0], 0 * d[:, 0]], 1); n = unit(n); c = R.mean(0)
    return n if ((R - c) * n).sum() > 0 else -n

def inset(Ro, T, d, blur=.012, n=400):
    """внутрішня петля губи: зсув петлі Ro всередину на d (по точках), порахований на рівномірному кроці й згладжений; дотичні T згладжуються так само"""
    l = np.linalg.norm(np.roll(Ro, -1, 0) - Ro, axis=1); s = np.r_[0, np.cumsum(l)]; t = np.arange(n) * s[-1] / n; w = lambda X: np.stack([np.interp(t, s, np.r_[x, x[:1]]) for x in np.asarray(X, float).T], 1); k = np.fft.rfftfreq(n, s[-1] / n)
    g = lambda X, b: np.fft.irfft(np.fft.rfft(X, axis=0) * np.exp(-2 * (math.pi * k * b) ** 2)[:, None], n, axis=0); back = lambda X: np.stack([np.interp(s[:-1], np.r_[t, s[-1]], np.r_[x, x[:1]]) for x in X.T], 1)
    U = w(Ro); I = g(U - unit(g(ring_normals(U), blur)) * w(np.asarray(d, float)[:, None]), blur * .4); return back(I), unit(back(g(w(unit(T)), blur)))

def intake(Ro, T, Ri, depth, mat, zone, shrink=.8, lip=.020, nl=7, nd=4, fwd=None):
    """повітрозабірник: зовнішня петля Ro (край кузова, T — дотична вперед) → заокруглена губа → внутрішня петля Ri → темний канал"""
    F = A(0, 0, 1) if fwd is None else A(*fwd); n = len(Ro); c = Ri.mean(0); T = unit(T)
    if LOD == 2: return [poly_fan(Ro - F * .004, BLACK, zone, F)]
    K = [Ro, Ro + T * lip * .45, Ro * .62 + Ri * .38 + T * lip * .62 + F * lip * .38, Ro * .2 + Ri * .8 + F * lip * .95, Ri + F * lip * .25, Ri - F * lip * .9, Ri - F * .07, c + (Ri - c) * mix(1, shrink, .5) - F * depth * .55, c + (Ri - c) * shrink - F * depth]
    S = Srf(np.array(K), 'cc', 'p'); us = np.r_[np.linspace(0, .56, q(nl, 2) + 1), np.linspace(.56, 1, q(nd, 1) + 1)[1:]]; v = np.arange(n) / n
    # петлі не перепараметризуємо: у точках сітки сплайн по колу має давати самі точки
    B = bbase(len(K), us); P = np.einsum('ui,ijk->ujk', B, np.array(K)); e = 1e-4; Pu = (np.einsum('ui,ijk->ujk', bbase(len(K), np.clip(us + e, 0, 1)), np.array(K)) - np.einsum('ui,ijk->ujk', bbase(len(K), np.clip(us - e, 0, 1)), np.array(K)))
    Pv = np.roll(P, -1, 1) - np.roll(P, 1, 1); N = unit(np.cross(Pu, Pv)); k0 = q(nl, 2)
    if (N[k0 // 2] @ F).sum() < 0: N = -N
    m = np.zeros((len(us) - 1, n), bool); m[:k0] = True; g = grid(P, mat, zone, N, False, True, mask=m); d = grid(P, BLACK, zone, N, False, True, mask=~m); return [g, d, poly_fan(P[-1], BLACK, zone, F)]

def put(arr, x, d):
    """вставити у відсортований ряд параметрів пару x−d, x+d (вузька смужка-шов), прибравши сусідів, що заважають"""
    arr = np.asarray(arr); arr = arr[(abs(arr - x) > d * 3) | (arr == arr[0]) | (arr == arr[-1])]; return np.sort(np.r_[arr, x - d, x + d])
def strip(arr, x, d): return (arr[:-1] > x - d * 1.01) & (arr[1:] < x + d * 1.01)      # які клітинки — шов

def louvres(S, u0, u1, v0, v1, n, h=.0085):
    """ряд зябер: кожне — похила пластинка, що піднімається над кузовом і обривається темною щілиною назад"""
    m = q(12, 4); w = np.r_[v0 - .0015, np.linspace(v0, v1, m + 1), v1 + .0015]; t = np.linspace(0, 1, m + 1); e = np.r_[0, np.clip(1 - abs(2 * t - 1) ** 7, 0, 1) ** .8, 0]; hide = np.r_[-.0022, np.zeros(m + 1), -.0022]; out = []
    for i in range(n):
        ua, ub = mix(u0, u1, i / n), mix(u0, u1, (i + 1) / n); T = np.array([0, .22, .5, .8, 1.0]); us = mix(ua, ub, T); P, N = S.P(us, w), S.N(us, w); N = N if N[1, m // 2, 1] > 0 else -N
        lo = 0 if i == 0 else -h * .55; H = mix(lo, h * .66, np.sin(T * math.pi / 2) ** 1.1)[:, None] * e[None] + hide[None]; X = P + N * H[..., None]; NN = gridN(X); NN = NN if (NN * N).sum() > 0 else -NN; g = grid(X, PAINT, Z_POD, NN); g.skirt = np.arange(5)[:, None] * (m + 3) + np.clip(np.arange(m + 3), 1, m + 1)[None]; out.append(g)
        lo2 = -h * .55 if i < n - 1 else -.002; Y = np.stack([X[-1], P[-1] + N[-1] * (lo2 * e + hide)[:, None]]); d = unit(S.P([min(ub + .01, 1)], w)[0] - S.P([ub], w)[0]); out.append(grid(Y, BLACK, Z_POD, np.repeat(d[None], 2, 0)))
    return out

def body(B):
    # ── монокок ──
    S = tub_srf(); nu, nv = q(62, 12), q(20, 4); u = S.su(nu, k=.55); v = S.sv(nv, 0, .5, k=.62); seams = []
    if LOD < 2: z = S.P(u, [0.0])[:, 0, 2]; mid = (z[1:] + z[:-1]) / 2; u = np.sort(np.r_[u, ((u[1:] + u[:-1]) / 2)[(mid > -.38) & (mid < .80)]])      # край кабіни — гладкий і зблизька, і з очей пілота
    if LOD == 0:
        for z in (1.955, 1.30):
            x = S.u_at_z(z, .1); d = .0013 / abs(S.P([x + .001], [.1])[0, 0, 2] - S.P([x], [.1])[0, 0, 2]) * .001; u = put(u, x, d); seams.append((x, d))
    v = np.r_[v, 1 - v[-2:0:-1]]; k0 = len(v) // 2; P, N = S.P(u, v), S.N(u, v); N = -N if N[len(u) // 2, 0, 1] < 0 else N; N[0] = A(0, 0, 1); P[:, [0, k0], 0] = 0; N[:, [0, k0], 0] = 0; N = unit(N); m = np.zeros((len(u) - 1, len(v)), bool)
    for i, (x, d) in enumerate(seams):
        r = strip(u, x, d)[:, None] & np.ones((1, len(v)), bool)
        if i == 1: r &= (P[None, 0, :, 0] * 0 + np.minimum(np.arange(len(v)), len(v) - 1 - np.arange(len(v))) < len(v) * .17)[0][None]        # шов накладки — лише зверху
        m |= r
    t = grid(P, PAINT, Z_NOSE, N, False, True, mask=~m); t, loops = clip(t, cockpit_f(t.P)); B.add(t); B.loop = max(loops, key=len); B.tub = t
    if m.any(): B.add(grid(P, BLACK, Z_NOSE, N, False, True, mask=m))
    # ── капот і понтони ──
    S = cover_srf(); B.cover = S; nu, nv = q(76, 15), q(52, 11); u = S.su(nu, k=.45); lv = (vrow(7.5), vrow(8.7)); keys = [vrow(k) for k in (2.8, KT, KA, 7, 13)] + (list(lv) if LOD == 0 else []); v = S.sv(nv, k=.5, extra=keys, u=np.r_[np.zeros(9), np.full(5, .03), np.linspace(0, 1, 25)]); lu = [S.u_at_z(z, vrow(8.1)) for z in (-.045, -.50)]
    if LOD == 0:
        for x in lu: i = int(np.argmin(abs(u - x))); u[i] = x
        us, ds, vs, dv, uf = S.u_at_z(-.505, 0), .0010, vrow(5.9), .0007, S.u_at_z(.235, vrow(9.3)); u = put(put(u, us, ds), uf, .0011); v = put(v, vs, dv)
    P, N = S.P(u, v), S.N(u, v); P[:, 0, 0] = 0; N[:, 0, 0] = 0; N = unit(N)
    if N[len(u) // 2, len(v) // 2, 0] < 0: N = -N
    uc, vc = (u[:-1] + u[1:]) / 2, (v[:-1] + v[1:]) / 2; m = np.zeros((len(uc), len(vc)), bool); hole = m.copy()
    if LOD == 0:
        m |= strip(u, us, ds)[:, None] & (vc < vs + dv)[None]; m |= strip(v, vs, dv)[None] & ((uc > us) & (uc < .86))[:, None]; m |= strip(u, uf, .0011)[:, None] & ((vc > vrow(6.5)) & (vc < vrow(12.4)))[None]
        hole = ((uc > lu[0]) & (uc < lu[1]))[:, None] & ((vc > lv[0]) & (vc < lv[1]))[None]; B.mir(louvres(S, lu[0], lu[1], lv[0], lv[1], 11)); B.mir(grid(P, BLACK, Z_COVER, N, mask=m & ~hole))
    if LOD == 1:                                                   # зябра здалеку — просто темні щілини трохи над поверхнею
        w = np.linspace(lv[0], lv[1], 5); w[1:-1] += (lv[1] - lv[0]) * A(-.06, 0, .06)
        for i in range(10): t = [mix(lu[0], lu[1], (i + k) / 10) for k in (.52, .98)]; X, NN = S.P(t, w), S.N(t, w); NN = NN if NN[0, 2, 1] > 0 else -NN; B.mir(grid(X + NN * .0016, BLACK, Z_POD, NN))
    pod = np.zeros_like(m); zc = (P[:-1, :-1, 2] + P[1:, 1:, 2]) / 2; pod[:, vc > vrow(5.9)] = True; pod &= zc > -1.45      # понтон / капот — різні зони лівреї
    B.mir(grid(P, PAINT, Z_COVER, N, mask=~m & ~hole & ~pod)); B.mir(grid(P, PAINT, Z_POD, N, mask=~m & ~hole & pod)); iv = lambda k: int(np.argmin(abs(v - vrow(k))))
    # забірник понтона
    a, b = iv(7), iv(13); R = P[0, a:b + 1]; T = P[0, a:b + 1] - S.P([.004], v[a:b + 1])[0]; m = q(8, 3); s = np.linspace(0, 1, m + 2)[1:-1, None]; back = R[-1] * (1 - s) + R[0] * s; Ro = np.vstack([R, back]); T = np.vstack([T, np.repeat(A(0, 0, 1)[None], m, 0)]); Ri, T = inset(Ro, T, np.r_[np.full(len(R), .019), np.full(m, .008)]); B.mir(intake(Ro, T, Ri, .42, PAINT, Z_POD, .82))
    # забірник над головою
    b = iv(KA); R = P[0, :b + 1]; T = R - S.P([.004], v[:b + 1])[0]; full = np.vstack([R, (R * A(-1, 1, 1))[:0:-1]]); TT = np.vstack([T, (T * A(-1, 1, 1))[:0:-1]]); c = A(0, .872, -.29); th = np.arctan2(full[:, 1] - c[1], full[:, 0]); ct, sn = np.cos(th), np.sin(th)
    rx, ry = .100, np.where(sn > 0, .081, .066); p = 2.6; r = (abs(ct / rx) ** p + abs(sn / ry) ** p) ** (-1 / p); r = r * (1 - .10 * np.clip(-sn, 0, 1) * abs(ct)); Ri = np.stack([c[0] + ct * r, c[1] + sn * r, full[:, 2]], 1); B.add(intake(full, TT, Ri, .30, PAINT, Z_COVER, .78, lip=.024))
    # хвіст: задня кромка плавника і горловина випуску гарячого повітря
    k3 = iv(KT); e = P[-1, :k3 + 1]; B.add(grid(np.stack([e, e * A(-1, 1, 1)], 1), PAINT, Z_COVER, np.repeat(np.repeat(A(0, 0, -1)[None, None], len(e), 0), 2, 1), face=(0, 0, -1)))
    R = P[-1, k3:]; full = np.vstack([R, (R * A(-1, 1, 1))[-2 if R[-1, 0] < 1e-3 else -1::-1]]); T = np.repeat(A(0, 0, -1)[None], len(full), 0); B.add(intake(full, T, full - ring_normals(full) * .006, .16, PAINT, Z_COVER, .92, lip=.007, fwd=(0, 0, -1)))

# ══════════════════════════════════════════════════════════════════════════════
#  4. АЕРОДИНАМІКА: переднє крило, днище з дифузором, заднє крило
# ══════════════════════════════════════════════════════════════════════════════
# ── переднє крило: спільна вигнута лінія, розрізана на 4 елементи зі щілинами ──
FW_ZL = L(0, 2.945, .15, 2.938, .3, 2.912, .5, 2.866, .7, 2.812, .85, 2.768, .96, 2.735); FW_ZT = L(0, 2.36, .15, 2.348, .3, 2.326, .5, 2.306, .7, 2.300, .85, 2.308, .96, 2.325)
FW_YL = L(0, .120, .12, .107, .25, .090, .45, .087, .65, .098, .80, .112, .96, .132); FW_YT = L(0, .330, .15, .318, .3, .300, .5, .288, .7, .291, .85, .304, .96, .325)
FW_EL = [(0, .315, .0165), (.285, .545, .0135), (.515, .775, .0125), (.745, 1.0, .0115)]
def ep_x(z): return .936 + .040 * smooth(2.80, 2.28, z)      # внутрішня поверхня кінцевої пластини: ззаду відхилена назовні
def fw_c(x, s):
    g = .24 * s + .76 * s ** 2.05; tip = .040 * np.clip((x - .85) / .11, 0, 1) ** 2.2
    return np.array([x + (ep_x(FW_ZL(x) + (FW_ZT(x) - FW_ZL(x)) * s) - .96) * smooth(.45, .96, x), FW_YL(x) + (FW_YT(x) - FW_YL(x)) * g + tip * (1 - .35 * s), FW_ZL(x) + (FW_ZT(x) - FW_ZL(x)) * s], float)
def front_wing(B):
    for i, (a, b, th) in enumerate(FW_EL):
        n = q(46, 8) if i == 0 else q(20, 4); x0 = -.962 if i == 0 else .085; t = np.linspace(0, 1, n + 1); xs = x0 + (.962 - x0) * t
        if i == 0: h = np.linspace(0, 1, n // 2 + 1); h = (h * .55 + .45 * np.sin(h * math.pi / 2)) * .962; xs = np.r_[-h[::-1], h[1:]]
        else: t = t * .5 + .5 * np.sin(t * math.pi / 2); xs = x0 + (.962 - x0) * t
        st = []
        for x in xs:
            sg = -1 if x < 0 else 1; p = lambda s: fw_c(abs(x), s) * A(sg, 1, 1)
            def nn(s): d = p(min(s + .01, 1)) - p(max(s - .01, 0)); return unit(A(0, -d[2], d[1]))
            le = p(a) + nn(a) * (0 if i == 0 else .0135); te = p(b); up = nn((a + b) / 2); c = (p((a + b) / 2) - (le + te) / 2) @ up; st.append(dict(le=le, te=te, up=up, t=th, c=c - .001))
        w = wing(st, PAINT, Z_FWMAIN if i == 0 else Z_FWFLAP, 8, te=.0022, caps=(False, False)); (B.add if i == 0 else B.mir)(w)
    # кінцева пластина: вигнута, передня кромка скошена
    na, nb = q(18, 4), q(11, 2); a = np.linspace(0, 1, na + 1) ** 1.15; b = np.linspace(0, 1, nb + 1) ** 1.45; M = np.zeros((na + 1, nb + 1, 3)); top = L(0, .128, .05, .164, .14, .216, .3, .280, .55, .332, .8, .345, 1, .340); bot = L(0, .070, .05, .060, .15, .055, .5, .051, 1, .050)
    for i, s in enumerate(a):
        for j, t in enumerate(b): z = mix(2.768 - .022 * max(0, (.42 - t) / .42) ** 2.2 - .024 * max(0, 1 - t / .13) ** 2.2 - .030 * max(0, (t - .42) / .58) ** 2.0, 2.266 + .030 * t + .010 * max(0, (.25 - t) / .25) ** 2, s); M[i, j] = (ep_x(z) + .006 + .012 * (t - .45) ** 2 * 4 * (.3 + .7 * s) * .5, mix(float(bot(s)), float(top(s)), t), z)
    B.mir(sheet(M, .010, PAINT, Z_FWEND, out=(1, 0, 0)))
    if LOD == 2: return
    # підошва пластини і дефлектор (diveplane)
    a = np.linspace(0, 1, q(9, 4) + 1); b = np.linspace(0, 1, q(3, 2) + 1); M = np.array([[(ep_x(z) + .004 + (.998 - ep_x(z) - .006) * t * float(smooth(-.05, .30, s)), .052 + .018 * t * t + .010 * (1 - s), z) for t in b] for s in a for z in [mix(2.70, 2.262, s)]]); B.mir(sheet(M, .006, CARBON, Z_FWEND))
    yd = L(0, .118, .4, .138, .75, .178, 1, .232); M = np.array([[(ep_x(z) + .006 + (.9975 - ep_x(z) - .008) * t * float(smooth(-.05, .35, s)), float(yd(s)) - .010 * t, z - .02 * t) for t in b] for s in a for z in [mix(2.655, 2.318, s)]]); B.mir(sheet(M, .0055, PAINT, Z_FWEND))
    # короткі пілони між носом і основною площиною
    M = np.array([[(.058 + .004 * s, mix(.112, .176, t), mix(2.872 - .02 * t, 2.70 - .03 * t, s)) for t in (0, .5, 1)] for s in np.linspace(0, 1, q(6, 2) + 1)]); B.mir(sheet(M, .010, PAINT, Z_NOSE))

# ── днище: верхня поверхня як сітка рядів від кіля до краю ──
FL_X = [L(1.0, .14, -2.2, .10), L(1.0, .30, -1.3, .30, -1.5, .22, -2.2, .20), L(1.0, .45, -.9, .46, -1.2, .42, -1.45, .34, -2.2, .32), L(.95, .59, -.85, .60, -1.05, .575, -1.2, .53, -1.35, .465, -1.5, .43, -2.2, .42),
        L(.9, .705, -.85, .712, -1.05, .678, -1.2, .615, -1.32, .555, -1.45, .520, -1.7, .505, -2.2, .478), L(.85, .770, -.82, .775, -1.0, .748, -1.15, .680, -1.28, .605, -1.40, .567, -1.6, .552, -1.8, .535, -2.2, .490)]
FL_Y = [L(1.03, .085, .8, .11, .4, .090, 0, .080, -1.4, .080, -1.6, .110, -1.8, .176, -2.0, .262, -2.16, .330), L(1.03, .205, .8, .200, .5, .150, .2, .108, -.2, .086, -1.4, .080, -1.6, .110, -1.8, .176, -2.0, .262, -2.16, .330), L(1.0, .265, .8, .252, .5, .184, .2, .118, -.2, .086, -1.4, .079, -1.6, .110, -1.8, .176, -2.0, .262, -2.16, .330),
        L(.95, .281, .75, .262, .5, .199, .2, .120, -.2, .084, -1.4, .078, -1.6, .109, -1.8, .175, -2.0, .260, -2.16, .328), L(.9, .266, .7, .238, .5, .186, .2, .110, -.2, .076, -1.35, .070, -1.6, .102, -1.8, .166, -2.0, .250, -2.16, .318), L(.86, .238, .7, .208, .5, .158, .2, .092, -.2, .060, -1.3, .058, -1.6, .090, -1.8, .152, -2.0, .235, -2.16, .300)]
FL_Z0 = [1.035, 1.025, .995, .945, .885, .835]
def floor_srf():
    s = np.r_[np.linspace(0, .32, 9), np.linspace(.32, 1, 20)[1:]]; C = []
    for t in s: C.append([(float(FL_X[k](z)), float(FL_Y[k](z)), z) for k in range(6) for z in [mix(FL_Z0[k], -2.155, t)]])
    return Srf(C)
def floor_y(S, x, z):
    """висота поверхні днища над точкою (x, z)"""
    u, v = .5, .5
    for _ in range(14):
        p = S.P([u], [v])[0, 0]; e = 1e-3; pu = (S.P([min(u + e, 1)], [v])[0, 0] - S.P([max(u - e, 0)], [v])[0, 0]) / (min(u + e, 1) - max(u - e, 0)); pv = (S.P([u], [min(v + e, 1)])[0, 0] - S.P([u], [max(v - e, 0)])[0, 0]) / (min(v + e, 1) - max(v - e, 0))
        J = np.array([[pu[0], pv[0]], [pu[2], pv[2]]]); d = np.linalg.solve(J, A(x - p[0], z - p[2])); u = min(max(u + d[0], 0), 1); v = min(max(v + d[1], 0), 1)
    return float(S.P([u], [v])[0, 0, 1])
def floor(B):
    S = floor_srf(); B.floor = S; u = S.su(q(58, 12), k=.5); v = S.sv(q(12, 3), k=.35); M = S.P(u, v); N = S.N(u, v); N = N if N[..., 1].mean() > 0 else -N; T = sheet(M, .013, CARBON, Z_FLOOR, N, edges='1011')
    if len(T) > 1: T[1] = T[1].sub(T[1].P[T[1].F][:, :, 2].mean(1) > .15)
    B.mir(T)
    # килева дошка і підошва — щоб знизу не було порожньо
    B.add(box((0, .040, -.21), (.30, .026, 2.42), BLACK, Z_FLOOR, .006)); B.mir(flat_poly([(.0, .050, 1.0), (.30, .050, .98), (.62, .050, .80), (.74, .050, .62), (.755, .050, -.82), (.56, .050, -1.30), (.54, .050, -1.50), (0, .050, -1.50)], BLACK, Z_FLOOR, (0, -1, 0)))
    # вертикальні перегородки входу
    for x0, out, zf, zb in ((.355, .050, 1.000, .42), (.465, .062, .975, .40), (.575, .078, .940, .38), (.690, .070, .895, .34))[3 if LOD == 2 else 0:]:
        na = q(8, 3); a = np.linspace(0, 1, na + 1); M = []
        for s in a:
            z = mix(zf + .012, zb, s); x = x0 + out * s ** 1.4; yt = floor_y(S, min(x, .765), min(z, zf - .012)) - .003; zz = z + .030 * (1 - s) ** 3; M.append([(x + .012 * (1 - t) * s, mix(.050 + .02 * (1 - s) ** 4, yt, t), mix(zz, z, t)) for t in np.linspace(0, 1, q(3, 2) + 1)])
        B.mir(sheet(M, .0075, CARBON, Z_FLOOR))
    # крайове крильце днища і вирізи перед задніми колесами
    if LOD < 2:
        for z0, z1, w in ((.36, -.16, .030), (-.19, -.74, .030)):
            a = np.linspace(0, 1, q(9, 3) + 1); M = np.array([[(.772 + w * t, .078 + .020 * t * t + .012 * (1 - s) + .010 * s * t, mix(z0, z1, s) + .02 * t) for t in np.linspace(0, 1, q(3, 2) + 1)] for s in a]); B.mir(sheet(M, .005, CARBON, Z_FLOOR))
    # дифузор: бокові стінки й напрямні
    for x0, x1, zf, yb, th in ((.548, .492, -1.52, .055, .009), (.372, .362, -1.66, .075, .007), (.245, .240, -1.70, .080, .007), (.118, .116, -1.74, .085, .007))[:1 if LOD == 2 else 4]:
        a = np.linspace(0, 1, q(7, 2) + 1); M = []
        for s in a: z = mix(zf, -2.150, s); x = mix(x0, x1, s); y = floor_y(S, min(x, .485), z) - .004; M.append([(x, mix(yb + .045 * s * (1 if x0 < .5 else .4), y, t), z) for t in (0, .5, 1)])
        B.mir(sheet(M, th, CARBON, Z_FLOOR))
        if LOD == 1: e = np.array(M[-1]); B.mir(grid(np.stack([e + A(k * th * .6, 0, 0) for k in (-1, 0, 1)]), CARBON, Z_FLOOR, np.repeat(unit(np.array([(-.8, .2, -.6), (0, .35, -1), (.8, .2, -.6)]))[:, None], len(e), 1)))      # задня кромка ловить світло — ззаду видно ритм стінок

# ── заднє крило: елементи «перекочуються» у кінцеві пластини через заокруглені кути ──
RW_Y, RW_R, RW_XS = .862, .098, .402
def rw_line(s, h, sag):
    """лінія вздовж розмаху на висоті h над базовою: рівна середина → чверть еліпса → кінцева пластина. Повертає точку (z = 0), нормаль і |s|"""
    a, g = abs(s), 1 if s >= 0 else -1; b = max(RW_R + h, .004)
    if a <= 1: x, y, nx, ny = RW_XS * a, RW_Y + h - sag * (1 - a * a), 0, 1
    elif a <= 2: f = (a - 1) * math.pi / 2; x, y, nx, ny = RW_XS + RW_R * math.sin(f), RW_Y + h - (RW_R + h) * (1 - math.cos(f)), b * math.sin(f), RW_R * math.cos(f)
    else: y = RW_Y - RW_R - (a - 2) * .07; x, nx, ny = float(RWE_X(y)), 1, 0
    return A(x * g, y, 0), unit(A(nx * g, ny, 0)), a
RWE_ZF = L(.82, -1.924, .764, -1.925, .70, -1.940, .58, -1.965, .46, -1.970, .34, -1.945, .16, -1.900); RWE_ZR = L(.82, -2.425, .57, -2.425, .51, -2.402, .44, -2.330, .37, -2.285, .27, -2.262, .16, -2.215)
RWE_X = L(.80, .500, .66, .499, .52, .488, .40, .480, .16, .476)
def rear_wing(B):
    half = np.r_[np.linspace(0, 1, q(9, 2) + 1), np.linspace(1, 2, q(9, 2) + 1)[1:], [2.12, 3] if LOD < 2 else []]; ss = np.r_[-half[:0:-1], half]
    # закрилок стоїть круто (≈48°): нік на ньому читається і спереду, і з камери за машиною
    for zl, hl, zt, ht, th, c, zl2, zt2, sp in ((-1.955, -.112, -2.222, -.070, .0245, -.019, -1.926, -2.212, .020), (-2.226, -.050, -2.352, .094, .0150, -.015, -2.208, -2.424, .012)):
        st = []
        for s in ss:
            (pl, nl, a), (pt, nt, _) = rw_line(s, hl, sp), rw_line(s, ht, sp); w = float(smooth(1.0, 1.95, a)); o = float(smooth(2, 2.12, a)); zm = (zl2 + zt2) / 2; f = lambda z, z2: A(0, 0, mix(z, z2 + (zm - z2) * .3 * o, w)); st.append(dict(le=pl + f(zl, zl2), te=pt + f(zt, zt2), up=unit(nl + nt), t=mix(mix(th, .0118, w), .0060, o), c=c * (1 - w)))
        B.add(wing(st, PAINT, Z_RW, 9, te=.003, caps=(False, False)))
    # кінцеві пластини
    t = np.linspace(0, 1, q(18, 4) + 1); a = np.linspace(0, 1, q(9, 2) + 1); B.mir(sheet([[(float(RWE_X(y)), y, mix(float(RWE_ZF(y)), float(RWE_ZR(y)), s)) for y in mix(RW_Y - RW_R, .165, t)] for s in a], .0121, PAINT, Z_RWEND, out=(1, 0, 0)))
    # нижнє (beam) крило з двох елементів
    for zl, yl, zt, yt, th in ((-1.985, .372, -2.128, .412, .014), (-2.112, .436, -2.232, .508, .011)):
        st = []
        for x in np.linspace(-.480, .480, q(18, 4) + 1): k = 1 - abs(x) / .48; h = .030 * float(smooth(.35, .85, k)) + .018 * (1 - k) ** 2; st.append(dict(le=(x, yl + h, zl), te=(x, yt + h, zt), up=(0, 1, 0), t=th, c=-.010))
        B.add(wing(st, CARBON, Z_RW, 7, caps=(False, False)))
    # два вигнуті пілони («лебедина шия»): від коробки передач уперед і вниз на верх основної площини
    t = np.linspace(0, 1, q(15, 4) + 1); M = []
    front = through([(-1.755, .520), (-1.782, .660), (-1.835, .764), (-1.915, .808), (-1.995, .792), (-2.062, .723)], len(t) - 1); back = through([(-1.880, .500), (-1.882, .650), (-1.905, .730), (-1.940, .758), (-1.980, .754), (-2.022, .721)], len(t) - 1)
    for i in range(len(t)): M.append([(.074 - .006 * t[i], mix(front[i, 1], back[i, 1], w), mix(front[i, 0], back[i, 0], w)) for w in np.linspace(0, 1, q(4, 1) + 1)])
    B.mir(sheet(M, .0085, CARBON, Z_RW, taper=1)); B.add(box((0, .797, -2.168), (.040, .034, .150), CARBON, Z_RW, .012, rot('x', -.24)), box((0, .772, -2.150), (.010, .05, .09), CARBON, Z_RW, .003))      # привід рухомого закрилка
    # червоні смуги на задніх кромках пластин
    n = 12
    for i in range(n if LOD < 2 else 0):
        y = mix(.575, .746, i / (n - 1))
        if LOD == 0: B.mir(stud((float(RWE_X(y)), y, float(RWE_ZR(y)) - .0085), (.0106, .0112, .0042), RAINLIGHT, Z_RWEND))
    if LOD < 2: B.mir(box((.4992, .6605, -2.4275), (.0150, .199, .012), BLACK, Z_RWEND, .003))
    if LOD > 0: B.mir(box((.4992, .6605, -2.4345), (.0110, .186, .004), RAINLIGHT, Z_RWEND))

def crash_box(B):
    """задня деформівна конструкція з червоним ліхтарем"""
    zs = np.linspace(-1.80, -2.462, q(10, 2) + 1); w = L(-1.80, .100, -2.0, .078, -2.2, .060, -2.462, .046); yt = L(-1.80, .440, -2.0, .418, -2.2, .398, -2.462, .388); yb = L(-1.80, .235, -2.0, .262, -2.2, .276, -2.462, .272); P = []
    for z in zs: e = ell(q(20, 6), float(w(z)), float(yt(z) - yb(z)) / 2, 4.2); P.append([(x, y + float(yt(z) + yb(z)) / 2, z) for x, y in e])
    N = gridN(np.array(P), False, True); N = N if (N * (np.array(P) - np.array(P).mean(1, keepdims=True))).sum() > 0 else -N; B.add(grid(P, CARBON, Z_OTHER, N, False, True)); B.add(poly_fan(P[-1], CARBON, Z_OTHER, (0, 0, -1)))
    c = A(0, .330, -2.468); B.add(box(c, (.082, .112, .022), BLACK, Z_OTHER, .008))
    if LOD == 0:
        for i in range(5):
            for j in range(8): B.add(stud(c + A((i - 2) * .0136, (j - 3.5) * .0118, -.0110), (.0106, .0090, .0040), RAINLIGHT, Z_OTHER))
    else: B.add(box(c + A(0, 0, -.0125), (.066, .094, .004), RAINLIGHT, Z_OTHER))
    # вихлоп: труба і два маленькі перепускні
    y, z0, z1 = .512, -1.86, -2.075; n = q(26, 8); pr = [(0, .053), (.10, .0545), (.21, .056), (.2135, .0545), (.2125, .0525), (.15, .050), (.03, .048)][::1 if LOD < 2 else 2]; e = lathe([(-a, r) for a, r in pr[::-1]], n, METAL, Z_OTHER, 'z', (0, 0, 0), 40); R = rot('x', math.radians(-5))
    for p in e: p.xf(R, (0, y, z0)); B.add(p)
    B.add(poly_fan([(.049 * math.cos(t), y + .012 + .049 * math.sin(t), z0 - .035) for t in np.arange(n) * 2 * math.pi / n], BLACK, Z_OTHER, (0, 0, -1)))
    for sx in (1, -1) if LOD < 2 else ():
        for p in lathe([(-a, r) for a, r in ((.10, .0142), (.172, .0150), (.17, .0165), (0, .0165))], q(14, 6), METAL, Z_OTHER, 'z', (sx * .052, .452, -1.875), 40): B.add(p)

# ══════════════════════════════════════════════════════════════════════════════
#  5. ПІДВІСКА, ГАЛЬМІВНІ КОЖУХИ
# ══════════════════════════════════════════════════════════════════════════════
def suspension(B):
    S = lambda *a, **k: B.mir(strut(*a, **k))
    # перед: два поперечні трикутники, штовхач, рульова тяга
    S((.120, .492, 2.055), (.690, .472, 1.835), .062, .0165, flare=.25); S((.165, .505, 1.500), (.690, .472, 1.800), .062, .0165, flare=.25)
    S((.085, .285, 2.040), (.700, .222, 1.840), .066, .0170, flare=.25); S((.120, .262, 1.480), (.700, .222, 1.790), .066, .0170, flare=.25)
    S((.150, .505, 1.830), (.668, .252, 1.815), .040, .0190); LOD < 2 and S((.110, .420, 2.085), (.690, .372, 1.945), .044, .0145)
    # зад: трикутники, штовхач, тяга сходження, піввісь
    S((.085, .492, -1.610), (.600, .478, -1.790), .066, .0170, flare=.25); S((.060, .470, -2.020), (.600, .478, -1.825), .060, .0165, flare=.25)
    S((.120, .205, -1.500), (.610, .205, -1.785), .070, .0175, flare=.2); S((.070, .235, -2.040), (.610, .205, -1.830), .066, .0175, flare=.2)
    S((.105, .520, -1.560), (.588, .245, -1.760), .040, .0190); LOD < 2 and S((.075, .300, -2.080), (.610, .300, -1.965), .044, .0150)
    B.mir(tube([(.070, .345, -1.800), (.61, .358, -1.800)], .021, METAL, Z_SUSP, 12, smoothp=False))
    if LOD < 2: B.mir(lathe([(.10, .046), (.115, .050), (.185, .044), (.215, .024)], q(16, 6), BLACK, Z_SUSP, 'x', (0, .346, -1.80)))
    # гальмівні кожухи всередині ободів (нерухомі)
    for W, xi, dx, r in ((WF, .640, .125, .212), (WR, .585, .150, .214)):
        zc = W['z']; pr = [(xi, .055), (xi + .002, .150), (xi + .010, r - .018), (xi + .026, r), (xi + dx, r), (xi + dx + .004, r - .010), (xi + dx + .004, .05)]; pr = pr if LOD == 0 else [pr[i] for i in ((0, 2, 3, 4, 6) if LOD == 1 else (0, 3, 4))]; B.mir(lathe([(a, b) for a, b in pr], q(34, 8), CARBON, Z_SUSP, 'x', (0, W['y'], zc), 32))
    if LOD < 1:
        # повітрозабірник переднього гальма і крильця
        a = np.linspace(0, 1, q(4, 2) + 1); t = np.linspace(0, 1, q(12, 4) + 1); M = [[(.640 - .034 * (1 - abs(2 * v - 1) ** 3.2) * (1 - .6 * s), mix(.285, .515, v), mix(2.010 - .045 * abs(2 * v - 1) ** 2, 1.82, s)) for v in t] for s in a]; B.mir(sheet(M, .005, CARBON, Z_SUSP)); t = np.linspace(0, 1, q(3, 2) + 1); a = np.linspace(0, 1, q(5, 2) + 1)
        for y, z0, z1, w in ((.165, -1.86, -2.10, .070), (.225, -1.90, -2.13, .075), (.290, -1.93, -2.15, .075)):
            M = [[(.588 - w * v, y + .055 * s * s + .012 * v, mix(z0, z1, s)) for v in t] for s in a]; B.mir(sheet(M, .0055, CARBON, Z_SUSP))
    # крильця-дефлектори над передніми колесами: низько стеляться над внутрішнім плечем шини
    na, nb = q(16, 5), q(4, 1); M = []
    for s in np.linspace(0, 1, na + 1):
        f = math.radians(mix(60, 124, s)); wd = .062 * (.10 + .90 * math.sin(math.pi * min(1, .50 * s ** .8 + .06)) ** .9); R = .3685 + .010 * s; M.append([(.692 + wd * v, .36 + (R + .008 * (1 - v) ** 2) * math.sin(f), FZ + (R + .008 * (1 - v) ** 2) * math.cos(f)) for v in np.linspace(0, 1, nb + 1)])
    B.mir(sheet(M, .0045, CARBON, Z_SUSP))
    if LOD == 2: return
    M = [[(mix(.652, .694, v ** 1.5), mix(.50, .736, v), 1.770 - .050 * v + mix(.024, -.024, w) * (1 - .3 * v)) for v in np.linspace(0, 1, q(6, 2) + 1)] for w in (0, .5, 1)]; B.mir(sheet(M, .006, CARBON, Z_SUSP))

# ══════════════════════════════════════════════════════════════════════════════
#  6. КАБІНА: гало, дзеркала
# ══════════════════════════════════════════════════════════════════════════════
def halo(B):
    pts = [(.250, .640, -.40), (.262, .700, -.325), (.274, .770, -.215), (.280, .815, -.090), (.277, .830, .050), (.258, .830, .215), (.212, .824, .375), (.140, .817, .500), (.060, .812, .566)]; full = pts + [(0, .811, .582)] + [(-x, y, z) for x, y, z in pts[::-1]]
    n = q(20, 6); e = ell(n, .0300, .0245, 2.5); C = through(full, q(60, 14), .4); B.add(sweep(C, e, PAINT, Z_HALO, fixup=True)); 
    # центральна стійка: тонка, обтічна, розширюється донизу
    st = [dict(le=(0, y, zl), te=(0, y, zt), up=(1, 0, 0), t=t) for y, zl, zt, t in ((.812, .598, .540, .030), (.790, .626, .558, .022), (.750, .668, .598, .0185), (.710, .716, .640, .0185), (.675, .764, .680, .022), (.640, .815, .715, .034))]; B.add(ghost(wing(st, PAINT, Z_HALO, 8, caps=(False, False), misc=2)))
    if LOD == 2: return
    # крильце-обтічник над дугою
    m = q(40, 14); D = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]; t = np.linspace(.25, .75, m + 1) * D[-1]; P = np.stack([np.interp(t, D, C[:, i]) for i in range(3)], 1); O = unit(np.cross(dfs(P, 0, False), A(0, 1, 0))); O = O if (O * (P - A(0, .8, .1))).sum() > 0 else -O; r = np.linspace(0, 1, m + 1); w = np.sin(r * math.pi)[:, None] ** .5; e = smooth(-.02, .16, np.minimum(r, 1 - r))[:, None] ** .7; f = lambda y, o: P + A(0, 1, 0) * (.0160 + (y - .0160) * e) + O * (.012 + (o - .012) * e)      # e — кінці сходять у вістря
    B.add(sheet(np.stack([f(.0215, -.014), f(.0300, -.001), f(.0290 + .003 * w, .010 + .010 * w), f(.0235 + .004 * w, .016 + .020 * w)], 1), .0040, PAINT, Z_HALO))

def cockpit(B):
    # заокруглений борт отвору й темна «ванна»
    R = B.tub.P[B.loop[:-1]]; R = R[np.linalg.norm(R - np.roll(R, 1, 0), axis=1) > 2e-4]; n = len(R); d = np.roll(R, -1, 0) - np.roll(R, 1, 0); e = unit(np.stack([d[:, 2], 0 * d[:, 0], -d[:, 0]], 1)); c = R.mean(0); e = e if ((c - R) * e).sum() > 0 else -e
    if LOD == 2: B.add(poly_fan(R - A(0, .012, 0), BLACK, Z_OTHER, (0, 1, 0), c - A(0, .05, 0)))
    pr = [(0, 0), (.0040, -.0010), (.0070, -.0050), (.0080, -.0130), (.012, -.10), (.020, -.26)]; P = np.stack([R + e * a + A(0, b, 0) for a, b in pr]); N = gridN(P, False, True); N = N if (N[4] * e).sum() > 0 else -N; m = np.zeros((len(pr) - 1, n), bool); m[:3] = True
    if LOD < 2: B.add(grid(P, PAINT, Z_NOSE, N, False, True, mask=m), grid(P, BLACK, Z_OTHER, N, False, True, mask=~m), poly_fan(P[-1], BLACK, Z_OTHER, (0, 1, 0)))
    zb = -.2925; E = np.array([B.cover.P([B.cover.u_at_z(zb, x)], [x])[0, 0] for x in np.linspace(vrow(KA - .4), vrow(6.3), q(12, 3) + 1)]) * A(1, 1, 0) + A(-.0016, -.0006, zb); E = np.vstack([E, A(.25, .37, zb)])
    B.add(flat_poly(np.vstack([E, (E * A(-1, 1, 1))[::-1]]), BLACK, Z_OTHER, (0, 0, 1)))      # перегородка за головою: контур — переріз самого капота, тож ні щілин, ні виступів
    # підголівник: товста подушка підковою — зовні й зверху пофарбована, до шолома — темна піна
    h = [(.196, .648, .400), (.202, .655, .320), (.2055, .662, .180), (.2065, .669, .030), (.199, .680, -.095), (.166, .700, -.195), (.095, .716, -.246), (0, .721, -.258)]; C = through(h + [(-x, y, z) for x, y, z in h[-2::-1]], q(46, 9), .3); k = np.minimum(np.arange(len(C)), np.arange(len(C))[::-1]) / (len(C) - 1)
    sc = np.stack([.18 + .82 * smooth(0, .11, k) ** .6, .16 + .84 * smooth(0, .16, k) ** .8 + .25 * smooth(.30, .5, k)], 1); e = ell(q(24, 8), .0370, .0330, 5.5); e[:, 1] += .006 * (e[:, 0] / .037)
    p = sweep(C, e, PAINT, Z_NOSE, scale=sc, fixup=True)[0]; X = p.P.reshape(len(C), len(e), 3); XN = p.N.reshape(len(C), len(e), 3); d = np.roll(e, -1, 0) - e; en = unit(np.stack([d[:, 1], -d[:, 0]], 1)); foam = (en[:, 0] > .55) | (en[:, 1] < -.5); m = np.repeat(foam[None], len(C) - 1, 0)
    B.add(grid(X, PAINT, Z_NOSE, XN, False, True, mask=~m), grid(X, CLOTH, Z_NOSE, XN, False, True, mask=m), poly_fan(X[0], PAINT, Z_NOSE, (0, 0, 1)), poly_fan(X[-1], PAINT, Z_NOSE, (0, 0, 1)))
    if LOD == 2: return
    # прозорий козирок-дефлектор перед кермом
    f = [j for j in range(n) if R[j, 2] > .50]; f = sorted(f, key=lambda j: math.atan2(R[j, 0], R[j, 2] - .40)); F = R[f]; o = unit(F * A(1, 0, 1) - A(0, 0, .42)); k = np.linspace(-1, 1, len(F)); w = np.maximum(1 - abs(k) ** 3, .04)[:, None]; B.add(ghost(sheet(np.stack([F + o * .004 + A(0, -.003, 0), F + o * (.001 * w) + A(0, 1, 0) * (.014 * w), F - o * (.006 * w) + A(0, 1, 0) * (.027 * w)], 1), .0035, CARBON, Z_NOSE)))
    # пілот: торс, комір HANS, ремені (руки — разом із кермом, див. arms)
    sec = [(.38, .165, .105, -.03), (.50, .205, .120, -.035), (.560, .218, .116, -.040), (.592, .200, .102, -.043), (.617, .142, .086, -.038), (.636, .088, .078, -.030), (.675, .070, .072, -.022)]; S = np.array([[(x, y, z + zc) for x, z in ell(q(28, 10), a, b, 2.5)] for y, a, b, zc in sec]); Q = Srf(S, 'cc', 'p'); u, v = Q.su(q(16, 5)), np.arange(q(28, 10)) / q(28, 10); P, N = Q.P(u, v), Q.N(u, v); N = N if (N * (P - P.mean(1, keepdims=True))).sum() > 0 else -N; k = Q.P(u, [0.0])[:-1, 0, 1] < .640; k = np.repeat(k[:, None], len(v), 1); B.add(grid(P, CLOTH, SUIT, N, False, True, mask=k), grid(P, CLOTH, Z_OTHER, N, False, True, mask=~k))      # комбінезон, вище — підшоломник
    if LOD == 0:
        h = [(.066, .598, .092), (.094, .618, .040), (.104, .634, -.030), (.086, .655, -.098), (0, .664, -.122)]; B.add(sweep(through(h + [(-x, y, z) for x, y, z in h[-2::-1]], 20), ell(10, .021, .010, 3), CARBON, Z_OTHER, caps=(True, True), fixup=True))
        B.mir(sheet([[(.052 + w, y, z) for w in (0, .044)] for y, z in ((.634, -.060), (.633, -.020), (.622, .025), (.590, .066), (.540, .088), (.470, .092))], .004, PAINT, Z_OTHER))

STEER_P, STEER_T = (0, .590, .405), .40
TURN = 150                                                      # misc: 250 — вершина крутиться разом із кермом; 150 + 100·k (k < 1) — рукав: зсувається на частку k зсуву зап'ястя; менше 150 — не рухається
WRIST = (.157, .588, .306)                                      # зап'ястя лівої руки (кінець рукава всередині манжети)
def plate(pts, z, mat, zone=Z_OTHER):
    """плаский опуклий багатокутник (x, y) на площині z лицем до пілота (−Z)"""
    n = len(pts); return Part([(x, y, z) for x, y in pts], [[0, i, i + 1] for i in range(1, n - 1)], np.repeat(A(0, 0, -1)[None], n, 0), mat, zone)
def digit(cx, cy, w, h, t, code, z):
    """семисегментна цифра; cx, cy — центр на екрані (cx > 0 — праворуч для пілота); сегменти a…g мають zone = code·10 + 0…6 — рендер запалює потрібні"""
    a, b, k = (w - t) / 2, (h - t) / 2, t / 2; out = []
    for i, (x, y, hor) in enumerate(((0, b, 1), (a, b / 2, 0), (a, -b / 2, 0), (0, -b, 1), (-a, -b / 2, 0), (-a, b / 2, 0), (0, 0, 1))):
        l = (a if hor else b / 2) - t * .10; hx = [(-l, 0), (-l + k, k), (l - k, k), (l, 0), (l - k, -k), (-l + k, -k)]; hx = hx if LOD == 0 else [hx[j] for j in (1, 2, 4, 5)]
        P = [((x + u), (y + v)) if hor else ((x + v), (y + u)) for u, v in hx]; out.append(plate([(-(cx + X + Y * .10), cy + Y) for X, Y in P], z, DISPLAY, code * 10 + i))
    return out
def steer():
    """кермо з рукавичками: вісь колонки — локальна Z, лицем до пілота (−Z)"""
    B = Mesh()
    # корпус: плаский «метелик» — переріз за формою, витягнутий уздовж Z
    ol = [(0, .062), (.045, .062), (.092, .058), (.118, .066), (.136, .060), (.142, .030), (.141, -.020), (.132, -.060), (.118, -.074), (.104, -.062), (.094, -.036), (.070, -.040), (.035, -.052), (0, -.054)]; full = ol + [(-x, y) for x, y in ol[-2:0:-1]]; C = bbase(len(full), np.arange(q(56, 22)) / q(56, 22), 'p') @ np.array(full)
    d = np.roll(C, -1, 0) - np.roll(C, 1, 0); nn = unit(np.stack([d[:, 1], -d[:, 0]], 1)); nn = nn if (nn * C).sum() > 0 else -nn; pr = ((.010, .013), (.003, .012), (0, .006), (0, -.006), (.003, -.0125), (.0065, -.0145)); pr = pr if LOD == 0 else [pr[i] for i in (0, 2, 3, 5)]
    P = np.array([[(x - a * nx, y - a * ny, z) for (x, y), (nx, ny) in zip(C, nn)] for a, z in pr]); N = gridN(P, False, True); k = len(pr) // 2; N = N if (N[k] * np.c_[nn, 0 * nn[:, :1]]).sum() > 0 else -N; B.add(grid(P, CARBON, Z_OTHER, N, False, True)); T = lambda r, f: Part(r, mathutils.geometry.tessellate_polygon([[mathutils.Vector(p) for p in r]]), np.repeat(A(*f)[None], len(r), 0), CARBON, Z_OTHER); B.add(T(P[0], (0, 0, 1)), T(P[-1], (0, 0, -1)))
    # екран: темне скло в рамці. DISPLAY із зоною 20…46 — сегменти швидкості (сотні, десятки, одиниці), 50…56 — передача, 60…74 — лампочки обертів зліва направо, 13 — світиться завжди
    B.add(box((0, .016, -.0165), (.112, .064, .006), BLACK, Z_OTHER, .002), plate([(-.0505, -.0115), (.0505, -.0115), (.0505, .0435), (-.0505, .0435)], -.01965, GLASS)); z = -.0201; R = lambda cx, cy, w, h: plate([(-cx + a * w / 2, .016 + cy + b * h / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], z, DISPLAY)
    B.add(digit(0, .0180, .0185, .0330, .0040, 5, z)); [B.add(digit(cx, .0265, .0088, .0165, .0020, c, z)) for c, cx in ((2, -.0410), (3, -.0295), (4, -.0180))]
    B.add(R(-.0300, .0005, .030, .0022), R(-.0345, -.0045, .021, .0022), R(0, -.0235, .092, .0016)); [B.add(R(cx, cy, .0095, .0068)) for cx in (.0235, .0365) for cy in (.0140, .0045)]; B.add(R(.0300, -.0080, .0225, .0024), R(-.0300, -.0140, .030, .0050), R(.0300, -.0150, .0225, .0040))
    for i in range(15): x = .0434 - i * .0062; B.add(stud((x, .0535, -.0145), (.0048, .0046, .0034), DISPLAY, 60 + i) if LOD == 0 else plate([(x - .0022, .0512), (x + .0022, .0512), (x + .0022, .0556), (x - .0022, .0556)], -.0165, DISPLAY, 60 + i))
    # кнопки кольору команди й поворотні ручки
    for x, y, r in ((.072, .040, .0062), (.072, .022, .0062), (.076, .003, .0062), (.089, .034, .0055), (.092, .014, .0055), (.052, -.024, .0058), (.024, -.030, .0058))[:7 if LOD == 0 else 5]:
        for g in (1, -1): B.add(lathe([(-.0145, r), (-.0190, r * .92), (-.0200, r * .6), (-.0200, 0)][::-1] if LOD == 0 else [(-.0190, 0), (-.0190, r)], 9 if LOD == 0 else 6, PAINT, Z_OTHER, 'z', (x * g, y, 0), 40))
    if LOD == 0:
        for x, y, r in ((0, -.034, .0105), (.040, -.040, .0085), (-.040, -.040, .0085)): B.add(lathe([(-.0145, r), (-.0225, r * .9), (-.0235, 0)][::-1], 14, METAL, Z_OTHER, 'z', (x, y, 0), 40))
        B.mir(box((.070, -.010, .0215), (.062, .036, .004), CARBON, Z_OTHER, .001))                   # пелюстки перемикання передач
    B.add(lathe([(.012, .030), (.022, .026), (.060, .024), (.075, .020)], q(16, 6), METAL, Z_OTHER, 'z'))
    # рукавички: долоня з манжетою, чотири пальці навколо ручки, великий палець
    for g in (1, -1):
        X = lambda p: [(x * g, y, z) for x, y, z in p]
        if LOD == 0:
            for j in range(4): y = .031 - j * .0215; r = .0122 - .0006 * j; B.add(sweep(through(X([(.146, y + .003, -.030), (.128, y + .001, -.0335), (.112, y, -.024), (.108, y, -.004), (.116, y, .014), (.131, y + .001, .019)]), 7), ell(8, r, r), CLOTH, Z_OTHER, caps=(True, True)))
            B.add(sweep(through(X([(.150, .022, -.022), (.138, .044, -.027), (.120, .054, -.024), (.101, .056, -.020)]), 6), ell(8, .0135, .0125), CLOTH, Z_OTHER, scale=[1, 1, 1, .95, .88, .80, .6], caps=(True, True)))
        else: B.add(sweep(through(X([(.146, .001, -.028), (.126, -.001, -.034), (.110, -.001, -.016), (.114, -.001, .014)]), 4), ell(8, .0125, .0430, 3), CLOTH, Z_OTHER, caps=(False, True))); B.add(sweep(X([(.148, .026, -.024), (.128, .051, -.026), (.101, .056, -.020)]), ell(5, .0135, .0125), CLOTH, Z_OTHER, scale=[1, .95, .6], caps=(False, True)))
        S = np.array([[(x * g, y, z) for x, y, z in r] for r in [[(cx + a * math.cos(t), cy + b * math.sin(t), cz + c * math.cos(t) * .35 - e * math.sin(t)) for t in np.arange(q(14, 7)) * 2 * math.pi / q(14, 7)] for cx, cy, cz, a, b, c, e in ((.143, -.004, -.018, .010, .034, .0, 0), (.146, -.002, -.020, .017, .044, .010, 0), (.152, -.005, -.034, .021, .043, .012, .002), (.156, -.013, -.056, .021, .034, .008, .006), (.157, -.023, -.075, .0225, .029, .0, .011), (.156, -.035, -.091, .031, .031, .0, .018), (.155, -.048, -.105, .034, .031, .0, .021))]]); N = gridN(S, False, True); N = N if (N * (S - S.mean(1, keepdims=True))).sum() > 0 else -N; B.add(grid(S, CLOTH, GLOVE, N, False, True))
        k = S[-1].mean(0); B.add(grid(np.stack([S[-1], k + (S[-1] - k) * .80 + A(0, .006, .010)]), CLOTH, GLOVE, None, False, True).face((0, -.6, -.8)))      # товщина манжети
    return B
def arms():
    """руки в осях машини: плече → лікоть → зап'ястя в манжеті. Лікоть на місці, до зап'ястя частка руху росте рівно — передпліччя завжди пряме"""
    n, m = q(20, 7), q(12, 6); C = through([(.165, .590, -.050), (.198, .540, .025), (.194, .494, .105), (.186, .516, .190), (.172, .556, .252), WRIST], n); t = np.linspace(0, 1, n + 1); r = np.interp(t, [0, .25, .5, .62, .85, 1], [.062, .054, .049, .047, .036, .0300]) * (1 + (.035 * np.sin(t * 40) * smooth(.2, .45, t) if LOD == 0 else 0))
    p = sweep(C, ell(m, 1, .95), CLOTH, SUIT, scale=r)[0]; k = np.clip((t - .40) / .50, 0, 1); p.misc = np.repeat(TURN + np.round(98 * (k * .6 + smooth(0, 1, k) * .4)), m); return [p, p.mirror()]

HEAD_P = (0, .626, -.022)                                       # шарнір шиї
def helmet():
    B = Mesh(); c = A(0, .137, .026); D = math.pi / 180
    def f(ph, th):
        """поверхня шолома: ph — від маківки вниз, th — від чола навколо голови"""
        sp, cp, st, ct = np.sin(ph), np.cos(ph), np.sin(th), np.cos(th); d = ph / D; fr = np.clip(ct, 0, 1); bk = np.clip(-ct, 0, 1)
        rx = .1215 * (1 - .10 * smooth(108, 140, d)); rz = .1400 + fr ** 1.5 * (.016 * smooth(88, 112, d) - .010 * smooth(126, 142, d)) + bk ** 2 * (.010 * smooth(55, 90, d) - .022 * smooth(105, 140, d)); ry = np.where(cp > 0, .1240 - .004 * fr, .1360)
        q4 = (abs(st) ** 2.25 + abs(ct) ** 2.25) ** (-1 / 2.25); return np.stack([c[0] + rx * sp * st * q4, c[1] + ry * cp, c[2] + rz * sp * ct * q4], -1)
    m = q(56, 12); th = np.linspace(-180, 180, m, endpoint=False); VA = 80
    if LOD == 0:
        for x in (-VA - 1.7, -VA, VA, VA + 1.7): th[int(np.argmin(abs(th - x)))] = x
        th = np.sort(th)
    rows = [1.5, 9, 18, 27, 36, 45, 53, 61, 68] if LOD == 0 else [2, 25, 48, 66] if LOD == 1 else [3, 40, 66]; vis = [0, .33, .67, 1] if LOD == 0 else [0, 1]; low = [107, 113, 119, 125, 131, 136, 140] if LOD == 0 else [115, 128, 140] if LOD == 1 else [120, 140]; a = abs(th); v0 = 72.5 + 7 * smooth(35, VA, a); v1 = 100.5 - 3.5 * smooth(35, VA, a); g = 1.6 if LOD == 0 else 0
    PH = [np.full(m, float(r)) for r in rows[:-2]] + [mix(np.full(m, float(r)), v0 - (72.5 - r), .6) for r in rows[-2:]] + ([v0 - g] if g else []) + [mix(v0, v1, w) for w in vis] + ([v1 + g] if g else []) + [np.full(m, float(r)) for r in low]; PH = np.array(PH) * D; TH = np.repeat((th * D)[None], len(PH), 0); P, N = fsurf(f, PH, TH); N = N if (N * (P - c)).sum() > 0 else -N; N[0] = A(0, 1, 0)
    r0 = len(rows) + (1 if g else 0); r1 = r0 + len(vis) - 1; tm = th + (np.roll(th, -1) - th) % 360 / 2; inn = abs(tm) < VA; M = np.zeros((len(PH) - 1, m), bool); M[r0:r1] = inn[None]; seal = np.zeros_like(M)
    if g: seal[r0 - 1:r1 + 1] = abs(tm)[None] < VA + 1.7; seal &= ~M
    B.add(grid(P, HELMET, Z_HELM, N, False, True, mask=~M & ~seal), grid(P - N * .0012 * 0, GLASS, Z_HELM, N, False, True, mask=M))
    if g: B.add(grid(P, BLACK, Z_HELM, N, False, True, mask=seal))
    B.add(poly_fan(P[0], HELMET, Z_HELM, (0, 1, 0), P[0].mean(0) + A(0, .0002, 0)))
    b = P[-1]; k = b.mean(0); B.add(grid(np.stack([b, k + (b - k) * A(.93, 1, .93) + A(0, .004, 0), k + (b - k) * A(.80, 1, .78) + A(0, .030, 0)]), BLACK, Z_HELM, None, False, True).face((0, -1, 0)))
    if LOD == 0:
        # задній спойлер, верхні забірники, вузли візора
        T = np.linspace(-58, 58, 17) * D + math.pi; pa = np.array([57, 59, 60.5]) * D; X = np.array([[f(np.array(p), np.array(t)) + unit(f(np.array(p), np.array(t)) - c) * o * math.cos((t - math.pi) * 1.35) for p, o in ((52 * D, .001), (56 * D, .008), (61 * D, .0145))] for t in T]); B.add(sheet(X, .003, HELMET, Z_HELM))
        for x in (.026, -.026): p = f(np.array(33 * D), np.array(math.atan2(x, .10))); B.add(box(p + A(0, .0022, 0), (.024, .007, .036), BLACK, Z_HELM, .0025, rot('x', .50)))
        for x in (0,): p = f(np.array(120 * D), np.array(0.0)); B.add(box(p, (.058, .015, .008), BLACK, Z_HELM, .003, rot('x', .38)))
        for g1 in (1, -1): p = f(np.array(88 * D), np.array(g1 * 84 * D)); B.add(lathe([(-.004, .0135), (.0035, .0130), (.0050, .0105), (.0050, 0)] if g1 > 0 else [(-.0050, 0), (-.0050, .0105), (-.0035, .0130), (.004, .0135)], 16, BLACK, Z_HELM, 'x', p, 40))
    return B

def gadgets(B):
    """камера над забірником, камери на носі, антени, трубка Піто"""
    if LOD == 2: B.add(box((0, 1.0195, -.43), (.10, .034, .18), PAINT, Z_OTHER), box((0, .99, -.44), (.026, .04, .12), PAINT, Z_COVER)); return
    n = q(24, 8); P = []
    for z, k in ((-.3440, .50), (-.3465, .78), (-.3540, .93), (-.3700, 1.0), (-.4100, 1.0), (-.4500, .93), (-.4900, .74), (-.5200, .48), (-.5330, .22)): P.append([(x * (.72 + .28 * k), 1.0205 + y * k, z) for x, y in ell(n, .0500, .0170, 4)])
    P = np.array(P); N = gridN(P, False, True); N = N if (N * (P - P.mean((0, 1)))).sum() > 0 else -N; B.add(grid(P, PAINT, Z_OTHER, N, False, True, misc=1), poly_fan(P[0], BLACK, Z_OTHER, (0, 0, 1)), poly_fan(P[-1], PAINT, Z_OTHER, (0, 0, -1)))
    B.add(wing([dict(le=(0, y, -.375), te=(0, y, -.505), up=(1, 0, 0), t=.026) for y in (.965, 1.012)], PAINT, Z_COVER, 6, caps=(False, False)))
    if LOD == 0:
        B.add(lathe([(-.3300, .0066), (-.3300, .0088), (-.3360, .0092), (-.3450, .0092)][::-1], 16, BLACK, Z_OTHER, 'z', (0, 1.0205, 0), 40), poly_fan([(.0070 * math.cos(t), 1.0205 + .0070 * math.sin(t), -.3308) for t in np.arange(14) * math.pi / 7], GLASS, Z_OTHER, (0, 0, 1)))
        B.mir(box((.0260, 1.0205, -.3445), (.0170, .0080, .0030), GLASS, Z_OTHER, .0008))
    # камери на боках носа
    P = []
    for z, k in ((2.268, .30), (2.262, .72), (2.245, .95), (2.215, 1.0), (2.170, .88), (2.125, .55), (2.100, .20)): P.append([(.198 + x * k, .468 + y * k, z) for x, y in ell(q(14, 6), .0165, .0215, 2.8)])
    P = np.array(P); N = gridN(P, False, True); N = N if (N * (P - P.mean((0, 1)))).sum() > 0 else -N; B.mir(grid(P, CARBON, Z_OTHER, N, False, True), poly_fan(P[-1], CARBON, Z_OTHER, (0, 0, -1)), poly_fan(P[0] + A(0, 0, -.0004), GLASS, Z_OTHER, (0, 0, 1))); B.mir(strut((.120, .448, 2.195), (.196, .466, 2.195), .040, .008, CARBON, Z_OTHER))
    if LOD == 0:
        # трубка Піто, штирова антена, шайба GPS
        B.add(ghost(wing([dict(le=(0, y, 1.545 - .16 * (y - .575)), te=(0, y, 1.515 - .16 * (y - .575)), up=(1, 0, 0), t=.007) for y in (.565, .668)], CARBON, Z_OTHER, 5, caps=(False, False)))); B.add(tube([(0, .668, 1.505), (0, .669, 1.545), (0, .669, 1.610)], .0034, METAL, Z_OTHER, 8, 4, (True, True)))
        B.add(ghost(lathe([(.610, .0225), (.6285, .0215), (.6320, .0180), (.6320, 0)], 22, BLACK, Z_OTHER, 'y', (0, 0, 1.105), 30))); B.add(ghost(tube([(0, .600, 1.345), (0, .660, 1.338), (0, .712, 1.330)], .0022, BLACK, Z_OTHER, 6, 3, (False, True))))
    # стяжки щілин переднього крила
    if LOD == 0:
        for x in (.335, .600, .845):
            for i in range(3):
                a = fw_c(x, FW_EL[i][1] - .030); b = fw_c(x, FW_EL[i + 1][0] + .030); d = unit(b - a); B.mir(box((a + b) / 2 + A(0, .0075, 0), (.0024, .020, .036), PAINT, Z_FWFLAP, 0, rot('x', math.atan2(d[1], -d[2]))))

def mirrors(B):
    c = A(.566, .714, .486); n = q(40, 12); P = []; R = rot('y', -.10)
    if LOD == 2: B.mir(box(c, (.196, .060, .072), PAINT, Z_MIRR, 0, R), strut((.322, .640, .495), (.474, .702, .492), .038, .0075, PAINT, Z_MIRR)); return
    for d, a, b, up in ((-.0360, .0965, .0285, 0), (-.0340, .0985, .0300, 0), (-.0100, .0985, .0305, 0), (.0100, .0975, .0285, .0005), (.0240, .0945, .0225, .0015), (.0330, .0900, .0135, .0025), (.0368, .0860, .0055, .0030), (.0374, .0830, .0010, .0032))[::1 if LOD == 0 else 2]: P.append([(x, y + up, d) for x, y in ell(n, a, b, 4.6)])
    P = np.array(P) @ R.T + c; N = gridN(P, False, True); N = N if (N * (P - P.mean((0, 1)))).sum() > 0 else -N; B.mir(grid(P, PAINT, Z_MIRR, N, False, True), poly_fan(P[-1], PAINT, Z_MIRR, (0, 0, 1)))
    r = P[0]; m = r.mean(0); i1 = m + (r - m) * A(.955, .90, 1); f = -R[:, 2]; B.mir(grid(np.stack([r, i1]), BLACK, Z_MIRR, np.repeat(np.repeat(f[None, None], 2, 0), n, 1), False, True), poly_fan(i1 - f * .002, MIRROR, Z_MIRR, f))
    a = np.linspace(-1, 1, q(14, 4) + 1); B.mir(sheet([[A(.6635, .714 + y * .041 * (1 - abs(s) ** 4.5) ** (1 / 4.5) + .003 * s, .490 - .049 * s) for y in np.linspace(-1, 1, q(3, 2) + 1)] for s in a * .985], .0042, PAINT, Z_MIRR))
    B.mir(strut((.322, .640, .495), (.474, .702, .492), .038, .0075, PAINT, Z_MIRR), strut((.640, .604, .335), (.612, .692, .474), .036, .0075, PAINT, Z_MIRR))

# ══════════════════════════════════════════════════════════════════════════════
#  7. КОЛЕСА (вісь X, зовнішній бік — до +X, центр у маточині)
# ══════════════════════════════════════════════════════════════════════════════
def wheel(w):
    B = Mesh(); h = w / 2; n = (56, 28, 14)[LOD]; f = h - .022
    # профіль шини: борт → боковина (трохи опукла) → заокруглене плече → протектор → … симетрично
    half = [(h - .0215, .2415), (h - .0110, .2490), (h - .0035, .2650), (h - .0005, .2850), (h - .0008, .3050), (h - .0042, .3225), (h - .0112, .3360), (h - .0210, .3455), (h - .0340, .3520), (h - .0500, .3560), (h - .0700, .3582), (h * .32, .3597), (0, .3600)]
    if LOD == 2: half = [half[i] for i in (0, 5, 9)]
    pick = {0: (0, 2, 4, 6, 7, 9, 12), 1: (0, 5, 9, 12), 2: (0, 1, 2)}[LOD]
    # внутрішній бік шини простіший — його майже не видно
    inn = [half[i] for i in pick]; half = [half[i] for i in (0, 2, 5, 7, 9, 12)] if LOD == 1 else half; prof = half + [(-x, r) for x, r in inn[::-1]][(1 if half[-1][0] == 0 else 0):]; B.add(lathe(prof[::-1], n, TYRE, Z_OTHER, 'x', ang=89))
    if LOD == 2: B.add(lathe([(f, .2415), (f - .006, .2250), (f - .004, .0)], n, CARBON, Z_SUSP, 'x', ang=80)[::-1]); B.add(lathe([(-f, .0), (-f, .2415)], n, BLACK, Z_OTHER, 'x')); return B
    # борт обода → аеродинамічний ковпак → заглиблена маточина з гайкою
    B.add(lathe([(f + .0005, .2415), (f + .0045, .2388), (f + .0030, .2330), (f - .0060, .2290), (f - .0105, .2262)][::1 if LOD == 0 else 2], n, METAL, Z_OTHER, 'x', ang=50))
    cov = [(f - .0105, .2262), (f - .0060, .2215), (f + .0010, .2060), (f + .0040, .1750), (f + .0020, .1350), (f - .0060, .1000), (f - .0150, .0800), (f - .0200, .0700)]
    cu = through(np.array(cov), 80, .4); rr = A(.2262, .2215, .2145, .2080, .2010, .1880, .1700, .1500, .1300, .1120, .0950, .0800, .0700) if LOD == 0 else A(.2262, .2080, .2010, .13, .07); cu = np.stack([np.interp(-rr, -cu[:, 1], cu[:, 0]), rr], 1); i0, i1 = (3, 4) if LOD == 0 else (1, 2)
    for lo, hi, mt in ((0, i0, CARBON), (i0, i1, PAINT), (i1, len(cu) - 1, CARBON)):
        if hi > lo:
            for p in lathe(cu, n, mt, Z_SUSP, 'x', ang=89): i = (p.P[p.F][:, :, 1] ** 2 + p.P[p.F][:, :, 2] ** 2) ** .5; B.add(p.sub((i.max(1) <= cu[lo, 1] + 1e-6) & (i.min(1) >= cu[hi, 1] - 1e-6)))
    # METAL у колесі ближче 20 см до осі рендер розжарює під час гальмування — тому метал лише в глибині кільцевої щілини, де видно гальмо; маточина й гайка — фарба зони 12 (анодовані, див. livery.js)
    k = q(28, 10); B.add(lathe([(f - .0200, .0700), (f - .0230, .0660), (f - .0420, .0630)][::1 if LOD == 0 else 2], k, BLACK, Z_OTHER, 'x', ang=40)); B.add(lathe([(f - .0420, .0630), (f - .0450, .0550), (f - .0450, .0400)][::1 if LOD == 0 else 2], k, METAL, Z_OTHER, 'x', ang=40))
    B.add(lathe([(f - .0450, .0480), (f - .0300, .0460), (f - .0270, .0400), (f - .0270, .0330)], k, PAINT, Z_SUSP, 'x', ang=25)); B.add(lathe([(f - .0270, .0345), (f - .0050, .0315), (f - .0010, .0280), (f - .0010, .0175), (f - .0120, .0160), (f - .0120, .0)], 12 if LOD == 0 else 6, PAINT, Z_SUSP, 'x', ang=25))
    B.add(lathe([(h * .25, .2220), (-f + .035, .2250), (-f + .005, .2320), (-f - .0035, .2388), (-f + .0005, .2415)][::1 if LOD == 0 else 2], n, METAL, Z_OTHER, 'x', ang=50))      # внутрішній бік обода
    return B

# ══════════════════════════════════════════════════════════════════════════════
#  8. НАЛІПКИ: прямокутники атласу «врізаються» у поверхню (uv лише всередині прямокутника)
# ══════════════════════════════════════════════════════════════════════════════
# єдина таблиця — у public/gp/livery.js (DECALS): [x, y, w, h — пікселі атласу 2048×2048, ширина й висота в метрах, особиста?]
ATLAS = 2048
DECALS = {k: (tuple(v[:4]), tuple(v[4:6]), v[6]) for k, v in json.loads(re.search(r'/\*\{decals\*/(.*?)/\*\}\*/', open(LIVERY, encoding='utf-8').read(), re.S).group(1)).items()}
def decal_rect(name): (x, y, w, h), sz, per = DECALS[name]; return (x / ATLAS, y / ATLAS, (x + w) / ATLAS, (y + h) / ATLAS)

def cut(p, a, b, rect):
    """розрізати трикутники деталі по прямокутнику 0…1 у координатах (a, b); повертає [зовнішня частина, наліпка]"""
    u0, v0, u1, v1 = rect; Q = np.stack([a, b], 1); T = Q[p.F]; lo, hi = T.min(1), T.max(1); near = (hi > 1e-6).all(1) & (lo < 1 - 1e-6).all(1); inside = near & (lo >= -1e-6).all(1) & (hi <= 1 + 1e-6).all(1)
    P, N = list(p.P), list(p.N); q2 = [tuple(x) for x in Q]; ins = [tuple(f) for f in p.F[inside]]; outs = [tuple(f) for f in p.F[~near]]; edge = {}
    def add(w, ids):                                              # нова вершина як суміш трьох
        P.append(sum(k * p.P[i] for k, i in zip(w, ids))); N.append(unit(sum(k * p.N[i] for k, i in zip(w, ids)))); q2.append(tuple(sum(k * Q[i] for k, i in zip(w, ids)))); return len(P) - 1
    def split(i, j):                                              # точки, де ребро перетинає межу прямокутника (однакові для обох сусідів)
        k = (min(i, j), max(i, j))
        if k not in edge:
            A0, B0 = Q[k[0]], Q[k[1]]; d = B0 - A0; r = []
            for ax in (0, 1):
                for w in (0.0, 1.0):
                    if abs(d[ax]) > 1e-12:
                        t = (w - A0[ax]) / d[ax]; o = A0[1 - ax] + d[1 - ax] * t
                        if 1e-5 < t < 1 - 1e-5 and -1e-9 <= o <= 1 + 1e-9: r.append(t)
            edge[k] = [(t, add((1 - t, t), k)) for t in sorted(set(np.round(r, 9)))]
        e = [x for _, x in edge[k]]; return e if i < j else e[::-1]
    for f in p.F[near & ~inside]:
        ring = []; 
        for i in range(3): ring += [f[i]] + split(f[i], f[(i + 1) % 3])
        t = Q[f]; M = np.linalg.inv(np.array([t[0] - t[2], t[1] - t[2]]).T); cor = []
        for c in ((0, 0), (1, 0), (1, 1), (0, 1)):
            w = M @ (np.array(c, float) - t[2]); w = (w[0], w[1], 1 - w[0] - w[1])
            if min(w) > 1e-6: cor.append(add(w, f))
        ids = ring + cor; V = [mathutils.Vector(q2[i]) for i in ids]; r = mathutils.geometry.delaunay_2d_cdt(V, [], [], 0, 1e-9); cv, ct = r[0], r[2]; o = r[3]
        if len(ids) == 3: (ins if ((t.mean(0) > 0) & (t.mean(0) < 1)).all() else outs).append(tuple(f)); continue
        # обмеження: межі прямокутника всередині трикутника — як ребра
        bd = [k for k in range(len(ids)) if min(abs(q2[ids[k]][0]), abs(q2[ids[k]][0] - 1), abs(q2[ids[k]][1]), abs(q2[ids[k]][1] - 1)) < 1e-7 and -1e-7 <= q2[ids[k]][0] <= 1 + 1e-7 and -1e-7 <= q2[ids[k]][1] <= 1 + 1e-7]; con = []
        for ax in (0, 1):
            for w in (0.0, 1.0): l = sorted([k for k in bd if abs(q2[ids[k]][ax] - w) < 1e-7], key=lambda k: q2[ids[k]][1 - ax]); con += list(zip(l[:-1], l[1:]))
        r = mathutils.geometry.delaunay_2d_cdt(V, con, [], 0, 1e-9); mp = [ids[x[0]] if x else None for x in r[3]]
        for tr in r[2]:
            g = [mp[k] for k in tr]
            if None in g: continue
            c = np.mean([q2[k] for k in g], 0); e1 = np.subtract(q2[g[1]], q2[g[0]]); e2 = np.subtract(q2[g[2]], q2[g[0]])
            if abs(e1[0] * e2[1] - e1[1] * e2[0]) < 1e-10: continue
            (ins if ((c > 0) & (c < 1)).all() else outs).append(tuple(g))
    P, N, q2 = np.array(P), np.array(N), np.array(q2); base = p.copy(); base.P, base.N, base.UV = P, N, np.vstack([p.UV, np.zeros((len(P) - len(p.P), 2))]); base.F = np.array(outs, int).reshape(-1, 3); base.orient(); base = base.sub(np.ones(len(base.F), bool)) if len(base.F) else None
    if not ins: return base, None
    d = p.copy(); d.P, d.N = P, N; d.UV = np.stack([u0 + np.clip(q2[:, 0], 0, 1) * (u1 - u0), v0 + np.clip(q2[:, 1], 0, 1) * (v1 - v0)], 1); d.F = np.array(ins, int); d.orient(); return base, d.sub(np.ones(len(d.F), bool))

SKIP = {0: (), 1: ('airbox', 'mirror', 'helmside', 'helmtop'), 2: ('airbox', 'mirror', 'helmside', 'helmtop', 'cover', 'fwflap', 'fwend', 'rwend', 'nose', 'chassis', 'rwmain', 'nickside')}      # чого здалеку не видно
def stick(mesh, name, o, eu, ev, look, zones, mats=(PAINT,), cos=.25, size=None, xs=0, depth=None):
    """наклеїти наліпку: o — центр, eu/ev — куди ростуть u і v, look — звідки дивимось (проєкція вздовж цього напрямку); xs — лише лівий (+1) чи правий (−1) бік"""
    if name in SKIP[LOD]: return
    o, eu, ev, look = A(*o), unit(A(*eu)), unit(A(*ev)), unit(A(*look)); w, h = size or DECALS[name][1]; rect = decal_rect(name); out = Mesh(); n = 0
    for p in mesh:
        if p.zone not in zones or p.mat not in mats or p.UV.any(): out.append(p); continue
        d = p.P - o; a, b = d @ eu / w + .5, d @ ev / h + .5; fn = unit(p.fn()); c = p.P[p.F].mean(1); k = (fn @ look > cos)
        if xs: k &= c[:, 0] * xs > -1e-6
        if depth: k &= abs((c - o) @ look) < depth
        T = np.stack([a, b], 1)[p.F]; k &= (T.max(1) > 0).all(1) & (T.min(1) < 1).all(1)
        if not k.any(): out.append(p); continue
        if (~k).any(): out.append(p.sub(~k))
        s = p.sub(k); d = s.P - o; base, dec = cut(s, d @ eu / w + .5, d @ ev / h + .5, rect)
        if base is not None: out.append(base)
        if dec is not None: out.append(dec); n += len(dec.F)
    if not n: log('УВАГА: наліпка нікуди не лягла —', name, xs)
    mesh[:] = out

def tilt(g, a):
    """осі тексту на боці машини: g = +1 лівий бік (читається до хвоста), −1 правий; a — нахил рядка (рад, + — вгору за читанням)"""
    return A(0, math.sin(a), -g * math.cos(a)), A(0, -math.cos(a), -g * math.sin(a))
def decals_body(B):
    for g in (1, -1):
        L1 = (g, 0, 0); s = lambda name, z, y, a, zones, **k: stick(B, name, (0, y, z), *tilt(g, a * g), L1, zones, xs=g, **k)
        s('pod', -.235, .372, -.115, (Z_POD,)); s('nickcover', -.965, .703, -.105, (Z_COVER,), cos=.2, size=(.800, .160)); s('num', -1.660, .762, 0, (Z_COVER,), size=(.200, .160)); s('airbox', -.400, .858, 0, (Z_COVER,))
        s('chassis', 1.020, .468, 0, (Z_NOSE,)); s('nose', 2.440, .300, .155, (Z_NOSE,)); s('nickside', .800, .592, .02, (Z_NOSE,)); s('cover', -1.020, .564, -.204, (Z_COVER,), cos=.1, size=(.355, .065))
        s('rwend', -2.160, .528, 0, (Z_RWEND,)); s('num', -2.175, .691, 0, (Z_RWEND,), size=(.1650, .1320)); s('fwend', 2.460, .245, 0, (Z_FWEND,)); s('nickside', .175, .8285, 0, (Z_HALO,), size=(.340, .04355), cos=.5)
        stick(B, 'fwflap', (.560 * g, .262, 2.36), (1, 0, 0), (0, -.80, .60), (0, .60, .80), (Z_FWFLAP,), xs=g, cos=.6); stick(B, 'mirror', (.560 * g, .7145, .53), (1, 0, 0), (0, -1, 0), (0, 0, 1), (Z_MIRR,), xs=g, cos=.3)
    stick(B, 'num', (0, .5, 2.300), (1, 0, 0), (0, 0, 1), (0, 1, 0), (Z_NOSE,), size=(.195, .190), cos=.4); stick(B, 'nickrw', (0, .879, -2.3), (1, 0, 0), (0, -1, 0), (0, 0, 1), (Z_RW,), cos=.12, depth=.14)
    stick(B, 'nickrw', (0, .879, -2.3), (-1, 0, 0), (0, -1, 0), (0, 0, -1), (Z_RW,), cos=.12, depth=.14); stick(B, 'rwmain', (0, .742, -2.15), (-1, 0, 0), (0, -1, 0), (0, 0, -1), (Z_RW,), cos=.05, depth=.12, size=(.520, .0414))
def decals_helmet(H):
    for g in (1, -1): stick(H, 'helmside', (0, .118, -.036), *tilt(g, .10 * g), (g, 0, 0), (Z_HELM,), (HELMET,), xs=g)
    stick(H, 'helmtop', (0, .204, .1), (1, 0, 0), (0, -1, 0), (0, .3, 1), (Z_HELM,), (HELMET,), cos=.3, size=(.120, .0216))
def tyre_uv(W, w):
    """боковина шини: рядок атласу двічі навколо кола; зверху текст читається зліва направо"""
    u0, v0, u1, v1 = decal_rect('tyre'); r0, r1 = .2630, .3346; out = Mesh()
    for p in W:
        if p.mat != TYRE: out.append(p); continue
        r = np.hypot(p.P[:, 1], p.P[:, 2]); T = r[p.F]; k = (p.P[p.F][:, :, 0].mean(1) > w * .3) & (T.min(1) > r0 - .0005) & (T.max(1) < r1 + .0005); out.append(p.sub(~k)); s = p.sub(k); C = s.P[s.F]; th = np.arctan2(-C[:, :, 2], C[:, :, 1]) / math.pi; m = th.mean(1); c0 = np.floor(np.where(abs(th.max(1) - th.min(1)) > 1, 0, m))
        th = np.where((th.max(1) - th.min(1) > 1)[:, None] & (th < 0), th + 2, th); c0 = np.floor(th.mean(1)); f = th - c0[:, None]; uv = np.stack([u0 + np.clip(f, 0, 1) * (u1 - u0), v0 + np.clip((r1 - np.hypot(C[:, :, 1], C[:, :, 2])) / (r1 - r0), 0, 1) * (v1 - v0)], 2)
        d = s.copy(); d.P, d.N, d.UV = C.reshape(-1, 3), s.N[s.F].reshape(-1, 3), uv.reshape(-1, 2); d.F = np.arange(len(d.P)).reshape(-1, 3); out.append(d)
    W[:] = out

# ══════════════════════════════════════════════════════════════════════════════
#  9. AO: Cycles рахує затінення в «пробах» — крихітних трикутниках над поверхнею (точніше, ніж просто у вершинах)
# ══════════════════════════════════════════════════════════════════════════════
def bl(P): P = np.asarray(P, np.float32); return np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)
def bmesh_from(name, P, F, col=None):
    me = bpy.data.meshes.new(name); F = np.asarray(F, np.int32); me.vertices.add(len(P)); me.vertices.foreach_set('co', bl(P).ravel()); me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.ravel()); me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(len(F), dtype=np.int32) * 3); me.update(calc_edges=True); me.validate()
    ob = bpy.data.objects.new(name, me); (col or bpy.context.scene.collection).objects.link(ob); return ob
AO_DIST = 1.4
def scene_setup(spp):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = spp; cy.use_denoising = False; cy.use_adaptive_sampling = False
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
        for d in pr.devices: d.use = d.type == 'OPTIX'
        cy.device = 'GPU'
    except Exception as e: log('Cycles на процесорі:', e)
    w = bpy.data.worlds.new('W'); sc.world = w; w.light_settings.distance = AO_DIST; sc.render.bake.margin = 0; return sc
def bake_probes(sc, Q, N, spp):
    """AO у точках Q з нормалями N"""
    N = unit(N); t = unit(np.cross(N, np.where(abs(N[:, 1:2]) < .9, A(0, 1, 0)[None], A(1, 0, 0)[None]))); b = np.cross(N, t); e = 8e-5; P = np.stack([Q + t * e, Q - t * e * .5 + b * e * .87, Q - t * e * .5 - b * e * .87], 1).reshape(-1, 3); ob = bmesh_from('probes', P, np.arange(len(P)).reshape(-1, 3)); me = ob.data
    ca = me.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = ca; m = bpy.data.materials.new('p'); me.materials.append(m)
    ob.visible_shadow = ob.visible_diffuse = ob.visible_glossy = False
    for o in bpy.context.scene.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob; sc.cycles.samples = spp; sc.render.bake.target = 'VERTEX_COLORS'; bpy.ops.object.bake(type='AO'); c = np.zeros(len(P) * 4, np.float32); me.color_attributes['AO'].data.foreach_get('color', c); r = c.reshape(-1, 3, 4)[:, :, 0].mean(1); bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); return r
FOOT = [(.20, 2.86), (.80, 2.72), (.88, 2.25), (.88, -2.10), (.45, -2.40)]
def bake_ao(meshes, place, spp, shadow=None):
    """meshes: {назва: Mesh}; place: {назва: [(матриця, зсув), …]} — усі екземпляри у сцені; перший — той, на якому печемо"""
    sc = scene_setup(spp)
    for n, m in meshes.items():
        P = np.vstack([p.P for p in m]); o = np.cumsum([0] + [len(p.P) for p in m]); F = np.vstack([p.F + k for p, k in zip(m, o) if not p.ghost])
        for i, (R, t) in enumerate(place[n]): bmesh_from('%s_%d' % (n, i), P @ np.asarray(R).T + np.asarray(t), F)
    if shadow:                                                    # пляма контакту: AO самого асфальту під машиною
        W, H = 256, 128; z = (np.arange(W) + .5) / W * 7 - 3.5; x = (np.arange(H) + .5) / H * 3 - 1.5; X, Zz = np.meshgrid(x, z, indexing='ij'); Q = np.stack([X.ravel(), np.full(W * H, .0006), Zz.ravel()], 1); r = bake_probes(sc, Q, np.repeat(A(0, 1, 0)[None], len(Q), 0), max(spp * 2, 64)).reshape(H, W); r = (r + r[::-1]) / 2
        im = bpy.data.images.new('cs', W, H); im.colorspace_settings.name = 'Non-Color'; px = np.ones((H, W, 4), np.float32); px[..., :3] = np.clip(r[::-1], 0, 1)[..., None]; im.pixels.foreach_set(px.ravel()); os.makedirs(os.path.dirname(shadow), exist_ok=True); im.filepath_raw = shadow; im.file_format = 'WEBP'; im.save(quality=92); log('пляма контакту: мін %.2f, край %.2f' % (r.min(), r[0].mean()))
    # асфальт затуляє лише там, де він сам у тіні машини: пляма під днищем
    f = FOOT + [(-x, z) for x, z in FOOT[::-1]]; bmesh_from('foot', np.array([(x, 0, z) for x, z in f] + [(0, 0, .2)]), [[i, (i + 1) % len(f), len(f)] for i in range(len(f))])
    Q, N, own = [], [], []
    for n, m in meshes.items():
        R, t = place[n][0]; R = np.asarray(R)
        for p in m:
            C = p.P[p.F]; g = C.mean(1, keepdims=True); fn = unit(p.fn())[:, None]; q0 = C + (g - C) * .24 + fn * .0009; Q.append((q0.reshape(-1, 3)) @ R.T + np.asarray(t)); N.append(unit(p.N[p.F] * .75 + fn * .25).reshape(-1, 3) @ R.T); own.append(p)
    r = bake_probes(sc, np.vstack(Q), np.vstack(N), spp); k = 0
    for p in own:
        c = p.F.size; v = r[k:k + c]; k += c; w = np.repeat(np.linalg.norm(p.fn(), axis=1) ** .5 + 1e-5, 3); s = np.zeros(len(p.P)); d = np.zeros(len(p.P)); np.add.at(s, p.F.ravel(), v * w); np.add.at(d, p.F.ravel(), w); p.ao = np.where(d > 0, s / np.maximum(d, 1e-12), np.nan)      # nan — вершина без трикутників
    # спільні вершини сусідніх деталей (однакове місце й нормаль) — спільне значення, щоб не було швів
    for m in meshes.values():
        P = np.vstack([p.P for p in m]); Nn = np.vstack([p.N for p in m]); a = np.concatenate([p.ao for p in m]); key = np.concatenate([np.round(P * 5000), np.round(Nn * 6)], 1).astype(np.int64); _, iv = np.unique(key, axis=0, return_inverse=True); iv = iv.ravel(); ok = np.isfinite(a); s = np.bincount(iv, np.where(ok, a, 0)); c = np.bincount(iv, ok); a = np.where(c > 0, s / np.maximum(c, 1), 1.0)[iv]; k = 0
        for p in m:
            p.ao = a[k:k + len(p.P)]; k += len(p.P)
            if p.skirt is not None and len(p.skirt.ravel()) == len(p.P): p.ao = p.ao[p.skirt.ravel()]
            if p.mat != BLACK: lift(p)
def lift(p, lim=.07):
    """вершини, сховані всередині сусідньої деталі, майже чорні й лишали б «зубці» бруду вздовж лінії перетину — беремо значення видимих сусідів"""
    e = np.vstack([p.F[:, [0, 1]], p.F[:, [1, 2]], p.F[:, [2, 0]]]); e = np.vstack([e, e[:, ::-1]]); n = len(p.P); ok = p.ao > lim; a = np.where(ok, p.ao, 0)
    for _ in range(3):
        w = np.bincount(e[:, 0], ok[e[:, 1]], n); v = np.bincount(e[:, 0], a[e[:, 1]] * ok[e[:, 1]], n); k = ~ok & (w > 0); a[k] = v[k] / w[k] * .9; ok = ok | k
    p.ao = np.where(ok, a, p.ao)
def spin_ao(W):
    """колесо крутиться: AO однакове по колу — середнє за (x, радіус, нахил нормалі)"""
    P = np.vstack([p.P for p in W]); N = np.vstack([p.N for p in W]); a = np.concatenate([p.ao for p in W]); r = np.hypot(P[:, 1], P[:, 2]); nr = (N[:, 1] * P[:, 1] + N[:, 2] * P[:, 2]) / np.maximum(r, 1e-6); key = np.stack([np.round(P[:, 0] * 500), np.round(r * 500), np.round(N[:, 0] * 3), np.round(nr * 3)], 1).astype(np.int64); _, iv = np.unique(key, axis=0, return_inverse=True); iv = iv.ravel(); a = (np.bincount(iv, a) / np.bincount(iv))[iv]; k = 0
    for p in W: p.ao = a[k:k + len(p.P)]; k += len(p.P)

# ══════════════════════════════════════════════════════════════════════════════
#  10. ЗАПИС car.json / car.bin
# ══════════════════════════════════════════════════════════════════════════════
SCALE = 1e-4
def pack_normals(N):
    """нормалі в int8: з кількох довжин беремо ту, де округлення найменше кривить напрям (≈5× точніше за просте округлення)"""
    N = unit(N); best = np.full(len(N), -1.0); out = np.zeros((len(N), 3), np.int8); mx = np.abs(N).max(1)
    for s in np.arange(104, 127.01, .5):
        r = np.round(N * np.minimum(s, 127 / mx)[:, None]); d = (r * N).sum(1) / np.linalg.norm(r, axis=1); k = d > best; best[k] = d[k]; out[k] = r[k].astype(np.int8)
    return out
def merge(mesh):
    P, N, UV, D, F, o = [], [], [], [], [], 0
    for p in mesh:
        n = len(p.P); P.append(p.P); N.append(p.N); UV.append(p.UV); ao = getattr(p, 'ao', None); ao = np.full(n, 255) if ao is None else np.round(np.clip(ao, 0, 1) * 255); D.append(np.stack([ao, np.full(n, p.mat), np.full(n, p.zone), np.full(n, p.misc)], 1)); F.append(p.F + o); o += n
    P, N, UV, D, F = np.vstack(P), np.vstack(N), np.vstack(UV), np.vstack(D).astype(np.uint8), np.vstack(F)
    bad = ~np.isfinite(P).all(1) | ~np.isfinite(N).all(1) | (np.linalg.norm(N, axis=1) < .5)
    if bad.any(): log('УВАГА: зіпсованих нормалей', bad.sum(), 'мат', set(D[bad, 1].tolist()), 'зона', set(D[bad, 2].tolist()), P[bad][:3].round(3).tolist()); N[bad] = A(0, 1, 0)
    p16 = np.round(P / SCALE).astype(np.int64); assert np.abs(p16).max() < 32767, 'координати не влазять у int16'
    key = np.concatenate([p16, np.round(unit(N) * 700).astype(np.int64), np.round(UV * 65535).astype(np.int64), D[:, 1:].astype(np.int64)], 1); _, idx, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); F = inv[F]
    F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 2] != F[:, 0])]
    # порядок вершин — за першим використанням (кеш відеокарти)
    first = np.full(len(idx), len(F) * 3 + 1); np.minimum.at(first, F.ravel(), np.arange(F.size)); order = np.argsort(first, kind='stable'); order = order[first[order] <= F.size]; ren = np.full(len(idx), -1); ren[order] = np.arange(len(order)); idx = idx[order]; F = ren[F]
    ao = np.zeros(len(idx)); cnt = np.zeros(len(idx)); np.add.at(ao, ren[inv][ren[inv] >= 0], D[:, 0][ren[inv] >= 0]); np.add.at(cnt, ren[inv][ren[inv] >= 0], 1); D = D[idx].copy(); D[:, 0] = np.round(ao / np.maximum(cnt, 1))
    return p16[idx], pack_normals(N[idx]), np.round(np.clip(UV[idx], 0, 1) * 65535).astype(np.uint16), D, F
def write(meshes, extra):
    buf = bytearray(); J = {'meshes': {}, 'scale': SCALE}
    for name, m in meshes.items():
        p, n, uv, d, F = merge(m); V = np.zeros(len(p), np.dtype([('p', '<i2', 4), ('n', 'i1', 4), ('t', '<u2', 2), ('d', 'u1', 4)])); V['p'][:, :3] = p; V['n'][:, :3] = n; V['t'] = uv; V['d'] = d; wide = len(p) > 65535
        while len(buf) % 4: buf.append(0)
        vo = len(buf); buf += V.tobytes()
        while len(buf) % 4: buf.append(0)
        io = len(buf); buf += F.astype('<u4' if wide else '<u2').tobytes(); J['meshes'][name] = dict(v=len(p), i=int(F.size), vo=vo, io=io, wide=bool(wide)); log('%-10s %6d трикутників %6d вершин' % (name, len(F), len(p)))
    J.update(extra); os.makedirs(OUT, exist_ok=True); open(os.path.join(OUT, 'car.bin'), 'wb').write(buf)
    json.dump(J, open(os.path.join(OUT, 'car.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'), default=lambda o: float(o)); log('car.bin %.0f КБ' % (len(buf) / 1024))

MOUNTS = dict(tcam=(0, 1.050, -.400), nosecam=(0, .512, 1.930), rwingcam=(0, 1.005, -2.300), helmet=(0, .757, .110), eye=(0, .772, .140), eyeDir=(0, -.139, .990), steer=STEER_P, wrist=WRIST, rain=(0, .330, -2.482), rainL=(.4992, .6605, -2.437), rainR=(-.4992, .6605, -2.437), ledL=(.198, .468, 2.275), ledR=(-.198, .468, 2.275), exhaust=(0, .530, -2.085), halo=(0, .836, .590))
E3 = np.eye(3)
def wplace(W): return [(E3, (W['x'], W['y'], W['z'])), (rot('y', math.pi), (-W['x'], W['y'], W['z']))]
def build(lod):
    """усі меші одного рівня деталізації"""
    global LOD; LOD = lod; B = Mesh()
    for f in (body, front_wing, floor, rear_wing, crash_box, suspension, halo, cockpit, mirrors, gadgets): k = B.tris(); f(B); log('  L%d %-12s %6d' % (lod, f.__name__, B.tris() - k))
    F, R, H, S = wheel(WF['w']), wheel(WR['w']), helmet(), steer(); decals_body(B); decals_helmet(H)
    for W, w in ((F, WF['w']), (R, WR['w'])): tyre_uv(W, w)
    p = 'L%d_' % lod; me = [(E3, (0, 0, 0))]; [x.xf(None, HEAD_P) for x in H]                 # шолом і кермо — в осях машини, як і кузов (жодних зсувів у рендері); кермо крутиться навколо mounts.steer
    for x in S: x.xf(rot('x', STEER_T), STEER_P); x.misc = TURN + 100
    S.add(arms())
    if lod == 0: return {p + 'body': B, p + 'wheelF': F, p + 'wheelR': R, p + 'steer': S, p + 'helmet': H}, {p + 'body': me, p + 'wheelF': wplace(WF), p + 'wheelR': wplace(WR), p + 'steer': me, p + 'helmet': me}
    B.add(H); lod == 1 and B.add(S)
    if lod == 1: return {p + 'body': B, p + 'wheelF': F, p + 'wheelR': R}, {p + 'body': me, p + 'wheelF': wplace(WF), p + 'wheelR': wplace(WR)}
    for W, m in ((WF, F), (WR, R)):
        for M, t in wplace(W): B.add([x.copy().xf(M, t) for x in m])
    return {p + 'body': B}, {p + 'body': me}

def save_blend(path, meshes, place):
    """сцена для перегляду: кожен меш — окремий об'єкт на своєму місці (рівні деталізації поруч), кольори — за матеріалом"""
    bpy.ops.wm.read_factory_settings(use_empty=True); C = {PAINT: (.05, .16, .7), CARBON: (.02, .02, .022), TYRE: (.015,) * 3, METAL: (.4,) * 3, GLASS: (.01,) * 3, RAINLIGHT: (.8, .01, .01), LED: (1,) * 3, CLOTH: (.1, .1, .12), BLACK: (.004,) * 3, MIRROR: (.8,) * 3, HELMET: (.8, .7, .1), DISPLAY: (.1, .9, .5)}; M = []
    for k in range(12): m = bpy.data.materials.new('m%02d' % k); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*C[k], 1); b.inputs['Roughness'].default_value = .3 if k in (PAINT, HELMET, GLASS) else .6; b.inputs['Metallic'].default_value = float(k in (METAL, MIRROR)); M.append(m)
    for name, m in meshes.items():
        P, N, F = np.vstack([p.P for p in m]), np.vstack([p.N for p in m]), np.vstack([p.F + o for p, o in zip(m, np.cumsum([0] + [len(p.P) for p in m]))]); mt = np.concatenate([np.full(len(p.F), p.mat) for p in m])
        for i, (R, t) in enumerate(place[name]):
            ob = bmesh_from('%s%s' % (name, '_%d' % i if i else ''), P @ np.asarray(R).T + np.asarray(t) + A(2.6 * int(name[1]), 0, 0), F); me = ob.data; [me.materials.append(x) for x in M]
            if len(me.polygons) == len(F): me.polygons.foreach_set('material_index', mt.astype(np.int32)); me.normals_split_custom_set_from_vertices(bl(N @ np.asarray(R).T).tolist())
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path)); log('сцена:', path)
NEED_M = 'tcam nosecam rwingcam helmet eye eyeDir steer wrist rain rainL rainR ledL ledR exhaust halo'.split()
NEED_D = 'nickrw nickcover nickside num pod chassis nose rwend rwmain fwflap fwend airbox mirror helmside helmtop tyre cover'.split()
def check():
    """самоперевірка вже записаних файлів: межі, номери матеріалів і зон, габарити, нічого нижче асфальту, усі точки й наліпки на місці"""
    J = json.load(open(os.path.join(OUT, 'car.json'), encoding='utf-8')); B = open(os.path.join(OUT, 'car.bin'), 'rb').read(); T, bad = {}, []; lo, hi = np.full(3, 9.), np.full(3, -9.)
    for n, m in J['meshes'].items():
        V = np.frombuffer(B, np.dtype([('p', '<i2', 4), ('n', 'i1', 4), ('t', '<u2', 2), ('d', 'u1', 4)]), m['v'], m['vo']); F = np.frombuffer(B, '<u4' if m['wide'] else '<u2', m['i'], m['io']).reshape(-1, 3).astype(int); P = V['p'][:, :3] * SCALE; N = V['n'][:, :3].astype(float); T[n] = len(F)
        for W, k in ((WF, 'wheelF'), (WR, 'wheelR')):
            if k in n: P = P + A(W['x'], W['y'], W['z'])
        l = np.linalg.norm(N, axis=1); g = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); a = np.linalg.norm(g, axis=1); d = (unit(g) * unit(N[F].sum(1))).sum(1); D = V['d']; lo, hi = np.minimum(lo, P.min(0)), np.maximum(hi, P.max(0))
        for q0, t in ((F.max() < m['v'] and F.min() >= 0, 'індекси'), (P[:, 1].min() > -1e-6, 'нижче асфальту %.4f' % P[:, 1].min()), (l.min() > 90, 'нормалі'), (D[:, 1].max() < 12, 'матеріали'), (set(D[:, 2].tolist()) <= set(range(14)) | {SUIT, GLOVE} | set(range(20, 75)), 'зони'), (m['vo'] % 4 == 0 and m['io'] % 4 == 0, 'вирівнювання'), (((d < -.2) & (a > 2e-6)).sum() <= 2, 'вивернутих трикутників %d' % ((d < -.2) & (a > 2e-6)).sum())): q0 or bad.append(n + ': ' + t)
        log('%-10s x %.3f…%.3f  y %.3f…%.3f  z %.3f…%.3f  AO %d…%d  матеріали %s  наліпок %d' % (n, *[f(P[:, i]) for i in range(3) for f in (np.min, np.max)], D[:, 0].min(), D[:, 0].max(), ','.join(map(str, sorted(set(D[:, 1].tolist())))), (V['t'].sum(1) > 0).sum()))
    bad += ['немає точки ' + k for k in NEED_M if k not in J['mounts']] + ['немає наліпки ' + k for k in NEED_D if k not in J['decals']]
    if {'0', '1', '2'} <= set(LODS):
        S = [sum(v * (2 if 'wheel' in n else 1) for n, v in T.items() if n[1] == str(l)) for l in range(3)]; log('разом у кадрі: L0 %d, L1 %d, L2 %d; габарити %s; car.bin %d байтів' % (*S, (hi - lo).round(3).tolist(), len(B))); bad += ['L%d завеликий' % i for i in range(3) if S[i] > (90000, 20000, 4200)[i]] + (['car.bin завеликий'] if len(B) > 2.4e6 else [])
    log('УВАГА: ' + '; '.join(bad) if bad else 'перевірка: усе гаразд')

def main():
    out, place = {}, {}
    for l in [int(c) for c in LODS]:
        m, pl = build(l); place.update(pl)
        if SPP: bake_ao(m, pl, SPP if l == 0 else max(16, SPP // 2), os.path.join(OUT, 'tex', 'carshadow.webp') if l == 0 else None); [spin_ao(w) for n, w in m.items() if 'wheel' in n]; log('AO для L%d готове' % l)
        out.update(m)
    J = dict(wheels=dict(front=WF, rear=WR), mounts=MOUNTS, steerTilt=STEER_T, decals={k: dict(rect=[round(x, 6) for x in decal_rect(k)], size=list(v[1]), personal=bool(v[2])) for k, v in DECALS.items()}); write(out, J); check()
    if BLEND: save_blend(BLEND, out, place)
if __name__ == '__main__': main()
