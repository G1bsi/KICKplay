# Шарики 3 — траса «Порт» (власна). Запуск: python blender/mb3_port.py <куди.json>   (Blender не потрібен: геометрію гра будує сама)
#   потім: node tools/mb3_pack.mjs port <куди.json>
# Новий рух: півтруба-маятник (кульки гойдаються з борту на борт) → гребені, що підкидають → широкий велотрек навколо
# маяка (внутрішня лінія коротша, зовнішня швидша) → балка-вертушка й кнехти → розгін і фініш на причалі.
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
run('start', 14)
run('drop', 14, slope=lambda s: .24, W=4.4)
L, k = arc(math.radians(75), 20); run('bend', L, k, lambda s: .15, lambda s: .34 * sm(0, 8, s) * sm(0, 10, L - s))
# півтруба: коротка змійка розгойдує кульки з борту на борт
PL, PN = 27.0, 4; A = math.radians(33)
run('pipe', PL * PN, lambda s: A * 2 * math.pi / PL * math.cos(2 * math.pi * s / PL) * sm(0, 10, s) * sm(0, 10, PL * PN - s), lambda s: .15, W=4.6, H=4.75, Rf=4.55, blend=12)
run('calm', 14, slope=lambda s: .16, W=5.2, H=3.4, Rf=1.6, blend=12)
# гребені: на швидкості кулька відривається й летить до наступної западини
CL, CN = 16.0, 6
run('crests', CL * CN, slope=lambda s: .235 - .5 * math.sin(2 * math.pi * s / CL), W=5.2, H=3.8)
run('gather', 16, slope=lambda s: .14, W=7.0, H=3.0, blend=14)
# велотрек: широка похила дорога згортається навколо маяка, радіус меншає
VL = 178.0; r = lambda s: 27 - 11 * s / VL
run('velo', VL, lambda s: -1 / r(s) * sm(0, 9, s) * sm(0, 9, VL - s), lambda s: .135, lambda s: -.36 * sm(0, 14, s) * sm(0, 12, VL - s), W=7.0, H=3.9)
v0, v1 = marks['velo']
run('exit', 26, slope=lambda s: .16, W=6.0, H=2.8)
run('deck', 46, slope=lambda s: .16, W=6.2, H=2.8)
L2, k2 = arc(math.radians(70), 24); run('turn2', L2, k2, lambda s: .17, lambda s: .32 * sm(0, 8, s) * sm(0, 8, L2 - s), W=3.4, H=2.6)
run('sprint', 34, slope=lambda s: .15 - .26 * math.sin(2 * math.pi * s / 17), W=3.4, H=3.2)
L3, k3 = arc(math.radians(-70), 24); run('turn3', L3, k3, lambda s: .17, lambda s: -.32 * sm(0, 8, s) * sm(0, 8, L3 - s), W=3.6, H=2.4)
run('last', 26, slope=lambda s: .14 - .083 * sm(8, 24, s), W=5.0, H=2.6, blend=22); frame()

at = lambda i, x, y: [F['p'][i][k] + F['R'][i][k] * x + F['U'][i][k] * y for k in range(3)]
rd = lambda v: [round(x, 4) + 0.0 for x in v]
pegs = []
def peg(i, x, r=0.42, h=0.7): pegs.append(dict(p=rd(at(i, x, h)), a=F['U'][i], r=r, h=h, i=i))
d0, d1 = marks['deck']
for q, i in enumerate(range(d0 + 6, d0 + 34, 9)):   # кнехти в шаховому порядку
    for x in ([-4.2, -1.4, 1.4, 4.2] if q % 2 == 0 else [-2.8, 0, 2.8]): peg(i, x)
# обертові відбійники посеред велотреку (як у пінболі): торкнулась — відлетіла вбік. До бортів лишається щонайменше 3 м
live = []
for q in range(5):
    i = v0 + 58 + q * 58; live.append(dict(k='bump', i=i, c=rd(at(i, 1.5 if q % 2 else -1.5, 0)), u=F['U'][i], r=1.45, a=.4, n=3, w=(-1) ** q * 3.4, v=7.6, h=1.5, win=9))
sp = d0 + 66; n = len(F['p']); e = F['p'][-1]; t = F['T'][-1]; l = math.hypot(t[0], t[2])
cen = [sum(F['p'][i][k] for i in range(v0 + 60, v1 - 40)) / (v1 - v0 - 100) for k in range(3)]
# вісь маяка — середина останнього витка
q0 = [F['p'][i] for i in range(v1 - 24 - round(2 * math.pi * 17 / DS), v1 - 24)]; cen = [sum(p[k] for p in q0) / len(q0) for k in (0, 1, 2)]
j = dict(version=3, ds=DS, ballR=0.5,
    funnel=dict(c=[0, 166, 0], prof=[[3, 0], [3, 8], [6.5, 11.6], [10.5, 14.4], [14.5, 16.6], [18.5, 18.4], [22, 19.8], [22, 23]], exitY=165.7),
    bowl=dict(c=rd([e[0] + t[0] / l * 7.4, e[1] - 2.3, e[2] + t[2] / l * 7.4]), prof=[[0, 0], [6.4, .12], [7.6, .45], [8, 1.6]]),
    box=dict(c=[0, 191, 0], half=11.5, h=6.5), posts=[], pegs=pegs, pegsMove=0,
    live=live, boost=[[marks['turn2'][1] - 6, marks['turn2'][1] + 12, 0], [marks['turn3'][1] - 8, marks['turn3'][1] + 10, 0]],
    spinners=[dict(c=F['p'][sp], u=F['U'][sp], r0=F['R'][sp], w=1.3, arm=5.7, teeth=[[x, .3] for x in (-5.4, -3.6, -1.8, 0, 1.8, 3.6, 5.4)], hb=[1.1, 1.6], th=.25, i=sp)],
    tower=dict(c=rd(cen), r=2.6, z0=round(F['p'][v0][1] + 9, 4), z1=round(F['p'][v1][1] - 6, 4)), parts=marks,
    cam=dict(pitch=.8, dist=13), cap=[[marks['pipe'][0], marks['pipe'][1], 12.5], [marks['crests'][0], marks['crests'][1], 15], [v0, v1, 14.5], [marks['exit'][0], marks['deck'][1], 13], [marks['turn2'][0], n - 1, 15]],
    eliminate=0, theme='port', wallT=.9, floorT=.6, edgeT=1.2, maxPen=.2, startRound=4.453,
    paths=[dict(id='main', frames=F, next=[], s0=0, scale=1)])
json.dump(j, open(sys.argv[-1], 'w'), separators=(',', ':'))
# сторож: доріжка ніде не лізе сама на себе, радіуси не менші за півширину
bad = 0
for a in range(0, n, 3):
    for b in range(a + 60, n, 3):
        pa, pb = F['p'][a], F['p'][b]; dy = abs(pa[1] - pb[1])
        if dy < 7 and math.hypot(pa[0] - pb[0], pa[2] - pb[2]) < F['W'][a] + F['W'][b] + 1.5: bad += 1
print('рамок', n, 'довжина', n * DS, 'м; фініш', j['bowl']['c'], 'маяк', j['tower'], 'перетинів', bad); print(marks)
