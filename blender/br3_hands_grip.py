# br3_hands_grip.py — права кисть на руків'ї кожної з шести гвинтівок і ліва, що обіймає праву на пістолеті (br3).
#   bash bl.sh blender/br3_hands_grip.py sdf --art <тека art>      1) Blender: поля відстаней до шести зброй біля руків'я, ~25 с
#   python -X utf8 blender/br3_hands_grip.py solve --art <тека art> [номери] [--js]      2) numpy: хвати -> <art>/hands/grips_r.json; --js — рядки для public/br3/render/arms_keys.js
# Раніше права кисть усіх зброй була одна — автоматова: на тонших руків'ях дробовика й пістолета пальці висіли за 7–9 мм від них. Починаємо з автоматової пози й лише дотуляємо її.
import sys, os, json, math
import numpy as np
AV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]; op = lambda k, d=None: AV[AV.index('--' + k) + 1] if '--' + k in AV else d
ART = op('art').replace('\\', '/'); GUNS = {1: 'pistol', 2: 'smg', 3: 'rifle', 4: 'carbine', 5: 'shotgun', 6: 'sniper'}; IDS = [int(a) for a in AV if a.isdigit()] or list(GUNS)
PARTS = ('body', 'bolt', 'safety', 'trigger', 'chandle'); LO, HI = np.array([-46., -178, -185]), np.array([46., 120, 46]); F = lambda g: ART + '/hands/sdf_r%d.npz' % g

def st_sdf():      # openvdb, крок 1.25 мм; беремо лише коробку довкола руків'я
    import openvdb as vdb
    for g in IDS:
        V, T, o = [], [], 0
        for p in PARTS + (('mag',) if g == 1 else ()):      # у пістолета магазин стирчить п'ятою з руків'я — мізинець лягає й на неї
            f = ART + '/rifle/%s_%s.npz' % (GUNS[g], p)
            if os.path.exists(f) and not (g == 5 and p == 'chandle'): d = np.load(f); v, t = d['co'].astype(float), d['tv'].reshape(-1, 3); V.append(v); T.append(t + o); o += len(v)
        V, T = np.concatenate(V), np.concatenate(T); h = 1.25; n = np.ceil((HI - LO) / h).astype(int) + 1
        G = vdb.FloatGrid.createLevelSetFromPolygons(((V - LO) / h).astype('f'), triangles=T.astype(np.uint32), transform=vdb.createLinearTransform(1.0), halfWidth=14.0); a = np.full(tuple(n), 14.0, 'f'); G.copyToArray(a); np.savez(F(g), f=a * h, o=LO, h=h); print('рука поле', GUNS[g], a.shape, 'усередині', int((a < 0).sum()), flush=True)

def solve():
    sys.argv = ['x', '--out', ART + '/hands', '--gun', ART + '/rifle']; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import br3_hands_anim as H; from br3_handlib import unit
    A = lambda *a: np.array(a, float); H.zones(); Z, FI, TIP = H.Z, H.FI, H.TIP; g0 = np.load(ART + '/hands/grips.npz'); tr = lambda n: (lambda v: (v.min(0) + v.max(0)) / 2)(np.load(ART + '/rifle/%s_trigger.npz' % n)['co'].astype(float)); t3 = tr('rifle'); c = lambda k, tg=-.3, w=1., n=3: (Z[k], tg, w, n); R = {}
    class Fld(H.Sdf):
        def __init__(s, f): d = np.load(f); s.f, s.o, s.h, s.m = d['f'], d['o'].astype(float), float(d['h']), False
    for g in IDS:
        sd = Fld(F(g)); d = tr(GUNS[g]) - t3; W0 = g0['grip_W'].copy(); W0[1, 3] += .6 * d[1]; W0[2, 3] += .6 * d[2]; p0 = g0['grip'][6:]; ix, web = A(23, 27, -36) + d * A(0, .6, .6), None
        if g == 1: W0[:3, 3] = g0['grip_W'][:3, 3] + A(-1, 12, 30); ix, web = A(20, 34, -20), A(2, -73, -24)      # пістолет тримають високо: перетинка впирається в спинку одразу під затвором
        ct = [c('web', -.5, 1.2), c('thenar', -.3, .6), c('mc', -.3, .8), c('heel', 0, .35)] + [c(n + k, -.3, w) for n in ('middle', 'ring', 'little') for k, w in (('1', .8), ('2', 1.1), ('3', 1.6))] + [c('index3', 0, .7), c('thumb3', -.2, 1.2), c('thumb2', 0, .4)]; gs = []
        ST = ((0, 0, 0, 0), (0, 14, 0, 0), (-6, 8, 0, 0), (8, -8, 0, 0)) if g > 1 else [(0, b, y, z) for b in (8, 24) for y, z in ((0, 0), (8, 0), (0, -8))]
        for a, b, dy, dz in ST:      # трохи різні старти: ближче, міцніше стиснуті, з нахилом; пістолетне руків'я вужче й нижче під рамкою
            q = p0.copy(); q[[6, 7, 10, 11, 14, 15]] += b; W = W0.copy(); W[:3, 3] += (a * .4, dy, dz); x = None
            for k in (.4, 1): G = H.Grip(sd, W, q, ct, pts=[(FI['index'] + 2, TIP['index'], ix, .06)] + ([(H.HAND, A(-43, 72, -13), web, .35)] if g == 1 else []), fore=H.FORE_R, wR=3., wP=.012 * k, posP=.05); x = G.solve(50, x)
            gs.append(G)
        G = H.best(gs, 60); H.report(G, GUNS[g] + ', права', ('web', 'thenar', 'mc', 'heel', 'index3', 'middle2', 'middle3', 'ring2', 'ring3', 'little2', 'little3', 'thumb3'))
        ts = []      # палець на спуску: рухається лише вказівний
        for q in ((20, 4, 45, 22), (32, 0, 34, 18), (12, 8, 60, 30)): g2 = H.Grip(sd, W0, G.x[6:], [c('index3', -.3, 1.2)], pts=[(FI['index'] + 2, TIP['index'] * A(1, .70, 1) + A(0, 0, -8), A(0, 4, -61) + d, .6)], free=list(range(6, 10)), pri=np.r_[q, G.x[10:]], wP=.004); g2.W0 = G.W0; x = G.x.copy(); x[6:10] = q; g2.solve(60, x); ts.append(g2)
        t = min(ts, key=lambda z: z.cost); M = G.mats(G.x)[0]; R[g] = dict(W=[round(float(v), 5) for v in np.r_[M[:3, :3].reshape(-1), M[:3, 3] / 1000]], p=[round(float(v), 2) for v in G.x[6:]], t=[round(float(v), 2) for v in t.x[6:10]])
        if g == 1: R['L1'] = left(H, sd, G, unit)
    f = ART + '/hands/grips_r.json'; old = json.load(open(f)) if os.path.exists(f) else {}; old.update({str(k): v for k, v in R.items()}); json.dump(old, open(f, 'w')); print('записано', f)
    if '--js' in AV: [print('  %s: { W: %s, p: %s%s },' % (k, json.dumps(v['W']), json.dumps(v['p']), ', t: ' + json.dumps(v['t']) if 't' in v else '')) for k, v in old.items()]

def left(H, sd, G, unit):      # пістолет: ліва лягає на справжню сітку правої кисті (не на капсули) — чотири пальці поверх трьох правих, великий уперед під затвором
    A = lambda *a: np.array(a, float); Z, FI, TIP = H.Z, H.FI, H.TIP; V = H.SK.hand(G.mats(G.x)); T = H.SK.T; m = A(-1, 1, 1); N = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); vn = np.zeros_like(V); [np.add.at(vn, T[:, k], N) for k in range(3)]; vn = unit(vn) * m; Q = V * m; P0 = np.concatenate([Q, V[T].mean(1) * m]); N0 = np.concatenate([vn, unit(N) * m])
    cell = 2.5; lo = P0.min(0) - 30; n = np.ceil((P0.max(0) + 30 - lo) / cell).astype(int) + 1; g = np.stack(np.meshgrid(*[lo[k] + np.arange(n[k]) * cell for k in range(3)], indexing='ij'), -1).reshape(-1, 3); D = np.empty(len(g), 'f')
    for i in range(0, len(g), 4000):      # відстань зі знаком до точок сітки: середнє трьох найближчих площин
        q = g[i:i + 4000]; d2 = (q * q).sum(1)[:, None] + (P0 * P0).sum(1)[None] - 2 * q @ P0.T; j = np.argpartition(d2, 3, 1)[:, :3]; near = np.sqrt(np.maximum(np.take_along_axis(d2, j, 1).min(1), 0)); s = np.einsum('nkj,nkj->nk', q[:, None] - P0[j], N0[j]).mean(1); D[i:i + 4000] = np.where(near < 6, s, np.sign(s) * near)
    class Hand(H.Sdf):
        def __init__(s): s.f, s.o, s.h, s.m = D.reshape(tuple(n)), lo, cell, False
    fh = Hand(); fld = lambda p: np.minimum(fh(p), sd(np.asarray(p, float) * m)); c = lambda k, tg=-.3, w=1., n=3: (Z[k], tg, w, n); fore = unit(A(-.42, .78, .46)); ct = [c('mc', -.3, 1.), c('mid', 0, .7), c('thenar', -.3, .9), c('heel', 0, .4)] + [c(n_ + k, -.3, w) for n_ in H.ORD for k, w in (('1', .8), ('2', 1.1), ('3', 1.6))] + [c('thumb3', -.2, 1.), c('thumb2', 0, .5)]; gs = []
    OW, OP = A(-0.14643, -0.30463, 0.94115, -0.09244, 0.95145, 0.29358, -0.98489, -0.04401, -0.16748).reshape(3, 3), A(59.5, -4.13, 58.23, 46.02, 74.08, -11.8, 62.49, 39.29, 71.55, -5.89, 65.15, 36.58, 71.02, 14.69, 64.8, 28.15, 33.64, -33.96, -2, 30.32, -12.32)      # старт — попередній хват (капсули замість сітки)
    tp = (G.mats(G.x)[FI['middle'] - 1][:3, 3] + G.mats(G.x)[FI['ring'] - 1][:3, 3]) / 2 * m; print('   середні суглоби правої', tp.round())
    for off, b in ((0, 0), (8, -10), (-6, 0), (4, 12), (12, -20)):
        Zh = OW[:, 2]; W0 = H.tf(OW, A(55.35, -45, -108) + Zh * off); p0 = OP.copy(); p0[[2, 3, 6, 7, 10, 11, 14, 15]] += b; x = None
        for k in (.3, 1): q = H.Grip(fld, W0, p0, ct, pts=[(FI['thumb'] + 2, TIP['thumb'], (20, 36, -12), .12 * k)], fore=fore, cas=3., idx=1.2, wF=4., wR=1.5, wP=.012); x = q.solve(45, x)
        gs.append(q)
    b = H.best(gs, 60); H.report(b, 'пістолет, ліва на правій', ('mc', 'mid', 'thenar', 'heel', 'index2', 'index3', 'middle2', 'middle3', 'ring2', 'ring3', 'little2', 'little3', 'thumb2', 'thumb3')); W = b.mats(b.x)[0]; f = W[:3, :3].T @ fore; print('   зап\'ясток: відхилення %.0f, згин %.0f' % (math.degrees(math.atan2(f[0], f[1])), math.degrees(math.atan2(f[2], math.hypot(f[0], f[1])))))
    return dict(W=[round(float(v), 5) for v in np.r_[W[:3, :3].reshape(-1), W[:3, 3] / 1000]], p=[round(float(v), 2) for v in b.x[6:]])
if 'sdf' in AV: st_sdf()
if 'solve' in AV: solve()
