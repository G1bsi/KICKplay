# Шарики 3: <карта>_light.npy → public/marbles3/maps/<карта>.light.webp (корінь зі світла / межа) + показ
import sys, os, json, numpy as np
from PIL import Image
ID, DIR = sys.argv[1], sys.argv[2]; Q = int(sys.argv[3]) if len(sys.argv) > 3 else 82; TOP = float(sys.argv[4]) if len(sys.argv) > 4 else 2.4
a = np.load(os.path.join(DIR, ID + '_light.npy'))
for x, y, w, h, f in json.load(open(os.path.join(DIR, ID + '.json')))['fix']:   # стики шляхів: крайні рядки лежать під сусідньою смугою й темні
    if f & 1 and h > 6: a[y - 2:y + 2, x - 2:x + w + 2] = a[y + 2, x - 2:x + w + 2]
    if f & 2 and h > 6: a[y + h - 2:y + h + 2, x - 2:x + w + 2] = a[y + h - 3, x - 2:x + w + 2]
for (x, y, w, h), (X, Y, _, H) in json.load(open(os.path.join(DIR, ID + '.json'))).get('joins', []):   # сусідні шматки однієї смуги: крайній рядок спільний, різницю розводимо на кілька рядків
    A, B = a[y + h - 1, x:x + w].copy(), a[Y, X:X + w].copy(); m = (A + B) / 2
    for k in range(min(9, h, H)):
        t = 1 - k / min(9, h, H); a[y + h - 1 - k, x:x + w] = np.maximum(0, a[y + h - 1 - k, x:x + w] + (m - A) * t); a[Y + k, X:X + w] = np.maximum(0, a[Y + k, X:X + w] + (m - B) * t)
z = a.sum(2) < 1e-4   # порожнє — середнім сусідом: менше важить і не темнить краї на далеких рівнях
for _ in range(24):
    if not z.any(): break
    p = np.pad(np.where(z[..., None], 0, a), ((1, 1), (1, 1), (0, 0))); c = np.pad((~z).astype(np.float32), 1); s = sum(p[1 + i:p.shape[0] - 1 + i, 1 + j:p.shape[1] - 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)); k = sum(c[1 + i:c.shape[0] - 1 + i, 1 + j:c.shape[1] - 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)); g = z & (k > 0); a[g] = s[g] / k[g][:, None]; z &= ~g
a[z] = a[~z].mean(0)
v = np.sqrt(np.clip(a / TOP, 0, 1)); im = Image.fromarray((v * 255 + 0.5).astype(np.uint8))
# рядок 0 у Blender — унизу; у грі flipY=false, тож зберігаємо як є (рядок 0 — перший)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'marbles3', 'maps', ID + '.light.webp'); im.save(out, quality=Q, method=6)
print(ID, im.size, os.path.getsize(out) // 1024, 'КБ', 'межа', TOP, 'за межею %', round(float((a > TOP).mean() * 100), 2))
