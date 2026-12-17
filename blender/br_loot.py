# Лут Батл Рояля: бронежилет, шолом, аптечка, ящик бронебійних патронів. Моделі власні.
# Запуск у живому Blender: exec(open(r'D:\KICKplay-main\blender\br_loot.py', encoding='utf-8').read())
#   або headless: E:\Blender\blender.exe -b --factory-startup --python blender/br_loot.py
# Результат: public/models/br/loot.glb — меші Loot_vest, Loot_helm, Loot_med, Loot_ammo (вершинні кольори із затіненням у щілинах).
# Працює у власній сцені BR_Loot, інші сцени не чіпає. Осі: z — угору, низ предмета — z = 0, перед — −y.
import bpy, bmesh, math, os, random
from mathutils import Matrix, Vector, Euler, noise
from mathutils.bvhtree import BVHTree
OUT = r'D:\KICKplay-main\public\models\br\loot.glb'
random.seed(7)

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

old_scene = bpy.context.window.scene if bpy.context.window else bpy.context.scene
sc = bpy.data.scenes.get('BR_Loot') or bpy.data.scenes.new('BR_Loot')
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
if bpy.context.window: bpy.context.window.scene = sc

class Model:
    def __init__(s): s.bm = bmesh.new(); s.col = s.bm.loops.layers.float_color.new('Color')
    def paint(s, faces, col, smooth=False):
        for f in faces:
            f.smooth = smooth
            for l in f.loops: l[s.col] = (*col, 1)
    def merge(s, b2, col, M, smooth=False):
        me = bpy.data.meshes.new('tmp'); b2.to_mesh(me); b2.free()
        me.transform(M); n = len(s.bm.faces); s.bm.from_mesh(me); bpy.data.meshes.remove(me)
        s.bm.faces.ensure_lookup_table(); s.paint(s.bm.faces[n:], col, smooth)
    def box(s, size, pos, col, rot=(0, 0, 0), bev=0.008, seg=1, shape=None):
        """коробка з фаскою; shape(v) — підправити вершини (у місцевих осях) до фаски"""
        b = bmesh.new(); bmesh.ops.create_cube(b, size=1)
        for v in b.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if shape:
            for v in b.verts: shape(v)
        if bev: bmesh.ops.bevel(b, geom=b.edges[:], offset=min(bev, min(size) * 0.45), segments=seg, profile=0.6, affect='EDGES', clamp_overlap=True)
        s.merge(b, col, Matrix.Translation(pos) @ Euler(rot).to_matrix().to_4x4())
    def cyl(s, r, h, pos, col, rot=(0, 0, 0), r2=None, n=14, smooth=True):
        b = bmesh.new(); bmesh.ops.create_cone(b, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=h)
        k = len(s.bm.faces); s.merge(b, col, Matrix.Translation(pos) @ Euler(rot).to_matrix().to_4x4(), smooth)
        for f in list(s.bm.faces)[k:]:
            if len(f.verts) > 4: f.smooth = False
    def strip(s, pts, w, t, col, side):
        """стрічка (лямка) завширшки w і завтовшки t уздовж точок pts; side(i) — напрям ширини"""
        rings = []
        for i, p in enumerate(pts):
            p = Vector(p); d = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
            u = Vector(side(i) if callable(side) else side).normalized(); n = d.cross(u).normalized()
            rings.append([s.bm.verts.new(p + u * a * w / 2 + n * b * t / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        fs = []
        for a, b in zip(rings, rings[1:]):
            for k in range(4): fs.append(s.bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k])))
        fs.append(s.bm.faces.new(rings[0][::-1])); fs.append(s.bm.faces.new(rings[-1])); s.paint(fs, col)
    def finish(s, name, grain=0.10, ao=0.75, dist=0.10):
        bm = s.bm; bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bmesh.ops.triangulate(bm, faces=bm.faces[:])
        bm.normal_update(); bm.verts.ensure_lookup_table()
        tree = BVHTree.FromBMesh(bm); dirs = []
        for k in range(40):   # рівномірні напрямки на сфері
            z = 1 - 2 * (k + 0.5) / 40; a = k * 2.399963; r = math.sqrt(1 - z * z); dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
        memo = {}
        for f in bm.faces:
            for l in f.loops:
                p = l.vert.co; n = l.vert.normal if f.smooth else f.normal; key = (l.vert.index, round(n.x, 1), round(n.y, 1), round(n.z, 1))
                if key not in memo:
                    hit = tot = 0.0
                    for d in dirs:
                        c = d.dot(n)
                        if c <= 0.08: continue
                        tot += c; h = tree.ray_cast(p + n * 0.002, d, dist)
                        if h[0] is not None: hit += c * (1 - h[3] / dist * 0.6)
                    g = 1 + grain * noise.noise(p * 22) + grain * 0.6 * noise.noise(p * 70)
                    memo[key] = (1 - ao * hit / max(tot, 1e-6)) * g * (0.86 + 0.14 * min(1, p.z / 0.12))
                k = memo[key]; c = l[s.col]; l[s.col] = (min(1, c[0] * k), min(1, c[1] * k), min(1, c[2] * k), 1)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        me.color_attributes.active_color = me.color_attributes['Color']; me.color_attributes.render_color_index = 0
        o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); o.data.materials.append(MAT); return o

MAT = bpy.data.materials.get('LootMat') or bpy.data.materials.new('LootMat'); MAT.use_nodes = True
nt = MAT.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
for n in [n for n in nt.nodes if n.type == 'VERTEX_COLOR']: nt.nodes.remove(n)
vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Color'; nt.links.new(vc.outputs[0], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.72; bsdf.inputs['Metallic'].default_value = 0.0

# ── бронежилет (плитник): дві плити, лямки, бічні пояси, підсумки, ряди стропи ──
TAN = lin('#8d7a55'); TAN2 = lin('#74633f'); TAN3 = lin('#5c4e33'); BLK = lin('#24262a'); BUCK = lin('#33363b')
m = Model()
def plate(y, sgn):
    def shp(v):   # зрізані верхні кути й легкий вигин плити по тулубу
        if v.co.z > 0: v.co.x *= 0.70
        v.co.y += 0.0
    m.box((0.36, 0.062, 0.46), (0, y, 0.27), TAN, rot=(sgn * -0.05, 0, 0), bev=0.026, seg=3, shape=shp)
    m.box((0.33, 0.03, 0.20), (0, y + sgn * 0.026, 0.155), TAN2, bev=0.010)
plate(-0.125, -1); plate(0.125, 1)
for sx in (-1, 1):
    # плечові лямки — дугою з переду на спину
    pts = [(sx * 0.105, -0.128 + 0.256 * k / 12, 0.475 + 0.085 * math.sin(math.pi * k / 12)) for k in range(13)]
    m.strip([(sx * 0.105, -0.150, 0.36)] + pts + [(sx * 0.105, 0.150, 0.36)], 0.066, 0.024, TAN2, (1, 0, 0))
    m.box((0.074, 0.11, 0.030), (sx * 0.105, 0, 0.566), TAN3, bev=0.012)                       # накладка на плече
    m.box((0.052, 0.022, 0.040), (sx * 0.105, -0.166, 0.405), BUCK, bev=0.006)                 # фастекс
    # бічний пояс
    pts = [(sx * (0.160 + 0.050 * math.sin(math.pi * k / 10)), -0.110 + 0.220 * k / 10, 0.145) for k in range(11)]
    m.strip(pts, 0.135, 0.022, TAN2, (0, 0, 1))
    for z in (0.105, 0.145, 0.185):
        pts = [(sx * (0.174 + 0.050 * math.sin(math.pi * k / 10)), -0.100 + 0.200 * k / 10, z) for k in range(11)]
        m.strip(pts, 0.020, 0.006, TAN3, (0, 0, 1))
for k in range(3):                                                                              # підсумки під магазини
    x = (k - 1) * 0.106
    m.box((0.092, 0.050, 0.150), (x, -0.196, 0.135), TAN, bev=0.012)
    m.box((0.094, 0.056, 0.052), (x, -0.198, 0.200), TAN2, bev=0.012)
    m.box((0.024, 0.008, 0.075), (x, -0.228, 0.170), BLK, bev=0.003)
    m.box((0.056, 0.030, 0.030), (x, -0.192, 0.232), BLK, bev=0.006)                           # край магазина
for z in (0.285, 0.320, 0.355):                                                                 # стропи на грудях і спині
    w = 0.27 if z < 0.35 else 0.24
    m.box((w, 0.010, 0.018), (0, -0.170, z), TAN3, rot=(0.05, 0, 0), bev=0.003)
for z in (0.10, 0.14, 0.18, 0.22, 0.28, 0.32, 0.36): m.box((0.27 if z < 0.35 else 0.24, 0.010, 0.018), (0, 0.172, z), TAN3, bev=0.003)
m.box((0.125, 0.012, 0.052), (0, -0.168, 0.408), BLK, rot=(0.05, 0, 0), bev=0.004)              # липучка під шеврон
m.strip([(-0.045, 0.165, 0.435), (-0.040, 0.195, 0.475), (0, 0.205, 0.488), (0.040, 0.195, 0.475), (0.045, 0.165, 0.435)], 0.026, 0.012, BLK, (0, 1, 0.5))   # ручка евакуації
vest = m.finish('Loot_vest')

# ── шолом: купол із вирізами над вухами, рейки, кріплення приладу, ремінець ──
GRN = lin('#5d6146'); GRN2 = lin('#4a4d38'); m = Model()
def dome(r, zc, inner):
    b = bmesh.new(); NU, NV = 36, 14; rows = []
    for j in range(NV + 1):
        row = []
        for i in range(NU):
            a = i / NU * math.tau; s_ = abs(math.sin(a)); front = -math.sin(a)      # a: 0 — праворуч, −y — перед
            side = abs(math.cos(a))
            low = -0.030 - 0.055 * max(0, side - 0.45) / 0.55 * (0.15 if side > 0.80 else 1.0) - (0.045 if front < -0.45 else 0.0) * 1.0 + (0.018 if front > 0.6 else 0)
            t = j / NV; ph = math.pi / 2 * (1 - t); z = math.sin(ph); rr = math.cos(ph)
            if j == NV: z, rr = 0, 1
            zz = z * 0.150; x = math.cos(a) * rr * 0.128; y = math.sin(a) * rr * 0.152
            k = max(0, (t - 0.62) / 0.38); zz = zz + (low - 0) * k * k
            row.append(b.verts.new(((x * r), (y * r), zc + zz * r)))
        rows.append(row)
    for A, B in zip(rows, rows[1:]):
        for i in range(NU):
            q = (A[i], B[i], B[(i + 1) % NU], A[(i + 1) % NU]); b.faces.new(q[::-1] if inner else q)
    bmesh.ops.remove_doubles(b, verts=b.verts[:], dist=1e-5); return b, rows
b1, _ = dome(1.0, 0.105, False); bmesh.ops.recalc_face_normals(b1, faces=b1.faces[:])
bmesh.ops.solidify(b1, geom=b1.faces[:], thickness=0.013)
m.merge(b1, GRN, Matrix.Identity(4), True)
for sx in (-1, 1):
    m.box((0.016, 0.135, 0.026), (sx * 0.131, 0.010, 0.112), BLK, rot=(0, sx * -0.10, 0), bev=0.005)     # рейка
    for k in range(4): m.box((0.022, 0.012, 0.030), (sx * 0.133, -0.038 + k * 0.032, 0.112), BUCK, rot=(0, sx * -0.10, 0), bev=0.003)
    m.strip([(sx * 0.112, -0.045, 0.085), (sx * 0.100, -0.052, 0.045), (sx * 0.060, -0.062, 0.016), (0, -0.066, 0.010)], 0.020, 0.005, TAN3, (0, 1, 0.2))
    m.strip([(sx * 0.112, 0.075, 0.080), (sx * 0.102, 0.020, 0.040), (sx * 0.060, -0.055, 0.016)], 0.018, 0.005, TAN3, (0.3 * sx, 0.6, 0.5))
m.box((0.058, 0.018, 0.052), (0, -0.146, 0.168), BLK, rot=(-0.32, 0, 0), bev=0.006); m.box((0.034, 0.020, 0.026), (0, -0.158, 0.166), BUCK, rot=(-0.32, 0, 0), bev=0.004)   # кріплення приладу
for ax, ay in ((0, -8), (34, 14), (-34, 14), (0, 42)):                                             # липучки — по дотичній до купола
    d = Vector((math.sin(math.radians(ax)) * math.cos(math.radians(ay)), math.sin(math.radians(ay)), math.cos(math.radians(ax)) * math.cos(math.radians(ay))))
    k = 1 / math.sqrt((d.x / 0.128) ** 2 + (d.y / 0.152) ** 2 + (d.z / 0.150) ** 2); p = d * k; nn = Vector((p.x / 0.128 ** 2, p.y / 0.152 ** 2, p.z / 0.150 ** 2)).normalized()
    m.box((0.046, 0.058, 0.010), p + Vector((0, 0, 0.105)) + nn * 0.001, GRN2, rot=nn.to_track_quat('Z', 'Y').to_euler(), bev=0.003)
m.box((0.085, 0.010, 0.035), (0, 0.153, 0.150), GRN2, rot=(0.28, 0, 0), bev=0.004)
helm = m.finish('Loot_helm', grain=0.14)

# ── аптечка: білий кейс із зеленим хрестом, ручка, замки ──
WHT = lin('#e6e7e2'); WHT2 = lin('#c3c6c2'); GCR = lin('#0f8a45'); m = Model()
m.box((0.40, 0.17, 0.27), (0, 0, 0.140), WHT, bev=0.024, seg=3)
m.box((0.412, 0.026, 0.282), (0, 0, 0.140), WHT2, bev=0.011)                                       # шов кейса
for sy in (-1, 1):
    m.box((0.150, 0.012, 0.050), (0, sy * 0.087, 0.140), GCR, bev=0.003); m.box((0.050, 0.0122, 0.150), (0, sy * 0.087, 0.140), GCR, bev=0.003)
    for sx in (-1, 1): m.box((0.034, 0.010, 0.016), (sx * 0.150, sy * 0.086, 0.048), WHT2, bev=0.003)
for sx in (-1, 1):
    m.box((0.044, 0.052, 0.024), (sx * 0.115, 0, 0.284), BUCK, bev=0.006)                          # замки
    m.box((0.022, 0.026, 0.046), (sx * 0.066, 0, 0.300), BLK, bev=0.006)
m.box((0.152, 0.030, 0.024), (0, 0, 0.326), BLK, bev=0.010, seg=3)                                  # ручка
for sx in (-1, 1):
    for sz in (0, 1): m.box((0.036, 0.176, 0.036), (sx * 0.186, 0, 0.022 + sz * 0.236), WHT2, bev=0.012)   # кути
med = m.finish('Loot_med', grain=0.05)

# ── бронебійні патрони: відкритий металевий ящик, у ньому ряди патронів із чорними кінчиками ──
OLV = lin('#4c5233'); OLV2 = lin('#3b4028'); BRS = lin('#c8963a'); COP = lin('#a8602f'); TIP = lin('#15161a'); YEL = lin('#e3b22c'); m = Model()
W_, D_, H_ = 0.36, 0.19, 0.20; t = 0.012
m.box((W_, D_, t), (0, 0, 0.012), OLV2, bev=0.004)
for sy in (-1, 1): m.box((W_, t, H_), (0, sy * (D_ / 2 - t / 2), 0.008 + H_ / 2), OLV, bev=0.004)
for sx in (-1, 1): m.box((t, D_, H_), (sx * (W_ / 2 - t / 2), 0, 0.008 + H_ / 2), OLV, bev=0.004)
for sy in (-1, 1): m.box((W_ + 0.014, 0.010, 0.016), (0, sy * D_ / 2, H_ - 0.002), OLV2, bev=0.004)
for sx in (-1, 1): m.box((0.010, D_ + 0.014, 0.016), (sx * W_ / 2, 0, H_ - 0.002), OLV2, bev=0.004)
m.box((W_ * 0.80, 0.006, 0.040), (0, -D_ / 2 - 0.002, 0.118), YEL, bev=0.002)                       # жовта смуга — бронебійні
for k in range(3): m.cyl(0.010, 0.050, (-0.085 + k * 0.085, -D_ / 2 - 0.008, 0.112), TIP, n=10); m.cyl(0.010, 0.020, (-0.085 + k * 0.085, -D_ / 2 - 0.008, 0.147), TIP, r2=0.002, n=10)
m.box((W_ + 0.012, D_ + 0.012, 0.024), (0, D_ / 2 + 0.048, H_ + 0.096), OLV, rot=(math.radians(68), 0, 0), bev=0.007)   # відкинута кришка
m.box((W_ * 0.7, 0.020, 0.018), (0, D_ / 2 + 0.006, H_ + 0.000), BUCK, bev=0.004)
for sx in (-1, 1): m.box((0.014, 0.070, 0.016), (sx * (W_ / 2 + 0.012), 0, 0.135), BUCK, bev=0.004)
m.box((W_ - 0.03, D_ - 0.03, 0.02), (0, 0, 0.105), TIP, bev=0)
for i in range(9):
    for j in range(4):
        x = -0.142 + i * 0.0355; y = -0.057 + j * 0.038; z = 0.150 + random.uniform(-0.004, 0.004)
        m.cyl(0.0145, 0.080, (x, y, z), BRS, n=9); m.cyl(0.0105, 0.026, (x, y, z + 0.052), COP, n=9); m.cyl(0.0105, 0.030, (x, y, z + 0.080), TIP, r2=0.0015, n=9)
ammo = m.finish('Loot_ammo', grain=0.10, dist=0.07)

OBJ = [vest, helm, med, ammo]
for o in OBJ: print(o.name, 'tris', len(o.data.polygons), 'dims', [round(v, 3) for v in o.dimensions])
# експорт: лише ці чотири предмети (усі — в нулі координат)
for o in sc.objects: o.select_set(o in OBJ)
bpy.context.view_layer.objects.active = vest
kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_animations=False, export_yup=True, export_texcoords=False, use_active_scene=True)
for extra in ({'export_vertex_color': 'ACTIVE'}, {}):
    try: bpy.ops.export_scene.gltf(**kw, **extra); break
    except TypeError as e: print('gltf kw', e)
print('GLB', os.path.getsize(OUT))
# розставити для огляду й додати світло
for i, o in enumerate(OBJ): o.location.x = (i - 1.5) * 0.62
if not bpy.app.background:
    for n, loc, en, sz in (('LootKey', (-1.6, -2.2, 2.6), 90, 1.2), ('LootFill', (2.2, -1.4, 1.4), 30, 2.0), ('LootRim', (0.5, 2.2, 2.0), 60, 1.0)):
        L = bpy.data.lights.new(n, 'AREA'); L.energy = en; L.size = sz; q = bpy.data.objects.new(n, L); q.location = loc; q.rotation_euler = (Vector((0, 0, 0.2)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(q)
