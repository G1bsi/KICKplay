# Додаткові текстури-«деталі» для великої карти (blender/br_bigmap.py): цегла, асфальт, профнастил, бетон.
#   python tools/br_textures_extra.py
# Усі — ПРОЦЕДУРНІ (нічого не завантажується). Формат той самий, що в tools/br_textures.py:
# множник навколо 1, у файлі 0.5 = «без змін» (шейдер множить колір вершини на texel*2), безшовні (плитка).
import os
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models', 'br', 'tex')
S = 512
rng = np.random.default_rng(20261209)

def vnoise(cells, seed):
    """безшовний value-noise: сітка cells×cells, згладжена інтерполяція"""
    r = np.random.default_rng(seed).random((cells, cells))
    t = np.arange(S) / S * cells; i0 = np.floor(t).astype(int); f = t - i0; f = f * f * (3 - 2 * f); i1 = (i0 + 1) % cells
    a = r[i0][:, i0]; b = r[i0][:, i1]; c = r[i1][:, i0]; d = r[i1][:, i1]
    fx = f[None, :]; fy = f[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
def fbm(c0, oct_, seed):
    out = np.zeros((S, S)); amp = 1.0; tot = 0.0
    for k in range(oct_):
        out += vnoise(c0 * 2 ** k, seed + k) * amp; tot += amp; amp *= 0.5
    return out / tot
def save(name, m, chroma=None):
    m = np.clip(m, 0.3, 2.0)
    rgb = np.stack([m, m, m], axis=2) if m.ndim == 2 else m
    if chroma is not None: rgb = rgb * chroma[None, None, :]
    Image.fromarray(np.uint8(np.clip(rgb * 0.5, 0, 1) * 255 + 0.5)).save(os.path.join(OUT, name + '.jpg'), quality=86, optimize=True)
    print(name, os.path.getsize(os.path.join(OUT, name + '.jpg')))

yy, xx = np.mgrid[0:S, 0:S] / S          # 0..1 у межах плитки

# ── цегла: плитка 2 м → 8 цеглин у ряд, 26 рядів; шви світліші, цеглини різняться тоном ──
rows = 26; cols = 8
ry = yy * rows; row = np.floor(ry).astype(int); fy = ry - row
off = (row % 2) * 0.5
rx = (xx * cols + off) % cols; col = np.floor(rx).astype(int); fx = rx - col
tone = np.random.default_rng(5).random((rows, cols)) * 0.28 - 0.14
m = 1.0 + tone[row % rows, col % cols]
m *= 0.92 + 0.16 * fbm(16, 4, 11)                                   # дрібна зернистість
m *= 0.9 + 0.2 * fbm(3, 3, 12)                                      # плями, бруд
mortar = (fy < 0.14) | (fx < 0.035)
m = np.where(mortar, 1.32 + 0.1 * fbm(32, 2, 13), m)
save('p_brick', m)

# ── асфальт: плитка 5 м; зерно, латки, тріщини ──
m = 0.82 + 0.36 * fbm(64, 3, 21)
m *= 0.9 + 0.2 * fbm(4, 3, 22)
patch = fbm(5, 2, 23) > 0.66
m = np.where(patch, m * 0.82, m)
crack = np.abs(fbm(6, 4, 24) - 0.5) < 0.008
m = np.where(crack, m * 0.6, m)
save('p_asphalt', m)

# ── профнастил: плитка 1.6 м, 20 хвиль; потьоки іржі вниз ──
w = np.sin(xx * 20 * 2 * np.pi)
m = 1.0 + 0.16 * w + 0.05 * np.sign(w) * np.abs(w) ** 4
streak = vnoise(40, 31)[:1, :].repeat(S, axis=0)                    # вертикальні патьоки (по стовпцях)
m *= 0.86 + 0.24 * (fbm(5, 3, 32) * 0.6 + streak * 0.4)
save('p_corr', m)

# ── бетон: плитка 3 м; плями, раковини, шов панелі по краю ──
m = 0.86 + 0.28 * fbm(6, 4, 41)
m *= 0.95 + 0.1 * fbm(48, 2, 42)
pits = np.random.default_rng(43).random((S, S)) > 0.997
m = np.where(pits, m * 0.7, m)
seam = (yy < 0.006) | (xx < 0.006)
m = np.where(seam, m * 0.72, m)
save('p_concrete', m)

# ── тротуарна плитка: плитка 2 м → 4×4 бетонні плити 0.5 м; шви темніші з мохом, плити різняться тоном, деякі тріснуті/просілі ──
n = 4
px_ = xx * n; py_ = yy * n; ci = np.floor(px_).astype(int); cj = np.floor(py_).astype(int); fx = px_ - ci; fy = py_ - cj
tone = np.random.default_rng(51).random((n, n)) * 0.22 - 0.11
m = 1.0 + tone[cj % n, ci % n]
m *= 0.9 + 0.2 * fbm(40, 3, 52)                                      # зерно бетону
m *= 0.88 + 0.24 * fbm(3, 3, 53)                                     # плями, бруд
bev = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy))
m *= np.where(bev < 0.06, 0.86 + 0.14 * bev / 0.06, 1.0)             # фаска по краю плити
crk = (np.abs(fbm(5, 4, 54) - 0.5) < 0.006) & (np.random.default_rng(55).random((n, n))[cj % n, ci % n] > 0.6)
m = np.where(crk, m * 0.62, m)
joint = bev < 0.018
rgb = np.stack([m, m, m], axis=2)
moss = np.stack([0.78 * np.ones_like(m), 0.86 * np.ones_like(m), 0.62 * np.ones_like(m)], axis=2) * (0.85 + 0.3 * fbm(24, 2, 56))[..., None]
rgb = np.where(joint[..., None], moss, rgb)
save('p_paving', rgb)

# ── скло вікон: плитка 2.6 м; косі відблиски неба, темніший низ «кімнати», пил. Синюватий відтінок ──
two_pi = 2 * np.pi
m = 0.62 + 0.5 * fbm(3, 3, 61)                                        # хмари у віддзеркаленні
m += 0.75 * np.clip(np.sin(two_pi * (xx * 2 + yy * 1)), 0, 1) ** 6     # широкі косі смуги
m += 0.45 * np.clip(np.sin(two_pi * (xx * 3 + yy * 1) + 1.3), 0, 1) ** 14
m *= 0.9 + 0.2 * fbm(40, 2, 62)                                       # пил
save('p_glass', m, chroma=np.array([0.92, 1.0, 1.1]))
