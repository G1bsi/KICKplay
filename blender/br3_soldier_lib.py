# br3_soldier_lib.py — спільне для бійця br3: скелет, SDF-ліплення (OpenVDB), сітки numpy, світло й знімки.
# Сам не запускається: exec(open(...).read()) з br3_soldier*.py та br3_anim.py. Осі Blender: X праворуч, Y уперед, Z угору.
import bpy, math, os, sys, time, json
import numpy as np
import openvdb as vdb
from mathutils import Vector, Matrix, Quaternion

SCR = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3'
OUT = os.environ.get('BR3_SOLDIER', SCR + '/art/soldier'); WORK = OUT + '/work'; SHOTS = OUT + '/shots'
for _d in (OUT, WORK, SHOTS): os.makedirs(_d, exist_ok=True)
T0 = time.time()
def log(*a): print('[%6.1f]' % (time.time() - T0), *a, flush=True)
def V(*a): return np.array(a, float)
def nrm(v): v = np.asarray(v, float); return v / max(1e-12, np.linalg.norm(v))
def nrm2(a): return a / np.maximum(1e-12, np.linalg.norm(a, axis=-1, keepdims=True))
def sst(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mir(p): p = np.array(p, float); p[..., 0] *= -1; return p

# ── скелет: поза спокою = розслаблена «А» (лікті ~35°, коліна ~14°), щоб згини в іграх ішли в обидва боки від середини ──
J = {}
J['hips'] = V(0, 0, .960); J['spine'] = V(0, .002, 1.060); J['chest'] = V(0, -.012, 1.215); J['neck'] = V(0, -.030, 1.490); J['head'] = V(0, -.008, 1.585); J['top'] = V(0, 0, 1.80)
J['clavR'] = V(.022, .012, 1.455); J['armR'] = V(.186, -.022, 1.452)
J['foreR'] = J['armR'] + .292 * nrm(V(.588, .1405, -.797)); J['handR'] = J['foreR'] + .255 * nrm(V(.3446, .672, -.6557))
J['fingR'] = J['handR'] + .092 * nrm(V(.27, .70, -.66)); J['tipR'] = J['fingR'] + .08 * nrm(V(.10, .60, -.79))
J['thighR'] = V(.094, 0, .925); J['shinR'] = J['thighR'] + .425 * nrm(V(.0872, .1558, -.984)); J['footR'] = J['shinR'] + .412 * nrm(V(.0523, -.113, -.992))
_f = nrm(V(math.sin(math.radians(9)), math.cos(math.radians(9)), 0)); J['toeR'] = V(*(J['footR'][:2] + .135 * _f[:2]), .036); J['toeEndR'] = V(*(J['toeR'][:2] + .085 * _f[:2]), .034)
FOOT_DIR = _f
for _k in [k for k in J if k.endswith('R')]: J[_k[:-1] + 'L'] = mir(J[_k])
# ім'я, батько, голова, хвіст
BONES = [('hips', None, 'hips', 'spine'), ('spine', 'hips', 'spine', 'chest'), ('chest', 'spine', 'chest', 'neck'), ('neck', 'chest', 'neck', 'head'), ('head', 'neck', 'head', 'top')]
for _s in 'LR': BONES += [('clav' + _s, 'chest', 'clav' + _s, 'arm' + _s), ('arm' + _s, 'clav' + _s, 'arm' + _s, 'fore' + _s), ('fore' + _s, 'arm' + _s, 'fore' + _s, 'hand' + _s), ('hand' + _s, 'fore' + _s, 'hand' + _s, 'fing' + _s), ('fing' + _s, 'hand' + _s, 'fing' + _s, 'tip' + _s)]
for _s in 'LR': BONES += [('thigh' + _s, 'hips', 'thigh' + _s, 'shin' + _s), ('shin' + _s, 'thigh' + _s, 'shin' + _s, 'foot' + _s), ('foot' + _s, 'shin' + _s, 'foot' + _s, 'toe' + _s), ('toe' + _s, 'foot' + _s, 'toe' + _s, 'toeEnd' + _s)]

# ── SDF ──
class Grid:
    """щільна сітка відстаней; кожна фігура рахується лише у своєму вікні"""
    def __init__(s, lo, hi, h, bg=.05):
        s.lo = np.array(lo, float); s.h = h; s.n = np.ceil((np.array(hi, float) - s.lo) / h).astype(int) + 1; s.d = np.full(s.n, bg, np.float32); s.bg = bg
        s.ax = [(s.lo[i] + np.arange(s.n[i]) * h).astype(np.float32) for i in range(3)]
    def win(s, lo, hi, m=.03):
        a = np.clip(np.floor((np.array(lo) - m - s.lo) / s.h).astype(int), 0, s.n); b = np.clip(np.ceil((np.array(hi) + m - s.lo) / s.h).astype(int) + 1, 0, s.n); return tuple(slice(a[i], b[i]) for i in range(3))
    def xyz(s, w): return s.ax[0][w[0]][:, None, None], s.ax[1][w[1]][None, :, None], s.ax[2][w[2]][None, None, :]
    def put(s, w, d, k=0., op='u'):
        a = s.d[w]
        if a.size == 0: return s
        d = np.broadcast_to(d, a.shape)
        if op == 'u': r = smin(a, d, k)
        elif op == 's': r = -smin(-a, d, k)          # відняти
        elif op == 'i': r = -smin(-a, -d, k)
        s.d[w] = r.astype(np.float32); return s
    def ell(s, c, r, k=.02, rot=None, op='u'):
        c, r = np.array(c, float), np.array(r, float); R = r.max() if rot is not None else r; w = s.win(c - R, c + R, max(.012, k * 1.2)); return s.put(w, sd_ell(s.xyz(w), c, r, rot), k, op)
    def cone(s, a, b, r1, r2, k=.02, sc=None, op='u'):
        a, b = np.array(a, float), np.array(b, float); r = max(r1, r2) * (max(sc[0], sc[1], 1) if sc else 1); w = s.win(np.minimum(a, b) - r, np.maximum(a, b) + r, max(.012, k * 1.2)); return s.put(w, sd_cone(s.xyz(w), a, b, r1, r2, sc), k, op)
    def sph(s, c, r, k=.02, op='u'): return s.cone(c, np.array(c, float) + V(0, 0, 1e-4), r, r, k, None, op)
    def box(s, c, b, r=.004, k=0., rot=None, op='u'):
        c, b = np.array(c, float), np.array(b, float); R = np.full(3, np.linalg.norm(b)) if rot is not None else b; w = s.win(c - R, c + R, max(.012, k * 1.2)); return s.put(w, sd_box(s.xyz(w), c, b, r, rot), k, op)
    def path(s, pts, r, k=.004, op='u'):
        r = np.broadcast_to(np.array(r, float), (len(pts),))
        for i in range(len(pts) - 1): s.cone(pts[i], pts[i + 1], r[i], r[i + 1], k, None, op)
        return s
    def mesh(s, iso=0.):
        g = vdb.FloatGrid(1.); g.copyFromArray(s.d); p, t, q = g.convertToPolygons(isovalue=iso, adaptivity=0.); return p.astype(np.float64) * s.h + s.lo, outw(p, q.astype(np.int64))
    def at(s, P, d=None):
        """трилінійна вибірка в точках"""
        A = s.d if d is None else d; q = (P - s.lo) / s.h; q = np.clip(q, 0, np.array(A.shape) - 1.001); i = q.astype(int); f = q - i; r = 0
        for a in (0, 1):
            for b in (0, 1):
                for c in (0, 1): r = r + A[i[:, 0] + a, i[:, 1] + b, i[:, 2] + c] * ((f[:, 0] if a else 1 - f[:, 0]) * (f[:, 1] if b else 1 - f[:, 1]) * (f[:, 2] if c else 1 - f[:, 2]))
        return r
    def grad(s, P, e=None):
        e = e or s.h; g = np.stack([s.at(P + V(*(e if i == j else 0 for j in range(3)))) - s.at(P - V(*(e if i == j else 0 for j in range(3)))) for i in range(3)], 1); return nrm2(g)
def outw(P, F):
    """нормалі назовні: додатний об'єм"""
    a, b, c, d = (P[F[:, i]].astype(float) for i in range(4)); v = (np.einsum('ij,ij->i', a, np.cross(b, c)) + np.einsum('ij,ij->i', a, np.cross(c, d))).sum(); return F if v > 0 else F[:, ::-1]
def smin(a, b, k):
    if k <= 0: return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * h * k * (1 / 6.)
def rotm(ax, ang): return np.array(Matrix.Rotation(math.radians(ang), 3, Vector(ax)))
def frame(z, up=(0, 0, 1)):
    """матриця 3×3 зі стовпцями x,y,z; z уздовж осі, y близько до up"""
    z = nrm(z); x = np.cross(np.array(up, float), z); x = nrm(x) if np.linalg.norm(x) > 1e-6 else nrm(np.cross(V(0, 1, 0), z)); return np.stack([x, np.cross(z, x), z], 1)
def loc(P, c, rot):
    x, y, z = P[0] - np.float32(c[0]), P[1] - np.float32(c[1]), P[2] - np.float32(c[2])
    if rot is None: return x, y, z
    m = np.asarray(rot, np.float32); return tuple(x * m[0, i] + y * m[1, i] + z * m[2, i] for i in range(3))   # стовпці rot — осі фігури
def sd_ell(P, c, r, rot=None):
    x, y, z = loc(P, c, rot); r = np.asarray(r, np.float32); k0 = np.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2); k1 = np.sqrt((x / r[0] ** 2) ** 2 + (y / r[1] ** 2) ** 2 + (z / r[2] ** 2) ** 2)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
def sd_cone(P, a, b, r1, r2, sc=None):
    """круглий конус; sc=(sx,sy,up): сплющення перерізу вздовж осей рамки"""
    a, b = np.asarray(a, float), np.asarray(b, float); m = 1.
    if sc: F = frame(b - a, sc[2] if len(sc) > 2 else (0, 1, 0)); x, y, z = loc(P, a, F); L = np.linalg.norm(b - a); x = x / sc[0]; y = y / sc[1]; m = min(sc[0], sc[1]); m = (m + 1) / 2 if m < 1 else m; q2 = x * x + y * y; yy = z
    else: ba = (b - a); L = np.linalg.norm(ba); u = ba / L; x, y, z = loc(P, a, None); yy = x * np.float32(u[0]) + y * np.float32(u[1]) + z * np.float32(u[2]); q2 = np.maximum(x * x + y * y + z * z - yy * yy, 0)
    q = np.sqrt(q2); s_ = (r1 - r2) / L; c_ = math.sqrt(max(1e-9, 1 - s_ * s_)); k = q * -s_ + yy * c_                  # 2D: бічна поверхня між двома колами
    d = np.where(k < 0, np.sqrt(q2 + yy * yy) - r1, np.where(k > c_ * L, np.sqrt(q2 + (yy - L) ** 2) - r2, q * c_ + yy * s_ - r1)); return d * m
def sd_box(P, c, b, r=.004, rot=None):
    x, y, z = loc(P, c, rot); x, y, z = np.abs(x) - (b[0] - r), np.abs(y) - (b[1] - r), np.abs(z) - (b[2] - r)
    return np.sqrt(np.maximum(x, 0) ** 2 + np.maximum(y, 0) ** 2 + np.maximum(z, 0) ** 2) + np.minimum(np.maximum(x, np.maximum(y, z)), 0) - r

# ── сітки ──
def new_mesh(name, P, F, smooth=True, col=None):
    me = bpy.data.meshes.new(name); F = F if isinstance(F, list) else np.asarray(F)
    if isinstance(F, np.ndarray):
        n, k = F.shape; me.vertices.add(len(P)); me.vertices.foreach_set('co', np.asarray(P, np.float32).ravel()); me.loops.add(n * k); me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel()); me.polygons.add(n); me.polygons.foreach_set('loop_start', np.arange(0, n * k, k, dtype=np.int32)); me.update(calc_edges=True)
    else: me.from_pydata([tuple(p) for p in P], [], [tuple(int(i) for i in f) for f in F])
    if smooth: me.shade_smooth()
    o = bpy.data.objects.new(name, me); (col or bpy.context.scene.collection).objects.link(o); return o
def get_co(me, key='vertices'): a = np.empty(len(getattr(me, key)) * 3, np.float32); getattr(me, key).foreach_get('co', a); return a.reshape(-1, 3).astype(float)
def set_co(me, P): me.vertices.foreach_set('co', np.asarray(P, np.float32).ravel()); me.update()
def eval_co(o):
    d = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(d); m = e.to_mesh(); a = get_co(m); e.to_mesh_clear(); return a
def faces_of(me):
    n = len(me.polygons); ls = np.empty(n, np.int32); me.polygons.foreach_get('loop_start', ls); lt = np.empty(n, np.int32); me.polygons.foreach_get('loop_total', lt); vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi); return ls, lt, vi
def edges_of(F): F = np.asarray(F); k = F.shape[1]; e = np.concatenate([F[:, [i, (i + 1) % k]] for i in range(k)]); e.sort(1); return np.unique(e, axis=0)
def vnormals(P, F):
    F = np.asarray(F); a = P[F[:, 2]] - P[F[:, 0]]; b = P[F[:, 3 if F.shape[1] > 3 else 1]] - P[F[:, 1 if F.shape[1] > 3 else 0]]; fn = np.cross(a, b) if F.shape[1] > 3 else np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    N = np.zeros_like(P)
    for i in range(F.shape[1]):
        for c in range(3): N[:, c] += np.bincount(F[:, i], fn[:, c], len(P))
    return nrm2(N)
class Lap:
    """швидке згладжування за ребрами"""
    def __init__(s, n, E, w=None): s.n = n; s.E = E; s.w = np.ones(len(E)) if w is None else w; s.deg = np.bincount(E[:, 0], s.w, n) + np.bincount(E[:, 1], s.w, n); s.deg[s.deg == 0] = 1
    def avg(s, A):
        A2 = A if A.ndim > 1 else A[:, None]; R = np.zeros_like(A2, dtype=float)
        for c in range(A2.shape[1]): R[:, c] = np.bincount(s.E[:, 0], A2[s.E[:, 1], c] * s.w, s.n) + np.bincount(s.E[:, 1], A2[s.E[:, 0], c] * s.w, s.n)
        R /= s.deg[:, None]; return R if A.ndim > 1 else R[:, 0]
    def smooth(s, A, it, l=.5, m=None, taubin=False):
        A = A.astype(float).copy(); m = 1. if m is None else (m[:, None] if A.ndim > 1 else m)
        for i in range(it): A += (s.avg(A) - A) * l * m; A += (s.avg(A) - A) * (-l * 1.04 * m) if taubin else 0
        return A
def noise3(P, scale, seed=0, octaves=3):
    """гладкий шум −1..1 у точках (значення на ґратці, квінтична інтерполяція)"""
    rng = np.random.RandomState(1000 + seed); T = rng.rand(4096).astype(np.float32) * 2 - 1; R = 0; amp = 1; tot = 0; Q = P * scale
    for o in range(octaves):
        i = np.floor(Q).astype(np.int64); f = Q - i; f = f * f * f * (f * (f * 6 - 15) + 10); r = 0
        for a in (0, 1):
            for b in (0, 1):
                for c in (0, 1): h = ((i[:, 0] + a) * 73856093 ^ (i[:, 1] + b) * 19349663 ^ (i[:, 2] + c) * 83492791 ^ (o * 7919 + seed * 104729)) & 4095; r = r + T[h] * (f[:, 0] if a else 1 - f[:, 0]) * (f[:, 1] if b else 1 - f[:, 1]) * (f[:, 2] if c else 1 - f[:, 2])
        R = R + r * amp; tot += amp; amp *= .5; Q = Q * 2.03 + 17.3
    return R / tot * 1.6
def save(name, **kw): np.savez(WORK + '/' + name + '.npz', **kw)
def load(name): return dict(np.load(WORK + '/' + name + '.npz', allow_pickle=True))

# ── сцена ──
def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
exec(open(SCR + '/art/look.py', encoding='utf-8').read())
def mat(name, col, rough=.85, metal=0., spec=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if spec is not None: b.inputs['Specular IOR Level'].default_value = spec
    return m
def ground(col=(.17, .15, .11)): o = new_mesh('ground', [(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], np.array([[0, 1, 2, 3]])); o.data.materials.append(mat('ground', col, .95)); return o

# ── ваги кісток і пози (лінійне зважування; повороти задаються у світових осях пози спокою навколо голови кістки) ──
BI = {b[0]: i for i, b in enumerate(BONES)}; PAR = [BI[b[1]] if b[1] else -1 for b in BONES]; HEAD = np.array([J[b[2]] for b in BONES])
def seg_d(P, a, b): ab = b - a; t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1); return np.linalg.norm(P - a - t[:, None] * ab, axis=1)
def past(P, a, j, b, w, sh=0.):
    """частка «за суглобом» j (a — попередня точка, b — наступна), ширина переходу ±w"""
    n = nrm(nrm(j - a) + nrm(b - j)); return sst(-w + sh, w + sh, (P - j) @ n)
def skinw(P, part=None):
    """ваги (n × кістки); part: None — вгадати, 'armR'… 'trunk' — примусово"""
    n = len(P); W = np.zeros((n, len(BONES))); z = P[:, 2]
    dt = np.minimum(seg_d(P, V(0, -.01, .95), V(0, -.015, 1.40)) - .135, seg_d(P, V(0, -.03, 1.46), V(0, 0, 1.75)) - .06); rest = np.ones(n)
    for s in 'RL':
        A, E, H, K, T = (J[k + s] for k in ('arm', 'fore', 'hand', 'fing', 'tip')); C = J['clav' + s]; sg = 1 if s == 'R' else -1
        da = np.minimum(np.minimum(seg_d(P, A, E) - .055, seg_d(P, E, H) - .04), seg_d(P, H, T) - .03)
        a = sst(-.035, .035, dt - da) * sst(.02, .10, P[:, 0] * sg) if part is None else (np.ones(n) if part == 'arm' + s else np.zeros(n))
        a = a * past(P, J['neck'] + V(.05 * sg, 0, -.05), A, E, .075, -.005)                                    # плече
        e, h, f = past(P, A, E, H, .042), past(P, E, H, K, .028), past(P, H, K, T, .016)
        W[:, BI['arm' + s]] = a * (1 - e); W[:, BI['fore' + s]] = a * e * (1 - h); W[:, BI['hand' + s]] = a * e * h * (1 - f); W[:, BI['fing' + s]] = a * e * h * f
        c = (1 - a) * sst(.045, .165, P[:, 0] * sg) * sst(1.27, 1.42, z) * .75; W[:, BI['clav' + s]] = c; rest = rest - a - c
        Hp, Kn, An, To, Te = (J[k + s] for k in ('thigh', 'shin', 'foot', 'toe', 'toeEnd'))
        side = sst(-.022, .022, P[:, 0] * sg); l = side * (1 - sst(-.085, .075, (P - Hp) @ nrm(V(.0, -.10, 1)) + .015 * np.abs(P[:, 1]) / .1)) * (dt > -9)
        if part is not None and part.startswith('arm'): l = l * 0
        elif part is None: l = l * (1 - sst(-.02, .02, dt - da) * (z > .8) * (np.abs(P[:, 0]) > .2))
        k, a2, t = past(P, Hp, Kn, An, .048), past(P, Kn, An, An + V(0, 0, -.1), .030), sst(-.018, .022, (P - To) @ FOOT_DIR * 1.)
        W[:, BI['thigh' + s]] = l * (1 - k); W[:, BI['shin' + s]] = l * k * (1 - a2); W[:, BI['foot' + s]] = l * k * a2 * (1 - t); W[:, BI['toe' + s]] = l * k * a2 * t; rest = rest - l
    rest = np.maximum(rest, 0); s1, s2, s3, s4 = sst(J['spine'][2] - .06, J['spine'][2] + .06, z), sst(J['chest'][2] - .07, J['chest'][2] + .07, z), sst(J['neck'][2] - .012, J['neck'][2] + .05, z), sst(J['head'][2] - .025, J['head'][2] + .03, z + .25 * P[:, 1])
    for b, w in (('hips', 1 - s1), ('spine', s1 * (1 - s2)), ('chest', s1 * s2 * (1 - s3)), ('neck', s1 * s2 * s3 * (1 - s4)), ('head', s1 * s2 * s3 * s4)): W[:, BI[b]] += rest * w
    return W / np.maximum(1e-9, W.sum(1, keepdims=True))
def mats(rot, root=(0, 0, 0)):
    """rot: {кістка: Matrix/np 3×3}; повертає (кістки × 4 × 4) матриць шкіри"""
    M = []
    for i, b in enumerate(BONES):
        R = np.eye(4); R[:3, :3] = np.asarray(rot.get(b[0], np.eye(3))); h = HEAD[i]; R[:3, 3] = h - R[:3, :3] @ h
        if PAR[i] < 0: R[:3, 3] += np.array(root, float); M.append(R)
        else: M.append(M[PAR[i]] @ R)
    return np.array(M)
def lbs(P, W, M): A = np.einsum('nb,bij->nij', W, M); return np.einsum('nij,nj->ni', A[:, :3, :3], P) + A[:, :3, 3]
ELB = {s: nrm(np.cross(nrm(J['fore' + s] - J['arm' + s]), nrm(J['hand' + s] - J['fore' + s]))) for s in 'LR'}          # вісь ліктя
KNE = {s: nrm(np.cross(nrm(J['shin' + s] - J['thigh' + s]), nrm(J['foot' + s] - J['shin' + s]))) for s in 'LR'}        # вісь коліна

# ── сітки-викрійки: клітинки з точками й UV, поділ на 4, тканина Blender ──
def subdiv(P, F, UV=None, tags=None):
    """поділ чотирикутників: старі вершини лишаються першими; UV — за кутами граней; tags — вершинні ознаки (усереднення)"""
    E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 3]], F[:, [3, 0]]]); Es = np.sort(E, 1); U, inv = np.unique(Es, axis=0, return_inverse=True); inv = inv.ravel(); n, m = len(P), len(F)
    ei = [n + inv[i * m:(i + 1) * m] for i in range(4)]; c = n + len(U) + np.arange(m); mix = lambda A: np.concatenate([A, (A[U[:, 0]] + A[U[:, 1]]) / 2, A[F].mean(1)])
    Q = np.concatenate([np.stack([F[:, 0], ei[0], c, ei[3]], 1), np.stack([ei[0], F[:, 1], ei[1], c], 1), np.stack([c, ei[1], F[:, 2], ei[2]], 1), np.stack([ei[3], c, ei[2], F[:, 3]], 1)]); R = [mix(P), Q]
    if UV is not None: a, b, c_, d = (UV[:, i] for i in range(4)); ab, bc, cd, da, o = (a + b) / 2, (b + c_) / 2, (c_ + d) / 2, (d + a) / 2, UV.mean(1); R.append(np.concatenate([np.stack([a, ab, o, da], 1), np.stack([ab, b, bc, o], 1), np.stack([o, bc, c_, cd], 1), np.stack([da, o, cd, d], 1)]))
    if tags is not None: R.append({k: mix(v.astype(float)) for k, v in tags.items()})
    return R
def catmull(P, F, it=1):
    """гладкий поділ Катмулла–Кларка з тим самим порядком вершин, що й subdiv"""
    for _ in range(it):
        E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 3]], F[:, [3, 0]]]); Es = np.sort(E, 1); U, inv, cnt = np.unique(Es, axis=0, return_inverse=True, return_counts=True); inv = inv.ravel(); n, m = len(P), len(F); fc = P[F].mean(1); fs = np.zeros((len(U), 3)); fi = np.tile(np.arange(m), 4)
        for c in range(3): fs[:, c] = np.bincount(inv, fc[fi, c], len(U))
        mid = (P[U[:, 0]] + P[U[:, 1]]) / 2; bd = cnt == 1; ep = np.where(bd[:, None], mid, (P[U[:, 0]] + P[U[:, 1]] + fs) / 4); val = np.bincount(F.ravel(), minlength=n).astype(float); Q = np.zeros((n, 3)); R = np.zeros((n, 3)); ne = np.bincount(U.ravel(), minlength=n).astype(float)
        for c in range(3): Q[:, c] = np.bincount(F.ravel(), np.repeat(fc[:, c], 4), n) / np.maximum(val, 1); R[:, c] = np.bincount(U.ravel(), np.repeat(mid[:, c], 2), n) / np.maximum(ne, 1)
        vp = (Q + 2 * R + (val - 3)[:, None] * P) / np.maximum(val, 1)[:, None]; be = U[bd]; onb = np.zeros(n, bool); onb[be.ravel()] = True; B = np.zeros((n, 3)); bc = np.bincount(be.ravel(), minlength=n)
        for c in range(3): B[:, c] = np.bincount(be.ravel(), np.repeat(((P[be[:, 0]] + P[be[:, 1]]) / 2)[:, c], 2), n)
        vp[onb] = (B[onb] / bc[onb][:, None] + P[onb]) / 2; nP = np.concatenate([vp, ep, fc]); ei = [n + inv[i * m:(i + 1) * m] for i in range(4)]; c = n + len(U) + np.arange(m)
        F = np.concatenate([np.stack([F[:, 0], ei[0], c, ei[3]], 1), np.stack([ei[0], F[:, 1], ei[1], c], 1), np.stack([c, ei[1], F[:, 2], ei[2]], 1), np.stack([ei[3], c, ei[2], F[:, 3]], 1)]); P = nP
    return P, F
def boundary(F): E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 3]], F[:, [3, 0]]]); E.sort(1); U, c = np.unique(E, axis=0, return_counts=True); return U[c == 1]
def shape_keys(o, seq):
    """seq: [(кадр, точки)] — рух сітки ламаною"""
    o.shape_key_add(name='b')
    for i, (f, P) in enumerate(seq):
        k = o.shape_key_add(name='k%d' % i); k.data.foreach_set('co', np.asarray(P, np.float32).ravel()); k.slider_min = 0; k.slider_max = 1
        for ff, v in ([(seq[i - 1][0], 0.)] if i else []) + [(f, 1.)] + ([(seq[i + 1][0], 0.)] if i + 1 < len(seq) else []): k.value = v; k.keyframe_insert('value', frame=ff)
    act = o.data.shape_keys.animation_data.action
    try:
        cur = act.fcurves
    except AttributeError: cur = [c for l in act.layers for st in l.strips for cb in st.channelbags for c in cb.fcurves]
    for c in cur:
        for kp in c.keyframe_points: kp.interpolation = 'LINEAR'
def cloth(P0, F, pin, seq, colliders, frames, mass=.3, stiff=20, shear=6, bend=.6, air=1., q=6, dist=.003, selfd=.003, damp=5, fric=5, grav=1., pressure=0., snap=(), shrink=None, rest=None, cq=3, comp=None, bdamp=.5):
    """симуляція тканини Blender; pin — вага закріплення; seq — рух закріплених точок; colliders: [(P,F,seq)]"""
    s = bpy.context.scene; s.frame_start = 1; s.frame_end = frames; s.render.fps = 25
    for i, (cp, cf, cs) in enumerate(colliders):
        c = new_mesh('col%d' % i, cp, cf)
        if cs: shape_keys(c, cs)
        c.modifiers.new('c', 'COLLISION'); c.collision.thickness_outer = dist; c.collision.thickness_inner = .02; c.collision.cloth_friction = fric; c.collision.damping = .2
    o = new_mesh('cloth', P0, F)
    if seq: shape_keys(o, seq)
    g = o.vertex_groups.new(name='pin')
    for w in np.unique(np.round(pin, 2)):
        if w > 0: g.add([int(i) for i in np.nonzero(np.round(pin, 2) == w)[0]], float(w), 'REPLACE')
    m = o.modifiers.new('cl', 'CLOTH'); c = m.settings; c.quality = q; c.mass = mass; c.air_damping = air; c.bending_model = 'ANGULAR'; c.tension_stiffness = stiff; c.compression_stiffness = stiff if comp is None else comp; c.shear_stiffness = shear; c.bending_stiffness = bend
    c.tension_damping = damp; c.compression_damping = damp; c.shear_damping = damp; c.bending_damping = bdamp; c.vertex_group_mass = 'pin'; c.pin_stiffness = 1.; c.effector_weights.gravity = grav
    if pressure: c.use_pressure = True; c.uniform_pressure_force = pressure
    if shrink is not None:
        g2 = o.vertex_groups.new(name='shr'); mx, mn = shrink.max(), shrink.min(); t = (shrink - mn) / max(1e-9, mx - mn)
        for w in np.unique(np.round(t, 2)):
            g2.add([int(i) for i in np.nonzero(np.round(t, 2) == w)[0]], float(w), 'REPLACE')
        c.vertex_group_shrink = 'shr'; c.shrink_min = float(mn); c.shrink_max = float(mx)
    if rest is not None:
        if not o.data.shape_keys: o.shape_key_add(name='b')
        rk = o.shape_key_add(name='rest'); rk.data.foreach_set('co', np.asarray(rest, np.float32).ravel()); rk.value = 0; c.rest_shape_key = rk
    k = m.collision_settings; k.use_collision = True; k.distance_min = dist; k.collision_quality = cq; k.use_self_collision = selfd > 0; k.self_distance_min = max(selfd, .001); k.self_friction = 5
    R = {}; t = time.time()
    for f in range(1, frames + 1):
        s.frame_set(f)
        if f in snap: R[f] = eval_co(o)
        if f % 10 == 0: P = eval_co(o); log('кадр', f, 'с/кадр %.2f' % ((time.time() - t) / f), 'bbox', P.min(0).round(2), P.max(0).round(2)); assert np.isfinite(P).all()
    R[frames] = eval_co(o); return R
