# Шарики 2.0 — карта «Зима» (АВТОРСЬКА карта стрімера, ескіз E:\map\map3_generator.py + текстовий опис).
# Запуск: E:\Blender\blender.exe -b --factory-startup --python blender/mb2_winter.py
# Маршрут: контейнер → крижана вирва → вертикальна стіна-пачинко зі склом (кілочки, три трикутники-розділювачі) →
# вигин у жолоб → «ялинка»: 7 ярусів, у кожному пряма середня доріжка-стовбур і дві бічні петлі (2 круглі кільця,
# далі 5 прямокутних, щораз ширші; на зовнішніх краях — майданчики з конусами або сніжинками) → закритий скляний
# тунель зі стовпчиками → вузький трамплін із розгоном → стрибок через прірву → сніговий острів із крижаними
# шипами й квадратною фінішною чашею.
# Пише public/marbles2/maps/winter.glb (показ) і winter.json (фізика). Координати в JSON — як у three.js: (x, z, −y).
# Текстури малює гра (mb2.js, матеріали WN_*), тут — геометрія з UV.
import bpy, bmesh, math, json, os, random
from mathutils import Vector, Matrix
ROOT = r'D:\KICKplay-main'
OUT = os.path.join(ROOT, 'public', 'marbles2', 'maps'); os.makedirs(OUT, exist_ok=True)
DS = 0.5
STEP = 0.5
random.seed(11)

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
    ice=mat('WN_Ice', '#0f4a55', 0.25, 0.2),            # усередині жолоба: темний бірюзовий лід
    out=mat('WN_Out', '#0b2a33', 0.3, 0.4),             # зовні й знизу: графіт
    lip=mat('WN_Lip', '#eef4f8', 0.7, 0.0),             # засніжена кромка
    snow=mat('WN_Snow', '#f1f5f8', 0.85, 0.0),          # сніг: кілочки, конуси, сніжинки, острів
    wall=mat('WN_Wall', '#8fa3ad', 0.5, 0.0),           # плита пачинко з «вʼязаним» орнаментом
    glass=mat('WN_Glass', '#dff0ff', 0.05, 0.0, alpha=0.16),
    gold=mat('WN_Gold', '#ffc21f', 0.3, 0.0, emit='#ffc21f', estr=6.0),
    crystal=mat('WN_Crystal', '#1c7f8c', 0.12, 0.1),    # крижані шипи
    post=mat('WN_Post', '#22a7b3', 0.25, 0.1),          # стовпчики в тунелі
    gate=mat('WN_Gate', '#0f4a55', 0.3, 0.1),
)
ML = list(M.values()); MI = {m.name: i for i, m in enumerate(ML)}
def put(name, bm, smooth_=None):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in ML: me.materials.append(m)
    o = bpy.data.objects.new(name, me); col.objects.link(o); return o
def C(v): return [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]
def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def lerp(a, b, t): return a + (b - a) * t

# ── параметри траси ──
LW = 2.0                         # півширина однієї доріжки
DIV = 0.36                       # півтовщини перегородки між доріжками
GAP = 2 * LW + 2 * DIV           # відстань між осями сусідніх доріжок
WG = 3 * LW + 2 * DIV            # півширина жолоба на три доріжки (6.72)
MAIN = 3.6                       # півширина тунелю
TH = 0.35                        # товщина стінки
HJ = 2.6                         # висота борту на стиках
SIDE_SLOPE = 0.11               # ухил бічних петель

def mk(p, W, H=HJ, roof=0.0, open=0, Rf=None, Hv=None, inner='WN_Ice'):
    return dict(p=Vector(p), W=W, H=H, Hv=H if Hv is None else Hv, roof=roof, open=open, Rf=min(1.6, W * 0.62) if Rf is None else Rf, inner=inner)

PATHS = []; STAGES = []; NOSES = []
def path(id_, stage, pts, lid=None, **kw):
    P = dict(id=id_, stage=stage, pts=pts, next=[], lid=lid, marks={}); P.update(kw); PATHS.append(P)
    if stage not in STAGES: STAGES.append(stage)
    return P
def preroll(pts, slope_prev):
    """початок шляху — 0.6 м позаду стику: кулька переходить, коли проходить край попереднього шляху"""
    d = Vector((1, 0, slope_prev)).normalized()   # напрям кінця попереднього шляху (траса йде вздовж +x)
    q = dict(pts[0]); q['p'] = pts[0]['p'] - d * 0.6 + Vector((0, 0, 0.02)); return [q] + pts
def end_slope(pts):
    a, b = pts[-2]['p'], pts[-1]['p']; h = b - a; return h.z / (Vector((h.x, h.y)).length or 1)

# профіль у площині x–z (уздовж головної осі): ділянки заданої довжини зі зміною кута нахилу
class Prof:
    def __init__(s, x, z, a): s.x, s.z, s.a = x, z, a; s.pts = []; s.L = 0.0
    def seg(s, L, a1=None, f=None):
        n = max(2, math.ceil(L / STEP)); ds = L / n; a0 = s.a; a1 = a0 if a1 is None else a1
        if not s.pts: s.pts.append(mk((s.x, 0, s.z), **f(0.0, s.L)))
        for i in range(1, n + 1):
            am = lerp(a0, a1, (i - 0.5) / n); s.x += math.cos(am) * ds; s.z += math.sin(am) * ds; s.L += ds
            s.pts.append(mk((s.x, 0, s.z), **f(i / n, s.L)))
        s.a = a1; return s

# ── 1) стіна-пачинко: майже вертикальна плита (75°), зверху — бункер під вирвою, спереду скло ──
PITCH = math.radians(-75)
Z0 = 160.0
WALL_W = 10.0; WALL_L = 38.0; SLOT = 1.7
pr = Prof(0.0, Z0, PITCH)
def f_wall(t, L):
    h = lerp(6.5, SLOT, smooth(0, 8, L)); return dict(W=WALL_W, H=h, roof=h, Rf=0.5, inner='WN_Wall')
pr.seg(WALL_L, None, f_wall)
wall = path('wall', 'wall', pr.pts, lid='flat')

# ── 2) вигин: плита звужується до жолоба на три доріжки й плавно лягає в пологий спуск ──
A_TRUNK = math.atan(-0.12)
pr2 = Prof(pr.x, pr.z, PITCH); R_BEND = 12.0; L_ARC = R_BEND * (A_TRUNK - PITCH); L_CH = 5.0 + L_ARC
def f_chute(t, L):
    w = lerp(WALL_W, WG, smooth(0, L_CH - 1, L)); h = lerp(SLOT, 3.0, smooth(5, L_CH, L))
    return dict(W=w, H=h, roof=h, Rf=lerp(0.5, 1.6, smooth(0, L_CH, L)))
pr2.seg(5.0, None, f_chute); pr2.seg(L_ARC, A_TRUNK, f_chute)
pr2.seg(6.0, None, lambda t, L: dict(W=WG, H=HJ))
chute = path('chute', 'chute', preroll(pr2.pts, math.tan(PITCH)), lid='flat'); wall['next'] = [chute]
X, Z = pr2.x, pr2.z
prev_slope = -0.12

# ── 3) «ялинка»: яруси з трьох доріжок (ліва петля, прямий стовбур, права петля) ──
class Tur:
    """черепаха в плані; z призначається потім рівномірно за довжиною"""
    def __init__(s, x, y): s.p = Vector((x, y, 0)); s.h = 0.0; s.pts = [s.p.copy()]
    def fwd(s, L):
        n = max(1, math.ceil(L / STEP)); p0 = s.p.copy(); d = Vector((math.cos(s.h), math.sin(s.h), 0))
        for i in range(1, n + 1): s.pts.append(p0 + d * L * i / n)
        s.p = p0 + d * L; return s
    def turn(s, R, ang):
        sg = 1 if ang > 0 else -1; th = math.radians(abs(ang)); l = Vector((-math.sin(s.h), math.cos(s.h), 0))
        c = s.p + l * R * sg; a0 = math.atan2(s.p.y - c.y, s.p.x - c.x); n = max(3, math.ceil(R * th / STEP))
        for i in range(1, n + 1):
            a = a0 + sg * th * i / n; s.pts.append(Vector((c.x + R * math.cos(a), c.y + R * math.sin(a), 0)))
        s.p = s.pts[-1].copy(); s.h += sg * th; return s

TIERS = [dict(kind='ring', R=6.8), dict(kind='ring', R=9.2),
         dict(kind='rect', A=9, Lx=12, pad=None),
         dict(kind='rect', A=14, Lx=14, pad='cones'), dict(kind='rect', A=19, Lx=14, pad='cones'),
         dict(kind='rect', A=24, Lx=16, pad='flake'), dict(kind='rect', A=29, Lx=16, pad='flake')]
RT = 5.0   # радіус кутів прямокутних петель
A_STEEP = math.radians(-35)   # перемичка між ярусами — крутий каскад із рядами конусів: потік перемішується
# (інакше середня доріжка щоразу везе тих самих), а на крутому схилі кульки після удару об конус одразу розганяються знову
LINKS = []
GOLD = []  # золоті лінії на стиках: (шлях, відстань від початку)
last = chute
for ti, tr in enumerate(TIERS):
    lanes = []
    for sg in (1, -1):
        t = Tur(X, sg * GAP); mk_ = {}
        t.fwd(2.0)
        if tr['kind'] == 'ring':
            t.turn(tr['R'], 90 * sg); t.turn(tr['R'], -180 * sg); t.turn(tr['R'], 90 * sg)
        else:
            t.turn(RT, 90 * sg); a0 = len(t.pts) - 1; t.fwd(tr['A']); a1 = len(t.pts) - 1
            t.turn(RT, -90 * sg); p0 = len(t.pts) - 1; t.fwd(tr['Lx']); p1 = len(t.pts) - 1
            t.turn(RT, -90 * sg); b0 = len(t.pts) - 1; t.fwd(tr['A']); b1 = len(t.pts) - 1
            t.turn(RT, 90 * sg)
            mk_ = dict(arms=[(a0, a1), (b0, b1)], pad=(p0, p1))
        t.fwd(2.0)
        lanes.append((sg, t, mk_))
    cum = [0.0]
    for i in range(1, len(lanes[0][1].pts)): cum.append(cum[-1] + (lanes[0][1].pts[i] - lanes[0][1].pts[i - 1]).length)
    Ls = cum[-1]; Dz = SIDE_SLOPE * Ls; Ex = lanes[0][1].p.x - X
    PW = {None: LW, 'cones': 4.8, 'flake': 4.8}[tr.get('pad')]
    tier_paths = []
    def lane_pts(t, mk_):
        pts = []
        for i, p in enumerate(t.pts):
            w = LW
            if mk_.get('pad') and tr.get('pad'):
                p0, p1 = mk_['pad']; u = (i - p0) / max(1, p1 - p0)
                if 0 <= u <= 1: w = LW + (PW - LW) * smooth(0, 0.3, u) * smooth(0, 0.3, 1 - u)
            pts.append(mk((p.x, p.y, Z - Dz * cum[i] / Ls), w))
        return pts
    for sg, t, mk_ in lanes:
        P = path('t%d%s' % (ti + 1, 'L' if sg > 0 else 'R'), 'tier%d' % (ti + 1), preroll(lane_pts(t, mk_), prev_slope), tier=ti, side=sg)
        P['marks'] = {k: ([(a + 1, b + 1) for a, b in v] if k == 'arms' else (v[0] + 1, v[1] + 1)) for k, v in mk_.items()}   # +1 — точка розгону попереду
        P['padKind'] = tr.get('pad'); tier_paths.append(P)
    n = max(2, math.ceil(Ex / STEP))
    cpts = [mk((X + Ex * i / n, 0, Z - Dz * i / n), LW) for i in range(n + 1)]
    Pc = path('t%dC' % (ti + 1), 'tier%d' % (ti + 1), preroll(cpts, prev_slope), tier=ti, side=0)
    tier_paths.insert(1, Pc)
    for o_ in (GAP / 2, -GAP / 2):
        NOSES.append(dict(p=Vector((X, o_, Z)), d=Vector((-1, 0, 0)), H=HJ))
        NOSES.append(dict(p=Vector((X + Ex, o_, Z - Dz)), d=Vector((1, 0, 0)), H=HJ))
    last['next'] = tier_paths
    X += Ex; Z -= Dz
    # перемичка до наступного ярусу (жолоб на три доріжки): потоки змішуються
    if ti < len(TIERS) - 1:
        pl = Prof(X, Z, math.atan(-Dz / Ex)); # «пісочний годинник»: на крутій частині жолоб звужується — усі потоки сходяться в одну горловину й заново діляться на три доріжки
        f_link = lambda t, L: dict(W=WG - (WG - 4.4) * smooth(1.0, 5.0, L) * smooth(0.0, 5.5, 16.0 - L))
        pl.seg(5.0, A_STEEP, f_link); pl.seg(6.0, None, f_link); pl.seg(5.0, A_TRUNK, f_link)
        last = path('link%d' % (ti + 1), 'link%d' % (ti + 1), preroll(pl.pts, -Dz / Ex))
        for P in tier_paths: P['next'] = [last]
        GOLD.append((last, 1.6)); LINKS.append(last)
        X, Z = pl.x, pl.z; prev_slope = -0.12
    else:
        tier_last = tier_paths; slope_last = -Dz / Ex

# ── 4) фінал: звуження → закритий тунель зі стовпчиками → вузький трамплін → стрибок → приземлення на острові ──
A_TUN = math.atan(-0.26); A_RAMP = math.atan(-0.12); A_KICK = math.radians(6)
L_NARROW, L_TUN, L_OUT, L_RAMP, R_KICK = 12.0, 76.0, 12.0, 20.0, 30.0
L_KICK = R_KICK * (A_KICK - A_RAMP)
RAMP_W = 2.6; LAND_W = 6.5; ROOF = 3.4; HV_TUN = 1.8
pf = Prof(X, Z, math.atan(slope_last))
pf.seg(L_NARROW, A_TUN, lambda t, L: dict(W=lerp(WG, MAIN, smooth(0, 1, t)), Rf=1.6))
s_tun0 = pf.L
pf.seg(L_TUN, None, lambda t, L: dict(W=MAIN, H=ROOF, Hv=HV_TUN, roof=ROOF, Rf=1.6))
s_tun1 = pf.L
pf.seg(L_OUT, A_RAMP, lambda t, L: dict(W=lerp(MAIN, RAMP_W, smooth(0, 1, t)), H=lerp(HJ, 1.9, t), Rf=lerp(1.6, 1.0, t)))
s_ramp0 = pf.L
pf.seg(L_RAMP, None, lambda t, L: dict(W=RAMP_W, H=1.9, Rf=1.0))
pf.seg(L_KICK, A_KICK, lambda t, L: dict(W=RAMP_W, H=1.9, Rf=1.0))
s_launch = pf.L
fin_pts = pf.pts
# політ: парабола для швидкості розгону (ядро: g = 15, буст тримає 14 м/с); рамки «провалу» йдуть уздовж неї
V0 = 14.4; G_ = 15.0; GAPX = 12.0
vx, vz = V0 * math.cos(A_KICK), V0 * math.sin(A_KICK)
LX0, LZ0 = pf.x, pf.z
def par(x):
    t = x / vx; return vz * t - 0.5 * G_ * t * t
x_ = 0.0
while x_ < GAPX - 0.3:
    x_ += 0.45
    fin_pts.append(mk((LX0 + x_, 0, LZ0 + par(x_) - 2.2 * smooth(6, GAPX, x_)), lerp(RAMP_W, LAND_W, x_ / GAPX), H=HJ, open=1, Rf=lerp(1.0, 1.6, x_ / GAPX)))
# приземлення: сніговий схил (кулька гальмує), у кінці — фінішна чаша
pl = Prof(LX0 + x_, LZ0 + par(x_) - 2.2, math.atan(-0.32))
pl.seg(8.0, None, lambda t, L: dict(W=LAND_W, inner='WN_Snow')); pl.seg(10.0, math.atan(-0.10), lambda t, L: dict(W=LAND_W, inner='WN_Snow'))
i_land = len(fin_pts)
fin_pts += pl.pts
final = path('final', 'final', preroll(fin_pts, slope_last), lid='vault')
for P in tier_last: P['next'] = [final]

for P in PATHS: P['next'] = [PATHS.index(Q) for Q in P['next']]

# ── рамки кожного шляху: рівномірно через DS; напрям, «вгору» (без крену), «вправо» ──
def frames_of(P):
    pts = P['pts']; L = [0.0]
    for i in range(1, len(pts)): L.append(L[-1] + (pts[i]['p'] - pts[i - 1]['p']).length)
    P['cum'] = L
    fr = []; j = 0; Ltot = L[-1]
    nseg = max(2, round(Ltot / DS)); ds = Ltot / nseg
    for q in range(nseg + 1):
        s = q * ds
        while j + 1 < len(L) - 1 and L[j + 1] < s: j += 1
        t = max(0.0, min(1.0, (s - L[j]) / max(1e-6, L[j + 1] - L[j])))
        a, b = pts[j], pts[j + 1]; nb = a if t < 0.5 else b
        roof = lerp(a['roof'], b['roof'], t) if (a['roof'] > 0 and b['roof'] > 0) else nb['roof']
        fr.append(dict(p=a['p'].lerp(b['p'], t), W=lerp(a['W'], b['W'], t), H=lerp(a['H'], b['H'], t), Hv=lerp(a['Hv'], b['Hv'], t),
                       Rf=lerp(a['Rf'], b['Rf'], t), open=nb['open'], roof=roof, inner=nb['inner'], s=s))
    n = len(fr)
    for i, f in enumerate(fr):
        a = fr[max(0, i - 1)]['p']; b = fr[min(n - 1, i + 1)]['p']; f['T'] = (b - a).normalized()
        T_ = f['T']; up0 = Vector((0, 0, 1)); U = (up0 - T_ * up0.dot(T_)).normalized()
        R = T_.cross(U).normalized(); f['U'], f['R'] = R.cross(T_).normalized(), R
    P['fr'] = fr; P['ds'] = ds; P['L'] = Ltot
for P in PATHS: frames_of(P)
def frame_at(P, s):
    fr = P['fr']; i = max(0, min(len(fr) - 1, int(round(s / P['ds'])))); return i, fr[i]

# ── прогрес: стадії послідовно, паралельні доріжки ділять спільний відрізок ──
s_acc = 0.0
for st in STAGES:
    ps = [P for P in PATHS if P['stage'] == st]; Lavg = sum(P['L'] for P in ps) / len(ps)
    for P in ps: P['s0'] = s_acc; P['scale'] = Lavg / P['L'] * P['ds'] / DS
    s_acc += Lavg
OFF = []; o = 0
for P in PATHS: OFF.append(o); o += len(P['fr'])
NTOT = o

# ══════════════════════════ ПОКАЗ ══════════════════════════
NF, NL, NO = 7, 4, 6
def prof(W, H, Rf):
    """замкнений переріз жолоба: внутрішня поверхня (як у фізиці) → кромка → зовнішня оболонка → кромка"""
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
    def arclen(a): return [0.0] + [sum(math.dist(a[i], a[i + 1]) for i in range(j)) for j in range(1, len(a))]
    Li = arclen(inner); Lo = arclen(outer); segs = []
    for k in range(len(pts)):
        if k < n_in - 1: segs.append(('IN', Li[k] / Li[-1], Li[k + 1] / Li[-1]))
        elif k < n_in + n_lr: j = k - (n_in - 1); segs.append(('LIP', j / NL, (j + 1) / NL))
        elif k < n_in + n_lr + n_out - 1: j = k - (n_in + n_lr); segs.append(('OUT', Lo[j] / Lo[-1], Lo[j + 1] / Lo[-1]))
        else: j = k - (n_in + n_lr + n_out - 1); segs.append(('LIP', j / NL, (j + 1) / NL))
    return pts, segs
def gprog(P, s):
    Lavg = P['L'] * P['scale'] * DS / P['ds']; return P['s0'] + s / max(1e-6, P['L']) * Lavg
V_TILE = 8.0
RF_JOIN = 1.6
def rf_vis(P, f):
    # біля стику вузька доріжка має той самий радіус дна, що й широкий жолоб — без зламу стінки (фізика — як була)
    if f['Rf'] >= RF_JOIN - 1e-3 or P.get('side') is None: return f['Rf']
    k = 1 - min(smooth(0, 4, f['s']), smooth(0, 4, P['L'] - f['s']))
    return min(f['W'] - 0.05, f['Rf'] + (RF_JOIN - f['Rf']) * k)

bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
def add_tube(P, fr):
    rings = []; meta = []
    for f in fr:
        pts, segs = prof(f['W'], f['Hv'], rf_vis(P, f))
        rings.append([bm.verts.new(f['p'] + f['R'] * x + f['U'] * y) for (x, y) in pts]); meta.append((segs, gprog(P, f['s']) / V_TILE, f))
    faces = []
    for i in range(len(rings) - 1):
        A, B = rings[i], rings[i + 1]; segs, v0, f0 = meta[i]; _, v1, _ = meta[i + 1]; m = len(A)
        for kk in range(m):
            k1 = (kk + 1) % m; tag, u0, u1 = segs[kk]
            mt = f0['inner'] if tag == 'IN' else 'WN_Lip' if tag == 'LIP' else 'WN_Out'
            face = bm.faces.new((A[kk], A[k1], B[k1], B[kk])); face.material_index = MI[mt]; face.smooth = True; faces.append(face)
            for lp, uv in zip(face.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))): lp[uvl].uv = uv
    return rings, faces
def add_lid(P, fr):
    """скло: пласке (стіна-пачинко) або склепіння (тунель) над рамками з дахом"""
    vault = P['lid'] == 'vault'; rows = []
    for f in fr:
        W, H = f['W'], f['Hv']
        if vault: pr_ = [(W * math.cos(math.pi * k / 14), H + (ROOF + 0.3 - H) * math.sin(math.pi * k / 14)) for k in range(15)]
        else: pr_ = [(W, H + 0.02), (-W, H + 0.02)]
        rows.append([bm.verts.new(f['p'] + f['R'] * x + f['U'] * y) for x, y in pr_])
    for i in range(len(rows) - 1):
        rib = vault and (int(fr[i]['s'] / 9.0) != int(fr[i + 1]['s'] / 9.0) or i in (0, len(rows) - 2))
        for k in range(len(rows[i]) - 1):
            f_ = bm.faces.new((rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k])); f_.material_index = MI['WN_Lip' if rib else 'WN_Glass']; f_.smooth = True
            for lp in f_.loops: lp[uvl].uv = (0.5, 0.5)

RUN_ENDS = {}
for k, P in enumerate(PATHS):
    full = P['fr']
    i0 = 0
    if k:
        while i0 + 1 < len(full) and full[i0 + 1]['s'] <= 0.6 + 1e-3: i0 += 1
    # закриті відрізки (між провалами)
    runs = []; a = None
    for i in range(i0, len(full)):
        if not full[i]['open'] and a is None: a = i
        if a is not None and (full[i]['open'] or i == len(full) - 1):
            runs.append((a, i if not full[i]['open'] else i - 1)); a = None
    for (ra, rb) in runs:
        idx = [ra]
        for i in range(ra + 1, rb):
            a_, b_ = full[idx[-1]], full[i + 1]
            bend = math.degrees(a_['T'].angle(b_['T']))
            if i - idx[-1] >= 3 or bend > 5.0 or abs(full[i]['W'] - a_['W']) > 0.12 or abs(full[i]['Hv'] - a_['Hv']) > 0.12 \
               or full[i]['inner'] != a_['inner'] or (full[i]['roof'] > 0) != (a_['roof'] > 0) or (full[i + 1]['roof'] > 0) != (full[i]['roof'] > 0): idx.append(i)
        idx.append(rb)
        fr = [full[i] for i in idx]
        rings, faces_p = add_tube(P, fr)
        for rr_end in (rings[0], rings[-1]):
            try: f2 = bm.faces.new(rr_end); f2.material_index = MI['WN_Lip']; faces_p.append(f2)
            except ValueError: pass
        bm.normal_update()
        if faces_p[NF + 1].normal.dot(fr[0]['U']) < 0: bmesh.ops.reverse_faces(bm, faces=faces_p)
        if P['lid']:
            lidf = [f for f in fr if f['roof'] > 0]
            if len(lidf) > 1: add_lid(P, lidf)
# кришка бункера зверху стіни (горловина вирви проходить крізь неї)
f0 = wall['fr'][0]
cap = [bm.verts.new(f0['p'] + f0['R'] * x + f0['U'] * y) for x, y in ((-WALL_W - TH, -TH), (WALL_W + TH, -TH), (WALL_W + TH, f0['H'] + TH), (-WALL_W - TH, f0['H'] + TH))]
fc_ = bm.faces.new(cap); fc_.material_index = MI['WN_Out']

# носи й хвости перегородок: обтічники з засніженою кромкою (у фізиці — стовпи)
for nz in NOSES:
    d = Vector((nz['d'].x, nz['d'].y, 0)).normalized(); sd = Vector((-d.y, d.x, 0))
    R0 = DIV + TH; LT = 2.6
    ztop = nz['H'] + TH / 2 + 0.04; zb = -TH - 0.3
    out = []
    NSa = 18
    for qq in range(NSa + 1):
        a = -math.pi / 2 + math.pi * qq / NSa; out.append(d * (R0 * math.cos(a)) + sd * (R0 * math.sin(a)))
    NT = 10
    for qq in range(1, NT + 1):
        tt = qq / NT; w = R0 + (DIV - R0) * (tt * tt * (3 - 2 * tt)); out.append(-d * (LT * tt) + sd * w)
    right_tail = [-d * (LT * (qq / NT)) - sd * (R0 + (DIV - R0) * ((qq / NT) ** 2 * (3 - 2 * (qq / NT)))) for qq in range(NT, 0, -1)]
    loop = right_tail + out
    RL = 0.14
    vprof = [(0.0, zb), (0.0, ztop - RL)] + [(-RL + RL * math.cos(k / 5 * math.pi / 2), ztop - RL + RL * math.sin(k / 5 * math.pi / 2)) for k in range(1, 6)]
    def nrm(k):
        a = loop[max(0, k - 1)]; b = loop[min(len(loop) - 1, k + 1)]
        tg = (b - a); tg.z = 0; tg.normalize(); return Vector((tg.y, -tg.x, 0))
    cols = []
    for k, o_ in enumerate(loop):
        n_ = nrm(k); lat = o_ - d * o_.dot(d); ref = lat if lat.length > 0.05 else o_
        if n_.dot(ref) < 0: n_ = -n_
        cols.append([bm.verts.new(nz['p'] + o_ + n_ * dx + Vector((0, 0, zz))) for (dx, zz) in vprof])
    fs = []
    for k in range(len(cols) - 1):
        A_, B_ = cols[k], cols[k + 1]
        for jj in range(len(vprof) - 1):
            try:
                f_ = bm.faces.new((A_[jj], A_[jj + 1], B_[jj + 1], B_[jj])); f_.material_index = MI['WN_Ice' if jj == 0 else 'WN_Lip']; f_.smooth = True; fs.append(f_)
                for lp in f_.loops: lp[uvl].uv = (0.12, 0.0)
            except ValueError: pass
    try:
        topf = bm.faces.new([c[-1] for c in cols]); topf.material_index = MI['WN_Lip']; fs.append(topf)
    except ValueError: pass
    bm.normal_update()
    if fs and fs[0].normal.dot((cols[len(cols) // 2][0].co - nz['p']).normalized()) < 0: bmesh.ops.reverse_faces(bm, faces=fs)
put('WN_Track', bm)

# ── дрібні деталі в координатах рамки ──
def fbox(bm, c, ex, ey, ez, hx, hy, hz, matn):
    b = bmesh.new(); bmesh.ops.create_cube(b, size=2.0)
    M4 = Matrix((ex * hx, ey * hy, ez * hz)).transposed().to_4x4(); M4.translation = c; b.transform(M4)
    vm = {v: bm.verts.new(v.co) for v in b.verts}
    for f in b.faces: nf = bm.faces.new([vm[v] for v in f.verts]); nf.material_index = MI[matn]
    b.free()
def cyl(bm, p, axis, r1, r2, hh, matn, seg=14, smooth_=True):
    b2 = bmesh.new(); bmesh.ops.create_cone(b2, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=2 * hh)
    z = axis.normalized(); x = z.orthogonal().normalized(); y = z.cross(x)
    M4 = Matrix((x, y, z)).transposed().to_4x4(); M4.translation = p; b2.transform(M4)
    vm = {v: bm.verts.new(v.co) for v in b2.verts}
    for f in b2.faces: nf = bm.faces.new([vm[v] for v in f.verts]); nf.material_index = MI[matn]; nf.smooth = smooth_ and len(f.verts) == 4
    b2.free()

pegs = []   # фізика: циліндри вздовж «вгору» рамки
def peg(P, i, f, x, ds_, r, hh):
    pegs.append(dict(p=f['p'] + f['R'] * x + f['T'] * ds_ + f['U'] * hh, a=f['U'].copy(), r=r, h=hh, i=OFF[PATHS.index(P)] + i))
bmd = bmesh.new()
# стіна: ряди білих кілочків у шаховому порядку
row = 0; s = 10.0
while s <= 27.5:
    i, f = frame_at(wall, s)
    for q in range(-5, 6):
        x = (q + (0.5 if row % 2 else 0)) * 2.4
        if abs(x) > WALL_W - 1.3: continue
        peg(wall, i, f, x, 0.0, 0.3, 0.75); cyl(bmd, f['p'] + f['R'] * x + f['U'] * 0.75, f['U'], 0.3, 0.3, 0.75, 'WN_Snow')
    row += 1; s += 2.5
# три трикутники-розділювачі внизу стіни (вершиною вгору): великий по центру, два менші з боків
def tri(xc, s_a, s_b, hb):
    i, f = frame_at(wall, (s_a + s_b) / 2); o = f['p'] - f['T'] * ((s_a + s_b) / 2 - f['s'] + 0.0)
    base = wall['fr'][0]['p']; T_, R_, U_ = f['T'], f['R'], f['U']
    P3 = lambda x, s_, y: base + T_ * s_ + R_ * x + U_ * y
    HT = 1.5
    v = [bmd.verts.new(P3(xc, s_a, y)) for y in (0, HT)] + [bmd.verts.new(P3(xc - hb, s_b, y)) for y in (0, HT)] + [bmd.verts.new(P3(xc + hb, s_b, y)) for y in (0, HT)]
    for q in ((0, 2, 3, 1), (2, 4, 5, 3), (4, 0, 1, 5), (1, 3, 5), (0, 4, 2)):
        nf = bmd.faces.new([v[k] for k in q]); nf.material_index = MI['WN_Snow']
    # фізика: кола вздовж похилих сторін і основи
    for fr_ in (0.1, 0.28, 0.46, 0.64, 0.82, 1.0):
        w = hb * fr_; rho = max(0.28, min(w, 0.72)); s_ = s_a + (s_b - s_a) * fr_ - rho * 0.6
        xs = [0.0] if w - rho < 0.15 else [-(w - rho), w - rho]
        if fr_ == 1.0 and w - rho > 0.7:
            nmid = int((2 * (w - rho)) / 1.1); xs += [-(w - rho) + (q + 1) * 2 * (w - rho) / (nmid + 1) for q in range(nmid)]
        for x in xs:
            ii, ff = frame_at(wall, s_); peg(wall, ii, ff, xc + x, s_ - ff['s'], rho, HT / 2)
tri(0.0, 29.5, 35.6, 2.6); tri(-6.3, 31.6, 35.6, 1.7); tri(6.3, 31.6, 35.6, 1.7)
# майданчики на зовнішніх краях петель: конуси або сніжинка
for P in PATHS:
    if not P.get('padKind'): continue
    p0, p1 = P['marks']['pad']; s0, s1 = P['cum'][p0], P['cum'][p1]; L = s1 - s0
    if P['padKind'] == 'cones':
        row = 0; s = s0 + 0.3 * L
        while s <= s0 + 0.7 * L + 1e-3:
            i, f = frame_at(P, s)
            for q in range(-3, 4):
                x = (q + (0.5 if row % 2 else 0)) * 2.7
                if abs(x) > f['W'] - 1.5: continue
                peg(P, i, f, x, 0.0, 0.32, 0.65); cyl(bmd, f['p'] + f['R'] * x + f['U'] * 0.65, f['U'], 0.44, 0.06, 0.65, 'WN_Snow', seg=12)
            row += 1; s += 0.2 * L
    else:
        # сніжинка: крижана шестигранна шайба (у фізиці — циліндр) з обʼємною білою сніжинкою зверху
        i, f = frame_at(P, s0 + L / 2); PR = 1.9
        peg(P, i, f, 0.0, 0.0, PR, 1.1)   # у фізиці шайба вища за намальовану: кулька не заскакує на край і не вилітає за борт
        cyl(bmd, f['p'] + f['U'] * 0.5, f['U'], PR + 0.15, PR + 0.15, 0.5, 'WN_Crystal', seg=6, smooth_=False)
        for j in range(3):
            a = j * math.pi / 3 + math.pi / 6; ex = f['R'] * math.cos(a) + f['T'] * math.sin(a); ey = f['T'] * math.cos(a) - f['R'] * math.sin(a)
            fbox(bmd, f['p'] + f['U'] * 1.14, ex, ey, f['U'], 1.85, 0.17, 0.16, 'WN_Snow')
            for sgn in (-1, 1):
                for br in (-1, 1):   # гілочки на променях
                    b_ = a + br * math.pi / 4; bx = f['R'] * math.cos(b_) + f['T'] * math.sin(b_); by = f['T'] * math.cos(b_) - f['R'] * math.sin(b_)
                    fbox(bmd, f['p'] + f['U'] * 1.14 + ex * (1.15 * sgn) + bx * (0.3 * sgn), bx, by, f['U'], 0.34, 0.1, 0.14, 'WN_Snow')
# перемички між ярусами: три ряди конусів на всю ширину
for P in LINKS:
    for row, s in enumerate((6.0, 8.5, 11.0)):
        i, f = frame_at(P, s)
        for q in range(-3, 4):
            # крок = пів відстані між доріжками: в останньому ряду конус стоїть навпроти осі кожної доріжки й кожної перегородки —
            # жодна доріжка не має переваги
            x = (q + (0.5 if row % 2 else 0)) * (GAP / 2)
            if abs(x) > f['W'] - 1.3: continue
            peg(P, i, f, x, 0.0, 0.32, 0.65); cyl(bmd, f['p'] + f['R'] * x + f['U'] * 0.65, f['U'], 0.44, 0.06, 0.65, 'WN_Snow', seg=12)
# тунель: бірюзові стовпчики в ряд по центру (трохи в шаховому порядку)
kq = 0; s = s_tun0 + 0.6 + 9.0
while s < s_tun1 + 0.6 - 6.0:
    i, f = frame_at(final, s); x = 0.55 * (1 if kq % 2 else -1)
    peg(final, i, f, x, 0.0, 0.5, 0.8); cyl(bmd, f['p'] + f['R'] * x + f['U'] * 0.8, f['U'], 0.5, 0.5, 0.8, 'WN_Post', seg=18)
    cyl(bmd, f['p'] + f['R'] * x + f['U'] * 1.66, f['U'], 0.56, 0.56, 0.06, 'WN_Snow', seg=18)
    kq += 1; s += 9.5
# золоті лінії на стиках
for P, s in GOLD + [(chute, chute['L'] - 3.0), (final, 3.0), (final, s_tun0 + 0.6 - 0.8), (final, s_tun1 + 0.6 + 0.8), (final, s_ramp0 + 0.6)]:
    i, f = frame_at(P, s); fbox(bmd, f['p'] + f['U'] * 0.03, f['R'], f['T'], f['U'], f['W'] - f['Rf'] * 0.75, 0.14, 0.03, 'WN_Gold')
bmesh.ops.recalc_face_normals(bmd, faces=bmd.faces)
put('WN_Details', bmd)

# ── тіла обертання ──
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
def ring_tube(name, c, R, r, matn, z=0.0, N=96, M_=10):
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
def box(name, c, half, matn):
    b = bmesh.new(); bmesh.ops.create_cube(b, size=2.0)
    b.transform(Matrix.Translation(c) @ Matrix.Diagonal(Vector((half[0], half[1], half[2], 1))))
    for f in b.faces: f.material_index = MI[matn]
    return put(name, b)

# вирва над бункером стіни: крижана чаша зі скляним бортиком і засніженим обідком; горловина входить у бункер
FC = f0['p'] + f0['U'] * 3.25 + f0['T'] * 0.9
FUN = [(3.0, 0.0), (3.0, 3.0), (6.0, 6.2), (10.0, 8.8), (14.0, 10.8), (18.0, 12.2), (18.0, 15.0)]
EXIT_Y = FC.z - 0.3
fun_vis = FUN[:-1] + [(18.0, 12.35), (18.4, 12.35), (18.4, 10.4), (3.4, 2.6), (3.4, 0.0)]
lathe('WN_Funnel', FC, fun_vis, ['WN_Out'] + ['WN_Ice'] * (len(FUN) - 2) + ['WN_Lip', 'WN_Out', 'WN_Out', 'WN_Out', 'WN_Out'], uvk=(24.0, 6.0))
lathe('WN_FunnelGlass', FC, [(18.0, 12.3), (18.0, 15.0)], 'WN_Glass')
ring_tube('WN_FunnelRim', FC, 18.1, 0.22, 'WN_Lip', z=15.05)
ring_tube('WN_FunnelRim2', FC, 18.2, 0.2, 'WN_Gold', z=12.4, M_=8)

# контейнер на старті: скло, білі стійки, золоті торці, дно-ворота (GATE ховається на старті)
CZ = FC.z + 15.0 + 2.0; CH = 11.5; CWH = 6.5
box('WN_GATE', Vector((FC.x, FC.y, CZ - 0.2)), (CH + 0.3, CH + 0.3, 0.2), 'WN_Gate')
for nm, c, h in (('N', (0, CH + 0.15, CWH / 2), (CH + 0.3, 0.15, CWH / 2)), ('S', (0, -CH - 0.15, CWH / 2), (CH + 0.3, 0.15, CWH / 2)),
                 ('E', (CH + 0.15, 0, CWH / 2), (0.15, CH, CWH / 2)), ('W', (-CH - 0.15, 0, CWH / 2), (0.15, CH, CWH / 2))):
    box('WN_Box' + nm, Vector((FC.x + c[0], FC.y + c[1], CZ + c[2])), h, 'WN_Glass')
for sx in (-1, 1):
    for sy in (-1, 1):
        box('WN_BoxPost', Vector((FC.x + sx * (CH + 0.3), FC.y + sy * (CH + 0.3), CZ + CWH / 2)), (0.22, 0.22, CWH / 2 + 0.1), 'WN_Lip')
        box('WN_BoxCap', Vector((FC.x + sx * (CH + 0.3), FC.y + sy * (CH + 0.3), CZ + CWH + 0.25)), (0.3, 0.3, 0.12), 'WN_Gold')
    box('WN_BoxTopX', Vector((FC.x, FC.y + sx * (CH + 0.3), CZ + CWH)), (CH + 0.3, 0.14, 0.14), 'WN_Lip')
    box('WN_BoxTopY', Vector((FC.x + sx * (CH + 0.3), FC.y, CZ + CWH)), (0.14, CH + 0.3, 0.14), 'WN_Lip')

# ── фінішний острів ──
fe = final['fr'][-1]; th = Vector((1, 0, 0)); side = Vector((0, 1, 0))
BR = 8.0; BH = 2.2; BF = 5.5
BC = Vector((fe['p'].x, fe['p'].y, fe['p'].z - 0.7 - BH)) + th * (BR - 0.6)
BOWL = [(0.0, 0.0), (BF, 0.1), (BR, BH), (BR, BH + 1.2)]
TOPZ = BC.z + BH
bmi = bmesh.new()
def quad(bm_, pts_, matn, sm=False):
    f = bm_.faces.new([bm_.verts.new(p) for p in pts_]); f.material_index = MI[matn]; f.smooth = sm; return f
# квадратна заглиблена чаша з пологими стінками
cf = [BC + Vector((sx * BF, sy * BF, 0.1)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
ct = [BC + Vector((sx * BR, sy * BR, BH)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
quad(bmi, cf, 'WN_Ice')
for q in range(4): quad(bmi, [cf[q], ct[q], ct[(q + 1) % 4], cf[(q + 1) % 4]], 'WN_Ice')
# золоте сяйво по верхньому краю чаші
for q in range(4):
    a, b = ct[q], ct[(q + 1) % 4]; mid = (a + b) / 2; d_ = (b - a).normalized(); n_ = Vector((-d_.y, d_.x, 0))
    fbox(bmi, mid + Vector((0, 0, 0.07)) - n_ * 0.0, d_, n_, Vector((0, 0, 1)), BR + 0.22, 0.22, 0.09, 'WN_Gold')
# сніговий верх острова з квадратним вирізом під чашу
IR = 30.0; NA = 64
for q in range(4):
    a0 = math.radians(-135 + q * 90); arc = [BC + Vector((IR * math.cos(a0 + math.radians(90) * k / (NA // 4)), IR * math.sin(a0 + math.radians(90) * k / (NA // 4)), BH - 0.02)) for k in range(NA // 4 + 1)]
    c0 = ct[q] + Vector((0, 0, -0.02)); c1 = ct[(q + 1) % 4] + Vector((0, 0, -0.02))
    quad(bmi, [c0] + arc + [c1], 'WN_Snow')
bmi.normal_update()
for f in bmi.faces:
    if f.material_index in (MI['WN_Snow'], MI['WN_Ice']) and f.normal.z < 0: f.normal_flip()
put('WN_IslandTop', bmi)
lathe('WN_Island', Vector((BC.x, BC.y, TOPZ)), [(IR, -0.02), (IR + 0.8, -1.0), (IR - 1.5, -3.2), (IR - 8, -9.0), (IR - 18, -17.0), (4.0, -27.0), (0.0, -32.0)],
      ['WN_Snow', 'WN_Snow', 'WN_Out', 'WN_Out', 'WN_Out', 'WN_Out'], N=NA)
# сніговий насип під схилом приземлення
bms = bmesh.new(); lf = [f for f in final['fr'][:] if not f['open'] and f['inner'] == 'WN_Snow'][::3]
if lf[-1] is not final['fr'][-1]: lf.append(final['fr'][-1])
prev = None
for f in lf:
    wt = f['W'] + TH + 0.15; hgt = max(0.3, f['p'].z - TH - TOPZ)
    row_ = [f['p'] + f['R'] * (-wt) + f['U'] * (-TH - 0.02), f['p'] + f['R'] * wt + f['U'] * (-TH - 0.02)]
    gb = [Vector((f['p'].x, -(wt + hgt * 1.1), TOPZ - 0.05)), Vector((f['p'].x, wt + hgt * 1.1, TOPZ - 0.05))]
    # R = −y: «ліво» рамки — +y
    cur = (row_[0], row_[1], gb[0] if row_[0].y < 0 else gb[1], gb[1] if row_[1].y > 0 else gb[0])
    if prev:
        for (a, b, c_, d_) in ((prev[0], cur[0], cur[2], prev[2]), (prev[1], cur[1], cur[3], prev[3])): quad(bms, [a, b, c_, d_], 'WN_Snow', True)
    else: quad(bms, [cur[0], cur[1], cur[3], cur[2]], 'WN_Snow')
    prev = cur
bmesh.ops.recalc_face_normals(bms, faces=bms.faces)
put('WN_LandBank', bms)
# крижані шипи: частокіл по краю (нахилені назовні, наче корона) і кілька високих піків усередині
bmc = bmesh.new()
def crystal(base, axis, r, h):
    z = axis.normalized(); x = z.orthogonal().normalized(); y = z.cross(x)
    ring0 = [base + (x * math.cos(k * math.pi / 3) + y * math.sin(k * math.pi / 3)) * r for k in range(6)]
    ring1 = [base + z * (h * 0.55) + (x * math.cos(k * math.pi / 3 + 0.2) + y * math.sin(k * math.pi / 3 + 0.2)) * r * 0.78 for k in range(6)]
    tip = base + z * h + x * r * 0.15
    v0 = [bmc.verts.new(p) for p in ring0]; v1 = [bmc.verts.new(p) for p in ring1]; vt = bmc.verts.new(tip)
    for k in range(6):
        k1 = (k + 1) % 6
        f = bmc.faces.new((v0[k], v0[k1], v1[k1], v1[k])); f.material_index = MI['WN_Crystal']
        f = bmc.faces.new((v1[k], v1[k1], vt)); f.material_index = MI['WN_Crystal']
NSP = 46
for i in range(NSP):
    a = 2 * math.pi * i / NSP + random.uniform(-0.04, 0.04)
    if abs(math.atan2(math.sin(a - math.pi), math.cos(a - math.pi))) < 0.42: continue   # прохід для трампліна
    for rr, hh, rb in ((random.uniform(26.0, 28.6), random.uniform(7.0, 17.0), random.uniform(1.4, 2.6)), (random.uniform(22.5, 25.0), random.uniform(3.5, 8.0), random.uniform(0.9, 1.6))):
        out_ = Vector((math.cos(a), math.sin(a), 0)); tilt = random.uniform(0.12, 0.38)
        crystal(BC + out_ * rr + Vector((0, 0, BH - 0.8)), Vector((0, 0, 1)) * math.cos(tilt) + out_ * math.sin(tilt), rb, hh)
        a += random.uniform(-0.05, 0.05)
for a, rr, hh in ((0.55, 13.5, 14.0), (-0.6, 14.0, 11.0), (1.75, 14.5, 12.5), (-1.8, 13.5, 15.0), (0.0, 15.5, 9.0)):
    out_ = Vector((math.cos(a), math.sin(a), 0)); crystal(BC + out_ * rr + Vector((0, 0, BH - 0.8)), Vector((0, 0, 1)) * 0.97 + out_ * 0.24, 1.7, hh)
# бурульки-кристали під островом
for i in range(14):
    a = random.uniform(0, 2 * math.pi); rr = random.uniform(4, 22)
    crystal(BC + Vector((rr * math.cos(a), rr * math.sin(a), BH - 6 - (IR - rr) * 0.35)), Vector((random.uniform(-0.15, 0.15), random.uniform(-0.15, 0.15), -1)), random.uniform(1.5, 3.0), random.uniform(8, 18))
bmesh.ops.recalc_face_normals(bmc, faces=bmc.faces)
put('WN_Crystals', bmc)

# ── стеля швидкості й розгін ──
cap = []; boost = []
def rng(P, s0=None, s1=None):
    k = PATHS.index(P); a = 0 if s0 is None else frame_at(P, s0)[0]; b = len(P['fr']) - 1 if s1 is None else frame_at(P, s1)[0]
    return OFF[k] + a, OFF[k] + b
cap.append([*rng(wall), 11]); cap.append([*rng(chute), 12])
for P in LINKS: cap.append([*rng(P), 12.5])
for P in PATHS:
    if P.get('tier') is None: continue
    k = PATHS.index(P); nfr = len(P['fr']); cf = [13.0] * nfr
    if P['side'] and not P['marks'].get('arms'): cf = [11.5] * nfr   # кільця
    if P['side'] and P['marks'].get('arms'):
        # кути петель: на швидкості кулька по заокругленню дна вибігала на борт і перелітала його — у кутах стеля 9.5 м/с
        (a0, a1), (b0, b1) = P['marks']['arms']; p0, p1 = P['marks']['pad']; cu = P['cum']
        for (sa, sb) in ((0.0, cu[a0] + 1.0), (cu[a1] - 3.5, cu[p0] + 1.0), (cu[p1] - 3.5, cu[b0] + 1.0), (cu[b1] - 3.5, P['L'])):
            for i in range(max(0, int(sa / P['ds'])), min(nfr, int(sb / P['ds']) + 1)): cf[i] = 9.5
    i = 0
    while i < nfr:
        j = i
        while j + 1 < nfr and cf[j + 1] == cf[i]: j += 1
        cap.append([OFF[k] + i, OFF[k] + j, cf[i]]); i = j + 1
    if P['side'] and P['marks'].get('arms'):   # бічні петлі: золота смуга розгону на початку кожного плеча (після повороту кулька гальмує об борт)
        for (a0, a1) in P['marks']['arms']:
            s0 = P['cum'][a0] + 1.5; boost.append([*rng(P, s0, s0 + min(10.0, TIERS[P['tier']]['A'] - 6.0)), 0])
fs_ = lambda s: s + 0.6   # зсув на точку розгону попереду
cap.append([*rng(final, None, fs_(s_tun1)), 14]); cap.append([*rng(final, fs_(s_tun1) + 0.5, fs_(s_launch)), 15.2])
i_l = next(i for i, f in enumerate(final['fr']) if f['inner'] == 'WN_Snow' and not f['open'])
cap.append([OFF[PATHS.index(final)] + i_l + 8, OFF[PATHS.index(final)] + len(final['fr']) - 1, 9])
boost.append([*rng(final, fs_(s_ramp0) - 4.0, fs_(s_launch) - 0.5), 0])
print('LAUNCH', round(LX0, 1), round(LZ0, 1), 'land', i_l, 'of', len(final['fr']), 'BC', [round(v, 1) for v in BC])

# ── експорт фізики ──
def fr_json(P):
    fr = P['fr']
    d = dict(p=[C(f['p']) for f in fr], T=[C(f['T']) for f in fr], U=[C(f['U']) for f in fr], R=[C(f['R']) for f in fr],
             W=[round(f['W'], 3) for f in fr], H=[round(f['H'], 3) for f in fr], Rf=[round(f['Rf'], 3) for f in fr], open=[int(f['open']) for f in fr])
    if any(f['roof'] > 0 for f in fr): d['roof'] = [round(f['roof'], 3) for f in fr]
    return d
data = dict(version=2, ds=DS, ballR=0.5,
    paths=[dict(id=P['id'], frames=fr_json(P), next=P['next'], s0=round(P['s0'], 3), scale=round(P['scale'], 5)) for P in PATHS],
    funnel=dict(c=C(FC), prof=FUN, exitY=round(EXIT_Y, 3)),
    bowl=dict(c=C(BC), prof=BOWL),
    box=dict(c=C(Vector((FC.x, FC.y, CZ))), half=CH, h=CWH),
    pegs=[dict(p=C(p['p']), a=C(p['a']), r=round(p['r'], 3), h=round(p['h'], 3), i=p['i']) for p in pegs],
    posts=[dict(p=C(nz['p'] + Vector((0, 0, (nz['H'] + 0.06 - TH) / 2))), r=round(DIV + TH, 3), h=round((nz['H'] + 0.06 + TH) / 2, 3)) for nz in NOSES],
    # підказки камері «за лідером»: траса йде вздовж +x; стіну-пачинко показуємо спереду (ззаду її закриває сама плита);
    # кут вищий за звичайний — борти бічних петель не закривають кульку
    cam=dict(yaw=round(math.pi / 2, 4), pitch=0.9, dist=14,
             wall=dict(to=OFF[PATHS.index(chute)] + len(chute['fr']) - 14,
                       pos=C(wall['fr'][38]['p'] + wall['fr'][38]['U'] * 60 + Vector((0, 0, 8))), look=C(wall['fr'][36]['p']))),
    boost=boost, cap=cap, eliminate=1, theme='winter', pegsMove=0, pegWin=6, floorT=0.9, wallT=0.9, edgeT=1.2, maxPen=0.2)
with open(os.path.join(OUT, 'winter.json'), 'w') as fjs: json.dump(data, fjs, separators=(',', ':'))
for s_ in bpy.context.selected_objects: s_.select_set(False)
for o in col.objects: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'winter.glb'), export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'mb2_winter.blend'))
print('MB2 WINTER OK paths', len(PATHS), 'frames', NTOT, 'len', round(s_acc, 1), 'pegs', len(pegs), 'drop', round(Z0 - BC.z, 1),
      'glb', os.path.getsize(os.path.join(OUT, 'winter.glb')), 'json', os.path.getsize(os.path.join(OUT, 'winter.json')))
