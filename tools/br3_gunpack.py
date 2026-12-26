# br3_gunpack.py — збирає готову зброю br3: GLB з рухомими частинами й мітками та стислі текстури для гри.
# Запуск: python tools/br3_gunpack.py <модель>[,<модель>…] [розмір текстури в GLB=1024]    (після geo, bake і br3_gunpaint.py)
# Вихід у робочій теці: <модель>.glb (частини = окремі вузли, начало вузла = вісь руху; порожні вузли — мітки muzzle, eject, eye, dot, x3, grip, supp),
#   web/<модель>_c.webp — колір sRGB; web/<модель>_n.webp — R,G нормаль, B шорсткість; <модель>_ground.glb — на землю, без текстур.
# Осі GLB — звичайні для glTF: (x, y, z)gltf = (x, z, -y)blender, метри. Атрибути вершин: _AO (затінення 0..1), _MAT (номер матеріалу з MATS), _WEAR (наскільки деталь труть руки).
import sys, os, json, struct, glob, io
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import br3_gunpaint as gp
W = gp.WORK + '/'; f4 = np.float32
SIZE = {'rifle': 1024, 'carbine': 896, 'sniper': 896, 'smg': 768, 'shotgun': 768, 'pistol': 640, 'kit': 1024}     # сторона текстур у грі; решта — 512
GY = lambda P: np.stack([P[..., 0], P[..., 2], -P[..., 1]], -1)

class GLB:
    def __init__(s): s.b = bytearray(); s.j = dict(asset=dict(version='2.0', generator='br3_gunpack'), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], accessors=[], bufferViews=[], materials=[], textures=[], images=[], samplers=[dict(magFilter=9729, minFilter=9987)], buffers=[])
    def view(s, d, target=None):
        while len(s.b) % 4: s.b.append(0)
        v = dict(buffer=0, byteOffset=len(s.b), byteLength=len(d)); v.update({'target': target} if target else {}); s.b += d; s.j['bufferViews'].append(v); return len(s.j['bufferViews']) - 1
    def acc(s, a, typ, target=34962):
        a = np.asarray(a); ct = {np.dtype('f4'): 5126, np.dtype('u2'): 5123, np.dtype('u4'): 5125, np.dtype('u1'): 5121}[a.dtype]; q = dict(bufferView=s.view(a.tobytes(), target), componentType=ct, count=len(a), type=typ)
        if typ == 'VEC3' and ct == 5126: q['min'] = a.min(0).tolist(); q['max'] = a.max(0).tolist()
        s.j['accessors'].append(q); return len(s.j['accessors']) - 1
    def image(s, path): s.j['images'].append(dict(bufferView=s.view(open(path, 'rb').read()), mimeType='image/png')); s.j['textures'].append(dict(source=len(s.j['images']) - 1, sampler=0)); return len(s.j['textures']) - 1
    def node(s, **k): s.j['nodes'].append(k); return len(s.j['nodes']) - 1
    def save(s, f):
        s.j['buffers'] = [dict(byteLength=len(s.b))]; j = {k: v for k, v in s.j.items() if v != []}; t = json.dumps(j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4); b = bytes(s.b) + b'\0' * (-len(s.b) % 4)
        open(f, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(b)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(b), b'BIN\0') + b)

def weld(P, no, uv, *ex):   # трикутники -> вершини без повторів
    k = np.concatenate([np.round(P * 5e4), np.round(no * 200), np.round(uv * 16384)] , -1).reshape(-1, 8).astype(np.int64); _, ix, inv = np.unique(k, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1); n = len(ix)
    avg = [np.bincount(inv, e.reshape(-1).astype('d'), n) / np.bincount(inv, minlength=n) for e in ex]; return P.reshape(-1, 3)[ix], no.reshape(-1, 3)[ix], uv.reshape(-1, 2)[ix], inv.reshape(-1, 3), avg
def order(I, nv):   # простий порядок трикутників і вершин під кеш відеокарти
    I = I[np.argsort(I.min(1), kind='stable')]; u, ix = np.unique(I.reshape(-1), return_index=True); r = u[np.argsort(ix)]; m = np.zeros(nv, int); m[r] = np.arange(len(r)); return m[I], r

def model(name, res=1024):
    D = json.load(open(W + name + '.json')); ao = np.load(W + name + '_ao.npy').astype(f4); mk = np.load(W + name + '_mask.npy').astype(f4); R = ao.shape[0]; cov = ao[..., 3] > 0; ao = gp.fill(ao[..., :3], cov, 6); mat = gp.fill(mk[..., :1], mk[..., 3] > 0, 6)[..., 0]
    G = GLB(); tx = {k: G.image('%s%s_%s_%d.png' % (W, name, k, res)) for k in ('col', 'orm', 'nrm')}; G.j['materials'].append(dict(name=name, pbrMetallicRoughness=dict(baseColorTexture=dict(index=tx['col']), metallicRoughnessTexture=dict(index=tx['orm'])), normalTexture=dict(index=tx['nrm']), occlusionTexture=dict(index=tx['orm']))); nt = nv = 0; kids = []; info = []
    for f in sorted(glob.glob(W + name + '_*.npz')):
        p = os.path.basename(f)[len(name) + 1:-4]; d = np.load(f); P = d['co'][d['tv']]; uv = d['uv']; no = d['no']; pv = np.array(D['piv'].get(p, (0, 0, 0)), f4); c = uv.mean(1, keepdims=True); s = np.clip(((uv * .82 + c * .18) * R).astype(int), 0, R - 1); a = ao[s[..., 1], s[..., 0]]; m = mat[s[..., 1], s[..., 0]]; mid = np.clip(np.round(m * 32).astype(int) - 1, 0, len(gp.MATS) - 1)
        # матеріал вершини = найчастіший у трикутнику, щоб не було смуг між ними
        mid = np.sort(mid, 1)[:, 1:2].repeat(3, 1); v, n, t, I, (va, vm) = weld((P - pv) * .001, no, uv, a[..., 0] ** .9 * (.35 + .65 * a[..., 1] ** .8), mid); I, r = order(I, len(v)); v, n, t, va, vm = v[r], n[r], t[r], va[r], vm[r]; n = n / np.maximum(np.linalg.norm(n, axis=1)[:, None], 1e-9)
        at = dict(POSITION=G.acc(GY(v).astype(f4), 'VEC3'), NORMAL=G.acc(GY(n).astype(f4), 'VEC3'), TEXCOORD_0=G.acc(np.stack([t[:, 0], 1 - t[:, 1]], 1).astype(f4), 'VEC2'), _AO=G.acc(va.astype(f4), 'SCALAR'), _MAT=G.acc(np.round(vm).astype(f4), 'SCALAR'))
        G.j['meshes'].append(dict(name=p, primitives=[dict(attributes=at, indices=G.acc(I.reshape(-1).astype('u2' if len(v) < 65536 else 'u4'), 'SCALAR', 34963), material=0)])); kids.append(G.node(name=p, mesh=len(G.j['meshes']) - 1, translation=GY(pv * .001).tolist())); nt += len(I); nv += len(v); info.append('%s %d' % (p, len(I)))
    for k, q in D['marks'].items(): kids.append(G.node(name=k, translation=GY(np.array(q, f4) * .001).tolist()))
    G.j['nodes'].append(dict(name=name, children=kids, extras=dict(slide={k: [x * .001 for x in (v[0], v[2], -v[1])] for k, v in D.get('slide', {}).items()}, mats=D['mats']))); G.j['scenes'][0]['nodes'] = [len(G.j['nodes']) - 1]; G.save(W + name + '.glb'); print('%s.glb: %d трикутників, %d вершин, %.0f КБ (%s)' % (name, nt, nv, os.path.getsize(W + name + '.glb') / 1024, ', '.join(info))); return nt, nv

def web(name, qc=70, qn=70):   # для гри: колір окремо, нормаль + шорсткість разом; метал = яскравість кольору на металевих деталях
    os.makedirs(W + 'web', exist_ok=True); S = SIZE.get(name, 512); im = {k: Image.open('%s%s_%s_2048.png' % (W, name, k)).convert('RGB') for k in ('col', 'nrm', 'orm')}; r = im['col'].width
    def down(a, lin=False):   # усереднення в лінійному просторі
        a = np.asarray(a, f4) / 255; a = np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4) if lin else a; b = np.stack([np.asarray(Image.fromarray(a[..., i], 'F').resize((S, S), Image.BOX)) for i in range(3)], -1); return b
    c = down(im['col'], True); c = np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-6) ** (1 / 2.4) - .055); n = down(im['nrm']) * 2 - 1; n /= np.maximum(np.linalg.norm(n, axis=2)[..., None], 1e-6); o = down(im['orm'])
    # втрачену дрібність нормалей переносимо в шорсткість, щоб відблиск не рябів
    n0 = down(im['nrm']) * 2 - 1; L = np.clip(np.linalg.norm(n0, axis=2), .5, 1); ro = np.sqrt(np.clip(o[..., 1] ** 2 + np.clip((1 - L) * .8, 0, .25), 0, 1)); B = np.stack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, ro], -1); u8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    a, b = W + 'web/%s_c.webp' % name, W + 'web/%s_n.webp' % name; u8(c).save(a, quality=qc, method=6); u8(B).save(b, quality=qn, method=6); q = (os.path.getsize(a) / 1024, os.path.getsize(b) / 1024); print('  для гри %d²: колір %.0f КБ, нормаль+шорсткість %.0f КБ' % (S, *q)); return sum(q)

def ground(name):   # модель на землю: колір і затінення у вершинах
    f = W + name + '@world.npz'
    if not os.path.exists(f): return
    d = np.load(f); gs = json.load(open(W + name + '@world.json')); P = d['co'][d['tv']]; C = np.array([gp.MAT[k][0] for k in gs], f4); M = np.array([gp.MATS.index(k) for k in gs])
    m = d['g'][:, None].repeat(3, 1); v, n, t, I, (va, vm) = weld(P * .001, d['no'], np.zeros(P.shape[:2] + (2,), f4) + (m[..., None] / 100.), d['ao'], m); I, r = order(I, len(v)); v, n, va, vm = v[r], n[r], va[r], np.round(vm[r]).astype(int); G = GLB(); G.j['materials'].append(dict(name='ground', pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=.6)))
    at = dict(POSITION=G.acc(GY(v).astype(f4), 'VEC3'), NORMAL=G.acc(GY(n).astype(f4), 'VEC3'), COLOR_0=G.acc(C[vm].astype(f4), 'VEC3'), _AO=G.acc(va.astype(f4), 'SCALAR'), _MAT=G.acc(M[vm].astype(f4), 'SCALAR')); G.j['meshes'].append(dict(name=name, primitives=[dict(attributes=at, indices=G.acc(I.reshape(-1).astype('u2'), 'SCALAR', 34963), material=0)])); G.j['scenes'][0]['nodes'] = [G.node(name=name, mesh=0)]; G.save(W + name + '_ground.glb'); print('  на землі: %d трикутників, %.0f КБ' % (len(I), os.path.getsize(W + name + '_ground.glb') / 1024))

if __name__ == '__main__':
    a = sys.argv[1:]; s = 0
    for n in a[0].split(','): model(n, int(a[1]) if len(a) > 1 else 1024); s += web(n); ground(n)
    print('текстури разом %.0f КБ' % s)
