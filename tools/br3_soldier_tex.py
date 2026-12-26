# br3_soldier_tex.py — фарбує бійця br3 із запечених карт і пише текстури гри.
#   python tools/br3_soldier_tex.py            читає <чернетка>/art/soldier/work/{maps,lon}.npz, пише <чернетка>/art/soldier/tex/{colour,slope,rough}.png (2048) та
#   public/br3/tex/soldier.webp, soldier_n.webp (1024) і soldier-lite.webp, soldier_n-lite.webp (512)
# colour — у скільки разів тексель яскравіший за колір палітри своєї деталі (половина лінійної шкали = 1), тож чотири костюми змінюють лише палітру й візерунок у шейдері.
# slope  — нахил поверхні (x/z, y/z; вісь v донизу), B — затінення. Осі карт: рядок 0 згори, v_гри = 1 − v_Blender.
import sys, os, json
import numpy as np, cv2
S = os.environ.get('BR3_SOLDIER', 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art/soldier'); W = S + '/work'; T = S + '/tex'; ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); GAME = ROOT + '/public/br3/tex'; os.makedirs(T, exist_ok=True)
M = ['jacket', 'trousers', 'vest', 'pouch', 'web', 'helm', 'bag', 'scarf', 'knit', 'glove', 'boot', 'rubber', 'lace', 'pad', 'foam', 'poly', 'metal', 'mag', 'shell', 'lens', 'velcro', 'skin']; I = {n: i for i, n in enumerate(M)}
# деталь → рядок палітри рендера: 0 балаклава 1 куртка 2 штани 3 рукавиці 4 черевики 5 чохол шолома 6 бронежилет 7 рюкзак 8 скло 9 ремені й підсумки 10 гума 11 шкіра
SLOT = dict(jacket=1, trousers=2, vest=6, pouch=9, web=9, helm=5, bag=7, scarf=0, knit=0, glove=3, boot=4, rubber=10, lace=4, pad=10, foam=10, poly=10, metal=10, mag=10, shell=10, lens=8, velcro=6, skin=11)
SLOTP = dict(h1=5, scarf=7, mask=7)          # винятки за назвою деталі
PAL = np.array(json.loads(open(ROOT + '/public/br3/render/outfits.js', encoding='utf-8').read().split('/*PAL-JSON*/')[1]), np.float32); PAL0 = PAL[0]
sst = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); mix = lambda a, b, t: a + (b - a) * t
def noise(P, sc, seed=0, oc=3):
    """гладкий 3D-шум −1…1 у точках сітки кадру"""
    rng = np.random.RandomState(1000 + seed); tb = (rng.rand(4096) * 2 - 1).astype(np.float32); Q = P * np.asarray(sc, np.float32); R = 0; amp = 1; tot = 0
    for o in range(oc):
        i = np.floor(Q).astype(np.int64); f = (Q - i).astype(np.float32); f = f * f * f * (f * (f * 6 - 15) + 10); r = 0
        for a in (0, 1):
            for b in (0, 1):
                for c in (0, 1): h = ((i[..., 0] + a) * 73856093 ^ (i[..., 1] + b) * 19349663 ^ (i[..., 2] + c) * 83492791 ^ (o * 7919 + seed * 104729)) & 4095; r = r + tb[h] * (f[..., 0] if a else 1 - f[..., 0]) * (f[..., 1] if b else 1 - f[..., 1]) * (f[..., 2] if c else 1 - f[..., 2])
        R = R + r * amp; tot += amp; amp *= .5; Q = Q * 2.03 + 17.3
    return R / tot * 1.6
def fill(A, m):
    """порожнє між мапами: м'яке продовження країв (піраміда) — гарно тисне й не дає темних швів на далеких рівнях"""
    A = A.astype(np.float32); m = m.astype(np.float32); st = []; a = A * m[..., None]; w = m
    while min(w.shape) > 1:
        st.append((a, w)); a = cv2.resize(a, (w.shape[1] // 2, w.shape[0] // 2), interpolation=cv2.INTER_AREA); a = a if a.ndim == 3 else a[..., None]; w = cv2.resize(w, (w.shape[1] // 2, w.shape[0] // 2), interpolation=cv2.INTER_AREA)
    r = a / np.maximum(w, 1e-6)[..., None]
    for a, w in st[::-1]: u = cv2.resize(r, (w.shape[1], w.shape[0]), interpolation=cv2.INTER_LINEAR); u = u if u.ndim == 3 else u[..., None]; k = np.clip(w, 0, 1)[..., None]; r = np.where(k > 0, a / np.maximum(w, 1e-6)[..., None], u); r = r * k + u * (1 - k)
    return r
def parts_map(L, N):
    """номер деталі для кожного текселя"""
    im = np.full((N, N), -1, np.int32)
    for k, p in enumerate(L):
        if p['share']: continue
        t = p['U'].astype(np.float64).copy(); t[..., 1] = 1 - t[..., 1]
        for q in np.round(t * N * 16).astype(np.int32): cv2.fillConvexPoly(im, q, k, lineType=8, shift=4)
    return im
def paint():
    d = np.load(W + '/maps.npz'); L = list(np.load(W + '/lon.npz', allow_pickle=True)['parts']); N = d['cov'].shape[0]; cov = d['cov']; mid = d['mid'].astype(int); aux = d['aux'].astype(np.float32); P = d['pos'].astype(np.float32); wn = d['wn'].astype(np.float32) * 2 - 1; n = d['nrm'].astype(np.float32) * 2 - 1; pm = parts_map(L, N); names = [p['name'] for p in L]
    ao, ed, fo = aux[..., 0], (aux[..., 1] - .5) * 2, (aux[..., 2] - .5) * 2; X, Y, Z = P[..., 0], P[..., 1], P[..., 2]; ao = np.where(np.isin(mid, [I['pouch'], I['web']]), np.maximum(ao, .42), ao); up = wn[..., 2]; C = np.zeros((N, N, 3), np.float32); R = np.full((N, N), .9, np.float32); is_ = lambda *a: np.isin(mid, [I[k] for k in a]); isp = lambda *a: np.isin(pm, [i for i, k in enumerate(names) if any(k.startswith(z) for z in a)])
    # основні кольори (лінійні), костюм 0
    col = dict(jacket=tuple(PAL0[1]), trousers=tuple(PAL0[2]), vest=tuple(PAL0[6]), pouch=tuple(PAL0[9]), web=tuple(PAL0[9] * 1.04), helm=tuple(PAL0[5]), bag=tuple(PAL0[7]), scarf=tuple(PAL0[7] * 1.18), knit=tuple(PAL0[0] * .92), glove=tuple(PAL0[3]), boot=tuple(PAL0[4]), rubber=(.034, .032, .030), lace=tuple(PAL0[4] * .55), pad=(.052, .050, .046), foam=(.060, .058, .050), poly=(.045, .044, .042), metal=(.12, .115, .105), mag=(.048, .047, .046), shell=(.062, .060, .054), lens=tuple(PAL0[8]), velcro=tuple(PAL0[6] * .92), skin=(.40, .25, .18))
    ro = dict(helm=.88, rubber=.72, pad=.55, foam=.9, poly=.55, metal=.38, mag=.48, shell=.55, lens=.08, boot=.74, glove=.80, skin=.5)
    for k, c in col.items(): m = mid == I[k]; C[m] = c; R[m] = ro.get(k, .93)
    m = isp('h1') & is_('shell'); C[m] = (.190, .180, .110); R[m] = .62          # легкий шолом: пофарбований пластик
    C[~cov] = 0; cloth = is_('jacket', 'trousers', 'vest', 'pouch', 'web', 'helm', 'bag', 'scarf', 'knit', 'velcro'); hard = is_('pad', 'poly', 'metal', 'mag', 'shell', 'rubber')
    n1, n2, n3, n4 = noise(P, 5.5, 1), noise(P, 17, 2), noise(P, 55, 3, 2), noise(P, 160, 4, 2); K = np.ones((N, N), np.float32)
    # тканина: вигоріло на плечах і складках, потемніло в заглибинах, нерівномірне прання
    k = 1 + .10 * n1 + .07 * n2 + .045 * n3 + .04 * n4 + .16 * sst(.35, .95, up) * is_('jacket', 'helm', 'bag', 'pouch', 'vest', 'web') + .30 * np.clip(fo, 0, .8) - .34 * np.clip(-fo, 0, .9) + .16 * np.clip(ed, 0, 1) - .26 * np.clip(-ed, 0, 1); K = np.where(cloth, k, K); K = np.where(is_('scarf'), 1 + (K - 1) * .55, K)
    K = np.where(is_('glove', 'boot', 'skin'), 1 + .12 * n2 + .07 * n3 + .05 * n4 + .30 * np.clip(fo, 0, .8) - .30 * np.clip(-fo, 0, .9) + .26 * np.clip(ed, 0, 1) - .30 * np.clip(-ed, 0, 1), K)
    K = np.where(hard, 1 + .10 * n2 + .08 * n3 + .22 * np.clip(fo, 0, 1) - .25 * np.clip(-fo, 0, 1), K); C *= np.clip(K, .55, 2)[..., None]
    fade = np.clip(.5 * sst(.2, .95, up) + .5 * np.clip(fo, 0, 1) + .25 * n1, 0, 1) * cloth * .30; g = C.mean(-1, keepdims=True); C = mix(C, g * np.array([1.12, 1.03, .86], np.float32) * 1.10, fade[..., None])
    # протерте: краї твердого світліші, тканина на ліктях, колінах, краях клапанів
    w = sst(.10, .55, ed + .28 * n3 + .22 * n2) * hard; C = mix(C, C * 1.0 + np.array([.10, .092, .080], np.float32), (w * .75)[..., None]); R = mix(R, .42, w * .5)
    w = sst(.12, .6, ed + .30 * n2 + .15 * n4) * is_('vest', 'pouch', 'web', 'helm', 'bag', 'boot', 'glove', 'velcro'); C = mix(C, C * 1.35 + .012, (w * .55)[..., None])
    b_ = is_('boot'); cr = np.abs(noise(P * np.array([1, 1, 2.2], np.float32), 34, 14, 3)); C = np.where(b_[..., None], C * (1 - .34 * sst(.16, .02, cr) * sst(.30, .08, Z))[..., None], C); w = sst(.12, .19, Y) * sst(.10, .03, Z) * (.6 + .5 * n2) * b_; C = mix(C, C * 1.35 + .010, np.clip(w, 0, 1)[..., None])
    rl = isp('h1', 'h2', 'h3') & is_('poly'); m_ = C[rl].mean(0) if rl.any() else 0; C[rl] = m_ + (C[rl] - m_) * .30
    # картатий шарф
    s = isp('scarf')
    if s.any(): u = np.indices((N, N)).astype(np.float32); a, b = u[1] / N * 1024, u[0] / N * 1024; q = np.maximum((np.abs((a / 7.2) % 1 - .5) < .17), (np.abs((b / 7.2) % 1 - .5) < .17)).astype(np.float32); b2 = (np.abs((a / 43) % 1 - .5) < .14).astype(np.float32); q = cv2.GaussianBlur(np.clip(q * .75 + b2 * .5, 0, 1), (0, 0), .8); C = np.where((s & is_('scarf'))[..., None], C * (1.08 - .40 * q[..., None]), C)
    k = isp('head') & is_('knit'); C[k] *= (1 + .07 * np.sin(np.arctan2(X[k], Y[k] - .0) * 150))[:, None]
    # наколінники з пластиковою чашкою, шви й липучки темніші — уже з кривини. Плями поту: пахви, спина, комір
    sw = np.exp(-((np.abs(X) - .185) / .05) ** 2 - ((Z - 1.33) / .075) ** 2) + .8 * np.exp(-(X / .09) ** 2 - ((Z - 1.25) / .16) ** 2) * (Y < 0) + .5 * sst(1.44, 1.52, Z) * (Z < 1.6); C = np.where(is_('jacket')[..., None], C * (1 - .24 * np.clip(sw * (1 + .8 * n1), 0, 1))[..., None], C)
    # бруд: темне в щілинах, пил на черевиках, колінах, ліктях, сидінні, знизу штанин; ляпки
    gr = np.clip((1 - ao) * 1.1 - .15 + .25 * n2, 0, 1) * cov; C = mix(C, C * np.array([.62, .56, .48], np.float32), (gr * .34)[..., None])
    kn = np.exp(-(((np.abs(X) - .13) / .085) ** 2 + ((Z - .505) / .085) ** 2)) * (Y > .0); el = np.exp(-(np.linalg.norm(P - np.array([.36, .02, 1.22], np.float32), axis=-1) / .075) ** 2) + np.exp(-(np.linalg.norm(P - np.array([-.36, .02, 1.22], np.float32), axis=-1) / .075) ** 2); st = np.exp(-(((np.abs(X) - .08) / .07) ** 2 + ((Z - .87) / .08) ** 2)) * (Y < -.03)
    du = 1.05 * sst(.17, .015, Z) + .55 * sst(.52, .10, Z) * (.6 + .8 * n1) + .62 * kn + .50 * np.clip(el, 0, 1) + .42 * st + .10; du = du * (1 + .55 * n2 + .45 * n3) * (.75 + .5 * sst(-.3, .7, up)) * (1.05 - .75 * np.clip(fo, 0, 1)) * (.35 + .65 * sst(.05, .5, ao)); du = np.clip(du, 0, 1) * cov * ~is_('lens'); sp = sst(.42, .56, noise(P, 70, 9, 2) + .55 * sst(.45, .05, Z) - .15) * sst(.75, .15, Z); du = np.clip(du + sp * .45, 0, .88) * np.where(is_('boot', 'lace'), .55 + .35 * sst(.075, .02, Z), 1); dc = np.array([.200, .160, .110], np.float32) * (1 + .12 * n3[..., None]); C = mix(C, dc, (du * .74)[..., None]); R = mix(R, .97, du)
    C = np.clip(C, .006, .62)
    # → множник до палітри деталі
    sl = np.array([SLOTP.get(p['name'], SLOT[p['mat']]) for p in L]); q = np.where(pm >= 0, pm, 0); base = PAL0[sl[q]]; fac = C / base * .5; own = (hard & (sl[q] != 10)) | is_('velcro', 'lens'); lum = (C @ np.array([.25, .60, .15], np.float32)) / (base @ np.array([.25, .60, .15], np.float32)) * .5; fac = np.clip(np.where(own[..., None], fac * .12 + lum[..., None] * .88, fac), 0, 1)          # чужа речовина в гнізді тканини: лише яскравість, інакше рейка на сірому шоломі бузкова
    ok = cov & (pm >= 0); z = np.maximum(n[..., 2], .25); sx, sy = n[..., 0] / z, -n[..., 1] / z; tx = 1.24e-3 * 2048 / N; ax = np.abs(X); sd = np.where(X > 0, 0, 3.7).astype(np.float32); Pw = P + np.stack([sd, sd * 0, sd * .6], -1)
    # складки, яких бракує симуляції: перед стегна (косо від паху назовні) і гармошка над ремінцем наколінника
    wp = .020 * noise(Pw, 7, 21, 2); c1 = (Z * .74 + ax * .67 + Y * .18 + wp) / .046; h = (np.abs((c1 % 1) - .5) * 2) ** 1.6 * sst(-.35, .45, noise(Pw * np.array([1, 1, 1.0], np.float32), 9, 22, 2)) * sst(.60, .67, Z) * sst(.93, .84, Z) * sst(-.03, .05, Y) * .0086
    c2 = (Z + .35 * wp + .004 * noise(Pw, 22, 23, 2)) / .025; h = h + (np.abs((c2 % 1) - .5) * 2) ** 1.4 * np.exp(-((Z - .600) / .034) ** 2) * .0046 * (.6 + .5 * noise(Pw, 12, 24, 2)); m = is_('trousers') & ok; h = cv2.GaussianBlur(np.where(m, h, 0).astype(np.float32), (0, 0), 2.2) / np.maximum(cv2.GaussianBlur(m.astype(np.float32), (0, 0), 2.2), .3); gy, gx = np.gradient(h); e = cv2.erode(m.astype(np.uint8), np.ones((5, 5))) > 0; sx = sx - np.where(e, gx / tx, 0); sy = sy - np.where(e, gy / tx, 0); fac = np.where(e[..., None], fac * (1 + 34 * (h - cv2.GaussianBlur(h, (0, 0), 14)))[..., None], fac)
    nr = (isp('h1', 'h2', 'h3') & is_('poly')); sx, sy = np.where(is_('scarf') & isp('scarf'), sx * .72, sx), np.where(is_('scarf') & isp('scarf'), sy * .72, sy); sx, sy = np.where(nr, sx * .45, sx), np.where(nr, sy * .45, sy); sl_ = np.stack([sx, sy], -1); q = np.maximum(np.abs(sl_).max(-1), 1e-6); sl_ = sl_ * (np.minimum(q, .55 + .43 * np.tanh(np.maximum(q - .55, 0) / .43)) / q)[..., None]; A = np.clip(ao * 1.12 + .03, 0, 1); A = .26 + .74 * A; A = np.where(nr, .55 + .3 * A, A); A = np.where(is_('lens'), .10 + .42 * sst(1.668, 1.714, Z), A)          # окуляри: унизу відбивають темну землю, вгорі — небо
    fac = fill(fac, ok); nm = fill(np.concatenate([sl_ * .5 + .5, A[..., None]], -1), ok); rg = fill(R[..., None], ok); np.savez(T + '/paint.npz', fac=fac.astype(np.float16), nm=nm.astype(np.float16), rough=rg.astype(np.float16), pm=pm.astype(np.int16)); return fac, nm, rg
srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-8), 1 / 2.4) - .055)
def out(fac, nm, rg):
    from PIL import Image
    def im(a, N): a = cv2.resize(a.astype(np.float32), (N, N), interpolation=cv2.INTER_AREA) if a.shape[0] != N else a.astype(np.float32); return a
    r = {}
    for suf, N, qc, qn in (('', 1024, 80, 84), ('-lite', 512, 74, 78)):
        c = srgb(im(fac, N)); m = im(nm, N); sh = m + (m - cv2.GaussianBlur(m, (0, 0), .8)) * .35 if N == 1024 else m; f1, f2 = GAME + '/soldier%s.webp' % suf, GAME + '/soldier_n%s.webp' % suf
        Image.fromarray(np.uint8(np.clip(c, 0, 1) * 255 + .5)).save(f1, 'WEBP', quality=qc, method=6); Image.fromarray(np.uint8(np.clip(sh, 0, 1) * 255 + .5)).save(f2, 'WEBP', quality=qn, method=6); r[suf or 'pc'] = (os.path.getsize(f1) // 1024, os.path.getsize(f2) // 1024)
    cv2.imwrite(T + '/colour.png', np.uint8(np.clip(srgb(fac), 0, 1) * 255 + .5)[..., ::-1]); cv2.imwrite(T + '/slope.png', np.uint8(np.clip(nm, 0, 1) * 255 + .5)[..., ::-1]); cv2.imwrite(T + '/rough.png', np.uint8(np.clip(rg, 0, 1) * 255 + .5)); print('КБ (колір, нахил):', r)
def camo(c, o, slot, fit, seed=0., fw=.03):
    """те саме, що OUTFIT_GLSL в outfits.js (для знімків у Blender)"""
    fr = lambda x: x - np.floor(x); st = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
    def h12(x, y): q = [fr(x * .1031), fr(y * .1031), fr(x * .1031)]; d = q[0] * (q[1] + 33.33) + q[1] * (q[2] + 33.33) + q[2] * (q[0] + 33.33); q = [v + d for v in q]; return fr((q[0] + q[1]) * q[2])
    def vn(x, y): i, j = np.floor(x), np.floor(y); f, g = x - i, y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); a = h12(i, j) * (1 - f) + h12(i + 1, j) * f; b = h12(i, j + 1) * (1 - f) + h12(i + 1, j + 1) * f; return a * (1 - g) + b * g
    if fit == 2: return c
    x, y = o[..., 0] + o[..., 2] * .8 + seed * 3.17, o[..., 1] + seed * 5.31; cl = np.isin(slot, [1, 2, 5]); w = fw; L3 = lambda a, b, t: a + (b - a) * t[..., None]
    if fit == 0: a = vn(x * 17, y * 21) + .45 * vn(x * 41, y * 47); return np.where(np.isin(slot, [5, 7])[..., None], c * (1 - .38 * st(w, -w, np.abs(a - .74) - .13))[..., None], c)
    if fit == 1:
        a = vn(x * 8.5, y * 12) + .4 * vn(x * 23, y * 31); b = vn(x * 9.5 + 31.7, y * 13 + 31.7) + .4 * vn(x * 26 + 11.3, y * 33 + 11.3); d = vn(x * 38 + 7.1, y * 46 + 7.1); k = L3(c, c * np.array([.53, .60, .58]), st(.8 - w, .8 + w, a)); k = L3(k, k * np.array([.50, .43, .40]), st(.9 - w, .9 + w, b)); k = L3(k, np.array([.36, .31, .22]), .7 * st(.8 - w, .8 + 2 * w, d) * (a < .8)); return np.where(cl[..., None], k, c)
    q, r = x * .82 + y * .57, y * .82 - x * .57; a = vn(q * 7, r * 27) + .3 * vn(q * 19, r * 60); b = vn(r * 8 + 17, q * 25 + 17); k = L3(c, c * .5, st(.68 - w, .68 + w, a)); k = L3(k, k * .72 + .012, st(.62 - w, .62 + w, b)); return np.where(np.isin(slot, [1, 5])[..., None], k, c)
def preview(fac):
    """готові кольори чотирьох костюмів і дотична нормаль — лише для знімків"""
    d = np.load(W + '/maps.npz'); L = list(np.load(W + '/lon.npz', allow_pickle=True)['parts']); pm = np.load(T + '/paint.npz')['pm'].astype(int); P = d['pos'].astype(np.float32); o = np.stack([-P[..., 0], P[..., 2], P[..., 1]], -1); sl = np.array([SLOTP.get(p['name'], SLOT[p['mat']]) for p in L])[np.where(pm >= 0, pm, 0)]; ok = d['cov'] & (pm >= 0)
    for f in range(4): c = camo(PAL[f][sl], o, sl, f); c = fill((c * fac * 2).astype(np.float32), ok); cv2.imwrite(T + '/outfit%d.png' % f, np.uint8(np.clip(srgb(np.clip(c, 0, 1)), 0, 1) * 255 + .5)[..., ::-1])
    nm = np.load(T + '/paint.npz')['nm'].astype(np.float32) * 2 - 1; q = np.stack([nm[..., 0], -nm[..., 1], np.ones_like(nm[..., 0])], -1); n = q / np.linalg.norm(q, axis=-1, keepdims=True) * .5 + .5; cv2.imwrite(T + '/nrm.png', np.uint8(np.clip(n, 0, 1) * 255 + .5)[..., ::-1])
if __name__ == '__main__':
    r = paint(); out(*r)
    if '--preview' in sys.argv: preview(r[0])
