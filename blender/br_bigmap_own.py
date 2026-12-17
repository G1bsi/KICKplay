# Батл Рояль, велика карта: ВЛАСНІ будинки й авто замість моделей зі Sketchfab (були в bigmap_ext.glb).
# Назви (S_*), габарити й орієнтація ті самі, що в старих, тож bigmap.json (розстановка, рельєф, дерева) не міняється.
# Запуск: E:\Blender\blender.exe -b --factory-startup --python blender/br_bigmap_own.py
# Результат: public/models/br/bigmap_own.glb. Матеріали — спільні з рештою карти (BR_<клас>): вершинний колір × детальна текстура.
import bpy, bmesh, os, sys, math, json, random
from mathutils import Vector, Matrix, noise
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree
ROOT = r'D:\KICKplay-main'
_s = open(os.path.join(ROOT, 'blender', 'br_bigmap.py'), encoding='utf-8').read()
_s = _s[_s.index('RNG = random.Random(4242)'):_s.index("@model('L_Bhouse1'")]
_i = open(os.path.join(ROOT, 'blender', 'br_island3.py'), encoding='utf-8').read()
exec(compile(_i[:_i.index('# ── сцена: матеріал')], 'br_island3_head', 'exec'))
exec(compile(_s, 'br_bigmap_head', 'exec'))
OUT = os.path.join(ROOT, 'public', 'models', 'br')

TEXT['slate'] = 2.4; TEXT['rust'] = 3.6
RNG = random.Random(77); OWN = {}
def own(name, **kw):
    def d(fn): g = Geo(); fn(g); OWN[name] = (g, kw); return fn
    return d
C = {k: lin(v) for k, v in dict(
    pan='#b0a693', pan2='#a69c8a', pan3='#b7ad99', seam='#6f6a5f', roofg='#6d7275', pframe='#6b5646', wframe='#c9c5b8', pglass='#565a58', curt='#8d8a80', rail='#6e4836', railb='#5b7288',
    brickr='#7d463d', brickd='#643630', shut='#9aa0a0', shutb='#5f7f8c', zinc='#737671', zinc2='#656863', beige='#a8977a',
    logg='#6b645b', logd='#4b443d', trimg='#8fa287', trimd='#5f7a5c', trimr='#784a49', slate='#b4b3ae', slated='#a0a3a1',
    blue='#4a6062', blue2='#51686a', trimw='#b5a895', post='#7d6a58', shing='#6d6a59', shing2='#7d705a', pale='#86a4bd', deck='#5b5753', dr='#7b6a62',
    plast='#bdb6a7', plasd='#9c9585', rroof='#94583f', rroof2='#7f4a38', oxide='#74503c', oxd='#463b36', rustb='#633f2d', clap='#5f5550', clapl='#95918a', steel2='#8e9698', wing='#b9c4c8',
    barn='#6c302b', barnd='#532624', barnr='#6b4438', barnr2='#4d3a36', planks='#a3937f', corrb='#2b2d30', corrw='#8fa0aa', carb='#2c3950', carr='#75482f', tyre='#1e1f21', seat='#3a3632').items()}
def sm(a, b, x): t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def lerp(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))
def bil(P, u, v): a, b, c, d = P; return lerp(lerp(a, b, u), lerp(d, c, u), v)
def patch(g, P, nu, nv, col, tex, jit=0.02, skip=None, uvr=False):
    """чотирикутник P (нижній лівий, нижній правий, верхній правий, верхній лівий — дивлячись зовні), поділений на nu×nv"""
    nu = max(1, int(nu)); nv = max(1, int(nv)); V = [bil(P, i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]; F = []; w = nu + 1
    for j in range(nv):
        for i in range(nu):
            if skip and skip(i, j): continue
            F.append((j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i))
    lu = (Vector(P[1]) - Vector(P[0])).length / TEXT[tex]; lv = (Vector(P[3]) - Vector(P[0])).length / TEXT[tex]
    def uv(k): u, v = (k % w) / nu * lu, (k // w) / nv * lv; return (v, u) if uvr else (u, v)
    g.add(V, F, col, None, jit=jit, tex=tex, uvs=[[uv(k) for k in f] for f in F])
def FR(x0, x1, y0, y1):
    """фасади прямокутника: F (−y), B (+y), L (−x), R (+x); локально стіна вздовж x, назовні −y"""
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return dict(F=TR((cx, y0, 0)), B=TR((cx, y1, 0), (0, 0, math.pi)), L=TR((x0, cy, 0), (0, 0, -math.pi / 2)), R=TR((x1, cy, 0), (0, 0, math.pi / 2)))
def mp(M, x, y, z): return tuple(M @ Vector((x, y, z)))
def wall(g, M, w, z0, z1, col, tex, step=1.6, jit=0.02, d=0.0, uvr=False):
    patch(g, [mp(M, -w / 2, -d, z0), mp(M, w / 2, -d, z0), mp(M, w / 2, -d, z1), mp(M, -w / 2, -d, z1)], math.ceil(w / step), math.ceil((z1 - z0) / step), col, tex, jit, uvr=uvr)
def walls4(g, x0, x1, y0, y1, z0, z1, col, tex, step=1.6, d=0.0, sides='FBLR', uvr=False):
    R = FR(x0, x1, y0, y1)
    for s in sides: wall(g, R[s], ((x1 - x0) if s in 'FB' else (y1 - y0)) + 2 * d, z0, z1, col, tex, step, d=d, uvr=uvr)
    return R
def slab(g, M, x0, x1, z0, z1, d, col, tex='flat', back=0.0):
    """виступ на стіні: коробка без задньої грані"""
    V = [(x0, -d, z0), (x1, -d, z0), (x1, -d, z1), (x0, -d, z1), (x0, back, z0), (x1, back, z0), (x1, back, z1), (x0, back, z1)]
    g.add(V, [(0, 1, 2, 3), (3, 2, 6, 7), (4, 5, 1, 0), (4, 0, 3, 7), (1, 5, 6, 2)], col, M, jit=0.03, tex=tex)
def quad(g, M, x0, x1, z0, z1, d, col, tex='flat', jit=0.0): g.add([(x0, -d, z0), (x1, -d, z0), (x1, -d, z1), (x0, -d, z1)], [(0, 1, 2, 3)], col, M, jit=jit, tex=tex)
def window(g, M, x, z, w, h, fr, glass=None, mull=(0.5,), tran=None, t=0.07, d=0.06, sill=None, curt=0.0, trim=None, tw=0.16):
    """вікно: скло, рама, імпости, за бажанням — штора, підвіконня й широкий наличник"""
    x0, x1, z0, z1 = x - w / 2, x + w / 2, z - h / 2, z + h / 2
    quad(g, M, x0, x1, z0, z1, 0.012, glass or C['pglass'], 'glass')
    if curt: quad(g, M, x0, x0 + w * curt, z0, z1, 0.016, C['curt'], 'flat', 0.1)
    for a, b, c, e in ((x0 - t / 2, x1 + t / 2, z1 - t / 2, z1 + t / 2), (x0 - t / 2, x1 + t / 2, z0 - t / 2, z0 + t / 2), (x0 - t / 2, x0 + t / 2, z0, z1), (x1 - t / 2, x1 + t / 2, z0, z1)): slab(g, M, a, b, c, e, d, fr)
    for m in mull: quad(g, M, x0 + w * m - t * 0.4, x0 + w * m + t * 0.4, z0, z1, d * 0.7, fr)
    if tran: quad(g, M, x0, x1, z0 + h * tran - t * 0.4, z0 + h * tran + t * 0.4, d * 0.72, fr)
    if sill: slab(g, M, x0 - 0.1, x1 + 0.1, z0 - 0.12, z0 - 0.05, 0.16, sill, 'concrete')
    if trim:
        for a, b, c, e, dd in ((x0 - tw, x0 - 0.02, z0 - tw, z1 + tw, 0.05), (x1 + 0.02, x1 + tw, z0 - tw, z1 + tw, 0.05), (x0 - tw - 0.05, x1 + tw + 0.05, z1 + 0.02, z1 + tw * 1.5, 0.08), (x0 - tw - 0.03, x1 + tw + 0.03, z0 - tw * 1.2, z0 - 0.02, 0.07)): slab(g, M, a, b, c, e, dd, trim, 'wood')
def crown(g, M, x, z, w, h, col, d=0.07):   # різьблений верх наличника
    g.add([(x - w / 2, -d, z), (x + w / 2, -d, z), (x + w * 0.28, -d, z + h * 0.55), (x, -d, z + h), (x - w * 0.28, -d, z + h * 0.55)], [(0, 1, 2, 3, 4)], col, M, jit=0.02, tex='wood')
def bar(g, V, col, M):   # пласка смужка, видима з обох боків (грані окремі: спільні вершини псують сітку)
    for q in (V, V[::-1]): g.add(q, [(0, 1, 2, 3)], col, M, jit=0, tex='metal')
def rbeam(g, a, b, t, col, tex='metal'): beam(g, a, b, t, col, tex=tex)
def slope(g, a, b, c, d, col, tex, step=1.3, th=0.08, under=None, jit=0.03):
    """скат даху a,b (карниз) → c,d (гребінь) з товщиною та підшивкою знизу"""
    a, b, c, d = map(Vector, (a, b, c, d)); n = (b - a).cross(d - a).normalized()
    patch(g, [tuple(p) for p in (a, b, c, d)], math.ceil((b - a).length / step), math.ceil((d - a).length / step), col, tex, jit)
    e = [p - n * th for p in (a, b, c, d)]; u = under or C['logd']
    g.add([tuple(p) for p in (e[0], e[1], e[2], e[3])], [(3, 2, 1, 0)], u, None, jit=0.02, tex='wood')
    P = [a, b, c, d]
    for i in range(4): j = (i + 1) % 4; g.add([tuple(e[i]), tuple(e[j]), tuple(P[j]), tuple(P[i])], [(0, 1, 2, 3)], u, None, jit=0.02, tex='flat')

# ══ П'ЯТИПОВЕРХІВКА 28.8×12.4×15 ══
@own('S_panel5', dirt=0.9)
def _(g):
    X, Y, Z0, FH = 14.15, 5.35, 0.75, 2.62; H = Z0 + FH * 5
    R = FR(-X, X, -Y, Y); NC = 11; CW = 2 * X / NC
    cols = [C['pan'], C['pan2'], C['pan3'], C['pan']]
    for s in 'FBLR':
        M = R[s]; W = 2 * X if s in 'FB' else 2 * Y; n = NC if s in 'FB' else 4
        wall(g, M, W, -0.6, Z0, C['plasd'], 'concrete', CW, d=0.05)
        for fl in range(5):                                                    # панелі: кожна трохи іншого тону, між ними шви
            for k in range(n):
                a, b = -W / 2 + W / n * k, -W / 2 + W / n * (k + 1); z0, z1 = Z0 + fl * FH, Z0 + (fl + 1) * FH
                patch(g, [mp(M, a, 0, z0), mp(M, b, 0, z0), mp(M, b, 0, z1), mp(M, a, 0, z1)], 2, 2, RNG.choice(cols), 'plaster', 0.0)
        for fl in range(6): quad(g, M, -W / 2, W / 2, Z0 + fl * FH - 0.025, Z0 + fl * FH + 0.025, 0.008, C['seam'])
        for k in range(1, n): quad(g, M, -W / 2 + W / n * k - 0.02, -W / 2 + W / n * k + 0.02, Z0, H, 0.008, C['seam'])
    # ряди: W — вікно, N — вузьке, B — балкон, S — сходова клітка
    PLAN = {'F': 'WNNBWSNBNSN', 'B': 'WSNBNSWBNNN'}
    for s in 'FB':
        M = R[s]
        for k, t in enumerate(PLAN[s]):
            x = -X + CW * (k + 0.5)
            for fl in range(5):
                zc = Z0 + fl * FH + 1.5
                fr = C['wframe'] if RNG.random() < 0.45 else C['pframe']
                if t in 'WN':
                    if fl == 0 and ((s == 'F' and k == 1) or (s == 'B' and k == 9)): continue
                    window(g, M, x, zc, 1.45 if t == 'W' else 1.15, 1.3, fr, mull=(0.62,), curt=RNG.choice((0, 0, 0.3, 0.5, 1.0)) * 0.98, sill=C['pan2'], tran=None)
                elif t == 'S':
                    if fl == 0: continue
                    window(g, M, x, zc - 0.35, 0.95, 2.0, C['pframe'], mull=(), tran=0.45)
                else:
                    window(g, M, x - 0.38, zc, 1.1, 1.3, fr, mull=(0.5,), curt=RNG.choice((0, 0.4, 1.0)))
                    window(g, M, x + 0.62, zc - 0.33, 0.75, 2.0, fr, mull=(), tran=0.4)
                    if fl == 0: continue
                    zb = Z0 + fl * FH + 0.08; w = 2.7; D = 0.82
                    slab(g, M, x - w / 2, x + w / 2, zb - 0.14, zb, D, C['pan2'], 'concrete')
                    rc = C['railb'] if RNG.random() < 0.3 else C['rail']
                    for z in (zb + 0.1, zb + 0.98): slab(g, M, x - w / 2, x + w / 2, z - 0.025, z + 0.025, D, rc, 'metal', back=-D + 0.05)
                    for sx in (-1, 1):
                        slab(g, M, x + sx * w / 2 - 0.025, x + sx * w / 2 + 0.025, zb + 0.95, zb + 1.0, D, rc, 'metal')
                        quad(g, M, x + sx * (w / 2 - 0.02) - 0.02, x + sx * (w / 2 - 0.02) + 0.02, zb, zb + 1.0, D, rc, 'metal')
                        for q in range(4): yy = -D * (q + 0.5) / 4; bar(g, [(x + sx * w / 2, yy - 0.012, zb), (x + sx * w / 2, yy + 0.012, zb), (x + sx * w / 2, yy + 0.012, zb + 1), (x + sx * w / 2, yy - 0.012, zb + 1)], rc, M)
                    if RNG.random() < 0.45: quad(g, M, x - w / 2, x + w / 2, zb + 0.12, zb + 0.95, D - 0.01, RNG.choice((C['railb'], C['curt'], C['rail'])), 'corr', 0.05)
                    for q in range(13): xx = x - w / 2 + w * (q + 0.5) / 13; bar(g, [(xx - 0.02, -D, zb), (xx + 0.02, -D, zb), (xx + 0.02, -D, zb + 1), (xx - 0.02, -D, zb + 1)], rc, M)
    def entry(M, x, w, big):
        quad(g, M, x - w / 2, x + w / 2, Z0 - 0.35, Z0 + 1.85, 0.07, C['steel2'] if not big else C['oxd'], 'metal'); slab(g, M, x - w / 2 - 0.1, x + w / 2 + 0.1, Z0 + 1.85, Z0 + 1.97, 0.12, C['pan2'], 'concrete')
        if big:
            quad(g, M, x - 0.015, x + 0.015, Z0 - 0.35, Z0 + 1.85, 0.075, C['seam'])
            slab(g, M, x - w / 2 - 0.45, x + w / 2 + 0.45, Z0 + 2.0, Z0 + 2.16, 1.15, C['pan2'], 'concrete')
            for sx in (-1, 1): slab(g, M, x + sx * (w / 2 + 0.28) - 0.05, x + sx * (w / 2 + 0.28) + 0.05, -0.2, Z0 + 2.0, 1.0, C['pan2'], 'concrete', back=-0.9)
        for q in range(2): slab(g, M, x - w / 2 - 0.35 + q * 0.12, x + w / 2 + 0.35 - q * 0.12, -0.5, 0.18 + q * 0.2, 0.83 - q * 0.36, C['pan3'], 'concrete')
    entry(R['F'], -X + CW * 1.5, 0.95, False); entry(R['F'], -X + CW * 5.5, 1.5, True); entry(R['F'], -X + CW * 9.5, 1.5, True)
    entry(R['B'], -X + CW * 1.5, 1.5, True); entry(R['B'], -X + CW * 5.5, 1.5, True); entry(R['B'], -X + CW * 9.5, 0.95, False)
    for s in 'LR':
        for fl in range(5): window(g, R[s], 0.0, Z0 + fl * FH + 1.5, 0.8, 1.3, C['pframe'], mull=())
    for s, ks in (('F', (1, 3, 4, 8)), ('B', (3, 8, 10))):                   # водостічні труби
        for k in ks: slab(g, R[s], -X + CW * k - 0.06, -X + CW * k + 0.06, 0.2, H, 0.14, C['zinc2'], 'metal')
    for sx in (-1, 1):
        for s in 'FB': slab(g, R[s], sx * (X - 0.1) - 0.06, sx * (X - 0.1) + 0.06, 0.2, H, 0.14, C['zinc2'], 'metal')
    # газова труба вздовж другого поверху
    for s in 'FB': slab(g, R[s], -X + 0.3, X - 0.3, Z0 + FH * 0.96, Z0 + FH * 0.96 + 0.05, 0.10, C['pan3'], 'metal')
    # дах із карнизом
    walls4(g, -X, X, -Y, Y, H, H + 0.42, C['pan2'], 'concrete', 3.0, d=0.26); Xo, Yo = X + 0.26, Y + 0.26
    patch(g, [(-Xo, Yo, H), (Xo, Yo, H), (Xo, -Yo, H), (-Xo, -Yo, H)], 1, 1, C['oxd'], 'concrete')
    patch(g, [(-Xo, -Yo, H + 0.42), (Xo, -Yo, H + 0.42), (Xo, Yo, H + 0.42), (-Xo, Yo, H + 0.42)], 12, 5, C['roofg'], 'concrete', 0.05)
    zr = H + 0.42; box(g, (17.0, 0.5, 0.22), (-0.5, 0.2, zr + 0.11), C['zinc'], tex='metal')
    for x in (-5.5, 2.6): box(g, (1.1, 0.75, 0.75), (x, 0.4, zr + 0.37), Q['brick'], tex='brick'); box(g, (1.25, 0.9, 0.08), (x, 0.4, zr + 0.78), Q['dconc'], tex='concrete')
    for (x, y) in ((-10, -0.8), (-8, 1.6), (0, -1.2), (2.0, 1.4), (6.5, 1.2), (9.2, -0.6)): cyl(g, 0.32, 0.32, 0.28, (x, y, zr), C['zinc'], n=8, tex='metal'); cyl(g, 0.40, 0.1, 0.16, (x, y, zr + 0.28), C['pan3'], n=8, tex='metal')
    rbeam(g, (11.5, 0.3, zr), (11.5, 0.3, 15.02), 0.05, C['rail']); rbeam(g, (11.1, 0.3, 14.85), (11.9, 0.3, 14.85), 0.03, C['rail'])

# ══ ІРЖАВИЙ АРКОВИЙ АНГАР 32.4×19.2 (вісь уздовж x) ══
def hprof(k, n, R=9.45, H=8.75):
    a = math.pi * k / n; s, c = math.sin(a), math.cos(a); return (-R * (abs(c) ** 0.82) * (1 if c > 0 else -1), H * (s ** 0.82))   # трохи «квадратніша» арка
@own('S_hangar', rust=0.95, dirt=0.6, blotch=1)
def _(g):
    n, XE = 14, 15.6; N2 = 34
    prof = [hprof(k, n) for k in range(n + 1)]
    def ring(x, off=0.0, rag=0.0):
        out = []
        for k, (y, z) in enumerate(prof):
            dx = rag * (noise.noise(Vector((k * 1.7, x, 3.1))) * 1.3 + (0.5 if k % 3 == 0 else -0.2)); f = 1 - off / 9.0
            out.append((x + dx, y * f, max(-0.4, z * f) if k not in (0, n) else -0.4))
        return out
    xs = [-XE + 2 * XE * i / N2 for i in range(N2 + 1)]
    rings = [ring(x, 0, 0.55 if i in (0, N2) else 0.0) for i, x in enumerate(xs)]
    rings = [[(p[0], p[1], p[2] + (0.10 * noise.noise(Vector((p[0] * 0.22, p[1] * 0.3, 1))) if 0 < k < n else 0)) for k, p in enumerate(r)] for r in rings]
    cum = [0.0]
    for k in range(n): cum.append(cum[-1] + math.hypot(prof[k + 1][0] - prof[k][0], prof[k + 1][1] - prof[k][1]))
    T = TEXT['rust']
    for inner in (False, True):
        V = [p for r in rings for p in ([(q[0], q[1] * 0.992, q[2] * 0.992 - 0.02) for q in r] if inner else r)]; F = []; U = []; w = n + 1
        for i in range(N2):
            for k in range(n):
                f = (i * w + k, (i + 1) * w + k, (i + 1) * w + k + 1, i * w + k + 1)
                uv = [(xs[i] / T, cum[k] / T), (xs[i + 1] / T, cum[k] / T), (xs[i + 1] / T, cum[k + 1] / T), (xs[i] / T, cum[k + 1] / T)]
                if inner: f = f[::-1]; uv = uv[::-1]
                F.append(f); U.append(uv)
        g.add(V, F, C['oxide'] if not inner else C['oxd'], None, smooth=True, jit=0.05, tex='rust', uvs=U)
    for i in range(0, 6):                                                      # ребра жорсткості зовні
        x = -13.0 + i * 5.2; a = ring(x, -0.10); b = ring(x + 0.24, -0.10)
        V = a + b; w = n + 1; g.add(V, [(k, w + k, w + k + 1, k + 1) for k in range(n)], C['oxd'], None, jit=0.04, tex='metal')
        for (r, fl) in ((a, True), (b, False)):
            c_ = ring(r[0][0], 0.02); V = r + c_; g.add(V, [((k, k + 1, w + k + 1, w + k) if fl else (k, w + k, w + k + 1, k + 1)) for k in range(n)], C['oxd'], None, jit=0.04, tex='metal')
    def endwall(xw, s, bands):
        """торець: смуги профнастилу; bands(y, z) → (колір, клас)"""
        ys = [-9.0 + 18.0 * i / 36 for i in range(37)]
        top = lambda y: 8.4 * max(0.0, 1 - (abs(y) / 9.05) ** 2.6) ** 0.62
        for i in range(36):
            y0, y1 = ys[i], ys[i + 1]; nz = 14
            for j in range(nz):
                P = [(xw, y0, top(y0) * j / nz), (xw, y1, top(y1) * j / nz), (xw, y1, top(y1) * (j + 1) / nz), (xw, y0, top(y0) * (j + 1) / nz)]
                if s < 0: P = [P[1], P[0], P[3], P[2]]
                col, tex = bands((y0 + y1) / 2, (P[0][2] + P[2][2]) / 2); g.add(P, [(0, 1, 2, 3)], col, None, jit=0.04, tex=tex)
    blotch = lambda y, z: C['corrb']
    endwall(-14.2, -1, lambda y, z: (blotch(y, z) if (y > 0) == (z > 4.1) else C['rustb'], 'corr' if (y > 0) == (z > 4.1) else 'rust'))
    endwall(14.2, 1, lambda y, z: (blotch(y, z), 'corr'))
    ML, MR = TR((-14.2, 0, 0), (0, 0, -math.pi / 2)), TR((14.2, 0, 0), (0, 0, math.pi / 2))
    slab(g, ML, -0.25, 0.25, 0, 8.2, 0.18, C['oxd'], 'metal'); slab(g, ML, -8.6, 8.6, -0.3, 0.25, 0.18, C['oxd'], 'metal')
    for a, b, z in ((-8.0, -0.2, 4.2), (-8.0, 0.0, 5.0), (0.2, 7.9, 4.1)): slab(g, ML, a, b, z - 0.12, z + 0.12, 0.14, C['oxide'], 'metal')
    # дерев'яні ворота
    for k in range(16): x = -3.6 + k * 0.45; slab(g, MR, x, x + 0.435, 0.1, 6.1, 0.22, C['planks'], 'wood')
    slab(g, MR, -4.4, 4.4, 6.1, 6.4, 0.5, C['planks'], 'wood')
    for x in (-3.8, 3.8): slab(g, MR, x - 0.22, x + 0.22, -0.3, 6.9, 0.38, C['oxide'], 'metal')
    slab(g, MR, -3.6, 3.6, 5.1, 5.4, 0.30, C['oxide'], 'metal'); slab(g, MR, -0.2, 3.6, 2.1, 2.3, 0.28, C['oxide'], 'metal')
    for k in range(6): x = -3.0 + k * 0.43; slab(g, MR, x, x + 0.415, 0.05, 4.1, 0.34, C['planks'], 'wood')
    for a, b, c, d in ((-3.25, -3.0, 0.0, 4.5), (-0.42, -0.17, 0.0, 4.5), (-3.25, -0.17, 4.1, 4.45)): slab(g, MR, a, b, c, d, 0.42, C['rustb'], 'metal')
    for a, b, z in ((-8.4, -4.0, 0.12), (4.0, 8.4, 0.12), (-7.6, -4.0, 4.0), (4.0, 8.0, 2.0)): slab(g, MR, a, b, z - 0.15, z + 0.15, 0.14, C['oxide'], 'metal')
    beam(g, (9.0, 4.2, 7.4), (9.1, 4.4, 10.05), 0.28, C['rustb'], tex='metal')
    patch(g, [(-14.2, -9.2, 0.02), (14.2, -9.2, 0.02), (14.2, 9.2, 0.02), (-14.2, 9.2, 0.02)], 4, 3, C['oxd'], 'concrete')

# ══ ЦЕХ ІЗ ПИЛКОПОДІБНИМ ДАХОМ 18.9×26 ══
@own('S_factory', dirt=0.7)
def _(g):
    X, Y, HW, HT = 9.35, 12.9, 4.75, 7.64; NT = 5; TW = 2 * X / NT
    R = walls4(g, -X, X, -Y, Y, -0.5, HW, C['clap'], 'wood', 1.9, uvr=True)
    def band(M, a, b):
        n = max(1, round((b - a) / 1.45)); w = (b - a) / n
        for k in range(n): window(g, M, a + w * (k + 0.5), 2.35, w - 0.28, 1.75, C['wing'], C['pglass'] if RNG.random() < 0.35 else C['wing'], mull=(0.25, 0.5, 0.75), tran=0.5, t=0.06)
    band(R['F'], -X + 0.4, -5.8); band(R['F'], -2.6, X - 0.3); band(R['B'], -X + 0.4, -3.3); band(R['B'], 3.3, X - 0.4)
    band(R['L'], -Y + 0.4, Y - 0.4); band(R['R'], -Y + 0.4, Y - 0.4)
    def gate(M, x, w, h):
        quad(g, M, x - w / 2, x + w / 2, -0.1, h, 0.06, C['steel2'], 'corr')
        for a, b, c, d in ((x - w / 2 - 0.2, x - w / 2, -0.3, h + 0.2), (x + w / 2, x + w / 2 + 0.2, -0.3, h + 0.2), (x - w / 2 - 0.2, x + w / 2 + 0.2, h, h + 0.22)): slab(g, M, a, b, c, d, 0.16, C['clapl'], 'metal')
    gate(R['F'], -4.2, 2.7, 4.3); gate(R['B'], 0.0, 5.6, 4.2)
    for s in 'FBLR':
        W = X if s in 'FB' else Y
        for z in (1.25, 3.5): slab(g, R[s], -W, W, z - 0.05, z + 0.05, 0.05, C['logd'], 'wood') if s in 'LR' else None
        slab(g, R[s], -W, W, HW - 0.14, HW + 0.04, 0.10, C['clapl'], 'metal')
        for sx in (-1, 1): slab(g, R[s], sx * W - 0.12, sx * W + 0.12, -0.5, HW, 0.09, C['clapl'], 'metal')
    for t in range(NT):
        x0 = -X + TW * t; x1 = x0 + TW; ML = TR((x0, 0, 0), (0, 0, -math.pi / 2))
        wall(g, ML, 2 * Y, HW, HT, C['clap'], 'wood', 2.0, uvr=True)                         # вертикальне скління зубця
        for k in range(12):
            if k % 3 == 2 and t % 2 == 0: continue
            window(g, ML, -Y + 2 * Y / 12 * (k + 0.5), HW + 1.55, 1.75, 1.7, C['wing'], C['wing'] if (k + t) % 3 == 0 else C['pglass'], mull=(0.33, 0.66), tran=0.5, t=0.06)
        slope(g, (x1 + 0.02, -Y - 0.1, HW + 0.02), (x1 + 0.02, Y + 0.1, HW + 0.02), (x0 - 0.06, Y + 0.1, HT), (x0 - 0.06, -Y - 0.1, HT), C['clapl'] if t % 2 else C['clap'], 'corr', 2.2, 0.06)
        for k in range(4):                                                           # зенітні ліхтарі на схилі
            y0 = -Y + 2.0 + k * 6.2; f = lambda u: (x1 + (x0 - x1) * u, HW + (HT - HW) * u + 0.06)
            (xa, za), (xb, zb) = f(0.32), f(0.72); g.add([(xa, y0, za), (xa, y0 + 2.6, za), (xb, y0 + 2.6, zb), (xb, y0, zb)], [(0, 1, 2, 3)], C['wing'], None, jit=0.05, tex='glass')
        for sy in (-1, 1):
            P = [(x0, sy * Y, HW), (x1, sy * Y, HW), (x0, sy * Y, HT)]; g.add(P, [(0, 1, 2) if sy < 0 else (2, 1, 0)], C['clapl'], None, jit=0.05, tex='wood')

# ══ ЦЕГЛЯНІ СКЛАДИ: п'ять двосхилих секцій, 45×19.6 ══
@own('S_brickstore', dirt=0.8, mottle=0.6)
def _(g):
    X, Y, HE, HP, N = 22.2, 9.45, 5.55, 7.75, 5; S = 2 * X / N
    R = walls4(g, -X, X, -Y, Y, -0.5, HE, C['brickr'], 'brick', 1.9, sides='FB'); walls4(g, -X, X, -Y, Y, -0.5, HE, C['beige'], 'brick', 1.9, sides='LR')
    for s in 'FB':
        M = R[s]
        slab(g, M, -X, X, -0.5, 0.35, 0.07, C['brickd'], 'brick')
        for k in range(N):
            xc = -X + S * (k + 0.5)
            g.add([(xc - S / 2, 0, HE), (xc + S / 2, 0, HE), (xc, 0, HP)], [(0, 1, 2)], C['brickr'], M, jit=0.02, tex='brick')
            for sx in (-1, 1):                                                        # карниз фронтону — двома уступами
                for dd, off in ((0.16, 0.0), (0.09, 0.28)):
                    a, b = Vector((xc + sx * S / 2, 0, HE - off)), Vector((xc, 0, HP - off)); t = 0.26
                    V = [(a.x, -dd, a.z - t), (b.x, -dd, b.z - t), (b.x, -dd, b.z), (a.x, -dd, a.z), (a.x, 0, a.z - t), (b.x, 0, b.z - t)]
                    g.add(V, [(0, 1, 2, 3), (4, 5, 1, 0)] if sx < 0 else [(3, 2, 1, 0), (0, 1, 5, 4)], C['brickd'], M, jit=0.03, tex='brick')
                slab(g, M, xc + sx * (S / 2 - 0.28) - 0.28, xc + sx * (S / 2 - 0.28) + 0.28, 0.3, HE - 0.3, 0.12, C['brickr'], 'brick')      # пілястри
                slab(g, M, xc + sx * 1.62 - 0.2, xc + sx * 1.62 + 0.2, 0.3, HE - 0.9, 0.09, C['brickd'], 'brick')
                window(g, M, xc + sx * 2.55, 2.75, 0.75, 1.5, C['zinc'], C['beige'] if RNG.random() < 0.25 else C['pglass'], mull=(0.5,), tran=0.5, sill=C['pan2'])
                slab(g, M, xc + sx * 2.55 - 0.55, xc + sx * 2.55 + 0.55, 3.62, 3.9, 0.11, C['pan2'], 'concrete')
            dc = C['shut'] if (k + (s == 'B')) % 3 else C['shutb']
            quad(g, M, xc - 1.2, xc + 1.2, -0.1, 2.95, 0.03, dc, 'corr'); slab(g, M, xc - 1.4, xc + 1.4, 2.95, 3.25, 0.16, C['oxd'], 'metal')
            for sx in (-1, 1): slab(g, M, xc + sx * 1.3 - 0.1, xc + sx * 1.3 + 0.1, -0.3, 2.95, 0.14, C['oxd'], 'metal')
            for z in (0.7, 1.4, 2.1): quad(g, M, xc - 1.2, xc + 1.2, z - 0.03, z + 0.03, 0.045, C['zinc2'], 'metal')
            g.add([(xc - 0.4, -0.02, 6.0), (xc + 0.4, -0.02, 6.0), (xc + 0.4, -0.02, 6.5), (xc, -0.02, 6.75), (xc - 0.4, -0.02, 6.5)], [(0, 1, 2, 3, 4)], C['brickd'], M, jit=0.02, tex='brick')
    for k in range(N):
        xc = -X + S * (k + 0.5); e0 = 0.28 if k == 0 else 0.0; e1 = 0.28 if k == N - 1 else 0.0; dz = (HP - HE) / (S / 2)
        slope(g, (xc - S / 2 - e0, Y + 0.3, HE - e0 * dz), (xc - S / 2 - e0, -Y - 0.3, HE - e0 * dz), (xc, -Y - 0.3, HP), (xc, Y + 0.3, HP), C['zinc'], 'corr', 2.2, 0.07)
        slope(g, (xc + S / 2 + e1, -Y - 0.3, HE - e1 * dz), (xc + S / 2 + e1, Y + 0.3, HE - e1 * dz), (xc, Y + 0.3, HP), (xc, -Y - 0.3, HP), C['zinc2'], 'corr', 2.2, 0.07)
        box(g, (0.4, 2 * Y + 0.6, 0.07), (xc, 0, HP + 0.03), C['zinc'], tex='metal')

# ══ ХАТА З НАЛИЧНИКАМИ Й ВАЛЬМОВИМ ДАХОМ 9.8×10 ══
def carved(g, M, x, z, w, h, n=1):
    window(g, M, x, z, w, h, C['wframe'], mull=(0.5,) if n == 1 else (0.2, 0.4, 0.6, 0.8), tran=0.68 if n == 1 else 0.36, trim=C['trimg'], tw=0.15)
    crown(g, M, x, z + h / 2 + 0.2, w + 0.5, 0.3, C['trimg']); slab(g, M, x - w / 2 - 0.06, x + w / 2 + 0.06, z - h / 2 - 0.34, z - h / 2 - 0.2, 0.05, C['trimd'], 'wood')
def cpost(g, M, x, z0, z1):
    slab(g, M, x - 0.2, x + 0.2, z0, z1, 0.08, C['trimg'], 'wood'); quad(g, M, x - 0.09, x + 0.09, z0 + 0.95, z1 - 0.15, 0.09, C['trimd'], 'wood')
    slab(g, M, x - 0.25, x + 0.25, z0, z0 + 0.75, 0.12, C['trimg'], 'wood'); g.add([(x, -0.13, z0 + 0.15), (x + 0.13, -0.13, z0 + 0.38), (x, -0.13, z0 + 0.61), (x - 0.13, -0.13, z0 + 0.38)], [(0, 1, 2, 3)], C['trimd'], M, jit=0, tex='wood')
def logwalls(g, x0, x1, y0, y1, z1, sides='FBLR'):
    R = walls4(g, x0, x1, y0, y1, 0.42, z1, C['logg'], 'wood', 1.5, sides=sides, uvr=True)
    walls4(g, x0, x1, y0, y1, -0.5, 0.32, C['pan2'], 'concrete', 2.0, d=0.07, sides=sides)
    for s in sides:
        W = ((x1 - x0) if s in 'FB' else (y1 - y0)) / 2; slab(g, R[s], -W - 0.08, W + 0.08, 0.32, 0.45, 0.10, C['trimr'], 'wood'); slab(g, R[s], -W, W, 1.02, 1.16, 0.05, C['logd'], 'wood')
    return R
@own('S_ruhouse1', dirt=0.6, mottle=0.5)
def _(g):
    x0, x1, y0, y1, ZE = -4.15, 4.15, -4.35, 1.35, 3.15
    R = logwalls(g, x0, x1, y0, y1, ZE)
    for s in 'FBLR':
        W = (x1 - x0) / 2 if s in 'FB' else (y1 - y0) / 2
        for sx in (-1, 1): cpost(g, R[s], sx * (W - 0.12), 0.45, ZE)
    carved(g, R['F'], -2.5, 2.0, 0.75, 1.3); carved(g, R['L'], 1.0, 2.0, 0.7, 1.3)
    for x in (-1.5, 0.0, 1.5): carved(g, R['R'], x, 2.0, 0.65, 1.3)
    o = 0.72; ex0, ex1, ey0, ey1, zt = x0 - o, x1 + o, y0 - o + 0.07, y1 + o, 5.45; ym = (ey0 + ey1) / 2; rx0, rx1 = ex0 + 2.3, ex1 - 2.3; ze = ZE - 0.12
    A, B_, C_, D = (ex0, ey0, ze), (ex1, ey0, ze), (ex1, ey1, ze), (ex0, ey1, ze); r0, r1 = (rx0, ym, zt), (rx1, ym, zt)
    slope(g, A, B_, r1, r0, C['slate'], 'slate', 1.2); slope(g, C_, D, r0, r1, C['slate'], 'slate', 1.2)
    for tri in ((D, A, r0), (B_, C_, r1)): W_ = abs(tri[1][1] - tri[0][1]) / 2.4; h_ = math.hypot(2.3, zt - ze) / 2.4; g.add(list(tri), [(0, 1, 2)], C['slate'], None, jit=0.02, tex='slate', uvs=[[(0, 0), (W_, 0), (W_ / 2, h_)]])
    g.add([A, B_, C_, D], [(3, 2, 1, 0)], C['logd'], None, jit=0.0, tex='wood')
    for p, q in ((A, r0), (D, r0), (B_, r1), (C_, r1), (r0, (ex1 - 0.5, ym, zt))): beam(g, p, q, 0.11, C['trimr'], tex='metal')
    # слухове вікно
    xd, w2, zb = ex1 - 0.85, 0.72, 4.0; MD = TR((xd, ym, 0), (0, 0, math.pi / 2))
    g.add([(-w2, 0, zb - 0.35), (w2, 0, zb - 0.35), (w2, 0, zt - 0.5), (0, 0, zt - 0.02), (-w2, 0, zt - 0.5)], [(0, 1, 2, 3, 4)], C['logg'], MD, jit=0, tex='wood'); window(g, MD, 0, 4.45, 0.5, 0.8, C['trimg'], mull=(0.5,))
    for s in (-1, 1):
        P = [(xd, ym + s * w2, zb - 0.4), (rx1 - 0.6, ym + s * w2, zb - 0.4), (rx1 - 0.6, ym + s * w2, zt - 0.5), (xd, ym + s * w2, zt - 0.5)]; g.add(P, [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], C['logd'], None, jit=0, tex='wood')
        Pq = [(xd + 0.3, ym + s * (w2 + 0.22), zt - 0.62), (rx1 - 0.7, ym + s * (w2 + 0.22), zt - 0.62), (rx1 - 0.7, ym, zt + 0.02), (xd + 0.3, ym, zt + 0.02)]
        if s < 0: Pq = [Pq[1], Pq[0], Pq[3], Pq[2]]
        slope(g, *Pq, C['slate'], 'slate', 1.4, 0.05)
    box(g, (0.5, 0.5, 1.2), (0.4, ym, 5.35), C['pan2'], tex='concrete'); box(g, (0.66, 0.66, 0.16), (0.4, ym, 6.02), C['pan3'], tex='concrete')
    # прибудова з сіньми
    ax0, ax1, ay1, az = -3.3, 1.1, 4.45, 3.0
    RA = logwalls(g, ax0, ax1, y1, ay1, az, 'BLR'); carved(g, RA['B'], 0.65, 1.78, 1.75, 1.15, 4)
    slope(g, (ax1 + 0.5, ay1 + 0.5, az - 0.04), (ax0 - 0.5, ay1 + 0.5, az - 0.04), (ax0 - 0.5, y1 - 0.1, az + 0.70), (ax1 + 0.5, y1 - 0.1, az + 0.70), C['slate'], 'slate', 1.2); beam(g, (ax0 - 0.5, y1 + 0.02, az + 0.71), (ax1 + 0.5, y1 + 0.02, az + 0.71), 0.1, C['trimr'], tex='metal')
    for s in (-1, 1): xx = ax1 if s > 0 else ax0; g.add([(xx, y1, az), (xx, ay1, az), (xx, y1, az + 0.62)], [(0, 1, 2) if s > 0 else (2, 1, 0)], C['logd'], None, jit=0, tex='wood')
    quad(g, RA['R'], -0.75, 0.15, 0.5, 2.35, 0.04, C['planks'], 'wood'); slab(g, RA['R'], -0.9, 0.3, 2.35, 2.75, 0.07, C['trimg'], 'wood')
    for x in (-0.87, 0.2): slab(g, RA['R'], x - 0.06, x + 0.06, 0.45, 2.4, 0.07, C['trimg'], 'wood')
    box(g, (1.25, 2.1, 0.14), (ax1 + 0.62, 2.75, 0.42), C['logd'], tex='wood'); box(g, (1.15, 2.0, 0.85), (ax1 + 0.62, 2.75, -0.07), C['logd'], tex='wood')
    for k in range(2): box(g, (0.34, 1.2, 0.13), (ax1 + 1.42 + k * 0.32, 2.5, 0.26 - k * 0.18), C['logd'], tex='wood')
    for (xa, ya, xb, yb) in ((ax1 + 0.05, 3.75, ax1 + 1.2, 3.75),):
        for z in (0.62, 1.3): beam(g, (xa, ya, z), (xb, yb, z), 0.07, C['logd'], tex='wood')
        for k in range(7): xx = xa + (xb - xa) * k / 6; beam(g, (xx, ya, 0.45), (xx, ya, 1.3), 0.045, C['logd'], tex='wood')

# ══ СИНЯ ДЕРЕВ'ЯНА ХАТА З ҐАНКОМ 9.2×10 ══
@own('S_ruhouse2', dirt=0.5)
def _(g):
    X0, X1, Y, Z0, ZE, ZP = -3.5, 2.65, 4.35, 0.42, 3.0, 5.6; xm = (X0 + X1) / 2
    R = walls4(g, X0, X1, -Y, Y, Z0, ZE, C['blue'], 'wood', 1.5, uvr=True); walls4(g, X0, X1, -Y, Y, -0.5, Z0, C['logd'], 'wood', 2.0, d=0.06, uvr=True)
    for s, sy in (('F', -1), ('B', 1)):
        M = R[s]; W = (X1 - X0) / 2; g.add([(-W, 0, ZE), (W, 0, ZE), (0, 0, ZP - 0.12)], [(0, 1, 2)], C['blue2'], M, jit=0, tex='wood')
        slab(g, M, -W, W, ZE - 0.12, ZE + 0.06, 0.08, C['trimw'], 'wood')
    for s, W, xs in (('F', 2.95, (-2.85, 2.85)), ('B', 2.95, (-2.85, 2.85)), ('L', Y, (-4.2, -1.4, 0.9, 1.75, 4.2)), ('R', Y, (-4.2, -2.1, -0.2, 1.0, 2.9, 4.2))):
        for x in xs: slab(g, R[s], x - 0.11, x + 0.11, 0.3, ZE - 0.3, 0.13, C['post'], 'wood'); slab(g, R[s], x - 0.17, x + 0.17, -0.4, 0.5, 0.19, C['logd'], 'wood')
    for x in (-1.55, 0.0, 1.55): window(g, R['F'], x, 1.75, 0.85, 1.35, C['trimw'], C['pale'], mull=(0.5,), tran=0.7, trim=C['trimw'], tw=0.14); slab(g, R['F'], x - 0.62, x + 0.62, 2.6, 2.82, 0.12, C['trimw'], 'wood')
    window(g, R['F'], 0, 4.0, 0.75, 0.7, C['trimw'], C['pale'], mull=(), trim=C['trimw'], tw=0.12); slab(g, R['F'], -0.6, 0.6, 4.52, 4.66, 0.12, C['trimw'], 'wood')
    for x, w in ((-2.45, 0.6), (0.0, 0.8), (2.7, 0.6)): pass
    window(g, R['L'], -3.0 + 0.2, 1.75, 0.55, 1.3, C['trimw'], C['pale'], mull=(), trim=C['trimw'], tw=0.12)
    window(g, R['L'], -0.2, 1.75, 0.85, 1.35, C['trimw'], C['pale'], mull=(0.5,), tran=0.65, trim=C['trimw'], tw=0.14); window(g, R['L'], 3.0, 1.75, 0.55, 1.3, C['trimw'], C['pale'], mull=(), trim=C['trimw'], tw=0.12)
    # бік із ґанком (+x): праворуч у кадрі −y → локальний x росте з −y до +y
    for x in (-2.65, -3.6): window(g, R['R'], x, 1.85, 0.5, 1.25, C['trimw'], C['pale'], mull=(), trim=C['trimw'], tw=0.1)
    for x, w in ((-1.15, 1.0), (1.95, 0.85)):
        quad(g, R['R'], x - w / 2, x + w / 2, Z0, 2.5, 0.05, C['dr'], 'wood'); slab(g, R['R'], x - w / 2 - 0.14, x + w / 2 + 0.14, 2.5, 2.64, 0.10, C['trimw'], 'wood')
        for sx in (-1, 1): slab(g, R['R'], x + sx * (w / 2 + 0.07) - 0.07, x + sx * (w / 2 + 0.07) + 0.07, Z0, 2.5, 0.10, C['trimw'], 'wood')
        slab(g, R['R'], x + w * 0.32, x + w * 0.32 + 0.05, 1.35, 1.6, 0.09, C['oxd'], 'metal')
    px = X1 + 0.85
    box(g, (1.7, 4.3, 0.12), (px - 0.1, -2.0, Z0), C['deck'], tex='wood'); box(g, (1.6, 4.2, 0.86), (px, -2.0, Z0 - 0.48), C['logd'], tex='wood')
    for k in range(2): box(g, (0.36, 1.9, 0.14), (px + 1.0 + k * 0.32, -3.1, 0.24 - k * 0.17), C['deck'], tex='wood')
    def rail(a, b, n):
        a, b = Vector(a), Vector(b); up = Vector((0, 0, 0.82)); beam(g, a + up, b + up, 0.09, C['post'], tex='wood')
        for k in range(n + 1): p = a.lerp(b, k / n); beam(g, p, p + up, 0.05 if 0 < k < n else 0.09, C['post'], tex='wood')
    rail((px + 0.8, 0.05, Z0), (px + 0.8, -2.1, Z0), 8); rail((px + 0.8, 0.05, Z0), (px - 0.75, 0.05, Z0), 5); rail((px + 0.8, -4.05, Z0), (px - 0.75, -4.05, Z0), 5)
    for k in range(3): box(g, (0.34, 1.4, 0.16), (X1 + 0.25 + k * 0.32, 1.95, 0.30 - k * 0.15), C['deck'], tex='wood')
    # дах
    ox, oy = 0.85, 5.0; dz = (ZP - ZE) / ((X1 - X0) / 2); ze = ZE - ox * dz * 0.92
    slope(g, (X0 - ox, oy, ze), (X0 - ox, -oy, ze), (xm, -oy, ZP), (xm, oy, ZP), C['shing'], 'roof', 1.5, 0.12); slope(g, (X1 + ox, -oy, ze), (X1 + ox, oy, ze), (xm, oy, ZP), (xm, -oy, ZP), C['shing2'], 'roof', 1.5, 0.12)
    for sx in (-1, 1):
        a = Vector((xm + sx * 0.28, 0, ZP - 0.2)); g.add([(xm, -oy - 0.02, ZP + 0.06), (xm, oy + 0.02, ZP + 0.06), (a.x, oy + 0.02, a.z), (a.x, -oy - 0.02, a.z)], [(0, 1, 2, 3) if sx < 0 else (3, 2, 1, 0)], C['oxd'], None, jit=0, tex='wood')
        for sy in (-1, 1): beam(g, (xm + sx * ((X1 - X0) / 2 + ox - 0.04), sy * (oy + 0.03), ze + 0.0), (xm, sy * (oy + 0.03), ZP - 0.06), 0.16, C['trimw'], tex='wood')
    cx, cy = xm - 1.55, -2.5; box(g, (0.55, 0.55, 2.2), (cx, cy, 4.95), lin('#b9b5ad'), tex='brick'); box(g, (0.70, 0.70, 0.12), (cx, cy, 5.35), C['pan3'], tex='concrete'); box(g, (0.74, 0.74, 0.14), (cx, cy, 6.03), C['pan3'], tex='concrete')

# ══ ТИНЬКОВАНА ХАТА З ПРИБУДОВОЮ, ІРЖАВИЙ ДАХ 10×11 ══
def vwin(g, M, x, z):
    window(g, M, x, z, 0.72, 1.15, C['wframe'], lin('#15181b'), mull=(0.5,), tran=0.66, t=0.06, trim=C['zinc'], tw=0.13); crown(g, M, x, z + 0.75, 1.0, 0.2, C['wframe'])
@own('S_vilhouse', dirt=0.9)
def _(g):
    x0, xa, x1, Y, ZE, ZP = -4.6, 1.6, 4.75, 5.15, 3.9, 6.35; xm = (x0 + xa) / 2 + 0.35; hw = xm - x0; xr = xm + hw      # головний об'єм: −4.6…xr
    M4 = walls4(g, x0, xr, -Y, Y, 0.9, ZE, C['plast'], 'plaster', 1.5); walls4(g, x0, xr, -Y, Y, -0.5, 0.9, C['plasd'], 'plaster', 1.6, d=0.12)
    A4 = walls4(g, xr - 0.1, x1, -1.6, Y, 0.9, 3.2, C['plast'], 'plaster', 1.5, sides='FBR'); walls4(g, xr - 0.1, x1, -1.6, Y, -0.5, 0.9, C['plasd'], 'plaster', 1.6, d=0.12, sides='FBR')
    for R, s, W in ((M4, 'F', hw), (M4, 'B', hw), (M4, 'L', Y), (A4, 'R', (Y + 1.6) / 2), (A4, 'B', (x1 - xr + 0.1) / 2)):
        slab(g, R[s], -W - 0.1, W + 0.1, 0.86, 0.98, 0.17, C['plast'], 'plaster'); zt = ZE - 0.12 if R is M4 else 3.14
        for sx in (-1, 1): slab(g, R[s], sx * (W - 0.18) - 0.18, sx * (W - 0.18) + 0.18, 0.98, zt, 0.05, C['plast'], 'plaster')
        slab(g, R[s], -W, W, zt - 0.14, zt, 0.12, C['plast'], 'plaster')
    for s in 'FB':
        g.add([(-hw, 0, ZE), (hw, 0, ZE), (0, 0, ZP - 0.1)], [(0, 1, 2)], C['plast'], M4[s], jit=0, tex='plaster')
        for x in (-1.95, 0.0, 1.95): vwin(g, M4[s], x, 2.3)
    for x in (-2.1, 0.0, 2.1): vwin(g, A4['R'], x, 2.2)
    vwin(g, M4['R'], -3.5, 2.3)
    MF = A4['F']; quad(g, MF, -0.42, 0.42, 0.95, 2.95, 0.04, lin('#3c6283'), 'wood'); slab(g, MF, -0.5, 0.5, 2.95, 3.05, 0.08, C['zinc'], 'wood')
    for sx in (-1, 1): slab(g, MF, sx * 0.46 - 0.05, sx * 0.46 + 0.05, 0.95, 2.95, 0.08, C['zinc'], 'wood')
    dz = (ZP - ZE) / hw; o = 0.35; oy = 5.5
    slope(g, (x0 - o, oy, ZE - o * dz), (x0 - o, -oy, ZE - o * dz), (xm, -oy, ZP), (xm, oy, ZP), C['rroof'], 'metal', 1.2, 0.07); slope(g, (xr + o, -oy, ZE - o * dz), (xr + o, oy, ZE - o * dz), (xm, oy, ZP), (xm, -oy, ZP), C['rroof'], 'metal', 1.2, 0.07)
    zj = ZE + 0.25; xj = xr - 0.25 / dz
    slope(g, (x1 + 0.26, -1.95, 3.2), (x1 + 0.26, oy, 3.2), (xj, oy, zj), (xj, -1.95, zj), C['rroof2'], 'metal', 1.2, 0.07)
    for s, y in (('F', -1.6), ('B', Y)): P = [(xr - 0.1, y, 3.2), (x1, y, 3.2), (xr - 0.1, y, zj - 0.1)]; g.add(P, [(0, 1, 2) if s == 'F' else (2, 1, 0)], C['plast'], None, jit=0, tex='plaster')
    for k in range(17):                                                        # фальци покрівлі
        y = -oy + 0.35 + k * 0.645
        for sx in (-1, 1): beam(g, (xm + sx * (hw + o), y, ZE - o * dz + 0.02), (xm, y, ZP + 0.02), 0.05, C['rroof2'], tex='metal')
        if y > -1.9: beam(g, (x1 + 0.26, y, 3.22), (xj, y, zj + 0.02), 0.05, C['rroof'], tex='metal')
    beam(g, (xm, -oy, ZP), (xm, oy, ZP), 0.1, C['rroof2'], tex='metal')

# ══ ЧЕРВОНА СТОДОЛА З ЛАМАНИМ ДАХОМ 5.6×13.4 ══
@own('S_barn', dirt=0.7, mottle=0.9)
def _(g):
    X, Y, ZE = 2.65, 6.55, 3.35; R = walls4(g, -X, X, -Y, Y, -0.5, ZE, C['barn'], 'wood', 1.3)
    prof = [(-X - 0.14, ZE - 0.1), (-X + 0.62, 5.0), (-0.95, 6.35), (0, 6.6), (0.95, 6.35), (X - 0.62, 5.0), (X + 0.14, ZE - 0.1)]
    for s, sy in (('F', -1), ('B', 1)):
        pts = [(x * 0.985, 0, z - 0.06) for x, z in prof]; pts[0] = (-X, 0, ZE); pts[-1] = (X, 0, ZE); g.add(pts[::-1], [tuple(range(7))], C['barn'], R[s], jit=0, tex='wood')
        slab(g, R[s], -X, X, ZE - 0.08, ZE + 0.08, 0.08, C['barnr'], 'wood'); window(g, R[s], 0, 4.55, 1.25, 0.95, C['barnr'], lin('#14110f'), mull=(), t=0.1)
        for k in range(len(prof) - 1): a, b = prof[k], prof[k + 1]; beam(g, (a[0], sy * (Y + 0.08), a[1] - 0.05), (b[0], sy * (Y + 0.08), b[1] - 0.05), 0.14, C['barnr'], tex='wood')
    for k in range(6):
        (xa, za), (xb, zb) = prof[k], prof[k + 1]; c = mixc(C['barnr'], C['barnr2'], (0.55, 0.25, 0.4, 0.4, 0.2, 0.6)[k])
        slope(g, (xa, 6.68, za), (xa, -6.68, za), (xb, -6.68, zb), (xb, 6.68, zb), c, 'corr', 1.4, 0.06)
    for s in 'LR':
        for k in range(7): window(g, R[s], -5.1 + k * 1.7, 2.05, 0.8, 0.75, C['trimw'], C['pglass'], mull=(0.5,), tran=0.5, t=0.08)
    for x in (-1.15, 1.15): quad(g, R['B'], x - 1.1, x + 1.1, 0.05, 3.0, 0.05, C['barnd'], 'wood')
    for x in (-2.28, 0.0, 2.28): slab(g, R['B'], x - 0.05, x + 0.05, 0.05, 3.05, 0.08, C['barn'], 'wood')
    for z in (0.45, 1.55, 2.65): slab(g, R['B'], -2.2, 2.2, z - 0.06, z + 0.06, 0.085, C['barn'], 'wood')
    quad(g, R['F'], 0.9, 1.9, 0.05, 2.15, 0.05, C['barnd'], 'wood'); slab(g, R['F'], 0.82, 1.98, 2.15, 2.25, 0.08, C['barnr'], 'wood')
    for x in (0.86, 1.94): slab(g, R['F'], x - 0.04, x + 0.04, 0, 2.15, 0.08, C['barnr'], 'wood')
    for s, W in (('F', X), ('B', X), ('L', Y), ('R', Y)):
        for sx in (-1, 1): slab(g, R[s], sx * (W - 0.07) - 0.07, sx * (W - 0.07) + 0.07, -0.3, ZE, 0.05, C['barnr'], 'wood')

# ══ ПОКИНУТЕ РОЗБИТЕ АВТО 2.9×4.3 (перед — −y) ══
def g_body(i, g):
    if not hasattr(g, '_b'): g._b = {k for f, t in zip(g.f, g.t) if t == 'metal' for k in f}
    return i in g._b
@own('S_car1', rust=0.75, dirt=0.35, rcol='carr')
def _(g):
    B, DK = C['carb'], C['tyre']; n = lambda *a: noise.noise(Vector(a))
    # силует: нижній край, лінія капота/підвіконня — станції вздовж y
    st = [(-2.05, 0.40, 0.72, 0.70), (-1.75, 0.34, 0.93, 0.78), (-1.25, 0.34, 1.02, 0.81), (-0.80, 0.34, 1.04, 0.82), (-0.2, 0.33, 0.98, 0.83), (0.5, 0.33, 0.98, 0.83), (1.05, 0.34, 1.0, 0.83), (1.55, 0.36, 1.02, 0.82), (2.02, 0.42, 1.0, 0.77)]
    wheel = (-1.32, 1.30); rw = 0.42
    for sx in (-1, 1):                                                         # боковини з арками коліс
        P = []
        for (y, z0, z1, w) in st: P.append([(sx * (w - 0.03), y, z0), (sx * w, y, (z0 + z1) / 2 + 0.05), (sx * (w - 0.05), y, z1 + 0.03 * n(y * 2, sx, 2))])
        for a, b in zip(P, P[1:]):
            ym = (a[0][1] + b[0][1]) / 2; arch = any(abs(ym - w) < 0.36 for w in wheel)
            for j in range(2):
                if j == 0 and arch: continue
                q = [a[j], b[j], b[j + 1], a[j + 1]]; patch(g, q if sx > 0 else [q[1], q[0], q[3], q[2]], 3, 3, B, 'metal', 0.03); qi = [(p[0] - sx * 0.05, p[1], p[2]) for p in q]; patch(g, qi if sx < 0 else [qi[1], qi[0], qi[3], qi[2]], 1, 1, DK, 'flat', 0)
        for wy in wheel:                                                       # темна ніша й колесо
            g.add([(sx * 0.78, wy - 0.46, 0.30), (sx * 0.78, wy + 0.46, 0.30), (sx * 0.78, wy + 0.42, 0.76), (sx * 0.78, wy - 0.42, 0.76)], [(0, 1, 2, 3) if sx > 0 else (3, 2, 1, 0)], DK, None, jit=0, tex='flat')
            fl = 0.03 if (sx > 0) == (wy < 0) else 0.0; yw = 0.45 if (wy < 0) else 0.0                                          # передні вивернуті, два спущені
            M = TR((sx * 0.74, wy, 0.335 - fl), (0, math.pi / 2, yw)); cyl(g, rw * 0.80, rw * 0.80, 0.22, (0, 0, -0.11), DK, n=14, M=M, tex='flat'); cyl(g, rw * 0.46, rw * 0.46, 0.235, (0, 0, -0.1175), C['carr'], n=10, M=M, tex='metal')
    # капот зім'ятий, дах, багажник
    hood = [[(-0.72, -2.02, 0.74), (0.0, -2.06, 0.90), (0.72, -2.0, 0.72)], [(-0.79, -1.55, 0.96), (0.05, -1.6, 1.22), (0.79, -1.5, 0.95)], [(-0.80, -1.2, 1.02), (-0.05, -1.15, 1.02), (0.80, -1.2, 1.06)], [(-0.80, -0.82, 1.05), (0.0, -0.82, 1.10), (0.80, -0.82, 1.05)]]
    for a, b in zip(hood, hood[1:]):
        for i in range(2): patch(g, [a[i], a[i + 1], b[i + 1], b[i]], 5, 4, B, 'metal', 0.03)
    roof = [[(-0.60, -0.28, 1.50), (0.0, -0.32, 1.55), (0.60, -0.26, 1.46)], [(-0.66, 0.45, 1.58), (0.05, 0.45, 1.52), (0.66, 0.45, 1.60)], [(-0.66, 1.30, 1.56), (0.0, 1.30, 1.63), (0.66, 1.30, 1.58)], [(-0.60, 1.78, 1.48), (0.0, 1.82, 1.54), (0.60, 1.78, 1.48)]]
    for a, b in zip(roof, roof[1:]):
        for i in range(2):
            q = [a[i], a[i + 1], b[i + 1], b[i]]; patch(g, q, 4, 4, B, 'metal', 0.03); patch(g, [tuple(Vector(p) - Vector((0, 0, 0.04))) for p in (q[1], q[0], q[3], q[2])], 1, 1, DK, 'flat', 0)
    for sx in (-1, 1):                                                         # стійки й задня чверть кузова
        for p, q, t in (((sx * 0.79, -0.82, 1.03), (sx * 0.60, -0.28, 1.51), 0.07), ((sx * 0.80, 0.18, 1.0), (sx * 0.65, 0.2, 1.56), 0.09), ((sx * 0.80, 1.02, 1.0), (sx * 0.66, 0.98, 1.57), 0.09), ((sx * 0.77, 2.0, 0.98), (sx * 0.60, 1.78, 1.48), 0.09), ((sx * 0.60, -0.28, 1.51), (sx * 0.60, 1.78, 1.50), 0.06)): beam(g, p, q, t, B, tex='metal')
        q = [(sx * 0.80, 1.05, 1.0), (sx * 0.78, 1.98, 1.0), (sx * 0.61, 1.76, 1.48), (sx * 0.66, 1.0, 1.57)]
        patch(g, q if sx > 0 else [q[1], q[0], q[3], q[2]], 3, 2, B, 'metal', 0.03)
    # салон: підлога, щиток, сидіння, кермо
    box(g, (1.5, 3.9, 0.06), (0, 0, 0.38), DK, tex='flat'); box(g, (1.5, 0.3, 0.3), (0, -0.72, 0.88), C['seat'], tex='fabric')
    for x in (-0.36, 0.36): box(g, (0.5, 0.5, 0.2), (x, -0.02, 0.58), C['seat'], tex='fabric'); box(g, (0.5, 0.16, 0.72), (x, 0.26, 0.95), C['seat'], rot=(-0.2, 0, 0), tex='fabric')
    box(g, (1.3, 0.5, 0.2), (0, 0.85, 0.58), C['seat'], tex='fabric'); box(g, (1.3, 0.16, 0.6), (0, 1.12, 0.9), C['seat'], rot=(-0.2, 0, 0), tex='fabric')
    cyl(g, 0.19, 0.19, 0.03, (-0.36, -0.46, 1.02), DK, n=10, rot=(1.1, 0, 0), tex='flat')
    # перед: решітка, фари, зігнутий бампер; зад: п'ята дверцята без скла, ліхтарі, бампер
    g.add([(-0.70, -2.03, 0.42), (0.70, -2.03, 0.42), (0.71, -2.02, 0.74), (0.0, -2.06, 0.92), (-0.71, -2.03, 0.75)], [(0, 1, 2, 3, 4)], DK, None, jit=0, tex='flat')
    for sx in (-1, 1): box(g, (0.26, 0.06, 0.16), (sx * 0.54, -2.05, 0.61), C['wing'] if sx < 0 else DK, tex='glass'); box(g, (0.12, 0.05, 0.26), (sx * 0.68, 2.03, 0.80), C['trimr'], tex='glass')
    for k in range(3): box(g, (0.72, 0.03, 0.03), (0, -2.06, 0.54 + k * 0.07), C['zinc'], tex='metal')
    beam(g, (-0.80, -2.10, 0.46), (0.05, -2.14, 0.40), 0.13, C['oxd'], tex='metal'); beam(g, (0.05, -2.14, 0.40), (0.84, -2.00, 0.24), 0.13, C['oxd'], tex='metal'); beam(g, (-0.8, 2.08, 0.46), (0.8, 2.10, 0.43), 0.13, C['oxd'], tex='metal')
    patch(g, [(0.76, 2.02, 0.44), (-0.76, 2.02, 0.44), (-0.76, 2.02, 1.0), (0.76, 2.02, 1.0)], 4, 2, B, 'metal', 0.03)
    # двері: ліві (−x) — розчинені, решта на місці
    def dr(M, w):
        patch(g, [mp(M, 0, 0, 0.40), mp(M, w, 0, 0.40), mp(M, w, 0, 0.98), mp(M, 0, 0, 0.98)], 3, 2, B, 'metal', 0.03); patch(g, [mp(M, w, 0.05, 0.40), mp(M, 0, 0.05, 0.40), mp(M, 0, 0.05, 0.98), mp(M, w, 0.05, 0.98)], 1, 1, C['seat'], 'fabric', 0)
        for p, q in (((0, 0.02, 0.98), (0.12, 0.02, 1.48)), ((0.12, 0.02, 1.48), (w, 0.02, 1.52)), ((w, 0.02, 0.98), (w, 0.02, 1.52))): beam(g, mp(M, *p), mp(M, *q), 0.045, B, tex='metal')
    dr(TR((0.83, 0.20, 0), (0, 0, 0.75)), 0.88)
    for i, v in enumerate(g.v):                                                  # м'яте залізо: дрібний зсув кузова (колеса й салон лишаються)
        if abs(v[0]) < 0.9 and v[2] > 0.5 and g_body(i, g): q = Vector(v); g.v[i] = type(v)((v[0] + 0.05 * noise.noise(q * 3.1), v[1] + 0.04 * noise.noise(q * 2.7 + Vector((5, 0, 0))), v[2] + 0.06 * noise.noise(q * 2.9 + Vector((0, 7, 0)))))

# ══ ЛЕГКОВИЧКА 1.66×4.2×1.42 (перед — −y), три кольори ══
def surf(g, rows, col, tex='metal', smooth=True, jit=0.0, c=(0, None, 0.62)):
    """поверхня за рядами точок; грані повертаються назовні від осі кузова"""
    n = len(rows[0]); V = [p for r in rows for p in r]; F = []
    for i in range(len(rows) - 1):
        for k in range(n - 1):
            f = [i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k]; P = [Vector(V[q]) for q in f]; nn = (P[2] - P[0]).cross(P[3] - P[1]); m = sum(P, Vector()) / 4
            F.append(f if nn.dot(m - Vector((c[0], m.y * 0.92 if c[1] is None else c[1], c[2]))) >= 0 else f[::-1])
    g.add(V, F, col, None, smooth=smooth, jit=jit, tex=tex)
def sedan(g, body, dark):
    CH, BK, GL_, T = lin('#a9adae'), lin('#191a1b'), lin('#27333a'), C['tyre']; W_ = (-1.30, 1.26); RA = 0.375; ZW = 0.315
    hw = lambda y: 0.815 - 0.085 * max(0.0, (abs(y + 0.02) - 1.45) / 0.62) ** 2
    belt = lambda y: 0.86 + 0.09 * sm(-2.06, -0.75, y) - 0.015 * sm(1.4, 2.06, y)
    def bot(y):
        for w in W_:
            if abs(y - w) < RA: return ZW + math.sqrt(RA * RA - (y - w) ** 2)
        return 0.27 + 0.05 * sm(1.55, 2.06, abs(y))
    ys = sorted(set([-2.06, -2.0, -1.85, -0.75, -0.3, 0.2, 0.6, 1.8, 2.0, 2.06] + [round(w + RA * k, 4) for w in W_ for k in (-1.001, -0.97, -0.8, -0.5, 0, 0.5, 0.8, 0.97, 1.001)]))
    for sx in (-1, 1):
        lo_, hi_ = [], []
        for y in ys:
            b = bot(y); zc = max(0.60, b + 0.02); w = hw(y); lo_.append([(sx * (w - 0.045), y, b), (sx * (w - 0.005), y, b + (zc - b) * 0.45), (sx * (w + 0.012), y, zc)]); hi_.append([(sx * (w + 0.012), y, zc), (sx * (w + 0.004), y, (zc + belt(y)) / 2), (sx * (w - 0.035), y, belt(y))])
        surf(g, lo_, body); surf(g, hi_, body); surf(g, [[(p[2][0] + sx * 0.008, p[2][1], 0.655 + dz) for p in lo_ if abs(p[2][1] + 0.02) < 2.0] for dz in (0, 0.028)], CH, 'flat', False, 0)
        for w in W_:                                                           # ніша, колесо, ковпак
            box(g, (0.60, 0.80, 0.50), (sx * 0.44, w, 0.50), BK, tex='flat', jit=0); M = TR((sx * 0.70, w, ZW), (0, sx * math.pi / 2, 0))
            cyl(g, 0.315, 0.315, 0.10, (0, 0, -0.10), T, n=18, M=M, tex='flat'); cyl(g, 0.315, 0.275, 0.07, (0, 0, 0.0), T, n=18, M=M, tex='flat'); cyl(g, 0.19, 0.175, 0.02, (0, 0, 0.065), lin('#7f8385'), n=14, M=M, tex='metal'); cyl(g, 0.085, 0.05, 0.03, (0, 0, 0.08), CH, n=10, M=M, tex='flat')
        for y in (-0.70, 0.24, 1.02):                                          # щілини дверей і ручки
            z0 = max(bot(y), 0.30); w = hw(y); V = [(sx * (w + 0.016), y - 0.008, 0.60), (sx * (w + 0.016), y + 0.008, 0.60), (sx * (w - 0.026), y + 0.008, 0.93), (sx * (w - 0.026), y - 0.008, 0.93), (sx * (w - 0.030), y - 0.008, z0), (sx * (w - 0.030), y + 0.008, z0)]
            for q in ((0, 1, 2, 3), (4, 5, 1, 0)): g.add([V[k] for k in q], [(0, 1, 2, 3) if sx > 0 else (3, 2, 1, 0)], BK, None, jit=0, tex='flat')
        for y in (0.10, 0.88): box(g, (0.03, 0.14, 0.028), (sx * (hw(y) + 0.008), y, 0.80), CH, tex='flat', jit=0)
        box(g, (0.13, 0.05, 0.09), (sx * 0.86, -0.56, 1.02), dark, tex='metal')
        # бік кабіни: кузов, поверх — два вікна
        A, B_, C_, D_ = (sx * 0.775, -0.72, 0.945), (sx * 0.775, 1.55, 0.945), (sx * 0.60, 1.10, 1.375), (sx * 0.60, -0.06, 1.385); surf(g, [[A, B_], [D_, C_]], body)
        for (a0, a1) in ((0.075, 0.405), (0.445, 0.80)):
            q = [bil([A, B_, C_, D_], u, v) for u, v in ((a0 + (0.04 if a0 < 0.1 else 0), 0.10), (a1 + (0.05 if a1 > 0.7 else 0), 0.10), (a1, 0.90), (a0, 0.90))]; q = [(p[0] + sx * 0.012, p[1], p[2] + 0.004) for p in q]
            surf(g, [[q[0], q[1]], [q[3], q[2]]], GL_, 'glass', False, 0)
            for i in range(4): a, b = q[i], q[(i + 1) % 4]; beam(g, a, b, 0.020, CH, tex='flat')
    X5 = (-1, -0.62, 0, 0.62, 1)
    def deck(yz, k): return [[(x * (hw(y) - 0.035), y - (0.05 * (1 - abs(x) ** 2) if y < -1.9 else 0), z + k * (1 - x * x) + (0.012 if abs(x) == 0.62 else 0)) for x in X5] for y, z in yz]
    yh = [y for y in ys if y <= -0.75] + [-0.70]; yt_ = [1.50] + [y for y in ys if y > 1.51]; surf(g, deck([(y, belt(y)) for y in yh], 0.035), body); surf(g, deck([(y, belt(y)) for y in yt_], 0.025), body)
    # дах і стекла
    surf(g, [[(x * w, y, z + 0.035 * (1 - x * x)) for x in X5] for y, w, z in ((-0.06, 0.60, 1.385), (0.25, 0.615, 1.415), (0.75, 0.615, 1.412), (1.10, 0.60, 1.375))], body)
    for (yb, zb, yt, zt) in ((-0.72, 0.945, -0.06, 1.385), (1.55, 0.945, 1.10, 1.375)):
        s_ = -1 if yb < 0 else 1; surf(g, [[(x * 0.775, yb + s_ * 0.05 * (1 - x * x), zb) for x in X5], [(x * 0.60, yt + s_ * 0.03 * (1 - x * x), zt + 0.035 * (1 - x * x)) for x in X5]], body)
        q = lambda x, v: (x * (0.775 - 0.175 * v), yb + (yt - yb) * v + s_ * (0.05 - 0.02 * v) * (1 - x * x) + s_ * 0.014, zb + (zt - zb) * v + 0.012 + 0.035 * v * (1 - x * x)); surf(g, [[q(x * 0.88, v) for x in X5] for v in (0.10, 0.86)], GL_, 'glass', False, 0)
        for v in (0.10, 0.86): beam(g, q(-0.88, v), q(0, v), 0.022, BK, tex='flat'); beam(g, q(0, v), q(0.88, v), 0.022, BK, tex='flat')
    # перед і зад
    for s_, y in ((-1, -2.06), (1, 2.06)):
        zt = belt(y); bow = lambda x: y + s_ * (0.05 if s_ < 0 else 0.015) * (1 - x * x); surf(g, [[(x * (hw(y) - (0.045 if z < 0.5 else 0.0) - (0.035 if z > 0.8 else 0)), bow(x), z + (0.035 if z > 0.8 and s_ < 0 else 0.0) * (1 - x * x)) for x in X5] for z in (0.32, 0.58, zt)], body, c=(0, 0, 0.6))
        yy = y + s_ * 0.10                                                     # бампер із «іклами»
        for a, b in (((-0.84, y - s_ * 0.22, 0.46), (-0.78, yy, 0.46)), ((-0.78, yy, 0.46), (0.78, yy, 0.46)), ((0.78, yy, 0.46), (0.84, y - s_ * 0.22, 0.46))): beam(g, a, b, 0.095, CH, tex='metal')
        for x in (-0.36, 0.36): box(g, (0.06, 0.06, 0.17), (x, yy + s_ * 0.045, 0.47), BK, tex='flat')
        box(g, (0.46, 0.02, 0.11), (0, yy + s_ * 0.055, 0.46), lin('#cfcdc4'), tex='flat')
    box(g, (0.86, 0.05, 0.17), (0, -2.105, 0.70), BK, tex='flat', jit=0)
    for k in range(4): box(g, (0.86, 0.02, 0.014), (0, -2.135, 0.64 + k * 0.04), CH, tex='flat', jit=0)
    for sx in (-1, 1):
        M = TR((sx * 0.585, -2.05, 0.705), (math.pi / 2, 0, 0)); cyl(g, 0.115, 0.115, 0.055, (0, 0, 0), CH, n=16, M=M, tex='flat'); cyl(g, 0.092, 0.080, 0.02, (0, 0, 0.055), lin('#d9dcd6'), n=16, M=M, tex='flat'); box(g, (0.10, 0.03, 0.07), (sx * 0.745, -2.055, 0.70), lin('#b5672a'), tex='flat')
        box(g, (0.20, 0.04, 0.17), (sx * 0.64, 2.075, 0.70), lin('#7c2420'), tex='flat'); box(g, (0.20, 0.045, 0.045), (sx * 0.64, 2.076, 0.63), lin('#c9c6bb'), tex='flat')
    box(g, (1.30, 3.9, 0.06), (0, 0, 0.30), BK, tex='flat')
    cyl(g, 0.025, 0.025, 0.2, (-0.45, 1.95, 0.27), BK, n=6, rot=(-math.pi / 2, 0, 0), tex='flat')
for _n, _b, _d in (('S_sedan1', '#6f8f92', '#5b777a'), ('S_sedan2', '#a89f84', '#8d856d'), ('S_sedan3', '#7d3a30', '#662e27')):
    own(_n, rust=0.42, dirt=0.75, rcol='carr')(lambda g, b=_b, d=_d: sedan(g, lin(b), lin(d)))

# ══ САРАЙЧИК ІЗ ПРОФНАСТИЛУ 4.0×3.2: односхилий дах лежить на стінах ══
@own('S_shed', rust=0.35, dirt=0.8, mottle=0.5)
def _(g):
    X, Y, ZF, ZB = 2.0, 1.6, 2.75, 2.25; T0 = TEXT['corr']; TEXT['corr'] = 2.95; c = lin('#7c5a4a'); c2 = lin('#6b4d41'); wd = C['planks']; R = FR(-X, X, -Y, Y)
    box(g, (2 * X + 0.24, 2 * Y + 0.24, 1.35), (0, 0, -0.575), Q['dconc'], tex='concrete')
    wall(g, R['F'], 2 * X, 0.1, ZF, c, 'corr', 1.0); wall(g, R['B'], 2 * X, 0.1, ZB, c2, 'corr', 1.0)
    for s, sg in (('L', 1), ('R', -1)):                                        # бічні стіни — зі скосом під дах
        za, zb = (ZB, ZF) if s == 'L' else (ZF, ZB); patch(g, [mp(R[s], -Y, 0, 0.1), mp(R[s], Y, 0, 0.1), mp(R[s], Y, 0, zb), mp(R[s], -Y, 0, za)], 3, 3, c2 if s == 'L' else c, 'corr')
    k = (ZF - ZB) / (2 * Y); zr = lambda y: ZF - (y + Y) * k                    # дах
    for x in (-1.7, -0.57, 0.57, 1.7): beam(g, (x, -Y - 0.42, zr(-Y - 0.42) + 0.0), (x, Y + 0.28, zr(Y + 0.28) + 0.0), 0.09, wd, tex='wood')
    a = 0.09; slope(g, (X + 0.28, Y + 0.34, zr(Y + 0.34) + a), (-X - 0.28, Y + 0.34, zr(Y + 0.34) + a), (-X - 0.28, -Y - 0.48, zr(-Y - 0.48) + a), (X + 0.28, -Y - 0.48, zr(-Y - 0.48) + a), lin('#6a4436'), 'corr', 1.2, 0.05, under=wd)
    for s in 'FB':                                                              # дошка під дахом закриває щілину
        z = ZF if s == 'F' else ZB; slab(g, R[s], -X - 0.02, X + 0.02, z - 0.13, z + 0.06, 0.05, wd, 'wood')
    for sx in (-1, 1): beam(g, (sx * (X + 0.02), -Y - 0.04, ZF - 0.03), (sx * (X + 0.02), Y + 0.04, ZB - 0.03), 0.13, wd, tex='wood')
    for s, w in (('F', X), ('B', X), ('L', Y), ('R', Y)):
        for sx in (-1, 1): z1 = (ZF if s == 'F' else ZB if s == 'B' else (ZF if (sx < 0) == (s == 'R') else ZB)); slab(g, R[s], sx * (w - 0.04) - 0.05, sx * (w - 0.04) + 0.05, 0.05, z1, 0.045, wd, 'wood')
    F = R['F']; quad(g, F, 0.15, 1.15, 0.12, 2.12, 0.05, lin('#5e5348'), 'wood')    # двері з дощок: рама, рівні поперечки (без косих — складаються в літери), завіси, клямка
    for a0, a1, b0, b1 in ((0.05, 0.16, 0.1, 2.22), (1.14, 1.25, 0.1, 2.22), (0.05, 1.25, 2.12, 2.23)): slab(g, F, a0, a1, b0, b1, 0.085, wd, 'wood')
    for z in (0.45, 1.10, 1.75): slab(g, F, 0.17, 1.13, z - 0.06, z + 0.06, 0.08, C['planks'], 'wood')
    for z in (0.45, 1.75): slab(g, F, 0.10, 0.42, z - 0.025, z + 0.025, 0.095, Q['dsteel'], 'metal')
    slab(g, F, 1.00, 1.08, 1.02, 1.18, 0.12, Q['dsteel'], 'metal'); slab(g, F, 0.0, 1.3, 0.02, 0.10, 0.45, Q['dconc'], 'concrete')
    window(g, F, -1.0, 1.55, 0.85, 0.65, wd, mull=(0.5,), tran=0.5, sill=wd); window(g, R['R'], 0.1, 1.5, 0.8, 0.6, wd, mull=(0.5,), sill=wd)
    TEXT['corr'] = T0

# ══ СТІНКА З МІШКІВ ІЗ ПІСКОМ 3.4 м: мішки лежать щільно, вперев'яз ══
@own('S_sandbag', dirt=0.35)
def _(g):
    def bag(x, y, z, a, L, c):
        V = []; n = 8
        for lat in (-0.5, -0.17, 0.17, 0.5):
            r = {0.5: 0.62, 0.17: 1.0}[abs(lat)]
            for k in range(n):
                t = (k + 0.5) / n * math.tau; cx, sy = math.cos(t), math.sin(t); ex = math.copysign(abs(cx) ** 0.55, cx) * L / 2 * (0.80 + 0.20 * r); ey = math.copysign(abs(sy) ** 0.7, sy) * 0.205 * r; V.append((x + ex * math.cos(a) - ey * math.sin(a), y + ex * math.sin(a) + ey * math.cos(a), z + lat * 0.235 - 0.018 * (1 - abs(ex) / L * 2) * (lat > 0)))
        F = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(3) for k in range(n)] + [tuple(range(3 * n, 4 * n)), tuple(reversed(range(n)))]; g.add(V, F, c, None, smooth=True, jit=0.0, tex='fabric')
    tone = [lin(h) for h in ('#8f8465', '#857a5c', '#988d70', '#7c7256')]
    for row, n in enumerate((6, 5, 6, 5)):
        for k in range(n):
            x = (k - (n - 1) / 2) * 0.575 + RNG.uniform(-0.02, 0.02)
            if row == 3 and k == 4: continue
            bag(x, 0.055 * x * x + RNG.uniform(-0.025, 0.025), 0.09 + row * 0.198, 0.11 * x + RNG.uniform(-0.05, 0.05), 0.64, tone[RNG.randrange(4)])
    for k in range(5): x = (k - 2) * 0.60; bag(x, 0.055 * x * x + 0.34, 0.09, 0.11 * x + RNG.uniform(-0.08, 0.08), 0.64, tone[RNG.randrange(4)])

# ══ РАДІОЩОГЛА 36 м на бетонній плиті, утопленій у землю; опори під паркан і вежі на схилах ══
@own('S_mast', dirt=0.5)
def _(g):
    H = 36.0; n = 12; tri3 = lambda z: [((1.9 - 1.5 * z / H) * math.cos(a), (1.9 - 1.5 * z / H) * math.sin(a), z) for a in (0.0, 2.094, 4.189)]
    for i in range(n):
        z0, z1 = 0.3 + (H - 0.3) * i / n, 0.3 + (H - 0.3) * (i + 1) / n; c = Q['red'] if i % 2 else Q['white']; A, B = tri3(z0), tri3(z1)
        for k in range(3): beam(g, A[k], B[k], 0.14, c, tex='metal'); beam(g, A[k], B[(k + 1) % 3], 0.06, Q['steel'], tex='metal'); beam(g, B[k], B[(k + 1) % 3], 0.06, Q['steel'], tex='metal')
    for k in range(3): a = k * 2.094 + 0.5; box(g, (0.6, 0.25, 1.2), (0.9 * math.cos(a), 0.9 * math.sin(a), 30.0), Q['white'], rot=(0, 0, a), tex='metal')
    for p in tri3(0): box(g, (0.8, 0.8, 2.2), (p[0], p[1], -0.75), Q['dconc'], tex='concrete'); box(g, (0.34, 0.34, 0.06), (p[0], p[1], 0.37), Q['steel'], tex='metal')
    box(g, (1.1, 0.7, 1.9), (-0.1, 0.0, -0.05), lin('#7d8580'), tex='metal'); box(g, (1.2, 0.8, 0.07), (-0.1, 0.0, 0.93), lin('#656c68'), tex='metal')
@own('S_skirt', dirt=0.5)
def _(g): box(g, (4.06, 0.42, 3.6), (0, 0, -1.8), Q['dconc'], tex='concrete')
@own('S_pad', dirt=0.5)
def _(g): box(g, (4.6, 4.6, 3.6), (0, 0, -1.8), Q['dconc'], tex='concrete')

# ══ ПОЛЕ: копиця, стіс рулонів, трактор, опудало ══
def rev(g, prof, n, col, tex, wob=0.0, seed=0.0):
    """тіло обертання з нерівним краєм: prof = [(r, z)…] знизу вгору"""
    V = []; F = []; U = []; T = TEXT[tex]
    for r, z in prof:
        for k in range(n): a = k / n * math.tau; q = r * (1 + wob * noise.noise(Vector((math.cos(a) * 1.6, math.sin(a) * 1.6, z * 1.3 + seed)))); V.append((q * math.cos(a), q * math.sin(a), z))
    for i in range(len(prof) - 1):
        for k in range(n): F.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k)); w = 2 * math.pi * max(p[0] for p in prof) / T; U.append([(k / n * w, prof[i][1] / T), ((k + 1) / n * w, prof[i][1] / T), ((k + 1) / n * w, prof[i + 1][1] / T), (k / n * w, prof[i + 1][1] / T)])
    g.add(V, F, col, None, smooth=True, jit=0.03, tex=tex, uvs=U)
@own('S_hayrick', dirt=0.3)
def _(g):
    h = lin('#a98f55'); rev(g, [(1.75, -0.3), (1.95, 0.35), (2.05, 1.0), (1.85, 1.7), (1.35, 2.4), (0.75, 2.95), (0.22, 3.3), (0.05, 3.4)], 16, h, 'thatch', 0.22, 3.0); cyl(g, 0.05, 0.04, 1.0, (0.02, 0, 3.0), C['planks'], n=6, tex='wood')
    for k in range(4): a = k * 1.57 + 0.4; beam(g, (0.05 * math.cos(a), 0.05 * math.sin(a), 3.42), (1.25 * math.cos(a), 1.25 * math.sin(a), 2.62), 0.055, C['planks'], tex='wood')
def roll(g, x, y, z, a, k):
    c = mixc(lin('#b1975a'), lin('#9c8249'), k); M = TR((x, y, z), (math.pi / 2, 0, a)); n = 16; R_, L = 0.74, 0.62
    for s in (-1, 1): V = [(R_ * q * math.cos(t), R_ * q * math.sin(t), s * L * (1.0 if q < 0.9 else 0.95)) for q in (0.0, 0.5, 1.0) for t in [i / n * math.tau for i in range(n)]]; F = [tuple(x_ if s > 0 else x_ for x_ in ((i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) if s > 0 else (i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j))) for i in range(1, 2) for j in range(n)]; V.append((0, 0, s * L)); F += [((n + j), n + (j + 1) % n, len(V) - 1) if s > 0 else (n + (j + 1) % n, n + j, len(V) - 1) for j in range(n)]; g.add(V, F, mixc(c, lin('#6d5a34'), 0.25), M, jit=0.06, tex='thatch')
    V = [(R_ * math.cos(i / n * math.tau), R_ * math.sin(i / n * math.tau), s * L * 0.95) for s in (-1, 1) for i in range(n)]; g.add(V, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], c, M, smooth=True, jit=0.03, tex='thatch')
@own('S_balestack', dirt=0.3)
def _(g):
    for lay, n in enumerate((3, 2, 1)):
        for k in range(n):
            for s in (-1, 1):
                if lay == 2 and s > 0: continue
                roll(g, (k - (n - 1) / 2) * 1.47 + RNG.uniform(-0.03, 0.03), s * 0.64 + RNG.uniform(-0.04, 0.04), 0.70 + lay * 1.25, RNG.uniform(-0.04, 0.04), RNG.random())
@own('S_scarecrow', dirt=0.2)
def _(g):
    wd = C['planks']; cl = lin('#5d6a78'); beam(g, (0, 0, -0.3), (0, 0, 1.75), 0.07, wd, tex='wood'); beam(g, (-0.85, 0, 1.38), (0.85, 0, 1.42), 0.055, wd, tex='wood')
    rev(g, [(0.34, 0.72), (0.30, 0.95), (0.24, 1.30), (0.20, 1.48), (0.06, 1.54)], 9, cl, 'fabric', 0.35, 5.0)
    for s in (-1, 1): beam(g, (s * 0.15, 0, 1.40), (s * 0.70, 0, 1.36), 0.19, cl, tex='fabric'); beam(g, (s * 0.70, 0, 1.38), (s * 0.92, 0, 1.34), 0.12, lin('#b39a5a'), tex='thatch'); beam(g, (s * 0.12, 0, 0.75), (s * 0.15, 0, 0.35), 0.15, lin('#5a4a3a'), tex='fabric')
    ico(g, 0.17, (0, 0, 1.70), lin('#c0a878'), sub=2, jit=0.02, tex='fabric'); cyl(g, 0.36, 0.34, 0.03, (0, 0, 1.80), lin('#a98c4c'), n=14, tex='thatch'); cyl(g, 0.18, 0.13, 0.17, (0, 0, 1.82), lin('#a98c4c'), n=12, tex='thatch')
    for s in (-1, 1): box(g, (0.035, 0.03, 0.045), (s * 0.06, -0.165, 1.73), lin('#1c1a18'), tex='flat')
    box(g, (0.12, 0.03, 0.02), (0, -0.165, 1.64), lin('#1c1a18'), tex='flat')
@own('S_tractor', rust=0.45, dirt=0.9, rcol='carr')
def _(g):                                                                                          # старий колісний трактор: перед −y
    B_, BK, W_, T, G_ = lin('#4d7390'), lin('#1b1c1d'), lin('#b9b4a4'), C['tyre'], lin('#27333a')
    def wheel(x, y, r, w, hub):
        s = 1 if x > 0 else -1; M = TR((x, y, r - 0.02), (0, s * math.pi / 2, 0)); n = 20; cyl(g, r * 0.94, r * 0.94, w, (0, 0, -w / 2), T, n=n, M=M, tex='flat'); cyl(g, r * 0.60, r * 0.55, 0.03, (0, 0, w / 2), hub, n=14, M=M, tex='metal'); cyl(g, r * 0.22, r * 0.18, 0.10, (0, 0, w / 2), lin('#6d6a60'), n=8, M=M, tex='metal')
        for k in range(n): a = k / n * math.tau; c = Vector((0, y + math.cos(a) * r * 0.965, r - 0.02 + math.sin(a) * r * 0.965)); box(g, (w * 0.98, r * 0.15, r * 0.09), (x, c.y, c.z), T, rot=(a + math.pi / 2, 0, 0), tex='flat', jit=0)
    for s in (-1, 1): wheel(s * 0.80, 0.85, 0.80, 0.40, W_); wheel(s * 0.68, -1.35, 0.46, 0.24, W_)
    beam(g, (-0.6, -1.35, 0.46), (0.6, -1.35, 0.46), 0.12, BK, tex='metal'); beam(g, (-0.7, 0.85, 0.78), (0.7, 0.85, 0.78), 0.20, BK, tex='metal'); box(g, (0.42, 2.5, 0.42), (0, -0.45, 0.72), BK, tex='metal')
    V = [(x, y, z) for y, w, zt in ((-1.82, 0.29, 1.36), (-1.70, 0.33, 1.42), (-0.15, 0.36, 1.50)) for x, z in ((-w, 0.86), (-w, zt - 0.10), (-w * 0.72, zt), (w * 0.72, zt), (w, zt - 0.10), (w, 0.86))]; F = [(i * 6 + k, i * 6 + k + 1, (i + 1) * 6 + k + 1, (i + 1) * 6 + k) for i in range(2) for k in range(5)] + [(5, 4, 3, 2, 1, 0)]; g.add(V, F, B_, None, jit=0.02, tex='metal')
    box(g, (0.44, 0.03, 0.36), (0, -1.835, 1.10), BK, tex='flat', jit=0)
    for k in range(5): box(g, (0.44, 0.02, 0.02), (0, -1.855, 0.97 + k * 0.065), W_, tex='flat', jit=0)
    for s in (-1, 1):
        cyl(g, 0.085, 0.085, 0.05, (s * 0.40, -1.70, 1.22), W_, n=12, rot=(math.pi / 2, 0, 0), tex='flat'); cyl(g, 0.065, 0.055, 0.015, (s * 0.40, -1.75, 1.22), lin('#d9dcd6'), n=12, rot=(math.pi / 2, 0, 0), tex='flat')
        for k in range(4): box(g, (0.02, 0.26, 0.025), (s * 0.352, -1.15 + k * 0.0, 1.05 + k * 0.07), BK, tex='flat', jit=0)
        pr = [(0.85 + math.cos(t) * 0.90, 0.78 + math.sin(t) * 0.90) for t in [math.radians(q) for q in (15, 45, 75, 105, 135, 165)]]; V = [(s * x, y, z) for x in (0.60, 1.02) for y, z in pr]; n = len(pr); F = [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)]; F2 = [tuple(reversed(f)) for f in F]; g.add(V, F if s < 0 else F2, B_, None, smooth=True, jit=0.02, tex='metal'); g.add([(x, y, z - 0.02) for x, y, z in V], F2 if s < 0 else F, BK, None, smooth=True, jit=0, tex='flat')
    cyl(g, 0.035, 0.035, 0.75, (0.18, -1.05, 1.45), lin('#3a3632'), n=8, tex='metal'); cyl(g, 0.055, 0.055, 0.35, (0.18, -1.05, 1.60), lin('#4a3c30'), n=10, tex='metal')
    X, Y0, Y1, Z0, Z1 = 0.60, -0.12, 1.28, 1.02, 2.46                                              # кабіна
    box(g, (1.2, 1.4, 0.5), (0, 0.58, 1.02), B_, tex='metal'); box(g, (1.36, 1.60, 0.10), (0, 0.58, Z1 + 0.02), W_, tex='metal'); box(g, (1.1, 1.3, 0.04), (0, 0.58, Z1 - 0.05), BK, tex='flat')
    for x in (-X, X):
        for y in (Y0, 0.62, Y1): beam(g, (x, y, Z0), (x * 0.97, y * 0.97 + 0.02, Z1), 0.07, B_, tex='metal')
        s = 1 if x > 0 else -1; q = [(x * 0.99, Y0 + 0.05, 1.30), (x * 0.99, Y1 - 0.05, 1.30), (x * 0.965, Y1 - 0.05, Z1 - 0.08), (x * 0.965, Y0 + 0.05, Z1 - 0.08)]; g.add(q, [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], G_, None, jit=0, tex='glass')
    for y, f in ((Y0 + 0.01, 0), (Y1 - 0.01, 1)): q = [(-X, y, 1.50 if not f else 1.3), (X, y, 1.50 if not f else 1.3), (X * 0.97, y, Z1 - 0.06), (-X * 0.97, y, Z1 - 0.06)]; g.add(q, [(0, 1, 2, 3) if not f else (3, 2, 1, 0)], G_, None, jit=0, tex='glass')
    box(g, (0.9, 0.25, 0.10), (0, 1.40, 0.62), BK, tex='metal')

# ── затінення й патина: у щілинах темніше, знизу бруд, на металі — плями іржі ──
bpy.ops.wm.read_factory_settings(use_empty=True) if bpy.app.background else None
SC = bpy.context.scene; COLL = bpy.data.collections.new('BR_Own'); SC.collection.children.link(COLL)
DIRS = []
for k in range(26):
    z = 1 - 2 * (k + 0.5) / 26; a = k * 2.399963; r = math.sqrt(1 - z * z); DIRS.append(Vector((r * math.cos(a), r * math.sin(a), z)))
def build(g, name):
    """як Geo.obj, але пласкі грані лишаються повернутими так, як задано (Geo.obj вгадує бік і «вивертає» стіни); замкнені шматки — за знаком об'єму"""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in g.v], [], g.f); me.update()
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); uvl = me.uv_layers.new(name='UVMap'); used = list(dict.fromkeys(g.t))
    for t in used: me.materials.append(mat_of(t))
    for poly in me.polygons:
        i = poly.index; c = g.c[i]; f = g.f[i]; uvm = {f[k]: g.uv[i][k] for k in range(len(f))}
        for li in poly.loop_indices: ca.data[li].color = (c[0], c[1], c[2], 1.0); uvl.data[li].uv = uvm[me.loops[li].vertex_index]
        poly.use_smooth = bool(g.sm[i]); poly.material_index = used.index(g.t[i])
    me.color_attributes.active_color = ca
    bm = bmesh.new(); bm.from_mesh(me); seen = set()
    for f0 in bm.faces:
        if f0.index in seen: continue
        isl = []; st = [f0]; seen.add(f0.index)
        while st:
            f = st.pop(); isl.append(f)
            for e in f.edges:
                for q in e.link_faces:
                    if q.index not in seen: seen.add(q.index); st.append(q)
        if len(isl) < 4 or any(len(e.link_faces) != 2 for f in isl for e in f.edges): continue
        bmesh.ops.recalc_face_normals(bm, faces=isl); bm.normal_update(); o = isl[0].verts[0].co
        if sum((f.calc_center_median() - o).dot(f.normal) * f.calc_area() for f in isl) < 0: bmesh.ops.reverse_faces(bm, faces=isl)
    bm.to_mesh(me); bm.free(); me.update(); o = bpy.data.objects.new(name, me); COLL.objects.link(o); return o
def finish(name, g, kw):
    if name == 'S_car1':                                                       # кузов: іржа дрібніша за ангарну
        for i, t in enumerate(g.t):
            if t == 'metal': g.t[i] = 'rust'; g.uv[i] = [(u * 1.4, v * 1.4) for u, v in g.uv[i]]
    o = build(g, 'K_' + name); me = o.data; bm = bmesh.new(); bm.from_mesh(me)
    big = not name.startswith(('S_car1', 'S_sedan', 'S_sandbag', 'S_tractor', 'S_scarecrow')); e = 60.0; gv = [bm.verts.new(p) for p in ((-e, -e, 0), (e, -e, 0), (e, e, 0), (-e, e, 0))]; bm.faces.new(gv); bm.normal_update()
    tree = BVHTree.FromBMesh(bm); bm.free(); dist = 1.6 if big else 0.5; lay = me.color_attributes['Col']; memo = {}; rc = C[kw.get('rcol', 'rustb')]
    names = [m.name[3:] for m in me.materials]
    for p in me.polygons:
        t = names[p.material_index]
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index; co = me.vertices[vi].co; n = p.normal; key = (vi, round(n.x, 1), round(n.y, 1), round(n.z, 1))
            if key not in memo:
                q = co.lerp(p.center, 0.03) + n * 0.01; hit = tot = 0.0
                for d in DIRS:
                    c = d.dot(n)
                    if c < 0.1: continue
                    tot += c; h = tree.ray_cast(q, d, dist)
                    if h[0] is not None: hit += c * (1 - 0.7 * h[3] / dist)
                a = 1 - 0.55 * hit / max(tot, 1e-6); z = co.z
                w = noise.noise(co * 0.45) * 0.08 + noise.noise(co * 1.6) * 0.03
                if abs(n.z) < 0.5: w -= kw.get('dirt', 0.5) * 0.26 * (1 - sm(-0.1, 1.5 if big else 0.6, z + 0.5 * noise.noise(co * 0.9)))
                memo[key] = a * (1 + w)
            k = memo[key]; c = lay.data[li].color; c = (c[0], c[1], c[2])
            if kw.get('rust') and t in ('metal', 'rust'):
                s = 0.45 if big else 2.2; r = sm(-0.10, 0.32, noise.noise(Vector((co.x * s, co.y * s, co.z * s * 1.4))) + 0.45 * noise.noise(co * s * 3.1)); c = mixc(c, rc, r * kw['rust'])
                if big: c = mixc(c, C['oxd'], 0.9 * sm(-0.05, 0.3, noise.noise(Vector((co.x * 0.22 + 9, co.y * 0.6, co.z * 0.9))) + 0.45 * noise.noise(co * 1.3)))
            if kw.get('mottle') and t == 'corr': m_ = 1 + kw['mottle'] * (noise.noise(co * 0.7) * 0.5 + noise.noise(co * 2.3) * 0.35); c = (c[0] * m_, c[1] * m_, c[2] * m_)
            if kw.get('blotch') and t == 'corr' and c[0] < 0.04: c = mixc(c, C['corrw'], sm(0.08, 0.2, noise.noise(Vector((co.y * 0.9, co.z * 1.1, 5))) + 0.35 * noise.noise(Vector((co.y * 2.6, co.z * 2.2, 8)))))
            lay.data[li].color = tuple(min(1.0, v * k) for v in c) + (1.0,)
    return o
OBJ = [finish(n, g, kw) for n, (g, kw) in OWN.items()]
bpy.context.view_layer.update()
for o in OBJ:
    b = [Vector(v) for v in o.bound_box]; mn = [round(min(v[i] for v in b), 2) for i in range(3)]; mx = [round(max(v[i] for v in b), 2) for i in range(3)]
    print('OWN', o.name, 'tris', sum(len(p.vertices) - 2 for p in o.data.polygons), mn, mx, [m.name[3:] for m in o.data.materials])
for o in SC.objects: o.select_set(o in OBJ)
bpy.context.view_layer.objects.active = OBJ[0]
F_ = os.path.join(OUT, 'bigmap_own.glb')
bpy.ops.export_scene.gltf(filepath=F_, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
print('GLB', os.path.getsize(F_))
