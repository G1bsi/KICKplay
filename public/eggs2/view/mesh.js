// Egg Guys 2 — сітки деталей за тими самими розмірами, що й фізика. Усе в місцевих координатах.
const TAU = Math.PI * 2;
function grid(P, N, nu, nv, out) { const b = out.v.length / 6; for (let i = 0; i < P.length; i++) out.v.push(...P[i], ...N[i]); for (let i = 0; i < nv - 1; i++) for (let j = 0; j < nu - 1; j++) { const a = b + i * nu + j, c = a + nu; out.t.push(a, c, a + 1, a + 1, c, c + 1); } }
// тіло обертання навколо Y: профіль [r, y, nr, ny] знизу вгору
function lathe(pr, seg, out) { const P = [], N = []; for (const [r, y, a, b] of pr) for (let j = 0; j <= seg; j++) { const t = -j / seg * TAU, c = Math.cos(t), s = Math.sin(t); P.push([r * c, y, r * s]); N.push([a * c, b, a * s]); } grid(P, N, seg + 1, pr.length, out); }
const arcp = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n, c = Math.cos(a), s = Math.sin(a); return [cx + r * c, cy + r * s, c, s]; });
export function pieceMesh(p) {
  const o = { v: [], t: [] }, Hf = Math.PI / 2;
  if (p.k === 'box') {
    const [x, y, z] = p.s, e = p.e, k = e > .15 ? 4 : 3, th = [], ph = []; for (let q = 0; q < 4; q++) for (let i = 0; i <= k; i++) th.push([q * Hf + Hf * i / k, q === 0 || q === 3 ? 1 : -1, q < 2 ? 1 : -1]); for (const s of [-1, 1]) for (let i = 0; i <= k; i++) ph.push([s < 0 ? -Hf + Hf * i / k : Hf * i / k, s]);
    const P = [], N = []; for (const [f, sy] of ph) for (let j = 0; j <= th.length; j++) { const [a, sx, sz] = th[j % th.length], c = Math.cos(f), n = [c * Math.cos(a), Math.sin(f), c * Math.sin(a)]; N.push(n); P.push([sx * (x - e) + n[0] * e, sy * (y - e) + n[1] * e, sz * (z - e) + n[2] * e]); }
    grid(P, N, th.length + 1, ph.length, o); const T = th.length + 1, last = (ph.length - 1) * T, g = k + 1; for (const [b, up] of [[0, 0], [last, 1]]) { const a = b, c = b + g, d = b + 2 * g, f = b + 3 * g; up ? o.t.push(a, d, c, a, f, d) : o.t.push(a, c, d, a, d, f); }
    fix(o);
  } else if (p.k === 'cyl' || p.k === 'hex') {
    const { R, h, e } = p, pr = [[0, -h, 0, -1], ...arcp(R - e, -h + e, e, -Hf, 0, 4), ...arcp(R - e, h - e, e, 0, Hf, 4), [0, h, 0, 1]]; if (p.k === 'cyl') lathe(pr, Math.min(72, 20 + R * 8 | 0), o); else { const A = []; for (let q = 0; q < 6; q++) A.push([q, 0], [q, 1]); const P = [], N = []; for (const [r, y, a, b] of pr) for (let j = 0; j <= 12; j++) { const [q, s] = A[j % 12], t = (q + s) / 6 * TAU - Hf, m = (q + .5) / 6 * TAU - Hf; P.push([r * Math.cos(t), y, r * Math.sin(t)]); N.push([a * Math.cos(m), b, a * Math.sin(m)]); } grid(P, N, 13, pr.length, o); } fix(o);
  } else if (p.k === 'cap') { lathe([...arcp(0, -p.h, p.R, -Hf, 0, 8), ...arcp(0, p.h, p.R, 0, Hf, 8)], p.R > .5 ? 44 : 24, o); fix(o); }
  else if (p.k === 'sph') { lathe(arcp(0, 0, p.R, -Hf, Hf, 18), 32, o); fix(o); }
  else if (p.k === 'tor') { lathe(arcp(p.R, 0, p.q, -Math.PI, Math.PI, 12), 40, o); fix(o); }
  else if (p.k === 'arc') {
    const { R0, R1, h, e, a } = p, m = (R0 + R1) / 2, w = (R1 - R0) / 2, pr = [...arcp(w - e, h - e, e, 0, Hf, 3), ...arcp(-w + e, h - e, e, Hf, Math.PI, 3), ...arcp(-w + e, -h + e, e, Math.PI, 3 * Hf, 3), ...arcp(w - e, -h + e, e, 3 * Hf, TAU, 3)]; pr.push(pr[0]); const S = Math.max(6, Math.ceil(a * R1 / .5)), P = [], N = [];
    for (let i = 0; i <= S; i++) { const t = -a + 2 * a * i / S, s = Math.sin(t), c = -Math.cos(t); for (const [r, y, u, v] of pr) { P.push([(m + r) * s, y, (m + r) * c]); N.push([u * s, v, u * c]); } } grid(P, N, pr.length, S + 1, o);
    if (a < Math.PI - .001) for (const q of [-1, 1]) { const s = Math.sin(q * a), c = -Math.cos(a), b = o.v.length / 6, n = [q * Math.cos(a), 0, Math.sin(a)]; for (const [r, y] of pr) o.v.push((m + r) * s, y, (m + r) * c, ...n); for (let i = 1; i < pr.length - 1; i++) o.t.push(b, b + i, b + i + 1); } fix(o);
  }
  return o;
}
// Обхід трикутників — за нормалями; порожні трикутники викидаємо
function fix(o) { const v = o.v, t = []; for (let i = 0; i < o.t.length; i += 3) { const a = o.t[i] * 6, b = o.t[i + 1] * 6, c = o.t[i + 2] * 6, ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2], nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; if (nx * nx + ny * ny + nz * nz < 1e-14) continue; const d = nx * (v[a + 3] + v[b + 3] + v[c + 3]) + ny * (v[a + 4] + v[b + 4] + v[c + 4]) + nz * (v[a + 5] + v[b + 5] + v[c + 5]); d < 0 ? t.push(o.t[i], o.t[i + 2], o.t[i + 1]) : t.push(o.t[i], o.t[i + 1], o.t[i + 2]); } o.t = t; }
