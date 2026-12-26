# br3_tokens.py — фішка глядача на карті перед боєм: іграшковий пластиковий солдатик, одна форма на всіх (колір дає гра, view/tokens.js).
#   E:/Blender/blender.exe -b --factory-startup --python blender/br3_tokens.py -- [out=public/br3/data/tokens.bin] [near=402] [far=114] [look=шлях.png]
# Основа — наш боєць (br3_soldier*.py): ставимо в позу стрільця, зливаємо в одне тіло полем відстаней, рукавиці, ноги й черевики товстіші за життя; каска, гвинтівка й підставка — чисті форми.
# Файл «TKN2»: 2 × (точок u16, індексів u16) — зблизька й здалеку; далі для кожного рівня x[], y[], z[] i16 (/1000, висота фішки = 1), nx[], ny[], nz[] i8, затінення u8[], вирівнювання до 2, індекси різницями i16.
# Осі гри: Y догори, +X — куди цілиться, +Z — його правий бік; початок — середина низу підставки. look= — знімок обох рівнів у світлі гри.
import sys, os, math, struct, gzip
ARG = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; OPT = dict(a.split('=', 1) for a in ARG if '=' in a)
sys.argv = ['x']; os.environ.setdefault('BR3_SOLDIER', 'E:/KICKplay-work/br3/art/soldier'); __file__ = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'br3_anim.py')
exec(open(__file__, encoding='utf-8').read())
from functools import reduce; from mathutils import Vector; from mathutils.bvhtree import BVHTree; from mathutils.kdtree import KDTree
H_ = .0075; O_ = lambda k, d: float(OPT.get(k, d)); NEAR, FAR = int(O_('near', 402)), int(O_('far', 114)); SEG = (20, 11)
# ── поза за фото стрільців (ref/hold): рівна спина з легким нахилом від стоп, приклад у плечі, щока на прикладі, ствол на рівні очей, ліва рука витягнута під цівку, правий лікоть униз-убік, ноги широко ──
ap = lambda m, p: m[:3, :3] @ np.asarray(p, float) + m[:3, 3]
def fr3(z, y): z = nrm(z); x = nrm(np.cross(y, z)); return np.stack([x, np.cross(z, x), z], 1)
rx, ry, rz = (lambda a, i=i: rotm(((1, 0, 0), (0, 1, 0), (0, 0, 1))[i], a) for i in range(3)); mul = lambda *m: reduce(np.matmul, m)
M = np.stack([np.eye(4)] * 23); Jr = {n: np.array(HEAD[BI[n]], float) for n in BI}; hp = V(0, O_('hy', .03), O_('hipz', .815)); LEAN = O_('lean', 9); YAW = O_('yaw', 30)
def bone(n, R, at_): M[BI[n]][:3, :3] = R; M[BI[n]][:3, 3] = at_ - R @ Jr[n]
def fk(n, par, R): bone(n, R, ap(M[BI[par]], Jr[n]))
bone('hips', mul(rx(-4), rz(-14)), hp); fk('spine', 'hips', mul(rx(-LEAN * .8), ry(2), rz(-YAW * .75))); Rc = mul(rx(-LEAN), ry(3), rz(-YAW)); fk('chest', 'spine', Rc); fk('neck', 'chest', mul(rx(-O_('neck', 24)), ry(13), rz(-10))); fk('head', 'neck', mul(rx(-O_('nod', 5)), ry(O_('roll', 9)), rz(0)))
fk('clavR', 'chest', mul(Rc, rz(14), ry(-O_('shr', 12)))); fk('clavL', 'chest', mul(Rc, rz(-12), ry(7)))
HK = O_('head', 1.2); hj = ap(M[BI['head']], Jr['head']); Rh = M[BI['head']][:3, :3]; L_ = lambda x, y, z: hj + V(0, .004, .012) + Rh @ (V(x, y, z) * HK); eye = L_(.031, .112, .104); sr = ap(M[BI['clavR']], Jr['armR'])
g0 = V(eye[0] + O_('gx', .004), sr[1] + O_('butt', .075) + .35, eye[2] - O_('sight', .088)); Gn = np.eye(4); Gn[:3, 3] = g0          # g0 — вісь ствола; приклад кінчається на 35 см позаду
# кисті й пальці відносно зброї — хват нашої гвинтівки (рядки матриць 3×4)
REL = {'L': ([-.9289, .3383, -.1504, -.3739, .3698, .8291, -.4193, .608, -.0172, -.4451, -.8953, .9371], [-.6564, .5505, .5158, -.9602, .7513, .415, .5132, -.0315, .0684, .7244, -.686, .4719]),
       'R': ([-.3846, .4915, .7813, -.6939, -.1033, .8182, -.5656, .3361, -.9173, -.2983, -.2639, .6784], [-.3061, -.7476, .5894, -.2248, -.5516, .6439, .5302, -.495, -.7759, -.1629, -.6095, .9201])}
m34 = lambda q: np.vstack([np.array(q, float).reshape(3, 4), [0, 0, 0, 1]])
def two(s, names, a, w, pole):          # двокісткове: плече-лікоть-кисть чи стегно-коліно-стопа; pole — куди згин
    A, E, W_ = (Jr[n + s] for n in names); l1, l2 = np.linalg.norm(E - A), np.linalg.norm(W_ - E); d = w - a; D = min(np.linalg.norm(d), (l1 + l2) * .998); u = nrm(d); q = (l1 * l1 - l2 * l2 + D * D) / (2 * D); r = math.sqrt(max(0, l1 * l1 - q * q)); p = nrm(pole - u * (pole @ u)); e = a + u * q + p * r; u0 = nrm(W_ - A); p0 = nrm((E - A) - u0 * ((E - A) @ u0)); w = a + u * D
    for n, a0, a1, b0, b1 in ((names[0], A, E, a, e), (names[1], E, W_, e, w)): bone(n + s, fr3(b1 - b0, p) @ fr3(a1 - a0, p0).T, b0)
    return e, w, math.degrees(math.acos(max(-1, min(1, nrm(a - e) @ nrm(w - e)))))
AR, rep = {}, []
for s, pole in (('R', V(O_('rout', .42), -.10, -1)), ('L', V(O_('lout', -.12), 0, -1))):
    a = ap(M[BI['clav' + s]], Jr['arm' + s]); rel, rf = map(m34, REL[s]); T_ = np.eye(4)
    if s == 'L':          # ліву кисть сунемо вперед під цівку, поки лікоть не розігнеться до потрібного кута
        for y in np.arange(-.05, .22, .004):
            T_[1, 3] = y; w = ap(Gn @ T_ @ rel, Jr['handL']); l1, l2 = np.linalg.norm(Jr['foreL'] - Jr['armL']), np.linalg.norm(Jr['handL'] - Jr['foreL']); D = np.linalg.norm(w - a)
            if D >= math.sqrt(l1 * l1 + l2 * l2 - 2 * l1 * l2 * math.cos(math.radians(O_('lelb', 140)))): break
    H = Gn @ T_ @ rel; w = ap(H, Jr['hand' + s]); e, w2, an = two(s, ('arm', 'fore', 'hand'), a, w, nrm(pole)); H[:3, 3] += w2 - w; M[BI['hand' + s]] = H; M[BI['fing' + s]] = H @ np.linalg.inv(rel) @ rf; AR[s] = (a, e, w2); rep.append('%s: лікоть %.0f°, кисть уздовж ствола %.2f, лікоть нижче плеча на %.2f' % (s, an, (w2 - g0)[1], a[2] - e[2]))
FEET = dict(L=(-.150, O_('front', .40), 8), R=(.160, O_('back', -.40), 30)); ANK, LG = {}, {}
for s in 'LR':
    x, y, toe = FEET[s]; t = math.radians(toe) * (-1 if s == 'R' else 1); f = V(-math.sin(t), math.cos(t), 0); h = ap(M[BI['hips']], Jr['thigh' + s]); k, e, an = two(s, ('thigh', 'shin', 'foot'), h, V(x, y, Jr['foot' + s][2]), f); Rz = np.array(Matrix.Rotation(t, 3, 'Z')); ANK[s] = V(e[0], e[1], Jr['foot' + s][2]); LG[s] = (h, k, ANK[s], Rz); rep.append('%s: коліно %.0f°, стопа не дістає на %.3f' % (s, an, np.linalg.norm(e - ANK[s])))
    for n in ('foot', 'toe'): bone(n + s, Rz, ANK[s] - Rz @ Jr['foot' + s] + Rz @ Jr[n + s])
print('ТІЛО', '; '.join(rep), '| око', np.round(eye, 3), 'зброя', np.round(g0, 3), 'плече', np.round(sr, 3))
# ── сітки: одяг, рукавиці, черевики; дрібне зразу товще ──
lowbody(None, 0, ['h1', 'v1'], 0, name='q'); S = []
def grow(P, c, k): return c + (P - c) * np.asarray(k, float)
SKIP = ('headset', 'lens', 'h_strap', 'b_torch', 'v2_radio', 'spock', 'bflap')
for p in LODS['l'][0]:
    if p['grp'] not in (0, 2, 6) or any(p['name'].startswith(k) for k in SKIP): continue
    P = lbs(p['P'], p['W'], M); n = p['name']; F = p['F']; t = .010
    if n.startswith('glove'): s = n[-1]; P = grow(P, ap(M[BI['hand' + s]], HEAD[BI['hand' + s]]), 1.25); t = .006
    if n.startswith('boot'): e = ANK[n[-1]]; P = grow(P, V(e[0], e[1], 0), (1.3, 1.16, 1.12)); t = .008
    S.append((n, P, F, t))
# ── одне тіло: беззнакова відстань до всіх сіток, заливка зовні, розмиття — і знову відстань ──
lo, hi = V(-.52, -.80, -.12), V(.52, .98, 1.98); W = Grid(lo, hi, H_, .2); U = np.full(W.n, 1., np.float32); Tr = None
for n, P, F, t in S:
    F = np.asarray(F); tf = F if F.shape[1] == 3 else np.concatenate([F[:, :3], F[:, [0, 2, 3]]]); g = vdb.FloatGrid.createLevelSetFromPolygons(((P - lo) / H_).astype(np.float32), triangles=tf.astype(np.uint32), halfWidth=5.); A = np.full(W.n, 5., np.float32); g.copyToArray(A); U = np.minimum(U, np.abs(A) * H_ - t)
tk = Grid(lo, hi, H_, .2)
for s in 'LR':
    a, e, w = AR[s]; tk.cone(a, e, O_('ua', .064), .056, .02); tk.cone(e, w, .056, .046, .02); h, k, f, Rz = LG[s]; tk.cone(h + V(0, 0, .02), k, .094, .070, .03); tk.cone(k, f + V(0, 0, .03), .070, .056, .03)
    tk.ell(f + Rz @ V(0, -.022, -.045), (.058, .070, .070), .02, Rz); tk.ell(f + Rz @ V(0, .085, -.058), (.064, .125, .056), .03, Rz)          # п'ята й носок
tk.ell(g0 + V(-.004, (AR['L'][2] - g0)[1] + .066, -.046), (.054, .066, .050), .02); tk.ell(g0 + V(.006, -.088, -.088), (.050, .054, .062), .02)          # кулаки-рукавиці
U = np.minimum(U, tk.d)
def flood(free):
    O = np.zeros(free.shape, bool); O[0] = free[0]; O[-1] = free[-1]
    while True:
        k = O.sum()
        for a in range(3):
            X = np.moveaxis(O, a, 0); Y = np.moveaxis(free, a, 0)
            for i in range(1, X.shape[0]): X[i] |= X[i - 1] & Y[i]
            for i in range(X.shape[0] - 2, -1, -1): X[i] |= X[i + 1] & Y[i]
        if O.sum() == k: return O
def dil(O, n=1):
    for _ in range(n):
        R_ = O.copy()
        for a in range(3): X = np.moveaxis(O, a, 0); Y = np.moveaxis(R_, a, 0); Y[1:] |= X[:-1]; Y[:-1] |= X[1:]
        O = R_
    return O
def blur(A, s):
    r = int(math.ceil(s * 2.5)); k = np.exp(-.5 * (np.arange(-r, r + 1) / s) ** 2); k /= k.sum()
    for a in range(3): X = np.pad(A, [(r, r) if i == a else (0, 0) for i in range(3)], mode='edge'); A = sum(w * np.take(X, np.arange(i, i + A.shape[a]), axis=a) for i, w in enumerate(k)).astype(np.float32)
    return A
O = flood(U > 0); near = dil(O, 2); occ = np.where(near, np.clip(.5 - U / H_, 0, 1), 1).astype(np.float32); sm = .013 / H_; occ = blur(occ, sm)
g = vdb.FloatGrid(0.); g.copyFromArray(.5 - occ); p, _, q = g.convertToPolygons(isovalue=0., adaptivity=0.); q = outw(p.astype(float), q.astype(np.int64)); log('тіло', len(p), 'точок')
g = vdb.FloatGrid.createLevelSetFromPolygons(p.astype(np.float32), quads=q.astype(np.uint32), halfWidth=9.); A = np.full(W.n, 9., np.float32); g.copyToArray(A); W.d = A * H_
# ── голова, каска, підставка ──
K_ = lambda *r: V(*r) * HK
hd = Grid(lo, hi, H_, .2); hd.ell(L_(0, .012, .112), K_(.077, .096, .104), 0, Rh); hd.ell(L_(0, .050, .068), K_(.058, .058, .068), .03, Rh); hd.ell(L_(0, .082, .026), K_(.030, .026, .024), .025, Rh)
hd.cone(L_(0, .100, .106), L_(0, .118, .078), .010 * HK, .017 * HK, .012)          # ніс
for s_ in (1, -1): hd.ell(L_(s_ * .031, .112, .104), K_(.020, .018, .014), .012, Rh, 's'); hd.ell(L_(s_ * .078, .004, .088), K_(.014, .026, .036), .008, Rh)          # очниці, вуха
hd.box(L_(0, .112, .047), K_(.024, .012, .0045), .003, .008, Rh, 's')          # рот
hd.cone(L_(0, -.030, -.10), L_(0, -.004, .05), .066 * HK, .060 * HK, .03)          # шия
W.d = smin(W.d, hd.d, .012).astype(np.float32)
RH = K_(.124, .148, .122); hz = .164; hc = L_(0, -.002, hz); Rt = Rh @ rotm((1, 0, 0), -3); cut = .040 * HK
# підставка — чисте окреме кільце; тіло «розплавлене» до площини її верху: спідничка навколо черевиків, а рівне місце відрізаємо
BH, BL, BWd = .058, .70, .36; by = (ANK['L'][1] + ANK['R'][1]) / 2 + .055; TOP = .004
def biggest(n, F):
    """найбільша зв'язна частина: у тулубі лишалась друга, невидима оболонка й забирала п'яту частину трикутників"""
    E = np.concatenate([F[:, [i, (i + 1) % 4]] for i in range(4)]); p = np.arange(n)
    while True:
        a, b = p[E[:, 0]], p[E[:, 1]]; m = np.minimum(a, b); q = p.copy(); np.minimum.at(q, a, m); np.minimum.at(q, b, m); q = q[q]
        if (q == p).all(): break
        p = q
    u, k = np.unique(p[F[:, 0]], return_counts=True); return F[p[F[:, 0]] == u[k.argmax()]]
z = W.ax[2][None, None, :]; W.d = smin(W.d, np.broadcast_to(z - TOP, W.d.shape), .05).astype(np.float32); W.d = blur(W.d, .8)
P, F = W.mesh(); keep = (P[F][:, :, 2] > TOP + .0022).any(1); F = biggest(len(P), F[keep]); us = np.unique(F); mp = np.full(len(P), -1); mp[us] = np.arange(len(us)); P, F = P[us], mp[F]; inn = ((P[:, 0] / (BWd - .012)) ** 2 + ((P[:, 1] - by) / (BL - .012)) ** 2) > 1; log('тіло', len(P), 'точок, поза підставкою', int((inn & (P[:, 2] < TOP + .004)).sum()), 'висота', round(P[:, 2].max() + BH - TOP, 3))
N = W.grad(P, .010)
Tq = np.concatenate([F[:, :3], F[:, [0, 2, 3]]])
_q = (P - hc) @ Rt; _in = (_q[:, 2] > -cut + .012) & (((_q / RH) ** 2).sum(1) < .97); Tq = Tq[~_in[Tq].all(1)]          # череп під каскою не видно
# ── низькі рівні: тіло спрощуємо, решта — чисті форми; нормалі з високої, затінення променями ──
def mesh(P, F):
    me = bpy.data.meshes.new('m'); me.vertices.add(len(P)); me.vertices.foreach_set('co', np.asarray(P, np.float32).ravel()); n, k = F.shape; me.loops.add(n * k); me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel()); me.polygons.add(n); me.polygons.foreach_set('loop_start', np.arange(0, n * k, k, dtype=np.int32)); me.update(calc_edges=True); o = bpy.data.objects.new('m', me); bpy.context.scene.collection.objects.link(o); return o
def base(n):
    """овальна підставка: низ, бік, фаска, верх; кожна поверхня зі своїми нормалями"""
    V, G, I = [], [], []; b = .012
    def ring(k, zz, nz, nr):
        o = len(V)
        for i in range(n): a = i / n * math.tau; x, y = math.sin(a), math.cos(a); V.append((x * (BWd - k), by + y * (BL - k), zz)); r = Vector((x / BWd, y / BL, 0)).normalized(); G.append((r.x * nr, r.y * nr, nz))
        return o
    def quad(a, c): [I.extend(((a + i, a + (i + 1) % n, c + (i + 1) % n), (a + i, c + (i + 1) % n, c + i))) for i in range(n)]
    def cap(a, up): [I.append((a, a + i, a + i + 1) if up else (a, a + i + 1, a + i)) for i in range(1, n - 1)]
    lo = TOP - BH; q = math.sqrt(.5); u = ring(0, lo, -1, 0); s0 = ring(0, lo, 0, 1); s1 = ring(0, TOP - b, .30, .954); t = ring(b * 1.3, TOP, 1, 0)
    cap(u, True); quad(s0, s1); quad(s1, t); cap(t, False); V_, G_, T_ = np.array(V), np.array(G), np.array(I)
    c = np.cross(V_[T_[:, 1]] - V_[T_[:, 0]], V_[T_[:, 2]] - V_[T_[:, 0]]); f = np.einsum('ij,ij->i', c, G_[T_].mean(1)) < 0; T_[f] = T_[f][:, ::-1]; return V_, nrm2(G_), T_
class Shell:
    """чиста оболонка: точки з нормалями й трикутники; грані повертаємо назовні за нормалями"""
    def __init__(s): s.V, s.G, s.I = [], [], []
    def v(s, p, n): s.V.append(tuple(p)); s.G.append(tuple(n)); return len(s.V) - 1
    def out(s):
        V, G, I = np.array(s.V, float), nrm2(np.array(s.G, float)), np.array(s.I); c = np.cross(V[I[:, 1]] - V[I[:, 0]], V[I[:, 2]] - V[I[:, 0]]); f = np.einsum('ij,ij->i', c, G[I].mean(1)) < 0; I[f] = I[f][:, ::-1]; return V, G, I
def helmet(n, near):
    """каска: купол-еліпсоїд, відігнутий край, темний низ"""
    s, c, R, r = Shell(), hc, Rt, RH + .006; a0 = math.asin(-cut / r[2])          # широта зрізу
    L = [1.0, .52, .12, a0] if near else [.72, a0 * .5]; row = []; top = s.v(c + R @ np.array([0, 0, r[2]]), R @ np.array([0, 0, 1.])); W = lambda a: 1 + .05 * max(0, math.cos(a))
    for k, la in enumerate(L):
        o = []
        for i in range(n): a = (i + .5 * (k & 1)) / n * math.tau; e = np.array([math.sin(a) * math.cos(la), math.cos(a) * math.cos(la), math.sin(la)]); o.append(s.v(c + R @ (e * r), R @ (e / r)))
        row.append(o)
    k = len(L); lip = 1.085 if near else 1.10; o = [s.v(c + R @ np.array([math.sin(a) * r[0] * math.cos(a0) * lip, math.cos(a) * r[1] * math.cos(a0) * lip * W(a), -cut - .012]), R @ np.array([math.sin(a), math.cos(a), .15])) for a in [(i + .5 * (k & 1)) / n * math.tau for i in range(n)]]; row.append(o)
    u = [s.v(np.array(s.V[j]) - R @ np.array([0, 0, .010]), R @ np.array([0, 0, -1.])) for j in o]
    for i in range(n): s.I.append((top, row[0][i], row[0][(i + 1) % n]))
    for k in range(len(row) - 1):
        A, B = row[k], row[k + 1]
        for i in range(n):
            j = (i + 1) % n
            if k & 1: s.I += [(A[i], A[j], B[j]), (A[i], B[j], B[i])]
            else: s.I += [(A[i], A[j], B[i]), (A[j], B[j], B[i])]
    s.I += [(u[0], u[i], u[i + 1]) for i in range(1, n - 1)]
    return s.out()
def rifle(near):
    """гвинтівка з наших розмірів, потовщена по-іграшковому: ложа, корпус із цівкою, ствол із тупим дулом, магазин, прицільні"""
    s = Shell(); ax, up, sd = V(0, 1, 0), V(0, 0, 1), V(1, 0, 0); at = lambda y, x, h: g0 + ax * y + sd * x + up * h; dr = lambda y, x, h: ax * y + sd * x + up * h
    def prism(sec, caps=(1, 1), flat=False):          # sec: [(y, xc, zc, [(x, h) …])] — перерізи вздовж ствола; нормалі — від осі
        n = len(sec[0][3]); rows = []
        for y, xc, zc, q in sec: rows.append([s.v(at(y, xc + a, zc + b), dr(0, a, b)) for a, b in q])
        for A, B in zip(rows, rows[1:]):
            for i in range(n): j = (i + 1) % n; s.I += [(A[i], A[j], B[j]), (A[i], B[j], B[i])]
        for e, R_, sg in ((caps[0], sec[0], -1), (caps[1], sec[-1], 1)):
            if e: y, xc, zc, q = R_; o = [s.v(at(y, xc + a, zc + b), dr(sg, 0, 0)) for a, b in q]; s.I += [(o[0], o[i], o[i + 1]) for i in range(1, n - 1)]
    oc = lambda w, t, b, c: [(w, t - c), (w - c, t), (c - w, t), (-w, t - c), (-w, b + c), (c - w, b), (w - c, b), (w, b + c)]; bx = lambda w, t, b: [(w, t), (-w, t), (-w, b), (w, b)]; ng = lambda r, n: [(r * math.sin((i + .5) / n * math.tau), r * math.cos((i + .5) / n * math.tau)) for i in range(n)]
    if near:
        prism([(-.12, 0, 0, oc(.034, .040, -.058, .014)), (.10, 0, 0, oc(.036, .042, -.060, .014)), (.17, 0, 0, oc(.036, .040, -.048, .014)), (.40, 0, 0, oc(.031, .034, -.040, .014))])          # корпус і цівка
        prism([(-.350, 0, 0, bx(.026, .026, -.125)), (-.300, 0, 0, bx(.027, .030, -.112)), (-.10, 0, 0, bx(.024, .020, -.050))], (1, 0))          # приклад
        prism([(.39, 0, 0, ng(.0205, 6)), (.545, 0, 0, ng(.0205, 6))], (0, 0)); prism([(.535, 0, 0, ng(.029, 6)), (.625, 0, 0, ng(.029, 6))])          # ствол, дульний пристрій
    else:
        prism([(-.350, 0, 0, bx(.030, .028, -.125)), (-.11, 0, 0, bx(.034, .036, -.056)), (.40, 0, 0, bx(.032, .034, -.044))]); prism([(.39, 0, 0, ng(.027, 3)), (.625, 0, 0, ng(.030, 3))], (0, 1))
    def slab(q, w):          # пласка деталь у площині гвинтівки: контур (y, h) і півтовщина; нормалі — набік і назовні
        c = np.mean(q, 0); n = len(q)
        for sg in (1, -1): o = [s.v(at(y, sg * w, h), dr(0, sg, 0)) for y, h in q]; s.I += [(o[0], o[i], o[i + 1]) for i in range(1, n - 1)]
        for i in range(n): (y0, h0), (y1, h1) = q[i], q[(i + 1) % n]; e = np.array([h1 - h0, y0 - y1]); e = e if e @ (np.array([(y0 + y1) / 2, (h0 + h1) / 2]) - c) > 0 else -e; o = [s.v(at(y, x, h), dr(e[0], 0, e[1])) for y, h, x in ((y0, h0, w), (y1, h1, w), (y1, h1, -w), (y0, h0, -w))]; s.I += [(o[0], o[1], o[2]), (o[0], o[2], o[3])]
    if near:
        slab([(.052, -.05), (.122, -.05), (.150, -.150), (.196, -.232), (.128, -.262), (.082, -.170)], .024)          # магазин
        slab([(.345, .025), (.392, .025), (.384, .098), (.362, .098)], .011); slab([(-.06, .035), (.012, .035), (.000, .078), (-.048, .078)], .015)          # мушка й цілик
    else: slab([(.050, -.04), (.125, -.04), (.190, -.245), (.110, -.262)], .028); slab([(.335, .02), (.395, .02), (.372, .100)], .014)
    return s.out()
def dec(n, fat=0):
    o = mesh(P + N * fat, Tq); g = o.vertex_groups.new(name='w'); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = n / len(Tq); d.use_collapse_triangulate = True; e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = e.to_mesh(); m.calc_loop_triangles(); p = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('co', p); t = np.empty(len(m.loop_triangles) * 3, np.int32); m.loop_triangles.foreach_get('vertices', t); e.to_mesh_clear(); bpy.data.objects.remove(o); return p.reshape(-1, 3).astype(float), t.reshape(-1, 3)
kd = KDTree(len(P)); [kd.insert(p, i) for i, p in enumerate(P.tolist())]; kd.balance()
def norms(p, t, r):
    fn = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); vn = np.zeros_like(p); [np.add.at(vn, t[:, k], fn) for k in range(3)]; vn = nrm2(vn); out = np.zeros_like(p)
    for i, q in enumerate(p.tolist()):
        L = [j for _, j, _ in kd.find_range(q, r)] or [kd.find(q)[1]]; w = N[L]; w = w[(w @ vn[i]) > .1]; s = w.sum(0) if len(w) else vn[i]; out[i] = nrm2(nrm2(s) * .75 + vn[i] * .25)
    return out
bv = None; DIR = []; NR = 160
for i in range(NR): u, a = (i + .5) / NR, i * 2.399963; r = math.sqrt(u); DIR.append((r * math.cos(a), r * math.sin(a), math.sqrt(1 - u)))
hiV, hiT, o = [P], [Tq], len(P)
for V_, G_, I_ in (base(40), helmet(24, True), rifle(True)): hiV.append(V_); hiT.append(I_ + o); o += len(V_)
hiV, hiT = np.concatenate(hiV), np.concatenate(hiT); bv = BVHTree.FromPolygons(hiV.tolist(), hiT.tolist())
def ao(p, n):
    out = []; R = .75; g = TOP - BH
    for q, m in zip(p, n):
        w = Vector(m); X = w.orthogonal().normalized(); Y = w.cross(X); o = Vector(q) + w * .016; occ = 0
        for a, b, c in DIR:
            d = X * a + Y * b + w * c; h = bv.ray_cast(o, d, R); r = h[3] if h[0] is not None else 9
            if d.z < -.02: r = min(r, max(0, o.z - g) / -d.z)
            if r < R: occ += (1 - r / R) ** .8
        out.append(1 - occ / NR)
    return np.array(out)
S = 1 / (helmet(24, True)[0][:, 2].max() - TOP + BH); body, head = b'', b'TKN2'; rep, KEEP = [], []
for l, (n, r, fat) in enumerate(((NEAR, .022, .002), (FAR, .040, .011))):          # здалеку — трохи товстіший: тонке там зникає
    p, t = dec(n, fat); m = norms(p, t, r); q, g, i = [p], [m], [t]; cnt = [len(t)]; o = len(p)
    for V_, G_, I_ in (base(SEG[l]), helmet((13, 8)[l], l == 0), rifle(l == 0)): q.append(V_); g.append(G_); i.append(I_ + o); o += len(V_); cnt.append(len(I_))
    q, g, i = np.concatenate(q), np.concatenate(g), np.concatenate(i); A = ao(q, g); A = np.where(g[:, 2] < -.9, np.maximum(A, .6), A)          # спід видно, коли солдатик лежить
    # впорядкувати точки за першим ужитком: різниці індексів малі
    od = {}; [od.setdefault(int(k), len(od)) for k in i.ravel()]; inv = sorted(od, key=od.get); q, g, A = q[inv], g[inv], A[inv]; i = np.array([[od[int(k)] for k in f] for f in i])
    # осі гри: Y догори, +X — куди цілиться (Blender +Y), +Z — до глядача (правий бік бійця, Blender +X); висота = 1, низ підставки — нуль, середина підставки — початок
    GQ = np.stack([(q[:, 1] - by), q[:, 2] - (TOP - BH), q[:, 0]], 1) * S; GN = np.stack([g[:, 1], g[:, 2], g[:, 0]], 1); X = np.round(GQ * 1000).astype(np.int16); Y = np.round(GN * 127).astype(np.int8); D = np.diff(i.ravel(), prepend=0).astype(np.int16)
    KEEP.append((q, i, g)); head += struct.pack('<HH', len(q), i.size); body += b''.join(X[:, c].tobytes() for c in range(3)) + b''.join(Y[:, c].tobytes() for c in range(3)) + np.clip(np.round(A * 255), 0, 255).astype(np.uint8).tobytes(); body += b'\0' * (len(body) % 2) + D.tobytes(); rep.append('%s: %d тр. (тіло %d, підставка %d, каска %d, зброя %d), %d верш., x %.2f…%.2f z %.2f…%.2f y …%.2f' % (('зблизька', 'здалеку')[l], len(i), *cnt, len(q), GQ[:, 0].min(), GQ[:, 0].max(), GQ[:, 2].min(), GQ[:, 2].max(), GQ[:, 1].max()))
OUT = OPT.get('out', REPO + '/public/br3/data/tokens.bin'); open(OUT, 'wb').write(head + body); print('\n'.join(rep)); print('ФАЙЛ', OUT, len(head + body), 'стиснуто', len(gzip.compress(head + body, 9)), 'верх підставки', round(BH * S, 3))
if OPT.get('look'):          # обидва рівні поруч: збоку, з другого боку, згори, спереду
    m = bpy.data.materials.new('pl'); m.use_nodes = True; b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (.06, .30, .05, 1); b.inputs['Roughness'].default_value = .32; c = V(0, .06, .92)
    for l, (q, i, g) in enumerate(KEEP):
        clear(); game(230); bpy.context.scene.cycles.samples = 20; o = new_mesh('toy', q, i, smooth=True); o.data.normals_split_custom_set_from_vertices(g.tolist()); o.data.materials.append(m); ground((.35, .33, .28)).location.z = TOP - BH
        for k, (az, el) in enumerate(((90, 12), (-90, 12), (90, 45), (30, 30))): az, el = math.radians(az), math.radians(el); shot(OPT['look'].replace('.png', '_%d%d.png' % (l, k)), c + 4.4 * V(math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)), c, 26, (600, 640))
