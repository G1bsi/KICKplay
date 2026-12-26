# tex.py <геометрія.npz> <ім'я> [--full] — другий крок власного тіла v2: лишити видиме, розкласти на рівні панелі, порахувати затінення, пофарбувати; пише <ім'я>.npz, <ім'я>.bin, <ім'я>_c.raw, <ім'я>_n.raw і webp
import subprocess, glob
from geo import *
from PIL import Image
W = H = 1024; MRG = 3; TM = 1.24e-3      # м на тексель карт художника
HERE = os.getcwd().replace('\\', '/') + '/'; TD = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/') + '/'
def noise(P, sc, seed=0, oc=3):
    rng = np.random.RandomState(1000 + seed); tb = (rng.rand(4096) * 2 - 1).astype(np.float32); Q = P * np.asarray(sc, np.float32); R = 0; amp = 1; tot = 0
    for o in range(oc):
        i = np.floor(Q).astype(np.int64); f = (Q - i).astype(np.float32); f = f * f * f * (f * (f * 6 - 15) + 10); r = 0
        for a in (0, 1):
            for b in (0, 1):
                for c in (0, 1): h = ((i[..., 0] + a) * 73856093 ^ (i[..., 1] + b) * 19349663 ^ (i[..., 2] + c) * 83492791 ^ (o * 7919 + seed * 104729)) & 4095; r = r + tb[h] * (f[..., 0] if a else 1 - f[..., 0]) * (f[..., 1] if b else 1 - f[..., 1]) * (f[..., 2] if c else 1 - f[..., 2])
        R = R + r * amp; tot += amp; amp *= .5; Q = Q * 2.03 + 17.3
    return R / tot * 1.6
# ── що видно ──
def visible(g, name):
    c = g['P'][g['I']].mean(1).astype(np.float32); n = len(c); dn, px, bk = np.zeros(n), np.zeros(n), np.zeros(n)
    for f in glob.glob(HERE + 'v_%s_*.f32' % name):
        D = np.fromfile(f, np.float32).reshape(-1, 7); j = np.empty(len(D), int)
        for i in range(0, len(D), 1500): j[i:i + 1500] = ((D[i:i + 1500, None, :3] - c[None]) ** 2).sum(2).argmin(1)
        np.maximum.at(dn, j, D[:, 3]); np.add.at(px, j, D[:, 4]); np.add.at(bk, j, D[:, 6])
    return dn, px, bk
def grow(g, keep, rings):
    w = np.unique(np.round(g['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1)[g['I']]
    for _ in range(rings): v = np.zeros(w.max() + 1, bool); v[w[keep]] = True; keep = keep | v[w].any(1)
    return keep
def cloth_charts(g, keep):
    """викрійка тканини лишається стара; дзеркальні деталі ділять місце, розрізані відбором шматки — окремі панелі → список (трикутники, x0, y0) у текселях карт художника"""
    t = np.where(g['kind'] == 0)[0]; gg = dict(C=g['C'], U=g['U']); ids = np.unique(g['C'][g['I'][t, 0]]); G = [q for q in islands(dict(C=np.where(np.isin(g['C'], ids), g['C'], -7), U=g['U'])) if q['c'][0] != -7]; out = []
    tc = g['C'][g['I'][:, 0]]
    for q in G:
        T = t[np.isin(tc[t], q['c'])]
        if not keep[T].any(): continue
        x0, y0 = int(q['b'][0] * N) - 4, int(q['b'][1] * N) - 4; w, h = int(q['b'][2] * N) + 5 - x0, int(q['b'][3] * N) + 5 - y0; m = np.zeros((h, w), np.uint8)
        for k in T[keep[T]]: cv2.fillConvexPoly(m, np.round((g['U'][g['I'][k]] * N - [x0, y0]) * 16).astype(np.int32), 1, shift=4)
        c = g['U'][g['I'][T]].mean(1) * N - [x0, y0]; keep[T] |= m[np.clip(c[:, 1].astype(int), 0, h - 1), np.clip(c[:, 0].astype(int), 0, w - 1)] > 0; _, lb = cv2.connectedComponents(cv2.dilate(m, np.ones((3, 3), np.uint8))); K = T[keep[T]]; l = lb[np.clip((g['U'][g['I'][K]].mean(1)[:, 1] * N - y0).astype(int), 0, h - 1), np.clip((g['U'][g['I'][K]].mean(1)[:, 0] * N - x0).astype(int), 0, w - 1)]
        for v in np.unique(l): out.append(K[l == v])
    return out
def gear_charts(g, keep, lim=.62):
    """панелі спорядження: від найбільшої грані розростаємось, доки нормаль не відійде від середньої більш як на ~50°; розгортка — проєкція на середню площину, м"""
    P, I = g['P'], g['I']; w = np.unique(np.round(P * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); ar = np.linalg.norm(f, axis=1); keep &= (g['kind'] == 0) | (ar > 2e-9); t = np.where((g['kind'] > 0) & keep)[0]; f = f / np.maximum(ar, 1e-12)[:, None]; ed = {}
    for k in t.tolist():
        a = w[I[k]]
        for i in range(3): ed.setdefault((min(a[i], a[(i + 1) % 3]), max(a[i], a[(i + 1) % 3])), []).append(k)
    nb = {k: [] for k in t.tolist()}
    pm = g['part'][I[:, 0]] * 100 + g['B'][I[:, 0], 3]      # деталь і маска: два рюкзаки мають однакові лямки на одному місці
    for e, L in ed.items():
        for x in range(len(L)):
            for y in range(x + 1, len(L)):
                p, q = L[x], L[y]
                if pm[p] == pm[q] and p != q and (len(L) == 2 or f[p] @ f[q] > .3 or g['C'][I[p, 0]] == g['C'][I[q, 0]] >= 0): nb[p].append(q); nb[q].append(p)
    import heapq; free = set(t.tolist()); order = t[np.argsort(-ar[t])].tolist(); out = []
    # спершу — середня нормаль околиці: зерно не має бути випадковою фаскою
    sm_ = f.copy()
    for _ in range(4): q = sm_ * ar[:, None]; q2 = q.copy(); [q2.__setitem__(k, q[k] + sum(q[j] for j in nb[k])) for k in nb]; sm_ = nz(q2)
    for s in order:
        if s not in free: continue
        A = sm_[s].copy(); S = f[s] * ar[s]; hp = [(0., s)]; ch = []; free.discard(s); inq = {s}
        while hp:
            _, k = heapq.heappop(hp)
            if f[k] @ nz(A + nz(S)) < lim and ch: free.add(k); continue
            ch.append(k); S = S + f[k] * ar[k]
            for j in nb[k]:
                if j in free and j not in inq: free.discard(j); inq.add(j); heapq.heappush(hp, (1 - f[j] @ A, j))
        out.append((np.array(ch), nz(S)))
    # дрібні панелі приєднуємо до сусідньої, якщо кут дозволяє: що менша, то вільніше
    lab = np.full(len(I), -1); [lab.__setitem__(c, i) for i, (c, _) in enumerate(out)]; A2 = {i: ar[c].sum() / 2 for i, (c, _) in enumerate(out)}
    for rnd in range(6):
        ch = 0
        for i in sorted(A2, key=A2.get):
            c, m = out[i]
            if not len(c) or A2[i] > 6e-4: continue
            cand = {}
            for k in c.tolist():
                for j in nb[k]:
                    if lab[j] != i and lab[j] >= 0: cand[lab[j]] = cand.get(lab[j], 0) + np.linalg.norm(P[I[k]] - P[I[k]].mean(0), axis=1).max()
            lo = -2 if A2[i] < 6e-6 else .05 if A2[i] < 2e-5 else .22 if A2[i] < 6e-5 else .34 if A2[i] < 2e-4 else .5
            for j in sorted(cand, key=lambda j: -cand[j]):
                n = nz(out[j][1] * A2[j] + m * A2[i])
                if lo < -1 or (f[c] @ n).min() > lo and (f[out[j][0]] @ n).min() > lo: out[j] = (np.concatenate([out[j][0], c]), n); A2[j] += A2[i]; lab[c] = j; out[i] = (np.zeros(0, int), m); A2[i] = 9; ch += 1; break
        if not ch: break
    return [(c, m) for c, m in out if len(c)]
def flat2(P, tri, n):
    """проєкція панелі на площину з нормаллю n, повернута вздовж найменшого прямокутника; x праворуч, y вниз (на вигляд іззовні не дзеркальна)"""
    up = np.array([0, 1., 0]) if abs(n[1]) < .8 else np.array([0, 0, 1.]); x = nz(np.cross(up, n)); y = -np.cross(n, x); q = np.stack([P[tri].reshape(-1, 3) @ x, P[tri].reshape(-1, 3) @ y], 1); (_, _), (_, _), an = cv2.minAreaRect((q * 1000).astype(np.float32)); an = np.radians(((an + 45) % 90) - 45); c, s = np.cos(an), np.sin(an); R = np.array([[c, s], [-s, c]]); return (q @ R.T).reshape(-1, 3, 2), np.stack([x * c + y * s, -x * s + y * c])
# ── пакування: кожна панель — свої тексель на метр ──
def pack2(ch, s, cell=4):
    hh, ww = H // cell, W // cell; occ = np.ones((hh * 2, ww * 2), np.float32); occ[:hh, :ww] = 0
    for q in ch: q['k'] = q['D'] * s; q['sz'] = np.ptp(q['uv'].reshape(-1, 2), axis=0) * q['k']
    for q in sorted(ch, key=lambda q: -(q['sz'][0] + 2 * MRG) * (q['sz'][1] + 2 * MRG) - 40 * q['sz'].max()):
        lo = q['uv'].reshape(-1, 2).min(0); cw, chh = (int(np.ceil((v + 2 * MRG + 1) / cell)) for v in q['sz']); m = np.zeros((chh * cell, cw * cell), np.uint8)
        for p in np.round(((q['uv'] - lo) * q['k'] + MRG) * 16).astype(np.int32): cv2.fillConvexPoly(m, p, 1, shift=4)
        m = cv2.dilate(m, np.ones((2 * MRG + 1,) * 2, np.uint8)); m = (cv2.resize(m.astype(np.float32), (cw, chh), interpolation=cv2.INTER_AREA) > 0).astype(np.float32); ok = np.argwhere(cv2.filter2D(occ, cv2.CV_32F, m, anchor=(0, 0), borderType=cv2.BORDER_REPLICATE)[:hh, :ww] < .5)
        if not len(ok): return 0
        o = ok[0]; occ[o[0]:o[0] + chh, o[1]:o[1] + cw] += m; q['o'] = np.array([o[1] * cell + MRG, o[0] * cell + MRG]) - lo * q['k']
    return occ[:hh, :ww].mean()
# ── друга нормаль: з карти художника для кожного боку ──
def nat(H_, uv, C, hint):
    r = np.zeros((len(uv), 3)); q = samp(H_.wn, uv); h = uv + (hint - uv) * .02
    for c in np.unique(C):
        k = np.where(C == c)[0]
        if c not in H_.src: r[k] = np.nan; continue
        o = H_.src[c]
        if o == c: r[k] = q[k]; continue
        for z in range(0, len(k), 20000): kk = k[z:z + 20000]; i, _ = locate(h[kk], H_.U, H_.t[o]); j, _ = locate(h[kk], H_.U, H_.t[c]); r[kk] = sum((q[kk] * nz(a[i])).sum(1)[:, None] * nz(b[j]) for a, b in zip(H_.F[o], H_.F[c]))
    return nz(r)
def crease(P, I, lim=.82):
    """нормаль кожного кута кожної грані: середня лише з тими сусідами, що повернуті так само (гострі ребра лишаються гострими)"""
    w = np.unique(np.round(P * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1)[I]; f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); a = np.linalg.norm(f, axis=1); f = f / np.maximum(a, 1e-12)[:, None]; at = {}
    for k in range(len(I)):
        for i in range(3): at.setdefault(w[k, i], []).append(k)
    r = np.zeros((len(I), 3, 3))
    for k in range(len(I)):
        for i in range(3): L = np.array(at[w[k, i]]); d = f[L] @ f[k]; r[k, i] = (f[L] * (a[L] * (d > lim))[:, None]).sum(0)
    return nz(r)
