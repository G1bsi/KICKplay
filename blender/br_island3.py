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
from mathutils.kdtree import KDTree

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

# ── текстури: клас поверхні за кольором палітри; у грі колір вершини множиться на «деталь» (tools/br_textures.py) ──
TEXT = dict(flat=1.0, wood=1.6, bark=1.2, stone=2.6, rock=3.2, plaster=3.0, metal=2.0, roof=2.4, fabric=1.0, thatch=2.0, grass=2.0, leaf=1.0)   # клас → розмір плитки, м
CLS = {}
for _k in ('wood', 'dwood', 'lwood', 'plank'): CLS[_k] = 'wood'
for _k in ('stone', 'dstone', 'lstone'): CLS[_k] = 'stone'
for _k in ('white', 'cream', 'red', 'dred', 'orange', 'yellow', 'gold', 'teal', 'blue', 'navy', 'sky', 'pink', 'purple', 'soil', 'lsoil', 'sand'): CLS[_k] = 'plaster'
for _k in ('metal', 'dmetal', 'lmetal', 'black'): CLS[_k] = 'metal'
for _k in ('canvas', 'khaki', 'rope'): CLS[_k] = 'fabric'
for _k in ('leaf', 'dleaf', 'lleaf', 'olive', 'moss'): CLS[_k] = 'grass'
for _k in ('glass', 'flame', 'flame2', 'ember', 'water'): CLS[_k] = 'flat'
CLS['bark'] = 'bark'; CLS['hay'] = 'thatch'
_PN = [(k, Vector(v)) for k, v in P.items()]; _tc = {}
def tex_of(c):
    """клас текстури за найближчим кольором палітри (відтінок важить більше за яскравість)"""
    key = (round(c[0], 3), round(c[1], 3), round(c[2], 3))
    if key in _tc: return _tc[key]
    v = Vector(c[:3]); L = max(1e-4, v.length); best = None; bd = 1e9
    for k, p in _PN:
        d = (v / L - p / max(1e-4, p.length)).length + abs(L - p.length) * 0.35
        if d < bd: bd = d; best = k
    _tc[key] = CLS[best]; return _tc[key]
def _box_uv(pts, T):
    """UV грані: проекція вздовж головної осі нормалі (у локальних осях обʼєкта); на стінах v — угору"""
    n = Vector((0, 0, 0))
    for i in range(len(pts)):
        a = pts[i]; b = pts[(i + 1) % len(pts)]; n += Vector(((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x), (a.x - b.x) * (a.y + b.y)))
    ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
    if az >= ax and az >= ay: return [(q.x / T, q.y / T) for q in pts]
    if ax >= ay: return [(q.y / T, q.z / T) for q in pts]
    return [(q.x / T, q.z / T) for q in pts]

# ── збирач геометрії ──────────────────────────────────────────
class Geo:
    def __init__(s): s.v = []; s.f = []; s.c = []; s.sm = []; s.t = []; s.uv = []
    def add(s, verts, faces, col, M=None, smooth=False, jit=0.05, tex=None, uvs=None):
        b = len(s.v)
        if M is not None:
            loc, q, _sc = M.decompose(); Ri = q.to_matrix().inverted()
            wp = [M @ Vector(p) for p in verts]; lp = [Ri @ (p - loc) for p in wp]
        else:
            wp = [Vector(p) for p in verts]; lp = wp
        s.v.extend(wp)
        for i, f in enumerate(faces):
            s.f.append([b + k for k in f])
            c = col(i) if callable(col) else col
            t = tex or tex_of(c)
            s.t.append(t)
            s.uv.append(list(uvs[i]) if uvs is not None and uvs[i] is not None else _box_uv([lp[k] for k in f], TEXT[t]))
            if jit: c = shade(c, 1 + (RNG.random() - 0.5) * 2 * jit)
            s.c.append(c); s.sm.append(smooth)
    def obj(s, name, coll):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for p in s.v], [], s.f); me.update()
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); uvl = me.uv_layers.new(name='UVMap')
        used = []
        for t in s.t:
            if t not in used: used.append(t)
        for t in used: me.materials.append(mat_of(t))
        for poly in me.polygons:
            i = poly.index; c = s.c[i]; f = s.f[i]; uvm = {f[k]: s.uv[i][k] for k in range(len(f))}
            for li in poly.loop_indices:
                ca.data[li].color = (c[0], c[1], c[2], 1.0); uvl.data[li].uv = uvm[me.loops[li].vertex_index]
            poly.use_smooth = bool(s.sm[i]); poly.material_index = used.index(s.t[i])
        me.color_attributes.active_color = ca
        try: me.color_attributes.render_color_index = 0
        except Exception: pass
        # нормалі назовні — окремо для кожного шматка (картки листя не чіпаємо: вони двобічні)
        bm = bmesh.new(); bm.from_mesh(me)
        li_leaf = used.index('leaf') if 'leaf' in used else -1
        # пласкі острівці (кришки циліндрів, торці) recalc перевертає навмання → їх орієнтуємо від сусідньої геометрії
        bm.normal_update(); bm.verts.ensure_lookup_table(); seen = set(); flat = []; solid = []; shells = []
        for f0 in bm.faces:
            if f0.index in seen or f0.material_index == li_leaf: continue
            isl = []; st = [f0]; seen.add(f0.index)
            while st:
                f = st.pop(); isl.append(f)
                for v in f.verts:
                    for g2 in v.link_faces:
                        if g2.index not in seen and g2.material_index != li_leaf: seen.add(g2.index); st.append(g2)
            n0 = isl[0].normal
            if all(abs(f.normal.dot(n0)) > 0.999 for f in isl): flat.append(isl)
            else: solid.extend(isl); shells.append(isl)
        bmesh.ops.recalc_face_normals(bm, faces=solid); bm.normal_update()
        for isl in shells:                                                  # замкнений шматок: знак об'єму надійніший за recalc (той помиляється на тонких дошках)
            if any(len(e.link_faces) != 2 for f in isl for e in f.edges): continue
            c = sum((f.calc_center_median() for f in isl), Vector()) / len(isl); vol = 0.0
            for f in isl:
                vv = [v.co - c for v in f.verts]
                for k in range(1, len(vv) - 1): vol += vv[0].dot(vv[k].cross(vv[k + 1]))
            if vol < 0:
                for f in isl: f.normal_flip()
        bm.normal_update()
        kd = KDTree(len(bm.verts))
        for v in bm.verts: kd.insert(v.co, v.index)
        kd.balance()
        for isl in flat:
            vs = {v.index for f in isl for v in f.verts}; n0 = isl[0].normal.copy()
            c = sum((bm.verts[i].co for i in vs), Vector()) / len(vs); acc = 0.0
            for i in vs:
                for (_co, j, _d) in kd.find_range(bm.verts[i].co, 1e-4):
                    if j in vs: continue
                    for g2 in bm.verts[j].link_faces: acc += (g2.calc_center_median() - c).dot(n0)
            if acc > 1e-6:
                for f in isl: f.normal_flip()
        bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(name, me); coll.objects.link(o); return o
MATS = {}
def mat_of(t):
    if t not in MATS:
        m = bpy.data.materials.new('BR_' + t); m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); a = m.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
        m.node_tree.links.new(a.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.85; b.inputs['Metallic'].default_value = 0.0
        if t == 'leaf': m.use_backface_culling = False
        MATS[t] = m
    return MATS[t]

def TR(pos=(0, 0, 0), rot=(0, 0, 0), scl=(1, 1, 1)):
    if isinstance(scl, (int, float)): scl = (scl, scl, scl)
    if isinstance(rot, (int, float)): rot = (0, 0, rot)
    return Matrix.Translation(Vector(pos)) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((scl[0], scl[1], scl[2], 1.0))

def box(g, size, pos, col, rot=(0, 0, 0), M=None, jit=0.05, tex=None):
    """коробка size з центром у pos"""
    x, y, z = size[0] / 2, size[1] / 2, size[2] / 2
    V = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    m = TR(pos, rot); g.add(V, F, col, (M @ m) if M is not None else m, jit=jit, tex=tex)
def cyl(g, r0, r1, h, pos, col, n=12, rot=(0, 0, 0), M=None, smooth=True, top=None, phase=0.0, jit=0.04, tex=None):
    """зрізаний конус уздовж +z від pos (центр основи); r1=0 — конус; top — колір верхньої кришки"""
    V = []; F = []; cols = []
    c0 = col(0) if callable(col) else col; tc = tex or tex_of(c0); T = TEXT[tc]
    rep = max(1, round(math.tau * max(r0, r1) / T)); vh = h / T
    for k in range(n):
        a = phase + k / n * math.tau; V.append((r0 * math.cos(a), r0 * math.sin(a), 0))
    if r1 > 1e-6:
        for k in range(n):
            a = phase + k / n * math.tau; V.append((r1 * math.cos(a), r1 * math.sin(a), h))
        side = [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
        uvs = [[(k / n * rep, 0), ((k + 1) / n * rep, 0), ((k + 1) / n * rep, vh), (k / n * rep, vh)] for k in range(n)]
    else:
        V.append((0, 0, h)); side = [(k, (k + 1) % n, n) for k in range(n)]
        uvs = [[(k / n * rep, 0), ((k + 1) / n * rep, 0), ((k + 0.5) / n * rep, vh)] for k in range(n)]
    m = TR(pos, rot); m = (M @ m) if M is not None else m
    g.add(V, side, col, m, smooth=smooth, jit=jit, tex=tex, uvs=uvs)
    # кришки — окремими вершинами (щоб ребро лишалось гострим)
    cap = [(r0 * math.cos(phase + k / n * math.tau), r0 * math.sin(phase + k / n * math.tau), 0) for k in range(n)]
    g.add(cap, [tuple(reversed(range(n)))], c0, m, jit=jit, tex=tex)
    if r1 > 1e-6:
        cap = [(r1 * math.cos(phase + k / n * math.tau), r1 * math.sin(phase + k / n * math.tau), h) for k in range(n)]
        g.add(cap, [tuple(range(n))], top if top is not None else c0, m, jit=jit, tex=tex)
def beam(g, p0, p1, t, col, M=None, t2=None, jit=0.05, tex=None):
    """брус перерізом t×t2 між двома точками"""
    p0 = Vector(p0); p1 = Vector(p1); d = p1 - p0; L = d.length
    if L < 1e-6: return
    q = Vector((0, 0, 1)).rotation_difference(d / L).to_matrix().to_4x4()
    m = Matrix.Translation((p0 + p1) / 2) @ q
    x, y, z = t / 2, (t2 or t) / 2, L / 2
    V = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    g.add(V, F, col, (M @ m) if M is not None else m, jit=jit, tex=tex)
def ico(g, r, pos, col, scl=(1, 1, 1), sub=1, M=None, smooth=False, jitter=0.0, rot=(0, 0, 0), jit=0.07, tex=None):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    V = [];
    for v in bm.verts:
        p = Vector(v.co)
        if jitter: p *= 1 + (RNG.random() - 0.5) * 2 * jitter
        V.append(tuple(p))
    F = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    if tex is None and not callable(col) and tex_of(col) == 'stone': tex = 'rock'      # брила — скеля, а не мурована стіна
    m = TR(pos, rot, scl); g.add(V, F, col, (M @ m) if M is not None else m, smooth=smooth, jit=jit, tex=tex)
def prism(g, w, d, h, pos, col, rot=(0, 0, 0), M=None, ends=None, jit=0.05, tex=None):
    """двосхилий дах: гребінь уздовж y, ширина w (x), довжина d (y), висота h; pos — центр основи"""
    x, y = w / 2, d / 2
    V = [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0), (0, -y, h), (0, y, h)]
    m = TR(pos, rot); m = (M @ m) if M is not None else m
    if tex is None:
        tc = tex_of(col); tex = 'wood' if tc == 'wood' else 'thatch' if tc == 'thatch' else 'fabric' if tc == 'fabric' else 'roof'
    T = TEXT[tex]; sl = math.hypot(x, h) / T
    uvs = [None, [(-y / T, 0), (-y / T, sl), (y / T, sl), (y / T, 0)], [(-y / T, 0), (y / T, 0), (y / T, sl), (-y / T, sl)]]   # схили: u — вздовж гребеня, v — від карниза вгору
    g.add(V, [(0, 3, 2, 1), (0, 4, 5, 3), (1, 2, 5, 4)], col, m, jit=jit, tex=tex, uvs=uvs)
    g.add(V, [(0, 1, 4), (2, 3, 5)], ends if ends is not None else col, m, jit=jit)
def loft(g, rings, col, M=None, smooth=False, caps=True, jit=0.05, tex=None):
    """rings — список кілець (однакова кількість точок); col(i_ring, i_edge) або колір"""
    K = len(rings[0]); V = [p for r in rings for p in r]; F = []; cols = []
    for i in range(len(rings) - 1):
        for k in range(K):
            F.append((i * K + k, i * K + (k + 1) % K, (i + 1) * K + (k + 1) % K, (i + 1) * K + k)); cols.append((i, k))
    g.add(V, F, (lambda n: col(*cols[n])) if callable(col) else col, M, smooth=smooth, jit=jit, tex=tex)
    if caps:
        c0 = col(0, 0) if callable(col) else col
        g.add(rings[0], [tuple(range(K))], c0, M, jit=jit, tex=tex); g.add(rings[-1], [tuple(reversed(range(K)))], c0, M, jit=jit, tex=tex)
def tri(g, a, b, c, th, col, M=None, jit=0.04, tex=None):
    """тонка трикутна пластина (вітрило, прапор)"""
    a = Vector(a); b = Vector(b); c = Vector(c); n = (b - a).cross(c - a).normalized() * (th / 2)
    V = [a - n, b - n, c - n, a + n, b + n, c + n]
    g.add([tuple(p) for p in V], [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)], col, M, jit=jit, tex=tex)
def ringc(n, r, z=0.0, ph=0.0): return [(r * math.cos(ph + k / n * math.tau), r * math.sin(ph + k / n * math.tau), z) for k in range(n)]
# картка з гілкою (атлас leaves.webp, 2×2): 0 — листяна гілка, 1 — хвойна лапа, 2 — пальмовий лист, 3 — папороть.
# Гілка в плитці росте знизу-з-центру вгору: основа картки — base, кінець — tip. cross — друга картка навхрест (обʼєм з усіх боків).
TILE = {0: (0.0, 0.5), 1: (0.5, 0.5), 2: (0.0, 0.0), 3: (0.5, 0.0)}
def card(g, base, tip, width, tile, col, cross=True, segs=1, droop=0.0, side=None, jit=0.1):
    base = Vector(base); tip = Vector(tip); d = tip - base; L = d.length
    if L < 1e-6: return
    dn = d / L
    w = Vector(side) if side is not None else dn.cross(Vector((0, 0, 1)))
    if w.length < 0.05: w = dn.cross(Vector((1, 0, 0)))
    w.normalize(); u0, v0 = TILE[tile]; e = 0.006
    for wv in ([w, dn.cross(w).normalized()] if cross else [w]):
        V = []; F = []; UV = []
        for i in range(segs + 1):
            t = i / segs; p = base + d * t + Vector((0, 0, -droop * L * t * t))
            V.append(tuple(p - wv * width / 2)); V.append(tuple(p + wv * width / 2))
        for i in range(segs):
            F.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2)); t0 = i / segs; t1 = (i + 1) / segs
            UV.append([(u0 + e, v0 + e + t0 * (0.5 - 2 * e)), (u0 + 0.5 - e, v0 + e + t0 * (0.5 - 2 * e)), (u0 + 0.5 - e, v0 + e + t1 * (0.5 - 2 * e)), (u0 + e, v0 + e + t1 * (0.5 - 2 * e))])
        g.add(V, F, col, None, smooth=True, jit=jit, tex='leaf', uvs=UV)
def crown(g, c, R, n, cols, tile=0, zs=0.85, size=1.0, zmin=-0.35):
    """крона: n гілок-карток від центру назовні (рівномірно по сфері, більше вгору)"""
    c = Vector(c)
    for k in range(n):
        z = 1 - (1 - zmin) * (k + 0.5) / n; ph = k * 2.39996 + RNG.random() * 0.6
        r = math.sqrt(max(0.0, 1 - z * z)); d = Vector((r * math.cos(ph), r * math.sin(ph), z * zs)).normalized()
        L = R * (0.95 + RNG.random() * 0.3) * size
        card(g, c + d * R * 0.1, c + d * (R * 0.1 + L), L * 0.98, tile, cols[int(RNG.random() * len(cols))])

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
    for k in range(n * 2 + 1):
        a = k / (n * 2 + 1) * math.tau + RNG.random(); up = 0.55 + RNG.random() * 0.9; d = Vector((math.cos(a), math.sin(a), up)).normalized(); L = (1.15 + RNG.random() * 0.45) * s
        card(g, (0, 0, 0.05), Vector((0, 0, 0.05)) + d * L, L * 1.05, 0, mixc(col_a, col_b, RNG.random()))
        if berries:
            for j in range(2):
                p = Vector((0, 0, 0.05)) + d * L * (0.5 + RNG.random() * 0.35) + Vector((RNG.random() - 0.5, RNG.random() - 0.5, RNG.random() - 0.3)) * 0.3
                ico(g, 0.07 * s, tuple(p), berries, sub=0, jit=0, tex='flat')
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
# ── будинки села: фахверк / камінь / сарай / ратуша — стіни й дах із текстурами, двері на фасаді −y ──
GLASS = lin('#32465a'); TILE_R = lin('#a2523a'); TILE_D = lin('#6e4a3c'); SHUT = [lin('#3f6a52'), lin('#7a3a32'), lin('#3d5a7a')]
def window(g, x, y, z, ny, shut=None, w=0.85, h=1.0):
    """вікно на стіні y=const (ny = ±1 — куди дивиться)"""
    box(g, (w, 0.1, h), (x, y + ny * 0.02, z), GLASS, jit=0, tex='flat'); box(g, (w + 0.2, 0.16, 0.1), (x, y + ny * 0.05, z - h / 2 - 0.04), P['lwood'])
    box(g, (0.07, 0.14, h), (x, y + ny * 0.05, z), P['lwood']); box(g, (w, 0.14, 0.07), (x, y + ny * 0.05, z), P['lwood'])
    if shut is not None:
        for sx in (-1, 1): box(g, (0.34, 0.08, h + 0.06), (x + sx * (w / 2 + 0.2), y + ny * 0.06, z), shut, tex='wood')
def house(g, L, W, H, wall, roof, rh=2.3, frame=True, plinth=True, chim=True, wtex=None, rtex='roof', floors=1, shut=None, door=True):
    z0 = 0.4 if plinth else 0.0; DW = P['dwood']
    if plinth: box(g, (L + 0.3, W + 0.3, 0.7), (0, 0, 0.1), P['dstone'], tex='stone')
    box(g, (L, W, H), (0, 0, z0 + H / 2), wall, jit=0.03, tex=wtex)
    if frame:
        for x in (-L / 2, L / 2):
            for y in (-W / 2, W / 2): beam(g, (x, y, z0), (x, y, z0 + H), 0.24, DW)
        zs = [z0 + 0.12, z0 + H - 0.12] + ([z0 + H / 2] if floors > 1 else [])
        for y in (-W / 2 - 0.03, W / 2 + 0.03):
            for z in zs: beam(g, (-L / 2, y, z), (L / 2, y, z), 0.18, DW)
            for x in (-L * 0.42, L * 0.42): beam(g, (x, y, z0), (x * 0.72, y, z0 + H / floors), 0.12, DW)
        for x in (-L / 2 - 0.03, L / 2 + 0.03):
            for z in zs: beam(g, (x, -W / 2, z), (x, W / 2, z), 0.18, DW)
            beam(g, (x, -W / 2, z0 + 0.2), (x, 0, z0 + H - 0.2), 0.12, DW); beam(g, (x, W / 2, z0 + 0.2), (x, 0, z0 + H - 0.2), 0.12, DW)
            beam(g, (x, 0, z0 + H), (x, 0, z0 + H + rh * 0.8), 0.12, DW)
    prism(g, W + 1.1, L + 1.0, rh, (0, 0, z0 + H - 0.06), roof, rot=(0, 0, math.pi / 2), ends=wall, tex=rtex)
    for sy in (-1, 1): beam(g, (-L / 2 - 0.5, sy * (W / 2 + 0.52), z0 + H - 0.04), (L / 2 + 0.5, sy * (W / 2 + 0.52), z0 + H - 0.04), 0.12, DW)   # карнизна дошка
    fl_h = H / floors
    if door:
        dx = -L * 0.2
        box(g, (1.05, 0.14, 2.0), (dx, -W / 2 - 0.03, z0 + 1.0), DW); box(g, (1.3, 0.2, 0.16), (dx, -W / 2 - 0.05, z0 + 2.06), P['lwood']); ico(g, 0.05, (dx + 0.36, -W / 2 - 0.13, z0 + 1.0), P['gold'], sub=0, tex='flat')
        box(g, (1.6, 0.9, 0.24), (dx, -W / 2 - 0.5, z0 - 0.1), P['stone'], tex='stone')
    for fl in range(floors):
        zc = z0 + fl * fl_h + min(1.5, fl_h * 0.56)
        xs = [L * 0.22] + ([-L * 0.2] if fl > 0 or not door else [])
        for x in xs: window(g, x, -W / 2, zc, -1, shut)
        for x in (-L * 0.22, L * 0.22): window(g, x, W / 2, zc, 1, shut)
    if chim:
        cz = z0 + H + rh * 0.45
        box(g, (0.75, 0.75, rh * 0.9 + 0.5), (L * 0.27, W * 0.16, cz), P['stone'], tex='stone'); box(g, (0.92, 0.92, 0.16), (L * 0.27, W * 0.16, cz + rh * 0.45 + 0.3), P['dstone'], tex='stone')
    return (L * 0.27, W * 0.16, z0 + H + rh * 0.9 + 0.5)
CHIM = {'L_cabin_g': (1.2, 0.6, 4.25), 'L_cabin_r': (1.2, 0.6, 4.25)}     # димарі (локальні координати) — звідки йде дим
@model('L_house_a', 'wall', 3.4)
def _(g): CHIM['L_house_a'] = house(g, 6.4, 4.8, 2.9, P['cream'], TILE_R, shut=SHUT[0])
@model('L_house_b', 'wall', 3.0)
def _(g): CHIM['L_house_b'] = house(g, 5.6, 4.4, 2.7, P['lstone'], P['hay'], rh=2.7, frame=False, wtex='stone', rtex='thatch', shut=SHUT[1])
@model('L_house_c', 'wall', 3.2)
def _(g): CHIM['L_house_c'] = house(g, 5.8, 4.6, 5.3, P['white'], TILE_D, rh=2.4, floors=2, shut=SHUT[2])
@model('L_barn', 'wall', 3.9)
def _(g):
    house(g, 7.6, 5.6, 3.5, P['wood'], lin('#5c4a3c'), rh=2.9, frame=False, plinth=False, chim=False, wtex='wood', rtex='wood', door=False)
    for sx in (-1, 1):                                                       # ворота на торці, навхрест оббиті дошкою
        box(g, (0.12, 1.5, 2.9), (3.84, sx * 0.78, 1.45), P['dwood'], tex='wood')
        beam(g, (3.92, sx * 0.1, 0.15), (3.92, sx * 1.45, 2.75), 0.1, P['lwood']); beam(g, (3.92, sx * 1.45, 0.15), (3.92, sx * 0.1, 2.75), 0.1, P['lwood'])
    box(g, (0.14, 3.3, 0.2), (3.86, 0, 3.0), P['lwood']); box(g, (0.12, 0.9, 0.9), (3.84, 0, 4.4), P['dwood'], tex='wood')
    for x in (-2.6, 0, 2.6): beam(g, (x, -2.83, 0), (x, -2.83, 3.5), 0.16, P['dwood']); beam(g, (x, 2.83, 0), (x, 2.83, 3.5), 0.16, P['dwood'])
@model('L_hall', 'wall', 4.6)
def _(g):
    CHIM['L_hall'] = house(g, 8.6, 5.8, 5.6, P['cream'], TILE_R, rh=2.8, floors=2, shut=SHUT[2])
    # вежа з годинником на розі
    box(g, (2.6, 2.6, 9.4), (-4.3, -1.9, 4.7), P['lstone'], tex='stone'); box(g, (2.9, 2.9, 0.3), (-4.3, -1.9, 9.45), P['dstone'], tex='stone')
    cyl(g, 2.1, 0.0, 3.0, (-4.3, -1.9, 9.6), TILE_D, n=4, phase=math.pi / 4, smooth=False, tex='roof'); beam(g, (-4.3, -1.9, 12.5), (-4.3, -1.9, 13.4), 0.06, P['dmetal'])
    cyl(g, 0.62, 0.62, 0.08, (-4.3, -3.24, 7.6), P['white'], n=14, rot=(math.pi / 2, 0, 0), smooth=False, tex='flat', jit=0)
    beam(g, (-4.3, -3.3, 7.6), (-4.3, -3.3, 8.05), 0.05, P['black'], tex='flat'); beam(g, (-4.3, -3.3, 7.6), (-4.02, -3.3, 7.6), 0.05, P['black'], tex='flat')
    for z in (3.2, 5.6): window(g, -4.3, -3.2, z, -1, None, w=0.7, h=1.1)
@model('L_searock', 'wall', 1.6)
def _(g):
    ico(g, 1.6, (0, 0, 0.3), P['dstone'], (1.2, 1.0, 1.25), sub=1, jitter=0.2); ico(g, 1.0, (1.5, 0.6, 0.0), P['stone'], (1, 1, 1.1), sub=1, jitter=0.2)
    ico(g, 0.7, (-1.3, -0.8, -0.1), P['dstone'], sub=1, jitter=0.2); ico(g, 0.9, (0, 0, 1.75), P['moss'], (1.1, 0.9, 0.35), sub=1, jitter=0.15)
@model('L_flowers_r')
def _(g):
    for k in range(8):
        a = RNG.random() * math.tau; r = RNG.random() * 0.85; x, y = r * math.cos(a), r * math.sin(a); h = 0.3 + RNG.random() * 0.2
        beam(g, (x, y, -0.05), (x, y, h), 0.014, P['dleaf'], jit=0, tex='flat'); ico(g, 0.05, (x, y, h + 0.02), P['red'] if k % 3 else P['yellow'], (1, 1, 0.55), sub=0, smooth=True, jit=0.06, tex='flat')
@model('L_flowers_w')
def _(g):
    for k in range(8):
        a = RNG.random() * math.tau; r = RNG.random() * 0.85; x, y = r * math.cos(a), r * math.sin(a); h = 0.28 + RNG.random() * 0.2
        beam(g, (x, y, -0.05), (x, y, h), 0.014, P['dleaf'], jit=0, tex='flat'); ico(g, 0.05, (x, y, h + 0.02), P['white'] if k % 3 else P['pink'], (1, 1, 0.55), sub=0, smooth=True, jit=0.04, tex='flat')
@model('L_flowers_p')
def _(g):
    for k in range(8):
        a = RNG.random() * math.tau; r = RNG.random() * 0.85; x, y = r * math.cos(a), r * math.sin(a); h = 0.3 + RNG.random() * 0.25
        beam(g, (x, y, -0.05), (x, y, h), 0.014, P['dleaf'], jit=0, tex='flat'); ico(g, 0.05, (x, y, h + 0.02), P['purple'] if k % 3 else P['sky'], (1, 1, 0.55), sub=0, smooth=True, jit=0.06, tex='flat')
@model('L_grass')
def _(g):
    for k in range(9):
        a = RNG.random() * math.tau; r = RNG.random() * 0.45; x, y = r * math.cos(a), r * math.sin(a); h = 0.35 + RNG.random() * 0.4
        tx = (RNG.random() - 0.5) * 0.5; ty = (RNG.random() - 0.5) * 0.5
        tri(g, (x - 0.07, y, -0.05), (x + 0.07, y, -0.05), (x + tx, y + ty, h), 0.03, mixc(P['leaf'], P['lleaf'], RNG.random()), jit=0.05)


# ── власні дерева: стовбур із корою + крона з карток-гілок (атлас листя), а не «кульки» ──
def trunk(g, h, r, col=None, lean=0.0, top=0.55):
    cyl(g, r * 1.25, r * top, h, (0, 0, -0.3), col or BARK, n=8, rot=(lean, 0, 0), tex='bark')
def limbs(g, z0, pts, t=0.16, col=None):
    for (x, y, z) in pts: beam(g, (0, 0, z0), (x, y, z), t, col or BARK, tex='bark')
def tree_round(g, cols, s=1.0):
    trunk(g, 3.6 * s, 0.26 * s); limbs(g, 2.9 * s, [(0.9 * s, 0.3 * s, 4.3 * s), (-0.8 * s, 0.5 * s, 4.2 * s), (0.1 * s, -0.9 * s, 4.1 * s)], 0.15 * s)
    crown(g, (0, 0, 4.2 * s), 2.0 * s, 17, cols)
def tree_tall(g, cols, s=1.0):
    trunk(g, 5.6 * s, 0.22 * s, top=0.4)
    crown(g, (0, 0, 4.0 * s), 1.55 * s, 10, cols, zs=1.0); crown(g, (0, 0, 5.9 * s), 1.3 * s, 9, cols, zs=1.15)
def tree_big(g, cols):
    trunk(g, 4.4, 0.42); limbs(g, 2.6, [(1.7, 0.4, 4.6), (-1.6, -0.5, 4.4), (0.3, 1.5, 4.9), (-0.2, -1.6, 4.7)], 0.26)
    crown(g, (0, 0, 5.4), 2.9, 26, cols)
def pine(g, h, n, col_a, col_b, snow=None):
    cyl(g, 0.26, 0.05, h * 0.98, (0, 0, -0.3), BARK, n=7, tex='bark')
    for k in range(n):
        t = k / (n - 1) if n > 1 else 0; z = h * (0.2 + 0.66 * t); r = (2.0 - 1.45 * t) * h / 6.5; m = 7 if t < 0.5 else 6; ph = RNG.random() * 3
        c = mixc(col_a, col_b, t)
        if snow: c = mixc(c, snow, 0.3 + 0.3 * t)
        for j in range(m):
            a = ph + j / m * math.tau; d = Vector((math.cos(a), math.sin(a), -0.5)).normalized()
            card(g, (0, 0, z), Vector((0, 0, z)) + d * r, r * 1.05, 1, c, cross=False, side=(-math.sin(a), math.cos(a), 0))
    c = mixc(col_b, snow, 0.55) if snow else col_b
    card(g, (0, 0, h * 0.72), (0, 0, h * 1.04), h * 0.2, 1, c)
BARK = lin('#75604a')
GREENS = [lin('#5a9634'), lin('#6aa63a'), lin('#77b040')]; DGREENS = [lin('#3f7d2c'), lin('#4a8a32'), lin('#57963a')]
@model('L_tree_a', 'tree', 1.0)
def _(g): tree_round(g, GREENS)
@model('L_tree_b', 'tree', 1.0)
def _(g): tree_round(g, DGREENS, 1.15)
@model('L_tree_c', 'tree', 0.9)
def _(g): tree_tall(g, GREENS)
@model('L_tree_d', 'tree', 0.9)
def _(g): tree_tall(g, [lin('#7fb646'), lin('#8fc24e'), lin('#9ccb58')], 0.9)
@model('L_tree_big', 'tree', 1.4)
def _(g): tree_big(g, DGREENS)
@model('L_tree_or', 'tree', 1.0)
def _(g): tree_round(g, [lin('#e0802c'), lin('#eb9a36'), lin('#d4652a')])
@model('L_tree_ye', 'tree', 0.9)
def _(g): tree_tall(g, [lin('#e6bb40'), lin('#e0a932'), lin('#d9c852')])
@model('L_tree_re', 'tree', 1.0)
def _(g): tree_round(g, [lin('#c8443a'), lin('#d65a38'), lin('#b23636')], 0.92)
@model('L_tree_pk', 'tree', 1.0)
def _(g): tree_round(g, [lin('#eea0be'), lin('#f4b8ce'), lin('#e68bb0')], 0.9)
@model('L_birch', 'tree', 0.7)
def _(g):
    cyl(g, 0.2, 0.09, 6.0, (0, 0, -0.3), lin('#e9e6dc'), n=8, tex='bark')
    cols = [lin('#8fc24e'), lin('#a3cf5a'), lin('#7fb646')]
    crown(g, (0, 0, 4.4), 1.35, 9, cols, zs=1.0, size=0.9); crown(g, (0, 0, 5.8), 1.0, 7, cols, zs=1.2, size=0.9)
@model('L_pine_a', 'tree', 0.9)
def _(g): pine(g, 7.4, 5, lin('#2f6a36'), lin('#3f8644'))
@model('L_pine_b', 'tree', 0.8)
def _(g): pine(g, 5.6, 4, lin('#2a6236'), lin('#3a7c40'))
@model('L_pine_c', 'tree', 1.0)
def _(g): pine(g, 9.2, 6, lin('#275c36'), lin('#3a8048'))
@model('L_pine_s', 'tree', 0.9)
def _(g): pine(g, 7.0, 5, lin('#2d6640'), lin('#3d7e4c'), snow=lin('#f3f5f8'))
@model('L_palm', 'tree', 0.6)
def _(g):
    pts = [(0, 0, -0.3), (0.25, 0, 1.3), (0.7, 0, 2.8), (1.3, 0, 4.2), (2.0, 0, 5.4)]
    for i in range(4): beam(g, pts[i], pts[i + 1], 0.34 - i * 0.04, mixc(lin('#7a6248'), lin('#9a8060'), i / 4), tex='bark')
    top = Vector(pts[-1])
    for k in range(10):
        a = k / 10 * math.tau + 0.2; up = 0.55 if k % 2 == 0 else 0.15; d = Vector((math.cos(a), math.sin(a), up)).normalized()
        card(g, top, top + d * 3.3, 1.5, 2, mixc(lin('#5a9634'), lin('#7fb646'), RNG.random()), cross=False, segs=3, droop=0.42 if k % 2 == 0 else 0.3, side=(-math.sin(a), math.cos(a), 0))
    for (x, y) in ((0.2, 0.15), (-0.15, 0.2), (0.05, -0.25)): ico(g, 0.18, (top.x + x, top.y + y, top.z - 0.25), P['dwood'], sub=0, tex='bark')
@model('L_fern')
def _(g):
    for k in range(6):
        a = k / 6 * math.tau + RNG.random() * 0.5; d = Vector((math.cos(a), math.sin(a), 0.85 + RNG.random() * 0.4)).normalized(); L = 1.15 + RNG.random() * 0.35
        card(g, (0, 0, -0.05), Vector((0, 0, -0.05)) + d * L, L * 1.0, 3, mixc(lin('#5a9634'), lin('#77b040'), RNG.random()), cross=False, segs=2, droop=0.35, side=(-math.sin(a), math.cos(a), 0))
@model('L_dead', 'tree', 0.5)
def _(g):
    D = lin('#74685c')                                                      # сухе вибілене дерево
    beam(g, (0, 0, -0.3), (0.2, 0.1, 3.4), 0.34, D, tex='bark'); beam(g, (0.12, 0.05, 2.0), (1.4, 0.3, 3.6), 0.18, D, tex='bark'); beam(g, (0.14, 0.06, 2.6), (-1.1, -0.4, 4.2), 0.16, D, tex='bark')
    beam(g, (0.2, 0.1, 3.3), (0.5, -0.6, 4.8), 0.14, D, tex='bark'); beam(g, (1.0, 0.24, 3.1), (1.5, 1.0, 4.1), 0.1, D, tex='bark')
@model('L_cactus', 'tree', 0.5)
def _(g):
    c = lin('#4c8a50'); c2 = lin('#5a9a58')
    def limb(p, r, hgt, col):                                              # стовбур-циліндр із заокругленою верхівкою
        cyl(g, r, r * 0.92, hgt, p, col, n=10, tex='flat', jit=0.03); ico(g, r * 0.93, (p[0], p[1], p[2] + hgt), col, (1, 1, 0.8), sub=1, smooth=True, tex='flat', jit=0.03)
    limb((0, 0, -0.2), 0.4, 2.7, c)
    for (sx, z0, L, hgt, r) in ((1, 1.0, 0.82, 1.0, 0.25), (-1, 1.5, 0.7, 0.8, 0.22)):
        cyl(g, r, r, L, (0, 0, z0), c2, n=8, rot=(0, sx * math.pi / 2, 0), tex='flat', jit=0.03); ico(g, r * 1.02, (sx * L, 0, z0), c2, sub=1, smooth=True, tex='flat', jit=0.03)
        limb((sx * L, 0, z0), r, hgt, c2)
    ico(g, 0.1, (0.82, 0, 2.2), P['pink'], sub=0, tex='flat'); ico(g, 0.09, (0.1, 0.1, 2.85), P['yellow'], sub=0, tex='flat')
del MODELS['L_cactus']                                                  # кактуси прибрано з острова (не в стилі)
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

# ── власні ящики, бочка й стара вежа (додані в кінець і з відновленням RNG, щоб решта моделей не змінилась) ──
_rs = RNG.getstate()
CR_B = lin('#8c6d4a'); CR_F = lin('#6b5237'); CR_L = lin('#9a7b55')
def crate_at(g, s, M):
    """дерев'яний ящик з ребром s; M — матриця (основа в z=0)"""
    k = s / 0.78
    box(g, (0.72 * k, 0.72 * k, 0.75 * k), (0, 0, 0.375 * k), CR_B, M=M, tex='wood')
    for sx in (-1, 1):
        for sy in (-1, 1): box(g, (0.08 * k, 0.08 * k, 0.78 * k), (sx * 0.35 * k, sy * 0.35 * k, 0.39 * k), CR_F, M=M, tex='wood')
    for i in range(4):
        R = M @ TR(rot=(0, 0, i * math.pi / 2)); y = -0.365 * k
        for z in (0.05, 0.725): box(g, (0.62 * k, 0.04 * k, 0.09 * k), (0, y, z * k), CR_F, M=R, tex='wood')
        beam(g, (-0.3 * k, y, 0.1 * k), (0.3 * k, y, 0.68 * k), 0.045 * k, CR_F, M=R, tex='wood')
    for i in range(4): box(g, (0.185 * k, 0.78 * k, 0.03 * k), ((-0.2925 + i * 0.195) * k, 0, 0.775 * k), CR_L, M=M, tex='wood')
@model('L_crate', 'low', 0.4)
def _(g): crate_at(g, 0.78, TR())
@model('L_crates_a', 'low', 0.44)
def _(g):
    crate_at(g, 0.5, TR((-0.23, 0.02, 0), (0, 0, 0.12))); crate_at(g, 0.42, TR((0.27, -0.06, 0), (0, 0, -0.35)))
@model('L_crates_b', 'low', 0.48)
def _(g):
    crate_at(g, 0.5, TR((-0.24, 0.1, 0), (0, 0, 0.1))); crate_at(g, 0.48, TR((0.26, -0.12, 0), (0, 0, -0.2))); crate_at(g, 0.44, TR((-0.02, 0.0, 0.5), (0, 0, 0.6)))
@model('L_barrel', 'low', 0.4)
def _(g):
    body = lin('#74473a'); rib = lin('#57352c'); n = 12
    prof = [(0.37, 0.0), (0.39, 0.03), (0.37, 0.06), (0.37, 0.33), (0.39, 0.36), (0.37, 0.39), (0.37, 0.63), (0.39, 0.66), (0.37, 0.69), (0.37, 0.96), (0.39, 0.99), (0.37, 1.0)]
    rings = [[(r * math.cos(k / n * math.tau), r * math.sin(k / n * math.tau), z) for k in range(n)] for (r, z) in prof]
    loft(g, rings, lambda i, k: rib if i in (0, 1, 3, 4, 6, 7, 9, 10) else body, smooth=True, tex='metal')
    cyl(g, 0.045, 0.045, 0.025, (0.2, 0.08, 1.0), P['dmetal'], n=6, tex='metal')
@model('L_keep', 'wall', 1.83)
def _(g):
    n = 10; ph = -0.6 * math.pi; ca = math.cos(math.pi / n)
    cyl(g, 1.95, 1.85, 0.45, (0, 0, -0.3), P['dstone'], n=n, smooth=False, phase=ph)
    cyl(g, 1.7, 1.45, 5.9, (0, 0, 0.15), P['stone'], n=n, smooth=False, phase=ph)
    cyl(g, 1.45, 1.72, 0.35, (0, 0, 5.75), P['dstone'], n=n, smooth=False, phase=ph)       # консоль під парапетом
    cyl(g, 1.72, 1.72, 0.45, (0, 0, 6.1), P['stone'], n=n, smooth=False, phase=ph, top=P['dstone'])
    for k in range(0, n, 2):                                                               # зубці
        a = ph + (k + 0.5) / n * math.tau; r = 1.72 * ca - 0.17
        box(g, (0.75, 0.34, 0.5), (r * math.cos(a), r * math.sin(a), 6.8), P['stone'], rot=(0, 0, a + math.pi / 2))
    rz = lambda z: (1.7 - 0.25 * (z - 0.15) / 5.9) * ca
    box(g, (0.85, 0.12, 1.55), (0, -rz(0.9), 0.9), P['dwood']); box(g, (1.1, 0.2, 0.2), (0, -rz(1.78), 1.78), P['lstone'])
    for (k, z) in ((2, 3.0), (7, 3.4), (4, 4.6), (9, 4.8)):                                # бійниці
        a = ph + (k + 0.5) / n * math.tau; r = rz(z)
        box(g, (0.18, 0.05, 0.7), (r * math.cos(a), r * math.sin(a), z), P['black'], rot=(0, 0, a + math.pi / 2), jit=0, tex='flat')
@model('L_bridge', 'none', 0.2)
def _(g):
    # дерев'яний міст на палях: уздовж x, довжина 13.05 м, ширина 4.1 м, верх настилу на z = 1.52 (як у старого моста набору ×4.065)
    L = 13.05; n = 43; st = L / n
    for i in range(n):
        box(g, (st - 0.02, 4.0, 0.1), (-L / 2 + st * (i + 0.5), 0, 1.47), mixc(CR_B, CR_L, RNG.random() * 0.8), rot=(0, 0, (RNG.random() - 0.5) * 0.02), tex='wood')
    for y in (-1.5, 0.0, 1.5): beam(g, (-6.4, y, 1.31), (6.4, y, 1.31), 0.22, CR_F, tex='wood')
    for x in (-4.2, 0.0, 4.2):
        for y in (-1.75, 1.75): cyl(g, 0.17, 0.15, 4.2, (x, y, -2.6), P['dwood'], n=7, top=P['lwood'])
        beam(g, (x, -1.95, 1.12), (x, 1.95, 1.12), 0.18, CR_F, tex='wood')
    for y in (-1.9, 1.9): beam(g, (-6.45, y, 1.59), (6.45, y, 1.59), 0.14, CR_F, tex='wood')        # низький бортик (не поручні — по мосту ходять)
    for sx in (-1, 1): box(g, (0.52, 4.0, 0.08), (sx * (L / 2 + 0.23), 0, 1.415), CR_B, rot=(0, sx * 0.24, 0), tex='wood')   # з'їзди на берег
RNG.setstate(_rs)

# ── сцена: матеріал, колекція набору ──
MAT = mat_of('flat')
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
SC = bpy.context.scene; SC.name = 'BR_Island3'
KIT3 = bpy.data.collections.new('BR_Kit3'); SC.collection.children.link(KIT3)
for name, (g, kind, foot) in MODELS.items(): g.obj('K_' + name, KIT3)
print('MODELS', len(MODELS), 'tris', {n: sum(len(f) - 2 for f in g.f) for n, (g, _, _) in MODELS.items()})

exec(compile(open(os.path.join(ROOT, 'blender', 'br_island3_place.py'), encoding='utf-8').read(), 'br_island3_place.py', 'exec'))
