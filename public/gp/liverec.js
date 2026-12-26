/* ══════════════════════════════════════════════════════════════
   liverec.js — запис гонки, що росте наживо. Поля й розкладка — ті самі, що в записі sim.js (rec.S[f · n + i] …), тож графіка,
   режисер, звук і ефекти не знають різниці: просто rec.frames, rec.events, rec.finish збільшуються, доки люди їдуть.

   createLiveRec(T, { n, laps, kind, tOn, tGo, hz, cap, base }) → rec
     rec.packet(DataView, зсув, k) — кадр із сервера (формат FR, CONTRACT3) · rec.push(k, i => стан) — кадр зі станів машин
     rec.addEvents([…]) · rec.setResult({ order, times, best }) · rec.at(t, i, out) · rec.orderAt(t, out)
   Ознаки: live, kind ('race' | 'practice'), over (підсумок остаточний), edge (остання відома мить, с), base (кадр сервера, з якого почато відлік).
   Час t — секунди від нульового такту гонки (base = 0). DOM не потрібен.
   ══════════════════════════════════════════════════════════════ */
import { dmgByte, dmgRead } from './drive.js';
const PI2 = Math.PI * 2, { min, max, abs, floor } = Math, JUMP = 7;           // JUMP — стрибок місця за кадр, м: машину повернули на трасу, між кадрами не ведемо
const cl = (x, a, b) => x < a ? a : x > b ? b : x, sm = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, wrap = a => a - PI2 * Math.round(a / PI2);
export const FADE = 1.1;                                                       // с: стільки тане машина, що вибула
export const FR = 19;                                                          // байтів на машину в кадрі ефіру

export function createLiveRec(T, { n, laps = 3, kind = 'race', tOn = [], tGo = 0, hz = 30, cap = 0, base = 0, seed = 1 } = {}) {
  cap = cap || Math.ceil((kind === 'race' ? 90 + laps * 85 : 900) * hz); const Z = cap * n, F4 = () => new Float32Array(Z), U1 = () => new Uint8Array(Z), L = T.L, dt = 1 / hz;
  const S = F4(), D = F4(), V = F4(), A = F4(), K = F4(), YAW = F4(), STEER = F4(), THR = F4(), BRK = F4(), RPM = F4(), VS = F4(), VD = F4(), GAP = F4(), INT = F4(), GEAR = U1(), FLG = U1(), POS = U1(), DMG = U1(), ALL = [S, D, V, A, K, YAW, STEER, THR, BRK, RPM, GEAR, FLG, POS, DMG, GAP, INT];
  const rec = { live: true, over: false, kind, n, laps, seed, L, hz, cap, base, frames: 0, tOn, tGo, events: [], finish: [], finishT: new Float64Array(n).fill(Infinity), outT: new Float64Array(n).fill(Infinity), best: null, lapBest: new Float64Array(n).fill(Infinity),
    S, D, V, A, K, YAW, STEER, THR, BRK, RPM, GEAR, FLG, POS, DMG, VS, VD, GAP, INT, get edge() { return (rec.frames - 1) / hz; }, get dur() { return max(0, (rec.frames - 1) / hz); }, get full() { return rec.frames >= cap; } };

  // швидкості вздовж і впоперек — різницями з координат (через стрибок не рахуємо)
  const vel = f => { const F = rec.frames, a = f > 0 ? f - 1 : 0, c = f + 1 < F ? f + 1 : f, o = f * n; for (let i = 0; i < n; i++) { let p = a * n + i, q = c * n + i; const m = o + i; if (abs(S[m] - S[p]) > JUMP) p = m; if (abs(S[q] - S[m]) > JUMP) q = m; const k = (q - p) / n; VS[m] = k ? (S[q] - S[p]) * hz / k : V[m]; VD[m] = k ? (D[q] - D[p]) * hz / k : 0; } };
  // відставання в секундах: коли машина попереду проїжджала те саме місце
  const od = new Int32Array(n), when = (j, x, f) => { let a = 0, b = f; if (S[b * n + j] <= x) return f; if (S[j] > x) return -1; while (b - a > 1) { const m = (a + b) >> 1; if (S[m * n + j] < x) a = m; else b = m; } const u = S[a * n + j], v = S[b * n + j]; return a + (v > u ? (x - u) / (v - u) : 0); };
  const gap = (i, j, f) => { const o = f * n, d = S[o + j] - S[o + i], q = max(0, d) / max(V[o + i], 14), k = sm(60, 320, S[o + i]); if (d < 1.2 || k <= 0) return q; const x = when(j, S[o + i], f); return x < 0 ? q : max(0, q + ((f - x) * dt - q) * k); };
  const places = f => {   // POS приходить із сервера; 0 — рахуємо самі
    const o = f * n; if (!POS[o]) { for (let i = 0; i < n; i++) { let p = i - 1; const x = S[o + i]; while (p >= 0 && S[o + od[p]] < x) { od[p + 1] = od[p]; p--; } od[p + 1] = i; } for (let p = 0; p < n; p++) POS[o + od[p]] = p + 1; } else for (let i = 0; i < n; i++) od[cl(POS[o + i] - 1, 0, n - 1)] = i;
    GAP[o + od[0]] = INT[o + od[0]] = 0; for (let p = 1; p < n; p++) { const i = od[p], a = od[p - 1], l = od[0], fi = rec.finishT[i], fl = rec.finishT[l], fa = rec.finishT[a], t = f * dt; if (fi <= t) { INT[o + i] = max(0, fi - fa); GAP[o + i] = max(0, fi - fl); } else { INT[o + i] = gap(i, a, f); GAP[o + i] = max(INT[o + i], l === a ? INT[o + i] : gap(i, l, f)); } }
  };
  // кадр f уже в масивах: заповнити пропуск перед ним і дорахувати похідні
  const close = f => {
    const F = rec.frames, g = F - 1; if (f > F) { const c = f * n; for (let q = F; q < f; q++) for (let i = 0; i < n; i++) { const m = q * n + i, z = c + i; if (g < 0) for (const B of ALL) B[m] = B[z]; else { const a = g * n + i, u = (q - g) / (f - g); for (const B of ALL) B[m] = B === GEAR || B === FLG || B === POS || B === DMG || B === YAW ? B[u < 0.5 ? a : z] : B[a] + (B[z] - B[a]) * u; } } }
    rec.frames = f + 1; for (let q = max(0, F - 1); q <= f; q++) vel(q); if (n > 1) places(f);
  };
  const ok = k => { const f = k - base; return f >= rec.frames && f < cap ? f : -1; };

  rec.packet = (dv, off, m, k) => {
    const f = ok(k); if (f < 0) return false; const o = f * n;
    for (let i = 0; i < min(m, n); i++, off += FR) { const q = o + i, tb = dv.getUint8(off + 13); S[q] = dv.getInt32(off, true) / 1000; D[q] = dv.getInt16(off + 4, true) / 800; V[q] = dv.getUint16(off + 6, true) / 500; YAW[q] = dv.getInt16(off + 8, true) / 10000; A[q] = dv.getInt8(off + 10) / 2; K[q] = dv.getInt8(off + 11) / 2; STEER[q] = dv.getInt8(off + 12) / 250; THR[q] = (tb >> 4) / 15; BRK[q] = (tb & 15) / 15; RPM[q] = dv.getUint8(off + 14) / 255; GEAR[q] = dv.getUint8(off + 15); FLG[q] = dv.getUint8(off + 16); POS[q] = dv.getUint8(off + 17) & 127; if (dv.getUint8(off + 17) & 128 && rec.outT[i] === Infinity) rec.outT[i] = f / hz; DMG[q] = dv.getUint8(off + 18); }
    close(f); return true;
  };
  // стани машин (поля drive.js): S, d, v, a, k, yaw, steer, thr, brk, rpm, gear, flg
  rec.push = (k, get) => { const f = ok(k); if (f < 0) return false; const o = f * n; for (let i = 0; i < n; i++) { const c = get(i), q = o + i; S[q] = c.S; D[q] = c.d; V[q] = c.v; A[q] = c.a || 0; K[q] = c.k || 0; YAW[q] = wrap(c.yaw - T.psi[T.idx(((c.S % L) + L) % L)]); STEER[q] = c.steer || 0; THR[q] = c.thr || 0; BRK[q] = c.brk || 0; RPM[q] = c.rpm || 0; GEAR[q] = c.gear || 0; FLG[q] = c.flg || 0; POS[q] = 0; DMG[q] = c.dF > 0 || c.dS > 0 ? dmgByte(c) : 0; } close(f); return true; };

  rec.addEvents = list => { for (const e of list) { if (!(e && isFinite(e.t))) continue; const E = rec.events; let p = E.length; while (p && E[p - 1].t > e.t) p--; E.splice(p, 0, e); if (e.type === 'finish' && e.a >= 0 && !rec.over && !rec.finish.includes(e.a)) { rec.finish.push(e.a); rec.finishT[e.a] = e.t; rec.finish.sort((a, b) => rec.finishT[a] - rec.finishT[b]); } if (e.type === 'out' && e.a >= 0 && e.a < n) rec.outT[e.a] = min(rec.outT[e.a], e.t); if (e.type === 'winner' && e.a >= 0) rec.winner = e.a; if (e.type === 'fastest') rec.best = { car: e.a, lap: e.lap, t: e.time }; if (e.time > 0 && e.a >= 0 && (e.type === 'laptime' || e.type === 'fastest')) rec.lapBest[e.a] = min(rec.lapBest[e.a], e.time); } };
  // order — усі машини за місцями; times — час фінішу (с від нульового такту) або null
  rec.setResult = ({ order = [], times = [], best = null, winner = null }) => { rec.order = order.slice(); rec.finish = order.filter(i => times[i] > 0); for (let i = 0; i < n; i++) rec.finishT[i] = times[i] > 0 ? times[i] : Infinity; if (best) rec.best = { car: best.i, lap: best.lap || 0, t: best.t }; rec.winner = winner; rec.over = true; };

  // положення — кубічна крива зі справжніми швидкостями, решта — лінійно
  rec.at = (t, i, o = {}) => {
    const F = rec.frames; if (!F) return Object.assign(o, { S: 0, s: 0, d: 0, v: 0, a: 0, k: 0, psi: T.psi[0], x: T.x[0], z: T.z[0], beta: 0, yawRel: 0, yaw: T.psi[0], steer: 0, thr: 0, brk: 0, rpm: 0, gear: 0, pos: i + 1, gap: 0, int: 0, flg: 0, pull: 1, dF: 0, dS: 0, dead: false, fade: 1, lap: 1 });
    const x = t > 0 ? min(t * hz, F - 1) : 0, f = min(x | 0, max(0, F - 2)), a = f * n + i, c = F > 1 ? a + n : a; let u = x - f; if (abs(S[c] - S[a]) > JUMP) u = u < 0.5 ? 0 : 1;
    const u2 = u * u, u3 = u2 * u, h01 = 3 * u2 - 2 * u3, h10 = (u3 - 2 * u2 + u) * dt, h11 = (u3 - u2) * dt, g10 = 3 * u2 - 4 * u + 1, g11 = 3 * u2 - 2 * u, g01 = 6 * (u - u2) * hz, dS = S[c] - S[a], dD = D[c] - D[a];
    const q = S[a] + h01 * dS + h10 * VS[a] + h11 * VS[c], d = D[a] + h01 * dD + h10 * VD[a] + h11 * VD[c], vs = u === 0 ? VS[a] : u === 1 ? VS[c] : g01 * dS + g10 * VS[a] + g11 * VS[c], vd = u === 0 ? VD[a] : u === 1 ? VD[c] : g01 * dD + g10 * VD[a] + g11 * VD[c];
    let m = q % L; if (m < 0) m += L; const y = m / T.ds; let j = y | 0; if (j >= T.N) j = T.N - 1; const k = j + 1 === T.N ? 0 : j + 1, z = y - j, z2 = z * z, z3 = z2 * z, w1 = 3 * z2 - 2 * z3, w0 = 1 - w1, e0 = (z3 - 2 * z2 + z) * T.ds, e1 = (z3 - z2) * T.ds;
    const psi = T.psi[j] + wrap(T.psi[k] - T.psi[j]) * z, kap = T.kap[j] + (T.kap[k] - T.kap[j]) * z, li = B => B[a] + (B[c] - B[a]) * u, yr = YAW[a] + wrap(YAW[c] - YAW[a]) * u, mo = vs > 0.4 ? Math.atan2(vd, vs * (1 - kap * d)) * min(1, vs - 0.4) : 0;
    o.S = q; o.s = m; o.d = d; o.v = li(V); o.a = li(A); o.k = li(K); o.psi = psi; o.x = w0 * T.x[j] + w1 * T.x[k] + e0 * T.tx[j] + e1 * T.tx[k] + Math.cos(psi) * d; o.z = w0 * T.z[j] + w1 * T.z[k] + e0 * T.tz[j] + e1 * T.tz[k] - Math.sin(psi) * d;
    o.yawRel = yr; o.beta = wrap(yr - mo); o.yaw = psi + yr; o.steer = li(STEER); o.thr = li(THR); o.brk = li(BRK); o.rpm = li(RPM); o.gear = GEAR[a]; o.pos = POS[a]; o.gap = li(GAP); o.int = POS[a] === POS[c] ? li(INT) : INT[a]; o.flg = FLG[a]; dmgRead(DMG[a], o); o.fade = t > rec.outT[i] ? max(0, 1 - (t - rec.outT[i]) / FADE) : 1; o.lap = q < L ? 1 : min(laps, floor(q / L) + 1); return o;
  };
  rec.orderAt = (t, o = new Array(n)) => { const f = cl(floor(t * hz), 0, max(0, rec.frames - 1)) * n; for (let i = 0; i < n; i++) o[cl((POS[f + i] || i + 1) - 1, 0, n - 1)] = i; return o; };
  return rec;
}
