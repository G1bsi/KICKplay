# Шарики 3: рендери неба (npy, лінійні) → webp для гри: корінь зі світла, щоб темне не ступінчало.
# python tools/mb3_sky.py <тека> <карта> <pano.npy> <яскравість> <r,g,b серпанку> <висота серпанку, °> [<top.npy> [якість низу] [якість неба]]
import sys, os, numpy as np
from PIL import Image, ImageFilter
D, ID, PANO, K, HZ, HA = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), np.array([float(x) for x in sys.argv[5].split(',')]), float(sys.argv[6])
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'marbles3', 'maps')
def save(a, name, q):
    rng = np.random.default_rng(1); v = np.sqrt(np.clip(a, 0, 1)) * 255 + rng.random(a.shape[:2])[..., None] - 0.5; p = os.path.join(OUT, name); im = Image.fromarray(np.clip(v + 0.5, 0, 255).astype(np.uint8)); y = round(im.height * 0.525)
    im.paste(im.crop((0, y, im.width, im.height)).filter(ImageFilter.GaussianBlur(im.width / 340)), (0, y)); im.save(p, quality=q, method=6); print(name, a.shape[:2], os.path.getsize(p) // 1024, 'KB', 'over1 %', round(float((a > 1).mean() * 100), 2))
a = np.load(os.path.join(D, PANO)) * K; H = a.shape[0]; el = (0.5 - (np.arange(H) + 0.5) / H) * 180
f = np.where(el > 0, np.exp(-el / HA), np.exp(el / (HA * 0.7)))[:, None, None] * 0.9; save(a * (1 - f) + HZ * f, ID + '.sky.webp', int(sys.argv[9]) if len(sys.argv) > 9 else 80)
if len(sys.argv) > 7:
    t = np.load(os.path.join(D, sys.argv[7])) * K; n = t.shape[0]; m = n // 5; w = (np.arange(m) + 0.5) / m; w = w * w * (3 - 2 * w)
    if 'cloud' in sys.argv[7]:   # місто й гори вже зроблені повторюваними
     t[:, :m] = t[:, :m] * w[None, :, None] + t[:, n - m:] * (1 - w[None, :, None]); t = t[:, :n - m]          # край у край без шва
     t[:m] = t[:m] * w[:, None, None] + t[n - m:] * (1 - w[:, None, None]); t = t[:n - m]
    im = Image.fromarray(np.clip(np.sqrt(np.clip(t, 0, 1)) * 255 + 0.5, 0, 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS); p = os.path.join(OUT, ID + '.below.webp'); im.save(p, quality=int(sys.argv[8]) if len(sys.argv) > 8 else 72, method=6); print('below', os.path.getsize(p) // 1024, 'KB')
