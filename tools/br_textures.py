# Текстури Батл Рояля з Poly Haven (CC0): «деталь» для рельєфу й моделей + атлас гілок/листя.
#   python tools/br_textures.py <тека-кешу>
# У кеші мають лежати (або будуть завантажені) дифузні карти 1k з polyhaven.com; результат — public/models/br/tex/*.jpg|webp.
# Деталь — це не колір, а множник: текстура ділиться на свій середній колір (лишається рисунок і трохи відтінку),
# у файлі 0.5 = «без змін» (шейдер множить колір вершини на texel*2). Так палітра острова лишається моєю, а поверхні — справжні.
import sys, os, json, math, random, urllib.request
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

CACHE = sys.argv[1] if len(sys.argv) > 1 else '_ph_cache'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models', 'br', 'tex')
os.makedirs(CACHE, exist_ok=True); os.makedirs(os.path.join(CACHE, 'tex'), exist_ok=True); os.makedirs(os.path.join(CACHE, 'leaf'), exist_ok=True); os.makedirs(OUT, exist_ok=True)

def fetch(url, out):
    if os.path.exists(out): return out
    req = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'})
    open(out, 'wb').write(urllib.request.urlopen(req, timeout=90).read()); return out
def ph_files(i):
    p = os.path.join(CACHE, 'f_%s.json' % i)
    if not os.path.exists(p): fetch('https://api.polyhaven.com/files/' + i, p)
    return json.load(open(p))
def diffuse(i):
    p = os.path.join(CACHE, 'tex', i + '.jpg')
    if not os.path.exists(p): fetch(ph_files(i)['Diffuse']['1k']['jpg']['url'], p)
    return Image.open(p).convert('RGB')

def to_lin(a): return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
def detail(img, size=512, chroma=0.6, gain=1.0, lo=0.3, hi=2.0, rot=0):
    """зображення → множник навколо 1 (у файлі ×0.5)"""
    if rot: img = img.rotate(rot, expand=False)
    a = to_lin(np.asarray(img.resize((size, size), Image.LANCZOS), dtype=np.float64) / 255)
    m = a / a.reshape(-1, 3).mean(axis=0)
    l = m.mean(axis=2, keepdims=True)
    m = l + (m - l) * chroma
    m = 1 + (m - 1) * gain
    return np.clip(m, lo, hi)
def save_detail(name, m, q=84):
    Image.fromarray(np.uint8(np.clip(m * 0.5, 0, 1) * 255 + 0.5)).save(os.path.join(OUT, name + '.jpg'), quality=q, optimize=True)
    print(name, os.path.getsize(os.path.join(OUT, name + '.jpg')))

# ── рельєф ──
save_detail('t_grass', detail(diffuse('leafy_grass'), chroma=0.75))
save_detail('t_forest', detail(diffuse('forrest_ground_01'), chroma=0.8))
save_detail('t_rock', detail(diffuse('rock_face_03'), chroma=0.5, gain=1.15))
save_detail('t_sand', detail(diffuse('coast_sand_01'), chroma=0.6, gain=1.2))
save_detail('t_dirt', detail(diffuse('brown_mud_dry'), chroma=0.6, gain=1.1))
save_detail('t_snow', detail(diffuse('snow_02'), size=256, chroma=0.3, gain=0.8))
# ── моделі ──
save_detail('p_wood', detail(diffuse('brown_planks_03'), chroma=0.5, gain=1.1))
save_detail('p_bark', detail(diffuse('bark_brown_02'), chroma=0.45, gain=1.1))
save_detail('p_stone', detail(diffuse('rustic_stone_wall'), chroma=0.5, gain=1.1))
save_detail('p_plaster', detail(diffuse('white_plaster_rough_01'), chroma=0.5, gain=1.5))
save_detail('p_metal', detail(diffuse('rusty_metal_02'), chroma=0.7, gain=0.8))
save_detail('p_roof', detail(diffuse('clay_roof_tiles'), chroma=0.5, gain=1.0))
save_detail('p_fabric', detail(diffuse('denim_fabric'), size=256, chroma=0.15, gain=1.3))
save_detail('p_thatch', detail(diffuse('thatch_roof_angled'), chroma=0.4, gain=1.2))
save_detail('p_rockface', detail(diffuse('cliff_side'), chroma=0.35, gain=1.0))

# ── атлас гілок: 2×2 плитки по 512 (малюємо в 1024 і зменшуємо). У кожній плитці гілка росте знизу-з-центру вгору. ──
R = random.Random(7)
T = 1024
def leaf_sprites():
    """окремі листки з атласу island_tree_02 (CC0): смуги непорожніх рядків → непорожні стовпці"""
    f = ph_files('island_tree_02')
    d = Image.open(fetch(f['leaves_diff']['1k']['jpg']['url'], os.path.join(CACHE, 'leaf', 'island_tree_02_diff.jpg'))).convert('RGB')
    a = Image.open(fetch(f['leaves_alpha']['1k']['jpg']['url'], os.path.join(CACHE, 'leaf', 'island_tree_02_alpha.jpg'))).convert('L')
    al = np.asarray(a) > 100
    def runs(v, minlen=20):
        out = []; s = None
        for i, x in enumerate(list(v) + [False]):
            if x and s is None: s = i
            if not x and s is not None:
                if i - s >= minlen: out.append((s, i))
                s = None
        return out
    sp = []
    for (y0, y1) in runs(al.any(axis=1)):
        for (x0, x1) in runs(al[y0:y1].any(axis=0)):
            im = d.crop((x0, y0, x1, y1)).convert('RGBA'); im.putalpha(a.crop((x0, y0, x1, y1)).point(lambda v: 255 if v > 100 else 0))
            if im.size[1] > im.size[0] * 1.3: sp.append(im)      # листок стоїть вертикально, черешок унизу
    return sp
def fern_sprites():
    f = ph_files('fern_02')
    d = Image.open(fetch(f['Diffuse']['1k']['jpg']['url'], os.path.join(CACHE, 'leaf', 'fern_02_diff.jpg'))).convert('RGB')
    a = Image.open(fetch(f['Alpha']['1k']['jpg']['url'], os.path.join(CACHE, 'leaf', 'fern_02_alpha.jpg'))).convert('L')
    return d, a
def paste_rot(canvas, sprite, x, y, ang, length, bright=1.0):
    """sprite (черешок унизу) → довжина length px, поворот ang (0 — вгору, + за годинниковою), черешок у (x, y)"""
    w, h = sprite.size; k = length / h
    s = sprite.resize((max(2, int(w * k)), max(2, int(h * k))), Image.LANCZOS)
    if bright != 1.0:
        r, g, b, a = s.split(); rgb = Image.merge('RGB', (r, g, b)).point(lambda v: min(255, int(v * bright))); s = Image.merge('RGBA', (*rgb.split(), a))
    big = Image.new('RGBA', (s.size[1] * 2 + 4, s.size[1] * 2 + 4), (0, 0, 0, 0))
    big.paste(s, (big.size[0] // 2 - s.size[0] // 2, big.size[1] // 2 - s.size[1]))       # черешок у центрі
    big = big.rotate(-math.degrees(ang), resample=Image.BICUBIC)
    canvas.alpha_composite(big, (int(x - big.size[0] / 2), int(y - big.size[1] / 2)))
def twig(dr, pts, w, col):
    for i in range(len(pts) - 1): dr.line([pts[i], pts[i + 1]], fill=col, width=max(1, int(w * (1 - i / len(pts) * 0.6))))

def tile_broadleaf(sprites, n_side=10, leaf=(100, 150), seed=1):
    R.seed(seed); im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
    brown = (74, 58, 40, 255); stem = [(T / 2 + math.sin(t * 2.1) * 26, T - 6 - t * (T - 150)) for t in [i / 12 for i in range(13)]]
    twig(dr, stem, 14, brown)
    spots = []
    for k in range(n_side * 2):
        t = 0.1 + 0.86 * (k // 2) / (n_side - 1) + R.uniform(-0.03, 0.03); i = min(11, int(t * 12)); bx, by = stem[i]
        side = 1 if k % 2 == 0 else -1; ang = side * R.uniform(0.75, 1.2) * (1 - t * 0.45); L = (T * 0.42) * (1 - t * 0.6) * R.uniform(0.8, 1.1)
        pts = [(bx + math.sin(ang) * L * s + side * s * s * 18, by - math.cos(ang) * L * s) for s in [j / 5 for j in range(6)]]
        twig(dr, pts, 7, brown)
        for j in range(1, 6):
            px, py = pts[j]
            for q in (-1, 1, R.choice((-1, 1))): spots.append((px + R.uniform(-8, 8), py + R.uniform(-8, 8), ang + q * R.uniform(0.4, 1.2) + R.uniform(-0.25, 0.25)))
        spots.append((pts[-1][0], pts[-1][1], ang))
    for j in range(3, 13):
        for q in range(2): spots.append((stem[j][0], stem[j][1], R.uniform(-1.1, 1.1)))
    spots.append((stem[-1][0], stem[-1][1], 0)); R.shuffle(spots)
    for (x, y, a) in spots: paste_rot(im, R.choice(sprites), x, y, a, R.uniform(*leaf), R.uniform(0.7, 1.12))
    return im
def tile_conifer(seed=2):
    R.seed(seed); im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
    brown = (66, 50, 36, 255)
    def needles(x0, y0, x1, y1, dens, L):
        d = math.hypot(x1 - x0, y1 - y0); a = math.atan2(y1 - y0, x1 - x0)
        for i in range(int(d / dens)):
            t = i / max(1, int(d / dens)); px = x0 + (x1 - x0) * t; py = y0 + (y1 - y0) * t
            for q in (-1, 1):
                na = a + q * R.uniform(0.55, 1.0); l = L * R.uniform(0.7, 1.15) * (1 - t * 0.35); g = R.randint(74, 150)
                dr.line([(px, py), (px + math.cos(na) * l, py + math.sin(na) * l)], fill=(int(g * 0.78), g, int(g * 0.7), 255), width=R.choice((3, 4, 4, 5)))
    stem = [(T / 2 + math.sin(t * 2.6) * 14, T - 6 - t * (T - 70)) for t in [i / 14 for i in range(15)]]
    for k in range(22):
        t = 0.06 + 0.9 * (k // 2) / 10 + R.uniform(-0.02, 0.02); i = min(13, int(t * 14)); bx, by = stem[i]
        side = 1 if k % 2 == 0 else -1; ang = side * R.uniform(0.85, 1.15) * (1 - t * 0.3); L = T * 0.46 * (1 - t * 0.72) * R.uniform(0.85, 1.08)
        ex, ey = bx + math.sin(ang) * L, by - math.cos(ang) * L
        dr.line([(bx, by), (ex, ey)], fill=brown, width=6); needles(bx, by, ex, ey, 5, 50)
        for s in (0.35, 0.62):      # гілочки другого порядку
            sx, sy = bx + (ex - bx) * s, by + (ey - by) * s
            for q in (-1, 1):
                a2 = ang + q * 0.7; l2 = L * 0.34 * (1 - s * 0.4); needles(sx, sy, sx + math.sin(a2) * l2, sy - math.cos(a2) * l2, 7, 34)
    twig(dr, stem, 12, brown); needles(stem[2][0], stem[2][1], stem[-1][0], stem[-1][1], 6, 40)
    return im
def tile_palm(seed=3):
    R.seed(seed); im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
    rib = [(T / 2, T - 4 - t * (T - 30)) for t in [i / 60 for i in range(61)]]
    for i in range(3, 60):
        t = i / 60; x, y = rib[i]; L = T * 0.36 * math.sin(math.pi * min(1, t * 1.15 + 0.12)) ** 0.7 * (1 - t * 0.35)
        for q in (-1, 1):
            a = q * (1.15 - t * 0.55) + R.uniform(-0.05, 0.05); ex, ey = x + math.sin(a) * L, y - math.cos(a) * L - L * 0.1
            g = R.randint(96, 150); w = 9
            nx, ny = math.cos(a) * w, math.sin(a) * w
            dr.polygon([(x - nx * 0.5, y - ny * 0.5), (x + nx * 0.5, y + ny * 0.5), (ex, ey)], fill=(int(g * 0.8), g, int(g * 0.62), 255))
    dr.line(rib, fill=(120, 126, 70, 255), width=9)
    return im
def tile_fern(seed=4):
    R.seed(seed); d, a = fern_sprites(); im = Image.new('RGBA', (T, T), (0, 0, 0, 0))
    al = np.asarray(a) > 90; cols = al.any(axis=0); runs = []; s = None
    for i, x in enumerate(list(cols) + [False]):
        if x and s is None: s = i
        if not x and s is not None:
            if i - s > 25: runs.append((s, i))
            s = None
    sprites = []
    for (x0, x1) in runs:
        rows = np.where(al[:, x0:x1].any(axis=1))[0]; y0, y1 = rows[0], rows[-1] + 1
        if y1 - y0 < 250: continue
        s2 = d.crop((x0, y0, x1, y1)).convert('RGBA'); s2.putalpha(a.crop((x0, y0, x1, y1)).point(lambda v: 255 if v > 90 else 0)); sprites.append(s2)
    for k, ang in enumerate((-1.0, -0.62, -0.3, 0.02, 0.33, 0.66, 1.02)):
        paste_rot(im, sprites[k % len(sprites)], T / 2, T - 8, ang + R.uniform(-0.05, 0.05), T * R.uniform(0.78, 0.97), R.uniform(0.85, 1.1))
    return im
def normalise(im, chroma=0.35):
    """колір → множник (як деталь), прозорі пікселі заливаються сусіднім кольором (щоб мипи не темніли по краях)"""
    a = np.asarray(im, dtype=np.float64) / 255; al = a[..., 3]; rgb = to_lin(a[..., :3])
    mean = (rgb * al[..., None]).sum(axis=(0, 1)) / max(1e-6, al.sum())
    m = rgb / mean; l = m.mean(axis=2, keepdims=True); m = np.clip(l + (m - l) * chroma, 0.42, 1.5) * 0.5
    out = np.dstack([m, al])
    pim = Image.fromarray(np.uint8(np.clip(out, 0, 1) * 255 + 0.5), 'RGBA')
    # заливка прозорого: розмиваємо «колір×альфа» і ділимо на розмиту альфу, кілька проходів
    pre = np.asarray(pim, dtype=np.float64) / 255; col = pre[..., :3] * pre[..., 3:4]; w = pre[..., 3]
    acc = col.copy(); accw = w.copy()
    for rad in (2, 4, 8, 16, 32, 64):
        bc = np.asarray(Image.fromarray(np.uint8(np.clip(col, 0, 1) * 255)).filter(ImageFilter.GaussianBlur(rad)), dtype=np.float64) / 255
        bw = np.asarray(Image.fromarray(np.uint8(np.clip(w, 0, 1) * 255)).filter(ImageFilter.GaussianBlur(rad)), dtype=np.float64) / 255
        need = accw < 0.02; fill = bw > 0.004
        sel = need & fill
        acc[sel] = (bc[sel] / bw[sel][:, None]); accw[sel] = 1.0
    acc[accw < 0.02] = 0.45
    solid = pre[..., 3] > 0.02
    res = np.where(solid[..., None], pre[..., :3], acc)
    return Image.fromarray(np.uint8(np.clip(np.dstack([res, pre[..., 3]]), 0, 1) * 255 + 0.5), 'RGBA')

sp = leaf_sprites(); print('leaf sprites', len(sp))
tiles = [tile_broadleaf(sp), tile_conifer(), tile_palm(), tile_fern()]
atlas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for k, t in enumerate(tiles):
    n = normalise(t, 0.3 if k != 3 else 0.2).resize((512, 512), Image.LANCZOS)
    atlas.paste(n, ((k % 2) * 512, (k // 2) * 512))
atlas.save(os.path.join(OUT, 'leaves.webp'), quality=88, method=6, exact=True)
print('leaves.webp', os.path.getsize(os.path.join(OUT, 'leaves.webp')))
prev = Image.new('RGB', (1024, 1024), (150, 60, 150)); prev.paste(atlas, (0, 0), atlas); prev.resize((640, 640)).save(os.path.join(CACHE, 'leaves_preview.jpg'), quality=85)
