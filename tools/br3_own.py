# tools/br3_own.py — власне тіло у виді «очима» (render/ownbody.js): груди з жилетом, пояс, підсумки, ноги й черевики — те, що людина бачить, коли дивиться собі під ноги.
#   python -X utf8 tools/br3_own.py            читає public/br3/data/soldier.bin (L0, tools/br3_pack_soldier.mjs) і карти художника paint.npz (колір і нахил 2048, tools/br3_soldier_tex.py),
#                                              пише data/own.bin (сітка «own») і tex/own_c.webp, own_n.webp та легші -lite для телефона
# Навіщо своя сітка: камера за 20–90 см, тож грані й розмиття, яких на чужому бійці не видно, тут на пів екрана. Беремо трикутники L0 без голови, рук, рації й рюкзака за спиною; гнучке округлюємо за нормалями (PN), гострі ребра й краї — плавною кривою
# крізь ті самі вершини; під відкриті краї наколінників і ременів підшиваємо смугу всередину; розгортку пакуємо щільніше, бо голови й рукавів у ній немає (спина й підошви — утричі рідше).
import json, os, subprocess, sys, tempfile
import cv2, numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); PUB = os.path.join(HERE, '..', 'public', 'br3'); ART = os.environ.get('BR3_SOLDIER', 'E:/KICKplay-work/br3/art/soldier'); OUT = os.environ.get('BR3_OWN_OUT', PUB); N = 2048      # сторона карт художника
W = H = 1024; DENS, TOL, MINL, CUT = .80, 2.6, .017, 1.50      # розмір і густина розгортки; допуск кривини (× до tol), найкоротше ребро, м; вище CUT — уже комір
BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'fingL', 'clavR', 'armR', 'foreR', 'handR', 'fingR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR', 'gun', 'mag']
nz = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-8), 1 / 2.4) - .055); lin = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)

def readG(path):
    """BR3G (render/gfile.js) → { назва: P м, N, U 0…65535, B кістки й маска, M тінь і матеріал, I }"""
    b = open(path, 'rb').read(); jl = int.from_bytes(b[4:8], 'little'); J = json.loads(b[8:8 + jl].decode('utf8')); m = {}
    for name, q in J['meshes'].items():
        n = q['v']; own = not q.get('of'); S = np.frombuffer(b, np.uint8, (n * 21 if own else 0) + q['i'] * 2, 8 + jl + q['o']); o = 0; wide = lambda c, k: S[c:c + k].astype(np.int64) | S[c + k:c + 2 * k].astype(np.int64) << 8; un = lambda z: (z >> 1) ^ -(z & 1)
        if own:
            P = np.zeros((n, 3)); U = np.zeros((n, 2), np.int64); r = []
            for c in range(3): v = np.cumsum(un(wide(o, n))) & 65535; P[:, c] = np.where(v > 32767, v - 65536, v) * J['scale']; o += n * 2
            for c in range(2): U[:, c] = np.cumsum(un(wide(o, n))) & 65535; o += n * 2
            for w in (3, 4, 4):
                A = np.zeros((n, 4), np.uint8)
                for c in range(w): A[:, c] = np.cumsum(S[o:o + n].astype(np.int64)) & 255; o += n
                r.append(A)
            g = dict(P=P, U=U, N=r[0].view(np.int8), B=r[1], M=r[2])
        else: g = {k: m[q['of']][k][:n] for k in 'PNUBM'}
        z = wide(o, q['i']); I = np.zeros(q['i'], np.int64); top = q.get('s', 0)
        for i in range(len(I)):
            if z[i]: I[i] = top - z[i]
            else: I[i] = top; top += 1
        g['I'] = I.reshape(-1, 3); m[name] = g
    return m
def comps(I, n):
    p = np.arange(n)
    def f(x):
        while p[x] != x: p[x] = p[p[x]]; x = p[x]
        return x
    for a, b, c in I: a, b, c = f(a), f(b), f(c); p[a] = p[b] = p[c] = min(a, b, c)
    return np.array([f(i) for i in range(n)])
def base():
    """трикутники, які видно з власних очей (те саме правило, що й ownIndex у render/ownbody.js)"""
    L = readG(PUB + '/data/soldier.bin')['L0']; P, B, M, N_ = L['P'].copy(), L['B'].astype(int), L['M'].astype(int), L['N'][:, :3] / 127.; mk, mt, w = B[:, 3], M[:, 1], B[:, 2] / 255.; bad = np.isin(np.arange(25), [i for i, b in enumerate(BONES) if b[:4] in ('neck', 'head', 'armL', 'armR', 'fore', 'hand', 'fing', 'gun', 'mag')])
    bw = np.where(bad[B[:, 0]], w, 0) + np.where(bad[B[:, 1]], 1 - w, 0); base_ = ((mk == 0) | ((mk > 4) & (mk < 8)) | (((mk == 8) | (mk == 9)) & (P[:, 2] > -.02))) & ~np.isin(mt, [0, 3, 8, 11]) & ~((mt == 7) & (mk == 0)) & ~((mk == 5) & (mt == 10)); ok = base_ & (bw < .5) & (P[:, 1] < CUT); I = L['I']; keep = ok[I].all(1)
    # плече: рука йде з рук (render/arms.js), тож рукав за 11 см від суглоба закриваємо куполом — збоку видно ціле плече, а не дірку; кістки руки стають ключицею
    for sd in (1, -1):
        a = np.array([.186 * sd, 1.452, -.022]); ax = nz(np.array([.172 * sd, -.233, .041])); q = P - a; s = q @ ax; up = (mk == 0) & (mt == 1) & (np.sign(P[:, 0]) == sd) & (s > 0) & (bw > .1) & (P[:, 1] < CUT + .06); th = np.clip(s / .11, 0, 1) * np.pi / 2; D = a + ax * (.07 * np.sin(th))[:, None] + (q - ax * s[:, None]) * np.cos(th)[:, None]; k = np.clip((bw - .1) / .5, 0, 1)[:, None]; near = (mk == 0) & (mt == 1) & (np.sign(P[:, 0]) == sd) & (bw >= .5) & (P[:, 1] < CUT + .06)
        t = (ok | near)[I].all(1) & near[I].any(1) & (s[I].min(1) < .11); P[up] = (P + (D - P) * k)[up]; keep |= t; B[near, 0] = B[near, 1] = 5 if sd > 0 else 10
        n = np.zeros_like(P); f = np.cross(P[I[t][:, 1]] - P[I[t][:, 0]], P[I[t][:, 2]] - P[I[t][:, 0]]); wl = np.unique(np.round(P * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); m = np.stack([np.bincount(np.concatenate([wl[I[t][:, i]] for i in range(3)]), np.tile(f[:, j], 3), wl.max() + 1) for j in range(3)], 1)[wl]; e = near & (s > .02); N_[e] = nz(m[e] + ax * 1e-9)
    I = I[keep]; v, r = np.unique(I, return_inverse=True); I = r.reshape(-1, 3); I = I[(np.ptp(np.round(P[v][I] * 1e4), axis=1).max(1) > 0)]; g = dict(P=P[v].copy(), U=L['U'][v] / 65535., N=N_[v], B=B[v].astype(np.uint8), M=L['M'][v].copy(), I=I); g['C'] = comps(I, len(v)); return g

# ── гладке доведення ──
def topo(g):
    """ребра за місцем у просторі (шви розгортки зшито): e, номер спільного ребра, кінці, скільки граней, вершини й нормалі кінців, чи гостре"""
    N_, I, w = g['N'], g['I'], g['w']; e = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]); we = w[e]; sw = we[:, 0] > we[:, 1]; a = np.where(sw, e[:, 1], e[:, 0]); b = np.where(sw, e[:, 0], e[:, 1]); u, inv, ct = np.unique(np.stack([w[a], w[b]], 1), axis=0, return_inverse=True, return_counts=True); inv = inv.reshape(-1); o = np.argsort(inv, kind='stable'); st = np.concatenate([[0], np.cumsum(ct)[:-1]]); i0 = o[st]; i1 = np.where(ct > 1, o[np.minimum(st + 1, len(o) - 1)], i0)
    A0, B0, A1, B1 = N_[a[i0]], N_[b[i0]], N_[a[i1]], N_[b[i1]]; return e, inv, u, ct, a[i0], b[i0], nz(A0 + A1), nz(B0 + B1), (ct != 2) | ~(((A0 * A1).sum(1) > .80) & ((B0 * B1).sum(1) > .80))
def refine(g, tol, minl, passes=4, cap=.012):
    g['w'] = np.unique(np.round(g['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); e, inv, u, ct, a, b, Na, Nb, cr = topo(g); X = np.zeros((g['w'].max() + 1, 3)); X[g['w']] = g['P']; nb, TG = {}, {}
    for (p, q), c in zip(u, cr):
        if c: nb.setdefault(p, []).append(q); nb.setdefault(q, []).append(p)
    for p, L in nb.items():      # дотична вздовж гострого ребра — там, де воно не ламається дужче за 55°
        if len(L) == 2:
            l0, l1 = np.linalg.norm(X[p] - X[L[0]]), np.linalg.norm(X[L[1]] - X[p]); d0, d1 = nz(X[p] - X[L[0]]), nz(X[L[1]] - X[p])
            if (d0 * d1).sum() > .57: TG[p] = nz(d0 * l1 + d1 * l0)
    crease = {(int(p), int(q)) for (p, q), c in zip(u, cr) if c}
    for ps in range(passes):
        P, U, I, C, w = g['P'], g['U'], g['I'], g['C'], g['w']; n = len(P); e, inv, u, ct, a, b, Na, Nb, _ = topo(g); X = np.zeros((w.max() + 1, 3)); X[w] = P; A, B = X[u[:, 0]], X[u[:, 1]]; d = B - A; ln = np.linalg.norm(d, axis=1); m = (A + B) / 2; off = -((d * Na).sum(1)[:, None] * Na - (d * Nb).sum(1)[:, None] * Nb) / 8; isc = np.array([(int(p), int(q)) in crease for p, q in u])
        for i in np.where(isc)[0]: p, q = u[i]; dr = d[i] / max(ln[i], 1e-9); Ta, Tb = TG.get(int(p)), TG.get(int(q)); Ta = dr if Ta is None else Ta * np.sign((Ta * dr).sum() or 1); Tb = dr if Tb is None else Tb * np.sign((Tb * dr).sum() or 1); off[i] = (Ta - Tb) * ln[i] / 8
        s = np.linalg.norm(off, axis=1); mt = g['M'][a, 1]; lim = np.minimum(np.where(np.isin(mt, [6, 7, 9]) & (m[:, 1] > .66), .0016, cap), .16 * ln); off *= np.minimum(1, lim / np.maximum(s, 1e-9))[:, None]; s = np.minimum(s, lim); sp = (s > tol(m, mt)) & (ln > minl)      # підсумки й плита жилета лишаються коробками
        if not sp.any(): break
        spe = sp[inv]; uu, ii = np.unique(np.sort(e, axis=1)[spe], axis=0, return_inverse=True); ii = ii.reshape(-1); mid = np.full(len(e), -1); mid[spe] = n + ii; wi = np.zeros(len(uu), int); wi[ii] = inv[spe]; x, y = uu[:, 0], uu[:, 1]; num = np.cumsum(sp) - 1; nw = w.max() + 1; r = np.arange(len(uu))      # по одній новій вершині на кожен бік шва
        Bx, By = g['B'][x].astype(int), g['B'][y].astype(int); Q = np.zeros((len(uu), 25))      # ваги кісток: складаємо обидва кінці, лишаємо дві найбільші
        for Z in (Bx, By): np.add.at(Q, (r, Z[:, 0]), Z[:, 2] / 510.); np.add.at(Q, (r, Z[:, 1]), .5 - Z[:, 2] / 510.)
        o = np.argsort(-Q, axis=1, kind='stable')[:, :2]; w0, w1 = Q[r, o[:, 0]], Q[r, o[:, 1]]; Bm = np.stack([o[:, 0], np.where(w1 > 1e-6, o[:, 1], o[:, 0]), np.round(w0 / np.maximum(w0 + w1, 1e-9) * 255).astype(int), Bx[:, 3]], 1).astype(np.uint8); Mm = g['M'][x].copy(); Mm[:, 0] = ((g['M'][x][:, 0].astype(int) + g['M'][y][:, 0]) / 2).round()
        for i in np.where(sp & isc)[0]: p, q, c = int(u[i, 0]), int(u[i, 1]), int(nw + num[i]); crease |= {(min(p, c), max(p, c)), (min(q, c), max(q, c))}; TG[c] = nz(d[i])
        for k, v in dict(P=(m + off)[wi], U=(U[x] + U[y]) / 2, N=nz(g['N'][x] + g['N'][y]), B=Bm, M=Mm, C=C[x], w=nw + num[wi]).items(): g[k] = np.concatenate([g[k], v])
        t = len(I); E = mid.reshape(3, t).T; out = []; PP = g['P']; near = lambda i, j: ((PP[i] - PP[j]) ** 2).sum()
        for (x, y, z), (p, q, r) in zip(I.tolist(), E.tolist()):      # p — xy, q — yz, r — zx
            k = int(p >= 0) + int(q >= 0) + int(r >= 0)
            if k == 0: out.append((x, y, z))
            elif k == 3: out += [(x, p, r), (p, y, q), (r, q, z), (p, q, r)]
            elif k == 1: out += [(x, p, z), (p, y, z)] if p >= 0 else [(x, y, q), (x, q, z)] if q >= 0 else [(x, y, r), (r, y, z)]
            else:      # два ребра: повертаємо так, щоб цілим лишилось yz, і беремо коротшу діагональ
                if p < 0: x, y, z, p, q, r = z, x, y, r, p, q
                if r < 0: x, y, z, p, q, r = y, z, x, q, r, p
                out.append((x, p, r)); out += [(p, y, z), (p, z, r)] if near(p, z) < near(r, y) else [(p, y, r), (r, y, z)]
        g['I'] = np.array(out)
    e, inv, u, ct, *_ = topo(g); g['open'] = u[ct == 1]; return g
def skirt(g, deep=.013):
    """відкритий край наколінника й ременів біля коліна: смуга всередину, щоб під нього не зазирнути"""
    w, I, mt = g['w'], g['I'], g['M'][:, 1]; op = {(min(a, b), max(a, b)) for a, b in g['open']}; T, mp, n, add = [], {}, len(g['P']), {k: [] for k in 'PUNBMC'}
    def low(v):
        if v not in mp:
            mp[v] = n + len(mp)
            for k in add: add[k].append(g[k][v].copy())
            add['P'][-1] = g['P'][v] - g['N'][v] * deep; add['M'][-1][0] = 50
        return mp[v]
    for a, b in np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]).tolist():
        if (min(w[a], w[b]), max(w[a], w[b])) in op and .36 < g['P'][a, 1] < .66 and mt[a] in (9, 10): c, d = low(a), low(b); T += [(b, a, c), (b, c, d)]
    for k in add: g[k] = np.concatenate([g[k], np.array(add[k], g[k].dtype)])
    g['I'] = np.concatenate([I, np.array(T)]); return g

# ── розгортка й текстури ──
def islands(g):
    C, U = g['C'], g['U']; bb = {c: (*U[C == c].min(0), *U[C == c].max(0)) for c in np.unique(C)}; G = []
    for c in sorted(bb, key=lambda c: -(bb[c][2] - bb[c][0]) * (bb[c][3] - bb[c][1])):      # дзеркальні деталі ділять один острів
        for q in G:
            if max(abs(bb[c][i] - q['b'][i]) for i in range(4)) < .004: q['c'].append(c); break
        else: G.append(dict(c=[c], b=bb[c]))
    return G
def dens(q, g):
    k = np.isin(g['C'], q['c'][:1]); P, n = g['P'][k], g['N'][k].mean(0); boot = g['M'][k][0, 1] == 4
    return .30 if boot and n[1] < -.6 else .5 if boot and n[2] < -.5 else .33 if P[:, 2].mean() < -.05 and P[:, 1].min() > .85 else 1.      # підошва · п'ята · спина
def shape(g, q, k, mrg, w, h, grow):
    M = np.zeros((h, w), np.uint8); t = g['I'][np.isin(g['C'][g['I'][:, 0]], q['c'])]
    for p in np.round(((g['U'][t] - np.array(q['b'][:2])) * k + mrg) * 16).astype(np.int32): cv2.fillConvexPoly(M, p, 1, shift=4)
    return cv2.dilate(M, np.ones((grow, grow), np.uint8))
def pack(g, s, mrg=4, cell=4):
    G = islands(g); hh, ww = H // cell, W // cell; occ = np.ones((hh * 2, ww * 2), np.float32); occ[:hh, :ww] = 0; U2 = np.zeros_like(g['U'])
    for q in G: q['s'] = dens(q, g) * s
    for q in sorted(G, key=lambda q: -(q['b'][2] - q['b'][0]) * (q['b'][3] - q['b'][1]) * q['s'] ** 2):
        b, k = q['b'], N * q['s']; cw, ch = (int(np.ceil(((b[2 + i] - b[i]) * k + 2 * mrg) / cell)) for i in (0, 1)); m = (cv2.resize(shape(g, q, k, mrg, cw * cell, ch * cell, 2 * mrg + 1).astype(np.float32), (cw, ch), interpolation=cv2.INTER_AREA) > 0).astype(np.float32); ok = np.argwhere(cv2.filter2D(occ, cv2.CV_32F, m, anchor=(0, 0), borderType=cv2.BORDER_REPLICATE)[:hh, :ww] < .5)
        if not len(ok): return None
        o = ok[0]; occ[o[0]:o[0] + ch, o[1]:o[1] + cw] += m; q['o'] = (int(o[1] * cell + mrg), int(o[0] * cell + mrg)); v = np.isin(g['C'], q['c']); U2[v] = ((g['U'][v] - np.array(b[:2])) * k + np.array(q['o'])) / np.array([W, H])
    return G, U2
def fill(A, m):
    """порожнє між островами — розтягнутий колір сусідів: далекі рівні текстури не тягнуть чорного"""
    st, a, w = [], A * m[..., None], m
    while min(w.shape) > 1: st.append((a, w)); z = (max(1, w.shape[1] // 2), max(1, w.shape[0] // 2)); a, w = cv2.resize(a, z, interpolation=cv2.INTER_AREA), cv2.resize(w, z, interpolation=cv2.INTER_AREA)
    r = a / np.maximum(w, 1e-6)[..., None]
    for a, w in st[::-1]: u = cv2.resize(r, w.shape[::-1], interpolation=cv2.INTER_LINEAR); k = np.clip(w, 0, 1)[..., None]; r = np.where(k > 0, a / np.maximum(w, 1e-6)[..., None], u) * k + u * (1 - k)
    return r
def draw(g, G, mrg=4):
    T = np.load(ART + '/tex/paint.npz'); src = [T['fac'].astype(np.float32), T['nm'].astype(np.float32)]; out = [np.zeros((H, W, 3), np.float32) for _ in src]; A = np.zeros((H, W), np.float32)
    for q in G:
        b, k, (ox, oy) = q['b'], N * q['s'], q['o']; w, h = (int(np.ceil((b[2 + i] - b[i]) * k + 2 * mrg)) for i in (0, 1)); X, Y = np.meshgrid(np.arange(w) + ox - mrg, np.arange(h) + oy - mrg); u, v = (((Z + .5 - o) / k + c) * N - .5 for Z, o, c in ((X, ox, b[0]), (Y, oy, b[1]))); fine = q['s'] > .5; f = int(round(1 / q['s'])); m = (shape(g, q, k, mrg, w, h, 2 * mrg - 1) > 0) & (X >= 0) & (Y >= 0) & (X < W) & (Y < H)
        for S, O in zip(src, out): O[Y[m], X[m]] = cv2.remap(S if fine else cv2.blur(S, (f, f)), u.astype(np.float32), v.astype(np.float32), cv2.INTER_CUBIC if fine else cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[m]
        A[Y[m], X[m]] = 1
    return [fill(o, A) for o in out]
def save(a, name, q): Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + .5)).save(OUT + '/tex/' + name + '.webp', 'WEBP', quality=q, method=6); return name + ' ' + str(os.path.getsize(OUT + '/tex/' + name + '.webp') // 1024) + ' КБ'

if __name__ == '__main__':
    def tol(p, mt): t = np.full(len(p), .0009); t[mt == 10] = .0006; t[p[:, 1] < .30] = .0007; t[p[:, 1] > 1.0] = .0014; t[(p[:, 2] < -.03) & (p[:, 1] > .45)] = .0035; return t * TOL      # гума наколінника й черевики — найточніше, спина — аби було
    g = skirt(refine(base(), tol, MINL)); s, r = DENS, None
    while r is None: r = pack(g, s); s -= .02 if r is None else 0
    G, U2 = r; c, n = draw(g, G); c = srgb(np.clip(c, 0, 1)); half = lambda a: cv2.resize(a.astype(np.float32), (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    print(save(c, 'own_c', 80), save(n, 'own_n', 82), save(srgb(half(lin(np.clip(c, 0, 1)))), 'own_c-lite', 76), save(half(np.clip(n, 0, 1)), 'own_n-lite', 79))
    with tempfile.TemporaryDirectory(dir=ART + '/work') as d: np.savez(d + '/own.npz', U=U2.astype(np.float32), P=g['P'].astype(np.float32), N=g['N'].astype(np.float32), I=g['I'].astype(np.int32), B=g['B'], M=g['M']); subprocess.run(['node', HERE + '/br3_own.mjs', d + '/own.npz', OUT + '/data/own.bin', str(W), str(H), '%.5f' % (W / (N * s))], check=True)
