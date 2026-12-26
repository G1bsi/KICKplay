# br3_tex_bark.py — кора, зріз, камінь і мох для дерев, колод та валунів br3 (numpy + OpenCV, без Blender, без завантажень).
#   python blender/br3_tex_bark.py <тека> [назви…]     → <тека>/<назва>_color.png (sRGB), _height.png (16 біт), _normal.png, <назва>.json
#   python blender/br3_tex_bark.py pack <тека> <тека ґрунтів, де straw> [public/br3/tex]   → bark.webp (768, шари pine birch oak moss cut straw rock), bark_h.webp (висота, 384), bark-lite*.webp, розділи bark у layers.json
#   назви: pine birch oak cut rock moss   (солому знімає br3_tex_ground.py straw)
# Плитка 1 × 1 м, 2048² (0,5 мм на піксель), повторюється без швів; cut — кругла картинка торця колоди, не повторюється.
# Рядок 0 — верх стовбура. Поверхню ліпимо картою висот у метрах, колір виводимо з неї ж: луска, злами, щілини, лишайник.
import sys, os, json, math, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import br3_scan as S
N = 2048; MM = .001; F4 = np.float32; ss, lerp, fbm, voro, warp = S.ss, S.lerp, S.fbm, S.voro, S.warp
def gb(a, s):                                            # розмиття Гауса з повтором, s у пікселях
    if s < .3: return a
    if s > 20: return S.blur(a, s)
    p = int(s * 3.2) + 2; return cv2.GaussianBlur(cv2.copyMakeBorder(np.asarray(a, F4), p, p, p, p, cv2.BORDER_WRAP), (0, 0), s)[p:-p, p:-p]
def occ(h, px=1. / N, k=1.):                             # затінення щілин: наскільки точка нижча за околицю в кількох масштабах, 1 — відкрито
    o = 0.
    for r, w in ((1.5, .20), (4, .28), (11, .30), (30, .22)): o = o + w * np.clip((gb(h, r) - h) / (r * px * .55), -.25, 1.6)
    return np.clip(1 - k * o, .10, 1.12)
def rnd(i, seed): r = np.random.default_rng(seed).random(4096).astype(F4); return r[(np.asarray(i).astype('i8') * 2654435761 >> 7) % 4096]
def lay(h, f, k, step, seed, oct=5, curl=.45, off=0., asp=1.):   # луска: рівні однієї плавної карти — сходинки з піднятим краєм. → висота, випадкове луски, відстань від краю 0..1
    q = (fbm(N, f, oct, seed, .55) + off) * k; l = np.floor(q); fr = q - l; e = np.exp(-fr * 7.); return h + l * step + e * step * curl - fr * step * .35, rnd(l + 40 + (seed % 7) * 100, seed), fr
def save(out, name, c, h, size=1., extra=None):
    c = np.clip(c, .022, .60); lo, hi = float(np.percentile(h, .05)), float(np.percentile(h, 99.95)); H = np.clip((h - lo) / (hi - lo), 0, 1); S.write(f'{out}/{name}_color.png', S.srgb(c)); S.write(f'{out}/{name}_height.png', H, 16); S.write(f'{out}/{name}_normal.png', S.nrm(h, size / N) * .5 + .5)
    j = dict(name=name, size=size, depth=round(hi - lo, 4), albedo=[round(float(q), 4) for q in c.reshape(-1, 3).mean(0)], **(extra or {})); json.dump(j, open(f'{out}/{name}.json', 'w'), indent=1); print(j)

def pine(out):   # звичайна сосна: видовжені плити, складені зі стосів тонкої луски; край кожного шару рваний, між плитами — глибока темна щілина
    A = np.array; wx, wy = fbm(N, (6, 4), 6, 11, .56) * 50, fbm(N, (5, 3), 6, 12, .56) * 80; wx2, wy2 = fbm(N, (24, 14), 5, 13, .6) * 13, fbm(N, (24, 14), 5, 14, .6) * 19; a1, a2, _ = voro(N, (9, 4), 3); d1 = warp(a2 - a1, wx + wx2, wy + wy2); i1 = voro_id(9, 4, 3, wx + wx2, wy + wy2); va = .5 + .5 * fbm(N, (7, 5), 4, 15)
    b = gb(d1, 6); gx, gy = np.roll(b, -4, 1) - np.roll(b, 4, 1), np.roll(b, -4, 0) - np.roll(b, 4, 0); hz = gb(gy * gy / (gx * gx + gy * gy + 1e-7), 8); open_ = ss(-.35, .25, fbm(N, (5, 4), 4, 31) + .15)      # поперечні щілини мілкіші за поздовжні, подекуди плити зростаються
    e0 = d1 + .07 * fbm(N, (34, 22), 6, 16, .62) + .16 * hz * (1 - .5 * open_) + .13 * (1 - open_); ramp = ss(.02, .52 + .22 * va, e0); fis = ss(.0, .13 + .10 * va, e0)                                    # ramp — від щілини до середини плити, fis — сама щілина
    h1, r1, f1 = lay(0., (12, 8), 2.6, 2.7 * MM, 21, 7, .55, ramp * 2.0 + rnd(i1, 3) * .6); h2, r2, f2 = lay(0., (27, 19), 2.4, 1.05 * MM, 22, 6, .6, r1 * 1.7); h3, r3, f3 = lay(0., (60, 44), 1.7, .45 * MM, 28, 5, .6, r2 * 1.9)
    fib = fbm(N, (170, 40), 4, 23, .6); gr = fbm(N, (420, 300), 2, 24); cr = ss(.05, .0, np.abs(fbm(N, (20, 9), 5, 29, .6))) * ss(.0, .4, fbm(N, (7, 5), 4, 30)) * fis; h = h1 + (h2 + h3) * (.3 + .7 * fis) - (1 - fis) * 7.5 * MM - cr * 2.2 * MM + (rnd(i1, 1) - .5) * 5 * MM * ramp + fib * .30 * MM + gr * .14 * MM
    c = lerp(A([.128, .100, .080]), A([.196, .160, .130]), ss(.05, .85, .55 * r1 + .45 * r2)); c = lerp(c, A([.225, .135, .078]), ss(.52, .92, .50 * r2 + .50 * r3) * .75); c = lerp(c, A([.190, .182, .170]), ss(.45, .95, rnd(i1 * 7 + np.floor(r1 * 9), 6)) * ramp * .62); c = lerp(c, A([.170, .100, .062]), (1 - ramp) * fis * .55); c = c * (.86 + .28 * r3)[..., None]
    ed = np.exp(-f1 * 13) * .55 + np.exp(-f2 * 13) * .45 + np.exp(-f3 * 12) * .3; lo = np.exp(-(1 - f1) * 16) * .55 + np.exp(-(1 - f2) * 16) * .45; c = lerp(c, A([.285, .185, .110]), np.clip(ed * .42 * (.35 + .65 * r2), 0, 1)); c = c * (1 - .42 * lo)[..., None]; c = lerp(A([.044, .031, .024]), c, ss(.05, .95, fis)[...]); c = lerp(c, A([.055, .038, .028]), cr * .7); c = c * (1 + .15 * fib + .13 * gr)[..., None]
    al = ss(.20, .70, fbm(N, (7, 5), 6, 27, .6)) * ramp * ss(.35, .9, r2); c = lerp(c, A([.165, .180, .110]), al * .42); save(out, 'pine', c * (.42 + .58 * occ(h, k=.8))[..., None], h)
def voro_id(fx, fy, seed, dx, dy):                       # номер комірки після викривлення (без змішування на межах)
    a = np.zeros((N, N), F4); v = voro(N, (fx, fy), seed)[2]; X = (np.arange(N)[None] + np.round(dx)).astype(int) % N; Y = (np.arange(N)[:, None] + np.round(dy)).astype(int) % N; return np.floor(v[Y, X] * 4095)

def birch(out):   # береза: крейдяний папір, темні риски сочевичок, відгорнуті стрічки, чорні шорсткі ромби
    rng = np.random.default_rng(5); A = np.array; und = fbm(N, (3, 22), 5, 31); lw = fbm(N, (4, 5), 4, 32); h = und * .55 * MM + lw * 1.6 * MM + fbm(N, (40, 160), 3, 33) * .10 * MM
    tone = fbm(N, (3, 9), 5, 34); band = fbm(N, (2, 34), 4, 35); c = lerp(A([.545, .515, .465]), A([.560, .480, .395]), ss(-.10, .75, tone)); c = lerp(c, A([.420, .405, .380]), ss(.15, .85, band) * .55); c = c * (1 + .05 * fbm(N, (120, 300), 3, 36))[..., None]
    q = (fbm(N, (4, 26), 5, 37, .5)) * 1.6; l = np.floor(q); fr = q - l; pm = ss(-.05, .35, fbm(N, (4, 6), 3, 38)); ed = np.exp(-fr * 22) * pm; h = h + (l * .35 + ed * 1.1) * MM * pm; c = lerp(c, A([.44, .30, .19]), np.clip(np.exp(-(1 - fr) * 16) * pm * .75, 0, 1)); c = c * (1 + .10 * ed)[..., None]
    dash = np.zeros((N, N), F4); lum = dash.copy()
    def el(im, x, y, a, b, t, v):
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                if -a - 9 < x + i * N < N + a + 9 and -a - 9 < y + j * N < N + a + 9: cv2.ellipse(im, (int((x + i * N) * 16), int((y + j * N) * 16)), (int(a * 16), int(max(b, .6) * 16)), t, 0, 360, float(v), -1, cv2.LINE_AA, 4)
    for k in range(1150): L = min(float(np.exp(rng.normal(2.55, .62))), 62); x, y = rng.uniform(0, N, 2); el(dash, x, y, L * 1.0, rng.uniform(.8, 1.7) + L * .032, rng.normal(0, 2.4), rng.uniform(.55, 1))
    dash = warp(dash, fbm(N, 30, 3, 40) * 4, fbm(N, 26, 3, 41) * 4); dash = gb(dash, .7); c = lerp(c, A([.125, .092, .072]), np.clip(dash * 1.05, 0, 1)); h = h + gb(dash, 1.2) * .7 * MM - dash * .25 * MM
    rough = ss(-.15, .75, fbm(N, (34, 22), 5, 42, .6, ridged=True)); blk = np.full((N, N), -9., F4); Y, X = np.mgrid[0:N, 0:N].astype(F4)
    wx, wy = fbm(N, (9, 12), 5, 46, .6) * 95, fbm(N, (9, 16), 5, 47, .6) * 60; whi = np.zeros((N, N), F4)
    for k in range(13):   # сліди відмерлих гілок: рваний ромб із «вусами» вбік-униз
        big = k < 5; x, y, a, b = rng.uniform(0, N), rng.uniform(0, N), rng.uniform(110, 230) if big else rng.uniform(40, 110), rng.uniform(55, 130) if big else rng.uniform(14, 48); dx = (X + wx - x + N / 2) % N - N / 2; dy = (Y + wy - y + N / 2) % N - N / 2; arch = dy - np.abs(dx) * rng.uniform(.10, .40); q = 1 - (np.abs(dx) / a) ** .9 - (np.abs(arch) / b) ** 1.2; blk = np.maximum(blk, q); whi = np.maximum(whi, np.exp(-(arch / 5.) ** 2) * ss(a * 2.6, a * .5, np.abs(dx)) * .8)
    m = ss(-.05, .28, blk + .42 * fbm(N, (18, 13), 6, 43, .62) - .08); m = np.maximum(m, whi * ss(-.1, .4, fbm(N, (30, 60), 3, 48))); c = lerp(c, lerp(A([.036, .032, .030]), A([.150, .135, .120]), rough ** 1.6), m); h = h + m * (rough * 5.5 - 1.0) * MM; hz = ss(.05, .6, blk + .5 * fbm(N, (5, 30), 4, 44) + .35); c = c * (1 - .20 * hz * (1 - m))[..., None]
    al = ss(.25, .85, fbm(N, (5, 4), 5, 45)); c = lerp(c, A([.33, .345, .25]), al * .28 * (1 - m)); save(out, 'birch', c * (.45 + .55 * occ(h, k=.8))[..., None], h)

def oak(out):    # дуб: довгі поздовжні гребені сходяться й розходяться, між ними глибокі борозни, упоперек — злами, зверху сірий лишайник
    A = np.array; wx, wy = fbm(N, (5, 3), 6, 51, .56) * 46, fbm(N, (4, 3), 5, 52) * 60; W = lambda a: warp(a, wx, wy); n1, n2 = W(fbm(N, (12, 3), 4, 53, .44)), W(fbm(N, (24, 6), 4, 54, .46)); va = .5 + .5 * fbm(N, (5, 4), 4, 55); e1 = np.abs(n1) + .035 * fbm(N, (46, 16), 6, 56, .62); e2 = np.abs(n2) + .05 * fbm(N, (60, 22), 6, 57, .62)
    f1, f2 = ss(.012, .17 + .13 * va, e1), lerp(1., ss(.005, .13, e2), ss(-.45, .15, fbm(N, (6, 4), 4, 58))); rid = f1 * (.45 + .55 * f2); b1, b2, _ = voro(N, (11, 15), 7); w2 = fbm(N, (18, 14), 5, 59, .6) * 20; i2 = voro_id(11, 15, 7, wx + w2, wy + w2); d2 = warp(b2 - b1, wx + w2, wy + w2); cr = lerp(1., ss(.0, .15, d2 + .05 * fbm(N, (60, 60), 4, 60)), ss(-.30, .30, fbm(N, (7, 7), 4, 61)))
    fib = fbm(N, (110, 11), 5, 62, .62); fi2 = fbm(N, (240, 36), 4, 65, .6); h1, r1, q1 = lay(0., (24, 7), 2.4, 1.2 * MM, 63, 6, .5, rnd(i2, 3) * 1.2 + rid * .8); h = 15 * MM * rid ** .75 + 3.4 * MM * cr * rid + (rnd(i2, 2) - .5) * 3.4 * MM * rid + h1 * (.35 + .65 * rid) + fib * 1.3 * MM * (.55 + .45 * rid) + fi2 * .55 * MM + fbm(N, (300, 200), 2, 64) * .18 * MM
    top = rid * (.6 + .4 * cr); g = np.clip(.45 * r1 + .40 * rnd(i2, 4) + .18 * va, 0, 1); c = lerp(A([.118, .100, .083]), A([.186, .168, .146]), ss(.12, .88, g)); c = lerp(c, A([.142, .108, .080]), ss(.45, 1., rnd(i2, 7)) * .55); bot = lerp(A([.040, .030, .024]), A([.090, .068, .052]), np.clip(.5 + .7 * fib, 0, 1)); c = lerp(bot, c, ss(.12, .78, top)); c = c * (1 + .24 * fib + .16 * fi2)[..., None]; c = c * (1 - .30 * np.exp(-(1 - q1) * 14) * top)[..., None]
    li = ss(.10, .40, fbm(N, 13, 7, 66, .62)) * ss(.50, .90, top); c = lerp(c, A([.235, .250, .200]), li * .55); mo = ss(.28, .62, fbm(N, 7, 7, 67, .6)) * (1 - .5 * top); c = lerp(c, A([.080, .094, .036]), mo * .45); save(out, 'oak', c * (.44 + .56 * occ(h, k=.8))[..., None], h)

def cut(out):    # торець колоди: річні кільця, серцевина, тріщини від сонця, сліди пилки; краї — кора
    A = np.array; Y, X = np.mgrid[0:N, 0:N].astype(F4); x, y = (X + .5) / N * 2 - 1, (Y + .5) / N * 2 - 1; x0, y0 = x + .05, y - .03; th = np.arctan2(y0, x0); r = np.sqrt(x0 * x0 + y0 * y0) * (1 + .035 * np.sin(th * 2 + 1) + .02 * np.sin(th * 5) + .010 * np.sin(th * 9 + 2)) + .006 * fbm(N, 7, 4, 71)
    q = r * 26 + 1.2 * np.sin(r * 9); fr = q - np.floor(q); ring = fr ** 2.2; heart = ss(.62, .40, r + .03 * fbm(N, 9, 4, 72)); c = lerp(A([.46, .35, .225]), A([.35, .235, .135]), heart * .7); c = c * (1 - .30 * ring)[..., None]; saw = fbm(N, (4, 240), 3, 73); c = c * (1 + .06 * saw + .05 * fbm(N, (260, 260), 2, 74))[..., None]; h = -ring * .5 * MM + saw * .3 * MM
    rng = np.random.default_rng(3); k = np.zeros((N, N), F4)
    for i in range(15): a = rng.uniform(-np.pi, np.pi); w = rng.uniform(.008, .022); l0 = rng.uniform(.02, .45); d = np.abs((th - a + np.pi + .10 * fbm(N, 5, 4, 80 + i)) % (2 * np.pi) - np.pi) * r; k = np.maximum(k, ss(w * 1.2, 0., d / np.clip((r - l0) * 1.6, .02, 1)) * ss(l0, l0 + .10, r))
    c = lerp(c, A([.055, .038, .026]), k * .9); h = h - k * 4 * MM; gr = ss(-.2, .7, fbm(N, 5, 5, 75)); c = lerp(c, A([.27, .25, .215]), .55 * gr); b = ss(.90, .93, r); c = lerp(c, A([.085, .062, .045]) * (1 + .5 * fbm(N, 40, 4, 76))[..., None], b); save(out, 'cut', c, h + b * 2 * MM)

def rock(out):   # валун: зернистий граніт-гнейс, злами, лишайники плямами
    A = np.array; h = fbm(N, 4, 7, 81, .52) * 9 * MM + np.minimum(fbm(N, 7, 6, 82, .5, ridged=True), .55) * 5 * MM; a1, a2, i = voro(N, 5, 9); wx, wy = fbm(N, 5, 5, 83) * 90, fbm(N, 5, 5, 84) * 90; d = warp(a2 - a1, wx, wy); id5 = voro_id(5, 5, 9, wx, wy); cr = ss(.030, .0, d + .03 * fbm(N, 40, 3, 85)) * ss(.42, .70, fbm(N, 3, 3, 86)); h = h + (rnd(id5, 1) - .5) * 9 * MM - cr * 6 * MM; pit = ss(.25, .75, fbm(N, 60, 4, 87)); h = h - pit * 1.1 * MM + fbm(N, 200, 3, 88) * .5 * MM
    c = lerp(A([.225, .215, .200]), A([.325, .300, .265]), ss(-.6, .6, fbm(N, 6, 6, 89))); c = lerp(c, A([.270, .215, .170]), ss(.10, .8, fbm(N, (3, 9), 5, 90)) * .55); g1, _, gi = voro(N, 230, 91); c = c * (.80 + .42 * gi)[..., None]; c = lerp(c, A([.060, .056, .054]), (gi > .86) * .65); c = lerp(c, A([.46, .43, .39]), (gi < .10) * .55); c = lerp(c, A([.07, .06, .05]), cr * .85)
    for f, s, col, t, am in ((9, 92, [.375, .390, .325], .52, .70), (15, 93, [.300, .330, .225], .60, .65), (26, 96, [.400, .405, .350], .66, .6), (19, 94, [.330, .245, .100], .90, .6), (7, 95, [.115, .108, .098], .50, .55)):   # лишайники: круглі плями з рваним краєм, поля ледь підняті
        q1, _, qi = voro(N, f, s); rr = q1 + .34 * fbm(N, f * 3, 5, s + 40, .62) + .25 * qi - .1; m = ss(.42, .34, rr) * (qi > t) * ss(-.20, .25, fbm(N, 4, 4, s + 60)); rim = np.exp(-((rr - .33) / .06) ** 2) * m; c = lerp(c, A(col) * (1 + .22 * fbm(N, 160, 3, s + 80))[..., None], m * am); c = c * (1 + .14 * rim)[..., None]; h = h + m * .5 * MM + rim * .4 * MM
    save(out, 'rock', c * (.42 + .58 * occ(h, k=.75))[..., None], h)
def moss(out):   # мохова подушка: горбики, на них безліч дрібних верхівок
    A = np.array; w = fbm(N, 9, 4, 101) * 26; a, b, i = voro(N, 26, 102); u = np.clip(1 - warp(a, w, -w) / .72, 0, 1); q, _, qi = voro(N, 150, 103); t = np.clip(1 - warp(q, w * .3, w * .3) / .75, 0, 1); q2, _, q2i = voro(N, 330, 104); t2 = np.clip(1 - q2 / .8, 0, 1); h = u ** .7 * 13 * MM + fbm(N, 6, 5, 105) * 9 * MM + t * 3.0 * MM + t2 * 1.2 * MM
    f = np.clip(.45 * t + .40 * t2 + .30 * u - .12 + .16 * (qi - .5), 0, 1); c = lerp(A([.034, .040, .014]), A([.115, .132, .040]), ss(.05, .75, f)); c = lerp(c, A([.205, .210, .070]), ss(.68, 1.05, f) * .75); c = lerp(c, A([.155, .125, .055]), ss(.10, .70, fbm(N, 6, 5, 106)) * .55); c = c * (.85 + .3 * q2i)[..., None]; save(out, 'moss', c * (.45 + .55 * occ(h, k=.8))[..., None], h)
LAYERS = [('pine', .95, .3, .88), ('birch', .82, .3, .94), ('oak', .95, .3, .90), ('moss', 1., .0, 1.), ('cut', .90, .3, 1.), ('straw', .62, .0, 1.), ('rock', .92, .3, 1.)]          # назва, шорсткість, різкість після зменшення, яскравість; перші три — номери LAYER.bark_* у trees.js, cut 4 і straw 5 теж
def pack(src, src2, out, big=768, q=18, qh=26, lit=384, ql=16):
    import io; from PIL import Image
    def down(a, n, k): a = cv2.resize(np.asarray(a, F4), (n, n), interpolation=cv2.INTER_AREA); return a + k * (a - gb(a, .9))
    u8 = lambda a: np.clip(a * 255 + .5, 0, 255).astype('u1'); F = {k: [] for k in ('bark', 'bark_h', 'bark-lite', 'bark-lite_h')}; rows = []
    for nm, rough, k, gain in LAYERS:
        f = (src2 if nm == 'straw' else src) + '/' + nm; j = json.load(open(f + '.json')); c = S.lin(S.read(f + '_color.png')).astype(F4) * gain; h = S.read(f + '_height.png').astype(F4); d = j.get('depth') or j['height_max'] - j['height_min']; lo, hi = np.percentile(h, .1), np.percentile(h, 99.9); h = np.clip((h - lo) / (hi - lo), 0, 1)
        rows.append(dict(name=nm, size=j['size'], depth=round(float(d * (hi - lo)), 5), rough=rough, mean=[round(float(v), 4) for v in c.mean((0, 1))]))
        for key, a, n in (('bark', c, big), ('bark-lite', c, lit)): F[key].append(u8(S.srgb(np.clip(down(a, n, k), 0, 1))))
        for key, n in (('bark_h', big // 2), ('bark-lite_h', lit // 2)): F[key].append(u8(down(h, n, .3)))
    for key, L in F.items():
        b = io.BytesIO(); a = np.concatenate(L); Image.fromarray(a, 'RGB' if a.ndim == 3 else 'L').save(b, 'WEBP', quality=qh if key.endswith('_h') else ql if 'lite' in key else q, method=6); p = f'{out}/{key}.webp'; open(p + '.tmp', 'wb').write(b.getvalue()); os.replace(p + '.tmp', p); print(key, a.shape, '%.0f KB' % (len(b.getvalue()) / 1024))
    p = out + '/layers.json'; J = json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {}; J['bark'] = J['bark-lite'] = rows; json.dump(J, open(p + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':')); os.replace(p + '.tmp', p)
if __name__ == '__main__' and sys.argv[1] == 'pack': pack(sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'br3', 'tex'))
elif __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True); F = dict(pine=pine, birch=birch, oak=oak, cut=cut, rock=rock, moss=moss)
    for k in sys.argv[2:] or list(F): F[k](out)
