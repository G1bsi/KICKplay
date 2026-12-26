# rev2_room.py — темна кімната для сцени револьвера: три набори світла, панорами навколо зброї (Cycles на відеокарті).
#   E:/Blender/blender.exe --background --factory-startup --threads 8 --python blender/rev2_room.py -- <тека> [a b c] [spp=256] [view]
# На кожен набір пише <набір>_env.npy (кімната зі столом — відблиски й розсіяне світло), <набір>_back.npy (без столу — фон), <набір>_flash.npy (та сама кімната у світлі пострілу).
# Далі: python blender/rev2_env.py <набір>_env.npy … → env_*.webp, back_*.webp, stage_*.json.
# Осі гри (см): X до дула, Y вгору, Z праворуч. Кімнату будуємо в її власних осях, метри: X — від глядача вперед, Y — ліворуч, Z — вгору; початок — у центрі барабана.
# Кімната повернута відносно ствола на YAW: азимут гри = YAW − кут у кімнаті. Лампи над столом у панорамі немає — її сцена рахує сама (тінь, відблиск).
import bpy, sys, os, math, random, time
import numpy as np
A = sys.argv[sys.argv.index('--') + 1:]; OUT = A[0]; SETS = [a for a in A[1:] if a in ('a', 'b', 'c')] or ['a', 'b', 'c']; OPT = dict(a.split('=') for a in A[1:] if '=' in a); SPP = int(OPT.get('spp', 256)); W = int(OPT.get('w', 2048)); VIEW = 'view' in A
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from rev2_sets import SETS as SET, YAW
MA = 'E:/KICKplay-work/br3/art/walls/master/'; TY = -.123; FL = TY - .76; CE = FL + 2.75; D2 = math.radians
random.seed(4); t0 = time.time()
sc = bpy.context.scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o)

def lin(h): h = h.lstrip('#'); return tuple((lambda c: c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4)(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1,)
def mat(name, col=None, rough=.6, metal=0., tex=None, size=1., mul=1., emit=None, power=1., bump=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if col: b.inputs['Base Color'].default_value = lin(col)
    if emit: b.inputs['Emission Color'].default_value = lin(emit); b.inputs['Emission Strength'].default_value = power
    if tex:   # готове зображення кубом: без розгорток
        g = t.nodes.new('ShaderNodeNewGeometry'); mp = t.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / size,) * 3; t.links.new(g.outputs['Position'], mp.inputs[0]); i = t.nodes.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(MA + tex + '_color.png'); i.projection = 'BOX'; i.projection_blend = .1; t.links.new(mp.outputs[0], i.inputs[0])
        x = t.nodes.new('ShaderNodeVectorMath'); x.operation = 'SCALE'; x.inputs['Scale'].default_value = mul; t.links.new(i.outputs[0], x.inputs[0]); t.links.new(x.outputs[0], b.inputs['Base Color'])
    return m
def mesh(name, V, F, m): d = bpy.data.meshes.new(name); d.from_pydata(V, [], F); o = bpy.data.objects.new(name, d); d.materials.append(m); sc.collection.objects.link(o); return o
def box(c, s, m, rz=0., ry=0., name='box'):
    x, y, z = s[0] / 2, s[1] / 2, s[2] / 2; o = mesh(name, [(a, b, d) for a in (-x, x) for b in (-y, y) for d in (-z, z)], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], m); o.location = c; o.rotation_euler = (0, ry, rz); return o
def cyl(c, r, h, m, n=24, r2=None): r2 = r if r2 is None else r2; V = [(r * math.cos(i / n * 6.2832), r * math.sin(i / n * 6.2832), -h / 2) for i in range(n)] + [(r2 * math.cos(i / n * 6.2832), r2 * math.sin(i / n * 6.2832), h / 2) for i in range(n)]; o = mesh('cyl', V, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))], m); o.location = c; return o
def light(kind, loc, col, power, to=None, size=.1, spot=90, blend=.6, sy=None):
    d = bpy.data.lights.new('l', kind); d.color = lin(col)[:3]; d.energy = power; o = bpy.data.objects.new('l', d); sc.collection.objects.link(o); o.location = loc; o.visible_camera = False
    if kind == 'AREA': d.size = size; d.shape = 'RECTANGLE'; d.size_y = sy or size
    else: d.shadow_soft_size = size
    if kind == 'SPOT': d.spot_size = D2(spot); d.spot_blend = blend
    if to: import mathutils; o.rotation_euler = (mathutils.Vector(to) - mathutils.Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o
def g2r(p):   # точка гри (см) → кімната (м)
    a = D2(YAW); x, y, z = p[0] / 100, p[1] / 100, p[2] / 100; return (x * math.cos(a) + z * math.sin(a), x * math.sin(a) - z * math.cos(a), y)

# ── стіни, підлога, стеля ──
wall = mat('wall', tex='plaster' if os.path.exists(MA + 'plaster_color.png') else 'concrete', size=2.2, mul=.42, rough=.85); brick = mat('brick', tex='brick', size=1.9, mul=.55, rough=.9); floor = mat('floor', tex='floor', size=1.6, mul=.34, rough=.42); ceil_ = mat('ceil', '4a4640', .9)
trim = mat('trim', '2a2420', .45); wood = mat('wood', tex='wood', size=1.2, mul=.45, rough=.35); black = mat('black', '0d0d0e', .4); steel = mat('steel', '55585c', .35, 1.); leather = mat('leather', '3a1d12', .38); curtain = mat('curtain', '2b1c1a', .95)
XB, XF, YL, YR = 2.75, -2.1, 2.35, -2.6      # задня стіна, стіна за глядачем, ліва, права
WX0, WX1, WZ0, WZ1 = -2.05, 1.45, FL + .20, 1.62   # вікно майстерні на всю задню стіну, майже до підлоги: межі по Y (ліворуч +) і Z
box((XB + .1, (YL + WX1) / 2, (FL + CE) / 2), (.2, YL - WX1, CE - FL), brick); box((XB + .1, (YR + WX0) / 2, (FL + CE) / 2), (.2, WX0 - YR, CE - FL), brick); box((XB + .1, (WX0 + WX1) / 2, (FL + WZ0) / 2), (.2, WX1 - WX0, WZ0 - FL), brick); box((XB + .1, (WX0 + WX1) / 2, (WZ1 + CE) / 2), (.2, WX1 - WX0, CE - WZ1), brick)
box(((XB + XF) / 2, YL + .05, (FL + CE) / 2), (XB - XF, .1, CE - FL), wall); box((XF - .05, (YL + YR) / 2, (FL + CE) / 2), (.1, YL - YR, CE - FL), wall); box(((XB + XF) / 2, YR - .05, (FL + CE) / 2), (XB - XF, .1, CE - FL), wall)
box(((XB + XF) / 2, (YL + YR) / 2, FL - .05), (XB - XF, YL - YR, .1), floor); box(((XB + XF) / 2, (YL + YR) / 2, CE + .05), (XB - XF, YL - YR, .1), ceil_)
box(((XB + XF) / 2, YR + .012, FL + .06), (XB - XF, .024, .12), trim)
# сталева рама вікна: стійки й поперечки
nv = 6
for i in range(nv + 1): y = WX0 + (WX1 - WX0) * i / nv; box((XB + .03, y, (WZ0 + WZ1) / 2), (.06, .055 if i % 3 == 0 else .032, WZ1 - WZ0), black)
for i in range(5): z = WZ0 + (WZ1 - WZ0) * i / 4; box((XB + .03, (WX0 + WX1) / 2, z), (.06, WX1 - WX0, .05 if i in (0, 4) else .030), black)
for s, y in ((1, WX1 + .10), (-1, WX0 - .10)):                                                          # важкі штори складками
    V = []; F = []; n = 40
    for i in range(n + 1): u = i / n; yy = y + (u - .5) * .52; xx = XB - .10 + .030 * math.sin(u * 40) + .012 * math.sin(u * 17 + 1); V += [(xx, yy, FL + .02), (xx, yy, WZ1 + .30)]
    F = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)]; mesh('curtain', V, F, curtain)
# тумба праворуч: лампа з абажуром, пляшки, склянка
TX, TYY = 1.95, -1.72; box((TX, TYY, FL + .40), (.46, 1.10, .80), wood, .0); box((TX, TYY, FL + .815), (.50, 1.16, .03), wood)
for i, (y, r, h, c) in enumerate(((-.05, .036, .22, '2f3d1c'), (.05, .034, .25, '5a2c0c'), (.15, .040, .20, '1d2c33'), (.27, .032, .24, '47220a'))): m = mat('b%d' % i, c, .08); cyl((TX - .02 * (i % 2), TYY + y, FL + .83 + h / 2), r, h, m); cyl((TX - .02 * (i % 2), TYY + y, FL + .83 + h + .045), .013, .09, m)
cyl((TX + .02, TYY - .34, FL + .83 + .012), .075, .024, steel); cyl((TX + .02, TYY - .34, FL + 1.0), .010, .32, steel); shade = cyl((TX + .02, TYY - .34, FL + 1.24), .155, .19, mat('shade', 'd8b48a', .9), 40, .105)
door = box((XF + .02, .55, FL + 1.02), (.04, .86, 2.04), trim)      # двері за спиною
box((XB - .02, 1.72, .62), (.03, .52, .70), black); box((XB - .037, 1.72, .62), (.004, .44, .62), mat('pic', '4a4438', .7))   # картина на лівому простінку
# місто за вікном: ми високо, тож вулиці нижче обрію; окремі вогні кружальцями малює сама сцена (боке), тут — небо, заграва й темні квартали
sky = mesh('sky', [(9, -13, -9), (9, 13, -9), (9, 13, 11), (9, -13, 11)], [(0, 1, 2, 3)], mat('sky', '000000', 1.))
st = sky.data.materials[0].node_tree; sb = next(n for n in st.nodes if n.type == 'BSDF_PRINCIPLED'); g_ = st.nodes.new('ShaderNodeNewGeometry'); sx = st.nodes.new('ShaderNodeSeparateXYZ'); st.links.new(g_.outputs['Position'], sx.inputs[0]); mr = st.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -6.; mr.inputs['From Max'].default_value = 7.; st.links.new(sx.outputs[2], mr.inputs[0]); rp = st.nodes.new('ShaderNodeValToRGB'); st.links.new(mr.outputs[0], rp.inputs[0]); st.links.new(rp.outputs[0], sb.inputs['Emission Color']); R_ = random.Random(12)
rp.color_ramp.elements[0].position = 0.; rp.color_ramp.elements[1].position = 1.; e_ = rp.color_ramp.elements.new(.42); e2_ = rp.color_ramp.elements.new(.52)
bl = [mat('bl%d' % i, '000000', 1., emit='ffffff', power=1.) for i in range(4)]
for i in range(26): y = -12 + 24 * (i + R_.random()) / 26; w_ = R_.uniform(.5, 1.5); h_ = R_.uniform(-2.2, .9) if i % 5 else R_.uniform(1., 3.2); box((8.9, y, (h_ - 9) / 2), (.02, w_, h_ + 9), bl[i % 4])
M = {}
table = [box((.21, 0, TY - .03), (1.14, 1.50, .06), mat('table', tex='wood', size=1.5, mul=.62, rough=.38))]
for x in (-.28, .70):
    for y in (-.66, .66): table.append(box((x, y, (FL + TY) / 2), (.07, .07, TY - FL), wood))
def see(on):   # стіл видно лише на знімку для відблисків; на фоні його малює сцена, але тінь на підлозі лишається
    for o in table: o.visible_camera = on

# ── світло набору (rev2_sets.py): sky — небо внизу, вгорі й сила; moon — ліхтар з вулиці, prac — лампа на тумбі, warm — слабке тепле світло з дверей за глядачем ──
def setup(k):
    S = SET[k]
    for o in [o for o in bpy.data.objects if o.get('L')]: bpy.data.objects.remove(o)
    L = []; e = lambda m, c, p: (setattr(next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Emission Color'], 'default_value', lin(c)), setattr(next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Emission Strength'], 'default_value', p))
    q_ = sorted(rp.color_ramp.elements, key=lambda a: a.position); [setattr(a, 'color', lin(c)) for a, c in zip(q_, S['sky'][:4])]; sb.inputs['Emission Strength'].default_value = S['sky'][4]; [e(m, S['sky'][0], S['sky'][4] * k2) for m, k2 in zip(bl, (.25, .40, .16, .55))]
    L.append(light('SPOT', (7., 2.6, 3.6), S['moon'][0], S['moon'][1] * 10, to=(1.2, -.3, -.5), size=.10, spot=40, blend=.3))
    L.append(light('POINT', (TX + .02, TYY - .34, FL + 1.24), S['prac'][0], S['prac'][1], size=.03)); L.append(light('AREA', (-1.8, .55, .35), *S['warm'], to=(0, 0, -.1), size=.8, sy=1.6))
    q = S['lamp']; L.append(light('SPOT', g2r(q['at']), 'ffffff', q['power'] * 9.87, to=g2r([q['at'][i] + q['dir'][i] * 30 for i in range(3)]), size=.06, spot=2 * math.degrees(math.acos(q['cos'])), blend=.35)); L[-1].data.color = q['col']; fl = light('POINT', g2r((23, 1.6, 0)), 'ffb060', 0, size=.05); fl.name = 'flash'; L.append(fl)
    for o in L: o['L'] = 1
    return L, fl

# ── знімок ──
sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences
for t in ('OPTIX', 'CUDA'):
    try: pr.compute_device_type = t; pr.get_devices(); [setattr(d, 'use', d.type == t) for d in pr.devices]; sc.cycles.device = 'GPU'; break
    except Exception as e: print(e)
sc.cycles.samples = SPP; sc.cycles.use_denoising = True; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = .03; sc.cycles.max_bounces = 6; sc.cycles.sample_clamp_indirect = 6; sc.cycles.caustics_reflective = False; sc.render.use_persistent_data = True
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs[0].default_value = (0, 0, 0, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.clip_start = .02
def shot(path, pano=True, wh=None):
    import OpenImageIO as oiio; sc.render.resolution_x, sc.render.resolution_y = wh or (W, W // 2); sc.render.resolution_percentage = 100; s = sc.render.image_settings
    if hasattr(s, 'media_type'): s.media_type = 'IMAGE'
    s.file_format = 'OPEN_EXR'; s.color_depth = '32'; s.color_mode = 'RGB'; f = path + '.exr'; sc.render.filepath = f; bpy.ops.render.render(write_still=True); q = oiio.ImageInput.open(f); sp = q.spec(); a = np.asarray(q.read_image(0, 0, 0, 3, 'float')).reshape(sp.height, sp.width, 3); q.close(); os.remove(f); np.save(path + '.npy', a.astype(np.float32)); print('%s: середнє %.4f, 99 %% %.3f, %.0f с' % (os.path.basename(path), a.mean(), np.percentile(a, 99), time.time() - t0), flush=True); return a
os.makedirs(OUT, exist_ok=True)
for k in SETS:
    L, fl = setup(k); cam.data.type = 'PANO'
    for h in (cam.data, getattr(cam.data, 'cycles', None)):
        try: h.panorama_type = 'EQUIRECTANGULAR'
        except Exception: pass
    cam.location = (0, 0, .01); cam.rotation_euler = (D2(90), 0, D2(-90 + YAW)); see(True); fl.data.energy = 0; shot(OUT + '/' + k + '_env')
    see(False); shot(OUT + '/' + k + '_back')
    for o in L: o.hide_render = o.name[:5] != 'flash'
    sb.inputs['Emission Strength'].default_value = 0; [setattr(next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Emission Strength'], 'default_value', 0) for m in bl]; fl.data.energy = 60; shot(OUT + '/' + k + '_flash')
    for o in L: o.hide_render = False
    if VIEW: fl.data.energy = 0; setup(k); see(True); cam.data.type = 'PERSP'; cam.data.lens = 26; cam.location = (-1.6, .5, .55); import mathutils; cam.rotation_euler = (mathutils.Vector((1.2, -.2, -.1)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); shot(OUT + '/' + k + '_view', wh=(1280, 720))
print('готово за %.0f с' % (time.time() - t0))
