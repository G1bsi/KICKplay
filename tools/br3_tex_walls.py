# br3_tex_walls.py — складає матеріали будинків (майстри 2048 з blender/br3_tex_build.py) у файли гри public/br3/tex/.
#   python tools/br3_tex_walls.py [--src тека_master] [--out public/br3/tex] [--set brick,floor…] [--sizes] [--dry]
#       якість AVIF: --a 45 --ah 49 (висота) --al 43 --ahl 50 (телефон), сторона шару --pa 1024;  WebP: --q 52 --qh 72 --ql 42 --qhl 64, --px 896
# Пише двома виглядами: .avif — головний (дрібніший і чистіший), .webp — для старих браузерів; яким користуватися, вирішує render/tex.js за списком layers.json → avif.
#   walls            колір у sRGB, шари один під одним          walls_h            висота сірим, шари вдвічі менші: метри = h/255 · depth
#   walls-lite       те саме для телефона, сторона вдвічі менша  walls-lite_h
#   layers.json      рядки "walls" і "walls-lite"; чужі розділи не чіпає
# Картинка шару перевернута: v = 0 — низ стіни, v росте ВГОРУ (на даху — до гребеня). Дошки, хвилі шиферу й бляхи, смуги шпалер ідуть уздовж v.
# Чому висота окремо, а не в альфі: альфа у WebP стискається без втрат — шар важить 260–630 КБ замість 60–90.
# Чому у WebP 896, а не 1024: він не буває вищим за 16383 пікселі, тож по 1024 влізло б 15 матеріалів, а не 18.
# --sizes друкує розмір кожного матеріалу окремо (WebP за якості 55, 60, 65 і AVIF за заданої).
import sys, os, json, io, shutil, subprocess
if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8', errors='replace')      # консоль Windows не знає всіх знаків
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..', 'blender'))
import numpy as np, cv2
from PIL import Image
from br3_scan import read, lin, srgb
SRC = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art/walls/master'; F4 = np.float32; LUM = F4([.2126, .7152, .0722])
# порядок шарів: 0–11 — як у SPEC 11.3, далі додаткові. (майстер, інші назви, як гасити плями ширші за чверть плитки 0…1, різкість після зменшення)
LAYERS = [('plasterl', ['plaster_light', 'plaster1', 'ceil'], .45, .5), ('plaster', ['plaster_dirty', 'plaster2'], .3, .5), ('brick', [], .3, .35), ('concrete', [], .45, .5), ('planks', ['wall_planks'], .1, .5), ('floor', ['floor_planks'], .3, .5), ('lino', ['floor_tiles'], .3, .35), ('slate', ['slate_roof'], .3, .45), ('tiles', ['clay_roof'], .3, .4), ('corr', ['corrugated'], .2, .5),
          ('barrel', ['paint', 'painted_metal', 'iron', 'seam', 'metal'], .3, .5), ('wallpaper', ['paper'], .35, .5), ('paint2', ['indoor_paint'], .45, .5), ('wood', ['furniture'], .5, .5), ('pwood', ['painted_wood'], .45, .5), ('planksp', ['painted_planks'], .2, .5), ('brickw', ['white_brick'], .3, .4), ('oldwood', ['board', 'beam'], .4, .5)]
# дрібна фактура впритул (build/detail.js): [вид, сила]; вид 0 — камінь і тиньк, 1 — дерево, 2 — фарба по металу, 3 — папір і гладка фарба
DET = dict(plasterl=[0, .8], plaster=[0, 1], brick=[0, 1], concrete=[0, .9], planks=[1, 1], floor=[1, .5], lino=[0, .45], slate=[0, .9], tiles=[0, .9], corr=[2, .8], barrel=[2, 1], wallpaper=[3, 1], paint2=[3, 1.2], wood=[1, .3], pwood=[1, .2], planksp=[1, .7], brickw=[0, .8], oldwood=[1, 1])
def blur(a, s):                                          # розмиття по колу (плитка без швів)
    if s > 24: k = max(1, int(s // 8)); n = a.shape[0]; return cv2.resize(blur(cv2.resize(a, (n // k, n // k), interpolation=cv2.INTER_AREA), s / k), (n, n), interpolation=cv2.INTER_CUBIC)
    p = int(s * 3.2) + 2; return cv2.GaussianBlur(cv2.copyMakeBorder(a, p, p, p, p, cv2.BORDER_WRAP), (0, 0), s)[p:-p, p:-p]
def down(a, n, k=0.):                                    # зменшення середнім і легке загострення (k), щоб дрібне зерно не розмилося
    a = np.asarray(a, F4); a = cv2.resize(a, (n, n), interpolation=cv2.INTER_AREA) if a.shape[0] != n else a; return a + k * (a - blur(a, .9)) if k else a
def u8(a): return np.clip(a * 255 + .5, 0, 255).astype('u1')
def enc(a, q, mode='RGB', **k): b = io.BytesIO(); Image.fromarray(a, mode).save(b, 'WEBP', quality=q, method=6, **k); return b.getvalue()
def edges(a, s):                                         # колір у WebP зменшений удвічі й при читанні змішується через межу шарів: крайні 2 рядки трохи відсуваємо від сусіда, щоб домішка погасилася
    a = a.astype(F4); W = F4([.299, .587, .114]); C = lambda x: (x - (x @ W)[..., None])
    for y in range(s, a.shape[0], s): p, q = C(a[y - 2:y]).mean(0), C(a[y:y + 2]).mean(0); a[y - 2:y] += (p - q) / 6; a[y:y + 2] += (q - p) / 6
    return np.clip(a + .5, 0, 255).astype('u1')
def webp(a, q, s=0):
    """Стрічка шарів a (h×w×3 або h×w, uint8) → байти WebP. Налаштування «photo» (через ffmpeg) лишає більше зерна, ніж звичайне, і не дає квадратиків, як «icon»; стики шарів лагодить render/tex.js. Нема ffmpeg — звичайний WebP. s — сторона шару: погасити домішку кольору на межах."""
    if a.ndim == 3 and s: a = edges(a, s)
    if not shutil.which('ffmpeg'): return enc(a, q, 'RGB' if a.ndim == 3 else 'L')
    h, w = a.shape[:2]; r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24' if a.ndim == 3 else 'gray', '-s', '%dx%d' % (w, h), '-i', '-', '-vf', 'scale=out_color_matrix=bt601:out_range=limited:flags=accurate_rnd+full_chroma_int+full_chroma_inp+bicubic', '-pix_fmt', 'yuv420p', '-c:v', 'libwebp', '-preset', 'photo', '-quality', str(q), '-compression_level', '6', '-f', 'webp', '-'], input=a.tobytes(), capture_output=True); assert r.returncode == 0 and r.stdout[:4] == b'RIFF', r.stderr.decode('utf-8', 'replace'); return r.stdout
def avif(a, q, sp=3):
    """Стрічка шарів → байти AVIF: за того самого розміру ssim .94 проти .91 у WebP, цегла лишається рудою, а не рожевою, квадратиків не видно. Уміють усі браузери з 2021–2023 рр.; решті — WebP поруч.
    tune='ssim' не вмикати: дає рисочки на межах блоків, на дошках їх видно з півметра."""
    b = io.BytesIO(); Image.fromarray(a, 'RGB' if a.ndim == 3 else 'L').save(b, 'AVIF', quality=q, speed=sp, subsampling='4:2:0' if a.ndim == 3 else '4:0:0'); return b.getvalue()
def fit(c, h, r):                                        # шорсткість ≈ rough + roughByHeight·(h − .5) + roughByLum·(яскравість/середня − 1)
    L = c @ LUM; L = L / L.mean() - 1; A = np.stack([np.ones(h.size), h.ravel() - .5, np.clip(L.ravel(), -1, 1.5)], 1)[::7]; y = r.ravel()[::7]; w = np.linalg.lstsq(A, y, rcond=None)[0]; return [round(float(q), 3) for q in w]
def gaps(h):                                             # де щілини між дошками: стовпчики, що майже по всій висоті глибокі → [[u0, u1] …] у частках плитки
    q = np.median(h, 0); lo = np.percentile(h, 1); md = np.median(h); g = q < lo + (md - lo) * .45
    if g.mean() < .004 or g.mean() > .2: return None
    n = len(q); i0 = int(np.argmax(g)); g = np.roll(g, -i0); e = np.flatnonzero(np.diff(np.concatenate([[1], g.astype(int), [1]]))); return [[round(float((a + i0) / n), 4), round(float((b + i0) / n), 4)] for a, b in zip(e[0::2], e[1::2]) if b - a > n * .02]
def load(src, L):                                        # майстер → колір (лінійний, 2048), висота 0…1, рядок для layers.json
    nm, alias, flat, _ = L; f = '%s/%s' % (src, nm); j = json.load(open(f + '.json')); up = lambda x: np.ascontiguousarray(x[::-1]); c = up(lin(read(f + '_color.png')).astype(F4)); h = up(read(f + '_height.png').astype(F4)) * (j['height_max'] - j['height_min']) + j['height_min']; r = up(read(f + '_rough.png').astype(F4)); n = c.shape[0]; bd = gaps(h)
    m = c.mean((0, 1)); g = blur(c @ LUM, n * .11); g = g / g.mean(); c = c / np.maximum(g, .3)[..., None] ** flat; c = c * (m / c.mean((0, 1))); w = blur(h, n * .11); h = h - (w - w.mean()) * flat * .5          # великі плями видають повтор плитки
    lo, hi = np.percentile(h, .25), np.percentile(h, 99.9); h = np.clip((h - lo) / (hi - lo), 0, 1); k = fit(down(c, 1024), down(h, 1024), down(r, 1024)); d = dict(name=nm, alias=alias, size=round(j['size'], 3), depth=round(float(hi - lo), 5), rough=k[0], roughByHeight=k[1], roughByLum=k[2], mean=[round(float(x), 4) for x in c.mean((0, 1))], detail=DET.get(nm, [0, .9]))
    if os.path.exists(f + '_metal.png'):
        M = up(down(read(f + '_metal.png'), 512))
        if M.mean() > .04: q = down(c, 512); q = q[M > .5].mean(0) if (M > .5).any() else m; d.update(metal=round(float(M.mean()), 3), metalCol=[round(float(x), 4) for x in q])
    if bd and len(bd) > 3: d['boards'] = bd                # щілини між дошками: одна дошка з геометрії може взяти рівно одну дошку з картинки
    return c, h, d
def main():
    A = sys.argv[1:]; opt = lambda k, v: A[A.index(k) + 1] if k in A else v; src, out = opt('--src', SRC), opt('--out', os.path.join(HERE, '..', 'public', 'br3', 'tex')); q, ql, qh, qhl, px, a, al, ah, ahl, pa = [int(opt(k, v)) for k, v in (('--q', 52), ('--ql', 42), ('--qh', 72), ('--qhl', 64), ('--px', 896), ('--a', 45), ('--al', 43), ('--ah', 49), ('--ahl', 50), ('--pa', 1024))]; pick = opt('--set', ''); LS = [next((L for L in LAYERS if L[0] == k), (k, [], .3, .5)) for k in pick.split(',')] if pick else LAYERS; assert px * len(LS) <= 16383, 'WebP не буває вищим за 16383: менше шарів або менший --px'
    rows, k = [], lambda b: len(b) / 1024; im = lambda c, L, n: u8(srgb(np.clip(down(c, n, L[3]), 0, 1))); hm = lambda h, n: u8(down(h, n, .3)); W, V = [[], [], [], []], [[], [], [], []]
    for i, L in enumerate(LS):
        c, h, d = load(src, L); rows.append(d); one = []
        for X, n in ((W, px), (V, pa)): r = [im(c, L, n), hm(h, n // 2), im(c, L, n // 2), hm(h, n // 4)]; [x.append(y) for x, y in zip(X, r)]; one += r
        s = ' | WebP 55/60/65: 1024 — %s, 512 — %s КБ' % tuple('/'.join('%.0f' % k(webp(im(c, L, n), x)) for x in (55, 60, 65)) for n in (1024, 512)) if '--sizes' in A else ''
        print('%2d %-10s %.1f м, рельєф %5.1f мм, шорсткість %.2f %+.2f·h %+.2f·L%s%s%s' % (i, L[0], d['size'], d['depth'] * 1000, d['rough'], d['roughByHeight'], d['roughByLum'], ', метал %.2f' % d['metal'] if 'metal' in d else '', ', дощок %d' % len(d['boards']) if 'boards' in d else '', s + (' | AVIF тут %.0f + %.0f, телефон %.0f + %.0f КБ' % tuple(k(avif(x, y)) for x, y in zip(one[4:], (a, ah, al, ahl))) if '--sizes' in A else '')), flush=True)
    N = ('walls', 'walls_h', 'walls-lite', 'walls-lite_h'); F = {}
    for x, y, z, n in zip(N, W, (q, qh, ql, qhl), (px, 0, px // 2, 0)): F[x + '.webp'] = webp(np.concatenate(y), z, n)
    for x, y, z in zip(N, V, (a, ah, al, ahl)): F[x + '.avif'] = avif(np.concatenate(y), z)
    for e, n in (('avif', pa), ('webp', px)): z = [k(F[x + '.' + e]) for x in N]; print('%s %d: ПК %.0f + %.0f = %.0f КБ (межа 960) · телефон %.0f + %.0f = %.0f КБ (межа 290)' % (e, n, z[0], z[1], z[0] + z[1], z[2], z[3], z[2] + z[3]))
    if '--dry' in A: return
    os.makedirs(out, exist_ok=True)
    def put(f, b): f = os.path.join(out, f); open(f + '.tmp', 'wb').write(b); os.replace(f + '.tmp', f)
    for f, b in F.items(): put(f, b)
    p = os.path.join(out, 'layers.json'); J = json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {}; J['walls'] = rows; J['walls-lite'] = rows; J['avif'] = sorted(set(J.get('avif', [])) | {'walls', 'walls-lite'}); put('layers.json', json.dumps(J, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
if __name__ == '__main__': main()
