/* tools/br3_pose_body.mjs — нерухома поза бійця як 40 чисел і назад. Та сама математика, що в render/rig.js (той самий skel.js, ті самі HOLD і pivot), лише без ходи, дій і часу:
     const B = makeBody(T);  B.pose(x, зброя, постава 0…2, out|null)     числа → B.Q, B.P (і 25 кісток у out для малювання)
     const x = B.read(out, зброя, постава)                               будь-яка поза гри → ті самі числа (стовпчик «зараз»)
     B.points(PT)                                                        точки тіла для порівняння з фото
   Порядок кроків у pose() — той, який пропонує RIG.md для rig.js: стопи → таз → хребет → ключиці → голова → зброя → руки. */
import { V3 } from './br3_pose_lib.mjs';
const { sin, cos, atan2, asin, acos, abs, min, max, hypot, sqrt, PI } = Math, D = PI / 180, TAU = PI * 2, wrap = a => a - TAU * Math.floor((a + PI) / TAU), cl = (v, a, b) => v < a ? a : v > b ? b : v;
/* [ім'я, одиниця, рядок rig.js, що це, межі людини від, до] — одиниці друку: ° і см, усередині — радіани й метри */
export const NUM = [
  ['hipX', 'cm', '132', 'таз ліворуч', -14, 14], ['hipY', 'cm', '132 hStand', 'висота таза', 10, 97], ['hipZ', 'cm', '132 pz', 'таз уперед', -40, 20], ['hipYaw', '°', '94 hy', 'таз повернуто ліворуч', -80, 80], ['hipTilt', '°', '134 ptl', 'таз нахилено вперед', -20, 100], ['hipRoll', '°', '134 prl', 'таз завалено праворуч', -20, 20],
  ['waist', '', '205 (.5)', 'частка згину в попереку', .15, .9], ['chestYaw', '°', '138 blade', 'груди повернуто ліворуч', -80, 60], ['chestLean', '°', '139 bend', 'груди нахилено вперед', -25, 100], ['chestRoll', '°', '141 cr', 'груди завалено праворуч', -20, 20],
  ['neckLean', '°', '205 qe', 'шия вперед понад середину груди–голова', -15, 40], ['neckRoll', '°', '205 qe', 'шия вбік, праворуч +', -20, 30], ['headYaw', '°', '143 hyw', 'голова ліворуч', -25, 25], ['headDown', '°', '143 hp', 'голова вниз', -45, 50], ['headRoll', '°', '143 hr', 'голова до правого плеча', -10, 25],
  ['clavRF', '°', '208/262', 'праве плече вперед', -18, 28], ['clavRU', '°', '208/263', 'праве плече вгору', -8, 32], ['clavLF', '°', '208/262', 'ліве плече вперед', -18, 34], ['clavLU', '°', '208/263', 'ліве плече вгору', -8, 32],
  ['gunX', 'cm', '212/221', 'зброя ліворуч', -60, 60], ['gunY', 'cm', '212/221', 'висота ствола', 0, 190], ['gunZ', 'cm', '212/221', 'зброя вперед (спуск)', -20, 160], ['gunYaw', '°', '146 gy', 'дуло ліворуч', -180, 180], ['gunPitch', '°', '146 gp', 'дуло вгору', -89, 89], ['cant', '°', '146 grl', 'верх зброї праворуч', -60, 60],
  ['lz', 'cm', '231 fore[3]', 'ліва долоня по цівці', 0, 60], ['elbR', '°', '241', 'правий лікоть: 0 униз, 90 убік (лежачи — у світі)', -40, 130], ['elbL', '°', '241', 'лівий лікоть: 0 униз, 90 убік (лежачи — у світі)', -40, 130],
  ['footLX', 'cm', '104 ix', 'ліва стопа вбік', -15, 60], ['footLZ', 'cm', '104 iz', 'ліва стопа вперед', -110, 70], ['footLYaw', '°', '104 ih', 'ліва стопа носком ліворуч', -30, 110], ['heelL', '°', '197 fh', 'ліва п\'ята вгору', -10, 100],
  ['footRX', 'cm', '104 ix', 'права стопа (праворуч −)', -60, 15], ['footRZ', 'cm', '104 iz', 'права стопа вперед', -110, 70], ['footRYaw', '°', '104 ih', 'права стопа носком ліворуч (праворуч −)', -110, 30], ['heelR', '°', '197 fh', 'права п\'ята вгору', -10, 100],
  ['kneeL', '°', '159 kpole', 'ліве коліно назовні', -30, 60], ['kneeR', '°', '159 kpole', 'праве коліно назовні', -30, 60], ['rollL', '°', 'froll', 'ліва стопа на бік (лежачи)', -95, 95], ['rollR', '°', 'froll', 'права стопа на бік (лежачи)', -95, 95],
  ['liftL', 'cm', '110-119 fpos', 'ліва стопа над землею (лише рухи, --free)', 0, 80], ['liftR', 'cm', '110-119 fpos', 'права стопа над землею (лише рухи, --free)', 0, 80]];
export const NN = NUM.length, NI = Object.fromEntries(NUM.map((n, i) => [n[0], i])), UNIT = NUM.map(n => n[1] === '°' ? D : n[1] === 'cm' ? .01 : 1);
export const LO = NUM.map((n, i) => n[4] * UNIT[i]), HI = NUM.map((n, i) => n[5] * UNIT[i]);
/* точки: стовпці PT-масиву по 3 числа */
export const PTN = ['eye', 'helmetTop', 'chin', 'neck', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'toeL', 'toeR', 'gripR', 'handL', 'muzzle', 'butt', 'nape', 'eyeR', 'headC', 'c7', 'hips', 'spine', 'chest', 'sight', 'heelL', 'heelR'], PTI = Object.fromEntries(PTN.map((n, i) => [n, i]));

export function makeBody(T) {
  const { NB, BS, R0, LEN, B0, FOOT_OUT, HIPS, SPINE, CHEST, NECK, HEAD, CLAV, ARM, FORE, HAND, FING, THIGH, SHIN, FOOT, TOE, GUN, MAG, JOINT, qmul, qrot, qinv, qe, qmix, qaxis, ik2 } = T.skel, { pivot } = T.gait, HOLD = T.rig.HOLD, GS = T.gun.GUN, SIGHT = T.gun.SIGHT;
  const Q = new Float64Array(NB * 4), P = new Float64Array(NB * 3), q0 = new Float64Array(4), q1 = new Float64Array(4), q2 = new Float64Array(4), qb = new Float64Array(4), v = new Float64Array(3), w = new Float64Array(3), t2 = new Float64Array(2), hq = new Float64Array(8), hp = new Float64Array(6), N = NI;
  const CAX = [0, 1].map(k => { const b = HAND[k] * 9, fx = B0[b], fy = B0[b + 1], fz = B0[b + 2], nx = B0[b + 6], ny = B0[b + 7], nz = B0[b + 8]; return [fy * nz - fz * ny, fz * nx - fx * nz, fx * ny - fy * nx]; }), UF = [0, 1].map(k => { const b = FORE[k] * 9; return [B0[b], B0[b + 1], B0[b + 2]]; });
  const joint = (b, p) => { const i = b * 3, j = p * 3; qrot(P, i, Q, p * 4, R0[i] - R0[j], R0[i + 1] - R0[j + 1], R0[i + 2] - R0[j + 2]); P[i] += P[j]; P[i + 1] += P[j + 1]; P[i + 2] += P[j + 2]; };
  const clav = (k, fw, up) => { const m = k ? -1 : 1, b = CLAV[k]; qe(q2, 0, -fw * m, 0, up * m); qmul(Q, b * 4, Q, CHEST * 4, q2, 0); joint(b, CHEST); joint(ARM[k], b); };
  /* підошва відносно кісточки в осях стопи, що дивиться вперед: носок, подушечка, п'ята — для стоп, що лежать */
  const SOLE = [[.004, -.076, .222], [.050, -.088, .135], [-.045, -.088, .135], [.036, -.088, -.070], [-.036, -.088, -.070], [.045, -.03, .12], [-.045, -.03, .12]];
  let long = 1, G = GS[3], H = HOLD[3]; const off = new Float64Array(6);   // off — вільні зсуви зап'ястків у осях зброї (лише для чужого хвату на фото)
  function pose(x, gun, st, out = null) {
    G = GS[gun] || GS[3]; H = HOLD[gun] || HOLD[3]; long = G.long; const pw = st === 2 ? 1 : 0;
    // ── таз, груди, голова ──
    qe(Q, HIPS * 4, x[N.hipYaw], -x[N.hipTilt], x[N.hipRoll]); P[0] = x[N.hipX]; P[1] = x[N.hipY]; P[2] = x[N.hipZ]; qe(q0, 0, x[N.chestYaw], -x[N.chestLean], x[N.chestRoll]); qe(q1, 0, x[N.headYaw], -x[N.headDown], x[N.headRoll]);
    // ── ноги ──
    for (let k = 0; k < 2; k++) {
      const s = k ? 4 : 0, X = x[N.footLX + s], Z = x[N.footLZ + s], ya = x[N.footLYaw + s], h = x[N.heelL + s], rl = x[N.rollL + k], a = THIGH[k], b = SHIN[k], e = FOOT[k], t = TOE[k], kn = x[N.kneeL + k], m = k ? -1 : 1; joint(a, HIPS); qe(q2, 0, ya, -h, rl); let fx = X, fy, fz = Z;
      if (pw) { let lo = 0; for (const p of SOLE) { qrot(v, 0, q2, 0, p[0], p[1], p[2]); if (v[1] < lo) lo = v[1]; } fy = -lo + .004; } else { pivot(h, t2); fx += sin(ya) * t2[0]; fz += cos(ya) * t2[0]; fy = t2[1] + x[N.liftL + k]; }
      const ka = ya * .8 + m * kn; if (pw) ik2(Q, P, a, b, e, fx, fy, fz, m * sin(kn), -cos(kn), .10, LEN.thigh, LEN.shin); else ik2(Q, P, a, b, e, fx, fy, fz, sin(ka), .05, cos(ka), LEN.thigh, LEN.shin);
      const rs = -m * FOOT_OUT * .5; qb[0] = 0; qb[1] = sin(rs); qb[2] = 0; qb[3] = cos(rs); qmul(Q, e * 4, q2, 0, qb, 0); const bend = pw ? .15 : cl(h, 0, 1.5); qaxis(q2, 0, cos(FOOT_OUT), 0, -m * sin(FOOT_OUT), -bend); qmul(Q, t * 4, Q, e * 4, q2, 0); joint(t, e);
    }
    // ── хребет, ключиці, шия, голова ──
    qmix(Q, SPINE * 4, Q, HIPS * 4, q0, 0, x[N.waist]); joint(SPINE, HIPS); for (let j = 0; j < 4; j++) Q[CHEST * 4 + j] = q0[j]; joint(CHEST, SPINE); joint(NECK, CHEST); qmix(q2, 0, q0, 0, q1, 0, .55 + .15 * pw); qe(qb, 0, 0, -x[N.neckLean], x[N.neckRoll]); qmul(Q, NECK * 4, q2, 0, qb, 0); joint(HEAD, NECK); for (let j = 0; j < 4; j++) Q[HEAD * 4 + j] = q1[j];
    clav(1, x[N.clavRF], x[N.clavRU]); clav(0, x[N.clavLF], x[N.clavLU]);
    // ── зброя й зап'ястки на ній ──
    const g = GUN * 4, n = GUN * 3; qe(Q, g, x[N.gunYaw], x[N.gunPitch], x[N.cant]); P[n] = x[N.gunX]; P[n + 1] = x[N.gunY]; P[n + 2] = x[N.gunZ]; for (let j = 0; j < 4; j++) Q[MAG * 4 + j] = Q[g + j]; for (let j = 0; j < 3; j++) P[MAG * 3 + j] = P[n + j];
    for (let k = 0; k < 2; k++) { const h = k ? H.R : H.L, o = k * 3; qrot(v, 0, Q, g, h.p[0] + off[o], h.p[1] + off[o + 1], h.p[2] + off[o + 2] + (k ? 0 : long ? x[N.lz] : 0)); for (let j = 0; j < 3; j++) hp[o + j] = P[n + j] + v[j]; qmul(hq, k * 4, Q, g, h.q, 0); }
    // ── руки: лікоть — полюс (±sin a, −cos a, −.25) в осях грудей; лежачи руки витягнуті «над головою», там цей полюс збігся б із рукою — тому (±sin a, −cos a, −.1) в осях бійця ──
    for (let k = 0; k < 2; k++) { const A = ARM[k], E = FORE[k], W = HAND[k], K = FING[k], a = x[k ? N.elbR : N.elbL]; if (pw) { v[0] = (k ? -1 : 1) * sin(a); v[1] = -cos(a); v[2] = -.1; } else qrot(v, 0, Q, CHEST * 4, (k ? -1 : 1) * sin(a), -cos(a), -.25); ik2(Q, P, A, E, W, hp[k * 3], hp[k * 3 + 1], hp[k * 3 + 2], v[0], v[1], v[2], LEN.arm, LEN.fore); for (let j = 0; j < 4; j++) Q[W * 4 + j] = hq[k * 4 + j];
      if (out) { joint(K, W); qaxis(q2, 0, CAX[k][0], CAX[k][1], CAX[k][2], 78 * D); qmul(Q, K * 4, Q, W * 4, q2, 0); qinv(q2, 0, Q, E * 4); qmul(qb, 0, q2, 0, Q, W * 4); const u = UF[k], tw = wrap(2 * atan2(qb[0] * u[0] + qb[1] * u[1] + qb[2] * u[2], qb[3])); qaxis(q2, 0, u[0], u[1], u[2], cl(tw * .55, -1.5, 1.5)); qmul(qb, 0, Q, E * 4, q2, 0); Q.set(qb, E * 4); } }
    if (out) for (let b = 0; b < NB; b++) { const a = b * 4, d = b * 3, e = b * BS; qrot(v, 0, Q, a, R0[d], R0[d + 1], R0[d + 2]); for (let j = 0; j < 4; j++) out[e + j] = Q[a + j]; for (let j = 0; j < 3; j++) out[e + 4 + j] = P[d + j] - v[j]; }
    return out;
  }
  /* точка кістки b за місцем у позі спокою */
  const at = (o, i, b, x, y, z) => { qrot(o, i, Q, b * 4, x - R0[b * 3], y - R0[b * 3 + 1], z - R0[b * 3 + 2]); o[i] += P[b * 3]; o[i + 1] += P[b * 3 + 1]; o[i + 2] += P[b * 3 + 2]; }, onGun = (o, i, x, y, z) => { qrot(o, i, Q, GUN * 4, x, y, z); o[i] += P[GUN * 3]; o[i + 1] += P[GUN * 3 + 1]; o[i + 2] += P[GUN * 3 + 2]; };
  const PALM = HAND.map(b => { const i = b * 3, h = b * 9; return [0, 1, 2].map(k => R0[i + k] + B0[h + k] * .080 + B0[h + 6 + k] * .028); });
  function points(o, muz = null, but = null) { const c = (n, b) => { const i = PTI[n] * 3; o[i] = P[b * 3]; o[i + 1] = P[b * 3 + 1]; o[i + 2] = P[b * 3 + 2]; };
    at(o, 0, HEAD, 0, 1.685, .10); at(o, 3, HEAD, 0, 1.838, -.01); at(o, 6, HEAD, 0, 1.567, .100); at(o, 9, CHEST, 0, 1.462, .048); for (let k = 0; k < 2; k++) { const s = k ? 'R' : 'L'; c('shoulder' + s, ARM[k]); c('elbow' + s, FORE[k]); c('wrist' + s, HAND[k]); c('hip' + s, THIGH[k]); c('knee' + s, SHIN[k]); c('ankle' + s, FOOT[k]); at(o, PTI['toe' + s] * 3, TOE[k], (k ? -1 : 1) * .187, .022, .240); at(o, PTI['heel' + s] * 3, FOOT[k], (k ? -1 : 1) * .139, .012, -.066); }
    onGun(o, PTI.gripR * 3, 0, G.grip[0], G.grip[1]); at(o, PTI.handL * 3, HAND[0], ...PALM[0]); onGun(o, PTI.muzzle * 3, 0, 0, muz ?? G.len); if (G.butt) onGun(o, PTI.butt * 3, 0, G.butt[0], but ?? G.butt[1]); else c('butt', GUN); at(o, PTI.nape * 3, NECK, 0, 1.508, -.105); at(o, PTI.eyeR * 3, HEAD, -.032, 1.685, .098); at(o, PTI.headC * 3, HEAD, 0, 1.675, .005); c('c7', NECK); c('hips', HIPS); c('spine', SPINE); c('chest', CHEST); onGun(o, PTI.sight * 3, 0, SIGHT, G.rear); return o; }

  /* ── поза гри → числа ── */
  const ypr = (q, i) => { qrot(v, 0, q, i, 0, 0, 1); const p = asin(cl(v[1], -1, 1)), y = atan2(v[0], v[2]); qe(q2, 0, y, p, 0); qinv(qb, 0, q2, 0); qmul(q2, 0, qb, 0, q, i); return [y, p, wrap(2 * atan2(q2[2], q2[3]))]; }, rel = (a, ai, b, bi) => { qinv(qb, 0, a, ai); const o = new Float64Array(4); qmul(o, 0, qb, 0, b, bi); return o; }, qang = (a, ai, b, bi) => 2 * acos(min(1, abs(a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3])));
  function read(out, gun, st) {
    const x = new Float64Array(NN), pw = st === 2 ? 1 : 0, q = new Float64Array(NB * 4), p = new Float64Array(NB * 3); G = GS[gun] || GS[3]; H = HOLD[gun] || HOLD[3]; for (let b = 0; b < NB; b++) { for (let j = 0; j < 4; j++) q[b * 4 + j] = out[b * BS + j]; qrot(p, b * 3, q, b * 4, R0[b * 3], R0[b * 3 + 1], R0[b * 3 + 2]); for (let j = 0; j < 3; j++) p[b * 3 + j] += out[b * BS + 4 + j]; }
    let a = ypr(q, 0); x[N.hipX] = p[0]; x[N.hipY] = p[1]; x[N.hipZ] = p[2]; x[N.hipYaw] = a[0]; x[N.hipTilt] = -a[1]; x[N.hipRoll] = a[2]; a = ypr(q, CHEST * 4); x[N.chestYaw] = a[0]; x[N.chestLean] = -a[1]; x[N.chestRoll] = a[2]; a = ypr(q, HEAD * 4); x[N.headYaw] = a[0]; x[N.headDown] = -a[1]; x[N.headRoll] = a[2];
    { const c = qang(q, 0, q, CHEST * 4); let best = .5, e = 9; if (c > .02) for (let t = 0; t <= 1.0001; t += .01) { qmix(q1, 0, q, 0, q, CHEST * 4, t); const d = qang(q1, 0, q, SPINE * 4); if (d < e) { e = d; best = t; } } x[N.waist] = best; }
    qmix(q1, 0, q, CHEST * 4, q, HEAD * 4, .55 + .15 * pw); a = ypr(rel(q1, 0, q, NECK * 4), 0); x[N.neckLean] = -a[1]; x[N.neckRoll] = a[2]; for (let k = 0; k < 2; k++) { const m = k ? -1 : 1; a = ypr(rel(q, CHEST * 4, q, CLAV[k] * 4), 0); x[k ? N.clavRF : N.clavLF] = -a[0] * m; x[k ? N.clavRU : N.clavLU] = a[2] * m; }
    a = ypr(q, GUN * 4); x[N.gunX] = p[GUN * 3]; x[N.gunY] = p[GUN * 3 + 1]; x[N.gunZ] = p[GUN * 3 + 2]; x[N.gunYaw] = a[0]; x[N.gunPitch] = a[1]; x[N.cant] = a[2];
    { qinv(qb, 0, q, GUN * 4); const i = HAND[0] * 3, g = GUN * 3; qrot(w, 0, qb, 0, p[i] - p[g], p[i + 1] - p[g + 1], p[i + 2] - p[g + 2]); x[N.lz] = G.long ? w[2] - H.L.p[2] : 0; }
    for (let k = 0; k < 2; k++) { const s = k ? 4 : 0, m = k ? -1 : 1, e = FOOT[k] * 4, rs = m * FOOT_OUT * .5; q1[0] = 0; q1[1] = sin(rs); q1[2] = 0; q1[3] = cos(rs); const f = new Float64Array(4); qmul(f, 0, q, e, q1, 0); a = ypr(f, 0); x[N.footLYaw + s] = a[0]; x[N.heelL + s] = -a[1]; x[N.rollL + k] = a[2]; const i = FOOT[k] * 3; if (!pw) { pivot(-a[1], t2); x[N.footLX + s] = p[i] - sin(a[0]) * t2[0]; x[N.footLZ + s] = p[i + 2] - cos(a[0]) * t2[0]; x[N.liftL + k] = max(0, p[i + 1] - t2[1]); } else { x[N.footLX + s] = p[i]; x[N.footLZ + s] = p[i + 2]; } }
    // лікті й коліна: кут, за якого полюс дає те саме місце
    const find = (i, k, lo, hi) => { let b = 0, e = 9, J = i === N.elbL || i === N.elbR ? FORE[k] : SHIN[k]; for (const [w0, s] of [[1, .05], [.06, .003], [.004, .0002]]) { const c = b; for (let t = w0 === 1 ? lo : c - w0; t <= (w0 === 1 ? hi : c + w0); t += s) { x[i] = t; pose(x, gun, st); const d = hypot(P[J * 3] - p[J * 3], P[J * 3 + 1] - p[J * 3 + 1], P[J * 3 + 2] - p[J * 3 + 2]); if (d < e) { e = d; b = t; } } } x[i] = b; return e; };
    find(N.kneeL, 0, -1.2, 1.2); find(N.kneeR, 1, -1.2, 1.2); find(N.elbL, 0, -3.1, 3.1); find(N.elbR, 1, -3.1, 3.1); return x;
  }
  /* зап'ясток k: згин до долоні +, відведення до мізинця +, скручування — усе в радіанах */
  function wrist(k, o) { const u0 = UF[k], E = FORE[k], W = HAND[k], h = W * 9; const ux = P[W * 3] - P[E * 3], uy = P[W * 3 + 1] - P[E * 3 + 1], uz = P[W * 3 + 2] - P[E * 3 + 2], l = 1 / (hypot(ux, uy, uz) || 1); qrot(v, 0, Q, W * 4, B0[h], B0[h + 1], B0[h + 2]); const f = (v[0] * ux + v[1] * uy + v[2] * uz) * l, fx = v[0], fy = v[1], fz = v[2]; qrot(v, 0, Q, W * 4, B0[h + 6], B0[h + 7], B0[h + 8]); const n = (v[0] * ux + v[1] * uy + v[2] * uz) * l, sx = fy * v[2] - fz * v[1], sy = fz * v[0] - fx * v[2], sz = fx * v[1] - fy * v[0], s = (sx * ux + sy * uy + sz * uz) * l * (k ? -1 : 1);
    o[0] = atan2(-n, f); o[1] = atan2(-s, hypot(f, n)); qinv(q2, 0, Q, E * 4); qmul(qb, 0, q2, 0, Q, W * 4); o[2] = wrap(2 * atan2(qb[0] * u0[0] + qb[1] * u0[1] + qb[2] * u0[2], qb[3])); return o; }
  return { T, Q, P, off, pose, points, read, wrist, at, get G() { return G; }, get H() { return H; }, get long() { return long; } };
}
