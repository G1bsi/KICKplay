# bake.py <геометрія> <ім'я> [--dbg] — розгортка, затінення й фарба власного тіла v2 (функції — tex.py)
from tex import *
import time
T_ = time.time(); say = lambda *a: print('%5.1f с' % (time.time() - T_), *a)
src, name = sys.argv[1], sys.argv[2]; z = np.load(src + '.npz'); g = {k: z[k] for k in z.files}; NM = g['names'].astype(str); dn, px, bk = visible(g, os.environ.get('VIS', src)); nw = np.isin(g['part'][g['I'][:, 0]], [i for i, q in enumerate(NM) if q == 'v1_admin']) & (g['kind'] == 2) & (px == 0); px[nw] = 500; dn[nw] = 4000; keep = grow(g, (px > 6) | (bk > 4), 1); cc = cloth_charts(g, keep); gc = gear_charts(g, keep); P, I = g['P'], g['I']; ar = np.linalg.norm(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]), axis=1) / 2; slot = g['M'][I[:, 0], 1]; pname = np.where(g['part'][I[:, 0]] >= 0, NM[np.maximum(g['part'][I[:, 0]], 0)], 'cloth')
def wq(v, w, q): o = np.argsort(v); c = np.cumsum(w[o] + 1e-9); return v[o][np.searchsorted(c, q * c[-1])]
ch = []
for t in cc:
    s_ = slot[t[0]]; d = wq(dn[t], px[t], .75); D = 806. if s_ in (1, 2) else np.clip(.42 * d, 240, 806); n = nz((np.cross(P[I[t][:, 1]] - P[I[t][:, 0]], P[I[t][:, 2]] - P[I[t][:, 0]])).sum(0))
    if s_ in (1, 2) and px[t].sum() < 3e5: D = 806 * .5
    if s_ == 4 and px[t].sum() < 2e5: D = min(D, 260)
    ch.append(dict(t=t, uv=g['U'][I[t]] * N * TM, D=D, cloth=True))
gc2 = []      # великі панелі плити: верх видно за 20 см, решта — під підсумками, тому окремо
for t, n in gc:
    c = P[I[t]].mean(1); up_ = c[:, 1] > 1.335
    if pname[t[0]].startswith(('v1_front', 'v1_back')) and up_.any() and (~up_).any() and abs(n[1]) < .8: gc2 += [(t[up_], n), (t[~up_], n)]
    else: gc2.append((t, n))
for t, n in gc2:
    d = wq(dn[t], px[t], .75); im = np.clip((px[t].sum() / 6e3) ** .3, .3, 1); D = np.clip(.46 * d, 250, 2300) * im; uv, ax = flat2(P, I[t], n); ch.append(dict(t=t, uv=uv, D=max(D, 230), cloth=False, ax=ax, n=n))
# межі кроку: шукаємо найбільший масштаб, що вміщується
lo, hi, best = .5, 1.6, None
for _ in range(9):
    m = (lo + hi) / 2; f = pack2(ch, m)
    if f: best = (m, f); lo = m
    else: hi = m
f = pack2(ch, best[0]); say('масштаб %.3f зайнято %.0f %%' % (best[0], 100 * f), 'панелей', len(ch), 'трикутників', sum(len(q['t']) for q in ch)); SC = best[0]
UC = 806 * SC      # тексель на метр у тканини
# ── сітка: вершина на кожну панель своя ──
new = {k: [] for k in ('P', 'N', 'B', 'M', 'U2', 'mm')}; NI = []; n = 0
for q in ch:
    v, r = np.unique(I[q['t']], return_inverse=True); r = r.reshape(-1, 3); u2 = np.zeros((len(v), 2)); u2[r] = q['uv'] * q['k'] + q['o']; q['r'] = r + n; NI.append(r + n); [new[k].append(g[k][v]) for k in 'PNBM']; new['U2'].append(u2 / [W, H]); new['mm'].append(np.full(len(v), 0 if q['cloth'] else 1000 / q['k'])); n += len(v)
G2 = {k: np.concatenate(v) for k, v in new.items()}; NI = np.concatenate(NI); TI = np.concatenate([q['t'] for q in ch]); CI = np.concatenate([np.full(len(q['t']), i) for i, q in enumerate(ch)]); say('вершин', n)
# ── спорядження: тексель → трикутник ──
tri = np.full((H, W), -1, np.int32); X_, Y_ = np.meshgrid(np.arange(W) + .5, np.arange(H) + .5); px2 = G2['U2'] * [W, H]; ba = np.zeros((H, W, 3), np.float32); bestm = np.full((H, W), -9., np.float32)
for k in np.where(~np.array([ch[c]['cloth'] for c in CI]))[0]:
    q = px2[NI[k]]; x0, y0 = np.maximum(np.floor(q.min(0) - 1).astype(int), 0); x1, y1 = np.minimum(np.ceil(q.max(0) + 1).astype(int), [W, H]); d = (q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[1, 1] - q[0, 1]) * (q[2, 0] - q[0, 0])
    if abs(d) < 1e-6: continue
    x, y = X_[y0:y1, x0:x1], Y_[y0:y1, x0:x1]; b1 = ((x - q[0, 0]) * (q[2, 1] - q[0, 1]) - (y - q[0, 1]) * (q[2, 0] - q[0, 0])) / d; b2 = ((q[1, 0] - q[0, 0]) * (y - q[0, 1]) - (q[1, 1] - q[0, 1]) * (x - q[0, 0])) / d; b0 = 1 - b1 - b2; hgt_ = max(np.linalg.norm(q[(i + 1) % 3] - q[i]) for i in range(3)) / abs(d); m = np.minimum(np.minimum(b0, b1), b2) / hgt_ * 0 + np.minimum(np.minimum(b0, b1), b2); S = (slice(y0, y1), slice(x0, x1)); w = (m > -1e-4) & (m > bestm[S]); tri[S][w] = k; ba[S][w] = np.stack([b0, b1, b2], -1)[w]; bestm[S][w] = m[w]
yy, xx = np.nonzero(tri >= 0); k = tri[yy, xx]; b = ba[yy, xx].astype(np.float64); k0 = TI[k]; ip = lambda A: (A * b[..., None]).sum(1); vi = I[k0]; Px_ = ip(P[vi]); Ns = nz(ip(g['N'][vi])); Lp = ip(g['L'][vi]); uvo = ip(g['U'][vi]); C = g['C'][vi[:, 0]]; hint = g['U'][vi].mean(1); kd = g['kind'][k0]; pn = pname[k0]; part = g['part'][vi[:, 0]]; f0 = g['f0'][k0]; ci = CI[k]; DEN = np.array([q['k'] for q in ch])[ci]; AX = np.stack([q['ax'] if not q['cloth'] else np.zeros((2, 3)) for q in ch])[ci]; fg = nz(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]))[k0]; say('текселів спорядження', len(k), '%.0f %%' % (100 * len(k) / W / H))
np.savez('_texel.npz', yy=yy, xx=xx, k=k, k0=k0, P=Px_, N=Ns, L=Lp, uvo=uvo, C=C, hint=hint, kd=kd, pn=pn, part=part, f0=f0, ci=ci, D=DEN, AX=AX, fg=fg, b=b, tri=tri)
import pickle; pickle.dump(dict(ch=ch, G2=G2, NI=NI, TI=TI, CI=CI, SC=SC, keep=keep), open('_mesh.pkl', 'wb')); say('готово')
