# rev2_gun.py — власний великий револьвер для режиму «Револьвер» (rev2): уся модель із нуля, повторювано.
# Запуск: E:/Blender/blender.exe --background --factory-startup --threads 8 --python blender/rev2_gun.py -- <крок>
#   all [вихід.glb]  — УСЕ від нуля (≈ 4 хв): числа, моделі, запікання, фарба, збирання → public/revolver2/gun.glb (або вказаний файл)
#   draft            — чернетка: ігрова сітка з простими матеріалами → робоча тека, draft.glb (public не чіпає)
#   json             — лише числа public/revolver2/gun.json
#   geo              — висока й ігрова моделі, розгортка, пакування → робоча тека
#   bake             — запікання (нормалі, матеріали, затінення)
#   look <вид> …     — знімки Cycles
# Задум: рама відкрита ззаду й зліва. Верхня планка тримається за низ лише правою дугою («гак»), тому шість денець видно цілком,
# а курок сидить на низькій осі й у зведеному стані йде вниз-назад, не закриваючи жодної камори камері з-за лівого плеча.
# Осі тут: мм, X праворуч, Y до дула, Z вгору. У грі: x = Y/10, y = Z/10, z = X/10 (сантиметри, ствол уздовж +X).
import os, sys, json, struct
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
for _f in ('rev2_kit.py', 'rev2_look.py', 'rev2_bake.py'): exec(open(HERE + '/' + _f, encoding='utf-8').read())
WORK = os.environ.get('REV2_WORK') or 'E:/KICKplay-work/rev2/work/gun'
OUTD = ROOT + '/public/revolver2'

# ── головні розміри ──
RC = 15.6                    # радіус кола камор
RIM, RIMT = 7.3, 1.6         # фланець патрона: радіус і товщина (денце — площина y = 0)
CAS = 6.35                   # гільза
CHR = 6.5                    # камора
CR = 25.0                    # барабан
Y0, Y1 = 1.7, 50.0           # задній і передній торці барабана
BORE = 6.35                  # канал ствола
BR = 10.8                    # ствол зовні
MUZ = 200.0                  # дуло
TOP = 34.5                   # верх планки й ребра
HW = 8.5                     # пів ширини рами
CRANE = (-3.6, -32.4)        # вісь відкидання (x, z): так далеко, щоб барабан не чіпляв планку, а гільзи — важіль замка
HPIN = (-17.0, -27.0)        # вісь курка (y, z)
TPIN = (12.0, -35.0)         # вісь спуску (y, z)
STROKE = 30.0                # хід екстрактора
LOWEST = (-46.0, -125.0)     # найнижча точка руків'я (y, z) — ним зброя стоїть на столі

def pol(r, a): return r * sin(rad(a)), r * cos(rad(a))     # (x, z): кут від верху за годинниковою, якщо дивитись ззаду
def cylY(r, y0, y1, x=0, z=0, m='blue', n=None): return lathe([(y0, r), (y1, r)], (x, 0, z), (0, 1, 0), n, m)
Hh = lambda h, l: h if LV == 'H' else l

# ── барабан ──
def star_outline(R, gap, n=8):   # зірка: круг R мінус шість камор (точки x, z)
    P = []; c = CHR + gap; d = acos((R * R + RC * RC - c * c) / (2 * R * RC)); p = acos(max(-1, min(1, (RC * RC + c * c - R * R) / (2 * RC * c))))
    for k in range(6):
        a = rad(60 * k)
        for j in range(n + 1): w = a + pi + p - 2 * p * j / n; P.append((RC * sin(a) + c * sin(w), RC * cos(a) + c * cos(w), 0, 1 if j in (0, n) else 0))
        for j in range(1, 3): w = a + d + (rad(60) - 2 * d) * j / 3; P.append((R * sin(w), R * cos(w), 0, 0))
    return P
def p_cyl():
    grp('cyl', 'CYL')
    c = lathe([(0, 23.2), (0, CR - .7), (.7, CR), (Y1 - 5.5, CR), (Y1 - 2.4, CR - .8), (Y1 - .6, CR - 2.4), (Y1, CR - 3.4)], n=Hh(144, 72), m='blue')
    c = cut(c, cylY(23.2, -1, Y0, n=Hh(144, 72)), *[cylY(CHR, Y0 - 1, Y1 + 1, *pol(RC, 60 * k), 'bore', Hh(56, 24)) for k in range(6)]); T = []
    for k in range(6):   # доли — видовжена крапля, що мілішає назад
        r = 9.2; x, z = pol(CR + r - 3.9, 60 * k + 30); w = Hh((10, 20, 32, 45, 60, 75, 90), (24, 55, 90)); T.append(lathe([(15.5, 0)] + [(15.5 + r * 1.7 * (1 - cos(rad(q))), r * sin(rad(q))) for q in w] + [(Y1 + 1, r)], (x, 0, z), n=Hh(96, 40), m='blue'))
    c = cut(c, *T); T = []
    for k in range(6):   # пази фіксатора з пологим заходом
        T.append(mv(prism('z', [(-2.3, 6.8, 1.1), (2.3, 6.8, 1.1), (2.3, 13.0, 1.1), (-2.3, 13.0, 1.1)], CR - 1.7, CR + 2, m='blue'), rot(60 * k, 'Y')))
        if H(): T.append(mv(prism('y', [(2.0, 23.95), (8.2, 23.66), (8.2, 28), (2.0, 28)], 7.7, 12.1, m='blue'), rot(60 * k, 'Y')))
    c = cut(c, *T)
    emit(cut(c, prism('y', star_outline(14.35, -.12, Hh(14, 6)), Y0 - 1, Y0 + 2.4, m='blue'), cylY(4.5, Y0 + 2, Y1 + 1, m='bore', n=20)))
def p_star():
    grp('star', 'STAR')
    s = prism('y', star_outline(14.2, .05, Hh(14, 6)), Y0 + .02, Y0 + 2.3, m='star'); T = []
    for k in range(6):   # храповик: шість косих зубців
        for a, r in ((0, 6.9), (9, 6.8), (16, 6.3), (50, 4.9), (56, 5.1)) if H() else ((0, 6.9), (13, 6.5), (51, 4.9)): T.append((r * sin(rad(60 * k + a)), r * cos(rad(60 * k + a)), 0, 1 if a in (0, 56) else 0))
    s = fuse(s, prism('y', T, -1.6, Y0 + 1, .35, 0, m='star'))
    s = cut(s, lathe([(-3, 3.7), (-1.3, 3.5), (-.7, 3.0), (.5, 2.9)], m='star', n=Hh(64, 20))); emit(s)
    emit(lathe([(-1.35, 0), (-1.32, 1.0), (-1.05, 1.9), (-.55, 2.5), (.3, 2.75), (1, 2.75)], m='bright', n=Hh(64, 20)))
    emit(lathe([(3.5, 2.5), (98, 2.5)], m='bright', n=Hh(48, 14))); t = lathe([(97, 2.6), (97.8, 3.3), (107.2, 3.3), (108.4, 2.5)], m='bright', n=Hh(64, 16))
    if H(): t = cut(t, *[lathe([(98.6 + q * 1.5, 3.0), (98.6 + q * 1.5, 4), (99.3 + q * 1.5, 4), (99.3 + q * 1.5, 3.0)], n=64, m='bright') for q in range(0)])
    emit(t)
CR0, CR1 = 5.0, 9.8           # плече крана: радіуси довкола осі відкидання й осі барабана
def crane_hull(g=0.):   # обрис плеча (x, z) — оболонка двох кіл, g — запас довкола
    x, z = CRANE; R0, R1 = CR0 + g, CR1 + g; L = hypot(x, z); b = atan2(-x, -z); a = acos((R1 - R0) / L); n = Hh(24, 8); P = []
    for j in range(n + 1): w = b - a + 2 * a * j / n; P.append((R1 * sin(w), R1 * cos(w)))
    for j in range(n + 1): w = b + a + (2 * pi - 2 * a) * j / n; P.append((x + R0 * sin(w), z + R0 * cos(w)))
    return P
def p_crane():
    grp('crane', 'CRANE'); x, z = CRANE
    a = prism('y', crane_hull(), 51.0, 57.0, .8, .3, m='blue', rnd=True); a = sect(a, cylY(hypot(x, RC - 8.6 - z) - .65, 50, 58, x, z, 'blue', Hh(160, 64)))   # згори виїмка під ствол
    a = fuse(a, cylY(4.2, 44, 52, 0, 0, 'bright', Hh(48, 18)), lathe([(56, 3.9), (69.4, 3.9), (70.2, 3.0)], (x, 0, z), (0, 1, 0), Hh(48, 16), 'blue')); emit(cut(a, cylY(2.75, 40, 60, 0, 0, 'bore', Hh(40, 14))))

# ── рама ──
# лінії збоку (y, z): спинка й перед руків'я згори вниз, межа сталі й дерева ззаду наперед
G_BACK = [(-46.2, -21.4), (-50.0, -27.6), (-51.7, -35), (-53.0, -46), (-56.6, -60), (-63.2, -77), (-71.8, -95), (-80.6, -110.5), (-85.8, -119.5)]
G_FRONT = [(-9, -33), (-14.6, -47), (-21.4, -59.5), (-29.2, -74), (-34.6, -89), (-37.4, -103), (-39.4, -114), (-42.6, -122.0)]
SEAM = [(-59, -50.5, 'k'), (-53.0, -44.8), (-46.2, -40.2), (-38, -37.6), (-29, -37.8), (-21.6, -40.2), (-15.4, -43.6), (-6, -49.6, 'k')]
BUTT = [(-86.2, -120.0), (-85.4, -122.2), (-82.4, -123.4)]; STRAP = 4.7; S_IN = [(-66.5, -112, 'k'), (-56.5, -88), (-47, -64), (-42.5, -50, 'k')]                                                                                # п'ятка: спинка загинається під руків'я
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))
def frame_line():   # контур рами збоку: планка під барабаном, горб із курком, спинка руків'я (та сама поверхня аж до п'ятки) і назад усередині дерева
    return [(4, 26.2, 'k'), (57.4, 26.2, 'k'), (57.4, -26.4, 'k'), (-1.2, -26.4, 'k'), (-8.2, -24.7), (-16.2, -20.6), (-24.6, -17.0), (-32.8, -15.5), (-40.2, -17.1)] + G_BACK[:4] + [(y - .3, z - .1) for y, z in G_BACK[4:]] + [(y - .3, z - .3) for y, z in BUTT] + [(-70, -123.9, 'k')] + S_IN + [(-15.4, -50, 'k'), (-14.6, -47.5), (-10.6, -41.4), (-5.5, -38.9), (0, -38.4), (30, -38.4), (52, -38.4), (62, -36.6), (68.6, -30), (71.2, -20), (72, -10, 'k'), (72, TOP, 'k'), (4, TOP, 'k')]
def edge_r(y, z):   # горб заокруглений сильніше за планку; спинка між щічками дедалі пласкіша
    if z < -46: return 7.6 - 5.4 * sm(46, 66, -z) if y < np.interp(-z, [-q[1] for q in G_BACK], [q[0] for q in G_BACK]) + 3 else 1.9
    return 1.9 + 5.7 * sm(-3, -31, y) if y < -3 and (z > -31 or y < -42) else 1.9
def strap_end():   # зад верхньої планки: ліворуч плавно відходить, щоб відкрити верхню камору, і тоншає
    zb = spline([-10.4, -7, -3, 2, 9], [29.6, 28.1, 26.9, 26.2, 26.2]); zt = spline([-10.4, -9.4, -7.5, 9], [32.9, 33.9, TOP, TOP]); S = []
    for y in Hh([-10.4 + 15.4 * (1 - cos(pi / 2 * i / 34)) for i in range(35)] + [9], [-10.4, -9.9, -8.6, -6.4, -3.2, .6, 5, 9]):
        xl = -HW + 10.6 * (1 - sqrt(max(0, 1 - (max(0, 5 - y) / 15.4) ** 2))); xr = HW - 2.6 * (1 - sqrt(max(0, 1 - (max(0, -6.4 - y) / 4) ** 2))); a, b = zb(y), zt(y); r = min(1.9, (b - a) * .46, (xr - xl) * .46); S.append([(x, y, z) for x, z in rrect(xl, xr, a, b, r, Hh(8, 4))])
    return loft(S, 'blue')
def under_seam(d, y1=99):   # усе нижче межі з деревом (d — запас під дерево), до y1 ззаду
    C = [(y, z - d, *k) for y, z, *k in cur(SEAM)]
    if y1 < 99: C = [q for q in C if q[0] > y1]
    return C + [(-6, -140, 0, 1), (C[0][0], -140, 0, 1)]
def strap_room(g):   # місце під сталеву спинку в дереві
    return prism('x', cur([(-42.5 + g, -36, 'k')] + [(y + g, z, *k) for y, z, *k in S_IN[::-1]] + [(-70 + g, -135, 'k'), (-110, -135, 'k'), (-110, -36, 'k')]), -STRAP - g, STRAP + g, m='wood')
def p_frame():
    grp('frame', 'FRAME')
    f = prismv('x', cur(frame_line()), -HW, HW, edge_r, k=Hh(None, 4)); z = Hh(0, .15)
    u = under_seam(z)[:-1] + [(-95, -140, 0, 1), (-95, -50.5 - z, 0, 1)]; f = cut(f, prism('x', u, STRAP, 20, m='blue'), prism('x', u, -20, -STRAP, m='blue'), prism('x', under_seam(z, -40), -STRAP - 1, STRAP + 1, m='blue')); f = fuse(f, strap_end())
    # дуга довкола барабана: праворуч від планки до корпусу
    S = []; N = Hh(80, 34)
    for i in range(N + 1):
        a = 9 + 157 * i / N; up = 1 - sm(9, 40, a); ri = 23.9 + 3.4 * up; ro = 30.4 + 1.0 * sm(60, 130, a) + .8 * up; yb = -6.3 - 3.5 * sm(122, 162, a) + .5 * up; c = lambda r, y: (r * sin(rad(a)), y, r * cos(rad(a)))
        S.append([c(ri, -.55), c(ri, -1.4), c(ri + .5, -2.4), c(ri + 2.1, yb + .9), c(ri + 3.0, yb), c(ro - 1.9, yb), c(ro - .6, yb + .7), c(ro, yb + 2.1), c(ro, -.55)])
    f = fuse(f, loft(S, 'blue', cuts=(0, 8)))
    # праве плече: дуга лягає на корпус і сходить нанівець до руків'я
    S = []; N = Hh(48, 12); M_ = Hh(56, 18)
    for i in range(N + 1):
        t = i / N; y = -.55 - 27.5 * t; k = cos(pi / 2 * t) ** 1.25; p_ = 8.5 - .9 + 8.6 * k; b_ = 1.2 + 6.0 * k ** .7; xi = 3.0; zc = -27.2 - 4.2 * k
        S.append([((xi + p_) / 2 + (p_ - xi) / 2 * math.copysign(abs(cos(w)) ** .8, cos(w)), y, zc + b_ * math.copysign(abs(sin(w)) ** .8, sin(w))) for w in (2 * pi * j / M_ for j in range(M_))])
    f = fuse(f, loft(S, 'blue', cuts=(M_ // 2,)))
    # ствол, муфта рами, підствольник, вентильоване ребро
    b = lathe([(50.4, 8.0), (50.8, 8.6), (57.6, 8.6), (57.8, BR), (MUZ - 15, BR), (MUZ - 14.2, BR + .7), (MUZ - 2.2, BR + .7), (MUZ - .6, BR - .2), (MUZ, BR - 1.6)], (0, 0, RC), n=Hh(120, 48), m='blue')
    ring_ = lathe([(57.4, 12.0), (70.2, 12.0), (72, 10.9)], (0, 0, RC), n=Hh(120, 48), m='blue')
    lug = prism('x', cur([(60, -9, 'k'), (138, -9), (148, -8.2), (156, -4.6), (163, 1.5), (169, 6.8), (176, 9.5, 'k'), (176, 16, 'k'), (60, 16, 'k')]), -7.7, 7.7, 2.6, m='blue', rnd=True)
    rib = prism('x', [(60, 20), (60, TOP), (186, TOP), (195, 28, 0), (195, 20)], -4.7, 4.7, .6, m='blue')
    q = Hh(1, 0); rib = cut(rib, *[prism('x', [(y, 27.7, q), (y + 14, 27.7, q), (y + 18, 31.8, q), (y + 4, 31.8, q)], -8, 8, m='blue') for y in (80, 102, 124, 146, 168)])
    f = fuse(f, ring_, b, lug, rib)
    f = cut(f, lathe([(49, 7.4), (54, BORE), (MUZ - 1.9, BORE), (MUZ - 1.2, BORE + 1.1), (MUZ + 1, BORE + 3.4)], (0, 0, RC), n=Hh(96, 28), m='bore'))
    f = cut(f, fuse(cylY(4.2, 57, 113.5, 0, 0, 'bore', Hh(64, 20)), box(-14, 0, 57, 113.5, -5.6, 4.2, m='bore')))                                                     # канал під шток екстрактора: відкритий ліворуч
    x, z = CRANE; hu = sorted([q for q in crane_hull(Hh(.35, .5)) if q[0] > x + .2 and q[1] < 8], key=lambda q: q[1]); f = cut(f, prism('y', [(-14, -45), (hu[0][0] + .6, -45)] + hu + [(hu[-1][0], 9), (-14, 9)], 50.7, 57.4, m='blue'), cylY(4.15, 56, 72.6, x, z, 'bore', Hh(48, 16)))   # гніздо плеча крана
    f = cut(f, prism('x', [(-41.6, 0), (-41.6, -13.5), (-35.6, -23), (-35.6, -39.7), (-5.6, -39.7), (-5.6, 0)], -4.0, 4.0, m='bore'), box(-4.7, 4.7, 3.5, 20.5, -42, -29, m='bore'))      # пази курка й спуску
    if H():   # гвинти й штифти — лише на високій моделі
        for y, z, r, t in ((-37, -29.5, 2.5, .5), (4.5, -32.4, 2.5, 1.9), (45, -32.4, 2.5, 1.1)): screw(f, (HW, y, z), (1, 0, 0), r, t)
        pinn(f, (-HW, *HPIN), (-1, 0, 0), 2.1); pinn(f, (-HW, *TPIN), (-1, 0, 0), 1.7); pinn(f, (HW, *TPIN), (1, 0, 0), 1.7); screw(f, (-HW, 40, -32.4), (-1, 0, 0), 2.1, .4)
    emit(f)
    # спускова скоба: переріз уздовж плавної кривої
    pth = cur([(47.9, -37.2), (47.9, -44.6), (44.0, -54.8), (35.2, -62.7), (21.5, -66.2), (7.0, -64.2), (-4.2, -57.6), (-10.8, -50), (-14.2, -44.6), (-16.0, -41.4)], False, Hh(.004, .035)); S = []; N = len(pth)
    for i, (y, z, *_) in enumerate(pth):
        a, b_ = pth[max(0, i - 1)], pth[min(N - 1, i + 1)]; d = _u(b_[0] - a[0], b_[1] - a[1]); n_ = (-d[1], d[0]); t = i / (N - 1); th = 1.7 + .7 * abs(2 * t - 1) ** 3; w = 5.2 + .9 * sin(pi * t) ** 2
        S.append([(q[0], y + n_[0] * q[1], z + n_[1] * q[1]) for q in ((-w, -th * .30), (-w * .93, -th * .74), (-w * .76, -th), (w * .76, -th), (w * .93, -th * .74), (w, -th * .30), (w, th * .30), (w * .93, th * .74), (w * .76, th), (-w * .76, th), (-w * .93, th * .74), (-w, th * .30))])
    grp('guard', 'FRAME'); emit(loft(S, 'blue', cuts=(0, 6)))
    # важіль замка барабана ліворуч: крапля з насічкою під великий палець
    grp('latch', 'FRAME'); l = prismv('x', cur([(-36.2, -29.6), (-34.6, -32.0), (-30.4, -33.2), (-25.2, -32.4), (-22.2, -30.2), (-22.4, -27.6), (-25.6, -26.0), (-30.8, -25.9), (-34.8, -27.0)]), -HW - 2.9, -HW + 1.4, lambda y, z: 1.35, k=Hh(None, 3))
    if H(): l = cut(l, *[mv(box(-1, 1, y - .30, y + .30, -40, -20, m='blue'), at((-HW - 3.45, 0, 0))) for y in (-34.0, -32.5, -31.0, -29.5, -28.0, -26.5, -25.0)])
    emit(l)
    # цілик: похила основа, пластина з прорізом, гвинти; мушка з кольоровою вставкою
    grp('sights', 'FRAME'); r = prism('x', cur([(1.5, TOP - .5, 'k'), (1.5, 38.6, 'k'), (12, 38.6), (22, 37.2), (34, TOP - .2, 'k')]), -6.4, 6.4, .9, m='blue', rnd=True)
    w = prism('y', cur([(-8.4, 37.6, 'k'), (8.4, 37.6, 'k'), (8.4, 41.6), (8.0, 42.7), (6.9, 43.3, 'k'), (-6.9, 43.3, 'k'), (-8.0, 42.7), (-8.4, 41.6)]), 3.2, 6.0, .35, m='blue'); w = cut(w, prism('y', [(-1.8, 39.8, 1.2), (1.8, 39.8, 1.2), (1.8, 46), (-1.8, 46)], 2, 8, m='blue')); r = fuse(r, w)
    if H(): screw(r, (0, 15.5, 38.3), (0, .1, 1), 1.9, .7); screw(r, (6.4, 9.5, 36.4), (1, 0, 0), 1.5, .2); screw(r, (-6.4, 9.5, 36.4), (-1, 0, 0), 1.5, 1.2)
    emit(r)
    fs = prism('x', cur([(150, TOP - .4, 'k'), (162, 36.8), (174, 42.3), (178.2, 44.4, 'k'), (180.4, 44.4, 'k'), (182.6, 33.6, 'k')]), -1.7, 1.7, .3, m='blue'); fs = fuse(fs, prism('x', [(147, 33.6), (148.5, 35.3), (183.6, 35.3), (184.6, 33.6)], -3.5, 3.5, .5, m='blue')); emit(fs)
    d = Vector((0, 3.7, -7.2)).normalized(); grp('bead', 'FRAME'); emit(lathe([(-1.5, 1.05), (.25, 1.05), (.5, .7), (.55, 0)], (0, 174.6, 42.1), (0, -.55, .85), Hh(40, 10), 'bead', cap=(True, False)))
def p_grip():
    grp('grip', 'FRAME'); N = Hh(56, 26); M = Hh(96, 40); B, F = [np.array([p[:2] for p in cur([(*q,) for q in G], False, 1e-4)]) for G in (G_BACK, G_FRONT)]
    def on(C, t): s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]; t = t * s[-1]; return np.array([np.interp(t, s, C[:, 0]), np.interp(t, s, C[:, 1])])
    W = spline([0, .16, .30, .46, .60, .76, .90, 1], [19.4, 19.6, 22.0, 26.4, 27.6, 26.2, 27.2, 29.6]); E = lambda t: np.interp(t, [0, .22, .48, .8, 1], [3.6, 3.3, 2.45, 2.4, 2.7]); S = []; ts = [i / N for i in range(N + 1)]
    for t in ts:
        f, b = on(F, t), on(B, t); c = (f + b) / 2; d = f - b; L = hypot(*d); d /= L; S.append([(x, c[0] + d[0] * y, c[1] + d[1] * y) for x, y in sup(W(t), L, E(t), M, .10, 0)])
    f, b = on(F, 1), on(B, 1); dn = Vector((0, *_u(f[1] - b[1], b[0] - f[0]))); c = sum((Vector(q) for q in S[-1]), Vector()) / M; e = [Vector(q) for q in S[-1]]
    for h, k in Hh(((.9, .990), (1.9, .962), (2.7, .915), (3.2, .85)), ((1.2, .982), (2.5, .93), (3.2, .85))): S.append([tuple(c + (q - c) * k + dn * h) for q in e])                       # округлений низ
    g = loft(S, 'wood', cuts=(0, M // 2)); dz = Hh(.22, 0)
    g = cut(g, prism('x', cur([(y, z - dz, *k) for y, z, *k in SEAM]) + [(20, -49.6 - dz, 0, 1), (20, 20, 0, 1), (-75, 20, 0, 1), (-75, -50.5 - dz, 0, 1)], -30, 30, m='wood'))
    g = cut(g, strap_room(Hh(.13, -.08)), box(-4.4, 4.4, -37, -4, -40.2, -20, m='wood'))
    if H():
        for s in (-1, 1): screw(g, (s * 13.45, -54.5, -87.0), (s, 0, 0), 2.7, .9 * s, 'bright')
    emit(g); grp('medal', 'FRAME')
    for s in (-1, 1):   # медальйон: власний знак — шість камор
        o = lathe([(-3, 4.9), (.15, 4.9), (.5, 4.5), (.36, 3.9), (.42, 2), (.45, 0)], (s * 10.7, -34.8, -52.0), (s, -.02, .13), Hh(72, 28), 'bright', cap=(True, False))
        if H(): D, e1, e2 = frame((s, -.02, .13)); o = cut(o, *[lathe([(-.1, .62), (.6, .72)], Vector((s * 10.7, -34.8, -52.0)) + (Vector((0, 1, 0)) * sin(rad(60 * k)) + Vector((0, 0, 1)) * cos(rad(60 * k))) * 2.35, D, 24, 'mark') for k in range(6)])
        emit(o)
HAM = [(-5.8, 9.8, 'k'), (-7.6, 7.6), (-10.8, 4.0), (-12.2, -2), (-11.6, -9), (-9.8, -16), (-7.8, -22), (-6.9, -27.2), (-8.2, -32.4), (-11.9, -36.6), (-17, -38.2), (-23.0, -37.0), (-28.6, -32.8), (-32.8, -26.8), (-33.1, -21.4), (-31.1, -17.0), (-27.6, -13.4), (-24.2, -9.6), (-22.2, -4), (-21.6, 1.8), (-22.8, 7.0), (-26.4, 11.0), (-31.6, 14.6), (-36.4, 18.4),
    (-39.0, 21.6, 'k'), (-37.6, 23.2, 'k'), (-34.2, 20.4), (-30.0, 17.6), (-25.6, 16.6), (-21.4, 17.2), (-17.4, 19.4), (-13.6, 21.8), (-9.6, 22.5), (-6.6, 21.6), (-5.8, 20.2, 'k')]          # контур курка (y, z) у мить удару: голівка, шийка, п'ята довкола осі, спиця
def p_hammer():
    grp('hammer', 'HAMMER'); h = prismv('x', cur(HAM), -3.6, 3.6, lambda y, z: 1.1 if z > -12 else .7, m='bright', k=Hh(None, 2)); S = []; K = Hh(44, 14); M = Hh(48, 18)
    Y, Z = spline([0, .22, .46, .70, .88, 1], [-20.8, -25.4, -30.4, -35.0, -38.2, -40.2]), spline([0, .22, .46, .70, .88, 1], [15.1, 14.8, 16.1, 19.3, 22.4, 24.6]); Wd, Th = spline([0, .2, .45, .68, .86, .95, 1], [3.3, 3.9, 5.7, 7.0, 6.9, 6.0, 4.5]), spline([0, .5, .85, 1], [1.7, 1.75, 1.45, .8])
    for i in range(K + 1):   # подушка спиці: ширшає до кінця й заокруглюється
        t = 1 - (1 - i / K) ** 1.35; e = .01; d = _u(Y(min(1, t + e)) - Y(max(0, t - e)), Z(min(1, t + e)) - Z(max(0, t - e))); n_ = (d[1], -d[0]); w, th = Wd(t), Th(t); s = []
        for j in range(M): a = 2 * pi * (j + .5) / M; u = math.copysign(abs(cos(a)) ** .62, cos(a)); v = math.copysign(abs(sin(a)) ** .72, sin(a)); s.append((u * w, Y(t) - n_[0] * v * th, Z(t) - n_[1] * v * th))
        S.append(s)
    h = fuse(h, loft(S, 'bright', cuts=(0, M // 2))); emit(h)
    emit(lathe([(-6.6, 3.0), (-4.9, 2.9), (-4.2, 2.3), (-1.7, 1.3), (.1, 1.15), (.5, .7)], (0, 0, RC), n=Hh(48, 16), m='bright'))
def p_trigger():
    grp('trigger', 'TRIGGER')
    t = prism('x', cur([(17.6, -31, 'k'), (17.6, -38), (15.4, -45), (14.5, -51.0), (15.9, -56.0), (18.4, -59.6, 'k'), (16.2, -60.8, 'k'), (12.3, -57.2), (9.6, -51.6), (8.2, -45), (7.4, -38), (6.6, -31, 'k')]), -4.2, 4.2, 1.2, m='bright', rnd=True); emit(t)
def p_round(spent=False):
    grp('case' if spent else 'round', 'CASE' if spent else 'ROUND'); n = Hh(96, 28); W = lambda *a: a if H() else ()
    pr = [(.55, 0), (.5, .6), (.16, 1.2), (.10, 2.2), (.18, 2.45), (.36, 2.62), (.36, 2.74), (.05, 2.92)] if spent else [(.04, 0), (.08, 1.4), (.18, 2.3), (.34, 2.6), (.36, 2.74), (.05, 2.92)]
    prim = lathe(pr, n=Hh(64, 20), m='nickel', cap=(False, False)); prim.data.name = 'p'
    body = [(.05, 2.92), (0, 3.07), (0, 6.5), (.18, 6.95), (.55, RIM), (RIMT - .25, RIM), (RIMT, RIM - .25), (RIMT + .05, 6.1), (2.5, 6.0), (3.3, CAS), *Hh([(24 + 9 * k / 12, CAS - .05 * (k / 12) ** 2 - .10 * (k / 12) ** 6) for k in range(1, 13)], [(28.5, CAS - .02), (31.6, CAS - .07)]), (33.2, CAS - .22), (33.6, CAS - .4)]
    if spent: b = lathe(pr[:-1] + body + [(33.6, 5.7), (32.6, 5.62), (15, 5.6), (12, 0)], n=n, m='brass', cap=(False, False))
    else: b = lathe(pr[:-1] + body + [(33.7, 5.86), (35.2, 5.86), *[(35.2 + 9.2 * t, 5.86 - 17.24 + (17.24 ** 2 - (9.2 * t) ** 2) ** .5) for t in Hh([k / 24 for k in range(1, 25)], [.25, .46, .64, .79, .91, 1])], *Hh([(44.72, 3.02), (44.98, 2.81), (45.16, 2.58), (45.27, 2.33), (45.3, 2.08), (45.24, 1.84), (45.0, 1.62), (44.4, 1.40), (43.4, 1.15), (42.6, .80), (42.3, 0)], [(45.05, 2.72), (45.3, 2.08), (44.6, 1.45), (42.3, 0)])], n=n, m='brass', cap=(False, False))
    kill(prim); ms = [(MATS.index(q), r) for q, r in (('nickel', 3.1),)]
    if H():   # матеріали: капсуль, гільза, куля, кіптява всередині
        me = b.data
        for f in me.polygons:
            c = f.center; r = hypot(c.x, c.z)
            if r < 2.80 and c.y < 5: f.material_index = MATS.index('nickel')
            elif not spent and c.y > 33.62: f.material_index = MATS.index('lead')
            elif spent and c.y > 5 and r < 5.66: f.material_index = MATS.index('bore')
    emit(b)

PARTS = [('FRAME', (0, 0, 0)), ('CRANE', (CRANE[0], 0, CRANE[1])), ('CYL', (0, 0, 0)), ('STAR', (0, 0, 0)), ('HAMMER', (0, *HPIN)), ('TRIGGER', (0, *TPIN)), ('ROUND', (0, 0, 0)), ('CASE', (0, 0, 0))]
LITE = {'FRAME': .42, 'CYL': .55, 'STAR': .5, 'HAMMER': .5, 'ROUND': .35, 'CASE': .35}      # яка частка трикутників лишається в полегшеному варіанті
THIN = .022                                   # мм: ігрова сітка спрощується, доки поверхня не зміщується далі
THIRD = ['CYL', 'STAR']                       # вузли з потрійною симетрією
ATLAS = [('steel', ['FRAME', 'CRANE', 'CYL', 'STAR', 'HAMMER', 'TRIGGER'], 1024, 2048, {}), ('brass', ['ROUND', 'CASE'], 512, 1024, {})]     # атлас: вузли, сітка пакувальника, розмір, поправки щільності груп
DENS = {'brass': dict(lo=5., hi=16., views='brass')}
def build(lv):
    global LV
    LV = lv; OUT.clear(); _isl[0] = 0
    p_frame(); p_grip(); p_crane(); p_cyl(); p_star(); p_hammer(); p_trigger(); p_round(); p_round(True)
    return list(OUT)

# ── чернетка: пряма GLB з простими матеріалами ──
def write_json():   # усі осі, кути й розміри для гри (сантиметри, радіани)
    c = lambda *v: [round(q / 10, 4) for q in v]; ang = lambda d: round(rad(d), 4); old = {}; f = OUTD + '/gun.json'
    if os.path.exists(f): old = {k: v for k, v in json.load(open(f)).items() if k in ('tris', 'tex')}
    J = dict(unit='cm', RC=RC / 10, headR=RIM / 10, primerR=.31, cylR=CR / 10, cylX=c(Y0, Y1), muzzle=c(MUZ, RC, 0), bore=BORE / 10,
        hammer=dict(pin=c(*HPIN), strike=0, rest=ang(8), half=ang(24), cocked=ang(48)), trigger=dict(pin=c(*TPIN), max=ang(-17)),
        crane=dict(axis=c(CRANE[1], CRANE[0]), angle=ang(-96)), eject=dict(axis=[-1, 0, 0], stroke=STROKE / 10),
        round=dict(headR=RIM / 10, rimT=RIMT / 10, caseR=CAS / 10, caseL=3.32, length=4.53), case=dict(headR=RIM / 10, caseR=CAS / 10, length=3.32), len=4.53, caseLen=3.32, caseR=CAS / 10,
        grip=dict(low=c(*LOWEST, 0)), butt=c(*LOWEST, 0), rest=c(130, -9), camera=dict(main=dict(pos=[-17.0, 7.6, -12.0], look=[.4, -.3, .2], fov=30)), **old)
    json.dump(J, open(f, 'w'), separators=(',', ':')); print('gun.json', os.path.getsize(f), 'байт'); return J
def glb_simple(path):
    from collections import OrderedDict
    MT = OrderedDict(steel=((.045, .05, .062), .32, .9), bright=((.50, .49, .47), .28, 1), wood=((.115, .052, .022), .42, 0), brass=((.60, .40, .16), .27, 1))
    KIND = {'wood': 'wood', 'brass': 'brass', 'bright': 'bright', 'star': 'bright'}
    G2M = {'grip': 'wood', 'round': 'brass', 'case': 'brass', 'star': 'bright', 'hammer': 'bright', 'trigger': 'bright'}
    bins = b''; acc = []; views = []; meshes = []; nodes = []; mats = [dict(name=k, doubleSided=False, pbrMetallicRoughness=dict(baseColorFactor=[*c, 1], roughnessFactor=r, metallicFactor=m)) for k, (c, r, m) in MT.items()]
    def put(a, tgt, **k):
        nonlocal bins
        b = a.tobytes(); views.append(dict(buffer=0, byteOffset=len(bins), byteLength=len(b), target=tgt)); acc.append(dict(bufferView=len(views) - 1, count=len(a) if a.ndim > 1 else a.size, **k)); bins += b + b'\0' * (-len(b) % 4); return len(acc) - 1
    piv = dict(PARTS); total = {}
    for name, p in PARTS:
        prims = {}
        for o, g, pt in OUT:
            if pt != name: continue
            me = o.data; bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.set_sharp_from_angle(angle=rad(34))
            me.calc_loop_triangles(); P = np.zeros(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3); tl = np.zeros(len(me.loop_triangles) * 3, 'i'); me.loop_triangles.foreach_get('loops', tl); tv = np.zeros_like(tl); me.loop_triangles.foreach_get('vertices', tv); N = np.zeros(len(me.loops) * 3, 'f'); me.corner_normals.foreach_get('vector', N); N = N.reshape(-1, 3)[tl]
            prims.setdefault(G2M.get(g, 'steel'), []).append(((P[tv] - np.array(p, 'f'))[:, [1, 2, 0]] / 10, N[:, [1, 2, 0]]))
        pr = []; n = 0
        for mt, L in prims.items():
            P = np.concatenate([a for a, b in L]); N = np.concatenate([b for a, b in L]); K = np.round(np.c_[P * 2000, N * 60]).astype(int); _, ix, iv = np.unique(K, axis=0, return_index=True, return_inverse=True); P, N = P[ix].astype('f4'), N[ix].astype('f4'); N /= np.maximum(np.linalg.norm(N, axis=1)[:, None], 1e-6)
            pr.append(dict(attributes=dict(POSITION=put(P, 34962, componentType=5126, type='VEC3', min=P.min(0).tolist(), max=P.max(0).tolist()), NORMAL=put(N.astype('f4'), 34962, componentType=5126, type='VEC3')), indices=put(iv.reshape(-1).astype('u4'), 34963, componentType=5125, type='SCALAR'), material=list(MT).index(mt))); n += len(iv.reshape(-1)) // 3
        total[name] = n; meshes.append(dict(name=name, primitives=pr))
    w = lambda *v: [round(q / 10, 5) for q in v]
    ix = {n: i for i, (n, _) in enumerate(PARTS)}; T = lambda p: w(p[1], p[2], p[0])
    for n, p in PARTS: nodes.append(dict(name=n, mesh=ix[n], translation=T(p)))
    cp = piv['CRANE']; nodes[ix['CYL']]['translation'] = T((-cp[0], -cp[1], -cp[2])); nodes[ix['CRANE']]['children'] = [ix['CYL']]; nodes[ix['CYL']]['children'] = [ix['STAR']]
    top = [ix[n] for n in ('FRAME', 'CRANE', 'HAMMER', 'TRIGGER', 'ROUND', 'CASE')]
    J = dict(asset=dict(version='2.0', generator='rev2_gun.py'), scene=0, scenes=[dict(nodes=top)], nodes=nodes, meshes=meshes, materials=mats, accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(bins))])
    j = json.dumps(J, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    open(path, 'wb').write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(j) + 8 + len(bins)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(bins), b'BIN\0') + bins)
    print('GLB', path, os.path.getsize(path), 'байт; трикутники:', total, sum(total.values()))

def main():
    A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['draft']
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    kw = dict(x.split('=') for x in A[1:] if '=' in x); V = [x for x in A[1:] if '=' not in x]
    if A[0] == 'flat':   # швидкий погляд на форму: плоскі матеріали, без розгортки
        build(kw.get('lv', 'H')); C = {'blue': ((.030, .034, .042), .30, 1), 'bore': ((.02, .02, .02), .5, 1), 'bright': ((.42, .41, .39), .28, 1), 'star': ((.46, .45, .43), .3, 1), 'nitre': ((.05, .09, .25), .25, 1), 'wood': ((.13, .05, .02), .38, 0), 'brass': ((.62, .42, .17), .26, 1), 'nickel': ((.55, .53, .5), .22, 1), 'lead': ((.45, .25, .16), .35, 1), 'mark': ((.01, .01, .01), .6, 0), 'bead': ((.05, .6, .02), .3, 0), 'case': ((.3, .28, .26), .3, 1)}
        if kw.get('lv') == 'L': G2 = {'grip': 'wood', 'round': 'brass', 'case': 'brass', 'star': 'star', 'hammer': 'bright', 'trigger': 'bright'}; T = [G2.get(g, 'blue') for g in GROUPS]
        else: T = MATS
        M = {k: flatmat(k, *v) for k, v in C.items()}
        if kw.get('lv') != 'L':
            for k, m in M.items(): b = m.node_tree.nodes.new('ShaderNodeBevel'); b.samples = 6; b.inputs['Radius'].default_value = BEV[k]; m.node_tree.links.new(b.outputs[0], principled(m).inputs['Normal'])
        for o, g, p in OUT:
            o.data.set_sharp_from_angle(angle=rad(30))
            for i in range(len(o.data.materials)): o.data.materials[i] = M[T[i]] if i < len(T) else M['blue']
        gpu(); room(kw.get('room', 'film')); pose([(o, p) for o, g, p in OUT], *[float(kw.get(k, d)) for k, d in (('crane', 0), ('spin', 0), ('hammer', 8), ('trigger', 0), ('star', 0))])
        for v in V: snap('%s/%s%s_%s.png' % (WORK, kw.get('tag', 'flat'), '', v), v, int(kw.get('spp', 48)))
    if A[0] == 'low':    # готова модель із текстурами
        P = low_parts('wire' in V, 'clay' in V); V = [v for v in V if v not in ('wire', 'clay')]; gpu(); room(kw.get('room', 'film')); pose(P, *[float(kw.get(k, d)) for k, d in (('crane', 0), ('spin', 0), ('hammer', 8), ('trigger', 0), ('star', 0))])
        for v in V: snap('%s/%s_%s.png' % (WORK, kw.get('tag', 'low'), v), v, int(kw.get('spp', 64)))
    if A[0] == 'all':
        import subprocess
        os.makedirs(WORK, exist_ok=True); write_json(); geo(); bake(['normal', 'mask', 'ao'], 2); ev = dict(os.environ, REV2_WORK=WORK); ev.pop('PYTHONHOME', None); ev.pop('PYTHONPATH', None)
        for c in (['rev2_paint.py', 'all'], ['rev2_pack.py', *V]):   # фарба й збирання — звичайним Python (numpy, Pillow)
            if subprocess.run(['python', HERE + '/' + c[0], *c[1:]], env=ev).returncode: raise SystemExit('зупинилось на ' + c[0])
    if A[0] == 'geo': geo()
    if A[0] == 'json': write_json()
    if A[0] == 'bake': bake((V or ['normal', 'mask', 'ao']), int(kw.get('ss', 2)))
    if A[0] == 'draft': build('L'); os.makedirs(OUTD, exist_ok=True); glb_simple(WORK + '/draft.glb'); bpy.ops.wm.save_as_mainfile(filepath=WORK + '/draft.blend', compress=True)
main()
