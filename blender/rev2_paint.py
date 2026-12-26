# rev2_paint.py — фарбує запечений револьвер rev2: вороніння й потертості, полірована сталь, горіх, латунь, гравіювання, насічки, мастило й відбитки пальців.
# Запуск (звичайний Python із numpy і Pillow): python blender/rev2_paint.py [steel|brass|all] [розмір сталевого атласу=2048]
# Вхід (робоча тека): m_<вузол>.npz, b_<атлас>_normal/mask/ao.npy, gun_geo.json. Вихід: <атлас>_col.png, _nrm.png, _orm.png (R — затінення, G — шорсткість, B — метал).
import sys, os, json, time, math
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
try: sys.stdout.reconfigure(encoding='utf-8')
except Exception: pass
WORK = os.environ.get('REV2_WORK') or 'E:/KICKplay-work/rev2/work/gun'
f4 = np.float32
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t
def V3(*a): return np.array(a, f4)

# ── шум у просторі (мм): без швів на розгортці ──
_ex = ThreadPoolExecutor(8); _V = None
def _vol():   # куб 128³ з періодичним шумом Перліна (32 клітинки по 4 відліки)
    global _V
    if _V is None:
        r = np.random.default_rng(7); pm = np.tile(r.permutation(256), 3).astype(np.int32); gr = r.normal(size=(256, 3)).astype(f4); gr /= np.linalg.norm(gr, axis=1)[:, None]; g = np.arange(128) / 4.; P = np.stack(np.meshgrid(g, g, g, indexing='ij'), -1).reshape(-1, 3).astype(f4) + .061; I = np.floor(P).astype(np.int32); F = P - I; U = F * F * F * (F * (F * 6 - 15) + 10); q = np.zeros(len(P), f4)
        for c in range(8): o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1]); J = (I + o) & 31; h = pm[pm[pm[J[:, 0]] + J[:, 1]] + J[:, 2]]; d = F - o; q += np.prod(np.where(o, U, 1 - U), 1) * (gr[h] * d).sum(1)
        _V = (q * 1.7).astype(f4)
    return _V
def _noise(P, lam, seed=0):   # приблизно −1…1; lam — розмір плями в мм (число або по осях)
    V = _vol(); k = 4 / np.broadcast_to(np.asarray(lam, f4), (3,)); of = np.array([seed * 17.31, seed * 7.77, seed * 3.19], f4) * 4
    def one(p):
        I = []; F = []
        for a in range(3): x = p[:, a] * k[a] + of[a]; i = np.floor(x); F.append((x - i).astype(f4)); I.append(i.astype(np.int32))
        x0, x1 = (I[0] & 127) << 14, (I[0] + 1 & 127) << 14; y0, y1 = (I[1] & 127) << 7, (I[1] + 1 & 127) << 7; z0, z1 = I[2] & 127, I[2] + 1 & 127; fx, fy, fz = F; ln = lambda a, b, t: a + (b - a) * t; T = lambda i: V.take(i)
        return ln(ln(ln(T(x0 + y0 + z0), T(x0 + y0 + z1), fz), ln(T(x0 + y1 + z0), T(x0 + y1 + z1), fz), fy), ln(ln(T(x1 + y0 + z0), T(x1 + y0 + z1), fz), ln(T(x1 + y1 + z0), T(x1 + y1 + z1), fz), fy), fx)
    if len(P) > 90000: return np.concatenate(list(_ex.map(one, np.array_split(P, len(P) // 60000))))
    return one(P)
CYC = {}      # вузли з потрійною симетрією: третина барабана має зійтися сама з собою
def noise(P, lam, seed=0):
    v = _noise(P, lam, seed)
    if CYC.get('n') == len(P): i, Q, t = CYC['i'], CYC['Q'], CYC['t']; v[i] = mix(v[i], _noise(Q, lam, seed), t)
    return v
def fbm(P, lam, seed=0, n=3, k=.5):
    r = 0; a = 1; s = 0
    for i in range(n): r = r + a * noise(P, np.asarray(lam, f4) / 2 ** i, seed + i * 11); s += a; a *= k
    return r / s
def uni(n): return np.clip(.5 + .86 * n, 0, 1)

# ── розгортка → простір ──
_nr = {}
def near(m, n):   # для порожніх пікселів — номер найближчого заповненого (до n кроків)
    k = (m.shape[0], int(m.sum()), n)
    if k not in _nr:
        R = m.shape[0]; x = np.where(m, np.arange(R * R, dtype=np.int32).reshape(R, R), -1)
        for i in range(n):
            y = x.copy()
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)): q = np.roll(x, (dy, dx), (0, 1)); t = (y < 0) & (q >= 0); y[t] = q[t]
            x = y
        _nr[k] = x
    return _nr[k]
def fill(a, m, n): x = near(m, n); e = (x >= 0) & ~m; a = a.copy(); a[e] = a.reshape(-1, a.shape[-1])[x[e]]; return a
class Tex:
    def __init__(s, tag, parts, res):
        s.tag, s.R, s.parts = tag, res, parts; R = res; t0 = time.time(); T = [dict(np.load('%s/m_%s.npz' % (WORK, p))) for p in parts]; s.idx = np.full((R, R), -1, np.int32)
        for t in T: k = t['du'] == 0; t['tv'], t['uv'], t['no'], t['g'] = t['tv'][k], t['uv'][k], t['no'][k], t['g'][k]
        co = np.concatenate([t['co'][t['tv']] for t in T]); uv = np.concatenate([t['uv'] for t in T]); no = np.concatenate([t['no'] for t in T]); g = np.concatenate([t['g'] for t in T]); pt = np.concatenate([np.full(len(t['tv']), i) for i, t in enumerate(T)]); U = uv * R - .5; W = np.zeros((R, R, 3), f4)
        for i in range(len(U)):   # растр трикутника із запасом у піксель
            a, b, c = U[i]; x0, y0 = np.floor(U[i].min(0)).astype(int); x1, y1 = np.ceil(U[i].max(0)).astype(int); x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(R - 1, x1), min(R - 1, y1); d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if abs(d) < 1e-9 or x1 < x0 or y1 < y0: continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); w1 = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / d; w2 = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / d; w0 = 1 - w1 - w2
            e = min(.7 * math.sqrt(2) * max(np.linalg.norm(U[i] - np.roll(U[i], 1, 0), axis=1)) / abs(d), .5); m = (w0 > -e) & (w1 > -e) & (w2 > -e); cur = s.idx[y0:y1 + 1, x0:x1 + 1]; inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0); put = m & ((cur < 0) | inside); cur[put] = i; W[y0:y1 + 1, x0:x1 + 1][put] = np.stack([w0, w1, w2], -1)[put]
        s.m = s.idx >= 0; I = s.idx[s.m]; w = np.clip(W[s.m], -.2, 1.2); w /= w.sum(1)[:, None]
        s.P = np.einsum('ij,ijk->ik', w, co[I]).astype(f4); N = np.einsum('ij,ijk->ik', w, no[I]).astype(f4); s.N0 = N / np.maximum(np.linalg.norm(N, axis=1)[:, None], 1e-6)
        e1, e2 = co[:, 1] - co[:, 0], co[:, 2] - co[:, 0]; u1, u2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; d = u1[:, 0] * u2[:, 1] - u1[:, 1] * u2[:, 0]; d = np.where(np.abs(d) < 1e-14, 1e-14, d)
        dU = (e1 * u2[:, 1:2] - e2 * u1[:, 1:2]) / d[:, None]; dV = (e2 * u1[:, 0:1] - e1 * u2[:, 0:1]) / d[:, None]; s.mm = (np.sqrt(np.linalg.norm(dU, axis=1) * np.linalg.norm(dV, axis=1)) / R)[I].astype(f4)
        T_ = dU[I].astype(f4); T_ -= s.N0 * np.sum(T_ * s.N0, 1)[:, None]; T_ /= np.maximum(np.linalg.norm(T_, axis=1)[:, None], 1e-9); B_ = dV[I].astype(f4); B_ -= s.N0 * np.sum(B_ * s.N0, 1)[:, None]; B_ -= T_ * np.sum(B_ * T_, 1)[:, None]; B_ /= np.maximum(np.linalg.norm(B_, axis=1)[:, None], 1e-9); s.T, s.B = T_, B_
        s.g = g[I]; s.part = pt[I]; s.n = len(I); print('растр', tag, res, s.n, 'пікселів', round(time.time() - t0, 1), 'с')
    def load(s, k):   # запечений прохід (більший за атлас у ціле число разів); край острова — за нахилом сусідів
        a = np.load('%s/b_%s_%s.npy' % (WORK, s.tag, k)).astype(f4); q = a.shape[0] // s.R; R = s.R; w = (a[..., 3] > 0).astype(f4); o = (np.arange(R * q, dtype=f4) % q + .5) / q - .5; sh = lambda v: v.reshape(R, q, R, q).sum((1, 3)); c = sh(w); d = np.maximum(c, 1e-6); v = a[..., :3] * w[..., None]
        if k == 'mask': top = np.where(a[..., 3] > 0, a[..., 0], 0).reshape(R, q, R, q).max((1, 3))
        cx, cy = sh(w * o[None, :]) / d, sh(w * o[:, None]) / d; v = v.reshape(R, q, R, q, 3).sum((1, 3)) / d[..., None]; c /= q * q; full = c > .999; out = v.copy(); Y, X = np.nonzero(s.m & ~full); S = np.zeros((len(Y), 3, 3)); T = np.zeros((len(Y), 3, 3))
        for dy in range(-2, 3):   # лінійне наближення за вікном 5×5 довкола точки
            for dx in range(-2, 3):
                y, x = np.clip(Y + dy, 0, R - 1), np.clip(X + dx, 0, R - 1); g = c[y, x] * math.exp(-(dx * dx + dy * dy) / 4.5); b = np.stack([np.ones(len(y)), dx + cx[y, x], dy + cy[y, x]], 1); S += (g[:, None, None] * b[:, :, None]) * b[:, None, :]; T += (g[:, None, None] * b[:, :, None]) * v[y, x][:, None, :]
        ok = S[:, 0, 0] > 1e-3; S[:, 1, 1] += .06 * S[:, 0, 0] + 1e-6; S[:, 2, 2] += .06 * S[:, 0, 0] + 1e-6; S[:, 0, 0] += 1e-9; r = np.linalg.solve(S[ok], T[ok])[:, 0]; z = np.zeros((R, R), bool); z[Y[ok], X[ok]] = True; out[Y[ok], X[ok]] = np.clip(r, 0, 1.2); have = (c > 0) | z
        if k == 'mask': out[..., 0] = np.where(c > 0, top, 0)
        return fill(out, have, 6)[s.m] if k != 'mask' else np.concatenate([fill(out[..., :1], c > 0, 6), fill(out[..., 1:], have, 6)], -1)[s.m]
    def img(s, v, bg=0): a = np.full((s.R, s.R) + v.shape[1:], bg, f4); a[s.m] = v; return a
    def blur(s, v, px):   # розмиття в межах островів
        def b(a):
            r = max(1, int(px))
            for ax in (0, 1):
                for _ in range(2): c = np.cumsum(np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in range(2)]), axis=ax, dtype=np.float64); a = ((np.take(c, range(2 * r + 1, c.shape[ax]), ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), ax)) / (2 * r + 1)).astype(f4)
            return a
        return (b(s.img(v)) / np.maximum(b(s.m.astype(f4)), 1e-4))[s.m]
    def grad(s, h):   # нахил висоти (мм) по осях розгортки
        a = fill(s.img(h)[..., None], s.m, 2)[..., 0]; gx = (np.roll(a, -1, 1) - np.roll(a, 1, 1)) / 2; gy = (np.roll(a, -1, 0) - np.roll(a, 1, 0)) / 2; return gx[s.m] / s.mm, gy[s.m] / s.mm

# ── власні літери: ламані на сітці 0…0.62 × 0…1, штрих сталої товщини ──
ABC = {'K': [[(0, 0), (0, 1)], [(.62, 1), (.03, .42)], [(.20, .59), (.62, 0)]], 'I': [[(0, 0), (0, 1)]], 'C': [[(.60, .80), (.60, .84), (.46, 1), (.14, 1), (0, .84), (0, .16), (.14, 0), (.46, 0), (.60, .16), (.60, .20)]],
       'P': [[(0, 0), (0, 1), (.46, 1), (.60, .86), (.60, .58), (.46, .44), (0, .44)]], 'L': [[(0, 1), (0, 0), (.54, 0)]], 'A': [[(0, 0), (.31, 1), (.62, 0)], [(.11, .30), (.51, .30)]], 'Y': [[(0, 1), (.31, .48), (.62, 1)], [(.31, .48), (.31, 0)]]}
WID = {'I': 0., 'L': .54, 'C': .60, 'P': .60}
def seg_d(p, a, b):   # відстань точок до відрізка
    a, b = np.array(a, f4), np.array(b, f4); d = b - a; t = np.clip(((p - a) @ d) / max(float(d @ d), 1e-9), 0, 1); return np.linalg.norm(p - a - t[:, None] * d, axis=1)
def text_d(u, v, txt, H, gap=.42):   # відстань (мм) до штрихів напису; u — уздовж, від першої літери, v — угору
    x = 0; d = np.full(len(u), 99., f4); p = np.stack([u, v], 1) / H
    for ch in txt:
        w = WID.get(ch, .62); k = (p[:, 0] > x - .4) & (p[:, 0] < x + w + .4)
        for L in ABC[ch]:
            for a, b in zip(L, L[1:]): d[k] = np.minimum(d[k], seg_d(p[k] - np.array([x, 0], f4), a, b))
        x += w + gap
    return d * H
def text_w(txt, H, gap=.42): return (sum(WID.get(c, .62) + gap for c in txt) - gap) * H
def poly_d(p, P, closed=True):   # знакова відстань до многокутника (мінус — усередині)
    d = np.full(len(p), 1e9, f4); ins = np.zeros(len(p), bool); n = len(P)
    for i in range(n if closed else n - 1):
        a, b = P[i], P[(i + 1) % n]; d = np.minimum(d, seg_d(p, a, b)); c = (a[1] > p[:, 1]) != (b[1] > p[:, 1])
        if closed: ins ^= c & (p[:, 0] < (b[0] - a[0]) * (p[:, 1] - a[1]) / ((b[1] - a[1]) or 1e-9) + a[0])
    return np.where(ins, -d, d) if closed else d

# ── матеріали: колір (лінійний), шорсткість, метал, що під стертим шаром ──
MAT = {'blue': ((.058, .072, .102), .235, 1, (.56, .54, .51), .25), 'bore': ((.030, .030, .032), .52, 1, (.2, .2, .2), .4), 'bright': ((.54, .53, .515), .25, 1, (.68, .67, .65), .18), 'nitre': ((.045, .075, .17), .22, 1, (.56, .55, .53), .24),
       'wood': ((.10, .05, .025), .40, 0, (.16, .095, .055), .5), 'brass': ((.60, .415, .165), .245, 1, (.76, .58, .29), .20), 'nickel': ((.60, .585, .55), .25, 1, (.7, .69, .66), .2), 'lead': ((.60, .335, .205), .30, 1, (.72, .45, .30), .22), 'star': ((.52, .51, .49), .27, 1, (.66, .65, .63), .2),
       'mark': ((.02, .02, .02), .6, 0, (.1, .1, .1), .5), 'bead': ((.04, .46, .025), .30, 0, (.04, .46, .025), .3), 'case': ((.3, .28, .26), .3, 1, (.5, .5, .5), .25)}
LN = json.load(open(WORK + '/gun_geo.json'))['lines']; G_BACK, G_FRONT = LN['back'], LN['front']
def zone(P, y0, y1, z0=-999, z1=999, s=6): return sm(y0 - s, y0 + s, P[:, 1]) * (1 - sm(y1 - s, y1 + s, P[:, 1])) * sm(z0 - s, z0 + s, P[:, 2]) * (1 - sm(z1 - s, z1 + s, P[:, 2]))
def frame_grip(P):   # точка руків'я → (t вздовж 0…1, мм уздовж, мм упоперек, глибина перерізу)
    def den(C): C = np.array(C, float); k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]; t = np.linspace(0, k[-1], 200); return np.stack([np.interp(t, k, C[:, 0]), np.interp(t, k, C[:, 1])], 1)
    B, F = den(G_BACK), den(G_FRONT); c = (B + F) / 2; d = F - B; L = np.linalg.norm(d, axis=1); d /= L[:, None]; S = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]; p = P[:, 1:].astype(float); lo, hi = np.zeros(len(p)), np.full(len(p), 199.)
    for _ in range(18): m = (lo + hi) / 2; i = np.clip(m.astype(int), 0, 198); f = (m - i)[:, None]; b = B[i] * (1 - f) + B[i + 1] * f; e = d[i] * (1 - f) + d[i + 1] * f; q = p - b; s = e[:, 0] * q[:, 1] - e[:, 1] * q[:, 0]; up = s > 0; hi = np.where(up, m, hi); lo = np.where(up, lo, m)
    m = (lo + hi) / 2; ip = lambda a: np.interp(m, np.arange(200), a); cc = np.stack([ip(c[:, 0]), ip(c[:, 1])], 1); dd = np.stack([ip(d[:, 0]), ip(d[:, 1])], 1); return (m / 199).astype(f4), ip(S).astype(f4), ((p - cc) * dd).sum(1).astype(f4), ip(L).astype(f4)

def fingerprints(c, spots):   # відбитки: овал із петлею рваних папілярних ліній, видно лише у відблиску; sz < 0 — просто мазок без ліній
    P, N = c['P'], c['N0']; r_ = np.zeros(len(P), f4)
    for k, (ctr, nrm, ang, sz) in enumerate(spots):
        n = np.array(nrm, f4); n /= np.linalg.norm(n); a = np.array([0, math.cos(ang), math.sin(ang)], f4); a -= n * (a @ n); a /= np.linalg.norm(a); b = np.cross(n, a); q = P - np.array(ctr, f4); I = np.nonzero((np.abs(q).max(1) < 18) & (N @ n > .45) & (np.abs(q @ n) < 7))[0]
        if not len(I): print('  відбиток повз', ctr); continue
        u, v = q[I] @ a, q[I] @ b; Q = P[I]; e = np.hypot(u / (9.0 * abs(sz)), v / (6.6 * abs(sz))) + .16 * _noise(Q, 6, 340 + k); u = u + 1.9 * _noise(Q, 8.5, 300 + k) + .35 * _noise(Q, 2.6, 310 + k); v = v + 1.6 * _noise(Q, 9.5, 360 + k); w = np.where(u > 0, np.hypot(u * .75, v), np.abs(v) + .12 * np.abs(u)) + .35 * v   # петля: дуги вгорі, майже прямі лінії донизу
        ridge = sm(-.2, .5, np.sin(2 * np.pi * w / .60) + .75 * _noise(Q, 1.3, 380 + k)); patch = sm(-.30, .55, _noise(Q, 4.6, 320 + k) + .25 * _noise(Q, 1.8, 330 + k)); r_[I] = np.maximum(r_[I], (1 - sm(.55, 1.05, e)) * patch * ((.34 + .66 * ridge) if sz > 0 else .62))
    return r_
def scratches(X, w, count, seed, L0=1.35, along=(0, 1, 0)):   # тонкі подряпини в площині островів
    from PIL import ImageDraw
    rng = np.random.default_rng(seed); R = X.R; S = 2; a = Image.new('L', (R * S, R * S), 0); d = ImageDraw.Draw(a); yy, xx = np.nonzero(X.m); p = np.maximum(w, 0) * X.mm ** 2; p = p.astype(np.float64); p /= p.sum(); A = np.array(along, float)
    for i in rng.choice(X.n, count, p=p):
        v = A * rng.choice((-1, 1)) + rng.normal(size=3) * .45 if rng.random() < .65 else rng.normal(size=3); q = np.array([v @ X.T[i], v @ X.B[i]]); q /= np.linalg.norm(q) + 1e-9; L = min(rng.lognormal(L0 + (1.3 if rng.random() < .14 else 0), .55), 40) / X.mm[i]; c = np.array([xx[i], yy[i]], float); b = rng.normal() * .12
        d.line([tuple((c + q * L * t + np.array([-q[1], q[0]]) * b * L * t * t) * S) for t in np.linspace(-.5, .5, 7)], fill=int(rng.uniform(40, 210)), width=int(rng.choice((1, 1, 1, 2))))
    g = np.asarray(a.resize((R, R), Image.BOX), f4)[X.m] / 255; return np.clip(g * (.55 + .75 * noise(X.P, 3.1, 31)), 0, 1)

def wood(c, m):   # горіх під олією: річні шари вздовж руків'я, темні прожилки, пори
    P = c['P'][m]; t, s, y, L = [a[m] for a in c['grip']]; q = np.stack([P[:, 0], y, s], 1); w = fbm(q, (46, 46, 150), 71, 2); b = noise(q, (18, 18, 80), 72); d = np.hypot(q[:, 0] + 26 + 7 * w, (y + 34) * .85 + 10 * b) / 3.1 + 2.4 * w + .45 * noise(q, (24, 24, 120), 77); f = d - np.floor(d)
    r = sm(0, .74, f) * (1 - sm(.80, 1, f)); k = uni(noise(np.stack([np.floor(d) * 37.1, np.zeros(len(d), f4), np.zeros(len(d), f4)], 1).astype(f4), 29, 78)); fib = .55 * noise(q, (.6, .6, 15), 73) + .75 * noise(q, (1.7, 1.7, 60), 79) + .35 * noise(q, (4.2, 4.2, 90), 82); por = sm(.36, .74, noise(q, (.5, .5, 7), 74)); fig = sm(-.35, .55, noise(q, (30, 30, 15), 75) + .4 * noise(q, (9, 9, 6), 76)); dark = sm(.18, .62, fbm(q, (15, 15, 120), 80, 2))
    col = mix(V3(.138, .067, .0325), V3(.046, .0215, .0115), np.clip(r * (.12 + .42 * k) + .30 * fib + .16, 0, 1)[:, None]); col = mix(col, V3(.033, .0165, .0100), (dark * .58)[:, None]); col *= (.76 + .42 * fig)[:, None]; col = mix(col, V3(.022, .012, .007), (por * .55)[:, None]); c['col'][m] = col; c['rg'][m] = .33 + .05 * r + .04 * fib + .12 * por - .03 * fig; c['h'][m] += -.018 * por + .004 * fib

def paint(tag, parts, res):
    t0 = time.time(); X = Tex(tag, parts, res); P = X.P; pi = {n: X.part == i for i, n in enumerate(parts)}
    cyc = np.zeros(X.n, bool)
    for k in ('CYL', 'STAR'):
        if k in pi: cyc |= pi[k]
    if cyc.any():   # третина 120°: останні 14° плавно переходять у значення з початку
        i = np.nonzero(cyc)[0]; th = np.degrees(np.arctan2(P[i, 0], P[i, 2])); i = i[th > 76]; th = th[th > 76]; a = math.radians(-120); Q = P[i].copy(); Q[:, 0], Q[:, 2] = P[i, 0] * math.cos(a) + P[i, 2] * math.sin(a), -P[i, 0] * math.sin(a) + P[i, 2] * math.cos(a); CYC.update(n=X.n, i=i, Q=Q, t=sm(76, 90, th).astype(f4))
    else: CYC.clear()
    nb = X.load('normal') * 2 - 1; nb /= np.maximum(np.linalg.norm(nb, axis=1)[:, None], 1e-6); mk = X.load('mask'); ao = X.load('ao'); a70, a11, a2 = ao.T; MT = list(json.load(open(WORK + '/gun_geo.json'))['mats']); GR = json.load(open(WORK + '/gun_geo.json'))['groups']
    mid = np.clip(np.round(mk[:, 0] * 32).astype(int) - 1, 0, len(MT) - 1); M = {k: mid == i for i, k in enumerate(MT)}; G = {k: X.g == i for i, k in enumerate(GR)}; N = X.T * nb[:, :1] + X.B * nb[:, 1:2] + X.N0 * nb[:, 2:]; N /= np.maximum(np.linalg.norm(N, axis=1)[:, None], 1e-3); conv = sm(.68, .92, a2)
    ang = lambda v: np.arccos(np.clip(1 - np.clip(v, 0, 1.2) / 3.4, -1, 1)) / (math.pi / 4); edge = ang(mk[:, 1]) * conv; wide = ang(mk[:, 2]) * sm(.6, .95, a11)
    n1, n2, n3, n4 = fbm(P, 34, 1), fbm(P, 9, 2), fbm(P, 2.6, 3), noise(P, 1.0, 4); z = np.zeros(X.n, f4); col = np.zeros((X.n, 3), f4); rg, mt, wr = z.copy(), z.copy(), z.copy(); wc = np.zeros((X.n, 3), f4)
    for k in MT: m = M[k]; a, r, me, w, q = MAT[k]; col[m] = a; rg[m] = r; mt[m] = me; wc[m] = w; wr[m] = q
    c = dict(X=X, P=P, N=N, N0=X.N0, M=M, G=G, pi=pi, col=col, rg=rg, mt=mt, h=z.copy(), pit=z.copy(), a2=a2, a11=a11, edge=edge, wide=wide, n1=n1, n2=n2, n3=n3, n4=n4, soot=z.copy(), rub=np.full(X.n, .34, f4), wc=wc, wr=wr, extra=z.copy())
    (steel if tag == 'steel' else brass)(c); col, rg, mt, h, pit, rub = (c[k] for k in ('col', 'rg', 'mt', 'h', 'pit', 'rub'))
    # потертість: метал світлішає лише на гострих ребрах, де його труть, і рвано
    u = uni(.75 * n2 + .45 * n3 + .08 * n4); u2 = uni(.8 * n1 + .5 * n2); bl = M['blue'] | M['nitre']; e = np.clip(edge, 0, 1) ** .85; need = .96 - .74 * rub
    w = X.blur((sm(-.10, .42, e * (.42 + .58 * u) * (.72 + .4 * u2) - need) * bl).astype(f4), 1) * bl; thin = np.clip(np.clip(wide, 0, 1) * rub * (.30 + .70 * u2) + c['extra'], 0, 1) * bl      # витончене вороніння: сірувато-бура сталь
    w = np.maximum(w, sm(.55, .95, c['extra'] * (.55 + .6 * u)) * bl); soft = M['bright'] | M['star'] | M['brass'] | M['nickel'] | M['lead']; w = np.where(soft, sm(.1, .8, e) * .75, w); w = np.where(M['wood'], np.clip(sm(.35, 1.1, edge * (.5 + .6 * u2)) * .55, 0, 1), w)
    col = mix(col, V3(.172, .168, .165), (thin * .55)[:, None]); rg = rg - thin * .015; tone = np.where(bl, .55 + .45 * uni(.9 * n2 + .5 * n3), 1); col = mix(col, wc * tone[:, None], w[:, None]); rg = mix(rg, wr + .05 * n3 + .08 * (1 - tone), w)
    if tag == 'steel':
        sc = scratches(X, np.where(bl | M['bright'], np.clip(rub, .05, 1) ** 1.4 * (a11 > .35), 0), 620, 3); col = mix(col, np.where(M['blue'][:, None], V3(.36, .35, .33), col * 1.1), (sc * .34)[:, None]); rg = mix(rg, .40, sc * .35); h = h - sc * .004
    else: sc = scratches(X, np.ones(X.n, f4) * (P[:, 1] > .5), 130, 5, 1.0); rg = mix(rg, .40, sc * .4); col = mix(col, col * 1.12, sc[:, None]); h = h - sc * .003
    if 'ink' in c: m = c['ink']; col = mix(col, V3(.50, .50, .49), m[:, None]); rg = mix(rg, .46, m)
    # мастило й сліди рук — лише шорсткість
    met = mt > .5; cloud = (.034 * n1 + .022 * n2 + .008 * n3) * np.where(c.get('calm', z) > 0, .25, 1); rg = rg + np.where(met, cloud, .02 * n2); smear = sm(.15, .65, noise(P, (7, 46, 7), 23)) * sm(-.2, .5, n1); rg = rg + np.where(bl, .040 * smear, .02 * smear); fp = c.get('fp', z); rg = rg + np.where(met, .080, .05) * fp; col = col * (1 + np.where(bl, .10, -.04) * fp)[:, None]
    # бруд і кіптява в щілинах
    gr = np.clip(sm(.40, .92, 1 - a2) * (.75 + .5 * n3) + pit * .8, 0, 1); col = mix(col, V3(.012, .011, .010), (gr * np.where(M['wood'], .60, .72))[:, None]); rg = mix(rg, .70, gr * .55); mt = mt * (1 - gr * .55); st = np.clip(c['soot'], 0, 1); col = mix(col, V3(.016, .0155, .015), (st * .8)[:, None]); rg = mix(rg, .66, st * .8); mt = mt * (1 - st * .6)
    col = np.clip(col, .006, .86); rg = np.clip(rg, .10, .95); mt = np.clip(mt, 0, 1); occ = np.clip(a70 ** .85 * (.30 + .70 * a11 ** .8) * c.get('occ', 1), .02, 1)
    gx, gy = X.grad(h); lim = .75; gx = np.clip(gx, -lim, lim); gy = np.clip(gy, -lim, lim); nb[:, :2] *= sm(.010, .034, np.linalg.norm(nb[:, :2], axis=1))[:, None]                       # майже рівне робимо рівним: менше шуму й байтів
    n = np.stack([nb[:, 0] / np.maximum(nb[:, 2], .15) - gx, nb[:, 1] / np.maximum(nb[:, 2], .15) - gy, np.ones(X.n, f4)], 1); n /= np.linalg.norm(n, axis=1)[:, None]
    q = fill(X.img(n), X.m, 4); L = 0
    for ax in (0, 1): q = (6 * q + 4 * (np.roll(q, 1, ax) + np.roll(q, -1, ax)) + np.roll(q, 2, ax) + np.roll(q, -2, ax)) / 16
    var = np.clip(1 - np.linalg.norm(q, axis=2)[X.m], 0, .2); rg = np.where(mt > .3, (rg ** 4 + 2 * np.maximum(var - .0004, 0) * np.where(c.get('teeth', z) > 0, .3, 1)) ** .25, rg)
    s = np.where(col <= .0031308, col * 12.92, 1.055 * np.maximum(col, 1e-6) ** (1 / 2.4) - .055); orm = np.stack([occ, rg, mt], 1); far = near(X.m, 14) < 0
    for k, v, bg in (('col', s, s.mean(0)), ('orm', orm, orm.mean(0)), ('nrm', n, np.array([0, 0, 1.]))):
        a = fill(X.img(v), X.m, 14); a[far] = bg
        if k == 'nrm': a = a / np.maximum(np.linalg.norm(a, axis=2)[..., None], 1e-6) * .5 + .5
        Image.fromarray((np.clip(a[::-1], 0, 1) * 255 + .5).astype(np.uint8)).save('%s/%s_%s.png' % (WORK, tag, k), compress_level=1)
    print('пофарбовано', tag, res, round(time.time() - t0, 1), 'с; середні: колір %.3f, шорсткість %.2f, голого металу %.1f %%' % (col.mean(), rg.mean(), (w[bl] > .5).mean() * 100 if bl.any() else 0))

def steel(c):
    X, P, N, N0, M, G, pi = (c[k] for k in ('X', 'P', 'N', 'N0', 'M', 'G', 'pi')); x, y, z = P.T; h, pit, rub = c['h'], c['pit'], c['rub']; tri = lambda q: 1 - 2 * np.abs(q - np.floor(q) - .5); ax = np.abs(x)
    c['grip'] = frame_grip(P); t, s, d, L = c['grip']; g = M['wood'] & G['grip']; wood(c, g)
    # насічка на щічках: ромби, облямівка, гладкий ромб довкола гвинта
    q = np.stack([s, d], 1); S = np.interp(np.array([.33, .40, .60, .80, .87]), np.linspace(0, 1, 200), np.interp(np.linspace(0, 1, 200), t[g][np.argsort(t[g])][::max(1, g.sum() // 4000)], s[g][np.argsort(t[g])][::max(1, g.sum() // 4000)])); hw = lambda q: np.interp(q, S, [0, 10.6, 13.2, 12.2, 0]); out = np.abs(d) - hw(s); out = np.where((s < S[0]) | (s > S[-1]), 9, out)
    scr = np.stack([y + 54.5, z + 87], 1); al = np.array([-.42, -.907]); sd = np.abs(scr @ al) / 9.6 + np.abs(scr @ np.array([.907, -.42])) / 6.2; dia = (sd - 1) * 5.2; reg = np.maximum(out, -dia) + .0; inn = reg < -.55; k = np.minimum(tri((s + d * 1.75) / 2.35), tri((s - d * 1.75) / 2.35)); k = np.minimum(k * 1.15, .62); side = np.abs(N0[:, 0]) > .35; cm = g & side
    h += np.where(cm & inn, (k - .62) * .55, 0); pit[:] = np.maximum(pit, np.where(cm & inn, (1 - sm(.02, .34, k)) * .62, 0)); bd = (1 - sm(.10, .34, np.abs(reg + .32))) * cm; h -= bd * .22; pit[:] = np.maximum(pit, bd * .55); c['rg'][cm & inn] += .07; rub[g] = .5
    # потертість за місцями
    r = rub; Z = lambda m, v: r.__setitem__(m, np.maximum(r[m], v[m] if isinstance(v, np.ndarray) else v)); fr = G['frame']
    Z(fr, zone(P, 176, 210, s=8) * .86); Z(fr, zone(P, 60, 176, s=8) * .46); Z(fr, zone(P, -60, -26, -46, -10, 4) * .74); Z(fr, zone(P, -12, 60, 24, 40, 4) * .52); Z(fr & (z < -38) & (y < -14), .80); Z(fr & (np.hypot(x, z) < 34) & (y < 1) & (x > 9), .60)
    Z(G['guard'], .50 + .34 * sm(-52, -64, z)); Z(G['latch'], .84); Z(G['sights'], .60); Z(pi['CYL'], .56); Z(pi['CYL'] & (y > 42), .72); Z(pi['CYL'] & (y < 2.5), .74); Z(pi['CRANE'], .46); Z(M['nitre'], .52)
    # дуло блідне від кобури, кільце тертя від фіксатора на барабані
    e = c['extra']; e += np.where(fr, sm(150, 198, y) * (.10 + .30 * uni(c['n1'])) * (z < 30), 0); rr = np.hypot(x, z); ring = (1 - sm(1.0, 2.1, np.abs(y - 9.9))) * pi['CYL'] * (rr > 24.2); e += ring * (.42 + .40 * uni(noise(P, (6, 1.0, 6), 61))); e += (1 - sm(.4, .9, np.abs(y - 9.2 + .5 * c['n2']))) * pi['CYL'] * (rr > 24.2) * .22
    # кіптява: перед барабана, казенник ствола, дуло
    so = c['soot']; so += pi['CYL'] * sm(46.5, 50, y) * uni(.8 * c['n2'] + .3 * c['n3']) * .75; so += fr * zone(P, 40, 58, 2, 30, 2) * .55 * uni(c['n2']); so += fr * (np.hypot(x, z - 15.6) < 8.4) * sm(196, 200, y) * .6
    so += pi['CYL'] * M['bore'] * .35
    # гравіювання на лівому боці ствола
    H = 6.4; txt = 'KICKPLAY'; W = text_w(txt, H, .52); I = np.nonzero(fr & (x < -5) & (y > 84) & (y < 160) & (np.abs(z - 15.6) < 6))[0]; v = 10.8 * np.arcsin(np.clip((z[I] - 15.6) / 10.8, -1, 1)); u = (122 + W / 2) - y[I]; dd = text_d(u, v + H / 2, txt, H, .52); m = 1 - sm(.42, .60, dd); h[I] -= (1 - sm(.36, .74, dd)) * .09; c['ink'] = np.zeros(X.n, f4); c['ink'][I] = m
    # рифлення ребра й планки (щоб не блищали), насічка спиці курка, рівчаки спуску, риски цілика
    top = fr & (N0[:, 2] > .9) & (z > 34.2); lim = np.where(y > 72, 2.9, 5.2); k = sm(lim, lim - .25, ax) * np.where((y > 73.5) & (y < 146), 1, np.where((y > 36) & (y < 70.5), 1, 0)); g_ = tri(y / 1.9); h -= top * k * (1 - sm(.12, .75, g_)) * .20; c['rg'] += top * k * .16; pit[:] = np.maximum(pit, top * k * (1 - sm(.0, .4, g_)) * .35)
    ha = pi['HAMMER']; wd = np.interp(-y, [20.8, 25.4, 30.4, 35.0, 38.2, 39.4, 40.4], [3.3, 3.9, 5.7, 7.0, 6.9, 5.9, 4.0]); sp = ha & (y < -26.0) & (z > 13.5) & (N0[:, 2] * .85 - N0[:, 1] * .3 > .35); a = P @ V3(0, -.84, .54); k = np.minimum(tri((a + x * .9) / 1.6), tri((a - x * .9) / 1.6)); w = sm(-.75, -1.25, ax - wd) * sm(-27.2, -28.0, y) * sm(-39.4, -38.6, y); h += sp * w * (np.minimum(k, .6) - .6) * .55; pit[:] = np.maximum(pit, sp * w * (1 - sm(.04, .36, k)) * .8)
    c['teeth'] = (sp & (w > .5)).astype(f4)
    # щоки курка: рівне шліфування вздовж, без візерунків
    fl = ha & (ax > 3.0); c['rg'][ha] = .30; c['rg'][fl] = .36; c['col'][ha] = V3(.50, .515, .54); c['calm'] = ha | pi['TRIGGER']
    tr = pi['TRIGGER'] & (N0[:, 1] > .2) & (ax < 3.3); k = tri(x / 1.32 + .5); h -= tr * (1 - sm(.10, .60, k)) * .22 * sm(-39, -41, z) * sm(-60.0, -58.4, z); pit[:] = np.maximum(pit, tr * (1 - sm(.05, .4, k)) * .55 * sm(-39, -41, z))
    si = G['sights'] & (N0[:, 1] < -.7) & (z > 37.2) & (y < 5); h -= si * (1 - sm(.15, .7, tri(z / .95))) * .16 * (1 - (np.abs(x) < 2.75) * (z > 38.9))
    lf = fr & (x < -4) & (N0[:, 0] < -.30) & (y < 56) & (z < -14) & (z > -56); q = P[:, 1:][lf]; F_ = np.array(LN['frame']); F_ = F_[(F_[:, 1] < -14) | (F_[:, 0] > 56)]; d1 = poly_d(q, [tuple(v) for v in LN['frame']]); se = np.array(LN['seam']); d2 = poly_d(q, [tuple(v) for v in se], False); er = np.where((q[:, 0] < -3) & ((q[:, 1] > -31) | (q[:, 0] < -42)), 1.9 + 5.7 * sm(3, 31, -q[:, 0]), 1.9); a1 = d1 + er + .95; a2_ = -(d2 - 2.4); a3 = q[:, 0] - 47.5; rg_ = np.maximum(np.maximum(a1, a2_), a3); ln = 1 - sm(.10, .34, np.abs(rg_)); hole = (np.hypot(q[:, 0] - 40, q[:, 1] + 32.4) > 3.6) & (np.hypot(q[:, 0] - 12, q[:, 1] + 35) > 2.7); ln = ln * hole; h[lf] -= ln * .075; pit[lf] = np.maximum(pit[lf], ln * .80)
    sg = G['sights'] & (N0[:, 1] < -.8) & (y < 5) & (z > 37.4); u_ = np.where(z > 41.0, ax - 1.8, np.maximum(np.hypot(np.maximum(ax - .6, 0), np.minimum(z - 41.0, 0)) - 1.2, -9)); ot = sm(-.05, .02, u_) * (1 - sm(.70, .82, u_)) * sg; c['col'][:] = mix(c['col'], V3(.62, .60, .55), ot[:, None]); c['rg'][:] = mix(c['rg'], .5, ot); c['mt'][:] = c['mt'] * (1 - ot); c['white'] = ot; h[:] = h + .03 * ot
    # шов бокової кришки праворуч
    sv = np.array([(-46, -20), (-42, -33), (-30, -36.4), (-14, -36.2), (6, -36.4), (24, -35.6), (31, -31.5), (33, -26)], float); I = np.nonzero(fr & (N0[:, 0] > .75) & (x > 7) & (y < 40) & (y > -50))[0]
    if len(I): dd = poly_d(np.stack([y[I], z[I]], 1).astype(f4), [tuple(q) for q in sv], False); m = 1 - sm(.10, .26, dd); h[I] -= m * .22; pit[I] = np.maximum(pit[I], m * .8)
    # щоки курка й спуск: тонке шліфування вздовж; зірка — радіальні сліди різця
    br = M['bright']; c['rg'] += np.where(br, .022 * noise(P, (3, 22, .30), 41) + .014 * noise(P, (3, 14, .16), 42), 0); st = M['star']; th = np.arctan2(x, z); c['rg'] += np.where(st, .06 * _noise(np.stack([rr * 3.2, z * 0, z * 0], 1).astype(f4), 2.0, 43), 0); h += np.where(st & (N0[:, 1] < -.8), .0012 * np.sin(rr * 2 * np.pi / .55), 0)
    c['col'] *= np.where((br | st) & ~c['calm'], 1 - .12 * sm(.0, .7, fbm(P, 15, 44, 2)), 1)[:, None]
    # курок і спуск у пазу завжди в тіні
    oc = np.ones(X.n, f4); rh = np.hypot(y + 17, z + 27); oc = np.where(ha, .22 + .78 * sm(9, 15.5, rh), oc); oc = np.where(ha & (y < -26.5) & (z < -13) & (rh > 14), .30 + .35 * sm(-24, -14, z), oc); oc = np.where(pi['TRIGGER'], .3 + .7 * sm(-36, -42, z), oc); c['occ'] = oc
    c['fp'] = fingerprints(c, [((-8.5, 24, -32), (-1, 0, 0), .3, -1.), ((-8.5, -37, -30), (-1, 0, 0), 1.2, 1.0), ((-10.8, 78, 17), (-1, 0, .15), .2, 1.05), ((-7.7, 126, 0), (-1, 0, 0), -.4, -1.1), ((0, 62, 34.5), (0, 0, 1), .1, -.9), ((3, 22, 24.8), (.12, 0, 1), .7, 1.0), ((21.6, 32, 12.5), (.87, 0, .5), 1.4, -1.), ((8.5, -28, -26), (1, 0, 0), .6, 1.), ((-3.6, -14, 4), (-1, 0, 0), 1.3, -.8), ((10.8, 100, 14), (1, 0, 0), .3, 1.05)])

def brass(c):
    X, P, N0, M, pi = (c[k] for k in ('X', 'P', 'N0', 'M', 'pi')); x, y, z = P.T; rr = np.hypot(x, z); c['rub'][:] = .5; col = c['col']; b = M['brass']; n1, n2, n3 = c['n1'], c['n2'], c['n3']; cs = pi['CASE']
    tar = sm(-.05, .75, fbm(P, 11, 91) + .35 * n3); col[:] = np.where(b[:, None], mix(col, col * V3(.74, .66, .55), (tar * .55)[:, None]), col); c['rg'] += np.where(b, .07 * tar, 0)                                       # легка патина плямами
    c['rg'] += np.where(b & (rr > 5.8) & (y > 2), .035 * noise(P, (9, .55, 9), 92), 0); hd = b & (N0[:, 1] < -.6) & (y < .8); th = np.arctan2(x, z); tq = np.stack([rr * 3.6, np.cos(th) * rr * .30, np.sin(th) * rr * .30], 1).astype(f4); tn = _noise(tq, 2.0, 93) + .6 * _noise(tq * V3(2.3, 1.2, 1.2), 2.0, 94); c['h'] -= np.where(hd, .030 * np.clip(rr - 4.95, -1.7, 1.6) ** 2, 0); c['rg'] += np.where(hd, .055 * tn + .075 * sm(-.1, .7, fbm(P, 5.5, 95)), 0); col[:] = np.where(hd[:, None], col * (1 + .085 * tn - .20 * sm(.0, .75, fbm(P, 4.2, 96) + .3 * n3))[:, None], col); pr = M['nickel'] & (y < .8); c['rg'] += np.where(pr, .05 * n3 + .06 * sm(0, .6, n2), 0)                                          # сліди витягування й різця
    c['soot'] += np.where(cs & b, sm(24, 33, y) * uni(.9 * n2 + .4 * n1) * .62, 0) + np.where(M['bore'], .55, 0); heat = np.where(cs & b, sm(15, 30, y) * (1 - sm(29, 33, y)), 0); col[:] = mix(col, col * V3(.80, .66, .74), (heat * .5)[:, None])      # обпалене дульце стріляної
    c['fp'] = fingerprints(c, [((0, 18, CAS_R), (0, 0, 1), .2, .9), ((-CAS_R, 22, 0), (-1, 0, 0), 1.0, .85)])
CAS_R = 6.35

if __name__ == '__main__':
    a = sys.argv[1:]; G = json.load(open(WORK + '/gun_geo.json'))
    for tag, names, px in G['atlas']:
        if not a or a[0] in ('all', tag): paint(tag, names, int(a[1]) if len(a) > 1 and tag == 'steel' else px)
