"""blender/plinko2_board.py — запікає дошку «Плинко»: шпон, сталева рама, тіні кілочків, перегородок і табличок (Cycles, вигляд просто спереду).
     E:/Blender/blender.exe --background --threads 6 --python blender/plinko2_board.py -- <тека роботи> [board|back] [семплів] [частка розміру]
   Осі — як у грі (stage.js): x праворуч, y вгору, z до глядача; числа MAP/FRAME/TAG/LAMP мають збігатися зі stage.js.
   Кілочки, перегородки, рейка й таблички малює гра, тому тут вони невидимі для камери, але кидають тіні. Вихід — лінійні <що>.npy; у webp їх пакує plinko2_pack.py."""
import bpy, sys, math, os, random, numpy as np
A = sys.argv[sys.argv.index('--') + 1:]; W = A[0]; WHAT = A[1] if len(A) > 1 else 'board'; SPP = int(A[2]) if len(A) > 2 else 160; K = float(A[3]) if len(A) > 3 else 1
MAP = (-9.6, 9.6, -2.8, 26.35); BACK = (-30, 30, -5.6, 28.15); F = dict(l=-9.3, r=9.3, b=-2.5, t=26.05); LAMP = (0, 38, 30); LAMP_R = 6
X0, X1, SW = -8.5, 8.5, 17 / 16; TAGW, TAGH, TAGY, TAGZ, TAGR = .84, 1.36, -1.25, 1.02, .15
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; C = S.cycles
try:
    P = bpy.context.preferences.addons['cycles'].preferences; P.compute_device_type = 'OPTIX'; P.get_devices(); [setattr(d, 'use', d.type == 'OPTIX') for d in P.devices]; C.device = 'GPU'
except Exception as e: print('GPU:', e)
C.samples = SPP; C.use_adaptive_sampling = True; C.adaptive_threshold = .01; C.use_denoising = True; C.max_bounces = 6; C.sample_clamp_indirect = 4; S.render.film_transparent = False; S.view_settings.view_transform = 'Standard'

def mat(name, col, rough=.5, metal=0., **k):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
    n.inputs['Base Color'].default_value = (*col, 1); n.inputs['Roughness'].default_value = rough; n.inputs['Metallic'].default_value = metal
    for a, v in k.items(): n.inputs[a.replace('_', ' ')].default_value = v
    return m, n, m.node_tree
def steel(name, col, rough, scale=(2, 60, 2), dirt=.5, bump=.02):     # вороно́вана шліфована сталь: подряпини вздовж, плями, затерті місця
    m, n, t = mat(name, col, rough, 1.); g = t.nodes; L = t.links; co = g.new('ShaderNodeTexCoord'); mp = g.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = scale; L.new(co.outputs['Object'], mp.inputs['Vector'])
    a = g.new('ShaderNodeTexNoise'); a.inputs['Scale'].default_value = 3; a.inputs['Detail'].default_value = 6; a.inputs['Roughness'].default_value = .7; L.new(mp.outputs['Vector'], a.inputs['Vector'])
    b = g.new('ShaderNodeTexNoise'); b.inputs['Scale'].default_value = .55; b.inputs['Detail'].default_value = 5; L.new(co.outputs['Object'], b.inputs['Vector'])
    r = g.new('ShaderNodeMapRange'); r.inputs['From Min'].default_value = .3; r.inputs['From Max'].default_value = .7; r.inputs['To Min'].default_value = rough - .09; r.inputs['To Max'].default_value = rough + .13; L.new(a.outputs['Fac'], r.inputs['Value']); L.new(r.outputs['Result'], n.inputs['Roughness'])
    mx = g.new('ShaderNodeMix'); mx.data_type = 'RGBA'; ins = [s for s in mx.inputs if s.type == 'RGBA']; ins[0].default_value = (*[c * (1 - dirt * .55) for c in col], 1); ins[1].default_value = (*[c * (1 + dirt * .5) for c in col], 1)
    r2 = g.new('ShaderNodeMapRange'); r2.inputs['From Min'].default_value = .35; r2.inputs['From Max'].default_value = .65; L.new(b.outputs['Fac'], r2.inputs['Value']); L.new(r2.outputs['Result'], mx.inputs[0]); L.new(next(o for o in mx.outputs if o.type == 'RGBA'), n.inputs['Base Color'])
    bp = g.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 1; bp.inputs['Distance'].default_value = bump; L.new(a.outputs['Fac'], bp.inputs['Height']); L.new(bp.outputs['Normal'], n.inputs['Normal']); return m
def obj(me, name, m, hide=False):
    o = bpy.data.objects.new(name, me); S.collection.objects.link(o); (me.materials.append(m) if m else None); o.visible_camera = not hide; return o
def box(x0, x1, y0, y1, z0, z1, m, bev=.05, hide=False, seg=3, rot=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); o = bpy.context.object; o.scale = (x1 - x0, y1 - y0, z1 - z0); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); o.rotation_euler.z = rot
    if bev: b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = seg; b.harden_normals = False
    for p in o.data.polygons: p.use_smooth = False
    o.data.materials.append(m); o.visible_camera = not hide; return o
def cyl(x, y, z0, z1, r, m, hide=False, n=32, bev=0, axis='z', r2=None):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2, depth=z1 - z0, location=(x, y, (z0 + z1) / 2)); o = bpy.context.object
    if axis == 'x': o.location = ((z0 + z1) / 2, x, y); o.rotation_euler = (0, math.pi / 2, 0)      # x, y тут — це y, z осі
    if axis == 'y': o.location = (x, (z0 + z1) / 2, y); o.rotation_euler = (math.pi / 2, 0, 0)
    if bev: b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = 3; b.limit_method = 'ANGLE'
    for p in o.data.polygons: p.use_smooth = len(p.vertices) == 4
    o.data.materials.append(m); o.visible_camera = not hide; return o
def bolt(x, y, z, r=.15):
    cyl(x, y, z, z + .035, r * 1.45, M_nut, n=40, bev=.012); cyl(x, y, z + .03, z + .15, r, M_nut, n=40, bev=.02); a = cyl(x, y, z + .148, z + .153, r * .56, M_hole, n=6); a.rotation_euler.z = (x * 7 + y * 3) % 1

M_nut = steel('nut', (.42, .41, .40), .30, (9, 9, 9), .3, .003); M_hole = mat('hole', (.004, .004, .004), .8)[0]
M_frame = steel('frame', (.105, .102, .100), .36, (22, 1.1, 2), .55, .010); M_beam = steel('beam', (.013, .0125, .012), .58, (1.1, 26, 2), .35, .003); next(x for x in M_beam.node_tree.nodes if x.type == 'BSDF_PRINCIPLED').inputs['Metallic'].default_value = .0; next(x for x in M_beam.node_tree.nodes if x.type == 'BSDF_PRINCIPLED').inputs['Specular IOR Level'].default_value = .12; M_apron = steel('apron', (.075, .073, .072), .44, (1, 22, 2), .6, .006); M_poly = mat('poly', (.72, .71, .69), .18, 1.)[0]
M_tick = mat('tick', (.42, .39, .34), .6)[0]
# ── дошка ──
bpy.ops.mesh.primitive_plane_add(size=1, location=((MAP[0] + MAP[1]) / 2, (MAP[2] + MAP[3]) / 2, 0)); b = bpy.context.object; b.scale = (MAP[1] - MAP[0], MAP[3] - MAP[2], 1); M_wood, n, t = mat('wood', (.1, .05, .03), .4); g, L = t.nodes, t.links
def tex(f, data):
    x = g.new('ShaderNodeTexImage'); x.image = bpy.data.images.load(W + '/' + f); x.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; x.interpolation = 'Cubic'; return x
L.new(tex('wood_c.png', False).outputs['Color'], n.inputs['Base Color']); L.new(tex('wood_r.png', True).outputs['Color'], n.inputs['Roughness']); bp = g.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = .012; bp.inputs['Strength'].default_value = .8; L.new(tex('wood_h.png', True).outputs['Color'], bp.inputs['Height']); L.new(bp.outputs['Normal'], n.inputs['Normal'])
n.inputs['Coat Weight'].default_value = .35; n.inputs['Coat Roughness'].default_value = .22; b.data.materials.append(M_wood)
# ── рама (ті самі бруси, що в stage.js) ──
box(F['l'], X0 - .04, F['b'], F['t'], -.4, 1.05, M_frame, .07); box(X1 + .04, F['r'], F['b'], F['t'], -.4, 1.05, M_frame, .07); box(X0 - .1, X1 + .1, 24.36, F['t'], -.4, 1.05, M_frame, .07); box(X0 - .1, X1 + .1, F['b'], 0, -.4, .8, M_apron, .05)
box(-8.35, 8.35, 24.50, 25.90, 1.0, 1.075, M_beam, .02)                                                      # таблиця під нік
for x in (-1, 1):
    for y in (24.9, 17.5, 10, 2.5, -1.95): bolt(x * 8.92, y, 1.05, .15)
    for r in range(14):                                                                                       # риски рядів, набиті на стояках
        y = 21.4 - r * 1.36; L_ = .26 if r % 2 else .16
        if min(abs(y - q) for q in (24.9, 17.5, 10, 2.5)) > .34: a, c = sorted((x * 8.60, x * (8.60 + L_))); box(a, c, y - .018, y + .018, 1.049, 1.053, M_tick, 0)
# ── те, що малює гра: лише тіні ──
if WHAT == 'board':
    prof = [(.153, 0), (.153, .05), (.095, .075), (.09, .1), (.09, .84)] + [(.09 * math.cos(i / 5 * math.pi / 2), .84 + .07 * math.sin(i / 5 * math.pi / 2)) for i in range(1, 6)]
    def lathe(prof, seg, name):
        me = bpy.data.meshes.new(name); v = [(r * math.cos(i / seg * 2 * math.pi), r * math.sin(i / seg * 2 * math.pi), z) for r, z in prof for i in range(seg)]; f = [(j * seg + i, j * seg + (i + 1) % seg, (j + 1) * seg + (i + 1) % seg, (j + 1) * seg + i) for j in range(len(prof) - 1) for i in range(seg)]; me.from_pydata(v, [], f); me.update(); [setattr(p, 'use_smooth', True) for p in me.polygons]; return me
    pin = lathe(prof, 20, 'pin'); pin.materials.append(M_poly); rub = lathe([(.41, 0), (.41, .62), (.39, .68), (.33, .715), (.2, .72), (.001, .76)], 32, 'rub'); rub.materials.append(M_hole)
    for r in range(14):
        y = 21.4 - r * 1.36; x = -7.15 + (.65 if r % 2 else 0)
        while x <= 7.2: o = obj(pin, 'p', None, True); o.location = (x, y, 0); x += 1.3
        if r % 2:
            for x in (X0, X1): o = obj(rub, 'b', None, True); o.location = (x, y, 0)
    for k in range(1, 16): box(X0 + k * SW - .04, X0 + k * SW + .04, 0, 3.04, 0, .86, M_poly, 0, True)
    cyl(24.02, .5, X0, X1, .075, M_poly, True, axis='x')
    P2 = [(sx * (TAGW / 2 - TAGR) + TAGR * math.cos(a), sy * (TAGH / 2 - TAGR) + TAGR * math.sin(a)) for c, (sx, sy) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]) for a in [(c + i / 6) * math.pi / 2 for i in range(7)]]; n_ = len(P2)
    tag = bpy.data.meshes.new('tag'); tag.from_pydata([(x, y, z) for z in (-.055, .055) for x, y in P2], [], [tuple(range(n_ - 1, -1, -1)), tuple(range(n_, 2 * n_))] + [(i, (i + 1) % n_, n_ + (i + 1) % n_, n_ + i) for i in range(n_)]); tag.materials.append(M_beam)
    for k in range(16): o = obj(tag, 't', None, True); o.location = (X0 + (k + .5) * SW, TAGY, TAGZ)
else:   # ── стіна майстерні позаду: сама дошка невидима, лишається її тінь ──
    for o in bpy.data.objects: o.visible_camera = False
    random.seed(8); m, n, t = mat('wall', (.12, .105, .09), .85); g, L = t.nodes, t.links; co = g.new('ShaderNodeTexCoord'); a = g.new('ShaderNodeTexNoise'); a.inputs['Scale'].default_value = 3.2; a.inputs['Detail'].default_value = 8; L.new(co.outputs['Object'], a.inputs['Vector']); r = g.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .35; r.color_ramp.elements[0].color = (.055, .050, .046, 1); r.color_ramp.elements[1].position = .7; r.color_ramp.elements[1].color = (.135, .118, .10, 1); L.new(a.outputs['Fac'], r.inputs['Fac']); L.new(r.outputs['Color'], n.inputs['Base Color'])
    box(-60, 60, -40, 60, -3.2, -2.2, m, 0); ply = mat('ply', (.17, .10, .052), .6)[0]; wd = mat('wd', (.10, .052, .026), .55)[0]; tool = steel('tool', (.45, .44, .43), .3, (6, 6, 6), .4, .004); reds = [mat('c%d' % i, c, .5)[0] for i, c in enumerate([(.30, .05, .025), (.05, .10, .13), (.24, .15, .04), (.05, .055, .05), (.22, .20, .17), (.03, .05, .09)])]
    def tools(sx):       # щит з інструментами
        box(min(sx * 13.5, sx * 27), max(sx * 13.5, sx * 27), 3.5, 21.5, -2.2, -1.95, ply, .05)
        for i in range(9):    # ключі за зростом
            x = sx * (15 + i * 1.32); l = 5.4 - i * .42; y = 19.6; box(x - .19, x + .19, y - l, y, -1.75, -1.5, tool, .06); cyl(x, y, -1.8, -1.45, .52 - i * .02, tool, n=24); cyl(x, y - l, -1.8, -1.45, .46 - i * .02, tool, n=24)
        for i, (x, l) in enumerate([(15.2, 5.4), (17.4, 4.6), (19.1, 5.0)]): x *= sx; box(x - .16, x + .16, 5.2, 5.2 + l, -1.75, -1.4, wd, .1); box(x - .95, x + .75, 5.0 + l, 5.9 + l, -1.9, -1.2, tool if i else reds[3], .12)      # молотки
        for i in range(6): x = sx * (21 + i * .98); box(x - .2, x + .2, 7.9, 10.1, -1.8, -1.35, reds[i % 6], .12); box(x - .055, x + .055, 5.2 + i % 3 * .5, 7.9, -1.65, -1.5, tool, .02)     # викрутки
    def shelf(y, sx):
        a, b = sorted((sx * 12.8, sx * 29.5)); box(a, b, y - .45, y, -2.2, .9, wd, .05); x = a + .8
        while x < b - 1.4:
            h = random.uniform(1.3, 4.4); w_ = random.uniform(.8, 2.1); m_ = random.choice(reds + [ply, tool])
            if random.random() < .5: cyl(x + w_ / 2, -.8, y, y + h, w_ / 2, m_, n=28, bev=.05, axis='y')
            else: box(x, x + w_, y, y + h, -1.7, .1, m_, .06)
            x += w_ + random.uniform(.15, 1.0)
    tools(1); shelf(16.6, -1); shelf(9.2, -1); shelf(1.6, -1)
# ── світло ──
def area(loc, at, size, col, power, linear=True, sy=None):
    d = bpy.data.lights.new('a', 'AREA'); d.shape = 'DISK' if sy is None else 'RECTANGLE'; d.size = size; d.color = col; d.energy = power
    if sy: d.size_y = sy
    o = bpy.data.objects.new('a', d); S.collection.objects.link(o); o.location = loc; import mathutils; o.rotation_euler = (mathutils.Vector(at) - mathutils.Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = False
    if linear: d.use_nodes = True; nt = d.node_tree; e = next(x for x in nt.nodes if x.type == 'EMISSION'); fo = nt.nodes.new('ShaderNodeLightFalloff'); fo.inputs['Strength'].default_value = 1; nt.links.new(fo.outputs['Linear'], e.inputs['Strength'])
    return o
area(LAMP, (0, 10, 0), LAMP_R * 2, (1, .80, .56), 620); area((-38, 4, 15), (0, 8, 0), 12, (.42, .60, 1.), 95, True, 26)
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; bg = next(x for x in w.node_tree.nodes if x.type == 'BACKGROUND'); bg.inputs[0].default_value = (.52, .50, .48, 1); bg.inputs[1].default_value = .10
# ── камера просто спереду ──
Q = MAP if WHAT == 'board' else BACK; cd = bpy.data.cameras.new('c'); cd.type = 'ORTHO'; cam = bpy.data.objects.new('c', cd); S.collection.objects.link(cam); S.camera = cam; cam.location = ((Q[0] + Q[1]) / 2, (Q[2] + Q[3]) / 2, 60); cd.clip_end = 200; cd.ortho_scale = max(Q[1] - Q[0], Q[3] - Q[2])
rw, rh = (1088, 1652) if WHAT == 'board' else (960, 540); S.render.resolution_x = int(rw * K); S.render.resolution_y = int(rh * K); S.render.resolution_percentage = 100
S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'; S.render.filepath = W + '/' + WHAT + '.exr'; bpy.ops.render.render(write_still=True)
im = bpy.data.images.load(S.render.filepath); a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], 4)[::-1, :, :3]; np.save(W + '/' + WHAT + '.npy', a); print('ГОТОВО', a.shape, 'сер', a.mean((0, 1)), 'p99', np.percentile(a, 99))
