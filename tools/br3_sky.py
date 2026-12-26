"""Небо br3: кінець серпня, 17:00, сонце 32° над обрієм, тонкі високі хмари й кілька купчастих → public/br3/data/sky.jpg (4096×1024), sky-lite.jpg (2048×512) і sky.json.
Саме небо рахує відеокарта в tools/br3_sky.mjs (атмосфера, об'ємні хмари; власний код, нічого не завантажується); тут — стиснення яскравості й запис.
Картинка — розгортка: по ширині 360° азимуту із сонцем посередині, по висоті від зеніту до LOW градусів під обрієм, біля обрію рядки густіші: v = 1 − ((LOW + висота) / (90 + LOW))^(1/POW).
Яскравість стиснута логарифмом: c = log2(1 + x/A) / log2(1 + M/A); розкодовує render/glsl.js (skyDecode), а render/sky.js зводить її до чисел SPEC 7.
Запуск: python tools/br3_sky.py [--seed 17] [--cover .62] [--ss 3]      (близько 10 с)"""
import sys, json, os, subprocess, tempfile, io
import numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'public', 'br3', 'data'); W, H, LOW, A, M, POW = 4096, 1024, 5.0, 0.02, 90.0, 1.6
opt = lambda k, d: sys.argv[sys.argv.index('--' + k) + 1] if '--' + k in sys.argv else d

def encode(R, seed=1):
    c = np.log2(1 + np.clip(R, 0, M) / A) / np.log2(1 + M / A) * 255; c += np.random.default_rng(seed).random(c.shape) - .5   # дизеринг проти смуг
    return Image.fromarray(np.clip(c + .5, 0, 255).astype(np.uint8))
def save(im, name, limit):   # найкраща якість, що вкладається в ліміт SPEC 14.2, КБ
    for q in range(94, 60, -2):
        b = io.BytesIO(); im.save(b, 'JPEG', quality=q, subsampling=1 if q < 90 else 0, optimize=True, progressive=True)
        if b.tell() <= limit * 1024: break
    open(os.path.join(OUT, name), 'wb').write(b.getvalue()); return q, b.tell() // 1024

if __name__ == '__main__':
    raw = os.path.join(tempfile.gettempdir(), 'br3_sky.f16'); r = subprocess.run(['node', os.path.join(ROOT, 'tools', 'br3_sky.mjs'), raw, '--w', str(W), '--h', str(H), '--ss', opt('ss', '3'), '--seed', opt('seed', '17'), '--cover', opt('cover', '.62')], capture_output=True, text=True, encoding='utf-8'); print(r.stdout.strip(), r.stderr.strip()[:500])
    if r.returncode: sys.exit(1)
    R = np.frombuffer(open(raw, 'rb').read(), np.float16).reshape(H, W, 3).astype(np.float32); os.remove(raw); os.makedirs(OUT, exist_ok=True)
    print('sky.jpg', save(encode(R), 'sky.jpg', 330)); L = R.reshape(H // 2, 2, W // 2, 2, 3).mean((1, 3)); print('sky-lite.jpg', save(encode(L), 'sky-lite.jpg', 110))
    json.dump({'low': LOW, 'a': A, 'm': M, 'sunU': .5, 'pow': POW}, open(os.path.join(OUT, 'sky.json'), 'w')); print('макс', float(R.max()), 'середнє', R.mean((0, 1)))
