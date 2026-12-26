# br3_gunbake.py — збирання рівнів, нормалі, щільність і пакування розгортки, запікання, знімки, експорт (підключається з br3_guns.py)
import json, glob
SCR = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art'
WORK = os.environ.get('BR3_GUNS') or SCR + '/rifle'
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
def build(name, lv):
    global LV
    LV = lv; OUT.clear(); t = time.time(); MODELS[name]['build'](); print('збірка', lv, len(OUT), 'тіл', round(time.time() - t, 1), 'с'); return list(OUT)
def split_edges(bm, uv):   # краї, де розгортка розірвана
    r = {}
    for e in bm.edges:
        if len(e.link_loops) != 2: r[e] = True; continue
        a, b = e.link_loops
        if a.vert == b.vert: r[e] = True; continue
        r[e] = (a[uv].uv - b.link_loop_next[uv].uv).length > .01 or (a.link_loop_next[uv].uv - b[uv].uv).length > .01
    return r
def finish(o, hard=28):   # ігрова сітка: трикутники, тверді краї там, де розрив UV, зважені нормалі
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); uv = bm.loops.layers.uv[0]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.004); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=.004)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='BEAUTY', ngon_method='BEAUTY')
    z = [f for f in bm.faces if f.calc_area() < 1e-4]
    if z: bmesh.ops.delete(bm, geom=z, context='FACES_ONLY')
    s = split_edges(bm, uv); bad = 0
    for e in bm.edges:
        a = e.calc_face_angle(0) if len(e.link_faces) == 2 else 0; e.smooth = not ((s[e] and a > rad(hard)) or a > rad(64))
        if a > rad(64) and not s[e]: bad += 1
    if bad: print('  !', o.name, 'твердих країв без розриву UV:', bad)
    # нормалі: великі площини лишаються рівними, фаски беруть нормаль сусідів, круглі поверхні згладжуються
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
    bm.to_mesh(me); bm.free(); me.normals_split_custom_set([tuple(N[(p.index, me.loops[l].vertex_index)]) for p in me.polygons for l in p.loop_indices]); me.update(); return o
VIEWS = [((-90, -340, 170), 880, 1.092, .614), ((0, -265, 66), 1598, .601, .338)]   # об'єктив від стегна й у прицілі: місце, фокус у пікселях, тангенси півкутів
def density(obs, views=VIEWS, lo=2.0, hid=.8, hi=6.5):   # бажана щільність (пікселів на мм) для кожного трикутника: що видно очима гравця — чіткіше
    from mathutils.bvhtree import BVHTree
    V, T, o0 = [], [], 0
    for o in obs: a = arr(o.data); V.append(a['co']); T.append(a['tv'] + o0); o0 += len(a['co'])
    V = np.concatenate(V); bv = BVHTree.FromPolygons(V.tolist(), np.concatenate(T).tolist()); R = []; rng = np.random.default_rng(3); D = rng.normal(size=(40, 3)); D /= np.linalg.norm(D, axis=1)[:, None]
    for o in obs:
        a = arr(o.data); P = a['co'][a['tv']].astype('d'); n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); ar = np.linalg.norm(n, axis=1) / 2; n /= np.maximum(ar[:, None] * 2, 1e-9); r = np.zeros(len(P))
        for i in range(len(P)):
            c = P[i].mean(0); N = Vector(n[i]); e = 0; b = 0
            for q in (c, (P[i][0] * .8 + c * .2), (P[i][1] * .8 + c * .2), (P[i][2] * .8 + c * .2)):
                s = Vector(q) + N * .05
                for loc, f, tx, ty in views:
                    v = Vector(loc) - s; L = v.length; y = -v.y
                    if y > 20 and v.dot(N) / L > .06 and abs(v.x) < tx * y * 1.1 and abs(v.z) < ty * y * 1.15 and bv.ray_cast(s, v / L, L)[0] is None: b = max(b, f / L)
            s = Vector(c) + N * .05
            for d in D:
                d = Vector(d)
                if d.dot(N) < 0: d = -d
                if bv.ray_cast(s, d, 160)[0] is None: e += 1
            r[i] = min(hi, max(lo, b)) if b else (lo if e > 3 else hid)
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
SYM = {'rail': 'mr', 'hguard': 'm', 'stock': 'm', 'pad': 'm', 'grip': 'm', 'mag': 'm', 'sight_b': 'm', 'sight_f': 'm', 'sight_r': 'm', 'chandle': 'm', 'guard': 'm', 'trigger': 'm'}   # m — ліва й права сторони мають спільну розгортку, r — ще й повтори вздовж Y (по 6 різних)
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
def geo(name, lv='L'):
    clear(); GROUPS.clear(); D = MODELS[name]; H_ = build(name, 'H'); c = coll('H'); nt = 0
    for i, (o, g, p) in enumerate(H_): o.name = 'H%03d_%s' % (i, g); o['grp'] = GROUPS.index(g); o['part'] = p; o.data.set_sharp_from_angle(angle=rad(27)); move(o, c); nt += tris(o.data)
    print('висока модель:', nt, 'трикутників'); L_ = build(name, lv); parts = {}
    for o, g, p in L_: parts.setdefault(p, []).append(o)
    obs = []; cl = coll('L')
    for p, os_ in parts.items():
        a = os_[0]
        if len(os_) > 1: a = fuse(a, *os_[1:])
        a.name = p; a.data.name = p; finish(a); move(a, cl); obs.append(a); print('  %-10s %5d трикутників' % (p, tris(a.data)))
    print('ігрова модель:', sum(tris(o.data) for o in obs)); d = density(obs, D.get('views', VIEWS), **D.get('dens', {})) if not D.get('kit') else [(np.full(len(q['tv']), 4.), np.linalg.norm(np.cross(q['co'][q['tv'][:, 1]] - q['co'][q['tv'][:, 0]], q['co'][q['tv'][:, 2]] - q['co'][q['tv'][:, 0]]), axis=1).astype('d') / 2) for q in (arr(o.data) for o in obs)]; PACK[0] = name; pack(obs, d, over=D.get('over', {}))
    bpy.context.scene['groups'] = json.dumps(GROUPS); bpy.ops.wm.save_as_mainfile(filepath=wp(name + '.blend'), compress=True)
    for f in glob.glob(wp(name + '_*.npz')): os.remove(f)
    for o in obs: a = arr(o.data); np.savez(wp('%s_%s.npz' % (name, o.name)), **a)
    json.dump(dict(groups=GROUPS, piv=D['piv'], marks=D.get('marks', {}), slide=D.get('slide', {}), mats=MATS, res=D.get('res', 2048)), open(wp(name + '.json'), 'w'), indent=1)
def ground(name):   # зброя на землі: груба модель без текстур; колір матеріалу й затінення — у вершинах
    from mathutils.bvhtree import BVHTree
    clear(); L_ = build(name, 'W'); rng = np.random.default_rng(5); D = rng.normal(size=(48, 3)); D /= np.linalg.norm(D, axis=1)[:, None]; R = []; os_ = [o for o, g, p in L_]
    a = os_[0] if len(os_) == 1 else fuse(os_[0], *os_[1:]); a.name = 'world'; bpy.context.view_layer.objects.active = a; nf = sum(len(p.vertices) - 2 for p in a.data.polygons); md = a.modifiers.new('d', 'DECIMATE'); md.ratio = min(1, 640 / nf); bpy.ops.object.modifier_apply(modifier='d'); finish(a); q = arr(a.data); P = q['co'][q['tv']]; bv = BVHTree.FromPolygons(q['co'].tolist(), q['tv'].tolist()); ao = np.zeros(P.shape[:2], 'f')
    for i in range(len(P)):
        c = P[i].mean(0)
        for j in range(3):
            n = Vector(q['no'][i, j]); s = Vector(P[i, j] * .94 + c * .06) + n * .4; h = 0; k = 0
            for d in D:
                d = Vector(d); w = d.dot(n)
                if w > .05: k += w; h += 0 if bv.ray_cast(s, d, 90)[0] is not None else w
            ao[i, j] = h / max(k, 1e-6)
    np.savez(wp('%s@world.npz' % name), **q, ao=ao); json.dump(MATS, open(wp('%s@world.json' % name), 'w')); print('на землі:', len(P), 'трикутників'); bpy.ops.wm.save_as_mainfile(filepath=wp(name + '_w.blend'), compress=True)
def load(name):
    bpy.ops.wm.open_mainfile(filepath=wp(name + '.blend')); GROUPS[:] = json.loads(bpy.context.scene['groups'])

# ---------- матеріали високої моделі ----------
CLAY = {'alu': (.10, .105, .115), 'alu2': (.095, .10, .115), 'alu3': (.105, .108, .115), 'steel': (.13, .13, .13), 'steel2': (.12, .12, .12), 'bolt': (.36, .36, .35), 'pin': (.2, .2, .2), 'poly': (.12, .115, .10), 'polyg': (.11, .105, .09), 'polym': (.12, .115, .10), 'rub': (.05, .05, .05), 'brass': (.6, .42, .18), 'copper': (.6, .3, .17), 'inner': (.05, .05, .05), 'glass': (.1, .2, .3), 'paint': (.5, .5, .5), 'cloth': (.2, .2, .15), 'tape': (.2, .2, .1), 'red': (.5, .05, .03), 'lens': (.05, .02, .08), 'wood': (.22, .12, .06), 'hull': (.25, .04, .03), 'olive': (.13, .14, .08), 'web': (.16, .16, .10), 'gauze': (.5, .48, .42), 'print': (.35, .36, .38)}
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
        p = N('ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value = (*CLAY[n], 1); p.inputs['Roughness'].default_value = .42; L(bevel(BEV[n]).outputs[0], p.inputs['Normal']); L(p.outputs[0], out.inputs[0])
        if mode == 'clay': p.inputs['Metallic'].default_value = {'bolt': .9, 'brass': 1, 'copper': 1, 'pin': .7, 'steel': .3, 'steel2': .3}.get(n, 0); p.inputs['Roughness'].default_value = .3 if n in ('bolt', 'brass', 'copper', 'pin') else .45
    return m
def hmats(mode, U=1.):
    M = [hmat(n, mode, U) for n in MATS]
    for o in coll('H').objects:
        for i in range(len(o.data.materials)): o.data.materials[i] = M[i] if i < len(M) else M[0]

# ---------- запікання ----------
def gpu(samples=32):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'; s.cycles.samples = samples; s.cycles.use_denoising = False; s.cycles.use_adaptive_sampling = False
APART = ('mag', 'mag_round')   # знімні частини для загального затінення рахуємо окремо від корпусу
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
def bake(name, whats, res=2048, ext=1.6, dist=16.):
    ap = MODELS[name].get('apart', APART); kit = MODELS[name].get('kit')      # kit — набір окремих речей: для затінення кожна стоїть сама
    for what in whats:   # normal і mask — групи рознесені, ao — зібрана зброя (знімний магазин окремо)
        load(name); S = bpy.context.scene; pn = sorted({o.name for o in coll('L').objects}); gpu({'normal': 32, 'mask': 24, 'ao': 32}[what]); t0 = time.time()
        off = lambda g, part: Vector((g * 420., 0, 0)) if what != 'ao' else Vector((900. * pn.index(part) if kit else 900. if part in ap else 0, 0, 0))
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
        b = S.render.bake; b.use_selected_to_active = True; b.cage_extrusion = ext; b.max_ray_distance = dist; b.margin = 0; b.use_cage = False
        bpy.ops.object.bake(type='NORMAL' if what == 'normal' else 'EMIT', use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=dist, margin=0, use_clear=False, normal_space='TANGENT', target='IMAGE_TEXTURES')
        px = np.zeros(res * res * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(res, res, 4); np.save(wp('%s_%s.npy' % (name, what)), px.astype(np.float16)); print('запечено %s %d: підготовка %.1f с, запікання %.1f с, об\'єктів %d, покриття %.1f %%, середнє %s' % (what, res, t - t0, time.time() - t, len(hs), (px[..., 3] > 0).mean() * 100, px[px[..., 3] > 0].mean(0)), flush=True)

# ---------- знімки ----------
exec(open(SCR + '/look.py', encoding='utf-8').read().replace('def gpu(', 'def lookgpu(').replace('gpu();', 'lookgpu();'))
CAM = {   # назва: місце, ціль, поле, розмір — у метрах, у системі зброї
    'hip': ((-.09, -.34, .17), (-.09, .7, .17), 97, (1600, 900)), 'aim': ((0, -.265, .066), (0, 1, .066), 62, (1600, 900)), 'right': ((1.05, .10, .10), (0, .10, -.035), 50, (1600, 760)), 'left': ((-1.05, .10, .10), (0, .10, -.035), 50, (1600, 760)),
    'port': ((.19, -.02, .075), (.012, .05, -.004), 48, (1280, 800)), 'rear': ((-.085, -.225, .135), (.0, -.085, .035), 46, (1280, 800)), 'rec': ((-.26, -.03, .055), (0, .01, -.02), 50, (1400, 800)), 'recr': ((.27, .0, .05), (0, .02, -.02), 50, (1400, 800)),
    'front': ((-.30, .72, .16), (0, .33, .0), 40, (1280, 800)), 'q': ((-.50, -.52, .30), (0, .06, -.03), 52, (1600, 900)), 'magv': ((-.20, .30, -.02), (0, .085, -.10), 50, (1100, 900)), 'mtop': ((-.10, .0, .10), (0, .075, -.02), 45, (1100, 800)), 'under': ((-.25, -.1, -.28), (0, .05, -.04), 55, (1280, 800)), 'grip': ((-.24, -.16, -.06), (0, -.05, -.09), 45, (1000, 900)), 'stock': ((-.35, -.42, .12), (0, -.24, -.03), 46, (1280, 800)),
    'reload': ((-.14, -.27, .16), (0, .06, -.03), 80, (1600, 900)), 'show': ((-.66, .62, .22), (0, .055, -.045), 50, (1600, 900)),
    'tg': ((-.13, -.02, -.02), (0, .012, -.066), 40, (1100, 800)), 'cover': ((.13, .03, .0), (.012, .048, -.018), 40, (1100, 700)), 'muz': ((-.12, .66, .06), (0, .49, .0), 40, (1100, 700)), 'ch': ((-.05, -.20, .085), (0, -.115, .02), 44, (1100, 700)), 'fs': ((-.08, .27, .10), (0, .37, .045), 44, (1000, 800)), 'butt': ((-.25, -.46, .10), (0, -.27, -.04), 50, (1200, 800))}
def lowmat(name, res=2048, tag=''):
    m = bpy.data.materials.new('low'); m.use_nodes = True; t = m.node_tree; p = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); N = t.nodes.new; L = t.links.new
    def im(k, c): n = N('ShaderNodeTexImage'); n.image = bpy.data.images.load(wp('%s_%s%s_%d.png' % (name, k, tag if k == 'col' else '', res))); n.image.colorspace_settings.name = c; return n
    c = im('col', 'sRGB'); o = im('orm', 'Non-Color'); n = im('nrm', 'Non-Color'); s = N('ShaderNodeSeparateColor'); L(o.outputs[0], s.inputs[0]); L(c.outputs[0], p.inputs['Base Color']); L(s.outputs[1], p.inputs['Roughness']); L(s.outputs[2], p.inputs['Metallic'])
    q = N('ShaderNodeNormalMap'); L(n.outputs[0], q.inputs['Color']); L(q.outputs[0], p.inputs['Normal'])
    try: p.inputs['Specular IOR Level'].default_value = .5
    except Exception: pass
    return m
def look(name, mode, views, light='studio', tag='', spp=64, res=2048, skin='', pose=None, flip=False):
    load(name); U = .001; e = bpy.data.objects.new('root', None); bpy.context.scene.collection.objects.link(e); hi = mode == 'high'
    for k in ('H', 'L'):
        for o in coll(k).objects: o.hide_render = (k == 'H') != hi; o.parent = e
    e.scale = (U, U, U)
    if hi: hmats('clay', U)
    else:
        if mode == 'clay': m = bpy.data.materials.new('c'); m.use_nodes = True; p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); p.inputs['Base Color'].default_value = (.3, .3, .3, 1); p.inputs['Roughness'].default_value = .45
        elif mode == 'wire':
            m = bpy.data.materials.new('c'); m.use_nodes = True; p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); w = m.node_tree.nodes.new('ShaderNodeWireframe'); w.use_pixel_size = True; w.inputs[0].default_value = .7; x = m.node_tree.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; m.node_tree.links.new(w.outputs[0], x.inputs[0]); x.inputs[6].default_value = (.45, .45, .45, 1); x.inputs[7].default_value = (.02, .02, .05, 1); m.node_tree.links.new(x.outputs[2], p.inputs['Base Color'])
        else: m = lowmat(name, res, skin)
        for o in coll('L').objects:
            for i in range(len(o.data.materials)): o.data.materials[i] = m
    for k, dv in MODELS[name].get('lay', {}).items():
        for o in list(coll('L').objects) + list(coll('H').objects):
            if o.name == k or o.get('part') == k: q = dv if len(dv) > 3 else (*dv, 0, 'Z'); o.data.transform(at(Vector(q[:3])) @ Matrix.Rotation(rad(q[3]), 4, q[4]))
    if pose:
        for k, (dv, a, ax) in pose.items():
            for o in list(coll('L').objects) + list(coll('H').objects):
                if (o.name == k or o.get('part') == k): pv = Vector(MODELS[name]['piv'].get(k, (0, 0, 0))); o.data.transform(at(Vector(dv)) @ rot(a, ax, pv))
    (studio if light == 'studio' else game)(); bpy.context.scene.cycles.samples = spp
    if light == 'game':   # тепла земля знизу, щоб був відсвіт
        me = bpy.data.meshes.new('g'); me.from_pydata([(-30, -30, -1.3), (30, -30, -1.3), (30, 30, -1.3), (-30, 30, -1.3)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new('g', me); bpy.context.scene.collection.objects.link(g); mm = bpy.data.materials.new('g'); mm.use_nodes = True; next(n for n in mm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (.20, .165, .11, 1); me.materials.append(mm)
    if flip:   # сонце з правого боку — щоб роздивитись праву сторону
        for o in bpy.data.objects:
            if o.type == 'LIGHT' and o.data.type == 'SUN': d = o.matrix_world.to_3x3() @ Vector((0, 0, -1)); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((-d.x, d.y, d.z)).to_track_quat('-Z', 'Y')
    for v in views:
        loc, tg, fov, rs = {**CAM, **MODELS[name].get('cams', {})}[v]; t = time.time(); shot(wp('%s_%s%s_%s.png' % (name, mode, tag, v)), loc, tg, fov, rs); print(v, round(time.time() - t, 1), 'с')

# ---------- експорт ----------
def export(name, res=2048, out=None, skin=''):
    load(name); D = MODELS[name]; m = lowmat(name, res, skin); m.name = name
    for o in list(coll('H').objects): bpy.data.objects.remove(o)
    for o in list(coll('L').objects):
        a = arr(o.data); pv = np.array(D['piv'].get(o.name, (0, 0, 0)), 'f'); me = mesh_from(o.name, (a['co'][a['tv']] - pv) * .001, a['uv'], a['no']); n = o.name; bpy.data.objects.remove(o); q = bpy.data.objects.new(n, me); me.materials.append(m); q.location = Vector(pv) * .001; coll('L').objects.link(q)
    for k, v in D.get('marks', {}).items(): e = bpy.data.objects.new(k, None); e.empty_display_size = .01; e.location = Vector(v) * .001; bpy.context.scene.collection.objects.link(e)
    f = out or wp(name + '.glb'); bpy.ops.export_scene.gltf(filepath=f, export_format='GLB', export_yup=True, export_tangents=False, export_image_format='AUTO', use_selection=False, export_cameras=False, export_lights=False); print('GLB', f, os.path.getsize(f))

def main():
    A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; n, st, r = A[0], A[1], A[2:]
    if st == 'geo': geo(n)
    elif st == "world": ground(n)
    elif st == 'bake':
        bake(n, r[0].split(','), int(r[1]) if len(r) > 1 else 2048)
    elif st == 'look':
        kw = dict(x.split('=') for x in r if '=' in x); v = [x for x in r if '=' not in x]; look(n, v[0], v[1].split(','), kw.get('light', 'studio'), kw.get('tag', ''), int(kw.get('spp', 64)), int(kw.get('res', 2048)), kw.get('skin', ''), flip='flip' in kw)
    elif st == 'export': export(n)
