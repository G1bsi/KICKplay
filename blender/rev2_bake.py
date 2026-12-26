# rev2_bake.py — збирання рівнів, нормалі, щільність і пакування розгортки, запікання (підключається з rev2_gun.py)
import json, glob, time
def wp(n): os.makedirs(WORK, exist_ok=True); return WORK + '/' + n
def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for b in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for x in list(b): b.remove(x)
def coll(n):
    c = bpy.data.collections.get(n)
    if not c: c = bpy.data.collections.new(n); bpy.context.scene.collection.children.link(c)
    return c
def move(o, c):
    for k in list(o.users_collection): k.objects.unlink(o)
    c.objects.link(o)
def tris(me): me.calc_loop_triangles(); return len(me.loop_triangles)

# ---------- сітка в масиви й назад ----------
def arr(me):   # лише трикутники
    me.calc_loop_triangles(); n = len(me.loop_triangles); a = lambda c, k, w, t: (lambda z: (c.foreach_get(k, z), z)[1])(np.zeros(len(c) * w, t))
    co = a(me.vertices, 'co', 3, 'f').reshape(-1, 3); tl = a(me.loop_triangles, 'loops', 3, 'i').reshape(-1, 3); tv = a(me.loop_triangles, 'vertices', 3, 'i').reshape(-1, 3)
    uv = a(me.uv_layers[0].data, 'uv', 2, 'f').reshape(-1, 2) if me.uv_layers else np.zeros((len(me.loops), 2), 'f'); no = a(me.corner_normals, 'vector', 3, 'f').reshape(-1, 3); g = a(me.loop_triangles, 'material_index', 1, 'i')
    du = a(me.attributes['du'].data, 'value', 1, 'i') if 'du' in me.attributes else np.zeros(len(tl), 'i')   # 1 — острів бере текстуру іншого (дзеркало, повтор)
    return dict(co=co, tv=tv, uv=uv[tl], no=no[tl], g=g, du=du)
def mesh_from(name, P, uv, no, g=None):   # P (n,3,3) — трикутники з власними вершинами; однакові вершини зварюються разом із нормаллю
    n = len(P); key = np.round(np.concatenate([P.reshape(-1, 3) * 1000, no.reshape(-1, 3) * 500], 1)).astype(np.int64); u, ix, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
    me = bpy.data.meshes.new(name); me.from_pydata(P.reshape(-1, 3)[ix].tolist(), [], inv.reshape(-1, 3).tolist()); l = me.uv_layers.new(name='uv'); l.data.foreach_set('uv', uv.reshape(-1).astype('f'))
    if g is not None: me.polygons.foreach_set('material_index', g.astype('i'))
    me.polygons.foreach_set('use_smooth', [True] * n); me.normals_split_custom_set(no.reshape(-1, 3).tolist()); me.update(); return me

# ---------- збирання ----------
BAD = []
def split_edges(bm, uv):   # краї, де розгортка розірвана
    r = {}
    for e in bm.edges:
        if len(e.link_loops) != 2: r[e] = True; continue
        a, b = e.link_loops
        if a.vert == b.vert: r[e] = True; continue
        r[e] = (a[uv].uv - b.link_loop_next[uv].uv).length > .01 or (a.link_loop_next[uv].uv - b[uv].uv).length > .01
    return r
def needle(f): return f.calc_area() * 2 < .006 * max(e.calc_length() for e in f.edges)      # трикутник, тонший за 6 мкм
def finish(o, hard=28, thin_=0, cull=True):   # ігрова сітка: трикутники, тверді краї там, де розрив UV, зважені нормалі
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); uv = bm.loops.layers.uv[0]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.004); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=.004)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='BEAUTY', ngon_method='BEAUTY')
    if thin_: bm.to_mesh(me); bm.free(); thin(o, thin_, cull); bm = bmesh.new(); bm.from_mesh(me := o.data); uv = bm.loops.layers.uv[0]
    s = split_edges(bm, uv); bad = 0
    for e in bm.edges:
        a = e.calc_face_angle(0) if len(e.link_faces) == 2 else 0; nd = any(needle(f) for f in e.link_faces); e.smooth = not ((s[e] and a > rad(hard)) or a > rad(64)) or nd
        if a > rad(64) and not s[e] and not nd: bad += 1; c = (e.verts[0].co + e.verts[1].co) / 2; BAD.append((o.name, *(round(v, 1) for v in c), round(math.degrees(a))))
    if bad: print('  !', o.name, 'твердих країв без розриву UV:', bad, BAD[-bad:][:60])
    normals(bm, me); return o
def normals(bm, me):   # великі площини лишаються рівними, фаски беруть нормаль сусідів, круглі поверхні згладжуються
    bm.faces.ensure_lookup_table(); bm.verts.index_update(); bm.faces.index_update(); cl = list(range(len(bm.faces)))
    def fd(i):
        while cl[i] != i: cl[i] = cl[cl[i]]; i = cl[i]
        return i
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) < rad(.6): cl[fd(e.link_faces[0].index)] = fd(e.link_faces[1].index)
    cl = [fd(i) for i in range(len(cl))]; A = {}
    for f in bm.faces: A[cl[f.index]] = A.get(cl[f.index], 0) + f.calc_area()
    N = {}
    for v in bm.verts:
        fs = list(v.link_faces); g = {f.index: f.index for f in fs}; ban = set()
        def fg(i):
            while g[i] != i: i = g[i]
            return i
        for e in v.link_edges:
            if len(e.link_faces) == 2:
                a, b = (f.index for f in e.link_faces)
                if e.smooth: g[fg(a)] = fg(b)
                else: ban.add((cl[a], cl[b])); ban.add((cl[b], cl[a]))
        W = {}
        for f in fs:
            l = next(l for l in f.loops if l.vert == v); W.setdefault(fg(f.index), []).append((cl[f.index], f.normal * (A[cl[f.index]] ** 2 * l.calc_angle())))
        for f in fs:
            n = Vector()
            for c, w in W[fg(f.index)]:
                if (cl[f.index], c) not in ban: n += w
            N[(f.index, v.index)] = n.normalized() if n.length > 1e-12 else f.normal.copy()
    bm.to_mesh(me); bm.free(); me.normals_split_custom_set([tuple(N[(p.index, me.loops[l].vertex_index)]) for p in me.polygons for l in p.loop_indices]); me.update()
def borrow(o, hs, far=.24):   # ігрові вершини беруть точну нормаль високої моделі: карта нормалей на гладкому стає рівною (менше байтів, жодних квадратиків у відблисках)
    # Край виїмки в ігровій сітці лежить трохи не там, де у високій, тож біля самої вершини може бути вже чужа поверхня: шукаю й далі вглиб грані, а нормаль продовжую до вершини.
    from mathutils.bvhtree import BVHTree
    a = arr(o.data); T, no, g = a['co'][a['tv']].astype('d'), a['no'], a['g']; f = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); l = np.linalg.norm(f, axis=1); ed = np.linalg.norm(T - np.roll(T, 1, 1), axis=2).max(1); f = np.where((l < .006 * ed)[:, None], no.mean(1), f / np.maximum(l[:, None], 1e-12)); new = no.astype('d').copy(); hit = np.zeros(no.shape[:2], bool)
    for k in np.unique(g):
        q = [arr(h.data) for h in hs if h['grp'] == k]
        if not q: continue
        P = np.concatenate([b['co'][b['tv']] for b in q]); N = np.concatenate([b['no'] for b in q]).astype('d'); bv = BVHTree.FromPolygons(P.reshape(-1, 3).tolist(), np.arange(len(P) * 3).reshape(-1, 3).tolist()); P = P.astype('d')
        def at(x, fn, like=None):   # -> (ціна, нормаль) найкращого місця високої моделі поруч із точкою x
            c, best = 9, None
            for loc, n, ix, d in bv.find_nearest_range(Vector(x), far):
                z = n.dot(fn)
                if z > .64 and d + 1 - z < c and (like is None or n.dot(like) > .9): c = d + 1 - z; best = (loc, ix)
            if best is None: return None
            A, B, C = P[best[1]]; u, v, w = B - A, C - A, np.array(best[0]) - A; uu, uv, vv, wu, wv = u @ u, u @ v, v @ v, w @ u, w @ v; D = uu * vv - uv * uv
            if abs(D) < 1e-14: return None
            s, t = (vv * wu - uv * wv) / D, (uu * wv - uv * wu) / D; m = N[best[1]].T @ np.clip([1 - s - t, s, t], 0, 1); return c, m / np.linalg.norm(m)
        for i in np.nonzero(g == k)[0]:
            fn = Vector(f[i]); m = T[i].mean(0)
            for j in range(3):
                d = m - T[i, j]; L = np.linalg.norm(d); d = d / max(L, 1e-9); best = None
                for s in (0, .12, .28, .5, .8, 1.2):
                    if s > L * .75: break
                    q = at(T[i, j] + d * s, fn)
                    if q and (best is None or q[0] + (.03 + .25 * s if s else 0) < best[0]): best = (q[0] + (.03 + .25 * s if s else 0), q[1], s)
                    if best and best[0] < .03 + .25 * s: break
                if best is None: continue
                _, n, s = best
                if s:
                    q = at(T[i, j] + d * min(2 * s + .3, L), fn, Vector(n)); e = min(2 * s + .3, L) - s
                    if q and e > .05: n = n + (n - q[1]) * min(s / e, 1.5); n /= np.linalg.norm(n)
                new[i, j] = n; hit[i, j] = True
    # одна нормаль на вершину в межах острова розгортки (по різні боки шва — кожен бік свою); якщо грані не згодні, перемагає більша
    key = np.concatenate([a['tv'].reshape(-1, 1), np.round(no.reshape(-1, 3) * 400), np.round(a['uv'].reshape(-1, 2) * 2000)], 1).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1); n = inv.max() + 1; S = np.zeros((n, 3)); h = hit.reshape(-1); V = new.reshape(-1, 3); w = np.repeat(np.maximum(l / 2, 1e-7) ** 2, 3); np.add.at(S, inv[h], V[h] * w[h][:, None]); q = np.linalg.norm(S, axis=1); bad = q < 1e-18; S /= np.maximum(q[:, None], 1e-30)
    R = np.where(bad[inv][:, None], no.reshape(-1, 3), S[inv]); d = np.degrees(np.arccos(np.clip((R * no.reshape(-1, 3)).sum(1), -1, 1))); print('    %-8s нормалі з високої моделі: %d із %d, поправка середня %.1f°, найбільша %.1f°' % (o.name, n - bad.sum(), n, d.mean(), d.max()))
    o.data.normals_split_custom_set(R.tolist()); o.data.update()
def soften(o, sag=.0125):
    # Висока модель. Смуга кривої поверхні стоїть хордою на дузі, тож на спільному ребрі правильна нормаль — рівно посередині, хоч би як смугу порізали виїмки.
    # А рівна площина торкається заокруглення по дотичній: вона тримає власну нормаль. Рівною щодо ребра вважається та, чия «стрілка» (ширина × кут / 8) більша за похибку дуг.
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bm.verts.index_update(); bm.edges.index_update(); bm.faces.index_update(); n = len(bm.faces); cl = list(range(n)); an = {}
    def fd(i):
        while cl[i] != i: cl[i] = cl[cl[i]]; i = cl[i]
        return i
    for e in bm.edges:
        if len(e.link_faces) == 2:
            an[e] = e.calc_face_angle(0)
            if an[e] < rad(.3): cl[fd(e.link_faces[0].index)] = fd(e.link_faces[1].index)
    cl = [fd(i) for i in range(n)]; V = {}; C = {}
    for f in bm.faces: V.setdefault(cl[f.index], set()).update(v.index for v in f.verts); C[cl[f.index]] = C.get(cl[f.index], Vector()) + f.normal * f.calc_area()
    co = np.array([tuple(v.co) for v in bm.verts]); V = {c: co[list(q)] for c, q in V.items()}; flat = set()   # (ребро, площина)
    for e, w in an.items():
        if not e.smooth or w < rad(.3): continue
        a = np.array(e.verts[0].co); d = np.array(e.verts[1].co) - a; d /= max(np.linalg.norm(d), 1e-9)
        for f in e.link_faces:
            q = V[cl[f.index]] - a
            if np.linalg.norm(q - (q @ d)[:, None] * d, axis=1).max() * w / 8 > sag: flat.add((e.index, cl[f.index]))
    N = {}
    def roots(g):
        def fg(i):
            while g[i] != i: i = g[i]
            return i
        return fg
    for v in bm.verts:
        fs = list(v.link_faces); g = {f.index: f.index for f in fs}; fg = roots(g); E = [(e, *(f.index for f in e.link_faces)) for e in v.link_edges if len(e.link_faces) == 2 and e.smooth]
        for e, a, b in E: g[fg(a)] = fg(b)
        W = {}
        for f in fs: W.setdefault(fg(f.index), set()).add(cl[f.index])
        for r, cs in W.items():
            up = {c: c for c in cs}; fc = roots(up); low = set()   # смуги, з'єднані кривиною; low — ті, що торкаються рівної площини збоку
            for e, a, b in E:
                a, b = cl[a], cl[b]
                if a not in cs or a == b: continue
                A, B = (e.index, a) in flat, (e.index, b) in flat
                if A == B and not A: up[fc(a)] = fc(b)
                elif A and not B: low.add(b)
                elif B and not A: low.add(a)
            K = {}
            for c in cs: K.setdefault(fc(c), []).append(c)
            M = {k: sum((C[c].normalized() for c in q), Vector()) for k, q in K.items()}; top = [k for k, q in K.items() if not any(c in low for c in q)] or list(K); m = sum((M[k].normalized() for k in top), Vector())
            for f in fs:
                if cl[f.index] in cs and fg(f.index) == r: k = fc(cl[f.index]); q = M[k] if k in top else m; N[(f.index, v.index)] = q.normalized() if q.length > 1e-9 else f.normal.copy()
    bm.free(); me.normals_split_custom_set([tuple(N[(p.index, me.loops[l].vertex_index)]) for p in me.polygons for l in p.loop_indices]); me.update()
def unseen(co, tv, n=8, rays=72):   # трикутники, яких не видно ні з якого боку (частина стоїть сама)
    from mathutils.bvhtree import BVHTree
    rng = np.random.default_rng(5); D = rng.normal(size=(rays, 3)); D /= np.linalg.norm(D, axis=1)[:, None]; D = [Vector(d) for d in D]; bv = BVHTree.FromPolygons(co.tolist(), tv.tolist()); P = co[tv].astype('d'); N = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); N /= np.maximum(np.linalg.norm(N, axis=1)[:, None], 1e-12); W = rng.dirichlet((.8, .8, .8), n); W[0] = 1 / 3; r = np.ones(len(tv), bool); ln = np.linalg.norm(P - np.roll(P, -1, 1), axis=2); hh = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1)[:, None] / np.maximum(np.roll(ln, -1, 1), 1e-9)      # hh — висоти від вершин
    for i in range(len(tv)):
        m = Vector(N[i])
        t = np.minimum(.04 / np.maximum(hh[i], 1e-6), .3); E = [[(1 - t[k]) * (u if j == (k + 1) % 3 else 1 - u) if j != k else t[k] for j in range(3)] for k in range(3) for u in (.12, .5, .88)]
        for q in np.concatenate([W, E]) @ P[i]:
            q = Vector(q) + m * .02
            for d in D:
                if d.dot(m) < .02: d = -d
                if d.dot(m) > .02 and bv.ray_cast(q, d, 600)[0] is None: r[i] = False; break
            if not r[i]: break
    return r
def thin(o, err, cull):   # прибрати невидиме, спростити рівні місця (tools/rev2_gun_lite.mjs), зберегти розгортку
    import subprocess, struct
    a = arr(o.data); co, tv, uv, g = a['co'], a['tv'], a['uv'], a['g']; n0 = len(tv); h = unseen(co, tv) if cull else np.zeros(n0, bool); T_ = co[tv].astype('d'); nd = np.linalg.norm(np.cross(T_[:, 1] - T_[:, 0], T_[:, 2] - T_[:, 0]), axis=1) < .006 * np.linalg.norm(T_ - np.roll(T_, 1, 1), axis=2).max(1); vis = np.zeros(len(co), bool); vis[tv[~h & ~nd]] = True; h = np.where(nd, ~vis[tv].all(1), h); tv, uv, g = tv[~h], uv[~h], g[~h]; F = []
    for k in np.unique(g):   # групи окремо: шов між ними — край
        q = g == k; key = np.concatenate([np.round(co[tv[q]] * 2000), np.round(uv[q] * 500)], -1).reshape(-1, 5).astype(np.int64); _, ix, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); I = inv.reshape(-1, 3); P = co[tv[q]].reshape(-1, 3)[ix].astype('d'); U = uv[q].reshape(-1, 2)[ix]
        fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); N = np.zeros_like(P)
        for c in range(3): np.add.at(N, I[:, c], fn)
        N /= np.maximum(np.linalg.norm(N, axis=1)[:, None], 1e-12); x, y = wp('thin_in.bin'), wp('thin_out.bin'); open(x, 'wb').write(struct.pack('<4i', len(P), len(I), 4, int(err * 1e6)) + P.astype('<f8').tobytes() + N.astype('<f8').tobytes() + I.astype('<u4').tobytes())
        r = subprocess.run(['node', ROOT + '/tools/rev2_gun_lite.mjs', x, y], capture_output=True, text=True, encoding='utf-8')
        if r.returncode: raise SystemExit(r.stderr)
        J = np.fromfile(y, '<u4').reshape(-1, 3).astype(int); F.append((P[J], U[J], np.full(len(J), k)))
    P, U, G = (np.concatenate(z) for z in zip(*F)); n = len(P); _, ix, inv = np.unique(np.round(P.reshape(-1, 3) * 2000).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    me = bpy.data.meshes.new(o.name); me.from_pydata(P.reshape(-1, 3)[ix].tolist(), [], inv.reshape(-1, 3).tolist()); l = me.uv_layers.new(name='uv'); l.data.foreach_set('uv', U.reshape(-1).astype('f')); me.polygons.foreach_set('material_index', G.astype('i')); me.polygons.foreach_set('use_smooth', [True] * n); old = o.data
    for m in old.materials: me.materials.append(m)
    me.update(); o.data = me; bpy.data.meshes.remove(old); print('    %-8s %5d → без схованого %5d → спрощено %5d' % (o.name, n0, int((~h).sum()), n))
# щільність: скільки пікселів на мм просить кожен трикутник — за камерами сцени (місце, ціль, поле, ширина кадру, вага) і позами
VIEWS = [((-123, -175, 68), (2, 4, -3), 40, 1600, 1.), ((-100, -164, 44), (1, 3, 1), 34.4, 1600, .85), ((-130, -205, 86), (-32, -6, -16), 41.6, 1600, 1.), ((-467, -526, 161), (0, 30, 20), 48, 1600, 1.), ((-300, 40, 30), (0, 40, -10), 46, 1600, .55), ((240, -200, 110), (0, 20, -20), 46, 1600, .45), ((-200, 330, 90), (0, 60, -10), 44, 1600, .45)]     # камери сцени (main, duel, load, intro) і три запасні
VIEWS_B = VIEWS[:3] + [((0, 23, 134), (0, 23, 0), 33, 1600, .95), ((-95, 23, 95), (0, 23, 0), 33, 1600, .8), ((95, 23, 95), (0, 23, 0), 33, 1600, .8)]                                         # патрон переможця — на весь екран
def density(obs, lo=1.3, hid=.5, hi=12., views=None):
    from mathutils.bvhtree import BVHTree
    R = []; rng = np.random.default_rng(3); D = rng.normal(size=(48, 3)); D /= np.linalg.norm(D, axis=1)[:, None]; cams = []
    for loc, tg, fov, w, k in (VIEWS_B if views else VIEWS): q = (Vector(tg) - Vector(loc)).to_track_quat('-Z', 'Y').to_matrix().transposed(); cams.append((Vector(loc), q, w / 2 / tan(rad(fov / 2)) * k, tan(rad(fov / 2))))
    for o in obs:   # кожна частина стоїть сама: решта рухається й не має ховати щільність
        a = arr(o.data); P = a['co'][a['tv']].astype('d'); n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); ar = np.linalg.norm(n, axis=1) / 2; n /= np.maximum(ar[:, None] * 2, 1e-9); r = np.zeros(len(P)); bv = BVHTree.FromPolygons(a['co'].tolist(), a['tv'].tolist())
        pts = lambda i: (P[i].mean(0), P[i][0] * .8 + P[i].mean(0) * .2, P[i][1] * .8 + P[i].mean(0) * .2, P[i][2] * .8 + P[i].mean(0) * .2)
        for i in range(len(P)):
            N = Vector(n[i]); e = 0; b = 0
            for q in pts(i):
                s = Vector(q) + N * .05
                for loc, M, f, tx in cams:
                    v = loc - s; L = v.length; c = M @ (s - loc); z = -c.z
                    if z > 15 and v.dot(N) / L > .05 and abs(c.x) < tx * z * 1.15 and abs(c.y) < tx * z * .75 and bv.ray_cast(s, v / L, L)[0] is None: b = max(b, f / L * min(1, (v.dot(N) / L) * 2.2 + .25))
            s = Vector(P[i].mean(0)) + N * .05
            for d in D:
                d = Vector(d); d = -d if d.dot(N) < 0 else d
                if bv.ray_cast(s, d, 400)[0] is None: e += 1
            r[i] = min(hi, max(lo, b)) if b else (lo if e > 3 else hid if e else .15)
        R.append((r, ar))
    return R
PACK = ['x']
def cr2(a, b): return a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]
def islands(o):   # -> список островів: номери граней (сітка вже з трикутників)
    bm = bmesh.new(); bm.from_mesh(o.data); uv = bm.loops.layers.uv[0]; bm.faces.ensure_lookup_table(); s = split_edges(bm, uv); seen = set(); R = []
    for f in bm.faces:
        if f.index in seen: continue
        st = [f]; seen.add(f.index); I = []
        while st:
            q = st.pop(); I.append(q.index)
            for e in q.edges:
                if not s[e]:
                    for k in e.link_faces:
                        if k.index not in seen: seen.add(k.index); st.append(k)
        R.append(I)
    bm.free(); return R
def raster(t, G):   # трикутники (клітинки) -> маска
    w, h = np.ceil(t.reshape(-1, 2).max(0)).astype(int) + 1; m = np.zeros((h, w), bool)
    for a, b, c in t:
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int); X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(d) < 1e-9: continue
        w1 = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / d; w2 = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / d; e = 1.0 * max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b)) / abs(d); k = (w1 > -e) & (w2 > -e) & (w1 + w2 < 1 + e); m[y0:y1 + 1, x0:x1 + 1] |= k[:m.shape[0] - y0, :m.shape[1] - x0]
    return m
SYM = {'grip': 'm', 'medal': 'm', 'hammer': 'm', 'trigger': 'm', 'guard': 'm'}   # m — ліва й права сторони мають спільну розгортку
def share(I, A, sym, K=6):   # -> {номер острова: (номер головного, матриця 2x3 з його розгортки в розгортку головного)}
    R = {}; Gs = {}
    for n, (oi, f, t, sz, k, mn) in enumerate(I):
        g = A[oi]['g'][f[0]]; fl = sym.get(GROUPS[g])
        if not fl: continue
        P = A[oi]['co'][A[oi]['tv'][f]].astype('d'); u = A[oi]['uv'][f].astype('d'); s = -1 if 'm' in fl and P[..., 0].mean() < -.05 else 1; Q = P * np.array([s, 1, 1])
        if 'r' in fl: Q[..., 1] -= Q[..., 1].min()
        ar = np.linalg.norm(np.cross(Q[:, 1] - Q[:, 0], Q[:, 2] - Q[:, 0]), axis=1).sum() / 2; Gs.setdefault((g, oi), []).append((ar, n, Q, u, 'r' in fl))
    for v in Gs.values():
        v.sort(key=lambda q: -q[0]); prim = []   # головні: [площа, номер, Q, u, учні класу]
        for ar, n, Q, u, rep in v:
            q = Q.reshape(-1, 3); w = u.reshape(-1, 2); hit = None; lo, hi = q.min(0), q.max(0)
            for a in prim:
                if ar > a[0] * 1.03 or (rep and ar < a[0] * .97) or (lo < a[5] - .3).any() or (hi > a[6] + .3).any(): continue
                Qa, ua = a[2].reshape(-1, 3), a[3].reshape(-1, 2); d = ((q[:, None] - Qa[None]) ** 2).sum(-1) if len(q) * len(Qa) < 4e6 else None
                if d is None: continue
                k = d.argmin(1); ok = d[np.arange(len(q)), k] < .0016
                if ok.sum() < 3: continue   # замало спільних вершин
                B = np.c_[w[ok], np.ones(ok.sum())]
                if np.linalg.matrix_rank(B - np.array([*B[0, :2], 0]), tol=.05) < 3: continue
                M = np.linalg.lstsq(B, ua[k[ok]], rcond=None)[0]; e = np.abs(B @ M - ua[k[ok]]).max()
                if e > .12 or abs(abs(np.linalg.det(M[:2])) - 1) > .03: continue
                c = u.mean(1) @ M[:2] + M[2]; c3 = Q.mean(1); T = a[3]; e1, e2 = T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; de = cr2(e1, e2); de = np.where(np.abs(de) < 1e-9, 1e-9, de); good = True
                for z, z3 in zip(c, c3):   # центр кожного трикутника має лягти на ту саму поверхню
                    r = z - T[:, 0]; b1 = cr2(r, e2) / de; b2 = cr2(e1, r) / de; m = np.minimum(np.minimum(b1, b2), 1 - b1 - b2); j_ = int(m.argmax()); x = a[2][j_]; p3 = x[0] + (x[1] - x[0]) * b1[j_] + (x[2] - x[0]) * b2[j_]
                    if m[j_] < -.02 or np.linalg.norm(p3 - z3) > .9: good = False; break
                if good: hit = (a, M); break
            if hit and (not rep or len(hit[0][4]) >= K - 1):
                a, M = hit
                if rep and a[7] % K: b, Mb = a[4][a[7] % K - 1]; R[n] = (b, M @ np.linalg.inv(np.c_[Mb, [0, 0, 1]])[:, :2] if False else M, a[1], Mb)
                else: R[n] = (a[1], M, None, None)
                a[7] += 1
            elif hit: hit[0][4].append((n, hit[1]))
            else: prim.append([ar, n, Q, u, [], lo, hi, 0])
    return R
def pack(obs, dens, over={}, G=1024, px=2048, gap=3., sym=SYM):   # щільне пакування: великі острови за маскою, дрібні — прямокутниками в залишені щілини
    t0 = time.time(); I = []; A = [arr(o.data) for o in obs]; ar = [d[1] for d in dens]
    for oi, o in enumerate(obs):
        for f in islands(o):
            f = np.array(f); w = ar[oi][f]; v = dens[oi][0][f]; k = float((w * v).sum() / max(w.sum(), 1e-9)); k = max(k, float(np.quantile(v, .8)) * .85) * over.get(GROUPS[A[oi]['g'][f[0]]], 1); t = A[oi]['uv'][f] * k; mn = t.reshape(-1, 2).min(0); t = t - mn; I.append([oi, f, t, t.reshape(-1, 2).max(0), k, mn])
    R_ = share(I, A, sym); J = I; own = {}
    for n, (m, *_) in R_.items():   # щільність — за тією стороною, яку видно краще
        f = max(J[n][4], J[m][4]) / J[m][4]
        if f > 1.001: J[m][2] = J[m][2] * f; J[m][3] = J[m][3] * f; J[m][4] *= f; J[m][5] = J[m][5] * f
    I = [q for n, q in enumerate(J) if n not in R_]; own = {id(q): n for n, q in enumerate(J)}
    area = sum(float(np.abs(cr2(q[2][:, 1] - q[2][:, 0], q[2][:, 2] - q[2][:, 0])).sum() / 2) for q in I); g = gap * G / px   # відстань між островами в клітинках
    I.sort(key=lambda q: -(q[3][0] * q[3][1] + .3 * max(q[3]) ** 2))
    def attempt(sc):   # sc — клітинок на одиницю щільності; карти вільного місця для прямокутників зберігаються й лише уточнюються
        occ = np.zeros((G, G), np.uint8); out = []; free = {}; S = [None]
        def fmap(cw, ch):
            q = free.pop((cw, ch), None)
            if q is None:
                if S[0] is None: S[0] = np.zeros((G + 1, G + 1), np.int32); S[0][1:, 1:] = occ.cumsum(0, dtype=np.int32).cumsum(1, dtype=np.int32)
                s_ = S[0]; q = [(s_[ch:, cw:] - s_[:-ch, cw:] - s_[ch:, :-cw] + s_[:-ch, :-cw]) == 0, 0]
            free[(cw, ch)] = q
            if len(free) > 90: free.pop(next(iter(free)))
            return q
        for n, (oi, f, t, sz, k, mn) in enumerate(I):
            w, h = sz * sc; best = None; solid = float(np.abs(cr2(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])).sum() / 2) / max(sz[0] * sz[1], 1e-9)
            for r in (0, 1):
                W, H_ = (w, h) if r == 0 else (h, w); cw, ch = int(math.ceil(W + g)), int(math.ceil(H_ + g))
                if cw > G or ch > G: continue
                if solid < .72 and W * H_ > 900:
                    u = t * sc if r == 0 else np.stack([t[..., 1], (sz[0] - t[..., 0])], -1) * sc; m = raster(u, G); z = int(math.ceil(g)); q = np.pad(m, ((0, z), (0, z))); d = q.copy()
                    for a in range(z + 1):
                        for b in range(z + 1): d |= np.roll(q, (a, b), (0, 1))
                    ch, cw = d.shape
                    if cw > G or ch > G: continue
                    F = np.fft.irfft2(np.fft.rfft2(occ.astype(np.float32)) * np.conj(np.fft.rfft2(d.astype(np.float32), (G, G))), (G, G)); fr = F[:G - ch + 1, :G - cw + 1] < .5; k_ = int(fr.argmax()); y, x = divmod(k_, fr.shape[1]); ok = fr[y, x]; mask = d
                else:
                    q = fmap(cw, ch); fr = q[0]; o_ = q[1] * fr.shape[1]; v = fr.reshape(-1)[o_:]; k_ = int(v.argmax()) if len(v) else 0; ok = len(v) and v[k_]; y, x = divmod(k_ + o_, fr.shape[1]); q[1] = y; mask = None
                if not ok: continue
                sco = y + ch * .5 + x * .01
                if best is None or sco < best[0]: best = (sco, r, x, y, cw, ch, mask)
            if best is None: return None
            _, r, x, y, cw, ch, mask = best
            if mask is None:
                occ[y:y + ch, x:x + cw] = 1
                for (a, b), q in free.items(): q[0][max(0, y - b + 1):y + ch, max(0, x - a + 1):x + cw] = False
            else: occ[y:y + ch, x:x + cw] |= mask; free.clear()
            S[0] = None; out.append((r, x + g / 2, y + g / 2))
        return out
    sf = wp('pack_%s.txt' % PACK[0]); lo, hi, best = None, None, None; sc = math.sqrt(.74 * G * G / area)
    if os.path.exists(sf) and os.path.getsize(sf): sc = math.sqrt(float(open(sf).read()) * G * G / area)
    for q in I:   # задовгі острови (стволи) роблю дрібнішими лише самі, щоб не псувати решту
        z = max(q[3]) * sc * 1.02 + g + 2
        if z > G: z = (G - g - 2) / (max(q[3]) * sc * 1.02); q[2] = q[2] * z; q[3] = q[3] * z; q[4] *= z; q[5] = q[5] * z
    for it in range(30):
        r = attempt(sc)
        if r: best = (sc, r); lo = sc
        else: hi = sc
        if lo and hi and hi / lo < 1.01: break
        sc = sc * 1.02 if not hi else sc * .975 if not lo else (lo + hi) / 2
    open(sf, 'w').write('%.4f' % (area * best[0] ** 2 / G / G))
    sc, r = best
    UV = [np.zeros((len(o.data.loops), 2), 'f') for o in obs]; TL = []
    for o in obs: o.data.calc_loop_triangles(); z = np.zeros(len(o.data.loop_triangles) * 3, 'i'); o.data.loop_triangles.foreach_get('loops', z); TL.append(z.reshape(-1, 3))
    for (oi, f, t, sz, k, mn), (ro, x, y) in zip(I, r): u = t * sc if ro == 0 else np.stack([t[..., 1], (sz[0] - t[..., 0])], -1) * sc; UV[oi][TL[oi][f]] = (u + np.array([x, y])) / G
    du = [np.zeros(len(a['g']), 'i') for a in A]; pos = {id(q): z for q, z in zip(I, r)}; h3 = lambda M: np.c_[M, [0, 0, 1]]
    for n, (m, M, base, Mb) in R_.items():
        oi, f, t, sz, k, mn = J[m]; ro, x, y = pos[id(J[m])]; oj, fj = J[n][:2]; w = A[oj]['uv'][fj].astype('d')
        if base is not None: M = (h3(M) @ np.linalg.inv(h3(Mb)))[:, :2]      # спершу в розгортку першого зубця, звідти — у потрібний
        z = (w @ M[:2] + M[2]) * k - mn; u = z * sc if ro == 0 else np.stack([z[..., 1], (sz[0] - z[..., 0])], -1) * sc; UV[oj][TL[oj][fj]] = (u + np.array([x, y])) / G; du[oj][fj] = 1
    for o, d_ in zip(obs, du): at_ = o.data.attributes.new('du', 'INT', 'FACE'); at_.data.foreach_set('value', d_)
    q = []
    for oi, o in enumerate(obs): o.data.uv_layers[0].data.foreach_set('uv', UV[oi].reshape(-1)); o.data.update(); a = arr(o.data)['uv']; w = np.abs(cr2(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0])).sum() / 2; q.append((o.name, math.sqrt(w / ar[oi].sum()) * px))
    st = {}
    for oi, o in enumerate(obs):
        a = arr(o.data); a2 = np.abs(cr2(a['uv'][:, 1] - a['uv'][:, 0], a['uv'][:, 2] - a['uv'][:, 0])) / 2
        for g_ in np.unique(a['g']): k_ = a['g'] == g_; z = st.setdefault(GROUPS[g_], [0, 0, 0]); z[0] += ar[oi][k_].sum() / 100; z[1] += (ar[oi] * a['du'])[k_].sum() / 100; z[2] += (a2 * (1 - a['du']))[k_].sum() * 100
    print('групи (см2 / з них спільних / % текстури):', '  '.join('%s %.0f/%.0f/%.1f' % (k_, *v) for k_, v in sorted(st.items(), key=lambda z: -z[1][2])))
    print('спільних островів %d;' % len(R_), 'пакування %.0f с, островів %d, заповнення %.0f %%, площа %.0f см2; одиниця щільності = %.2f; пікс/мм (%d):' % (time.time() - t0, len(I), area * sc * sc / G / G * 100, sum(a.sum() for a in ar) / 100, sc * px / G, px), ' '.join('%s %.1f' % z for z in q))
def third(o):   # барабан і зірка: лише третина (120°) має власну розгортку, решта — її повороти
    bm = bmesh.new(); bm.from_mesh(o.data)
    for a, s in ((-30, 1), (90, -1)):   # площини крізь вісь по серединах доль
        n = Vector((cos(rad(a)), 0, -sin(rad(a)))) * s; g = list(bm.verts) + list(bm.edges) + list(bm.faces); bmesh.ops.bisect_plane(bm, geom=g, dist=1e-4, plane_co=tuple(n * -.03), plane_no=n, clear_inner=True)
    me = o.data; bm.to_mesh(me); bm.free(); return o
def spin3(o):   # зібрати коло з третини: копії з тією ж розгорткою (du = 1)
    a = arr(o.data); P, U, N, G, D = [], [], [], [], []
    for k in range(3):
        c, s = cos(rad(120 * k)), sin(rad(120 * k)); M = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]).T; P.append(a['co'][a['tv']] @ M); N.append(a['no'] @ M); U.append(a['uv']); G.append(a['g']); D.append(a['du'] if k == 0 else np.ones(len(a['g']), 'i'))
    return dict(P=np.concatenate(P), uv=np.concatenate(U), no=np.concatenate(N), g=np.concatenate(G), du=np.concatenate(D))
def geo():
    clear(); GROUPS.clear(); H_ = build('H'); c = coll('H'); nt = 0
    for i, (o, g, p) in enumerate(H_): o.name = 'H%03d_%s' % (i, g); o['grp'] = GROUPS.index(g); o['part'] = p; o.data.set_sharp_from_angle(angle=rad(27)); soften(o); move(o, c); nt += tris(o.data)
    print('висока модель:', nt, 'трикутників'); L_ = build('L'); parts = {}
    for o, g, p in L_: parts.setdefault(p, []).append(o)
    obs = []; cl = coll('L')
    for p, os_ in parts.items():
        a = os_[0]
        if len(os_) > 1: a = fuse(a, *os_[1:])
        a.name = p; a.data.name = p
        if p in THIRD: third(a)
        finish(a, thin_=THIN, cull=p not in ('ROUND', 'CASE')); borrow(a, [o for o, g, q in H_ if q == p]); move(a, cl); obs.append(a); print('  %-10s %5d трикутників' % (p, tris(a.data) * (3 if p in THIRD else 1)))
    print('ігрова модель:', sum(tris(o.data) * (3 if o.name in THIRD else 1) for o in obs))
    for tag, names, G, px, over in ATLAS:
        q = [o for o in obs if o.name in names]; PACK[0] = tag; pack(q, density(q, **DENS.get(tag, {})), over=over, G=G, px=px)
    bpy.context.scene['groups'] = json.dumps(GROUPS); bpy.ops.wm.save_as_mainfile(filepath=wp('gun.blend'), compress=True)
    for f in glob.glob(wp('m_*.npz')): os.remove(f)
    for o in obs: a = arr(o.data); np.savez(wp('m_%s.npz' % o.name), **a)
    json.dump(dict(groups=GROUPS, mats=MATS, atlas=[(t, n, px) for t, n, G, px, _ in ATLAS], third=THIRD, piv=dict(PARTS), lite=LITE, lines=dict(back=G_BACK, front=G_FRONT, seam=[q[:2] for q in cur(SEAM, False, .02)], ham=[q[:2] for q in cur(HAM, True, .02)], frame=[q[:2] for q in cur(frame_line(), True, .02)])), open(wp('gun_geo.json'), 'w'), indent=1)
def load():
    bpy.ops.wm.open_mainfile(filepath=wp('gun.blend')); GROUPS[:] = json.loads(bpy.context.scene['groups'])

# ---------- матеріали високої моделі для запікання ----------
def hmat(n, mode, U=1.):   # mode: clay | normal | mask | ao
    m = bpy.data.materials.new('H_' + n); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N = t.nodes.new; out = N('ShaderNodeOutputMaterial'); L = t.links.new
    def bevel(r): b = N('ShaderNodeBevel'); b.samples = 8; b.inputs['Radius'].default_value = r * U; return b
    def ao(d, inside, loc): a = N('ShaderNodeAmbientOcclusion'); a.samples = 16; a.inside = inside; a.only_local = loc; a.inputs['Distance'].default_value = d * U; return a.outputs['AO']
    def rgb(r, g, b):
        c = N('ShaderNodeCombineColor')
        for i, v in enumerate((r, g, b)):
            if isinstance(v, (int, float)): c.inputs[i].default_value = v
            else: L(v, c.inputs[i])
        e = N('ShaderNodeEmission'); L(c.outputs[0], e.inputs[0]); L(e.outputs[0], out.inputs[0])
    def dev(r, k):
        g = N('ShaderNodeNewGeometry'); d = N('ShaderNodeVectorMath'); d.operation = 'DOT_PRODUCT'; L(bevel(r).outputs[0], d.inputs[0]); L(g.outputs['Normal'], d.inputs[1]); m = N('ShaderNodeMath'); m.operation = 'MULTIPLY_ADD'; L(d.outputs['Value'], m.inputs[0]); m.inputs[1].default_value = -k; m.inputs[2].default_value = k; return m.outputs[0]
    if mode == 'mask': rgb((MATS.index(n) + 1) / 32, dev(1.5, 3.4), dev(4.5, 3.4))
    elif mode == 'ao': rgb(ao(70, False, False), ao(11, False, False), ao(2.4, False, False))
    else:
        p = N('ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value = (.2, .2, .2, 1); p.inputs['Roughness'].default_value = .42; L(bevel(BEV[n]).outputs[0], p.inputs['Normal']); L(p.outputs[0], out.inputs[0])
    return m
def hmats(mode, U=1.):
    M = [hmat(n, mode, U) for n in MATS]
    for o in coll('H').objects:
        for i in range(len(o.data.materials)): o.data.materials[i] = M[i] if i < len(M) else M[0]

# ---------- запікання ----------
def merge(obs, near=None):   # зливає високі деталі в кілька об'єктів; сусіди потрапляють у різні, щоб заокруглення ребер не змішувалось (near=None — усе в один)
    B = []
    for o in obs:
        c = np.array([tuple(o.matrix_world @ Vector(q)) for q in o.bound_box]); a, b = c.min(0), c.max(0)
        for k in B:
            if near is None or not any((a - near < y).all() and (b + near > x).all() for x, y in k[1]): k[0].append(o); k[1].append((a, b)); break
        else: B.append(([o], [(a, b)]))
    R = []
    for k, _ in B:
        for o in bpy.context.selected_objects: o.select_set(False)
        for o in k: o.select_set(True)
        bpy.context.view_layer.objects.active = k[0]
        if len(k) > 1: bpy.ops.object.join()
        R.append(bpy.context.view_layer.objects.active)
    return R
def bake(whats, ss=2, ext=1.4, dist=14.):   # normal і mask — групи рознесені, ao — кожен вузол стоїть сам; ss — у скільки разів більше за атлас
    for what in whats:
        for tag, names, _, px0, _ in ATLAS:
            load(); S = bpy.context.scene; res = px0 * ss; gpu({'normal': 32, 'mask': 24, 'ao': 48}[what], False); t0 = time.time()
            for c in ('H', 'L'):
                for o in list(coll(c).objects):
                    if (o['part'] if c == 'H' else o.name) not in names: bpy.data.objects.remove(o)
            pn = sorted({o.name for o in coll('L').objects}); off = lambda g, part: Vector((g * 420., 0, 0)) if what != 'ao' else Vector((900. * pn.index(part), 0, 0))
            P, U, N_ = [], [], []
            for o in coll('L').objects: a = arr(o.data); f = np.array([tuple(off(g, o.name)) for g in a['g']], 'f'); k = a['du'] == 0; P.append((a['co'][a['tv']] + f[:, None, :])[k]); U.append(a['uv'][k]); N_.append(a['no'][k]); o.hide_render = True
            for o in coll('H').objects: o.location = o.location + off(o['grp'], o['part'])
            bpy.context.view_layer.update(); hs = merge(list(coll('H').objects), None if what == 'ao' else 1.5); hmats(what)
            me = mesh_from('bk', np.concatenate(P), np.concatenate(U), np.concatenate(N_)); lo = bpy.data.objects.new('bk', me); S.collection.objects.link(lo)
            im = bpy.data.images.new('bk', res, res, alpha=True, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; im.generated_color = (0, 0, 0, 0)
            m = bpy.data.materials.new('bk'); m.use_nodes = True; n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n; me.materials.clear(); me.materials.append(m)
            for o in bpy.context.selected_objects: o.select_set(False)
            for o in hs: o.select_set(True)
            lo.select_set(True); bpy.context.view_layer.objects.active = lo; t = time.time()
            bpy.ops.object.bake(type='NORMAL' if what == 'normal' else 'EMIT', use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=dist, margin=0, use_clear=False, normal_space='TANGENT', target='IMAGE_TEXTURES')
            px = np.zeros(res * res * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(res, res, 4); np.save(wp('b_%s_%s.npy' % (tag, what)), px.astype(np.float16)); print('запечено %s/%s %d: підготовка %.1f с, запікання %.1f с, покриття %.1f %%, середнє %s' % (tag, what, res, t - t0, time.time() - t, (px[..., 3] > 0).mean() * 100, px[px[..., 3] > 0].mean(0)), flush=True)
