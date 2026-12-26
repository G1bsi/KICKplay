# br3_soldier_export.py — рівні деталізації, ваги кісток і файли гри для бійця br3.
# Підключається з br3_soldier.py (exec). Етапи: lods (LOD1–3 + ваги → work/lods.npz) → bin (public/br3/data/soldier.bin, soldier-lite.bin) → vlow (знімок низьких моделей із запеченими картами)
#   Осі гри: (−x, z, y). Вершина 24 Б — SPEC 11.4. Маски: 0 завжди, 1–3 шолом, 4 без шолома, 5–7 бронежилет (накопичувально), 8–9 рюкзак.
import struct, bmesh
SLOT = dict(jacket=1, trousers=2, vest=6, pouch=9, web=9, helm=5, bag=7, scarf=0, knit=0, glove=3, boot=4, rubber=10, lace=4, pad=10, foam=10, poly=10, metal=10, mag=10, shell=10, lens=8, velcro=6, skin=11)
SLOTP = dict(h1=5, scarf=7, mask=7)
MASKS = {0: (0,), 1: (0,), 2: (0,), 3: (1,), 4: (2,), 5: (3,), 6: (5,), 7: (6,), 8: (7,), 9: (8,), 10: (9,), 11: (4,), 12: (1, 2, 3)}
def rulew(rule, P):
    """ваги кісток за правилом деталі"""
    W = np.zeros((len(P), len(BONES))); z = P[:, 2]; s3 = sst(J['neck'][2] - .012, J['neck'][2] + .05, z); s4 = sst(J['head'][2] - .025, J['head'][2] + .03, z + .25 * P[:, 1])
    if rule in ('chest', 'hips', 'head'): W[:, BI[rule]] = 1
    elif rule == 'headN': W[:, BI['head']] = s3 * s4; W[:, BI['neck']] = s3 * (1 - s4); W[:, BI['chest']] = 1 - s3
    elif rule == 'neckS': W[:, BI['neck']] = s3; W[:, BI['chest']] = 1 - s3
    elif rule == 'neckF': W[:, BI['head']] = .6; W[:, BI['neck']] = .4
    elif rule[:4] == 'knee': W[:, BI['thigh' + rule[4]]] = .42; W[:, BI['shin' + rule[4]]] = .58
    elif rule == 'jacketS':
        W = np.where((P[:, 0] > 0)[:, None], skinw(P, 'armR'), skinw(P, 'armL'))
        for s in 'RL': h, f = BI['hand' + s], BI['fore' + s]; q = W[:, h] + W[:, BI['fing' + s]]; W[:, f] += q; W[:, h] = 0; W[:, BI['fing' + s]] = 0          # край рукава — лише на передпліччі: уже 28 % ваги кисті сплющували кільце з 37 до 24 мм і нахиляли на 2 см, один кут стирчав
    elif rule[:4] == 'hand': W = skinw(P, 'arm' + rule[-1]); h, f = BI[rule], BI['fing' + rule[-1]]; q = W[:, h] + W[:, f]; w = gwf(P, rule[-1]); W[:, h], W[:, f] = q * (1 - w), q * w; s_ = rule[-1]; E_, H_ = J['fore' + s_], J['hand' + s_]; k = sst(.004, .032, (H_ - P) @ nrm(H_ - E_))[:, None]; g_ = np.zeros_like(W); g_[:, BI['fore' + s_]] = 1; W = W * (1 - k) + g_ * k          # великий палець і вся права кисть — без кістки fing; манжета рукавиці переходить на передпліччя, щоб не вилазила крізь рукав
    elif rule[:3] == 'arm': W = skinw(P, 'arm' + rule[-1])
    else: W = skinw(P, 'trunk')
    return W
def top2(W):
    o = np.argsort(-W, 1)[:, :2]; r = np.arange(len(W)); a, b = o[:, 0], o[:, 1]; wa, wb = W[r, a], W[r, b]; b = np.where(wb > .004, b, a); w = wa / np.maximum(1e-9, wa + np.where(wb > .004, wb, 0)); return a, b, w
# скільки трикутників лишити на кожному рівні: (частка, найменший розмір деталі в м, мінімум)
LODK = [dict(k=1., size=0, mn=10, imp=dict(b2=.86)), dict(k=.345, size=.045, mn=10, imp=dict(jacket=.95, sleeves=1.05, trousers=1.0, glove_R=.55, glove_L=.55, boot_R=.75, boot_L=.75, head=.75, scarf=.6, headset=.8)), dict(k=.0925, size=.085, mn=6, imp=dict(sleeves=1.35, trousers=1.35, jacket=.85, glove_R=.40, glove_L=.40, boot_R=.65, boot_L=.65, head=.65, scarf=.40, h1=.75, h2=.75, h3=.70, b1=1.0, b2=.95, cap=.9)), dict(k=.0135, size=.17, mn=4, imp=dict(sleeves=2.7, trousers=2.7, jacket=1.7, glove_R=.4, glove_L=.4, boot_R=.85, boot_L=.85, head=1.1, h1=1.1, h2=1.0, h3=.9, b1=.9, b2=.7))]
def pickn(p, inv, K, P, F, U):
    """кути спрощеної сітки → номери кутів LOD0 (те саме місце й UV; з кількох — нормаль, найближча до нової грані): рівні ділять вершини"""
    from collections import defaultdict
    H = defaultdict(list); f0 = inv[p['F'].ravel()]; [H[v].append(i) for i, v in enumerate(f0.tolist())]; look = {r.tobytes(): i for i, r in enumerate(K)}; u0 = p['U'].reshape(-1, 2); n0 = p['N'].reshape(-1, 3); fn = nrm2(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])); vi = [look[r.tobytes()] for r in P]; ci = np.zeros(F.size, int); u = U.reshape(-1, 2)
    for i, v in enumerate(F.ravel().tolist()): c = np.array(H[vi[v]]); d = np.abs(u0[c] - u[i]).max(1); c = c[d < d.min() + 1e-6]; ci[i] = c[int(np.argmax(n0[c] @ fn[i // 3]))]
    return ci
def hullp(p, n, side=0):
    """опукла оболонка деталі з ~n опорних точок — для найдальшого рівня, де спрощувач застрягає на швах розгортки. Кожна грань — один тексель, узятий там, де поверхня дивиться туди ж"""
    k = np.arange(n) + .5; f, z = np.pi * (1 + 5 ** .5) * k, 1 - 2 * k / n; D = np.stack([np.cos(f) * np.sqrt(1 - z * z), np.sin(f) * np.sqrt(1 - z * z), z], 1); P = p['P']; us = np.unique(p['F']); us = us[P[us, 0] * side >= 0] if side else us; us = us[np.unique((P[us] @ D.T).argmax(0))]
    bm = bmesh.new(); vs = [bm.verts.new(P[i]) for i in us]; [v.normal_update() for v in vs]; bm.verts.index_update(); r = bmesh.ops.convex_hull(bm, input=vs); bmesh.ops.triangulate(bm, faces=bm.faces[:]); F = np.array([[us[v.index] for v in q.verts] for q in bm.faces]); bm.free(); a = P[F]; c = P[us].mean(0); fn = nrm2(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0])); m = (fn * (a.mean(1) - c)).sum(1) < 0; F[m] = F[m][:, ::-1]; fn[m] *= -1
    f0 = p['F']; g = P[f0].mean(1); n0 = nrm2(p['N'].mean(1)); U = np.zeros((len(F), 3, 2)); G = P[F].mean(1)
    for i in range(len(F)): j = np.argmin(np.linalg.norm(g - G[i], axis=1) - .10 * (n0 @ fn[i])); U[i] = p['U'][j].mean(0)
    return F, U, nrm2(nrm2(P[F] - c) + .8 * fn[:, None])
HULL = {3: dict(boot_R=7, boot_L=7, glove_R=6, glove_L=6, head=9, mask=8, cap=10, h1=10, h2=10, h3=10, h3_r=9, b1=8, b2=9), 2: dict(headset=8, h1=15, h2=16, h3=15)}          # шоломи й на третьому рівні — купол: спрощувач лишав від них пласку «стільницю»
def st_lods():
    R = loadlo('lon')
    for p in R:
        h = LIFT.get(p['name'].split('_')[0])
        if h: a = p['P'][p['F']]; n = np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]); c = p['P'].mean(0); o = nrm((c - V(0, 0, 0)) * V(1, 1, 0) - V(np.sign(c[0]) * (.095 if c[2] < 1 else .20), 0, 0)); vn = np.zeros_like(p['P']); [np.add.at(vn, p['F'][:, k], n) for k in range(3)]; vn = nrm2(vn); m = n.sum(0); p['P'] = p['P'] + (vn * .5 + nrm(vn[(vn @ o) > .5].mean(0) if ((vn @ o) > .5).any() else o) * .5) * h
    nm = {p['name']: p for p in R}; out = []; W0 = {p['name']: rulew('neckS' if p['name'] == 'scarf' else p['rule'], p['P']) for p in R}
    # куртка й рукави — дві деталі з одним швом: біля пройми тулуб бере ваги рукава, тож шов не розходиться
    a, b = nm['jacket'], nm['sleeves']; seam = np.intersect1d(a['F'], b['F']); assert np.allclose(a['P'], b['P']); P = a['P']; q = np.ones(len(P)) * 9
    for i in seam: q = np.minimum(q, np.linalg.norm(P - P[i], axis=1) + 9 * (P[:, 0] * P[i, 0] < 0))
    k = (1 - sst(0, .10, q))[:, None]; W0['jacket'] = W0['jacket'] * (1 - k) + rulew('jacketS', P) * k; log('вершин шва пройми', len(seam))
    # пахви й пах: сусідні вершини стрибали між парами кісток, і грань тягнулась ушестеро — там ваги згладжено вздовж поверхні
    for ns, C_, r_, it in ((('jacket', 'sleeves'), [J['armR'] + V(0, 0, -.13), J['armL'] + V(0, 0, -.13)], (.05, .17), 26), (('trousers',), [V(0, 0, .84)], (.05, .15), 20)):
        P_ = nm[ns[0]]['P']; K, inv = np.unique(P_.round(6), axis=0, return_inverse=True); inv = inv.ravel(); Fa = np.concatenate([inv[nm[n]['F']] for n in ns]); W = np.zeros((len(K), W0[ns[0]].shape[1]))
        for n in ns[::-1]: u = np.unique(nm[n]['F']); W[inv[u]] = W0[n][u]
        e = np.unique(np.sort(np.concatenate([Fa[:, [0, 1]], Fa[:, [1, 2]], Fa[:, [2, 0]]]), 1), axis=0); e = np.concatenate([e, e[:, ::-1]]); dg = np.maximum(np.bincount(e[:, 0], minlength=len(K)), 1)[:, None]; m = (1 - sst(*r_, np.min([np.linalg.norm(K - c, axis=1) for c in C_], 0)))[:, None]
        for _ in range(it): a_ = np.zeros_like(W); np.add.at(a_, e[:, 0], W[e[:, 1]]); W = W * (1 - .6 * m) + a_ / dg * .6 * m
        for n in ns: u = np.unique(nm[n]['F']); W0[n] = W0[n].copy(); W0[n][u] = W[inv[u]]
    # край рукава відступає на 2 см перед суглоб (під ним 5 см манжети рукавиці) і лишається рівним кільцем
    key = lambda q: tuple(np.round(q, 5)); cn = {}
    for n in ('jacket', 'sleeves'):
        for tri in P[nm[n]['F']]:
            for c in range(3): e = tuple(sorted((key(tri[c]), key(tri[(c + 1) % 3])))); cn[e] = cn.get(e, 0) + 1
    rim = {q for e, c in cn.items() if c == 1 for q in e}; isr = np.array([key(q) in rim for q in P]); P1 = P.copy()
    for s in 'RL':
        E_, H_ = J['fore' + s], J['hand' + s]; ax = nrm(H_ - E_); Lf = np.linalg.norm(H_ - E_); t = (P - E_) @ ax; v_ = P - E_ - t[:, None] * ax; r = np.linalg.norm(v_, axis=1); side = P[:, 0] * E_[0] > 0; ring = isr & side & (r < .085) & (t > Lf - .09); te = Lf - .020
        near = side & (r < .085) & (t > Lf - .09) & ~ring; t2 = np.where(ring, te, np.where(near, np.minimum(t, te - .012), t)); r2 = np.where(ring, np.clip(r, .0350, .0385), np.where(near & (t > te - .012), np.clip(r, .0350, .0420), r)); m = ring | near; P1[m] = E_ + t2[m][:, None] * ax + v_[m] * (r2[m] / np.maximum(r[m], 1e-6))[:, None]
        log('край рукава', s, 'вершин', len({key(q) for q in P[ring]}), 'розкид мм', round(np.ptp(t[ring]) * 1000, 1), '→ 0, радіус', np.round(np.sort(r[ring])[[0, -1]] * 1000, 1))
    for n in ('jacket', 'sleeves'): nm[n]['P'] = P1.copy()
    for lv in range(4):
        S = []
        for p in R:
            P, F, U, N = p['P'], p['F'], p['U'], p['N']; q = LODK[lv]
            BL = p['name'].startswith(('belt', 'kstrap'))
            if lv and BL:                                                                        # ремінь і стрічки на грубих рівнях — лише зовнішня стрічка: спрощувач натягав на неї темні торці
                if lv > (2 if p['name'] == 'belt' else 1): continue
                a_ = P[F]; n_ = nrm2(np.cross(a_[:, 1] - a_[:, 0], a_[:, 2] - a_[:, 0])); c_ = a_.mean(1) - P.mean(0); ax_ = np.linalg.eigh(np.cov((P - P.mean(0)).T))[1][:, 0]; k = (np.abs(n_ @ ax_) < .6) & ((n_ * c_).sum(1) > 0); F, U, N = F[k], U.reshape(-1, 3, 2)[k], N.reshape(-1, 3, 3)[k]
            elif p['name'] in HULL.get(lv, {}):
                n_ = HULL[lv][p['name']]; R_ = [hullp(p, n_, 1), hullp(p, n_, -1)] if p['name'] == 'headset' else [hullp(p, n_)]; F, U, N = (np.concatenate([r[i] for r in R_]) for i in range(3))
            elif lv or p['name'] == 'b2':                                                         # великий рюкзак трохи легший і зблизька: інакше повний набір понад 12 000
                if (lv > 1 and p['name'] in ('h1_r', 'h2_r')) or (lv > 2 and p['name'] in ('b2_roll', 'h3_neck')): continue
                ext = np.sort(np.ptp(P, axis=0))[1]
                if ext < q['size'] or (lv > 1 and p['name'] in ('lens', 'frame', 'h_strap', 'v1_handle', 'v2_ant', 'h3_visor', 'v1_admin')) or (lv > 2 and p['name'] in ('scarf', 'headset')): continue
                t = max(q['mn'], int(round(len(F) * q['k'] * q['imp'].get(p['name'], (.8 if lv != 2 else .62) if len(F) > 60 else 1.3))))
                if t < len(F):
                    w = 1 + 1.4 * np.exp(-(np.min([np.linalg.norm(P - J[k + s], axis=1) for k in ('fore', 'shin') for s in 'RL'], 0) / .10) ** 2) if p['name'] in ('jacket', 'sleeves', 'trousers') else np.ones(len(P)); K, inv = np.unique(P.round(6), axis=0, return_inverse=True); inv = inv.ravel(); ww = np.ones(len(K)); ww[inv] = w; P2, F2, U2, _ = qem(K, inv[F], t, U, None, ww.astype(np.float32), (4., 1.2, .15)[max(lv - 1, 0)], tag='l%d' % lv, ends=1); ci = pickn(p, inv, K, P2, F2, U2); F = p['F'].ravel()[ci].reshape(-1, 3); U = p['U'].reshape(-1, 2)[ci].reshape(-1, 3, 2); N = p['N'].reshape(-1, 3)[ci].reshape(-1, 3, 3)
            if lv and BL:                                                                        # тканина під ременем на грубих рівнях гострішає — ремінь трохи далі від тіла
                P = P.copy(); a_ = P[F]; n_ = np.cross(a_[:, 1] - a_[:, 0], a_[:, 2] - a_[:, 0]); vn = np.zeros_like(P); [np.add.at(vn, F[:, k], n_) for k in range(3)]; us = np.unique(F); P[us] += nrm2(vn[us]) * (.0030, .0055)[lv - 1]
            if lv:                                                                               # спрощувач інколи перегортає грань: вивертаємо її назад, а нормалі кутів тримаємо з її боку — інакше дірка або чорна пляма
                F = F.copy(); U = U.reshape(-1, 3, 2).copy(); N = N.reshape(-1, 3, 3).copy(); a_ = P[F]; fn = nrm2(np.cross(a_[:, 1] - a_[:, 0], a_[:, 2] - a_[:, 0])); d_ = (fn * nrm2(N.mean(1))).sum(1); m = d_ < -.35; F[m] = F[m][:, ::-1]; U[m] = U[m][:, ::-1]; N[m] = N[m][:, ::-1]; fn[m] *= -1; c_ = (N * fn[:, None]).sum(2); N = np.where(((d_ < .02) & ~m)[:, None, None], nrm2(N + fn[:, None] * np.maximum(.10 - c_, 0)[..., None]), N)          # лише справді перегорнуті грані: кожна окрема нормаль — нова вершина у файлі
            S.append(dict(name=p['name'], P=P, F=F, U=U, N=N, W=W0[p['name']], slot=SLOTP.get(p['name'], SLOT[p['mat']]), grp=p['grp']))
        c = {}; [c.__setitem__(p['grp'], c.get(p['grp'], 0) + len(p['F'])) for p in S]; g = lambda *a: sum(c.get(x, 0) for x in a); log('рівень', lv, 'усього', sum(c.values()), '| голий', g(0, 1, 2), 'повний 2/2/1', g(0, 1, 2, 4, 12, 6, 7, 9), 'повний 3/3/2', g(0, 1, 2, 5, 12, 6, 7, 8, 10)); out.append(S)
    np.savez(WORK + '/lods.npz', lods=np.array(out, dtype=object))
def pack_mesh(S):
    """деталі → масиви вершин гри (без повторів) та індекси"""
    V_, K = [], []
    for p in S:
        a, b, w = top2(p['W']); f = p['F'].ravel()
        for m in MASKS[p['grp']]: n = len(f); q = p['P'][f]; N = p['N'].reshape(-1, 3); U = p['U'].reshape(-1, 2); V_.append(np.concatenate([np.stack([-q[:, 0], q[:, 2], q[:, 1], -N[:, 0], N[:, 2], N[:, 1], U[:, 0], 1 - U[:, 1]], 1), np.stack([a[f], b[f], w[f], np.full(n, m), np.full(n, 255), np.full(n, p['slot'])], 1)], 1))
    A = np.concatenate(V_); return A
def tipsify(T, n, k=16):
    """порядок трикутників під кеш вершин (Sander 2007): сусідні йдуть поспіль — і GPU легше, і файл тисне краще"""
    T = np.asarray(T); o = np.argsort(T.ravel(), kind='stable'); vt = (o // 3).tolist(); off = np.searchsorted(np.sort(T.ravel()), np.arange(n + 1)).tolist(); L = np.bincount(T.ravel(), minlength=n).tolist(); tl = T.tolist(); C = [0] * n; done = [False] * len(tl); dead = []; out = []; s = k + 1; cur = 0; f = 0
    while f >= 0:
        N = []
        for t in vt[off[f]:off[f + 1]]:
            if done[t]: continue
            done[t] = True; out.append(t)
            for v in tl[t]:
                dead.append(v); N.append(v); L[v] -= 1
                if s - C[v] > k: C[v] = s; s += 1
        b, m = -1, -1
        for v in N:
            if L[v] > 0: p = s - C[v] if s - C[v] + 2 * L[v] <= k else 0; (b, m) = (v, p) if p > m else (b, m)
        if b < 0:
            while dead and b < 0: v = dead.pop(); b = v if L[v] > 0 else -1
            while b < 0 and cur < n: b = cur if L[cur] > 0 else -1; cur += 1
        f = b
    return T[out]
def write_bin(path, meshes, extra):
    """спільний список вершин: спочатку ті, що потрібні найдальшому рівню, далі решта; кожен рівень — лише свої індекси"""
    ext = max(np.abs(A[:, :3]).max() for A in meshes.values()); sc = ext / 32000; js = dict(extra, scale=sc, meshes={}); info = []; q8 = lambda x, s: np.round(x / s) * s          # грубіший крок (0,4 мм, 1/4 текселя, 1/42 нормалі) — файл легший, на око те саме
    row = lambda A: np.concatenate([q8(A[:, :3] / sc, 14), np.zeros((len(A), 1)), np.clip(q8(A[:, 3:6] * 127, 3), -126, 126), np.zeros((len(A), 1)), np.clip(q8(A[:, 6:8] * 65535, 16), 0, 65535), A[:, 8:10], np.clip(q8(A[:, 10:11] * 255, 5), 0, 255), A[:, 11:14]], 1).astype(np.int64)
    R_ = {k: row(A) for k, A in meshes.items()}; ks = list(R_); Q, inv = np.unique(np.concatenate(list(R_.values())), axis=0, return_inverse=True); inv = inv.ravel(); o = np.cumsum([0] + [len(R_[k]) for k in ks]); new = np.full(len(Q), -1); n = 0; out = {}
    for i in range(len(ks))[::-1]:
        t = inv[o[i]:o[i + 1]].reshape(-1, 3); t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]; t = tipsify(t, len(Q)); f = t.ravel(); f = f[new[f] < 0]; u, fi = np.unique(f, return_index=True); u = u[np.argsort(fi)]; new[u] = np.arange(n, n + len(u)); n += len(u); out[ks[i]] = (new[t], n)
    od = np.empty(n, int); od[new[new >= 0]] = np.nonzero(new >= 0)[0]; Q = Q[od]; dt = np.dtype([('p', '<i2', 4), ('n', 'i1', 4), ('u', '<u2', 2), ('b', 'u1', 4), ('m', 'u1', 4)]); v = np.zeros(n, dt); v['p'] = Q[:, :4]; v['n'] = Q[:, 4:8]; v['u'] = Q[:, 8:10]; v['b'] = Q[:, [10, 11, 12, 13]]; v['m'][:, :2] = Q[:, 14:16]; assert dt.itemsize == 24; assert n <= 65535
    if 'q.of' in open(REPO + '/public/br3/render/gfile.js', encoding='utf-8').read():          # стислий вид (gfile.js): канали різницями, рівні беруть вершини першого
        u8 = lambda x: np.asarray(x, np.int64).astype(np.uint8).tobytes(); wide = lambda x: (lambda z: u8(z & 255) + u8(z >> 8))((lambda d: ((d << 1) ^ (d >> 63)) & 65535)((np.diff(x.astype(np.int64), prepend=0) + 32768) % 65536 - 32768)); thin = lambda x: u8(np.diff(x.astype(np.int64), prepend=0)); c_ = b''.join([wide(v['p'][:, c]) for c in range(3)] + [wide(v['u'][:, c]) for c in range(2)] + [thin(v['n'][:, c]) for c in range(3)] + [thin(v['b'][:, c]) for c in range(4)] + [thin(v['m'][:, c]) for c in range(4)]); blobs = []; p = 0; js['z'] = 1
        for i, k in enumerate(ks):
            t, m = out[k]; s0 = out[ks[i + 1]][1] if i + 1 < len(ks) else 0; top = s0; z = np.zeros(t.size, np.int64)
            for j, x in enumerate(t.ravel().tolist()):
                if x == top: top += 1
                else: z[j] = top - x
            assert z.min() >= 0 and top == m; ib = u8(z & 255) + u8(z >> 8); js['meshes'][k] = dict(v=int(m), i=int(t.size), o=p, s=int(s0), **({} if i == 0 else {'of': ks[0]})); ib = (c_ if i == 0 else b'') + ib; p += len(ib); blobs.append(ib); info.append('%s %d тр. %d верш.' % (k, len(t), m))
        j = json.dumps(js).encode(); b = b'BR3G' + struct.pack('<I', len(j)) + j + b''.join(blobs); open(path, 'wb').write(b); import gzip; log(os.path.basename(path), 'стислий', len(b) // 1024, 'КБ, gzip', len(gzip.compress(b, 9)) // 1024, 'КБ |', ' · '.join(info)); return
    blobs = [v.tobytes()]; p = len(blobs[0])
    for k in ks: t, m = out[k]; ib = t.astype('<u2').tobytes(); js['meshes'][k] = dict(v=int(m), i=int(t.size), vo=0, io=p, wide=0); ib += b'\0' * (-len(ib) % 4); p += len(ib); blobs.append(ib); info.append('%s %d тр. %d верш.' % (k, len(t), m))
    j = json.dumps(js).encode(); j += b' ' * (-len(j) % 4); b = b'BR3G' + struct.pack('<I', len(j)) + j + b''.join(blobs); open(path, 'wb').write(b); import gzip; log(os.path.basename(path), len(b) // 1024, 'КБ, gzip', len(gzip.compress(b, 9)) // 1024, 'КБ |', ' · '.join(info))
def st_bin():
    D = REPO + '/public/br3/data'; os.makedirs(D, exist_ok=True); L = [pack_mesh(S) for S in np.load(WORK + '/lods.npz', allow_pickle=True)['lods']]; ex = dict(bones=[b[0] for b in BONES] + ['gun', 'mag'], mask=dict(any=0, h1=1, h2=2, h3=3, bare=4, v1=5, v2=6, v3=7, b1=8, b2=9))
    write_bin(D + '/soldier.bin', dict(L0=L[0], L1=L[1], L2=L[2]), ex); write_bin(D + '/soldier-lite.bin', dict(L0=L[1], L1=L[2], L2=L[3]), ex)
TEXD = OUT + '/tex'
def lowmat(fit=0):
    """матеріал низької моделі: запечені колір, нормаль, затінення, шорсткість"""
    n = 'low%d' % fit; m = bpy.data.materials.get(n)
    if m: return m
    m = bpy.data.materials.new(n); m.use_nodes = True; t = m.node_tree; b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED'); N, L = t.nodes, t.links
    def im(f, cs): k = N.new('ShaderNodeTexImage'); k.image = bpy.data.images.load(TEXD + '/' + f, check_existing=True); k.image.colorspace_settings.name = cs; k.interpolation = 'Linear'; return k
    c, nr, sl, ro = im('outfit%d.png' % fit, 'sRGB'), im('nrm.png', 'Non-Color'), im('slope.png', 'Non-Color'), im('rough.png', 'Non-Color'); sp = N.new('ShaderNodeSeparateColor'); L.new(sl.outputs[0], sp.inputs[0]); mx = N.new('ShaderNodeVectorMath'); mx.operation = 'SCALE'; mp = N.new('ShaderNodeMath'); mp.operation = 'MULTIPLY_ADD'; mp.inputs[1].default_value = .55; mp.inputs[2].default_value = .45; L.new(sp.outputs[2], mp.inputs[0]); L.new(c.outputs[0], mx.inputs[0]); L.new(mp.outputs[0], mx.inputs['Scale']); L.new(mx.outputs[0], b.inputs['Base Color']); nm = N.new('ShaderNodeNormalMap'); L.new(nr.outputs[0], nm.inputs['Color']); L.new(nm.outputs[0], b.inputs['Normal']); L.new(ro.outputs[0], b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = .35; return m
LODS = {}
LIFT = dict(cargo=.0015, bflap=.0040, kstrap418=.0028, kstrap592=.0028)          # клапани й кишені трохи назовні: на спрощеній сітці нижній шар не прорізає верхній
def kit_groups(kit): v = max([int(k[1]) for k in kit if k[0] == 'v'] or [0]); return {0, 1, 2} | {5 + i for i in range(1, v + 1)} | {2 + int(k[1]) for k in kit if k[0] == 'h'} | {8 + int(k[1]) for k in kit if k[0] == 'b'} | ({12} if any(k[0] == 'h' for k in kit) else {11})
def lowbody(M=None, lv=0, kit=(), fit=0, at=(0, 0, 0), yaw=0., name='s'):
    """низька модель у позі M (матриці кісток) в сцену; kit: h1…h3, v1…v3, b1, b2; дві кістки на вершину, як у грі"""
    if not LODS: LODS['l'] = np.load(WORK + '/lods.npz', allow_pickle=True)['lods']
    on = kit_groups(kit); Ps, Fs, Us, Ns, o = [], [], [], [], 0
    for p in LODS['l'][lv]:
        if p['grp'] not in on: continue
        P, N = p['P'], p['N']
        if M is not None:
            a, b, w = top2(p['W']); A = M[a] * w[:, None, None] + M[b] * (1 - w)[:, None, None]; P = np.einsum('nij,nj->ni', A[:, :3, :3], P) + A[:, :3, 3]; N = nrm2(np.einsum('fij,fkj->fki', A[p['F'][:, 0], :3, :3], N) if False else np.einsum('fkij,fkj->fki', A[p['F']][:, :, :3, :3], N))
        Ps.append(P); Fs.append(p['F'] + o); Us.append(p['U']); Ns.append(N); o += len(P)
    P, F, U, N = (np.concatenate(x) for x in (Ps, Fs, Us, Ns)); r = rotm((0, 0, 1), yaw); P = P @ r.T + np.array(at, float); N = N @ r.T; ob = new_mesh(name, P, F); me = ob.data; me.uv_layers.new(name='uv'); me.uv_layers['uv'].data.foreach_set('uv', U.astype(np.float32).ravel()); me.normals_split_custom_set([tuple(x) for x in N.reshape(-1, 3).tolist()]); me.materials.append(lowmat(fit)); ob['parts'] = len(Ps); return ob
def st_vlow():
    """огляд: LOD0 із запеченими картами; K — спорядження, FIT — костюм, LV — рівень"""
    clear(); K = [k for k in os.environ.get('K', 'v2,h2,b1').split(',') if k]; lowbody(None, int(os.environ.get('LV', '0')), K, int(os.environ.get('FIT', '0'))); ground(); game(230); bpy.context.scene.cycles.samples = 48; z = float(os.environ.get('Z', '1.0')); f = float(os.environ.get('FOV', '34')); d = float(os.environ.get('D', '3.2'))
    for i, a in enumerate([float(x) for x in os.environ.get('AZ', '-35,40,140,220').split(',')]): r = math.radians(a); shot(SHOTS + '/l%d.png' % i, (math.sin(r) * d, math.cos(r) * d, z + .25), (0, 0, z), f, (900, 1000))
DO.update(lods=st_lods, bin=st_bin, vlow=st_vlow)
