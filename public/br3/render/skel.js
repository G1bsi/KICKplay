/* render/skel.js — скелет бійця br3 і проста математика поз. Без THREE і DOM: ті самі числа беруть гра, пакувальник (tools/br3_pack.mjs) і тести.
   Осі моделі (SPEC 9.1): +Z уперед, +Y угору, +X ЛІВОРУЧ, метри, ступні на y = 0. Суглоби — точно ті, що в blender/br3_soldier_lib.py (там X праворуч, Y уперед, Z угору).
   Поза кожної кістки: Q — поворот відносно пози спокою (одиничний = поза спокою), P — місце суглоба. Вершина: v' = Q·(v − R0) + P. */
const { sqrt, sin, cos, abs, hypot } = Math, D = Math.PI / 180;
const nrm = (x, y, z) => { const l = hypot(x, y, z); return [x / l, y / l, z / l]; }, add = (a, k, u) => [a[0] + k * u[0], a[1] + k * u[1], a[2] + k * u[2]];

export const BN = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'fingL', 'clavR', 'armR', 'foreR', 'handR', 'fingR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR', 'gun', 'mag'];
export const BS = 8;   // чисел на кістку в масивах поз: кватерніон 4, зсув 3, запас 1 (рівно два текселі)
export const NB = BN.length, BI = Object.fromEntries(BN.map((n, i) => [n, i]));
export const PAR = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 8, 2, 10, 11, 12, 13, 0, 15, 16, 17, 0, 19, 20, 21, -1, -1];
export const HIPS = 0, SPINE = 1, CHEST = 2, NECK = 3, HEAD = 4, CLAV = [5, 10], ARM = [6, 11], FORE = [7, 12], HAND = [8, 13], FING = [9, 14], THIGH = [15, 19], SHIN = [16, 20], FOOT = [17, 21], TOE = [18, 22], GUN = 23, MAG = 24;   // пари: [ліва, права]

// суглоби в осях Blender, права сторона → осі гри
const J = {}; J.hips = [0, 0, .960]; J.spine = [0, .002, 1.060]; J.chest = [0, -.012, 1.215]; J.neck = [0, -.030, 1.490]; J.head = [0, -.008, 1.585]; J.top = [0, 0, 1.80];
J.clavR = [.022, .012, 1.455]; J.armR = [.186, -.022, 1.452]; J.foreR = add(J.armR, .292, nrm(.588, .1405, -.797)); J.handR = add(J.foreR, .255, nrm(.3446, .672, -.6557)); J.fingR = add(J.handR, .092, nrm(.27, .70, -.66)); J.tipR = add(J.fingR, .08, nrm(.10, .60, -.79));
J.thighR = [.094, 0, .925]; J.shinR = add(J.thighR, .425, nrm(.0872, .1558, -.984)); J.footR = add(J.shinR, .412, nrm(.0523, -.113, -.992)); { const s = sin(9 * D), c = cos(9 * D); J.toeR = [J.footR[0] + .135 * s, J.footR[1] + .135 * c, .036]; J.toeEndR = [J.toeR[0] + .085 * s, J.toeR[1] + .085 * c, .034]; }
export const JOINT = {}; for (const k in J) { const [x, y, z] = J[k]; JOINT[k] = [-x + 0, z, y]; if (k.endsWith('R')) JOINT[k.slice(0, -1) + 'L'] = [x, z, y]; }
export const R0 = new Float64Array(NB * 3); BN.forEach((n, i) => { const p = JOINT[n]; if (p) R0.set(p, i * 3); });
export const FOOT_OUT = 9 * D;                                                     // у позі спокою стопи розвернуті назовні
const dist = (a, b) => hypot(JOINT[a][0] - JOINT[b][0], JOINT[a][1] - JOINT[b][1], JOINT[a][2] - JOINT[b][2]);
export const LEN = { thigh: dist('thighL', 'shinL'), shin: dist('shinL', 'footL'), arm: dist('armL', 'foreL'), fore: dist('foreL', 'handL'), ankle: JOINT.footL[1], ball: hypot(JOINT.toeL[0] - JOINT.footL[0], JOINT.toeL[2] - JOINT.footL[2]), toeY: JOINT.toeL[1], hipX: JOINT.thighL[0], hipY: JOINT.thighL[1] - JOINT.hips[1] };

/* ── кватерніони в пласких масивах (x, y, z, w) ── */
export function qmul(o, oi, a, ai, b, bi) { const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3]; o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz; }
export function qrot(o, oi, q, qi, x, y, z) { const a = q[qi], b = q[qi + 1], c = q[qi + 2], w = q[qi + 3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); o[oi] = x + w * tx + b * tz - c * ty; o[oi + 1] = y + w * ty + c * tx - a * tz; o[oi + 2] = z + w * tz + a * ty - b * tx; }
export function qinv(o, oi, q, qi) { o[oi] = -q[qi]; o[oi + 1] = -q[qi + 1]; o[oi + 2] = -q[qi + 2]; o[oi + 3] = q[qi + 3]; }
/* поворот із кутів: yaw ліворуч +, pitch угору +, roll — верх праворуч +;  Q = Ry(yaw)·Rx(−pitch)·Rz(roll) */
export function qe(o, oi, yaw, pitch, roll) { const a = yaw * .5, b = -pitch * .5, c = roll * .5, sy = sin(a), cy = cos(a), sx = sin(b), cx = cos(b), sz = sin(c), cz = cos(c), x = cy * sx, y = sy * cx, z = -sy * sx, w = cy * cx; o[oi] = x * cz + y * sz; o[oi + 1] = y * cz - x * sz; o[oi + 2] = z * cz + w * sz; o[oi + 3] = w * cz - z * sz; }
export function qaxis(o, oi, x, y, z, a) { const s = sin(a * .5); o[oi] = x * s; o[oi + 1] = y * s; o[oi + 2] = z * s; o[oi + 3] = cos(a * .5); }
export function qmix(o, oi, a, ai, b, bi, t) { let d = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3]; const u = 1 - t, v = d < 0 ? -t : t, x = a[ai] * u + b[bi] * v, y = a[ai + 1] * u + b[bi + 1] * v, z = a[ai + 2] * u + b[bi + 2] * v, w = a[ai + 3] * u + b[bi + 3] * v, l = 1 / sqrt(x * x + y * y + z * z + w * w); o[oi] = x * l; o[oi + 1] = y * l; o[oi + 2] = z * l; o[oi + 3] = w * l; }
// матриця (стовпці u, v, n)·(стовпці b0)ᵀ → кватерніон: поворот, що переводить базис спокою b0 у (u, v, n), v = n × u
export function qbasis(o, oi, ux, uy, uz, nx, ny, nz, b, bi) {
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux, a0 = b[bi], a1 = b[bi + 1], a2 = b[bi + 2], b0 = b[bi + 3], b1 = b[bi + 4], b2 = b[bi + 5], c0 = b[bi + 6], c1 = b[bi + 7], c2 = b[bi + 8];
  const m00 = ux * a0 + vx * b0 + nx * c0, m01 = ux * a1 + vx * b1 + nx * c1, m02 = ux * a2 + vx * b2 + nx * c2, m10 = uy * a0 + vy * b0 + ny * c0, m11 = uy * a1 + vy * b1 + ny * c1, m12 = uy * a2 + vy * b2 + ny * c2, m20 = uz * a0 + vz * b0 + nz * c0, m21 = uz * a1 + vz * b1 + nz * c1, m22 = uz * a2 + vz * b2 + nz * c2, t = m00 + m11 + m22; let s;
  if (t > 0) { s = .5 / sqrt(t + 1); o[oi + 3] = .25 / s; o[oi] = (m21 - m12) * s; o[oi + 1] = (m02 - m20) * s; o[oi + 2] = (m10 - m01) * s; }
  else if (m00 > m11 && m00 > m22) { s = 2 * sqrt(1 + m00 - m11 - m22); o[oi + 3] = (m21 - m12) / s; o[oi] = .25 * s; o[oi + 1] = (m01 + m10) / s; o[oi + 2] = (m02 + m20) / s; }
  else if (m11 > m22) { s = 2 * sqrt(1 + m11 - m00 - m22); o[oi + 3] = (m02 - m20) / s; o[oi] = (m01 + m10) / s; o[oi + 1] = .25 * s; o[oi + 2] = (m12 + m21) / s; }
  else { s = 2 * sqrt(1 + m22 - m00 - m11); o[oi + 3] = (m10 - m01) / s; o[oi] = (m02 + m20) / s; o[oi + 1] = (m12 + m21) / s; o[oi + 2] = .25 * s; }
}
// базис (u, v, n) з осі u і приблизної нормалі n — 9 чисел
export function basis(u, n) { const [ux, uy, uz] = nrm(...u), d = ux * n[0] + uy * n[1] + uz * n[2], [nx, ny, nz] = nrm(n[0] - d * ux, n[1] - d * uy, n[2] - d * uz); return [ux, uy, uz, ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux, nx, ny, nz]; }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/* базиси спокою для двосуглобових кінцівок: вісь — уздовж кістки, нормаль — вісь коліна чи ліктя */
export const B0 = new Float64Array(NB * 9);
for (const s of 'LR') { const k = s === 'L' ? 0 : 1, T = JOINT['thigh' + s], K = JOINT['shin' + s], F = JOINT['foot' + s], A = JOINT['arm' + s], E = JOINT['fore' + s], H = JOINT['hand' + s], n = cross(sub(K, T), sub(F, K)), m = cross(sub(E, A), sub(H, E)); B0.set(basis(sub(K, T), n), THIGH[k] * 9); B0.set(basis(sub(F, K), n), SHIN[k] * 9); B0.set(basis(sub(E, A), m), ARM[k] * 9); B0.set(basis(sub(H, E), m), FORE[k] * 9); }
/* кисть: вісь — від зап'ястка до пальців, нормаль — ДОЛОНЯ (з долоні назовні). У позі спокою тильний бік дивиться вперед-угору (див. _arm у br3_soldier.py) */
for (const s of 'LR') { const k = s === 'L' ? 0 : 1, f = nrm(...sub(JOINT['fing' + s], JOINT['hand' + s])), d = f[2], n = nrm(-(0 - d * f[0]), -(0 - d * f[1]), -(1 - d * f[2])); B0.set(basis(f, n), HAND[k] * 9); B0.set(basis(sub(JOINT['tip' + s], JOINT['fing' + s]), n), FING[k] * 9); }

/* двосуглобова кінцівка: суглоб a (місце вже в P), ціль T, полюс K (напрям, куди дивиться коліно чи лікоть).
   Пише P проміжного й кінцевого суглобів і повороти обох кісток. Недосяжну ціль підтягує. */
export function ik2(Q, P, a, b, c, tx, ty, tz, kx, ky, kz, la, lb) {
  const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2]; let dx = tx - ax, dy = ty - ay, dz = tz - az, d = sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; dx /= d; dy /= d; dz /= d; const mx = (la + lb) * .9985, mn = abs(la - lb) + .03; d = d > mx ? mx : d < mn ? mn : d;
  const q = kx * dx + ky * dy + kz * dz; let px = kx - q * dx, py = ky - q * dy, pz = kz - q * dz, l = sqrt(px * px + py * py + pz * pz); if (l < 1e-5) { px = -dy; py = dx; pz = 0; l = sqrt(px * px + py * py) || 1; } px /= l; py /= l; pz /= l;
  const ca = (la * la + d * d - lb * lb) / (2 * la * d), sa = sqrt(1 - ca * ca > 0 ? 1 - ca * ca : 0), ux = dx * ca + px * sa, uy = dy * ca + py * sa, uz = dz * ca + pz * sa, ex = ax + ux * la, ey = ay + uy * la, ez = az + uz * la, hx = ax + dx * d, hy = ay + dy * d, hz = az + dz * d, nx = py * dz - pz * dy, ny = pz * dx - px * dz, nz = px * dy - py * dx;   // n = p × d — вісь згину
  P[b * 3] = ex; P[b * 3 + 1] = ey; P[b * 3 + 2] = ez; P[c * 3] = hx; P[c * 3 + 1] = hy; P[c * 3 + 2] = hz; qbasis(Q, a * 4, ux, uy, uz, nx, ny, nz, B0, a * 9); const v = 1 / lb; qbasis(Q, b * 4, (hx - ex) * v, (hy - ey) * v, (hz - ez) * v, nx, ny, nz, B0, b * 9);
}
