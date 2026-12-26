# br3_soldier_bake.py — карти бійця br3: затінення й кривина на високих сітках, потім запікання всіх деталей в один атлас.
# Підключається з br3_soldier.py (exec). Етапи: ao (затінення й кривина, на своїх місцях) → bake (деталі рознесено в просторі, щоб не заважали одна одній) → work/maps.npz
#   maps: nrm (дотична нормаль), aux (затінення, гострий рельєф, складки), pos (місце), wn (нормаль у світі), mid (матеріал), cov (покриття). Фарбує tools/br3_soldier_tex.py
RES = int(os.environ.get('RES', '2048'))
AOSETS = [((0, 1, 2), ()), ((6,), (0, 1, 2)), ((7,), (0, 1, 2, 6)), ((8,), (0, 1, 2, 6, 7)), ((9,), (0, 1, 2, 6)), ((10,), (0, 1, 2, 6)), ((3, 12), (0, 1)), ((4,), (0, 1)), ((5,), (0, 1)), ((11,), (0, 1))]      # що рахуємо; що ще стоїть поруч і закриває небо
def himesh(L, name):
    P = np.concatenate([p[1] for p in L]); o = np.cumsum([0] + [len(p[1]) for p in L]); T = []
    for i, p in enumerate(L): f = np.asarray(p[2]); T.append((np.concatenate([f[:, :3], f[:, [0, 2, 3]]]) if f.shape[1] == 4 else f) + o[i])
    return new_mesh(name, P, np.concatenate(T)), o
def attr(me, n, A): a = me.attributes.new(n, 'FLOAT_COLOR', 'POINT'); B = np.ones((len(A), 4), np.float32); B[:, :A.shape[1]] = A; a.data.foreach_set('color', B.ravel()); return a
def emat(name, src):
    """матеріал-випромінювач: src(nodes, links) → вихід кольору"""
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); e = t.nodes.new('ShaderNodeEmission'); o = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(e.outputs[0], o.inputs[0]); t.links.new(src(t.nodes, t.links), e.inputs[0]); return m
def st_ao():
    R = loadlo(); A = {}; gpu(); s = bpy.context.scene; s.cycles.use_denoising = False; s.cycles.samples = 12
    for tg, oc in AOSETS:
        clear(); T = [(i, k, h) for i, p in enumerate(R) if p['grp'] in tg and not (p['share'] and p['grp'] not in (0, 1, 2)) for k, h in enumerate(p['hi'])]
        if tg == (0, 1, 2): seen = set(); T = [t for t in T if not (t[2][0] in seen or seen.add(t[2][0]))]
        o, of = himesh([t[2] for t in T], 'hi'); me = o.data; me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color_index = 0
        def src(n, l): a = n.new('ShaderNodeAmbientOcclusion'); a.samples = 16; a.inputs['Distance'].default_value = .45; return a.outputs['AO']
        me.materials.append(emat('ao', src))
        if oc: himesh([h for p in R if p['grp'] in oc for h in p['hi']], 'occ')[0].data.materials.append(mat('occ', (.5, .5, .5)))
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='EMIT', target='VERTEX_COLORS'); c = np.empty(len(me.vertices) * 4, np.float32); me.color_attributes['Col'].data.foreach_get('color', c); c = c.reshape(-1, 4)[:, 0]
        for q, (i, k, h) in enumerate(T): A[h[0]] = c[of[q]:of[q + 1]]
        log('затінення', tg, 'вершин', len(c), 'середнє %.2f' % c.mean())
    # кривина: гострі ребра й широкі складки
    out = {}
    for p in R:
        for n, P, F, m in p['hi']:
            if n not in A or n in out: continue
            Lp = Lap(len(P), edges_of(F)); N = vnormals(P, F); e = Lp.E[:: max(1, len(Lp.E) // 4000)]; h = np.median(np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1)) + 1e-6; a = Lp.smooth(P, 2, .5); b = Lp.smooth(a, max(6, int((.006 / h) ** 2 * 2)), .5); out[n] = np.stack([A[n], np.clip(.5 + ((P - a) * N).sum(1) / h * 2.2, 0, 1), np.clip(.5 + ((P - b) * N).sum(1) / .0032 * .5, 0, 1)], 1).astype(np.float32)
    np.savez(WORK + '/aux.npz', **out); log('кривина', len(out), 'сіток')
def lownormals(P, F, U, ang=62.):
    """нормалі кутів: гладко, але розрив на гострому ребрі, якщо там є шов розгортки (або ребро дуже гостре)"""
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); fn = nrm2(n); m = len(F); isl = uv_islands(F, U); a, b, e = tri_adj(F); d = (fn[a] * fn[b]).sum(1); ca, cb = math.cos(math.radians(ang)), math.cos(math.radians(100)); ok = (d > ca) | ((isl[a] == isl[b]) & (d > cb))
    # кут трикутника (t, k) — вузол графа; з'єднуємо кути навколо вершини через гладкі ребра
    K = lambda t, v: t * 3 + np.argmax(F[t] == v[:, None], 1); x = np.concatenate([K(a[ok], e[ok][:, 0]), K(a[ok], e[ok][:, 1])]); y = np.concatenate([K(b[ok], e[ok][:, 0]), K(b[ok], e[ok][:, 1])]); c = comps(m * 3, x, y); E1 = P[F[:, [1, 2, 0]]] - P[F]; E2 = P[F[:, [2, 0, 1]]] - P[F]; w = np.arccos(np.clip((nrm2(E1) * nrm2(E2)).sum(2), -1, 1)); A = np.linalg.norm(n, axis=1); W = (w * np.sqrt(A)[:, None]).ravel(); N = np.zeros((c.max() + 1, 3)); fr = np.repeat(fn, 3, 0)
    for i in range(3): N[:, i] = np.bincount(c, fr[:, i] * W, len(N))
    return nrm2(N)[c].reshape(m, 3, 3)
EXTR = dict(trousers=.020, jacket=.020, sleeves=.020, scarf=.016, b1=.016, b2=.018, boot_R=.012, glove_R=.007, glove_L=.007, head=.010, h1=.010, h2=.012, h3=.012, lens=.006, frame=.006, headset=.007, h_strap=.006)
def st_bake():
    R = loadlo(); X = dict(np.load(WORK + '/aux.npz')); L = [p for p in R if not p['share']]; clear(); lo = dict(P=[], F=[], U=[], N=[], C=[]); hi = []; ho = []; nv = 0
    for i, p in enumerate(L):
        off = V(i % 9 * 1.5, i // 9 * 2.2, 0); P, F, U = p['P'], p['F'], p['U']; N = lownormals(P, F, U); p['N'] = N; vn = np.zeros((len(P), 3)); fl = F.ravel()
        for c in range(3): vn[:, c] = np.bincount(fl, N.reshape(-1, 3)[:, c], len(P))
        vn = nrm2(vn); lo['P'].append(P + off); lo['C'].append(P + off + vn * EXTR.get(p['name'], .026)); lo['F'].append(F + nv); lo['U'].append(U); lo['N'].append(N); nv += len(P)
        for n, Q, G, m in p['hi']: hi.append((n, Q + off, G, m)); ho.append((off, MI[m]))
    P, F, U, N, C = (np.concatenate(lo[k]) for k in 'PFUNC'); lowo = new_mesh('low', P, F); me = lowo.data; me.uv_layers.new(name='uv'); me.uv_layers['uv'].data.foreach_set('uv', U.astype(np.float32).ravel()); me.normals_split_custom_set([tuple(x) for x in N.reshape(-1, 3).tolist()]); cage = new_mesh('cage', C, F); cage.hide_render = True
    h, of = himesh(hi, 'hi'); hm = h.data; Q = np.concatenate([p[1] for p in hi]); offs = np.concatenate([np.repeat(ho[i][0][None], len(p[1]), 0) for i, p in enumerate(hi)]); ids = np.concatenate([np.full(len(p[1]), ho[i][1]) for i, p in enumerate(hi)]); log('високих трикутників', len(hm.polygons), 'низьких', len(F))
    WN = np.concatenate([vnormals(p[1], p[2]) for p in hi]); attr(hm, 'aux', np.concatenate([X[p[0]] for p in hi])); attr(hm, 'pos', (Q - offs) * .4 + .1); attr(hm, 'wn', WN * .5 + .5); attr(hm, 'mid', np.repeat(((ids + .5) / 32.)[:, None], 3, 1)); node = []
    def src(n, l): a = n.new('ShaderNodeAttribute'); a.attribute_name = 'aux'; node.append(a); return a.outputs['Color']
    hm.materials.append(emat('hi', src)); m = bpy.data.materials.new('low'); m.use_nodes = True; im = bpy.data.images.new('b', RES, RES, float_buffer=True, alpha=True, is_data=True); tn = m.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = im; m.node_tree.nodes.active = tn; me.materials.append(m)
    gpu(); s = bpy.context.scene; s.cycles.use_denoising = False; bpy.ops.object.select_all(action='DESELECT'); h.select_set(True); lowo.select_set(True); bpy.context.view_layer.objects.active = lowo; out = {}
    for name, ty, smp in (('nrm', 'NORMAL', 24), ('aux', 'EMIT', 24), ('pos', 'EMIT', 4), ('wn', 'EMIT', 8), ('mid', 'EMIT', 1)):
        if ty == 'EMIT': node[0].attribute_name = name
        s.cycles.samples = smp; im.pixels.foreach_set(np.zeros(RES * RES * 4, np.float32)); kw = dict(normal_space='TANGENT') if ty == 'NORMAL' else {}
        bpy.ops.object.bake(type=ty, use_selected_to_active=True, use_cage=True, cage_object='cage', max_ray_distance=.09, margin=0, use_clear=True, **kw); a = np.empty(RES * RES * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(RES, RES, 4)[::-1]; out[name] = a[..., :3].astype(np.float16 if name != 'mid' else np.float32); log('запечено', name, a[..., :3].reshape(-1, 3).mean(0).round(3), 'альфа', a[..., 3].mean().round(3))
        if name == 'aux': out['cov'] = (a[..., 3] > .5)
    out['mid'] = np.floor(out['mid'][..., 0] * 32.).astype(np.uint8); out['pos'] = ((out['pos'].astype(np.float32) - .1) / .4).astype(np.float32); np.savez(WORK + '/maps.npz', **out)
    for p in R: p['N'] = lownormals(p['P'], p['F'], p['U'] if not p['name'] == 'boot_L' else p['U'])
    np.savez(WORK + '/lon.npz', parts=np.array([{k: v for k, v in p.items() if k != 'hi'} for p in R], dtype=object)); log('готово')
DO.update(ao=st_ao, bake=st_bake)
