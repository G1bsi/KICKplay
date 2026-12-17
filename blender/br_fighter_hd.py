# -*- coding: utf-8 -*-
# Батл Рояль — ВЛАСНИЙ боєць, спосіб «запікання»: дуже детальна модель (складки, ремені, шнурівка, шви) → одна текстура на простому тілі.
#   python tools/br_face.py                                                                    → blender/src/own_face.png (очі)
#   E:/Blender/blender.exe -b --factory-startup --python blender/br_fighter_hd.py              → blender/src/own_body.glb, own_body.png
#   E:/Blender/blender.exe -b --factory-startup --python blender/br_soldier3.py -- --own       → public/models/br/soldier4.glb, fpgun4.glb
# Поза «Т», зріст 1.81, обличчям до −Y, вісь рук y=.06 z=1.47, пальці прямі.  H — детальна модель, L — проста, кожна частина збирається двічі.
import bpy, bmesh, math, os, sys, time
import numpy as np
from mathutils import Vector, Matrix
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SRC = os.path.join(ROOT, 'blender', 'src'); TAU = math.tau; T0 = time.time()
BAKE = 2048; OUTS = 1024
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene; col = sc.collection
def sm(a, b, x): t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def spw(v, p): return np.sign(v) * np.abs(v) ** p

# ═════ матеріали детальної моделі: усе процедурне, у світових координатах — без швів ═════
MATS = {}
def mat(name, c0, c1=None, c2=None, nsc=9.0, gloss=0.0, wear=0.0, wc='#8a8f92', grain=0.0, face=False):
    """випромінювання: колір (режим 0) або маска: R — блиск, G — «без світла» (обличчя)"""
    if name in MATS: return MATS[name]
    def hx(h): return [(((int(h[i:i + 2], 16) / 255) + .055) / 1.055) ** 2.4 if int(h[i:i + 2], 16) > 10 else int(h[i:i + 2], 16) / 255 / 12.92 for i in (1, 3, 5)] + [1]
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; Lk = nt.links; N.clear()
    def nd(t, **k):
        n = N.new(t)
        for a, b in k.items(): setattr(n, a, b)
        return n
    geo = nd('ShaderNodeNewGeometry'); rgb = nd('ShaderNodeRGB'); rgb.outputs[0].default_value = hx(c0); cur = rgb.outputs[0]
    def noise(scale, det, off):
        mp = nd('ShaderNodeMapping'); mp.inputs['Location'].default_value = (off, off * 1.7, -off); Lk.new(geo.outputs['Position'], mp.inputs['Vector'])
        n = nd('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = det; Lk.new(mp.outputs[0], n.inputs['Vector']); return n.outputs[0]
    def mix(a, c, fac, mode='MIX'):
        x = nd('ShaderNodeMix', data_type='RGBA', blend_type=mode); Lk.new(fac, x.inputs[0]) if not isinstance(fac, float) else setattr(x.inputs[0], 'default_value', fac); Lk.new(a, x.inputs[6])
        if isinstance(c, list): x.inputs[7].default_value = c
        else: Lk.new(c, x.inputs[7])
        return x.outputs[2]
    def ramp(v, a, b, k=1.0):
        r = nd('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP'); r.inputs[1].default_value = a; r.inputs[2].default_value = b; r.inputs[4].default_value = k; Lk.new(v, r.inputs[0]); return r.outputs[0]
    if c1: cur = mix(cur, hx(c1), ramp(noise(nsc, 3, 3.1), .50, .57))
    if c2: cur = mix(cur, hx(c2), ramp(noise(nsc * 1.3, 3, 11.7), .56, .64, .85))
    g = ramp(noise(26, 5, 5.5), .25, .75); cc = nd('ShaderNodeCombineColor'); mr = nd('ShaderNodeMapRange'); mr.inputs[3].default_value = .78 - grain; mr.inputs[4].default_value = 1.16 + grain; Lk.new(g, mr.inputs[0]); [Lk.new(mr.outputs[0], cc.inputs[i]) for i in range(3)]
    cur = mix(cur, cc.outputs[0], 1.0, 'MULTIPLY')
    if wear: cur = mix(cur, hx(wc), ramp(geo.outputs['Pointiness'], .515, .60, wear))
    nl = 0.0; fac = None
    if face:
        im = nd('ShaderNodeTexImage', extension='EXTEND'); im.image = bpy.data.images.load(os.path.join(SRC, 'own_face.png')); sp = nd('ShaderNodeSeparateXYZ'); Lk.new(geo.outputs['Position'], sp.inputs[0]); cb = nd('ShaderNodeCombineXYZ')
        for i, (ax, lo, hi) in enumerate(((0, -.070, .070), (2, 1.640, 1.710))): r = nd('ShaderNodeMapRange'); r.inputs[1].default_value = lo; r.inputs[2].default_value = hi; Lk.new(sp.outputs[ax], r.inputs[0]); Lk.new(r.outputs[0], cb.inputs[i])
        Lk.new(cb.outputs[0], im.inputs[0]); fr = nd('ShaderNodeMath', operation='LESS_THAN'); fr.inputs[1].default_value = -.035; Lk.new(sp.outputs[1], fr.inputs[0]); mu = nd('ShaderNodeMath', operation='MULTIPLY'); Lk.new(fr.outputs[0], mu.inputs[0]); Lk.new(im.outputs[1], mu.inputs[1]); fac = mu.outputs[0]; cur = mix(cur, im.outputs[0], fac)
    ms = nd('ShaderNodeCombineColor'); ms.inputs[0].default_value = gloss
    if fac: Lk.new(fac, ms.inputs[1])
    sw = nd('ShaderNodeMix', data_type='RGBA'); sw.name = 'SW'; sw.inputs[0].default_value = 0; Lk.new(cur, sw.inputs[6]); Lk.new(ms.outputs[0], sw.inputs[7]); e = nd('ShaderNodeEmission'); Lk.new(sw.outputs[2], e.inputs[0]); o = nd('ShaderNodeOutputMaterial'); Lk.new(e.outputs[0], o.inputs[0])
    MATS[name] = m; return m
mat('fabric', '#465a69', '#2b3a46', '#62747f', 9, .10); mat('helmet', '#465a69', '#2f3f4b', None, 8, .16); mat('nylon', '#2c2f31', None, None, 9, .22, .25, '#55595b', .10); mat('strap', '#24272a', None, None, 9, .28, .35, '#54585a', .08)
mat('rubber', '#1f2122', None, None, 9, .85, .5, '#5c6062', .10); mat('leather', '#222324', None, None, 9, .95, .55, '#595a58', .14); mat('glove', '#28292a', None, None, 9, .40, .35, '#505250', .14)
mat('bal', '#2f3a44', None, None, 9, .06, face=True); mat('sole', '#1b1c1d', None, None, 9, .2, .4); mat('lens', '#202a30', None, None, 9, 1.6); mat('metal', '#6f7577', None, None, 9, .9, .4); mat('pouch', '#303436', None, None, 9, .20, .4, '#5a5f61', .12)

# ═════ геометрія ═════
HP, LP = [], []
def mesh(name, v, f, m, hi, seams=(), sharp=48, scale=1.0):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, p)) for p in v], [], f); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); col.objects.link(o)
    for p in me.polygons: p.use_smooth = True
    if hi: me.materials.append(MATS[m]); HP.append(o); o['grp'] = GRP
    else:
        me.set_sharp_from_angle(angle=math.radians(sharp)); S = {tuple(sorted(e)) for e in seams}
        for e in me.edges:
            if tuple(sorted(e.vertices)) in S: e.use_seam = True
        me.uv_layers.new(name='UVMap'); LP.append(o); o['grp'] = GRP; o['scale'] = scale; o['smart'] = not len(S)
    return o
GRP = 'main'
def tube_mesh(name, R, m, hi, cap0=False, cap1=False, seam=0, **k):
    """R: масив кілець [i, k, 3]; шов розгортки — вздовж стовпчика seam і по краях кришок"""
    a, n = R.shape[:2]; v = R.reshape(-1, 3).tolist(); f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(a - 1) for j in range(n)]; se = [(i * n + seam, (i + 1) * n + seam) for i in range(a - 1)]
    for on, i in ((cap0, 0), (cap1, a - 1)):
        if on:
            c = len(v); v.append(R[i].mean(0).tolist()); f += [(i * n + j, i * n + (j + 1) % n, c) for j in range(n)]
            if on != 'soft': se += [(i * n + j, i * n + (j + 1) % n) for j in range(n)]
    return mesh(name, v, f, m, hi, se, **k)
def box(name, c, d, m, hi, rot=None, puff=9.0, seg=14, taper=1.0, detail=None, skip=None, scale=1.0):
    """H — подушечка з округлими краями; L — проста коробка (skip — невидима грань, напр. '+y')"""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2.0)
    if hi:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=seg, use_grid_fill=True)
        for v in bm.verts: q = np.abs(np.array(v.co)); s = 1 / (q ** puff).sum() ** (1 / puff); v.co = v.co * s
    elif skip: ax = 'xyz'.index(skip[1]); sg = 1 if skip[0] == '+' else -1; bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal[ax] * sg > .9], context='FACES')
    bm.verts.ensure_lookup_table(); M = (rot or Matrix.Identity(3)); V = []
    for v in bm.verts:
        p = Vector((v.co.x * d[0] / 2, v.co.y * d[1] / 2, v.co.z * d[2] / 2)); k = 1 + (taper - 1) * (1 - v.co.z) / 2; p.x *= k; p.y *= k
        if detail and hi: p += Vector(detail(v.co))
        V.append(tuple(Vector(c) + M @ p))
    F = [[v.index for v in f.verts] for f in bm.faces]; bm.free(); return mesh(name, V, F, m, hi, (), 30, scale)
def prof(tab, v):
    """таблиця [(v, a, b…)] → плавна інтерполяція (Ерміт)"""
    T = np.array(tab, float); x = T[:, 0]; Y = T[:, 1:]; sg = 1 if x[-1] > x[0] else -1; x = x * sg; q = np.clip(np.asarray(v, float) * sg, x[0], x[-1]); d = np.diff(x); s = np.diff(Y, axis=0) / d[:, None]; mm = np.vstack([s[:1], np.where(s[1:] * s[:-1] > 0, 2 * s[1:] * s[:-1] / (s[1:] + s[:-1] + 1e-12), 0), s[-1:]])
    i = np.clip(np.searchsorted(x, q, 'right') - 1, 0, len(d) - 1); t = ((q - x[i]) / d[i])[:, None]; h = d[i][:, None]
    return (2 * t ** 3 - 3 * t ** 2 + 1) * Y[i] + (t ** 3 - 2 * t ** 2 + t) * h * mm[i] + (-2 * t ** 3 + 3 * t ** 2) * Y[i + 1] + (t ** 3 - t ** 2) * h * mm[i + 1]
def folds(S, V, per, groups, seed):
    """складки тканини: гострі гребені з улоговиною поруч. groups: (к-сть, s0, розкид s, v0, розкид v, нахил°, розкид°, довжина, ширина, глибина)"""
    r = np.random.default_rng(seed); D = np.zeros_like(S)
    for (n, s0, ds, v0, dv, an, da, ln, wd, dp) in groups:
        for _ in range(n):
            cs, cv = s0 + (r.random() * 2 - 1) * ds, v0 + (r.random() * 2 - 1) * dv; a = math.radians(an + (r.random() * 2 - 1) * da); L = ln * (.6 + .8 * r.random()); w = wd * (.7 + .7 * r.random()); d = dp * (.5 + .8 * r.random())
            x = (S - cs + per / 2) % per - per / 2; y = V - cv; u = x * math.cos(a) + y * math.sin(a); b = -x * math.sin(a) + y * math.cos(a) + (r.random() * 2 - 1) * 1.6 * u * u / L + .0035 * np.sin(u * 60 + r.random() * 6)
            e = np.exp(-(u / L) ** 2 * 1.6); D += d * e * (np.exp(-np.abs(b / w) ** 1.5) - .75 * np.exp(-((b - 1.9 * w) / (1.3 * w)) ** 2))
    return D
def big(S, V, per, seed, amp, n=9):
    r = np.random.default_rng(seed); D = np.zeros_like(S)
    for _ in range(n): D += np.cos(r.integers(1, 4) * S / per * TAU + r.random() * 6) * np.cos(V * (18 + 40 * r.random()) + r.random() * 6)
    return amp * D / math.sqrt(n)
def limb(name, tab, axis, vs, n, hi, groups=(), seed=1, amp=.004, m='fabric', sx=1, pw=2.15, a0=0.0, fade=None, seam=0, **k):
    """tab: v → (c1, c2, r1, r2); axis 'z' — нога/тулуб (c1=x, c2=y), 'x' — рука (c1=y, c2=z, v=|x|)"""
    if hi: vs = np.linspace(vs[0], vs[-1], k.pop('nv', 190)); n = k.pop('nh', 150)
    else: k.pop('nv', 0); k.pop('nh', 0)
    vs = np.asarray(vs, float); T = prof(tab, vs); a = a0 + np.arange(n) / n * TAU; C, Sn = np.cos(a), np.sin(a); per = float(TAU * T[:, 2:4].mean()); SS, VV = np.meshgrid(a / TAU * per, vs)
    D = big(SS, VV, per, seed, amp)
    if hi and groups: D = D + folds(SS, VV, per, groups, seed + 5)
    if fade: D = D * fade(VV)
    p = T[:, None, 0] + spw(C, 2 / pw)[None] * T[:, None, 2] + C[None] * D; q = T[:, None, 1] + spw(Sn, 2 / pw)[None] * T[:, None, 3] + Sn[None] * D
    R = np.stack([sx * p, q, VV], -1) if axis == 'z' else np.stack([sx * VV, p, q], -1); return tube_mesh(name, R, m, hi, seam=seam, **k)
def ring_strap(name, tab, axis, v, w, th, m, sx=1, pw=2.15, tilt=0.0, n=90, buck=None):
    """ремінь довкола кінцівки — лише в детальній моделі"""
    R = []
    for dv, e in ((-.5, -.004), (-.5, th * .7), (-.42, th), (.42, th), (.5, th * .7), (.5, -.004)):
        a = np.arange(n) / n * TAU; C, S = np.cos(a), np.sin(a); vv = v + dv * w + tilt * C; T = prof(tab, vv); p = T[:, 0] + spw(C, 2 / pw) * (T[:, 2] + e); q = T[:, 1] + spw(S, 2 / pw) * (T[:, 3] + e); R.append(np.stack([sx * p, q, vv], -1) if axis == 'z' else np.stack([sx * vv, p, q], -1))
    tube_mesh(name, np.array(R), m, True)
def path_tube(name, P, rad, m, n=8):
    P = np.array(P, float); t = np.linspace(0, len(P) - 1, (len(P) - 1) * 8 + 1); i = np.clip(t.astype(int), 0, len(P) - 2); f = (t - i)[:, None]; A = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); p0, p1, p2, p3 = A[i], A[i + 1], A[i + 2], A[i + 3]
    Q = .5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f ** 2 + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3); R = []
    for j, c in enumerate(Q): d = Vector(Q[min(j + 1, len(Q) - 1)] - Q[max(j - 1, 0)]).normalized(); x = d.cross(Vector((0, .3, 1))).normalized(); y = x.cross(d); R.append([list(Vector(c) + (x * math.cos(b) + y * math.sin(b)) * rad) for b in (z / n * TAU for z in range(n))])
    tube_mesh(name, np.array(R), m, True, cap0=True, cap1=True)

LEG = [(.185, .100, .022, .049, .062), (.212, .104, .028, .062, .078), (.240, .107, .032, .073, .090), (.285, .107, .033, .076, .094), (.345, .105, .029, .074, .092), (.410, .102, .022, .070, .087), (.460, .099, .015, .067, .083), (.505, .098, .011, .068, .085), (.560, .096, .010, .073, .092), (.640, .094, .010, .080, .103), (.715, .092, .010, .085, .112), (.785, .091, .010, .088, .120), (.860, .090, .010, .087, .127), (.925, .088, .008, .084, .126)]
ARM = [(.095, .030, 1.462, .080, .072), (.135, .042, 1.472, .076, .071), (.180, .052, 1.477, .068, .065), (.235, .058, 1.478, .061, .060), (.295, .060, 1.477, .057, .056), (.355, .060, 1.476, .054, .053), (.410, .060, 1.474, .051, .051), (.470, .060, 1.473, .048, .048), (.545, .060, 1.472, .050, .049), (.600, .060, 1.472, .050, .048), (.655, .060, 1.471, .047, .045), (.710, .060, 1.471, .043, .041), (.752, .060, 1.471, .040, .038), (.768, .060, 1.471, .037, .035)]
VEST = [(1.030, .0003, 0, .152, .140), (1.060, .0003, 0, .157, .150), (1.160, .0003, 0, .158, .153), (1.280, .0003, 0, .163, .153), (1.370, .0003, .002, .163, .150), (1.430, .0003, .006, .155, .142), (1.470, .0003, .010, .140, .128), (1.482, .0003, .012, .122, .108)]
SKIRT = [(.878, .0003, -.004, .180, .149), (.890, .0003, -.004, .187, .156), (.925, .0003, -.004, .184, .154), (.965, .0003, -.004, .176, .150), (1.01, .0003, -.003, .170, .146), (1.05, .0003, -.002, .160, .140)]
SHIRT = [(1.425, .0003, .006, .158, .118), (1.475, .0003, .012, .150, .106), (1.515, .0003, .018, .118, .088), (1.545, .0003, .022, .082, .073), (1.562, .0003, .022, .062, .066)]
GL = Matrix.Rotation

def build(hi):
    global GRP
    def B(*a, **k): return box(*a, hi=hi, **k)
    for s in (1, -1):
        X = 'L' if s > 0 else 'R'; GRP = 'leg' + X
        # штанина: напуск над черевиком, злами під коліном, натяг від паху
        gl = [(9, .30, .22, .245, .035, 2, 14, .085, .0075, .0062), (8, .28, .28, .31, .05, -6, 24, .075, .008, .0048), (8, .40, .07, .520, .050, 0, 16, .060, .0065, .0055), (6, .13, .10, .440, .04, 24, 22, .07, .009, .0042), (7, .27, .05, .86, .05, 34, 14, .11, .010, .0055), (6, .07, .10, .78, .10, -38, 20, .12, .012, .0045), (5, .40, .08, .84, .05, -8, 18, .09, .010, .0050), (5, .45, .10, .68, .07, 22, 24, .11, .011, .0040), (4, .12, .09, .63, .04, -14, 20, .08, .008, .0040)]
        limb('leg' + X, LEG, 'z', [.190, .212, .245, .300, .380, .450, .500, .545, .600, .680, .770, .860, .925], 11, hi, gl, 20 + s, .0042, sx=s, nv=230, nh=170, fade=lambda v: sm(.185, .225, v) * sm(.935, .90, v), seam=0 if s > 0 else 0)
        if hi:
            for z, t in ((.462, .004), (.572, -.004)): ring_strap('kp%s%d' % (X, z * 1e3), LEG, 'z', z, .024, .0055, 'strap', s, tilt=t)
            for z, t in ((.735, .010), (.822, .006)): ring_strap('hs%s%d' % (X, z * 1e3), LEG, 'z', z, .032, .0055, 'strap', s, tilt=t); box('hb%s%d' % (X, z * 1e3), (s * .105, -.103 - (z - .735) * .10, z + .001), (.036, .012, .038), 'rubber', True, seg=6)
        # наколінник
        rows = ((1.0, -.35), (1.0, .10), (.93, .55), (.72, .86), (.36, 1.0)) if not hi else [(math.cos(t) ** .6 if t < 1.56 else .02, math.sin(t)) for t in np.linspace(-.35, 1.54, 40)]; n = 12 if not hi else 90; R = []
        for t, k in rows:
            a = np.arange(n) / n * TAU; px, pz = np.cos(a) * .058 * t, spw(np.sin(a), .85) * .080 * t; y = -.066 - .036 * k + (px / .058) ** 2 * .026 * 1.0
            if hi: y = y + .0040 * np.exp(-((np.abs(pz) - .022) / .0035) ** 2) * sm(.052, .040, np.abs(px)) + .0035 * np.exp(-((np.abs(px) - .034) / .0030) ** 2) * sm(.060, .045, np.abs(pz)) - .003 * (np.hypot(px, pz) < .0135)
            R.append(np.stack([s * (.098 + px), y, .515 + pz], -1))
        tube_mesh('knee' + X, np.array(R), 'rubber', hi, cap1='soft', scale=1.1)
        # черевик: халява й стопа
        SH = [(.060, .098, .027, .050, .071), (.11, .098, .027, .049, .067), (.15, .098, .026, .049, .065), (.19, .098, .024, .052, .066), (.215, .098, .022, .053, .067)]
        limb('shaft' + X, SH, 'z', [.085, .135, .205], 10, hi, [(7, .16, .16, .115, .022, 0, 14, .07, .006, .0045), (3, .30, .05, .16, .03, 8, 20, .05, .006, .003)], 40 + s, 0, 'leather', s, nv=90, nh=110)
        FT = [(.104, .020, .062), (.090, .041, .090), (.060, .047, .113), (.020, .048, .124), (-.025, .048, .119), (-.065, .050, .098), (-.105, .053, .078), (-.145, .052, .069), (-.172, .042, .060), (-.188, .020, .044)]
        ys = [.104, .085, .030, -.025, -.070, -.115, -.160, -.188] if not hi else np.linspace(.104, -.188, 120); T = prof(FT, ys); n = 10 if not hi else 96; R = []
        for y, (hw, top) in zip(ys, T):
            a = np.arange(n) / n * TAU + (TAU / 20 if not hi else 0); u, w = spw(np.cos(a), .75), spw(np.sin(a), .80); zz = np.where(w > 0, .034 + (top - .034) * w, .034 * (1 + w)); xx = hw * u
            if hi: xx = xx * (1 + .075 * sm(.033, .029, zz)); zz = zz - .0035 * np.exp(-((y + .118 - .02 * (u ** 2)) / .004) ** 2) * (w > .2); xx = xx * (1 - .03 * ((zz < .016) & (int((y + 1) / .011) % 2 == 0)))
            R.append(np.stack([s * (.098 + .004 * max(0, -y * 8)) + xx, np.full(n, y - (.004 if hi and y < -.17 else 0)), zz], -1))
        tube_mesh('foot' + X, np.array(R), 'leather', hi, cap0=True, cap1='soft')
        if hi:
            for i in range(9):
                t = i / 8; yy, zz = (-.094 + .062 * min(t * 2, 1), .092 + .036 * min(t * 2, 1)) if t < .5 else (-.0355 - .008 * (t - .5), .128 + .075 * (t - .5) * 2); c = s * .098
                for q in (1, -1): path_tube('lace', [(c - q * .021, yy + .006, zz - .006), (c - q * .008, yy - .004, zz + .001), (c + q * .008, yy - .006, zz + .006), (c + q * .021, yy + .002, zz + .006)], .0024, 'strap', 6)
        # рукав
        GRP = 'arm' + X
        ga = [(9, .02, .06, .505, .05, 90, 20, .045, .006, .0048), (6, .20, .06, .46, .04, 70, 24, .05, .007, .0040), (8, .24, .07, .20, .05, 60, 24, .07, .008, .0050), (6, .06, .08, .27, .05, 112, 24, .08, .009, .0042), (8, .16, .16, .70, .035, 90, 16, .055, .0055, .0042), (6, .12, .14, .62, .05, 62, 26, .07, .008, .0036), (5, .15, .15, .40, .05, 118, 22, .07, .009, .0036)]
        limb('sleeve' + X, ARM, 'x', [.100, .150, .205, .270, .318, .360, .420, .470, .520, .580, .650, .720, .768], 10, hi, ga, 60 + s, .0034, sx=s, pw=2.0, nv=230, nh=130, fade=lambda v: sm(.10, .16, v) * (.35 + .65 * np.clip(np.abs(v - .50) / .06, 0, 1)), cap1=not hi, scale=1.15)
        if hi: ring_strap('cuff' + X, ARM, 'x', .757, .020, .0030, 'fabric', s, 2.0); ring_strap('eb' + X, ARM, 'x', .468, .020, .005, 'strap', s, 2.0); ring_strap('ec' + X, ARM, 'x', .534, .020, .005, 'strap', s, 2.0); ring_strap('velc' + X, ARM, 'x', .752, .010, .0045, 'strap', s, 2.0)
        rows = ((.98, -1.4), (1, -.1), (.90, .55), (.45, 1.0)) if not hi else [(math.cos(t) ** .6 if t < 1.56 else .02, math.sin(t)) for t in np.linspace(-.9, 1.54, 36)]; n = 10 if not hi else 70; R = []
        for t, k in rows:
            a = np.arange(n) / n * TAU; px, pz = np.cos(a) * .040 * t, np.sin(a) * .040 * t; y = .060 + .052 + .019 * k - (pz / .04) ** 2 * .018
            if hi: y = y + .0028 * np.exp(-((np.hypot(px, pz) - .022) / .003) ** 2)
            R.append(np.stack([s * (.500 + px), y, 1.472 + pz], -1))
        tube_mesh('elbow' + X, np.array(R), 'rubber', hi, cap1='soft')
        # кисть
        GRP = 'hand' + X
        HD = [(.742, .060, 1.471, .032, .030), (.772, .060, 1.471, .0355, .0310), (.795, .061, 1.471, .0375, .0255), (.820, .062, 1.471, .0430, .0215), (.850, .063, 1.471, .0455, .0185), (.872, .063, 1.471, .0445, .0160), (.890, .063, 1.471, .0410, .0120)]
        limb('palm' + X, HD, 'x', [.742, .775, .815, .850, .876, .890], 10, hi, [(6, .06, .03, .80, .02, 88, 20, .03, .004, .0022), (4, .15, .04, .83, .03, 60, 30, .03, .004, .0018)], 80 + s, 0, 'glove', s, 2.3, nv=110, nh=110, cap1='soft', scale=1.25)
        for j, (y, e) in enumerate(((.0335, .958), (.0530, .976), (.0725, .970), (.0910, .950))):
            FG = [(.860, y, 1.471, .0098, .0096), (.885, y, 1.471, .0102, .0102), (.905, y, 1.471, .0094, .0094), (.925, y, 1.471, .0097, .0098), (.936, y, 1.471, .0090, .0090), (e - .008, y, 1.471, .0082, .0080), (e - .002, y, 1.471, .0055, .0052), (e, y, 1.471, .0022, .0022)]
            GRP = 'fin%s%d' % (X, j); fl = [v for v in (.866, .882, .893, .918, .932, .949) if v < e - .006] + [e - .0025]
            limb('fing%s%d' % (X, j), FG, 'x', fl if not hi else [.866, e - .001], 6, hi, (), 1, 0, 'glove', s, 2.0, nv=60, nh=36, cap1='soft', scale=1.2)
            if hi:
                for xx in (.900, .936): ring_strap('fs', FG, 'x', xx, .003, .0007, 'strap', s, 2.0, n=30)
        GRP = 'fin%s9' % X; P = np.array([(.782, .040, 1.467), (.812, .018, 1.460), (.838, .006, 1.454), (.862, -.002, 1.449), (.882, -.007, 1.446), (.892, -.009, 1.445)]); rr = [.015, .0145, .0125, .0110, .0092, .0030]; n = 6 if not hi else 40; t = np.arange(6) if not hi else np.linspace(0, 5, 60); R = []
        for q in t: c = [np.interp(q, range(6), P[:, i]) for i in range(3)]; r_ = np.interp(q, range(6), rr); a = np.arange(n) / n * TAU; R.append(np.stack([s * (c[0] + np.cos(a) * r_ * .55), c[1] + np.cos(a) * r_ * .83, c[2] + np.sin(a) * r_], -1))
        tube_mesh('thumb' + X, np.array(R), 'glove', hi, cap1='soft', scale=1.2)
        if hi: GRP = 'hand' + X; box('knu' + X, (s * .853, .063, 1.4885), (.030, .072, .011), 'rubber', True, seg=20, puff=5, detail=lambda q: (0, 0, .0016 * math.cos(q[1] * 12.5))); ring_strap('wr' + X, HD, 'x', .782, .016, .0028, 'strap', s, 2.3)
    # таз, поділ куртки, сорочка, комір
    GRP = 'torso'
    limb('crotch', [(.835, .0003, 0, .058, .080), (.850, .0003, 0, .135, .118), (.905, .0003, 0, .168, .138)], 'z', [.835, .855, .905], 12, hi, (), 3, 0, nv=40, nh=120, cap0='soft', scale=.7)
    limb('skirt', SKIRT, 'z', [.878, .905, .955, 1.05], 18, hi, [(10, .5, .5, .93, .03, 80, 22, .05, .008, .0050), (10, .5, .5, .975, .02, 4, 18, .08, .008, .0045), (6, .5, .5, .90, .02, 60, 30, .05, .008, .004)], 7, .0030, pw=2.5, nv=110, nh=300)
    limb('shirt', SHIRT, 'z', [1.425, 1.475, 1.515, 1.545, 1.562], 14, hi, [(8, .6, .12, 1.48, .03, 50, 30, .06, .008, .0045), (8, .5, .5, 1.50, .03, 20, 40, .06, .008, .0040)], 9, 0, pw=2.3, nv=90, nh=220)
    n = 14 if not hi else 160; a = np.linspace(-TAU / 4 + .42, TAU * 3 / 4 - .42, n); R = []; op = np.abs(np.abs((a + TAU / 4) / math.pi - 1)) ** 6
    for z, e in ((1.535, .002), (1.556, .006), (1.578, .009), (1.590, .006), (1.588, -.001), (1.560, -.004)) if hi else ((1.535, .002), (1.578, .009), (1.590, .004), (1.560, -.004)):
        w = e + op * .010; zz = z - op * .018 * (z > 1.55); R.append(np.stack([.0003 + np.cos(a) * (.071 + w), .019 + np.sin(a) * (.074 + w), zz + (.0012 * np.sin(a * 9) if hi else 0)], -1))
    R = np.array(R); m_, n_ = R.shape[:2]; F = [(i * n_ + j, i * n_ + j + 1, (i + 1) * n_ + j + 1, (i + 1) * n_ + j) for i in range(m_ - 1) for j in range(n_ - 1)]; k = m_ - 2; mesh('collar', R.reshape(-1, 3), F, 'fabric', hi, [(k * n_ + j, k * n_ + j + 1) for j in range(n_ - 1)], 60)
    # жилет
    n = 20 if not hi else 360; vs = np.array([1.030, 1.062, 1.160, 1.280, 1.380, 1.440, 1.474, 1.482]) if not hi else np.linspace(1.030, 1.482, 260); T = prof(VEST, vs); a = np.arange(n) / n * TAU; C, S = np.cos(a), np.sin(a); R = []
    for v, (cx, cy, rx, ry) in zip(vs, T):
        x, y = spw(C, 2 / 2.9) * rx, spw(S, 2 / 2.9) * ry; d = 0
        if hi:
            row = ((v - 1.045) / .038) % 1; on = float(sm(0, .07, row) * sm(.62, .55, row)) * float(sm(1.045, 1.05, v) * sm(1.36, 1.355, v)); sv = np.where(np.abs(S) > .5, x, y); st = np.abs(((sv + 5) / .038) % 1 - .5) * .038
            d = .0030 * on * (1 - .75 * np.exp(-(st / .0016) ** 2)) - .0035 * np.exp(-((np.abs(S) - .35) / .05) ** 2) + .0045 * float(np.exp(-((v - 1.036) / .006) ** 2) + np.exp(-((v - 1.472) / .008) ** 2))
            d = d + .004 * np.sin(x * 34 + v * 21) * np.sin(v * 47 + x * 9) * (1 - on) * .6
        R.append(np.stack([cx + x + C * d, cy + y + S * d, np.full(n, v)], -1))
    tube_mesh('vest', np.array(R), 'nylon', hi, cap1=False)
    for s in (1, -1):                                                                      # плечові лямки — м'які, зі складками
        P = np.array([(.092, -.142, 1.405), (.092, -.126, 1.470), (.090, -.084, 1.524), (.087, -.030, 1.555), (.086, .025, 1.563), (.087, .080, 1.541), (.090, .124, 1.493), (.091, .148, 1.410)]); t = np.arange(8) if not hi else np.linspace(0, 7, 150); N_ = np.array([(0, -1, .1), (0, -1, .6), (0, -.6, 1), (0, -.2, 1), (0, .1, 1), (0, .6, 1), (0, 1, .6), (0, 1, .1)], float); R = []
        P = np.vstack([P]); c = np.stack([prof(np.column_stack([np.arange(8), P]), t)]).reshape(-1, 3); nn = np.stack([np.interp(t, range(8), N_[:, i]) for i in range(3)], -1); nn /= np.linalg.norm(nn, axis=1)[:, None]
        for i, q in enumerate(t):
            if hi: u = np.concatenate([np.linspace(-1, 1, 40), [1, -1]]); h = np.concatenate([.017 * (1 - np.abs(np.linspace(-1, 1, 40)) ** 6 * .55) + .0028 * np.sin(np.linspace(-1, 1, 40) * 7 + q * 1.3 + 1.5 * math.sin(q * 2.1)) * np.sin(q * 5.1) + .0018 * np.exp(-((np.abs(np.linspace(-1, 1, 40)) - .82) / .05) ** 2), [-.004, -.004]])
            else: u = np.array([-1, -.80, .80, 1]); h = np.array([-.003, .0165, .0165, -.003])
            R.append(np.stack([s * (c[i, 0] + u * .035), c[i, 1] + nn[i, 1] * h, c[i, 2] + nn[i, 2] * h], -1))
        R = np.array(R); m_, n_ = R.shape[:2]; F = [(i * n_ + j, i * n_ + j + 1, (i + 1) * n_ + j + 1, (i + 1) * n_ + j) for i in range(m_ - 1) for j in range(n_ - 1)]; GRP = 'strap'; mesh('shstrap%d' % s, R.reshape(-1, 3), F, 'nylon', hi, [(0, n_)] if 0 else [(0, 1)], 60)
        if hi: box('sb%d' % s, (s * .091, -.152, 1.418), (.054, .014, .030), 'rubber', True, seg=8); box('sb2%d' % s, (s * .091, -.158, 1.418), (.034, .010, .012), 'metal', True, seg=4)
    GRP = 'gear'
    def pouch(nm, x, y, z, w, d, h, sy=-1, flap=.40, lip=True, scale=1.0):
        B(nm, (x, y, z), (w + .004 * (not hi), d + .004 * (not hi), h), 'pouch', puff=10, seg=26, taper=.94, skip='+y' if sy < 0 else '-y', detail=lambda q: (0, sy * .0022 * math.sin(q[0] * 5 + q[2] * 4) * (q[1] * sy > .5), 0), scale=scale)
        if hi:
            if flap: box(nm + 'f', (x, y + sy * .0035, z + h / 2 - h * flap / 2 + .002), (w + .007, d + .005, h * flap), 'pouch', True, puff=12, seg=22); box(nm + 'b', (x, y + sy * (d / 2 + .006), z + h / 2 - h * flap), (.026, .007, .028), 'rubber', True, seg=6); box(nm + 'w', (x, y + sy * (d / 2 + .0035), z - h * .10), (.020, .004, h * .72), 'strap', True, seg=6)
            for q in (-1, 1): box(nm + 'e%d' % q, (x + q * (w / 2 - .003), y + sy * (d / 2 - .001), z - h * .08), (.004, .004, h * .80), 'strap', True, seg=4)
    for i, x in enumerate((-.092, .0005, .093)): pouch('mag%d' % i, x, -.166, 1.145, .080, .042, .145)
    pouch('chest', -.090, -.163, 1.325, .088, .036, .100); pouch('radio', .098, -.163, 1.318, .062, .040, .118, flap=0)
    B('patch', (.0005, -.157, 1.352), (.060, .010, .036), 'fabric', seg=8, skip='+y'); B('radtop', (.098, -.163, 1.388), (.050, .030, .034), 'rubber', seg=10, skip='+y')
    if hi: path_tube('cable', [(.098, -.165, 1.40), (.075, -.165, 1.44), (.060, -.130, 1.49), (.062, -.085, 1.54)], .0035, 'rubber')
    B('antenna', (.117, -.160, 1.450), (.009, .009, .110), 'rubber', seg=3, taper=1.3)
    B('back', (.0005, .172, 1.270), (.226, .052, .300), 'nylon', puff=12, seg=90, skip='-y', detail=lambda q: (0, (q[1] > .5) * (.0032 * float(sm(0, .08, ((q[2] + 1) * 3.9) % 1) * sm(.60, .52, ((q[2] + 1) * 3.9) % 1)) * (1 - .75 * math.exp(-((((q[0] + 1) * 3) % 1 - .5) / .05) ** 2))), 0)); pouch('bp', .0005, .203, 1.190, .172, .026, .120, 1, .34)
    if hi: box('grab', (.0005, .204, 1.400), (.11, .014, .022), 'strap', True, seg=10)
    # пояс
    BT = [(.980, .0003, -.003, .176, .152), (1.030, .0003, -.003, .174, .150)]
    limb('belt', [(.983, .0003, -.003, .177, .153), (.986, .0003, -.003, .181, .157), (1.026, .0003, -.003, .180, .156), (1.029, .0003, -.003, .172, .148)], 'z', [.983, .987, 1.025, 1.029] if not hi else [.983, 1.029], 18, hi, (), 1, 0, 'strap', pw=2.6, nv=40, nh=240)
    if hi: box('buckle', (.0005, -.163, 1.006), (.058, .014, .040), 'metal', True, seg=10)
    pouch('p1', -.104, -.154, .980, .052, .042, .092); pouch('p2', .110, -.151, .980, .060, .044, .085); pouch('p3', -.118, .142, .978, .096, .050, .100, 1)
    B('p4', (.188, .060, .978), (.050, .086, .125), 'pouch', seg=20, skip='-x', taper=.94)
    if hi: box('p4f', (.190, .060, 1.018), (.054, .091, .048), 'pouch', True, seg=16); box('p4b', (.217, .060, .995), (.007, .026, .026), 'rubber', True, seg=5)
    # кобура справа, підсумок зліва
    GRP = 'thigh'
    B('hol', (-.200, .004, .765), (.036, .088, .165), 'rubber', puff=7, seg=24, taper=.76, skip='+x', detail=lambda q: (-.0025 * (abs(q[2] - .25) < .06) - .002 * (abs(q[1]) > .80), 0, 0)); B('grip', (-.206, .026, .872), (.030, .040, .080), 'leather', seg=12, rot=GL(-.24, 3, 'X'), detail=lambda q: (-.0012 * math.sin(q[2] * 26), 0, 0)); B('hang', (-.190, .004, .905), (.010, .040, .120), 'strap', seg=8, skip='+x')
    B('lp', (.196, .002, .775), (.040, .092, .130), 'pouch', seg=24, taper=.94, skip='-x'); B('hang2', (.190, .004, .895), (.010, .040, .130), 'strap', seg=8, skip='-x')
    if hi: box('lpf', (.199, .002, .818), (.044, .097, .050), 'pouch', True, seg=16); box('lpb', (.221, .002, .795), (.007, .026, .028), 'rubber', True, seg=5)
    # голова: в'язана балаклава, ніс, проріз
    GRP = 'head'
    HZ = [(1.515, .022, .052, .056), (1.560, .016, .052, .060), (1.578, .004, .051, .073), (1.592, -.006, .057, .085), (1.612, -.008, .066, .095), (1.634, -.007, .072, .100), (1.655, -.005, .076, .102), (1.680, -.002, .078, .103), (1.705, 0, .079, .103), (1.730, .002, .077, .100)]
    vs = np.array([1.518, 1.562, 1.584, 1.606, 1.628, 1.644, 1.654, 1.680, 1.706, 1.726]) if not hi else np.linspace(1.518, 1.726, 190); n = 22 if not hi else 420; T = prof(HZ, vs); a = -TAU / 4 + np.arange(n) / n * TAU; R = []
    for v, (cy, rx, ry) in zip(vs, T):
        x, y = spw(np.cos(a), 2 / 2.1) * rx, cy + spw(np.sin(a), 2 / 2.1) * ry; fr = np.sin(a) < -.3; Z = (v - 1.640) * 1000; Xm = x * 1000
        nose = np.exp(-(Xm / 11.5) ** 2) * np.interp(v, [1.606, 1.618, 1.630, 1.650, 1.678, 1.700], [0, .012, .020, .015, .006, 0]); brow = .0045 * np.exp(-((v - 1.6935) / .008) ** 2) * sm(60, 35, np.abs(Xm)); so = .0070 * np.exp(-((np.abs(Xm) - 31) / 15) ** 2 - ((v - 1.671) / .011) ** 2)
        mouth = .0035 * np.exp(-((v - 1.607) / .009) ** 2) * sm(32, 10, np.abs(Xm)); d = (nose + brow - so + mouth) * fr
        if hi:
            z0 = 11 + 3.2 * np.exp(-(Xm / 13) ** 2) + 7 * (np.abs(Xm) / 60) ** 4; z1 = 59.5 - 5 * (np.abs(Xm) / 60) ** 4; hz = np.maximum((z1 - z0) / 2, 1); q = ((np.abs(Xm) / 59) ** 5 + (np.abs(Z - (z0 + z1) / 2) / hz) ** 5) ** .2; o = (1 - q) * hz
            hem = np.where(fr, .0030 * np.exp(-((o + 2.0) / 1.7) ** 2) - .0015 * sm(0, 1, o), 0); kn = np.where(fr & (o > -.5), 0, 1) * .0007 * np.sin(a * 105) + np.where(fr & (o > 0), 0, 1) * folds(a[None] * .075, np.full((1, n), v), TAU * .075, [(10, .12, .22, 1.56, .03, 4, 20, .05, .006, .0030), (6, .0, .10, 1.60, .02, 35, 40, .04, .006, .0022)], 5)[0]; d = d + hem + kn
        R.append(np.stack([.0003 + x + np.cos(a) * d * (~fr), y + np.where(fr, -d, np.sin(a) * d), np.full(n, v)], -1))
    R = np.array(R); o = tube_mesh('head', R, 'bal', hi, seam=n // 2, scale=1.5)
    if not hi:                                                                             # віконце з очима — окремий великий клапоть розгортки
        me = o.data; win = [p for p in me.polygons if 1.652 < p.center.z < 1.708 and p.center.y < -.045]; cnt = {}
        for p in win:
            for e in p.edge_keys: cnt[e] = cnt.get(e, 0) + 1
        at = me.attributes.new('win', 'INT', 'FACE')
        for p in win: at.data[p.index].value = 1
        for e in me.edges:
            if cnt.get(tuple(sorted(e.vertices))) == 1: e.use_seam = True
        print('віконце очей: граней', len(win))
    # шолом
    GRP = 'helmet'
    def hel(t, a, k=0.0):
        f = sm(.35, .80, -np.sin(a)); rim = 1.624 + .086 * f; top = 1.806 + k; z = rim + (top - rim) * t; u = np.clip((z - 1.685) / (top - 1.685), 0, 1); q = np.where(z > 1.685, np.sqrt(np.maximum(0, 1 - u ** 2.3)), 1 + .05 * np.clip((1.685 - z) / .06, 0, 1)); return np.stack([.0003 + (.111 + k) * q * np.cos(a), .010 + (.133 + k) * q * np.sin(a), z], -1)
    n = 20 if not hi else 260; a = (np.arange(n) + (.5 if not hi else 0)) / n * TAU; tt = [0, .18, .40, .52, .63, .74, .88, .97] if not hi else np.linspace(0, 1, 170) ** .8 * .995; R = [hel(-.005, a, -.010)] if not hi else [hel(-.01, a, -.012), hel(-.02, a, -.004)]
    for t in tt:
        p = hel(t, a)
        if hi:
            x, z = p[:, 0], p[:, 2]; d = -.0016 * np.exp(-((np.abs(x) - .050 - .02 * (1.8 - z)) / .0016) ** 2) + .0012 * np.exp(-((np.abs(np.abs(x) - .050 - .02 * (1.8 - z)) - .004) / .0015) ** 2) + .0042 * sm(.045, .030, t) * 1.0 + folds(a[None] * .12, z[None], TAU * .12, [(14, .4, .4, 1.70, .06, 60, 50, .05, .009, .0022), (10, .4, .4, 1.64, .02, 80, 20, .03, .006, .0026)], 8)[0] * sm(.04, .10, t)
            p = p + np.stack([np.cos(a), np.sin(a), np.full(n, .3)], -1) * d[:, None]
        R.append(p)
    tube_mesh('helmet', np.array(R), 'helmet', hi, cap1='soft', seam=n // 4, scale=1.15)
    for s in (1, -1):
        B('ear%d' % s, (s * .094, .004, 1.630), (.036, .064, .072), 'rubber', puff=5, seg=20, skip='+x' if s < 0 else '-x', detail=lambda q: (s * .002 * math.cos(q[2] * 9), 0, 0))
        if hi: box('rail%d' % s, (s * .114, .022, 1.684), (.010, .092, .020), 'rubber', True, seg=20, detail=lambda q: (s * .002 * (math.sin(q[1] * 30) > 0), 0, 0))
        if hi: path_tube('chin%d' % s, [(s * .098, -.030, 1.640), (s * .086, -.066, 1.606), (s * .054, -.098, 1.588), (s * .002, -.114, 1.584)], .0052, 'strap')
    # окуляри на шоломі: дві лінзи в товстій оправі
    GRP = 'gog'; n = 11 if not hi else 200; e = np.linspace(-1, 1, n); a = -TAU / 4 + e * math.radians(54); zlo = 1.712 + .010 * np.abs(e) ** 3 + .013 * np.exp(-(e / .17) ** 2); zhi = 1.783 - .016 * np.abs(e) ** 3 - .004 * np.exp(-(e / .2) ** 2); R = []
    prf = [(0, -.004), (0, .022), (.14, .032), (.86, .032), (1, .022), (1, -.004)] if not hi else [(0, -.004), (0, .014), (0, .022), (.03, .029), (.08, .033), (.13, .033), (.17, .028), (.185, .0235)] + [(q, .0245 + .005 * math.sin((q - .2) / .6 * math.pi)) for q in np.linspace(.2, .8, 24)] + [(.815, .0235), (.83, .028), (.87, .033), (.92, .033), (.97, .029), (1, .022), (1, .014), (1, -.004)]
    for q, k in prf:
        z = zlo + (zhi - zlo) * q; f = sm(.35, .80, -np.sin(a)); rim = 1.624 + .086 * f; b = hel(np.maximum((z - rim) / (1.806 - rim), 0), a); ed = sm(1.0, .93, np.abs(e)); kk = np.where(k > 0, k * (.25 + .75 * ed), k); fl = 1 if hi else 1
        if hi: lens = .20 < q < .80; gap = np.exp(-(e / .045) ** 2); kk = kk + (gap * .007 + sm(.86, .90, np.abs(e)) * .006 * ed if lens else 0)
        p = b + np.stack([np.cos(a), np.sin(a), np.full(n, .22)], -1) * kk[:, None]; p[:, 2] = z + kk * .25; R.append(p)
    R = np.array(R); m_, n_ = R.shape[:2]; F = [(i * n_ + j, i * n_ + j + 1, (i + 1) * n_ + j + 1, (i + 1) * n_ + j) for i in range(m_ - 1) for j in range(n_ - 1)]; o = mesh('gog', R.reshape(-1, 3), F, 'rubber', hi, [(0, 1)], 60, 1.5)
    if hi:
        o.data.materials.append(MATS['lens'])
        for i, p in enumerate(o.data.polygons): r_, c_ = divmod(p.index, n_ - 1); ee = abs(e[c_]); p.material_index = int(8 <= r_ <= 30 and .05 < ee < .865)
build(True); print('детальна:', sum(len(o.data.polygons) for o in HP), 'граней', round(time.time() - T0)); build(False); sys.stdout.flush(); print('проста:', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in LP), 'трикутників')

# ═════ розгортка ═════
def only(obs, act=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = act or obs[0]
for o in LP:
    only([o]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    if o['smart']: bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0)
    else: bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')
def islands(me):
    bm = bmesh.new(); bm.from_mesh(me); uv = bm.loops.layers.uv[0]; seen = set(); out = []
    for f0 in bm.faces:
        if f0.index in seen: continue
        st = [f0]; seen.add(f0.index); g = []
        while st:
            f = st.pop(); g.append(f.index)
            for l in f.loops:
                for l2 in l.edge.link_loops:
                    if l2.face.index not in seen and (l2[uv].uv - l.link_loop_next[uv].uv).length < 1e-5 and (l2.link_loop_next[uv].uv - l[uv].uv).length < 1e-5: seen.add(l2.face.index); st.append(l2.face)
        out.append(g)
    bm.free(); return out
for o in LP:                                                                               # рівний масштаб: метри × вага деталі; очі — найбільші
    me = o.data; uv = me.uv_layers[0].data; win = me.attributes.get('win')
    for g in islands(me):
        A3 = sum(me.polygons[i].area for i in g); A2 = 0
        for i in g: q = [uv[l].uv for l in me.polygons[i].loop_indices]; A2 += abs(sum(q[k].x * q[(k + 1) % len(q)].y - q[(k + 1) % len(q)].x * q[k].y for k in range(len(q)))) / 2
        k = math.sqrt(A3 / max(A2, 1e-9)) * o['scale'] * (3.0 if win and win.data[g[0]].value else 1)
        for i in g:
            for l in me.polygons[i].loop_indices: uv[l].uv = uv[l].uv * k
    if win: me.attributes.remove(me.attributes['win'])
only(LP); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=.0035, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
tot = 0
for o in LP:                                                                               # лишаємо чисту смугу згори — під білий клаптик
    for l in o.data.uv_layers[0].data: l.uv = l.uv * .965 + Vector((.002, .002))
    for p in o.data.polygons: q = [o.data.uv_layers[0].data[l].uv for l in p.loop_indices]; tot += abs(sum(q[k].x * q[(k + 1) % len(q)].y - q[(k + 1) % len(q)].x * q[k].y for k in range(len(q)))) / 2
print('заповнення розгортки', round(tot, 3), round(time.time() - T0))

# ═════ запікання ═════
sc.render.engine = 'CYCLES'; sc.cycles.use_denoising = False; sc.cycles.device = 'CPU'
try:
    pr = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try: pr.compute_device_type = t; pr.get_devices(); [setattr(d, 'use', True) for d in pr.devices]; sc.cycles.device = 'GPU'; break
        except Exception: pass
except Exception as ex: print('GPU нема', ex)
w = bpy.data.worlds.new('W'); sc.world = w; sc.render.bake.margin = 10; sc.render.bake.margin_type = 'EXTEND'
lm = bpy.data.materials.new('LP'); lm.use_nodes = True; tn = lm.node_tree.nodes.new('ShaderNodeTexImage'); lm.node_tree.nodes.active = tn
for o in LP: o.data.materials.append(lm)
# групи запікання: деталі однієї групи стоять так, що промінь не влучає в сусіда (пальці — через один)
def bg(o):
    g = o['grp']
    if g == 'head': return 'head'
    if g[:4] == 'hand': return 'hand'
    if g[:3] == 'fin': return 'finA' if g[-1] in '029' else 'finB'
    return 'main'
def joined(obs, nm): only(obs); bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = nm; return o
GL_ = {}; GH_ = {}
for o in LP: GL_.setdefault(bg(o), []).append(o)
for o in HP: GH_.setdefault('chin' if o.name.startswith('chin') else 'cuff' if o.name.startswith(('cuff', 'velc')) else bg(o), []).append(o)
GL_ = {k: joined(v, 'L_' + k) for k, v in GL_.items()}; GH_ = {k: joined(v, 'H_' + k) for k, v in GH_.items()}; LP[:] = list(GL_.values()); HP[:] = list(GH_.values()); print('групи', list(GL_), list(GH_), round(time.time() - T0), flush=True)
SEE = dict(main=('main', 'cuff', 'chin', 'head'), head=('head', 'chin'), hand=('hand', 'cuff'), finA=('finA',), finB=('finB',)); EXT = dict(main=.012, head=.006, hand=.005, finA=.003, finB=.003)
def bake(kind, spp, sel=True):
    im = bpy.data.images.new(kind + str(sel), BAKE, BAKE, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; im.generated_color = (0, 0, 0, 0); tn.image = im; sc.cycles.samples = spp; clear = True
    for k, o in GL_.items():
        hs = [GH_[q] for q in SEE[k]]
        for q in LP: q.hide_render = q is not o
        for q in HP: q.hide_render = not sel or q not in hs
        if sel:
            only(hs + [o], o); tp = 'EMIT' if kind in ('color', 'mask') else kind
            bpy.ops.object.bake(type=tp, use_selected_to_active=True, cage_extrusion=EXT[k], max_ray_distance=EXT[k] + (.03 if k in ('main', 'head') else .008), normal_space='OBJECT', use_clear=clear, margin=10)
        else: only([o]); bpy.ops.object.bake(type=kind, use_selected_to_active=False, normal_space='OBJECT', use_clear=clear, margin=10)
        clear = False
    b = np.empty(BAKE * BAKE * 4, np.float32); im.pixels.foreach_get(b); print(kind, sel, round(time.time() - T0), flush=True); return b.reshape(BAKE, BAKE, 4)[:, :, :3].astype(np.float64)
C = bake('color', 4)
for m in MATS.values(): m.node_tree.nodes['SW'].inputs[0].default_value = 1
M = bake('mask', 1); NH = bake('NORMAL', 1) * 2 - 1; NL = bake('NORMAL', 1, False) * 2 - 1
w.light_settings.distance = .16; AO = bake('AO', 96)[:, :, :1]
np.savez_compressed(os.path.join(os.environ.get('TEMP', '.'), 'br_fighter_bake.npz'), C=C.astype(np.float16), M=M.astype(np.float16), NH=NH.astype(np.float16), NL=NL.astype(np.float16), AO=AO.astype(np.float16))
# ── зведення: колір × (світло складок) × затінення + відблиски ──
def nrm(v): v = np.array(v, float); return v / np.linalg.norm(v)
L = nrm((-.28, -.50, .82)); det = NH @ L - NL @ L; nl = M[:, :, 1:2]; sh = np.clip(1 + 1.25 * det + .20 * NH[:, :, 2] + .06, .25, 2.2)[..., None]; ao = .16 + .90 * np.clip(AO, 0, 1) ** 1.25
hs = np.clip(NH @ nrm((-.22, -.62, .75)), 0, 1)[..., None]; spec = M[:, :, :1] * (.20 * hs ** 14 + .34 * hs ** 70) * ao
out = C * ((1 - nl) * sh * ao + nl * (.55 + .5 * ao)) + (1 - nl) * spec * np.array([.80, .92, 1.0])
out = np.where(out <= .0031308, out * 12.92, 1.055 * np.maximum(out, 1e-9) ** (1 / 2.4) - .055); f = BAKE // OUTS; out = out.reshape(OUTS, f, OUTS, f, 3).mean((1, 3)); g = (np.roll(out, 1, 0) + np.roll(out, -1, 0) + np.roll(out, 1, 1) + np.roll(out, -1, 1)) / 4; out = np.clip(out + .35 * (out - g), 0, 1)
im = bpy.data.images.new('own_body', OUTS, OUTS); im.pixels.foreach_set(np.dstack([out, np.ones((OUTS, OUTS))]).astype(np.float32).reshape(-1)); im.filepath_raw = os.path.join(SRC, 'own_body.png'); im.file_format = 'PNG'; im.save()
# ═════ один меш → GLB ═════
for h in HP: bpy.data.objects.remove(h, do_unlink=True)
for o in LP: o.hide_render = False
only(LP); bpy.ops.object.join(); ob = bpy.context.view_layer.objects.active; ob.name = ob.data.name = 'own_body'; me = ob.data; me.materials.clear()
m = bpy.data.materials.new('own_body'); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(SRC, 'own_body.png')); m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color']); me.materials.append(m)
for p in me.polygons: p.material_index = 0
ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); ca.data.foreach_set('color', np.ones(len(me.loops) * 4, np.float32)); me.color_attributes.active_color = ca; only([ob])
bpy.ops.export_scene.gltf(filepath=os.path.join(SRC, 'own_body.glb'), export_format='GLB', use_selection=True, export_yup=True, export_vertex_color='ACTIVE')
print('own_body трикутників', sum(len(p.vertices) - 2 for p in me.polygons), 'с', round(time.time() - T0))
