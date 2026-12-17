# Батл Рояль — боєць зі сторонніх моделей (Sketchfab, CC BY — див. CREDITS.md):
#   тіло  — «Soldier (Mixamo)» (blender/src/swat_mixamo.glb, 8.4 тис. трикутників, текстура 1024),
#   зброя — «HK 416 Assault Rifle - Low Poly» (blender/src/hk416.glb + hk416_base.jpg).
# Скелет і анімації (Idle, Run, Run_Gun, Run_Shoot, Idle_Shoot, Death, HitReact, Wave) — зі старого models/br/soldier.glb:
# кістки переставлено під цей меш БЕЗ зміни напрямків, ваги — за зонами тіла, хват автомата двома руками запікається
# покадрово (як у br_soldier2.py). Колір гравця — пурпурні (1,0,1) пов'язки на плечах і смуга на шоломі: гра підміняє
# пурпур у шейдері. Текстура тіла лишається, автомат розфарбовано вершинними кольорами (білий клаптик текстури).
#   E:\Blender\blender.exe -b --factory-startup --python blender/br_soldier3.py [-- --shots <тека>]
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector, Matrix
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'public', 'models', 'br', 'soldier.glb')
BODY = os.path.join(ROOT, 'blender', 'src', 'swat_mixamo.glb')
GUN = os.path.join(ROOT, 'blender', 'src', 'hk416.glb')
GUNTEX = os.path.join(ROOT, 'blender', 'src', 'hk416_base.jpg')
OUT = os.path.join(ROOT, 'public', 'models', 'br', 'soldier3.glb')
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OWN = '--own' in ARGV                                       # власні тіло й автомат (blender/br_fighter.py) → soldier4.glb, fpgun4.glb
if OWN:
    BODY, GUN = (os.path.join(ROOT, 'blender', 'src', f_) for f_ in ('own_body.glb', 'own_gun.glb')); GUNTEX = os.path.join(ROOT, 'blender', 'src', 'own_gun_1k.jpg')
    OUT = os.path.join(ROOT, 'public', 'models', 'br', 'soldier4.glb')
SHOTS = ARGV[ARGV.index('--shots') + 1] if '--shots' in ARGV else None
H = 1.81                                                    # зріст, м
TINT = (1.0, 0.0, 1.0, 1.0)

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=SRC)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in [o for o in bpy.data.objects if o.type == 'MESH']: bpy.data.objects.remove(o, do_unlink=True)

def import_mesh(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path); bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in before]
    m = next(o for o in new if o.type == 'MESH'); mw = m.matrix_world.copy()
    m.parent = None; m.matrix_world = Matrix.Identity(4); m.data.transform(mw)
    for o in new:
        if o is not m: bpy.data.objects.remove(o, do_unlink=True)
    return m
def get_co(me):
    a = np.empty(len(me.vertices) * 3, dtype=np.float64); me.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def set_co(me, a): me.vertices.foreach_set('co', a.reshape(-1)); me.update()
def sstep(a, b, x): t = np.clip((x - a) / (b - a), 0.0, 1.0); return t * t * (3 - 2 * t)

# ── тіло: зріст H, ноги на z=0, обличчям до −Y ──
body = import_mesh(BODY); body.name = 'BR_Soldier3'; bme = body.data
P = get_co(bme)
AO = None
if OWN:                                                     # затінення складок із вершинного кольору моделі
    AO = np.empty(len(bme.loops) * 4, dtype=np.float32); ca_ = bme.color_attributes[0]; assert ca_.domain == 'CORNER'; ca_.data.foreach_get('color', AO)
ext = P.max(0) - P.min(0); assert ext[0] > ext[2] > ext[1], ('осі тіла не ті', ext)
P[:, 2] -= P[:, 2].min(); P *= H / P[:, 2].max(); P[:, 0] -= (P[:, 0].min() + P[:, 0].max()) / 2
if not OWN and P[P[:, 2] < 0.06][:, 1].mean() > 0: P[:, 0] *= -1; P[:, 1] *= -1          # носки мають дивитися в −Y
print('body verts', len(P), 'bbox', P.min(0).round(3), P.max(0).round(3))

# ── кисті: пальці в Т-позі прямі — згинаємо трьома «шарнірами» вздовж Y (права — кулак на руків'ї, ліва — жменя під цівку) ──
K = (0.885, 0.925, 0.955); ZP = 1.471
def curl(P, s, angs):
    ax = P[:, 0] * s; m = (ax > K[0] - 0.01) & (P[:, 1] > 0.022) & (P[:, 2] > 1.38)
    fs = [sstep(k - 0.007, k + 0.007, ax) for k in K]
    for i in (2, 1, 0):
        th = angs[i] * fs[i]; u = ax - K[i]; w = P[:, 2] - ZP; c, sn = np.cos(th), np.sin(th)
        u2 = u * c + w * sn; w2 = -u * sn + w * c
        ax = np.where(m, u2 + K[i], ax); P[:, 2] = np.where(m, w2 + ZP, P[:, 2])
    P[:, 0] = np.where(m, ax * s, P[:, 0])
P0 = P.copy()                                               # поза до згинання — за нею рахуються ваги кисті
curl(P, -1, np.radians((72, 82, 55))); curl(P, 1, np.radians((38, 48, 30)))
set_co(bme, P)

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
place('Hips', (0, 0.02, 0.90), 0.17); place('Abdomen', (0, 0.02, 1.08), 0.18); place('Torso', (0, 0.01, 1.27), 0.20)
place('Neck', (0, 0.02, 1.53), 0.07); place('Head', (0, 0.02, 1.60), 0.18)
WR = {}
for s in (1, -1):
    X = '.L' if s > 0 else '.R'
    place('Shoulder' + X, (s * 0.05, 0.04, 1.44), 0.13)
    place('UpperArm' + X, (s * 0.19, 0.06, 1.47), 0.28)
    place('LowerArm' + X, (s * 0.47, 0.06, 1.47), 0.29)
    o_h = old['LowerArm' + X][1]; n_h = EB['LowerArm' + X].tail.copy(); WR[s] = n_h.copy()
    for f in ('Index1', 'Index2', 'Index3', 'Middle1', 'Middle2', 'Middle3', 'Pinky1', 'Pinky2', 'Pinky3', 'Thumb1', 'Thumb2'):
        h0, t0 = old[f + X]; place(f + X, n_h + (h0 - o_h) * 0.42, (t0 - h0).length * 0.42)
    h0, t0 = old['UpperLeg' + X]; place('UpperLeg' + X, (s * 0.10, h0.y, h0.z))
    h0, t0 = old['LowerLeg' + X]; place('LowerLeg' + X, (s * 0.10, h0.y, h0.z))
    h0, t0 = old['Foot' + X]; place('Foot' + X, (s * 0.10, h0.y, h0.z))
    h0, t0 = old['PoleTarget' + X]; place('PoleTarget' + X, (s * 0.10, h0.y, h0.z))
bpy.ops.object.mode_set(mode='OBJECT')
BW = {b.name: (arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local) for b in arm.data.bones}
print('wrist R', tuple(round(v, 3) for v in BW['LowerArm.R'][1]), 'Index1.R head', tuple(round(v, 3) for v in BW['Index1.R'][0]))

# ── текстура тіла: білий клаптик у вільному місці розгортки (для автомата й кольорових смуг) ──
img = next(n.image for m in bme.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
W_, H_ = img.size; px = np.empty(W_ * H_ * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(H_, W_, 4)
uvl = bme.uv_layers[0]; uvl.name = 'UVMap'
UV = np.empty(len(bme.loops) * 2, dtype=np.float64); uvl.data.foreach_get('uv', UV); UV = UV.reshape(-1, 2) % 1.0
G = 128; occ = np.zeros((G, G), dtype=bool)
for p in bme.polygons:
    q = UV[p.loop_start:p.loop_start + p.loop_total]
    a0, a1 = np.floor(q.min(0) * G).astype(int), np.floor(q.max(0) * G).astype(int)
    occ[max(a0[1] - 1, 0):a1[1] + 2, max(a0[0] - 1, 0):a1[0] + 2] = True
free = None; B = 3
for B in range(16, 2, -1):                                  # якнайбільший вільний квадрат: здалеку (міп-рівні) клаптик не має темніти
    for j in range(G - B):
        for i in range(G - B):
            if not occ[j:j + B, i:i + B].any(): free = (i, j); break
        if free: break
    if free: break
if free is None: free = (0, 0); print('УВАГА: вільного місця в розгортці немає — білий клаптик у куті')
# напис на спині жилета (у джерелі він дзеркальний, та й бійцю рояля не потрібен) — зафарбовуємо тоном тканини
rs = np.random.RandomState(3); painted = 0
for p in bme.polygons:
    c = p.center
    if not OWN and c.y > 0.11 and 1.36 < c.z < 1.48 and abs(c.x) < 0.10 and p.normal.y > 0.75:
        q = UV[p.loop_start:p.loop_start + p.loop_total]
        bx0, by0 = max(int(q[:, 0].min() * W_) - 2, 0), max(int(q[:, 1].min() * H_) - 2, 0); bx1, by1 = int(math.ceil(q[:, 0].max() * W_)) + 2, int(math.ceil(q[:, 1].max() * H_)) + 2
        reg = px[by0:by1, bx0:bx1, :3]; mx_ = reg.max(2); m_ = (mx_ > 0.26) & (mx_ - reg.min(2) < 0.09)      # світле й сіре — літери
        if not m_.any() or m_.all(): continue
        base = np.median(reg[~m_], 0)
        m_ = m_ | np.roll(m_, 1, 0) | np.roll(m_, -1, 0) | np.roll(m_, 1, 1) | np.roll(m_, -1, 1)
        reg[m_] = base * (0.88 + 0.24 * rs.rand(int(m_.sum()), 1)); painted += int(m_.sum())
print('back text painted px', painted)
cell = W_ // G; x0, y0 = free[0] * cell, free[1] * cell
px[y0:y0 + B * cell, x0:x0 + B * cell, :] = 1.0
img.pixels.foreach_set(px.reshape(-1)); img.update()
tmp = os.path.join(bpy.app.tempdir or os.environ.get('TEMP', '.'), 'br_soldier3_tex.png')
img.filepath_raw = tmp; img.file_format = 'PNG'; img.save()
img = bpy.data.images.load(tmp); img.name = 'BR_Soldier3Tex'; img.pack()      # нове зображення: експортер glTF інакше бере старі запаковані байти, без наших правок
WUV = ((x0 + B * cell / 2) / W_, (y0 + B * cell / 2) / H_)
print('white swatch', free, 'uv', WUV, 'tex', W_, H_)

mat = bpy.data.materials.new('BR_Soldier3Mat'); mat.use_nodes = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
tex = mat.node_tree.nodes.new('ShaderNodeTexImage'); tex.image = img
mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.85; bsdf.inputs['Metallic'].default_value = 0.0
bme.materials.clear(); bme.materials.append(mat)
def color_layer(me, fill=(1, 1, 1, 1)):
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    ca.data.foreach_set('color', np.tile(np.array(fill, dtype=np.float32), len(me.loops))); me.color_attributes.active_color = ca
    return ca
ca_ = color_layer(bme)
if AO is not None: ca_.data.foreach_set('color', AO)

# ── ваги тіла: за зонами (поза до згинання пальців) ──
GN = [b.name for b in arm.data.bones]
def groups_of(ob): return {n: ob.vertex_groups.new(name=n) for n in GN}
def assign(ob, W):
    g = groups_of(ob)
    for n, w in W.items():
        idx = np.nonzero(w > 0.02)[0]
        for i in idx: g[n].add([int(i)], float(w[i]), 'REPLACE')
x, y, z = P0[:, 0], P0[:, 1], P0[:, 2]; ax = np.abs(x); N = len(P0)
Wt = {n: np.zeros(N) for n in GN}
arm_m = (z > 1.33) & (ax > 0.13)
leg_m = (z < 0.99) & ~arm_m
tor_m = ~arm_m & ~leg_m
# хребет/голова
zz = z
w_head = sstep(1.555, 1.61, zz); w_neck = sstep(1.50, 1.555, zz) * (1 - w_head)
w_tor = sstep(1.20, 1.32, zz) * (1 - sstep(1.50, 1.555, zz)); w_abd = sstep(1.00, 1.10, zz) * (1 - sstep(1.20, 1.32, zz)); w_hip = 1 - sstep(1.00, 1.10, zz)
spine = dict(Head=w_head, Neck=w_neck, Torso=w_tor, Abdomen=w_abd, Hips=w_hip)
for n, w in spine.items(): Wt[n] += w * tor_m
for s in (1, -1):
    X = '.L' if s > 0 else '.R'; sd = (x * s > 0)
    # рука: тулуб → плече → передпліччя → кисть (права кисть жорстко з автоматом на Index1.R, ліва — з передпліччям)
    m = arm_m & sd
    t = sstep(0.14, 0.26, ax); u = sstep(0.42, 0.52, ax); v = sstep(0.725, 0.775, ax)
    Wt['Torso'] += m * (1 - t) * 0.8; Wt['Shoulder' + X] += m * (1 - t) * 0.2
    Wt['UpperArm' + X] += m * t * (1 - u)
    if s < 0: Wt['LowerArm' + X] += m * u * (1 - v); Wt['Index1' + X] += m * v
    else: Wt['LowerArm' + X] += m * u
    # нога: таз → стегно → гомілка → стопа
    m = leg_m & sd
    h = sstep(0.82, 0.98, z) * 0.85 + 0.15 * sstep(0.70, 0.98, z) * (1 - sstep(0.0, 0.05, ax))
    k = sstep(0.50, 0.61, z); a = sstep(0.11, 0.21, z); toe = (y < -0.055) & (z < 0.15)
    a = np.where(toe, 0.0, a)
    Wt['Hips'] += m * h; Wt['UpperLeg' + X] += m * (1 - h) * k
    Wt['LowerLeg' + X] += m * (1 - h) * (1 - k) * a; Wt['Foot' + X] += m * (1 - h) * (1 - k) * (1 - a)
tot = sum(Wt.values()); assert tot.min() > 0.99 and tot.max() < 1.01, (tot.min(), tot.max())
assign(body, Wt)

# ── кольорові смуги (колір гравця): пов'язки на плечах і смуга на шоломі ──
def strip_obj(name, rings, bone, closed=True):
    """rings: список кілець точок однакової довжини; UV — білий клаптик, колір — пурпур"""
    n = len(rings[0]); verts = [tuple(p) for r in rings for p in r]; faces = []
    for i in range(len(rings) - 1):
        for k_ in range(n if closed else n - 1): faces.append((i * n + k_, i * n + (k_ + 1) % n, (i + 1) * n + (k_ + 1) % n, (i + 1) * n + k_))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    ul = me.uv_layers.new(name='UVMap'); ul.data.foreach_set('uv', np.tile(np.array(WUV), len(me.loops)))
    color_layer(me, TINT); me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    ob.vertex_groups.new(name=bone).add(list(range(len(verts))), 1.0, 'REPLACE')
    return ob
def fit_ring(sel, c, axis, n, pad, pos):
    """радіус по секторах навколо центра c у площині ⟂ axis — щоб смуга лягала по формі меша"""
    q = P[sel]; i1, i2 = [k_ for k_ in range(3) if k_ != axis]
    ang = np.arctan2(q[:, i2] - c[i2], q[:, i1] - c[i1]); rad = np.hypot(q[:, i1] - c[i1], q[:, i2] - c[i2])
    R = np.zeros(n)
    for k_ in range(n):
        a0 = k_ / n * math.tau - math.pi; d = np.abs((ang - a0 + math.pi) % math.tau - math.pi); mm = d < math.tau / n * 1.2
        R[k_] = rad[mm].max() if mm.any() else np.nan
    R = np.where(np.isnan(R), np.nanmean(R), R); R = (np.roll(R, 1) + R * 2 + np.roll(R, -1)) / 4 + pad
    out = []
    for k_ in range(n):
        a0 = k_ / n * math.tau - math.pi; p = [0.0, 0.0, 0.0]; p[axis] = pos; p[i1] = c[i1] + R[k_] * math.cos(a0); p[i2] = c[i2] + R[k_] * math.sin(a0); out.append(p)
    return out
parts = []
for s in (1, -1):
    X = '.L' if s > 0 else '.R'; sel = (P[:, 0] * s > 0.27) & (P[:, 0] * s < 0.40) & (P[:, 2] > 1.36)
    c = P[sel].mean(0); xs = (0.300, 0.318, 0.336, 0.354)
    rings = [fit_ring(sel, c, 0, 12, 0.007 if 0 < i < 3 else 0.001, s * xv) for i, xv in enumerate(xs)]
    if s < 0: rings = [r[::-1] for r in rings]
    parts.append(strip_obj('band' + X, rings, 'UpperArm' + X))
zsv = (1.716, 1.728, 1.744, 1.756)
hr = []
for i, zv in enumerate(zsv):
    sel = (P[:, 2] > zv - 0.012) & (P[:, 2] < zv + 0.012) & (np.abs(P[:, 0]) < 0.2); c = P[(P[:, 2] > 1.70) & (P[:, 2] < 1.77)].mean(0)
    ring = fit_ring(sel, c, 2, 28, 0.006 if 0 < i < 3 else 0.0005, zv)
    # спереду (−Y) смуги немає: кільце починається й закінчується біля скронь
    k0 = next(k_ for k_ in range(28) if math.sin(k_ / 28 * math.tau - math.pi) > -0.45 and math.sin((k_ - 1) / 28 * math.tau - math.pi) <= -0.45 and math.cos(k_ / 28 * math.tau - math.pi) > 0)
    seq = [(k0 + j) % 28 for j in range(28)]; seq = [k_ for k_ in seq if math.sin(k_ / 28 * math.tau - math.pi) > -0.45]
    hr.append([ring[k_] for k_ in seq])
parts.append(strip_obj('band.H', hr, 'Head', closed=False))

# ── автомат: у правій руці (поза спокою — ствол уздовж руки, верх зброї до −Y), вага — Index1.R ──
gun = import_mesh(GUN.replace('own_gun', 'own_gun_lo') if OWN else GUN); gun.name = 'gun'; gme = gun.data
GAO = None
if OWN: GAO = np.empty(len(gme.loops) * 4, dtype=np.float32); gme.color_attributes[0].data.foreach_get('color', GAO); GAO = GAO.reshape(-1, 4)[:, :1]
Q = get_co(gme); Q -= (Q.max(0) + Q.min(0)) / 2; e = Q.max(0) - Q.min(0)
assert e[0] > e[2] > e[1], ('осі автомата не ті', e)
Q *= 0.86 / e[0]
GFLIP = bool(np.ptp(Q[Q[:, 0] > 0.36][:, 1]) > np.ptp(Q[Q[:, 0] < -0.36][:, 1]))
if GFLIP: Q[:, 0] *= -1; Q[:, 1] *= -1                     # дуло має бути на +X
zb = Q[:, 2].min(); print('gun bbox', Q.min(0).round(3), Q.max(0).round(3))
GRIP = Vector((-0.228, 0.0, -0.032))                        # місце хвату на руків'ї (локальні координати зброї)
BUTT = Vector((float(Q[:, 0].min()), 0.0, 0.035))           # центр затильника
FORE = Vector((0.10, 0.0, 0.040))                           # низ цівки, куди лягає ліва долоня
hR = BW['LowerArm.R'][1]
G0 = Vector((-(K[0] + 0.012), 0.066, ZP - 0.036))           # вісь кулака правої руки
GX, GY, GZ = Vector((-1, 0, 0)), Vector((0, 0, -1)), Vector((0, -1, 0))     # вісь ствола / вбік / «вгору» зброї в позі спокою
RG = Matrix((GX, GY, GZ)).transposed()
Mg = Matrix.Translation(G0) @ RG.to_4x4() @ Matrix.Translation(-GRIP)
# кольори — з текстури автомата (згладженої), у вершинні
gi = bpy.data.images.load(GUNTEX); gw, gh = gi.size; gp_ = np.empty(gw * gh * 4, dtype=np.float32); gi.pixels.foreach_get(gp_); gp_ = gp_.reshape(gh, gw, 4)[:, :, :3]
f = 4; small = gp_.reshape(gh // f, f, gw // f, f, 3).mean((1, 3))
guv = np.empty(len(gme.loops) * 2, dtype=np.float64); gme.uv_layers[0].data.foreach_get('uv', guv); guv = guv.reshape(-1, 2) % 1.0
ci = np.clip((guv * np.array([small.shape[1], small.shape[0]])).astype(int), 0, small.shape[0] - 1)
col = small[ci[:, 1], ci[:, 0]]
col = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4) * 1.05 + 0.004           # sRGB → лінійний, трохи світліше
if GAO is not None: col = col * GAO
set_co(gme, Q); gme.transform(Mg)
gme.uv_layers[0].name = 'UVMap'; gme.uv_layers[0].data.foreach_set('uv', np.tile(np.array(WUV), len(gme.loops)))
ca = color_layer(gme); ca.data.foreach_set('color', np.concatenate([np.clip(col, 0, 1), np.ones((len(col), 1))], 1).astype(np.float32).reshape(-1))
gme.materials.clear(); gme.materials.append(mat)
gun.vertex_groups.new(name='Index1.R').add(list(range(len(gme.vertices))), 1.0, 'REPLACE')
parts.append(gun)

# ── один меш ──
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
body.select_set(True); bpy.context.view_layer.objects.active = body; bpy.ops.object.join()
ob = body; me = ob.data
for p in me.polygons: p.use_smooth = True
me.color_attributes.active_color = me.color_attributes['Color']
ob.parent = arm; mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
print('soldier3 verts', len(me.vertices), 'tris', sum(len(p.vertices) - 2 for p in me.polygons), 'uv', [u.name for u in me.uv_layers], 'col', [c.name for c in me.color_attributes])

# ── хват зброї: руки переставляються покадрово (IK на двох кістках): «напоготові» — приклад біля плеча, ствол униз,
# ліва під цівкою; «постріл» — приклад у плечі, ствол уперед ──
bpy.context.view_layer.update()
REST = {b.name: arm.matrix_world @ b.matrix_local for b in arm.data.bones}
I_HEAD = REST['Index1.R'].to_translation()
POCKET = Vector((-0.145, -0.135, 1.44))                 # «кишеня» правого плеча (поза спокою)
GB = GRIP - BUTT; GF = FORE - GRIP                      # від затильника до руків'я і від руків'я до цівки (у осях зброї)
LEN = {n: (BW[n][1] - BW[n][0]).length for n in ('UpperArm.R', 'LowerArm.R', 'UpperArm.L', 'LowerArm.L')}
PALM_L = (REST['LowerArm.L'].to_3x3().inverted() @ Vector((0, 0, -1))).normalized()     # нормаль лівої долоні в осях кістки
def two_bone(S, T, L1, L2, pole):
    d_ = T - S; dl = d_.length
    if dl > L1 + L2 - 0.004: T = S + d_.normalized() * (L1 + L2 - 0.004); d_ = T - S; dl = d_.length
    dl = max(dl, abs(L1 - L2) + 0.01); n_ = d_.normalized(); a_ = (L1 * L1 - L2 * L2 + dl * dl) / (2 * dl); h_ = math.sqrt(max(L1 * L1 - a_ * a_, 0.0))
    p_ = pole - n_ * pole.dot(n_); p_ = p_.normalized() if p_.length > 1e-6 else Vector((0, 0, -1))
    return S + n_ * a_ + p_ * h_, T
def bone_mat(head, ydir, xhint):
    y_ = ydir.normalized(); x_ = xhint - y_ * xhint.dot(y_); x_ = x_.normalized() if x_.length > 1e-6 else y_.orthogonal().normalized(); z_ = x_.cross(y_)
    m = Matrix((x_, y_, z_)).transposed().to_4x4(); m.translation = head; return m
def bone_mat_aim(head, ydir, loc, target):
    """вісь кістки — ydir, а її локальний вектор loc дивиться якомога ближче до target (крен)"""
    m = bone_mat(head, ydir, Vector((1, 0, 0)) if abs(ydir.normalized().x) < 0.9 else Vector((0, 0, 1)))
    y_ = ydir.normalized(); cur = m.to_3x3() @ loc; cur -= y_ * cur.dot(y_); tg = target - y_ * target.dot(y_)
    if cur.length < 1e-6 or tg.length < 1e-6: return m
    ang = math.atan2(cur.cross(tg).dot(y_), cur.dot(tg))
    r = Matrix.Rotation(ang, 3, y_) @ m.to_3x3(); out = r.to_4x4(); out.translation = head; return out
def set_pose(name, m):
    pb = arm.pose.bones[name]; pb.matrix = arm.matrix_world.inverted() @ m; bpy.context.view_layer.update()
def hold(act_name, mode):
    act = bpy.data.actions[act_name]; ad = arm.animation_data or arm.animation_data_create()
    ad.action = act
    try: ad.action_slot = act.slots[0]
    except Exception: pass
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    for f_ in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f_); bpy.context.view_layer.update()
        Mt = arm.matrix_world @ arm.pose.bones['Torso'].matrix; dR = Mt.to_3x3() @ REST['Torso'].to_3x3().inverted()
        fwd = (dR @ Vector((0, -1, 0))).normalized(); up = (dR @ Vector((0, 0, 1))).normalized(); rgt = (dR @ Vector((-1, 0, 0))).normalized()
        pocket = Mt @ (REST['Torso'].inverted() @ POCKET)
        if mode == 'aim':
            D = (fwd + up * 0.03).normalized(); Bp = pocket
        else:                                                                       # напоготові: ствол униз і трохи досередини
            D = (Matrix.Rotation(-0.42, 3, rgt) @ Matrix.Rotation(0.2, 3, up) @ fwd).normalized(); Bp = pocket - up * 0.06 + rgt * 0.02
        U = (up - D * up.dot(D)).normalized(); Yv = U.cross(D)
        RGn = Matrix((D, Yv, U)).transposed(); Rrel = RGn @ RG.inverted()
        Gp = Bp + D * GB.x + U * GB.z                                               # точка хвату
        T_R = Gp + Rrel @ (I_HEAD - G0)                                             # куди має прийти зап'ястя (голова Index1.R)
        S_R = (arm.matrix_world @ arm.pose.bones['UpperArm.R'].matrix).to_translation()
        E_R, T_R = two_bone(S_R, T_R, LEN['UpperArm.R'], LEN['LowerArm.R'], -up * 0.8 + rgt * 0.6 - fwd * 0.2)
        R_I = Rrel @ REST['Index1.R'].to_3x3()                                      # кисть повернута так, як у позі спокою відносно зброї
        LA_x = (Rrel @ REST['LowerArm.R'].to_3x3()) @ Vector((1, 0, 0))
        set_pose('UpperArm.R', bone_mat(S_R, E_R - S_R, LA_x)); set_pose('LowerArm.R', bone_mat(E_R, T_R - E_R, LA_x))
        mI = R_I.to_4x4(); mI.translation = (arm.matrix_world @ arm.pose.bones['LowerArm.R'].matrix @ Matrix.Translation((0, LEN['LowerArm.R'], 0))).to_translation(); set_pose('Index1.R', mI)
        # ліва рука: долоня під цівкою, пальці охоплюють її знизу
        lft = -rgt; Pc = Gp + D * GF.x + U * (GF.z - 0.012)
        S_L = (arm.matrix_world @ arm.pose.bones['UpperArm.L'].matrix).to_translation()
        Wp = Pc
        for _ in range(3):
            E_L, Wt_ = two_bone(S_L, Wp, LEN['UpperArm.L'], LEN['LowerArm.L'], -up * 0.9 + lft * 0.45)
            fd = (Wt_ - E_L).normalized(); Wp = Pc - fd * 0.10
        E_L, Wp = two_bone(S_L, Wp, LEN['UpperArm.L'], LEN['LowerArm.L'], -up * 0.9 + lft * 0.45)
        set_pose('UpperArm.L', bone_mat_aim(S_L, E_L - S_L, PALM_L, U)); set_pose('LowerArm.L', bone_mat_aim(E_L, Wp - E_L, PALM_L, U))
        for bn in ('UpperArm.R', 'LowerArm.R', 'Index1.R', 'UpperArm.L', 'LowerArm.L'):
            pb = arm.pose.bones[bn]; pb.keyframe_insert('rotation_quaternion', frame=f_); pb.keyframe_insert('location', frame=f_)
for an, md in (('Idle', 'ready'), ('Run', 'ready'), ('Run_Gun', 'ready'), ('Idle_Shoot', 'aim'), ('Run_Shoot', 'aim')): hold(an, md)
# ══ зброя від першої особи → fpgun2.glb ══
# Руки — ті самі, що в бійця, у позі «постріл» (обидві на зброї); автомат — зі своєю текстурою (зблизька вершинних кольорів мало);
# зверху власний коліматор. Осі файлу (three): −Z — уперед (дуло), +Y — вгору, +X — праворуч; нуль — око при прицілюванні.
# Об'єкти: FP_Gun, FP_Mag (магазин окремо — випадає на перезарядці), FP_ArmR, FP_ArmL (ліва їде за магазином), FP_Sight, FP_Lens,
# порожні FP_Muzzle і FP_Eject. Руки без картинки: у грі їм ставиться текстура бійця (BR3.soldMap), смуга на плечі — колір гравця.
FPOUT = os.path.join(ROOT, 'public', 'models', 'br', 'fpgun4.glb' if OWN else 'fpgun2.glb')
GUNTEX1K = GUNTEX if OWN else os.path.join(ROOT, 'blender', 'src', 'hk416_base_1k.jpg')
SIGHT_Z = 0.1362                                            # вісь вікна коліматора над віссю зброї
EYE = Vector((-0.30, 0.0, SIGHT_Z))                         # око при прицілюванні (осі зброї: X — ствол, Z — вгору)
VM = Matrix(((0, -1, 0, 0), (1, 0, 0, -EYE.x), (0, 0, 1, -EYE.z), (0, 0, 0, 1)))    # осі зброї → осі файлу (Blender: +Y уперед, +Z вгору)
FP = []
def sub_mesh(src, mask, name, M, material):
    m = src.copy(); bm_ = bmesh.new(); bm_.from_mesh(m)
    bmesh.ops.delete(bm_, geom=[v for v in bm_.verts if not mask[v.index]], context='VERTS')
    bm_.to_mesh(m); bm_.free(); m.transform(M); m.update()
    m.materials.clear(); m.materials.append(material)
    o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o); FP.append(o); return o
def fp_build():
    act = bpy.data.actions['Idle_Shoot']; ad = arm.animation_data; ad.action = act
    try: ad.action_slot = act.slots[0]
    except Exception: pass
    bpy.context.scene.frame_set(int(act.frame_range[0])); bpy.context.view_layer.update()
    # ліва кисть у кадрі охоплює цівку — пальці зігнуті сильніше, ніж у бійця збоку (тимчасово міняємо меш спокою)
    nb = len(P); co0 = get_co(me); body_first = bool(np.abs(co0[:nb] - P).max() < 1e-5)
    if body_first:
        Pf = P0.copy(); curl(Pf, -1, np.radians((72, 82, 55))); curl(Pf, 1, np.radians((58, 72, 58))); co1 = co0.copy(); co1[:nb] = Pf; set_co(me, co1)
    else: print('УВАГА: вершини тіла не перші в меші — ліва кисть лишилась як у бійця')
    dg = bpy.context.evaluated_depsgraph_get()
    am = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    set_co(me, co0)
    assert len(am.vertices) == len(me.vertices)
    # зброя в позі: спокій → поза правої кисті; звідси матриця «світ → осі зброї»
    Dm = (arm.matrix_world @ arm.pose.bones['Index1.R'].matrix) @ REST['Index1.R'].inverted()
    Tg = (Dm @ Mg).inverted() @ ob.matrix_world
    nv = len(me.vertices); names = {g.index: g.name for g in ob.vertex_groups}
    def side_of(b):
        while b:
            if b.name in ('UpperArm.L', 'UpperArm.R'): return b.name[-1]
            b = b.parent
        return None
    side = {b.name: side_of(b) for b in arm.data.bones}
    wL = np.zeros(nv); wR = np.zeros(nv)
    for v in me.vertices:
        for g_ in v.groups:
            s_ = side.get(names[g_.group])
            if s_ == 'L': wL[v.index] += g_.weight
            elif s_ == 'R': wR[v.index] += g_.weight
    # вершини автомата в спільному меші: UV на білому клаптику й не пурпурні (пурпур — смуги кольору гравця)
    nl_ = len(me.loops); uv = np.empty(nl_ * 2); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    cc = np.empty(nl_ * 4, dtype=np.float32); me.color_attributes['Color'].data.foreach_get('color', cc); cc = cc.reshape(-1, 4)
    lv = np.empty(nl_, dtype=np.int64); me.loops.foreach_get('vertex_index', lv)
    isgun_l = (np.abs(uv - np.array(WUV)).max(1) < 1e-3) & ~((cc[:, 0] > 0.97) & (cc[:, 1] < 0.03) & (cc[:, 2] > 0.97))
    notgun = np.zeros(nv, dtype=bool); notgun[lv[~isgun_l]] = True; isgun = ~notgun
    keep = (wL + wR >= 0.5) & ~isgun
    amat = bpy.data.materials.new('BR_FP_Arm'); amat.use_nodes = True
    ab = next(n for n in amat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); ab.inputs['Roughness'].default_value = 0.85
    # ліва рука в позі бійця не дотягується до цівки (автомат довший за руку), тож у кадрі ставимо її окремо, цілою:
    # долоня під цівкою, передпліччя приходить ззаду-зліва-знизу (плече однаково за кадром)
    def frame(pc, fd, n):
        x_ = fd.normalized(); z_ = (n - x_ * n.dot(x_)).normalized(); y_ = z_.cross(x_)
        m_ = Matrix((x_, y_, z_)).transposed().to_4x4(); m_.translation = pc; return m_
    Wg = (Dm @ Mg).inverted(); Ml = arm.matrix_world @ arm.pose.bones['LowerArm.L'].matrix
    fd_s = (Wg.to_3x3() @ Ml.to_3x3().col[1]).normalized(); n_s = Wg.to_3x3() @ (Ml.to_3x3() @ PALM_L)
    pc_s = Wg @ Ml.to_translation() + fd_s * (LEN['LowerArm.L'] + 0.10)
    ML = frame(Vector(FP_PALM), Vector(FP_FORE_DIR), Vector(FP_PALM_N)) @ frame(pc_s, fd_s, n_s).inverted()
    aR = sub_mesh(am, keep & (wR >= wL), 'FP_ArmR', VM @ Tg, amat); aL = sub_mesh(am, keep & (wL > wR), 'FP_ArmL', VM @ ML @ Tg, amat)
    print('fp arms verts', len(aR.data.vertices), len(aL.data.vertices), 'gun verts in body mesh', int(isgun.sum()))
    # автомат заново — з власною розгорткою й текстурою 1024
    g2 = import_mesh(GUN); m2 = g2.data
    Q2 = get_co(m2); Q2 -= (Q2.max(0) + Q2.min(0)) / 2; Q2 *= 0.86 / (Q2.max(0) - Q2.min(0))[0]
    if GFLIP: Q2[:, 0] *= -1; Q2[:, 1] *= -1
    set_co(m2, Q2)
    gm = bpy.data.materials.new('BR_FP_Gun'); gm.use_nodes = True
    gb = next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); gb.inputs['Roughness'].default_value = 0.55
    gt = gm.node_tree.nodes.new('ShaderNodeTexImage'); gt.image = bpy.data.images.load(GUNTEX1K); gm.node_tree.links.new(gt.outputs['Color'], gb.inputs['Base Color'])
    for a_ in ([] if OWN else list(m2.color_attributes)): m2.color_attributes.remove(a_)
    # магазин: окремі «острівці» під ствольною коробкою перед руків'ям
    bm_ = bmesh.new(); bm_.from_mesh(m2); bm_.verts.ensure_lookup_table(); seen = np.zeros(len(bm_.verts), dtype=bool); mag = np.zeros(len(bm_.verts), dtype=bool)
    for v in bm_.verts:
        if seen[v.index]: continue
        st = [v]; comp = []; seen[v.index] = True
        while st:
            a_ = st.pop(); comp.append(a_.index)
            for ed in a_.link_edges:
                b_ = ed.other_vert(a_)
                if not seen[b_.index]: seen[b_.index] = True; st.append(b_)
        Pc_ = Q2[comp]
        if Pc_[:, 0].min() > -0.135 and Pc_[:, 0].max() < -0.012 and Pc_[:, 2].max() < MAG_TOP and Pc_[:, 2].min() < -0.004: mag[comp] = True
    bm_.free()
    print('fp mag verts', int(mag.sum()), 'bbox', Q2[mag].min(0).round(3), Q2[mag].max(0).round(3))
    sub_mesh(m2, ~mag, 'FP_Gun', VM, gm); sub_mesh(m2, mag, 'FP_Mag', VM, gm)
    bpy.data.objects.remove(g2, do_unlink=True)
    for o in FP:
        for p_ in o.data.polygons: p_.use_smooth = True
    # власний коліматор на планці: основа, рамка вікна, скло (нічого вищого за основу перед оком — віконце має бути видно повністю)
    def box(bm2, x0, x1, y0, y1, z0, z1):
        vs = [bm2.verts.new((x, y, z)) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
        for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)): bm2.faces.new([vs[i] for i in q])
    R0 = 0.1152; T_ = 0.0025; W2 = 0.013 + T_; FX0, FX1 = -0.040, -0.030; ZB = R0 + 0.009; ZT = ZB + 0.024 + T_
    assert abs((ZB + ZT - T_) / 2 - SIGHT_Z) < 1e-6
    bm2 = bmesh.new()
    box(bm2, -0.088, -0.026, -W2, W2, R0, ZB)                                           # основа на планці
    box(bm2, FX0, FX1, -W2, -W2 + T_, ZB, ZT); box(bm2, FX0, FX1, W2 - T_, W2, ZB, ZT)  # стійки рамки
    box(bm2, FX0, FX1, -W2, W2, ZT - T_, ZT)                                            # верх рамки
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces[:])
    bmesh.ops.bevel(bm2, geom=bm2.edges[:], offset=0.0009, segments=1, affect='EDGES')
    sm_ = bpy.data.meshes.new('FP_Sight'); bm2.to_mesh(sm_); bm2.free(); sm_.transform(VM)
    smat = bpy.data.materials.new('BR_FP_Sight'); smat.use_nodes = True
    sb = next(n for n in smat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); sb.inputs['Base Color'].default_value = (0.022, 0.024, 0.028, 1); sb.inputs['Roughness'].default_value = 0.5
    sm_.materials.append(smat); so = bpy.data.objects.new('FP_Sight', sm_); bpy.context.scene.collection.objects.link(so); FP.append(so)
    lm_ = bpy.data.meshes.new('FP_Lens'); xl = (FX0 + FX1) / 2
    lm_.from_pydata([(xl, -W2 + T_, ZB), (xl, W2 - T_, ZB), (xl, W2 - T_, ZT - T_), (xl, -W2 + T_, ZT - T_)], [], [(0, 1, 2, 3)]); lm_.transform(VM)
    lmat = bpy.data.materials.new('BR_FP_Lens'); lmat.use_nodes = True
    lb = next(n for n in lmat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); lb.inputs['Base Color'].default_value = (0.35, 0.6, 0.75, 1)
    lm_.materials.append(lmat); lo = bpy.data.objects.new('FP_Lens', lm_); bpy.context.scene.collection.objects.link(lo); FP.append(lo)
    for nm_, q in (('FP_Muzzle', Vector((0.432, 0.0, 0.081))), ('FP_Eject', Vector((-0.085, -0.022, 0.088)))):
        e_ = bpy.data.objects.new(nm_, None); e_.location = VM @ q; bpy.context.scene.collection.objects.link(e_); FP.append(e_)
    bpy.ops.object.select_all(action='DESELECT')
    for o in FP: o.select_set(True)
    bpy.context.view_layer.objects.active = FP[0]
    kw_ = dict(filepath=FPOUT, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=False, export_skins=False)
    for extra in (dict(export_vertex_color='ACTIVE', export_image_format='JPEG', export_jpeg_quality=90), dict(export_image_format='JPEG'), {}):
        try: bpy.ops.export_scene.gltf(**kw_, **extra); break
        except TypeError as e_: print('gltf kw', e_)
    print('GLB', FPOUT, os.path.getsize(FPOUT))
    for o in (aR, aL): o.data.materials.clear(); o.data.materials.append(mat)      # у .blend і на контрольних знімках руки — з текстурою бійця
    for o in FP: o.hide_render = True
MAG_TOP = 0.03
FP_PALM = (0.125, 0.004, 0.020)                              # центр лівої долоні під цівкою (осі зброї)
FP_FORE_DIR = (0.80, -0.40, 0.30)                           # ліве передпліччя: вперед, праворуч, угору
FP_PALM_N = (0.0, -0.12, 1.0)                               # нормаль долоні: вгору, трохи на правий бік
fp_build()
arm.animation_data.action = None
for pb in arm.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
bpy.context.scene.frame_set(0)

# ── експорт: меш + скелет + усі анімації ──
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_animations=True, export_yup=True, export_apply=False, export_skins=True)
for extra in (dict(export_animation_mode='ACTIONS', export_vertex_color='ACTIVE', export_image_format='JPEG', export_jpeg_quality=86),
              dict(export_animation_mode='ACTIONS', export_vertex_color='ACTIVE', export_image_format='JPEG'), dict(export_animation_mode='ACTIONS'), {}):
    try: bpy.ops.export_scene.gltf(**kw, **extra); break
    except TypeError as e_: print('gltf kw', e_)
print('GLB', OUT, os.path.getsize(OUT))

# ── контрольні знімки (необов'язково): --shots <тека> ──
if SHOTS:
    os.makedirs(SHOTS, exist_ok=True)
    import shutil; shutil.copy(tmp, os.path.join(SHOTS, 'tex.png'))
    vc = mat.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Color'
    mx = mat.node_tree.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1.0
    mat.node_tree.links.new(tex.outputs['Color'], mx.inputs[6]); mat.node_tree.links.new(vc.outputs['Color'], mx.inputs[7]); mat.node_tree.links.new(mx.outputs[2], bsdf.inputs['Base Color'])
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'BLENDER_WORKBENCH'):
        try: sc.render.engine = eng; break
        except TypeError: pass
    sc.render.resolution_x = 520; sc.render.resolution_y = 640; sc.render.film_transparent = False
    w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.6, 0.66, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')); sun.data.energy = 3.0; sun.rotation_euler = (0.9, 0.1, -0.6); sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); cam.data.lens = 60; sc.collection.objects.link(cam); sc.camera = cam
    def shot(name, action, frame, az, el=0.12, dist=4.3, tz=0.95):
        ad = arm.animation_data or arm.animation_data_create()
        if action:
            ad.action = bpy.data.actions[action]
            try: ad.action_slot = ad.action.slots[0]
            except Exception: pass
        else:
            ad.action = None
            for pb in arm.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
        sc.frame_set(frame)
        t = Vector((0, 0, tz)); d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
        cam.location = t + d * dist; cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(SHOTS, name + '.png'); bpy.ops.render.render(write_still=True)
    shot('rest_f', None, 0, 0.0, dist=5.2, tz=1.0); shot('rest_b', None, 0, math.pi, dist=5.2, tz=1.0)
    for an, fr in (('Idle', 5), ('Run', 4), ('Run', 12), ('Idle_Shoot', 3), ('Run_Shoot', 8), ('Death', 18), ('Wave', 20), ('HitReact', 5)):
        for nm, az in (('q', 0.7), ('s', -1.45)):
            shot('%s_%d_%s' % (an, fr, nm), an, fr, az)
    # зброя від першої особи: через приціл, «від стегна», збоку й згори
    for o in bpy.data.objects:
        if o.type == 'MESH': o.hide_render = o not in FP
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle_y = math.radians(50); cam.data.clip_start = 0.01
    sc.render.resolution_x = 960; sc.render.resolution_y = 540
    for nm, loc, tgt in (('fp_ads', (0, 0, 0), (0, 1, 0)), ('fp_hip', (-0.088, -0.012, 0.08), (-0.088, 1, 0.08)),
                         ('fp_side', (0.9, 0.22, 0.0), (0, 0.22, -0.06)), ('fp_left', (-0.9, 0.22, 0.0), (0, 0.22, -0.06)), ('fp_top', (0.0, 0.2, 1.0), (0, 0.21, 0))):
        cam.location = loc; cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(SHOTS, nm + '.png'); bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'br_soldier4.blend' if OWN else 'br_soldier3.blend'))
