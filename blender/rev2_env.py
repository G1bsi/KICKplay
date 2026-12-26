"""blender/rev2_env.py — готує світло сцени револьвера: HDR-панорама кімнати → файли для public/revolver2 (звичайний Python, без Blender).
     python blender/rev2_env.py <тека панорам> <тека виходу> [a b c] [--blur 0.5] [--q 82] [--num — лише числа stage_*.json, картинки ті самі]
   Для кожного набору бере <набір>_env/_back/_flash.npy (rev2_room.py) і числа набору з rev2_sets.py; «картки» — м'які щити світла (як у фотографа): відблиски від них шейдер рахує сам, сюди вони входять лише в розсіяне світло.
   Панорама: рівнопроміжна (H×W×3, float32, лінійні RGB), напрямок пікселя d = (cosφ·cosθ, sinθ, sinφ·cosθ), φ = (u−.5)·2π, θ = (.5−v)·π;
   осі гри: X — до дула, Y — вгору, Z — праворуч від стрільця.
   Виходи:
     env_<name>.webp   — відфільтрована кубічна карта для відблисків: грані 64,32,16,8,4 (GGX, шорсткість R[l]), мантиси зверху, порядок (E) знизу; без втрат
     back_<name>.webp  — розмитий фон (AZ, EL нижче), кодування (c/BMAX)^(1/3); поряд — той самий ракурс у світлі спалаху
     stage_<name>.json — числа набору: лампа, серпанок, 9 коефіцієнтів розсіяного світла (SH), межі фону
"""
import sys, os, json, numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rev2_sets import SETS, YAW, MOON, TOP, WIN
SZ = [64, 32, 16, 8, 4]
ROUGH = [.08 + .92 * (l / 4) ** 1.6 for l in range(5)]      # у шейдері: lod = 4·((r−.08)/.92)^.625
AZ, EL = (-75., 135.), (-26., 50.)                          # ділянка фону, градуси
BW, BH, BMAX = 640, 232, 4.

def dirs(H, W):
    u = (np.arange(W) + .5) / W; v = (np.arange(H) + .5) / H
    p = (u - .5) * 2 * np.pi; t = (.5 - v) * np.pi; P, T = np.meshgrid(p, t)
    return np.stack([np.cos(P) * np.cos(T), np.sin(T), np.sin(P) * np.cos(T)], -1).astype(np.float32)

def face(n, f):
    a = (np.arange(n) + .5) / n * 2 - 1; s, t = np.meshgrid(a, a); o = np.ones_like(s)
    d = [(o, -t, -s), (-o, -t, s), (s, o, t), (s, -o, -t), (s, -t, o), (-s, -t, -o)][f]
    d = np.stack(d, -1); return (d / np.linalg.norm(d, axis=-1, keepdims=True)).astype(np.float32)

def shrink(p, H, W):
    k = p.shape[0] // H; return p[:H * k, :W * k].reshape(H, k, W, k, 3).mean((1, 3)) if k > 1 else p

def cards(pano, C):   # додати м'які щити: азимут, висота, пів-ширина, пів-висота, м'якість краю (градуси), колір
    H, W = pano.shape[:2]; P = (np.arange(W) + .5) / W * 360 - 180; T = 90 - (np.arange(H) + .5) / H * 180; out = pano.copy(); s = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
    for az, el, ha, he, so, c in [x[:6] for x in C]: d = np.abs((P - az + 180) % 360 - 180); k = s((ha + so / 2 - d) / so)[None] * s((he + so / 2 - np.abs(T - el)) / so)[:, None]; out += k[..., None] * np.float32(c)
    return out

def prefilter(pano):
    out = []
    for l, n in enumerate(SZ):
        if not l:   # майже дзеркало: просто точки панорами, усереднені по розміру комірки
            q = shrink(pano, 256, 512); q = (q + np.roll(q, 1, 1) + np.roll(q, -1, 1) + np.concatenate([q[1:], q[-1:]]) + np.concatenate([q[:1], q[:-1]])) / 5; F = []
            for f in range(6): R = face(n, f); u = ((np.arctan2(R[..., 2], R[..., 0]) / (2 * np.pi) + .5) * 512 - .5) % 512; v = np.clip((.5 - np.arcsin(R[..., 1]) / np.pi) * 256 - .5, 0, 254.99); i, j = np.floor(u).astype(int), np.floor(v).astype(int); a, b = (u - i)[..., None], (v - j)[..., None]; g = lambda x, y: q[j + y, (i + x) % 512]; F.append(((g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b).astype(np.float32))
            out.append(F); continue
        H = 128 if l < 3 else 64; q = shrink(pano, H, H * 2) if pano.shape[0] > H else pano
        D = dirs(*q.shape[:2]).reshape(-1, 3); th = (.5 - (np.arange(q.shape[0]) + .5) / q.shape[0]) * np.pi
        w = np.repeat(np.cos(th), q.shape[1]).astype(np.float32); C = q.reshape(-1, 3).astype(np.float32)
        a2 = max(ROUGH[l] ** 2, .02) ** 2; F = []
        for f in range(6):
            R = face(n, f).reshape(-1, 3); r = np.zeros((len(R), 3), np.float32)
            for s in range(0, len(R), 256):
                c = np.clip(R[s:s + 256] @ D.T, -1, 1); nh2 = (1 + c) * .5                       # N = V = R: (N·H)² = (1 + N·L)/2
                k = a2 / (nh2 * (a2 - 1) + 1) ** 2 * np.maximum(c, 0) * w; k /= k.sum(1, keepdims=True); r[s:s + 256] = k @ C
            F.append(r.reshape(n, n, 3))
        out.append(F)
    return out

def sh9(pano):
    q = shrink(pano, 64, 128); D = dirs(*q.shape[:2]); x, y, z = D[..., 0], D[..., 1], D[..., 2]
    th = (.5 - (np.arange(q.shape[0]) + .5) / q.shape[0]) * np.pi; w = (np.cos(th)[:, None] * (np.pi / q.shape[0]) * (2 * np.pi / q.shape[1])).astype(np.float32)
    B = [.282095 * np.ones_like(x), .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y)]
    A = [np.pi, 2.094395, 2.094395, 2.094395] + [.785398] * 5
    return [[float((q[..., c] * b * w).sum() * a / np.pi) for c in range(3)] for a, b in zip(A, B)]     # одразу опромінення/π

def rgbe(c):
    m = np.maximum(c.max(-1), 1e-9); e = np.clip(np.ceil(np.log2(m)), -14, 15); k = 2. ** e
    return np.round(np.clip(c / k[..., None], 0, 1) * 255).astype(np.uint8), (e + 128).astype(np.uint8)

def disc_blur(img, deg_per_px, radius_deg, hl=0.):
    """боке: згортка з диском (світлі точки стають кружечками)"""
    r = radius_deg / deg_per_px; n = int(np.ceil(r)) + 1; y, x = np.mgrid[-n:n + 1, -n:n + 1]; d = np.hypot(x, y)
    k = np.clip(r + .5 - d, 0, 1) * (1 + .35 * np.clip(d / r, 0, 1) ** 4); k /= k.sum()
    H, W = img.shape[:2]; F = [np.fft.rfft2(np.pad(img[..., c], ((n, n), (n, n)), mode='edge')) for c in range(3)]
    K = np.zeros((H + 2 * n, W + 2 * n)); K[:2 * n + 1, :2 * n + 1] = k; K = np.roll(K, (-n, -n), (0, 1)); fk = np.fft.rfft2(K)
    return np.stack([np.fft.irfft2(f * fk, K.shape)[n:n + H, n:n + W] for f in F], -1)

def back(pano, blur):
    H, W = pano.shape[:2]; S = 3; a = np.radians(np.linspace(AZ[0], AZ[1], BW * S, endpoint=False)); e = np.radians(np.linspace(EL[1], EL[0], BH * S, endpoint=False))
    u = ((a / (2 * np.pi) + .5) * W - .5) % W; v = np.clip((.5 - e / np.pi) * H - .5, 0, H - 1.001)
    u0 = np.floor(u).astype(int); v0 = np.floor(v).astype(int); fu = (u - u0)[None, :, None]; fv = (v - v0)[:, None, None]
    g = lambda i, j: pano[np.ix_(np.clip(v0 + j, 0, H - 1), (u0 + i) % W)]
    im = (g(0, 0) * (1 - fu) + g(1, 0) * fu) * (1 - fv) + (g(0, 1) * (1 - fu) + g(1, 1) * fu) * fv
    im = disc_blur(im, (AZ[1] - AZ[0]) / (BW * S), blur); return np.maximum(im.reshape(BH, S, BW, S, 3).mean((1, 3)), 0)

def enc(c): return np.round(np.clip(c / BMAX, 0, 1) ** (1 / 3.) * 255).astype(np.uint8)

if __name__ == '__main__':
    a = sys.argv[1:]; opt = lambda k, d: a[a.index(k) + 1] if k in a else d; src, out = a[0], a[1]; blur = float(opt('--blur', '.5')); os.makedirs(out, exist_ok=True)
    if '--try' in a: SETS.update({k: {**SETS[v['room']], **v} for k, v in json.load(open(opt('--try', ''), encoding='utf-8')).items()})     # проби світла: {ім'я: {room: набір-основа, …зміни}}
    for name in [x for x in a[2:] if x in SETS] or list(SETS):
        S = SETS[name]; room = S.get('room', name); pano = np.load(f'{src}/{room}_env.npy').astype(np.float32); lit = cards(np.minimum(pano, 6), S['cards']); num = '--num' in a; env = [] if num else prefilter(np.minimum(pano, 6)); Wd, Hh = SZ[0] * 6, sum(SZ); M = np.zeros((Hh * 2, Wd, 3), np.uint8); y = 0
        for F, n in zip(env, SZ):
            for f, c in enumerate(F): m, e = rgbe(c); M[y:y + n, f * n:f * n + n] = m; M[Hh + y:Hh + y + n, f * n:f * n + n] = e[..., None]
            y += n
        if not num: Image.fromarray(M).save(f'{out}/env_{name}.webp', lossless=True, quality=100, method=6)
        if '--env' not in a and not num: Image.fromarray(np.concatenate([enc(back(np.load(f'{src}/{room}_{k}.npy').astype(np.float32), blur)) for k in ('back', 'flash')], 0)).save(f'{out}/back_{name}.webp', quality=int(opt('--q', '82')), method=6)
        J = {k: S[k] for k in ('lamp', 'haze', 'cool', 'mix', 'flash', 'moonc', 'moonp', 'city', 'wood', 'turn', 'cards')}; m = np.array(MOON, 'd') / np.linalg.norm(MOON); y = np.radians(YAW); J['cool'] = [round(float(v), 4) for v in (m[0] * np.cos(y) - m[2] * np.sin(y), m[1], m[0] * np.sin(y) + m[2] * np.cos(y))] + [S['cool']]; J.update(sh=[[round(x, 4) for x in s] for s in sh9(lit)], az=AZ, el=EL, yaw=YAW, moon=MOON, top=TOP, win=WIN, soft=blur); json.dump(J, open(f'{out}/stage_{name}.json', 'w'), separators=(',', ':'))
        print(name, 'env', os.path.getsize(f'{out}/env_{name}.webp'), 'back', os.path.getsize(f'{out}/back_{name}.webp'), 'макс', float(lit.max()), 'сер', float(lit.mean()))
