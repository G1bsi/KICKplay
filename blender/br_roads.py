# -*- coding: utf-8 -*-
# Дороги великої карти — ОДНА суцільна фігура замість окремих стрічок (власник 2026-12-17: «перероби дорогу»).
#   "E:/Blender/blender.exe" -b --factory-startup --python blender/br_roads.py   →  public/models/br/bigmap_roads.glb
# Карту НЕ перегенеровує: осі доріг — blender/bigmap_roads.json (вивантажені з br_bigmap.py), рельєф — public/models/br/bigmap.json.
# Як це працює: поле відстаней до всього асфальту (сітка 0.5 м) → «закриття» радіусом R_FIL (заокруглені кути перехресть) →
# контури краю, бордюру, тротуару, узбіччя → тріангуляція разом із трикутниками рельєфу (тож полотно лежить на землі точно).
# Ґрунтовки — м'які стрічки з прозорим краєм (альфа у вершинах), починаються просто з кінця асфальту й розчиняються в траві.
import json, os, math, struct, random
import numpy as np
from mathutils import Vector, noise
from mathutils.geometry import delaunay_2d_cdt
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'br')
J = json.load(open(os.path.join(ROOT, 'blender', 'bigmap_roads.json'), encoding='utf-8'))
MAP = json.load(open(os.path.join(OUT, 'bigmap.json'), encoding='utf-8'))
E, STEP, N = MAP['e'], MAP['step'], MAP['n']
# калюжа на піску біля дороги (одна точка рельєфу нижче води — білий клапоть піни): піднімаємо в bigmap.json і в bigmap.glb
def fix_puddle(cx, cz):
    i, j = round((cx + E) / STEP), round((cz + E) / STEP); ch = {}
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            k = (j + dj) * N + i + di
            if MAP['h'][k] < 45: ch[(cx + di * STEP, cz + dj * STEP)] = MAP['h'][k] = 45
    if not ch: return
    p = os.path.join(OUT, 'bigmap.glb'); b = bytearray(open(p, 'rb').read()); jl = struct.unpack_from('<I', b, 12)[0]; g = json.loads(bytes(b[20:20 + jl]))
    a = g['accessors'][g['meshes'][0]['primitives'][0]['attributes']['POSITION']]; o = 28 + jl + g['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)
    A = np.frombuffer(b, np.float32, a['count'] * 3, o).reshape(-1, 3); c = 0
    for (x, z) in ch:
        m = (np.abs(A[:, 0] - x) < 0.01) & (np.abs(A[:, 2] - z) < 0.01); A[m, 1] = 0.45; c += int(m.sum())
    open(p, 'wb').write(bytes(b)); json.dump(MAP, open(os.path.join(OUT, 'bigmap.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False); print('калюжа', len(ch), c)
fix_puddle(64.0, 392.0)
H = np.array(MAP['h'], dtype=np.float64).reshape(N, N)[::-1] / 100          # рядок j → y = −E + j*STEP (осі Blender)
TOWN, VIL, TH = J['town'], J['vil'], J['th']
R_FIL, SW_W, CURB, SHL = 5.0, 2.2, 0.22, 1.9       # заокруглення кутів, тротуар, бордюр, узбіччя
TOWN_R = 106.0
Z_A, Z_SW, Z_D = 0.13, 0.27, 0.05                  # висота над рельєфом: асфальт, тротуар, ґрунтовка
DST = 1.6                                          # крок ґрунтової стрічки, м
random.seed(5)

def lin(hx):
    c = [int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)
def mix(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))
def sm(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def ns(x, y, f, k=0.0): return noise.noise((x * f, y * f, k))
C_ASPH, C_DUST, C_SHLD = lin('#5d5c59'), lin('#7b7568'), lin('#85795f')
C_LINE, C_CURB, C_WALK = lin('#c4c2b8'), lin('#a3a097'), lin('#8e8b83')
C_DIRT, C_RUT, C_HUMP = lin('#86735a'), lin('#69563f'), lin('#74704a')

# ── рельєф: той самий поділ клітинок на трикутники, що в br_bigmap.py ──
def diag(i, j): return abs(H[j, i] - H[j + 1, i + 1]) <= abs(H[j, i + 1] - H[j + 1, i])
def tz(x, y):
    fx, fy = (x + E) / STEP, (y + E) / STEP; i = min(N - 2, max(0, int(fx))); j = min(N - 2, max(0, int(fy))); u, v = fx - i, fy - j
    a, b, c, d = H[j, i], H[j, i + 1], H[j + 1, i + 1], H[j + 1, i]
    if diag(i, j): return a + (b - a) * u + (c - b) * v if u >= v else a + (c - d) * u + (d - a) * v
    return a + (b - a) * u + (d - a) * v if u + v <= 1 else c + (d - c) * (1 - u) + (b - c) * (1 - v)
def tn(x, y):
    g = 2.0; n = Vector((tz(x - g, y) - tz(x + g, y), tz(x, y - g) - tz(x, y + g), 2 * g)); n.normalize(); return n
BR = J['bridges']; LB = 20.0
def brg(x, y):
    """(уздовж, упоперек, висота настилу) найближчого моста або None"""
    for bx, by, ba, bz in BR:
        dx, dy = x - bx, y - by; l = dx * math.cos(ba) + dy * math.sin(ba); q = -dx * math.sin(ba) + dy * math.cos(ba)
        if abs(l) < LB + 7 and abs(q) < 7: return l, q, bz
    return None
def zr(x, y, off):
    """висота полотна: рельєф + off, а на мосту — настил; з'їзд плавний"""
    z = tz(x, y) + off; b = brg(x, y)
    if b:
        zb = b[2] + 0.08 - (Z_A - off if off < Z_A else 0.0) * 0.2; t = sm(LB, LB + 6.0, abs(b[0]))
        z = zb if t <= 0 else max(z, zb + (z - zb) * t)
    return z

# ── осі: ґрунтовка виходить просто з кінця асфальту вздовж нього й плавно повертає на свою трасу ──
roads = [dict(r, ln=[Vector(p) for p in r['ln']]) for r in J['roads']]
asph = [r for r in roads if r['t'] == 'A']; dirt = [r for r in roads if r['t'] == 'D']
def bez(p0, p1, p2, p3, n): return [p0 * (1 - u) ** 3 + p1 * 3 * u * (1 - u) ** 2 + p2 * 3 * u * u * (1 - u) + p3 * u ** 3 for u in (k / n for k in range(n + 1))]
def step1(ln, st):
    out = [ln[0]]; need = st
    for a, b in zip(ln, ln[1:]):
        L = (b - a).length; pos = 0.0
        while L - pos >= need: pos += need; out.append(a.lerp(b, pos / L)); need = st
        need -= L - pos
    if (out[-1] - ln[-1]).length > st * 0.4: out.append(ln[-1])
    return out
OBST = [p for p in MAP['place'] if p[0].startswith(('S_', 'L_B')) and p[0] != 'L_Broads']
for r in dirt:
    P = r['ln'][0]; best = None
    for a in asph:
        for e, e2 in ((0, 3), (-1, -4)):
            if (a['ln'][e] - P).length < 0.6: best = (a['ln'][e] - a['ln'][e2]).normalized()
    if not best:                                                                # відгалуження посеред дороги — відходить убік під ~60°
        al, kk = min(((a['ln'], k) for a in asph for k in range(1, len(a['ln']) - 1)), key=lambda t: (t[0][t[1]] - P).length)
        t = (al[kk + 1] - al[kk - 1]).normalized(); n = Vector((-t.y, t.x)); to = r['ln'][16] - P
        best = (n * (1 if to.dot(n) > 0 else -1) + t * (0.55 if to.dot(t) > 0 else -0.55)).normalized()
    r['T'] = best; k = 15                                                       # ~30 м від старту — вже своя траса
    Q = r['ln'][k]; d = (r['ln'][k + 2] - r['ln'][k - 1]).normalized(); L = (Q - P).length
    r['ln'] = bez(P, P + best * max(9.0, L * 0.45), Q - d * L * 0.4, Q, 24) + r['ln'][k + 1:]
    near = sorted((round(min((Vector((p[1], -p[3])) - q).length for q in r['ln'][:26]), 1), p[0]) for p in OBST)[:3]
    print('DIRT', [round(v) for v in P], 'найближче до нового заїзду:', near)
    r['ln'] = step1(r['ln'], DST)

# ── поле відстаней до краю асфальту ──
G = 0.5; GN = int(2 * E / G) + 1
F = np.full((GN, GN), 40.0, dtype=np.float64)
def stamp_seg(a, b, w, pad):
    r = w + pad; i0 = max(0, int((min(a.x, b.x) - r + E) / G)); i1 = min(GN - 1, int((max(a.x, b.x) + r + E) / G) + 1)
    j0 = max(0, int((min(a.y, b.y) - r + E) / G)); j1 = min(GN - 1, int((max(a.y, b.y) + r + E) / G) + 1)
    X = np.arange(i0, i1 + 1) * G - E; Y = (np.arange(j0, j1 + 1) * G - E)[:, None]; ex, ey = b.x - a.x, b.y - a.y
    u = np.clip(((X - a.x) * ex + (Y - a.y) * ey) / max(ex * ex + ey * ey, 1e-9), 0, 1)
    W = F[j0:j1 + 1, i0:i1 + 1]; np.minimum(W, np.hypot(X - a.x - ex * u, Y - a.y - ey * u) - w, out=W)
for r in asph:
    for a, b in zip(r['ln'], r['ln'][1:]): stamp_seg(a, b, r['w'] / 2, 12.0)
def contour(A, lv):
    """маршеві квадрати → ламані [(x, y)…] (замкнені чи до краю)"""
    S = A - lv; S = np.where(S == 0, 1e-9, S); s = S > 0
    cell = (s[:-1, :-1].astype(int) + s[:-1, 1:] + s[1:, 1:] + s[1:, :-1]); js, is_ = np.nonzero((cell > 0) & (cell < 4))
    seg = {}
    def pt(k):
        j, i, d = k; v0 = S[j, i]; v1 = S[j, i + 1] if d == 0 else S[j + 1, i]; u = v0 / (v0 - v1)
        return Vector(((i + (u if d == 0 else 0)) * G - E, (j + (u if d else 0)) * G - E))
    for j, i in zip(js.tolist(), is_.tolist()):
        e = [(j, i, 0), (j, i + 1, 1), (j + 1, i, 0), (j, i, 1)]; c = [s[j, i], s[j, i + 1], s[j + 1, i + 1], s[j + 1, i]]
        x = [e[k] for k in range(4) if c[k] != c[(k + 1) % 4]]
        for a, b in ((x[0], x[1]),) if len(x) == 2 else ((x[0], x[1]), (x[2], x[3])): seg.setdefault(a, []).append(b); seg.setdefault(b, []).append(a)
    out = []
    while seg:
        st = next((k for k, v in seg.items() if len(v) == 1), None) or next(iter(seg)); ln = [st]; cur = st
        while seg.get(cur):
            nx = seg[cur].pop(); seg[nx].remove(cur)
            if not seg[cur]: del seg[cur]
            ln.append(nx); cur = nx
        seg.pop(cur, None) if not seg.get(cur) else None
        out.append([pt(k) for k in ln])
    return [l for l in out if len(l) > 3]
def simp(l, tol):
    """Дуглас — Пекер"""
    keep = {0, len(l) - 1}; st = [(0, len(l) - 1)]
    if (l[0] - l[-1]).length < 1e-6: m = len(l) // 2; keep.add(m); st = [(0, m), (m, len(l) - 1)]
    while st:
        a, b = st.pop(); d = l[b] - l[a]; L = d.length; w, wk = 0.0, None
        for k in range(a + 1, b):
            q = l[k] - l[a]; e = abs(q.x * d.y - q.y * d.x) / L if L > 1e-9 else q.length
            if e > w: w, wk = e, k
        if w > tol: keep.add(wk); st += [(a, wk), (wk, b)]
    return [l[k] for k in sorted(keep)]
# «закриття»: відстань до множини {F ≥ R} дає увігнуті кути радіуса R
D = np.full_like(F, 40.0); rr = int((R_FIL + 5.0) / G)
for l in contour(F, R_FIL):
    for q in step1(l, 0.25):
        ci, cj = int((q.x + E) / G), int((q.y + E) / G); i0, i1, j0, j1 = max(0, ci - rr), min(GN, ci + rr + 2), max(0, cj - rr), min(GN, cj + rr + 2)
        X = np.arange(i0, i1) * G - E - q.x; Y = (np.arange(j0, j1) * G - E - q.y)[:, None]; W = D[j0:j1, i0:i1]; np.minimum(W, np.hypot(X, Y), out=W)
FC = np.where((F < R_FIL) & (D < 30), np.minimum(F, R_FIL - D), F)
def fs(x, y):
    fx, fy = (x + E) / G, (y + E) / G; i, j = int(fx), int(fy); u, v = fx - i, fy - j
    return (FC[j, i] * (1 - u) + FC[j, i + 1] * u) * (1 - v) + (FC[j + 1, i] * (1 - u) + FC[j + 1, i + 1] * u) * v

# ── межа містечка: рівний зріз тротуару впоперек дороги ──
def perp(t): return Vector((-t.y, t.x))
cuts = []
for r in asph:
    l = r['ln']; ins = [(q - Vector(TOWN)).length < TOWN_R for q in l]
    for k in range(1, len(l)):
        if ins[k] != ins[k - 1]:
            t = (l[k] - l[k - 1]).normalized(); cuts.append((l[k], t if ins[k - 1] else -t))
print('cuts', len(cuts))
def in_town(x, y):
    q = Vector((x, y))
    for P, T in cuts:
        if (q - P).length < 16.0: return (q - P).dot(T) < 0
    return (q - Vector(TOWN)).length < TOWN_R
# заїзди ґрунтовок крізь тротуар: смуга асфальту замість плитки
aprons = [(r['ln'][0], r['T']) for r in dirt if in_town(*r['ln'][0])]
def in_apron(x, y):
    for P, T in aprons:
        q = Vector((x, y)) - P
        if 0 < q.dot(T) < 9.0 and abs(q.dot(perp(T))) < 2.7: return True
    return False

# ── тріангуляція: контури + трикутники рельєфу ──
V2, ED = [], []
def poly(l):
    b = len(V2); V2.extend(l); ED.extend((b + k, b + k + 1) for k in range(len(l) - 1))
for lv in (0.0, -0.7, CURB, SW_W, 0.8, SHL):
    for l in contour(FC, lv):
        if lv not in (CURB, SW_W): poly(simp(l, 0.02)); continue
        cur = []                                                                # бордюр і тротуар — лише містечко: ламана ріжеться на шматки всередині
        for q in l + [None]:
            if q is not None and (q - Vector(TOWN)).length < TOWN_R + 14: cur.append(q); continue
            if len(cur) > 1: poly(simp(cur, 0.02))
            cur = []
for P, T in cuts: n = perp(T); poly([P - n * 8, P + n * 8])
for P, T in aprons: n = perp(T); [poly([P + n * s * 2.7, P + n * s * 2.7 + T * 9]) for s in (-1, 1)]; poly([P + T * 9 - n * 2.7, P + T * 9 + n * 2.7])
for bx, by, ba, bz in BR:
    d = Vector((math.cos(ba), math.sin(ba))); n = perp(d); c = Vector((bx, by))
    for s in (-1, 1):
        for k in (0, 1.5, 3, 4.5, 6): poly([c + d * s * (LB + k) - n * 7, c + d * s * (LB + k) + n * 7])
st = int(STEP / G); eds = set()
for j in range(N - 1):
    for i in range(N - 1):
        if FC[j * st:(j + 1) * st + 1, i * st:(i + 1) * st + 1].min() > SW_W + 0.2: continue
        a, b, c, d = (i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)
        eds.update([(a, b), (b, c), (d, c), (a, d), (a, c) if diag(i, j) else (b, d)])
gid = {}
def gv(p):
    if p not in gid: gid[p] = len(V2); V2.append(Vector((p[0] * STEP - E, p[1] * STEP - E)))
    return gid[p]
ED.extend((gv(a), gv(b)) for a, b in eds)
print('CDT', len(V2), len(ED))
vs, _e, fcs, _ov, _oe, _of = delaunay_2d_cdt(V2, ED, [], 0, 1e-3, False)
print('cdt faces', len(fcs))

# ── збірка ──
MESH = {}
class M:
    def __init__(s): s.p, s.n, s.uv, s.c, s.i, s.k = [], [], [], [], [], {}
    def v(s, key, p, n, uv, c, a=1.0):
        if key is not None and key in s.k: return s.k[key]
        s.p.append(p); s.n.append(n); s.uv.append(uv); s.c.append((*c, a)); r = len(s.p) - 1
        if key is not None: s.k[key] = r
        return r
def mesh(n): return MESH.setdefault(n, M())
ct, stt = math.cos(TH), math.sin(TH)
def uv_of(cls, x, y):
    if cls == 'paving': a, b = x - TOWN[0], y - TOWN[1]; return ((a * ct + b * stt) / 2.0, (-a * stt + b * ct) / 2.0)
    T = {'rasph': 7.0, 'rdirt': 4.0, 'concrete': 3.0}.get(cls, 1.0); return (x / T, -y / T)
def asph_col(x, y):
    f = fs(x, y); c = tuple(v * (1 + 0.16 * ns(x, y, 0.045, 3) + 0.06 * ns(x, y, 0.21, 9)) for v in C_ASPH)
    return mix(c, C_DUST, 0.55 * sm(-0.65, 0.05, f)) if not in_town(x, y) else mix(c, C_DUST, 0.2 * sm(-0.65, 0.05, f))
vn = [tuple(tn(q.x, q.y)) if abs(q.x) < E - 3 and abs(q.y) < E - 3 and fs(q.x, q.y) < 3 else (0, 0, 1) for q in vs]
KIND = {}; cnt = {}; bedge = {}
for fi, f in enumerate(fcs):
    a, b, c = (vs[k] for k in f); ar = (b - a).cross(c - a) / 2
    if abs(ar) < 1e-5: continue
    if ar < 0: f = [f[0], f[2], f[1]]
    x, y = (a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3
    if abs(x) > E - 3 or abs(y) > E - 3: continue
    q = fs(x, y)
    if q > SW_W + 0.1: continue
    town = in_town(x, y)
    if q < 0: kd = 'A'
    elif town: kd = None if q > SW_W else 'A' if in_apron(x, y) else 'C' if q < CURB else 'W'
    else:
        g = brg(x, y); kd = 'S' if q < SHL and not (g and abs(g[0]) < LB + 0.2) else None
    if not kd: continue
    cnt[kd] = cnt.get(kd, 0) + 1
    cls = {'A': 'rasph', 'C': 'concrete', 'W': 'paving', 'S': 'rdirt'}[kd]; m = mesh(cls); ids = []
    for k in f:
        p = vs[k]; X, Y = p.x, p.y; al = 1.0
        if kd == 'A': z = zr(X, Y, Z_A); col = asph_col(X, Y)
        elif kd == 'S':
            fv = max(0.0, min(SHL, fs(X, Y))); u = fv / SHL; z = zr(X, Y, Z_A + (0.02 - Z_A) * u); al = 1 - sm(0.12, 1.0, u + 0.0)
            col = tuple(v * (1 + 0.2 * ns(X, Y, 0.3, 5)) for v in mix(C_DUST, C_SHLD, min(1, u * 2.5)))
        else: z = tz(X, Y) + Z_SW; col = tuple(v * (1 + 0.1 * ns(X, Y, 0.12, 7)) for v in (C_CURB if kd == 'C' else C_WALK))
        ids.append(m.v((kd, k), (X, Y, z), vn[k], uv_of(cls, X, Y), col, al))
    m.i += ids
    if kd in 'CW':
        for k in range(3):
            e = (f[k], f[(k + 1) % 3]); (bedge.pop((e[1], e[0])) if (e[1], e[0]) in bedge else bedge.__setitem__(e, 1))
m = mesh('concrete')                                                           # боки тротуару (бордюр, торці, зовнішній край)
for (a, b) in bedge:
    p, q = vs[a], vs[b]; d = (q - p).normalized(); n = (d.y, -d.x, 0.0); L = (q - p).length; zs = [tz(p.x, p.y), tz(q.x, q.y)]
    col = tuple(v * 0.86 for v in C_CURB); u0 = (p.x * d.x + p.y * d.y) / 3
    w = [m.v(None, (v.x, v.y, zz + h_), n, (u0 + uu, h_ / 3), col) for v, zz, uu, h_ in ((p, zs[0], 0, 0.0), (q, zs[1], L / 3, 0.0), (q, zs[1], L / 3, Z_SW), (p, zs[0], 0, Z_SW))]
    m.i += [w[0], w[1], w[2], w[0], w[2], w[3]]
print('faces', cnt, 'bedge', len(bedge))

# ── розмітка ──
ml = mesh('rline')
def ldist(q, l):
    b = 99.0
    for a, c in zip(l, l[1:]):
        e = c - a; u = max(0, min(1, (q - a).dot(e) / max(e.length_squared, 1e-9))); b = min(b, (q - a - e * u).length)
    return b
def quadstrip(pts, w, col):
    """смужка вздовж ламаної; шириною w"""
    pr = None
    for k, q in enumerate(pts):
        t = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized(); n = perp(t) * (w / 2); row = []
        for s in (1, -1):
            p = q + n * s; c = tuple(v * (0.92 + 0.16 * ns(p.x, p.y, 1.1, 4)) for v in col); row.append(ml.v(None, (p.x, p.y, zr(p.x, p.y, Z_A) + 0.015), tuple(tn(p.x, p.y)), (0, 0), c))
        if pr: ml.i += [pr[0], pr[1], row[1], pr[0], row[1], row[0]]
        pr = row
DS = 0.5
for ri, r in enumerate(asph):
    if r['sty'] not in ('main', 'sec'): continue
    l = step1(r['ln'], DS); free = []
    for q in l:
        free.append(all(ldist(q, o['ln']) > o['w'] / 2 + 4.0 for oi, o in enumerate(asph) if oi != ri))
    L = (len(l) - 1) * DS; per = 8.0; dash = 3.0
    for k in range(int(L / per)):
        a = int((k * per + 2.5) / DS); s = l[a:a + int(dash / DS) + 1]
        if len(s) > 2 and all(free[a:a + len(s)]): quadstrip(s, 0.16, C_LINE)
    for sd in (-1, 1):
        run = []
        for k, q in enumerate(l):
            t = (l[min(k + 1, len(l) - 1)] - l[max(k - 1, 0)]).normalized()
            ok = free[k] and not in_town(q.x, q.y) and 1.5 < k * DS < L - 1.5 and (q - Vector(VIL)).length > 112
            if ok: run.append(q + perp(t) * sd * (r['w'] / 2 - 0.42))
            if (not ok or k == len(l) - 1) and run: (quadstrip(run[::2] if len(run) > 4 else run, 0.14, C_LINE)); run = []
# переходи на головній вулиці містечка
def TF(a, b): return Vector((TOWN[0] + a * ct - b * stt, TOWN[1] + a * stt + b * ct))
def zebra(a, b, along, w):
    c = TF(a, b); d = Vector((ct, stt)) if along == 'a' else Vector((-stt, ct)); n = perp(d); k = int((w - 0.5) / 1.0)
    for i in range(k):
        o = (i - (k - 1) / 2) * 1.0; quadstrip([c + n * o - d * 1.4, c + n * o, c + n * o + d * 1.4], 0.5, C_LINE)
for a, b, al, w in ((-9, 0, 'a', 7.5), (9, 0, 'a', 7.5), (0, -9.5, 'b', 7.0), (0, 9.5, 'b', 6.0), (-72.5, 0, 'a', 7.5), (72.5, 0, 'a', 7.5), (91.5, 0, 'a', 7.5)): zebra(a, b, al, w)

# ── ґрунтовки ──
md = mesh('rdirt')
# (зміщення, колір, альфа)
PROF = [(-3.1, C_DIRT, 0.0), (-2.15, C_DIRT, 0.7), (-1.5, C_DIRT, 0.95), (-1.0, C_RUT, 1.0), (-0.55, C_DIRT, 0.9), (0.0, C_HUMP, 0.45), (0.55, C_DIRT, 0.9), (1.0, C_RUT, 1.0), (1.5, C_DIRT, 0.95), (2.15, C_DIRT, 0.7), (3.1, C_DIRT, 0.0)]
for di, r in enumerate(dirt):
    l = r['ln']; n_ = len(l); pr = None
    for k, q in enumerate(l):
        t = (l[min(k + 2, n_ - 1)] - l[max(k - 2, 0)]).normalized(); n = perp(t); g = brg(q.x, q.y); f0 = fs(q.x, q.y); end = (n_ - 1 - k) * DST
        if f0 < -0.7 or (g and abs(g[0]) < LB - 0.1): pr = None; continue
        mouth = 1 - sm(0.0, 8.0, f0) if f0 < 8 and k < 30 else 0.0; tail = sm(0.0, 11.0, end); row = []
        for pi, (o, c, al) in enumerate(PROF):
            e = abs(o) > 2; wd = 1 + 0.45 * mouth * mouth + 0.12 * ns(k * DST * 0.16, di * 7.0 + (pi > 5), 1.0) * (2.2 if abs(o) > 3 else 1.0)
            p = q + n * (o * wd + 0.12 * ns(k * DST * 0.11, di * 3.0, 1.0, 2)); c2 = mix(c, C_DIRT, mouth); a2 = al + ((0.95 if not e else al) - al) * mouth
            wave = 0.75 + 0.5 * (0.5 + ns(p.x, p.y, 0.35, 6)) if abs(o) < 0.1 or e else 1.0
            c2 = tuple(v * (1 + 0.22 * ns(p.x, p.y, 0.22, 8)) for v in c2)
            row.append(md.v(None, (p.x, p.y, zr(p.x, p.y, Z_D) + (0.03 if abs(o) < 0.1 else 0)), tuple(tn(p.x, p.y)), uv_of('rdirt', p.x, p.y), c2, max(0.0, min(1.0, a2 * wave * tail))))
        if pr:
            for j in range(len(PROF) - 1): md.i += [pr[j], row[j], row[j + 1], pr[j], row[j + 1], pr[j + 1]]
        pr = row

# ── рослини й камені, що опинились на нових заїздах: трава й кущі зникають, камінь відсувається на узбіччя ──
chg = 0; keep = []
for p in MAP['place']:
    if p[0].startswith(('L_grass', 'L_bush', 'R_')):
        q = Vector((p[1], -p[3])); big = p[0].startswith('R_'); need = 4.6 if big else 2.6
        d, o = min(((q - v).length, v) for r in dirt for v in r['ln'][:26])
        if d < need:
            chg += 1
            if not big: continue
            for k in range(60):                                                  # найближче вільне місце довкола
                a = k * 2.4; c = q + Vector((math.cos(a), math.sin(a))) * (2 + k * 0.2)
                if min((c - v).length for r in dirt for v in r['ln'][:40]) > 6 and fs(c.x, c.y) > 4: break
            for ft in MAP['foot']:
                if abs(ft[0] - p[1]) < 0.3 and abs(ft[1] - p[3]) < 0.3: ft[0], ft[1] = round(c.x, 2), round(-c.y, 2)
            p[2] = round(p[2] + tz(c.x, c.y) - tz(q.x, q.y), 2); p[1], p[3] = round(c.x, 2), round(-c.y, 2); print('камінь', p)
    keep.append(p)
if chg:
    MAP['place'] = keep; json.dump(MAP, open(os.path.join(OUT, 'bigmap.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
print('прибрано/зсунуто', chg)

# ── GLB руками: позиції Blender (x, y, z) → glTF (x, z, −y) ──
gl = dict(asset=dict(version='2.0', generator='br_roads.py'), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(name='K_L_Broads', mesh=0)], meshes=[dict(name='K_L_Broads', primitives=[])], materials=[], accessors=[], bufferViews=[], buffers=[])
buf = bytearray()
def acc(arr, ct_, typ, norm=False, tgt=34962, mm=False, stride=0):
    while len(buf) % 4: buf.append(0)
    b = arr.tobytes(); gl['bufferViews'].append(dict(buffer=0, byteOffset=len(buf), byteLength=len(b), target=tgt)); buf.extend(b)
    if stride: gl['bufferViews'][-1]['byteStride'] = stride
    a = dict(bufferView=len(gl['bufferViews']) - 1, componentType=ct_, count=len(arr), type=typ)
    if norm: a['normalized'] = True
    if mm: a['min'] = [float(v) for v in arr.min(0)]; a['max'] = [float(v) for v in arr.max(0)]
    gl['accessors'].append(a); return len(gl['accessors']) - 1
tot = 0
for cls, m in MESH.items():
    P = np.array(m.p, np.float32); P = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1); Q = np.array(m.n, np.float32); Q = np.stack([Q[:, 0], Q[:, 2], -Q[:, 1]], 1)
    C = np.array(m.c, np.float32); C = np.clip(np.round(C * 65535), 0, 65535).astype(np.uint16)
    C = C if cls == 'rdirt' else np.concatenate([C[:, :3], np.full((len(C), 1), 65535, np.uint16)], 1)
    I = np.array(m.i, np.uint32); gl['materials'].append(dict(name='BR_' + cls, pbrMetallicRoughness=dict(metallicFactor=0)))
    gl['meshes'][0]['primitives'].append(dict(attributes=dict(POSITION=acc(P, 5126, 'VEC3', mm=True), NORMAL=acc(np.concatenate([np.round(Q * 127), np.zeros((len(Q), 1))], 1).astype(np.int8), 5120, 'VEC3', True, stride=4), TEXCOORD_0=acc(np.array(m.uv, np.float32), 5126, 'VEC2'), COLOR_0=acc(C, 5123, 'VEC4', True)),
                                              indices=acc(I, 5125, 'SCALAR', tgt=34963), material=len(gl['materials']) - 1))
    tot += len(I) // 3; print(' ', cls, len(I) // 3)
while len(buf) % 4: buf.append(0)
gl['buffers'] = [dict(byteLength=len(buf))]
js = json.dumps(gl, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
open(os.path.join(OUT, 'bigmap_roads.glb'), 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(buf)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf))
print('GLB', tot, 'трикутників', 28 + len(js) + len(buf), 'байт')
