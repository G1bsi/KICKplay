"""blender/stake2_back.py — запечене світло «Крейзи» (stake2), Cycles.
     E:/Blender/blender.exe --background --threads 6 --python blender/stake2_back.py -- <kit.bin> <тека роботи> [cur light env]
   cur   — завіса зблизька (прямий вид спереду, сірий оксамит у складках)  → cur.npy
   light — м'яке світло чотирьох сцен на завісі й підлозі: лампочки, відбите від помосту, затінення під речами → lw_<сцена>.npy, lf_<сцена>.npy
           (головний прожектор сюди не входить: його тінь рухома й рахується в грі)
   env   — панорама залу довкола колеса, її видно в латуні й лаку → env.npy
   Далі blender/stake2_pack.py складає з цього файли гри. Осі гри: x праворуч, y вгору, z до глядача."""
import bpy, sys, math, json, struct, random, numpy as np
from mathutils import Vector, Matrix
A = sys.argv[sys.argv.index('--') + 1:]; KITF, W = A[0], A[1]; DO = A[2:] or ['cur', 'light', 'env']
G = lambda p: (p[0], -p[2], p[1]); GM = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
CUR = dict(x=13.0, y0=-.05, y1=13.0, z=-4.6)            # ті самі числа — у public/stake2/scene.js
FLO = dict(x=13.0, z0=-4.6, z1=11.4)

def load(path):
    b = open(path, 'rb').read(); n = struct.unpack_from('<I', b, 4)[0]; J = json.loads(b[8:8 + n]); o = 8 + n; K = {}
    def col(o, n): z = np.frombuffer(b, np.uint8, n, o).astype(np.int64) | np.frombuffer(b, np.uint8, n, o + n).astype(np.int64) << 8; return (z >> 1) ^ -(z & 1)
    for k, m in J.items():
        if k == 'rev': continue
        v, i = m['v'], m['i']; c = []
        for _ in range(5): c.append(np.cumsum(col(o, v))); o += 2 * v
        mt = np.frombuffer(b, np.uint8, v, o + v); o += 2 * v; d = col(o, i); o += 2 * i; ix = np.empty(i, np.int64); seen = 0
        for q in range(i): ix[q] = seen - d[q]; seen += d[q] == 0
        P = np.stack([(x % 65536) for x in c[:3]], 1) / 65535 * np.array(m['ext']) + np.array(m['min']); K[k] = (P, ix.reshape(-1, 3), mt)
    for k, r in J['rev'].items():
        p = np.array(r['p']).reshape(-1, 6); s, N = r['s'], 64; V, F, M = [], [], []
        for a, c in zip(s[::2], s[1::2]):
            q = len(V)
            for t in range(N): an = 2 * math.pi * t / N; [V.append((x[0] * math.cos(an), x[1], -x[0] * math.sin(an)) if r['ax'] == 'y' else (x[0] * math.cos(an), x[0] * math.sin(an), x[1])) for x in (p[a], p[c])]
            for t in range(N): u = (t + 1) % N; F += [(q + 2 * t, q + 2 * u, q + 2 * u + 1), (q + 2 * t, q + 2 * u + 1, q + 2 * t + 1)]; M += [int(p[c][5])] * 6
        K[k] = (np.array(V), np.array(F), None if False else np.array(M)); K[k + '#f'] = True
    return K

def start(spp, w, h, x=6):
    bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; C = S.cycles
    try:
        P = bpy.context.preferences.addons['cycles'].preferences; P.compute_device_type = 'OPTIX'; P.get_devices(); [setattr(d, 'use', d.type == 'OPTIX') for d in P.devices]; C.device = 'GPU'
    except Exception as e: print('GPU:', e)
    C.samples = spp; C.use_denoising = True; C.max_bounces = x; S.render.resolution_x = w; S.render.resolution_y = h; S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'
    wd = bpy.data.worlds.new('w'); S.world = wd; wd.use_nodes = True; next(q for q in wd.node_tree.nodes if q.type == 'BACKGROUND').inputs[0].default_value = (0, 0, 0, 1); return S
def pbr(c, r=.6, m=0., e=0., sheen=0.):
    k = bpy.data.materials.new('m'); k.use_nodes = True; n = next(x for x in k.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); I = n.inputs; I['Base Color'].default_value = (*c, 1); I['Roughness'].default_value = r; I['Metallic'].default_value = m
    if e: I['Emission Color'].default_value = (*c, 1); I['Emission Strength'].default_value = e
    if sheen: I['Sheen Weight'].default_value = sheen; I['Sheen Roughness'].default_value = .35
    return k
def area(S, loc, at, sx, sy, col, p, cam=True):
    d = bpy.data.lights.new('a', 'AREA'); d.shape = 'RECTANGLE'; d.size = sx; d.size_y = sy; d.color = col; d.energy = p; o = bpy.data.objects.new('a', d); S.collection.objects.link(o); o.location = G(loc); o.rotation_euler = (Vector(G(at)) - Vector(G(loc))).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = cam; return o
def ortho(S, loc, rot, sx): cd = bpy.data.cameras.new('c'); c = bpy.data.objects.new('c', cd); S.collection.objects.link(c); S.camera = c; cd.type = 'ORTHO'; cd.ortho_scale = sx; c.location = G(loc); c.rotation_euler = rot; cd.clip_end = 100; return c
def shoot(S, name):
    S.render.filepath = W + '/' + name + '.exr'; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(S.render.filepath); a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], 4)[::-1, :, :3].copy(); np.save(W + '/' + name + '.npy', a); print(name, a.shape, 'макс', a.max(), 'сер', a.mean())
def mesh(S, V, F, mat, name='m', M=None, smooth=False):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in V], [], [tuple(map(int, f)) for f in F]); me.materials.append(mat); me.transform(GM if M is None else GM @ M)
    if smooth: me.shade_smooth()
    o = bpy.data.objects.new(name, me); S.collection.objects.link(o); return o

# ── складки завіси: глибина в точці (x, y) ──
def folds(X, Y):
    r = np.random.RandomState(11); e = [0]
    while e[-1] < 2 * CUR['x'] + 3: e.append(e[-1] + r.uniform(.62, 1.05))
    e = np.array(e); a = r.uniform(.75, 1.0, len(e)); sk = r.uniform(-.16, .16, len(e)); ph = r.uniform(0, 6.28, len(e)); low = 1 - np.clip(Y / 13, 0, 1); x = X + CUR['x'] + 1 + .035 * np.sin(Y * .35 + X * .3)
    k = np.clip(np.searchsorted(e, x) - 1, 0, len(e) - 2); t = (x - e[k]) / (e[k + 1] - e[k]); t = np.clip(t + sk[k] * t * (1 - t) * 1.6, 0, 1); w = .5 - .5 * np.cos(2 * np.pi * t)
    z = (.34 + .10 * low) * a[k] * (e[k + 1] - e[k]) * w ** 1.25          # м'які валки: вузька складка, широкий пологий жолоб
    z += .05 * np.sin(X * 2.1 + .5 * np.sin(Y * .5) + 2) + .035 * np.sin(X * 11.3 + ph[k] + Y * .25) * (.3 + low) * w + .16 * np.sin(X * .62 + 1) + .02 * np.sin(Y * 1.1 + X * 3)
    return z

if 'cur' in DO:
    S = start(192, 1536, 768, 5); nx, ny = 2200, 260; xs = np.linspace(-CUR['x'], CUR['x'], nx); ys = np.linspace(CUR['y0'], CUR['y1'], ny); X, Y = np.meshgrid(xs, ys); Z = folds(X, Y)
    V = np.stack([X, Y, Z], -1).reshape(-1, 3); i = np.arange((ny - 1) * nx).reshape(ny - 1, nx)[:, :-1].ravel(); F = np.stack([i, i + 1, i + nx + 1, i + nx], 1); m = pbr((.42, .42, .42), .95, sheen=.9)
    nt = m.node_tree; pr = next(q for q in nt.nodes if q.type == 'BSDF_PRINCIPLED'); no = nt.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 5; no.inputs['Detail'].default_value = 8; mp = nt.nodes.new('ShaderNodeMapping'); tc = nt.nodes.new('ShaderNodeTexCoord'); mp.inputs['Scale'].default_value = (5, 1, .9)
    nt.links.new(tc.outputs['Object'], mp.inputs[0]); nt.links.new(mp.outputs[0], no.inputs['Vector']); ra = nt.nodes.new('ShaderNodeMapRange'); ra.inputs['To Min'].default_value = .36; ra.inputs['To Max'].default_value = .50; nt.links.new(no.outputs[0], ra.inputs[0]); nt.links.new(ra.outputs[0], pr.inputs['Base Color'])
    bu = nt.nodes.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = .12; bu.inputs['Distance'].default_value = .02; nt.links.new(no.outputs[0], bu.inputs['Height']); nt.links.new(bu.outputs[0], pr.inputs['Normal'])
    mesh(S, V, F, m, smooth=True); mesh(S, [(-20, 0, -2), (20, 0, -2), (20, 0, 14), (-20, 0, 14)], [(0, 1, 2, 3)], pbr((.12, .07, .05), .5))
    sd = bpy.data.lights.new('s', 'SUN'); sd.energy = 2.4; sd.angle = math.radians(26); so = bpy.data.objects.new('s', sd); S.collection.objects.link(so); so.rotation_euler = Vector(G((.62, -.42, -.36))).to_track_quat('-Z', 'Y').to_euler()
    sd = bpy.data.lights.new('s', 'SUN'); sd.energy = .30; sd.angle = math.radians(60); so = bpy.data.objects.new('s', sd); S.collection.objects.link(so); so.rotation_euler = Vector(G((-.8, .1, -.55))).to_track_quat('-Z', 'Y').to_euler()
    ortho(S, (0, (CUR['y0'] + CUR['y1']) / 2, 30), (math.pi / 2, 0, 0), 2 * CUR['x']); S.render.resolution_y = round(1536 * (CUR['y1'] - CUR['y0']) / 2 / CUR['x']); shoot(S, 'cur')

SCENES = ['main', 'tower', 'dice', 'cards']; WARM = (1., .60, .24)
def furnish(S, K, sc, hide=True):
    """речі сцени — сірими, але зі своєю яскравістю: латунь, лак і дерево ловлять світло по-різному"""
    M = {0: pbr((.75, .48, .16), .35, .8), 1: pbr((.12, .012, .02), .4), 2: pbr((.16, .08, .04), .5), 3: pbr((.25, .10, .55), .5), 5: pbr(WARM, .5, 0, 120.), 6: pbr((.75, .66, .5), .6), 7: pbr((.02, .16, .09), .9), 13: pbr((.7, .62, .5), .5)}; dfl = pbr((.3, .22, .16), .6); obs = []
    def put(n, mt=None, T=None):
        V, F, mats = K[n]; rv = n + '#f' in K; fm = (mats[::3] if rv else mats[F[:, 0]]) if mats is not None else np.zeros(len(F), int)
        for u in np.unique(fm): q = mesh(S, V, F[fm == u], M.get(int(u), dfl), n, T); obs.append(q)
    T = Matrix.Translation; put('dais'); hy = 4.75
    if sc == 'main':
        w = T((0, hy, 0)); [put(n, T=w) for n in ('rim', 'hub', 'halo_' if 0 else 'brack')]; put('halo', T=T((0, hy, -1.45))); put('stand', T=T((0, .22, 0))); put('ped', T=T((4.95, .22, .9)))
        V = [(2.85 * math.cos(a), 2.85 * math.sin(a), .1) for a in np.linspace(0, 6.2832, 60)[:-1]]; F = [tuple(range(59))]; obs.append(mesh(S, V, F, pbr((.12, .2, .16), .5), 'face', w))
        [put('bulb', T=w @ Matrix.Rotation(math.radians(12 * k + 6), 4, 'Z') @ T((3.145, 0, .055))) for k in range(30)]; [put('bulb', T=T((0, hy, -1.45)) @ Matrix.Rotation(math.radians(9 * k + 4.5), 4, 'Z') @ T((5.3, 0, .03)) @ Matrix.Diagonal((1.5, 1.5, 1.5, 1))) for k in range(40)]
    if sc == 'tower': put('tbase', T=T((0, .22, 0))); [put('tfloor', T=T((0, .58 + 1.24 * k, 0))) for k in range(6)]; put('troof', T=T((0, .58 + 7.44, 0)))
    if sc == 'dice': [put(n, T=T((0, .22, 0))) for n in ('drum', 'hoop1', 'hoop2')]; put('skin', T=T((0, 1.70, 0)))
    if sc == 'cards': put('table', T=T((0, .22, .3))); put('rail', T=T((0, 1.98, 0)))
    if sc != 'main': pass
    for o in obs: o.visible_camera = not hide
    return obs
def house(S, sc):
    """м'яке світло сцени: софіт згори, заливне праворуч, підсвітка завіси знизу за помостом"""
    area(S, (0, 13.5, 3), (0, 0, .5), 9, 5, (1, .86, .68), 520, False); area(S, (13, 7, 9), (0, 3, 0), 3, 6, (.62, .66, 1), 150, False); area(S, (-13, 6, 9), (0, 3, 0), 3, 6, (1, .62, .42), 170, False)
    for x in (-6.4, 6.4): area(S, (x, .35, -3.4), (x * .75, 8, -5.2), 3.4, .3, (1, .72, .48), 75, False)
    area(S, (0, .4, -3.2), (0, 9, -5.4), 6, .3, (1, .72, .48), 70, False)
if 'light' in DO:
    K = load(KITF)
    for sc in SCENES:
        for part in ('w', 'f'):
            S = start(256, 256, 128, 5); white = pbr((.8, .8, .8), 1); furnish(S, K, sc); house(S, sc); white.node_tree.nodes; c = CUR
            wall = mesh(S, [(-c['x'], c['y0'], c['z']), (c['x'], c['y0'], c['z']), (c['x'], c['y1'], c['z']), (-c['x'], c['y1'], c['z'])], [(0, 1, 2, 3)], white if part == 'w' else pbr((.16, .05, .05), .9))
            fl = white if part == 'f' else pbr((.10, .05, .035), .5); mesh(S, [(-20, 0, -4.6), (20, 0, -4.6), (20, 0, 14), (-20, 0, 14)], [(3, 2, 1, 0)], fl); an = np.linspace(0, 6.2832, 97)[:-1]; mesh(S, [(6.52 * math.cos(a), .221, -6.52 * math.sin(a)) for a in an], [tuple(range(96))], fl)
            if part == 'w': ortho(S, (0, (c['y0'] + c['y1']) / 2, 40), (math.pi / 2, 0, 0), 2 * c['x']); S.render.resolution_y = round(256 * (c['y1'] - c['y0']) / 2 / c['x'])
            else: f = FLO; ortho(S, (0, 40, (f['z0'] + f['z1']) / 2), (0, 0, 0), 2 * f['x']); S.render.resolution_y = round(256 * (f['z1'] - f['z0']) / 2 / f['x'])
            shoot(S, 'l' + part + '_' + sc)
if 'env' in DO:
    K = load(KITF); S = start(256, 1024, 512, 6); random.seed(4); c = CUR
    red = pbr((.15, .055, .05), .9); mesh(S, [(-26, 0, -4.6), (26, 0, -4.6), (26, 16, -4.6), (-26, 16, -4.6)], [(0, 1, 2, 3)], red); mesh(S, [(-26, 0, -5), (26, 0, -5), (26, 0, 40), (-26, 0, 40)], [(3, 2, 1, 0)], pbr((.05, .026, .016), .3))
    mesh(S, [(6.52 * math.cos(a), .221, -6.52 * math.sin(a)) for a in np.linspace(0, 6.2832, 97)[:-1]], [tuple(range(96))], pbr((.16, .03, .04), .9)); dk = pbr((.035, .028, .03), .7)
    for q in ([(-26, 0, 40), (26, 0, 40), (26, 16, 40), (-26, 16, 40)], [(-26, 0, -5), (-26, 0, 40), (-26, 16, 40), (-26, 16, -5)], [(26, 0, -5), (26, 0, 40), (26, 16, 40), (26, 16, -5)], [(-26, 16, -5), (26, 16, -5), (26, 16, 40), (-26, 16, 40)]): mesh(S, q, [(0, 1, 2, 3)], dk)
    def glow(x0, x1, y0, y1, z0, z1, col, e): V = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]; mesh(S, V, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], pbr(col, 1, 0, e))
    glow(-5.5, 5.5, 14.5, 14.7, 3, 8.5, (1, .86, .66), 9); glow(-15, -14.6, 3, 11, 6, 9, (1, .70, .42), 7); glow(14.6, 15, 3, 11, 6, 8, (.62, .72, 1), 4.6)       # софіт і два бічні щити
    for k in range(9): x = -14 + 3.5 * k; glow(x - .22, x + .22, 11.6, 12.0, 17, 17.4, (1, .80, .54), 46)                                                 # ряд прожекторів на балконі
    for k in range(12): x = -22 + 4 * k; glow(x - .3, x + .3, 4.6, 5.5, 39, 39.4, (1, .62, .30), 8)                                                     # бра в глибині залу
    glow(-24, 24, 6.8, 7.1, 26, 26.4, (.9, .5, .25), 1.2)
    for r in range(5):
        for k in range(17): x = -20 + 2.5 * k + (r % 2) * 1.2 + random.uniform(-.2, .2); z = 14 + r * 2.7; V = [(x + .55 * math.cos(a), 1.5 + .5 * r + .75 * math.sin(a), z) for a in np.linspace(0, 6.2832, 15)[:-1]]; mesh(S, V, [tuple(range(14))], dk)      # спинки крісел
    area(S, (-7, 15, 17), (0, 4, 0), 1.2, 1.2, (1, .9, .76), 2600); area(S, (0, 13, 3), (0, 0, 0), 9, 5, (1, .86, .68), 500, False)
    cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); S.collection.objects.link(cam); S.camera = cam; cam.location = G((0, 4.4, 1.6)); cd.type = 'PANO'
    try: cd.panorama_type = 'EQUIRECTANGULAR'
    except Exception: cd.cycles.panorama_type = 'EQUIRECTANGULAR'
    cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)                         # середина кадру — +x гри, праворуч у кадрі — +z (до глядача)
    shoot(S, 'env')
