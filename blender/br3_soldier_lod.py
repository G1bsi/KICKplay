# br3_soldier_lod.py — з високих сіток бійця br3 робить LOD0…LOD3 з однією розгорткою, запікає нормалі/затінення/матеріали, рахує ваги кісток.
# Підключається з br3_soldier.py (exec). Етапи: lo (LOD0 + розгортка) → bake → lods. Фарбування карт: tools/br3_soldier_tex.py. Експорт: етап export.
import subprocess
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) if '__file__' in globals() else 'D:/KICKplay-main'
MATN = ['jacket', 'trousers', 'vest', 'pouch', 'web', 'helm', 'bag', 'scarf', 'knit', 'glove', 'boot', 'rubber', 'lace', 'pad', 'foam', 'poly', 'metal', 'mag', 'shell', 'lens', 'velcro', 'skin']; MI = {n: i for i, n in enumerate(MATN)}
GRP = dict(body=0, head=1, arms=2, helm1=3, helm2=4, helm3=5, vest1=6, vest2=7, vest3=8, bag1=9, bag2=10, cap=11, helm=12)          # частини, які шейдер ховає за байтом mask
def qem(P, F, target, U=None, M=None, W=None, seam=6., tag='q', ends=0):
    """tools/br3_qem.mjs: трикутники → ціль; U — UV за кутами (nt × 3 × 2)"""
    F = np.asarray(F); F = np.concatenate([F[:, :3], F[:, [0, 2, 3]]]) if F.shape[1] == 4 else F; n, m = len(P), len(F); U = np.zeros((m, 3, 2)) if U is None else U; M = np.zeros(m, np.int32) if M is None else M; W = np.ones(n, np.float32) if W is None else W; a, b = WORK + '/%s_in.bin' % tag, WORK + '/%s_out.bin' % tag
    with open(a, 'wb') as f: [f.write(x.tobytes()) for x in (np.array([n, m, 0, 0], 'i4'), P.astype('f8'), U.astype('f8'), F.astype('i4'), M.astype('i4'), W.astype('f4'))]
    r = subprocess.run(['node', '--max-old-space-size=6000', REPO + '/tools/br3_qem.mjs', a, b, str(int(target)), str(seam), str(ends)], capture_output=True, text=True, encoding='utf-8'); assert r.returncode == 0, r.stderr[-800:]
    z = open(b, 'rb').read(); k, t = np.frombuffer(z, 'i4', 2); o = 16; P = np.frombuffer(z, 'f8', k * 3, o).reshape(-1, 3).copy(); o += k * 24; U = np.frombuffer(z, 'f8', t * 6, o).reshape(-1, 3, 2).copy(); o += t * 48; F = np.frombuffer(z, 'i4', t * 3, o).reshape(-1, 3).copy(); o += t * 12; M = np.frombuffer(z, 'i4', t, o).copy(); return P, F, U, M
def q2t(F, U=None): F = np.asarray(F); T = np.concatenate([F[:, :3], F[:, [0, 2, 3]]]) if F.shape[1] == 4 else F; return (T, None if U is None else (np.concatenate([U[:, :3], U[:, [0, 2, 3]]]) if U.shape[1] == 4 else U))
def volume(P, F): T = q2t(F)[0]; c = P.mean(0); return np.einsum('ij,ij->i', P[T[:, 0]] - c, np.cross(P[T[:, 1]] - c, P[T[:, 2]] - c)).sum() / 6
def weld2(P, F, eps=1e-5):
    K, inv = np.unique((P / eps).round().astype(np.int64), axis=0, return_inverse=True); inv = inv.ravel(); Q = np.zeros((len(K), 3)); Q[inv] = P; F = inv[F]; ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2]); return Q, F, ok
def fuse(parts, h=.0022, sm=1):
    """зовнішня оболонка кількох замкнених сіток"""
    P = np.concatenate([p[1] for p in parts]); o = np.cumsum([0] + [len(p[1]) for p in parts]); F = np.concatenate([p[2] + o[i] for i, p in enumerate(parts)]); g = redist(P, F, P.min(0) - .02, P.max(0) + .02, h, h * 4); P, F = g.mesh(); L = Lap(len(P), edges_of(F)); return L.smooth(P, sm, .5, taubin=True), F

def tri_adj(F):
    """пари сусідніх трикутників (через спільне ребро) і довжини не рахуються тут; повертає (a, b, ребро)"""
    E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); f = np.tile(np.arange(len(F)), 3); k = np.sort(E, 1); o = np.lexsort((k[:, 1], k[:, 0])); k, f = k[o], f[o]; m = (k[1:] == k[:-1]).all(1); return f[:-1][m], f[1:][m], k[:-1][m]
def comps(n, a, b):
    """зв'язні частини графа"""
    L = np.arange(n)
    while True:
        M = L.copy(); np.minimum.at(M, a, L[b]); np.minimum.at(M, b, L[a]); M = M[M]
        if (M == L).all(): break
        L = M
    return np.unique(L, return_inverse=True)[1].ravel()
def uv_islands(F, U):
    """острови: трикутники з'єднані, якщо спільне ребро має ті самі UV з обох боків"""
    a, b, e = tri_adj(F); ga = lambda t, v: U[t, np.argmax(F[t] == v[:, None], 1)]; ok = (np.abs(ga(a, e[:, 0]) - ga(b, e[:, 0])).max(1) < 1e-6) & (np.abs(ga(a, e[:, 1]) - ga(b, e[:, 1])).max(1) < 1e-6); return comps(len(F), a[ok], b[ok])
def unwrap_charts(p, lam=.9, amin=.035):
    """ділимо поверхню на великі мапи за шістьма напрямками, дрібні зливаємо з сусідами, розгортаємо конформно"""
    P, F = p['P'], p['F']; n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); A = np.linalg.norm(n, axis=1); N = n / np.maximum(A, 1e-12)[:, None]; X = P[F].mean(1); C = np.linalg.eigh(np.cov((X - np.average(X, 0, A)).T, aweights=A))[1] if p['rule'].startswith('hand') or p['name'] == 'b2_roll' else np.eye(3); D = np.concatenate([C.T, -C.T]); a, b, e = tri_adj(F); L = np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1); per = np.bincount(a, L, len(F)) + np.bincount(b, L, len(F)); lab = (N @ D.T).argmax(1); rng = np.random.RandomState(3)
    for it in range(60):
        S = N @ D.T
        for k in range(6): S[:, k] += lam * (np.bincount(a, L * (lab[b] == k), len(F)) + np.bincount(b, L * (lab[a] == k), len(F))) / np.maximum(per, 1e-12)
        S[(N @ D.T) < .05] -= 9; new = S.argmax(1); lab = np.where(rng.rand(len(F)) < .6, new, lab)
    for _ in range(40):                                                                       # злиття дрібних
        same = lab[a] == lab[b]; c = comps(len(F), a[same], b[same]); ca = np.bincount(c, A); small = np.argsort(ca); done = True
        for q in small:
            if ca[q] > amin * A.sum(): break
            m = (c[a] == q) ^ (c[b] == q)
            if not m.any(): continue
            o = np.where(c[a[m]] == q, lab[b[m]], lab[a[m]]); w = np.bincount(o, L[m], 6); lab[c == q] = w.argmax(); done = False; break
        if done: break
    same = lab[a] == lab[b]; c = comps(len(F), a[same], b[same]); bnd = e[~same]; clear(); o = new_mesh('u', P, F); me = o.data; me.uv_layers.new(name='uv'); ks = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ks); ks = np.sort(ks.reshape(-1, 2), 1); H = {tuple(x) for x in np.sort(bnd, 1).tolist()}; me.edges.foreach_set('use_seam', np.array([tuple(x) in H for x in ks.tolist()]))
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0., fill_holes=True); bpy.ops.object.mode_set(mode='OBJECT'); u = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['uv'].data.foreach_get('uv', u); U = u.reshape(-1, 3, 2).astype(float); isl = uv_islands(F, U)
    for q in range(isl.max() + 1): m = isl == q; t = U[m]; a2 = np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1])).sum(); U[m] *= math.sqrt(A[m].sum() / max(a2, 1e-14))
    log('  мапи', p['name'], isl.max() + 1); return U
def visible(p, base, n=40):
    """частка неба, яку бачить грань (для щільності текселів)"""
    P, F = p['P'], p['F']; own = bvh((P, F)); C = P[F].mean(1); N = nrm2(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])); i = np.arange(n) + .5; ph = np.arccos(1 - i / n); th = np.pi * (1 + 5 ** .5) * i; D = np.stack([np.cos(th) * np.sin(ph), np.sin(th) * np.sin(ph), np.cos(ph)], 1); r = np.zeros(len(F))
    for k in range(len(F)):
        d = D @ frame(N[k]).T; o = Vector(C[k] + N[k] * .003); r[k] = sum(base.ray_cast(o, Vector(q), .7)[0] is None and own.ray_cast(o, Vector(q), .7)[0] is None for q in d) / n
    return r
def raster(T, s, G, pad):
    """маска мапи на ґратці G (клітинки, яких торкається трикутник), з полем pad"""
    T = T * s * G; lo = T.min((0, 1)) - pad - .5; T = T - lo; w, h = (np.ceil(T.max((0, 1)) + pad + .5)).astype(int) + 1; M = np.zeros((h, w), bool)
    for t in T:
        a, b = np.maximum(np.floor(t.min(0)).astype(int) - 1, 0), np.ceil(t.max(0)).astype(int) + 1; X, Y = np.meshgrid(np.arange(a[0], b[0] + 1) + .5, np.arange(a[1], b[1] + 1) + .5); q = np.zeros(X.shape); d = (t[1, 0] - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[2, 0] - t[0, 0]) * (t[1, 1] - t[0, 1]); sg = 1 if d > 0 else -1; ok = np.ones(X.shape, bool)
        for k in range(3): u, v = t[k], t[(k + 1) % 3]; e = v - u; l = math.hypot(*e) or 1e-9; ok &= sg * ((X - u[0]) * e[1] - (Y - u[1]) * e[0]) / l < pad + .72
        z = M[a[1]:b[1] + 1, a[0]:b[0] + 1]; z |= ok[:z.shape[0], :z.shape[1]]
    return M, lo
def pack(R, pieces, G=560, pad=.62):
    """пакування мап у квадрат: найнижче вільне місце (згортка через FFT), чотири повороти, підбір спільного масштабу"""
    T = []
    for i, f, d in pieces:
        t = R[i]['U'][f] * d; q = t.reshape(-1, 2); c = np.cov((q - q.mean(0)).T); an = .5 * math.atan2(2 * c[0, 1], c[0, 0] - c[1, 1]); best = min(np.arange(0, math.pi / 2, math.pi / 36).tolist() + [an], key=lambda a: np.prod(np.ptp(q @ np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]), 0))); r = np.array([[math.cos(best), math.sin(best)], [-math.sin(best), math.cos(best)]]); T.append(t @ r)
    ar = sum(np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1])).sum() / 2 for t in T); order = sorted(range(len(T)), key=lambda k: -max(np.ptp(T[k].reshape(-1, 2), 0))); rots = [np.array(m, float) for m in ([[1, 0], [0, 1]], [[0, 1], [-1, 0]], [[-1, 0], [0, -1]], [[0, -1], [1, 0]])]; S = (2 * G, 2 * G)
    def attempt(s):
        occ = np.zeros((G, G), np.float32); out = {}; top = 0
        for k in order:
            fo = np.fft.rfft2(occ, S); best = None
            for ri, r in enumerate(rots):
                M, lo = raster(T[k] @ r, s, G, pad); h, w = M.shape
                if h > G or w > G: continue
                c = np.fft.irfft2(fo * np.conj(np.fft.rfft2(M.astype(np.float32), S)), S)[:G - h + 1, :G - w + 1]; free = c < .5
                if not free.any(): continue
                ys, xs = np.nonzero(free); j = np.argmin((ys + h) * 1. + xs * .002 + w * .02); v = (ys[j] + h) + .02 * w
                if best is None or v < best[0]: best = (v, ys[j], xs[j], M, lo, ri)
            if best is None: return None
            v, y, x, M, lo, ri = best; z = occ[y:y + M.shape[0], x:x + M.shape[1]]; z[M] = 1; out[k] = (ri, V(x, y) - lo)
        return out
    lo_, hi_ = math.sqrt(.64 / ar), math.sqrt(.80 / ar); res = attempt(lo_); s = lo_; assert res is not None
    for _ in range(4):
        m = (lo_ + hi_) / 2; r = attempt(m)
        if r: res, s, lo_ = r, m, m
        else: hi_ = m
        log('  масштаб %.3f' % (m * math.sqrt(ar)) ** 2 if False else '  спроба', round(m * m * ar, 3), bool(r))
    for k, (i, f, d) in enumerate(pieces): ri, off = res[k]; R[i]['U'][f] = (T[k] @ rots[ri] * s * G + off) / G
    return s * s * ar
def st_lo():
    R = []; T0_ = time.time()
    def add(name, hi, lo, mat_, grp, rule, dens=1., flat=False, share=None):
        P, F, U = lo; F, U = q2t(F, U)
        fl = any(volume(h[1], h[2]) < 0 for h in hi)
        if fl: F = F[:, ::-1]; U = None if U is None else U[:, ::-1]; hi = [(h[0], h[1], np.asarray(h[2])[:, ::-1], h[3]) for h in hi]; log('  вивернуто', name)      # праві накладки зшиті навиворіт
        R.append(dict(name=name, hi=hi, P=np.asarray(P, float), F=F, U=U, mat=mat_, grp=GRP[grp], rule=rule, dens=dens, flat=flat, share=share, flip=fl))
    hi = lambda p: [(p['name'], p['P'], p['F'], p['mat'])]
    # тканина: спрощення викрійки, біля суглобів важливість більша
    jn = lambda P: 1 + 1.6 * np.exp(-(np.min([np.linalg.norm(P - J[k + s], axis=1) for k in ('fore', 'shin') for s in 'RL'], 0) / .085) ** 2)
    for n, tgt, rule in (('jacket', 2150, 'jacket'), ('trousers', 1640, 'trunk'), ('scarf', 380, 'trunk')):
        ps = loadc(n); p = ps[0]; P = p['lP']; F, U = q2t(p['lF'], p['lU']); isl = np.concatenate([p['lisl']] * 2) if n == 'jacket' else (P[F].mean(1)[:, 0] > 0).astype(int) * (n == 'trousers'); w = jn(P)
        P2, F2, U2, M2 = qem(P, F, tgt, U, isl, w, 4.); log(n, len(F), '→', len(F2))
        if n == 'jacket': sl = M2 >= 2; U2 = np.where((M2 < 2)[:, None, None], U2 * .62, U2); add('jacket', hi(p), (P2, F2[~sl], U2[~sl]), 'jacket', 'body', 'jacketT'); add('sleeves', hi(p), (P2, F2[sl], U2[sl]), 'jacket', 'arms', 'jacketS')
        else: add(n, hi(p), (P2, F2, U2), n, 'body' if n == 'trousers' else 'body', rule, .92 if n == 'trousers' else 1.)
        for q in ps[1:]:
            if q['name'].startswith(('sloop', 'sflap', 'cflap')): continue                 # клапан і липучка запікаються в кишеню: одна коробка — нічого не прорізається
            s = q['name'][-1]; add(q['name'], hi(q) + [h for z in ps if (z['name'][:-2], q['name'][:-2]) in (('sloop', 'spock'), ('sflap', 'spock'), ('cflap', 'cargo')) and z['name'][-1] == s for h in hi(z)], (q['lP'], q['lF'], q['lU']), q['mat'], 'arms' if n == 'jacket' else 'body', 'arm' + s if n == 'jacket' else 'trunk', 1., share=q['name'][:-1] + 'R' if s == 'L' else None)
    kn = loadc('knee')
    for q in kn:
        if q['name'].startswith('kcap'): continue
        s = q['name'][-1]; add(q['name'], hi(q) + [h for z in kn if q['name'].startswith('kfoam') and z['name'] == 'kcap_' + s for h in hi(z)], (q['lP'], q['lF'], q['lU']), q['mat'], 'body', 'knee' + s if q['name'][1] in 'fc' else 'trunk', 1.05, share=q['name'][:-1] + 'R' if s == 'L' else None)
    PCH = dict(b_pm1=34, b_pm2=34, b_rm=44, b_dump=64, b_ifak=64, b_gp=64, b_torch=34, v2_side_R=44, v2_side_L=44, v2_util_R=48, v2_util_L=48, v2_radio_L=44, v2_gren_R=48)          # об'ємні підсумки: низька — коробка (band box), клапан запікається
    def pouches(G, grp, rule):
        nm = {q['name']: q for q in G}
        for n, t in PCH.items():
            if n not in nm: continue
            ps = [(q, nm[q]['P'], nm[q]['F'], nm[q]['mat']) for q in (n, n + 'f') if q in nm]; ps = [(a, P, F if volume(P, F) > 0 else F[:, ::-1], m) for a, P, F, m in ps]; q = nm[n]; add(n, ps, (q['lP'], q['lF'], q['lU']), 'pouch', grp, rule, 1.)
        return [q for q in G if q['name'] not in PCH and q['name'][:-1] not in PCH]
    for q in pouches(loadc('belt'), 'body', 'hips'): n = q['name']; add(n, hi(q), (q['lP'], q['lF'], q['lU']), q['mat'], 'body', 'hips', 1., flat=n.endswith('m') and n not in ('b_rm',), share={'b_pm2m': 'b_pm1m'}.get(n))
    for q in pouches(loadc('vest'), 'vest2', 'chest'):
        n = q['name']; sh = {'v1_pouch1': 'v1_pouch0', 'v1_pouch2': 'v1_pouch0', 'v1_mag1': 'v1_mag0', 'v1_mag2': 'v1_mag0', 'v1_bung1': 'v1_bung0', 'v1_bung2': 'v1_bung0'}.get(n, n[:-1] + 'R' if n.endswith('_L') and n[:-1] + 'R' in {x['name'] for x in loadc('vest')} else None)
        add(n, hi(q), (q['lP'], q['lF'], q['lU']), q['mat'], 'vest' + n[1], 'trunk' if 'strap' in n else q['tag'] if q['tag'].startswith('arm') else 'chest', 1.1 if n[1] == '1' else 1., flat=any(k in n for k in ('mag', 'bung', 'cam', 'clip', 'rad')) and 'radio' not in n, share=sh)
    for q in loadc('bag'): n = q['name']; add(n, hi(q), (q['lP'], q['lF'], q['lU']), q['mat'], 'bag' + n[1], 'trunk', .8, share=(n[:-1] + 'R' if n.endswith('L') else None))
    # ліплені деталі: спільна оболонка → спрощення → авторозгортка
    def org(name, parts, tgt, mat_, grp, rule, dens, h=.0022, low=None):
        P, F = fuse(low or parts, h) if h else (parts[0][1], parts[0][2]); P2, F2, _, _ = qem(P, F, tgt); log(name, len(F) * 2, '→', len(F2)); add(name, parts, (P2, F2, None), mat_, grp, rule, dens)
    b = loadp('boots'); org('boot_R', b[:3], 460, 'boot', 'body', 'trunk', 1.12, .0020); r = R[-1]; R.append(dict(r, name='boot_L', P=mir(r['P']), F=r['F'][:, ::-1], share='boot_R', hi=b[3:]))
    g = loadp('gloves'); org('glove_R', g[:3], 640, 'glove', 'arms', 'handR', 1.25, .0016); org('glove_L', g[3:], 640, 'glove', 'arms', 'handL', 1.25, .0016)
    H = {p[0]: p for p in loadp('head')}; org('head', [H['balaclava'], H['eyes']], 560, 'knit', 'head', 'headN', 1.15, .0022); org('mask', loadp('mask'), 410, 'scarf', 'head', 'headN', 1.35, .0014); org('lens', [H['lens']], 110, 'lens', 'head', 'head', 1.1, .0010); org('frame', [H['frame']], 230, 'poly', 'head', 'head', 1.1, .0010); org('headset', [H['headset']], 300, 'shell', 'head', 'head', 1.1, .0014)
    org('cap', loadp('cap'), 420, 'helm', 'cap', 'head', .95, .0015)
    M = {p[0]: p for p in loadp('helms')}; org('h_strap', [M['h2_strap']], 130, 'web', 'helm', 'head', 1., .0014)
    org('h1', [M['h1_shell']], 360, 'shell', 'helm1', 'head', .92, .0018); org('h2', [M['h2_shell']], 410, 'helm', 'helm2', 'head', .92, .0018); org('h3', [M['h3_shell']], 330, 'helm', 'helm3', 'head', .85, .0018)          # рейки, кріплення й сталевий щиток — окремі деталі: вони чорні на будь-якому костюмі
    org('h1_r', [M['h1_rail']], 130, 'poly', 'helm1', 'head', .92, .0016); org('h2_r', [M['h2_rail'], M['h2_batt']], 190, 'poly', 'helm2', 'head', .92, .0016); org('h3_r', [M['h3_hinge'], M['h3_batt'], M['h3_rail'], M['h3_bolt']], 270, 'poly', 'helm3', 'head', .92, .0016, low=[M['h3_hinge'], M['h3_batt'], M['h3_rail']]); org('h3_visor', [M['h3_visor']], 60, 'lens', 'helm3', 'head', .9, .0016); org('h3_neck', [M['h3_neck']], 90, 'helm', 'helm3', 'neckF', .8, .0022)
    B = {p[0]: p for p in loadp('bags')}; org('b1', [B['b1_sack'], B['b1_hard']], 480, 'bag', 'bag1', 'chest', .62, .0030); org('b2', [B['b2_sack'], B['b2_hard']], 450, 'bag', 'bag2', 'chest', .52, .0032)
    an = np.arange(12) / 12 * 2 * np.pi; RP = np.array([(x, -.275 + r * np.cos(t), 1.655 + r * np.sin(t)) for x, r in ((-.199, .050), (-.190, .0640), (.190, .0640), (.199, .050)) for t in an]); RF = [q for i in range(3) for j in range(12) for q in ((i * 12 + j, i * 12 + (j + 1) % 12, i * 12 + 12 + (j + 1) % 12), (i * 12 + j, i * 12 + 12 + (j + 1) % 12, i * 12 + 12 + j))] + [q for j in range(1, 11) for q in ((0, j + 1, j), (36, 36 + j, 36 + j + 1))]; RF = np.array(RF); RF = RF if volume(RP, RF) > 0 else RF[:, ::-1]
    add('b2_roll', [B['b2_roll'] if len(B['b2_roll']) == 4 else ('b2_roll', *B['b2_roll'][1:4])], (RP, RF, None), 'foam', 'bag2', 'chest', .52)          # килимок — власний дванадцятигранник: спрощувач робив із нього гайку
    # розгортка ліплених: мапи за напрямками, конформне розгортання; спільне пакування власним растровим пакувальником
    clear(); base = bvh(*[(p['P'], p['F']) for p in R if p['grp'] in (0, 1, 2, 6)]); pieces = []
    for i, p in enumerate(R):
        if p['share']: continue
        if p['U'] is None: p['U'] = unwrap_charts(p) * 1.
        vis = visible(p, base)
        if p['name'] in ('head', 'mask'): 
            k = vis > .004; _, vi = np.unique(np.round(p['P'], 5), axis=0, return_inverse=True); vi = np.asarray(vi).ravel()
            for _ in range(2): q = np.zeros(vi.max() + 1, bool); q[vi[p['F'][k]].ravel()] = True; k = k | q[vi[p['F']]].any(1)          # два ряди запасу: інакше біля окулярів крізь голову видно небо
            p['F'], p['U'], vis = p['F'][k], p['U'][k], vis[k]
        lab = uv_islands(p['F'], p['U']); fa = np.linalg.norm(np.cross(p['P'][p['F'][:, 1]] - p['P'][p['F'][:, 0]], p['P'][p['F'][:, 2]] - p['P'][p['F'][:, 0]]), axis=1)
        for c in range(lab.max() + 1): m = lab == c; v = (vis[m] * fa[m]).sum() / max(1e-12, fa[m].sum()); pieces.append((i, np.nonzero(m)[0], p['dens'] * float(np.clip(1.9 * math.sqrt(v), .34, 1.))))
    log('мап розгортки', len(pieces)); fill = pack(R, pieces); log('пакування', round(fill, 3))
    nm = {p['name']: p for p in R}
    for p in R:
        if p['share']: m = nm[p['share']]; U = m['U']; p['U'] = U[:, ::-1] if p['name'] == 'boot_L' or bool(p.get('flip')) != bool(m.get('flip')) else U; assert len(p['U']) == len(p['F']), p['name']
    area = sum(abs((p['U'][:, 1, 0] - p['U'][:, 0, 0]) * (p['U'][:, 2, 1] - p['U'][:, 0, 1]) - (p['U'][:, 2, 0] - p['U'][:, 0, 0]) * (p['U'][:, 1, 1] - p['U'][:, 0, 1])).sum() / 2 for p in R if not p['share']); j = nm['trousers']; e3 = np.linalg.norm(j['P'][j['F'][:, 0]] - j['P'][j['F'][:, 1]], axis=1).sum(); e2 = np.linalg.norm(j['U'][:, 0] - j['U'][:, 1], axis=1).sum(); log('заповнення атласу %.2f' % area, 'мм на тексель штанів при 1024: %.2f' % (1000 * e3 / (e2 * 1024)))
    c = {}; [c.__setitem__(p['grp'], c.get(p['grp'], 0) + len(p['F'])) for p in R]; log('трикутники за групами', {k: c.get(v, 0) for k, v in GRP.items()}, 'разом', sum(c.values())); np.savez(WORK + '/lo.npz', parts=np.array(R, dtype=object))
def loadlo(n='lo'): return list(np.load(WORK + '/%s.npz' % n, allow_pickle=True)['parts'])
def st_vuv():
    """картинка розгортки"""
    N = 1400; im = np.full((N, N, 3), .08, np.float32); rng = np.random.RandomState(1)
    for p in loadlo():
        if p['share']: continue
        c = rng.uniform(.25, .95, 3)
        for t in p['U'] * N:
            a, b = np.floor(t.min(0)).astype(int), np.ceil(t.max(0)).astype(int) + 1; a = np.clip(a, 0, N - 1); b = np.clip(b, 0, N); X, Y = np.meshgrid(np.arange(a[0], b[0]) + .5, np.arange(a[1], b[1]) + .5); d = (t[1, 0] - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[2, 0] - t[0, 0]) * (t[1, 1] - t[0, 1]); d = d or 1e-9
            w1 = ((X - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[2, 0] - t[0, 0]) * (Y - t[0, 1])) / d; w2 = ((t[1, 0] - t[0, 0]) * (Y - t[0, 1]) - (X - t[0, 0]) * (t[1, 1] - t[0, 1])) / d; m = (w1 >= 0) & (w2 >= 0) & (w1 + w2 <= 1); q = im[a[1]:b[1], a[0]:b[0]]; q[m] = c * (.8 + .2 * rng.rand())
    i = bpy.data.images.new('uv', N, N); i.pixels.foreach_set(np.concatenate([im, np.ones((N, N, 1), np.float32)], 2).ravel()); i.filepath_raw = SHOTS + '/uv.png'; i.file_format = 'PNG'; i.save()
DO.update(lo=st_lo, vuv=st_vuv)
