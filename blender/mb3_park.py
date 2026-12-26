# Шарики 3 — «Луна-парк»: вечір, теплі лампочки. python blender/mb3_park.py <куди.json>; далі node tools/mb3_pack.mjs park <куди.json>
# Рух: гірка-американка з пагорбами → карусель, що розкидає кульки → корабель-маятник поперек дороги → бочка, що обертається →
# чашки → дзеркальний лабіринт → спіраль довкола смугастої вежі зі стовпчиками → арка й кошик.
import math, sys
from mb3_trk import Track, arc, bank, sm, DS
t = Track(150.0); f = t.F; m0 = t.m0
t.path('main')
t.run('start', 14, slope=lambda s: .15)
HL = 25.0; LC, kc = arc(96, 26); NC = 3 * HL
t.run('coaster', NC, lambda s: kc((s - 6) * LC / (NC - 12)) * LC / (NC - 12) if 6 < s < NC - 6 else 0, lambda s: .26 + .35 * math.sin(2 * math.pi * s / HL), bank(.30, NC, 14), W=3.9, H=4.1, Rf=2.6)
t.run('fan', 14, slope=lambda s: .15, W=9.4, H=2.6, Rf=1.4, blend=14)
t.run('carousel', 24, slope=lambda s: .16, W=9.4, H=2.6, Rf=1.4)
t.run('neck', 16, slope=lambda s: .18, W=5.0, H=3.4, Rf=1.6, blend=15)
t.run('ship', 32, slope=lambda s: .16, W=5.0, H=4.8, Rf=2.4)
L, k = arc(-100, 17); t.run('bend', L, k, lambda s: .15, bank(-.45, L), W=3.9, H=3.4, Rf=2.4)
t.run('mouth', 9, slope=lambda s: .16, W=3.7, H=3.7, Rf=3.7, blend=8)
t.run('barrel', 34, slope=lambda s: .16, W=3.7, H=3.7, Rf=3.7, tube=1)
L, k = arc(72, 17); t.run('bend2', L, k, lambda s: .15, bank(.4, L), W=4.2, H=3.2, Rf=2.0)
t.run('fan2', 12, slope=lambda s: .16, W=8.4, H=2.4, Rf=1.4, blend=12)
t.run('cups', 36, slope=lambda s: .165, W=8.4, H=2.4, Rf=1.4)
t.run('mirror', 30, slope=lambda s: .17, W=6.6, H=3.0, Rf=1.4)
t.run('gate', 12, slope=lambda s: .16, W=3.6, H=2.8, Rf=1.8, blend=11)
RS, TURN = 14.0, 500; L, k = arc(TURN, RS); t.run('spiral', L, k, lambda s: .165, bank(.38, L, 10), W=3.6, H=2.8, Rf=1.8)
t.run('last', 22, slope=lambda s: .17 - .05 * sm(8, 20, s), W=5.0, H=2.0, Rf=1.4, end=1)
C0 = m0('carousel') + round(12 / DS)
t.disc(C0, 0, 8.2, 1.15, 2.6)
p, u = t.on(C0, 0, 0); t.live.append(dict(k='bump', i=C0, c=[round(v, 4) for v in p], u=[round(v, 4) for v in u], r=2.5, a=.35, n=6, w=1.15, v=5.0, h=2.2, win=11, core=1))
t.swing(m0('ship') + round(16 / DS), 10.0, .49, 1.5, 0, 1.3, 3.2)
t.live.append(dict(k='roll', a=m0('barrel') + 2, b=t.m1('barrel') - 2, w=1.6, kf=1.0))
for q, (s, x) in enumerate(((5, -5.2), (5, 0.6), (13.5, 5.2), (14.5, -2.4), (22.5, -5.4), (24, 2.6), (32, -1.6), (31.5, 5.6))):
    i = m0('cups') + round(s / DS); g = (-1) ** q; t.disc(i, x, 2.75, g * 2.3, 2.6, 0); p, u = t.on(i, x, 0)
    t.live.append(dict(k='bump', i=i, c=[round(v, 4) for v in p], u=[round(v, 4) for v in u], r=1.25, a=0, n=1, w=-g * 3.0, v=5.5, h=1.3, win=6, cup=1))
for q in range(7):
    for x in ([-4.8, -1.6, 1.6, 4.8] if q % 2 else [-3.2, 0, 3.2]): t.peg(m0('mirror') + 6 + q * 8, x, .5, .9)
S0 = m0('spiral'); NSP = t.m1('spiral') - S0
for q in range(9): t.peg(S0 + 22 + round(q * (NSP - 40) / 8), (-1.55, 1.55, 0)[q % 3], .45)
t.dump(sys.argv[1], 'park', [('coaster', 'coaster', 15), ('fan', 'carousel', 11), ('neck', 'ship', 11), ('bend', 'barrel', 12), ('bend2', 'cups', 11), ('mirror', 'mirror', 10), ('gate', 'spiral', 12), ('last', 'last', 12)], bowl=9.5,
    extra=dict(zones=[round(m0(k) * DS, 1) for k in ('coaster', 'fan', 'neck', 'bend', 'barrel', 'bend2', 'fan2', 'mirror', 'gate', 'last')]))
