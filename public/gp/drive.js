/* ══════════════════════════════════════════════════════════════
   drive.js — фізика машини, якою їде жива людина: одна й та сама на сторінці пілота і на сервері.
   Без DOM і three. Крок — 1/60 с (усередині чотири підкроки). Однакові байти керування → біт у біт однаковий результат на будь-якому
   пристрої: у step() лише + − × ÷ √, синус і арктангенс — власні (у різних браузерів Math.sin трохи різний).

   createDrive(T) → D
     D.spawn(slot, o)            машина на решітці (або o.S, o.d, o.v). o.go — тік старту (доти стоїть), o.laps — скільки кіл (0 — без кінця)
     D.step(car, inp)            один тік; inp — цілі числа (те, що повернув unpack)
     D.pack / D.unpack           керування ↔ IN байтів;  D.SZ, D.save, D.load — повний стан ↔ числа Float64
     D.assist(car, raw, opt, inp)  допомога: кнопки → плавне кермо, гальма перед поворотом, автогаз. Тільки на боці пілота
     D.env(car, others, inp)     сусіди → буксир, поштовх убік, притримування;  D.near / D.vet — перевірка цього на сервері
     D.touch(a, b)               чи зіткнулись дві машини (пози на ОДНУ мить) → імпульси;  D.strike(car, …) — віддати машині її частку. Рахує лише сервер
     D.line { d, v }             гоночна лінія й безпечна швидкість на кожен метр;  D.surf(s, d) — що під колесом
   createBot(D, { seed, skill, pace, yield }) → { drive(car, others, inp) }

   Модель — «fastest-lap» (Juan Manzanero, MIT, https://github.com/juanmanzanero/fastest-lap): гоночний болід на чотирьох колесах, рівняння й числа звідти
   (tire_pacejka.hpp — шина, chassis_car_3dof.hpp — вага на колесах, axle_car_3dof.hpp — привід і гальма, набір чисел — limebeer-2014). У кожного колеса
   своя вага, своє покриття, свій кут відведення; крива шини спільна для газу, гальма й боку; що більша вага на колесі, то менший коефіцієнт зчеплення.
   Вага переходить на ніс під гальмом, назад під газом і на зовнішні колеса в дузі — не миттєво, а як на підвісці. Осі крутяться окремо від дороги:
   від зайвого газу колеса зриває, від зайвого гальма вони стають. Наше, не звідти, — позначено «гра:».
   Стабілізація (q.stab 0…2) не дає колесам зірватись і повертає ніс, коли кут уже великий; без неї і після удару машину розвертає.
   Характер керування (числа TSH … LATV) — з гри про боліди «apex-formula-2026» (Apache-2.0, https://github.com/ahacker-1/apex-formula-2026, js/vehicleDynamics.js):
   шина тримає й за межею, ніс слухається керма — момент веде обертання до дуги, яку просить кермо, але не більше, ніж дозволяє зчеплення, а боковий знос гасне.
   Після удару це на мить вимикається, тож розвернути машину можна.
   Аварії: dF — переднє крило (менше зчеплення спереду), dS — підвіска (тягне вбік, менше тяги); dS = 1 — машина мертва (dead), котиться й зупиняється.
   Гонка: хто стоїть (мертвий — 2,5 с, живий — 9 с), той вибув (out). У практиці машину за мить лагодять.
   Акумулятор (ers 0…1): кнопка дає +15 % тяги, заряджається на гальмуванні.
   Осі й знаки — як у track.js: d, steer, r, k, beta > 0 — ліворуч; beta — кут носа відносно напрямку руху.
   ══════════════════════════════════════════════════════════════ */

import { raceLine, LIM } from './line.js';

export const HZ = 60, IN = 6;
const SUB = 4, H = 1 / (HZ * SUB);
// ── числа моделі fastest-lap, поділені на масу 660 кг. Осі: 1,8 м наперед і 1,6 м назад від центра ваги, колія 1,46 м, висота центра ваги 0,3 м ──
const LF = 1.8, LR = 1.6, WB = LF + LR, TR = 0.73, HG = 0.3, G9 = 9.81, IZ = 1.3, IZC = 1.62;                          // IZ — обертання навколо вертикалі (гра: у наборі 0,68 — на кнопках надто верткий); IZC — те саме для ударів
const CL = 0.0040909, KD = 0.0012273, AF = (LR - 0.1) / WB, SFR = LR / WB, KX = HG / WB, KY = HG / (4 * TR), RBAL = 0.56, RG = 1.1;    // притиск, опір, частка притиску й ваги спереду, перехід ваги вздовж і впоперек (на одне колесо осі — половина); гра: задні шини тримають на 10 % краще — у межі першим здається ніс, а не зад
const M0 = 1.975, M1 = 0.05775, MXY = 0.972, L0 = 0.16580, L1 = 0.002880, K0 = 0.115, K1 = 0.00165;                         // шина: зчеплення, кут і проковзування на межі залежать від ваги на колесі: a − b · N
const QT = 1.9, TAIL = 0.88, RP = 0.75;                                                                                 // форма кривої; гра: за піком не падає нижче за TAIL (у наборі — до 0,16, як на льоду); RP — де пік
const TSH = 2.2, TMX = 0.85, OVR = 1.03, YAW0 = 7, YAW1 = 0.10, LATD = 0.7, LATV = 0.005;      // «apex-formula-2026»: шина за межею не відпускає (tanh), рискання тягнеться до того, що просить кермо, боковий знос гаситься
const PW = 1114 * 0.92, ROLL = 0.15, CAP = 1.2, BIAS = 0.6, WI = 0.07, AID = 0.75;                                                  // потужність (735 кВт; гра: 0,92 — найбільша швидкість лишилась тією самою), скільки тяги мотор просить понад зчеплення, гальма вперед, інерція коліс осі
const CASTER = 0.7, DMAX = 0.36, DSL = 0.062, TOW = 0.17, PUSH = 24, HOLD = 30, RESET_V = 7;                              // найбільший кут коліс; буксир, поштовх, притримування — на повну шкалу
const GTOP = [0, 26, 36, 46, 56, 65.5, 75, 85.5, 101];
export const F_SPIN = 1, F_LOCK = 2, F_DIRT = 4, F_OFF = 8, F_TOW = 16, F_FIN = 32, F_SLIDE = 64, F_WALL = 128;
export const EASY = 20 * 60;                                                    // перші 20 с після старту всі їдуть купою — удари ламають удвічі слабше
export const OUT_DEAD = 150, OUT_IDLE = 540;                                          // тактів стояти до вибування: розбита машина · ціла
const ERS_P = 0.15, ERS_USE = 1 / (60 * 7), ERS_GET = 1 / (60 * 9), BL = 2.72, BW = 0.98;     // надбавка тяги, витрата й заряд за такт; пів довжини й пів ширини машини

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const PI = Math.PI, PI2 = PI * 2, HPI = PI / 2, TPI = 2 / PI;
const wrapA = a => a - PI2 * Math.floor((a + PI) / PI2);
// власні sin, cos, atan — лише арифметика
let SN = 0, CS = 1;
const sc = a => { const k = Math.floor(a * TPI + 0.5), x = a - k * HPI, y = x * x, s = x * (1 + y * (-1 / 6 + y * (1 / 120 + y * (-1 / 5040 + y / 362880)))), c = 1 + y * (-0.5 + y * (1 / 24 + y * (-1 / 720 + y / 40320))), q = k & 3; SN = q === 0 ? s : q === 1 ? c : q === 2 ? -s : -c; CS = q === 0 ? c : q === 1 ? -s : q === 2 ? -c : s; };
const at1 = x => { const y = x * x; return x * (0.99997726 + y * (-0.33262347 + y * (0.19354346 + y * (-0.11643287 + y * (0.05265332 - y * 0.01172120))))); };
const at = x => x > 1 ? HPI - at1(1 / x) : x < -1 ? -HPI - at1(1 / x) : at1(x);
const at2 = (y, x) => x > 0 ? at(y / x) : x < 0 ? (y >= 0 ? PI : -PI) + at(y / x) : y > 0 ? HPI : y < 0 ? -HPI : 0;
// крива шини: зчеплення / ковзання (e · ковзання = частка від найбільшого). Таблиця — теж лише арифметика, на всіх пристроях однакова
const TN = 64, TX9 = 8, TB = new Float64Array(TN * TX9 + 2); { const S9 = HPI / at(QT); for (let i = 1; i < TB.length; i++) { const p = i / TN; sc(QT * at(S9 * p)); const pk = SN, h = TSH * p, y = h * h, t = h >= 3 ? 1 : h * (27 + y) / (27 + 9 * y); TB[i] = (TMX * t + (1 - TMX) * (p > RP && pk < TAIL ? TAIL : pk)) / p; } TB[0] = 2 * TB[1] - TB[2]; }
const ev = p => { if (p >= TX9) return (TMX + (1 - TMX) * TAIL) / p; const f = p * TN, j = f | 0; return TB[j] + (TB[j + 1] - TB[j]) * (f - j); };
// зчеплення машини на швидкості v (через пів метра за секунду): бік, гальма, тяга — з тих самих чисел, що й крок
const VN = 240, AL = new Float64Array(VN), AB = new Float64Array(VN), AT = new Float64Array(VN), AG = new Float64Array(VN), pair = (n, d) => M0 * n - M1 * (0.5 * n * n + 2 * d * d);   // пара коліс осі: разом вага n, з лівого на праве перейшло d
for (let i = 0; i < VN; i++) {
  const u2 = i * i / 4, n = G9 + CL * u2, nf = G9 * SFR + CL * AF * u2, nr = n - nf; let l = 18, b = 16, t = 10;
  for (let k = 0; k < 12; k++) { const y = 0.5 * (l + Math.min(pair(nf, l * KY * 2 * RBAL) * WB / LR, RG * pair(nr, l * KY * 2 * (1 - RBAL)) * WB / LF)); l = y; b = 0.5 * (b + MXY * Math.min(pair(nf + KX * b, 0) / BIAS, RG * pair(nr - KX * b, 0) / (1 - BIAS))); t = 0.5 * (t + MXY * RG * pair(nr + KX * t, 0)); }
  AL[i] = l; AB[i] = b; AT[i] = t; AG[i] = i ? l / u2 : 1e9;
}
const tab = (A, v) => { const f = (v < 0 ? -v : v) * 2, j = f < VN - 2 ? f | 0 : VN - 2; return A[j] + (A[j + 1] - A[j]) * (f - j); };
export const aLat = v => tab(AL, v), aBrk = v => tab(AB, v), aTrc = v => tab(AT, v), power = v => PW / Math.max(v, 9), drag = v => KD * v * v + ROLL;   // межа: бік, гальма, тяга; скільки дає мотор; опір
export const vMax = K => { if (!(K > AG[219])) return 110; let a = 1, b = 219; while (b - a > 1) { const m = (a + b) >> 1; if (AG[m] > K) a = m; else b = m; } return 0.5 * (a + (AG[a] - K) / (AG[a] - AG[b])); };   // найбільша швидкість на дузі кривини K

const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// повний стан машини; порядок — формат save/load
const FLD = ['tick', 'x', 'z', 'yaw', 'vx', 'vz', 'r', 'steer', 'thr', 'brk', 'rpm', 'gear', 'gt', 'rev', 'i', 's', 'd', 'S', 'top', 'lap', 'laps', 'go', 'cross', 'lapT', 'best', 'fin', 'ax', 'dirt', 'bad', 'lock', 'tow', 'flg', 'v', 'a', 'k', 'beta', 'hit', 'ers', 'dF', 'dS', 'pull', 'dead', 'stun', 'idle', 'out', 'ay', 'uf', 'ur'];   // ay — вага, що перейшла вбік; uf, ur — швидкість обода передньої й задньої осі

// ═════════════════════════════════════════════════════════════
//  ПОКРИТТЯ — ті самі смуги, що малює ground.js і чує fx.js
// ═════════════════════════════════════════════════════════════
const RUN = { 1: 'paint', 2: 'grass', 3: 'gravel', 4: 'grass', 5: 'grass', 6: 'paint', 7: 'gravel', 8: 'grass', 9: 'gravel', 10: 'paint' };
export const ROAD = 0, KERB = 1, PAINT = 2, GRASS = 3, GRAVEL = 4;
const MU = [1, 0.98, 0.95, 0.50, 0.56], RES = [0, 0, 0, 0.55, 1];                                   // зчеплення; наскільки покриття хапає колесо (хапає з одного боку — тягне туди)

// ═════════════════════════════════════════════════════════════
//  ЗІТКНЕННЯ ВСІХ З УСІМА. Рахує той, хто веде гонку (сервер або пробний заїзд). Машини живуть кожна на своєму такті, тому дотик шукаємо
//  в пам'яті поз — на один і той самий такт, а віддаємо імпульс у теперішній стан обох; сторінка пілота дізнається про це зі свого стану [4].
// ═════════════════════════════════════════════════════════════
// пошкодження в один байт: бік << 7 | крило 0…7 << 4 | підвіска 0…14, 15 — розбита
export const dmgByte = c => (c.pull > 0 ? 128 : 0) | Math.min(7, Math.ceil(c.dF * 7 - 0.3)) << 4 | (c.dead > 0 ? 15 : Math.min(14, Math.round(c.dS * 15)));
export const dmgRead = (b, o) => { o.pull = b & 128 ? 1 : -1; o.dF = (b >> 4 & 7) / 7; o.dS = (b & 15) / 15; o.dead = (b & 15) === 15; return o; };
export function createCrash(D, n) {
  const M = 128, P = new Float64Array(n * M * 6), K = new Int32Array(n * M).fill(-1), G = new Uint8Array(n * M), pk = new Int32Array(n * n).fill(-1), A = {}, B = {};
  const get = (i, k, o) => { const h = i * M + (k & (M - 1)); if (K[h] !== k || G[h]) return false; const q = h * 6; o.x = P[q]; o.z = P[q + 1]; o.yaw = P[q + 2]; o.vx = P[q + 3]; o.vz = P[q + 4]; o.r = P[q + 5]; return true; };
  return {
    put(i, c) { const h = i * M + (c.tick & (M - 1)), q = h * 6; K[h] = c.tick; G[h] = c.lock > 0 || c.out > 0 || c.tick <= c.go || (!c.laps && c.idle > 120) || c.fin > 0 ? 1 : 0; P[q] = c.x; P[q + 1] = c.z; P[q + 2] = c.yaw; P[q + 3] = c.vx; P[q + 4] = c.vz; P[q + 5] = c.r; },
    // C — [{ i, car, live, ai }]; ai — бот (боти один одного бережуть); onHit(a, b, vn, такт)
    run(C, onHit) {
      for (let a = 0; a < n; a++) { const p = C[a]; if (!p.live || p.car.out > 0) continue; for (let b = a + 1; b < n; b++) {
        const q = C[b]; if (!q.live || q.car.out > 0) continue; const x = a * n + b, ta = p.car.tick, tb = q.car.tick, m = ta < tb ? ta : tb, far = Math.abs(p.car.x - q.car.x) + Math.abs(p.car.z - q.car.z); if (far > 60) { pk[x] = m; continue; }
        for (let k = Math.max(pk[x] + 1, m - 60); k <= m; k++) {
          pk[x] = k; if (!get(a, k, A) || !get(b, k, B)) continue; const h = D.touch(A, B); if (!h || (h.vn < 0.05 && h.pen < 0.12)) continue;
          if ((ta > tb ? ta : tb) - k > 24) continue;                                        // одна з машин надто відстала (поганий зв'язок) — удар був би «з нізвідки»
          const soft = p.ai && q.ai ? 0.45 : k - p.car.go < EASY ? 0.5 : 1; D.strike(p.car, h.a, h.vn, soft); D.strike(q.car, h.b, h.vn, soft); this.put(a, p.car); this.put(b, q.car); pk[x] = ta > tb ? ta : tb; onHit(p, q, h.vn, k); break;   // далі чекаємо, доки обидві проїдуть уже з новою швидкістю
        }
      } }
    } };
}

export function createDrive(T, o9 = {}) {   // o9.plain — рівний асфальт без меж: лише для перевірок
  const { N, L, ds, x: TX, z: TZ, tx, tz, nx, nz, psi, kap, wallL, wallR } = T, faceL = T.faceL || wallL, faceR = T.faceR || wallR, ids = 1 / ds;
  const wrapS = q => { while (q > L / 2) q -= L; while (q < -L / 2) q += L; return q; };
  const zoneL = new Uint8Array(N), zoneR = new Uint8Array(N);
  for (const c of T.corners) { const k = RUN[c.n], out = c.dir > 0 ? zoneR : zoneL, v = k === 'gravel' ? GRAVEL : k === 'paint' ? PAINT : 0; if (v) for (let i = 0; i < N; i++) { const q = wrapS(i * ds - c.apex); if (q > -c.len / 2 - 17 && q < c.len / 2 + 34) out[i] = v; } }
  for (let i = 0; i < N; i++) if (Math.abs(TZ[i]) < 6 && tx[i] > 0.9 && TX[i] > -400 && TX[i] < 315) zoneL[i] = zoneR[i] = PAINT;
  const sf = o9.plain ? () => ROAD : (i, d) => { const a = d < 0 ? -d : d; if (a < 6.5) return ROAD; if (a < 8.1) return (d > 0 ? T.kerbL[i] : T.kerbR[i]) ? KERB : PAINT; const z = d > 0 ? zoneL[i] : zoneR[i]; return z === PAINT ? PAINT : z === GRAVEL && a > 9.3 ? GRAVEL : GRASS; };
  const idx = s => { const i = Math.floor((s - L * Math.floor(s / L)) * ids); return i >= N ? N - 1 : i < 0 ? 0 : i; }, surf = (s, d) => sf(idx(s), d);

  // ── машина ──
  const make = () => { const c = {}; for (const k of FLD) c[k] = 0; c.w = c.kb = c.en = 0; return c; };     // w, kb, en — згладжене кермо, гальмо й «чи кермує людина» для допомоги (не фізика)
  function put(c, S, d, v) {   // поставити на дорогу носом уперед
    let s = S - L * Math.floor(S / L); if (!(s >= 0 && s < L)) s = 0; const i = idx(s), u = s - i * ds; sc(psi[i] + kap[i] * u);
    c.i = i; c.s = s; c.d = d; c.S = S; c.x = TX[i] + tx[i] * u + CS * d; c.z = TZ[i] + tz[i] * u - SN * d; c.yaw = wrapA(psi[i] + kap[i] * u); c.vx = SN * v; c.vz = CS * v; c.v = c.uf = c.ur = v; c.r = c.steer = c.ax = c.ay = c.a = c.k = c.beta = 0; c.rev = c.dirt = c.bad = 0; c.gear = 1; c.gt = 0;
  }
  function spawn(slot = 0, o = {}) {
    const c = make(), g = T.grid(slot | 0), S = o.S ?? g.s - L; put(c, S, o.d ?? g.d, o.v ?? 0); c.top = S; c.go = o.go | 0; c.laps = o.laps | 0; c.tick = o.tick | 0; c.lap = 1; c.cross = c.go; c.ers = 1; return c;
  }
  const save = (c, A, o = 0) => { for (let k = 0; k < FLD.length; k++) A[o + k] = c[FLD[k]]; return A; };
  const load = (c, A, o = 0) => { for (let k = 0; k < FLD.length; k++) c[FLD[k]] = +A[o + k]; return c; };

  // ── де машина відносно траси: іде від торішнього метра до найближчого, тому зрізати чи «перестрибнути» відрізок не вийде ──
  function locate(c) {
    let i = c.i, u = 0, d = 0; for (let k = 0; k < 9; k++) { const X = c.x - TX[i], Z = c.z - TZ[i]; d = X * nx[i] + Z * nz[i]; const q = 1 - kap[i] * d; u = (X * tx[i] + Z * tz[i]) / (q > 0.25 ? q : 0.25); if (u > 0.5 * ds) i = i + 1 === N ? 0 : i + 1; else if (u < -0.5 * ds) i = i ? i - 1 : N - 1; else break; }
    let s = i * ds + clamp(u, -ds, ds); if (s < 0) s += L; else if (s >= L) s -= L; const q = s - c.s; c.S += q > L / 2 ? q - L : q < -L / 2 ? q + L : q; c.i = i; c.s = s; c.d = d; return u;
  }

  // ── пошкодження: f — крило, s — підвіска (додати), side — куди потім тягне ──
  const a9 = x => x < 0 ? -x : x;
  function harm(c, f, s, side) {
    if (c.fin > 0 || c.dead > 0) return; if (f > 0) c.dF = c.dF + f > 1 ? 1 : c.dF + f; if (s > 0) { c.dS = c.dS + s > 1 ? 1 : c.dS + s; c.pull = side; if (c.dS >= 1) c.dead = c.tick; }
  }
  // ── зіткнення: a, b — { x, z, yaw, vx, vz, r } на ОДНУ мить. Прямокутники 5,44 × 1,96, теорема про розділювальну вісь; маси рівні ──
  const HR = { vn: 0, nx: 0, nz: 0, pen: 0, a: { vx: 0, vz: 0, r: 0, x: 0, z: 0, l: 0, w: 0 }, b: { vx: 0, vz: 0, r: 0, x: 0, z: 0, l: 0, w: 0 } }, CX = new Float64Array(4), CZ = new Float64Array(4);
  const corners = (p, s, c) => { for (let k = 0; k < 4; k++) { const f = k & 1 ? BL : -BL, l = k & 2 ? BW : -BW; CX[k] = p.x + s * f + c * l; CZ[k] = p.z + c * f - s * l; } };
  function touch(a, b) {
    const dx = a.x - b.x, dz = a.z - b.z; if (dx * dx + dz * dz > 34) return null;
    const sa = Math.sin(a.yaw), ca = Math.cos(a.yaw), sb = Math.sin(b.yaw), cb = Math.cos(b.yaw), cr = Math.abs(sa * sb + ca * cb), sr = Math.abs(sa * cb - ca * sb); let best = 1e9, X = 0, Z = 0;
    for (let k = 0; k < 4; k++) { const ex = k === 0 ? sa : k === 1 ? ca : k === 2 ? sb : cb, ez = k === 0 ? ca : k === 1 ? -sa : k === 2 ? cb : -sb, q = dx * ex + dz * ez, own = k & 1 ? BW : BL, oth = k & 1 ? BL * sr + BW * cr : BL * cr + BW * sr, p = own + oth - Math.abs(q); if (p <= 0) return null; if (p < best) { best = p; const g = q < 0 ? -1 : 1; X = ex * g; Z = ez * g; } }
    // точка дотику — середнє кутів, що зайшли в чужий прямокутник (або середина між машинами)
    let n = 0, px = 0, pz = 0; const inn = (p, s, c) => { for (let k = 0; k < 4; k++) { const ux = CX[k] - p.x, uz = CZ[k] - p.z; if (Math.abs(ux * s + uz * c) < BL + 0.02 && Math.abs(ux * c - uz * s) < BW + 0.02) { n++; px += CX[k]; pz += CZ[k]; } } }; corners(a, sa, ca); inn(b, sb, cb); corners(b, sb, cb); inn(a, sa, ca); if (n) { px /= n; pz /= n; } else { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; }
    // обертання r > 0 — ліворуч (yaw росте): швидкість точки = v + r · (rz, −rx)
    const ax = px - a.x, az = pz - a.z, bx = px - b.x, bz = pz - b.z, rx = a.vx + a.r * az - b.vx - b.r * bz, rz = a.vz - a.r * ax - b.vz + b.r * bx, vn = rx * X + rz * Z, tX = Z, tZ = -X, vt = rx * tX + rz * tZ, H9 = HR;
    H9.vn = vn < 0 ? -vn : 0; H9.nx = X; H9.nz = Z; H9.pen = best; const ca1 = az * X - ax * Z, cb1 = bz * X - bx * Z, ca2 = az * tX - ax * tZ, cb2 = bz * tX - bx * tZ; let j = 0, jt = 0; if (vn < 0) { j = -1.22 * vn / (2 + (ca1 * ca1 + cb1 * cb1) / IZC); jt = clamp(-vt / (2 + (ca2 * ca2 + cb2 * cb2) / IZC), -0.4 * j, 0.4 * j); }
    const jx = X * j + tX * jt, jz = Z * j + tZ * jt, sh = Math.min(0.5 * best, 0.3); H9.a.vx = jx; H9.a.vz = jz; H9.a.r = (az * jx - ax * jz) / IZC; H9.a.x = X * sh; H9.a.z = Z * sh; H9.a.l = ax * sa + az * ca; H9.a.w = ax * ca - az * sa; H9.b.vx = -jx; H9.b.vz = -jz; H9.b.r = -(bz * jx - bx * jz) / IZC; H9.b.x = -X * sh; H9.b.z = -Z * sh; H9.b.l = bx * sb + bz * cb; H9.b.w = bx * cb - bz * sb; return H9;
  }
  // частка удару для машини c: h = touch().a або .b, vn — швидкість зближення; soft — наскільки берегти (боти між собою)
  function strike(c, h, vn, soft = 1) {
    if (c.out > 0) return; c.vx += h.vx; c.vz += h.vz; c.r = clamp(c.r + h.r, -7, 7); c.x += h.x; c.z += h.z; locate(c); c.v = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
    if (vn > 1) c.hit = Math.max(c.hit, Math.min(1, vn / 16)); if (vn > 2.5) c.stun = Math.max(c.stun, Math.min(70, Math.round((vn - 1.5) * 7)));
    const e = vn * soft, front = h.l > 1.7, rear = h.l < -1.7; harm(c, front ? (e - 3.5) / 11 : 0, front ? (e - 11) / 22 : rear ? (e - 7) / 20 : (e - 5) / 16, h.w > 0 ? 1 : -1);
  }

  // ═══ ОДИН ТІК ═══
  function step(c, q) {
    const tick = c.tick, tS = clamp(q.steer | 0, -127, 127) / 127, dead = c.dead > 0, tT = dead ? 0 : clamp(q.thr | 0, 0, 15) / 15, tB = dead ? 0.3 : clamp(q.brk | 0, 0, 15) / 15, stab = clamp(q.stab | 0, 0, 2) * 0.5; let tw = clamp(q.tow | 0, 0, 15) / 15, ps = clamp(q.push | 0, -127, 127) / 127, hd = clamp(q.hold | 0, 0, 15) / 15, fl = 0;
    c.tick = tick + 1; if (c.out > 0) { c.v = c.vx = c.vz = c.r = c.uf = c.ur = c.ax = c.ay = c.a = c.k = c.thr = c.brk = c.hit = 0; c.flg = 0; return c; }   // вибув: стоїть і нікому не заважає
    if (tick < c.go) {   // решітка: можна газувати на місці
      c.thr += clamp(tT - c.thr, -0.2, 0.2); c.brk = 1 - c.thr; c.steer += (tS * DMAX * 0.5 - c.steer) * 0.2; const f = c.thr * (0.62 + 0.05 * ((tick >> 2) % 3)); c.rpm += (f - c.rpm) * 0.18; c.flg = 0; return c;
    }
    if (c.lock > 0) c.lock--; else if ((q.reset | 0) & 1 && !dead) { const a = c.d < 0 ? -c.d : c.d; if (a > 6.5 || c.v < 12 || c.bad > 50) { put(c, c.S - 3, clamp(c.d, -4, 4), RESET_V); c.lock = 130; c.thr = c.brk = 0; c.hit = 0; } }
    const frz = c.lock > 88; if (frz) { tw = ps = 0; }
    // педалі й кермо мають хід: миттєвих стрибків немає
    c.thr += clamp((frz ? 0 : tT) - c.thr, -0.28, 0.2); c.brk += clamp((frz ? 0 : tB) - c.brk, -0.3, 0.24); c.tow += (tw - c.tow) * 0.12;
    let x = c.x, z = c.z, vx = c.vx, vz = c.vz, yaw = c.yaw, r = c.r, i = c.i; sc(yaw); let sy = SN, cy = CS, u = vx * sy + vz * cy, w = vx * cy - vz * sy;
    const v0 = Math.sqrt(vx * vx + vz * vz), G0 = aLat(u), dm = Math.min(DMAX, WB * G0 / Math.max(u * u, 40) + DSL); { const cb = u > 8 && c.beta * r > 0 ? clamp(c.beta, -0.5, 0.5) * CASTER * sm(0.02, 0.09, c.beta < 0 ? -c.beta : c.beta) : 0, e = (frz ? 0 : tS) * dm - cb - c.steer; c.steer += clamp(e * 0.42, -dm * 0.17, dm * 0.17); } const dl = c.steer + c.pull * c.dS * 0.018, sd = dl * (1 - dl * dl / 6), cd = 1 - dl * dl * 0.5;

    // покриття під кожним колесом
    const pt = psi[i] + kap[i] * (c.s - i * ds); sc(yaw - pt); const sr = SN, cr = CS, d0 = c.d, ad = d0 < 0 ? -d0 : d0; let m0 = 1, m1 = 1, m2 = 1, m3 = 1, dg = 0, dy = 0, off = 0, mf = 1, mr = 1;   // колеса: 0 — переднє ліве, 1 — переднє праве, 2 — заднє ліве, 3 — заднє праве
    if (ad + 1.9 * (sr < 0 ? -sr : sr) + 0.85 > 6.5) {
      const kF = Math.round(LF * cr), iF = (i + kF + N) % N, iR = (i - kF + N) % N, aF = d0 + LF * sr, aR = d0 - LR * sr, o = 0.82 * cr, q0 = sf(iF, aF + o), q1 = sf(iF, aF - o), q2 = sf(iR, aR + o), q3 = sf(iR, aR - o); m0 = MU[q0]; m1 = MU[q1]; m2 = MU[q2]; m3 = MU[q3];
      if (v0 > 6 && (q0 === KERB || q1 === KERB || q2 === KERB || q3 === KERB)) { const f = c.s * 0.6667, g = f - Math.floor(f) < 0.5 ? 0.1 : -0.12; if (q0 === KERB) m0 += g; if (q1 === KERB) m1 += g; if (q2 === KERB) m2 -= g; if (q3 === KERB) m3 -= g; }   // бордюр: зубці підкидають колесо
      const gv = (q0 === GRAVEL) + (q1 === GRAVEL) + (q2 === GRAVEL) + (q3 === GRAVEL), gs = (q0 === GRASS) + (q1 === GRASS) + (q2 === GRASS) + (q3 === GRASS), pn = (q0 === PAINT) + (q1 === PAINT) + (q2 === PAINT) + (q3 === PAINT);
      dg = 0.25 * (gv * Math.min(2.2 + 0.42 * v0, 15) + gs * Math.min(1.4 + 0.075 * v0, 5) + (ad > 7.6 ? pn * 1.3 : 0)); off = gv + gs; { const e = RES[q0] + RES[q2] - RES[q1] - RES[q3]; if (e) dy = 0.25 * e * Math.min(1.8 + 0.2 * v0, 9); } if (off > 1) c.dirt = Math.min(1, c.dirt + 0.05);
      if (off > 1 || ad > 7.6) fl |= F_OFF;
    }
    if (c.dirt > 0) { const g = 1 - 0.07 * c.dirt; if (!off) { mf *= g; mr *= g; } c.dirt = c.dirt > 0.011 ? c.dirt - 0.011 : 0; if (c.dirt > 0.05) fl |= F_DIRT; }

    // пошкодження й перші миті після удару
    if (c.dF > 0) mf *= 1 - 0.2 * c.dF; if (c.dS > 0) { mf *= 1 - 0.1 * c.dS; mr *= 1 - 0.12 * c.dS; } let sb = 0.3 + 0.7 * stab; if (c.stun > 0) { const g = c.stun > 30 ? 1 : c.stun / 30; mf *= 1 - 0.22 * g; mr *= 1 - 0.34 * g; sb *= 1 - g; c.stun -= 1; } sb *= 14 * IZ / 1.62;
    // акумулятор
    const er = (q.ers | 0) & 1 && c.ers > 0 && c.thr > 0.5 && u > 8 && !frz; if (er) c.ers = c.ers > ERS_USE ? c.ers - ERS_USE : 0; else if (c.ers < 1) { c.ers += c.brk > 0.1 && u > 15 ? c.brk * ERS_GET : ERS_GET * 0.12; if (c.ers > 1) c.ers = 1; } const PE = PW * (er ? 1 + ERS_P : 1) * (1 - 0.3 * c.dS);
    // вага на колесах: стоячи, від притиску й та, що перейшла (з запізненням підвіски); звідси — межа зчеплення кожного
    const u2 = u * u, N9 = G9 + CL * u2, NF = 0.5 * (G9 * SFR + CL * AF * u2 - KX * c.ax), NR = 0.5 * N9 - NF, tf = c.ay * KY * 2 * RBAL, tr = c.ay * KY * 2 * (1 - RBAL);
    const n0 = NF - tf > 0.05 ? NF - tf : 0.05, n1 = NF + tf > 0.05 ? NF + tf : 0.05, n2 = NR - tr > 0.05 ? NR - tr : 0.05, n3 = NR + tr > 0.05 ? NR + tr : 0.05;
    const g0 = (M0 - M1 * n0) * n0 * m0 * mf, g1 = (M0 - M1 * n1) * n1 * m1 * mf, g2 = (M0 - M1 * n2) * n2 * m2 * mr * RG, g3 = (M0 - M1 * n3) * n3 * m3 * mr * RG, i0 = 1 / (L0 - L1 * n0), i1 = 1 / (L0 - L1 * n1), i2 = 1 / (L0 - L1 * n2), i3 = 1 / (L0 - L1 * n3), ikf = 1 / (K0 - K1 * NF), ikr = 1 / (K0 - K1 * NR), GR = (g2 + g3) * MXY, GB = MXY * Math.min((g0 + g1) / BIAS, (g2 + g3) / (1 - BIAS));

    // задній хід: стоїмо й далі тиснемо гальмо
    if (c.rev > 0) { if (c.brk < 0.08 || c.thr > 0.15) c.rev = 0; } else if (u < 1.2 && c.brk > 0.5 && c.thr < 0.1 && !frz) c.rev -= 1; else c.rev = 0; if (c.rev < -14) c.rev = 1; const back = c.rev > 0;
    const th = back ? 0 : c.thr * (1 - hd), bk = back ? 0 : c.brk, thc = th * (bk > 0.05 ? 1 - bk : 1);
    // зовнішні сили: поштовх від сусіда — впоперек траси, притримування — проти руху
    const px = nx[i] * ps * PUSH, pz = nz[i] * ps * PUSH; const s9 = AID + (1 - AID) * stab;   // гра: частина допомоги колесам (AID) є навіть у «профі», інакше на кнопках «все або нічого» машину не втримати
    const grip = c.stun > 0 ? 1 - (c.stun > 30 ? 1 : c.stun / 30) : 1, kY = (YAW0 + YAW1 * (u < 0 ? 0 : u)) * grip * (0.75 + 0.25 * stab), yL = 0.97 * (g0 + g1 + g2 + g3) / (u > 5 ? u : 5), kL = (LATD + LATV * v0) * grip * (0.6 + 0.4 * stab);
    let axm = 0, aym = 0, rF = 0, rR = 0, sF = 0, sR = 0, uf = c.uf, ur = c.ur;

    for (let k = 0; k < SUB; k++) {
      u = vx * sy + vz * cy; w = vx * cy - vz * sy; const su = u < 0 ? -1 : 1, au = u * su, cu = au > 6 ? au : 6, V = Math.sqrt(vx * vx + vz * vz), low = au < 1 ? au : 1, rt = r * TR, ul = cu - rt > 3 ? cu - rt : 3, ug = cu + rt > 3 ? cu + rt : 3;
      // кути відведення й проковзування — у частках від межі колеса; крива одна на все
      const wf = w + LF * r, wr = w - LR * r, d9 = dl * su, a0 = (d9 - at(wf / ul)) * i0, a1 = (d9 - at(wf / ug)) * i1, a2 = -at(wr / ul) * i2, a3 = -at(wr / ug) * i3; sF = (uf - u) / cu * ikf; sR = (ur - u) / cu * ikr;
      const ff = sF * sF, rr = sR * sR, p0 = Math.sqrt(ff + a0 * a0), p1 = Math.sqrt(ff + a1 * a1), p2 = Math.sqrt(rr + a2 * a2), p3 = Math.sqrt(rr + a3 * a3), e0 = g0 * ev(p0), e1 = g1 * ev(p1), e2 = g2 * ev(p2), e3 = g3 * ev(p3);
      // осі: мотор або гальма крутять, шина тримає. Крок неявний — стійкий за будь-якої жорсткості шини
      const pf = p0 > p1 ? p0 : p1, pr = p2 > p3 ? p2 : p3, sl = s9 * clamp((pr - 0.85) * 1.6, 0, 0.95), tc = sR > 0.1 ? 1 - sl : 1, ab = 1 - s9 * clamp((pf - 0.85) * 1.6, 0, 0.9), ar = 1 - sl, Uw = ur > 9 ? ur : 9, dr = back ? -5.5 * c.brk * clamp(1 + u / 8, 0, 1) : thc * Math.min(PE / Uw, CAP * GR) * tc;
      const bf = bk * GB * BIAS * low * ab, br = bk * GB * (1 - BIAS) * low * ar + (th < 0.05 && bk < 0.05 && !back ? (0.9 + 0.012 * au) * low : 0), cf = (e0 + e1) * MXY * ikf / cu, cr9 = (e2 + e3) * MXY * ikr / cu, hw = H / WI;
      uf = (uf + hw * (cf * u - su * bf)) / (1 + hw * cf); ur = (ur + hw * (cr9 * u + dr - su * br)) / (1 + hw * cr9); if (bk > 0.05) { if (uf * su < 0) uf = 0; if (ur * su < 0) ur = 0; }
      const xf = cf * (uf - u), xr = cr9 * (ur - u), y0 = e0 * a0, y1 = e1 * a1, y2 = e2 * a2, y3 = e3 * a3, Fy = y0 + y1, Ry = y2 + y3;
      const ax = xf * cd - Fy * sd + xr, ayF = Fy * cd + xf * sd, ay = ayF + Ry, res = V > 0.05 ? (KD * V * V * (1 - TOW * c.tow) + (ROLL + dg) * (V < 1 ? V : 1) + hd * HOLD * (V < 6 ? V / 6 : 1)) / V : 0;
      // обертання: бік осей, різниця між лівим і правим колесом (гальма, газ, покриття) і стабілізація — понад 15° тягне ніс назад, понад 70° уже ні
      let mz = LF * ayF - LR * Ry + TR * ((e1 - e0) / (e0 + e1) * xf + (e3 - e2) / (e2 + e3) * xr + (y0 - y1) * sd) + TR * dy * low; const be = au > 4 ? -at(w / cu) : 0; if (be > 0.26) mz -= sb * (be > 1.2 ? 0 : be - 0.26); else if (be < -0.26) mz -= sb * (be < -1.2 ? 0 : be + 0.26);
      { const f9 = sm(8, 22, au), yk = u * dl / WB, yg = dl / dm * G0 * OVR * grip * Math.min(m0, m1) / (u > 5 ? u : 5), yw = clamp(yk + (yg - yk) * f9, -yL, yL); mz += clamp((yw - r) * kY, -26, 26) * low * IZ; }
      const wd = clamp(w * kL, -7, 7); vx -= wd * cy * H; vz += wd * sy * H;
      r += (mz / IZ - r * (1.1 + (au < 5 ? 3 : 0))) * H; vx += (ax * sy + ay * cy - vx * res + px) * H; vz += (ax * cy - ay * sy - vz * res + pz) * H; yaw += r * H; x += vx * H; z += vz * H; sc(yaw); sy = SN; cy = CS;
      axm += ax - u * res; aym += ay; if (pf > rF) rF = pf; if (pr > rR) rR = pr;
    }
    c.x = x; c.z = z; c.vx = vx; c.vz = vz; c.yaw = yaw = wrapA(yaw); c.r = r; c.uf = uf; c.ur = ur; const uL = locate(c); i = c.i;

    // ── стіни: не пускають, вирівнюють уздовж, забирають швидкість — тим більше, що гостріший кут ──
    const D0 = c.d, aD = D0 < 0 ? -D0 : D0; if (c.hit > 0) c.hit = c.hit > 0.03 ? c.hit * 0.9 : 0;
    if (aD > 6.4) {
      const W = D0 > 0 ? faceL : faceR, sg = D0 > 0 ? 1 : -1, pt1 = psi[i] + kap[i] * uL; sc(yaw - pt1); const s1 = SN, c1 = CS, g1 = Math.max(0.3, 1 - kap[i] * D0); let p = -9, jx = i;
      for (let k = 0; k < 6; k++) {   // шість точок по краю кузова — кожна точка у власному місці траси: на дузі метр кузова — не метр осі
        const e = k < 2 ? 2.75 : k < 4 ? 0 : -2.45, h = k & 1 ? 1 : -1, t = e * c1 - h * s1, f = (uL + t / g1) * ids, j = Math.floor(f), n0 = (i + j + N) % N, w0 = W[n0], a = sg * (D0 + e * s1 + h * c1 - kap[i] * t * t / (2 * g1)) - w0 - (W[(n0 + 1) % N] - w0) * (f - j); if (a > p) { p = a; jx = n0; }
      }
      if (p > 0) {
        const j2 = (jx + 2) % N, j0 = (jx - 2 + N) % N, sl = sg * (W[j2] - W[j0]) / (4 * ds) / Math.max(0.3, 1 - kap[jx] * sg * W[jx]), le = 1 / Math.sqrt(1 + sl * sl); let ex = (tx[jx] + nx[jx] * sl) * le, ez = (tz[jx] + nz[jx] * sl) * le;   // напрямок стіни
        const ix = -sg * ez, iz = sg * ex, vn = c.vx * ix + c.vz * iz; let vt = c.vx * ex + c.vz * ez; const m = Math.min(p, 1.2); c.x += ix * m; c.z += iz * m;   // (ix, iz) — від стіни до дороги: ліва нормаль до (ex, ez) — це (ez, −ex)
        const J = vn < 0 ? -vn : 0; { const s = vt < 0 ? -1 : 1, dv = Math.min(s * vt, 0.32 * J + 0.012 * J * J + 0.05); vt -= s * dv; } const vq = vn < 0 ? 0.14 * J : vn; c.vx = ex * vt + ix * vq; c.vz = ez * vt + iz * vq;
        let wa = at2(ex, ez); if (vt < 0 || (vt < 3 && s1 * s1 > 0.5 && c1 < 0)) wa += PI; const er = wrapA(wa - yaw); if (er < 1.9 && er > -1.9) { c.r += (clamp(er * 7, -3.5, 3.5) - c.r) * (J > 0.4 ? 0.5 : 0.16); }
        if (J > 0.5) c.hit = Math.max(c.hit, Math.min(1, J / 25)); fl |= F_WALL; locate(c);
        if (J > 5) { const nose = sg * s1 > 0.25 && c1 > 0; harm(c, nose ? (J - 4) / 14 : 0, (J - 8) / 21, sg); const k = J * 3.2 | 0; if (k > c.stun) c.stun = k > 60 ? 60 : k; }
      }
    }

    // ── прилади ──
    sc(c.yaw); u = c.vx * SN + c.vz * CS; w = c.vx * CS - c.vz * SN; const va = u < 0 ? -u : u; c.v = u; c.ax += (axm / SUB - c.ax) * 0.16; c.ay += (aym / SUB - c.ay) * 0.2; c.a = axm / SUB; c.k = aym / SUB; c.beta = va > 2 ? -at2(w, va) : 0;
    let g = c.gear || 1; if (tick >= c.gt) { if (g < 8 && u > GTOP[g] * 0.955 && c.thr > 0.3) { g++; c.gt = tick + 10; } else if (g > 1 && u < GTOP[g - 1] * 0.84) { g--; c.gt = tick + 5; } } c.gear = back ? 0 : g;
    { let q9 = va / GTOP[g] * 12500; if (g === 1 && c.thr > 0.1 && u < 14) q9 = Math.max(q9, 5200 + 4600 * c.thr); c.rpm += (clamp((q9 - 4000) / 8500, 0, 1) - c.rpm) * 0.5; }
    if (th > 0.4 && u < 40 && sR > (stab > 0.6 ? 1.05 : 1.3)) fl |= F_SPIN; if (bk > 0.3 && u > 7 && sF < -1.35) fl |= F_LOCK; if (c.tow > 0.25 && u > 40) fl |= F_TOW; if (va > 7 && (c.beta > 0.095 || c.beta < -0.095)) fl |= F_SLIDE;

    // ── коло, фініш: рахує лише новий найдальший метр, тож заднім ходом через лінію кола не накрутити ──
    if (c.S > c.top) {
      const p = c.top, lp = Math.floor(c.S / L); if (c.S >= 0 && lp > Math.floor(p / L) && lp > 0 && !(c.fin > 0)) { const f = clamp((lp * L - p) / Math.max(1e-6, c.S - p), 0, 1), tc = tick + f; c.lapT = tc - c.cross; if (lp > 0 && (!(c.best > 0) || c.lapT < c.best)) c.best = c.lapT; c.cross = tc; if (c.laps > 0 && lp >= c.laps) c.fin = tc; }
      c.top = c.S; const n = Math.max(1, Math.floor(c.top / L) + 1); c.lap = c.laps > 0 && n > c.laps ? c.laps : n;
    }
    if (c.fin > 0) fl |= F_FIN;
    // застряг або їде назад — через 2,5 с допомога сама попросить повернути на дорогу
    { const pt2 = psi[c.i]; sc(c.yaw - pt2); if ((va < 2.6 && !frz) || (CS < -0.1 && va < 12) || c.S < c.top - 25) c.bad++; else c.bad = c.bad > 4 ? c.bad - 4 : 0; }
    // не їде — вибуває; у практиці (laps = 0) — нова машина на тому самому місці
    if (tick > c.go + 120 && !(c.fin > 0) && !frz) {
      if (va < 1.6 || (va < 9 && c.thr < 0.1)) c.idle += 1; else c.idle = c.idle > 3 ? c.idle - 3 : 0;
      if (c.laps > 0) { if (c.idle > (dead ? OUT_DEAD : OUT_IDLE) || (dead && tick - c.dead > 600)) c.out = tick; } else if (dead && c.idle > 60) { put(c, c.S - 3, clamp(c.d, -4, 4), RESET_V); c.lock = 130; c.dF = c.dS = c.pull = c.dead = c.stun = c.idle = 0; }
    }
    c.flg = fl;
    if (!(c.x * 0 === 0 && c.z * 0 === 0 && c.vx * 0 === 0 && c.vz * 0 === 0 && c.yaw * 0 === 0 && c.r * 0 === 0 && c.S * 0 === 0) || va > 140 || c.r > 14 || c.r < -14) { const S = c.top * 0 === 0 ? c.top - 3 : 0; for (const k of FLD) if (!(c[k] * 0 === 0)) c[k] = 0; put(c, S, 0, RESET_V); c.lock = 130; }   // зламане число не вб'є гонку
    return c;
  }

  // ═════════════════════════════════════════════════════════════
  //  ГОНОЧНА ЛІНІЯ Й БЕЗПЕЧНА ШВИДКІСТЬ для будь-якої «смуги» [lo, hi]: лінія, стиснута в неї, — інша кривина, інша швидкість
  // ═════════════════════════════════════════════════════════════
  const LANE = 2.8, F = () => new Float64Array(N), Q = F(), Q1 = F(), Q2 = F(), kap1 = F(), PV = new Float32Array(16 * N), line = { d: new Float32Array(N), v: new Float32Array(N) };
  if (!o9.plain) {
    const B = raceLine(T, 4), M = B.length, R = F(); for (let i = 0; i < N; i++) { const f = i * ds / (L / M), j = Math.floor(f) % M, u = f - Math.floor(f), p0 = B[(j - 1 + M) % M], p1 = B[j], p2 = B[(j + 1) % M], p3 = B[(j + 2) % M]; R[i] = p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0))); }
    for (let i = 0; i < N; i++) { let q = 0, W = 0; for (let j = -8; j <= 8; j++) { const w = Math.exp(-j * j / 20); q += R[(i + j + N) % N] * w; W += w; } Q[i] = q / W / LIM; }
    for (let i = 0; i < N; i++) { const a = (i - 1 + N) % N, b = (i + 1) % N; Q1[i] = (Q[b] - Q[a]) / (2 * ds); Q2[i] = (Q[b] - 2 * Q[i] + Q[a]) / (ds * ds); kap1[i] = (kap[b] - kap[a]) / (2 * ds); }
    const kp = F(), h = F(), v = F();
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {   // a — скільки смуг віддано ліворуч, b — праворуч
      let lo = -LIM + b * LANE, hi = LIM - a * LANE; if (hi - lo < 1) { const m = (lo + hi) / 2; lo = m - 0.5; hi = m + 0.5; } const mid = (lo + hi) / 2, hw = (hi - lo) / 2;
      for (let i = 0; i < N; i++) { const k = kap[i], d = mid + hw * Q[i], d1 = hw * Q1[i], q = 1 - k * d, hh = q * q + d1 * d1; h[i] = Math.sqrt(hh); kp[i] = (k + (hw * Q2[i] * q + d1 * (kap1[i] * d + k * d1)) / hh) / h[i]; v[i] = vMax(Math.abs(kp[i]) / 0.955); }
      for (let p = 0; p < 2; p++) for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N, q = v[j], u = Math.min(1, Math.abs(kp[j]) * q * q / aLat(q)); v[i] = Math.min(v[i], Math.sqrt(q * q + 2 * aBrk(q) * 0.9 * Math.sqrt(1 - u * u * 0.9) * ds * h[i])); }
      for (let i = 0; i < N; i++) PV[(a * 4 + b) * N + i] = v[i];
      if (!a && !b) for (let i = 0; i < N; i++) { line.d[i] = d0of(i); line.v[i] = v[i]; }
    }
  }
  function d0of(i) { return LIM * Q[i]; }
  // поворот попереду (той, чий вихід ще не проїхали) для кожного метра
  const CN = new Uint8Array(N); if (T.corners.length) for (let i = 0; i < N; i++) { let b = 0, m = 1e9; T.corners.forEach((c, k) => { let q = c.apex + c.len * 0.3 - i * ds; if (q < 0) q += L; if (q < m) { m = q; b = k; } }); CN[i] = b; }
  let slope = 0; function prof(lo, hi, s) {   // межа швидкості смуги [lo, hi] на метрі s; нахил уздовж траси — у slope
    const f = (s - L * Math.floor(s / L)) * ids, j0 = Math.min(N - 1, Math.floor(f)), up = f - j0, j1 = (j0 + 1) % N, j3 = (j0 + 3) % N, a = clamp((LIM - hi) / LANE, 0, 2.999), q = clamp((lo + LIM) / LANE, 0, 2.999), a0 = a | 0, b0 = q | 0, fa = a - a0, fq = q - b0, o = (a0 * 4 + b0) * N, v0 = (1 - fa) * (1 - fq), v1 = (1 - fa) * fq, v2 = fa * (1 - fq), v3 = fa * fq, g = j => PV[o + j] * v0 + PV[o + N + j] * v1 + PV[o + 4 * N + j] * v2 + PV[o + 5 * N + j] * v3, x0 = g(j0), x1 = g(j1);
    slope = (g(j3) - x0) / (3 * ds); return x0 + (x1 - x0) * up;
  }
  const kapAt = s => { const f = (s - L * Math.floor(s / L)) * ids, j = Math.min(N - 1, Math.floor(f)), k = kap[j]; return k + (kap[(j + 1) % N] - k) * (f - j); };
  const vOf = (k, g) => vMax(Math.abs(k) / g);   // найбільша швидкість на дузі кривини k

  // ── кут коліс, щоб іти дугою кривини kw: потрібна сила передньої осі + гасіння зайвого обертання. Повертає −1…1 від повного керма ──
  const SLIP = 0.150, SQ = Math.PI / 2 / Math.atan(QT);   // кут відведення «на одиницю» в звичайному повороті
  const muAt = c => { const a = Math.abs(c.d); return a < 6.2 ? 1 - 0.07 * c.dirt : 0.5 * (MU[sf(c.i, c.d + 0.8)] + MU[sf(c.i, c.d - 0.8)]); };
  function wheel(c, kw, sat, mu) {
    const v = Math.max(c.v, 4), G = aLat(v) * LR / WB * mu, w = -v * Math.tan(clamp(c.beta, -1.2, 1.2)), y = clamp((LR * kw * v * v + IZ * (kw * v - c.r) * 9) / WB / G, -sat, sat), al = SLIP * Math.tan(Math.asin(y * 0.998) / QT) / SQ;
    const dl = v < 7 ? Math.atan(WB * kw) : al + Math.atan((w + LF * c.r) / v), dm = Math.min(DMAX, WB * aLat(v) / Math.max(v * v, 40) + DSL), cb = v > 8 && c.beta * c.r > 0 ? clamp(c.beta, -0.5, 0.5) * CASTER * sm(0.02, 0.09, Math.abs(c.beta)) : 0; return clamp((dl + cb) / dm, -1, 1);
  }
  // скільки газу витримає зад і скільки гальма — перед, якщо частину зчеплення вже забрав поворот
  const gasMax = (c, mu, k = 1) => { const v = Math.max(c.v, 4), w = -v * Math.tan(clamp(c.beta, -1.2, 1.2)), y = Math.abs(Math.atan((w - LR * c.r) / v) / (SLIP * RP)), Y = Math.min(1, y), Tr = aTrc(v); return clamp(Math.sqrt(Math.max(0.03, 1 - Y * Y * 0.94)) * Tr * mu * k / Math.min(power(v), CAP * Tr), 0, 1); };

  // ═════════════════════════════════════════════════════════════
  //  ДОПОМОГА ПІЛОТОВІ
  //  raw: steer −1…1 (кнопки — рівно −1, 0, 1), thr, brk 0…1.  opt: steer 0…1, brake 0…1 або так/ні, thr — автогаз, tc 0…1 — щоб не зривало колеса
  // ═════════════════════════════════════════════════════════════
  const lv = x => x === true ? 1 : clamp(+x || 0, 0, 1);
  function assist(c, raw, opt, q) {
    const hs = lv(opt.steer), hb = lv(opt.brake), tc = opt.tc === undefined ? Math.max(hs, hb) : lv(opt.tc), v = c.v, mu = muAt(c); let R = clamp(+raw.steer || 0, -1, 1), rt = clamp(+raw.thr || 0, 0, 1), rb = clamp(+raw.brk || 0, 0, 1);
    // 1. кнопка → кермо: наростає плавно (на швидкості повільніше), відпускається швидше, перекладання — найшвидше
    { const dig = R === 0 || R === 1 || R === -1; if (dig) R *= 1 - 0.5 * (1 - hs) * sm(42, 78, v); const e = R - c.w, back = R * c.w < 0 || Math.abs(R) < Math.abs(c.w), rate = dig ? (back ? 7.5 : (5.6 - 3 * sm(20, 80, v)) * (1.3 - 0.6 * Math.abs(c.w))) : 14, m = rate / HZ; c.w += clamp(e, -m, m); }
    // 2. кермо: 0 — кут коліс напряму; 1 — кнопка задає, куди зсуватись відносно дороги, а дугу машина тримає сама
    const i = c.i, V = Math.sqrt(c.vx * c.vx + c.vz * c.vz), vd = c.vx * nx[i] + c.vz * nz[i], vs = c.vx * tx[i] + c.vz * tz[i], lim = aLat(v) * mu / Math.max(v * v, 60); let st = c.w, kw = 0; const fwd = vs > 0.3 * V && v > 6;
    if (fwd && v > 12) st = clamp(0.72 * wheel(c, c.w * lim, 1, mu) + 0.28 * c.w, -1, 1);   // і без допомоги кермо задає дугу, а не голий кут: гасить зайве обертання. За дорогою тут ніхто не стежить
    let need = 0; if (fwd) need = edge(c, V, vd);
    if (hs > 0 && fwd) {
      const kr = kapAt(c.s + v * 0.11), kc = kr / Math.max(0.5, 1 - kr * c.d), th = Math.atan2(vd, vs), vl = 5.5 + 0.045 * v, tw = c.w * Math.min(0.32, vl / Math.max(v, 12));
      // поворот проходить людина, а не допомога: доки кнопку в бік повороту не натиснуто, машина лише частково йде за дорогою й випливає назовні
      const t1 = c.w * kc > 0 ? Math.min(1, Math.abs(c.w) * 1.6) : 0, lazy = sm(0.004, 0.011, Math.abs(kc)) * (1 - c.en); c.en += clamp(t1 - c.en, -1.3 / HZ, 7 / HZ);
      kw = 0.86 * kc * (1 - 0.42 * lazy) + (tw - th * (1 - 0.8 * lazy)) / (0.45 * v); { const dp = c.d + vd * 0.65, e = Math.abs(dp) - 5.5; if (e > 0) kw -= Math.sign(dp) * Math.min(15, 3.2 * e + 1.2 * Math.max(0, vd * Math.sign(dp))) / (v * v); }   // біля краю м'яко повертає на дорогу
      if (lazy < 0.5 && need * kc > 0 && Math.abs(kw) < Math.abs(need) * 0.96) kw += (need * 0.96 - kw) * 0.75;                                              // бачить, що так не впишеться, — докручує
      kw = clamp(kw, -lim * 0.985, lim * 0.985); st += (wheel(c, kw, 1, mu) - st) * hs;
    }
    // 3. гальма: швидкість для тієї смуги, якою людина справді заходить у поворот
    let bk = rb, gs = opt.thr ? 1 : rt; if (rb > 0.05) gs = opt.thr ? 0 : Math.min(gs, 1 - rb);
    if (fwd && T.corners.length) {
      const k = T.corners[CN[i]], to = wrapS(k.apex - k.len * 0.42 - c.s), cr = clamp(c.d, -LIM, LIM); if (c.kc !== k.n) { c.kc = k.n; c.ko = cr; } if (to > 0) c.ko += (cr - c.ko) * 0.12;   // до входу стежимо, де машина; у повороті пам'ятаємо, звідки зайшла
      const lo = k.dir > 0 ? clamp(c.ko - 0.5, -LIM, LIM - 3) : -LIM, hi = k.dir > 0 ? LIM : clamp(c.ko + 0.5, -LIM + 3, LIM), pf = (1.03 - 0.09 * hb) * Math.sqrt(mu), va = prof(lo, hi, c.s + v * 0.1 + 0.5) * pf, sl = slope * pf; let a = Math.min(0, va * sl) + 9 * (va - v);
      if (need) { const vk = vOf(need, 0.97 * mu); if (v > vk) a = Math.min(a, -(v * v - vk * vk) / 26); }
      const w = Math.max(hb, 0); if (hb > 0) { const ab = -(a + KD * v * v * 0.8) / aBrk(v); if (ab > 0.04) { bk = Math.max(bk, clamp(ab, 0, 1)); } if (a < 1.5) gs *= 1 - w * sm(1.5, -1.5, a); }
    }
    // 4. щоб не зривало: газ і гальмо — у межах того, що лишив поворот
    if (tc > 0) { gs = Math.min(gs, 1 + (gasMax(c, mu) - 1) * tc); const Yn = Math.min(1, Math.abs(c.k) / (aLat(v) * mu)); bk = Math.min(bk, 1 + (Math.sqrt(Math.max(0.12, 1 - 0.9 * Yn * Yn)) - 1) * tc); }
    if (v < 1.5 && rb > 0.5) { bk = rb; gs = 0; } c.kb += clamp(bk - c.kb, -0.22, 0.2); if (rb >= bk) c.kb = Math.max(c.kb, bk);
    q.steer = Math.round(st * 127); q.thr = Math.round(clamp(gs, 0, 1) * 15); q.brk = Math.round(clamp(c.kb, 0, 1) * 15); if (q.brk > 1 && rb < 0.05 && !opt.thr) q.thr = Math.min(q.thr, 15); if (q.brk > 1) q.thr = 0; q.ers = raw.ers ? 1 : 0; q.stab = opt.stab === undefined ? Math.round(2 * tc) : clamp(opt.stab | 0, 0, 2); q.reset = raw.reset || (opt.reset !== false && c.bad > 150) ? 1 : 0; return q;
  }
  // найменша кривина, з якою машина ще не вилетить за зовнішній край у найближчі ~50 м (0 — нічого не треба)
  const EDG = [10, 18, 28, 40, 54];
  function edge(c, V, vd) {
    const ux = c.vx / V, uz = c.vz / V; let kl = 1, kr = -1; for (let e = 0; e < 5; e++) {
      const j = idx(c.s + EDG[e]), at = g => { const D = g * Math.max(6.1, Math.min(7.4, g * c.d + 0.3)), X = TX[j] + nx[j] * D - c.x, Z = TZ[j] + nz[j] * D - c.z, f = X * ux + Z * uz, l = X * uz - Z * ux; return f > 1 ? 2 * l / (f * f + l * l) : g; };
      const a = Math.min(kl, at(1)), b = Math.max(kr, at(-1)); if (a < b) break; kl = a; kr = b;            // далі — вже наступний поворот
    }
    return kl < 0 ? kl : kr > 0 ? kr : 0;
  }

  // ═════════════════════════════════════════════════════════════
  //  СУСІДИ: others — [{ S, d, v }…], де їх видно просто зараз. Наперед ніхто нікого не штовхає: кожен міняє лише власну машину
  // ═════════════════════════════════════════════════════════════
  const LEN = 5.5, WID = 2.05, TOWL = 64;
  const arc = (i, d) => { const f = 1 - kap[i] * d; return f < 0.5 ? 0.5 : f > 1.5 ? 1.5 : f; };   // на внутрішньому боці шпильки метр осі — це 0,8 м дороги
  function env(c, A, q) {
    let tow = 0, ps = 0, hd = 0; const i = c.i, vd = c.vx * nx[i] + c.vz * nz[i], v = c.v; if (v > 3 && A) for (let n = 0; n < A.length; n++) {
      const o = A[n]; if (!o || o === c) continue; let g = o.S - c.S; if (!(g * 0 === 0) || !(o.d * 0 === 0) || !(o.v * 0 === 0)) continue; if (g > 0.5 * L || g < -0.5 * L) g = wrapS(g % L); if (g > TOWL || g < -LEN * 2) continue; const e = o.d - c.d, ae = e < 0 ? -e : e; g *= arc(i, 0.5 * (c.d + o.d));
      if (g > 4 && v > 28 && o.v > 20) { const w = 1.5 + 0.022 * g; if (ae < w + 1.4) tow = Math.max(tow, (1 - sm(16, TOWL, g)) * (1 - sm(w - 0.6, w + 1.4, ae))); }                       // потік за машиною: щільний до 16 м, зникає на 64
      if (g < LEN && g > -LEN && ae < WID + 0.12) {   // торкнулись бортами: м'яко розсуває. Сам удар рахує сервер (touch, strike)
        const ov = 1 - sm(LEN - 1.4, LEN, g < 0 ? -g : g), pen = (WID + 0.12 - ae) / 1.1, sd = ae > 0.05 ? (e > 0 ? -1 : 1) : c.d > 0 ? -1 : 1, out = vd * sd; ps += sd * ov * clamp(pen * 1.15 - Math.max(0, out - 1.2) * 0.35, 0, 1);
      }
      if (g > LEN * 0.45 && g < LEN && ae < WID - 0.1) {   // уперлись у чужий бампер: крізь нього не їдемо
        const dv = v - o.v, k = (1 - sm(WID - 0.6, WID - 0.1, ae)) * sm(3, 8, o.v); if (dv > -2) hd = Math.max(hd, k * clamp((LEN - g) * 0.7 + dv * 0.05, 0, 1));
      }
    }
    q.tow = Math.round(15 * tow); q.push = Math.round(127 * clamp(ps, -1, 1)); q.hold = Math.round(15 * clamp(hd, 0, 1)); return q;
  }
  // сервер: чи міг пілот справді бачити поруч машину (S, d, v), якщо дані розійшлися на lag тіків (знак байдужий)
  const tolS = (v, lag) => 3 + (lag < 0 ? -lag : lag) * (0.12 + v / HZ), tolD = lag => 1.1 + 0.05 * (lag < 0 ? -lag : lag);
  function near(c, S, d, v, lag = 0) { const g = wrapS((S - c.S) % L), t = tolS(Math.max(c.v, v), lag); return g > -LEN - 1 - t && g < TOWL + t && Math.abs(d - c.d) < 4 + tolD(lag); }
  // те саме, але окремо для кожного поля: що не підтверджується хоч одним сусідом — обнуляє.  A: [{ S, d, v, lag }…]
  function vet(c, A, q) {
    if (!q.tow && !q.push && !q.hold) return q; let t = 0, p = 0, h = 0; for (let n = 0; n < A.length; n++) {
      const o = A[n]; if (!o || o === c) continue; const lg = o.lag || 0, g = wrapS((o.S - c.S) % L), ts = tolS(Math.max(c.v, o.v), lg), td = tolD(lg), e = o.d - c.d, ae = Math.abs(e); if (g < -LEN - 1 - ts || g > TOWL + ts) continue;
      if (g > -ts && ae < 3 + td) t = 1; if (g < LEN + 0.6 + ts && ae < WID + 0.5 + td && (e * q.push < 0 || ae < td)) p = 1; if (g > -ts && g < 26 + ts && ae < WID + td) h = 1;
    }
    if (!t) q.tow = 0; if (!p) q.push = 0; if (!h) q.hold = 0; return q;
  }

  const D = { T, HZ, IN, SZ: FLD.length, FLD, spawn, step, save, load, surf, put, idx, wrapS, assist, env, near, vet, line, LIM, CN, prof, vOf, wheel, gasMax, touch, strike, aBrk, aTrc, power, drag, muAt, kapAt, arc, Q, Q1, Q2, kap1, get slope() { return slope; },
    pack: (q, B, o = 0) => { B[o] = clamp(q.steer | 0, -127, 127) & 255; B[o + 1] = clamp(q.thr | 0, 0, 15) << 4 | clamp(q.brk | 0, 0, 15); B[o + 2] = clamp(q.tow | 0, 0, 15) << 4 | clamp(q.hold | 0, 0, 15); B[o + 3] = clamp(q.push | 0, -127, 127) & 255; B[o + 4] = (q.reset | 0 ? 1 : 0) | (q.ers | 0 ? 2 : 0) | clamp(q.stab | 0, 0, 2) << 2; B[o + 5] = 0; return B; },
    unpack: (B, o = 0, q = {}) => { q.steer = B[o] << 24 >> 24; if (q.steer < -127) q.steer = -127; q.thr = B[o + 1] >> 4; q.brk = B[o + 1] & 15; q.tow = B[o + 2] >> 4; q.hold = B[o + 2] & 15; q.push = B[o + 3] << 24 >> 24; if (q.push < -127) q.push = -127; q.reset = B[o + 4] & 1; q.ers = B[o + 4] >> 1 & 1; q.stab = Math.min(2, B[o + 4] >> 2 & 3); return q; } };
  return D;
}

// ═════════════════════════════════════════════════════════════
//  БОТИ — ті самі байти керування, та сама фізика
//  skill 0…1 (≈ 53 … 47 с коло), pace — множник темпу (0.85 — автопілот за пілота, що вийшов), yield — пропускає людей і не виграє в них
//  others: [{ S, d, v, bot }…] — bot: true в ботів; без цього поля машина вважається людською
// ═════════════════════════════════════════════════════════════
export function createBot(D, { seed = 1, skill = 0.6, pace = 1, yield: yl = false } = {}) {
  const { T, LIM, Q, Q1, Q2, kap1 } = D, { L, N, kap, tx, tz, nx, nz } = T, R = rng((seed | 0) * 2654435 + 99), g3 = () => (R() + R() + R() - 1.5) * 1.15, sk = clamp(skill, 0, 1);
  const st = { lo: null, hi: 0, cn: -1, pf: 1, side: 0, tgt: 0, tT: 0, react: 2 + Math.round((1 - sk) * 6 + R() * 7), wob: R() * 100, bias: g3() * 0.35, thr: 0, brk: 0, slip: 0, ld: null, lv: 0, la: 0 }, base = 0.835 + 0.075 * sk, own = 0.80 + 0.14 * sk;
  const B = { seed, skill: sk, pace, yield: yl, st, drive };
  function drive(c, A, q, t) {
    q.steer = q.thr = q.brk = q.tow = q.push = q.hold = q.reset = q.ers = 0; q.stab = 2; const tick = c.tick;
    if (tick < c.go) { q.thr = tick > c.go - 90 ? 9 + Math.round(4 * Math.sin(tick * 0.21 + seed)) : 0; return q; }
    const i = c.i, v = Math.max(c.v, 3), k0 = kap[i], vd = c.vx * nx[i] + c.vz * nz[i], vs = c.vx * tx[i] + c.vz * tz[i], V = Math.hypot(c.vx, c.vz), mu = D.muAt(c), done = c.fin > 0;
    if (c.bad > 110) q.reset = 1;
    if (st.lo === null || c.lock > 45) { st.lo = clamp(c.d - 1.2, -LIM, LIM - 1); st.hi = clamp(c.d + 1.2, -LIM + 1, LIM); st.side = 0; }
    // ── темп на цей поворот: трохи інакший щоразу, зрідка — помилка ──
    const cn = D.CN[i]; if (cn !== st.cn) { st.cn = cn; const e = R(); st.pf = 1 + g3() * (0.012 + 0.02 * (1 - sk)) + (e < 0.03 + 0.06 * (1 - sk) ? 0.05 + 0.04 * R() : e > 0.97 - 0.05 * (1 - sk) ? -0.07 : 0); st.bias = clamp(st.bias + g3() * 0.35, -0.7, 0.7); }
    let pf = base * B.pace * st.pf, room = 0;
    // ── хто навколо ──
    const nw = Math.max(0.25, 1 - 0.75 * clamp((c.S + 150) / 420, 0, 1)); let lo = -LIM * own + st.bias, hi = LIM * own + st.bias, vmx = 1e3, af = 1e3, lead = null, gl = 1e3, live = -1e9, bl = 0, br = 0;
    if (A) for (let n = 0; n < A.length; n++) {
      const o = A[n]; if (!o || o === c) continue; let g = o.S - c.S; if (!o.bot && !(o.fin > 0) && g > live) live = g; if (g > 0.5 * L || g < -0.5 * L) g = D.wrapS(g % L); if (g > 60 || g < -34) continue; const e = o.d - c.d, ae = Math.abs(e), dv = c.v - o.v; if (g < 14 && g > -14) g *= D.arc(i, 0.5 * (c.d + o.d));
      if (g > -7.2 && g < 7.4) { if (e > 0) { bl = 1; hi = Math.min(hi, o.d - 2.62); } else { br = 1; lo = Math.max(lo, o.d + 2.62); } }   // поруч — лишаємо йому смугу
      else if (g < 0 && g > -13 && dv < -1 && ae > 1.2) { if (e > 0) hi = Math.min(hi, Math.max(o.d - 2.5, c.d)); else lo = Math.max(lo, Math.min(o.d + 2.5, c.d)); }   // уже висунувся збоку й швидший — не закриваємо двері
      if (g > 0 && g < gl && (ae < 2.5 || (st.tgt === o && st.side))) { gl = g; lead = o; }
    }
    // ── обгін: обрати бік, коли наздоганяємо; тримати його, доки не проїдемо ──
    if (st.side && (tick > st.tT || !lead || lead !== st.tgt || gl > 34)) { st.side = 0; st.tgt = null; }
    if (lead) {
      const j = D.idx(lead.S), dv = c.v - lead.v, turn = Math.abs(k0) > 0.0085, slow = lead.v < 14 && c.v > lead.v + 4, near = gl < 8.5 + 1.15 * Math.max(0, dv) + (st.slip > 0.4 ? 5 : 0);
      if (!st.side && near && (dv > 0.4 || slow || st.slip > 0.5) && (!turn || dv > 5 || slow) && !done) {
        const k = T.corners[cn], dist = D.wrapS(k.apex - c.s), inn = k.dir, rl = LIM + 0.55 - (lead.d + 2.55), rr = LIM + 0.55 + (lead.d - 2.55), wl = rl > 0 && !(bl && hi < lead.d + 2.4) ? rl + (inn > 0 && dist < 190 ? 2.4 : 0) + (c.d > lead.d ? 1.6 : 0) + g3() : -9, wr = rr > 0 && !(br && lo > lead.d - 2.4) ? rr + (inn < 0 && dist < 190 ? 2.4 : 0) + (c.d < lead.d ? 1.6 : 0) + g3() : -9;
        if (Math.max(wl, wr) > -5) { st.side = wl > wr ? 1 : -1; st.tgt = lead; st.tT = tick + 60 * 5; }
      }
      if (st.side > 0) { lo = Math.max(lo, lead.d + 2.6); hi = Math.max(hi, LIM); } else if (st.side < 0) { hi = Math.min(hi, lead.d - 2.6); lo = Math.min(lo, -LIM); }
      // їхати слідом: повторюємо його швидкість у тому самому місці, а не в ту саму мить, і зважаємо на те, як гальмує він сам
      const la = lead === st.ld ? clamp((lead.v - st.lv) * HZ, -60, 20) : 0; st.la += (la - st.la) * 0.25; if (lead !== st.ld) st.la = 0; st.ld = lead; st.lv = lead.v;
      const w = 1 - sm(1.7, 2.3, Math.abs(lead.d - c.d)); if (w > 0 && !slow && gl > 3.2) {
        const p0 = D.prof(-LIM, LIM, c.s + c.v * 0.08), p1 = D.prof(-LIM, LIM, lead.S), gp = gl - 5.6, vt = lead.v + clamp(Math.min(p0, 90) - Math.min(p1, 90), 0, 40) * 0.9 + Math.max(-2.2, 1.5 * (gp - 1.2 - 0.022 * c.v)), nd = dv > 0 ? dv * dv / (2 * Math.max(gp - 0.5, 0.4)) : 0;
        af = Math.min(1e3, Math.max(2.4 * (vt - c.v), -26) + (nd > 3 ? Math.min(0, st.la) * 0.9 - nd : 0)); if (w < 1) af = af < 0 ? af * w : af;
      }
    }
    // ── пропустити людину: з'їхати з лінії й не тиснути; наприкінці — не виграти в жодному разі ──
    if (B.yield && live > -1e8 && !done && c.laps) { const left = c.laps * L - c.S, ah = -live; if (ah > 0) { const z = 1 - clamp(left / (L * 1.1), 0, 1); pf *= 1 - 0.05 * sm(0, 45, ah) - (0.05 + 0.13 * sm(0, 50, ah)) * z; if (left < 420 && ah < 90) pf *= 0.9; } }
    if (done) { const z = clamp((tick - c.fin) / 200, 0, 1); pf *= 1 - 0.3 * z; vmx = Math.min(vmx, 88 - 46 * z); const w = -2.6 * z; lo = -LIM; hi = Math.max(lo + 1.4, LIM + w * 2); }
    if (hi - lo < 0.5) { const m = clamp((lo + hi) / 2, -LIM - 0.3, LIM + 0.3); room = 1; lo = m - 0.25; hi = m + 0.25; if (bl && br) pf *= 0.93; }
    { const r = (0.9 + 0.055 * v) / HZ, w = 1.2 * nw; if (nw > 0.3 && !st.side && !bl && !br) { lo = Math.max(lo, c.d - 1.2 - (1 - nw) * 9); hi = Math.min(hi, c.d + 1.2 + (1 - nw) * 9); } st.lo += clamp(lo - st.lo, -r, r); st.hi += clamp(hi - st.hi, -r, r); if (st.hi < st.lo + 0.3) { const m = (st.lo + st.hi) / 2; st.lo = m - 0.15; st.hi = m + 0.15; } }
    // ── іти своєю лінією в дозволеній смузі ──
    const mid = (st.lo + st.hi) / 2, hw = (st.hi - st.lo) / 2, j = D.idx(c.s + v * 0.05), k = kap[j], wb = 0.16 * (1.4 - sk) * Math.sin(tick * 0.013 + st.wob), d = mid + wb + hw * Q[j], d1 = hw * Q1[j], qq = 1 - k * d, hh = qq * qq + d1 * d1, kt = (k + (hw * Q2[j] * qq + d1 * (kap1[j] * d + k * d1)) / hh) / Math.sqrt(hh);
    const e = c.d - (mid + wb + hw * Q[i]), ed = vd - hw * Q1[i] * vs / Math.max(0.4, 1 - k0 * c.d), v2 = Math.max(v * v, 36), fb = clamp(-(3.6 * e + 3.6 * ed), -10, 10) / v2, kw = clamp(kt + fb, -0.2, 0.2), pr = Math.sqrt(mu) * pf, sa = c.s + v * 0.1 + 0.4;
    let va = D.prof(clamp(st.lo, -LIM, LIM), clamp(st.hi, -LIM, LIM), sa) * pr, sl = D.slope * pr; { const vk = D.vOf(kw, mu * (0.62 + 0.36 * sk)); if (va > vk) { va = vk; sl = 0; } } if (vmx < va) { va = Math.max(vmx, 5); sl = 0; }
    let a = Math.min(Math.min(0, va * sl) + 7 * (va - v), af); const cosh = V > 2 ? vs / V : 1;
    if (vs < 0.4 * V || cosh < 0.4) {   // розвернуло: стати на гальма, далі — носом до дороги
      const h = Math.atan2(Math.sin(c.yaw - T.psi[i]), Math.cos(c.yaw - T.psi[i])); q.steer = Math.round(127 * clamp(-h * 1.5 - c.d * 0.05, -1, 1)); if (V > 9 && vs < 0) q.brk = 12; else q.thr = 5; D.env(c, A, q); return q;
    }
    q.steer = Math.round(127 * D.wheel(c, kw, 1, mu));
    const up = 0.055 + 0.05 * sk, gm = D.gasMax(c, mu, 0.80 + 0.16 * sk), th = a > 0 ? Math.min(1, gm, a / 5 + 0.15) : a > -1.2 ? 0.12 : 0, ab = -(a + KD * v * v) / aBrk(v); st.thr = tick < c.go + st.react ? 0 : Math.min(th, st.thr + up); st.brk = ab > 0.035 ? Math.min(1, ab) : 0;
    q.thr = Math.round(15 * clamp(st.thr, 0, 1)); q.brk = Math.round(15 * st.brk); if (q.brk > 0) { q.thr = 0; st.thr = 0; } D.env(c, A, q); st.slip = q.tow / 15; if (q.thr > 13 && v > 45 && !B.yield && (c.ers > 0.7 || (c.ers > 0.12 && (st.slip > 0.3 || st.er)))) { st.er = 1; q.ers = 1; } else st.er = 0; return q;
  }
  return B;
}
