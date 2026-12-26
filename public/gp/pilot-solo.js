/* ══════════════════════════════════════════════════════════════
   pilot-solo.js — заїзд без сервера: ?solo=1&bots=5&laps=3 (спробувати кермування) і перевірки мережі в node.
   Той самий протокол, що й у ws-gp.js, лише коротше: одна кімната, без кодів і ведучого. Сторінка різниці не бачить.

   createLocal(T, D, { createBot, cast, laps, seats, now, t0, … }) → { update(), join(i, f), recv(i, data), C, H }
     seats — номери машин, за якими люди (решта — боти); f(рядок | ArrayBuffer) — що «прийшло» гравцеві; recv — що він надіслав
     now() — годинник «сервера», мс; update() — порахувати все до цієї миті
   ══════════════════════════════════════════════════════════════ */
import { createCrash, dmgByte } from './drive.js';
const { min, max, floor, round } = Math, PI2 = Math.PI * 2, CAR = 19, AHEAD = 9, BEHIND = 75, LOST = 180, GRACE = 30, COOL = 20;
const cl = (x, a, b) => x < a ? a : x > b ? b : x;
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

export function createLocal(T, D, { createBot, cast, laps = 3, seed = 1, seats = [0], now, id = 1, t0 = 0, tOn = [360, 420, 480, 540, 600], tGo = 700, spy = null }) {
  const n = cast.length, SZ = D.SZ, IN = D.IN || 6, HZ = D.HZ || 60, L = T.L, R = rng(seed);
  const C = cast.map((_, i) => { const man = seats.includes(i); return { i, man, car: D.spawn(i, { go: tGo, laps }), own: false, bot: createBot(D, man ? { seed: 900 + i, skill: 0.5, pace: 0.85 } : { seed: seed * 31 + i, skill: 0.2 + 0.7 * R() }), cool: null, o: { i, S: 0, d: 0, v: 0, bot: !man }, m: new Map(), hi: 0, at: 0, sync: -1e9, dirty: false, best: 0, out: null, ready: false, us: 0, pos: i + 1, live: true, ai: true, gone: false, dd: false, by: -1, byT: -1e9, chk: false }; });
  const CR = createCrash(D, n), hot = {}; let outs = 0, noHum = 0;
  const q = {}, B = new Uint8Array(IN), W = new Float64Array(SZ), ev = [], fins = [], times = new Array(n).fill(null); let H = -1e9, nS = 0, flag = 0, over = false, best = null, lead = 0, lapN = 1, order = C.map(c => c.i), stop = 0, dead = false;
  const tell = (c, o) => { if (c.out) c.out(JSON.stringify(o)); }, say = o => C.forEach(c => tell(c, o));
  const others = c => { const a = []; for (const x of C) if (x !== c && !x.gone) { x.o.S = x.car.S + x.car.v * (c.car.tick - x.car.tick) / HZ; x.o.d = x.car.d; x.o.v = x.car.v; a.push(x.o); } return a; };
  const blame = c => (c.by >= 0 && c.car.tick - c.byT < 360 ? c.by : undefined);
  function bump(p, q, vn, k) { p.chk = q.chk = true; if (vn < 2.5) return; if (vn > 4) { p.by = q.i; q.by = p.i; p.byT = q.byT = k; } const x = p.i * n + q.i; if (k - (hot[x] ?? -99) < 72) return; hot[x] = k; const f = p.car.S < q.car.S; ev.push({ t: k / HZ, type: 'contact', a: f ? p.i : q.i, b: f ? q.i : p.i, q: Math.round(vn * 100) / 100 }); }
  function step(c, u) {
    const a = c.car, x0 = a.cross; D.step(a, u); c.us = u.steer; CR.put(c.i, a); if (spy) spy(c.i, a);
    if (a.dead > 0 && !c.dd) { c.dd = true; ev.push({ t: a.tick / HZ, type: 'crash', a: c.i, by: blame(c), pos: c.pos }); } if (a.out > 0 && !c.gone) { c.gone = true; outs++; ev.push({ t: a.tick / HZ, type: 'out', a: c.i, by: c.dd ? blame(c) : undefined, why: c.dd ? 'crash' : 'idle', k: C.filter(x => !x.gone && !(x.car.fin > 0)).length, pos: c.pos }); if (!noHum && c.man && !C.some(x => x.man && !x.gone && !(x.car.fin > 0)) && !fins.some(i => C[i].man)) noHum = H; } if (a.cross === x0) return;
    const m = floor(a.top / L), time = a.lapT / HZ, t = a.cross / HZ, b = !c.best || time < c.best; if (b) c.best = time; ev.push({ t, type: 'laptime', a: c.i, lap: m, time, best: b });
    if ((m > 1 || laps < 2) && (!best || time < best.t)) { best = { i: c.i, t: time, lap: m }; if (laps > 1) ev.push({ t, type: 'fastest', a: c.i, time, lap: m }); }
    if (m < laps) { if (m >= lapN) { lapN = m + 1; ev.push({ t, type: lapN === laps ? 'final' : 'lap', a: c.i, k: lapN }); } return; }
    times[c.i] = t; ev.push({ t, type: 'finish', a: c.i, pos: fins.push(c.i) }); if (!flag) { flag = t; ev.push({ t, type: 'flag', a: c.i }); }
  }
  function auto(c) { const a = c.car; if (c.gone) { q.steer = q.thr = q.brk = q.tow = q.push = q.hold = q.reset = q.ers = q.stab = 0; } else if (a.tick < tGo && c.man) { q.steer = q.thr = q.tow = q.push = q.hold = q.reset = 0; q.brk = 15; } else (over || a.fin > 0 ? c.cool || (c.cool = createBot(D, { seed: 70 + c.i, skill: 0.5, pace: 0.6 })) : c.bot).drive(a, others(c), q); step(c, q); }
  function wheel(c) { if (c.car.fin > 0 || c.gone || over) return; c.own = true; c.hi = c.car.tick; c.m.clear(); c.at = max(H, 0); c.dirty = true; c.sync = -1e9; }
  function release(c, why) { if (!c.own) return; c.own = false; tell(c, { t: 'auto', on: true, tick: c.car.tick, why }); }
  function drive(c) {
    if (H - c.at > LOST) { release(c, 'lost'); return; } let got = 0; const a = c.car;
    while (a.tick <= H + AHEAD) { const k = a.tick, u = c.m.get(k); if (u) { c.m.delete(k); D.unpack(u, 0, q); step(c, q); got++; } else if (c.hi > k || k < H - BEHIND) { auto(c); c.dirty = true; } else break; if (a.fin > 0 || a.out > 0) { release(c, a.fin > 0 ? 'fin' : 'out'); return; } }
    if (c.dirty && (got || c.sync < -1e8 || H - c.sync > 60)) { c.dirty = false; c.sync = H; tell(c, { t: 'resync', tick: a.tick, now: now(), st: [...D.save(a, W, 0)] }); }
  }
  function snap() {
    let ref = max(0, H); nS++; for (const c of C) if (c.car.tick > ref) ref = c.car.tick;
    for (const c of C) {
      if (!c.out || !c.ready) continue; const r2 = x => (x.car.x - c.car.x) ** 2 + (x.car.z - c.car.z) ** 2, a = C.filter(x => x !== c).sort((p, r) => r2(p) - r2(r)).filter((x, p) => p < 7 || (x.i + nS) % 3 === 0); if (!c.own) a.push(c);
      const b = new DataView(new ArrayBuffer(6 + a.length * CAR)); b.setUint8(0, 1); b.setUint32(1, ref, true); b.setUint8(5, a.length); let p = 6;
      for (const x of a) { const w = x.car, y = w.yaw / PI2; b.setUint8(p, x.i); b.setUint8(p + 1, min(255, ref - w.tick)); b.setInt16(p + 2, round(w.x * 50), true); b.setInt16(p + 4, round(w.z * 50), true); b.setUint16(p + 6, round((y - floor(y)) * 65536) & 65535, true); b.setInt16(p + 8, round(w.vx * 300), true); b.setInt16(p + 10, round(w.vz * 300), true); b.setInt16(p + 12, cl(round(w.r * 8000), -32767, 32767), true); b.setInt8(p + 14, x.us); b.setUint8(p + 15, round(w.thr * 15) << 4 | round(w.brk * 15)); b.setUint8(p + 16, w.flg & 255); b.setUint8(p + 17, w.lap & 127 | (w.out > 0 ? 128 : 0)); b.setUint8(p + 18, dmgByte(w)); p += CAR; }
      c.out(b.buffer); if (c.own && H >= 0 && ((nS + c.i) % 8 === 0 || c.chk)) { c.chk = false; const z = new DataView(new ArrayBuffer(5 + SZ * 8)); D.save(c.car, W, 0); z.setUint8(0, 4); z.setUint32(1, c.car.tick, true); for (let k = 0; k < SZ; k++) z.setFloat64(5 + k * 8, W[k], true); c.out(z.buffer); }
    }
  }
  function places() {   // обгони й лідер — просто за дистанцією, із запасом у метр
    const key = i => { const f = fins.indexOf(i); return f >= 0 ? 1e9 - f : C[i].gone ? C[i].car.S - 1e7 : C[i].car.S; }, o = order.slice(); for (let p = 1; p < n; p++) { const i = o[p]; let k = p - 1; while (k >= 0 && key(o[k]) + 1 < key(i)) { o[k + 1] = o[k]; k--; } o[k + 1] = i; }
    for (let p = 0; p < n; p++) { const i = o[p], c = C[i]; if (p + 1 < c.pos && H > tGo + 60 && !C[order[p]].gone) ev.push({ t: H / HZ, type: 'overtake', a: i, b: order[p], pos: p + 1 }); c.pos = p + 1; } if (o[0] !== lead) { lead = o[0]; if (H > tGo + 60) ev.push({ t: H / HZ, type: 'lead', a: lead }); } order = o;
  }
  function result() { over = true; stop = H + COOL * HZ; const ord = [...fins, ...order.filter(i => !fins.includes(i))]; say({ t: 'ev', e: ev.splice(0) }); say({ t: 'result', order: ord, times, best, winner: ord.find(i => C[i].man && !C[i].gone) ?? null, laps }); for (const c of C) release(c, 'over'); }
  function update() {
    if (dead) return; const to = floor((now() - t0) * HZ / 1000); if (H < -1e8) H = to - 1; if (to - H > 900) H = to - 900;                                    // сторінка спала
    while (H < to) {
      H++; if (H >= -AHEAD) for (const c of C) if (c.own) drive(c); if (H <= 0) continue; for (const c of C) if (!c.own) while (c.car.tick < H) auto(c); for (const c of C) c.ai = !c.own; CR.run(C, bump);
      if (H % 12 === 0) places(); if (H % 4 === 0) { snap(); if (ev.length) say({ t: 'ev', e: ev.splice(0) }); } if (!over && fins.length && (fins.length + outs >= n || H / HZ > flag + GRACE) || !over && ((noHum && H > noHum + 6 * HZ) || outs >= n)) result(); if (stop && H >= stop) { dead = true; say({ t: 'end', f: H >> 1 }); return; }
    }
  }
  const hello = c => { tell(c, { t: 'seat', i: c.i, cast }); tell(c, { t: 'session', id, kind: 'race', t0, laps, tOn, tGo, cast, you: c.i, now: now() }); if (c.ready) wheel(c); };
  return { C, update, get H() { return H; }, get over() { return over; }, get dead() { return dead; }, join(i, f) { C[i].out = f; hello(C[i]); }, stop() { dead = true; },
    recv(i, d) {
      const c = C[i]; if (typeof d === 'string') { const m = JSON.parse(d); if (m.t === 'ping') tell(c, { t: 'pong', c: m.c, s: now() }); else if (m.t === 'load') { const was = c.ready; c.ready = m.p >= 100; if (c.ready && !was) wheel(c); } else if (m.t === 'sync') hello(c); return; }
      const b = d instanceof Uint8Array ? d : new Uint8Array(d); if (b[0] !== 2 || !c.ready || c.car.fin > 0 || c.gone || over) return; const k0 = new DataView(b.buffer, b.byteOffset).getUint32(1, true), k9 = floor((now() - t0) * HZ / 1000);
      if (!c.own) { if (k0 + b[5] < k9 - BEHIND || H - c.sync < 60) return; wheel(c); } for (let j = 0; j < b[5]; j++) { const k = k0 + j; if (k < c.car.tick || k > k9 + 120) continue; c.m.set(k, b.slice(6 + j * IN, 6 + (j + 1) * IN)); if (k >= c.hi) c.hi = k + 1; } c.at = k9;
    } };
}
