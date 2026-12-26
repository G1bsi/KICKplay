# br3_handlib.py — спільні інструменти для рук від першої особи (br3): шум, SDF, полігонізація, сплайни, кістки, PNG.
# Сам нічого не запускає; його підключають blender/br3_hands.py і blender/br3_hands_anim.py. Потрібен лише numpy.
import numpy as np, math, struct, zlib, time, sys
for _s in (sys.stdout, sys.stderr):
    try: _s.reconfigure(encoding='utf-8')
    except Exception: pass

T0 = time.time()
def log(*a): print('[рука %6.1f]' % (time.time() - T0), *a, flush=True)
F32 = np.float32

# ---------- дрібне ----------
def A(*a): return np.array(a, float)
def unit(v, axis=-1):
    v = np.asarray(v, float); return v / np.maximum(np.linalg.norm(v, axis=axis, keepdims=True), 1e-12)
def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t
def smin(a, b, k):   # гладке об'єднання (поліном 2-го порядку)
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)

def pchip(xs, ys):   # монотонний кубічний сплайн без «перельотів»
    xs = np.asarray(xs, float); ys = np.asarray(ys, float); h = np.diff(xs); d = np.diff(ys) / h; m = np.zeros_like(ys)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        if d[i - 1] * d[i] <= 0: m[i] = 0
        else:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    def f(x):
        x = np.clip(x, xs[0], xs[-1]); i = np.clip(np.searchsorted(xs, x, side='right') - 1, 0, len(xs) - 2); t = (x - xs[i]) / h[i]
        return (1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h[i] * m[i] + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h[i] * m[i + 1]
    return f

# ---------- шум ----------
def _hash(ix, iy, iz, seed):
    n = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + iz.astype(np.int64) * 1274126177 + seed * 144665) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff; n = ((n ^ (n >> 16)) * 2246822519) & 0xffffffff; return (n ^ (n >> 13)) & 0xffffffff
def noise(p, f=1.0, seed=0):   # градієнтний шум ~[-1..1], p — (n,3)
    q = np.asarray(p, float) * f; i = np.floor(q).astype(np.int64); r = q - i; w = r * r * r * (r * (r * 6 - 15) + 10); out = np.zeros(len(q))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
                a = (h & 0xffff) / 65536.0 * 2 * math.pi; z = ((h >> 16) & 0xffff) / 32768.0 - 1; s = np.sqrt(np.maximum(0, 1 - z * z))
                g = s * np.cos(a) * (r[:, 0] - dx) + s * np.sin(a) * (r[:, 1] - dy) + z * (r[:, 2] - dz)
                out += g * np.where(dx, w[:, 0], 1 - w[:, 0]) * np.where(dy, w[:, 1], 1 - w[:, 1]) * np.where(dz, w[:, 2], 1 - w[:, 2])
    return out * 1.6
def fbm(p, f=1.0, o=4, seed=0, g=.5, lac=2.03):
    s = np.zeros(len(p)); a = 1; t = 0
    for k in range(o): s += a * noise(p, f, seed + k * 17); t += a; a *= g; f *= lac
    return s / t

# ---------- полігонізація SDF (naive surface nets) ----------
def nets(f, org, h):
    f = f.astype(F32); nx, ny, nz = f.shape; ins = f < 0
    c = np.zeros((nx - 1, ny - 1, nz - 1), np.uint8)
    for a in (0, 1):
        for b in (0, 1):
            for d in (0, 1): c += ins[a:nx - 1 + a, b:ny - 1 + b, d:nz - 1 + d]
    act = (c > 0) & (c < 8); I = np.argwhere(act); idx = np.full(act.shape, -1, np.int32); idx[act] = np.arange(len(I))
    i, j, k = I.T; C = np.stack([f[i + a, j + b, k + d] for a in (0, 1) for b in (0, 1) for d in (0, 1)], 1); acc = np.zeros((len(I), 3)); cnt = np.zeros(len(I))
    off = np.array([(a, b, d) for a in (0, 1) for b in (0, 1) for d in (0, 1)], float)
    for u in range(8):
        for ax in range(3):
            v = u | (4 >> ax)
            if v == u: continue
            fu, fv = C[:, u], C[:, v]; m = (fu < 0) != (fv < 0); t = np.where(m, fu / np.where(m, fu - fv, 1), 0)[:, None]
            acc += np.where(m[:, None], off[u] + t * (off[v] - off[u]), 0); cnt += m
    V = (I + acc / cnt[:, None]) * h + np.asarray(org, float); Q = []
    for ax in range(3):
        s0 = [slice(None)] * 3; s1 = [slice(None)] * 3; s0[ax] = slice(0, -1); s1[ax] = slice(1, None); a, b = ins[tuple(s0)], ins[tuple(s1)]; ch = a != b
        E = np.argwhere(ch); u, w = (ax + 1) % 3, (ax + 2) % 3; ok = (E[:, u] > 0) & (E[:, w] > 0) & (E[:, u] < f.shape[u] - 1) & (E[:, w] < f.shape[w] - 1); E = E[ok]
        def at(du, dw): G = E.copy(); G[:, u] -= du; G[:, w] -= dw; return idx[G[:, 0], G[:, 1], G[:, 2]]
        q = np.stack([at(1, 1), at(0, 1), at(0, 0), at(1, 0)], 1); fl = ~a[tuple(E.T)]; q[fl] = q[fl][:, ::-1]; Q.append(q)
    Q = np.concatenate(Q); Q = Q[(Q >= 0).all(1)]; return V, Q

def sample(f, org, h, p, order=1):   # трилінійна вибірка поля
    q = (np.asarray(p, float) - org) / h; q = np.clip(q, 0, np.array(f.shape) - 1.001); i = q.astype(np.int64); r = q - i; o = 0
    for a in (0, 1):
        for b in (0, 1):
            for d in (0, 1): o = o + f[i[:, 0] + a, i[:, 1] + b, i[:, 2] + d] * np.where(a, r[:, 0], 1 - r[:, 0]) * np.where(b, r[:, 1], 1 - r[:, 1]) * np.where(d, r[:, 2], 1 - r[:, 2])
    return o
def grad(f, org, h, p, e=None):
    e = e or h; g = np.zeros((len(p), 3))
    for a in range(3): d = np.zeros(3); d[a] = e; g[:, a] = (sample(f, org, h, p + d) - sample(f, org, h, p - d)) / (2 * e)
    return g

# ---------- сітки ----------
def tris(Q):
    Q = np.asarray(Q); return Q if Q.shape[1] == 3 else np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])
def vnormals(V, Q):
    T = tris(Q); a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]; n = np.cross(b - a, c - a); N = np.zeros_like(V)
    for k in range(3):
        for d in range(3): N[:, d] += np.bincount(T[:, k], n[:, d], len(V))
    return unit(N)
def uedges(Q, diag=False):
    k = Q.shape[1]; E = [np.stack([Q[:, i], Q[:, (i + 1) % k]], 1) for i in range(k)]
    if diag and k == 4: E += [Q[:, [0, 2]], Q[:, [1, 3]]]
    E = np.sort(np.concatenate(E), 1); return np.unique(E, axis=0)
class Lap:   # швидке усереднення по сусідах
    def __init__(s, E, n): s.a, s.b = E[:, 0], E[:, 1]; s.n = n; s.d = np.maximum(np.bincount(s.a, minlength=n) + np.bincount(s.b, minlength=n), 1)
    def __call__(s, x):
        if x.ndim == 1: return (np.bincount(s.a, x[s.b], s.n) + np.bincount(s.b, x[s.a], s.n)) / s.d
        return np.stack([s(x[:, k]) for k in range(x.shape[1])], 1)
def smooth(x, L, n=1, k=.5):
    for _ in range(n): x = x + k * (L(x) - x)
    return x
def subdivide(V, Q, attrs=()):   # одне лінійне подрібнення квадів (4 квади з одного) + атрибути
    n = len(V); k = 4; e = np.stack([np.stack([Q[:, i], Q[:, (i + 1) % 4]], 1) for i in range(4)], 1).reshape(-1, 2); key = np.sort(e, 1); U, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1, 4)
    def ext(x): return np.concatenate([x, (x[U[:, 0]] + x[U[:, 1]]) / 2, x[Q].mean(1)])
    m = n + len(U); f = m + np.arange(len(Q)); R = np.concatenate([np.stack([Q[:, i], n + inv[:, i], f, n + inv[:, (i + 3) % 4]], 1) for i in range(4)])
    return ext(V), R, [ext(np.asarray(a, float)) for a in attrs]

# ---------- кістки ----------
def rotv(axis, a):   # матриця повороту навколо осі
    x, y, z = unit(axis); c, s = math.cos(a), math.sin(a); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])
def frame(y, z):   # стовпці X,Y,Z: Y — уздовж кістки, Z — тильний бік
    y = unit(y); z = np.asarray(z, float); z = unit(z - y * np.dot(y, z)); return np.stack([np.cross(y, z), y, z], 1)
rad = math.radians

# ---------- PNG без сторонніх бібліотек ----------
def png(path, a):
    a = np.asarray(a); a = a if a.dtype in (np.uint8, np.uint16) else (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)
    if a.ndim == 2: a = a[:, :, None]
    h, w, c = a.shape; ct = {1: 0, 3: 2, 4: 6}[c]; bd = 16 if a.dtype == np.uint16 else 8
    raw = a.astype('>u2').tobytes() if bd == 16 else a.tobytes(); st = len(raw) // h; raw = b''.join(b'\0' + raw[i * st:(i + 1) * st] for i in range(h))
    def ch(t, d): x = t + d; return struct.pack('>I', len(d)) + x + struct.pack('>I', zlib.crc32(x) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, bd, ct, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 6)) + ch(b'IEND', b''))
def lin2srgb(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)
def srgb2lin(x): return np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
