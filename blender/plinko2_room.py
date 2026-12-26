"""blender/plinko2_room.py — кімната перед дошкою, яку видно у відблисках кілочків, рами й шарика (Cycles, панорама).
     E:/Blender/blender.exe --background --threads 6 --python blender/plinko2_room.py -- <тека роботи> [семплів]
   Осі — як у грі: x праворуч, y вгору, z від дошки до глядача. Камера стоїть біля дошки й дивиться в кімнату. Лампу над дошкою рахує шейдер, тут її немає."""
import bpy, sys, math, random, numpy as np, mathutils
A = sys.argv[sys.argv.index('--') + 1:]; W = A[0]; SPP = int(A[1]) if len(A) > 1 else 128
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; C = S.cycles
try:
    P = bpy.context.preferences.addons['cycles'].preferences; P.compute_device_type = 'OPTIX'; P.get_devices(); [setattr(d, 'use', d.type == 'OPTIX') for d in P.devices]; C.device = 'GPU'
except Exception as e: print('GPU:', e)
C.samples = SPP; C.use_denoising = True; C.max_bounces = 6
def mat(c, r=.6, e=0):
    m = bpy.data.materials.new('m'); m.use_nodes = True; n = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); n.inputs['Base Color'].default_value = (*c, 1); n.inputs['Roughness'].default_value = r
    if e: n.inputs['Emission Color'].default_value = (*c, 1); n.inputs['Emission Strength'].default_value = e
    return m
def box(x0, x1, y0, y1, z0, z1, m): bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); o = bpy.context.object; o.scale = (x1 - x0, y1 - y0, z1 - z0); o.data.materials.append(m); return o
random.seed(3); wall = mat((.20, .17, .14)); floor = mat((.16, .10, .06), .35); ceil = mat((.12, .11, .10)); wood = mat((.24, .13, .06), .45); dark = mat((.03, .03, .032), .4)
D = 70; box(-46, 46, -14, -13, -4, D, floor); box(-46, 46, 48, 49, -4, D, ceil); box(-47, -46, -14, 49, -4, D, wall); box(46, 47, -14, 49, -4, D, wall); box(-46, 46, -14, 49, D, D + 1, wall)
for z in range(6, 70, 13): box(-46, 46, 44, 48, z, z + 2.2, wood)                                                           # балки стелі
cool = mat((.46, .66, 1.), 1, 7.5)                                                                                           # велике вікно ліворуч — холодні сутінки
for i in range(3):
    for j in range(2): box(-46, -45.6, 4 + j * 15, 17.5 + j * 15, 12 + i * 12.5, 23.2 + i * 12.5, cool)
warm = mat((1., .62, .30), 1, 14); neon = mat((1., .86, .68), 1, 9)
for x in (-20, 20): box(x - 7, x + 7, 40.5, 41, 34, 36, neon)                                                                 # світильники вглибині
box(10, 40, 0, 1.2, 50, 62, wood); box(24, 27, 6, 9.6, 54, 57, warm); box(25.2, 25.8, 1.2, 6, 55.2, 55.8, dark)              # верстак із настільною лампою
box(30, 45.5, -13, 26, 24, 30, dark); [box(30.5, 45, y, y + 5.4, 23.6, 24.4, mat([(.30, .06, .03), (.10, .16, .20), (.25, .2, .1)][i % 3])) for i, y in enumerate(range(-11, 24, 7))]      # шафа з ящиками
box(-8, 8, -13, 22, D - .6, D, mat((.10, .055, .03), .4)); box(-6.6, 6.6, 7, 20, D - .8, D - .5, mat((1., .78, .52), 1, 2.6))                       # двері зі світлом із коридору
for i in range(7): x = random.uniform(-34, 34); box(x, x + random.uniform(3, 7), -13, random.uniform(-9, 2), 58, 66, random.choice([wood, dark, wall]))
def area(loc, at, s, col, p): d = bpy.data.lights.new('a', 'AREA'); d.size = s; d.color = col; d.energy = p; o = bpy.data.objects.new('a', d); S.collection.objects.link(o); o.location = loc; o.rotation_euler = (mathutils.Vector(at) - mathutils.Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = False
area((0, 42, 14), (0, 0, 20), 12, (1, .8, .56), 30000); area((-44, 20, 30), (20, 0, 30), 20, (.46, .66, 1), 9000)
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; next(x for x in w.node_tree.nodes if x.type == 'BACKGROUND').inputs[0].default_value = (.01, .01, .012, 1)
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); S.collection.objects.link(cam); S.camera = cam; cam.location = (0, 11, 1.5); cd.type = 'PANO'
try: cd.panorama_type = 'EQUIRECTANGULAR'
except Exception: cd.cycles.panorama_type = 'EQUIRECTANGULAR'
cam.rotation_euler = mathutils.Matrix(((-1, 0, 0), (0, 1, 0), (0, 0, -1))).to_euler()                                       # дивиться в +z, угору +y (праворуч у кадрі — −x, у пакуванні віддзеркалюємо)
S.render.resolution_x = 1024; S.render.resolution_y = 512; S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'; S.render.filepath = W + '/room.exr'; bpy.ops.render.render(write_still=True)
im = bpy.data.images.load(S.render.filepath); a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], 4)[::-1, ::-1, :3]; np.save(W + '/room.npy', a); print('ГОТОВО', a.mean((0, 1)), a.max())
