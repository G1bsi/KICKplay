# br3_anim.py — рухи бійця br3 на готовій низькій моделі. Живі рухи (хода, біг, присід, повзання, перезарядка…) рахує render/rig.js — ті самі пози тут ставимо в Blender, щоб перевірити згини, ноги й хват; падіння — власні кліпи цього файла.
#   blender -b --factory-startup --python blender/br3_anim.py -- strip вихід.png "jog:8 sprint:8" [azimut] [kit за замовчуванням із рядка]      стрічки кадрів, рядок на рух
#   blender -b … -- pose вихід.png aim@0 [кут огляду] [відстань] [висота цілі] [fov]      один знімок у світлі гри
import os, sys, json, subprocess
_A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; sys.argv = ['x']
_D = os.path.dirname(os.path.abspath(__file__)); exec(open(_D + '/br3_soldier.py', encoding='utf-8').read())
G2B = lambda P: np.stack([-P[..., 0], P[..., 2], P[..., 1]], -1)
def qrot(q, v): t = 2 * np.cross(q[..., :3], v); return v + q[..., 3:4] * t + np.cross(q[..., :3], t)
def readg(path, name):
    """сітка з файла BR3G (осі гри), обидва види запису — див. render/gfile.js"""
    b = open(path, 'rb').read(); jl = struct.unpack('<I', b[4:8])[0]; J_ = json.loads(b[8:8 + jl]); m = J_['meshes'][name]; o = 8 + jl; dt = np.dtype([('p', '<i2', 4), ('n', 'i1', 4), ('u', '<u2', 2), ('b', 'u1', 4), ('m', 'u1', 4)]); n = m['v']
    if not J_.get('z'): return np.frombuffer(b, dt, n, o + m['vo']), np.frombuffer(b, '<u4' if m['wide'] else '<u2', m['i'], o + m['io']).astype(int).reshape(-1, 3), J_['scale'], J_
    q = np.frombuffer(b, np.uint8, n * 21 + m['i'] * 2, o + m['o']).astype(np.int64); v = np.zeros(n, dt); k = 0
    for f, c in (('p', 0), ('p', 1), ('p', 2), ('u', 0), ('u', 1)): z = q[k:k + n] | q[k + n:k + 2 * n] << 8; v[f][:, c] = np.cumsum((z >> 1) ^ -(z & 1)).astype(np.int16 if f == 'p' else np.uint16); k += 2 * n
    for f, w in (('n', 3), ('b', 4), ('m', 4)):
        for c in range(w): v[f][:, c] = np.cumsum(q[k:k + n]).astype(np.uint8).view(np.int8) if f == 'n' else np.cumsum(q[k:k + n]).astype(np.uint8); k += n
    t = m['i']; z = (q[k:k + t] | q[k + t:k + 2 * t] << 8); top = np.cumsum(z == 0) - (z == 0); I = np.where(z == 0, top, top - z); return v, I.reshape(-1, 3), J_['scale'], J_
def poses(names):
    f = WORK + '/poses.json'; r = subprocess.run(['node', REPO + '/tools/br3_soldier_poses.mjs', f] + names, capture_output=True, text=True, encoding='utf-8'); assert r.returncode == 0, r.stderr; print(r.stdout); return json.load(open(f))
def gunmat():
    m = bpy.data.materials.get('gunv')
    if m: return m
    m = bpy.data.materials.new('gunv'); m.use_nodes = True; t = m.node_tree; b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED'); a = t.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'col'; t.links.new(a.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .5; b.inputs['Metallic'].default_value = .25; return m
def put(fr, at=(0, 0, 0), lv=0, fit=0, kit=None, yaw0=None, name='s', gun=True):
    """боєць і зброя в позі кадру fr (вихід rig.js); at — зсув у Blender, yaw0 — інший розворот"""
    B = np.array(fr['bones']).reshape(-1, 8); r = fr['row']; g = int(r[15]); hl, vs, bg = g & 3, g >> 2 & 3, g >> 4 & 3; K = kit if kit is not None else (['h%d' % hl] if hl else []) + (['v%d' % vs] if vs else []) + (['b%d' % bg] if bg else []); yaw = r[3] if yaw0 is None else yaw0; c, s = math.cos(yaw), math.sin(yaw); Ry = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    ob = lowbody(None, lv, K, fit, name=name); me = ob.data; v = max([int(k[1]) for k in K if k[0] == 'v'] or [0]); on = ob['parts']; Ps, Ns = [], []
    for p in on_parts(lv, K):
        a, b, w = top2(p['W']); P = np.stack([-p['P'][:, 0], p['P'][:, 2], p['P'][:, 1]], 1); f = p['F']; N = p['N'].reshape(-1, 3); N = np.stack([-N[:, 0], N[:, 2], N[:, 1]], 1); fl = f.ravel(); w = w[:, None]; Q = (qrot(B[a, :4], P) + B[a, 4:7]) * w + (qrot(B[b, :4], P) + B[b, 4:7]) * (1 - w); M_ = qrot(B[a][fl][:, :4], N) * w[fl] + qrot(B[b][fl][:, :4], N) * (1 - w[fl]); Ps.append(Q); Ns.append(M_)
    P = np.concatenate(Ps) @ Ry.T + np.array(r[:3]); N = np.concatenate(Ns) @ Ry.T; set_co(me, G2B(P) + np.array(at, float)); me.normals_split_custom_set([tuple(x) for x in nrm2(G2B(N)).tolist()]); gi = int(r[12])
    if gun and gi:
        v, I, sc, _ = readg(REPO + '/public/br3/data/guns-w.bin', 'w%d_%d' % (gi, min(lv, 2))); P = v['p'][:, :3] * sc; bn = np.where(np.isin(v['b'][:, 0], (3, 4)), 24, 23); P = qrot(B[bn, :4], P) + B[bn, 4:7]; o = new_mesh('gun', G2B(P @ Ry.T + np.array(r[:3])) + np.array(at, float), I); k = v['u'].astype(int); C = np.stack([k[:, 0] // 256, k[:, 0] % 256, k[:, 1] // 256], 1) / 255.; attr(o.data, 'col', C ** 2); o.data.materials.append(gunmat())
    return ob
def on_parts(lv, kit): return [p for p in LODS['l'][lv] if p['grp'] in kit_groups(kit)]
def st_strip(out, names, az=90., lv=0, fit=0, w=300, h=420, z=.92, step=1.35):
    """кожен рух — один знімок: кадри стоять поруч упоперек погляду, камера далеко (майже без перспективи)"""
    lv, fit, w, h = int(lv), int(fit), int(w), int(h); A = poses(names.split()); rows = []; clear(); ground(); game(230); bpy.context.scene.cycles.samples = 24; t = math.radians(az); D_ = V(math.sin(t), math.cos(t), 0); X = V(-D_[1], D_[0], 0); d = 16.
    for q, (nm, a) in enumerate(A.items()):
        n = len(a['frames']); obs = set(bpy.data.objects)
        for i, fr in enumerate(a['frames']): r = fr['row']; put(dict(fr, row=[0, r[1], 0] + r[3:]), X * (i - (n - 1) / 2) * step, lv, fit)
        f = SHOTS + '/st_%d.png' % q; wd = n * step; shot(f, D_ * d + V(0, 0, z + 1.6), (0, 0, z), 2 * math.degrees(math.atan(wd / 2 / d)), (w * n, h)); rows.append([f])
        for x in list(bpy.data.objects):
            if x not in obs: bpy.data.objects.remove(x)
    json.dump(rows, open(SHOTS + '/st.json', 'w')); print('СТРІЧКА', len(rows))
def st_pose(out, name, az=-35., d=3.2, z=1.0, fov=34., fit=0, lv=0, w=900, h=1000, x=0., y=0., kit=None):
    A = poses([name]); clear(); ground(); game(230); bpy.context.scene.cycles.samples = 64; kit = None if kit in (None, '-') else [k for k in str(kit).split(',') if k and k != '0']
    fr = list(A.values())[0]['frames'][0]; r = fr['row']; put(dict(fr, row=[0, r[1], 0] + r[3:]), (0, 0, 0), int(lv), int(fit), kit, yaw0=math.radians(float(os.environ['YAW'])) if 'YAW' in os.environ else None)
    for i, a in enumerate(str(az).split(',')): t = math.radians(float(a)); shot(out.replace('.png', '%d.png' % i), (x + math.sin(t) * d, y + math.cos(t) * d, z + .12 * d), (x, y, z), fov, (int(w), int(h)))
def st_turn(out, name='idle@0.2', fit=0, kit='h2,v2,b1', w=1600, h=900):
    """оберт на вісім боків: два ряди по чотири"""
    A = poses([name]); fr = list(A.values())[0]['frames'][0]; r = fr['row']; fr = dict(fr, row=[0, r[1], 0] + r[3:]); clear(); ground(); game(230); bpy.context.scene.cycles.samples = 48; K = [k for k in kit.split(',') if k]; fs = []; base = set(bpy.data.objects)
    for q in (0, 1):
        for i in range(4): put(fr, V(-(i - 1.5) * 1.12, 0, 0), 0, int(fit), K, (q * 4 + i) * math.pi / 4)
        f = out.replace('.png', '_%d.png' % q); shot(f, (0, 12, 2.0), (0, 0, .93), 2 * math.degrees(math.atan(1.12 * 2 / 12)), (int(w), int(h) // 2)); fs.append(f); [bpy.data.objects.remove(o) for o in list(bpy.data.objects) if o not in base]
    print('ОБЕРТ', fs)
def st_sil(out, names, w=1600, h=420, step=1.25):
    """силуети: чорне на білому, рівні 0, 1, 2 рядками"""
    A = poses(names.split()); clear(); sc = bpy.context.scene; sc.cycles.samples = 8; wd = bpy.data.worlds.new('w'); wd.use_nodes = True; next(n for n in wd.node_tree.nodes if n.type == 'BACKGROUND').inputs[0].default_value = (1, 1, 1, 1); sc.world = wd; bk = bpy.data.materials.new('bk'); bk.use_nodes = True; t = bk.node_tree; t.nodes.clear(); e = t.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (0, 0, 0, 1); o_ = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(e.outputs[0], o_.inputs[0]); L = list(A.values()); n = len(L)
    for lv in (0, 1, 2):
        for i, a in enumerate(L): fr = a['frames'][0]; r = fr['row']; put(dict(fr, row=[0, r[1], 0] + r[3:]), V(0, (i - (n - 1) / 2) * step, 0), lv, 0)
        for o in list(bpy.data.objects):
            if o.type == 'MESH': o.data.materials.clear(); o.data.materials.append(bk)
        shot(out.replace('.png', '_%d.png' % lv), (-16, 0, .95), (0, 0, .95), 2 * math.degrees(math.atan(n * step / 2 / 16)), (int(w), int(h))); [bpy.data.objects.remove(o) for o in list(bpy.data.objects) if o.type == 'MESH']
    print('СИЛУЕТИ')
def st_cmp(out, fit=0):
    """поруч зі старим бійцем (public/models/br/soldier3.glb — лише для порівняння) у тому самому світлі: 3, 10, 40 м; розмір у пікселях і рівень деталізації — як у грі на 1600 × 900"""
    A = poses(['aim@0.2']); fr = list(A.values())[0]['frames'][0]; r = fr['row']; fr = dict(fr, row=[0, r[1], 0] + r[3:]); clear(); ground(); game(230); bpy.context.scene.cycles.samples = 96; b = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=REPO + '/public/models/br/soldier3.glb'); new = [o for o in bpy.data.objects if o not in b]; arm = next(o for o in new if o.type == 'ARMATURE'); a = next((a for a in bpy.data.actions if 'Idle_Shoot' in a.name), None)
    if a:
        arm.animation_data_create(); arm.animation_data.action = a
        try: arm.animation_data.action_slot = a.slots[0]
        except Exception as e: print(e)
    bpy.context.scene.frame_set(5); from mathutils import Matrix
    for o in new:
        if o.parent is None: o.matrix_world = Matrix.Translation((-.62, 0, 0)) @ Matrix.Rotation(math.pi, 4, 'Z') @ o.matrix_world
    me = []
    for d, lv, px in ((3, 0, (900, 800)), (10, 0, (300, 267)), (40, 1, (76, 68))):
        for o in me: bpy.data.objects.remove(o)
        q = set(bpy.data.objects); put(fr, (.62, 0, 0), lv, int(fit), ['h2', 'v2', 'b1']); me = [o for o in bpy.data.objects if o not in q]; t = math.radians(-32); shot(out.replace('.png', '_%d.png' % d), (math.sin(t) * d, math.cos(t) * d, 1.55), (0, 0, .92), px[0] / 1600 * 62, px)
    print('ПОРІВНЯННЯ')
GNAME = {0: 'body', 1: 'head', 2: 'arms', 3: 'helm1', 4: 'helm2', 5: 'helm3', 6: 'vest1', 7: 'vest2', 8: 'vest3', 9: 'bag1', 10: 'bag2', 11: 'cap', 12: 'helmstrap'}
CLIPS_ = 'idle:24 aim:8 walk:20 jog:16 sprint:14 back:20 left:16 right:16 crouch:8 cwalk:20 prone:8 crawl:20 reload:36 heal:36 throw:24 hit:12 jump:20 land:16 vault:16 climb:20 chute:16 dead_1:30 dead_2:30 dead_3:30 dead_5:30'
def st_glb(out, clips=CLIPS_):
    """майстер: чотири рівні деталізації деталями (шоломи, броня, рюкзаки окремо), скелет на 23 кістки й усі рухи кліпами; один UV на всіх"""
    from mathutils import Matrix, Quaternion, Vector as Vc
    A = poses(clips.split()); clear(); lowbody(None, 3, [], 0, name='tmp'); bpy.data.objects.remove(bpy.data.objects['tmp']); ar = bpy.data.armatures.new('soldier'); arm = bpy.data.objects.new('soldier', ar); bpy.context.collection.objects.link(arm); bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT'); T_ = {b[0]: J[b[3]] for b in BONES}
    for i, b in enumerate(BONES):
        e = ar.edit_bones.new(b[0]); e.head = HEAD[i]; t = np.array(T_[b[0]], float); e.tail = t if np.linalg.norm(t - HEAD[i]) > .02 else HEAD[i] + V(0, .04, 0); e.parent = ar.edit_bones[BONES[PAR[i]][0]] if PAR[i] >= 0 else None
    bpy.ops.object.mode_set(mode='OBJECT'); m = bpy.data.materials.new('soldier'); m.use_nodes = True; t = m.node_tree; b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
    def im(f, cs): k = t.nodes.new('ShaderNodeTexImage'); k.image = bpy.data.images.load(TEXD + '/' + f, check_existing=True); k.image.colorspace_settings.name = cs; return k
    c, n_, r_ = im('outfit0.png', 'sRGB'), im('nrm.png', 'Non-Color'), im('rough.png', 'Non-Color'); t.links.new(c.outputs[0], b.inputs['Base Color']); q = t.nodes.new('ShaderNodeNormalMap'); t.links.new(n_.outputs[0], q.inputs['Color']); t.links.new(q.outputs[0], b.inputs['Normal']); sp = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(r_.outputs[0], sp.inputs[0]); t.links.new(sp.outputs[1], b.inputs['Roughness']); tot = 0
    for lv in range(4):
        for g in sorted(GNAME):
            S_ = [p for p in LODS['l'][lv] if p['grp'] == g]
            if not S_: continue
            P = np.concatenate([p['P'] for p in S_]); o = np.cumsum([0] + [len(p['P']) for p in S_]); F = np.concatenate([p['F'] + o[i] for i, p in enumerate(S_)]); us = np.unique(F); mp = np.full(len(P), -1); mp[us] = np.arange(len(us)); W_ = np.concatenate([p['W'] for p in S_])[us]; ob = new_mesh('L%d_%s' % (lv, GNAME[g]), P[us], mp[F]); me = ob.data; me.uv_layers.new(name='uv').data.foreach_set('uv', np.concatenate([p['U'] for p in S_]).astype(np.float32).ravel()); me.normals_split_custom_set([tuple(x) for x in np.concatenate([p['N'] for p in S_]).reshape(-1, 3).tolist()]); me.materials.append(m); a, b_, w = top2(W_); tot += len(F)
            for i, bn in enumerate(BONES):
                vg = None
                for k, ww in ((a, w), (b_, 1 - w)):
                    for j in np.nonzero((k == i) & (ww > .003))[0]: vg = vg or ob.vertex_groups.new(name=bn[0]); vg.add([int(j)], float(ww[j]), 'ADD')
            ob.parent = arm; md = ob.modifiers.new('arm', 'ARMATURE'); md.object = arm
    C = np.array([[-1, 0, 0], [0, 0, 1], [0, 1, 0]], float); rest = [arm.data.bones[b[0]].matrix_local.copy() for b in BONES]; arm.animation_data_create(); bpy.context.scene.render.fps = 30
    for nm, a in A.items():
        act = bpy.data.actions.new(nm.split(':')[0]); arm.animation_data.action = act; n = len(a['frames'])
        for k in range(n):
            fr = a['frames'][k]; B = np.array(fr['bones']).reshape(-1, 8); r = fr['row']; f = 1 + k * a['dur'] * 30 / n; Rx = Matrix.Rotation(-r[3], 4, 'Z') if abs(r[3]) > 1e-6 else Matrix.Identity(4); Mp = []
            for i, bn in enumerate(BONES):
                x, y, z, w = B[i, :4]; R_ = C @ np.array(Quaternion((w, x, y, z)).to_matrix()) @ C.T; tt = C @ B[i, 4:7]; S4 = Matrix(np.vstack([np.hstack([R_, tt[:, None]]), [[0, 0, 0, 1]]]).tolist()); Mp.append(Matrix.Translation((0, 0, r[1])) @ Rx @ S4 @ rest[i]); j = PAR[i]; bs = (rest[j].inverted() @ rest[i]).inverted() @ Mp[j].inverted() @ Mp[i] if j >= 0 else rest[i].inverted() @ Mp[i]; pb = arm.pose.bones[bn[0]]; l, qn, _ = bs.decompose(); pb.rotation_mode = 'QUATERNION'
                if k and pb.rotation_quaternion.dot(qn) < 0: qn = -qn
                pb.location, pb.rotation_quaternion = l, qn; pb.keyframe_insert('rotation_quaternion', frame=f)
                if j < 0 or l.length > 1e-4: pb.keyframe_insert('location', frame=f)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animation_mode='ACTIONS', export_image_format='JPEG', export_image_quality=88, export_yup=True, export_apply=False, export_skins=True, export_optimize_animation_size=True); print('МАЙСТЕР', os.path.getsize(out) // 1024, 'КБ', tot, 'трикутників', len(bpy.data.actions), 'рухів')
if _A:
    f = {'strip': st_strip, 'pose': st_pose, 'turn': st_turn, 'sil': st_sil, 'cmp': st_cmp, 'glb': st_glb}[_A[0]]; conv = lambda x: float(x) if x.replace('.', '', 1).replace('-', '', 1).isdigit() else x; f(*[conv(x) for x in _A[1:]])
