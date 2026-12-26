# br3_soldier_gear.py — високополігональне спорядження бійця br3 (SDF): черевики, наколінники, ремінь, плитоноска, шоломи, голова, рюкзаки.
# Підключається з br3_soldier.py (exec); окремо не запускається. Кожна деталь — функція, що повертає [(ім'я, точки, грані, матеріал)].
def rib(x, c, w, h): return h * np.exp(-((x - c) / w) ** 2)
def ridged(P, sc, seed, stretch=(1, 1, 1)): return 1 - np.abs(noise3(P * np.array(stretch), sc, seed, 3))
def groove(d, a, w, h):
    """вузька борозна (шов) уздовж нульової лінії поля a"""
    return d + h * np.exp(-(a / w) ** 2)
def fine(P, F, disp=None, it=1, l=.35):
    L = Lap(len(P), edges_of(F)); P = L.smooth(P, it, l, taubin=True) if it else P
    if disp is not None: P = P + vnormals(P, F) * disp(P)[:, None]
    return P
def sub(P, lo, hi, m=0.): return ((P > np.array(lo) - m) & (P < np.array(hi) + m)).all(1)
class Loc:
    """місцева система: поворот R (стовпці — осі) і початок o; to — у світ, fr — зі світу"""
    def __init__(s, o, R): s.o = np.array(o, float); s.R = np.array(R, float)
    def to(s, P): return np.asarray(P) @ s.R.T + s.o
    def fr(s, P): return (np.asarray(P) - s.o) @ s.R
def flipx(parts): return [(n[:-1] + 'L' if n.endswith('R') else n, mir(P), F[:, ::-1], m) for n, P, F, m in parts]

# ── черевики: місцеві осі x назовні, y уперед, z угору; початок — підлога під щиколоткою ──
def boot_loc(): f = FOOT_DIR; return Loc((J['footR'][0], J['footR'][1], 0), np.stack([np.array([f[1], -f[0], 0]), f, V(0, 0, 1)], 1))
def plan_d(X, Y, grow=0.):
    """відстань у плані до обрису підошви"""
    d = None
    for a, b, r1, r2 in (((-.001, -.046), (.003, .030), .0375, .0345), ((.003, .030), (.0035, .112), .0345, .0505), ((.0035, .112), (-.006, .166), .0505, .043), ((-.006, .166), (-.012, .180), .043, .034)):
        a, b = np.array(a), np.array(b); ab = b - a; L = np.linalg.norm(ab); u = ab / L; x, y = X - a[0], Y - a[1]; t = x * u[0] + y * u[1]; q = np.abs(x * -u[1] + y * u[0]); s = (r1 - r2) / L; c = math.sqrt(1 - s * s); k = q * -s + t * c
        e = np.where(k < 0, np.hypot(q, t) - r1, np.where(k > c * L, np.hypot(q, t - L) - r2, q * c + t * s - r1)); d = e if d is None else smin(d, e, .012)
    return d - grow
def boot():
    h = .00125; g = Grid((-.075, -.105, -.004), (.075, .235, .275), h); X, Y, Z = (np.broadcast_to(a, g.n) for a in g.xyz((slice(None),) * 3)); Lb = boot_loc(); u = (J['shinR'] - J['footR']) @ Lb.R; u = u / u[2]; pd = plan_d(X, Y)
    toe = sst(.10, .20, Y); lift = .010 * toe ** 1.5; zs = .031 - .008 * sst(-.02, .08, Y) + lift                    # верх підошви, підйом носка
    # верх: колодка (обрис у плані × профіль підйому) + халява
    sh = lambda z: V(u[0] * (z - .098), u[1] * (z - .098) - .008, z); ty = np.interp(Y[0, :, 0], [-.10, -.05, 0, .035, .07, .105, .14, .17, .20], [.105, .125, .138, .124, .102, .082, .0725, .068, .060])[None, :, None]
    low = -smin(-(pd + .0025 + .30 * np.maximum(Z - .050, 0) + .10 * np.maximum(.10 - Y, 0) * sst(.05, .12, Z)), -(Z - ty) * .86, .034)
    g.cone(sh(.09), sh(.150), .0405, .0410, .01, (.94, 1.10, (0, 1, 0))); g.cone(sh(.150), sh(.250), .0410, .0505, .02, (.95, 1.08, (0, 1, 0))); g.ell((0, -.047, .058), (.0345, .034, .040), .015); d = smin(g.d, low, .030)
    d = np.maximum(d, zs - .006 - Z); top = sh(.250); d = np.maximum(d, Z - .252 - .10 * (Y - top[1]))
    P3 = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1); nz = lambda sc, sd, st=(1, 1, 1): noise3(P3 * np.array(st), sc, sd, 2).reshape(g.n)
    ax = X - u[0] * (Z - .098) * (Z > .098); yf = np.where(Z < .115, .062 + (.115 - Z) * 1.35, .036 + u[1] * (Z - .098)); st_ = np.abs(ax)                                # yf — лінія підйому спереду
    cap = Y - .122 - .8 * (Z - .04) - 7 * X * X; heel = -(Y + .016 + .40 * (Z - .05)); eye = np.maximum(st_ - .037, -(Y - yf + .055)); ny = np.maximum(np.maximum(-(eye - .002), -(Y + .034 - u[1] * (Z - .098))), np.maximum(.128 - Z, Z - .222)); lowp = Z - .062 - .10 * np.abs(Y - .03)
    ov = lambda a, t, w=.0009: t * sst(w, -w, a)                                                      # накладка: a<0 — піднята на t
    d = d - ov(-cap, .0016) - ov(np.maximum(-heel, Z - .125), .0016) - ov(np.maximum(eye, -(st_ - .019)), .0017) - ov(np.maximum(lowp, np.maximum(cap, -.02 - Y)), .0012) + ov(ny, .0012)
    for a_, w_, h_ in ((-cap - .0035, .0007, .0007), (np.maximum(-heel, Z - .125) + .0035, .0007, .0007), (eye + .0035, .0007, .0007), (Z - .10 * (Y - top[1]) - .2305, .0010, .0011)): d = groove(d, a_, w_, h_)
    d = d + ov(np.maximum(st_ - .018, np.maximum(.072 - Z, -(Y - yf + .03))), .0036, .002)               # язик глибше
    d = d - rib(Z - .10 * (Y - top[1]), .2425, .0080, .0036) + .0005 * (np.abs(((X + Y + Z) / .0032) % 1 - .5) < .22) * (ny < 0)
    w = np.exp(-(((Y - .108 + .5 * (Z - .07)) / .022) ** 2)) * sst(.040, .055, Z) + .9 * np.exp(-(((Z - .128) / .018) ** 2)) + .3 * np.exp(-(((Z - .19) / .03) ** 2)); d = d + .0015 * w * (1 - np.abs(nz(42, 3, (.45, 1.2, 1.9)))) ** 3 - .00025 * nz(90, 5)
    upper = Grid.__new__(Grid); upper.d = d.astype(np.float32); upper.lo, upper.h, upper.n, upper.ax = g.lo, g.h, g.n, g.ax; P1, F1 = upper.mesh()
    # підошва: ранти, протектор
    sd = np.maximum(pd - .0048 - .0012 * sst(.012, .02, Z), np.maximum(Z - zs, (lift * .9) - Z)); wv = (Y * 1.0) / .0155; lug = np.abs(wv - np.round(wv)); side = sst(-.0095, -.0075, pd); arch = np.exp(-(((Y - .022) / .016) ** 2))
    cut = np.maximum(np.minimum((.24 - lug) * -.0155, 1), Z - lift - .0095); sd = np.maximum(sd, -np.maximum(np.maximum((lug - .20) * .0155, Z - lift - .0095 * (1 - arch)), -.0125 - pd)); sd = np.maximum(sd, -np.maximum(np.abs(Y - .012) - .010, np.maximum(Z - .0075, -1)))
    sd = groove(sd, Z - zs + .0065, .0008, .0010); sd = groove(sd, Z - lift - .0135, .0010, .0012)
    toe_b = np.maximum(np.maximum(pd - .0062, np.abs(Z - .034 - lift) - .013), .168 - Y); sd = smin(sd, toe_b, .003)          # гумовий носок
    so = Grid.__new__(Grid); so.d = sd.astype(np.float32); so.lo, so.h, so.n, so.ax = g.lo, g.h, g.n, g.ax; P2, F2 = so.mesh()
    # шнурівка: по поверхні верху
    lg = Grid((-.045, 0, .06), (.045, .15, .26), .0009); rows = [];
    for i in range(9):
        t = i / 8; z = .074 + .160 * t; xs = .0175 + .001 * t; r = []
        for sx in (-1, 0, 1):
            y = np.linspace(.17, 0, 300); q = upper.at(np.stack([0 * y + sx * xs, y, 0 * y + z + (.012 * (sx == 0) * (t < .4))], 1)); j = np.argmax(q < 0); r.append(V(sx * xs, y[j] + (.0032 if sx == 0 else .0012), z + (.012 * (sx == 0) * (t < .4))))
        rows.append(r)
    for i in range(8):
        a, b = rows[i], rows[i + 1]; m = (a[1] + b[1]) / 2 + V(0, .0022, 0); lg.path([a[0], m + V(-.001, .001, 0), b[2]], .0021, 0); lg.path([a[2], m + V(.001, -.0006, 0), b[0]], .0021, 0)
    for r in rows: [lg.box(r[k] + V(0, -.0006, 0), (.0036, .0022, .0042), .0015) for k in (0, 2)]
    lg.path([rows[0][0], rows[0][1], rows[0][2]], .0021, 0); P4, F4 = lg.mesh()
    P1 = fine(P1, F1, lambda P: .00025 * noise3(P, 260, 9, 2)); P2 = fine(P2, F2)
    return [('boot_R', Lb.to(P1), F1, 'boot'), ('sole_R', Lb.to(P2), F2, 'rubber'), ('lace_R', Lb.to(P4), F4, 'lace')]
def st_boot():
    p = boot(); p += flipx(p); savep('boots', p)
def savep(n, parts): save('g_' + n, names=np.array([p[0] for p in parts]), mats=np.array([p[3] for p in parts]), **{'P%d' % i: p[1].astype(np.float32) for i, p in enumerate(parts)}, **{'F%d' % i: p[2].astype(np.int32) for i, p in enumerate(parts)}); log(n, 'трикутників', sum(len(p[2]) * 2 for p in parts), [str(p[0]) for p in parts])
def loadp(n): d = load('g_' + n); return [(str(a), d['P%d' % i].astype(float), d['F%d' % i].astype(np.int64), str(d['mats'][i])) for i, a in enumerate(d['names'])]
MATS = dict(boot=((.115, .085, .058), .72), rubber=((.030, .029, .028), .80), lace=((.060, .050, .038), .9), pad=((.045, .046, .044), .55), foam=((.055, .056, .048), .9), web=((.100, .095, .065), .88), vest=((.130, .122, .085), .9), pouch=((.120, .110, .078), .9), metal=((.10, .10, .10), .45, .8), poly=((.035, .036, .036), .5), mag=((.045, .045, .046), .5), helm=((.150, .145, .110), .85), shell=((.075, .080, .062), .6), lens=((.012, .012, .013), .12), knit=((.070, .068, .058), .95), skin=((.42, .27, .20), .5), glove=((.20, .15, .10), .8), bag=((.155, .145, .105), .9), jacket=((.115, .122, .080), .9), trousers=((.115, .112, .080), .9), scarf=((.17, .15, .105), .92), velcro=((.085, .085, .062), .98))
def addp(parts):
    r = []
    for n, P, F, m in parts: o = new_mesh(n, P, F); o.data.materials.append(mat('m_' + m, *MATS[m][:1], MATS[m][1], MATS[m][2] if len(MATS[m]) > 2 else 0.)); r.append(o)
    return r
def st_vboot():
    clear(); addp(loadp('boots')); ground(); game(230); bpy.context.scene.cycles.samples = 64; c = J['footR'] * V(0, 1, 0) + V(.15, .06, .10)
    for i, l in enumerate(((.75, .75, .45), (1.0, .05, .22), (-.55, .75, .28), (.6, -.6, .3))): shot(SHOTS + '/h%d.png' % i, l, c, 26, (900, 700))
DO.update(boot=st_boot, vboot=st_vboot)

# ── голова: балаклава, окуляри, навушники (жорстко на кістці head, шия — neck) ──
def gcopy(g, d): q = Grid.__new__(Grid); q.d = np.asarray(d, np.float32); q.lo, q.h, q.n, q.ax, q.bg = g.lo, g.h, g.n, g.ax, g.bg; return q
def head_grid(h=.0013):
    g = Grid((-.125, -.150, 1.455), (.125, .150, 1.845), h)
    g.ell((0, -.014, 1.708), (.0785, .0985, .0915), .02); g.ell((0, -.018, 1.738), (.0700, .0860, .0600), .03); g.ell((0, .036, 1.700), (.0655, .054, .066), .03); g.ell((0, .034, 1.640), (.0570, .053, .074), .03)
    for s in (1, -1):
        g.cone((.054 * s, -.004, 1.632), (.018 * s, .072, 1.584), .020, .016, .03); g.ell((.043 * s, .064, 1.655), (.021, .020, .017), .025); g.ell((.0765 * s, -.012, 1.672), (.0075, .018, .030), .012); g.ell((.030 * s, .086, 1.708), (.024, .010, .009), .018)
    g.ell((0, .078, 1.582), (.022, .018, .017), .02); g.cone((0, .086, 1.692), (0, .1035, 1.648), .0085, .0125, .022); g.ell((0, .088, 1.617), (.026, .011, .014), .02); g.cone((0, -.034, 1.49), (0, -.014, 1.60), .0605, .0585, .03)
    b = body_sdf()[0]; k = int((1.575 - g.lo[2]) / h); X, Y, Z = np.meshgrid(g.ax[0], g.ax[1], g.ax[2][:k], indexing='ij'); q = b.at(np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)).reshape(X.shape); g.d[:, :, :k] = smin(g.d[:, :, :k], (q - .0010 + .25 * np.maximum(Z - 1.535, 0)).astype(np.float32), .012); return g       # шия переходить у трапеції, щоб не було щілини під коміром
ZT = lambda a: np.interp(np.abs(a), [0, .15, .45, .95, 1.6, 2.4, 3.15], [1.6765, 1.6745, 1.6620, 1.6535, 1.6480, 1.6270, 1.6200])          # верхній край маски: перенісся під окулярами → вухо → потилиця
def st_mask():
    """баф, натягнутий на ніс: оболонка голови без западин (рот і щоки під тканиною), складки від перенісся до вух, гармошка під підборіддям"""
    g = head_grid(); lo, hi = tuple(g.lo), tuple(g.lo + (np.array(g.n) - 1) * g.h); P, F = capg(gcopy(g, g.d.copy())).mesh(); P = fine(P, F, None, 2); a = redist(P, F, lo, hi, .002, .034); P, F = capg(gcopy(a, a.d.copy())).mesh(.024); b = redist(P, F, lo, hi, .002, .034); P, F = capg(b).mesh(-.024); P = Lap(len(P), edges_of(F)).smooth(P, 14, .5); c = redist(P, F, lo, hi, .0015, .03); q = redist(*capg(gcopy(g, g.d.copy())).mesh(), lo, hi, .0015, .03)
    X, Y, Z = np.meshgrid(*c.ax, indexing='ij'); w = sst(1.574, 1.550, Z); d = (c.d - .0046) * (1 - w) + (q.d - .0030) * w; an = np.arctan2(X, Y - .010); d = np.maximum(np.maximum(d, -(d + .0050)), np.maximum(Z - ZT(an), 1.532 - Z)).astype(np.float32); P, F = gcopy(c, d).mesh(); P = fine(P, F, None, 3); P, F = P, F
    a = np.arctan2(P[:, 0], P[:, 1] - .010); U = np.stack([a * .085, P[:, 2]], 1); N = vnormals(P, F); outw = (N * nrm2((P - V(0, -.01, 0)) * V(1, 1, 0) + V(0, 0, 1e-6))).sum(1) > .15; rng = np.random.RandomState(12); H = np.zeros(len(P)); j = lambda x, z, e=.004: np.array([x, z]) + rng.uniform(-e, e, 2)
    for s in (1, -1):
        for x1, z1, z2 in ((.105, 1.640, 1.655), (.110, 1.622, 1.630), (.100, 1.604, 1.610), (.080, 1.588, 1.600), (.060, 1.578, 1.594)): H += fold(U, s, (j(s * .016, z2 + .004, .003), j(s * x1 * .5, (z1 + z2) / 2 - .007), j(s * x1, z1)), rng.uniform(.0030, .0046), rng.uniform(.0016, .0027))      # натяг від носа до вуха
        for i in range(4): x = rng.uniform(.10, .20); z = rng.uniform(1.575, 1.625); H += fold(U, s, (j(s * x, z), j(s * (x + .03), z - .006), j(s * (x + .07), z + rng.uniform(-.012, .004))), rng.uniform(.0035, .005), rng.uniform(.0014, .0024))
    for i in range(7): x = rng.uniform(-.05, .05); z = 1.592 - .007 * i; l = rng.uniform(.035, .075); H += fold(U, 1, (j(x - l, z + .006), j(x, z - .004), j(x + l, z + .006)), rng.uniform(.0028, .0040), rng.uniform(.0016, .0028))                      # гармошка під підборіддям
    e = ZT(a) - P[:, 2]; H = H * sst(.002, .010, e) + .0011 * sst(.0075, .0060, e) - .0010 * np.exp(-((e - .0070) / .0009) ** 2) + .00035 * noise3(P, 110, 8, 2); P = P + N * (H * outw)[:, None]; savep('mask', [('mask', P, F, 'scarf')]); log('маска', len(F), P.min(0).round(3), P.max(0).round(3))
def st_head():
    g = head_grid(); X, Y, Z = (np.broadcast_to(a, g.n) for a in g.xyz((slice(None),) * 3)); P3 = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1); nz = lambda sc, sd, st=(1, 1, 1): noise3(P3 * np.array(st), sc, sd, 2).reshape(g.n)
    sock = gcopy(g, g.d.copy()); [sock.ell((.032 * s, .100, 1.686), (.020, .017, .013), .012, None, 's') for s in (1, -1)]; [sock.sph((.032 * s, .0785, 1.6855), .0125, .002) for s in (1, -1)]
    ex, ez = np.maximum(np.abs(X) - .049, 0), Z - 1.6865 + .10 * np.maximum(np.abs(X) - .02, 0); slot = np.hypot(ex, ez) - .0165; slot = np.where(Y > .03, slot, .05)                                      # проріз для очей
    fold = .0016 * np.maximum(nz(30, 3, (.6, .6, 2.6)), 0) * sst(1.60, 1.56, Z) + .0012 * np.abs(nz(26, 4, (1.5, .5, 1.))) * sst(.03, .06, np.abs(X)) * sst(1.66, 1.62, Z) * sst(-.02, .05, Y) + .0010 * np.exp(-(((np.abs(X) - .020 - .5 * (1.665 - Z)) / .004) ** 2)) * sst(1.60, 1.62, Z) * sst(1.668, 1.655, Z) * (Y > .05)
    d = g.d - .0022 - .0024 * np.exp(-(slot / .0035) ** 2) + fold; d = groove(d, np.where(np.abs(X) < .02, X, 1) + 9 * (Y > -.02) * (Z < 1.79), .0014, .0009); d = d + .0075 * sst(-.001, -.009, Z - ZT(np.arctan2(X, Y - .010))) * sst(1.522, 1.540, Z)          # під маскою голова тонша
    d = np.where(slot < 0, np.maximum(d, -(slot + .0002)), d); bal = gcopy(g, d); P1, F1 = bal.mesh(); P2, F2 = gcopy(g, np.maximum(sock.d + .0004, np.where(Y > .02, slot - .008, .05))).mesh(); P1 = fine(P1, F1, lambda P: .00010 * noise3(P, 300, 5, 1), it=3)
    # окуляри: суцільна лінза дугою
    a = np.arctan2(X, Y - .010); el = (np.sqrt((X / .0835) ** 2 + ((Y - .002) / .1165) ** 2 + ((Z - 1.690) / .175) ** 2) - 1) * .090; el = el + 0; gz_ = np.hypot(np.maximum(np.abs(a * .097) - .0820, 0), np.maximum(np.abs(Z - 1.6868) - .0085, 0)) - .0185; gz_ = np.maximum(gz_, -(np.hypot(X / .0165, (Z - 1.6555) / .0215) - 1) * .017)
    lens = np.maximum(np.abs(el) - .0012, gz_); lens = np.where(Y > -.01, lens, .05); rim = np.hypot(np.maximum(np.abs(el + .0008) - .0022, 0), np.maximum(np.abs(gz_ - .0004) - .0016, 0)) - .0013; rim = np.where(Y > -.01, rim, .05); fg = gcopy(g, rim)
    for s in (1, -1): fg.box((.0790 * s, .040, 1.6880), (.0032, .0110, .0130), .0020, .002, rotm((0, 0, 1), 20 * s)); fg.box((.0835 * s, .008, 1.6900), (.0018, .0290, .0100), .0014, .002, rotm((0, 0, 1), 5 * s)); fg.box((.0852 * s, .012, 1.6900), (.0016, .0045, .0125), .0012, .001)
    gap = np.maximum(el + .0004, -(g.d + .003)); sk = np.maximum(gap, np.maximum(gz_ - .0010, -.0040 - gz_)); fg.d = np.minimum(fg.d, np.where(Y > -.01, sk, .05).astype(np.float32))      # ущільнювач між лінзою й обличчям: крізь щілину не видно неба
    P3_, F3 = gcopy(g, lens).mesh(); P4, F4 = fg.mesh()
    # навушники з мікрофоном
    c = Grid((-.13, -.15, 1.56), (.13, .15, 1.83), .0013, bg=.05)
    for s in (1, -1):
        for x, rx, ry, rz, k in ((.0855, .0080, .0300, .0390, .002), (.0960, .0085, .0270, .0355, .003), (.1040, .0030, .0200, .0270, .003)): c.box((x * s, -.012, 1.669), (rx, ry, rz), min(rx, ry) * .98 if rx > .005 else .003, k)
        c.box((.1005 * s, -.012, 1.700), (.0040, .0085, .016), .002, .003); c.box((.1050 * s, .004, 1.655), (.0035, .006, .010), .002, .002)
    cups = c.d.copy(); XX, YY, ZZ = (np.broadcast_to(v, c.n) for v in c.xyz((slice(None),) * 3)); q = np.sqrt((XX / .0905) ** 2 + ((ZZ - 1.708) / .1025) ** 2); arc = (q - 1) * .096 - .0066 * sst(math.radians(80), math.radians(58), np.arctan2(np.abs(XX), ZZ - 1.708)); bw = np.abs(YY + .012) - .0115; bd = np.maximum(np.maximum(np.abs(arc) - .0028, bw), 1.690 - ZZ); pad = np.maximum(np.maximum(np.abs(arc + .001) - .0060, np.abs(YY + .012) - .0155), 1.765 - ZZ); c.d = smin(smin(c.d, bd.astype(np.float32), .003), pad.astype(np.float32), .003).astype(np.float32)
    c.path([(-.1045, .010, 1.648), (-.098, .045, 1.625), (-.074, .086, 1.606), (-.050, .1035, 1.606)], .0019, .001); c.cone((-.052, .1030, 1.6060), (-.036, .1070, 1.6085), .0066, .0058, .002); P5, F5 = c.mesh()
    savep('head', [('balaclava', P1, F1, 'knit'), ('eyes', P2, F2, 'skin'), ('lens', P3_, F3, 'lens'), ('frame', P4, F4, 'poly'), ('headset', fine(P5, F5), F5, 'shell')])
def st_vhead():
    clear(); addp(loadp('head')); addp(loadp('mask')); b = os.environ.get('H')
    for n in ('jacket', 'scarf'): addp([(p['name'], p['P'], p['F'], p['mat']) for p in loadc(n)])
    if b: addp([p for p in loadp('helms') if p[0].startswith('h' + b)] if b != 'cap' else loadp('cap'))
    ground(); game(230); bpy.context.scene.cycles.samples = 64
    for i, l in enumerate(((-.7, 1.15, 1.76), (.95, .8, 1.74), (.05, 1.3, 1.66), (.8, -1.05, 1.85))): shot(SHOTS + '/h%d.png' % i, l, (0, -.005, 1.665), 19, (800, 800))
DO.update(mask=st_mask, head=st_head, vhead=st_vhead)

# ── форма під плитоноску: тулуб без западин + куртка ──
def capg(g, v=.2):
    """закрити сітку на межах ґратки"""
    for a in range(3): i = [slice(None)] * 3; i[a] = 0; g.d[tuple(i)] = v; i[a] = -1; g.d[tuple(i)] = v
    return g
def st_form():
    g = body_sdf('guide_torso'); lo, hi = (-.34, -.30, .84), (.34, .32, 1.60)
    P, F = capg(g).mesh(.075); a = redist(P, F, lo, hi, .004, .10); P, F = capg(a).mesh(-.075); b = redist(P, F, lo, hi, .004, .10); P, F = capg(b).mesh(.0125); P = Lap(len(P), edges_of(F)).smooth(P, 40, .5); c = redist(P, F, lo, hi, .004, .10); P, F = capg(c).mesh(); save('form', P=P, F=F, sdf=c.d, lo=c.lo, h=c.h); log('форма', len(P), P.min(0).round(3), P.max(0).round(3))
class Proj:
    """поверхня «в плані»: u = x, v = z, промінь іде з боку dir (+1 спереду, −1 ззаду)"""
    def __init__(s, T, dir, R=.6): s.T, s.d, s.R = T, dir, R
    def __call__(s, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float)); P = np.zeros(u.shape + (3,)); N = np.zeros_like(P)
        for i in np.ndindex(u.shape):
            h = s.T.ray_cast(Vector((u[i], s.d * s.R, v[i])), Vector((0, -s.d, 0)))
            if h[0] is None: h = s.T.find_nearest(Vector((u[i], s.d * .12, v[i])))
            P[i] = h[0]; n = np.array(h[1]); N[i] = n if n[1] * s.d > 0 else -n
        return P, nrm2(N + V(0, .35 * s.d, 0))
def rbox(c, R, b, r=.003, n=5, prof=None):
    """заокруглений брусок: c центр, R осі стовпцями, b півосі; повертає (hi, lo) з розгорткою хрестом"""
    def make(k, rr):
        P, F, U, o = [], [], [], 0; t = np.concatenate([[-1], np.linspace(-1, 1, k + 1)[1:-1], [1]]) if k > 1 else np.array([-1., 1.])
        for ax in range(3):
            for s in (-1, 1):
                i, j = (ax + 1) % 3, (ax + 2) % 3; ti = np.sign(t) * (b[i] - rr * (1 - np.abs(t)) * 0) if False else t * b[i]; tj = t * b[j]; A, B = np.meshgrid(ti, tj); Q = np.zeros(A.shape + (3,)); Q[..., ax] = s * b[ax]; Q[..., i] = A; Q[..., j] = B; Q = Q.reshape(-1, 3)
                if rr: ins = np.clip(Q, -np.array(b) + rr, np.array(b) - rr); d = Q - ins; Q = ins + nrm2(d) * rr
                m = len(t); I = np.arange(m * m).reshape(m, m); f = np.stack([I[:-1, :-1], I[:-1, 1:], I[1:, 1:], I[1:, :-1]], -1).reshape(-1, 4); f = f if s > 0 else f[:, ::-1]; uv = np.stack([A.ravel() * s + (ax * 2 + (s > 0)) * .3, B.ravel()], 1); P.append(Q); F.append(f + o); U.append(uv[f]); o += len(Q)
        P = np.concatenate(P); F = np.concatenate(F); U = np.concatenate(U); K, inv = np.unique(P.round(7), axis=0, return_inverse=True); return K @ np.asarray(R).T + np.asarray(c), inv.ravel()[F], U
    a, f, _ = make(max(6, int(24)), r); return (a, f), make(1, 0) if r < .0045 else make(1, 0)
def tube(pts, r, k=8, lk=4, cap=True):
    """трубка за точками (антена, ручка)"""
    def mk(k, pts):
        pts = np.asarray(pts, float); T = nrm2(np.gradient(pts, axis=0)); x = nrm(np.cross(T[0], V(.3, .8, .5))); R = np.broadcast_to(np.asarray(r, float), (len(pts),)) if np.ndim(r) == 0 else np.interp(np.linspace(0, 1, len(pts)), np.linspace(0, 1, len(r)), r); P = []; a = np.arange(k) / k * 2 * np.pi
        for i in range(len(pts)): x = nrm(x - T[i] * (x @ T[i])); y = np.cross(T[i], x); P.append(pts[i] + R[i] * (np.cos(a)[:, None] * x + np.sin(a)[:, None] * y))
        P = np.array(P); n = len(pts); I = np.arange(n * k).reshape(n, k); J2 = np.roll(I, -1, 1); F = np.stack([I[:-1], J2[:-1], J2[1:], I[1:]], -1).reshape(-1, 4); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]); c = 2 * np.pi * np.max(R) / k; U = np.array([[(j * c, L[i]), ((j + 1) * c, L[i]), ((j + 1) * c, L[i + 1]), (j * c, L[i + 1])] for i in range(n - 1) for j in range(k)]); return P.reshape(-1, 3), F, U
    pts = np.asarray(pts, float); t = np.linspace(0, 1, len(pts)); f = np.linspace(0, 1, len(pts) * 6); sm = np.stack([np.interp(f, t, pts[:, i]) for i in range(3)], 1)
    for _ in range(12): sm[1:-1] = (sm[:-2] + sm[2:]) / 4 + sm[1:-1] / 2
    P, F, U = mk(k, sm); return (P, F), mk(lk, pts)
MOL = lambda y, o=0.: (np.abs(((y - o) / .0385) % 1 - .5) < .32)                                                  # рядки стропи 25 мм через 13 мм
def molle(x, y, h=.0017, st=.038):
    q = np.abs(((y) / .0385) % 1 - .5) * .0385; row = sst(.0128, .0112, q); t = np.abs((x / st) % 1 - .5) * st; tack = np.exp(-(t / .0016) ** 2) * sst(.0105, .009, q); return h * row + .0010 * row * np.sin(np.clip(t / (st / 2), 0, 1) * np.pi) - .0014 * tack - .0005 * np.exp(-((q - .0095) / .0012) ** 2)
def edge(e, w=.0085, h=.0016): return h * sst(w + .001, w - .001, e) - .0011 * np.exp(-((e - w - .0008) / .0012) ** 2)
def st_vest():
    f = load('form'); T = bvh((f['P'], f['F'])); SF, SB = Proj(T, 1), Proj(T, -1); A = []; add = lambda *a, **k: A.append(cpart(*a, **k)); jk = loadc('jacket')[0]; TJ = bvh((jk['lP'], jk['lF'])); cut = lambda x, y: (x * (.131 - .036 * sst(.35, 1., y) - .006 * sst(-.6, -1, y)), y * .146)
    # рівень 1
    add('v1_front', *patch(SF, (0, 1.281), .262, .292, .024, er=.010, cr=.028, blur=20, shape=cut, seed=51, wav=.0016, lo=(4, 4), prof=lambda X, Y, e: edge(e) + molle(X, Y + .012) * sst(.045, .040, Y) * sst(.010, .014, e)), 'vest', 'chest')
    add('v1_admin', *patch(SF, (0, 1.378), .168, .058, .0042, lift=.0225, er=.003, cr=.006, blur=20, seed=52, wav=.0004, lo=(2, 1), prof=lambda X, Y, e: edge(e, .005, .0010)), 'velcro', 'chest')
    for i, u in enumerate((-.0835, 0, .0835)):
        add('v1_pouch%d' % i, *patch(SF, (u, 1.205), .0775, .128, lambda X, Y: .029 + .003 * np.cos(X / .0775 * np.pi), lift=.0215, er=.0075, cr=.008, blur=24, seed=53 + i, wav=.0018, lo=(1, 1), prof=lambda X, Y, e: edge(e, .006, .0008) + .0016 * sst(.0135, .0115, np.abs(Y + .020)) - .0012 * np.exp(-((np.abs(X) - .026) / .0016) ** 2) + .0012 * sst(.050, .054, Y)), 'pouch', 'chest')
        P0, N0 = SF(np.array([u]), np.array([1.270])); n = N0[0]; R = np.stack([nrm(np.cross(V(0, 0, 1), n)) * -1, n, nrm(V(0, 0, 1) - n * n[2])], 1); R[:, 0] = np.cross(R[:, 1], R[:, 2]); c = P0[0] + n * .037; add('v1_mag%d' % i, *rbox(c + R[:, 2] * .012, R, (.0285, .0105, .0270), .0035), 'mag', 'chest'); add('v1_bung%d' % i, *rbox(c + R[:, 2] * .040 + R[:, 1] * .0015, R, (.0050, .0135, .0040), .0015), 'web', 'chest')
    add('v1_back', *patch(SB, (0, 1.290), .262, .310, .023, er=.010, cr=.028, blur=20, shape=lambda x, y: (x * (.131 - .030 * sst(.45, 1., y)), y * .155), seed=57, wav=.0016, lo=(4, 4), prof=lambda X, Y, e: edge(e) + molle(X, Y + .018) * sst(.085, .080, Y) * sst(.010, .014, e)), 'vest', 'chest')
    for s, n in ((1, 'R'), (-1, 'L')):
        add('v1_strap_' + n, *band(TJ, V(.092 * s, -.012, 1.352), V(1, 0, 0), .054, .0105, .001, X=(0, 1, 0), arc=(22, 160), n=80, m=5, lo=6, R=.4, wav=.0012, prof=lambda a, x: .0022 * np.cos(x / .054 * np.pi) - .0014 * np.exp(-((np.abs(x) - .019) / .0016) ** 2) - .0016 * np.exp(-((np.abs(((a - 90) / 16) % 1 - .5)) / .05) ** 2) * (np.abs(a - 90) < 36)), 'vest', 'chest')
        a0 = 0 if s > 0 else 180; add('v1_cumb_' + n, *band(T, V(0, -.010, 1.172), V(0, 0, 1), .118, .0085, .0060, arc=(a0 - 52, a0 + 52), n=90, m=20, lo=6, R=.45, wav=.0012, prof=lambda a, x: molle(np.radians(a) * .17, x) + .0012 * sst(.052, .054, np.abs(x))), 'vest', 'chest')
        add('v1_buck_' + n, *band(T, V(0, -.010, 1.172), V(0, 0, 1), .070, .0040, .0270, arc=(a0 + (44 if s > 0 else -60), a0 + (60 if s > 0 else -44)), n=16, m=6, lo=2, R=.45), 'poly', 'chest')
    P0, N0 = SF(np.array([-.0880]), np.array([1.392])); n = nrm(N0[0] + V(0, 0, .10)); R = np.stack([np.cross(n, nrm(V(0, 0, 1) - n * n[2])), n, nrm(V(0, 0, 1) - n * n[2])], 1); c = P0[0] + n * .037; add('v1_cam', *rbox(c, R, (.0215, .0110, .0300), .004), 'poly', 'chest')
    hi, lo = tube([c + n * .010 + R[:, 2] * .013, c + n * .0165 + R[:, 2] * .013], [.0082, .0076], 20, 6); add('v1_lens', hi, lo, 'metal', 'chest'); add('v1_clip', *rbox(c - n * .013, R, (.012, .006, .024), .002), 'poly', 'chest')
    P1, N1 = SB(np.array([-.028, .028]), np.array([1.452, 1.452])); add('v1_handle', *tube([P1[0] + N1[0] * .022, P1[0] + N1[0] * .040 + V(.004, 0, .020), P1[1] + N1[1] * .040 + V(-.004, 0, .020), P1[1] + N1[1] * .022], .0065, 10, 4), 'web', 'chest')
    # рівень 2: бокові плити, підсумки, рація з антеною, плаский ранець на спині
    for s, n in ((1, 'R'), (-1, 'L')):
        a0 = 0 if s > 0 else 180; add('v2_side_' + n, *band(T, V(0, -.010, 1.182), V(0, 0, 1), .150, .024, .0140, arc=(a0 - 25, a0 + 25), n=44, m=16, lo=3, R=.45, box=True, wav=.0016, prof=lambda a, x: molle(np.radians(a) * .18, x) + .0014 * sst(.066, .068, np.abs(x))), 'vest', 'chest')
    for nm, a, b, z, h, th, off, fl in (('v2_util_R', 29, 50, 1.165, .125, .040, .0150, 1), ('v2_util_L', 130, 151, 1.165, .125, .040, .0150, 1), ('v2_radio_L', 208, 224, 1.205, .165, .036, .0150, 0), ('v2_gren_R', 318, 333, 1.170, .105, .038, .0150, 1)):
        add(nm, *band(T, V(0, -.010, z), V(0, 0, 1), h, th, off, arc=(a, b), n=22, m=12, lo=2, R=.45, box=True, wav=.0024, prof=lambda q, x, a=a, b=b, h=h: -.010 * (1 - sst(0, .16, np.minimum(q - a, b - q) / (b - a))) ** 2 + .0016 * sst(.013, .011, np.abs(x + h * .12))), 'pouch', 'chest')
        if fl: add(nm + 'f', *band(T, V(0, -.010, z + h * .34), V(0, 0, 1), h * .34, .0042, off + th - .001, arc=(a - .8, b + .8), n=22, m=6, lo=2, R=.45, wav=.0010, prof=lambda q, x, a=a, b=b: -.010 * (1 - sst(0, .16, np.minimum(q - a, b - q) / (b - a))) ** 2), 'pouch', 'chest')
    an = math.radians(216); d = V(math.cos(an), math.sin(an), 0); h = T.ray_cast(Vector(V(0, -.01, 1.28) + d * .45), Vector(-d)); q = np.array(h[0]) + d * .0335; add('v2_rad', *rbox(q + V(0, 0, .018), np.stack([V(-d[1], d[0], 0), d, V(0, 0, 1)], 1) * np.array([1, 1, 1]), (.027, .0150, .030), .004), 'poly', 'chest'); add('v2_ant', *tube([q + V(0, 0, .045), q + V(0, 0, .075) + d * .002, q + V(0, 0, .19) + d * .012, q + V(0, 0, .33) + d * .040], [.0062, .0052, .0036, .0030], 8, 3), 'poly', 'chest')
    add('v2_panel', *patch(SB, (0, 1.285), .226, .262, lambda X, Y: .040 + .012 * np.cos(X / .226 * np.pi) * np.cos(Y / .262 * np.pi), lift=.0215, er=.016, cr=.02, blur=24, seed=61, wav=.0040, lo=(2, 2), prof=lambda X, Y, e: edge(e, .010, .0010) + molle(X, Y + .030) * sst(.020, .015, Y) * sst(.020, .024, e) - .0022 * np.exp(-((Y - .060) / .0022) ** 2) * sst(.016, .02, e)), 'pouch', 'chest')
    # рівень 3: комір і наплічники
    sc = loadc('scarf')[0]; TS = bvh((sc['lP'], sc['lF']), (jk['lP'], jk['lF'])); add('v3_collar', *band(bvh((sc['lP'], sc['lF'])), V(0, -.022, 1.512), nrm(V(0, -.24, 1)), .070, .0135, .004, X=(0, 1, 0), arc=(28, 332), n=130, m=8, lo=9, R=.30, wav=.0014, blur=14, prof=lambda a, x: edge(np.minimum(.035 - np.abs(x), 1), .007, .0014)), 'vest', 'chest')
    for s, n, il in ((1, 'R', 2), (-1, 'L', 3)):
        S_ = Surf(jk['P'], jk['F'], jk['UV'], jk['isl'] == il); C = J['arm' + n]; ax = nrm(J['fore' + n] - C); o = nrm(V(s, .05, .2) - ax * (V(s, .05, .2) @ ax)); q = S_.uv_of(C + ax * .035 + o * .075); dl = lambda x, y: (x * (.078 - .012 * sst(-.2, -1, y)), y * .078 - .010 * (x * x) * (y < 0))
        add('v3_delt_' + n, *patch(S_, q, .156, .156, .0135, lift=.0060, er=.008, cr=.02, blur=30, shape=dl, seed=65, wav=.0014, lo=(3, 3), prof=lambda X, Y, e: edge(e) + molle(X, Y) * sst(.012, .016, e) * (np.abs(Y) < .046)), 'vest', 'arm' + n)
        add('v3_delt2_' + n, *patch(S_, q + [0, -.092], .138, .070, .0115, lift=.0165, er=.008, cr=.02, blur=30, seed=67, wav=.0014, lo=(3, 1), prof=lambda X, Y, e: edge(e)), 'vest', 'arm' + n)
    savec('vest', A)
def st_belt():
    jk = loadc('jacket')[0]; tr = loadc('trousers')[0]; T = bvh((jk['lP'], jk['lF'][jk['lisl'] < 2]), (tr['lP'], tr['lF'])); A = []; add = lambda *a, **k: A.append(cpart(*a, **k)); ax = nrm(V(0, .06, 1)); C = V(0, -.010, 1.026)
    add('belt', *band(T, C, ax, .046, .0055, .001, n=200, m=6, lo=16, R=.4, wav=.0006, prof=lambda a, x: .0010 * (np.abs(x) < .0125) + .0006 * np.abs(np.sin(np.radians(a) * .16 / .019 * np.pi)) * (np.abs(x) < .0125) - .0010 * np.exp(-((np.abs(x) - .0195) / .0012) ** 2)), 'web', 'hips')
    add('bbuck', *band(T, C, ax, .050, .0085, .004, arc=(80, 100), n=24, m=8, lo=2, R=.4, prof=lambda a, x: -.0025 * np.exp(-((a - 90) / 1.0) ** 2) - .002 * (np.abs(x) < .006) * (np.abs(a - 90) > 4)), 'poly', 'hips')
    for nm, a, b, z, h, th, fl, m_ in (('b_pm1', 112.5, 122.5, .996, .100, .027, 0, 'pouch'), ('b_pm2', 124.5, 134.5, .996, .100, .027, 0, 'pouch'), ('b_rm', 144, 165, .974, .112, .027, 0, 'pouch'), ('b_dump', 196, 226, .962, .124, .034, 1, 'pouch'), ('b_ifak', 251, 289, .988, .108, .040, 1, 'pouch'), ('b_gp', 319, 344, .966, .124, .034, 1, 'pouch'), ('b_torch', 44, 53, .990, .095, .030, 0, 'pouch')):
        r = .45; add(nm, *band(T, V(0, -.010, z), V(0, 0, 1), h, th, .0065, arc=(a, b), n=26, m=12, lo=2, R=r, box=True, wav=.0030 if h > .1 else .0016, blur=6, prof=lambda q, x, a=a, b=b, h=h, th=th: -.35 * th * (1 - sst(0, .15, np.minimum(q - a, b - q) / (b - a))) ** 2 - .20 * th * sst(.36, .5, np.abs(x) / h) + .0015 * sst(.013, .011, np.abs(x + h * .15))), m_, 'hips')
        if fl: add(nm + 'f', *band(T, V(0, -.010, z + h * .33), V(0, 0, 1), h * .36, .0042, .0065 + th - .0015, arc=(a - .8, b + .8), n=26, m=6, lo=2, R=r, wav=.0012, blur=6, prof=lambda q, x, a=a, b=b, th=th: -.35 * th * (1 - sst(0, .15, np.minimum(q - a, b - q) / (b - a))) ** 2), m_, 'hips')
        else:
            am = math.radians((a + b) / 2); d = V(math.cos(am), math.sin(am), 0); hh = T.ray_cast(Vector(V(0, -.01, z) + d * r), Vector(-d)); q = np.array(hh[0]) + d * (.008 + th * .5); w = np.linalg.norm(q[:2] - V(0, -.01)) * math.radians(b - a) * .40; R = np.stack([V(d[1], -d[0], 0), d, V(0, 0, 1)], 1); R[:, 0] = np.cross(R[:, 1], R[:, 2]); add(nm + 'm', *rbox(q + V(0, 0, h * .5 + .006), R, (w, th * .34, .022), .003), 'mag', 'hips')
    savec('belt', A)
def st_vgear():
    """перегляд: K = набір частин через кому (v1,v2,v3,b1,b2,h1,h2,h3)"""
    clear(); K = os.environ.get('K', 'v1').split(','); C = []
    for n in ('trousers', 'jacket', 'scarf', 'knee', 'belt', 'vest', 'glove', 'bag'):
        if os.path.exists(WORK + '/c_' + n + '.npz'): C += [(p['name'], p['P'], p['F'], p['mat']) for p in loadc(n) if n not in ('vest', 'bag') or p['name'][:2] in K]
    for n in ('boots', 'head', 'mask', 'cap', 'helms', 'gloves', 'bags'):
        if os.path.exists(WORK + '/g_' + n + '.npz'): C += [p for p in loadp(n) if (n != 'cap' or not any(k[0] == 'h' for k in K)) and (n not in ('helms', 'bags') or p[0][:2] in K)]
    addp(C); ground(); game(230); bpy.context.scene.cycles.samples = 64; z = float(os.environ.get('Z', '1.22')); f = float(os.environ.get('FOV', '26'))
    for i, l in enumerate(((-1.1, 2.4, z + .25), (1.7, 2.0, z + .15), (1.7, -1.9, z + .25), (-2.5, -.4, z + .1))): shot(SHOTS + '/v%d.png' % i, l, (0, 0, z), f, (800, 900))
DO.update(form=st_form, vest=st_vest, belt=st_belt, vgear=st_vgear)

# ── рукавиці в позі хвата: ліпимо в осях гвинтівки (X праворуч, Y до дула, Z угору) рівно там, куди їх ставить rig.js (HOLD), потім переносимо в позу спокою ──
#    Поза спокою — як у render/skel.js: долоня дивиться НАЗАД, вісь кисті — від зап'ястка до пальців. rig.js на зброї завжди згинає кістку fing на CURL: пальці лівої, прив'язані до неї, розгинаємо тут рівно настільки ж, тож на зброї форма виходить точна, а вільна кисть напіврозкрита
GRIP0, GRIP1 = V(0, -.050, -.045), V(0, -.092, -.145); GAX = nrm(GRIP1 - GRIP0); GFW = V(0, -GAX[2], GAX[1]); CURL = 78.; WFING = dict(R=0., L=.55)
HOLDS = dict(R=(V(.0504, -.1493, -.0646), V(-.30, 1, -.3075), V(-.86, .32, -.05)), L=(V(-.0539, .2161, -.0820), V(.62, .80, .30), V(.34, -.10, 1)))          # rig.js HOLD[3]: зап'ясток, напрям п'ястка, долоня (гра → Blender: −x, z, y)
def hand_map(s):
    """жорстке перетворення «гвинтівка → поза спокою»"""
    W, d, n = HOLDS[s]; f = lambda a, b: np.stack([nrm(a), nrm(b - nrm(a) * (b @ nrm(a))), np.cross(nrm(a), nrm(b - nrm(a) * (b @ nrm(a))))], 1); db = nrm(J['fing' + s] - J['hand' + s]); R = f(db, V(0, -1, 0)) @ f(d, n).T; return R, J['hand' + s] - R @ W
def uncurl(P, w, s, back=False):
    """точки в позі спокою з пальцями на зброї → з пальцями, розігнутими на CURL (обернення двокісткового змішування); back — навпаки"""
    db = nrm(J['fing' + s] - J['hand' + s]); nb = nrm(V(0, -1, 0) - db * (V(0, -1, 0) @ db)); Rm = rotm(np.cross(db, nb), CURL); M = np.eye(3) * (1 - w)[:, None, None] + Rm * w[:, None, None]; M = M if back else np.linalg.inv(M); c = J['fing' + s]; return np.einsum('nij,nj->ni', M, P - c) + c
def fingers(s):
    """суглоби пальців: {палець: [основа, 1, 2, кінчик]}, зап'ясток, напрям до кісточок, долоня"""
    W, d, n = HOLDS[s]; d = nrm(d); n = nrm(n - d * (n @ d))
    if s == 'R':
        q = lambda x, f, k: GRIP0 + GAX * k + GFW * f + V(x, 0, 0); r = {m: [q(.0345, -.010, k - .003), q(.0165 - e, .0385, k), q(-.0130, .0365, k + .002), q(-.0275, .0195 - e, k + .003)] for m, k, e in (('mid', .0195, 0), ('rng', .0400, .001), ('pnk', .0590, .004))}
        # вказівний зігнутий на спуску (його передня грань y 0, z −58 мм): прямий палець у порожній руці під час кидка виглядав непристойним жестом
        r['idx'] = [V(.0350, -.058, -.0420), V(.0310, -.0120, -.0500), V(.0150, .0085, -.0560), V(-.0080, .0095, -.0590)]; r['thm'] = [V(.0330, -.120, -.0510), V(.0060, -.0960, -.0410), V(-.0250, -.066, -.0430), V(-.0275, -.036, -.0440)]; return r, W, d, n
    a = nrm(np.cross(n, d)); M0 = W + d * .090 + n * .010; r = {}
    for m, o, L in (('idx', .0296, (.046, .028, .023)), ('mid', .0099, (.048, .030, .024)), ('rng', -.0099, (.045, .028, .023)), ('pnk', -.0288, (.036, .022, .020))):
        # пальці лежать на боці цівки (пів ширини 23 мм), а не стирчать кігтем
        p = M0 + a * o - d * (.004 if m == 'rng' else .011 if m == 'pnk' else .002 if m == 'idx' else 0); g = lambda t: d * math.cos(t) + n * math.sin(t); T = np.radians(np.arange(5, 88, .5)); X = [abs((p + g(t) * L[0])[0] - .0338) for t in T]; t0 = T[int(np.argmin(X))]; p1 = p + g(t0) * L[0]; t = [t0, max(t0 + .55, 1.50) if p1[0] > .0325 else T[int(np.argmin([abs((p1 + g(u) * L[1])[0] - .0328) + (u < t0 + .25) for u in T]))], 0]; t[2] = max(t[1] + .35, 1.66); k = [p]
        for l, u in zip(L, t): k.append(k[-1] + g(u) * l)
        r[m] = k
    r['thm'] = [W + d * .022 + a * .016 + n * .004, V(-.0440, .268, -.0300), V(-.0350, .300, -.0060), V(-.0325, .327, .0040)]; return r, W, d, n
def wfing(P, r, s):
    """частка кістки fing для точок у позі хвата: чотири пальці за кісточками; великий — на кисті"""
    if not WFING[s]: return np.zeros(len(P))
    D = np.stack([np.min([seg_d(P, q[i], q[i + 1]) for i in range(3)], 0) for q in (r[k] for k in ('idx', 'mid', 'rng', 'pnk'))], 1); i = D.argmin(1); q0 = np.array([r[k][0] for k in ('idx', 'mid', 'rng', 'pnk')])[i]; q1 = np.array([r[k][1] for k in ('idx', 'mid', 'rng', 'pnk')])[i]; t = ((P - q0) * nrm2(q1 - q0)).sum(1); dt = np.min([seg_d(P, r['thm'][j], r['thm'][j + 1]) for j in range(3)], 0); return WFING[s] * sst(-.012, .012, t) * sst(-.002, .005, dt - D.min(1))
def st_gloves():
    out = []; G = {}
    for s in 'RL':
        r, W, d, n = fingers(s); R, t = hand_map(s); G['R' + s], G['t' + s] = R, t; uf = R.T @ nrm(J['hand' + s] - J['fore' + s]); allp = np.array([p for q in r.values() for p in q] + [W - uf * .05]); h = .0009; g = Grid(allp.min(0) - .030, allp.max(0) + .030, h); k_ = {'idx': (.0102, .0097, .0090, .0081), 'mid': (.0106, .0101, .0093, .0083), 'rng': (.0102, .0097, .0090, .0081), 'pnk': (.0094, .0089, .0082, .0075), 'thm': (.0145, .0125, .0108, .0094)}
        back = -nrm(n - nrm(d) * (n @ nrm(d))); a = np.cross(nrm(d), back); F4 = ('idx', 'mid', 'rng', 'pnk'); mc = [r[f][0] for f in F4]
        # долоня: від зап'ястка до кісточок
        for i, f in enumerate(F4): g.cone(W + (mc[i] - np.mean(mc, 0)) * .42, mc[i], .0165, .0122, .012)
        g.cone(W, r['thm'][0], .0170, .0165, .014); g.cone(r['thm'][0], r['thm'][1], .0165, .0128, .012); g.cone(r['thm'][1] * .4 + r['idx'][0] * .6, r['thm'][0], .0095, .0120, .014)
        fing = Grid(g.lo, g.ax[0][-1:].tolist() + g.ax[1][-1:].tolist() + g.ax[2][-1:].tolist(), h); fing.d = np.full(g.n, .05, np.float32); fing.n = g.n; fing.ax = g.ax
        for f, q in r.items():
            e = Grid.__new__(Grid); e.lo, e.h, e.n, e.ax, e.bg = g.lo, h, g.n, g.ax, .05; e.d = np.full(g.n, .05, np.float32)
            for i in range(3): e.cone(q[i], q[i + 1], k_[f][i], k_[f][i + 1], .003)
            for i in (1, 2): e.sph(q[i], k_[f][i] * 1.07, .004)
            fing.d = np.minimum(fing.d, e.d)
        g.d = smin(g.d, fing.d, .0060).astype(np.float32); g.cone(W + nrm(d) * .012, W - uf * .050, .0262, .0268, .012, (1.12, .86, tuple(np.cross(nrm(d), back))))
        X, Y, Z = (np.broadcast_to(v, g.n) for v in g.xyz((slice(None),) * 3)); P3 = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1); nz = noise3(P3, 60, 3, 2).reshape(g.n)
        u = ((P3 - W) @ uf).reshape(g.n); wr = np.exp(-((u + .004) / .012) ** 2); dd = g.d + .0015 * wr * np.abs(nz) * 1.5 - .0004 * nz                              # складки біля зап'ястка
        for f, q in r.items():
            for i in (1, 2):                                                                             # поперечні залами на суглобах
                ax = nrm(q[i + 1] - q[i - 1]); L = (P3 - q[i]); al = (L @ ax).reshape(g.n); rr = np.linalg.norm(L - (L @ ax)[:, None] * ax, axis=1).reshape(g.n); dd = dd + .0005 * np.cos(al / .0046 * np.pi * 2) * np.exp(-(al / .0070) ** 2) * (rr < .017)
        cu = np.maximum(np.abs(u + .030) - .0125, 0); dd = dd - .0022 * (cu < 1e-6) ; dd = groove(dd, np.abs(u + .030) - .0135, .0010, .0010)
        gun = Grid.__new__(Grid); gun.lo, gun.h, gun.n, gun.ax, gun.bg = g.lo, h, g.n, g.ax, .05; gun.d = np.full(g.n, .05, np.float32)                               # затиснуті площини там, де рука торкається зброї
        if s == 'R': gun.box((GRIP0 + GRIP1) / 2 + V(0, 0, .006), (.0155, .0235, .062), .010, 0, np.stack([V(1, 0, 0), GFW, -GAX], 1)); gun.box((0, -.012, -.012), (.0165, .152, .026), .004)
        else: gun.box((0, .240, 0), (.0230, .165, .0270), .007)
        dd = np.maximum(dd, -(gun.d - .0004)); body = gcopy(g, dd); P1, F1 = body.mesh(); P1 = fine(P1, F1)
        kn = Grid.__new__(Grid); kn.lo, kn.h, kn.n, kn.ax, kn.bg = g.lo, h, g.n, g.ax, .05; kn.d = np.full(g.n, .05, np.float32)                                     # тверда накладка на кісточках
        for i, f in enumerate(F4): p = mc[i] + back * .0105; fr = np.stack([a, nrm(d), back], 1); fr[:, 0] = np.cross(fr[:, 1], fr[:, 2]); kn.box(p - nrm(d) * .003, (.0092, .0120, .0050), .0035, .0035, fr)
        P2, F2 = kn.mesh(); P2 = fine(P2, F2); pads = Grid.__new__(Grid); pads.lo, pads.h, pads.n, pads.ax, pads.bg = g.lo, h, g.n, g.ax, .05; pads.d = np.full(g.n, .05, np.float32)
        for f in F4: q = r[f]; m = (q[0] * .42 + q[1] * .58); t_ = nrm(q[1] - q[0]); nb = nrm(nrm(q[1] - q[0]) - nrm(q[2] - q[1])) if f != 'idx' or s == 'L' else back; nb = nrm(nb - t_ * (nb @ t_)); fr = np.stack([np.cross(t_, nb), t_, nb], 1); pads.box(m + nb * .0088, (.0058, .0085, .0024), .0018, .001, fr)
        P5, F5 = pads.mesh(); tr = lambda P: uncurl(P @ R.T + t, wfing(P, r, s), s); wo = [wfing(P, r, s) for P in (P1, P2, P5)]; G['wP' + s], G['wF' + s] = np.concatenate([tr(P1), tr(P2), tr(P5)])[::3].astype(np.float32), np.concatenate(wo)[::3].astype(np.float32); out += [('glove_' + s, tr(P1), F1, 'glove'), ('knuck_' + s, tr(P2), F2, 'pad'), ('fpads_' + s, tr(P5), F5, 'pad')]
        G['fing' + s] = np.array([q for f in F4 for q in r[f]]); log('рука', s, 'зап→кісточки мм', round(np.linalg.norm(d) * 1000, 1), 'кістка', round(np.linalg.norm(J['fing' + s] - J['hand' + s]) * 1000, 1))
    save('grip', **G); savep('gloves', out)
def gwf(P, s):
    """частка кістки fing для точок рукавиці в позі спокою — найближча точка високої сітки"""
    from mathutils.kdtree import KDTree
    G = load('grip'); Q, w = G['wP' + s], G['wF' + s]
    if not w.any(): return np.zeros(len(P))
    k = KDTree(len(Q)); [k.insert(q, i) for i, q in enumerate(Q.tolist())]; k.balance(); return np.array([w[k.find(p)[1]] for p in np.asarray(P).tolist()])
def gunbox():
    """проста гвинтівка для перевірки хвата (осі зброї)"""
    g = Grid((-.05, -.36, -.20), (.05, .52, .10), .002); g.box((0, .02, .0), (.017, .115, .032), .005); g.box((0, .240, 0), (.023, .165, .027), .008); g.box((GRIP0 + GRIP1) / 2, (.0155, .0235, .054), .010, 0, np.stack([V(1, 0, 0), GFW, -GAX], 1)); g.cone((0, .40, 0), (0, .50, 0), .009, .011, 0); g.box((0, -.28, -.02), (.02, .065, .055), .012); g.box((0, -.15, 0), (.013, .08, .013), .008); g.box((0, .078, -.11), (.012, .032, .075), .004, 0, rotm((1, 0, 0), 8)); g.box((0, .01, .052), (.014, .035, .020), .006); return g.mesh()
def st_vglove():
    clear(); G = load('grip'); P, F = gunbox(); C = []
    for s, o in (('R', 0), ('L', 0)):
        R, t = G['R' + s], G['t' + s]
        for n, q, f, m in loadp('gloves'):
            if n.endswith(s): C.append((n, (uncurl(q, gwf(q, s), s, True) - t) @ R, f, m))
    addp(C + [('gun', P, F, 'poly')]); studio(); bpy.context.scene.cycles.samples = 64
    for i, (l, c) in enumerate((((.42, -.12, .10), (0, .02, -.04)), ((-.45, .10, .02), (0, .08, -.04)), ((.40, .55, .12), (0, .26, -.02)), ((-.40, .60, -.12), (0, .24, -.02)))): shot(SHOTS + '/gl%d.png' % i, l, c, 36, (900, 700))
DO.update(gloves=st_gloves, vglove=st_vglove)

# ── шоломи: 1 — легкий голий, 2 — в чохлі з рейками, 3 — повний з піднятим щитком і захистом шиї ──
def helm(k):
    h = .0014; g = Grid((-.165, -.215, 1.52), (.165, .235, 1.875), h); X, Y, Z = (np.broadcast_to(v, g.n) for v in g.xyz((slice(None),) * 3)); fi = np.degrees(np.arctan2(np.abs(X), Y + .012)); A, B, C, c = ((.1095, .1330, .1150, 1.7120), (.1120, .1360, .1180, 1.7130), (.1240, .1420, .1240, 1.7120))[k - 1]; e_ = 2.15 if k < 3 else 2.25
    q = (np.abs(X / A) ** e_ + np.abs((Y + .012) / B) ** e_ + np.abs((Z - c) / C) ** e_) ** (1 / e_); o = (q - 1) * (A + B + C) / 3
    zz = {1: ([0, 32, 52, 78, 118, 140, 160, 180], [1.7400, 1.7400, 1.7500, 1.7560, 1.7420, 1.6900, 1.6640, 1.6600]), 2: ([0, 34, 54, 80, 118, 140, 160, 180], [1.7370, 1.7370, 1.7480, 1.7530, 1.7380, 1.6820, 1.6580, 1.6540]), 3: ([0, 38, 58, 76, 110, 140, 180], [1.7370, 1.7360, 1.7050, 1.6620, 1.6480, 1.6440, 1.6420])}[k]
    ez = np.interp(fi.ravel(), *zz).reshape(g.n); P3 = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1); nz = lambda sc, sd, st=(1, 1, 1): noise3(P3 * np.array(st), sc, sd, 2).reshape(g.n); rim = Z - ez; d = o.copy(); parts = []
    if k == 1: d = groove(d, np.abs(X) - .040, .0016, .0012); d = d + .0030 * sst(.0010, -.0010, np.maximum(np.abs(np.abs(X) - .058) - .0045, np.abs(np.abs(Y + .02) - .034) - .020)) - .0014 * np.exp(-((rim - .003) / .004) ** 2)
    else:                                                                                    # тканинний чохол: шви, липучки, хвилі біля краю
        d = d - .0012 - .0016 * np.abs(nz(26, 11, (1, 1, .7))) * np.exp(-np.maximum(rim - .01, 0) / .035) - .0006 * nz(20, 12); d = groove(d, np.abs(X) - .040 - .10 * np.maximum(1.80 - Z, 0) * 0, .0016, .0013); d = groove(d, np.where(np.abs(X) > .04, Y + .020 - .25 * (Z - 1.76), 1), .0016, .0011); vc = np.maximum(np.maximum(np.abs(X) - .030, np.abs(Y + .025) - .042), 1.79 - Z); vs = np.maximum(np.abs(Y + .035) - .032, np.abs(Z - 1.785) - .016); d = d - .0014 * sst(.0008, -.0008, vc) - .0014 * sst(.0008, -.0008, vs) * (np.abs(X) > .06) - .0020 * np.exp(-((rim - .0050) / .0045) ** 2); d = groove(d, rim - .0125, .0014, .0010)
    d = np.maximum(d, -rim); cav = np.maximum(o + .0105, rim - .030); d = np.maximum(d, -cav); shell = gcopy(g, d); parts.append(('shell', shell, 'shell' if k == 1 else 'helm'))
    gg = lambda: gcopy(g, np.full(g.n, .05)); rl = gg(); zr = np.interp(fi.ravel(), [50, 70, 100, 135], [1.7640, 1.7730, 1.7690, 1.7420] if k < 3 else [1.752, 1.748, 1.740, 1.724]).reshape(g.n); a1, a2 = (56, 134); r_ = np.maximum(np.maximum(np.abs(o - .0035) - .0040, np.abs(Z - zr) - .0105), np.maximum(a1 - fi, fi - a2) * .0021); r_ = np.maximum(r_, -np.maximum(np.maximum(np.abs(((fi / 6.5) % 1) - .5) * .014 - .0032, np.abs(Z - zr) - .0050), .0045 - o)); rl.d = r_.astype(np.float32)
    n0 = lambda az, z: None
    def surf(az, z):
        """точка й нормаль оболонки на азимуті az (град., 0 — перед) і висоті z"""
        D = V(math.sin(math.radians(az)), math.cos(math.radians(az)), 0); t = np.linspace(0, .2, 800); p = V(0, -.012, z) + t[:, None] * D; v = (np.abs(p[:, 0] / A) ** e_ + np.abs((p[:, 1] + .012) / B) ** e_ + np.abs((p[:, 2] - c) / C) ** e_); i = np.argmax(v > 1); p = p[i]; n = nrm(V(np.sign(p[0]) * np.abs(p[0] / A) ** (e_ - 1) / A, np.sign(p[1] + .012) * np.abs((p[1] + .012) / B) ** (e_ - 1) / B, np.sign(p[2] - c) * np.abs((p[2] - c) / C) ** (e_ - 1) / C)); return p, frame(n, (0, 0, 1))
    p, R = surf(0, 1.782); rl.box(p + R[:, 2] * .0035, (.0200, .0250, .0045), .003, .001, R); rl.box(p + R[:, 2] * .0090, (.0115, .0160, .0035), .002, .001, R)
    if k == 2: rl.box(p + R[:, 2] * .0190 + R[:, 1] * .006, (.0100, .0125, .0110), .003, .002, R); rl.box(p + R[:, 2] * .0330 + R[:, 1] * .008, (.0150, .0075, .0070), .003, .002, R)
    parts.append(('rail', rl, 'poly')); s_ = gg()
    if k >= 2:
        p, R = surf(180, 1.742 if k == 2 else 1.735); s_.box(p + R[:, 2] * .010, (.0400, .0210, .0125), .007, .002, R); s_.box(p + R[:, 2] * .0215, (.0410, .0105, .0020), .0018, .001, R); p, R = surf(176, 1.808); s_.box(p + R[:, 2] * .008, (.0130, .0200, .0085), .004, .002, R); s_.d = s_.d - (.0010 * nz(60, 14)).astype(np.float32); parts.append(('batt', s_, 'pouch'))
    if k == 3:                                                                              # піднятий щиток на шарнірах і пелерина шиї
        # опущений щиток: сталева дуга з вікном, оправою, болтами й козирком до шолома — третій рівень видно з будь-якого боку
        rr = np.sqrt((P3[:, 0] / .1375) ** 2 + ((P3[:, 1] + .012) / .1590) ** 2 + ((P3[:, 2] - 1.70) / .42) ** 2); az = np.arctan2(np.abs(P3[:, 0]), P3[:, 1] + .012); so = (rr - 1) * .148; Z3 = P3[:, 2]; top = 1.7540; bot = 1.6440 + .030 * sst(.55, 1.25, az)
        body_ = np.maximum(np.maximum(Z3 - top, bot - Z3), (az - 1.33) * .14); wd = np.hypot(np.maximum(az * .148 - .1080, 0), np.maximum(np.abs(Z3 - 1.6970) - .0120, 0)) - .0130; pl = np.maximum(np.maximum(np.abs(so) - .0032, body_), -wd); fr = np.maximum(np.abs(so - .0030) - .0034, np.abs(wd - .0022) - .0024); ed_ = np.maximum(np.abs(so - .0020) - .0030, np.abs(body_ + .0030) - .0030); cap_ = np.maximum(np.maximum(np.abs(Z3 - 1.7515) - .0030, so - .002), np.maximum(-(o.ravel() + .004), (az - 1.33) * .14))
        v = gg(); v.d = np.maximum(np.abs(so + .0010) - .0014, wd - .0012).reshape(g.n).astype(np.float32); fg = gg(); fg.d = np.minimum(np.minimum(smin(pl, fr, .0012), smin(ed_, cap_, .002)), .05).reshape(g.n).astype(np.float32)
        bt_ = gg()
        for s in (1, -1):
            for q_, z_ in ((.18, 1.7390), (.62, 1.7390), (1.02, 1.7390), (.30, 1.6575), (.80, 1.6660)): r_ = 1.018; c_ = V(.1375 * r_ * math.sin(q_) * s, -.012 + .1590 * r_ * math.cos(q_), z_); bt_.sph(c_, .0042, .0010)
            p, R = surf(74 * s, 1.742); fg.box(p + R[:, 2] * .010, (.0170, .0170, .0080), .005, .003, R); fg.sph(p + R[:, 2] * .018, .0095, .002)
        parts += [('visor', v, 'lens'), ('hinge', fg, 'poly'), ('bolt', bt_, 'poly')]; nk = gg(); rad = np.sqrt((X / .118) ** 2 + ((Y + .010) / .136) ** 2); fl = .10 * np.maximum(1.65 - Z, 0); n_ = np.maximum(np.maximum(np.abs((rad - 1) * .127 - fl) - .0065, np.maximum(Z - 1.662, 1.578 - Z)), (100 - fi) * .0022); n_ = n_ - .0018 * sst(.0115, .0095, np.abs((((Z - 1.60) / .034) % 1 - .5) * .034)) - .0008 * nz(40, 16); nk.d = n_.astype(np.float32); parts.append(('neck', nk, 'helm'))
    st = gg(); hg = HEAD_G.setdefault('g', head_grid(.002)); pr = lambda p, off=.0035: np.asarray(p, float) - hg.grad(np.array([p], float))[0] * (hg.at(np.array([p], float))[0] - off)
    for s in (1, -1):
        L = [pr(V(x * s, y, z)) for x, y, z in ((.080, .025, 1.735), (.078, .026, 1.700), (.075, .030, 1.665), (.067, .046, 1.630), (.050, .070, 1.598), (.026, .092, 1.580), (0, .100, 1.576))]; st.path(L, .0042, .002); st.path([pr(V(.079 * s, -.055, 1.71)), pr(V(.074 * s, -.030, 1.635)), pr(V(.066 * s, .030, 1.608)), L[4]], .0036, .002)
    st.box(pr(V(0, .10, 1.579)), (.0180, .0060, .0100), .004, .003); parts.append(('strap', st, 'web')); r = []
    for n, gr, m in parts: P, F = gr.mesh(); r.append(('h%d_%s' % (k, n), fine(P, F), F, m))
    return r
HEAD_G = {}
# ── польовий кашкет для бійця без шолома: м'яка тулія по формі голови, вигнутий прострочений козирок, чиста липучка спереду ──
def cap():
    g = Grid((-.104, -.140, 1.688), (.104, .188, 1.832), .0012); X, Y, Z = (np.broadcast_to(v, g.n) for v in g.xyz((slice(None),) * 3)); P3 = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1); hd = HEAD_G.setdefault('g', head_grid(.002)).at(P3).reshape(g.n); fi = np.degrees(np.arctan2(np.abs(X), Y + .014)); nz = lambda sc, sd, st=(1, 1, 1): noise3(P3 * np.array(st), sc, sd, 2).reshape(g.n)
    ez = np.interp(fi.ravel(), [0, 40, 75, 100, 140, 180], [1.7390, 1.7360, 1.7300, 1.7255, 1.7130, 1.7080]).reshape(g.n); rim = Z - ez; off = .0066 + .0072 * sst(1.750, 1.785, Z) * sst(-.055, .045, Y) + .0022 * sst(1.77, 1.80, Z)
    d = hd - off - .0017 * np.abs(nz(24, 31, (1, 1, .55))) * sst(20, 60, fi) - .0009 * nz(15, 32) - .0012 * np.exp(-((rim - .0065) / .0050) ** 2); r_ = np.hypot(X, Y + .014)
    for f0 in (0, 47, 93, 140, 180): d = groove(d, np.where(Z > 1.735, np.abs(fi - f0) * math.pi / 180 * np.maximum(r_, .004), 1), .0014, .0010); d = d - .0005 * np.exp(-((np.abs(fi - f0) * math.pi / 180 * r_ - .0042) / .0014) ** 2)
    d = groove(d, rim - .0135, .0012, .0009); d = np.maximum(d, -rim); crown = gcopy(g, d); crown.sph((0, -.014, 1.8125), .0062, .002)
    for s in (1, -1): crown.sph((.052 * s, .034, 1.7935), .0030, .001)
    pt = gcopy(g, np.maximum(np.maximum(np.abs(d + .0) - .0016, np.maximum(np.abs(X) - .0330, np.abs(Z - 1.7700) - .0165)), .03 - Y)); zp = 1.7440 - 2.7 * X ** 2 - .23 * (Y - .092) + 12 * np.maximum(np.abs(X) - .055, 0) ** 2 * 0; o = ((np.abs(X) / .0800) ** 2.35 + (np.abs(np.maximum(Y - .070, 0)) / .0980) ** 2.35) ** (1 / 2.35); o = (o - 1) * .083
    v = np.maximum(np.abs(Z - zp) - .0019 - .0008 * np.exp(-((o + .0032) / .0026) ** 2), o); v = np.maximum(v, .052 - Y)
    for k in (.0085, .0150, .0215, .0280, .0345): v = v + .0006 * np.exp(-((o + k) / .0011) ** 2)
    v = np.maximum(v, -(hd - .003)); peak = gcopy(g, v); r = []
    for n, q, m in (('crown', crown, 'helm'), ('peak', peak, 'helm'), ('patch', pt, 'velcro')): P, F = q.mesh(); r.append(('cap_' + n, fine(P, F), F, m)); log('кашкет', n, len(F))
    return r
def st_cap(): savep('cap', cap())
DO.update(cap=st_cap)
def st_helms():
    out = []
    for k in (1, 2, 3): out += helm(k); log('шолом', k)
    savep('helms', out)

# ── рюкзаки ──
def st_bags():
    out = []; A = []; jk = loadc('jacket')[0]; tf = jk['lF'][jk['lisl'] < 2]; ve = {p['name']: p for p in loadc('vest')}; T = bvh((jk['lP'], jk['lF']), *[(ve[n]['lP'], ve[n]['lF']) for n in ('v1_strap_R', 'v1_strap_L', 'v1_front', 'v1_back')])
    for k in (1, 2):
        h = .0021 if k == 2 else .0017; lo, hi = ((-.16, -.335, 1.04), (.16, -.105, 1.56)) if k == 1 else ((-.255, -.470, .96), (.255, -.105, 1.735)); g = Grid(lo, hi, h); X, Y, Z = (np.broadcast_to(v, g.n) for v in g.xyz((slice(None),) * 3)); P3 = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1); nz = lambda sc, sd, st=(1, 1, 1): noise3(P3 * np.array(st), sc, sd, 2).reshape(g.n); ax = np.abs(X)
        if k == 1: g.box((0, -.206, 1.298), (.128, .074, .222), .042); g.box((0, -.282, 1.225), (.108, .030, .125), .026, .010); zs, xm = (1.385, 1.195), .128; bk = -.300
        else: g.box((0, -.245, 1.275), (.160, .115, .262), .055); g.box((0, -.372, 1.190), (.128, .046, .150), .034, .014); g.box((0, -.272, 1.560), (.158, .108, .050), .040, .012); [g.box((.186 * s, -.262, 1.165), (.036, .070, .120), .026, .012) for s in (1, -1)]; zs, xm = (1.420, 1.275), .160; bk = -.40
        d = g.d + .0060 * (nz(9, 21) * .5 - .3 * np.abs(nz(13, 22, (1, 1, 1.4)))) + .0030 * np.abs(nz(30, 23, (1, 1, 1.8))) - .0010 * nz(70, 24)
        for z in zs:                                                                         # стяжки
            b = np.abs(Z - z - .010 * np.cos(X * 14)) - .0115; d = d - .0030 * sst(.0010, -.0010, b) * (ax < (xm + .1)) + .0060 * np.exp(-(np.maximum(b, 0) / .016) ** 2) * (b > 0)
        d = d + .0022 * np.exp(-((ax - xm * .80) / .0026) ** 2) * (Y < -.20) * (Z > (1.36 if k == 1 else 1.35)); yq = (Z - (1.225 if k == 1 else 1.190)) / .0385; rows = sst(.0128, .0112, np.abs(yq % 1 - .5) * .0385) * (Y < bk) * (np.abs(yq) < 2.5) * (ax < .095); d = d - .0019 * rows * (1 - np.exp(-((np.abs((X / .038) % 1 - .5) * .038) / .0018) ** 2))
        zip_ = Z - (1.345 if k == 1 else 1.330) - .02 * np.sin(np.clip(ax / .1, 0, 1.5)); d = d - .0024 * sst(.0070, .0055, np.abs(zip_)) * (Y < bk + .02) + .0018 * np.exp(-(zip_ / .0014) ** 2) * (Y < bk + .02); g2 = gcopy(g, d); P, F = g2.mesh(); out.append(('b%d_sack' % k, fine(P, F), F, 'bag'))
        s_ = gcopy(g, np.full(g.n, .05))
        for z in zs:
            for s in (1, -1): s_.box((s * xm * .52, bk + (.018 if k == 1 else .008) + (0 if z < 1.35 else .030 if k == 1 else .045), z - .012), (.0150, .0060, .0190), .003, .002)
        s_.path([(-.030, -.19, 1.515 if k == 1 else 1.600), (-.022, -.20, 1.545 if k == 1 else 1.625), (.022, -.20, 1.545 if k == 1 else 1.625), (.030, -.19, 1.515 if k == 1 else 1.600)], .0058, .002)
        if k == 2:                                                                           # скатка на клапані, два паски
            r = gcopy(g, np.full(g.n, .05)); q = np.hypot(Y + .275, (Z - 1.655)); an = np.arctan2(Z - 1.655, Y + .275); r.d = (np.maximum(q - .058 - .0025 * np.sin(an * 3 + X * 30) - .0020 * np.abs(nz(26, 26)), ax - .195) - .003).astype(np.float32); sp = np.maximum(np.abs(np.hypot(Y + .275, Z - 1.655) - .0625) - .0022, np.abs(ax - .100) - .0125); s_.d = np.minimum(s_.d, sp.astype(np.float32)); r.d = r.d + (.0050 * np.exp(-((ax - .100) / .018) ** 2)).astype(np.float32); P, F = r.mesh(); out.append(('b2_roll', fine(P, F), F, 'foam'))
        P, F = s_.mesh(); out.append(('b%d_hard' % k, fine(P, F), F, 'poly' if k == 1 else 'web'))
        for s, n in ((1, 'R'), (-1, 'L')):
            A.append(cpart('b%d_sh_%s' % (k, n), *band(T, V(.124 * s, -.020, 1.335), V(1, 0, 0), .046, .0085 if k == 1 else .011, .001, X=(0, 1, 0), arc=(-30, 162), n=80, m=5, lo=8, R=.36, wav=.0010, prof=lambda a, x: .0018 * np.cos(x / .046 * np.pi) - .0013 * np.exp(-((np.abs(x) - .016) / .0015) ** 2)), 'bag', 'chest'))
            A.append(cpart('b%d_un_%s' % (k, n), *band(bvh((jk['lP'], tf), *[(ve[q]['lP'], ve[q]['lF']) for q in ('v1_front', 'v1_back', 'v1_cumb_R', 'v1_cumb_L')]), V(0, -.015, 1.225), nrm(V(.10 * s, -.38, 1)), .026, .0034, .0012, arc=((-62, 54) if s > 0 else (126, 242)), n=60, m=3, lo=5, R=.32, wav=.0004), 'web', 'chest'))
    savep('bags', out); savec('bag', A)
DO.update(helms=st_helms, bags=st_bags)
