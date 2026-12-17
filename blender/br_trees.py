# Батл Рояль, велика карта: ВЛАСНІ дерева й кущі. Назви ті самі (K_L_pine_t1…), bigmap.json не міняється; старі вузли викинуто з bigmap_kit.glb.
#   python tools/br_textures_trees.py ; E:\Blender\blender.exe -b --factory-startup --python blender/br_trees.py   → public/models/br/bigmap_trees.glb
# Крона ялини — яруси-«спідниці» (конус із бахромою), листяні — «подушки» (чотирикутник із піднятою серединою) по поверхні крони.
# Нормалі й затінення рахуємо тут: від осередку крони назовні, тож світло лягає як на об'єм. Матеріал BR_leaf2 (без puff() у brcore.js).
import bpy, math, os, random
from mathutils import Vector
OUT = r'D:\KICKplay-main\public\models\br'
bpy.ops.wm.read_factory_settings(use_empty=True); SC = bpy.context.scene; tau = math.tau
def lin(h): return tuple((lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)(int(h[i:i + 2], 16) / 255) for i in (1, 3, 5))
def mix(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))
def mul(c, k): return tuple(x * k for x in c)
TILE = {0: (0.0, 0.5), 1: (0.5, 0.5), 2: (0.0, 0.0), 3: (0.5, 0.0)}; E = 0.008
def uv(tile, u, v): a, b = TILE[tile]; s = 0.5 - 2 * E; return (a + E + u * s, b + E + v * s)
class M:
    def __init__(s, seed): s.v = []; s.f = []; s.c = []; s.n = []; s.u = []; s.m = []; s.R = random.Random(seed)
    def face(s, P, N, C, U, mat):
        b = len(s.v); s.v += [tuple(p) for p in P]; s.f.append(tuple(range(b, b + len(P)))); s.n += [tuple(Vector(n).normalized()) for n in N]; s.c += C; s.u += U; s.m.append(mat)
def trunk(g, pts, c0, c1, n=7, root=1.5, cap=False):
    """стовбур чи гілка вздовж точок (x, y, z, r)"""
    R = []; L = 0
    for i, (x, y, z, r) in enumerate(pts):
        if i: L += (Vector(pts[i][:3]) - Vector(pts[i - 1][:3])).length
        a = Vector(pts[max(0, i - 1)][:3]); b = Vector(pts[min(len(pts) - 1, i + 1)][:3]); d = (b - a).normalized(); s = d.cross(Vector((0.3, 1, 0))).normalized(); t = s.cross(d)
        R.append([(Vector((x, y, z)) + (s * math.cos(k / n * tau) + t * math.sin(k / n * tau)) * r, s * math.cos(k / n * tau) + t * math.sin(k / n * tau), (k / n * max(1, round(pts[0][3] * tau / 0.9)), L / 1.4)) for k in range(n + 1)])
    for i in range(len(R) - 1):
        ca, cb = mix(c0, c1, i / (len(R) - 1)), mix(c0, c1, (i + 1) / (len(R) - 1))
        if i == 0: ca = mul(ca, 0.62)
        for k in range(n):
            q = [R[i][k + 1], R[i][k], R[i + 1][k], R[i + 1][k + 1]]; cc = [ca, ca, cb, cb]
            nn = (q[1][0] - q[0][0]).cross(q[2][0] - q[0][0])
            if nn.dot(q[0][1]) < 0: q = q[::-1]; cc = cc[::-1]
            g.face([p[0] for p in q], [p[1] for p in q], cc, [p[2] for p in q], 'bark')
def spruce(g, h, tiers, base, rad, ca, cb, bark, top=0.0, droop=0.55, seg=(7, 6, 5)):
    R = g.R; trunk(g, [(0, 0, -0.5, 0.021 * h + 0.06), (0, 0, h * base * 0.6, 0.0165 * h + 0.02), (0, 0, h * 0.80, 0.03)], bark, mul(bark, 0.75), n=6)
    for k in range(tiers):
        t = k / (tiers - 1); z1 = h * (base + (0.90 - base) * t ** 0.92); r = rad * (1 - t) ** 0.82 + 0.09 * rad + 0.10; step = h * (1 - base) / tiers; z0 = min(h * 1.0, z1 + step * 1.05 + r * 0.28)
        n = seg[0] if t < 0.35 else seg[1] if t < 0.75 else seg[2]; ph = R.random() * tau; tone = mix(ca, cb, 0.15 + 0.75 * t); ri = r * 0.10; V = []
        ox, oy = R.uniform(-0.05, 0.05) * r, R.uniform(-0.05, 0.05) * r
        for j in range(n): a = ph + j / n * tau; q = r * (1.05 if j % 2 else 0.86) * R.uniform(0.92, 1.08); V.append((a, q, z1 - q * (droop - 0.35) * R.uniform(0.7, 1.3) - (0.06 * r if j % 2 else -0.05 * r)))
        sh = 0.60 + 0.40 * t                                                                       # нижні яруси в затінку верхніх
        for j in range(n):
            (a0, r0, y0), (a1, r1, y1) = V[j], V[(j + 1) % n]; fl = j % 2; u0, u1 = (1, 0) if fl else (0, 1)
            if n % 2 and j == n - 1: u0, u1 = 0, 0.0 + 1.0 if V[0] is None else (1 if not fl else 0)
            P = [(ri * math.cos(a0) + ox * .5, ri * math.sin(a0) + oy * .5, z0), (r0 * math.cos(a0) + ox, r0 * math.sin(a0) + oy, y0), (r1 * math.cos(a1) + ox, r1 * math.sin(a1) + oy, y1), (ri * math.cos(a1) + ox * .5, ri * math.sin(a1) + oy * .5, z0)]
            NO = lambda a, e: (math.cos(a) * e, math.sin(a) * e, 0.62); ci, co = mul(tone, 0.42 * sh), mul(tone, 1.06 * sh * R.uniform(0.93, 1.07))
            g.face(P, [NO(a0, 0.5), NO(a0, 0.85), NO(a1, 0.85), NO(a1, 0.5)], [ci, co, co, ci], [uv(1, u0, 1), uv(1, u0, 0.06), uv(1, u1, 0.06), uv(1, u1, 1)], 'leaf2')
    for j in range(4):                                                                             # верхівка — вузький конус
        a0, a1 = j * tau / 4, (j + 1) * tau / 4; r = 0.040 * h; N = [(math.cos(a), math.sin(a), 0.6) for a in (a0, (a0 + a1) / 2, a1)]; u0, u1 = (1, 0) if j % 2 else (0, 1)
        g.face([(r * math.cos(a0), r * math.sin(a0), h * 0.915), (r * math.cos(a1), r * math.sin(a1), h * 0.915), (0, 0, h * 1.04)], [N[0], N[2], N[1]], [mul(cb, 0.95)] * 2 + [mul(cb, 0.85)], [uv(1, u0, 0.08), uv(1, u1, 0.08), uv(1, 0.5, 0.75)], 'leaf2')
def pad(g, p, d, size, tile, col, C0, Rv, up=0.25, bulge=0.26, tilt=0.35, lo=0.0, hi=1.0):
    """«подушка» листя: центр p, дивиться у d; кути відігнуті назад — крона кругла й не має пласких країв"""
    R = g.R; d = (Vector(d) + Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-1, 1))) * tilt).normalized(); s = d.cross(Vector((0, 0, 1))); s = (s if s.length > 0.1 else Vector((1, 0, 0))).normalized(); t = s.cross(d); ro = R.uniform(-0.45, 0.45) if tile == 2 else R.random() * tau
    s, t = s * math.cos(ro) + t * math.sin(ro), t * math.cos(ro) - s * math.sin(ro); p = Vector(p); c = p + d * size * bulge * 0.55; Q = [p + (s * x + t * y) * size / 2 - d * size * bulge * 0.45 for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; UV = [(0, 0), (1, 0), (1, 1), (0, 1)]
    def nrm(q): v = Vector(((q.x - C0[0]) / Rv[0], (q.y - C0[1]) / Rv[0], (q.z - C0[2]) / Rv[1])); return (v.normalized() + Vector((0, 0, up)))
    def clr(q):                                                                                    # низ і глибина крони темніші
        v = math.sqrt(((q.x - C0[0]) / Rv[0]) ** 2 + ((q.y - C0[1]) / Rv[0]) ** 2 + ((q.z - C0[2]) / Rv[1]) ** 2); z = (q.z - (C0[2] - Rv[1])) / (2 * Rv[1]); return mul(col, (0.50 + 0.52 * min(1, max(0, z))) * (0.62 + 0.40 * min(1.0, v)))
    for i in range(4):
        j = (i + 1) % 4; g.face([c, Q[i], Q[j]], [nrm(c), nrm(Q[i]), nrm(Q[j])], [clr(c), clr(Q[i]), clr(Q[j])], [uv(tile, 0.5, 0.5), uv(tile, *UV[i]), uv(tile, *UV[j])], 'leaf2')
def crown(g, C0, Rv, n, size, tile, cols, zmin=-0.55, **kw):
    for k in range(n):
        z = 1 - (1 - zmin) * (k + 0.5) / n; a = k * 2.39996 + g.R.uniform(-0.25, 0.25); r = math.sqrt(max(0, 1 - z * z)); d = Vector((r * math.cos(a), r * math.sin(a), z)); q = g.R.uniform(0.66, 0.90)
        pad(g, (C0[0] + d.x * Rv[0] * q, C0[1] + d.y * Rv[0] * q, C0[2] + d.z * Rv[1] * q), d, size * g.R.uniform(0.88, 1.15), tile, g.R.choice(cols), C0, Rv, **kw)
OBJ = {}
def make(name, seed):
    def deco(fn): g = M(seed); fn(g); OBJ[name] = g; return fn
    return deco
SP = [lin('#2c4229'), lin('#48603a')]; BK = lin('#5a4c40')
@make('L_pine_t1', 11)
def _(g): spruce(g, 15.0, 8, 0.24, 2.75, SP[0], SP[1], BK)
@make('L_pine_t2', 12)
def _(g): spruce(g, 12.0, 7, 0.26, 2.15, lin('#33492b'), lin('#536a3c'), BK)
@make('L_pine_t4', 14)
def _(g): spruce(g, 7.4, 5, 0.13, 1.75, lin('#344d2d'), lin('#587042'), BK)
@make('L_pine_t3', 13)
def _(g):                                                                                          # сосна: високий рудий стовбур, крона пучками нагорі
    trunk(g, [(0, 0, -0.5, 0.40), (0.05, 0.0, 5.5, 0.29), (0.20, 0.10, 11.0, 0.21), (0.05, 0.15, 16.6, 0.07)], lin('#5b4a3d'), lin('#a06a42'), n=7)
    cols = [lin('#3c5535'), lin('#46603a'), lin('#516b42')]
    for (x, y, z, r, rz, n, s) in ((1.9, 0.5, 11.2, 1.5, 0.55, 4, 2.5), (-1.7, 1.2, 12.5, 1.6, 0.6, 5, 2.5), (0.2, -1.7, 13.3, 1.6, 0.6, 5, 2.5), (1.1, 1.0, 14.6, 1.5, 0.7, 5, 2.4), (-0.4, -0.1, 16.1, 1.6, 0.95, 7, 2.4)):
        if z < 16: trunk(g, [(0.15, 0.1, z - 1.1, 0.11), (x, y, z - 0.1, 0.05)], lin('#8a5e3e'), lin('#7a5a40'), n=4)
        crown(g, (x, y, z), (r, rz), n, s, 3, cols, zmin=-0.1, up=0.5, tilt=0.45, bulge=0.2)
OK = [lin('#4a5f2f'), lin('#566b35'), lin('#62773c')]
@make('L_tree_oak1', 21)
def _(g):                                                                                          # дуб: широка крона з кількох куль
    bk = lin('#5c4f42'); trunk(g, [(0, 0, -0.5, 0.60), (0.05, 0, 0.7, 0.42), (0.1, 0.05, 3.6, 0.32), (0.1, 0.1, 5.6, 0.16)], bk, bk, n=8)
    B = [((1.9, 0.6, 5.5), (1.9, 1.5), 6), ((-1.7, 1.1, 5.8), (1.9, 1.5), 6), ((-0.2, -1.9, 5.5), (1.8, 1.45), 6), ((0.1, 0.1, 7.5), (2.2, 1.75), 8)]
    for c, r, n in B:
        if c[2] < 7: trunk(g, [(0.1, 0.05, 3.2, 0.20), (c[0] * 0.75, c[1] * 0.75, c[2] - 0.5, 0.08)], bk, bk, n=5)
        crown(g, c, r, n, 3.0, 0, OK, zmin=-0.45)
@make('L_tree_oak2', 22)
def _(g):                                                                                          # липа: вища й стрункіша
    bk = lin('#63574a'); cols = [lin('#54693a'), lin('#60753f'), lin('#6d8047')]; trunk(g, [(0, 0, -0.5, 0.46), (0, 0, 0.6, 0.31), (0.05, 0.05, 4.2, 0.24), (0, 0, 8.0, 0.08)], bk, bk, n=7)
    crown(g, (0, 0, 6.2), (2.35, 3.0), 18, 2.7, 0, cols, zmin=-0.75); crown(g, (0.9, -0.5, 4.5), (1.5, 1.1), 4, 2.2, 0, cols, zmin=0.0)
@make('L_birch_m', 23)
def _(g):
    wh = lin('#d9d6cb'); trunk(g, [(0, 0, -0.5, 0.25), (0.06, 0, 3.0, 0.17), (-0.05, 0.08, 7.0, 0.11), (0.05, 0, 10.2, 0.03)], wh, lin('#c9c5b8'), n=7); dk = lin('#2b2926')
    for i in range(9):                                                                             # чорні риски на корі
        z = 0.15 + i * 0.62 + g.R.uniform(-0.1, 0.1); a = i * 2.4; r = 0.262 - z * 0.0262 if z < 3 else 0.178 - (z - 3) * 0.015; w = g.R.uniform(0.35, 0.6); hh = 0.035 + 0.05 * (i % 3 == 0) + (0.10 if i == 0 else 0); x0 = 0.06 * min(1, z / 3)
        P = [(x0 + r * 1.03 * math.cos(a + s * w), r * 1.03 * math.sin(a + s * w), z + t * hh) for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; N = [(math.cos(a), math.sin(a), 0)] * 4; g.face(P, N, [dk] * 4, [(0, 0), (.2, 0), (.2, .1), (0, .1)], 'bark')
    cols = [lin('#6c7d3e'), lin('#7a8a47'), lin('#66783a')]
    crown(g, (0.05, 0, 7.1), (1.55, 3.4), 17, 2.15, 2, cols, zmin=-0.8, tilt=0.4); crown(g, (0.7, 0.5, 4.9), (1.0, 0.9), 3, 1.7, 2, cols, zmin=0.0); crown(g, (-0.8, -0.3, 5.7), (1.0, 0.9), 3, 1.7, 2, cols, zmin=0.0)
@make('L_bush_m1', 31)
def _(g): crown(g, (0, 0, 0.55), (1.10, 0.85), 6, 1.85, 0, [lin('#4c5f31'), lin('#586b39'), lin('#647641')], zmin=0.0, tilt=0.25)
@make('L_bush_m2', 32)
def _(g): crown(g, (0, 0, 0.42), (0.85, 0.70), 5, 1.6, 2, [lin('#55683a'), lin('#667543'), lin('#6f7c47')], zmin=0.05, tilt=0.25)
# ══ ПОЛЯ: латки посівів (o_crops.webp, tools/br_textures_crops.py); де вони стоять — tools/br_fields.py → bigmap.json "crops" ══
def cuv(t, u, v): e = 0.006; return ((t % 2) * 0.5 + e + u * (0.5 - 2 * e), 1 - (t // 2 + 1) / 3 + e + v * (1 / 3 - 2 * e))
GR = (0.357,) * 3
def strip(g, t, x0, y0, x1, y1, h, lean=(0, 0), z=-0.25, k=1.0, dark=0.55, v1=1.0):
    g.face([(x0, y0, z), (x1, y1, z), (x1 + lean[0], y1 + lean[1], h), (x0 + lean[0], y0 + lean[1], h)], [(0, 0, 1)] * 4, [mul(GR, k * dark)] * 2 + [mul(GR, k)] * 2, [cuv(t, 0, 0), cuv(t, 1, 0), cuv(t, 1, v1), cuv(t, 0, v1)], 'crop')
def flat(g, t, w, d, h, k=1.0): g.face([(-w / 2, -d / 2, h), (w / 2, -d / 2, h), (w / 2, d / 2, h), (-w / 2, d / 2, h)], [(0, 0, 1)] * 4, [mul(GR, k)] * 4, [cuv(t, *((q - 0.5) * (0.9 if t == 1 else 1) + 0.5 for q in c)) for c in ((0, 0), (1, 0), (1, 1), (0, 1))], 'crop')   # пшениця: без прозорого краю плитки
@make('C_wheat', 41)                                                                               # 3.0 × 1.6 м, висота 0.95
def _(g):
    flat(g, 1, 3.28, 1.66, 0.66, 0.92)
    # смуги навскіс — щоб поле не розпадалося на «клітинки»
    for y0, y1, l, h in ((-0.80, -0.42, -0.10, 0.95), (-0.10, -0.44, 0.08, 0.99), (0.02, 0.46, -0.08, 0.92), (0.80, 0.50, 0.10, 0.97)): strip(g, 0, -1.5, y0, 1.5, y1, h, (0, l))
    for x0, x1, l, h in ((-1.42, -0.55, -0.10, 0.90), (1.42, 0.45, 0.10, 0.94)): strip(g, 0, x0, -0.8, x1, 0.8, h, (l, 0))
def rosette(name, seed, tint, r):
    @make(name, seed)                                                                              # рядок 3 м: п'ять голівок
    def _(g):
        for i in range(5):
            x = (i - 2) * 0.6 + g.R.uniform(-0.05, 0.05); y = g.R.uniform(-0.05, 0.05); q = r * g.R.uniform(0.85, 1.1); a = g.R.random() * tau; P = [(x + q * math.cos(a + k * tau / 4), y + q * math.sin(a + k * tau / 4), 0.02) for k in range(4)]; U = [(0, 0), (1, 0), (1, 1), (0, 1)]
            for k in range(4): j = (k + 1) % 4; g.face([(x, y, 0.36), P[k], P[j]], [(0, 0, 1)] * 3, [tint, mul(tint, 0.7), mul(tint, 0.7)], [cuv(4, 0.5, 0.5), cuv(4, *U[k]), cuv(4, *U[j])], 'crop')
rosette('C_cabb', 43, GR, 0.44); rosette('C_beet', 44, (0.40, 0.21, 0.30), 0.40)
@make('C_weed', 45)                                                                                # бур'ян і маки по межі
def _(g):
    global GR; GR = (0.30, 0.40, 0.25)                                                              # зеленіше, під колір трави
    strip(g, 5, -1.3, -0.25, 1.3, 0.2, 0.80, (0, -0.45), dark=0.8); strip(g, 5, 1.2, 0.0, -1.2, 0.35, 0.70, (0, 0.5), k=0.95, dark=0.8)
MAT = {}
def mat(n):
    if n not in MAT: m = bpy.data.materials.new('BR_' + n); m.use_nodes = True; b = next(q for q in m.node_tree.nodes if q.type == 'BSDF_PRINCIPLED'); a = m.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'; m.node_tree.links.new(a.outputs['Color'], b.inputs['Base Color']); m.use_backface_culling = n == 'bark'; MAT[n] = m
    return MAT[n]
objs = []
for name, g in OBJ.items():
    me = bpy.data.meshes.new('K_' + name); me.from_pydata(g.v, [], g.f); ms = list(dict.fromkeys(g.m)); [me.materials.append(mat(m)) for m in ms]
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); ul = me.uv_layers.new(name='UVMap')
    for p in me.polygons: p.material_index = ms.index(g.m[p.index]); p.use_smooth = True
    for l in me.loops: ca.data[l.index].color = (*[min(1, x) for x in g.c[l.vertex_index]], 1); ul.data[l.index].uv = g.u[l.vertex_index]
    me.color_attributes.active_color = ca; me.color_attributes.render_color_index = 0; me.normals_split_custom_set([g.n[l.vertex_index] for l in me.loops])
    o = bpy.data.objects.new('K_' + name, me); SC.collection.objects.link(o); o.select_set(True); objs.append(o); print('TREE', name, 'трикутників', sum(len(f) - 2 for f in g.f), 'висота', round(max(v[2] for v in g.v), 1), 'радіус', round(max(math.hypot(v[0], v[1]) for v in g.v), 1))
bpy.context.view_layer.objects.active = objs[0]; F = os.path.join(OUT, 'bigmap_trees.glb')
bpy.ops.export_scene.gltf(filepath=F, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True); print('GLB', os.path.getsize(F))
