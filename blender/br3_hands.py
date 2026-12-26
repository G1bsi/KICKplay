# br3_hands.py — руки від першої особи для br3: власна модель «від анатомії до рукавички» (без завантажених матеріалів).
# Запуск (по черзі або «all»):  blender -b --factory-startup --python blender/br3_hands.py -- <етап> [ключі]
#   base   — анатомічна кисть як SDF (мм, права, долонею донизу: +Y до пальців, +Z тил, -X великий палець) -> сітка
#   view   — швидкі знімки глиною:  view <файл.npz> <out.png>
# Проміжні файли лежать у теці OUT (ключ --out), готові — у public/br3.
import sys, os, math, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from br3_handlib import *
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
def opt(n, d=None): return ARGS[ARGS.index('--' + n) + 1] if '--' + n in ARGS else d
OUT = opt('out', 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art/hands')
def P(n): return OUT + '/' + n

# =====================================================================================================================
#  1. АНАТОМІЯ. Розміри чоловічої кисті: довжина 193 мм, ширина по п'ястю 87 мм. Поза зв'язування — розслаблена, напівзігнута.
# =====================================================================================================================
class Digit:
    """Палець: плоска ламана з дугами на суглобах; поверхня задана перерізами вздовж s (s=0 — п'ястно-фаланговий суглоб)."""
    def __init__(s, name, O, B, L, flex, tip, st, back=0, n=2.35, R=12.5, cap=10.5):
        s.name, s.O, s.B, s.L, s.flex, s.tip, s.back, s.n, s.capL = name, np.array(O, float), np.array(B, float), L, [rad(a) for a in flex], tip, back, n, cap
        T = np.array(st, float); s.w, s.hd, s.hp = pchip(T[:, 0], T[:, 1]), pchip(T[:, 0], T[:, 2]), pchip(T[:, 0], T[:, 3])
        s.S = sum(L) + tip   # повна довжина до кінчика
        # ламана: зворотний хвіст (п'ясть), фаланги
        al = 0.0; pts = [np.array([-back, 0.0])]; J = [np.array([0.0, 0.0])]; dirs = [0.0]
        for i, l in enumerate(L): al -= s.flex[i]; dirs.append(al); J.append(J[-1] + l * np.array([math.cos(al), math.sin(al)]))
        s.J, s.dirs, s.seg = J, dirs, []; pos = pts[0]; sp = -back
        for i in range(len(L)):   # суглоб i стоїть у J[i], повертає з dirs[i] на dirs[i+1]
            th = s.flex[i]; t = R * math.tan(abs(th) / 2); a0 = dirs[i]; d = np.array([math.cos(a0), math.sin(a0)]); ps = J[i] - t * d; ln = float(np.dot(ps - pos, d)); s.seg.append(('L', pos, a0, sp, ln)); sp += ln
            sg = 1 if th >= 0 else -1
            if abs(th) > 1e-4: c = ps - sg * R * np.array([-math.sin(a0), math.cos(a0)]); s.seg.append(('A', c, R, a0, th, sp, 2 * t))
            sp += 2 * t; a1 = dirs[i + 1]; pos = J[i] + t * np.array([math.cos(a1), math.sin(a1)])
        a1 = dirs[-1]; d = np.array([math.cos(a1), math.sin(a1)]); s.seg.append(('L', pos, a1, sp, float(np.dot(J[-1] - pos, d)) + tip))
    def local(s, p):   # -> s (з виходом за кінці), x (уперек), n (до тилу)
        q = (p - s.O) @ s.B; x, a, b = q[:, 0], q[:, 1], q[:, 2]; best = np.full(len(p), 1e18); S = np.zeros(len(p)); N = np.zeros(len(p)); last = len(s.seg) - 1
        for i, g in enumerate(s.seg):
            if g[0] == 'L':
                _, p0, al, s0, ln = g; da, db = a - p0[0], b - p0[1]; t = da * math.cos(al) + db * math.sin(al); n = -da * math.sin(al) + db * math.cos(al); c = np.clip(t, 0, ln); ov = t - c; d2 = n * n + ov * ov
                ss = s0 + (t if False else c); ss = np.where((i == last) & (ov > 0), s0 + t, ss); ss = np.where((i == 0) & (ov < 0), s0 + t, ss); d2 = np.where(((i == last) & (ov > 0)) | ((i == 0) & (ov < 0)), n * n + ov * ov * .999, d2); nn = n
            else:
                _, c0, R, a0, th, s0, sl = g; va, vb = a - c0[0], b - c0[1]; sg = 1 if th >= 0 else -1; rr = np.hypot(va, vb); al = np.arctan2(-va * sg, vb * sg); ph = (a0 - al) * sg; ph = (ph + math.pi) % (2 * math.pi) - math.pi
                nn = sg * (rr - R); ss = s0 + np.clip(ph / abs(th), 0, 1) * sl; d2 = np.where((ph >= 0) & (ph <= abs(th)), nn * nn, 1e17)
            m = d2 < best; best = np.where(m, d2, best); S = np.where(m, ss, S); N = np.where(m, nn, N)
        return S, x, N
    def radius(s, S, cx, cn, grow=0):   # радіус перерізу в напрямку (cx,cn)
        w = s.w(S) + grow; h = np.where(cn > 0, s.hd(S), s.hp(S)) + grow; k = s.n; return (np.abs(cx / w) ** k + np.abs(cn / h) ** k + 1e-12) ** (-1 / k)
    def sdf(s, p, grow=0):
        S, x, n = s.local(p); ro = np.sqrt(x * x + n * n) + 1e-9; r = s.radius(S, x / ro, n / ro, grow); sc = s.S + grow - s.capL
        u = np.maximum(0, (S - sc) / s.capL); ub = np.maximum(0, (-s.back + 8 - S) / 8) if s.back else 0; k = 2.25
        f = ((ro / r) ** k + u ** k + ub ** k) ** (1 / k) - 1; return f * np.minimum(r, np.where(u > .3, s.capL, 99))
    def point(s, S, phi, R=None, grow=0):   # точка поверхні: phi 0 — +X бік, 90 — тил
        S = np.asarray(S, float); phi = np.asarray(phi, float); c, sn = np.cos(phi), np.sin(phi); r = s.radius(S, c, sn, grow) if R is None else R; o, t, nr = s.axis(S); return o + (c * r)[..., None] * s.B[:, 0] + (sn * r)[..., None] * nr
    def axis(s, S):   # центральна лінія: точка, дотична, тильна нормаль
        S = np.atleast_1d(np.asarray(S, float)); P2 = np.zeros(S.shape + (2,)); al = np.zeros(S.shape); last = len(s.seg) - 1
        for i, g in enumerate(s.seg):
            s0 = g[3] if g[0] == 'L' else g[5]; ln = g[4] if g[0] == 'L' else g[6]; m = ((S >= s0) | (i == 0)) & ((S <= s0 + ln) | (i == last)) if i in (0, last) else (S >= s0) & (S <= s0 + ln)
            if i == 0: m = S <= s0 + ln
            if i == last: m = S >= s0
            if g[0] == 'L': P2[m] = g[1] + (S[m] - s0)[:, None] * np.array([math.cos(g[2]), math.sin(g[2])]); al[m] = g[2]
            else: sg = 1 if g[4] >= 0 else -1; a = g[3] - (S[m] - s0) / ln * g[4]; P2[m] = g[1] + sg * g[2] * np.stack([-np.sin(a), np.cos(a)], 1); al[m] = a
        Y, Z = s.B[:, 1], s.B[:, 2]; o = s.O + P2[..., :1] * Y + P2[..., 1:] * Z; t = np.cos(al)[..., None] * Y + np.sin(al)[..., None] * Z; n = -np.sin(al)[..., None] * Y + np.cos(al)[..., None] * Z; return o, t, n
    def joints(s):   # центри суглобів і рамки кісток (стовпці X,Y,Z) у системі кисті
        R = []; Y, Z = s.B[:, 1], s.B[:, 2]
        for i in range(len(s.L)): a = s.dirs[i + 1]; R.append((s.O + s.J[i][0] * Y + s.J[i][1] * Z, np.stack([s.B[:, 0], math.cos(a) * Y + math.sin(a) * Z, -math.sin(a) * Y + math.cos(a) * Z], 1)))
        return R, s.O + s.J[-1][0] * Y + s.J[-1][1] * Z

def yaw_roll(yaw, roll=0, pitch=0):   # yaw>0 — до великого пальця
    return rotv((0, 0, 1), rad(yaw)) @ rotv((1, 0, 0), rad(pitch)) @ rotv((0, 1, 0), rad(roll))

# перерізи: s, півширина, тил, долоня
def stations(L, k, tip, q=1.0):
    a, b, c = L; S1, S2, E = a, a + b, a + b + c
    return [(-14, 11.0 * k, 9.5 * k, 11.5 * k), (0, 10.9 * k, 9.6 * k, 11.6 * k), (a * .30, 10.4 * k, 9.3 * k, 11.3 * k), (a * .60, 9.75 * k, 9.0 * k, 10.7 * k), (S1 - 6, 9.9 * k, 9.2 * k, 9.7 * k), (S1, 10.25 * k, 9.45 * k, 9.2 * k), (S1 + 6, 9.75 * k, 8.8 * k, 9.4 * k),
            (S1 + b * .52, 9.1 * k, 8.2 * k, 9.6 * k), (S2 - 4.5, 9.05 * k, 7.9 * k, 8.6 * k), (S2, 9.2 * k, 7.8 * k, 8.2 * k), (S2 + 5, 8.9 * k, 7.35 * k, 8.6 * k), (S2 + c * .62, 8.7 * k, 6.9 * k, 8.9 * k), (E + tip - 6, 8.05 * k, 6.5 * k, 7.9 * k), (E + tip, 7.5 * k, 6.1 * k, 7.2 * k)]

LI, LM, LR, LL = (41.5, 24.5, 17.5), (46.0, 28.5, 18.5), (43.0, 27.0, 18.5), (34.0, 20.0, 17.0)
FINGERS = [
    Digit('index',  (-24.5, 93, 1.0), yaw_roll(6.0, -4), LI, (22, 30, 15), 4.8, stations(LI, 1.00, 4.8), back=16),
    Digit('middle', (-1.5, 97, 3.0),  yaw_roll(2.0, -1), LM, (25, 33, 17), 5.0, stations(LM, 1.03, 5.0), back=16),
    Digit('ring',   (19.5, 90.5, .5), yaw_roll(-6.5, 3),  LR, (29, 35, 18), 4.8, stations(LR, .975, 4.8), back=16),
    Digit('little', (37.0, 80, -6.0), yaw_roll(-15.5, 7), LL, (31, 34, 18), 4.4, stations(LL, .865, 4.4), back=14)]
# великий палець: напрямок п'ясткової кістки та «ніготь» задають площину згину
TC = A(-23, 24, -9); TD = unit(A(-.62, .68, -.40)); TB = frame(TD, A(-.70, -.10, .72)); LT = (34.0, 24.5)
TH = Digit('thumb', TC + 47 * TD, TB, LT, (14, 18), 5.5,
           [(-47, 13.0, 11.5, 13.0), (-34, 13.5, 11.5, 16.0), (-18, 13.0, 11.2, 15.5), (-6, 12.4, 11.0, 13.2), (0, 12.3, 11.2, 12.4), (8, 11.6, 10.4, 12.0), (18, 10.9, 9.6, 11.4), (28, 11.4, 9.7, 10.4), (34, 11.9, 9.8, 10.1), (40, 11.6, 9.0, 10.6), (49, 11.4, 8.0, 11.0), (57, 10.8, 7.6, 10.3), (64, 10.2, 7.2, 9.6)], back=47, n=2.3, R=14, cap=11)
DIGITS = FINGERS + [TH]

# долоня: контур згори + дві поверхні висот (тил і долоня) за рядами y
OUTL = [(-31, -70), (-30.5, -30), (-30.5, -8), (-32, 12), (-33.5, 32), (-34.5, 52), (-36.5, 72), (-37.5, 90), (-34, 104), (-22, 112.5), (-8, 116), (8, 114.5), (24, 107.5), (36, 98), (45.5, 88), (48.3, 74), (47, 58), (44, 40), (39, 22), (33.5, 4), (31.5, -8), (31.5, -30), (32.5, -70)]
ZT = [(-70, [(-34, 13), (-15, 20), (0, 21.5), (15, 20), (34, 13)]), (-25, [(-34, 11), (-15, 17.5), (0, 19), (15, 18), (34, 11)]), (0, [(-34, 10), (-15, 16), (0, 17.5), (15, 16.5), (34, 9)]), (20, [(-36, 8), (-18, 12.8), (0, 14.6), (18, 13), (40, 5)]),
      (50, [(-38, 7), (-20, 11.8), (0, 13.6), (20, 11.8), (45, 2)]), (80, [(-38, 8), (-24, 12.6), (-1, 15.0), (19, 12.8), (37, 5.8), (50, -1)]), (92, [(-38, 7.5), (-24, 12.4), (-1, 14.6), (19, 11.6), (37, 3.8), (50, -4)]), (106, [(-38, 3), (-24, 7.5), (-1, 11.0), (19, 6.8), (37, -1), (50, -7)]), (120, [(-38, -2), (-24, 2), (-1, 5), (19, 1), (37, -6), (50, -10)])]
ZB = [(-70, [(-34, -15), (0, -23), (34, -15)]), (-25, [(-34, -14), (0, -20.5), (34, -15)]), (0, [(-34, -15), (0, -22), (34, -17)]), (22, [(-36, -18), (-10, -19.5), (12, -21.5), (28, -25), (42, -21)]), (48, [(-38, -15), (-15, -14.8), (5, -14.0), (22, -17.5), (36, -23), (47, -20)]),
      (70, [(-38, -13.5), (-20, -14.2), (0, -13.0), (19, -14.2), (37, -19), (50, -18)]), (90, [(-38, -14), (-24, -15.6), (-1, -15.0), (19, -16.2), (37, -19), (50, -18)]), (106, [(-38, -14), (-24, -15.5), (-1, -14.6), (19, -17), (37, -19.5), (50, -19)]), (120, [(-38, -14), (-24, -15), (-1, -13.5), (19, -17), (37, -20), (50, -20)])]
def surf2(T):
    ys = np.array([r[0] for r in T], float); fs = [pchip(*zip(*r[1])) for r in T]
    def f(x, y):
        V = np.stack([g(x) for g in fs]); yy = np.clip(y, ys[0], ys[-1]); i = np.clip(np.searchsorted(ys, yy, side='right') - 1, 0, len(ys) - 2); h = np.diff(ys); t = (yy - ys[i]) / h[i]; n = np.arange(len(x)); d = np.diff(V, axis=0) / h[:, None]
        M = np.zeros_like(V); M[1:-1] = (d[:-1] * h[1:, None] + d[1:] * h[:-1, None]) / (h[1:] + h[:-1])[:, None]; M[0], M[-1] = d[0], d[-1]
        return (1 + 2 * t) * (1 - t) ** 2 * V[i, n] + t * (1 - t) ** 2 * h[i] * M[i, n] + t * t * (3 - 2 * t) * V[i + 1, n] + t * t * (t - 1) * h[i] * M[i + 1, n]
    return f
def spline_closed(pts, n=14):
    p = np.array(pts, float); o = []
    for i in range(len(p)):
        a, b, c, d = p[i - 1], p[i], p[(i + 1) % len(p)], p[(i + 2) % len(p)]; t = np.linspace(0, 1, n, endpoint=False)[:, None]
        o.append(.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (-a + 3 * b - 3 * c + d) * t ** 3))
    return np.concatenate(o)
def poly_sdf(poly, x, y):   # знакова відстань до замкненого контуру
    d = np.full(len(x), 1e18); ins = np.zeros(len(x), bool); q = np.roll(poly, -1, 0)
    for (ax, ay), (bx, by) in zip(poly, q):
        ex, ey = bx - ax, by - ay; wx, wy = x - ax, y - ay; t = np.clip((wx * ex + wy * ey) / max(ex * ex + ey * ey, 1e-12), 0, 1); d = np.minimum(d, (wx - t * ex) ** 2 + (wy - t * ey) ** 2)
        c = (ay > y) != (by > y); ins ^= c & (x < (bx - ax) * (y - ay) / (by - ay + 1e-30) + ax)
    return np.where(ins, -1, 1) * np.sqrt(d)
def ell(p, c, r, B=None):   # еліпсоїд (наближена відстань)
    q = p - np.asarray(c, float); q = q if B is None else q @ B; r = np.asarray(r, float); k0 = np.linalg.norm(q / r, axis=1); k1 = np.linalg.norm(q / (r * r), axis=1) + 1e-9; return k0 * (k0 - 1) / k1
def rcone(p, a, b, ra, rb, zk=1.0):
    a, b = np.asarray(a, float), np.asarray(b, float); s = np.array([1, 1, 1 / zk]); P_, a, b = p * s, a * s, b * s; e = b - a; t = np.clip((P_ - a) @ e / (e @ e), 0, 1); return np.linalg.norm(P_ - a - t[:, None] * e, axis=1) - mix(ra, rb, t)

_zt, _zb, _ol = surf2(ZT), surf2(ZB), spline_closed(OUTL)
_G0, _GH = A(-110, -80), .5; _gx, _gy = np.meshgrid(_G0[0] + np.arange(361) * _GH, _G0[1] + np.arange(601) * _GH, indexing='ij')
_TAB = np.stack([f(_gx.ravel(), _gy.ravel()).reshape(_gx.shape) for f in (_zt, _zb, lambda x, y: poly_sdf(_ol, x, y))], -1)
def tab2(x, y):   # білінійна вибірка таблиць висот і контуру
    u = np.clip((x - _G0[0]) / _GH, 0, 359.99); v = np.clip((y - _G0[1]) / _GH, 0, 599.99); i, j = u.astype(int), v.astype(int); a, b = (u - i)[:, None], (v - j)[:, None]
    return ((_TAB[i, j] * (1 - a) + _TAB[i + 1, j] * a) * (1 - b) + (_TAB[i, j + 1] * (1 - a) + _TAB[i + 1, j + 1] * a) * b).T
def palm_sdf(p):
    x, y, z = p.T; zt, zb, d2 = tab2(x, y); ht = (zt - zb) / 2; zm = (zt + zb) / 2; R = np.minimum(ht * .97, 15.0); qx, qy = d2 + R, np.abs(z - zm) - ht + R
    d = np.minimum(np.maximum(qx, qy), 0) + np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) - R
    d = smin(d, ell(p, TC + 25 * TD + A(7, 0, -4), (16, 31, 14.5), frame(TD, A(-.4, 0, .9))), 15)      # тенар
    d = smin(d, ell(p, (29, 34, -14.5), (13, 29, 11.5)), 13)                                              # гіпотенар
    for i, (a, b) in enumerate(((0, 1), (1, 2), (2, 3))): F, G = FINGERS[a], FINGERS[b]; d = smin(d, ell(p, (F.O + G.O) / 2 + A(0, (13.5, 13.0, 9.0)[i], (-5.0, -5.0, -6.0)[i]), (8.5, 7.0, 7.2)), 6)   # перетинки
    return d
def hand_sdf(p, glove=0.0):
    d = smin(palm_sdf(p), TH.sdf(p), 13); f = np.full(len(p), 1e9)
    for F in FINGERS: f = np.minimum(f, F.sdf(p))
    return smin(d, f, 5.0) - glove

RG = rotv((0, 0, 1), rad(33)) @ rotv((1, .3, 0), rad(24))   # поворот сітки вибірки: щоб складки не липли до осей кисті
def grid_eval(fn0, lo, hi, h, chunk=1500000, band=3.2):   # спершу груба сітка, далі рахуємо лише біля поверхні
    c = np.array([[(lo, hi)[k >> a & 1][a] for a in range(3)] for k in range(8)], float) @ RG; lo, hi = c.min(0), c.max(0); box = lambda q: np.max(np.maximum(np.array(LO) - q, q - np.array(HI)), 1); fn = lambda p: (lambda q: np.maximum(fn0(q), box(q)))(p @ RG.T); n = np.ceil((hi - lo) / h).astype(int) + 1; H = 4; nc = (n + H - 1) // H + 1
    C = np.stack(np.meshgrid(*[lo[i] + np.arange(nc[i]) * h * H for i in range(3)], indexing='ij'), -1).reshape(-1, 3); fc = np.concatenate([fn(C[i:i + chunk]) for i in range(0, len(C), chunk)]).reshape(nc)
    X = [np.clip(np.arange(n[i]) / H, 0, nc[i] - 1.001) for i in range(3)]; I = [x.astype(int) for x in X]; W = [(x - i).astype(F32) for x, i in zip(X, I)]; f = fc.astype(F32)
    f = f[I[0]] * (1 - W[0])[:, None, None] + f[I[0] + 1] * W[0][:, None, None]; f = f[:, I[1]] * (1 - W[1])[None, :, None] + f[:, I[1] + 1] * W[1][None, :, None]; f = f[:, :, I[2]] * (1 - W[2])[None, None] + f[:, :, I[2] + 1] * W[2][None, None]
    m = np.argwhere(np.abs(f) < band * h * H); log('сітка', tuple(n), 'біля поверхні', len(m))
    for i in range(0, len(m), chunk): q = m[i:i + chunk]; f[q[:, 0], q[:, 1], q[:, 2]] = fn(lo + q * h)
    return f, lo

LO, HI = (-92, -62, -78), (60, 206, 32)
def st_base():
    h = float(opt('h', 1.7)); f, org = grid_eval(lambda p: hand_sdf(p, 1.3), LO, HI, h); V, Q = nets(f, org, h); V = V @ RG.T; log('вершин', len(V)); np.savez(P('base.npz'), V=V, Q=Q)
    # міри для звірки з довідником
    for F in DIGITS: J, T = F.joints(); log(F.name, 'суглоби', [tuple(np.round(j[0], 1)) for j in J], 'кінчик', np.round(F.axis([F.S])[0][0], 1))

# =====================================================================================================================
#  2. РУКАВИЧКА. Параметри на поверхні: s, phi кожного пальця, межа «шкіра/тканина» F (мм, >0 — шкіра долоні), зони складок, накладки.
# =====================================================================================================================
SEAM = rad(76)   # бічний шов: кут від тильної лінії
def rbox(x, y, hx, hy, r): qx, qy = np.abs(x) - hx + r, np.abs(y) - hy + r; return np.minimum(np.maximum(qx, qy), 0) + np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) - r
def seg_dist(p, C):   # відстань до ламаної та довжина вздовж неї
    d = np.full(len(p), 1e18); L = np.zeros(len(p)); l0 = 0
    for a, b in zip(C[:-1], C[1:]):
        e = b - a; ln = np.linalg.norm(e); t = np.clip((p - a) @ e / max(ln * ln, 1e-12), 0, 1); q = ((p - a - t[:, None] * e) ** 2).sum(1); m = q < d; d = np.where(m, q, d); L = np.where(m, l0 + t * ln, L); l0 += ln
    return np.sqrt(d), L
def fields(V, N):
    """Усі параметри поверхні для вершин V (мм, права кисть)."""
    n = len(V); x, y, z = V.T; zt, zb, d2 = tab2(x, y); R = {}; W = np.zeros((n, 5)); S = np.zeros((n, 5)); PH = np.zeros((n, 5)); FF = np.zeros((n, 5)); TX = np.zeros((n, 5, 3))
    for i, D in enumerate(DIGITS):
        s, a, b = D.local(V); sd = D.sdf(V, 1.3); S[:, i] = s; PH[:, i] = np.arctan2(a, b)   # 0 — тил, +90 — бік +X, 180 — долоня
        th = i == 4; W[:, i] = sstep(7, .6, sd) * (sstep(-44, -14, s) if th else sstep(-8, 15, s)); r = D.radius(np.maximum(s, 0), a / (np.hypot(a, b) + 1e-6), b / (np.hypot(a, b) + 1e-6), 1.3)
        F = (np.abs(PH[:, i]) - (rad(80) if th else SEAM)) * r; FF[:, i] = smax(F, s - (D.S - (12.5 if th else 10.5)), 6); o, t, nn = D.axis(np.clip(s, -D.back, D.S)); TX[:, i] = t
    wm = W.max(1); wp = np.clip(1 - wm, 0, 1); Fp = (zt + zb) / 2 + 3.0 - z; Fp = Fp + 7 * sstep(-12, -40, y) * 0; ws = W.sum(1) + wp; F = ((W * FF).sum(1) + wp * Fp) / ws
    R.update(W=W, S=S, PH=PH, F=F, wp=wp, dig=np.where(wm > .5, W.argmax(1), -1), TX=TX, zt=zt, zb=zb)
    ax = (W[:, :, None] * TX).sum(1) + wp[:, None] * np.array([0, 1., 0]); ax -= N * (ax * N).sum(1)[:, None]; ax = unit(ax); q = (.55 * noise(V, .05, 71) + .25 * noise(V, .12, 72))[:, None]; R['ax'] = unit(ax * np.cos(q) + np.cross(N, ax) * np.sin(q)); return R

def growth(V, N, R, seed, k=1.0):   # де й у якому напрямку зайва тканина: (уздовж пальця, упоперек)
    W, S, PH = R['W'], R['S'], R['PH']; n = len(V); ga = np.full(n, .01); gb = np.full(n, .008); x, y, z = V.T; g3 = noise(V, .06, seed); g4 = noise(V, .035, seed + 5)
    for i, D in enumerate(DIGITS):
        js = np.concatenate([[0], np.cumsum(D.L)[:-1]]); w = W[:, i]; pal = sstep(rad(62), rad(120), np.abs(PH[:, i])); lat = sstep(rad(35), rad(75), np.abs(PH[:, i])) * (1 - pal)
        for j, (s0, a) in enumerate(zip(js, D.flex)):
            if i == 4: g, sg = (.24, 11) if j == 0 else (.28, 10)
            else: g, sg = ((.20, 10), (.34, 9.5), (.28, 8))[j]
            z_ = np.exp(-((S[:, i] - s0 - (6 if j == 0 and i < 4 else 0)) / sg) ** 2) * w; ga += g * z_ * (pal + .5 * lat) * (1 + .6 * g3)
        ga += w * pal * .05 * (1 + g4); gb += w * .02
    wp = R['wp']; pl = sstep(.15, -.35, N[:, 2]); dz = 1 - pl
    ga += wp * pl * (.20 * np.exp(-((y - 80 + .18 * x) / 10) ** 2) + .10 * np.exp(-((y - 56 - .15 * x) / 12) ** 2)); gb += wp * pl * .15 * np.exp(-((x - 2) / 20) ** 2) * sstep(12, 30, y) * sstep(74, 56, y)       # лінії згину долоні
    web = np.exp(-(np.linalg.norm(V - A(-44, 72, -13), axis=1) / 18) ** 2); ga += web * .17; gb += web * .05                                             # перетинка великого пальця
    wr = np.exp(-((y - 0) / 9) ** 2); gb += wr * .24; ga += .07 * np.exp(-((y - 16) / 10) ** 2); ga += wp * dz * .04 * np.exp(-((y - 72 + .16 * np.abs(x)) / 7) ** 2); return np.maximum(ga * k, 0), np.maximum(gb * k, 0)

def wrinkle(V, Q, N, ax, ga, gb, stiff, seed, it=700, kb=.10, kf=.010, lo=-.7, hi=4.0, amp=.12, w=1.25, u0=None, nf=.16, kt=.003, grav=None, force=None):
    """Тонка оболонка на м'якій основі: ребра довші, ніж вміщує поверхня -> вона сама збирається у складки."""
    n = len(V); E = uedges(Q, True); a, b = E.T; bx = np.cross(N, ax); e = V[b] - V[a]; mA = unit(ax[a] + ax[b]); mB = unit(bx[a] + bx[b]); mn = unit(N[a] + N[b]); da, db, dn = (e * mA).sum(1), (e * mB).sum(1), (e * mn).sum(1)
    L = np.sqrt((da * (1 + (ga[a] + ga[b]) / 2)) ** 2 + (db * (1 + (gb[a] + gb[b]) / 2)) ** 2 + dn ** 2); deg = np.bincount(a, minlength=n) + np.bincount(b, minlength=n); La = Lap(uedges(Q), n)
    u = N * (fbm(V, nf, 3, seed) * amp * 2 + noise(V, nf * 3, seed + 3) * amp)[:, None] * (1 - stiff)[:, None]; u = u if u0 is None else u + u0; k1 = (kf + stiff * .5)[:, None]; kt = (kt + stiff * .4)[:, None]
    for i in range(it):
        X = V + u; d = X[b] - X[a]; l = np.sqrt((d * d).sum(1)); c = ((l - L) / l * .5 * w)[:, None] * d
        for k in range(3): u[:, k] += (np.bincount(a, c[:, k], n) - np.bincount(b, c[:, k], n)) / deg * 2
        u += kb * (La(u) - u)
        if grav is not None: u += grav * (1 - i / it)
        if force is not None: u = force(u, i / it)
        un = (u * N).sum(1)[:, None]; ut = u - un * N; un = np.clip(un * (1 - k1), lo, hi); u = un * N + ut * (1 - kt)
    return u

def newton(V, n=3):   # посадити вершини точно на поверхню SDF рукавички
    for _ in range(n):
        e = .15; f = hand_sdf(V, 1.3); g = np.stack([hand_sdf(V + A(*(e if k == j else 0 for k in range(3))), 1.3) - hand_sdf(V - A(*(e if k == j else 0 for k in range(3))), 1.3) for j in range(3)], 1) / (2 * e); V = V - np.clip(f, -1, 1)[:, None] * g / np.maximum((g * g).sum(1), .2)[:, None]
    return V

# --- накладки: знакові відстані (мм, <0 — усередині), висоти, матеріали ---
def rot2(x, y, a): c, s = math.cos(rad(a)), math.sin(rad(a)); return c * x + s * y, -s * x + c * y
def panels(V, N, R):
    x, y, z = V.T; W, S, PH = R['W'], R['S'], R['PH']; n = len(V); far = np.full(n, 40.0); o = {}
    # захист кісточок: чотири «пелюстки» й спільна смуга, вид зверху
    d = far.copy(); up = sstep(-.15, .15, N[:, 2])
    HW, HH = (10.6, 10.6, 9.9, 9.4), (12.5, 13, 12.5, 11.5)
    C = [];
    for i, F in enumerate(FINGERS): u, v = rot2(x - F.O[0], y - F.O[1] - 1.5, (4, 1.5, -4, -10)[i]); d = smin(d, rbox(u, v, HW[i], HH[i], 6.5), 4.5); C.append(F.O[:2] + A(0, -5))
    C = np.array([[C[0][0] - 2.5, C[0][1]], *[c for c in C[1:3]], [C[3][0] + .5, C[3][1]]]); q, _ = seg_dist(np.stack([x, y], 1), C); d = smin(d, q - 8.5, 4); o['kn'] = np.where(N[:, 2] > -.1, d, far)
    g = far.copy()
    for i in range(3): F, G = FINGERS[i], FINGERS[i + 1]; m = (F.O + G.O) / 2; t = unit(F.B[:2, 1] + G.B[:2, 1]); g = np.minimum(g, np.abs((x - m[0]) * t[1] - (y - m[1]) * t[0]))
    o['kg'] = g; kv = far.copy()
    for i, F in enumerate(FINGERS): u, v = rot2(x - F.O[0], y - F.O[1] - 1.5, (4, 1.5, -4, -10)[i]); kv = np.where(np.abs(u) < 11, v, kv)
    o['kv'] = kv
    # накладки на пальцях, ребра згину над середнім суглобом
    fp = far.copy(); fv = np.zeros(n); rib = np.zeros(n)
    for i, D in enumerate(DIGITS):
        w = W[:, i] > .55; k = (1, 1.02, .97, .86, 1.12)[i]; u = PH[:, i] * D.radius(np.maximum(S[:, i], 0), np.sin(PH[:, i]), np.cos(PH[:, i]), 1.3); s = S[:, i]
        if i < 4: L = [(D.L[0] * .52 + 2.5, 6.6 * k, 7.6 * k), (D.L[0] + D.L[1] * .56, 5.7 * k, 4.9 * k)]
        else: L = [(17.0, 7.2, 8.2)]
        for sc, hx, hy in L: dd = rbox(u, s - sc, hx, hy, 3.4); m = w & (dd < fp); fp = np.where(m, dd, fp); fv = np.where(m, (s - sc) / hy, fv)
        j = D.L[0] if i < 4 else D.L[0]; v = s - j; e = sstep(8.2, 5.5, np.abs(v)) * sstep(rad(80), rad(45), np.abs(PH[:, i])) * w; rib = np.maximum(rib, e * (.5 + .5 * np.cos(v / 2.9 * 2 * math.pi)))
    o['fp'], o['fv'], o['rib'] = fp, fv, rib
    # друга шкіра на перетинці великого пальця, подушка п'яти долоні
    CW = np.array([[-36.5, 97, -4], [-39.5, 83, -6], [-43, 72, -13], [-47, 65, -21], [-54, 62.5, -30]]); q, _ = seg_dist(V, CW); o['web'] = q - 12.5 + 1.2 * noise(V, .05, 5)
    u, v = rot2(x - 24, y - 31, 12); o['heel'] = np.where(N[:, 2] < .1, rbox(u, v, 14, 21, 9), far); o['hv'] = v
    # манжета: ремінець, вільний кінець, підгин
    R0 = np.hypot(x, z * 1.35); th = np.arctan2(x, z)   # 0 — тил, + ліктьовий бік
    o['th'] = th; o['strap'] = np.abs(y + 25) - 12.0; ta = th * 33; o['tab'] = np.where(N[:, 2] > -.6, rbox(ta - 8, y + 25, 27, 11.2, 5), far); o['tabx'] = ta - 8; o['hem'] = y + 44
    return o

def heights(V, N, R, o, seed):   # висота накладок і швів (мм) та маски матеріалів
    F = R['F']; h = np.zeros(len(V)); y = V[:, 1]; cuff = sstep(-8, -12, y); g = lambda d, w: np.exp(-(d / w) ** 2); lump = noise(V, .10, seed) * .28 + noise(V, .23, seed + 1) * .10; m = {}
    F = F + .5 * noise(V, .12, seed + 2); leather = sstep(-.25, .45, F) * (1 - cuff); h += .55 * leather - .95 * g(F + .1, .75) * (1 - cuff); m['leather'] = leather
    w = o['web']; mw = sstep(.35, -.35, w); h += .75 * mw - .55 * g(w - .5, .6); m['web'] = mw
    q = o['heel']; mh = sstep(.4, -.4, q); h += mh * (.6 + 1.3 * sstep(-1.5, -7, q)) - .5 * g(q - .5, .6) - mh * 1.1 * (g(o['hv'] - 7, 1.1) + g(o['hv'] + 7, 1.1)); m['heel'] = mh
    k = o['kn']; mk = sstep(.25, -1.6, k); fl = sstep(3.9, 3.3, k); h = h * (1 - .8 * mk) + .6 * fl + mk * (2.5 + 1.5 * (1 - np.exp(-(np.minimum(k + 1.6, 0) / 5.5) ** 2))) - .7 * g(k - .45, .55) * (k > -.5) - .5 * g(k - 4.1, .5)
    h -= mk * (2.5 * g(o['kg'], 1.15) + .8 * (g(o['kv'] - 3.2, .8) + g(o['kv'] + 3.2, .8)) * sstep(1.6, 3.4, o['kg']) * sstep(-2.5, -5, k)); m['kn'], m['flange'] = mk, fl * (1 - mk)
    f = o['fp']; mf = sstep(.25, -1.3, f); h += mf * (1.55 + .55 * (1 - np.exp(-(np.minimum(f + 1.3, 0) / 3) ** 2))) - .55 * g(f - .4, .5) * (f > -.4) - mf * .75 * g((np.abs(o['fv']) - .36) * 7, .75); m['fp'] = mf
    h += .75 * o['rib'] * (1 - mf) * (1 - mk) * (1 - leather)
    s = o['strap']; ms = sstep(.5, -.9, s); t = o['tab']; mt = sstep(.4, -.9, t); h += 1.5 * ms + mt * 1.7 - .5 * g(s - .6, .6) - .4 * g(t - .5, .5) * ms; rb = sstep(-9, -11.5, o['tabx']) * sstep(-25.5, -24.3, o['tabx']) * sstep(-1.8, -2.8, t); h += rb * .65 * (.5 + .5 * np.cos(o['tabx'] / 2.8 * 2 * math.pi)); m['strap'], m['tab'], m['tpr'] = ms, mt, rb
    e = o['hem']; h += .9 * g(e - 2.4, 1.7) * (e > -.6); sk = sstep(.1, -.5, e); m['skin'] = sk; m['hem'] = sstep(-.2, .3, e) * sstep(5.2, 4.4, e)
    soft = noise(V * A(.085, .030, .085), 1, seed + 9) * .75 + noise(V * A(.17, .07, .17), 1, seed + 10) * .3   # м'які довгі складки тилу
    h = h + lump * (1 - .6 * ms) + soft * (1 - leather) * (1 - mk) * (1 - ms) * sstep(.1, .6, N[:, 2]) * R['wp']; return h * (1 - sk) - 3.1 * sk, m

def st_glove():
    d = np.load(P('base.npz')); V, Q = d['V'], d['Q']; La = Lap(uedges(Q), len(V))
    for _ in range(6): V = newton(smooth(V, La, 3, .5), 1)
    V = newton(V, 2); N = vnormals(V, Q); R = fields(V, N); o = panels(V, N, R); log('поля', len(V))
    V1, Q1, _ = subdivide(V, Q); L1 = Lap(uedges(Q1), len(V1)); V1 = newton(smooth(V1, L1, 1, .5), 2); N1 = vnormals(V1, Q1); R1 = fields(V1, N1); o1 = panels(V1, N1, R1); log('поля 2', len(V1))
    V2, Q2, _ = subdivide(V1, Q1); L2 = Lap(uedges(Q2), len(V2)); V2 = newton(smooth(V2, L2, 1, .5), 1); N2 = vnormals(V2, Q2); R2 = fields(V2, N2); o2 = panels(V2, N2, R2); log('поля 3', len(V2))
    def stiffness(V, o): return np.clip(sstep(2.5, -.5, o['kn']) * .9 + sstep(1.5, -.5, o['fp']) * .7 + sstep(1, -1, o['strap']) * .8 + sstep(-38, -42, V[:, 1]) + sstep(1, -3, o['heel']) * .25, 0, 1)
    for side, seed in (('R', 11), ('L', 47)):
        if opt('side', side) != side: continue
        ga, gb = growth(V, N, R, seed); u = wrinkle(V, Q, N, R['ax'], ga, gb, stiffness(V, o), seed, it=int(opt('it', 900)), kb=float(opt('kb', .10)), kf=float(opt('kf', .003)), amp=.3, nf=.09); log('складки', side, 'висота', np.percentile((u * N).sum(1), [1, 10, 50, 90, 99]).round(2))
        u1 = smooth(subdivide(u, Q)[0], L1, 1, .5); ga, gb = growth(V1, N1, R1, seed); u1 = wrinkle(V1, Q1, N1, R1['ax'], ga, gb, stiffness(V1, o1), seed + 1, it=int(opt('it2', 60)), kb=.08, kf=.003, amp=.05, u0=u1); log('складки 2')
        u2 = smooth(subdivide(u1, Q1)[0], L2, 2, .5); B = V2 + u2; NB = unit(smooth(vnormals(B, Q2), L2, 6, .6)); h, m = heights(V2, N2, R2, o2, seed); X = B + NB * h[:, None]; log('деталі', side)
        np.savez(P('glove_%s.npz' % side), V=X, Q=Q2, V0=V2, F=R2['F'], W=R2['W'].astype(F32), S=R2['S'].astype(F32), PH=R2['PH'].astype(F32), **{'o_' + k: v.astype(F32) for k, v in o2.items()}, **{'m_' + k: v.astype(F32) for k, v in m.items()})

# =====================================================================================================================
#  3. РУКАВ (товста польова тканина) і ГОДИННИК. Та сама фізика: трубка з рівносторонніх трикутників, довша за руку -> складки.
# =====================================================================================================================
ARM = [(20, 33, 20, 0, -2), (-20, 32.5, 21.5, 0, -1), (-50, 32.5, 23, 0, -1), (-90, 36, 28.5, 0, -1), (-140, 42, 36, 0, -1), (-200, 47.5, 43, 0, -1), (-260, 49, 46, 0, -1), (-310, 48, 47, 0, -1)]   # y, півширина, піввисота, центр — рука під рукавом
ELB = -272.0   # ліктьовий суглоб
SLV = {'R': dict(y0=-51, y1=-312, off=(3.5, -1.5), tw=.5, cuff=46, st=[(0, 37.5, 28.5), (22, 37.5, 29), (44, 38.5, 30.5), (60, 41.5, 34), (90, 46.5, 40.5), (140, 51.5, 47), (190, 55, 52), (225, 56.5, 54), (262, 56, 54)]),
       'L': dict(y0=-19, y1=-312, off=(1.5, 3.0), tw=-.45, cuff=62, st=[(0, 39.0, 30.0), (12, 37.8, 28.6), (24, 34.9, 26.4), (32, 34.4, 25.9), (41, 35.0, 26.6), (54, 38.8, 30.8), (68, 41.8, 34), (100, 46.5, 40.5), (150, 51.5, 47), (200, 55, 52), (240, 56.5, 54), (293, 56, 54)])}
WY = -51.0     # середина ремінця годинника (ліва рука)
def tube(Lx, y0, y1, d0):   # решітка рівносторонніх трикутників на трубці: th, t(відстань від краю манжети), трикутники
    M = int(round(330 / d0)); dy = d0 * math.sqrt(3) / 2; J = int(round((y0 - y1) / dy)) + 1; j, i = np.meshgrid(np.arange(J), np.arange(M), indexing='ij'); th = (i + .5 * (j % 2)) / M * 2 * math.pi; t = j * (y0 - y1) / (J - 1); id_ = lambda a, b: a * M + b % M; T = []
    a, b = j[:-1].ravel(), i[:-1].ravel(); od = a % 2 == 1; e = ~od
    T.append(np.stack([id_(a, b), id_(a, b + 1), id_(a + 1, b + od)], 1)); T.append(np.stack([id_(a, b + e), id_(a + 1, b + 1), id_(a + 1, b)], 1)); T = np.concatenate(T); return th.ravel(), t.ravel(), T, M, J
def subtri(V, T, attrs=()):   # трикутник -> 4
    E = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); U, inv = np.unique(E, axis=0, return_inverse=True); inv = inv.reshape(3, -1).T + len(V); a, b, c = T.T; ab, bc, ca = inv.T
    return np.concatenate([V, (V[U[:, 0]] + V[U[:, 1]]) / 2]), np.concatenate([np.stack(x, 1) for x in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))]), [np.concatenate([x, (x[U[:, 0]] + x[U[:, 1]]) / 2]) for x in attrs]
def sbase(c, th, t):   # середня поверхня рукава; th=0 — тил (+Z), pi/2 — ліктьовий бік (+X)
    S = np.array(c['st'], float); rx, rz = pchip(S[:, 0], S[:, 1])(t), pchip(S[:, 0], S[:, 2])(t); w = sstep(35, 130, t); n = 2.15; r = (np.abs(np.sin(th) / rx) ** n + np.abs(np.cos(th) / rz) ** n) ** (-1 / n)
    return np.stack([r * np.sin(th) + c['off'][0] * w, c['y0'] - t, r * np.cos(th) - 1 + c['off'][1] * w], 1)
def arm_r(y, th):   # радіус руки під рукавом
    B = np.array(ARM, float)[::-1]; rx, rz = pchip(B[:, 0], B[:, 1])(y), pchip(B[:, 0], B[:, 2])(y); return (np.abs(np.sin(th) / rx) ** 2.1 + np.abs(np.cos(th) / rz) ** 2.1) ** (-1 / 2.1)

def drape(c, th, t, side):   # розкладені рукою заломи: гребінь із крутим і пологим боком, живе лише на частині обхвату; сусідні дивляться в різні боки обхвату, тож рядів «зебри» немає
    rs = np.random.RandomState(41 if side == 'R' else 58); LN = c['y0'] - c['y1']; t0, t1 = c['cuff'] + 13, LN - 34; n = 13 if side == 'R' else 16; h = np.zeros(len(t)); sg = np.sign(c['tw'])
    for i in range(n):
        f = (i + .5) / n; tc = t0 + (t1 - t0) * f ** .92 + rs.uniform(-5, 5); a0 = i * 2.399 + (0.4 if side == 'R' else -.5) + rs.uniform(-.35, .35); half = rs.uniform(.75, 1.6); k = sg * rs.uniform(10, 26) * (1 if rs.rand() < .72 else -.7); b = rs.uniform(-6, 6); A_ = rs.uniform(2.8, 5.0) * (.80 + .40 * f); w1, w2 = rs.uniform(3.6, 5.5), rs.uniform(9, 16)
        if rs.rand() < .5: w1, w2 = w2, w1
        x = (th - a0 + math.pi) % (2 * math.pi) - math.pi; d = t - (tc + k * x + b * x * x + 2.2 * np.sin(x * 3.1 + i)); w1_, w2_ = w1 * (1 + .25 * np.abs(x) / half), w2 * (1 + .5 * np.abs(x) / half); e = np.clip(1 - (np.abs(x) / half) ** 2, 0, 1) ** 1.2
        p = np.where(d < 0, 1 / (1 + (d / w1_) ** 2) ** 1.6, 1 / (1 + (d / w2_) ** 2) ** 1.6); g_ = np.exp(-((d + 1.9 * w1_) / (.9 * w1_)) ** 2) + np.exp(-((d - 1.9 * w2_) / (.9 * w2_)) ** 2); h += A_ * e * (p - .30 * g_)
    return h * sstep(c['cuff'] + 2, c['cuff'] + 12, t) * sstep(LN - 14, LN - 34, t)
def st_sleeve():
    for side, seed in (('R', 5), ('L', 8)):
        if opt('side', side) != side: continue
        c = SLV[side]; L = side == 'L'; LN = c['y0'] - c['y1']; th, t, T, M, J = tube(330, c['y0'], c['y1'], float(opt('d0', 11))); cs, sn = np.cos(th), np.sin(th); u = None; tw = c['tw']
        for lv, (it, k, kb) in enumerate(((1200, 1.0, .045), (400, 1.0, .07), (200, 1, .09), (60, 1, .10), (0, 0, 0))):
            if lv:
                V0, T, (cs, sn, t) = subtri(B, T, (cs, sn, t)); u, _, _ = subtri(u, T0, ()); th = np.arctan2(sn, cs)
            T0 = T; B = sbase(c, th, t); n = len(B); N = vnormals(B, T); N *= np.sign((N * (B - A(0, 1, 0) * B)).sum(1)).mean(); E = uedges(T); La = Lap(E, n); log('рукав', side, 'рівень', lv, n)
            if u is not None: u = smooth(u, La, 1, .5)
            if not it: continue
            cuff = sstep(c['cuff'] + 3, c['cuff'] - 3, t); g3, g4 = noise(B, .013, seed), noise(B, .022, seed + 1); y = B[:, 1]
            pt = sstep(-.30, .55, g3 + .45 * g4); und = sstep(.35, -.75, np.cos(th - (.7 if not L else -.7)))      # складки — острівцями, між ними гладке сукно: рівні ряди по всьому рукаву читаються як «зебра»
            ga = (1 - cuff) * (.05 + .20 * pt + .15 * und * np.exp(-((t - c['cuff'] - 15) / 13) ** 2) + .16 * np.exp(-((y - ELB - 14) / 34) ** 2) * sstep(.3, -.8, np.cos(th))) + .02 * cuff; gb = (1 - cuff) * (.045 + .09 * sstep(-.2, .6, noise(B, .017, seed + 9)) + .05 * np.exp(-((t - c['cuff'] - 8) / 14) ** 2)) + .012 * cuff
            lo = arm_r(y, th) + 1.8 - np.hypot(B[:, 0], B[:, 2]); lo = np.minimum(lo, 0) * .95; hi = np.full(n, 15.0) * (1 - cuff) + 1.6 * cuff; stf = .10 * cuff
            if L: q = np.exp(-((y - WY) / 15) ** 2); gb += .20 * q + .10 * np.exp(-((y - WY) / 26) ** 2); ga += .05 * q; st = sstep(12.5, 9.5, np.abs(y - WY)); hi = np.where(st > .5, .9, np.minimum(hi, 1.8 + np.maximum(np.abs(y - WY) - 10, 0) * .30)); stf = stf * (1 - q)
            q = (tw * .9 + 1.5 * noise(B, .010, seed + 3) + .8 * noise(B, .022, seed + 4))[:, None]; ax = np.tile(A(0, 1, 0), (n, 1)); ax -= N * (ax * N).sum(1)[:, None]; ax = unit(ax); ax = ax * np.cos(q) + np.cross(N, ax) * np.sin(q)
            top = sstep(14, 2, LN - t)[:, None]; tq = (tw * sstep(c['cuff'], LN, t))[:, None]; Bt = np.stack([B[:, 0] * np.cos(tq[:, 0]) - B[:, 2] * np.sin(tq[:, 0]), B[:, 1], B[:, 0] * np.sin(tq[:, 0]) + B[:, 2] * np.cos(tq[:, 0])], 1) - B
            force = (lambda u, f: u + top * .3 * (Bt * min(1, f * 2) - u)) if lv == 0 else (lambda u, f: u + top * .3 * (Bt - u)); gr = np.array([c['off'][0], 0, c['off'][1]], float); gr = gr / np.linalg.norm(gr) * (.012, .004, .002, 0)[lv] * (1 - cuff)[:, None]
            u = wrinkle(B, T, N, ax, np.maximum(ga, 0) * k, np.maximum(gb, 0) * k, np.clip(stf, 0, 1), seed + lv, it=it, kb=kb, kf=.0004, kt=.0016, lo=lo[:, None], hi=hi[:, None], amp=(2.2, .3, .08, .03)[lv], nf=(.014, .04, .1, .2)[lv], u0=u, grav=gr, force=force); log('   висота', np.percentile((u * N).sum(1), [1, 10, 50, 90, 99]).round(1))
        dr = drape(c, th, t, side); u = u + N * np.maximum(dr, arm_r(B[:, 1], th) + 1.2 - np.hypot(B[:, 0], B[:, 2]) - (u * N).sum(1))[:, None]; X = B + u; NX = unit(smooth(vnormals(X, T), La, 3, .6)); NX *= np.sign((NX * N).sum(1).mean()); h = np.zeros(n); g = lambda d, w: np.exp(-(d / w) ** 2); cu = c['cuff']; cuff = sstep(cu + .5, cu - .7, t)
        # манжета: підгин, дві строчки; поздовжній «брючний» шов знизу; хлястик
        h += 1.0 * cuff - .6 * g(t - cu - .6, .8) - .35 * g(t - 3.6, .9) - .30 * g(t - cu + 3.5, .9) - .30 * g(t - cu + 9, .9); ts = (2.3 if not L else 2.5); rr = np.maximum(np.hypot(X[:, 0], X[:, 2]), 20); a = ((th - ts + math.pi) % (2 * math.pi) - math.pi) * rr
        fs = (1 - cuff); h += fs * (.8 * sstep(4.6, 3.8, np.abs(a)) - .5 * g(np.abs(a) - 4.9, .6)); at = ((th - (1.15 if not L else -1.9) + math.pi) % (2 * math.pi) - math.pi) * rr; tab = rbox(at, t - cu * (.5 if not L else .82), 27, 10.5 if not L else 8.0, 4.0); tm = sstep(.35, -.7, tab); h += tm * 1.7 - .5 * g(tab - .5, .55)
        h += noise(B, .05, seed + 6) * .4 + noise(B, .12, seed + 7) * .22; X = X + NX * h[:, None]
        # губа манжети (товщина 2.6 мм, загин усередину) і заглушка на лікті
        def ring(m, sg, prof):   # крайове кільце -> нові ряди; prof: (назовні, уздовж Y)
            nonlocal X, T, th, t, a, at, tab, cuff, tm, B
            i = np.where(m)[0]; i = i[np.argsort(np.arctan2(sn[i], cs[i]))]; k = len(i); p0 = X[i]; o = np.stack([np.sin(th[i]), 0 * i, np.cos(th[i])], 1); base = len(X); prev = i; c0 = p0.mean(0)
            for f in prof:
                q = f(p0, o, c0); new = base + np.arange(k); base += k; X = np.concatenate([X, q]); j = np.roll(np.arange(k), -1); f1, f2 = np.stack([prev, new, new[j]], 1), np.stack([prev, new[j], prev[j]], 1); T = np.concatenate([T, f1 if sg > 0 else f1[:, ::-1], f2 if sg > 0 else f2[:, ::-1]]); prev = new
                th, a, at, tab, cuff, tm = (np.concatenate([z, z[i]]) for z in (th, a, at, tab, cuff, tm)); t = np.concatenate([t, np.full(k, -5. if sg > 0 else 400.)]); B = np.concatenate([B, B[i]])
        w = 1.3; ring(t < 1e-6, 1, [(lambda p, o, c, q=q: p + o * (w * math.sin(q) - w) + A(0, 1, 0) * w * math.cos(q)) for q in np.linspace(math.pi / 2, -math.pi / 2, 9)[1:]] + [(lambda p, o, c, q=q: p - o * (2 * w + .02 * q) - A(0, 1, 0) * q) for q in np.linspace(1, 30, 18)])
        ring((t > LN - 1e-6) & (t < 399), -1, [(lambda p, o, c, q=q: c + (p - c) * math.cos(q) - A(0, 1, 0) * 24 * math.sin(q)) for q in np.linspace(0, math.pi / 2 - .01, 24)[1:]])
        np.savez(P('sleeve_%s.npz' % side), V=X, Q=T[:, ::-1], V0=B, th=th, t=t, a=a, at=at, tab=tab, m_cuff=cuff.astype(F32), m_tabs=tm.astype(F32), seam=a); log('готовий рукав', side, len(X))

# --- годинник: корпус, скло, вушка, коронка, нейлоновий ремінець поверх рукава (мм; ліва рука отримується дзеркалом) ---
def lathe(prof, n=96, mod=None):   # профіль (r,h) навколо осі Z
    p = np.array(prof, float); th = np.arange(n) / n * 2 * math.pi; r = p[:, 0][:, None] * np.ones(n); r = r if mod is None else r + mod(p[:, 0][:, None], p[:, 1][:, None], th[None]); V = np.stack([r * np.sin(th), r * np.cos(th), np.repeat(p[:, 1][:, None], n, 1)], -1).reshape(-1, 3); j, i = np.meshgrid(np.arange(len(p) - 1), np.arange(n), indexing='ij'); j, i = j.ravel(), i.ravel(); k = (i + 1) % n
    return V, np.stack([j * n + i, (j + 1) * n + i, (j + 1) * n + k, j * n + k], 1)
def rboxm(c, h, r, M=None, n=9):   # коробка з круглими краями
    t = np.sin(np.linspace(-1, 1, n) * math.pi / 2); u, v = np.meshgrid(t, t, indexing='ij'); V, Q = [], []; i, j = np.meshgrid(np.arange(n - 1), np.arange(n - 1), indexing='ij'); q0 = np.stack([i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1], -1).reshape(-1, 4)
    for ax in range(3):
        for sg in (-1, 1): p = np.zeros((n * n, 3)); p[:, ax] = sg; p[:, (ax + 1) % 3] = u.ravel(); p[:, (ax + 2) % 3] = v.ravel(); Q.append((q0 if sg > 0 else q0[:, ::-1]) + n * n * len(V)); V.append(p)
    p = np.concatenate(V) * np.array(h, float); k = np.clip(p, -(np.array(h) - r), np.array(h) - r); p = k + r * unit(p - k); p = p if M is None else p @ np.asarray(M).T; return p + np.array(c, float), np.concatenate(Q)
def hull2(p):   # опукла оболонка (проти годинникової)
    p = np.unique(np.round(p, 3), axis=0); p = p[np.lexsort((p[:, 1], p[:, 0]))]
    def half(q):
        h = []
        for v in q:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (v[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (v[0] - h[-2][0]) <= 0: h.pop()
            h.append(v)
        return h
    return np.array(half(p)[:-1] + half(p[::-1])[:-1])
def strap_curve(n=192, w=9.5):   # контур ремінця: натягнута стрічка навколо рукава і через шпильки вушок
    d = np.load(P('sleeve_L.npz')); V = d['V'][d['t'] > 0]; q = V[np.abs(V[:, 1] - WY) < w]; q = q[:, [0, 2]] + A(0, 1); r = np.hypot(*q.T); th = np.arctan2(q[:, 0], q[:, 1]); top = np.interp(WTILT, np.sort(th), np.maximum.accumulate(r[np.argsort(th)])) if False else r[np.abs(th - WTILT) < .12].max()
    e1, e2 = A(math.sin(WTILT), math.cos(WTILT)), A(math.cos(WTILT), -math.sin(WTILT)); C = e1 * (top + .2); H = hull2(np.concatenate([q, [C + e2 * k * 23.4 + e1 * 1.0 for k in (-1, 1)]])); G = np.roll(H, -1, 0); R = np.zeros(n)
    for i in range(n):   # промінь із центра
        a = i / n * 2 * math.pi; dx, dz = math.sin(a), math.cos(a); ex, ez = (G - H).T; den = dx * ez - dz * ex; den = np.where(np.abs(den) < 1e-9, 1e-9, den); tt = (H[:, 0] * ez - H[:, 1] * ex) / den; uu = (H[:, 0] * dz - H[:, 1] * dx) / den; ok = (tt > 0) & (uu >= -1e-6) & (uu <= 1 + 1e-6); R[i] = tt[ok].max()
    for _ in range(2): R = .25 * np.roll(R, 1) + .5 * R + .25 * np.roll(R, -1)
    return R + .1, top
def strap_pt(R, th, h): n = len(R); x = (np.asarray(th) / (2 * math.pi) * n) % n; i = x.astype(int) % n; f = x - x.astype(int); r = R[i] * (1 - f) + R[(i + 1) % n] * f + h; return np.stack([r * np.sin(th), r * np.cos(th) - 1], -1)   # x,z
WTILT = -.10
def st_watch():
    R, top = strap_curve(); parts = []; add = lambda V, Q, m: parts.append((np.asarray(V, float), np.asarray(Q), m))
    def band(t0, t1, h0, hw, th, m, n=160, tip=None):   # відрізок стрічки: заокруглений переріз
        t = np.linspace(t0, t1, n); k = 20; a = np.arange(k) / k * 2 * math.pi; e = .22; cx = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e * hw; cy = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e * th / 2; V = []
        for i, q in enumerate(t):
            w = 1 if tip is None else min(1, max(.02, 1 - max(0, (abs(q - tip[0]) * -1 + tip[1]) / tip[1]) ** 2.2)) ; xz = strap_pt(R, np.full(k, q), h0 + th / 2 + cy); V.append(np.stack([xz[:, 0], WY + cx * w, xz[:, 1]], 1))
        V = np.concatenate(V); j, i = np.meshgrid(np.arange(n - 1), np.arange(k), indexing='ij'); j, i = j.ravel(), i.ravel(); g = (i + 1) % k; Q = np.stack([j * k + i, j * k + g, (j + 1) * k + g, (j + 1) * k + i], 1); add(V, Q, m)
    band(-math.pi, math.pi, 0, 9.8, 1.5, 'nylon', 260); band(1.2, 3.75, 1.5, 9.7, 1.4, 'nylon', 150, tip=(3.75, .16))      # перший шар навколо зап'ястка й вільний кінець поверх
    T = rotv((0, 1, 0), WTILT); O = A((top + .3) * math.sin(WTILT), WY, (top + .3) * math.cos(WTILT) - 1); put = lambda V: V @ T.T + O
    teeth = lambda r, h, th: np.where((h > 7.7) & (h < 10.0) & (r > 19.4), -.42 * np.abs(np.sin(th * 30)) ** .7, 0)
    V, Q = lathe([(0, 0), (16.5, 0), (18, .4), (20.3, 1.8), (20.9, 3), (20.95, 5), (20.8, 7.0), (20.3, 7.35), (19.9, 7.55), (20.4, 7.75), (20.75, 8.1), (20.75, 9.2), (20.4, 9.8), (19.7, 10.15), (18.1, 10.7), (17.5, 10.7), (17.15, 10.45), (17.05, 10.0)], 360, teeth); add(put(V), Q, 'steel')
    V, Q = lathe([(17.1, 10.2), (16.6, 10.42), (12, 10.66), (6, 10.78), (.02, 10.82)], 96); add(put(V), Q, 'glass')
    for sx in (-1, 1):
        for sy in (-1, 1): V, Q = rboxm((0, 0, 0), (4.2, 1.5, 2.6), 1.0); V = V @ rotv((0, 1, 0), sx * .38).T; add(put(V + A(sx * 20.9, sy * 11.7, 3.0)), Q, 'steel')
        V, Q = lathe([(0, -10), (.85, -10), (.85, 10), (0, 10)], 16); add(put(V @ rotv((1, 0, 0), math.pi / 2).T + A(sx * 23.0, 0, 1.0)), Q, 'steel')
    V, Q = lathe([(0, 0), (2.6, 0), (3.0, .4), (3.0, 3.6), (2.6, 4.1), (0, 4.2)], 72, lambda r, h, th: np.where((r > 2.8), -.22 * (np.sin(th * 14) > 0), 0)); add(put(V @ rotv((1, 0, 0), -math.pi / 2).T + A(0, 20.6, 5.2)), Q, 'steel')
    for t, hw in ((1.62, 2.1), (2.25, 2.1)):   # шлейки
        q = strap_pt(R, np.array([t]), 2.9)[0]; Mq = rotv((0, 1, 0), t); V, Q = rboxm((0, 0, 0), (hw, 11.4, 1.0), .6); add(V @ Mq.T + A(q[0], WY, q[1] + .1), Q, 'steel')
    q = strap_pt(R, np.array([2.95]), 2.2)[0]; Mq = rotv((0, 1, 0), 2.95)      # пряжка: рамка і язичок
    for cx, cy, hx, hy in ((-5.5, 0, 1.2, 12.6), (5.5, 0, 1.2, 12.6), (0, -11.6, 6.4, 1.2), (0, 11.6, 6.4, 1.2), (0, 0, 6.0, .9)): V, Q = rboxm((cx, cy, 1.5 if hy != .9 else 1.9), (hx, hy, 1.15), .85); add(V @ Mq.T + A(q[0], WY, q[1]), Q, 'steel')
    VV, QQ, M, o = [], [], [], 0
    for V, Q, m in parts: VV.append(V); QQ.append(Q + o); o += len(V); M.append(np.full(len(V), ('nylon', 'steel', 'glass').index(m)))
    V, Q, M = np.concatenate(VV), np.concatenate(QQ), np.concatenate(M); np.savez(P('watch.npz'), V=V, Q=Q, m_nylon=(M == 0).astype(F32), m_steel=(M == 1).astype(F32), m_glass=(M == 2).astype(F32), O=O, T=T, R=R); log('годинник', len(V), 'центр', O.round(1))

# =====================================================================================================================
#  4. ІГРОВА СІТКА: кільця навколо суглобів, спільні вершини перетинок, отвір під великий палець; ваги (дві кістки на вершину), розгортка.
# =====================================================================================================================
BONES = ['fore', 'twist', 'hand'] + [n + str(k) for n in ('thumb', 'index', 'middle', 'ring', 'little') for k in (1, 2, 3)]   # на кожну руку; до імені додається L або R
BPAR = [-1, 0, 1] + [x for i in range(5) for x in (2, 3 + i * 3, 4 + i * 3)]
def bone_rest():   # (голова, рамка) у мм, права рука
    R = [(A(0, ELB, -1), np.eye(3)), (A(0, -150, -1), np.eye(3)), (A(0, 0, 0), np.eye(3))]; Jt, _ = TH.joints(); R += [(TC, frame(TD, TB[:, 2])), Jt[0], Jt[1]]
    for F in FINGERS: R += F.joints()[0]
    return R
def bvh_of(V, Q):
    from mathutils.bvhtree import BVHTree
    return BVHTree.FromPolygons(V.tolist(), Q.tolist())
def cast(b, o, d, far=60):
    from mathutils import Vector
    h = b.ray_cast(Vector(o), Vector(d), far)
    if h[0] is None: print('  ! промінь повз', np.round(o, 1), np.round(d, 2)); return near(b, np.asarray(o) + np.asarray(d) * 12)
    return np.array(h[0])
def near(b, p):
    from mathutils import Vector
    return np.array(b.find_nearest(Vector(p))[0])

class Low:
    def __init__(s): s.V, s.F, s.W, s.seam, s.sharp = [], [], [], set(), set()
    def v(s, p, w): s.V.append(np.array(p, float)); s.W.append(w); return len(s.V) - 1      # w: {кістка: вага}
    def f(s, *q): q = [x for i, x in enumerate(q) if x != q[i - 1]]; (len(q) > 2) and s.F.append(q)
    def cut(s, a, b): s.seam.add((min(a, b), max(a, b)))
    def ring(s, A_, B_, closed=True):   # смуга чотирикутників між двома рядами
        n = len(A_)
        for i in range(n if closed else n - 1): s.f(A_[i], A_[(i + 1) % n], B_[(i + 1) % n], B_[i])

def wjoint(S, js, bones, ph, first=None):   # ваги вздовж пальця: S — довжина, js — суглоби, ph — кут від тилу
    pal = sstep(rad(50), rad(130), abs(ph)); w = {}
    for j in range(len(js) - 1, -1, -1):
        h = mix(5.2, 7.5, pal) if j else mix(8.5, 12, pal); t = float(sstep(js[j] - h, js[j] + h, S)); a, b = bones[j], bones[j + 1]
        if t > 0: return {b: 1.0} if t >= 1 else {b: t, a: 1 - t}
    return {bones[0]: 1.0}

def low_hand(d, b):
    L = Low(); K = 12; P0 = [rad(30 * k) for k in range(K)]; HB = 'hand'; ring0 = []; tops = {}
    def nb(i): n = ('index', 'middle', 'ring', 'little')[i]; return [HB, n + '1', n + '2', n + '3']
    webs, ws = [], []
    for i in range(3):   # спільні вершини перетинок
        F, G = FINGERS[i], FINGERS[i + 1]; o1, t1, n1 = F.axis([6]); o2, t2, n2 = G.axis([6]); o = (o1[0] + o2[0]) / 2 - (n1[0] + n2[0]) * 1.2; t = unit(t1[0] + t2[0]); p = cast(b, o, t); ia, ib = nb(i)[1], nb(i + 1)[1]; ws.append((float(F.local(p[None])[0][0]), float(G.local(p[None])[0][0]))); webs.append(L.v(p, {HB: .62, (ia if i != 1 else ib): .38}))
    for i, F in enumerate(FINGERS):
        js = [0, F.L[0], F.L[0] + F.L[1]]; q = (1, 1.03, .97, .86)[i]; r0 = []
        for k, ph in enumerate(P0):
            if k == 0 and i < 3: r0.append(webs[i]); continue
            if k == 6 and i > 0: r0.append(webs[i - 1]); continue
            c2 = math.cos(ph) ** 2; sd = 17.8 * q if math.sin(ph) >= 0 else 23.5 * q; sw = (ws[i][0] if i < 3 else 20) if math.cos(ph) > 0 else (ws[i - 1][1] if i else 21); S = sd + (sw - sd) * c2; o, t, n = F.axis([S]); cr, sr = math.cos(ph), math.sin(ph); p = near(b, o[0] + (float(F.radius(np.array([S]), np.array([cr]), np.array([sr]), 1.3)[0]) + 1.5) * (cr * F.B[:, 0] + sr * n[0])); r0.append(L.v(p, wjoint(S, js, nb(i), math.pi / 2 - ph if ph < 1.5 * math.pi else ph - 2.5 * math.pi)))
        ring0.append(r0); prev = r0; SL = [F.L[0] * .66, js[1] - 7.2 * q, js[1] - 2.4 * q, js[1] + 2.4 * q, js[1] + 7.2 * q, js[2] - 6 * q, js[2] - 2 * q, js[2] + 2 * q, js[2] + 6 * q]
        rows = [(S, 0) for S in SL] + [(F.S - 9.2, 0), (F.S - 9.2, 27), (F.S - 9.2, 50), (F.S - 9.2, 71)]
        for S, al in rows:
            o, t, n = F.axis([S]); r = []
            for ph in P0:
                sw = (ws[i][0] if i < 3 else 0) if math.cos(ph) > 0 else (ws[i - 1][1] if i else 0); S1 = S + max(0, sw + 2.6 * (1 + rows.index((S, al))) - S) * math.cos(ph) ** 2 if not al else S; o, t, n = F.axis([S1])
                dr = math.cos(ph) * F.B[:, 0] + math.sin(ph) * n[0]; p = cast(b, o[0], math.cos(rad(al)) * dr + math.sin(rad(al)) * t[0]); r.append(L.v(p, wjoint(S1 + 9 * math.sin(rad(al)), js, nb(i), ((math.pi / 2 - ph + math.pi) % (2 * math.pi)) - math.pi)))
            L.ring(prev, r); L.cut(prev[6], r[6]); al and L.cut(prev[0], r[0]); prev = r
        o, t, n = F.axis([F.S - 9.2]); e = L.v(cast(b, o[0], t[0]), {nb(i)[3]: 1.0}); L.cut(prev[0], e); L.cut(prev[6], e)
        for k in range(K): L.f(prev[k], prev[(k + 1) % K], e)
        for k in range(K): L.cut(r0[k], r0[(k + 1) % K])
    # долоня: 24 стовпці навколо, ряди від зап'ястка до пальців
    C = 24; top = []; topi = []
    for i in range(4): topi += [(i, 6), (i, 4), (i, 2)]
    topi += [(3, 0)]
    for i in (3, 2, 1, 0): topi += [(i, 10), (i, 8)] + ([(i, 6)] if i else [])
    top = [ring0[i][k] for i, k in topi]; vD = [0, .16, .34, .52, .655, .745, .79, .885, .955]; vP = [0, .13, .27, .41, .55, .68, .79, .89, .96]; yW = -8.0; rows = []; cx = lambda y: (-.5, -1)
    def wr(y, c, rr=60): a = math.pi - c * math.pi / 12; e = A(math.cos(a), 0, math.sin(a) * .8); return cast(b, A(.8, y, -1), unit(e))
    W0 = [wr(yW, c) for c in range(C)]
    def handw(p, c):   # тил/долоня: до фаланги біля суглоба
        q = np.array([p]); f = (0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3)[c] if c <= 12 else (0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3)[24 - c]; F = FINGERS[f]; S = float(F.local(q)[0][0]); h = 8.5 if c <= 12 else 12.0; t = float(sstep(-h, h, S)) * (1 if c % 3 or c in (0, 12) else .62); yb = float(sstep(-13, 12, p[1]))
        if yb < 1: return {'twist': 1 - yb, HB: yb}
        return {HB: 1 - t, ('index', 'middle', 'ring', 'little')[f] + '1': t} if t > 0 else {HB: 1.0}
    G = np.zeros((9, C, 3))
    for r in range(9):
        for c in range(C):
            dors = c <= 12; v = vD[r] if 0 < c < 12 else vP[r] if c > 12 else (vD[r] + vP[r]) / 2; T_ = L.V[top[c]]; p = W0[c] * (1 - v) + T_ * v; x = p[0]; y = p[1]
            if r == 0: G[r, c] = W0[c]; continue
            zt, zb, _ = tab2(np.array([x]), np.array([y])); zt, zb = zt[0], zb[0]; zm = (zt + zb) / 2; bow = math.sin(math.pi * min(1, v)) * 2.5
            if c == 0: p = A(x - bow, y, zm)
            elif c == 12: p = A(x + bow * 1.6, y, zm)
            else: e = abs((c % 12) - 6) / 6; z = (zt + 1.5 if dors else zb - 1.5) * (1 - .35 * max(0, e - .7) / .3) + zm * (.35 * max(0, e - .7) / .3); p = A(x, y, z)
            G[r, c] = near(b, p)
    hole = [(5, 0), (5, 1), (4, 1), (3, 1), (2, 1), (1, 1), (1, 0), (1, 23), (2, 23), (3, 23), (4, 23), (5, 23)]; pin = np.zeros((9, C), bool); pin[0] = True; pin[4:, 1:12] = True
    for it in range(14):   # вирівняти клітинки, лишаючись на поверхні
        up = np.concatenate([G[1:], np.array([[L.V[t] for t in top]])]); dn = np.concatenate([G[:1], G[:-1]]); M_ = (np.roll(G, 1, 1) + np.roll(G, -1, 1) + up + dn) / 4
        for r in range(1, 9):
            for c in range(C):
                if not pin[r, c]: G[r, c] = near(b, G[r, c] * .55 + M_[r, c] * .45)
    idx = -np.ones((9, C), int)
    for r in range(9):
        for c in range(C):
            if (r, c) in ((2, 0), (3, 0), (4, 0)): continue
            idx[r, c] = L.v(G[r, c], handw(G[r, c], c))
    for r in range(8):
        for c in range(C):
            if 1 <= r < 5 and c in (23, 0): continue
            L.f(idx[r, (c + 1) % C], idx[r, c], idx[r + 1, c], idx[r + 1, (c + 1) % C])
    for j in range(C):   # перехід 1 -> 2 під пальцями
        i, k = topi[j]; i2, k2 = topi[(j + 1) % C]; i = i if j < 12 else i2 if k == 6 else i; m = ring0[i][k - 1] if j < 12 else ring0[i2 if k == 6 or (j == 12) else i][{12: 11}.get(j, None) or (9 if k == 10 else 7 if k == 8 else 11)]
        a0, a1 = idx[8, j], idx[8, (j + 1) % C]; t0, t1 = top[j], top[(j + 1) % C]; L.f(a1, a0, m); L.f(a0, t0, m); L.f(a1, m, t1)
    # великий палець
    B0 = [idx[r, c] for r, c in hole]; js = [0, TH.L[0]]; tb = ['thumb1', 'thumb2', 'thumb3']
    def tw(S, ph, p=None):
        w = wjoint(S, js, tb, ph); return w
    R1 = []
    for k, ph in enumerate(P0): S = -5 + 14 * math.cos(ph); o, t, n = TH.axis([S]); R1.append(cast(b, o[0], math.cos(ph) * TH.B[:, 0] + math.sin(ph) * n[0]))
    BP = np.array([L.V[i] for i in B0]); R1 = np.array(R1); mixw = [1, .9, .45, 0, 0, 0, 0, 0, 0, 0, .45, .9]
    def mid(q, s0, am):
        r = []
        for k, ph in enumerate(P0): S = s0 + am * math.cos(ph); o, t, n = TH.axis([S]); m = mixw[k]; pr = near(b, o[0] + (float(TH.radius(np.array([S]), np.array([math.cos(ph)]), np.array([math.sin(ph)]), 1.3)[0]) + 1.5) * (math.cos(ph) * TH.B[:, 0] + math.sin(ph) * n[0])); r.append(near(b, (BP[k] * (1 - q) + R1[k] * q) * m + pr * (1 - m)))
        return np.array(r)
    I1, I2 = mid(.34, -21, 15), mid(.68, -13, 15)
    for it in range(4):
        n1 = (BP + I2 + np.roll(I1, 1, 0) + np.roll(I1, -1, 0)) / 4; n2 = (I1 + R1 + np.roll(I2, 1, 0) + np.roll(I2, -1, 0)) / 4; I1 = np.array([near(b, .5 * a + .5 * c) for a, c in zip(I1, n1)]); I2 = np.array([near(b, .5 * a + .5 * c) for a, c in zip(I2, n2)])
    r1 = [L.v(p, {HB: .62, 'thumb1': .38}) for p in I1]; r2 = [L.v(p, {HB: .22, 'thumb1': .78}) for p in I2]; r3 = [L.v(p, {'thumb1': 1.0} if math.cos(ph) < .3 else {'thumb1': .72, 'thumb2': .28}) for p, ph in zip(R1, P0)]
    L.ring(B0, r1); L.ring(r1, r2); L.ring(r2, r3); mv = set(r1) | set(r2) | {int(idx[r, c]) for r in range(1, 6) for c in (19, 20, 21, 22, 23, 0, 1, 2, 3) if idx[r, c] >= 0}; nbr = {i: set() for i in mv}
    for f in L.F:
        for x, y_ in zip(f, f[1:] + f[:1]): (x in mv) and nbr[x].add(y_); (y_ in mv) and nbr[y_].add(x)
    for it in range(60):
        new = {i: .35 * L.V[i] + .65 * np.mean([L.V[j] for j in nbr[i]], 0) for i in mv}
        for i, p in new.items(): L.V[i] = near(b, p)
    for r in range(1, 6):   # ваги за остаточним місцем
        for c in (19, 20, 21, 22, 23, 0, 1, 2, 3):
            if idx[r, c] >= 0: L.W[idx[r, c]] = handw(L.V[idx[r, c]], c)
    for i in B0: w = .10 if L.V[i][1] < 60 else .16; L.W[i] = {HB: 1 - w, 'thumb1': w}
    L.cut(B0[6], r1[6]); L.cut(r1[6], r2[6]); L.cut(r2[6], r3[6]); prev = r3
    for k in range(K): L.cut(B0[k], B0[(k + 1) % K])
    for S0, am, al in ((6, 7, 0), (17.5, 0, 0), (26.5, 0, 0), (31.4, 0, 0), (36.4, 0, 0), (41.2, 0, 0), (TH.S - 11, 0, 0), (TH.S - 11, 27, 1), (TH.S - 11, 50, 1), (TH.S - 11, 71, 1)):
        r = []
        for ph in P0: S = S0 + (am * math.cos(ph) if not al else 0); q = am if al else 0; o, t, n = TH.axis([S]); p = cast(b, o[0], math.cos(rad(q)) * (math.cos(ph) * TH.B[:, 0] + math.sin(ph) * n[0]) + math.sin(rad(q)) * t[0]); r.append(L.v(p, tw(S + (9 if al else 0), ((math.pi / 2 - ph + math.pi) % (2 * math.pi)) - math.pi)))
        L.ring(prev, r); L.cut(prev[6], r[6]); al and L.cut(prev[0], r[0]); prev = r
    o, t, n = TH.axis([TH.S - 11]); e = L.v(cast(b, o[0], t[0]), {'thumb3': 1.0}); L.cut(prev[0], e); L.cut(prev[6], e)
    for k in range(K): L.f(prev[k], prev[(k + 1) % K], e)
    # манжета рукавички й смужка шкіри
    prev = list(idx[0]); col = 12
    for c in range(C): L.cut(prev[c], prev[(c + 1) % C])
    for r in range(8): L.cut(idx[r, col], idx[r + 1, col])
    L.cut(idx[8, col], top[col])
    for y in (-12.6, -14.4, -35.4, -37.8, -43.6, -44.9, -62):
        r = [L.v(wr(y, c), {'twist': 1.0}) for c in range(C)]; L.ring(r, prev); L.cut(prev[col], r[col]); prev = r
    return L

def low_sleeve(d, b, side):
    L = Low(); M = 36; c = SLV[side]; cu = c['cuff']; LN = c['y0'] - c['y1']; ts = [.5, 6, cu * .5, cu - 1.2, cu + 1.8] if side == 'R' else [.5, 7, 17, 22.5, 41.5, 50, cu - 1.2, cu + 1.8]; q = ts[-1]; n = 17; ts += [q + (LN - 5 - q) * ((i + 1) / n) ** .97 for i in range(n)]
    S = np.array(c['st'], float); TW = lambda y: float(sstep(-235, -95, y)); w = lambda y: {'twist': TW(y), 'fore': 1 - TW(y)} if 0 < TW(y) < 1 else {'twist' if TW(y) else 'fore': 1.0}; cen = lambda t: A(c['off'][0] * sstep(35, 130, t), c['y0'] - t, -1 + c['off'][1] * sstep(35, 130, t)); dirs = [A(math.sin(k / M * 2 * math.pi), 0, math.cos(k / M * 2 * math.pi)) for k in range(M)]; R = []
    for t in ts: R.append([L.v(cast(b, cen(t) + e * 95, -e, 95), w(c['y0'] - t)) for e in dirs])
    lip = [L.V[i] - e * 2.6 + A(0, .2, 0) for i, e in zip(R[0], dirs)]; ri = [L.v(p, {'twist': 1.0}) for p in lip]; rj = [L.v(p - e * .5 - A(0, 24, 0), {'twist': 1.0}) for p, e in zip(lip, dirs)]
    L.ring(ri, rj); L.ring(R[0], ri)
    for a, k in zip(R[:-1], R[1:]): L.ring(k, a)
    y = c['y1']; r = [L.v(cen(LN) * A(1, 1, 1) + (L.V[i] - cen(ts[-1])) * A(.82, 0, .82) - A(0, 13, 0), {'fore': 1.0}) for i in R[-1]]; L.ring(r, R[-1]); e = L.v(cen(LN) - A(0, 22, 0), {'fore': 1.0})
    for k in range(M): L.f(r[(k + 1) % M], r[k], e)
    al = [rj, ri] + R + [r]; sc = 19 if side == 'R' else 17
    for a, k in zip(al[:-1], al[1:]): L.cut(a[sc], k[sc])
    L.rows, L.cap, L.sc = al, e, sc; return L

def low_watch(d):
    L = Low(); O, T, Rr = d['O'], d['T'], d['R']; L.O, L.T, L.tag, L.st = O, T, [], {}; mark = lambda t: L.tag.extend([t] * (len(L.F) - len(L.tag))); put = lambda p: T @ np.array(p, float) + O; w = {'twist': 1.0}; N = 28; an = [k / N * 2 * math.pi for k in range(N)]; ring = lambda r, h, dz=0: [L.v(put((r * math.sin(a), r * math.cos(a), h)), w) for a in an]
    a0, a1, a2, a3, a4 = ring(18.8, .9), ring(20.9, 2.6), ring(20.6, 9.3), ring(18.0, 10.7), ring(17.1, 10.3); L.ring(a1, a0); L.ring(a2, a1); mark('side'); L.ring(a3, a2); L.ring(a4, a3); e = L.v(put((0, 0, 10.82)), w)
    for k in range(N): L.f(a4[(k + 1) % N], a4[k], e)
    mark('dial')
    for q in ((a1, a2), (a3, a4)): L.cut(q[0][0], q[1][0])
    L.cut(a0[0], a1[0]); L.cut(a2[0], a3[0])
    for r in (a1, a2, a4):
        for k in range(N): L.cut(r[k], r[(k + 1) % N])
    def box(P8):   # 8 точок: x-,x+ × y-,y+ × z-,z+
        i = [L.v(p, w) for p in P8]; F = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
        for f in F: L.f(*[i[k] for k in f])
        for f in F:
            for k in range(4): L.cut(i[f[k]], i[f[(k + 1) % 4]])
    for sx in (-1, 1):
        for sy in (-1, 1):
            M_ = rotv((0, 1, 0), sx * .38); box([put(M_ @ A(x * 4.0, y * 1.4, z * 2.4) + A(sx * 20.9, sy * 11.7, 3.0)) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)])
    c0 = [L.v(put((2.9 * math.sin(k * math.pi / 3), 20.4, 5.2 + 2.9 * math.cos(k * math.pi / 3))), w) for k in range(6)]; c1 = [L.v(put((2.8 * math.sin(k * math.pi / 3), 24.5, 5.2 + 2.8 * math.cos(k * math.pi / 3))), w) for k in range(6)]; L.ring(c1, c0); L.f(*c1[::-1]); L.cut(c0[0], c1[0]); [L.cut(c1[k], c1[(k + 1) % 6]) for k in range(6)]; mark('steel')
    # ремінець: зовнішній бік і краї; на долонному боці подвійна товщина
    def strip(ths, h, hw, lo=-.6):
        a, b_, c, d_ = [], [], [], []
        for t in ths:
            for lst, y, z in ((a, -hw, lo), (b_, -hw, h), (c, hw, h), (d_, hw, lo)): x = strap_pt(Rr, np.array([t]), z)[0]; lst.append(L.v((x[0], WY + y, x[1]), w))
        for r_, (p_, q_) in enumerate(((b_, a), (c, b_), (d_, c))):
            n0 = len(L.F); L.ring(p_, q_, False); u = (0, .07, .93, 1); lf_ = lambda i, l_: (((ths[i] - (3.40 if ths[0] > 3.7 else .42)) / 3.4), u[r_ + 1] if l_ else u[r_])
            for i in range(len(ths) - 1): L.st[n0 + i] = [lf_(i, 1), lf_(i + 1, 1), lf_(i + 1, 0), lf_(i, 0)]
        return a, b_, c, d_
    th1 = [.42 + (1.27 - .42) * i / 3 for i in range(4)]; th2 = [1.25 + (3.78 - 1.25) * i / 8 for i in range(9)]; th3 = [3.72 + (2 * math.pi - .56 - 3.72) * i / 6 for i in range(7)]
    for q, h in ((th1, 1.5), (th2, 2.95), (th3, 1.5)):
        r = strip(q, h, 9.9)
        if h > 2: L.st[len(L.F)] = [(.96, 0), (.96, .07), (.96, .93), (.96, 1)]; L.f(r[0][-1], r[1][-1], r[2][-1], r[3][-1]); L.st[len(L.F)] = [(.96, 1), (.96, .93), (.96, .07), (.96, 0)]; L.f(r[3][0], r[2][0], r[1][0], r[0][0]); [L.cut(r[k][z], r[k + 1][z]) for k in range(3) for z in (0, -1)]
        for i in range(len(q) - 1): L.cut(r[1][i], r[1][i + 1]); L.cut(r[2][i], r[2][i + 1])
    mark('strap')
    for t, hx, hy, z in ((1.62, 2.1, 11.4, 1.0), (2.25, 2.1, 11.4, 1.0), (2.95, 6.7, 12.8, 2.6)):      # остання — пряжка, верхня грань має власне місце на аркуші (steel2)
        if hx > 5: mark('steel')
        q = strap_pt(Rr, np.array([t]), 2.9)[0]; M_ = rotv((0, 1, 0), t); box([M_ @ A(x * hx, y * hy, .1 + zz * (1.0 if hx < 5 else .9) + (0 if hx < 5 else .8)) + A(q[0], WY, q[1]) for x in (-1, 1) for y in (-1, 1) for zz in (-1, 1)])
    n0 = len(L.tag); L.tag.extend(['steel'] * 5 + ['steel2']); L.bk = (strap_pt(Rr, np.array([2.95]), 2.9)[0], rotv((0, 1, 0), 2.95)); par = list(range(len(L.V)))
    def fd(a):
        while par[a] != a: a = par[a]
        return a
    for f in L.F:
        for x in f[1:]: par[fd(x)] = fd(f[0])
    C = {}
    for k, f in enumerate(L.F): C.setdefault(fd(f[0]), []).append(k)
    for fs in C.values():
        P_ = np.array(L.V); c = np.mean([P_[L.F[k]].mean(0) for k in fs], 0); s_ = 0
        for k in fs: q = P_[L.F[k]]; s_ += np.cross(q[1] - q[0], q[2] - q[0]) @ ((q.mean(0) - c) if L.tag[k] != 'strap' else q.mean(0) * A(1, 0, 1))
        if s_ < 0:
            for k in fs: L.F[k] = L.F[k][::-1]; k in L.st and L.st.update({k: L.st[k][::-1]})
    return L

def low_obj(L, name):   # -> об'єкт Blender: сітка, шви, групи ваг
    import bpy, bmesh
    me = bpy.data.meshes.new(name); me.from_pydata([(p * .001).tolist() for p in L.V], [], L.F); me.update(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    for e in me.edges: a, b = e.vertices; e.use_seam = (min(a, b), max(a, b)) in L.seam
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); names = sorted({k for w in L.W for k in w}, key=BONES.index); vg = {n: o.vertex_groups.new(name=n) for n in names}
    for i, w in enumerate(L.W):
        t = sum(w.values())
        for k, x in w.items():
            if x > 1e-4: vg[k].add([i], x / t, 'REPLACE')
    return o

def smoothhi(V, Q, n):   # згладжена висока модель: по ній сідають вершини ігрової сітки
    T = tris(Q) if Q.shape[1] == 4 else Q; return smooth(V, Lap(uedges(Q), len(V)), n, .5)
# --- розгортка: рукавички — розгортання Blender зі швами й власне пакування за піксельними масками, рукави — прямокутники, годинник — вручну
TEX = 1024; GL_H = 596; SLH = TEX - GL_H          # верх аркуша — рукавички (спільні для обох рук), низ — рукави й годинник; усе в пікселях 1024
def islands(uvs, loops_f):   # об'єднання граней за спільними (вершина, uv)
    par = list(range(len(loops_f)))
    def fd(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    seen = {}
    for f, ls in enumerate(loops_f):
        for v, l in ls:
            k = (v, round(float(uvs[l, 0]), 5), round(float(uvs[l, 1]), 5)); g = seen.setdefault(k, f); par[fd(f)] = fd(g)
    r = {}
    for f in range(len(loops_f)): r.setdefault(fd(f), []).append(f)
    return list(r.values())
def rast(P2, shape):   # заповнення опуклих багатокутників (n×2 пікселі) у маску
    m = np.zeros(shape, bool)
    for q in P2:
        x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int) + 1; x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, shape[1]), min(y1, shape[0])
        if x1 <= x0 or y1 <= y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); a = 0; ok = np.ones(X.shape, bool); g = np.roll(q, -1, 0); ar = np.sum(q[:, 0] * g[:, 1] - q[:, 1] * g[:, 0]); sg = 1 if ar > 0 else -1
        for (ax, ay), (bx, by) in zip(q, g): ok &= sg * ((bx - ax) * (Y - ay) - (by - ay) * (X - ax)) > -.9 * math.hypot(bx - ax, by - ay)
        m[y0:y1, x0:x1] |= ok
    return m
def dil(m, r):
    o = m.copy()
    for _ in range(r): q = o.copy(); q[1:] |= o[:-1]; q[:-1] |= o[1:]; q[:, 1:] |= o[:, :-1]; q[:, :-1] |= o[:, 1:]; o = q
    return o
def pack(isl, W, H, pad, q=4, lo=1.5, hi=4.5, iters=10):   # isl: список списків багатокутників (мм); повертає масштаб і (кут, зсув) — перебір місць через згортку
    A_ = sorted(range(len(isl)), key=lambda i: -sum(abs(np.sum(p[:, 0] * np.roll(p[:, 1], -1) - p[:, 1] * np.roll(p[:, 0], -1))) for p in isl[i])); best = None
    def attempt(sc):
        free = np.zeros((H // q, W // q)); res = [None] * len(isl)
        for i in A_:
            cand = None
            for k in range(8):
                th = k * math.pi / 4; R = np.array([[math.cos(th), -math.sin(th)], [math.sin(th), math.cos(th)]]); P2 = [p @ R.T * sc / q for p in isl[i]]; mn = np.min([p.min(0) for p in P2], 0) - pad / q; mx = np.max([p.max(0) for p in P2], 0) + pad / q; sh = np.ceil((mx - mn)[::-1]).astype(int) + 1
                if sh[0] > free.shape[0] or sh[1] > free.shape[1]: continue
                m = dil(rast([p - mn for p in P2], tuple(sh)), max(1, int(round(pad / q)))); fs = tuple(np.array(free.shape)); c = np.fft.irfft2(np.fft.rfft2(free, fs) * np.conj(np.fft.rfft2(m.astype(float), fs)), fs); ok = c[:free.shape[0] - sh[0] + 1, :free.shape[1] - sh[1] + 1] < .5
                if not ok.any(): continue
                yy, xx = np.nonzero(ok); cost = (yy + sh[0]) * 1.0 + (xx + sh[1]) * .55 + sh[0] * .4; j = cost.argmin()
                if cand is None or cost[j] < cand[0]: cand = (cost[j], k, xx[j], yy[j], mn, m)
            if cand is None: return None
            _, k, x, y, mn, m = cand; free[y:y + m.shape[0], x:x + m.shape[1]] += m; res[i] = (k * math.pi / 4, (np.array([x, y]) - mn) * q)
        return res
    for _ in range(iters):
        md = (lo + hi) / 2; r = attempt(md)
        if r: best = (md, r); lo = md
        else: hi = md
    return best
def uv_sleeve(L, x0, x1, y0, y1):   # прямокутник: довжина вздовж x, обхват уздовж y; {(грань, кут): uv}
    rows = L.rows; M = len(rows[0]); C_ = [np.mean([L.V[i] for i in r], 0) for r in rows]; ln = [0]
    for i in range(1, len(rows)): d = float(np.mean([np.linalg.norm(L.V[a] - L.V[b]) for a, b in zip(rows[i - 1], rows[i])])); ln.append(ln[-1] + d * (.35 if i == 1 else 1 if i == 2 else mix(1.16, .74, sstep(70, 290, -C_[i][1])) if i < len(rows) - 1 else .4))
    ln.append(ln[-1] + 5); ln = np.array(ln) / ln[-1]; w = {}
    for r, row in enumerate(rows):
        for k, i in enumerate(row): w[i] = (r, k)
    out = []
    for f in L.F:
        ks = [w[i][1] for i in f if i in w]; ks = [(k - L.sc) % M for k in ks]; wrap = max(ks) - min(ks) > 2; q = []
        for i in f:
            if i in w: r, k = w[i]; k = (k - L.sc) % M; k = M if wrap and k == 0 else k
            else: r = len(rows); k = np.mean([(M if wrap and z == 0 else z) for z in ks])
            q.append((x0 + (x1 - x0) * ln[r], y1 - (y1 - y0) * k / M))
        out.append(q)
    return out
def uv_watch(L, x0, y0, w):   # колонка: циферблат, далі бік корпуса, ремінець, сталь
    out = []; O, T = L.O, L.T; inv = lambda p: T.T @ (p - O); cx = x0 + w / 2; cy = y0 + w / 2; k = (w / 2 - 2) / 20.7; y2 = y0 + w + 3
    for f, tg in zip(L.F, L.tag):
        P_ = [L.V[i] for i in f]
        if tg == 'dial': out.append([(cx + inv(p)[0] * k, cy - inv(p)[1] * k) for p in P_])
        elif tg == 'side': a = [math.atan2(inv(p)[0], inv(p)[1]) % (2 * math.pi) for p in P_]; a = [v + 2 * math.pi if max(a) - v > 4 else v for v in a]; out.append([(x0 + 3 + 17 * (1 - min(1, max(0, inv(p)[2] / 9.6))), y2 + 3 + (SLH - w - 12) * v / (2 * math.pi)) for p, v in zip(P_, a)])
        elif tg == 'strap': q = L.st[len(out)]; out.append([(x0 + 26 + 46 * b_, y2 + 3 + (SLH - w - 12) * a_) for a_, b_ in q])
        elif tg == 'steel2': c_, M_ = L.bk; q = [(np.array(p) - A(c_[0], WY, c_[1])) @ M_ for p in P_]; out.append([(x0 + 78 + (6.7 - p[0]) * 2.5, y2 + 46 + (p[1] + 12.8) * 2.5) for p in q])
        else:
            n = np.cross(P_[1] - P_[0], P_[2] - P_[0]); n = unit(n); e1 = unit(np.cross(n, A(0, 1, 0) if abs(n[1]) < .8 else A(1, 0, 0))); e2 = np.cross(n, e1); q = np.array([(np.dot(p, e1), -np.dot(p, e2)) for p in P_]); q = (q - q.min(0)) * 1.5; q = q * min(1, 36 / max(q.max(), 1)); out.append([(x0 + 78 + a_, y2 + 4 + b_ + (40 if tg == 'steel2' else 0)) for a_, b_ in q])
    return out
TAGS = ['side', 'dial', 'strap', 'steel', 'steel2']
def tri_of(L, uv):   # трикутники з найкоротшою діагоналлю, що не вивертає розгортку; віяла лишаються
    T, U, K_ = [], [], []
    for fi_, (f, q) in enumerate(zip(L.F, uv)):
        n = len(f); q = np.array(q, float); tg = TAGS.index(L.tag[fi_]) if hasattr(L, 'tag') else 0; K_ += [tg] * (n - 2)
        if n == 3: T.append(list(f)); U.append(q); continue
        if n == 4:
            d1, d2 = np.linalg.norm(L.V[f[0]] - L.V[f[2]]), np.linalg.norm(L.V[f[1]] - L.V[f[3]]); o = [(0, 1, 2), (0, 2, 3)] if d1 <= d2 else [(0, 1, 3), (1, 2, 3)]
        else: o = [(0, i, i + 1) for i in range(1, n - 1)]
        for t in o: T.append([f[i] for i in t]); U.append(q[list(t)])
    return np.array(T), np.array(U), K_
def corner_normals(V, T, G, ang=42):   # нормаль кожного кута трикутника: частина 3 (годинник) — з гострими ребрами
    fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); E = [unit(V[T[:, (k + 1) % 3]] - V[T[:, k]]) for k in range(3)]; w = [np.arccos(np.clip(-(E[k] * E[k - 1]).sum(1), -1, 1)) for k in range(3)]; un = unit(fn); N = np.zeros_like(V)
    for k in range(3): np.add.at(N, T[:, k], un * w[k][:, None])
    CN = unit(N)[T]; by = {}; c = math.cos(rad(ang))
    for f in np.where(G == 3)[0]:
        for k in range(3): by.setdefault(T[f, k], []).append((f, w[k][f]))
    for f in np.where(G == 3)[0]:
        for k in range(3): CN[f, k] = unit(sum(un[g] * a for g, a in by[T[f, k]] if un[g] @ un[f] > c))
    return CN
def finish(parts, nm):   # усі частини правої системи координат -> один файл: вершини, трикутники, uv (0..1, v угору), ваги (дві кістки), мітки
    V, T, U, B2, W2, G, KT = [], [], [], [], [], [], []; o = 0
    for g, (L, uv) in enumerate(parts):
        t, u, kt = tri_of(L, uv); KT += kt; V.append(np.array(L.V)); T.append(t + o); U.append(u); G.append(np.full(len(t), g)); o += len(L.V)
        for w in L.W: q = sorted(w.items(), key=lambda z: -z[1])[:2]; s_ = sum(z[1] for z in q); q = [(BONES.index(k), x / s_) for k, x in q] + [(0, 0.0)]; B2.append((q[0][0], q[1][0])); W2.append(q[0][1])
    U = np.concatenate(U) / TEX; U[..., 1] = 1 - U[..., 1]; V, T, G = np.concatenate(V), np.concatenate(T), np.concatenate(G); CN = corner_normals(V, T, G); fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); d1, d2 = U[:, 1] - U[:, 0], U[:, 2] - U[:, 0]; sg = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
    for g in range(len(parts)): log('   частина', g, 'дзеркальних у розгортці', int((sg[G == g] < 0).sum()), 'з', int((G == g).sum()), 'назовні', round(float(((V[T[:, 0]] * A(1, 0, 1) * fn).sum(1)[G == g] > 0).mean()), 2))
    np.savez(P(nm), V=V, T=T, U=U, B=np.array(B2), W=np.array(W2), G=G, CN=CN, K=np.array(KT)); return len(T)

def st_low():   # ігрова сітка, ваги, розгортка -> low.npz (права кисть, рукави R і L, годинник; усе в координатах правої руки)
    import bpy, bmesh
    clear(); d = np.load(P('glove_R.npz')); Vs = smoothhi(d['V'], d['Q'], 14); b = bvh_of(Vs, d['Q']); LH = low_hand(d, b); o = low_obj(LH, 'hand'); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data)
    bad = [len(e.link_faces) for e in bm.edges]; log('кисть', len(LH.V), sum(len(f) - 2 for f in LH.F), 'краї', bad.count(1), 'погані', sum(x > 2 for x in bad), 'об\'єм', round(bm.calc_volume(signed=True) * 1e6)); bm.free()
    LH.F = [list(p.vertices) for p in o.data.polygons]; bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', iterations=60, margin=0.0); bpy.ops.object.mode_set(mode='OBJECT'); me = o.data; uv = np.empty(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    lf = [[(me.loops[l].vertex_index, l) for l in p.loop_indices] for p in me.polygons]; IS = islands(uv, lf); polys = []; V = np.array(LH.V)
    def ar3(f): q = V[[v for v, l in lf[f]]]; return sum(np.linalg.norm(np.cross(q[i] - q[0], q[i + 1] - q[0])) / 2 for i in range(1, len(q) - 1))
    def ar2(f): q = uv[[l for v, l in lf[f]]]; g = np.roll(q, -1, 0); return np.sum(q[:, 0] * g[:, 1] - q[:, 1] * g[:, 0]) / 2
    for fs in IS:
        a3, a2 = sum(map(ar3, fs)), sum(map(ar2, fs)); k = math.sqrt(a3 / abs(a2)); my = np.mean([V[v][1] for f in fs for v, l in lf[f]]); k *= .55 if my < -20 else 1; st = np.array([ar2(f) * k * k / ar3(f) for f in fs]); log('острівець', len(fs), 'мм²', round(a3), 'густина', round(float(np.percentile(st, 3)), 2), round(float(np.percentile(st, 97)), 2)); polys.append([uv[[l for v, l in lf[f]]] * k * A(1, -1) for f in fs])
    sc, pl = pack(polys, TEX, GL_H, 6); log('рукавичка: пікселів на мм', round(sc, 2)); uvp = [None] * len(lf)
    for fs, ps, (th, of) in zip(IS, polys, pl):
        R_ = np.array([[math.cos(th), -math.sin(th)], [math.sin(th), math.cos(th)]])
        for f, q in zip(fs, ps): uvp[f] = q @ R_.T * sc + of
    parts = [(LH, uvp)]; X = {'L': (0, 498), 'R': (504, 904)}
    for s_ in 'RL':
        d = np.load(P('sleeve_%s.npz' % s_)); b = bvh_of(smoothhi(d['V'], d['Q'], 14), d['Q']); L = low_sleeve(d, b, s_); parts.append((L, uv_sleeve(L, X[s_][0] + 3, X[s_][1] - 3, GL_H + 3, TEX - 3))); log('рукав', s_, sum(len(f) - 2 for f in L.F))
    L = low_watch(np.load(P('watch.npz'))); parts.append((L, uv_watch(L, 910, GL_H + 3, 112))); log('годинник', sum(len(f) - 2 for f in L.F)); n = finish(parts, 'low.npz'); d = np.load(P('low.npz')); T, G = d['T'], d['G']; log('трикутників: обидві руки', sum(int((G == g).sum()) * k for g, k in ((0, 2), (1, 1), (2, 1), (3, 1))))

# =====================================================================================================================
#  5. ВИПІКАННЯ: для кожного текселя — точка на ігровій сітці й промінь на високу модель; затінення щілин рахує Cycles у вершинах високої моделі.
# =====================================================================================================================
DIG = ['index', 'middle', 'ring', 'little', 'thumb']   # порядок стовпців W/S/PH
def texels(d, BK):   # растр розгортки: номер пікселя, трикутник, барицентричні (край розширено на піксель)
    U, T = d['U'], d['T']; best = np.full(BK * BK, -9., F32); TI = np.full(BK * BK, -1, np.int32); BC = np.zeros((BK * BK, 3), F32)
    for f in range(len(T)):
        q = U[f] * BK; q = np.stack([q[:, 0], BK - q[:, 1]], 1); x0, y0 = np.maximum(np.floor(q.min(0) - 1.3).astype(int), 0); x1, y1 = np.minimum(np.ceil(q.max(0) + 1.3).astype(int), BK)
        if x1 <= x0 or y1 <= y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); e = q[[1, 2, 0]] - q; ar = e[0, 0] * -e[2, 1] + e[0, 1] * e[2, 0]
        if abs(ar) < 1e-9: continue
        b = np.stack([(e[(k + 1) % 3, 0] * (Y - q[(k + 1) % 3, 1]) - e[(k + 1) % 3, 1] * (X - q[(k + 1) % 3, 0])) / ar for k in range(3)], -1); h = np.stack([b[..., k] * abs(ar) / max(1e-6, math.hypot(*e[(k + 1) % 3])) for k in range(3)], -1).min(-1)
        i = (np.arange(y0, y1)[:, None] * BK + np.arange(x0, x1)[None]).ravel(); h = h.ravel(); m = (h > -1.25) & (np.minimum(h, 0) > np.where(best[i] > 0, 0, best[i])); i = i[m]; best[i] = h[m]; TI[i] = f; c = np.clip(b.reshape(-1, 3)[m], 0, 1); BC[i] = c / c.sum(1, keepdims=True)
    px = np.where(TI >= 0)[0]; return px, TI[px], BC[px]
def look_ns(): ns = {'__name__': 'look'}; exec(compile(open(LOOK, encoding='utf-8').read(), LOOK, 'exec'), ns); return ns   # спільне світло митців br3
def ao_verts(o, dist, samples=96):   # EMIT-випікання вузла AO у колір вершин
    import bpy
    m = bpy.data.materials.new('ao'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.samples = 16; ao.inputs['Distance'].default_value = dist; nt.links.new(ao.outputs['AO'], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs[0]); o.data.materials.clear(); o.data.materials.append(m)
    c = o.data.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT'); o.data.color_attributes.active_color = c; sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = False; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='EMIT', target='VERTEX_COLORS'); a = np.empty(len(o.data.vertices) * 4, F32); c.data.foreach_get('color', a); return a[::4].copy()
def st_ao():   # затінення щілин на високих моделях
    clear(); look_ns()['gpu']()
    for nm, dist in (('glove_R', .010), ('sleeve_R', .022)): d = np.load(P(nm + '.npz')); o = new_mesh(nm, d['V'], d['Q']); a = ao_verts(o, dist); np.save(P('ao_%s.npy' % nm), a); log('AO', nm, np.percentile(a, [1, 10, 50, 90]).round(2)); clear()
    d, w = np.load(P('sleeve_L.npz')), np.load(P('watch.npz')); o = new_mesh('sleeve_L', d['V'], d['Q']); q = new_mesh('watch', w['V'], w['Q'])
    for x, n, dist in ((o, 'sleeve_L', .022), (q, 'watch', .006)): a = ao_verts(x, dist); np.save(P('ao_%s.npy' % n), a); log('AO', n, np.percentile(a, [1, 10, 50, 90]).round(2))
def st_bake():   # low.npz + високі моделі -> bake.npz: піксель, трикутник, барицентричні, грань високої моделі, точка на ній
    from mathutils.bvhtree import BVHTree
    BK = int(opt('bk', 2048)); d = np.load(P('low.npz')); V, T, G, CN = d['V'], d['T'], d['G'], d['CN']; px, ti, bc = texels(d, BK); log('текселів', len(px), 'заповнення', round(len(px) / BK / BK, 3))
    PP = (V[T[ti]] * bc[..., None]).sum(1); NN = unit((CN[ti] * bc[..., None]).sum(1)); fi = np.full(len(px), -1, np.int32); hp = np.zeros((len(px), 3), F32); g = G[ti]
    dig = np.full(len(T), -1); bb, ww = d['B'][T], d['W'][T]   # палець, до якого належить грань
    for j, n in enumerate(DIG): k0 = BONES.index(n + '1'); w = np.where((bb[..., 0] >= k0) & (bb[..., 0] < k0 + 3), ww, 0) + np.where((bb[..., 1] >= k0) & (bb[..., 1] < k0 + 3), 1 - ww, 0); dig[w.mean(1) > .52] = j
    def shoot(sel, bvh, offs, deep, tris_):
        n1 = 0; rc, ne = bvh.ray_cast, bvh.find_nearest; hn = None; bad = []
        for i, p, n in zip(sel.tolist(), PP[sel].tolist(), NN[sel].tolist()):
            ok = False
            for of in offs:
                h = rc((p[0] + n[0] * of, p[1] + n[1] * of, p[2] + n[2] * of), (-n[0], -n[1], -n[2]), of + deep)
                if h[0] is not None and h[1][0] * n[0] + h[1][1] * n[1] + h[1][2] * n[2] > .05: ok = True; break
            if not ok: h = ne(p); n1 += 1
            fi[i] = tris_[h[2]]; hp[i] = h[0]
        return n1
    H = np.load(P('glove_R.npz')); HT = tris(H['Q']); L = H['V'].tolist(); W, S = H['W'], H['S']; j = W.argmax(1); lab = np.where((W[np.arange(len(W)), j] > .5) & (S[np.arange(len(W)), j] > np.where(j == 4, 4, 15)), j, -1); fl = lab[HT[:, 0]]
    for k in range(-1, 5):
        m = np.where((fl == k) | (fl == -1) if k >= 0 else np.ones(len(HT), bool))[0]; b = BVHTree.FromPolygons(L, HT[m].tolist(), all_triangles=True); sel = np.where((g == 0) & (dig[ti] == k))[0]; bad = shoot(sel, b, (4.6, 2.2, .7) if k >= 0 else (5.0, 2.4, .8), 4.5, m); log('кисть', k, len(sel), 'повз', bad)
    for gi, nm, off, deep in ((1, 'sleeve_R', (11, 5, 1.5), 12), (2, 'sleeve_L', (11, 5, 1.5), 12), (3, 'watch', (1.6, .6), 2.5)):
        H = np.load(P(nm + '.npz')); HT = H['Q'] if H['Q'].shape[1] == 3 else tris(H['Q'])
        if gi == 3:
            ny = H['m_nylon'][HT[:, 0]] > .5; bad = 0
            for m, sel in ((np.where(ny)[0], np.where((g == 3) & (d['K'][ti] == 2))[0]), (np.where(~ny)[0], np.where((g == 3) & (d['K'][ti] != 2))[0])): b = BVHTree.FromPolygons(H['V'].tolist(), HT[m].tolist(), all_triangles=True); bad += shoot(sel, b, off, deep, m)
            log(nm, 'повз', bad); continue
        sel = np.where(g == gi)[0]; inner = (NN[sel] * (PP[sel] * A(1, 0, 1))).sum(1) < 0; ot = H['t'][HT].max(1) > -.4; bad = 0      # зовнішній бік бачить лише верхній шар, підгин манжети — лише нижній
        for m, q, of, dp in ((np.where(ot)[0], sel[~inner], off, deep), (np.where(H['t'][HT].min(1) < .6)[0], sel[inner], (1.2, .4), 2)): b = BVHTree.FromPolygons(H['V'].tolist(), HT[m].tolist(), all_triangles=True); bad += shoot(q, b, of, dp, m)
        log(nm, len(sel), 'повз', bad)
    np.savez(P('bake.npz'), BK=BK, px=px, ti=ti, bc=bc, fi=fi, hp=hp); log('випечено')

# =====================================================================================================================
#  6. ФАРБИ: колір, жорсткість, нормалі, затінення. Базис дотичних — той самий, що three.js будує з похідних (T = grad u, B = grad v, спільний масштаб).
# =====================================================================================================================
def vgrad(V, T, N, f):   # градієнт поля у вершинах
    a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]; n = np.cross(b - a, c - a); q = np.maximum((n * n).sum(1), 1e-12)[:, None]; g = (f[T[:, 0]][:, None] * np.cross(n, c - b) + f[T[:, 1]][:, None] * np.cross(n, a - c) + f[T[:, 2]][:, None] * np.cross(n, b - a)) / q; o = np.zeros_like(V)
    for k in range(3):
        for j in range(3): o[:, j] += np.bincount(T[:, k], g[:, j], len(V))
    return o - N * (o * N).sum(1)[:, None]
class HM:   # висока модель + вибірка її полів у точках влучання
    def __init__(s, nm, fi, hp, zone):
        d = np.load(P(nm + '.npz')); s.d = d; s.V = d['V'].astype(float); s.T = tris(d['Q']) if d['Q'].shape[1] == 4 else d['Q']; T = s.T[fi]; a, b, c = s.V[T[:, 0]], s.V[T[:, 1]], s.V[T[:, 2]]; n = np.cross(b - a, c - a); q = np.maximum((n * n).sum(1), 1e-12); w1 = (np.cross(hp - a, c - a) * n).sum(1) / q; w2 = (np.cross(b - a, hp - a) * n).sum(1) / q; w = np.clip(np.stack([1 - w1 - w2, w1, w2], 1), 0, 1); s.w = w / w.sum(1, keepdims=True); s.t = T
        s.N = vnormals(s.V, s.T); s.La = Lap(uedges(s.T), len(s.V)); s.ao = np.load(P('ao_%s.npy' % nm)); s.nv = s.t[np.arange(len(T)), s.w.argmax(1)]
    def __call__(s, f): f = s.d[f] if isinstance(f, str) else f; f = f.astype(float); return (f[s.t] * (s.w if f.ndim == 1 else s.w[..., None])).sum(1)
    def ridge(s, it): return ((s.V - smooth(s.V, s.La, it, .5)) * s.N).sum(1)      # >0 — гребінь, <0 — западина, мм
    def along(s, f):   # координата вздовж шва (вісь, до якої дотична найближча) — для пунктиру ниток
        g = np.cross(s.N, vgrad(s.V, s.T, s.N, s.d[f].astype(float))); return s.d['V0' if 'V0' in s.d else 'V'][s.nv, np.abs(g[s.nv]).argmax(1)]
def st_paint():
    b, l = np.load(P('bake.npz')), np.load(P('low.npz')); BK = int(b['BK']); px, ti, bc, fi, hp = b['px'], b['ti'], b['bc'], b['fi'], b['hp'].astype(float); V, T, U, CN, G = l['V'], l['T'], l['U'], l['CN'], l['G'][b['ti']]; n = len(px); g = lambda d, w: np.exp(-(d / w) ** 2)
    P3 = V[T]; q0, q1 = P3[:, 1] - P3[:, 0], P3[:, 2] - P3[:, 0]; s0, s1 = U[:, 1] - U[:, 0], U[:, 2] - U[:, 0]; dens = np.sqrt(np.abs(s0[:, 0] * s1[:, 1] - s0[:, 1] * s1[:, 0]) * BK * BK / np.maximum(np.linalg.norm(np.cross(q0, q1), axis=1), 1e-9))[ti]
    NN = unit((CN[ti] * bc[..., None]).sum(1)); a1, a0 = np.cross(q1[ti], NN), np.cross(NN, q0[ti]); Tu = a1 * s0[ti, :1] + a0 * s1[ti, :1]; Bv = a1 * s0[ti, 1:] + a0 * s1[ti, 1:]; k = 1 / np.sqrt(np.maximum((Tu ** 2).sum(1), (Bv ** 2).sum(1)))[:, None]; Tu, Bv = Tu * k, Bv * k; log('базис')
    col, rgh, hm, ao, nob = np.zeros((n, 3)), np.zeros(n), np.zeros(n), np.ones(n), np.zeros((n, 3)); C = lambda c: np.array(c, float); lay = lambda base, c, m: base + (np.asarray(c) - base) * np.clip(m, 0, 1)[:, None]
    def thread(d, c, t, per=2.9, w=.36):   # нитка: пунктир уздовж шва і ямки проколів
        f = np.abs((t / per) % 1 - .5) * 2; on = sstep(.86, .66, f); ln = g(d - c, w); return ln * on, ln * (1 - on)
    # ---- рукавичка
    m = G == 0; H = HM('glove_R', fi[m], hp[m], 0); q = H('V0'); N = unit(H(H.N)); nob[m] = N; ao[m] = H(H.ao); r1, r2 = H(H.ridge(6)), H(H.ridge(40)); mk = {k: np.clip(H('m_' + k), 0, 1) for k in ('leather', 'web', 'heel', 'kn', 'flange', 'fp', 'strap', 'tab', 'tpr', 'skin', 'hem')}; F, W, S = H('F'), H('W'), H('S'); log('рукавичка: поля')
    n1, n2, n3, n4 = noise(q, .035, 3), noise(q, .11, 4), noise(q, .45, 5), noise(q, 1.15, 6); fb = np.clip(1 - mk['leather'], 0, 1); crease = np.clip(-r1 / .18, 0, 1) * .6 + np.clip(-r2 / .8, 0, 1) * .6; high = np.clip(r1 / .16, 0, 1) * .5 + np.clip(r2 / .7, 0, 1) * .5
    c = np.tile(C((.080, .073, .056)), (len(q), 1)); ro = np.full(len(q), .90); h = np.zeros(len(q)); ax_ = np.abs(N); w3 = ax_ ** 4 / (ax_ ** 4).sum(1, keepdims=True); mesh = sum(w3[:, k] * np.sin((q[:, a_] * .8 + q[:, b_] * .6) / 1.9 * 2 * math.pi) * np.sin((q[:, a_] * .6 - q[:, b_] * .8) / 1.9 * 2 * math.pi) for k, a_, b_ in ((0, 1, 2), (1, 0, 2), (2, 0, 1)))      # дрібна сітка тканини з трьох боків, щоб і на ребрі великого пальця не було гладкої «гуми»
    tw = (mesh * 1.25 + n4 * .8) * (1 - np.maximum(mk['kn'], mk['fp'])) * (1 - mk['strap']); h += fb * .026 * tw; c *= (1 + fb * (.05 * tw + .06 * n3 + .13 * n2 + .17 * n1))[:, None]
    cufz = sstep(-5.0, -6.2, q[:, 1]) * (1 - mk['strap']) * (1 - mk['tab']) * (1 - mk['hem']) * (1 - mk['skin']); rib = np.sin(np.arctan2(q[:, 2], q[:, 0]) * 30 + .4 * n2); c = lay(c, C((.036, .034, .029)) * (1 + .16 * rib + .10 * n4)[:, None], cufz); h += cufz * .06 * rib      # темніша еластична манжета
    lth = np.maximum.reduce([mk['leather'], mk['web'], mk['heel']]); c = lay(c, (.152, .106, .066), mk['leather']); c = lay(c, (.078, .058, .040), mk['web']); c = lay(c, (.084, .063, .043), mk['heel']); gr = np.exp(-np.abs(n3) / .10) + .7 * np.exp(-np.abs(noise(q, .8, 8)) / .13); h -= lth * .040 * gr; c *= (1 - .17 * lth * np.minimum(gr, 1.2) + lth * (.07 * n4 + .10 * n2 + .09 * n1))[:, None]; ro = mix(ro, .62 + .06 * n3, lth); c = lay(c, C((.036, .034, .029)) * (1 + .16 * rib + .10 * n4)[:, None], cufz); ro = mix(ro, .90, cufz)
    tip = np.max([sstep(D.S - 20, D.S - 9, S[:, i]) * (W[:, i] > .5) for i, D in enumerate(DIGITS)], 0); pal = sstep(.15, -.5, N[:, 2]); touch = lth * np.clip(tip * .9 + .55 * pal * sstep(-.1, .55, n1 + .5 * n2 + .25) + .5 * mk['web'] + .35 * mk['heel'], 0, 1) * (.55 + .45 * high); c *= (1 - .42 * touch)[:, None]; ro -= .18 * touch   # затерте й засмальцьоване
    c = lay(c, (.021, .021, .021), mk['kn']); c = lay(c, (.021, .021, .021), mk['fp']); rb = np.maximum(mk['kn'], mk['fp']); ro = mix(ro, .46 + .06 * n3, rb); h += rb * .02 * n4; c = lay(c, (.038, .035, .029), mk['flange']); ro = mix(ro, .8, mk['flange'])
    c = lay(c, (.030, .029, .026), mk['strap']); c = lay(c, (.026, .025, .023), mk['tab']); wv = np.sin(q[:, 1] / 1.45 * 2 * math.pi) * (.6 + .4 * np.sin(H('o_th') * 33 / 1.6 * 2 * math.pi)); st = np.maximum(mk['strap'], mk['tab']) * (1 - mk['tpr']); h += st * .05 * wv; c *= (1 + st * .14 * wv)[:, None]; ro = mix(ro, .82, st); c = lay(c, (.028, .028, .028), mk['tpr']); ro = mix(ro, .5, mk['tpr']); c = lay(c, (.032, .030, .026), mk['hem'])
    sk = mk['skin']; ao[m] = np.maximum(ao[m], .88 * sk); c = lay(c, C((.43, .295, .222)) * (1 + .10 * n2 + .07 * n3)[:, None] * (1 + np.outer(np.clip(n1, -1, 1), (.02, -.05, -.06))), sk); ro = mix(ro, .52, sk); h += sk * .03 * (n4 - np.exp(-np.abs(n3) / .08))
    for f, cc, wm in (('F', 1.7, fb * 0 + 1), ('o_web', -1.6, None), ('o_heel', -1.5, None), ('o_kn', 2.0, None), ('o_strap', -1.9, 1 - mk['tab']), ('o_tab', -1.8, None), ('o_hem', 1.6, None), ('cuff', 0., None), ('cuff', 2.6, None)):   # строчки
        d = q[:, 1] + 3.4 if f == 'cuff' else H(f); wm = 1 if wm is None else wm; wm = wm * (1 - rb) * (1 - st * (f in ('F', 'o_web', 'o_heel'))) * ((q[:, 1] > -10) if f == 'F' else 1) * (1 - (mk['web'] + mk['heel']) * (f == 'F')); a_, b_ = thread(d, cc, np.arctan2(q[:, 2], q[:, 0]) * 27 if f == 'cuff' else H.along(f)); a_, b_ = a_ * wm, b_ * wm; h += .16 * a_ - .14 * b_; thc = C((.205, .165, .110)) if f in ('F', 'o_web', 'o_heel', 'o_kn') else C((.075, .068, .054)); c = lay(c, thc * (1 + .15 * n4)[:, None], a_ * .9); c *= (1 - .30 * b_)[:, None]
    dirt = np.clip(crease * (.75 + .35 * n2) * (1 - .55 * sstep(34, 14, q[:, 1])) + (1 - ao[m]) * .8 + .25 * sstep(.1, .7, n1) * lth, 0, 1) * (1 - rb) * (1 - sk * .7); c = lay(c, C((.040, .031, .022)), np.clip(dirt + .30 * sstep(.05, .75, n2 + .8 * n1) * (1 - sk) * (1 - rb), 0, 1) * .55); dust = np.clip(rb * (.10 + .55 * np.clip(-r1 / .15, 0, 1) + .35 * sstep(0, .6, n1 + .5 * n2)) + .16 * sstep(.05, .6, n2 + .6 * n1) * (1 - sk), 0, .75); c = lay(c, (.205, .165, .115), dust * .42); ro = mix(ro, .93, dust * .6)
    c = lay(c, c * 1.38 + .008, high * fb * .55 * (1 - rb) * (1 - sk)); c = lay(c, (.070, .068, .064), rb * np.clip(r1 / .12, 0, 1) * .5); col[m], rgh[m], hm[m] = c, ro, h; log('рукавичка')
    # ---- рукави
    for gi, nm, cu in ((1, 'sleeve_R', SLV['R']['cuff']), (2, 'sleeve_L', SLV['L']['cuff'])):
        m = G == gi; H = HM(nm, fi[m], hp[m], gi)
        if gi == 2: nr = sstep(30, 15, np.abs(H.V[:, 1] - WY)); H.ao = mix(H.ao, .42 + .58 * smooth(H.ao[:, None], H.La, 40, .5)[:, 0], nr)      # тінь під ремінцем — м'яка, без рваного краю
        q = H('V0'); N = unit(H(H.N)); nob[m] = N; ao[m] = H(H.ao); r1, r2 = H(H.ridge(5)), H(H.ridge(80)); t = H('t'); nv = H.nv; th = H.d['th'][nv]; th = np.arctan2(H(np.sin(H.d['th'])), H(np.cos(H.d['th']))); a, tab, cuff, tm = H('a'), H('tab'), H('m_cuff'), H('m_tabs'); far = np.abs(H.d['a'][nv]) > 100; a = np.where(far, 100, a)
        n1, n2, n3, n4 = noise(q, .016, 21), noise(q, .06, 22), noise(q, .42, 23), noise(q, 1.0, 24); crease = np.clip(-r1 / .22, 0, 1) * .4 + np.clip(-r2 / 2.6, 0, 1) * .75; high = np.clip(r1 / .2, 0, 1) * .4 + np.clip(r2 / 2.4, 0, 1) * .7
        c = np.tile(C((.092, .094, .058)), (len(q), 1)); u = th / (2 * math.pi); p1, p2 = np.abs((u * 56) % 1 - .5) * 2, np.abs((t / 5.2) % 1 - .5) * 2; rip = np.maximum(sstep(.84, .97, p1), sstep(.84, .97, p2)) * (1 - tm); qa = q * np.array([1, 2.3, 1]) + np.stack([n2, n1, -n2], 1) * 5; wr = np.maximum(np.exp(-(noise(qa, .055, 25) / .075) ** 2), .75 * np.exp(-(noise(qa, .115, 26) / .085) ** 2)) * np.clip(.35 + .9 * crease + .5 * n2, .1, 1) * (1 - .8 * tm) * (1 - .55 * cuff)      # дрібні гострі заломи впоперек руки: без них сукно читається як гума
        h = .075 * rip + .05 * n4 + .03 * n3 - .30 * wr; c *= (1 + .16 * rip + .10 * n4 + .09 * n3 + .11 * n2 + .13 * n1 - .20 * wr)[:, None]; ro = np.full(len(q), .90); c *= (1 - .34 * np.clip(-r2 / 1.7, 0, 1) - .16 * np.clip(-r1 / .16, 0, 1))[:, None]      # западини складок темніші й без косого сонця: інакше рукав в анфас — гладка труба
        fresh = np.maximum(cuff * .5, tm); c = lay(c, c * .90, fresh); L = [(t, 3.6 + dd, t < cu) for dd in (0,)] + [(t, cu - 3.5, t < cu + 2), (t, cu - 9, t < cu)] + [(np.abs(a), 2.6, t > cu)] + [(tab, -2.0, tm > .2)]
        for d, cc, wm in L:
            tcoord = th * 46 if d is t else t if d is not tab else np.where(np.abs(H('at')) > 25, t, th * 44); a_, b_ = thread(d, cc, tcoord, 3.2, .42); a_, b_ = a_ * wm, b_ * wm; h += .15 * a_ - .16 * b_; c = lay(c, C((.165, .163, .110)) * (1 + .12 * n4)[:, None], a_ * .85); c *= (1 - .45 * b_)[:, None]
        edge = g(t - .3, 1.6) + .5 * g(t - cu, 1.0) + .5 * g(np.abs(a) - 4.2, .8) * (t > cu) + .6 * g(tab + .3, .8) * (t < cu + 4); c = lay(c, C((.215, .210, .150)), np.clip(edge * (.35 + .4 * n2 + .2 * n3), 0, .6)); c = lay(c, c * 1.40 + .005, high * np.clip(.38 + .55 * n2 + .35 * n3, 0, .8)); und = sstep(.0, -.7, np.cos(th)); el = np.exp(-((q[:, 1] - ELB) / 48) ** 2)
        dirt = np.clip(crease * .7 + (1 - ao[m]) * .55 + und * el * sstep(-.35, .5, n1 + .5 * n2) * .75 + .45 * g(t - 1, 5) * (.6 + .6 * n2) + .30 * sstep(.15, .7, n1 + .35 * n2), 0, 1); c = lay(c, C((.052, .043, .029)), dirt * .72); dust = .20 * sstep(.05, .6, n2 + .7 * n1 - .15); c = lay(c, (.24, .205, .15), dust * .5); inn = sstep(.0, -1.2, t); c *= (1 - .45 * inn)[:, None]; ro -= .05 * high; col[m], rgh[m], hm[m] = c, ro, h; log(nm)
    # ---- годинник: темний корпус, циферблат із позначками без літер і цифр
    m = G == 3; H = HM('watch', fi[m], hp[m], 3); q = hp[m]; N = unit(H(H.N)); nob[m] = N; ao[m] = np.clip(H(H.ao) * .8 + .2, 0, 1); r1 = H(H.ridge(3)); ny, stl, gl = H('m_nylon'), H('m_steel'), H('m_glass'); O, TM = H.d['O'], H.d['T']; lo = (q - O) @ TM; n2, n4 = noise(q, .25, 31), noise(q, 1.1, 32); X, Y = lo[:, 0], lo[:, 1]; r = np.hypot(X, Y); al = np.arctan2(Y, X)
    c = np.tile(C((.026, .0265, .027)), (len(q), 1)) * (1 + .15 * n2)[:, None]; ro = .40 + .08 * n2; h = .012 * n4; c = lay(c, (.070, .071, .073), stl); c = lay(c, (.24, .235, .225), stl * np.clip(r1 / .16 - .2, 0, 1) * .8 * sstep(-.3, .5, n2 + .1)); aw = np.arctan2(q[:, 0], q[:, 2] + 1) * 34; wv = np.sin(aw / 1.5 * 2 * math.pi) * np.sin(q[:, 1] / 1.5 * 2 * math.pi); c = lay(c, C((.052, .054, .042)) * (1 + .3 * wv + .1 * n4)[:, None], ny); ro = mix(ro, .85, ny); h += ny * .06 * wv; a_, _ = thread(np.abs(q[:, 1] - WY), 7.8, aw, 2.6, .4); c = lay(c, (.10, .10, .08), ny * a_)
    dl = np.tile(C((.010, .0105, .012)), (len(q), 1)) * (1 + .25 * np.cos(al * 2 + .6))[:, None]; lume = C((.50, .53, .40)); aa = lambda d: sstep(.16, -.16, d); da = lambda k, nn: np.abs((al / (2 * math.pi) * nn + .5) % 1 - .5) * 2 * math.pi / nn * r
    dl = lay(dl, (.30, .30, .29), aa(np.maximum(da(0, 60) - .13, np.abs(r - 15.4) - .75))); dl = lay(dl, lume, aa(np.maximum(da(0, 12) - .62, np.abs(r - 13.2) - 1.35))); dl = lay(dl, lume, aa(np.maximum(np.abs(np.abs(Y) - 1.15) - .62, np.abs(X - 13.0) - 1.9)) * (X > 0)); dl = lay(dl, (.12, .12, .12), aa(np.abs(r - 16.3) - .22))
    def hand(ang, L0, L1, w0, w1, cc): u, v = X * math.cos(ang) + Y * math.sin(ang), -X * math.sin(ang) + Y * math.cos(ang); w = mix(w0, w1, np.clip((u - L0) / (L1 - L0), 0, 1)); return aa(np.maximum(np.abs(v) - w, np.maximum(L0 - u, u - L1))), cc
    for ang, L0, L1, w0, w1, cc in ((rad(304.5), -2.5, 8.6, .75, 1.0, (.42, .42, .41)), (rad(304.5), 2.8, 7.9, .45, .62, lume), (rad(54), -3, 13.0, .62, .72, (.42, .42, .41)), (rad(54), 3.0, 12.2, .30, .42, lume), (rad(198), -4, 13.8, .17, .13, (.50, .13, .03))): am, cc = hand(ang, L0, L1, w0, w1, cc); sh, _ = hand(ang, L0, L1, w0 + .5, w1 + .5, cc); dl *= (1 - .35 * sh * (1 - am))[:, None]; dl = lay(dl, cc, am)
    dl = lay(dl, (.38, .38, .37), aa(r - 1.0)); c = lay(c, dl, gl); ro = mix(ro, .10, gl); h *= 1 - gl; c = lay(c, lume, aa(np.maximum(np.abs(Y) - 1.0 * np.clip((r - 17.2) / 2, 0, 1) - .1, np.abs(r - 18.9) - .9)) * (X > 0) * stl * (r < 20)); ao[m] = np.where(gl > .5, 1, np.where(ny > .5, .72 + .28 * ao[m], ao[m]))
    pl = (P3[ti[m]] * bc[m][..., None]).sum(1); q0_ = strap_pt(H.d['R'], np.array([2.95]), 2.9)[0]; Mq = rotv((0, 1, 0), 2.95); u, v, z = ((pl - A(q0_[0], WY, q0_[1])) @ Mq).T; bx = (l['K'][ti[m]] == 4)      # пряжка: промені випікання чіпляли стрічку під нею, тож рамку, язичок і отвір малюємо точно
    ba, bb, bp = np.abs(u) - 5.35, np.abs(v) - 11.5, np.abs(v); ia, ib, ip = aa(np.abs(ba) - 1.35), aa(np.abs(bb) - 1.3), aa(bp - .95) * (u < 5.5); fr = np.clip(np.maximum.reduce([ia, ib, ip]), 0, 1); top_ = bx; sl = np.stack([np.where(ia >= np.maximum(ib, ip), np.clip(ba / 1.35, -1, 1) ** 3 * np.sign(u), 0), np.where(ia >= np.maximum(ib, ip), 0, np.where(ib >= ip, np.clip(bb / 1.3, -1, 1) ** 3 * np.sign(v), np.clip(v / .95, -1, 1) ** 3))], 1) * .75
    ln_ = unit(np.stack([sl[:, 0] * fr, sl[:, 1] * fr, np.ones(len(u))], 1)) @ Mq.T; pln = (l['K'][ti[m]] == 3); nob[m] = np.where(top_[:, None], ln_, np.where(pln[:, None], NN[m], nob[m]))      # решта сталі ділить один клаптик аркуша: рівні грані без чужих тіней
    din = np.minimum(np.minimum(4.0 - np.abs(u), 10.2 - np.abs(v)), np.abs(v) - .95); hol = C((.098, .100, .070)) * (.62 + .22 * np.sin(u / .75 * math.pi) * np.sin(v / .75 * math.pi))[:, None]
    stc = C((.085, .086, .088)) * (1 + .18 * n2 + .10 * n4)[:, None]; stc = lay(stc, (.26, .25, .235), np.clip(np.abs(sl).max(1) / .75 - .45, 0, 1) * sstep(-.35, .4, n2 + .3 * n4) * .9); bc_ = np.where(top_[:, None], hol * (1 - fr)[:, None] + stc * fr[:, None], stc); c = np.where(bx[:, None], bc_, c); ro = np.where(bx, np.where(top_, mix(.85, .42, fr), .45), ro); h = np.where(bx, .008 * n4, h); ao[m] = np.where(bx, mix(.38 + .45 * np.clip(din / 2.5, 0, 1), 1, fr), np.where(pln, .85, ao[m])); c = np.where(pln[:, None], stc, c); ro = np.where(pln, .45, ro); h = np.where(pln, 0, h); col[m], rgh[m], hm[m] = c, ro, h; log('годинник')
    # ---- нормалі: обернений базис + похідні дрібного рельєфу
    M = np.stack([Tu, Bv, NN], 2); c3 = np.linalg.solve(M, nob[..., None])[..., 0]; c3[:, 2] = np.maximum(c3[:, 2], .12 * np.linalg.norm(c3, axis=1)); HI = np.full(BK * BK, np.nan); HI[px] = hm; HI = HI.reshape(BK, BK); gx = np.nan_to_num((np.roll(HI, -1, 1) - np.roll(HI, 1, 1)) / 2).ravel()[px]; gy = np.nan_to_num((np.roll(HI, 1, 0) - np.roll(HI, -1, 0)) / 2).ravel()[px]
    pn = c3[:, :2] / c3[:, 2:] - np.stack([gx, gy], 1) * dens[:, None]; nt = unit(np.concatenate([pn, np.ones((n, 1))], 1)); log('нормалі')
    def img(v): I = np.zeros((BK * BK, v.shape[1]), F32); I[px] = v; return I.reshape(BK, BK, -1)
    sz = int(opt('size', TEX)); f = BK // sz; W_ = img(np.ones((n, 1))); down = lambda I: I.reshape(sz, f, sz, f, -1).sum((1, 3)); w = down(W_); av = lambda v: down(img(v)) / np.maximum(w, 1); C1, N1, R1 = av(np.clip(col, 0, 1)), av(nt), av(np.stack([rgh, ao], 1)); ln = np.linalg.norm(N1, axis=2); R1[..., 0] = np.sqrt(np.clip(R1[..., 0], .04, 1) ** 2 + .5 * np.clip(1 - ln, 0, .4)); N1 = N1 / np.maximum(ln, 1e-6)[..., None]
    AR = np.concatenate([C1, N1, R1], 2); ok = w[..., 0] > 0; full = ok.copy()
    for _ in range(14):   # поля навколо острівців
        s_, c_ = np.zeros_like(AR), np.zeros(ok.shape)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)): s_ += np.roll(AR * ok[..., None], (dy, dx), (0, 1)); c_ += np.roll(ok, (dy, dx), (0, 1))
        new = ~ok & (c_ > 0); AR[new] = s_[new] / c_[new][:, None]; ok |= new
    AR[~ok] = np.r_[AR[full][:, :3].mean(0), 0, 0, 1, .8, 1]; np.savez(P('tex.npz'), a=AR.astype(np.float16), full=full); cs = lin2srgb(np.clip(AR[..., :3], 0, 1)); nr = unit(AR[..., 3:6]) * .5 + .5; png(P('arms_col.png'), cs); png(P('arms_nrm.png'), nr); png(P('arms_orm.png'), np.stack([AR[..., 7], np.clip(AR[..., 6], 0, 1), np.zeros((sz, sz))], 2)); log('записано arms_col/nrm/orm.png')

# =====================================================================================================================
#  ЗНІМКИ
# =====================================================================================================================
def new_mesh(name, V, Q, k=.001, smoothf=True):
    import bpy
    me = bpy.data.meshes.new(name); Q = np.asarray(Q, np.int32); me.vertices.add(len(V)); me.vertices.foreach_set('co', (np.asarray(V) * k).astype(F32).ravel()); me.loops.add(Q.size); me.loops.foreach_set('vertex_index', Q.ravel()); me.polygons.add(len(Q)); me.polygons.foreach_set('loop_start', np.arange(0, Q.size, Q.shape[1], dtype=np.int32)); me.update(calc_edges=True)
    if smoothf: me.polygons.foreach_set('use_smooth', np.ones(len(Q), bool)); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o
def clear():
    import bpy
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
LOOK = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art/look.py'
VIEWS = {'dorsal': ((-.02, .07, .52), (-.02, .07, 0), 'Y'), 'palmar': ((-.02, .07, -.55), (-.02, .07, 0), 'Y'), 'thumb': ((-.50, .06, .05), (0, .07, -.02), 'Y'), 'ulnar': ((.50, .08, .02), (0, .07, -.02), 'Y'), 'q1': ((-.30, .33, .30), (-.01, .08, -.01), 'Y'), 'q2': ((-.26, .22, -.36), (-.015, .075, -.02), 'Y'), 'front': ((-.05, .52, .02), (-.02, .07, -.02), 'Y'), 'q3': ((.26, -.18, .34), (0, .06, -.01), 'Y'), 'sD': ((.08, -.16, .8), (.08, -.16, 0), 'Y'), 'sP': ((.08, -.16, -.8), (.08, -.16, 0), 'Y'), 'tw1': ((-.17, .20, .13), (-.040, .080, -.015), 'Y'), 'wC': ((-.09, .02, .13), (-.004, -.050, .024), 'Z'), 'wS': ((.02, -.05, -.17), (0, -.052, -.02), 'Y'), 'wT': ((-.02, -.02, .30), (-.004, -.051, .03), 'Y'), 'wQ': ((-.16, .10, .20), (-.004, -.048, .025), 'Z'), 'wB': ((.10, .05, -.24), (0, -.05, -.02), 'Y'), 'sT': ((-.6, -.16, .42), (.08, -.16, 0), 'Y'), 'sQ': ((-.35, -.02, .55), (.08, -.17, 0), 'Y'), 'aD': ((-.01, -.06, .75), (-.01, -.06, 0), 'Y'), 'aP': ((-.01, -.06, -.75), (-.01, -.06, 0), 'Y'), 'aR': ((-.75, -.06, .05), (0, -.06, 0), 'Z'), 'aU': ((.75, -.06, .05), (0, -.06, 0), 'Z')}
def render_views(names, out, fov=30, res=(640, 640), light='studio', samples=48):
    import bpy
    g = {}; exec(open(LOOK, encoding='utf-8').read(), g); g[light](); bpy.context.scene.cycles.samples = samples; fs = []
    for n in names:
        loc, tg, up = VIEWS[n] if isinstance(n, str) else n; f = P('_v_%d.png' % len(fs)); g['shot'](f, loc, tg, fov, res, up); fs.append(f)
    montage(fs, out)
def loadpx(f):
    import bpy
    im = bpy.data.images.load(f, check_existing=False); w, h = im.size; a = np.empty(w * h * 4, F32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[::-1, :, :3]
def montage(fs, out, cols=None):
    ims = [loadpx(f) for f in fs]; cols = cols or (4 if len(ims) > 6 else 3 if len(ims) > 4 else 2 if len(ims) > 1 else 1); h, w = ims[0].shape[:2]; rows = -(-len(ims) // cols); M = np.zeros((rows * h, cols * w, 3), F32)
    for i, m in enumerate(ims): r, c = divmod(i, cols); M[r * h:(r + 1) * h, c * w:(c + 1) * w] = m
    png(out, M)
def clay(o, col=(.42, .40, .38), rough=.6):
    import bpy
    m = bpy.data.materials.new('clay'); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; o.data.materials.append(m); return m
COL = {'fabric': (.20, .155, .105), 'leather': (.27, .20, .13), 'web': (.21, .15, .095), 'heel': (.23, .17, .11), 'kn': (.06, .055, .05), 'flange': (.16, .125, .085), 'fp': (.065, .06, .055), 'strap': (.10, .085, .065), 'tab': (.09, .078, .06), 'tpr': (.05, .05, .05), 'hem': (.09, .078, .06), 'skin': (.50, .32, .24), 'cloth': (.150, .152, .105), 'cuff': (.140, .142, .098), 'tabs': (.13, .132, .09), 'nylon': (.055, .058, .05), 'steel': (.16, .16, .165), 'glass': (.02, .021, .023)}
def vcol(d):
    c = np.tile(np.array(COL['cloth' if 'seam' in d else 'fabric']), (len(d['V']), 1))
    for k in ('nylon', 'steel', 'glass', 'cuff', 'tabs', 'leather', 'web', 'heel', 'flange', 'kn', 'fp', 'strap', 'tab', 'tpr', 'hem', 'skin'):
        if 'm_' + k in d: w = d['m_' + k][:, None]; c = c * (1 - w) + w * np.array(COL[k])
    return c
def st_view():
    import bpy
    clear()
    for i, f in enumerate(ARGS[1].split(',')):
      d = np.load(f); o = new_mesh('h', d['V'] + A(float(opt('dx', 0)) * i, 0, 0), d['Q']); m = clay(o)
      if '--col' in ARGS:
        a = o.data.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate([vcol(d), np.ones((len(d['V']), 1))], 1).astype(F32).ravel()); nt = m.node_tree; n = nt.nodes.new('ShaderNodeVertexColor'); n.layer_name = 'c'; b = next(k for k in nt.nodes if k.type == 'BSDF_PRINCIPLED'); nt.links.new(n.outputs[0], b.inputs['Base Color'])
    v = opt('v'); render_views(v.split(',') if v else list(VIEWS), ARGS[2], fov=float(opt('fov', 30)), res=(int(opt('r', 480)),) * 2, light=opt('light', 'studio'))

def low_mesh(name='low', parts=None, mirror=False, nm='low.npz'):   # low.npz -> об'єкт Blender з uv
    import bpy
    d = np.load(P(nm)); V, T, U, G = d['V'], d['T'], d['U'], d['G']; m = np.ones(len(T), bool) if parts is None else np.isin(G, parts); T, U = T[m], U[m]; k, i = np.unique(T, return_inverse=True); T = i.reshape(-1, 3); X = V[k] * .001
    if mirror: X = X * A(-1, 1, 1); T, U = T[:, ::-1], U[:, ::-1]
    me = bpy.data.meshes.new(name); me.from_pydata(X.tolist(), [], T.tolist()); me.update(); l = me.uv_layers.new(name='UV'); l.data.foreach_set('uv', U.reshape(-1)); me.polygons.foreach_set('use_smooth', [True] * len(T)); N_ = d['CN'][m] * (A(-1, 1, 1) if mirror else 1); me.normals_split_custom_set((N_[:, ::-1] if mirror else N_).reshape(-1, 3).tolist()); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o['src'] = k.tolist(); return o
def arm_mat(pref='arms', sfx=''):   # матеріал із готових текстур
    import bpy
    m = bpy.data.materials.new('arms'); m.use_nodes = True; nt = m.node_tree; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); N = nt.nodes.new; L = nt.links.new
    def im(n, lin): t = N('ShaderNodeTexImage'); t.image = bpy.data.images.load(P(n)); t.image.colorspace_settings.name = 'Non-Color' if lin else 'sRGB'; t.interpolation = 'Cubic'; return t
    c, r, n = im('%s_col%s.png' % (pref, sfx), 0), im('%s_orm%s.png' % (pref, sfx), 1), im('%s_nrm%s.png' % (pref, sfx), 1); sp = N('ShaderNodeSeparateColor'); L(r.outputs[0], sp.inputs[0]); mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = .75; L(c.outputs[0], mx.inputs[6]); L(sp.outputs[0], mx.inputs[7]); L(mx.outputs[2], bs.inputs['Base Color']); L(sp.outputs[1], bs.inputs['Roughness']); nm = N('ShaderNodeNormalMap'); L(n.outputs[0], nm.inputs['Color']); L(nm.outputs[0], bs.inputs['Normal'])
    k = 'Specular IOR Level'; (k in bs.inputs) and setattr(bs.inputs[k], 'default_value', .35); return m
def st_viewtex():   # ігрова модель із текстурами: --parts, --light studio|game, --v, --cmp (поруч висока модель)
    clear(); parts = [int(x) for x in opt('parts', '0,2,3').split(',')]; o = low_mesh('low', parts); o.data.materials.append(arm_mat()); render_views(opt('v', 'q1,wQ,palmar,q2').split(','), ARGS[1], fov=float(opt('fov', 24)), res=(int(opt('r', 800)),) * 2, light=opt('light', 'studio'), samples=int(opt('s', 48)))
def st_viewlow():   # ігрова сітка: --mode wire|uv
    import bpy
    clear(); parts = [int(x) for x in opt('parts', '0').split(',')]; o = low_mesh('low', parts); mode = opt('mode', 'wire')
    if mode == 'wire': clay(o, (.5, .48, .45)); q = o.copy(); q.data = o.data.copy(); bpy.context.collection.objects.link(q); q.data.materials.clear(); clay(q, (.01, .02, .05)); m = q.modifiers.new('w', 'WIREFRAME'); m.thickness = .0004; m.use_even_offset = False; m.offset = 1
    else:
        m = bpy.data.materials.new('uv'); m.use_nodes = True; nt = m.node_tree; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); im = bpy.data.images.new('grid', 1024, 1024); im.generated_type = 'COLOR_GRID'; tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = im; mp = nt.nodes.new('ShaderNodeMapping'); uvn = nt.nodes.new('ShaderNodeUVMap'); mp.inputs['Scale'].default_value = (4, 4, 4); nt.links.new(uvn.outputs[0], mp.inputs[0]); nt.links.new(mp.outputs[0], tx.inputs[0]); nt.links.new(tx.outputs[0], bs.inputs['Base Color']); bs.inputs['Roughness'].default_value = .7; o.data.materials.append(m)
    render_views(opt('v', 'dorsal,palmar,q1,q2').split(','), ARGS[1], fov=float(opt('fov', 24)), res=(int(opt('r', 700)),) * 2, samples=24)
def st_uvpng():   # аркуш розгортки
    d = np.load(P('low.npz')); im = np.full((TEX, TEX, 3), .12)
    for t, g in zip(d['U'], d['G']):
        q = t * TEX; q[:, 1] = TEX - q[:, 1]; m = rast([q], (TEX, TEX)) if False else None; c = ((.75, .6, .42), (.45, .55, .35), (.35, .5, .3), (.5, .55, .7))[g]
        x0, y0 = np.maximum(np.floor(q.min(0)).astype(int), 0); x1, y1 = np.minimum(np.ceil(q.max(0)).astype(int) + 1, TEX); X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); g_ = np.roll(q, -1, 0); e1_, e2_ = q[1] - q[0], q[2] - q[0]; ar = e1_[0] * e2_[1] - e1_[1] * e2_[0]; sg = 1 if ar > 0 else -1; e = np.min([sg * ((b_[0] - a_[0]) * (Y - a_[1]) - (b_[1] - a_[1]) * (X - a_[0])) / max(1e-6, math.hypot(*(b_ - a_))) for a_, b_ in zip(q, g_)], 0); z = im[y0:y1, x0:x1]; over = (z.sum(-1) > .5) & (e > 1.0); z[e > 0] = np.array(c) * (.55 if sg > 0 else 1); z[(e > 0) & (e < .8)] = .05; z[over] = (1, 0, 0)
    png(ARGS[1], np.clip(im, 0, 1))

if __name__ == '__main__':
    for st in (ARGS[0].split('+') if ARGS else []): globals()['st_' + st]()
    log('готово')
