# br3_hands_anim.py — скелет, хват і рухи рук від першої особи (br3). Моделює числами: пози рахує numpy, Blender лише малює й експортує.
#   python blender/br3_hands_anim.py <етап>[+<етап>] --out <тека рук> --gun <тека автомата>
#   через чергу: bash …/br3/bl.sh blender/br3_hands_anim.py <етап> --out … --gun …
# Етапи: sdf (Blender) — поле відстаней автомата; grip — хвати, числа зазорів; clips — усі рухи; strip (Blender) — смуги кадрів; glb (Blender) — arms.glb.
# Простір «лінза»: камера в нулі, дивиться уздовж +Y, X праворуч, Z угору. Усередині — міліметри. Ліва рука = права, відбита по X.
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from br3_handlib import *
import br3_hands as BH
BASE = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art'
ARGS = BH.ARGS; opt = BH.opt; OUT = opt('out', BASE + '/hands'); GUN = opt('gun', BASE + '/rifle'); BH.OUT = OUT
P = lambda n: OUT + '/' + n
S3 = np.diag([-1., 1, 1])

# ---------- матриці ----------
def rx(a): a = np.asarray(a, float); c, s, o, e = np.cos(a), np.sin(a), np.zeros_like(a), np.ones_like(a); return np.stack([np.stack([e, o, o], -1), np.stack([o, c, -s], -1), np.stack([o, s, c], -1)], -2)
def ry(a): a = np.asarray(a, float); c, s, o, e = np.cos(a), np.sin(a), np.zeros_like(a), np.ones_like(a); return np.stack([np.stack([c, o, s], -1), np.stack([o, e, o], -1), np.stack([-s, o, c], -1)], -2)
def rz(a): a = np.asarray(a, float); c, s, o, e = np.cos(a), np.sin(a), np.zeros_like(a), np.ones_like(a); return np.stack([np.stack([c, -s, o], -1), np.stack([s, c, o], -1), np.stack([o, o, e], -1)], -2)
def rvec(v):   # вектор повороту -> матриця (пачкою)
    v = np.asarray(v, float); a = np.linalg.norm(v, axis=-1); k = v / np.maximum(a, 1e-9)[..., None]; x, y, z = k[..., 0], k[..., 1], k[..., 2]; o = np.zeros_like(a); K = np.stack([np.stack([o, -z, y], -1), np.stack([z, o, -x], -1), np.stack([-y, x, o], -1)], -2); s, c = np.sin(a)[..., None, None], np.cos(a)[..., None, None]; return np.eye(3) + s * K + (1 - c) * (K @ K)
def tf(R, t): R, t = np.asarray(R, float), np.asarray(t, float); M = np.zeros(np.broadcast_shapes(R.shape[:-2], t.shape[:-1]) + (4, 4)); M[..., :3, :3] = R; M[..., :3, 3] = t; M[..., 3, 3] = 1; return M
def inv(M): R = np.swapaxes(M[..., :3, :3], -1, -2); return tf(R, -(R @ M[..., :3, 3:])[..., 0])
def quat(R):   # матриця -> (w,x,y,z), w>=0
    R = np.asarray(R, float); m = R.reshape(-1, 3, 3); q = np.empty((len(m), 4))
    K = np.stack([1 + m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2], 1 + m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2], 1 - m[:, 0, 0] + m[:, 1, 1] - m[:, 2, 2], 1 - m[:, 0, 0] - m[:, 1, 1] + m[:, 2, 2]], 1); i = K.argmax(1); r = np.sqrt(np.maximum(K[np.arange(len(m)), i], 1e-12)) * 2
    a, b, c = m[:, 2, 1] - m[:, 1, 2], m[:, 0, 2] - m[:, 2, 0], m[:, 1, 0] - m[:, 0, 1]; d, e, f = m[:, 0, 1] + m[:, 1, 0], m[:, 0, 2] + m[:, 2, 0], m[:, 1, 2] + m[:, 2, 1]
    for k, s in enumerate(((None, a, b, c), (a, None, d, e), (b, d, None, f), (c, e, f, None))):
        g = i == k
        for j in range(4): q[g, j] = r[g] / 4 if j == k else s[j][g] / r[g]
    q *= np.where(q[:, :1] < 0, -1, 1); return q.reshape(R.shape[:-2] + (4,))
def qmat(q): w, x, y, z = np.moveaxis(unit(q), -1, 0); return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], -1), np.stack([2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], -1), np.stack([2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)], -1)], -2)
def slerp(Ra, Rb, s): D = np.swapaxes(Ra, -1, -2) @ Rb; q = quat(D); a = 2 * np.arccos(np.clip(q[..., 0], -1, 1)); v = unit(q[..., 1:]) * (a * s)[..., None]; return Ra @ rvec(v)
def mixT(A_, B_, s): return tf(slerp(A_[..., :3, :3], B_[..., :3, :3], s), A_[..., :3, 3] * (1 - s)[..., None] + B_[..., :3, 3] * s[..., None])
def euler(yaw, pitch, roll): return rz(np.radians(yaw)) @ rx(np.radians(pitch)) @ ry(np.radians(roll))      # градуси: yaw + вліво, pitch + дулом угору, roll + правий бік униз

# ---------- скелет правої руки (мм, зап'ясток у нулі) ----------
BN = BH.BONES; PAR = BH.BPAR; REST = BH.bone_rest(); RM = np.stack([tf(R, t) for t, R in REST]); RI = inv(RM); LOC = np.stack([RM[i] if PAR[i] < 0 else inv(RM[PAR[i]]) @ RM[i] for i in range(18)])
NB, UP = 19, 18; RMX = np.concatenate([RM, RM[:1]]); RIX = inv(RMX)      # +1 кістка: 18 — плече (upper), у спокої збігається з передпліччям; завдяки їй за ліктем іде рукав, а не дірка
HAND = 2; FI = {n: BN.index(n + '1') for n in ('thumb', 'index', 'middle', 'ring', 'little')}
def flex0(i): d = RM[FI[i], :3, 1], RM[FI[i] + 1, :3, 1], RM[FI[i] + 2, :3, 1]; z = RM[FI[i], :3, 2]; f1 = math.degrees(math.atan2(-d[0][2], math.hypot(d[0][0], d[0][1]))); ang = lambda a, b: math.degrees(math.acos(np.clip(a @ b, -1, 1))); return f1, ang(d[0], d[1]), ang(d[1], d[2])
BIND = {i: flex0(i) for i in FI if i != 'thumb'}; BTH = [math.degrees(math.acos(np.clip(RM[FI['thumb'] + k, :3, 1] @ RM[FI['thumb'] + k + 1, :3, 1], -1, 1))) for k in (0, 1)]
# Поза кисті — 21 число (градуси): index, middle, ring, little × (згин п'ястка, відведення до великого пальця, згин 2, згин 3); великий: обертання основи x,y,z, згин 2, згин 3
ORD = ('index', 'middle', 'ring', 'little')
def fingers(p):   # (..., 21) -> локальні матриці 15 кісток пальців, порядок BONES[3:]
    p = np.radians(np.asarray(p, float)); L = [None] * 15; o = FI['thumb'] - 3
    for k, n in enumerate(ORD):
        a, b, c, d = np.moveaxis(p[..., k * 4:k * 4 + 4], -1, 0); f0 = np.radians(BIND[n]); j = FI[n]; lt = lambda R, i: tf(LOC[i][:3, :3] @ R, np.broadcast_to(LOC[i][:3, 3], R.shape[:-2] + (3,)))
        L[j - 3] = lt(rx(f0[0] + 0 * a) @ rz(b) @ rx(-a), j); L[j - 2] = lt(rx(f0[1] - c), j + 1); L[j - 1] = lt(rx(f0[2] - d), j + 2)
    j = FI['thumb']; lt = lambda R, i: tf(LOC[i][:3, :3] @ R, np.broadcast_to(LOC[i][:3, 3], R.shape[:-2] + (3,))); L[o] = lt(rvec(p[..., 16:19]), j); L[o + 1] = lt(rx(math.radians(BTH[0]) - p[..., 19]), j + 1); L[o + 2] = lt(rx(math.radians(BTH[1]) - p[..., 20]), j + 2); return np.stack(L, -3)
def handW(W, F):   # W — кисть у просторі, F — локальні пальців -> 16 матриць (кисть + пальці)
    M = [W]
    for i in range(15): p_ = PAR[i + 3]; M.append((W if p_ == HAND else M[p_ - 2]) @ F[..., i, :, :])
    return np.stack(M, -3)
REL = np.r_[[v for n in ORD for v in (18, 0, 22, 14)], 0, 0, 0, 10, 12].astype(float)      # вільна кисть

# ---------- сітка кисті для вимірів ----------
class Skin:
    def __init__(s, parts=(0,), dense=True):
        d = np.load(P('arms.npz')); T = d['T'][np.isin(d['G'], parts)]; k, i = np.unique(T, return_inverse=True); s.T = i.reshape(-1, 3); V, B, W = d['V'][k], d['B'][k], d['W'][k]; s.nv = len(k); s.src = k
        if dense: c = V[s.T]; s.C = s.T; s.V = V
        s.V, s.B, s.W = V, B, W
    def pose(s, M18):   # M18: (..., 19, 4, 4) світові матриці кісток -> вершини
        K = M18 @ RIX; h = np.concatenate([s.V, np.ones((len(s.V), 1))], 1); a = np.einsum('...vij,vj->...vi', K[..., s.B[:, 0], :3, :], h); b = np.einsum('...vij,vj->...vi', K[..., s.B[:, 1], :3, :], h); return a * s.W[:, None] + b * (1 - s.W)[:, None]
    def hand(s, M16): sh = M16.shape[:-3]; M = np.empty(sh + (NB, 4, 4)); M[..., 2:18, :, :] = M16; M[..., 0, :, :] = M16[..., 0, :, :] @ inv(RM[2]) @ RM[0]; M[..., 1, :, :] = M16[..., 0, :, :] @ inv(RM[2]) @ RM[1]; M[..., UP, :, :] = M[..., 0, :, :]; return s.pose(M)

def st_ext():   # low.npz -> arms.npz: рукав іде далі за лікоть (дзеркальна копія своїх кілець і своєї розгортки, без нових текстур)
    d = dict(np.load(P('low.npz'))); V, T, U, B, W, G, CN, K = (d[k] for k in ('V', 'T', 'U', 'B', 'W', 'G', 'CN', 'K')); V, T, U, B, W, G, CN, K = list(V), list(T), list(U), [list(b) for b in B], list(W), list(G), list(CN), list(K); drop = np.zeros(len(T), bool); M = 36; upw = lambda y: float(sstep(-236, -312, y))
    T0, G0_ = d['T'], d['G']
    for g in (1, 2):
        ix = np.unique(T0[G0_ == g]); o = ix.min(); nr = (len(ix) - 109) // M; row = lambda r: o + r * M + np.arange(M); cap = np.arange(o + (nr + 2) * M, ix.max() + 1); dead = np.isin(T0, cap).any(1); drop |= dead; uv = {}
        for t, u in zip(T0[(G0_ == g) & ~dead], d['U'][(G0_ == g) & ~dead]):
            for i, q in zip(t, u): uv.setdefault(int(i), []).append(q)
        ux = [uv[int(row(r)[5])][0][0] for r in range(nr)]; vs = np.array([q[1] for r in (3,) for i in row(r) for q in uv[int(i)]]); v0, v1 = vs.max(), vs.min(); sc = next(k for k in range(M) if len({round(float(q[1]), 4) for q in uv[int(row(3)[k])]}) > 1); last = d['V'][row(nr - 1)]; y0 = last[:, 1].mean(); prev = row(nr - 1); pr = nr - 1
        fan = unit(d['V'][row(nr - 1)] - last.mean(0)); no = {}
        for r in range(nr):      # ваги: ближче до ліктя й далі — плече
            for i in row(r):
                w = upw(V[i][1])
                if w > 0: B[i], W[i] = [0, UP], 1 - w
        for step in range(5):
            r2 = nr - 1 - (2, 5, 8, 11, 14)[step]; src = d['V'][row(r2)]; nv = src.copy(); nv[:, 1] = 2 * y0 - src[:, 1]; cur = len(V) + np.arange(M); V += list(nv)
            for q in nv: w = upw(q[1]); B.append([0, UP] if w < 1 else [UP, UP]); W.append(1 - w if w < 1 else 1.0)
            c0, c1 = nv.mean(0), None; nn = unit(np.stack([nv[:, 0] - c0[0], np.zeros(M), nv[:, 2] - c0[2]], 1)); no.update({int(i): q for i, q in zip(cur, nn)})
            if step == 0: no.update({int(i): unit(np.array([x[0] - last[:, 0].mean(), 0, x[2] - last[:, 2].mean()])) for i, x in zip(prev, last)})
            for k in range(M):
                k2 = (k + 1) % M; kk = (k - sc) % M; va, vb = v0 + (v1 - v0) * kk / M, v0 + (v1 - v0) * (kk + 1) / M; q = [(prev[k], (ux[pr], va)), (prev[k2], (ux[pr], vb)), (cur[k2], (ux[r2], vb)), (cur[k], (ux[r2], va))]
                a_, b_, c_ = (np.array(V[q[j][0]]) for j in range(3)); q = q if np.cross(b_ - a_, c_ - a_) @ (a_ * A(1, 0, 1)) > 0 else q[::-1]
                for tr in ((0, 1, 2), (0, 2, 3)): T.append([q[j][0] for j in tr]); U.append([q[j][1] for j in tr]); G.append(g); K.append(0); CN.append([no[int(q[j][0])] for j in tr])
            prev, pr = cur, r2
        log('рукав', g, 'рядів', nr, 'новий кінець y', round(float(V[-1][1])))
    keep = np.r_[~drop, np.ones(len(T) - len(drop), bool)]; T, U, G, K, CN = (np.array(x)[keep] for x in (T, U, G, K, CN)); V = np.array(V)
    for g in (1, 2):      # згладити нормалі на старому кінці рукава
        nm = {}
        for i, t in enumerate(T):
            if G[i] == g:
                for j, v in enumerate(t):
                    if V[v][1] < -300: nm.setdefault(int(v), []).append((i, j))
        for v, l in nm.items():
            m = unit(sum(CN[i, j] for i, j in l))
            for i, j in l: CN[i, j] = m
    np.savez(P('arms.npz'), V=V, T=T, U=U, B=np.array(B), W=np.array(W, float), G=G, CN=CN, K=K); log('arms.npz: трикутників на обидві руки', sum(int((G == g).sum()) * k for g, k in ((0, 2), (1, 1), (2, 1), (3, 1))))

# ---------- поле відстаней ----------
class Sdf:
    def __init__(s, nm, mirror=False):
        d = np.load(P('sdf_%s.npz' % nm)); s.f, s.o, s.h = d['f'].astype(F32), d['o'].astype(float), float(d['h']); s.m = mirror
        if nm != 'mag':   # цівка порожниста, з прорізами: для хвату вважаємо її суцільною (опуклий переріз)
            V = gun_mesh('body')[0]; q = V[(V[:, 1] > 120) & (V[:, 1] < 385) & (V[:, 2] > -40)][:, [0, 2]]; H = BH.hull2(q); g = [s.o[k] + np.arange(s.f.shape[k]) * s.h for k in range(3)]; X, Zz = np.meshgrid(g[0], g[2], indexing='ij'); G_ = np.roll(H, -1, 0); e = G_ - H; n = np.stack([e[:, 1], -e[:, 0]], 1); n = unit(n); dl = np.max([(X - a[0]) * m[0] + (Zz - a[1]) * m[1] for a, m in zip(H, n)], 0); dy = np.maximum(88 - g[1], g[1] - 394); s.f = np.minimum(s.f, np.maximum(dl[:, None, :], dy[None, :, None])).astype(F32)
    def __call__(s, p):
        p = np.asarray(p, float); q = p.reshape(-1, 3); q = q * A(-1, 1, 1) if s.m else q; g = (q - s.o) / s.h; n = np.array(s.f.shape); g = np.clip(g, 0, n - 1.001); i = g.astype(int); r = g - i; x, y, z = i.T; f = s.f; u, v, w = r.T
        c00 = f[x, y, z] * (1 - u) + f[x + 1, y, z] * u; c10 = f[x, y + 1, z] * (1 - u) + f[x + 1, y + 1, z] * u; c01 = f[x, y, z + 1] * (1 - u) + f[x + 1, y, z + 1] * u; c11 = f[x, y + 1, z + 1] * (1 - u) + f[x + 1, y + 1, z + 1] * u; return ((c00 * (1 - v) + c10 * v) * (1 - w) + (c01 * (1 - v) + c11 * v) * w).reshape(p.shape[:-1])
GP = ('body', 'bolt', 'chandle', 'mag', 'mag_round', 'trigger', 'safety', 'sight_r', 'sight_f')
def gun_mesh(nm): d = np.load(GUN + '/rifle_%s.npz' % nm); return d['co'].astype(float), d['tv'], d['uv'], d['no']
def st_sdf():   # Blender: openvdb, крок 1.25 мм, смуга 15 мм
    import openvdb as vdb
    for nm, parts in (('gun', ('body', 'bolt', 'chandle', 'safety', 'sight_r', 'sight_f')), ('guntrig', ('body', 'bolt', 'chandle', 'safety', 'sight_r', 'sight_f', 'trigger')), ('mag', ('mag',))):
        V, T, o = [], [], 0
        for q in parts: v, t, _, _ = gun_mesh(q); V.append(v); T.append(t + o); o += len(v)
        V, T = np.concatenate(V), np.concatenate(T); h = 1.25; lo, hi = V.min(0) - 22, V.max(0) + 22; n = np.ceil((hi - lo) / h).astype(int) + 1; g = vdb.FloatGrid.createLevelSetFromPolygons(((V - lo) / h).astype(F32), triangles=T.astype(np.uint32), transform=vdb.createLinearTransform(1.0), halfWidth=14.0); a = np.full(tuple(n), 14.0, F32); g.copyToArray(a); np.savez(P('sdf_%s.npz' % nm), f=a * h, o=lo, h=h); log('поле', nm, a.shape, 'всередині', int((a < 0).sum()))

# =====================================================================================================================
#  ХВАТ. Найменші квадрати (Левенберг — Марквардт): торкання подушок = 0, занурення караємо, суглоби в межах, пальці не перетинаються.
# =====================================================================================================================
LIM = np.array([(-12, 92), (-14, 14), (0, 108), (0, 78)] * 4 + [(-45, 45), (-45, 45), (-45, 45), (-5, 62), (-12, 82)], float)
def best(gs, it=80):   # кілька початкових поз, лишаємо найкращу
    for g in gs: g.solve(it)
    print('   старти:', [round(float(g.cost), 1) for g in gs]); return min(gs, key=lambda g: g.cost)
class Grip:
    def __init__(s, sdf, W0, p0, contacts, wR=6., wP=.02, squish=.5, fixW=False, free=None, posP=.02, pri=None, pts=(), fore=None, wF=2.0, cas=1.0, idx=0.):   # W0 — початкова кисть; contacts: [(маска вершин, ціль мм, вага, скільки найближчих)]
        s.sk = SK; s.sdf, s.W0, s.p0, s.ct, s.wR, s.wP, s.sq, s.fixW, s.posP = sdf, W0, np.array(p0, float), contacts, wR, wP, squish, fixW, posP; s.free = np.arange(27) if free is None else np.array(free); s.pri = s.p0 if pri is None else np.array(pri, float); s.pts, s.fore, s.wF, s.cas, s.idx = pts, fore, wF, cas, idx
    def mats(s, x): x = np.asarray(x); return handW(tf(s.W0[:3, :3] @ rvec(x[..., 3:6]), s.W0[:3, 3] + x[..., :3]), fingers(x[..., 6:]))
    def res(s, X):
        M = s.mats(X); V = SK.hand(M); C = V[..., SK.T, :].mean(-2); d = s.sdf(V); dc = s.sdf(C); r = [np.maximum(0, -(d + s.sq)) * 1.6, np.maximum(0, -(dc + s.sq)) * 1.6]
        for m, tg, w, k in s.ct: q = np.sort(d[..., m], -1)[..., :k]; r.append((q.mean(-1, keepdims=True) - tg) * w)
        p = X[..., 6:]; lo, hi = LIM.T; r.append((np.maximum(0, lo - p) + np.maximum(0, p - hi)) * .5); r.append((p - s.pri) * s.wP * PW); r.append((p[..., 3:16:4] - .62 * p[..., 2:16:4]) * .05); r.append((p[..., [4, 8]] - p[..., [8, 12]]) * .05 * s.cas); r.append((p[..., [6, 10]] - p[..., [10, 14]]) * .05 * s.cas); r.append((p[..., [0, 2]] - p[..., [4, 6]]) * .05 * s.idx); r.append(X[..., :3] * s.posP); r.append(X[..., 3:6] * s.wR)
        for bi, loc, tg, w in s.pts: r.append(((M[..., bi - 2, :3, :3] @ np.asarray(loc, float) + M[..., bi - 2, :3, 3]) - np.asarray(tg, float)) * w)
        if s.fore is not None: f = np.einsum('...ji,j->...i', M[..., 0, :3, :3], unit(s.fore)); dev = np.degrees(np.arctan2(f[..., 0], f[..., 1])); ext = np.degrees(np.arctan2(f[..., 2], np.hypot(f[..., 0], f[..., 1]))); r.append(np.stack([np.maximum(0, dev - 12) + np.maximum(0, -28 - dev), np.maximum(0, np.abs(ext) - 48), dev * .12, ext * .06], -1) * s.wF * .1)
        for a, b, rr in NEIGH: r.append(np.maximum(0, rr - segd(M, a, b)) * 1.5)
        return np.concatenate(r, -1)
    def solve(s, it=60, x=None):
        x = np.r_[np.zeros(6), s.p0] if x is None else x.copy(); fr = s.free; lam = 1.; e = np.r_[[.05] * 3, [.002] * 3, [.25] * 21]; r = s.res(x[None])[0]; c = r @ r
        for k in range(it):
            X = x + np.eye(27)[fr] * e[fr][:, None]; J = ((s.res(X) - r) / e[fr][:, None]).T; H = J.T @ J; g = J.T @ r
            for _ in range(8):
                dx = np.linalg.solve(H + lam * np.diag(np.diag(H) + 1e-6), -g); y = x.copy(); y[fr] += dx; q = s.res(y[None])[0]; c2 = q @ q
                if c2 < c: done = c - c2 < 1e-7 * c; x, r, c = y, q, c2; lam = max(lam * .35, 1e-6); break
                lam *= 3
            else: break
            if done and k > 8: break
        s.x = x; s.cost = c; return x
PW = np.array([1, 2.2, 1, .6] * 4 + [1., 1., 1., 1, 1])
def segd(M, a, b):   # відстань між серединами фаланг сусідніх пальців (капсули)
    pa = [M[..., a - 2 + k, :3, 3] for k in range(3)]; pb = [M[..., b - 2 + k, :3, 3] for k in range(3)]; tp = lambda P_, i: P_[i]; out = []
    for i in (1, 2):
        for j in (0, 1): u = pb[j + 1] - pb[j]; t = np.clip(((pa[i] - pb[j]) * u).sum(-1) / (u * u).sum(-1), 0, 1); out.append(np.linalg.norm(pa[i] - pb[j] - u * t[..., None], axis=-1))
        for j in (0, 1): u = pa[j + 1] - pa[j]; t = np.clip(((pb[i] - pa[j]) * u).sum(-1) / (u * u).sum(-1), 0, 1); out.append(np.linalg.norm(pb[i] - pa[j] - u * t[..., None], axis=-1))
    return np.stack(out, -1)
SK = None; NEIGH = [(FI['index'], FI['middle'], 18.2), (FI['middle'], FI['ring'], 17.6), (FI['ring'], FI['little'], 16.2)]; Z = {}
def zones():   # групи вершин: подушечки фаланг, долоня, перетинка
    global SK
    if SK is not None: return
    SK = Skin(); d = np.load(P('low.npz')); V, B, W = SK.V, SK.B, SK.W; N = vnormals(SK.V, SK.T); dom = np.where(W >= .5, B[:, 0], B[:, 1])
    for n in FI:
        for k in range(3): i = FI[n] + k; loc = (V - RM[i, :3, 3]) @ RM[i, :3, :3]; nl = N @ RM[i, :3, :3]; Z[n + str(k + 1)] = np.where((dom == i) & (nl[:, 2] < -.45))[0]; Z[n + str(k + 1) + 'x'] = np.where((dom == i) & (nl[:, 0] < -.6))[0]; Z[n + str(k + 1) + 'u'] = np.where((dom == i) & (nl[:, 0] > .6))[0]; Z[n + str(k + 1) + 'd'] = np.where((dom == i) & (nl[:, 2] > .3))[0]
    pal = (N[:, 2] < -.35) & np.isin(dom, (2, 3)) & (V[:, 1] > 2); nr = lambda c, r: np.where(np.linalg.norm(V - A(*c), axis=1) < r)[0]
    Z['web'] = np.array([i for i in nr((-41, 72, -15), 15)]); Z['thenar'] = np.array([i for i in nr((-34, 38, -36), 20) if pal[i]]); Z['heel'] = np.array([i for i in nr((22, 32, -27), 20) if pal[i]]); Z['mc'] = np.array([i for i in nr((8, 78, -22), 24) if pal[i]]); Z['mid'] = np.array([i for i in nr((2, 55, -20), 20) if pal[i]])
    log('зони', {k: len(v) for k, v in Z.items() if k[-1] not in 'xud'})
def report(g, nm, keys):
    M = g.mats(g.x); V = SK.hand(M); C = V[SK.T].mean(1); d = g.sdf(V); dc = g.sdf(C); log('ХВАТ', nm, 'помилка', round(float(g.cost), 2), '| найглибше занурення мм', round(float(-min(d.min(), dc.min())), 2), '| вершин глибше 1 мм', int((d < -1).sum())); print('   зазор за зонами:', '  '.join('%s %.1f' % (k, d[Z[k]].min()) for k in keys)); print('   кисть: зсув', g.x[:3].round(1), 'поворот°', np.degrees(g.x[3:6]).round(1)); print('   кути:', ' | '.join(' '.join('%d' % v for v in g.x[6 + 4 * k:10 + 4 * k]) for k in range(5)), '%d' % g.x[26]); return d

TIP = {}
for _n, _D in (('thumb', BH.TH),) + tuple(zip(ORD, BH.FINGERS)): TIP[_n] = (RI[FI[_n] + 2] @ np.r_[_D.joints()[1], 1])[:3]
FORE_R, FORE_L = A(-.62, .72, .20), A(-.62, .66, .42)      # напрям передпліччя (лікоть -> зап'ясток) у просторі зброї; для лівої — у дзеркальному
def guard_hold(sm):   # ліва: цівка (дзеркальний простір: +X — лівий бік зброї). Кисть повернута за передпліччям, що йде знизу-зліва, тож зап'ясток не заламаний
    zones(); c = lambda k, tg=-.3, w=1., n=3: (Z[k], tg, w, n)
    ct = [c('mc', -.4, 1.), c('mid', 0, .5), c('thenar', -.3, .8), c('heel', 0, .4)] + [c(n_ + k, -.3, w) for n_ in ORD for k, w in (('1', .7), ('2', .9), ('3', 1.1))] + [c('thumb3', -.2, 1.), c('thumb2', 0, .5)]; gs = []
    for ph, hd, dz in ((22, 40, 0), (30, 46, 0), (14, 36, 0), (36, 34, 0), (24, 52, -6)):
        ph, hd = rad(ph), rad(hd); n = A(math.sin(ph), 0, -math.cos(ph)); t = A(-math.cos(ph), 0, -math.sin(ph)); Y = math.cos(hd) * A(0, 1, 0) + math.sin(hd) * t; R0 = np.stack([np.cross(Y, n), Y, n], 1); W0 = tf(R0, A(0, 258, -3) + n * 30 - R0 @ A(0, 66, -22)); p0 = np.array([34, 3, 40, 24, 38, 0, 44, 27, 42, -2, 48, 29, 46, -5, 50, 31, 0, 0, 0, 8, 10], float)
        gs.append(Grip(sm, W0, p0, ct, pts=[(FI['thumb'] + 2, TIP['thumb'], (33, 322, 2), .05), (HAND, (0, 62, -22), (11, 262, -30), .05)], fore=FORE_L, cas=3., idx=1.6, wF=float(opt('wf', 5))))
    g = best(gs); report(g, 'цівка', ('mc', 'mid', 'thenar', 'heel', 'index1', 'index2', 'index3', 'middle1', 'middle2', 'middle3', 'ring1', 'ring2', 'ring3', 'little1', 'little2', 'little3', 'thumb2', 'thumb3')); W = g.mats(g.x)[0]; f = W[:3, :3].T @ unit(FORE_L); print('   зап\'ясток: відхилення %.0f, згин %.0f' % (math.degrees(math.atan2(f[0], f[1])), math.degrees(math.atan2(f[2], math.hypot(f[0], f[1]))))); return g
def st_item():   # перерахувати один предметний хват: --item cuff
    r = grips(only=opt('item')); d = dict(np.load(P('grips.npz')))
    for k, g in r.items(): d[k], d[k + '_W'] = g.x, g.mats(g.x)[0]
    np.savez(P('grips.npz'), **d); log('дописано', list(r))
def st_guard():   # перерахувати лише цівку й дописати в grips.npz
    d = dict(np.load(P('grips.npz'))); g = guard_hold(Sdf('gun', True)); d['guard'], d['guard_W'] = g.x, g.mats(g.x)[0]; np.savez(P('grips.npz'), **d); log('цівку збережено')
def grips(only=None):   # усі хвати автомата: {назва: (кисть у просторі прив'язки, 21 кут)}; ліві — у дзеркальному просторі
    zones(); sd, st, sm = Sdf('gun'), Sdf('guntrig'), Sdf('gun', True); mg = Sdf('mag', True); r = {}
    c = lambda k, tg=-.3, w=1., n=3: (Z[k], tg, w, n)
    def rod(sdf, gd, ax, half, thick, starts, ct, pts, fore, web_r=None, cas=1.5, it=45, ths=(12, 14)):   # стрижень уздовж gd крізь точку ax (рівень перетинки)
        gs = []; gd = unit(gd); e1 = unit(A(1, 0, 0) - gd * gd[0]); e2 = np.cross(gd, e1); e2 = e2 if e2[1] < 0 else -e2      # e2 — назад
        for bt, tl, th in starts:
            Zh = math.cos(rad(bt)) * e1 + math.sin(rad(bt)) * e2; sv = np.cross(Zh, gd); cs, sn = math.cos(rad(tl)), math.sin(rad(tl)); R0 = np.stack([cs * gd + sn * sv, -sn * gd + cs * sv, Zh], 1); wb = A(-43, 72, -13); rw, sw = cs * wb[0] - sn * wb[1], sn * wb[0] + cs * wb[1]
            W0 = tf(R0, ax - rw * gd - (sw + 2.5 + half) * sv + (22 + thick + 2) * Zh); p0 = np.array([26, 2, 44, 28, 30, 0, 50, 31, 34, -1, 52, 32, 38, -3, 54, 33, *th, *ths], float); x = None
            for k in (0, .5, 1): g = Grip(sdf, W0, p0, ct, pts=[(i, l, t, w * (.3 + .7 * k)) for i, l, t, w in pts], fore=fore, wR=2.5, cas=cas); x = g.solve(it, x)
            gs.append(g)
        return best(gs, 20)
    fing = lambda w1=.7, w2=1., w3=1.1: [c(n_ + k, -.3, w) for n_ in ORD for k, w in (('1', w1), ('2', w2), ('3', w3))]
    if only is None:
        # права: пістолетна рукоятка, вказівний уздовж рамки
        ct = [c('web', -.5, 1.4), c('thenar', -.3, .6), c('mc', -.3, .8), c('heel', 0, .35)] + [c(n + k, -.3, w) for n in ('middle', 'ring', 'little') for k, w in (('1', .8), ('2', 1.), ('3', 1.1))] + [c('index3', 0, .7), c('thumb3', -.2, 1.1), c('thumb2', 0, .4)]
        gs = []; gd = unit(A(0, -42, -100))      # вісь рукоятки згори вниз; стрижень лежить у долоні навскіс (кут tl), перетинка впирається в спинку під ресивером
        for bt, tl, zz, th in ((10, 25, -60, (0, 0, 0)), (4, 20, -63, (0, 8, -8)), (18, 25, -62, (-8, 0, 0)), (10, 32, -64, (0, 12, -14)), (0, 28, -60, (0, 0, -8))):
            Zh = math.cos(rad(bt)) * A(1, 0, 0) + math.sin(rad(bt)) * np.cross(gd, A(1, 0, 0)) * -1; Zh = Zh if Zh[1] <= 0 else Zh * A(1, -1, -1); sv = np.cross(Zh, gd); cs, sn = math.cos(rad(tl)), math.sin(rad(tl)); Xh = cs * gd + sn * sv; Yh = -sn * gd + cs * sv; R0 = np.stack([Xh, Yh, Zh], 1); wb = A(-43, 72, -13); rw, sw = cs * wb[0] - sn * wb[1], sn * wb[0] + cs * wb[1]
            ax = A(0, -50, -45) + gd * ((-45 - zz) / -gd[2]); W0 = tf(R0, ax - rw * gd - (sw + 26) * sv + 39 * Zh); p0 = np.array([4, 5, 12, 6, 48, -2, 66, 40, 50, -2, 68, 41, 52, -4, 70, 42, *th, 12, 18], float); x = None
            for k in (0, .5, 1): g = Grip(st, W0, p0, ct, pts=[(FI['index'] + 2, TIP['index'], (23, 27, -36), .04 + .10 * k), (FI['thumb'] + 2, TIP['thumb'], (-25, -30, -64), .10 * k), (HAND, wb, (3, -84, -60), .03)], fore=FORE_R, wR=2.5); x = g.solve(45, x)
            gs.append(g)
        g = best(gs); report(g, 'рукоятка', ('web', 'thenar', 'mc', 'heel', 'index3', 'middle1', 'middle2', 'middle3', 'ring1', 'ring2', 'ring3', 'little1', 'little2', 'little3', 'thumb3')); r['grip'] = g
        # права: палець на спуску (рухається лише вказівний)
        gs = []
        for q in ((20, 4, 45, 22), (32, 0, 34, 18), (12, 8, 60, 30)): g2 = Grip(st, W0, g.x[6:], [c('index3', -.3, 1.2)], pts=[(FI['index'] + 2, TIP['index'] * A(1, .70, 1) + A(0, 0, -8), (0, 4, -61), .6)], free=list(range(6, 10)), pri=np.r_[q, g.x[10:]], wP=.004); g2.W0 = g.W0; x = g.x.copy(); x[6:10] = q; g2.solve(60, x); gs.append(g2)
        g2 = min(gs, key=lambda z: z.cost); report(g2, 'спуск', ('index1', 'index2', 'index3')); r['trig'] = g2
        r['guard'] = g = guard_hold(sm)
        # ліва на магазині (дзеркальний простір): вертикальний брус у жмені, великий палець угорі ззаду, пальці обходять передню грань
        sgm = lambda q: np.minimum(sm(q), mg(q)); keyM = ('web', 'mc', 'mid', 'index1', 'index2', 'index3', 'middle1', 'middle2', 'middle3', 'ring2', 'ring3', 'little2', 'little3', 'thumb2', 'thumb3')
        g = rod(sgm, A(0, 16, -98), A(0, 92, -112), 31, 12, ((6, 14, (0, 0, 0)), (0, 20, (0, 6, -8)), (14, 10, (0, 0, -8))), [c('web', 0, .8), c('mc', -.3, 1.), c('mid', 0, .6), c('thumb3', -.2, .9), c('thumb2', 0, .4)] + fing(), [(FI['thumb'] + 2, TIP['thumb'], (19, 74, -92), .04)], unit(A(-.55, .70, .45))); report(g, 'магазин', keyM); r['mag'] = g
        # ліва: великим пальцем по затримці затвора
        g = Grip(sgm, g.mats(g.x)[0] @ np.eye(4), g.x[6:], [c('thumb3', -.3, 1.3), c('mc', 1.5, .5), c('index2', 0, .5), c('index3', 0, .6)] + [c(n_ + '3', 1, .4) for n_ in ORD[1:]], pts=[(FI['thumb'] + 2, TIP['thumb'] * A(1, .75, 1) + A(0, 0, -8), (18.5, 31, -28), .5)], fore=unit(A(-.55, .70, .45)), wR=1.5, posP=.002); g.W0[2, 3] += 34; g.solve(80); report(g, 'затримка', ('thumb3', 'mc', 'index3', 'middle3')); r['catch'] = g
    # предмети: простір предмета, вісь угору = -g стрижня
    cap = lambda a, b_, rr: (lambda q: (lambda t: np.linalg.norm(q - a - (b_ - a) * t[..., None], axis=-1) - rr)(np.clip(((q - a) @ (b_ - a)) / ((b_ - a) @ (b_ - a)), 0, 1))); box = lambda ce, h, rr=2.: (lambda q: (lambda u: np.linalg.norm(np.maximum(u, 0), axis=-1) + np.minimum(u.max(-1), 0) - rr)(np.abs(q - np.array(ce, float)) - np.array(h, float) + rr))
    F0 = unit(A(-.35, .85, .35)); ST = ((8, 18, (0, 0, 0)), (0, 24, (0, 8, -8)), (16, 14, (0, 0, -8)))
    for nm, sdf, half, thick, ax, fo, ta in (('gren', cap(A(0, 0, -14), A(0, 0, 14), 29.), 29, 29, A(0, 0, 26), F0, (14, 22)), ('strap', cap(A(0, 0, -300), A(0, 0, 300), 11.), 11, 11, A(0, 0, 34), unit(A(-.15, .35, .92)), (28, 40)), ('roll', cap(A(0, 0, -12), A(0, 0, 12), 24.), 24, 24, A(0, 0, 30), F0, (16, 26)), ('bottle', cap(A(0, 0, -55), A(0, 0, 45), 30.), 30, 30, A(0, 0, 24), F0, (14, 22)), ('cuff', cap(A(0, 0, -200), A(0, 0, 200), 54.), 54, 54, A(0, 0, 24), F0, (6, 12)), ('pen', cap(A(0, 0, -60), A(0, 0, 50), 11.), 11, 11, A(0, 0, 30), F0, (28, 40)), ('pouch', box((-46, 0, 0), (76, 28, 74), 20.), 28, 28, A(0, 0, 34), F0, (6, 14))):
        if only and nm not in only.split(','): continue
        g = rod(sdf, A(0, 0, -1), ax, half, thick, ST, [c('web', 0, .6), c('mc', -.3, 1.), c('mid', 0, .5), c('thumb3', -.2, 1.), c('thumb2', 0, .4)] + fing(), [], fo, it=35, ths=ta); report(g, nm, ('web', 'mc', 'index3', 'middle3', 'ring3', 'little3', 'thumb3')); r[nm] = g
    # долоня на площині: двері (площина y=0, долоня вперед, пальці вгору) і підвіконня (площина z=0, пальці вперед); простір площини
    for nm, sdf, R0, fo in (('door', lambda q: -q[..., 1], np.stack([A(1, 0, 0), A(0, 0, 1), A(0, -1, 0)], 1), unit(A(-.1, .75, .65))), ('sill', box((0, 0, -60), (400, 90, 60), 6.), np.eye(3), unit(A(0, .55, -.83)))):
        if only and nm not in only.split(','): continue
        p0 = np.array([4, 7, 8, 5, 3, 1, 8, 5, 5, -5, 9, 6, 8, -11, 10, 6, 0, 0, 14, 4, 4], float); g = Grip(sdf, tf(R0, R0 @ A(0, -60, 0) + R0[:, 2] * 32), p0, [c('mc', -.6, 1.), c('heel', -.6, 1.), c('thenar', -.6, .9), c('thumb3', -.2, .8)] + fing(.3, .6, 1.), fore=None, wR=25., posP=.04, cas=3.); g.solve(60); report(g, nm, ('mc', 'heel', 'thenar', 'index3', 'middle3', 'ring3', 'little3', 'thumb3')); r[nm] = g
    return r
def st_grip():
    r = grips(); np.savez(P('grips.npz'), **{k: g.x for k, g in r.items()}, **{k + '_W': g.mats(g.x)[0] for k, g in r.items()}); log('хвати збережено')
# =====================================================================================================================
#  РУХИ. Ціль — ключі з плавним ходом; зброя йде за ціллю як маса на пружині (прихід, перехід за точку, заспокоєння) і отримує поштовхи.
#  Кисть прив'язана до рухомої рамки (зброя, магазин, предмет), тому ніколи не ковзає; лікоть — двокісткова кінематика з межами зап'ястка.
# =====================================================================================================================
FPS = 30; L1, L2 = 300., 272.; SHO = {'R': A(185, -45, -70), 'L': A(195, 40, -235)}; POLE = {'R': unit(A(.55, -.25, -1)), 'L': unit(A(.50, .0, -1))}      # плечі й напрям ліктів; ліве — у дзеркальному просторі
G0 = np.array([float(v) for v in opt('g0', '92,310,-138,0,0,4.5').split(',')]); AIM = np.array([0, 265, -66, 0, 0, 0.])      # зброя від стегна і в прицілі: x,y,z мм, yaw,pitch,roll градуси
mj = lambda x: (lambda t: t * t * t * (10 - 15 * t + 6 * t * t))(np.clip(x, 0, 1))
def track(keys, n, loop=False):   # [(кадр, вектор)] -> (n, d), монотонні сплайни
    f = [k[0] for k in keys]; v = np.array([np.atleast_1d(k[1]) for k in keys], float); t = np.arange(n)
    if loop: f = [x - n for x in f[:-1]] + f + [x + n for x in f[1:]]; v = np.concatenate([v[:-1], v, v[1:]])
    return np.stack([pchip(f, v[:, j])(t) for j in range(v.shape[1])], 1) if len(f) > 1 else np.tile(v[0], (n, 1))
def spring(T, w=33., z=.60, imp=(), loop=False, sub=10):   # пружина 2-го порядку за ціллю T (n,6); imp: [(кадр, швидкість(6))]
    n = len(T); q = np.concatenate([T, T, T]) if loop else T; x, v = q[0].copy(), np.zeros(q.shape[1]); out = np.empty_like(q); dt = 1 / FPS / sub; im = {}
    for f, j in imp: im.setdefault(int(round(f * sub)), []).append(np.asarray(j, float))
    for i in range(len(q)):
        out[i] = x; a = q[i]; b = q[min(i + 1, len(q) - 1)]
        for k in range(sub):
            for j in im.get(i * sub + k - (n * 2 * sub if loop else 0), ()): v = v + j
            g = a + (b - a) * (k + 1) / sub; gv = (b - a) * FPS; v = v + ((g - x) * w * w + (gv * .75 - v) * 2 * z * w) * dt; x = x + v * dt
    return out[2 * n:] if loop else out
def wob(n, amp, cyc, seed, loop=True):   # дрібне тремтіння: синуси з цілим числом періодів
    r = np.random.RandomState(seed); t = np.arange(n) / n * 2 * math.pi; o = np.zeros((n, len(amp)))
    for c in cyc: o += np.sin(t[:, None] * c + r.rand(len(amp)) * 6.28) * r.uniform(.5, 1, len(amp)) / math.sqrt(len(cyc))
    return o * np.array(amp, float)
def gT(q, piv=(0, -300, -40)): R = euler(q[:, 3], q[:, 4], q[:, 5]); p = np.array(piv, float); return tf(R, q[:, :3] + p - R @ p)      # обертання навколо приклада, не навколо центра
def gT0(q): return tf(euler(q[:, 3], q[:, 4], q[:, 5]), q[:, :3])
MC = A(0, 90, -130); MAGC = A(0, 756, -60)
def magE(e): e = np.asarray(e, float); a = e / 680.; R = rx(a); return tf(R, MAGC - R @ MAGC)      # магазин, висунутий на e мм уздовж власної дуги
def at(c, R=np.eye(3), o=(0, 0, 0)): return tf(R, np.array(c, float) - R @ np.array(o, float))      # рамка, у якій точка o предмета стоїть у c
def seg(keys, FR, n):   # ключі (кадр, рамка, локальна матриця, дуга мм=0, прискорення=1) -> світові матриці
    M = np.empty((n, 4, 4)); S_ = np.zeros(n); t = np.arange(n, dtype=float)
    for i, k in enumerate(keys):
        F = lambda q: (FR[q[1]] if q[1] else np.eye(4)[None].repeat(n, 0)) @ q[2]
        if i == 0: M[:] = F(k)
        if i + 1 < len(keys):
            b = keys[i + 1]; a0, a1 = k[0], b[0]; m = t >= a0
            if a1 <= a0: M[m] = F(b)[m]; continue
            u = np.clip((t - a0) / (a1 - a0), 0, 1); pw = b[4] if len(b) > 4 else 1; u = mj(u ** pw); X = mixT(F(k), F(b), u); arc = np.array(b[3] if len(b) > 3 and b[3] is not None else (0, 0, 0), float); X[:, :3, 3] += np.sin(math.pi * u)[:, None] * arc; M[m] = X[m]
        else: m = t >= k[0]; M[m] = F(k)[m]
    return M
def fkeys(keys, n, lag=(0, .5, .9, 1.3, .3)):   # пальці: (кадр, 21 кут[, розкриття]) з різним запізненням пальців
    o = np.empty((n, 21)); t = np.arange(n, dtype=float)
    for j in range(21):
        fi = 4 if j >= 16 else j // 4; tt = t - lag[fi]; v = np.full(n, keys[0][1][j], float)
        for a, b in zip(keys[:-1], keys[1:]):
            m = tt >= a[0]; u = np.clip((tt - a[0]) / max(b[0] - a[0], 1e-6), 0, 1); s_ = mj(u); op = b[2] if len(b) > 2 else 0; bump = -op * np.sin(math.pi * u) * (1 if j < 16 and j % 4 != 1 else 0) * (.6 if j % 4 == 3 else 1); v[m] = (a[1][j] * (1 - s_) + b[1][j] * s_ + bump)[m]
        o[:, j] = v
    return o
def ik(W, side, sho=None, pole=None, lam=26., wrist=1., see=1.):   # кисть W (n,4,4) -> передпліччя й скрут; лікоть обираємо так, щоб зап'ясток і скрут передпліччя лишалися в людських межах
    n = len(W); S_ = np.tile(SHO[side], (n, 1)) if sho is None else np.zeros((n, 3)) + np.asarray(sho, float); po = np.tile(POLE[side], (n, 1)) if pole is None else unit(np.asarray(pole, float) + np.zeros((n, 3)))
    w = W[:, :3, 3]; d = w - S_; D = np.linalg.norm(d, axis=1); u = d / D[:, None]; mx = .975 * (L1 + L2); S_ = S_ + u * np.maximum(D - mx, 0)[:, None]; D = np.clip(D, 90, mx)      # не дістає — плече подається вперед
    a = (L1 * L1 - L2 * L2 + D * D) / (2 * D); r = np.sqrt(np.maximum(L1 * L1 - a * a, 1)); pp = unit(po - u * (po * u).sum(1)[:, None]); qq = np.cross(u, pp); ph = np.radians(np.arange(-120, 121, 4.)); K = len(ph)
    def elbow(x): c, s_ = np.cos(x), np.sin(x); return (S_ + u * a[:, None])[:, None] + r[:, None, None] * (pp[:, None] * c[..., None] + qq[:, None] * s_[..., None])
    def angles(E):   # -> напрям передпліччя, вісь ліктя, відхилення, згин, скрут (градуси)
        f = unit(w[:, None] - E); h = unit(np.cross(E - S_[:, None], f)); fl = np.einsum('nji,nkj->nki', W[:, :3, :3], f); dev = np.degrees(np.arctan2(fl[..., 0], np.abs(fl[..., 1]) + 1e-6)); ext = np.degrees(np.arctan2(fl[..., 2], np.hypot(fl[..., 0], fl[..., 1])))
        Zw = W[:, None, :3, 2]; Zp = unit(Zw - f * (Zw * f).sum(-1, keepdims=True)); ro = np.arctan2((Zp * np.cross(f, h)).sum(-1), (Zp * h).sum(-1)); return f, h, dev, ext, ro
    Ec = elbow(np.tile(ph, (n, 1))); f, h, dev, ext, ro = angles(Ec); rd = np.degrees(ro); ov = lambda x, lo, hi: np.maximum(0, lo - x) + np.maximum(0, x - hi)
    c = wrist * ((ov(dev, -30, 16) / 9) ** 2 + (ov(ext, -46, 50) / 12) ** 2 + (ov(rd, -78, 84) / 12) ** 2) + (np.degrees(ph)[None] / 45) ** 2 + (dev / 60) ** 2 + (rd / 140) ** 2 + see * (np.maximum(0, np.where((np.abs(Ec[..., 0]) < 1.35 * Ec[..., 1]), (Ec[..., 2] + 66) / np.maximum(Ec[..., 1], 60) + .60, 0)) / .06) ** 2      # останнє: лікоть — нижче краю кадру
    J = c[0].copy(); B = np.zeros((n, K), int); tr = ((ph[:, None] - ph[None]) * lam) ** 2 * .12
    for i in range(1, n): q = J[None] + tr; B[i] = q.argmin(1); J = q.min(1) + c[i]
    s_ = np.empty(n, int); s_[-1] = J.argmin()
    for i in range(n - 1, 0, -1): s_[i - 1] = B[i, s_[i]]
    x = ph[s_]; g = np.exp(-(np.arange(-5, 6) / 2.) ** 2); g /= g.sum(); x = np.convolve(np.r_[[x[0]] * 5, x, [x[-1]] * 5], g, 'valid'); E = elbow(x[:, None]); f, h, dev, ext, ro = (q[:, 0] for q in angles(E)); ro = np.unwrap(ro); ro -= 2 * math.pi * np.round(np.median(ro) / (2 * math.pi))
    X0 = np.cross(f, h)
    def fr(k): Zz = h * np.cos(ro * k)[:, None] + X0 * np.sin(ro * k)[:, None]; return np.stack([np.cross(f, Zz), f, Zz], 2)
    M = np.empty((n, NB, 4, 4)); F0 = fr(.30); M[:, 0] = tf(F0, w - f * L2); M[:, 1] = tf(fr(1.), w - f * 150.); yu = unit(E[:, 0] - S_); an = np.arctan2((np.cross(f, yu) * h).sum(1), (f * yu).sum(1)); M[:, UP] = tf(rvec(h * an[:, None]) @ F0, w - f * L2); return M, dev, ext, np.degrees(ro)
class Lib:   # хвати з grips.npz
    def __init__(s): d = np.load(P('grips.npz')); s.W = {k[:-2]: d[k] for k in d.files if k.endswith('_W')}; s.p = {k: d[k][6:] for k in d.files if not k.endswith('_W')}
OPEN = np.array([14, 4, 18, 10, 12, 0, 20, 12, 16, -4, 24, 14, 22, -9, 28, 16, 0, 0, 0, 8, 12], float); RELX = np.array([28, 2, 32, 20, 32, 0, 38, 24, 36, -2, 42, 26, 40, -4, 44, 28, 0, 6, -6, 12, 16], float); FLAT = np.array([4, 7, 8, 5, 3, 1, 8, 5, 5, -4, 9, 6, 8, -9, 10, 6, 0, 0, 10, 4, 4], float)
def mirF(F): return S3H @ F @ S3H
S3H = np.diag([-1., 1, 1, 1])
class Clip:   # результат: матриці всіх кісток у просторі лінзи
    def __init__(s, nm, n, loop=False, ev=()): s.nm, s.n, s.loop, s.ev = nm, n, loop, list(ev); s.G = {}; s.note = ''
    def parts(s, G, mag=None, bolt=0, chandle=0, trig=0, vis=True):   # G (n,4,4); bolt/chandle — мм назад, trig — 0..1
        n = s.n; e = lambda v: np.zeros(n) + v; s.G['gun'] = G; s.G['mag'] = G if mag is None else mag; s.G['bolt'] = G @ tf(np.eye(3), np.stack([e(0), -e(bolt), e(0)], 1)); s.G['chandle'] = G @ tf(np.eye(3), np.stack([e(0), -e(chandle), e(0)], 1)); a = np.radians(-12 * e(trig)); R = rx(a); pv = A(0, 4, -45); s.G['trigger'] = G @ tf(R, pv - R @ pv)
    def arm(s, side, W, F, **k): M, dv, ex, ro = ik(W, side, **k); M[:, 2:18] = handW(W, fingers(F)); s.G['arm' + side] = M; s.F = getattr(s, 'F', {}); s.F[side] = np.array(F, float); s.chk = getattr(s, 'chk', {}); s.chk[side] = (dv, ex, ro)
CLR = {}
def clear(W, F, Gm, lim=1.2, far=70, R=False):   # кисть сходить зі зброї й вертається, не проходячи крізь неї: на кожному такому проміжку шукаємо напрям, у якому її треба відсунути найменше
    if not CLR:
        k = np.arange(90) + .5; ph, th = np.arccos(1 - 2 * k / 90), math.pi * (1 + 5 ** .5) * k; CLR['h'] = Skin((0,)); CLR[False], CLR[True] = Sdf('gun', True), Sdf('gun', False); CLR['d'] = np.stack([np.cos(th) * np.sin(ph), np.sin(th) * np.sin(ph), np.cos(ph)], 1)
    lim = 1.7 if R else lim; n = len(W); L = inv(Gm) @ W; V = CLR['h'].hand(handW(L, fingers(F))); dep = lambda i, v, st=1: -float(CLR[R](V[i][::st] + v).min()); bad = np.array([dep(i, 0.) > lim for i in range(n)]); o = W.copy(); i = 0
    while i < n:
        if not bad[i]: i += 1; continue
        j = i
        while j < n and (bad[j] or (j + 1 < n and bad[j + 1])): j += 1
        best = None; SS = np.arange(0, far, 3.)
        def last(f, d, st, S=SS):   # відстань, після якої кисть у цьому напрямі вже не чіпає зброю
            q = np.concatenate([V[f][::st] + d * x for x in S]); q = -CLR[R](q).reshape(len(S), -1).min(1); k = np.where(q > lim - .15)[0]; return 0. if not len(k) else float(S[k[-1]] + S[1] - S[0])
        for d in CLR['d']:   # найменший зсув, що звільняє всі кадри проміжку
            q = 0.
            for f in range(i, j):
                q = max(q, last(f, d, 4))
                if best and q >= best[0]: break
            if not best or q < best[0]: best = (q, d)
        d = best[1]; need = np.zeros(n)
        for f in range(i, j): need[f] = last(f, d, 1, np.arange(0, far, 1.5))
        m = np.maximum.reduce([need, np.r_[need[1:], 0], np.r_[0, need[:-1]]]); r = np.maximum(need, np.convolve(np.pad(m, 1), (.25, .5, .25), 'valid'))
        for e, q in ((0, 1), (n - 1, -1)):   # кадри, де кисть точно на зброї, не чіпаємо
            f = e
            while 0 <= f < n and np.abs(L[f] - L[e]).max() < .05: r[f] = need[f]; f += q
        for f in np.where(r > 0)[0]:
            if dep(f, d * r[f]) > lim + .3: r[f] = need[f]
        o[:, :3, 3] += (Gm[:, :3, :3] @ d) * r[:, None]; i = j + 1
    return o
def imp(f, x=0, y=0, z=0, yaw=0, pitch=0, roll=0): return (f, (x, y, z, yaw, pitch, roll))
def build():   # усі рухи
    zones(); Q = Lib(); W, p = Q.W, Q.p; C = {}; I4 = np.eye(4); tri = p['trig']; grp = p['grip']; HW_ = W['grip']; GW, GP_ = W['guard'], p['guard']
    def std(c, G, idx=None, left=True, mag=None, FL=None, WL=None, FR_=None, WR=None, **kp):   # обидві руки на зброї
        n = c.n; c.parts(G, mag=mag, **kp); f = np.tile(grp, (n, 1)) if FR_ is None else FR_
        if idx is not None: f = f.copy(); f[:, :4] = grp[:4] * (1 - np.asarray(idx)[:, None]) + tri[:4] * np.asarray(idx)[:, None]
        c.arm('R', G @ HW_ if WR is None else WR, f); c.arm('L', mirF(G) @ GW if WL is None else WL, np.tile(GP_, (n, 1)) if FL is None else FL); C[c.nm] = c; return c
    sin = lambda n, k, ph=0: np.sin(np.arange(n) / n * 2 * math.pi * k + ph)
    # ---- спокій: дихання й дрібне тремтіння; хват ледь перебирає пальцями
    def idle(nm, base, k): n = 96; br = sin(n, 1); q = base + np.stack([.5 * sin(n, 1, 1.1), .6 * br, 1.9 * br, .10 * sin(n, 1, 2), .22 * sin(n, 1, -.5), .25 * sin(n, 1, .7)], 1) * k + wob(n, (.35, .25, .4, .05, .06, .09), (3, 5, 7, 11), 3) * k; fl = np.tile(GP_, (n, 1)); fl[:, [0, 2, 4, 6]] += (1.2 * np.exp(-((np.arange(n) - 40) / 5.) ** 2))[:, None]; std(Clip(nm, n, True), gT(q), FL=fl)
    idle('idle', G0, 1.); idle('aim_idle', AIM, .42)
    # ---- хода: крок = 12 кадрів, вага переходить з ноги на ногу, зброя запізнюється
    n = 24; t = G0 + np.stack([7 * sin(n, 1), 3 * sin(n, 2, .8), -6.5 * np.abs(sin(n, 1, .5)) + 4 + 1.2 * sin(n, 2), .9 * sin(n, 1, -.5), .8 * sin(n, 2, .4), 1.7 * sin(n, 1, -.2)], 1); std(Clip('walk', n, True), gT(spring(t, 24, .5, loop=True)))
    # ---- біг зі зброєю навскіс перед грудьми
    n = 20; RUN = np.array([82, 318, -174, 34, 14, -18.]); t = RUN + np.stack([24 * sin(n, 1), 8 * sin(n, 2, .6), -20 * np.abs(sin(n, 1, .35)) + 12, 4.5 * sin(n, 1, -.5), 3.0 * sin(n, 2, .3), 6 * sin(n, 1, -.1)], 1); q = spring(t, 21, .45, loop=True); std(Clip('sprint', n, True), gT0(q))
    # ---- постріл: миттєвий удар назад, зброя йде вгору навколо приклада, повернення з невеликим перельотом
    for nm, base, k in (('fire', G0, 1.), ('fire_aim', AIM, .62)):
        n = 12; q = spring(np.tile(base, (n, 1)), 27, .47, imp=[imp(.05, 45 * k, -560 * k, 60 * k, 9 * k, 58 * k, -34 * k), imp(1.4, 0, 60 * k, 0, 0, -9 * k, 9 * k)]); bolt = track([(0, 0), (1, 70), (2, 38), (3, 0), (4, 0)], n)[:, 0]; ix = track([(0, 1), (3, 1), (5, .92), (n, .92)], n)[:, 0]; std(Clip(nm, n, ev=[('shot', 0)]), gT(q), idx=np.ones(n), bolt=bolt, trig=track([(0, 1), (2, 1), (4, 0), (n, 0)], n)[:, 0])
    # ---- підняти / опустити: права веде, ліва підхоплює цівку пізніше
    LOW = np.array([146, 228, -392, 15, -40, 20.]); FIND = at((178, 318, -360), euler(20, 40, 30), (0, 60, 0))
    n = 18; q = spring(track([(0, LOW), (1, LOW), (7.5, G0 + (0, 6, 7, -1, 2.5, 0)), (11, G0), (n, G0)], n), 31, .56); G = gT0(q); G[-3:] = G[-3:] * 1; WL = seg([(0, None, FIND), (2.5, None, FIND), (10.5, 'g', GW, (34, 0, -12), .9)], {'g': mirF(G)}, n); FL = fkeys([(0, RELX), (6, OPEN), (12, GP_, 10)], n); std(Clip('raise', n, ev=[('grab', 11)]), G, WL=WL, FL=FL)
    n = 12; q = spring(track([(0, G0), (1, G0), (10, LOW), (n, LOW)], n), 30, .8); G = gT0(q); WL = seg([(0, 'g', GW), (3, 'g', GW), (11, None, FIND, (34, 0, -20))], {'g': mirF(G)}, n); FL = fkeys([(0, GP_), (3, GP_), (8, RELX)], n); std(Clip('lower', n), G, WL=clear(WL, FL, mirF(G)), FL=FL)
    # ---- стіна впритул: дуло вгору, приклад під пахву (програється за часткою 0..1)
    n = 12; WALL = np.array([126, 224, -222, 4, 52, 8.]); q = spring(track([(0, G0), (1, G0 + (0, 4, -3, 0, -1, 0)), (9, WALL), (n, WALL)], n), 34, .7); std(Clip('wall', n), gT0(q))
    # ---- прицілитись / відпустити
    n = 13; q = spring(track([(0, G0), (4, G0 * .52 + AIM * .48 + (0, 4, -7, 0, .8, 3.5)), (8, AIM), (n, AIM)], n), 40, .66); q[-1] = AIM; std(Clip('aim_in', n), gT0(q)); n = 11; q = spring(track([(0, AIM), (4, G0 * .5 + AIM * .5 + (0, 0, -6, 0, -.8, 2.5)), (8, G0), (n, G0)], n), 36, .66); std(Clip('aim_out', n), gT0(q))
    # ---- перезарядка
    WS = np.array([float(v) for v in opt('ws', '34,318,-62,9,15,42').split(',')]); PCH = at((150, 215, -440), euler(-25, 25, -20), MC)      # робоче місце перед очима; підсумок унизу ліворуч (дзеркальний простір)
    MW, MP = W['mag'], p['mag']; toR = mirF; iM = lambda e, off=(0, 0, 0), tilt=(0, 0, 0): magE(e) @ at(MC + np.array(off, float), euler(*tilt), MC)
    n = 72; T = [(0, G0), (2, G0 + (0, 0, -4, 0, -1, 0)), (11, WS), (16, WS + (0, 2, -3, 1, -1, 1)), (20, WS + (-2, 0, 5, 0, 1.5, -1)), (34, WS + (3, -4, 0, -1.5, -1, 2)), (46, WS + (0, 0, 3, 0, 1, 0)), (52, WS + (0, 0, 2, 0, 0, 0)), (55, WS + (0, 4, -2, 0, -2, -4)), (65, G0), (n, G0)]
    q = spring(track(T, n), 30, .60, imp=[imp(16, 0, 0, -70, 0, -8, 6), imp(47, 0, 0, 25, 0, 2, -3), imp(51, 6, 0, 170, 3, 17, -14), imp(64, -20, 0, 26, 2, 3, -5)]); G = gT0(q); Gm = mirF(G)
    mag = seg([(0, 'g', iM(0)), (15, 'g', iM(0)), (20, 'g', iM(98, (2, 0, 0), (0, 2, 3)), None, 1.5), (29, None, PCH, (25, 10, 0)), (31, None, PCH), (43, 'g', iM(112, (5, -5, 0), (4, -7, -6)), (30, 0, 0)), (46, 'g', iM(80, (0, 0, 0), (0, -1, 0))), (47.5, 'g', iM(76)), (51, 'g', iM(0), None, 1.6)], {'g': Gm}, n)
    WL = seg([(0, 'g', GW), (3, 'g', GW), (13, 'm', MW, (48, 0, -34)), (52, 'm', MW), (63, 'g', GW, (52, 0, -28))], {'g': Gm, 'm': mag}, n); FL = fkeys([(0, GP_), (3, GP_), (14, MP, 24), (51, MP), (64, GP_, 22)], n); FR_ = np.tile(grp, (n, 1)); pr = track([(0, 0), (10, 0), (13, 1), (17, 1), (20, 0), (n, 0)], n)[:, 0]; FR_[:, 3] += 6 * pr; FR_[:, 0] += 1.2 * pr
    std(Clip('reload', n, ev=[('magout', 16), ('magin', 51), ('grab', 63)]), G, mag=toR(mag), WL=WL, FL=FL, FR_=FR_)
    # ---- перезарядка з порожнього: магазин падає сам, ліва одразу йде по новий, наприкінці — затримка затвора
    T = [(0, G0), (2, G0 + (0, 0, -3, 0, -1, 0)), (9, WS + (6, 6, -6, 2, 2, -6)), (14, WS + (0, 0, 4, 0, 0, 2)), (30, WS), (36, WS + (0, 0, 2, 0, 1, 0)), (45, WS + (-2, 2, 0, 0, 1, -3)), (50, WS + (0, 4, -4, 0, -2, -5)), (62, G0), (n, G0)]
    q = spring(track(T, n), 30, .60, imp=[imp(6, 20, 0, 40, 4, 6, 26), imp(33, 0, 0, 25, 0, 2, -3), imp(36.5, 6, 0, 175, 3, 17, -14), imp(44, -40, 0, 0, -6, 0, 12), imp(44.6, 0, 120, -30, 0, -12, 4), imp(60, -20, 0, 26, 2, 3, -5)]); G = gT0(q); Gm = mirF(G); fall = np.empty((n, 4, 4)); f0 = 7
    for i in range(n): tt = max(0, (i - f0) / FPS); fall[i] = Gm[min(i, f0 + 1)] @ iM(min(95, 260 * tt + 3000 * tt * tt)) if i <= f0 + 1 else None if False else np.eye(4)
    b0 = Gm[f0 + 1] @ iM(260 / FPS + 3000 / FPS ** 2); vz = -(Gm[f0 + 1][:3, 2]) * (260 + 6000 / FPS) + A(10, 40, 0)
    for i in range(f0 + 2, n): tt = (i - f0 - 1) / FPS; c0 = (b0 @ np.r_[MC, 1])[:3] + vz * tt + A(0, 0, -4900) * tt * tt; fall[i] = tf(euler(20 * tt, -90 * tt, 60 * tt) @ b0[:3, :3], c0 - euler(20 * tt, -90 * tt, 60 * tt) @ b0[:3, :3] @ MC)
    new = seg([(0, None, PCH), (17, None, PCH), (29, 'g', iM(112, (5, -5, 0), (4, -7, -6)), (30, 0, 0)), (31.5, 'g', iM(80, (0, 0, 0), (0, -1, 0))), (33, 'g', iM(76)), (36.5, 'g', iM(0), None, 1.6)], {'g': Gm}, n); mag = np.where((np.arange(n) < 17)[:, None, None], fall, new)
    WL = seg([(0, 'g', GW), (2, 'g', GW), (15, 'm', MW, (46, -20, -20)), (38, 'm', MW), (43.6, 'g', W['catch'], (22, 0, 4)), (45.6, 'g', W['catch']), (58, 'g', GW, (46, 0, -26))], {'g': Gm, 'm': new}, n); FL = fkeys([(0, GP_), (2, GP_), (15, MP, 20), (37, MP), (43, p['catch'], 6), (46, p['catch']), (59, GP_, 20)], n); FR_ = np.tile(grp, (n, 1)); pr = track([(0, 0), (3, 0), (6, 1), (9, 1), (12, 0), (n, 0)], n)[:, 0]; FR_[:, 3] += 6 * pr; FR_[:, 0] += 1.2 * pr
    std(Clip('reload_empty', n, ev=[('magout', 7), ('magin', 36), ('bolt', 44), ('grab', 58)]), G, mag=toR(mag), WL=WL, FL=FL, FR_=FR_, bolt=track([(0, 70), (44, 70), (45.5, 0), (n, 0)], n)[:, 0])
    import br3_hands_moves as MV; return MV.more(sys.modules[__name__], C, Q, std, sin)      # граната, лікування, двері, перелаз, парашут — окремий файл
def lens_xy(p, a=1.257, k=0.):   # точка (мм, простір лінзи) -> екран: x -1..1, z -.5625...5625; позаду лінзи — nan
    p = np.asarray(p, float); y = p[..., 1]; X, Zz = p[..., 0] / np.maximum(y, 1e-3), p[..., 2] / np.maximum(y, 1e-3); r = np.hypot(X, Zz) + 1e-9; s_ = np.minimum(r / a, 1.5)
    for _ in range(8): s_ = s_ - (a * s_ * (1 + k * s_ * s_) - r) / (a * (1 + 3 * k * s_ * s_))
    o = np.stack([s_ * X / r, s_ * Zz / r], -1); o[y < 12] = np.nan; return o
def check(C):   # числа по кожному руху: кути зап'ястків, швидкість кистей, занурення лівої в зброю, чи не видно обрізаного ліктя
    sm, sr = Sdf('gun', True), Sdf('gun', False); EL = {}
    for sd, pt in (('R', (1,)), ('L', (2,))): sk = Skin(pt); y = np.linalg.norm(sk.V, axis=1); EL[sd] = (sk, np.where(y > y.max() - 6)[0])
    for k, c in C.items():
        o = '%-13s %3d' % (k, c.n)
        for sd in 'RL':
            M = c.G['arm' + sd]; dv, ex, ro = c.chk[sd]; v = np.linalg.norm(np.diff(M[:, 2, :3, 3], axis=0), axis=1) * FPS / 1000; sk, ix = EL[sd]; q = lens_xy(sk.pose(M)[:, ix], *((.72, 0.) if 'aim' in k and k[:3] != 'aim' or k == 'aim_idle' else (1.257, 0.))); ins = np.nanmax(np.minimum(1 - np.abs(q[..., 0]), .5625 - np.abs(q[..., 1])), 1) if np.isfinite(q).any() else np.full(c.n, -1.); ins = np.nan_to_num(ins, nan=-1.); f = int(ins.argmax())
            o += ' | %s відх %d..%d згин %d..%d скрут %d..%d v%.1f %s' % (sd, dv.min(), dv.max(), ex.min(), ex.max(), ro.min(), ro.max(), v.max() if len(v) else 0, 'ЛІКОТЬ ВИДНО %.2f@%d' % (ins[f], f) if ins[f] > 0 else 'лікоть %.2f' % ins[f])
        if opt('tw') == k: print('кадр: скрут/відх/згин R | L'); [print(i, '%4d %4d %4d | %4d %4d %4d' % (*[c.chk['R'][q][i] for q in (2, 0, 1)], *[c.chk['L'][q][i] for q in (2, 0, 1)])) for i in range(0, c.n, int(opt('st', 2)))]
        V = SK.hand(c.G['armL'][:, 2:18]); Gi = inv(mirF(c.G['gun'])); d = np.array([sm((V[i] @ Gi[i, :3, :3].T) + Gi[i, :3, 3]).min() for i in range(c.n)]); o += ' | ліва в зброї %.1f@%d' % (-d.min(), d.argmin()); V = SK.hand(c.G['armR'][:, 2:18]); Gi = inv(c.G['gun']); d = np.array([sr((V[i] @ Gi[i, :3, :3].T) + Gi[i, :3, 3]).min() for i in range(c.n)]); o += ', права %.1f@%d' % (-d.min(), d.argmin()); print(o)
def st_clips():
    import pickle
    C = build(); check(C); pickle.dump({k: dict(n=c.n, loop=c.loop, ev=c.ev, F=c.F, G={a: b.astype(np.float32) for a, b in c.G.items()}) for k, c in C.items()}, open(P(opt('pkl', 'clips.pkl')), 'wb')); log('рухи:', len(C))
# ---------- перегляд ----------
def gun_mat(col=(.03, .031, .033), rough=.42):
    import bpy
    m = bpy.data.materials.get('gun')
    if m: return m
    m = bpy.data.materials.new('gun'); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; return m
def add_mesh(nm, V, T, U=None, N=None, mat=None):
    import bpy
    me = bpy.data.meshes.new(nm); me.from_pydata((np.asarray(V) * .001).tolist(), [], np.asarray(T).tolist()); me.update(); me.polygons.foreach_set('use_smooth', [True] * len(T))
    if U is not None: me.uv_layers.new(name='UV').data.foreach_set('uv', np.asarray(U, float).reshape(-1))
    if N is not None: me.normals_split_custom_set(np.asarray(N, float).reshape(-1, 3).tolist())
    o = bpy.data.objects.new(nm, me); bpy.context.collection.objects.link(o); mat and me.materials.append(mat); return o
def add_gun(parts=None, M={}):   # частини автомата; M — матриці руху частин (мм)
    for q in GP:
        V, T, U, N = gun_mesh(q); X = M.get(q, np.eye(4)); add_mesh('g_' + q, V @ X[:3, :3].T + X[:3, 3], T, U, N @ X[:3, :3].T, gun_mat())
class Low:   # уся ігрова сітка руки зі скінінгом: права — частини 0,1; ліва — 0,2,3 (дзеркально)
    def __init__(s, side): d = np.load(P('arms.npz')); s.m = side == 'L'; m = np.isin(d['G'], (0, 2, 3) if s.m else (0, 1)); s.sk = Skin((0, 2, 3) if s.m else (0, 1)); s.U, s.CN, s.TT = d['U'][m], d['CN'][m], d['T'][m]; s.B, s.W = d['B'], d['W']
    def mesh(s, M18, mat):   # M18 — у просторі правої руки (для лівої — дзеркальному)
        V = s.sk.pose(M18); K = (M18 @ RIX)[:, :3, :3]; b, w = s.B[s.TT], s.W[s.TT][..., None]; N = np.einsum('fkij,fkj->fki', K[b[..., 0]], s.CN) * w + np.einsum('fkij,fkj->fki', K[b[..., 1]], s.CN) * (1 - w); T, U = s.sk.T, s.U
        if s.m: V, N, T, U = V * A(-1, 1, 1), (N * A(-1, 1, 1))[:, ::-1], T[:, ::-1], U[:, ::-1]
        return add_mesh('arm' + ('L' if s.m else 'R'), V, T, U, unit(N), mat)
def m18(M16, fore):   # кисть + пальці -> з передпліччям, що йде за напрямом fore (для перегляду хвату)
    M = np.empty((NB, 4, 4)); M[2:18] = M16; W = M16[0]; Y = unit(fore); Zz = W[:3, 2]; Zz = unit(Zz - Y * (Y @ Zz)); R = np.stack([np.cross(Y, Zz), Y, Zz], 1); F = tf(R, W[:3, 3] - R @ (RM[2, :3, 3] - RM[0, :3, 3])); M[0] = F; M[1] = F @ LOC[1]; M[UP] = F; return M
def st_gripview():   # чотири боки хвату: --pose grip|trig|guard
    import bpy
    BH.clear(); zones(); g = np.load(P('grips.npz')); mat = BH.arm_mat(); add_gun(); po = opt('pose', 'grip')
    def full(x, W): return handW(W, fingers(x[6:]))
    Low('R').mesh(m18(full(g[po if po != 'guard' else 'grip'], g[(po if po != 'guard' else 'grip') + '_W']), FORE_R), mat); Low('L').mesh(m18(full(g['guard'], g['guard_W']), FORE_L), mat)
    V = {'grip': [((.42, -.02, -.02), (.0, -.05, -.08)), ((-.40, .0, -.05), (0, -.05, -.08)), ((.02, -.42, .08), (.01, -.04, -.08)), ((.10, .34, -.20), (0, -.04, -.08))], 'guard': [((-.42, .26, .02), (0, .26, -.02)), ((.40, .24, -.03), (0, .27, -.02)), ((-.10, .66, .06), (0, .27, -.02)), ((-.16, .02, .30), (0, .27, -.02))]}; V['trig'] = V['grip']
    for i, (l, t) in enumerate(V[po]): BH.VIEWS['_%d' % i] = (l, t, 'Y')
    BH.render_views(['_0', '_1', '_2', '_3'], ARGS[1], fov=34, res=(int(opt('r', 800)),) * 2, light=opt('light', 'studio'), samples=32)

if __name__ == '__main__':
    for st in (ARGS[0].split('+') if ARGS else []): globals()['st_' + st]()
    log('готово')
