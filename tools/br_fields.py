# Поля великої карти: замість «пляма + один рядок дерев» — посіви, скошена стерня з рулонами, копиці, техніка й густі посадки.
#   python tools/br_fields.py   (один раз: якщо в bigmap.json уже є "crops" — нічого не робить; щоб перезробити, поверни bigmap.json і bigmap.glb з git)
# Прямокутники полів — blender/bigmap_fields.json [вид, x, z, кут, півдовжина, півширина]; моделі — blender/br_trees.py (C_*) і br_bigmap_own.py (S_*)
import json, math, os, random, struct, sys
import numpy as np
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__)); O = os.path.join(HERE, '..', 'public', 'models', 'br'); JP, GP = os.path.join(O, 'bigmap.json'), os.path.join(O, 'bigmap.glb'); R = random.Random(12)
J = json.load(open(JP, encoding='utf-8')); assert 'crops' not in J, 'поля вже зроблено'
E, ST, N = J['e'], J['step'], J['n']; H = np.array(J['h'], float).reshape(N, N) / 100; P = J['place']; F = json.load(open(os.path.join(HERE, '..', 'blender', 'bigmap_fields.json')))
def ground(x, z): fx, fz = (x + E) / ST, (z + E) / ST; i, j = int(fx), int(fz); u, v = fx - i, fz - j; return (H[j, i] * (1 - u) + H[j, i + 1] * u) * (1 - v) + (H[j + 1, i] * (1 - u) + H[j + 1, i + 1] * u) * v
def glb(f): b = bytearray(open(os.path.join(O, f), 'rb').read()); n = struct.unpack_from('<I', b, 12)[0]; return b, json.loads(bytes(b[20:20 + n])), 28 + n
BB = {}
for f in ('bigmap_kit.glb', 'bigmap_own.glb', 'bigmap_nature.glb', 'bigmap_trees.glb'):
    b, g, o = glb(f)
    for nd in g['nodes']:
        if 'mesh' in nd and nd['name'][:2] == 'K_': A = [g['accessors'][p['attributes']['POSITION']] for p in g['meshes'][nd['mesh']]['primitives']]; BB[nd['name'][2:]] = (np.min([a['min'] for a in A], 0), np.max([a['max'] for a in A], 0))
# ── маска зайнятого: 0.5 м на піксель (дороги, будівлі, камені, дерева) ──
Q = 2; MS = int(2 * E * Q); MK = Image.new('L', (MS, MS), 0); D = ImageDraw.Draw(MK); px = lambda x, z: ((x + E) * Q, (z + E) * Q)
b, g, o = glb('bigmap_roads.glb')
for m in g['meshes']:
    for p in m['primitives']:
        a = g['accessors'][p['attributes']['POSITION']]; V = np.frombuffer(b, np.float32, a['count'] * 3, o + g['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, 3); a = g['accessors'][p['indices']]; dt = {5123: np.uint16, 5125: np.uint32}[a['componentType']]
        for t in np.frombuffer(b, dt, a['count'], o + g['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, 3): D.polygon([px(V[i][0], V[i][2]) for i in t], fill=255, outline=255)
def rect(p, pad=0.0): lo, hi = BB[p[0]]; s = p[5]; c, n = math.cos(p[4]), math.sin(p[4]); return [(p[1] + x * c + z * n, p[3] - x * n + z * c) for x, z in ((lo[0] * s - pad, lo[2] * s - pad), (hi[0] * s + pad, lo[2] * s - pad), (hi[0] * s + pad, hi[2] * s + pad), (lo[0] * s - pad, hi[2] * s + pad))]
TREE = ('L_pine', 'L_tree', 'L_birch'); SOFT = ('L_grass', 'L_bush')
def stamp(p):
    if p[0].startswith(SOFT) or p[0] not in BB: return
    if p[0].startswith(TREE) or 'pole' in p[0]: x, z = px(p[1], p[3]); D.ellipse([x - 2, z - 2, x + 2, z + 2], fill=255)
    else: D.polygon([px(*c) for c in rect(p, 0.6)], fill=255)
def busy(x, z, r): x, z = px(x, z); r *= Q; return max(MK.getpixel((min(MS - 1, max(0, int(x + r * c))), min(MS - 1, max(0, int(z + r * s))))) for c, s in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1), (.7, .7), (-.7, .7), (.7, -.7), (-.7, -.7))) > 0
loc = lambda f, x, z: ((x - f[1]) * math.cos(f[3]) + (z - f[2]) * math.sin(f[3]), -(x - f[1]) * math.sin(f[3]) + (z - f[2]) * math.cos(f[3])); wld = lambda f, u, v: (f[1] + u * math.cos(f[3]) - v * math.sin(f[3]), f[2] + u * math.sin(f[3]) + v * math.cos(f[3]))
for f in F: f[4] += 1.5; f[5] += 1.5
# ── прибираємо старе: рулони, рядки дерев уздовж полів, рослини й камінці всередині ──
gone = []
def old(p):
    for f in F:
        u, v = loc(f, p[1], p[3]); U, V = f[4], f[5]
        if p[0] == 'L_hay_r' and abs(u) < U + 4 and abs(v) < V + 4: return True
        if p[0].startswith(SOFT + ('R_rock', 'R_stone', 'R_stump', 'R_boulder', 'L_log')) and abs(u) < U + 1 and abs(v) < V + 1: return True
        if p[0] in ('L_birch_m', 'L_tree_oak2', 'L_tree_oak1', 'L_pine_t4') and abs(u) < U + 12 and abs(v) < V + 12: return True
    return False
for p in P:
    if old(p): gone.append(p)
G_ = {id(p) for p in gone}; P[:] = [p for p in P if id(p) not in G_]; gx = np.array([(p[1], p[3]) for p in gone]); n0 = len(J['foot']); J['foot'] = [q for q in J['foot'] if np.abs(gx - [q[0], q[1]]).max(1).min() > 0.06]; print('прибрано', len(gone), 'слідів', n0 - len(J['foot']))
for p in P: stamp(p)
def put(key, x, z, rot, s=1.0, dz=0.0, foot=None):
    p = [key, round(x, 2), round(ground(x, z) + dz, 2), round(z, 2), round(rot % math.tau, 3), round(s, 2)]; P.append(p); stamp(p)
    if foot: J['foot'].append([p[1], p[3], round(foot * s, 1)])
    return p
CR = {}; PAINT = []
def crop(f, key, u0, u1, v0, v1, lane=0, skip=0.0):
    """латки key у прямокутнику поля; lane — кожен n-й ряд порожній (колія)"""
    du, dv = 3.0, 1.6 if key == 'C_wheat' else 1.0; nu, nv = int((u1 - u0) / du), int((v1 - v0) / dv)
    for j in range(nv):
        if lane and j % lane == lane - 1: continue
        for i in range(nu):
            x, z = wld(f, u0 + (i + .5) * (u1 - u0) / nu, v0 + (j + .5) * dv + ((v1 - v0) - nv * dv) / 2)
            if R.random() < skip or busy(x, z, 1.9) or ground(x, z) < 0.9: continue
            CR.setdefault(key, {}).setdefault(round(-f[3], 3), []).extend((int(round(x * 10)), int(round(z * 10))))
def cover(f, key, u, v, rot=None, foot=1.6, dz=-0.05, tries=40, r=3.0):
    for k in range(tries):
        x, z = wld(f, u + R.uniform(-1, 1) * k * 0.4, v + R.uniform(-1, 1) * k * 0.3)
        if abs(loc(f, x, z)[0]) < f[4] - 2 and abs(loc(f, x, z)[1]) < f[5] - 2 and not busy(x, z, r): return put(key, x, z, R.uniform(0, math.tau) if rot is None else rot - f[3], 1.0, dz, foot)
def rolls(f, u0, u1, n):
    k = 0
    for _ in range(n * 12):
        u, v = R.uniform(u0 + 3, u1 - 3), R.uniform(-f[5] + 3, f[5] - 3); x, z = wld(f, u, v)
        if busy(x, z, 3.2): continue
        put('L_hay_r', x, z, R.uniform(-0.5, 0.5) - f[3] + (math.pi / 2 if R.random() < .25 else 0), R.uniform(0.95, 1.12), -0.05, 0.8); k += 1
        if k >= n: break
PLAN = {0: ('A', -0.05), 1: ('B', 0.25), 2: ('A', 0.15), 3: ('B', -0.1), 4: ('A', 0.0), 5: ('C', 0), 6: ('B', 0.1), 7: ('G', 0), 8: ('G', 0), 9: ('S', 0), 10: ('SG', 0.1)}
for i, f in enumerate(F):
    t, k = PLAN[i]; U, V = f[4], f[5]; c = k * U
    if t in 'AB' and t != 'SG':                                                                    # ліворуч стоїть хліб, праворуч — стерня
        if t == 'A': cover(f, 'S_balestack', (c + U) / 2, R.uniform(-0.3, 0.3) * V, 0.2, 2.4); cover(f, 'S_tractor', c + 5, R.uniform(-.5, .5) * V, math.pi / 2 + 0.1, 2.0); rolls(f, c + 4, U, int((U - c) * V / 75))
        else:
            for q in range(5): cover(f, 'S_hayrick', c + (U - c) * (0.2 + 0.3 * (q % 3)), V * (-0.5 if q % 2 else 0.45), None, 2.0)
            rolls(f, c + 4, U, 4)
        crop(f, 'C_wheat', -U, c, -V, V, 9); PAINT += [(f, -U, c, 'wheat'), (f, c, U, 'stub')]
    elif t == 'C':                                                                                 # хліб по краях, посередині скошена смуга
        cover(f, 'S_balestack', 0, 0.45 * V, 0.1, 2.4); cover(f, 'S_hayrick', -4, -0.4 * V, None, 2.0); cover(f, 'S_hayrick', 7, -0.1 * V, None, 2.0); rolls(f, -0.3 * U, 0.3 * U, 7)
        crop(f, 'C_wheat', -U, -0.32 * U, -V, V, 9); crop(f, 'C_wheat', 0.32 * U, U, -V, V, 9); PAINT += [(f, -U, -0.32 * U, 'wheat'), (f, -0.32 * U, 0.32 * U, 'stub'), (f, 0.32 * U, U, 'wheat')]
    elif t == 'G':
        cover(f, 'S_scarecrow', 0, 0, 0.3, 0.4, 0, r=1.2); cover(f, 'S_hayrick', 0.6 * U, 0.5 * V, None, 2.0); crop(f, 'C_cabb', -U, -1.5, -V, V, 12, .03); crop(f, 'C_beet', 1.5, U, -V, V, 12, .03); PAINT += [(f, -U, U, 'soil')]
    elif t == 'S':
        cover(f, 'S_hayrick', 0, 0.5 * V, None, 2.0); cover(f, 'S_tractor', 0, -0.45 * V, 0.1, 2.0); crop(f, 'C_wheat', -U, -5, -V, V, 9); crop(f, 'C_wheat', 5, U, -V, V, 9); PAINT += [(f, -U, -5, 'wheat'), (f, -5, 5, 'stub'), (f, 5, U, 'wheat')]
    else:
        cover(f, 'S_tractor', c, 0.35 * V, 0.15, 2.0); cover(f, 'S_hayrick', c + 1, -0.5 * V, None, 2.0); cover(f, 'S_scarecrow', 0.55 * U, 0, 0.2, 0.4, 0, r=1.2); cover(f, 'S_balestack', 0.8 * U, 0.55 * V, 0.3, 2.4)
        crop(f, 'C_wheat', -U, c - 4, -V, V, 9); crop(f, 'C_cabb', c + 4, 0.6 * U, -V, V, 12, .03); crop(f, 'C_beet', 0.6 * U + 1, U, -V, V, 12, .03); PAINT += [(f, -U, c - 4, 'wheat'), (f, c - 4, c + 4, 'stub'), (f, c + 4, U, 'soil')]
    # межа: бур'ян і маки
    for side in range(4):
        L = U if side < 2 else V; a = -f[3] + (0 if side < 2 else math.pi / 2)
        for q in range(int(2 * L / 2.5)):
            w = -L + 1.2 + q * 2.5; s = 1 if side % 2 else -1; x, z = wld(f, *((w, s * (V + 1.3)) if side < 2 else (s * (U + 1.3), w)))
            if R.random() < 0.62 and not busy(x, z, 1.4) and ground(x, z) > 1: CR.setdefault('C_weed', {}).setdefault(round(a, 3), []).extend((int(round(x * 10)), int(round(z * 10))))
# ── посадки: 2–4 нерівні ряди з підліском, уздовж довгого боку й (через одне поле) короткого; є проходи ──
nt = nb = 0
def belt(f, side, seed):
    global nt, nb
    L, W = (f[4], f[5]) if side < 2 else (f[5], f[4]); s = 1 if side % 2 else -1; gap = R.uniform(-0.4, 0.4) * L
    pos = lambda t, d: wld(f, *((t, s * (W + d)) if side < 2 else (s * (W + d), t)))
    inF = lambda x, z: any(abs(loc(q, x, z)[0]) < q[4] + 2.5 and abs(loc(q, x, z)[1]) < q[5] + 2.5 for q in F)
    t = -L - 3
    while t < L + 3:
        wd = 2.4 + 1.5 * math.sin(t * 0.11 + seed) + R.uniform(-.5, .5)                              # ширина смуги «дихає»
        for r_ in range(4):
            if r_ > wd or abs(t - gap) < 4: continue
            x, z = pos(t + (r_ % 2) * 2.4 + R.uniform(-1.3, 1.3), 5.2 + r_ * 4.1 + R.uniform(-1.2, 1.2))
            if inF(x, z) or busy(x, z, 2.1) or ground(x, z) < 1.4: continue
            k = R.choice(['L_tree_oak1', 'L_tree_oak2', 'L_tree_oak2', 'L_birch_m', 'L_birch_m', 'L_pine_t4']); put(k, x, z, R.uniform(0, math.tau), R.uniform(0.72, 1.2), -0.08, {'L_tree_oak1': .7, 'L_tree_oak2': .6}.get(k, .4)); nt += 1
        for _ in range(3):
            x, z = pos(t + R.uniform(-2.4, 2.4), R.uniform(3.4, 6 + wd * 4.2))
            if abs(t - gap) < 3.5 or R.random() < .3 or inF(x, z) or busy(x, z, 1.0) or ground(x, z) < 1.2: continue
            put(R.choice(['L_bush_m1', 'L_bush_m2']), x, z, R.uniform(0, math.tau), R.uniform(0.8, 1.5), -0.08); nb += 1
        t += 4.8
def freeness(f, side): L, W = (f[4], f[5]) if side < 2 else (f[5], f[4]); s = 1 if side % 2 else -1; pts = [wld(f, *((t, s * (W + d)) if side < 2 else (s * (W + d), t))) for t in np.linspace(-L, L, 14) for d in (6, 12)]; return sum(not busy(x, z, 2) and ground(x, z) > 1.5 and not any(abs(loc(q, x, z)[0]) < q[4] and abs(loc(q, x, z)[1]) < q[5] for q in F) for x, z in pts) / len(pts)
for i, f in enumerate(F):
    a = max((0, 1), key=lambda s: freeness(f, s)); belt(f, a, i)
    if i % 2 == 0: belt(f, max((2, 3), key=lambda s: freeness(f, s)), i + 5)
# ── рельєф: колір і ваги текстур під посівами ──
b, g, o = glb('bigmap.glb'); pr = g['meshes'][0]['primitives'][0]['attributes']
def acc(k, n): a = g['accessors'][pr[k]]; return np.frombuffer(b, np.float32, a['count'] * n, o + g['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, n)
X, C, U1, U2 = acc('POSITION', 3), acc('COLOR_0', 3), acc('TEXCOORD_1', 2), acc('TEXCOORD_2', 2); lin = lambda h: np.array([(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in (int(h[k:k + 2], 16) / 255 for k in (1, 3, 5))])
KD = dict(wheat=('#8f7a42', .3), stub=('#a8955a', .35), soil=('#6d5b44', .95)); grass = lin('#6b7740')
for f in F:                                                                                        # стара пляма поля, що вилазить за нові межі, стає звичайною травою
    u, v = loc(f, X[:, 0], X[:, 2]) if False else ((X[:, 0] - f[1]) * math.cos(f[3]) + (X[:, 2] - f[2]) * math.sin(f[3]), -(X[:, 0] - f[1]) * math.sin(f[3]) + (X[:, 2] - f[2]) * math.cos(f[3])); z = (np.abs(u) < f[4] + 9) & (np.abs(v) < f[5] + 9); fc = lin({'wheat': '#b49a52', 'green': '#58772f'}[f[0]]); d = np.abs(C - fc).sum(1); w = np.where(z, np.clip(1.6 - d / (.16 if f[0] == 'wheat' else .05), 0, 1), 0)[:, None]; C[:] = C * (1 - w) + grass * w
for f, u0, u1, kd in PAINT:
    u, v = (X[:, 0] - f[1]) * math.cos(f[3]) + (X[:, 2] - f[2]) * math.sin(f[3]), -(X[:, 0] - f[1]) * math.sin(f[3]) + (X[:, 2] - f[2]) * math.cos(f[3]); d = np.maximum.reduce([u0 - u, u - u1, np.abs(v) - f[5]]); w = np.clip(0.5 - d / 4, 0, 1); c, dirt = KD[kd]; C[:] = C * (1 - w[:, None]) + lin(c) * w[:, None]; U1[:, 0] = U1[:, 0] * (1 - w) + dirt * w; U2[:, 0] *= 1 - w
open(GP, 'wb').write(bytes(b))
J['crops'] = [[k, a, xs] for k, d in CR.items() for a, xs in d.items()]; J['sway'] = sorted(set(J['sway']) | set(CR)); J['kinds'].update({'S_hayrick': 'wall', 'S_balestack': 'wall', 'S_tractor': 'wall', 'S_scarecrow': 'tree'})
json.dump(J, open(JP, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':')); print('дерев', nt, 'кущів', nb, {k: sum(len(v) // 2 for v in d.values()) for k, d in CR.items()}, {k: sum(p[0] == k for p in P) for k in ('L_hay_r', 'S_hayrick', 'S_balestack', 'S_tractor', 'S_scarecrow')}, 'файл', os.path.getsize(JP))
