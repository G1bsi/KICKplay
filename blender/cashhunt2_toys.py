# cashhunt2_toys.py — талісмани нового Cash Hunt (public/cashhunt2/toy_*.chm) з великих моделей public/models/cashhunt/*.glb:
#   E:/Blender/blender.exe --background --threads 6 --python blender/cashhunt2_toys.py -- [penguin hero egg dog] [--tris 13500] [--q 86,78] [--out тека] [--keep]
# Великі моделі потріскані: поверхню порізано на клапті розгортки, і між ними тисячі щілин (у старому режимі крізь них видно жовті цятки). Тому:
#   1) solid    — суцільна гладка поверхня з усієї моделі разом: рівняння Пуассона на сітці 520 кубиків на зріст (щілини зникають, форма лишається);
#   2) simplify — спрощення до --tris, частини для вибуху (тепер це лише номер частини у вершини, сама сітка ціла — швів нема), рівні межі, розгортка;
#   3) bake     — колір, рельєф і блиск точка в точку з рідних картинок 2048 (лежать у blender/cashhunt_*_gen.blend, для собаки — blender/dog_tex);
#   4) pack     — затінення променями, зрізи (малюються лише у вибуху), дві картинки webp і запис.
# Файл: той самий .chm, що й рушниця (cashhunt2_lib.py), але вершина 16 байтів (step) і сітка записана так, щоб добре стискалась (enc, див. encode); cap — з якого індексу йдуть зрізи, foot — обрис талісмана згори в повороті −0,32 (за ним гра рахує, скільки він займе місця на екрані),
# друга картинка img2 — чотири сірі чверті 512: нахил поверхні по u, по v, шорсткість, затінення. Осі одразу як у грі: вгору y, до нас z, зріст 1.
import bpy, json, os, struct, subprocess, sys, time, numpy as np, openvdb
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.normpath(os.path.join(HERE, '..', 'public', 'cashhunt2')); SRC = os.path.normpath(os.path.join(HERE, '..', 'public', 'models', 'cashhunt')); WORK = 'E:/KICKplay-work/modes/work/toys2/'
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; opt = lambda k, d: A[A.index(k) + 1] if k in A else d
FILE = dict(penguin='penguin2', hero='hero', egg='egg', dog='dog'); TRIS = int(opt('--tris', 13500)); QC, QN = opt('--q', '86,78').split(','); OUT = opt('--out', OUT); YAW = -.32
T0 = time.time(); say = lambda *a: print('  %5.1f' % (time.time() - T0), *a, flush=True)
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-20)
dot = lambda a, b: (a * b).sum(1)
def fnorm(v, t): n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); a = np.linalg.norm(n, axis=1); return n / np.maximum(a, 1e-20)[:, None], a / 2
def bvh(v, t): return BVHTree.FromPolygons(v.tolist(), t.tolist())
def mesh(v, t):
    m = bpy.data.meshes.new('m'); m.vertices.add(len(v)); m.vertices.foreach_set('co', v.astype(np.float32).ravel()); m.loops.add(len(t) * 3); m.loops.foreach_set('vertex_index', t.astype(np.int32).ravel()); m.polygons.add(len(t)); m.polygons.foreach_set('loop_start', np.arange(0, len(t) * 3, 3, dtype=np.int32)); m.update(calc_edges=True)
    o = bpy.data.objects.new('o', m); bpy.context.collection.objects.link(o); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; return o

# ── вихідні дані ──
def source(name):   # місця, нормалі, uv, трикутники, номер частини трикутника, назви частин
    b = open(os.path.join(SRC, FILE[name] + '.glb'), 'rb').read(); l = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20 + l]); B = b[28 + l:]; T = {5123: '<u2', 5125: '<u4', 5126: '<f4'}; C = dict(SCALAR=1, VEC2=2, VEC3=3)
    def acc(i): a = J['accessors'][i]; v = J['bufferViews'][a['bufferView']]; n = C[a['type']]; r = np.frombuffer(B, T[a['componentType']], a['count'] * n, v.get('byteOffset', 0) + a.get('byteOffset', 0)); return r.reshape(-1, n) if n > 1 else r
    P, N, U, I, K, L = [], [], [], [], [], []; o = 0
    for nd in J['nodes']:
        if 'mesh' not in nd: continue
        for p in J['meshes'][nd['mesh']]['primitives']: at = p['attributes']; q = acc(at['POSITION']).astype(np.float64) + np.array(nd.get('translation', [0, 0, 0])); t = acc(p['indices']).astype(np.int64).reshape(-1, 3); P.append(q); N.append(acc(at['NORMAL'])); U.append(acc(at['TEXCOORD_0'])); I.append(t + o); K.append(np.full(len(t), len(L))); L.append(nd['name']); o += len(q)
    P = np.concatenate(P); lo, hi = P.min(0), P.max(0); return (P - np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])) / (hi[1] - lo[1]), np.concatenate(N).astype(np.float64), np.concatenate(U).astype(np.float64), np.concatenate(I), np.concatenate(K), L
def pictures(name):   # колір, нормалі, шорсткість: рядок 0 — верх, як у glTF
    if name == 'dog': D = HERE + '/dog_tex/dog_'; im = [bpy.data.images.load(D + f) for f in ('diffuse.jpg', 'normal.png', 'rough.png')]
    else:
        with bpy.data.libraries.load(os.path.join(HERE, 'cashhunt_%s_gen.blend' % FILE[name])) as (a, b): b.images = [next(i for i in a.images if k in i) for k in ('texture_diffuse', 'texture_normal', 'texture_metallic')]
        im = b.images
    R = []
    for i in im: i.colorspace_settings.name = 'Non-Color'; w, h = i.size; a = np.empty(w * h * 4, np.float32); i.pixels.foreach_get(a); R.append(a.reshape(h, w, 4)[::-1, :, :3].copy())
    return R

# ── 1. суцільна поверхня ──
def solid(P, Nv, I, R=520, sig=.6):
    h = 1 / R; lo = P.min(0) - 8 * h; N = np.ceil((P.max(0) - lo) / h).astype(int) + 8; N += N % 2
    def nice(n):
        while True:
            m = n
            for p in (2, 3, 5):
                while m % p == 0: m //= p
            if m == 1: return n
            n += 2
    N = np.array([nice(int(n)) for n in N]); t = P[I]; F = .5 * np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); e = np.max([np.linalg.norm(t[:, a] - t[:, b], axis=1) for a, b in ((0, 1), (1, 2), (2, 0))], 0); M = np.ceil(e / (h * .7)).astype(int).clip(1); X, W = [], []; Nc = unit(Nv[I])
    for m in np.unique(M):   # густі точки по кожному трикутнику; великі пласкі трикутники вигинаємо за рідними нормалями (Phong tessellation) — боки стають круглими, без граней
        q, n = t[M == m], Nc[M == m]; i, j = np.meshgrid(np.arange(m), np.arange(m)); g, g2 = i + j < m, i + j < m - 1; u = np.concatenate([i[g] + 1 / 3, i[g2] + 2 / 3]) / m; v = np.concatenate([j[g] + 1 / 3, j[g2] + 2 / 3]) / m; w = np.stack([1 - u - v, u, v], 1)
        x = np.einsum('kj,njc->nkc', w, q); a = np.repeat(F[M == m] / len(u), len(u), 0).reshape(-1, len(u), 3); d = np.einsum('nkjc,njc->nkj', x[:, :, None] - q[:, None], n); D = -np.einsum('kj,nkj,njc->nkc', w, d, n) * .75; D *= np.minimum(1, .006 / np.maximum(np.linalg.norm(D, axis=2, keepdims=True), 1e-9))
        s = unit(np.einsum('kj,njc->nkc', w, n)); z = np.linalg.norm(a, axis=2, keepdims=True); a = np.where((s * a).sum(2, keepdims=True) > .5 * z, s * z, a); X.append((x + D).reshape(-1, 3).astype(np.float32)); W.append(a.reshape(-1, 3).astype(np.float32))
    X, W = np.concatenate(X), np.concatenate(W); g = (X - lo.astype(np.float32)) / h; b = np.floor(g).astype(np.int64); f = g - b; k = [q.astype(np.float32) * 2 * np.pi for q in (np.fft.fftfreq(N[0]), np.fft.fftfreq(N[1]), np.fft.rfftfreq(N[2]))]; K2 = k[0][:, None, None] ** 2 + k[1][None, :, None] ** 2 + k[2][None, None, :] ** 2; S = 0
    for c in range(3):   # поле нормалей → його дивергенція → «усередині 1, зовні 0»
        G = np.zeros(int(N.prod()), np.float32)
        for d in range(8):
            o = [(d >> s) & 1 for s in range(3)]; w = W[:, c].copy()
            for s in range(3): w *= f[:, s] if o[s] else 1 - f[:, s]
            G += np.bincount(((b[:, 0] + o[0]) * N[1] + b[:, 1] + o[1]) * N[2] + b[:, 2] + o[2], w, len(G)).astype(np.float32)
        q = np.fft.rfftn(G.reshape(N)); sh = [1, 1, 1]; sh[c] = -1; q *= 1j * k[c].reshape(sh); S = S + q; del q, G
    K2[0, 0, 0] = 1; S *= np.exp(-K2 * sig * sig / 2) / K2; S[0, 0, 0] = 0; x = np.fft.irfftn(S, tuple(N), (0, 1, 2)).astype(np.float32) / (h * h); x -= x[:3].mean(); del S, K2
    g = openvdb.FloatGrid(); g.copyFromArray(x); z = g.convertToPolygons(isovalue=.5); v = np.asarray(z[0], np.float64) * h + lo; q = np.asarray(z[-1]).astype(np.int64); t = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); vol = lambda t: np.einsum('ij,ij->i', v[t[:, 0]], np.cross(v[t[:, 1]], v[t[:, 2]])) / 6
    if vol(t).sum() < 0: t = t[:, ::-1]
    r = np.arange(len(v)); e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]]])   # крихти й порожнини всередині викидаємо
    while True:
        m = np.minimum(r[e[:, 0]], r[e[:, 1]]); r2 = r.copy(); np.minimum.at(r2, e[:, 0], m); np.minimum.at(r2, e[:, 1], m); r2 = r2[r2]; r2 = r2[r2]
        if (r2 == r).all(): break
        r = r2
    vo = np.zeros(len(v)); np.add.at(vo, r[t[:, 0]], vol(t)); t = t[vo[r[t[:, 0]]] > 2e-6]; u, i = np.unique(t, return_inverse=True); v, t = v[u], i.reshape(-1, 3)
    e = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1), axis=0); c = np.bincount(e.ravel(), minlength=len(v))[:, None]
    for i in range(6):   # легке згладжування без втрати об'єму
        for f in (.5, -.53): s = np.stack([np.bincount(e[:, 0], v[e[:, 1], k], len(v)) + np.bincount(e[:, 1], v[e[:, 0], k], len(v)) for k in range(3)], 1); v = v + f * (s / c - v)
    say('суцільна поверхня, трикутників', len(t)); return v, t

# ── 2. спрощення, частини, розгортка ──
def simplify(hv, ht, P, I, K, L):
    o = mesh(hv, ht); m = o.data
    for goal in (120000, TRIS): d = o.modifiers.new('d', 'DECIMATE'); d.ratio = goal / len(m.polygons); d.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d'); m = o.data
    v = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('co', v); v = v.reshape(-1, 3).astype(np.float64); t = np.empty(len(m.loops), np.int32); m.loops.foreach_get('vertex_index', t); t = t.reshape(-1, 3).astype(np.int64); fn, fa = fnorm(v, t); nl = len(L); F = np.arange(len(t))
    # чия кожна грань: найближча частина великої моделі, повернута в той самий бік
    bv = bvh(P, I); c = v[t].mean(1); lab = np.empty(len(t), np.int64)
    for i in F: q = [(r[3] + (.01 if r[1].dot(Vector(fn[i])) < 0 else 0), r[2]) for r in bv.find_nearest_range(Vector(c[i]), .012)]; lab[i] = K[min(q)[1] if q else bv.find_nearest(Vector(c[i]))[2]]
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1); fi = np.tile(F, 3); od = np.lexsort((e[:, 1], e[:, 0])); e, fi = e[od], fi[od]; same = (e[1:] == e[:-1]).all(1); a, b, E = fi[:-1][same], fi[1:][same], e[:-1][same]; el = np.linalg.norm(v[E[:, 0]] - v[E[:, 1]], axis=1); say('спрощено до', len(t), '— ребер без пари:', int(len(e) - 2 * same.sum()))
    for it in range(12):
        s = np.zeros((len(t), nl)); np.add.at(s, (a, lab[b]), el); np.add.at(s, (b, lab[a]), el); s[F, lab] += np.bincount(np.concatenate([a, b]), np.concatenate([el, el]), len(t)) * .18; n = s.argmax(1)
        if (n == lab).all(): break
        lab = n
    def comps(k):   # складові граней через ребра k
        r = F.copy()
        while True:
            r2 = r.copy(); m = np.minimum(r[a[k]], r[b[k]]); np.minimum.at(r2, a[k], m); np.minimum.at(r2, b[k], m); r2 = r2[r2]
            if (r2 == r).all(): return r
            r = r2
    for it in range(6):   # дрібні острівці віддаємо сусідові
        r = comps(lab[a] == lab[b]); ar = np.bincount(r, fa, len(t)); big = np.zeros(nl); np.maximum.at(big, lab, ar[r]); small = ar[r] < big[lab] * .06
        if not small.any(): break
        s = np.zeros((len(t), nl)); d = el * (lab[a] != lab[b]); np.add.at(s, (r[a], lab[b]), d); np.add.at(s, (r[b], lab[a]), d); n = s.argmax(1); ok = small & (s[r].max(1) > 0); lab[ok] = n[r][ok]
    # межі частин — рівні лінії, а не зубці: точки меж ковзають по поверхні
    bh = bvh(v, t); nb, vf = {}, {}; f0 = fn.copy()
    for p, q in E[lab[a] != lab[b]].tolist(): nb.setdefault(p, []).append(q); nb.setdefault(q, []).append(p)
    for i in F:
        for q in t[i].tolist():
            if q in nb: vf.setdefault(q, []).append(i)
    flat = {k: min(f0[p] @ f0[q] for p in vf[k] for q in vf[k]) > .80 for k in nb}
    for it in range(14):
        for k, n in nb.items():
            if len(n) != 2 or not flat[k]: continue
            old = v[k].copy(); v[k] = bh.find_nearest(Vector(.4 * v[k] + .3 * (v[n[0]] + v[n[1]])))[0]
            if (dot(fnorm(v, t[vf[k]])[0], f0[vf[k]]) < .8).any(): v[k] = old
    m.vertices.foreach_set('co', v.astype(np.float32).ravel()); m.update(); fn, fa = fnorm(v, t); say('частини', {L[k]: int((lab == k).sum()) for k in range(nl)})
    # розгортка; що видно спереду (кут камери в грі), тому більше точок картинки
    ed = lambda *f: (bpy.ops.object.mode_set(mode='EDIT'), bpy.ops.mesh.select_all(action='SELECT'), [q() for q in f], bpy.ops.object.mode_set(mode='OBJECT'))
    def getuv(): u = np.empty(len(m.loops) * 2, np.float32); m.uv_layers.active.data.foreach_get('uv', u); return u.reshape(-1, 3, 2).astype(np.float64)
    ed(lambda: bpy.ops.uv.smart_project(angle_limit=1.27, island_margin=.002, area_weight=.6, correct_aspect=False, scale_to_bounds=False)); uv = getuv(); q = np.round(uv * 1e5).astype(np.int64); at = lambda f, p: q[f, (t[f] == p[:, None]).argmax(1)]
    ids, isl = np.unique(comps((at(a, E[:, 0]) == at(b, E[:, 0])).all(1) & (at(a, E[:, 1]) == at(b, E[:, 1])).all(1)), return_inverse=True); bl = bvh(v, t); vis = np.zeros(len(t)); c = v[t].mean(1)
    for yaw in (-.05, YAW, -.62):
        D = np.array([np.sin(-yaw), .12, np.cos(-yaw)]); D /= np.linalg.norm(D); f = fn @ D
        for i in np.nonzero(f > .02)[0]:
            if bl.ray_cast(Vector(c[i] + fn[i] * .002 + D * .002), Vector(D), 3)[0] is None: vis[i] = max(vis[i], min(1, f[i] * 2.2))
    area = lambda u: np.abs((u[:, 1, 0] - u[:, 0, 0]) * (u[:, 2, 1] - u[:, 0, 1]) - (u[:, 1, 1] - u[:, 0, 1]) * (u[:, 2, 0] - u[:, 0, 0])) / 2
    a3 = np.bincount(isl, fa); w = np.bincount(isl, fa * vis) / a3; s = np.where(w > .02, .62 + .38 * np.minimum(1, w * 1.6), .42) * np.sqrt(a3 / np.maximum(np.bincount(isl, area(uv)), 1e-12)); ce = np.stack([np.bincount(isl, uv[:, :, k].mean(1)) / np.bincount(isl) for k in (0, 1)], 1)
    m.uv_layers.active.data.foreach_set('uv', ((uv - ce[isl][:, None]) * s[isl][:, None, None] * .3 + ce[isl][:, None]).astype(np.float32).ravel())
    ed(lambda: bpy.ops.uv.select_all(action='SELECT'), lambda: bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION', margin=.0032, shape_method='CONCAVE')); uv = getuv(); say('розгортка: островів', len(ids), 'зайнято', round(float(area(uv).sum()), 2), 'точок картинки на зріст', round(float(np.sqrt(area(uv)[vis > .5].sum() / fa[vis > .5].sum()) * 1024)))
    # нормалі вершин — з великої гладкої поверхні
    n = np.cross(hv[ht[:, 1]] - hv[ht[:, 0]], hv[ht[:, 2]] - hv[ht[:, 0]]); hn = unit(np.stack([sum(np.bincount(ht[:, k], n[:, c], len(hv)) for k in range(3)) for c in range(3)], 1)); kd = KDTree(len(hv)); r = .0045; vn = np.zeros((len(v), 3))
    for i, p in enumerate(hv.tolist()): kd.insert(p, i)
    kd.balance()
    for i in range(len(v)):
        for p, j, d in kd.find_range(Vector(v[i]), r) or [kd.find(Vector(v[i]))]: vn[i] += hn[j] * (1.05 - min(1, d / r))
    uv[:, :, 1] = 1 - uv[:, :, 1]; return v, t, uv, unit(vn), lab

# ── 3. перенести картинки ──
def frame(p, n, u, f):   # напрями росту u і v на грані, відкладені впоперек нормалі: так само рахує шейдер через похідні
    q0, q1, s0, s1 = p[f, 1] - p[f, 0], p[f, 2] - p[f, 0], u[f, 1] - u[f, 0], u[f, 2] - u[f, 0]; a, b = np.cross(q1, n), np.cross(n, q0); T, B = a * s0[:, :1] + b * s1[:, :1], a * s0[:, 1:] + b * s1[:, 1:]; k = 1 / np.sqrt(np.maximum(np.maximum(dot(T, T), dot(B, B)), 1e-30))[:, None]; return T * k, B * k
def bake(lo, src, pics, S=2048):
    v, t, uv, vn, lab = lo; P, N, U, I, K, L = src; C, NM, MR = pics; fid = np.full((S, S), -1, np.int32); bar = np.zeros((S, S, 2), np.float32); X = uv * S
    for tol in (1.3, 0):   # спершу з запасом за край острова, потім начисто
        for f in range(len(t)):
            a, b, c = X[f]; det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if abs(det) < 1e-9: continue
            x0, y0 = np.floor(X[f].min(0) - tol).astype(int).clip(0); x1, y1 = (np.ceil(X[f].max(0) + tol).astype(int) + 1).clip(0, S); gx = np.arange(x0, x1) + .5; gy = (np.arange(y0, y1) + .5)[:, None]; u = ((gx - a[0]) * (c[1] - a[1]) - (gy - a[1]) * (c[0] - a[0])) / det; w = ((b[0] - a[0]) * (gy - a[1]) - (b[1] - a[1]) * (gx - a[0])) / det; h = tol / abs(det)
            m = (1 - u - w >= -h * np.hypot(*(c - b))) & (u >= -h * np.hypot(*(c - a))) & (w >= -h * np.hypot(*(b - a)))
            if tol: m &= fid[y0:y1, x0:x1] < 0
            if m.any(): fid[y0:y1, x0:x1][m] = f; bar[y0:y1, x0:x1][m] = np.stack([u[m], w[m]], 1)
    yy, xx = np.nonzero(fid >= 0); f = fid[yy, xx]; b = bar[yy, xx].astype(np.float64).clip(-.2, 1.2); w = np.stack([1 - b.sum(1), b[:, 0], b[:, 1]], 1); p = np.einsum('nk,nkc->nc', w, v[t[f]]); n = unit(np.einsum('nk,nkc->nc', w, vn[t[f]]))
    # найближче місце великої моделі, що дивиться в той самий бік
    bv = bvh(P, I); hit = np.empty(len(f), np.int64); hp = np.empty((len(f), 3)); pl, nn, fl = p.tolist(), n.tolist(), fnorm(P, I)[0].tolist()
    for i in range(len(pl)):
        q = bv.find_nearest(pl[i]); g, m = fl[q[2]], nn[i]
        if g[0] * m[0] + g[1] * m[1] + g[2] * m[2] < .25:
            bd = 1e9
            for r in bv.find_nearest_range(pl[i], q[3] + .012):
                g = fl[r[2]]; c = g[0] * m[0] + g[1] * m[1] + g[2] * m[2]; s = r[3] + (.02 if c < 0 else .006 if c < .25 else 0)
                if s < bd: bd = s; q = r
        hit[i] = q[2]; hp[i] = q[0]
    a, b, c = [P[I[hit, k]] for k in range(3)]; e0, e1, e2 = b - a, c - a, hp - a; d00, d01, d11, d20, d21 = dot(e0, e0), dot(e0, e1), dot(e1, e1), dot(e2, e0), dot(e2, e1); d = np.maximum(d00 * d11 - d01 * d01, 1e-24); u = ((d11 * d20 - d01 * d21) / d).clip(0, 1); w = ((d00 * d21 - d01 * d20) / d).clip(0, 1); w = np.stack([(1 - u - w).clip(0, 1), u, w], 1); ou = np.einsum('nk,nkc->nc', w, U[I[hit]]); on = unit(np.einsum('nk,nkc->nc', w, N[I[hit]]))
    def at(A): h, wd = A.shape[:2]; x, y = ou[:, 0] * wd - .5, ou[:, 1] * h - .5; i, j = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = (x - i)[:, None], (y - j)[:, None]; g = lambda j, i: A[j.clip(0, h - 1), i.clip(0, wd - 1)]; return (g(j, i) * (1 - fx) + g(j, i + 1) * fx) * (1 - fy) + (g(j + 1, i) * (1 - fx) + g(j + 1, i + 1) * fx) * fy
    nm = at(NM) * 2 - 1; T, B = frame(P[I], on, U[I], hit); tn = unit(on * nm[:, 2:].clip(.05) + T * nm[:, :1] - B * nm[:, 1:2])                                  # нормаль великої моделі в осях талісмана
    T, B = frame(v[t], n, uv, f); r = tn / np.maximum(dot(tn, n), .25)[:, None] - n; r -= n * dot(r, n)[:, None]; g11, g12, g22, r1, r2 = dot(T, T), dot(T, B), dot(B, B), dot(r, T), dot(r, B); d = np.maximum(g11 * g22 - g12 * g12, 1e-9); sx, sy = (r1 * g22 - r2 * g12) / d, (r2 * g11 - r1 * g12) / d; l = 1 / np.sqrt(1 + sx * sx + sy * sy)
    O = np.zeros((S, S, 7), np.float32); O[yy, xx] = np.concatenate([at(C), (sx * l)[:, None], (sy * l)[:, None], at(MR)[:, 1:2], np.ones((len(f), 1))], 1); say('картинки перенесено, точок', len(f)); return O

# ── 4. затінення, зрізи, запис ──
def fill(c, w):   # фарба за краєм островів, щоб на стиках не світилося тло
    L = [(c * w[..., None], w)]
    while L[-1][1].shape[0] > 1: c, w = L[-1]; h = w.shape[0] // 2; s = w.reshape(h, 2, h, 2).sum((1, 3)); L.append((c.reshape(h, 2, h, 2, -1).sum((1, 3)) * (np.minimum(1, s) / np.maximum(s, 1e-9))[..., None], np.minimum(1, s)))
    r = L[-1][0] / max(L[-1][1][0, 0], 1e-9)
    for c, w in L[-2::-1]: u = np.pad(np.repeat(np.repeat(r, 2, 0), 2, 1), ((1, 1), (1, 1), (0, 0)), 'edge'); u = (u[:-2] + 2 * u[1:-1] + u[2:]) / 4; u = (u[:, :-2] + 2 * u[:, 1:-1] + u[:, 2:]) / 4; r = c + u * (1 - w[..., None])
    return r
def webp(name, k, a, q):
    np.save(WORK + '_i.npy', (a.clip(0, 1) * 255).round().astype(np.uint8)); f = WORK + 't_%s_%s.webp' % (name, k); subprocess.run(['python', '-c', "import sys,numpy as np;from PIL import Image;i=Image.fromarray(np.load(sys.argv[1])).convert('RGB');i.save(sys.argv[2][:-4]+'png');i.save(sys.argv[2],quality=int(sys.argv[3]),method=6,use_sharp_yuv=True)", WORK + '_i.npy', f, q], check=True); return open(f, 'rb').read()
def order(T):   # обхід сусідніх трикутників: далі той, у кого найбільше щойно вживаних вершин
    L = T.tolist(); at = {}; done = [False] * len(L); out, last, when = [], [], {}; nxt = 0
    for i, t in enumerate(L):
        for q in t: at.setdefault(q, []).append(i)
    while len(out) < len(L):
        best, bs, n = -1, -1, len(out)
        for q in reversed(last[-24:]):
            for i in at[q]:
                if not done[i]:
                    s = sum(3 - min(2.9, (n - when[w]) / 10) for w in L[i] if w in when)
                    if s > bs: bs, best = s, i
        if best < 0:
            while done[nxt]: nxt += 1
            best = nxt
        done[best] = True; out.append(best); last += L[best]; when.update((w, n) for w in L[best])
    return np.array(out)
def encode(P, U, N, B, T):   # щоб gzip сервера стиснув сітку утричі: номер вершини — «скільки тому», решта — різниця з серединою вже відомого ребра, байти стовпцями. Читає unpack() у gl.js
    X = np.concatenate([P, U, N, B], 1).astype(np.int64); pr = np.zeros_like(X); seen, e = 0, []
    for t in T.tolist():
        for j in range(3):
            i = t[j]; e.append(seen - i)
            if i != seen: continue
            a, b = t[(j + 1) % 3], t[(j + 2) % 3]
            if a < seen and b < seen: pr[i] = (X[a] + X[b]) >> 1; pr[i, 8:] = X[a, 8:]
            elif i: pr[i] = X[a if a < seen else b if b < seen else i - 1]
            seen += 1
    e = np.array(e); d = X - pr; d[:, 5:8] = (d[:, 5:8] + 128) % 256 - 128; d = np.where(d < 0, -2 * d - 1, 2 * d); return np.concatenate([e & 255, e >> 8] + [q for k in range(5) for q in (d[:, k] & 255, d[:, k] >> 8)] + [d[:, k] & 255 for k in range(5, 11)]).astype(np.uint8).tobytes()
def foot(v, n=20):   # опуклий обрис згори: у n напрямах найдальша точка
    x, z = v[:, 0] * np.cos(YAW) + v[:, 2] * np.sin(YAW), v[:, 2] * np.cos(YAW) - v[:, 0] * np.sin(YAW); i = [int((x * np.cos(a) + z * np.sin(a)).argmax()) for a in np.arange(n) / n * 2 * np.pi]; i = [k for j, k in enumerate(i) if k != i[j - 1]]; return [[round(float(x[k]), 4), round(float(z[k]), 4)] for k in i]
def pack(name, lo, O, names, S=1024):
    v, t, uv, vn, lab = lo; o = mesh(v, t); m = o.data; m.polygons.foreach_set('use_smooth', np.ones(len(t), bool)); m.normals_split_custom_set_from_vertices(vn.tolist()); u = uv.copy(); u[:, :, 1] = 1 - u[:, :, 1]; m.uv_layers.new(name='u').data.foreach_set('uv', u.astype(np.float32).ravel())
    sc = bpy.context.scene; sc.world = bpy.data.worlds.new('w'); sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 96; sc.world.light_settings.distance = .30; mt = bpy.data.materials.new('a'); mt.use_nodes = True; im = bpy.data.images.new('ao', S, S, float_buffer=True); n = mt.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; mt.node_tree.nodes.active = n; m.materials.append(mt); bpy.ops.object.bake(type='AO', margin=0)
    ao = np.empty(S * S * 4, np.float32); im.pixels.foreach_get(ao); ao = ao.reshape(S, S, 4)[::-1]; ao = fill(ao[..., :1], (ao[..., 3] > 0).astype(np.float32))
    for k in range(2):
        for ax in (0, 1): ao = (np.roll(ao, 1, ax) + 2 * ao + np.roll(ao, -1, ax)) / 4
    half = lambda a: a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2, -1).sum((1, 3)); q = half(O * O[..., 6:]); w = (q[..., 6] > .9).astype(np.float32); q = fill(q[..., :6] / np.maximum(q[..., 6:], 1e-9), w); g = half(np.concatenate([q[..., 3:5] * .5 + .5, q[..., 5:6], ao], 2)) / 4
    i1 = webp(name, 'c', q[..., :3], QC); i2 = webp(name, 'n', np.concatenate([np.concatenate([g[..., 0], g[..., 1]], 1), np.concatenate([g[..., 2], g[..., 3]], 1)], 0), QN)
    # зрізи: кожну дірку, що лишиться в частині без сусідів, закриває віяло трикутників; середина — углиб, якраз так, щоб віяло не стирчало назовні
    E = {(t[f, i], t[f, (i + 1) % 3]): lab[f] for f in range(len(t)) for i in range(3)}; bl = bvh(v, t); cp, cn, ck = [], [], []
    def out(p): q = bl.find_nearest(Vector(p)); return (Vector(p) - q[0]).dot(q[1]) > .001
    for k in range(len(names)):
        ed = [(a, b) for (a, b), l in E.items() if l == k and E.get((b, a), k) != k]; par = {}
        def top(x):
            while par.setdefault(x, x) != x: x = par[x]
            return x
        for a, b in ed: par[top(a)] = top(b)
        G = {}
        for a, b in ed: G.setdefault(top(a), []).append((a, b))
        for es in G.values():
            es = np.array(es); c0 = v[es[:, 0]].mean(0); N = unit(np.cross(v[es[:, 1]] - c0, v[es[:, 0]] - c0).sum(0)); r = np.linalg.norm(v[es[:, 0]] - c0, axis=1).mean(); best = min((sum(out(v[a] * (1 - s) + (c0 - N * r * d) * s) for a in es[:, 0] for s in (.3, .65)), d) for d in (0, .12, .25, .4, .6, -.15)); c = c0 - N * r * best[1]
            for a, b in es: cp += [v[b], v[a], c]; cn += [N] * 3; ck += [k] * 3
    cap = len(t) * 3; p = np.concatenate([v[t].reshape(-1, 3), cp]); nn = np.concatenate([vn[t].reshape(-1, 3), cn]); u = np.concatenate([uv.reshape(-1, 2), np.zeros((len(cp), 2))]); part = np.concatenate([np.repeat(lab, 3), ck]); lo_, hi = p.min(0), p.max(0); ex = hi - lo_; mat = np.arange(len(p)) >= cap; ao = np.full(len(p), 127); ao[cap + 2::3] = 0      # у зрізу останнє число: 127 — край, 0 — середина
    X = np.concatenate([np.round((p - lo_) / ex * 8191), np.round(u.clip(0, 1) * 4095), np.clip(np.round(nn * 127), -127, 127), np.stack([part, mat, ao], 1)], 1).astype(np.int64); X, inv = np.unique(X, axis=0, return_inverse=True); T = inv.ravel().reshape(-1, 3); T = np.concatenate([T[:cap // 3][order(T[:cap // 3])], T[cap // 3:]])
    uq, fi = np.unique(T.ravel(), return_index=True); so = uq[np.argsort(fi)]; rk = np.empty(len(X), np.int64); rk[so] = np.arange(len(so)); T = rk[T]; X = X[so]; assert len(X) < 65536; G = encode(X[:, :3], X[:, 3:5], X[:, 5:8], X[:, 8:], T); R = lambda a: [round(float(z), 5) for z in a]; info = []
    for k in range(len(names)): a = p[part == k]; c = (a.min(0) + a.max(0)) / 2; info.append(dict(c=R(c), r=round(float(np.linalg.norm(a - c, axis=1).mean()), 4)))
    J = dict(step=16, enc=1, verts=len(X), index=int(T.size), cap=cap, min=R(lo_), ext=R(ex), foot=foot(v), parts=info, img=len(i1), img2=len(i2), names=names); h = json.dumps(J, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); f = os.path.join(OUT, 'toy_%s.chm' % name); B = b'CHM1' + struct.pack('<I', len(h)) + h + G + i1 + i2; open(f, 'wb').write(B)
    import gzip; say('OK', name, 'трикутників', len(t), '+ зрізи', len(cp) // 3, 'вершин', len(X), '· КБ: сітка', len(G) // 1024, 'колір', len(i1) // 1024, 'рельєф', len(i2) // 1024, 'разом', len(B) // 1024, 'gzip', len(gzip.compress(B, 8)) // 1024)

for name in [a for a in A if a in FILE] or list(FILE):
    print('──', name, flush=True); bpy.ops.wm.read_factory_settings(use_empty=True); src = source(name); P, N, U, I, K, L = src; f = WORK + 'solid_%s.npz' % name
    if '--keep' in A and os.path.exists(f): d = np.load(f); hv, ht = d['v'], d['t']
    else: hv, ht = solid(P, N, I); np.savez(f, v=hv, t=ht)
    lo = simplify(hv, ht, P, I, K, L); pack(name, lo, bake(lo, src, pictures(name)), [str(x) for x in L])
