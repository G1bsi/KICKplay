# rev2_kit.py — інструменти для револьвера rev2 (підключається з rev2_gun.py через exec): профілі, тіла обертання, лофти, булеві, розгортка.
# Усі числа в МІЛІМЕТРАХ: X вправо, Y до дула, Z вгору. Один опис деталі дає й високу модель (LV='H'), і ігрову (LV='L').
# Розгортка народжується разом із деталлю: 1 одиниця UV = 1 мм, тому щільність рівна, а острови прямі. Твердий край = розрив UV.
import bpy, bmesh, math, os, sys, time
import numpy as np
from mathutils import Vector, Matrix
from math import sin, cos, tan, pi, radians as rad, atan2, hypot, ceil, acos, sqrt

LV = 'H'
TOL = {'H': .010, 'L': .065}      # похибка дуги, мм
AMAX = {'H': rad(7), 'L': rad(34)}
RMIN = {'H': 0, 'L': .55}        # менші заокруглення цей рівень пропускає
CMIN = {'H': 0, 'L': .5}         # менші фаски — теж
# матеріали високої моделі: код для карти матеріалів, радіус заокруглення ребер
MATS = ['blue', 'bore', 'bright', 'nitre', 'wood', 'brass', 'nickel', 'lead', 'star', 'mark', 'bead', 'case']
BEV = {'blue': .55, 'bore': .4, 'bright': .45, 'nitre': .3, 'wood': 1.0, 'brass': .35, 'nickel': .25, 'lead': .4, 'star': .3, 'mark': .15, 'bead': .3, 'case': .35}
GROUPS = []                                 # групи запікання: кожна печеться окремо від сусідів
OUT = []                                    # готові тіла: (об'єкт, група, рухома частина)
_g = ['x', 'body']                          # поточна група й частина
_isl = [0]

def seg(r, a):
    if r <= 0: return 1
    if LV == 'L' and r < 2.3 and abs(a) < 2.4: return 1     # дрібне заокруглення кута — один скіс, решту робить карта нормалей
    s = min(AMAX[LV], 2 * acos(max(0., 1 - TOL[LV] / r)) if TOL[LV] < r else AMAX[LV])
    return max(1, ceil(abs(a) / s - .02))
def grp(g, part='body'):
    if g not in GROUPS: GROUPS.append(g)
    _g[0], _g[1] = g, part
def _off():   # окреме місце для кожного нового острова (пакувальник потім усе складе)
    _isl[0] += 1; i = _isl[0]; return ((i % 60) * 700., (i // 60) * 700.)
def _mk(bm, m, name='s'):
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    k = GROUPS.index(_g[0]) if LV == 'L' else MATS.index(m)
    for f in bm.faces: f.material_index = k; f.smooth = True
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for i in range(max(len(MATS), 40)): me.materials.append(_slot(i))
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o
def _slot(i):
    n = 's%02d' % i; return bpy.data.materials.get(n) or bpy.data.materials.new(n)
def emit(*os_):
    for o in os_: OUT.append((o, _g[0], _g[1]))
    return os_[0]

# ---------- профілі ----------
def _u(x, y): l = hypot(x, y) or 1; return x / l, y / l
class RP:   # багатокутник із заокругленими кутами: точка (a, b[, r[, 1 — твердий кут / 0 — м'який]]); ring(d) — контур, зсунутий всередину на d
    def __init__(s, pts, hard=50):
        P = [(p[0], p[1], p[2] if len(p) > 2 else 0, p[3] if len(p) > 3 else None) for p in pts]
        if sum(P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1] for i in range(len(P))) < 0: P = P[::-1]
        n = len(P); s.k = []; s.hard = []
        L = [hypot(P[(i + 1) % n][0] - P[i][0], P[(i + 1) % n][1] - P[i][1]) for i in range(n)]
        for i in range(n):
            a, b, c = P[i - 1], P[i], P[(i + 1) % n]; d1 = _u(b[0] - a[0], b[1] - a[1]); d2 = _u(c[0] - b[0], c[1] - b[1])
            n1 = (d1[1], -d1[0]); n2 = (d2[1], -d2[0]); t = atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1])
            q = 1 + n1[0] * n2[0] + n1[1] * n2[1]; mi = ((n1[0] + n2[0]) / max(q, .05), (n1[1] + n2[1]) / max(q, .05))
            r = b[2]
            if r < RMIN[LV]: r = 0
            if r > 0 and abs(t) > .03:
                tl = r * tan(abs(t) / 2); lim = .98 * min(L[i - 1] * (.5 if a[2] else 1), L[i] * (.5 if c[2] else 1))
                if tl > lim: r *= lim / tl; tl = lim
                sg = 1 if t > 0 else -1; st = (b[0] - d1[0] * tl, b[1] - d1[1] * tl); O = (st[0] - n1[0] * r * sg, st[1] - n1[1] * r * sg); k = seg(r, t)
                for j in range(k + 1):
                    w = t * j / k; dr = (n1[0] * cos(w) - n1[1] * sin(w), n1[0] * sin(w) + n1[1] * cos(w)); s.k.append((O, dr, r, sg, b, mi)); s.hard.append(False)
            else: s.k.append((None, None, 0, 1, b, mi)); s.hard.append(abs(t) > rad(hard) if b[3] is None else bool(b[3]))
        R = s.ring(0); s.ui = []; s.uo = []; u = 0; m = len(R)
        for i in range(m):
            if i: u += hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1])
            s.ui.append(u)
            if s.hard[i] and i: u += 14
            s.uo.append(u)
        s.end = u + hypot(R[0][0] - R[-1][0], R[0][1] - R[-1][1])
    def ring(s, d):   # d — число або свій відступ для кожної точки
        r = []; D = d if hasattr(d, '__len__') else [d] * len(s.k)
        for (O, dr, R, sg, b, mi), d in zip(s.k, D):
            q = R - sg * d
            r.append((O[0] + dr[0] * sg * q, O[1] + dr[1] * sg * q) if O and q > 1e-5 else (b[0] - mi[0] * d, b[1] - mi[1] * d))
        return r
MAP = {'x': lambda a, b, t: (t, a, b), 'y': lambda a, b, t: (a, t, b), 'z': lambda a, b, t: (a, b, t)}
def _simp(P, tol):   # спрощення ламаної (Дуглас — Пекер)
    if len(P) < 3: return list(P)
    a, b = np.array(P[0]), np.array(P[-1]); d = b - a; L = np.linalg.norm(d); Q = np.array(P[1:-1])
    e = np.abs((Q[:, 0] - a[0]) * d[1] - (Q[:, 1] - a[1]) * d[0]) / L if L > 1e-9 else np.linalg.norm(Q - a, axis=1)
    k = int(e.argmax())
    return [P[0], P[-1]] if e[k] < tol else _simp(P[:k + 2], tol)[:-1] + _simp(P[k + 1:], tol)
CTOL = {'H': .008, 'L': .055}
def cur(pts, closed=True, tol=None):   # плавна крива крізь точки (Кетмулл — Ром, доцентрова); третє значення 'k' — злам. Повертає точки для prism/strip
    P = [np.array(p[:2], float) for p in pts]; n = len(P); K = [len(p) > 2 and p[2] == 'k' for p in pts]; tol = tol or CTOL[LV]
    if not closed: K[0] = K[-1] = True
    if not any(K): K[0] = 's'          # гладка замкнена крива: умовний початок
    st = [i for i in range(n) if K[i]]; R = []
    for q, i0 in enumerate(st):
        i1 = st[(q + 1) % len(st)]
        if i1 <= i0:
            if not closed: break
            i1 += n
        ch = [P[i % n] for i in range(i0, i1 + 1)]
        if len(ch) == 2: D = ch
        else:
            sm = K[i0 % n] == 's'; A = [P[(i0 - 1) % n] if sm else 2 * ch[0] - ch[1]] + ch + [P[(i1 + 1) % n] if sm else 2 * ch[-1] - ch[-2]]; D = []
            for j in range(1, len(A) - 2):
                p0, p1, p2, p3 = A[j - 1:j + 3]; t0 = 0; t1 = t0 + max(np.linalg.norm(p1 - p0), 1e-6) ** .5; t2 = t1 + max(np.linalg.norm(p2 - p1), 1e-6) ** .5; t3 = t2 + max(np.linalg.norm(p3 - p2), 1e-6) ** .5
                for t in np.linspace(t1, t2, 25)[:-1]:
                    a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1; a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2; a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
                    b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2; b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3; D.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
            D.append(ch[-1])
        D = _simp([tuple(map(float, d)) for d in D], tol)
        for j, d in enumerate(D[:-1]): R.append((d[0], d[1], 0, 1 if j == 0 and K[i0 % n] is True else 0))
    if not closed: e = P[-1]; R.append((float(e[0]), float(e[1]), 0, 1))
    return R
def ends(c, rnd):   # сходинки торця: (відступ уздовж осі, відступ контуру, довжина по дузі)
    if not c: return [(0, 0, 0)]
    k = (6 if LV == 'H' else 2 if abs(c) >= 1.7 else 1) if rnd else 1
    if k == 1: return [(0, c, 0), (abs(c), 0, abs(c) * 1.414)]
    return [(abs(c) * (1 - cos(pi / 2 * j / k)), c * (1 - sin(pi / 2 * j / k)), abs(c) * pi / 2 * j / k) for j in range(k + 1)]
def prism(ax, pts, t0, t1, c0=0, c1=None, m='blue', hard=50, rnd=False):
    # видавлений профіль: 'x' — точки (y,z), 'y' — (x,z), 'z' — (x,y). c0/c1 — фаска (rnd — заокруглення) торців; від'ємна розширює торець (для вирізів)
    if c1 is None: c1 = c0
    c0 = c0 if abs(c0) >= CMIN[LV] else 0; c1 = c1 if abs(c1) >= CMIN[LV] else 0
    rp = RP(pts, hard); M = MAP[ax]; h = t1 - t0 - abs(c0) - abs(c1); E0, E1 = ends(c0, rnd), ends(c1, rnd)
    lv = [(t0 + a, d, v - E0[-1][2]) for a, d, v in E0] + [(t1 - a, d, h + E1[-1][2] - v) for a, d, v in E1[::-1]]
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('uv'); P = [rp.ring(d) for t, d, v in lv]
    R = [[bm.verts.new(M(a, b, t)) for a, b in p] for p, (t, d, v) in zip(P, lv)]; n = len(R[0]); O = _off()
    for (A, B, la, lb) in zip(R, R[1:], lv, lv[1:]):
        for i in range(n):
            j = (i + 1) % n; f = bm.faces.new((A[i], A[j], B[j], B[i])); u0 = rp.uo[i]; u1 = rp.ui[j] if j else rp.end
            for l, q in zip(f.loops, ((u0, la[2]), (u1, la[2]), (u1, lb[2]), (u0, lb[2]))): l[uv].uv = (q[0] + O[0], q[1] + O[1])
    for A, p in ((R[0][::-1], P[0][::-1]), (R[-1], P[-1])):
        f = bm.faces.new(A); O = _off()
        for l, q in zip(f.loops, p): l[uv].uv = (q[0] + O[0], q[1] + O[1])
    return _mk(bm, m)
def prismv(ax, pts, t0, t1, rf, m='blue', hard=50, k=None):
    # видавлений профіль, у якого заокруглення торців міняється вздовж контуру: rf(a, b) — радіус у цій точці
    rp = RP(pts, hard); M = MAP[ax]; P0 = rp.ring(0); r = [rf(a, b) for a, b in P0]; rm = max(r); k = k or max(2, seg(rm, pi / 2)); L = []
    for j in range(k + 1): w = pi / 2 * j / k; L.append((rp.ring([q * (1 - sin(w)) for q in r]), [t0 + q * (1 - cos(w)) for q in r], rm * w))
    h = t1 - t0 - 2 * rm; e = L[-1][2]; L += [(p, [t0 + t1 - t for t in T], e + h + e - v) for p, T, v in L[::-1]]
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('uv'); R = [[bm.verts.new(M(a, b, t)) for (a, b), t in zip(p, T)] for p, T, v in L]; n = len(P0); O = _off()
    for A, B, la, lb in zip(R, R[1:], L, L[1:]):
        for i in range(n):
            j = (i + 1) % n; f = bm.faces.new((A[i], A[j], B[j], B[i])); u0 = rp.uo[i]; u1 = rp.ui[j] if j else rp.end
            for l, q in zip(f.loops, ((u0, la[2]), (u1, la[2]), (u1, lb[2]), (u0, lb[2]))): l[uv].uv = (q[0] + O[0], q[1] + O[1])
    for A, p in ((R[0][::-1], L[0][0][::-1]), (R[-1], L[-1][0])):
        f = bm.faces.new(A); O = _off()
        for l, q in zip(f.loops, p): l[uv].uv = (q[0] + O[0], q[1] + O[1])
    return _mk(bm, m)
def spline(xs, ys):   # гладка функція крізь точки (монотонний кубічний Ерміт)
    xs, ys = np.array(xs, float), np.array(ys, float); d = np.diff(ys) / np.diff(xs); t = np.r_[d[0], [0 if a * b <= 0 else 2 * a * b / (a + b) for a, b in zip(d, d[1:])], d[-1]]
    def f(x): i = int(np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)); h = xs[i + 1] - xs[i]; u = min(1, max(0, (x - xs[i]) / h)); return float((1 + 2 * u) * (1 - u) ** 2 * ys[i] + u * (1 - u) ** 2 * h * t[i] + u * u * (3 - 2 * u) * ys[i + 1] + u * u * (u - 1) * h * t[i + 1])
    return f
def rrect(x0, x1, z0, z1, r, n):   # заокруглений прямокутник сталою кількістю точок (для лофтів): n — точок на кут
    P = []
    for cx, cz, a in ((x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180), (x1 - r, z0 + r, 270)): P += [(cx + r * cos(rad(a + 90 * j / (n - 1))), cz + r * sin(rad(a + 90 * j / (n - 1)))) for j in range(n)]
    return P
def rr(a0, a1, b0, b1, r=0): return [(a0, b0, r), (a1, b0, r), (a1, b1, r), (a0, b1, r)]
def box(x0, x1, y0, y1, z0, z1, c=0, m='blue', ax='y', r=None):
    r = c if r is None else r
    return prism(ax, {'x': rr(y0, y1, z0, z1, r), 'y': rr(x0, x1, z0, z1, r), 'z': rr(x0, x1, y0, y1, r)}[ax], *{'x': (x0, x1), 'y': (y0, y1), 'z': (z0, z1)}[ax], c, m=m)
def strip(path, th):   # смуга сталої товщини вздовж ламаної (a, b[, r]) -> контур
    P = [(p[0], p[1], p[2] if len(p) > 2 else 0) for p in path]; A, B = [], []
    for i, p in enumerate(P):
        d1 = _u(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) if i else None; d2 = _u(P[i + 1][0] - p[0], P[i + 1][1] - p[1]) if i < len(P) - 1 else None
        d1 = d1 or d2; d2 = d2 or d1; n1 = (-d1[1], d1[0]); n2 = (-d2[1], d2[0]); q = 1 + n1[0] * n2[0] + n1[1] * n2[1]; k = ((n1[0] + n2[0]) / q * th / 2, (n1[1] + n2[1]) / q * th / 2)
        t = d1[0] * d2[1] - d1[1] * d2[0]; r = p[2]
        A.append((p[0] + k[0], p[1] + k[1], max(0, r - th / 2 if t > 0 else r + th / 2) if r else 0)); B.append((p[0] - k[0], p[1] - k[1], max(0, r + th / 2 if t > 0 else r - th / 2) if r else 0))
    return A + B[::-1]

# ---------- тіла обертання, перерізи, прути ----------
def frame(d):
    d = Vector(d).normalized(); a = Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((1, 0, 0)); e1 = a.cross(d).normalized(); return d, e1, d.cross(e1)
def nseg(r, n=None):
    if n: return n
    k = seg(r, 2 * pi); return max({'H': 32, 'L': 8}[LV], k + k % 2)
def lathe(prof, p=(0, 0, 0), d=(0, 1, 0), n=None, m='blue', hard=50, a0=0, cap=(True, True)):
    # prof: [(s, r)] вздовж осі d від точки p
    d, e1, e2 = frame(d); p = Vector(p); n = nseg(max(r for s, r in prof), n); bm = bmesh.new(); uv = bm.loops.layers.uv.new('uv'); R = []
    P = [q for i, q in enumerate(prof) if i == 0 or hypot(q[0] - prof[i - 1][0], q[1] - prof[i - 1][1]) > 1e-4]
    if LV != 'H':   # дрібні фаски осі на низькій моделі зливаємо
        Q = [P[0]]
        for i in range(1, len(P)):
            if hypot(P[i][0] - Q[-1][0], P[i][1] - Q[-1][1]) < RMIN[LV] * 1.25 and i < len(P) - 1: continue
            Q.append(P[i])
        P = Q
    an = [a0 + 2 * pi * i / n for i in range(n + 1)]
    for s, r in P: R.append([bm.verts.new(p + d * s + (e1 * cos(a) + e2 * sin(a)) * r) for a in an[:n]] if r > 1e-6 else [bm.verts.new(p + d * s)])
    chain = []   # ланцюжки ділянок без твердого зламу мають спільний острів
    for i in range(len(P) - 1):
        ds, dr = P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]; a = atan2(dr, ds)
        flat = abs(dr) > 2.4 * abs(ds)
        if i and not flat and not chain[-1][3] and abs((a - chain[-1][2] + pi) % (2 * pi) - pi) <= rad(hard): c = chain[-1][0]; v = chain[-1][1] + chain[-1][4]
        else: c = _off(); v = 0
        chain.append((c, v, a, flat, hypot(ds, dr)))
    ref = {}
    for i, c in enumerate(chain): ref[c[0]] = max(ref.get(c[0], 0), P[i][1], P[i + 1][1])
    for i, (O, v, a, flat, le) in enumerate(chain):
        A, B = R[i], R[i + 1]; ra, rb = P[i][1], P[i + 1][1]; k = ref[O]
        for j in range(n):
            q = (j + 1) % n; vs = []; us = []
            def add(X, r, jj, jr, vv):
                vs.append(X[jj % len(X)] if len(X) > 1 else X[0]); us.append((r * cos(an[jr]) if flat else an[jr] * k, r * sin(an[jr]) if flat else vv))
            add(A, ra, j, j, v)
            if len(A) > 1: add(A, ra, q, j + 1, v)
            if len(B) > 1: add(B, rb, q, j + 1, v + le)
            add(B, rb, j, j, v + le)
            if len(A) == 1 and not flat: us[0] = ((an[j] + an[j + 1]) / 2 * k, v)
            if len(B) == 1 and not flat: us[-1] = ((an[j] + an[j + 1]) / 2 * k, v + le)
            f = bm.faces.new(vs)
            for l, z in zip(f.loops, us): l[uv].uv = (z[0] + O[0], z[1] + O[1])
    for e, X, r in ((0, R[0], P[0][1]), (1, R[-1], P[-1][1])):
        if len(X) > 1 and cap[e]:
            f = bm.faces.new(X); O = _off()
            for l, a in zip(f.loops, an): l[uv].uv = (r * cos(a) + O[0], r * sin(a) + O[1])
    return _mk(bm, m)
def rod(p0, p1, r, c=0, n=None, m='blue', a0=0):
    p0, p1 = Vector(p0), Vector(p1); L = (p1 - p0).length
    c = c if c >= CMIN[LV] * .8 else 0
    return lathe([(0, r - c), (c, r), (L - c, r), (L, r - c)] if c else [(0, r), (L, r)], p0, p1 - p0, n, m, a0=a0)
def ringt(p, d, r0, r1, h, c=0, n=None, m='blue'):   # кільце (трубка) вздовж d
    a = lathe([(0, r1 - c), (c, r1), (h - c, r1), (h, r1 - c)] if c and c >= CMIN[LV] else [(0, r1), (h, r1)], p, d, n, m)
    return cut(a, lathe([(-1, r0), (h + 1, r0)], p, d, n, m))
def loft(secs, m='wood', cuts=(0,), caps=(True, True), hard=60):
    # перерізи однакової довжини; cuts — де розрізати розгортку
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('uv'); S = [[Vector(q) for q in s] for s in secs]; n = len(S[0]); R = [[bm.verts.new(q) for q in s] for s in S]
    us = np.zeros(n + 1)
    for j in range(n): us[j + 1] = us[j] + sum((s[(j + 1) % n] - s[j]).length for s in S) / len(S)
    vs = [0]
    for a, b in zip(S, S[1:]): vs.append(vs[-1] + sum((y - x).length for x, y in zip(a, b)) / n)
    O = {}
    cs = sorted(set(c % n for c in cuts))
    def isl(j):
        k = max([c for c in cs if c <= j], default=cs[-1] - n); O.setdefault(k, _off()); return O[k], k
    for i in range(len(S) - 1):
        for j in range(n):
            q = (j + 1) % n; o, k = isl(j); f = bm.faces.new((R[i][j], R[i][q], R[i + 1][q], R[i + 1][j])); w = us[-1] if j < cs[0] else 0
            for l, z in zip(f.loops, ((us[j] + w, vs[i]), (us[j + 1] + w, vs[i]), (us[j + 1] + w, vs[i + 1]), (us[j] + w, vs[i + 1]))): l[uv].uv = (z[0] + o[0], z[1] + o[1])
    for e, X, s in ((0, R[0], S[0]), (1, R[-1], S[-1])):
        if caps[e]:
            f = bm.faces.new(X); o = _off(); c = sum(s, Vector()) / n; nn = Vector()
            for j in range(n): nn += (s[j] - c).cross(s[(j + 1) % n] - c)
            _, a, b = frame(nn)
            for l, z in zip(f.loops, s): l[uv].uv = ((z - c).dot(a) + o[0], (z - c).dot(b) + o[1])
    return _mk(bm, m)
def sup(w, d, e, n, tw=0, a0=.5):   # заокруглений переріз (суперелипс): w — ширина, d — глибина, tw — звуження до переду
    r = []
    for i in range(n):
        t = 2 * pi * (i + a0) / n; c, s = cos(t), sin(t); y = d / 2 * math.copysign(abs(s) ** (2 / e), s); r.append((w / 2 * math.copysign(abs(c) ** (2 / e), c) * (1 - tw * y / (d / 2)), y))
    return r
def wire(path, r, n=None, closed=False, m='blue'):   # прут уздовж ламаної
    P = [Vector(q) for q in path]; n = n or {'H': 20, 'L': 6}[LV]; N = len(P); T = []
    for i in range(N):
        a = P[i - 1] if i or closed else P[i]; b = P[(i + 1) % N] if i < N - 1 or closed else P[i]; T.append((b - a).normalized())
    _, u, _ = frame(T[0]); S = []
    for i in range(N):
        u = (u - T[i] * u.dot(T[i])).normalized(); w = T[i].cross(u); S.append([P[i] + (u * cos(2 * pi * j / n) + w * sin(2 * pi * j / n)) * r for j in range(n)])
    if closed: S.append(S[0]); return loft(S, m, caps=(False, False))
    return loft(S, m)
def arc(c, r, a0, a1, ax='x', n=None):   # точки дуги навколо осі
    n = n or max(2, seg(r, rad(a1 - a0)) + 1); f = MAP[ax]
    return [Vector(f(c[0] + r * cos(rad(a0 + (a1 - a0) * i / (n - 1))), c[1] + r * sin(rad(a0 + (a1 - a0) * i / (n - 1))), c[2])) for i in range(n)]

# ---------- перетворення й булеві ----------
def mv(o, M): o.data.transform(M); o.data.update(); return o
def at(p): return Matrix.Translation(Vector(p))
def rot(a, ax, p=(0, 0, 0)): return at(p) @ Matrix.Rotation(rad(a), 4, ax) @ at(-Vector(p))
def dup(o): q = o.copy(); q.data = o.data.copy(); bpy.context.scene.collection.objects.link(q); return q
def mirx(o):   # дзеркальна копія ліворуч/праворуч, розгортку теж віддзеркалюємо (щоб карта нормалей не перевернулась)
    q = dup(o); me = q.data; me.transform(Matrix.Scale(-1, 4, (1, 0, 0))); me.flip_normals(); me.uv_layers[0].data
    a = np.zeros(len(me.loops) * 2, 'f'); me.uv_layers[0].data.foreach_get('uv', a); f = _off(); a[0::2] = -a[0::2] + 43000 + f[0]; a[1::2] += f[1]; me.uv_layers[0].data.foreach_set('uv', a); return q
def kill(o): me = o.data; bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
def tie(os_):   # просто складає кілька тіл в один об'єкт
    os_ = [o for o in os_ if o]
    if len(os_) == 1: return os_[0]
    bm = bmesh.new()
    for o in os_: bm.from_mesh(o.data)
    me = os_[0].data; bm.to_mesh(me); bm.free()
    for o in os_[1:]: kill(o)
    return os_[0]
def boo(a, bs, op, solver='MANIFOLD'):
    bs = [b for b in bs if b]
    if not bs: return a
    C = bpy.data.collections.new('c'); bpy.context.scene.collection.children.link(C)
    for b in bs: bpy.context.scene.collection.objects.unlink(b); C.objects.link(b)
    m = a.modifiers.new('b', 'BOOLEAN'); m.operation = op; m.solver = solver; m.operand_type = 'COLLECTION'; m.collection = C
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(a.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    n0 = len(a.data.polygons); a.modifiers.clear(); old = a.data
    if not len(me.polygons): print('!! порожній результат булевої', op, n0, len(bs), [len(b.data.polygons) for b in bs]); bpy.data.meshes.remove(me)
    else: a.data = me; bpy.data.meshes.remove(old)
    for b in bs: kill(b)
    bpy.data.collections.remove(C); return a
def cut(a, *bs): return boo(a, bs, 'DIFFERENCE')
def fuse(a, *bs): return boo(a, bs, 'UNION')
def sect(a, b): return boo(a, [b], 'INTERSECT')
def shifted(M, fn, *a, **k):   # та сама деталь в іншому місці
    n = len(OUT); fn(*a, **k)
    for o, _, _ in OUT[n:]: mv(o, M)
def remat(n, d):   # інший матеріал для вже зібраних деталей (з n-ї); у грі матеріал лише в картах, тому низьку модель не чіпаємо
    if LV == 'L': return
    t = np.arange(max(len(MATS), 40))
    for a, b in d.items(): t[MATS.index(a)] = MATS.index(b)
    for o, _, _ in OUT[n:]: q = np.zeros(len(o.data.polygons), 'i'); o.data.polygons.foreach_get('material_index', q); o.data.polygons.foreach_set('material_index', t[q].astype('i'))
H = lambda: LV == 'H'

# ---------- кріплення (лише на високій моделі, у грі вони в карті нормалей) ----------
def fr3(d): f, e1, e2 = frame(d); return Matrix((e1, e2, f)).transposed().to_4x4()
def body_mat(o): return MATS[o.data.polygons[0].material_index]
def screw(o, p, d, r, turn=0., m='nitre', dome=.35):   # гвинт із прямим шліцом: p — точка на поверхні, d — назовні; голівка трохи втоплена й опукла
    if not H(): return
    p, d = Vector(p), Vector(d).normalized()
    cut(o, lathe([(-2.2, r + .16), (-.30, r + .16), (.4, r + .75)], p, d, 48, body_mat(o)))
    s = lathe([(-2.6, r), (-.42, r), (-.22, r - .12)] + [(-.22 + dome * sin(rad(w)), (r - .12) * cos(rad(w))) for w in (20, 40, 60, 78)] + [(-.22 + dome, 0)], p, d, 48, m)
    t = mv(box(-r * 1.3, r * 1.3, -r * .15, r * .15, -.95, 2, m=m, ax='z'), Matrix.Translation(p) @ fr3(d) @ Matrix.Rotation(turn, 4, 'Z')); emit(cut(s, t))
def pinn(o, p, d, r, up=.12, m='nitre', ring=True):   # штифт
    if not H(): return
    p, d = Vector(p), Vector(d).normalized()
    if ring: cut(o, lathe([(-.9, r + .12), (-.15, r + .12), (.3, r + .5)], p, d, 40, body_mat(o)))
    emit(lathe([(-1.4, r), (up - .32, r), (up - .06, r - .3), (up, 0)], p, d, 40, m))
