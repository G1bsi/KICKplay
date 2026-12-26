"""blender/stake2_tick.py — малюнки карток вибору в «Крейзи» (stake2/tick.webp): золоте «x2», башня, два кубики, дві карти.
     E:/Blender/blender.exe -b --threads 6 --python blender/stake2_tick.py -- <тека виходу> [зразків] [які]
   Вихід: tick_x2.png, tick_tower.png, tick_dice.png, tick_cards.png (1024×564, без написів); у tick.webp їх складає stake2_pack.py / рядок у кінці журналу.
   Контур «x2» — modes/work/x2.json (обведений зі шрифту сайту). Осі: x праворуч, z вгору, глядач на −y."""
import bpy, bmesh, sys, math, json, os
from mathutils import Vector, Matrix
A = sys.argv[sys.argv.index('--') + 1:]; OUT = A[0]; SPP = int(A[1]) if len(A) > 1 else 96; WHICH = A[2].split(',') if len(A) > 2 else ['x2', 'tower', 'dice', 'cards']
HERE = os.path.dirname(os.path.abspath(__file__)); CARDS = os.path.join(HERE, '..', 'public', 'stake2', 'cards'); X2 = 'E:/KICKplay-work/modes/work/x2.json'
pi = math.pi
def lin(h): return [((c / 12.92) if c <= .04045 else ((c + .055) / 1.055) ** 2.4) for c in [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]] + [1]

def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; C = S.cycles; C.samples = SPP; C.use_denoising = True; C.max_bounces = 6
    try:
        P = bpy.context.preferences.addons['cycles'].preferences; P.compute_device_type = 'OPTIX'; P.get_devices(); [setattr(d, 'use', d.type == 'OPTIX') for d in P.devices]; C.device = 'GPU'
    except Exception as e: print('CPU', e)
    S.render.resolution_x, S.render.resolution_y = 1024, 564; S.view_settings.view_transform = 'Standard'; S.view_settings.look = 'None'
    w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.10, .09, .09, 1); bg.inputs[1].default_value = 1
    cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); S.collection.objects.link(cam); S.camera = cam; cd.sensor_width = 36; cd.lens = 90; cam.location = (0, -9.2, 1.55); look(cam, (0, 0, .86)); return S
def look(o, at): o.rotation_euler = (Vector(at) - Vector(o.location)).to_track_quat('-Z', 'Y').to_euler()
def light(p, at, size, watt, col=(1, 1, 1), kind='AREA', **k):
    d = bpy.data.lights.new('l', kind); d.energy = watt; d.color = col[:3]
    if kind == 'AREA': d.shape = 'DISK'; d.size = size
    for a, b in k.items(): setattr(d, a, b)
    o = bpy.data.objects.new('l', d); bpy.context.scene.collection.objects.link(o); o.location = p; look(o, at); return o
def mat(col, ro=.4, metal=0, em=None, es=0, coat=0, img=None):
    m = bpy.data.materials.new('m'); m.use_nodes = True; t = m.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); I = b.inputs
    I['Base Color'].default_value = lin(col); I['Roughness'].default_value = ro; I['Metallic'].default_value = metal
    if coat: I['Coat Weight'].default_value = coat; I['Coat Roughness'].default_value = .08
    if em: I['Emission Color'].default_value = lin(em); I['Emission Strength'].default_value = es
    if img: n = t.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(img); t.links.new(n.outputs[0], I['Base Color'])
    return m
def obj(bm, m, M=None, bev=0, seg=3, smooth=True):
    me = bpy.data.meshes.new('o'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('o', me); bpy.context.scene.collection.objects.link(o); [me.materials.append(x) for x in (m if isinstance(m, list) else [m])]
    if M is not None: o.matrix_world = M
    if bev: d = o.modifiers.new('b', 'BEVEL'); d.width = bev; d.segments = seg; d.limit_method = 'ANGLE'; d.angle_limit = .6; d.harden_normals = False
    if smooth: [setattr(f, 'use_smooth', True) for f in me.polygons]; d = o.modifiers.new('w', 'WEIGHTED_NORMAL')
    return o
def box(x, y, z, sx, sy, sz, m, bev=.02, M=None):
    b = bmesh.new(); bmesh.ops.create_cube(b, size=1); b.transform(Matrix.Translation((x, y, z)) @ Matrix.Diagonal((sx, sy, sz, 1))); return obj(b, m, M, bev)
def stage(col, dark):
    """суцільний фон: підлога, що плавно переходить у стіну"""
    b = bmesh.new(); pr = [(-8, 0), (1.2, 0)] + [(1.2 + 1.6 * math.sin(a), 1.6 - 1.6 * math.cos(a)) for a in [pi / 2 * i / 16 for i in range(1, 17)]] + [(2.8, 9)]; R = [[b.verts.new((x, y, z)) for x in (-9, 9)] for y, z in pr]
    for p, q in zip(R, R[1:]): b.faces.new([p[0], p[1], q[1], q[0]])
    m = mat(dark, .9); next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Specular IOR Level'].default_value = 0; obj(b, m); c = lin(col)
    # сяйво кольору картки на стіні за предметом; ключове світло згори ліворуч; контрове — кольором картки; велике м'яке спереду — відбиток для золота
    b = bmesh.new(); b.faces.new([b.verts.new(p) for p in [(-7, -12, -1.2), (7, -12, -1.2), (7, -12, 6), (-7, -12, 6)]]); obj(b, mat('#000000', 1, em='#ffe9c8', es=1.25))      # екран за камерою: його бачить лише відбиток у золоті
    light((.8, .9, 1.0), (.8, 2.8, 1.15), .7, 60, c); light((-1.6, .6, 2.6), (-1.0, 2.8, .9), .8, 22, c); light((-3.0, -3.4, 4.4), (.6, 0, .8), 1.6, 300, (1, .94, .86)); light((3.4, 1.4, 2.6), (.7, 0, .9), 1.0, 190, [.45 + .55 * v for v in c[:3]]); light((.2, -6.5, 4.8), (.6, 0, .8), 4.5, 210, (1, .96, .9)); light((4.2, -4.5, .9), (.7, 0, .8), 2.6, 80, (.85, .9, 1))

GOLD = dict(col='#e9ab3a', ro=.20, metal=1)
def x2():
    stage('#18e07c', '#04552f'); L = json.load(open(X2)); cu = bpy.data.curves.new('x', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = .20; cu.bevel_depth = .035; cu.bevel_resolution = 4
    for p in L:
        s = cu.splines.new('POLY'); s.points.add(len(p) - 1); s.use_cyclic_u = True
        for q, (x, y) in zip(s.points, p): q.co = (x * 1.62, y * 1.62, 0, 1)
    o = bpy.data.objects.new('x', cu); bpy.context.scene.collection.objects.link(o); cu.materials.append(mat(**GOLD)); bpy.context.view_layer.update(); lo = min(v[1] for v in o.bound_box); o.matrix_world = Matrix.Translation((.40, .1, .10 - lo)) @ Matrix.Rotation(math.radians(-14), 4, 'Z') @ Matrix.Rotation(pi / 2 - .13, 4, 'X')
def tower():
    stage('#a04dff', '#5a1aa6'); wall = mat('#7d4be0', .45, coat=.3); trim = mat(**GOLD); roof = mat('#e2a12c', .3, 0, coat=.5); win = mat('#ffcf6a', .5, em='#ffb040', es=7); dk = mat('#2a1460', .5); T = Matrix.Translation((.86, .15, -.04)) @ Matrix.Rotation(math.radians(-24), 4, 'Z') @ Matrix.Scale(.78, 4)
    def B(x, y, z, sx, sy, sz, m, bev=.02): return box(x, y, z, sx, sy, sz, m, bev, T)
    B(0, 0, .05, 1.06, 1.06, .10, trim, .025); z = .10
    for i, (w, h) in enumerate([(.90, .50), (.80, .44), (.70, .40)]):
        B(0, 0, z + h / 2, w, w, h, wall, .03)
        for a in range(2):
            R = T @ Matrix.Rotation(a * pi / 2, 4, 'Z')
            n = 1 if i == 0 else 2
            for k in range(n):
                x = 0 if n == 1 else (k - .5) * w * .46; ww = .24 if n == 1 else .15; hh = h * (.72 if n == 1 else .52); zz = z + (hh / 2 + .01 if n == 1 else h * .5)
                box(x, -w / 2 - .004, zz, ww + .06, .03, hh + .06, trim, .012, R); box(x, -w / 2 - .014, zz, ww, .035, hh, win, .008, R)
        z += h; B(0, 0, z + .03, w + .12, w + .12, .06, trim, .02); z += .06
    b = bmesh.new(); bmesh.ops.create_cone(b, segments=4, radius1=.66, radius2=.02, depth=.52, cap_ends=True); b.transform(Matrix.Translation((0, 0, z + .26)) @ Matrix.Rotation(pi / 4, 4, 'Z')); obj(b, roof, T, .02, smooth=False)
    b = bmesh.new(); bmesh.ops.create_uvsphere(b, u_segments=24, v_segments=16, radius=.055); b.transform(Matrix.Translation((0, 0, z + .55))); obj(b, trim, T)
def dice():
    stage('#ff9a2e', '#a04a04'); red = mat('#f3ecdf', .2, coat=.5); iv = mat('#b30d18', .3); s = .80
    def die(M, faces):
        box(0, 0, 0, s, s, s, red, .085, M)
        for (ax, sg), v in faces.items():
            for a, c in {1: [(0, 0)], 2: [(-1, -1), (1, 1)], 3: [(-1, -1), (0, 0), (1, 1)], 4: [(-1, -1), (1, 1), (-1, 1), (1, -1)], 5: [(-1, -1), (1, 1), (-1, 1), (1, -1), (0, 0)], 6: [(-1, -1), (1, 1), (-1, 1), (1, -1), (-1, 0), (1, 0)]}[v]:
                b = bmesh.new(); bmesh.ops.create_uvsphere(b, u_segments=24, v_segments=12, radius=.086 if v > 1 else .12); b.transform(Matrix.Diagonal((1, 1, .10, 1))); R = {0: Matrix.Rotation(pi / 2, 4, 'Y'), 1: Matrix.Rotation(pi / 2, 4, 'X'), 2: Matrix.Identity(4)}[ax]; n = Vector((0, 0, 0)); n[ax] = sg * (s / 2); obj(b, iv, M @ Matrix.Translation(n) @ R @ Matrix.Translation((a * .212, c * .212, 0)))
    F = lambda a, b, c: {(1, -1): a, (0, 1): b, (0, -1): b, (2, 1): c}
    die(Matrix.Translation((.50, -.1, s / 2)) @ Matrix.Rotation(math.radians(28), 4, 'Z'), F(5, 3, 6)); die(Matrix.Translation((1.32, .30, s / 2 + .27)) @ Matrix.Rotation(math.radians(-32), 4, 'Z') @ Matrix.Rotation(math.radians(38), 4, 'Y') @ Matrix.Rotation(math.radians(-22), 4, 'X'), F(6, 2, 4))
def cards():
    stage('#2f9bff', '#0a3aa0'); W, H = .98, 1.41
    def card(img, x, y, z, rz, ry, k=1):
        pts = []; r = .075
        for cx, cy, a0 in [(W / 2 - r, H / 2 - r, 0), (-W / 2 + r, H / 2 - r, 90), (-W / 2 + r, -H / 2 + r, 180), (W / 2 - r, -H / 2 + r, 270)]: pts += [(cx + r * math.cos(math.radians(a0 + 90 * i / 8)), cy + r * math.sin(math.radians(a0 + 90 * i / 8))) for i in range(9)]
        b = bmesh.new(); f = b.faces.new([b.verts.new((p[0], p[1], 0)) for p in pts]); uv = b.loops.layers.uv.new('u')
        for l in f.loops: l[uv].uv = (l.vert.co.x / W + .5, l.vert.co.y / H + .5)
        ex = bmesh.ops.extrude_face_region(b, geom=[f]); [setattr(v.co, 'z', -.012) for v in ex['geom'] if isinstance(v, bmesh.types.BMVert)]; bmesh.ops.recalc_face_normals(b, faces=b.faces)
        obj(b, mat('#ffffff', .32, img=img, coat=.2), Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(ry), 4, 'Z') @ Matrix.Rotation(math.radians(-7), 4, 'X') @ Matrix.Rotation(pi / 2, 4, 'X') @ Matrix.Rotation(math.radians(rz), 4, 'Z'), smooth=False)
    card(os.path.join(CARDS, '6_0.webp'), .62, .32, .84, 13, 10); card(os.path.join(CARDS, '11_1.webp'), 1.16, -.05, .80, -9, -14)
for n in WHICH:
    S = scene(); {'x2': x2, 'tower': tower, 'dice': dice, 'cards': cards}[n](); S.render.filepath = os.path.join(OUT, 'tick_' + n + '.png'); bpy.ops.render.render(write_still=True)
