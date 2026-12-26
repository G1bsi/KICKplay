# Шарики 3 — небо для карти «Спиральные башни»: панорама (рівнокутна) і плитка хмар згори. Об'ємні хмари Cycles.
# E:\Blender\blender.exe -b --factory-startup --python blender/mb3_clouds.py -- <pano|top> <тека> <ширина> <проб>
import bpy, sys, math, os, time
from mathutils import Vector
A = sys.argv[sys.argv.index('--') + 1:]; KIND, DIR, RES, SPP = A[0], A[1], int(A[2]), int(A[3]); t0 = time.time()
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = SPP; cy.use_denoising = True; cy.max_bounces = 18; cy.volume_bounces = 14; cy.diffuse_bounces = 1
for k, v in (('volume_step_rate', 1.0), ('volume_max_steps', 256), ('volume_preview_step_rate', 1.0), ('volume_biased', True)):
    try: setattr(cy, k, v)
    except Exception as e: print('нема', k)
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
    for dv in pr.devices: dv.use = dv.type == 'OPTIX'
    cy.device = 'GPU'
except Exception as e: print('GPU?', e)
S = Vector((0.42, -0.55, 0.72)).normalized() if KIND == 'top' else Vector((0.42, -0.55, 0.42)).normalized()   # те саме сонце, що й у mb3_bake.py (для панорами трохи нижче — м'якші тіні на хмарах)
l = bpy.data.lights.new('sun', 'SUN'); l.energy = 9.0; l.color = (1.0, 0.87, 0.7); l.angle = math.radians(0.6); lo = bpy.data.objects.new('sun', l); lo.rotation_euler = S.to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(lo)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); rp = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(tc.outputs['Generated'], sp.inputs[0]); nt.links.new(sp.outputs[2], rp.inputs[0]); nt.links.new(rp.outputs[0], bg.inputs[0])
cr = rp.color_ramp; cr.elements[0].position = 0.0; cr.elements[0].color = (0.62, 0.76, 0.95, 1); cr.elements[1].position = 1.0; cr.elements[1].color = (0.05, 0.14, 0.42, 1)
for p, c in ((0.06, (0.50, 0.68, 0.93, 1)), (0.25, (0.23, 0.43, 0.82, 1)), (0.55, (0.10, 0.24, 0.60, 1))): e = cr.elements.new(p); e.color = c
bg.inputs[1].default_value = 1.0
# море далеко внизу
def mat(name): m = bpy.data.materials.new(name); m.use_nodes = True; m.node_tree.nodes.clear(); return m, m.node_tree

bpy.ops.mesh.primitive_plane_add(size=40000, location=(0, 0, -260)); m, n = mat('sea'); d = n.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (0.035, 0.12, 0.27, 1); o = n.nodes.new('ShaderNodeOutputMaterial'); n.links.new(d.outputs[0], o.inputs[0]); bpy.context.object.data.materials.append(m)
def cloud(size, z0, hgt_, covs, cov0, puffs, fines, dens, rmin=0, off=(37, 11, 0)):
    """шар об'ємних хмар: size — ширина, z0 — низ, hgt_ — товщина, covs — розмір купчастих скупчень, cov0 — поріг (менше — хмарніше), rmin — порожнє коло посередині"""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, z0 + hgt_ / 2)); box = bpy.context.object; box.scale = (size, size, hgt_)
    m, n = mat('cloud'); N = n.nodes; K = n.links; out = N.new('ShaderNodeOutputMaterial'); pv = N.new('ShaderNodeVolumePrincipled'); K.new(pv.outputs[0], out.inputs['Volume']); pv.inputs['Color'].default_value = (0.99, 0.99, 0.99, 1); pv.inputs['Anisotropy'].default_value = 0.35
    geo = N.new('ShaderNodeNewGeometry'); pos = geo.outputs['Position']; sx = N.new('ShaderNodeSeparateXYZ'); K.new(pos, sx.inputs[0])
    def math_(op, a, b=None, clamp=False):
        q = N.new('ShaderNodeMath'); q.operation = op; q.use_clamp = clamp
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): q.inputs[i].default_value = v
            else: K.new(v, q.inputs[i])
        return q.outputs[0]
    def noise(scale, det, rough, off, zs=1.0):
        mp = N.new('ShaderNodeMapping'); K.new(pos, mp.inputs[0]); mp.inputs['Location'].default_value = off; mp.inputs['Scale'].default_value = (1, 1, zs); q = N.new('ShaderNodeTexNoise'); K.new(mp.outputs[0], q.inputs['Vector']); q.inputs['Scale'].default_value = scale; q.inputs['Detail'].default_value = det; q.inputs['Roughness'].default_value = rough; return q.outputs[0]
    q = N.new('ShaderNodeTexVoronoi'); K.new(pos, q.inputs['Vector']); q.feature = 'SMOOTH_F1'; q.inputs['Scale'].default_value = 1 / puffs; q.inputs['Smoothness'].default_value = 0.35; q.inputs['Detail'].default_value = 2.0; q.inputs['Roughness'].default_value = 0.45
    z = math_('DIVIDE', math_('SUBTRACT', sx.outputs[2], z0), hgt_); cov = noise(1 / covs, 3, 0.5, off, 0.0); h = math_('MULTIPLY', math_('SUBTRACT', cov, cov0), 3.4, clamp=True)
    if rmin: r = math_('SQRT', math_('ADD', math_('MULTIPLY', sx.outputs[0], sx.outputs[0]), math_('MULTIPLY', sx.outputs[1], sx.outputs[1]))); h = math_('MULTIPLY', h, math_('DIVIDE', math_('SUBTRACT', r, rmin), rmin * 0.6, clamp=True))
    puff = math_('SUBTRACT', 0.45, q.outputs['Distance']); fine = math_('SUBTRACT', noise(1 / fines, 7, 0.62, (1, 2, 3)), 0.5)
    top_ = math_('ADD', math_('MULTIPLY', h, 0.62), math_('ADD', math_('MULTIPLY', puff, 0.55), math_('MULTIPLY', fine, 0.42)))
    den = math_('MULTIPLY', math_('SUBTRACT', top_, z), 6.0, clamp=True); den = math_('MULTIPLY', den, math_('MULTIPLY', math_('SUBTRACT', z, 0.02), 9.0, clamp=True)); den = math_('MULTIPLY', den, math_('MULTIPLY', h, 6.0, clamp=True))
    K.new(math_('MULTIPLY', den, dens), pv.inputs['Density']); box.data.materials.append(m)
if KIND == 'top': cloud(1400, -75, 150, 260, 0.35, 58, 24, 0.3)
else: cloud(9000, -75, 150, 520, 0.40, 70, 30, 0.25); cloud(15000, -75, 1500, 1700, 0.40, 380, 150, 0.09, 2300, (9, 4, 0))
c = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', c); sc.collection.objects.link(co); sc.camera = co; c.clip_end = 50000
if KIND == 'top':
    c.type = 'ORTHO'; c.ortho_scale = 1000; co.location = (0, 0, 600); sc.render.resolution_x = sc.render.resolution_y = RES
else:
    c.type = 'PANO'
    try: c.panorama_type = 'EQUIRECTANGULAR'
    except Exception: c.cycles.panorama_type = 'EQUIRECTANGULAR'
    co.location = (0, 0, 170); co.rotation_euler = (math.pi / 2, 0, -math.pi / 2); sc.render.resolution_x = RES; sc.render.resolution_y = RES // 2   # центр панорами — напрям +X гри
sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'
sc.render.filepath = os.path.join(DIR, 'cloud_' + KIND + '.exr'); bpy.ops.render.render(write_still=True); print('MB3 CLOUDS', KIND, round(time.time() - t0, 1), 'с')
im = bpy.data.images.load(sc.render.filepath); import numpy as np; a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], -1)[::-1, :, :3]; np.save(os.path.join(DIR, 'cloud_' + KIND + '.npy'), a); print(a.shape, a.mean((0, 1)), a.max())
