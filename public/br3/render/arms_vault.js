/* render/arms_vault.js — руки й зброя, поки боєць перелазить (дії 3 і 4), вигляд від першої особи. Чиста математика, без THREE і DOM, без виділення пам'яті в кадрі.
   LEDGE — край, на який лягає ліва долоня, у просторі лінзи (X праворуч, Y уперед, Z угору, м) і годинник перелазу. Щокадру пише view/vaultcam.js, читає render/arms.js у тому ж кадрі.
     const VH = createVaultHands(hold, P);     hold, P — хвати й пози пальців (arms.js, із hands.bin)
     VH.step(H, dt) → 1, поки руками керує цей файл: тоді arms.js вважає дію 3 чи 4 за 0. 0 — краю не знаємо: грає старий запис
     VH.gun(Gt)            — одразу після місця зброї Gt: права рука притискає її вниз праворуч, геть із середини кадру
     VH.left(W, F, A)      — одразу після лівої руки: кисть W (дзеркальний простір) і пальці F ідуть на край, стоять на тій самій точці світу, відштовхуються й вертаються на цівку
     VH.ev                 — події цього кадру: 'plant' (долоня на краю), 'land' (ноги на землі), 'grab' (рука знову на цівці)
   Усі частки часу — від справжнього початку й кінця перелазу, тож і вікно, і паркан, і низька колода йдуть за одним розкладом. */
import { qmul, qrot, qinv, qmix } from './skel.js';
const { sin, cos, exp, abs, min, max, sqrt, PI } = Math, D = PI / 180, F64 = n => new Float64Array(n), cl = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t, qn = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * x * (10 - 15 * x + 6 * x * x); }, bump = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); const s = sin(PI * x); return s * s; };
export const LEDGE = { on: 0, n: 0, t: 0, T: 1, tc: .4, tp: .15, tr: .5, kind: 4, hand: 1, v: 0, fall: 0, a: 1, x: 0, y: 1, z: -.5, fx: 0, fy: 1, fz: 0, ux: 0, uy: 0, uz: 1 };
/* де зброя, поки права рука тримає її сама: x, y, z місця над спуском (м), yaw ліворуч +, pitch дулом угору +, roll правим боком униз + (°). Довга й пістолет: на дорозі над краєм і над самою землею */
export const TUCK = { long: [[.245, .270, -.335, 10, 30, 24], [.262, .235, -.360, 6, 38, 32]], pist: [[.190, .400, -.200, 12, 34, 14], [.205, .385, -.215, 10, 40, 18]] };
/* розворот кисті: рівна швидкість із м'якими краями (чверть шляху на розгін) — на п'ятому степені кисть перекидало б за два кадри */
const tz = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x < .25 ? x * x / .375 : x > .75 ? 1 - (1 - x) * (1 - x) / .375 : (x - .125) / .75; };
const qz = F64(4), qx = F64(4), qy = F64(4), v3 = F64(3), ax = (o, x, y, z, a) => { const s = sin(a / 2); o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = cos(a / 2); };
const fr = p => { const o = F64(8); ax(qz, 0, 0, 1, p[3] * D); ax(qx, 1, 0, 0, p[4] * D); ax(qy, 0, 1, 0, p[5] * D); qmul(o, 0, qz, 0, qx, 0); qmul(o, 0, F64(o), 0, qy, 0); o[4] = p[0]; o[5] = p[1]; o[6] = p[2]; return o; };
const mul = (o, a, b) => { qrot(v3, 0, a, 0, b[4], b[5], b[6]); const x = v3[0] + a[4], y = v3[1] + a[5], z = v3[2] + a[6]; qmul(o, 0, a, 0, b, 0); o[4] = x; o[5] = y; o[6] = z; };
/* кватерніон за осями X, Y, Z (стовпці) */
const basis = (o, a, d, g, b, e, h, c, f, k) => { const t = a + e + k; let s; if (t > 0) { s = .5 / sqrt(t + 1); o[3] = .25 / s; o[0] = (h - f) * s; o[1] = (c - g) * s; o[2] = (d - b) * s; } else if (a > e && a > k) { s = 2 * sqrt(1 + a - e - k); o[3] = (h - f) / s; o[0] = .25 * s; o[1] = (b + d) / s; o[2] = (c + g) / s; } else if (e > k) { s = 2 * sqrt(1 + e - a - k); o[3] = (c - g) / s; o[0] = (b + d) / s; o[1] = .25 * s; o[2] = (f + h) / s; } else { s = 2 * sqrt(1 + k - a - e); o[3] = (d - b) / s; o[0] = (c + g) / s; o[1] = (f + h) / s; o[2] = .25 * s; } };

export function createVaultHands(hold, P) {
  const L = LEDGE, TL = TUCK.long.map(fr), TP = TUCK.pist.map(fr), C = F64(8), S = F64(8), T = F64(8), G = F64(8); let n = L.n, t0 = -1, own = 0, w = 0, big = 1;
  const VH = { ev: [], w: 0, s: 0, cut() { n = L.n; own = 0; t0 = -1; },
    step(H, dt) { VH.ev.length = 0; const live = L.on && L.n !== n; n = L.n; if (!live) { own = 0; t0 = -1; VH.w = VH.s = VH.r = 0; return 0; } const t = L.t, e = L.T; if (t < t0) t0 = -1; own = 1; big = L.hand ? 1 : .42;
      if (L.hand && t0 < L.tp && t >= L.tp) VH.ev.push('plant'); if (t0 < e && t >= e && t0 >= 0) VH.ev.push('land'); if (L.hand && t0 < e + .20 && t >= e + .20) VH.ev.push('grab'); t0 = t;
      VH.w = w = qn(-.02, .13, t) * (1 - qn(e - .06, e + .23, t)) * big; VH.s = L.hand ? qn(.015, L.tp, t) * (1 - qn(L.tr, max(e + .25, L.tr + .26), t)) : 0; VH.r = L.hand ? tz(0, L.tp, t) * (1 - tz(L.tr, max(e + .25, L.tr + .26), t)) : 0; 
      { const k = 1 - qn(.50, .74, -L.uy); VH.s *= k; VH.r *= k; }      // погляд круто під ноги (нижче 30…48°): ліва лишається на зброї, інакше серед кадру висів би рукав без плеча
      return 1; },
    gun(Gt, g) { if (!own || w <= 0) return; const Q = g === 1 ? TP : TL, k = qn(L.tc - .12, L.T, L.t); qmix(G, 0, Q[0], 0, Q[1], 0, k); for (let i = 4; i < 7; i++) G[i] = mix(Q[0][i], Q[1][i], k);
      /* зброя має вагу: поки тіло летить через край — провисає й хитається, перед землею спливає, на землі б'є вниз і відпружинює */
      const t = L.t, a = t - L.T, sw = bump(L.tp, L.T - .02, t), up = a < 0 ? qn(-.20, -.01, a) : exp(-a / .05), hit = a > 0 ? exp(-a / .10) * sin(a * 21) : 0; G[4] += .022 * sw; G[5] -= .015 * sw; G[6] += .020 * up - .034 * sw;
      ax(qx, 1, 0, 0, (4 * up - 7 * sw) * D * big); qmul(G, 0, qx, 0, G, 0); ax(qy, 0, 1, 0, 10 * sw * D * big); qmul(G, 0, G, 0, qy, 0);
      const x = mix(Gt[4], G[4], w), y = mix(Gt[5], G[5], w), z = mix(Gt[6], G[6], w); qmix(Gt, 0, Gt, 0, G, 0, w); Gt[4] = x; Gt[5] = y; Gt[6] = z; if (hit) { ax(qx, 1, 0, 0, -9 * hit * D * big); qmul(Gt, 0, qx, 0, Gt, 0); Gt[6] -= .062 * hit * big; } },
    left(W, F, A) { const s = VH.s; if (!own || s <= 0) return; const r = A.tan / L.a, ux = A.dir[0], uy = A.dir[1], q = L.y * (1 - r);
      /* точка й осі краю: x дзеркальний; розтяг — щоб намальована долоня стояла рівно на намальованому краї */
      const px = -(L.x * r + ux * q), py = L.y, pz = L.z * r + uy * q; let zx = -L.ux, zy = L.uy, zz = L.uz, yx = -L.fx, yy = L.fy, yz = L.fz; const d = yx * zx + yy * zy + yz * zz; yx -= d * zx; yy -= d * zy; yz -= d * zz; const l = 1 / sqrt(yx * yx + yy * yy + yz * yz); yx *= l; yy *= l; yz *= l;
      basis(C, yy * zz - yz * zy, yz * zx - yx * zz, yx * zy - yy * zx, yx, yy, yz, zx, zy, zz); C[4] = px; C[5] = py; C[6] = pz; mul(T, C, hold.sill);
      /* край уже під лінзою й поза кадром: далі кисть лишається коло стегна, нижче кадру, — інакше рукав пройшов би крізь лінзу */
      { const k = 1 - qn(.22, .44, py); if (k > 0) { T[4] += .05 * k; T[5] = mix(T[5], .30, k); T[6] = mix(T[6], min(T[6] - .10, -.52), k); } }
      const go = L.t < L.tr, up = go ? sin(PI * s) : 0, x = mix(W[4], T[4], s), y = mix(W[5], T[5], s), z = mix(W[6], T[6], s) + .055 * up; qmix(W, 0, W, 0, T, 0, VH.r); W[4] = x + .02 * up; W[5] = y; W[6] = z;
      const f = qn(.35, 1, s), o = go ? qn(0, .4, s) * (1 - f) : (1 - f) * qn(0, .5, s), a = P.open, b = P.sill; for (let i = 0; i < 21; i++) F[i] = mix(mix(F[i], a[i], o), b[i], f); } };
  return VH;
}
