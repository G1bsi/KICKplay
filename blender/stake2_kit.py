"""blender/stake2_kit.py — усі речі сцени «Крейзи» (stake2): обід колеса, стійка, покажчик, кільце з лампочками, поміст, тумба,
   башня, барабан, кубик, стіл, карта, фішка. Тут форма, фаски й затінення (AO) у вершинах; вихід — один файл kit.bin.
     E:/Blender/blender.exe --background --threads 6 --python blender/stake2_kit.py -- <тека виходу>
   Осі — як у грі: x праворуч, y вгору, z до глядача. Матеріали — номер у вершині (таблиця MATS у public/stake2/shaders.js).
   Формат kit.bin: 'SK2K', довжина JSON, JSON {name:{v,i,min,ext}}, далі для кожної речі стовпці різниць: див. pack()."""
import bpy, bmesh, sys, math, json, struct, numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
OUT = sys.argv[sys.argv.index('--') + 1]
BRASS, LACQ, WOOD, TINT, VELV, BULB, SKIN, FELT, CARD, IVORY, IRON, GREEN, HOLE, CREAM, CHIP, ROSE, DIE, CBACK, STEEL = range(19)
pi, cos, sin = math.pi, math.cos, math.sin
KIT = {}

# ── заготовки ──
def arc(cx, cy, r, a0, a1, n): return [(cx + r * cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
def new(): return bmesh.new()
def lathe(bm, prof, segs, mat, axis='y', close=False, turn=0):
    """prof: точки (радіус, висота) або ('m', матеріал) — далі йде інший матеріал; тіло обертання довкола осі"""
    pts, mats, m = [], [], mat
    for p in prof:
        if p[0] == 'm': m = p[1]; continue
        pts.append(p); mats.append(m)
    n = len(pts); rings = []
    for r, h in pts:
        if r < 1e-6: rings.append([bm.verts.new((0, h, 0) if axis == 'y' else (0, 0, h))] * segs); continue
        rings.append([bm.verts.new((r * cos(a), h, -r * sin(a)) if axis == 'y' else (r * cos(a), r * sin(a), h)) for a in [turn + 2 * pi * k / segs for k in range(segs)]])
    for j in range(n if close else n - 1):
        A, B = rings[j], rings[(j + 1) % n]; mt = mats[(j + 1) % n]
        for k in range(segs):
            q = [A[k], A[(k + 1) % segs], B[(k + 1) % segs], B[k]]; u = [];  [u.append(v) for v in q if v not in u]
            if len(u) > 2:
                try: f = bm.faces.new(u); f.material_index = mt; f.smooth = True
                except ValueError: pass
    return bm
def add(bm, src, M=None):
    """додати другу сітку в першу"""
    me = bpy.data.meshes.new('t'); src.to_mesh(me)
    if M is not None: me.transform(M)
    bm.from_mesh(me); bpy.data.meshes.remove(me); src.free(); return bm
def box(x0, x1, y0, y1, z0, z1, mat, bev=.03, seg=2):
    b = new(); bmesh.ops.create_cube(b, size=1); s = Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) @ Matrix.Diagonal((x1 - x0, y1 - y0, z1 - z0, 1)); b.transform(s)
    if bev: bmesh.ops.bevel(b, geom=b.edges[:], offset=bev, segments=seg, profile=.5, affect='EDGES', clamp_overlap=True)
    for f in b.faces: f.material_index = mat; f.smooth = True
    return b
def plate(poly, z0, z1, mat, bev=.03, seg=3, back=False, side=None):
    """видавлений контур (точки x, y проти годинникової) з фаскою на лицьовому краї"""
    b = new(); lo = [b.verts.new((x, y, z0)) for x, y in poly]; hi = [b.verts.new((x, y, z1)) for x, y in poly]; n = len(poly)
    top = b.faces.new(hi); top.material_index = mat
    for i in range(n): f = b.faces.new([lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]]); f.material_index = mat if side is None else side
    if back: f = b.faces.new(lo[::-1]); f.material_index = mat
    b.normal_update()
    if bev: bmesh.ops.bevel(b, geom=list(top.edges), offset=bev, segments=seg, profile=.5, affect='EDGES', clamp_overlap=True, material=mat if side is None else side)
    for f in b.faces: f.smooth = True
    return b
def rrect(x0, x1, y0, y1, r, n=6):
    return [p for c in [(x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)] for p in arc(c[0], c[1], r, c[2], c[2] + 90, n)]
def archp(w, h, r, n=10):
    """двері з півкруглим верхом: ширина w, висота h, стріла верху r"""
    R = (w * w / 4 + r * r) / (2 * r); a = math.degrees(math.asin(w / 2 / R)); return [(w / 2, 0)] + [(x, y + h - R) for x, y in arc(0, 0, R, 90 - a, 90 + a, n)] + [(-w / 2, 0)]
def tube(path, r, segs, mat, cap=True):
    b = new(); P = [Vector(p) for p in path]; rings = []; up = Vector((0, 0, 1))
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); u = up.cross(t); u = u.normalized() if u.length > .01 else Vector((1, 0, 0)); v = t.cross(u); rr = r[i] if isinstance(r, list) else r
        rings.append([b.verts.new(p + u * (rr * cos(2 * pi * k / segs)) + v * (rr * sin(2 * pi * k / segs))) for k in range(segs)])
    for A, B in zip(rings, rings[1:]):
        for k in range(segs): f = b.faces.new([A[k], A[(k + 1) % segs], B[(k + 1) % segs], B[k]]); f.material_index = mat; f.smooth = True
    if cap:
        for q in (rings[0][::-1], rings[-1]): f = b.faces.new(q); f.material_index = mat; f.smooth = True
    return b
def ball(c, r, mat, seg=14, sy=1, sz=1):
    b = new(); bmesh.ops.create_uvsphere(b, u_segments=seg, v_segments=max(6, seg * 2 // 3), radius=r); b.transform(Matrix.Translation(c) @ Matrix.Diagonal((1, sy, sz, 1)))
    for f in b.faces: f.material_index = mat; f.smooth = True
    return b
T = lambda x=0, y=0, z=0: Matrix.Translation((x, y, z)); R = lambda a, ax='Z': Matrix.Rotation(math.radians(a), 4, ax)
S = lambda x, y=None, z=None: Matrix.Diagonal((x, x if y is None else y, x if z is None else z, 1))

def done(name, bm, ang=38, ctx=None, dist=.9, rays=96, ground=None):
    """порахувати нормалі (гострі кути лишаються гострими), затінення променями й записати річ; ctx — що ще довкола затінює"""
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-6); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.normal_update()
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.set_sharp_from_angle(angle=math.radians(ang))
    V = [Vector(v.co) for v in me.vertices]; F = [tuple(p.vertices) for p in me.polygons]; occV, occF = list(V), list(F)
    for b, Ms in (ctx or []):
        for M in Ms: o = len(occV); occV += [M @ v.co for v in b.verts]; occF += [tuple(v.index + o for v in f.verts) for f in b.faces]
    if ground is not None: o = len(occV); occV += [Vector((x, ground, z)) for x, z in ((-20, -20), (-20, 20), (20, 20), (20, -20))]; occF.append((o, o + 1, o + 2, o + 3))
    tree = BVHTree.FromPolygons(occV, occF); rnd = np.random.RandomState(5); u = (np.arange(rays) + .5) / rays; ph = np.arange(rays) * 2.399963; dirs = np.stack([np.sqrt(u) * np.cos(ph), np.sqrt(u) * np.sin(ph), np.sqrt(1 - u)], 1)
    N = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', N); N = N.reshape(-1, 3)
    vid, out, idx = {}, [], []; aoc = {}
    for p in me.polygons:
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index; n = N[li]; k = (vi, p.material_index, tuple(np.round(n * 60).astype(int)))
            if k not in vid:
                nn = Vector(n).normalized(); a = nn.orthogonal().normalized(); b2 = nn.cross(a); o = V[vi] + nn * .004; s = 0
                for d in dirs:
                    h = tree.ray_cast(o, a * d[0] + b2 * d[1] + nn * d[2], dist)
                    s += 1 if h[0] is None else min(1, (h[3] / dist) ** .6) * .75
                vid[k] = len(out); out.append((*V[vi], *nn, s / rays, p.material_index))
            idx.append(vid[k])
    A = np.array(out, np.float64); I = np.array(idx, np.int64)
    # порядок вершин — за першим згадуванням: різниці виходять дрібні, файл стискається краще
    seen = -np.ones(len(A), int); order = []; J = np.empty_like(I)
    for q, i in enumerate(I):
        if seen[i] < 0: seen[i] = len(order); order.append(i)
        J[q] = seen[i]
    KIT[name] = (A[order], J); print(f'{name:10s} вершин {len(A):6d} трикутників {len(I) // 3:6d}'); bpy.data.meshes.remove(me)

REV = {}
def rev(name, prof, segs, mat, axis='y', ang=40, dist=.6, ground=None, close=False, rays=160):
    """тіло обертання: у файл іде лише профіль (радіус, висота, нормаль, затінення, матеріал), коло добудовує гра"""
    pts, m = [], mat
    for p in prof:
        if p[0] == 'm': m = p[1]; continue
        pts.append((p[0], p[1], m))
    n = len(pts); sp = [(j, (j + 1) % n) for j in range(n if close else n - 1)]; sp = [(a, b) for a, b in sp if math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]) > 1e-5]
    nor = [Vector((pts[b][1] - pts[a][1], -(pts[b][0] - pts[a][0]))).normalized() for a, b in sp]        # напрямок профілю: назовні — праворуч від руху вгору
    if sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n)) < -1e-6: nor = [-v for v in nor]      # профіль заданий за годинниковою — нормалі назовні
    bm = lathe(new(), prof, 48, mat, 'y', close); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.verts.index_update(); V = [v.co.copy() for v in bm.verts]; F = [tuple(v.index for v in f.verts) for f in bm.faces]
    if ground is not None: o = len(V); V += [Vector((x, ground, z)) for x, z in ((-20, -20), (-20, 20), (20, 20), (20, -20))]; F.append((o, o + 1, o + 2, o + 3))
    tree = BVHTree.FromPolygons(V, F); bm.free(); u = (np.arange(rays) + .5) / rays; ph = np.arange(rays) * 2.399963
    def ao(r, h, nv, mid):
        # пів відсотка вбік до середини відрізка: у самому ребрі промені чіпляють сусідню грань
        nn = Vector((nv.x, nv.y, 0)).normalized(); a = nn.orthogonal().normalized(); b2 = nn.cross(a); o = Vector((r, h, 0)).lerp(Vector((mid[0], mid[1], 0)), .04) + nn * .006; s = 0
        for k in range(rays):
            d = a * (math.sqrt(u[k]) * cos(ph[k])) + b2 * (math.sqrt(u[k]) * sin(ph[k])) + nn * math.sqrt(1 - u[k]); h2 = tree.ray_cast(o, d, dist); s += 1 if h2[0] is None else min(1, (h2[3] / dist) ** .6) * .75
        return s / rays
    vs, key, spans = [], {}, []
    for q, (a, b) in enumerate(sp):
        pair = []
        for e, i in enumerate((a, b)):
            q2 = [k for k, (x, y) in enumerate(sp) if (y if e == 0 else x) == i]; nn = nor[q].copy()
            for k in q2:
                if nor[k].dot(nor[q]) > cos(math.radians(ang)): nn += nor[k]
            nn.normalize(); mt = pts[b][2]; k = (i, mt, round(nn.x, 2), round(nn.y, 2))
            if k not in key: key[k] = len(vs); mid = [(pts[a][c] + pts[b][c]) / 2 for c in (0, 1)]; vs.append([round(pts[i][0], 4), round(pts[i][1], 4), round(nn.x, 3), round(nn.y, 3), round(ao(pts[i][0], pts[i][1], nn, mid), 2), mt])
            pair.append(key[k])
        spans += pair
    REV[name] = dict(seg=segs, ax=axis, p=[x for v in vs for x in v], s=spans); print(f'{name:10s} профіль {len(vs)} точок, трикутників {len(spans) * segs}')

def pack(path):
    J, blob = {}, b''
    for n, (A, I) in KIT.items():
        assert len(A) < 65536; P = A[:, :3]; mn, ex = P.min(0), np.maximum(P.max(0) - P.min(0), 1e-6); q = np.round((P - mn) / ex * 65535).astype(np.int64)
        N = A[:, 3:6]; s = np.abs(N).sum(1, keepdims=True); o = N[:, :2] / s; neg = N[:, 2] < 0; w = (1 - np.abs(o[:, ::-1])) * np.where(o >= 0, 1, -1); o[neg] = w[neg]; no = np.round(o * 32767).astype(np.int64)
        cols = [q[:, 0], q[:, 1], q[:, 2], no[:, 0], no[:, 1]]; b = b''
        def planes(d): d = np.asarray(d, np.int64); z = ((d << 1) ^ (d >> 63)) & 0x1ffff; z = np.where(z > 65535, z & 0xffff, z).astype(np.uint16); return (z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes()
        def wrap(d): return ((d + 32768) % 65536) - 32768
        b += b''.join(planes(wrap(np.diff(c, prepend=0))) for c in cols)
        b += np.round(A[:, 6] * 255).astype(np.uint8).tobytes() + A[:, 7].astype(np.uint8).tobytes()
        mx = np.maximum.accumulate(np.concatenate([[-1], I]))[:-1] + 1; b += planes(mx - I)      # скільки тому вершину вперше згадали
        J[n] = dict(v=len(A), i=len(I), min=[round(float(x), 5) for x in mn], ext=[round(float(x), 5) for x in ex]); blob += b
    J['rev'] = REV; js = json.dumps(J, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); open(path, 'wb').write(b'SK2K' + struct.pack('<I', len(js)) + js + blob)
    import gzip; r = open(path, 'rb').read(); print('kit.bin', len(r), 'стиснуто', len(gzip.compress(r, 8)), 'вершин', sum(len(a) for a, _ in KIT.values()), 'профілі', len(json.dumps(REV)))

# ════════ колесо ════════
SEG, WR, WY = 30, 3.0, 4.75
# обід, що крутиться: вузький латунний буртик біля лиця, лаковий жолоб із лампочками, товстий зовнішній вал
rim = [(2.80, .10), ('m', BRASS), (2.80, .155)] + arc(2.86, .155, .06, 180, 60, 5) + [(2.97, .185)] + arc(2.985, .165, .03, 60, 0, 3) + [('m', LACQ), (3.02, .075), (3.055, .055), (3.235, .055), ('m', BRASS), (3.262, .075)] + arc(3.345, .12, .085, 200, 0, 12)[1:] + arc(3.345, .02, .085, 0, -80, 6) + [(3.30, -.10), (3.22, -.13), ('m', LACQ), (3.1, -.2), (2.6, -.24), (.8, -.26)]
rev('rim', rim, 150, BRASS, 'z', 42, .4)
bm = lathe(new(), [(0, .13)] + arc(0, 0, .13, 90, 35, 4)[1:] + [(.052, .09), (.052, .02), (.075, .0), (.075, -.03)], 14, BRASS, 'z')
peg = lathe(new(), arc(0, .118, .046, 90, 10, 4)[::1] + [(.046, .03), (.066, .018), (.07, -.02)], 14, BRASS, 'z'); bm.free(); done('peg', peg, 40, dist=.15)
# лампочка: латунний патрон і скляна «груша»
b = lathe(new(), [(.105, -.02), (.105, .012)] + arc(.088, .012, .017, 0, 90, 3) + [(.07, .02), ('m', BULB)] + [(.072 * cos(math.radians(t)), .03 + .085 * sin(math.radians(t))) for t in range(0, 91, 15)], 16, BRASS, 'z'); done('bulb', b, 50, dist=.12)
# маточина: латунь, лак, ребриста зірка
hub = [(.86, .10), (.86, .15)] + arc(.80, .15, .06, 0, 110, 6) + [(.76, .17), ('m', LACQ), (.735, .13), (.70, .12), (.66, .125)] + [(.66 * cos(math.radians(t)), .125 + .09 * sin(math.radians(t))) for t in range(12, 91, 13)]
rev('hub', hub, 72, BRASS, 'z', 30, .3)
bm = new(); st = new(); n = 5; c = st.verts.new((0, 0, .36)); ring = [st.verts.new(((.50 if k % 2 == 0 else .205) * sin(pi * k / n), (.50 if k % 2 == 0 else .205) * cos(pi * k / n), .19 if k % 2 == 0 else .215)) for k in range(10)]; low = [st.verts.new((v.co.x * 1.02, v.co.y * 1.02, .12)) for v in ring]
for k in range(10):
    for q in ([c, ring[(k + 1) % 10], ring[k]], [ring[k], ring[(k + 1) % 10], low[(k + 1) % 10], low[k]]): f = st.faces.new(q); f.material_index = BRASS
st.normal_update(); bmesh.ops.bevel(st, geom=[e for e in st.edges if c in e.verts], offset=.012, segments=2, affect='EDGES'); 
for f in st.faces: f.smooth = True; f.material_index = BRASS
add(bm, st); done('star', bm, 24, dist=.3)
# покажчик-крапля: вісь у (0, 0, 0), вістря вниз; довжина як у фізиці (FL.L)
FLL = (WR + .45) - (WR - .06) - .08 + .07; a = math.degrees(math.acos(.2 / FLL)); drop = [(0, -FLL)] + arc(0, 0, .2, -90 + a, 270 - a, 26)
bm = plate(drop, .0, .10, BRASS, .035, 3, True); inner = [(x * .66, y * .74 + .0) for x, y in drop]; add(bm, plate(inner, .08, .118, ROSE, .02, 3)); add(bm, lathe(new(), [(0, .175)] + [(.07 * cos(math.radians(t)), .12 + .055 * sin(math.radians(t))) for t in range(75, -1, -15)] + [(.07, .1)], 20, BRASS, 'z')); done('flap', bm, 40, dist=.2)
# кронштейн покажчика: латунна скоба за колесом
bm = plate(rrect(-.30, .30, -.30, .62, .13), -.18, -.05, BRASS, .04, 3); add(bm, plate(rrect(-.215, .215, -.215, .53, .08), -.07, -.03, LACQ, .015, 2)); add(bm, box(-.11, .11, .1, 1.1, -.5, -.16, BRASS, .03)); done('brack', bm, 40, dist=.3)

# велике кільце з лампочками за колесом (нерухоме)
halo = [('m', BRASS), (4.86, .0)] + arc(4.95, .10, .09, 180, 30, 8) + [('m', LACQ), (5.06, .08), (5.09, .03), (5.51, .03), (5.54, .08), ('m', BRASS)] + arc(5.65, .10, .09, 150, 0, 8) + arc(5.65, -.02, .09, 0, -80, 5) + [(5.5, -.13), (5.0, -.13), (4.9, -.09)]
rev('halo', halo, 160, BRASS, 'z', 42, .4, close=True)

# стійка: дві точені ноги трикутником, вісь і підп'ятник (стоїть на помості, y=0 — верх помосту)
H = WY - .22; bm = new()
for s in (-1, 1): 
    foot, top = Vector((s * 1.75, .26, -.55)), Vector((s * .12, H - .05, -.42)); add(bm, tube([foot.lerp(top, t) for t in (0, .05, .07, .10, .13, .5, .87, .90, .93, .95, 1)], [.23, .23, .27, .27, .19, .155, .13, .18, .18, .12, .12], 20, WOOD))
    add(bm, tube([foot.lerp(top, t) for t in (.055, .06, .085, .11, .115)], [.24, .285, .295, .285, .2], 20, BRASS))
add(bm, tube([(-1.2, 1.55, -.52), (1.2, 1.55, -.52)], .085, 16, BRASS)); add(bm, box(-2.35, 2.35, 0, .26, -1.05, -.05, WOOD, .05, 3)); add(bm, box(-2.42, 2.42, 0, .09, -1.12, .02, BRASS, .025)); 
add(bm, lathe(new(), [(0, -.2), (.42, -.2), (.42, -.6)] + arc(.36, -.6, .06, 0, -90, 4) + [(0, -.66)], 32, BRASS, 'z'), T(0, H, 0)); done('stand', bm, 40, dist=1.0, ground=0)
# поміст: дві сходинки, латунні канти (килим малює підлога — верх)
dais = [(6.95, 0), (6.95, .05), ('m', BRASS)] + arc(6.90, .085, .04, -10, 100, 5) + [('m', LACQ), (6.62, .125), (6.62, .175), ('m', BRASS)] + arc(6.565, .175, .045, 0, 90, 5) + [(6.5, .22)]
rev('dais', dais, 128, LACQ, 'y', 40, .3, 0)
# тумба пінгвіна (y=0 — верх помосту, верх на 1.28)
ped = [(.98, 0), (.98, .10)] + arc(.93, .10, .05, 0, 90, 4) + [('m', LACQ), (.84, .17), (.80, .22), (.78, .30), (.78, .95), (.80, 1.0), (.86, 1.06), ('m', BRASS), (.95, 1.09)] + arc(.95, 1.14, .05, -80, 90, 6) + [('m', VELV), (.93, 1.20)] + [(.92 * cos(math.radians(t)), 1.205 + .075 * sin(math.radians(t))) for t in range(10, 91, 16)]
rev('ped', ped, 72, BRASS, 'y', 40, .6, 0)
done('rod', tube([(.80, y, 0) for y in (.24, .3, .92, .98)], [.02, .034, .034, .02], 8, BRASS), 40, dist=.2)

# ════════ башня: поверх 5.4 × 1.24 × 1.5 з трьома дверима ════════
FW, FH, FD = 5.4, 1.24, 1.5; DW, DH, DR = 1.0, .93, .2; DX = [-1.5, 0, 1.5]
def wall():
    """стіна з трьома прорізами: полігони навколо арок"""
    b = new(); zf = FD / 2; y0, y1 = 0, FH - .16; xs = [-FW / 2]
    def quad(p, m=TINT): 
        f = b.faces.new([b.verts.new(q) for q in p]); f.material_index = m; f.smooth = True
    for i, cx in enumerate(DX):
        A = [(x * 1.04 + cx, y + .06) for x, y in archp(DW, DH - .02, DR, 12)]; l, r = (DX[i - 1] + cx) / 2 if i else -FW / 2, (DX[i + 1] + cx) / 2 if i < 2 else FW / 2
        quad([(l, y0, zf), (cx - DW * .52, y0, zf), (cx - DW * .52, A[-2][1], zf), (l, A[-2][1], zf)]); quad([(cx + DW * .52, y0, zf), (r, y0, zf), (r, A[1][1], zf), (cx + DW * .52, A[1][1], zf)]); quad([(cx - DW * .52, y0, zf), (cx + DW * .52, y0, zf), (cx + DW * .52, .06, zf), (cx - DW * .52, .06, zf)])
        top = A[1:-1]; xsn = [r] + [p[0] for p in top] + [l]; ysn = [A[1][1]] + [p[1] for p in top] + [A[-2][1]]
        for k in range(len(xsn) - 1):
            if xsn[k] - xsn[k + 1] > 1e-6: quad([(xsn[k + 1], ysn[k + 1], zf), (xsn[k], ysn[k], zf), (xsn[k], y1, zf), (xsn[k + 1], y1, zf)])
        inn = A + [A[0]]                                                    # ніша: боки, задня стінка й долівка
        for p, q in zip(inn, inn[1:]): quad([(p[0], p[1], zf), (p[0], p[1], zf - .55), (q[0], q[1], zf - .55), (q[0], q[1], zf)], HOLE)
        f = b.faces.new([b.verts.new((x, y, zf - .55)) for x, y in A]); f.material_index = HOLE
        # лиштва довкола дверей
        o = archp(DW + .17, DH + .085, DR + .02, 12); add(b, frame([(x + cx, y + .035) for x, y in o], [(x * .985 + cx, y + .05) for x, y in archp(DW, DH - .02, DR, 12)], zf, zf + .055, BRASS))
    for s in (-1, 1): quad([(s * FW / 2, y0, s * zf), (s * FW / 2, y0, -s * zf), (s * FW / 2, y1, -s * zf), (s * FW / 2, y1, s * zf)])
    return b
def frame(o, i, z0, z1, mat):
    b = new(); n = len(o); V = [[b.verts.new((p[0], p[1], z)) for p in q] for q, z in ((o, z0), (o, z1 - .015), ([(a[0] * .85 + c[0] * .15, a[1] * .85 + c[1] * .15) for a, c in zip(o, i)], z1), ([(a[0] * .25 + c[0] * .75, a[1] * .25 + c[1] * .75) for a, c in zip(o, i)], z1), (i, z1 - .02), (i, z0 - .1))]
    for A, B in zip(V, V[1:]):
        for k in range(n - 1): f = b.faces.new([A[k], A[k + 1], B[k + 1], B[k]]); f.material_index = mat; f.smooth = True
    return b
bm = wall()
for x in (-2.55, -.75, .75, 2.55):                                          # пілястри
    add(bm, box(x - .105, x + .105, .1, FH - .2, FD / 2 - .02, FD / 2 + .075, CREAM, .018)); add(bm, box(x - .135, x + .135, 0, .11, FD / 2 - .02, FD / 2 + .105, CREAM, .018)); add(bm, box(x - .135, x + .135, FH - .25, FH - .17, FD / 2 - .02, FD / 2 + .105, BRASS, .015))
for y0, y1, e, m in ((FH - .175, FH - .10, .11, CREAM), (FH - .10, FH - .045, .19, CREAM), (FH - .045, FH, .155, BRASS)): add(bm, box(-FW / 2 - e, FW / 2 + e, y0, y1, -FD / 2 - e, FD / 2 + e, m, .016))
done('tfloor', bm, 34, dist=.5)
# двері: вісь — лівий край (x=0), товщина .07; фільонки, ручка
def door():
    p = [(x + DW / 2, y) for x, y in archp(DW - .02, DH - .035, DR, 12)]; b = plate(p, -.035, .035, WOOD, .014, 2, True)
    pan = lambda x0, x1, y0, y1, r: [(x1, y0)] + ([(x1, y1), (x0, y1)] if not r else [(x + (x0 + x1) / 2, y + y0) for x, y in archp(x1 - x0, y1 - y0, r, 8)][1:-1]) + [(x0, y0)]
    for x0, x1 in ((.12, .46), (.54, .88)):
        for y0, y1, r in ((.10, .40, 0), (.49, .80, 0)): add(b, frame([(x, y) for x, y in pan(x0 - .02, x1 + .02, y0 - .02, y1 + .02, r)] + [(x1 + .02, y0 - .02)], [(x, y) for x, y in pan(x0 + .025, x1 - .025, y0 + .025, y1 - .025, r)] + [(x1 - .025, y0 + .025)], .034, .055, WOOD)); add(b, plate(pan(x0 + .065, x1 - .065, y0 + .065, y1 - .065, r), .03, .052, WOOD, .02, 2))
    add(b, lathe(new(), [(0, .135)] + [(.05 * cos(math.radians(t)), .09 + .045 * sin(math.radians(t))) for t in range(70, -50, -20)] + [(.022, .05), (.022, .045), (.055, .042), (.055, .03)], 16, BRASS, 'z'), T(.915, .45, 0)); return b
done('tdoor', door(), 34, dist=.25)
bm = box(-3.15, 3.15, .0, .24, -1.2, 1.2, WOOD, .04, 3); add(bm, box(-3.02, 3.02, .24, .36, -1.07, 1.07, CREAM, .03)); add(bm, box(-3.2, 3.2, 0, .07, -1.25, 1.25, BRASS, .02)); done('tbase', bm, 40, dist=.6, ground=0)
# дах: чотири схили з черепицею сходинками, латунний шпиль
bm = new(); rw, rd, rh, N = FW / 2 + .42, FD / 2 + .42, 1.35, 8
for k in range(N):
    t0, t1 = k / N, (k + 1) / N; f0 = lambda t: (rw - (rw - .62) * t, rd - (rd - .10) * t, rh * (t ** 1.12)); a, b1 = f0(t0), f0(t1); x0, z0, y0 = a; x1, z1, y1 = b1; e = .035
    lo = [(-x0 - e, y0 - .02, z0 + e), (x0 + e, y0 - .02, z0 + e), (x0 + e, y0 - .02, -z0 - e), (-x0 - e, y0 - .02, -z0 - e)]; md = [(x * 1.0, y0 + .045, z) for x, _, z in lo]; hi = [(-x1, y1 + .02, z1), (x1, y1 + .02, z1), (x1, y1 + .02, -z1), (-x1, y1 + .02, -z1)]
    for A, B in ((lo, md), (md, hi)):
        for q in range(4): f = bm.faces.new([bm.verts.new(v) for v in (A[q], A[(q + 1) % 4], B[(q + 1) % 4], B[q])]); f.material_index = LACQ; f.smooth = True
add(bm, box(-.78, .78, rh - .03, rh + .11, -.2, .2, BRASS, .03)); add(bm, box(-rw - .06, rw + .06, -.08, .0, -rd - .06, rd + .06, BRASS, .02)); add(bm, lathe(new(), [(.16, 0), (.16, .05), (.07, .09), (.05, .16)] + arc(0, .30, .15, -65, 65, 8) + [(.04, .46), (.025, .5), (.012, .78), (0, .8)], 20, BRASS, 'y'), T(0, rh + .1, 0)); done('troof', bm, 30, dist=.6)
arrow = [(0, .36), (-.30, .04), (-.125, .04), (-.125, -.34), (.125, -.34), (.125, .04), (.30, .04)]; done('arrow', plate(arrow, -.06, .06, GREEN, .035, 3, True), 35, dist=.3)
bm = ball((0, 0, 0), .27, IRON, 26, 1, .82); add(bm, lathe(new(), [(.10, .22), (.10, .30), (.085, .315), (.03, .315), (.03, .3)], 18, IRON, 'y'), R(-22) @ T(0, 0, 0)); add(bm, tube([(.115, .29, 0), (.145, .37, 0), (.20, .425, 0), (.265, .43, 0), (.31, .39, 0)], .02, 8, CREAM)); done('bomb', bm, 40, dist=.3)

# ════════ барабан під кубиками: радіус шкіри 2.9 (борт фізики 2.72), y=0 — верх помосту, шкіра на 1.48 ════════
Y = 1.48; rev('drum', [('m', LACQ), (2.84, .30), (2.86, .34), (2.86, Y - .28), (2.84, Y - .2)], 112, LACQ, 'y', 40, .6, 0)
hoop = lambda y, h, r: [(r, y), (r + .05, y - .015), (r + .10, y + .02)] + arc(r + .085, y + h - .045, .045, 0, 120, 5) + [(r + .02, y + h - .015), (r - .03, y + h - .06)]
rev('hoop1', hoop(.12, .24, 2.85), 112, BRASS, 'y', 40, .3, 0); rev('hoop2', hoop(Y - .22, .30, 2.88), 112, BRASS, 'y', 40, .3)
l = box(2.86, 3.0, Y - .62, Y - .40, -.085, .085, BRASS, .03, 3); add(l, tube([(3.02, Y - .5, 0), (3.02, Y - .16, 0)], .024, 8, STEEL)); add(l, tube([(3.02, .34, 0), (3.02, .60, 0)], .024, 8, STEEL)); add(l, box(2.86, 3.0, .56, .78, -.085, .085, BRASS, .03, 3)); add(l, tube([(3.02, Y - .1, 0), (3.02, Y + .02, 0)], .045, 8, BRASS)); done('lug', l, 40, dist=.3)
rr = [0, .5, 1, 1.5, 2, 2.3, 2.5, 2.65, 2.76, 2.84, 2.90]; rev('skin', [(r, 0) for r in rr[::-1]], 72, SKIN, 'y', 60, .1)
# кубик: ребро .85, скруглені кути; очки малює шейдер
b = new(); bmesh.ops.create_cube(b, size=.85); bmesh.ops.bevel(b, geom=b.edges[:], offset=.10, segments=5, profile=.5, affect='EDGES')
for f in b.faces: f.material_index = DIE; f.smooth = True
done('die', b, 60, dist=.1)

# ════════ стіл для карт (y=0 — верх помосту): сукно, шкіряний валик, точена нога; планка-тримач окремо ════════
tb = [('m', FELT), (0, 1.0), (3.0, 1.0), (3.12, .99), ('m', BRASS), (3.13, 1.02), (3.17, 1.02), ('m', ROSE)] + arc(3.33, .985, .165, 170, -60, 14) + [('m', BRASS), (3.36, .80), (3.40, .76), (3.36, .70), ('m', WOOD), (3.1, .66), (1.2, .56), (.62, .46), (.52, .36), (.60, .24), (1.15, .14), ('m', BRASS), (1.5, .11), (1.55, .07), (1.55, 0)]
rev('table', tb, 112, FELT, 'y', 40, .9, 0)
bm = box(-3.8, 3.8, 0, .16, -.26, .26, WOOD, .035, 3); add(bm, box(-3.8, 3.8, .13, .235, .10, .20, BRASS, .025, 3)); add(bm, box(-3.8, 3.8, .13, .30, -.20, -.09, WOOD, .03, 3))
for x in (-2.25, 2.25): add(bm, box(x - .13, x + .13, -.58, .02, -.16, .16, WOOD, .03)); add(bm, box(x - .24, x + .24, -.635, -.56, -.26, .26, BRASS, .02))
done('rail', bm, 40, dist=.4)
# карта 1.6 × 2.3: тонка пластина (лице +z, сорочка −z)
b = plate(rrect(-.8, .8, -1.15, 1.15, .10, 6), -.012, .012, CARD, .004, 1, False, IVORY); f = b.faces.new([b.verts.new((-x, y, -.012)) for x, y in rrect(-.8, .8, -1.15, 1.15, .10, 6)]); f.material_index = CBACK; done('card', b, 30, dist=.1)
# фішка: радіус 1, товщина .26 (розмір задає сцена); смуги по ребру малює шейдер
c = [(0, .13), ('m', CHIP), (.60, .13), (.64, .118), (.66, .118), (.70, .13), (.93, .13)] + arc(.93, .06, .07, 90, 0, 4) + [(1.0, -.06)] + arc(.93, -.06, .07, 0, -90, 4) + [(0, -.13)]; rev('chip', c, 40, CHIP, 'y', 50, .2)
pack(OUT + '/kit.bin')
