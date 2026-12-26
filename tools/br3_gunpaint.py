# br3_gunpaint.py — фарбує запечену зброю br3: матеріали, потертості, пил, мастило, подряпини, мікрорельєф.
# Запуск: python tools/br3_gunpaint.py <модель> [розмір=2048] [шкіра=]     (після blender/br3_guns.py <модель> geo і bake)
# Вхід: <модель>_<частина>.npz, _normal/_mask/_ao.npy. Вихід: <модель>_col[шкіра]_N.png, _nrm_N.png, _orm_N.png (R — затінення, G — шорсткість, B — метал) для N і N/2.
import sys, os, glob, time, math
import numpy as np
try: sys.stdout.reconfigure(encoding='utf-8')
except Exception: pass
from PIL import Image, ImageDraw, ImageFilter
WORK = os.environ.get('BR3_GUNS') or 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art/rifle'
MATS = ['alu', 'alu2', 'alu3', 'steel', 'steel2', 'bolt', 'pin', 'poly', 'polyg', 'polym', 'rub', 'brass', 'copper', 'inner', 'glass', 'paint', 'cloth', 'tape', 'red', 'lens', 'wood', 'hull', 'olive', 'web', 'gauze', 'print']
f4 = np.float32
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t

# ---------- шум у просторі (мм): без швів на розгортці ----------
from concurrent.futures import ThreadPoolExecutor
_ex = ThreadPoolExecutor(12); _V = None
def _vol():   # куб 128^3 з періодичним шумом Перліна (32 клітинки, 4 відліки на клітинку); рахується один раз
    global _V
    if _V is None:
        f = WORK + '/noise128.npy'
        if os.path.exists(f): _V = np.load(f)
        else:
            r = np.random.default_rng(7); pm = np.tile(r.permutation(256), 3).astype(np.int32); gr = r.normal(size=(256, 3)).astype(f4); gr /= np.linalg.norm(gr, axis=1)[:, None]; g = np.arange(128) / 4.; P = np.stack(np.meshgrid(g, g, g, indexing='ij'), -1).reshape(-1, 3).astype(f4) + .061; I = np.floor(P).astype(np.int32); F = P - I; U = F * F * F * (F * (F * 6 - 15) + 10); q = np.zeros(len(P), f4)
            for c in range(8): o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1]); J = (I + o) & 31; h = pm[pm[pm[J[:, 0]] + J[:, 1]] + J[:, 2]]; d = F - o; q += np.prod(np.where(o, U, 1 - U), 1) * (gr[h] * d).sum(1)
            _V = (q * 1.7).astype(f4); np.save(f, _V)
    return _V
def noise(P, lam, seed=0):   # приблизно -1..1; lam — розмір плями в мм (число або по осях)
    V = _vol(); k = 4 / np.broadcast_to(np.asarray(lam, f4), (3,)); of = np.array([seed * 17.31, seed * 7.77, seed * 3.19], f4) * 4
    def one(p):
        I = []; F = []
        for a in range(3): x = p[:, a] * k[a] + of[a]; i = np.floor(x); F.append((x - i).astype(f4)); I.append(i.astype(np.int32))
        x0, x1 = (I[0] & 127) << 14, (I[0] + 1 & 127) << 14; y0, y1 = (I[1] & 127) << 7, (I[1] + 1 & 127) << 7; z0, z1 = I[2] & 127, I[2] + 1 & 127; fx, fy, fz = F; ln = lambda a, b, t: a + (b - a) * t; T = lambda i: V.take(i)
        return ln(ln(ln(T(x0 + y0 + z0), T(x0 + y0 + z1), fz), ln(T(x0 + y1 + z0), T(x0 + y1 + z1), fz), fy), ln(ln(T(x1 + y0 + z0), T(x1 + y0 + z1), fz), ln(T(x1 + y1 + z0), T(x1 + y1 + z1), fz), fy), fx)
    if len(P) > 90000: return np.concatenate(list(_ex.map(one, np.array_split(P, len(P) // 60000))))
    return one(P)
def fbm(P, lam, seed=0, n=3, k=.5):
    r = 0; a = 1; s = 0
    for i in range(n): r = r + a * noise(P, np.asarray(lam, f4) / 2 ** i, seed + i * 11); s += a; a *= k
    return r / s
# ---------- розгортка -> простір ----------
class Tex:
    def __init__(s, name, res):
        s.name, s.R = name, res; R = res; t0 = time.time(); fs = sorted(glob.glob('%s/%s_*.npz' % (WORK, name))); s.parts = [os.path.basename(f)[len(name) + 1:-4] for f in fs]
        s.idx = np.full((R, R), -1, np.int32); T = [dict(np.load(f)) for f in fs]
        for t in T: k = t['du'] == 0 if 'du' in t else slice(None); t['tv'], t['uv'], t['no'], t['g'] = t['tv'][k], t['uv'][k], t['no'][k], t['g'][k]
        co = np.concatenate([t['co'][t['tv']] for t in T]); uv = np.concatenate([t['uv'] for t in T]); no = np.concatenate([t['no'] for t in T]); g = np.concatenate([t['g'] for t in T]); pt = np.concatenate([np.full(len(t['tv']), i) for i, t in enumerate(T)])
        U = uv * R - .5; W = np.zeros((R, R, 3), f4)
        for i in range(len(U)):   # растр кожного трикутника із запасом у піктель
            a, b, c = U[i]; x0, y0 = np.floor(U[i].min(0)).astype(int); x1, y1 = np.ceil(U[i].max(0)).astype(int); x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(R - 1, x1), min(R - 1, y1); d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if abs(d) < 1e-9 or x1 < x0 or y1 < y0: continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); w1 = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / d; w2 = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / d; w0 = 1 - w1 - w2
            e = min(.7 * math.sqrt(2) * max(np.linalg.norm(U[i] - np.roll(U[i], 1, 0), axis=1)) / abs(d), .5); m = (w0 > -e) & (w1 > -e) & (w2 > -e); cur = s.idx[y0:y1 + 1, x0:x1 + 1]; inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0); put = m & ((cur < 0) | inside)
            cur[put] = i; W[y0:y1 + 1, x0:x1 + 1][put] = np.stack([w0, w1, w2], -1)[put]
        s.m = s.idx >= 0; I = s.idx[s.m]; w = W[s.m]; w = np.clip(w, -.2, 1.2); w /= w.sum(1)[:, None]
        s.P = np.einsum('ij,ijk->ik', w, co[I]).astype(f4); N = np.einsum('ij,ijk->ik', w, no[I]).astype(f4); s.N0 = N / np.maximum(np.linalg.norm(N, axis=1)[:, None], 1e-6)
        e1, e2 = co[:, 1] - co[:, 0], co[:, 2] - co[:, 0]; u1, u2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; d = u1[:, 0] * u2[:, 1] - u1[:, 1] * u2[:, 0]; d = np.where(np.abs(d) < 1e-14, 1e-14, d)
        dU = (e1 * u2[:, 1:2] - e2 * u1[:, 1:2]) / d[:, None]; dV = (e2 * u1[:, 0:1] - e1 * u2[:, 0:1]) / d[:, None]; s.mm = (np.sqrt(np.linalg.norm(dU, axis=1) * np.linalg.norm(dV, axis=1)) / R)[I].astype(f4)   # мм на піксель
        T_ = dU[I].astype(f4); T_ -= s.N0 * np.sum(T_ * s.N0, 1)[:, None]; T_ /= np.maximum(np.linalg.norm(T_, axis=1)[:, None], 1e-9); B_ = dV[I].astype(f4); B_ -= s.N0 * np.sum(B_ * s.N0, 1)[:, None]; B_ -= T_ * np.sum(B_ * T_, 1)[:, None]; B_ /= np.maximum(np.linalg.norm(B_, axis=1)[:, None], 1e-9); s.T, s.B = T_, B_
        s.g = g[I]; s.part = pt[I]; s.n = len(I); print('растр', res, s.n, 'пікселів', round(time.time() - t0, 1), 'с')
    def load(s, k):   # запечений прохід, пропуски заповнено сусідами
        a = np.load('%s/%s_%s.npy' % (WORK, s.name, k)).astype(f4); R0 = a.shape[0]
        if R0 != s.R:
            q = R0 // s.R; w = (a[..., 3] > 0).astype(f4); b = (a[..., :3] * w[..., None]).reshape(s.R, q, s.R, q, 3).sum((1, 3)); w = w.reshape(s.R, q, s.R, q).sum((1, 3))
            if k == 'mask': b[..., 0] = np.where(a[..., 3] > 0, a[..., 0], 0).reshape(s.R, q, s.R, q).max((1, 3)) * w
            a = np.concatenate([b / np.maximum(w, 1e-6)[..., None], (w > 0)[..., None].astype(f4)], -1)
        return fill(a[..., :3], a[..., 3] > 0, 6)[s.m]
    def img(s, v, bg=0): a = np.full((s.R, s.R) + v.shape[1:], bg, f4); a[s.m] = v; return a
    def blur(s, v, px):   # розмиття в межах островів
        def b(a):
            r = max(1, int(px));
            for ax in (0, 1):
                for _ in range(2): c = np.cumsum(np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in range(2)]), axis=ax, dtype=np.float64); a = ((np.take(c, range(2 * r + 1, c.shape[ax]), ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), ax)) / (2 * r + 1)).astype(f4)
            return a
        return (b(s.img(v)) / np.maximum(b(s.m.astype(f4)), 1e-4))[s.m]
    def grad(s, h):   # нахил висоти (мм) по осях розгортки
        a = fill(s.img(h)[..., None], s.m, 2)[..., 0]; gx = (np.roll(a, -1, 1) - np.roll(a, 1, 1)) / 2; gy = (np.roll(a, -1, 0) - np.roll(a, 1, 0)) / 2; ok = s.m & np.roll(s.m, 1, 0) & np.roll(s.m, -1, 0) & np.roll(s.m, 1, 1) & np.roll(s.m, -1, 1); return np.where(ok, gx, 0)[s.m] / s.mm, np.where(ok, gy, 0)[s.m] / s.mm
_nr = {}
def near(m, n):   # для порожніх пікселів — номер найближчого заповненого (до n кроків)
    k = (m.shape[0], int(m.sum()), int(m[::7].sum()), n)
    if k not in _nr:
        R = m.shape[0]; x = np.where(m, np.arange(R * R, dtype=np.int32).reshape(R, R), -1)
        for i in range(n):
            y = x.copy()
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)): q = np.roll(x, (dy, dx), (0, 1)); t = (y < 0) & (q >= 0); y[t] = q[t]
            x = y
        _nr[k] = x
    return _nr[k]
def fill(a, m, n):   # розширення країв островів
    x = near(m, n); e = (x >= 0) & ~m; a = a.copy(); a[e] = a.reshape(-1, a.shape[-1])[x[e]]; return a

# ---------- матеріали: колір (лінійний), шорсткість, метал, колір і блиск під стертим шаром ----------
MAT = {
    'alu': ((.033, .034, .037), .55, .60, (.50, .49, .475), .36), 'alu2': ((.037, .038, .043), .57, .60, (.54, .53, .51), .34), 'alu3': ((.030, .031, .033), .58, .60, (.48, .475, .46), .38),
    'steel': ((.036, .035, .0335), .60, .60, (.46, .45, .43), .30), 'steel2': ((.030, .029, .0275), .64, .60, (.44, .43, .41), .33), 'bolt': ((.27, .26, .245), .36, 1, (.56, .55, .53), .22), 'pin': ((.058, .056, .054), .40, .7, (.48, .47, .45), .28),
    'poly': ((.052, .048, .037), .60, 0, (.105, .099, .082), .50), 'polyg': ((.046, .043, .034), .66, 0, (.080, .076, .062), .46), 'polym': ((.058, .052, .039), .56, 0, (.115, .108, .088), .48), 'rub': ((.026, .026, .026), .86, 0, (.055, .054, .05), .74),
    'brass': ((.56, .38, .17), .34, 1, (.68, .50, .25), .24), 'copper': ((.52, .27, .15), .34, 1, (.66, .38, .22), .25), 'inner': ((.030, .030, .031), .62, .3, (.2, .2, .19), .4), 'glass': ((.02, .03, .035), .08, 0, (.05, .05, .05), .2), 'paint': ((.45, .44, .40), .6, 0, (.2, .2, .2), .5),
    'cloth': ((.115, .108, .070), .92, 0, (.20, .19, .14), .92), 'tape': ((.075, .085, .055), .55, 0, (.13, .14, .10), .5), 'red': ((.30, .035, .022), .5, 0, (.3, .28, .26), .4), 'lens': ((.012, .010, .022), .05, 0, (.05, .05, .05), .2),
    'wood': ((.10, .055, .030), .45, 0, (.19, .125, .078), .60), 'hull': ((.26, .030, .022), .42, 0, (.34, .09, .07), .5), 'olive': ((.070, .078, .040), .55, .1, (.42, .41, .39), .35), 'web': ((.085, .085, .050), .92, 0, (.15, .145, .10), .95), 'gauze': ((.52, .49, .41), .95, 0, (.45, .42, .34), .95), 'print': ((.20, .22, .24), .34, .6, (.55, .54, .52), .3)}
SKIN = {'': {}, 'earth': {'poly': ((.155, .115, .070), .62, 0, (.24, .20, .145), .54), 'polyg': ((.145, .108, .066), .70, 0, (.21, .175, .125), .52), 'polym': ((.165, .122, .074), .60, 0, (.25, .21, .15), .52)}}
METAL = ('alu', 'alu2', 'alu3', 'steel', 'steel2', 'pin', 'inner', 'olive'); POLY = ('poly', 'polyg', 'polym', 'rub', 'tape', 'wood', 'hull', 'web', 'gauze', 'print')

# ---------- власні цифри з крапок (клеймо) ----------
DG = {'0': '0110 1001 1001 1001 0110', '1': '0010 0110 0010 0010 0111', '2': '1110 0001 0110 1000 1111', '3': '1110 0001 0110 0001 1110', '4': '1010 1010 1111 0010 0010', '5': '1111 1000 1110 0001 1110', '6': '0110 1000 1110 1001 0110', '7': '1111 0001 0010 0100 0100', '8': '0110 1001 0110 1001 0110', '9': '0110 1001 0111 0001 0110', '-': '0000 0000 1110 0000 0000', ' ': '0000 0000 0000 0000 0000'}
def dots(txt, pitch=.42):   # -> список точок (мм), ширина
    r = []; x = 0
    for ch in txt:
        for j, row in enumerate(DG[ch].split()):
            for i, c in enumerate(row):
                if c == '1': r.append((x + i * pitch, -j * pitch))
        x += 5.4 * pitch
    return np.array(r, f4), x
def code2d(n=12, pitch=.42, seed=5):   # квадратний код: рамка L і випадкове поле
    q = np.random.default_rng(seed).random((n, n)) < .5; q[-1, :] = True; q[:, 0] = True; q[0, ::2] = True; q[0, 1::2] = False; q[1::2, -1] = True; q[::2, -1] = False; y, x = np.nonzero(q); return np.stack([x * pitch, -y * pitch], 1).astype(f4)

GRAIN = [1.]
def uni(n): return np.clip(.5 + .86 * n, 0, 1)   # шум -> приблизно рівномірний 0..1
def paint(name, res=2048, skin=''):
    t0 = time.time(); X = Tex(name, res); P, R = X.P, X.R; nb = X.load('normal') * 2 - 1; nb /= np.maximum(np.linalg.norm(nb, axis=1)[:, None], 1e-6); mk = X.load('mask'); ao = X.load('ao')
    mid = np.clip(np.round(mk[:, 0] * 32).astype(int) - 1, 0, len(MATS) - 1); a70, a11, a2 = ao.T; N = X.T * nb[:, :1] + X.B * nb[:, 1:2] + X.N0 * nb[:, 2:]; nl = np.linalg.norm(N, axis=1); N[nl < 1e-3] = X.N0[nl < 1e-3]; N /= np.maximum(nl, 1e-3)[:, None]
    M = {k: mid == i for i, k in enumerate(MATS)}; is_ = lambda *k: np.any([M[q] for q in k], 0); cfg = CFG.get(name, {}); lib = {**MAT, **SKIN[skin], **cfg.get('mat', {})}; conv = sm(.70, .93, a2)
    ang = lambda v: np.arccos(np.clip(1 - np.clip(v, 0, 1.2) / 3.4, -1, 1)) / (math.pi / 4); edge = ang(mk[:, 1]) * conv; wide = ang(mk[:, 2]) * sm(.6, .95, a11)   # 1 — гостре ребро, 0.5 — ребро фаски
    n1, n2, n3, n4, n5 = fbm(P, 34, 1), fbm(P, 9, 2), fbm(P, 2.6, 3), noise(P, 1.0, 4), fbm(P, 90, 5, 2)
    col = np.zeros((X.n, 3), f4); rg = np.zeros(X.n, f4); mt = np.zeros(X.n, f4); wc = np.zeros((X.n, 3), f4); wr = np.zeros(X.n, f4)
    for i, k in enumerate(MATS): m = M[k]; c, r, me, w, q = lib[k]; col[m] = c; rg[m] = r; mt[m] = me; wc[m] = w; wr[m] = q
    met, pol = is_(*METAL), is_(*POLY); cfg = CFG.get(name, {}); rub = cfg.get('rub', lambda P, X, M: np.full(len(P), .4, f4))(P, X, M).astype(f4)
    col *= (1 + .045 * n1 + .035 * n2 + .03 * n3)[:, None] * (1 + (n5 * .025)[:, None] * np.array([1.0, .2, -.8], f4)); rg += .030 * n1 + .022 * n2 + .015 * n3
    # мікрорельєф: зерно пластику, матова анодировка, фосфат
    h = np.zeros(X.n, f4); h += np.where(is_('poly', 'polym', 'tape', 'polyg'), .009 * n4 + .012 * n3, 0); h += np.where(is_('alu', 'alu2', 'alu3'), .0022 * n4 + .0022 * n3, 0); h += np.where(is_('steel', 'steel2'), .004 * n4 + .004 * n3, 0); h += np.where(M['bolt'], .003 * noise(P, (3, .5, 3), 9), 0); h += np.where(M['rub'], .02 * n4 + .02 * n3, 0)
    if M['wood'].any(): wood(P, M['wood'], col, rg, h, n1, n2)
    hg = h.copy(); ctx = dict(X=X, P=P, N=N, M=M, h=h, col=col, rg=rg, mt=mt, a11=a11, a2=a2, edge=edge, n1=n1, n2=n2, n3=n3, n4=n4, pit=np.zeros(X.n, f4), pw=np.zeros(X.n, f4), pc=np.zeros((X.n, 3), f4), soot=np.zeros(X.n, f4))
    if 'extra' in cfg: cfg['extra'](ctx)
    h, pit = ctx['h'], ctx['pit']; u = uni(.75 * n2 + .45 * n3 + .08 * n4); u2 = uni(.8 * n1 + .5 * n2)
    # потертість: оголений метал лише там, де ребро гостре, місце труть і шум дозволяє
    need = .94 - .72 * rub; e = np.clip(edge, 0, 1) ** .8; w1 = sm(-.02, .20, e * (.42 + .58 * u) * (.72 + .4 * u2) - need) * met; halo = np.clip(wide, 0, 1) * rub * (.35 + .65 * u2); flat = sm(.55, 1.0, rub) * (.35 + .65 * u2)
    spk = sm(.60, .74, noise(P, (.8, 1.3, .8), 41)) * sm(.15, .6, n2 + .5 * n1) * sm(.35, .9, rub) * met * .7                         # дрібні сколи на площинах
    wp = np.clip(sm(0, .30, e * (.3 + .7 * u) - (.92 - .70 * rub)) * .85 + flat * .16 + halo * .14, 0, 1) * pol
    w = np.where(met, np.maximum(w1, spk), wp); w = np.where(M['bolt'], np.clip(sm(.2, .8, e) * .8 + sm(.1, .7, n2 + .3) * .30, 0, 1), w); w = np.where(is_('brass', 'copper'), sm(.1, .8, e) * .6 + .15 * u, w); w *= sm(.3, .7, a2)
    soft = np.where(met, np.clip(halo * .55 + flat * .35, 0, 1), 0); col = mix(col, col * 1.55 + .006, soft[:, None]); rg -= soft * .11                                        # заполірована анодировка
    tone = np.where(met & ~M['bolt'], .50 + .50 * uni(.9 * n2 + .5 * n3) * (.55 + .45 * uni(1.1 * n1)), 1)                                                                                            # оголене ребро сіре й нерівне, а не біла пунктирна риска
    col = mix(col, wc * (tone * (1 + .12 * n3))[:, None], w[:, None]); rg = mix(rg, wr + .06 * n3 + .10 * (1 - tone), w); mt = np.where(met, mix(mt, 1, np.clip(w * 1.2, 0, 1)), mt)
    # подряпини: світлі лише на темному шарі, видно переважно у відблиску
    sc, sh = scratches(X, rub, met | pol, cfg.get('nscr', 700)); col = mix(col, wc, (sc * np.where(met, .30, .26))[:, None]); rg = mix(rg, np.where(met, .36, .5), np.clip(sc, 0, 1) * .6); h -= sh * .006; mt = np.where(met, np.maximum(mt, sc * .5), mt)
    # мастило: темніше й блискучіше
    oil = np.clip(cfg.get('oil', lambda P, X, M: np.zeros(len(P), f4))(P, X, M) * sm(-.35, .45, n1 + .5 * n2), 0, 1); col *= (1 - .32 * oil)[:, None]; rg = mix(rg, .22, oil * .60)
    # пил: плямами в глибоких кутах і тонкою плівкою зверху
    dk = cfg.get('dust', 1.); pa = sm(-.35, .55, n1 + .7 * n2); cav = sm(.18, .62, 1 - a2) * .30 + sm(.35, .85, 1 - a11) * .20; film = sm(.25, .95, N[:, 2]) * np.where(met, .022 + .012 * sm(-.3, .6, .9 * n1 + .3 * n2), .042 + .020 * sm(-.3, .6, .5 * n1 + .5 * n2 + .5 * n3));      # на темному металі пил дає хмарні плями, тому там тонший і рівніший
    dust = (cav * pa * (.8 + .5 * n3) + film + sm(.25, 1, pit) * .10 * pa) * dk * (1 - oil * .8) * (1 - np.clip(w * 1.4, 0, 1) * .85); dust = np.clip(dust * np.where(M['bolt'] | M['brass'] | M['copper'] | M['glass'] | M['lens'], .25, 1), 0, .5)
    dc = np.array([.165, .138, .098], f4) * (1 + .15 * n2 + .1 * n3)[:, None]; col = mix(col, dc, dust[:, None]); rg = mix(rg, .86, np.clip(dust * 1.8, 0, .8)); mt = mt * (1 - dust)
    gr = np.clip(sm(.42, .90, 1 - a2) * (.75 + .5 * n3), 0, 1); col = mix(col, np.array([.016, .015, .013], f4), (gr * .75)[:, None]); rg = mix(rg, .78, gr * .6); mt *= 1 - gr * .8          # бруд у щілинах
    st = np.clip(ctx['soot'], 0, 1); col = mix(col, np.array([.022, .021, .020], f4), (st * .8)[:, None]); rg = mix(rg, .82, st * .8); mt *= 1 - st * .8                                       # кіптява
    col *= ((.46 + .54 * a2) * (1 + np.where(met, .62, .40) * np.clip(np.maximum(wide, edge * .8), 0, 1) * (met | pol)))[:, None]                                                                                                                                                                  # легке підкреслення форми
    fp = sm(.2, .7, noise(P, 14, 21)) * (.5 + .5 * sm(-.3, .4, noise(P, (1.2, 1.2, .5), 22))); rg += np.where(pol | met, -.05 * fp + .03 * sm(.2, .8, noise(P, (6, 40, 6), 23)), 0)              # сліди рук
    pw = ctx['pw']; col = mix(col, ctx['pc'], pw[:, None]); mt = mt * (1 - pw); rg = mix(rg, .6, pw)
    mt = np.where(met | is_('bolt', 'brass', 'copper'), np.maximum(mt, .55), np.minimum(mt, .3))      # пакувальник вважає трикутник металом від 0,43, а гра далі сама відрізняє голий метал від покриття за яскравістю кольору
    col = np.clip(col, .014, .72); rg = np.clip(rg, .14, .95); mt = np.clip(mt, 0, 1); occ = np.clip(a70 ** .9 * (.35 + .65 * a11 ** .8), .03, 1)
    if 'cup' in cfg:   # гумовий наочник прицілу за 6 см від ока: рівна матова гума без плям, подряпин і запечених нерівностей
        k = cfg['cup'](P, X).astype(f4); K_ = k[:, None]; col = mix(col, np.array([.027, .027, .028], f4) * (1 + .05 * n4)[:, None], K_); rg = mix(rg, .80, k); mt = mt * (1 - k); h = h * (1 - k); hg = hg * (1 - k); nb = nb.copy(); nb[:, :2] *= 1 - .92 * K_; occ = mix(occ, np.maximum(occ, .8), k)
    if GRAIN[0] < 1: h = h - (1 - GRAIN[0]) * hg
    gx, gy = X.grad(h); lim = .55; gx = np.clip(gx, -lim, lim); gy = np.clip(gy, -lim, lim); n = np.stack([nb[:, 0] / np.maximum(nb[:, 2], .15) - gx, nb[:, 1] / np.maximum(nb[:, 2], .15) - gy, np.ones(X.n, f4)], 1); n /= np.linalg.norm(n, axis=1)[:, None]
    save(X, name, skin, col, n, np.stack([occ, rg, mt], 1), cfg); print('пофарбовано', name, skin, round(time.time() - t0, 1), 'с;  середні: колір %.3f шорсткість %.2f метал %.2f; голого металу %.1f %%' % (col.mean(), rg.mean(), mt.mean(), (w1 > .5).mean() * 100))

WOOD = [(.078, .049, .031), (.038, .0235, .0150)]      # горіх: світлий і темний шар (сонце гри ще додає помаранчевого)
def wood(P, m, col, rg, h, n1, n2):   # горіх під олією: річні шари вздовж деталі, пори, темні прожилки; на руків'ї волокно йде вздовж руків'я
    q = P[m].copy(); g = (q[:, 2] < -30) & (q[:, 1] < -16) & (q[:, 1] > -122); a = math.atan2(42, 100); y, z = q[g, 1] + 50, q[g, 2] + 45; q[g, 1] = -(y * -math.sin(a) + z * -math.cos(a)) + 400; q[g, 2] = y * math.cos(a) - z * math.sin(a) - 20
    a = fbm(q, (60, 260, 60), 71, 2); b = noise(q, (22, 120, 22), 72); d = np.hypot(q[:, 0] + 21 + 7 * a, (q[:, 2] + 118) * .8 + 13 * b) / 3.7 + 2.6 * a + .5 * noise(q, (30, 160, 30), 77); t = d - np.floor(d); r = sm(0, .80, t) * (1 - sm(.86, 1, t)); k = uni(noise(np.stack([np.floor(d) * 37.1, np.zeros(len(d), f4), np.zeros(len(d), f4)], 1).astype(f4), 29, 78))      # кожен шар темний по-своєму
    fib = .5 * noise(q, (.6, 17, .6), 73) + .8 * noise(q, (2.1, 85, 2.1), 79); por = sm(.34, .72, noise(q, (.42, 6.5, .42), 74)); v = sm(-.5, .5, fbm(q, (80, 300, 80), 75, 2))
    c = mix(np.array(WOOD[0], f4), np.array(WOOD[1], f4), np.clip(r * (.20 + .50 * k) + .22 * fib + .08, 0, 1)[:, None]); c *= (.74 + .46 * v)[:, None]; c = mix(c, np.array([.026, .015, .009], f4), (por * .5)[:, None]); col[m] = c; rg[m] = .49 + .05 * r + .04 * fib + .10 * por; h[m] += -.020 * por + .006 * fib - .004 * r
def scratches(X, rub, ok, count, seed=3):   # лінії в площині островів, здебільшого вздовж зброї
    rng = np.random.default_rng(seed); R = X.R; S = 2; a = Image.new('L', (R * S, R * S), 0); d = ImageDraw.Draw(a); yy, xx = np.nonzero(X.m); p = np.clip(rub, .05, 1) ** 1.5 * ok * (X.mm > .05) * X.mm ** 2; p = p / p.sum(); k = rng.choice(X.n, count, p=p.astype(np.float64) / p.astype(np.float64).sum())
    for i in k:
        v = np.array([rng.normal() * .5, 1 * rng.choice((-1, 1)), rng.normal() * .5]) if rng.random() < .7 else rng.normal(size=3); q = np.array([v @ X.T[i], v @ X.B[i]]); q /= np.linalg.norm(q) + 1e-9; long = rng.random() < .16; L = (rng.lognormal(3.1, .5) if long else rng.lognormal(1.35, .6)) / X.mm[i]; L = min(L, 75 / X.mm[i]); c = np.array([xx[i], yy[i]], float); b = rng.normal() * .12; pts = [tuple((c + q * L * t + np.array([-q[1], q[0]]) * b * L * t * t) * S) for t in np.linspace(-.5, .5, 7)]; d.line(pts, fill=int(rng.uniform(35, 110) if long else rng.uniform(50, 230)), width=int(rng.choice((1, 1, 1, 2, 2))))
    g = np.asarray(a.resize((R, R), Image.BOX), f4)[X.m] / 255; g *= .55 + .75 * noise(X.P, 3.1, 31); g = np.clip(g, 0, 1); return g, g

def save(X, name, skin, col, n, orm, cfg):
    s = np.where(col <= .0031308, col * 12.92, 1.055 * np.maximum(col, 1e-6) ** (1 / 2.4) - .055); R = X.R
    A = {'col' + skin: fill(X.img(s), X.m, 14), 'orm': fill(X.img(orm), X.m, 14), 'nrm': fill(X.img(n), X.m, 14)}; bg = {'orm': orm.mean(0), 'nrm': np.array([0, 0, 1.])}; far = near(X.m, 14) < 0
    for k, a in A.items():
        a[far] = bg.get(k, s.mean(0))
        for r in (R, R // 2):
            b = a if r == R else a.reshape(r, 2, r, 2, 3).mean((1, 3))
            if k == 'nrm': b = b / np.maximum(np.linalg.norm(b, axis=2)[..., None], 1e-6) * .5 + .5
            Image.fromarray((np.clip(b[::-1], 0, 1) * 255 + .5).astype(np.uint8)).save('%s/%s_%s_%d.png' % (WORK, name, k, r), compress_level=1)

# ---------- особливості кожної зброї ----------
def zone(P, y0, y1, z0, z1, s=6, x=None):   # м'яка зона в координатах зброї
    r = sm(y0 - s, y0 + s, P[:, 1]) * (1 - sm(y1 - s, y1 + s, P[:, 1])) * sm(z0 - s, z0 + s, P[:, 2]) * (1 - sm(z1 - s, z1 + s, P[:, 2]))
    if x is not None: r = r * (sm(0, 3, P[:, 0]) if x > 0 else sm(0, 3, -P[:, 0]))
    return r
def stamp(c, axis, sgn, o, pts, r=.17, depth=.16, tilt=0, lite=.35):   # крапкове клеймо на площині: o — куток (мм), axis 'x' — бік зброї
    P, N = c['P'], c['N']; a = P[:, 1] * (1 if sgn > 0 else -1) if axis == 'x' else P[:, 0]; b = P[:, 2] if axis == 'x' else P[:, 1]; k = 0 if axis == 'x' else 2; oa = o[0] * (1 if sgn > 0 else -1) if axis == 'x' else o[0]
    a = a - oa; b = b - o[1]; w = pts.max(0) + 1; l = pts.min(0) - 1; I = np.nonzero((a > l[0]) & (a < w[0]) & (b > l[1]) & (b < w[1]) & (N[:, k] * sgn > .8))[0]
    if not len(I): print('  клеймо повз', o); return
    q = np.stack([a[I], b[I]], 1); d = np.full(len(I), 9., f4)
    for p in pts: d = np.minimum(d, np.hypot(q[:, 0] - p[0], q[:, 1] - p[1]))
    m = 1 - sm(r * .6, r * 1.5, d); c['h'][I] -= m * depth; c['pit'][I] = np.maximum(c['pit'][I], m); c['col'][I] = mix(c['col'][I], np.array([.17, .165, .155], f4), (m * lite)[:, None])
def dot(c, p, r, colr, soft=.25, n=None):   # фарбована крапка
    d = np.linalg.norm(c['P'] - np.array(p, f4), axis=1); m = 1 - sm(r - soft, r + soft, d)
    if n is not None: m *= (c['N'] @ np.array(n, f4)) > .6
    m = m * sm(-.9, -.2, c['n3'] + c['n2'] * .5); c['pw'] = np.maximum(c['pw'], m); c['pc'][m > 0] = colr; c['h'] -= m * .12
def grip_tex(c, m, o, ax, fw, L, pitch=1.75):   # пірамідки на руків'ї: лише на бокових панелях і спинці
    P = c['P']; q = P - np.array(o, f4); t = (q @ np.array(ax, f4)) / L; d = q @ np.array(fw, f4); s = q @ np.array(ax, f4); x = np.where(np.abs(c['N'][:, 0]) > .5, d, P[:, 0]); u = (s + x * .62) / pitch; v = (s - x * .62) / pitch; tri = lambda z: 1 - 2 * np.abs(z - np.floor(z) - .5); k = np.minimum(tri(u), tri(v)); pn = sm(.12, .15, t) * (1 - sm(.88, .91, t)); side = np.abs(c['N'][:, 0]) > .5; pn *= np.where(side, sm(-17.5, -16, d) * (1 - sm(13, 14.5, d)), .9)
    k = np.minimum(k, .55); c['h'] += np.where(m, pn * (k - .3) * .62, 0); c['pit'] = np.maximum(c['pit'], np.where(m, pn * (1 - sm(.06, .32, k)) * .6, 0)); return pn
def rifle_rub(P, X, M):
    r = np.full(len(P), .34, f4); pi = {n: X.part == i for i, n in enumerate(X.parts)}
    r = np.maximum(r, zone(P, 36, 116, -82, -58) * 1.0); r = np.maximum(r, sm(26, 28.5, P[:, 2]) * .72 * (P[:, 1] > -112)); r = np.maximum(r, zone(P, 190, 330, -40, 26, 20) * .62); r = np.maximum(r, zone(P, 380, 400, -40, 26, 3) * .75)
    for k, v in (('chandle', .58), ('safety', .60), ('trigger', .66), ('sight_r', .56), ('sight_f', .62), ('mag', .72), ('bolt', .8)):
        if k in pi: r[pi[k]] = v
    return np.where(M['steel2'], np.maximum(r, .7), r)
def rifle_oil(P, X, M): o = zone(P, 4, 90, -14, 18, 5, 1) * .85; o = np.maximum(o, zone(P, -128, -100, 8, 26, 4) * .5); return np.where(M['bolt'], .9, o)
def rifle_extra(c):
    P, N = c['P'], c['N']; A = np.array([0, -42, -100.]); L = np.linalg.norm(A); A /= L; F = np.array([0, -A[2], A[1]]); grip_tex(c, c['M']['polyg'], (0, -50, -45), A, F, L)
    p, w = dots('0417-3862', .46); stamp(c, 'x', -1, (62.5, 3.6), p, .2, .15); p, w = dots('5 26', .40); stamp(c, 'x', -1, (62.5, -.2), p, .17, .12, lite=.2); stamp(c, 'x', -1, (-62, -22.4), code2d(12, .5, 5), .2, .14)
    p, w = dots('26 71', .46); stamp(c, 'x', 1, (-31, -26), p, .19, .13); p, w = dots('2 71', .5); stamp(c, 'x', 1, (-318, -17.6), p, .22)
    dot(c, (-14, -40, -28.6), 1.05, (.42, .40, .36), n=(-1, 0, 0)); dot(c, (-14, -51.6, -38), 1.05, (.36, .03, .02), n=(-1, 0, 0))
    b = zone(P, -4, 18, -4, 16, 3, 1) * sm(.1, .5, noise(P, (4, 9, 1.6), 51)) * .5; c['col'] = mix(c['col'], np.array([.30, .21, .10], f4), b[:, None]); c['rg'] -= b * .12; c['mt'] = np.maximum(c['mt'], b)      # сліди гільз на відбивачі
    r = np.hypot(P[:, 0], P[:, 2]); m = sm(478, 530, P[:, 1]) * (r < 15); c['col'] *= (1 - m[:, None] * np.array([.12, .22, .34], f4)); c['soot'] = np.maximum(c['soot'], sm(500, 543, P[:, 1]) * (r < 15) * uni(c['n2']) * .7)
def parts(X): return {n: X.part == i for i, n in enumerate(X.parts)}
def pistol_rub(P, X, M):
    r = np.where(M['steel'] | M['steel2'], .58, .34).astype(f4); pi = parts(X); r = np.maximum(r, zone(P, 96, 130, -24, 16, 5) * .92); r = np.maximum(r, zone(P, -88, -40, -12, 16, 4) * .74); r = np.maximum(r, zone(P, -40, 62, -64, -50, 5) * .5)
    if 'trigger' in pi: r[pi['trigger']] = .7
    if 'mag' in pi: r[pi['mag']] = np.where(M['steel'][pi['mag']], .74, .66)
    return np.where(M['pin'], .7, np.where(M['bolt'], .75, r))
def pistol_extra(c):
    P = c['P']; a = .30; A = np.array([0, -math.sin(a), -math.cos(a)]); F = np.array([0, math.cos(a), -math.sin(a)]); grip_tex(c, c['M']['polyg'] & (P[:, 2] < -36), (0, -36.8, -26), A, F, 100, 1.6)
    p, w = dots('2 0935', .40); stamp(c, 'x', 1, (-24, -2.0), p, .17, .13, lite=.3); stamp(c, 'x', 1, (17, -18), code2d(12, .42, 9), .17, .12, lite=.25)
    r = np.hypot(P[:, 0], P[:, 2]); c['soot'] = np.maximum(c['soot'], sm(136, 151, P[:, 1]) * (r < 11) * uni(c['n2']) * .65); hood = c['M']['bolt'] & (P[:, 1] < 40); c['col'][hood] *= .82
def pi_mag(X): return X.parts.index('mag') if 'mag' in X.parts else -1
def mk_rub(base, zs, ps, rail=.70):   # зони (y0, y1, z0, z1, м'якість, сила) і рухомі частини
    def f(P, X, M):
        r = np.full(len(P), base, f4); pi = parts(X); r = np.maximum(r, sm(26, 28.5, P[:, 2]) * (P[:, 2] < 31) * rail)
        for y0, y1, z0, z1, s_, v in zs: r = np.maximum(r, zone(P, y0, y1, z0, z1, s_) * v)
        for k, v in ps.items():
            if k in pi: r[pi[k]] = v
        return np.where(M['steel2'] & ~(X.part == pi_mag(X)), np.maximum(r, .68), np.where(M['bolt'], .78, r))
    return f
CTL = {'chandle': .56, 'safety': .60, 'trigger': .66, 'sight_r': .56, 'sight_f': .62, 'mag': .66, 'bolt': .78}
def port_oil(y0, y1): return lambda P, X, M: np.where(M['bolt'], .9, np.maximum(zone(P, y0 - 12, y1 + 8, -14, 18, 5, 1) * .8, zone(P, -128, -98, 8, 26, 4) * .4))
def stipple(c, m, k=.05, lam=1.35):   # дрібна пухирчаста фактура на вставках
    c['h'] += np.where(m, k * sm(.0, .45, noise(c['P'], lam, 61)), 0); c['pit'] = np.maximum(c['pit'], np.where(m, .35 * (1 - sm(-.1, .3, noise(c['P'], lam, 61))), 0))
def fired(c, port, muz, r=15):   # сліди гільз за вікном і кіптява на дулі
    P = c['P']; b = zone(P, port[0] - 24, port[0] - 2, -5, 15, 3, 1) * sm(.1, .5, noise(P, (4, 9, 1.6), 51)) * .5; c['col'] = mix(c['col'], np.array([.30, .21, .10], f4), b[:, None]); c['rg'] -= b * .12; c['mt'] = np.maximum(c['mt'], b)
    q = np.hypot(P[:, 0], P[:, 2]) < r; m = sm(muz - 70, muz - 14, P[:, 1]) * q; c['col'] *= (1 - m[:, None] * np.array([.12, .22, .34], f4)); c['soot'] = np.maximum(c['soot'], sm(muz - 46, muz - 2, P[:, 1]) * q * uni(c['n2']) * .7)
def grip_at(c, m, A, a, L, pitch=1.7): F = np.array([0, math.cos(a), -math.sin(a)]); return grip_tex(c, m, A, (0, -math.sin(a), -math.cos(a)), F, L, pitch)
def modes(c): dot(c, (-14, -40, -28.6), 1.05, (.42, .40, .36), n=(-1, 0, 0)); dot(c, (-14, -51.6, -38), 1.05, (.36, .03, .02), n=(-1, 0, 0))
RG = (math.atan2(42, 100), math.hypot(42, 100))      # нахил і довжина спільного руків'я
def smg_extra(c):
    P, M = c['P'], c['M']; gz = M['polyg'] & (P[:, 2] < -46) & (P[:, 1] < -18); grip_at(c, gz, (0, -50, -45), RG[0], RG[1], 1.55); stipple(c, M['polyg'] & ~gz); fired(c, SP, 330); modes(c)
    p, w = dots('6630-118', .44); stamp(c, 'x', -1, (72, 3.2), p, .19, .14); p, w = dots('4 09', .40); stamp(c, 'x', -1, (72, -1.2), p, .17, .12, lite=.2); stamp(c, 'x', 1, (-88, 2), code2d(12, .46, 11), .18, .13)
def carbine_extra(c):
    P, M = c['P'], c['M']; grip_at(c, M['wood'] & (P[:, 2] < -48) & (P[:, 1] < -18) & (P[:, 1] > -125), (0, -50, -45), RG[0], RG[1], 1.9); fired(c, CP, 665, 14); modes(c)
    p, w = dots('07-20418', .48); stamp(c, 'x', -1, (74, 1.2), p, .2, .16); p, w = dots('62', .5); stamp(c, 'x', -1, (30, 1.2), p, .2, .14, lite=.25); p, w = dots('14 3', .46); stamp(c, 'x', 1, (92, 2), p, .19, .13)
def shotgun_extra(c):
    P, M = c['P'], c['M']; grip_at(c, M['wood'] & (P[:, 2] < -50) & (P[:, 1] < -26) & (P[:, 1] > -140) & (P[:, 2] < -30 + (P[:, 1] + 90) * .2 - 14), (0, -54, -34), .50, 108, 1.75); stipple(c, M['polyg'], .06, 1.6); fired(c, GP, 610, 13)
    p, w = dots('88-3057', .52); stamp(c, 'x', -1, (-22, 1.4), p, .22, .16); p, w = dots('12', .7); stamp(c, 'x', -1, (-22, -5.6), p, .28, .14, lite=.25)
def sniper_extra(c):
    P, M = c['P'], c['M']; gz = M['polyg'] & (P[:, 2] < -44) & (P[:, 1] < -22) & (P[:, 1] > -140); grip_at(c, gz, (0, -52, -40), .42, 108, 1.7); stipple(c, M['polyg'] & ~gz, .05, 1.5); fired(c, NP, 790, 16)
    p, w = dots('5-01964', .46); stamp(c, 'x', -1, (78, 1.4), p, .19, .14); s = np.arctan2(P[:, 0], P[:, 2] - 66); r = np.hypot(P[:, 0], P[:, 2] - 66)

def weave(c, m, per, k, R=None, tint=.10):   # полотняне плетіння; R — радіус рулону навколо осі X
    P, N0 = c['P'], np.abs(c['X'].N0); ax = N0.argmax(1); u = np.where(ax == 0, P[:, 1], P[:, 0]); v = np.where(ax == 2, P[:, 1], P[:, 2]); m = m & (c['a2'] > .25)
    if R: v = np.arctan2(P[:, 2], P[:, 1]) * R; m = m & (N0[:, 0] < .5)
    a, b = np.pi * u / per, np.pi * v / per; over = np.sin(a) * np.sin(b) > 0; t = np.where(over, np.abs(np.sin(a)) ** .6, np.abs(np.sin(b)) ** .6); q = 1 + .35 * noise(np.stack([np.floor(u / per), np.zeros_like(u), np.floor(v / per)], 1).astype(f4) * 7.7, 9, 88)
    c['h'] += np.where(m, k * t * q, 0); c['col'] *= np.where(m, 1 - tint * 2 * (1 - t) + tint * .5 * (q - 1), 1)[:, None]; c['pit'] = np.maximum(c['pit'], np.where(m, .5 * (1 - t), 0))
def roll(c, m, sgn=-1):   # циліндр довкола Z розгорнуто на площину: для клейм і наліпок
    P = c['P']; a = np.arctan2(P[:, 0], -P[:, 1]); r = np.hypot(P[:, 0], P[:, 1]); ok = m & (np.abs(c['N'][:, 2]) < .5); return {**c, 'P': np.stack([np.zeros_like(a), -a * r, P[:, 2]], 1), 'N': np.where(ok[:, None], np.array([-1, 0, 0], f4), 0)}, -a * r, ok
def pnt(c, m, colr, rg=None, mt=None, wear=.35):   # шар фарби, стертий плямами
    k = m * (1 - wear * sm(.15, .55, .6 * c['n2'] + .6 * c['n3'] + c['edge'] * .5)); c['col'][:] = mix(c['col'], np.array(colr, f4), k[:, None])
    if rg is not None: c['rg'] += (rg - c['rg']) * k
    if mt is not None: c['mt'] += (mt - c['mt']) * k
def kit_extra(c):
    P, M, X = c['P'], c['M'], c['X']; pi = parts(X); z = P[:, 2]; bnd = lambda a, b, s=.25: sm(a - s, a + s, z) * (1 - sm(b - s, b + s, z))
    stipple(c, M['polyg'], .05, 1.5); q = pi['supp'] & (np.hypot(P[:, 0], z) < 14); c['soot'] = np.maximum(c['soot'], q * sm(150, 167, P[:, 1]) * .8); c['col'] *= np.where(pi['supp'], 1 - .20 * sm(60, 168, P[:, 1]), 1)[:, None]
    # граната: жовте кільце біля шийки, димова: світлий пояс, без цифр: з рук їх видно
    fr = pi['frag'] & M['olive']; pnt(c, fr * bnd(27.6, 31), (.36, .235, .035), .5, 0); sk = pi['smoke'] & M['olive']; pnt(c, sk * bnd(24, 40), (.40, .41, .39), .55, 0, .28); pnt(c, sk * np.maximum(bnd(18.6 - 26, 20.4 - 26, .2), bnd(12.6 - 26, 14.4 - 26, .2)), (.40, .41, .39), .55, 0, .4)
    cc, u, ok = roll(c, fr & (np.abs(z - 6) < 5)); 
    # бинт і підсумок: тканина
    weave(c, M['gauze'] & pi['band'], 1.5, .085, 26, .11); c['h'] += np.where(M['gauze'] & pi['band'], .10 * c['n2'], 0); g = pi['band'] & M['gauze'] & (np.abs(X.N0[:, 0]) < .5); c['col'] *= np.where(g, 1 - .10 * sm(.1, .6, fbm(P, 22, 90, 2)), 1)[:, None]
    weave(c, M['web'], 1.9, .11, None, .13); weave(c, M['tape'] & pi['med'], 2.2, .13, None, .12); weave(c, M['gauze'] & pi['med'], 1.6, .06, None, .05); c['h'] += np.where(M['web'], .55 * noise(P, (26, 26, 19), 91) + .22 * noise(P, 9, 92), 0); c['col'] *= np.where(M['web'], 1 + .10 * fbm(P, (60, 60, 45), 93, 2), 1)[:, None]
    # бляшанка: власний малюнок — темне поле, помаранчеві шеврони, тонкі кільця; без літер
    k = pi['can'] & M['print']; a = np.arctan2(P[:, 0], -P[:, 1]); s = np.abs(((a / (2 * np.pi) * 3 + .5) % 1) - .5) * 2; t = z + 26 * (1 - s) * 1.25; n = (.030, .036, .046); o = (.62, .175, .016); w = (.60, .60, .57); pnt(c, k * 1., n, .36, .35, .0)
    for lo, hi, cl in ((-46, -22, o), (-16, -8, w), (-3, 13, o), (19, 23, o), (29, 31, w)): pnt(c, k * sm(lo - .22, lo + .22, t) * (1 - sm(hi - .22, hi + .22, t)) * (z > -57) * (z < 50), cl, .33, .45, .0)
    for lo, hi, cl in ((-62, -56, o), (50.6, 52.4, w)): pnt(c, k * bnd(lo, hi, .2), cl, .33, .45, .0)
    b = k & (np.abs(a - np.pi / 3) * 26.5 < 8.5) & (z > -52) & (z < -36); bar = noise(np.stack([np.floor((a - np.pi / 3) * 26.5 / .55) * 3.1, np.zeros_like(a), np.zeros_like(a)], 1).astype(f4), 2.2, 95) > .02; pnt(c, b * 1., w, .4, .1, .0); pnt(c, (b & bar & (np.abs(z + 44) < 6.6) & (np.abs(a - np.pi / 3) * 26.5 < 7)) * 1., (.03, .03, .03), .45, 0, .0)
    k = pi['shell'] & M['hull']; pnt(c, k * (np.abs(P[:, 1] - 16) < .5) * .8, (.45, .42, .36), .5, 0); pnt(c, k * (np.abs(P[:, 1] + 6) < .5) * .8, (.45, .42, .36), .5, 0)
KRUB = {'dot': .50, 'x3': .52, 'hstop': .55, 'supp': .62, 'frag': .66, 'frag_lever': .82, 'frag_pin': .8, 'smoke': .60, 'smoke_lever': .82, 'smoke_pin': .8, 'band': .2, 'med': .5, 'can': .28, 'shell': .35}
SP, CP, GP, NP = (46, 91), (10, 84), (40, 112), (4, 82)
DARK = {'poly': ((.037, .038, .041), .60, 0, (.085, .085, .086), .48), 'polyg': ((.030, .031, .033), .68, 0, (.065, .065, .066), .48), 'polym': ((.044, .044, .046), .55, 0, (.10, .10, .10), .46)}
SAGE = {'poly': ((.052, .052, .036), .66, 0, (.092, .091, .063), .56), 'polyg': ((.042, .042, .030), .72, 0, (.088, .087, .062), .54), 'polym': ((.040, .041, .042), .56, 0, (.095, .095, .09), .46)}
# пластик автомата: помітно оливковий, бо гра в тіні гасить слабкі відтінки й чорна зброя зливається в одну пляму
BROWN = {**DARK, 'polyg': ((.046, .038, .027), .70, 0, (.095, .082, .060), .48), 'poly': ((.064, .050, .033), .64, 0, (.120, .102, .072), .52), 'hull': ((.088, .0145, .0118), .46, 0, (.155, .048, .040), .5)}      # дробовик: бурий пластик, щоб не був суцільною чорною коробкою
OLIVE = {'poly': ((.058, .058, .039), .62, 0, (.108, .105, .074), .52), 'polyg': ((.050, .050, .034), .68, 0, (.100, .097, .070), .46), 'polym': ((.060, .060, .041), .58, 0, (.112, .109, .078), .50)}
def cup(y0, part=None): return lambda P, X: (P[:, 1] < y0).astype(f4) * (np.abs(np.hypot(P[:, 0], P[:, 2] - 66) - 19) < 5) * ((X.part == X.parts.index(part)) if part else 1)
CFG = {'kit': dict(cup=cup(-43.5, 'x3'), rub=mk_rub(.4, [], KRUB, 0), extra=kit_extra, nscr=420, mat={**OLIVE, 'olive': ((.066, .074, .038), .52, .1, (.36, .35, .33), .36), 'web': ((.074, .078, .046), .90, 0, (.13, .13, .09), .92), 'tape': ((.058, .062, .036), .86, 0, (.11, .11, .075), .88), 'gauze': ((.50, .47, .40), .94, 0, (.44, .41, .34), .94), 'print': ((.10, .11, .12), .34, .6, (.55, .54, .52), .3)}),
    'smg': dict(mat=DARK, rub=mk_rub(.34, [(38, 112, -84, -62, 6, 1.0), (108, 240, -40, 24, 14, .6), (232, 250, -42, 26, 3, .8), (-300, -262, -100, 18, 5, .62), (-262, -118, -10, 4, 3, .66)], CTL), oil=port_oil(46, 91), extra=smg_extra),
    'carbine': dict(rub=mk_rub(.38, [(38, 128, -68, -52, 5, 1.0), (130, 400, -34, 26, 14, .55), (402, 420, -32, 27, 3, .85), (418, 454, -20, 80, 5, .72), (-370, -345, -112, 20, 4, .8), (-345, -130, 4, 20, 5, .55)], {**CTL, 'mag': .16}), oil=port_oil(10, 84), extra=carbine_extra, nscr=820),
    'shotgun': dict(mat=BROWN, rub=mk_rub(.40, [(222, 362, -58, -8, 6, .72), (36, 134, -50, -34, 4, .95), (490, 562, -48, 14, 4, .8), (590, 612, -12, 46, 3, .85), (-352, -330, -122, 18, 4, .7), (-116, 134, 14, 24, 4, .62)], {**CTL, 'chandle': .74}), oil=port_oil(40, 112), extra=shotgun_extra, nscr=820),
    'sniper': dict(cup=cup(-124.5), mat=SAGE, rub=mk_rub(.36, [(38, 130, -70, -52, 5, .95), (110, 432, -48, 4, 8, .5), (-130, -84, 40, 90, 5, .55), (146, 200, 38, 94, 4, .6), (8, 28, 84, 104, 2, .7), (-374, -350, -116, 0, 4, .7), (-60, 92, 20, 36, 5, .6)], {**CTL, 'bolt': .82}), oil=port_oil(4, 82), extra=sniper_extra, nscr=820),
    'rifle': dict(mat=OLIVE, rub=rifle_rub, oil=rifle_oil, extra=rifle_extra),
    'pistol': dict(mat=DARK, rub=pistol_rub, oil=lambda P, X, M: np.where(M['bolt'], .8, zone(P, -5, 34, -8, 13, 4) * .7), extra=pistol_extra, nscr=420)}
if __name__ == '__main__': a = sys.argv[1:]; paint(a[0], int(a[1]) if len(a) > 1 else 2048, a[2] if len(a) > 2 else '')
