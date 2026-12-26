# Власна текстура підстриженої трави для гонки: клаптик 3×3 м зі ~170 тис. справжніх травинок, знятий згори (Cycles) → колір, нормаль, висота; шов замкнений.
# Запуск: blender -b --factory-startup --python blender/gp_grass.py -- <папка для проміжних файлів>   (далі tools/gp_ground_tex.py складає текстури)
import bpy, sys, math, os
import numpy as np
out = sys.argv[sys.argv.index('--') + 1]; S = 3.0; N = 170000; rng = np.random.default_rng(7)
sc = bpy.context.scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
def noise(p, f, seed):   # періодичний плавний шум (сума косинусів із цілими частотами) — щоб клаптик замикався
    r = np.random.default_rng(seed); v = np.zeros(len(p)); w = 0
    for _ in range(14):
        k = r.integers(-f, f + 1, 2); a = 1 / (1 + np.hypot(*k)); v += a * np.cos(2 * np.pi * (p @ k) / S + r.random() * 6.283); w += a * a
    return v / math.sqrt(w)
P = rng.random((N, 2)) * S; g = noise(P, 5, 1); g2 = noise(P, 17, 2)
L = (0.030 + 0.012 * rng.random(N)) * (1 + 0.16 * g); wd = 0.0021 + 0.0013 * rng.random(N); yaw = rng.random(N) * 6.283 + 0.0; lean = 0.25 + 0.75 * rng.random(N)
dry = np.clip(0.10 + 0.10 * g + 0.13 * g2 + 0.55 * (rng.random(N) ** 7), 0, 1)
c0 = np.stack([0.060 + 0.030 * rng.random(N), 0.135 + 0.060 * rng.random(N), 0.022 + 0.014 * rng.random(N)], 1); c1 = np.array([0.34, 0.29, 0.12]); C = c0 * (1 - dry[:, None]) + c1 * dry[:, None]
# травинка: 4 пари точок уздовж, вигин у бік yaw
T = np.array([0, .4, .75, 1.0]); V = []; 
dx, dy = np.cos(yaw), np.sin(yaw)
for t in T:
    h = L * (t - 0.36 * lean * t * t); r = L * lean * 0.85 * t * t; wv = wd * (1 - 0.86 * t); x = P[:, 0] + dx * r; y = P[:, 1] + dy * r
    V += [np.stack([x - dy * wv, y + dx * wv, h], 1), np.stack([x + dy * wv, y - dx * wv, h], 1)]
V = np.stack(V, 1); Cv = np.repeat(C[:, None], 8, 1) * (0.42 + 0.75 * np.repeat(T, 2))[None, :, None]
F0 = np.array([[0, 1, 3, 2], [2, 3, 5, 4], [4, 5, 7, 6]])
# дублі по краях — безшовність
A, B = [V], [Cv]
for ox in (-S, 0, S):
    for oy in (-S, 0, S):
        if ox or oy: 
            m = ((P[:, 0] + ox > -0.08) & (P[:, 0] + ox < S + 0.08) & (P[:, 1] + oy > -0.08) & (P[:, 1] + oy < S + 0.08)); A.append(V[m] + np.array([ox, oy, 0])); B.append(Cv[m])
V = np.concatenate(A); Cv = np.concatenate(B); n = len(V); F = (F0[None] + np.arange(n)[:, None, None] * 8).reshape(-1, 4)
me = bpy.data.meshes.new('g'); me.vertices.add(n * 8); me.vertices.foreach_set('co', V.reshape(-1).astype(np.float32)); me.loops.add(len(F) * 4); me.loops.foreach_set('vertex_index', F.reshape(-1).astype(np.int32)); me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(len(F), dtype=np.int32) * 4)
me.update(calc_edges=True); ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.concatenate([Cv.reshape(-1, 3), np.ones((n * 8, 1))], 1).reshape(-1).astype(np.float32))
ob = bpy.data.objects.new('g', me); sc.collection.objects.link(ob)
bpy.ops.mesh.primitive_plane_add(size=S * 1.2, location=(S / 2, S / 2, 0)); soil = bpy.context.object
def mat(name, col=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Roughness'].default_value = 0.9
    if col: b.inputs['Base Color'].default_value = (*col, 1)
    else: a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'; nt.links.new(a.outputs[0], b.inputs['Base Color'])
    return m
ob.data.materials.append(mat('blade')); soil.data.materials.clear(); soil.data.materials.append(mat('soil', (0.035, 0.032, 0.018)))
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = S; co = bpy.data.objects.new('c', cam); co.location = (S / 2, S / 2, 2); sc.collection.objects.link(co); sc.camera = co
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; next(x for x in w.node_tree.nodes if x.type == 'BACKGROUND').inputs[0].default_value = (1, 1, 1, 1)
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices(); [setattr(d, 'use', d.type == 'OPTIX') for d in pr.devices]; sc.cycles.device = 'GPU'
except Exception as e: print('CPU', e)
sc.render.resolution_x = sc.render.resolution_y = 2048; sc.view_settings.view_transform = 'Raw' if 'Raw' in [q.identifier for q in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Standard'
im = sc.render.image_settings; im.file_format = 'OPEN_EXR'; im.color_depth = '16'; import OpenImageIO as oiio
def shot(name, smp):   # рендер → масив 2048×2048×3
    sc.cycles.samples = smp; f = os.path.join(out, 'g_' + name + '.exr'); sc.render.filepath = f; bpy.ops.render.render(write_still=True); q = oiio.ImageInput.open(f); a = np.asarray(q.read_image(0, 0, 0, 3, 'float')).reshape(2048, 2048, 3); q.close(); os.remove(f); return a.astype(np.float16)
R = {'lit': shot('lit', 48)}
def emit(kind):         # усі матеріали → світіння потрібною величиною
    for m in bpy.data.materials:
        nt = m.node_tree; e = nt.nodes.new('ShaderNodeEmission'); o = next(x for x in nt.nodes if x.type == 'OUTPUT_MATERIAL'); nt.links.new(e.outputs[0], o.inputs['Surface'])
        if kind == 'color':
            a = next((x for x in nt.nodes if x.type == 'VERTEX_COLOR'), None)
            if a: nt.links.new(a.outputs[0], e.inputs['Color'])
            else: e.inputs['Color'].default_value = (0.035, 0.032, 0.018, 1)
        else:
            g = nt.nodes.new('ShaderNodeNewGeometry'); v = nt.nodes.new('ShaderNodeVectorMath'); v.operation = 'MULTIPLY_ADD'; nt.links.new(g.outputs['Normal' if kind == 'normal' else 'Position'], v.inputs[0])
            v.inputs[1].default_value = (.5, .5, .5) if kind == 'normal' else (0, 0, 20); v.inputs[2].default_value = (.5, .5, .5) if kind == 'normal' else (0, 0, 0); nt.links.new(v.outputs[0], e.inputs['Color'])
for k in ('color', 'normal', 'pos'): emit(k); R[k] = shot(k, 24)
np.savez(os.path.join(out, 'grass.npz'), **R); print('ГОТОВО', len(F))
