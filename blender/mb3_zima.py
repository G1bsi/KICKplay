# Шарики 3 — нова «Зима» (власна): санна траса гірським схилом у синю годину. Запуск: python blender/mb3_zima.py <куди.json>   (Blender не потрібен)
#   потім: node tools/mb3_pack.mjs winter <куди.json>
# Рух: високий віраж-стіна (швидкий їде вище) → слалом між ліхтарями → провал: хто розігнався, приземляється на міст,
# хто ні — падає в яр під ним, петляє між валунами й виїжджає позаду → замерзле озеро зі сніговими тумбами, що відкидають → вузька льодова печера → вулиця селища.
# Координати як у three.js: x — вперед, y — вгору, z — праворуч.
import json, math, sys
DS, G = 0.5, []
def sm(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
st = dict(p=[-7.4, 163.4, 0.0], th=0.0, s=0.0, sl=0.0987, roll=0.0, W=4.5, H=4.2, Rf=1.6); marks = {}
F = dict(p=[], T=[], U=[], R=[], W=[], H=[], Rf=[], open=[], roof=[])
def frame():
    th, a, r = st['th'], math.atan(st['sl']), st['roll']
    T = [math.cos(a) * math.cos(th), -math.sin(a), math.cos(a) * math.sin(th)]
    R0 = [-math.sin(th), 0.0, math.cos(th)]
    U0 = [R0[1] * T[2] - R0[2] * T[1], R0[2] * T[0] - R0[0] * T[2], R0[0] * T[1] - R0[1] * T[0]]
    c, q = math.cos(r), math.sin(r)          # roll > 0 — віраж праворуч: лівий борт вище
    U = [U0[k] * c + R0[k] * q for k in range(3)]; R = [R0[k] * c - U0[k] * q for k in range(3)]
    for k, v in (('p', st['p']), ('T', T), ('U', U), ('R', R)): F[k].append([round(x, 4) + 0.0 for x in v])
    for k in ('W', 'H', 'Rf'): F[k].append(round(st[k], 4))
    F['open'].append(0); F['roof'].append(0)
def run(name, L, kap=None, slope=None, roll=None, W=None, H=None, Rf=None, blend=8.0):
    """відрізок довжиною L: kap/slope/roll — функції пройденого s; ширини плавно йдуть до нових за blend метрів"""
    marks[name] = [len(F['p']), 0]; n = round(L / DS); a = dict(st); w = dict(W=W or a['W'], H=H or a['H'], Rf=Rf or a['Rf'])
    for i in range(n):
        s = i * DS; frame(); e = sm(0, blend, s + DS); q = sm(0, 5, s + DS)
        for k in w: st[k] = a[k] + (w[k] - a[k]) * e
        st['sl'] = a['sl'] + ((slope(s) if slope else a['sl']) - a['sl']) * q
        st['roll'] = a['roll'] + ((roll(s) if roll else 0.0) - a['roll']) * sm(0, 10, s + DS)
        st['th'] += (kap(s) if kap else 0.0) * DS; al = math.atan(st['sl'])
        st['p'] = [st['p'][0] + math.cos(al) * math.cos(st['th']) * DS, st['p'][1] - math.sin(al) * DS, st['p'][2] + math.cos(al) * math.sin(st['th']) * DS]
    marks[name][1] = len(F['p']) - 1
def arc(ang, R):   # віраж із плавним входом і виходом
    L = abs(ang) * R * 1.25; g = 1 if ang > 0 else -1; k = lambda s: g / R * min(1, sm(0, L * .2, s), sm(0, L * .2, L - s))
    t = sum(k(i * DS) * DS for i in range(round(L / DS))); return L, lambda s: k(s) * abs(ang / t)
BUMP = ([-6.4, 0.3, 6.6], [-3.3, 3.5], [0.3]); BSTEP = 32; LAKE = .14
PATHS = []
def path(id, at=None, share=None):   # новий шлях: стан звідки починаємо (або далі від попереднього)
    if at: st.update({k: (list(v) if isinstance(v, list) else v) for k, v in at.items()})
    PATHS.append(dict(id=id, a=len(F['p']), share=share))
def hop(name, L, dy0, sl, vis=0):   # відрізок польоту: рамки без дна
    a = len(F['p']); run(name, L, slope=lambda s: sl); [F['open'].__setitem__(q, 1) for q in range(a, len(F['p']))]
FLY, DEEP, MID, BR, CUT = 11.0, 9.4, 3.85, 24.0, 3.35   # CUT — на скільки нижче порога ще зараховуємо політ
TOP = 150.0; path('top'); st['p'] = [-7.4, TOP, 0.0]
run('start', 14, slope=lambda s: .15)
run('drop', 16, slope=lambda s: .26, W=5.2, H=2.6)
# віраж-стіна: дно саме стає крижаною стіною, кулька вибирає висоту швидкістю
L, k = arc(math.radians(165), 18); run('wall', L, k, lambda s: .15, lambda s: .86 * sm(0, 13, s) * sm(0, 15, L - s), W=6.0, H=3.6, Rf=2.2, blend=12)
run('gap1', 10, slope=lambda s: .15, W=5.2, H=2.6, Rf=1.8)
# слалом: дві дуги в різні боки
for q, g in enumerate((-1, 1)):
    LS, ks = arc(g * math.radians(52), 24); run('sl%d' % q, LS, ks, lambda s: .16, lambda s, LS=LS, g=g: .42 * g * sm(0, 8, s) * sm(0, 8, LS - s), W=5.2, H=2.6)
# провал: розгін, поріг із підйомом, яр, гребінь далі й нижче за поріг, спуск
run('run', 30, slope=lambda s: .42, W=5.6, H=3.0)
run('lip', 8, slope=lambda s: -.03, W=5.6, H=3.0)
hop('fly', FLY, 0, .16); J = {k: (list(v) if isinstance(v, list) else v) for k, v in st.items()}; frame(); F['open'][-1] = 1
lipy = F['p'][marks['fly'][0]][1]
def base(y): q = {k: (list(v) if isinstance(v, list) else v) for k, v in J.items()}; q['p'][1] = y; return q
# яр: широкий, пологий, із валунами
path('gully', base(lipy - DEEP)); st.update(sl=.13, W=6.6, H=3.6, Rf=2.4); run('gully', BR, slope=lambda s: .13, W=6.6, H=3.6, Rf=2.4); frame(); gend = {k: (list(v) if isinstance(v, list) else v) for k, v in st.items()}
# міст: перші рамки вище настилу й без дна — лише щоб кулька, яка летить трохи нижче, вже рахувалась у яр
path('bridge', base(lipy - MID)); st.update(sl=.2, W=4.0, H=1.5, Rf=.9); b0 = len(F['p']); run('bridge', BR - 1.5, slope=lambda s: .2, W=4.0, H=1.5, Rf=.9); frame()
def cutat(a, floor):   # перші рамки шляху без дна й на такій висоті, щоб межа «міст чи яр» пройшла рівно на CUT
    up = {0: floor - CUT + (2.0 if a == b0 else -2.0)}[0]
    for q, k in enumerate((1, .66, .33)): F['open'][a + q] = 1; F['p'][a + q][1] = round(F['p'][a + q][1] + up * k, 4)
cutat(b0, MID); cutat(marks['gully'][0], DEEP)
path('main', gend)
run('land', 26, slope=lambda s: .26 - .1 * sm(10, 24, s), W=5.6, H=2.8)
L2, k2 = arc(math.radians(-118), 23); run('bank2', L2, k2, lambda s: .13, lambda s: -.6 * sm(0, 10, s) * sm(0, 10, L2 - s), W=5.2, H=2.6)
run('mouth', 14, slope=lambda s: .15, W=10.5, H=2.2, Rf=2.0, blend=14)
run('lake', 62, slope=lambda s: LAKE, W=12.5, H=2.0, Rf=1.9, blend=10)
run('neck', 20, slope=lambda s: .16, W=3.4, H=2.8, Rf=2.2, blend=20)
CV = 46.0; AC = math.radians(24)
run('cave', CV, lambda s: AC * 2 * math.pi / 23 * math.cos(2 * math.pi * s / 23) * sm(0, 7, s) * sm(0, 7, CV - s), lambda s: .15, W=3.2, H=3.0, Rf=2.6)
L3, k3 = arc(math.radians(62), 26); run('gate', L3, k3, lambda s: .15, lambda s: .4 * sm(0, 8, s) * sm(0, 8, L3 - s), W=4.6, H=2.6, Rf=1.8)
run('street', 52, slope=lambda s: .2, W=5.6, H=2.0, Rf=1.4)
run('last', 18, slope=lambda s: .16 - .06 * sm(6, 16, s), W=5.6, H=2.0, Rf=1.4); frame()

rd = lambda v: [round(x, 4) + 0.0 for x in v]; n = len(F['p'])
def on(i, x, h):   # точка й нормаль поверхні жолоба з відхиленням x
    Rf = F['Rf'][i]; a = max(0.0, abs(x) - (F['W'][i] - Rf)); y = Rf - math.sqrt(max(0, Rf * Rf - a * a)); nx, ny = (-a / Rf * (1 if x > 0 else -1), (Rf - y) / Rf)
    up = [F['R'][i][k] * nx + F['U'][i][k] * ny for k in range(3)]; return [F['p'][i][k] + F['R'][i][k] * x + F['U'][i][k] * y + up[k] * h for k in range(3)], up
pegs, bumps = [], []
def peg(i, x, r=0.32, h=0.65): p, u = on(i, x, h); pegs.append(dict(p=rd(p), a=rd(u), r=r, h=h, i=i))
def bump(i, x, r=.95, h=.75): p, u = on(i, x, h); bumps.append(dict(p=rd(p), a=rd(u), r=r, h=h, i=i))
m0 = lambda k: marks[k][0]
for q, xs in enumerate(([-1.8, 1.6], [.2], [-1.4, 2])): [peg(m0('sl0') + 18 + q * 12, v, .4) for v in xs]
for q, xs in enumerate(([1.4, -2], [-.2], [1.8, -1.6])): [peg(m0('sl1') + 12 + q * 13, v, .4) for v in xs]
LK = m0('lake')
for q, xs in enumerate(BUMP): [bump(LK + 10 + q * BSTEP, x) for x in xs]
for q in range(5): peg(m0('cave') + 14 + q * 15, (.9, -1.0, .2, 1.1, -.8)[q], .4)
for q, xs in enumerate(([-2.4, 1.2], [0, 3.4], [-3.2, 1])): [peg(m0('gully') + 13 + q * 10, x, .4) for x in xs]
S0 = m0('street')
for q in range(5):
    for x in ([-1.6, 1.6] if q % 2 else [-3.2, 0, 3.2]): peg(S0 + 10 + q * 20, x, .4)
e = F['p'][-1]; t = F['T'][-1]; l = math.hypot(t[0], t[2])
j = dict(version=4, ds=DS, ballR=0.5,
    funnel=dict(c=[0, TOP + 2.6, 0], prof=[[3, 0], [3, 8], [6.5, 11.6], [10.5, 14.4], [14.5, 16.6], [18.5, 18.4], [22, 19.8], [22, 23]], exitY=TOP + 2.3),
    bowl=dict(c=rd([e[0] + t[0] / l * 8.4, e[1] - 2.0, e[2] + t[2] / l * 8.4]), prof=[[0, 0], [7.4, .12], [8.6, .45], [9, 1.6]]),
    box=dict(c=[0, TOP + 27.6, 0], half=11.5, h=6.5), posts=[], pegs=pegs, bumpers=bumps,
    boost=[], spinners=[], parts=marks, cam=dict(pitch=.62, dist=12.5),
    cap=[[m0('wall'), marks['wall'][1], 16], [m0('gap1'), marks['sl1'][1], 13], [m0('run'), marks['fly'][1], 19], [m0('gully'), marks['gully'][1], 12], [m0('bridge'), marks['bridge'][1], 16], [m0('land'), marks['bank2'][1], 15], [m0('mouth'), marks['neck'][1], 14], [m0('cave'), marks['cave'][1], 12.5], [m0('gate'), n - 1, 13]],
    eliminate=0, theme='winter', wallT=.9, floorT=.6, edgeT=1.2, maxPen=.2, startRound=4.453,
    paths=[])
ids = [p['id'] for p in PATHS]; LA = (marks['fly'][1] + 1 - 0) * DS
for q, P in enumerate(PATHS):
    z = PATHS[q + 1]['a'] if q + 1 < len(PATHS) else n; f = {k: v[P['a']:z] for k, v in F.items()}
    nx, s0 = {'top': ([ids.index('bridge'), ids.index('gully')], 0), 'gully': ([ids.index('main')], LA), 'bridge': ([ids.index('main')], LA), 'main': ([], LA + BR)}[P['id']]
    j['paths'].append(dict(id=P['id'], frames=f, next=nx, s0=round(s0, 4), scale=round(BR / ((z - P['a'] - 1) * DS), 4) if P['id'] in ('gully', 'bridge') else 1))
json.dump(j, open(sys.argv[1], 'w'), separators=(',', ':'))
bad = []
for a in range(0, n, 3):
    for b in range(a + 70, n, 3):
        pa, pb = F['p'][a], F['p'][b]; d = math.hypot(pa[0] - pb[0], pa[2] - pb[2]) - F['W'][a] - F['W'][b]
        if d < 14: bad.append((round(d, 1), a, b, round(pa[1] - pb[1], 1)))
print('рамок', n, 'довжина', n * DS, 'фініш', j['bowl']['c'], 'найтісніше', sorted(bad)[:4])
for k in marks: a = marks[k][0]; print(k, marks[k], [round(v) for v in F['p'][a]], 'курс', round(math.degrees(math.atan2(F['T'][a][2], F['T'][a][0]))))
