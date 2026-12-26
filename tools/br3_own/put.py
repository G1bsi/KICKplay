# put.py <ім'я> [куди] — готове тіло в гру (або в іншу теку): data/own.bin, tex/own_c|own_n.webp і легші карти для телефона
import os, shutil, sys, cv2, numpy as np; from PIL import Image
n = sys.argv[1]; O = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'br3'); [os.makedirs(os.path.join(O, d), exist_ok=True) for d in ('data', 'tex')]
shutil.copyfile(n + '.bin', O + '/data/own.bin'); [shutil.copyfile(n + q + '.webp', O + '/tex/own' + q + '.webp') for q in ('_c', '_n')]
rd = lambda q: np.fromfile(n + q + '.raw', np.uint8).reshape(1024, 1024, 3).astype(np.float32) / 255; half = lambda a: cv2.resize(a.astype(np.float32), (512, 512), interpolation=cv2.INTER_AREA)
lin = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4); srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-8), 1 / 2.4) - .055)
for a, f, q in ((srgb(half(lin(rd('_c')))), 'own_c-lite', 76), (half(rd('_n')), 'own_n-lite', 79)): p = O + '/tex/' + f + '.webp'; Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + .5)).save(p, 'WEBP', quality=q, method=6); print(f, os.path.getsize(p) // 1024, 'КБ')
