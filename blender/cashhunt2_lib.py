# cashhunt2_lib.py — спільне для моделей нового Cash Hunt: затінення променями, «знос» ребер, запис .chm (читає public/cashhunt2/gl.js → mesh()).
# Вершина — 20 байтів: місце u16×3, частина u8, матеріал u8, нормаль s8×3, затінення s8 (0…127), uv u16×2, знос u8, запас 3.
import bpy, json, struct, os, math, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'cashhunt2'))

def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def corners(ob):   # трикутники сітки з нормалями кутів і uv: (місця, нормалі, uv, матеріал) по куту; осі — вже «вгору y, до нас z»
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); me.calc_loop_triangles(); n = len(me.loop_triangles)
    L = np.empty(n * 3, np.int32); me.loop_triangles.foreach_get('loops', L); V = np.empty(n * 3, np.int32); me.loop_triangles.foreach_get('vertices', V); M = np.empty(n, np.int32); me.loop_triangles.foreach_get('material_index', M)
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); W = np.array(ob.matrix_world, np.float32); co = co @ W[:3, :3].T + W[:3, 3]
    nr = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', nr); nr = nr.reshape(-1, 3) @ np.linalg.inv(W[:3, :3]); nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-9)
    uv = np.zeros((len(me.loops), 2), np.float32)
    if me.uv_layers.active: q = np.empty(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', q); uv = q.reshape(-1, 2)
    ax = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
    # знос: наскільки вершина опукла відносно сусідів
    e = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); vn = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('normal', vn); vn = vn.reshape(-1, 3); raw = co; d = raw[e[:, 0]] - raw[e[:, 1]]; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    s = np.zeros(len(co)); c = np.zeros(len(co)); np.add.at(s, e[:, 0], (vn[e[:, 0]] * d).sum(1)); np.add.at(s, e[:, 1], -(vn[e[:, 1]] * d).sum(1)); np.add.at(c, e[:, 0], 1); np.add.at(c, e[:, 1], 1); wear = np.clip(s / np.maximum(c, 1) / .30, 0, 1)
    return dict(p=ax(co)[V], n=ax(nr)[L], uv=uv[L], m=np.repeat(M, 3), w=wear[V])

def shade(p, n, tri_p, rays=40, far=.6, seed=3):   # затінення в точках p з нормалями n сіткою трикутників tri_p
    bv = BVHTree.FromPolygons([Vector(v) for v in tri_p.reshape(-1, 3)], [(i, i + 1, i + 2) for i in range(0, len(tri_p), 3)]); r = np.random.default_rng(seed); o = np.ones(len(p), np.float32)
    for i in range(len(p)):
        N = Vector(n[i]); P = Vector(p[i]) + N * .006; h = 0
        for k in range(rays):
            z = r.random() ** .5; a = r.random() * 6.2832; q = (1 - z * z) ** .5; t = N.orthogonal().normalized(); b = N.cross(t); d = (N * z + t * (q * math.cos(a)) + b * (q * math.sin(a))); hit = bv.ray_cast(P, d, far)
            if hit[0] is not None: h += 1 - hit[3] / far * .6
        o[i] = 1 - h / rays
    return o

def write(name, parts, extra=None, image=None, ao_rays=40, far=.6, soft=0):   # parts: [(частина, dict від corners, матеріал або None)]
    P = np.concatenate([c['p'] for _, c, _ in parts]); N = np.concatenate([c['n'] for _, c, _ in parts]); U = np.concatenate([c['uv'] for _, c, _ in parts]); W = np.concatenate([c['w'] for _, c, _ in parts])
    K = np.concatenate([np.full(len(c['p']), k) for k, c, _ in parts]); M = np.concatenate([c['m'] if m is None else np.full(len(c['p']), m) for _, c, m in parts])
    lo, hi = P.min(0), P.max(0); ex = np.maximum(hi - lo, 1e-6); q = np.zeros((len(P), 20), np.uint8)
    q[:, 0:6] = np.round((P - lo) / ex * 65535).astype('<u2').view(np.uint8).reshape(-1, 6); q[:, 6] = K; q[:, 7] = M; q[:, 8:11] = np.clip(np.round(N * 30) * 4, -127, 127).astype(np.int8).view(np.uint8).reshape(-1, 3)
    q[:, 12:16] = np.round(np.clip(U, 0, 1) * 65535).astype('<u2').view(np.uint8).reshape(-1, 4); q[:, 16] = np.round(W * 255)
    u, first, inv = np.unique(q.view('V20').ravel(), return_index=True, return_inverse=True); ordr = np.argsort(first); rank = np.empty(len(ordr), np.int64); rank[ordr] = np.arange(len(ordr)); idx = rank[inv.ravel()]; pick = first[ordr]; q = q[pick]
    ao = shade(P[pick], N[pick], P, ao_rays, far); ao = soft + (1 - soft) * ao; q[:, 11] = np.clip(np.round(ao * 127), 0, 127)
    t = idx.reshape(-1, 3); t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]; assert len(q) < 65536
    info = []
    for k in range(int(K.max()) + 1): a = P[K == k]; c = (a.min(0) + a.max(0)) / 2; info.append(dict(c=[round(float(x), 4) for x in c], r=round(float(np.linalg.norm(a - c, axis=1).mean()), 4)))
    J = dict(verts=len(q), index=int(t.size), min=[round(float(x), 5) for x in lo], ext=[round(float(x), 5) for x in ex], parts=info, img=len(image) if image else 0); J.update(extra or {})
    h = json.dumps(J, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); path = os.path.join(OUT, name)
    with open(path, 'wb') as f: f.write(b'CHM1' + struct.pack('<I', len(h)) + h + q.tobytes() + t.astype('<u2').tobytes() + (image or b''))
    print('OK', name, 'трикутників', len(t), 'вершин', len(q), 'КБ', round(os.path.getsize(path) / 1024, 1), 'ao', round(float(ao.mean()), 2))
