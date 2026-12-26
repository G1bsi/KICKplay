# Шарики 3 — будівник трас (спільний для карт «Вулкан», «Кухня», «Луна-парк»; той самий підхід, що у mb3_zima.py). Blender не потрібен.
# Координати як у three.js: x, z — земля, y — вгору. Рамка кожні 0,5 м: точка, напрям T, «вгору» U, «вправо» R, півширина W, борт H, заокруглення Rf.
import json, math
DS, BR = 0.5, 0.5
rd = lambda v: [round(x, 4) + 0.0 for x in v]
def sm(a, b, x): t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def arc(ang, R):   # віраж градусів ang радіуса R: (довжина, кривина(s)) з плавним входом і виходом
    ang = math.radians(ang); L = abs(ang) * R * 1.25; g = 1 if ang > 0 else -1; k = lambda s: g / R * min(1, sm(0, L * .2, s), sm(0, L * .2, L - s))
    t = sum(k(i * DS) * DS for i in range(round(L / DS))); return L, lambda s: k(s) * abs(ang / t)
def bank(a, L, d=9): return lambda s: a * sm(0, d, s) * sm(0, d, L - s)   # нахил у віражі
class Track:
    def __init__(t, top, th=0.0, x=-7.4):
        t.st = dict(p=[x, top, 0.0], th=th, a=math.atan(.0987), roll=0.0, W=4.5, H=4.2, Rf=1.6); t.top = top; t.marks = {}; t.paths = []; t.pegs = []; t.bumps = []; t.live = []; t.sinks = {}
        t.F = {k: [] for k in ('p', 'T', 'U', 'R', 'W', 'H', 'Rf', 'open', 'roof', 'tube')}
    def snap(t): return {k: (list(v) if isinstance(v, list) else v) for k, v in t.st.items()}
    def frame(t, open=0, roof=0, tube=0):
        s = t.st; th, a, r = s['th'], s['a'], s['roll']; F = t.F
        T = [math.cos(a) * math.cos(th), -math.sin(a), math.cos(a) * math.sin(th)]; R0 = [-math.sin(th), 0.0, math.cos(th)]
        U0 = [R0[1] * T[2] - R0[2] * T[1], R0[2] * T[0] - R0[0] * T[2], R0[0] * T[1] - R0[1] * T[0]]; c, q = math.cos(r), math.sin(r)   # roll > 0 — лівий борт вище (віраж праворуч)
        U = [U0[k] * c + R0[k] * q for k in range(3)]; R = [R0[k] * c - U0[k] * q for k in range(3)]
        for k, v in (('p', s['p']), ('T', T), ('U', U), ('R', R)): F[k].append(rd(v))
        for k in ('W', 'H', 'Rf'): F[k].append(round(s[k], 4))
        F['open'].append(open); F['roof'].append(round(roof, 4)); F['tube'].append(tube)
    def path(t, id, at=None, next=(), s0=0, span=None, sink=None):
        if at: t.st.update({k: (list(v) if isinstance(v, list) else v) for k, v in at.items()})
        t.paths.append(dict(id=id, a=len(t.F['p']), next=list(next), s0=s0, span=span, sink=sink))
    def run(t, name, L, kap=None, slope=None, roll=None, W=None, H=None, Rf=None, blend=8.0, ang=None, open=0, tube=0, roof=0, q0=5, end=0):
        """відрізок: kap/slope(тангенс)/ang(радіани)/roll — функції пройденого s; ширини плавно йдуть до нових"""
        st = t.st; t.marks[name] = [len(t.F['p']), 0]; n = round(L / DS); a = t.snap(); w = dict(W=W or a['W'], H=H or a['H'], Rf=Rf or a['Rf'])
        for i in range(n):
            s = i * DS; t.frame(open, roof, tube); e = sm(0, blend, s + DS); q = sm(0, q0, s + DS)
            for k in w: st[k] = a[k] + (w[k] - a[k]) * e
            to = ang(s + DS) if ang else math.atan(slope(s)) if slope else a['a']; st['a'] = a['a'] + (to - a['a']) * q
            st['roll'] = a['roll'] + ((roll(s) if roll else 0.0) - a['roll']) * sm(0, 10, s + DS)
            st['th'] += (kap(s) if kap else 0.0) * DS; al = st['a']
            st['p'] = [st['p'][0] + math.cos(al) * math.cos(st['th']) * DS, st['p'][1] - math.sin(al) * DS, st['p'][2] + math.cos(al) * math.sin(st['th']) * DS]
        if end: t.frame(open, roof, tube)
        t.marks[name][1] = len(t.F['p']) - 1; return t.marks[name]
    def on(t, i, x, h):   # точка й нормаль дна з відхиленням x на висоті h
        F = t.F; W, Rf = F['W'][i], F['Rf'][i]; a = max(0.0, abs(x) - (W - Rf)); y = Rf - math.sqrt(max(0, Rf * Rf - a * a)); nx, ny = (-a / Rf * (1 if x > 0 else -1), (Rf - y) / Rf)
        up = [F['R'][i][k] * nx + F['U'][i][k] * ny for k in range(3)]; return [F['p'][i][k] + F['R'][i][k] * x + F['U'][i][k] * y + up[k] * h for k in range(3)], up
    def peg(t, i, x, r=.4, h=.65): p, u = t.on(i, x, h); t.pegs.append(dict(p=rd(p), a=rd(u), r=r, h=h, i=i))
    def bump(t, i, x, r=.95, h=.75): p, u = t.on(i, x, h); t.bumps.append(dict(p=rd(p), a=rd(u), r=r, h=h, i=i))
    def m0(t, k): return t.marks[k][0]
    def m1(t, k): return t.marks[k][1]
    def disc(t, i, x, r, w, a=2.6, rnd=1): p, u = t.on(i, x, 0); t.live.append(dict(k='disc', i=i, c=rd(p), u=rd(u), r=r, w=w, a=a, rnd=rnd, win=math.ceil(r / DS) + 4))
    def jet(t, i, x, r, v, T, on, p, ph=0, h=1.6, side=0):   # v: (вперед по землі, вгору)
        c, u = t.on(i, x, 0); f = t.F['T'][i]; l = math.hypot(f[0], f[2]); t.live.append(dict(k='jet', i=i, c=rd(c), u=rd(u), r=r, h=h, v=rd([f[0] / l * v[0], v[1], f[2] / l * v[0]]), T=T, on=on, p=p, ph=ph, side=side, win=math.ceil(r / DS) + 6))
    def swing(t, i, L, A, w, ph, r, hl, up=0.0):   # маятник поперек траси: підвіс над серединою рамки i
        F = t.F; u = [0.0, 1.0, 0.0]; f = F['T'][i]; l = math.hypot(f[0], f[2]); f = [f[0] / l, 0.0, f[2] / l]; d = [-f[2], 0.0, f[0]]; p = F['p'][i]
        t.live.append(dict(k='swing', i=i, c=rd([p[0], p[1] + L + r + .12 + up, p[2]]), d=rd(d), u=u, f=rd(f), L=L, A=A, w=w, ph=ph, r=r, hl=hl, win=math.ceil((hl + r) / DS) + 6))
    def dump(t, file, theme, cap, bowl=9.0, extra=None, drop=2.0, slowest=None, cam=None, prof=None, boost=()):
        F = t.F; n = len(F['p']); e, f = F['p'][-1], F['T'][-1]; l = math.hypot(f[0], f[2]); B = bowl; top = t.top; ids = [p['id'] for p in t.paths]
        j = dict(version=4, ds=DS, ballR=.5, funnel=dict(c=[0, top + 2.6, 0], prof=[[3, 0], [3, 8], [6.5, 11.6], [10.5, 14.4], [14.5, 16.6], [18.5, 18.4], [22, 19.8], [22, 23]], exitY=top + 2.3),
            bowl=dict(c=rd([e[0] + f[0] / l * (B - .6), e[1] - drop, e[2] + f[2] / l * (B - .6)]), prof=prof or [[0, 0], [B - 1.6, .12], [B - .4, .45], [B, 1.6]]),
            box=dict(c=[0, top + 27.6, 0], half=11.5, h=6.5), posts=[], pegs=t.pegs, bumpers=t.bumps, boost=[list(b) for b in boost], spinners=[], live=t.live, parts=t.marks, cam=cam or dict(pitch=.68, dist=14.0),
            cap=[[t.m0(a), t.m1(b), v] for a, b, v in cap], eliminate=0, theme=theme, wallT=.9, floorT=.6, edgeT=1.2, maxPen=.2, startRound=4.453, paths=[])
        for q, P in enumerate(t.paths):
            z = t.paths[q + 1]['a'] if q + 1 < len(t.paths) else n; L = (z - P['a'] - 1) * DS; fr = {k: v[P['a']:z] for k, v in F.items()}
            if not any(fr['tube']): del fr['tube']
            o = dict(id=P['id'], frames=fr, next=[ids.index(x) for x in P['next']], s0=round(P['s0'], 4), scale=round(P['span'] / L, 5) if P['span'] else 1)
            if P['sink']: o['sink'] = P['sink']
            j['paths'].append(o)
        j.update(extra or {}); json.dump(j, open(file, 'w'), separators=(',', ':')); bad = []; po = [q for q, P in enumerate(t.paths) for _ in range(P['a'], t.paths[q + 1]['a'] if q + 1 < len(t.paths) else n)]
        for a in range(0, n, 3):
            for b in range(a + 60, n, 3):
                pa, pb = F['p'][a], F['p'][b]; d = math.hypot(pa[0] - pb[0], pa[2] - pb[2]) - F['W'][a] - F['W'][b]; dy = pa[1] - pb[1]
                if d < 1 and abs(dy) < 7: bad.append((round(d, 1), a, b, round(dy, 1)))
        print('рамок', n, 'м', n * DS, 'фініш', j['bowl']['c'], 'ТІСНО' if bad else 'чисто', sorted(bad, key=lambda v: abs(v[3]))[:5])
        for k in t.marks: a = t.marks[k][0]; print(' ', k, t.marks[k], [round(v) for v in F['p'][a]], 'курс', round(math.degrees(math.atan2(F['T'][a][2], F['T'][a][0]))))
