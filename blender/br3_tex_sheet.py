# br3_tex_sheet.py — показовий аркуш матеріалів br3: 21 матеріал на колонах зі справжнім рельєфом, сонце й небо гри, без тексту.
#   bash …/bl.sh blender/br3_tex_sheet.py [--w 1600] [--spp 96] [--out файл.png] [--only brick,planks]
# Кожна колона — півциліндр ⌀ 1 м заввишки 1,35 м (розгортка 1,57 м), тож малюнок не розтягнуто; сітка зсунута за картою висоти майстра (мм у <назва>.json).
import bpy, sys, os, json, math
import numpy as np
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; opt = lambda k, v: A[A.index(k) + 1] if k in A else v
BR = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art'; M = BR + '/walls/master/'; W, SPP, OUT = int(opt('--w', 1600)), int(opt('--spp', 96)), opt('--out', BR + '/walls/sheet.png'); only = [q for q in opt('--only', '').split(',') if q]
# рядки згори вниз; числа — зсув малюнка (м по розгортці, м угору), щоб на видноті був цікавий шматок
ROWS = [[('brick', .3, 0), ('planks', .1, 0), ('plaster', .5, .2), ('slate', .1, .1), ('brickw', .2, .1), ('planksp', 0, .2), ('concrete', .5, .3)],
        [('tiles', .1, .1), ('plasterl', .4, .1), ('corr', .1, 0), ('wood', 0, 0), ('paint2', .3, .2), ('oldwood', 0, 0), ('seam', .1, .2)],
        [('floor', .1, .3), ('barrel', 0, 0), ('wallpaper', .1, .2), ('iron', 0, 0), ('lino', .1, .1), ('ceil', .2, .9), ('pwood', 0, 0)]]
exec(open(BR + '/look.py', encoding='utf-8').read())
bpy.ops.wm.read_factory_settings(use_empty=True); R, H, PX, PY = .5, 1.35, 1.145, 1.49; NU, NV = 560, 470
def img(path, data): i = bpy.data.images.load(path); i.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return i
def material(nm, j):
    m = bpy.data.materials.new(nm); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links; N.clear(); o = N.new('ShaderNodeOutputMaterial'); b = N.new('ShaderNodeBsdfPrincipled'); L.new(b.outputs[0], o.inputs[0]); uv = N.new('ShaderNodeUVMap')
    def tex(k, data): n = N.new('ShaderNodeTexImage'); n.image = img(M + nm + '_%s.png' % k, data); n.interpolation = 'Cubic'; L.new(uv.outputs[0], n.inputs[0]); return n.outputs[0]
    L.new(tex('color', False), b.inputs['Base Color']); L.new(tex('rough', True), b.inputs['Roughness'])
    if os.path.exists(M + nm + '_metal.png'): L.new(tex('metal', True), b.inputs['Metallic'])
    bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .55; bp.inputs['Distance'].default_value = j['height_max'] - j['height_min']; L.new(tex('height', True), bp.inputs['Height']); L.new(bp.outputs[0], b.inputs['Normal']); return m
def height(nm, j):                                       # карта висоти як масив, рядок 0 — низ
    i = img(M + nm + '_height.png', True); w, h = i.size; a = np.empty(w * h * 4, 'f4'); i.pixels.foreach_get(a); return a.reshape(h, w, 4)[..., 0] * (j['height_max'] - j['height_min']) + j['height_min']
def column(nm, x, z, du, dv):
    j = json.load(open(M + nm + '.json')); S = j['size']; h = height(nm, j); n = h.shape[0]; t = np.linspace(-math.pi / 2, math.pi / 2, NU + 1); v = np.linspace(0, H, NV + 1); T, V = np.meshgrid(t, v); U_ = (T * R + math.pi / 2 * R + du) / S; V_ = (V + dv) / S
    fx, fy = (U_ % 1) * n - .5, (V_ % 1) * n - .5; x0, y0 = np.floor(fx).astype(int), np.floor(fy).astype(int); a, b = fx - x0, fy - y0; g = lambda q, p: h[q % n, p % n]; d = (g(y0, x0) * (1 - a) + g(y0, x0 + 1) * a) * (1 - b) + (g(y0 + 1, x0) * (1 - a) + g(y0 + 1, x0 + 1) * a) * b; d = d - np.median(d)
    e = np.minimum(np.minimum(V, H - V) / .012, 1); r = R + np.clip(d, -.03, .05) * e - .010 * (1 - np.sqrt(np.clip(1 - (1 - e) ** 2, 0, 1)))          # край колони трохи скруглено
    P = np.stack([x + r * np.sin(T), -r * np.cos(T), z + V], -1).reshape(-1, 3); i = (np.arange(NV)[:, None] * (NU + 1) + np.arange(NU)[None]).ravel(); F = np.stack([i, i + 1, i + NU + 2, i + NU + 1], -1)
    c = len(P); cap = np.array([[x, 0, z + H - .010], [x, 0, z + .010]]); m = bpy.data.meshes.new(nm); m.vertices.add(c); m.vertices.foreach_set('co', P.astype('f4').ravel()); m.loops.add(F.size); m.loops.foreach_set('vertex_index', F.ravel().astype('i4')); m.polygons.add(len(F)); m.polygons.foreach_set('loop_start', np.arange(0, F.size, 4, dtype='i4')); m.polygons.foreach_set('loop_total', np.full(len(F), 4, 'i4')); l = m.uv_layers.new(name='UVMap'); l.data.foreach_set('uv', np.stack([U_.ravel()[F.ravel()], V_.ravel()[F.ravel()]], -1).astype('f4').ravel()); m.update(calc_edges=True); m.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    o = bpy.data.objects.new(nm, m); bpy.context.collection.objects.link(o); m.materials.append(material(nm, j))
    for zc, s in ((z + H - .011, 1), (z + .011, -1)): bpy.ops.mesh.primitive_circle_add(vertices=96, radius=R - .004, fill_type='NGON', location=(x, 0, zc)); bpy.context.object.data.materials.append(GREY)
def flat(nm, c, r): m = bpy.data.materials.new(nm); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; return m
GREY = flat('grey', (.06, .058, .055), .9); BACK = bpy.data.materials.new('back'); BACK.use_nodes = True      # тло без тіней: темне, трохи світліше посередині
_t = BACK.node_tree; _t.nodes.clear(); _o, _e, _g, _c, _r = [_t.nodes.new('ShaderNode' + q) for q in ('OutputMaterial', 'Emission', 'TexCoord', 'VectorMath', 'MapRange')]; _c.operation = 'LENGTH'; _r.inputs[2].default_value = 6.; _r.inputs[3].default_value = .052; _r.inputs[4].default_value = .010; _r.interpolation_type = 'SMOOTHSTEP'; _e.inputs[0].default_value = (1, .96, .91, 1)
_t.links.new(_g.outputs['Object'], _c.inputs[0]); _t.links.new(_c.outputs['Value'], _r.inputs[0]); _t.links.new(_r.outputs[0], _e.inputs[1]); _t.links.new(_e.outputs[0], _o.inputs[0])
nr, nc = len(ROWS), len(ROWS[0])
for r, row in enumerate(ROWS):
    for c, (nm, du, dv) in enumerate(row):
        if not only or nm in only: column(nm, (c - (nc - 1) / 2) * PX, ((nr - 1) / 2 - r) * PY - H / 2, du, dv)
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 3, 0), rotation=(math.pi / 2, 0, 0)); bpy.context.object.data.materials.append(BACK); bpy.context.object.visible_diffuse = bpy.context.object.visible_glossy = False
game(241); s = bpy.context.scene; s.cycles.samples = SPP; s.view_settings.exposure = .42
try: s.view_settings.look = 'AgX - Medium High Contrast'
except Exception as e: print(e)
D = 30.; fov = 2 * math.degrees(math.atan(nc * PX * 1.005 / 2 / (D - R))); shot(OUT, (0, -D, 0), (0, 0, 0), fov, (W, round(W * 9 / 16))); print('готово', OUT)
