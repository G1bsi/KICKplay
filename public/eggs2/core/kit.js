// Egg Guys 2 — будівник рівнів: прості деталі, групи й перешкоди. Той самий код дає і тіла, і сітки.
import { rng, TAU } from './num.js';
const I = [0, 0, 0, 1], UP = [0, 1, 0];
const q4 = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const rot = (q, v) => { const [a, b, c, w] = q, [x, y, z] = v, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx]; };
export const RX = a => q4(1, 0, 0, a), RY = a => q4(0, 1, 0, a), RZ = a => q4(0, 0, 1, a);

export function builder(seed, n) {
  const W = { pieces: [], path: [], spawn: [], checks: [], finish: null, zones: [], rows: [], tiles: [], falls: [], segs: [], walls: [], maze: null, drum: 0, deco: [], st: [], n }, rnd = rng(seed); let T = { p: [0, 0, 0], q: I };
  const pt = v => { const r = rot(T.q, v); return [T.p[0] + r[0], T.p[1] + r[1], T.p[2] + r[2]]; }, dir = v => rot(T.q, v);
  // Рух описують у координатах групи — переводимо у світ
  const mvw = m => { if (!m) return null; const o = { ...m }; if (m.c) o.c = pt(m.c); if (m.ax) o.ax = dir(m.ax); if (m.d) o.d = dir(m.d); if (m.pts) { o.pts = m.pts.map(pt); let s = 0; o.cum = o.pts.map((p, i) => i ? (s += Math.hypot(p[0] - o.pts[i - 1][0], p[1] - o.pts[i - 1][1], p[2] - o.pts[i - 1][2])) : 0); o.L = s; } if (m.par) o.par = m.par._w ? m.par : mvw(m.par); o._w = 1; return o; };
  const add = (k, g, x, y, z, o = {}) => { const p = { n: 0, k, e: 0, p: o.mv && o.mv.t === 'path' ? [0, 0, 0] : pt([x, y, z]), q: mul(T.q, o.q || I), mv: null, st: -1, m: 'floorA', pt: 'none', ps: 2, hit: 0, kick: 0, pad: null, slip: 0, belt: null, ghost: false, dark: false, ...g, ...o }; p.k = k; p.q = mul(T.q, o.q || I); if (o.q === undefined) p.q = T.q; p.mv = mvw(o.mv); if (o.belt) p.belt = dir(o.belt); if (o.pad) p.pad = dir(o.pad); W.pieces.push(p); return p; };
  const state = (o = {}) => W.st.push({ a: 0, v: 0, k: 0, x: 0, z: 0, i: -1, ...o }) - 1;
  const B = {
    n, rnd, state, RX, RY, RZ,
    at(x, y, z, yaw, fn) { const S = T; T = { p: pt([x, y, z]), q: mul(T.q, RY(yaw || 0)) }; fn(B); T = S; },
    box: (x, y, z, sx, sy, sz, o) => add('box', { s: [sx / 2, sy / 2, sz / 2], e: Math.min(.12, sx / 2, sy / 2, sz / 2) }, x, y, z, o),   // повні розміри
    cyl: (x, y, z, R, h, o) => add('cyl', { R, h: h / 2, e: Math.min(.12, R, h / 2) }, x, y, z, o),
    hex: (x, y, z, R, h, o) => add('hex', { R, h: h / 2, e: .1 }, x, y, z, o),
    cap: (x, y, z, R, len, o) => add('cap', { R, h: Math.max(0, len / 2 - R) }, x, y, z, o),
    sph: (x, y, z, R, o) => add('sph', { R }, x, y, z, o),
    tor: (x, y, z, R, q, o) => add('tor', { R, q }, x, y, z, o),
    arc: (x, y, z, R0, R1, h, a, o) => add('arc', { R0, R1, h: h / 2, a, e: Math.min(.12, h / 2) }, x, y, z, o),
    // ── основа: (x, z) — середина, y — ВЕРХ
    floor: (x, y, z, w, d, o = {}) => B.box(x, y - (o.t || 1.2) / 2, z, w, o.t || 1.2, d, { m: 'floorA', pt: 'tri', e: .22, ...o }),
    ramp(x, y0, z0, y1, z1, w, o = {}) { const t = o.t || 1.2, dz = z1 - z0, dy = y1 - y0, L = Math.hypot(dz, dy), a = Math.atan2(dy, -dz), n = [0, Math.cos(a), Math.sin(a)]; return B.box(x, (y0 + y1) / 2 - n[1] * t / 2, (z0 + z1) / 2 - n[2] * t / 2, w, t, L, { m: 'floorB', pt: 'chevron', e: .2, q: RX(a), ...o }); },
    // надувний борт-ковбаска вздовж Z
    rail: (x, y, z, len, o = {}) => B.cap(x, y + (o.r || .34) * .7, z, o.r || .34, len, { m: 'rail', pt: 'stripes', ps: 1.6, q: RX(Math.PI / 2), ...o }),
    railX: (x, y, z, len, o = {}) => B.cap(x, y + (o.r || .34) * .7, z, o.r || .34, len, { m: 'rail', pt: 'stripes', ps: 1.6, q: RZ(Math.PI / 2), ...o }),
    // ── перешкоди
    bumper(x, y, z, r = .7, h = 1.7, o = {}) { B.cyl(x, y + .12, z, r * 1.12, .24, { m: 'trim', e: .1, ...o, hit: 0 }); return B.cap(x, y + h / 2, z, r, h + r, { m: 'soft', pt: 'stripes', ps: 1.1, kick: 8.5, ...o }); },
    sweeper(x, y, z, L, w, o = {}) {                               // балка-вертушка на стовпчику; L — виліт, h — висота балки
      const h = o.h || .55, r = o.r || .3, arms = o.arms || 2, mv = { t: 'spin', c: [x, y, z], ax: UP, w, ph: o.ph || 0, up: o.up, wmax: o.wmax };
      B.cyl(x, y + h * .8, z, r * 2.1, h * 1.6 + .5, { m: 'post', pt: 'stripes', ps: .9 }); B.sph(x, y + h * 1.6 + .25, z, r * 1.6, { m: 'gold' });
      for (let i = 0; i < arms; i++) { const a = i / arms * TAU; B.cap(x + Math.cos(a) * (L / 2 + r), y + h, z - Math.sin(a) * (L / 2 + r), r, L, { m: 'danger', pt: 'stripes', ps: 1.4, q: mul(RY(a), RZ(Math.PI / 2)), mv, hit: o.hit || 2 }); }
    },
    pendulum(x, y, z, L, R, o = {}) {                              // куля на канаті: гойдається впоперек траси
      const mv = { t: 'swing', c: [x, y + L, z], ax: [0, 0, 1], amp: o.amp || 1.0, per: o.per || 3, ph: o.ph || 0 }, H = L + .9;
      const b = o.w || 5.5; if (!o.bare) { for (const s of [-1, 1]) B.cap(x + s * b, y + H / 2 - .4, z, .3, H + 1.2, { m: 'post', pt: 'stripes', ps: 1.4 }); B.cap(x, y + L + .25, z, .3, b * 2 + .5, { m: 'post', pt: 'stripes', ps: 1.4, q: RZ(Math.PI / 2) }); }
      B.cap(x, y + L / 2 + R, z, .09, L - R, { m: 'metal', mv, ghost: true }); return B.sph(x, y + R + .12, z, R, { m: 'danger', pt: 'stripes', ps: R * 1.1, mv, hit: 2 });
    },
    hammer(x, y, z, side, o = {}) {                                // молот збоку: стоїть сторчма, гупає впоперек
      const L = o.L || 3.4, mv = { t: 'swing', c: [x, y + .6, z], ax: [0, 0, 1], amp: side * Math.PI * .46, per: o.per || 3, ph: o.ph || 0, ease: 'hammer' };
      B.box(x, y + .3, z, 1.3, .9, 1.6, { m: 'post', e: .2 }); B.cap(x, y + .6 + L / 2, z, .17, L, { m: 'metal', mv, hit: 1 }); return B.cyl(x, y + .6 + L, z, .85, 1.9, { m: 'danger', pt: 'stripes', ps: 1, e: .28, q: RX(Math.PI / 2), mv, hit: 2 });
    },
    pusher(x, y, z, side, reach, o = {}) { const w = o.w || 2.4, h = o.h || 2; const mv = { t: 'slide', d: [side * reach, 0, 0], per: o.per || 3, ph: o.ph || 0, ease: 'punch' }; B.cyl(x - side * 1.1, y + h * .5, z, .28, 2.2, { m: 'metal', q: RZ(Math.PI / 2), mv }); return B.box(x, y + h / 2 + .06, z, .8, h, w, { m: 'danger', pt: 'chevron', ps: 1.2, e: .3, mv, hit: 2 }); },
    // Двері: рама, стовпи, полотна; open — номери проходів, що ламаються від удару
    doors(x, y, z, cnt, w, open, o = {}) {
      const h = o.h || 2.7, W0 = cnt * w, row = { p: pt([x, y, z]), d: dir([0, 0, -1]), at: [] }; W.rows.push(row); for (let i = 0; i <= cnt; i++) B.box(x - W0 / 2 + i * w, y + h / 2 + .1, z, .5, h + .2, .7, { m: 'post', e: .2 });
      B.box(x, y + h + .45, z, W0 + .5, .7, .8, { m: 'trim', pt: 'stripes', ps: 1.6, e: .3 });
      for (let i = 0; i < cnt; i++) { const fake = open.includes(i), D = B.box(x - W0 / 2 + (i + .5) * w, y + h / 2 + .02, z, w - .56, h - .02, .34, { m: 'wall', pt: 'star', ps: 1.3, e: .15, ...(fake ? { st: state(), mv: { t: 'door' }, door: 1 } : {}) }); row.at.push({ p: pt([x - W0 / 2 + (i + .5) * w, y, z]), st: D.st }); }
    },
    disc(x, y, z, R, w, o = {}) { const mv = { t: 'spin', c: [x, y, z], ax: UP, w, ph: 0 }; return B.cyl(x, y - .5, z, R, 1, { m: 'floorC', pt: 'arrows', e: .22, mv, ...o }); },
    seesaw(x, y, z, w, d, o = {}) { const st = state(), a = o.lead ? [0, 0, 1] : [1, 0, 0]; B.cap(x, y - .75, z, .5, (o.lead ? d : w) * .8, { m: 'post', q: o.lead ? RX(Math.PI / 2) : RZ(Math.PI / 2) }); const p = B.box(x, y - .2, z, w, .4, d, { m: 'floorB', pt: 'stripes', ps: 1.6, e: .18, st, mv: { t: 'tilt', c: [x, y - .45, z], ax: a }, ...o }); p.tilt = { r: (o.lead ? w : d) / 2, max: o.max || .42 }; return p; },
    pad: (x, y, z, r, v, o = {}) => { B.tor(x, y - .1, z, r, .24, { m: 'trim' }); return B.cyl(x, y - .03, z, r, .3, { m: 'bouncy', pt: 'waves', ps: .7, pad: v, ...o }); },
    belt: (x, y, z, w, d, v, o = {}) => B.box(x, y - .6, z, w, 1.2, d, { m: 'belt', pt: 'arrows', ps: 1.6, e: .15, belt: [0, 0, v], ...o }),
    // надувна арка: суцільна ковбаска з кольорових ланок, кінці ланок збігаються
    arch(x, y, z, w, o = {}) { const R = w / 2, r = o.r || .62, H = o.h || 2.2, N = 24, C = ['rail', 'white', 'gold', 'white', 'soft', 'white'], P = [[x - R, y - .2]]; for (let i = 0; i <= N; i++) { const a = i / N * Math.PI; P.push([x - Math.cos(a) * R, y + H + Math.sin(a) * R * .72]); } P.push([x + R, y - .2]);
      for (let i = 1; i < P.length; i++) { const [a, b] = P[i - 1], [c, d] = P[i], l = Math.hypot(c - a, d - b), k = i === 1 || i === P.length - 1 ? 0 : 1 + ((i - 2) >> 1); B.cap((a + c) / 2, (b + d) / 2, z, r * (k % 2 ? .97 : 1), l + r * 2 * (k % 2 ? .97 : 1), { m: C[k % 6], q: RZ(Math.atan2(d - b, c - a) - Math.PI / 2) }); }
      for (const s of [-1, 1]) B.cyl(x + s * R, y + .2, z, r * 1.5, .4, { m: 'post' }); },
    // ── службове
    spawn(x, y, z, w, d) { const c = pt([x, y, z]); W.spawn.push({ c, w, d, q: T.q }); },
    path(a) { for (const [x, y, z, w] of a) { const p = pt([x, y, z]); W.path.push([p[0], p[1], p[2], w]); } },
    check(z, pts) { W.checks.push({ s: z, pts: pts.map(pt) }); },          // z — метри осі, pts — точки відродження
    // сектор кільця, що падає в мить due (спершу 1,8 с тремтить); a0 — напрям середини від +Z за годинниковою, знає бот
    seg(x, y, z, R0, R1, half, a0, due, o = {}) { const p = B.arc(x, y - .5, z, R0, R1, 1, half, { q: RY(a0), e: .2, st: state(), mv: { t: 'tile', hold: 1.8 }, tile: 1, due, a0, half, R0, R1, ...o }); W.segs.push(p); return p; },
    LAYX: a => mul(RY(a), RZ(Math.PI / 2)), LAY: a => mul(RY(a), RX(Math.PI / 2)),   // ковбаска лежма, повернута на кут a довкола вертикалі
    // Поле шестикутних плиток, що падають від дотику; сусіди — для ботів
    tiles(x, y, z, rings, R0, layer, o = {}) {
      const sx = R0 * Math.sqrt(3) + .10, sz = R0 * 1.5 + .087, at = new Map(), L = []; const { skip, fall, hold, ...oo } = o;
      for (let q = -rings; q <= rings; q++) for (let r = -rings; r <= rings; r++) { if (Math.abs(q + r) > rings || skip && skip(q, r)) continue; const px = x + (q + r / 2) * sx, pz = z + r * sz, st = state(), p = B.hex(px, y - .3, pz, R0, .6, { e: .14, ...oo, st, mv: hold ? { t: 'tile', hold } : { t: 'tile' }, tile: 1 }), t = { p: pt([px, y, pz]), st, layer, nb: [], q, r }; at.set(q + ',' + r, t); L.push(t); W.tiles.push(t); if (fall) { p.fall = fall(q, r); p.home = t.p; W.falls.push(p); } }
      for (const t of L) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) { const n = at.get((t.q + a) + ',' + (t.r + b)); if (n) t.nb.push(n); }
    },
    fork(id, y, z, xs) { W.rows.push({ id, p: pt([0, y, z]), d: dir([0, 0, -1]), at: xs.map(x => ({ p: pt([x, y, z]), st: -1 })) }); },   // підказка ботам: паралельні доріжки, вибір тримається для того самого id
    drums: r => { W.drum = r; }, wall: w => W.walls.push(w), mazeOf: m => { W.maze = m; }, DRUM: a => mul(RX(a), RZ(Math.PI / 2)),   // сектор труби вздовж X: середина на куті a (чверть — згори)
    goal: (p, r) => { W.goal = { p, r }; },                               // приз: перемагає, хто торкнеться
    finish(x, y, z, w) { W.finish = { p: pt([x, y, z]), w }; },
    zone: z => W.zones.push(z), deco: (name, p, q, s) => W.deco.push({ name, p: pt(p), q: mul(T.q, q || I), s: s || 1 }), done: () => W
  };
  return B;
}
