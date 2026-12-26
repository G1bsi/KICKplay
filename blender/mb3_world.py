# Шарики 3 — далекий світ під трасою: нічне місто («Неоновый каскад») і засніжені гори («Зима»). Рендер Cycles.
# E:\Blender\blender.exe -b --factory-startup --python blender/mb3_world.py -- <city|mount> <pano|top> <тека> <ширина> <проб>
import bpy, sys, math, os, time
import numpy as np
from mathutils import Vector
A = sys.argv[sys.argv.index('--') + 1:]; KIND, VIEW, DIR, RES, SPP = A[0], A[1], A[2], int(A[3]), int(A[4]); t0 = time.time(); R = np.random.default_rng(5)
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = SPP; cy.use_denoising = True; cy.max_bounces = 4; cy.sample_clamp_indirect = 4
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
    for dv in pr.devices: dv.use = dv.type == 'OPTIX'
    cy.device = 'GPU'
except Exception as e: print('GPU?', e)
CITY = KIND == 'city'; DUSK = KIND == 'dusk'; g = (-0.45, 0.78, 0.43) if CITY else (0.5, 0.42, -0.62) if DUSK else (-0.5, 0.56, 0.52); S = Vector((g[0], -g[2], g[1])).normalized()
l = bpy.data.lights.new('sun', 'SUN'); l.energy = 0.12 if CITY else 0.34 if DUSK else 4.2; l.color = (0.6, 0.72, 1) if CITY or DUSK else (1.0, 0.86, 0.68); l.angle = 0.02; lo = bpy.data.objects.new('sun', l); lo.rotation_euler = S.to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(lo)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); rp = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(tc.outputs['Generated'], sp.inputs[0]); nt.links.new(sp.outputs[2], rp.inputs[0]); nt.links.new(rp.outputs[0], bg.inputs[0]); cr = rp.color_ramp
stops = [(0, (0.12, 0.075, 0.13)), (0.05, (0.075, 0.055, 0.12)), (0.2, (0.022, 0.026, 0.075)), (0.6, (0.007, 0.01, 0.034)), (1, (0.004, 0.006, 0.02))] if CITY else [(0, (0.62, 0.36, 0.30)), (0.045, (0.44, 0.31, 0.38)), (0.13, (0.20, 0.23, 0.44)), (0.35, (0.062, 0.105, 0.28)), (1, (0.018, 0.04, 0.14))] if DUSK else [(0, (0.78, 0.85, 0.95)), (0.07, (0.56, 0.72, 0.94)), (0.28, (0.25, 0.46, 0.83)), (0.6, (0.10, 0.25, 0.60)), (1, (0.05, 0.14, 0.42))]
cr.elements[0].position = 0; cr.elements[0].color = (*stops[0][1], 1); cr.elements[1].position = 1; cr.elements[1].color = (*stops[-1][1], 1)
for p, c in stops[1:-1]: e = cr.elements.new(p); e.color = (*c, 1)
def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.node_tree.nodes.clear(); n = m.node_tree; o = n.nodes.new('ShaderNodeOutputMaterial'); return m, n, o
def mesh(name, V, F, mats, mi=None, attrs=None, smooth=False):
    me = bpy.data.meshes.new(name); me.vertices.add(len(V)); me.vertices.foreach_set('co', V.astype(np.float32).ravel()); me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.ravel().astype(np.int32)); me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, F.size, F.shape[1], dtype=np.int32))
    if mi is not None: me.polygons.foreach_set('material_index', mi.astype(np.int32))
    if smooth: me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    for m in mats: me.materials.append(m)
    me.update()
    for k, v in (attrs or {}).items(): a = me.attributes.new(k, 'FLOAT_COLOR', 'FACE'); a.data.foreach_set('color', v.astype(np.float32).ravel())
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); return ob
T = 700.0   # крок плитки: місто повторюється, тож край плитки сходиться сам
if CITY:
    # квартали 70×50 м, широкі проспекти через кожні п'ять; будинки — коробки з окремими вікнами-гранями
    BX, BY = 70.0, 50.0; nx, ny = int(T / BX), int(T / BY); V, F, C = [], [], []; dark = np.array([0, 0, 0, 1.0])
    def quad(p, col): b = len(V); V.extend(p); F.append([b, b + 1, b + 2, b + 3]); C.append(col)
    warm = np.array([1.0, 0.62, 0.30, 1]); cool = np.array([0.55, 0.75, 1.0, 1])
    for i in range(nx):
        for j in range(ny):
            x0, y0 = i * BX + (11 if i % 5 == 0 else 6), j * BY + (10 if j % 7 == 0 else 5.5); x1, y1 = (i + 1) * BX - 6, (j + 1) * BY - 5.5
            if R.random() < 0.07: continue   # сквер
            kx = R.integers(1, 4); cuts = np.linspace(x0, x1, kx + 1)
            for q in range(kx):
                a, b, c, d = cuts[q] + 1, cuts[q + 1] - 1, y0 + R.uniform(0, 5), y1 - R.uniform(0, 5); h = R.choice([12, 18, 26, 38, 60], p=[.3, .3, .22, .13, .05]) * R.uniform(.85, 1.2); z = -h * 0 
                quad([(a, c, h), (b, c, h), (b, d, h), (a, d, h)], dark)
                lit = R.uniform(.2, .62); tone = warm if R.random() < .68 else cool
                for (P, D, L) in (((a, c), (1, 0), b - a), ((b, c), (0, 1), d - c), ((b, d), (-1, 0), b - a), ((a, d), (0, -1), d - c)):
                    quad([(P[0], P[1], 0), (P[0] + D[0] * L, P[1] + D[1] * L, 0), (P[0] + D[0] * L, P[1] + D[1] * L, h), (P[0], P[1], h)], dark); nw, nh = int(L / 3.2), int(h / 3.4); ox, oy = D[1] * 0.06, -D[0] * 0.06
                    on = R.random((nw, nh)) < lit
                    for u, v in zip(*np.nonzero(on)): s = (u + .2) * L / nw; e = (u + .8) * L / nw; z0 = (v + .3) * h / nh; z1 = (v + .8) * h / nh; quad([(P[0] + D[0] * s + ox, P[1] + D[1] * s + oy, z0), (P[0] + D[0] * e + ox, P[1] + D[1] * e + oy, z0), (P[0] + D[0] * e + ox, P[1] + D[1] * e + oy, z1), (P[0] + D[0] * s + ox, P[1] + D[1] * s + oy, z1)], tone * R.uniform(.5, 1.6) * np.array([1, 1, 1, 0]) + np.array([0, 0, 0, 1]))
                if h > 45: quad([((a + b) / 2 - .8, (c + d) / 2 - .8, h + 1), ((a + b) / 2 + .8, (c + d) / 2 - .8, h + 1), ((a + b) / 2 + .8, (c + d) / 2 + .8, h + 1), ((a + b) / 2 - .8, (c + d) / 2 + .8, h + 1)], np.array([6, .25, .2, 1]))
    # ліхтарі вздовж вулиць і потік машин на проспектах
    def spot(x, y, r, col, z=6): quad([(x - r, y - r, z), (x + r, y - r, z), (x + r, y + r, z), (x - r, y + r, z)], col)
    for i in range(nx):
        big = i % 5 == 0
        for y in np.arange(0, T, 16): [spot(i * BX + s * (7 if big else 4.2), y, .55, np.array([5.5, 3.0, 1.15, 1])) for s in ((-1, 1) if big else (1,))]
        if big:
            for y in np.arange(0, T, 5.0):
                if R.random() < .6: spot(i * BX - 2.8, y + R.uniform(0, 4), .75, np.array([3.4, 3.1, 2.6, 1]), 1)
                if R.random() < .6: spot(i * BX + 2.8, y + R.uniform(0, 4), .7, np.array([3.2, .2, .12, 1]), 1)
    for j in range(ny):
        big = j % 7 == 0
        for x in np.arange(0, T, 16): [spot(x, j * BY + s * (6.5 if big else 4), .55, np.array([5.5, 3.0, 1.15, 1])) for s in ((-1, 1) if big else (1,))]
        if big:
            for x in np.arange(0, T, 5.0):
                if R.random() < .6: spot(x + R.uniform(0, 4), j * BY - 2.6, .75, np.array([3.4, 3.1, 2.6, 1]), 1)
                if R.random() < .6: spot(x + R.uniform(0, 4), j * BY + 2.6, .7, np.array([3.2, .2, .12, 1]), 1)
    m, n, o = nodes('city'); d = n.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (0.15, 0.155, 0.19, 1); e = n.nodes.new('ShaderNodeEmission'); at = n.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'E'; e.inputs[1].default_value = 2.2; n.links.new(at.outputs['Color'], e.inputs[0]); ad = n.nodes.new('ShaderNodeAddShader'); n.links.new(d.outputs[0], ad.inputs[0]); n.links.new(e.outputs[0], ad.inputs[1]); n.links.new(ad.outputs[0], o.inputs[0])
    ob = mesh('city', np.array(V), np.array(F), [m], attrs={'E': np.array(C)}); print('граней', len(F))
    N = 1 if VIEW == 'top' else 4
    for i in range(-N, N + 1):
        for j in range(-N, N + 1):
            if i or j: q = bpy.data.objects.new('c', ob.data); q.location = (i * T, j * T, 0); sc.collection.objects.link(q)
    bpy.ops.mesh.primitive_plane_add(size=30000, location=(0, 0, -.1)); gm, gn, go = nodes('ground'); gd = gn.nodes.new('ShaderNodeBsdfDiffuse'); gd.inputs[0].default_value = (0.13, 0.125, 0.13, 1); gn.links.new(gd.outputs[0], go.inputs[0]); bpy.context.object.data.materials.append(gm); camz = 125
else:
    # висоти: хребти з повторюваного шуму (плитка сходиться краями), сніг на пологому, скеля на крутому, ліс у долинах
    M = 1000; T = 1000.0
    fx = np.fft.fftfreq(M) * M; K_ = np.hypot(fx[None, :], fx[:, None])
    def per(f, seed):   # однаковий в усі боки шум зі смугою частот довкола f, край у край
        r = np.random.default_rng(seed); z = np.fft.ifft2(np.fft.fft2(r.normal(size=(M, M))) * np.exp(-((K_ - f) / (f * .45)) ** 2)).real; return z / z.std()
    ax = np.arange(M); wx = (per(3, 1) * 26 + per(9, 3) * 7); wy = (per(3, 2) * 26 + per(9, 4) * 7)
    def warp(z):
        x = ax[None, :] + wx; y = ax[:, None] + wy; i = np.floor(x).astype(int); j = np.floor(y).astype(int); u = x - i; v = y - j; g = lambda q, p: z[q % M, p % M]; return (g(j, i) * (1 - u) + g(j, i + 1) * u) * (1 - v) + (g(j + 1, i) * (1 - u) + g(j + 1, i + 1) * u) * v
    H = np.zeros((M, M)); amp, pw = 1.0, 1.0
    for k, f in enumerate((3, 6, 12, 25, 50, 100)): r_ = np.exp(-np.abs(per(f, 11 + k)) * 1.1); r_ = warp(r_) if k < 4 else r_; H += r_ * amp * pw; pw = np.clip(r_ * 1.7, .12, 1); amp *= .36
    H = (H - H.min()) / (H.max() - H.min()); H = H ** 1.5 * 120
    gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / 2; gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) / 2; st = np.hypot(gx, gy); n1 = per(14, 77) * .18 + .5 + per(45, 79) * .08; n2 = np.clip(per(110, 78) * .2 + .5, 0, 1)
    N = 1 if VIEW == 'top' else 4; X, Y = np.meshgrid(np.arange(M + 1), np.arange(M + 1)); Hx = np.pad(H, ((0, 1), (0, 1)), 'wrap'); V = np.stack([X, Y, Hx], 2).reshape(-1, 3); a = (np.arange(M)[:, None] * (M + 1) + np.arange(M)[None, :]).ravel(); F = np.stack([a, a + 1, a + M + 2, a + M + 1], 1)
    H0 = H; rock = np.clip((st - .95 + (n2 - .5) * .5) * 2.5, 0, 1)[..., None]; col = np.array([.80, .84, .90]) * (1 - rock) + np.array([.12, .125, .145]) * rock
    m, n, o = nodes('snow'); d = n.nodes.new('ShaderNodeBsdfDiffuse'); at = n.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'E'; n.links.new(at.outputs['Color'], d.inputs[0]); n.links.new(d.outputs[0], o.inputs[0])
    ob = mesh('mount', V, F, [m], attrs={'E': np.concatenate([col, np.ones((M, M, 1))], 2).reshape(-1, 4)}, smooth=True)
    # ліс: смереки (конуси) гуртами на пологих нижніх схилах
    want = np.clip((n1 - .5) * 6, 0, 1) * (st < .75) * (H < 62); k = R.choice(M * M, 26000, p=(want / want.sum()).ravel(), replace=False); ty, tx = np.divmod(k, M); th = R.uniform(5, 11, len(k)); NS = 6; ang = np.arange(NS) / NS * 2 * np.pi
    base = np.stack([tx + R.random(len(k)), ty + R.random(len(k)), H[ty, tx] - .5], 1); ring = base[:, None, :] + np.stack([np.cos(ang), np.sin(ang), 0 * ang], 1)[None] * (th * .24)[:, None, None]; tip = base + np.stack([0 * th, 0 * th, th], 1); TV = np.concatenate([ring, tip[:, None]], 1).reshape(-1, 3); b = np.arange(len(k)) * (NS + 1); TF = np.concatenate([np.stack([b + q, b + (q + 1) % NS, b + NS], 1) for q in range(NS)])
    m2, n_, o2 = nodes('tree'); d2 = n_.nodes.new('ShaderNodeBsdfDiffuse'); d2.inputs[0].default_value = (.035, .075, .065, 1); d3 = n_.nodes.new('ShaderNodeBsdfDiffuse'); d3.inputs[0].default_value = (.7, .75, .8, 1); mx = n_.nodes.new('ShaderNodeMixShader'); nz = n_.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = .5; gt = n_.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = .56; pg = n_.nodes.new('ShaderNodeNewGeometry'); n_.links.new(pg.outputs['Position'], nz.inputs['Vector']); n_.links.new(nz.outputs[0], gt.inputs[0]); n_.links.new(gt.outputs[0], mx.inputs[0]); n_.links.new(d2.outputs[0], mx.inputs[1]); n_.links.new(d3.outputs[0], mx.inputs[2]); n_.links.new(mx.outputs[0], o2.inputs[0]); tr = mesh('trees', TV, TF, [m2])
    for i in range(-N, N + 1):
        for j in range(-N, N + 1):
            for src in (ob, tr):
                if i or j: q = bpy.data.objects.new('m', src.data); q.location = (i * T, j * T, 0); sc.collection.objects.link(q)
    camz = 215 if DUSK else 230
c = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', c); sc.collection.objects.link(co); sc.camera = co; c.clip_end = 50000
if VIEW == 'top':
    c.type = 'ORTHO'; c.ortho_scale = T; co.location = (T / 2, T / 2, 900); sc.render.resolution_x = sc.render.resolution_y = RES
    if CITY:   # місто — навскіс (35° від прямовисного): видно вікна. Плитка сходиться, бо проєкція паралельна; висоту кадру тягнемо до повного кроку
        t = math.radians(35); d = Vector((0, -math.sin(t), math.cos(t))); co.location = Vector((T / 2, T / 2, 0)) + d * 900; co.rotation_euler = (t, 0, 0); sc.render.pixel_aspect_x = 1; sc.render.pixel_aspect_y = 1; sc.render.resolution_y = round(RES * math.cos(t))
else:
    c.type = 'PANO'
    try: c.panorama_type = 'EQUIRECTANGULAR'
    except Exception: c.cycles.panorama_type = 'EQUIRECTANGULAR'
    co.location = (T * .5, T * .5, camz); co.rotation_euler = (math.pi / 2, 0, -math.pi / 2); sc.render.resolution_x = RES; sc.render.resolution_y = RES // 2
sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'
nm = KIND + '_' + VIEW; sc.render.filepath = os.path.join(DIR, nm + '.exr'); bpy.ops.render.render(write_still=True); im = bpy.data.images.load(sc.render.filepath); a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], -1)[::-1, :, :3]; np.save(os.path.join(DIR, nm + '.npy'), a); print('MB3 WORLD', nm, a.shape, 'середнє', a.mean((0, 1)), 'межа', a.max(), round(time.time() - t0, 1), 'с')
