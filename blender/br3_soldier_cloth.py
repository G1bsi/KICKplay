# br3_soldier_cloth.py — фініш одягу бійця br3: згладжена посадка, складки «пензлем», шви, накладні кишені, наколінники, шарф.
# Підключається з br3_soldier.py (exec). Результат: work/c_<річ>.npz — висока сітка + грубі відповідники для LOD0 з тими самими UV.
from mathutils.bvhtree import BVHTree
class Surf:
    """поверхня одягу за координатами викрійки (u, v у метрах)"""
    def __init__(s, P, F, UV, sel):
        f = F[sel]; s.q = P[f]; s.n = vnormals(P, F)[f]; s.uv = UV[sel]; s.F = f; v = np.concatenate([s.uv.reshape(-1, 2), np.zeros((f.size, 1))], 1); s.t = BVHTree.FromPolygons(v.tolist(), np.arange(f.size).reshape(-1, 4).tolist())
    def __call__(s, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float)); sh = u.shape; P = np.zeros((u.size, 3)); N = np.zeros((u.size, 3)); fi = np.zeros(u.size, int); X = np.stack([u.ravel(), v.ravel()], 1)
        for i, (a, b) in enumerate(X.tolist()):
            r = s.t.ray_cast((a, b, 1.), (0, 0, -1.))
            if r[0] is None: r = s.t.find_nearest((a, b, 0.)); X[i] = r[0][:2]
            fi[i] = r[2]
        q = s.uv[fi]; best = np.full(u.size, -9.)
        for a, b, c in ((0, 1, 2), (0, 2, 3)):                                           # барицентричні координати в обох трикутниках клітинки
            A, B, C = q[:, a], q[:, b], q[:, c]; d = (B[:, 0] - A[:, 0]) * (C[:, 1] - A[:, 1]) - (C[:, 0] - A[:, 0]) * (B[:, 1] - A[:, 1]); d = np.where(np.abs(d) < 1e-14, 1e-14, d)
            w1 = ((X[:, 0] - A[:, 0]) * (C[:, 1] - A[:, 1]) - (C[:, 0] - A[:, 0]) * (X[:, 1] - A[:, 1])) / d; w2 = ((B[:, 0] - A[:, 0]) * (X[:, 1] - A[:, 1]) - (X[:, 0] - A[:, 0]) * (B[:, 1] - A[:, 1])) / d; w0 = 1 - w1 - w2; m = np.minimum(np.minimum(w0, w1), w2); k = m > best; best[k] = m[k]
            for S, D in ((s.q, P), (s.n, N)): D[k] = (S[fi, a] * w0[:, None] + S[fi, b] * w1[:, None] + S[fi, c] * w2[:, None])[k]
        return P.reshape(sh + (3,)), nrm2(N).reshape(sh + (3,))
    def uv_of(s, p): d = ((s.q - np.asarray(p)) ** 2).sum(2); i = np.unravel_index(np.argmin(d), d.shape); return s.uv[i]
def gblur(A, it):
    for _ in range(it): B = np.pad(A, ((1, 1), (1, 1), (0, 0)), 'edge'); A = (B[:-2, 1:-1] + B[2:, 1:-1] + B[1:-1, :-2] + B[1:-1, 2:]) / 8 + A * .5
    return A
def solid(top, bot):
    """замкнене тіло з двох сіток (ny × nx × 3); перші вершини — верх"""
    ny, nx = top.shape[:2]; i = np.arange(ny * nx).reshape(ny, nx); f = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4); o = ny * nx; r = np.concatenate([i[0, :-1], i[:-1, -1], i[-1, :0:-1], i[:0:-1, 0]]); r2 = np.roll(r, -1)
    return np.concatenate([top.reshape(-1, 3), bot.reshape(-1, 3)]), np.concatenate([f, f[:, ::-1] + o, np.stack([r2, r, r + o, r2 + o], 1)])
def patch(S, c, w, h, T, res=.0032, lift=0., ang=0., cr=.012, er=.008, blur=8, lo=(2, 2), n=(0, 0), wav=.0012, seed=1, prof=None, shape=None):
    """накладна деталь на поверхні S: центр c (u, v), розмір w × h, товщина T (м), lift — над тканиною; повертає (hi, lo)"""
    def make(nx, ny, hi):
        if hi: x = np.linspace(-w / 2, w / 2, nx + 1); y = np.linspace(-h / 2, h / 2, ny + 1)
        else: e = min(er * 1.1, w * .2); x = np.concatenate([[-w / 2], np.linspace(-w / 2 + e, w / 2 - e, nx + 1), [w / 2]]); y = np.concatenate([[-h / 2], np.linspace(-h / 2 + e, h / 2 - e, ny + 1), [h / 2]])
        X, Y = np.meshgrid(x, y); X0, Y0 = X, Y
        if shape is not None: X, Y = shape(X / w * 2, Y / h * 2)                          # нестандартний контур: функція з квадрата −1..1
        ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang)); P, N = S(c[0] + X * ca - Y * sa, c[1] + X * sa + Y * ca)
        fx = np.linspace(-w / 2, w / 2, 25); fy = np.linspace(-h / 2, h / 2, 25); GX, GY = np.meshgrid(fx, fy)
        if hi: P = gblur(P, blur * 6); N = nrm2(gblur(N, blur * 8))
        ex, ey = w / 2 - np.abs(X0), h / 2 - np.abs(Y0); e = cr - np.hypot(np.maximum(cr - ex, 0), np.maximum(cr - ey, 0)); e = np.where((ex > cr) & (ey > cr), np.minimum(ex, ey), e); k = np.clip(e / er, 0, 1); r = np.sqrt(np.clip(1 - (1 - k) ** 2, 0, 1)); q = P.reshape(-1, 3)
        L = lift(X0, Y0) if callable(lift) else lift; t = T(X0, Y0) if callable(T) else T; t = t * (.10 + .90 * r)
        if hi and wav: t = t + wav * noise3(q, 38, seed, 2).reshape(X.shape) * r
        if hi and prof is not None: t = t + prof(X0, Y0, e)
        out = np.maximum(-e, 0)[..., None]; cc = P.mean((0, 1)); P = P + (cc - P) / np.maximum(np.linalg.norm(cc - P, axis=2, keepdims=True), 1e-6) * out     # заокруглені кути
        return (P + N * (L + t)[..., None], P + N * ((L if np.ndim(L) or L else 0) - (.003 if not np.ndim(L) and L == 0 else 0))[..., None] if np.ndim(L) else P + N * (L - (.003 if L == 0 else 0)), np.stack([X, Y], -1))
    a, b, _ = make(int(w / res), int(h / res), True); hi = solid(a, b); ah, bh = a, b; a, b, uv = make(lo[0], lo[1], False); e_ = min(er * 1.1, w * .2); x_ = np.concatenate([[-w / 2], np.linspace(-w / 2 + e_, w / 2 - e_, lo[0] + 1), [w / 2]]); y_ = np.concatenate([[-h / 2], np.linspace(-h / 2 + e_, h / 2 - e_, lo[1] + 1), [h / 2]])
    def smp(A):                                                                          # низька лежить точно на високій (та згладжена), тож кути не стирчать
        u, v = (x_ / w + .5) * (A.shape[1] - 1), (y_ / h + .5) * (A.shape[0] - 1); i, j = np.clip(u.astype(int), 0, A.shape[1] - 2), np.clip(v.astype(int), 0, A.shape[0] - 2); p, q = (u - i)[None, :, None], (v - j)[:, None, None]; return (A[j][:, i] * (1 - p) + A[j][:, i + 1] * p) * (1 - q) + (A[j + 1][:, i] * (1 - p) + A[j + 1][:, i + 1] * p) * q
    a, b = smp(ah), smp(bh); P, F = solid(a, b); ny, nx = a.shape[:2]; tn = (ny - 1) * (nx - 1); keep = np.concatenate([np.arange(tn), np.arange(2 * tn, len(F))]); F = F[keep]
    # UV грубої сітки: верх — план, борт — смужка назовні
    q = uv.reshape(-1, 2); th = float(np.mean(T(np.zeros(1), np.zeros(1)))) if callable(T) else T; out = nrm2(np.stack([np.where(np.isclose(np.abs(uv[..., 0]), np.abs(uv[..., 0]).max(), atol=1e-6), np.sign(uv[..., 0]), 0), np.where(np.isclose(np.abs(uv[..., 1]), np.abs(uv[..., 1]).max(), atol=1e-6), np.sign(uv[..., 1]), 0)], -1).reshape(-1, 2) + 1e-9); q2 = np.concatenate([q, q + out * max(.004, th * .8)]); return hi, (P, F, q2[F])
def fold(U, side, c, w, h, seed=0):
    """складка: крива Безьє c (3 точки в площині викрійки), ширина w, висота h; різкий гребінь і пологі боки"""
    t = np.linspace(0, 1, 24)[:, None]; a, b, d = (np.array(x, float) for x in c); q = (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * d; r = np.zeros(len(U)); m = ((U > q.min(0) - 5 * w) & (U < q.max(0) + 5 * w)).all(1); X = U[m]; D = np.full(len(X), 9.); T = np.zeros(len(X))
    for i in range(23):
        s = q[i + 1] - q[i]; k = np.clip(((X - q[i]) @ s) / (s @ s), 0, 1); e = np.linalg.norm(X - q[i] - k[:, None] * s, axis=1); g = e < D; D[g] = e[g]; T[g] = (i + k[g]) / 23
    tp = np.sin(np.pi * np.clip(T, 0, 1)) ** .7; x = D / w; r[m] = h * tp * (np.exp(-x * x * .9) * 1.25 - .55 * np.exp(-((x - 1.9) / 1.1) ** 2)); return r
def seam(d, w=.0022, h=.0012, st=.0045):
    """відстрочений шов: валик і два рядки стібків по боках"""
    return h * np.exp(-(d / (st * 1.5)) ** 4) - h * 1.3 * np.exp(-((np.abs(d) - st) / w) ** 2) - h * .8 * np.exp(-(d / (w * .7)) ** 2)
def levels(P, F, UV, tags, n):
    """гладкий поділ разом з UV й ознаками"""
    for _ in range(n): _, F2, UV, tags = subdiv(P, F, UV, tags); P, F = catmull(P, F)
    return P, F, UV, tags
def cpart(name, hi, lo, mat_, tag=''): return dict(name=name, P=hi[0], F=hi[1], lP=lo[0], lF=lo[1], lU=lo[2], mat=mat_, tag=tag)
def savec(n, parts): np.savez(WORK + '/c_' + n + '.npz', parts=np.array(parts, dtype=object)); log(n, [(p['name'], len(p['F']), len(p['lF'])) for p in parts])
def loadc(n): return list(np.load(WORK + '/c_' + n + '.npz', allow_pickle=True)['parts'])

def st_trfin():
    """штани: сідниці без «щілини», залами, шви, набедренні й задні кишені"""
    d = load('tr0_2'); e = load('tr1'); P, F, UV = e['P'], e['F'], d['UV']; tg = {k: d[k] for k in ('row', 'ease', 'side')}; b = body_sdf()[0]; L = Lap(len(P), edges_of(F)); N = vnormals(P, F)
    m = np.exp(-(P[:, 0] / .085) ** 2) * sst(.0, -.03, P[:, 1]) * sst(.80, .86, P[:, 2]) * sst(1.02, .97, P[:, 2]); P = L.smooth(P, 260, .5, m); q = b.at(P); P = P + N * np.maximum(.006 - q, 0)[:, None] * (m > .05)[:, None]; P = L.smooth(P, 3, .5, m)
    P, F, UV, tg = levels(P, F, UV, tg, 2); side = np.where(P[:, 0] > 0, 1, -1); U = np.zeros((len(P), 2)); U[F.ravel()] = UV.reshape(-1, 2); U = U * np.stack([side, 0 * side + 1], 1); fs = P[F].mean(1)[:, 0] > 0; N = vnormals(P, F); D = np.zeros(len(P)); rng = np.random.RandomState(5)
    lo = load('tr0_2'); SR, SL = Surf(P, F, UV, fs), Surf(P, F, UV * np.array([-1, 1]), ~fs)
    k = {n: SR.uv_of(p) for n, p in dict(cr=(.012, .06, .83), hf=(.10, .13, .93), hs=(.175, .02, .95), kn=(.12, .10, .51), ki=(.07, .09, .51), bt=(.06, -.14, .80), bo=(.17, -.06, .78), wf=(.06, .11, 1.03)).items()}; log('точки викрійки', {a: b_.round(3).tolist() for a, b_ in k.items()})
    for s in (1, -1):
        g = np.zeros(len(P)); j = lambda a: np.array(a) + rng.uniform(-.012, .012, 2)
        for i, (y, h, w) in enumerate(((-.075, .0030, .0075), (-.105, .0042, .0080), (-.140, .0046, .0085), (-.180, .0036, .0090), (-.225, .0030, .0100))):      # «вусики» від промежини до стегна
            a = k['cr'] + V(.012 + .004 * i, -.012 - .022 * i)[:2]; z = np.array([-.03 - .012 * i, y - .045]); g += fold(U, s, (j(a), j((a + z) / 2 + [0, -.018]), j(z)), w, h * rng.uniform(.8, 1.2))
        for i in range(4): a = k['bt'] + np.array([.02, -.030 * i]); z = np.array([.035, a[1] + .02 - .012 * i]); g += fold(U, s, (j(a), j((a + z) / 2 + [0, -.022]), j(z)), .009, .0034 * rng.uniform(.7, 1.2))                                              # під сідницею
        for i in range(5): x = rng.uniform(-.20, -.03); y = rng.uniform(-.36, -.24); a = np.array([x, y]); z = a + [rng.uniform(.03, .10), -rng.uniform(.09, .15)]; g += fold(U, s, (a, j((a + z) / 2), z), rng.uniform(.010, .015), rng.uniform(.0016, .0028))      # довгі діагоналі на стегні
        for i in range(4): x = rng.uniform(.03, .20); y = rng.uniform(-.46, -.33); a = np.array([x, y]); z = a + [rng.uniform(-.07, .07), -rng.uniform(.05, .10)]; g += fold(U, s, (a, j((a + z) / 2), z), rng.uniform(.009, .013), rng.uniform(.0018, .0030))
        D += g * (side == s)
    c = np.abs(P[:, 0]); D += seam(U[:, 0]) * (P[:, 2] > .26)                                                                                     # бічний шов
    pk = (U[:, 0] + .052) * .80 + (U[:, 1] + .085) * .35; D += seam(pk) * (U[:, 1] > -.165) * (U[:, 1] < -.035) - .0016 * sst(0, -.003, pk) * sst(-.03, -.003, pk) * (U[:, 1] > -.165) * (U[:, 1] < -.035)       # косі кишені
    fr = P[:, 1] > 0; D += seam(c, .002, .0011) * (P[:, 2] > .825) + .0011 * sst(.034, .031, c) * fr * (P[:, 2] > .87) * (P[:, 0] > 0) + seam(np.where(fr & (P[:, 0] > 0), np.hypot(np.maximum(.90 - P[:, 2], 0), c) - .032, 9), .0018, .0008)
    ky = k['kn'][1]; kx = (k['kn'][0] + k['ki'][0]) / 2; bx = np.maximum(np.abs(U[:, 0] - kx) - .088, np.abs(U[:, 1] - ky) - .125); D += .0013 * sst(.001, -.001, bx) - .0011 * np.exp(-((bx + .005) / .0018) ** 2)               # підсилення коліна
    D += .0005 * noise3(P, 60, 2, 2); P = P + N * D[:, None]; SR, SL = Surf(P, F, UV, fs), Surf(P, F, UV * np.array([-1, 1]), ~fs); parts = []
    for s, S in (('R', SR), ('L', SL)):
        c0 = np.array([.012, -.365]) if s == 'R' else np.array([.004, -.372]); pl = lambda X, Y, e_: -.0050 * np.exp(-(X / .0045) ** 2) * sst(.02, -.0, Y - .05) - .0022 * np.exp(-((e_ - .008) / .0020) ** 2)
        parts.append(cpart('cargo_' + s, *patch(S, c0, .165, .185, lambda X, Y: .013 + .010 * np.cos(X / .165 * np.pi) * np.cos(np.clip((Y + .03) / .185, -.5, .5) * np.pi), blur=10, seed=11 + (s == 'L'), wav=.0040, prof=pl, lo=(2, 2)), 'trousers', 'pocket')); parts[-1].update(zip(('lP', 'lF', 'lU'), patch(S, c0 + [0, .006], .172, .196, lambda X, Y: .0185 + .013 * np.cos(X / .172 * np.pi) * np.cos(np.clip((Y - .015) / .196, -.5, .5) * np.pi), blur=10, wav=0, er=.010, lo=(2, 2))[1]))          # низька — одна на кишеню й клапан
        parts.append(cpart('cflap_' + s, *patch(S, c0 + [0, .074], .172, .062, .0036, lift=lambda X, Y: .004 + .016 * np.cos(X / .172 * np.pi) * sst(.031, -.01, Y), blur=10, seed=13, wav=.0010, er=.003, prof=lambda X, Y, e_: -.0012 * np.exp(-((e_ - .006) / .0018) ** 2) + .0016 * (np.hypot(np.abs(X) - .052, Y + .014) < .0075), lo=(2, 1)), 'trousers', 'pocket'))
        b0 = np.array([.150, -.105]); parts.append(cpart('bflap_' + s, *patch(S, b0, .125, .050, .0034, lift=.0010, blur=9, seed=17, er=.003, prof=lambda X, Y, e_: -.0012 * np.exp(-((e_ - .006) / .0018) ** 2) + .0014 * (np.hypot(X, Y + .012) < .007), shape=lambda x, y: (x * .0625, y * .025 - .008 * (1 - np.abs(x)) * (y < 0) * -y)), 'trousers', 'pocket'))
    q = load('tr0_2'); g2 = catmull(e['P'], e['F'])[0] if False else None
    parts.insert(0, dict(name='trousers', P=P, F=F, UV=UV, mat='trousers', tag='', row=tg['row'], lP=P[:len(load('tr0_2')['P'])], lF=load('tr0_2')['F'], lU=load('tr0_2')['UV'])); savec('trousers', parts)
def st_vcl():
    """перегляд готового одягу"""
    clear(); b = load('body'); o = new_mesh('b', b['P'], b['F']); o.data.materials.append(mat('clay', (.42, .36, .31), .6))
    for n in ('trousers', 'jacket', 'scarf', 'knee'):
        if os.path.exists(WORK + '/c_' + n + '.npz'): addp([(p['name'], p['P'], p['F'], p['mat']) for p in loadc(n)])
    if os.path.exists(WORK + '/g_boots.npz'): addp(loadp('boots'))
    if os.environ.get('NB'): bpy.data.objects.remove(o)
    ground(); game(230); bpy.context.scene.cycles.samples = 48; z = float(os.environ.get('Z', '.62')); f = float(os.environ.get('FOV', '30'))
    for i, l in enumerate(((-1.6, 2.0, z + .2), (1.3, 2.2, z + .2), (1.7, -1.9, z + .2))): shot(SHOTS + '/k%d.png' % i, l, (0, 0, z), f, (900, 1000))
DO.update(trfin=st_trfin, vcl=st_vcl)

def hull_r(X, Y, th):
    """радіус опуклої оболонки контуру навколо (0,0) у напрямках th — пасок натягнутий, западин не обходить"""
    p = sorted(set(zip(X.round(6).tolist(), Y.round(6).tolist()))); cr = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); h = []
    for it in (p, p[::-1]):
        q = []
        for a in it:
            while len(q) > 1 and cr(q[-2], q[-1], a) <= 0: q.pop()
            q.append(a)
        h += q[:-1]
    h = np.array(h); a, b = h, np.roll(h, -1, 0); d = np.stack([np.cos(th), np.sin(th)], 1); e = b - a; den = d[:, None, 0] * e[None, :, 1] - d[:, None, 1] * e[None, :, 0]; den = np.where(np.abs(den) < 1e-12, 1e-12, den)
    t = (a[None, :, 0] * e[None, :, 1] - a[None, :, 1] * e[None, :, 0]) / den; u = (a[None, :, 0] * d[:, None, 1] - a[None, :, 1] * d[:, None, 0]) / den; ok = (u >= -1e-6) & (u <= 1 + 1e-6) & (t > 0); return np.where(ok, t, 0).max(1)
def bvh(*pf): v, f, n = [], [], 0; [(v.append(P), f.append(np.asarray(F) + 0), None) for P, F in pf]; o = 0; ff = []; [ff.extend((x + sum(len(a) for a in v[:i])).tolist()) for i, x in enumerate(f)]; return BVHTree.FromPolygons(np.concatenate(v).tolist(), ff)
def band(T, C, A, w, th, off=0., n=128, m=4, lo=14, hull=True, arc=None, R=.5, X=None, wav=0., prof=None, blur=2, box=False):
    """пасок навколо тіла T (BVH): центр C, вісь A, ширина w, товщина th; arc=(кут0, кут1) у градусах — лише дуга; кут 0 — вісь X"""
    A = nrm(A); X = nrm(V(1, 0, 0) - A * A[0]) if X is None else nrm(np.array(X) - A * (np.array(X) @ A)); Y = np.cross(A, X); full = arc is None; a0, a1 = (0, 360) if full else arc
    def ring(k, mm, hi):
        an = np.radians(np.linspace(a0, a1, k + 1)[:-1] if full else np.linspace(a0, a1, k + 1)); s = np.linspace(-w / 2, w / 2, mm + 1); fin = np.radians(np.linspace(a0, a1, 181)[:-1] if full else np.linspace(a0, a1, 181)); D = np.cos(fin)[:, None] * X + np.sin(fin)[:, None] * Y; rr = np.zeros((mm + 1, len(fin)))
        for j in range(mm + 1):
            for i in range(len(fin)): o = C + A * s[j] + D[i] * R; h = T.ray_cast(Vector(o), Vector(-D[i]), R); rr[j, i] = R - h[3] if h[0] is not None else np.nan
            v = rr[j]; bad = np.isnan(v); v[bad] = np.interp(np.nonzero(bad)[0], np.nonzero(~bad)[0], v[~bad]) if (~bad).any() else .1
            if hull: rr[j] = np.maximum(v, hull_r(v * np.cos(fin), v * np.sin(fin), fin) if full else v)
        rm = rr.max(0) if hull else rr.mean(0); lk = .72 if box else .35; rr = rr * lk + rm * (1 - lk)
        for _ in range(blur): rr = (np.roll(rr, 1, 1) + np.roll(rr, -1, 1)) / 4 + rr / 2 if full else np.concatenate([rr[:, :1], (rr[:, :-2] + rr[:, 2:]) / 4 + rr[:, 1:-1] / 2, rr[:, -1:]], 1)
        r = np.stack([np.interp(an, np.append(fin, 2 * np.pi) if full else fin, np.append(rr[j], rr[j, 0]) if full else rr[j]) for j in range(mm + 1)]); D = np.cos(an)[:, None] * X + np.sin(an)[:, None] * Y; e = np.minimum(np.arange(mm + 1), np.arange(mm + 1)[::-1]) / max(1, mm) * w; t = th * np.where(e < 1e-6, .55, 1.)[:, None] + np.zeros_like(r)
        if hi and prof is not None: t = t + prof(np.degrees(an)[None, :], s[:, None])
        if hi and wav: Q = C + A * s[:, None, None] + D[None] * r[..., None]; t = t + wav * noise3(Q.reshape(-1, 3), 45, 7, 2).reshape(t.shape)
        B = C + A * s[:, None, None] + D[None] * (r + off)[..., None]; return B + D[None] * t[..., None], B - D[None] * .001, an, s, r
    def close(top, bot, wrap):
        if wrap: top = np.concatenate([top, top[:, :1]], 1); bot = np.concatenate([bot, bot[:, :1]], 1)
        return top, bot
    a, b, *_ = ring(n, m * 2, True); P, F = solid(*close(a, b, full)); hi = (P, F if np.cross(P[F[0, 1]] - P[F[0, 0]], P[F[0, 2]] - P[F[0, 0]]) @ (P[F[0, 0]] - C) > 0 else F[:, ::-1])
    if box:                                                                              # підсумок: низька — коробка 4 × 4 точки на високій сітці, стінки до основи; розгортка хрестом
        an, s = np.radians(np.linspace(a0, a1, n + 1)), np.linspace(-w / 2, w / 2, m * 2 + 1); M_, n_ = len(s) - 1, len(an) - 1; j1, i1 = max(1, round(.15 * M_)), max(1, round(.17 * n_)); G = np.ix_([0, j1, M_ - j1, M_], [0, i1, n_ - i1, n_]); t, bt = a[G], b[G]; ht = np.linalg.norm(t - bt, axis=2); t = t + (t - bt) / np.maximum(ht, 1e-6)[..., None] * .0022; xm = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(t[1:3].mean(0), axis=0), axis=1))]); uv = np.stack(np.meshgrid(xm, s[[0, j1, M_ - j1, M_]]), -1); I = np.arange(16).reshape(4, 4); F, U = [], []
        for j in range(3):
            for i in range(3): F.append([I[j, i], I[j, i + 1], I[j + 1, i + 1], I[j + 1, i]]); U.append([uv[j, i], uv[j, i + 1], uv[j + 1, i + 1], uv[j + 1, i]])
        for L_, d in (([(0, i) for i in range(4)], (0, -1)), ([(i, 3) for i in range(4)], (1, 0)), ([(3, 3 - i) for i in range(4)], (0, 1)), ([(3 - i, 0) for i in range(4)], (-1, 0))):
            for p_, q_ in zip(L_[:-1], L_[1:]): F.append([I[q_], I[p_], I[p_] + 16, I[q_] + 16]); U.append([uv[q_], uv[p_], uv[p_] + np.array(d) * ht[p_], uv[q_] + np.array(d) * ht[q_]])
        P = np.concatenate([t.reshape(-1, 3), bt.reshape(-1, 3)]); F, U = np.array(F), np.array(U, float); ok = np.cross(P[F[4, 1]] - P[F[4, 0]], P[F[4, 2]] - P[F[4, 0]]) @ (P[F[4, 0]] - C) > 0; return hi, ((P, F, U) if ok else (P, F[:, ::-1], U[:, ::-1]))
    a, b, an, s, r = ring(lo, 1, False); a, b = close(a, b, full); ny, nx = a.shape[:2]; i = np.arange(ny * nx).reshape(ny, nx); f = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4); o = ny * nx; x = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(a[0], axis=0), axis=1))]); uv = np.stack(np.meshgrid(x, s), -1).reshape(-1, 2)
    P = np.concatenate([a.reshape(-1, 3), b.reshape(-1, 3)]); up = np.stack([i[-1, :-1], i[-1, 1:], i[-1, 1:] + o, i[-1, :-1] + o], 1); dn = np.stack([i[0, 1:], i[0, :-1], i[0, :-1] + o, i[0, 1:] + o], 1); q = np.concatenate([uv, uv + np.sign(uv[:, 1:]) * np.array([[0, th]])]); F = np.concatenate([f, up, dn]); U = q[F]
    if full: pass
    ok = np.cross(P[F[0, 1]] - P[F[0, 0]], P[F[0, 2]] - P[F[0, 0]]) @ (P[F[0, 0]] - C) > 0; return hi, ((P, F, U) if ok else (P, F[:, ::-1], U[:, ::-1]))

def st_jkfin():
    """куртка: планка, шви, манжети, латки на ліктях, кишені на плечах"""
    d = load('jk0_2'); e = load('jk1'); P, F, UV = e['P'], e['F'], d['UV']; isl = d['isl'] if len(d['isl']) == len(d['F']) else np.concatenate([d['isl']] * (len(d['F']) // len(d['isl']))); cut = d['jr'][F].mean(1) < 16.1; F, UV, isl = F[cut], UV[cut], isl[cut]; us = np.unique(F); mp = -np.ones(len(P), int); mp[us] = np.arange(len(us)); P, F = P[us], mp[F]; tg = {k: d[k][us] for k in ('jr', 'sr', 'ease')}; n0 = len(P); F0, UV0, isl0 = F, UV, isl; P, F, UV, tg = levels(P, F, UV, tg, 2); isl = np.concatenate([isl] * 16)
    # передпліччя: у симуляції зайва довжина лягає рівними хвилями («зебра») — дрібні гасимо вдвічі, великі лишаємо
    sm = Lap(len(P), edges_of(F)).smooth(P, 90, .5); q = np.zeros(len(P))
    for g, n in ((1, 'R'), (-1, 'L')): E_, H_ = J['fore' + n], J['hand' + n]; ax = nrm(H_ - E_); t = (P - E_) @ ax; q = np.maximum(q, sst(.02, .08, t) * sst(.245, .205, t) * (P[:, 0] * g > .1) * (tg['sr'] > .02))
    P = P + (sm - P) * (.76 * q)[:, None]
    for g, n in ((1, 'R'), (-1, 'L')): E_, H_ = J['fore' + n], J['hand' + n]; ax = nrm(H_ - E_); t = (P - E_) @ ax; v_ = P - E_ - t[:, None] * ax; r_ = np.linalg.norm(v_, axis=1); k_ = sst(.160, .205, t) * (P[:, 0] * g > .1) * (tg['sr'] > .02); P = P + v_ * (k_ * (np.minimum(r_, .0345 + .16 * np.maximum(r_ - .0345, 0)) / np.maximum(r_, 1e-6) - 1))[:, None]          # манжета облягає зап'ясток, а не стирчить крилом
    U = np.zeros((len(P), 2)); tr = isl < 2; U[F[~tr].ravel()] = UV[~tr].reshape(-1, 2); UT = np.zeros((len(P), 2)); UT[F[tr].ravel()] = UV[tr].reshape(-1, 2); sl = tg['sr'] > .02; jr = tg['jr']; N = vnormals(P, F); D = np.zeros(len(P)); Ns = float(d['Ns']); fr = (P[:, 1] > .0) & ~sl; s = np.where(P[:, 0] > 0, 1, -1); c = np.abs(P[:, 0])
    D += .0014 * sst(.0185, .0165, c) * fr + seam(c - .013, .0016, .0008, .0001) * fr - .0016 * np.exp(-(c / .0022) ** 2) * fr                                                         # планка
    D += (seam(U[:, 1] + .004, .0018, .0010) * sl)                                                                                                                                       # пройма
    v = U[:, 1]; lo_ = v[sl].min(); cf = v - (lo_ + .058); D += sl * (.0013 * sst(.001, -.001, cf) - .0012 * np.exp(-((cf + .005) / .0018) ** 2) - .0010 * np.exp(-((v - lo_ - .006) / .0018) ** 2))        # манжета
    D += ~sl * (-.0011 * np.exp(-((jr - .30) / .04) ** 2) * 1.); D += seam((jr - 12.6) * .03, .0018, .0009) * ~sl * (P[:, 1] < 0)                                                                 # низ, кокетка
    for g in (1, -1):
        E = J['foreR' if g > 0 else 'foreL']; S_ = Surf(P, F, UV, isl == (2 if g > 0 else 3)); q = S_.uv_of(E + V(.02 * g, -.07, -.02)); r = np.hypot((U[:, 0] - q[0]) / .062, (U[:, 1] - q[1]) / .095); m = sl & (s == g); D += m * (.0012 * sst(1.01, .99, r) - .0011 * np.exp(-((r - .93) / .022) ** 2))
    # складки пензлем: віялом від пахви до пояса, від плеча до грудей, напуск над поясом; спереду й ззаду, права й ліва різні
    rng = np.random.RandomState(9); XZ = P[:, [0, 2]]; ny = N[:, 1]
    for g in (1, -1):
        for back in (0, 1):
            q = np.zeros(len(P)); j = lambda x, z, a=.008: np.array([g * x, z]) + rng.uniform(-a, a, 2)
            for i in range(5): z0 = 1.345 - .020 * i; q += fold(XZ, g, (j(.158, z0), j(.105, z0 - .030 - .016 * i), j(.045 + .012 * i, z0 - .075 - .030 * i, .015)), rng.uniform(.0070, .0105), rng.uniform(.0026, .0044))
            for i in range(3): q += fold(XZ, g, (j(.118 - .02 * i, 1.455), j(.095 - .025 * i, 1.415), j(.105 - .035 * i, 1.365)), .0085, rng.uniform(.0018, .0030))
            for i in range(4 if back else 6): x = (.016 + .040 * i if back else .012 + .026 * i) + rng.uniform(-.009, .009); q += fold(XZ, g, (j(x, 1.040, .006), j(x + rng.uniform(-.024, .016), 1.082), j(x + rng.uniform(-.045, .025), rng.uniform(1.095, 1.185))), rng.uniform(.0065, .0125), rng.uniform(.0012, .0030) if back else rng.uniform(.0022, .0042))
            for i in range(3): z0 = 1.085 + .034 * i; q += fold(XZ, g, (j(.165, z0), j(.120, z0 - .010), j(.060, z0 + .008, .012)), rng.uniform(.008, .011), rng.uniform(.0026, .0040))
            for i in range(4): x = .02 + .035 * i; q += fold(XZ, g, (j(x, 1.005, .003), j(x + rng.uniform(-.01, .015), .965), j(x + rng.uniform(-.015, .025), rng.uniform(.905, .935))), rng.uniform(.007, .010), rng.uniform(.0022, .0036))
            D += q * ~sl * (sst(.05, -.25, ny) if back else sst(-.05, .25, ny)) * (P[:, 0] * g > -.03) * (1 - .8 * np.exp(-(c / .014) ** 2) * (1 - back))
    # напуск над ременем: тканину витягли з-під пояса, вона нависає — без цього талія пісочним годинником; вище 1.11 форму тримає плитоноска
    an = np.arctan2(P[:, 1] + .01, P[:, 0]); z_ = P[:, 2]; bl = sst(1.046, 1.072, z_) * sst(1.150, 1.092, z_) * (.80 + .35 * noise3(np.stack([np.cos(an), np.sin(an), an * 0], 1), 3.1, 21, 2)); D += ~sl * bl * (.021 - .006 * np.exp(-(c / .05) ** 2) * (P[:, 1] > 0))
    for g in (1, -1):                                                                                                                                                                    # плече: від пройми вниз по рукаву
        m = sl & (s == g); q = np.zeros(len(P)); u0, u1 = np.percentile(U[m, 0], [2, 98]); w = u1 - u0
        for i in range(9): a = np.array([u0 + w * (i + rng.uniform(.2, .8)) / 9, rng.uniform(-.030, -.008)]); b_ = a + [rng.uniform(-.03, .03), -rng.uniform(.05, .13)]; q += fold(U, g, (a, (a + b_) / 2 + rng.uniform(-.012, .012, 2), b_), rng.uniform(.0065, .010), rng.uniform(.0022, .0038))
        D += q * m
    D += .0004 * noise3(P, 60, 4, 2); P = P + N * D[:, None]; parts = []
    bg = body_sdf()[0]; w = sst(12.6, 14.9, jr) * ~sl; m = w > 0; P[m] -= bg.grad(P[m]) * ((bg.at(P[m]) - .0055 + .0050 * sst(14.6, 16, jr[m])) * w[m])[:, None]                                                          # горловина прилягає до шиї
    if os.path.exists(WORK + '/form.npz'):                                                                                                                                              # тканина не вища за 17 мм над формою під плитами й 11 мм під боковим паском: складки лишаються, крізь плитоноску нічого не лізе
        f = body_sdf('form')[0]; m = ~sl & (P[:, 2] > 1.06) & (P[:, 2] < 1.47); q = f.at(P[m]); a_ = sst(.110, .150, np.abs(P[m, 0])); z_ = P[m, 2]; L_ = .017 - .006 * a_; q2 = np.where(q > .5 * L_, L_ * (1 - .5 * np.exp(-np.maximum(q / L_ - .5, 0) / .5)), q); k = sst(1.080, 1.110, z_) * (sst(1.455, 1.425, z_) * (1 - a_) + sst(1.275, 1.235, z_) * a_); P[m] -= f.grad(P[m]) * ((q - q2) * k)[:, None]
    for g, n in ((1, 'R'), (-1, 'L')):
        S_ = Surf(P, F, UV, isl == (2 if g > 0 else 3)); A, E = J['arm' + n], J['fore' + n]; ax = nrm(E - A); o = nrm(V(g, .12, 0) - ax * (V(g, .12, 0) @ ax)); q = S_.uv_of(A + (E - A) * .47 + o * .062); log('кишеня', n, q.round(3))
        parts.append(cpart('spock_' + n, *patch(S_, q, .118, .135, lambda X, Y: .007 + .007 * np.cos(X / .118 * np.pi) * np.cos(np.clip(Y / .135, -.5, .5) * np.pi), blur=10, seed=31 + g, wav=.0030, prof=lambda X, Y, e_: -.0020 * np.exp(-((e_ - .008) / .0020) ** 2)), 'jacket', 'pocket')); parts[-1].update(zip(('lP', 'lF', 'lU'), patch(S_, q + [0, .004], .124, .144, lambda X, Y: .0125 + .009 * np.cos(X / .124 * np.pi) * np.cos(np.clip((Y - .008) / .144, -.5, .5) * np.pi), blur=10, wav=0, er=.008, lo=(2, 2))[1]))
        parts.append(cpart('sflap_' + n, *patch(S_, q + [0, .052], .124, .050, .0032, lift=lambda X, Y: .003 + .010 * np.cos(X / .124 * np.pi) * sst(.025, -.01, Y), blur=10, seed=33, wav=.0010, er=.003, prof=lambda X, Y, e_: -.0011 * np.exp(-((e_ - .006) / .0018) ** 2), lo=(2, 1)), 'jacket', 'pocket'))
        parts.append(cpart('sloop_' + n, *patch(S_, q + [0, -.012], .082, .052, .0016, lift=lambda X, Y: .0088 + .007 * np.cos(X / .118 * np.pi) * np.cos((Y - .012) / .135 * np.pi), blur=10, seed=35, wav=.0004, er=.002, lo=(1, 1)), 'velcro', 'velcro'))
    parts.insert(0, dict(name='jacket', P=P, F=F, UV=UV, isl=isl, jr=tg['jr'], sr=tg['sr'], mat='jacket', tag='', lP=P[:n0], lF=F0, lU=UV0, lisl=isl0, ljr=tg['jr'][:n0], lsr=tg['sr'][:n0])); savec('jacket', parts)
def st_scarf():
    """шарф-труба: 24 см тканини, зібрані на 11 см шиї, тканинна симуляція над коміром"""
    b = load('body'); j = loadc('jacket')[0]; T = bvh((b['P'], b['F'])); n, m = 36, 18; an = np.arange(n) / n * 2 * np.pi; D = np.stack([np.sin(an), np.cos(an), 0 * an], 1); P = []; tp = []
    ztop = 1.600 - .042 * np.maximum(np.cos(an), 0) - .008 * np.maximum(-np.cos(an), 0); cy = np.linspace(-.012, -.024, m + 1)
    for i in range(m + 1):
        t = i / m; z = ztop - .245 * t; r = np.interp(t, [0, .3, .7, 1], [.0, .008, .020, .030]); q = []
        for k in range(n):
            zz = ztop[k] - .10 * t; o = V(0, -.012, zz) + D[k] * .4; h = T.ray_cast(Vector(o), Vector(-D[k]), .4); rad = .4 - h[3] if h[0] is not None else .07; rad = min(rad, .098); q.append(V(0, -.012, 0) + D[k] * (rad + .006 + r) + V(0, 0, z[k]))
        P.append(q)
    P = np.array(P).reshape(-1, 3); I = np.arange((m + 1) * n).reshape(m + 1, n); I2 = np.roll(I, -1, 1); F = np.stack([I[:-1], I2[:-1], I2[1:], I[1:]], -1).reshape(-1, 4); F = F if np.cross(P[F[0, 1]] - P[F[0, 0]], P[F[0, 2]] - P[F[0, 0]]) @ D[0] > 0 else F[:, ::-1]
    u = np.arange(n + 1) * .56 / n; vv = -np.arange(m + 1) * .245 / m; UV = np.array([[(u[k], vv[i]), (u[k + 1], vv[i]), (u[k + 1], vv[i + 1]), (u[k], vv[i + 1])] for i in range(m) for k in range(n)]); UV = UV if F[0, 1] == I2[0, 0] else UV[:, ::-1]; row = np.repeat(np.arange(m + 1), n).astype(float); col = np.tile(np.arange(n), m + 1).astype(float)
    P, F, UV, tg = subdiv(P, F, UV, dict(row=row)); rest = P.copy(); rest[:, :2] = (rest[:, :2] - V(0, -.015)[:2]) * 1.10 + V(0, -.015)[:2]; pin = (tg['row'] < .01).astype(float); P0 = P + vnormals(P, F) * (.004 * noise3(P, 18, 6))[:, None] * (1 - pin)[:, None]; T2 = P.copy(); lowr = tg['row'] > m - .01; pin2 = pin + lowr; Tt = P.copy(); Tt[lowr, 2] += .118; Tt[lowr, :2] = (P[lowr, :2] - V(0, -.018)[:2]) * 1.02 + V(0, -.018)[:2]
    jv, jf = j['lP'], j['lF']; clear(); R = cloth(P0, F, pin2, [(1, P), (30, Tt), (45, Tt)], [(b['P'][::1], b['F'], None), (jv, jf, None)], 45, mass=.3, stiff=25, comp=5, shear=4, bend=8., q=6, dist=.003, selfd=.005, fric=30, rest=rest); Q = R[45]
    A, G, UV2, tg = levels(Q, F, UV, tg, 2); A = A + vnormals(A, G) * (.0005 * noise3(A, 90, 3, 2))[:, None]; savec('scarf', [dict(name='scarf', P=A, F=G, UV=UV2, mat='scarf', tag='', lP=Q, lF=F, lU=UV)])
def st_knee():
    """наколінники: щиток, м'яка основа, два паски"""
    t = loadc('trousers')[0]; P, F, UV = t['P'], t['F'], t['UV']; fs = P[F].mean(1)[:, 0] > 0; ls = t['lP'][t['lF']].mean(1)[:, 0] > 0; parts = []
    for n, S in (('R', Surf(P, F, UV, fs)), ('L', Surf(P, F, UV * np.array([-1, 1]), ~fs))):
        g = 1 if n == 'R' else -1; K = J['shin' + n]; T = bvh((t['lP'], t['lF'][ls if g > 0 else ~ls])); c = (S.uv_of(K + V(.045 * g, .085, .0)) + S.uv_of(K + V(-.03 * g, .085, .0))) / 2 + [0, -.004]
        sh = lambda x, y: (x * .074 * (1 - .16 * np.abs(y) ** 3 - .10 * (y < 0) * y * y), y * .100 * (1 - .10 * x * x)); rb = lambda X, Y, e_: .0045 * sst(.0095, .0125, e_) * (1 - .0 * X) - .0030 * np.exp(-((np.abs(Y + .5 * np.abs(X) * 0) - .026) / .0028) ** 2) * sst(.010, .014, e_) + .0030 * np.exp(-((e_ - .012) / .004) ** 2)
        parts.append(cpart('kfoam_' + n, *patch(S, c, .148, .200, lambda X, Y: .011 + .004 * np.cos(X / .148 * np.pi), blur=26, er=.010, wav=.0006, shape=sh, seed=41, lo=(2, 2)), 'foam', 'knee'))
        parts.append(cpart('kcap_' + n, *patch(S, c + [0, .002], .112, .150, lambda X, Y: .010 + .010 * np.cos(X / .112 * np.pi) * np.cos(Y / .150 * np.pi * .8), lift=.0125, blur=30, er=.010, wav=0, shape=lambda x, y: (x * .056 * (1 - .14 * np.abs(y) ** 3), y * .075 * (1 - .10 * x * x)), prof=rb, seed=43, lo=(2, 3)), 'pad', 'knee')); q_ = parts.pop(); hi_ = parts[-1]; hi_.update(zip(('lP', 'lF', 'lU'), patch(S, c, .150, .202, lambda X, Y: .0135 + .0215 * sst(1.0, .55, np.hypot(X / .075, Y / .101) ** 1.6), blur=26, er=.010, wav=0, shape=sh, lo=(3, 4))[1])); parts.append(q_)          # одна низька чаша на основу й щиток
        for z, w, tl in ((.418, .030, 8), (.592, .026, -10)):
            C, A = leg_axis(V(K[0], K[1], z)[None], n); parts.append(cpart('kstrap%d_%s' % (z * 1000, n), *band(T, C[0], rot((1, 0, 0), tl) @ -A[0], w, .0026, .0005, n=110, lo=10, R=.16, wav=.0006, prof=lambda a, s_: .0005 * np.cos(s_ / .0035 * np.pi)), 'web', 'knee'))
    savec('knee', parts)
DO.update(jkfin=st_jkfin, scarf=st_scarf, knee=st_knee)
