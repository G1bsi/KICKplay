# Батл Рояль — острів 3.0: НОВА карта з нуля, більша (160×160 замість 100×100; сітка та сама A1…J10, клітинка 16 од.).
#   • рельєф генерується тут: гора зі сніжною шапкою, плато військової бази, пагорби, річка з притокою, ставок,
#     бухта з гаванню, острівці в морі; стежки, пляжі, скелі й «біоми» — вершинними кольорами;
#   • ~60 ВЛАСНИХ моделей (дерева, маяк, причал, човни, вітряк, вежі, камʼяне коло, поля, табір, уламки літака,
#     радіощогла, кущі, очерет, квіти…) — зібрані з примітивів, колір вершинний;
#   • будинки села, військова техніка, каміння й мости — зі старого набору island_kit.glb (Sketchfab, див. CREDITS.md);
#   • розстановка всього — детермінована (seed).
# Запуск:  E:\Blender\blender.exe -b --factory-startup --python blender/br_island3.py
# Пише в public/models/br/:
#   island3.glb      — BR_Terrain (рельєф із вершинними кольорами)
#   island_kit3.glb  — нові прототипи K_L_* (старі лишаються в island_kit.glb)
#   island3.json     — cell, висоти (сітка 1 од.), place [proto, x, y, z, rot, s], foot [x, z, r] (куди не ставити бійців),
#                      kinds (колайдери фіналу), sway (що гойдає вітер), spin (вітряк), bob (що гойдається на воді), poi
# і blender/br_island3.blend (щоб відкрити й подивитись).
# Координати в цьому файлі — Blender (x — схід, y — північ, z — вгору). У гру йде three: (x, z, −y).
import bpy, bmesh, math, os, json, random, sys
from mathutils import Vector, Matrix, Euler

ROOT = r'D:\KICKplay-main'
OUT = os.path.join(ROOT, 'public', 'models', 'br')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
RNG = random.Random(20261208)

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)
def shade(c, k): return tuple(max(0.0, min(1.0, v * k)) for v in c)
def mixc(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

# палітра (sRGB → лінійний)
P = {k: lin(v) for k, v in dict(
    white='#f3efe6', cream='#ead9b5', red='#d8473a', dred='#a8332b', orange='#f08a2c', yellow='#f6c945', gold='#e0a93a',
    glass='#ffe58a', teal='#2fb5a6', blue='#3f7fd6', navy='#2a4f8f', sky='#8fd0f0', pink='#f08fb4', purple='#8a5cd0',
    wood='#a8703c', dwood='#7a4a26', lwood='#c99a5e', plank='#b98450', bark='#6a4429',
    stone='#9aa0a6', dstone='#6f757c', lstone='#bcc2c6', moss='#6f9a3c',
    leaf='#58a83a', dleaf='#3d8a30', lleaf='#86c94a', olive='#8aa33a', hay='#e2bd52', soil='#6b4a2c', lsoil='#8a623a',
    metal='#5c6570', dmetal='#3a414a', lmetal='#8f9aa6', black='#22252b', rope='#c9b07a', canvas='#d8cfa8', khaki='#8f9a5a',
    flame='#ff7a1e', flame2='#ffd23c', ember='#e0401c', water='#3f8fd0', sand='#e6c98a').items()}

# ── збирач геометрії ──────────────────────────────────────────
class Geo:
    def __init__(s): s.v = []; s.f = []; s.c = []; s.sm = []
    def add(s, verts, faces, col, M=None, smooth=False, jit=0.05):
        b = len(s.v)
        for p in verts: s.v.append((M @ Vector(p)) if M is not None else Vector(p))
        for i, f in enumerate(faces):
            s.f.append([b + k for k in f])
            c = col(i) if callable(col) else col
            if jit: c = shade(c, 1 + (RNG.random() - 0.5) * 2 * jit)
            s.c.append(c); s.sm.append(smooth)
    def obj(s, name, coll):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for p in s.v], [], s.f); me.validate(); me.update()
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        for poly in me.polygons:
            c = s.c[poly.index] if poly.index < len(s.c) else (1, 1, 1)
            for li in poly.loop_indices: ca.data[li].color = (c[0], c[1], c[2], 1.0)
            poly.use_smooth = bool(s.sm[poly.index]) if poly.index < len(s.sm) else False
        me.color_attributes.active_color = ca
        try: me.color_attributes.render_color_index = 0
        except Exception: pass
        me.materials.append(MAT)
        o = bpy.data.objects.new(name, me); coll.objects.link(o); return o

def TR(pos=(0, 0, 0), rot=(0, 0, 0), scl=(1, 1, 1)):
    if isinstance(scl, (int, float)): scl = (scl, scl, scl)
    if isinstance(rot, (int, float)): rot = (0, 0, rot)
    return Matrix.Translation(Vector(pos)) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((scl[0], scl[1], scl[2], 1.0))

def box(g, size, pos, col, rot=(0, 0, 0), M=None, jit=0.05):
    """коробка size з центром у pos"""
    x, y, z = size[0] / 2, size[1] / 2, size[2] / 2
    V = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    m = TR(pos, rot); g.add(V, F, col, (M @ m) if M is not None else m, jit=jit)
def cyl(g, r0, r1, h, pos, col, n=12, rot=(0, 0, 0), M=None, smooth=True, top=None, phase=0.0, jit=0.04):
    """зрізаний конус уздовж +z від pos (центр основи); r1=0 — конус; top — колір верхньої кришки"""
    V = []; F = []; cols = []
    for k in range(n):
        a = phase + k / n * math.tau; V.append((r0 * math.cos(a), r0 * math.sin(a), 0))
    if r1 > 1e-6:
        for k in range(n):
            a = phase + k / n * math.tau; V.append((r1 * math.cos(a), r1 * math.sin(a), h))
        side = [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
    else:
        V.append((0, 0, h)); side = [(k, (k + 1) % n, n) for k in range(n)]
    m = TR(pos, rot); m = (M @ m) if M is not None else m
    g.add(V, side, col, m, smooth=smooth, jit=jit)
    # кришки — окремими вершинами (щоб ребро лишалось гострим)
    cap = [(r0 * math.cos(phase + k / n * math.tau), r0 * math.sin(phase + k / n * math.tau), 0) for k in range(n)]
    g.add(cap, [tuple(reversed(range(n)))], col if not callable(col) else col(0), m, jit=jit)
    if r1 > 1e-6:
        cap = [(r1 * math.cos(phase + k / n * math.tau), r1 * math.sin(phase + k / n * math.tau), h) for k in range(n)]
        g.add(cap, [tuple(range(n))], top if top is not None else (col if not callable(col) else col(0)), m, jit=jit)
def beam(g, p0, p1, t, col, M=None, t2=None, jit=0.05):
    """брус перерізом t×t2 між двома точками"""
    p0 = Vector(p0); p1 = Vector(p1); d = p1 - p0; L = d.length
    if L < 1e-6: return
    q = Vector((0, 0, 1)).rotation_difference(d / L).to_matrix().to_4x4()
    m = Matrix.Translation((p0 + p1) / 2) @ q
    x, y, z = t / 2, (t2 or t) / 2, L / 2
    V = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    g.add(V, F, col, (M @ m) if M is not None else m, jit=jit)
def ico(g, r, pos, col, scl=(1, 1, 1), sub=1, M=None, smooth=False, jitter=0.0, rot=(0, 0, 0), jit=0.07):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    V = [];
    for v in bm.verts:
        p = Vector(v.co)
        if jitter: p *= 1 + (RNG.random() - 0.5) * 2 * jitter
        V.append(tuple(p))
    F = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    m = TR(pos, rot, scl); g.add(V, F, col, (M @ m) if M is not None else m, smooth=smooth, jit=jit)
def prism(g, w, d, h, pos, col, rot=(0, 0, 0), M=None, ends=None, jit=0.05):
    """двосхилий дах: гребінь уздовж y, ширина w (x), довжина d (y), висота h; pos — центр основи"""
    x, y = w / 2, d / 2
    V = [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0), (0, -y, h), (0, y, h)]
    m = TR(pos, rot); m = (M @ m) if M is not None else m
    g.add(V, [(0, 3, 2, 1), (0, 4, 5, 3), (1, 2, 5, 4)], col, m, jit=jit)
    g.add(V, [(0, 1, 4), (2, 3, 5)], ends if ends is not None else col, m, jit=jit)
def loft(g, rings, col, M=None, smooth=False, caps=True, jit=0.05):
    """rings — список кілець (однакова кількість точок); col(i_ring, i_edge) або колір"""
    K = len(rings[0]); V = [p for r in rings for p in r]; F = []; cols = []
    for i in range(len(rings) - 1):
        for k in range(K):
            F.append((i * K + k, i * K + (k + 1) % K, (i + 1) * K + (k + 1) % K, (i + 1) * K + k)); cols.append((i, k))
    g.add(V, F, (lambda n: col(*cols[n])) if callable(col) else col, M, smooth=smooth, jit=jit)
    if caps:
        c0 = col(0, 0) if callable(col) else col
        g.add(rings[0], [tuple(range(K))], c0, M, jit=jit); g.add(rings[-1], [tuple(reversed(range(K)))], c0, M, jit=jit)
def tri(g, a, b, c, th, col, M=None, jit=0.04):
    """тонка трикутна пластина (вітрило, прапор)"""
    a = Vector(a); b = Vector(b); c = Vector(c); n = (b - a).cross(c - a).normalized() * (th / 2)
    V = [a - n, b - n, c - n, a + n, b + n, c + n]
    g.add([tuple(p) for p in V], [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)], col, M, jit=jit)
def ringc(n, r, z=0.0, ph=0.0): return [(r * math.cos(ph + k / n * math.tau), r * math.sin(ph + k / n * math.tau), z) for k in range(n)]

# ── моделі ────────────────────────────────────────────────────
MODELS = {}   # name -> (Geo, kind, foot-радіус або None)
def model(name, kind='none', foot=None):
    def deco(fn):
        g = Geo(); fn(g); MODELS[name] = (g, kind, foot); return fn
    return deco

@model('L_lighthouse', 'wall', 2.6)
def _(g):
    for k in range(9):   # скеляста основа
        a = k / 9 * math.tau; ico(g, 1.25, (2.3 * math.cos(a), 2.3 * math.sin(a), 0.1), P['dstone'], (1.1, 1.1, 0.75), jitter=0.16)
    cyl(g, 2.9, 2.5, 1.1, (0, 0, 0), P['stone'], n=12, smooth=False)
    R = [2.0, 1.82, 1.64, 1.48, 1.34]; z = 1.1
    for k in range(4):   # біло-червона вежа
        cyl(g, R[k], R[k + 1], 2.6, (0, 0, z), P['white'] if k % 2 == 0 else P['red'], n=16); z += 2.6
    cyl(g, 1.95, 2.05, 0.28, (0, 0, z), P['dmetal'], n=16, smooth=False); zg = z + 0.28
    for k in range(12):   # поручні галереї
        a = k / 12 * math.tau; a2 = (k + 1) / 12 * math.tau
        p = (1.92 * math.cos(a), 1.92 * math.sin(a)); q = (1.92 * math.cos(a2), 1.92 * math.sin(a2))
        beam(g, (p[0], p[1], zg), (p[0], p[1], zg + 0.85), 0.07, P['white'])
        beam(g, (p[0], p[1], zg + 0.85), (q[0], q[1], zg + 0.85), 0.07, P['white'])
    cyl(g, 1.05, 1.05, 1.55, (0, 0, zg), P['glass'], n=10, jit=0)
    for k in range(5): a = k / 5 * math.tau; beam(g, (1.07 * math.cos(a), 1.07 * math.sin(a), zg), (1.07 * math.cos(a), 1.07 * math.sin(a), zg + 1.55), 0.1, P['dmetal'])
    cyl(g, 1.45, 1.3, 0.16, (0, 0, zg + 1.55), P['dred'], n=16, smooth=False)
    cyl(g, 1.3, 0, 1.25, (0, 0, zg + 1.71), P['red'], n=16)
    ico(g, 0.17, (0, 0, zg + 3.0), P['gold'])
    box(g, (0.9, 0.2, 1.7), (0, -2.02, 1.95), P['dwood']); box(g, (1.1, 0.24, 0.16), (0, -2.02, 2.9), P['stone'])
    for zz, a in ((5.0, 0.3), (7.6, 2.2), (9.9, 4.1), (6.2, 3.6)):
        r = 1.72 - (zz - 1.1) * 0.064; box(g, (0.42, 0.14, 0.62), (r * math.cos(a), r * math.sin(a), zz), P['navy'], rot=(0, 0, a + math.pi / 2))

@model('L_pier', 'none', 0.2)
def _(g):
    # настил уздовж +x (у море), початок — берег; верх настилу на z = 0.55
    for i in range(14):
        box(g, (0.92, 2.5, 0.14), (0.5 + i, 0, 0.48), mixc(P['plank'], P['lwood'], RNG.random() * 0.6), rot=(0, 0, (RNG.random() - 0.5) * 0.03))
    for i in range(3):
        for j in range(7): box(g, (0.92, 0.9, 0.14), (14.5 + i, (j - 3) * 0.93, 0.48), mixc(P['plank'], P['lwood'], RNG.random() * 0.6))
    for x in (1.0, 4.5, 8.0, 11.5):
        for y in (-1.2, 1.2): cyl(g, 0.17, 0.15, 3.6, (x, y, -2.6), P['dwood'], n=7, top=P['lwood'])
    for x in (14.2, 16.8):
        for y in (-3.1, 0, 3.1): cyl(g, 0.19, 0.16, 3.9, (x, y, -2.6), P['dwood'], n=7, top=P['lwood'])
    for x in (2.75, 6.25, 9.75): beam(g, (x - 1.75, -1.2, 0.3), (x + 1.75, -1.2, 0.3), 0.14, P['dwood']); beam(g, (x - 1.75, 1.2, 0.3), (x + 1.75, 1.2, 0.3), 0.14, P['dwood'])
    cyl(g, 0.36, 0.36, 0.2, (15.6, 2.3, 0.55), P['rope'], n=10, smooth=False); cyl(g, 0.24, 0.24, 0.12, (15.6, 2.3, 0.75), P['rope'], n=10, smooth=False)
    box(g, (0.8, 0.8, 0.8), (15.2, -2.3, 0.95), P['wood'], rot=(0, 0, 0.3)); box(g, (0.62, 0.62, 0.62), (16.0, -1.5, 0.86), P['lwood'], rot=(0, 0, -0.2))
    cyl(g, 0.3, 0.3, 0.75, (13.9, -2.6, 0.55), P['blue'], n=10, top=P['navy'])
    beam(g, (16.95, 1.4, -1.6), (16.95, 1.4, 0.9), 0.08, P['dwood']); beam(g, (16.95, 0.9, -1.6), (16.95, 0.9, 0.9), 0.08, P['dwood'])
    for z in (-1.2, -0.75, -0.3, 0.15): beam(g, (16.95, 0.9, z), (16.95, 1.4, z), 0.07, P['lwood'])

def hull(g, L, W, D, col_out, col_rim, col_in, M=None, n=9, flat=0.35, rise=0.0):
    """човен: довжина L (уздовж x), ширина W, борт D; порожній усередині"""
    rings = []
    for i in range(n):
        t = i / (n - 1) * 2 - 1; x = t * L / 2
        w = max(0.04, W / 2 * (1 - abs(t) ** 2.4) ** 0.62); top = D + rise * t * t; fl = D * flat
        wi = max(0.02, w - 0.09 * (W / 1.3)); ch = w * 0.72
        rings.append([(x, -w, top), (x, -ch, top * 0.32), (x, 0, 0), (x, ch, top * 0.32), (x, w, top), (x, wi, top), (x, wi * 0.8, fl), (x, -wi * 0.8, fl), (x, -wi, top)])
    def c(i, k): return col_out if k < 4 else (col_rim if k in (4, 8) else col_in)
    loft(g, rings, c, M)

@model('L_boat', 'low', 1.2)
def _(g):
    hull(g, 3.4, 1.3, 0.5, P['red'], P['white'], P['lwood'])
    for x in (-0.7, 0.5): box(g, (0.26, 1.02, 0.06), (x, 0, 0.36), P['plank'])
    beam(g, (-0.2, -0.75, 0.52), (1.3, -1.25, 0.2), 0.06, P['lwood']); box(g, (0.5, 0.2, 0.04), (1.45, -1.3, 0.17), P['lwood'], rot=(0, 0, -0.32))
    beam(g, (-0.2, 0.75, 0.52), (1.3, 1.25, 0.2), 0.06, P['lwood']); box(g, (0.5, 0.2, 0.04), (1.45, 1.3, 0.17), P['lwood'], rot=(0, 0, 0.32))
@model('L_boat2', 'low', 1.2)
def _(g):
    hull(g, 3.0, 1.2, 0.46, P['teal'], P['cream'], P['lwood'])
    for x in (-0.6, 0.45): box(g, (0.24, 0.95, 0.06), (x, 0, 0.33), P['plank'])
    box(g, (0.5, 0.4, 0.3), (1.0, 0, 0.36), P['wood'])
@model('L_sailboat', 'none', 0.2)
def _(g):
    hull(g, 6.2, 2.0, 0.85, P['white'], P['navy'], P['lwood'], rise=0.25)
    box(g, (1.9, 1.2, 0.55), (-0.5, 0, 0.95), P['cream']); box(g, (2.05, 1.32, 0.1), (-0.5, 0, 1.27), P['navy'])
    for y in (-0.61, 0.61): box(g, (0.4, 0.04, 0.24), (-0.5, y, 0.98), P['navy'])
    beam(g, (0.75, 0, 0.4), (0.75, 0, 7.4), 0.13, P['lwood']); beam(g, (0.75, 0, 1.55), (-2.7, 0, 1.75), 0.1, P['lwood'])
    tri(g, (0.68, 0, 7.2), (0.68, 0, 1.75), (-2.6, 0, 1.9), 0.05, P['white']); tri(g, (0.82, 0, 6.6), (0.82, 0, 1.3), (2.95, 0, 0.95), 0.05, P['red'])
    tri(g, (0.75, 0, 7.4), (0.75, 0, 7.05), (0.2, 0, 7.22), 0.04, P['red'])
@model('L_shipwreck', 'none', 0.2)
def _(g):
    M = TR((0, 0, -0.9), (0.42, -0.12, 0))
    hull(g, 11.0, 3.6, 2.3, P['dwood'], P['bark'], P['wood'], M=M, n=11, rise=0.9)
    for x in (-3.2, -1.1, 1.0, 3.0): box(g, (0.22, 3.1, 0.16), (x, 0, 1.55), P['bark'], M=M)
    beam(g, (0.4, 0, 0.9), (2.2, 1.6, 7.2), 0.3, P['bark'], M=M); beam(g, (1.0, -0.9, 5.0), (2.4, 2.6, 5.9), 0.16, P['bark'], M=M)
    tri(g, (1.3, 0.2, 5.3), (2.3, 2.4, 5.85), (1.2, 1.6, 2.6), 0.05, P['canvas'], M=M)
    beam(g, (-3.6, 0, 1.0), (-4.2, -0.3, 3.4), 0.24, P['bark'], M=M)
    for (x, y, z) in ((2.5, -1.5, 1.2), (-1.5, -1.62, 1.0), (0.4, -1.7, 1.5)): box(g, (0.7, 0.12, 0.5), (x, y, z), P['black'], M=M, rot=(0.3, 0, 0))

@model('L_watchtower', 'wall', 1.7)
def _(g):
    b, t, H = 1.45, 1.05, 5.4
    for sx in (-1, 1):
        for sy in (-1, 1): beam(g, (sx * b, sy * b, -0.4), (sx * t, sy * t, H), 0.24, P['dwood'])
    for (z0, z1) in ((0.3, 2.6), (2.6, 4.9)):
        k0 = b + (t - b) * (z0 + 0.4) / (H + 0.4); k1 = b + (t - b) * (z1 + 0.4) / (H + 0.4)
        for s in (-1, 1):
            beam(g, (-k0, s * k0, z0), (k1, s * k1, z1), 0.11, P['wood']); beam(g, (k0, s * k0, z0), (-k1, s * k1, z1), 0.11, P['wood'])
            beam(g, (s * k0, -k0, z0), (s * k1, k1, z1), 0.11, P['wood']); beam(g, (s * k0, k0, z0), (s * k1, -k1, z1), 0.11, P['wood'])
    for i in range(7): box(g, (0.5, 3.4, 0.14), (-1.5 + i * 0.5, 0, H + 0.07), mixc(P['plank'], P['lwood'], RNG.random() * 0.6))
    for sx in (-1, 1):
        for sy in (-1, 1): beam(g, (sx * 1.6, sy * 1.6, H + 0.1), (sx * 1.6, sy * 1.6, H + 2.3), 0.16, P['dwood'])
    for s in (-1, 1):
        for z in (H + 0.62, H + 1.1):
            beam(g, (-1.6, s * 1.6, z), (1.6, s * 1.6, z), 0.1, P['wood'])
            if s > 0 or z > H + 1.0: beam(g, (s * 1.6, -1.6, z), (s * 1.6, 1.6, z), 0.1, P['wood'])
            else: beam(g, (s * 1.6, -1.6, z), (s * 1.6, 0.3, z), 0.1, P['wood'])
    cyl(g, 2.75, 0, 1.5, (0, 0, H + 2.3), P['dred'], n=4, phase=math.pi / 4, smooth=False)
    box(g, (3.9, 3.9, 0.12), (0, 0, H + 2.3), P['bark'], rot=(0, 0, 0))
    beam(g, (-1.75, 0.55, -0.3), (-1.62, 0.55, H + 0.1), 0.09, P['lwood']); beam(g, (-1.75, 1.1, -0.3), (-1.62, 1.1, H + 0.1), 0.09, P['lwood'])
    for k in range(11): z = 0.1 + k * 0.5; x = -1.75 + 0.13 * (z + 0.3) / (H + 0.4); beam(g, (x, 0.55, z), (x, 1.1, z), 0.07, P['lwood'])
    beam(g, (1.6, 1.6, H + 2.3), (1.6, 1.6, H + 4.3), 0.07, P['lmetal']); tri(g, (1.6, 1.6, H + 4.25), (1.6, 1.6, H + 3.6), (2.6, 1.6, H + 3.92), 0.04, P['orange'])

def stone(g, pos, scl, rot=0.0, moss=True, col=None):
    c = col or P['stone']; top = pos[2] + scl[2] * 0.55
    ico(g, 1.0, pos, c, scl, sub=1, jitter=0.13, rot=(0.06, 0.05, rot))
    if moss: ico(g, 1.0, (pos[0], pos[1], pos[2] + scl[2] * 0.72), P['moss'], (scl[0] * 0.78, scl[1] * 0.78, scl[2] * 0.36), sub=1, jitter=0.12, rot=(0, 0, rot))
@model('L_menhir', 'wall', 0.7)
def _(g): stone(g, (0, 0, 1.45), (0.62, 0.5, 1.75), 0.3)
@model('L_menhir2', 'wall', 0.7)
def _(g): stone(g, (0, 0, 1.1), (0.7, 0.48, 1.35), 1.2, col=P['lstone']); stone(g, (0.75, 0.2, 0.25), (0.42, 0.36, 0.3), 0.5, moss=False, col=P['dstone'])
@model('L_dolmen', 'wall', 1.6)
def _(g):
    stone(g, (-1.25, 0, 1.2), (0.55, 0.62, 1.45), 0.2, moss=False); stone(g, (1.25, 0, 1.2), (0.55, 0.62, 1.45), 2.0, moss=False, col=P['lstone'])
    stone(g, (0, 0, 2.7), (2.05, 0.72, 0.36), 0.0, col=P['dstone'])
@model('L_altar', 'low', 1.1)
def _(g):
    stone(g, (0, 0, 0.3), (1.25, 0.85, 0.42), 0.4, moss=False, col=P['dstone']); cyl(g, 0.95, 0.9, 0.22, (0, 0, 0.62), P['lstone'], n=8, smooth=False)
    cyl(g, 0.42, 0.42, 0.04, (0, 0, 0.84), P['teal'], n=8, smooth=False, jit=0)
    for k in range(4): a = k / 4 * math.tau + 0.4; box(g, (0.1, 0.1, 0.05), (0.66 * math.cos(a), 0.66 * math.sin(a), 0.85), P['teal'], jit=0)

def field(g, crop):
    box(g, (7.6, 5.6, 0.9), (0, 0, -0.38), P['soil'], jit=0.03)
    for r in range(6):
        y = -2.25 + r * 0.9
        box(g, (7.2, 0.5, 0.2), (0, y, 0.14), P['lsoil'])
        for k in range(10):
            x = -3.25 + k * 0.72 + (RNG.random() - 0.5) * 0.12
            if crop == 'cab':
                ico(g, 0.24, (x, y, 0.34), mixc(P['leaf'], P['lleaf'], RNG.random()), (1, 1, 0.75), sub=0, jitter=0.12, rot=(0, 0, RNG.random() * 3))
            elif crop == 'wheat':
                for d in (-0.14, 0.14): box(g, (0.1, 0.1, 0.95 + RNG.random() * 0.2), (x + d * 0.6, y + d, 0.66), mixc(P['hay'], P['gold'], RNG.random()), rot=(0, 0, RNG.random()))
            else:
                box(g, (0.06, 0.06, 0.7), (x, y, 0.55), P['dleaf']); ico(g, 0.15, (x, y, 0.95), P['red'] if k % 3 else P['orange'], sub=0)
@model('L_field_cab', 'none', 0.3)
def _(g): field(g, 'cab')
@model('L_field_wheat', 'none', 0.3)
def _(g): field(g, 'wheat')
@model('L_field_tom', 'none', 0.3)
def _(g): field(g, 'tom')
@model('L_haybale', 'low', 0.8)
def _(g):
    M = TR((0, 0, 0.78), (math.pi / 2, 0, 0)); cyl(g, 0.78, 0.78, 1.25, (0, 0, -0.62), P['hay'], n=12, M=M, top=P['gold'])
    for z in (-0.3, 0.3): cyl(g, 0.8, 0.8, 0.06, (0, 0, z), P['rope'], n=12, M=M, smooth=False)
@model('L_fence', 'low', 0.3)
def _(g):
    for x in (-1.9, 0, 1.9): box(g, (0.15, 0.15, 1.25), (x, 0, 0.45), P['dwood'], rot=(0, 0, RNG.random() * 0.3))
    beam(g, (-2.05, 0, 0.42), (2.05, 0, 0.5), 0.1, P['plank'], t2=0.05); beam(g, (-2.05, 0, 0.86), (2.05, 0, 0.8), 0.1, P['plank'], t2=0.05)
@model('L_scarecrow', 'none', 0.3)
def _(g):
    beam(g, (0, 0, -0.3), (0, 0, 2.1), 0.1, P['dwood']); beam(g, (-0.95, 0, 1.55), (0.95, 0, 1.55), 0.09, P['dwood'])
    box(g, (0.72, 0.3, 0.78), (0, 0, 1.3), P['red']); box(g, (0.5, 0.26, 0.5), (-0.62, 0, 1.48), P['red'], rot=(0, 0.25, 0)); box(g, (0.5, 0.26, 0.5), (0.62, 0, 1.48), P['red'], rot=(0, -0.25, 0))
    ico(g, 0.3, (0, 0, 2.0), P['canvas'], sub=1); cyl(g, 0.52, 0.52, 0.05, (0, 0, 2.2), P['hay'], n=10, smooth=False); cyl(g, 0.3, 0.12, 0.42, (0, 0, 2.25), P['hay'], n=10)
    for s in (-1, 1): box(g, (0.26, 0.1, 0.34), (s * 0.95, 0, 1.38), P['hay'])
@model('L_campfire', 'none', 0.5)
def _(g):
    for k in range(8): a = k / 8 * math.tau; ico(g, 0.2, (0.62 * math.cos(a), 0.62 * math.sin(a), 0.08), P['stone'] if k % 2 else P['dstone'], (1, 1, 0.75), sub=0, jitter=0.2)
    for a in (0.2, 1.3, 2.4): beam(g, (-0.55 * math.cos(a), -0.55 * math.sin(a), 0.08), (0.5 * math.cos(a), 0.5 * math.sin(a), 0.3), 0.14, P['bark'])
    cyl(g, 0.34, 0, 0.95, (0, 0, 0.12), P['flame'], n=6, smooth=False, jit=0); cyl(g, 0.22, 0, 0.62, (0.1, 0.05, 0.12), P['flame2'], n=5, smooth=False, jit=0)
    cyl(g, 0.2, 0, 0.6, (-0.14, 0.1, 0.1), P['ember'], n=5, smooth=False, jit=0)
@model('L_log', 'low', 0.9)
def _(g):
    M = TR((0, 0, 0.34), (0, math.pi / 2, 0)); cyl(g, 0.34, 0.3, 2.4, (0, 0, -1.2), P['bark'], n=9, M=M, top=P['lwood'])
    cyl(g, 0.1, 0.07, 0.4, (0.3, 0.2, 0.4), P['bark'], n=5, rot=(0.9, 0, 0))
@model('L_stump', 'low', 0.5)
def _(g):
    cyl(g, 0.5, 0.4, 0.5, (0, 0, -0.05), P['bark'], n=9, top=P['lwood'])
    for a in (0.3, 2.3, 4.4): beam(g, (0.3 * math.cos(a), 0.3 * math.sin(a), 0.16), (0.75 * math.cos(a), 0.75 * math.sin(a), -0.08), 0.2, P['bark'])
def tent(g, col, col2):
    prism(g, 2.9, 3.4, 2.0, (0, 0, 0), col, ends=col2)
    tri(g, (0, -1.72, 1.5), (-0.62, -1.72, 0.0), (0.62, -1.72, 0.0), 0.04, P['black'], jit=0)
    beam(g, (0, -1.9, 0), (0, -1.9, 2.15), 0.07, P['lwood']); beam(g, (0, 1.9, 0), (0, 1.9, 2.15), 0.07, P['lwood']); beam(g, (0, -1.95, 2.1), (0, 1.95, 2.1), 0.07, P['lwood'])
    for s in (-1, 1):
        for y in (-1.5, 1.5): beam(g, (s * 1.4, y, 0.05), (s * 2.05, y, -0.1), 0.04, P['rope'])
@model('L_tent_o', 'wall', 1.6)
def _(g): tent(g, P['orange'], shade(P['orange'], 0.82))
@model('L_tent_t', 'wall', 1.6)
def _(g): tent(g, P['teal'], shade(P['teal'], 0.82))

@model('L_planewreck', 'wall', 3.2)
def _(g):
    M = TR((0, 0, 1.0), (0.14, 0.2, 0))
    prof = [(-4.6, 0.12), (-3.9, 0.45), (-2.6, 0.78), (-0.8, 0.92), (1.2, 0.9), (2.6, 0.7), (3.6, 0.42), (4.4, 0.22)]
    rings = [[(x, r * math.cos(k / 10 * math.tau), r * math.sin(k / 10 * math.tau) + (0.25 if x > 2 else 0) * (x - 2) * 0.3) for k in range(10)] for x, r in prof]
    loft(g, rings, lambda i, k: P['red'] if k in (2, 3, 6, 7) and 1 <= i <= 4 else P['white'], M, smooth=True)
    cyl(g, 0.5, 0.2, 0.6, (-4.6, 0, 0), P['dmetal'], n=10, rot=(0, -math.pi / 2, 0), M=M)
    beam(g, (-5.15, 0, -1.1), (-5.1, 0.2, 0.9), 0.1, P['black'], M=M, t2=0.28)
    box(g, (1.3, 0.9, 0.5), (-1.9, 0, 0.72), P['navy'], M=M, jit=0)
    loft(g, [[(-1.6, 0.8, -0.2), (0.4, 0.8, -0.2), (0.4, 0.8, 0.0), (-1.6, 0.8, 0.0)], [(-0.9, 5.4, 0.15), (0.2, 5.4, 0.15), (0.2, 5.4, 0.3), (-0.9, 5.4, 0.3)]], P['white'], M)
    box(g, (0.95, 0.6, 0.14), (-0.35, 5.1, 0.24), P['red'], M=M)
    loft(g, [[(-1.6, -0.8, -0.2), (0.4, -0.8, -0.2), (0.4, -0.8, 0.0), (-1.6, -0.8, 0.0)], [(-1.2, -2.4, -0.1), (0.3, -2.4, -0.1), (0.3, -2.4, 0.08), (-1.2, -2.4, 0.08)]], P['white'], M)
    tri(g, (3.2, 0, 0.5), (4.5, 0, 0.45), (4.55, 0, 2.2), 0.14, P['red'], M=M); box(g, (0.9, 3.0, 0.1), (4.0, 0, 0.55), P['white'], M=M)
    # відламане крило лежить окремо
    loft(g, [[(1.6, -3.4, 0.05), (3.3, -3.9, 0.05), (3.3, -3.9, 0.22), (1.6, -3.4, 0.22)], [(2.6, -6.6, 0.4), (3.6, -6.9, 0.4), (3.6, -6.9, 0.52), (2.6, -6.6, 0.52)]], P['white'])
    for k in range(3): ico(g, 0.5 + k * 0.1, (-4.2 + k * 0.5, 0.6 - k * 0.9, 0.15), P['soil'], (1.3, 1.1, 0.5), sub=0, jitter=0.2)

@model('L_radiomast', 'wall', 1.6)
def _(g):
    H, b, t = 16.0, 1.5, 0.28; N = 6
    def k(z): return b + (t - b) * z / H
    for sx in (-1, 1):
        for sy in (-1, 1): beam(g, (sx * b, sy * b, -0.3), (sx * t, sy * t, H), 0.16, P['lmetal'])
    for i in range(N):
        z0 = i * H / N; z1 = (i + 1) * H / N; k0 = k(z0); k1 = k(z1); c = P['red'] if i % 2 else P['white']
        for s in (-1, 1):
            beam(g, (-k0, s * k0, z0), (k1, s * k1, z1), 0.08, c); beam(g, (s * k0, k0, z0), (s * k1, -k1, z1), 0.08, c)
            beam(g, (-k1, s * k1, z1), (k1, s * k1, z1), 0.08, c); beam(g, (s * k1, -k1, z1), (s * k1, k1, z1), 0.08, c)
    box(g, (1.0, 1.0, 0.12), (0, 0, H), P['dmetal']); beam(g, (0, 0, H), (0, 0, H + 3.2), 0.08, P['lmetal']); ico(g, 0.2, (0, 0, H + 3.3), P['red'], sub=1, jit=0)
    cyl(g, 0.7, 0.12, 0.34, (0.75, 0, 11.5), P['white'], n=10, rot=(0, math.pi / 2, 0)); cyl(g, 0.55, 0.1, 0.28, (-0.2, 0.75, 13.2), P['white'], n=10, rot=(-math.pi / 2, 0, 0))
    box(g, (1.5, 1.2, 1.1), (2.4, 0, 0.5), P['khaki']); box(g, (1.6, 1.3, 0.1), (2.4, 0, 1.08), P['dmetal'])

def bush(g, n, col_a, col_b, berries=None, s=1.0):
    for k in range(n):
        a = k / n * math.tau + RNG.random(); r = (0.5 if n > 1 else 0) * s * (0.6 + RNG.random() * 0.6); rr = (0.55 + RNG.random() * 0.3) * s
        ico(g, rr, (r * math.cos(a), r * math.sin(a), rr * 0.5), mixc(col_a, col_b, RNG.random()), (1, 1, 0.78), sub=1, jitter=0.14, rot=(0, 0, RNG.random() * 3))
        if berries:
            for j in range(4):
                b = RNG.random() * math.tau; ico(g, 0.07 * s, (r * math.cos(a) + rr * 0.8 * math.cos(b), r * math.sin(a) + rr * 0.8 * math.sin(b), rr * (0.5 + RNG.random() * 0.4)), berries, sub=0, jit=0)
@model('L_bush1')
def _(g): bush(g, 4, P['leaf'], P['lleaf'])
@model('L_bush2')
def _(g): bush(g, 3, P['dleaf'], P['leaf'], s=0.85)
@model('L_bush3')
def _(g): bush(g, 3, P['leaf'], P['olive'], berries=P['red'], s=0.9)
@model('L_bush4')
def _(g): bush(g, 2, P['lleaf'], P['leaf'], berries=P['pink'], s=0.7)
@model('L_reed')
def _(g):
    for k in range(9):
        a = RNG.random() * math.tau; r = RNG.random() * 0.5; h = 1.1 + RNG.random() * 0.9; tx = (RNG.random() - 0.5) * 0.3; ty = (RNG.random() - 0.5) * 0.3
        p0 = (r * math.cos(a), r * math.sin(a), -0.4); p1 = (p0[0] + tx, p0[1] + ty, h)
        beam(g, p0, p1, 0.05, mixc(P['leaf'], P['olive'], RNG.random()))
        if k % 2 == 0: beam(g, (p1[0], p1[1], h - 0.02), (p1[0] + tx * 0.2, p1[1] + ty * 0.2, h + 0.32), 0.1, P['bark'])
@model('L_lily')
def _(g):
    for (x, y, r) in ((0, 0, 0.5), (0.85, 0.3, 0.36), (-0.4, 0.75, 0.3), (0.3, -0.8, 0.28)):
        cyl(g, r, r, 0.035, (x, y, 0.0), mixc(P['leaf'], P['lleaf'], RNG.random()), n=9, smooth=False)
    cyl(g, 0.16, 0.02, 0.16, (0.05, 0.05, 0.035), P['pink'], n=6, smooth=False); ico(g, 0.06, (0.05, 0.05, 0.12), P['yellow'], sub=0)
    cyl(g, 0.12, 0.02, 0.13, (0.85, 0.32, 0.035), P['white'], n=6, smooth=False)
@model('L_signpost')
def _(g):
    beam(g, (0, 0, -0.3), (0, 0, 2.5), 0.13, P['dwood'])
    for (z, a, c) in ((2.15, 0.3, P['lwood']), (1.75, 2.2, P['plank']), (1.35, -1.0, P['lwood'])):
        M = TR((0, 0, z), (0, 0, a)); box(g, (1.0, 0.07, 0.28), (0.5, 0.1, 0), c, M=M); tri(g, (1.0, 0.1, 0.2), (1.0, 0.1, -0.2), (1.3, 0.1, 0), 0.07, c, M=M)
@model('L_lamp')
def _(g):
    beam(g, (0, 0, -0.3), (0, 0, 3.1), 0.13, P['dwood']); beam(g, (0, 0, 2.95), (0.7, 0, 3.05), 0.09, P['dwood']); beam(g, (0.62, 0, 3.0), (0.62, 0, 2.7), 0.03, P['black'])
    box(g, (0.3, 0.3, 0.38), (0.62, 0, 2.5), P['glass'], jit=0); cyl(g, 0.28, 0.04, 0.2, (0.62, 0, 2.69), P['black'], n=4, phase=math.pi / 4, smooth=False); box(g, (0.34, 0.34, 0.05), (0.62, 0, 2.3), P['black'])
@model('L_well', 'wall', 1.2)
def _(g):
    cyl(g, 1.15, 1.1, 0.95, (0, 0, -0.1), P['stone'], n=10, smooth=False, top=P['lstone']); cyl(g, 0.82, 0.82, 0.02, (0, 0, 0.86), P['water'], n=10, smooth=False, jit=0)
    for s in (-1, 1): beam(g, (s * 1.0, 0, 0.8), (s * 1.0, 0, 2.6), 0.14, P['dwood'])
    beam(g, (-1.1, 0, 2.2), (1.1, 0, 2.2), 0.1, P['lwood']); prism(g, 2.0, 2.9, 0.9, (0, 0, 2.55), P['dred'], rot=(0, 0, math.pi / 2), ends=P['wood'])
    beam(g, (0.2, 0, 2.2), (0.2, 0, 1.3), 0.03, P['rope']); cyl(g, 0.2, 0.24, 0.32, (0.2, 0, 0.98), P['wood'], n=8)
@model('L_mill', 'wall', 2.6)
def _(g):
    cyl(g, 2.9, 2.7, 0.6, (0, 0, -0.1), P['dstone'], n=8, smooth=False, phase=math.pi / 8)
    cyl(g, 2.55, 1.75, 7.6, (0, 0, 0.5), P['cream'], n=8, smooth=False, phase=math.pi / 8)
    cyl(g, 2.25, 2.25, 0.22, (0, 0, 4.3), P['dwood'], n=8, smooth=False, phase=math.pi / 8)
    cyl(g, 2.15, 0, 2.5, (0, 0, 8.1), P['dred'], n=8, smooth=False, phase=math.pi / 8); cyl(g, 2.3, 2.15, 0.14, (0, 0, 8.02), P['bark'], n=8, smooth=False, phase=math.pi / 8)
    box(g, (1.0, 0.2, 1.8), (0, -2.52, 1.35), P['dwood'], rot=(0.11, 0, 0)); box(g, (1.2, 0.2, 0.14), (0, -2.42, 2.32), P['lwood'], rot=(0.11, 0, 0))
    for (z, a) in ((3.2, 1.2), (5.6, -1.9), (6.4, 0.2), (2.6, 3.4)):
        r = 2.55 - (z - 0.5) * 0.105; box(g, (0.55, 0.16, 0.8), (r * math.cos(a) * 0.985, r * math.sin(a) * 0.985, z), P['navy'], rot=(0, 0, a + math.pi / 2), jit=0)
    beam(g, (0, -1.4, 7.0), (0, -2.75, 7.0), 0.3, P['dwood'])
@model('L_millblades', 'none', 0.2)
def _(g):
    # лопаті в площині XZ, вісь обертання — y (у грі: local Z); центр — маточина
    cyl(g, 0.42, 0.42, 0.4, (0, 0.2, 0), P['dwood'], n=8, rot=(math.pi / 2, 0, 0)); cyl(g, 0.2, 0, 0.35, (0, -0.2, 0), P['gold'], n=8, rot=(math.pi / 2, 0, 0))
    for k in range(4):
        M = TR((0, 0, 0), (0, k * math.pi / 2 + 0.2, 0))
        beam(g, (0, 0, 0.2), (0, 0, 5.2), 0.14, P['dwood'], M=M)
        box(g, (1.25, 0.05, 3.7), (0.72, 0.02, 3.25), P['canvas'], M=M, rot=(0, 0, 0.12))
        for z in (1.4, 2.3, 3.2, 4.1, 5.0): beam(g, (0.05, -0.02, z), (1.36, -0.02, z), 0.06, P['wood'], M=M)
        beam(g, (1.36, -0.02, 1.4), (1.36, -0.02, 5.0), 0.06, P['wood'], M=M)
@model('L_buoy')
def _(g):
    cyl(g, 0.55, 0.62, 0.5, (0, 0, -0.25), P['red'], n=10); cyl(g, 0.62, 0.2, 0.9, (0, 0, 0.25), P['white'], n=10); cyl(g, 0.2, 0.2, 0.5, (0, 0, 1.15), P['red'], n=8)
    ico(g, 0.14, (0, 0, 1.75), P['glass'], sub=0, jit=0)
@model('L_chest', 'low', 0.6)
def _(g):
    box(g, (1.0, 0.66, 0.5), (0, 0, 0.25), P['wood']); M = TR((0, 0, 0.5), (0, math.pi / 2, 0))
    cyl(g, 0.33, 0.33, 1.0, (0, 0, -0.5), P['dwood'], n=10, M=M, top=P['wood'])
    for x in (-0.36, 0.36): box(g, (0.1, 0.7, 0.86), (x, 0, 0.42), P['gold'], jit=0)
    box(g, (0.16, 0.06, 0.2), (0, -0.35, 0.46), P['gold'], jit=0)
    for (x, y) in ((0.75, -0.3), (0.9, 0.1), (0.7, 0.3), (-0.8, -0.2)): cyl(g, 0.11, 0.11, 0.04, (x, y, 0.0), P['yellow'], n=7, smooth=False, jit=0)
@model('L_helipad', 'none', 0.2)
def _(g):
    cyl(g, 4.4, 4.4, 0.5, (0, 0, -0.36), P['dmetal'], n=20, smooth=False); cyl(g, 4.0, 4.0, 0.02, (0, 0, 0.14), P['white'], n=20, smooth=False, jit=0)
    cyl(g, 3.6, 3.6, 0.02, (0, 0, 0.16), P['metal'], n=20, smooth=False, jit=0.02)
    for x in (-0.9, 0.9): box(g, (0.5, 2.8, 0.03), (x, 0, 0.19), P['yellow'], jit=0)
    box(g, (1.8, 0.5, 0.03), (0, 0, 0.19), P['yellow'], jit=0)
@model('L_flag')
def _(g):
    beam(g, (0, 0, -0.3), (0, 0, 6.2), 0.1, P['lmetal']); ico(g, 0.13, (0, 0, 6.3), P['gold'], sub=0)
    loft(g, [[(0.05, -0.02, 6.0), (0.05, 0.02, 6.0), (0.05, 0.02, 4.9), (0.05, -0.02, 4.9)], [(0.9, 0.1, 5.9), (0.9, 0.14, 5.9), (0.9, 0.14, 4.85), (0.9, 0.1, 4.85)],
             [(1.8, -0.06, 6.0), (1.8, -0.02, 6.0), (1.8, -0.02, 4.95), (1.8, -0.06, 4.95)]], lambda i, k: P['orange'] if i == 0 else P['yellow'])
@model('L_mushrooms')
def _(g):
    for (x, y, s, c) in ((0, 0, 1.0, P['red']), (0.55, 0.25, 0.62, P['red']), (-0.35, 0.5, 0.45, P['orange'])):
        cyl(g, 0.13 * s, 0.1 * s, 0.6 * s, (x, y, -0.05), P['cream'], n=7)
        cyl(g, 0.48 * s, 0.1 * s, 0.34 * s, (x, y, 0.5 * s), c, n=9); cyl(g, 0.48 * s, 0.4 * s, 0.05 * s, (x, y, 0.46 * s), P['cream'], n=9, smooth=False)
        for k in range(4): a = k * 1.7 + x; ico(g, 0.06 * s, (x + 0.24 * s * math.cos(a), y + 0.24 * s * math.sin(a), 0.71 * s), P['white'], sub=0, jit=0)
@model('L_pumpkins')
def _(g):
    for (x, y, s) in ((0, 0, 1.0), (0.75, 0.2, 0.75), (-0.3, 0.7, 0.6), (0.45, -0.6, 0.5)):
        ico(g, 0.36 * s, (x, y, 0.24 * s), mixc(P['orange'], P['flame'], RNG.random() * 0.5), (1, 1, 0.72), sub=1); cyl(g, 0.05 * s, 0.03 * s, 0.16 * s, (x, y, 0.46 * s), P['dleaf'], n=5)
    for (x, y) in ((0.4, 0.5), (-0.5, -0.1)): cyl(g, 0.3, 0.3, 0.03, (x, y, 0.02), P['leaf'], n=7, smooth=False)
@model('L_stall', 'wall', 1.5)
def _(g):
    for sx in (-1, 1):
        for sy in (-1, 1): beam(g, (sx * 1.4, sy * 0.9, -0.2), (sx * 1.4, sy * 0.9, 2.3 if sy > 0 else 1.95), 0.12, P['dwood'])
    box(g, (3.0, 0.7, 0.12), (0, -0.75, 0.95), P['plank']); box(g, (3.0, 0.08, 0.9), (0, -1.05, 0.48), P['wood'])
    for i in range(6):
        x = -1.5 + i * 0.6 + 0.3
        loft(g, [[(x - 0.3, -1.45, 1.85), (x + 0.3, -1.45, 1.85), (x + 0.3, -1.45, 1.92), (x - 0.3, -1.45, 1.92)], [(x - 0.3, 1.1, 2.4), (x + 0.3, 1.1, 2.4), (x + 0.3, 1.1, 2.47), (x - 0.3, 1.1, 2.47)]], P['red'] if i % 2 else P['white'])
    for (x, c) in ((-1.0, P['orange']), (-0.4, P['red']), (0.2, P['yellow']), (0.9, P['leaf'])):
        box(g, (0.5, 0.42, 0.2), (x, -0.75, 1.1), P['lwood'])
        for k in range(3): ico(g, 0.1, (x - 0.14 + k * 0.14, -0.75 + (k % 2) * 0.08, 1.25), c, sub=0, jit=0.1)
@model('L_cart', 'low', 1.2)
def _(g):
    box(g, (2.2, 1.2, 0.14), (0, 0, 0.75), P['plank'])
    for y in (-0.62, 0.62): box(g, (2.2, 0.08, 0.46), (0, y, 1.02), P['wood'])
    box(g, (0.08, 1.2, 0.46), (-1.1, 0, 1.02), P['wood'])
    for y in (-0.78, 0.78):
        M = TR((0.1, y, 0.55), (math.pi / 2, 0, 0)); cyl(g, 0.55, 0.55, 0.12, (0, 0, -0.06), P['dwood'], n=12, M=M, top=P['bark']); cyl(g, 0.14, 0.14, 0.2, (0, 0, -0.1), P['metal'], n=8, M=M)
    beam(g, (1.1, -0.45, 0.75), (2.5, -0.35, 0.3), 0.08, P['dwood']); beam(g, (1.1, 0.45, 0.75), (2.5, 0.35, 0.3), 0.08, P['dwood'])
    ico(g, 0.75, (-0.15, 0, 1.2), P['hay'], (1.25, 0.72, 0.6), sub=1, jitter=0.1)
def cabin(g, roof):
    box(g, (4.4, 3.4, 2.5), (0, 0, 1.15), P['wood'], jit=0.03)
    for z in (0.35, 0.95, 1.55, 2.15):
        for y in (-1.72, 1.72): beam(g, (-2.35, y, z), (2.35, y, z), 0.3, mixc(P['wood'], P['dwood'], RNG.random() * 0.7), t2=0.12)
        for x in (-2.22, 2.22): beam(g, (x, -1.85, z + 0.3), (x, 1.85, z + 0.3), 0.3, mixc(P['wood'], P['dwood'], RNG.random() * 0.7), t2=0.12)
    prism(g, 4.3, 5.2, 1.7, (0, 0, 2.4), roof, rot=(0, 0, math.pi / 2), ends=P['lwood'])
    box(g, (0.7, 0.7, 1.5), (1.2, 0.6, 3.3), P['stone']); box(g, (0.86, 0.86, 0.14), (1.2, 0.6, 4.08), P['dstone'])
    box(g, (0.9, 0.12, 1.7), (-0.6, -1.76, 0.95), P['dwood']); box(g, (0.9, 0.12, 0.8), (1.1, -1.76, 1.45), P['glass'], jit=0)
    box(g, (1.05, 0.14, 0.1), (1.1, -1.78, 1.0), P['lwood']); box(g, (0.08, 0.14, 0.8), (1.1, -1.8, 1.45), P['lwood'])
    box(g, (0.8, 0.12, 0.8), (0, 1.76, 1.45), P['glass'], jit=0); box(g, (1.6, 0.9, 0.16), (-0.6, -2.2, 0.08), P['plank'])
@model('L_cabin_g', 'wall', 2.6)
def _(g): cabin(g, lin('#4f8f4a'))
@model('L_cabin_r', 'wall', 2.6)
def _(g): cabin(g, P['dred'])
@model('L_searock', 'wall', 1.6)
def _(g):
    ico(g, 1.6, (0, 0, 0.3), P['dstone'], (1.2, 1.0, 1.25), sub=1, jitter=0.2); ico(g, 1.0, (1.5, 0.6, 0.0), P['stone'], (1, 1, 1.1), sub=1, jitter=0.2)
    ico(g, 0.7, (-1.3, -0.8, -0.1), P['dstone'], sub=1, jitter=0.2); ico(g, 0.9, (0, 0, 1.75), P['moss'], (1.1, 0.9, 0.35), sub=1, jitter=0.15)
@model('L_flowers_r')
def _(g):
    for k in range(7):
        a = RNG.random() * math.tau; r = RNG.random() * 0.75; x, y = r * math.cos(a), r * math.sin(a); h = 0.3 + RNG.random() * 0.2
        beam(g, (x, y, -0.05), (x, y, h), 0.035, P['dleaf'], jit=0); ico(g, 0.1, (x, y, h + 0.04), P['red'] if k % 3 else P['yellow'], (1, 1, 0.6), sub=0, jit=0.06)
@model('L_flowers_w')
def _(g):
    for k in range(7):
        a = RNG.random() * math.tau; r = RNG.random() * 0.75; x, y = r * math.cos(a), r * math.sin(a); h = 0.28 + RNG.random() * 0.2
        beam(g, (x, y, -0.05), (x, y, h), 0.035, P['dleaf'], jit=0); ico(g, 0.1, (x, y, h + 0.04), P['white'] if k % 3 else P['pink'], (1, 1, 0.6), sub=0, jit=0.04)
@model('L_flowers_p')
def _(g):
    for k in range(7):
        a = RNG.random() * math.tau; r = RNG.random() * 0.75; x, y = r * math.cos(a), r * math.sin(a); h = 0.3 + RNG.random() * 0.25
        beam(g, (x, y, -0.05), (x, y, h), 0.035, P['dleaf'], jit=0); ico(g, 0.1, (x, y, h + 0.04), P['purple'] if k % 3 else P['sky'], (1, 1, 0.6), sub=0, jit=0.06)
@model('L_grass')
def _(g):
    for k in range(9):
        a = RNG.random() * math.tau; r = RNG.random() * 0.45; x, y = r * math.cos(a), r * math.sin(a); h = 0.35 + RNG.random() * 0.4
        tx = (RNG.random() - 0.5) * 0.5; ty = (RNG.random() - 0.5) * 0.5
        tri(g, (x - 0.07, y, -0.05), (x + 0.07, y, -0.05), (x + tx, y + ty, h), 0.03, mixc(P['leaf'], P['lleaf'], RNG.random()), jit=0.05)


# ── власні дерева ──
def trunk(g, h, r, col=None, lean=0.0):
    cyl(g, r * 1.25, r * 0.7, h, (0, 0, -0.3), col or P['bark'], n=7, rot=(lean, 0, 0))
def tree_round(g, cols, s=1.0):
    trunk(g, 3.0 * s, 0.26 * s)
    for (x, y, z, r) in ((0, 0, 3.9, 1.75), (1.05, 0.3, 3.2, 1.2), (-0.9, 0.55, 3.3, 1.25), (0.1, -1.0, 3.25, 1.15), (0.1, 0.2, 5.0, 1.15)):
        ico(g, r * s, (x * s, y * s, z * s), cols[int(RNG.random() * len(cols))], (1, 1, 0.86), sub=1, jitter=0.13, rot=(0, 0, RNG.random() * 3))
def tree_tall(g, cols, s=1.0):
    trunk(g, 3.4 * s, 0.22 * s)
    for (z, r, sz) in ((3.6, 1.35, 1.25), (5.3, 1.05, 1.3), (6.7, 0.7, 1.2)):
        ico(g, r * s, (0, 0, z * s), cols[int(RNG.random() * len(cols))], (1, 1, sz), sub=1, jitter=0.12, rot=(0, 0, RNG.random() * 3))
def tree_big(g, cols):
    trunk(g, 3.6, 0.42); beam(g, (0, 0, 2.6), (1.5, 0.4, 4.2), 0.3, P['bark']); beam(g, (0, 0, 2.4), (-1.4, -0.5, 4.0), 0.28, P['bark'])
    for (x, y, z, r) in ((0, 0, 5.6, 2.3), (1.9, 0.5, 4.8, 1.6), (-1.8, -0.6, 4.7, 1.65), (0.3, 1.7, 4.6, 1.5), (-0.2, -1.8, 4.5, 1.45), (0.9, -0.5, 6.8, 1.5), (-0.9, 0.6, 6.6, 1.4)):
        ico(g, r, (x, y, z), cols[int(RNG.random() * len(cols))], (1, 1, 0.84), sub=1, jitter=0.13, rot=(0, 0, RNG.random() * 3))
def pine(g, h, n, col_a, col_b, snow=None):
    trunk(g, h * 0.45, 0.2, P['bark'])
    for k in range(n):
        t = k / (n - 1) if n > 1 else 0; z = h * (0.2 + 0.62 * t); r = (1.55 - 1.0 * t) * h / 6.5
        cyl(g, r, 0, h * 0.42 * (1 - t * 0.25), (0, 0, z), mixc(col_a, col_b, t), n=7, phase=RNG.random(), smooth=False)
        if snow: cyl(g, r * 0.62, 0, h * 0.42 * (1 - t * 0.25) * 0.64, (0, 0, z + h * 0.42 * (1 - t * 0.25) * 0.37), snow, n=7, phase=RNG.random(), smooth=False, jit=0.02)
GREENS = [P['leaf'], P['lleaf'], lin('#6dbb42')]; DGREENS = [P['dleaf'], P['leaf'], lin('#4a9a36')]
@model('L_tree_a', 'tree', 1.0)
def _(g): tree_round(g, GREENS)
@model('L_tree_b', 'tree', 1.0)
def _(g): tree_round(g, DGREENS, 1.15)
@model('L_tree_c', 'tree', 0.9)
def _(g): tree_tall(g, GREENS)
@model('L_tree_d', 'tree', 0.9)
def _(g): tree_tall(g, [lin('#7fc64a'), lin('#9ad452'), P['lleaf']], 0.9)
@model('L_tree_big', 'tree', 1.4)
def _(g): tree_big(g, DGREENS)
@model('L_tree_or', 'tree', 1.0)
def _(g): tree_round(g, [lin('#f08a2c'), lin('#f5a93a'), lin('#e56a2a')])
@model('L_tree_ye', 'tree', 0.9)
def _(g): tree_tall(g, [lin('#f6c945'), lin('#f1b434'), lin('#e9d65a')])
@model('L_tree_re', 'tree', 1.0)
def _(g): tree_round(g, [lin('#d8473a'), lin('#e5603a'), lin('#c2363a')], 0.92)
@model('L_tree_pk', 'tree', 1.0)
def _(g): tree_round(g, [lin('#f6a6c4'), lin('#f9bfd3'), lin('#ee8fb4')], 0.9)
@model('L_birch', 'tree', 0.7)
def _(g):
    cyl(g, 0.2, 0.12, 5.2, (0, 0, -0.3), P['white'], n=7)
    for (z, a) in ((0.9, 0.4), (1.8, 2.6), (2.7, 4.4), (3.5, 1.4)): box(g, (0.2, 0.05, 0.1), (0.17 * math.cos(a), 0.17 * math.sin(a), z), P['black'], rot=(0, 0, a + math.pi / 2), jit=0)
    for (x, y, z, r) in ((0, 0, 5.2, 1.1), (0.7, 0.2, 4.4, 0.85), (-0.6, -0.3, 4.3, 0.9), (0.1, 0.1, 6.2, 0.75)):
        ico(g, r, (x, y, z), [lin('#9ad452'), lin('#b5df63'), P['lleaf']][int(RNG.random() * 3)], (1, 1, 0.95), sub=1, jitter=0.13, rot=(0, 0, RNG.random() * 3))
@model('L_pine_a', 'tree', 0.9)
def _(g): pine(g, 7.0, 4, lin('#2f7a3a'), lin('#3f9648'))
@model('L_pine_b', 'tree', 0.8)
def _(g): pine(g, 5.2, 3, lin('#2a6e3a'), lin('#3a8a44'))
@model('L_pine_c', 'tree', 1.0)
def _(g): pine(g, 8.6, 5, lin('#27683a'), lin('#3a8f4c'))
@model('L_pine_s', 'tree', 0.9)
def _(g): pine(g, 6.6, 4, lin('#2d7040'), lin('#3d8a4c'), snow=P['white'])
@model('L_palm', 'tree', 0.6)
def _(g):
    pts = [(0, 0, -0.3), (0.25, 0, 1.3), (0.7, 0, 2.8), (1.3, 0, 4.2), (2.0, 0, 5.4)]
    for i in range(4): beam(g, pts[i], pts[i + 1], 0.34 - i * 0.04, mixc(P['wood'], P['lwood'], i / 4))
    top = Vector(pts[-1])
    for k in range(7):
        a = k / 7 * math.tau + 0.2; d = Vector((math.cos(a), math.sin(a), 0)); sdv = Vector((-math.sin(a), math.cos(a), 0)) * 0.42
        p1 = top + d * 1.5 + Vector((0, 0, 0.45)); p2 = top + d * 2.9 + Vector((0, 0, -0.5))
        c = mixc(P['leaf'], P['lleaf'], RNG.random())
        tri(g, top, p1 + sdv, p1 - sdv, 0.05, c); tri(g, p1 + sdv, p2, p1 - sdv, 0.05, shade(c, 0.9))
    for (x, y) in ((0.2, 0.15), (-0.15, 0.2), (0.05, -0.25)): ico(g, 0.18, (top.x + x, top.y + y, top.z - 0.25), P['dwood'], sub=0)
@model('L_dead', 'tree', 0.5)
def _(g):
    beam(g, (0, 0, -0.3), (0.2, 0.1, 3.4), 0.34, P['bark']); beam(g, (0.12, 0.05, 2.0), (1.4, 0.3, 3.6), 0.18, P['bark']); beam(g, (0.14, 0.06, 2.6), (-1.1, -0.4, 4.2), 0.16, P['bark'])
    beam(g, (0.2, 0.1, 3.3), (0.5, -0.6, 4.8), 0.14, P['bark']); beam(g, (1.0, 0.24, 3.1), (1.5, 1.0, 4.1), 0.1, P['bark'])
@model('L_cactus', 'tree', 0.5)
def _(g):
    c = lin('#4f9a52'); cyl(g, 0.42, 0.36, 2.6, (0, 0, -0.2), c, n=8); ico(g, 0.37, (0, 0, 2.4), c, sub=1)
    beam(g, (0, 0, 1.0), (0.85, 0, 1.0), 0.32, c); beam(g, (0.85, 0, 0.9), (0.85, 0, 1.9), 0.32, c); beam(g, (0, 0, 1.5), (-0.7, 0, 1.5), 0.28, c); beam(g, (-0.7, 0, 1.4), (-0.7, 0, 2.2), 0.28, c)
    ico(g, 0.12, (0.85, 0, 2.0), P['pink'], sub=0)
@model('L_rock_a', 'rock', 1.1)
def _(g): ico(g, 1.2, (0, 0, 0.35), P['stone'], (1.2, 0.95, 0.85), sub=1, jitter=0.2); ico(g, 0.6, (1.1, 0.5, 0.1), P['dstone'], sub=1, jitter=0.2)
@model('L_rock_b', 'rock', 0.6)
def _(g): ico(g, 0.7, (0, 0, 0.2), P['lstone'], (1.1, 0.9, 0.8), sub=1, jitter=0.22)
@model('L_rock_c', 'rock', 2.2)
def _(g):
    ico(g, 2.3, (0, 0, 0.9), P['stone'], (1.15, 1.0, 1.1), sub=1, jitter=0.2); ico(g, 1.4, (2.0, 0.8, 0.3), P['dstone'], (1, 1, 1.2), sub=1, jitter=0.2)
    ico(g, 1.1, (-1.8, -0.9, 0.2), P['lstone'], sub=1, jitter=0.2); ico(g, 1.2, (0.2, 0.1, 2.75), P['moss'], (1.25, 1.1, 0.3), sub=1, jitter=0.15)
@model('L_rock_snow', 'rock', 1.6)
def _(g): ico(g, 1.7, (0, 0, 0.6), P['dstone'], (1.2, 1.0, 1.05), sub=1, jitter=0.2); ico(g, 1.2, (0.1, 0, 1.75), P['white'], (1.2, 1.05, 0.42), sub=1, jitter=0.12, jit=0.02)

# ── сцена: матеріал, колекція набору ──
for m in list(bpy.data.materials):
    if m.name == 'BR_Own': bpy.data.materials.remove(m)
MAT = bpy.data.materials.new('BR_Own'); MAT.use_nodes = True
_b = next(n for n in MAT.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
_a = MAT.node_tree.nodes.new('ShaderNodeVertexColor'); _a.layer_name = 'Col'
MAT.node_tree.links.new(_a.outputs['Color'], _b.inputs['Base Color'])
_b.inputs['Roughness'].default_value = 0.85; _b.inputs['Metallic'].default_value = 0.0
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
SC = bpy.context.scene; SC.name = 'BR_Island3'
KIT3 = bpy.data.collections.new('BR_Kit3'); SC.collection.children.link(KIT3)
for name, (g, kind, foot) in MODELS.items(): g.obj('K_' + name, KIT3)
print('MODELS', len(MODELS), 'tris', {n: sum(len(f) - 2 for f in g.f) for n, (g, _, _) in MODELS.items()})

exec(compile(open(os.path.join(ROOT, 'blender', 'br_island3_place.py'), encoding='utf-8').read(), 'br_island3_place.py', 'exec'))
