# Шарики 2.0 — карта «Спиральные башни» (АВТОРСЬКА карта стрімера, ескіз E:\map\map2_generator.py).
# Запуск: E:\Blender\blender.exe -b --factory-startup --python blender/mb2_towers.py
# Маршрут ескізу тією ж «черепахою» (масштаб ×4, кулька Ø1): контейнер → вирва-тарілка зі скляним бортиком і
# довгою горловиною → дві звивисті гілки → поле червоних кілочків → три доріжки (бокові — зигзаг і петля) →
# червона планка → дві спіральні вежі по 3 витки → велике поле кілочків → три вузькі доріжки → планка →
# розвилка-«ручка» → квадратний фініш зі світними жовтими краями.
# Розвилки — окремі шляхи (paths) у JSON: ядро mb2-core.js переводить кульку в доріжку навпроти неї.
# Пише public/marbles2/maps/towers.glb (показ) і towers.json (фізика). Координати в JSON — як у three.js: (x, z, −y).
# v2 (грудень 2026): візуал зібрано з нуля — рівний жолоб-напівтруба однакової товщини, перламутрова кромка,
# лакований низ, скляні спіралі, опори в хмари. Маршрут і фізика — як у v1 (JSON ідентичний). v1 — blender/mb2_towers_v1.py
import bpy, bmesh, math, json, os
from mathutils import Vector, Matrix
ROOT = r'D:\KICKplay-main'
OUT = os.path.join(ROOT, 'public', 'marbles2', 'maps'); os.makedirs(OUT, exist_ok=True)
DS = 0.5
S = 4.0          # масштаб ескізу
KZ = 0.85        # ухили ескізу трохи пологіші (на віражах кульки інакше перелітають борт)
STEP = 0.5
DIV = 0.36       # півтовщини перегородки між доріжками (= товщина борту: стінки сусідніх доріжок щільно стуляються)

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
col = bpy.data.collections.get('MB2') or bpy.data.collections.new('MB2')
if col.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(col)

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)
def mat(name, hexc, rough=0.4, metal=0.0, emit=None, estr=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = lin(hexc); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit:
        k = 'Emission Color' if 'Emission Color' in b.inputs else 'Emission'
        b.inputs[k].default_value = lin(emit); b.inputs['Emission Strength'].default_value = estr
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        for a, v in (('blend_method', 'BLEND'), ('surface_render_method', 'BLENDED')):
            try: setattr(m, a, v)
            except Exception: pass
    return m
M = dict(
    red=mat('TW_Red', '#e3172a', 0.3, 0.0, emit='#e3172a', estr=0.6),
    yellow=mat('TW_Yellow', '#ffd21f', 0.3, 0.0, emit='#ffd21f', estr=6.0),
    rim=mat('TW_Rim', '#dff1ff', 0.3, 0.0, emit='#bfe4ff', estr=3.0),
    gate=mat('TW_Gate', '#3f62aa', 0.3, 0.1),
    # v2: матеріали траси — текстури малює гра (mb2.js), тут лише кольори для превʼю в Blender
    inner=mat('TS_Inner', '#eef4ff', 0.3, 0.0),
    lip=mat('TS_Lip', '#ffffff', 0.25, 0.0),
    outer=mat('TS_Outer', '#1d2b63', 0.3, 0.2),
    glass=mat('TS_Glass', '#dff0ff', 0.05, 0.0, alpha=0.18),
    glip=mat('TS_GlassLip', '#dff1ff', 0.3, 0.0, emit='#bfe4ff', estr=3.0),
    gold=mat('TS_Gold', '#e8b94a', 0.25, 1.0),
    column=mat('TS_Column', '#f2f5fb', 0.35, 0.0),
    pylon=mat('TS_Pylon', '#e9eef8', 0.35, 0.0),
    bowl=mat('TS_Bowl', '#f3f7ff', 0.3, 0.0),
    finish=mat('TS_Finish', '#ffffff', 0.4, 0.0),
)
ML = list(M.values()); MI = {m.name: i for i, m in enumerate(ML)}
def put(name, bm):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in ML: me.materials.append(m)
    o = bpy.data.objects.new(name, me); col.objects.link(o); return o
def C(v): return [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]
def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

# ── черепаха ескізу (x, y — план, z — угору); W — ПІВширина жолоба ──
class Tur:
    def __init__(s, p, h, W):
        s.p = Vector(p); s.h = h; s.W = W; s.pts = [(s.p.copy(), W)]; s.bulbs = []
    def d(s): return Vector((math.cos(s.h), math.sin(s.h), 0))
    def l(s): return Vector((-math.sin(s.h), math.cos(s.h), 0))
    def add(s, p, W=None): s.pts.append((p.copy(), s.W if W is None else W))
def dz_(dz, abs_=False): return dz * S * (1 if abs_ else KZ)
def fwd(T, L, dz=0.0):
    L *= S; dz = dz_(dz); n = max(2, math.ceil(L / STEP)); p0 = T.p.copy(); d = T.d()
    for i in range(1, n + 1): t = i / n; T.add(p0 + d * L * t + Vector((0, 0, dz * t)))
    T.p = p0 + d * L + Vector((0, 0, dz)); return T
def turn(T, R, ang, dz=0.0, abs_=False):
    R *= S; dz = dz_(dz, abs_); s = 1 if ang > 0 else -1; th = math.radians(abs(ang)); l = T.l()
    c = T.p + l * R * s; a0 = math.atan2(T.p.y - c.y, T.p.x - c.x); n = max(3, math.ceil(R * th / STEP)); z0 = T.p.z
    for i in range(1, n + 1):
        t = i / n; a = a0 + s * th * t; T.add(Vector((c.x + R * math.cos(a), c.y + R * math.sin(a), z0 + dz * t)))
    a = a0 + s * th; T.p = Vector((c.x + R * math.cos(a), c.y + R * math.sin(a), z0 + dz)); T.h += s * th; return T
def wiggle(T, L, amp, waves, dz=0.0):
    L *= S; amp *= S; dz = dz_(dz); n = max(4, math.ceil(L / STEP)); p0 = T.p.copy(); d = T.d(); l = T.l()
    for i in range(1, n + 1):
        t = i / n; T.add(p0 + d * L * t + l * amp * math.sin(2 * math.pi * waves * t) + Vector((0, 0, dz * t)))
    T.p = p0 + d * L + Vector((0, 0, dz)); return T
def bulb(T, L, Wmax, dz, kind):
    L *= S; dz = dz_(dz); n = max(4, math.ceil(L / STEP)); p0 = T.p.copy(); d = T.d(); W0 = T.W; i0 = len(T.pts) - 1
    for i in range(1, n + 1):
        t = i / n; T.add(p0 + d * L * t + Vector((0, 0, dz * t)), W0 + (Wmax - W0) * math.sin(math.pi * t))
    T.bulbs.append(dict(i0=i0, i1=len(T.pts) - 1, kind=kind, Wmax=Wmax))
    T.p = p0 + d * L + Vector((0, 0, dz)); return T
def ramp(T, L, W1, dz=0.0):
    L *= S; dz = dz_(dz); n = max(2, math.ceil(L / STEP)); p0 = T.p.copy(); d = T.d(); W0 = T.W
    for i in range(1, n + 1): t = i / n; T.add(p0 + d * L * t + Vector((0, 0, dz * t)), W0 + (W1 - W0) * smooth(0, 1, t))
    T.p = p0 + d * L + Vector((0, 0, dz)); T.W = W1; return T

# ── шляхи траси ──
PATHS = []      # dict(id, stage, pts=[(Vector, W)], H, next=[], maxRoll, rollK, bulbs)
NOSES = []      # носи/хвости перегородок між доріжками
STAGES = []
def path(id_, stage, T, H=2.5, maxRoll=0.44, rollK=9.0):
    P = dict(id=id_, stage=stage, pts=T.pts, H=H, next=[], maxRoll=maxRoll, rollK=rollK, bulbs=T.bulbs)
    PATHS.append(P)
    if stage not in STAGES: STAGES.append(stage)
    return P
def slope_end(T):
    a, b = T.pts[-2][0], T.pts[-1][0]; h = (b - a); hl = Vector((h.x, h.y)).length or 1
    return h.z / hl
def group(T, lanes, steps, W, H, **kw):
    """розвилка на 2/3 доріжки (знаки +1 ліва, −1 права, 0 — пряма середня); старт і фініш — поруч"""
    n = len(lanes); gap = 2 * W + 2 * DIV
    off = (lambda s: s * gap / 2) if n == 2 else (lambda s: s * gap)
    l = T.l(); d = T.d(); k = slope_end(T); side = []
    divs = [0.0] if n == 2 else [gap / 2, -gap / 2]
    for o_ in divs: NOSES.append(dict(p=T.p + l * o_, d=-d, H=H))   # заокруглений ніс перегородки — проти течії
    for s in lanes:
        if s == 0: continue
        b = Tur(T.p + l * off(s), T.h, W)
        # початок трохи позаду кінця попереднього шляху (кулька переходить, коли проходить його край)
        b.pts = [(b.p - d * 0.6 + Vector((0, 0, -k * 0.6 - 0.02)), W), (b.p.copy(), W)]
        fwd(b, 1.5, -0.15); steps(b, s); fwd(b, 2.5, -0.35); side.append((s, b))
    E = sum((b.p for _, b in side), Vector()) / len(side)
    for s, b in side:   # кінці зводимо поруч уздовж осі групи (поправка на останніх 45% довжини)
        tgt = E + l * off(s); dl = tgt - b.p
        cum = [0.0]
        for i in range(1, len(b.pts)): cum.append(cum[-1] + Vector(((b.pts[i][0] - b.pts[i - 1][0]).x, (b.pts[i][0] - b.pts[i - 1][0]).y)).length)
        Lb = cum[-1] or 1
        b.pts = [(p + dl * smooth(0.55, 1, cum[i] / Lb), w) for i, (p, w) in enumerate(b.pts)]
        b.p = tgt; b.h = T.h
    out = [(s, b) for s, b in side]
    if 0 in lanes:   # середня — пряма
        c = Tur(T.p, T.h, W); c.pts = [(T.p - d * 0.6 + Vector((0, 0, -k * 0.6 - 0.02)), W), (T.p.copy(), W)]
        L = Vector((E.x - T.p.x, E.y - T.p.y)).length; nn = max(2, math.ceil(L / STEP))
        for i in range(1, nn + 1): t = i / nn; c.add(T.p.lerp(E, t))
        c.p = E.copy(); out.insert(1, (0, c))
    Wg = n * W + (n - 1) * DIV
    for o_ in divs: NOSES.append(dict(p=E + l * o_, d=d, H=H))       # і заокруглений хвіст на злитті
    nx = Tur(E, T.h, Wg); kk = slope_end(side[0][1])
    nx.pts = [(E - d * 0.6 + Vector((0, 0, -kk * 0.6 - 0.02)), Wg), (E.copy(), Wg)]
    return out, nx, Wg

MAIN = 3.6       # півширина основного жолоба (7.2 м)
# ── вирва-тарілка (як в ескізі: широка, увігнута, зі скляним бортиком) і горловина ──
FC = Vector((0, 0, 166.0))                    # низ горловини
FUN = [(3.0, 0.0), (3.0, 8.0), (6.5, 11.6), (10.5, 14.4), (14.5, 16.6), (18.5, 18.4), (22.0, 19.8), (22.0, 23.0)]
EXIT_Y = FC.z - 0.3
# горловина: під виходом жолоб 9 м завширшки з високими бортами (кульки падають згори)
# початок подовжено назад на 3.2 м і закруглено (див. «закруглений початок» нижче); далі траса там само, де й була
T = Tur((FC.x - 7.4, FC.y, FC.z - 2.6), 0.0, 4.5)
fwd(T, 3.0, -0.35); ramp(T, 2.5, 2 * 3.4 + DIV, -0.6)
neck = path('neck', 'neck', T, H=4.2)

arms, T, Wg = group(T, [1, -1], lambda b, s: (turn(b, 3, 65 * s, -0.6), fwd(b, 3.5, -0.9), turn(b, 3, -65 * s, -0.6),
                                             wiggle(b, 8, 0.9 * s, 1, -1.2),
                                             turn(b, 3, -65 * s, -0.6), fwd(b, 3.5, -0.9), turn(b, 3, 65 * s, -0.6)), 3.4, 2.4)
armP = [path('arms%d' % i, 'arms', b, H=2.8, maxRoll=0.12) for i, (s, b) in enumerate(arms)]

ZW = 2.3
ramp(T, 3, MAIN, -0.6); fwd(T, 1.5, -0.4); bulb(T, 5, 7.4, -0.6, 'pegs'); fwd(T, 1.5, -0.4); ramp(T, 2.5, 3 * ZW + 2 * DIV, -0.4)
field1 = path('field1', 'field1', T, H=2.9)

def zig(b, s):
    turn(b, 2.5, 45 * s, -0.3); fwd(b, 2, -0.4); turn(b, 2.5, -45 * s, -0.3)
    wiggle(b, 8, 0.25, 2, -1.0)   # хвилі м'якші: туга хвиля заломлювала стінки вузької доріжки
    turn(b, 2.0, 360 * s, -1.5, True)
    fwd(b, 2, -0.3)
    turn(b, 2.5, -45 * s, -0.3); fwd(b, 2, -0.4); turn(b, 2.5, 45 * s, -0.3)
zigs, T, Wg = group(T, [1, 0, -1], zig, ZW, 2.6)
zigP = [path('zig%d' % i, 'zig', b, H=2.8, maxRoll=0.12, rollK=9) for i, (s, b) in enumerate(zigs)]

HW = 2.8
ramp(T, 3, MAIN, -0.4); fwd(T, 1.5, -0.3); bulb(T, 6.5, 7.4, -0.5, 'spin'); fwd(T, 1.5, -0.3); ramp(T, 2.5, 2 * HW + DIV, -0.4)
gate1 = path('gate1', 'gate1', T)

HELIX = []
def helix(b, s):
    turn(b, 2.6, 70 * s, -0.3); fwd(b, 3.0, -0.3)
    i0 = len(b.pts)
    turn(b, 2.4, 1080 * s, -4.8, True)
    HELIX.append(dict(b=b, i0=i0, i1=len(b.pts)))
    turn(b, 2.6, -140 * s, -0.5); fwd(b, 3.0, -0.3); turn(b, 2.6, 70 * s, -0.3)
hel, T, Wg = group(T, [1, -1], helix, HW, 3.4)
helP = [path('helix%d' % i, 'helix', b, H=3.4, maxRoll=0.72, rollK=13) for i, (s, b) in enumerate(hel)]

SW = 1.9
ramp(T, 3, MAIN, -0.5); fwd(T, 1.5, -0.4); bulb(T, 6, 8.4, -0.8, 'pegs'); fwd(T, 1.5, -0.4); ramp(T, 2.5, 3 * SW + 2 * DIV, -0.4)
field2 = path('field2', 'field2', T)

slim, T, Wg = group(T, [1, 0, -1], lambda b, s: (turn(b, 3, 22 * s, -0.2), fwd(b, 0.6, -0.1), turn(b, 3, -22 * s, -0.2),
                                                fwd(b, 9, -2.2),
                                                turn(b, 3, -22 * s, -0.2), fwd(b, 0.6, -0.1), turn(b, 3, 22 * s, -0.2)), SW, 2.0)
slimP = [path('slim%d' % i, 'slim', b, H=2.0) for i, (s, b) in enumerate(slim)]

DW = 2.8
ramp(T, 3, MAIN, -0.4); fwd(T, 1.5, -0.3); bulb(T, 6.5, 7.4, -0.5, 'spin'); fwd(T, 1.5, -0.3); ramp(T, 2.5, 2 * DW + DIV, -0.4)
gate2 = path('gate2', 'gate2', T)

# «ручка»: ширші й плавніші S-віражі (R 13 м, 65°) з прямими між ними — тугі 80° на R 8.8 виглядали перекрученими
hand, T, Wg = group(T, [1, -1], lambda b, s: (turn(b, 3.2, 65 * s, -0.4), fwd(b, 0.8, -0.1), turn(b, 3.2, -65 * s, -0.4), fwd(b, 2.5, -0.6),
                                             turn(b, 3.2, -65 * s, -0.4), fwd(b, 0.8, -0.1), turn(b, 3.2, 65 * s, -0.4)), DW, 3.0)
handP = [path('handle%d' % i, 'handle', b, H=3.0, maxRoll=0.18, rollK=9) for i, (s, b) in enumerate(hand)]

ramp(T, 3, MAIN, -0.4); wiggle(T, 6, 0.3, 1, -1.0); fwd(T, 2, -0.4); ramp(T, 2.0, 5.0, -0.25); fwd(T, 1.2, -0.08)
toFin = path('toFinish', 'toFinish', T, H=2.0, maxRoll=0.15)

# зв'язки
def link(a_list, b_list):
    for a in a_list: a['next'] = [PATHS.index(b) for b in b_list]
link([neck], armP); link(armP, [field1]); link([field1], zigP); link(zigP, [gate1]); link([gate1], helP)
link(helP, [field2]); link([field2], slimP); link(slimP, [gate2]); link([gate2], handP); link(handP, [toFin])

# ── рамки кожного шляху: рівномірно через DS, напрям, крен за кривизною (нуль на кінцях), «вгору», «вправо» ──
def frames_of(P):
    pts = P['pts']; L = [0.0]
    for i in range(1, len(pts)): L.append(L[-1] + (pts[i][0] - pts[i - 1][0]).length)
    fr = []; s = 0.0; j = 0; Ltot = L[-1]
    nseg = max(2, round(Ltot / DS)); ds = Ltot / nseg
    for q in range(nseg + 1):
        s = q * ds
        while j + 1 < len(L) - 1 and L[j + 1] < s: j += 1
        t = (s - L[j]) / max(1e-6, L[j + 1] - L[j]); t = max(0.0, min(1.0, t))
        a, b = pts[j], pts[j + 1]
        W = a[1] + (b[1] - a[1]) * t
        # висота борту на стиках однакова (2.6 м) — без «сходинок» між шляхами; вищі борти (горловина, вежі) переходять плавно
        Hs = 2.6 + (P['H'] - 2.6) * (smooth(0, 6, Ltot - s) if P['id'] == 'neck' else min(smooth(0, 6, s), smooth(0, 6, Ltot - s)))
        fr.append(dict(p=a[0].lerp(b[0], t), W=W, H=Hs, Rf=min(1.6, W * 0.62), open=0, s=s))
    n = len(fr)
    for i, f in enumerate(fr):
        a = fr[max(0, i - 1)]['p']; b = fr[min(n - 1, i + 1)]['p']; f['T'] = (b - a).normalized()
    kap = []
    for i in range(n):
        t0 = fr[max(0, i - 2)]['T']; t1 = fr[min(n - 1, i + 2)]['T']
        h0 = Vector((t0.x, t0.y, 0)); h1 = Vector((t1.x, t1.y, 0))
        kap.append(h0.cross(h1).z / (4 * ds) if h0.length > 1e-3 and h1.length > 1e-3 else 0)
    roll = [max(-P['maxRoll'], min(P['maxRoll'], -math.atan(P['rollK'] * k))) for k in kap]
    sm = []
    for i in range(n):
        w = roll[max(0, i - 8):min(n, i + 9)]; sm.append(sum(w) / len(w))
    for i, f in enumerate(fr):
        r = sm[i] * min(smooth(0, 5, f['s']), smooth(0, 5, Ltot - f['s']))   # на стиках шляхів — без крену
        T_ = f['T']; up0 = Vector((0, 0, 1)); up0 = (up0 - T_ * up0.dot(T_)).normalized()
        U = (Matrix.Rotation(r, 4, T_) @ up0.to_4d()).to_3d().normalized()
        R = T_.cross(U).normalized(); U = R.cross(T_).normalized()
        f['U'], f['R'] = U, R
    P['fr'] = fr; P['ds'] = ds; P['L'] = Ltot
for P in PATHS: frames_of(P)

# ── прогрес: стадії послідовно, паралельні гілки ділять спільний відрізок ──
s_acc = 0.0
for st in STAGES:
    ps = [P for P in PATHS if P['stage'] == st]; Lavg = sum(P['L'] for P in ps) / len(ps)
    for P in ps: P['s0'] = s_acc; P['scale'] = Lavg / P['L'] * P['ds'] / DS   # ядро рахує i·DS·scale
    s_acc += Lavg
OFF = []; o = 0
for P in PATHS: OFF.append(o); o += len(P['fr'])
NTOT = o

# ══════════════════════════════════════════════════════════════════════════════════════════════
# ВІЗУАЛ v2 (з нуля): рівний жолоб-напівтруба однакової товщини, перламутрова кромка, лакований низ,
# скляні борти на спіралях, опори в хмари, нові вежі, вирва, контейнер і фініш.
# Фізика (рамки, кілочки, спінери, стовпи, стелі, нітро) — та сама, що й у v1: JSON виходить ідентичним.
# Текстури малює сама гра (mb2.js, матеріали TS_*), тут — лише геометрія з UV.
# ══════════════════════════════════════════════════════════════════════════════════════════════
TH = 0.35          # товщина стінки (та сама, що у фізиці стовпів-носів)
NF = 7             # сегменти заокруглення дна
NL = 4             # сегменти напівкруглої кромки
NO = 6             # сегменти зовнішнього заокруглення

def prof(W, H, Rf, glass=False):
    """замкнений переріз жолоба: внутрішня поверхня (точно як у фізиці) → кромка → зовнішня оболонка (зсув на TH) → кромка.
    Повертає точки [(x, y)] і сегменти [(mat, u0, u1)] між сусідніми точками."""
    inner = [(-W, H), (-W, Rf)]
    for k in range(1, NF):
        a = math.pi + k / NF * math.pi / 2; inner.append((-(W - Rf) + Rf * math.cos(a), Rf + Rf * math.sin(a)))
    inner.append((-(W - Rf), 0.0)); inner.append((W - Rf, 0.0))
    for k in range(1, NF):
        a = 1.5 * math.pi + k / NF * math.pi / 2; inner.append(((W - Rf) + Rf * math.cos(a), Rf + Rf * math.sin(a)))
    inner.append((W, Rf)); inner.append((W, H))
    rl = TH / 2
    lipR = [(W + rl - rl * math.cos(k / NL * math.pi), H + rl * math.sin(k / NL * math.pi)) for k in range(1, NL)]
    Ro = Rf + TH
    outer = [(W + TH, H), (W + TH, Rf)]
    for k in range(1, NO):
        a = 2 * math.pi - k / NO * math.pi / 2; outer.append(((W - Rf) + Ro * math.cos(a), Rf + Ro * math.sin(a)))
    outer.append((W - Rf, -TH)); outer.append((-(W - Rf), -TH))
    for k in range(1, NO):
        a = 1.5 * math.pi - k / NO * math.pi / 2; outer.append((-(W - Rf) + Ro * math.cos(a), Rf + Ro * math.sin(a)))
    outer.append((-W - TH, Rf)); outer.append((-W - TH, H))
    lipL = [(-W - rl - rl * math.cos(k / NL * math.pi), H + rl * math.sin(k / NL * math.pi)) for k in range(1, NL)]
    pts = inner + lipR + outer + lipL
    n_in, n_lr, n_out = len(inner), len(lipR), len(outer)
    # довжини для u
    def arclen(a): return [0.0] + [sum(math.dist(a[i], a[i + 1]) for i in range(j)) for j in range(1, len(a))]
    Li = arclen(inner); Lo = arclen(outer)
    segs = []
    m = len(pts)
    for k in range(m):
        if k < n_in - 1:                                     # внутрішня поверхня
            y0, y1 = pts[k][1], pts[k + 1][1]
            wall = min(y0, y1) >= Rf - 1e-6
            mt = 'TS_Glass' if (glass and wall) else 'TS_Inner'
            segs.append((mt, Li[k] / Li[-1], Li[k + 1] / Li[-1]))
        elif k < n_in + n_lr:                                # права кромка (від внутрішньої стінки через верх до зовнішньої)
            j = k - (n_in - 1); segs.append(('TS_GlassLip' if glass else 'TS_Lip', j / NL, (j + 1) / NL))
        elif k < n_in + n_lr + n_out - 1:                    # зовнішня оболонка
            j = k - (n_in + n_lr)
            y0, y1 = outer[j][1], outer[j + 1][1]
            wall = min(y0, y1) >= Rf - 1e-6
            mt = 'TS_Glass' if (glass and wall) else 'TS_Outer'
            segs.append((mt, Lo[j] / Lo[-1], Lo[j + 1] / Lo[-1]))
        else:                                                # ліва кромка (до замикання на (-W, H))
            j = k - (n_in + n_lr + n_out - 1); segs.append(('TS_GlassLip' if glass else 'TS_Lip', j / NL, (j + 1) / NL))
    return pts, segs

def gprog(P, s):   # глобальний прогрес (м) — UV уздовж траси безперервні через стики шляхів
    Lavg = P['L'] * P['scale'] * DS / P['ds']
    return P['s0'] + s / max(1e-6, P['L']) * Lavg

V_TILE = 8.0
bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
# закруглений початок: центр півкола — на рамці I_ROUND (радіус = півширина жолоба там)
_f0 = PATHS[0]['fr']
I_ROUND = min(range(len(_f0)), key=lambda i: abs(_f0[i]['s'] - _f0[0]['W']))
ROUND_R = _f0[I_ROUND]['s']

# витки веж (центр і радіус) — скло лише там, а не на всій доріжці від розвилки
COILS = []
for hx in HELIX:
    _p = [p for p, w in hx['b'].pts[hx['i0']:hx['i1']]]
    _c = sum(_p, Vector()) / len(_p)
    COILS.append((_c, sum(Vector((p.x - _c.x, p.y - _c.y)).length for p in _p) / len(_p), min(p.z for p in _p) - 1.0, max(p.z for p in _p) + 1.0))
def on_coil(f):
    for (c, hr, z0, z1) in COILS:
        if z0 <= f['p'].z <= z1 and abs(Vector((f['p'].x - c.x, f['p'].y - c.y)).length - hr) < f['W'] + 0.6: return True
    return False
RF_JOIN = 1.6   # радіус дна широкого жолоба на стиках
def rf_vis(P, f):
    # показ: біля стику вузька доріжка має той самий радіус дна, що й широкий жолоб — без зламу стінки (фізика — як була)
    if f['Rf'] >= RF_JOIN - 1e-3: return f['Rf']
    k = 1 - min(smooth(0, 4, f['s']), smooth(0, 4, P['L'] - f['s']))
    return min(f['W'] - 0.05, f['Rf'] + (RF_JOIN - f['Rf']) * k)
def add_tube(P, fr_list, glass):
    rings = []; vlist = []
    for f in fr_list:
        pts, segs = prof(f['W'], f['H'], rf_vis(P, f), glass and on_coil(f))
        rings.append([bm.verts.new(f['p'] + f['R'] * x + f['U'] * y) for (x, y) in pts]); vlist.append((segs, gprog(P, f['s']) / V_TILE))
    faces = []
    for i in range(len(rings) - 1):
        A, B = rings[i], rings[i + 1]; segs, v0 = vlist[i]; _, v1 = vlist[i + 1]; m = len(A)
        for kk in range(m):
            k1 = (kk + 1) % m; mt, u0, u1 = segs[kk]
            face = bm.faces.new((A[kk], A[k1], B[k1], B[kk])); face.material_index = MI[mt]; face.smooth = True; faces.append(face)
            for lp, uv in zip(face.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))): lp[uvl].uv = uv
    return rings, faces

for k, P in enumerate(PATHS):
    full = P['fr']
    i0 = 0
    if k == 0: i0 = I_ROUND
    if any(k in Q['next'] for Q in PATHS):
        while i0 + 1 < len(full) and full[i0 + 1]['s'] <= 0.6 + 1e-3: i0 += 1
    # рамки: кожна друга на прямих, кожна — на віражах і де змінюється ширина/крен (рівні гладкі стінки)
    idx = [i0]
    for i in range(i0 + 1, len(full) - 1):
        a, b = full[idx[-1]], full[i + 1]
        bend = math.degrees(a['T'].angle(b['T'])) if (a['T'].length and b['T'].length) else 0
        if i - idx[-1] >= 3 or bend > 6.0 or abs(full[i]['W'] - a['W']) > 0.15 or math.degrees(a['U'].angle(full[i]['U'])) > 5.0:
            idx.append(i)
    idx.append(len(full) - 1)
    fr = [full[i] for i in idx]
    glass = P['stage'] == 'helix'
    rings, faces_p = add_tube(P, fr, glass)
    # торці стінки (переріз матеріалу, а не жолоба) на обох кінцях — крізь відкритий торець біля розвилок проглядала синя оболонка
    for rr_end in ((rings[0], rings[-1]) if k else (rings[-1],)):
        try: f2 = bm.faces.new(rr_end); f2.material_index = MI['TS_Lip']; faces_p.append(f2)
        except ValueError: pass
    bm.normal_update()
    KF = NF + 1   # сегмент підлоги
    if faces_p[KF].normal.dot(fr[0]['U']) < 0: bmesh.ops.reverse_faces(bm, faces=faces_p)

# закруглений початок траси: той самий переріз (права половина), обернутий півколом навколо вертикалі рамки I_ROUND
fc = _f0[I_ROUND]; Wc, Hc, Rfc = fc['W'], fc['H'], fc['Rf']
pts_c, segs_c = prof(Wc, Hc, Rfc, False)
# права половина: від центру підлоги вправо … кромка … зовнішня права стінка … низ до центру
n_in = 2 + (NF - 1) + 2 + (NF - 1) + 2
mid_floor = (0.0, 0.0); mid_bot = (0.0, -TH)
iR0 = 2 + (NF - 1) + 1                     # точка (W - Rf, 0)
iOutBotR = n_in + (NL - 1) + 2 + (NO - 1)    # точка (W - Rf, -TH) на зовнішній оболонці
half = [mid_floor] + pts_c[iR0:iOutBotR + 1] + [mid_bot]
half_m = [('TS_Inner', 0.5, segs_c[iR0][1])] + [segs_c[j] for j in range(iR0, iOutBotR)] + [('TS_Outer', segs_c[iOutBotR - 1][2], 0.5)]
NSR = 32; rr_ = []
for q in range(NSR + 1):
    th_ = -math.pi / 2 + math.pi * q / NSR
    dirv = (-fc['T'] * math.cos(th_) + fc['R'] * math.sin(th_)).normalized()
    rr_.append([bm.verts.new(fc['p'] + dirv * x + fc['U'] * y) for (x, y) in half])
fr_round = []
v_c = gprog(PATHS[0], fc['s']) / V_TILE
for q in range(NSR):
    A_, B_ = rr_[q], rr_[q + 1]
    for kk in range(len(half) - 1):
        mt, u0, u1 = half_m[kk]
        try:
            f_ = bm.faces.new((A_[kk], A_[kk + 1], B_[kk + 1], B_[kk])); f_.material_index = MI[mt]; f_.smooth = True; fr_round.append(f_)
            vq0 = v_c - (ROUND_R * math.pi * (1 - q / NSR)) / V_TILE * 0.3; vq1 = v_c - (ROUND_R * math.pi * (1 - (q + 1) / NSR)) / V_TILE * 0.3
            for lp, uv in zip(f_.loops, ((u0, vq0), (u1, vq0), (u1, vq1), (u0, vq1))): lp[uvl].uv = uv
        except ValueError: pass
bm.normal_update()
_fl = [f_ for f_ in fr_round if f_.material_index == MI['TS_Inner']][0]
if _fl.normal.dot(fc['U']) < 0: bmesh.ops.reverse_faces(bm, faces=fr_round)

# носи й хвости перегородок: напівциліндри з напівкруглою перламутровою кромкою зверху (як у бортів)
for nz in NOSES:
    d = Vector((nz['d'].x, nz['d'].y, 0)).normalized(); sd = Vector((-d.y, d.x, 0))
    R0 = DIV + TH          # радіус носа (= стовп у фізиці)
    LT = 2.6               # довжина звуження в перегородку
    ztop = nz['H'] + TH / 2 + 0.04; zb = -TH - 0.3   # трохи вище за кромки стінок — без «горбиків» зверху
    # контур у плані: півколо носа (у бік d) → дотичні, що звужуються до ширини перегородки DIV назад від носа
    out = []
    NSa = 18
    for qq in range(NSa + 1):
        a = -math.pi / 2 + math.pi * qq / NSa
        out.append(d * (R0 * math.cos(a)) + sd * (R0 * math.sin(a)))
    NT = 10
    for qq in range(1, NT + 1):
        tt = qq / NT; w = R0 + (DIV - R0) * (tt * tt * (3 - 2 * tt))
        out.append(-d * (LT * tt) + sd * w)
    # замкнений контур: правий бік (sd>0) уже йде від носа назад; додаємо лівий бік назад→ніс дзеркально
    right_tail = [-d * (LT * (qq / NT)) - sd * (R0 + (DIV - R0) * ((qq / NT) ** 2 * (3 - 2 * (qq / NT)))) for qq in range(NT, 0, -1)]
    loop = right_tail + out   # від хвоста лівого боку → ніс → хвіст правого боку
    # вертикальний профіль: низ → стінка → заокруглена кромка → верхня площина
    RL = 0.14
    vprof = [(0.0, zb), (0.0, ztop - RL)] + [(-RL + RL * math.cos(k / 5 * math.pi / 2), ztop - RL + RL * math.sin(k / 5 * math.pi / 2)) for k in range(1, 6)]
    # кожна точка контуру зсувається всередину на «-RL» уздовж своєї нормалі для кромки
    def nrm(k):
        a = loop[max(0, k - 1)]; b = loop[min(len(loop) - 1, k + 1)]
        tg = (b - a); tg.z = 0; tg.normalize(); return Vector((tg.y, -tg.x, 0))
    cols = []
    for k, o in enumerate(loop):
        n_ = nrm(k)
        lat = o - d * o.dot(d); ref = lat if lat.length > 0.05 else o   # «назовні» — від осі обтічника
        if n_.dot(ref) < 0: n_ = -n_
        cols.append([bm.verts.new(nz['p'] + o + n_ * dx + Vector((0, 0, zz))) for (dx, zz) in vprof])
    fs = []
    for k in range(len(cols) - 1):
        A_, B_ = cols[k], cols[k + 1]
        for jj in range(len(vprof) - 1):
            try:
                f_ = bm.faces.new((A_[jj], A_[jj + 1], B_[jj + 1], B_[jj])); f_.material_index = MI['TS_Inner' if jj == 0 else 'TS_Lip']; f_.smooth = True; fs.append(f_)
                for lp in f_.loops: lp[uvl].uv = (0.12, 0.0)   # колір стінки жолоба
            except ValueError: pass
    # верхня площина
    try:
        topf = bm.faces.new([c[-1] for c in cols]); topf.material_index = MI['TS_Lip']; fs.append(topf)
    except ValueError: pass
    bm.normal_update()
    if fs and fs[0].normal.dot((cols[len(cols) // 2][0].co - nz['p']).normalized()) < 0: bmesh.ops.reverse_faces(bm, faces=fs)
put('TW_Track', bm)

# ── перевірка перетинів між далекими ділянками (різні шляхи або далеко за індексом) ──
def track_report():
    flat = []
    for k, P in enumerate(PATHS):
        for i in range(0, len(P['fr']), 4): flat.append((k, i, P['fr'][i]))
    bad = []
    for a in range(len(flat)):
        ka, ia, fa = flat[a]
        for b in range(a + 1, len(flat)):
            kb, ib, fb = flat[b]
            if ka == kb and abs(ia - ib) < 60: continue
            if PATHS[ka]['stage'] == PATHS[kb]['stage'] and (ia < 30 or ib < 30 or ia > len(PATHS[ka]['fr']) - 30 or ib > len(PATHS[kb]['fr']) - 30): continue
            if abs(PATHS.index(PATHS[ka]) - PATHS.index(PATHS[kb])) and (kb in PATHS[ka]['next'] or ka in PATHS[kb]['next']) and (ia > len(PATHS[ka]['fr']) - 30 or ib < 30 or ib > len(PATHS[kb]['fr']) - 30 or ia < 30): continue
            p, q = fa['p'], fb['p']
            dz = abs(p.z - q.z); dh = Vector((p.x - q.x, p.y - q.y)).length
            if dh < fa['W'] + fb['W'] + 1.0 and dz < max(fa['H'], fb['H']) + 1.0:
                bad.append((PATHS[ka]['id'], ia, PATHS[kb]['id'], ib, round(dh, 1), round(dz, 1)))
    print('TRACK CHECK overlaps', len(bad), bad[:10])
track_report()

# ── тіла обертання з UV (u — по колу, v — по профілю) ──
def lathe(name, c, prof_, matn, N=96, uvk=(1.0, 1.0)):
    bm = bmesh.new(); uv_ = bm.loops.layers.uv.new('UVMap'); rs = []
    acc = [0.0]
    for j in range(1, len(prof_)): acc.append(acc[-1] + math.dist(prof_[j - 1], prof_[j]))
    for i in range(N + 1):
        a = i / N * 2 * math.pi; ca, sa = math.cos(a), math.sin(a)
        rs.append([bm.verts.new((c.x + r * ca, c.y + r * sa, c.z + z)) for (r, z) in prof_] if i < N else rs[0])
    for i in range(N):
        A, B = rs[i], rs[i + 1]
        for j in range(len(prof_) - 1):
            try: f = bm.faces.new((A[j], A[j + 1], B[j + 1], B[j]))
            except ValueError: continue
            f.material_index = MI[matn if isinstance(matn, str) else matn[j]]; f.smooth = True
            for lp, (ii, jj) in zip(f.loops, ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))):
                lp[uv_].uv = (ii / N * uvk[0], acc[jj] / max(1e-6, acc[-1]) * uvk[1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return put(name, bm)
def ring_tube(name, c, R, r, matn, z=0.0, N=96, M_=12):
    """тор (кільце-обідок)"""
    bm = bmesh.new(); rs = []
    for i in range(N):
        a = i / N * 2 * math.pi; ca, sa = math.cos(a), math.sin(a)
        rs.append([bm.verts.new((c.x + (R + r * math.cos(b)) * ca, c.y + (R + r * math.cos(b)) * sa, c.z + z + r * math.sin(b)))
                   for b in [k / M_ * 2 * math.pi for k in range(M_)]])
    for i in range(N):
        A, B = rs[i], rs[(i + 1) % N]
        for j in range(M_):
            f = bm.faces.new((A[j], A[(j + 1) % M_], B[(j + 1) % M_], B[j])); f.material_index = MI[matn]; f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return put(name, bm)

# вирва: перламутрова чаша (фізика — увесь профіль), скляний бортик, золотий обідок, темна горловина знизу
fun_vis = FUN[:-1] + [(22.0, 19.95), (22.4, 19.95), (22.4, 17.0), (3.4, 7.6), (3.4, 0.0)]
mats = ['TS_Outer'] + ['TS_Bowl'] * (len(FUN) - 2) + ['TS_Lip', 'TS_Outer', 'TS_Outer', 'TS_Outer', 'TS_Outer']
lathe('TW_Funnel', FC, fun_vis, mats, uvk=(24.0, 1.0))
lathe('TW_FunnelGlass', FC, [(22.0, 19.9), (22.0, 23.0)], 'TS_Glass')
ring_tube('TW_FunnelRim', FC, 22.12, 0.2, 'TS_Gold', z=23.05)
ring_tube('TW_FunnelRim2', FC, 22.12, 0.16, 'TS_Gold', z=19.95)
ring_tube('TW_NeckRim', FC, 3.25, 0.18, 'TS_Gold', z=0.05)

# фінішна чаша під кінцем останнього шляху (фізика — кругла, показ — квадратний лоток із картатою підлогою)
fe = toFin['fr'][-1]; th = Vector((fe['T'].x, fe['T'].y, 0)).normalized(); side = Vector((-th.y, th.x, 0))
BR = 8.0; BH = 1.6
BC = Vector((fe['p'].x, fe['p'].y, fe['p'].z - 0.7 - BH)) + th * (BR - 0.6)
BOWL = [(0.0, 0.0), (6.4, 0.12), (7.6, 0.45), (BR, BH)]
def box(name, c, half, matn, rotz=0.0):
    b = bmesh.new(); uv_ = b.loops.layers.uv.new('UVMap'); bmesh.ops.create_cube(b, size=2.0)
    b.transform(Matrix.Translation(c) @ Matrix.Rotation(rotz, 4, 'Z') @ Matrix.Diagonal(Vector((half[0], half[1], half[2], 1))))
    for f in b.faces:
        f.material_index = MI[matn]
        n = f.normal; ax = max(range(3), key=lambda q: abs(n[q])); o = [q for q in range(3) if q != ax]
        for lp in f.loops: lp[uv_].uv = (lp.vert.co[o[0]] / 2.0, lp.vert.co[o[1]] / 2.0)
    return put(name, b)
ang = math.atan2(th.y, th.x)
# підлога лотка: картатий фініш (UV 0..1 → текстура сама малює клітинки)
bmf = bmesh.new(); uvf = bmf.loops.layers.uv.new('UVMap')
corners = [BC + th * (sx * BR) + side * (sy * BR) + Vector((0, 0, 0.0)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
vs = [bmf.verts.new(c) for c in corners]; ff = bmf.faces.new(vs); ff.material_index = MI['TS_Finish']
for lp, uv in zip(ff.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): lp[uvf].uv = uv
bmf.normal_update()
if ff.normal.z < 0: bmesh.ops.reverse_faces(bmf, faces=[ff])
put('TW_FinishTop', bmf)
box('TW_FinishFloor', BC + Vector((0, 0, -0.17)), (BR, BR, 0.15), 'TS_Outer', ang)
for sx, sy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
    if sx == -1: continue
    c = BC + th * (sx * (BR + 0.25)) + side * (sy * (BR + 0.25)) + Vector((0, 0, BH / 2))
    half = (0.25, BR + 0.5, BH / 2) if sx else (BR + 0.5, 0.25, BH / 2)
    box('TW_FinishWall', c, half, 'TS_Outer', ang)
    box('TW_FinishGlow', c + Vector((0, 0, BH / 2 + 0.06)), (half[0] + 0.05, half[1] + 0.05, 0.08), 'TW_Yellow', ang)
for sy in (1, -1):
    box('TW_FinishGlow', BC - th * (BR + 0.25) + side * (sy * (BR - 2.2)) + Vector((0, 0, BH + 0.06)), (0.3, 2.4, 0.08), 'TW_Yellow', ang)
box('TW_FinishLine', fe['p'] - th * 3.0 + Vector((0, 0, 0.03)), (0.35, fe['W'] + 0.3, 0.04), 'TW_Yellow', ang)

# ── контейнер на старті: скло, перламутрові стійки з золотими торцями, дно-ворота (TW_GATE ховається на старті) ──
CZ = FC.z + 23.0 + 2.0; CH = 11.5; CWH = 6.5
box('TW_GATE', Vector((FC.x, FC.y, CZ - 0.2)), (CH + 0.3, CH + 0.3, 0.2), 'TW_Gate')
for nm, c, h in (('N', (0, CH + 0.15, CWH / 2), (CH + 0.3, 0.15, CWH / 2)), ('S', (0, -CH - 0.15, CWH / 2), (CH + 0.3, 0.15, CWH / 2)),
                 ('E', (CH + 0.15, 0, CWH / 2), (0.15, CH, CWH / 2)), ('W', (-CH - 0.15, 0, CWH / 2), (0.15, CH, CWH / 2))):
    box('TW_Box' + nm, Vector((FC.x + c[0], FC.y + c[1], CZ + c[2])), h, 'TS_Glass')
for sx in (-1, 1):
    for sy in (-1, 1):
        box('TW_BoxPost', Vector((FC.x + sx * (CH + 0.3), FC.y + sy * (CH + 0.3), CZ + CWH / 2)), (0.22, 0.22, CWH / 2 + 0.1), 'TS_Lip')
        box('TW_BoxCapT', Vector((FC.x + sx * (CH + 0.3), FC.y + sy * (CH + 0.3), CZ + CWH + 0.25)), (0.3, 0.3, 0.12), 'TS_Gold')
        box('TW_BoxCapB', Vector((FC.x + sx * (CH + 0.3), FC.y + sy * (CH + 0.3), CZ - 0.3)), (0.3, 0.3, 0.12), 'TS_Gold')
    box('TW_BoxTopX', Vector((FC.x, FC.y + sx * (CH + 0.3), CZ + CWH)), (CH + 0.3, 0.14, 0.14), 'TS_Lip')
    box('TW_BoxTopY', Vector((FC.x + sx * (CH + 0.3), FC.y, CZ + CWH)), (0.14, CH + 0.3, 0.14), 'TS_Lip')
    box('TW_BoxGlowX', Vector((FC.x, FC.y + sx * (CH + 0.3), CZ + CWH + 0.17)), (CH + 0.3, 0.06, 0.04), 'TW_Rim')
    box('TW_BoxGlowY', Vector((FC.x + sx * (CH + 0.3), FC.y, CZ + CWH + 0.17)), (0.06, CH + 0.3, 0.04), 'TW_Rim')

# ── кілочки на полях і діагональні червоні планки (циліндри в ядрі; кілочки нерухомі) ──
pegs = []; SPIN = []
def frame_at(P, s):
    fr = P['fr']; i = max(0, min(len(fr) - 1, int(round(s / P['ds'])))); return i, fr[i]
for P in PATHS:
    k = PATHS.index(P); cum = [0.0]
    for i in range(1, len(P['pts'])): cum.append(cum[-1] + (P['pts'][i][0] - P['pts'][i - 1][0]).length)
    for bu in P['bulbs']:
        s0, s1 = cum[bu['i0']], cum[bu['i1']]; L = s1 - s0
        if bu['kind'] == 'pegs':
            PR, PH = 0.32, 1.3; row = 0; s = s0 + 0.16 * L
            while s < s0 + 0.86 * L:
                i, f = frame_at(P, s); span = min(f['W'] - 1.9, f['W'] * 0.72)
                if span > 1.0:
                    for q in range(-6, 7):
                        x = (q + (0.5 if row % 2 else 0)) * 2.3
                        if abs(x) > span: continue
                        pegs.append(dict(p=f['p'] + f['R'] * x + f['U'] * (PH / 2), a=f['U'].copy(), r=PR, h=PH / 2, i=OFF[k] + i))
                row += 1; s += 2.6
        else:
            # обертова червона балка з арками знизу: кулька проскакує під аркою або балка її штовхає
            i, f = frame_at(P, s0 + L / 2)
            SPIN.append(dict(c=f['p'].copy(), u=f['U'].copy(), r0=f['R'].copy(), w=1.3 if len(SPIN) % 2 == 0 else -1.3, arm=5.7,
                             teeth=[[x, 0.3] for x in (-5.4, -3.6, -1.8, 0.0, 1.8, 3.6, 5.4)], hb=[1.1, 1.6], th=0.25, i=OFF[k] + i))
bm = bmesh.new()
for pg in pegs:
    b2 = bmesh.new(); bmesh.ops.create_cone(b2, cap_ends=True, segments=16, radius1=pg['r'], radius2=pg['r'], depth=2 * pg['h'])
    z = pg['a']; x = z.orthogonal().normalized(); y = z.cross(x)
    M4 = Matrix((x, y, z)).transposed().to_4x4(); M4.translation = pg['p']; b2.transform(M4)
    vm = {v: bm.verts.new(v.co) for v in b2.verts}
    for f in b2.faces:
        nf = bm.faces.new([vm[v] for v in f.verts]); nf.material_index = MI['TW_Red']; nf.smooth = True
    b2.free()
put('TW_Pegs', bm)
# ── вежі: перламутрова колона з канелюрами, золоті кільця, купол зі світним обідком (дані для фізики/камери — як у v1) ──
towers = []
for hx in HELIX:
    pts = [p for p, w in hx['b'].pts[hx['i0']:hx['i1']]]
    c = sum(pts, Vector()) / len(pts); z0 = max(p.z for p in pts); z1 = min(p.z for p in pts)
    r = sum(Vector((p.x - c.x, p.y - c.y)).length for p in pts) / len(pts)
    h = z0 - z1 + 14; zb = z1 - 6
    col_prof = [(3.15, 0.0), (3.15, 0.5), (2.95, 0.7), (2.75, h - 1.2), (2.95, h - 0.9), (2.95, h - 0.5)]
    lathe('TW_TowerCol', Vector((c.x, c.y, zb)), col_prof, ['TS_Gold', 'TS_Gold', 'TS_Column', 'TS_Gold', 'TS_Gold'], N=64, uvk=(1.0, 1.0))
    # купол
    dome = [(2.95, 0.0)] + [(2.95 * math.cos(k / 10 * math.pi / 2), 2.2 * math.sin(k / 10 * math.pi / 2)) for k in range(1, 11)]
    lathe('TW_TowerDome', Vector((c.x, c.y, zb + h - 0.5)), dome, 'TS_Lip', N=64)
    ring_tube('TW_TowerHalo', Vector((c.x, c.y, zb + h - 0.5)), 3.05, 0.09, 'TW_Rim', N=64, M_=8)
    for kk in range(4):
        ring_tube('TW_TowerRing', Vector((c.x, c.y, z1 + kk * (z0 - z1 + 4) / 3)), 2.95, 0.16, 'TS_Gold', N=64, M_=10)
    towers.append(dict(c=C(Vector((c.x, c.y, z1))), r=3.0, hr=round(r, 3), z0=round(z0 - FC.z * 0, 3), z1=round(z1, 3)))

# опор немає: тонкі стовпи на сотні метрів униз виглядали як нитки — траса просто ширяє в небі


# ── стеля швидкості: вежі (вхід — 9 м/с, витки — 12) і «ручка» (12) ──
cap = []
boost = []
for P in helP:
    k = PATHS.index(P); n = len(P['fr']); cap.append([OFF[k], OFF[k] + 40, 9]); cap.append([OFF[k] + 41, OFF[k] + n - 1, 14.5])
    # нітро на витках: по смузі 10 м на кожен оберт (рамки витків — на радіусі вежі)
    tw_c = None
    for tw in towers:
        c = Vector((tw['c'][0], -tw['c'][2], 0))
        coil = [i for i, f in enumerate(P['fr']) if abs(Vector((f['p'].x - c.x, f['p'].y - c.y)).length - tw['hr']) < 1.0]
        if len(coil) > 60: tw_c = coil; break
    if tw_c:
        a, b = tw_c[0], tw_c[-1]
        for fr_ in (0.12, 0.45, 0.78):
            i = a + int((b - a) * fr_); boost.append([OFF[k] + i, OFF[k] + i + 20, 0])
for P in handP:
    k = PATHS.index(P); cap.append([OFF[k], OFF[k] + len(P['fr']) - 1, 12])
for P in zigP:
    k = PATHS.index(P); cap.append([OFF[k], OFF[k] + len(P['fr']) - 1, 13])
for P in armP + slimP:
    k = PATHS.index(P); cap.append([OFF[k], OFF[k] + len(P['fr']) - 1, 12])

# ── експорт фізики ──
def fr_json(P):
    fr = P['fr']
    return dict(p=[C(f['p']) for f in fr], T=[C(f['T']) for f in fr], U=[C(f['U']) for f in fr], R=[C(f['R']) for f in fr],
                W=[round(f['W'], 3) for f in fr], H=[round(f['H'], 3) for f in fr], Rf=[round(f['Rf'], 3) for f in fr], open=[0] * len(fr))
data = dict(version=2, ds=DS, ballR=0.5,
    paths=[dict(id=P['id'], frames=fr_json(P), next=P['next'], s0=round(P['s0'], 3), scale=round(P['scale'], 5)) for P in PATHS],
    funnel=dict(c=C(FC), prof=FUN, exitY=round(EXIT_Y, 3)),
    bowl=dict(c=C(BC), prof=BOWL),
    box=dict(c=C(Vector((FC.x, FC.y, CZ))), half=CH, h=CWH),
    pegs=[dict(p=C(p['p']), a=C(p['a']), r=p['r'], h=round(p['h'], 3), i=p['i']) for p in pegs],
    # носи й хвости перегородок — тверді стовпи у фізиці (раніше лише малювались: кулька проходила крізь ніс)
    posts=[dict(p=C(nz['p'] + Vector((0, 0, (nz['H'] + 0.06 - TH) / 2))), r=round(DIV + TH, 3), h=round((nz['H'] + 0.06 + TH) / 2, 3)) for nz in NOSES],
    boost=boost,
    spinners=[dict(c=C(sp['c']), u=C(sp['u']), r0=C(sp['r0']), w=sp['w'], arm=sp['arm'], teeth=sp['teeth'], hb=sp['hb'], th=sp['th'], i=sp['i']) for sp in SPIN],
    towers=towers, cap=cap, eliminate=0, theme='sky', wallT=0.9, edgeT=1.2, maxPen=0.2, startRound=round(ROUND_R, 3))
with open(os.path.join(OUT, 'towers.json'), 'w') as fjs: json.dump(data, fjs, separators=(',', ':'))
for s_ in bpy.context.selected_objects: s_.select_set(False)
for o in col.objects: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'towers.glb'), export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'mb2_towers.blend'))
print('MB2 TOWERS OK paths', len(PATHS), 'frames', NTOT, 'len', round(s_acc, 1), 'pegs', len(pegs), 'glb', os.path.getsize(os.path.join(OUT, 'towers.glb')), 'json', os.path.getsize(os.path.join(OUT, 'towers.json')))
