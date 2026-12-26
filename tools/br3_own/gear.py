# gear.py — спорядження власного тіла з карт художника: вершини сідають на високу модель (work/maps.npz: місце й нормаль для кожного текселя), ребра діляться там, де справжня поверхня відходить, нахили перелічуються під нову форму
import sys, os, numpy as np, cv2
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'br3_own.py')
G = {}; exec(compile(open(SRC, encoding='utf8').read().split("if __name__ == '__main__':")[0].replace('__file__', repr(SRC)), 'own', 'exec'), G); globals().update({k: v for k, v in G.items() if not k.startswith('__')})
MN = ['jacket', 'trousers', 'vest', 'pouch', 'web', 'helm', 'bag', 'scarf', 'knit', 'glove', 'boot', 'rubber', 'lace', 'pad', 'foam', 'poly', 'metal', 'mag', 'shell', 'lens', 'velcro', 'skin']
def near(cov):
    """для кожного текселя — найближчий покритий"""
    _, lb = cv2.distanceTransformWithLabels((~cov).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL); y, x = np.nonzero(cov); t = np.zeros((lb.max() + 1, 2), np.int64); t[lb[y, x]] = np.stack([y, x], 1); r = t[lb]; return r[..., 0], r[..., 1]
def samp(A, uv):
    x, y = uv[:, 0] * N - .5, uv[:, 1] * N - .5; xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = (x - xi)[:, None], (y - yi)[:, None]; c = lambda v: np.clip(v, 0, N - 1); return (A[c(yi), c(xi)] * (1 - fx) + A[c(yi), c(xi + 1)] * fx) * (1 - fy) + (A[c(yi + 1), c(xi)] * (1 - fx) + A[c(yi + 1), c(xi + 1)] * fx) * fy
def frames(P, U, t):
    """осі грані: вздовж u, вздовж v, нормаль — одиничні; і довжина u та v у метрах на одиницю розгортки"""
    a, b = P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]; s, r = U[t[:, 1]] - U[t[:, 0]], U[t[:, 2]] - U[t[:, 0]]; d = s[:, 0] * r[:, 1] - s[:, 1] * r[:, 0]; d = np.where(np.abs(d) < 1e-14, 1e-14, d)[:, None]; Pu = (a * r[:, 1:] - b * s[:, 1:]) / d; Pv = (b * s[:, :1] - a * r[:, :1]) / d; n = nz(np.cross(a, b)); return Pu, Pv, n
def locate(uv, U, t):
    """трикутник розгортки, у якому лежить точка (або найближчий), і її ваги"""
    A, B, C_ = U[t[:, 0]], U[t[:, 1]], U[t[:, 2]]; s, r = B - A, C_ - A; d = s[:, 0] * r[:, 1] - s[:, 1] * r[:, 0]; d = np.where(np.abs(d) < 1e-14, 1e-14, d); q = uv[:, None] - A[None]; w1 = (q[..., 0] * r[None, :, 1] - q[..., 1] * r[None, :, 0]) / d; w2 = (s[None, :, 0] * q[..., 1] - s[None, :, 1] * q[..., 0]) / d; W_ = np.stack([1 - w1 - w2, w1, w2], -1); k = W_.min(-1).argmax(1); return k, W_[np.arange(len(uv)), k]
class Hi:
    def __init__(s, g, gear, soft=1.6):
        d = np.load(ART + '/work/maps.npz'); cov = d['cov']; ax = lambda a: np.stack([-a[..., 0], a[..., 2], a[..., 1]], -1); iy, ix = near(cov); s.mid = d['mid'][iy, ix]; s.cov = cov
        s.pos = ax(d['pos'].astype(np.float32)); s.wn = nz(ax(d['wn'].astype(np.float32) * 2 - 1))[iy, ix]; w = cov.astype(np.float32)
        s.low = cv2.GaussianBlur(np.where(cov[..., None], s.pos, 0), (0, 0), soft) / np.maximum(cv2.GaussianBlur(w, (0, 0), soft), 1e-3)[..., None]; j = np.linalg.norm(s.low - s.pos, axis=-1) > .003; s.low[j] = s.pos[j]; s.low = s.low[iy, ix]; s.pos = s.pos[iy, ix]      # геометрії — трохи згладжене місце: рельєф строп лишається карті нахилів
        s.P, s.U = g['P'].copy(), g['U'].copy(); s.t = {c: g['I'][g['C'][g['I'][:, 0]] == c] for c in np.unique(g['C'])}; s.F = {c: frames(s.P, s.U, t) for c, t in s.t.items()}; s.src = {}; s.rep = []
        for q in islands(g):
            E = []
            for c in q['c']: k = np.unique(s.t[c]); uv = np.concatenate([s.U[k], s.U[s.t[c]].mean(1)]); P = np.concatenate([s.P[k], s.P[s.t[c]].mean(1)]); e = np.linalg.norm(samp(s.pos, uv) - P, axis=1); E.append((np.median(e), np.percentile(e, 90)))
            b = int(np.argmin([e[0] for e in E])); m = np.bincount(s.mid[np.clip((s.U[s.t[q['c'][b]]].mean(1)[:, 1] * N).astype(int), 0, N - 1), np.clip((s.U[s.t[q['c'][b]]].mean(1)[:, 0] * N).astype(int), 0, N - 1)]).argmax(); good = E[b][0] < .005 and E[b][1] < .016
            for c in q['c']:
                k = s.t[c][0, 0]; use = good and gear[k]; s.rep.append((c, len(s.t[c]), int(g['M'][k, 1]), int(g['B'][k, 3]), MN[m], E[b][0] * 1000, E[b][1] * 1000, q['c'][b], use, s.P[s.t[c]].mean((0, 1)).round(3).tolist()))
                if use: s.src[c] = q['c'][b]
    def at(s, uv, C, hint=None, low=True):
        """місце справжньої поверхні для точок розгортки; hint — куди зсунути точку, щоб узяти грань свого боку ребра. NaN — нема"""
        q = samp(s.low if low else s.pos, uv); r = np.full_like(q, np.nan); h = uv if hint is None else uv + (hint - uv) * .02
        for c in np.unique(C):
            if c not in s.src: continue
            k = np.where(C == c)[0]; o = s.src[c]
            if o == c: r[k] = q[k]; continue
            i, w = locate(h[k], s.U, s.t[o]); t = s.t[o][i]; Ps = (s.P[t] * bary(uv[k], s.U[t])[..., None]).sum(1); Fs = [f[i] for f in s.F[o]]; j, _ = locate(h[k], s.U, s.t[c]); t = s.t[c][j]; Pt = (s.P[t] * bary(uv[k], s.U[t])[..., None]).sum(1); Ft = [f[j] for f in s.F[c]]; d = q[k] - Ps; r[k] = Pt + sum((d * nz(a)).sum(1)[:, None] * nz(b) for a, b in zip(Fs, Ft))
        return r
def bary(uv, T):
    s, r = T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; d = s[:, 0] * r[:, 1] - s[:, 1] * r[:, 0]; d = np.where(np.abs(d) < 1e-14, 1e-14, d); q = uv - T[:, 0]; a = (q[:, 0] * r[:, 1] - q[:, 1] * r[:, 0]) / d; b = (s[:, 0] * q[:, 1] - s[:, 1] * q[:, 0]) / d; return np.stack([1 - a - b, a, b], 1)
if __name__ == '__main__':
    g = base(); mt = g['M'][:, 1]; gear = np.isin(mt, [6, 9, 10]); h = Hi(g, gear)
    for r in h.rep:
        if r[2] in (6, 9, 10): print('острів %5d тр %4d слот %2d маска %d %-7s мед %.1f мм 90%% %.1f мм джерело %5d %s %s' % r)
