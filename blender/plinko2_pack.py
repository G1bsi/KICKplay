"""blender/plinko2_pack.py — лінійні знімки з Blender → картинки гри (звичайний Python: numpy, Pillow).
     python blender/plinko2_pack.py <тека роботи> <public/plinko2> [board back room] [--q 80]
   board.webp: (світло × яскравість / 1.6) у sRGB; back.webp: розмита стіна; room.webp: пів-куля перед дошкою (параболоїд), корінь кубічний, стеля 6."""
import sys, os, numpy as np
from PIL import Image
a = sys.argv[1:]; W, O = a[:2]; q = int(a[a.index('--q') + 1]) if '--q' in a else 80; what = [x for x in a[2:] if x in ('board', 'back', 'room')] or ['board', 'back', 'room']
srgb = lambda c: np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-6) ** (1 / 2.4) - .055)
im8 = lambda c: Image.fromarray(np.clip(c * 255 + .5, 0, 255).astype(np.uint8))
def blur(c, s):        # гаус через БПФ, край продовжено
    n = int(s * 3) + 2; p = np.pad(c, ((n, n), (n, n), (0, 0)), mode='edge'); fy = np.fft.fftfreq(p.shape[0])[:, None]; fx = np.fft.rfftfreq(p.shape[1])[None]; k = np.exp(-2 * (np.pi * s) ** 2 * (fx * fx + fy * fy)); return np.stack([np.fft.irfft2(np.fft.rfft2(p[..., i]) * k, p.shape[:2]) for i in range(3)], -1)[n:-n, n:-n]
def disc(c, r):        # боке — диск
    n = int(r) + 2; y, x = np.mgrid[-n:n + 1, -n:n + 1]; k = np.clip(r + .5 - np.hypot(x, y), 0, 1); k /= k.sum(); p = np.pad(c, ((n, n), (n, n), (0, 0)), mode='edge'); K = np.zeros(p.shape[:2]); K[:2 * n + 1, :2 * n + 1] = k; K = np.fft.rfft2(np.roll(K, (-n, -n), (0, 1))); return np.stack([np.fft.irfft2(np.fft.rfft2(p[..., i]) * K, p.shape[:2]) for i in range(3)], -1)[n:-n, n:-n]
for n in what:
    c = np.load(f'{W}/{n}.npy').astype(np.float64)
    if n == 'board': c = c + .5 * (c - blur(c, 1.1)); im = im8(srgb(np.clip(c * 1.18 / 1.6, 0, 1)))
    if n == 'back': c = np.maximum(disc(c, c.shape[1] * .0115), 0); g = c.mean(-1, keepdims=True); c = (g + (c - g) * .8) * .62; im = im8(srgb(np.clip(c, 0, 1))).resize((640, 360), Image.LANCZOS)
    if n == 'room':        # рівнопроміжна панорама (центр — до глядача) → параболоїд 160×160
        N = 160; H, Wd = c.shape[:2]; y, x = np.mgrid[0:N, 0:N]; px = (x + .5) / N * 2 - 1; py = 1 - (y + .5) / N * 2; r2 = np.minimum(px * px + py * py, 1.0); z = (1 - r2) / (1 + r2); l = np.sqrt(np.maximum(1 - z * z, 0) / np.maximum(px * px + py * py, 1e-9)); dx, dy = px * l, py * l
        u = (np.arctan2(dx, z) / (2 * np.pi) + .5) * Wd - .5; v = (.5 - np.arcsin(np.clip(dy, -1, 1)) / np.pi) * H - .5; c = blur(c, Wd / N / 5); i = np.clip(np.round(v).astype(int), 0, H - 1); j = np.round(u).astype(int) % Wd; im = im8(np.cbrt(np.clip(c[i, j] / 6, 0, 1)))
    f = f'{O}/{n}.webp'; im.save(f, quality=q if n == 'board' else 78 if n == 'back' else 88, method=6); print(n, im.size, os.path.getsize(f) // 1024, 'КБ')
