# br3_tex_decals.py — аркуш декалей br3 (2048, альфа): патьоки, кіптява, тріщини, відпалий тиньк, дірки від куль, мох біля підошви, листя, папір, порожні таблички.
#   python blender/br3_tex_decals.py [назви|all]            ліплення пласких декалей (numpy)                         → <тека>/decal/<назва>.npz
#   bash …/bl.sh blender/br3_tex_decals.py [назви|all]      знімок речей згори: мох, листя, гілочки, папір (Blender)  → <тека>/decal/<назва>.npz
#   python blender/br3_tex_decals.py --look [назви] [--w 400]  перегляд: кожна декаль на своєму матеріалі → <тека>/view/_decals.jpg
#   python blender/br3_tex_decals.py --pack [--px 1024]     скласти аркуш → <тека>/master/decals_{color,alpha,height}.png і файли гри public/br3/tex/decals{,_h}{,-lite}.{avif,webp}, build/decals.js
# Аркуш — сітка 8×8 клітинок по 256 пікселів. SHEET: назва → (стовпець, рядок, ширина, висота в клітинках, розмір у метрах, до чого прив'язана).
# Колір — альбедо (не множник), альфа — покриття, висота: .5 — поверхня стіни, метри = (h − .5) · DEPTH. Під прозорим колір розтягнуто з країв, щоб не було облямівки.
import sys, os, math, json, time
if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8', errors='replace')      # консоль Windows не знає всіх знаків
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from br3_scan import ss, lerp, lin, srgb, hexc, bpy
if bpy is None:
    import cv2
    from br3_tex_lib import *
    import br3_tex_build as B
OUT = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art/walls'; G = 256; DEPTH = .05
SHEET = {  # прив'язка: top — верхній край до карниза/підвіконня, bottom — нижній до землі/перемички, corner — лівий нижній кут до кута вікна, any — будь-де
    'streak_l': (0, 0, 2, 4, .9, 'top'), 'streak_s': (2, 0, 2, 2, 1.1, 'top'), 'soot': (2, 2, 2, 2, 1.3, 'bottom'), 'crack_l': (4, 0, 2, 3, .9, 'corner'), 'crack_s': (6, 0, 2, 2, .9, 'any'), 'bald_b': (6, 2, 2, 2, 1.0, 'any'), 'plate_a': (4, 3, 1, 1, .28, 'any'), 'plate_b': (5, 3, 1, 1, .28, 'any'),
    'bald_a': (0, 4, 3, 2, 1.5, 'any'), 'moss': (3, 4, 4, 1, 2.4, 'bottom'), 'leaves_a': (0, 6, 2, 2, 1.2, 'any'), 'leaves_b': (2, 6, 2, 2, 1.2, 'bottom'), 'paper': (4, 6, 2, 2, 1.2, 'any'),
    'hole_plaster1': (3, 5, 1, 1, .20, 'any'), 'hole_plaster2': (4, 5, 1, 1, .20, 'any'), 'hole_brick1': (5, 5, 1, 1, .18, 'any'), 'hole_brick2': (6, 5, 1, 1, .18, 'any'), 'hole_wood1': (7, 5, 1, 1, .14, 'any'), 'hole_wood2': (7, 4, 1, 1, .14, 'any'),
    'hole_metal1': (6, 6, 1, 1, .10, 'any'), 'hole_metal2': (7, 6, 1, 1, .10, 'any'), 'hole_soil1': (6, 7, 1, 1, .36, 'any'), 'hole_soil2': (7, 7, 1, 1, .36, 'any')}
D = {}
def dec(*names): return lambda fn: [D.setdefault(n, (fn, i)) for i, n in enumerate(names)] and fn
def put(name, **k): os.makedirs(OUT + '/decal', exist_ok=True); np.savez_compressed(OUT + '/decal/%s.npz' % name, **{a: np.asarray(v, 'f4') for a, v in k.items()})
def cell(n): x, y, w, h, m, a = SHEET[n]; return w * G, h * G, m, m * h / w

# ══════════════ пласкі декалі (numpy) ══════════════
if bpy is None:
    def tile(name, seed): w, h, mw, mh = cell(name); n = max(w, h); T = Tile(max(mw, mh), n, seed); return T, w, h, mw * 1000, mh * 1000          # квадратна плитка, з якої беремо w×h
    def cut(a, w, h): return a[:h, :w]
    def win(w, h, e=.05): x, y = (np.arange(w) + .5) / w, (np.arange(h) + .5) / h; return (ss(0, e, x) * ss(0, e, 1 - x))[None] * (ss(0, e, y) * ss(0, e, 1 - y))[:, None]     # край клітинки завжди прозорий
    def mix(L):                                          # шари знизу вгору [(колір, альфа)] → колір і альфа разом
        C, A = None, None
        for c, a in L:
            c = np.broadcast_to(np.asarray(c, F4), a.shape + (3,)); a = np.clip(a, 0, 1)
            if C is None: C, A = c.copy(), a.copy()
            else: o = a + A * (1 - a); C = (c * a[..., None] + C * (A * (1 - a))[..., None]) / np.maximum(o, 1e-5)[..., None]; A = o
        return C, A
    @dec('streak_l', 'streak_s')
    def streak(name, k):                                 # вода з карниза й підвіконня: кожен стовпчик має свою силу й довжину, низ рваний, поміж темних — вапняні
        T, w, h, mw, mh = tile(name, 71 + k); y = ((np.arange(h) + .5) / h)[:, None].astype(F4); x = ((np.arange(w) + .5) / w)[None].astype(F4); c = lambda a: cut(a, w, h); one = lambda mm, s: T.nz(mm, 4, s, asp=(1, 90), gain=.62)[h // 2][None, :w]
        if k: B_ = np.exp(-((x - .16) / .075) ** 2) * 1.05 + np.exp(-((x - .85) / .095) ** 2) + .34 * ss(.1, 1.5, one(95, 1)) * ss(.05, .2, x) * ss(.05, .2, 1 - x); ln = .30 + .36 * np.clip(B_, 0, 1) + .10 * one(60, 2) + .07 * one(17, 3)      # під кутами підвіконня тече найдужче
        else: B_ = (.42 + .58 * ss(-1.0, .8, one(230, 1) + .4 * one(80, 5))) * ss(0, .10, x) * ss(0, .10, 1 - x); ln = .30 + .42 * B_ + .13 * one(70, 2) + .08 * one(17, 3)
        I = np.clip(B_ * (.40 + .27 * one(52, 6) + .26 * one(17, 7) + .20 * one(6, 8)), 0, 1); ln = np.clip(ln, .10, .97); W_ = np.broadcast_to
        dx = (c(T.nz(330, 3, 9, asp=(.6, 1.6))) * 5 + c(T.nz(70, 3, 10)) * 1.2) * .001 / T.px; X = np.clip(np.arange(w)[None] + dx * ss(0, .2, y), 0, w - 1).astype(F4); Y = W_(np.arange(h, dtype=F4)[:, None], (h, w)).copy(); sm = lambda q: cv2.remap(W_(q, (h, w)).astype(F4).copy(), X, Y, cv2.INTER_LINEAR)
        I, L_ = sm(I), sm(ln); f = 1 - ss(.35, 1.0, y / L_ + .07 * c(T.nz(80, 4, 3, asp=(.6, 1.8)))); mott = np.clip(.86 + .17 * c(T.nz(34, 4, 6, asp=(.6, 3.2), gain=.65)) + .07 * c(T.nz(5, 3, 12)), .3, 1.2); a = np.clip(I * f * mott * (1.05 + .35 * ss(.18, 0, y)), 0, .84); ed = np.clip(a - cv2.GaussianBlur(a, (0, 0), 2.6), 0, 1); a = np.clip(a + ed * .8, 0, .86)
        ox = np.clip(.5 + .3 * sm(one(120, 13)) + .2 * c(T.nz(90, 4, 14)), 0, 1); C1 = pal(H('2b2823', '383229', '4d402e'), ox); gr = np.clip(ss(.2, 1.5, sm(one(150, 15))) * ss(.75, .05, y), 0, 1); C1 = over(C1, np.array(hexc('383d28'), F4), gr * .75); lime = sm(np.clip(B_ * ss(.7, 1.6, one(26, 16)), 0, 1)) * f * mott * ss(0, .12, y)
        C, A = mix([(C1, a), (hexc('b6ad9d'), lime * .5)]); put(name, c=C, a=A * ss(0, .03, x) * ss(0, .03, 1 - x) * ss(0, .03, 1 - y), h=np.zeros((h, w)))
    @dec('soot')
    def soot(name, k):                                   # кіптява над вікном чи дверима: від перемички вгору, язиками, з м'яким краєм
        T, w, h, mw, mh = tile(name, 81); c = lambda a: cut(a, w, h); y = (1 - (np.arange(h) + .5) / h)[:, None].astype(F4); x = (((np.arange(w) + .5) / w) * 2 - 1)[None].astype(F4)
        n1, n2, n3, n4 = c(T.nz(480, 3, 1, asp=(.8, 2.2))), c(T.nz(190, 5, 2, gain=.6, asp=(.55, 2.6))), c(T.nz(55, 5, 3, gain=.62, asp=(.6, 2.6))), c(T.nz(8, 4, 6, gain=.7)); xx = x + (.10 * n1 + .04 * n2) * ss(0, .5, y)
        W = .86 + .12 * ss(0, .7, y); side = ss(1.04, .62, np.abs(xx) / W + .05 * n2); L_ = np.clip(.52 + .10 * n1 + .06 * n2, .25, .72) * (.50 + .50 * ss(1.0, .25, np.abs(xx)))      # дим розходиться вшир і тане догори; довжина язиків різна
        a = side * np.exp(-(y / L_) ** 1.35) * np.clip(1.12 + .13 * n2 * ss(0, .35, y) + .09 * n3 + .06 * n4, .2, 1.6); a = .86 * a / (.86 + .16 * a); burn = ss(.5, 1.5, n2 * .5 + .5 * n3 + .7 * ss(.05, 0, y)) * ss(.5, .8, a)
        C = lerp(np.array(hexc('5a4c3d'), F4), np.array(hexc('211e1b'), F4), ss(.08, .62, a)); C = over(C, np.array(hexc('7c7163'), F4), burn * .16)
        put(name, c=C, a=a * ss(0, .10, 1 - np.abs(x)) * ss(0, .12, 1 - y), h=-burn * .5)      # де горіло найдужче — фарба вигоріла до світлого
    def taper(T, L, w0, w1, seg=7):                      # тріщина тоншає до кінця
        P_, W = [], []
        for p in L:
            m = len(p); k = min(seg, max(1, m // 4)); r = min(1, m / max(len(q) for q in L)) ** .6
            for i in range(k): a, b = i * m // k, min((i + 1) * m // k + 1, m); P_.append(p[a:b]); W.append(max(.4, (w0 + (w1 - w0) * i / k) * r))
        return P_, W
    @dec('crack_l', 'crack_s')
    def crack(name, k):
        T, w, h, mw, mh = tile(name, 91 + k); c = lambda a: cut(a, w, h); S = T.S; y = ((np.arange(h) + .5) / h)[:, None].astype(F4); x = ((np.arange(w) + .5) / w)[None].astype(F4)
        if k: C0 = (S * .47, S * .52); L = sum([T.walks(1, S * r_, .008, 20 + i, wander=.26, ang=i * 6.283 / 7 + .4, spread=.12, branch=1.3, start=[C0]) for i, r_ in enumerate((.42, .28, .44, .22, .36, .31, .18))], []); L = [q for q in L if len(q) > 7]; L += [np.array([(C0[0] + r_ * S * math.cos(t) * (1 + .12 * math.sin(3 * t + q)), C0[1] + r_ * S * math.sin(t)) for t in np.linspace(q, q + sp, 14)]) for q, r_, sp in ((.3, .10, 2.1), (3.2, .13, 1.7), (1.9, .21, 1.1), (5.0, .19, .9))]; w0, w1 = 1.9, .4
        else: L = [q for q in T.walks(1, 1.52, .010, 7, wander=.30, ang=-1.02, spread=.02, branch=3.4, start=[(.035, 1.315)]) if len(q) > 11]; w0, w1 = 2.9, .5
        P_, W = taper(T, L, w0, w1); m = T.lines(P_, w=[max(q, T.px * 1000 * .9) for q in W]); px = .001 / T.px; wx, wy = (T.nz(26, 5, s_, gain=.62) * 2.6 * px for s_ in (31, 32)); ck = np.clip(warp(m, wx, wy) * (1.1 + .5 * T.nz(30, 4, 33)), 0, 1); d = T.edt(ck > .45, 40)
        F, e, b = B.flakes(T, ss(26, 1, d) * 1.25 + T.nz(60, 4, 34) * .42, 11, 35, .6, .5); chip = B.lost(T, F, 1.22, .05) * ss(24, 12, d); ck, d, chip = c(ck), c(d), c(chip); C_ = (np.hypot((x - .47) / .5, (y - .52) / .5) if k else None)
        if k: pit = B.lost(T, 1.9 * ss(.17, .02, np.hypot(T.x / S - .47, T.y / S - .52)) + T.nz(50, 5, 36) * .35, .95, .06); chip = np.maximum(chip, c(pit))
        sand = c(T.nz(5, 4, 37, gain=.8)); g, gi = T.grains(3.2, 38, fill=.7, rmin=.2, rmax=.5); g = c(g); base = mulc(col(H('8d8373'), max(w, h))[:h, :w], np.exp(.09 * sand + .10 * (g - .4))); rim = np.clip(cv2.GaussianBlur(chip, (0, 0), 1.6) * 1.6, 0, 1) * (1 - chip); halo = ss(34, 2, d) * ss(-.8, 1.2, c(T.nz(80, 4, 39))) * .34
        hh = -chip * (2.2 + .5 * sand) - ck * 3.5 + rim * .3; C, A = mix([(hexc('5a5043'), halo), (hexc('c2b9a8'), rim * .55), (base, chip * .97), (hexc('29231c'), np.clip(ck * 1.05, 0, 1) * .88)]); put(name, c=C, a=A * win(w, h, .02) if k else A * win(w, h, .015), h=hh * ss(.02, .3, A))
    @dec('bald_a', 'bald_b')
    def bald(name, k):
        T, w, h, mw, mh = tile(name, 101 + 4 * k); X, Y = T.x / (mw / 1000) - .5, T.y / (mh / 1000) - .5; r = T.rng(1)
        if k: q = np.maximum.reduce([1 - np.hypot((X - a) / rx, (Y - b) / ry) for a, b, rx, ry in ((-.10, -.12, .30, .25), (.20, .20, .21, .17), (-.26, .26, .12, .10), (.30, -.24, .08, .07), (.03, .37, .06, .05))]); q = 1.05 + 1.55 * q
        else: q = np.maximum.reduce([1 - np.hypot((X - a) / rx, (Y - b) / ry) for a, b, rx, ry in ((-.08, -.04, .36, .36), (.20, .12, .24, .28), (-.33, .30, .09, .09), (.37, -.28, .07, .08))]); q = .98 + 1.75 * q
        lim = np.maximum(np.abs(X), np.abs(Y)); q = np.where(lim > .5, -9, q - 6 * ss(.41, .49, lim)); m = B.plaster(T, field=q.astype(F4)); c = lambda a: cut(a, w, h); m1, mp, ck, near = m['m1'], m['mp'], m['ck'], m['near']; rim = np.clip(T.b(m1, 2.4) * 1.8, 0, 1) * (1 - m1); keep = ss(.36, .62, near)
        A = np.maximum.reduce([m1, rim * .85, ck * .9 * ss(.02, .30, near), mp * .85 * keep]); hh = (m['h'] - T.b(m['top'], 60)) * ss(.04, .5, T.b(A, 3)); sh = np.clip(1 - 2.1 * np.clip(T.cav(hh * MM_ * .001 if False else hh * .001, 9) * 1000, 0, 4) / 9, .45, 1); C = mulc(m['c'], np.where(m1 > .3, sh, 1)); put(name, c=c(C), a=c(A) * win(w, h, .02), h=c(hh))
    @dec('plate_a', 'plate_b')
    def plate(name, k):                                  # емальована табличка номера, порожня: цифри малює гра
        T, w, h, mw, mh = tile(name, 121 + k); x, y = np.broadcast_to(T.x * 1000 - mw / 2, (h, w)), np.broadcast_to(T.y * 1000 - mh / 2, (h, w)); hx, hy = (120, 80) if not k else (104, 78); rr = 9 if not k else 26; q = np.hypot(np.maximum(np.abs(x) - hx + rr, 0), np.maximum(np.abs(y) - hy + rr, 0)) + np.minimum(np.maximum(np.abs(x) - hx, np.abs(y) - hy) + rr, 0) - rr; q = q + .35 * T.nz(30, 3, 1); inside = ss(.5, -.5, q)
        dome = 2.2 * np.sqrt(np.clip(1 - np.clip(1 + q / 7, 0, 1) ** 2, 0, 1)) + .5 + 1.2 * ss(-40, 0, q) * .0; line = ss(-7.5, -8.5, q) * ss(-12.5, -11.5, q); P1, P2 = (hexc('2a3b50'), hexc('bfbbae')) if not k else (hexc('c4c0b2'), hexc('24211e')); C = lerp(np.array(P1, F4), np.array(P2, F4), line); C = mulc(C, np.exp(.05 * T.nz(80, 4, 2) + .02 * T.nz(4, 3, 3)))
        s = [(-hx + 17, 0), (hx - 17, 0)]; sc = np.minimum.reduce([np.hypot(x - a, y - b) for a, b in s]); e = np.maximum(ss(12, 1, -q), ss(15, 5, sc)); F, _, _ = B.flakes(T, 1.25 * e + .52 * T.nz(34, 5, 4, gain=.65), 5, 5, .5, .5); m = B.lost(T, F, 1.30, .05) * inside; R = pal(H('2c1c15', '4d2a18', '7a4322', '96602f'), np.clip(.45 + .3 * T.nz(9, 5, 6, gain=.7), 0, 1)); bl = np.clip(T.b(m, 1.2) * 2, 0, 1) * (1 - m); run_ = np.clip(T.run(m * ss(.2, 1., T.nz(6, 3, 7)), 26, turns=1), 0, 1) * (1 - m)
        C = over(C, np.array(hexc('6b4a30'), F4), bl * .5 + run_ * .42); C = lerp(C, R, m); hh = dome - m * .55 + bl * .15; head = ss(5.2, 4.6, sc); hh = hh + head * (1.6 * np.sqrt(np.clip(1 - (sc / 5.4) ** 2, 0, 1))); slot = head * ss(.9, .4, np.abs((x - np.sign(x) * (hx - 17)) * math.cos(.7) + y * math.sin(.7))); C = lerp(C, mulc(R, .8), head); C = mulc(C, 1 - .7 * slot); hh = hh - slot
        shade = ss(9, 0, np.maximum(np.hypot(np.maximum(np.abs(x - 2.5) - hx + rr, 0), np.maximum(np.abs(y - 4) - hy + rr, 0)) - rr, 0)) * (1 - inside) * .42; C, A = mix([(hexc('2a2621'), shade), (C, inside)]); put(name, c=C, a=A * win(w, h, .02), h=hh * inside)
    def rad(T, mw, seed, cx=0., cy=0.): x, y = T.x * 1000 - mw / 2 - cx, T.y * 1000 - mw / 2 - cy; a = np.arctan2(y, x); r = np.random.default_rng(seed); w_ = sum(r.uniform(.3, 1) / (i ** .7) * np.sin(i * a + r.uniform(0, 6.28)) for i in range(2, 11)); return np.hypot(x, y).astype(F4), a.astype(F4), (w_ / 2.2).astype(F4), x, y
    def rays(T, mw, n, r0, r1, s, w=.9):                 # радіальні тріщинки від дірки
        r = np.random.default_rng(s); L = []
        for i in range(n): a = i * 6.283 / n + r.normal(0, .35); q = r.uniform(.45, 1); k = 9; rr = np.linspace(r0, r0 + (r1 - r0) * q, k); aa = a + np.cumsum(r.normal(0, .07, k)); L.append(np.stack([(mw / 2 + rr * np.cos(aa)) * .001, (mw / 2 + rr * np.sin(aa)) * .001], 1))
        P_, W = taper(T, L, w, .3, 4); return np.clip(T.lines(P_, w=[max(q, T.px * 1000 * .8) for q in W]) * 1.1, 0, 1)
    def out(name, w, h, L, hh, e=.03): C, A = mix(L); put(name, c=C, a=A * win(w, h, e), h=hh * ss(.03, .35, A))
    @dec('hole_plaster1', 'hole_plaster2')
    def hp(name, k):
        T, w, h, mw, mh = tile(name, 131 + k); r, a, v, x, y = rad(T, mw, 5 + k); fac = T.vor(15, 1, wx=T.nz(12, 3, 2) * .002, wy=T.nz(12, 3, 3) * .002); R = (33 if k else 26) * (1 + .30 * v) + (fac[2] - .5) * 9 + 1.3 * T.nz(7, 4, 4); m = ss(R + .8, R - .8, r); R2 = (15 if k else 12) * (1 + .25 * v) + (fac[3] - .5) * 4; core = ss(R2 + 1.2, R2 - 1.2, r); hole = ss(5.6, 4.2, r + .5 * T.nz(5, 3, 5))
        sand = T.nz(4, 4, 6, gain=.8); g, gi = T.grains(3.2, 7, fill=.7, rmin=.2, rmax=.5); fl = np.clip(1 - r / np.maximum(R, 1), 0, 1); dp = m * (1.6 + 3.2 * fl + (fac[2] - .5) * 1.8 + .5 * g + .3 * sand) + core * (2.4 + 4.5 * np.clip(1 - r / R2, 0, 1) + .8 * sand + .8 * g) + hole * 9
        fresh = mulc(pal(H('9a907f', 'b3a998', 'c6bdad'), np.clip(.5 + .25 * T.nz(18, 4, 8) + (fac[3] - .5) * .5, 0, 1)), np.exp(.06 * sand)); under = mulc(pal(H('6a5f52', '83786a', '968b7b'), gi), np.exp(.10 * sand + .12 * (g - .4))); C = lerp(fresh, under, np.clip(core + ss(.35, .75, fl) * .5, 0, 1)); C = over(C, np.array(hexc('8a4a33'), F4), core * ss(.2, 1.2, T.nz(9, 3, 9)) * .55); C = mulc(C, 1 - .5 * ss(0, 6, T.cav(-dp * .001, 5) * 1000)); rim = np.clip(T.b(m, 1.2) * 1.7, 0, 1) * (1 - m)
        dust = ss(mw * .44, 16, r * (1 - .20 * v)) * ss(-1.1, 1.3, T.nz(20, 5, 10, gain=.65)) * .40; rc = rays(T, mw, 5 + k, 20, 62, 40 + k, .6) * (1 - m); out(name, w, h, [(hexc('b7ae9d'), dust), (hexc('3a332b'), rc * .6), (hexc('cbc3b4'), rim * .8), (C, m), (hexc('100d0b'), hole)], -dp + rim * .25 - rc * .5)
    @dec('hole_brick1', 'hole_brick2')
    def hb(name, k):
        T, w, h, mw, mh = tile(name, 141 + k); r, a, v, x, y = rad(T, mw, 15 + k); fac = T.vor(12, 1, wx=T.nz(10, 3, 2) * .002, wy=T.nz(10, 3, 3) * .002); R = (25 if k else 20) * (1 + .34 * v) + (fac[2] - .5) * 8 + 1.1 * T.nz(6, 4, 4); m = ss(R + .7, R - .7, r); hole = ss(5.4, 4., r + .5 * T.nz(5, 3, 5)); sand = T.nz(3.5, 4, 6, gain=.8); fl = np.clip(1 - r / np.maximum(R, 1), 0, 1); g, gi = T.grains(3.4, 7, fill=.25)
        dp = m * (1.2 + 8.5 * fl ** 1.2 + (fac[2] - .5) * 2.4 + .4 * sand + g * .6) + hole * 15; C = mulc(pal(H('8c5340', 'a0644c', 'b1775b', 'bd8d72'), np.clip(.45 + .22 * T.nz(12, 4, 8) + (fac[3] - .5) * .7, 0, 1)), np.exp(.10 * sand)); C = over(C, pal(H('4a3029', 'c9a184', '6d3a29'), gi), g * .6); C = mulc(C, 1 - .55 * ss(0, 6, T.cav(-dp * .001, 5) * 1000)); rim = np.clip(T.b(m, 1.) * 1.7, 0, 1) * (1 - m); dust = ss(mw * .43, 12, r * (1 - .22 * v)) * ss(-1.0, 1.2, T.nz(16, 5, 10, gain=.65)) * .42; rc = rays(T, mw, 4 + k, 17, 44, 50 + k, .55) * (1 - m)
        out(name, w, h, [(hexc('b3917b'), dust), (hexc('352620'), rc * .5), (hexc('c99a7c'), rim * .7), (C, m), (hexc('0f0a08'), hole)], -dp + rim * .2 - rc)
    @dec('hole_wood1', 'hole_wood2')
    def hw(name, k):
        T, w, h, mw, mh = tile(name, 151 + k); r, a, v, x, y = rad(T, mw, 25 + k); fib = T.nz(2.6, 3, 1, asp=(1, 26), gain=.7); f2 = T.nz(7, 3, 2, asp=(1, 9)); n1 = np.broadcast_to(T.nz(3.4, 3, 3, asp=(1, 400), gain=.8)[:1], (h, w)); n2 = np.broadcast_to(T.nz(3.0, 3, 4, asp=(1, 400), gain=.8)[:1], (h, w)); env = np.exp(-(x / (8.5 + 2 * k)) ** 2)
        up, dn = env * ((13, 24)[k] + 11 * n1) + 3, env * ((19, 9)[k] + (13, 6)[k] * n2) + 3; rr = np.random.default_rng(60 + 7 * k); t = np.where(y < 0, -y / np.maximum(up, .6), y / np.maximum(dn, .6)); m = ss(1.06, .92, t) * ss(.12, .3, env); hole = ss(1.12, .82, np.hypot(x / 4.4, y / (5.6 + 1.2 * n1)) + .08 * fib); sl = np.clip(1 - t, 0, 1); raise_ = ss(.55, .95, fib + .35 * n1) * m * ss(.05, .4, t)
        dp = m * (.5 + 2.6 * sl + .7 * fib) - raise_ * 2.1 + hole * 14; C = mulc(pal(H('7d6650', 'a28a6d', 'bda688', 'cbb99d'), np.clip(.52 + .30 * fib + .1 * f2 - .25 * sl, 0, 1)), 1); C = mulc(C, 1 - .5 * ss(0, 3, T.cav(-dp * .001, 2.5) * 1000)); L = [np.stack([np.full(9, (mw / 2 + rr.uniform(-4, 4)) * .001) + np.cumsum(rr.normal(0, .00022, 9)), (mw / 2 + s_ * np.linspace(3, rr.uniform(16, 46), 9)) * .001], 1) for s_ in ((-1, 1, 1, -1), (1, -1, -1))[k]]; P_, W = taper(T, L, .7, .2, 4); ck = np.clip(T.lines(P_, w=[max(q, .3) for q in W]), 0, 1)
        dirt = ss(13, 3, np.hypot(x, y * .8)) * .45 * ss(-1, 1, T.nz(5, 4, 9)); out(name, w, h, [(hexc('2b231b'), dirt), (hexc('2a2119'), ck * .7), (C, m * .97), (hexc('0c0907'), hole)], -dp - ck * .7)
    @dec('hole_metal1', 'hole_metal2')
    def hm(name, k):
        T, w, h, mw, mh = tile(name, 161 + k); r, a, v, x, y = rad(T, mw, 35 + k); hr = 3.7 * (1 + .07 * v); hole = ss(hr + .3, hr - .3, r); lip = ss(hr - .2, hr + .3, r) * ss(hr + 2.6, hr + 1.0, r); fac = T.vor(5, 1, wx=T.nz(5, 3, 2) * .001, wy=T.nz(5, 3, 3) * .001); R = (15 if k else 11.5) * (1 + .22 * v) + (fac[2] - .5) * 6.5 + .8 * T.nz(4, 4, 4); m = ss(R + .35, R - .35, r); sm = T.nz(3, 4, 5, gain=.7); scr = T.nz(2, 2, 6, asp=(6, .8))
        st = mulc(pal(H('4b4744', '6a6663', '8a8682'), np.clip(.45 + .22 * sm + .12 * scr, 0, 1)), 1); rust = np.clip(ss(.25, .95, r / np.maximum(R, 1)) * ss(-.9, .8, T.nz(6, 4, 7, gain=.7)), 0, 1); C = over(st, pal(H('43251a', '6e3a20', '93562c'), np.clip(.5 + .3 * sm, 0, 1)), rust * .85); C = lerp(C, mulc(pal(H('8f8b86', 'b5b1ab', 'cac6bf'), np.clip(.5 + .3 * np.sin(a * 5 + v * 3) + .1 * sm, 0, 1)), 1), lip); dent = -3.4 * np.exp(-(r / 15) ** 2); rim = np.clip(T.b(m, .55) * 1.8, 0, 1) * (1 - m); halo = ss(24, 8, r) * .16; burst = np.clip(ss(.4, 1.5, np.sin(a * 13 + 2 * v) + .5 * T.nz(8, 3, 9)) * ss(30, 12, r), 0, 1) * .05
        out(name, w, h, [(hexc('2a2724'), halo + burst), (hexc('8f7a62'), rim * .45), (C, m), (hexc('080706'), hole)], dent * ss(0, .2, m + rim + halo * 3) - m * .25 + lip * 1.1 - hole * 7 + rim * .1)
    @dec('hole_soil1', 'hole_soil2')
    def hs(name, k):
        T, w, h, mw, mh = tile(name, 171 + k); r, a, v, x, y = rad(T, mw, 45 + k, 0, 0); R = (52 if k else 44) * (1 + .24 * v) + 3 * T.nz(18, 4, 1); q = r / R; bowl = np.clip(1 - q * q, 0, 1); g1, i1 = T.grains(15, 2, fill=.42, rmin=.14, rmax=.46, sq=.6); g2, i2 = T.grains(7, 3, fill=.5, rmin=.15, rmax=.48, sq=.6); g3, i3 = T.grains(3.6, 4, fill=.6, sq=.5); den = ss(3.1, .9, q + .30 * T.nz(50, 4, 5) - .35 * np.clip(np.sin(a * 7 + 2 * v), 0, 1)); t1, t2, t3 = (ss(1 - den * f_, 1.02 - den * f_, i_) for f_, i_ in ((.55, i1), (.75, i2), (.9, i3))); g1, g2, g3 = g1 * t1, g2 * t2, g3 * t3
        lipz = 7 * np.exp(-((q - 1.12) / .20) ** 2) * (.7 + .3 * T.nz(24, 3, 6)); hh = -23 * bowl ** .9 + lipz + g1 * 6 + g2 * 3 + g3 * 1.3 + .8 * T.nz(6, 4, 7) * ss(1.7, .9, q); damp = ss(1.15, .3, q + .12 * T.nz(20, 4, 8)); C = pal(H('4d3d2b', '66523a', '7c664a', '8f795b'), np.clip(.45 + .22 * T.nz(40, 5, 9, gain=.65), 0, 1)); C = lerp(C, mulc(C, .52) * F4([1, .95, .88]), damp); C = mulc(C, .82 + .4 * (g1 * .6 + g2 * .5 + g3 * .4)); C = mulc(C, 1 - .5 * ss(0, 5, T.cav(hh * .001, 6) * 1000)); A = np.maximum.reduce([ss(1.52, 1.12, q + .10 * T.nz(12, 4, 10)), ss(.12, .4, g1), ss(.12, .4, g2), ss(.2, .5, g3) * .9]); spray = ss(3.0, 1.1, q) * ss(-.4, 1.5, np.sin(a * 9 + 3 * v) + .6 * T.nz(24, 4, 11)) * .5
        out(name, w, h, [(hexc('5a4833'), spray), (C, A)], hh, .02)

# ══════════════ речі, зняті згори (Blender) ══════════════
def bl_moss(S, rng):                                     # смуга моху 2,4 × 0,6 м: нерівна низька облямівка біля самої землі, вище — розсип дрібних подушечок; ліворуч і праворуч стикується
    import br3_tex_build as B; n = 2048; Y = (1 - (np.arange(n) + .5) / n)[:, None] * 2.4; hp = np.clip(.088 + .085 * S.fbm(n, 5, 5, 3) + .034 * S.fbm(n, 34, 4, 4), .012, .34); band = np.clip(.5 + (hp - Y) / .022, 0, 1); q = S.fbm(n, 26, 5, 5) * .62 + S.fbm(n, 90, 3, 6) * .45 + S.fbm(n, 5, 3, 7) * .5; up = np.clip(.5 + (q - .30 - 2.5 * Y) * .9, 0, 1) * (Y < .5)
    B.add_moss(S, rng, dict(ms=np.maximum(band * (.62 + .25 * np.clip(q + .6, 0, 1.4)), up * .85).astype('f4'), h=np.zeros((n, n), 'f4'), size=2.4), 80000, (.0024, .0072))
def twigs(S, rng, mat, k=7):                             # сухі гілочки: зламана вісь, сучки, кора
    out = []
    for q in range(k):
        V, F, C = [], [], []
        def tube(P_, r0, r1, c):
            m = len(P_); b = len(V); P_ = np.array(P_)
            for i, p in enumerate(P_):
                d = P_[min(i + 1, m - 1)] - P_[max(i - 1, 0)]; d /= np.linalg.norm(d); u = np.cross(d, [0, 0, 1.]); u /= max(np.linalg.norm(u), 1e-6); w = np.cross(u, d); rr = r0 + (r1 - r0) * i / (m - 1); s = rng.uniform(.8, 1.2)
                for j in range(6): t = j * math.pi / 3; V.append(p + (u * math.cos(t) + w * math.sin(t)) * rr); C.append(np.array(c) * s)
            for i in range(m - 1):
                for j in range(6): F.append([b + i * 6 + j, b + i * 6 + (j + 1) % 6, b + (i + 1) * 6 + (j + 1) % 6, b + (i + 1) * 6 + j])
        L = rng.uniform(.10, .26); a = 0.; p = np.array([-L / 2, 0, .004]); P_ = [p]; c = hexc(('4a3d30', '5d5042', '3b3027', '6b5d4c')[rng.integers(4)]); r = rng.uniform(.0016, .0034)
        for i in range(10): a += rng.normal(0, .16); p = p + np.array([math.cos(a), math.sin(a), 0]) * L / 10; P_.append(p)
        tube(P_, r, r * .45, c)
        for i in rng.integers(2, 9, rng.integers(1, 4)): s = rng.choice([-1, 1]); b_ = rng.uniform(.5, 1.0) * s; l = rng.uniform(.02, .08); d = np.array([math.cos(b_), math.sin(b_), rng.uniform(0, .25)]); tube([P_[i] + d * l * t for t in np.linspace(0, 1, 5)], r * .6, r * .25, c)
        out.append(S.mesh('twig%d' % q, np.array(V), np.array(F), mat, True, {'col': np.array(C)}, link=False))
    return out
def bl_leaves(S, rng, wall):
    import br3_tex_build as B; m = B.litter_mat(S); big = B.leaves(S, rng, m, 12, (.050, .082), ('9a8058', '7d6242', '69523a', 'a88f63', '8a7b50', '5a4836', '78624a', 'b09a6c')); sm = B.leaves(S, rng, m, 8, (.026, .042), ('a08a5a', '80684a', '64503c')); tw = twigs(S, rng, m); nd = B.needles(S, rng, m); h = 1.2
    def lay(src, n, sc, z, sp=1.):
        k = 0
        while k < n:
            x, y = rng.uniform(-.54, .54, 2)
            q = max(0., 1 - (y + .56) / (.62 * sp) + .15 * math.sin(x * 9)) if wall else max(0., 1 - (math.hypot(x, y) / (.56 * sp)) ** 1.6)
            if rng.random() > q: continue
            S.inst(src[rng.integers(len(src))], (x, y, z + rng.uniform(0, .012)), (rng.normal(0, .28), rng.normal(0, .28), rng.uniform(0, 6.28)), rng.uniform(*sc)); k += 1
    if wall: lay(nd, 120, (.8, 1.3), 0, .8); lay(tw, 16, (.6, 1.1), .001, .8); lay(sm, 90, (.8, 1.2), .002, .8); lay(big, 74, (.75, 1.1), .004, .8)
    else: lay(nd, 60, (.8, 1.3), 0); lay(tw, 9, (.6, 1.1), .001); lay(sm, 46, (.8, 1.2), .002); lay(big, 40, (.75, 1.1), .004)
def bl_paper(S, rng):                                    # аркуші: шкільний зошит, пожовкла сторінка, газета (сірі стовпчики без літер), конверт, картон; зім'яті, з рваними краями
    m = S.Sh('paper'); m.out(m.mul(m.attr('col', vec=True), m.noise(m.co(), 60, 4, torus=False) * .25 + .87), rough=.9)
    def sheet(w, h, c, kind, crump, tear, i):
        n, k = 96, 116; u, v = np.meshgrid(np.linspace(-.5, .5, n), np.linspace(-.5, .5, k)); x, y = u * w, v * h; z = np.zeros_like(x)
        for _ in range(11): a = rng.uniform(0, math.pi); d = x * math.cos(a) + y * math.sin(a) - rng.uniform(-.4, .4) * w; z += np.abs(d) * rng.uniform(-1, 1)
        z = (z - z.min()) / max(np.ptp(z), 1e-6) * (.002 + .034 * crump) + .001; z += (np.abs(u) * 2) ** 5 * (np.abs(v) * 2) ** 3 * rng.uniform(.002, .014); C = np.ones((k, n, 3)) * np.array(hexc(c)); C *= (1 - .07 * rng.random((k, n, 1))); C *= (1 - .10 * np.clip(np.gradient(np.gradient(z, axis=1), axis=1) * 900, -1, 1))[..., None]
        ph = rng.uniform(0, 6.28, 4); stain = np.clip(np.sin(x * 23 + ph[0]) * np.sin(y * 19 + ph[1]) + .4 * np.sin(x * 61 + ph[2]) * np.sin(y * 53 + ph[3]) - .35, 0, 1)[..., None]; C = C * (1 - stain * .8) + C * np.array([.70, .58, .42]) * stain * .8; ed = np.clip((np.maximum(np.abs(u), np.abs(v)) - .42) / .08, 0, 1)[..., None]; C *= 1 - ed * np.array([.14, .21, .31])
        if kind == 'news':
            col_ = ((np.abs(((u + .5) * 4) % 1 - .5) < .43) & (np.abs(v) < .44)); ln = (((v + .5) * 38) % 1 < .55); C[col_ & ln] *= .60; ph = (u > -.24) & (u < .24) & (v > .06) & (v < .34); C[ph] *= .42; hd = (np.abs(u) < .44) & (v > .36) & (v < .43); C[hd] *= .5
        if kind == 'book': g = (((v + .5) * 26) % 1 < .16); C[g] *= np.array([.80, .86, .98]); C[np.abs(u + .30) < .012] *= np.array([1., .55, .5])
        keep = np.ones((k, n), bool)
        if tear: t = v * math.cos(tear) - u * math.sin(tear); q = u * math.cos(tear) + v * math.sin(tear) + sum(rng.uniform(.4, 1) * a_ * np.sin(f_ * t + rng.uniform(0, 6.28)) for a_, f_ in ((.045, 7), (.026, 17), (.014, 41), (.009, 83), (.006, 160))); th = rng.uniform(.08, .26); keep = q < th; fr = np.clip(1 - (th - q) / .022, 0, 1)[..., None] * keep[..., None]; C = C * (1 - fr * .6) + np.array(hexc('cfcabd')) * fr * .6
        o = np.arange(k * n).reshape(k, n); f = np.stack([o[:-1, :-1], o[:-1, 1:], o[1:, 1:], o[1:, :-1]], -1); f = f[keep[:-1, :-1] & keep[1:, 1:]]; return S.mesh('sheet%d' % i, np.stack([x, y, z], -1).reshape(-1, 3), f.reshape(-1, 4), m, False, {'col': C.reshape(-1, 3)})
    L = [(.29, .40, 'a59d8a', 'news', .22, 0, (-.16, .13, .5)), (.165, .205, 'c6c2b4', 'book', .10, 0, (.25, .20, -.35)), (.165, .205, 'bfb9a6', 'book', .55, 0, (.02, -.23, 1.1)), (.15, .21, 'b8a883', '', .16, .8, (.36, -.12, 2.4)), (.22, .11, 'a78e63', '', .06, 0, (-.33, -.24, .25)), (.20, .27, '86694a', '', .05, 2.2, (.21, -.38, -.6)), (.15, .10, 'c2bdb0', '', .35, 1.2, (-.42, .34, 1.9)), (.09, .12, 'b9b3a2', 'book', .40, 3.6, (.08, .42, .3)), (.07, .09, 'c2bdb0', '', .5, .4, (.44, .40, 2.2)), (.06, .05, 'a59d8a', 'news', .4, 1.9, (-.06, -.45, .9)), (.16, .22, '9c9482', 'news', .30, 5.1, (-.20, -.05, 2.0))]
    for i, (w, h, c, kd, cr, te, (x, y, a)) in enumerate(L): ob = sheet(w, h, c, kd, cr, te, i); ob.location = (x, y, i * .004); ob.rotation_euler = (0, 0, a)
BL = {'moss': (2.4, 1024, bl_moss), 'leaves_a': (1.2, 512, lambda S, r: bl_leaves(S, r, False)), 'leaves_b': (1.2, 512, lambda S, r: bl_leaves(S, r, True)), 'paper': (1.2, 512, bl_paper)}
def run_bl(names):
    import br3_scan as S
    for nm in names:
        size, res, fn = BL[nm]; rng = S.begin(size, res * 2, 9 + len(nm), alpha=nm != 'moss'); fn(S, rng); q = S.maps(48, .05); f = lambda a: a.reshape(res, 2, res, 2, -1).mean((1, 3)).squeeze(); A = q['alpha']; w = A[..., None]; c = f(q['color'] * w) / np.maximum(f(A), 1e-4)[..., None]; h = f(q['height'] * A) / np.maximum(f(A), 1e-4); ao = f(q['ao'] * A) / np.maximum(f(A), 1e-4); a = f(A); x, y, cw, ch, m, _ = SHEET[nm]; top = res - ch * G
        put(nm, c=(c * (.35 + .65 * ao[..., None]) * (1.55 if nm == 'moss' else 1))[top:, :cw * G], a=a[top:, :cw * G], h=(np.clip(h * 1000 * dict(paper=.3, moss=1.).get(nm, .45), 0, 22) * np.clip((a - .05) * 3, 0, 1))[top:, :cw * G]); S.log(nm, 'покриття %.2f' % a.mean())

# ══════════════ складання ══════════════
def pack(px, dry):
    sys.path.insert(0, os.path.join(HERE, '..', 'tools')); import br3_tex_walls as W; from br3_scan import write; N = 8 * G; C = np.zeros((N, N, 3), F4); A = np.zeros((N, N), F4); Z = np.zeros((N, N), F4)
    for nm, (x, y, w, h, m, _) in SHEET.items():
        f = OUT + '/decal/%s.npz' % nm
        if not os.path.exists(f): print('нема', nm); continue
        q = dict(np.load(f)); c, a, z = q['c'], np.clip(q['a'], 0, 1), q['h']
        if nm in BL:                                     # речі лежать на поверхні: м'яка тінь довкола, для моху — ще й зелена пляма
            k = m * 1000 / (w * G); s = cv2.GaussianBlur(warp(a, -2 / k, -3 / k) if nm != 'moss' else a, (0, 0), 5 / k); sh = np.clip(s * 1.1, 0, 1) * (.55 if nm == 'moss' else .22)
            if nm == 'moss': T = Tile(2.4, 1024, 5); yy = ((np.arange(h * G) + .5) / (h * G))[:, None]; nz_ = T.nz(260, 5, 1)[-h * G:] * .09 + T.nz(60, 5, 2, gain=.62)[-h * G:] * .05; al = ss(.22, .92, yy + nz_ * 1.3) * .66; gr, gi = T.grains(9, 3, fill=.5, rmin=.05, rmax=.36); sp = ss(.25, .6, gr[-h * G:]) * ss(.30, .95, yy + nz_ * 1.4) * .7; tn = np.clip(.5 + .4 * T.nz(120, 4, 6)[-h * G:], 0, 1)[..., None]; L = [(lerp(np.array(hexc('474b2c'), F4), np.array(hexc('4d4632'), F4), tn), al), (hexc('54432f'), ss(.80, 1.12, yy + nz_ * .6) * .6), (hexc('66523a'), sp), (hexc('1c1d12'), sh * .8), (c, a)]
            else: L = [(hexc('17130f'), sh), (c, a)]
            c, a = mix(L); a = a * (win(w * G, h * G, .015) if nm != 'moss' else ss(0, .06, ((np.arange(h * G) + .5) / (h * G))[:, None]))
        C[y * G:(y + h) * G, x * G:(x + w) * G] = c; A[y * G:(y + h) * G, x * G:(x + w) * G] = a; Z[y * G:(y + h) * G, x * G:(x + w) * G] = z; L_ = c[a > .5]; print('%-14s %.2f×%.2f м, покриття %.2f, світлість %.3f, рельєф %.1f…%.1f мм' % (nm, m, m * h / w, a.mean(), lum(L_).mean() if len(L_) else 0, z.min(), z.max()))
    C = np.clip(C, .008, .6); c, a = C * A[..., None], A.copy(); F_, k = C.copy(), 2                     # під прозорим — колір найближчих непрозорих
    lv = [(c, a)]
    while lv[-1][1].shape[0] > 4: c, a = lv[-1]; n = c.shape[0] // 2; lv.append((c.reshape(n, 2, n, 2, 3).mean((1, 3)), a.reshape(n, 2, n, 2).mean((1, 3))))
    b = lv[-1][0] / np.maximum(lv[-1][1], 1e-4)[..., None]
    for c, a in lv[-2::-1]: b = cv2.resize(b, (c.shape[1], c.shape[0]), interpolation=cv2.INTER_LINEAR); t = np.clip(a * 6, 0, 1)[..., None]; b = b * (1 - t) + c / np.maximum(a, 1e-4)[..., None] * t
    C = b; Zn = np.clip(.5 + Z * .001 / DEPTH, 0, 1); M = OUT + '/master/decals'; write(M + '_color.png', srgb(C)); write(M + '_alpha.png', A); write(M + '_height.png', Zn, 16)
    def rgba(n): c = np.stack([cv2.resize(C[..., i] * A, (n, n), interpolation=cv2.INTER_AREA) for i in range(3)], -1); a = cv2.resize(A, (n, n), interpolation=cv2.INTER_AREA); f = np.stack([cv2.resize(C[..., i], (n, n), interpolation=cv2.INTER_AREA) for i in range(3)], -1); t = np.clip(a * 20, 0, 1)[..., None]; return np.dstack([W.u8(srgb(np.clip(c / np.maximum(a, 1e-4)[..., None] * t + f * (1 - t), 0, 1))), W.u8(a)])
    from PIL import Image; import io
    def av(x, q, **k): b = io.BytesIO(); Image.fromarray(x).save(b, 'AVIF', quality=q, speed=3, subsampling='4:2:0' if x.ndim == 3 else '4:0:0', **k); return b.getvalue()
    F = {}
    for n, s, q in ((px, '', 36), (px // 2, '-lite', 44)):
        x = rgba(n); z = W.u8(cv2.resize(Zn, (n // 2, n // 2), interpolation=cv2.INTER_AREA)); F['decals%s.avif' % s] = av(x, q); b = io.BytesIO(); Image.fromarray(x).save(b, 'WEBP', quality=q + 6, alpha_quality=70, method=6, exact=True); F['decals%s.webp' % s] = b.getvalue(); F['decals_h%s.avif' % s] = av(z, q); F['decals_h%s.webp' % s] = W.webp(z, 70)
    print(' · '.join('%s %.0f КБ' % (k, len(v) / 1024) for k, v in F.items()))
    if dry: return
    out = os.path.join(HERE, '..', 'public', 'br3'); [open(os.path.join(out, 'tex', k), 'wb').write(v) for k, v in F.items()]; R = {n: [x / 8, y / 8, (x + w) / 8, (y + h) / 8, m, round(m * h / w, 3), an] for n, (x, y, w, h, m, an) in SHEET.items()}
    p = os.path.join(out, 'tex', 'layers.json'); J = json.load(open(p, encoding='utf-8')); J['decals'] = dict(depth=DEPTH, px=px, rect=R); J['avif'] = sorted(set(J.get('avif', [])) | {'decals', 'decals-lite'}); open(p, 'w', encoding='utf-8', newline='\n').write(json.dumps(J, ensure_ascii=False, separators=(',', ':')))
    js = '/* build/decals.js — розкладка аркуша декалей tex/decals.webp|avif (пише blender/br3_tex_decals.py --pack, руками не правити).\n   назва: [u0, v0, u1, v1, ширина м, висота м, прив\'язка]; v0 — ВЕРХ картинки (рядок 0). Прив\'язка: top — верхній край під карниз чи підвіконня, bottom — нижній край до землі чи перемички, corner — лівий нижній кут до кута вікна, any — будь-де.\n   Колір — альбедо в sRGB, альфа — покриття (не помножена), decals_h — рельєф сірим: метри = (h − .5) · DEPTH. «moss» стикується сам із собою по горизонталі. */\nexport const DEPTH = %s;\nexport const DECALS = {\n%s\n};\n' % (DEPTH, ',\n'.join('  %s: %s' % (k, json.dumps(v)) for k, v in R.items())); open(os.path.join(out, 'build', 'decals.js'), 'w', encoding='utf-8', newline='\n').write(js)

# ══════════════ перегляд: кожна декаль на своєму матеріалі в справжньому розмірі, під косим сонцем ══════════════
BASE = {'moss': 'plasterl', 'leaves_a': 'soil', 'leaves_b': 'soil', 'paper': 'concrete', 'hole_brick': 'brick', 'hole_wood': 'planksp', 'hole_metal': 'seam', 'hole_soil': 'soil'}
def look(names, px, path):                               # px — ширина однієї картинки
    from br3_scan import read, write; cols = max(1, 1600 // px); T_ = []; M = OUT + '/master/'; C0, A0, Z0 = lin(read(M + 'decals_color.png')).astype(F4)[..., :3], read(M + 'decals_alpha.png').astype(F4), read(M + 'decals_height.png').astype(F4)
    A0 = A0[..., 0] if A0.ndim == 3 else A0; Z0 = Z0[..., 0] if Z0.ndim == 3 else Z0
    for nm in names:
        x, y, w, h, m, an = SHEET[nm]; b = next((v for k, v in BASE.items() if nm.startswith(k)), 'plasterl'); S_ = m * max(1, h / w) * 1.12; n = 1024; T = Tile(S_, n, 3)
        if b == 'soil': c = mulc(pal(H('5a4833', '6e5a42', '836d51', '93805f'), np.clip(.5 + .2 * T.nz(200, 6, 1, gain=.65), 0, 1)), np.exp(.14 * T.nz(9, 5, 2, gain=.75))); z = (T.nz(200, 6, 1) * 2 + T.nz(12, 5, 2, gain=.7) * .9) * .001; r = np.full((n, n), .95, F4)
        else:
            j = json.load(open(M + b + '.json')); k = S_ / j['size']; q = max(1, int(math.ceil(k))); f = lambda t: read(M + b + '_%s.png' % t).astype(F4); N2 = int(round(2048 * k)); g = lambda a: cv2.resize(np.tile(a, (q, q) + (1,) * (a.ndim - 2))[:N2, :N2], (n, n), interpolation=cv2.INTER_AREA if k > .5 else cv2.INTER_CUBIC)
            c, z, r = g(lin(f('color'))[..., :3]), g(f('height')) * (j['height_max'] - j['height_min']), g(f('rough')); r = r[..., 0] if r.ndim == 3 else r; z = z[..., 0] if z.ndim == 3 else z
        W_, H_ = int(m / S_ * n), int(m * h / w / S_ * n); x0, y0 = (n - W_) // 2, (n - H_) // 2; s = lambda a: cv2.resize(a[y * G:(y + h) * G, x * G:(x + w) * G], (W_, H_), interpolation=cv2.INTER_AREA if W_ < w * G else cv2.INTER_CUBIC); a = np.clip(s(A0), 0, 1); d = slice(y0, y0 + H_), slice(x0, x0 + W_)
        if an == 'bottom' and b != 'soil': z[y0 + H_:], c[y0 + H_:] = z[y0 + H_:] + .03, F4([.12, .10, .06])
        c[d] = lerp(c[d], s(C0), a); z[d] = z[d] * (1 - .6 * a) + z[d].mean() * .6 * a + (s(Z0) - .5) * DEPTH; I = B.relight(T, c, z, r)[:, 14:-14]; I[:12], I[-12:] = I[12], I[-13]; hh = int(round(px * (H_ + 2 * min(y0, 40)) / n)); e = max(0, y0 - 40); I = I[e:n - e]; I = cv2.resize(I, (px, max(1, int(round(px * I.shape[0] / n)))), interpolation=cv2.INTER_AREA); T_.append(I)
    rows = []; [rows.append(T_[i:i + cols]) for i in range(0, len(T_), cols)]; O = []
    for R in rows: H_ = max(t.shape[0] for t in R); O.append(np.concatenate([np.pad(t, ((0, H_ - t.shape[0] + 6), (0, 6), (0, 0)), constant_values=.12) for t in R] + [np.full((H_ + 6, 6 + px, 3), .12, F4)] * (cols - len(R)), 1))
    I = np.concatenate(O, 0); from PIL import Image; Image.fromarray((np.clip(I, 0, 1) * 255).astype('u1')).save(path, quality=92); print(path, I.shape)

if __name__ == '__main__':
    A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]; px = int(A[A.index('--px') + 1]) if '--px' in A else 1024; names = [a for a in A if not a.startswith('--') and not a.isdigit()]; al = not names or 'all' in names
    if bpy is not None: run_bl([n for n in BL if al or n in names])
    elif '--pack' in A: pack(px, '--dry' in A)
    elif '--look' in A: ns = [n for n in SHEET if al or any(n.startswith(k) for k in names)]; w_ = int(A[A.index('--w') + 1]) if '--w' in A else 400; ns = [n for n in ns if n != str(w_)]; look(ns, w_, OUT + '/view/_decals%s.jpg' % ('' if al else '_' + names[0]))
    else:
        for n, (fn, k) in D.items():
            if al or n in names: t = time.time(); fn(n, k); print('%-14s %.1f с' % (n, time.time() - t), flush=True)
