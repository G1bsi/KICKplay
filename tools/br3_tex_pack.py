# br3_tex_pack.py — пакує «скани» землі у tex/ground.webp і tex/ground-lite.webp (телефон) та рядки «ground» у tex/layers.json.
#   python tools/br3_tex_pack.py <тека зі сканами> [--out public/br3/tex] [--size 1024] [--lite 512] [--q 60] [--only meadow,dirt]
# У теці: <назва>_color.png (sRGB, без світла), <назва>_height.png (8 або 16 біт), <назва>.json {size, height_min, height_max, rough}, за бажання <назва>_ao.png.
# Файли: ground.webp — 8 шарів кольору один під одним; ground_h.webp — ті самі шари висоти сірим, удвічі менші. Альфу webp не беремо: вона стискається майже без втрат і важить учетверо більше за колір.
# Дрібний рельєф (стебла, камінці) шейдер доточує з яскравості кольору: число «fine» у layers.json — скільки висоти додає одиниця яскравості (підібрано за справжньою висотою).
# Що робить із картинкою: вирівнює плями, більші за ~0,5 м (інакше видно повтор плитки), трохи затемнює щілини, розтягує висоту на весь діапазон.
import sys, os, json, math, argparse, numpy as np
from PIL import Image
NAMES = ['meadow', 'forest', 'stubble', 'dirt', 'gravel', 'asphalt', 'bank', 'concrete']
SPREAD = dict(meadow=.55, forest=.55, stubble=.6, dirt=.75, gravel=.6, asphalt=.7, bank=.55, concrete=.6)     # наскільки гасити великі плями (0 — ніяк, 1 — зовсім)
ap = argparse.ArgumentParser(); ap.add_argument('src'); ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'br3', 'tex')); ap.add_argument('--size', type=int, default=1024); ap.add_argument('--lite', type=int, default=512); ap.add_argument('--hsize', type=int, default=512); ap.add_argument('--q', type=int, default=26); ap.add_argument('--qh', type=int, default=14); ap.add_argument('--qlite', type=int, default=40); a = ap.parse_args()
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 0) ** (1 / 2.4) - .055)
def blur(x, s):                                            # розмиття по колу (плитка без швів), s — у пікселях
    n = x.shape[0]; f = np.fft.fftfreq(n); g = np.exp(-2 * (math.pi * s) ** 2 * (f[:, None] ** 2 + f[None] ** 2)); return np.real(np.fft.ifft2(np.fft.fft2(x, axes=(0, 1)) * (g if x.ndim == 2 else g[..., None]), axes=(0, 1)))
def small(x, m):                                           # зменшення середнім у лінійному світлі
    n = x.shape[0]
    while n > m: x = (x[0::2, 0::2] + x[1::2, 0::2] + x[0::2, 1::2] + x[1::2, 1::2]) / 4; n //= 2
    return x
def one(name):
    p = os.path.join(a.src, name); c = lin(np.asarray(Image.open(p + '_color.png').convert('RGB'), 'f4') / 255); h = np.asarray(Image.open(p + '_height.png')).astype('f4'); h = h[..., 0] if h.ndim == 3 else h; J = json.load(open(p + '.json')); top = 65535 if h.max() > 255 else 255; h = J['height_min'] + (J['height_max'] - J['height_min']) * h / top
    size = J['size']; n = c.shape[0]; s = n / size * .22; m = c.mean((0, 1)); L = c @ np.array([.2126, .7152, .0722], 'f4'); g = blur(L, s) / L.mean(); c = c / np.maximum(g, .3)[..., None] ** SPREAD[name]; w = blur(h, s); h = h - (w - w.mean()) * .6
    if os.path.exists(p + '_ao.png'): ao = np.asarray(Image.open(p + '_ao.png').convert('L'), 'f4') / 255; c = c * (1 - .30 * (1 - np.clip(ao / max(np.percentile(ao, 90), .05), 0, 1)))[..., None]
    c = c * (m / c.mean((0, 1))); lo, hi = np.percentile(h, .3), np.percentile(h, 99.85); return dict(name=name, size=size, depth=round(float(hi - lo), 4), rough=J.get('rough', .9), mean=[round(float(q), 4) for q in m]), small(c, a.size), small(np.clip((h - lo) / (hi - lo), 0, 1), a.size)
rows, C, H = [], [], []
for k in NAMES:
    if not os.path.exists(os.path.join(a.src, k + '_color.png')) or not os.path.exists(os.path.join(a.src, k + '.json')):
        print('НЕМА', k, '— беру', NAMES[0] if k != 'asphalt' and k != 'concrete' else 'gravel'); r, c, h = one('meadow' if k in ('forest', 'stubble') else 'dirt' if k == 'bank' else 'gravel'); r['name'] = k; r['stub'] = 1
    else: r, c, h = one(k)
    rows.append(r); C.append(c); H.append(h); print(k, r)
os.makedirs(a.out, exist_ok=True)
u1 = lambda x: Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype('u1'))
def save(name, m, mh, q, qh):
    f = os.path.join(a.out, name + '.webp'); u1(srgb(np.concatenate([small(c, m) for c in C]))).save(f, quality=q, method=6); e = os.path.join(a.out, name + '_h.webp'); u1(np.concatenate([small(h, mh) for h in H])).convert('RGB').save(e, quality=qh, method=6); print(name, os.path.getsize(f) // 1024, 'КБ колір +', os.path.getsize(e) // 1024, 'КБ висота'); return f, e
f, e = save('ground', a.size, a.hsize, a.q, a.qh)
if 1:   # fine: найкраще число для «висота = велика висота + fine · (яскравість − розмита яскравість)»
    cb = np.asarray(Image.open(f).convert('RGB'), 'f4') / 255; up = np.asarray(Image.open(e).convert('L').resize((a.size, a.size * 8), Image.BICUBIC), 'f4') / 255
    for k in range(8): i = slice(k * a.size, (k + 1) * a.size); L = cb[i] @ np.array([.2126, .7152, .0722], 'f4'); l = L - blur(L, a.size / a.hsize * 1.2); rows[k]['fine'] = round(float((l * (H[k] - up[i])).sum() / (l * l).sum()) * 1.25, 3)
if a.lite: save('ground-lite', a.lite, a.lite // 2, a.qlite, a.qh)
f = os.path.join(a.out, 'layers.json'); J = json.load(open(f, encoding='utf-8')) if os.path.exists(f) else {}
if isinstance(J, dict): J['ground'] = rows; J['ground-lite'] = rows; json.dump(J, open(f + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':')); os.replace(f + '.tmp', f)
