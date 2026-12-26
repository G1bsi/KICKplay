# br3_scan.py — «сканер» матеріалів br3: будуємо поверхню як справжню геометрію на квадратній плитці й знімаємо її згори.
# Сам не запускається. У своєму скрипті blender/br3_*.py:
#   import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import br3_scan as S
#   rng = S.begin(size=2.0, res=2048, seed=7)              # порожня сцена; плитка [-size/2 .. size/2]², Z вгору; rng — numpy-генератор
#   m = S.Sh('stone'); n = m.noise(scale=40, detail=5); m.out(m.mix((.2,.18,.15),(.35,.32,.28),n), rough=.9, h=n*.001)
#   S.grid(S.fbm(1024, 6, 6, 1)*.02, m)                    # суцільне тло з карти висот (метри), шви сходяться
#   S.scatter(rng, [S.mesh('kamin', V, F, m)], 3000, zfun)  # або S.put(obj) для кожного об'єкта окремо
#   r = S.shoot(OUT + '/gravel')                            # → gravel_color/height/normal/rough/ao.png + gravel.json, r — ті самі карти numpy
# Запуск: bash .../scratchpad/br3/bl.sh blender/br3_xxx.py [аргументи]
# ПРАВИЛА БЕЗ ШВІВ: 1) усе, що стоїть у колекції TILE, саме повторюється на 8 сусідніх плитках — що вилазить за край, з'являється з іншого боку;
#   2) НЕ брати Object Info → Random і світові координати (на сусідній плитці вони інші). Випадковість — атрибут меша або ob['tint'];
#   3) шум на суцільних поверхнях — m.noise(torus=True) (періодичний) або карти S.fbm/S.voro; шум у координатах об'єкта безпечний завжди;
#   4) прозорих матеріалів не робити (AOV їх не розуміє) — тільки справжня геометрія; для листків/декалей: S.begin(..., alpha=True).
# Масив карти: [рядок][стовпець], рядок 0 — верх картинки (+Y). Нормаль: R = +X, G = +Y (OpenGL), B = +Z.
import numpy as np, math, os, json, time
try: import bpy; from mathutils import Vector, Matrix, Euler
except ImportError: bpy = None                          # звичайний python: працюють лише карти numpy (fbm, voro, blur…) і read/write
P = dict(size=2., res=2048, alpha=False, tile=None, t0=time.time())

# ---------- сцена ----------
def gpu(samples=64):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            p.compute_device_type = t; p.get_devices(); on = [d for d in p.devices if d.type == t]
            for d in p.devices: d.use = d.type == t
            if on: s.cycles.device = 'GPU'; break
        except Exception: pass
    s.cycles.samples = samples; s.cycles.use_adaptive_sampling = False
def begin(size=2., res=2048, seed=1, alpha=False):
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; gpu()
    P.update(size=float(size), res=int(res), alpha=alpha, t0=time.time(), aov=set())
    c = bpy.data.collections.new('TILE'); s.collection.children.link(c); P['tile'] = c
    w = bpy.data.worlds.new('w'); s.world = w; return np.random.default_rng(seed)
def log(*a): print('[scan %5.1fs]' % (time.time() - P['t0']), *a, flush=True)
def put(ob):                                            # об'єкт — у плитку
    if ob.name not in P['tile'].objects: P['tile'].objects.link(ob)
    return ob
def mesh(name, V, F, mat=None, smooth=False, attrs=None, uv=None, link=True):
    """Меш із numpy: V (n,3), F (m,3|4) або список граней; attrs = {'tint': (n,)|(n,3)}; uv (n,2) — по вершинах"""
    me = bpy.data.meshes.new(name); V = np.asarray(V, 'f4').reshape(-1, 3)
    if isinstance(F, np.ndarray):
        F = F.astype('i4'); k = F.shape[1]; me.vertices.add(len(V)); me.vertices.foreach_set('co', V.ravel()); me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.ravel())
        me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, F.size, k, dtype='i4')); me.update(calc_edges=True)
    else: me.from_pydata(V.tolist(), [], [list(f) for f in F]); me.update()
    for a, v in (attrs or {}).items():
        v = np.asarray(v, 'f4')
        if v.ndim == 1: me.attributes.new(a, 'FLOAT', 'POINT').data.foreach_set('value', v)
        else: me.attributes.new(a, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', v.ravel())
    if uv is not None:
        li = np.empty(len(me.loops), 'i4'); me.loops.foreach_get('vertex_index', li); me.uv_layers.new(name='UV').data.foreach_set('uv', np.asarray(uv, 'f4')[li].ravel())
    if smooth: me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    if mat is not None: me.materials.append(mat.mat if isinstance(mat, Sh) else mat)
    ob = bpy.data.objects.new(name, me); return put(ob) if link else ob
def join_mesh(name, parts, mat=None, smooth=True, link=True):
    """Один меш із багатьох шматків [(V, F, {атрибут: число | (3,) | масив по вершинах})] — швидко для тисяч камінців/цеглин"""
    n = 0; VV, FF, AA = [], [], {}; keys = {k for p in parts for k in (p[2] if len(p) > 2 else {})}
    def full(v, m):
        v = np.asarray(v, 'f4')
        if v.ndim == 0: return np.full(m, v, 'f4')
        return np.broadcast_to(v, (m, 3)).copy() if v.shape == (3,) and m != 3 else v
    for p in parts:
        V = np.asarray(p[0], 'f4'); VV.append(V); FF.append(np.asarray(p[1], 'i4') + n); n += len(V); a = p[2] if len(p) > 2 else {}
        for k in keys: AA.setdefault(k, []).append(full(a.get(k, 0.), len(V)))
    return mesh(name, np.concatenate(VV), np.concatenate(FF), mat, smooth, {k: np.concatenate(v) for k, v in AA.items()}, link=link)
def grid(h, mat, name='base', z=0., attrs=None):
    """Суцільна поверхня з періодичної карти висот h[n][n] (метри); attrs — карти того ж розміру"""
    h = np.asarray(h, 'f4'); n = h.shape[0]; S = P['size']; c = (np.arange(n + 1)) / n * S - S / 2
    H = np.pad(h, ((0, 1), (0, 1)), mode='wrap'); X, Y = np.meshgrid(c, -c); V = np.stack([X, Y, H + z], -1).reshape(-1, 3)
    i = np.arange(n * (n + 1)).reshape(n, n + 1)[:, :-1].ravel(); F = np.stack([i, i + n + 1, i + n + 2, i + 1], -1)
    A = {k: np.pad(np.asarray(v, 'f4'), ((0, 1), (0, 1)), mode='wrap').ravel() for k, v in (attrs or {}).items()}
    return mesh(name, V, F, mat, True, A)
def at(a, x, y):                                        # значення періодичної карти a в точці (x, y) плитки, метри
    n = a.shape[0]; S = P['size']; u = (np.asarray(x) + S / 2) / S * n; v = (S / 2 - np.asarray(y)) / S * n; i = np.floor(u).astype(int); j = np.floor(v).astype(int); fu, fv = u - i, v - j
    g = lambda a_, j_, i_: a_[j_ % n, i_ % n]
    return (g(a, j, i) * (1 - fu) + g(a, j, i + 1) * fu) * (1 - fv) + (g(a, j + 1, i) * (1 - fu) + g(a, j + 1, i + 1) * fu) * fv
def inst(src, loc, rot=(0, 0, 0), scale=1., **props):   # копія зі спільним мешем; props → ob['tint'] тощо (у матеріалі m.oattr('tint'))
    o = bpy.data.objects.new(src.name, src.data); o.location = loc; o.rotation_euler = rot; o.scale = (scale,) * 3 if np.isscalar(scale) else scale
    for k, v in props.items(): o[k] = float(v) if np.isscalar(v) else [float(q) for q in v]
    return put(o)
def scatter(rng, src, n, z=0., scale=(.8, 1.2), tilt=.2, mind=0., pts=None, props=None):
    """n копій випадкових src по плитці з повтором через край. z — число або f(x, y); mind — найменша відстань (м); props = f(i) → {…}. Повертає [(об'єкт, x, y)]"""
    S = P['size']; pts = poisson(rng, n, mind) if pts is None else pts; out = []
    for i, (x, y) in enumerate(pts):
        o = src[rng.integers(len(src))]; zz = z(x, y) if callable(z) else z; k = rng.uniform(*scale)
        out.append((inst(o, (x, y, zz), (rng.normal(0, tilt), rng.normal(0, tilt), rng.uniform(0, 6.2832)), k, tint=rng.random(), **(props(i) if props else {})), x, y))
    return out
def poisson(rng, n, mind=0.):                           # до n випадкових точок не ближче mind (через край теж)
    S = P['size']
    if mind <= 0: return rng.uniform(-S / 2, S / 2, (n, 2))
    m = max(1, int(S / mind)); cell = {}; out = []
    for _ in range(n * 12):
        if len(out) >= n: break
        p = rng.uniform(0, S, 2); a, b = int(p[0] / S * m), int(p[1] / S * m); ok = True
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for q in cell.get(((a + i) % m, (b + j) % m), ()):
                    d = np.abs(p - q); d = np.minimum(d, S - d)
                    if d @ d < mind * mind: ok = False
        if ok: cell.setdefault((a, b), []).append(p); out.append(p)
    return np.array(out) - S / 2

# ---------- періодичні карти (numpy, n×n) ----------
def _f2(f): return (f, f) if np.isscalar(f) else f
def pnoise(n, f, seed=0):                               # градієнтний шум ≈ -1..1; f — клітинок на плитку (число або (по X, по Y))
    fx, fy = (max(1, int(round(q))) for q in _f2(f)); r = np.random.default_rng([seed, fx, fy, 77]); a = r.uniform(0, 2 * np.pi, (fy, fx)); gx, gy = np.cos(a).astype('f4'), np.sin(a).astype('f4')
    x = (np.arange(n, dtype='f4') + .5) / n * fx; y = (np.arange(n, dtype='f4') + .5) / n * fy; xi, yi = x.astype(int), y.astype(int); xf, yf = (x - xi)[None], (y - yi)[:, None]
    fd = lambda t: t * t * t * (t * (t * 6 - 15) + 10); u, v = fd(xf), fd(yf); x1, y1 = (xi + 1) % fx, (yi + 1) % fy
    d = lambda iy, ix, dx, dy: gx[iy][:, ix] * dx + gy[iy][:, ix] * dy
    a0 = d(yi, xi, xf, yf); a1 = d(yi, x1, xf - 1, yf); b0 = d(y1, xi, xf, yf - 1); b1 = d(y1, x1, xf - 1, yf - 1); a0 += (a1 - a0) * u; b0 += (b1 - b0) * u; return (a0 + (b0 - a0) * v) * 1.5
def fbm(n, f, octaves=6, seed=0, gain=.5, lac=2, ridged=False):
    """Сума октав, ≈ -1..1. f — клітинок на плитку на першій октаві (або пара (X, Y) для витягнутого шуму)"""
    fx, fy = _f2(f); o = np.zeros((n, n), 'f4'); a, s = 1., 0.
    for i in range(octaves):
        if max(fx, fy) > n / 2: break
        q = pnoise(n, (fx, fy), seed * 131 + i); o += a * ((1 - 2 * np.abs(q)) if ridged else q); s += a; a *= gain; fx *= lac; fy *= lac
    return o / max(s, 1e-6) * (1. if ridged else 1.6)
def voro(n, f, seed=0, jit=1.):
    """Комірки Вороного: (F1, F2, випадкове число комірки 0..1), відстані — у частках розміру комірки"""
    fx, fy = (max(1, int(round(q))) for q in _f2(f)); r = np.random.default_rng([seed, fx, fy, 5]); px, py, idv = (r.random((fy, fx), 'f4') for _ in range(3)); px, py = .5 + (px - .5) * jit, .5 + (py - .5) * jit
    x = (np.arange(n, dtype='f4') + .5) / n * fx; y = (np.arange(n, dtype='f4') + .5) / n * fy; xi, yi = x.astype(int), y.astype(int); xf, yf = (x - xi)[None], (y - yi)[:, None]
    d1 = np.full((n, n), 9., 'f4'); d2 = d1.copy(); idm = np.zeros((n, n), 'f4')
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            a, b = (yi + j) % fy, (xi + i) % fx; dx = px[a][:, b] + i - xf; dy = py[a][:, b] + j - yf; d = dx * dx + dy * dy; m = d < d1
            d2 = np.where(m, d1, np.minimum(d2, d)); idm = np.where(m, idv[a][:, b], idm); d1 = np.where(m, d, d1)
    return np.sqrt(d1), np.sqrt(d2), idm
def warp(a, dx, dy):                                    # зсув карти на dx, dy (у пікселях, карти того ж розміру) з повтором
    n, m = a.shape[:2]; X = np.arange(m, dtype='f4')[None] + dx; Y = np.arange(n, dtype='f4')[:, None] + dy; i = np.floor(X).astype(int); j = np.floor(Y).astype(int); u, v = X - i, Y - j
    if a.ndim == 3: u, v = u[..., None], v[..., None]
    i0, i1, j0, j1 = i % m, (i + 1) % m, j % n, (j + 1) % n; return ((a[j0, i0] * (1 - u) + a[j0, i1] * u) * (1 - v) + (a[j1, i0] * (1 - u) + a[j1, i1] * u) * v).astype('f4')
def blur(a, px):                                        # розмиття Гауса з повтором, px — сигма в пікселях (число або (X, Y))
    sx, sy = _f2(px); fy = np.fft.fftfreq(a.shape[0])[:, None]; fx = np.fft.rfftfreq(a.shape[1])[None]
    k = np.exp(-2 * np.pi ** 2 * ((fx * sx) ** 2 + (fy * sy) ** 2)); g = lambda q: np.fft.irfft2(np.fft.rfft2(q) * k, q.shape).astype('f4')
    return g(a) if a.ndim == 2 else np.stack([g(a[..., i]) for i in range(a.shape[2])], -1)
def dist(mask, maxd=None):                              # відстань (пікселі) до найближчого True з повтором через край
    n, m = mask.shape; Y, X = np.mgrid[0:n, 0:m].astype('i4'); BX = np.where(mask, X, -99999); BY = np.where(mask, Y, -99999); st = 1
    lim = maxd or max(n, m) / 2
    while st * 2 < lim: st *= 2
    best = np.where(mask, 0., 1e12).astype('f4'); steps = []
    while st >= 1: steps.append(st); st //= 2
    for st in steps + [1]:
        for j in (-st, 0, st):
            for i in (-st, 0, st):
                if not (i or j): continue
                bx, by = np.roll(BX, (j, i), (0, 1)), np.roll(BY, (j, i), (0, 1)); ok = bx > -9999; dx = np.abs(X - bx); dy = np.abs(Y - by); dx = np.minimum(dx, m - dx); dy = np.minimum(dy, n - dy)
                d = np.where(ok, dx.astype('f4') ** 2 + dy.astype('f4') ** 2, 1e12); q = d < best; best = np.where(q, d, best); BX = np.where(q, bx, BX); BY = np.where(q, by, BY)
    return np.sqrt(best)
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def lerp(a, b, t):                                      # змішування; кольори (3,) або (n,n,3), t — карта n×n
    a, b, t = np.asarray(a, 'f4'), np.asarray(b, 'f4'), np.asarray(t, 'f4')
    if t.ndim == 2 and max(a.ndim, b.ndim) != 2 and (a.shape[-1:] == (3,) or b.shape[-1:] == (3,)): t = t[..., None]
    return a + (b - a) * t
def nrm(h, px):                                         # нормалі з карти висот (метри), px — розмір пікселя в метрах
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * px); dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * px); k = 1 / np.sqrt(dx * dx + dy * dy + 1); return np.stack([-dx * k, -dy * k, k], -1)
def cavity(h, px, r):                                   # > 0 у западинах, < 0 на гребенях; r — радіус у метрах, результат у метрах
    return blur(h, r / px) - h
def lin(c): c = np.asarray(c, 'f4'); return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def srgb(c): c = np.clip(np.asarray(c, 'f4'), 0, 1); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def hexc(s): return tuple(float(q) for q in lin([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)]))    # 'a08870' → лінійний колір

# ---------- матеріали: короткий запис виразів ----------
class X:                                                # вираз: сокет ноди з арифметикою
    def __init__(s, m, k): s.m, s.k = m, k
    def _o(s, op, b, r=False): return s.m.math(op, b, s) if r else s.m.math(op, s, b)
    def __add__(s, b): return s._o('ADD', b)
    __radd__ = __add__
    def __sub__(s, b): return s._o('SUBTRACT', b)
    def __rsub__(s, b): return s._o('SUBTRACT', b, True)
    def __mul__(s, b): return s._o('MULTIPLY', b)
    __rmul__ = __mul__
    def __truediv__(s, b): return s._o('DIVIDE', b)
    def __pow__(s, b): return s._o('POWER', b)
    def __neg__(s): return s._o('MULTIPLY', -1.)
class Sh:
    """Матеріал. Числа — float або X, кольори — (r,g,b) лінійні або X. Наприкінці обов'язково out()"""
    def __init__(s, name): s.mat = bpy.data.materials.new(name); s.mat.use_nodes = True; s.t = s.mat.node_tree; s.t.nodes.clear(); s._c = {}
    def set(s, k, v):
        if isinstance(v, X): s.t.links.new(v.k, k)
        elif hasattr(k.default_value, '__len__'):
            n = len(k.default_value); v = (v,) * 3 if np.isscalar(v) else tuple(float(q) for q in v); k.default_value = (v + (1.,) * 4)[:n]
        else: k.default_value = float(v)
    def node(s, typ, inp=None, **props):
        n = s.t.nodes.new(typ)
        for a, v in props.items(): setattr(n, a, v)
        for a, v in (inp or {}).items(): s.set(n.inputs[a], v)
        return n
    def math(s, op, a, b=None, c=None, clamp=False):
        n = s.node('ShaderNodeMath', operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            if v is not None: s.set(n.inputs[i], v)
        return X(s, n.outputs[0])
    def clamp(s, a): return s.math('ADD', a, 0., clamp=True)
    def min(s, a, b): return s.math('MINIMUM', a, b)
    def max(s, a, b): return s.math('MAXIMUM', a, b)
    def abs(s, a): return s.math('ABSOLUTE', a)
    def sin(s, a): return s.math('SINE', a)
    def ss(s, a, b, x):                                 # smoothstep(a, b, x); a > b — навпаки
        if not isinstance(a, X) and not isinstance(b, X) and a > b: return 1. - s.ss(b, a, x)
        n = s.node('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP'); s.set(n.inputs[0], x); s.set(n.inputs[1], a); s.set(n.inputs[2], b); return X(s, n.outputs[0])
    def rng(s, x, a, b, c=0., d=1.):                    # лінійно a..b → c..d з обрізанням
        n = s.node('ShaderNodeMapRange'); [s.set(n.inputs[i], v) for i, v in enumerate((x, a, b, c, d))]; return X(s, n.outputs[0])
    def mixf(s, a, b, f): n = s.node('ShaderNodeMix', data_type='FLOAT'); s.set(n.inputs[0], f); s.set(n.inputs[2], a); s.set(n.inputs[3], b); return X(s, n.outputs[0])
    def mix(s, a, b, f, mode='MIX'): n = s.node('ShaderNodeMix', data_type='RGBA', blend_type=mode); s.set(n.inputs[0], f); s.set(n.inputs[6], a); s.set(n.inputs[7], b); return X(s, n.outputs[2])
    def mul(s, c, f): n = s.node('ShaderNodeVectorMath', operation='SCALE'); s.set(n.inputs[0], c); s.set(n.inputs[3], f); return X(s, n.outputs[0])   # колір × число
    def ramp(s, f, stops, mode='LINEAR'):               # stops = [(0., колір), …]
        n = s.node('ShaderNodeValToRGB'); r = n.color_ramp; r.interpolation = mode
        while len(r.elements) < len(stops): r.elements.new(.5)
        for e, (p, c) in zip(r.elements, sorted(stops)): e.position = p; e.color = tuple(c) + (1.,)
        s.set(n.inputs[0], f); return X(s, n.outputs[0])
    def hsv(s, c, h=.5, sat=1., val=1.): n = s.node('ShaderNodeHueSaturation', {'Hue': h, 'Saturation': sat, 'Value': val, 'Color': c}); return X(s, n.outputs[0])
    def attr(s, name, vec=False, kind='GEOMETRY'): n = s.node('ShaderNodeAttribute', attribute_name=name, attribute_type=kind); return X(s, n.outputs['Vector' if vec else 'Fac'])
    def oattr(s, name, vec=False): return s.attr(name, vec, 'OBJECT')      # ob['tint'] = …
    def co(s, kind='Object'): return X(s, s.node('ShaderNodeTexCoord').outputs[kind])
    def sep(s, v): n = s.node('ShaderNodeSeparateXYZ'); s.set(n.inputs[0], v); return [X(s, q) for q in n.outputs]
    def vec(s, x, y, z=0.): n = s.node('ShaderNodeCombineXYZ'); [s.set(n.inputs[i], v) for i, v in enumerate((x, y, z))]; return X(s, n.outputs[0])
    def map(s, v, scale=(1, 1, 1), loc=(0, 0, 0)):      # масштаб і зсув вектора; loc може бути X
        n = s.node('ShaderNodeVectorMath', operation='MULTIPLY_ADD'); s.set(n.inputs[0], v); s.set(n.inputs[1], scale); s.set(n.inputs[2], loc); return X(s, n.outputs[0])
    def _tor(s, asp=(1, 1)):                            # пласка координата на 4D-торі: шум по ній періодичний і без спотворень
        if ('t', asp) not in s._c:
            k = 2 * math.pi / P['size']; x, y, z = s.sep(X(s, s.node('ShaderNodeNewGeometry').outputs['Position'])); r = 1 / k; u, v = x * k, y * k; ax, ay = asp
            s._c['t', asp] = (s.vec(s.math('COSINE', u) * r * ax, s.sin(u) * r * ax, s.math('COSINE', v) * r * ay), s.sin(v) * r * ay)
        return s._c['t', asp]
    def noise(s, vec=None, scale=10., detail=4., rough=.5, dist=0., seed=0., torus=None, asp=(1, 1), raw=False):
        """fbm 0..1. scale — деталей на метр. torus=True — періодичний по плитці (asp — розтяг по X, Y); інакше vec (типово координати об'єкта)"""
        torus = vec is None if torus is None else torus
        if torus: v, w = s._tor(asp); n = s.node('ShaderNodeTexNoise', noise_dimensions='4D'); s.set(n.inputs['Vector'], v); s.set(n.inputs['W'], w + seed * 7.31)
        else: n = s.node('ShaderNodeTexNoise', noise_dimensions='4D'); s.set(n.inputs['Vector'], vec if vec is not None else s.co()); s.set(n.inputs['W'], seed * 7.31 if not isinstance(seed, X) else seed * 7.31)
        for a, v in (('Scale', scale), ('Detail', detail), ('Roughness', rough), ('Distortion', dist)): s.set(n.inputs[a], v)
        f = X(s, n.outputs[0]); return f if raw else s.rng(f, .25, .75)
    def voro(s, vec=None, scale=10., seed=0., feature='F1', out='Distance', torus=None, asp=(1, 1), rnd=1.):
        torus = vec is None if torus is None else torus; n = s.node('ShaderNodeTexVoronoi', voronoi_dimensions='4D', feature=feature)
        if torus: v, w = s._tor(asp); s.set(n.inputs['Vector'], v); s.set(n.inputs['W'], w + seed * 7.31)
        else: s.set(n.inputs['Vector'], vec if vec is not None else s.co()); s.set(n.inputs['W'], seed * 7.31)
        s.set(n.inputs['Scale'], scale); s.set(n.inputs['Randomness'], rnd); return X(s, n.outputs[out])
    def tex(s, a, vec=None, name='map', interp='Cubic', color=False):
        """Карта numpy (n,n) або (n,n,3) по плитці (vec — свої UV 0..1); color=False — значення X, True — колір"""
        im = image(name, a); n = s.node('ShaderNodeTexImage', interpolation=interp, extension='REPEAT'); n.image = im
        if vec is None: vec = s.map(X(s, s.node('ShaderNodeNewGeometry').outputs['Position']), (1 / P['size'],) * 2 + (0,), (.5, .5, 0))
        s.set(n.inputs[0], vec); return X(s, n.outputs[0]) if color or np.ndim(a) == 3 else s.sep(X(s, n.outputs[0]))[0]
    def ao(s, d=.02, samples=8, inside=False): n = s.node('ShaderNodeAmbientOcclusion', {'Distance': d}, samples=samples, inside=inside); return X(s, n.outputs['AO'])
    def out(s, color, rough=.9, metal=0., h=None, bump=1., extra=None):
        """color — колір без світла, h — дрібний рельєф у метрах (іде в нормаль і в карту висот), extra — своя маска (карта 'x') або {'ім'я': X|число, …} — окремі карти"""
        b = s.node('ShaderNodeBsdfPrincipled', {'Base Color': color, 'Roughness': rough, 'Metallic': metal})
        if h is not None: n = s.node('ShaderNodeBump', {'Height': h, 'Distance': 1., 'Strength': bump}); s.t.links.new(n.outputs[0], b.inputs['Normal'])
        o = s.node('ShaderNodeOutputMaterial'); s.t.links.new(b.outputs[0], o.inputs[0])
        ex = extra if isinstance(extra, dict) else {'x': extra if extra is not None else 0.}; P.setdefault('aov', set()).update(ex)
        for a, v, c in [('c', color, 1), ('r', rough, 0), ('m', metal, 0), ('h', h if h is not None else 0., 0)] + [(k, q, 0) for k, q in ex.items()]:
            n = s.node('ShaderNodeOutputAOV', aov_name=a); s.set(n.inputs['Color' if c else 'Value'], v)
        s.P = b; return s
def image(name, a):                                     # numpy (рядок 0 — верх) → картинка Blender без перетворень кольору
    a = np.asarray(a, 'f4'); n, m = a.shape[:2]; im = bpy.data.images.new(name, m, n, alpha=False, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    q = np.ones((n, m, 4), 'f4'); q[..., :3] = a[..., None] if a.ndim == 2 else a[..., :3]; im.pixels.foreach_set(q[::-1].ravel()); im.update(); return im

# ---------- зйомка ----------
def write(path, a, bits=8):                             # PNG 8/16 біт; a — 0..1, (n,m) або (n,m,3|4)
    a = np.clip(np.nan_to_num(np.asarray(a, 'f4')), 0, 1); k = 65535 if bits == 16 else 255; q = np.ascontiguousarray((a * k + .5).astype('u2' if bits == 16 else 'u1')); q = q[..., None] if q.ndim == 2 else q
    if bpy is None: import cv2; ok, b = cv2.imencode('.png', q if q.shape[2] == 1 else q[..., [2, 1, 0] + [3] * (q.shape[2] == 4)]); b.tofile(path); return
    import OpenImageIO as oi
    o = oi.ImageOutput.create(path); o.open(path, oi.ImageSpec(q.shape[1], q.shape[0], q.shape[2], 'uint16' if bits == 16 else 'uint8')); o.write_image(q); o.close()
def read(path):                                         # PNG → float 0..1
    if bpy is None:
        import cv2; a = cv2.imdecode(np.fromfile(path, 'u1'), cv2.IMREAD_UNCHANGED); a = a.astype('f4') / (65535 if a.dtype == np.uint16 else 255)
        return a if a.ndim == 2 else a[..., [2, 1, 0] + [3] * (a.shape[2] == 4)]
    import OpenImageIO as oi
    i = oi.ImageInput.open(path); s = i.spec(); a = np.asarray(i.read_image(0, 0, 0, s.nchannels, 'float'), 'f4').reshape(s.height, s.width, s.nchannels); i.close(); return a[..., 0] if s.nchannels == 1 else a
def _repeat():                                          # 8 сусідніх плиток — екземпляри колекції
    S = P['size']; c = bpy.context.scene.collection
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            if (i or j) and not bpy.data.objects.get('rep%d%d' % (i, j)):
                e = bpy.data.objects.new('rep%d%d' % (i, j), None); e.instance_type = 'COLLECTION'; e.instance_collection = P['tile']; e.location = (i * S, j * S, 0); c.objects.link(e)
def maps(samples=64, ao_dist=.06, res=None, repeat=True, top=20., size=None, center=(0, 0)):
    """Зняти плитку: словник карт numpy — color (лінійний), height (метри), normal (-1..1), rough, metal, ao, x, alpha"""
    s = bpy.context.scene; S = size or P['size']; n = res or P['res']; rx, ry = (n, n) if np.isscalar(n) else n; gpu(samples); s.cycles.max_bounces = 0; s.cycles.use_denoising = False
    s.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'; s.cycles.filter_width = 1.3; s.render.film_transparent = True
    if repeat and not P['alpha']: _repeat()
    vl = bpy.context.view_layer; vl.use_pass_position = vl.use_pass_normal = vl.use_pass_ambient_occlusion = True; have = {a.name for a in vl.aovs}
    own = sorted(P.get('aov', set()) - {'x'})
    for a, t in [('c', 'COLOR'), ('r', 'VALUE'), ('m', 'VALUE'), ('h', 'VALUE'), ('x', 'VALUE')] + [(k, 'VALUE') for k in own]:
        if a not in have: q = vl.aovs.add(); q.name = a; q.type = t
    s.world.light_settings.distance = ao_dist
    cd = bpy.data.cameras.new('cam'); cd.type = 'ORTHO'; cd.ortho_scale = S; cd.clip_start = .001; cd.clip_end = top * 2; cd.sensor_fit = 'HORIZONTAL'; co = bpy.data.objects.new('cam', cd); s.collection.objects.link(co); co.location = (center[0], center[1], top); s.camera = co
    r = s.render; r.resolution_x, r.resolution_y, r.resolution_percentage = rx, ry, 100; i = r.image_settings
    try: i.media_type = 'MULTI_LAYER_IMAGE'
    except Exception: pass
    i.file_format = 'OPEN_EXR_MULTILAYER'; i.color_depth = '32'; i.exr_codec = 'NONE'; tmp = os.path.join(bpy.app.tempdir, 'scan%d.exr' % os.getpid()); r.filepath = tmp; r.use_file_extension = False
    log('render', rx, 'x', ry, 'spp', samples); bpy.ops.render.render(write_still=True); bpy.data.objects.remove(co)
    import OpenEXR
    ch = {}
    with OpenEXR.File(tmp, separate_channels=True) as f:
        for p in f.parts:
            for k, v in p.channels.items(): ch[k if '.' in k else (p.name() or '') + '.' + k] = np.array(v.pixels, 'f4')
    os.remove(tmp); g = lambda pas, c: next(v for k, v in ch.items() if k.endswith('.' + pas + '.' + c))
    val = lambda a: next((v for k, v in ch.items() if k.split('.')[-2:-1] == [a] and k.split('.')[-1] in ('X', 'V', 'Y', 'R')), np.zeros((ry, rx), 'f4'))
    al = g('Combined', 'A'); k = 1 / np.maximum(al, 1e-4); col = np.stack([g('c', q) for q in 'RGB'], -1) * k[..., None]
    aok = next(q for q in ch if '.AO.' in q or 'Ambient Occlusion' in q); ao = next(v for q, v in ch.items() if q.rsplit('.', 1)[0] == aok.rsplit('.', 1)[0] and q.endswith('.R')) * k
    N = np.stack([g('Normal', q) for q in 'XYZ'], -1); N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-6)
    return dict(color=col, height=(g('Position', 'Z') + val('h')) * k, normal=N, rough=val('r') * k, metal=val('m') * k, x=val('x') * k, ao=np.clip(ao, 0, 1), alpha=np.clip(al, 0, 1), px=S / rx, **{q: val(q) * k for q in own})
def save(out, m, hrange=None, meta=None):
    """Записати карти: <out>_color.png (sRGB), _height.png (16 біт), _normal, _rough, _ao (+ _metal, _alpha якщо не порожні) і <out>.json"""
    os.makedirs(os.path.dirname(out), exist_ok=True); h = m['height']; ok = m['alpha'] > .5; lo, hi = hrange or ((float(h[ok].min()), float(h[ok].max())) if ok.any() else (0., 1.)); hi = max(hi, lo + 1e-6)
    write(out + '_color.png', srgb(m['color'])); write(out + '_height.png', (h - lo) / (hi - lo), 16); write(out + '_normal.png', m['normal'] * .5 + .5); write(out + '_rough.png', m['rough']); write(out + '_ao.png', m['ao'])
    if m['metal'].max() > .02: write(out + '_metal.png', m['metal'])
    if m['alpha'].min() < .98: write(out + '_alpha.png', m['alpha'])
    c = m['color'][ok] if ok.any() else m['color'].reshape(-1, 3); L = c @ np.array([.2126, .7152, .0722], 'f4')
    j = dict(size=P['size'], res=int(h.shape[0]), height_min=lo, height_max=hi, albedo=[round(float(q), 4) for q in c.mean(0)], lum=round(float(L.mean()), 4), lum_p1=round(float(np.percentile(L, 1)), 4), lum_p99=round(float(np.percentile(L, 99)), 4), rough=round(float(m['rough'][ok].mean()), 3) if ok.any() else 0, **(meta or {}))
    json.dump(j, open(out + '.json', 'w'), indent=1); log('saved', os.path.basename(out), j); return j
def shoot(out, samples=64, ao_dist=.06, post=None, meta=None, **kw):   # зняти, за потреби обробити post(m) → m, записати
    m = maps(samples, ao_dist, **kw); m = (post(m) or m) if post else m; save(out, m, meta=meta); return m
def seam(m):                                            # перевірка шва: стрибок на краю / звичайний стрибок між сусідами; поруч — 99-й відсоток того ж усередині плитки (шва нема, якщо перше ≤ другого)
    o = {}
    for k in ('color', 'height'):
        a = m[k] if m[k].ndim == 3 else m[k][..., None]
        for ax, nm in ((1, 'x'), (0, 'y')): d = np.abs(np.roll(a, 1, ax) - a).mean(axis=(1 - ax, 2)); r = d / max(float(np.median(d)), 1e-9); o[k + '_' + nm] = (round(float(r[0]), 2), round(float(np.percentile(r[1:], 99)), 2))
    log('seam', o); return o
def beauty(path, loc=(0, -1.6, 1.1), target=(0, 0, 0), fov=45, res=(1280, 720), az=230, el=32, samples=96):
    """Знімок самої геометрії під сонцем гри (для порівняння з готовою текстурою)"""
    s = bpy.context.scene; gpu(samples); s.cycles.max_bounces = 6; s.cycles.use_denoising = True; s.render.film_transparent = False; _repeat(); w = s.world; w.use_nodes = True; b = next(q for q in w.node_tree.nodes if q.type == 'BACKGROUND'); b.inputs[0].default_value = (.5, .62, .8, 1); b.inputs[1].default_value = .75
    d = bpy.data.lights.new('sun', 'SUN'); d.energy = 4.6; d.color = (1, .84, .64); d.angle = math.radians(.9); o = bpy.data.objects.new('sun', d); s.collection.objects.link(o); e, a = math.radians(el), math.radians(az)
    o.rotation_euler = (-Vector((math.cos(e) * math.sin(a), math.cos(e) * math.cos(a), math.sin(e)))).to_track_quat('-Z', 'Y').to_euler()
    c = bpy.data.cameras.new('c'); c.sensor_fit = 'HORIZONTAL'; c.angle = math.radians(fov); c.clip_start = .01; k = bpy.data.objects.new('c', c); s.collection.objects.link(k); k.location = loc; k.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); s.camera = k
    r = s.render; r.resolution_x, r.resolution_y, r.resolution_percentage = res[0], res[1], 100; i = r.image_settings
    try: i.media_type = 'IMAGE'
    except Exception: pass
    i.file_format = 'PNG'; i.color_depth = '8'; s.view_settings.view_transform = 'AgX'; r.filepath = path; bpy.ops.render.render(write_still=True); bpy.data.objects.remove(k); bpy.data.objects.remove(o); log('beauty', path)
