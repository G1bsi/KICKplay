# Власні текстури-«деталі» споруд (замість поверхонь Poly Haven): штукатурка, дошки, метал, покрівля, камінь, тканина, солома, кора, цегла.
#   python tools/br_textures_own.py     → public/models/br/tex/o_*.jpg
# Усі процедурні, безшовні. Формат спільний: 0.5 у файлі = «без змін» (шейдер множить колір вершини на texel*2).
import os
import numpy as np
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models', 'br', 'tex'); S = 512
yy, xx = np.mgrid[0:S, 0:S] / S                                       # y — згори вниз
def vn(cx, cy, seed):
    """безшовний шум із різною частотою по x та y"""
    r = np.random.default_rng(seed).random((cy, cx))
    def ax(c): t = np.arange(S) / S * c; i = np.floor(t).astype(int); f = t - i; return i, (i + 1) % c, f * f * (3 - 2 * f)
    x0, x1, fx = ax(cx); y0, y1, fy = ax(cy); fx = fx[None]; fy = fy[:, None]
    return (r[y0][:, x0] * (1 - fx) + r[y0][:, x1] * fx) * (1 - fy) + (r[y1][:, x0] * (1 - fx) + r[y1][:, x1] * fx) * fy
def fbm(cx, cy, n, seed):
    o = 0; t = 0; a = 1.0
    for k in range(n): o = o + vn(cx * 2 ** k, cy * 2 ** k, seed + k) * a; t += a; a *= 0.55
    return o / t
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): t = t[..., None] if np.ndim(a) == 3 or np.ndim(b) == 3 or np.ndim(b) == 1 else t; return a * (1 - t) + b * t
def rgb(m): return np.repeat(m[..., None], 3, 2)
def save(n, m):
    if m.ndim == 2: m = rgb(m)
    m = m / m.mean(); p = os.path.join(OUT, n + '.jpg'); Image.fromarray(np.uint8(np.clip(m * 0.5, 0, 1) * 255 + 0.5)).save(p, quality=86, optimize=True); print(n, os.path.getsize(p), 'std', round(float((m * 0.5).std()), 3))

# штукатурка (3 м): рівна, з м'якими плямами, потьоками, волосяними тріщинами й кількома сколами
m = 0.90 + 0.20 * fbm(3, 3, 5, 1); m *= 0.95 + 0.10 * vn(128, 128, 9); m *= 1 - 0.12 * sm(0.55, 0.85, fbm(14, 2, 3, 20))
cr = np.abs(fbm(4, 4, 5, 30) - 0.5); m *= 1 - 0.22 * (1 - sm(0.0, 0.006, cr)) * sm(0.5, 0.62, vn(4, 4, 37))
ch = sm(0.735, 0.75, fbm(7, 7, 4, 40)); m = mix(rgb(m), np.array([0.80, 0.74, 0.66]), ch * 0.8); save('o_plaster', m)

# дошки (1.6 м): 8 дощок уздовж v, волокно, сучки, темні щілини
N = 8; c = xx * N; i = np.floor(c).astype(int); f = c - i; R = np.random.default_rng(50)
tone = R.random(N) * 0.20 - 0.10; sh = R.integers(0, S, N)
g = fbm(48, 3, 4, 51); g2 = fbm(110, 5, 2, 58); g = np.take_along_axis(g, (np.arange(S)[:, None] * 1 + sh[i]) % S, 0); m = (1 + tone[i]) * (0.80 + 0.30 * g + 0.12 * g2)
for k in range(N):
    for _ in range(1 + k % 2 - (k % 4 == 0)):
        y0 = R.random(); x0 = (k + 0.25 + 0.5 * R.random()) / N; dy = (yy - y0 + 0.5) % 1 - 0.5; d = np.hypot((xx - x0) * 70, dy * 34); m = np.where(i == k, m * (1 - 0.24 * np.exp(-d ** 2)) * (1 + 0.07 * np.sin(d * 5) * np.exp(-d * 0.45)), m)
e = np.minimum(f, 1 - f); m *= 0.42 + 0.58 * sm(0.008, 0.05, e); cut = (yy + sh[i] / S) % 1; m *= 0.55 + 0.45 * sm(0.0, 0.005, np.minimum(cut, 1 - cut)); save('o_wood', m)

# метал (2 м): фарба з подряпинами, вузькі потьоки й точкова іржа (теплий відтінок)
m = rgb(0.92 + 0.14 * fbm(4, 4, 5, 70)) * (0.97 + 0.06 * vn(160, 160, 75))[..., None]
st = sm(0.56, 0.80, fbm(36, 2, 3, 80)) * 0.45; sp = sm(0.62, 0.70, fbm(12, 12, 5, 90)); rust = np.array([0.92, 0.62, 0.42])
m = mix(m, m * rust, np.clip(st + sp, 0, 1)); sc = sm(0.80, 0.84, vn(6, 220, 95)) * sm(0.6, 0.7, vn(5, 5, 96)); m *= (1 + 0.16 * sc)[..., None]; save('o_metal', m)

# покрівля (2.4 м): ряди дранки внапуск
ro = 12; co = 14; r = yy * ro; j = np.floor(r).astype(int); fy = r - j; R = np.random.default_rng(100); off = R.random(ro); c = (xx * co + off[j]) % co; i = np.floor(c).astype(int); fx = c - i
tn = R.random((ro, co)); ed = 0.82 + 0.16 * R.random((ro, co)); t = tn[j, i]; m = 0.86 + 0.26 * t; m *= 0.90 + 0.20 * fbm(70, 10, 3, 101); m *= 0.84 + 0.22 * fy
m *= 1 - 0.42 * sm(0, 1, np.clip((fy - ed[j, i]) / 0.06, 0, 1)); m *= 0.62 + 0.38 * sm(0.0, 0.06, np.minimum(fx, 1 - fx)); m *= 0.92 + 0.16 * fbm(3, 3, 3, 110)
save('o_roof', mix(rgb(m), rgb(m) * np.array([0.90, 0.98, 0.80]), sm(0.55, 0.75, fbm(6, 6, 4, 120)) * 0.8))

# камінь (2.6 м): бутова кладка — комірки Вороного зі швами
R = np.random.default_rng(130); P = (np.stack(np.meshgrid(np.arange(8), np.arange(10)), -1).reshape(-1, 2) + R.random((80, 2)) * 0.75) / [8, 10]; T = R.random(80)
d1 = np.full((S, S), 9.0); d2 = d1.copy(); id_ = np.zeros((S, S), int); wx = xx + 0.03 * (fbm(8, 8, 3, 131) - 0.5); wy = yy + 0.03 * (fbm(8, 8, 3, 135) - 0.5)
for k, (a, b) in enumerate(P):
    d = np.hypot(((wx - a + 0.5) % 1 - 0.5) * 8, ((wy - b + 0.5) % 1 - 0.5) * 10); n1 = d < d1; d2 = np.where(n1, d1, np.minimum(d2, d)); id_ = np.where(n1, k, id_); d1 = np.where(n1, d, d1)
e = d2 - d1; m = (0.82 + 0.34 * T[id_]) * (0.84 + 0.30 * fbm(20, 20, 4, 140)) * (0.86 + 0.20 * (1 - d1)); m = np.where(e < 0.07, 0.66 + 0.1 * vn(64, 64, 145), m * (0.75 + 0.25 * sm(0.07, 0.22, e))); save('o_stone', m)

# тканина (1 м): полотняне переплетення зі складками
w = np.sin(xx * 64 * 2 * np.pi); v = np.sin(yy * 64 * 2 * np.pi); m = 1 + 0.07 * np.where(np.floor(xx * 64) + np.floor(yy * 64) & 1 if False else ((np.floor(xx * 128) + np.floor(yy * 128)) % 2 == 0), np.abs(w), -np.abs(v)) ; m *= 0.88 + 0.24 * fbm(3, 3, 4, 150); save('o_fabric', m)
# солома (2 м): пасма вздовж схилу, нижні краї рядів темніші
g = fbm(90, 6, 3, 160); r = (yy * 5 + 0.12 * vn(24, 1, 165)) % 1; m = (0.74 + 0.52 * g) * (0.80 + 0.28 * r) * (1 - 0.35 * sm(0.93, 1.0, r)); save('o_thatch', m)
# кора (1.2 м): вертикальні борозни
b = fbm(14, 4, 4, 170); rg = np.abs(((xx * 11 + 0.9 * (vn(6, 3, 175) - 0.5) + 1.0 * (b - 0.5)) % 1) - 0.5) * 2; m = (0.62 + 0.55 * sm(0.05, 0.6, rg)) * (0.78 + 0.44 * fbm(40, 10, 3, 180)) * (0.88 + 0.24 * vn(24, 36, 185)); save('o_bark', m)
# цегла (2 м): як p_brick, але з вицвілими й битими цеглинами та нерівним швом
ro, co = 26, 8; r = yy * ro + 0.08 * (vn(40, 40, 190) - 0.5); j = np.floor(r).astype(int) % ro; fy = r - np.floor(r); c = (xx * co + (j % 2) * 0.5) % co; i = np.floor(c).astype(int) % co; fx = c - np.floor(c); t = np.random.default_rng(191).random((ro, co))[j, i]
m = rgb((0.86 + 0.28 * t) * (0.84 + 0.30 * fbm(30, 30, 4, 192)) * (0.86 + 0.28 * fbm(3, 3, 4, 198))); m = mix(m, np.array([1.25, 1.12, 1.05]), sm(0.66, 0.80, fbm(6, 5, 5, 205)) * 0.45)
mo = (fy < 0.15) | (fx < 0.04); m = np.where(mo[..., None], np.array([1.10, 1.14, 1.16]) * (0.88 + 0.2 * vn(80, 80, 210))[..., None], m); save('o_brick', m)
# шифер (2.4 м): 2×2 листи внапуск по 8 хвиль, нижній край листа кидає тінь; лишайник, вимиті світлі плями, темні потьоки у жолобках
def sheets(nx, ny, waves, seed, depth, sharp):
    r = yy * ny; j = np.floor(r).astype(int) % ny; fy = r - np.floor(r); c = xx * nx; i = np.floor(c).astype(int) % nx; fx = c - np.floor(c); w = np.cos(fx * waves * 2 * np.pi)
    tone = np.random.default_rng(seed).random((ny, nx)) * 0.16 - 0.08; m = (1 + tone[j, i]) * (1 + depth * np.sign(w) * np.abs(w) ** sharp)
    edge = 0.955 + 0.02 * w * depth / 0.2; m *= 1 - 0.50 * sm(0.0, 0.012, fy - edge); m *= 1 + 0.10 * sm(0.90, 0.95, fy) * (fy < edge); m *= 1 - 0.30 * (1 - sm(0, 0.05, fy)); m *= 1 - 0.25 * (1 - sm(0.0, 0.018, np.minimum(fx, 1 - fx)))
    return m, w, fy
m, w, fy = sheets(2, 2, 8, 220, 0.20, 0.8); m *= (0.80 + 0.40 * fbm(4, 4, 6, 221)) * (0.93 + 0.14 * vn(170, 170, 229)); m *= 1 - 0.16 * sm(0.1, 0.9, -w) * sm(0.35, 0.65, fbm(8, 2, 3, 230)); M = rgb(m)
M = mix(M, rgb(m * 1.30), sm(0.58, 0.72, fbm(9, 9, 5, 240)) * 0.8); M = mix(M, rgb(m * 0.66) * np.array([0.98, 1.0, 0.90]), sm(0.58, 0.70, fbm(10, 7, 5, 250)) * 0.85); M = mix(M, rgb(m) * np.array([1.06, 1.0, 0.70]), sm(0.70, 0.76, fbm(22, 22, 4, 260)) * 0.8); save('o_slate', M)
# профнастил (1.6 м): листи внапуск, потьоки вниз від стиків, бруд
m, w, fy = sheets(2, 1, 10, 270, 0.15, 0.9); m *= (0.82 + 0.36 * fbm(4, 3, 5, 271)) * (0.97 + 0.06 * vn(150, 150, 279)); M = rgb(m); st = sm(0.5, 0.8, fbm(34, 2, 3, 280)) * (0.35 + 0.65 * (1 - fy)); sp = sm(0.64, 0.74, fbm(10, 8, 5, 290))
save('o_corr', mix(M, M * np.array([0.84, 0.64, 0.50]), np.clip(0.55 * st + 0.7 * sp, 0, 1)))
# іржа (3 м): шари рудого й темно-бурого з дрібним рваним краєм, крапки, потьоки
def fr(cx, cy, n, seed, g):                                            # шум із повільним спаданням — край плям дрібно порваний
    o = 0; t = 0; a = 1.0
    for k in range(n): o = o + vn(cx * 2 ** k, cy * 2 ** k, seed + k) * a; t += a; a *= g
    return o / t
a = fr(4, 4, 7, 300, 0.80); b = fr(6, 4, 7, 310, 0.80); M = rgb(0.82 + 0.36 * fr(24, 24, 4, 320, 0.8))
M = mix(M, M * np.array([1.28, 1.12, 0.92]), sm(0.47, 0.58, b)); M = mix(M, M * np.array([0.50, 0.53, 0.60]), sm(0.49, 0.60, a) * 0.9)
M = mix(M, M * np.array([0.74, 0.68, 0.64]), sm(0.5, 0.8, fbm(44, 2, 3, 330)) * 0.6); save('o_rust', M)

# асфальт (7 м): дрібне зерно щебеню, м'які латки й волосяні тріщини — без темних «камінців»
R = np.random.default_rng(400); gr = R.random((S, S)); gr = (gr + np.roll(gr, 1, 0) + np.roll(gr, 1, 1) + np.roll(gr, (1, 1), (0, 1))) / 4
m = (0.94 + 0.12 * fbm(3, 3, 4, 401)) * (0.84 + 0.32 * gr) * (0.96 + 0.08 * fbm(40, 40, 3, 410))
cr = np.abs(fbm(3, 3, 6, 420) - 0.5); m *= 1 - 0.20 * (1 - sm(0.0, 0.0035, cr)) * sm(0.52, 0.64, vn(4, 4, 430)); save('o_asphalt', m)
