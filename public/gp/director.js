/* ══════════════════════════════════════════════════════════════
   director.js — телережисер гонки: що показувати, звідки й скільки. Чисті числа: без DOM і three, працює і в node.

   createDirector({ T, rec, pose, mounts, seed }) → D
     D.dur — тривалість показу (с), D.shots — монтажний лист, D.at(w, out) — камера в мить показу w (чиста функція, будь-який порядок викликів).

   Гонка вже записана, тому режисер знає все наперед — як оператор, що двадцять років знімає ту саму трасу:
   1. stage()   — «майданчик»: завіси-перешкоди (відбійники, сітки, трибуни, бокси, щогли, арки) і бібліотека точок зйомки
                  з наперед порахованою видимістю полотна. Один раз на трасу.
   2. сюжет     — чим цікава кожна мить: сутички сусідів, обгони, лідер, помилки; остання третина — боротьба за перемогу.
   3. монтаж    — пошук променем по всій гонці: які плани й коли різати, щоб обгони було видно цілими, а камери не повторювались.
   4. оператори — для кожного плану рука оператора (пружина з запізненням і перельотом), зум наперед, тремтіння, гул від машин поруч.
   Початок (решітка, вогні, старт, перший поворот) і кінець (фініш, повтор, переможець, підсумки) — за сценарієм.

   Кути: yaw = atan2(dx, dz) росте ліворуч; pitch угору додатний. roll > 0 — верх камери хилиться праворуч (up′ = up·cos + right·sin).
   Кадр: ліворуч угорі таблиця (≈18 % ширини), тому машину тримаємо трохи правіше від середини.
   ══════════════════════════════════════════════════════════════ */
import { BLOCK, COUNT } from './camblock.js';

const { PI, sin, cos, tan, atan, atan2, sqrt, abs, min, max, floor, ceil, round, exp, log, hypot, tanh } = Math;
const DEG = PI / 180, ASP = 16 / 9;
const cl = (x, a, b) => (x < a ? a : x > b ? b : x), mix = (a, b, k) => a + (b - a) * k, sm = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const band = (x, a, b, c, d) => sm(a, b, x) * (1 - sm(c, d, x));
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const halfH = f => tan(f * DEG / 2) * ASP;                        // тангенс половини горизонтального кута для вертикального f°
const SUN = (() => { const l = hypot(0.973, 0.170); return [-0.973 / l, 0.170 / l]; })();   // куди (x, z) дивитися, щоб побачити сонце

// ═════════════════════════════════════════════════════════════
//  МАЙДАНЧИК: перешкоди, видимість, точки зйомки
// ═════════════════════════════════════════════════════════════
const P_TOWER = 0, P_WALL = 1, P_KERB = 2, P_ROOF = 3;             // вежа за сіткою · на відбійнику перед сіткою · біля бордюру · дах боксів
const STAGE = new WeakMap(), KS = 8;                               // крок відліків траси для видимості, м
export const lib = { cl, mix, sm, rng, SUN, KS, P_TOWER, P_WALL, P_KERB, P_ROOF };
// що стоїть упоперек полотна (world.js: gantry, adBridge, footBridge): [s, півтовщина, d від, d до, низ, верх]
const OVER = [[0, 0.8, -10.7, 12.3, 7.0, 9.5], [-0.4, 0.25, -2.7, 2.7, 6.05, 7.1], [0, 0.6, 11.5, 12.2, 0, 9.4], [0, 0.6, -10.65, -10, 0, 9.4],
  [1230, 1.3, -13.4, 13.4, 7.6, 10.1], [1230, 1, 13.4, 16, 0, 8.4], [1230, 1, -16, -13.4, 0, 8.4], [785, 2.2, -29, 29, 5.95, 8.1], [788.3, 1.3, 26.4, 29.4, 0, 10.6], [788.3, 1.3, -29.4, -26.4, 0, 10.6]];
const SCREENS = [[331, -48.5, 0.72, 12.8, 3.2, 12], [-312, 312, atan2(-0.8, -0.6), 12.8, 2.8, 11.6], [246, 32, atan2(-0.94, 0.34), 11.2, 3.8, 11.7], [-236, 33, atan2(-0.95, -0.3), 11.2, 3.8, 11.7]];   // великі екрани: x, z, поворот, ширина, низ, верх

function stage(T) {
  let G = STAGE.get(T); if (G) return G; const { N, L } = T, sg = [], mod = s => ((s % L) + L) % L;
  // завіса вздовж траси від s0 до s1 на відстані d(s), від y0 до y1 заввишки
  const run = (s0, s1, d, y0, y1, st = 4) => { const len = mod(s1 - s0) || L, m = max(1, ceil(len / st)); let p = null; for (let k = 0; k <= m; k++) { const s = mod(s0 + len * k / m), q = T.at(s, typeof d === 'function' ? d(s) : d); if (p) sg.push([p.x, p.z, q.x, q.z, y0, y1]); p = q; } };
  const cross = (s, d0, d1, y0, y1) => { const a = T.at(mod(s), d0), b = T.at(mod(s), d1); sg.push([a.x, a.z, b.x, b.z, y0, y1]); };
  const wl = s => T.wallL[T.idx(s)], wr = s => T.wallR[T.idx(s)], pw0 = 2004, pw1 = 196;
  run(0, L, s => wl(s) + 0.5, 0, 4.2); run(pw1, pw0, s => -wr(s) - 0.5, 0, 4.2); run(pw0, pw1, s => -wr(s) - 0.2, 0, 2.85); run(T.sOfX(-112), T.sOfX(44), -10.3, 0, 3.5);
  for (const [a, b, q] of [[290, 372, 1], [500, 596, 1], [1410, 1502, 1], [1626, 1712, 1], [782, 936, -1], [1488, 1628, -1]]) run(a, b, s => q * ((q > 0 ? wl(s) : wr(s)) - 2.15), 0, 1.25);   // шини й пінні блоки
  const [M, T1, BK] = T.stands, Q = T.pit;
  for (const [d, y0, y1] of [[15.3, 0, 3.1], [20.5, 0, 4.9], [25.5, 0, 7.2], [31.5, 0, 10], [38, 0, 15], [14.6, 16.4, 17.6], [20, 15.9, 19.4], [27, 15.4, 20], [34, 15, 20], [45, 0, 18.6]]) run(M.s0, M.s1, d, y0, y1, 12);
  for (const s of [M.s0, M.s1]) { cross(s, 15.4, 25, 0, 7); cross(s, 25, 38, 0, 12); cross(s, 38, 45, 0, 18); cross(s, 14.6, 45, 15.2, 19.5); }
  for (const [d, y1] of [[45, 2.6], [50.5, 6], [59, 9.4]]) run(T1.s0, T1.s1, d, 0, y1, 6); for (const s of [T1.s0, T1.s1]) cross(s, 45, 59, 0, 8);
  for (const [d, y1] of [[18, 2.6], [23, 5.4], [29, 8]]) run(BK.s0, BK.s1, -d, 0, y1, 12); for (const s of [BK.s0, BK.s1]) cross(s, -18, -29, 0, 6.5);
  run(Q.s0, Q.s1, -Q.front, 0, Q.h, 12); run(Q.s0, Q.s1, -20.3, 4.8, 6.3, 12); run(Q.s0, Q.s1, -19.9, 8.7, 9.5, 12); run(Q.s0, Q.s1, -25, 9.4, 12.4, 12); run(Q.s0, Q.s1, -Q.front - Q.depth, 0, 10, 12); for (const s of [Q.s0, Q.s1]) cross(s, -20, -39.5, 0, 9.5);
  { const a = T.sOfX(45), b = T.sOfX(95); run(a, b, -20.6, 13.6, 14.4, 12); run(a, b, -22.8, 0, 18.9, 12); run(a, b, -39, 0, 15, 12); cross(a, -20.6, -39, 0, 14.4); cross(b, -20.6, -39, 0, 14.4); const c = T.sOfX(47), e = T.sOfX(61); run(c, e, -24, 14, 26, 7); run(c, e, -36, 14, 26, 7); cross(c, -24, -36, 14, 26); cross(e, -24, -36, 14, 26); }
  for (const [s, h, d0, d1, y0, y1] of OVER) for (const e of [-h, h]) cross(s + e, d0, d1, y0, y1);
  for (const [x, z, a, w, y0, y1] of SCREENS) sg.push([x - sin(a) * w / 2, z - cos(a) * w / 2, x + sin(a) * w / 2, z + cos(a) * w / 2, y0, y1]);
  const mast = []; for (const q of T.lights) { const onPit = q.side < 0 && (q.s > Q.s0 - 24 || q.s < Q.s1 + 60), p = onPit ? T.at(q.s, -(Q.wall + 0.92)) : q, a = p.psi; mast.push([p.x, p.z]); for (const e of [0, PI / 2]) { const u = sin(a + e) * 0.24, v = cos(a + e) * 0.24; sg.push([p.x - u, p.z - v, p.x + u, p.z + v, 0, 20.3]); } sg.push([p.x - sin(a) * 2.3, p.z - cos(a) * 2.3, p.x + sin(a) * 2.3, p.z + cos(a) * 2.3, 17.9, 20.1]); }

  // просторовий кошик 24 × 24 м і промінь
  const m = sg.length, SD = new Float64Array(m * 6); sg.forEach((q, i) => SD.set([q[0], q[1], q[2] - q[0], q[3] - q[1], q[4], q[5]], i * 6));
  const CS = 24, OX = T.bounds.x0 - 120, OZ = T.bounds.z0 - 120, NX = ceil((T.bounds.x1 + 120 - OX) / CS), NZ = ceil((T.bounds.z1 + 120 - OZ) / CS), bin = Array.from({ length: NX * NZ }, () => []);
  sg.forEach((q, i) => { for (let a = floor((min(q[0], q[2]) - OX) / CS); a <= floor((max(q[0], q[2]) - OX) / CS); a++) for (let b = floor((min(q[1], q[3]) - OZ) / CS); b <= floor((max(q[1], q[3]) - OZ) / CS); b++) if (a >= 0 && b >= 0 && a < NX && b < NZ) bin[b * NX + a].push(i); });
  // чи видно з (x0, y0, z0) точку (x1, y1, z1)
  const los = (x0, y0, z0, x1, y1, z1) => {
    const dx = x1 - x0, dz = z1 - z0, dy = y1 - y0, sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, ex = floor((x1 - OX) / CS), ez = floor((z1 - OZ) / CS), kx = abs(CS / dx), kz = abs(CS / dz); let cx = floor((x0 - OX) / CS), cz = floor((z0 - OZ) / CS), ux = ((dx > 0 ? (cx + 1) * CS + OX - x0 : x0 - OX - cx * CS)) / abs(dx), uz = ((dz > 0 ? (cz + 1) * CS + OZ - z0 : z0 - OZ - cz * CS)) / abs(dz);
    for (let g = 0; g < 160; g++) {
      if (cx >= 0 && cz >= 0 && cx < NX && cz < NZ) { const B = bin[cz * NX + cx]; for (let q = 0; q < B.length; q++) { const o = B[q] * 6, qx = SD[o] - x0, qz = SD[o + 1] - z0, vx = SD[o + 2], vz = SD[o + 3], c = dx * vz - dz * vx; if (c > -1e-9 && c < 1e-9) continue; const u = (qx * vz - qz * vx) / c; if (u < 0.0005 || u > 0.99) continue; const w = (qx * dz - qz * dx) / c; if (w < 0 || w > 1) continue; const y = y0 + dy * u; if (y > SD[o + 4] && y < SD[o + 5]) return false; } }
      if (cx === ex && cz === ez) return true; if (ux < uz) { ux += kx; cx += sx; } else { uz += kz; cz += sz; }
    } return true;
  };

  // ── точки зйомки ──
  const cams = [], R0 = rng(4021), clear = (x, z, d) => { for (let i = 0; i < N; i += 3) if ((x - T.x[i]) ** 2 + (z - T.z[i]) ** 2 < d * d) return false; return true; };
  const put = (type, s, d, y) => { s = mod(s); if (min(s, L - s) < 4 && type !== P_ROOF) s = s < L / 2 ? 5 : L - 5; for (let q = 0; q < 6; q++) { const p = T.at(s, d); if (!mast.some(e => hypot(e[0] - p.x, e[1] - p.z) < 1.9)) break; s = mod(s + 1.2); }
    const p = T.at(s, d), own = abs(d) - 0.35; if (!clear(p.x, p.z, own)) return; const i = T.idx(s); cams.push({ id: cams.length, type, x: p.x, y, z: p.z, s, d, side: d > 0 ? 1 : -1, lx: T.x[i], lz: T.z[i] }); };
  for (let s = 9; s < L; s += 26) for (const q of [1, -1]) { const w = q > 0 ? wl(s) : wr(s), pit = q < 0 && (s > pw0 || s < pw1); put(P_TOWER, s, q * (w + (pit ? 0.75 : 0.95)), 5.1 + 1.3 * R0()); }
  for (let s = 22; s < L; s += 26) for (const q of [1, -1]) { const w = q > 0 ? wl(s) : wr(s); put(P_WALL, s, q * (w - 0.12), 1.7 + 0.35 * R0()); }
  for (const c of T.corners) { const inn = c.dir, L2 = c.len / 2; for (const [q, o] of [[inn, -2], [inn, 14], [-inn, L2 + 16], [-inn, L2 + 34], [-inn, -L2 - 14]]) { const s = mod(c.apex + o), w = q > 0 ? wl(s) : wr(s); put(P_KERB, s, q * min(9.35, w - 0.55), 0.24 + 0.2 * R0()); } }
  for (let s = 1090; s < 1380; s += 48) for (const q of [1, -1]) put(P_KERB, s + q * 11, q * 9.9, 0.3 + 0.15 * R0());
  for (let s = 1890; s < L + 230; s += 52) { const q = mod(s); put(P_KERB, q, wl(q) - 0.7, 0.32); }
  for (let x = -195; x < 185; x += 38) if (x < 38 || x > 100) put(P_ROOF, T.sOfX(x), -20.75, 11.1);
  put(P_ROOF, T.sOfX(97.5), -20.75, 11.1);
  // видимість: для кожної точки — відліки полотна (обидва краї), і навпаки: хто бачить відлік
  const K = floor(L / KS), who = Array.from({ length: K }, () => []), A = [], B = []; for (let k = 0; k < K; k++) { A.push(T.at(k * KS, 3.7)); B.push(T.at(k * KS, -3.7)); }
  for (const c of cams) { c.vis = new Uint8Array(K); const R = [290, 270, 125, 250][c.type]; for (let k = 0; k < K; k++) { const a = A[k], b = B[k], r = hypot(a.x - c.x, a.z - c.z); if (r > R || !los(c.x, c.y, c.z, a.x, 0.6, a.z) || !los(c.x, c.y, c.z, b.x, 0.6, b.z)) continue; c.vis[k] = 1; } }
  // будівлі, банери й дерева (camblock.js): 2 — стіни не заважають, але щось стоїть на заваді
  if (cams.length === COUNT) for (const id in BLOCK) { const z = BLOCK[id], v = cams[id].vis; for (let i = 0; i < z.length; i += 2) for (let k = z[i]; k <= z[i + 1]; k++) if (v[k]) v[k] = 2; }
  for (const c of cams) { const v = c.vis.slice(); c.free = k => v[k] > 0; for (let k = 0; k < K; k++) if (v[k] === 1) who[k].push(c); else c.vis[k] = 0; }
  G = { los, cams, who, K, mast, mod }; STAGE.set(T, G); return G;
}

// ═════════════════════════════════════════════════════════════
//  ЗНІМАЛЬНА ГРУПА: операторські прийоми над записом руху (спільні для готової гонки й живого ефіру, livedir.js).
//  Запис може рости: перед новим планом викликати sync().
// ═════════════════════════════════════════════════════════════
export function createCrew({ T, rec, pose, mounts, rnd }) {
  const ST = stage(T), { los, cams, who, K } = ST, { L, ds, N } = T, n = rec.n, hz = rec.hz || 60, RS = rec.S, RD = rec.D, RV = rec.V; let F = 1, tEnd = 0; const sync = () => { F = rec.frames; tEnd = max(0, (F - 1.01) / hz); return tEnd; }; sync();
  const MT = Object.assign({ tcam: [0, 1.05, -0.4], nosecam: [0, 0.55, 1.6], rwingcam: [0, 1.0, -2.3], helmet: [0, 0.8, 0] }, mounts || {});

  // ── машина в мить t: точка, напрям траси, швидкість (без тригонометрії — викликається сотні тисяч разів) ──
  const trk = (s, d, o) => { let f = s / ds; f -= floor(f / N) * N; let i = f | 0; if (i >= N) i = 0; const j = i + 1 === N ? 0 : i + 1, k = f - i, nx = T.nx[i] + (T.nx[j] - T.nx[i]) * k, nz = T.nz[i] + (T.nz[j] - T.nz[i]) * k; o.x = T.x[i] + (T.x[j] - T.x[i]) * k + nx * d; o.z = T.z[i] + (T.z[j] - T.z[i]) * k + nz * d; o.tx = -nz; o.tz = nx; return o; };
  const car = (t, i, o) => { const x = cl(t * hz, 0, F - 1.001), f = x | 0, k = x - f, a = f * n + i, b = a + n; o.S = RS[a] + (RS[b] - RS[a]) * k; o.d = RD[a] + (RD[b] - RD[a]) * k; o.v = RV[a] + (RV[b] - RV[a]) * k; return trk(o.S, o.d, o); };
  const when = (i, S) => { let a = 0, b = F - 1; if (RS[b * n + i] <= S) return tEnd; while (b - a > 1) { const m = (a + b) >> 1; if (RS[m * n + i] < S) a = m; else b = m; } const u = RS[a * n + i], v = RS[b * n + i]; return (a + (v > u ? cl((S - u) / (v - u), 0, 1) : 0)) / hz; };   // коли машина i проїде S метрів
  const order = t => { const o = [], f = cl(round(t * hz), 0, F - 1) * n; for (let i = 0; i < n; i++) { let q = i - 1; const S = RS[f + i]; while (q >= 0 && RS[f + o[q]] < S) { o[q + 1] = o[q]; q--; } o[q + 1] = i; } return o; };
  const path = (i, t0, t1, dt) => { const o = []; for (let t = t0; t <= t1 + 1e-6; t += dt) { const c = car(t, i, {}); c.k = smp(c.S); o.push(c); } return o; };   // шлях машини відліками: k — відлік траси
  const smp = S => { const k = floor((((S % L) + L) % L) / KS); return k >= K ? K - 1 : k; };   // відлік траси для видимості

  // ═════ операторська: будь-який план зводиться до таблиць 60 Гц у часі гонки ═════
  const gauss = (A, sig) => { const m = A.length, r = max(1, round(sig * 0.9)); let B = A; for (let p = 0; p < 3; p++) { const C = new Float64Array(m); let s = 0; for (let k = -r; k <= r; k++) s += B[cl(k, 0, m - 1)]; for (let i = 0; i < m; i++) { C[i] = s / (2 * r + 1); s += B[min(m - 1, i + r + 1)] - B[max(0, i - r)]; } B = C; } return B; };
  /* рука оператора: пружина 2-го порядку за цілллю, яку він бачить із запізненням lag і передбачає за швидкістю;
     похибка обмежена часткою кадру lim[i] і згладжена, тож на найближчому прольоті машина «тікає» вперед, але з кадру не виходить і не смикається */
  const follow = (A, w, z, lag, lim) => {
    const m = A.length, O = new Float64Array(m), dt = 1 / 120, L60 = lag * 60; let y = A[0], v = (A[1] - A[0]) * 60;
    for (let i = 0; i < m; i++) { const q = max(0, i - L60), k = q | 0, f = q - k, a = A[k] + (A[min(m - 1, k + 1)] - A[k]) * f, d = (A[min(m - 1, k + 1)] - A[max(0, k - 1)]) * (k > 0 && k < m - 1 ? 30 : 60), g = a + d * lag; for (let u = 0; u < 2; u++) { v += (w * w * (g + d * dt * u - y) + 2 * z * w * (d - v)) * dt; y += v * dt; } const l = lim[i]; O[i] = l * tanh((y - A[i]) / l); } const E = gauss(O, 7); for (let i = 0; i < m; i++) O[i] = A[i] + E[i]; return O;
  };
  const C1 = {}, C2 = {}, EX = [0, 0, 0, 0];
  // межі машини з точки (cx, cy, cz): EX = [ліво, право (кути відносно напрямку на центр), низ, верх]; повертає напрям на центр
  const extent = (o, cx, cy, cz) => { const dx = o.x - cx, dz = o.z - cz, r = sqrt(dx * dx + dz * dz), y = atan2(dx, dz); let lo = 9, hi = -9, rn = r; for (let q = 0; q < 4; q++) { const a = q & 1 ? 2.75 : -2.75, b = q & 2 ? 1.0 : -1.0, ex = dx + o.tx * a + o.tz * b, ez = dz + o.tz * a - o.tx * b, g = atan2(ex * dz - ez * dx, dx * ex + dz * ez); if (g < lo) lo = g; if (g > hi) hi = g; const e = sqrt(ex * ex + ez * ez); if (e < rn) rn = e; } EX[0] = hi; EX[1] = lo; EX[2] = atan2(-cy, max(rn, 0.5)); EX[3] = atan2(1.05 - cy, max(1.05 > cy ? rn : r, 0.5)); return y; };
  const near2 = (g, x, z, t) => { let e = 0; for (let i = 0; i < n; i++) { car(t, i, C2); const q = (C2.x - x) ** 2 + (C2.z - z) ** 2; if (q < 900) e += (C2.v / 80) ** 2 / (1 + q / 22); } return e; };   // гул: наскільки близько й швидко пролітають машини

  /* План із наведенням на машини. P — точка {x, y, z} або рухома {X, Y, Z} (таблиці від t0 − PRE/60); a — головна машина, b — друга (−1 — немає).
     o: grp — список машин загального плану; fill/fillV — яку частку кадру займає тема, tight — ширше (>1) чи крупніше; f0/f1 — межі об'єктива;
     xc/yc/lead — місце теми в кадрі й запас попереду; split — мить, коли пару вже не тримаємо, а лишаємо головну; w/z/lag/lim — рука; sig — плавність зуму; amp — тремтіння */
  const PRE = 80;
  function aim(P, t0, t1, a, b, o = {}) {
    const m = ceil((t1 - t0) * 60) + 40, M2 = PRE + m, A = () => new Float64Array(M2), c0 = A(), l1 = A(), h1 = A(), d1 = A(), u1 = A(), l2 = A(), h2 = A(), d2 = A(), u2 = A(), kp = A(), rr = A(), en = A(), mv = !!P.X, list = o.grp ? o.grp.filter(g => g !== a) : b >= 0 ? [b] : [], pair = list.length > 0; let py = 0, env = 0, kk = 1; if (a < 0) a = o.grp[0];
    for (let i = 0; i < M2; i++) {
      const t = cl(t0 + (i - PRE) / 60, 0, tEnd), x = mv ? P.X[i] : P.x, y = mv ? P.Y[i] : P.y, z = mv ? P.Z[i] : P.z; car(t, a, C1); let c = extent(C1, x, y, z); const r = rr[i] = hypot(C1.x - x, C1.z - z);
      if (i) { while (c - py > PI) c -= 2 * PI; while (c - py < -PI) c += 2 * PI; } py = c; c0[i] = c; let lo = l1[i] = EX[1], hi = h1[i] = EX[0], dn = d1[i] = EX[2], up = u1[i] = EX[3];
      if (pair) { for (const g of list) { car(t, g, C2); const e = extent(C2, x, y, z), d = atan2(sin(e - c), cos(e - c)); lo = min(lo, d + EX[1]); hi = max(hi, d + EX[0]); dn = min(dn, EX[2]); up = max(up, EX[3]); } l2[i] = lo; h2[i] = hi; d2[i] = dn; u2[i] = up; let k = 1 - sm(0.82, 1.12, hi - lo); if (o.split) k *= 1 - sm(o.split - 0.45, o.split, t); if (i > PRE || k < 0.5) kk = min(kk, k); kp[i] = i <= PRE ? k : kk; }   // пара розійшлася — далі ведемо лише головну машину
      if (o.rum && r < 60) env = max(env * 0.952, min(1.6, near2(0, x, z, t))); else env *= 0.952; en[i] = env;
    }
    const Kp = pair ? gauss(kp, 9) : kp, yw = A(), pt = A(), lf = A(), ft = A(), sd = A(), fw = (o.fill || (pair ? 0.56 : 0.42)) / (o.tight || 1), fv = (o.fillV || (pair ? 0.36 : 0.31)) / (o.tight || 1), f0 = o.f0 || 2.8, f1 = o.f1 || 42;
    for (let i = 0; i < M2; i++) { const k = Kp[i], lo = mix(l1[i], l2[i], k), hi = mix(h1[i], h2[i], k), dn = mix(d1[i], d2[i], k), up = mix(u1[i], u2[i], k), wd = hi - lo, ht = up - dn, gr = o.grow === 0 ? 1 : mix(1, 0.72, sm(25, 150, rr[i])); yw[i] = c0[i] + (lo + hi) / 2; pt[i] = (dn + up) / 2; lf[i] = log(cl(max(wd / (fw * gr), ht * ASP / (fv * gr)), 1e-3, 1.9)); ft[i] = log(cl(max(wd / 0.84, ht * ASP / 0.74), 1e-3, 1.9)); }
    // зум: оператор веде його наперед; потім — не вужче, ніж треба, щоб машина влізла
    const hh = A(), lim0 = log(2 * atan(halfH(f0))), lim1 = log(2 * atan(halfH(f1))); for (let i = 0; i < M2; i++) lf[i] = cl(lf[i], lim0, lim1); let Z = gauss(lf, (o.sig || 0.5) * 60); for (let i = 0; i < M2; i++) { let q = Z[i]; for (let j = max(0, i - 5); j <= min(M2 - 1, i + 5); j++) if (ft[j] > q) q = ft[j]; hh[i] = cl(q, lim0, lim1); } Z = gauss(hh, 6);
    const lm = A(), lv = A(), yc = o.yc === undefined ? -0.07 : o.yc, xc = o.xc === undefined ? 0.15 : o.xc, V = gauss(yw, 12), lk = o.lim || 0.2;
    for (let i = 0; i < M2; i++) { const h = tan(exp(Z[i]) / 2); hh[i] = h; const w = (V[min(M2 - 1, i + 1)] - V[max(0, i - 1)]) * 30, lead = (o.lead === undefined ? 0.1 : o.lead) * tanh(w / atan(h) * 0.9); sd[i] = xc + lead; lm[i] = atan(h) * lk; lv[i] = atan(h / ASP) * lk; }
    const sx = gauss(sd, 20), Y = A(), Q = A(); for (let i = 0; i < M2; i++) { Y[i] = yw[i] + atan(sx[i] * hh[i]); Q[i] = pt[i] - atan(yc * hh[i] / ASP); }
    const w = o.w || 8.5, YO = follow(Y, w, o.z || 0.6, o.lag || 0.08, lm), PO = follow(Q, w * 0.8, 0.75, 0.05, lv), DO = gauss(rr, 6), cut = B => Float32Array.from(B.subarray(PRE)), FO = A(); for (let i = 0; i < M2; i++) FO[i] = 2 * atan(hh[i] / ASP) / DEG;
    return { t0, m, yaw: cut(YO), pit: cut(PO), fov: cut(FO), dst: cut(DO), env: cut(en), pos: mv ? { X: Float32Array.from(P.X.subarray(PRE)), Y: Float32Array.from(P.Y.subarray(PRE)), Z: Float32Array.from(P.Z.subarray(PRE)) } : null, x: P.x, y: P.y, z: P.z, amp: o.amp === undefined ? 0.00021 : o.amp };
  }

  /* Камера біля бордюру: стоїть нерухомо, машини виростають із далини й одна за одною пролітають повз; a — остання з них, план кінчається на ній */
  function fixed(c, t0, tp, a) {   // r.ta — коли машина ще вся в кадрі, r.te — кінець плану: щойно вона вилетіла
    const m = ceil((tp - t0) * 60) + 60, mk = v => new Float32Array(m).fill(v); let py = null, e = 0, lo = 99, hi = -99, ta = t0; for (let t = t0; t <= tp - 0.13; t += 0.05) { car(t, a, C1); let y = atan2(C1.x - c.x, C1.z - c.z); if (py !== null) { while (y - py > PI) y -= 2 * PI; while (y - py < -PI) y += 2 * PI; } py = y; if (max(hi, y) - min(lo, y) > 0.98) break; lo = min(lo, y); hi = max(hi, y); e = y; ta = t; }
    const hw = cl(max(hi - lo, 0.12) / 1.38, atan(halfH(20)), atan(halfH(41))), f = 2 * atan(tan(hw) / ASP) / DEG, y0 = hi - e < e - lo ? e - atan(0.5 * tan(hw)) : e + atan(0.88 * tan(hw)), R = { t0, m, yaw: mk(y0), pit: mk(0.012 + 0.10 * tan(hw) / ASP), fov: mk(f), dst: mk(9), env: mk(0), pos: null, x: c.x, y: c.y, z: c.z, amp: 0.0003, fix: true, ta, te: max(t0 + 2, min(tp + 0.12, ta + 0.25)) }; let env = 0;   // ліву п'яту частину кадру закриває таблиця — там машину не тримаємо
    for (let i = 0; i < m; i++) { const t = t0 + i / 60; env = max(env * 0.94, min(1.6, near2(0, c.x, c.z, t))); R.env[i] = env * 1.7; car(t, a, C1); const u = i / m; R.yaw[i] = y0 + (py - y0) * 0.05 * sm(0, 1, u); R.dst[i] = cl(hypot(C1.x - c.x, C1.z - c.z), 6, 26); } return R;
  }

  // план за ключовими кадрами: камера пливе, тема (точка) стоїть у заданому місці кадру. ключ: { k 0…1, x, y, z, px, py, pz, xc, yc, f }
  function glide(keys, t0, t1, o = {}) {
    const m = ceil((t1 - t0) * 60) + 40, mk = () => new Float32Array(m), R = { t0, m, yaw: mk(), pit: mk(), fov: mk(), dst: mk(), env: mk(), pos: { X: mk(), Y: mk(), Z: mk() }, amp: o.amp === undefined ? 0.0009 : o.amp }; let py = null;
    for (let i = 0; i < m; i++) {
      const u0 = i / ((t1 - t0) * 60), u = cl(u0, 0, 1), g = mix(u, sm(0, 1, u), 0.55) + max(0, u0 - 1); let q = 0; while (q < keys.length - 2 && g > keys[q + 1].k) q++; const A = keys[q], B = keys[q + 1], k = (g - A.k) / (B.k - A.k), P = keys[max(0, q - 1)], S = keys[min(keys.length - 1, q + 2)];
      const c = h => { const a = A[h], b = B[h], da = q > 0 ? (b - P[h]) / (B.k - P.k) * (B.k - A.k) : b - a, db = q < keys.length - 2 ? (S[h] - a) / (S.k - A.k) * (B.k - A.k) : b - a, k2 = k * k, k3 = k2 * k; return a * (2 * k3 - 3 * k2 + 1) + da * (k3 - 2 * k2 + k) + b * (3 * k2 - 2 * k3) + db * (k3 - k2); };
      const x = c('x'), y = c('y'), z = c('z'), dx = c('px') - x, dy = c('py') - y, dz = c('pz') - z, f = c('f'), h = halfH(f), r = hypot(dx, dz); let yw = atan2(dx, dz) + atan(c('xc') * h); if (py !== null) { while (yw - py > PI) yw -= 2 * PI; while (yw - py < -PI) yw += 2 * PI; } py = yw;
      R.pos.X[i] = x; R.pos.Y[i] = y; R.pos.Z[i] = z; R.yaw[i] = yw; R.pit[i] = atan2(dy, r) - atan(c('yc') * h / ASP); R.fov[i] = f; R.dst[i] = hypot(r, dy);
    } return R;
  }

  // гелікоптер: летить за згладженим шляхом теми й повільно обходить її; азимут — де немає перешкод і краще світло
  function heli(t0, t1, a, b, o = {}) {
    const m = ceil((t1 - t0) * 60) + 40, M2 = PRE + m, X = new Float64Array(M2), Z = new Float64Array(M2), list = o.grp || (b >= 0 ? [a, b] : [a]); for (let i = 0; i < M2; i++) { const t = cl(t0 + (i - PRE) / 60, 0, tEnd); let x = 0, z = 0; for (const g of list) { car(t, g, C1); x += C1.x; z += C1.z; } X[i] = x / list.length; Z[i] = z / list.length; }
    const CX = gauss(X, 66), CZ = gauss(Z, 66), mid = (PRE + (M2 - 40)) >> 1, R = o.R || 105, h = o.h || 68, tr = o.tr === undefined ? 0.72 : o.tr, wr = (o.turn === undefined ? 0.075 : o.turn) * (rnd() < 0.5 ? 1 : -1); let best = null, bs = -1e9;
    const pos = (al, w, i) => { const u = al + w * (i - mid) / 60; return [CX[mid] + (CX[i] - CX[mid]) * tr + sin(u) * R, CZ[mid] + (CZ[i] - CZ[mid]) * tr + cos(u) * R]; };
    const tx = CX[min(M2 - 1, mid + 30)] - CX[max(0, mid - 30)], tz = CZ[min(M2 - 1, mid + 30)] - CZ[max(0, mid - 30)], hd = atan2(tx, tz), sun = atan2(SUN[0], SUN[1]);
    for (let q = 0; q < 16; q++) for (const s of [1, -1]) { const al = q * PI / 8, w = wr * s; let v = 0, c = 0; for (let i = PRE; i < M2 - 40; i += 20) { const p = pos(al, w, i); for (const g of list.slice(0, 3)) { car(t0 + (i - PRE) / 60, g, C1); c++; if (los(p[0], h, p[1], C1.x, 0.5, C1.z)) v++; } } const rel = abs(atan2(sin(al - hd), cos(al - hd))), k = v / c * 6 - 6 + 0.5 * band(rel, 0.1, 0.7, 1.9, 2.8) + 0.35 * cos(al - sun) + rnd() * 0.25 + (o.az === undefined ? 0 : 3 * cos(al - o.az)); if (k > bs || !best) { bs = k; best = [al, w]; } }
    const PX = new Float64Array(M2), PZ = new Float64Array(M2), PY = new Float64Array(M2), dh = (rnd() - 0.6) * 9; for (let i = 0; i < M2; i++) { const p = pos(best[0], best[1], i); PX[i] = p[0]; PZ[i] = p[1]; PY[i] = h + dh * (i - mid) / 360 + sin(i / 97) * 0.4; }
    return aim({ X: PX, Y: PY, Z: PZ }, t0, t1, a, b, Object.assign({ f0: 7, f1: 34, w: 3.6, z: 0.85, lag: 0.05, lim: 0.16, sig: 1.1, amp: 0.00016, fill: b >= 0 || o.grp ? 0.4 : 0.2, fillV: 0.34, lead: 0.08, xc: 0.14, grow: 0 }, o));
  }

  // камера-дрон за машиною: той самий шлях із запізненням, трохи вище за дахи
  function chase(t0, t1, a, b, o = {}) {
    const m = ceil((t1 - t0) * 60) + 40, M2 = PRE + m, X = new Float64Array(M2), Y = new Float64Array(M2), Z = new Float64Array(M2), D = new Float64Array(M2), back = o.back || 9.5; for (let i = 0; i < M2; i++) { car(cl(t0 + (i - PRE) / 60, 0, tEnd), a, C1); D[i] = C1.d; X[i] = C1.S; }
    const DS = gauss(D, 26), SS = gauss(X, 9); for (let i = 0; i < M2; i++) { trk(SS[i] - back, DS[i] * 0.8 + (o.off || 0), C1); X[i] = C1.x; Z[i] = C1.z; Y[i] = (o.h || 2.9) + sin(i / 41) * 0.10; }
    return aim({ X: gauss(X, 5), Y, Z: gauss(Z, 5) }, t0, t1, a, b, Object.assign({ f0: 36, f1: 44, w: 6, z: 0.7, lag: 0.05, lim: 0.2, amp: 0.0007, xc: 0.1, yc: -0.18, lead: 0, grow: 0 }, o));
  }

  const pt = (s, d) => T.at(((s % L) + L) % L, d), key = (k, s, d, y, ps, pd, py, xc, yc, f) => { const a = pt(s, d), b = pt(ps, pd); return { k, x: a.x, y, z: a.z, px: b.x, py, pz: b.z, xc, yc, f }; };   // точка траси; ключовий кадр для glide

  const median = (A, m) => { const q = Array.from(A.subarray(0, max(1, m - 40))).sort((x, y) => x - y); return q[q.length >> 1]; };
  const passT = (c, i, t0, t1) => { let pv = -1; for (let t = t0; t <= t1; t += 1 / 60) { car(t, i, C1); const q = (c.x - C1.x) * C1.tx + (c.z - C1.z) * C1.tz; if (pv > 0 && q <= 0) return t; pv = q; } return 0; };   // коли машина i порівняється з точкою

  // перевірка матеріалу: чи в кадрі головна машина (і друга під час обгону), чи нічого не затуляє, чи ніхто не чиркне об'єктив
  const Vq = {}, inside = o => { const dx = o.x - Vq.x, dy = 0.5 - Vq.y, dz = o.z - Vq.z, p = Vq.pit, y = Vq.yaw, f = dx * sin(y) + dz * cos(y), rt = -(dx * cos(y) - dz * sin(y)), fz = f * cos(p) + dy * sin(p), up = dy * cos(p) - f * sin(p); if (fz < 0.3) return false; const h = halfH(Vq.fov); return abs(rt / fz) < h * 0.96 && abs(up / fz) < h / ASP * 0.96; };
  function check(r) {
    if (r.on) return { in: 1, vis: 1, near: 9, both: 1 }; let c = 0, ok = 0, vis = 0, near = 99, bo = 0, bc = 0; const ev = r.ev && r.ev.k !== 'error' ? r.ev : null;
    for (let t = r.t0; t < r.t1; t += 0.05) { put(r, (t - r.t0) * 60, t, Vq, false); if (r.a >= 0) { car(t, r.a, C1); c++; if (inside(C1)) ok++; if (los(Vq.x, Vq.y, Vq.z, C1.x, 0.6, C1.z)) vis++; } if (ev && r.b >= 0 && t > ev.t - ev.a && t < ev.t + ev.b) { car(t, r.b, C2); bc++; if (inside(C2) && los(Vq.x, Vq.y, Vq.z, C2.x, 0.6, C2.z)) bo++; } if (Vq.y < 2.4) for (let g = 0; g < n; g++) { car(t, g, C2); const ex = C2.x - Vq.x, ez = C2.z - Vq.z; if (ex * ex + ez * ez > 90) continue; const u = abs(ex * C2.tx + ez * C2.tz) - 2.85, w = abs(ex * C2.tz - ez * C2.tx) - 1.05; near = min(near, u > 0 || w > 0 ? hypot(max(0, u), max(0, w)) : 0); } }
    return { in: c ? ok / c : 1, vis: c ? vis / c : 1, near, both: bc ? bo / bc : 1 };
  }

  // положення камери з таблиць: x — номер відліку (дробовий), t — час гонки, shake — чи тремтіти
  const cr = (A, x) => { const m = A.length - 1; if (x <= 0) return A[0]; if (x >= m) return A[m]; const i = x | 0, k = x - i, a = A[i ? i - 1 : 0], b = A[i], c = A[i + 1], d = A[i + 2 > m ? m : i + 2]; return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a))); };
  const n1 = (t, p) => 0.5 * sin(t * 3.7 + p) + 0.32 * sin(t * 8.9 + p * 1.7) + 0.18 * sin(t * 19.3 + p * 2.9), n2 = (t, p) => 0.42 * sin(t * 67 + p) + 0.34 * sin(t * 109 + p * 2.3) + 0.24 * sin(t * 158 + p * 3.1);
  function put(r, x, t, o, shake = true) {
    if (r.pos) { o.x = cr(r.pos.X, x); o.y = cr(r.pos.Y, x); o.z = cr(r.pos.Z, x); } else { o.x = r.x; o.y = r.y; o.z = r.z; }
    let y = cr(r.yaw, x), p = cr(r.pit, x), rl = 0; o.fov = cr(r.fov, x); o.dist = cr(r.dst, x);
    if (shake) { const e = cr(r.env, x) * 0.0042, s = r.sd || 0, a = r.amp; y += a * n1(t, s) + e * n2(t, s + 1); p += a * 0.8 * n1(t, s + 2.1) + e * 1.15 * n2(t, s + 4); rl = a * 0.9 * n1(t * 0.7, s + 3.3) + e * 0.7 * n2(t, s + 7); }
    o.yaw = y; o.pit = p; o.roll = rl; return o;
  }

  // темп часу: ділянки [тривалість у часі гонки, темп]; плавний перехід між ними
  const pace = (t0, seg) => { const st = 1 / 120, A = [t0], end = t0 + seg.reduce((a, s) => a + s[0], 0); let t = t0, r = seg[0][1], e = t0 + seg[0][0], q = 0; while (t < end - 1e-6 && A.length < 6000) { while (q < seg.length - 1 && t >= e) { q++; e += seg[q][0]; } r += (seg[q][1] - r) * min(1, st * 13); t += r * st; A.push(min(t, end)); } return { A: Float64Array.from(A), dur: (A.length - 1) * st }; };

  /* камера на машині: точка й напрям — у її осях, тож горизонт хилиться разом із кузовом.
     onboard — над повітрозабірником уперед, sideL/sideR — збоку від дуги з дзеркалом, back — з-над голови назад через власне крило з ніком, rear — із заднього крила назад, nose — з носа над самим асфальтом, face — з носа пілотові в обличчя */
  const O1 = {}, Q1 = {}, Q2 = {}, Q3 = {}, off = (m, x, y, z) => [m[0] + x, m[1] + y, m[2] + z], ONB = { onboard: [off(MT.tcam, 0, 0.065, 0.09), -0.115, 1, 50], sideL: [off(MT.tcam, 0.32, -0.07, 0.28), -0.12, 1, 46], sideR: [off(MT.tcam, -0.32, -0.07, 0.28), -0.12, 1, 46], back: [off(MT.tcam, 0, 0.13, -0.1), -0.122, -1, 48], rear: [off(MT.rwingcam, 0, 0.03, -0.04), -0.055, -1, 42], nose: [off(MT.nosecam, 0, 0.05, 0), 0.012, 1, 48], face: [[0, 1.27, 1.42], -0.36, -1, 33] };
  function mounted(r, t, o) {
    const i = r.a, s = pose.at(t, i, O1), k = r.on, [m, sl, dz, fv] = ONB[k], v = min(1, s.v / 80), g = r.sd, vb = 0.0004 + 0.0015 * v * v + (s.flg & 8 ? 0.004 * v : 0), jx = vb * n2(t, g), jy = vb * 1.3 * n2(t, g + 2) + 0.0009 * n1(t * 1.6, g), D = 10;
    pose.world(s, m[0], m[1], m[2], Q1); pose.world(s, m[0] + jx * D, m[1] + (sl + jy) * D, m[2] + dz * D, Q2); pose.world(s, m[0], m[1] + 1, m[2], Q3); o.x = Q1.x; o.y = Q1.y; o.z = Q1.z; o.lx = Q2.x; o.ly = Q2.y; o.lz = Q2.z;
    let fx = Q2.x - Q1.x, fy = Q2.y - Q1.y, fz = Q2.z - Q1.z; const l = hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l; const h = hypot(fx, fz), rx = -fz / h, rz = fx / h, ux = Q3.x - Q1.x, uy = Q3.y - Q1.y, uz = Q3.z - Q1.z; o.roll = atan2(ux * rx + uz * rz, uy * h - (ux * fx + uz * fz) * fy / h) * 1.6 + 0.0011 * v * n2(t, g + 5);
    o.fov = fv; o.near = 0.05; o.dist = k === 'face' ? 1.6 : 14; o.fstop = k === 'face' ? 8 : 14; if (r.b >= 0) { car(t, r.b, C1); o.dist = max(4, hypot(C1.x - o.x, C1.z - o.z)); }
  }

  // вечірня панорама вздовж прямої: тло підсумків; u — секунди від початку
  const sunset = (r, u, out) => { const q = u + 6, x = r.x - q * 1.5, y = r.y + 1.2 * sin(q * 0.11), z = r.z - 0.25 * q; out.x = x; out.y = y; out.z = z; const yw = atan2(SUN[0], SUN[1]) + 0.20 + 0.03 * sin(q * 0.07), p = -0.085; out.lx = x + sin(yw) * 100; out.ly = y + tan(p) * 100; out.lz = z + cos(yw) * 100; out.roll = 0.003 * sin(q * 0.4); out.fov = 34; out.near = 1; out.dist = 220; out.fstop = 8; return out; };
  // знятий план → камера кадру: t — час гонки
  const shot = (r, t, out) => {
    if (r.on) { mounted(r, t, out); return out; }
    put(r, (t - r.t0) * 60, t, out); const cp = cos(out.pit), d = max(1, out.dist); out.lx = out.x + sin(out.yaw) * cp * d; out.ly = out.y + sin(out.pit) * d; out.lz = out.z + cos(out.yaw) * cp * d;
    const lens = sm(16, 5, out.fov); out.near = out.y < 1 || d < 12 ? 0.1 : mix(0.3, 1, lens); out.fstop = r.fs || (r.cam === 'heli' ? 6.3 : r.fix ? 9 : mix(6.3, 4, lens)); if (r.heat !== undefined) out.heat = r.heat; else if (out.fov < 12 && r.cam !== 'heli') out.heat = sm(70, 230, d) * (1 - sm(3, 11, out.y)) * lens;
    return out;
  };
  return { ST, sync, trk, car, when, order, path, smp, gauss, near2, aim, fixed, glide, heli, chase, pt, key, median, passT, check, put, pace, mounted, sunset, shot, PRE, C1, C2, MT };
}

// ═════════════════════════════════════════════════════════════
//  РЕЖИСЕР
// ═════════════════════════════════════════════════════════════
// Робота чимала (до 0,3 с), тому вона порізана на шматочки: direct() час від часу каже «можна перепочити» (yield) — див. soft() у main.js. createDirector — те саме одним махом.
export function createDirector(o) { const g = direct(o); let r; do r = g.next(); while (!r.done); return r.value; }
export function* direct({ T, rec, pose, mounts, seed = 1 }) {
  const { L } = T, n = rec.n, hz = rec.hz || 60, F = rec.frames, RS = rec.S, RD = rec.D, RV = rec.V, rnd = rng(Math.imul(seed | 0, 7717) + 91), tEnd = (F - 1.01) / hz, crew = createCrew({ T, rec, pose, mounts, rnd });
  const { ST, trk, car, when, order, path, smp, gauss, aim, fixed, glide, heli, chase, pt, key, median, passT, check, pace, mounted, sunset, shot, PRE, C1, C2, MT } = crew, { los, cams, who, K } = ST;
  const fin = rec.finish, tf = rec.finishT[fin[0]], tGo = rec.tGo, tOn = rec.tOn && rec.tOn.length ? rec.tOn : [tGo - 5], race = tf - tGo, winner = fin[0], f2 = n > 1 ? fin[1] : -1, gap2 = n > 1 ? rec.finishT[f2] - tf : 99; yield;

  // ═════════════════════════════════════════════════════════════
  //  СЮЖЕТ
  // ═════════════════════════════════════════════════════════════
  const EVN = (rec.events || []).filter(e => e.a >= 0);
  const overtakes = []; for (const e of EVN) if (e.type === 'overtake' && e.b >= 0) overtakes.push({ t: e.t, a: e.a, b: e.b, pos: e.pos }); for (const e of EVN) if (e.type === 'lead' && e.b >= 0 && !overtakes.some(o => o.pos === 1 && abs(o.t - e.t) < 0.8)) overtakes.push({ t: e.t, a: e.a, b: e.b, pos: 1 }); overtakes.sort((a, b) => a.t - b.t);
  const WP = [0, 1, 0.84, 0.74, 0.62, 0.55, 0.49, 0.44, 0.4, 0.36, 0.33], wPos = p => WP[p] || 0.3;
  const late = t => sm(0.6, 0.69, (t - tGo) / race), early = t => 1 - sm(14, 30, t - tGo);   // late — остання третина: лише боротьба за перемогу; early — перше коло, усі купою
  const evW = e => { const z = late(e.t), w = e.pos === 1 ? 4.4 : e.pos === 2 ? 2.5 : e.pos === 3 ? 2.1 : e.pos <= 5 ? 1.5 : e.pos <= 8 ? 1.1 : e.pos <= 12 ? 0.75 : 0.55; return w * (e.a === winner ? 1.25 : 1) * (e.pos <= 3 ? 1 + 0.2 * z : 1 - 0.7 * z); };
  const LAB = ['tele', 'pan', 'low', 'kerb', 'heli', 'onboard', 'rear', 'nose', 'chase'], LI = Object.fromEntries(LAB.map((q, i) => [q, i])), FRESH = [0, 0.15, 0.35, 1.5, 0.5, 0.4, 0.45, 0.4, 0.45], REP = [0.14, 0.2, 0.35, 0.6, 1.2, 0.5, 0.5, 0.5, 0.6];   // свіжість плану, що давно не з'являвся, і ціна повтору
  const TRAINS = [[0, 3], [0, 5], [2, 3], [4, 4], [7, 4], [10, 4], [14, 4], [0, 8]];   // «потяги»: з якого місця й скільки машин

  // ═════════════════════════════════════════════════════════════
  //  МОНТАЖ середини гонки: montage(tS, tE) → cut(last, ban) → [{ take, t0, t1, nw }]
  // ═════════════════════════════════════════════════════════════
  function* montage(tS, tE) {
    const MM = max(1, round((tE - tS) / 0.25)), hh = (tE - tS) / MM, W = (MM + 1) * n, mk = () => new Float32Array(W), X = mk(), Z = mk(), TX = mk(), TZ = mk(), V = mk(), S = mk(), O = [], sec = q => max(1, round(q / hh));
    for (let k = 0; k <= MM; k++) { if (k % 40 === 39) yield; const t = tS + k * hh, o = []; for (let i = 0; i < n; i++) { car(t, i, C1); const q = k * n + i; X[q] = C1.x; Z[q] = C1.z; TX[q] = C1.tx; TZ[q] = C1.tz; V[q] = C1.v; S[q] = C1.S; let p = i - 1; while (p >= 0 && S[k * n + o[p]] < C1.S) { o[p + 1] = o[p]; p--; } o[p + 1] = i; } O.push(o); }
    // теми: пари сусідів, лідер наодинці, помилки, «потяги». key → { a, b, g, I[k], ev }
    const TH = new Map(), th = (key, a, b, g = 0, p0 = 0) => { let q = TH.get(key); if (!q) TH.set(key, q = { key, a, b, g, p0, I: new Float32Array(MM + 1), ev: [] }); return q; }, pk = (a, b) => (a < b ? a * 64 + b : b * 64 + a), slot = t => cl(round((t - tS) / hh), 0, MM), gap = new Float32Array(n);
    for (let k = 0; k <= MM; k++) {
      if (k % 40 === 39) yield; const t = tS + k * hh, z = late(t), y = early(t), o = O[k]; for (let p = 1; p < n; p++) gap[p] = (S[k * n + o[p - 1]] - S[k * n + o[p]]) / max(14, V[k * n + o[p]]);
      for (let p = 1; p < n; p++) { const a = o[p - 1], b = o[p], g = gap[p]; let c = exp(-Math.pow(g / 0.8, 1.4)), w = wPos(p); if (p === 1) { w *= 1 + 0.6 * z; c = max(c, 0.42 * z * exp(-g / 4)); } else w *= 1 - (p === 2 ? 0.45 : 0.74) * z; if (a === winner || b === winner) w *= 1.15; const v = w * c; if (v > 0.05) th(pk(a, b), a, b).I[k] = v; }
      th(5000 + o[0], o[0], -1).I[k] = (0.24 + 0.3 * sm(0.7, 1.6, n > 1 ? gap[1] : 9)) * (1 + 0.45 * z);
      for (const [p0, m] of TRAINS) { if (p0 + m > n || (m === 8 && y < 0.05)) continue; let g = 0; for (let p = p0 + 1; p < p0 + m; p++) g = max(g, gap[p]); const span = S[k * n + o[p0]] - S[k * n + o[p0 + m - 1]], c = exp(-((g / 0.75) ** 2)) * (1 - sm(80, 125, span)), v = (p0 ? 0.66 : 0.82) * wPos(p0 + 1) * c * (1 + 0.07 * (m - 3)) * (1 + 0.45 * y) * (p0 || m > 3 ? 1 - 0.85 * z : 1); if (v > 0.12) th(6000 + p0 * 16 + m, o[p0], o[p0 + m - 1], m, p0).I[k] = v; }
    }
    for (const e of EVN) {   // помилки: показуємо того, хто помилився
      const w = e.type === 'slide' ? (e.spin ? 2.8 : 0.4 + 2.2 * max(0, (e.amp || 0.2) - 0.2)) : e.type === 'lock' ? 0.45 : e.type === 'wide' ? 0.6 : 0; if (!w || e.t < tS + 0.4 || e.t > tE - 1) continue; const q = th(5000 + e.a, e.a, -1), p = O[slot(e.t)].indexOf(e.a), g = (0.6 + 0.5 * wPos(p + 1)) * (1 - 0.6 * late(e.t)); q.ev.push({ t: e.t, w: w * g, a: 0.7, b: e.spin ? 2.4 : 1.1, k: 'error', e }); for (let k = slot(e.t - 0.9); k <= slot(e.t + (e.spin ? 2.8 : 1.6)); k++) q.I[k] = max(q.I[k], min(1, 0.3 + w * 0.35) * g);
    }
    for (const e of overtakes) if (e.t > tS + 0.2 && e.t < tE - 0.2) { const w = evW(e), v = { t: e.t, w, a: 1.25, b: 1.05, k: 'pass', e }, q = th(pk(e.a, e.b), e.a, e.b); q.ev.push(v); for (let k = slot(e.t - 1.6); k <= slot(e.t + 1.4); k++) q.I[k] = max(q.I[k], 0.55 * wPos(e.pos) + 0.12); for (const [p0, m] of TRAINS) { const r = TH.get(6000 + p0 * 16 + m); if (r && e.pos > p0 && e.pos < p0 + m) r.ev.push({ ...v, w: w * 0.7, k: 'pack' }); } }
    for (const q of TH.values()) { const A = q.I, B = A.slice(); for (let k = 0; k <= MM; k++) { let s = 0; for (let j = -3; j <= 3; j++) s += B[cl(k + j, 0, MM)]; A[k] = s / 7; } }

    // ── кадри-кандидати: безперервний відрізок, коли точка добре бачить тему ──
    const takes = [], MIN = sec(2.5), MINK = sec(2), open = new Map(); let NEED = 0, CA = 0, RR = 0;
    // якість ракурсу 0…1: розмір у кадрі, кут до машини, швидкість повороту, сонце, близькість
    const view = (c, a, b, k, g) => {
      const ia = k * n + a, dx = X[ia] - c.x, dz = Z[ia] - c.z, r = sqrt(dx * dx + dz * dz), ca = -(dx * TX[ia] + dz * TZ[ia]) / r, sa = sqrt(max(0, 1 - ca * ca)), v = V[ia]; if (c.type === P_KERB && (g || ca < 0.04)) return 0; const wa = (5.3 * sa + 2 * abs(ca)) / r; let need = max(wa / 0.4, 5.4 / r, 0.085);
      if (b >= 0) { const ib = k * n + b, ex = X[ib] - c.x, ez = Z[ib] - c.z, q = sqrt(ex * ex + ez * ez), sp = abs(atan2(dx * ez - dz * ex, dx * ex + dz * ez)); if (c.type !== P_KERB) need = max(need, (sp + 3.4 / min(r, q)) / (g ? 0.72 : 0.58)); } if (need > 1.2) return 0; NEED = need; CA = ca; RR = r;
      const sz = wa / need, w = v * sa / r, sun = (dx * SUN[0] + dz * SUN[1]) / r, fa = ca > 0.75 ? mix(1, 0.86, (ca - 0.75) * 4) : ca > 0 ? mix(0.92, 1, ca / 0.75) : ca > -0.6 ? mix(0.62, 0.92, 1 + ca / 0.6) : mix(0.2, 0.62, (1 + ca) / 0.4);
      return (g ? sm(0.012, 0.075, sz) : sm(0.02, 0.15, sz)) * fa * (1 + 0.12 * sm(0.4, 1.4, w) - 0.4 * sm(4.5, 9, w)) * (1 - (c.type === P_KERB ? 0.3 : 0.1) * sm(0.5, 1, sun)) * (1 + 0.18 * sm(27, 11, r) * sm(25, 60, v)) * (c.type === P_WALL ? 1.03 : c.type === P_ROOF ? 0.93 : 1);
    };
    const feed = (id, k, q, mk) => { let o = open.get(id); if (o && o.k1 === k - 1) { o.q.push(q); o.k1 = k; return o; } if (o && o.k1 === k - 2 && o.q.length > 2) { o.q.push(q * 0.8, q); o.k1 = k; return o; } if (o && o.k1 - o.k0 >= MINK) takes.push(o); o = mk(); o.id = id; o.k0 = o.k1 = k; o.q = [q]; open.set(id, o); return o; };
    for (let k = 0; k <= MM; k++) {
      if (k % 12 === 11) yield; let act = [], tr = []; for (const q of TH.values()) if (q.I[k] > 0.06) (q.g ? tr : act).push(q); const by = (a, b) => b.I[k] - a.I[k]; act.sort(by); tr.sort(by); act = act.slice(0, 9).concat(tr.slice(0, 2)); const o = O[k];
      for (const q of act) {
        let a = q.a, b = q.b; if (q.g) { a = o[q.p0]; b = o[q.p0 + q.g - 1]; } else if (b >= 0 && S[k * n + b] > S[k * n + a]) { a = q.b; b = q.a; }   // a — попереду, b — позаду
        const Sa = S[k * n + a], sA = smp(Sa), dS = b >= 0 ? Sa - S[k * n + b] : 0;
        if (b < 0 || q.g || dS < 60) { const sB = b >= 0 ? smp(S[k * n + b]) : sA; for (const c of who[sA]) { if (!c.vis[sB] && c.type !== P_KERB) continue; const v = view(c, a, b, k, q.g); if (v < 0.13) continue; const t = feed('c' + c.id + '_' + q.key, k, v, () => ({ c, kind: 'cam', th: q, nd: 0, ca: CA, kp: -1, rp: 99 })); t.nd += NEED; if (t.kp < 0 && t.ca > 0 && CA <= 0) { t.kp = k; t.rp = RR; } t.ca = CA; } }
        // камери на машинах, дрон і гелікоптер
        const dyn = (kind, v, f, r) => { if (v > 0.13) feed(kind + q.key + '_' + f, k, v, () => ({ c: null, kind, th: q, f, r })); };
        if (q.g) dyn('heli', 0.78, 0, -1);
        else if (b >= 0) { dyn('onboard', 0.82 * band(dS, 4.8, 8, 19, 40), b, a); dyn('rear', 0.82 * band(dS, 5.6, 7.5, 18, 34), a, b); dyn('nose', 0.74 * band(dS, 5.6, 7, 14, 26), b, a); dyn('chase', 0.55 * band(dS, 5.2, 7.5, 24, 45), b, a); let m = 0; for (let i = 0; i < n; i++) if (abs(S[k * n + i] - Sa) < 48) m++; dyn('heli', (0.52 + 0.06 * min(4, m - 2)) * (1 - sm(40, 75, dS)), 0, -1); }
        else { dyn('onboard', 0.5 * sm(15, 40, V[k * n + a]), a, -1); dyn('heli', 0.46, 0, -1); }
      }
    }
    for (const o of open.values()) if (o.k1 - o.k0 >= MINK) takes.push(o);
    // нерухомій камері біля бордюру лишаємо тільки ту частину підходу, що влізе в кадр цілою
    for (let i = takes.length - 1; i >= 0; i--) { const o = takes[i]; if (!o.c || o.c.type !== P_KERB) continue; const c = o.c, ph = k => atan2(X[k * n + o.th.a] - c.x, Z[k * n + o.th.a] - c.z), e = ph(o.k1 - 1); let lo = 0, hi = 0, k = o.k1 - 1; while (k > o.k0) { const d = ph(k - 1) - e, w = atan2(sin(d), cos(d)); lo = min(lo, w); hi = max(hi, w); if (hi - lo > 0.86) break; k--; } if (o.k1 - k < MINK) takes.splice(i, 1); else if (k > o.k0) { o.q = o.q.slice(k - o.k0); o.k0 = k; } }
    // суми «інтерес × ракурс» наростом; події, які цей план здатен показати цілими
    for (const o of takes) {
      const I = o.th.I, m = o.q.length, P = o.P = new Float32Array(m + 1); for (let i = 0; i < m; i++) P[i + 1] = P[i] + I[o.k0 + i] * o.q[i] * hh; const f = o.c ? 2 * atan(tan(o.nd / m / 2) / ASP) / DEG : 0; o.lab = !o.c ? o.kind : o.c.type === P_KERB ? 'kerb' : f < 12.5 ? 'tele' : o.c.type === P_WALL ? 'low' : 'pan'; o.li = LI[o.lab]; o.wide = o.th.g > 0; o.kerb = o.lab === 'kerb';
      o.on = o.lab === 'onboard' || o.lab === 'rear' || o.lab === 'nose'; o.see = o.on || o.kerb ? [] : o.th.ev.filter(e => e.t - e.a > tS + o.k0 * hh - 0.2 && e.t + e.b < tS + o.k1 * hh + 0.2); o.j = rnd() * 0.22; o.max = sec(o.kerb ? 2.75 : o.on ? 5.5 : o.lab === 'heli' ? 7 : o.lab === 'chase' ? 4.5 : 7.5); o.min = o.kerb ? MINK : MIN; o.whip = o.kp > 0 ? 0.32 * sm(48, 16, o.rp) : 0;
    }

    const score = (o, k, e) => {   // чого варті секунди цього плану від k до e
      let s = o.P[e - o.k0] - o.P[k - o.k0]; const a = tS + k * hh, b = tS + e * hh, d = b - a; for (const v of o.see) if (a <= v.t - v.a + 0.01 && b >= v.t + v.b - 0.01) s += v.w; for (const v of o.th.ev) if ((b > v.t - v.a && b < v.t + v.b * 0.9) || (a > v.t - v.a * 0.6 && a < v.t + v.b)) s -= 0.45 * v.w * (o.wide ? 0.4 : 1);
      if (o.whip && o.kp > k + 2) { const q = (e - o.kp) * hh; s += q > 0.4 && q < 2.4 ? o.whip : q > -0.4 && q <= 0.4 ? -o.whip : 0; }   // проліт: дати машині пролетіти й відвести камеру, а не різати на найшвидшій миті
      return s - 0.3 * max(0, d - 6) ** 2 - (o.on ? 0.35 * max(0, d - 4.6) ** 2 : 0) - (o.kerb ? 0 : 0.5 * max(0, 4 - d)) + o.j;
    };

    // кандидати на кожну чверть секунди: найкращі, але різні
    const at = Array.from({ length: MM + 1 }, () => []); for (const o of takes) for (let k = o.kerb ? max(o.k0, o.k1 - o.max) : o.k0; k <= o.k1 - o.min; k++) at[k].push(o);
    for (let k = 0; k <= MM; k++) { if (k % 12 === 11) yield; const A = at[k]; if (A.length < 44) continue; const t = tS + k * hh; for (const o of A) { const e = o.kerb ? o.k1 : min(o.k1, k + sec(4)); o.tmp = score(o, k, e) / ((e - k) * hh) + (o.see.some(v => v.t - v.a >= t - 0.01 && v.t - v.a < t + 3) ? 0.3 : 0) + FRESH[o.li] * 0.15; } A.sort((a, b) => b.tmp - a.tmp); const c = new Map(), R = []; for (const o of A) { const l = o.on ? 9 : o.wide ? 10 : o.li, q = o.th.key * 16 + l, x = (c.get(l) || 0) + 1, y = (c.get(q) || 0) + 1; c.set(l, x); c.set(q, y); if (x > (o.on ? 7 : l === 4 ? 3 : l === 8 ? 2 : l === 10 ? 7 : l === 3 ? 4 : 13) || y > 6) continue; R.push(o); if (R.length >= 44) break; } at[k] = R; }
    const sidOf = (o, k) => { const p = O[k].indexOf(o.wide ? O[k][o.th.p0] : o.th.a), q = o.th.b >= 0 && !o.wide ? O[k].indexOf(o.th.b) : 99, m = min(p, q); return m < 2 ? 0 : 1 + ((m - 2) / 3 | 0); };   // про кого розповідь: 0 — боротьба за перемогу, далі — по три місця

    // ── пошук променем: стан — кінець останнього плану ──
    return function* (last0, ban) {
      const BW = 16, B = Array.from({ length: MM + 1 }, () => []), bs = new Float64Array(3), bp = [null, null, null], by = (a, b) => b.s - a.s;
      B[0].push({ s: 0, k: 0, k0: 0, o: null, pv: null, li: -1, li2: -1, x: last0.x, z: last0.z, dx: 0, dz: 0, dir: 0, sid: -1, since: 0, on: 0, led: 0, mask: 0, u: new Int16Array(LAB.length).fill(-sec(16)) });
      for (let k = 0; k < MM; k++) {
        if (k % 8 === 7) yield; let A = B[k]; if (!A.length) continue; A.sort(by); { const R = []; for (const q of A) { let c = 0; for (const r of R) if (r.o === q.o) c++; if (c > 1) continue; if (!q.u) { q.u = q.pv.u.slice(); q.u[q.li] = k; } R.push(q); if (R.length >= BW) break; } A = B[k] = R; } const z = late(tS + k * hh);
        for (const o of at[k]) {
          if (ban.has(o.id)) continue; const kMax = min(o.k1, k + o.max), c = o.c, m = (k + min(kMax, k + 14)) >> 1, sid = sidOf(o, m), li = o.li; let cx, cz, vx = 0, vz = 0, dir = 0, bits = 0; if (c) { cx = c.x; cz = c.z; const q = m * n + (o.wide ? O[m][o.th.p0] : o.th.a), l = hypot(X[q] - cx, Z[q] - cz); vx = (X[q] - cx) / l; vz = (Z[q] - cz) / l; dir = vx * TZ[q] - vz * TX[q]; }
          if (o.wide) for (let q = 0; q < min(4, o.th.g); q++) bits |= 1 << O[m][o.th.p0 + q]; else { bits = 1 << o.th.a; if (o.th.b >= 0) bits |= 1 << o.th.b; }
          // три найкращі попередники цього плану
          bs.fill(-1e9); for (const st of A) {
            if (st.o && (c ? st.o.c === c : st.o.kind === o.kind)) continue; let p = -1.05;
            if (c && st.x !== undefined) { const ex = cx - st.x, ez = cz - st.z, d = ex * ex + ez * ez, al = vx * st.dx + vz * st.dz; if (d < 2025) p -= al > 0.6 ? 2 : 0.7; else if (d < 9025) p -= al > 0.8 ? 0.6 : 0.12; if (dir * st.dir < -0.1) p -= 0.12; }   // те саме місце й напрям; рух у кадрі розвернувся
            const ago = (k - st.u[li]) * hh; if (st.li === li) p -= REP[li]; if (st.li2 === li) p -= st.li === li ? REP[li] + 0.22 : REP[li] * 0.4; p += FRESH[li] * sm(9, 30, ago); if (o.on && st.li >= 5 && st.li <= 7) p -= 0.6; if (li === 4 && ago < 17) p -= 1.1; if (o.wide && st.o && st.o.wide) p -= 0.45;
            if (st.sid >= 0) { const run = (k - st.since) * hh; if (st.sid !== sid) p -= run < 6 ? 0.45 : 0.1; else p -= (1 - z) * 0.15 * max(0, run - 9); }   // не застрягати на одній сутичці, поки не вирішальна третина
            let nw = bits & ~st.mask, q0 = 0; while (nw) { q0++; nw &= nw - 1; } p += (1 - z) * 0.26 * min(3, q0);                                        // нові обличчя: кожен глядач чекає на свою машину
            const q = st.s + p; if (q > bs[2]) { let w = 2; while (w > 0 && q > bs[w - 1]) { bs[w] = bs[w - 1]; bp[w] = bp[w - 1]; w--; } bs[w] = q; bp[w] = st; }
          }
          for (let e = o.kerb ? o.k1 : k + o.min; e <= kMax; e++) {
            if (!o.kerb && (e - k - o.min) % 2 && e !== kMax && e !== MM) continue; if (e !== MM && e > MM - MIN) continue; const sc = score(o, k, e), d = e - k, has = (bits >> O[(k + e) >> 1][0]) & 1, R = B[e];
            for (let w = 0; w < 3 && bs[w] > -1e8; w++) { const st = bp[w], led = has ? e : st.led, gone = (e - led) * hh, on = st.on + (o.on ? d : 0); let s = bs[w] + sc; if (gone > 13) s -= 0.16 * (gone - 13); if (o.on && on / (e + 28) > 0.29) s -= 1.4;
              if (R.length >= BW * 5) { R.sort(by); R.length = BW * 2; R.lo = R[BW * 2 - 1].s; } if (R.lo !== undefined && s < R.lo) continue; R.push({ s, k: e, k0: k, o, pv: st, li, li2: st.li, x: cx, z: cz, dx: vx, dz: vz, dir: c ? dir : st.dir, sid, since: st.sid === sid ? st.since : k, on, led, mask: st.mask | bits, u: null }); }
          }
        }
      }
      const R = B[MM].sort(by)[0], out = []; for (let q = R; q && q.o; q = q.pv) out.push({ take: q.o, t0: tS + q.k0 * hh, t1: tS + q.k * hh, nw: q.pv.sid !== q.sid }); return out.reverse();
    };
  }

  // ═════ від монтажного рішення — до знятого матеріалу ═════
  let turn = 0;
  function shoot(p, idx, all) {
    const o = p.take, th = o.th, { t0, t1 } = p, tm = (t0 + t1) / 2, ev = o.see.find(v => t0 <= v.t - v.a + 0.02 && t1 >= v.t + v.b - 0.02); let a = th.a, b = th.b, grp = null, r, cam = o.lab;
    if (o.wide) { const q = order(tm); grp = q.slice(th.p0, th.p0 + th.g); a = grp[0]; b = grp[1]; if (ev && ev.e) { a = ev.e.a; b = ev.e.b; } } else if (b >= 0) { car(tm, a, C1); car(tm, b, C2); if (C2.S > C1.S) [a, b] = [b, a]; } if (ev && ev.k === 'pass') { a = ev.e.a; b = ev.e.b; }
    const tight = ev ? 1.02 : p.nw ? 1.28 : [0.94, 1.14, 0.88, 1.22, 1.0][turn++ % 5];                                                       // нова сутичка — спершу ширше, далі чергуємо крупність
    if (o.kind === 'cam') {
      const c = o.c; if (o.kerb) {
        const tp = passT(c, a, t0 + 0.5, t1 + 0.6) || t1, nx = all && all[idx + 1], lim = min(tp + 1.1, nx ? min(nx.t1 - 2.5, ...nx.take.see.filter(v => nx.t0 <= v.t - v.a + 0.02 && nx.t1 >= v.t + v.b - 0.02).map(v => v.t - v.a)) : tFin) - 0.14, Q = [];   // хто ще пролетить за секунду — і чи не зіпсує це наступний план
        for (let i = 0; i < n; i++) { const q = i === a ? 0 : passT(c, i, tp - 0.02, lim); if (q > tp) Q.push([q, i]); } Q.sort((x, y) => y[0] - x[0]); 
        for (const [q, i] of Q) { let bad = 0; for (let t = t0; t < q; t += 0.1) { car(t, i, C1); if (!los(c.x, c.y, c.z, C1.x, 0.6, C1.z)) bad++; } if (bad * 0.1 < 0.25) { const z = fixed(c, t0, q, i); if (z.ta > q - 0.5) { r = z; a = i; break; } } } if (!r) r = fixed(c, t0, tp, a); p.t1 = r.te; b = -1; }
      else r = aim(c, t0, t1, a, b, { grp, rum: 1, tight, amp: c.type === P_WALL ? 0.00026 : 0.00021, ...(grp ? { fill: 0.66, fillV: 0.36, sig: 0.7, lead: 0.05 } : {}) });
      const f = median(r.fov, r.m); if (!o.kerb) cam = f < 13 ? 'tele' : c.type === P_WALL ? 'low' : 'pan'; r.tele = cam === 'tele' || (cam === 'pan' && f < 17);
    } else if (o.kind === 'heli') r = heli(t0, t1, a, b, grp ? { grp, R: 125, h: 74, fill: 0.5 } : { fill: 0.4 / tight }); else if (o.kind === 'chase') { a = o.f; b = o.r; r = chase(t0, t1, a, b); } else { a = o.f; b = o.r; let on = o.kind; if (on === 'rear' && rnd() < 0.62) on = 'back'; else if (on === 'onboard' && b >= 0 && rnd() < 0.36) { car(tm, a, C1); car(tm, b, C2); on = C2.d > C1.d ? 'sideL' : 'sideR'; } r = { on, t0, m: 1 }; }
    return Object.assign(r, { a, b, cam, grp, t0, t1: p.t1, src: p, take: o, ev, why: ev ? (ev.k === 'error' ? 'помилка: ' + ev.e.type : 'обгін за P' + ev.e.pos) : grp ? 'потяг P' + (th.p0 + 1) + '–P' + (th.p0 + th.g) : th.b < 0 ? 'лідер' : 'боротьба за P' + (min(...[a, b].filter(i => i >= 0).map(i => order(tm).indexOf(i))) + 1) });
  }

  // ═════════════════════════════════════════════════════════════
  //  СЦЕНАРІЙ: початок
  // ═════════════════════════════════════════════════════════════
  const reel = [], g0 = order(0), pole = g0[0];
  const film = (r, o) => { Object.assign(r, { sd: rnd() * 60 }, o); reel.push(r); return r; }, GS = k => -(6 + k * 8), GD = k => (k % 2 ? -3 : 3), pick = (...w) => { let r = rnd() * w.reduce((a, b) => a + b, 0), i = 0; while (i < w.length - 1 && (r -= w[i]) >= 0) i++; return i; };   // клітинки решітки; pick — варіант за вагами: гонок за вечір багато, вступ щоразу інший
  const t1a = max(4.6, tOn[0] - 0.4), tA = t1a * 0.40, tB = t1a * 0.71, Z0 = GS(0), P1 = { a: pole, b: -1 };
  // 1. уся решітка. Ліворуч список пілотів, тому тема праворуч. Сусідні плани вступу дивляться в різні боки
  const v1 = pick(1, 0.9, 0.9); { const v = v1, o = { a: -1, b: -1, t0: 0, t1: tA };
    if (v === 0) { const q = GS(min(n, 9) - 1) - 11; film(glide([key(0, q - 7, 1.5, 7.4, GS(2), 0, 0.6, 0.42, -0.12, 33), key(0.55, q + 4, -1.2, 5.2, GS(1), 0, 0.6, 0.45, -0.14, 31), key(1, q + 12, -2.6, 3.6, Z0, 0.5, 0.7, 0.48, -0.16, 29)], 0, tA, { amp: 0.0006 }), { ...o, cam: 'crane', why: 'решітка: кран', fs: 6 }); }                 // сонце в спину: видно ніки й увесь стрій
    else if (v === 1) film(glide([key(0, 84, -8, 38, GS(min(n, 9) / 2), 0.5, 0, 0.34, -0.02, 34), key(1, 68, -2, 31, GS(min(n, 9) / 2 - 1), 0.5, 0, 0.38, -0.04, 31)], 0, tA, { amp: 0.0004 }), { ...o, cam: 'heli', why: 'решітка: гелікоптер', fs: 8 });
    else { const q = GS(min(n, 8) - 1) - 9, e = min(GS(1) - 4, q + 33); film(glide([key(0, q, 0.3, 2.9, q + 34, 0.2, 0.8, 0.36, -0.10, 44), key(1, e, -0.1, 1.5, e + 26, 0.4, 0.95, 0.40, -0.06, 40)], 0, tA, { amp: 0.0007 }), { ...o, cam: 'crane', why: 'решітка: дрон між рядами', fs: 7 }); } }
  // 2. поул
  { const v = v1 === 1 ? pick(0.5, 1.4, 0.7) : pick(1.2, 0, 0.9), o = { ...P1, cam: 'grid', t0: tA, t1: tB };
    if (v === 0) film(glide([key(0, 4.6, 5.3, 0.40, Z0 + 1.6, 3, 0.62, 0.46, -0.24, 25), key(1, 2.7, 4.5, 0.50, Z0 + 1.4, 3, 0.62, 0.40, -0.22, 24)], tA, tB, { amp: 0.0008 }), { ...o, why: 'поул проти сонця', fs: 4 });
    else if (v === 1) film(glide([key(0, Z0 - 8.4, 6.1, 0.58, Z0 - 1.6, 3, 0.70, 0.42, -0.12, 25), key(1, Z0 - 6.9, 6.7, 0.72, Z0 - 1.2, 3, 0.72, 0.36, -0.12, 23)], tA, tB, { amp: 0.0008 }), { ...o, why: 'поул ззаду, стрій і арка', fs: 4 });
    else film(glide([key(0, Z0 + 4.3, 5.5, 0.34, Z0 + 1.9, 3.8, 0.44, 0.40, -0.10, 25), key(1, Z0 + 3.3, 5.8, 0.37, Z0 + 1.7, 3.8, 0.44, 0.34, -0.10, 22)], tA, tB, { amp: 0.0007 }), { ...o, why: 'колесо поула', fs: 3.2 }); }
  // 3. нік на борту зблизька (правий ряд — сонце ковзає по кузову) або весь стрій довгим об'єктивом ззаду
  if (n < 8 || pick(1, 0.45) === 0) { const k = n > 1 ? min(1 + 2 * floor(rnd() * 3), n % 2 ? n - 2 : n - 1) : 0, s = GS(k), d = GD(k), q = d > 0 ? 1 : -1; film(glide([key(0, s + 5.0, d + 5.2 * q, 1.22, s + 0.1, d, 0.78, 0.40, -0.02, 11), key(1, s + 3.9, d + 5.5 * q, 1.16, s + 0.1, d, 0.80, 0.34, -0.02, 9.6)], tB, t1a, { amp: 0.00055 }), { cam: 'grid', a: g0[k], b: -1, t0: tB, t1: t1a, why: 'нік на борту', fs: 2.6 }); }
  else film(glide([key(0, GS(n - 1) - 48, 1.6, 3.7, GS(5), 0, 0.5, 0.36, -0.02, 5.8), key(1, GS(n - 1) - 45, -0.8, 3.1, GS(5), 0, 0.5, 0.32, -0.02, 5.0)], tB, t1a, { amp: 0.00018 }), { cam: 'tele', a: -1, b: -1, t0: tB, t1: t1a, why: 'весь стрій довгим об\'єктивом', fs: 4, heat: 0.5 });
  // 4. вогні; 5. перший ряд — секунди тиші
  const tC = tGo - 1.15, tL = min(tOn[0] + 2.75, tC - 2.1); { const o = { cam: 'grid', a: -1, b: -1, t0: t1a, t1: tL, why: 'стартові вогні', fs: 8 };
    if (pick(1, 0.8) === 0) { const s = GS(min(n - 1, 3)) + 1.5; film(glide([key(0, s - 1.5, 0.2, 1.5, 0, 0, 6.4, 0.06, 0.34, 34), key(1, s + 2.2, 0.1, 1.42, 0, 0, 6.4, 0.06, 0.30, 28)], t1a, tL, { amp: 0.0007 }), o); }
    else film(glide([key(0, Z0 - 7.6, 1.5, 0.52, 0, 0.1, 6.4, 0.10, 0.44, 47), key(1, Z0 - 6.5, 1.1, 0.60, 0, 0.1, 6.4, 0.10, 0.42, 45)], t1a, tL, { amp: 0.0008 }), o); }
  { const v = pick(1, 0.8, 0.9), o = { ...P1, cam: 'grid', t0: tL, t1: tC, why: 'перший ряд' };
    if (v === 0) film(glide([key(0, Z0 + 9.4, -3.4, 0.62, Z0 + 1.2, 3, 0.62, 0.20, -0.04, 17), key(1, Z0 + 8.6, -2.4, 0.60, Z0 + 1.2, 3, 0.62, 0.18, -0.05, 14)], tL, tC, { amp: 0.0006 }), { ...o, fs: 3.2 });
    else if (v === 1) film(glide([key(0, Z0 - 5.6, 7.0, 0.42, Z0 - 2.0, 3.1, 0.52, 0.26, -0.06, 20), key(1, Z0 - 4.8, 7.1, 0.42, Z0 - 2.0, 3.1, 0.52, 0.22, -0.06, 17)], tL, tC, { amp: 0.0005 }), { ...o, fs: 3.2, heat: 0.9 });                                                      // марево над вихлопом
    else film(glide([key(0, 66, 2.2, 1.0, Z0 + 1, 0.2, 0.55, 0.22, -0.06, 6.4), key(1, 65, 1.2, 0.9, Z0 + 1, 0.2, 0.55, 0.20, -0.06, 5.4)], tL, tC, { amp: 0.0002 }), { ...o, a: -1, cam: 'tele', fs: 4, heat: 0.85 }); }

  /* старт і перший поворот: де різати, вирішують події — жоден обгін за перші місця не має випасти на різання або на бортову камеру.
     Виняток — якщо хтось позаду бачить усю сутичку зі свого борту: тоді показуємо її його очима */
  const spy = e => { let best = -1, bs = 1e9; for (let i = 0; i < n; i++) { if (i === e.a || i === e.b) continue; let q = 0, ok = true; for (let t = e.t - 1.2; t <= e.t + 1 && ok; t += 0.2) { car(t, i, C1); for (const g of [e.a, e.b]) { car(t, g, C2); const dx = C2.x - C1.x, dz = C2.z - C1.z, f = dx * C1.tx + dz * C1.tz, l = abs(dx * C1.tz - dz * C1.tx); if (f < 6.5 || f > 38 || l > f * 0.55) ok = false; q += f; } } if (ok && q < bs) { best = i; bs = q; } } return best; };
  const lead0 = t => order(t)[0], hot = overtakes.filter(e => e.pos <= 3 && e.t < tGo + 20); for (const e of hot) e.spy = e.t < tGo + 9 ? spy(e) : -1;
  const loss = (a, b, on) => { let c = 0; for (const e of hot) if (e.t + 0.95 > a && e.t - 1.2 < b && ((on && e.spy < 0) || e.t - 1.16 < a || e.t + 0.95 > b)) c += evW(e) * ((e.t > a && e.t < b) || on ? 1 : 0.35); return c; };
  let tS1 = tGo + 2.35, tT1 = tS1 + 2.6, t1e = tT1 + 5; { const l1 = lead0(tGo + 3), zz = when(l1, 27); let bs = 1e9; for (let a = tGo + 2.1; a <= min(zz, tGo + 4.1) + 0.01; a += 0.1) for (let b = a + 2; b <= a + 3.5; b += 0.1) { const sB = car(b, l1, C1).S; if (sB > 235) continue; const l0 = loss(tC, a, false) + loss(a, b, true) + 0.35 * abs(a - tGo - 2.4) + 0.3 * abs(b - a - 2.6) + 0.02 * max(0, sB - 175); for (let c = b + 3.4; c <= b + 6.6; c += 0.2) { const q = l0 + loss(b, c, false) + 0.25 * abs(c - b - 4.8) + 0.05 * max(0, 335 - car(c, l1, C1).S); if (q < bs) { bs = q; tS1 = a; tT1 = b; t1e = c; } } } }
  // 6. старт в обличчя: вежа за лінією; вежа далі — стиснутий стрій; камера на тросі відступає перед першим рядом
  { const v = pick(1, 0.8, 0.8), ld = lead0(tS1), o = { cam: 'pan', a: -1, b: -1, t0: tC, t1: tS1, why: 'старт', fs: 5.6 }, q = { grp: g0.slice(0, min(n, v === 1 ? 10 : 6)), xc: 0.12, yc: -0.12, w: 4.5, z: 0.8, lead: 0, rum: 1, grow: 0 };
    if (v < 2) { const s = v ? 128 : 47, p = pt(s, T.wallL[T.idx(s)] + 0.95); film(aim({ x: p.x, y: 6.1, z: p.z }, tC, tS1, ld, -1, { ...q, f0: v ? 4.2 : 12, f1: 32, fill: v ? 0.5 : 0.62, fillV: 0.5, sig: 0.7, amp: v ? 0.0002 : 0.0004 }), o); }
    else { const m = ceil((tS1 - tC) * 60) + 40 + PRE, X = new Float64Array(m), Y = new Float64Array(m), Z = new Float64Array(m); for (let i = 0; i < m; i++) X[i] = car(cl(tC + (i - PRE) / 60, 0, tEnd), ld, C1).S; const G = gauss(X, 22); for (let i = 0; i < m; i++) { const k = (i - PRE) / 60, p = pt(max(9, G[i] + 23 - 1.2 * k), 1.2 - 0.5 * k); X[i] = p.x; Z[i] = p.z; Y[i] = 4.6 - 0.35 * k; } film(aim({ X, Y, Z }, tC, tS1, ld, -1, { ...q, f0: 24, f1: 40, fill: 0.7, fillV: 0.6, sig: 0.9, amp: 0.0006 }), { ...o, cam: 'crane', why: 'старт: камера на тросі' }); } }
  // 7. зсередини: погляд назад на весь пелотон, вперед із середини строю — або на обгін за перші місця
  { const q = order(tS1 + 1), e = hot.filter(e => e.spy >= 0 && e.t - 1.15 >= tS1 && e.t + 0.9 <= tT1).sort((a, b) => evW(b) - evW(a))[0], md = !!e || (n > 5 && rnd() < 0.5), i = e ? e.spy : md ? q[min(n - 1, 4 + floor(rnd() * 3))] : q[0]; film({ on: md ? 'onboard' : 'back', t0: tS1, m: 1 }, { cam: md ? 'onboard' : 'rear', a: i, b: -1, t0: tS1, t1: tT1, why: e ? 'розгін: обгін за P' + e.pos + ' з борту' : 'розгін: з машини' }); }
  // 8. перший поворот: загальний план. Ведемо не лідера, а третю машину: коли пелотон розтягнеться, камера лишиться там, де гуща
  { const pack = order(tT1 + 2.6).slice(0, min(n, 7)), md = pack[min(2, pack.length - 1)], m = pack.length, PQ = []; for (let t = tT1; t <= t1e + 0.01; t += 0.3) for (const i of [md, ...pack.filter(i => i !== md)]) { const c = car(t, i, {}); c.k = smp(c.S); PQ.push(c); } let best = null, bs = -1e9; const rows = PQ.length / m;
    for (const c of cams) { if (c.type === P_KERB || c.type === P_ROOF) continue; let s = 0, w0 = 0, rn = 1e9, bad = 0; for (let j = 0; j < rows; j++) { const e = PQ[j * m], ex = e.x - c.x, ez = e.z - c.z, er = sqrt(ex * ex + ez * ez), ca = -(ex * e.tx + ez * e.tz) / er, late = j / rows; if (!c.vis[e.k]) { if (++bad > 1) break; continue; } let lo = 0, hi = 0, v = 0; for (let i = 0; i < m; i++) { const o = PQ[j * m + i], dx = o.x - c.x, dz = o.z - c.z; rn = min(rn, dx * dx + dz * dz); if (!c.vis[o.k]) continue; v++; const d = atan2(dx * ez - dz * ex, dx * ex + dz * ez); lo = min(lo, d); hi = max(hi, d); } w0 = max(w0, hi - lo); s += (ca > 0 ? 0.75 + 0.25 * ca : 0.75 + 0.6 * ca) * (0.4 + 0.6 * v / m) * (1 - 0.8 * sm(mix(170, 90, late), mix(330, 170, late), er)); }
      if (bad > 1) continue; s = s / rows - 0.3 * sm(0.8, 1.4, w0) - (rn < 169 ? 0.4 : 0) + (c.type === P_TOWER ? 0.05 : 0) + rnd() * 0.14; if (s > bs) { bs = s; best = c; } }
    film(aim(best, tT1, t1e, md, -1, { grp: pack, fill: 0.72, fillV: 0.42, f0: 5, f1: 40, sig: 0.9, w: 5, z: 0.75, xc: 0.12, rum: 1, lead: 0.05, amp: 0.0003 }), { cam: 'pan', a: -1, b: -1, t0: tT1, t1: t1e, why: 'перший поворот', c: best, main: md }); }

  // ═════ середина: монтаж + перевірка матеріалу; невдалі точки викреслюємо й перемонтовуємо ═════
  let tFin = tf - 1.5; for (const e of overtakes) if (e.pos === 1 && e.t > tf - 3.4 && e.t < tf) tFin = min(tFin, e.t - 1.25);
  const ban = new Set(); let mids = []; if (tFin - t1e > 2.4) { yield; const cut = yield* montage(t1e, tFin), lc = reel[reel.length - 1]; for (let it = 0; it < 4; it++) { turn = seed % 5; const plan = yield* cut({ lab: 'pan', x: lc.x, z: lc.z }, ban); mids = []; for (const p of plan) { mids.push(shoot(p, mids.length, plan)); yield; } let bad = 0; for (const r of mids) { yield; const q = r.q = check(r); if (q.in < (r.fix ? 0.9 : 0.975) || q.vis < (r.fix ? 0.8 : 0.95) || q.near < 1.25 || q.both < 0.98) { ban.add(r.take.id); bad++; } } if (!bad) break; } }
  for (let i = 0; i < mids.length; i++) { let r = mids[i]; if (i && r.t0 !== mids[i - 1].t1) { const t0 = mids[i - 1].t1; if (r.on) r.t0 = t0; else { turn--; r = mids[i] = Object.assign(shoot({ take: r.take, t0, t1: r.src.t1, nw: r.src.nw }), { q: r.q }); } } film(r, {}); }

  // ═════════════════════════════════════════════════════════════
  //  СЦЕНАРІЙ: фініш і після нього
  // ═════════════════════════════════════════════════════════════
  // 1. лінія фінішу. А — низько за лінією з боку переможця; Б — перед лінією з іншого боку: машина пролітає повз і входить під арку, сонце світить їй навздогін
  const line = v => { car(tf, winner, C1); const sd = (C1.d >= 0 ? 1 : -1) * (v ? -1 : 1), s0 = v ? -13 : 12, w = (sd > 0 ? T.wallL : T.wallR)[T.idx(((s0 % L) + L) % L)] - 0.75, p = pt(s0, sd * w), t1 = tf + 0.62, o2 = gap2 < 0.35 ? f2 : -1, q = v ? 0.36 : 0.26;
    return Object.assign(aim({ x: p.x, y: v ? 0.95 : 0.6, z: p.z }, tFin, t1, winner, o2, { rum: 1, f0: 6, f1: v ? 44 : 40, fill: v ? 0.36 : 0.42, fillV: v ? 0.3 : 0.34, w: 9, z: 0.65, lim: 0.18, xc: 0.12, yc: v ? -0.2 : -0.16, lead: 0.02, amp: 0.0004, sig: 0.4, split: tf - 0.3 }), { cam: 'finish', a: winner, b: o2, t0: tFin, t1, why: 'фініш переможця', fs: 5.6, tm: pace(tFin, [[tf - q - tFin, 1], [q + 0.34, 0.22], [t1 - tf - 0.34, 0.5]]) }); };
  { let r = line(pick(1, 1.1)); const q = check(r); if (q.in < 0.98 || q.vis < 0.97 || q.near < 1.25) r = line(0); film(r, {}); }
  let tl = tf + 0.62; const TE = max(tl + 4.6, tEnd - 2.2);                                                                                                    // TE — доки вистачає запису; останні дві секунди — тло підсумків
  // 2. публіка: з даху боксів через полотно на трибуну; решта пелотону пролітає лінію внизу кадру
  { const t1 = tl + cl(TE - tl - 4.4, 2.2, 3.2), v = pick(1, 1); film(v ? glide([key(0, 27, -20.7, 11.2, 5, 9, 2.6, 0.12, -0.12, 33), key(1, 25, -20.7, 11.0, -22, 11, 3.4, 0.12, -0.10, 27)], tl, t1, { amp: 0.0005 }) : glide([key(0, -58, -20.7, 11.2, -22, 11, 3.2, 0.12, -0.10, 28), key(1, -56, -20.7, 11.0, 2, 9, 2.6, 0.12, -0.12, 32)], tl, t1, { amp: 0.0005 }), { cam: 'crane', a: -1, b: -1, t0: tl, t1, why: 'трибуна святкує', fs: 5.6 }); tl = t1; }
  // 3. повтор: вирішальний обгін переможця (або фініш, якщо все вирішили соті)
  { const rank = e => (e.pos === 1 ? 5 : e.pos === 2 ? 2.4 : e.pos === 3 ? 1.8 : 1 / e.pos) * (e.a === winner ? 1.6 : 1) * (0.6 + 0.4 * (e.t - tGo) / race), list = overtakes.filter(e => e.t > t1e + 1.8 && e.t < tf - 1).sort((a, b) => rank(b) - rank(a)).slice(0, 5); let done = null;
    if (!(gap2 < 0.12)) for (const e of list) { const live = reel.find(r => r.t0 <= e.t && r.t1 >= e.t), lc = live && live.take && live.take.c; let best = null, bs = 0; const a = e.t - 1.75, b = e.t + 1.3;
      const Q = path(e.a, a, b, 0.15), Q2 = path(e.b, a, b, 0.15); for (const c of cams) { if (c.type === P_KERB || (lc && hypot(lc.x - c.x, lc.z - c.z) < 55)) continue; let s = 0, q = 0; for (; q < Q.length; q++) { const o = Q[q]; if (!c.vis[o.k] || !c.vis[Q2[q].k]) break; const dx = o.x - c.x, dz = o.z - c.z, r = sqrt(dx * dx + dz * dz), ca = -(dx * o.tx + dz * o.tz) / r; s += (ca > 0 ? 0.8 + 0.2 * ca : 0.8 + 0.6 * ca) * (1 - 0.75 * sm(60, 190, r)) * (0.6 + 0.4 * sm(8, 14, r)); } if (q === Q.length && s / q > bs) { bs = s / q; best = c; } }
      if (best) { const r = Object.assign(aim(best, a, b, e.a, e.b, { rum: 1, tight: 0.9 }), { a: e.a, b: e.b, t0: a, t1: b, ev: { k: 'pass', t: e.t, a: 1.2, b: 1 } }), q = check(r); if (q.in > 0.97 && q.vis > 0.94 && q.near > 1.25 && q.both > 0.97) { done = film(r, { cam: median(r.fov, r.m) < 13 ? 'tele' : 'pan', why: 'повтор: обгін за P' + e.pos, replay: true, tm: pace(a, [[1.0, 0.75], [1.35, 0.34], [0.7, 0.7]]), c: best, q }); break; } } }
    if (!done && f2 >= 0 && gap2 < 0.11) {   // фотофініш: нерухома камера на стійці арки точно над лінією — видно, чий ніс перший
      car(tf, winner, C1); car(tf, f2, C2); const dm = (C1.d + C2.d) / 2, sd = C1.d > C2.d ? 1 : -1, a = tf - 0.18, b = tf + 0.02, r = glide([key(0, 0.35, sd * 9.5, 5.1, -0.7, dm, 0.2, 0.10, -0.04, 41), key(1, 0.30, sd * 9.5, 5.05, -0.7, dm, 0.2, 0.10, -0.04, 38)], a, b, { amp: 0.0002 }); done = film(r, { cam: 'finish', a: winner, b: f2, t0: a, t1: b, why: 'повтор: фотофініш', replay: true, tm: pace(a, [[0.085, 0.5], [0.055, 0.08], [0.06, 0.022]]), fs: 11 }); }   // ніс переможця торкається лінії за 0.035 с до відліку — саме там час майже стоїть
    else if (!done && f2 >= 0) { car(tf, winner, C1); const sd = C1.d >= 0 ? -1 : 1, s0 = 16, d0 = sd > 0 ? T.wallL[T.idx(s0)] - 0.12 : -(T.wallR[T.idx(s0)] - 0.12), p = pt(s0, d0), a = tf - 0.7, b = tf + 0.42, o2 = gap2 < 0.5 ? f2 : -1; done = film(aim({ x: p.x, y: 1.9, z: p.z }, a, b, winner, o2, { rum: 1, f0: 9, f1: 40, w: 9, lim: 0.18, amp: 0.0005, split: tf + 0.05 }), { cam: 'finish', a: winner, b: o2, t0: a, t1: b, why: 'повтор: фініш', replay: true, tm: pace(a, [[0.35, 0.5], [0.77, 0.2]]), fs: 5.6 }); }
    if (done) tl += min(done.tm.dur, max(0, TE - tl - 6.6)); }
  // 4. переможець на колі пошани: з траси, потім камера, що дивиться пілотові в обличчя
  { const t1 = tl + (TE - tl >= 6.4 ? 4.2 : min(4.6, TE - tl)); let best = null, bs = -1; const Q = path(winner, tl, t1, 0.2); for (const c of cams) { if (c.type === P_KERB) continue; let s = 0; for (const o of Q) { if (!c.vis[o.k]) continue; const dx = o.x - c.x, dz = o.z - c.z, r = sqrt(dx * dx + dz * dz), ca = -(dx * o.tx + dz * o.tz) / r; s += (ca > 0 ? 0.85 + 0.15 * ca : 0.85 + 0.55 * ca) * (1 - 0.8 * sm(35, 130, r)) * (0.5 + 0.5 * sm(7, 12, r)); } if (s > bs) { bs = s; best = c; } }
    let r = Object.assign(aim(best, tl, t1, winner, -1, { rum: 1, fill: 0.5, fillV: 0.36 }), { a: winner, b: -1, t0: tl, t1 }); const q = check(r); if (q.in < 0.97 || q.vis < 0.95 || q.near < 1.25) r = heli(tl, t1, winner, -1, { R: 70, h: 40, fill: 0.26 }); film(r, { cam: 'winner', a: winner, b: -1, t0: tl, t1, why: 'коло пошани', c: best }); tl = t1; }
  { const t1 = min(tl + 3.6, TE); if (t1 - tl > 2.1) { film({ on: 'face', t0: tl, m: 1 }, { cam: 'winner', a: winner, b: -1, t0: tl, t1, why: 'переможець у кокпіті' }); tl = t1; } }
  // 5. підсумки: повільний політ над стартовою прямою в бік заходу; час гонки завмирає м'яко
  { const a = pt(150, -20); film({ sunset: true, x: a.x, y: 42, z: a.z, t0: tl, m: 1 }, { cam: 'heli', a: -1, b: -1, t0: tl, t1: tEnd, why: 'підсумки', results: true, fs: 8 }); }

  // ═════ склейка: час показу ═════
  let dur = 0; for (const r of reel) { r.w0 = dur; dur += r.results ? 10 : r.tm ? r.tm.dur : r.t1 - r.t0; r.w1 = dur; } const W0 = reel.map(r => r.w0);

  // камера в мить показу w
  function at(w, out = {}) {
    if (!(w > 0)) w = 0; let a = 0, b = W0.length; while (b - a > 1) { const m = (a + b) >> 1; if (W0[m] <= w) a = m; else b = m; } const r = reel[a], u = w - r.w0; let t, rate = 1;
    if (r.tm) { const x = cl(u * 120, 0, r.tm.A.length - 1.001), i = x | 0; t = r.tm.A[i] + (r.tm.A[i + 1] - r.tm.A[i]) * (x - i); rate = (r.tm.A[i + 1] - r.tm.A[i]) * 120; }
    else if (r.results) { const T0 = max(0.5, tEnd - r.t0), q = exp(-u / T0); t = r.t0 + T0 * (1 - q); rate = q; }
    else t = r.t0 + u;
    t = min(t, tEnd); out.w = w; out.t = t; out.rate = rate; out.slow = rate < 0.97 && !r.results; out.replay = !!r.replay; out.results = !!r.results; out.shot = a; out.cut = u < 1 / 60; out.cam = r.cam; out.focus = r.a; out.other = r.b; out.tele = !!r.tele || r.cam === 'tele'; out.fade = w < 0.7 ? 1 - sm(0, 0.7, w) : 0; out.exposure = r.ev0 || 0; out.heat = 0;
    if (r.sunset) { return sunset(r, u, out); }
    return shot(r, t, out);
  }
  const shots = reel.map(r => ({ w0: r.w0, w1: r.w1, t0: r.t0, t1: r.t1, cam: r.cam, focus: r.a, other: r.b, grp: r.grp || null, why: r.why, replay: !!r.replay, results: !!r.results, on: r.on || '', q: r.q }));
  return { dur, shots, at, tf };
}
