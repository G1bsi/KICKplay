# Батл Рояль — набір сканованих моделей Poly Haven (CC0): брили, скелі, пні, граната.
# Сканам зменшуємо кількість трикутників (decimate) і текстуру (512 px), лишаємо тільки колір — щоб острів лишався легким.
# Запуск:  E:\Blender\blender.exe -b --factory-startup --python blender/br_phkit.py -- <тека-кешу>
# Пише public/models/br/island_kitph.glb (обʼєкти K_R_*) і blender/br_phkit.json (розміри — для розстановки в br_island3_place.py).
import bpy, bmesh, os, sys, json, math, urllib.request
from mathutils import Vector, Matrix
ROOT = r'D:\KICKplay-main'
OUT = os.path.join(ROOT, 'public', 'models', 'br')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
CACHE = ARGS[0] if ARGS else os.path.join(ROOT, 'blender', '_ph_cache')
# назва в грі → (id на polyhaven.com, найбільший розмір у метрах, трикутників, розмір текстури)
ASSETS = [
    ('R_boulder1', 'boulder_01', 3.4, 700, 512),
    ('R_boulder2', 'namaqualand_boulder_04', 3.0, 600, 512),
    ('R_rock1', 'rock_07', 1.9, 420, 512),
    ('R_rock2', 'rock_09', 1.5, 380, 512),
    ('R_stone1', 'stone_01', 1.0, 300, 256),
    ('R_cliff1', 'rock_face_02', 6.5, 800, 512),
    ('R_stump1', 'tree_stump_01', 1.3, 500, 512),
    ('R_nade', 'stick_grenade', 0.36, 420, 256),
]
def fetch(url, out):
    if os.path.exists(out) and os.path.getsize(out) > 0: return out
    os.makedirs(os.path.dirname(out), exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'})
    with urllib.request.urlopen(req, timeout=180) as r, open(out, 'wb') as f:
        while True:
            b = r.read(1 << 20)
            if not b: break
            f.write(b)
    return out
def get_model(i):
    d = os.path.join(CACHE, 'm_' + i); jp = os.path.join(d, 'files.json')
    if not os.path.exists(jp): fetch('https://api.polyhaven.com/files/' + i, jp)
    g = json.load(open(jp))['gltf']['1k']['gltf']
    main = fetch(g['url'], os.path.join(d, g['url'].split('/')[-1]))
    for rel, v in g['include'].items(): fetch(v['url'], os.path.join(d, rel.replace('/', os.sep)))
    return main

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
SC = bpy.context.scene; KIT = bpy.data.collections.new('BR_KitPH'); SC.collection.children.link(KIT)
dims = {}
for (name, pid, size, tris, tex) in ASSETS:
    path = get_model(pid)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]; meshes = [o for o in new if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != ob and o.name in bpy.data.objects: bpy.data.objects.remove(o, do_unlink=True)
    # дрібні окремі шматки (травинки, мох-картки, камінці) — геть: лишаємо тільки великі звʼязні частини
    # СПОЧАТКУ зшиваємо: glTF-імпорт розрізає сітку по швах розгортки, і без зшивання кожен клапоть розгортки рахувався б
    # «окремим шматком» — тоді разом із травинками зникали шматки самого каменя (діри й «уламки» замість брили)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.verts.ensure_lookup_table(); bm.verts.index_update()
    seen = set(); comps = []
    for v in bm.verts:
        if v.index in seen: continue
        st = [v]; seen.add(v.index); cv = []
        while st:
            a = st.pop(); cv.append(a)
            for e in a.link_edges:
                o2 = e.other_vert(a)
                if o2.index not in seen: seen.add(o2.index); st.append(o2)
        xs = [q.co.x for q in cv]; ys = [q.co.y for q in cv]; zs = [q.co.z for q in cv]
        comps.append((math.sqrt((max(xs) - min(xs)) ** 2 + (max(ys) - min(ys)) ** 2 + (max(zs) - min(zs)) ** 2), cv))
    big = max(c[0] for c in comps); kill = [q for (dg, cv) in comps if dg < big * 0.3 for q in cv]
    if kill: bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    n0 = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    md = ob.modifiers.new('dec', 'DECIMATE'); md.ratio = min(1.0, tris / max(1, n0)); bpy.ops.object.modifier_apply(modifier=md.name)
    me = ob.data
    # розмір і початок координат: низ по центру
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
    mn = Vector((min(xs), min(ys), min(zs))); mx = Vector((max(xs), max(ys), max(zs)))
    k = size / max(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z); c = (mn + mx) / 2
    me.transform(Matrix.Scale(k, 4) @ Matrix.Translation((-c.x, -c.y, -mn.z)))
    for p in me.polygons: p.use_smooth = True
    me.update()
    # матеріал: лише колір, текстура зменшена
    src = None
    for m in me.materials:
        if not m or not m.use_nodes: continue
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if b and b.inputs['Base Color'].links:
            nd = b.inputs['Base Color'].links[0].from_node
            if nd.type == 'TEX_IMAGE' and nd.image: src = nd.image; break
        if not src:
            for nd in m.node_tree.nodes:
                if nd.type == 'TEX_IMAGE' and nd.image and 'diff' in nd.image.name.lower(): src = nd.image; break
        if src: break
    mat = bpy.data.materials.new('BR_PH_' + name); mat.use_nodes = True
    b = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Roughness'].default_value = 0.9; b.inputs['Metallic'].default_value = 0.0
    if src:
        img = src.copy(); img.scale(tex, tex)
        if name not in ('R_stump1', 'R_nade'):
            # скани руді (пісковик) — зводимо до сірого каменю, як скелі гори: палітра острова своя
            import numpy as np
            px = np.empty(tex * tex * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(-1, 4)
            lum = px[:, 0] * 0.3 + px[:, 1] * 0.59 + px[:, 2] * 0.11
            for ch, tint in ((0, 0.99), (1, 1.0), (2, 1.02)): px[:, ch] = np.clip((px[:, ch] * 0.28 + lum * 0.72) * tint * 1.1, 0, 1)
            img.pixels.foreach_set(px.reshape(-1))
        jp = os.path.join(CACHE, name + '_diff.jpg'); img.filepath_raw = jp; img.file_format = 'JPEG'; img.save(); img2 = bpy.data.images.load(jp)
        t = mat.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img2; mat.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    me.materials.clear(); me.materials.append(mat)
    ob.name = 'K_' + name; me.name = 'K_' + name
    for cc in list(ob.users_collection): cc.objects.unlink(ob)
    KIT.objects.link(ob)
    dims[name] = [round((mx.x - mn.x) * k, 2), round((mx.y - mn.y) * k, 2), round((mx.z - mn.z) * k, 2)]
    bm = bmesh.new(); bm.from_mesh(me); open_e = sum(1 for e in bm.edges if len(e.link_faces) == 1); bm.free()
    print('PH', name, pid, 'open-edges', open_e, 'parts', len(comps), 'killed', len(kill), 'tris', n0, '->', sum(len(p.vertices) - 2 for p in me.polygons), 'dims', dims[name], 'tex', bool(src))
json.dump(dims, open(os.path.join(ROOT, 'blender', 'br_phkit.json'), 'w'), indent=1)
bpy.context.view_layer.update()
for o in SC.objects: o.select_set(o.name in KIT.objects)
bpy.context.view_layer.objects.active = KIT.objects[0]
out = os.path.join(OUT, 'island_kitph.glb')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True, export_image_format='JPEG', export_jpeg_quality=82)
print('GLB island_kitph', os.path.getsize(out))
