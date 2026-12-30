/* core/zone.js — кола зони й розклад подій (SPEC 2, 9.8). Без DOM і THREE; числа — лише з rules.js.
   const Z = makeZone(W, seed, speed = 1, small = false, area = null, open)     area {x, y, n} — бій лише на цих клітинках: перші, завеликі для них стадії пропущено (нульової довжини), Z.k0 — перша справжня; open(x, z) — чи годиться місце для кінця
     Z.stages[k] = {t0 початок очікування, t1 стіна рушає, t2 стіна стала (секунди від тіку 0), c0:[x,z], r0, c1:[x,z], r1, dmg}, k 0…6;   Z.end — кінець останньої
     Z.at(t, out) → out = {x, z, r — стіна зараз, k, closing, nx, nz, nr — наступне коло, known — чи вже показане на мапі}
     Z.dist(t, x, z) → скільки метрів ДО стіни зсередини (< 0 — за стіною);   Z.fast(t, сек) — очікування закінчується за стільки секунд, решта розкладу зсувається (кола ті самі)
     Z.plan(t) / Z.real(T) — перевід між справжнім часом матчу і розкладом темпу x1 (AI.pace, EVENTS записані саме для нього)
   Спершу тягнеться кінцеве місце з перевіреного списку W.final, тоді кола ведуть до нього; усе вирішено в тіку 0 і не змінюється.
   makeEvents(W, Z, seed) → [{kind:'shell'|'crate', T — час за розкладом x1, done}] за зростанням; настає, коли M.t ≥ Z.real(T) */
import { TAU, sin, cos, clamp, rng } from './num.js'; import { TIME, ZONE, AREA, zoneU, EVENTS } from './rules.js';
const len = (x, z) => Math.sqrt(x * x + z * z);

export function makeZone(W, seed, speed = 1, small = false, area = null, open = () => true) { const R = rng(Math.imul(seed | 0, 0x9E3779B1) ^ 0x5A0E5A0E), ST = ZONE.st, stages = [], n = area ? area.n : 10, start = n < 10 ? area.r : ZONE.r0, k0 = n < 10 ? ST.findIndex(s => s[2] < start * .7) : 0, mid = n < 10 ? [area.cx, area.cz] : [500, 500];
  /* найбільший зсув середини. Мала площа: перше коло ще вибирає місце, але лишається всередині площі; далі таблиця — малі кола стоять */
  const shift = (i, r) => n < 10 && i === k0 && i > 2 ? r - ST[i][2] : Math.min(ST[i][4], r * .9);
  let F = W.final && W.final.length ? W.final[Math.floor(R() * W.final.length) % W.final.length] : [500, 500];
  if (n < 10) { let reach = 0; for (let i = k0; i < 7; i++) reach += shift(i, start); reach *= .97; const far = reach * .97; reach = Math.min(reach, area.w * 42, area.h * 42); const near = p => p[0] > area.x * 100 + 18 && p[0] < (area.x + area.w) * 100 - 18 && p[1] > area.y * 100 + 18 && p[1] < (area.y + area.h) * 100 - 18 && len(p[0] - mid[0], p[1] - mid[1]) < far, L = (W.final || []).filter(near); if (L.length && n > 2) F = L[Math.floor(R() * L.length) % L.length];
    else { let b = -1; F = mid; for (let q = 0; q < 260 && b < 9; q++) { const a = R() * TAU, d = reach * Math.sqrt(R()), x = mid[0] + sin(a) * d, z = mid[1] + cos(a) * d; if (!open(x, z)) continue; let g = 1; for (let i = 0; i < 8; i++) if (open(x + sin(i * TAU / 8) * 7, z + cos(i * TAU / 8) * 7)) g++; if (g > b) { b = g; F = [x, z]; } } } }
  let c = mid, r = start, t = TIME.drop;
  for (let i = 0; i < ST.length; i++) { if (i < k0) { stages.push({ t0: t, t1: t, t2: t, c0: c, r0: r, c1: c, r1: r, dmg: ST[i][3] }); continue; } let [w1, m0, r2, dmg] = ST[i], r1 = i || n < 10 ? r2 : ZONE.first, sh = shift(i, r), bx = n < 10 ? [area.x * 100 - r1 * .2, (area.x + area.w) * 100 + r1 * .2, area.y * 100 - r1 * .2, (area.y + area.h) * 100 + r1 * .2] : [0, 1000, 0, 1000], bm = Math.min(r1 * .6, n < 10 ? n * 22 : 240), first = small && i === 0; w1 = first ? ZONE.small.wait : n < 10 && i === k0 ? AREA[n].wait : w1; if (first) m0 = ZONE.small.close; let rest = 0; for (let j = i + 1; j < ST.length; j++) rest += ST[j][4];
    /* випадкова точка в межах зсуву, з якої решта зсувів ще дістане до кінцевого місця */
    let p = null; if (sh > 0 && rest > 0) for (let q = 0; q < 400 && !p; q++) { const a = R() * TAU, d = sh * (q > 300 ? Math.sqrt(R()) : ZONE.side[i] + (1 - ZONE.side[i]) * R()), x = c[0] + sin(a) * d, z = c[1] + cos(a) * d; if (x < bx[0] + bm || x > bx[1] - bm || z < bx[2] + bm || z > bx[3] - bm) continue; if (len(x - F[0], z - F[1]) <= rest * .97) p = [x, z]; }
    if (!p) { const l = len(F[0] - c[0], F[1] - c[1]), k = l > 1e-9 ? Math.min(1, sh / l) : 0; p = [c[0] + (F[0] - c[0]) * k, c[1] + (F[1] - c[1]) * k]; }
    /* стіна не швидша за біг: далеке коло — довший рух і коротше очікування, кінець стадії майже завжди на своєму місці */
    const m1 = Math.max(m0, Math.ceil(((len(p[0] - c[0], p[1] - c[1]) + r - r1) / ZONE.run + ZONE.soft) * 2) / 2), w = Math.max(Math.min(w1, ZONE.look), w1 + m0 - m1) / speed, m = m1 / speed;
    stages.push({ t0: t, t1: t + w, t2: t + w + m, c0: c, r0: r, c1: p, r1, dmg }); c = p; r = r1; t = t + w + m; }
  const base = []; { let q = TIME.drop; for (const s of ST) { base.push([q, q + s[0], q + s[0] + s[1]]); q += s[0] + s[1]; } }
  const Z = { stages, final: F, speed, small, end: t, base, k0, area, r0: start };
  Z.stage = q => { let k = k0; while (k < 6 && q >= stages[k].t2) k++; return k; };
  Z.at = (q, o) => { const k = Z.stage(q), s = stages[k], C = s.t2 - s.t1, u = zoneU(q - s.t1, C); o.k = k; o.x = s.c0[0] + (s.c1[0] - s.c0[0]) * u; o.z = s.c0[1] + (s.c1[1] - s.c0[1]) * u; o.r = s.r0 + (s.r1 - s.r0) * u; o.closing = q >= s.t1 && q < s.t2; o.nx = s.c1[0]; o.nz = s.c1[1]; o.nr = s.r1; o.known = q >= TIME.drop; o.dmg = s.dmg; o.t1 = s.t1; o.t2 = s.t2; return o; };
  const O = {}; Z.dist = (q, x, z) => { Z.at(q, O); return O.r - len(x - O.x, z - O.z); };
  Z.fast = (q, sec) => { const k = Z.stage(q), s = stages[k]; if (q >= s.t1 - sec) return false; const d = s.t1 - (q + sec); s.t1 -= d; s.t2 -= d; for (let i = k + 1; i < 7; i++) { stages[i].t0 -= d; stages[i].t1 -= d; stages[i].t2 -= d; } Z.end -= d; return true; };
  /* кусково-лінійно по початках очікування і руху */
  const map = (q, A, B) => { if (q <= A[0]) return B[0] + (q - A[0]); for (let i = 1; i < A.length; i++) if (q <= A[i]) return B[i - 1] + (B[i] - B[i - 1]) * (A[i] > A[i - 1] ? (q - A[i - 1]) / (A[i] - A[i - 1]) : 1); return B[B.length - 1] + (q - A[A.length - 1]); };
  const real = () => { const a = [TIME.drop]; for (const s of stages) a.push(s.t1, s.t2); return a; }, plan = [TIME.drop]; for (const b of base) plan.push(b[1], b[2]);
  Z.plan = q => map(q, real(), plan); Z.real = q => map(q, plan, real());
  return Z; }

export function makeEvents(W, Z, seed) { const L = []; for (const T of EVENTS.shell.t) L.push({ kind: 'shell', T, done: false }); for (const T of EVENTS.crate.t) L.push({ kind: 'crate', T, done: false }); return L.sort((a, b) => a.T - b.T); }
