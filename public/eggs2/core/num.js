// Egg Guys 2 — числа, випадок із насінини, кватерніони. Без виділень: усе пише в переданий масив.
export const TAU = Math.PI * 2, DT = 1 / 60;
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrap = a => a - TAU * Math.round(a / TAU);
export function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x9E3779B1) ^ Math.imul((b | 0) + 0x7F4A7C15, 0x85EBCA77) ^ Math.imul((c | 0) + 0x165667B1, 0xC2B2AE3D);
  h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D); h = Math.imul(h ^ h >>> 12, 0x297A2D39); return ((h ^ h >>> 15) >>> 0) / 4294967296;
}
export const rng = seed => { let n = 0; return () => hash(seed, ++n, 77); };
export function qAxis(o, x, y, z, a) { const s = Math.sin(a / 2) / (Math.hypot(x, y, z) || 1); o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = Math.cos(a / 2); return o; }
export function qMul(o, a, b) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3], bx = b[0], by = b[1], bz = b[2], bw = b[3];
  o[0] = aw * bx + ax * bw + ay * bz - az * by; o[1] = aw * by - ax * bz + ay * bw + az * bx; o[2] = aw * bz + ax * by - ay * bx + az * bw; o[3] = aw * bw - ax * bx - ay * by - az * bz; return o;
}
export function qRot(o, q, x, y, z) {
  const a = q[0], b = q[1], c = q[2], w = q[3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  o[0] = x + w * tx + b * tz - c * ty; o[1] = y + w * ty + c * tx - a * tz; o[2] = z + w * tz + a * ty - b * tx; return o;
}
// 3×3 за рядками: світ = M · місцеве
export function qMat(m, i, x, y, z, w) {
  m[i] = 1 - 2 * (y * y + z * z); m[i + 1] = 2 * (x * y - z * w); m[i + 2] = 2 * (x * z + y * w);
  m[i + 3] = 2 * (x * y + z * w); m[i + 4] = 1 - 2 * (x * x + z * z); m[i + 5] = 2 * (y * z - x * w);
  m[i + 6] = 2 * (x * z - y * w); m[i + 7] = 2 * (y * z + x * w); m[i + 8] = 1 - 2 * (x * x + y * y);
}
