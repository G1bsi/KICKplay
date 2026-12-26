# own5.py <ім'я> — друга версія сітки: спорядження з карт художника (gear.py), решта як у tools/br3_own.py. Пише <ім'я>.npz/.bin/_c.raw/_n.raw/_c.webp/_n.webp
import subprocess
from gear import *
def base2():
    """як base(), але магазини в підсумках лишаються; камеру з плеча (просто перед лінзою) прибрано"""
    src = open(SRC, encoding='utf8').read(); i = src.index('def base():'); j = src.index('# ── гладке доведення ──'); t = src[i:j].replace("~((mk == 5) & (mt == 10))", "~((mk == 5) & (mt == 10) & (P[:, 1] > 1.36))"); assert t != src[i:j]; d = dict(globals()); exec(t, d); return d['base']()
def refine2(g, H, tol, minl, passes=5):
    """ділення за справжньою поверхнею: середина ребра береться з карти; де карти нема — стара плавна крива (PN) уже зроблена"""
    g['w'] = np.unique(np.round(g['P'] * 20000).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1); w = g['w']; S = H.at(g['U'], g['C'], hint=cent(g)); ok = np.isfinite(S).all(1) & (np.linalg.norm(S - g['P'], axis=1) < .018); num, den = np.zeros((w.max() + 1, 3)), np.zeros(w.max() + 1); np.add.at(num, w[ok], S[ok]); np.add.at(den, w[ok], 1); k = den[w] > 0; g['P'][k] = (num / np.maximum(den, 1)[:, None])[w][k]
    for ps in range(passes):
        P, U, I, C, w = g['P'], g['U'], g['I'], g['C'], g['w']; n = len(P); t = len(I); e = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]); we = np.sort(w[e], axis=1); u, inv, ct = np.unique(we, axis=0, return_inverse=True, return_counts=True); inv = inv.reshape(-1); X = np.zeros((w.max() + 1, 3)); X[w] = P; m = (X[u[:, 0]] + X[u[:, 1]]) / 2; ln = np.linalg.norm(X[u[:, 0]] - X[u[:, 1]], axis=1); hint = np.tile(U[I].mean(1), (3, 1)); Q = H.at((U[e[:, 0]] + U[e[:, 1]]) / 2, C[e[:, 0]], hint=hint); ok = np.isfinite(Q).all(1) & (np.linalg.norm(Q - m[inv], axis=1) < np.minimum(.02, .5 * ln[inv]))
        num, den = np.zeros((len(u), 3)), np.zeros(len(u)); np.add.at(num, inv[ok], Q[ok]); np.add.at(den, inv[ok], 1); has = den > 0; mid = np.where(has[:, None], num / np.maximum(den, 1)[:, None], m); a = np.zeros(len(u), int); a[inv] = e[:, 0]; mt, mk = g['M'][a, 1], g['B'][a, 3]; s = np.linalg.norm(mid - m, axis=1); nn = np.zeros((len(u), 3)); np.add.at(nn, inv, np.tile(nz(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])), (3, 1))); nn = nz(nn); sp = has & (s > tol(m, mt, mk, nn)) & (ln > minl(m, mt, nn))
        print('  прохід', ps, 'трикутників', t, 'ділимо ребер', int(sp.sum()))
        if not sp.any(): break
        spe = sp[inv]; uu, ii = np.unique(np.sort(e, axis=1)[spe], axis=0, return_inverse=True); ii = ii.reshape(-1); me = np.full(len(e), -1); me[spe] = n + ii; wi = np.zeros(len(uu), int); wi[ii] = inv[spe]; x, y = uu[:, 0], uu[:, 1]; nm = np.cumsum(sp) - 1; nw = w.max() + 1; r = np.arange(len(uu)); Bx, By = g['B'][x].astype(int), g['B'][y].astype(int); K = np.zeros((len(uu), 25))
        for Z in (Bx, By): np.add.at(K, (r, Z[:, 0]), Z[:, 2] / 510.); np.add.at(K, (r, Z[:, 1]), .5 - Z[:, 2] / 510.)
        o = np.argsort(-K, axis=1, kind='stable')[:, :2]; w0, w1 = K[r, o[:, 0]], K[r, o[:, 1]]; Bm = np.stack([o[:, 0], np.where(w1 > 1e-6, o[:, 1], o[:, 0]), np.round(w0 / np.maximum(w0 + w1, 1e-9) * 255).astype(int), Bx[:, 3]], 1).astype(np.uint8); Mm = g['M'][x].copy(); Mm[:, 0] = ((g['M'][x][:, 0].astype(int) + g['M'][y][:, 0]) / 2).round()
        for k, v in dict(P=mid[wi], U=(U[x] + U[y]) / 2, N=nz(g['N'][x] + g['N'][y]), B=Bm, M=Mm, C=C[x], w=nw + nm[wi]).items(): g[k] = np.concatenate([g[k], v])
        E = me.reshape(3, t).T; out = []; PP = g['P']; near_ = lambda i, j: ((PP[i] - PP[j]) ** 2).sum()
        for (x, y, z), (p, q, r) in zip(I.tolist(), E.tolist()):
            k = int(p >= 0) + int(q >= 0) + int(r >= 0)
            if k == 0: out.append((x, y, z))
            elif k == 3: out += [(x, p, r), (p, y, q), (r, q, z), (p, q, r)]
            elif k == 1: out += [(x, p, z), (p, y, z)] if p >= 0 else [(x, y, q), (x, q, z)] if q >= 0 else [(x, y, r), (r, y, z)]
            else:
                if p < 0: x, y, z, p, q, r = z, x, y, r, p, q
                if r < 0: x, y, z, p, q, r = y, z, x, q, r, p
                out.append((x, p, r)); out += [(p, y, z), (p, z, r)] if near_(p, z) < near_(r, y) else [(p, y, r), (r, y, z)]
        g['I'] = np.array(out)
    return g
def cent(g): c, n = np.zeros((len(g['P']), 2)), np.zeros(len(g['P'])); u = g['U'][g['I']].mean(1); [np.add.at(c, g['I'][:, i], u) for i in range(3)]; [np.add.at(n, g['I'][:, i], 1) for i in range(3)]; return c / np.maximum(n, 1)[:, None]
def normals(g, k):
    """нормалі вершин із самої форми (вага — кут), спільні для всіх, хто стоїть в одному місці"""
    P, I, w = g['P'], g['I'], g['w']; f = nz(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])); a = np.zeros((w.max() + 1, 3))
    for i in range(3): p, q, r = P[I[:, i]], P[I[:, (i + 1) % 3]], P[I[:, (i + 2) % 3]]; an = np.arccos(np.clip((nz(q - p) * nz(r - p)).sum(1), -1, 1)); np.add.at(a, w[I[:, i]], f * an[:, None])
    g['N'][k] = nz(a)[w][k]; return g
def flat(g): return len(g['I']), len(g['P'])
TG = 1.
if __name__ == '__main__':
    name = sys.argv[1]; TG = float(sys.argv[2]) if len(sys.argv) > 2 else 1.; g = base2(); mt = g['M'][:, 1]; gear = np.isin(mt, [6, 9, 10]) & (g['P'][:, 1] > .75); H = Hi(g, gear); isg = np.isin(g['C'], list(H.src)); print('основа', flat(g))
    # ремінці й наколінники лежать на штанях — вони з тією самою плавною кривою, що й штани
    # спорядження окремо від тканини: тканина й черевики — стара плавна крива
    def part(k):
        t = k[g['I']].all(1); v, r = np.unique(g['I'][t], return_inverse=True); return dict({q: g[q][v].copy() for q in ('P', 'U', 'N', 'B', 'M', 'C')}, I=r.reshape(-1, 3))
    a, b = part(~isg), part(isg); tolc = lambda p, mt: (lambda t: t * TOL)(np.select([(p[:, 2] < -.03) & (p[:, 1] > .45), p[:, 1] > 1.0, p[:, 1] < .30, mt == 10], [.0035, .0014, .0007, .0006], .0009)); refine(a, tolc, MINL); print('тканина', flat(a))
    EYE = np.array([0, 1.62, .16])      # звідси дивляться: точність — за розміром пікселя на такій відстані, а що ніколи не повернуте до ока — грубо
    def tolg(p, mt, mk, n): v = EYE - p; d = np.linalg.norm(v, axis=1); f = (nz(v) * n).sum(1); return np.clip(.0026 * d, .0008, .003) * np.where(f < -.35, 4, np.where(f < -.05, 2, 1)) * TG
    def mlg(p, mt, n): v = EYE - p; d = np.linalg.norm(v, axis=1); f = (nz(v) * n).sum(1); return np.clip(.034 * d, .008, .03) * np.where(f < -.35, 2.5, 1)
    refine2(b, H, tolg, mlg); normals(b, np.ones(len(b['P']), bool)); print('спорядження', flat(b)); no = len(a['P']); a['I'] = a['I']; skirt(a); no = len(a['P'])
    m = {k: np.concatenate([a[k], b[k]]) for k in ('P', 'U', 'N', 'B', 'M', 'C')}; m['I'] = np.concatenate([a['I'], b['I'] + no]); m['gear'] = np.concatenate([np.zeros(no, bool), np.ones(len(b['P']), bool)]); print('разом', flat(m)); np.savez(name + '_g.npz', **m)
