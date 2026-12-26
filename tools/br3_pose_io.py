# tools/br3_pose_io.py — картинки для tools/br3_pose.mjs: Node сам малює й складає аркуш, тут лише читання й запис файлів (PIL).
#   decode <картинка> <вихід.raw> [найбільша сторона]   → RGB(A) підряд, у stdout «ширина висота каналів»
#   font <вихід.raw> <вихід.json>                        → шрифтова смуга (прозорість) для трьох кеглів
#   encode <вихід.jpg|png> <ширина> <висота> [якість]    ← RGB зі stdin
import sys, json
from PIL import Image, ImageDraw, ImageFont, ImageOps

def font(raw, meta):
    chars = [chr(c) for c in range(32, 127)] + [chr(c) for c in range(0x410, 0x450)] + list('ЁёІіЇїЄєҐґ°→←↑↓−±×·≤≥Δ—–…●○✓')
    out, info, y = [], {}, 0
    for size in (11, 13, 16, 22):
        f = b = None
        for name in ('segoeui.ttf', 'arial.ttf', 'DejaVuSans.ttf'):
            try: f = ImageFont.truetype(name, size); break
            except OSError: pass
        for name in ('segoeuib.ttf', 'arialbd.ttf', 'DejaVuSans-Bold.ttf'):
            try: b = ImageFont.truetype(name, size); break
            except OSError: pass
        for tag, fn in (('', f), ('b', b)):
            h, W, g = int(size * 1.45), 4096, {}
            im = Image.new('L', (W, h), 0); d = ImageDraw.Draw(im); x = 1
            for c in chars:
                w = fn.getlength(c); d.text((x, 0), c, font=fn, fill=255); g[c] = [x, round(w, 2)]; x += int(w) + 4
            assert x < W, x
            info[f'{size}{tag}'] = dict(y=y, h=h, g=g); y += h; out.append(im.tobytes())
    open(raw, 'wb').write(b''.join(out)); json.dump(dict(w=4096, f=info), open(meta, 'w', encoding='utf-8'), ensure_ascii=False)

a = sys.argv[1:]
if a[0] == 'decode':
    im = ImageOps.exif_transpose(Image.open(a[1])); m = int(a[3]) if len(a) > 3 else 0
    im = im.convert('RGBA' if im.mode in ('RGBA', 'LA', 'P') else 'RGB')
    k = 1
    if m and max(im.size) > m: k = m / max(im.size); im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    open(a[2], 'wb').write(im.tobytes()); print(im.width, im.height, len(im.getbands()), k)
elif a[0] == 'font': font(a[1], a[2])
elif a[0] == 'encode':
    w, h = int(a[2]), int(a[3]); im = Image.frombytes('RGB', (w, h), sys.stdin.buffer.read(w * h * 3))
    im.save(a[1], **(dict(quality=int(a[4]) if len(a) > 4 else 90, subsampling=0) if a[1].lower().endswith(('jpg', 'jpeg')) else {}))
