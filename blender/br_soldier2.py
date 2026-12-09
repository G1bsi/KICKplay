# Батл Рояль — реалістичний боєць (власна модель) замість мультяшного солдата.
# Скелет і анімації (Idle, Run, Run_Gun, Run_Shoot, Idle_Shoot, Death, HitReact, Wave) — зі старого models/br/soldier.glb:
# кістки переставлено в людські пропорції БЕЗ зміни їхніх напрямків, тож ключі обертання лягають як були.
# Тіло, спорядження й автомат — згенеровані тут: шолом, балаклава з окулярами, плитоноска з підсумками, рюкзак,
# камуфляж (вершинні кольори), берці, рукавиці. Пурпур (1,0,1) — місця кольору гравця (пов'язки, смуга на шоломі):
# гра підміняє його в шейдері (rlSoldierMat у royale.js).
#   E:\Blender\blender.exe -b --factory-startup --python blender/br_soldier2.py
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix, noise
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'public', 'models', 'br', 'soldier.glb')
OUT = os.path.join(ROOT, 'public', 'models', 'br', 'soldier2.glb')
RNG = random.Random(7)

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=SRC)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in [o for o in bpy.data.objects if o.type == 'MESH']: bpy.data.objects.remove(o, do_unlink=True)

# ── кістки: нові положення, ті самі напрямки й крен ──
bpy.context.view_layer.objects.active = arm; arm.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
EB = arm.data.edit_bones
old = {b.name: (b.head.copy(), b.tail.copy()) for b in EB}
def place(name, head, length=None):
    b = EB[name]; h0, t0 = old[name]; d = (t0 - h0); L = d.length if length is None else length
    roll = b.roll; b.use_connect = False
    b.head = Vector(head); b.tail = Vector(head) + d.normalized() * L; b.roll = roll
for b in EB: b.use_connect = False
place('Hips', (0, 0.02, 0.86), 0.17); place('Abdomen', (0, 0.02, 1.03), 0.18); place('Torso', (0, 0.01, 1.21), 0.20)
place('Neck', (0, 0.0, 1.47), 0.08); place('Head', (0, 0.0, 1.55), 0.17)
for s in (1, -1):
    X = '.L' if s > 0 else '.R'
    place('Shoulder' + X, (s * 0.045, 0.01, 1.33), 0.12)
    place('UpperArm' + X, (s * 0.17, 0.01, 1.43), 0.29)
    place('LowerArm' + X, (s * 0.46, 0.025, 1.43), 0.25)
    o_h = old['LowerArm' + X][1]; n_h = EB['LowerArm' + X].tail.copy()
    for f in ('Index1', 'Index2', 'Index3', 'Middle1', 'Middle2', 'Middle3', 'Pinky1', 'Pinky2', 'Pinky3', 'Thumb1', 'Thumb2'):
        h0, t0 = old[f + X]; place(f + X, n_h + (h0 - o_h) * 0.42, (t0 - h0).length * 0.42)
    h0, t0 = old['UpperLeg' + X]; place('UpperLeg' + X, (s * 0.10, h0.y, h0.z))
    h0, t0 = old['LowerLeg' + X]; place('LowerLeg' + X, (s * 0.10, h0.y, h0.z))
    h0, t0 = old['Foot' + X]; place('Foot' + X, (s * 0.105, h0.y, h0.z))
    h0, t0 = old['PoleTarget' + X]; place('PoleTarget' + X, (s * 0.10, h0.y, h0.z))
bpy.ops.object.mode_set(mode='OBJECT')
BW = {b.name: (arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local) for b in arm.data.bones}

# ── палітра (лінійні кольори) ──
def lin(hx):
    c = [int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)
TINT = (1.0, 0.0, 1.0)
CAMO = [lin('#6d6b4d'), lin('#4f5337'), lin('#857a58'), lin('#3a3d2b')]
C = dict(vest=lin('#5a553f'), pouch=lin('#625b43'), strap=lin('#3e3e31'), helm=lin('#4a4e38'), bala=lin('#2b2c28'), skin=lin('#a27a60'),
         lens=lin('#1b2125'), frame=lin('#383834'), glove=lin('#2d2c29'), boot=lin('#2b2621'), sole=lin('#1b1917'), pack=lin('#55553e'),
         gun=lin('#26272a'), gun2=lin('#3a3b37'), knee=lin('#2f302b'), belt=lin('#3b3a30'), radio=lin('#2a2b27'))
def camo(p, sc=7.0):
    n1 = noise.noise(Vector((p.x * sc, p.y * sc, p.z * sc))); n2 = noise.noise(Vector((p.x * sc * 2.1 + 5, p.y * sc * 2.1, p.z * sc * 2.1)))
    v = n1 * 0.75 + n2 * 0.35
    return CAMO[3] if v > 0.42 else CAMO[2] if v > 0.12 else CAMO[1] if v < -0.3 else CAMO[0]
def shade(c, k): return tuple(min(1.0, x * k) for x in c)

# ── збирач меша: вершини, грані з кольорами, кандидати кісток для ваг ──
V = []; F = []; FC = []; FS = []; VB = []
def add(verts, faces, col, bones, smooth=True):
    b0 = len(V); V.extend(Vector(v) for v in verts); VB.extend([bones] * len(verts))
    for f in faces:
        F.append([b0 + k for k in f]); FS.append(smooth)
        ctr = sum((V[b0 + k] for k in f), Vector()) / len(f)
        FC.append(col(ctr) if callable(col) else col)
def frame_of(d):
    d = d.normalized(); up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((0, 1, 0))
    a = d.cross(up).normalized(); b = a.cross(d).normalized(); return a, b
def tube(path, col, bones, n=10, caps=True, power=2.0, smooth=True, ref=None):
    """path: [(центр, rx, ry)] — переріз-суперелліпс, rx уздовж «a», ry уздовж «b»"""
    rings = []
    for i, (c, rx, ry) in enumerate(path):
        c = Vector(c); d = (Vector(path[min(i + 1, len(path) - 1)][0]) - Vector(path[max(i - 1, 0)][0]))
        a, b = frame_of(d) if ref is None else (ref[0], ref[1])
        ring = []
        for k in range(n):
            t = k / n * math.tau; ct, st = math.cos(t), math.sin(t)
            ex = 2.0 / power; ring.append(c + a * (rx * math.copysign(abs(ct) ** ex, ct)) + b * (ry * math.copysign(abs(st) ** ex, st)))
        rings.append(ring)
    verts = [p for r in rings for p in r]; faces = []
    for i in range(len(rings) - 1):
        for k in range(n): faces.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    if caps:
        faces.append(tuple(range(n - 1, -1, -1))); m = len(rings) - 1; faces.append(tuple(m * n + k for k in range(n)))
    add(verts, faces, col, bones, smooth)
def ellip(c, r, col, bones, nu=14, nv=9, zcut=None, smooth=True):
    c = Vector(c); verts = []; rows = []
    for j in range(nv + 1):
        ph = -math.pi / 2 + math.pi * j / nv; row = []
        for i in range(nu):
            th = i / nu * math.tau; p = c + Vector((r[0] * math.cos(ph) * math.cos(th), r[1] * math.cos(ph) * math.sin(th), r[2] * math.sin(ph)))
            if zcut is not None: p.z = max(p.z, zcut)
            row.append(len(verts)); verts.append(p)
        rows.append(row)
    faces = [(rows[j][i], rows[j][(i + 1) % nu], rows[j + 1][(i + 1) % nu], rows[j + 1][i]) for j in range(nv) for i in range(nu)]
    add(verts, faces, col, bones, smooth)
def box(c, s, col, bones, rot=None, bev=0.0):
    c = Vector(c); hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2; R = rot or Matrix.Identity(3)
    if bev <= 0:
        P = [Vector((x, y, z)) for x in (-hx, hx) for y in (-hy, hy) for z in (-hz, hz)]
        faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        add([c + R @ p for p in P], faces, col, bones, smooth=False); return
    # «подушка»: суперелліпсоїд — м'які кути підсумків і пластин
    verts = []; nu, nv = 12, 6; rows = []
    for j in range(nv + 1):
        ph = -math.pi / 2 + math.pi * j / nv; row = []
        for i in range(nu):
            th = i / nu * math.tau; e = 0.35
            cp, sp, ctt, stt = math.cos(ph), math.sin(ph), math.cos(th), math.sin(th)
            sg = lambda v: math.copysign(abs(v) ** e, v)
            p = Vector((hx * sg(cp) * sg(ctt), hy * sg(cp) * sg(stt), hz * sg(sp)))
            row.append(len(verts)); verts.append(c + R @ p)
        rows.append(row)
    faces = [(rows[j][i], rows[j][(i + 1) % nu], rows[j + 1][(i + 1) % nu], rows[j + 1][i]) for j in range(nv) for i in range(nu)]
    add(verts, faces, col, bones, smooth=True)

SPINE = ['Hips', 'Abdomen', 'Torso']
# ── ноги: штани (камуфляж), наколінники, кишені, берці ──
for s in (1, -1):
    X = '.L' if s > 0 else '.R'; x = s * 0.10
    tube([((x * 0.9, 0.02, 0.99), 0.095, 0.1), ((x, 0.03, 0.88), 0.088, 0.092), ((x, 0.0, 0.72), 0.075, 0.08), ((x, -0.02, 0.57), 0.064, 0.066),
          ((x, -0.01, 0.42), 0.06, 0.062), ((x, 0.01, 0.28), 0.053, 0.055), ((x, 0.02, 0.2), 0.052, 0.054)],
         camo, ['Hips', 'UpperLeg' + X, 'LowerLeg' + X], n=12, caps=False)
    box((x, -0.07, 0.57), (0.1, 0.05, 0.1), C['knee'], ['LowerLeg' + X, 'UpperLeg' + X], bev=1)
    box((x + s * 0.075, -0.0, 0.74), (0.035, 0.12, 0.15), lambda p: shade(camo(p), 0.9), ['UpperLeg' + X], bev=1)      # бокова кишеня
    # берець: підошва + союзка → Foot, халява → LowerLeg
    fh, ft = BW['Foot' + X]
    box((x, -0.045, 0.022), (0.105, 0.29, 0.045), C['sole'], ['Foot' + X], bev=1)
    box((x, -0.04, 0.075), (0.1, 0.27, 0.09), C['boot'], ['Foot' + X], bev=1)
    tube([((x, 0.02, 0.09), 0.058, 0.064), ((x, 0.02, 0.17), 0.058, 0.062), ((x, 0.02, 0.24), 0.057, 0.06)], C['boot'], ['Foot' + X, 'LowerLeg' + X], n=10)
# ── тулуб: куртка-лофт ──
secs = [(0.90, 0.0, 0.17, 0.12), (0.98, 0.01, 0.175, 0.12), (1.08, 0.01, 0.17, 0.115), (1.2, 0.0, 0.19, 0.125), (1.32, 0.0, 0.21, 0.125),
        (1.40, 0.005, 0.215, 0.115), (1.45, 0.01, 0.17, 0.1), (1.49, 0.01, 0.08, 0.07)]
tube([((0, y, z), w, d) for (z, y, w, d) in secs], camo, SPINE + ['Shoulder.L', 'Shoulder.R', 'Neck'], n=16, power=2.6, ref=(Vector((1, 0, 0)), Vector((0, 1, 0))))
# пояс із підсумками
tube([((0, 0.01, 0.955), 0.18, 0.125), ((0, 0.01, 1.0), 0.18, 0.125)], C['belt'], ['Hips'], n=16, power=2.6, ref=(Vector((1, 0, 0)), Vector((0, 1, 0))))
for (px, py) in ((0.15, -0.06), (-0.15, -0.06), (0.17, 0.06)): box((px, py, 0.95), (0.06, 0.06, 0.08), C['pouch'], ['Hips'], bev=1)
# плитоноска: передня й задня пластини, камербанд, підсумки, рація, плечові лямки
box((0, -0.13, 1.23), (0.31, 0.06, 0.33), C['vest'], ['Abdomen', 'Torso'], bev=1)
box((0, 0.14, 1.25), (0.31, 0.055, 0.34), C['vest'], ['Abdomen', 'Torso'], bev=1)
tube([((0, 0.005, 1.1), 0.19, 0.135), ((0, 0.005, 1.2), 0.2, 0.14)], C['vest'], ['Abdomen', 'Torso'], n=16, power=2.6, ref=(Vector((1, 0, 0)), Vector((0, 1, 0))))
for k, px in enumerate((-0.1, 0.0, 0.1)):
    box((px, -0.185, 1.13), (0.085, 0.05, 0.13), shade(C['pouch'], 1.0 + 0.04 * k), ['Abdomen', 'Torso'], bev=1)          # магазинні підсумки
    box((px, -0.21, 1.19), (0.086, 0.012, 0.03), C['strap'], ['Abdomen', 'Torso'])
box((0.09, -0.175, 1.31), (0.07, 0.04, 0.08), C['pouch'], ['Torso'], bev=1); box((-0.09, -0.17, 1.33), (0.05, 0.035, 0.1), C['radio'], ['Torso'], bev=1)
box((-0.075, -0.19, 1.39), (0.012, 0.012, 0.1), C['radio'], ['Torso'])                                                   # антена рації
for s in (1, -1):
    tube([((s * 0.11, -0.12, 1.38), 0.03, 0.012), ((s * 0.12, -0.04, 1.45), 0.03, 0.012), ((s * 0.12, 0.06, 1.45), 0.03, 0.012), ((s * 0.11, 0.14, 1.39), 0.03, 0.012)],
         C['strap'], ['Torso', 'Shoulder' + ('.L' if s > 0 else '.R')], n=6)
# рюкзак: корпус, клапан, бокові кишені, скатка зверху
box((0, 0.27, 1.22), (0.29, 0.17, 0.4), C['pack'], ['Torso', 'Abdomen'], bev=1)
box((0, 0.27, 1.40), (0.27, 0.16, 0.07), shade(C['pack'], 0.85), ['Torso'], bev=1)
for s in (1, -1): box((s * 0.17, 0.27, 1.16), (0.06, 0.11, 0.2), shade(C['pack'], 0.92), ['Torso', 'Abdomen'], bev=1)
tube([((-0.16, 0.26, 1.47), 0.045, 0.045), ((0.16, 0.26, 1.47), 0.045, 0.045)], lin('#4a4632'), ['Torso'], n=10)
# ── руки: рукави (камуфляж), пов'язка (колір гравця), рукавиці ──
for s in (1, -1):
    X = '.L' if s > 0 else '.R'
    tube([((s * 0.13, 0.01, 1.41), 0.07, 0.075), ((s * 0.2, 0.01, 1.43), 0.066, 0.068), ((s * 0.33, 0.015, 1.43), 0.056, 0.058), ((s * 0.46, 0.025, 1.43), 0.05, 0.05),
          ((s * 0.6, 0.025, 1.43), 0.047, 0.045), ((s * 0.7, 0.025, 1.43), 0.04, 0.038)], camo,
         ['Shoulder' + X, 'UpperArm' + X, 'LowerArm' + X, 'Torso'], n=10, caps=False)
    tube([((s * 0.28, 0.015, 1.43), 0.061, 0.063), ((s * 0.33, 0.015, 1.43), 0.06, 0.062)], TINT, ['UpperArm' + X], n=10)
    box((s * 0.235, 0.0, 1.47), (0.07, 0.1, 0.035), shade(C['vest'], 1.05), ['UpperArm' + X, 'Shoulder' + X], bev=1)    # наплічник
    hh, ht = BW['LowerArm' + X]
    tube([((s * 0.69, 0.025, 1.43), 0.042, 0.04), ((s * 0.72, 0.025, 1.43), 0.042, 0.04)], C['glove'], ['LowerArm' + X], n=10)
    box((s * 0.765, 0.02, 1.43), (0.09, 0.03, 0.085), C['glove'], ['LowerArm' + X], bev=1)                                # долоня
    for f in ('Index', 'Middle', 'Pinky'):
        a_, b_ = BW[f + '1' + X][0], BW[f + '3' + X][1]
        tube([(a_, 0.012, 0.012), ((a_ + b_) / 2, 0.012, 0.011), (b_, 0.011, 0.01)], C['glove'], [f + '1' + X, f + '2' + X, f + '3' + X], n=6)
    a_, b_ = BW['Thumb1' + X][0], BW['Thumb2' + X][1]
    tube([(a_, 0.014, 0.013), (b_, 0.012, 0.011)], C['glove'], ['Thumb1' + X, 'Thumb2' + X], n=6)
# ── голова: балаклава, обличчя в прорізі, окуляри, шолом із кольоровою смугою ──
tube([((0, 0.0, 1.47), 0.06, 0.06), ((0, 0.0, 1.56), 0.055, 0.058)], C['bala'], ['Neck', 'Head', 'Torso'], n=10)
HC = Vector((0, -0.005, 1.645))
def headcol(p):
    q = p - HC
    if q.y < -0.04 and 0.005 < q.z < 0.05 and abs(q.x) < 0.06: return C['skin']                                       # проріз для очей
    return C['bala']
ellip(HC, (0.085, 0.1, 0.115), headcol, ['Head'], nu=16, nv=10)
tube([((-0.07, -0.075, 1.675), 0.03, 0.022), ((0, -0.1, 1.675), 0.03, 0.022), ((0.07, -0.075, 1.675), 0.03, 0.022)], C['lens'], ['Head'], n=8)       # окуляри
tube([((-0.085, -0.03, 1.675), 0.012, 0.008), ((-0.09, 0.05, 1.68), 0.012, 0.008), ((0, 0.11, 1.69), 0.012, 0.008), ((0.09, 0.05, 1.68), 0.012, 0.008), ((0.085, -0.03, 1.675), 0.012, 0.008)],
     C['frame'], ['Head'], n=6, caps=False)
ellip((0, 0.0, 1.69), (0.122, 0.135, 0.12), C['helm'], ['Head'], nu=18, nv=9, zcut=1.665)                                 # каска
tube([((0, 0.0, 1.70), 0.121, 0.134), ((0, 0.0, 1.725), 0.118, 0.131)], TINT, ['Head'], n=18, caps=False, ref=(Vector((1, 0, 0)), Vector((0, 1, 0))))
box((0, -0.13, 1.735), (0.06, 0.02, 0.03), C['frame'], ['Head'])                                                       # кріплення ПНВ
for s in (1, -1): box((s * 0.115, -0.02, 1.7), (0.02, 0.05, 0.06), C['frame'], ['Head'])                                # рейки
# ── автомат (власний, загальний силует): у правій руці, як у старої моделі ──
hR = BW['LowerArm.R'][1]
G0 = hR + Vector((-0.045, -0.0, 0.0))                       # точка хвату (пістолетне руків'я)
GX, GY, GZ = Vector((-1, 0, 0)), Vector((0, 0, -1)), Vector((0, -1, 0))     # вісь ствола / вбік / «вгору» зброї в позі спокою
def gp(x, y, z): return G0 + GX * x + GY * y + GZ * z
Rg = Matrix((GX, GY, GZ)).transposed()
def gbox(c, s, col): box(gp(*c), s, col, ['Index1.R'], rot=Rg)
gbox((0.06, 0, 0.09), (0.30, 0.045, 0.075), C['gun'])                 # ствольна коробка
gbox((0.06, 0, 0.135), (0.26, 0.03, 0.018), C['gun2'])                 # планка
gbox((0.33, 0, 0.085), (0.24, 0.05, 0.06), C['gun2'])                  # цівка
tube([(gp(0.45, 0, 0.09), 0.011, 0.011), (gp(0.66, 0, 0.09), 0.01, 0.01)], C['gun'], ['Index1.R'], n=8)                  # ствол
gbox((0.67, 0, 0.09), (0.04, 0.026, 0.026), C['gun'])                  # полум'ягасник
gbox((-0.17, 0, 0.075), (0.18, 0.04, 0.07), C['gun2'])                 # приклад
gbox((-0.27, 0, 0.065), (0.03, 0.042, 0.12), C['gun'])                 # затильник
gbox((0.0, 0, 0.0), (0.04, 0.035, 0.11), C['gun2'])                    # руків'я
for k in range(4): gbox((0.13 + k * 0.012, 0, 0.0 - k * 0.04), (0.06, 0.03, 0.05), C['gun'])     # магазин (з вигином)
gbox((0.06, 0, 0.165), (0.07, 0.035, 0.045), C['gun'])                 # приціл

# ── меш, кольори, ваги ──
me = bpy.data.meshes.new('BR_Soldier2Mesh'); me.from_pydata([tuple(v) for v in V], [], F); me.update()
for i, p in enumerate(me.polygons): p.use_smooth = FS[i]
ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
for i, p in enumerate(me.polygons):
    c = FC[i]
    for li in p.loop_indices: ca.data[li].color = (c[0], c[1], c[2], 1.0)
me.color_attributes.active_color = ca
mat = bpy.data.materials.new('BR_SoldierMat'); mat.use_nodes = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
vc = mat.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Color'; mat.node_tree.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.85
me.materials.append(mat)
ob = bpy.data.objects.new('BR_Soldier2', me); bpy.context.scene.collection.objects.link(ob)
groups = {b.name: ob.vertex_groups.new(name=b.name) for b in arm.data.bones}
def segd(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9))); return (p - (a + ab * t)).length
for i, v in enumerate(V):
    cand = VB[i]
    if len(cand) == 1: groups[cand[0]].add([i], 1.0, 'REPLACE'); continue
    ws = sorted(((1.0 / (segd(v, *BW[b]) + 0.02) ** 4, b) for b in cand), reverse=True)[:2]
    tot = sum(w for w, _ in ws)
    for w, b in ws:
        if w / tot > 0.06: groups[b].add([i], w / tot, 'REPLACE')
ob.parent = arm; mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
print('soldier2 verts', len(V), 'tris', sum(len(f) - 2 for f in F))

# ── хват зброї: у старих анімаціях автомат в одній руці «як пістолет». Тут руки переставляються покадрово (IK на двох
# кістках): «напоготові» — приклад біля плеча, ствол униз, ліва на цівці; «постріл» — приклад у плечі, ствол уперед ──
bpy.context.view_layer.update()
REST = {b.name: arm.matrix_world @ b.matrix_local for b in arm.data.bones}
RG = Matrix((GX, GY, GZ)).transposed()                  # стовпці — осі зброї в позі спокою
I_HEAD = REST['Index1.R'].to_translation()
POCKET = Vector((-0.12, -0.12, 1.43))                  # «кишеня» правого плеча (поза спокою)
L1R = (BW['UpperArm.R'][1] - BW['UpperArm.R'][0]).length; L2R = (BW['LowerArm.R'][1] - BW['LowerArm.R'][0]).length
def two_bone(S, T, L1, L2, pole):
    d_ = T - S; dl = d_.length
    if dl > L1 + L2 - 0.004: T = S + d_.normalized() * (L1 + L2 - 0.004); d_ = T - S; dl = d_.length
    dl = max(dl, abs(L1 - L2) + 0.01); n_ = d_.normalized(); a_ = (L1 * L1 - L2 * L2 + dl * dl) / (2 * dl); h_ = math.sqrt(max(L1 * L1 - a_ * a_, 0.0))
    p_ = pole - n_ * pole.dot(n_); p_ = p_.normalized() if p_.length > 1e-6 else Vector((0, 0, -1))
    return S + n_ * a_ + p_ * h_, T
def bone_mat(head, ydir, xhint):
    y = ydir.normalized(); x = xhint - y * xhint.dot(y); x = x.normalized() if x.length > 1e-6 else y.orthogonal().normalized(); z = x.cross(y)
    m = Matrix((x, y, z)).transposed().to_4x4(); m.translation = head; return m
def set_pose(name, m):
    pb = arm.pose.bones[name]; pb.matrix = arm.matrix_world.inverted() @ m; bpy.context.view_layer.update()
def hold(act_name, mode):
    act = bpy.data.actions[act_name]; ad = arm.animation_data or arm.animation_data_create()
    ad.action = act
    try: ad.action_slot = act.slots[0]
    except Exception: pass
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f); bpy.context.view_layer.update()
        Mt = arm.matrix_world @ arm.pose.bones['Torso'].matrix; dR = Mt.to_3x3() @ REST['Torso'].to_3x3().inverted()
        fwd = (dR @ Vector((0, -1, 0))).normalized(); up = (dR @ Vector((0, 0, 1))).normalized(); rgt = (dR @ Vector((-1, 0, 0))).normalized()
        pocket = Mt @ (REST['Torso'].inverted() @ POCKET)
        if mode == 'aim':
            D = (fwd + up * 0.03).normalized(); B = pocket
        else:                                                                       # напоготові: ствол униз і трохи досередини
            D = (Matrix.Rotation(-0.42, 3, rgt) @ Matrix.Rotation(0.2, 3, up) @ fwd).normalized(); B = pocket - up * 0.06 + rgt * 0.02
        U = (up - D * up.dot(D)).normalized(); Yv = U.cross(D)
        RGn = Matrix((D, Yv, U)).transposed(); Rrel = RGn @ RG.inverted()
        G = B + D * 0.285 - U * 0.065                                               # точка хвату: від затильника до руків'я
        T_R = G + Rrel @ (I_HEAD - G0)                                              # куди має прийти кисть (голова Index1.R)
        S_R = (arm.matrix_world @ arm.pose.bones['UpperArm.R'].matrix).to_translation()
        E_R, T_R = two_bone(S_R, T_R, L1R, L2R, -up * 0.8 + rgt * 0.6 - fwd * 0.2)
        R_I = Rrel @ REST['Index1.R'].to_3x3()                                      # кисть повернута так, як у позі спокою відносно зброї
        LA_x = (Rrel @ REST['LowerArm.R'].to_3x3()) @ Vector((1, 0, 0))
        set_pose('UpperArm.R', bone_mat(S_R, E_R - S_R, LA_x)); set_pose('LowerArm.R', bone_mat(E_R, T_R - E_R, LA_x))
        mI = R_I.to_4x4(); mI.translation = (arm.matrix_world @ arm.pose.bones['LowerArm.R'].matrix @ Matrix.Translation((0, L2R, 0))).to_translation(); set_pose('Index1.R', mI)
        # ліва рука — під цівку
        lft = -rgt; F = G + D * 0.31 + U * 0.03
        W = F - U * 0.075 + lft * 0.03 - D * 0.02
        S_L = (arm.matrix_world @ arm.pose.bones['UpperArm.L'].matrix).to_translation()
        L1L = (BW['UpperArm.L'][1] - BW['UpperArm.L'][0]).length; L2L = (BW['LowerArm.L'][1] - BW['LowerArm.L'][0]).length
        E_L, W = two_bone(S_L, W, L1L, L2L, -up * 0.9 + lft * 0.4)
        xl = (U * 0.7 + D * 0.3)
        set_pose('UpperArm.L', bone_mat(S_L, E_L - S_L, xl)); set_pose('LowerArm.L', bone_mat(E_L, W - E_L, xl))
        for bn in ('UpperArm.R', 'LowerArm.R', 'Index1.R', 'UpperArm.L', 'LowerArm.L'):
            pb = arm.pose.bones[bn]; pb.keyframe_insert('rotation_quaternion', frame=f); pb.keyframe_insert('location', frame=f)
for an, md in (('Idle', 'ready'), ('Run', 'ready'), ('Run_Gun', 'ready'), ('Idle_Shoot', 'aim'), ('Run_Shoot', 'aim')): hold(an, md)
arm.animation_data.action = None
for pb in arm.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
# ── експорт: меш + скелет + усі анімації ──
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_animations=True, export_yup=True, export_apply=False, export_skins=True)
for extra in (dict(export_animation_mode='ACTIONS', export_vertex_color='ACTIVE'), dict(export_animation_mode='ACTIONS'), {}):
    try: bpy.ops.export_scene.gltf(**kw, **extra); break
    except TypeError as e: print('gltf kw', e)
print('GLB', OUT, os.path.getsize(OUT))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'br_soldier2.blend'))
