# -*- coding: utf-8 -*-
# Батл Рояль — ВЛАСНІ моделі бійця й автомата (замість «Soldier (Mixamo)» і «HK 416» зі Sketchfab). Зроблено з нуля за мірками старих.
#   python tools/br_textures_fighter.py                                                        → текстури в blender/src
#   E:/Blender/blender.exe -b --factory-startup --python blender/br_fighter.py                 → blender/src/own_body.glb, own_gun.glb
#   E:/Blender/blender.exe -b --factory-startup --python blender/br_soldier3.py -- --own       → public/models/br/soldier4.glb, fpgun4.glb
# Тіло — одразу в позі «Т» і мірках br_soldier3.py: зріст 1.81, обличчям до −Y, вісь рук y=.06 z=1.47, пальці прямі (згинає той скрипт).
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SRC = os.path.join(ROOT, 'blender', 'src')
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
random.seed(4); TAU = math.tau
# клаптик атласу: x, y (згори), ширина, висота в пікселях, пікселів на метр
BODY = dict(fabric=(0, 0, 640, 640, 512), molle=(640, 0, 384, 242, 512), nylon=(640, 244, 384, 140, 512), rubber=(640, 384, 384, 192, 512), helmet=(0, 640, 384, 288, 512), bal=(384, 768, 256, 160, 512),
            glove=(640, 640, 256, 192, 700), sole=(768, 576, 256, 64, 512), lens=(640, 576, 128, 64, 512), metal=(896, 640, 64, 64, 512), eyes=(384, 640, 256, 128, 0))
GUNR = dict(poly=(0, 0, 512, 512, 1500), metal=(512, 0, 512, 512, 1500), rubber=(0, 512, 512, 256, 1500), steel=(512, 512, 256, 256, 1000), edge=(768, 512, 128, 128, 600), hole=(896, 512, 128, 128, 600), brass=(768, 640, 128, 128, 600))
def sgnp(v, p): return math.copysign(abs(v) ** p, v)

class Mesh:
    def __init__(s, reg): s.reg = reg; s.nobev = False; s.v = []; s.f = []; s.uv = []; s.r = []
    def px(s, r, u, v):
        x, y, w, h, k = s.reg[r]; a = min(max(u * k, 2), w - 2); b = min(max(v * k, 2), h - 2); return ((x + a) / 1024, 1 - (y + b) / 1024)
    def add(s, vs, fs, uvs, r):
        b = len(s.v); s.v += [Vector(p) for p in vs]
        for f, q in zip(fs, uvs): s.f.append([b + i for i in f]); s.uv.append(q); s.r.append(r)
    def loft(s, rings, r, off=(0.05, 0.05), fold=False, cap0=False, cap1=False, flip=False, uvf=None):
        """кільця однакової довжини; UV — у метрах уздовж і впоперек; fold — друга половина кола лягає на ту саму ділянку"""
        n = len(rings[0]); vs = [p for q in rings for p in q]; fs = []; uvs = []
        C = [sum((Vector(p) for p in q), Vector()) / n for q in rings]; L = [0.0]
        for a, b in zip(rings, rings[1:]): L.append(L[-1] + sum((Vector(p) - Vector(q)).length for p, q in zip(a, b)) / n)
        per = max(sum((Vector(q[k]) - Vector(q[(k + 1) % n])).length for k in range(n)) for q in rings)
        def U(k): t = k / n; t = (1 - abs(2 * t - 1)) if fold else t; return off[0] + t * per * (0.5 if fold else 1)
        for i in range(len(rings) - 1):
            for k in range(n):
                f = (i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k); q = [(U(k), off[1] + L[i]), (U(k + 1), off[1] + L[i]), (U(k + 1), off[1] + L[i + 1]), (U(k), off[1] + L[i + 1])]
                rr = r; qq = [s.px(r, *t) for t in q]
                if uvf:
                    z = uvf(i, k, n, [vs[t] for t in f])
                    if z: rr, qq = z
                if flip: f = f[::-1]; qq = qq[::-1]
                fs.append(f); uvs.append((rr, qq))
        for on, i, rv in ((cap0, 0, True), (cap1, len(rings) - 1, False)):
            if not on: continue
            q = rings[i]; c = C[i]; b = len(vs); vs.append(tuple(c))
            for k in range(n):
                f = [i * n + k, i * n + (k + 1) % n, b]; f = f[::-1] if rv != flip else f
                fs.append(f); uvs.append((r, [s.px(r, off[0] + 0.03 + (Vector(vs[t]) - c).length * (0.6 if t != b else 0), off[1] + 0.03 + 0.02 * (t % 2)) for t in f]))
        s.add(vs, fs, [u[1] for u in uvs], r)
    def bm(s, bm, r, off=(0.05, 0.05), M=None, edge=None, ef=()):
        """готовий bmesh: UV — площинна проєкція за напрямком грані"""
        bm.verts.index_update(); bm.normal_update(); vs = [v.co.copy() for v in bm.verts]; mn = Vector([min(v[i] for v in vs) for i in range(3)]); fs = []; uvs = []
        ef = set(ef)
        for f in bm.faces:
            a = max(range(3), key=lambda i: abs(f.normal[i])); i1, i2 = [(1, 2), (0, 2), (0, 1)][a]; rr = edge if (edge and f in ef) else r
            fs.append([v.index for v in f.verts]); uvs.append([s.px(rr, off[0] + v.co[i1] - mn[i1], off[1] + (v.co[i2] - mn[i2])) for v in f.verts])
        if M: vs = [M @ v for v in vs]
        s.add(vs, fs, uvs, r); bm.free()
    def box(s, c, d, r, bev=0.006, off=None, rot=None, edge=None, taper=None, seg=1):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            t = taper(v.co) if taper else 1.0; v.co = Vector((v.co.x * d[0] * t, v.co.y * d[1] * t, v.co.z * d[2]))
        ef = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=seg, affect='EDGES', clamp_overlap=True)['faces'] if bev and not s.nobev else []
        M = Matrix.Translation(c) @ (rot.to_4x4() if rot else Matrix.Identity(4)); s.bm(bm, r, off or (0.02 + random.random() * 0.05, 0.02 + random.random() * 0.05), M, edge, ef)
    def prism(s, pts, y0, y1, r, bev=0.0015, edge=None, off=(0.02, 0.02)):
        """профіль збоку (x, z) → брусок між y0 та y1"""
        bm = bmesh.new(); a = [bm.verts.new((x, y0, z)) for x, z in pts]; b = [bm.verts.new((x, y1, z)) for x, z in pts]; n = len(pts)
        bm.faces.new(a); bm.faces.new(b[::-1])
        for k in range(n): bm.faces.new((a[k], b[k], b[(k + 1) % n], a[(k + 1) % n]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); ef = []
        if bev and not s.nobev: ef = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=1, affect='EDGES', clamp_overlap=True)['faces']
        s.bm(bm, r, off, None, edge, ef)
    def tube(s, path, rad, n, r, off=(0.05, 0.05), flat=1.0):
        """трубка вздовж шляху; rad — радіус у кожній точці"""
        P = [Vector(p) for p in path]; rings = []; up = Vector((0, 0, 1))
        for i, p in enumerate(P):
            t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); x = t.cross(up); x = x.normalized() if x.length > 0.1 else Vector((1, 0, 0)); y = x.cross(t)
            R = rad[i] if isinstance(rad, (list, tuple)) else rad; rings.append([tuple(p + x * math.cos(k / n * TAU) * R + y * math.sin(k / n * TAU) * R * flat) for k in range(n)])
        s.loft(rings, r, off, cap0=True, cap1=True)
    def ribbon(s, path, nr, w, th, r, off=(0.03, 0.03)):
        """пласка стрічка (стропа): nr — напрямки назовні"""
        P = [Vector(p) for p in path]; rings = []
        for i, p in enumerate(P):
            t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); n = Vector(nr[i]); n = (n - t * n.dot(t)).normalized(); x = t.cross(n)
            rings.append([tuple(p + x * a * w / 2 + n * b) for a, b in ((-1, 0), (1, 0), (1, th), (-1, th))])
        s.loft(rings, r, off, cap0=True, cap1=True)
    def build(s, name, image, ang, ao=None):
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in s.v], [], s.f); ul = me.uv_layers.new(name='UVMap'); k = 0
        for p, q in zip(me.polygons, s.uv):
            for t in q: ul.data[k].uv = t; k += 1
        me.update(); bm = bmesh.new(); bm.from_mesh(me)                       # грані кожної деталі — назовні
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free(); me.update()
        for p in me.polygons: p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(ang))
        if ao:
            T = BVHTree.FromPolygons([v.co for v in me.vertices], [list(p.vertices) for p in me.polygons]); dirs = []
            for i in range(64): z = 1 - (2 * i + 1) / 64; a = i * 2.39996; q = math.sqrt(1 - z * z); dirs.append(Vector((q * math.cos(a), q * math.sin(a), z)))
            A = []
            for v in me.vertices:
                o = v.co + v.normal * 0.004; hit = tot = 0.0
                for d in dirs:
                    c = d.dot(v.normal)
                    if c <= 0.05: continue
                    tot += c; h = T.ray_cast(o, d, ao)
                    if h[0] is not None: hit += c * (1 - h[3] / ao) ** 0.5
                A.append((1 - 0.80 * hit / max(tot, 1e-6)))
            ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
            for l in me.loops: a = A[l.vertex_index]; ca.data[l.index].color = (a, a, a, 1)
            me.color_attributes.active_color = ca
        m = bpy.data.materials.new(name); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(SRC, image))
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color']); me.materials.append(m); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        for x in bpy.data.objects: x.select_set(x is o)
        bpy.context.view_layer.objects.active = o; V = [v.co for v in me.vertices]
        kw = dict(filepath=os.path.join(SRC, name + '.glb'), export_format='GLB', use_selection=True, export_yup=True)
        try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
        except TypeError: bpy.ops.export_scene.gltf(**kw)
        print(name, 'трикутників', sum(len(p.vertices) - 2 for p in me.polygons), [round(min(v[i] for v in V), 3) for i in range(3)], [round(max(v[i] for v in V), 3) for i in range(3)])

# ═════════ БОЄЦЬ ═════════
B = Mesh(BODY)
def crinkle(p, a, f=(9, 9, 16)):
    q = Vector((p[0] * f[0], p[1] * f[1], p[2] * f[2])); return a * (noise.noise(q) + 0.5 * noise.noise(q * 2.1 + Vector((7, 3, 1))))
def ringz(z, cx, cy, rx, ry, n, p=2.0, am=0.0, a0=0.0):
    out = []
    for k in range(n):
        a = a0 + k / n * TAU; c, s = math.cos(a), math.sin(a); x, y = cx + rx * sgnp(c, 2 / p), cy + ry * sgnp(s, 2 / p); d = crinkle((x, y, z), am) if am else 0; out.append((x + c * d, y + s * d, z))
    return out
def ringx(x, cy, cz, ry, rz, n, am=0.0, p=2.0):
    out = []
    for k in range(n):
        a = k / n * TAU; c, s = math.cos(a), math.sin(a); d = crinkle((x, cy + c * ry, cz + s * rz), am, (18, 9, 9)) if am else 0; out.append((x, cy + sgnp(c, 2 / p) * ry + c * d, cz + sgnp(s, 2 / p) * rz + s * d))
    return out
for s in (1, -1):
    ox = 0.03 if s > 0 else 0.55
    # штанина: заправлена в черевик, напуск над халявою, коліно, стегно
    L = [(.200, .100, .020, .050, .062), (.212, .105, .028, .064, .080), (.235, .108, .032, .075, .092), (.275, .108, .034, .078, .095), (.335, .105, .030, .076, .093), (.400, .102, .023, .071, .088), (.445, .099, .016, .068, .084), (.490, .098, .013, .068, .084),
         (.535, .097, .011, .070, .086), (.590, .095, .010, .076, .096), (.650, .093, .010, .081, .105), (.715, .092, .010, .084, .112), (.785, .092, .010, .087, .120), (.850, .091, .010, .087, .128), (.925, .088, .008, .084, .126)]
    B.loft([ringz(z, s * x, y, rx, ry, 16, 2.15, 0.010 if .21 < z < .9 else 0) for z, x, y, rx, ry in L], 'fabric', (ox, 0.03))
    # наколінник: чаша й ремені
    R = []
    for i, (t, k) in enumerate(((1.0, 0.0), (0.97, 0.55), (0.80, 0.86), (0.45, 1.0))):
        R.append([(s * .098 + math.cos(a) * .060 * t, -.062 - .040 * k + (math.cos(a) * t) ** 2 * .030, .515 + sgnp(math.sin(a), 0.85) * .083 * t) for a in (q / 14 * TAU for q in range(14))])
    B.loft(R, 'rubber', (0.1, 0.05), cap1=True); B.box((s * .098, -.103, .515), (.050, .012, .052), 'rubber', .005)
    for z, rx, ry, cy in ((.462, .0735, .090, .015), (.565, .0785, .097, .010)): B.loft([ringz(z + d, s * .0975, cy, rx + e, ry + e, 16, 2.15) for d, e in ((-.013, -.004), (-.012, .002), (.012, .002), (.013, -.004))], 'nylon', (0.02, 0.18))
    # черевик: халява, стопа, підошва
    B.loft([ringz(z, s * .098, y, rx, ry, 14, 2.2) for z, y, rx, ry in ((.075, .026, .050, .070), (.11, .027, .049, .066), (.15, .026, .050, .066), (.19, .024, .053, .067), (.222, .022, .056, .069), (.226, .022, .050, .063))], 'rubber', (0.1, 0.01))
    F = []
    for y, hw, top in ((.098, .030, .060), (.090, .042, .088), (.060, .047, .112), (.020, .048, .122), (-.025, .048, .118), (-.065, .050, .098), (-.105, .053, .078), (-.145, .052, .068), (-.172, .043, .060), (-.186, .026, .048)):
        F.append([(s * (.098 + .004 * max(0, -y * 8)) + hw * sgnp(math.cos(a), .8), y, max(.018, .030 + (top - .030) * sgnp(math.sin(a), .85))) for a in (q / 14 * TAU for q in range(14))])
    B.loft(F, 'rubber', (0.3, 0.01), cap0=True, cap1=True)
    for i in range(5): B.tube([(s * .098 - .026, -.030 - i * .015, .121 - i * .0095 + .0), (s * .098, -.034 - i * .015, .128 - i * .0095), (s * .098 + .026, -.030 - i * .015, .121 - i * .0095)], .0032, 4, 'nylon')
    so = [(.104, .030), (.085, .046), (.03, .051), (-.03, .050), (-.08, .054), (-.13, .057), (-.168, .048), (-.192, .026)]
    out = [(s * (.098 + .004 * max(0, -y * 8)) + hw, y) for y, hw in so] + [(s * (.098 + .004 * max(0, -y * 8)) - hw, y) for y, hw in so[::-1]]
    c = (s * .10, -.04); B.loft([[(c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k, z) for x, y in out] for z, k in ((0, .93), (.006, 1), (.026, 1), (.032, .95))], 'sole', (0.01, 0.01), cap0=True)
    # рукав
    A = [(.095, .030, 1.462, .080, .072), (.135, .042, 1.472, .076, .071), (.180, .052, 1.477, .068, .065), (.235, .058, 1.478, .061, .060), (.295, .060, 1.477, .058, .057), (.355, .060, 1.476, .056, .055), (.410, .060, 1.474, .052, .052), (.455, .060, 1.473, .049, .049), (.500, .060, 1.472, .048, .048),
         (.545, .060, 1.472, .050, .049), (.600, .060, 1.472, .050, .048), (.655, .060, 1.471, .048, .046), (.710, .060, 1.471, .045, .043), (.752, .060, 1.471, .043, .041), (.766, .060, 1.471, .042, .040), (.767, .060, 1.471, .034, .031)]
    B.loft([ringx(s * x, y, z, ry, rz, 14, 0.008 if .2 < x < .43 or .57 < x < .74 else 0) for x, y, z, ry, rz in A], 'fabric', (0.05 if s > 0 else 0.45, 0.45 if s > 0 else 0.40))
    # налокітник
    B.loft([ringx(s * x, .060, 1.472, r_, r_, 14) for x, r_ in ((.462, .046), (.464, .0515), (.482, .0525), (.518, .0525), (.536, .0515), (.538, .046))], 'nylon', (0.3, 0.1))
    B.loft([[(s * .500 + math.cos(a) * .036 * t, .060 + .057 + .019 * k - (math.sin(a) * t) ** 2 * .016, 1.472 + math.sin(a) * .040 * t) for a in (q / 12 * TAU for q in range(12))] for t, k in ((.98, -1.1), (1, 0), (.95, .5), (.72, .85), (.35, 1))], 'rubber', (0.2, 0.02), cap1=True)
    # кисть у рукавиці: манжет, долоня, пальці прямі, захист кісточок
    B.loft([ringx(s * x, y, 1.471, ry, rz, 12) for x, y, ry, rz in ((.752, .060, .036, .033), (.772, .060, .037, .033), (.775, .060, .034, .029), (.795, .061, .037, .025), (.820, .062, .043, .0215), (.850, .063, .0455, .0185), (.872, .063, .0445, .0155), (.886, .063, .041, .012))], 'glove', (0.02, 0.02), cap1=True)
    for y, e in ((.0335, .958), (.0530, .976), (.0725, .970), (.0910, .950)):
        xs = [.868, .878, .892, .905, .918, .932, .944, .954]; xs = [x for x in xs if x < e - .006] + [e - .004, e]
        B.loft([ringx(s * x, y, 1.471, r_, r_ * .98, 7) for x, r_ in zip(xs, [.0098, .0100, .0099, .0094, .0092, .0090, .0086, .0080][:len(xs) - 2] + [.0072, .0040])], 'glove', (0.2, 0.05), cap1=True)
    B.tube([(s * .790, .034, 1.466), (s * .812, .018, 1.460), (s * .838, .006, 1.454), (s * .862, -.002, 1.449), (s * .882, -.007, 1.446), (s * .892, -.009, 1.445)], [.014, .0145, .0125, .0108, .0095, .0050], 7, 'glove', (0.25, 0.15))
    B.box((s * .856, .063, 1.489), (.034, .074, .010), 'rubber', .004)
# таз і поділ куртки
B.loft([ringz(z, 0.0003, 0, rx, ry, 20, 2.4, 0.0) for z, rx, ry in ((.835, .060, .080), (.850, .135, .118), (.90, .165, .135))], 'fabric', (0.05, 0.9), cap0=True)
B.loft([ringz(z, 0.0003, -.004, rx, ry, 24, 2.5, .010 if z > .9 else 0) for z, rx, ry in ((.905, .168, .136), (.888, .180, .149), (.893, .187, .156), (.925, .184, .154), (.965, .176, .149), (1.01, .170, .143), (1.06, .160, .135))], 'fabric', (0.05, 0.75))
# тулуб-сорочка й комір
B.loft([ringz(z, 0.0003, y, rx, ry, 22, 2.3) for z, y, rx, ry in ((1.04, 0, .155, .128), (1.20, 0, .154, .126), (1.34, .002, .160, .126), (1.42, .006, .163, .120), (1.475, .012, .150, .106), (1.515, .018, .118, .088), (1.545, .022, .084, .073), (1.562, .022, .064, .066))], 'fabric', (0.03, 0.05))
B.loft([ringz(z, 0.0003, y, rx, ry, 18) for z, y, rx, ry in ((1.538, .020, .078, .078), (1.565, .018, .070, .074), (1.592, .020, .069, .073), (1.594, .020, .062, .066), (1.56, .020, .058, .060))], 'fabric', (0.6, 0.9))
# бронежилет
B.loft([ringz(z, 0.0003, y, rx, ry, 26, 3.0) for z, y, rx, ry in ((1.030, 0, .142, .130), (1.034, 0, .154, .146), (1.060, 0, .158, .152), (1.160, 0, .158, .154), (1.280, 0, .163, .154), (1.370, .002, .163, .151), (1.430, .006, .156, .142), (1.468, .010, .140, .128), (1.478, .012, .128, .114))], 'molle', (0.02, 0.02), fold=True)
for s in (1, -1):
    B.ribbon([(s * .088, -.134, 1.425), (s * .089, -.118, 1.475), (s * .088, -.080, 1.522), (s * .086, -.030, 1.553), (s * .085, .025, 1.562), (s * .086, .080, 1.540), (s * .088, .122, 1.495), (s * .088, .146, 1.435)],
             [(0, -1, .1), (0, -1, .7), (0, -.6, 1), (0, -.2, 1), (0, .1, 1), (0, .6, 1), (0, 1, .6), (0, 1, .1)], .066, .016, 'nylon', (0.02, 0.1))
    B.box((s * .088, -.146, 1.440), (.050, .012, .024), 'rubber', .003)
fr = lambda c: 1.0 if c.y > 0 else 0.93
def pouch(x, y, z, w, d, h, sy=-1, flap=True):
    B.box((x, y, z), (w, d, h), 'nylon', .007, taper=(lambda c: .94 if c.y * sy > 0 else 1.0))
    if flap: B.box((x, y + sy * .004, z + h / 2 - h * .15), (w + .006, d + .004, h * .36), 'nylon', .005); B.box((x, y + sy * (d / 2 + .007), z + h * .20), (.018, .006, .020), 'rubber', .002)
for x in (-.098, .001, .099): pouch(x, -.172, 1.155, .084, .040, .140)
pouch(-.093, -.170, 1.335, .092, .034, .100); B.box((.096, -.170, 1.335), (.066, .036, .120), 'nylon', .006); B.box((.096, -.170, 1.402), (.052, .028, .030), 'rubber', .004)          # рація
B.tube([(.116, -.166, 1.41), (.118, -.160, 1.47), (.121, -.150, 1.53)], [.005, .0045, .0035], 5, 'rubber')
B.box((.001, -.160, 1.405), (.062, .010, .036), 'fabric', .003)                                                                                                         # шеврон
B.box((.001, .178, 1.280), (.230, .050, .300), 'molle', .018, seg=2); B.box((.001, .206, 1.215), (.180, .022, .130), 'nylon', .008); B.box((.001, .203, 1.385), (.12, .010, .022), 'rubber', .003)
# пояс: ремінь, пряжка, підсумки
B.loft([ringz(z, 0.0003, -.003, rx, ry, 24, 2.6) for z, rx, ry in ((.985, .170, .146), (.986, .181, .157), (1.026, .180, .156), (1.027, .168, .144))], 'nylon', (0.02, 0.15), fold=True)
B.box((.001, -.163, 1.006), (.052, .014, .036), 'metal', .004); pouch(-.105, -.150, .985, .050, .040, .095); pouch(.112, -.146, .985, .060, .042, .085); pouch(.184, .060, .985, .050, .085, .125, 1, False); pouch(-.120, .138, .985, .095, .048, .100, 1)
# кобура на правому стегні й підсумок на лівому
B.box((-.196, .004, .770), (.030, .086, .170), 'rubber', .010, taper=lambda c: .80 if c.z < 0 else 1.0); B.box((-.200, .022, .868), (.026, .038, .075), 'rubber', .006, rot=Matrix.Rotation(-.22, 3, 'X')); B.box((-.188, .004, .905), (.010, .036, .120), 'nylon', .003)
pouch(.192, .002, .775, .038, .090, .130, 1, False); B.box((.186, .004, .895), (.010, .036, .130), 'nylon', .003)
for s in (1, -1):
    for z, rx, ry in ((.735, .0885, .118), (.815, .0905, .127)): B.loft([ringz(z + d, s * .092, .010, rx + e, ry + e, 16, 2.15) for d, e in ((-.014, -.004), (-.013, .003), (.013, .003), (.014, -.004))], 'nylon', (0.02, 0.18))
# голова: балаклава з прорізом для очей
HZ = [(1.520, .022, .052, .056), (1.565, .018, .052, .060), (1.578, .004, .050, .072), (1.590, -.008, .056, .083), (1.610, -.010, .065, .093), (1.632, -.008, .071, .099), (1.6525, -.005, .075, .101), (1.664, -.003, .077, .101), (1.676, -.002, .078, .102), (1.688, -.001, .079, .103), (1.6995, 0, .079, .103), (1.725, .002, .078, .100), (1.760, .004, .066, .086), (1.785, .006, .036, .048)]
def headring(z, cy, rx, ry):
    q = []
    for p in ringz(z, 0.0003, cy, rx, ry, 24, 2.1, 0, -TAU / 4 - TAU / 48):
        x, y, _ = p; fr_ = max(0.0, -(y - cy) / ry); g = math.exp(-(x / .013) ** 2); nose = g * max(0, 1 - abs((z - 1.640) / .030)) * .022 * (1.0 if z > 1.615 else .3)
        sock = -.008 * math.exp(-((abs(x) - .034) / .016) ** 2) * math.exp(-((z - 1.674) / .012) ** 2) * (fr_ > .5); brow = .004 * math.exp(-((z - 1.6995) / .010) ** 2) * (fr_ > .6); chin = .008 * math.exp(-(x / .03) ** 2) * math.exp(-((z - 1.592) / .012) ** 2)
        q.append((x, y - (nose + sock + brow + chin) * (fr_ > .3), z))
    return q
def eyes(i, k, n, v):
    z = sum(p[2] for p in v) / 4; y = sum(p[1] for p in v) / 4; x = sum(p[0] for p in v) / 4
    if not (1.652 < z < 1.700 and y < -.055 and abs(x) < .066): return None
    X0, Y0, w, h, _ = BODY['eyes']
    return 'eyes', [((X0 + w * (0.5 + p[0] / .140)) / 1024, 1 - (Y0 + h * (1 - (p[2] - 1.6525) / .047) * .98 + 1) / 1024) for p in v]
B.loft([headring(*q) for q in HZ], 'bal', (0.02, 0.02), fold=True, cap1=True, uvf=eyes)
# шолом
def hel(t, a, k=0.0):
    """t: 0 — край, 1 — маківка; a — кут (−90° — обличчя)"""
    f = max(0.0, -math.sin(a)); f = min(1.0, max(0.0, (f - .35) / .45)); f = f * f * (3 - 2 * f); rim = 1.624 + (1.708 - 1.624) * f; top = 1.806 + k; z = rim + (top - rim) * t; u = (z - 1.685) / (top - 1.685)
    q = math.sqrt(max(0.0, 1 - u ** 2.3)) if u > 0 else 1 + .05 * min(1, (1.685 - z) / .06); return (0.0003 + (.112 + k) * q * math.cos(a), .010 + (.134 + k) * q * math.sin(a), z)
NA = 28; AN = [k / NA * TAU for k in range(NA)]; TT = [0, .05, .16, .27, .38, .48, .58, .68, .78, .87, .94, .985]
B.loft([[Vector(hel(0, a)) * 1 + Vector((-math.cos(a) * .009, -math.sin(a) * .009, .006)) for a in AN]] + [[hel(t, a) for a in AN] for t in TT], 'helmet', (0.02, 0.02), fold=True, cap1=True)
B.loft([[hel(t, a, k) for a in AN] for t, k in ((0, -.002), (-.02, .003), (.035, .003), (.04, -.002))], 'rubber', (0.05, 0.1), fold=True)                                 # кант
for s in (1, -1):
    B.box((s * .113, .020, 1.688), (.010, .090, .018), 'rubber', .003); B.box((s * .092, .006, 1.632), (.034, .062, .070), 'rubber', .012, seg=2)                  # планка й навушник
    B.ribbon([(s * .098, -.040, 1.640), (s * .080, -.066, 1.606), (s * .046, -.092, 1.580), (s * .004, -.100, 1.572)], [(s, -.3, 0), (s, -.6, -.2), (s * .5, -1, -.5), (0, -1, -.6)], .015, .004, 'nylon')
B.box((.0003, -.112, 1.762), (.034, .016, .030), 'rubber', .004)
# окуляри на шоломі
GA = [-TAU / 4 + q * math.radians(58) for q in [i / 12 * 2 - 1 for i in range(13)]]
def gog(a, z, k): t = (z - 1.708) / (1.806 - 1.708); p = Vector(hel(max(t, 0), a)); n = Vector((math.cos(a), math.sin(a), .25)).normalized(); q = p + n * k; q.z = z; return q
def patch(rows, r, uv):
    n = len(rows[0]); vs = [p for q in rows for p in q]; fs = []; us = []
    for i in range(len(rows) - 1):
        for k in range(n - 1): f = (i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k); fs.append(f); us.append([B.px(r, *uv(t // n, t % n)) for t in f])
    B.add(vs, fs, us, r)
def zg(a, lo): e = abs((a + TAU / 4) / math.radians(58)); return (1.716 + .008 * e ** 3 + .010 * math.exp(-(e / .16) ** 2)) if lo else 1.772 - .012 * e ** 3
patch([[gog(a, zg(a, 1) + .0, .000) for a in GA], [gog(a, zg(a, 1), .020) for a in GA], [gog(a, zg(a, 1) + .008, .025) for a in GA], [gog(a, zg(a, 1) + .010, .020) for a in GA]], 'rubber', lambda i, k: (.02 + k * .02, .02 + i * .01))
patch([[gog(a, zg(a, 0) - .010, .020) for a in GA], [gog(a, zg(a, 0) - .008, .025) for a in GA], [gog(a, zg(a, 0), .020) for a in GA], [gog(a, zg(a, 0), .000) for a in GA]], 'rubber', lambda i, k: (.02 + k * .02, .06 + i * .01))
patch([[gog(a, zg(a, 1) + .009 + (zg(a, 0) - zg(a, 1) - .018) * t, .020 + .004 * math.sin(t * math.pi)) for a in GA] for t in (0, .5, 1)], 'lens', lambda i, k: (.005 + k * .0198, .118 - i * .055))
for s in (-1, 1):
    a = -TAU / 4 + s * math.radians(58); b = a + s * math.radians(4); patch([[gog(a, zg(a, 1), k) for k in (0, .020)], [gog(a, zg(a, 0), k) for k in (0, .020)]], 'rubber', lambda i, k: (.1 + k * .02, .1 + i * .04))
B.build('own_body', 'own_body.png', 42, ao=.22)

# ═════════ АВТОМАТ ═════════  ствол на +X, верх +Z; мірки: x ±.43, z ±.115
def rifle(LO):
    """LO — легка копія для бійця на карті: без фасок, дрібниць і з рідшими зубцями планки"""
    g = Mesh(GUNR); g.nobev = LO
    def cylx(x0, x1, z, r, n, rg, ch=.001, y=0):
        if LO: n = 8
        g.loft([[(x, y + math.cos(a) * q, z + math.sin(a) * q) for a in (k / n * TAU for k in range(n))] for x, q in ((x0, r - ch), (x0 + ch, r), (x1 - ch, r), (x1, r - ch))], rg, (0.02, 0.02), cap0=True, cap1=True, flip=False)
    def slab(x0, x1, y0, y1, z0, z1, rg, bev=.0012, edge='edge'): g.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), rg, bev, edge=edge if bev else None)
    ZB = .0813
    cylx(.19, .402, ZB, .0078, 12, 'steel'); cylx(.376, .384, ZB, .0105, 12, 'steel'); cylx(.388, .430, ZB, .0122, 14, 'steel', .002); cylx(.4296, .4303, ZB, .0055, 10, 'hole', .0002)
    for x in (.397, .406, .415): slab(x, x + .004, -.0126, .0126, ZB - .004, ZB + .004, 'hole', 0)
    cylx(.200, .222, ZB, .0135, 12, 'metal', .002)
    # цівка: восьмикутна, з довгими вікнами
    def octa(x, ry, rz, c): return [(x, yy, ZB + zz) for yy, zz in ((ry, -rz + c), (ry, rz - c), (ry - c, rz), (-ry + c, rz), (-ry, rz - c), (-ry, -rz + c), (-ry + c, -rz), (ry - c, -rz))]
    g.loft([octa(-.026, .0235, .0275, .010), octa(-.0245, .0250, .0290, .010), octa(.2035, .0250, .0290, .010), octa(.205, .0235, .0275, .010)], 'metal', (0.02, 0.02), cap0=True, cap1=True)
    for i in range(5):
        x = -.010 + i * .042
        for s in (1, -1): slab(x, x + .030, s * .0245, s * .0256, ZB - .0055, ZB + .0055, 'hole', 0); LO or slab(x - .0015, x + .0315, s * .0240, s * .0252, ZB - .0075, ZB + .0075, 'edge', 0)
        slab(x, x + .030, -.005, .005, ZB - .0298, ZB - .0285, 'hole', 0)
    slab(.030, .150, -.0105, .0105, ZB - .0335, ZB - .028, 'poly', .0015)
    # верхня планка: основа й зубці
    slab(-.188, .203, -.0075, .0075, .1050, .1105, 'metal', 0)
    for i in range(13 if LO else 39): x = -.186 + i * (.030 if LO else .010); slab(x, x + (.017 if LO else .0056), -.0105, .0105, .1095, .1150, 'metal', .0008)
    # ствольна коробка
    g.prism([(-.198, .0585), (-.024, .0585), (-.024, .1065), (-.176, .1065), (-.198, .0960)], -.0178, .0178, 'metal', .0022, 'edge')
    slab(-.032, -.018, -.0225, .0225, .0600, .1040, 'metal', .003); slab(-.128, -.066, -.0186, -.0170, .0690, .0880, 'hole', 0); slab(-.124, -.072, -.0190, -.0176, .0740, .0840, 'steel', .0005); slab(-.130, -.064, -.0205, -.0175, .0655, .0685, 'metal', .0008)
    slab(-.150, -.136, -.0250, -.0170, .0800, .0930, 'metal', .002); cylx(-.172, -.150, .0860, .0060, 8, 'steel', .001, -.0205); slab(-.214, -.192, -.0165, .0165, .0945, .1030, 'steel', .0015); slab(-.152, -.138, .0170, .0225, .0800, .0920, 'steel', .001)
    # нижня коробка, шахта магазину, спуск
    g.prism([(-.200, .0590), (-.200, .0430), (-.178, .0330), (-.098, .0330), (-.098, .0060), (-.0330, .0060), (-.0290, .0150), (-.0290, .0590)], -.0155, .0155, 'metal', .0020, 'edge')
    g.prism([(-.1000, .0120), (-.1000, .0040), (-.0320, .0040), (-.0320, .0120)], -.0172, .0172, 'metal', .0015, 'edge')
    for s in (1, -1):
        for i in range(3): slab(-.088 + i * .018, -.079 + i * .018, s * .0150, s * .0163, .0150, .0480, 'edge' if i % 4 == 5 else 'metal', .0006)
        cylx2 = [] if LO else [(-.186, .0500), (-.112, .0500)]
        for x, z in cylx2: g.loft([[(x + math.cos(a) * r, s * y, z + math.sin(a) * r) for a in (k / 8 * TAU for k in range(8))] for y, r in ((.0150, .0036), (.0168, .0036), (.0170, .0028))], 'steel', cap1=True)
    slab(-.168, -.152, .0150, .0180, .0400, .0440, 'steel', .0008); slab(-.094, -.086, -.0178, -.0150, .0380, .0460, 'steel', .0008)
    g.prism([(-.1480, .0340), (-.1480, .0100), (-.1430, .0050), (-.0970, .0050), (-.0970, .0080), (-.1415, .0080), (-.1450, .0115), (-.1450, .0340)], -.0050, .0050, 'metal', 0)
    g.prism([(-.1270, .0340), (-.1200, .0340), (-.1195, .0220), (-.1150, .0135), (-.1180, .0125), (-.1250, .0220)], -.0030, .0030, 'steel', 0)
    # руків'я: нахилене, з виїмками під пальці
    g.prism([(-.1500, .0360), (-.1545, .0160), (-.1630, .0020), (-.1640, -.0080), (-.1730, -.0200), (-.1740, -.0320), (-.1830, -.0470), (-.1830, -.0640), (-.2310, -.0700), (-.2330, -.0620), (-.2210, -.0250), (-.2030, .0100), (-.1960, .0360)], -.0145, .0145, 'rubber', .0050, None, (0.02, 0.02))
    g.prism([(-.1800, -.0630), (-.2340, -.0700), (-.2340, -.0745), (-.1790, -.0680)], -.0155, .0155, 'poly', .0012)
    # приклад
    cylx(-.262, -.196, .0780, .0130, 12, 'steel', .0015); g.prism([(-.2300, .0600), (-.2300, .0900), (-.2420, .0965), (-.4080, .0965), (-.4080, .0560), (-.2460, .0560)], -.0205, .0205, 'poly', .0055, None, (0.02, 0.1))
    g.prism([(-.2450, .0580), (-.2450, .0430), (-.2780, .0350), (-.3150, .0330), (-.3720, -.0220), (-.4080, -.0240), (-.4080, .0580)], -.0120, .0120, 'poly', .0025, 'edge', (0.02, 0.2))
    for s in (1, -1): g.prism([(-.3250, .0300), (-.3950, .0300), (-.3950, -.0100), (-.3680, -.0100)], s * .0112, s * .0126, 'rubber', 0); slab(-.300, -.262, s * .0115, s * .0128, .0420, .0510, 'hole', 0)
    g.prism([(-.4060, .0975), (-.4230, .0975), (-.4300, .0880), (-.4300, -.0200), (-.4230, -.0290), (-.4060, -.0290)], -.0235, .0235, 'rubber', .0040)
    for i in range(0 if LO else 9): slab(-.4303, -.4270, -.0180, .0180, -.0180 + i * .0125, -.0120 + i * .0125, 'rubber', .0010, None)
    # магазин: вигнутий, з ребрами (окремо — випадає на перезарядці)
    def mg(t): a = t * .42; R = .30; return (-.0660 + R * (1 - math.cos(a)), .0100 - R * math.sin(a) * .985)
    def magp(h0, h1, t0, t1, n=4 if LO else 6):
        l = []; r = []
        for i in range(n + 1): t = t0 + (t1 - t0) * i / n; x, z = mg(t); a = t * .42; d = (math.cos(a), math.sin(a)); l.append((x - d[0] * h0, z - d[1] * h0)); r.append((x + d[0] * h1, z + d[1] * h1))
        return l + r[::-1]
    g.prism(magp(.0290, .0290, -.06, .888), -.0115, .0115, 'poly', .0018, 'edge', (0.1, 0.05))
    for k in (() if LO else (-.018, -.006, .006, .018)):
        for s in (1, -1): g.prism(magp(-k + .0022, k + .0022, .12, .86), s * .0110, s * .0126, 'poly', 0, None, (0.15, 0.1))
    g.prism(magp(.0315, .0315, .888, .936, 1), -.0140, .0140, 'poly', .0015, 'edge', (0.1, 0.2))
    zs = [v.z for v in g.v]; print('z', min(zs), max(zs))
    g.build('own_gun_lo' if LO else 'own_gun', 'own_gun_1k.jpg', 35, ao=.05)
rifle(False); rifle(True)
