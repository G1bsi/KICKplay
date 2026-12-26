# br3_tex_build.py — «скани» будівельних матеріалів br3 (цегла, тиньк, дошки, шифер, черепиця, іржа, бетон, шпалери, підлоги…).
# Кожен матеріал: ліпимо рельєф (br3_tex_lib) → фарбуємо за рельєфом → справжня геометрія в Blender + дрібні 3D-шматки → знімок згори (br3_scan).
#   python blender/br3_tex_build.py [назви|all] [--n 2048] [--out тека] [--view]     ліплення й колір → <тека>/raw/<назва>.npz (--view: ще й швидкий знімок <тека>/view/<назва>.png)
#   bash …/bl.sh blender/br3_tex_build.py [назви|all] [--out тека]                     знімок геометрії → <тека>/master/<назва>_{color,height,normal,rough,ao}.png
#   python blender/br3_tex_build.py [назви|all] --look                                 готові знімки під низьким сонцем → view/m_<назва>.png
#   python tools/br3_tex_pack.py …                                                     зменшення й WebP для гри
import sys, os, math, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from br3_scan import ss, lerp, lin, srgb, hexc, bpy
if bpy is None:
    import cv2
    from br3_tex_lib import *
OUT = 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art/walls'
MATS = {}                                                # назва → (розмір плитки м, зерно, функція)
def mat(name, size, seed): return lambda fn: MATS.setdefault(name, (size, seed, fn)) and fn
MM = .001

# ══════════════ цегляна кладка ══════════════
def bricks(T, rows=32, cols=9, head=4, joint=11.5, s=0, spall=.10, chip=1., miss=1.6):
    """Кладка: щочетвертий ряд — тичком. Повертає висоту (м) і маски: id, d (мм від краю всередину), mortar, chip, spall, local p, q"""
    n, S, px = T.n, T.S, T.px; ch = S / rows; r0 = T.rng(s)
    X = T.x + T.nz(700, 2, s + 1) * 1.6 * MM + T.nz(26, 3, s + 2) * .55 * MM; Y = T.y + T.nz(900, 2, s + 3, asp=(1.5, .5)) * 2.0 * MM + T.nz(26, 3, s + 4) * .55 * MM
    row = np.floor(Y / ch).astype(int) % rows; hd = row % head == head - 1; nc = np.where(hd, cols * 2, cols); cw = S / nc
    sh = np.array([[0, .5, .0, .25][k % 4] + r0.normal(0, .018) for k in range(rows)], F4)[row]; u = X / cw + sh; c = np.floor(u).astype(int) % nc; bid = row * cols * 2 + c; NB = rows * cols * 2
    J = r0.standard_normal((NB, 12)).astype(F4); R = r0.random((NB, 12)).astype(F4); j = lambda k: J[:, k][bid]; rr = lambda k: R[:, k][bid]
    p = (u - np.floor(u) - .5) * cw - j(0) * 1.6 * MM; q = (Y / ch - np.floor(Y / ch) - .5) * ch - j(1) * .9 * MM; a = j(2) * .013; p, q = p + q * a, q - p * a          # місцеві координати цеглини, поворот
    A = (cw - joint * MM) / 2 - np.abs(j(3)) * 1.3 * MM; B = (ch - joint * MM) / 2 + j(4) * .8 * MM; rc = 2.5 * MM
    qx, qy = np.abs(p) - A + rc, np.abs(q) - B + rc; d = -(np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - rc) * 1000                # мм углиб від краю
    d += T.nz(60, 3, s + 5) * .8 * (1 + rr(1)) + T.nz(12, 4, s + 6, gain=.62) * .75
    # відколи по краях: 7 на цеглину
    cm = np.zeros((n, n), F4); cd = np.zeros((n, n), F4); ns = T.nz(14, 4, s + 7) * .22
    for k in range(7):
        C = r0.random((NB, 5)).astype(F4); side = C[:, 0]; t = C[:, 1] * 2 - 1; corner = C[:, 4] < .35; px_ = np.where(side < .5, np.where(corner, np.sign(t), t), np.sign(side - .75)); py_ = np.where(side < .5, np.sign(side - .25), np.where(corner, np.sign(t), t))
        rad = (2.2 + 15 * C[:, 2] ** 4 * chip) * (.35 + .65 * C[:, 3]); ex = (p - px_[bid] * A) * 1000 / (rad[bid] * 1.35); ey = (q - py_[bid] * B) * 1000 / rad[bid]; e = np.sqrt(ex * ex + ey * ey) + ns; m = np.clip(1 - e, 0, 1); dp = np.minimum(m * 2.2, 1) * rad[bid] * .42; cd = np.maximum(cd, dp); cm = np.maximum(cm, ss(0, .12, m))
    lev = j(5) * 1.5 + (p / A) * j(6) * .8 + (q / B) * j(7) * .5 - np.abs(rr(2) - .5) * 1.2 * ((p / A) ** 2 - .4)                                                          # виступ і перекіс лиця, мм
    R0 = 4.0 + 4.0 * rr(3); e = np.clip(d, 0, None); edge = -R0 * .8 * (1 - np.sqrt(np.clip(1 - np.clip(1 - e / R0, 0, 1) ** 2, 0, 1)))
    face = T.nz(34, 4, s + 8, gain=.6) * .42 + T.nz(7, 4, s + 9, gain=.75) * .24 * (.6 + .9 * rr(4)) + T.nz(40, 4, s + 10, asp=(5, .12)) * .16 * (rr(5) > .55) - .55 * ss(.7, 1.6, T.nz(24, 4, s + 26, ridged=True, asp=(1.6, .8))) * (rr(5) < .5)
    g1, _ = T.grains(6.5, s + 11, fill=.16); g2, _ = T.grains(3.2, s + 12, fill=.22); pit = np.maximum(g1 * np.clip(rr(6) * 1.6 - .6, 0, 1), g2 * .55 * np.clip(rr(7) * 1.5 - .3, 0, 1))
    ck = T.lines(T.walks(int(26 * S), (.03, .11), .004, s + 13, wander=.5, jag=.25), w=.8) * (rr(8) > .72)
    f = lev + edge + face - pit * 1.35 - cd - ck * 1.6
    sp = ss(.0, .25, T.nz(70, 4, s + 14) * .55 + (rr(9) < spall) * 1.6 - 1.05 - .5 * ss(12, 0, d) * 0); f -= sp * (4.6 + 1.5 * T.nz(22, 5, s + 15, gain=.62) + 2. * rr(10))
    # розчин: запалий, зернистий, місцями випав, місцями наплив на край цегли
    gs, gi = T.grains(3.4, s + 16, fill=.75, rmin=.25, rmax=.5); gb_, gbi = T.grains(8.5, s + 17, fill=.10); lo = T.nz(210, 3, s + 18); w = T.nz(28, 4, s + 19)
    mh = -5.6 + 1.9 * lo + 1.0 * w + .55 * T.nz(7, 4, s + 20, gain=.7) + gs * .55 + gb_ * 1.5 - 2.4 * np.exp(-(np.clip(d + 1.2, -9, 9) / 1.5) ** 2) * ss(-.6, .8, T.nz(60, 3, s + 21)); gone = ss(miss, miss + .28, T.nz(130, 5, s + 22, gain=.6)); mh -= gone * (7.5 + 3 * w)
    ov = ss(.75, 1.5, T.nz(95, 4, s + 23)) * (1 - gone); reach = ov * (4 + 5 * np.clip(T.nz(18, 3, s + 24) * .5 + .5, 0, 2)); film = ss(reach + .6, reach - .6, d) * ss(.02, .2, ov) * (d > 0); mh = lerp(mh, np.maximum(mh, -1.6 + .5 * w), ov)
    out = ss(.35, -.35, d); h = lerp(f, np.minimum(mh, f + 3), out); thick = np.clip(1.1 * film * np.clip((reach - d) / 5, 0, 1) ** .5, 0, 1.3); h = h + thick + film * T.nz(5, 3, s + 25) * .1
    return dict(h=h * MM, id=bid, d=d, out=np.maximum(out, film), joint=out, film=film, chip=cm * (1 - out), spall=sp * (1 - out), pit=pit, crack=ck, gone=gone * out, grain=gs, gid=gi, big=gb_, bid=gbi, p=p, q=q, A=A, B=B, rnd=R, nb=NB, r=rr)
def brick_color(T, K, s=50, pals=None):
    h, d, rr = K['h'], K['d'], K['r']; n = T.n
    P1 = H('4b3430', '634038', '76493c', '845443', '90604c', '9a6b55', 'a67d67') if pals is None else pals; r0 = T.rng(s); w = np.array([.08, .16, .24, .24, .16, .08, .04]); pick = r0.choice(7, K['nb'], p=w / w.sum()); alt = np.clip(pick + r0.choice([-2, -1, 1, 1], K['nb']), 0, 6)
    fl = ss(-.5, .9, T.nz(75, 4, s + 1) + (rr(0) - .5) * 1.4); C = lerp(P1[pick][K['id']], P1[alt][K['id']], fl * .75); C = mulc(C, np.exp((rr(1) - .5) * .30 + T.nz(26, 6, s + 2, gain=.68) * .12 + T.nz(3.4, 3, s + 3, gain=.8) * .085)); C = sat(C, .82 + .35 * rr(11))
    sg, si = T.grains(3.6, s + 4, fill=.20, rmin=.08, rmax=.42); C = over(C, pal(H('3f2f2b', '7a5344', 'b08b70', 'c2ab90'), si), sg * .34 * (.3 + .9 * rr(2))); dk, _ = T.grains(6.4, s + 5, fill=.10, rmin=.08); C = over(C, H('352826'), dk * .5)
    fresh = np.maximum(K['spall'], K['chip'] * .8); C = over(C, mulc(col(H('9c6450'), n), np.exp(T.nz(9, 5, s + 6, gain=.7) * .16)), fresh * (.30 + .35 * rr(3))); C = mulc(C, 1 - .45 * K['pit'] - .5 * K['crack'])
    mc = pal(H('7d766a', '958d80', 'a8a194'), .5 + .28 * T.nz(120, 4, s + 7)); mc = mulc(mc, np.exp(T.nz(10, 4, s + 8, gain=.7) * .11)); mc = over(mc, pal(H('544c45', '8b7f6c', 'b8b0a0', '6d675f'), K['gid']), K['grain'] * .5); mc = over(mc, pal(H('524e49', 'a89d8b', '7c6555'), K['bid']), K['big'] * .8)
    halo = ss(12, .5, d) * ss(-.6, 1.4, T.nz(55, 5, s + 9, gain=.6) + .3) * (1 - K['joint']); C = over(C, mc, halo * .45); wash = ss(.2, 1.8, T.nz(48, 5, s + 10, gain=.65) + (rr(7) - .5) * 2.2); C = over(C, mc, wash * .20)          # розчинний наліт на лиці
    C = lerp(C, mc, K['out'] * (1 - .25 * K['film'])); return C
def weather(T, C, h, s=80, dirt=1., dust=.35, soot=.35, salt=.4, green=.35, streak=.5, lite=1.):
    """Час і погода: бруд у западинах, пил на уступах, кіптява, висоли, водорості, патьоки"""
    c1, c2, c3 = T.cav(h, 3) / MM, T.cav(h, 11) / MM, T.cav(h, 40) / MM; N = T.nrm(T.b(h, 1.6)); b = T.nz(420, 6, s + 1, gain=.6); m = T.nz(60, 5, s + 2, gain=.65)
    C = mulc(C, np.exp(.07 * T.nz(900, 3, s + 12)))
    C = over(C, mulc(C, .42) * F4([1.0, .93, .86]), dirt * (ss(.2, 1.5, c1 + .12 * m) * .55 + ss(.5, 4.5, c2 + .35 * m) * .60)); C = mulc(C, 1 + .15 * ss(.15, .9, -c1) + .07 * ss(.3, 2.5, -c2))                                       # грані світліші
    if dust: led = ss(.10, .55, N[..., 1]); C = over(C, H('978a75'), dust * led * (.55 + .45 * ss(-1, 1, m)))
    if soot: sm = ss(-.3, 1.8, b + .55 * m); C = over(C, H('37312c'), soot * sm * .62)
    if salt: w = ss(1.0, 2.1, T.nz(170, 6, s + 3, gain=.62) + .4 * T.nz(24, 4, s + 4)); C = over(C, H('b5afa4'), salt * w * (.25 + .6 * ss(-.4, 1.2, T.nz(5, 3, s + 5) - 1.2 * ss(.1, .6, c1))))
    if streak: r = T.streaks(s + 6, 24, 800, .7); C = mulc(C, 1 - .30 * streak * r); C = over(C, H('4a4238'), .22 * streak * r); r = T.streaks(s + 14, 16, 420, 1.1); C = over(C, H('aaa395'), .30 * streak * lite * r)
    if green: C = over(C, H('464a36'), green * ss(.6, 1.9, T.nz(330, 5, s + 11, gain=.6) + .4 * m) * (.35 + .65 * ss(.0, 2., c2 + .4)))
    return C
@mat('brick', 2.4, 11)
def brick(T):
    K = bricks(T); C = brick_color(T, K); C = weather(T, C, K['h']); return dict(c=C, h=K['h'], r=np.clip(.90 + .04 * T.nz(6, 3, 91) + .04 * K['joint'], .6, 1))

# ══════════════ шари, що лущаться: побілка, фарба, тиньк ══════════════
def flakes(T, M, mm, s, k=.9, warp_=.35):
    """Лінія відшарування йде по межах «лусок» ~mm: повертає поле M, стале в межах луски (поріг береться від нього), і відстань до межі луски (мм)"""
    w = mm * MM * warp_; d, e, a, b = T.vor(mm, s, 1., (1, 1), T.nz(mm * .9, 4, s + 1) * w, T.nz(mm * .9, 4, s + 2) * w); return M + (a - .5) * k, e, b
def lost(T, F, th, soft=.05): return ss(th - soft, th + soft, F)
def edge_lift(T, m, mm, amt):                            # край шару, що відстає: піднятий на amt (м) у смузі mm біля втраченого місця
    return amt * np.clip(T.b(m, mm) * 2.2, 0, 1) * (1 - m)
@mat('brickw', 2.4, 12)
def brickw(T):
    K = bricks(T, spall=.07, miss=2.1); h0 = K['h']; B = weather(T, brick_color(T, K), h0, salt=.2, green=.1, soot=.2)
    c6, c14 = T.cav(h0, 6), T.cav(h0, 14); fill = h0 + np.clip(c6, 0, 3 * MM) * .75 + np.clip(c14, 0, 6 * MM) * .35; br = T.nz(60, 4, 201, asp=(3.2, .09)) * .10 + T.nz(75, 4, 202, asp=(.10, 3.)) * .07
    M = T.nz(330, 6, 203, gain=.6) * .62 + T.nz(46, 5, 204, gain=.65) * .55 + .55 * ss(.2, 2.2, -c14 / MM) - .45 * K['joint'] - .25 * ss(.5, 3, c14 / MM); F1, e1, b1 = flakes(T, M, 17, 205, 1.0); F2, e2, b2 = flakes(T, M, 9, 206, .7)
    m1 = lost(T, F1 * .6 + F2 * .4, .72, .05); m2 = lost(T, F1 * .6 + F2 * .4, 1.16, .06)                                                    # m1 — злущився верхній шар, m2 — аж до цегли
    hw = fill + (.75 + br) * MM; hu = fill * .5 + h0 * .5 + (.25 + br * .5) * MM; ck = T.cracks(21, 207, .45, .3, part=.35) * ss(-.9, .6, M) * (1 - m1)
    h = lerp(hw + edge_lift(T, m1, 2.2, .45 * MM) - ck * .5 * MM, lerp(hu + edge_lift(T, m2, 2., .25 * MM), h0, m2), m1)
    W = pal(H('a8a294', 'bdb8ab', 'c9c5b9', 'cdcabf'), .62 + .22 * T.nz(260, 5, 208) + .10 * T.nz(12, 4, 209)); W = mulc(W, 1 + .05 * br * 5 * .3); U = mulc(pal(H('8f8674', 'a49b88', 'b0a893'), .5 + .3 * T.nz(90, 5, 210)), np.exp(.08 * T.nz(6, 3, 211)))
    thin = ss(.1, 1.5, T.nz(120, 5, 212, gain=.65) + .5 * ss(0, 2, -c14 / MM)); W = over(W, B * .55 + .22, thin * .30); C = lerp(W, lerp(over(U, B, .22), over(B, H('b3ada1'), .16 + .30 * ss(.2, 1.6, T.nz(8, 4, 213, gain=.7) + .3 * T.nz(60, 3, 214)) ), m2), m1); C = mulc(C, 1 - .55 * ck)
    C = weather(T, C, h, s=230, dirt=.8, dust=.25, soot=.30, salt=0, green=.35, streak=1.1); return dict(c=C, h=h, r=np.clip(.93 - .03 * (1 - m1), .5, 1))
@mat('plasterl', 3.0, 14)
def plasterl(T): return plaster(T, dmg=0., dirt=0.)
@mat('plaster', 3.0, 13)
def plaster(T, dmg=1., dirt=1., field=None):              # field — своя карта руйнування замість випадкової (σ; > 1.42 накривка впала, > 1.95 видно цеглу): так ліпляться декалі
    n = T.n; K = bricks(T, rows=max(4, round(T.S / .3) * 4), cols=max(2, round(T.S / .273)), spall=.12, miss=1.2, s=300); zb = K['h'] / MM - 17; B = weather(T, brick_color(T, K, 350), K['h'], s=380, salt=.6, green=0, soot=.10, streak=0)
    # тиньк: ґрунтовий шар із піску й вапна, зверху — накривка 5 мм, хвиляста від кельми, на ній — вапняна фарба
    g, gi = T.grains(3.0, 304, fill=.8, rmin=.2, rmax=.5); g2, g2i = T.grains(7., 305, fill=.34); sand = T.nz(6, 4, 306, gain=.85); arc = T.nz(170, 4, 302, gain=.6, asp=(2.2, .55))
    top = T.nz(480, 3, 301) * 1.6 + arc * .75 + T.nz(40, 3, 303, asp=(2.6, .5)) * .22 + g * .34 + sand * .13 - .5 * ss(1.2, 1.9, T.nz(26, 4, 307, ridged=True, asp=(3., .45))) - .9 * T.grains(9, 320, fill=.05)[0]
    und = T.nz(480, 3, 301) * 1.3 - 5.6 + g * .5 + g2 * 1.3 + sand * .45 + T.nz(50, 5, 308, gain=.65) * 1.1
    q0 = T.nz(560, 4, 309) * .55 + T.nz(190, 4, 321) * .52 + T.nz(60, 4, 310, gain=.65) * .30; Q = q0 / .8 if field is None else field + q0 * .45; F1, e1, b1 = flakes(T, Q, 42, 311, .55, .5); F2, _, _ = flakes(T, Q, 12, 312, .5, .5); G = F1 * .6 + F2 * .4 if field is None else F1 * .8 + F2 * .2; lite = 1. if field is None else .35                              # на декалі край спокійніший
    t1 = 1.42 if dmg else 9.; m1 = lost(T, G, t1, .03); m2 = lost(T, G + .14 * T.nz(24, 4, 313), 1.95 if dmg else 9., .08); near = ss(t1 - .67, t1 - .02, Q)                                             # m1 — накривка впала, m2 — видно цеглу
    kc = 3 if dmg else 2; LL = [T.walks(kc, (.9, 1.9), .012, 314, wander=.20, ang=1.35, spread=.35, branch=1.5), T.walks(kc, (.7, 1.6), .012, 315, wander=.22, ang=.12, spread=.3, branch=1.5)]; L = LL[0] + LL[1]; L2 = T.walks(38, (.06, .34), .008, 325, wander=.28, branch=.8)
    c1 = T.crk(L, 1.7, 316); c2 = T.crk(L2, 1., 326) * .75; c3 = T.cracks(170, 317, .55, .30, part=.35 if dmg else 1.0, oct=5) * .75; c4 = T.cracks(40, 318, .5, .34, part=-9) * ss(.75, 1.5, Q) * lite; ck = np.maximum.reduce([c1, c2, c3, c4]) * (1 - m1)
    # фарба (0.35 мм) лущиться дрібними лусками до сірого тиньку
    pq = T.nz(300, 5, 340, gain=.62) * .62 + T.nz(42, 5, 341, gain=.66) * .5 + .45 * near + .35 * ss(.1, .6, -T.cav(top, 9)); FP, _, _ = flakes(T, pq, 15, 342, .8, .4); FQ, _, _ = flakes(T, pq, 6, 343, .7, .4); FP = FP * .55 + FQ * .45; mp = lost(T, FP, .72 if dmg else 1.35, .05) * (1 - m1)
    blis = near * (1 - m1); paint = (1 - mp) * (.38 + .06 * T.nz(50, 4, 344, asp=(.12, 3))) + edge_lift(T, mp, 1.8, .22)
    h = lerp(top + paint + blis * (1.4 + .6 * T.nz(60, 3, 319)) + edge_lift(T, m1, 7, 1.2 * lite) - ck * 2.6, und, m1); ed = T.b(m2, 8); und2 = und - 7 * np.clip(ed * 1.7 - .1, 0, 1) * (1 - m2); h = lerp(lerp(h, und2, m1), np.maximum(zb, und - 15), m2)
    # колір
    Pc = pal(H('9d9484', 'aaa293', 'b5ad9f', 'bdb6a9') if dirt else H('aba292', 'b9b1a2', 'c4bcae', 'cac3b6'), .58 + .20 * T.nz(700, 5, 330, gain=.55) + .07 * T.nz(26, 4, 331)); Pc = mulc(Pc, np.exp(.03 * T.nz(4, 3, 332, gain=.8)))
    raw = pal(H('807868', '968d80', 'a89f91'), .5 + .25 * T.nz(120, 5, 334)); raw = over(raw, pal(H('5f564c', '9b907f', 'c0b7a8', '7b7266'), gi), g * .42); raw = mulc(raw, np.exp(.06 * sand)); C = lerp(over(Pc, raw, .10 + .22 * ss(.2, 1.4, pq)), raw, mp * .88)
    U = pal(H('6d6256', '83786a', '948a7c'), .5 + .28 * T.nz(60, 5, 335)); U = over(U, pal(H('554c42', '9c9180', '716656', 'b5ab9b'), g2i), g2 * .6); U = over(U, pal(H('5f564c', '9b907f', 'c0b7a8', '7b7266'), gi), g * .45); U = mulc(U, np.exp(.07 * sand)); C = lerp(C, U, m1); C = lerp(C, over(B, U, .30), m2)
    C = mulc(C, 1 - .68 * ck); C = over(C, H('5f5547'), .55 * np.clip(T.b(ck, 3) * 1.6, 0, 1) * ss(-.3, 1, T.nz(80, 3, 323))); C = over(C, H('c4bcad'), .5 * ss(.03, .5, T.b(m1, 1.8)) * (1 - m1))                          # тріщини брудні, свіжий злам світлий
    C = weather(T, C, h * MM, s=350, dirt=.8, dust=.30, soot=.40, salt=.12, green=.16, streak=.75) if not dirt else weather(T, C, h * MM, s=350, dirt=1., dust=.24, soot=.85, salt=.10, green=.42, streak=1.9, lite=.6); r = np.clip(.90 + .05 * np.maximum(m1, mp), .5, 1); return dict(c=C, h=h * MM, r=r) if field is None else dict(c=C, h=h, r=r, m1=m1, m2=m2, mp=mp, ck=ck, top=top, near=near)

# ══════════════ дерево ══════════════
def boards(T, nb, s=0, gap=4., joints=.35, wv=.10):
    """Дошки вздовж Y: id, p (м від осі), A (пів-ширина), d (мм від краю всередину), yj — відстань до торця (м)"""
    r = T.rng(s); w = 1 + r.normal(0, wv, nb); w = w / w.sum() * T.S; x0 = np.concatenate([[0], np.cumsum(w)]); X = np.broadcast_to(T.x + T.nz(900, 3, s + 1, asp=(.3, 1)) * .9 * MM, (T.n, T.n)) % T.S; i = np.clip(np.searchsorted(x0, X, 'right') - 1, 0, nb - 1)
    p = X - (x0[i] + x0[i + 1]) / 2; A = (w[i] - gap * (.55 + .9 * r.random(nb)[i]) * MM) / 2; hasj = (r.random(nb) < joints)[i]; yj = (r.random(nb) * T.S)[i]; y2 = (.40 + .22 * T.rng(s + 77).random(nb))[i] * T.S; E = lambda y0: np.abs((T.y - y0 + T.S / 2) % T.S - T.S / 2); e = np.where(hasj, np.minimum(E(yj), E(yj + y2)), 9.); after = hasj & (((T.y - yj) % T.S) < y2)   # два торці на плитку: там, де міняється дошка, є і щілина
    bid = i + nb * after; d = np.minimum(A - np.abs(p), e - .0014) * 1000; d = d + (T.nz(24, 4, s + 2, asp=(.35, 2.2)) * .55 + T.nz(160, 3, s + 3, asp=(.3, 1.6)) * .5); R = r.random((nb * 2, 24)).astype(F4); return dict(id=bid, col=i, p=p.astype(F4), A=A.astype(F4), d=d.astype(F4), e=e.astype(F4), R=R, r=lambda k: R[:, k][bid], nb=nb)
def grain(T, K, s=0, ring=3.4, knots=1.3, wild=1.):
    """Річні кільця на розпилі кожної дошки: ph — фаза, lw — пізня деревина 0..1, kn — сучок, kd — відстань до нього (мм), fib — волокна σ"""
    p, r = K['p'], K['r']; N = K['nb'] * 2; q = T.rng(s + 5); y = T.y; w1 = T.nz(1000, 3, s + 1, asp=(.5, 1)); w2 = T.nz(260, 4, s + 2, asp=(.5, 1.8), gain=.55); sh = r(0)
    # уздовж дошки серцевина то ближче, то далі — звідси «арки» на площинних дошках
    wob = take(np.broadcast_to(T.nz(700, 4, s + 3, gain=.45)[:, :1], (T.n, T.n)), np.zeros_like(p), y / T.S + sh); wob2 = take(np.broadcast_to(T.nz(520, 4, s + 4, gain=.45)[:, 1:2], (T.n, T.n)), np.zeros_like(p), y / T.S + r(1))
    cx = (r(2) - .5) * .13; cz = .012 + .085 * r(3) ** 1.5 + wob * .016 * wild; rad = np.hypot(p - cx - wob2 * .006, cz) + (w2 * .9 + w1 * .5) * MM * .8
    kd = np.full(p.shape, 1e3, F4); kr = np.ones(p.shape, F4); nk = q.poisson(knots, N)
    for k in range(5):
        on = (k < nk)[K['id']]; kx, ky, rr = q.uniform(-.38, .38, N), q.uniform(0, T.S, N), (5 + 11 * q.random(N) ** 1.6); W = K['A'] * 2; dy = (y - ky[K['id']] + T.S / 2) % T.S - T.S / 2; ex = (p - kx[K['id']] * W) * 1000; ey = dy * 1000; R_ = rr[K['id']]
        dd = np.hypot(ex, ey * .80) + T.nz(14, 3, s + 6 + k) * .7; bend = np.exp(-(np.hypot(ex, ey * .42) / (R_ * 1.9)) ** 2); rad = rad + on * bend * R_ * MM * 1.15 * np.where(q.random(N) < .5, 1, -1)[K['id']]; m = on & (dd / R_ < kd / kr); kd = np.where(m, dd, kd); kr = np.where(m, R_, kr)
    rg = ring * (.7 + .8 * r(4)); ph = rad * 1000 / rg + .35 * T.nz(420, 3, s + 11, asp=(.4, 2)); ph = ph + .28 * np.sin(ph * .9 + r(5) * 6); gx = np.hypot(np.roll(ph, -1, 1) - ph, np.roll(ph, -1, 0) - ph); t = ph - np.floor(ph); fade = 1 - ss(.22, .55, gx); lw = ss(.35, .92, t) * (1 - ss(.93, 1., t)) * fade + .30 * (1 - fade)
    kn = 1 - ss(.85, 1.06, kd / kr); kph = kd / 1.9; klw = .5 + .5 * np.cos(kph * 6.283); lw = lerp(lw, klw * .6 + .2, kn)
    fib = take(T.nz(5.5, 4, s + 12, gain=.72, asp=(.42, 26)), T.x / T.S + r(6), y / T.S + r(7)); fine = take(T.nz(2.2, 2, s + 13, gain=.8, asp=(.6, 30)), T.x / T.S + r(8), y / T.S + r(9)); return dict(lw=lw, ph=ph, kn=kn, kd=kd, kr=kr, halo=np.exp(-np.clip(kd - kr, 0, None) / (kr * .9)) * (1 - kn), fib=fib, fine=fine)
def checks(T, K, s, mm=11, ln=420, th=1.9, soft=.55):    # усихання: довгі тріщини, що сходять нанівець, строго вздовж волокон кожної дошки
    a = T.nz(mm, 3, s, asp=(.55, ln / mm), gain=.55) * .85 + T.nz(ln * .5, 3, s + 1, asp=(.12, 1.)) * .5; a = warp(a, T.nz(200, 3, s + 2, asp=(.25, 1.4)) * 2.2 * MM / T.px, 0); a = take(a, T.x / T.S + K['r'](16), T.y / T.S + K['r'](17)); return ss(th, th + soft, a)
def nails(T, K, rows, s, rad=3.8, inset=.022):
    """Цвяхи: по 2 на дошку в рядах rows (м). Повертає (відстань до центра мм, вектор вниз від цвяха мм, випадкове цвяха)"""
    r = T.rng(s); D = np.full((T.n, T.n), 1e3, F4); DY = np.zeros_like(D); DX = np.zeros_like(D); RR = np.zeros_like(D); nb = K['nb']
    for yy in rows:
        for sg in (-1, 1):
            jx, jy, q, ok = r.normal(0, 3.5, nb), r.normal(0, 7, nb), r.random(nb), r.random(nb) > .10; c = K['col']; ex = (K['p'] - sg * (K['A'] - inset)) * 1000 - jx[c]; ey = (((T.y - yy + T.S / 2) % T.S) - T.S / 2) * 1000 - jy[c]; dd = np.where(ok[c], np.hypot(ex, ey), 1e3); m = dd < D; D = np.where(m, dd, D); DY = np.where(m, ey, DY); DX = np.where(m, ex, DX); RR = np.where(m, q[c], RR)
    return D, DX, DY, RR
def wood_h(T, K, G, s, cup=1.0, lev=1.3, ridge=.30, R0=2.2):   # рельєф дошки, мм
    r = K['r']; u = K['p'] / K['A']; e = np.clip(K['d'], 0, None); return (r(10) - .5) * 2 * lev + cup * (r(11) - .35) * 2 * (u * u - .35) + u * (r(12) - .5) * 1.2 + ridge * (G['lw'] - .4) + .16 * G['fib'] * ridge / .3 + .08 * G['fine'] - R0 * (1 - np.sqrt(np.clip(1 - np.clip(1 - e / R0, 0, 1) ** 2, 0, 1))) + G['kn'] * .5 + T.nz(300, 3, s, asp=(.4, 1.2)) * .5
def old_wood(T, K, G, s, green=.16, mold_=.6, warm_=.5):   # колір сірого вивітреного дерева
    r, d = K['r'], K['d']; b = pal(H('625d57', '7a756d', '8c867d', '9a948a'), np.clip(.5 + (r(14) - .5) * .9 + .16 * T.nz(260, 4, s, asp=(.3, 2)), 0, 1)); warm = ss(.2, 1.7, T.nz(320, 5, s + 1, asp=(.35, 2.2), gain=.6) + (r(15) - .5) * 2.4); b = over(b, H('72604c'), warm * warm_)
    C = mulc(b, np.exp(-.42 * (G['lw'] - .35) + .15 * G['fib'] + .13 * G['fine'] + .05 * T.white(s + 9, .5))); C = over(C, H('463729'), G['kn'] * .62); C = over(C, H('54442f'), G['halo'] * .3)
    mold = ss(.45, 2.0, T.nz(70, 6, s + 2, asp=(.30, 3.), gain=.7) + .6 * T.nz(700, 3, s + 3) + .30 * G['fib']); C = over(C, H('2e2a27'), mold * mold_); C = over(C, H('aea89e'), .32 * ss(.7, 2.2, T.nz(22, 5, s + 4, asp=(.10, 8), gain=.75) - mold))
    return over(C, H('474a38'), green * ss(.7, 2.1, T.nz(420, 5, s + 7, gain=.6) + .3 * T.nz(30, 4, s + 8, asp=(.4, 2)) + .5 * ss(8, 0, d)))
def rust_nails(T, C, D, DX, DY, NR, hd, s, k=1.):          # іржавий слід і чорний патьок під цвяхом
    st = np.exp(-np.abs(DX + .02 * DY * T.nz(120, 2, s)) / (2.0 + .030 * np.clip(DY, 0, None))) * np.exp(-np.clip(DY, 0, None) / (40 + 120 * NR)) * (DY > -3); C = over(C, H('2b2624'), k * st * .60 * (.3 + .7 * NR)); C = over(C, H('4e3022'), k * np.exp(-(np.clip(D - 3, 0, 99) / 4.5) ** 2) * .7); return over(C, mulc(col(H('3f2c23'), T.n), np.exp(.2 * T.nz(3, 2, s + 1))), hd)
@mat('planks', 2.0, 21)
def planks(T):
    K = boards(T, 14, 1, gap=5.5); G = grain(T, K, 10); r, d = K['r'], K['d']; out = ss(.25, -.35, d)
    ck = np.maximum(checks(T, K, 30, 13, 520, 2.0 - .5 * r(13)), .6 * checks(T, K, 33, 7, 160, 2.0 - .4 * r(13), .8)); ck = np.maximum(ck, checks(T, K, 36, 9, 240, 1.2, .5) * ss(.22, .02, K['e'])) * (1 - out)
    h = wood_h(T, K, G, 40, 1.6, 1.9, .36, 3.0) - ck * 3.4 - .9 * ss(.9, 1.8, T.nz(60, 4, 41, asp=(.25, 3))) * (1 - G['lw']) + T.nz(9, 4, 42, asp=(.5, 5), gain=.7) * .10; D, DX, DY, NR = nails(T, K, (.36, 1.36), 45); hd = ss(4.0, 3.5, D); h = h - 1.4 * np.exp(-(D / 7.5) ** 2) * (1 - hd) + hd * (.5 - .012 * D ** 2); h = lerp(h, -22 + 2 * T.nz(20, 3, 46), out)
    C = old_wood(T, K, G, 50); C = mulc(C, 1 - .80 * ck); C = rust_nails(T, C, D, DX, DY, NR, hd, 65); c2 = T.cav(h * MM, 9) / MM; C = over(C, H('2b2723'), .8 * ss(1.0, 6, c2)); C = lerp(C, col(H('1c1a17'), T.n), out); C = over(C, H('8a8272'), .22 * ss(.15, .5, T.nrm(T.b(h * MM, 1.5))[..., 1]))
    return dict(c=C, h=h * MM, r=np.clip(.90 - .05 * G['lw'], .5, 1))
@mat('planksp', 2.0, 22)
def planksp(T):
    K = boards(T, 15, 1, gap=2.2, joints=.25, wv=.03); G = grain(T, K, 10); r, d = K['r'], K['d']; out = ss(.2, -.3, d); ck = np.maximum(checks(T, K, 30, 12, 420, 2.2 - .4 * r(13)), .5 * checks(T, K, 33, 6, 130, 2.2, .8)) * (1 - out)
    hb = wood_h(T, K, G, 40, .9, .9, .30, 4.2) - ck * 3.0; D, DX, DY, NR = nails(T, K, (.45, 1.45), 45, inset=.03); hd = ss(3.6, 3.1, D); hb = hb - 1.0 * np.exp(-(D / 7) ** 2)
    # фарба: три шари, сіточка вздовж волокон, лусочки з загнутими краями
    M = T.nz(520, 5, 201, asp=(.8, 1.3), gain=.6) * .48 + T.nz(64, 5, 202, asp=(.4, 2.4), gain=.68) * .62 + (r(14) - .5) * 1.0 + .55 * ss(9, 0, d) + .9 * np.exp(-(D / 11) ** 2) + .7 * ck + .35 * G['kn'] + .5 * ss(.10, 0, K['e']) + .22 * G['lw']
    w = 3.2 * MM; d1, e1, a1, b1 = T.vor(9, 203, 1., (.62, 3.4), T.nz(9, 4, 204, asp=(.7, 2)) * w * .35, T.nz(9, 4, 205, asp=(.7, 2)) * w); _, _, a2, _ = T.vor(4.2, 206, 1., (.7, 2.6), T.nz(5, 3, 207) * w * .3, 0); F = M + (a1 - .5) * 1.0 + (a2 - .5) * .45; m1 = lost(T, F, .80, .05); m2 = lost(T, F, 1.12, .05); alli = np.clip(.5 + (.55 * T.px * 1000 + .18 - e1 * .5) / (T.px * 1000), 0, 1) * ss(-.7, .7, M) * (1 - m1)
    curl = edge_lift(T, m1, 1.6, .55); h = lerp(hb * .92 + .55 + curl - alli * .45 - .5 * ss(.0, 1, ck) + .05 * T.nz(30, 4, 208, asp=(.12, 6)), lerp(hb * .97 + .22 + edge_lift(T, m2, 1.2, .2), hb, m2), m1); h = lerp(h, -9 + 1.5 * T.nz(20, 3, 46), out)
    top = pal(H('64736f', '71807a', '7f8c84', '8d978e'), .5 + .24 * T.nz(420, 4, 209) + .10 * T.nz(24, 4, 210, asp=(.3, 3))); top = mulc(top, np.exp(.05 * T.nz(5, 4, 211, asp=(.3, 5), gain=.8))); top = over(top, H('a7aba1'), .35 * ss(.4, 1.9, T.nz(130, 5, 212, asp=(.5, 1.5), gain=.65)))      # крейдування на сонці
    old = mulc(pal(H('6d5f45', '8a7d61', '9c9076'), .5 + .3 * T.nz(60, 4, 213, asp=(.4, 2))), np.exp(.10 * T.nz(5, 3, 214))); W = mulc(old_wood(T, K, G, 220, 0, .45, .7), 1 - .78 * ck); C = lerp(mulc(top, 1 - .5 * alli), lerp(old, W, m2), m1); C = over(C, H('bfc0b4'), .5 * ss(.06, .5, T.b(m1, 1.0)) * (1 - m1))
    C = rust_nails(T, C, D, DX, DY, NR, hd * np.maximum(m1, .35), 230, .8); C = lerp(C, col(H('201d1a'), T.n), out); C = weather(T, C, h * MM, s=240, dirt=.75, dust=.22, soot=.30, salt=0, green=.14, streak=.9)
    return dict(c=C, h=h * MM, r=np.clip(lerp(.62 + .10 * ss(-1, 1.5, T.nz(90, 4, 250)), .92, np.maximum(m1, out)), .3, 1))

# ══════════════ покрівлі: лишайник, мох, іржа ══════════════
def lichen(T, mm, s, fill=.3, rough=.5):                 # плями лишайника: зернистий рваний край, у центрі часто вже вивалився: (маска, 0 центр…1 край, випадкове)
    d, _, a, b = T.vor(mm, s, 1., wx=T.nz(mm * .6, 4, s + 1, gain=.7) * mm * MM * .14 * rough * 2, wy=T.nz(mm * .6, 4, s + 2, gain=.7) * mm * MM * .14 * rough * 2); r = mm * (.05 + .40 * a ** 2.6); q = d / r; gr = T.nz(3.6, 3, s + 3, gain=.85); clump = ss(-.6, .9, T.nz(mm * 6, 3, s + 4))
    m = ss(1.16, .62, q + .26 * gr + .22 * T.nz(mm * .2, 4, s + 5, gain=.7)) * (b < fill * 1.5 * clump) * (1 - .55 * ss(.55, .1, q) * (a > .5)); return m, np.clip(q, 0, 1.2), a
def moss(T, M, s, hmm=6.):                               # подушечки моху за маскою M (0..1): (маска, висота мм, колір)
    d, _, a, b = T.vor(13, s, 1., wx=T.nz(9, 3, s + 1) * 1.4 * MM, wy=T.nz(9, 3, s + 2) * 1.4 * MM); d2, _, a2, _ = T.vor(5, s + 3, 1.); F = M + (a - .5) * .5 + (a2 - .5) * .25 + .10 * T.nz(5, 3, s + 4); m = ss(.46, .56, F); dome = np.clip(F - .42, 0, .8) * 1.5; fz = T.nz(2.2, 3, s + 5, gain=.85)
    h = m * (hmm * np.minimum(dome, 1) * (.55 + .45 * np.sqrt(np.clip(1 - (d / 9) ** 2, 0, 1))) + .55 * fz + .8 * np.sqrt(np.clip(1 - (d2 / 3.4) ** 2, 0, 1))); C = pal(H('23271a', '363b22', '4b4d2b', '625f38', '7a6f48'), np.clip(.36 + .13 * fz + .30 * (a - .5) + .20 * T.nz(120, 3, s + 6) + .16 * (dome - .5), 0, 1)); return m, h, C
RUST = ('271f1b', '35261f', '4a3226', '5f412d', '765039', '8b6c50')
def rust_col(T, s, u=.5, k=1.):                          # іржа: дрібна строкатість від темної окалини до вохри
    v = u + k * (.13 * T.nz(90, 5, s, gain=.65) + .15 * T.nz(11, 5, s + 1, gain=.8) + .04 * T.white(s + 2, .6)); return pal(H(*RUST), np.clip(v, 0, 1))
@mat('slate', 2.2, 31)
def slate(T):
    """Хвилястий азбестоцемент: 20 хвиль по 110 мм, листи 5 хвиль × 1,1 м, другий ряд зсунуто"""
    S = T.S; pt = S / 20; r0 = T.rng(1); nz = T.nz; row0 = np.floor(T.y / 1.1).astype(int) % 2
    ye = nz(130, 5, 2, gain=.62, asp=(1, .5)) * 1.7 + ss(1.1, 2.2, nz(120, 4, 3, asp=(1.2, .8))) * 26 + ss(1.9, 2.6, nz(230, 3, 4)) * 50                                                          # щербатий нижній край, мм
    v = T.y - ye * MM * -1; row = np.floor(v / 1.1).astype(int) % 2; fv = (v / 1.1) % 1; shx = np.where(row == 0, .37, .37 + 2.5) * pt + nz(300, 3, 5, asp=(.4, 1.6)) * 1.0 * MM; u = (T.x - shx) / (5 * pt); c = np.floor(u).astype(int) % 4; fu = u - np.floor(u); sid = row * 4 + c; J = r0.standard_normal((8, 8)).astype(F4); R = r0.random((8, 8)).astype(F4)
    ph = (T.x + J[:, 0][sid] * 1.2 * MM + (fv - .5) * J[:, 1][sid] * 2.2 * MM) / pt * 2 * math.pi; w = np.cos(ph); wave = 14 * (w + .10 * np.cos(2 * ph)); val = .5 - .5 * w                                                                                       # val: 1 у западині
    dl = (1 - fv) * 1100; ds = (1 - fu) * 5 * pt * 1000; h = wave + fv * 7.0 + fu * 5.6 + J[:, 2][sid] * 1.2 + J[:, 3][sid] * (fu - .5) * 2 + nz(500, 3, 6) * 1.6 - 1.6 * (1 - ss(0, 3.2, dl)) - 1.4 * (1 - ss(0, 2.6, ds)); edge = np.minimum(dl, ds)
    fibL = [];
    for k in range(5200): p = r0.uniform(0, S, 2); a = r0.normal(math.pi / 2, .9); l = r0.uniform(.004, .022); fibL.append(np.array([p, p + [math.cos(a) * l * .5, math.sin(a) * l * .5] + r0.normal(0, .0012, 2), p + [math.cos(a) * l, math.sin(a) * l]]))
    fb = T.lines(fibL, w=.9, val=list(r0.uniform(.3, 1, len(fibL)))); pits, _ = T.grains(4.2, 7, fill=.20); g, gi = T.grains(2.6, 8, fill=.7); fz = nz(6, 4, 9, gain=.8); wet = ss(-.4, 1.6, nz(330, 5, 10, gain=.6) + .8 * val); micro = .16 * fb * wet + .13 * g + .10 * fz - .55 * pits * wet - .5 * ss(1.4, 2.2, nz(40, 5, 11, gain=.65)) * wet
    ck = T.crk(T.walks(4, (.35, .9), .012, 12, wander=.16, ang=1.4, spread=.5, branch=.8), 1.4, 13, amp=2.2) * (R[:, 4][sid] > .45); h = h + micro - 3.2 * ck
    # цвяхи з шайбами на гребенях
    D = np.full((T.n, T.n), 1e3, F4); DY, DX = D * 0, D * 0
    for i in range(8):
        rr, cc = i // 4, i % 4
        for kx, ky in ((1, 1010), (4, 1005), (1, 330), (4, 345)):
            if r0.random() < .12: continue
            x0 = (.37 + (2.5 if rr else 0) + cc * 5 + 0) * pt; x1 = round((x0 / pt + kx)) * pt + r0.normal(0, 3) * MM; y1 = rr * 1.1 + (ky + r0.normal(0, 14)) * MM; ex = ((T.x - x1 + S / 2) % S - S / 2) * 1000; ey = ((T.y - y1 + S / 2) % S - S / 2) * 1000; q = np.hypot(ex, ey); m = q < D; D = np.where(m, q, D); DX = np.where(m, ex, DX); DY = np.where(m, ey, DY)
    ws = ss(9.6, 9., D + nz(9, 3, 14) * .4); hd = ss(4.8, 4.2, D); h = np.maximum(h, lerp(-99, 14.6 + fv * 7 + fu * 5.6 + 1.3 - (D / 9) ** 2 * .7, ws)) + hd * (2.4 - .06 * D ** 2)
    # колір: сіро-бежевий цемент, темні западини, плями лишайника, мох під напуском
    b = pal(H('55544e', '69675f', '7c7a71', '8b887e'), .46 + .20 * nz(420, 5, 20, gain=.6) + .5 * (R[:, 5][sid] - .5) + .07 * fz); b = mulc(b, np.exp(.10 * g * (gi - .45) + .05 * T.white(21, .5) + .10 * (fb - .1) * wet)); b = over(b, H('9b978b'), .35 * ss(.3, 1.8, nz(60, 5, 22, asp=(.6, 2), gain=.68)) * (1 - val))
    dark = ss(.1, 1.7, nz(260, 6, 23, asp=(.35, 2.6), gain=.65) + 1.1 * (val - .42) + .5 * ss(60, 0, dl)); b = over(b, H('2e2d29'), dark * .62); C = mulc(b, 1 - .4 * pits * wet - .7 * ck); C = mulc(C, 1 - .55 * ss(5, 0, edge)); C = mulc(C, 1 - .42 * ss(26, 2, np.where(fv < .5, fv * 1100, 99)) )
    l1, q1, a1 = lichen(T, 52, 30, .34); C = over(C, pal(H('8f9180', 'a4a594', '767a68'), .5 * q1 + .25 * nz(5, 4, 33, gain=.8) + .2), l1 * (.62 + .20 * nz(4, 3, 34, gain=.9))); l2, q2, a2 = lichen(T, 24, 35, .30); C = over(C, pal(H('6f7263', '99998a', 'b0ae9e'), .3 + .5 * q2), l2 * .6); l3, q3, a3 = lichen(T, 30, 40, .13); C = over(C, pal(H('7f6a42', '96803f', '75693f'), .3 + .6 * q3 + .2 * nz(4, 3, 43)), l3 * .55); l4, _, _ = lichen(T, 11, 45, .22); C = over(C, H('26251f'), l4 * .55); h = h + (l1 * .35 + l2 * .25 + l3 * .35) * (1 + .5 * nz(4, 3, 46, gain=.8))
    st = np.exp(-np.abs(DX) / (4.5 + .03 * np.clip(DY, 0, None))) * np.exp(-np.clip(DY, 0, None) / 150) * (DY > -6); C = over(C, H('5e3b27'), .62 * st * (.5 + .4 * nz(30, 4, 47, asp=(.3, 3)))); C = over(C, H('4a2d20'), .7 * np.exp(-(np.clip(D - 9, 0, 99) / 6) ** 2)); C = lerp(C, rust_col(T, 48, .42), np.maximum(ws, hd)); C = mulc(C, 1 - .35 * ss(8, 10, D) * ss(12.5, 10, D))
    under = ss(75, 0, np.where(fv < .5, fv * 1100, 999)) * .55 + ss(.35, 1., val) * .25; Mm = np.clip(under * 1.05 + .20 * nz(170, 4, 49) + .12 * nz(30, 4, 50) - .20 + .10 * val, 0, 1.2); k = ss(0, 2, np.where(fv < .5, fv * 1100, 9)); mm_ = ss(.40, .60, Mm + .10 * nz(5, 4, 52)) * k; h = h + mm_ * 1.2; C = over(C, pal(H('201f17', '33331f'), .5 + .3 * nz(6, 4, 53)), mm_ * .85); ms = Mm * k
    C = over(C, H('3b352b'), .55 * ss(.5, 3., T.cav(h * MM, 7) / MM) * (1 - mm_)); return dict(c=C, h=h * MM, r=np.clip(.93 + .03 * mm_, .5, 1), ms=ms)
@mat('tiles', 2.0, 32)
def tiles(T):
    """Пазова черепиця власного профілю: 10 × 6 штук, видно 200 × 333 мм"""
    S = T.S; nx, ny = 10, 6; W, L = S / nx, S / ny; r0 = T.rng(1); nz = T.nz; N = nx * ny; J = r0.standard_normal((N, 10)).astype(F4); R = r0.random((N, 12)).astype(F4)
    X = T.x + nz(60, 3, 2) * .5 * MM; i0 = np.floor(X / W).astype(int) % nx; j0 = np.floor(T.y / L).astype(int) % ny; tid = lambda j, i: (j % ny) * nx + i % nx; slip = (np.where(R[:, 0] < .10, R[:, 1] * 34, 0) + J[:, 0] * 2.6).astype(F4)
    ye = nz(38, 4, 3, gain=.65, asp=(1, .5)) * .8 + ss(1.45, 2.1, nz(52, 4, 4)) * 13; up = tid(j0 - 1, i0); y0 = T.y - j0_L(j0, L); inup = y0 * 1000 < np.clip(slip[up], 0, None) - 0 * ye + 6 - ye + J[:, 1][up] * 1.; j = np.where(inup, j0 - 1, j0); t = tid(j, i0); v = (y0 + np.where(inup, L, 0)) * 1000 - 6; lowE = L * 1000 + slip[t] - ye + J[:, 1][t]                             # v — мм від верху черепиці, lowE — її нижній край
    p = ((X / W) % 1 - .5) * W * 1000 - J[:, 2][t] * .9 - (v - 170) * J[:, 3][t] * .006; u = p / (W * 500); dl = lowE - 0 - v; ds = np.minimum(p + W * 500 - 1.1 - np.abs(J[:, 4][t]) * .9, W * 500 - 1.1 - np.abs(J[:, 5][t]) * .9 - p)
    rib = lambda c, w_: np.exp(-((u - c) / w_) ** 4); prof = 15 * rib(-.86, .13) + 8.5 * rib(.02, .14) + 6 * rib(.90, .09) - 2.2 * np.cos((u - .02) * math.pi * 2.15) * (1 - rib(-.86, .16)); lip = ss(46, 8, dl) * 3.6 * (1 - .5 * rib(-.86, .2)) - 2.6 * ss(16, 0, dl)
    h = prof * ss(-5, 30, v) + v / (L * 1000) * 17 + lip + J[:, 6][t] * 1.3 + u * J[:, 7][t] * 1.6 + nz(90, 4, 5) * .5; h -= 4.5 * (1 - np.sqrt(np.clip(1 - np.clip(1 - np.clip(np.minimum(dl, ds + 1.5), 0, None) / 5, 0, 1) ** 2, 0, 1)))
    chip = ss(.05, .3, 1.15 - np.hypot((np.abs(p) - W * 500) / 17, dl / 13) + .25 * nz(12, 4, 6)) * (R[:, 2][t] < .28); g, gi = T.grains(3., 7, fill=.6); pit, _ = T.grains(6, 8, fill=.12); face = nz(16, 5, 9, gain=.7) * .22 + g * .16 - pit * .7; spl = ss(1.0, 1.35, nz(48, 5, 10, gain=.6) + (R[:, 3][t] - .5) * 1.1); h = h + face - 4.2 * chip * (1 + .2 * nz(8, 3, 11)) - spl * (1.1 + .3 * nz(9, 4, 12)); gap = ss(.6, -.5, ds); h = lerp(h, h - 9, gap)
    ck = T.crk(T.walks(9, (.08, .22), .008, 13, wander=.25, jag=.1), 1.2, 14, amp=1.5) * (R[:, 4][t] < .3); h -= 2.5 * ck
    P1 = H('5a382c', '6e4535', '7f5341', '8c614d', '9a725d'); C = pal(P1, np.clip(.42 + (R[:, 5][t] - .5) * .95 + .10 * nz(70, 4, 20), 0, 1)); C = mulc(C, np.exp(.09 * nz(14, 5, 21, gain=.7) + .07 * nz(3, 3, 22, gain=.85))); C = over(C, pal(H('3a2a24', 'a78a72', '6a4a3c'), gi), g * .30); C = over(C, mulc(col(H('95614a'), T.n), np.exp(.10 * nz(6, 4, 23))), np.maximum(chip, spl * .55) * .7); C = mulc(C, 1 - .4 * pit - .6 * ck)
    foul = ss(-.5, 1.6, nz(300, 6, 24, gain=.62) + (R[:, 6][t] - .5) * 1.6 + .55 * ss(-6, 5, 6 - prof) + .22 * nz(9, 4, 25, gain=.8)); C = over(C, H('2b2723'), foul * .66); C = over(C, H('8f8574'), .28 * ss(.5, 1.9, nz(80, 5, 26, gain=.68)) * (1 - foul))
    l1, q1, _ = lichen(T, 46, 30, .30); C = over(C, pal(H('85877a', 'a09f90', '6f7264'), .5 * q1 + .25 + .2 * nz(5, 4, 33, gain=.8)), l1 * .62); l2, q2, _ = lichen(T, 21, 35, .30); C = over(C, pal(H('9a9a8a', 'aaa898'), q2), l2 * .5); l3, q3, _ = lichen(T, 27, 40, .10); C = over(C, pal(H('826b40', '978148'), q3), l3 * .5); h = h + (l1 + l2 + l3) * .3
    led = np.where(v < 95, ss(80, 4, v), 0); Mm = np.clip(led * .62 + ss(9, 1, ds) * .30 + .22 * nz(230, 4, 45) + .14 * nz(34, 4, 46) - .12, 0, 1.2); k = ss(0, 1.5, v); mm_ = ss(.40, .60, Mm + .10 * nz(5, 4, 48)) * k; h = h + mm_ * 1.5; C = over(C, pal(H('201f17', '33331f'), .5 + .3 * nz(6, 4, 49)), mm_ * .85); ms = Mm * k
    c2 = T.cav(h * MM, 8) / MM; C = over(C, H('2a241e'), .75 * ss(.6, 4., c2) * (1 - .7 * mm_)); C = lerp(C, col(H('1f1b17'), T.n), gap * (1 - mm_)); C = mulc(C, 1 + .16 * ss(.3, 1.8, -T.cav(h * MM, 5) / MM) * (1 - mm_)); return dict(c=C, h=h * MM, r=np.clip(.90 + .05 * mm_, .5, 1), ms=ms)
def j0_L(j, L): return j * L

# ══════════════ метал ══════════════
def rust_map(T, s, edge, big=420, pw=1.):                # 0 — чисто, 1 — товста окалина; edge — де починається (0..1)
    f = T.nz(big, 5, s, gain=.6) * .62 + T.nz(70, 6, s + 1, gain=.68, asp=(.8, 1.5)) * .50 + T.nz(9, 4, s + 2, gain=.8) * .16; return f + 1.9 * edge
def metal_layers(T, C, h, R, s, stain=1., scale=1.):     # затік → тонка іржа → окалина; R у σ; повертає колір, висоту (мм), маску іржі
    t0 = ss(-.1, 1.1, R); t1 = ss(.75, 1.25, R); t2 = ss(1.45, 2.3, R); C = over(C, H('6f543f'), .38 * t0 * stain); C = lerp(C, rust_col(T, s, .58), t1 * .92); C = lerp(C, rust_col(T, s + 5, .30, 1.2), t2 * .9)
    d, e, a, b = T.vor(16, s + 9, 1., wx=T.nz(12, 4, s + 10) * 2 * MM, wy=T.nz(12, 4, s + 11) * 2 * MM); sc = t2 * (.45 + .5 * (a - .3) + .22 * T.nz(5, 4, s + 12, gain=.8)) - .5 * t2 * ss(1.5, .2, e); return C, h + scale * (t1 * (.10 + .09 * T.nz(4, 4, s + 13, gain=.85)) + sc), np.maximum(t1, t2)
@mat('corr', 2.0, 33)
def corr(T):
    """Хвилясте залізо: 26 хвиль по 77 мм, глибина 18 мм; два листи по ширині, один напуск по висоті"""
    S = T.S; nz = T.nz; r0 = T.rng(1); pt = S / 26; dent = nz(420, 3, 2) * 1.7 + 5.0 * ss(1.3, 2.6, nz(170, 3, 3, asp=(1, 1.5))) * -1; X = T.x + nz(700, 3, 4, asp=(.4, 1.5)) * 1.6 * MM; ph = X / pt * 2 * math.pi; w = np.cos(ph); wave = 9 * (w - .07 * np.cos(2 * ph)); val = .5 - .5 * w
    xe = ((X - .24 * pt) / (13 * pt)); fs = xe - np.floor(xe); sh = np.floor(xe).astype(int) % 2; ds = (1 - fs) * 13 * pt * 1000; ye = (T.y - np.where(sh == 0, .84, .97) + nz(150, 4, 5, asp=(1, .4)) * 1.8 * MM) % S; dl = np.where(ye > S / 2, S - ye, 9.) * 1000; under = np.where(ye < S / 2, ye, 9.) * 1000                       # dl — до нижнього краю верхнього листа
    h = wave * (1 - .35 * ss(1.0, 2.4, nz(170, 3, 3, asp=(1, 1.5)))) + dent + ss(130, 0, dl) * 1.6 + (1 - ss(0, 1.3, dl)) * -1.2 + ss(70, 0, ds) * 1.3 - (1 - ss(0, 1.2, ds)) * 1.0 + nz(38, 3, 6) * .10
    D = np.full((T.n, T.n), 1e3, F4); DX, DY = D * 0, D * 0
    for yy in (.80, .93, 1.86):
        for k in range(26):
            if (k + (yy > 1)) % 3 or r0.random() < .1: continue
            shk = 0 if ((k + .5 - .24) // 13) % 2 == 0 else 1
            if yy < 1 and (yy == .80) != (shk == 0): continue
            ex = ((T.x - (k * pt + r0.normal(0, 1.5) * MM) + S / 2) % S - S / 2) * 1000; ey = ((T.y - (yy + r0.normal(0, 6) * MM) + S / 2) % S - S / 2) * 1000; q = np.hypot(ex, ey); m = q < D; D = np.where(m, q, D); DX = np.where(m, ex, DX); DY = np.where(m, ey, DY)
    ws = ss(9.3, 8.8, D); ang = np.arctan2(DY, DX); hx = ss(5.2, 4.7, D * np.cos((ang % (math.pi / 3)) - math.pi / 6) / math.cos(math.pi / 6)); h = lerp(h, 9.6 + dent - (D / 9) ** 2 * .6, ws) + hx * 2.6 - .9 * np.exp(-((D - 13) / 4) ** 2)
    # цинк потьмянілий, з «морозом», далі іржа від країв, саморізів і по западинах
    d, e, a, b = T.vor(11, 7, 1., wx=nz(16, 3, 8) * 2 * MM, wy=nz(16, 3, 9) * 2 * MM); C = pal(H('6d7071', '7e8182', '8d8f8e'), .5 + .25 * nz(300, 5, 10) + .30 * (a - .5)); C = mulc(C, np.exp(.035 * nz(3, 3, 11, gain=.9))); wr = ss(.0, 1.7, nz(90, 6, 12, asp=(.5, 2.2), gain=.72)); C = over(C, H('a3a29c'), .50 * wr); C = over(C, H('4d4f4f'), .34 * ss(.3, 1.8, nz(34, 5, 16, asp=(.35, 3.5), gain=.75)) + .25 * T.streaks(17, 18, 600, .7))
    edge = np.maximum.reduce([ss(90, 0, dl) * .62, ss(60, 0, under) * .55, ss(34, 0, ds) * .5, np.exp(-(np.clip(D - 8, 0, 999) / 13) ** 2) * .75, .30 * ss(.55, 1, val)]); dr = np.exp(-np.abs(DX) / (5 + .02 * np.clip(DY, 0, None))) * np.exp(-np.clip(DY, 0, None) / 230) * (DY > 0); sr = r0.normal(0, .35, 4)[(sh * 2 + (ye > S / 2)).astype(int)]; R = nz(230, 5, 13, gain=.6) * .60 + nz(46, 6, 14, gain=.70, asp=(.8, 1.7)) * .52 + nz(8, 4, 15, gain=.8) * .17 + 1.9 * np.maximum(edge, dr * .5) + .22 + .35 * nz(700, 3, 19) + sr + .25 * (val - .5)
    R = np.maximum(R, T.run(np.clip(R - .7, 0, 1.6).astype(F4), 170, wob=3, s=20) * .62 + .2 * nz(12, 4, 21, asp=(.4, 3)) - .1); h0 = h; C, h, rm = metal_layers(T, C, h, R, 22); mt = (1 - rm) * (1 - .55 * wr); C = mulc(C, 1 - .55 * ss(4.5, 0, dl)); C = mulc(C, 1 - .75 * ss(7, .5, under)); C = mulc(C, 1 - .4 * ss(3, 0, ds)); C = over(C, H('37312b'), .42 * ss(-.2, 1.7, nz(330, 5, 40, asp=(.5, 2)) + 1.0 * (val - .6))); C = lerp(C, rust_col(T, 41, .40), np.maximum(ws, hx) * .85); C = over(C, H('8b7f6d'), .22 * ss(.3, 1.8, nz(60, 5, 42)))
    return dict(c=C, h=h * MM, r=np.clip(lerp(.52 + .10 * wr, .92, np.maximum(rm, .6 * ss(-.2, 1.7, nz(330, 5, 40)))), .2, 1), m=np.clip(mt, 0, 1) * .75)
def paint_metal(T, s, th, pal_, chalk, R, Rb):       # фарба по металу: пухирі, луски, під ними іржа. повертає колір, рельєф мм, маску голого
    F1, e1, b1 = flakes(T, R, 14, s, .55, .4); F2, _, _ = flakes(T, R, 5.5, s + 5, .5, .4); F = F1 * .5 + F2 * .5; m = lost(T, F, th, .05); bl = ss(th - .55, th + .1, Rb + .25 * T.nz(17, 3, s + 9)) * (1 - m); P_ = pal(pal_, .5 + .15 * T.nz(480, 6, s + 10, gain=.7) + .09 * T.nz(20, 5, s + 11, gain=.75)); P_ = mulc(P_, np.exp(.04 * T.nz(3, 3, s + 12, gain=.9))); ch = ss(-.3, 2.2, T.nz(150, 7, s + 13, gain=.80, asp=(.6, 1.9)) + .25 * T.nz(5, 3, s + 24, gain=.9)); P_ = over(P_, chalk, .50 * ch); fd, fr = T.grains(3.4, s + 25, fill=.16, rmin=.06, rmax=.40, sq=.7); P_ = over(P_, pal(H('2c2723', '6d6253'), fr), fd * .45)
    ru = rust_col(T, s + 14, .52 - .10 * ss(th, th + 1.2, R), 1.1); prim = H('7d4a38'); rim = ss(.04, .5, T.b(m, 1.6)) * (1 - m); C = over(P_, mulc(P_, .62) * F4([1.12, .93, .80]), bl * .5); C = over(C, rust_col(T, s + 20, .72), rim * .6); C = lerp(C, ru, m); hh = (1 - m) * .22 + bl * (.55 + .35 * T.nz(9, 3, s + 21)) + edge_lift(T, m, 1.5, .35) + m * (.12 * T.nz(4, 4, s + 22, gain=.85) + .35 * ss(th + .6, th + 1.6, R) * (.5 + .5 * T.nz(9, 3, s + 23))); return C, hh, m, ch
@mat('seam', 2.0, 34)
def seam(T):
    """Фальцева покрівля: стоячі фальці через 500 мм, лежачі — врозбіг; стара червоно-коричнева фарба"""
    S = T.S; nz = T.nz; r0 = T.rng(1); W = S / 4; X = T.x - .13 + nz(600, 3, 2, asp=(.3, 1)) * 1.8 * MM; i = np.floor(X / W).astype(int) % 4; p = ((X / W) % 1) * W * 1000; p = np.where(p > W * 500, p - W * 1000, p); yf = np.array([.31, 1.22, .66, 1.71])[i]; dy = ((T.y - yf + nz(200, 3, 3, asp=(1, .4)) * 1.6 * MM + S / 2) % S - S / 2) * 1000
    lean = 3.2 * nz(260, 3, 4, asp=(.4, 1)) ; q = p - lean; sm_ = ss(5.2, 3.4, np.abs(q)); bent = 1 - .35 * ss(1.1, 2.2, nz(130, 3, 5, asp=(.4, 1))); hs = 23 * bent; pan = 3.4 * nz(330, 3, 6, asp=(1, 1.3)) + 1.5 * nz(120, 3, 7) * np.exp(-np.abs(p) / 90) + 2.4 * np.exp(-np.abs(p) / 16); lk = ss(9.5, 8., np.abs(dy)) * 2.0 + ss(0, -90, dy) * ss(-190, -90, dy) * .7; pan += lk * (1 - sm_)
    fold = ss(4.6, 3.2, np.abs(q - 1.2)); h = lerp(pan, hs + 1.0 * nz(40, 3, 8, asp=(.3, 1)), sm_) - 5 * np.exp(-((q + 5.8) / 1.0) ** 2) * .5; ed = np.maximum.reduce([np.exp(-(np.clip(np.abs(p) - 6, 0, 99) / 14) ** 2) * .60, np.exp(-(np.clip(np.abs(dy) - 8, 0, 99) / 12) ** 2) * .62, ss(0, 34, dy) * ss(200, 34, dy) * .22])
    R = R0 = rust_map(T, 10, ed, 380) - .15 + .25 * ss(1.5, 3.5, -pan); R = np.maximum(R, T.run(np.clip(R - 1.0, 0, 1.5).astype(F4), 210, wob=4, s=15) * .85 + .3 * nz(10, 4, 16, asp=(.4, 3))); C, hh, m, ch = paint_metal(T, 20, 1.22, H('4b352e', '5a4037', '684c42', '74584d'), H('857468'), R, R0); h = h + hh
    st = ss(.55, 1.3, R) * (1 - m); C = over(C, H('6b4a34'), .30 * st); C = mulc(C, 1 - .5 * ss(3.5, .6, np.abs(np.abs(dy) - 9.6)) ); C = mulc(C, 1 - .55 * np.exp(-(np.clip(np.abs(q) - 5, 0, 99) / 2.2) ** 2) * (1 - sm_)); C = weather(T, C, h * MM, s=60, dirt=.6, dust=.22, soot=.30, salt=0, green=.12, streak=.9, lite=.35); C = over(C, H('9c8d80'), .30 * sm_ * ss(-.5, 1, nz(30, 4, 70)) * (1 - m))
    return dict(c=C, h=h * MM, r=np.clip(lerp(.50 + .22 * ch, .92, m) + .10 * ss(-.2, 1.5, nz(300, 4, 71)), .2, 1))
@mat('barrel', 1.0, 35)
def barrel(T):
    """Фарбований лист бочки, печі, верстата: сіро-зелена фарба, удари, подряпини, іржа"""
    nz = T.nz; dent = nz(260, 3, 2) * 1.0 - 2.6 * ss(1.3, 2.6, nz(95, 3, 3)); r0 = T.rng(1); sc = T.lines(T.walks(70, (.02, .22), .006, 4, wander=.05), w=1.0, val=list(r0.uniform(.25, 1, 70))); sc2 = T.lines(T.walks(240, (.008, .05), .004, 5, wander=.08), w=.9, val=list(r0.uniform(.2, .9, 240)))
    ch = ss(1.7, 2.0, nz(22, 4, 6, gain=.65)) ; R = rust_map(T, 10, 0 * dent, 300) + .9 * T.b(np.maximum(sc * 1.4, ch), 2.0) + .55 * ss(1.2, 2.4, nz(95, 3, 3)); R0 = R; R = np.maximum(R, T.run(np.clip(R - 1.2, 0, 1.5).astype(F4), 90, wob=3, s=15) * .7 + .25 * nz(8, 4, 16, asp=(.4, 3))); C, hh, m, chk = paint_metal(T, 20, 1.08, H('434a45', '50574f', '5e655c', '6b7168'), H('81867c'), R, R0); m2 = np.maximum(m, np.maximum(sc, sc2 * .6) * .9 * (1 - m) + ch * (1 - m)); bare = np.clip(m2 - m, 0, 1)
    C = over(C, pal(H('57483d', '7b746c'), .5 + .3 * nz(30, 3, 30)), bare * .8); h = dent + hh - .18 * sc - .1 * sc2 - .25 * ch * (1 - m); C = over(C, H('6b4a34'), .34 * ss(.4, 1.15, R) * (1 - m2)); C = weather(T, C, h * MM, s=60, dirt=.7, dust=.18, soot=.34, salt=0, green=0, streak=.8, lite=.35); return dict(c=C, h=h * MM, r=np.clip(lerp(.46 + .20 * chk, .92, m) + .12 * ss(-.2, 1.5, nz(160, 5, 71)), .2, 1), m=np.clip(bare * .5, 0, 1))

# ══════════════ бетон ══════════════
@mat('concrete', 3.0, 41)
def concrete(T):
    """Бетон, залитий у дощату опалубку: 20 рядів щитів по 150 мм, раковини, патьоки, іржа від арматури"""
    S = T.S; nz = T.nz; r0 = T.rng(1); nb = 20; bh = S / nb; Y = T.y + nz(900, 3, 2, asp=(1.5, .3)) * 2.0 * MM; j = np.floor(Y / bh).astype(int) % nb; fy = ((Y / bh) % 1); d = np.minimum(fy, 1 - fy) * bh * 1000; lev = r0.normal(0, 1.2, nb)[j]; tl = r0.normal(0, .8, nb)[j]; ton = r0.normal(0, 1, nb)[j]; xj = r0.uniform(0, S, (nb, 2)); ex = np.min([np.abs((T.x - xj[j, k] + S / 2) % S - S / 2) for k in (0, 1)], 0) * 1000; seg = ((T.x - xj[j, 0]) % S < (xj[j, 1] - xj[j, 0]) % S); ls = np.where(seg, r0.normal(0, .8, nb)[j], 0)
    sh1 = r0.random(nb)[j]; wood = take(nz(7, 4, 4, asp=(40, .55), gain=.7), T.x / S + sh1, T.y / S + sh1 * .37); ring = take(nz(26, 3, 5, asp=(16, .8)), T.x / S + sh1, T.y / S); prt = ss(-.8, .9, nz(420, 4, 6)); fin = np.exp(-(d / 2.0) ** 2) * ss(-.2, 1.1, nz(150, 4, 7, asp=(2.5, .5))) * (1.6 + .7 * nz(24, 3, 8)); gapv = np.exp(-(d / 1.8) ** 2) * ss(.3, -.7, nz(150, 4, 7, asp=(2.5, .5)))
    bc = ss(-1.2, 1.4, nz(260, 4, 9)); g1, a1 = T.grains(30, 10, fill=.10, rmin=.04, rmax=.24, sq=.9); g2, a2 = T.grains(12, 11, fill=.20, rmin=.05, rmax=.30, sq=.8); g3, _ = T.grains(5, 12, fill=.20, rmin=.10, rmax=.36, sq=.6); ir = np.clip(1 + .35 * nz(4, 3, 28), .2, 2); bub = np.maximum.reduce([g1 * 2.8 * ir, g2 * 1.5 * ir * bc, g3 * .7 * bc]); fine = nz(5, 4, 13, gain=.85) * .09 + nz(28, 4, 14) * .16; g, gi = T.grains(4.5, 15, fill=.8, rmin=.25, rmax=.5); G, Gi = T.grains(17, 16, fill=.62, rmin=.2, rmax=.48, sq=.5)
    hon = ss(1.75, 2.2, nz(300, 5, 17, gain=.62)); ero = ss(.6, 2.0, nz(190, 6, 18, gain=.66)); h = lev + (fy - .5) * tl + ls + prt * (.20 * wood + .28 * ring) + fin - gapv * 1.2 - np.exp(-(ex / 1.6) ** 2) * .8 - bub + fine + nz(700, 3, 19) * 1.5; h = h + ero * (g * .35 - .35) * (1 - hon) + hon * (-6 + 5.0 * G + .6 * g + .8 * nz(12, 3, 20))
    ck = np.maximum(T.crk(T.walks(3, (.8, 1.8), .012, 21, wander=.17, ang=1.3, spread=.5, branch=1.), 1.2, 22, amp=2.5), T.cracks(330, 24, .45, .22, part=.6) * .6) * (1 - hon); h -= 2.2 * ck
    # отвори від стяжок
    D = np.full((T.n, T.n), 1e3, F4)
    for yy in (.52, 2.02):
        for xx in (.42, 1.42, 2.42): D = np.minimum(D, np.hypot((T.x - xx - r0.normal(0, .012) + S / 2) % S - S / 2, (T.y - yy - r0.normal(0, .008) + S / 2) % S - S / 2) * 1000)
    hole = ss(12.5, 11, D + nz(9, 3, 26) * .5); h = lerp(h - .8 * ss(22, 13, D) * (1 - hole), -17 + nz(8, 3, 27), hole)
    C = pal(H('6b6961', '7d7b73', '8b8981', '99968c'), .52 + .13 * ton + .18 * nz(620, 5, 30, gain=.55) + .10 * nz(60, 4, 31, asp=(1.6, .8))); C = mulc(C, np.exp(prt * (.045 * wood + .05 * ring) + .035 * nz(3.4, 3, 32, gain=.9))); C = over(C, H('aaa79d'), .40 * ss(.3, 1.9, nz(260, 6, 33, asp=(1.3, .8), gain=.66))); C = over(C, pal(H('57534c', '8c8577', 'a69f90', '6e675d'), gi), g * ero * .5)
    C = over(C, pal(H('59564f', '8f8a80', '7a6f60', 'a5a096'), Gi), hon * G * .75); C = over(C, H('5a5750'), hon * (1 - G) * .7); C = mulc(C, 1 - .55 * ss(.4, 2.2, bub)); C = mulc(C, 1 - .62 * ck); C = over(C, H('55524b'), .35 * np.clip(T.b(ck, 4) * 2, 0, 1)); C = mulc(C, 1 - .30 * gapv); C = lerp(C, col(H('2b2926'), T.n), hole * .85)
    rs = T.run(ss(2.2, 2.7, nz(44, 4, 34, gain=.6)).astype(F4), 260, wob=5, s=35) * ss(-.4, 1.6, nz(9, 4, 36, asp=(.4, 14), gain=.7) + .3); C = over(C, H('6a452f'), .50 * T.b(rs, 2.2)); C = weather(T, C, h * MM, s=60, dirt=.75, dust=.24, soot=.50, salt=.30, green=.28, streak=1.5); return dict(c=C, h=h * MM, r=np.clip(.88 + .05 * ero - .05 * ss(.3, 1.9, nz(260, 6, 33)), .4, 1))

# ══════════════ усередині будинку ══════════════
def motif(T, P_, Q, s):
    """Власний візерунок шпалер у клітинці 250 × 250 мм (P_, Q — мм від центра): квітка з шести пелюсток, листя на вигнутих стеблах, крапки. Повертає маски трьох друкованих кольорів"""
    r = np.hypot(P_, Q); a = np.arctan2(Q, P_); pet = lambda R0, k, ph, amp: ss(1.2, -1.2, r - R0 * (1 - amp + amp * np.abs(np.cos(k * .5 * (a - ph))) ** .7)); fl = pet(27, 6, .2, .42); fl2 = pet(17, 6, .72, .45) ; core = ss(1., -1., r - 5.5); vein = fl * ss(.45, .1, np.abs(np.sin(3 * (a - .2) + math.pi / 2))) * ss(8, 24, r) * .6
    lf = np.zeros_like(r); st = np.zeros_like(r)
    for k in range(4):
        th = k * math.pi / 2 + .5; c, d = math.cos(th), math.sin(th); u, v = P_ * c + Q * d, -P_ * d + Q * c; bend = v - 14 * np.sin(np.clip(u, 0, 110) / 110 * 2.6); st = np.maximum(st, ss(1.7, .7, np.abs(bend)) * ss(20, 26, u) * ss(106, 98, u))
        for uu, sg, L_ in ((46, 1, 25), (62, -1, 27), (80, 1, 21), (97, -1, 17)):
            b0 = 14 * math.sin(uu / 110 * 2.6); ca, sa = math.cos(.75 * sg), math.sin(.75 * sg); x, y = (u - uu) * ca + (v - b0) * sa, -(u - uu) * sa + (v - b0) * ca; w = L_ * .27 * np.sin(np.clip(x / L_, 0, 1) * math.pi) ** .8; e = ss(.9, -.7, np.abs(y) - w) * (x > 0) * (x < L_); lf = np.maximum(lf, e * (1 - .7 * ss(.8, .2, np.abs(y)) * (x < L_ * .85)))
    p2, q2 = np.abs(P_) - 125, np.abs(Q) - 125; r2 = np.hypot(p2, q2); a2 = np.arctan2(q2, p2); bud = ss(1., -1., r2 - 13 * (.62 + .38 * np.abs(np.cos(2 * a2)))); ring = ss(1.1, .3, np.abs(r2 - 19)) ; dots = np.zeros_like(r)
    for k in range(12): dots = np.maximum(dots, ss(2.4, 1.2, np.hypot(p2 - 26 * math.cos(k * math.pi / 6), q2 - 26 * math.sin(k * math.pi / 6))))
    return np.clip(fl * .75 + bud, 0, 1), np.clip(lf + st * .9, 0, 1), np.clip(np.maximum.reduce([fl2 * .9, vein, dots, ring * .8, bud * core]), 0, 1) * (1 - core * 0)
@mat('wallpaper', 2.0, 51)
def wallpaper(T):
    """Старі паперові шпалери: 4 полотна по 500 мм, свій візерунок, вигорілі, з пухирями, розводами й відірваними краями"""
    S = T.S; nz = T.nz; W = .5; i = np.floor(T.x / W).astype(int) % 4; fx = (T.x / W) % 1; r0 = T.rng(1); dv = r0.normal(0, 2.2, 4)[i]; ds = np.minimum(fx, 1 - fx) * 500; ro = (.5 * nz(300, 3, 2), .5 * nz(300, 3, 3)); X = (T.x * 1000 + ro[0]) % 250 - 125; Y = (T.y * 1000 + dv + ro[1]) % 250 - 125
    f, l, dt = motif(T, X, Y, 1); mis = lambda dx, dy: motif(T, (X + dx + 125) % 250 - 125, (Y + dy + 125) % 250 - 125, 1); l = mis(.9, -.6)[1]; dt = mis(-.6, .8)[2]; stripe = ss(1.6, .8, np.abs(np.abs((T.x * 1000) % 125 - 62.5) - 51)) * .55 + ss(.9, .4, np.abs(np.abs((T.x * 1000) % 125 - 62.5) - 55)) * .5
    ink = lambda s_, k: np.clip(k + .30 * nz(5, 4, s_, gain=.85) + .25 * nz(70, 4, s_ + 1), 0, 1); fade = ss(-1.2, 1.9, nz(620, 4, 5) + .3 * nz(90, 4, 6)); base = pal(H('8d8474', '9f9685', 'aea695'), .5 + .20 * nz(500, 5, 7) + .05 * nz(3.5, 3, 8)); base = over(base, H('6f7a74'), stripe * .55 * ink(9, .75) * (1 - .35 * fade)); C = base
    C = over(C, H('7a5146'), f * .80 * ink(11, .85) * (1 - .45 * fade)); C = over(C, H('55614e'), l * .82 * ink(14, .85) * (1 - .42 * fade)); C = over(C, H('b7a57f'), dt * .75 * ink(17, .8) * (1 - .3 * fade)); fib = T.lines([np.array([p, p + [math.cos(a) * L_, math.sin(a) * L_]]) for p, a, L_ in zip(r0.uniform(0, S, (2600, 2)), r0.uniform(0, 6.28, 2600), r0.uniform(.002, .007, 2600))], w=.8, val=list(r0.uniform(.2, .9, 2600))); C = over(C, H('d0c7ad'), fib * .12)
    # рельєф: пухирі, складки, стики
    bub = 1.6 * ss(1.0, 2.3, nz(120, 3, 20, asp=(.8, 1.5))) + .5 * nz(220, 3, 21); fold = ss(1.35, 2.2, nz(150, 3, 22, ridged=True, asp=(.35, 2.2))) * ss(.2, 1.4, nz(420, 3, 23)); q = nz(260, 5, 24, gain=.6) + .7 * ss(26, 0, ds) + .2 * nz(30, 4, 25, gain=.7); wall = nz(5, 4, 26, gain=.8) * .12 + nz(300, 3, 27) * .7
    tr_ = lost(T, q + .35 * nz(14, 5, 28, gain=.7) * .5, 1.86, .03); tr2 = lost(T, q + .35 * nz(9, 4, 29, gain=.7) * .5, 1.70, .03) * (1 - tr_); seamh = ss(7, 0, (fx) * 500) * .35 + ss(1.2, 0, fx * 500) * -.3; lift = 2.2 * np.clip(T.b(tr_, 9) * 2.0, 0, 1) * (1 - tr_) * ss(-.6, .8, nz(60, 3, 30)); h = wall * .6 + bub + fold * 1.3 + seamh + .035 * nz(3, 3, 31, gain=.9) + .06 * f + lift + .25; h = lerp(h, wall - .15, tr_); h = lerp(h, wall + .08, tr2)
    wl = pal(H('8a8478', 'a09a8d', 'b2ac9f'), .5 + .24 * nz(80, 5, 32) + .10 * nz(6, 4, 33)); wl = over(wl, H('9c8b66'), .5 * ss(-.3, 1.4, nz(40, 4, 34, asp=(3, .4)))); C = lerp(C, wl, tr_); C = lerp(C, mulc(col(H('b0a68e'), T.n), np.exp(.06 * nz(5, 4, 35))), tr2)
    # розводи: вода йшла згори — буре коло, темна облямівка
    w = nz(560, 5, 36, asp=(.7, 1.7), gain=.55) + .075 * nz(34, 5, 37, gain=.7); wet = ss(.86, .90, w); rim = np.exp(-((w - .895) / .022) ** 2) * .9 + np.exp(-((w - 1.22) / .020) ** 2) * .6 + np.exp(-((w - 1.6) / .022) ** 2) * .5; C = over(C, H('8a7050'), .26 * wet * ss(.6, 1.9, w)); C = over(C, H('6a4d33'), .50 * np.clip(rim, 0, 1) * ss(-1., .7, nz(110, 3, 38))); C = mulc(C, 1 - .07 * wet)
    C = over(C, H('6c604b'), .30 * ss(3.2, 0, ds) + .16 * ss(18, 0, ds)); C = over(C, H('4b4436'), .22 * ss(.3, 2., nz(420, 6, 39, gain=.62)) + .3 * ss(.15, 1.2, T.cav(h * MM, 9) / MM)); mz = ss(.5, 1.9, nz(230, 5, 41, gain=.6) + .5 * wet); mg, mi = T.grains(5.5, 40, fill=.75, rmin=.06, rmax=.42, sq=.6); C = over(C, H('35342d'), np.clip(mg * (mi < mz * .95) * 1.2, 0, 1) * .62 + .16 * mz * ss(-.5, 1.4, nz(11, 4, 43, gain=.8))); C = over(C, H('c3bba6'), .25 * ss(.05, .5, T.b(np.maximum(tr_, tr2), 1.4)) * (1 - tr_) * (1 - tr2))
    return dict(c=C, h=h * MM, r=np.clip(.80 + .08 * tr_ + .06 * wet, .4, 1))
@mat('paint2', 2.4, 52)
def paint2(T):
    """Олійна фарба по тиньку всередині: рівний світлий тон (відтінок дає вершина), валик і пензель, відколи до побілки й сірого тиньку"""
    nz = T.nz; tr = nz(380, 3, 1) * 1.3 + nz(120, 4, 2, asp=(1.8, .7)) * .5 + nz(24, 4, 3) * .13; orp = nz(4.2, 3, 4, gain=.9) * .055 + nz(26, 3, 5, asp=(.10, 3)) * .05; q = nz(330, 5, 6, gain=.62) * .66 + nz(48, 5, 7, gain=.66) * .52 + .35 * ss(.1, .7, -T.cav(tr, 14)); F1, e1, _ = flakes(T, q, 24, 8, .6, .5); F2, _, _ = flakes(T, q, 8, 12, .55, .45); F = F1 * .55 + F2 * .45
    m1 = lost(T, F, 1.30, .035); m2 = lost(T, F, 1.72, .05); net = T.cracks(20, 16, .45, .28, part=-9) * ss(.55, 1.25, q) * (1 - m1); L = T.walks(4, (.3, 1.1), .012, 18, wander=.13, ang=1.45, spread=.35, branch=1.4) + T.walks(3, (.2, .7), .012, 17, wander=.13, ang=.15, spread=.4, branch=1.); ck = T.crk(L, 1., 19, amp=2.4) * (1 - m1); ding = ss(1.75, 2.0, nz(30, 4, 21, gain=.62)) * (1 - m1); r0 = T.rng(2); scr = T.lines(T.walks(110, (.02, .28), .008, 22, wander=.06), w=1., val=list(r0.uniform(.15, .9, 110)))
    h = tr + .55 + orp + edge_lift(T, m1, 2.0, .5) - net * .4 - ck * 1.6 - ding * .5 - scr * .10; und = tr + .20 + nz(5, 4, 23, gain=.8) * .07; bare = tr - 1.2 + T.grains(3, 24, fill=.7)[0] * .35 + nz(9, 4, 25, gain=.7) * .3; h = lerp(h, lerp(und + edge_lift(T, m2, 1.6, .2), bare, m2), m1)
    P_ = pal(H('a3a296', 'aeada1', 'b7b6aa'), .5 + .22 * nz(620, 4, 26) + .06 * nz(30, 4, 27)); P_ = mulc(P_, np.exp(.018 * nz(3.5, 3, 28, gain=.9))); yel = ss(-.3, 1.9, nz(420, 5, 29, gain=.6)); P_ = over(P_, H('a09676'), .30 * yel); U = pal(H('a9a598', 'bab6aa', 'c4c0b4'), .5 + .25 * nz(50, 5, 30)); raw = pal(H('776f62', '8c8477', '9d9588'), .5 + .28 * nz(40, 5, 31) + .1 * nz(4, 3, 32)); C = lerp(P_, lerp(U, raw, m2), m1); C = lerp(C, col(H('beb9ac'), T.n), ding * .8); C = over(C, H('c6c2b6'), .5 * scr * (1 - m1) + .4 * ss(.05, .5, T.b(m1, 1.2)) * (1 - m1)); C = mulc(C, 1 - .5 * np.maximum(net * .8, ck))
    gr = ss(.1, 2., nz(300, 6, 33, gain=.62)); C = over(C, H('5a5140'), .30 * gr + .30 * T.streaks(34, 22, 700, .9)); C = over(C, H('4a4337'), .45 * ss(.12, .9, T.cav(h * MM, 6) / MM)); return dict(c=C, h=h * MM, r=np.clip(lerp(.40 + .22 * gr + .05 * nz(60, 4, 38), .92, m1), .25, 1))
@mat('ceil', 3.0, 53)
def ceil(T):
    """Побілена стеля: пензель навхрест, тріщини, розводи від протікання, лусочки побілки"""
    nz = T.nz; tr = nz(600, 3, 1) * 1.6 + nz(150, 4, 2) * .4; bm = ss(-.6, .6, nz(420, 3, 5)); br = (nz(90, 5, 3, asp=(3, .10), gain=.65) * bm + nz(90, 5, 4, asp=(.10, 3), gain=.65) * (1 - bm)) * .055 * ss(-1.2, 1., nz(150, 3, 37)); w = nz(860, 5, 6, gain=.52) + .085 * nz(44, 5, 7, gain=.72); wet = ss(.86, .92, w); q = nz(300, 5, 8, gain=.62) * .5 + nz(40, 5, 9, gain=.66) * .5 + .8 * ss(.8, 1.5, w); F1, _, _ = flakes(T, q, 26, 10, .6, .5); F2, _, _ = flakes(T, q, 9, 14, .5, .45); F = F1 * .55 + F2 * .45; m1 = lost(T, F, 1.45, .04)
    L = T.walks(5, (.8, 2.2), .012, 18, wander=.16, ang=.05, spread=.25, branch=1.2) + T.walks(3, (.5, 1.4), .012, 19, wander=.18, ang=1.5, spread=.3, branch=1.); ck = np.maximum(T.crk(L, 1.2, 20, amp=2.2), T.cracks(130, 22, .5, .26, part=.5) * .7) * (1 - m1); net = T.cracks(17, 24, .4, .3, part=-9) * ss(.75, 1.5, q) * (1 - m1); g, gi = T.grains(3., 26, fill=.7); und = tr - .45 + g * .25 + nz(8, 4, 27, gain=.75) * .15
    h = lerp(tr + .35 + br * 1.6 + nz(5, 3, 28) * .04 + edge_lift(T, m1, 2.6, .9) - ck * 1.6 - net * .4 + .9 * ss(.9, 1.5, q) * ss(.0, 1.2, nz(45, 3, 29)) * (1 - m1), und, m1); C = pal(H('b4b0a4', 'c0bcb0', 'c8c5ba'), .55 + .20 * nz(700, 5, 30) + .09 * br * 12 * .5); U = pal(H('8f887a', 'a59e90', 'b5ae9f'), .5 + .25 * nz(60, 5, 31)); U = over(U, H('6f675a'), g * (gi > .6) * .5); C = lerp(C, U, m1); C = over(C, H('cfccc2'), .4 * ss(.05, .5, T.b(m1, 1.5)) * (1 - m1))
    # розводи: кожна протічка лишила своє кільце
    rims = sum(k * np.exp(-((w - c) / s_) ** 2) for c, s_, k in ((.89, .030, .75), (1.12, .024, .55), (1.42, .028, .60), (1.75, .03, .4))); C = over(C, H('a38a68'), .40 * wet * ss(.7, 1.9, w)); C = over(C, H('74563a'), .60 * np.clip(rims, 0, 1) * ss(-1., .8, nz(120, 4, 32)) * wet ** .5); mz = ss(.6, 2.0, nz(260, 5, 34, gain=.62) * .8 + ss(.9, 1.7, w) * .9); mg, mi = T.grains(6.5, 33, fill=.75, rmin=.06, rmax=.44, sq=.6); C = over(C, H('38372f'), np.clip(mg * (mi < mz * .9) * 1.2, 0, 1) * .60 + .14 * mz * ss(-.5, 1.4, nz(12, 4, 36, gain=.8))); C = over(C, H('6e675a'), .30 * ss(.2, 2.1, nz(520, 6, 35, gain=.62))); C = mulc(C, 1 - .55 * np.maximum(ck, net * .7)); C = over(C, H('7b7262'), .3 * np.clip(T.b(ck, 4) * 2, 0, 1)); return dict(c=C, h=h * MM, r=np.clip(.93 - .04 * wet, .4, 1))
@mat('floor', 2.0, 54)
def floor(T):
    """Дощана підлога, колись пофарбована коричневою олійною фарбою: стерта до дерева, пил у щілинах"""
    K = boards(T, 15, 1, gap=3.2, joints=.8, wv=.02); G = grain(T, K, 10, ring=3.0); r, d = K['r'], K['d']; nz = T.nz; out = ss(.2, -.3, d); ck = np.maximum(checks(T, K, 30, 12, 380, 2.5 - .5 * r(13)), .5 * checks(T, K, 33, 6, 120, 2.4, .8)) * (1 - out); hb = wood_h(T, K, G, 40, .9, .8, .26, 2.6) - ck * 2.2; D, DX, DY, NR = nails(T, K, (.22, 1.22), 45, inset=.024); hd = ss(3.8, 3.3, D); hb = hb - 1.2 * np.exp(-(D / 6) ** 2) - hd * .3
    r0 = T.rng(3); scr = T.lines(T.walks(520, (.02, .35), .01, 46, wander=.07), w=1., val=list(r0.uniform(.08, .8, 520))); wear = nz(560, 5, 47, gain=.6) * .62 + nz(60, 5, 48, asp=(.45, 2.2), gain=.68) * .42 + (r(14) - .5) * .5 + .55 * (-hb + .1) * .30 + .55 * ss(5, 0, d) + .35 * scr + .30 * G['lw']; m = lost(T, wear + .16 * nz(4, 4, 49, asp=(.5, 4), gain=.8), .42, .22); thin = ss(-.7, .4, wear) * (1 - m)
    P_ = pal(H('45342b', '513e33', '5f4b3f'), .5 + .22 * nz(500, 4, 50) + .06 * nz(20, 4, 51)); W = pal(H('5f5143', '736352', '877764'), np.clip(.5 + (r(15) - .5) * .7 + .15 * nz(200, 4, 52, asp=(.3, 2)), 0, 1)); W = mulc(W, np.exp(-.38 * (G['lw'] - .35) + .12 * G['fib'] + .10 * G['fine'])); W = over(W, H('46362a'), G['kn'] * .6 + .30 * G['halo']); W = over(W, H('453a2f'), .55 * ss(-.2, 1.7, nz(150, 6, 53, asp=(.6, 1.6), gain=.66))); C = lerp(over(P_, W, thin * .38), W, m)
    C = mulc(C, 1 - .7 * ck); C = over(C, H('9a876e'), scr * .22); C = over(C, H('3a2c24'), .75 * np.exp(-(np.clip(D - 3, 0, 99) / 3.) ** 2) + hd * .3); h = lerp(hb * .97 + .22, hb, m) - scr * .12; h = lerp(h, -9 + 1.5 * nz(20, 3, 54), out); dust = ss(-.4, 1.7, nz(380, 5, 55, gain=.6)) * .55 + .5 * ss(7, 0, d); C = over(C, H('8a7d69'), .40 * dust * ss(-1, 1.2, nz(6, 4, 56, gain=.8))); C = over(C, H('6e6252'), out * .25)
    C = lerp(C, col(H('2a231c'), T.n), out * .85); g, gi = T.grains(8, 57, fill=.016, rmin=.05, rmax=.30, sq=1.1); C = over(C, pal(H('7f786a', '4a3f33', '8f8676'), gi), g * .8 * (1 - out)); h = h + g * .8 * (1 - out); return dict(c=C, h=h * MM, r=np.clip(lerp(.38 + .30 * thin + .22 * dust, .84, np.maximum(m, out)), .25, 1))
@mat('lino', 2.0, 55)
def lino(T):
    """Цементна плитка 200 × 200 мм у два кольори, свій візерунок: стерта, щербата, кілька битих"""
    nz = T.nz; S = T.S; nt = 10; w = S / nt; X, Y = T.x + nz(500, 3, 1) * .7 * MM, T.y + nz(500, 3, 2) * .7 * MM; i, j = np.floor(X / w).astype(int) % nt, np.floor(Y / w).astype(int) % nt; t = j * nt + i; r0 = T.rng(3); J = r0.standard_normal((100, 8)).astype(F4); R = r0.random((100, 10)).astype(F4); p, q = ((X / w) % 1 - .5) * w * 1000 - J[:, 0][t] * .5, ((Y / w) % 1 - .5) * w * 1000 - J[:, 1][t] * .5; a = J[:, 2][t] * .004; p, q = p + q * a, q - p * a
    d = 98.6 - np.maximum(np.abs(p), np.abs(q)) + nz(20, 4, 4) * .35; chk = (i + j) % 2; r = np.hypot(p, q); e = nz(9, 3, 5) * .35; dia = ss(.6, -.6, np.abs(p) + np.abs(q) - 60 + e); ring = ss(3.4, 2.4, np.abs(np.hypot(np.abs(p) - 100, np.abs(q) - 100) - 52 + e)); cor = ss(.6, -.6, np.hypot(np.abs(p) - 100, np.abs(q) - 100) - 30 + e); star = ss(.7, -.7, r - 26 * (.60 + .40 * np.abs(np.cos(2 * np.arctan2(q, p)))) + e)
    A = pal(H('837c6e', '938b7c', 'a19989'), np.clip(.5 + (R[:, 0][t] - .5) * .9 + .16 * nz(60, 4, 6), 0, 1)); B = pal(H('58443c', '654f46', '735c52'), np.clip(.5 + (R[:, 1][t] - .5) * .9 + .16 * nz(60, 4, 7), 0, 1)); G_ = pal(H('4b5150', '596060', '676d6b'), np.clip(.5 + (R[:, 2][t] - .5) * .9, 0, 1)); C = lerp(A, B, chk * 1.); C = lerp(C, lerp(B, A, chk * 1.), dia); C = lerp(C, G_, np.maximum(ring, star)); C = lerp(C, lerp(G_, A, chk * 1.), cor); C = mulc(C, np.exp(.045 * nz(4, 4, 8, gain=.85) + .05 * nz(24, 4, 9)))
    g, gi = T.grains(2.6, 10, fill=.5); C = over(C, pal(H('4d453c', 'b0a693'), gi), g * .16); wear = ss(-.4, 1.8, nz(480, 5, 11, gain=.6) + .25 * nz(18, 4, 12)); C = over(C, H('7f7769'), .50 * wear); ck = T.crk(T.walks(12, (.10, .42), .01, 13, wander=.16, jag=.12, branch=1.2), 1.1, 14, amp=1.6) * (R[:, 3][t] < .4); chip = ss(.0, .5, 1 - d / (2.2 + 10 * ss(.9, 2.4, nz(34, 4, 16)) + 24 * (R[:, 4][t] < .10) * ss(.2, 1.4, nz(60, 4, 17)))); out = ss(.35, -.25, d)
    lev = J[:, 3][t] * .45 + p / 100 * J[:, 4][t] * .3 + q / 100 * J[:, 5][t] * .3 - 1.6 * (R[:, 5][t] < .05); h = lev - 1.0 * (1 - np.sqrt(np.clip(1 - np.clip(1 - np.clip(d, 0, 9) / 1.6, 0, 1) ** 2, 0, 1))) + nz(70, 3, 18) * .12 + nz(4, 4, 19, gain=.85) * .05 - ck * 1.8 - chip * 2.4 * (1 + .3 * nz(6, 4, 20)); grt = -2.0 + .5 * nz(12, 4, 21) + .3 * g; h = lerp(h, grt, out)
    C = lerp(C, mulc(pal(H('6b6256', '857b6c', '988e7e'), .5 + .3 * nz(20, 4, 22)), 1 - .15 * nz(4, 3, 23)), chip * .95); C = mulc(C, 1 - .7 * ck); C = lerp(C, pal(H('3b352c', '4d463b', '5f5749'), .5 + .3 * nz(60, 4, 24)), out); C = over(C, H('4d4334'), .42 * ss(-.1, 1.8, nz(240, 6, 25, gain=.64)) + .30 * ss(7, 0, d)); C = over(C, H('8c806b'), .28 * ss(.3, 1.9, nz(330, 5, 26, gain=.62))); g2, gi2 = T.grains(8, 27, fill=.022, rmin=.05, rmax=.32, sq=1.1); C = over(C, pal(H('8b8374', '4a4034', '7d6d5a'), gi2), g2 * .8); h = h + g2 * .9
    return dict(c=C, h=h * MM, r=np.clip(lerp(.42 + .26 * wear + .10 * ss(-.1, 1.8, nz(240, 6, 25)), .92, np.maximum(chip, out)), .25, 1))
@mat('wood', 1.5, 56)
def wood(T):
    """Столярка всередині: двері, шафи, столи — шпон під темним лаком, потертий, подряпаний, місцями облущений"""
    K = boards(T, 5, 1, gap=.0, joints=0, wv=.10); K['d'] = K['d'] * 0 + 50; G = grain(T, K, 10, ring=3.6, knots=.5, wild=1.5); r = K['r']; nz = T.nz; jn = np.exp(-((K['A'] - np.abs(K['p'])) * 1000 / .8) ** 2) * .6; por = checks(T, K, 30, 3.2, 26, .9, .8); W = pal(H('64503d', '77614b', '8a735b'), np.clip(.5 + (r(14) - .5) * .8 + .16 * nz(240, 4, 40, asp=(.3, 2)), 0, 1)); W = mulc(W, np.exp(-.36 * (G['lw'] - .35) * (1 + .5 * nz(120, 3, 41, asp=(.4, 2))) + .13 * G['fib'] + .11 * G['fine'])); W = mulc(W, 1 - .34 * por); W = over(W, H('3f2a1c'), .6 * G['kn'] + .3 * G['halo'])
    r0 = T.rng(3); scr = T.lines(T.walks(260, (.01, .22), .006, 46, wander=.06), w=.9, val=list(r0.uniform(.10, .9, 260))); q = nz(330, 5, 47, gain=.6) * .60 + nz(34, 5, 48, asp=(.5, 2.), gain=.68) * .45 + .35 * scr; F1, _, _ = flakes(T, q, 7, 49, .55, .45); m = lost(T, F1 * .55 + q * .45 + .16 * G['fib'] - .25 * (G['lw'] - .35), 1.02, .42); cz = T.cracks(9, 53, .3, .25, part=-9, asp=(.8, 1.5)) * ss(.1, 1.2, q) * (1 - m); V = mulc(W, F4([.66, .54, .44])); V = over(V, H('3b2b20'), .30 * ss(-.4, 1.9, nz(300, 7, 54, asp=(.5, 1.8), gain=.72))); bare = over(mulc(W, .98), H('7a6d5d'), .40); C = lerp(V, bare, m); C = mulc(C, 1 - .30 * cz); C = over(C, H('a08a6c'), .45 * scr * ss(-.5, 1, nz(90, 3, 55)))
    # сліди склянок і плями
    rg = np.zeros((T.n, T.n), F4)
    for k in range(5): c = r0.uniform(0, T.S, 2); R_ = r0.uniform(32, 44); dd = np.hypot((T.x - c[0] + T.S / 2) % T.S - T.S / 2, (T.y - c[1] + T.S / 2) % T.S - T.S / 2) * 1000; rg = np.maximum(rg, np.exp(-((dd - R_ + nz(30, 3, 60) * .8) / 1.6) ** 2) * ss(-.7, .8, nz(60, 3, 61 + k)))
    C = over(C, H('9d8b70'), .22 * rg); du = ss(-.2, 2.2, nz(180, 7, 56, gain=.78) + .2 * nz(4, 3, 59)); C = over(C, H('83755f'), .24 * du); C = mulc(C, 1 - .5 * jn); C = over(C, H('33271d'), .26 * ss(.2, 2.2, nz(260, 7, 57, asp=(.6, 1.5), gain=.75))); C = sat(C, .80); h = .10 * (G['lw'] - .4) + .05 * G['fib'] + (r(10) - .5) * .25 + nz(300, 3, 58) * .25 - por * .12 - scr * .12 - jn * .25 + (1 - m) * .12 + edge_lift(T, m, 1., .10) - cz * .08; return dict(c=C, h=h * MM, r=np.clip(lerp(.30 + .10 * cz + .24 * du + .12 * rg, .78, m), .2, 1))

@mat('pwood', 1.0, 57)
def pwood(T):
    """Фарбована столярка: рами, двері, лавки, полиці — сіро-блакитна олійна фарба з мазками, сіточкою і сколами до дерева"""
    K = boards(T, 5, 1, gap=.0, joints=0, wv=.08); jn = np.exp(-((K['A'] - np.abs(K['p'])) * 1000 / .9) ** 2); K['d'] = K['d'] * 0 + 50; G = grain(T, K, 10, ring=3.2, knots=.7); r = K['r']; nz = T.nz; ck = np.maximum(checks(T, K, 30, 7, 260, 2.3, .6), .7 * jn * ss(-.6, .6, nz(150, 3, 31, asp=(.3, 2)))); hb = wood_h(T, K, G, 40, .3, .25, .16, 0) - ck * 1.2
    r0 = T.rng(3); scr = T.lines(T.walks(120, (.01, .16), .006, 46, wander=.06), w=.8, val=list(r0.uniform(.15, 1, 120))); q = nz(300, 5, 47, gain=.62) * .58 + nz(40, 5, 48, asp=(.45, 2.2), gain=.70) * .56 + .5 * ck + .3 * G['kn'] + .7 * T.b(scr, 1.) + .14 * G['fib']; d1, e1, a1, _ = T.vor(7, 203, 1., (.6, 3.2), nz(8, 4, 204, asp=(.7, 2)) * 1.0 * MM, nz(8, 4, 205, asp=(.7, 2)) * 2.4 * MM); _, _, a2, _ = T.vor(3.2, 206, 1., (.7, 2.4)); F = q + (a1 - .5) * .8 + (a2 - .5) * .4; m1 = lost(T, F, .94, .05); m2 = lost(T, F, 1.24, .06); alli = np.clip(.5 + (.55 * T.px * 1000 + .12 - e1 * .5) / (T.px * 1000), 0, 1) * ss(.2, 1.2, q) * (1 - m1)
    br = warp(nz(30, 5, 60, asp=(.10, 3.2), gain=.70), nz(160, 3, 61) * 3 * MM / T.px, 0) * ss(-1.6, .8, nz(110, 3, 62)); h = lerp(hb * .8 + .35 + br * .022 + edge_lift(T, m1, 1.2, .30) - alli * .25, lerp(hb * .95 + .14, hb, m2), m1); top = pal(H('63716d', '707d78', '7d8983', '8a948d'), .5 + .14 * nz(320, 6, 209, gain=.7) + .045 * br + .06 * nz(20, 4, 210)); yel = ss(-.2, 2., nz(180, 6, 211, gain=.7)); top = over(top, H('85805f'), .20 * yel); old = pal(H('7d745f', '978d76', 'a69d88'), .5 + .3 * nz(50, 5, 213)); W = pal(H('5a5145', '6f6556', '827867'), np.clip(.5 + (r(14) - .5) * .5 + .12 * nz(160, 4, 214, asp=(.3, 2)), 0, 1)); W = mulc(W, np.exp(-.4 * (G['lw'] - .35) + .12 * G['fib'] + .1 * G['fine'])); W = over(W, H('4a4037'), .4 * ss(-.2, 1.6, nz(60, 6, 215, gain=.75)))
    C = lerp(mulc(top, 1 - .45 * alli), lerp(old, W, m2), m1); C = over(C, H('b7b9ae'), .45 * ss(.06, .5, T.b(m1, .8)) * (1 - m1)); C = over(C, H('8d8a7d'), .35 * scr * (1 - m1)); C = mulc(C, 1 - .7 * ck); gr = ss(0, 2.3, nz(150, 7, 216, gain=.78) + .2 * nz(4, 3, 217)); C = over(C, H('4a4236'), .36 * gr + .22 * T.streaks(218, 14, 420, .9)); C = over(C, H('3b342b'), .5 * ss(.05, .5, T.cav(h * MM, 4) / MM)); return dict(c=C, h=h * MM, r=np.clip(lerp(.40 + .10 * alli + .22 * gr, .86, m1), .25, 1))
@mat('iron', 1.0, 58)
def iron(T):
    """Чорний метал: чавунна піч, ліжка, решітки, інструмент — темна окалина, рудий наліт, затерті до блиску місця"""
    nz = T.nz; r0 = T.rng(1); cast = nz(5, 5, 2, gain=.85) * .10 + nz(26, 4, 3) * .12 + nz(210, 3, 4) * .5; pit = ss(1.2, 2.2, nz(7, 5, 5, gain=.75) + .5 * nz(120, 4, 6)); sc = T.lines(T.walks(160, (.01, .22), .006, 7, wander=.05), w=.9, val=list(r0.uniform(.15, 1, 160))); R = nz(260, 6, 8, gain=.68) * .62 + nz(30, 6, 9, gain=.78) * .55 + .5 * pit + .2 * nz(4, 3, 10, gain=.9); R = np.maximum(R, T.run(np.clip(R - 1.0, 0, 1.4).astype(F4), 80, wob=3, s=11) * .8 + .2 * nz(8, 4, 12, asp=(.4, 3)))
    C = pal(H('2f2d2b', '3b3937', '484542'), .5 + .12 * nz(200, 6, 13, gain=.72) + .10 * nz(9, 5, 14, gain=.8)); t1 = ss(-.1, 1.3, R); t2 = ss(.95, 1.7, R); C = over(C, H('57402f'), .55 * t1); C = lerp(C, rust_col(T, 15, .50, 1.1), t2 * .92); rub = ss(.6, 1.9, nz(240, 5, 16, gain=.6) + .35 * nz(12, 4, 17, asp=(2, .6)) - .7 * R) ; C = over(C, H('6a6865'), .45 * rub); C = over(C, H('8a8781'), .55 * sc * (1 - .7 * t2)); C = over(C, H('6d6253'), .22 * ss(.1, 2.2, nz(140, 7, 18, gain=.8))); h = cast - .7 * pit + t2 * (.25 + .25 * nz(7, 4, 19, gain=.8)) - .1 * sc
    return dict(c=C, h=h * MM, r=np.clip(.62 - .22 * rub + .30 * t2 + .05 * nz(20, 4, 20) - .15 * sc, .22, 1), m=np.clip(.7 * rub + .5 * sc, 0, 1) * (1 - t2) * .6)

@mat('oldwood', 1.5, 59)
def oldwood(T):
    """Старе сіре дерево суцільним полотном, без щілин: стовпи, балки, жердини, дошки паркана, ящики — кожна дошка бере свій випадковий шматок"""
    K = boards(T, 5, 1, gap=.0, joints=0, wv=.10); K['d'] = K['d'] * 0 + 50; R = K['R']; R[:, 10] = R[:, 12] = .5; R[:, 14] = .5 + (R[:, 14] - .5) * .25; R[:, 15] = .42 + (R[:, 15] - .5) * .25; G = grain(T, K, 10, ring=3.3, knots=1.2, wild=1.4); r, nz = K['r'], T.nz; ck = np.maximum(checks(T, K, 30, 12, 420, 2.0, .55), .7 * checks(T, K, 33, 6, 140, 1.7, .8))
    h = wood_h(T, K, G, 40, .0, .0, .34, 0) - ck * 3.0 - .8 * ss(.9, 1.8, nz(60, 4, 41, asp=(.25, 3))) * (1 - G['lw']) + nz(9, 4, 42, asp=(.5, 5), gain=.7) * .10; C = old_wood(T, K, G, 50, .14, .55, .55); C = mulc(C, 1 - .78 * ck); C = over(C, H('2b2723'), .7 * ss(.6, 4, T.cav(h * MM, 9) / MM)); C = over(C, H('8a8272'), .22 * ss(.15, .5, T.nrm(T.b(h * MM, 1.5))[..., 1])); return dict(c=C, h=h * MM, r=np.clip(.90 - .05 * G['lw'], .5, 1))
# ══════════════ швидкий огляд без Blender: сонце гри навскіс, тінь по карті висот ══════════════
def relight(T, C, h, r, az=-55., el=38., crop=None, sky=.30, sun=2.9):
    a, e = math.radians(az), math.radians(el); L = np.array([math.sin(a) * math.cos(e), math.sin(e) * .75, math.cos(a) * math.cos(e)]); L /= np.linalg.norm(L); N = T.nrm(h); nl = np.clip(N @ L.astype(F4), 0, 1); sh = np.ones_like(h); dx, dy = L[0] / L[2], -L[1] / L[2]          # L: X вправо, Y вгору, Z від стіни
    for k in range(1, 26): z = k * .8 * T.px * 1.0 * (1 + k * .09); q = warp(h, z * dx / T.px, z * dy / T.px); sh = np.minimum(sh, 1 - ss(0, .7 * T.px, q - h - z * .985))
    ao = np.clip(1 - sum(np.clip(T.cav(h, m) / (m * MM), 0, 1) * k for m, k in ((4, .8), (14, 1.2), (45, 1.4))), .15, 1); V = np.array([0, 0, 1.]); Hh = L + V; Hh /= np.linalg.norm(Hh); al = np.clip(r, .05, 1) ** 2; nh = np.clip(N @ Hh.astype(F4), 0, 1); D = al * al / (math.pi * ((nh * nh) * (al * al - 1) + 1) ** 2)
    I = C * (F4([1., .86, .68]) * (sun * nl * sh)[..., None] + F4([.80, .92, 1.12]) * (sky * ao * (.75 + .25 * N[..., 1]))[..., None] * 1.6 + F4([.9, .75, .55]) * .10) + (.04 * D * nl * sh * .6)[..., None] * F4([1., .86, .68]); I = I * .62; I = I * (2.51 * I + .03) / (I * (2.43 * I + .59) + .14); return srgb(np.clip(I, 0, 1))
def view(T, m, path, name):
    from br3_scan import write
    I = relight(T, m['c'], m['h'], m['r']); n = T.n; k = 1000; z = min(int(.62 / T.px), n)                                                                         # ліворуч — уся плитка 2×2 зменшена, праворуч — шматок 62 см зблизька
    a = cv2.resize(np.tile(I, (2, 2, 1)), (k, k), interpolation=cv2.INTER_AREA); c = cv2.resize(I[n // 3:n // 3 + z, n // 4:n // 4 + z] if n // 3 + z <= n else I[:z, :z], (k, k), interpolation=cv2.INTER_CUBIC); write(path, np.concatenate([a, c], 1))
def run_py(names, n, out, vw):
    for nm in names:
        S, seed, fn = MATS[nm]; t = time.time(); T = Tile(S, n, seed); m = fn(T); m = {k: np.asarray(v, F4) for k, v in m.items() if v is not None}; os.makedirs(out + '/raw', exist_ok=True); L = lum(m['c']); h = m['h'] * 1000
        if not vw or n >= 2048: np.savez(out + '/raw/%s.npz' % nm, size=S, **m)
        print('%-10s %.1f с | світлість %.3f (%.3f…%.3f) | колір %s | рельєф мм %.1f…%.1f (1%%…99%%: %.1f…%.1f) | шорсткість %.2f' % (nm, time.time() - t, L.mean(), np.percentile(L, 1), np.percentile(L, 99), '/'.join('%.3f' % q for q in m['c'].mean((0, 1))), h.min(), h.max(), np.percentile(h, 1), np.percentile(h, 99), m['r'].mean()), flush=True)
        if vw: os.makedirs(out + '/view', exist_ok=True); view(T, m, out + '/view/%s.png' % nm, nm)

def look(names, out):                                   # переглянути готові знімки master/ під низьким сонцем → view/m_<назва>.png
    from br3_scan import read; import json
    for nm in names:
        f = out + '/master/' + nm; j = json.load(open(f + '.json')); C = lin(read(f + '_color.png')); h = read(f + '_height.png') * (j['height_max'] - j['height_min']); T = Tile(j['size'], C.shape[0]); os.makedirs(out + '/view', exist_ok=True); view(T, dict(c=C.astype(F4), h=h.astype(F4), r=read(f + '_rough.png')), out + '/view/m_%s.png' % nm, nm)

# ══════════════ знімок справжньої геометрії (Blender) ══════════════
def moss_src(S, rng, mat, k=10):
    """Подушечки моху радіусом 1 (потім масштаб): купол із пагонів, на кожному — зірочка з 6 листочків; атрибут tip: 0 — низ, 1 — кінчик"""
    out = []
    for q in range(k):
        n = 84; r = np.sqrt(rng.random(n)); a = rng.uniform(0, 6.283, n); sq = rng.uniform(.75, 1); x, y = r * np.cos(a), r * np.sin(a) * sq; z = .62 * np.sqrt(np.clip(1 - r ** 2, 0, 1)) * rng.uniform(.75, 1.12, n) + .05; V, F, A = [], [], []
        for i in range(n):
            d = np.array([x[i] * .8 + rng.normal(0, .15), y[i] * .8 + rng.normal(0, .15), z[i] + .45]); d /= np.linalg.norm(d); u = np.cross(d, [.3, .9, .2]); u /= np.linalg.norm(u); w = np.cross(d, u); L = rng.uniform(.17, .30); ph = rng.uniform(0, 6.28); p = np.array([x[i], y[i], z[i]])
            for j in range(6):
                b = ph + j * 1.0472 + rng.normal(0, .12); e = u * math.cos(b) + w * math.sin(b); t = -u * math.sin(b) + w * math.cos(b); m = len(V); V += [p - d * .10, p + e * L * .5 + t * L * .17 + d * L * .16, p + e * L + d * L * rng.uniform(-.1, .35), p + e * L * .5 - t * L * .17 + d * L * .16]; F += [[m, m + 1, m + 2, m + 3]]; A += [0., .45, 1., .45]
        nb = 20; th = np.arange(nb) / nb * 6.2832; m = len(V); V += [np.array([.98 * math.cos(t), .98 * math.sin(t) * sq, -.05]) for t in th] + [np.array([.62 * math.cos(t), .62 * math.sin(t) * sq, .40]) for t in th] + [np.array([0, 0, .56])]; F += [[m + i, m + (i + 1) % nb, m + nb + (i + 1) % nb, m + nb + i] for i in range(nb)] + [[m + nb + i, m + nb + (i + 1) % nb, m + 2 * nb, m + 2 * nb] for i in range(nb)]; A += [0.] * (2 * nb + 1)
        ob = S.mesh('moss%d' % q, np.array(V), [list(dict.fromkeys(f)) for f in F], mat, False, {'tip': np.array(A)}, link=False); out.append(ob)
    return out
def moss_mat(S):
    m = S.Sh('moss'); t, tip = m.oattr('tint'), m.attr('tip'); dry = m.oattr('dry'); c = m.mix(m.ramp(t, [(0., hexc('2b301c')), (.5, hexc('3e4425')), (1., hexc('53532c'))]), hexc('6d6238'), dry); c = m.mix(m.mul(c, .42), m.mul(c, 1.55), tip); return m.out(c, rough=.95)
def litter_mat(S):
    m = S.Sh('litter'); return m.out(m.mul(m.attr('col', vec=True), m.noise(m.co(), 300, 3, torus=False) * .5 + .75), rough=.85)
def needles(S, rng, mat, k=5):                           # пара сухих соснових голок
    out = []
    for q in range(k):
        V, F, C = [], [], []
        for b in range(2):
            L = rng.uniform(.045, .065); a = (-1) ** b * rng.uniform(.03, .10); kx = rng.uniform(-.25, .25); t = np.linspace(0, 1, 8); X = t * L; Y = a * X + kx * X * X / L * .5; w = .0007 * (1 - .7 * t ** 3); m = len(V)
            for i in range(8): V += [[X[i], Y[i] + w[i], .0008], [X[i], Y[i], .0016], [X[i], Y[i] - w[i], .0008]]; C += [[.16, .10, .055]] * 3
            for i in range(7): o = m + i * 3; F += [[o, o + 3, o + 4, o + 1], [o + 1, o + 4, o + 5, o + 2]]
        out.append(S.mesh('needle%d' % q, np.array(V), np.array(F), mat, True, {'col': np.array(C) * rng.uniform(.7, 1.3)}, link=False))
    return out
def leaves(S, rng, mat, k=6, L0=(.028, .045), cols=('6b4a2c', '7d5c34', '4c3826', '8a7040')):   # сухий березовий листок: скручений, з жилками
    out = []
    for q in range(k):
        L = rng.uniform(*L0); n, m = 26, 13; t = np.linspace(0, 1, n)[:, None]; v = np.linspace(-1, 1, m)[None]; w = L * .40 * np.sin(np.pi * np.clip(t, 0, 1) ** .72) ** .8 * (1 + .07 * np.sin(t * 95)); X = t * L - np.abs(v) * w * .25; Y = v * w; cu, cl = rng.uniform(.25, .7), rng.uniform(-.5, .9); Z = .002 + cu * Y ** 2 / (L * .4) + cl * .25 * (X - L * .5) ** 2 / L + .0009 * np.cos(v * 3.14 * 2 + t * 24) ; vein = np.exp(-(np.abs(Y) / .0005) ** 2) + .7 * np.exp(-((((X + np.abs(Y) * .9) / L * 9) % 1 - .5) / .09) ** 2); c = np.array(hexc(cols[rng.integers(len(cols))]))[None, None] * (1 - .38 * vein[..., None]) * (.8 + .4 * rng.random((n, m, 1)))
        i = (np.arange(n - 1)[:, None] * m + np.arange(m - 1)[None]).ravel(); out.append(S.mesh('leaf%d' % q, np.stack([X, Y, Z], -1).reshape(-1, 3), np.stack([i, i + 1, i + m + 1, i + m], -1), mat, True, {'col': c.reshape(-1, 3)}, link=False))
    return out
def add_moss(S, rng, z, dens=30000, r=(.0042, .0125)):  # dens — спроб на м²; розмір подушечки росте з маскою
    ms, h = z['ms'], z['h']; mat = moss_mat(S); src = moss_src(S, rng, mat); A = z['size'] ** 2; n = int(dens * A); P_ = rng.uniform(-z['size'] / 2, z['size'] / 2, (n, 2)); m = S.at(ms, P_[:, 0], P_[:, 1]); H_ = S.at(h, P_[:, 0], P_[:, 1]); keep = m + rng.normal(0, .06, n) > .50; k = 0; px = z['size'] / h.shape[0]; gx = (np.roll(h, -3, 1) - np.roll(h, 3, 1)) / (6 * px); gy = (np.roll(h, 3, 0) - np.roll(h, -3, 0)) / (6 * px)
    for i in np.nonzero(keep)[0]:
        x, y = P_[i]; s_ = r[0] + (r[1] - r[0]) * np.clip((m[i] - .5) * 2.2, 0, 1) * rng.uniform(.4, 1); a, b = np.clip(S.at(gx, x, y), -1.2, 1.2), np.clip(S.at(gy, x, y), -1.2, 1.2); S.inst(src[rng.integers(len(src))], (x, y, H_[i] - s_ * .12), (math.atan(b), -math.atan(a), rng.uniform(0, 6.28)), (s_, s_, s_ * rng.uniform(.7, 1.1)), tint=rng.random(), dry=float(np.clip(rng.normal(.18, .25), 0, 1))); k += 1
    S.log('мох:', k, 'подушечок')
def drop(S, rng, z, src, n, mask=None, sc=(.8, 1.2)):    # розкласти дрібні речі на поверхню, повернувши за нахилом
    h = S.blur(z['h'], 6); px = z['size'] / h.shape[0]; gx = (np.roll(h, -4, 1) - np.roll(h, 4, 1)) / (8 * px); gy = (np.roll(h, 4, 0) - np.roll(h, -4, 0)) / (8 * px); k = 0
    for _ in range(n * 60):
        if k >= n: break
        x, y = rng.uniform(-z['size'] / 2, z['size'] / 2, 2)
        if mask is not None and S.at(mask, x, y) < rng.random(): continue
        a, b = float(S.at(gx, x, y)), float(S.at(gy, x, y)); S.inst(src[rng.integers(len(src))], (x, y, float(S.at(z['h'], x, y)) + .0004), (math.atan(b), -math.atan(a), rng.uniform(0, 6.28)), rng.uniform(*sc)); k += 1
def extras(S, nm, z, rng):
    if nm in ('slate', 'tiles'):
        add_moss(S, rng, z, 34000 if nm == 'slate' else 42000); lm = litter_mat(S); low = np.clip(S.cavity(z['h'], z['size'] / z['h'].shape[0], .035) / .006, 0, 1); drop(S, rng, z, needles(S, rng, lm), 26, low); drop(S, rng, z, leaves(S, rng, lm), 5, low)
def run_bl(names, out, samples, res):
    import br3_scan as S
    for nm in names:
        z = dict(np.load(out + '/raw/%s.npz' % nm)); z['size'] = float(z['size']); rng = S.begin(z['size'], res, 5); os.makedirs(out + '/master', exist_ok=True); m = S.Sh(nm); m.out(m.tex(z['c'], name=nm + 'c', color=True), rough=m.tex(z['r'], name=nm + 'r'), metal=m.tex(z['m'], name=nm + 'm') if 'm' in z else 0.); S.grid(z['h'], m); extras(S, nm, z, rng); S.log(nm, 'геометрія готова')
        def post(q): q['color'] = q['color'] * (1 - .62 * (1 - q['ao'] ** 1.15))[..., None]; return q      # дрібна тінь у заглибинах — частина знімка
        q = S.shoot(out + '/master/' + nm, samples, .05, post=post); S.seam(q)

if __name__ == '__main__':
    A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]; opt = lambda k, d: A[A.index(k) + 1] if k in A else d; n = int(opt('--n', 2048)); out = opt('--out', OUT); vals = {opt(k, None) for k in ('--n', '--out', '--spp', '--res')}; names = [a for a in A if not a.startswith('--') and a not in vals]; names = list(MATS) if not names or 'all' in names else names
    if bpy is None: look(names, out) if '--look' in A else run_py(names, n, out, '--view' in A)
    else: run_bl(names, out, int(opt('--spp', 40)), int(opt('--res', 2048)))
