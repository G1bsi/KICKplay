# br3_tex_nature.py — власні «скани» природи для br3: атлас гілочок, ґрунти, кора. Нічого не завантажуємо: усе змодельоване числами й сфотографоване згори (Cycles).
# Крок 1 (Blender, без вікна):       blender -b --factory-startup --python blender/br3_tex_nature.py -- atlas <папка проміжних файлів> [розмір]
# Крок 2 (звичайний python, numpy+Pillow):  python blender/br3_tex_nature.py pack <папка проміжних файлів> <папка public/br3/tex>
#   → leaf_c.webp (1024: колір + прозорість), leaf_n.webp (нахил листка + просвіт), leaf_c-lite.webp і leaf_n-lite.webp (телефон); майстри 2048 лишаються в папці проміжних файлів
# Інші «скани»: ґрунти й солома — br3_tex_ground.py, кора, зріз, камінь і мох — br3_tex_bark.py.
# Ті самі числа-зерна → той самий результат. Одиниці — метри; у клітинці атласа (0,0) — місце кріплення гілочки (низ посередині), +y — куди вона росте.
import sys, os, math, json
import numpy as np
try: import bpy; BL = True
except ImportError: BL = False
ARG = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
PI = math.pi

# ───────────────────────── розкладка атласа (у частках майстра 2048; x, y від верхнього лівого кута) ─────────────────────────
#  назва: (x, y, ширина, висота у пікселях майстра, ширина клітинки в метрах)
CELLS = {
  'pine_a': (0, 0, 512, 512, 1.0), 'pine_b': (512, 0, 512, 512, 1.0), 'oak_a': (1024, 0, 512, 512, 1.15), 'oak_b': (1536, 0, 512, 512, 1.15),
  'birch_a': (0, 512, 512, 768, .95), 'birch_b': (512, 512, 512, 768, .95), 'bush_a': (1024, 512, 512, 512, .58), 'bush_b': (1536, 512, 512, 512, .70),
  'litter': (1024, 1024, 256, 256, .34), 'rosette': (1280, 1024, 256, 256, .34), 'clover': (1536, 1024, 256, 256, .26), 'cones': (1792, 1024, 256, 256, .26),
  'dead': (0, 1280, 512, 768, .72), 'stalks': (512, 1280, 512, 768, .60), 'fern': (1024, 1280, 256, 768, .32), 'nettle': (1280, 1280, 256, 768, .34), 'wheat': (1536, 1280, 256, 768, .27), 'reed': (1792, 1280, 256, 768, .72),
}

# ───────────────────────── геометрія числами ─────────────────────────
def nz(v): v = np.asarray(v, float); return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
_G = {}
def grid(nu, nv):
    k = (nu, nv)
    if k not in _G:
        i, j = np.meshgrid(np.arange(nu), np.arange(nv), indexing='ij'); a = (i * (nv + 1) + j).ravel(); b = a + 1; c = a + nv + 1; d = c + 1
        _G[k] = np.concatenate([np.stack([a, b, d], 1), np.stack([a, d, c], 1)])
    return _G[k]
class MB:   # накопичувач сітки: вершини, колір (лінійний), пропускання світла 0…1, трикутники
    def __init__(s): s.V, s.C, s.T, s.F, s.n, s.P, s.pn = [], [], [], [], 0, [], 0
    def add(s, V, F, C, t=.5, k=1):   # k — скільки однакових частин у цій порції
        n = len(V); s.V.append(np.asarray(V, 'f4')); s.C.append(np.broadcast_to(np.asarray(C, 'f4'), (n, 3))); s.T.append(np.broadcast_to(np.float32(t), (n,))); s.F.append(np.asarray(F) + s.n); s.P.append(np.repeat(np.arange(k), n // k) + s.pn); s.pn += k; s.n += n
    def out(s): return np.concatenate(s.V), np.concatenate(s.C), np.concatenate(s.T), np.concatenate(s.F), np.concatenate(s.P)
def polyline(p, d, L, n, rng, jit=.1, trop=(0, 0, 0), k=0.):   # гілочка: відрізки з випадковим хитанням і потягом у бік trop
    P = [np.asarray(p, float)]; d = nz(d); w = np.zeros(3)
    for i in range(n): w = w * .5 + rng.normal(size=3) * jit; d = nz(d + w * (1 / n) * 3 + np.asarray(trop, float) * k / n); P.append(P[-1] + d * L / n)
    return np.array(P)
def frames(P):
    T = nz(np.gradient(P, axis=0)); a = np.array([0, 0, 1.]) if abs(T[0][2]) < .9 else np.array([1., 0, 0]); N = []
    for t in T: a = nz(a - t * (a @ t)); N.append(a)
    N = np.array(N); return T, N, np.cross(T, N)
def tube(mb, P, r0, r1, sides, col, t=.06, bump=0., rng=None):
    n = len(P); T, A, B = frames(P); a = np.arange(sides) / sides * 2 * PI; s = np.linspace(0, 1, n)[:, None, None]; R = (r0 + (r1 - r0) * s)
    if bump and rng is not None: R = R * (1 + bump * rng.normal(size=(n, sides, 1)))
    V = P[:, None] + (np.cos(a)[None, :, None] * A[:, None] + np.sin(a)[None, :, None] * B[:, None]) * R
    i, j = np.meshgrid(np.arange(n - 1), np.arange(sides), indexing='ij'); a0 = (i * sides + j).ravel(); b0 = (i * sides + (j + 1) % sides).ravel(); c0 = a0 + sides; d0 = b0 + sides
    c = np.asarray(col, float); C = np.broadcast_to(c, (n, sides, 3)) if c.ndim == 1 else np.broadcast_to(c[:, None], (n, sides, 3))
    if rng is not None: C = C * (1 + .18 * rng.normal(size=(n, sides, 1)))
    mb.add(V.reshape(-1, 3), np.concatenate([np.stack([a0, b0, d0], 1), np.stack([a0, d0, c0], 1)]), np.clip(C, .008, .8).reshape(-1, 3), t)
def basis(D, N): D = nz(D); N = np.asarray(N, float); N = nz(N - D * (N * D).sum(-1, keepdims=True)); return np.cross(D, N), D, N
def place(mb, tpl, p, d, n, s, tint, t=.5):   # один листок із шаблону: вершини (x поперек, y уздовж, z — нормаль)
    X, Y, Z = basis(d, n); V, C, nu, nv = tpl; mb.add(np.asarray(p) + s * (V[:, :1] * X + V[:, 1:2] * Y + V[:, 2:3] * Z), grid(nu, nv), np.clip(C * tint, .006, .8), t)

# ───────────────────────── листки ─────────────────────────
SH = {   # пів ширини вздовж листка (частки довжини)
  'birch': ([0, .03, .10, .20, .30, .42, .56, .70, .84, .94, 1], [.0, .10, .25, .345, .36, .315, .235, .15, .07, .02, 0]),
  'small': ([0, .1, .28, .5, .7, .88, 1], [0, .12, .255, .295, .25, .12, 0]),
  'hazel': ([0, .05, .18, .38, .58, .76, .88, .95, 1], [0, .24, .41, .47, .45, .35, .19, .07, 0]),
  'nettle': ([0, .04, .14, .3, .5, .7, .88, 1], [0, .17, .26, .255, .2, .125, .05, 0]),
  'pinnule': ([0, .1, .5, .82, 1], [.17, .21, .18, .1, 0]),
  'round': ([0, .1, .3, .55, .8, .94, 1], [0, .17, .37, .46, .40, .22, 0]),
  'plantain': ([0, .16, .32, .5, .7, .88, 1], [.022, .028, .085, .15, .145, .07, 0]),
}
def leaf(kind, rng, base, vein=.22, brown=0., nu=None, nv=8):
    """шаблон листка довжиною 1: форма краю, складка по головній жилці, вигин, хвилі, жилки; повертає (вершини, колір, nu, nv)"""
    oak = kind == 'oak'; nu = nu or (52 if oak else 34); u = np.linspace(0, 1, nu + 1); v = np.linspace(-1, 1, nv + 1); av = np.abs(v); w = np.zeros((nu + 1, 2)); lat = np.zeros((nu + 1, 2)); wave = np.zeros((nu + 1, 2))
    for k in (0, 1):   # ліва й права половини трохи різні
        if oak:
            env = .335 * np.sin(PI * np.clip(u, 0, 1) ** 1.42) ** .72; n = 3.7 + rng.random() * .8; ph = rng.random() * .3 - .05; lob = (.5 + .5 * np.cos(2 * PI * (n * u + ph))) ** .52; dep = (.52 + .16 * rng.random()) * np.clip((u - .06) / .18, 0, 1) * np.clip((1.0 - u) / .16, 0, 1)
            w[:, k] = env * (1 - dep * (1 - lob)) * (1 + .06 * rng.normal()); lat[:, k] = np.exp(-((1 - lob) / .035) ** 2); wave[:, k] = np.sin(2 * PI * (n * u + ph) + .8)
        else:
            env = np.interp(u, *SH[kind]); teeth = {'birch': (15, .13), 'hazel': (19, .09), 'nettle': (13, .22)}.get(kind, (0, 0)); saw = (u * teeth[0] + rng.random()) % 1; w[:, k] = env * (1 - teeth[1] * saw) * (1 + .06 * rng.normal())
            n = {'birch': 7, 'hazel': 8, 'nettle': 6, 'round': 5, 'small': 5}.get(kind, 0); q = (u * n + rng.random()) % 1 - .5
            if n: lat[:, k] = np.exp(-(q / .11) ** 2) * np.clip(u / .08, 0, 1); wave[:, k] = np.cos(2 * PI * q)
    W = np.where(v[None, :] < 0, w[:, :1], w[:, 1:]); LT = np.where(v[None, :] < 0, lat[:, :1], lat[:, 1:]); WV = np.where(v[None, :] < 0, wave[:, :1], wave[:, 1:])
    x = v[None] * W; sk = {'oak': .34, 'birch': .42, 'hazel': .45, 'nettle': .4}.get(kind, .25); yy = u[:, None] + np.abs(x) * sk * np.clip((1 - u[:, None]) / .3, 0, 1)
    fold = .10 + .25 * rng.random(); bend = (.25 + .7 * rng.random()) * (1 if rng.random() < .85 else -1); th = bend * yy; z0 = -(1 - np.cos(th)) / max(abs(bend), 1e-3) * np.sign(bend); y0 = np.sin(th) / bend
    z = z0 + fold * np.abs(x) + .012 * WV * av[None] ** 1.5 + .05 * rng.normal() * x + .03 * np.sin(u[:, None] * 5 + rng.random() * 6) * v[None] * W * 3
    base = np.asarray(base, float); C = np.broadcast_to(base, (nu + 1, nv + 1, 3)).copy(); mid = np.exp(-(np.abs(x) / .016) ** 2)
    C *= (1 + .10 * np.sin(u * 9 + rng.random() * 6)[:, None, None] * rng.random()); C *= 1 - vein * .35 * (WV * av[None])[..., None]; C = C * (1 - np.clip(.55 * LT + mid, 0, 1)[..., None] * vein) + np.array([1.5, 1.35, 1.6]) * base * np.clip(.55 * LT + mid, 0, 1)[..., None] * vein
    if brown > 0:   # підсохлий край і плями
        e = np.clip((av[None] - (1.05 - brown)) / .3, 0, 1) * np.clip(.5 + .8 * np.sin(u * 11 + rng.random() * 6), 0, 1)[:, None] + np.clip((u - (1.1 - brown)) / .2, 0, 1)[:, None]; e = np.clip(e, 0, 1)[..., None]; C = C * (1 - e) + np.array([.16, .095, .04]) * e
    return np.stack([x, y0, z], -1).reshape(-1, 3), C.reshape(-1, 3), nu, nv
def tint(rng, v=.18, warm=.10):   # різнобій від листка до листка: яскравість і тепліше/холодніше
    a = 1 + v * np.clip(rng.normal(), -1.8, 1.8); h = warm * np.clip(rng.normal(), -1.8, 1.8); return np.array([a * (1 + h), a, a * (1 - .8 * h)])
def petiole(mb, a, b, r, col): m = (a + b) / 2 + np.array([0, 0, .1]) * np.linalg.norm(b - a); tube(mb, np.array([a, m, b]), r, r * .8, 3, col, .15)

GREEN = {'oak': (.076, .104, .034), 'birch': (.112, .146, .046), 'small': (.064, .092, .034), 'hazel': (.092, .124, .044), 'nettle': (.050, .092, .028), 'fern': (.080, .112, .030)}
def shoot_leaves(mb, P, tpls, rng, L, count, s0, pet, col_p, up=.25, face=1., spread=.8, yellow=0., t=.5, zk=.6, droop=(0, 1, 0)):
    """листки спіраллю вздовж гілочки P, від частки s0 до кінця"""
    n = len(P) - 1; T = nz(np.gradient(P, axis=0)); ph = rng.random() * 6.28; droop = np.asarray(droop, float)
    for i in range(count):
        s = s0 + (1 - s0) * (i + .5 + .35 * rng.normal()) / count; s = min(max(s, 0), 1) * n; k = min(int(s), n - 1); f = s - k; p = P[k] * (1 - f) + P[k + 1] * f; d = T[k]; ph += 2.39996 + .3 * rng.normal()
        a = nz(np.cross(d, [0, 0, 1.])); rad = a * math.cos(ph) + np.array([0, 0, 1.]) * math.sin(ph) * zk; tip = i / max(count - 1, 1); ld = nz(d * (.45 + .9 * tip ** 3) + rad * spread + droop * up + rng.normal(size=3) * .12)
        nrm = nz(np.array([0, 0, face]) + rng.normal(size=3) * .42 + rad * .25); l = L * (1 + .16 * rng.normal()) * (.82 + .18 * math.sin(PI * min(1, .25 + s / n))); b = p + ld * pet * (.8 + .4 * rng.random()); petiole(mb, p, b, .0007 + L * .006, col_p)
        c = tint(rng)
        if rng.random() < yellow: c = c * np.array([3.6, 2.15, 1.2]) * (.75 + .5 * rng.random())
        place(mb, tpls[rng.integers(len(tpls))], b, ld, nrm, l, c, t)

def cell_oak(v):   # ціла гілка ~1,1 м: вісь → бічні → пагінці, листя розетками на кінцях
    rng = np.random.default_rng(100 + v); mb = MB(); T = [leaf('oak', rng, GREEN['oak'], brown=.12 * (i % 3 == 0), nu=36, nv=6) for i in range(14)]; bark = (.080, .066, .048); gp = (.12, .14, .055)
    ax = polyline((0, -.02, -.03), (.10 - .2 * v, 1, 0), .84, 18, rng, .15); tube(mb, ax, .0085, .0028, 6, bark, rng=rng); N = 12 + v
    for i, s in enumerate(np.linspace(.10, .93, N)):
        q = s * 18; k = min(int(q), 17); p = ax[k] + (ax[k + 1] - ax[k]) * (q - k); sd = 1 if (i + v) % 2 else -1; L = np.interp(s, [0, .25, .6, 1], [.40, .47, .36, .17]) * (1 + .16 * rng.normal()); a = 1.22 - .48 * s + .12 * rng.normal()
        P = polyline(p, (sd * math.sin(a), math.cos(a), .60 * rng.normal()), L, 10, rng, .20, (0, 1, 0), .45); tube(mb, P, .0042, .0016, 5, bark, rng=rng); shoot_leaves(mb, P[-4:], T, rng, .098, 7, .2, .006, gp, up=.08, spread=1.0); m = 2 + (L > .3) + (L > .42)
        for j in range(m):
            t = (.22 + .56 * j / max(m - 1, 1) + .06 * rng.normal()) * 10; kk = min(max(int(t), 1), 8); s2 = 1 if (j + i) % 2 else -1; tt = nz(P[kk + 1] - P[kk]); sv = nz(np.cross(tt, [0, 0, 1.])) * s2; Q = polyline(P[kk], tt * .7 + sv * .8 + np.array([0, .15, .5 * rng.normal()]), .11 + .10 * rng.random(), 5, rng, .16, (0, 1, 0), .3); tube(mb, Q, .0021, .0012, 4, bark, rng=rng); shoot_leaves(mb, Q, T, rng, .092, 6, .30, .006, gp, up=.10, spread=1.0)
    shoot_leaves(mb, ax[-7:], T, rng, .098, 10, .05, .006, gp, up=.2, spread=1.0); return mb
def cell_birch(v):   # звислі пасма ~1,3 м; в атласі ростуть угору, на дереві висять
    rng = np.random.default_rng(200 + v); mb = MB(); T = [leaf('birch', rng, GREEN['birch'], brown=.08 * (i % 4 == 0), nu=20, nv=6) for i in range(10)]; bark = (.075, .050, .040); gp = (.16, .17, .06); n = 10 + v
    for i in range(n):
        o = (i - (n - 1) / 2) / ((n - 1) / 2); x = o * .06 + .02 * rng.normal(); a = o * (.36 + .10 * v) + .07 * rng.normal(); L = (1.24 - .34 * o * o) * (.74 + .28 * rng.random()); y0 = -.03 + (.10 * rng.random() if i % 3 else 0)
        P = polyline((x * .5, y0, .014 * i - .07), (math.sin(a), math.cos(a), .12 * rng.normal()), L, 22, rng, .13, (-o * .12, 1, 0), .5); tube(mb, P, .0032, .0010, 5, bark, rng=rng); shoot_leaves(mb, P, T, rng, .055, int(L * 21), .05, .015, gp, up=.75, spread=.78, yellow=.022, zk=.7)
        for j in range(6):
            q = (.06 + .70 * rng.random()) * 22; k = int(q); sd = rng.choice([-1, 1]); Q = polyline(P[k], (sd * .8, 1, .5 * rng.normal()), .12 + .16 * rng.random(), 7, rng, .16, (0, 1, 0), .8); tube(mb, Q, .0015, .0007, 4, bark, rng=rng); shoot_leaves(mb, Q, T, rng, .050, 6, .15, .013, gp, up=.75, spread=.78, yellow=.03, zk=.7)
    return mb
def cell_bush(v):
    rng = np.random.default_rng(300 + v); mb = MB(); bark = (.070, .055, .042); gp = (.12, .13, .05)
    if v == 0:   # дрібнолистий чагар (терен, бирючина)
        T = [leaf('small', rng, GREEN['small'], nu=16, nv=6, brown=.1 * (i % 3 == 0)) for i in range(7)]; ax = polyline((0, -.02, 0), (.06, 1, 0), .42, 12, rng, .16); tube(mb, ax, .0042, .0018, 6, bark, rng=rng)
        for i, s in enumerate(np.linspace(.06, .95, 16)):
            q = s * 12; k = min(int(q), 11); p = ax[k] + (ax[k + 1] - ax[k]) * (q - k); sd = 1 if i % 2 else -1; L = np.interp(s, [0, .3, .7, 1], [.24, .27, .19, .12]) * (1 + .16 * rng.normal()); a = 1.12 - .42 * s
            P = polyline(p, (sd * math.sin(a), math.cos(a), .8 * rng.normal()), L, 7, rng, .22, (0, 1, 0), .3); tube(mb, P, .0020, .0008, 4, bark, rng=rng); shoot_leaves(mb, P, T, rng, .036, 14, .08, .003, gp, up=.25, spread=.85, yellow=.02)
        shoot_leaves(mb, ax, T, rng, .036, 16, .3, .003, gp, up=.25, spread=.9, yellow=.02)
    else:        # широколистий (ліщина, бузина)
        T = [leaf('hazel', rng, GREEN['hazel'], brown=.14 * (i % 3 == 0)) for i in range(7)]; ax = polyline((0, -.02, 0), (-.05, 1, 0), .47, 12, rng, .14); tube(mb, ax, .0046, .0018, 6, bark, rng=rng)
        for i, s in enumerate(np.linspace(.10, .9, 10)):
            q = s * 12; k = min(int(q), 11); p = ax[k] + (ax[k + 1] - ax[k]) * (q - k); sd = 1 if i % 2 else -1; L = np.interp(s, [0, .3, .7, 1], [.25, .28, .20, .12]) * (1 + .13 * rng.normal()); a = 1.18 - .42 * s
            P = polyline(p, (sd * math.sin(a), math.cos(a), .7 * rng.normal()), L, 7, rng, .18, (0, 1, 0), .3); tube(mb, P, .0024, .0010, 4, bark, rng=rng); shoot_leaves(mb, P, T, rng, .078, 6, .2, .010, gp, up=.15, spread=.95, yellow=.02)
        shoot_leaves(mb, ax[-6:], T, rng, .078, 6, .1, .010, gp, up=.2, spread=.95, yellow=.02)
    return mb
def needles(mb, P, rng, L, dens, col, w=.0011, s0=0., yel=0.):   # пари голок навколо пагона P: усі разом, тригранні й трохи вигнуті
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1); tot = seg.sum(); n = int(tot * (1 - s0) * dens) * 2; s = s0 + (1 - s0) * np.sort(rng.random(n)); T = nz(np.gradient(P, axis=0)); q = s * (len(P) - 1); k = np.minimum(q.astype(int), len(P) - 2); f = (q - k)[:, None]; p = P[k] * (1 - f) + P[k + 1] * f; d = T[k] * (1 - f) + T[k + 1] * f
    A = nz(np.cross(d, [0.13, 0.2, 1.])); B = np.cross(d, A); ph = np.repeat(rng.random(n // 2 + 1) * 6.283, 2)[:n] + rng.normal(size=n) * .12; rad = A * np.cos(ph)[:, None] + B * np.sin(ph)[:, None]
    op = np.interp(s, [0, .75, 1], [1.05, .78, .30]) + .16 * rng.normal(size=n); D = nz(d * np.cos(op)[:, None] + rad * np.sin(op)[:, None]); l = L * (1 + .13 * rng.normal(size=n)) * np.interp(s, [0, .1, .9, 1], [.8, 1, 1, .85]); side = nz(np.cross(D, rng.normal(size=(n, 3)))); up = np.cross(side, D); bend = .10 * rng.normal(size=(n, 1)) + .05
    m = 4; tt = np.linspace(0, 1, m); V = np.zeros((n, m, 3, 3))
    for i, t in enumerate(tt):
        c = p + D * (l * t)[:, None] + up * (l[:, None] * bend * t * t); r = w * (1 - .75 * t ** 3)
        for j in range(3): V[:, i, j] = c + (side * math.cos(j * 2.0944) + up * math.sin(j * 2.0944)) * r
    F = []
    for i in range(m - 1):
        for j in range(3): a = i * 3 + j; b = i * 3 + (j + 1) % 3; F += [[a, b, b + 3], [a, b + 3, a + 3]]
    F = (np.array(F)[None] + (np.arange(n) * m * 3)[:, None, None]).reshape(-1, 3); br = 1 + .20 * np.repeat(rng.normal(size=n // 2 + 1), 2)[:n] ; C = np.asarray(col)[None] * br[:, None] * np.stack([1 + .10 * rng.normal(size=n), np.ones(n), 1 + .14 * rng.normal(size=n)], 1)
    old = (rng.random(n) < yel * np.clip(1.25 - s * 1.3, 0, 1))[:, None]; C = np.where(old, np.array([.20, .135, .045]) * br[:, None], C); G = np.interp(tt, [0, .2, 1], [.72, .95, 1.18]); C = C[:, None, None] * G[None, :, None, None] * np.ones((1, 1, 3, 1)); mb.add(V.reshape(-1, 3), F, np.clip(C, .008, .7).reshape(-1, 3), .30, k=n)
def cell_pine(v):   # лапа ~1 м: вісь, бічні гілочки з 2–4 пагонами, хвоя лише на молодих кінцях
    rng = np.random.default_rng(400 + v); mb = MB(); bark = (.130, .082, .050); col = (.060, .092, .042); ax = polyline((0, -.02, -.03), (.10 - .2 * v, 1, 0), .60, 14, rng, .16); tube(mb, ax, .0105, .0045, 7, bark, bump=.10, rng=rng)
    def shoot(p, d, L, k=1.): P = polyline(p, d, L, 9, rng, .13, (0, 1, 0), .75); tube(mb, P, .0046 * k, .0024 * k, 6, bark, bump=.12, rng=rng); needles(mb, P, rng, .064, 520, np.array(col) * (1 + .13 * rng.normal()), w=.00145, s0=.18, yel=.14); tip = P[-1] + nz(P[-1] - P[-2]) * .012; tube(mb, np.array([P[-1], (P[-1] + tip) / 2, tip]), .0032, .0012, 5, (.22, .145, .085), rng=rng)
    for a, z in ((0, 0), (-.72, .4), (.68, .3), (-.28, -.9), (.34, .9)): shoot(ax[-1], (math.sin(a), math.cos(a), z * .75), .22 * (1 + .1 * rng.normal()))
    W = [(.80, -1.0, .30), (.76, .95, .32), (.56, 1.12, .38), (.50, -1.1, .40), (.30, -1.2, .40), (.26, 1.22, .37), (.64, -.35, .26), (.42, .40, .26)] if v == 0 else [(.84, .85, .28), (.70, -1.0, .36), (.62, 1.08, .36), (.44, -.95, .40), (.36, 1.18, .42), (.20, -1.25, .36), (.55, .2, .26), (.30, -.3, .27)]
    for i, (s, a, L) in enumerate(W):
        q = s * 14; k = min(int(q), 13); p = ax[k] + (ax[k + 1] - ax[k]) * (q - k); z = .55 * rng.normal(); L *= 1 + .10 * rng.normal(); P = polyline(p, (math.sin(a), math.cos(a), z), L * .55, 6, rng, .13, (0, 1, 0), .4); tube(mb, P, .0062, .0042, 6, bark, bump=.12, rng=rng); d = nz(P[-1] - P[-2]); sv = nz(np.cross(d, [0, 0, 1.])); shoot(P[-1], d, L * .55)
        shoot(P[-1], d * .8 + sv * .75 + np.array([0, 0, .5 * rng.normal()]), L * .46); shoot(P[-1], d * .8 - sv * .75 + np.array([0, 0, .5 * rng.normal()]), L * .46)
        if L > .33: shoot(P[3], d * .7 + sv * (.9 if i % 2 else -.9) + np.array([0, .2, .4 * rng.normal()]), L * .44)
    return mb
def branchlet(mb, p, d, L, r, lev, rng, col, k=.62, trop=(0, 1, 0), tk=.25):   # суха гілка, що галузиться
    n = 9; P = polyline(p, d, L, n, rng, .24, trop, tk); tube(mb, P, r, r * .45, 6 if lev > 1 else 4, np.asarray(col) * (1 + .15 * rng.normal()), bump=.10, rng=rng)
    if lev <= 0: return
    m = {3: 8, 2: 6, 1: 4}.get(lev, 3); sd = rng.choice([-1, 1])
    for i in range(m):
        s = .16 + .8 * (i + .6 * rng.random()) / m; q = s * n; j = min(int(q), n - 1); pp = P[j] + (P[j + 1] - P[j]) * (q - j); t = nz(P[j + 1] - P[j]); side = nz(np.cross(t, [0, 0, 1.])); sd = -sd; a = .62 + .35 * rng.random(); dd = t * math.cos(a) + (side * sd + np.array([0, 0, 1.]) * .55 * rng.normal()) * math.sin(a)
        if rng.random() < .10: continue
        branchlet(mb, pp, dd, L * (k - .25 * s) * (.8 + .4 * rng.random()), r * (.62 - .2 * s), lev - 1, rng, col, k, trop, tk)
def cell_dead():
    rng = np.random.default_rng(500); mb = MB(); branchlet(mb, (0, -.02, 0), (.03, 1, 0), .84, .0105, 3, rng, (.155, .135, .115), .56, (0, 1, 0), .15); return mb
def cell_stalks():   # сухі лугові стебла: волоть, колосок, зонтик, зігнуті листки
    rng = np.random.default_rng(600); mb = MB(); straw = np.array([.36, .275, .145])
    for i in range(30):
        x = np.clip(rng.normal(), -1.8, 1.8) * .050; a = x * 2.0 + rng.normal() * .07; L = .50 + .31 * rng.random(); c = straw * (.62 + .55 * rng.random()) * np.array([1, 1 + .06 * rng.normal(), 1 + .2 * rng.normal()]); kind = i % 5; n = 12; P = polyline((x, -.02, .04 * rng.normal()), (math.sin(a), math.cos(a), .2 * rng.normal()), L, n, rng, .07, (np.sign(a) * .8, -.25, 0), .20); g = np.linspace(0, 1, n + 1)[:, None]; cc = np.array([.12, .135, .05]) * (1 - np.clip(g * 2.2, 0, 1)) + c * np.clip(g * 2.2, 0, 1); tube(mb, P, .0015, .0007, 4, cc, .25)
        if kind in (0, 3):   # розлога волоть
            for j in range(16):
                q = (.66 + .33 * j / 16) * n; k = min(int(q), n - 1); p = P[k] + (P[k + 1] - P[k]) * (q - k); t = nz(P[k + 1] - P[k]); b = 2.4 * j; l = (.075 * (1 - j / 18) + .012) * (.8 + .4 * rng.random()); d = nz(t * .85 + np.array([math.cos(b), 0, math.sin(b)]) * .75); Q = polyline(p, d, l, 4, rng, .2, (0, -1, 0), .3); tube(mb, Q, .0005, .0004, 3, c, .3)
                for m in range(4): e = Q[min(1 + m, 4)]; dd = nz(d + rng.normal(size=3) * .5); tube(mb, np.array([e, e + dd * .0035, e + dd * .0075]), .0014, .0004, 4, c * (1.1 + .3 * rng.random()), .35)
        elif kind == 1:   # щільний циліндричний колосок
            for j in range(120): q = (.86 + .14 * rng.random()) * n; k = min(int(q), n - 1); p = P[k] + (P[k + 1] - P[k]) * (q - k); b = rng.random() * 6.28; d = nz(nz(P[k + 1] - P[k]) * 1.1 + np.array([math.cos(b), 0, math.sin(b)])); tube(mb, np.array([p, p + d * .0035, p + d * .007]), .0011, .0003, 3, c * (.75 + .5 * rng.random()), .3)
        elif kind == 2:   # однобока китиця
            for j in range(26):
                q = (.72 + .27 * j / 26) * n; k = min(int(q), n - 1); p = P[k] + (P[k + 1] - P[k]) * (q - k); d = nz(nz(P[k + 1] - P[k]) + np.array([np.sign(a) * .9, -.25, .5 * rng.normal()])); l = .020 * (1 - .5 * j / 26)
                for m in range(3): dd = nz(d + rng.normal(size=3) * .25); tube(mb, np.array([p, p + dd * l * .5, p + dd * l]), .0013, .0003, 3, c * np.array([1.0, .86, .8]) * (.7 + .5 * rng.random()), .3)
        elif i in (4, 19):   # сухий зонтик
            for j in range(13): b = j * 2.4; r = math.sqrt((j + .5) / 13) * .05; e = P[-1] + np.array([math.cos(b) * r, .040 - r * .25, math.sin(b) * r]); tube(mb, np.array([P[-1], (P[-1] + e) / 2 + [0, .004, 0], e]), .0006, .0005, 3, c * .7, .1); [tube(mb, np.array([e, e + q * .004, e + q * .009]), .0011, .0007, 3, c * (.35 + .3 * rng.random()), .1) for q in nz(rng.normal(size=(7, 3)) + [0, 1.6, 0])]
    for i in range(46):   # прикореневе листя, зігнуте дугами
        x = np.clip(rng.normal(), -2, 2) * .055; a = x * 2.4 + rng.normal() * .24; L = .18 + .30 * rng.random(); n = 10; P = polyline((x, -.02, .05 * rng.normal()), (math.sin(a), math.cos(a), .4 * rng.normal()), L, n, rng, .06, (np.sign(a), -1.1, 0), .5 + 1.4 * rng.random()); dry = rng.random() < .62; c = straw * (.5 + .5 * rng.random()) if dry else np.array([.085, .118, .036]) * (.8 + .5 * rng.random()); w = (.0020 + .0016 * rng.random()) * np.interp(np.linspace(0, 1, n + 1), [0, .3, 1], [.8, 1, .08]); T0, A, B = frames(P); sd = nz(np.cross(T0, [0, 0, 1.]) + .5 * rng.normal(size=3)); V = np.stack([P - sd * w[:, None], P + [0, 0, .0006], P + sd * w[:, None]], 1).reshape(-1, 3); mb.add(V, grid(n, 2), np.clip(c, .01, .7), .45)
    return mb
def cell_fern():
    rng = np.random.default_rng(700); mb = MB(); P = polyline((0, -.02, 0), (.02, 1, .10), .90, 24, rng, .05, (.4, 0, -1), .25); tube(mb, P, .0030, .0008, 5, (.12, .10, .045), rng=rng); TP = [leaf('pinnule', rng, GREEN['fern'], nu=7, nv=4, brown=.12 * (i % 3 == 0)) for i in range(6)]; N = 21
    for i in range(N):
        s = .13 + .85 * i / (N - 1); q = s * 24; k = min(int(q), 23); p = P[k] + (P[k + 1] - P[k]) * (q - k); t = nz(P[k + 1] - P[k]); env = np.interp(s, [.1, .22, .38, .62, .85, 1], [.070, .125, .150, .122, .062, .012])
        for sd in (-1, 1):
            a = 1.22 - .30 * s; L = env * (1 + .07 * rng.normal()); a += .07 * rng.normal(); d = nz(t * math.cos(a) + np.array([sd, 0, 0]) * math.sin(a) + np.array([0, 0, .25 * rng.normal()])); Q = polyline(p, d, L, 8, rng, .10, (0, .9, -.6), .5); tube(mb, Q, .0009, .0004, 3, (.11, .115, .04)); m = max(3, int(L / .0072)); old = np.clip((.42 - s) * 1.6 + .22 * rng.normal(), 0, .8)
            for j in range(m):
                f = (j + .7) / m; qq = f * 8; kk = min(int(qq), 7); pp = Q[kk] + (Q[kk + 1] - Q[kk]) * (qq - kk); tt = nz(Q[kk + 1] - Q[kk]); l = (.0235 * (1 - f) ** .75 + .0045) * min(1, env / .10)
                for s2 in (-1, 1): sidev = nz(np.cross([0, 0, 1.], tt)) * s2; place(mb, TP[rng.integers(6)], pp, sidev + tt * .42 + rng.normal(size=3) * .05, np.array([0, 0, 1.]) + rng.normal(size=3) * .22, l * (1 + .08 * rng.normal()), tint(rng, .10, .06) * (1 + (np.array([2.1, 1.05, .85]) - 1) * old * (.5 + .5 * f)), .5)
    return mb
def cell_nettle():
    rng = np.random.default_rng(800); mb = MB(); T = [leaf('nettle', rng, GREEN['nettle'], nu=40, brown=.12 * (i % 3 == 0)) for i in range(7)]
    for m, (x, a, H) in enumerate(((.004, .01, .95), (-.072, -.03, .74), (.074, .02, .62))):
        P = polyline((x, -.02, -.02 * m), (a, 1, 0), H, 16, rng, .05); tube(mb, P, .0030, .0014, 5, (.085, .095, .038), rng=rng); N = int(13 * H / .9);
        for i in range(N):
            s = .16 + .83 * (i / (N - 1)) ** .92; q = s * 16; k = min(int(q), 15); p = P[k] + (P[k + 1] - P[k]) * (q - k); L = np.interp(s, [0, .3, .7, .92, 1], [.075, .092, .078, .046, .028]) * (1 + .1 * rng.normal()) * (1 if m == 0 else .72); az = (i % 2) * 1.35 + .25 * rng.normal()
            for sd in (0, PI):
                h = np.array([math.cos(az + sd), 0, math.sin(az + sd) * .8]); d = nz(h + np.array([0, np.interp(s, [0, .8, 1], [-.35, -.05, .9]), 0])); b = p + nz(h + [0, .25, 0]) * L * .28; petiole(mb, p, b, .0008, (.10, .12, .045)); place(mb, T[rng.integers(7)], b, d, nz(np.array([0, .75, .8]) + h * .15 + rng.normal(size=3) * .22), L, tint(rng, .15, .07) * (np.array([2.4, 1.6, 1.1]) if s < .3 and rng.random() < .35 else 1), .5)
                if .35 < s < .93:
                    for _ in range(4): Q = polyline(p, h + rng.normal(size=3) * .5 + [0, -.4, 0], .022 + .015 * rng.random(), 4, rng, .3, (0, -1, 0), 1.5); tube(mb, Q, .0010, .0007, 3, (.13, .135, .055), .3)
    return mb
def cell_wheat():
    rng = np.random.default_rng(900); mb = MB(); gold = np.array([.40, .285, .125])
    for i in range(9):
        x = (i - 4) * .013 + rng.normal() * .005; a = (i - 4) * .014 + rng.normal() * .025; L = .56 + .13 * rng.random(); n = 14; c = gold * (.78 + .36 * rng.random()); P = polyline((x, -.02, .012 * (i % 3) - .012), (math.sin(a), math.cos(a), .1 * rng.normal()), L, n, rng, .04, (np.sign(rng.normal()) * 1.0, -.5, 0), .06); tube(mb, P, .0019, .0012, 5, c * .92, .25, rng=rng)
        d = nz(P[-1] - P[-2]); E = polyline(P[-1], d, .082 + .014 * rng.random(), 10, rng, .05, (np.sign(d[0] + .01), -1, 0), .30); az0 = rng.random() * PI; tube(mb, E, .0016, .0008, 4, c)
        for j in range(20):   # зернівки в два ряди й остюки
            q = (j + .3) / 20 * 10; k = min(int(q), 9); p = E[k] + (E[k + 1] - E[k]) * (q - k); t = nz(E[k + 1] - E[k]); h = np.array([math.cos(az0), 0, math.sin(az0)]) * (1 if j % 2 else -1)
            for w in (-.5, .5): dd = nz(t + h * .5 + np.cross(t, h) * w); m = p + h * .0022; tube(mb, np.array([m, m + dd * .003, m + dd * .007, m + dd * .0115]), .0026, .0008, 6, c * (1.0 + .25 * rng.random()), .2); aw = polyline(m + dd * .011, dd + t * 1.2, .045 + .02 * rng.random(), 5, rng, .06); tube(mb, aw, .00045, .00025, 3, c * 1.15, .3)
        if i % 2 == 0:   # сухий прапорцевий листок
            k = 6 + i % 5; Q = polyline(P[k], nz(P[k + 1] - P[k]) + np.array([(-1) ** (i // 2) * .6, 0, .3]), .13, 10, rng, .06, (0, -1, 0), 1.9); T0, A, B = frames(Q); w = .0042 * np.interp(np.linspace(0, 1, 11), [0, .3, 1], [.7, 1, .05]); sd = nz(np.cross(T0, [0, 0, 1.]) + .4 * rng.normal(size=3)); mb.add(np.stack([Q - sd * w[:, None], Q + [0, 0, .001], Q + sd * w[:, None]], 1).reshape(-1, 3), grid(10, 2), c * .85, .45)
    return mb
def cell_reed():
    rng = np.random.default_rng(1000); mb = MB()
    for m, (x, a, H) in enumerate(((.02, .01, 1.92), (-.10, -.06, 1.55), (.12, .07, 1.35), (-.03, .03, 1.1))):
        n = 22; P = polyline((x, -.03, .02 * m), (a, 1, 0), H, n, rng, .03, (.3, 0, 0), .1); g = np.linspace(0, 1, n + 1)[:, None]; tube(mb, P, .0050, .0022, 6, np.array([.20, .18, .075]) * (1 - g) + np.array([.26, .215, .10]) * g, .15, rng=rng)
        for i in range(8):   # довге листя: піднімається, ламається й падає, більшість — за вітром
            q = (.16 + .72 * i / 8 + .05 * rng.random()) * n; k = int(q); sd = 1 if rng.random() < (.72 if i % 2 else .38) else -1; L = np.interp(q / n, [0, .3, .7, 1], [.26, .44, .40, .22]) * (.75 + .5 * rng.random()); up = 1.1 + 1.3 * rng.random(); Q = polyline(P[k], (sd * .5, up, .6 * rng.normal()), L, 16, rng, .05, (sd * .9, -1, 0), .5 + 2.2 * rng.random() ** 1.6); w = .0125 * np.interp(np.linspace(0, 1, 17), [0, .2, .6, 1], [.6, 1, .75, .03]); T0, A, B = frames(Q); sv = nz(np.cross(T0, [0, 0, 1.]) + .5 * rng.normal(size=3)); dry = rng.random() + .25 * (q / n < .35); c = (np.array([.105, .128, .042]) if dry < .62 else np.array([.30, .23, .115])) * (.75 + .5 * rng.random()); gl = np.clip(np.linspace(-.4, 1.2, 17), 0, 1)[:, None]; cc = np.repeat((c * (1 - .6 * gl) + np.array([.30, .23, .115]) * .6 * gl)[:, None], 3, 1).reshape(-1, 3); mb.add(np.stack([Q - sv * w[:, None], Q + [0, 0, .004], Q + sv * w[:, None]], 1).reshape(-1, 3), grid(16, 2), cc, .45)
        if m < 3:            # волоть
            top = P[-1]; d = nz(P[-1] - P[-3]);
            for j in range(34):
                s = j / 34; p = top + d * (-.20 + .22 * s) if m == 0 else top + d * (-.15 + .17 * s); b = j * 2.4; l = (.15 - .085 * s) * (.75 + .5 * rng.random()) * (1 if m == 0 else .8); Q = polyline(p, d * 1.1 + np.array([math.cos(b) * .55, 0, math.sin(b) * .55]), l, 7, rng, .12, (.9, -.5, 0), .9); tube(mb, Q, .0006, .0003, 3, (.20, .15, .10), .3); c = np.array([.225, .165, .115]) * (.7 + .6 * rng.random())
                for e in range(16): q = Q[1 + e % 7] if e % 7 < 7 else Q[-1]; dd = nz(rng.normal(size=3) * .55 + nz(Q[-1] - Q[0])); tube(mb, np.array([q, q + dd * .006, q + dd * .013]), .0014, .0003, 3, c * (.8 + .4 * rng.random()), .4)
    return mb
def flat(mb): return mb
def cell_litter():   # опале листя пласко (для землі, вихорів, підвіконь)
    rng = np.random.default_rng(1100); mb = MB(); To = [leaf('oak', rng, (.17, .095, .042), vein=.3, brown=.2) for _ in range(4)]; Tb = [leaf('birch', rng, (.33, .235, .055), vein=.25, brown=.2) for _ in range(4)]
    for i, (x, y, a, k) in enumerate(((-.085, .085, .5, 0), (.070, .065, 2.4, 0), (.035, .265, 4.1, 0), (-.095, .27, 1.2, 0), (.105, .185, 5.3, 0), (-.01, .165, 3.0, 0), (.0, .035, 1.9, 1), (-.135, .175, 2.9, 1), (.13, .285, .8, 1), (.02, .115, .2, 1), (-.045, .225, 5.9, 1), (.125, .115, 3.6, 1), (-.13, .035, 4.4, 1), (.065, .155, 1.1, 1), (-.03, .31, 2.2, 1))):
        d = np.array([math.cos(a), math.sin(a), .15 * rng.normal()]); L = (.085 if k == 0 else .045) * (1 + .15 * rng.normal()); place(mb, (To, Tb)[k][rng.integers(4)], np.array([x, y, .01 + .004 * i]) - d * L / 2, d, (rng.normal() * .25, rng.normal() * .25, 1), L, tint(rng, .22, .10), .4)
    return mb
def cell_rosette():  # прикоренева розетка (подорожник, кульбаба) — вигляд згори; кріплення посередині
    rng = np.random.default_rng(1200); mb = MB(); T = [leaf('plantain', rng, (.070, .108, .034), vein=.3, brown=.16 * (i % 2)) for i in range(6)]
    for i in range(17): a = i * 2.4 + .15 * rng.normal(); L = .160 - .080 * i / 17; d = np.array([math.cos(a), math.sin(a), .12 + .55 * i / 19]); place(mb, T[i % 6], np.array([0, .17, .004 + .002 * i]) + d * .004, d, (0, 0, 1), L * (1 + .1 * rng.normal()), tint(rng, .16, .10), .45)
    return mb
def cell_clover():
    rng = np.random.default_rng(1300); mb = MB(); T = [leaf('round', rng, (.060, .105, .034), vein=.18, nu=14, nv=6) for _ in range(5)]
    for i in range(34):
        r = .112 * math.sqrt((i + .5) / 34); a = i * 2.4; p = np.array([math.cos(a) * r, .13 + math.sin(a) * r, .02 + .02 * rng.random()]); b = rng.random() * 6.28; s = .0175 * (1 + .25 * rng.normal()); c = tint(rng, .16, .08); tube(mb, np.array([p * [.9, .98, 0], p * [1, 1, .6], p]), .0008, .0007, 3, (.09, .12, .05))
        for j in range(3): d = np.array([math.cos(b + j * 2.094), math.sin(b + j * 2.094), .1]); place(mb, T[rng.integers(5)], p, d, (rng.normal() * .15, rng.normal() * .15, 1), s, c, .5)
    return mb
def cell_cones():    # шишки, сухі голки, скіпки
    rng = np.random.default_rng(1400); mb = MB()
    for x, y, a, L in ((-.055, .08, .6, .052), (.055, .14, 2.5, .046), (-.04, .195, 4.4, .055)):
        d = np.array([math.cos(a), math.sin(a), .1]); c = np.array([x, y, .02])
        for i in range(70): s = i / 70; b = i * 2.39996; r = .0145 * math.sin(PI * min(1, s * .92 + .12)) ** .7; ex = nz(np.cross(d, [0, 0, 1.])); ey = np.cross(ex, d); q = c + d * (s - .5) * L; n = ex * math.cos(b) + ey * math.sin(b); w = np.cross(d, n); tip = q + n * r + d * .003; mb.add(np.array([q - w * .0045, q + w * .0045, tip + w * .0042, tip + d * .004, tip - w * .0042]), np.array([[0, 1, 2], [0, 2, 4], [4, 2, 3]]), np.array([[.05, .034, .022]] * 2 + [[.155, .105, .065]] * 3) * (.8 + .4 * rng.random()), .05)
    for i in range(70): p = np.array([rng.normal() * .055, .13 + rng.normal() * .055, .004]); a = rng.random() * PI; d = np.array([math.cos(a), math.sin(a), 0]); tube(mb, polyline(p - d * .025, d, .055, 4, rng, .06), .0007, .0005, 3, np.array([.22, .13, .055]) * (.7 + .6 * rng.random()), .2)
    return mb
MAKE = {'pine_a': lambda: cell_pine(0), 'pine_b': lambda: cell_pine(1), 'oak_a': lambda: cell_oak(0), 'oak_b': lambda: cell_oak(1), 'birch_a': lambda: cell_birch(0), 'birch_b': lambda: cell_birch(1), 'bush_a': lambda: cell_bush(0), 'bush_b': lambda: cell_bush(1), 'litter': cell_litter, 'rosette': cell_rosette, 'clover': cell_clover, 'cones': cell_cones, 'dead': cell_dead, 'stalks': cell_stalks, 'fern': cell_fern, 'nettle': cell_nettle, 'wheat': cell_wheat, 'reed': cell_reed}

# ───────────────────────── Blender: сцена й проходи ─────────────────────────
def scene_reset(res, samples=48):
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    sc.cycles.device = 'GPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = False; sc.cycles.use_adaptive_sampling = False; sc.cycles.max_bounces = 4; sc.cycles.transparent_max_bounces = 48; sc.cycles.filter_width = 1.25; sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = res; sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = 'Raw'; im = sc.render.image_settings; im.file_format = 'OPEN_EXR'; im.color_depth = '32'; im.color_mode = 'RGBA'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = next(x for x in w.node_tree.nodes if x.type == 'BACKGROUND'); bg.inputs[0].default_value = (0, 0, 0, 1); bg.inputs[1].default_value = 1; return sc, bg
def mesh(name, V, C, T, F):
    me = bpy.data.meshes.new(name); n, m = len(V), len(F); me.vertices.add(n); me.vertices.foreach_set('co', V.astype('f4').ravel()); me.loops.add(m * 3); me.loops.foreach_set('vertex_index', F.astype('i4').ravel()); me.polygons.add(m); me.polygons.foreach_set('loop_start', np.arange(m, dtype='i4') * 3); me.update(calc_edges=True)
    a = me.attributes.new('Col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate([C, np.ones((n, 1), 'f4')], 1).astype('f4').ravel()); a = me.attributes.new('Tr', 'FLOAT', 'POINT'); a.data.foreach_set('value', T.astype('f4')); me.shade_smooth(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o
def mat(kind, ao=1.):   # матеріал-прохід: col колір | nrm нормаль | ao затінення | thk пропускання | hgt висота
    m = bpy.data.materials.new(kind); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); L = nt.links.new
    def attr(n): a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = n; return a
    if kind == 'thk': b = nt.nodes.new('ShaderNodeBsdfTransparent'); L(attr('Tr').outputs['Fac'], b.inputs[0]); L(b.outputs[0], out.inputs[0]); return m
    e = nt.nodes.new('ShaderNodeEmission'); L(e.outputs[0], out.inputs[0])
    if kind == 'col': L(attr('Col').outputs['Color'], e.inputs[0])
    elif kind == 'nrm': g = nt.nodes.new('ShaderNodeNewGeometry'); v = nt.nodes.new('ShaderNodeVectorMath'); v.operation = 'MULTIPLY_ADD'; v.inputs[1].default_value = v.inputs[2].default_value = (.5, .5, .5); L(g.outputs['Normal'], v.inputs[0]); L(v.outputs[0], e.inputs[0])
    elif kind == 'ao': a = nt.nodes.new('ShaderNodeAmbientOcclusion'); a.samples = 3; a.inputs['Distance'].default_value = ao; L(a.outputs['Color'], e.inputs[0])
    elif kind == 'hgt': g = nt.nodes.new('ShaderNodeNewGeometry'); s = nt.nodes.new('ShaderNodeSeparateXYZ'); L(g.outputs['Position'], s.inputs[0]); L(s.outputs[2], e.inputs[0])
    return m
def ortho(cx, cy, size, z=50.):
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = size; c.clip_end = 500; o = bpy.data.objects.new('c', c); o.location = (cx, cy, z); bpy.context.collection.objects.link(o); bpy.context.scene.camera = o; return o
def shoot(path, objs, m, samples=48):
    import OpenImageIO as oiio
    for o in objs: o.data.materials.clear(); o.data.materials.append(m)
    sc = bpy.context.scene; sc.cycles.samples = samples; f = path + '.exr'; sc.render.filepath = f; bpy.ops.render.render(write_still=True); q = oiio.ImageInput.open(f); s = q.spec(); a = np.asarray(q.read_image(0, 0, 0, s.nchannels, 'float')).reshape(s.height, s.width, s.nchannels); q.close(); os.remove(f); return a
def do_atlas(out, N=2048):
    sc, bg = scene_reset((N, N)); objs = []; tot = 0; box = {}
    for name, (x, y, w, h, wm) in CELLS.items():
        V, C, T, F, PT = MAKE[name]().out(); mg = 5.; hw = np.percentile(np.abs(V[:, 0]), 99.6); hh = np.percentile(V[:, 1], 99.7); s = min(w / wm * 1.2, (w / 2 - mg) / hw * .985, (h - mg) / hh * .985); V = V * s; ox = x + w / 2; oy = 2048 - (y + h)   # метри → пікселі майстра (гілочка сама вписується в клітинку); ріст угору
        out_v = (np.abs(V[:, 0]) > w / 2 - mg) | (V[:, 1] > h - mg); bad = np.bincount(PT, out_v) > 0; F2 = F[~bad[PT[F[:, 0]]] & (V[F][:, :, 1] > -.02 * s).all(1)]; lost = 1 - len(F2) / len(F); V = V + [ox, oy + 1, 0]; lo = V[F2.ravel()].min(0); hi = V[F2.ravel()].max(0)
        box[name] = [round(float(q), 5) for q in (lo[0] / 2048, 1 - hi[1] / 2048, hi[0] / 2048, (y + h) / 2048, ox / 2048, 2048 / s)]; print(f'{name}: {len(F)} тр., за краєм {lost:.1%}, x {lo[0]-ox:.0f}..{hi[0]-ox:.0f} з ±{w/2:.0f}, y {hi[1]-oy:.0f} з {h}, масштаб {s*wm/w:.2f}'); objs.append(mesh(name, V, C, T, F2)); tot += len(F2)
    print('усього трикутників', tot); ortho(1024, 1024, 2048, 400.); R = {}
    c = shoot(out + '/c', objs, mat('col'), 64); R['col'] = c[..., :3].astype('f2'); R['a'] = c[..., 3].astype('f2'); R['nrm'] = shoot(out + '/n', objs, mat('nrm'), 32)[..., :3].astype('f2'); R['ao'] = shoot(out + '/o', objs, mat('ao', 46.), 20)[..., 0].astype('f2')
    sc.render.film_transparent = False; bg.inputs[0].default_value = (1, 1, 1, 1); R['thk'] = shoot(out + '/t', objs, mat('thk'), 32)[..., 0].astype('f2'); np.savez(out + '/atlas.npz', **R); json.dump(box, open(out + '/atlas.json', 'w')); print('атлас готовий')   # box: u0 v0 u1 v1, u осі кріплення, метрів на всю ширину атласа

# ───────────────────────── складання (звичайний python) ─────────────────────────
def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - .055)
def lin(x): x = np.asarray(x, float); return np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
def half(a): return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
def bleed(c, a):   # колір сусідніх пікселів розтікається за край (піраміда «стиснути й розгорнути»): у дрібних розмірах немає темної чи світлої облямівки
    P = [(c * a[..., None], a)]
    while P[-1][0].shape[0] > 1: P.append((half(P[-1][0]), half(P[-1][1])))
    f = P[-1][0] / max(float(P[-1][1].reshape(-1)[0]), 1e-6)
    for cc, aa in reversed(P[:-1]): up = np.repeat(np.repeat(f, 2, 0), 2, 1); k = np.clip(aa * 4, 0, 1)[..., None]; f = up * (1 - k) + k * cc / np.maximum(aa, 1e-6)[..., None]
    return f
def pack_atlas(raw, dst, game=1024):
    from PIL import Image
    z = np.load(raw + '/atlas.npz'); a = np.clip(z['a'].astype('f4'), 0, 1); d = np.maximum(a, 1e-4)[..., None]; col = z['col'].astype('f4') / d; n = z['nrm'].astype('f4') / d * 2 - 1; ao = z['ao'].astype('f4') / d[..., 0]; th = z['thk'].astype('f4'); th = np.clip((th - (1 - a)) / d[..., 0], 0, 1); m = a > .02
    col = np.where(m[..., None], col * (.42 + .58 * np.clip(ao, 0, 1))[..., None], 0); n = np.where(m[..., None], n, [0, 0, 1]); th = np.where(m, np.clip(th * 2, 0, 1), 0); A = np.where(m, a, 0)
    col = bleed(col, A); nn = bleed(n, A); nn = nn / np.maximum(np.linalg.norm(nn, axis=-1, keepdims=True), 1e-6); tt = bleed(np.repeat(th[..., None], 3, -1), A)[..., 0]
    def save(k, name, q, aq=80, nk=None, nq=64, sfx=''):
        c, N, T, B = col, nn, tt, A
        A0 = B
        while c.shape[0] > k:   # зменшення: колір зважений непрозорістю
            w = half(B); c = np.where(w[..., None] > 1e-3, half(c * B[..., None]) / np.maximum(w, 1e-3)[..., None], half(c)); N = half(N); T = half(T); B = w
        if B is not A0:
            B = B.copy(); f = B.shape[0] / 2048
            for x, y, w, h, _ in CELLS.values():
                t = (A0[y:y + h, x:x + w] > .5).mean(); e = (slice(int(y * f), int((y + h) * f)), slice(int(x * f), int((x + w) * f))); lo, hi = 1., 5.
                for _ in range(12):
                    z = (lo + hi) / 2
                    if (B[e] * z > .5).mean() < t: lo = z
                    else: hi = z
                B[e] = np.clip(B[e] * (lo + hi) / 2, 0, 1)
        N = N / np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-6); C8 = (np.concatenate([srgb(c), B[..., None]], -1) * 255 + .5).astype('u1'); N8 = (np.stack([N[..., 0] * .5 + .5, -N[..., 1] * .5 + .5, T], -1) * 255 + .5).astype('u1')   # y нормалі — донизу картинки, як і v
        i = Image.fromarray(C8, 'RGBA'); j = Image.fromarray(N8, 'RGB')
        if q is None: i.save(name + '_c.png'); j.save(name + '_n.png')
        else:
            j = j.resize((nk, nk), Image.BOX) if nk != k else j; i.save(f'{name}_c{sfx}.webp', quality=q, alpha_quality=aq, method=6, exact=True); j.save(f'{name}_n{sfx}.webp', quality=nq, method=6)
            print(name + sfx, 'колір', k, os.path.getsize(f'{name}_c{sfx}.webp') // 1024, 'КБ, нахил', nk, os.path.getsize(f'{name}_n{sfx}.webp') // 1024, 'КБ')
    save(2048, raw + '/leaf_master', None); save(game, dst + '/leaf', 60, 38, game // 2, 62); save(game // 2, dst + '/leaf', 40, 38, game // 4, 50, '-lite')
if __name__ == '__main__':
    what = ARG[0]
    if what == 'atlas': do_atlas(ARG[1], int(ARG[2]) if len(ARG) > 2 else 2048)
    elif what == 'pack': pack_atlas(ARG[1], ARG[2])
