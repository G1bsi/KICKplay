# Батл Рояль, велика карта: «замуровує» відкриті прорізи в сторонніх моделях будівель (public/models/br/bigmap_ext.glb).
# У грі всередину будівель зайти не можна (суцільний колайдер), тож відчинені ворота й двері лише обманювали: видно, що
# можна зайти, а не пускає. Скрипт закриває кожен проріз площиною, на яку копіює шматок фасаду ТІЄЇ Ж моделі (ті самі
# матеріал і текстура, UV беруться з наявних трикутників) — нових текстур і матеріалів немає.
#
#   python tools/br_ext_plugs.py            — виправити файл на місці (повторний запуск спершу знімає попередні заглушки)
#   python tools/br_ext_plugs.py --scan     — лише показати прорізи на рівні гравця (нічого не пише)
#
# Координати — локальні модельні, glTF (y — вгору). Бік: '+x' / '-x' / '+z' / '-z' — грань рамки моделі, з якої дивимось;
# u — координата вздовж фасаду (z для боків ±x, x для боків ±z), y — висота.
import json, struct, sys, os
import numpy as np

GLB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models', 'br', 'bigmap_ext.glb')
# проріз (u, y — приблизно; точні краї скрипт знаходить сам) ← звідки копіювати фасад (ref). same — той самий прямокутник на іншому боці.
PLUGS = {
    'S_barn': [
        dict(side='-z', u=(-1.61, 1.59), y=(0.0, 3.25), ref=dict(side='-z', u=(1.72, 2.72), y=(0.05, 3.3))),    # ворота: дошки стіни поруч
        dict(side='+z', u=(0.69, 1.59), y=(0.0, 1.95), ref=dict(side='+z', u=(-2.6, -1.6), y=(0.05, 2.05))),    # задні двері
    ],
    'S_factory': [
        dict(side='-z', u=(-2.63, 2.57), y=(0.0, 2.75), ref=dict(side='-z', u=(-2.55, 2.0), y=(2.85, 3.3))),    # ворота: опущена ролета (та, що згорнута над прорізом)
        dict(side='-x', u=(-1.1, 1.5), y=(0.0, 3.3), ref=dict(side='+x', same=True)),                            # бокові двері: такий самий фасад, як навпроти
    ],
    'S_hangar': [
        dict(side='+x', u=(-1.55, 1.75), y=(0.0, 5.75), depth=0.82, fit=False, ref=dict(side='+x', u=(-4.85, -2.0), y=(2.75, 6.2))),   # двері в тамбурі: дошки торця
    ],
}
SIDES = {'+x': (0, 1), '-x': (0, -1), '+z': (2, 1), '-z': (2, -1)}
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def read(path):
    b = open(path, 'rb').read(); jl = struct.unpack('<I', b[12:16])[0]
    return json.loads(b[20:20 + jl]), bytearray(b[20 + jl + 8:])
def write(path, J, BIN):
    while len(BIN) % 4: BIN.append(0)
    J['buffers'][0]['byteLength'] = len(BIN)
    js = json.dumps(J, separators=(',', ':'), ensure_ascii=False).encode('utf-8'); js += b' ' * (-len(js) % 4)
    out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(BIN)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(BIN), b'BIN\0') + bytes(BIN)
    open(path, 'wb').write(out)
def acc(J, BIN, i):
    a = J['accessors'][i]; v = J['bufferViews'][a['bufferView']]; n = NC[a['type']]; dt = np.dtype(CT[a['componentType']])
    if v.get('byteStride', 0) not in (0, dt.itemsize * n): raise Exception('interleaved buffers are not supported')
    r = np.frombuffer(bytes(BIN), dt, a['count'] * n, v.get('byteOffset', 0) + a.get('byteOffset', 0))
    return r.reshape(a['count'], n) if n > 1 else r
def strip(J, BIN):
    """знімає заглушки попереднього запуску: вони лежать у хвості файлу"""
    ex = J['asset'].get('extras', {}).get('kpPlugs')
    if not ex: return
    for m in J['meshes']: m['primitives'] = [p for p in m['primitives'] if not p.get('extras', {}).get('kpPlug')]
    del J['accessors'][ex['acc']:]; del J['bufferViews'][ex['views']:]; del BIN[ex['bin']:]
    del J['asset']['extras']['kpPlugs']
class Model:
    def __init__(self, J, BIN, mesh):
        self.prims = []
        for p in mesh['primitives']:
            P = acc(J, BIN, p['attributes']['POSITION']).astype(np.float64); U = acc(J, BIN, p['attributes']['TEXCOORD_0']).astype(np.float64)
            I = acc(J, BIN, p['indices']).astype(np.int64).reshape(-1, 3)
            self.prims.append((P[I], U[I], p.get('material')))
        self.T = np.concatenate([p[0] for p in self.prims]); self.UV = np.concatenate([p[1] for p in self.prims])
        self.mat = np.concatenate([np.full(len(p[0]), -1 if p[2] is None else p[2]) for p in self.prims])
        V = self.T.reshape(-1, 3); self.mn = V.min(0); self.mx = V.max(0)
        self.e1 = self.T[:, 1] - self.T[:, 0]; self.e2 = self.T[:, 2] - self.T[:, 0]
    def cast(self, o, d):
        pv = np.cross(d, self.e2); det = (self.e1 * pv).sum(1); ok = np.abs(det) > 1e-12; inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
        tv = o - self.T[:, 0]; u = (tv * pv).sum(1) * inv; qv = np.cross(tv, self.e1); v = (qv * d).sum(1) * inv; t = (self.e2 * qv).sum(1) * inv
        hit = ok & (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 1e-6)
        return t[hit].min() if hit.any() else np.inf
    def depth(self, side, u, y):
        """наскільки глибоко від грані рамки промінь, що йде всередину на (u, y), зустрічає модель"""
        ax, sg = SIDES[side]; d = np.zeros(3); d[ax] = -sg; o = np.zeros(3); o[ax] = (self.mx[ax] + 1) if sg > 0 else (self.mn[ax] - 1); o[2 - ax] = u; o[1] = y
        return self.cast(o, d) - 1
    def plane(self, side, dep):
        ax, sg = SIDES[side]; return (self.mx[ax] - dep) if sg > 0 else (self.mn[ax] + dep)
    def urange(self, side): ax = SIDES[side][0]; return self.mn[2 - ax], self.mx[2 - ax]

def scan(M, name):
    """прорізи на рівні гравця: промінь на висотах 0.7…1.6 м іде глибше стіни щонайменше на 0.8 м"""
    found = []
    for side in SIDES:
        u0, u1 = M.urange(side); us = np.arange(u0 + 0.05, u1, 0.1)
        dep = np.array([min(M.depth(side, u, M.mn[1] + h) for h in (0.7, 1.0, 1.3, 1.6)) for u in us])
        fin = dep[np.isfinite(dep)]; wall = np.median(fin) if len(fin) else 0.0; op = dep > wall + 0.8; k = 0
        while k < len(us):
            if not op[k]: k += 1; continue
            k0 = k
            while k < len(us) and op[k]: k += 1
            if us[k - 1] - us[k0] >= 0.45 and k0 > 0 and k < len(us): found.append((side, round(us[k0] - 0.05, 2), round(us[k - 1] + 0.05, 2), round(float(dep[k0:k].min()), 1)))
    print('%-14s %s' % (name, found or 'закрито'))
    return found
def clip(poly, axis, lim, keep_less):
    """Сазерленд — Годжмен: poly — список (u, y, s, t); лишає частину з coord ≤ lim (або ≥ lim)"""
    out = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]; ia = (a[axis] <= lim) if keep_less else (a[axis] >= lim); ib = (b[axis] <= lim) if keep_less else (b[axis] >= lim)
        if ia: out.append(a)
        if ia != ib: k = (lim - a[axis]) / (b[axis] - a[axis]); out.append(tuple(a[q] + (b[q] - a[q]) * k for q in range(4)))
    return out
def facade(M, side, ur, yr):
    """трикутники фасаду в прямокутнику ur×yr, що лежать у площині стіни (вона визначається променем у центр прямокутника)"""
    ax, sg = SIDES[side]; ua = 2 - ax
    c = M.plane(side, M.depth(side, (ur[0] + ur[1]) / 2, (yr[0] + yr[1]) / 2))
    flat = (np.abs(M.T[:, :, ax] - c) < 0.08).all(1)
    box = (M.T[:, :, ua].max(1) > ur[0]) & (M.T[:, :, ua].min(1) < ur[1]) & (M.T[:, :, 1].max(1) > yr[0]) & (M.T[:, :, 1].min(1) < yr[1])
    nrm = np.cross(M.e1, M.e2)[:, ax] * sg
    def take(sel):
        polys = []; area = 0.0
        for k in np.nonzero(sel)[0]:
            p = [(M.T[k, q, ua], M.T[k, q, 1], M.UV[k, q, 0], M.UV[k, q, 1]) for q in range(3)]
            for axis, lim, less in ((0, ur[0], False), (0, ur[1], True), (1, yr[0], False), (1, yr[1], True)):
                p = clip(p, axis, lim, less)
                if len(p) < 3: break
            if len(p) < 3: continue
            a = abs(sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))) / 2
            if a > 1e-7: polys.append((int(M.mat[k]), p)); area += a
        return polys, area
    full = (ur[1] - ur[0]) * (yr[1] - yr[0])
    polys, area = take(flat & box & (nrm > 0))            # лише грані, що дивляться назовні (без подвійних «зсередини»)
    if area < full * 0.97: polys, area = take(flat & box)
    return polys, area / full
def build(M, name, spec):
    side = spec['side']; ax, sg = SIDES[side]; ua = 2 - ax; u0, u1 = spec['u']; y0, y1 = spec['y']
    wall = min(M.depth(side, u0 - 0.25, (y0 + y1) / 2), M.depth(side, u1 + 0.25, (y0 + y1) / 2))
    is_open = lambda u, y: M.depth(side, u, y) > wall + 0.5
    if spec.get('fit', True):   # точні краї прорізу — із кроком 1 см
        ym = y0 + min(1.2, (y1 - y0) / 2)
        us = [u for u in np.arange(u0 - 0.3, u1 + 0.3, 0.01) if is_open(u, ym)]; u0, u1 = min(us) - 0.01, max(us) + 0.01
        ys = [y for y in np.arange(y1 - 0.5, y1 + 0.5, 0.01) if any(is_open(u0 + (u1 - u0) * k, y) for k in (0.2, 0.4, 0.6, 0.8))]; y1 = max(ys) + 0.01
    dep = spec.get('depth', wall + 0.03); c = M.plane(side, dep)
    ref = spec['ref']; ru = (u0, u1) if ref.get('same') else ref['u']; ry = (y0, y1) if ref.get('same') else ref['y']
    Rw, Rh = ru[1] - ru[0], ry[1] - ry[0]; Pw, Ph = u1 - u0, y1 - y0
    out = {}; cover = []
    for i in range(int(np.ceil(Pw / Rw - 1e-6))):
        tw = min(Rw, Pw - i * Rw); su = (ru[0], ru[0] + tw) if i % 2 == 0 else (ru[1] - tw, ru[1])
        for j in range(int(np.ceil(Ph / Rh - 1e-6))):
            th = min(Rh, Ph - j * Rh); sv = (ry[0], ry[0] + th) if j % 2 == 0 else (ry[1] - th, ry[1])
            polys, cov = facade(M, ref['side'], su, sv); cover.append(cov)
            for mat, p in polys:
                q = []
                for (u, y, s, t) in p:   # сусідні плитки дзеркальні — шов між ними непомітний
                    pu = u0 + i * Rw + ((u - ru[0]) if i % 2 == 0 else (ru[1] - u)); py = y0 + j * Rh + ((y - ry[0]) if j % 2 == 0 else (ry[1] - y))
                    v = [0.0, py, 0.0]; v[ax] = c; v[ua] = pu; q.append((v, (s, t)))
                e1 = np.subtract(q[1][0], q[0][0]); e2 = np.subtract(q[2][0], q[0][0])
                if np.cross(e1, e2)[ax] * sg < 0: q.reverse()   # лицем назовні: матеріали двобічні, але з вивороту світло рахується навпаки
                P, U, I = out.setdefault(mat, ([], [], [])); b = len(P)
                for v, t in q: P.append(v); U.append(t)
                for k in range(1, len(q) - 1): I.extend((b, b + k, b + k + 1))
    n = [0.0, 0.0, 0.0]; n[ax] = float(sg)
    print('  %s %s: u %.2f…%.2f, y %.2f…%.2f, площина %s=%.2f, покриття взірця %.0f…%.0f%%, матеріали %s, трикутників %d' % (
        name, side, u0, u1, y0, y1, 'xyz'[ax], c, min(cover) * 100, max(cover) * 100, sorted(out), sum(len(v[2]) for v in out.values()) // 3))
    return out, n

def main():
    J, BIN = read(GLB); strip(J, BIN)
    meshes = {m['name']: m for m in J['meshes']}
    if '--scan' in sys.argv:
        for name, m in meshes.items():
            if name.startswith('S_') and 'car' not in name: scan(Model(J, BIN, m), name)
        return
    base = dict(acc=len(J['accessors']), views=len(J['bufferViews']), bin=len(BIN))
    def add(arr, typ, ctype, target, minmax=False):
        while len(BIN) % 4: BIN.append(0)
        raw = arr.tobytes(); J['bufferViews'].append(dict(buffer=0, byteOffset=len(BIN), byteLength=len(raw), target=target)); BIN.extend(raw)
        a = dict(bufferView=len(J['bufferViews']) - 1, componentType=ctype, count=len(arr), type=typ)
        if minmax: a['min'] = [float(x) for x in arr.min(0)]; a['max'] = [float(x) for x in arr.max(0)]
        J['accessors'].append(a); return len(J['accessors']) - 1
    for name, specs in PLUGS.items():
        M = Model(J, BIN, meshes[name])
        for spec in specs:
            out, n = build(M, name, spec)
            for mat, (P, U, I) in sorted(out.items()):
                P = np.array(P, np.float32); prim = dict(attributes=dict(
                    POSITION=add(P, 'VEC3', 5126, 34962, True), NORMAL=add(np.tile(np.array(n, np.float32), (len(P), 1)), 'VEC3', 5126, 34962),
                    TEXCOORD_0=add(np.array(U, np.float32), 'VEC2', 5126, 34962)), indices=add(np.array(I, np.uint16), 'SCALAR', 5123, 34963), extras=dict(kpPlug=1))
                if mat >= 0: prim['material'] = mat
                meshes[name]['primitives'].append(prim)
    J['asset'].setdefault('extras', {})['kpPlugs'] = base
    write(GLB, J, BIN); print('записано', GLB, os.path.getsize(GLB))
    J, BIN = read(GLB)
    for name in PLUGS: scan(Model(J, BIN, {m['name']: m for m in J['meshes']}[name]), name)
main()
