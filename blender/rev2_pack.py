# rev2_pack.py — збирає готовий револьвер: сітки (m_*.npz) + пофарбовані карти (<атлас>_col/nrm/orm.png) → public/revolver2/gun.glb.
# Запуск (звичайний Python із numpy і Pillow): python blender/rev2_pack.py [вихід.glb]
# Числа для гри (осі, кути, розміри) пише rev2_gun.py → gun.json; тут лише дописуються трикутники й байти.
# Як складено, щоб їхало мережею найменше (сервер стискає glb gzip-ом):
#   • місце — int16, крок 0,01 мм (один масштаб на всі вузли); нормаль — int16, крок 1/1024; розгортка — uint16; однакові дані лежать поруч;
#   • барабан і зірка — третина кола, решта — той самий меш, повернутий вузлами на 120° і 240°;
#   • полегшений варіант — лише другий список трикутників над ТИМИ САМИМИ вершинами: primitive.extras.lite = номер accessor.
# Вузли: FRAME, CRANE → CYL → STAR, HAMMER, TRIGGER, ROUND, CASE; сітка — в дочірніх NAME_m… (масштаб лише на них, тож рухомі вузли чисті).
import sys, os, json, struct, io, gzip, subprocess, math
import numpy as np
from PIL import Image
try: sys.stdout.reconfigure(encoding='utf-8')
except Exception: pass
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
WORK = os.environ.get('REV2_WORK') or 'E:/KICKplay-work/rev2/work/gun'
OUT = ROOT + '/public/revolver2'
UNIT = .01                      # мм на крок
SC = 32767 * UNIT / 10          # масштаб вузла, см
Q = dict(steel=dict(col=(None, 80), nrm=(None, 88), orm=(None, 76)), brass=dict(col=(None, 84), nrm=(None, 90), orm=(None, 80)))      # (сторона або None — як є, якість webp)
for z_ in filter(None, os.environ.get('REV2_Q', '').split(',')): t_, k_, v_ = z_.split(':'); Q[t_][k_] = (Q[t_][k_][0], int(v_))      # спроби якості: REV2_Q=steel:nrm:101,steel:orm:90
SAVE = dict(steel='STEEL', brass='BRASS')
f4, i8 = np.float32, np.int64

def weld(d, piv):   # кути трикутників → вершини (місце, нормаль, розгортка — уже цілі), порядок під кеш
    P = (d['co'][d['tv']].astype('d') - np.array(piv, 'd'))[..., [1, 2, 0]]; N = d['no'].astype('d')[..., [1, 2, 0]]; U = d['uv'].astype('d')
    p = np.round(P / UNIT).astype(i8); n = N / np.maximum(np.linalg.norm(N, axis=2)[..., None], 1e-9); n = np.clip(np.round(n * 1024), -1024, 1024).astype(i8) * 32; n = np.clip(n, -32767, 32767)
    u = np.stack([U[..., 0], 1 - U[..., 1]], -1); u = np.clip(np.round(u * 16384) * 4, 0, 65535).astype(i8)
    k = np.concatenate([p, n, u], -1).reshape(-1, 8); V, inv = np.unique(k, axis=0, return_inverse=True); I = inv.reshape(-1, 3)
    I = I[(I[:, 0] != I[:, 1]) & (I[:, 1] != I[:, 2]) & (I[:, 0] != I[:, 2])]
    a = V[I[:, 0], :3], V[I[:, 1], :3], V[I[:, 2], :3]; ar = np.linalg.norm(np.cross(a[1] - a[0], a[2] - a[0]), axis=1); I = I[ar > 0]     # без вироджених
    return V, I
def cache(I, nv):   # жадібний порядок трикутників (Forsyth): менше роботи вершинному шейдеру й кращий стиск списку
    T = len(I); adj = [[] for _ in range(nv)]
    for t in range(T):
        for v in I[t]: adj[v].append(t)
    left = np.array([len(a) for a in adj]); pos = {}; done = np.zeros(T, bool); out = []; C = []; cur = 0
    sc = lambda v: (-1 if left[v] <= 0 else (0 if v not in pos else .75 if pos[v] < 3 else (1 - (pos[v] - 3) / 29) ** 1.5) + 2 / math.sqrt(left[v]))
    while len(out) < T:
        best, bs = -1, -1
        for v in C:
            for t in adj[v]:
                if done[t]: continue
                s = sc(I[t][0]) + sc(I[t][1]) + sc(I[t][2])
                if s > bs: bs, best = s, t
        if best < 0:
            while done[cur]: cur += 1
            best = cur
        done[best] = True; out.append(best); q = [int(v) for v in I[best]]
        for v in q: left[v] -= 1; adj[v] = [t for t in adj[v] if t != best]
        C = (q + [v for v in C if v not in q])[:32]; pos = {v: i for i, v in enumerate(C)}
    I = I[out]; return I
def fetch(I, V, *more):   # вершини — в порядку вжитку
    u, ix = np.unique(np.concatenate([I.reshape(-1)] + [m.reshape(-1) for m in more]), return_index=True); r = u[np.argsort(ix)]; m = np.zeros(len(V), int); m[r] = np.arange(len(r)); return (V[r], m[I]) + tuple(m[x] for x in more)
def lite(V, I, target, name):   # спрощення над тими самими вершинами: tools/br3_simplify.mjs
    a = WORK + '/lite_in.bin'; b = WORK + '/lite_out.bin'
    with open(a, 'wb') as f: f.write(struct.pack('<4i', len(V), len(I), target, 0) + (V[:, :3] * UNIT).astype('<f8').tobytes() + (V[:, 3:6] / 32767.).astype('<f8').tobytes() + I.astype('<u4').tobytes())
    r = subprocess.run(['node', ROOT + '/tools/rev2_gun_lite.mjs', a, b], capture_output=True, text=True, encoding='utf-8')
    if r.returncode: print(r.stdout, r.stderr); raise SystemExit('спрощення не вдалося: ' + name)
    J = np.fromfile(b, '<u4').reshape(-1, 3).astype(int); print('   полегшений %-8s %5d → %5d %s' % (name, len(I), len(J), r.stdout.strip())); return J

class GLB:
    def __init__(s): s.b = bytearray(); s.j = dict(asset=dict(version='2.0', generator='KICKPLAY rev2_pack'), extensionsUsed=['KHR_mesh_quantization', 'EXT_texture_webp'], extensionsRequired=['KHR_mesh_quantization', 'EXT_texture_webp'], scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[], textures=[], images=[], samplers=[dict(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)], accessors=[], bufferViews=[], buffers=[])
    def view(s, d, **k):
        while len(s.b) % 4: s.b.append(0)
        s.j['bufferViews'].append(dict(buffer=0, byteOffset=len(s.b), byteLength=len(d), **k)); s.b += d; return len(s.j['bufferViews']) - 1
    def acc(s, **k): s.j['accessors'].append(k); return len(s.j['accessors']) - 1
    def node(s, **k): s.j['nodes'].append(k); return len(s.j['nodes']) - 1
    def bytes(s):
        s.j['buffers'] = [dict(byteLength=len(s.b) + (-len(s.b) % 4))]; t = json.dumps({k: v for k, v in s.j.items() if v != []}, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4); b = bytes(s.b) + b'\0' * (-len(s.b) % 4)
        return struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(b)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(b), b'BIN\0') + b

def webp(tag, k):
    side, q = Q[tag][k]; im = Image.open('%s/%s_%s.png' % (WORK, tag, k)).convert('RGB')
    if side and side != im.width:
        a = np.asarray(im, f4) / 255
        if k == 'nrm': a = a * 2 - 1
        a = np.stack([np.asarray(Image.fromarray(a[..., i], 'F').resize((side, side), Image.BOX)) for i in range(3)], -1)
        if k == 'nrm': a = a / np.maximum(np.linalg.norm(a, axis=2)[..., None], 1e-6) * .5 + .5
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    b = io.BytesIO(); im.save(b, 'webp', quality=min(q, 100), method=6, lossless=q > 100); return b.getvalue(), im.size      # 101 — без втрат (для порівнянь)

def main():
    path = next((a for a in sys.argv[1:] if a.endswith('.glb')), OUT + '/gun.glb'); geo = json.load(open(WORK + '/gun_geo.json')); info = json.load(open(OUT + '/gun.json')); piv = geo['piv']; share = geo.get('lite', {}); G = GLB(); M = {}; V_, L_ = [], []; tri = {}; tl = {}
    mat = {n: i for i, (t, names, px) in enumerate(geo['atlas']) for n in names}
    for name in piv:   # усі вершини — один за одним у спільних буферах, списки трикутників — окремо
        V, I = weld(dict(np.load('%s/m_%s.npz' % (WORK, name))), piv[name]); I = cache(I, len(V)); J = lite(V, I, max(12, int(len(I) * share.get(name, .45))), name); J = cache(J, len(V)); V, I, J = fetch(I, V, J); M[name] = (V, I, J); k = 3 if name in geo['third'] else 1; tri[name] = len(I) * k; tl[name] = len(J) * k
    off = {}; o = 0
    for n, (V, I, J) in M.items(): off[n] = o; o += len(V)
    A = np.concatenate([M[n][0] for n in M]); z = np.zeros((len(A), 1), '<i2')
    bp = G.view(np.concatenate([A[:, :3].astype('<i2'), z], 1).tobytes(), byteStride=8, target=34962); bn = G.view(np.concatenate([A[:, 3:6].astype('<i2'), z], 1).tobytes(), byteStride=8, target=34962); bu = G.view(A[:, 6:8].astype('<u2').tobytes(), byteStride=4, target=34962)
    ib = bytearray(); ia = {}
    for w in (1, 2):
        for n in M: a = M[n][w].reshape(-1).astype('<u2').tobytes(); ia[n, w] = (len(ib), len(a) // 2); ib += a + b'\0' * (-len(a) % 4)
    bi = G.view(bytes(ib), target=34963)
    for n, (V, I, J) in M.items():
        assert len(V) < 65536 and np.abs(V[:, :3]).max() <= 32767; q = [G.acc(bufferView=b, byteOffset=off[n] * st, componentType=ct, normalized=True, count=len(V), type=ty, **ex) for b, st, ct, ty, ex in ((bp, 8, 5122, 'VEC3', dict(min=V[:, :3].min(0).tolist(), max=V[:, :3].max(0).tolist())), (bn, 8, 5122, 'VEC3', {}), (bu, 4, 5123, 'VEC2', {}))]
        x = [G.acc(bufferView=bi, byteOffset=ia[n, w][0], componentType=5123, count=ia[n, w][1], type='SCALAR') for w in (1, 2)]
        G.j['meshes'].append(dict(name=n, primitives=[dict(attributes=dict(POSITION=q[0], NORMAL=q[1], TEXCOORD_0=q[2]), indices=x[0], material=mat[n], extras=dict(lite=x[1]))]))
    # вузли: чисті рухомі, під ними — сітка з масштабом
    g = lambda p: [round(p[1] / 10, 5), round(p[2] / 10, 5), round(p[0] / 10, 5)]; id_ = {}
    for i, n in enumerate(M):
        kids = [G.node(name='%s_m%s' % (n, k or ''), mesh=i, scale=[SC] * 3, **({} if not k else dict(rotation=[math.sin(math.radians(60 * k)), 0, 0, math.cos(math.radians(60 * k))]))) for k in range(3 if n in geo['third'] else 1)]; id_[n] = G.node(name=n, children=kids)
    up = {'CYL': 'CRANE', 'STAR': 'CYL'}
    for n in M:
        p = np.array(piv[n], float) - (np.array(piv[up[n]], float) if n in up else 0)
        if np.abs(p).max() > 0: G.j['nodes'][id_[n]]['translation'] = g(p)
        if n in up: G.j['nodes'][id_[up[n]]]['children'].append(id_[n])
        else: G.j['scenes'][0]['nodes'].append(id_[n])
    geom = len(G.b); sizes = {}
    for tag, names, px in geo['atlas']:
        t = {}
        for k in ('col', 'orm', 'nrm'): b, s = webp(tag, k); sizes['%s_%s' % (tag, k)] = (len(b), s[0]); G.j['images'].append(dict(bufferView=G.view(b), mimeType='image/webp', name='%s_%s' % (tag, k))); G.j['textures'].append(dict(sampler=0, extensions=dict(EXT_texture_webp=dict(source=len(G.j['images']) - 1)))); t[k] = dict(index=len(G.j['textures']) - 1)
        G.j['materials'].append(dict(name=SAVE[tag], pbrMetallicRoughness=dict(baseColorTexture=t['col'], metallicRoughnessTexture=t['orm']), normalTexture=t['nrm'], occlusionTexture=dict(t['orm'])))
    B = G.bytes(); open(path, 'wb').write(B); gz = len(gzip.compress(B, 8)); gg = len(gzip.compress(bytes(G.b[:geom]), 8)); sg = lambda d: sum(v for k, v in d.items() if k not in ('ROUND', 'CASE'))
    info['tris'] = dict(gun=sg(tri), round=tri['ROUND'], case=tri['CASE'], lite=dict(gun=sg(tl), round=tl['ROUND'], case=tl['CASE'])); info['tex'] = {k: v[1] for k, v in sizes.items()}; json.dump(info, open(OUT + '/gun.json', 'w'), separators=(',', ':'))
    print('трикутники', tri, 'зброя', sg(tri)); print('полегшений', tl, 'зброя', sg(tl)); print('вершин', len(A)); print('карти, КБ:', {k: round(v[0] / 1024, 1) for k, v in sizes.items()}); print('%s: %.1f КБ, мережею (gzip 8) %.1f КБ; геометрія %.1f КБ → %.1f КБ' % (path, len(B) / 1024, gz / 1024, geom / 1024, gg / 1024))
if __name__ == '__main__': main()
