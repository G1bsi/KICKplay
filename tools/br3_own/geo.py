# geo.py — перший крок власного тіла v2: форма. Тканина й черевики — плавна крива крізь L0 (як було), спорядження — з карт художника, магазини й адмін-підсумок — свої.
#   python -X utf8 geo.py <вихід.npz> [допуск]
import sys; sys.path.insert(0, __file__.replace('\\', '/').rsplit('/', 1)[0])
from own5 import *
KEYS = ('P', 'U', 'N', 'B', 'M', 'C', 'L', 'part')
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def named(g):
    """номер звареної деталі для кожної вершини та її ім'я з моделі художника"""
    T = np.load(ART + '/tex/paint.npz'); pm = T['pm']; names = [p['name'] for p in np.load(ART + '/work/lon.npz', allow_pickle=True)['parts']]; iy, ix = near(pm >= 0); pm = pm[iy, ix]
    w = np.unique(np.round(g['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); wc = comps(w[g['I']], w.max() + 1)[w]; ids, wc = np.unique(wc, return_inverse=True); wc = wc.reshape(-1); nm = []
    for c in range(len(ids)):
        t = g['I'][wc[g['I'][:, 0]] == c]
        if not len(t): nm.append('-'); continue
        uv = g['U'][t].mean(1); nm.append(names[np.bincount(pm[np.clip((uv[:, 1] * N).astype(int), 0, N - 1), np.clip((uv[:, 0] * N).astype(int), 0, N - 1)], minlength=len(names)).argmax()])
    return wc, nm
def sharp(P, w, I, part, cosA=.80):
    """гострі ребра L0: кінці, номер деталі, нормалі обох граней"""
    f = nz(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])); e = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]); fi = np.tile(np.arange(len(I)), 3); we = np.sort(w[e], axis=1); o = np.lexsort((we[:, 1], we[:, 0])); we, e, fi = we[o], e[o], fi[o]; S = []
    i = 0
    while i < len(we):
        j = i + 1
        while j < len(we) and (we[j] == we[i]).all(): j += 1
        if j - i == 2 and (f[fi[i]] * f[fi[i + 1]]).sum() < cosA: S.append((P[e[i, 0]], P[e[i, 1]], part[e[i, 0]], f[fi[i]], f[fi[i + 1]]))
        elif j - i == 1: S.append((P[e[i, 0]], P[e[i, 1]], part[e[i, 0]], f[fi[i]], f[fi[i]]))
        i = j
    return np.array([s[0] for s in S]), np.array([s[1] for s in S]), np.array([s[2] for s in S]), np.array([s[3] for s in S]), np.array([s[4] for s in S])
def segd(X, a, b, chunk=20000):
    """відстань від точок до найближчого відрізка, його номер і місце вздовж нього, м"""
    d, k, s = np.empty(len(X)), np.empty(len(X), int), np.empty(len(X)); ab = b - a; l2 = np.maximum((ab ** 2).sum(1), 1e-12); ln = np.sqrt(l2)
    for i in range(0, len(X), chunk): x = X[i:i + chunk]; t = np.clip(((x[:, None] - a[None]) * ab[None]).sum(2) / l2, 0, 1); q = np.linalg.norm(x[:, None] - a[None] - ab[None] * t[..., None], axis=2); j = q.argmin(1); r = np.arange(len(x)); d[i:i + chunk], k[i:i + chunk], s[i:i + chunk] = q[r, j], j, t[r, j] * ln[j]
    return d, k, s
def split(g, H, tol, minl, passes=5, puff=None):
    """ділення за справжньою поверхнею (карти художника); puff(L, N, part) — додатковий зсув уздовж нормалі"""
    w = g['w'] = np.unique(np.round(g['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); T0 = np.arange(len(g['I'])); f0 = nz(np.cross(g['P'][g['I'][:, 1]] - g['P'][g['I'][:, 0]], g['P'][g['I'][:, 2]] - g['P'][g['I'][:, 0]]))
    def surf(uv, C, hint, L, fn, part):
        S = H.at(uv, C, hint=hint)
        return S if puff is None else S + fn * puff(L, fn, part)[:, None]
    vf = np.zeros((len(g['P']), 3)); [np.add.at(vf, g['I'][:, i], f0) for i in range(3)]; vf = nz(vf); S = surf(g['U'], g['C'], cent(g), g['L'], vf, g['part']); ok = np.isfinite(S).all(1) & (np.linalg.norm(S - g['P'], axis=1) < .018); num, den = np.zeros((w.max() + 1, 3)), np.zeros(w.max() + 1); np.add.at(num, w[ok], S[ok]); np.add.at(den, w[ok], 1); k = den[w] > 0; g['P'][k] = (num / np.maximum(den, 1)[:, None])[w][k]
    for ps in range(passes):
        P, U, I, C, w = g['P'], g['U'], g['I'], g['C'], g['w']; n = len(P); t = len(I); e = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]); we = np.sort(w[e], axis=1); u, inv, ct = np.unique(we, axis=0, return_inverse=True, return_counts=True); inv = inv.reshape(-1); X = np.zeros((w.max() + 1, 3)); X[w] = P; m = (X[u[:, 0]] + X[u[:, 1]]) / 2; ln = np.linalg.norm(X[u[:, 0]] - X[u[:, 1]], axis=1); hint = np.tile(U[I].mean(1), (3, 1)); fn = np.tile(f0[T0], (3, 1)); Q = surf((U[e[:, 0]] + U[e[:, 1]]) / 2, C[e[:, 0]], hint, (g['L'][e[:, 0]] + g['L'][e[:, 1]]) / 2, fn, g['part'][e[:, 0]]); ok = np.isfinite(Q).all(1) & (np.linalg.norm(Q - m[inv], axis=1) < np.minimum(.02, .5 * ln[inv]))
        num, den = np.zeros((len(u), 3)), np.zeros(len(u)); np.add.at(num, inv[ok], Q[ok]); np.add.at(den, inv[ok], 1); has = den > 0; mid = np.where(has[:, None], num / np.maximum(den, 1)[:, None], m); a = np.zeros(len(u), int); a[inv] = e[:, 0]; nn = np.zeros((len(u), 3)); np.add.at(nn, inv, np.tile(nz(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])), (3, 1))); nn = nz(nn); s = np.linalg.norm(mid - m, axis=1); sp = has & (s > tol(m, nn)) & (ln > minl(m, nn))
        print('  прохід', ps, 'трикутників', t, 'ділимо ребер', int(sp.sum()))
        if not sp.any(): break
        spe = sp[inv]; uu, ii = np.unique(np.sort(e, axis=1)[spe], axis=0, return_inverse=True); ii = ii.reshape(-1); me = np.full(len(e), -1); me[spe] = n + ii; wi = np.zeros(len(uu), int); wi[ii] = inv[spe]; x, y = uu[:, 0], uu[:, 1]; nm = np.cumsum(sp) - 1; nw = w.max() + 1; r = np.arange(len(uu)); Bx, By = g['B'][x].astype(int), g['B'][y].astype(int); K = np.zeros((len(uu), 25))
        for Z in (Bx, By): np.add.at(K, (r, Z[:, 0]), Z[:, 2] / 510.); np.add.at(K, (r, Z[:, 1]), .5 - Z[:, 2] / 510.)
        o = np.argsort(-K, axis=1, kind='stable')[:, :2]; w0, w1 = K[r, o[:, 0]], K[r, o[:, 1]]; Bm = np.stack([o[:, 0], np.where(w1 > 1e-6, o[:, 1], o[:, 0]), np.round(w0 / np.maximum(w0 + w1, 1e-9) * 255).astype(int), Bx[:, 3]], 1).astype(np.uint8); Mm = g['M'][x].copy(); Mm[:, 0] = ((g['M'][x][:, 0].astype(int) + g['M'][y][:, 0]) / 2).round()
        for k, v in dict(P=mid[wi], U=(U[x] + U[y]) / 2, N=nz(g['N'][x] + g['N'][y]), B=Bm, M=Mm, C=C[x], L=(g['L'][x] + g['L'][y]) / 2, part=g['part'][x], w=nw + nm[wi]).items(): g[k] = np.concatenate([g[k], v])
        E = me.reshape(3, t).T; out, par = [], []; PP = g['P']; near_ = lambda i, j: ((PP[i] - PP[j]) ** 2).sum()
        for q0, ((x, y, z), (p, q, r)) in enumerate(zip(I.tolist(), E.tolist())):
            k = int(p >= 0) + int(q >= 0) + int(r >= 0); n0 = len(out)
            if k == 0: out.append((x, y, z))
            elif k == 3: out += [(x, p, r), (p, y, q), (r, q, z), (p, q, r)]
            elif k == 1: out += [(x, p, z), (p, y, z)] if p >= 0 else [(x, y, q), (x, q, z)] if q >= 0 else [(x, y, r), (r, y, z)]
            else:
                if p < 0: x, y, z, p, q, r = z, x, y, r, p, q
                if r < 0: x, y, z, p, q, r = y, z, x, q, r, p
                out.append((x, p, r)); out += [(p, y, z), (p, z, r)] if near_(p, z) < near_(r, y) else [(p, y, r), (r, y, z)]
            par += [T0[q0]] * (len(out) - n0)
        g['I'] = np.array(out); T0 = np.array(par)
    g['T0'] = T0; g['f0'] = f0; return g
# ── свої деталі ──
def ring(hw, hd, r, k=3):
    """заокруглений прямокутник: 4(k+1) точок проти годинникової (вісь x, вісь z)"""
    r = min(r, hw * .98, hd * .98); a = [(sx * (hw - r) + r * np.cos(t), sz * (hd - r) + r * np.sin(t)) for sx, sz, t0 in ((1, 1, 0), (-1, 1, .5), (-1, -1, 1), (1, -1, 1.5)) for t in np.pi * (t0 + np.linspace(0, .5, k + 1))]; return np.array(a)
def loft(rings, cap=True):
    """стос однакових за числом точок кілець [(xz, y)] → вершини й трикутники, зовні проти годинникової, верх закрито віялом"""
    n = len(rings[0][0]); V = np.concatenate([np.stack([r[:, 0], np.full(n, y), r[:, 1]], 1) for r, y in rings]); T = []
    for j in range(len(rings) - 1):
        for i in range(n): a, b = j * n + i, j * n + (i + 1) % n; T += [(a, a + n, b), (b, a + n, b + n)]
    if cap: c = len(V); V = np.concatenate([V, V[-n:].mean(0, keepdims=True)]); b = (len(rings) - 1) * n; T += [(b + i, c, b + (i + 1) % n) for i in range(n)]
    return V, np.array(T)
def obox(P, w, I):
    """орієнтований брусок деталі-коробки: центр, осі (стовпці x, y-догори, z-назовні), пів розміри"""
    f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); a = np.linalg.norm(f, axis=1); f = f / a[:, None]; k = np.argmax(a * (np.abs(f[:, 1]) > .8)); up = f[k] * np.sign(f[k, 1]); o = np.argmax(a * (np.abs(f @ up) < .3) * (f[:, 2] > .2)); fw = f[o] - up * (f[o] @ up); fw = fw / np.linalg.norm(fw); sd = np.cross(up, fw); A = np.stack([sd, up, fw], 1); q = P @ A; lo, hi = q.min(0), q.max(0); return A @ ((lo + hi) / 2), A, (hi - lo) / 2
def solid(V, T, c, A, like, slot, part, shade=255):
    P = V @ A.T + c; f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); q = nz(f); cc = P[T].mean(1) - P.mean(0)
    if (cc * f).sum() < 0: T = T[:, [0, 2, 1]]
    n = len(P); return dict(P=P, U=np.zeros((n, 2)), N=np.zeros((n, 3)), B=np.tile(like['B'], (n, 1)), M=np.tile(np.array([shade, slot, like['M'][2], like['M'][3]], np.uint8), (n, 1)), C=np.full(n, -1), L=V.copy(), part=np.full(n, part), I=T)
def mag(h, lip=.0085):
    """магазин п'ятою догори: тіло, п'ята ширша на 1,6 мм, фаска, утоплена середина з ребрами (ребра — у карті нахилів)"""
    w, H_, d = h; b, t = ring(w - .0022, d - .0018, .0055), ring(w, d, .0065); q = ring(w - .0016, d - .0016, .0055); s = ring(w - .0065, d - .0050, .0040); u = ring(w - .0078, d - .0063, .0035)
    return loft([(b, -H_), (b, H_ - lip), (t, H_ - lip + .0002), (t, H_ - .0016), (q, H_), (s, H_), (u, H_ - .0012)])
def zray(P, I, x, y):
    """передня поверхня деталі: найбільше z над точками (x, y); NaN — повз"""
    A, B, C_ = (P[I[:, i]] for i in range(3)); r = np.full(len(x), np.nan); d = (B[:, 0] - A[:, 0]) * (C_[:, 1] - A[:, 1]) - (C_[:, 0] - A[:, 0]) * (B[:, 1] - A[:, 1]); d = np.where(np.abs(d) < 1e-12, np.nan, d)
    for i in range(len(x)):
        w1 = ((x[i] - A[:, 0]) * (C_[:, 1] - A[:, 1]) - (C_[:, 0] - A[:, 0]) * (y[i] - A[:, 1])) / d; w2 = ((B[:, 0] - A[:, 0]) * (y[i] - A[:, 1]) - (x[i] - A[:, 0]) * (B[:, 1] - A[:, 1])) / d; k = (w1 >= -1e-6) & (w2 >= -1e-6) & (w1 + w2 <= 1 + 1e-6)
        if k.any(): r[i] = (A[:, 2] + w1 * (B[:, 2] - A[:, 2]) + w2 * (C_[:, 2] - A[:, 2]))[k].max()
    return r
def cushion(P, I, x0, x1, y0, y1, T, like, slot, part, nu=20, nv=9, fl=.0045, soft=.013):
    """м'який підсумок, нашитий на деталь (P, I): кайма шириною fl лежить на ній, далі подушка завтовшки T; L = (x, відстань від верхнього краю вздовж тканини, відстань від найближчого краю)"""
    e = lambda n, a: np.concatenate([[0, a], np.linspace(a, 1 - a, n - 1)[1:-1] if n > 3 else [], [1 - a, 1]]); w, h = x1 - x0, y1 - y0; us, vs = e(nu, fl / w), e(nv, fl / h); us = np.unique(np.concatenate([us, [(fl + .006) / w, 1 - (fl + .006) / w]])); vs = np.unique(np.concatenate([vs, [(fl + .005) / h, 1 - (fl + .005) / h]])); X, Y = np.meshgrid(x0 + us * w, y0 + vs * h); x, y = X.ravel(), Y.ravel()
    r = .010; qx, qy = np.maximum(np.maximum(x0 + r - x, x - x1 + r), 0), np.maximum(np.maximum(y0 + r - y, y - y1 + r), 0); l = np.hypot(qx, qy); k = np.where((qx > 0) & (qy > 0) & (l > r), r / np.maximum(l, 1e-9), 1); x = x + np.where(k < 1, np.sign(x - (x0 + x1) / 2) * -qx * (1 - k), 0); y = y + np.where(k < 1, np.sign(y - (y0 + y1) / 2) * -qy * (1 - k), 0)      # заокруглені кути
    z = zray(P, I, x, y); gx, gy = ((zray(P, I, x + a, y + b) - zray(P, I, x - a, y - b)) / .008 for a, b in ((.004, 0), (0, .004))); gx, gy = np.nan_to_num(gx), np.nan_to_num(gy); n = nz(np.stack([-gx, -gy, np.ones_like(gx)], 1)); assert np.isfinite(z).all(), 'підсумок виступає за деталь'
    d = np.minimum(np.minimum(x - x0, x1 - x), np.minimum(y - y0, y1 - y)); t = np.where(d < 1e-6, -.0022, np.where(d < fl + 1e-6, .0012, .0012 + T * np.sqrt(np.clip(1 - (1 - np.clip((d - fl) / soft, 0, 1)) ** 2, 0, 1)))); V = np.stack([x, y, z], 1) + n * t[:, None]; m = X.shape[1]; Q = [(j * m + i, j * m + i + 1, (j + 1) * m + i + 1, (j + 1) * m + i) for j in range(X.shape[0] - 1) for i in range(m - 1)]; T_ = np.array([q for a, b, c, e_ in Q for q in (((a, b, c), (a, c, e_)) if ((V[a] - V[c]) ** 2).sum() < ((V[b] - V[e_]) ** 2).sum() else ((a, b, e_), (b, c, e_)))]); nn = len(V); G_ = V.reshape(X.shape[0], m, 3); arc = np.concatenate([np.cumsum(np.linalg.norm(np.diff(G_[::-1], axis=0), axis=2), axis=0)[::-1], np.zeros((1, m))]).ravel()
    return dict(P=V, U=np.zeros((nn, 2)), N=np.zeros((nn, 3)), B=np.tile(like['B'], (nn, 1)), M=np.tile(np.array([255, slot, like['M'][2], like['M'][3]], np.uint8), (nn, 1)), C=np.full(nn, -1), L=np.stack([x, arc, d], 1), part=np.full(nn, part), I=T_), n
SOFT = ('b_gp', 'b_torch', 'b_ifak', 'b_pm1', 'b_pm2', 'b_dump', 'b_rm', 'v2_gren_R', 'v2_util_R', 'v2_util_L')      # підсумки з клапаном — свої, решта з карт
def frame(P, belt=(.185, .140)):
    """осі підсумка на поясі: x уздовж пояса, y вгору, z назовні; центр і пів розміри"""
    c = (P.min(0) + P.max(0)) / 2; f = nz(np.array([c[0] / belt[0] ** 2, 0, c[2] / belt[1] ** 2])); up = np.array([0, 1., 0]); A = np.stack([np.cross(up, f), up, f], 1); q = P @ A; lo, hi = np.percentile(q, 4, axis=0), np.percentile(q, 96, axis=0); return A @ ((lo + hi) / 2), A, (hi - lo) / 2
def flap(h):
    """підсумок із клапаном-кришкою: м'який брусок, кришка на 1,6 мм ширша, верх трохи опуклий; L — місцеві осі"""
    w, H_, d = h; r = min(.016, w * .55, d * .55); yl = H_ * .10; q = lambda e, r_=r, k=1.: ring(w * k - e, d * k - e, max(r_ - e * .5, .003), 2); R = [(q(.0045, k=.94), -H_), (q(.0012), -H_ * .55), (q(.0014), yl), (q(-.0006), yl + .0002), (q(-.0010), (yl + H_) * .5), (q(.0002), H_ - .0100), (q(.0022), H_ - .0045), (q(.0060), H_ - .0012), (q(.0120), H_)]; V, T = loft(R); V[-1, 1] += .0022; return V, T
def cord(pts, rad, like, slot, part, k=6):
    """мотузка вздовж точок pts із радіусами rad, кінці закрито"""
    pts = np.array(pts, float); t = nz(np.gradient(pts, axis=0)); up = np.array([1., 0, 0]); V, T_ = [], []
    for i, p in enumerate(pts): a = nz(np.cross(t[i], up)); b = np.cross(t[i], a); V += [p + (a * np.cos(q) + b * np.sin(q)) * rad[i] for q in np.arange(k) / k * 2 * np.pi]
    for i in range(len(pts) - 1):
        for j in range(k): a, b = i * k + j, i * k + (j + 1) % k; T_ += [(a, b, a + k), (b, b + k, a + k)]
    for i, s in ((0, 1), (len(pts) - 1, -1)): V.append(pts[i]); T_ += [((i * k + (j + 1) % k), i * k + j, len(V) - 1)[::s] for j in range(k)]
    V, T_ = np.array(V), np.array(T_); f = np.cross(V[T_[:, 1]] - V[T_[:, 0]], V[T_[:, 2]] - V[T_[:, 0]]); c = V[T_].mean(1); ax = pts[np.linalg.norm(c[:, None] - pts[None], axis=2).argmin(1)]; fl_ = ((c - ax) * f).sum(1) < 0; T_[fl_] = T_[fl_][:, [0, 2, 1]]; n = len(V); return dict(P=V, U=np.zeros((n, 2)), N=np.zeros((n, 3)), B=np.tile(like['B'], (n, 1)), M=np.tile(np.array([255, slot, like['M'][2], like['M'][3]], np.uint8), (n, 1)), C=np.full(n, -1), L=V.copy(), part=np.full(n, part), I=T_)
def join(L):
    o, n = {k: [] for k in KEYS + ('I',)}, 0
    for g in L:
        for k in KEYS: o[k].append(np.asarray(g[k]))
        o['I'].append(np.asarray(g['I']) + n); n += len(g['P'])
    return {k: np.concatenate(v) for k, v in o.items()}
def normals_all(g):
    P, I = g['P'], g['I']; w = np.unique(np.round(P * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); f = nz(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])); a = np.zeros((w.max() + 1, 3))
    for i in range(3): p, q, r = P[I[:, i]], P[I[:, (i + 1) % 3]], P[I[:, (i + 2) % 3]]; an = np.arccos(np.clip((nz(q - p) * nz(r - p)).sum(1), -1, 1)); np.add.at(a, w[I[:, i]], f * an[:, None])
    return nz(a)[w]
EYE = np.array([0, 1.62, .16])
if __name__ == '__main__':
    out = sys.argv[1]; TG = float(sys.argv[2]) if len(sys.argv) > 2 else 1.; g = base2(); wc, names = named(g); g['part'] = wc; g['L'] = g['P'].copy(); mt = g['M'][:, 1]; gear = np.isin(mt, [6, 9, 10]) & (g['P'][:, 1] > .75); H = Hi(g, gear); isg = np.isin(g['C'], list(H.src)); pn = np.array(names)[wc]; ismag = np.char.startswith(pn.astype(str), 'v1_mag'); issf = np.isin(pn.astype(str), SOFT)
    def part(k): t = k[g['I']].all(1); v, r = np.unique(g['I'][t], return_inverse=True); return dict({q: g[q][v].copy() for q in KEYS}, I=r.reshape(-1, 3))
    isad = np.char.startswith(pn.astype(str), 'v1_admin'); adL = part(isad); a, b = part(~isg & ~ismag & ~isad & ~issf), part(isg & ~ismag & ~isad & ~issf); soft = [part(wc == c) for c in range(len(names)) if names[c] in SOFT]; mags = [part(wc == c) for c in range(len(names)) if names[c].startswith('v1_mag')]
    # тканина
    tolc = lambda p, mt: np.select([(p[:, 2] < -.03) & (p[:, 1] > .45), p[:, 1] > 1.0, p[:, 1] < .30, mt == 10], [.0035, .0014, .0007, .0006], .0009) * TOL; L0a = a['P'].copy(); ka = {k: a.pop(k) for k in ('L', 'part')}; a['L'] = ka['L']; refine(a, tolc, MINL); a.pop('open_', None); a.pop('L'); skirt(a); a['L'] = a['P'].copy(); a['part'] = np.full(len(a['P']), -1)      # назви тканині не потрібні: її фарба й викрійка лишаються старі
    print('тканина', flat(a))
    # спорядження: гострі ребра L0 — для кантів і строчок
    b['w'] = np.unique(np.round(b['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); E = sharp(b['P'], b['w'], b['I'], b['part']); adm = [c for c in range(len(names)) if names[c] == 'v1_admin']; s_ = np.isin(E[2], adm) & (E[3][:, 2] > .3) & (np.abs((E[3] * E[4]).sum(1)) < .8)
    def puff(L, fn, part):      # адмін-підсумок: м'яка подушка, а не дошка
        r = np.zeros(len(L)); k = np.isin(part, adm) & (fn[:, 2] > .55)
        if k.any() and s_.any(): d, _, _ = segd(L[k], E[0][s_], E[1][s_]); r[k] = .0050 * np.sqrt(np.clip(1 - (1 - np.clip(d / .017, 0, 1)) ** 2, 0, 1))
        return r
    tol = lambda p, n: (lambda v: np.clip(.0026 * np.linalg.norm(v, axis=1), .0008, .003) * np.where((nz(v) * n).sum(1) < -.35, 4, np.where((nz(v) * n).sum(1) < -.05, 2, 1)) * TG)(EYE - p); mnl = lambda p, n: (lambda v: np.clip(.034 * np.linalg.norm(v, axis=1), .008, .03) * np.where((nz(v) * n).sum(1) < -.35, 2.5, 1))(EYE - p)
    split(b, H, tol, mnl, puff=puff); T0, f0 = b['T0'], b['f0']; print('спорядження', flat(b))
    ex = []; pl = b['part'][b['I'][:, 0]]; pl = np.isin(pl, [c for c in range(len(names)) if names[c] == 'v1_front']); lk = dict(B=adL['B'][0], M=adL['M'][0]); cu, cn = cushion(b['P'], b['I'][pl], -.076, .076, 1.3605, 1.4025, .0105, lk, 6, adL['part'][0]); ex.append(cu); print('  адмін-підсумок', flat(cu))
    zl = lambda x, y: (lambda j: (cu['P'][j], cn[j]))(np.hypot(cu['L'][:, 0] - x, cu['L'][:, 1] - y).argmin()); p, q = zl(.054, .0115); s0 = p + q * .0006; dn_ = nz(np.array([.10, -1., .25])); ex.append(cord([s0, s0 + q * .0030 + dn_ * .003, s0 + q * .0040 + dn_ * .010, s0 + q * .0036 + dn_ * .019, s0 + q * .0034 + dn_ * .021, s0 + q * .0030 + dn_ * .033], [.0011, .0013, .0013, .0013, .0022, .0021], lk, 10, adL['part'][0]))
    AXS = np.zeros((len(names), 3, 3)); HS = np.zeros((len(names), 3))
    for m in soft:
        c, A, h = frame(m['P']); h = np.maximum(h * [.97, .98, .96], [.016, .030, .016]); V, T = flap(h); q = solid(V, T, c, A, dict(B=m['B'][0], M=m['M'][0]), 9, m['part'][0]); q['B'] = m['B'][((q['P'][:, None] - m['P'][None]) ** 2).sum(2).argmin(1)]; ex.append(q); AXS[m['part'][0]], HS[m['part'][0]] = A, h; print('  підсумок', names[m['part'][0]], c.round(3), 'пів розміри, см', (h * 100).round(1), 'трикутників', len(T))
    for m in mags: w = np.unique(np.round(m['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); c, A, h = obox(m['P'], w, m['I']); V, T = mag(h); ex.append(solid(V, T, c, A, dict(B=m['B'][0], M=m['M'][0]), 10, m['part'][0])); AXS[m['part'][0]], HS[m['part'][0]] = A, h; print('  магазин', c.round(3), 'пів розміри', h.round(4), 'трикутників', len(T))
    M_ = join([{k: a[k] for k in KEYS + ('I',)}, {k: b[k] for k in KEYS + ('I',)}] + ex); na, nb = len(a['I']), len(b['I']); M_['N'][len(a['P']):] = normals_all(dict(P=M_['P'][len(a['P']):], I=M_['I'][na:] - len(a['P']))); kind = np.zeros(len(M_['I']), int); kind[na:na + nb] = 1; kind[na + nb:] = 2      # 0 тканина · 1 спорядження з карт · 2 своє
    fl = np.zeros((len(M_['I']), 3)); fl[na:na + nb] = f0[T0]; np.savez(out, **M_, kind=kind, f0=fl, names=np.array(names), ea=E[0], eb=E[1], ep=E[2], en=E[3], em=E[4], ax=AXS, hs=HS); print('разом', flat(M_))
