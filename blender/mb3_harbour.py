# Шарики 3 — далекий світ траси «Порт»: вечірня гавань (вода, причали з контейнерами, судна). Рендер Cycles.
# E:\Blender\blender.exe -b --factory-startup --python blender/mb3_harbour.py -- <pano|top> <тека> <ширина> <проб>
import bpy, sys, math, os
import numpy as np
from mathutils import Vector
A = sys.argv[sys.argv.index('--') + 1:]; VIEW, DIR, RES, SPP = A[0], A[1], int(A[2]), int(A[3]); R = np.random.default_rng(8); T = 600.0
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = SPP; cy.use_denoising = True; cy.max_bounces = 4; cy.sample_clamp_indirect = 4
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
    for d in pr.devices: d.use = d.type == 'OPTIX'
    cy.device = 'GPU'
except Exception as e: print('GPU?', e)
g = (-0.62, 0.42, -0.38); S = Vector((g[0], -g[2], g[1])).normalized()
l = bpy.data.lights.new('sun', 'SUN'); l.energy = 4.0; l.color = (1.0, .62, .34); l.angle = .02; o = bpy.data.objects.new('sun', l); o.rotation_euler = S.to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(o)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; n = w.node_tree; bg = next(q for q in n.nodes if q.type == 'BACKGROUND')
tc = n.nodes.new('ShaderNodeTexCoord'); sp = n.nodes.new('ShaderNodeSeparateXYZ'); rp = n.nodes.new('ShaderNodeValToRGB'); n.links.new(tc.outputs['Generated'], sp.inputs[0]); n.links.new(sp.outputs[2], rp.inputs[0])
cr = rp.color_ramp; st = [(0, (1.0, .56, .30)), (.05, (.95, .50, .33)), (.16, (.56, .37, .42)), (.38, (.20, .24, .42)), (1, (.07, .12, .28))]
cr.elements[0].position = 0; cr.elements[0].color = (*st[0][1], 1); cr.elements[1].position = 1; cr.elements[1].color = (*st[-1][1], 1)
for p, c in st[1:-1]: e = cr.elements.new(p); e.color = (*c, 1)
# тонкі високі хмарки, підсвічені знизу
ns = n.nodes.new('ShaderNodeTexNoise'); mp = n.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (2.2, 2.2, 15); n.links.new(tc.outputs['Generated'], mp.inputs[0]); n.links.new(mp.outputs[0], ns.inputs['Vector']); ns.inputs['Detail'].default_value = 7
rr = n.nodes.new('ShaderNodeValToRGB'); rr.color_ramp.elements[0].position = .5; rr.color_ramp.elements[1].position = .74; n.links.new(ns.outputs[0], rr.inputs[0])
mx = n.nodes.new('ShaderNodeMixRGB'); mx.inputs[2].default_value = (1.0, .60, .42, 1); n.links.new(rp.outputs[0], mx.inputs[1]); ml = n.nodes.new('ShaderNodeMath'); ml.operation = 'MULTIPLY'; ml.inputs[1].default_value = .6; n.links.new(rr.outputs[0], ml.inputs[0]); n.links.new(ml.outputs[0], mx.inputs[0]); n.links.new(mx.outputs[0], bg.inputs[0])
def mat(name, col, rough=.6, metal=0, attr=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = next(q for q in m.node_tree.nodes if q.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if attr: at = m.node_tree.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'E'; m.node_tree.links.new(at.outputs['Color'], b.inputs['Base Color'])
    return m
def mesh(name, V, F, m, col=None, smooth=False):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], [tuple(int(i) for i in f) for f in F]); me.materials.append(m)
    if smooth: me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    if col is not None: a = me.attributes.new('E', 'FLOAT_COLOR', 'FACE'); a.data.foreach_set('color', np.array(col, np.float32).ravel())
    me.update(); ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); return ob
# вода: повторювані хвилі (сходяться край у край)
M = 400; fx = np.fft.fftfreq(M) * M; KX, KY = np.meshgrid(fx, fx); K = np.hypot(KX, KY); H = np.zeros((M, M))
for f, a, s in ((14, .5, 1), (32, .28, 2), (75, .13, 3)):
    z = np.fft.ifft2(np.fft.fft2(np.random.default_rng(s).normal(size=(M, M))) * np.exp(-((K - f) / (f * .35)) ** 2) * (.35 + .65 * np.abs(KX * .8 + KY * .6) / np.maximum(K, 1))).real; H += z / z.std() * a
gx, gy = np.meshgrid(np.arange(M + 1), np.arange(M + 1)); V = np.stack([gx * T / M, gy * T / M, np.pad(H, ((0, 1), (0, 1)), 'wrap')], 2).reshape(-1, 3); a = (np.arange(M)[:, None] * (M + 1) + np.arange(M)[None, :]).ravel()
sea = mesh('sea', V, np.stack([a, a + 1, a + M + 2, a + M + 1], 1), mat('sea', (.012, .062, .085), .16), smooth=True)
VV, FF, CC = [], [], []
def box(x, y, z, hx, hy, hz, c, rot=0.0):
    b = len(VV); q, s = math.cos(rot), math.sin(rot)
    for dz in (-1, 1):
        for dx, dy in ((-1, -1), (1, -1), (1, 1), (-1, 1)): VV.append((x + (dx * hx * q - dy * hy * s), y + (dx * hx * s + dy * hy * q), z + dz * hz))
    for f in ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)): FF.append([b + i for i in f]); CC.append((*[v * R.uniform(.9, 1.1) for v in c], 1))
PAL = [(.62, .16, .05), (.05, .17, .30), (.45, .06, .05), (.10, .27, .25), (.55, .53, .48), (.62, .38, .07), (.16, .18, .2)]
def stacks(x0, x1, y0, y1, z):   # контейнери рядами: 12 × 2,4 × 2,6 м, з проїздами
    y = y0
    while y < y1 - 3:
        x = x0
        while x < x1 - 12:
            if R.random() < .8:
                c = PAL[R.integers(len(PAL))]
                for q in range(R.integers(1, 5)): box(x + 6, y + 1.2, z + 1.3 + q * 2.62, 6, 1.2, 1.3, c if R.random() < .5 else PAL[R.integers(len(PAL))])
            x += 13 if R.random() < .85 else 22
        y += 2.6 if R.random() < .72 else 8
def crane(x, y, z):
    c = (.75, .24, .03)
    for dx in (-7, 7):
        for dy in (-8, 8): box(x + dx, y + dy, z + 17, .7, .7, 17, c)
    box(x, y - 8, z + 34, 7.7, .8, 1, c); box(x, y + 8, z + 34, 7.7, .8, 1, c); box(x, y + 14, z + 36, 2, 40, 1.1, c); box(x, y - 6, z + 39, 3, 5, 2.4, (.6, .58, .52))
CN = (.30, .285, .27)
for (x0, x1, y0, y1) in ((40, 330, 60, 150), (390, 560, 230, 330), (90, 300, 400, 470)):   # причали
    box((x0 + x1) / 2, (y0 + y1) / 2, 0, (x1 - x0) / 2, (y1 - y0) / 2, 3.2, CN); stacks(x0 + 10, x1 - 8, y0 + 8, y1 - 26, 3.2)
    for x in np.arange(x0 + 40, x1 - 20, 90): crane(x, y1 - 12, 3.2)
def ship(x, y, L, W, rot, c):
    q, s = math.cos(rot), math.sin(rot); P = lambda u, v: (x + u * q - v * s, y + u * s + v * q); out = [(-L / 2, -W / 2), (L * .36, -W / 2), (L / 2, 0), (L * .36, W / 2), (-L / 2, W / 2)]; b = len(VV)
    for z in (-1, 9): VV.extend([(*P(u, v), z) for u, v in out])
    FF.append([b + 5 + i for i in range(5)]); CC.append((.34, .12, .07, 1))
    for i in range(5): FF.append([b + i, b + (i + 1) % 5, b + 5 + (i + 1) % 5, b + 5 + i]); CC.append((*c, 1))
    px, py = P(-L * .4, 0); box(px, py, 17, 5, W * .42, 8, (.72, .7, .65), rot)
    for u in np.arange(-L * .3, L * .32, 13):
        for v in np.arange(-W / 2 + 2, W / 2 - 1, 2.6):
            for z in range(R.integers(0, 4)): a_, b_ = P(u + 6, v); box(a_, b_, 10.4 + z * 2.62, 6, 1.2, 1.3, PAL[R.integers(len(PAL))], rot)
ship(200, 172, 190, 27, 0, (.05, .10, .16)); ship(475, 356, 130, 20, 0, (.35, .06, .05)); ship(470, 110, 150, 22, 1.05, (.06, .12, .1)); ship(190, 300, 60, 10, .5, (.5, .48, .42)); ship(400, 520, 80, 12, 2.4, (.05, .1, .2))
pb = mat('things', (1, 1, 1), .6, attr=True); th = mesh('things', VV, FF, pb, CC); print('граней', len(FF))
N = 1 if VIEW == 'top' else 5
for i in range(-N, N + 1):
    for j in range(-N, N + 1):
        if i or j:
            for s in (sea, th): q = bpy.data.objects.new('c', s.data); q.location = (i * T, j * T, 0); sc.collection.objects.link(q)
c = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', c); sc.collection.objects.link(co); sc.camera = co; c.clip_end = 50000
if VIEW == 'top': c.type = 'ORTHO'; c.ortho_scale = T; co.location = (T / 2, T / 2, 900); sc.render.resolution_x = sc.render.resolution_y = RES
else:
    c.type = 'PANO'
    try: c.panorama_type = 'EQUIRECTANGULAR'
    except Exception: c.cycles.panorama_type = 'EQUIRECTANGULAR'
    co.location = (T * .62, T * .32, 150); co.rotation_euler = (math.pi / 2, 0, -math.pi / 2); sc.render.resolution_x = RES; sc.render.resolution_y = RES // 2
sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'
nm = 'harbour_' + VIEW; sc.render.filepath = os.path.join(DIR, nm + '.exr'); bpy.ops.render.render(write_still=True); im = bpy.data.images.load(sc.render.filepath); a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a)
np.save(os.path.join(DIR, nm + '.npy'), a.reshape(im.size[1], im.size[0], -1)[::-1, :, :3]); print('MB3', nm)
