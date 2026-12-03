# «Колесо стрима» — 3D-деталі колеса (сектори й підписи малює гра, бо їх кількість змінюється).
# Запуск: E:\Blender\blender.exe -b --factory-startup --python blender/wheel_build.py
# Колесо стоїть вертикально (площина XY у three.js), камера дивиться з +Z. Шари коліс: наступне — БІЛЬШЕ й ПІД попереднім
# (глибше по −Z), тож у грі видно кільце нового колеса навколо попередніх.
# Пише public/models/wheel/wheel.glb з обʼєктами:
#   WH_Rim_k (k = 0..4) — золоте обіддя шару k з гніздами для лампочок (радіуси RADII[k]),
#   WH_Hub — центральний ковпак, WH_Pointer — стрілка з рубіном (вістря в (0,0,0), дивиться вниз),
#   WH_Stand — підставка (верх у (0,0,0)), WH_Column — колона одиничної висоти (масштабується по Y у грі).
import bpy, bmesh, math, os
from mathutils import Vector, Matrix
ROOT = r'D:\KICKplay-main'
OUT = os.path.join(ROOT, 'public', 'models', 'wheel'); os.makedirs(OUT, exist_ok=True)
RADII = [1.0, 1.55, 2.05, 2.5, 2.9]
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
col = bpy.data.collections.new('WH'); bpy.context.scene.collection.children.link(col)

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)
def mat(name, hexc, rough=0.4, metal=0.0, emit=None, estr=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = lin(hexc); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit:
        k = 'Emission Color' if 'Emission Color' in b.inputs else 'Emission'
        b.inputs[k].default_value = lin(emit); b.inputs['Emission Strength'].default_value = estr
    return m
M = dict(gold=mat('WH_Gold', '#e8b94a', 0.22, 1.0), dark=mat('WH_Dark', '#121633', 0.35, 0.3), ruby=mat('WH_Ruby', '#e0143c', 0.08, 0.0, emit='#ff2d55', estr=1.5),
         led=mat('WH_LED', '#ffd25a', 0.3, 0.0, emit='#ffd25a', estr=4.0), socket=mat('WH_Socket', '#3a2c10', 0.4, 0.8))
ML = list(M.values()); MI = {m.name: i for i, m in enumerate(ML)}
def put(name, bm):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in ML: me.materials.append(m)
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); col.objects.link(o); return o
def add_into(bm, b2, matn):
    vm = {v: bm.verts.new(v.co) for v in b2.verts}
    for f in b2.faces:
        nf = bm.faces.new([vm[v] for v in f.verts]); nf.material_index = MI[matn]; nf.smooth = True
    b2.free()
def torus(bm, R, r, matn, z=0.0, N=160, M_=16, sx=1.0):
    b2 = bmesh.new(); rings = []
    for i in range(N):
        a = i / N * 2 * math.pi
        rings.append([b2.verts.new((math.cos(a) * (R + r * math.cos(t) * sx), math.sin(a) * (R + r * math.cos(t) * sx), z + r * math.sin(t))) for t in [k / M_ * 2 * math.pi for k in range(M_)]])
    for i in range(N):
        A, B = rings[i], rings[(i + 1) % N]
        for j in range(M_): b2.faces.new((A[j], A[(j + 1) % M_], B[(j + 1) % M_], B[j]))
    bmesh.ops.recalc_face_normals(b2, faces=b2.faces); add_into(bm, b2, matn)
def band(bm, r0, r1, z0, z1, matn, N=160):
    """плоске кільце (r0..r1) на глибині z0 (лице) з бортиком до z1"""
    b2 = bmesh.new()
    pts = [(r0, z0), (r1, z0), (r1, z1), (r0, z1)]
    rings = []
    for i in range(N):
        a = i / N * 2 * math.pi; ca, sa = math.cos(a), math.sin(a)
        rings.append([b2.verts.new((ca * r, sa * r, z)) for (r, z) in pts])
    for i in range(N):
        A, B = rings[i], rings[(i + 1) % N]
        for j in range(4): b2.faces.new((A[j], A[(j + 1) % 4], B[(j + 1) % 4], B[j]))
    bmesh.ops.recalc_face_normals(b2, faces=b2.faces); add_into(bm, b2, matn)
def cyl(bm, c, r, depth, matn, seg=16, axis='Z'):
    b2 = bmesh.new(); bmesh.ops.create_cone(b2, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=depth)
    if axis == 'Z': b2.transform(Matrix.Translation(c))
    add_into(bm, b2, matn)

# ── обіддя для кожного шару: темний пояс під лампочки між двома золотими торами + гнізда ──
for k, R in enumerate(RADII):
    bm = bmesh.new()
    W = 0.11                                   # ширина пояса під лампочки
    band(bm, R, R + W, 0.03, -0.06, 'WH_Dark')
    torus(bm, R, 0.024, 'WH_Gold', z=0.035)
    torus(bm, R + W, 0.034, 'WH_Gold', z=0.03)
    nb = 24 + 8 * k
    for i in range(nb):
        a = i / nb * 2 * math.pi; p = Vector((math.cos(a) * (R + W / 2), math.sin(a) * (R + W / 2), 0.04))
        cyl(bm, p, 0.026, 0.02, 'WH_Socket', seg=12)
    put('WH_Rim_%d' % k, bm)

# ── центральний ковпак: золоте кільце + темний купол із рубіном ──
bm = bmesh.new()
torus(bm, 0.25, 0.03, 'WH_Gold', z=0.05, N=96, M_=14)
b2 = bmesh.new(); bmesh.ops.create_uvsphere(b2, u_segments=48, v_segments=24, radius=0.24)
for v in b2.verts: v.co.z = max(0.0, v.co.z) * 0.55 + 0.04
add_into(bm, b2, 'WH_Dark')
b2 = bmesh.new(); bmesh.ops.create_uvsphere(b2, u_segments=24, v_segments=12, radius=0.05)
b2.transform(Matrix.Translation((0, 0, 0.18))); add_into(bm, b2, 'WH_Ruby')
put('WH_Hub', bm)

# ── стрілка: золотий «щит» із вістрям униз, рубін у центрі; вістря в (0,0,0) ──
bm = bmesh.new()
prof = [(0.0, 0.0), (-0.11, 0.16), (-0.12, 0.27), (-0.07, 0.33), (0.07, 0.33), (0.12, 0.27), (0.11, 0.16)]
b2 = bmesh.new()
front = [b2.verts.new((x, y, 0.10)) for (x, y) in prof]; back = [b2.verts.new((x, y, 0.0)) for (x, y) in prof]
b2.faces.new(front); b2.faces.new(list(reversed(back)))
n = len(prof)
for i in range(n): b2.faces.new((front[i], front[(i + 1) % n], back[(i + 1) % n], back[i]))
bmesh.ops.recalc_face_normals(b2, faces=b2.faces)
bmesh.ops.bevel(b2, geom=list(b2.edges), offset=0.012, segments=2, affect='EDGES')
add_into(bm, b2, 'WH_Gold')
b2 = bmesh.new(); bmesh.ops.create_uvsphere(b2, u_segments=24, v_segments=12, radius=0.045)
b2.transform(Matrix.Translation((0, 0.22, 0.115))); add_into(bm, b2, 'WH_Ruby')
put('WH_Pointer', bm)

# ── підставка: основа з LED-смугою, гайка; колона окремо (одинична висота) ──
bm = bmesh.new()
def lathe_y(bm, prof_, matn, N=96):
    b2 = bmesh.new(); rs = []
    for i in range(N):
        a = i / N * 2 * math.pi; ca, sa = math.cos(a), math.sin(a)
        rs.append([b2.verts.new((r * ca, y, r * sa)) for (r, y) in prof_])
    for i in range(N):
        A, B = rs[i], rs[(i + 1) % N]
        for j in range(len(prof_) - 1): b2.faces.new((A[j], A[j + 1], B[j + 1], B[j]))
    bmesh.ops.recalc_face_normals(b2, faces=b2.faces); add_into(bm, b2, matn)
lathe_y(bm, [(0.0, -0.62), (0.95, -0.62), (0.95, -0.52), (0.9, -0.48), (0.0, -0.48)], 'WH_Dark')
lathe_y(bm, [(0.955, -0.6), (0.97, -0.58), (0.97, -0.54), (0.955, -0.52)], 'WH_LED')
lathe_y(bm, [(0.0, -0.48), (0.5, -0.48), (0.42, -0.38), (0.22, -0.34), (0.0, -0.34)], 'WH_Gold')
put('WH_Stand', bm)
bm = bmesh.new()
lathe_y(bm, [(0.0, 0.0), (0.12, 0.0), (0.09, 1.0), (0.0, 1.0)], 'WH_Dark', N=48)
lathe_y(bm, [(0.125, 0.02), (0.125, 0.06), (0.11, 0.06), (0.11, 0.02)], 'WH_Gold', N=48)
put('WH_Column', bm)

for s_ in bpy.context.selected_objects: s_.select_set(False)
for o in col.objects: o.select_set(True)
# Z угору в Blender → +Y у three.js: колесо будували в площині XY Blender (дивиться в +Z) — повертаємо, щоб у грі воно дивилось у +Z
for o in col.objects:
    if o.name.startswith(('WH_Rim', 'WH_Hub', 'WH_Pointer')):
        o.rotation_euler = (math.radians(90), 0, 0)
for o in col.objects:
    if o.name.startswith(('WH_Stand', 'WH_Column')):
        o.rotation_euler = (math.radians(90), 0, 0)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'wheel.glb'), export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
print('WHEEL OK', os.path.getsize(os.path.join(OUT, 'wheel.glb')))
