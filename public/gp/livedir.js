/* ══════════════════════════════════════════════════════════════
   livedir.js — телережисер живої гонки, де їдуть люди. Чисті числа: без DOM і three.

   createLiveDirector({ T, rec, pose, mounts, seed, cast }) → D,  D.at(w, out) — камера в мить показу w (секунди гонки, спершу від'ємні).
   Ефір відстає від сервера на кілька секунд, тож запис завжди довший за показ: кожен план знімаємо цілком наперед
   операторськими прийомами з director.js (createCrew) і різання не припадає на обгін чи фініш.
   Кого показувати: боротьбу поруч, обгони, лідера; людей частіше за ботів і тих, кого давно не було в кадрі.
   D.watch(car, cam) — стрімер веде камеру сам: car — номер машини (−1 — знову режисер), cam — tv · onboard · chase · heli. Діє до підсумків; машина вибула — повертається режисер.
   Після фінішу всіх: повтор найгучнішої аварії → повтор найкращого обгону → підсумки (out.results) → out.over = true і спокійна панорама без кінця.
   ══════════════════════════════════════════════════════════════ */
import { createCrew, lib } from './director.js';

const { min, max, abs, floor, hypot, sqrt, PI } = Math, { cl, sm, rng, P_WALL, P_KERB, P_ROOF } = lib;
const WP = [1, 0.86, 0.76, 0.64, 0.56, 0.5, 0.45, 0.4, 0.37, 0.34], GS = k => -(6 + k * 8), GD = k => (k % 2 ? -3 : 3);
export const RESULTS = 14;                                         // скільки секунд тримаємо підсумки, доки програму вважаємо закінченою

export function createLiveDirector({ T, rec, pose, mounts, seed = 1, cast = [] }) {
  const rnd = rng(Math.imul(seed | 0, 6151) + 17), C = createCrew({ T, rec, pose, mounts, rnd }), { ST, car, order, path, aim, glide, heli, chase, pt, key, median, check, pace, sunset, shot, C1, C2 } = C, n = rec.n, race = rec.kind === 'race', { tGo } = rec, tOn = rec.tOn && rec.tOn.length ? rec.tOn : [tGo - 5];
  const human = i => !!cast[i] && !cast[i].bot, seen = new Float64Array(n).fill(-60), used = [], kinds = []; let cur = null, num = -1, wStart = null, winShown = false, endAt = null, reps = [], faced = false, plans = 0;
  const film = (r, o) => { Object.assign(r, { sd: rnd() * 60, b: -1 }, o); r.w0 = o.w0 === undefined ? r.t0 : o.w0; r.w1 = r.w0 + (r.tm ? r.tm.dur : r.t1 - r.t0); if (r.on) r.m = 1; cur = r; num++; kinds.push(r.cam); if (kinds.length > 8) kinds.shift(); if (r.c) { used.push(r.c); if (used.length > 5) used.shift(); } for (const i of [r.a, r.b]) if (i >= 0) seen[i] = r.w0; return r; };
  const ago = k => { const i = kinds.lastIndexOf(k); return i < 0 ? 9 : kinds.length - i; }, done = (i, t) => rec.finishT[i] <= t || rec.outT[i] <= t + 0.3;   // done — у кадрі більше нема кого показувати: фінішував або вибув

  /* ── решітка: машини стоять, тож плани не залежать від даних із сервера ── */
  const tC = tGo - 1.15, tL = tOn[0] - 0.4; let deck = [];
  function opening(w) {
    const g = order(0), Z0 = GS(0), kp = GS(min(n, 9) / 2);
    if (w < tL - 1.6) {
      const left = tL - w, k = max(1, Math.round(left / 4.2)), t1 = k === 1 ? tL : w + left / k, o = { t0: w, t1 }; if (!deck.length) { const P = []; for (let i = 0; i < n; i++) if (human(g[i])) P.push(i); for (let i = P.length - 1; i > 0; i--) { const j = floor(rnd() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; } deck = ['heli', 'pole', ['name', P[0] === undefined ? 0 : P[0]], 'crane', ['name', P[1] === undefined ? 1 : P[1]], 'wheel', 'tele']; } const v = deck.shift();
      if (v === 'heli') return film(glide([key(0, 88, -8, 39, kp, 0.5, 0, 0.34, -0.02, 34), key(1, 70, -2, 31, kp - 6, 0.5, 0, 0.38, -0.04, 31)], w, t1, { amp: 0.0004 }), { ...o, cam: 'heli', a: -1, fs: 8 });
      if (v === 'crane') { const q = GS(min(n, 9) - 1) - 11; return film(glide([key(0, q - 7, 1.5, 7.4, GS(2), 0, 0.6, 0.42, -0.12, 33), key(1, q + 12, -2.6, 3.6, Z0, 0.5, 0.7, 0.48, -0.16, 29)], w, t1, { amp: 0.0006 }), { ...o, cam: 'crane', a: -1, fs: 6 }); }
      if (v === 'pole') return film(glide([key(0, 4.6, 5.3, 0.40, Z0 + 1.6, 3, 0.62, 0.46, -0.24, 25), key(1, 2.7, 4.5, 0.50, Z0 + 1.4, 3, 0.62, 0.40, -0.22, 24)], w, t1, { amp: 0.0008 }), { ...o, cam: 'grid', a: g[0], fs: 4 });
      if (v === 'wheel') return film(glide([key(0, Z0 + 4.3, 5.5, 0.34, Z0 + 1.9, 3.8, 0.44, 0.40, -0.10, 25), key(1, Z0 + 3.3, 5.8, 0.37, Z0 + 1.7, 3.8, 0.44, 0.34, -0.10, 22)], w, t1, { amp: 0.0007 }), { ...o, cam: 'grid', a: g[0], fs: 3.2 });
      if (v && v[0] === 'name') { const i = min(n - 1, v[1]), s = GS(i), d = GD(i), q = d > 0 ? 1 : -1; return film(glide([key(0, s + 5.0, d + 5.2 * q, 1.22, s + 0.1, d, 0.78, 0.40, -0.02, 12), key(1, s + 3.9, d + 5.5 * q, 1.16, s + 0.1, d, 0.80, 0.34, -0.02, 10.4)], w, t1, { amp: 0.00055 }), { ...o, cam: 'grid', a: g[i], fs: 2.8 }); }
      return film(glide([key(0, GS(n - 1) - 48, 1.6, 3.7, GS(5), 0, 0.5, 0.36, -0.02, 5.8), key(1, GS(n - 1) - 45, -0.8, 3.1, GS(5), 0, 0.5, 0.32, -0.02, 5.0)], w, t1, { amp: 0.00018 }), { ...o, cam: 'tele', a: -1, fs: 4, heat: 0.5 });
    }
    const tm = min(tOn[0] + 2.75, tC - 2.1);
    if (w < tm - 1) return film(glide([key(0, Z0 - 7.8, 5.0, 0.52, 0, 0.6, 6.4, 0.02, 0.44, 47), key(1, Z0 - 6.7, 4.7, 0.60, 0, 0.6, 6.4, 0.02, 0.42, 45)], w, tm, { amp: 0.0008 }), { t0: w, t1: tm, cam: 'grid', a: -1, fs: 8 });
    if (w < tC - 0.5) return film(rnd() < 0.5 ? glide([key(0, Z0 + 9.4, -3.4, 0.62, Z0 + 1.2, 3, 0.62, 0.20, -0.04, 17), key(1, Z0 + 8.6, -2.4, 0.60, Z0 + 1.2, 3, 0.62, 0.18, -0.05, 14)], w, tC, { amp: 0.0006 }) : glide([key(0, 66, 2.2, 1.0, Z0 + 1, 0.2, 0.55, 0.22, -0.06, 6.4), key(1, 65, 1.2, 0.9, Z0 + 1, 0.2, 0.55, 0.20, -0.06, 5.4)], w, tC, { amp: 0.0002 }), { t0: w, t1: tC, cam: 'grid', a: g[0], fs: 3.6, heat: 0.8 });
    const p = pt(47, T.wallL[T.idx(47)] + 0.95), t1 = tGo + 2.5; return film(aim({ x: p.x, y: 6.1, z: p.z }, w, t1, order(t1)[0], -1, { grp: g.slice(0, min(n, 6)), xc: 0.12, yc: -0.12, w: 4.5, z: 0.8, lead: 0, rum: 1, grow: 0, f0: 12, f1: 32, fill: 0.62, fillV: 0.5, sig: 0.7, amp: 0.0004 }), { t0: w, t1, cam: 'pan', a: -1, fs: 5.6 });
  }

  /* ── точка зйомки для теми: видно весь шлях, машина їде на камеру, не задалеко, точка не набридла ── */
  function spot(list, t0, t1, kerb) {
    const Q = list.map(i => path(i, t0, t1, 0.3)), out = []; for (const c of ST.cams) {
      if (c.type === P_KERB && !kerb) continue; let s = 0, bad = 0, rn = 1e9, far = 0; const m = Q[0].length;
      for (let j = 0; j < m; j++) for (let g = 0; g < Q.length; g++) { const o = Q[g][j], dx = o.x - c.x, dz = o.z - c.z, r = sqrt(dx * dx + dz * dz), ca = -(dx * o.tx + dz * o.tz) / max(r, 1); if (r < rn) rn = r; far += r; if (!c.vis[o.k]) { bad++; continue; } s += (ca > 0 ? 0.8 + 0.2 * ca : 0.8 + 0.55 * ca) * (1 - 0.85 * sm(45, 190, r)) * (0.5 + 0.5 * sm(7, 14, r)); }
      const all = m * Q.length; if (bad > all * 0.02 || rn < 4) continue; s = s / all + rnd() * 0.08 - (far / all > 85 ? 0.12 + (ago('tele') < 3 ? 0.3 : 0) : 0) + (c.type === P_WALL && ago('low') > 3 ? 0.14 : 0) - (c.type === P_ROOF ? 0.1 : 0); for (let u = 0; u < used.length; u++) { const e = used[used.length - 1 - u]; if (e === c) s -= 0.5 / (1 + u * 0.4); else if (hypot(e.x - c.x, e.z - c.z) < 60) s -= 0.22 / (1 + u); } out.push([s, c]);
    } return out.sort((a, b) => b[0] - a[0]).slice(0, 3);
  }
  const good = (r, k = 1) => { const q = check(r); return q.in > 0.95 * k && q.vis > 0.92 * k && q.near > 1.2 && q.both > 0.9 * k; };
  function pan(w, t1, a, b, o = {}, ex = {}) {
    for (const [, c] of spot(b >= 0 ? [a, b] : [a], w, t1)) { const r = Object.assign(aim(c, w, t1, a, b, { rum: 1, tight: [0.95, 1.15, 0.9, 1.22][plans % 4], amp: c.type === P_WALL ? 0.00026 : 0.00021, ...o }), { a, b, t0: w, t1, ev: ex.ev }); if (!good(r)) continue; const f = median(r.fov, r.m), cam = f < 13 ? 'tele' : c.type === P_WALL ? 'low' : 'pan'; film(r, { cam, tele: f < 17, b, c, ...ex }); return true; } return false;
  }

  const close = e => { if (!(e.by >= 0)) return false; car(e.t, e.a, C1); car(e.t, e.by, C2); return hypot(C1.x - C2.x, C1.z - C2.z) < 30; };

  /* ── камера за вибором стрімера: одна машина, доки не скажуть інше ── */
  const own = { car: -1, cam: 'tv' }, Q0 = {};
  const last = w => { const F = rec.finish; let tl = F.length ? rec.finishT[F[0]] : 0; for (const i of F) if (human(i)) tl = max(tl, rec.finishT[i]); return endAt !== null || (rec.over && (w > tl + 2.5 || rec.edge - w < 1.2)); };   // час повторів і підсумків
  const here = w => own.car >= 0 && !last(w) && rec.outT[own.car] > w + 0.3;
  function mine(w) {
    const i = own.car, c = own.cam, len = min(rec.edge - 0.55 - w, 3.4 + rnd() * 2.2), o = { t0: w, t1: w + 2.5, a: i }; plans++;
    if (c === 'tv' && len > 1.8 && pan(w, w + len, i, -1)) return cur; if (c === 'onboard') return film({ on: 'onboard', hold: true }, { ...o, cam: 'onboard' });
    if (c === 'chase') return film({ live: 'chase', hold: true }, { ...o, cam: 'chase' }); car(max(0, w), i, C1); return film({ live: 'heli', hold: c === 'heli', az: Math.atan2(-C1.tx, -C1.tz) + 0.7 * (rnd() < 0.5 ? 1 : -1) }, { ...o, cam: 'heli' });
  }
  function alive(r, t, out) {   // камера рахується щокадру з самого запису — план триває скільки завгодно без склейок
    let S = 0, d = 0, x = 0, z = 0; const i = r.a, k = 4, m = 2 * k + 1, H = r.live === 'chase' ? 0.35 : 1.2; for (let j = -k; j <= k; j++) { car(t + j * H / k, i, C1); S += C1.S / m; d += C1.d / m; x += C1.x / m; z += C1.z / m; } car(t, i, C1); out.roll = 0;
    if (r.live === 'chase') { C.trk(S - 8.4, d * 0.88, Q0); out.x = Q0.x; out.y = 2.65; out.z = Q0.z; out.lx = C1.x; out.ly = 0.95; out.lz = C1.z; out.fov = 41; out.near = 0.3; out.fstop = 9; }
    else { const u = r.az + 0.05 * (t - r.t0); out.x = x + Math.sin(u) * 33; out.y = 78; out.z = z + Math.cos(u) * 33; out.lx = C1.x * 0.8 + x * 0.2; out.ly = 0.4; out.lz = C1.z * 0.8 + z * 0.2; out.fov = 18; out.near = 1; out.fstop = 7; }
    out.dist = hypot(out.x - out.lx, out.y - out.ly, out.z - out.lz); return out;
  }
  function watch(i, cam) { if (cam) own.cam = cam; own.car = i >= 0 && i < n ? i : -1; if (cur && !cur.replay && !cur.sunset) cur = null; }

  /* ── вибір наступного плану з миті w; запис відомий до edge ── */
  function next(w) {
    if (here(w)) return mine(w); if (own.car >= 0 && !last(w)) own.car = -1;
    plans++; const edge = rec.edge, H = edge - w, F = rec.finish;
    if (race && w < tC + 0.6) return opening(w);
    if (rec.over || endAt !== null) { let tl = F.length ? rec.finishT[F[0]] : 0; for (const i of F) if (human(i)) tl = max(tl, rec.finishT[i]); if (endAt !== null || w > tl + 2.5 || H < 1.2) return ending(w); }
    if (H < 2.2) { const O = order(max(0, edge)), i = O.find(q => human(q) && !done(q, w)) ?? O[0]; return film({ on: rnd() < 0.5 ? 'onboard' : 'back' }, { t0: w, t1: w + 2.5, cam: 'onboard', a: i }); }          // даних обмаль — камера на машині ні від чого не залежить
    if (race && w < tGo + 4) { const O = order(w + 1), i = O.find((q, k) => k > 2 && human(q)) ?? O[0]; return film({ on: O.indexOf(i) > 2 ? 'onboard' : 'back' }, { t0: w, t1: min(edge - 0.5, w + 2.4), cam: 'onboard', a: i }); }

    // фініш: перший із людей (і перший узагалі). Видно його за кілька секунд наперед
    const WN = F.includes(rec.winner) ? rec.winner : undefined, soon = i => (car(edge, i, C1), C1.S > rec.laps * T.L - 200), O9 = order(edge), wait = WN === undefined ? O9.some(i => human(i) && !done(i, edge) && soon(i)) : rec.finishT[WN] + 1.3 > edge;   // за ботом одразу фінішує людина — чекаємо на неї
    for (const i of [WN, wait ? undefined : F[0]]) { if (i === undefined) continue; const tf = rec.finishT[i], t1 = tf + 1.3; if (tf < w + 0.5 || t1 > edge) continue; car(tf, i, C1); const sd = C1.d >= 0 ? 1 : -1, bn = F.find(q => q !== i && abs(rec.finishT[q] - tf) < 0.35), b = bn === undefined ? -1 : bn;
      for (const [s0, y, q] of [[12, 0.6, sd], [-13, 0.95, -sd], [16, 2.2, -sd]]) { const wl = (q > 0 ? T.wallL : T.wallR)[T.idx(((s0 % T.L) + T.L) % T.L)] - 0.75, p = pt(s0, q * wl), r = Object.assign(aim({ x: p.x, y, z: p.z }, w, t1, i, b, { rum: 1, f0: 5, f1: 42, fill: 0.4, fillV: 0.33, w: 9, z: 0.65, lim: 0.18, xc: 0.12, yc: -0.16, lead: 0.02, amp: 0.0004, sig: 0.4, split: tf - 0.3 }), { a: i, b, t0: w, t1 }); if (good(r, 0.97)) return film(r, { cam: 'finish', b, fs: 5.6 }); } }
    const hw = WN; if (race && hw !== undefined && !faced && w >= rec.finishT[hw] + 0.8) { faced = true; return film({ on: 'face' }, { t0: w, t1: min(edge - 0.3, w + 3.4), cam: 'winner', a: hw }); }

    let run = race && wait && F.length ? F[0] : -1; if (race && run < 0) { const O = order(edge); for (const i of [O.find(q => !done(q, edge)), O.find(q => human(q) && !done(q, edge))]) if (i !== undefined) { car(edge, i, C1); if (C1.S > rec.laps * T.L - 330) run = i; } }       // хтось важливий підходить до лінії — не засиджуємось, щоб фініш потрапив у свій план
    const lim = min(edge - 0.55, run >= 0 ? max(w + 1.8, edge - 1.4) : 1e9), len = min(lim - w, 3.3 + rnd() * 2), tm = w + len * 0.5, O = order(tm), P = O.filter(i => !done(i, w)), A = [];
    if (!P.length) P.push(...O); const age = i => sm(12, 70, w - seen[i]) * (human(i) ? 0.55 : 0.12), who = i => (human(i) ? 1 : 0.55);
    for (let k = 0; k < P.length; k++) { const i = P[k], pos = O.indexOf(i), wp = WP[pos] || 0.32; A.push({ v: wp * 0.45 * who(i) + age(i) + (k ? 0 : 0.12), a: i, b: -1, t1: w + len }); if (k) { const h = P[k - 1]; car(tm, h, C1); car(tm, i, C2); const g = C1.S - C2.S; if (g < 46) A.push({ v: (wp + 0.15) * (1 - 0.65 * sm(9, 46, g)) * max(who(i), who(h) * 0.95) * (human(i) && human(h) ? 1.25 : 1) + 0.7 * max(age(i), age(h)), a: h, b: i, t1: w + len, g }); } }
    for (const e of rec.events) { if (e.t < w + 0.9 || e.t + 1.1 > lim || (e.type !== 'overtake' && e.type !== 'lead') || !(e.b >= 0)) continue; const pos = e.pos || 9; A.push({ v: 0.55 + (WP[pos - 1] || 0.32) * 1.3 * max(who(e.a), who(e.b)), a: e.a, b: e.b, t1: max(e.t + 1.2, min(lim, w + 3)), ev: { k: 'pass', t: e.t, a: 0.8, b: 0.7 } }); }
    for (const e of rec.events) if (e.type === 'crash' && e.t > w + 0.8 && e.t + 1.1 < lim) A.push({ v: 1.5 * max(who(e.a), e.by >= 0 ? who(e.by) : 0), a: e.a, b: close(e) ? e.by : -1, t1: min(lim, e.t + 2.3), ev: { k: 'crash', t: e.t, a: 0.9, b: 1.2 } });   // аварія — головна подія: знімаємо її завчасно
    A.sort((x, y) => y.v - x.v); const trk = min(ago('onboard'), ago('rear'), ago('chase'), ago('heli'));
    // кожен четвертий-п'ятий план — рухома камера: з борту, за машиною або з гелікоптера
    if (!A[0].ev && trk > (ago('tele') < 2 ? 1 : 2) && rnd() < 0.85) { const q = A[0], t1 = q.t1, r = rnd();
      if (ago('heli') > 6 && r < 0.4) { const G = P.slice(0, min(P.length, 5)).filter((i, k, L0) => { car(tm, i, C1); car(tm, L0[0], C2); return C2.S - C1.S < 110; }), h = heli(w, t1, q.a, q.b, G.length > 2 ? { grp: G, R: 125, h: 74, fill: 0.5 } : { fill: 0.4 }); Object.assign(h, { a: q.a, b: -1, t0: w, t1 }); if (good(h, 0.95)) return film(h, { cam: 'heli' }); }
      if (q.b >= 0 && q.g > 7) { car(tm, q.b, C1); if (r < 0.7) return film({ on: 'onboard' }, { t0: w, t1, cam: 'onboard', a: q.b, b: q.a }); return film({ on: 'back' }, { t0: w, t1, cam: 'rear', a: q.a, b: q.b }); }
      const c = Object.assign(chase(w, t1, q.a, -1), { a: q.a, b: -1, t0: w, t1 }); if (good(c, 0.95)) return film(c, { cam: 'chase' }); }
    for (const q of A.slice(0, 4)) if (pan(w, q.t1, q.a, q.b, {}, q.ev ? { ev: q.ev } : {})) return cur;
    const q = A[0], h = Object.assign(heli(w, q.t1, q.a, -1, { R: 80, h: 46, fill: 0.26 }), { a: q.a, b: -1, t0: w, t1: q.t1 }); if (good(h, 0.9)) return film(h, { cam: 'heli' }); return film({ on: 'onboard' }, { t0: w, t1: q.t1, cam: 'onboard', a: q.a });
  }

  /* ── після фінішу: повтор аварії й вирішального обгону → підсумки → спокійна панорама ── */
  function ending(w) {
    if (endAt === null) { endAt = w; const win = rec.winner ?? -1, late = e => 0.6 + 0.4 * e.t / max(1, rec.edge), ok = e => e.t > tGo + 3 && e.t + 1.5 < rec.edge, top = (L, k) => L.sort((x, y) => y[0] - x[0]).slice(0, k);
      reps = [top(rec.events.filter(e => e.type === 'crash' && ok(e)).map(e => [(human(e.a) ? 1.5 : 0.7) * (e.by >= 0 && human(e.by) ? 2 : 1) * (e.by === win ? 1.5 : 1) * late(e), e, 'crash']), 4),
        top(rec.events.filter(e => (e.type === 'overtake' || e.type === 'lead') && e.b >= 0 && ok(e)).map(e => [(WP[(e.pos || 9) - 1] || 0.3) * (human(e.a) ? 1.5 : 0.7) * (e.a === win ? 1.7 : 1) * late(e), e, 'pass']), 5)]; }
    while (reps.length) for (const [, e, k] of reps.shift()) { const two = k === 'pass' || close(e), eb = k === 'pass' ? e.b : two ? e.by : -1, a = e.t - 1.75, b = e.t + (k === 'pass' ? 1.3 : 1.9);
      for (const [, c] of spot(two ? [e.a, eb] : [e.a], a, b)) { const r = Object.assign(aim(c, a, b, e.a, eb, { rum: 1, tight: 0.9 }), { a: e.a, b: eb, t0: a, t1: b, ev: { k, t: e.t, a: 1, b: 0.9 } }); if (good(r)) return film(r, { cam: 'pan', b: eb, w0: w, replay: true, tm: pace(a, k === 'pass' ? [[1.0, 0.75], [1.35, 0.34], [0.7, 0.7]] : [[1.1, 0.75], [1.6, 0.3], [0.95, 0.7]]), c }); } }
    const a = pt(150, -20); return film({ sunset: true, x: a.x, y: 42, z: a.z }, { cam: 'heli', a: -1, t0: w, t1: 1e9, results: true, fs: 8 });
  }

  // запис знає про подію за мить до того, як її видно на екрані: коли посеред звичайного плану з'являється обгін чи аварія — переходимо туди завчасно, а не дізнаємось після.
  // Без цього короткий запас ефіру пропускає майже всі обгони: на початку плану їх ще не було
  // Аварія важливіша за обгін: заради неї лишаємо й план обгону
  const tried = new Set(), LEAD = 1.05;
  function urgent(w) {
    const pass = cur && cur.ev && cur.ev.k === 'pass'; if (!race || !cur || (cur.ev && !pass) || cur.replay || cur.results || cur.sunset || w < tGo + 4 || w - cur.w0 < 0.8 || here(w) || endAt !== null || rec.finish.length) return false; const E = rec.events, lim = rec.edge - 1.65;
    for (let k = E.length - 1; k >= 0 && E[k].t > w + LEAD; k--) { const e = E[k], hit = e.type === 'crash'; if (!hit && ((e.type !== 'overtake' && e.type !== 'lead') || !(e.b >= 0) || (e.pos || 9) > 8) || e.t > lim || tried.has(e) || (!hit && (pass || w - cur.w0 < 1.3))) continue; if (!human(e.a) && !(e.b >= 0 && human(e.b)) && !(e.by >= 0 && human(e.by)) && (e.pos || 9) > 3) continue;
      const f = i => i >= 0 && (cur.a === i || cur.b === i); if (e.t < cur.w1 - 0.6 && (hit ? f(e.a) : f(e.a) && f(e.b))) continue; tried.add(e); return true; }
    return false;
  }
  function at(w, out = {}) {
    C.sync(); if (wStart === null) wStart = w; if (cur && cur.hold && w >= cur.w1 && cur.a === own.car && here(w)) cur.w1 = w + 1; if (!cur || w >= cur.w1 || w < cur.w0 - 0.5 || urgent(w)) next(w); const r = cur, u = w - r.w0; let t = w, rate = 1; if (r.tm) { const x = cl(u * 120, 0, r.tm.A.length - 1.001), i = x | 0; t = r.tm.A[i] + (r.tm.A[i + 1] - r.tm.A[i]) * (x - i); rate = max(0.02, (r.tm.A[i + 1] - r.tm.A[i]) * 120); } else if (rec.edge > 0) t = min(w, max(0, rec.edge - 0.02));
    out.w = w; out.t = t; out.rate = rate; out.slow = rate < 0.97; out.replay = !!r.replay; out.results = !!r.results; out.over = !!r.results && u > RESULTS; out.shot = num; out.cut = u < 1 / 60; out.cam = r.cam; out.focus = r.a; out.other = r.b; out.tele = !!r.tele; out.fade = 1 - sm(0, 0.7, w - wStart); out.exposure = 0; out.heat = 0;
    if (r.sunset) return sunset(r, u % 600, out); if (r.live) return alive(r, t, out); return shot(r, t, out);
  }
  return { at, watch, get watching() { return own; }, shots: [], get plan() { return cur; } };
}
