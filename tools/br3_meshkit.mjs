/* tools/br3_meshkit.mjs — збирання й запис сіток br3 (формат BR3G, SPEC 11.4). Осі гри: +Z уперед, +Y угору, +X ліворуч.
   class Geo — списки вершин із вагами й мітками; примітиви (брусок із фаскою, труба, купол) для підставних моделей; lod() — спрощення з br3_simplify.mjs; writeG() — запис файла. */
import fs from 'fs'; import { simplify, compact, cacheOrder } from './br3_simplify.mjs';
const { sin, cos, PI, hypot, min, max, round } = Math;
export class Geo {
  constructor() { this.P = []; this.N = []; this.U = []; this.B = []; this.W = []; this.M = []; this.I = []; this.s = { bone: 0, bone2: 0, w: 1, mask: 0, ao: 255, mat: 0 }; }
  get n() { return this.P.length / 3; }
  set(o) { Object.assign(this.s, o); return this; }
  v(x, y, z, nx, ny, nz, u = 0, v = 0, o = null) { const s = o ? { ...this.s, ...o } : this.s; this.P.push(x, y, z); this.N.push(nx, ny, nz); this.U.push(u, v); this.B.push(s.bone, s.bone2); this.W.push(s.w); this.M.push(s.mask, s.ao, s.mat); return this.n - 1; }
  t(a, b, c) { this.I.push(a, b, c); return this; }
  /* брусок: центр, пів розміри, фаска, поворот R (9 чисел, стовпці — осі) */
  box(cx, cy, cz, hx, hy, hz, bev = 0, R = null, taper = 1) {
    const b = min(bev, hx * .98, hy * .98, hz * .98), rot = (x, y, z) => R ? [R[0] * x + R[3] * y + R[6] * z, R[1] * x + R[4] * y + R[7] * z, R[2] * x + R[5] * y + R[8] * z] : [x, y, z], add = (x, y, z, n) => { const k = 1 + (taper - 1) * (.5 - .5 * y / hy), p = rot(x * k, y, z * k), m = rot(...n); return this.v(cx + p[0], cy + p[1], cz + p[2], m[0], m[1], m[2], x / 2 + .5, y / 2 + .5); };
    const H = [hx, hy, hz], ax = [[0, 1, 2], [1, 2, 0], [2, 0, 1]], F = {};
    for (const [i, j, k] of ax) for (const s of [-1, 1]) { const n = [0, 0, 0]; n[i] = s; const q = []; for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [0, 0, 0]; p[i] = s * H[i]; p[j] = a * (H[j] - b); p[k] = c * (H[k] - b); q.push(add(...p, n)); F[[i, s, j, a, k, c].join()] = q[q.length - 1]; } if (s > 0) this.t(q[0], q[1], q[2]).t(q[0], q[2], q[3]); else this.t(q[0], q[2], q[1]).t(q[0], q[3], q[2]); }
    if (b <= 0) return this; const S = Math.SQRT1_2;
    // фаски ребер і кутів: окремі грані з м'якими нормалями
    for (const [i, j, k] of ax) for (const si of [-1, 1]) for (const sj of [-1, 1]) { const n = [0, 0, 0]; n[i] = si * S; n[j] = sj * S; const mk = (o, c) => { const p = [0, 0, 0]; p[i] = si * (H[i] - (o ? b : 0)); p[j] = sj * (H[j] - (o ? 0 : b)); p[k] = c * (H[k] - b); return add(...p, n); }; const a = mk(0, -1), c = mk(1, -1), d = mk(1, 1), e = mk(0, 1); if (si * sj > 0) this.t(a, c, d).t(a, d, e); else this.t(a, d, c).t(a, e, d); }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const q = 1 / Math.sqrt(3), n = [sx * q, sy * q, sz * q], a = add(sx * hx, sy * (hy - b), sz * (hz - b), n), c = add(sx * (hx - b), sy * hy, sz * (hz - b), n), d = add(sx * (hx - b), sy * (hy - b), sz * hz, n); if (sx * sy * sz > 0) this.t(a, c, d); else this.t(a, d, c); }
    return this;
  }
  /* труба вздовж осі a→b, радіуси r0, r1, n граней, кришки */
  tube(a, b, r0, r1, n = 8, cap = 3) { let x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]; const L = hypot(x, y, z); x /= L; y /= L; z /= L; let ux = Math.abs(y) > .9 ? 1 : 0, uy = ux ? 0 : 1, uz = 0; const d = ux * x + uy * y; ux -= d * x; uy -= d * y; uz -= d * z; const l = hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l; const vx = y * uz - z * uy, vy = z * ux - x * uz, vz = x * uy - y * ux, s0 = this.n;
    for (let i = 0; i <= n; i++) { const t = i / n * 2 * PI, c = cos(t), s = sin(t), nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s; this.v(a[0] + nx * r0, a[1] + ny * r0, a[2] + nz * r0, nx, ny, nz, i / n, 0); this.v(b[0] + nx * r1, b[1] + ny * r1, b[2] + nz * r1, nx, ny, nz, i / n, 1); }
    for (let i = 0; i < n; i++) { const p = s0 + i * 2; this.t(p, p + 2, p + 3).t(p, p + 3, p + 1); }
    for (const e of [0, 1]) if (cap & (1 << e)) { const c = e ? b : a, r = e ? r1 : r0, q = e ? 1 : -1, m = this.v(c[0], c[1], c[2], x * q, y * q, z * q), k0 = this.n; for (let i = 0; i < n; i++) { const t = i / n * 2 * PI; this.v(c[0] + (ux * cos(t) + vx * sin(t)) * r, c[1] + (uy * cos(t) + vy * sin(t)) * r, c[2] + (uz * cos(t) + vz * sin(t)) * r, x * q, y * q, z * q); } for (let i = 0; i < n; i++) e ? this.t(m, k0 + i, k0 + (i + 1) % n) : this.t(m, k0 + (i + 1) % n, k0 + i); }
    return this; }
  /* купол (шолом): центр, радіуси; y від cut (−1…1) угору; f(θ, φ) — множник радіуса */
  dome(cx, cy, cz, rx, ry, rz, nu = 20, nv = 8, cut = -.15, f = null) { const s0 = this.n, a0 = Math.asin(max(-1, cut)); for (let j = 0; j <= nv; j++) { const t = PI / 2 - (PI / 2 - a0) * j / nv; for (let i = 0; i <= nu; i++) { const p = i / nu * 2 * PI, k = f ? f(p, j / nv) : 1, x = cos(t) * sin(p), y = sin(t), z = cos(t) * cos(p), l = hypot(x / rx, y / ry, z / rz); this.v(cx + x * rx * k, cy + y * ry * (typeof k === 'number' ? 1 : 1), cz + z * rz * k, x / rx / l, y / ry / l, z / rz / l, i / nu, j / nv); } }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = s0 + j * (nu + 1) + i, b = a + nu + 1; this.t(a, b, b + 1).t(a, b + 1, a + 1); } return this; }
  add(g, f = null) { const o = this.n; for (let i = 0; i < g.n; i++) { this.P.push(g.P[i * 3], g.P[i * 3 + 1], g.P[i * 3 + 2]); this.N.push(g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2]); this.U.push(g.U[i * 2], g.U[i * 2 + 1]); this.B.push(g.B[i * 2], g.B[i * 2 + 1]); this.W.push(g.W[i]); this.M.push(g.M[i * 3], g.M[i * 3 + 1], g.M[i * 3 + 2]); } for (const i of g.I) this.I.push(i + o); return this; }
  /* нова сітка зі спрощеними трикутниками */
  lod(target, opt = {}) { const I = target >= this.I.length / 3 ? Uint32Array.from(this.I) : simplify(Float64Array.from(this.P), this.I, target, { N: Float64Array.from(this.N), wn: .3, ...opt }); return this.pick(I); }
  pick(I) { const c = compact(cacheOrder(I, this.n), this.n), g = new Geo(); for (const v of c.order) { g.P.push(this.P[v * 3], this.P[v * 3 + 1], this.P[v * 3 + 2]); g.N.push(this.N[v * 3], this.N[v * 3 + 1], this.N[v * 3 + 2]); g.U.push(this.U[v * 2], this.U[v * 2 + 1]); g.B.push(this.B[v * 2], this.B[v * 2 + 1]); g.W.push(this.W[v]); g.M.push(this.M[v * 3], this.M[v * 3 + 1], this.M[v * 3 + 2]); } g.I = Array.from(c.idx); return g; }
  /* гладкі нормалі з геометрії (спільні точки зливаються); hard — косинус кута, крутіше якого ребро лишається гострим: тоді треба розщеплені вершини */
  smooth() { const n = this.n, k = new Map(), r = new Uint32Array(n), A = new Float64Array(n * 3), P = this.P; for (let i = 0; i < n; i++) { const q = round(P[i * 3] * 1e5) + ',' + round(P[i * 3 + 1] * 1e5) + ',' + round(P[i * 3 + 2] * 1e5); if (!k.has(q)) k.set(q, i); r[i] = k.get(q); } for (let t = 0; t < this.I.length; t += 3) { const [a, b, c] = [this.I[t], this.I[t + 1], this.I[t + 2]], ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; for (const v of [a, b, c]) { A[r[v] * 3] += nx; A[r[v] * 3 + 1] += ny; A[r[v] * 3 + 2] += nz; } } for (let i = 0; i < n; i++) { const j = r[i] * 3, l = hypot(A[j], A[j + 1], A[j + 2]) || 1; this.N[i * 3] = A[j] / l; this.N[i * 3 + 1] = A[j + 1] / l; this.N[i * 3 + 2] = A[j + 2] / l; } return this; }
}
/* запис BR3G. meshes: { ім'я: Geo }, extra — решта JSON (bones, joints…). Вершина 24 Б: i16 xyz, 0 · i8 n, 0 · u16 uv · u8 кістка×2 · вага, маска, тінь, матеріал · u16 0 */
/* трикутники — так, щоб сусідні йшли підряд (кеш вершин відеокарти), вершини — у порядку першої появи: і малюється швидше, і стискається краще */
export function tidy(g) {
  const T = g.I.length / 3, n = g.n, cnt = new Uint32Array(n + 1), I = g.I; for (let i = 0; i < T * 3; i++) cnt[I[i] + 1]++; for (let i = 0; i < n; i++) cnt[i + 1] += cnt[i]; const adj = new Uint32Array(T * 3), at = cnt.slice(); for (let i = 0; i < T * 3; i++) adj[at[I[i]]++] = i / 3 | 0;
  const live = new Uint16Array(n), done = new Uint8Array(T), stamp = new Int32Array(n).fill(-99), map = new Int32Array(n).fill(-1), order = [], out = []; for (let i = 0; i < T * 3; i++) live[I[i]]++; let clock = 0, scan = 0; const C = 20, recent = [];
  while (out.length < T * 3) { let best = -1, bs = -1; for (let r = recent.length - 1; r >= max(0, recent.length - C); r--) { const v = recent[r]; if (!live[v]) continue; for (let a = cnt[v]; a < cnt[v + 1]; a++) { const t = adj[a]; if (done[t]) continue; let s = 0; for (let k = 0; k < 3; k++) { const w = I[t * 3 + k], age = clock - stamp[w]; if (age <= C) s += 2 - age / C; s += .9 / Math.sqrt(live[w]); } if (s > bs) { bs = s; best = t; } } }
    if (best < 0) { while (done[scan]) scan++; best = scan; } done[best] = 1; let s = 0; if (bs >= 0) { let a = 9e9; for (let k = 0; k < 3; k++) { const m = map[I[best * 3 + k]]; if (m >= 0 && m < a) a = m; } }
    for (let k = 0; k < 3; k++) { const v = I[best * 3 + k]; live[v]--; if (map[v] < 0) { map[v] = order.length; order.push(v); } out.push(map[v]); if (clock - stamp[v] > C) { recent.push(v); clock++; } stamp[v] = clock; } }
  return { order, I: out }; }
/* меші → BR3G, запис z = 1 (див. render/gfile.js) */
export function writeG(file, meshes, extra = {}) {
  let ext = 0; for (const g of Object.values(meshes)) for (const p of g.P) ext = max(ext, Math.abs(p)); const scale = max(ext / 32000, extra.grid || 0), J = { ...extra, grid: undefined, scale, z: 1, meshes: {} }, parts = [], cl = (v, a, c) => v < a ? a : v > c ? c : v; let o = 0;
  for (const [name, g] of Object.entries(meshes)) { const { order, I } = tidy(g), n = order.length, t = I.length, b = Buffer.alloc(n * 21 + t * 2); let p = 0;
    const wide = f => { let was = 0; order.forEach((v, i) => { const x = f(v) & 65535, d = (x - was) << 16 >> 16, z = (d << 1 ^ d >> 31) & 65535; was = x; b[p + i] = z & 255; b[p + n + i] = z >> 8; }); p += n * 2; }, thin = f => { let was = 0; order.forEach((v, i) => { const x = f(v) & 255; b[p + i] = x - was & 255; was = x; }); p += n; };
    for (let c = 0; c < 3; c++) wide(v => round(g.P[v * 3 + c] / scale)); for (let c = 0; c < 2; c++) wide(v => g.M[v * 3 + 2] > 11 ? cl(round(g.U[v * 2 + c] * 65535), 0, 65535) : cl(round(g.U[v * 2 + c] * 4096) * 16, 0, 65535)); for (let c = 0; c < 3; c++) thin(v => cl(round(g.N[v * 3 + c] * 63.5) * 2, -126, 126));
    thin(v => g.B[v * 2]); thin(v => g.B[v * 2 + 1]); thin(v => cl(round(g.W[v] * 255), 0, 255)); thin(v => g.M[v * 3]); thin(v => extra.grid ? min(255, round(g.M[v * 3 + 1] / 6) * 6) : g.M[v * 3 + 1]); thin(v => g.M[v * 3 + 2]); thin(v => g.X ? g.X[v] : 0); thin(() => 0);
    let top = 0; I.forEach((v, i) => { let z = 0; if (v === top) top++; else z = top - v; if (z > 65535) throw Error(name + ': індекс задалекий'); b[p + i] = z & 255; b[p + t + i] = z >> 8; }); J.meshes[name] = { v: n, i: t, o, ...(g.meta || {}) }; parts.push(b); o += b.length; }
  const js = Buffer.from(JSON.stringify(J)), h = Buffer.alloc(8); h.write('BR3G', 0, 'latin1'); h.writeUInt32LE(js.length, 4); const all = Buffer.concat([h, js, ...parts]); fs.writeFileSync(file, all); return all;
}
