# Батл Рояль: атлас полів (справжні кольори, лінійні × 1.4; вершинний колір 0.357).   python tools/br_textures_crops.py → tex/o_crops.webp
# 2×3 плитки по 512: пшениця збоку | пшениця згори // дві вільні // капуста згори | бур'ян із маками збоку
import math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models', 'br', 'tex'); T = 1536; R = random.Random(4)
def H(h, k=1.0): return tuple(max(0, min(255, int(int(h[i:i + 2], 16) * k))) for i in (1, 3, 5)) + (255,)
def new(): im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)
def wheat_side():
    im, d = new()                                                              # 3 м × 1 м: по горизонталі втричі стиснуто
    for lay, k in enumerate((0.50, 0.72, 1.0)):
        for i in range(150):
            x = (i + R.random()) / 150 * T; top = T * (0.10 + 0.16 * R.random()) + (2 - lay) * 40; lean = R.uniform(-26, 26); c = R.choice(['#b08f48', '#bd9c54', '#a6833f', '#c4a560'])
            d.line([(x, T), (x + lean * 0.4, (T + top) / 2), (x + lean, top + 150)], fill=H('#9a8447', k * R.uniform(0.8, 1.1)), width=7)
            ex, ey = x + lean, top + 150; dx = R.uniform(-14, 14)
            for q in range(7): w = 10 - abs(q - 3) * 1.6; yy = ey - q * 25; xx = ex + dx * q / 6; d.ellipse([xx - w, yy - 20, xx + w, yy + 14], fill=H(c, k * R.uniform(0.9, 1.15)))
            for q in (-1, 0, 1): d.line([(ex + dx, ey - 150), (ex + dx + q * 14, ey - 225)], fill=H('#cbb077', k), width=3)
            if R.random() < 0.3: yy = R.uniform(T * 0.5, T * 0.9); d.line([(x, yy), (x + R.uniform(-60, 60), yy - 170)], fill=H('#8d8447', k * 0.9), width=9)
    a = np.asarray(im).copy(); y0 = int(T * 0.55); s = a[y0:]; m = s[..., 3] == 0; s[m] = H('#5d4c26'); return Image.fromarray(a), None
def wheat_top():
    im, d = new(); d.rectangle([14, 14, T - 14, T - 14], fill=H('#6f5a2c'))
    for lay, k in enumerate((0.66, 0.84, 1.0)):
        for i in range(2600):
            x, y = R.uniform(10, T - 10), R.uniform(10, T - 10); a = R.gauss(0.5, 0.5); L = R.uniform(24, 46); c = H(R.choice(['#b08f48', '#bf9e56', '#a88540', '#c9aa66']), k * R.uniform(0.85, 1.12)); dx, dy = math.cos(a) * L / 2, math.sin(a) * L; d.line([(x - dx, y - dy), (x + dx, y + dy)], fill=c, width=10)
    return im, None
def cabbage():
    im, d = new(); c = T / 2
    for ring, (rad, n, L, k) in enumerate(((0.30, 9, 0.42, 0.62), (0.22, 8, 0.36, 0.82), (0.13, 6, 0.28, 1.0), (0.05, 4, 0.20, 1.16))):
        for i in range(n):
            a = i / n * math.tau + ring * 0.5 + R.uniform(-0.1, 0.1); x, y = c + math.cos(a) * rad * T * 0.55, c + math.sin(a) * rad * T * 0.55; l = L * T * 0.62; pts = []
            for q in range(25): t = q / 24 * math.tau; rr = (0.5 + 0.035 * math.sin(t * 9 + i)) * l; px, py = math.cos(t) * rr * 1.0 + l * 0.32, math.sin(t) * rr * 1.08; pts.append((x + px * math.cos(a) - py * math.sin(a), y + px * math.sin(a) + py * math.cos(a)))
            g = R.choice(['#7f9a78', '#8aa580', '#76916f']); d.polygon(pts, fill=H(g, k)); d.line(pts + pts[:1], fill=H('#b7c8a4', k), width=7)
            for s in (-0.5, -0.25, 0, 0.25, 0.5): d.line([(x, y), (x + math.cos(a + s * 1.2) * l * 0.74, y + math.sin(a + s * 1.2) * l * 0.74)], fill=H('#b3c49c', k * 0.95), width=9 if s == 0 else 5)
    return im, None
def weeds():
    im, d = new()
    for lay, k in enumerate((0.6, 0.8, 1.0)):
        for i in range(170):
            x = R.uniform(30, T - 30); env = 0.55 + 0.45 * math.sin(math.pi * x / T); h = T * R.uniform(0.25, 0.85) * env; ln = R.uniform(-110, 110); c = H(R.choice(['#7c8048', '#8b8a50', '#69743c', '#9b9058']), k * R.uniform(0.85, 1.1)); w = R.uniform(9, 17)
            d.polygon([(x - w, T), (x + w, T), (x + ln * 0.5 + w * 0.5, T - h * 0.6), (x + ln, T - h), (x + ln * 0.45 - w * 0.5, T - h * 0.55)], fill=c)
    for i in range(34):
        x = R.uniform(120, T - 120); y = T * R.uniform(0.22, 0.62); d.line([(x, T * 0.95), (x, y)], fill=H('#6a763e'), width=6); c, r = R.choice([('#b4382a', 46), ('#b4382a', 50), ('#4f63a8', 34), ('#d8d3c0', 36), ('#c9a338', 30)])
        for q in range(6): a = q / 6 * math.tau; d.ellipse([x + math.cos(a) * r * 0.35 - r * 0.42, y + math.sin(a) * r * 0.6 - r * 0.7, x + math.cos(a) * r * 0.35 + r * 0.42, y + math.sin(a) * r * 0.6 + r * 0.7], fill=H(c, R.uniform(0.85, 1.12)))
        d.ellipse([x - 9, y - 15, x + 9, y + 15], fill=H('#2c241c'))
    return im, None
def tile(im):
    a = np.asarray(im.resize((512, 512), Image.LANCZOS), float) / 255; al = a[..., 3]; c = a[..., :3]; c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4) * 1.4; acc = c * al[..., None]; w = al.copy()
    for rad in (2, 4, 8, 16, 32, 64):
        B = lambda q: np.asarray(Image.fromarray(np.uint8(np.clip(q, 0, 1) * 255)).filter(ImageFilter.GaussianBlur(rad)), float) / 255
        bc, bw = B(c * al[..., None]), B(al); s = (w < 0.02) & (bw > 0.004); acc[s] = bc[s]; w[s] = bw[s]
    rgb = np.where(w[..., None] > 0, acc / np.maximum(w[..., None], 1e-4), 0.1); return Image.fromarray(np.uint8(np.clip(np.dstack([rgb, np.clip(al * 1.15, 0, 1)]), 0, 1) * 255 + 0.5), 'RGBA')
A = Image.new('RGBA', (1024, 1536)); raw = [f()[0] for f in (wheat_side, wheat_top, new, new, cabbage, weeds)]
for k, t in enumerate(raw): A.paste(tile(t), ((k % 2) * 512, (k // 2) * 512))
p = os.path.join(OUT, 'o_crops.webp'); A.save(p, quality=88, method=6, exact=True); print('o_crops', os.path.getsize(p))
if os.environ.get('PREVIEW'):
    b = Image.new('RGB', (1536, 1024), (120, 160, 200))
    for k, t in enumerate(raw): t = t.resize((512, 512)); b.paste(t.convert('RGB'), ((k % 3) * 512, (k // 3) * 512), t.split()[3])
    b.save(os.environ['PREVIEW'])
