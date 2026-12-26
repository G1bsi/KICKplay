# br3_gunshow.py — показ готової зброї br3: кілька ігрових моделей в одному кадрі, обвіс на своїх місцях, вид крізь приціли.
# Запуск: blender -b -P blender/br3_gunshow.py -- <кадр>[,<кадр>…] [spp=128]     кадри — функції s_* нижче (wall, hero, dot, x3, irons); знімки show_<кадр>.png у робочій теці. Поверхні — власні текстури проєкту (art/walls/master).
import sys, os; ROOT = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/'); __name__ = 'guns'; exec(open(ROOT + '/br3_guns.py', encoding='utf-8').read())
TEXD = SCR + '/walls/master/'; MM = Matrix.Scale(.001, 4); RY = lambda a: Matrix.Rotation(rad(a), 4, 'Y'); RZ = lambda a: Matrix.Rotation(rad(a), 4, 'Z'); RX = lambda a: Matrix.Rotation(rad(a), 4, 'X'); TR = lambda x, y, z: Matrix.Translation((x, y, z)); MC = {}
def put(name, M=Matrix(), only=None, skip=(), mv_={}, fold=False):   # деталі ігрової моделі в кадр; mv_ — зсув частини в мм; fold — механічні приціли складено
    with bpy.data.libraries.load(wp(name + '.blend')) as (a, b): b.collections = ['L']
    c = b.collections[0]; r = []
    if name not in MC: MC[name] = lowmat(name)
    for o in list(c.objects):
        p = o.name.split('.')[0]
        if (only and p not in only) or p in skip: continue
        n = bpy.data.objects.new(p, o.data.copy()); bpy.context.scene.collection.objects.link(n); n.data.materials.clear(); n.data.materials.append(MC[name]); n.data.polygons.foreach_set('material_index', [0] * len(n.data.polygons)); n.matrix_world = M @ MM @ TR(*mv_.get(p, (0, 0, 0))) @ (rot(-90 if p == 'sight_r' else 90, 'X', MODELS[name]['piv'][p]) if fold and p in ('sight_r', 'sight_f') else Matrix()); r.append(n)
    return r
def bb(r): bpy.context.view_layer.update(); v = [o.matrix_world @ Vector(q) for o in r for q in o.bound_box]; return [min(p[i] for p in v) for i in range(3)], [max(p[i] for p in v) for i in range(3)]
def low(r): bpy.context.view_layer.update(); return min((o.matrix_world @ v.co).z for o in r for v in o.data.vertices)
def lay(name, u, v, side=1, ang=0, ctr=False, R=None, only=None, z=0, more=(), fold=False):   # покласти на стіл: u — праворуч у кадрі, v — угору; side=1 — лівим боком догори, дуло ліворуч; -1 — правим боком, дуло праворуч
    R = R if R is not None else (RY(90) if side > 0 else RZ(180) @ RY(-90)); R = RZ(ang) @ R; r = put(name, R, only, fold=fold)
    for n, q, on in more: r += put(n, R @ TR(*[k * .001 for k in q]), on)
    a, b = bb(r); d = Vector((v, -u, 0)) - (Vector(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0)) if ctr else Vector())
    d.z = z - low(r)
    for o in r: o.matrix_world = Matrix.Translation(d) @ o.matrix_world
    return r
def surf(tex, tile=1.6, size=5, z=0, rot=0, k=1., rk=1.):   # площина з текстурою проєкту
    me = bpy.data.meshes.new('t'); s = size; me.from_pydata([(-s, -s, z), (s, -s, z), (s, s, z), (-s, s, z)], [], [(0, 1, 2, 3)]); o = bpy.data.objects.new('t', me); bpy.context.scene.collection.objects.link(o); m = bpy.data.materials.new('t'); m.use_nodes = True; t = m.node_tree; N = t.nodes.new; L = t.links.new; p = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
    g = N('ShaderNodeTexCoord'); mp = N('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / tile,) * 3; mp.inputs['Rotation'].default_value = (0, 0, rad(rot)); L(g.outputs['Object'], mp.inputs[0])
    def im(k_, cs):
        f = TEXD + tex + '_' + k_ + '.png'
        if not os.path.exists(f): return None
        n = N('ShaderNodeTexImage'); n.image = bpy.data.images.load(f); n.image.colorspace_settings.name = cs; L(mp.outputs[0], n.inputs[0]); return n
    c, r, n = im('color', 'sRGB'), im('rough', 'Non-Color'), im('normal', 'Non-Color'); h = N('ShaderNodeHueSaturation'); h.inputs['Value'].default_value = k; L(c.outputs[0], h.inputs['Color']); L(h.outputs[0], p.inputs['Base Color'])
    if r: L(r.outputs[0], p.inputs['Roughness'])
    if n: nm = N('ShaderNodeNormalMap'); L(n.outputs[0], nm.inputs['Color']); L(nm.outputs[0], p.inputs['Normal'])
    me.materials.append(m); return o
def glow(c, k):
    m = bpy.data.materials.new('e'); m.use_nodes = True; p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); p.inputs['Emission Color'].default_value = (*c, 1); p.inputs['Emission Strength'].default_value = k; p.inputs['Base Color'].default_value = (0, 0, 0, 1); return m
def ball(p, r, m): me = bpy.data.meshes.new('b'); b = bmesh.new(); bmesh.ops.create_icosphere(b, subdivisions=2, radius=r); b.to_mesh(me); b.free(); me.materials.append(m); o = bpy.data.objects.new('b', me); o.location = p; bpy.context.scene.collection.objects.link(o)
def pic(n, loc, tg, fov=50, res=(1600, 900), dof=None, f=8):
    if dof:   # розмиття поза різкістю, як на фото
        old = bpy.data.cameras.new
        class C:
            def new(s, *a): c = old(*a); c.dof.use_dof = True; c.dof.focus_distance = (Vector(dof) - Vector(loc)).length; c.dof.aperture_fstop = f; return c
        g = globals()['shot']; src = 'cams'
        cam = old('c'); cam.sensor_fit = 'HORIZONTAL'; cam.angle = rad(fov); cam.clip_start = .01; cam.dof.use_dof = True; cam.dof.focus_distance = (Vector(dof) - Vector(loc)).length; cam.dof.aperture_fstop = f; o = bpy.data.objects.new('c', cam); bpy.context.scene.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(tg) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); s = bpy.context.scene; s.camera = o; s.render.resolution_x, s.render.resolution_y = res; s.render.resolution_percentage = 100; s.render.filepath = wp('show_%s.png' % n); bpy.ops.render.render(write_still=True)
    else: shot(wp('show_%s.png' % n), loc, tg, fov, res)
def fresh(spp, az=230, el=None, ex=0):
    bpy.ops.wm.read_factory_settings(use_empty=True); MC.clear(); gpu_ = game(az) if el is None else None
    if el is not None: lookgpu(); world((.55, .64, .78), .62); sun(el, az, 4.4, (1, .87, .70), 1.6)
    bpy.context.scene.cycles.samples = spp; bpy.context.scene.view_settings.exposure = ex
KIT = lambda *p: p
def s_wall(spp):   # усе разом на столі, згори
    fresh(spp, 40, 40, .35); surf(TB[0], TB[1], rot=TB[2], k=TB[3])
    lay('sniper', -.55, .395, -1); lay('pistol', .52, .40); lay('rifle', -.385, .125, more=[('kit', (0, 0, 0), KIT('dot')), ('kit', (0, 255, -30), KIT('hstop'))], fold=True); lay('smg', .50, .13); lay('carbine', -.262, -.145); lay('shotgun', -.318, -.385)
    lay('kit', .80, .40, only=KIT('x3'), ctr=True); lay('kit', .30, -.145, R=RZ(-90) @ RX(-90), only=KIT('med'), ctr=True); lay('kit', .50, -.17, R=RY(90) @ RZ(150), only=KIT('can'), ctr=True); lay('kit', .66, -.165, R=RZ(78), only=KIT('band'), ctr=True)
    lay('kit', .19, -.40, ang=-6, only=KIT('frag', 'frag_lever', 'frag_pin'), ctr=True); lay('kit', .33, -.40, ang=5, only=KIT('smoke', 'smoke_lever', 'smoke_pin'), ctr=True); lay('kit', .84, -.16, ang=0, only=KIT('supp'), ctr=True) if 0 else lay('kit', .72, -.43, R=RZ(4), only=KIT('supp'), ctr=True)
    for i, (u, v, a) in enumerate(((.49, -.37, 84), (.53, -.375, 96), (.50, -.44, 20), (.57, -.43, -48), (.44, -.45, 70))): lay('kit', u, v, R=RZ(a) @ RY(40 * i), only=KIT('shell'), ctr=True)
    pic('wall', (-.40, 0, 2.62), (-.012, 0, 0), 41.5)
def s_hero(spp):   # головна гвинтівка з коліматором крупно
    fresh(spp, 318, 34, .3); surf(TB[0], TB[1] * .8, rot=TB[2], k=TB[3])
    lay('rifle', 0, 0, ang=0, more=[('kit', (0, 0, 0), KIT('dot')), ('kit', (0, 255, -30), KIT('hstop')), ('kit', (0, 492, 0), KIT('supp'))], fold=True); lay('kit', -.08, .30, R=RZ(-150), only=KIT('smoke', 'smoke_lever', 'smoke_pin'), ctr=True); lay('kit', .07, .27, R=RZ(-130), only=KIT('frag', 'frag_lever', 'frag_pin'), ctr=True)
    pic('hero', (-.52, .26, .36), (.03, .06, .0), 53, dof=(-.03, .06, .03), f=11)
def aimset(name, spp, kit=None, z=66, skip=()):
    fresh(spp, 230); surf('dirt' if os.path.exists(TEXD + 'dirt_color.png') else 'concrete', 3, 400, -1.5); put(name, skip=skip, fold=bool(kit)); put('kit', only=kit) if kit else None
    for x, y, h in ((-6, 60, 2.6), (7, 75, 3), (-14, 90, 4), (16, 110, 5), (1.2, 42, 1.75)):   # предмети вдалині, щоб бачити крізь приціл
        me = bpy.data.meshes.new('p'); b = bmesh.new(); bmesh.ops.create_cube(b, size=1); b.to_mesh(me); b.free(); o = bpy.data.objects.new('p', me); o.scale = (.5 if h < 2 else 5, .4, h); o.location = (x, y, h / 2 - 1.5); bpy.context.scene.collection.objects.link(o)
def s_dot(spp): aimset('rifle', spp, KIT('dot'), skip=()); ball((0, 30, .066), .018, glow((1, .05, .02), 30)); pic('dot', (0, -.235, .066), (0, 1, .066), 62)
def s_x3(spp): aimset('rifle', spp, KIT('x3')); pic('x3', (0, -.165, .066), (0, 1, .066), 50)
def s_irons(spp): aimset('shotgun', spp); pic('irons', (0, -.25, .044), (0, 1, .044), 62)
def s_scope(spp): aimset('sniper', spp); pic('scope', (0, -.235, .066), (0, 1, .066), 50)
TB = ('floor', 1.6, 0, 1.)
if len(ARGS := sys.argv[sys.argv.index('--') + 1:]) > 0:
    kw = dict(x.split('=') for x in ARGS if '=' in x); TB = (kw.get('tex', TB[0]), float(kw.get('tile', TB[1])), float(kw.get('rot', TB[2])), float(kw.get('k', TB[3])))
    for s in ARGS[0].split(','): globals()['s_' + s](int(kw.get('spp', 64))); print('кадр', s)
