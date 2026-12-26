/* ══════════════════════════════════════════════════════════════
   sim.js — гонка, порахована наперед: фізика, тактика, запис 60 Гц, події для режисера.
   Без DOM і three: працює і в браузері, і в node. Для однакового сіда результат завжди той самий.

   simulateRace(T, { n, laps, seed, tLights }) → rec        (опис rec — у CONTRACT.md)
   pickRace(T, { n, laps, seed, tries, budgetMs }) → Promise<rec>  — кілька гонок, найцікавіша з них

   Як це влаштовано.
   · Гоночна траєкторія — мінімум кривини в межах полотна (квадратична задача з обмеженнями, метод внутрішньої точки).
   · Кожна машина їде своїм «коридором» [lo, hi]: траєкторія, стиснута в нього. Сама — коридор на все полотно;
     поруч із суперником — вужчий, тож двоє-троє йдуть поворот бік-у-бік паралельними плавними лініями й лишають одне одному місце.
   · Швидкість обмежує профіль САМЕ тієї лінії, якою машина їде (кривина, зчеплення, гальма), далі — тяга, опір, буксир.
   · Поздовжньо: дистанція за часом + безумовно безпечна швидкість. Поперек: фільтр третього порядку (плавне прискорення) + бар'єр між сусідами.
   · Помилки фізичні: зайва швидкість або зрив просто не дають утримати дугу — машину виносить назовні.

   Осі й знаки — як у track.js: D > 0 ліворуч; K, STEER, YAW > 0 — ліворуч.
   YAW — кут корпусу відносно НАПРЯМКУ РУХУ (занос, знесення), у розвороті йде через ±π. Повний курс дає at(): yaw = ψ траси + кут руху + YAW.
   ══════════════════════════════════════════════════════════════ */

import { raceLine, LIM } from './line.js';
const HZ = 60, SUB = 2, DT = 1 / (HZ * SUB), TICK = 6;           // запис 60 Гц, крок фізики 1/120 с, тактика 20 Гц
const CL = 5.5, CW = 2.05, CLR = 0.05;                           // габарит машини для розведення; найменший дозволений просвіт
const LANE = 2.8;                                                // крок між смугами
const PW = 882, KD = 0.00113, ROLL = 0.15;                       // потужність на кг, аеродинамічний опір, кочення
const aLat = v => 19 + 0.0055 * v * v, aBrk = v => 18 + 0.0039 * v * v, aTrc = v => 12.5 + 0.0022 * v * v;   // зчеплення: бік, гальма, тяга
const GTOP = [0, 26, 36, 46, 56, 65.5, 75, 85.5, 101];              // швидкість на відсічці для кожної передачі
const F_SPIN = 1, F_LOCK = 2, F_DIRT = 4, F_OFF = 8, F_TOW = 16, F_FIN = 32, F_SLIDE = 64;

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const PI2 = Math.PI * 2;
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const mix = (a, b) => { let h = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x7F4A7C15 | 0, 0xC2B2AE35); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; h = Math.imul(h, 0x297A2D39); return (h ^ h >>> 15) | 0; };

// ═════════════════════════════════════════════════════════════
//  ТРАСА ДЛЯ СИМУЛЯЦІЇ: гоночна лінія, профілі швидкості для коридорів, гальмівні зони
// ═════════════════════════════════════════════════════════════
const CACHE = new WeakMap();
const wrapD = (q, L) => { while (q > L / 2) q -= L; while (q < -L / 2) q += L; return q; };

function prep(T) {
  let P = CACHE.get(T); if (P) return P;
  const { N, ds, L } = T, F = () => new Float64Array(N), Q = raceLine(T), Q1 = F(), Q2 = F(), kap = Float64Array.from(T.kap), kap1 = F();
  { const B = Q.slice(); for (let i = 0; i < N; i++) { let q = 0, W = 0; for (let j = -6; j <= 6; j++) { const w = Math.exp(-j * j / 12.5); q += B[(i + j + N) % N] * w; W += w; } Q[i] = q / W / LIM; } }   // −1…1
  for (let i = 0; i < N; i++) { const a = (i - 1 + N) % N, b = (i + 1) % N; Q1[i] = (Q[b] - Q[a]) / (2 * ds); Q2[i] = (Q[b] - 2 * Q[i] + Q[a]) / (ds * ds); kap1[i] = (kap[b] - kap[a]) / (2 * ds); }
  // профілі: [a][b] — скільки смуг лишаємо ліворуч (a) і праворуч (b)
  const PV = new Float32Array(16 * N), kp = F(), h = F(), v = F();
  const lineOf = (mid, hw) => { for (let i = 0; i < N; i++) { const k = kap[i], d = mid + hw * Q[i], d1 = hw * Q1[i], q = 1 - k * d, hh = q * q + d1 * d1; h[i] = Math.sqrt(hh); kp[i] = (k + (hw * Q2[i] * q + d1 * (kap1[i] * d + k * d1)) / hh) / h[i]; } };
  const back = (gb) => {
    for (let i = 0; i < N; i++) { const k = Math.abs(kp[i]); v[i] = k > 0.0055 + 19 / 12100 ? Math.sqrt(19 / (k - 0.0055)) : 110; }
    for (let p = 0; p < 2; p++) for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N, q = v[j], u = Math.min(1, Math.abs(kp[j]) * q * q / aLat(q)); v[i] = Math.min(v[i], Math.sqrt(q * q + 2 * aBrk(q) * gb * Math.sqrt(1 - u * u) * ds * h[i])); }
  };
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { let lo = -LIM + b * LANE, hi = LIM - a * LANE; if (hi - lo < 1) { const m = (lo + hi) / 2; lo = m - 0.5; hi = m + 0.5; } lineOf((lo + hi) / 2, (hi - lo) / 2); back(0.94); for (let i = 0; i < N; i++) PV[(a * 4 + b) * N + i] = v[i]; }
  // опорне коло самотньої машини: швидкість, мінімум попереду (для «пізнього гальмування»), гальмівні зони
  lineOf(0, LIM); back(0.94); const VR = v.slice(), VA = F();
  for (let p = 0; p < 2; p++) for (let i = 0; i < N; i++) { const q = VR[(i - 1 + N) % N], u = Math.min(1, Math.abs(kp[i]) * q * q / aLat(q)), a = Math.min(PW / q, aTrc(q) * Math.sqrt(1 - u * u)) - KD * q * q - ROLL; VR[i] = Math.min(VR[i], Math.sqrt(Math.max(1, q * q + 2 * a * ds * h[i]))); }
  for (let p = 0; p < 2; p++) for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; VA[i] = v[i] <= v[j] ? v[i] : VA[j]; }
  let lap = 0; for (let i = 0; i < N; i++) lap += ds * h[i] / VR[i];
  const zones = []; { let on = -1; for (let i = 0; i < N; i++) { const a = VR[(i + 1) % N] - VR[i]; if (a < -0.05 && on < 0) on = i; if (a > -0.01 && on >= 0) { const drop = VR[on] - VR[i]; if (drop > 6) { let c = T.corners[0], m = 1e9; for (const q of T.corners) { const o = Math.abs(wrapD(q.apex - i * ds, L)); if (o < m) { m = o; c = q; } } zones.push({ s0: on * ds, s1: i * ds, v0: VR[on], v1: VR[i], drop, dir: c.dir, n: c.n }); } on = -1; } } }
  const ZN = new Int8Array(N), ZD = F(); for (let i = 0; i < N; i++) { let b = 0, m = 1e9; zones.forEach((z, k) => { let q = z.s1 - i * ds; if (q < 0) q += L; if (q < m) { m = q; b = k; } }); ZN[i] = b; ZD[i] = m - (zones[b].s1 - zones[b].s0); }
  for (const z of zones) z.len = z.s1 - z.s0;   // зона попереду і відстань до початку гальмування (від'ємна — уже гальмуємо)
  const CN = new Int8Array(N), SEP = F(), TW = F(); for (let i = 0; i < N; i++) { let b = 0, m = 1e9, f = 1e9; T.corners.forEach((c, k) => { let q = c.apex + c.len / 2 - i * ds; if (q < 0) q += L; if (q < m) { m = q; b = k; } f = Math.min(f, Math.max(0, Math.abs(wrapD(i * ds - c.apex, L)) - c.len / 2)); }); CN[i] = b; SEP[i] = 2.85 + 0.5 * sm(15, 90, f); TW[i] = sm(4, 40, f); }
  // найближчий поворот (для подій) і межі поперек: стіна з запасом на 40 м уперед
  const NC = new Uint8Array(N), EL = F(), ER = F(); for (let i = 0; i < N; i++) { let b = 0, m = 1e9; T.corners.forEach((c, k) => { const q = Math.abs(wrapD(i * ds - c.apex, L)); if (q < m) { m = q; b = c.n; } }); NC[i] = b; let l = 99, r = 99; for (let q = -4; q < 40; q += 2) { const j = (i + q + N) % N; l = Math.min(l, T.faceL[j]); r = Math.min(r, T.faceR[j]); } EL[i] = l - 1.75; ER[i] = r - 1.75; }
  P = { N, ds, L, Q, Q1, Q2, kap, kap1, PV, VR, VA, zones, ZN, ZD, CN, NC, SEP, TW, EL, ER, lap, corners: T.corners };
  CACHE.set(T, P); return P;
}

// «Брудні» місця поза траєкторією: крихта гуми, пил. Менше зчеплення, машину трохи водить (FLG 4)
export const PATCHES = [
  { s0: 322, s1: 362, d0: 3.4, d1: 7.5 }, { s0: 556, s1: 604, d0: 3.6, d1: 7.5 }, { s0: 1388, s1: 1428, d0: -6.5, d1: -3.2 }, { s0: 1462, s1: 1500, d0: 3.2, d1: 7.5 }, { s0: 1770, s1: 1816, d0: 5.6, d1: 8 },
];

// ═════════════════════════════════════════════════════════════
//  СТАН ГОНКИ. Усе — у двох плоских буферах: мить можна запам'ятати й повернутися до неї (див. rewind)
// ═════════════════════════════════════════════════════════════
const MX = 24, FB = new Float64Array(MX * 128), IB = new Int32Array(MX * 28 + MX * MX); let fp = 0, ip = 0;
const F = () => FB.subarray(fp, fp += MX), I = (k = MX) => IB.subarray(ip, ip += k);
// характер пілота (не залежить від місця на решітці)
const pace = F(), aggr = F(), defn = F(), cons = F(), thw = F(), react = F(), launch = F(), dip = F(), fA = F(), fB = F(), fW = F(), fV = F(), fP = F(), fQ = F(), cool = F(), inl = F(), pref = F();
// рух: дистанція, швидкість, межі коридору з похідними, «рискання» w, винос e, кут корпусу b
const S = F(), s = F(), V = F(), A = F(), D = F(), D1 = F(), SD = F(), lo = F(), lo1 = F(), lo2 = F(), hi = F(), hi1 = F(), hi2 = F(), loT = F(), hiT = F(), om = F(), w = F(), w1 = F(), w2 = F(), wT = F(), e = F(), e1 = F(), e2 = F(), eK = F(), K = F(), TH = F(), b = F(), b1 = F(), bM = F(), bT = F();
const slip = F(), steer = F(), rpm = F(), gT = F(), thr = F(), brk = F(), bar = F(), barT = F(), qn = F(), kd = F(), grip = F(), tow = F(), dirty = F(), boost = F(), oc = F(), ocT = F(), ocR = F(), fin = F(), lapS = F(), form = F(), kx = F(), en = F(), dep = F(), dfE = F();
// тактика
const rt = F(), GLD = F(), tA = F(), cd = F(), yT = F(), yW = F(), LN = F(), fanT = F(), fb = F(), fbT = F(), cv = F(), cvT = F(), pkT = F(), pkA = F();
// помилки
const err = F(), lockA = F(), lockT = F(), lockK = F(), slA = F(), slB = F(), wdA = F(), wdB = F(), ltA = F(), lsA = F(), cut = F(), spinT = F(), spinD = F(), pushT = F(), pushA = F(), offT = F(), hold = F(), hurtG = F();
const gear = I(), flg = I(), ord = I(), posOf = I(), ST = I(), RUN = I(), TGT = I(), LEAD = I(), KIND = I(), YL = I(), DF = I(), DFz = I(), DVz = I(), cz = I(), cn = I(), nR = I(), nL = I(), lapN = I(), pm = I(), REL = I(MX * MX);
const LT = new Float64Array(MX * 8), X = new Float64Array(8);      // часи кіл; проміжні числа (щоб не створювати об'єктів у циклі)

// траса й ця гонка
let TR, N, ds, ids, L, Q, Q1, kap, PV, VA, zones, ZN, ZD, CN, SEP, TW, EL, ER, corners;
let n = 0, laps = 0, race = 0, t = 0, step = 0, tGo = 0, tOn0 = 0, tEnd = 1e9, left = 0, spins = 0, spinOk = false, ev = [], PT = null, VT = null, PM = 0, M0 = 0;
let force = null; const wdS = new Float64Array(1);                  // для перевірок: змусити помилитися; проміжне число
let rs = 0;                                                        // генератор випадкових чисел: увесь стан — одне число
const rnd = () => { rs = rs + 0x6D2B79F5 | 0; let q = Math.imul(rs ^ rs >>> 15, 1 | rs); q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; };
const gs = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7320508;  // ≈ нормальний розподіл, |x| < 3.5
const say = (tm, type, i, o) => { const q = { t: tm, type, a: i, s: s[i], S: S[i], ...o }; ev.push(q); return q; };

const gapOf = (i, j) => (S[j] - S[i]) * (1 - 0.5 * (kd[i] + kd[j])) - CL;                              // i позаду j: просвіт між носом і хвостом
const offOf = (i, j) => D[j] - (0.5 * (lo[i] + hi[i]) + 0.5 * (hi[i] - lo[i]) * qn[j] + w[i] + e[i]);   // наскільки j збоку від того місця, де буду я, коли доїду
const later = (x, x1, x2, T, o, q, E) => { const y = x - T, B = x1 + o * y; return T + E * (y + B * q + 0.5 * (x2 + o * (2 * x1 + o * y)) * q * q); };   // де буде межа коридору через q секунд (розв'язок фільтра)
function offIn(i, j, q) {   // наскільки j буде збоку від мого шляху через q секунд
  const oi = om[i], oj = om[j], Ei = Math.exp(-oi * q), Ej = Math.exp(-oj * q), z = qn[j], h = q < 0.5 ? q : 0.5;
  const li = later(lo[i], lo1[i], lo2[i], loT[i], oi, q, Ei), hh = later(hi[i], hi1[i], hi2[i], hiT[i], oi, q, Ei), lj = later(lo[j], lo1[j], lo2[j], loT[j], oj, q, Ej), hj = later(hi[j], hi1[j], hi2[j], hiT[j], oj, q, Ej);
  return 0.5 * (lj + hj - li - hh + (hj - lj - hh + li) * z) + w[j] + e[j] + e1[j] * h - w[i] - e[i] - e1[i] * h;
}
const setRel = (i, j, q) => { REL[i * MX + j] = q; REL[j * MX + i] = -q; };                            // +1 — i ліворуч від j, пара їде бік-у-бік

// ═════════════════════════════════════════════════════════════
//  ТАКТИКА, 20 разів на секунду
// ═════════════════════════════════════════════════════════════
function laneFree(i, j, side, maxL) {   // чи є місце збоку від j
  if (DF[j] === side || nL[j] + nR[j] + 2 > maxL) return false;
  const gj = S[j] - S[i], pi = posOf[i]; let extra = 0;
  for (let q = Math.max(0, pi - 6); q < Math.min(n, pi + 5); q++) {
    const k = ord[q]; if (k === i || k === j) continue; const dk = S[k] - S[i]; if (dk < -8 - Math.max(0, V[k] - V[i]) * 1.2 || dk > gj + 16) continue;
    const o = side * (D[k] - D[j]); if (o < 1.5) { if (dk < 7 && dk > -7 && side * (D[k] - D[i]) > 1.2 && REL[k * MX + j] === 0 && Math.abs(S[k] - S[j]) > 7) return false; continue; }
    if (dk > 6.8 && V[k] > V[i] - 1.5) continue;      // їде тією ж смугою попереду й не повільніше — підемо за ним
    extra++;
  }
  const room = side > 0 ? 5.6 - D[j] : 5.6 + D[j]; return extra + 2 <= maxL && room > 2.55 + 2.75 * extra;
}
function commit(i, j, side, kind) {
  setRel(i, j, side); ST[i] = 2; TGT[i] = j; tA[i] = t; KIND[i] = kind; if (YL[i] === j) YL[i] = -1;
}
// розгін зі старту: шукаємо смугу, де попереду найвільніше, — поле розсипається віялом на три-чотири машини завширшки
function fan(i, p) {
  const v = V[i], c0 = LN[i], d = D[i]; let best = c0, bv = -1e9;
  for (let k = -9; k <= 8; k++) {
    const c = k < -8 ? c0 : k * 0.64; if (Math.abs(c - c0) > 4.3) continue; let val = 44, ok = true;
    for (let q = p - 1; q >= 0 && ok; q--) {
      const j = ord[q], dS = S[j] - S[i]; if (dS > 64) break; const g = dS - CL, y = Math.min(Math.abs(D[j] - c), Math.abs(LN[j] - c));
      if (g < 1.6 + 0.8 * Math.max(0, v - V[j])) { if (y < 2.75 || (D[j] - d) * (D[j] - c) < 0) ok = false; } else if (y < 2.45) val = Math.min(val, g + 2.4 * (V[j] - v));
    }
    for (let q = p + 1; q < n && ok; q++) { const j = ord[q], dS = S[i] - S[j]; if (dS > 26) break; if (dS - CL < 1.6 + 1.1 * Math.max(0, V[j] - v)) { const y = Math.min(Math.abs(D[j] - c), Math.abs(LN[j] - c)); if (y < 2.75 || (D[j] - d) * (D[j] - c) < 0) ok = false; } }
    if (!ok && k >= -8) continue; if (!ok) val = -20;
    val -= 1.2 * Math.abs(c - c0) + 0.8 * Math.abs(c - pref[i]); if (k < -8) val += 3; if (val > bv) { bv = val; best = c; }
  }
  LN[i] = best;
}

// ── що станеться в наступному повороті: помилки й дрібні зриви (видно в кадрі, але майже нічого не коштують) ──
function plan(i) {
  lockA[i] = slA[i] = wdA[i] = wdB[i] = ltA[i] = lsA[i] = 1e9; if (fin[i] || S[i] < -5) return;
  const c = corners[cn[i]], q = 1.35 - 0.7 * cons[i], k1 = S[i] < L * 0.3 ? 1.6 : 1; let base = S[i] - s[i]; if (c.apex + c.len / 2 < s[i]) base += L;
  const z = zones.find(o => o.n === c.n), r = rnd(); wdS[0] = base + c.apex - c.len * 0.12;
  if (force) { if (force.i === i && force.n === c.n && (S[i] / L | 0) === (force.lap || 0)) { if (force.type === 'lock') lockA[i] = z ? base + z.s0 + z.len * 0.55 : 1e9; else if (force.type === 'wide') { wdA[i] = z ? base + z.s0 - 40 : 1e9; wdB[i] = wdS[0]; } else { slA[i] = base + c.apex + 6; slB[i] = force.amp || 0.25; if (force.type === 'spin') spinOk = true; } } return; }
  if (z && z.drop > 14 && r < 0.055 * q * k1) lockA[i] = base + z.s0 + z.len * (0.42 + 0.26 * rnd());
  else if (z && z.drop > 9 && r > 1 - 0.06 * q * k1) { wdA[i] = base + z.s0 - 40; wdB[i] = wdS[0]; }
  else if (rnd() < 0.045 * q) { slA[i] = base + c.apex + 4 + rnd() * c.len * 0.35; slB[i] = 0.14 + 0.2 * rnd(); }
  else { if (z && z.drop > 9 && rnd() < 0.05 * k1) ltA[i] = base + z.s0 + 6 + rnd() * (z.len - 12); if (rnd() < 0.06) lsA[i] = base + c.apex + rnd() * c.len * 0.4; }
}

function tactics() {
  for (let p = 1; p < n; p++) { const i = ord[p]; let q = p - 1; while (q >= 0 && S[ord[q]] < S[i]) { ord[q + 1] = ord[q]; q--; } ord[q + 1] = i; }
  for (let p = 0; p < n; p++) posOf[ord[p]] = p;
  if (t < tGo) return;
  // 1. хто їде попереду мене в моїй смузі
  for (let p = 0; p < n; p++) { const i = ord[p]; LEAD[i] = -1; GLD[i] = 1e3; for (let q = p - 1; q >= 0; q--) { const j = ord[q]; if (S[j] - S[i] > 100) break; if (REL[i * MX + j]) continue; if (Math.abs(offOf(i, j)) < 2.4) { LEAD[i] = j; GLD[i] = gapOf(i, j); break; } } }
  // 2. пари «бік-у-бік»: з'являються, коли машини порівнялись, зникають, коли розійшлись уздовж
  for (let p = 0; p < n; p++) { const i = ord[p]; for (let q = p + 1; q < n; q++) {
    const k = ord[q]; if (S[i] - S[k] > 75) break; const g = gapOf(k, i), c = Math.max(0, V[k] - V[i]), r = REL[k * MX + i];
    if (r) { if (g > 2.6 + c * 1.6 && !(ST[k] === 2 && TGT[k] === i)) { setRel(k, i, 0); if (ST[i] === 2 && TGT[i] === k) { ST[i] = 0; TGT[i] = -1; cd[i] = t + 0.5; cd[k] = Math.max(cd[k], t + 0.7); } } }
    else if (g < 1.8 + c * 1.4) { const o = -offOf(k, i); if (Math.abs(o) > (g < 0.5 ? 1.7 : 2.2)) setRel(k, i, o > 0 ? 1 : -1); }
  } }
  // 3. скільки смуг треба лишити з кожного боку (ланцюжок сусідів)
  nR.fill(0); nL.fill(0);
  for (let pass = 0; pass < 3; pass++) for (let p = 0; p < n; p++) { const i = ord[p]; for (let q = p + 1; q < n; q++) {
    const k = ord[q]; if (S[i] - S[k] > 75) break; const r = REL[k * MX + i]; if (!r) continue;      // r: k відносно i
    const near = gapOf(k, i) < 3.5 + Math.max(0, V[k] - V[i]) * 0.7;                                  // передній рахується з атакою, лише коли та вже поряд
    if (r > 0) { nR[k] = Math.max(nR[k], nR[i] + 1); if (near) nL[i] = Math.max(nL[i], nL[k] + 1); } else { nL[k] = Math.max(nL[k], nL[i] + 1); if (near) nR[i] = Math.max(nR[i], nR[k] + 1); }
  } }
  for (let p = 0; p < n; p++) decide(p);
}

function decide(p) {   // рішення одного пілота
  const i = ord[p], ix = Math.min(N - 1, s[i] * ids | 0), zn = ZN[ix], z = zones[zn], v = V[i], zd = ZD[ix], lapZ = zn * 8 + (S[i] / L | 0), open = S[i] < 262, j0 = p ? ord[p - 1] : -1; let o0 = 1.9 + 0.5 * TW[ix];
  form[i] = pace[i] * (1 + fA[i] * Math.sin(fW[i] * t + fP[i]) + fB[i] * Math.sin(fV[i] * t + fQ[i]));
  if (!p && n > 1 && !open) form[i] *= 1 - 0.006 * sm(0.35, 1.2, (S[i] - S[ord[1]]) / Math.max(v, 20)); else if (j0 >= 0 && !open) form[i] *= 1 + 0.004 * sm(0.45, 1.3, (S[j0] - S[i]) / Math.max(v, 20)) ;
  // нова зона гальмування — новий «почерк»: де гальмує, як проходить
  if (cz[i] !== zn) { cz[i] = zn; DF[i] = 0; fbT[i] = clamp(1 + gs() * 0.022 * (1.3 - 0.6 * cons[i]), 0.93, 1.05); RUN[i] = 0; rt[i] = 4.6 + 4.5 * rnd(); ocR[i] = 0.006 + 0.03 * rnd(); dfE[i] = rnd() < 0.25 + 0.5 * defn[i] ? 1 : 0; }
  if (cn[i] !== CN[ix]) { cn[i] = CN[ix]; cvT[i] = 1 + clamp(gs() * 0.012, -2.4 * 0.012, 1.8 * 0.012); wT[i] = gs() * 0.16; kx[i] = -0.25 + 0.6 * rnd(); plan(i); }
  if (fin[i]) { ST[i] = 0; TGT[i] = -1; DF[i] = 0; RUN[i] = 0; if (nL[i] + nR[i]) o0 = 3.4; }
  const j = LEAD[i], g = GLD[i];
  let zb = zd; if (S[i] < race && race - S[i] < zd) zb = race - S[i];                                  // на останній прямій ціль — фінішна лінія
  const lastRun = zb !== zd, tb = zb / (0.45 * v + 0.55 * Math.max(v, lastRun ? 88 : z.v0));
  // — поступитися, якщо програв боротьбу —
  if (YL[i] >= 0) { if (t > yT[i] || gapOf(i, YL[i]) > 2.5) YL[i] = -1; }
  else {
    let worst = -1, wd = 0; for (let q = p - 1; q >= 0; q--) { const k = ord[q]; if (S[k] - S[i] > 9) break; if (REL[i * MX + k] && gapOf(i, k) < 0.6) { worst = k; wd = S[k] - S[i]; break; } }
    if (worst >= 0 && !open) {
      const dv = v - V[worst], inC = zd < 0 || Math.abs(kap[ix]) > 0.006, lost = (wd > 3 && inC && dv < 1.2) || (wd > 3.4 && dv < -0.6) || (wd > 1.6 && t - tA[i] > 7 && dv < 0.4) || (fin[i] && wd > 0.4);
      yW[i] = lost ? yW[i] + TICK * DT : Math.max(0, yW[i] - TICK * DT); if (yW[i] > 0.4 + 0.5 * aggr[i]) { YL[i] = worst; yT[i] = t + 2; yW[i] = 0; if (ST[i] === 2) { ST[i] = 0; TGT[i] = -1; } cd[i] = t + 1.2; }
    } else yW[i] = 0;
  }
  // — атака —
  if (ST[i] === 2) {
    const k = TGT[i], gk = gapOf(i, k), dv = v - V[k], age = t - tA[i];
    if (S[i] - S[k] > CL + 1 || !REL[i * MX + k]) { ST[i] = 0; TGT[i] = -1; cd[i] = t + 0.6; }
    else if (gk > 0.6 && ((zd < 26 - z.len && KIND[i] !== 3) || age > 6 || (age > 1.4 && dv < -0.6) || gk > 34)) { ST[i] = 0; TGT[i] = -1; setRel(i, k, 0); cd[i] = t + 1.2; }
    o0 = KIND[i] === 2 ? 4 : 3.6;
  } else if (j >= 0 && !fin[i] && !open) {
    const dv = v - V[j], tau = (g + CL) / Math.max(v, 5), hurt = err[j] > t, ins = z.dir, ttc = dv > 0.3 ? (g - 1) / dv : 99;
    ST[i] = tau < 1.05 && tb > 0.6 && v > 30 && zd > 0 ? 1 : 0; if (!ST[i]) RUN[i] = 0; else if (!RUN[i] && tb < rt[i]) RUN[i] = 1;
    if (t > cd[i]) {
      const zt = Math.max(0, tb), reach = g - dv * zt - 0.4 * clamp(A[i] - A[j], -0.5, 2) * zt * zt, dA = (reach + CL) / Math.max(v, 0.5 * (v + z.v0)) * z.v1;   // просвіт на початку гальмування → відстань на апексі (поїзд стискається разом зі швидкістю)
      let go = 0, sd1 = ins, sd2 = -ins;
      if (hurt && dv > 1 && g < 6 + dv * 1.3) { go = 3; sd1 = D[j] > 0 ? -1 : 1; sd2 = -sd1; }          // суперник помилився — об'їжджаємо з вільного боку
      else if (lastRun) { if (ttc < 1.4 && dv > 1.5 && reach < 1.5) go = 1; }                           // до фінішу
      else if (zd > -0.3 * z.len && (tb < 1 || ttc < 1.4) && g > 0.5) {
        const ro = dA < 1.6 ? 1 : 0;                                                          // зовні — лише якщо порівняюсь повністю
        if (dA < 7.2 + 1.4 * aggr[i] && DVz[i] !== lapZ) { DVz[i] = lapZ; if (rnd() < 0.45 + 0.55 * aggr[i]) { go = tb < 0.5 ? 2 : 1; if (!ro) sd2 = 0; } } else if (ro) go = 1;
      }
      if (go) { const ml = go === 1 && tb > 1.3 ? 3 : 2, o = ST[j] === 2 && ml < 3 ? 0 : laneFree(i, j, sd1, ml) ? sd1 : go !== 2 && sd2 && laneFree(i, j, sd2, ml) ? sd2 : 0; if (o) { commit(i, j, o, go); if (go === 2 || o === ins) fbT[i] = Math.max(fbT[i], 1.02 + 0.045 * aggr[i]); } else cd[i] = t + 0.2; }
    }
    // визирає зі сліду: показатися в дзеркалі, ковтнути чистого повітря
    if (ST[i] === 1 && !RUN[i] && v > 40 && t > pkT[i] + 2 && rnd() < 0.006 + 0.012 * aggr[i]) { pkT[i] = t + 0.7 + 0.7 * rnd(); pkA[i] = (D[i] > 0 ? -1 : 1) * (0.7 + 0.6 * rnd()); }
  } else ST[i] = 0;
  // — захист: один раз за пряму прикрити внутрішній бік —
  if (!DF[i] && !fin[i] && !open && p < n - 1 && tb > 0.9 && tb < 4 && !lastRun && z.drop > 14) {
    const k = ord[p + 1]; if (LEAD[k] === i && !REL[k * MX + i] && GLD[k] < 17 && V[k] - V[i] > 0.4 && DFz[i] !== lapZ) { DFz[i] = lapZ; let busy = 0; for (let q = p + 1; q < n && q < p + 5; q++) if (REL[ord[q] * MX + i]) busy = 1; if (!busy && rnd() < 0.12 + 0.5 * defn[i]) DF[i] = z.dir; }
  }
  // — енергія: «режим обгону» не безкінечний. Витрачає той, хто наздоганяє, і той, хто захищається —
  { let q = ST[i] === 2 || RUN[i] ? 1 : 0; if (!q && dfE[i] && p < n - 1 && !open) { const k = ord[p + 1], g2 = gapOf(k, i); if (g2 < 15 && V[k] > v + 0.8) q = 1; } dep[i] = q && v > 42 && zd > 0 && !fin[i] && en[i] > (dep[i] ? 0.01 : 0.12) ? 1 : 0; }
  // — зовні суперника в повороті: довша й брудніша дуга —
  ocT[i] = (z.dir > 0 ? nL[i] : nR[i]) > 0 && zd < 10 ? 1 - ocR[i] : 1;
  // — коридор —
  const ln = nL[i] + nR[i], sep = ln < 2 ? SEP[ix] : ln === 2 ? 2.8 : 2.65, q = ln || open ? 0 : kx[i], pk = !ln && t < pkT[i] ? pkA[i] : 0; let rl = nL[i] * sep, rr = nR[i] * sep;
  if (DF[i] > 0) rr = Math.max(rr, 3.3); else if (DF[i] < 0) rl = Math.max(rl, 3.3);
  let l = -LIM - q + rr, h = LIM + q - rl; if (h < l + 0.4) { const m = clamp((l + h) / 2, -LIM + 0.2, LIM - 0.2); l = m - 0.2; h = m + 0.2; }
  if (S[i] < 330) {   // старт: спершу своя смуга, до повороту збираємось на траєкторію
    if (S[i] < 225 && t > fanT[i]) { fan(i, p); fanT[i] = t + 0.25; }
    if (nL[i] > 0 && LN[i] < 0.5 && h - l > 3) h -= 2.2 * inl[i];
    const m = sm(120, 255, S[i]); l = LN[i] + (l - LN[i]) * m; h = LN[i] + (h - LN[i]) * m; o0 = S[i] < 225 ? 2.1 : 1.8;
  }
  loT[i] = l + pk; hiT[i] = h + pk; om[i] = o0;
}

// ═════════════════════════════════════════════════════════════
//  ФІЗИКА, 120 разів на секунду
// ═════════════════════════════════════════════════════════════
function bars() {   // бар'єр між машинами, що йдуть поруч: м'яко розводить, поки ще не тісно
  barT.fill(0); if (t < tGo) return;
  for (let p = 0; p < n; p++) { const i = ord[p]; for (let q = p + 1; q < n; q++) {
    const k = ord[q], dS = S[i] - S[k]; if (dS > 8.5) break; const g = gapOf(k, i); if (g > 1.2) continue;
    const sl = 0.5 * (TH[i] + TH[k]), o = D[k] - D[i] + sl * dS, sg = REL[k * MX + i] || (o > 0 ? 1 : -1), kk = Math.abs(kap[s[i] * ids | 0]);
    const need = CW + 0.24 + 3.9 * kk + 1.6 * (Math.abs(b[i]) + Math.abs(b[k])) + 1.4 * Math.abs(TH[i] - TH[k]), h = sg * o - need, h1 = sg * (D1[k] - D1[i] + sl * (SD[i] - SD[k]));
    let a = -10 * h1 - 26 * h; if (a <= 0) continue; if (a > 26) a = 26; a *= 1 - sm(0.2, 1.2, g);
    const fk = 1 / (1 + (sg > 0 ? nL[k] : nR[k])), fi = 1 / (1 + (sg > 0 ? nR[i] : nL[i])); let wk = fk / (fk + fi); if (sg * D[k] > 5.2) wk *= 0.5; if (-sg * D[i] > 5.2) wk = 0.5 + 0.5 * wk; barT[k] += sg * a * wk; barT[i] -= sg * a * (1 - wk);
  } }
}
function prof(l, h, j0, up) {   // межа швидкості для коридору [l, h]: білінійно між заздалегідь порахованими; нахил уздовж траси — в X[0]
  const j1 = j0 + 1 >= N ? 0 : j0 + 1, j2 = j1 + 1 >= N ? 0 : j1 + 1, j3 = j2 + 1 >= N ? 0 : j2 + 1, a = clamp((LIM - h) / LANE, 0, 2.999), q = clamp((l + LIM) / LANE, 0, 2.999), a0 = a | 0, b0 = q | 0, fa = a - a0, fq = q - b0, o = (a0 * 4 + b0) * N, o1 = o + N, o2 = o + 4 * N, o3 = o2 + N;
  const v0 = (1 - fa) * (1 - fq), v1 = (1 - fa) * fq, v2 = fa * (1 - fq), v3 = fa * fq;
  const x0 = PV[o + j0] * v0 + PV[o1 + j0] * v1 + PV[o2 + j0] * v2 + PV[o3 + j0] * v3, x1 = PV[o + j1] * v0 + PV[o1 + j1] * v1 + PV[o2 + j1] * v2 + PV[o3 + j1] * v3, x2 = PV[o + j2] * v0 + PV[o1 + j2] * v1 + PV[o2 + j2] * v2 + PV[o3 + j2] * v3, x3 = PV[o + j3] * v0 + PV[o1 + j3] * v1 + PV[o2 + j3] * v2 + PV[o3 + j3] * v3;
  X[0] = ((x2 + x3) - (x0 + x1)) * 0.25 * ids; return x0 + (x1 - x0) * up;
}
function idle(i) {   // на решітці: оберти «грають», гальмо натиснуте
  const q = t - tOn0, th = q > -2 ? 0.28 + 0.1 * Math.sin(t * 5.3 + fP[i]) + 0.22 * sm(0, 4.5, q) + 0.06 * Math.sin(t * 13 + fQ[i]) : 0.05;
  thr[i] += (clamp(th, 0, 1) - thr[i]) * DT * 26; brk[i] += (0.4 - brk[i]) * DT * 34; rpm[i] += (clamp((300 + 7000 * thr[i]) / 8500, 0, 1) - rpm[i]) * DT * 55; flg[i] = 0;
}

function drive(p) {   // один крок однієї машини
  const i = ord[p], tm = t, tl = tm - tGo - react[i]; if (tl < 0) { idle(i); return; }
  const v = V[i], R0 = i * MX, d0 = D[i], ad = Math.abs(d0), ak = Math.abs(K[i]), done = fin[i], st = ST[i], rn = RUN[i], yl = YL[i]; let si = s[i], fg = done ? F_FIN : 0;
  const f = si * ids; let i0 = f | 0; if (i0 >= N) i0 = N - 1; const u = f - i0, i1 = i0 + 1 === N ? 0 : i0 + 1, u2 = u * u, u3 = u2 * u, qd = Q[i1] - Q[i0], qa = Q1[i0], qb = Q1[i1];
  const qq = Q[i0] + (3 * u2 - 2 * u3) * qd + ds * ((u3 - 2 * u2 + u) * qa + (u3 - u2) * qb), qp = 6 * (u - u2) * ids * qd + (3 * u2 - 4 * u + 1) * qa + (3 * u2 - 2 * u) * qb, kk = kap[i0] + (kap[i1] - kap[i0]) * u; qn[i] = qq;

  // ── зчеплення: брудне повітря, крихта, узбіччя ──
  let gr = 1 - dirty[i] - (err[i] > tm ? hurtG[i] : 0), dragX = 0;
  if (ad > 3) { for (let q = 0; q < PATCHES.length; q++) { const o = PATCHES[q]; if (si > o.s0 && si < o.s1 && d0 > o.d0 && d0 < o.d1) { gr -= 0.07; fg |= F_DIRT; } } if (ad > 6.9) { const q = sm(6.9, 8, ad); fg |= F_OFF; gr -= 0.3 * q; dragX = 3 * q; } }
  grip[i] += (gr - grip[i]) * DT * 12; const gp = grip[i], Ky = aLat(v) * gp, uy = Math.min(0.995, ak / Ky), el = Math.sqrt(1 - uy * uy);

  // ── машини попереду: буксир, дистанція, безпека ──
  let tw = 0, dt0 = 0, aF = 1e3, aS = 1e3; const zd0 = ZD[i0], mid = 0.5 * (lo[i] + hi[i]) + w[i] + e[i], hf = 0.5 * (hi[i] - lo[i]), mv0 = rn > 0 || st === 2 || Math.abs(loT[i] - lo[i]) + Math.abs(hiT[i] - hi[i]) > 1.4;
  for (let q = p - 1; q >= 0; q--) {
    const j = ord[q], dS = S[j] - S[i]; if (dS > 90) break; const g = dS * (1 - 0.5 * (kd[i] + kd[j])) - CL, ao = Math.abs(D[j] - mid - hf * qn[j]), r = REL[R0 + j], vj = V[j], aj = A[j];
    if (g > -1 && ao < 2.3) { const fl = 1 - sm(0.7, 2.3, ao); if (fl > tw) { const x = g < 4 ? fl : fl * Math.exp((4 - g) / 62); if (x > tw) tw = x; } if (g < 13) { const x = (1 - Math.max(0, g) / 13) * fl; if (x > dt0) dt0 = x; } }
    if (yl === j) aF = Math.min(aF, clamp(2.2 * (vj - v) + 1.3 * (g - 2.2), -9, 40) + 0.6 * aj);
    if (r && g < -CL * 0.9) continue;
    if (!r && ao < 2.45 && !rn) {   // просто їдемо слідом
      const wt = 1 - sm(1.8, 2.45, ao); let a;
      if (S[i] > 320 && g > 0.5 && !done) {   // повторюю швидкість переднього з того самого місця траси, лише пізніше на τ: на гальмах поїзд сам стискається, на розгоні — розтягується
        const x = S[i] + M0, m = x | 0, u = x - m, c = m * n + j, tau = tm - PT[c] - (PT[c + n] - PT[c]) * u, vs = VT[c] + (VT[c + n] - VT[c]) * u, va = VT[c - n - n], vb = VT[c + n + n], t0 = Math.max(thw[i], (CL + 1.7) / v);
        a = (vb * vb - va * va) * 0.125 + 3.6 * (vs - SD[i]) + 3.2 * vs * clamp(tau - t0, -0.12, 1);
      } else { const er = g - (done ? 2.5 + (2 + 0.42 * v) * sm(0, 9, tm - done) : Math.max(1.5, thw[i] * v - CL)); a = 3.2 * (vj - v + (done ? clamp(0.25 * er, -0.7, 14) : clamp(0.9 * er, -1.7, 14))) + (er < 4 ? (done ? 0.8 : 0.4) * aj : 0); }
      if (wt > 0.98) aF = Math.min(aF, a); else if (wt > 0) aF = Math.min(aF, a + (1 - wt) * 14);
    }
    if (g > -CL * 0.5) {     // безумовна безпека: або до зустрічі ми розійдемось убік, або я завжди встигну загальмувати
      const dv = v - vj, tc = g < 1 ? 0.1 : dv > 0.2 ? Math.min(2.5, (g - 0.6) / dv) : 2.5; let lat = r || ao > 1.5 || mv0 ? Math.abs(offIn(i, j, tc)) : ao;
      if (g < 1.5) lat = Math.min(lat, r ? Math.max(Math.abs(D[j] - d0), ao) : ao); else if (tc > 0.3 && lat > 2.3) lat = Math.min(lat, Math.abs(offIn(i, j, tc * 0.8)) + 0.1);
      if (lat < 2.3) {
        if (rn && !r && zd0 > v * 0.75) aS = Math.min(aS, 7 * (vj + Math.max(0, g - 1) / 1.05 - v) + aj);      // розгін у сліді: ще встигну вийти вбік
        else {   // передній гальмує щонайдужче до швидкості повороту v1 (а якщо йому зле — то й до нуля)
          const bs = 0.8 * aBrk(v) * Math.max(0.4, el), gg = g - 1 - 10 * Math.abs(kk), v1 = err[j] > tm || S[i] < 300 ? 0 : Math.min(vj, (fin[j] ? 0.6 : nL[j] + nR[j] ? 0.74 : 0.82) * VA[i0]), x = vj - v1, vs = gg > 0 ? v1 + Math.sqrt(x * x + 2 * bs * gg) : Math.max(0, vj + gg * 4);
          aS = Math.min(aS, (gg > 0 && v > vs - 6 ? (x * aj + bs * (vj - v)) / Math.max(vs - v1, 4) : 0) + 9 * (vs - v));
        }
      }
    }
    if (g > 60) break;
  }
  tow[i] += (tw - tow[i]) * DT * 6; dirty[i] += ((v > 18 ? 0.03 * dt0 * uy : 0) - dirty[i]) * DT * 5; if (tow[i] > 0.3 && v > 45) fg |= F_TOW;

  // ── профіль швидкості для своєї лінії ──
  cv[i] += (cvT[i] - cv[i]) * DT * 1.6; oc[i] += (ocT[i] - oc[i]) * DT * 3; fb[i] += (fbT[i] - fb[i]) * DT * 4;
  const pf = form[i] * cv[i] * oc[i] * Math.sqrt(gp) * (err[i] > tm ? 0.985 : 1) * (S[i] < hold[i] ? 0.88 : 1), l0 = lo[i], h0 = hi[i]; let sp = si + v * 0.07 + 0.4; if (sp >= L) sp -= L; const f2 = sp * ids; let j0 = f2 | 0; if (j0 >= N) j0 = N - 1; const up = f2 - j0;
  let vl = prof(l0, h0, j0, up), sl0 = X[0]; if (S[i] > 200 && Math.abs(loT[i] - l0) + Math.abs(hiT[i] - h0) > 0.25) { const q = prof(loT[i], hiT[i], j0, up); if (q < vl) { vl = q; sl0 = X[0]; } }
  const va = VA[j0]; let vL = vl; if (va < vl) vL = Math.sqrt(Math.max(va * va * 0.8, va * va + fb[i] * (vl * vl - va * va)));      // fb > 1 — гальмує пізніше
  vL *= pf; const kx1 = 1 - kk * d0, kx2 = hf * qp, hx = Math.sqrt(kx1 * kx1 + kx2 * kx2); let aL = Math.min(0, vL * sl0 * pf / hx) + 12 * (vL - (v + A[i] * 0.06));
  if (done) { const vc = 52 + 4 * cool[i], q = tm - done; aL = Math.min(aL, 7 * (vL * (1 - 0.13 * sm(0, 4, q)) - v), v > vc ? -sm(0.6, 2.8, q) * (3.4 + 1.6 * cool[i] + 0.05 * (v - vc)) : 1.2 * (vc - v)); }

  // ── тяга, опір, гальма; «режим обгону» — трохи більше потужності тому, хто наздоганяє на прямій ──
  boost[i] += (dep[i] - boost[i]) * DT * 4; en[i] = clamp(en[i] + (brk[i] * 0.16 - boost[i] * 0.19) * DT, 0, 1);
  const spinning = spinT[i] >= 0, ab = Math.abs(b[i]); let lq = 1; if (tl < 2.6) { lq = clamp(tl / 0.16, 0, 1) * launch[i] * (1 - dip[i] * sm(0.12, 0.3, tl) * (1 - sm(0.55, 1.5, tl))); if (v < 24 && (dip[i] > 0.16 ? tl < 1.25 : tl < 0.42)) fg |= F_SPIN; }
  const aD = KD * v * v * (1 - 0.42 * tow[i]) + ROLL + 0.05 * ak + dragX + 11 * (ab < 0.4 ? ab : Math.min(1, Math.abs(Math.sin(b[i])))), v9 = v > 9 ? v : 9, aP = Math.min(PW * (1 + 0.2 * boost[i] * (1 - sm(78, 94, v))) / v9, aTrc(v) * lq * gp * (0.12 + 0.88 * el)) * (cut[i] > tm ? 0.25 : 1) * (e[i] * e1[i] > 0.05 ? 1 - 0.55 * sm(1, 4, Math.abs(e1[i])) : 1) * (S[i] < hold[i] ? 0.3 : 1);
  let aB = aBrk(v) * (0.25 + 0.75 * el) * gp; if (lockT[i] > tm) { aB *= lockK[i]; fg |= F_LOCK; }
  let ac = Math.min(aP - aD, aL, aF, aS); if (ac < -aB) ac = -aB; if (spinning) ac = Math.max(-8, -2.2 * v);
  const a0 = A[i], jr = (ac < a0 ? (ac < -3 ? 560 : 260) : a0 < -2 ? 380 : tl < 1 ? 140 : 95) * DT; let a = a0 + clamp(ac - a0, -jr, jr); if (v + a * DT < 0) a = -v / DT;
  A[i] = a; const vn = v + a * DT; V[i] = vn;
  const ae = a + aD; let th = ae > 0 ? ae / Math.min(PW / v9, 16.8) : 0, bk = ae < -0.6 ? -ae / Math.max(8, aBrk(v) - KD * v * v) : 0; if (tl < 0.5) th = Math.max(th, 0.7 + 0.3 * clamp(tl / 0.3, 0, 1));
  thr[i] += (clamp(th, 0, 1) - thr[i]) * DT * 26; brk[i] += (clamp(bk, 0, 1) - brk[i]) * DT * 34; if (thr[i] < 0.004) thr[i] = 0; if (brk[i] < 0.004) brk[i] = 0;

  // ── поперек: коридор (фільтр 3-го порядку), власне «рискання», винос назовні ──
  const o1 = om[i], o2 = 3 * o1 * o1, o3 = o1 * o1 * o1, am = (st === 2 ? 9 : 7.5) - 3 * uy, mv = vn > 12 ? 1 : vn / 12;
  if (vn < 4) lo2[i] = hi2[i] = lo1[i] = hi1[i] = 0;
  else { lo2[i] = clamp(lo2[i] + (o3 * (loT[i] - l0) - o2 * lo1[i] - 3 * o1 * lo2[i]) * DT, -am, am); hi2[i] = clamp(hi2[i] + (o3 * (hiT[i] - h0) - o2 * hi1[i] - 3 * o1 * hi2[i]) * DT, -am, am); }
  bar[i] += (barT[i] - bar[i]) * DT * 28; lo1[i] += (lo2[i] + bar[i]) * DT; hi1[i] += (hi2[i] + bar[i]) * DT; const ln = lo[i] = l0 + lo1[i] * DT, hn = hi[i] = h0 + hi1[i] * DT;
  w2[i] += (2.744 * (wT[i] - w[i]) - 5.88 * w1[i] - 4.2 * w2[i]) * DT; w1[i] += w2[i] * DT; w[i] += w1[i] * DT * mv;
  // шини не тримають дугу → зносить назовні
  const Kq = K[i] - eK[i], ex = Math.abs(Kq) - 1.03 * Ky; let ea; if (ex > 0) ea = (Kq > 0 ? -1 : 1) * Math.min(ex, 12); else { const c = Math.min(4.5, 1.2 + 0.4 * (Ky - Math.abs(Kq))); ea = clamp(-2.2 * e[i] - 2.9 * e1[i], -c, c); }
  if (pushT[i] > tm) ea += pushA[i];
  if (ad > 5.7) { const sg = d0 > 0 ? 1 : -1, vo = sg * D1[i], room = Math.min(sg > 0 ? EL[i0] : ER[i0], 10.4) - ad; if (vo > 0) { const nd = vo * vo / (2 * Math.max(0.2, room)); ea -= sg * Math.min(24, 1.1 * nd) * sm(3, 6, nd); } if (room < 0.4) ea -= sg * 9 * sm(0.4, -0.4, room); }   // далі — стіна: колеса скребуть, але тримають
  if (vn < 3) ea = -2 * e1[i]; e2[i] += (ea - e2[i]) * DT * 18; eK[i] += (e2[i] - eK[i]) * DT * 32; e1[i] += e2[i] * DT; e[i] += e1[i] * DT * mv;

  // ── рух ──
  const hw = 0.5 * (hn - ln), Dt = 0.5 * (lo1[i] + hi1[i]) + 0.5 * (hi1[i] - lo1[i]) * qq + (w1[i] + e1[i]) * mv, Ds = hw * qp, d = 0.5 * (ln + hn) + hw * qq + w[i] + e[i], q1 = 1 - kk * d;
  const sd = Math.sqrt(Math.max(0, vn * vn - Dt * Dt)) / Math.sqrt(q1 * q1 + Ds * Ds), dd = Dt + Ds * sd; D[i] = d; D1[i] = dd; SD[i] = sd; kd[i] = kk * d;
  const S0 = S[i], S1 = S0 + sd * DT; S[i] = S1; si += sd * DT; if (si >= L) si -= L; s[i] = si;
  const th1 = vn > 1 ? Math.atan2(dd, sd * q1) : TH[i] * 0.9, kr = vn > 3 ? vn * (kk * sd + (th1 - TH[i]) / DT) : 0; TH[i] = th1; K[i] += (kr - K[i]) * DT * 32;

  // ── помилки ──
  if (S1 > lockA[i] || S1 > wdA[i] || S1 > wdB[i] || S1 > slA[i] || S1 > ltA[i] || S1 > lsA[i]) mistake(i, p, v, kk);
  if (offT[i]) { if (ad < 6.2) offT[i] = 0; } else if (ad > 6.9 && !done && v > 15) { offT[i] = tm; hold[i] = Math.max(hold[i], S1 + 0.6 * v); say(tm, 'wide', i, { d: d0 }); }
  // ── кут корпусу, кермо ──
  if (spinning) { const q = (tm - spinT[i]) / 2.1; b[i] = spinD[i] * PI2 * sm(0, 1, q); if (q >= 1) { spinT[i] = -1; b[i] = 0; b1[i] = 0; } fg |= F_SLIDE; }
  else { b1[i] += ((bT[i] > tm ? bM[i] * Math.sin(Math.PI * (bT[i] - tm) / 0.2) : 0) - 42 * b[i] - 6.6 * b1[i]) * DT; b[i] += b1[i] * DT; if (ab > 0.07) fg |= F_SLIDE; }
  const kpv = vn > 4 ? K[i] / (vn * vn) : 0, kn = K[i] / Ky, sT = vn > 4 ? clamp(0.052 * kn * (1 + 0.35 * thr[i]) - 1.8 * kpv, -0.09, 0.09) : 0; slip[i] += (sT - slip[i]) * DT * 11;
  const stT = clamp(3.6 * kpv + 0.012 * kn - (spinning ? 0.3 * Math.sin(b[i]) : 1.05 * b[i] + 0.09 * b1[i]) - (pushT[i] > tm && bT[i] < tm - 0.6 ? Math.sign(pushA[i]) * 0.055 : 0) + (vn > 8 ? 0.0022 * Math.sin(tm * 7.1 + fP[i]) * Math.sin(tm * 2.3 + fQ[i]) : 0), -0.42, 0.42); steer[i] += (stT - steer[i]) * DT * 22;

  // ── коробка й оберти ──
  let g = gear[i]; if (tm > gT[i]) { if (g < 8 && vn > GTOP[g] * 0.955 && thr[i] > 0.3) { g++; gT[i] = tm + 0.16; } else if (g > 1 && vn < GTOP[g - 1] * 0.84) { g--; gT[i] = tm + 0.085; } gear[i] = g; }
  let rr = vn / GTOP[g] * 12500; if (tl < 1.6 && g === 1) rr = Math.max(rr, 9200 - 1500 * tl + (fg & F_SPIN ? 5200 * dip[i] : 0)); rpm[i] += (clamp((rr - 4000) / 8500, 0, 1) - rpm[i]) * DT * 55;
  flg[i] = fg;

  // ── час проходження кожного метра, кола, фініш ──
  const m = Math.floor(S1) + M0; let q = pm[i]; while (q <= m && q < PM) { PT[q * n + i] = tm + DT * (S1 > S0 ? clamp((q - M0 - S0) / (S1 - S0), 0, 1) : 1); VT[q * n + i] = sd; q++; } pm[i] = q;
  if (S1 >= (lapN[i] + 1) * L && lapN[i] < laps) {
    const tc = tm + DT * clamp(((lapN[i] + 1) * L - S0) / Math.max(1e-6, S1 - S0), 0, 1); LT[i * 8 + lapN[i]] = tc - lapS[i]; lapS[i] = tc; lapN[i]++;
    if (lapN[i] === laps) { fin[i] = tc; left--; if (!left) tEnd = tc + 10; }
  }
}

const exitS = (i, q) => { const c = corners[cn[i]]; let d = c.apex + c.len * q - s[i]; if (d < -L / 2) d += L; return S[i] + d; };   // точка за апексом, де знову можна відкрити газ
function mistake(i, p, v, kk) {
  const S1 = S[i], alone = nL[i] + nR[i] === 0, g = GLD[i];
  if (S1 > lockA[i]) {   // заблокував колеса: гальма тримають гірше, у поворот заходить на 5–10 м/с швидше, ніж треба
    lockA[i] = 1e9; if (v > 34 && A[i] < -8 && alone && (g + CL) * zones[ZN[s[i] * ids | 0]].v1 / v > CL + 3) { const k = 0.52 + 0.14 * rnd(), T0 = clamp((5 + 5 * rnd()) / ((1 - k) * aBrk(v)), 0.32, 0.95); lockT[i] = t + T0; lockK[i] = k; err[i] = t + T0 + 1.4; hurtG[i] = 0.1; hold[i] = exitS(i, 0.3 + 0.35 * rnd()); say(t, 'lock', i, { t1: t + T0 }); }
  }
  if (S1 > ltA[i]) { ltA[i] = 1e9; if (v > 32 && A[i] < -10) { lockT[i] = t + 0.18 + 0.25 * rnd(); lockK[i] = 0.965; } }                                                                                          // лише димок з-під колеса
  if (S1 > wdA[i]) { wdA[i] = 1e9; if (g > 9 && alone) { fbT[i] = 1.03 + 0.03 * rnd(); } else wdB[i] = 1e9; }                                                                                                    // перегальмував запізно — виїде за бордюр
  if (S1 > wdB[i]) { wdB[i] = 1e9; if (alone) { pushT[i] = t + 0.9 + 0.25 * rnd(); pushA[i] = (kk > 0 ? -1 : 1) * (4.2 + 1.8 * rnd()); err[i] = t + 1.6; hurtG[i] = 0.05; } }                                                                                    // передок не тримає: повз апекс і назовні
  if (S1 > lsA[i]) { lsA[i] = 1e9; if (alone && v > 18 && v < 60) { bM[i] = (kk > 0 ? 1 : -1) * (0.05 + 0.05 * rnd()) * 98; bT[i] = t + 0.2; } }                                                                 // хвіст ворухнувся, піймав кермом
  if (S1 > slA[i]) {
    slA[i] = 1e9; if (alone && v > 18 && v < 62 && g > 4) {
      const sg = kk > 0 ? 1 : -1, am = slB[i];
      if (spinOk && !spins && am > 0.28 && S1 > L * 0.35 && race - S1 > L * 0.3 && v < 45 && (p === n - 1 || S1 - S[ord[p + 1]] > v * 1.3)) { spins++; spinT[i] = t; spinD[i] = sg; err[i] = t + 3.8; pushT[i] = t + 0.7; pushA[i] = -sg * 4; say(t, 'slide', i, { amp: PI2, spin: true, t1: t + 2.2 }); }
      else { bM[i] = sg * am * 98; bT[i] = t + 0.2; cut[i] = t + 0.4 + 1.5 * am; pushT[i] = t + 0.35; pushA[i] = -sg * (2 + 9 * am); err[i] = t + 1.1; hurtG[i] = 0.05; say(t, 'slide', i, { amp: am, spin: false, t1: t + 0.9 }); }
    }
  }
}

// ── найменший просвіт між машинами цієї миті: справжні повернуті прямокутники у світі ──
function place(i, o) {
  const f = s[i] * ids; let a = f | 0; if (a >= N) a = N - 1; const c = a + 1 === N ? 0 : a + 1, u = f - a, p0 = TR.psi[a]; let q = TR.psi[c] - p0; if (q > Math.PI) q -= PI2; else if (q < -Math.PI) q += PI2; const y = p0 + q * u;
  X[o] = TR.x[a] + (TR.x[c] - TR.x[a]) * u + Math.cos(y) * D[i]; X[o + 1] = TR.z[a] + (TR.z[c] - TR.z[a]) * u - Math.sin(y) * D[i]; X[o + 2] = y + TH[i] + slip[i] + b[i];
}
let hitA = -1, hitB = -1;
function clear() {
  let m = 9; for (let p = 0; p + 1 < n; p++) { const i = ord[p]; let got = false; for (let q = p + 1; q < n; q++) {
    const k = ord[q]; if (S[i] - S[k] > 9) break; if (Math.abs(D[i] - D[k]) > 4) continue; if (!got) { place(i, 1); got = true; } place(k, 4);
    const x = X[4] - X[1], z = X[5] - X[2], sa = Math.sin(X[3]), ca = Math.cos(X[3]), sb = Math.sin(X[6]), cb = Math.cos(X[6]), c = Math.abs(sa * sb + ca * cb), q2 = Math.abs(sa * cb - ca * sb), eL = CL / 2 * (1 + c) + CW / 2 * q2, eW = CW / 2 * (1 + c) + CL / 2 * q2;
    const r = Math.max(Math.abs(x * sa + z * ca) - eL, Math.abs(x * ca - z * sa) - eW, Math.abs(x * sb + z * cb) - eL, Math.abs(x * cb - z * sb) - eW); if (r < m) { m = r; hitA = i; hitB = k; }
  } } return m;
}

// ── якщо двоє все ж торкнулися: повертаємось на кілька секунд і їдемо цей шматок трохи інакше ──
const SN = []; let redo = 0, again = 0, badT = -9;
function save() { const o = SN.length > 11 ? SN.shift() : { f: new Float64Array(FB.length), i: new Int32Array(IB.length) }; o.f.set(FB); o.i.set(IB); o.step = step; o.left = left; o.tEnd = tEnd; o.spins = spins; o.rs = rs; o.ev = ev.length; SN.push(o); }
function rewind() {
  if (++redo > 80 || !SN.length) return false; again = Math.abs(t - badT) < 2 ? again + 1 : 0; badT = t;
  const A0 = hitA, B0 = hitB, want = t - 1.6 - 1.4 * again;
  let q = SN.length - 1; while (q > 0 && SN[q].step * DT > want) q--; const o = SN[q]; SN.length = q + 1; FB.set(o.f); IB.set(o.i); left = o.left; tEnd = o.tEnd; spins = o.spins; ev.length = o.ev; rs = mix(o.rs, 977 * redo); step = o.step; t = step * DT;
  for (let i = 0; i < n; i++) if (Math.abs(S[i] - S[A0]) < 45) { cvT[i] = 1 + clamp(gs() * 0.012, -2.4 * 0.012, 1.8 * 0.012); wT[i] = gs() * 0.16; fbT[i] = clamp(fbT[i] + gs() * 0.012, 0.93, 1.06); }
  const k = S[A0] > S[B0] ? B0 : A0; cd[k] = Math.max(cd[k], t + 0.4 + 2.4 * rnd()); if (rnd() < 0.5) DF[k === A0 ? B0 : A0] = 0; return true;
}

// ═════════════════════════════════════════════════════════════
//  ОДНА ГОНКА: від порожньої решітки до 10 секунд після фінішу останнього
// ═════════════════════════════════════════════════════════════
function* run(T, P, o) {   // порізано на шматочки (yield) — щоб показовий заїзд у лобі рахувався непомітно
  TR = T; ({ N, ds, L, Q, Q1, kap, PV, VA, zones, ZN, ZD, CN, SEP, TW, EL, ER, corners } = P); ids = 1 / ds;
  n = o.n; laps = o.laps; race = laps * L; force = o.force || null; rs = mix(o.seed | 0, 1000); FB.fill(0); IB.fill(0); for (const a of [TGT, LEAD, YL, DFz, DVz, cz, cn]) a.fill(-1); for (const a of [grip, oc, ocT, fb, fbT, cv, cvT, lockK]) a.fill(1); for (const a of [lockA, slA, wdA, wdB, ltA, lsA]) a.fill(1e9); spinT.fill(-1); hold.fill(-1e9); om.fill(2); gear.fill(1);
  const tOn = [0, 1, 2, 3, 4].map(k => o.tLights + k); tOn0 = tOn[0]; tGo = tOn[4] + 0.8 + 1.4 * rnd(); t = step = spins = redo = again = 0; badT = -9; tEnd = 1e9; left = n; ev = []; SN.length = 0; spinOk = rnd() < 0.22;
  for (let i = 0; i < n; i++) {
    pace[i] = 1 + clamp(gs() * 0.0024, -0.006, 0.006); aggr[i] = 0.15 + 0.85 * rnd(); defn[i] = rnd(); cons[i] = rnd(); thw[i] = 0.26 + 0.08 * rnd(); react[i] = 0.18 + 0.2 * Math.pow(rnd(), 1.4);
    launch[i] = 0.985 - 0.28 * Math.pow(rnd(), 1.3); dip[i] = rnd() < 0.3 ? 0.25 + 0.35 * rnd() : 0.14 * rnd(); fA[i] = 0.0012 + 0.002 * rnd(); fB[i] = 0.0008 + 0.0016 * rnd(); fW[i] = PI2 / (38 + 40 * rnd()); fV[i] = PI2 / (17 + 14 * rnd()); fP[i] = PI2 * rnd(); fQ[i] = PI2 * rnd(); cool[i] = rnd(); inl[i] = rnd();
    const g = T.grid(i); S[i] = g.s - L; s[i] = g.s; D[i] = LN[i] = lo[i] = hi[i] = loT[i] = hiT[i] = g.d; pref[i] = clamp(g.d * 0.7 + gs() * 2, -4.8, 4.8); fanT[i] = tGo + 0.8 + 0.7 * rnd(); ord[i] = posOf[i] = i; b[i] = gs() * 0.003; form[i] = pace[i]; lapS[i] = tGo; en[i] = 0.6 + 0.4 * rnd(); thr[i] = 0.05; brk[i] = 0.4; rpm[i] = 0.08;
  }
  // ── запис ──
  const cap = Math.ceil((o.tLights + 9 + laps * 60 + 70) * HZ), R4 = () => new Float32Array(cap * n), R1 = () => new Uint8Array(cap * n), rS = R4(), rD = R4(), rV = R4(), rA = R4(), rK = R4(), rY = R4(), rST = R4(), rTH = R4(), rBR = R4(), rRP = R4(), rGE = R1(), rFL = R1();
  M0 = Math.ceil(n * 8 + 20); PM = Math.ceil(race + 3000) + M0; PT = new Float64Array(PM * n).fill(-1); VT = new Float32Array(PM * n); for (let i = 0; i < n; i++) pm[i] = Math.ceil(S[i]) + M0;
  const last = (cap - 1) * SUB; let frames = 0, clean = true, near = 9;
  while (step <= last) {
    t = step * DT; if (step % 240 === 0 && (!SN.length || SN[SN.length - 1].step !== step)) save();
    if (step % TICK === 0) tactics();
    if (step % SUB === 0) {   // кадр f — рівно мить f/60
      if (t > tGo) { const m = clear(); if (m < CLR) { if (rewind()) continue; clean = false; } if (m < near) near = m; }
      const f = step / SUB, q0 = f * n; frames = f + 1;
      for (let i = 0; i < n; i++) {
        const q = q0 + i; let y = slip[i] + b[i]; if (y > Math.PI) y -= PI2; else if (y < -Math.PI) y += PI2;
        rS[q] = S[i]; rD[q] = D[i]; rV[q] = V[i]; rA[q] = A[i]; rK[q] = K[i]; rY[q] = y; rST[q] = steer[i]; rTH[q] = thr[i]; rBR[q] = brk[i]; rRP[q] = rpm[i]; rGE[q] = gear[i]; rFL[q] = flg[i];
      }
      if (t > tEnd) break;
    }
    bars(); for (let p = 0; p < n; p++) drive(p); step++; if (step % 60 === 0) yield;
  }
  const cutA = a => a.slice(0, frames * n), rec = { n, laps, seed: o.seed, L, hz: HZ, frames, dur: (frames - 1) / HZ, tOn, tGo, S: cutA(rS), D: cutA(rD), V: cutA(rV), A: cutA(rA), K: cutA(rK), YAW: cutA(rY), STEER: cutA(rST), THR: cutA(rTH), BRK: cutA(rBR), RPM: cutA(rRP), GEAR: cutA(rGE), FLG: cutA(rFL) };
  rec.finishT = Float64Array.from(fin.subarray(0, n), q => q || rec.dur); rec.finish = Array.from({ length: n }, (_, i) => i).sort((a, c) => rec.finishT[a] - rec.finishT[c]); rec.lapT = rec.finish.map((_, i) => Array.from(LT.subarray(i * 8, i * 8 + laps)));
  rec.check = { clean: clean && !left, near, redo };
  return rec;
}

// ═════════════════════════════════════════════════════════════
//  ПІСЛЯ ГОНКИ: місця, відставання, події, плавне читання запису
// ═════════════════════════════════════════════════════════════
function finish(rec, P) {
  const { n, laps, L, S, D, V, FLG, frames, finish: FO, finishT: FT, tGo } = rec, Z = frames * n, race = laps * L, lead = FO[0], tF = FT[lead], fpos = new Int32Array(n), seg = q => { const m = ((q % L) + L) % L; return Math.min(P.N - 1, m / P.ds | 0); }; FO.forEach((i, k) => { fpos[i] = k; });
  // швидкості вздовж і впоперек — різницями з самих координат: крива між кадрами виходить без жодних ривків
  const VS = rec.VS = new Float32Array(Z), VD = rec.VD = new Float32Array(Z); for (let f = 0; f < frames; f++) { const a = f ? f - 1 : 0, c = f + 1 < frames ? f + 1 : f, k = HZ / (c - a); for (let i = 0; i < n; i++) { VS[f * n + i] = (S[c * n + i] - S[a * n + i]) * k; VD[f * n + i] = (D[c * n + i] - D[a * n + i]) * k; } }

  // ── місця й відставання: коли тут проїжджав той, хто попереду ──
  const POS = rec.POS = new Uint8Array(Z), GAP = rec.GAP = new Float32Array(Z), INT = rec.INT = new Float32Array(Z), od = Int32Array.from({ length: n }, (_, i) => i), key = new Float64Array(n);
  const passT = (j, q) => { const x = q + M0, m = Math.floor(x), a = PT[m * n + j], c = PT[(m + 1) * n + j]; return a > 0 && c >= a ? a + (c - a) * (x - m) : -1; };
  const gap = (tm, i, j, o) => { const d = S[o + j] - S[o + i], q = Math.max(0, d) / Math.max(V[o + i], 14), k = sm(60, 320, S[o + i]); if (d < 1.2 || k <= 0) return q; const x = passT(j, S[o + i]); return x < 0 ? q : Math.max(0, q + (tm - x - q) * k); };
  for (let f = 0; f < frames; f++) {
    const tm = f / HZ, o = f * n; for (let i = 0; i < n; i++) key[i] = FT[i] <= tm ? 1e7 - fpos[i] : S[o + i];
    for (let p = 1; p < n; p++) { const i = od[p]; let q = p - 1; while (q >= 0 && key[od[q]] < key[i]) { od[q + 1] = od[q]; q--; } od[q + 1] = i; }
    for (let p = 0; p < n; p++) { const i = od[p]; POS[o + i] = p + 1; if (!p) continue; const a = od[p - 1], l = od[0]; if (FT[i] <= tm) { GAP[o + i] = FT[i] - FT[l]; INT[o + i] = FT[i] - FT[a]; } else { INT[o + i] = gap(tm, i, a, o); GAP[o + i] = Math.max(INT[o + i], l === a ? INT[o + i] : gap(tm, i, l, o)); } }
  }

  // ── події ──
  const E = []; rec.tOn.forEach((q, k) => E.push({ t: q, type: 'lights', k: k + 1 })); E.push({ t: tGo, type: 'go' });
  { const f = Math.round((tGo + 2.6) * HZ) * n, m = Array.from({ length: n }, (_, i) => ({ i, q: S[f + i] - S[i] })).sort((a, c) => c.q - a.q), mid = m[n >> 1].q, h = Math.round((tGo + 0.6) * HZ) * n;
    if (n > 2) { for (const x of m.slice(0, 2)) if (x.q - mid > 2.6) E.push({ t: tGo + 0.6, type: 'start', a: x.i, q: 1, m: x.q - mid, s: ((S[h + x.i] % L) + L) % L }); for (const x of m.slice(-2)) if (x.q - mid < -3.2) E.push({ t: tGo + 0.6, type: 'start', a: x.i, q: -1, m: x.q - mid, s: ((S[h + x.i] % L) + L) % L }); } }
  // обгони: порядок пари змінився й протримався 0,4 с (або до самого фінішу) — дрібне «ніс у ніс» не рахуємо
  const f0 = Math.ceil(tGo * HZ), f1 = Math.min(frames - 1, Math.ceil(FT[FO[n - 1]] * HZ) + 1), conf = new Int8Array(n * n), cand = new Float64Array(n * n), ovs = []; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) conf[i * n + j] = S[i] > S[j] ? 1 : -1;
  const add = (a, c, tm) => { const o = Math.min(frames - 1, Math.floor(tm * HZ) + 1) * n; ovs.push({ t: tm, type: 'overtake', a, b: c, pos: POS[o + a], corner: P.NC[seg(S[o + a])], s: ((S[o + a] % L) + L) % L, S: S[o + a], side: D[o + a] > D[o + c] ? 1 : -1 }); };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const x = i * n + j, tz = Math.min(FT[i], FT[j]), fz = Math.min(f1, Math.ceil(tz * HZ)); let c = conf[x], t0 = 0, u0 = S[f0 * n + i] - S[f0 * n + j];
    for (let f = f0 + 1; f <= fz; f++) {
      const u = S[f * n + i] - S[f * n + j]; if (u * c >= 0) t0 = 0; else { if (!t0) t0 = (f - 1 + clamp(u0 / (u0 - u), 0, 1)) / HZ; const h = f / HZ - t0; if ((h >= 0.4 && Math.abs(u) > 0.8) || h >= 1.2) { add(c > 0 ? j : i, c > 0 ? i : j, t0); c = -c; t0 = 0; } } u0 = u;
    }
    const r = FT[i] < FT[j] ? 1 : -1; if (r !== c) add(r > 0 ? i : j, r > 0 ? j : i, Math.min(t0 || tz, tz));       // фотофініш
  }
  ovs.sort((a, c) => a.t - c.t); { let l = FO.length ? od[0] : 0; l = 0; for (let i = 1; i < n; i++) if (S[i] > S[l]) l = i; for (const q of ovs) { E.push(q); if (q.pos === 1 && q.a !== l) { E.push({ t: q.t, type: 'lead', a: q.a, b: l, pos: 1, corner: q.corner, s: q.s, S: q.S }); l = q.a; } } }
  // битви: сусіди за місцем довго їдуть упритул або бік-у-бік
  { const t0 = new Float64Array(n * n), tl = new Float64Array(n * n), sd = new Float64Array(n * n), mn = new Float64Array(n * n), who = new Int32Array(n * n), end = (x, i, j) => { if (tl[x] - t0[x] > 2 && (sd[x] > 0.8 || mn[x] < 0.24)) { const a = who[x], o = Math.round(t0[x] * HZ) * n; E.push({ t: t0[x], t1: tl[x], type: 'battle', a, b: a === i ? j : i, pos: Math.min(POS[o + i], POS[o + j]), side: sd[x], min: mn[x], s: ((S[o + a] % L) + L) % L }); } t0[x] = 0; };
    const at = new Int32Array(n), fe = Math.floor(tF * HZ); for (let f = Math.ceil((tGo + 4) * HZ); f <= fe; f += 3) { const o = f * n, tm = f / HZ; for (let i = 0; i < n; i++) at[POS[o + i] - 1] = i; for (let p = 1; p < n; p++) { const a = at[p - 1], c = at[p], i = Math.min(a, c), j = Math.max(a, c), x = i * n + j, ds2 = S[o + a] - S[o + c]; if (INT[o + c] < 0.34 || ds2 < 6) { if (t0[x] && tm - tl[x] > 0.8) end(x, i, j); if (!t0[x]) { t0[x] = tm; sd[x] = 0; mn[x] = 9; who[x] = a; } tl[x] = tm; if (ds2 < 5.5) sd[x] += 0.05; mn[x] = Math.min(mn[x], INT[o + c]); } } }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (t0[i * n + j]) end(i * n + j, i, j); }
  // помилки: момент кінця беремо із запису
  for (const q of ev) { const x = { t: q.t, type: q.type, a: q.a, s: q.s, S: q.S, corner: P.NC[seg(q.S)] }; if (q.t1) x.t1 = q.t1; if (q.type === 'slide') { x.amp = q.amp; x.spin = q.spin; } if (q.type === 'wide') { let f = Math.round(q.t * HZ), d = 0; while (f < frames && Math.abs(D[f * n + q.a]) > 6.2) { d = Math.max(d, Math.abs(D[f * n + q.a])); f++; } x.t1 = f / HZ; x.d = d; if (d < 7.05) continue; } x.pos = POS[Math.min(frames - 1, Math.ceil(q.t * HZ)) * n + q.a]; E.push(x); }
  // кола
  const LD = []; for (let i = 0; i < n; i++) { let q = tGo; rec.lapT[i].forEach((v, k) => { q += v; LD.push({ t: q, a: i, lap: k + 1, time: v }); }); } LD.sort((a, c) => a.t - c.t);
  let best = null; for (const q of LD) if (q.lap > 1 || laps < 2) if (!best || q.time < best.time) { best = q; if (laps > 1) E.push({ t: q.t, type: 'fastest', a: q.a, time: q.time, lap: q.lap }); } rec.best = { car: best.a, lap: best.lap, t: best.time };
  for (let k = 2; k <= laps; k++) { const q = LD.find(x => x.lap === k - 1); E.push({ t: q.t, type: 'lap', a: q.a, k }); if (k === laps) E.push({ t: q.t, type: 'final', a: q.a, k }); }
  FO.forEach((i, k) => E.push({ t: FT[i], type: 'finish', a: i, pos: k + 1 })); E.push({ t: tF, type: 'flag', a: lead }); E.forEach((q, k) => { q.o = k; }); E.sort((a, c) => a.t - c.t || a.o - c.o); for (const q of E) delete q.o; rec.events = E;

  // ── наскільки цікаво вийшло ──
  const late = tGo + 6, tL = FT[lead] - rec.lapT[lead][laps - 1], ov = ovs.filter(q => q.t > late), ld = E.filter(q => q.type === 'lead' && q.t > late), gp = n > 1 ? FT[FO[1]] - tF : 0, fq = Math.max(f0, Math.round((tF - 9) * HZ)) * n; let train = 0; for (let i = 0; i < n; i++) if (GAP[fq + i] < 1.5 && (train === 0 || GAP[fq + i] < 1.5)) train++;
  let tight = 0, all = 0; for (let f = Math.ceil(late * HZ); f < tF * HZ; f += 12) { all++; let k = 0; for (let i = 0; i < n; i++) if (POS[f * n + i] > 1 && POS[f * n + i] < 6 && INT[f * n + i] < 0.5) k++; tight += k / Math.max(1, Math.min(4, n - 1)); }
  const st = rec.stats = { lead: ld.length, leadLast: ld.filter(q => q.t > tL).length, over: ov.length, over5: ov.filter(q => q.pos < 5).length, overLast: ov.filter(q => q.t > tL).length, over5Last: ov.filter(q => q.t > tL && q.pos < 5).length, gap: gp, gap3: n > 2 ? FT[FO[2]] - tF : gp, train, tight: tight / Math.max(1, all), from: lead + 1 }, sat = (x, k) => 1 - Math.exp(-x / k);
  st.score = 22 * sat(st.lead, 2) + 14 * sat(st.leadLast, 1) + 12 * sat(st.over5, 6) + 8 * sat(st.over5Last, 3) + 6 * sat(st.over / n, 1.5) + 6 * sat(st.overLast / n, 0.8) + 14 * (gp < 0.05 ? 0.75 + 5 * gp : 1 - sm(0.6, 1.5, gp)) + 8 * sat(train - 1, 2) + 8 * st.tight + 2 * sat(lead, 4) - (gp > 1.5 ? 15 + 4 * Math.min(5, gp - 1.5) : 0) - (st.lead ? 0 : 14);

  // ── читання запису в довільну мить: положення — кубічна крива зі справжніми швидкостями, решта — лінійно ──
  const W = P.T, dt = 1 / HZ, F9 = frames - 1.0001;
  rec.at = (tm, i, o = {}) => {
    const x = tm > 0 ? Math.min(tm * HZ, F9) : 0, f = x | 0, u = x - f, a = f * n + i, c = frames > 1 ? a + n : a, u2 = u * u, u3 = u2 * u, h01 = 3 * u2 - 2 * u3, h10 = (u3 - 2 * u2 + u) * dt, h11 = (u3 - u2) * dt, g10 = 3 * u2 - 4 * u + 1, g11 = 3 * u2 - 2 * u, g01 = 6 * (u - u2) * HZ;
    const S0 = S[a], D0 = D[a], q = S0 + h01 * (S[c] - S0) + h10 * VS[a] + h11 * VS[c], d = D0 + h01 * (D[c] - D0) + h10 * VD[a] + h11 * VD[c], vs = g01 * (S[c] - S0) + g10 * VS[a] + g11 * VS[c], vd = g01 * (D[c] - D0) + g10 * VD[a] + g11 * VD[c];
    let m = q % L; if (m < 0) m += L; const y = m / P.ds; let j = y | 0; if (j >= P.N) j = P.N - 1; const k = j + 1 === P.N ? 0 : j + 1, z = y - j, z2 = z * z, z3 = z2 * z, w1 = 3 * z2 - 2 * z3, w0 = 1 - w1, e0 = (z3 - 2 * z2 + z) * P.ds, e1 = (z3 - z2) * P.ds;
    const p0 = W.psi[j]; let pd = W.psi[k] - p0; if (pd > Math.PI) pd -= PI2; else if (pd < -Math.PI) pd += PI2; const psi = p0 + pd * z, kap = W.kap[j] + (W.kap[k] - W.kap[j]) * z, r = rec.YAW[a]; let rd = rec.YAW[c] - r; if (rd > Math.PI) rd -= PI2; else if (rd < -Math.PI) rd += PI2;
    const beta = r + rd * u, mo = vs > 0.4 ? Math.atan2(vd, vs * (1 - kap * d)) * Math.min(1, vs - 0.4) : 0, li = A => A[a] + (A[c] - A[a]) * u;
    o.S = q; o.s = m; o.d = d; o.v = li(V); o.a = li(rec.A); o.k = li(rec.K); o.psi = psi; o.x = w0 * W.x[j] + w1 * W.x[k] + e0 * W.tx[j] + e1 * W.tx[k] + Math.cos(psi) * d; o.z = w0 * W.z[j] + w1 * W.z[k] + e0 * W.tz[j] + e1 * W.tz[k] - Math.sin(psi) * d;
    o.beta = beta; o.yawRel = mo + beta; o.yaw = psi + mo + beta; o.steer = li(rec.STEER); o.thr = li(rec.THR); o.brk = li(rec.BRK); o.rpm = li(rec.RPM); o.gear = rec.GEAR[a]; o.pos = POS[a]; o.gap = li(GAP); o.int = POS[a] === POS[c] ? li(INT) : INT[a]; o.flg = FLG[a]; o.lap = q < L ? 1 : Math.min(laps, (q / L | 0) + 1); return o;
  };
  rec.orderAt = (tm, o = new Array(n)) => { const f = clamp(Math.floor(tm * HZ), 0, frames - 1) * n; for (let i = 0; i < n; i++) o[POS[f + i] - 1] = i; return o; };
  return rec;
}

// ═════════════════════════════════════════════════════════════
export function simulateRace(T, o) { const g = simulate(T, o); let r; do r = g.next(); while (!r.done); return r.value; }
// те саме шматочками. Стан гонки — спільний на модуль, тож дві симуляції водночас не ведемо: покинуту просто не продовжуємо
export function* simulate(T, { n = 20, laps = 2, seed = 1, tLights = 8, force = null } = {}) {
  const P = prep(T); P.T = T; yield; const rec = yield* run(T, P, { n: clamp(n | 0, 1, MX), laps: clamp(laps | 0, 1, 5), seed, tLights, force }); yield; return finish(rec, P);
}

// кілька гонок поспіль — беремо найцікавішу. Між спробами віддаємо керування браузеру, щоб екран завантаження жив
export async function pickRace(T, { n = 20, laps = 2, seed = 1, tries = 6, budgetMs = 2500, tLights = 8, good = 80 } = {}) {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), t0 = now(); let best = null, used = 0;
  for (let k = 0; k < Math.max(1, tries) || (best && !best.check.clean && k < tries + 6); k++) {
    const rec = simulateRace(T, { n, laps, seed: k ? mix(seed | 0, k) >>> 1 : seed, tLights }); used++; rec.stats.pick = k; if (!best || (rec.check.clean && !best.check.clean) || (rec.check.clean === best.check.clean && rec.stats.score > best.stats.score)) best = rec;
    if (best.check.clean && (best.stats.score >= good || (now() - t0) * (1 + 1 / used) > budgetMs)) break; await new Promise(r => setTimeout(r, 0));
  }
  best.stats.tries = used; return best;
}
export { prep as _prep };
