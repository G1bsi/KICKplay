# cashhunt2_tex.py — текстури нового Cash Hunt (тир). Звичайний python (numpy + Pillow + OpenCV), Blender не потрібен:
#   python blender/cashhunt2_tex.py [тека виходу]
# Дошки — власні процедурні поверхні проєкту (E:/KICKplay-work/br3/art/walls/master: planks, planksp, wood).
#   back_c/back_n   — темна стіна позаду мішеней;  side_c/side_n — фарбовані дошки рами;  desk_c/desk_n — прилавок
#   *_c: колір (sRGB);  *_n: R, G — нахил поверхні, B — шорсткість
#   tin.webp — поле для емалі: R — де відкололась фарба (поле, поріг ставить шейдер), G — подряпини, B — бруд
import sys, os, numpy as np, cv2
from PIL import Image
SRC = 'E:/KICKplay-work/br3/art/walls/master/'; OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'cashhunt2')
rd = lambda n: np.asarray(Image.open(SRC + n + '.png').convert('RGB')).astype(np.float32) / 255
rs = lambda a, n: cv2.resize(a, (n, n), interpolation=cv2.INTER_AREA)
def save(a, name, q):
    p = os.path.join(OUT, name); Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(p, quality=q, method=6); print(name, a.shape[:2], os.path.getsize(p) // 1024, 'КБ')
def surf(src, dst, n, q, qn):
    c = rs(rd(src + '_color'), n); b = cv2.GaussianBlur(c, (0, 0), .8); c = np.clip(c + .4 * (c - b), 0, 1); save(c, dst + '_c.webp', q)
    nn = rs(rd(src + '_normal'), n); r = rs(rd(src + '_rough'), n)[..., :1]; ao = rs(rd(src + '_ao'), n)[..., :1]
    save(np.concatenate([nn[..., :2], r], -1), dst + '_n.webp', qn)
    print('  середній колір', c.mean((0, 1)).round(3), 'шорсткість', float(r.mean()).__round__(2), 'ao', float(ao.min()).__round__(2))
def fbm(n, f, oct, seed, gain=.55):
    r = np.random.default_rng(seed); o = np.zeros((n, n), np.float32); a = 1; t = 0
    for k in range(oct):
        m = f * 2 ** k
        if m > n // 2: break
        g = r.random((m, m), np.float32); g = np.pad(g, 2, mode='wrap'); z = cv2.resize(g, None, fx=n / m, fy=n / m, interpolation=cv2.INTER_CUBIC); s = round(2 * n / m); o += a * z[s:s + n, s:s + n]; t += a; a *= gain
    return o / t
def tin(n=1024):
    rng = np.random.default_rng(5)
    a = fbm(n, 6, 7, 1, .62); a = (a - a.min()) / (a.max() - a.min()); b = fbm(n, 22, 6, 2, .66); b = (b - b.min()) / (b.max() - b.min())
    chip = np.clip(.5 + (a - .5) * .9 + (b - .5) * 1.0, 0, 1)
    # подряпини: тонкі дуги різної довжини, краї плитки замикаються
    s = np.zeros((n * 2, n * 2), np.uint8)
    for k in range(230):
        x, y = rng.random(2) * n; L = rng.exponential(.10) * n + 12; an = rng.random() * 6.28; bend = rng.normal(0, .6); pts = []
        for i in range(14): t = i / 13; pts.append((x + np.cos(an + bend * t) * L * t, y + np.sin(an + bend * t) * L * t))
        v = int(rng.uniform(70, 255)); P = np.array(pts)
        for dx in (-n, 0, n):
            for dy in (-n, 0, n): cv2.polylines(s, [np.int32((P + [dx, dy]) * 2 * 8)], False, v, 1 if rng.random() < .8 else 2, cv2.LINE_AA, 3)
    s = cv2.resize(s, (n, n), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    g = fbm(n, 4, 7, 9, .6); g = np.clip((g - g.mean()) / g.std() * .22 + .4, 0, 1)
    # дрібні цятки
    d = np.zeros((n, n), np.float32)
    for k in range(260): x, y = rng.integers(0, n, 2); cv2.circle(d, (int(x), int(y)), int(rng.integers(1, 3)), float(rng.uniform(.3, 1)), -1, cv2.LINE_AA)
    save(np.stack([chip, np.clip(s * 1.25, 0, 1), np.clip(g + .35 * d, 0, 1)], -1), 'tin.webp', 72)
surf('planks', 'back', 1024, 46, 40); surf('planksp', 'side', 1024, 50, 44); surf('wood', 'desk', 1024, 50, 44); tin(768)
