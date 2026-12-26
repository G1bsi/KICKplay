# rev2_look.py — знімки револьвера в Cycles (підключається з rev2_gun.py): темна кімната, тепла лампа, холодний контур; пози вузлів, камери.
import time
def gpu(spp=48, den=True):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'; s.cycles.samples = spp; s.cycles.use_denoising = den; s.cycles.use_adaptive_sampling = den
    s.render.film_transparent = False
    try: s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    except Exception: pass
def principled(m): return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
def flatmat(n, col, ro, me):
    m = bpy.data.materials.new(n); m.use_nodes = True; p = principled(m); p.inputs['Base Color'].default_value = (*col, 1); p.inputs['Roughness'].default_value = ro; p.inputs['Metallic'].default_value = me; return m
def area(loc, tgt, size, power, col, sy=None):
    d = bpy.data.lights.new('a', 'AREA'); d.energy = power; d.color = col; d.size = size; d.shape = 'RECTANGLE' if sy else 'DISK'
    if sy: d.size_y = sy
    o = bpy.data.objects.new('a', d); bpy.context.scene.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
def room(kind='film'):
    w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True; b = next(x for x in w.node_tree.nodes if x.type == 'BACKGROUND')
    if kind == 'film':
        b.inputs[0].default_value = (.012, .014, .018, 1); b.inputs[1].default_value = 1
        area((-260, 40, 420), (0, 40, 0), 150, 26e5, (1, .80, .56)); area((330, 420, 180), (0, 60, 0), 260, 14e5, (.55, .74, 1), 60); area((-300, -420, 120), (0, 0, 0), 260, 3.2e5, (1, .93, .84), 120)
    else:
        b.inputs[0].default_value = (.62, .66, .72, 1); b.inputs[1].default_value = .55; area((-300, -200, 500), (0, 40, 0), 300, 42e5, (1, .97, .93)); area((400, 300, 300), (0, 40, 0), 300, 18e5, (.85, .92, 1))
    bpy.ops.mesh.primitive_plane_add(size=3000, location=(0, 0, -124)); t = bpy.context.object; t.data.materials.append(flatmat('table', (.052, .034, .024), .5, 0) if kind == 'film' else flatmat('table', (.32, .32, .33), .7, 0))
CAMS = {   # назва: місце, ціль (мм, осі моделі), кут по горизонталі, розмір
    'main': ((-120, -170, 76), (2, 4, -3), 51, (1600, 900)), 'left': ((-620, 45, 40), (0, 45, -34), 33, (1600, 900)), 'right': ((620, 45, 40), (0, 45, -34), 33, (1600, 900)),
    'rear': ((0, -260, 30), (0, 0, -8), 34, (1200, 1000)), 'close': ((-62, -100, 46), (1, -2, 0), 42, (1600, 900)), 'q': ((-330, -260, 190), (0, 45, -30), 38, (1600, 900)), 'front': ((-230, 420, 110), (0, 60, -20), 38, (1600, 900)),
    'top': ((-60, -40, 480), (0, 50, 0), 36, (1600, 900)), 'open': ((-170, -190, 90), (-12, 6, -14), 51, (1600, 900)), 'rq': ((300, -260, 160), (0, 40, -30), 40, (1600, 900)), 'under': ((-240, 40, -200), (0, 30, -40), 45, (1400, 900)), 'grip': ((-260, -190, -30), (0, -45, -65), 32, (1100, 900)),
    'hous': ((-95, -110, 20), (-3, -20, -24), 40, (1400, 900)), 'housr': ((110, -100, 10), (3, -16, -24), 40, (1400, 900)), 'sight': ((-60, -60, 75), (0, 8, 32), 42, (1200, 800)), 'cylf': ((-120, 130, 60), (-10, 40, 0), 40, (1200, 900)), 'fs': ((-60, 110, 80), (0, 172, 36), 32, (1200, 800)),
    'seam': ((-95, -20, -75), (0, -16, -44), 26, (1200, 900)), 'back': ((-60, -190, -40), (0, -52, -58), 30, (1000, 1000)), 'heel': ((-110, -150, -175), (0, -66, -110), 30, (1200, 900)), 'gripr': ((230, -170, -40), (0, -45, -65), 34, (1100, 900)),
    'ham': ((-78, -92, 30), (0, -18, 2), 40, (1200, 900)), 'muz': ((-150, 330, 70), (0, 180, 15), 30, (1200, 800)), 'crane': ((-230, 150, 20), (0, 60, -8), 34, (1200, 800)), 'rr': ((140, -170, 60), (4, 0, -4), 38, (1400, 900))}
def pose(objs, crane=0, spin=0, hammer=0, trigger=0, star=0, rounds=6, seat=1):   # objs: [(об'єкт, вузол)] → копії патронів і повороти
    A = lambda ax, a, p: at(p) @ Matrix.Rotation(rad(a), 4, ax) @ at((-p[0], -p[1], -p[2])); cr = A('Y', crane, (CRANE[0], 0, CRANE[1])); cy = cr @ Matrix.Rotation(rad(spin), 4, 'Y'); st = cy @ at((0, -star, 0))
    M = {'FRAME': Matrix(), 'CRANE': cr, 'CYL': cy, 'STAR': st, 'HAMMER': A('X', hammer, (0, *HPIN)), 'TRIGGER': A('X', trigger, (0, *TPIN))}
    for o, n in objs:
        if n in M: o.matrix_world = M[n]
        elif n == 'ROUND':
            for k in range(rounds): x, z = pol(RC, 60 * k); q = o.copy(); bpy.context.scene.collection.objects.link(q); q.matrix_world = (st if star else cy) @ at((x, -60 * (1 - seat), z))
            o.hide_render = True
        else: o.hide_render = True
def snap(path, name, spp=48):
    loc, tg, fov, rs = CAMS[name]; s = bpy.context.scene; c = bpy.data.cameras.new('c'); c.sensor_fit = 'HORIZONTAL'; c.angle = rad(fov); c.clip_start = 1; c.clip_end = 9000; o = bpy.data.objects.new('c', c); s.collection.objects.link(o)
    o.location = loc; o.rotation_euler = (Vector(tg) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); s.camera = o; s.render.resolution_x, s.render.resolution_y = rs; s.render.resolution_percentage = 100; s.render.filepath = path; t = time.time(); s.cycles.samples = spp
    import contextlib, io
    bpy.ops.render.render(write_still=True); bpy.data.objects.remove(o); print('знімок', path, round(time.time() - t, 1), 'с', flush=True)

# ── готова ігрова модель із текстурами ──
def texmat(tag, d=None):
    d = d or WORK; m = bpy.data.materials.new('T_' + tag); m.use_nodes = True; t = m.node_tree; p = principled(m); N = t.nodes.new; L = t.links.new
    def im(k, c): n = N('ShaderNodeTexImage'); n.image = bpy.data.images.load('%s/%s_%s.png' % (d, tag, k)); n.image.colorspace_settings.name = c; return n
    c = im('col', 'sRGB'); o = im('orm', 'Non-Color'); n = im('nrm', 'Non-Color'); s = N('ShaderNodeSeparateColor'); L(o.outputs[0], s.inputs[0]); L(c.outputs[0], p.inputs['Base Color']); L(s.outputs[1], p.inputs['Roughness']); L(s.outputs[2], p.inputs['Metallic'])
    q = N('ShaderNodeNormalMap'); L(n.outputs[0], q.inputs['Color']); L(q.outputs[0], p.inputs['Normal']); return m
def low_parts(wire=False, clay=False):
    geo_ = json.load(open(WORK + '/gun_geo.json')); R = []
    for tag, names, px in geo_['atlas']:
        m = flatmat('clay', (.4, .4, .4), .35, 0) if clay else texmat(tag)
        if wire: w = m.node_tree.nodes.new('ShaderNodeWireframe'); w.use_pixel_size = True; w.inputs[0].default_value = .8; x = m.node_tree.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; m.node_tree.links.new(w.outputs[0], x.inputs[0]); x.inputs[6].default_value = (.45, .45, .45, 1); x.inputs[7].default_value = (.02, .02, .05, 1); m.node_tree.links.new(x.outputs[2], principled(m).inputs['Base Color'])
        for n in names:
            a = dict(np.load(WORK + '/m_%s.npz' % n)); q = dict(P=a['co'][a['tv']], uv=a['uv'], no=a['no'])
            if n in geo_['third']:
                P, U, Q = [], [], []
                for k in range(3): c, s = cos(rad(120 * k)), sin(rad(120 * k)); M = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]).T; P.append(q['P'] @ M); Q.append(q['no'] @ M); U.append(q['uv'])
                q = dict(P=np.concatenate(P), uv=np.concatenate(U), no=np.concatenate(Q))
            me = mesh_from(n, q['P'], q['uv'], q['no']); me.materials.append(m); o = bpy.data.objects.new(n, me); bpy.context.scene.collection.objects.link(o); R.append((o, n))
    return R
