# Шарики 3 — запікання світла на сітку карти (сонце, небо, відбите світло, неон) у картинку світла.
# Спершу: node tools/mb3_dump.mjs <карта> <тека>. Запуск:
#   E:\Blender\blender.exe -b --factory-startup --python blender/mb3_bake.py -- <карта> <тека> [проб]
# Пише <тека>/<карта>_light.npy (H×W×3, лінійне світло «для білого») — далі tools/mb3_light.py робить webp.
import bpy, sys, json, os, math, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
A = sys.argv[sys.argv.index('--') + 1:]; ID, DIR = A[0], A[1]; SPP = int(A[2]) if len(A) > 2 else 256
# колір матеріалів (для відбитого світла), світло теми
LOOK = {
    'towers': dict(sun=((0.42, 0.72, 0.55), 4.6, (1.0, 0.86, 0.68), 2.2), sky=((0.30, 0.47, 0.85), (0.80, 0.86, 0.96), 1.05), floor=(-10, (0.86, 0.88, 0.93)),
                   col=dict(out=(0.03, 0.09, 0.32), rib=(0.6, 0.42, 0.16), metal=(0.7, 0.5, 0.2), dome=(0.04, 0.12, 0.4), **{'in': (0.62, 0.6, 0.56)}, glow=(0.9, 0.7, 0.2))),
}
from importlib import import_module
try: LOOK.update(import_module('mb3_looks').LOOK)
except ImportError: pass
L = LOOK[ID]; t0 = time.time()
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
H = json.load(open(os.path.join(DIR, ID + '.json'))); raw = np.fromfile(os.path.join(DIR, ID + '.bin'), np.uint8)
f4 = lambda r: raw[r[0]:r[0] + r[1] * 4].view(np.float32); u4 = lambda r: raw[r[0]:r[0] + r[1] * 4].view(np.uint32)
skip = {'glass', 'glip'} | set(L.get('skip', []))
img = bpy.data.images.new('light', H['w'], H['h'], alpha=False, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
def mat(name, col, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    d = nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (*col, 1); out = nt.nodes.new('ShaderNodeOutputMaterial'); sh = d.outputs[0]
    if emit:
        e = nt.nodes.new('ShaderNodeEmission'); at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'E'; nt.links.new(at.outputs['Color'], e.inputs[0]); e.inputs[1].default_value = emit[1]; ad = nt.nodes.new('ShaderNodeAddShader'); nt.links.new(d.outputs[0], ad.inputs[0]); nt.links.new(e.outputs[0], ad.inputs[1]); sh = ad.outputs[0]
    nt.links.new(sh, out.inputs[0]); t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; nt.nodes.active = t; return m
P, N, U, I, MI, E, mats = [], [], [], [], [], [], []; base = 0
for p in H['parts']:
    if p['mat'] in skip and p['mat'] not in L.get('emit', {}): continue
    a = f4(p['P']).reshape(-1, 3); n = f4(p['N']).reshape(-1, 3); u = f4(p['L']).reshape(-1, 2); i = u4(p['I']).reshape(-1, 3)
    mats.append(mat(p['mat'], L['col'].get(p['mat'], (0.7, 0.7, 0.7)), L.get('emit', {}).get(p['mat'])))
    P.append(np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1)); N.append(np.stack([n[:, 0], -n[:, 2], n[:, 1]], 1)); U.append(u); I.append(i + base); MI.append(np.full(len(i), len(mats) - 1, np.int32)); em = L.get('emit', {}).get(p['mat']); E.append(em[0](P[-1], f4(p['A']).reshape(-1, 4)) if em else np.zeros((len(a), 3))); base += len(a)
P = np.concatenate(P); N = np.concatenate(N); U = np.concatenate(U); I = np.concatenate(I); MI = np.concatenate(MI)
me = bpy.data.meshes.new('trk'); me.vertices.add(len(P)); me.vertices.foreach_set('co', P.ravel()); me.loops.add(I.size); me.loops.foreach_set('vertex_index', I.ravel().astype(np.int32)); me.polygons.add(len(I)); me.polygons.foreach_set('loop_start', np.arange(0, I.size, 3, dtype=np.int32)); me.polygons.foreach_set('material_index', MI); me.polygons.foreach_set('use_smooth', np.ones(len(I), bool))
for m in mats: me.materials.append(m)
uv = me.uv_layers.new(name='L'); uv.data.foreach_set('uv', U[I.ravel()].ravel()); me.update(); me.normals_split_custom_set(N[I.ravel()].tolist())
ea = me.attributes.new('E', 'FLOAT_COLOR', 'POINT'); ea.data.foreach_set('color', np.concatenate([np.concatenate(E), np.ones((len(P), 1))], 1).astype(np.float32).ravel())
ob = bpy.data.objects.new('trk', me); sc = bpy.context.scene; sc.collection.objects.link(ob)
# сонце, небо, хмари знизу (відбивають світло на оболонку)
d, power, col, ang = L['sun']; v = Vector((d[0], -d[2], d[1])).normalized()
if power > 0:
    s = bpy.data.lights.new('sun', 'SUN'); s.energy = power; s.color = col; s.angle = math.radians(ang); so = bpy.data.objects.new('sun', s); so.rotation_euler = v.to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(so)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); rp = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(tc.outputs['Generated'], sp.inputs[0]); nt.links.new(sp.outputs[2], rp.inputs[0]); nt.links.new(rp.outputs[0], bg.inputs[0])
rp.color_ramp.elements[0].position = 0.0; rp.color_ramp.elements[0].color = (*L['sky'][1], 1); rp.color_ramp.elements[1].position = 0.7; rp.color_ramp.elements[1].color = (*L['sky'][0], 1); bg.inputs[1].default_value = L['sky'][2]
if L.get('floor'):
    c = P.mean(0); bpy.ops.mesh.primitive_plane_add(size=5000, location=(c[0], c[1], P[:, 2].min() + L['floor'][0])); fl = bpy.context.object; fl.data.materials.append(mat('floor', L['floor'][1]))
for f in L.get('lamps', []): pass
sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = SPP; cy.max_bounces = 5; cy.diffuse_bounces = 5; cy.use_adaptive_sampling = False; cy.sample_clamp_indirect = 8
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
    for dv in pr.devices: dv.use = dv.type == 'OPTIX'
    cy.device = 'GPU'
except Exception as e: print('GPU?', e)
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
for o in sc.objects:
    if o != ob: o.select_set(False)
b = sc.render.bake; b.margin = 3; b.use_clear = True; b.use_pass_direct = True; b.use_pass_indirect = True; b.use_pass_color = False
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=3, use_clear=True)
px = np.empty(H['w'] * H['h'] * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(H['h'], H['w'], 4)[:, :, :3]
np.save(os.path.join(DIR, ID + '_light.npy'), px); print('MB3 BAKE', ID, px.shape, 'max', px.max(), 'mean', px.mean(), 'p99', np.percentile(px, 99), 'с', round(time.time() - t0, 1))
