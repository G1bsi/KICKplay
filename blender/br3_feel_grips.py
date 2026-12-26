# br3_feel_grips.py — ліва рука на цівці кожної зброї (br3): класичний хват — долоня знизу-зліва, пальці впоперек, великий палець уздовж цівки вперед і не закриває мушку.
#   python blender/br3_feel_grips.py [номери зброї] [--out куди.json]      лише числа (numpy), Blender не потрібен; хват розв'язує клас Grip художника рук (br3_hands_anim.py)
# Вихід: {номер: {W: 9 чисел повороту рядками + місце (м), p: 21 кут}} у дзеркальному просторі зброї (+X — лівий бік), як rig.hold.guard; числа вписано в render/arms.js (HOLDS).
import sys, os, json, math
import numpy as np
ART = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art'
argv = sys.argv[1:]; OUT = argv[argv.index('--out') + 1] if '--out' in argv else None; ids = [int(a) for a in argv if a.isdigit()] or [2, 3, 4, 5, 6]
sys.argv = ['x', '--out', ART + '/hands', '--gun', ART + '/rifle']; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import br3_hands_anim as H; from br3_handlib import *; import br3_hands as BH
rad = math.radians
# зброя: файл деталі, межі цівки по y, середина долоні по y
GUN = {2: ('smg', 'body', 118, 248, 176), 3: ('rifle', 'body', 90, 394, 262), 4: ('carbine', 'body', 95, 448, 282), 5: ('shotgun', 'chandle', 168, 358, 262), 6: ('sniper', 'body', 110, 428, 262)}
def section(nm, part, y0, y1, top=1e9):   # опуклий переріз цівки: перетинаємо трикутники площинами y = const
    d = np.load(ART + '/rifle/%s_%s.npz' % (nm, part)); V, T = d['co'].astype(float), d['tv'].reshape(-1, 3); P = []
    for y in np.linspace(y0, y1, 7):
        a = V[T]; s = a[..., 1] - y
        for i, j in ((0, 1), (1, 2), (2, 0)): m = s[:, i] * s[:, j] < 0; t = s[m, i] / (s[m, i] - s[m, j]); P.append((a[m, i] + (a[m, j] - a[m, i]) * t[:, None])[:, [0, 2]])
    P = np.concatenate(P); P = P[P[:, 1] < top]; return BH.hull2(P)
def prism(hull, ya, yb):   # поле відстаней опуклої призми (дзеркальний простір)
    G_ = np.roll(hull, -1, 0); e = G_ - hull; n = np.stack([e[:, 1], -e[:, 0]], 1); n = unit(n); c = (hull * n).sum(1)
    def g(p):
        p = np.asarray(p, float); x, y, z = -p[..., 0], p[..., 1], p[..., 2]; d = np.max(x[..., None] * n[:, 0] + z[..., None] * n[:, 1] - c, -1); return np.maximum(d, np.maximum(ya - y, y - yb))
    return g
def hold(g):
    nm, part, ya, yb, yc = GUN[g]; h = section(nm, part, max(ya + 4, yc - 45), min(yb - 4, yc + 50), 24 if g != 6 else 14); lo, hi = h.min(0), h.max(0); sd = prism(h, ya, yb); w = (hi[0] - lo[0]) / 2; zb = lo[1]; zm = (zb + min(hi[1], zb + 48)) / 2; print('\n##', nm, 'переріз', lo.round(1), hi.round(1), 'півширина', round(w, 1))
    H.zones(); Z = H.Z; c = lambda k, tg=-.3, wt=1., n=3: (Z[k], tg, wt, n); FI = H.FI; fore = unit(A(-.52, .60, .60)); TIP = H.TIP
    ct = [c('mc', -.4, 1.), c('mid', 0, .5), c('thenar', -.3, .8), c('heel', 1, .2)] + [c(n_ + k, -.3, q) for n_ in H.ORD for k, q in (('1', .7), ('2', .9), ('3', 1.1))] + [c('thumb3', -.2, 1.), c('thumb2', 0, .5)]; gs = []
    for ph, hd, dz in ((24, 58, 0), (32, 64, 0), (18, 52, 0), (40, 60, 0), (28, 72, -4)):
        ph, hd = rad(ph), rad(hd); n = A(math.sin(ph), 0, -math.cos(ph)); t = A(-math.cos(ph), 0, -math.sin(ph)); Y = math.cos(hd) * A(0, 1, 0) + math.sin(hd) * t; R0 = np.stack([np.cross(Y, n), Y, n], 1); W0 = H.tf(R0, A(0, yc, zb + 27 + dz) + n * 30 - R0 @ A(0, 66, -22)); p0 = np.array([34, 3, 40, 24, 38, 0, 44, 27, 42, -2, 48, 29, 46, -5, 50, 31, 0, -30, 0, 12, 12], float); x = None
        for k in (.3, 1): G_ = H.Grip(sd, W0, p0, ct, pts=[(FI['thumb'] + 2, TIP['thumb'], (w + 7, yc + 72, zm + 6), .30 * k), (H.HAND, (0, 62, -22), (9, yc, zb - 1), .05)], fore=fore, cas=3., idx=1.6, wF=3., wR=2.); x = G_.solve(45, x)
        gs.append(G_)
    b = H.best(gs, 40); H.report(b, nm, ('mc', 'mid', 'thenar', 'heel', 'index2', 'index3', 'middle2', 'middle3', 'ring2', 'ring3', 'little2', 'little3', 'thumb2', 'thumb3')); W = b.mats(b.x)[0]; f = W[:3, :3].T @ fore; print('   зап\'ясток: відхилення %.0f, згин %.0f; кінчик великого' % (math.degrees(math.atan2(f[0], f[1])), math.degrees(math.atan2(f[2], math.hypot(f[0], f[1])))), (b.mats(b.x)[FI['thumb']] @ np.r_[TIP['thumb'], 1])[:3].round())
    return dict(W=[round(float(v), 5) for v in np.r_[W[:3, :3].reshape(-1), W[:3, 3] / 1000]], p=[round(float(v), 2) for v in b.x[6:]])
def pistol():   # пістолет двома руками: ліва накриває пальці правої, великий палець уперед уздовж затвора
    H.zones(); Z, FI, TIP = H.Z, H.FI, H.TIP; g = np.load(ART + '/hands/grips.npz'); RW, RF = g['grip_W'], g['grip'][6:]; M = H.handW(RW, H.fingers(RF)); J = M[:, :3, 3]; m = A(-1, 1, 1); caps = []
    for n_ in H.ORD + ('thumb',):   # права кисть — капсули фаланг і п'ясткових
        i = FI[n_] - 2; tip = (M[i + 2] @ np.r_[TIP[n_], 1])[:3]; r = 9.5 if n_ != 'thumb' else 11
        if n_ == 'index': caps.append((J[0], J[i], 13.)); continue
        for a, b, q in ((J[i], J[i + 1], r + 1), (J[i + 1], J[i + 2], r), (J[i + 2], tip, r - 1)): caps.append((a, b, q))
        caps.append((J[0], J[i], 13.5))
    Aa = np.stack([a * m for a, _, _ in caps]); Bb = np.stack([b * m for _, b, _ in caps]); Rr = A(*[r for _, _, r in caps]); D_ = Bb - Aa; L2 = (D_ * D_).sum(1); d = np.load(ART + '/rifle/pistol_body.npz'); V = d['co'].astype(float); q = V[(V[:, 2] < -62)]; ang = math.radians(17); ca, sa = math.cos(ang), math.sin(ang)
    lo, hi = q[:, 0].min(), q[:, 0].max(); yy = q[:, 1] * ca - q[:, 2] * sa; print('руків\'я', q.min(0).round(), q.max(0).round(), 'уздовж нахилу', yy.min().round(), yy.max().round())
    def sd(p):
        p = np.asarray(p, float); t = np.clip(((p[..., None, :] - Aa) * D_).sum(-1) / L2, 0, 1); c = np.linalg.norm(p[..., None, :] - Aa - D_ * t[..., None], axis=-1) - Rr; h = np.min(c, -1); y = p[..., 1] * ca - p[..., 2] * sa; e = np.stack([np.abs(p[..., 0]) - 15, np.abs(y - (yy.min() + yy.max()) / 2) - (yy.max() - yy.min()) / 2 + 2, np.maximum(p[..., 2] - 12, -128 - p[..., 2])], -1); bx = np.linalg.norm(np.maximum(e, 0), axis=-1) + np.minimum(e.max(-1), 0); sl = np.stack([np.abs(p[..., 0]) - 14, np.abs(p[..., 1] - 30) - 120, np.abs(p[..., 2]) - 13], -1); s2 = np.linalg.norm(np.maximum(sl, 0), axis=-1) + np.minimum(sl.max(-1), 0); return np.minimum(np.minimum(h, bx), s2)
    c = lambda k, tg=-.3, wt=1., n=3: (Z[k], tg, wt, n); fore = unit(A(-.42, .78, .46)); ct = [c('mc', -.3, .9), c('mid', 0, .7), c('thenar', -.3, 1.), c('heel', 0, .5)] + [c(n_ + k, -.3, w) for n_ in H.ORD for k, w in (('1', .7), ('2', .9), ('3', 1.1))] + [c('thumb3', -.2, 1.), c('thumb2', 0, .5)]; gs = []
    for dn, yaw_, ce in ((28, 12, (30, -22, -72)), (40, 18, (30, -24, -70)), (18, 8, (32, -20, -76)), (34, 28, (28, -18, -74)), (48, 10, (30, -26, -68))):
        dn, yw = rad(dn), rad(yaw_); Y = A(-math.sin(yw), math.cos(yw) * math.cos(dn), -math.cos(yw) * math.sin(dn)); Zh = unit(A(1, 0, 0) - Y * Y[0]); R0 = np.stack([np.cross(Y, Zh), Y, Zh], 1); W0 = H.tf(R0, A(*ce) + Zh * 22 - R0 @ A(0, 66, 0)); p0 = np.array([40, 4, 44, 24, 46, 0, 46, 26, 50, -3, 48, 28, 54, -6, 50, 30, 0, -20, 0, 8, 10], float); x = None
        for k in (.3, 1): G_ = H.Grip(sd, W0, p0, ct, pts=[(FI['thumb'] + 2, TIP['thumb'], (22, 34, -12), .20 * k), (H.HAND, (0, 62, -22), (26, -24, -72), .06)], fore=fore, cas=3., idx=1.2, wF=5., wR=2.); x = G_.solve(45, x)
        gs.append(G_)
    b = H.best(gs, 40); H.report(b, 'пістолет, ліва', ('mc', 'mid', 'thenar', 'heel', 'index2', 'index3', 'middle2', 'middle3', 'ring2', 'ring3', 'little2', 'little3', 'thumb2', 'thumb3')); W = b.mats(b.x)[0]; f = W[:3, :3].T @ fore; print('   зап\'ясток: відхилення %.0f, згин %.0f' % (math.degrees(math.atan2(f[0], f[1])), math.degrees(math.atan2(f[2], math.hypot(f[0], f[1])))))
    return dict(W=[round(float(v), 5) for v in np.r_[W[:3, :3].reshape(-1), W[:3, 3] / 1000]], p=[round(float(v), 2) for v in b.x[6:]])
if __name__ == '__main__':
    r = json.load(open(OUT)) if OUT and os.path.exists(OUT) else {}
    for g in ids: r[str(g)] = hold(g) if g > 1 else pistol()
    if OUT: json.dump(r, open(OUT, 'w')); log('записано', OUT)
