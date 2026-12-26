# br3_soldier.py — боєць br3 (вид збоку): тіло → тканина (симуляція) → спорядження → низькополігональні рівні → запікання → експорт.
#   Запуск частинами:  blender.exe -b --factory-startup --python blender/br3_soldier.py -- <етап> [етап…]
#   Етапи: body  — тіло-манекен (SDF).   Далі дивись DO[...] унизу. Робочі файли: <чернетка>/art/soldier/work, знімки: …/shots
import os, sys
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'br3_soldier_lib.py'), encoding='utf-8').read())
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

# ═══ 1. ТІЛО ═══
def body_grid(h=.005, ext=False, part=None):
    """анатомічний манекен 1,80 м; кисті й ступні спрощені (на них рукавиці й черевики); ext — основа для викрійок: без кистей, ступень і голови, передпліччя й гомілки продовжено"""
    g = Grid((-.62, -.30, -.15), (.62, .34, 1.84), h)
    # тулуб: таз, живіт, грудна клітка (part='arms' — лише руки, 'torso' — лише тулуб)
    if part != 'arms': _torso(g)
    for s in (1, -1):
        k = 'R' if s > 0 else 'L'
        if part != 'torso': _arm(g, s, k, ext)
        if part is None: _leg(g, s, k, ext)
    if ext or part: return g
    # голова
    g.ell((0, -.002, 1.715), (.077, .098, .086), .02); g.ell((0, .034, 1.660), (.061, .066, .080), .03); g.cone((0, .070, 1.592), (0, .074, 1.602), .024, .022, .03)
    for s in (1, -1): g.cone((.050 * s, .008, 1.625), (.012 * s, .074, 1.590), .024, .020, .02); g.ell((.036 * s, .068, 1.655), (.026, .022, .026), .02); g.ell((.079 * s, -.004, 1.672), (.010, .020, .032), .008)
    g.cone((0, .094, 1.688), (0, .112, 1.650), .009, .013, .012); g.cone((-.030, .088, 1.706), (.030, .088, 1.706), .013, .013, .015)
    return g
def _torso(g):
    g.ell((0, -.008, .955), (.160, .104, .105), .03); g.ell((0, .004, 1.09), (.136, .092, .15), .05); g.ell((0, -.016, 1.285), (.158, .112, .195), .05); g.ell((0, -.012, 1.385), (.172, .100, .105), .04)
    g.cone((0, -.034, 1.45), (0, -.012, 1.625), .064, .059, .03)                                  # шия
    g.cone((0, .055, 1.0), (0, .068, 1.24), .055, .045, .05)                                      # прес
    for s in (1, -1):
        S = V(s, 1, 1)
        g.ell(V(.078, .064, 1.352) * S, (.090, .040, .060), .03, rotm((0, 0, 1), -14 * s))        # груди
        g.cone(V(.128, -.048, 1.345) * S, V(.098, -.040, 1.115) * S, .056, .046, .04)              # найширші
        g.cone(V(.012, -.050, 1.555) * S, V(.150, -.034, 1.476) * S, .040, .036, .035)             # трапеції
        g.ell(V(.085, -.092, 1.36) * S, (.070, .030, .085), .035, rotm((0, 0, 1), 12 * s))         # лопатки
        g.ell(V(.075, -.066, .925) * S, (.083, .070, .092), .035)                                  # сідниці
        g.cone(V(.052, .000, 1.440) * S, V(.17, -.012, 1.462) * S, .030, .034, .03)                # ключиця
def _arm(g, s, k, ext):
    A, E, W = J['arm' + k], J['fore' + k], J['hand' + k]
    F = frame(E - A, (0, 1, 0)); at = lambda x, y, t: A + F @ V(-x * s, y, t * np.linalg.norm(E - A))   # y — уперед, x — назовні
    g.ell(A + V(.012 * s, 0, -.012), (.060, .064, .078), .03, F)                               # дельта
    g.cone(at(0, 0, .05), at(0, 0, .97), .053, .040, .02); g.ell(at(-.004, .022, .52), (.040, .040, .105), .02, F); g.ell(at(.004, -.024, .46), (.044, .040, .118), .02, F)
    G = frame(W - E, (0, 1, 0)); L = np.linalg.norm(W - E); af = lambda x, y, t: E + G @ V(-x * s, y, t * L)
    g.cone(af(0, 0, .0), af(0, 0, .98), .043, .027, .02, (1.08, .92, (0, 1, 0))); g.ell(af(.006, .006, .24), (.046, .040, .085), .02, G)
    if ext: q = nrm(W - E); g.cone(W, W + q * .16, .030, .031, .02)
    else: g.cone(W, J['fing' + k], .031, .040, .02, (1.1, .62, (0, 1, 0))); g.cone(J['fing' + k], J['tip' + k], .036, .024, .015, (1.15, .6, (0, 1, 0)))
def _leg(g, s, k, ext):
    H, K, N = J['thigh' + k], J['shin' + k], J['foot' + k]; F2 = frame(K - H, (0, 1, 0)); LL = np.linalg.norm(K - H); th = lambda x, y, t: H + F2 @ V(-x * s, y, t * LL)
    g.cone(th(.0, -.004, .06), th(0, 0, .97), .091, .056, .03); g.ell(th(.014, .034, .42), (.066, .054, .185), .03, F2); g.ell(th(-.006, -.038, .48), (.062, .050, .175), .03, F2); g.ell(th(-.036, .010, .24), (.054, .062, .14), .03, F2)
    g.sph(K + V(0, .008, 0), .055, .02); g.ell(K + V(0, .036, .004), (.030, .026, .034), .015)
    F3 = frame(N - K, (0, 1, 0)); LS = np.linalg.norm(N - K); sh = lambda x, y, t: K + F3 @ V(-x * s, y, t * LS)
    g.cone(sh(0, 0, .02), sh(0, 0, .97), .051, .035, .02); g.ell(sh(-.014, -.030, .30), (.044, .048, .120), .02, F3); g.ell(sh(.016, -.028, .27), (.040, .048, .110), .02, F3); g.ell(sh(.012, .012, .35), (.034, .034, .13), .02, F3)
    if ext: q = nrm(N - K); g.cone(N, N + q * .2, .038, .044, .02); return
    g.cone(N, N + V(0, -.028, -.045), .036, .036, .02); g.cone(N + V(0, .01, -.02), J['toe' + k] + V(0, 0, .002), .038, .032, .02, (1.25, .85)); g.cone(J['toe' + k], J['toeEnd' + k], .032, .022, .015, (1.35, .8))
def per(P, E, z, xr=None):
    """обхват у перерізі z (для перевірки пропорцій)"""
    a, b = P[E[:, 0]], P[E[:, 1]]; m = (a[:, 2] - z) * (b[:, 2] - z) < 0; q = a[m] + (b[m] - a[m]) * ((z - a[m, 2]) / (b[m, 2] - a[m, 2]))[:, None]
    if xr: q = q[(q[:, 0] > xr[0]) & (q[:, 0] < xr[1])]
    if len(q) < 3: return 0
    q = q[:, :2]; c = q.mean(0); a = np.arctan2(*(q - c).T); q = q[np.argsort(a)]
    h = np.argsort(np.arctan2(q[:, 1] - c[1], q[:, 0] - c[0])); q = q[h]; return np.linalg.norm(q - np.roll(q, 1, 0), axis=1).sum()
def redist(P, F, lo, hi, h, band=.11):
    """справжня відстань до замкненої сітки (вузька смуга ±band)"""
    g = Grid(lo, hi, h); T = vdb.createLinearTransform(voxelSize=1.); q = vdb.FloatGrid.createLevelSetFromPolygons(((P - g.lo) / h).astype(np.float32), quads=F.astype(np.uint32), transform=T, halfWidth=band / h); q.copyToArray(g.d); g.d *= h; return g
def boot_shaft(g):
    for s in 'RL': u = nrm(J['shin' + s] - J['foot' + s]); g.cone(J['foot' + s] + u * -.02, J['foot' + s] + u * .150, .057, .058, .02)
def st_body():
    g = body_grid(.004); boot_shaft(g); P, F = g.mesh(); L = Lap(len(P), edges_of(F)); P = L.smooth(P, 4, .5, taubin=True); E = L.E; g = redist(P, F, (-.62, -.30, -.05), (.62, .34, 1.84), .004); assert g.at(np.array([[0, 0, 1.2]]))[0] < 0 < g.at(np.array([[0, .25, 1.2]]))[0]; save('body', P=P, F=F, sdf=g.d, lo=g.lo, h=g.h)
    g8 = body_grid(.008); boot_shaft(g8); Pc, Fc = g8.mesh(); Pc = Lap(len(Pc), edges_of(Fc)).smooth(Pc, 3, .5, taubin=True); save('collider', P=Pc, F=Fc, W=skinw(Pc)); log('колайдер', len(Fc))
    ge = body_grid(.004, True); Pe, Fe = ge.mesh(); ge = redist(Pe, Fe, (-.62, -.30, -.15), (.62, .34, 1.66), .004, .14); save('guide', sdf=ge.d, lo=ge.lo, h=ge.h)
    for nm in ('torso', 'arms'): ge = body_grid(.004, True, nm); Pe, Fe = ge.mesh(); ge = redist(Pe, Fe, (-.62, -.30, .60), (.62, .40, 1.66), .004, .14); save('guide_' + nm, sdf=ge.d, lo=ge.lo, h=ge.h)
    log('body', len(P), 'bbox', P.min(0).round(3), P.max(0).round(3))
    for n, z, xr in (('neck', 1.53, None), ('chest', 1.35, (-.2, .2)), ('waist', 1.12, (-.25, .25)), ('hips', .93, (-.25, .25)), ('thigh', .78, (0, .3)), ('knee', .51, (0, .3)), ('calf', .37, (0, .3)), ('ankle', .12, (0, .3))): log(n, 'обхват', round(per(P, E, z, xr) * 100, 1), 'см')
def body_sdf(n='body'):
    d = load(n); g = Grid.__new__(Grid); g.d = d['sdf']; g.lo = d['lo']; g.h = float(d['h']); g.n = np.array(g.d.shape); return (g, d['P'], d['F']) if 'P' in d else g
def st_vbody():
    clear(); d = load('body'); o = new_mesh('body', d['P'], d['F']); o.data.materials.append(mat('clay', (.42, .36, .31), .6)); ground(); studio(); bpy.context.scene.cycles.samples = 32
    for i, (l, r) in enumerate((((0, 4.2, 1.2), (900, 1000)), ((3.2, 2.7, 1.2), (900, 1000)), ((4.2, 0, 1.2), (900, 1000)), ((-1.5, -3.9, 1.2), (900, 1000)))): shot(SHOTS + '/body%d.png' % i, l, (0, 0, .93), 27, r)

# ═══ 2. ТКАНИНА ═══
def cast(g, C, D, iso, tmax=.3, st=.003):
    """промені зсередини: перша точка, де відстань до тіла більша за iso (iso — на кожен промінь)"""
    n = len(C); iso = np.broadcast_to(iso, (n,)); T = np.arange(0, tmax, st); Q = np.stack([g.at(C + D * t) for t in T], 1) - iso[:, None]; hit = Q > 0; i = np.where(hit.any(1), hit.argmax(1), len(T) - 1); i = np.maximum(i, 1); a, b = Q[np.arange(n), i - 1], Q[np.arange(n), i]
    return C + D * (T[i - 1] + st * np.clip(-a / np.maximum(b - a, 1e-6), 0, 1))[:, None]
def weld(P, F, UV, tags, eps=1e-5):
    q = np.round(P / eps).astype(np.int64); _, i, inv = np.unique(q, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); o = np.argsort(i); r = np.empty(len(o), int); r[o] = np.arange(len(o)); i = i[o]; inv = r[inv]; return P[i], inv[F], UV, {k: v[i] for k, v in tags.items()}
def mirror(P, F, UV, tags, du=0.):
    """додати дзеркальну половину (ліву); її UV зсунуто на du"""
    n = len(P); P2 = P.copy(); P2[:, 0] *= -1; UV2 = UV[:, ::-1].copy(); UV2[..., 0] = -UV2[..., 0] + du; return weld(np.concatenate([P, P2]), np.concatenate([F, F[:, ::-1] + n]), np.concatenate([UV, UV2]), {k: np.concatenate([v, -v if k == 'side' else v]) for k, v in tags.items()})
def drape(g, P, F, ease, fix, it, step=.6):
    """розправити сітку по поверхні «тіло + ease»: згладжування вздовж поверхні й притягування"""
    L = Lap(len(P), edges_of(F)); fr = (~fix)[:, None]
    for i in range(it): P = P + (L.avg(P) - P) * step * fr; d = g.at(P) - ease; P = P - (np.clip(d, -.01, .01)[:, None] * g.grad(P)) * fr * .9
    return P
def trousers_cage(g, drop=.105):
    """штани: права половина — таз 5 рядів × 9 точок, далі кільця штанини по 12; шов кроковий у стовпці 10"""
    zz = [1.045, 1.0, .955, .912, .872]; ez = [.007, .009, .011, .013, .015]; rows = []; fi = np.radians(np.arange(9) * 22.5); H, K, N = J['thighR'], J['shinR'], J['footR']
    for z, e in zip(zz, ez): rows.append(cast(g, np.tile(V(0, -.006, z), (9, 1)), np.stack([np.sin(fi), np.cos(fi), 0 * fi], 1), e))
    for r in rows: r[0, 0] = r[8, 0] = 0
    yf, yb = rows[-1][0, 1], rows[-1][8, 1]; cr = np.array([[0, yb * .62, .838], [0, .004, .822], [0, yf * .60, .836]]); ring0 = np.concatenate([rows[-1], cr])
    P = [np.concatenate(rows[:-1]), ring0]; idx = [np.arange(9) + 9 * i for i in range(4)]; n = 36; idx.append(np.arange(12) + n); n += 12
    # вісь штанини: від промежини через коліно до низу (з запасом довжини drop)
    a0 = H + (K - H) * .16; u2 = nrm(N - K); zb = .245; end = K + u2 * ((K[2] - zb + drop) / -u2[2]); L1, L2 = np.linalg.norm(K - a0), np.linalg.norm(end - K); Rn = 16; T = np.linspace(0, L1 + L2, Rn + 1)[1:] ; legs = []; knee = L1
    for t in T:
        w = sst(L1 - .07, L1 + .07, t); c = (a0 + nrm(K - a0) * t) * (1 - w) + (K + u2 * (t - L1)) * w; ax = nrm(nrm(K - a0) * (1 - w) + u2 * w); q = 1 - sst(0, .16, t); ax = nrm(ax * (1 - q * .55) + V(0, 0, -1) * q * .55); X = nrm(V(1, 0, 0) - ax * ax[0]); Y = nrm(np.cross(X, ax)); Y = Y if Y[1] > 0 else -Y
        an = np.radians(90 - np.arange(12) * 30. ) ; an = np.radians((4 - np.arange(12)) * 30.); D = np.cos(an)[:, None] * X + np.sin(an)[:, None] * Y
        e = np.interp(t / (L1 + L2), [0, .12, .3, .5, .7, .85, 1], [.016, .016, .018, .021, .024, .028, .022]); p = cast(g, np.tile(c, (12, 1)), D, e, .16); p[:, 0] = np.maximum(p[:, 0], .010); legs.append(p); P.append(p); idx.append(np.arange(12) + n); n += 12
    F, UV = [], []; P = np.concatenate(P)
    def arc(r, o): d = np.linalg.norm(np.diff(P[r], axis=0), axis=1); x = np.concatenate([[0], np.cumsum(d)]); return x - x[o]
    y = [0.]
    for j in range(1, len(idx)): y.append(y[-1] - np.linalg.norm(P[idx[j][4]] - P[idx[j - 1][4]]))
    col = [-2, -1] + list(range(11)); ext = lambda r: np.concatenate([r[[10, 11]], r[:11]])
    X = [arc(r, 4) if len(r) == 9 else arc(ext(r), 6) for r in idx]
    for j in range(4):
        for k in range(8): F.append([idx[j][k], idx[j + 1][k], idx[j + 1][k + 1], idx[j][k + 1]]); xb = X[j + 1] if j < 3 else X[j + 1][2:]; UV.append([(X[j][k], y[j]), (xb[k], y[j + 1]), (xb[k + 1], y[j + 1]), (X[j][k + 1], y[j])])
    for j in range(4, len(idx) - 1):
        a, b = ext(idx[j]), ext(idx[j + 1])
        for k in range(12): F.append([a[k], b[k], b[k + 1], a[k + 1]]); UV.append([(X[j][k], y[j]), (X[j + 1][k], y[j + 1]), (X[j + 1][k + 1], y[j + 1]), (X[j][k + 1], y[j])])
    rw = np.concatenate([np.full(len(r), i, float) for i, r in enumerate(idx)]); ez = np.concatenate([np.repeat(ez[:4], 9), np.full(12, .015)] + [np.full(12, np.interp(t / (L1 + L2), [0, .12, .3, .5, .7, .85, 1], [.016, .016, .018, .021, .024, .028, .022])) for t in T])
    tags = dict(row=rw, ease=ez, side=np.ones(len(P))); return mirror(P, np.array(F)[:, ::-1], np.array(UV, float)[:, ::-1], tags, 0.) + (len(idx) - 1,)
def sheet(o, c, x): return x
def st_trcage():
    g = body_sdf('guide'); P, F, UV, tg, last = trousers_cage(g); log('клітинка штанів', len(P), len(F))
    for lv in range(3):
        P, F, UV, tg = subdiv(P, F, UV, tg); mid = np.abs(P[:, 0]) < 1e-4; fix = (tg['row'] < .01) | (tg['row'] > last - .01); P = drape(g, P, F, tg['ease'], fix, (14, 12, 6)[lv]); P[mid, 0] = 0
        if lv: save('tr0_%d' % (lv + 1), P=P, F=F, UV=UV, **tg, last=last)
        e = edges_of(F); l = np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1) * 1000; log('штани', len(P), 'ребра мм', np.percentile(l, [0, 5, 50, 95, 100]).round(1))
def st_vtr0():
    clear(); d = load('tr0_3'); b = load('body'); o = new_mesh('b', b['P'], b['F']); o.data.materials.append(mat('clay', (.42, .36, .31), .6)); t = new_mesh('t', d['P'], d['F'], False); t.data.materials.append(mat('cl', (.20, .22, .13), .8)); w = t.copy(); w.data = t.data.copy(); bpy.context.scene.collection.objects.link(w); m = w.modifiers.new('w', 'WIREFRAME'); m.thickness = .0012; w.data.materials[0] = mat('wire', (.02, .02, .02), 1); ground(); studio(); bpy.context.scene.cycles.samples = 32
    shot(SHOTS + '/a.png', (0.2, 2.6, .8), (0, 0, .62), 32, (900, 1000)); shot(SHOTS + '/b.png', (1.8, -1.8, .8), (0, 0, .62), 32, (900, 1000)); shot(SHOTS + '/c.png', (.5, .9, .3), (0, 0, .80), 45, (900, 1000))

def rot(ax, deg): return np.array(Matrix.Rotation(math.radians(deg), 3, Vector(ax)))
def legs_pose(k, t=0.):
    """k — частка присіду, t — скрут стегна; ліва й права різні, щоб складки не були дзеркальні"""
    r = {}
    for s, a, b, tw in (('R', 38, 58, 9), ('L', 30, 50, -7)): ax = nrm(J['shin' + s] - J['thigh' + s]); r['thigh' + s] = rot(KNE[s], -a * k) @ rot(ax, tw * t); r['shin' + s] = rot(KNE[s], b * k) @ rot(nrm(J['foot' + s] - J['shin' + s]), -tw * .6 * t)
    return r
def leg_axis(P, s):
    """найближча точка осі ноги й напрям уздовж неї (донизу)"""
    H, K, N = J['thigh' + s], J['shin' + s], J['foot' + s]; u1, u2 = nrm(K - H), nrm(N - K); t1, t2 = (P - H) @ u1, (P - K) @ u2; w = sst(-.03, .03, (P - K) @ nrm(u1 + u2))[:, None]; return (H + t1[:, None] * u1) * (1 - w) + (K + t2[:, None] * u2) * w, u1 * (1 - w) + u2 * w
STRAPS = ((.420, .060, .011),)                                                # паски наколінників: висота, на скільки підтягують тканину, півширина
def tr_target(d, zt=.250, r0=.0615, g=None):
    P, row, last = d['P'], d['row'], float(d['last']); top = row < .13; low = row > last - .13; T = P.copy(); pin = (top | low).astype(float); g = g or body_sdf()[0]
    for s, sd in (('R', P[:, 0] > 0), ('L', P[:, 0] < 0)):
        m = low & sd; u = nrm(J['shin' + s] - J['foot' + s]); q = P[m] - J['foot' + s]; h = q @ u; r = q - h[:, None] * u; T[m] = J['foot' + s] + u * ((zt - J['foot' + s][2]) / u[2] + (h - h.mean()) * .3)[:, None] + nrm2(r) * r0
        for z, up, w in STRAPS:
            C, A = leg_axis(P, s); m = sd & (np.abs(C[:, 2] - (z - up)) < w); C, A = C[m], nrm2(A[m]); D = P[m] - C; D = nrm2(D - (D * A).sum(1)[:, None] * A); T[m] = cast(g, C - A * up / np.abs(A[:, 2:3]), D, .0035, .16, .002); pin[m] = 1
    return T, pin
def st_trsim():
    """штани: запас тканини 5 × 10 %, велике тертя тримає складки після присіду"""
    d = load('tr0_2'); P, F = d['P'], d['F']; b = load('collider'); W = skinw(P); T, pin = tr_target(d); fr = (1, 14, 24, 34, 44, 52); K = [(0, 0), (0, 0), (.7, .8), (1.15, 1.2), (.5, .4), (0, 0)]; seq = []; cs = []; n = 60
    for i, f in enumerate(fr): M = mats(legs_pose(*K[i])); seq.append((f, lbs(P if i == 0 else T, W, M))); cs.append((f, lbs(b['P'], b['W'], M)))
    P0 = P + vnormals(P, F) * (.0025 * noise3(P, 14, 4))[:, None] * (1 - pin)[:, None]
    clear(); R = cloth(P0, F, pin, seq, [(b['P'], b['F'], cs)], n, mass=.35, stiff=30, comp=5, shear=4, bend=30., q=6, dist=.004, selfd=.005, fric=60, rest=P * V(1.05, 1.05, 1.10)); save('tr1', P=R[n], F=F, pin=pin)
def st_vtr1():
    clear(); e = load('tr2'); b = load('body'); o = new_mesh('b', b['P'], b['F']); o.data.materials.append(mat('clay', (.42, .36, .31), .6)); t = new_mesh('t', e['P'], e['F']); t.data.materials.append(mat('cl', (.20, .21, .14), .85)); ground(); game(230); bpy.context.scene.cycles.samples = 48
    shot(SHOTS + '/a.png', (-1.3, 2.1, .8), (0, 0, .62), 28, (900, 1000)); shot(SHOTS + '/b.png', (-2.4, -.3, .8), (0, 0, .62), 28, (900, 1000)); shot(SHOTS + '/c.png', (-1.0, -2.3, .8), (0, 0, .62), 28, (900, 1000))

def ncast(g, C, D, iso, tmax=.3): return cast(g, np.atleast_2d(C), np.atleast_2d(D), iso, tmax)
def jacket_cage(gt, ga, extra=.055):
    """куртка: права половина тулуба — 13 точок від середини спини (k=0) до середини грудей (k=12), пройма 14 точок, рукав; потім дзеркало"""
    zf = [.868, .92, .972, 1.025, 1.075, 1.125, 1.17, 1.21, 1.25, 1.29, 1.325, 1.36, 1.392, 1.418, 1.440, 1.458]; zb = [.868, .92, .972, 1.025, 1.075, 1.125, 1.175, 1.225, 1.275, 1.32, 1.365, 1.41, 1.452, 1.485, 1.515, 1.540]
    fi = np.radians(np.arange(13) * 15.); D = np.stack([np.sin(fi), -np.cos(fi), 0 * fi], 1); wz = (1 - np.cos(fi)) / 2; ez = [.030, .028, .025, .022, .027, .030, .030, .028, .026, .024, .022, .021, .018, .014, .011, .009]; R = {}
    line = lambda j, f: ncast(gt, V(0, -.01, (zf if f else zb)[j]), V(0, 1. if f else -1., 0), ez[j])[0]
    for j in range(9): z = zb[j] * (1 - wz) + zf[j] * wz; R[j] = cast(gt, np.stack([0 * z, 0 * z - .01, z], 1), D, ez[j]); R[j][[0, 12], 0] = 0
    C0, U0, F0 = V(.168, -.018, 1.408), nrm(V(.18, 0, .983)), V(0, 1, 0); th = lambda i: np.radians(i * 360 / 14.); hole = lambda i: C0 + math.cos(th(i)) * U0 * (.098 if math.cos(th(i)) > 0 else .094) + math.sin(th(i)) * F0 * (.078 if i <= 7 else .076)
    for j in range(9, 16):
        r = np.zeros((13, 3)); b, f = line(j, 0), line(j, 1); b[0] = f[0] = 0
        if j < 12: ib, i_f = {9: 9, 10: 10, 11: 11}[j], {9: 5, 10: 4, 11: 3}[j]; pb, pf = hole(ib), hole(i_f)
        else: pb, pf = hole(12), hole(2)
        for k in range(5): t = k / 4; r[k] = b * (1 - t) + pb * t; r[12 - k] = f * (1 - t) + pf * t
        if j == 9: r[5], r[6], r[7] = hole(8), hole(7), hole(6)
        if j == 12: r[5], r[6], r[7] = hole(13), hole(0), hole(1)
        R[j] = r
    zn = zf[15] + (1.556 - zf[15]) * (1 - ((1 - np.cos(fi)) / 2) ** 3.4); neck = cast(gt, np.stack([0 * zn, 0 * zn - .028, zn], 1), D, .011); neck[[0, 12], 0] = 0; r12 = R[12]
    for j, t in ((13, .36), (14, .70)): R[j] = r12 * (1 - t) + neck * t
    R[15] = neck; up = V(0, -.10, 1); out = nrm2(neck - V(0, -.022, 0) - np.outer(zn, V(0, 0, 1)))
    R[16] = neck + up * .022 + out * .004; R[17] = neck + up * .042 + out * .007
    P, idx, F, UV, isl = [], {}, [], [], []; n = 0; tag_j, tag_s, ease = [], [], []
    for j in range(18): P.append(R[j]); idx[j] = np.arange(13) + n; n += 13; tag_j += [j] * 13; tag_s += [0.] * 13; ease += [ez[min(j, 15)]] * 13
    PA = lambda: np.concatenate(P)
    A = PA(); ycol = np.zeros((18, 13))
    for j in range(1, 18): ycol[j] = ycol[j - 1] + np.linalg.norm(A[idx[j]] - A[idx[j - 1]], axis=1)
    for k in (4, 5, 6, 7, 8):                                                                      # біля пройми висота за крайнім стовпцем
        e_ = 3 if k <= 6 else 9; ycol[9:, k] = ycol[9:, e_] * .5 + ycol[9:, k] * .5
    ycol = ycol * .5 + ycol.mean(1, keepdims=True) * .5
    arc = lambda j: np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(A[idx[j]], axis=0), axis=1))])
    for j in range(17):
        x0, x1 = arc(j), arc(j + 1)
        for k in range(12):
            if 9 <= j < 12 and 4 <= k < 8: continue
            front = k >= 6; q = (lambda x, kk: -(x[kk] - x[12])) if front else (lambda x, kk: x[kk]); F.append([idx[j][k], idx[j][k + 1], idx[j + 1][k + 1], idx[j + 1][k]]); UV.append([(q(x0, k), ycol[j, k]), (q(x0, k + 1), ycol[j, k + 1]), (q(x1, k + 1), ycol[j + 1, k + 1]), (q(x1, k), ycol[j + 1, k])]); isl.append(0 if front else 1)
    # рукав
    kk = {0: (6, 12), 1: (7, 12), 2: (8, 12), 3: (8, 11), 4: (8, 10), 5: (8, 9), 6: (7, 9), 7: (6, 9), 8: (5, 9), 9: (4, 9), 10: (4, 10), 11: (4, 11), 12: (4, 12), 13: (5, 12)}; ring = [np.array([idx[kk[i][1]][kk[i][0]] for i in range(14)])]
    S, E, W = J['armR'], J['foreR'], J['handR']; q = nrm(W - E); pts = np.array([C0, S + (E - S) * .20 + V(.004, 0, -.006), S + (E - S) * .5, S + (E - S) * .82, E + (S - E) * .06 + q * .010, E + q * .05, E + q * .13, W + q * extra]); T = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]); Ns = 14
    tt = np.linspace(0, T[-1], 400); cu = np.stack([np.interp(tt, T, pts[:, i]) for i in range(3)], 1)
    for _ in range(60): cu[1:-1] = (cu[:-2] + cu[2:]) / 2 * .5 + cu[1:-1] * .5
    s_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(cu, axis=0), axis=1))]); U = U0.copy(); ax0 = nrm(np.cross(F0, U0)); y = [0.]; rows = [A[ring[0]]]
    for r in range(1, Ns + 1):
        s0 = s_[-1] * r / Ns; c = np.array([np.interp(s0, s_, cu[:, i]) for i in range(3)]); d = np.array([np.interp(min(s0 + .004, s_[-1]), s_, cu[:, i]) - np.interp(max(s0 - .004, 0), s_, cu[:, i]) for i in range(3)]); ax = nrm(d); w = 1 - sst(0, .11, s0); ax = nrm(ax * (1 - w * .75) + ax0 * w * .75); U = nrm(U - ax * (U @ ax)); Vv = np.cross(U, ax); Vv = Vv if Vv[1] > 0 else -Vv
        a = np.array([th(i) for i in range(14)]); D2 = np.cos(a)[:, None] * U + np.sin(a)[:, None] * Vv; e = np.interp(s0 / s_[-1], [0, .15, .4, .55, .8, .93, 1], [.022, .024, .024, .025, .021, .017, .012]); p = cast(ga, np.tile(c, (14, 1)), D2, e, .16)
        if r == 1: p = p * .7 + (rows[0] + c - C0) * .3
        rows.append(p); P.append(p); ring.append(np.arange(14) + n); n += 14; tag_j += [10.] * 14; tag_s += [float(r)] * 14; ease += [e] * 14; y.append(y[-1] - np.linalg.norm(p[0] - rows[-2][0]) * .5 - np.linalg.norm(p.mean(0) - rows[-2].mean(0)) * .5)
    ext = lambda v: np.concatenate([v[7:], v[:8]])                                                   # шов знизу (i=7)
    def sarc(p): p = ext(p); x = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); return x - x[7]
    for r in range(Ns):
        a, b = ext(ring[r]), ext(ring[r + 1]); x0, x1 = sarc(rows[r]), sarc(rows[r + 1])
        for k in range(14): F.append([a[k], b[k], b[k + 1], a[k + 1]]); UV.append([(x0[k], y[r]), (x1[k], y[r + 1]), (x1[k + 1], y[r + 1]), (x0[k + 1], y[r])]); isl.append(2)
    P = np.concatenate(P); F = np.array(F); UV = np.array(UV, float); isl = np.array(isl); tags = dict(jr=np.array(tag_j, float), sr=np.array(tag_s, float), ease=np.array(ease, float), side=np.ones(len(P))); used = np.unique(F); mp = -np.ones(len(P), int); mp[used] = np.arange(len(used)); P = P[used]; F = mp[F]; tags = {k: v[used] for k, v in tags.items()}
    P, F, UV, tags = mirror(P, F, UV, tags); isl = np.concatenate([isl, np.where(isl == 2, 3, isl)]); return P, F, UV, tags, isl, Ns
def st_jkcage():
    g, gt, ga = body_sdf('guide'), body_sdf('guide_torso'), body_sdf('guide_arms'); P, F, UV, tg, isl, Ns = jacket_cage(gt, ga); log('клітинка куртки', len(P), len(F), 'ребер на краю', len(boundary(F)))
    for lv in range(3):
        P, F, UV, tg = subdiv(P, F, UV, tg); isl = np.tile(isl, 4); mid = np.abs(P[:, 0]) < 1e-4; fix = (tg['jr'] < .01) | (tg['jr'] > 14.99) | (tg['sr'] > Ns - .01); P = drape(g, P, F, tg['ease'], fix, (16, 12, 6)[lv], .5); P[mid, 0] = 0
        if lv: save('jk0_%d' % (lv + 1), P=P, F=F, UV=UV, isl=isl, **tg, Ns=Ns)
        e = edges_of(F); l = np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1) * 1000; log('куртка', len(P), 'ребра мм', np.percentile(l, [0, 5, 50, 95, 100]).round(1))
def st_vjk0():
    clear(); d = load('jk0_2'); b = load('body'); o = new_mesh('b', b['P'], b['F']); o.data.materials.append(mat('clay', (.42, .36, .31), .6)); t = new_mesh('t', d['P'], d['F'], False); t.data.materials.append(mat('cl', (.20, .22, .13), .8)); w = t.copy(); w.data = t.data.copy(); bpy.context.scene.collection.objects.link(w); m = w.modifiers.new('w', 'WIREFRAME'); m.thickness = .0016; w.data.materials[0] = mat('wire', (.02, .02, .02), 1); ground(); studio(); bpy.context.scene.cycles.samples = 32
    shot(SHOTS + '/d.png', (0.4, 2.2, 1.5), (0, 0, 1.2), 32, (1000, 900)); shot(SHOTS + '/e.png', (1.7, -1.4, 1.7), (0, 0, 1.22), 32, (1000, 900)); shot(SHOTS + '/f.png', (1.6, .5, 1.05), (.15, 0, 1.3), 28, (1000, 900))

def fat_body(b, d=.011, z1=1.045, z0=.70):
    """манекен, потовщений штанами: куртка лежить поверх"""
    N = vnormals(b['P'], b['F']); z = b['P'][:, 2]; return b['P'] + N * (d * (1 - sst(z1 - .03, z1 + .03, z)) * (np.abs(b['P'][:, 0]) < .24))[:, None]
def arms_pose(k, t=0., b=None, tw=None):
    """k — руки вперед і зігнуті лікті, t — скрут рукавів; b, tw — нахил і поворот тулуба в градусах (складки на животі й під пахвами)"""
    r = {}; b = 7 * k if b is None else b; tw_ = 6 * t if tw is None else tw
    for s, fl, ad, el, tw in (('R', 42, 14, 62, 16), ('L', 54, 18, 48, -14)):
        g = 1 if s == 'R' else -1; r['arm' + s] = rot((1, 0, 0), fl * k) @ rot((0, 1, 0), ad * k * g) @ rot(nrm(J['fore' + s] - J['arm' + s]), tw * .5 * t); r['fore' + s] = rot(ELB[s], el * k) @ rot(nrm(J['hand' + s] - J['fore' + s]), tw * t); r['clav' + s] = rot((0, 1, 0), -7 * k * g)
    r['spine'] = rot((0, 0, 1), tw_ * .4) @ rot((1, 0, 0), -b * .6); r['chest'] = rot((0, 0, 1), tw_ * .6) @ rot((1, 0, 0), -b * .4); return r
def jk_target(d, extra=.055):
    P, jr, sr, Ns = d['P'], d['jr'], d['sr'], float(d['Ns']); T = P.copy(); pin = np.zeros(len(P)); g = body_sdf()[0]; pin[(jr > 14.9) & (sr < .01)] = 1; pin[(jr > 15.4) & (sr < .01)] = .75; pin[(jr < .13) & (sr < .01)] = .55          # поділ трохи тримаємо, щоб не вивертався
    m = (np.abs(jr - 3) < .13) & (sr < .01); C = np.stack([0 * P[m, 2], 0 * P[m, 2] - .01, P[m, 2]], 1); D = nrm2((P[m] - C) * V(1, 1, 0)); T[m] = cast(g, C, D, .0135); T[m, 2] += .016; pin[m] = 1                     # пояс стягує й піддає вгору
    for s, sd in (('R', P[:, 0] > 0), ('L', P[:, 0] < 0)):
        m = (sr > Ns - .30) & sd; u = nrm(J['hand' + s] - J['fore' + s]); q = P[m] - J['hand' + s]; h = q @ u; r = nrm2(q - h[:, None] * u); T[m] = J['hand' + s] + u * ((h - h.max()) * .8 + .012)[:, None] + r * (.0365 + .002 * sst(-.02, 0, h - h.max()))[:, None]; pin[m] = 1
    return T, pin
def jk_col():
    """манекен під куртку: штани й футболка, западини між м'язами грудей закриті (форма 'form' мінус 12 мм)"""
    b = load('collider'); P = fat_body(b)
    if os.path.exists(WORK + '/form.npz'): f = body_sdf('form')[0]; w = (1 - sst(.10, .45, b['W'][:, [[x[0] for x in BONES].index(k + s) for k in ('arm', 'fore', 'hand') for s in 'RL']].sum(1))) * sst(1.00, 1.08, P[:, 2]) * sst(1.50, 1.42, P[:, 2]); k = np.maximum(-f.at(P) - .012, 0) * w; P = P + f.grad(P) * np.minimum(k, .035)[:, None]
    b['P'] = P; return b
def jk_w(d): sr = d['sr']; P = d['P']; W = skinw(P, 'trunk'); m = sr > .5; A = np.where((P[:, 0] > 0)[:, None], skinw(P, 'armR'), skinw(P, 'armL')); return np.where(m[:, None], A, W)
def jk_rest(P, kw=1.15, kl=1.13):
    """викрійка просторіша за тіло: тулуб на 15 % ширший і на 13 % довший (рукави 5 %) — звідси напуск над поясом і складки"""
    x, y, z = P.T; a = np.abs(x); w = 1 - sst(.165, .225, a); fx = np.sign(x) * (np.minimum(a, .17) * kw + np.maximum(a - .17, 0) * 1.05); return np.stack([fx, y * (1.05 + (kw - 1.05) * w), 1.40 + (z - 1.40) * (1.05 + (kl - 1.05) * w)], 1)
def st_jksim():
    d = load('jk0_2'); P, F = d['P'], d['F']; b = jk_col(); W = jk_w(d); T, pin = jk_target(d); fr = (1, 14, 24, 34, 44, 52); K = [(0, 0), (0, 0), (.6, .7, 10, 11), (1.05, 1.1, 19, -14), (.5, .3, 7, 7), (0, 0)]; seq = []; cs = []; n = 60
    for i, f in enumerate(fr): M = mats(arms_pose(*K[i])); seq.append((f, lbs(P if i == 0 else T, W, M))); cs.append((f, lbs(b['P'], b['W'], M)))
    P0 = P + vnormals(P, F) * (.0025 * noise3(P, 14, 8))[:, None] * (1 - pin)[:, None]
    clear(); R = cloth(P0, F, pin, seq, [(b['P'], b['F'], cs)], n, mass=.35, stiff=40, comp=40, shear=8, bend=float(os.environ.get('BEND', '8')), q=8, dist=.004, selfd=.005, fric=50, rest=jk_rest(P)); save('jk1', P=R[n], F=F, pin=pin)
def st_vdress():
    """перегляд одягу на манекені в світлі гри; V=1 — грубі симуляції"""
    clear(); b = load('body'); o = new_mesh('b', b['P'], b['F']); o.data.materials.append(mat('clay', (.42, .36, .31), .6)); cr = True
    for n, c in (('tr1' if cr else 'tr2', (.17, .17, .12)), ('jk1' if cr else 'jk2', (.19, .20, .13))):
        e = load(n); Q, G = catmull(e['P'], e['F'], 2 if cr else 1); t = new_mesh(n, Q, G); t.data.materials.append(mat(n, c, .88))
    ground(); game(230); bpy.context.scene.cycles.samples = 48
    for i, (l, t, f) in enumerate((((-1.5, 2.9, 1.5), (0, 0, 1.0), 30), ((-2.0, 1.3, 1.5), (-.15, 0, 1.25), 24), ((1.5, -2.9, 1.5), (0, 0, 1.0), 30))): shot(SHOTS + '/g%d.png' % i, l, t, f, (900, 1000))

DO = dict(body=st_body, jksim=st_jksim, vdress=st_vdress, jkcage=st_jkcage, vjk0=st_vjk0, vbody=st_vbody, trcage=st_trcage, vtr0=st_vtr0, trsim=st_trsim, vtr1=st_vtr1)
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'br3_soldier_gear.py'), encoding='utf-8').read())
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'br3_soldier_cloth.py'), encoding='utf-8').read())
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'br3_soldier_lod.py'), encoding='utf-8').read())
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'br3_soldier_bake.py'), encoding='utf-8').read())
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'br3_soldier_export.py'), encoding='utf-8').read())
if __name__ == '__main__' and ARGV:
    for a in ARGV:
        if a in DO: log('──', a); DO[a](); log('── кінець', a)
