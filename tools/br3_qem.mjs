// br3_qem.mjs — спрощення сітки за квадриками (Garland–Heckbert) зі збереженням швів UV, меж і матеріалів.
// Виклик: node tools/br3_qem.mjs вхід.bin вихід.bin ціль_трикутників [вага_швів] [1 — нові вершини лише з числа старих: рівні деталізації ділять один список вершин]
// Файл: Int32 nv, nt, 0, 0 | Float64 P[nv*3] | Float64 UV[nt*3*2] | Int32 F[nt*3] | Int32 частина[nt] | Float32 важливість[nv]. Вихід такий самий.
import { readFileSync, writeFileSync } from 'node:fs'
const [, , IN, OUT, T_, WS, ENDS] = process.argv, target = +T_, wSeam = WS ? +WS : 6
const b = readFileSync(IN), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), H = new Int32Array(ab, 0, 4), nv = H[0], nt = H[1]
let o = 16; const P = new Float64Array(ab.slice(o, o += nv * 24)), U = new Float64Array(ab.slice(o, o += nt * 48)), F = new Int32Array(ab.slice(o, o += nt * 12)), M = new Int32Array(ab.slice(o, o += nt * 4)), W = new Float32Array(ab.slice(o, o += nv * 4))
const alive = new Uint8Array(nt).fill(1), dead = new Uint8Array(nv), Q = new Float64Array(nv * 10), ver = new Int32Array(nv), tri = Array.from({ length: nv }, () => [])
for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) tri[F[t * 3 + k]].push(t)
const nor = (a, b, c, r) => { const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az; r[0] = uy * vz - uz * vy; r[1] = uz * vx - ux * vz; r[2] = ux * vy - uy * vx; const l = Math.hypot(r[0], r[1], r[2]); if (l > 0) { r[0] /= l; r[1] /= l; r[2] /= l } return l / 2 }
const addQ = (v, x, y, z, d, w) => { const i = v * 10; Q[i] += w * x * x; Q[i + 1] += w * x * y; Q[i + 2] += w * x * z; Q[i + 3] += w * x * d; Q[i + 4] += w * y * y; Q[i + 5] += w * y * z; Q[i + 6] += w * y * d; Q[i + 7] += w * z * z; Q[i + 8] += w * z * d; Q[i + 9] += w * d * d }
const n = [0, 0, 0], corner = (t, v) => F[t * 3] === v ? 0 : F[t * 3 + 1] === v ? 1 : 2, uvAt = (t, v) => t * 6 + corner(t, v) * 2, same = (i, j) => Math.abs(U[i] - U[j]) < 1e-7 && Math.abs(U[i + 1] - U[j + 1]) < 1e-7
for (let t = 0; t < nt; t++) { const a = F[t * 3], b2 = F[t * 3 + 1], c = F[t * 3 + 2], s = nor(a, b2, c, n), d = -(n[0] * P[a * 3] + n[1] * P[a * 3 + 1] + n[2] * P[a * 3 + 2]); for (const v of [a, b2, c]) addQ(v, n[0], n[1], n[2], d, s) }
// трикутники з ребром a–b
const shared = (a, b2) => tri[a].filter(t => alive[t] && (F[t * 3] === b2 || F[t * 3 + 1] === b2 || F[t * 3 + 2] === b2))
// тип ребра: 0 звичайне, 1 шов або межа, 2 зламане (не чіпати)
const kind = (a, b2) => { const s = shared(a, b2); if (s.length === 1) return 1; if (s.length !== 2) return 2; return M[s[0]] === M[s[1]] && same(uvAt(s[0], a), uvAt(s[1], a)) && same(uvAt(s[0], b2), uvAt(s[1], b2)) ? 0 : 1 }
const nb = v => { const s = new Set(); for (const t of tri[v]) if (alive[t]) for (let k = 0; k < 3; k++) if (F[t * 3 + k] !== v) s.add(F[t * 3 + k]); return s }
const seamN = new Int32Array(nv)
{ const seen = new Set(); for (let v = 0; v < nv; v++) for (const w of nb(v)) if (w > v) { const k = kind(v, w); if (k) { seamN[v]++; seamN[w]++; if (k === 2) { seamN[v] += 9; seamN[w] += 9 }
  for (const t of shared(v, w)) { nor(F[t * 3], F[t * 3 + 1], F[t * 3 + 2], n); let ex = P[w * 3] - P[v * 3], ey = P[w * 3 + 1] - P[v * 3 + 1], ez = P[w * 3 + 2] - P[v * 3 + 2]; const l = Math.hypot(ex, ey, ez) || 1e-9; ex /= l; ey /= l; ez /= l; const x = ey * n[2] - ez * n[1], y = ez * n[0] - ex * n[2], z = ex * n[1] - ey * n[0], d = -(x * P[v * 3] + y * P[v * 3 + 1] + z * P[v * 3 + 2]); addQ(v, x, y, z, d, l * l * wSeam); addQ(w, x, y, z, d, l * l * wSeam) } } } }
const err = (i, j, x, y, z) => { let s = 0; const q = k => Q[i * 10 + k] + Q[j * 10 + k]; s = q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9); return Math.max(0, s) }
// найкраще місце на ребрі: t (0 — a, 1 — b) і точка
const place = (a, b2) => {
  const k = kind(a, b2); if (k === 2) return null; const sa = seamN[a], sb = seamN[b2]; let fix = -1
  if (k === 0) { if (sa && sb) return null; if (sa) fix = 0; else if (sb) fix = 1 } else { if (sa !== 2 && sb !== 2) return null; if (sa !== 2) fix = 0; else if (sb !== 2) fix = 1 }
  const A = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], B = [P[b2 * 3], P[b2 * 3 + 1], P[b2 * 3 + 2]], len = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]), w = Math.max(W[a], W[b2]); let best = null
  const tryP = (x, y, z, t) => { const e = (err(a, b2, x, y, z) + 1e-9 * len) * w; if (!best || e < best.e) best = { e, x, y, z, t } }
  if (fix !== 1) tryP(...A, 0); if (fix !== 0) tryP(...B, 1)
  if (fix < 0 && !+ENDS) { tryP((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2, .5)
    const q = i => Q[a * 10 + i] + Q[b2 * 10 + i], m = [q(0), q(1), q(2), q(1), q(4), q(5), q(2), q(5), q(7)], r = [-q(3), -q(6), -q(8)], det = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]), tr = m[0] + m[4] + m[8]
    if (Math.abs(det) > 1e-4 * tr * tr * tr / 27) { const x = (r[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (r[1] * m[8] - m[5] * r[2]) + m[2] * (r[1] * m[7] - m[4] * r[2])) / det, y = (m[0] * (r[1] * m[8] - m[5] * r[2]) - r[0] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * r[2] - r[1] * m[6])) / det, z = (m[0] * (m[4] * r[2] - r[1] * m[7]) - m[1] * (m[3] * r[2] - r[1] * m[6]) + r[0] * (m[3] * m[7] - m[4] * m[6])) / det
      const t = ((x - A[0]) * (B[0] - A[0]) + (y - A[1]) * (B[1] - A[1]) + (z - A[2]) * (B[2] - A[2])) / (len * len || 1), dx = x - A[0] - t * (B[0] - A[0]), dy = y - A[1] - t * (B[1] - A[1]), dz = z - A[2] - t * (B[2] - A[2]); if (t > -.3 && t < 1.3 && Math.hypot(dx, dy, dz) < len) tryP(x, y, z, Math.min(1, Math.max(0, t))) } }
  return best
}
// купа
const hp = []; const push = e => { let i = hp.length; hp.push(e); while (i) { const p = (i - 1) >> 1; if (hp[p].e <= e.e) break; hp[i] = hp[p]; i = p } hp[i] = e }
const pop = () => { const r = hp[0], e = hp.pop(); if (hp.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= hp.length) break; if (c + 1 < hp.length && hp[c + 1].e < hp[c].e) c++; if (hp[c].e >= e.e) break; hp[i] = hp[c]; i = c } hp[i] = e } return r }
const queue = (a, b2) => { const r = place(a, b2); if (r) push({ ...r, a, b: b2, va: ver[a], vb: ver[b2] }) }
for (let v = 0; v < nv; v++) for (const w of nb(v)) if (w > v) queue(v, w)
let left = nt; const m1 = [0, 0, 0]
const ok = (v, other, x, y, z, uv) => { for (const t of tri[v]) { if (!alive[t]) continue; const i = t * 3, p = [F[i], F[i + 1], F[i + 2]]; if (p.includes(other)) continue; const a0 = nor(...p, n), sx = P[v * 3], sy = P[v * 3 + 1], sz = P[v * 3 + 2]; P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z; const a1 = nor(...p, m1); P[v * 3] = sx; P[v * 3 + 1] = sy; P[v * 3 + 2] = sz
  if (a1 < 1e-10 || (a0 > 1e-10 && n[0] * m1[0] + n[1] * m1[1] + n[2] * m1[2] < .25)) return false
  let mx = 0; for (let k = 0; k < 3; k++) { const q = p[k], r = p[(k + 1) % 3], g = (c, d) => c === v ? [x, y, z][d] : P[c * 3 + d]; mx = Math.max(mx, Math.hypot(g(q, 0) - g(r, 0), g(q, 1) - g(r, 1), g(q, 2) - g(r, 2))) } if (a1 < mx * mx * .012) return false       // голки
  if (uv) { const j = t * 6, s = (U[j + 2] - U[j]) * (U[j + 5] - U[j + 1]) - (U[j + 4] - U[j]) * (U[j + 3] - U[j + 1]); if (Math.abs(s) > 1e-12) { const c = corner(t, v), u = [U[j], U[j + 1], U[j + 2], U[j + 3], U[j + 4], U[j + 5]], nu = uv(t); u[c * 2] = nu[0]; u[c * 2 + 1] = nu[1]; const s2 = (u[2] - u[0]) * (u[5] - u[1]) - (u[4] - u[0]) * (u[3] - u[1]); if (s2 * s <= 0 || Math.abs(s2) < Math.abs(s) * .02) return false } } }
  return true }
while (left > target && hp.length) {
  const e = pop(), { a, b: b2 } = e; if (dead[a] || dead[b2] || ver[a] !== e.va || ver[b2] !== e.vb) continue
  const sh = shared(a, b2); if (!sh.length || sh.length > 2) continue
  const na = nb(a), nbb = nb(b2); let com = 0; for (const v of na) if (nbb.has(v)) com++; if (com !== sh.length) continue                            // топологія
  // пари куточків UV по обидва боки ребра
  const pairs = sh.map(t => [uvAt(t, a), uvAt(t, b2)]), mixed = i => [U[pairs[i][0]] * (1 - e.t) + U[pairs[i][1]] * e.t, U[pairs[i][0] + 1] * (1 - e.t) + U[pairs[i][1] + 1] * e.t], mx = pairs.map((_, i) => mixed(i))
  const pick = v => t => { const c = uvAt(t, v), k = v === a ? 0 : 1; for (let i = 0; i < pairs.length; i++) if (same(c, pairs[i][k]) && M[t] === M[sh[i]]) return mx[i]; return [U[c], U[c + 1]] }
  if (!ok(a, b2, e.x, e.y, e.z, pick(a)) || !ok(b2, a, e.x, e.y, e.z, pick(b2))) continue
  const nu = []; for (const v of [a, b2]) for (const t of tri[v]) if (alive[t] && !sh.includes(t)) nu.push([uvAt(t, v), pick(v)(t)])
  for (const [i, u] of nu) { U[i] = u[0]; U[i + 1] = u[1] }
  for (const t of sh) { alive[t] = 0; left-- }
  for (const t of tri[b2]) if (alive[t]) { F[t * 3 + corner(t, b2)] = a; tri[a].push(t) }
  tri[a] = tri[a].filter(t => alive[t]); tri[b2] = []; dead[b2] = 1; P[a * 3] = e.x; P[a * 3 + 1] = e.y; P[a * 3 + 2] = e.z; for (let i = 0; i < 10; i++) Q[a * 10 + i] += Q[b2 * 10 + i]; W[a] = Math.max(W[a], W[b2]); ver[a]++
  const ns = nb(a); let c = 0; for (const v of ns) if (kind(a, v)) c++; seamN[a] = c === 0 ? 0 : c; for (const v of ns) queue(a, v)
}
const map = new Int32Array(nv).fill(-1); let k = 0; const nF = [], nU = [], nM = []
for (let t = 0; t < nt; t++) if (alive[t]) { for (let i = 0; i < 3; i++) { const v = F[t * 3 + i]; if (map[v] < 0) map[v] = k++; nF.push(map[v]); nU.push(U[t * 6 + i * 2], U[t * 6 + i * 2 + 1]) } nM.push(M[t]) }
const nP = new Float64Array(k * 3), nW = new Float32Array(k); for (let v = 0; v < nv; v++) if (map[v] >= 0) { nP.set(P.subarray(v * 3, v * 3 + 3), map[v] * 3); nW[map[v]] = W[v] }
writeFileSync(OUT, Buffer.concat([Int32Array.of(k, nM.length, 0, 0), nP, Float64Array.from(nU), Int32Array.from(nF), Int32Array.from(nM), nW].map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength)))); console.log(`qem ${nt} -> ${nM.length} трикутників, ${k} вершин`)
