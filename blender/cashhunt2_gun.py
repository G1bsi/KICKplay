# cashhunt2_gun.py — рушниця тиру: власна модель (помпова галерейна гвинтівка на поворотному стояку прилавка), усе з кривих і коробок.
#   E:/Blender/blender.exe --background --threads 6 --python blender/cashhunt2_gun.py -- [--view]
# Осі в Blender: вперед +Y, вгору +Z. Початок координат — вісь стояка. Частини: 0 корпус, 1 цівка, 2 стояк. Матеріали: 0 сталь, 1 горіх, 2 латунь, 3 чорне.
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh, math, numpy as np
from cashhunt2_lib import *
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
clear(); parts = {0: [], 1: [], 2: []}
def fin(ob, part, mat, bevel=0, seg=2, ang=32):
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    if bevel: m = ob.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(ang); m.harden_normals = False
    for p in ob.data.polygons: p.use_smooth = True
    ob.data.set_sharp_from_angle(angle=math.radians(38)) if hasattr(ob.data, 'set_sharp_from_angle') else None
    parts[part].append((ob, mat)); return ob
def loft(name, rings, part, mat, cap=True, **k):   # rings: списки точок однакової довжини
    b = bmesh.new(); R = [[b.verts.new(p) for p in r] for r in rings]; n = len(rings[0])
    for i in range(len(R) - 1):
        for j in range(n): b.faces.new((R[i][j], R[i][(j + 1) % n], R[i + 1][(j + 1) % n], R[i + 1][j]))
    if cap: b.faces.new(R[0][::-1]); b.faces.new(R[-1])
    bmesh.ops.recalc_face_normals(b, faces=b.faces); m = bpy.data.meshes.new(name); b.to_mesh(m); b.free(); o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o); return fin(o, part, mat, **k)
def ring(y, rx, rz, z=0, n=16, sq=0, x=0, rot=0):   # перетин: еліпс або «коробка» із заокругленням (sq → 1)
    o = []
    for i in range(n):
        a = rot + (i + .5) / n * 2 * math.pi; c, s = math.cos(a), math.sin(a); q = max(abs(c), abs(s)); k = (1 - sq) + sq / q; o.append((x + c * rx * k, y, z + s * rz * k))
    return o
def tube(name, prof, z, part, mat, n=16, x=0, **k): return loft(name, [ring(y, r, r, z, n, x=x) for y, r in prof], part, mat, **k)
def box(name, x, y, z, part, mat, **k):   # межі по осях
    return loft(name, [[(x[0], v, z[0]), (x[1], v, z[0]), (x[1], v, z[1]), (x[0], v, z[1])] for v in y], part, mat, **k)
Z = .16                                                                                                   # вісь ствола над віссю стояка
# ── корпус ──
prof = [(-.80, .0), (.40, .0)]
loft('recv', [[(-.095, y, zl), (.095, y, zl), (.095, y, zm), (.062, y, zh), (-.062, y, zh), (-.095, y, zm)] for y, zl, zm, zh in [(-.80, -.12, .10, .15), (-.62, -.17, .20, .255), (-.20, -.17, .215, .275), (.30, -.15, .215, .275), (.42, -.12, .20, .26)]], 0, 0, bevel=.012, ang=20)
for x in (-1, 1):   # гвинти й бокова планка
    loft('plate%d' % x, [[(x * v, a, b) for a, b in [(-.55, -.09), (.18, -.09), (.18, .09), (-.55, .09)]] for v in (.094, .101)], 0, 0, bevel=.004)
    for y, z in ((-.68, .02), (.30, .04), (-.60, -.11)): o = loft('screw', [[(x * v, y + math.cos(a) * .022 * r, z + math.sin(a) * .022 * r) for a in np.linspace(0, 2 * math.pi, 10, endpoint=False)] for v, r in ((.092, 1), (.106, 1), (.110, .7))], 0, 2)
loft('port', [[(v, a, b) for a, b in [(-.36, .10), (.02, .10), (.02, .175), (-.36, .175)]] for v in (.096, .1035)], 0, 3, bevel=.006)
oct8 = lambda y, r: ring(y, r, r, Z, 8, rot=0)
loft('barrel', [oct8(.40, .080), oct8(.62, .078), oct8(3.36, .064), oct8(3.40, .058)], 0, 0, bevel=.006, seg=1, ang=20)
loft('bore', [ring(3.4005, .030, .030, Z, 12), ring(3.402, .030, .030, Z, 12)], 0, 3); tube('crown', [(3.36, .061), (3.415, .056), (3.42, .046)], Z, 0, 2, 16)
tube('mag', [(.40, .052), (2.86, .050), (2.90, .040)], Z - .150, 0, 0, 14); tube('magcap', [(2.84, .058), (2.95, .058), (2.97, .046)], Z - .150, 0, 2, 14, bevel=.004)
for y in (2.62,): loft('band', [[(sx * .078, v, z) for sx, z in ((-1, Z - .21), (1, Z - .21), (1, Z + .075), (-1, Z + .075))] for v in (y, y + .09)], 0, 0, bevel=.02, seg=3)
box('fs_base', (-.028, .028), (3.12, 3.34), (Z + .055, Z + .078), 0, 0, bevel=.004); loft('fs', [[(-.010, 3.16, Z + .07), (.010, 3.16, Z + .07), (.010, 3.30, Z + .07), (-.010, 3.30, Z + .07)], [(-.010, 3.20, Z + .15), (.010, 3.20, Z + .15), (.010, 3.23, Z + .15), (-.010, 3.23, Z + .15)]], 0, 2)
box('rs_base', (-.034, .034), (.74, 1.06), (Z + .065, Z + .085), 0, 0, bevel=.004)
for x in (-1, 1): loft('rs%d' % x, [[(x * .008, y, Z + .08), (x * .038, y, Z + .08), (x * .044, y, Z + .150), (x * .024, y, Z + .155)] for y in (.96, .985)], 0, 0)
# курок, спуск, скоба
loft('hammer', [[(-.022, y, z) , (.022, y, z), (.022, y + .05, z + .02), (-.022, y + .05, z + .02)] for y, z in ((-.80, .10), (-.88, .20), (-.965, .27), (-.985, .285))], 0, 0, bevel=.006)
G = [(-.16, -.16), (-.18, -.30), (-.28, -.375), (-.44, -.385), (-.56, -.33), (-.62, -.20)]
loft('guard', [[(-.030, y - .010, z), (.030, y - .010, z), (.030, y + .012, z + .022), (-.030, y + .012, z + .022)] for y, z in G], 0, 0, bevel=.004)
loft('trig', [[(-.013, y, z), (.013, y, z), (.013, y + .025, z), (-.013, y + .025, z)] for y, z in ((-.37, -.15), (-.365, -.23), (-.40, -.31))], 0, 0)
# приклад: горіх, шийка й тильник
S = [(-.76, .082, .120, .02), (-.90, .080, .118, -.01), (-1.10, .078, .112, -.055), (-1.35, .080, .130, -.115), (-1.60, .086, .175, -.18), (-1.90, .092, .225, -.245), (-2.20, .096, .262, -.30), (-2.30, .096, .270, -.318)]
loft('stock', [ring(y, a, b, z, 18, .30) for y, a, b, z in S], 0, 1); loft('butt', [ring(y, a, b, -.32, 18, .30) for y, a, b in ((-2.295, .099, .273), (-2.335, .099, .273), (-2.345, .090, .262))], 0, 2, bevel=.004)
# ── цівка ──
P = [(.86, .060), (.88, .088)]
for i in range(9): y = .92 + i * .085; P += [(y, .106), (y + .055, .106), (y + .062, .097), (y + .078, .097)]
P += [(1.70, .100), (1.73, .070)]
tube('pump', P, Z - .150, 1, 1, 18)
# ── стояк: вилка, вісь, стійка з фланцем ──
for x in (-1, 1): loft('fork%d' % x, [[(x * .115, y, z), (x * .160, y, z), (x * .160, y2, z), (x * .115, y2, z)] for y, y2, z in ((-.055, .055, .09), (-.075, .075, .03), (-.075, .075, -.20), (-.06, .06, -.36))], 2, 2, bevel=.010); loft('knob%d' % x, [[(x * v, math.cos(a) * r, math.sin(a) * r) for a in np.linspace(0, 2 * math.pi, 18, endpoint=False)] for v, r in ((.158, .035), (.175, .035), (.18, .070), (.225, .070), (.235, .058))], 2, 2)
loft('yoke', [[(-.16, y, z), (.16, y, z), (.16, y2, z), (-.16, y2, z)] for y, y2, z in ((-.06, .06, -.35), (-.06, .06, -.44))], 2, 2, bevel=.018)
def post(name, pr, m, n=20): loft(name, [[(math.cos(a) * r, math.sin(a) * r, z) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)] for z, r in pr], 2, m, bevel=0)
post('post', [(-.42, .075), (-.47, .095), (-.52, .095), (-.55, .070), (-1.30, .070), (-1.34, .10), (-1.40, .10), (-1.43, .20), (-1.47, .22), (-1.50, .22)], 0)
tris = []
for k, L in parts.items():
    for ob, mat in L:
        c = corners(ob); p = c['p']; f = -p[:, 2]; zz = {0: Z if mat != 1 else -.1, 1: Z - .15, 2: 0}[k]
        ang = np.arctan2(p[:, 0], p[:, 1] - (zz if not (k == 0 and mat == 1) else np.interp(-f, [.76, 2.3], [.02, -.318]))) / (2 * math.pi) + .5
        t = ang.reshape(-1, 3); wide = t.max(1) - t.min(1) > .5; t[wide] = np.where(t[wide] < .5, t[wide] + 1, t[wide]); c['uv'] = np.stack([(f + 2.5) / 6.1, t.ravel() / 1.6], 1); tris.append((k, c, mat))
write('gun.chm', tris, dict(muzzle=[0, Z, -3.44], pivot=[0, 0, 0]), None, 40, .5)
if '--view' in A:
    from mathutils import Euler
    sc = bpy.context.scene; cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); bpy.context.collection.objects.link(cam); sc.camera = cam; cam.location = (3.4, -1.6, 1.8); cam.rotation_euler = Vector((-3.4, 2.1, -1.75)).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = 38
    cols = [(.09, .095, .105), (.22, .085, .03), (.55, .34, .12), (.01, .01, .01)]; ms = []
    for i, c in enumerate(cols): m = bpy.data.materials.new('m%d' % i); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Metallic'].default_value = [1, 0, 1, 0][i]; b.inputs['Roughness'].default_value = [.32, .38, .3, .8][i]; ms.append(m)
    for L in parts.values():
        for ob, m in L: ob.data.materials.append(ms[m])
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.35, .33, .32, 1); bg.inputs[1].default_value = .8
    for q in ((3, -2, 4), (-3, 2, 3)): l = bpy.data.lights.new('l', 'AREA'); l.energy = 160; l.size = 1.5; o = bpy.data.objects.new('l', l); bpy.context.collection.objects.link(o); o.location = q; o.rotation_euler = Vector([-v for v in q]).to_track_quat('-Z', 'Y').to_euler()
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.render.resolution_x = 1200; sc.render.resolution_y = 700; sc.render.filepath = 'E:/KICKplay-work/modes/work/cashhunt2/gun_view.png'; bpy.ops.render.render(write_still=True)
