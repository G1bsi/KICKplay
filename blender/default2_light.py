# default2_light.py — справжнє світло для барабана «Дефолт»: Cycles рахує, скільки світла (прямого й відбитого) лягає на нерухомі місця сцени.
#   E:/Blender/blender.exe --background --threads 6 --python blender/default2_light.py -- <робоча тека> [--spp 384]
#   python blender/default2_light.py <робоча тека> <public/default2/light.webp>      — другий крок: згладити й запакувати
# Барабан крутиться, а світло стоїть, тому карта прив'язана не до табличок, а до кута й висоти на циліндрі: табличка, під'їжджаючи, входить у світло.
# Розкладка однієї сцени 256×256 (дві одна під одною: один барабан, два барабани); рядки знизу вгору:
#   0–63 обід (кут −90…90°, висота від низу нижнього до верху верхнього кільця) · 64–127 кришка (кут −180…180°, радіус 0…R1) · 128–191 полиця (x −9…9, z −5.6…край)
#   192–223 стіна (x, y від полиці до балки + .3) · 224–239 торець полиці (y −1.2…0) · 240–255 торець балки (0…1.2)
import sys, math, os
import numpy as np
N = 256; R0 = 1.34 / 2 / math.tan(math.pi / 22); R1 = R0 + .14
LOOK = [dict(H=1.36, gap=.60, floor=.95, lint=.42), dict(H=.94, gap=.44, floor=.36, lint=.36)]      # ті самі числа, що LOOK у public/default2/scene.js
try: import bpy
except ImportError: bpy = None

def bake(work, spp):
    import mathutils
    for q, K in enumerate(LOOK):
        bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = spp; sc.cycles.use_denoising = False
        try:
            p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices(); [setattr(d, 'use', d.type == 'OPTIX') for d in p.devices]; sc.cycles.device = 'GPU'
        except Exception as e: print('без відеокарти:', e)
        H = K['H']; yT = H / 2 + .21; yB = -H / 2 - .27; yF = yB - .05; yL = yT + K['gap']; zF = R0 + K['floor']; zL = R0 + K['lint']
        P = lambda x, y, z: (x, -z, y)                       # осі гри (y вгору, глядач на +z) → осі Blender
        V, F, U, M = [], [], [], []
        def sheet(nu, nv, pos, u0, u1, v0, v1, mat, flip=False):      # клаптик поверхні + його місце в карті
            b = len(V)
            for j in range(nv + 1):
                for i in range(nu + 1): V.append(P(*pos(i / nu, j / nv))); U.append((u0 + (u1 - u0) * i / nu, v0 + (v1 - v0) * j / nv))
            for j in range(nv):
                for i in range(nu): a = b + j * (nu + 1) + i; f = (a, a + 1, a + nu + 2, a + nu + 1); F.append(f[::-1] if flip else f); M.append(mat)
        rows = lambda a, b: (a / N, b / N); span = yT - yB; fy = lambda y: (y - yB) / span * 64
        cyl = lambda r, y0, y1: (lambda u, v: ((lambda t: (r * math.sin(t), y0 + (y1 - y0) * v, r * math.cos(t)))((u - .5) * math.pi)))
        for r, a, b, m in ((R1, yB, yB + .22, 1), (R0, yB + .22, yT - .16, 0), (R1, yT - .16, yT, 1)): sheet(96, 6, cyl(r, a, b), 0, 1, *rows(fy(a), fy(b)), m)
        for a, b, y, m in ((0, 1.38, yT + .19, 1), (1.38, 4.35, yT - .08, 1), (4.35, R1, yT, 1)):
            sheet(96, 8, lambda u, v, a=a, b=b, y=y: ((a + (b - a) * v) * math.sin((u - .5) * 2 * math.pi), y, (a + (b - a) * v) * math.cos((u - .5) * 2 * math.pi)), 0, 1, *rows(64 + a / R1 * 64, 64 + b / R1 * 64), m, True)
        sheet(48, 24, lambda u, v: ((u - .5) * 18, yF, -5.6 + (zF + 5.6) * v), 0, 1, *rows(128, 192), 2, True)
        sheet(48, 12, lambda u, v: ((u - .5) * 18, yF + (yL + .3 - yF) * v, -5.6), 0, 1, *rows(192, 224), 3)
        sheet(48, 6, lambda u, v: ((u - .5) * 18, yF - 1.2 * (1 - v), zF), 0, 1, *rows(224, 240), 2)
        sheet(48, 6, lambda u, v: ((u - .5) * 18, yL + 1.2 * v, zL), 0, 1, *rows(240, 256), 2)
        me = bpy.data.meshes.new('set'); me.from_pydata(V, [], F); uv = me.uv_layers.new(name='uv'); me.polygons.foreach_set('material_index', M)
        for lp in me.loops: uv.data[lp.index].uv = U[lp.vertex_index]
        ob = bpy.data.objects.new('set', me); sc.collection.objects.link(ob); img = bpy.data.images.new('L', N, N, alpha=False, float_buffer=True)
        def mat(name, c, rough=.6, metal=0):
            m = bpy.data.materials.new(name); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
            t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; m.node_tree.nodes.active = t; return m
        for m in (mat('emal', (.10, .10, .10)), mat('stal', (.30, .30, .30)), mat('horih', (.12, .075, .05)), mat('stina', (.42, .40, .37))): me.materials.append(m)
        # корпус: стеля ніші (низ балки) й вилка язичка — лише затуляють світло; самі в карту не потрапляють
        def box(x0, x1, y0, y1, z0, z1, m):
            c = [P(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]; b = bpy.data.meshes.new('b'); b.from_pydata(c, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]); o = bpy.data.objects.new('b', b); sc.collection.objects.link(o); b.materials.append(m)
        dark = bpy.data.materials.new('temne'); dark.use_nodes = True
        box(-9, 9, yL, yL + .06, -5.6, zL - .01, me.materials[2]); box(-.17, .17, yL - .17, yL - .01, R0 - .16, R0 + .16, me.materials[1])
        def area(name, loc, to, sx, sy, W, c, spread=math.pi):
            l = bpy.data.lights.new(name, 'AREA'); l.shape = 'RECTANGLE'; l.size = sx; l.size_y = sy; l.energy = W; l.color = c; l.spread = spread; o = bpy.data.objects.new(name, l); sc.collection.objects.link(o); o.location = P(*loc); d = mathutils.Vector(P(*to)) - mathutils.Vector(P(*loc)); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        area('holovna', (-1.1, 5.0, R0 + 4.6), (0, -.1, R0 - .3), 4.6, 1.5, 250, (1, .95, .88), math.radians(120))        # головна: м'яка, спереду згори, трохи ліворуч; до країв згасає сама
        area('nisha', (0, yL - .02, R0 - 2.4), (0, yL - 1.6, R0 - 3.6), 9.5, .3, 900, (1, .80, .58))                            # тепла смуга всередині ніші: освітлює кришку барабана й стіну
        area('zapovnennia', (0, 1.6, R0 + 9), (0, 0, 0), 9, 5, 90, (.80, .90, 1))                                       # слабке холодне заповнення від «зали»
        w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.004, .0045, .005, 1)
        bpy.context.view_layer.objects.active = ob; ob.select_set(True); sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = False; sc.render.bake.margin = 3
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}); a = np.empty(N * N * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(N, N, 4)[..., :3]; np.save(os.path.join(work, f'light{q}.npy'), a)
        print('СВІТЛО', q, 'табличка в центрі', a[34, 128], 'на 60°', a[34, 128 + 85], 'кришка спереду', a[124, 128], 'стіна', a[208, 128], 'полиця край', a[189, 128], 'торець', a[236, 128], 'балка', a[244, 128])

def pack(work, out):
    from PIL import Image
    A = []
    for q in range(2):
        a = np.load(os.path.join(work, f'light{q}.npy')); b = a.copy()
        for r0, r1 in ((0, 64), (64, 128), (128, 192), (192, 224), (224, 240), (240, 256)):      # шум прибираємо в межах кожного клаптика
            s = a[r0:r1]
            for _ in range(3): e = np.pad(s, ((1, 1), (1, 1), (0, 0)), 'edge'); s = (e[1:-1, 1:-1] * 4 + (e[:-2, 1:-1] + e[2:, 1:-1]) * (1 if r1 - r0 > 20 else .5) + (e[1:-1, :-2] + e[1:-1, 2:]) * 2) / (4 + 4 + (2 if r1 - r0 > 20 else 1))
            b[r0:r1] = s
        A.append(b)
    L = np.concatenate(A, 0); m = float(L.max()); im = (np.sqrt(np.clip(L / 4, 0, 1)) * 255 + .5).astype(np.uint8); Image.fromarray(im).save(out, quality=94, method=6); print('найбільше', m, 'файл', os.path.getsize(out)); Image.fromarray(im[::-1]).resize((768, 1536)).save(os.path.join(work, 'light_view.png'))

if bpy: a = sys.argv[sys.argv.index('--') + 1:]; bake(a[0], int(a[a.index('--spp') + 1]) if '--spp' in a else 384)
elif __name__ == '__main__': pack(sys.argv[1], sys.argv[2])
