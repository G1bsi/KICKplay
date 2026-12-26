# Шарики 3 — «Кухня»: величезний стіл зранку. python blender/mb3_kitchen.py <куди.json>; далі node tools/mb3_pack.mjs kitchen <куди.json>
# Рух: сходи з книжок → розрізана навпіл макаронина → вафля з ягодами й зефіром → тостер, що збирає кульки й вистрілює їх гуртом →
# скатертина → великі тарілки, що крутяться → раковина: кулька кружляє, доки не впаде у злив → дошка → миска.
import math, sys
from mb3_trk import Track, arc, bank, sm, DS
t = Track(150.0); f = t.F; m0 = t.m0
t.path('top')
t.run('start', 14, slope=lambda s: .15)
# книжки: полиця 7 м і сходинка вниз
ST, NS = 9.0, 4
t.run('books', ST * NS, lambda s: math.radians(38) / (ST * NS), lambda s: .06 + 1.05 * max(0, 1 - abs((s % ST) - 7.6) / 1.3), W=4.6, H=3.0, Rf=1.4, q0=3)
t.run('pour', 12, slope=lambda s: .22, W=4.1, H=4.0, Rf=3.9, blend=11)
for q, (a, R) in enumerate(((-84, 15), (120, 15), (-50, 16))):
    L, k = arc(a, R); t.run('mac%d' % q, L, k, lambda s: .165, bank((.45 if a > 0 else -.45), L), W=4.1, H=4.0, Rf=3.9)
t.run('fan', 14, slope=lambda s: .17, W=10, H=2.4, Rf=1.4, blend=14)
t.run('waffle', 41, slope=lambda s: .2, W=10.4, H=2.4, Rf=1.4)
t.run('neck', 18, slope=lambda s: .13, W=4.4, H=3.2, Rf=1.4, blend=17)
# тостер: яма з підйомом, звідки викидає лише поштовх (або натовп ззаду)
t.run('toast', 12, slope=lambda s: .12 - .50 * sm(4.0, 6.5, s) + .4 * sm(11, 12, s), W=4.4, H=4.4, Rf=1.4, q0=2)
t.run('slide', 11, slope=lambda s: .72 - .3 * sm(6, 11, s), W=5.4, H=4.4, Rf=1.4, blend=6, q0=2)
t.run('cloth', 26, slope=lambda s: .2, W=6.2, H=2.8, Rf=1.8)
L, k = arc(100, 19); t.run('cloth2', L, k, lambda s: .15, bank(.5, L), W=5.4, H=2.8, Rf=1.8)
t.run('tray', 12, slope=lambda s: .17, W=8.6, H=2.4, Rf=1.4, blend=12)
t.run('plates', 40, slope=lambda s: .17, W=8.6, H=2.4, Rf=1.4)
t.run('tap', 20, slope=lambda s: .19, W=3.0, H=2.6, Rf=1.6, blend=19)
L, k = arc(-56, 17); t.run('tap2', L, k, lambda s: .15, bank(-.3, L), W=2.8, H=2.6, Rf=1.6, end=1)
# раковина: жолоб входить по дотичній до краю, тож кульки закручуються
e, T, U, Rr = f['p'][-1], f['T'][-1], f['U'][-1], f['R'][-1]; l = math.hypot(T[0], T[2]); T = [T[0] / l, 0, T[2] / l]; R0 = [-T[2], 0, T[0]]; RS = 11.0; HS = 7.4
c = [e[0] - R0[0] * (RS - 3.3) + T[0] * 2.0, e[1] - 7.95, e[2] - R0[2] * (RS - 3.3) + T[2] * 2.0]
prof = [[1.9, 0], [1.9, 1.2], [3.2, 2.0], [5.4, 2.75], [7.6, 3.6], [9.4, 4.7], [10.5, 5.9], [RS, HS]]
S0 = (len(f['p']) - 1) * DS; SP = 40.0
q = t.snap(); q['p'] = [c[0], c[1] + HS, c[2]]; q.update(th=math.atan2(T[2], T[0]), a=1.45, roll=0.0, W=2.5, H=2.0, Rf=1.0)
t.path('top2' if 0 else 'sink', q, ['main'], S0, SP, dict(c=[round(v, 4) for v in c], prof=prof, exitY=.3, k=.2)); t.run('sink', 6.5, open=1, end=1, slope=lambda s: 8.0, q0=.1)
g = t.snap(); g['p'] = [c[0] - T[0] * 3.4, c[1] - 1.9, c[2] - T[2] * 3.4]; g.update(th=math.atan2(T[2], T[0]), a=math.atan(.2), roll=0.0, W=4.4, H=3.0, Rf=1.4)
t.path('main', g, s0=S0 + SP)
t.run('drain', 20, slope=lambda s: .2, W=4.4, H=3.0, Rf=1.4)
L, k = arc(64, 22); t.run('board', L, k, lambda s: .16, bank(.4, L), W=5.2, H=2.6, Rf=1.6)
t.run('grater', 28, slope=lambda s: .18, W=6.4, H=2.2, Rf=1.4)
t.run('last', 20, slope=lambda s: .18 - .06 * sm(8, 18, s), W=5.2, H=2.0, Rf=1.4, end=1)
t.paths[0]['next'] = ['sink']
# ягоди на вафлі — шахово, три зефірини відкидають
W0 = m0('waffle')
for q in range(6):
    for x in ([-7, -2.4, 2.4, 7] if q % 2 else [-9, -4.7, 0, 4.7, 9]):
        if (q, x) in ((2, 0), (4, -4.7), (4, 4.7)): t.bump(W0 + 8 + q * 12, x, 1.0, .75)
        else: t.peg(W0 + 8 + q * 12, x, .7)
# тостер
t.jet(m0('toast') + round(5.6 / DS), 0, 5.2, (9.5, 9.6), 1.9, .22, 1.0, h=3.0, side=2.4)
# тарілки: дві великі майже на всю ширину й дві менші далі — сусідні крутяться назустріч
P0 = m0('plates')
for s, x, r, w in ((8, 0, 6.6, 1.5), (22.5, -3.9, 3.2, -2.4), (22.5, 3.9, 3.2, 2.4), (33.5, 0, 3.6, -2.2)): t.disc(P0 + round(s / DS), x, r, w, 2.4)
for s, x in ((22.5, 0), (33.5, -6.2), (33.5, 6.2)): t.peg(P0 + round(s / DS), x, .45)
for q, xs in enumerate(([-3.2, 0, 3.2], [-1.6, 1.6], [-3.2, 0, 3.2])): [t.peg(m0('grater') + 12 + q * 13, x, .45) for x in xs]
for e, x in ((12, 1.8), (30, -1.8)): t.peg(m0('cloth') + e, x, .45)
t.dump(sys.argv[1], 'kitchen', [('books', 'books', 10), ('pour', 'mac2', 14), ('fan', 'waffle', 11), ('neck', 'toast', 7), ('toast', 'slide', 15), ('cloth', 'cloth2', 14), ('tray', 'plates', 11), ('tap', 'tap2', 12), ('drain', 'board', 13), ('grater', 'grater', 11), ('last', 'last', 12)], bowl=9.5,
    extra=dict(zones=[round(m0(k) * DS, 1) for k in ('pour', 'fan', 'neck', 'cloth', 'tray', 'tap')] + [round(S0 + SP + (m0(k) - m0('drain')) * DS, 1) for k in ('board', 'grater', 'last')]))
