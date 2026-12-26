# Шарики 3 — панорами неба для карт «Вулкан», «Кухня», «Луна-парк»: намальовані числами, без Blender і без чужих картинок.
#   python blender/mb3_sky3.py <карта> <куди.npy>;  далі python tools/mb3_sky.py <тека> <карта> <файл.npy> 1.0 <r,g,b серпанку> <висота>
# Лінійні кольори; середина картинки — напрям +x (туди дивиться камера), рядок 0 — зеніт.
import sys, numpy as np
from PIL import Image, ImageFilter, ImageDraw
W, H = 1536, 768; ID, OUT = sys.argv[1], sys.argv[2]; rng = np.random.default_rng(5)
az = ((np.arange(W) + .5) / W - .5) * 2 * np.pi; el = (.5 - (np.arange(H) + .5) / H) * np.pi; AZ, EL = np.meshgrid(az, el)
mix = lambda a, b, t: np.asarray(a, float) * (1 - t[..., None]) + np.asarray(b, float) * t[..., None]
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def noise(u, v, oct=5, seed=0):   # хмаристий шум у точках (u, v), повторюваний із кроком 64
    s = np.zeros_like(u); amp = 1; tot = 0
    for o in range(oct):
        g = np.random.default_rng(seed + o).random((64, 64)); f = 2 ** o; x, y = u * f, v * f; i, j = np.floor(x).astype(int), np.floor(y).astype(int); a, b = x - i, y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b)
        q = lambda p, r: g[(j + r) % 64, (i + p) % 64]; s += amp * ((q(0, 0) * (1 - a) + q(1, 0) * a) * (1 - b) + (q(0, 1) * (1 - a) + q(1, 1) * a) * b); tot += amp; amp *= .55
    return s / tot
def clouds(scale, seed, h=.09): d = 1 / np.maximum(np.sin(np.maximum(EL, 0)) + h, h); return noise(np.cos(AZ) * np.cos(EL) * d * scale + 90, np.sin(AZ) * np.cos(EL) * d * scale + 90, 6, seed)
def ridge(base, amp, f, seed):   # лінія гір: висота обрію за азимутом, без шва
    c, s = np.cos(az), np.sin(az); return base + amp * (noise(c * f + 20, s * f + 20, 6, seed) - .45)
def volcano():
    t = sm(0, 1.25, EL); a = mix([.95, .34, .12], [.36, .13, .20], sm(0, .3, EL)); a = a * (1 - sm(.18, .8, EL))[..., None] + np.array([.055, .05, .13]) * sm(.18, .8, EL)[..., None]
    sun = np.exp(-((AZ - .9) ** 2 / .5 + (EL - .05) ** 2 / .05)); a += sun[..., None] * np.array([1.0, .42, .12]) * .9
    n = clouds(1.1, 11); k = sm(.46, .72, n) * sm(-.02, .12, EL); lit = sm(.75, .45, n) * np.exp(-EL * 2.6); c = mix([.075, .05, .085], [1.0, .33, .13], np.clip(lit * 1.1, 0, 1)); a = a * (1 - k[..., None] * .88) + c * k[..., None] * .88
    for base, amp, f, seed, col in ((.05, .10, 3.2, 31, (.20, .085, .10)), (.025, .09, 6.0, 41, (.085, .045, .062))):
        r = ridge(base, amp, f, seed)[None, :]; m = sm(-.002, .002, r - EL); a = a * (1 - m[..., None]) + np.array(col) * m[..., None]
    # головний конус: схили, розпечені струмки, стовп диму, підсвічений знизу
    for x0, h, w, s in ((.33, .33, .62, 3), (2.45, .22, .5, 9)):
        d = AZ - x0; pr = h * np.exp(-np.abs(d) / w * 2.3) * 1.0 + .012 * (noise(AZ * 9 + 30, EL * 9 + 30, 5, s) - .5); top = h * .84; body = np.minimum(pr, top + .01 * np.sin(d * 60)); m = sm(-.002, .002, body - EL)
        pl = np.exp(-((d - (EL - top) * .55 - .05 * np.sin(EL * 14)) / (.045 + np.maximum(0, EL - top) * .55)) ** 2) * sm(top - .02, top + .03, EL) * sm(1.2, .5, EL); q = pl * sm(.25, .6, noise(d * 9 + 30, EL * 9 + 30, 5, s + 60) + pl * .3)
        hot = np.exp(-np.maximum(0, EL - top) * 7); a = a * (1 - q[..., None] * .92) + mix([.05, .038, .055], [1.5, .42, .10], hot * .9) * q[..., None] * .92
        a += (np.exp(-((d / .12) ** 2 + ((EL - top) / .09) ** 2)) * 1.1)[..., None] * np.array([1.0, .30, .06])
        rock = np.array([.06, .034, .046]) * (.7 + .8 * noise(d * 26 + 30, EL * 9 + 30, 4, s + 5))[..., None]; a = a * (1 - m[..., None]) + rock * m[..., None]
        for q0, (z, g) in enumerate(((.0, 1), (.075, .8), (-.09, .7), (.16, .5))):
            path = z * (top - EL) / top * 2.6 + .012 * np.sin(EL * 90 + q0 * 2); lw = .0035 + .006 * (top - EL); v = np.exp(-((d - path) / lw) ** 2) * m * sm(0, .1, EL) * g * sm(.3, .55, noise(d * 20 + 9, EL * 40 + 9 + q0, 3, s + q0)); a = a + v[..., None] * np.array([2.0, .52, .07])
    return a
def kitchen():   # кімната за столом, дуже не в фокусі: вікна з ранковим сонцем, шафки, полиця, тепла стіна
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im); X = lambda a: ((a / (2 * np.pi)) + .5) * W; Y = lambda e: (.5 - e / np.pi) * H; C = lambda *c: tuple(int(255 * min(1, v / 4) ** .5) for v in c)
    for y in range(H): e = (.5 - y / H) * np.pi; k = max(0, min(1, e / .9)); d.line([(0, y), (W, y)], fill=C(*(np.array([.62, .50, .36]) * (1 - k) + np.array([.74, .70, .62]) * k)))
    def box(a0, a1, e0, e1, c):
        for s in (-W, 0, W): d.rectangle([X(a0) + s, Y(e1), X(a1) + s, Y(e0)], fill=C(*c))
    for a in np.arange(-3.0, -1.5, .34): box(a, a + .31, .42, .95, (.30, .47, .42)); box(a + .02, a + .29, .45, .92, (.36, .55, .48))      # верхні шафки
    box(-3.1, -1.4, -.1, .12, (.45, .27, .14)); box(-3.1, -1.4, .12, .15, (.8, .76, .68))
    for a in (-1.12, -.62): box(a - .22, a + .22, .10, .82, (.9, .86, .78)); box(a - .19, a + .19, .14, .78, (3.2, 3.3, 3.2)); box(a - .012, a + .012, .14, .78, (.9, .86, .78)); box(a - .19, a + .19, .45, .47, (.9, .86, .78))   # вікна проти сонця
    for a in (-1.42, -.30): box(a - .07, a + .07, .05, .9, (1.0, .52, .36))                                                                # фіранки
    box(.2, 1.7, .40, .43, (.5, .3, .15))
    for q, a in enumerate(np.arange(.26, 1.65, .13)): box(a, a + .075, .43, .43 + .09 + .06 * ((q * 7) % 5) / 4, [(.7, .1, .06), (.1, .25, .5), (.9, .7, .2), (.8, .78, .72), (.2, .4, .2)][q % 5])
    box(.35, .95, -.02, .28, (.62, .63, .62)); box(1.2, 1.55, -.1, .3, (.72, .2, .12)); box(2.0, 2.9, -.1, .95, (.78, .74, .66)); box(2.05, 2.85, .5, .52, (.4, .4, .4))
    for a, e in ((.55, .75), (1.0, .7), (1.45, .75)):
        for s in (-W, 0, W): d.ellipse([X(a) - 15 + s, Y(e) - 15, X(a) + 15 + s, Y(e) + 15], fill=C(3.2, 2.3, 1.2)); d.line([X(a) + s, 0, X(a) + s, Y(e)], fill=C(.3, .25, .2), width=2)
    im = Image.fromarray(np.concatenate([np.asarray(im)] * 3, 1)).filter(ImageFilter.GaussianBlur(11)).crop((W, 0, 2 * W, H)); return (np.asarray(im) / 255.) ** 2 * 4
def park():   # сутінки над містом: рожевий обрій, синє згори, перші зірки, вогники далеких атракціонів
    t = sm(-.02, .85, EL); a = mix([1.0, .40, .24], [.30, .17, .36], sm(0, .28, EL)); a = a * (1 - sm(.14, .75, EL))[..., None] + np.array([.045, .06, .20]) * sm(.14, .75, EL)[..., None]
    g = np.exp(-((AZ - .2) ** 2 / 1.1 + (EL - .02) ** 2 / .03)); a += g[..., None] * np.array([.75, .30, .10]) * .8
    n = clouds(1.3, 7); k = sm(.5, .75, n) * sm(0, .1, EL) * sm(.9, .4, EL); a = a * (1 - k[..., None] * .7) + mix([.16, .09, .22], [1.0, .42, .30], np.clip(np.exp(-EL * 3) * 1.1, 0, 1)) * k[..., None] * .7
    r = np.random.default_rng(4); im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im); X = lambda v: ((v / (2 * np.pi)) + .5) * W; Y = lambda e: (.5 - e / np.pi) * H
    for base, amp, f, seed, col in ((.04, .05, 3.0, 5, (.20, .11, .24)), (.015, .045, 7.0, 9, (.085, .06, .15))):
        q = ridge(base, amp, f, seed)[None, :]; m = sm(-.002, .002, q - EL); a = a * (1 - m[..., None]) + np.array(col) * m[..., None]
    for _ in range(420):
        v = r.uniform(-np.pi, np.pi); e = r.uniform(-.10, .035); q = r.uniform(.6, 2.2); c = [(255, 170, 80), (255, 205, 130), (255, 120, 70)][r.integers(3)]; d.ellipse([X(v) - q, Y(e) - q, X(v) + q, Y(e) + q], fill=c)
    for v, e, R in ((-.75, .10, 24), (2.4, .12, 30)):   # далекі колеса
        d.ellipse([X(v) - R, Y(e) - R, X(v) + R, Y(e) + R], outline=(255, 170, 90), width=1)
        for q in range(10): d.line([X(v), Y(e), X(v) + R * np.cos(q * .628), Y(e) + R * np.sin(q * .628)], fill=(150, 90, 50))
    L = (np.asarray(im.filter(ImageFilter.GaussianBlur(1.1))) / 255.) ** 2.2; a += L * 2.6 + (np.asarray(im.filter(ImageFilter.GaussianBlur(7))) / 255.) ** 1.5 * 1.1
    s = Image.new('L', (W, H)); d = ImageDraw.Draw(s)
    for _ in range(500): x, y = r.uniform(0, W), r.uniform(0, H * .36); d.point((x, y), fill=int(r.uniform(60, 255)))
    return a + (np.asarray(s) / 255.)[..., None] * .5
a = globals()[ID](); lo = EL < 0; hz = a[H // 2 - 2]; f = sm(0, -.35, EL)[..., None]; a = np.where(lo[..., None], hz[None] * (1 - f) + hz.mean(0) * .35 * f, a)
np.save(OUT, a.astype(np.float32)); Image.fromarray((np.clip(a, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save(OUT.replace('.npy', '.png')); print(ID, a.max(), a.mean())
