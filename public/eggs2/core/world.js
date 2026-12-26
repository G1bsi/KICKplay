// Egg Guys 2 — світ рівня: деталі, їхній рух як функція часу, сітка пошуку, промені й опора.
import { qAxis, qMul, qRot, qMat, hash, clamp, mix, TAU, DT } from './num.js';
import { sd, half } from './shape.js';
import { builder } from './kit.js';

const Q = new Float64Array(4), V = new Float64Array(3), G3 = new Float64Array(3);
const fr = x => x - Math.floor(x);
function turn(o, c, ax, a) { qAxis(Q, ax[0], ax[1], ax[2], a); qRot(V, Q, o[0] - c[0], o[1] - c[1], o[2] - c[2]); o[0] = c[0] + V[0]; o[1] = c[1] + V[1]; o[2] = c[2] + V[2]; const x = o[3], y = o[4], z = o[5], w = o[6]; B4[0] = x; B4[1] = y; B4[2] = z; B4[3] = w; qMul(B4, Q, B4); o[3] = B4[0]; o[4] = B4[1]; o[5] = B4[2]; o[6] = B4[3]; }
const B4 = new Float64Array(4);
const sm = t => t * t * (3 - 2 * t);
// Удар молота: пауза → стрімкий удар → завмер → повільне повернення. 0…1
const hammer = f => f < .34 ? 0 : f < .44 ? ((f - .34) / .1) ** 2 : f < .60 ? 1 : 1 - sm((f - .60) / .40);
const punch = f => f < .5 ? 0 : f < .57 ? sm((f - .5) / .07) : f < .72 ? 1 : 1 - sm((f - .72) / .28);
function motion(m, t, st, o) {
  switch (m.t) {
    case 'spin': { if (m.wait) t = Math.max(0, t - m.wait); if (m.del) { o[1] += 6 * (1 - sm(clamp(t / m.del, 0, 1))); t = Math.max(0, t - m.del * .7); } let a = m.w * t + (m.ph || 0); if (m.up && t > 0) { const T = (m.wmax - Math.abs(m.w)) / m.up, s = Math.sign(m.w) || 1; a += s * (t < T ? m.up * t * t / 2 : m.up * T * T / 2 + m.up * T * (t - T)); } turn(o, m.c, m.ax, a); break; }
    case 'swing': { const f = t / m.per + (m.ph || 0); turn(o, m.c, m.ax, m.ease === 'hammer' ? m.amp * hammer(fr(f)) : m.amp * Math.sin(f * TAU)); break; }
    case 'slide': { const f = fr(t / m.per + (m.ph || 0)), k = m.ease === 'tri' ? 1 - Math.abs(1 - 2 * f) : m.ease === 'stop' ? (f < .4 ? 0 : f < .5 ? sm((f - .4) * 10) : f < .9 ? 1 : 1 - sm((f - .9) * 10)) : m.ease === 'punch' ? punch(f) : .5 - .5 * Math.cos(f * TAU); o[0] += m.d[0] * k; o[1] += m.d[1] * k; o[2] += m.d[2] * k; break; }
    case 'path': { const u = ((t * m.v + (m.up && t > 0 ? m.up * t * t / 2 : 0)) / m.L) + (m.ph || 0); let s = (m.hold0 && u < 0 ? 0 : fr(u)) * m.L, i = 0; while (i < m.pts.length - 2 && s > m.cum[i + 1]) i++; const a = m.pts[i], b = m.pts[i + 1], l = m.cum[i + 1] - m.cum[i], k = clamp((s - m.cum[i]) / l, 0, 1); o[0] += mix(a[0], b[0], k); o[1] += mix(a[1], b[1], k); o[2] += mix(a[2], b[2], k); if (m.roll) { const dx = b[0] - a[0], dz = b[2] - a[2], h = Math.hypot(dx, dz) || 1, c = [o[0], o[1], o[2]]; turn(o, c, [dz / h, 0, -dx / h], s / m.roll); } break; }
    case 'tilt': if (st) turn(o, m.c, m.ax, st.a); break;                                         // гойдалка-терези
    case 'tile': if (st && st.k > 0) { const s = t - st.k * DT, H = m.hold || .85; if (s > H) o[1] -= 14 * (s - H) ** 2; else if (s > 0) o[1] -= .10 * Math.min(1, s * 9) - (m.hold ? .05 : .02) * Math.sin(s * 40); } break;
    case 'door': if (st && st.k > 0) { const s = t - st.k * DT; if (s > 0) { o[0] += st.x * s; o[2] += st.z * s; o[1] += 3.4 * s - 11 * s * s; turn(o, [o[0], o[1], o[2]], [st.z, .15, -st.x], s * 5); } } break;
  }
  if (m.par) motion(m.par, t, null, o);
}
export function poseOf(p, t, out, st) { const a = p.p, q = p.q; out[0] = a[0]; out[1] = a[1]; out[2] = a[2]; out[3] = q[0]; out[4] = q[1]; out[5] = q[2]; out[6] = q[3]; if (p.mv) motion(p.mv, t, st, out); return out; }

export const GROW = 2.7;      // плитка відростає через стільки секунд, поки її шар ще «живий» (p.till)
const CELL = 3, PAD = 1.35, T7 = new Float64Array(7);
export function compile(level, seed, n) {
  const B = builder(seed, n); level.build(B); const W = B.done(); W.level = level; W.seed = seed; W.killY = level.killY; W.cell = CELL; W.t = 0;
  const P = W.pieces, N = P.length; W.X = new Float64Array(N * 12); W.X0 = new Float64Array(N * 12); W.off = new Uint8Array(N); W.movers = []; W.grid = new Map();
  const put = (i, x0, x1, z0, z1) => { for (let a = Math.floor((x0 - PAD) / CELL); a <= Math.floor((x1 + PAD) / CELL); a++) for (let b = Math.floor((z0 - PAD) / CELL); b <= Math.floor((z1 + PAD) / CELL); b++) { const k = key(a, b); let l = W.grid.get(k); if (!l) W.grid.set(k, l = []); l.push(i); } };
  const m = new Float64Array(9);
  P.forEach((p, i) => {
    p.n = i; const h = half(p); p.br = p.k === 'sph' ? p.R : Math.hypot(h[0], h[1], h[2]); if (p.k === 'cyl' || p.k === 'arc' || p.k === 'tor' || p.k === 'hex' || p.k === 'cap') p.br = Math.hypot(h[0], h[1]);
    if (p.mv) W.movers.push(p); if (p.ghost) { W.off[i] = 1; setX(W.X, i, poseOf(p, 0, T7)); return; }
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; const S = p.mv ? 96 : 1, per = p.mv ? (p.mv.per || (p.mv.L ? p.mv.L / p.mv.v : p.mv.w ? TAU / Math.abs(p.mv.w) : 1)) * (p.mv.par ? 7.3 : 1) : 0;
    for (let k = 0; k < S; k++) { poseOf(p, k / S * per, T7); qMat(m, 0, T7[3], T7[4], T7[5], T7[6]); const e = p.mv && p.mv.t === 'tilt' ? p.br * .2 : 0, ex = Math.abs(m[0]) * h[0] + Math.abs(m[1]) * h[1] + Math.abs(m[2]) * h[2] + e, ey = Math.abs(m[3]) * h[0] + Math.abs(m[4]) * h[1] + Math.abs(m[5]) * h[2], ez = Math.abs(m[6]) * h[0] + Math.abs(m[7]) * h[1] + Math.abs(m[8]) * h[2] + e; x0 = Math.min(x0, T7[0] - ex); x1 = Math.max(x1, T7[0] + ex); y0 = Math.min(y0, T7[1] - ey); y1 = Math.max(y1, T7[1] + ey); z0 = Math.min(z0, T7[2] - ez); z1 = Math.max(z1, T7[2] + ez); }
    p.bb = [x0, y0, z0, x1, y1, z1]; put(i, x0, x1, z0, z1); setX(W.X, i, poseOf(p, 0, T7));
  });
  W.X0.set(W.X); for (const [k, l] of W.grid) W.grid.set(k, Int32Array.from(l));
  const a = W.path; let s = 0; W.cum = a.map((p, i) => i ? (s += Math.hypot(p[0] - a[i - 1][0], p[2] - a[i - 1][2])) : 0); W.len = s; return W;
}
const key = (a, b) => (a + 4096) * 8192 + b + 4096;
function setX(X, i, o) { const j = i * 12; X[j] = o[0]; X[j + 1] = o[1]; X[j + 2] = o[2]; qMat(X, j + 3, o[3], o[4], o[5], o[6]); }
export function advance(W, t, reset) {
  const X = W.X, X0 = W.X0; W.t = t;
  for (const p of W.movers) { const j = p.n * 12, st = p.st >= 0 ? W.st[p.st] : null; if (p.tile) { let s = st.k > 0 ? t - st.k * DT : -1; if (s > GROW + .35 && p.till > st.k * DT) { st.k = 0; s = -1; W.off[p.n] = 0; setX(X, p.n, poseOf(p, t, T7, st)); for (let k = 0; k < 12; k++) X0[j + k] = X[j + k]; continue; } W.off[p.n] = s > (p.mv.hold || .85) + .18 ? 1 : 0; if (s > GROW && p.till > st.k * DT) { const g = clamp((s - GROW) / .35, .01, 1); poseOf(p, t, T7, null); for (let k = 0; k < 12; k++) X0[j + k] = X[j + k]; const cold = X[j + 1] < T7[1] - 1; setX(X, p.n, T7); for (let k = 3; k < 12; k++) X[j + k] *= g; if (cold) for (let k = 0; k < 12; k++) X0[j + k] = X[j + k]; continue; } if (!reset && (s < 0 || s > 6)) continue; } if (!p.ghost && p.mv.t === 'door') W.off[p.n] = st.k > 0 ? 1 : 0; for (let k = 0; k < 12; k++) X0[j + k] = X[j + k]; setX(X, p.n, poseOf(p, t, T7, st)); if (reset) for (let k = 0; k < 12; k++) X0[j + k] = X[j + k]; }
}
const NONE = new Int32Array(0);
export const cellAt = (W, x, z) => W.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || NONE;
// Відстань від точки до деталі i; нормаль — у світових координатах, у g
export function dist(W, i, x, y, z, g) {
  const X = W.X, j = i * 12, p = W.pieces[i], a = x - X[j], b = y - X[j + 1], c = z - X[j + 2];
  const d = sd(p, X[j + 3] * a + X[j + 6] * b + X[j + 9] * c, X[j + 4] * a + X[j + 7] * b + X[j + 10] * c, X[j + 5] * a + X[j + 8] * b + X[j + 11] * c, G3), u = G3[0], v = G3[1], w = G3[2];
  g[0] = X[j + 3] * u + X[j + 4] * v + X[j + 5] * w; g[1] = X[j + 6] * u + X[j + 7] * v + X[j + 8] * w; g[2] = X[j + 9] * u + X[j + 10] * v + X[j + 11] * w; return d;
}
// Чи може куля радіуса r у точці дістати деталь (груба перевірка)
export function far(W, i, x, y, z, r) { const X = W.X, j = i * 12, R = W.pieces[i].br + r, a = x - X[j], b = y - X[j + 1], c = z - X[j + 2]; return a * a + b * b + c * c > R * R; }
// Швидкість точки поверхні деталі
export function surfVel(W, i, x, y, z, o) {
  const p = W.pieces[i]; if (!p.mv) { o[0] = o[1] = o[2] = 0; } else {
    const X = W.X, Y = W.X0, j = i * 12, a = x - X[j], b = y - X[j + 1], c = z - X[j + 2], u = X[j + 3] * a + X[j + 6] * b + X[j + 9] * c, v = X[j + 4] * a + X[j + 7] * b + X[j + 10] * c, w = X[j + 5] * a + X[j + 8] * b + X[j + 11] * c;
    o[0] = (x - Y[j] - Y[j + 3] * u - Y[j + 4] * v - Y[j + 5] * w) * 60; o[1] = (y - Y[j + 1] - Y[j + 6] * u - Y[j + 7] * v - Y[j + 8] * w) * 60; o[2] = (z - Y[j + 2] - Y[j + 9] * u - Y[j + 10] * v - Y[j + 11] * w) * 60;
  }
  return o;
}
const N3 = new Float64Array(3), GR = { y: 0, nx: 0, ny: 1, nz: 0, piece: -1 };
// Опора під точкою: промінь униз (крок за відстанню)
export function groundAt(W, x, y, z, down = 6) {
  const L = cellAt(W, x, z); let s = 0;
  for (let it = 0; it < 28 && s < down; it++) { let m = 1e9, k = -1; for (let q = 0; q < L.length; q++) { const i = L[q]; if (W.off[i]) continue; const d = dist(W, i, x, y - s, z, N3); if (d < m) { m = d; k = i; } } if (k < 0) return null; if (m < .004) { dist(W, k, x, y - s, z, N3); GR.y = y - s; GR.nx = N3[0]; GR.ny = N3[1]; GR.nz = N3[2]; GR.piece = k; return GR; } s += m; }
  return null;
}
// Куля r летить уздовж напряму: скільки пройде до першої деталі (камера, боти)
export function sweep(W, ox, oy, oz, dx, dy, dz, len, r) {
  let s = 0; for (let it = 0; it < 32 && s < len; it++) { const x = ox + dx * s, y = oy + dy * s, z = oz + dz * s, L = cellAt(W, x, z); let m = PAD; for (let q = 0; q < L.length; q++) { const i = L[q]; if (W.off[i] || far(W, i, x, y, z, PAD)) continue; const d = dist(W, i, x, y, z, N3) - r; if (d < m) m = d; } if (m < .01) return s; s += m; } return Math.min(s, len);
}
// Чи буде куля r у точці зачеплена небезпечною рухомою деталлю в мить t (для ботів)
export function danger(W, x, y, z, r, t) {
  const L = cellAt(W, x, z); for (let q = 0; q < L.length; q++) { const p = W.pieces[L[q]]; if (!p.mv || !p.hit && !p.kick || W.off[p.n]) continue; poseOf(p, t, T7, p.st >= 0 ? W.st[p.st] : null); const a = x - T7[0], b = y - T7[1], c = z - T7[2], R = p.br + r; if (a * a + b * b + c * c > R * R) continue; Q[0] = -T7[3]; Q[1] = -T7[4]; Q[2] = -T7[5]; Q[3] = T7[6]; qRot(V, Q, a, b, c); if (sd(p, V[0], V[1], V[2], G3) < r) return true; } return false;
}
// Метри вздовж осі траси; hint — попередній відрізок (щоб не стрибало на сусідні петлі)
export function progress(W, x, z, hint = -1) {
  const a = W.path; let b = 1e18, s = 0, lo = 0, hi = a.length - 1; if (hint >= 0) { while (lo < hi - 1 && W.cum[lo + 1] < hint - 14) lo++; let k = lo; while (k < hi && W.cum[k] < hint + 14) k++; hi = k; }
  for (let i = lo; i < hi; i++) { const p = a[i], q = a[i + 1], dx = q[0] - p[0], dz = q[2] - p[2], l = dx * dx + dz * dz || 1, k = clamp(((x - p[0]) * dx + (z - p[2]) * dz) / l, 0, 1), d = (x - p[0] - dx * k) ** 2 + (z - p[2] - dz * k) ** 2; if (d < b) { b = d; s = W.cum[i] + Math.sqrt(l) * k; } } return s;
}
export function along(W, s, o) { const c = W.cum; let i = 0; while (i < c.length - 2 && s > c[i + 1]) i++; const p = W.path[i], q = W.path[i + 1], k = clamp((s - c[i]) / (c[i + 1] - c[i] || 1), 0, 1); o.x = mix(p[0], q[0], k); o.y = mix(p[1], q[1], k); o.z = mix(p[2], q[2], k); o.w = mix(p[3], q[3], k); const l = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1; o.dx = (q[0] - p[0]) / l; o.dz = (q[2] - p[2]) / l; return o; }
