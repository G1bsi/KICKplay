/* render/ownbody.js — власне тіло у виді «очима» (бере render/soldiers.js): груди з жилетом, пояс, ноги й черевики, які людина бачить, коли дивиться вниз.
     ownIndex(сітка, індекси)        які трикутники бійця видно з власних очей: без голови, рук, шолома, рюкзака за спиною
     const own = createOwnBody();  own.bend(T, tx, R, o, cam, dt)      править уже пораховану позу (рядок текстури кісток) під камеру, own.cut() — інший боєць
   Навіщо правити: rig.js ставить тіло для чужих очей — камера стояла б у нього в грудях. Людина, що дивиться собі під ноги, відводить таз назад, а шию й голову вперед; тож таз іде назад рівно настільки, щоб шия була за камерою,
   (і тоді, коли він дивиться рівно: спринтер нахилений, без цього його плечі пролітали б перед лінзою),
   груди майже прямі, а СТОПИ лишаються, де стоять (не ковзають): їхній зсув міняється лише тоді, коли стопа й сама рухається. Тінь малюється з того самого рядка, тож вона завжди при ногах і разом із ними.
   Усе — гладкі функції справжнього нахилу камери (озирання теж), пам'ять на кадр не виділяється. */
import { NB, BS, R0, LEN, HIPS, SPINE, CHEST, NECK, HEAD, CLAV, ARM, FORE, HAND, FING, THIGH, SHIN, FOOT, TOE, GUN, MAG, qmul, qrot, qinv, qe, qmix, ik2 } from './skel.js';
const { sin, cos, min, max, abs, sqrt, atan2, asin, hypot, PI } = Math, D = PI / 180, TAU = PI * 2, cl = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, wrap = a => a - TAU * Math.floor((a + PI) / TAU);
const UP = [NECK, HEAD, ...CLAV, ...ARM, ...FORE, ...HAND, ...FING, GUN, MAG];
/* шия за камерою, м: погляд −k0…−k1° і −d0…−d1° · нахил грудей, ° · запас від шиї до камери вниз · скільки таз може осісти, щоб ноги дістали */
export const OWN = { on: 1, dz0: .12, dz1: .21, lean0: 5, lean1: 7, leanC: 14, k0: 4, k1: 32, d0: 35, d1: 82, dy: .05, side: .05, low: .04, sink: .06, run: .9, air: .7, chute: .45, top: 0 };
export function ownIndex(m, I, cut = 1.50) {
  const ok = new Uint8Array(m.n), bad = new Uint8Array(NB); for (const b of UP) bad[b] = 1; for (const b of CLAV) bad[b] = 0;
  for (let i = 0; i < m.n; i++) { const a = m.B[i * 4], b = m.B[i * 4 + 1], w = m.B[i * 4 + 2] / 255, k = m.B[i * 4 + 3], bw = (bad[a] ? w : 0) + (bad[b] ? 1 - w : 0); ok[i] = (k === 0 || k > 4 && k < 8 || (k === 8 || k === 9) && m.P[i * 3 + 2] > -.02) && !(k === 5 && m.M[i * 4 + 1] === 10) && bw < .5 && m.P[i * 3 + 1] < cut ? 1 : 0; }      // без рації на грудях: вона просто перед лінзою
  const o = []; for (let i = 0; i < I.length; i += 3) if (ok[I[i]] && ok[I[i + 1]] && ok[I[i + 2]]) o.push(I[i], I[i + 1], I[i + 2]); return new I.constructor(o);
}
export function createOwnBody() {
  const Q = new Float64Array(NB * 4), P = new Float64Array(NB * 3), v = new Float64Array(3), q0 = new Float64Array(4), q1 = new Float64Array(4), q2 = new Float64Array(4), pc = new Float64Array(3), e = new Float64Array(3), K = new Float64Array(6), F = new Float64Array(8); let ok = false;      // F: зсув стопи у світі x, z і де вона була минулого кадру, для двох
  const off = (q, a, b) => qrot(v, 0, Q, q * 4, R0[a * 3] - R0[b * 3], R0[a * 3 + 1] - R0[b * 3 + 1], R0[a * 3 + 2] - R0[b * 3 + 2]);
  const ang = b => { qrot(v, 0, Q, b * 4, 0, 0, 1); e[0] = atan2(v[0], v[2]); e[1] = asin(cl(v[1], -1, 1)); qe(q2, 0, e[0], e[1], 0); qinv(q2, 0, q2, 0); qmul(q1, 0, q2, 0, Q, b * 4); e[2] = wrap(2 * atan2(q1[2], q1[3])); };
  function bend(T, tx, R, o, cam, dt) {
    const S = OWN, yaw = R[o + 3], c = cos(yaw), sn = sin(yaw), wx = cam.x - R[o], wz = cam.z - R[o + 2], cx = c * wx - sn * wz, cz = sn * wx + c * wz, cy = cam.y - R[o + 1], psi = wrap(cam.yaw - yaw), ph = -cam.pitch / D, u = R[o + 11], ac = R[o + 10], vt = ac === 3 || ac === 4 ? sm(0, .10, u) * (1 - sm(.88, 1, u)) : 0, side = abs(sin(psi)), k = max(vt, sm(.1, .6, R[o + 8]), sm(S.k0, S.k1, ph), sm(.35, .9, side)), d = sm(S.d0, S.d1, ph); if (!S.on || hypot(cx, cz) > .8 || cy > 2.4) return ok = false;
    for (let b = 0; b < NB; b++) { const s = tx + b * BS, i = b * 4, j = b * 3; Q[i] = T[s]; Q[i + 1] = T[s + 1]; Q[i + 2] = T[s + 2]; Q[i + 3] = T[s + 3]; qrot(P, j, Q, i, R0[j], R0[j + 1], R0[j + 2]); P[j] += T[s + 4]; P[j + 1] += T[s + 5]; P[j + 2] += T[s + 6]; }
    const fx = sin(psi), fz = cos(psi), air = R[o + 9], crouch = min(1, max(0, R[o + 8])), cq = CHEST * 4; pc[0] = P[6]; pc[1] = P[7]; pc[2] = P[8]; const nd = min(0, (cx - P[NECK * 3]) * fx + (cz - P[NECK * 3 + 2]) * fz - S.dz0); q0[0] = Q[cq]; q0[1] = Q[cq + 1]; q0[2] = Q[cq + 2]; q0[3] = Q[cq + 3];
    for (let s = 0; s < 2; s++) { const a = THIGH[s] * 3, b = SHIN[s] * 3, f = FOOT[s] * 3, x = P[f] - P[a], y = P[f + 1] - P[a + 1], z = P[f + 2] - P[a + 2], kx = P[b] - P[a], ky = P[b + 1] - P[a + 1], kz = P[b + 2] - P[a + 2], u = (kx * x + ky * y + kz * z) / (x * x + y * y + z * z); K[s * 3] = kx - x * u; K[s * 3 + 1] = ky - y * u; K[s * 3 + 2] = kz - z * u; }      // куди дивиться коліно
    // ── груди майже прямі, повернуті за поглядом; таз лишає свій поворот ──
    ang(CHEST); qe(Q, cq, mix(e[0], psi + (e[0] - psi) * .5, k), mix(e[1], -(S.lean0 + S.lean1 * d + S.leanC * crouch) * D, k), e[2] * (1 - .5 * k)); ang(HIPS); qe(q2, 0, e[0], mix(e[1], max(e[1], -14 * D), k), e[2]); Q[0] = q2[0]; Q[1] = q2[1]; Q[2] = q2[2]; Q[3] = q2[3]; qmix(Q, SPINE * 4, Q, 0, Q, cq, .5);
    off(HIPS, SPINE, HIPS); let nx = v[0], ny = v[1], nz = v[2]; off(SPINE, CHEST, SPINE); nx += v[0]; ny += v[1]; nz += v[2]; off(CHEST, NECK, CHEST); nx += v[0]; ny += v[1]; nz += v[2];
    const sh = cl(mix(nd, (cx - P[0] - nx) * fx + (cz - P[2] - nz) * fz - mix(S.dz0, S.dz1, d) - S.side * side, k), -.45, .10); let hx = P[0] + fx * sh, hz = P[2] + fz * sh, wy = cy - S.dy - S.low * side - ny, hy = min(mix(P[1], mix(min(P[1], wy), wy, vt), k), cy + S.top - ny);
    // ── стопи: у русі йдуть за тазом, на місці стоять ──
    const sp = hypot(R[o + 5], R[o + 6]), kf = (air > 1.5 ? S.chute : air > .5 ? S.air : S.run * sm(.4, 2.6, sp)) * sh, ox = (c * fx + sn * fz) * kf, oz = (-sn * fx + c * fz) * kf;
    for (let s = 0; s < 2; s++) { const f = FOOT[s] * 3, i = s * 4, X = R[o] + c * P[f] + sn * P[f + 2], Z = R[o + 2] - sn * P[f] + c * P[f + 2]; if (!ok) { F[i] = ox; F[i + 1] = oz; } else { const q = air ? .6 * dt : 0, m = q + .4 * min(.5, hypot(X - F[i + 2], Z - F[i + 3])), a = ox - F[i], b = oz - F[i + 1], l = hypot(a, b), u = l > m ? m / l : 1; F[i] += a * u; F[i + 1] += b * u; } F[i + 2] = X; F[i + 3] = Z; const a = c * F[i] - sn * F[i + 1], b = sn * F[i] + c * F[i + 1], t = TOE[s] * 3; P[f] += a; P[f + 2] += b; P[t] += a; P[t + 2] += b; } ok = true;
    // ── ноги дістають: таз трохи осідає, далі — підходить до стопи. На перешкоді навпаки: руки тягнуть тіло вгору за камерою, а стопи відриваються від землі (інакше погляд падав би згори в порожній комір) ──
    const L = LEN.thigh + LEN.shin - .004; if (vt > 0) for (let s = 0; s < 2; s++) { off(HIPS, THIGH[s], HIPS); const f = FOOT[s] * 3, t = TOE[s] * 3, x = hx + v[0] - P[f], y = hy + v[1] - P[f + 1], z = hz + v[2] - P[f + 2], l = hypot(x, y, z), u = l > L ? vt * (l - L) / l : 0; P[f] += x * u; P[f + 1] += y * u; P[f + 2] += z * u; P[t] += x * u; P[t + 1] += y * u; P[t + 2] += z * u; }
    for (let s = 0; s < 2; s++) { off(HIPS, THIGH[s], HIPS); const f = FOOT[s] * 3, x = hx + v[0] - P[f], z = hz + v[2] - P[f + 2], h = max(.1, hy - S.sink + v[1] - P[f + 1]), r2 = max(.0004, L * L - h * h), q = x * x + z * z - r2; if (q > 0) { const b = x * fx + z * fz, D_ = b * b - q, t = b < 0 ? D_ > 0 ? -b - sqrt(D_) : -b : 0; hx += fx * t; hz += fz * t; } }
    for (let s = 0; s < 2; s++) { off(HIPS, THIGH[s], HIPS); const f = FOOT[s] * 3, x = hx + v[0] - P[f], z = hz + v[2] - P[f + 2], t = P[f + 1] + sqrt(max(.02, L * L - x * x - z * z)) - v[1]; if (hy > t) hy = t; }
    P[0] = hx; P[1] = hy; P[2] = hz; for (let s = 0; s < 2; s++) { const a = THIGH[s], f = FOOT[s] * 3; off(HIPS, a, HIPS); P[a * 3] = hx + v[0]; P[a * 3 + 1] = hy + v[1]; P[a * 3 + 2] = hz + v[2]; const x = P[f], y = P[f + 1], z = P[f + 2], t = TOE[s] * 3; ik2(Q, P, a, SHIN[s], FOOT[s], x, y, z, K[s * 3], K[s * 3 + 1], K[s * 3 + 2], LEN.thigh, LEN.shin); P[t] += P[f] - x; P[t + 1] += P[f + 1] - y; P[t + 2] += P[f + 2] - z; }
    off(HIPS, SPINE, HIPS); P[3] = hx + v[0]; P[4] = hy + v[1]; P[5] = hz + v[2]; off(SPINE, CHEST, SPINE); P[6] = P[3] + v[0]; P[7] = P[4] + v[1]; P[8] = P[5] + v[2];
    // ── усе вище грудей (для тіні) їде з ними як одне ціле ──
    qinv(q1, 0, q0, 0); qmul(q2, 0, Q, cq, q1, 0); for (let n = 0; n < UP.length; n++) { const b = UP[n], i = b * 4, j = b * 3; qmul(q1, 0, q2, 0, Q, i); Q[i] = q1[0]; Q[i + 1] = q1[1]; Q[i + 2] = q1[2]; Q[i + 3] = q1[3]; qrot(v, 0, q2, 0, P[j] - pc[0], P[j + 1] - pc[1], P[j + 2] - pc[2]); P[j] = v[0] + P[6]; P[j + 1] = v[1] + P[7]; P[j + 2] = v[2] + P[8]; }
    for (let n = 0; n < 2; n++) qmix(Q, CLAV[n] * 4, Q, CLAV[n] * 4, Q, cq, k);      // плечі без рук — рівні: підняті до куполів чи притиснуті до приклада стирчали б перед лінзою
    for (let b = 0; b < NB; b++) { const s = tx + b * BS, i = b * 4, j = b * 3; qrot(v, 0, Q, i, R0[j], R0[j + 1], R0[j + 2]); T[s] = Q[i]; T[s + 1] = Q[i + 1]; T[s + 2] = Q[i + 2]; T[s + 3] = Q[i + 3]; T[s + 4] = P[j] - v[0]; T[s + 5] = P[j + 1] - v[1]; T[s + 6] = P[j + 2] - v[2]; }
    const j = NECK * 3, a = (P[j] - cx) * fx + (P[j + 2] - cz) * fz, h = cy - P[j + 1]; return a < -.06 && h > -.05 && h < .6 && !(R[o + 8] > 1.35 && sp > 1);      // лягає на ходу: коліна пролітали б перед самою лінзою
  }
  return { bend, cut() { ok = false; } };
}
/* тканина зблизька: нормалі двох переплетень у одній плитці 128×128 (рг — кордура спорядження, 16 ниток по 0,9 мм; ба — саржа з сіткою «ріпстоп», 4 клітинки по 6 мм). Рахується за кілька мілісекунд, файла нема; далі гасне сама — рівнями текстури */
export function weave(N = 128) {
  const A = new Float32Array(N * N), B = new Float32Array(N * N), o = new Uint8Array(N * N * 4), rnd = (i, s) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + .5) / N * 16, v = (y + .5) / N * 16, i = Math.floor(u), j = Math.floor(v), a = u - i - .5, b = v - j - .5, h = (i + j) & 1, ra = .85 + .3 * rnd(i, 1), rb = .85 + .3 * rnd(j, 2);      // полотняне переплетення: нитка основи й піткання по черзі зверху
    const wa = sqrt(max(0, 1 - 3.8 * a * a)) * ra, wb = sqrt(max(0, 1 - 3.8 * b * b)) * rb; A[y * N + x] = max(wa * (.55 + .45 * cos(PI * b) * (h ? 1 : -1)), wb * (.55 + .45 * cos(PI * a) * (h ? -1 : 1))) + .10 * rnd(x * 7 + y, 3);
    const p = (x + .5) / N * 4, q = (y + .5) / N * 4, gx = abs(p - Math.floor(p) - .5), gy = abs(q - Math.floor(q) - .5), t = (p + q) * 8, r = .8 + .4 * rnd(Math.floor(p * 8 + 32) % 32, 4); B[y * N + x] = .55 * r * (.5 + .5 * sin(t * PI * 2 / 2)) + 0.7 * max(sm(.43, .49, gx), sm(.43, .49, gy)) + .16 * rnd(x + y * 13, 5);
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const X = (x + 1) % N, x_ = (x + N - 1) % N, Y = (y + 1) % N, y_ = (y + N - 1) % N, k = (y * N + x) * 4, e = v => 127.5 + 127.5 * cl(v, -1, 1); o[k] = e((A[y * N + x_] - A[y * N + X]) * 1.2); o[k + 1] = e((A[y_ * N + x] - A[Y * N + x]) * 1.2); o[k + 2] = e((B[y * N + x_] - B[y * N + X]) * .7); o[k + 3] = e((B[y_ * N + x] - B[Y * N + x]) * .7); }
  return { n: N, px: o };
}
