# Шарики 3 — «Вулкан»: спуск із кратера в сутінках. python blender/mb3_volcano.py <куди.json>; далі node tools/mb3_pack.mjs volcano <куди.json>
# Рух: лавове русло з віражами → кам'яні жорна (диски крутяться, тягнуть убік і назад) → гейзерне поле: кого підкинуло, той летить на верхню
# арку, решта падає в каньйон → провислий підвісний міст над лавою → ліс базальтових стовпів → горловина → підніжжя.
import math, sys
from mb3_trk import Track, arc, bank, sm, DS
R = math.radians; t = Track(150.0); f = t.F
t.path('top')
t.run('start', 14, slope=lambda s: .15)
t.run('drop', 18, slope=lambda s: .30, W=4.8, H=2.8)
for q, (g, a) in enumerate(((1, 72), (-1, 96), (1, 60))):
    L, k = arc(g * a, 17); t.run('tube%d' % q, L, k, lambda s: .17, lambda s, L=L, g=g: g * .62 * sm(0, 8, s) * sm(0, 8, L - s), W=4.6, H=4.0, Rf=2.4)
t.run('fan', 14, slope=lambda s: .17, W=9.4, H=2.4, Rf=1.8, blend=14)
t.run('mill', 45, slope=lambda s: .2, W=9.6, H=2.4, Rf=1.8)
t.run('neck', 15, slope=lambda s: .17, W=5.2, H=2.8, Rf=1.8, blend=14)
t.run('vents', 17, slope=lambda s: .13 - .08 * sm(10, 17, s), W=5.4, H=4.4)
# за порогом дно йде вниз суцільним пандусом (ніхто не падає в порожнечу), а верхня арка починається на рівні порога
lip = t.st['p'][1]; t.run('ramp', 11.5, slope=lambda s: .66, H=4.6, blend=5, end=1); J = t.snap(); LA = (len(f['p']) - 1) * DS; low = J['p'][1]
# дві гілки розходяться дугами в різні боки й сходяться знову: жодна не ховає іншу від камери
def branch(n, g, sl):
    t.run(n, 3 if g > 0 else 5, slope=sl)
    for q, (h, a) in enumerate(((g, 37), (-g, 74), (g, 37))): L, k = arc(h * a, 13); t.run(n + str(q + 1), L, k, sl, bank(h * .34, L, 7))
def far(): p, q = t.st['p'], J['p']; return math.hypot(p[0] - q[0], p[2] - q[2])
t.path('canyon', None, ['main'], LA); t.st.update(W=5.4, H=3.4, Rf=2.4); branch('canyon', 1, lambda s: .15); t.run('canyon4', 3, slope=lambda s: .15, end=1); gend = t.snap(); BR = (len(f['p']) - 1 - t.paths[1]['a']) * DS; D = far()
A = {k: (list(v) if isinstance(v, list) else v) for k, v in J.items()}; A['p'][1] = lip - .1; A.update(a=math.atan(.17), W=4.6, H=1.8, Rf=1.0)
t.path('arch', A, ['main'], LA, BR); branch('arch', -1, lambda s: .19); t.run('arch4', max(1, D - far() + .3), slope=lambda s: .2, end=1); a = t.m0('arch'); t.paths[1]['span'] = BR
for q, k in enumerate((1, .66, .33)): f['open'][a + q] = 1; f['p'][a + q][1] = round(f['p'][a + q][1] + (lip - low - .9) * k, 4)   # перші рамки вище й без дна: хто летить нижче порога — той у каньйоні
print('кінець арки над руслом', round(t.st['p'][1] - gend['p'][1], 1), 'довжини', BR)
t.path('main', gend, s0=LA + BR)
t.run('land', 22, slope=lambda s: .24 - .06 * sm(8, 20, s), W=5.4, H=2.8, Rf=1.8)
L, k = arc(-104, 20); t.run('bend', L, k, lambda s: .15, bank(-.62, L), W=5.2, H=2.8, Rf=2.0)
t.run("bridge", 50, slope=lambda s: .38 - .38 * sm(6, 44, s), W=3.7, H=1.8, Rf=1.0, blend=12)
t.run('over', 16, slope=lambda s: .16, W=6, H=2.4, Rf=1.8)
L, k = arc(84, 21); t.run('bend2', L, k, lambda s: .15, bank(.5, L), W=5.2, H=2.8, Rf=2.0)
t.run('mouth', 14, slope=lambda s: .17, W=10.5, H=2.4, Rf=1.8, blend=14)
t.run("grove", 44, slope=lambda s: .17, W=11, H=2.4, Rf=1.8)
t.run('throat', 22, slope=lambda s: .17, W=4.2, H=2.6, Rf=2.0, blend=20)
L, k = arc(58, 22); t.run('foot', L, k, lambda s: .16, bank(.42, L), W=4.6, H=2.6, Rf=1.8)
t.run('last', 22, slope=lambda s: .19 - .07 * sm(10, 21, s), W=5.2, H=2.0, Rf=1.4, end=1)
t.paths[0]['next'] = ['arch', 'canyon']
m0 = t.m0
# русло: валуни
for q, n in enumerate(('tube0', 'tube1', 'tube2')):
    for e, x in ((14, .9), (30, -1.1), (44, .2)):
        if m0(n) + e < t.m1(n) - 6: t.peg(m0(n) + e, x * (1 if q % 2 else -1), .42)
# жорна: шахово, сусідні крутяться назустріч
M = m0('mill')
for q, (s, x, w) in enumerate(((9, -4.0, 1.8), (9, 4.0, -1.8), (22, 0, 1.7), (35, -4.0, -1.8), (35, 4.0, 1.8))): t.disc(M + round(s / DS), x, 3.75, w)
for s, x in ((3, 0), (15.5, -8), (15.5, 8), (22, -6.6), (22, 6.6), (28.5, -8), (28.5, 8), (41, 0), (45, -3.2), (45, 3.2)): t.peg(M + round(s / DS), x, .5)
for p in list(t.live): t.pegs.append(dict(p=[round(p['c'][k] + p['u'][k] * .65, 4) for k in range(3)], a=p['u'], r=.55, h=.65, i=p['i']))   # вісь жорна
# гейзери
V = m0('vents')
for q, (s, x) in enumerate(((7.5, -2.2), (11, 2.0), (14, -.6))): t.jet(V + round(s / DS), x, 1.5, (11.4, 11.9), 2.3, .8, .7, ph=q * .87)
for q, xs in enumerate(([-2.6, 1.4], [0, 3.2], [-3.0, .8])): [t.peg(m0('canyon1') + 4 + q * 17, x, .45) for x in xs]
# ліс стовпів: шахово, з пропусками; два пружні «живі» камені
for q in range(7):
    for x in ([-7.5, -2.5, 2.5, 7.5] if q % 2 else [-9.6, -5, 0, 5, 9.6]): t.peg(m0('grove') + 12 + q * 12, x, .75)
for e, x in ((12, 2.0), (24, -1.4), (38, 1.6)): t.peg(m0('foot') + e, x, .4)
t.dump(sys.argv[1], 'volcano', [('drop', 'tube2', 14), ('fan', 'mill', 11), ('neck', 'neck', 10.5), ('vents', 'ramp', 17), ('canyon', 'canyon4', 12), ('arch', 'arch4', 14), ('land', 'bend', 15), ('bridge', 'bridge', 17), ('over', 'bend2', 14), ('mouth', 'grove', 11), ('throat', 'foot', 13), ('last', 'last', 13)],
    extra=dict(zones=[round(LA + BR + (m0(k) - m0('land')) * DS, 1) for k in ('bridge', 'over', 'mouth', 'throat')]))
