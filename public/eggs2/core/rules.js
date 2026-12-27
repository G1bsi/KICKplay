// Egg Guys 2 — правила раунду: старт, контрольні точки, фініш, вибування, відродження.
import { DT, hash } from './num.js';
import { compile, advance, progress, groundAt, GROW } from './world.js';
import { newEgg, stepEgg, setState, ST } from './egg.js';
import { crowd, push } from './crowd.js';
import { think } from './bots.js';
const EV = 256;
// auth: false — сторінка глядача: рахує лише своє яйце (G.solo), решту й підсумки присилає стрімер (net/player.js)
export function createGame({ level, seed = 1, seats, auth = true, W }) {
  W = W || compile(level, seed, seats.length); const n = seats.length, pool = Array.from({ length: EV }, () => ({ k: '', i: 0, j: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, v: 0, n: 0 }));
  const race = level.kind === 'race' || level.kind === 'climb';
  const G = {
    W, level, seed, auth, tick: -180, t: -3, phase: 'count', eggs: seats.map((s, i) => newEgg(i, s)), events: [], place: [], need: Math.max(1, Math.ceil(n * (level.final ? 1 / n : level.keep || .6))), left: n, time: level.time, only: -1,
    ev(k, i, j, x, y, z, v, nx = 0, ny = 1, nz = 0) { if (G.events.length >= EV) return; const o = pool[G.events.length]; o.k = k; o.i = i; o.j = j; o.x = x; o.y = y; o.z = z; o.v = v; o.nx = nx; o.ny = ny; o.nz = nz; o.n = G.tick; G.events.push(o); },
    input(i, mx, mz, yaw, b) { const I = G.eggs[i].inp; I.mx = mx; I.mz = mz; I.yaw = yaw; I.b = b; }, step
  };
  // розкласти на старті рядами
  const A = W.spawn, per = Math.ceil(n / A.length); G.eggs.forEach((e, i) => { const s = A[i % A.length], k = Math.floor(i / A.length), c = Math.max(1, Math.round(Math.sqrt(per * s.w / s.d))), row = Math.floor(k / c), rows = Math.ceil(per / c), lx = c < 2 ? 0 : ((k % c) / (c - 1) - .5) * (s.w - 1.2), lz = rows < 2 ? 0 : (row / (rows - 1) - .5) * (s.d - 1.2), y = 2 * Math.atan2(s.q[1], s.q[3]), q = Math.cos(y), z = Math.sin(y); e.x = s.c[0] + lx * q + lz * z; e.z = s.c[2] - lx * z + lz * q; e.y = s.c[1] + .3; e.yaw = y; e.prog = progress(W, e.x, e.z); e.home = [e.x, e.y, e.z, y]; });
  W.touch = (i, e) => { const p = W.pieces[i]; if (p.st < 0) return; const s = W.st[p.st]; if (p.step !== undefined) { if (auth && G.phase === 'run' && p.step > W.maze.D) { W.maze.D = p.step; G.ev('step', e.i, i, e.x, e.y, e.z, p.step); } return; } if (p.tilt) s.f = (s.f || 0) + tiltArm(p, e); else if (auth && p.mv.t === 'tile' && !p.due && !s.k && G.phase === 'run') { s.k = G.tick; s.i = e.i; G.ev('tile', e.i, i, e.x, e.y, e.z, 1); } };
  // несправжня плитка зникає під тим, хто на неї став; на сторінці глядача — одразу, не чекаючи відповіді стрімера: зерно те саме, тож вона точно несправжня
  W.trap = (i, e) => { const s = W.st[W.pieces[i].st]; if (s.k || G.phase !== 'run') return; s.k = G.tick; s.i = e.i; if (auth) G.ev('tile', e.i, i, e.x, e.y, e.z, 1); };
  const tiltArm = (p, e) => { const c = p.mv.c, a = p.mv.ax; return a[1] * 0 + (a[2] * -(e.x - c[0]) + a[0] * (e.z - c[2])); };
  advance(W, G.t, true);
  function respawn(e) { const c = e.chk >= 0 ? W.checks[e.chk].pts : null, h = c ? c[Math.floor(hash(seed, e.i, G.tick) * c.length)] : e.home; e.x = h[0] + (hash(e.i, G.tick, 3) - .5) * (c ? 1.6 : 0); e.z = h[2] + (hash(e.i, G.tick, 4) - .5) * (c ? 1.2 : 0); e.y = h[1] + 2.2; e.vx = e.vy = e.vz = e.wx = e.wy = e.wz = 0; e.gvx = e.gvz = 0; e.gr = -1; e.hurt = .6; e.stuck = e.trap = 0; e.prog = progress(W, e.x, e.z); setState(e, ST.AIR); G.ev('spawn', e.i, -1, e.x, e.y, e.z, 1); }
  function world() {
    G.events.length = 0; G.tick++; G.t = G.tick * DT; if (G.tick >= 0 && G.phase === 'count') { G.phase = 'run'; G.ev('go', -1, -1, 0, 0, 0, 1); } advance(W, G.t);
    if (G.phase === 'run') for (const p of W.segs) if (!W.st[p.st].k && G.t >= p.due) { W.st[p.st].k = Math.max(1, Math.ceil(p.due * 60 - 1e-6)); G.ev('seg', -1, p.n, 0, 0, 0, 1); }      // сектори арени падають за розкладом
    if (G.phase === 'run') for (const p of W.falls) if (!W.st[p.st].k && G.t >= p.fall) W.st[p.st].k = Math.max(1, Math.ceil(p.fall * 60 - 1e-6));      // соти фіналу осипаються самі: мить відома наперед, тож однаково в усіх
    for (const p of W.pieces) if (p.tilt) { const s = W.st[p.st], f = s.f || 0; s.f = 0; s.v += (f * .09 - s.a * 2.2 - s.v * 1.5) * DT * 1.6; s.a += s.v * DT * 1.6; if (s.a > p.tilt.max) { s.a = p.tilt.max; s.v = Math.min(0, s.v) * .3; } if (s.a < -p.tilt.max) { s.a = -p.tilt.max; s.v = Math.max(0, s.v) * .3; } }
  }
  function track(e) { e.prog = progress(W, e.x, e.z, e.prog); if (e.prog > e.best) e.best = e.prog; const c = W.checks[e.chk + 1]; if (c && e.prog >= c.s && e.gr >= 0) { e.chk++; G.ev('check', e.i, -1, e.x, e.y, e.z, e.chk); } }
  // один такт сторінки глядача: світ і лише власне яйце; others(такт) ставить решту туди, де вони мають бути
  G.solo = (e, others) => {
    world(); if (e.st < 9) { const h = e.inp.b & 4 && !(e.pb & 4); stepEgg(G, e); others(G.tick); if (h && G.phase === 'run') push(G, e); if (e.st === ST.SPAWN) { if (e.stT > .8) respawn(e); return; } if (e.y < W.killY) { if (race || G.phase === 'over') { setState(e, ST.SPAWN); e.y = W.killY - 6; } return; } crowd(G); if (race) track(e); } else others(G.tick);
  };
  // хто фінішував — пробігає трохи далі й зникає (view/eggs.js), щоб на лінії не росла стіна з яєць
  function away(e) { e.stT += DT; e.vx *= .95; e.vz *= .95; e.x += e.vx * DT; e.z += e.vz * DT; const g = groundAt(W, e.x, e.y + 1, e.z, 8); if (g) e.y = Math.max(g.y, e.y - 9 * DT); }
  // переможець на сотах: плитки просто під ним повертаються одразу, щоб він не впав у сироп уже після перемоги
  function catchLast() { for (const e of G.eggs) if (e.st < 8) for (const p of W.falls) { const s = W.st[p.st]; if (s.k && Math.hypot(p.home[0] - e.x, p.home[2] - e.z) < 5 && p.home[1] < e.y + .6 && p.home[1] > e.y - 6.2) { s.k = Math.max(1, G.tick - Math.ceil((GROW + .4) * 60)); G.ev('tile', e.i, p.n, p.home[0], p.home[1], p.home[2], 0); } } }
  function step() {
    world(); for (const e of G.eggs) {
      if (e.st === ST.DONE && !level.final && e.stT < 2) away(e); if (e.st >= 9) continue; if (e.bot && auth && G.phase === 'run') think(G, e); const h = e.inp.b & 4 && !(e.pb & 4); stepEgg(G, e); if (h && G.phase === 'run') push(G, e);
      if (e.st === ST.SPAWN) { if (auth && e.stT > .8) respawn(e); continue; }
      if (e.y < W.killY) { G.ev('splash', e.i, -1, e.x, W.killY, e.z, 1); if (race || G.phase === 'over' || level.final && G.left <= 1) { setState(e, ST.SPAWN); e.y = W.killY - 6; } else { setState(e, ST.OUT); e.out = G.tick; G.left--; G.ev('out', e.i, -1, e.x, e.y, e.z, 1); } }
    }
    crowd(G);
    if (race) for (const e of G.eggs) if (e.st < 8) {
      track(e);
      if (auth && G.phase === 'run' && G.place.length < G.need && (W.goal ? Math.hypot(e.x - W.X[W.goal.p.n * 12], e.y + .75 - W.X[W.goal.p.n * 12 + 1], e.z - W.X[W.goal.p.n * 12 + 2]) < W.goal.r + .75 : e.prog >= W.len - .4 && e.y > W.path[W.path.length - 1][1] - 1)) { e.done = G.tick; setState(e, ST.DONE); G.place.push(e.i); G.ev('finish', e.i, -1, e.x, e.y, e.z, G.place.length); }
    }
    if (auth && G.phase === 'run' && (G.t >= G.time || (race ? G.place.length >= G.need : G.left <= G.need))) { G.phase = 'over'; for (const e of G.eggs) if (e.bot) { e.inp.mx = e.inp.mz = 0; e.inp.b = 0; } for (const p of W.pieces) if (p.tile) p.till = 1e9; if (W.falls.length) catchLast(); G.ev('over', -1, -1, 0, 0, 0, 1); }
  }
  return G;
}
