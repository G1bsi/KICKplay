# Батл Рояль, велика карта: ВЛАСНІ каміння, скеля, пеньок і цистерна (замість сканів Poly Haven R_* з island_kitph.glb і T_watertank з island_kit.glb).
# Назви й габарити ті самі, що в старих, — bigmap.json не міняється.
# Запуск: E:\Blender\blender.exe -b --factory-startup --python blender/br_nature.py   → public/models/br/bigmap_nature.glb
import bpy, bmesh, os, math, random
from mathutils import Vector, Matrix, noise
ROOT = r'D:\KICKplay-main'
_o = open(os.path.join(ROOT, 'blender', 'br_bigmap_own.py'), encoding='utf-8').read()
exec(compile(_o[:_o.index("# ══ П'ЯТИПОВЕРХІВКА")], 'own_head', 'exec'))      # Geo, cyl, beam, own, C, TEXT…
OWN.clear(); TEXT['rock'] = 2.2
C.update({k: lin(v) for k, v in dict(gran='#a0917e', gran2='#8b8278', grey='#8f8c86', grey2='#75726d', pale='#aaa59b', dark='#66645f', warm='#9a8a76', barkc='#6b5844', cut='#b09a78', cut2='#8f7957', tank='#a9adb0', tankd='#6c6a62', leg='#5d6164').items()})

def sm3(f): return 1.0 - max(0.0, min(1.0, (f - 0.72) / 0.22))     # пласт: рівна стінка, зверху коротка полиця
def rock(g, size, tris, seed, col, col2, cuts=9, rough=0.16, strata=0.0, sink=0.12, tex='rock'):
    """брила: куля → грубий шум → сколи площинами → дрібний шум → спрощення до tris; низ трохи під землею"""
    R = random.Random(seed); off = Vector((seed * 3.7, seed * 1.3, seed * 0.7)); bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=5 if strata else 4, radius=1.0)
    P = []
    for _ in range(cuts):
        n = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-0.35, 1))).normalized(); P.append((n, R.uniform(0.60, 0.86)))
    for v in bm.verts:
        p = v.co.copy(); d = p.normalized()
        if strata: m = max(abs(d.x), abs(d.y), abs(d.z)); p = d / (m ** 0.75)                 # ближче до коробки — стіна скелі
        p *= 1 + 0.30 * noise.noise(d * 1.2 + off)
        for n, h in P:
            k = p.dot(n) - h
            if k > 0: p -= n * k * 0.94
        if strata:                                                                              # пласти: уступи по висоті з нерівним краєм
            t = p.z * 2.3 + 0.55 * noise.noise(Vector((p.x * 1.3, p.y * 1.3, 2.0)) + off); f = t - math.floor(t); s = strata * (0.45 * sm3(f) - 0.2 + 0.9 * noise.noise(Vector((math.floor(t) * 3.1, d.x * 1.5, d.y * 1.5)) + off))
            p.x *= 1 + s; p.y *= 1 + s
        p.z = max(p.z, -0.42)
        p += d * (rough * 0.45 if strata else rough) * (noise.noise(p * 2.6 + off) * 0.6 + abs(noise.noise(p * 5.5 + off)) * 0.5 - 0.1)
        v.co = p
    me = bpy.data.meshes.new('tmp'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('tmp', me); bpy.context.scene.collection.objects.link(o)
    md = o.modifiers.new('d', 'DECIMATE'); md.ratio = tris / len(me.polygons); dg = bpy.context.evaluated_depsgraph_get(); m2 = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    V = [v.co.copy() for v in m2.vertices]; F = [tuple(p.vertices) for p in m2.polygons]; bpy.data.objects.remove(o)
    mn = [min(v[i] for v in V) for i in range(3)]; mx = [max(v[i] for v in V) for i in range(3)]; w, d, h = size
    V = [((v.x - (mn[0] + mx[0]) / 2) / (mx[0] - mn[0]) * w, (v.y - (mn[1] + mx[1]) / 2) / (mx[1] - mn[1]) * d, (v.z - mn[2]) / (mx[2] - mn[2]) * (h + sink) - sink) for v in V]
    cols = []
    for f in F:
        c = sum((Vector(V[i]) for i in f), Vector()) / len(f); cols.append(mixc(col, col2, max(0.0, min(1.0, 0.5 + 1.3 * noise.noise(c * (1.6 / max(0.6, w * 0.4)) + off)))))
    K = {}                                                                                      # колір — по грані, тому додаємо групами близьких тонів
    for f, c in zip(F, cols): K.setdefault(tuple(round(x, 2) for x in c), []).append(f)
    g.add(V, F, mixc(col, col2, 0.5), None, smooth=True, jit=0.0, tex=tex); g.c[-len(F):] = cols

@own('R_boulder1', rk=0.5)
def _(g): rock(g, (2.38, 3.4, 1.9), 420, 11, C['grey'], C['grey2'], cuts=12, rough=0.26)
@own('R_boulder2', rk=0.5)
def _(g): rock(g, (3.0, 2.98, 2.25), 360, 23, C['gran'], C['gran2'], cuts=7, rough=0.10)
@own('R_cliff1', rk=0.6)
def _(g): rock(g, (6.5, 4.98, 5.94), 760, 31, C['pale'], C['grey'], cuts=6, rough=0.16, strata=0.30, sink=0.4)
@own('R_rock1', rk=0.35)
def _(g): rock(g, (0.98, 1.9, 0.84), 170, 47, C['warm'], C['grey2'], cuts=10, rough=0.10)
@own('R_rock2', rk=0.3)
def _(g): rock(g, (0.76, 1.5, 0.34), 130, 53, C['grey'], C['dark'], cuts=9, rough=0.12, sink=0.08)
@own('R_stone1', rk=0.3)
def _(g): rock(g, (1.0, 0.6, 0.49), 110, 61, C['pale'], C['grey'], cuts=8, rough=0.10, sink=0.08)

@own('R_stump1', rk=0.4)
def _(g):
    n = 20; R = random.Random(5); ph = [R.random() * 6.28 for _ in range(4)]
    def ring(z, r, root): return [((r + root * max(0.0, math.cos(5 * a / 2 + ph[0]) ** 2 * (0.6 + 0.4 * math.sin(a * 2 + ph[1])))) * math.cos(a), (r + root * max(0.0, math.cos(5 * a / 2 + ph[0]) ** 2 * (0.6 + 0.4 * math.sin(a * 2 + ph[1])))) * math.sin(a), z + (0.05 * math.sin(a + 1) if z > 0.3 else 0)) for a in [2 * math.pi * k / n for k in range(n)]]
    rs = [ring(-0.12, 0.42, 0.34), ring(0.05, 0.36, 0.24), ring(0.18, 0.31, 0.08), ring(0.42, 0.285, 0.02)]
    V = [p for r in rs for p in r]; T = TEXT['bark']
    F = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(3) for k in range(n)]
    U = [[(k / n * 2.4 / T, V[f[0]][2] / T), ((k + 1) / n * 2.4 / T, V[f[1]][2] / T), ((k + 1) / n * 2.4 / T, V[f[2]][2] / T), (k / n * 2.4 / T, V[f[3]][2] / T)] for f, k in zip(F, [k for i in range(3) for k in range(n)])]
    g.add(V, F, C['barkc'], None, smooth=True, jit=0.06, tex='bark', uvs=U)
    top = rs[3]; c = (0.0, 0.0, 0.43)                                                           # зріз із річними кільцями
    prev = top
    for q, (s, col) in enumerate(((0.90, 'barkc'), (0.62, 'cut'), (0.55, 'cut2'), (0.32, 'cut'), (0.25, 'cut2'))):
        cur = [(p[0] * s, p[1] * s, p[2] + 0.004) for p in top]; V = prev + cur; g.add(V, [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)], C[col], None, jit=0.04, tex='flat'); prev = cur
    g.add(prev + [c], [(k, (k + 1) % n, n) for k in range(n)], C['cut'], None, jit=0.04, tex='flat')

@own('T_watertank', rk=0.2)
def _(g):
    for x in (-0.7, 0.7):
        for y in (-0.62, 0.62): beam(g, (x * 1.08, y * 1.08, -0.2), (x, y, 1.32), 0.08, C['leg'], tex='metal')
    for a, b in (((-0.75, -0.66), (0.75, -0.66)), ((-0.75, 0.66), (0.75, 0.66)), ((-0.75, -0.66), (-0.75, 0.66)), ((0.75, -0.66), (0.75, 0.66))):
        beam(g, (*a, 0.1), (*b, 1.25), 0.04, C['leg'], tex='metal'); beam(g, (*b, 0.1), (*a, 1.25), 0.04, C['leg'], tex='metal')
    box(g, (1.62, 1.5, 0.09), (0, 0, 1.34), C['leg'], tex='metal')
    for r, h, z, c in ((0.76, 0.62, 1.38, 'tank'), (0.745, 0.42, 2.0, 'tankd'), (0.76, 0.86, 2.42, 'tank')): cyl(g, r, r, h, (0, 0, z), C[c], n=18, tex='metal')
    for z in (1.98, 2.40, 3.24): cyl(g, 0.785, 0.785, 0.05, (0, 0, z), C['leg'], n=18, tex='metal')
    cyl(g, 0.76, 0.14, 0.22, (0, 0, 3.28), C['tank'], n=18, tex='metal')
    cyl(g, 0.10, 0.10, 1.95, (0.28, -0.98, -0.1), C['tank'], n=10, tex='metal'); beam(g, (0.28, -0.98, 1.78), (0.28, -0.6, 1.78), 0.17, C['tank'], tex='metal')
    for k in range(8): beam(g, (-0.15, 0.84, 1.45 + k * 0.24), (0.15, 0.84, 1.45 + k * 0.24), 0.03, C['leg'], tex='metal')      # драбинка
    for x in (-0.15, 0.15): beam(g, (x, 0.84, 0.0), (x, 0.84, 3.3), 0.035, C['leg'], tex='metal')

_f = _o[_o.index('# ── затінення й патина'):_o.index('OBJ = [finish')]
exec(compile(_f, 'own_finish', 'exec'))
def tone(o, kw):
    """камінь: світліший верх, темніші западини й земля біля низу, трохи лишайнику"""
    me = o.data; lay = me.color_attributes['Col']; names = [m.name[3:] for m in me.materials]; H = max(v.co.z for v in me.vertices); li = lin('#8c9060')
    for p in me.polygons:
        if names[p.material_index] != 'rock': continue
        for l in p.loop_indices:
            v = me.vertices[me.loops[l].vertex_index]; c = lay.data[l].color; z = v.co.z / H; k = (0.72 + 0.28 * sm(0.0, 0.45, z)) * (0.90 + 0.16 * max(0.0, v.normal.z))
            q = sm(0.12, 0.42, noise.noise(v.co * 1.1 + Vector((3, 8, 1)))) * max(0.0, v.normal.z) * 0.45; c = mixc((c[0], c[1], c[2]), li, q); lay.data[l].color = (c[0] * k, c[1] * k, c[2] * k, 1)
OBJ = []
for n, (g, kw) in OWN.items():
    o = finish(n, g, dict(dirt=0.0)); tone(o, kw); OBJ.append(o)
bpy.context.view_layer.update()
for o in OBJ:
    b = [Vector(v) for v in o.bound_box]; print('OWN', o.name, 'tris', sum(len(p.vertices) - 2 for p in o.data.polygons), [round(min(v[i] for v in b), 2) for i in range(3)], [round(max(v[i] for v in b), 2) for i in range(3)], [m.name[3:] for m in o.data.materials])
for o in SC.objects: o.select_set(o in OBJ)
bpy.context.view_layer.objects.active = OBJ[0]; F_ = os.path.join(OUT, 'bigmap_nature.glb')
bpy.ops.export_scene.gltf(filepath=F_, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
print('GLB', os.path.getsize(F_))
