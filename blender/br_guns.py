# -*- coding: utf-8 -*-
# Батл Рояль — ВЛАСНІ снайперська гвинтівка (sr) і помповий дробовик (sg) → public/models/br/guns.glb
#   E:/Blender/blender.exe -b --factory-startup --python blender/br_guns.py [-- --shots <тека>]
# Осі й хват — як в автомата з br_fighter.py (ствол +X, верх +Z, руків'я (−.228, −.032), ліва долоня (.125, .020)), тож руки й анімації ті самі.
# Вузли: <k>_Gun, <k>_Mag / <k>_Pump (рухомі), <k>_Bolt, <k>_Muzzle — для виду від першої особи (осі файлу як у fpgun2.glb: око в нулі);
#        <k>_World — легка копія в позі спокою бійця (гра вішає її на кістку Index1.R), <k>_Loot — вона ж лежить на землі.
import bpy, math, os, sys
import numpy as np
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); SRC0 = os.path.join(HERE, 'br_fighter.py')
src = open(SRC0, encoding='utf-8').read(); __file__ = SRC0; exec(compile(src[:src.index('# ═════════ БОЄЦЬ')], SRC0, 'exec'))     # клас Mesh і розмітка атласу
OUT = os.path.join(ROOT, 'public', 'models', 'br', 'guns.glb'); SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
# ── текстура: та сама, що в автомата, + «олива» й «дерево» внизу ──
TEX = 'own_guns_1k.jpg'; im = bpy.data.images.load(os.path.join(SRC, 'own_gun_1k.jpg')); px = np.empty(1024 * 1024 * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(1024, 1024, 4)[::-1].copy()
pol = px[:256, :512, :3].mean(2); g = pol / pol.mean(); rng = np.random.default_rng(3)
px[768:, :512, :3] = np.array((.335, .345, .235)) * g[..., None] ** 1.2
yy, xx = np.mgrid[0:256, 0:512]; w = yy + 9 * np.sin(xx / 70.0) + 5 * np.sin(xx / 31.0 + 2); v = .5 + .22 * np.sin(w / 3.1) + .16 * np.sin(w / 7.3 + 1) + .10 * np.sin(w * 1.9 + xx / 60.0) + rng.normal(0, .05, w.shape)
px[768:, 512:, :3] = (np.array((.25, .125, .062)) + np.array((.25, .155, .085)) * np.clip(v, 0, 1)[..., None]) * g[..., None] ** .6
ni = bpy.data.images.new('own_guns', 1024, 1024); ni.pixels.foreach_set(px[::-1].astype(np.float32).ravel()); ni.filepath_raw = os.path.join(SRC, TEX); ni.file_format = 'JPEG'; ni.save()
GUNR.update(olive=(0, 768, 512, 256, 1300), wood=(512, 768, 512, 256, 1300))
ZB = .0813; EYE = Vector((-0.30, 0.0, 0.1362)); VMX = Matrix(((0, -1, 0, 0), (1, 0, 0, -EYE.x), (0, 0, 1, -EYE.z), (0, 0, 0, 1)))
MG = Matrix(((-1, 0, 0, -1.125), (0, 0, -1, .034), (0, -1, 0, 1.435), (0, 0, 0, 1)))                      # Mg з br_soldier3.py
class Gun(Mesh):
    def __init__(s, LO): Mesh.__init__(s, GUNR); s.nobev = LO; s.LO = LO
    def cyl(s, x0, x1, z, r, n=12, rg='steel', ch=.001, y=0, r1=None):
        n = 8 if s.LO else n; r1 = r if r1 is None else r1
        s.loft([[(x, y + math.cos(a) * q, z + math.sin(a) * q) for a in (k / n * TAU for k in range(n))] for x, q in ((x0, r - ch), (x0 + ch, r), (x1 - ch, r1), (x1, r1 - ch))], rg, (0.02, 0.02), cap0=True, cap1=True)
    def cyly(s, x, z, r, y0, y1, rg='steel', n=12):
        n = 8 if s.LO else n; s.loft([[(x + math.cos(a) * q, y, z + math.sin(a) * q) for a in (k / n * TAU for k in range(n))] for y, q in ((y0, r - .0008), (y0 + .0008, r), (y1 - .0008, r), (y1, r - .0008))], rg, (0.02, 0.02), cap0=True, cap1=True)
    def slab(s, x0, x1, y0, y1, z0, z1, rg='metal', bev=.0012, edge='edge'): s.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), rg, bev, edge=edge if bev else None)
    def grip(s, rg='rubber'):
        s.prism([(-.1500, .0360), (-.1545, .0160), (-.1630, .0020), (-.1640, -.0080), (-.1730, -.0200), (-.1740, -.0320), (-.1830, -.0470), (-.1830, -.0640), (-.2310, -.0700), (-.2330, -.0620), (-.2210, -.0250), (-.2030, .0100), (-.1960, .0360)], -.0145, .0145, rg, .0050, None)
    def guard(s):
        s.prism([(-.1480, .0340), (-.1480, .0100), (-.1430, .0050), (-.0900, .0050), (-.0860, .0090), (-.0860, .0340), (-.0890, .0340), (-.0890, .0100), (-.0910, .0080), (-.1415, .0080), (-.1450, .0115), (-.1450, .0340)], -.0050, .0050, 'metal', 0)
        s.prism([(-.1270, .0340), (-.1200, .0340), (-.1195, .0220), (-.1150, .0135), (-.1180, .0125), (-.1250, .0220)], -.0030, .0030, 'steel', 0)
    def rail(s, x0, x1, z, p=.0100):
        s.slab(x0, x1, -.0075, .0075, z - .0055, z, 'metal', 0); n = int((x1 - x0) / (p * (3 if s.LO else 1)))
        for i in range(n): x = x0 + .002 + i * (x1 - x0) / n; s.slab(x, x + (x1 - x0) / n * .56, -.0105, .0105, z - .001, z + .0045, 'metal', .0008)
    def pad(s, z0, z1):
        s.prism([(-.4060, z1), (-.4230, z1), (-.4300, z1 - .010), (-.4300, z0 + .009), (-.4230, z0), (-.4060, z0)], -.0225, .0225, 'rubber', .0040)
def sniper(part, LO):
    g = Gun(LO)
    if part in ('Gun', 'All'):
        g.cyl(-.020, .200, ZB, .0165, 14, 'steel', .002, r1=.0135); g.cyl(.196, .560, ZB, .0125, 14, 'steel', .001, r1=.0098)           # ствол: товстий біля коробки, конус
        g.cyl(.556, .640, ZB, .0165, 14, 'metal', .002); g.cyl(.6396, .6404, ZB, .0065, 10, 'hole', .0002)                                   # дульне гальмо
        for x in (.570, .590, .610): g.slab(x, x + .010, -.0170, .0170, ZB - .0055, ZB + .0055, 'hole', 0)
        # ложа: суцільна, з отвором для великого пальця; цівка плавно звужується
        g.prism([(-.200, .0620), (-.200, .0360), (-.150, .0330), (-.030, .0330), (-.015, .0260), (.205, .0300), (.245, .0440), (.250, .0620), (.240, .0680), (-.010, .0680), (-.030, .0620)], -.0215, .0215, 'olive', .0060, None, (.02, .02))
        for i in range(4): x = .050 + i * .042; [g.slab(x, x + .026, q * .0210, q * .0222, .0480, .0580, 'hole', 0) for q in (1, -1)]
        g.prism([(-.196, .0640), (-.196, .0380), (-.232, .0250), (-.300, .0180), (-.372, -.0240), (-.408, -.0260), (-.408, .0780), (-.395, .0840), (-.290, .0840), (-.250, .0660)], -.0185, .0185, 'olive', .0060, None, (.05, .02))
        if not LO: g.prism([(-.292, .0500), (-.300, .0340), (-.345, .0130), (-.372, .0100), (-.372, .0500)], -.0190, .0190, 'hole', 0)
        g.prism([(-.385, .0830), (-.385, .1010), (-.375, .1050), (-.285, .1050), (-.272, .0980), (-.272, .0830)], -.0150, .0150, 'poly', .0050); g.slab(-.350, -.340, -.005, .005, .060, .090, 'steel', 0)   # щока
        g.pad(-.030, .0800); g.slab(-.4085, -.4040, -.021, .021, -.028, .082, 'metal', .001)
        g.grip('rubber'); g.guard()
        g.cyl(-.205, .004, ZB, .0185, 16, 'metal', .0025); g.slab(-.118, -.048, -.0192, -.0120, ZB - .0045, ZB + .0100, 'hole', 0)         # ствольна коробка, вікно
        g.rail(-.200, .020, .1065)
        # оптика: труба, об'єктив, окуляр, барабанчики, кільця
        zs = .1390
        g.cyl(-.175, .060, zs, .0155, 16, 'metal', .001); g.cyl(.050, .085, zs, .0155, 16, 'metal', .0005, r1=.0275); g.cyl(.084, .150, zs, .0280, 18, 'metal', .0015); g.cyl(.1496, .1502, zs, .0245, 16, 'hole', .0002)
        g.cyl(-.205, -.172, zs, .0215, 16, 'metal', .0005, r1=.0155); g.cyl(-.245, -.204, zs, .0220, 18, 'rubber', .002); g.cyl(-.2456, -.2450, zs, .0180, 16, 'hole', .0002)
        g.loft([[(-.060 + math.cos(a) * r, math.sin(a) * r, z) for a in (k / 12 * TAU for k in range(12))] for z, r in ((zs + .010, .0125), (zs + .0235, .0125), (zs + .0245, .0110), (zs + .0345, .0110), (zs + .0355, .0095))], 'metal', cap1=True); g.cyly(-.060, zs, .0120, -.0330, -.0100, 'metal')
        for x in (-.135, .020): g.slab(x - .011, x + .011, -.0125, .0125, .1105, zs - .008, 'metal', .0015); g.cyl(x - .011, x + .011, zs, .0185, 16, 'metal', .0012); LO or [g.slab(x - .004, x + .004, q * .0175, q * .0215, zs - .004, zs + .004, 'steel', .0008) for q in (1, -1)]
        # сошки, складені вперед
        g.slab(.215, .245, -.016, .016, .0270, .0400, 'metal', .0015)
        for q in (1, -1): g.tube([(.230, q * .014, .0340), (.330, q * .017, .0430), (.420, q * .018, .0500)], .0052, 8, 'metal'); g.cyl(.415, .440, .0500, .0075, 8, 'rubber', .0015, q * .018)
    if part in ('Bolt', 'All'):
        g.cyl(-.222, -.196, ZB, .0130, 14, 'steel', .002); g.cyl(-.118, -.048, ZB, .0120, 10, 'steel', .0005)
        g.tube([(-.165, -.0150, ZB - .002), (-.168, -.0330, ZB - .012), (-.172, -.0480, ZB - .026)], .0042, 8, 'steel'); g.tube([(-.172, -.0470, ZB - .025), (-.174, -.0560, ZB - .033), (-.176, -.0620, ZB - .039)], [.0050, .0092, .0050], 10, 'rubber')
    if part in ('Mag', 'All'):
        g.prism([(-.0960, .0360), (-.0960, -.0180), (-.0910, -.0240), (-.0290, -.0170), (-.0250, -.0110), (-.0250, .0360)], -.0120, .0120, 'poly', .0020, 'edge'); g.slab(-.098, -.023, -.0140, .0140, -.0255, -.0195, 'poly', .0015)
    return g
def shotgun(part, LO):
    g = Gun(LO); ZT = ZB - .0315
    if part in ('Gun', 'All'):
        g.cyl(-.030, .425, ZB, .0132, 16, 'metal', .0015); g.cyl(.4246, .4254, ZB, .0098, 12, 'hole', .0002); g.cyl(.395, .428, ZB, .0150, 16, 'metal', .002)                       # ствол
        g.cyl(-.030, .365, ZT, .0130, 16, 'metal', .0015); g.cyl(.362, .392, ZT, .0146, 16, 'steel', .003); g.slab(.350, .364, -.0150, .0150, ZT - .004, ZB + .004, 'metal', .0025)  # трубчастий магазин, хомут
        # теплозахисний кожух з отворами
        if not LO:
            for i in range(9): x = .065 + i * .030; g.slab(x, x + .017, -.0050, .0050, ZB + .0128, ZB + .0146, 'hole', 0); [g.slab(x, x + .017, q * .0118, q * .0136, ZB + .0005, ZB + .0070, 'hole', 0) for q in (1, -1)]
        g.prism([(-.205, .0380), (-.205, .0900), (-.190, .1010), (-.028, .1010), (-.022, .0960), (-.022, .0330), (-.150, .0330)], -.0190, .0190, 'metal', .0040, 'edge', (.02, .02))     # коробка
        g.slab(-.128, -.058, -.0198, -.0150, .0680, .0880, 'hole', 0); g.slab(-.126, -.060, -.0203, -.0185, .0710, .0850, 'steel', .0006); g.slab(-.112, -.034, -.0100, .0100, .0318, .0335, 'hole', 0)
        for x, z in ((-.180, .050), (-.060, .050), (-.170, .088)): LO or [g.cyly(x, z, .0035, *sorted((q * .0180, q * .0200))) for q in (1, -1)]
        g.rail(-.185, -.030, .1065); g.slab(.404, .414, -.0022, .0022, ZB + .014, ZB + .0375, 'metal', .0006); g.cyl(.4020, .4045, ZB + .0375, .0028, 8, 'brass', .0003)                       # планка, мушка
        # набої на лівому борту
        g.slab(-.150, -.032, .0188, .0215, .0480, .0880, 'rubber', .001)
        for i in range(5):
            x = -.139 + i * .0235; n = 8
            for z0, z1, r, rg in ((.0430, .0560, .0098, 'brass'), (.0560, .0990, .0094, 'red')): g.loft([[(x + math.cos(a) * q, .0300 + math.sin(a) * q, z) for a in (k / n * TAU for k in range(n))] for z, q in ((z0, r), (z1 - .001, r), (z1, r - .0015))], rg, (0.01, 0.01), cap0=True, cap1=True)
        # дерев'яний приклад
        g.prism([(-.200, .0880), (-.200, .0420), (-.228, .0300), (-.262, .0270), (-.330, .0020), (-.408, -.0290), (-.408, .0800), (-.300, .0860), (-.240, .0900)], -.0190, .0190, 'wood', .0075, None, (.03, .01)); g.pad(-.033, .0830)
        g.grip('wood'); g.guard()
    if part in ('Pump', 'All'):
        g.loft([[(x, math.cos(a) * r * 1.08, ZT - .001 + math.sin(a) * r) for a in (k / 14 * TAU for k in range(14))] for x, r in ((.055, .0180), (.058, .0215), (.070, .0235), (.190, .0235), (.205, .0215), (.208, .0180))], 'wood', (.02, .02), cap0=True, cap1=True)
        if not LO:
            for i in range(9): x = .076 + i * .013; g.loft([[(xx_, math.cos(a) * r * 1.08, ZT - .001 + math.sin(a) * r) for a in (k / 14 * TAU for k in range(14))] for xx_, r in ((x, .0230), (x + .001, .0248), (x + .005, .0248), (x + .006, .0230))], 'wood', (.02, .05))
        for q in (1, -1): g.slab(-.030, .060, q * .0150 - .0015, q * .0150 + .0015, ZT + .004, ZT + .012, 'steel', .0004)
    return g
GUNR['red'] = (896, 640, 128, 128, 600)
px[640:768, 896:1024, :3] = np.array((.42, .055, .045)) * (pol[:128, :128] / pol[:128, :128].mean())[..., None]
ni.pixels.foreach_set(px[::-1].astype(np.float32).ravel()); ni.save()
objs = []
def emit(g, name, M, tex=True):
    """Mesh.build експортує кожну модель окремо — нам потрібен лише об'єкт із АО, тож робимо те саме без запису"""
    keep = set(bpy.data.objects); p = os.path.join(SRC, name + '.glb'); g.build(name, TEX, 35, ao=.05)
    if os.path.exists(p): os.remove(p)
    o = next(x for x in bpy.data.objects if x not in keep); me = o.data
    if not tex:                                                              # легка копія: колір з текстури — у вершини, без картинки
        n = len(me.loops); uv = np.empty(n * 2); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); c = np.empty(n * 4, np.float32); me.color_attributes[0].data.foreach_get('color', c); c = c.reshape(-1, 4)
        sm = px[..., :3].reshape(128, 8, 128, 8, 3).mean((1, 3)); t = sm[np.clip(((1 - uv[:, 1]) * 128).astype(int), 0, 127), np.clip((uv[:, 0] * 128).astype(int), 0, 127)]; t = np.where(t <= .04045, t / 12.92, ((t + .055) / 1.055) ** 2.4) * 1.05 + .004
        c[:, :3] *= t; me.color_attributes[0].data.foreach_set('color', c.ravel()); m = bpy.data.materials.get('BR_GunLo') or bpy.data.materials.new('BR_GunLo'); me.materials.clear(); me.materials.append(m); me.uv_layers.remove(me.uv_layers[0])
    else: me.materials.clear(); me.materials.append(GM)
    me.transform(M); o.name = name; objs.append(o); return o
GM = bpy.data.materials.new('BR_Guns'); GM.use_nodes = True; tn = GM.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = bpy.data.images.load(os.path.join(SRC, TEX), check_existing=False); GM.node_tree.links.new(tn.outputs['Color'], next(n for n in GM.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
for k, fn, parts, mz in (('SR', sniper, ('Gun', 'Bolt', 'Mag'), .642), ('SG', shotgun, ('Gun', 'Pump'), .428)):
    for p in parts: emit(fn(p, False), k + '_' + p, VMX)
    emit(fn('All', True), k + '_World', MG, False)
    emit(fn('All', True), k + '_Loot', Matrix.Translation((0, 0, .03)) @ Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Translation((-.08 if k == 'SR' else 0, 0, -.06)), False)
    e = bpy.data.objects.new(k + '_Muzzle', None); e.location = VMX @ Vector((mz, 0, ZB)); bpy.context.scene.collection.objects.link(e); objs.append(e)
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_vertex_color='ACTIVE', export_image_format='JPEG', export_jpeg_quality=88)
print('GLB', os.path.getsize(OUT), {o.name: len(o.data.loop_triangles) or (o.data.calc_loop_triangles(), len(o.data.loop_triangles))[1] for o in objs if o.data})
if SHOTS:
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'; sc.display.shading.show_cavity = True; sc.render.resolution_x, sc.render.resolution_y = 1500, 560
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'
    w = bpy.data.worlds.new('w'); sc.world = w; sc.render.film_transparent = False
    for k, parts in (('SR', ('Gun', 'Bolt', 'Mag')), ('SG', ('Gun', 'Pump'))):
        for o in objs: o.hide_render = o.name not in [k + '_' + p for p in parts]
        for nm, loc, sz in (('r', (2, .35, .0), 1.15), ('l', (-2, .35, 0), 1.15), ('q', (1.4, -.7, .8), 1.05)):
            cam.data.ortho_scale = sz; c = Vector((0, .41 if k == 'SR' else .31, -.08)); cam.location = Vector(loc) + Vector((0, c.y - .35 if nm != 'q' else 0, -.08 if nm != 'q' else 0)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(SHOTS, f'gun_{k}_{nm}.png'); bpy.ops.render.render(write_still=True)
