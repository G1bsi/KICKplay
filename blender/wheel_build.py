# «Колесо стрима» v3 (мінімалізм) — дві матові деталі; сегменти, підписи й тіні малює гра (wheel.js).
# Запуск: E:\Blender\blender.exe -b --factory-startup --python blender/wheel_build.py
# Координати — як у three.js (X праворуч, Y вгору, Z до камери), у Blender переводяться як (x, −z, y).
# Пише public/models/wheel/wheel.glb:
#   WH_Hub     — центральна кнопка: темний диск із мʼякою фаскою й тонким світлим кільцем по краю (напис кладе гра)
#   WH_Pointer — стрілка: біла заокруглена «крапля» вістрям униз; початок координат — вісь, навколо якої вона хитається
import bpy, bmesh, math, os
from mathutils import Vector
ROOT = r'D:\KICKplay-main'
OUT = os.path.join(ROOT, 'public', 'models', 'wheel'); os.makedirs(OUT, exist_ok=True)
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
col = bpy.data.collections.new('WH'); bpy.context.scene.collection.children.link(col)

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)
def mat(name, hexc, rough=0.8):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = lin(hexc); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = 0.0
    return m
M = dict(dark=mat('WH_Dark', '#14161f'), white=mat('WH_White', '#f4f5f8'), line=mat('WH_Line', '#3a3f52'))
ML = list(M.values()); MI = {m.name: i for i, m in enumerate(ML)}
def B(x, y, z): return Vector((x, -z, y))

def put(name, bm, sharp=40):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.normal_update()
    lim = math.radians(sharp)
    for f in bm.faces: f.smooth = True
    for e in bm.edges:
        lf = e.link_faces
        if len(lf) == 2 and (lf[0].normal.angle(lf[1].normal, 0.0) > lim or lf[0].material_index != lf[1].material_index): e.smooth = False
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in ML: me.materials.append(m)
    if hasattr(me, 'use_auto_smooth'): me.use_auto_smooth = True; me.auto_smooth_angle = math.pi
    o = bpy.data.objects.new(name, me); col.objects.link(o); return o

# ── кнопка-ковпак: профіль обертання (r, z), замкнений ──
prof = [(0.0, 0.050), (0.262, 0.050), (0.268, 0.056), (0.282, 0.056), (0.290, 0.050), (0.298, 0.036), (0.300, 0.020), (0.300, 0.0), (0.0, 0.0)]
mats = ['WH_Dark', 'WH_Line', 'WH_Line', 'WH_Line', 'WH_Dark', 'WH_Dark', 'WH_Dark', 'WH_Dark', 'WH_Dark']
bm = bmesh.new(); N = 128; n = len(prof)
axis = {j: bm.verts.new(B(0, 0, z)) for j, (r, z) in enumerate(prof) if r < 1e-6}
rings = []
for i in range(N):
    a = i / N * 2 * math.pi
    rings.append([axis[j] if j in axis else bm.verts.new(B(r * math.cos(a), r * math.sin(a), z)) for j, (r, z) in enumerate(prof)])
for i in range(N):
    A, Bq = rings[i], rings[(i + 1) % N]
    for j in range(n):
        j1 = (j + 1) % n
        vs = [A[j], A[j1], Bq[j1], Bq[j]]; vs = [v for k, v in enumerate(vs) if v not in vs[:k]]
        if len(vs) < 3: continue
        try: f = bm.faces.new(vs)
        except ValueError: continue
        f.material_index = MI[mats[j]]
put('WH_Hub', bm)

# ── стрілка: заокруглений трикутник (вістря вниз), товщина з мʼякою фаскою ──
def rounded(poly, rad, seg=8):
    """скруглити кути опуклого багатокутника дугами радіуса rad"""
    out = []; n = len(poly)
    for i in range(n):
        p0, p1, p2 = Vector(poly[i - 1]), Vector(poly[i]), Vector(poly[(i + 1) % n])
        d0 = (p0 - p1).normalized(); d2 = (p2 - p1).normalized()
        half = d0.angle(d2) / 2; t = rad / math.tan(half)
        a = p1 + d0 * t; b = p1 + d2 * t
        c = p1 + (d0 + d2).normalized() * (rad / math.sin(half))
        a0 = math.atan2(a.y - c.y, a.x - c.x); a1 = math.atan2(b.y - c.y, b.x - c.x)
        da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        for s in range(seg + 1): ang = a0 + da * s / seg; out.append((c.x + rad * math.cos(ang), c.y + rad * math.sin(ang)))
    return out
tri = rounded([(0.0, -0.215), (0.095, -0.02), (-0.095, -0.02)], 0.028)
bm = bmesh.new()
back = [bm.verts.new(B(x, y, 0.0)) for (x, y) in tri]; front = [bm.verts.new(B(x, y, 0.04)) for (x, y) in tri]
bm.faces.new(back); bm.faces.new(front); m = len(tri)
for i in range(m): bm.faces.new((back[i], back[(i + 1) % m], front[(i + 1) % m], front[i]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
fe = [e for e in bm.edges if all(v in front for v in e.verts)]
bmesh.ops.bevel(bm, geom=fe, offset=0.012, segments=3, affect='EDGES', profile=0.5)
for f in bm.faces: f.material_index = MI['WH_White']
put('WH_Pointer', bm)

for s_ in bpy.context.selected_objects: s_.select_set(False)
for o in col.objects: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'wheel.glb'), export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'wheel.blend'))
print('WHEEL OK', os.path.getsize(os.path.join(OUT, 'wheel.glb')))
