# br3_hands_glb.py — майстер-файл рук від першої особи (br3): обидві руки зі скелетом (19 кісток на руку), частини автомата, речі в руках, усі рухи, текстури 1024.
#   python blender/br3_hands_glb.py [glb|acts|glb+acts] --out <тека hands>      (звичайний Python із numpy і Pillow, без Blender; ~10 с)
# acts — ще й файл гри public/br3/data/acts.bin (спільні дії рук: граната, лікування, двері, перелаз, підняти) та props.npz (речі для пакувальника).
# Бере arms.npz, clips.pkl, arms_col/nrm/orm.png, частини автомата з теки rifle; пише arms.glb. Метри, осі гри: (x, y, z)_гра = (x, z, −y)_blender, камера в нулі дивиться в −Z.
# Рухи — 30 кадрів/с, імена як у clips.pkl; події й ознака кола лежать у extras анімації. Речі, яких у кадрі нема, мають масштаб 0.0001.
import sys, os, io, json, struct, math, pickle
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import br3_hands_anim as HA, br3_hands_props as PR
P, opt = HA.P, HA.opt; C3 = np.array([[1., 0, 0], [0, 0, 1], [0, -1, 0]]); S3H = HA.S3H
def game(M): M = np.asarray(M, float); o = np.zeros(M.shape); o[..., :3, :3] = C3 @ M[..., :3, :3] @ C3.T; o[..., :3, 3] = (M[..., :3, 3] @ C3.T) * .001; o[..., 3, 3] = 1; return o

class Glb:
    def __init__(s): s.b = bytearray(); s.j = dict(asset=dict(version='2.0', generator='br3_hands_glb.py'), scene=0, scenes=[dict(name='fp', nodes=[])], nodes=[], meshes=[], materials=[], textures=[], images=[], samplers=[dict(magFilter=9729, minFilter=9987)], skins=[], animations=[], accessors=[], bufferViews=[])
    def view(s, raw, target=None):
        while len(s.b) % 4: s.b.append(0)
        v = dict(buffer=0, byteOffset=len(s.b), byteLength=len(raw)); s.b += raw
        if target: v['target'] = target
        s.j['bufferViews'].append(v); return len(s.j['bufferViews']) - 1
    def acc(s, a, tp, target=None, mm=False, norm=False):
        a = np.ascontiguousarray(a); ct = {'f': 5126, 'H': 5123, 'I': 5125, 'B': 5121}[a.dtype.char if a.dtype.char != 'L' else 'I']; o = dict(bufferView=s.view(a.tobytes(), target), componentType=ct, count=len(a), type=tp)
        if mm: o['min'], o['max'] = [float(x) for x in np.atleast_1d(a.min(0))], [float(x) for x in np.atleast_1d(a.max(0))]
        if norm: o['normalized'] = True
        s.j['accessors'].append(o); return len(s.j['accessors']) - 1
    def img(s, im, q=0):
        f = io.BytesIO(); im.save(f, 'JPEG', quality=q, subsampling=0) if q else im.save(f, 'PNG', optimize=True); s.j['images'].append(dict(bufferView=s.view(f.getvalue()), mimeType='image/jpeg' if q else 'image/png')); s.j['textures'].append(dict(source=len(s.j['images']) - 1, sampler=0)); return len(s.j['textures']) - 1
    def mat(s, **k): s.j['materials'].append(k); return len(s.j['materials']) - 1
    def node(s, root=False, **k):
        s.j['nodes'].append(k); i = len(s.j['nodes']) - 1
        if root: s.j['scenes'][0]['nodes'].append(i)
        return i
    def save(s, f):
        while len(s.b) % 4: s.b.append(0)
        s.j['buffers'] = [dict(byteLength=len(s.b))]; s.j = {k: v for k, v in s.j.items() if v != []}; js = json.dumps(s.j, separators=(',', ':'), ensure_ascii=False).encode(); js += b' ' * (-len(js) % 4); open(f, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(s.b)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(s.b), 0x004E4942) + bytes(s.b))
def corners(V, T, N, U=None, ex=()):   # кути граней -> унікальні вершини
    P_ = V[T].reshape(-1, 3); N_ = N.reshape(-1, 3); U_ = np.zeros((len(P_), 2)) if U is None else U.reshape(-1, 2); K = np.concatenate([np.round(P_ * 200), np.round(N_ * 120), np.round(U_ * 16384)], 1).astype(np.int64); _, f, ix = np.unique(K, axis=0, return_index=True, return_inverse=True); ix = ix.ravel(); t = T.reshape(-1); return P_[f], N_[f], U_[f], ix.astype('H' if len(f) < 65536 else 'I'), t[f]
def prim(g, V, N, U, ix, mat, J=None, W=None):   # -> опис примітива (простір Blender, мм)
    a = dict(POSITION=g.acc((V @ C3.T * .001).astype('f'), 'VEC3', 34962, True), NORMAL=g.acc(HA.unit(N @ C3.T).astype('f'), 'VEC3', 34962))
    if U is not None: a['TEXCOORD_0'] = g.acc(np.stack([U[:, 0], 1 - U[:, 1]], 1).astype('f'), 'VEC2', 34962)
    if J is not None: a['JOINTS_0'] = g.acc(J.astype('B'), 'VEC4', 34962); a['WEIGHTS_0'] = g.acc(W.astype('f'), 'VEC4', 34962)
    return dict(attributes=a, indices=g.acc(ix, 'SCALAR', 34963), material=mat)
def smoothN(V, T, ang=38):   # нормалі кутів: гладко, поки кут між гранями менший за ang
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); u = n / np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]; at = [[] for _ in V]; o = np.zeros((len(T), 3, 3)); c = math.cos(math.radians(ang)); [at[v].append(i) for i, t in enumerate(T) for v in t]
    for i, t in enumerate(T):
        for k, v in enumerate(t): j = np.array(at[v]); j = j[u[j] @ u[i] > c]; w = n[j].sum(0); o[i, k] = w / max(np.linalg.norm(w), 1e-9)
    return o
def trs(M):   # (n,4,4) гри -> зсув, кватерніон (x,y,z,w) без стрибків знака, масштаб
    R = M[:, :3, :3]; sc = np.linalg.norm(R, axis=1); q = HA.quat(R / sc[:, None]); q = q / np.linalg.norm(q, axis=1)[:, None]; f = np.where((q[1:] * q[:-1]).sum(1) < 0, -1., 1.); q[1:] *= np.cumprod(f)[:, None]; return M[:, :3, 3].astype('f'), q[:, [1, 2, 3, 0]].astype('f'), sc.astype('f')

def main():
    from PIL import Image
    C = pickle.load(open(P('clips.pkl'), 'rb')); d = np.load(P('arms.npz')); g = Glb(); V, T, U, CN, B, W, G = (d[k] for k in ('V', 'T', 'U', 'CN', 'B', 'W', 'G')); tri = 0
    im = lambda f, s=None: (lambda i: i.resize((s, s), Image.LANCZOS) if s and i.width != s else i)(Image.open(f).convert('RGB'))
    tc, tn, to = g.img(im(P('arms_col.png'))), g.img(im(P('arms_nrm.png'))), g.img(im(P('arms_orm.png'))); am = g.mat(name='arms', pbrMetallicRoughness=dict(baseColorTexture=dict(index=tc), metallicRoughnessTexture=dict(index=to), metallicFactor=1, roughnessFactor=1), normalTexture=dict(index=tn), occlusionTexture=dict(index=to))
    gr = HA.GUN + '/rifle_%s_2048.png'; gm = g.mat(name='rifle', pbrMetallicRoughness=dict(baseColorTexture=dict(index=g.img(im(gr % 'col', 1024), 90)), metallicRoughnessTexture=dict(index=g.img(im(gr % 'orm', 1024), 88)), metallicFactor=1, roughnessFactor=1), normalTexture=dict(index=g.img(im(gr % 'nrm', 1024), 92))) if os.path.exists(gr % 'col') else g.mat(name='rifle', pbrMetallicRoughness=dict(baseColorFactor=[.03, .031, .033, 1], roughnessFactor=.42, metallicFactor=.6))
    idle = C['idle']['G']; names = list(HA.BN) + ['upper']; par = [int(p) for p in HA.PAR] + [0]; world = lambda c, sd: (lambda M: S3H @ M @ S3H if sd == 'L' else M)(c['G']['arm' + sd].astype(float)); tracks = {}      # вузол -> функція(кліп) -> локальні матриці гри
    def local(c, sd, b): M = world(c, sd); return game(M[:, b] if par[b] < 0 else np.linalg.inv(M[:, par[b]]) @ M[:, b])
    for sd, parts in (('R', (0, 1)), ('L', (0, 2, 3))):
        ids = [g.node(name='%s_%s' % (n, sd)) for n in names]
        for b in range(19): (g.j['scenes'][0]['nodes'] if par[b] < 0 else g.j['nodes'][ids[par[b]]].setdefault('children', [])).append(ids[b]); tracks[ids[b]] = (lambda c, sd=sd, b=b: local(c, sd, b))
        R0 = S3H @ HA.RMX @ S3H if sd == 'L' else HA.RMX; ib = np.linalg.inv(game(R0)); g.j['skins'].append(dict(name='arm_' + sd, joints=ids, skeleton=ids[0], inverseBindMatrices=g.acc(np.swapaxes(ib, 1, 2).reshape(-1, 16).astype('f'), 'MAT4')))
        m = np.isin(G, parts); v, n, u, ix, src = corners(V.astype(float), T[m], CN[m].astype(float), U[m].astype(float)); tri += int(m.sum())
        if sd == 'L': v, n = v * (-1, 1, 1), n * (-1, 1, 1); ix = ix.reshape(-1, 3)[:, ::-1].ravel()
        J = np.zeros((len(v), 4)); J[:, :2] = B[src]; w = np.zeros((len(v), 4)); w[:, 0] = W[src]; w[:, 1] = 1 - W[src]; g.j['meshes'].append(dict(name='arm_' + sd, primitives=[prim(g, v, n, u, ix, am, J, w)])); g.node(True, name='arm_' + sd, mesh=len(g.j['meshes']) - 1, skin=len(g.j['skins']) - 1)
    print('руки: трикутників', tri)
    gt = 0
    for q in HA.GP:   # частини автомата
        co, tv, uv, no = HA.gun_mesh(q); v, n, u, ix, _ = corners(co, tv, no.reshape(-1, 3, 3).astype(float), uv.reshape(-1, 3, 2).astype(float)); g.j['meshes'].append(dict(name='gun_' + q, primitives=[prim(g, v, n, u, ix, gm)])); gt += len(tv); k = q if q in idle else 'mag' if q == 'mag_round' else 'gun'; i = g.node(True, name='gun_' + q, mesh=len(g.j['meshes']) - 1); tracks[i] = (lambda c, k=k: game(c['G'][k]))
    mats = {}; pt = 0
    for nm, ps in PR.items(True).items():   # речі
        key = 'p_' + nm; pr = []
        if nm not in ('leaf', 'ledge'):
            for v, t, c, ro, mt in ps:
                if (c, ro, mt) not in mats: mats[(c, ro, mt)] = g.mat(name='m%d' % len(mats), pbrMetallicRoughness=dict(baseColorFactor=[*c, 1], roughnessFactor=ro, metallicFactor=mt))
                v, t = np.asarray(v, float), np.asarray(t); v, n, _, ix, _ = corners(v, t, smoothN(v, t)); pr.append(prim(g, v, n, None, ix, mats[(c, ro, mt)])); pt += len(t)
            g.j['meshes'].append(dict(name=nm, primitives=pr))
        i = g.node(True, name=nm, **(dict(mesh=len(g.j['meshes']) - 1) if pr else {}))
        def tr(c, key=key):
            if key not in c['G']: return None
            M = c['G'][key].astype(float).copy(); bad = np.isnan(M).any((1, 2)); f = np.where(~bad)[0]; ix = f[np.clip(np.searchsorted(f, np.arange(len(M))), 0, len(f) - 1)]; M = game(M[ix]); M[bad, :3, :3] *= 1e-4; return M
        tracks[i] = tr
    times = {}; base = {}
    for i, f in tracks.items():
        M = f(C['idle']); nd = g.j['nodes'][i]
        if M is None: nd['scale'] = [1e-4] * 3; base[i] = (np.zeros(3), np.array([0, 0, 0, 1.]), np.full(3, 1e-4))
        else: t, q, s = trs(M[:1]); nd['translation'], nd['rotation'] = t[0].tolist(), q[0].tolist(); base[i] = (t[0], q[0], np.ones(3))
    for nm, c in C.items():
        n = c['n'] + (1 if c['loop'] else 0); ch, sm = [], []
        if n not in times: times[n] = g.acc((np.arange(n) / 30.).astype('f'), 'SCALAR', None, True)
        one = times.setdefault(1, g.acc(np.zeros(1, 'f'), 'SCALAR', None, True))
        for i, f in tracks.items():
            M = f(c)
            if M is None: continue
            M = np.concatenate([M, M[:1]]) if c['loop'] else M; t, q, s = trs(M)
            for a, path, b0, tol, tp in ((t, 'translation', base[i][0], 2e-5, 'VEC3'), (q, 'rotation', base[i][1], 1e-4, 'VEC4'), (s, 'scale', base[i][2], 1e-4, 'VEC3')):
                if np.abs(a - a[:1]).max() < tol:
                    if min(np.abs(a[0] - b0).max(), np.abs(a[0] + b0).max() if path == 'rotation' else 9) < tol: continue
                    inp, out = one, g.acc(a[:1].astype('f'), tp)
                else: inp, out = times[n], g.acc(a.astype('f'), tp)
                sm.append(dict(input=inp, output=out, interpolation='STEP' if path == 'scale' and s.min() < .01 else 'LINEAR')); ch.append(dict(sampler=len(sm) - 1, target=dict(node=i, path=path)))
        g.j['animations'].append(dict(name=nm, channels=ch, samplers=sm, extras=dict(frames=c['n'], rate=30, loop=bool(c['loop']), events=[[a, int(b)] for a, b in c['ev']])))
    f = P('arms.glb'); g.save(f); print('автомат', gt, 'речі', pt, 'рухів', len(C), 'кадрів', sum(c['n'] for c in C.values()), 'файл МБ %.2f' % (os.path.getsize(f) / 1e6), f)
def acts():   # спільні дії рук для гри: public/br3/data/acts.bin (читає public/br3/render/acts.js) і речі для пакувальника — props.npz
    C = pickle.load(open(P('clips.pkl'), 'rb')); L = HA.Lib(); out = opt('acts', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'br3', 'data', 'acts.bin')); D = []; off = [0]; H = dict(rate=30, unit='q/32767, p/16000 m, deg/100, w/32767, scale/1000', acts={}); G0 = HA.G0
    def put(a, k): a = np.round(np.asarray(a, float) * k); a = np.clip(a, -32767, 32767).astype('<i2').reshape(-1); D.append(a); o = off[0]; off[0] += len(a); return o
    def rows(M): M = np.asarray(M, float); t, q, s = trs(M.copy()); return np.concatenate([q, t * .001], 1), s      # осі лінзи (x праворуч, y вперед, z угору), кватерніон x y z w, метри
    def putT(M): r, s = rows(M); a = np.empty_like(r); a[:, :4] = r[:, :4] * 32767; a[:, 4:] = r[:, 4:] * 16000; return put(a, 1)
    for nm in ('throw', 'bandage', 'medkit', 'drink', 'door', 'vault', 'climb', 'pick'):
        c = C[nm]; n = c['n']; G = c['G']['gun'].astype(float); R = G[:, :3, :3]; q = np.stack([G[:, 0, 3], G[:, 1, 3], G[:, 2, 3], np.degrees(np.arctan2(-R[:, 0, 1], R[:, 1, 1])), np.degrees(np.arcsin(np.clip(R[:, 2, 1], -1, 1))), np.degrees(np.arctan2(-R[:, 2, 0], R[:, 2, 2]))], 1) - G0; q[:, 3:] = (q[:, 3:] + 180) % 360 - 180; w = []
        for sd, hold in (('R', G @ L.W['grip']), ('L', S3H @ G @ S3H @ L.W['guard'])):   # вага «кисть на зброї»: 1 на краях, плавно сходить за 5 кадрів
            M = c['G']['arm' + sd][:, 2].astype(float); on = (np.linalg.norm(M[:, :3, 3] - hold[:, :3, 3], axis=1) < .8) & (np.abs(M[:, :3, :3] - hold[:, :3, :3]).max((1, 2)) < .02); a = 0
            while a < n and on[a]: a += 1
            b = n
            while b > a and on[b - 1]: b -= 1
            t = np.arange(n); w.append(np.ones(n) if a >= n else np.maximum(1 - HA.mj((t - (a - 1)) / 5.), HA.mj((t - (b - 5)) / 5.)))
        it = []
        for k, M in c['G'].items():
            if not k.startswith('p_') or k in ('p_leaf', 'p_ledge'): continue
            ok = np.where(~np.isnan(M).any((1, 2)))[0]; a, b = int(ok[0]), int(ok[-1]) + 1; b = min(b, 13) if (nm, k) == ('throw', 'p_gren') else b; r, s = rows(M[a:b]); it.append([k[2:], a, b, putT(M[a:b])] + ([put(s[:, 1], 1)] if np.ptp(s[:, 1]) > .01 else []))      # тягнеться лише хвіст бинта (мм)
        H['acts'][nm] = dict(n=n, ev=[[int(f), e] for e, f in c['ev']], R=putT(c['G']['armR'][:, 2]), L=putT(c['G']['armL'][:, 2]), FR=put(c['F']['R'], 100), FL=put(c['F']['L'], 100), w=put(np.stack(w, 1), 32767), gun=put(np.concatenate([q[:, :3] * 10, q[:, 3:] * 100], 1), 1), items=it)      # gun — додаток до пози від стегна: 0.1 мм і 0.01°
    js = json.dumps(H, separators=(',', ':')).encode(); js += b' ' * (-(len(js)) % 4); data = np.concatenate(D).tobytes(); open(out, 'wb').write(b'BR3H' + struct.pack('<I', len(js)) + js + data); import gzip; print('acts.bin: %.0f КБ, стиснуто %.0f КБ' % ((len(js) + len(data)) / 1024, len(gzip.compress(js + data)) / 1024), os.path.abspath(out))
    o = {}
    for nm, ps in PR.items(False).items():   # речі: V мм, N на кут, T, матеріал на трикутник (r g b лінійні, жорсткість, метал)
        V, N, T, M, k = [], [], [], [], 0
        for v, t, c, ro, mt in ps: v, t = np.asarray(v, float), np.asarray(t); V.append(v); N.append(smoothN(v, t)); T.append(t + k); M.append(np.tile([*c, ro, mt], (len(t), 1))); k += len(v)
        o[nm + '_V'], o[nm + '_N'], o[nm + '_T'], o[nm + '_M'] = np.concatenate(V).astype('f'), np.concatenate(N).astype('f'), np.concatenate(T).astype('<i4'), np.concatenate(M).astype('f')
    np.savez(P('props.npz'), **o); print('props.npz:', {k[:-2]: len(v) for k, v in o.items() if k.endswith('_T')})
if __name__ == '__main__':
    st = HA.ARGS[0] if HA.ARGS and not HA.ARGS[0].startswith('--') else 'glb+acts'
    if 'glb' in st: main()
    if 'acts' in st: acts()
