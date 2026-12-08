# Друга половина br_island3.py (виконується через exec у тому ж просторі імен): рельєф, розстановка, експорт.
import numpy as np
from mathutils import noise

CELL = 16.0; HALF = 80.0; E = 104; N = 2 * E + 1
KIT_DIMS = json.load(open(os.path.join(ROOT, 'blender', 'br_kit_dims.json')))
PH_DIMS = json.load(open(os.path.join(ROOT, 'blender', 'br_phkit.json')))        # скановане каміння й пні (Poly Haven, CC0) — blender/br_phkit.py
KIT_DIMS.update(PH_DIMS)
PH_KIND = {'R_boulder1': 'rock', 'R_boulder2': 'rock', 'R_cliff1': 'rock', 'R_rock1': 'low', 'R_stump1': 'low'}
R2 = random.Random(77123)
def sstep(a, b, x): t = np.clip((x - a) / (b - a), 0.0, 1.0); return t * t * (3 - 2 * t)
def sst(a, b, x): t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def fbm(scale, octv=4, seed=0.0):
    out = np.empty((N, N), dtype=np.float32)
    for j in range(N):
        for i in range(N):
            out[j, i] = noise.fractal(Vector(((i - E) * scale + seed * 17.3, (j - E) * scale - seed * 9.1, seed * 3.7)), 1.0, 2.0, octv)
    return out
XX, YY = np.meshgrid(np.arange(-E, E + 1, dtype=np.float32), np.arange(-E, E + 1, dtype=np.float32))
def dist(c): return np.hypot(XX - c[0], YY - c[1])
def smooth(pts, step=0.5):
    """Catmull-Rom крізь точки → щільна ламана"""
    P_ = [Vector((p[0], p[1])) for p in pts]; P_ = [P_[0] * 2 - P_[1]] + P_ + [P_[-1] * 2 - P_[-2]]; out = []
    for i in range(1, len(P_) - 2):
        a, b, c, d = P_[i - 1], P_[i], P_[i + 1], P_[i + 2]; n = max(2, int((c - b).length / step))
        for k in range(n):
            t = k / n; t2 = t * t; t3 = t2 * t
            out.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3))
    out.append(P_[-2]); return out
def dfield(lines, maxd=14.0):
    """відстань кожної вершини сітки до ламаних (до maxd)"""
    D = np.full((N, N), maxd, dtype=np.float32); r = int(maxd) + 1
    for ln in lines:
        for p in ln:
            ci = int(round(p.x + E)); cj = int(round(p.y + E))
            i0 = max(0, ci - r); i1 = min(N, ci + r + 1); j0 = max(0, cj - r); j1 = min(N, cj + r + 1)
            if i0 >= i1 or j0 >= j1: continue
            d = np.hypot(XX[j0:j1, i0:i1] - p.x, YY[j0:j1, i0:i1] - p.y)
            D[j0:j1, i0:i1] = np.minimum(D[j0:j1, i0:i1], d)
    return D

# ── ключові місця (Blender: x — схід, y — північ) ──
VIL = (-54.0, -6.0); FARM = (-28.0, -26.0); HARB = (-56.0, -52.0); BAY = (-68.0, -68.0); BASE = (50.0, 50.0); MOUNT = (-42.0, 48.0)
CIRC = (46.0, -28.0); CRASH = (8.0, 52.0); THILL = (-8.0, -54.0); LIGHT = (88.0, -8.0); BEACH = (4.0, -69.0); KNOLL = (64.0, 17.0); POND = (-12.0, -33.0)
SPRING = (-22.0, 34.0)
RIVER = smooth([SPRING, (-10, 24), (4, 14), (16, 2), (20, -14), (12, -32), (16, -48), (26, -62), (30, -78), (33, -96)])
TRIB = smooth([(61, 2), (50, -2), (40, -8), (30, -12), (20, -14)])
PATHS = [smooth(p) for p in (
    [VIL, (-40, -13), FARM, (-14, -14), (-2, -4), (4, 2), (10, 8), (18, 16), (27, 30), (40, 42), (48, 48)],
    [(18, 16), (30, 13), (44, 13), KNOLL, (76, 4), (84, -7)],
    [(-2, -4), (0, -20), (2, -36), (0, -50), (4, -62), BEACH],
    [(0, -50), (-4, -52), THILL],
    [HARB, (-40, -46), (-22, -44), (-8, -42), (2, -36)],
    [VIL, (-58, -20), (-60, -36), HARB],
    [VIL, (-50, 8), (-40, 20), (-26, 30), (-10, 42), CRASH, (20, 40), (27, 30)],
    [(2, -36), (13.5, -38), (28, -34), CIRC, (52, -14), (45.5, -4.7), (42, 6), (44, 13)],
    [BEACH, (16, -70), (27.5, -68), (44, -62), (62, -46), (74, -28), (84, -11)],
)]
BRIDGES = [((10, 8), 3.5), ((13.5, -38), 3.5), ((45.5, -4.7), 3.0), ((27.5, -68), 3.6)]

# ── рельєф ──
print('terrain: noise…')
n_coast = fbm(0.018, 3, 1.0); n_low = fbm(0.03, 4, 2.0); n_mid = fbm(0.07, 4, 3.0); n_hi = fbm(0.22, 3, 4.0); n_col = fbm(0.045, 3, 5.0); n_edge = fbm(0.3, 2, 6.0)
p = 3.6
d = (np.abs(XX / 84.0) ** p + np.abs(YY / 84.0) ** p) ** (1 / p)
s = 84.0 * (1 - d) + 6.5 * n_coast + 1.2 * n_mid          # «глибина всередину суші»: >0 — суша
def smin(a, b, k): h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
s = smin(s, dist(BAY) - 15.5, 5.0)                           # бухта гавані
s = smin(s, dist((84, 84)) - 9.0, 6.0)                       # зрізаний північно-східний кут
s = smax(s, 8.0 - dist(LIGHT), 4.0)                          # мис маяка
for c, r in (((-96, 44), 5.5), ((30, -97), 5.5), ((97, 58), 4.5), ((-60, -97), 4.0)): s = np.maximum(s, r - dist(c))   # острівці
inland = sstep(3.0, 13.0, s)
h = np.where(s > 0, 1.55 * sstep(0.0, 7.0, s), np.maximum(-4.0, s * 0.5))
h = h + inland * (0.45 * n_low + 0.12 * n_mid)
# гора
rm = dist(MOUNT)
hm = 13.5 * np.exp(-(rm / 14.5) ** 2) * (0.85 + 0.45 * n_mid) + 3.6 * np.exp(-(rm / 25.0) ** 2) + 1.3 * np.exp(-(rm / 15.0) ** 2) * np.abs(n_hi)
h = h + hm * sstep(1.0, 10.0, s)
# пологі пагорби з рівною верхівкою
for c, r0, r1, top in ((CIRC, 8.0, 15.0, 4.6), (THILL, 6.5, 13.0, 4.3), (KNOLL, 7.0, 16.0, 3.9), ((-66, 26), 5.0, 12.0, 3.4), ((26, 70), 6.0, 13.0, 3.2)):
    k = sstep(r1, r0, dist(c) + 1.2 * n_mid); h = h + (top - 1.6) * k * sstep(2.0, 9.0, s)
# плато бази: рівний верх, круті скелясті краї
pm = sstep(20.5, 16.5, dist(BASE) + 1.6 * n_mid)
h = h * (1 - pm) + 5.3 * pm
# зʼїзд на плато
A_ = Vector((27.0, 30.0)); B_ = Vector((40.5, 42.5)); ab = B_ - A_; L_ = ab.length
tt = np.clip(((XX - A_.x) * ab.x + (YY - A_.y) * ab.y) / (L_ * L_), 0, 1)
dr_ = np.hypot(XX - (A_.x + ab.x * tt), YY - (A_.y + ab.y * tt))
ramp = sstep(4.2, 2.4, dr_); h = h * (1 - ramp) + (1.7 + (5.3 - 1.7) * sstep(0.1, 0.95, tt)) * ramp
# річка, притока, ставки
D_riv = dfield([RIVER]); D_tri = dfield([TRIB])
wr = 2.7; wt = 2.0
kr = np.maximum(sstep(wr + 3.2, wr, D_riv), sstep(wt + 2.8, wt, D_tri))
kr = np.maximum(kr, sstep(8.0, 4.6, dist(POND) + 0.8 * n_mid)); kr = np.maximum(kr, sstep(6.8, 3.8, dist(SPRING)))
h = h * (1 - kr) + (-1.45) * kr
# легке згладжування (скелі лишаються: один прохід 3×3)
hp = np.pad(h, 1, mode='edge'); hb = sum(hp[1 + dj:N + 1 + dj, 1 + di:N + 1 + di] for dj in (-1, 0, 1) for di in (-1, 0, 1)) / 9.0
h = h * 0.45 + hb * 0.55
h = np.maximum(h, -4.0).astype(np.float32)
gy, gx = np.gradient(h); slope = np.hypot(gx, gy)
D_path = dfield(PATHS, 8.0)
print('terrain: h', float(h.min()), float(h.max()), 'land', float((h > 0.1).mean()))
def Hs(x, y):
    fx = min(max(x + E, 0), N - 1.001); fy = min(max(y + E, 0), N - 1.001); i = int(fx); j = int(fy); tx = fx - i; ty = fy - j
    return float((h[j, i] * (1 - tx) + h[j, i + 1] * tx) * (1 - ty) + (h[j + 1, i] * (1 - tx) + h[j + 1, i + 1] * tx) * ty)
def Fs(F, x, y):
    i = int(round(min(max(x + E, 0), N - 1))); j = int(round(min(max(y + E, 0), N - 1))); return float(F[j, i])

# ── кольори рельєфу ──
def C3(c): return np.array(c, dtype=np.float32)
def mixa(a, b, t): return a * (1 - t[..., None]) + b * t[..., None]
col = np.empty((N, N, 3), dtype=np.float32)
g_base = C3((0.155, 0.33, 0.075)); g_light = C3((0.235, 0.40, 0.105)); g_dark = C3((0.10, 0.255, 0.075))
col[:] = g_base
col = mixa(col, g_light, np.clip(n_col * 0.9 + 0.25, 0, 1) * 0.75)
col = mixa(col, g_dark, np.clip(-n_col * 0.9 + 0.1, 0, 1) * 0.6)
w_forest = sstep(18.0, 44.0, YY + 0.25 * XX + 8 * n_low)
col = mixa(col, C3((0.095, 0.235, 0.09)), w_forest * 0.62)                    # північ — темний хвойний ліс
col = mixa(col, C3((0.40, 0.36, 0.11)), sstep(30.0, 12.0, dist(KNOLL) + 6 * n_low) * 0.8)                         # осінній гай
col = mixa(col, C3((0.40, 0.41, 0.14)), sstep(-34.0, -62.0, YY - 0.55 * XX + 10 * n_low) * 0.7)                   # сухий південний схід
col = mixa(col, C3((0.25, 0.43, 0.11)), sstep(30.0, 14.0, dist(VIL) + 5 * n_low) * 0.55)                          # соковита трава біля села
col = col * (1 + 0.07 * n_hi[..., None])
path = sstep(2.7, 1.3, D_path + 0.55 * n_edge)
col = mixa(col, C3((0.56, 0.41, 0.20)), path * 0.95)
w_dirt = path * 0.95
_w = sstep(10.5, 7.5, dist(VIL) + 1.5 * n_edge) * 0.9; w_dirt = np.maximum(w_dirt, _w)
col = mixa(col, C3((0.60, 0.50, 0.30)), _w)                         # площа села
_w = pm * sstep(-0.2, 0.25, n_mid + 0.25) * 0.85; w_dirt = np.maximum(w_dirt, _w)
col = mixa(col, C3((0.50, 0.45, 0.31)), _w)                              # утоптаний ґрунт бази
col = mixa(col, C3((0.33, 0.31, 0.29)), sstep(9.5, 6.5, dist((56.0, 44.0))) * 0.5)
_w = sstep(7.5, 2.5, dist(CRASH) + 1.5 * n_edge) * 0.8; w_dirt = np.maximum(w_dirt, _w)
col = mixa(col, C3((0.15, 0.13, 0.10)), _w)                        # згарище біля літака
w_dirt = np.maximum(w_dirt, kr * 0.9)
col = mixa(col, C3((0.50, 0.41, 0.22)), kr * 0.9)                                                                   # береги річки
sand = C3((0.74, 0.56, 0.25)); wet = C3((0.62, 0.48, 0.24)); bed = C3((0.80, 0.66, 0.36))
w_sand = sstep(1.25, 0.8, h + 0.12 * n_hi)
col = mixa(col, sand, w_sand)
col = mixa(col, wet, sstep(0.3, 0.0, h))
col = mixa(col, bed, sstep(-0.5, -2.2, h))
rock = C3((0.25, 0.235, 0.21)); rock2 = C3((0.38, 0.36, 0.33))
rk = np.maximum(sstep(0.62, 1.0, slope) * sstep(0.4, 1.2, h), sstep(5.6, 8.2, h + 1.2 * n_mid) * sstep(34.0, 24.0, rm))
col = mixa(col, mixa(np.broadcast_to(rock, col.shape).copy(), rock2, np.clip(n_hi * 0.8 + 0.4, 0, 1)), rk)
w_snow = sstep(11.0, 13.2, h + 1.4 * n_hi) * sstep(30.0, 20.0, rm)
col = mixa(col, C3((0.90, 0.93, 0.97)), w_snow)               # сніжна шапка
col = np.clip(col, 0, 1)

# ── меш рельєфу ──
TERR = bpy.data.collections.new('BR_Island3'); SC.collection.children.link(TERR)
me = bpy.data.meshes.new('BR_Terrain')
verts = [(float(XX[j, i]), float(YY[j, i]), float(h[j, i])) for j in range(N) for i in range(N)]
faces = [(j * N + i, j * N + i + 1, (j + 1) * N + i + 1, (j + 1) * N + i) for j in range(N - 1) for i in range(N - 1)]
me.from_pydata(verts, [], faces); me.update()
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
flat = np.concatenate([col.reshape(-1, 3), np.ones((N * N, 1), dtype=np.float32)], axis=1).reshape(-1)
ca.data.foreach_set('color', flat)
me.color_attributes.active_color = ca
# ваги текстур рельєфу (трава → ліс → ґрунт → пісок → скеля → сніг, змішуються по черзі) — трьома UV-шарами;
# v зберігаємо перевернутим: експортер glTF робить v' = 1 − v
_li = np.empty(len(me.loops), dtype=np.int32); me.loops.foreach_get('vertex_index', _li)
for _nm, _a, _b in (('W_rock_sand', rk, w_sand), ('W_dirt_snow', w_dirt, w_snow), ('W_forest', w_forest * 0.9, np.zeros_like(rk))):
    _uv = me.uv_layers.new(name=_nm)
    _d = np.stack([np.clip(_a, 0, 1).reshape(-1)[_li], 1.0 - np.clip(_b, 0, 1).reshape(-1)[_li]], axis=1).astype(np.float32).reshape(-1)
    _uv.data.foreach_set('uv', _d)
for poly in me.polygons: poly.use_smooth = True
TM = bpy.data.materials.new('BR_TerrainMat'); TM.use_nodes = True
_tb = next(n for n in TM.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); _ta = TM.node_tree.nodes.new('ShaderNodeVertexColor'); _ta.layer_name = 'Col'
TM.node_tree.links.new(_ta.outputs['Color'], _tb.inputs['Base Color']); _tb.inputs['Roughness'].default_value = 0.95
me.materials.append(TM)
terrain = bpy.data.objects.new('BR_Terrain', me); TERR.objects.link(terrain)

# ── розстановка ──
place = []; foot = []; occ = {}
def kit_r(proto, sc):
    if proto in MODELS: f = MODELS[proto][2]; return (f or 0) * sc
    d_ = KIT_DIMS.get(proto); return 0.36 * math.hypot(d_[0], d_[1]) * sc if d_ else 0.5 * sc
def occ_add(x, y, r):
    occ.setdefault((int(x // 6), int(y // 6)), []).append((x, y, r))
def occ_free(x, y, r):
    cx, cy = int(x // 6), int(y // 6)
    for a in range(cx - 2, cx + 3):
        for b in range(cy - 2, cy + 3):
            for (ox, oy, orr) in occ.get((a, b), ()):
                if (ox - x) ** 2 + (oy - y) ** 2 < (orr + r) ** 2: return False
    return True
def put(proto, x, y, rot=0.0, sc=1.0, z=None, dz=0.0, solid=True, r=None, check=False):
    rr = kit_r(proto, sc) if r is None else r
    if check and not occ_free(x, y, max(rr, 0.4)): return False
    zz = (Hs(x, y) if z is None else z) + dz
    place.append([proto, round(x, 2), round(zz, 2), round(-y, 2), round(rot % math.tau, 3), round(sc, 3)])
    if rr > 0.05: occ_add(x, y, rr)
    if solid and rr > 0.35: foot.append([round(x, 1), round(-y, 1), round(rr, 2)])
    return True
def rel(c, dx, dy, a=0.0): ca_, sa_ = math.cos(a), math.sin(a); return (c[0] + dx * ca_ - dy * sa_, c[1] + dx * sa_ + dy * ca_)
def face(p_, target): return math.atan2(target[1] - p_[1], target[0] - p_[0])
def rnd(a, b): return a + (b - a) * R2.random()

# мости — уздовж стежки (вісь моста — локальна x)
def path_dir(pt):
    best = None
    for ln in PATHS:
        for k in range(len(ln) - 1):
            dd = (ln[k].x - pt[0]) ** 2 + (ln[k].y - pt[1]) ** 2
            if best is None or dd < best[0]: best = (dd, ln[k + 1] - ln[k])
    v = best[1]; return math.atan2(v.y, v.x)
# Міст «сідає» на обидва береги (щоб на нього заходили пішки, без уступу в метр): шукаємо русло вздовж осі, центруємо міст
# по ньому, довжину беремо «русло + 1.1 м на кожен берег», висоту — щоб крайні колоди були трохи вище берегів.
# 3.21 — довжина моделі моста, 0.374 — верх крайніх колод (обидва числа — у власних одиницях моделі).
for (bp, bs) in BRIDGES:
    a = path_dir(bp); ca_, sa_ = math.cos(a), math.sin(a)
    hb = lambda t: Hs(bp[0] + ca_ * t, bp[1] + sa_ * t)
    t0 = min((k * 0.25 for k in range(-24, 25)), key=hb); tl = tr = t0
    while tl > -16 and hb(tl) < 1.15: tl -= 0.05
    while tr < 16 and hb(tr) < 1.15: tr += 0.05
    bs = (tr - tl + 2.2) / 3.21; tc = (tl + tr) / 2
    put('L_bridge', bp[0] + ca_ * tc, bp[1] + sa_ * tc, a, bs / 4.065, z=max(0.3, max(hb(tl - 1.1), hb(tr + 1.1)) + 0.12 - 0.374 * bs), r=1.0, solid=False)

# село
put('L_well', *VIL)
ring = [('L_hall', 15.0, 1.9, 1.0), ('L_house_a', 12.5, 0.75, 1.0), ('L_house_b', 12.5, -0.35, 1.0), ('L_house_c', 12.5, 3.05, 1.0), ('L_barn', 13.0, 4.1, 1.0),
        ('L_house_a', 13.0, -1.5, 1.0), ('L_house_b', 21.0, 2.5, 1.0), ('L_house_a', 21.5, 1.3, 1.0), ('L_house_c', 21.5, 3.7, 1.0), ('L_house_b', 21.5, -0.9, 1.0)]
for (pr, r, a, sc) in ring:
    q = rel(VIL, r * math.cos(a), r * math.sin(a))
    if Fs(D_path, *q) < 3.5: q = rel(VIL, (r + 3.5) * math.cos(a + 0.22), (r + 3.5) * math.sin(a + 0.22))
    put(pr, q[0], q[1], face(q, VIL) + math.pi / 2, sc)
for (dx, dy, a) in ((4.5, 3.5, 2.6), (-4.0, -4.5, -0.6)): q = rel(VIL, dx, dy); put('L_stall', q[0], q[1], a)
for k in range(7): a = k / 7 * math.tau + 0.3; q = rel(VIL, 7.2 * math.cos(a), 7.2 * math.sin(a)); put('L_lamp', q[0], q[1], face(q, VIL), check=True)
put('L_cart', *rel(VIL, -2.5, 5.0), 0.8); put('L_crates_b', *rel(VIL, 5.5, -3.0), 0.4, 1.3); put('L_signpost', *rel(VIL, 8.5, -1.5), 0.5); put('L_barrel', *rel(VIL, 3.8, -5.2), 0, 1.2)
put('L_haybale', *rel(VIL, -6.5, 2.0), 0.5); put('L_haybale', *rel(VIL, -7.6, 3.3), 1.9); put('L_pumpkins', *rel(VIL, 6.0, 6.5), 0.2)
for k in range(9): a = 0.5 + k * 0.7; q = rel(VIL, 26.0 * math.cos(a) + rnd(-2, 2), 26.0 * math.sin(a) + rnd(-2, 2)); put('L_tree_pk', q[0], q[1], rnd(0, 6), rnd(0.9, 1.25), check=True) if Hs(*q) > 1.0 and Fs(D_path, *q) > 3 else None

# ферма: вітряк, поля, тюки, пугало, паркан
MILL0 = (FARM[0] - 9.0, FARM[1] + 8.5)                                  # старе місце (лопаті різали хату) — лишається лише для сталості випадкових чисел
MILL = (FARM[0] - 5.5, FARM[1] + 11.5)
put('L_mill', MILL[0], MILL[1], 0.0, 1.0)
place.append(['L_millblades', round(MILL[0], 2), round(Hs(*MILL) + 7.0, 2), round(-(MILL[1] - 2.95), 2), 0.0, 1.0])
FX0, FY0 = -44.0, -32.0; crops = ['L_field_wheat', 'L_field_cab', 'L_field_tom', 'L_field_cab', 'L_field_wheat', 'L_field_tom']
for k in range(6):
    fx = FX0 + (k % 3) * 9.2; fy = FY0 - (k // 3) * 7.2
    put(crops[k], fx, fy, 0.0, 1.0, z=max(Hs(fx - 3, fy - 2), Hs(fx + 3, fy + 2), Hs(fx - 3, fy + 2), Hs(fx + 3, fy - 2)) + 0.02, r=4.2, solid=False)
for k in range(8): put('L_fence', FX0 - 5.5 + k * 4.0 + 1.4, FY0 + 4.4, 0.0, check=False)
for k in range(4): put('L_fence', FX0 - 5.4, FY0 + 2.2 - k * 4.0, math.pi / 2)
put('L_scarecrow', FX0 + 4.6, FY0 - 3.6, -0.4); put('L_cabin_r', FARM[0] + 7.5, FARM[1] - 5.5, 2.6)
for (dx, dy) in ((-3, 6), (-1.2, 6.8), (-2.2, 8.2), (20, -16.5), (22, -17.5), (5, 5)): put('L_haybale', FX0 + 9 + dx, FY0 + dy, rnd(0, 3), check=True)
put('L_cart', FARM[0] + 3.5, FARM[1] + 4.0, 2.2, check=True); put('L_pumpkins', FARM[0] + 10.5, FARM[1] - 1.5, 1.0, check=True); put('L_pumpkins', FARM[0] + 12.0, FARM[1] - 3.0, 2.0, check=True)
for sx in (-3.2, 0.0, 3.2): occ_add(MILL[0] + sx, MILL[1] - 2.95, 2.4)       # коло лопатей — без дерев
for k in range(7):
    a = k * 0.9; ox = rnd(-1, 1); oy = rnd(-1, 1)
    qo = (MILL0[0] + 8.5 * math.cos(a) + ox, MILL0[1] + 8.5 * math.sin(a) + oy); q = (MILL[0] + 8.5 * math.cos(a) + ox, MILL[1] + 8.5 * math.sin(a) + oy)
    if Fs(D_path, *qo) > 3:                                                  # рішення — за старим місцем: кількість випадкових чисел не змінюється
        r1 = rnd(0, 6); r2 = rnd(0.9, 1.2)
        if Fs(D_path, *q) > 3: put('L_birch', q[0], q[1], r1, r2, check=True)

# гавань: причал у бухту, човни, хатини, вантаж
hd = Vector((BAY[0] - HARB[0], BAY[1] - HARB[1])).normalized(); hp_ = Vector((-hd.y, hd.x))
shore = None
for t in range(0, 300):
    q = Vector(HARB) + hd * (t * 0.1)
    if Hs(q.x, q.y) < 0.35: shore = q; break
ps = shore - hd * 1.6; pa = math.atan2(hd.y, hd.x)
put('L_pier', ps.x, ps.y, pa, 1.0, z=0.05, r=0.0, solid=False)
for (t, side, pr, da) in ((6.0, 2.6, 'L_boat', 0.15), (10.5, -2.7, 'L_boat2', 3.0), (19.0, 4.6, 'L_boat', 1.3)):
    q = ps + hd * t + hp_ * side; put(pr, q.x, q.y, pa + da, 1.0, z=0.02, r=0.0, solid=False)
q = ps + hd * 24 + hp_ * (-7); put('L_sailboat', q.x, q.y, pa + 0.9, 1.0, z=0.0, r=0.0, solid=False)
q = ps + hd * 15 + hp_ * 9; put('L_buoy', q.x, q.y, 0, 1.0, z=0.0, r=0.0, solid=False)
for (dx, dy, pr, a, sc) in ((6.5, 4.0, 'L_cabin_g', 3.9, 1.0), (-7.0, 6.5, 'L_cabin_r', 5.3, 1.0), (1.0, -4.5, 'L_stall', 0.9, 1.0), (4.5, -2.5, 'L_crate', 0.3, 1.2), (5.6, -1.4, 'L_crate', 1.1, 1.0),
                         (3.2, -1.2, 'L_barrel', 0, 1.1), (-3.0, -3.0, 'L_crates_a', 0.7, 1.4), (-1.5, 2.0, 'L_signpost', 1.2, 1.0), (2.5, 1.0, 'L_lamp', 4.0, 1.0), (-5.0, -1.0, 'L_lamp', 5.2, 1.0),
                         (-4.2, 1.8, 'L_log', 0.4, 1.0), (-4.0, 2.6, 'L_log', 0.5, 0.9), (7.5, -3.8, 'L_boat2', 2.0, 1.0)):
    q = rel(HARB, dx, dy); put(pr, q[0], q[1], a, sc, check=False) if Hs(*q) > 0.5 else None

# військова база на плато
for (dx, dy, pr, a, sc) in ((4.0, 8.5, 'T_struct1', math.pi, 1.0), (-8.0, 5.5, 'T_struct2', 0.26, 0.82), (6.0, -6.0, 'L_helipad', 0.3, 1.0), (11.0, 3.5, 'L_radiomast', 0.5, 1.0),
                         (-4.0, -6.5, 'T_container', 1.57, 1.3), (-4.5, -2.0, 'T_containerlong', 1.57, 1.2), (1.5, 1.0, 'T_tank', -0.5, 1.3), (-11.0, -3.0, 'Tent', 1.57, 1.25),
                         (-11.5, 1.5, 'Tent', 1.57, 1.25), (-1.0, -11.5, 'Tent', 0.0, 1.25), (9.5, 10.5, 'T_watertank', 0, 1.2), (0.0, -3.2, 'L_flag', 0, 1.0), (-2.5, 4.5, 'T_car', 1.2, 1.0),
                         (2.5, -9.5, 'T_sack', 1.9, 1.0), (-7.5, -10.0, 'T_sack', 0.6, 1.0), (12.5, -2.0, 'T_sack', 2.6, 1.0), (4.5, 3.5, 'L_crate', 2.0, 1.3), (5.8, 4.4, 'L_crate', 0.4, 1.1),
                         (-0.5, 10.5, 'L_crates_a', 3.4, 1.4), (7.5, 0.5, 'T_pallet', 2.3, 1.2), (8.5, -0.8, 'L_barrel', 0, 1.2), (9.3, 0.2, 'L_barrel', 0, 1.2), (-6.0, 11.5, 'T_tires', 0.4, 1.0),
                         (-13.0, 8.5, 'L_watchtower', 0.8, 1.0), (13.0, -8.5, 'L_watchtower', 3.9, 1.0), (-9.3, -8.2, 'T_barrier', 2.36, 0.9), (-13.5, -6.5, 'L_crates_b', 5.2, 1.3)):
    q = rel(BASE, dx, dy); put(pr, q[0], q[1], a, sc)

# камʼяне коло на пагорбі
put('L_altar', *CIRC, 0.3)
for k in range(9):
    a = k / 9 * math.tau + 0.2; q = rel(CIRC, 5.4 * math.cos(a), 5.4 * math.sin(a))
    put('L_dolmen' if k == 2 else ('L_menhir' if k % 2 else 'L_menhir2'), q[0], q[1], a + math.pi / 2 + rnd(-0.2, 0.2), rnd(0.9, 1.15))
for k in range(9): a = k * 0.72; q = rel(CIRC, rnd(7.5, 9.5) * math.cos(a), rnd(7.5, 9.5) * math.sin(a)); put('L_mushrooms' if k % 2 else 'L_flowers_p', q[0], q[1], rnd(0, 6), rnd(0.9, 1.4), check=True)

# місце падіння літака + табір
put('L_planewreck', *CRASH, 0.7)
for (dx, dy, pr, a, sc) in ((9.5, -3.5, 'L_tent_o', 0.5, 1.0), (10.5, 2.5, 'L_tent_t', -0.4, 1.0), (6.5, -0.5, 'L_campfire', 0, 1.0), (5.0, -2.2, 'L_log', 2.4, 0.9), (5.4, 1.6, 'L_log', 0.6, 0.9),
                         (-6.5, 4.0, 'L_dead', 0.3, 1.2), (-4.0, -6.0, 'L_dead', 2.0, 1.0), (1.5, 8.0, 'L_dead', 4.0, 1.1), (8.0, 5.0, 'L_crate', 0.8, 1.1), (-7.5, -1.5, 'L_rock_a', 1.0, 1.0)):
    q = rel(CRASH, dx, dy); put(pr, q[0], q[1], a, sc)

# стара вежа на пагорбі
put('L_keep', *THILL, 0.4, 1.0); put('L_flag', *rel(THILL, 3.6, 1.5), 0.6)
for k in range(8): a = k / 8 * math.tau; q = rel(THILL, 6.2 * math.cos(a), 6.2 * math.sin(a)); put(['R_boulder1', 'R_rock1', 'R_boulder2', 'R_rock1'][k % 4], q[0], q[1], rnd(0, 6), rnd(1.2, 1.9) * 0.6, dz=-0.2, check=True)

# маяк на мисі
put('L_lighthouse', LIGHT[0] + 0.5, LIGHT[1], 2.2, 1.0)
for (dx, dy, pr, sc) in ((7.5, 5.5, 'L_searock', 1.0), (9.0, -4.5, 'L_searock', 0.8), (2.0, -9.0, 'L_searock', 0.9), (-2.5, 8.5, 'L_rock_c', 0.8), (12.0, 1.0, 'L_buoy', 1.0), (-5.5, -4.0, 'L_boat', 1.0)):
    q = rel(LIGHT, dx, dy); w_ = Hs(*q) < 0.2; put(pr, q[0], q[1], rnd(0, 6), sc, z=(-0.1 if pr == 'L_searock' else 0.0) if w_ else None, r=0.0 if w_ else None, solid=not w_)

# південний пляж: табір, човни, пальми
for (dx, dy, pr, a, sc) in ((-5.0, 3.0, 'L_tent_t', 0.4, 1.0), (4.5, 3.5, 'L_tent_o', -0.3, 1.0), (0.0, 0.5, 'L_campfire', 0, 1.0), (-1.8, -1.0, 'L_log', 0.9, 0.9), (1.9, -0.9, 'L_log', 2.3, 0.9),
                         (7.5, -3.0, 'L_boat', 0.5, 1.0), (-8.0, -3.2, 'L_boat2', 2.8, 1.0), (9.5, 4.5, 'L_signpost', 2.0, 1.0), (-9.5, 5.5, 'L_crate', 0.5, 1.1)):
    q = rel(BEACH, dx, dy); put(pr, q[0], q[1], a, sc)
put('L_chest', 30.0, -97.0, 0.6, 1.3); put('L_palm', 28.0, -96.0, 1.0, 1.2); put('L_palm', 32.2, -98.2, 4.0, 1.0)
put('L_palm', -96.5, 45.0, 2.0, 1.2); put('L_palm', -94.2, 42.8, 5.0, 1.0); put('L_rock_c', 97.0, 58.0, 0.5, 1.0); put('L_palm', -60.0, -97.0, 3.0, 1.1); put('L_rock_a', -61.5, -96.0, 1.0, 1.0)
put('L_shipwreck', -89.0, 52.0, 0.9, 1.0, z=0.0, r=0.0, solid=False)

# осінній пагорб, джерело, вежі
put('L_tree_big', *KNOLL, 0.4, 1.25); put('L_log', *rel(KNOLL, 4.0, -2.5), 0.6); put('L_lamp', *rel(KNOLL, -3.5, -3.5), 0.9); put('L_watchtower', *rel(KNOLL, 7.5, 7.0), 0.6)
put('L_cabin_g', SPRING[0] - 10.5, SPRING[1] - 5.5, 0.7); put('L_watchtower', -66.0, 26.0, 2.0); put('L_watchtower', 26.0, 70.0, 4.4); put('L_cabin_g', 20.0, 64.0, 5.0); put('L_campfire', 23.5, 61.0, 0)
put('L_watchtower', 70.0, -36.0, 3.0)
# прапор на вершині гори
pj, pi_ = np.unravel_index(int(np.argmax(h)), h.shape); PEAK = (float(pi_ - E), float(pj - E)); put('L_flag', PEAK[0], PEAK[1], 0.3, 1.3)

# зарезервовані кола (без випадкової рослинності)
KEEP = [(VIL, 11.0), (BASE, 3.0), (CIRC, 6.5), (CRASH, 6.0), (HARB, 6.0), (BEACH, 4.5), (MILL0, 4.0)]
def blocked(x, y, pad=0.0):
    if Fs(D_path, x, y) < 2.8 + pad or Fs(D_riv, x, y) < wr + 2.2 or Fs(D_tri, x, y) < wt + 2.0: return True
    if FX0 - 6 < x < FX0 + 24 and FY0 - 12 < y < FY0 + 5.5: return True
    for c, r in KEEP:
        if (x - c[0]) ** 2 + (y - c[1]) ** 2 < r * r: return True
    return False
def nz(F, x, y): return Fs(F, x, y)

# дерева — за «біомами»
cnt = {}
def tree_at(x, y):
    hh = Hs(x, y); sl = Fs(slope, x, y); dm = math.hypot(x - MOUNT[0], y - MOUNT[1])
    if hh < 0.7 or sl > 0.95: return None
    dk = math.hypot(x - KNOLL[0], y - KNOLL[1]); grove = nz(n_low, x, y) + 0.5 * nz(n_mid, x, y)
    onbase = math.hypot(x - BASE[0], y - BASE[1]) < 19
    if onbase: return None
    if dm < 30 and hh > 4.2:
        if hh > 11.5: return None
        return ('L_pine_s', 3.4) if hh > 7.5 else (R2.choice(['L_pine_a', 'L_pine_b', 'L_pine_c', 'L_pine_s']), 3.0)
    if hh < 1.35:                                                           # пляж
        if y < -40 or x < -60 or R2.random() < 0.25: return ('L_palm', 5.0) if R2.random() < 0.55 else None
        return None
    if y - 0.55 * x < -58 + 8 * nz(n_low, x, y):                            # сухий південний схід
        r_ = R2.random(); return ('R_rock1', 5.5) if r_ < 0.1 else ('R_rock2', 5.5) if r_ < 0.2 else ('L_dead', 6.0) if r_ < 0.4 else ('L_palm', 5.5) if r_ < 0.55 else None
    if dk < 25 + 5 * nz(n_low, x, y): return (R2.choice(['L_tree_or', 'L_tree_ye', 'L_tree_re', 'L_tree_or', 'L_tree_ye']), 3.4) if grove > -0.35 else None
    if y + 0.25 * x > 30 + 8 * nz(n_low, x, y): return (R2.choice(['L_pine_a', 'L_pine_b', 'L_pine_c', 'L_pine_a', 'L_tree_b']), 2.9) if grove > -0.5 else None
    if grove < 0.02: return (R2.choice(['L_tree_a', 'L_birch', 'L_tree_d']), 4.2) if R2.random() < 0.045 else None   # луки: поодинокі дерева
    r_ = R2.random()
    return (('L_tree_big', 5.0) if r_ < 0.05 else (R2.choice(['L_tree_a', 'L_tree_b', 'L_tree_c', 'L_tree_d', 'L_tree_a', 'L_birch']), 3.3))
for _ in range(70000):
    x = rnd(-100, 100); y = rnd(-100, 100)
    if blocked(x, y): continue
    t = tree_at(x, y)
    if not t: continue
    sc = rnd(0.85, 1.3) * (1.15 if t[0].startswith('L_pine') else 1.0)
    if put(t[0], x, y, rnd(0, math.tau), sc, dz=-0.05, r=t[1] / 2, check=True): cnt[t[0]] = cnt.get(t[0], 0) + 1

# каміння: гора, скелі, береги
def scatter(n, fn, tries=40):
    k = 0; t = 0
    while k < n and t < n * tries:
        t += 1; x = rnd(-100, 100); y = rnd(-100, 100); res = fn(x, y)
        if not res: continue
        pr, sc, kw = res
        if put(pr, x, y, rnd(0, math.tau), sc, check=True, **kw): k += 1; cnt[pr] = cnt.get(pr, 0) + 1
def f_mrock(x, y):
    hh = Hs(x, y); dm = math.hypot(x - MOUNT[0], y - MOUNT[1])
    if dm > 28 or hh < 4 or blocked(x, y): return None
    if hh > 10: return ('L_rock_snow', rnd(0.8, 1.5), dict(dz=-0.3))
    pr = R2.choice(['R_boulder1', 'R_boulder2', 'R_boulder1', 'R_boulder2', 'R_rock1', 'R_cliff1'])
    return (pr, rnd(0.75, 1.1) if pr == 'R_cliff1' else rnd(0.8, 1.5), dict(dz=-0.45 if pr == 'R_cliff1' else -0.25))
scatter(54, f_mrock, 500)
def f_rock(x, y):
    hh = Hs(x, y)
    if hh < 0.4 or blocked(x, y) or Fs(slope, x, y) > 1.2: return None
    pr = R2.choice(['R_rock1', 'R_rock1', 'R_rock2', 'R_rock2', 'R_stone1', 'R_stone1', 'R_stone1', 'R_boulder2', 'R_boulder1'])
    return (pr, rnd(0.7, 1.2) if pr.startswith('R_boulder') else rnd(0.8, 1.6), dict(dz=-0.1))
scatter(190, f_rock)
def f_searock(x, y):
    sv = Fs(s, x, y)
    return ('L_searock', rnd(0.6, 1.2), dict(z=-0.15, r=3.0, solid=False)) if -16 < sv < -5 and math.hypot(x - BAY[0], y - BAY[1]) > 24 else None
scatter(16, f_searock, 400)
def f_buoy(x, y):
    sv = Fs(s, x, y); return ('L_buoy', 1.0, dict(z=0.0, r=6.0, solid=False)) if -15 < sv < -9 else None
scatter(7, f_buoy, 400)

# дрібна зелень
def f_bush(x, y):
    hh = Hs(x, y)
    if hh < 1.2 or hh > 9 or blocked(x, y, -0.6) or Fs(slope, x, y) > 0.9: return None
    return (R2.choice(['L_bush1', 'L_bush2', 'L_bush3', 'L_bush4', 'L_bush1']), rnd(0.8, 1.35), dict(dz=-0.05, r=0.7, solid=False))
scatter(420, f_bush)
def f_flow(x, y):
    hh = Hs(x, y)
    if hh < 1.3 or hh > 6 or blocked(x, y, -0.9) or Fs(slope, x, y) > 0.6: return None
    if nz(n_mid, x, y) < -0.05: return None
    return (R2.choice(['L_flowers_r', 'L_flowers_w', 'L_flowers_p']), rnd(0.9, 1.5), dict(r=0.35, solid=False))
scatter(520, f_flow)
def f_grass(x, y):
    hh = Hs(x, y)
    if hh < 1.25 or hh > 8 or blocked(x, y, -1.4) or Fs(slope, x, y) > 0.8: return None
    return ('L_grass', rnd(0.9, 1.6), dict(r=0.25, solid=False))
scatter(900, f_grass)
def f_mush(x, y):
    hh = Hs(x, y)
    if hh < 1.4 or blocked(x, y) or not (y + 0.25 * x > 28): return None
    return ('L_mushrooms', rnd(0.45, 0.8), dict(r=0.5, solid=False))
scatter(46, f_mush)
def f_stump(x, y):
    hh = Hs(x, y)
    if hh < 1.4 or hh > 6 or blocked(x, y): return None
    return (R2.choice(['R_stump1', 'R_stump1', 'L_stump', 'L_log']), rnd(0.85, 1.2), dict(dz=-0.02))
scatter(56, f_stump)
def f_fern(x, y):
    hh = Hs(x, y)
    if hh < 1.4 or hh > 9 or blocked(x, y, -1.2) or Fs(slope, x, y) > 0.85: return None
    shade_ = (y + 0.25 * x > 24 + 8 * nz(n_low, x, y)) or nz(n_low, x, y) + 0.5 * nz(n_mid, x, y) > 0.12       # під пологом лісу
    if not shade_: return None
    return ('L_fern', rnd(0.8, 1.5), dict(r=0.3, solid=False))
scatter(520, f_fern)
# очерет і латаття — вздовж річки та на ставку
k = 0
for ln, wv in ((RIVER, wr), (TRIB, wt)):
    for i in range(0, len(ln), 7):
        pnt = ln[i]; tng = (ln[min(i + 1, len(ln) - 1)] - ln[max(i - 1, 0)]).normalized(); nrm = Vector((-tng.y, tng.x))
        for side in (-1, 1):
            if R2.random() < 0.55:
                q = pnt + nrm * side * (wv + rnd(0.2, 1.0)) + tng * rnd(-1.5, 1.5)
                if -0.9 < Hs(q.x, q.y) < 0.9 and Fs(D_path, q.x, q.y) > 4: put('L_reed', q.x, q.y, rnd(0, 6), rnd(0.9, 1.4), z=max(Hs(q.x, q.y), -0.1), r=0.0, solid=False); k += 1
        if R2.random() < 0.3 and Fs(D_path, pnt.x, pnt.y) > 5 and Hs(pnt.x, pnt.y) < -0.6:
            q = pnt + nrm * rnd(-1.2, 1.2); put('L_lily', q.x, q.y, rnd(0, 6), rnd(0.9, 1.3), z=0.075, r=0.0, solid=False)
for c, rr in ((POND, 4.2), (SPRING, 3.2)):
    for i in range(9):
        a = rnd(0, math.tau); q = (c[0] + (rr + rnd(0.3, 1.4)) * math.cos(a), c[1] + (rr + rnd(0.3, 1.4)) * math.sin(a))
        if -0.9 < Hs(*q) < 0.9: put('L_reed', q[0], q[1], rnd(0, 6), rnd(0.9, 1.4), z=max(Hs(*q), -0.1), r=0.0, solid=False)
    for i in range(4):
        a = rnd(0, math.tau); r_ = rnd(0, rr * 0.6); put('L_lily', c[0] + r_ * math.cos(a), c[1] + r_ * math.sin(a), rnd(0, 6), rnd(0.9, 1.3), z=0.075, r=0.0, solid=False)
print('PLACED', len(place), 'foot', len(foot), cnt)

# «підошва» для бійців: у дерев — стовбур, не крона
tree_r = {}
for pl in place:
    if pl[0] in MODELS and MODELS[pl[0]][1] == 'tree': tree_r[(round(pl[1], 1), round(pl[3], 1))] = MODELS[pl[0]][2] * pl[5]
for f_ in foot:
    k_ = (f_[0], f_[1])
    if k_ in tree_r: f_[2] = round(tree_r[k_], 2)

# дим: димарі будинків, вогнища, уламки літака → [x, y, z, вид] (three)
smoke = []
for p_ in place:
    if p_[0] in CHIM:
        lx, ly, lz = CHIM[p_[0]]; a_ = p_[4]; sc_ = p_[5]
        smoke.append([round(p_[1] + (lx * math.cos(a_) - ly * math.sin(a_)) * sc_, 2), round(p_[2] + lz * sc_, 2), round(p_[3] - (lx * math.sin(a_) + ly * math.cos(a_)) * sc_, 2), 0])
    elif p_[0] == 'L_campfire': smoke.append([p_[1], round(p_[2] + 0.7, 2), p_[3], 0])
    elif p_[0] == 'L_planewreck': smoke.append([p_[1], round(p_[2] + 1.3, 2), p_[3], 1])

# ── запис ──
hh_out = [int(round(float(h[N - 1 - j, i]) * 100)) for j in range(N) for i in range(N)]   # рядок j — three z = −E + j (= Blender y = E − j)
kinds = {n: k for n, (g, k, f) in MODELS.items() if k != 'none'}; kinds.update(PH_KIND)
sway = [n for n in MODELS if n.startswith(('L_tree', 'L_pine', 'L_birch', 'L_palm', 'L_bush', 'L_grass', 'L_flowers', 'L_reed', 'L_fern'))]
data = dict(v=3, cell=CELL, half=HALF, e=E, step=1, n=N, h=hh_out, place=place, foot=foot, kinds=kinds, sway=sway,
            spin={'L_millblades': 0.7}, bob=['L_boat', 'L_boat2', 'L_sailboat', 'L_buoy', 'L_lily'],
            poi=dict(smoke=smoke, light=[LIGHT[0] + 0.5, round(Hs(LIGHT[0] + 0.5, LIGHT[1]) + 13.6, 2), -LIGHT[1]], peak=[PEAK[0], round(float(h.max()), 2), -PEAK[1]],
                     fires=[[p_[1], p_[2], p_[3]] for p_ in place if p_[0] == 'L_campfire'], lamps=[[p_[1], p_[2], p_[3], p_[4]] for p_ in place if p_[0] == 'L_lamp']))
json.dump(data, open(os.path.join(OUT, 'island3.json'), 'w'), separators=(',', ':'))
print('JSON', os.path.getsize(os.path.join(OUT, 'island3.json')))

def export(objs, name):
    bpy.context.view_layer.update()
    for o in SC.objects: o.select_set(o in objs)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name), export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
    print('GLB', name, os.path.getsize(os.path.join(OUT, name)))
export([terrain], 'island3.glb')
export(list(KIT3.objects), 'island_kit3.glb')
# набір — убік, щоб у .blend не лежав купою в центрі острова
for i, o in enumerate(KIT3.objects): o.location = (-130 + (i % 12) * 12, 130 + (i // 12) * 12, 0)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'br_island3.blend'))

# карта-ескіз для перевірки очима (scratch)
if ARGS:
    K = 5; img = np.zeros((N * K, N * K, 4), dtype=np.float32); img[..., 3] = 1
    cc = col.copy(); cc[h < 0.05] = (0.05, 0.25, 0.6)
    img[..., :3] = np.repeat(np.repeat(cc, K, axis=0), K, axis=1)
    def dot(x, y, r, c):
        ci = int((x + E) * K); cj = int((y + E) * K)
        img[max(0, cj - r):cj + r + 1, max(0, ci - r):ci + r + 1, :3] = c
    for pl in place:
        n_ = pl[0]; x, y = pl[1], -pl[3]
        if n_.startswith(('L_grass', 'L_flowers', 'L_bush', 'L_reed', 'L_lily', 'L_mush', 'L_fern')): continue
        if n_ in MODELS and MODELS[n_][1] == 'tree': dot(x, y, 2, (0.0, 0.12, 0.0) if 'pine' in n_ else (0.9, 0.3, 0.02) if n_[-2:] in ('or', 'ye', 're') else (0.9, 0.3, 0.6) if n_.endswith('pk') else (0.0, 0.25, 0.0))
        elif 'ock' in n_ or n_.startswith('R_'): dot(x, y, 1, (0.3, 0.3, 0.3))
        else: dot(x, y, 3, (1, 0, 1))
    for k in range(11):
        v = int((-HALF + k * CELL + E) * K); img[int((E - HALF) * K):int((E + HALF) * K), v, :3] = 1; img[v, int((E - HALF) * K):int((E + HALF) * K), :3] = 1
    im = bpy.data.images.new('map3', N * K, N * K, alpha=False); im.pixels.foreach_set(img.reshape(-1)); im.filepath_raw = os.path.join(ARGS[0], 'map3.png'); im.file_format = 'PNG'; im.save()
    print('MAP saved')
