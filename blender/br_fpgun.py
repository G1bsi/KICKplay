# Гвинтівка від першої особи для сторінки фіналіста Батл Рояля (/play): власна низькополігональна модель з руками.
# Запуск:  E:\Blender\blender.exe -b --factory-startup --python blender/br_fpgun.py
# Результат: public/models/br/fpgun.glb (обʼєкт FP_Gun, вершинні кольори; пурпур (1,0,1) — рукави й стрічка в кольорі гравця).
# Осі Blender: x — праворуч, y — уперед (ствол), z — угору; у three ствол дивиться в −Z.
import bpy, bmesh, math, os
from mathutils import Matrix, Vector, Euler
OUT = r'D:\KICKplay-main\public\models\br'
def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)
METAL = lin('#2b2f38'); METAL2 = lin('#4a505c'); STEEL = lin('#70767f'); WOOD = lin('#9a5f2c'); WOOD2 = lin('#7c4a21'); MAG = lin('#22252b')
GLOVE = lin('#26282d'); TINT = (1.0, 0.0, 1.0); ORANGE = lin('#e8a23a')
PARTS = {'FP_Gun': ([], [], []), 'FP_Mag': ([], [], [])}; PART = 'FP_Gun'      # магазин — окремим обʼєктом: у грі він випадає під час перезарядки
def add(vs, fs, col, M=None):
    V, F, C = PARTS[PART]
    b = len(V)
    for p in vs: V.append(tuple((M @ Vector(p)) if M else Vector(p)))
    for f in fs: F.append(tuple(b + i for i in f)); C.append(col)
def box(size, pos, col, rot=(0, 0, 0), taper=1.0):
    """taper — звуження задньої грані (y−) відносно передньої"""
    x, y, z = size[0] / 2, size[1] / 2, size[2] / 2; t = taper
    vs = [(-x * t, -y, -z * t), (x * t, -y, -z * t), (x * t, -y, z * t), (-x * t, -y, z * t), (-x, y, -z), (x, y, -z), (x, y, z), (-x, y, z)]
    fs = [(0, 1, 2, 3), (5, 4, 7, 6), (4, 0, 3, 7), (1, 5, 6, 2), (3, 2, 6, 7), (4, 5, 1, 0)]
    add(vs, fs, col, Matrix.Translation(pos) @ Euler(rot).to_matrix().to_4x4())
def cyl(r, y0, y1, z, col, n=10, r1=None, x=0.0):
    r1 = r if r1 is None else r1; vs = []; fs = []
    for k in range(n): a = k / n * math.tau; vs.append((x + r * math.cos(a), y0, z + r * math.sin(a)))
    for k in range(n): a = k / n * math.tau; vs.append((x + r1 * math.cos(a), y1, z + r1 * math.sin(a)))
    for k in range(n): fs.append((k, (k + 1) % n, n + (k + 1) % n, n + k))
    fs.append(tuple(range(n - 1, -1, -1))); fs.append(tuple(range(n, 2 * n)))
    add(vs, fs, col)
def beam(p0, p1, w, h, col, taper=1.0):
    a = Vector(p0); b = Vector(p1); d = b - a
    M = Matrix.Translation((a + b) / 2) @ Vector((0, 1, 0)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    x, y, z = w / 2, d.length / 2, h / 2; t = taper
    vs = [(-x * t, -y, -z * t), (x * t, -y, -z * t), (x * t, -y, z * t), (-x * t, -y, z * t), (-x, y, -z), (x, y, -z), (x, y, z), (-x, y, z)]
    add(vs, [(0, 1, 2, 3), (5, 4, 7, 6), (4, 0, 3, 7), (1, 5, 6, 2), (3, 2, 6, 7), (4, 5, 1, 0)], col, M)

def tube(p0, p1, r0, r1, col, n=10):
    """рукав/зап'ястя: зрізаний конус уздовж p0→p1"""
    a = Vector(p0); b = Vector(p1); d = (b - a).normalized(); u = d.cross(Vector((0, 0, 1)))
    if u.length < 0.05: u = d.cross(Vector((1, 0, 0)))
    u.normalize(); w = d.cross(u)
    ring = lambda c, r: [tuple(c + (u * math.cos(k / n * math.tau) + w * math.sin(k / n * math.tau)) * r) for k in range(n)]
    add(ring(a, r0) + ring(b, r1), [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)] + [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))], col)

# ── корпус ──
box((0.052, 0.30, 0.070), (0, 0.0, 0.0), METAL)
box((0.044, 0.25, 0.020), (0, -0.015, 0.043), METAL2, taper=0.92)                 # кришка ствольної коробки
box((0.020, 0.022, 0.012), (0.034, 0.055, 0.018), STEEL)                          # рукоятка затвора
box((0.030, 0.030, 0.020), (0, -0.105, 0.060), METAL)                             # цілик
for sx in (-1, 1): box((0.007, 0.012, 0.014), (sx * 0.010, -0.105, 0.076), METAL2)
box((0.054, 0.012, 0.074), (0, 0.153, 0.0), METAL2)                               # перехідник
# ── цівка (дерево) + стрічка в кольорі гравця ──
box((0.050, 0.200, 0.050), (0, 0.255, -0.008), WOOD, taper=1.06)
box((0.040, 0.170, 0.022), (0, 0.245, 0.030), WOOD2)
box((0.054, 0.022, 0.056), (0, 0.185, -0.008), TINT)
for k in range(3): box((0.052, 0.022, 0.010), (0, 0.235 + k * 0.045, 0.004), WOOD2)   # вентиляційні прорізи
# ── ствол, газова трубка, мушка, дульне гальмо ──
cyl(0.0105, 0.35, 0.67, 0.004, METAL2)
cyl(0.0085, 0.33, 0.56, 0.034, METAL)
box((0.016, 0.026, 0.050), (0, 0.585, 0.030), METAL)
for sx in (-1, 1): box((0.004, 0.022, 0.024), (sx * 0.011, 0.585, 0.066), METAL)
box((0.004, 0.006, 0.018), (0, 0.585, 0.062), ORANGE)                             # мушка — помітна цятка
cyl(0.0165, 0.67, 0.735, 0.004, STEEL, r1=0.0150)
cyl(0.0185, 0.735, 0.745, 0.004, METAL)
# ── магазин (вигнутий, з ребрами жорсткості) ──
PART = 'FP_Mag'
box((0.036, 0.064, 0.074), (0, 0.072, -0.066), MAG, rot=(-0.10, 0, 0))
box((0.036, 0.061, 0.072), (0, 0.086, -0.130), MAG, rot=(-0.30, 0, 0))
box((0.036, 0.058, 0.066), (0, 0.111, -0.188), MAG, rot=(-0.52, 0, 0))
box((0.038, 0.060, 0.010), (0, 0.128, -0.219), METAL2, rot=(-0.52, 0, 0))
for (y, z, a) in ((0.072, -0.066, -0.10), (0.086, -0.130, -0.30), (0.111, -0.188, -0.52)):
    for dy in (-0.016, 0.0, 0.016): box((0.039, 0.006, 0.050), (0, y + dy, z), METAL, rot=(a, 0, 0))
PART = 'FP_Gun'
# ── дрібні деталі: запобіжник, заклепки, антабка, шомпол, планка, насічка руків'я ──
box((0.004, 0.070, 0.012), (0.028, -0.020, 0.006), STEEL, rot=(0.10, 0, 0))       # важіль запобіжника
for (y, z) in ((0.11, 0.018), (0.11, -0.022), (-0.11, 0.018), (-0.11, -0.022), (0.02, -0.024)):
    for sx in (-1, 1): box((0.004, 0.007, 0.007), (sx * 0.027, y, z), STEEL)
cyl(0.0035, 0.36, 0.66, -0.012, STEEL, n=6)                                       # шомпол під стволом
box((0.008, 0.016, 0.022), (-0.024, 0.345, -0.020), STEEL); box((0.008, 0.014, 0.020), (-0.022, -0.330, -0.060), STEEL)   # антабки
box((0.016, 0.110, 0.008), (0, -0.010, 0.057), METAL)                             # планка зверху
for k in range(5): box((0.040, 0.004, 0.012), (0, -0.074 - k * 0.006, -0.062 - k * 0.019), GLOVE, rot=(0.30, 0, 0))
for k in range(4): box((0.044, 0.006, 0.060), (0, -0.300 + k * 0.022, -0.012), WOOD2)   # щока приклада
box((0.030, 0.040, 0.014), (0, 0.12, 0.052), METAL2)                              # колодка прицільної планки
# ── спуск, руків'я, приклад ──
box((0.010, 0.074, 0.006), (0, -0.030, -0.066), METAL2)
box((0.010, 0.006, 0.030), (0, 0.006, -0.050), METAL2)
box((0.006, 0.008, 0.024), (0, -0.030, -0.046), STEEL, rot=(0.35, 0, 0))
box((0.036, 0.046, 0.104), (0, -0.090, -0.084), WOOD2, rot=(0.30, 0, 0))
box((0.040, 0.200, 0.058), (0, -0.250, -0.010), WOOD, taper=1.25)
box((0.042, 0.070, 0.100), (0, -0.365, -0.028), WOOD, taper=1.08)
box((0.046, 0.014, 0.116), (0, -0.405, -0.030), METAL)
# ── руки: рукавичка на руків'ї та під цівкою, рукави — кольором гравця ──
box((0.056, 0.060, 0.082), (0.004, -0.094, -0.086), GLOVE, rot=(0.30, 0, 0))
box((0.020, 0.040, 0.030), (-0.020, -0.050, -0.050), GLOVE, rot=(0.30, 0, 0))     # палець на спуску
tube((0.014, -0.135, -0.118), (0.130, -0.470, -0.300), 0.040, 0.054, TINT)
tube((0.008, -0.105, -0.100), (0.030, -0.160, -0.130), 0.037, 0.039, GLOVE)
box((0.066, 0.086, 0.046), (-0.004, 0.250, -0.052), GLOVE)
for k in range(4): box((0.016, 0.019, 0.040), (-0.036, 0.218 + k * 0.021, -0.022), GLOVE)   # пальці обхоплюють цівку
box((0.018, 0.030, 0.040), (0.034, 0.262, -0.024), GLOVE)                          # великий палець
tube((-0.028, 0.195, -0.086), (-0.250, -0.180, -0.290), 0.040, 0.054, TINT)
tube((-0.006, 0.245, -0.062), (-0.040, 0.185, -0.092), 0.037, 0.039, GLOVE)

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
mat = bpy.data.materials.new('BR_Gun'); mat.use_nodes = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); at = mat.node_tree.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'Col'
mat.node_tree.links.new(at.outputs['Color'], bsdf.inputs['Base Color']); bsdf.inputs['Roughness'].default_value = 0.7
objs = []; tris = 0
for name, (V, F, C) in PARTS.items():
    me = bpy.data.meshes.new(name); me.from_pydata(V, [], F); me.validate(); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for poly in me.polygons:
        c = C[poly.index]
        for li in poly.loop_indices: ca.data[li].color = (c[0], c[1], c[2], 1.0)
    me.color_attributes.active_color = ca
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    for o in bpy.context.scene.objects: o.select_set(o is ob)
    bpy.context.view_layer.objects.active = ob
    # фаски на всіх гранях + згладжування за кутом: краї ловлять відблиск, зброя не виглядає «з кубиків»
    md = ob.modifiers.new('bev', 'BEVEL'); md.width = 0.0016; md.segments = 2; md.limit_method = 'ANGLE'; md.angle_limit = math.radians(40)
    bpy.ops.object.modifier_apply(modifier=md.name)
    me = ob.data
    for poly in me.polygons: poly.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(46))
    tris += sum(len(p.vertices) - 2 for p in me.polygons); objs.append(ob)
for o in bpy.context.scene.objects: o.select_set(o in objs)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'fpgun.glb'), export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
print('GLB fpgun', os.path.getsize(os.path.join(OUT, 'fpgun.glb')), 'tris', tris)
bpy.ops.wm.save_as_mainfile(filepath=r'D:\KICKplay-main\blender\br_fpgun.blend')
