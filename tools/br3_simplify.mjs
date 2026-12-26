/* tools/br3_simplify.mjs — спрощення сіток для рівнів деталізації br3 (бійці, руки, зброя). Чистий JS, без залежностей.
   simplify(P, I, target, { N, U, lock, wn, wu, maxErr }) → Uint32Array — новий список трикутників над ТИМИ САМИМИ вершинами (потім compact()).
   Схлопування ребер за квадриками; шви розгортки й краї рухаються лише вздовж себе; лишається одна зі старих вершин, тож ваги, UV і нормалі не розмиваються. */
const key = (x, y, z) => x + ',' + y + ',' + z;
export function weldMap(P, eps = 1e-5) { const n = P.length / 3, m = new Map(), r = new Uint32Array(n), q = 1 / eps; for (let i = 0; i < n; i++) { const k = key(Math.round(P[i * 3] * q), Math.round(P[i * 3 + 1] * q), Math.round(P[i * 3 + 2] * q)), a = m.get(k); if (a === undefined) { m.set(k, i); r[i] = i; } else r[i] = a; } return r; }
export function simplify(P, I, target, { N = null, U = null, wn = 0, wu = 0, lock = null, maxErr = Infinity, flip = .2 } = {}) {
  const n = P.length / 3, rep = weldMap(P); let idx = Uint32Array.from(I);
  // кільце копій однієї точки
  const next = new Uint32Array(n), lastOf = new Map(); for (let i = 0; i < n; i++) next[i] = i; for (let i = 0; i < n; i++) if (rep[i] !== i) { next[i] = next[rep[i]]; next[rep[i]] = i; }
  // квадрики: 10 чисел на точку
  const Qd = new Float64Array(n * 11); const addQ = (v, a, b, c, d, w) => { const q = v * 11; Qd[q] += w * a * a; Qd[q + 1] += w * a * b; Qd[q + 2] += w * a * c; Qd[q + 3] += w * a * d; Qd[q + 4] += w * b * b; Qd[q + 5] += w * b * c; Qd[q + 6] += w * b * d; Qd[q + 7] += w * c * c; Qd[q + 8] += w * c * d; Qd[q + 9] += w * d * d; Qd[q + 10] += w; };
  const fn = (a, b, c, o) => { const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2]; o[0] = uy * vz - uz * vy; o[1] = uz * vx - ux * vz; o[2] = ux * vy - uy * vx; const l = Math.hypot(o[0], o[1], o[2]); if (l > 0) { o[0] /= l; o[1] /= l; o[2] /= l; } return l; };
  const o = [0, 0, 0]; for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2], l = fn(a, b, c, o); if (l <= 0) continue; const d = -(o[0] * P[a * 3] + o[1] * P[a * 3 + 1] + o[2] * P[a * 3 + 2]); for (const v of [a, b, c]) addQ(rep[v], o[0], o[1], o[2], d, l * .5); }
  // роди вершин: 0 звичайна, 1 край, 2 шов, 3 замкнена
  const kind = new Uint8Array(n), loop = new Int32Array(n).fill(-1), loopb = new Int32Array(n).fill(-1);
  const classify = () => {
    const E = new Set(); for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) E.add(idx[t + k] * 4294967296 + idx[t + (k + 1) % 3]); loop.fill(-1); loopb.fill(-1); const cnt = new Uint8Array(n), cntb = new Uint8Array(n), used = new Uint8Array(n);
    for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = idx[t + k], b = idx[t + (k + 1) % 3]; used[a] = 1; if (!E.has(b * 4294967296 + a)) { loop[a] = b; cnt[a]++; loopb[b] = a; cntb[b]++; } }
    for (let i = 0; i < n; i++) { if (rep[i] !== i) continue; const w = []; let v = i; do { if (used[v]) w.push(v); v = next[v]; } while (v !== i); let k = 3; if (w.length === 1) { const q = w[0]; k = !cnt[q] && !cntb[q] ? 0 : cnt[q] === 1 && cntb[q] === 1 ? 1 : 3; } else if (w.length === 2) { const [p, q] = w; if (cnt[p] === 1 && cntb[p] === 1 && cnt[q] === 1 && cntb[q] === 1 && rep[loop[p]] === rep[loopb[q]] && rep[loopb[p]] === rep[loop[q]]) k = 2; } v = i; do { kind[v] = lock && lock[v] ? 3 : k; v = next[v]; } while (v !== i); }
  };
  classify();
  // площини, що тримають краї й шви на місці
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = idx[t + k], b = idx[t + (k + 1) % 3], c = idx[t + (k + 2) % 3]; if (loop[a] !== b || (kind[a] !== 1 && kind[a] !== 2 && kind[b] !== 1 && kind[b] !== 2)) continue; fn(a, b, c, o); const ex = P[b * 3] - P[a * 3], ey = P[b * 3 + 1] - P[a * 3 + 1], ez = P[b * 3 + 2] - P[a * 3 + 2], l = Math.hypot(ex, ey, ez); if (!(l > 0)) continue; let nx = ey * o[2] - ez * o[1], ny = ez * o[0] - ex * o[2], nz = ex * o[1] - ey * o[0]; const m = Math.hypot(nx, ny, nz) || 1; nx /= m; ny /= m; nz /= m; const d = -(nx * P[a * 3] + ny * P[a * 3 + 1] + nz * P[a * 3 + 2]), w = l * l * (kind[a] === 1 || kind[b] === 1 ? 10 : 1.5); addQ(rep[a], nx, ny, nz, d, w); addQ(rep[b], nx, ny, nz, d, w); }
  const err = (q0, v) => { const q = q0 * 11, x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], e = Qd[q] * x * x + 2 * Qd[q + 1] * x * y + 2 * Qd[q + 2] * x * z + 2 * Qd[q + 3] * x + Qd[q + 4] * y * y + 2 * Qd[q + 5] * y * z + 2 * Qd[q + 6] * y + Qd[q + 7] * z * z + 2 * Qd[q + 8] * z + Qd[q + 9]; return Math.abs(e) / (Qd[q + 10] || 1); };
  const attr = (a, b) => { let e = 0; if (N && wn) e += wn * (1 - (N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2])) * ((P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2); return e; };
  const can = (a, b) => { const p = kind[a], q = kind[b]; if (p === 3) return false; if (p === 0) return true; if (p === 1) return (q === 1 || q === 3) && (loop[a] === b || loopb[a] === b); return (q === 2 || q === 3) && (loop[a] === b || loopb[a] === b); };
  let last = 0;
  for (let pass = 0; pass < 80 && idx.length / 3 > target; pass++) {
    if (pass) classify(); const cand = [];
    for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = idx[t + k], b = idx[t + (k + 1) % 3]; if (rep[a] === rep[b]) continue; const f = can(a, b) ? err(rep[a], b) + attr(a, b) : Infinity, g = can(b, a) ? err(rep[b], a) + attr(b, a) : Infinity; if (f === Infinity && g === Infinity) continue; if (a > b && loop[a] !== b && loopb[a] !== b && loop[b] !== a) continue; cand.push(f <= g ? [f, a, b] : [g, b, a]); }
    if (!cand.length) break; cand.sort((x, y) => x[0] - y[0]);
    // трикутники біля кожної точки
    const adjN = new Uint32Array(n + 1); for (let t = 0; t < idx.length; t++) adjN[rep[idx[t]] + 1]++; for (let i = 0; i < n; i++) adjN[i + 1] += adjN[i]; const fill = adjN.slice(), adj = new Uint32Array(idx.length); for (let t = 0; t < idx.length; t++) adj[fill[rep[idx[t]]]++] = t / 3 | 0;
    const map = new Int32Array(n).fill(-1), busy = new Uint8Array(n), need = idx.length / 3 - target; let done = 0, moved = 0; const lim = cand[Math.min(cand.length - 1, Math.max(8, need * .6 | 0))][0] * 1.5 + 1e-14, A = [0, 0, 0], Bn = [0, 0, 0];
    for (const [e, a, b] of cand) {
      if (e > lim || e > maxErr || done >= need) break; const ra = rep[a], rb = rep[b]; if (busy[ra] || busy[rb]) continue; let ok = true, gone = 0;
      for (let q = adjN[ra]; q < adjN[ra + 1] && ok; q++) { const t = adj[q] * 3, i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2]; if (rep[i0] === rb || rep[i1] === rb || rep[i2] === rb) { gone++; continue; } const l0 = fn(i0, i1, i2, A); const j0 = rep[i0] === ra ? b : i0, j1 = rep[i1] === ra ? b : i1, j2 = rep[i2] === ra ? b : i2, l1 = fn(j0, j1, j2, Bn); if (l1 < 1e-12 || (l0 > 0 && A[0] * Bn[0] + A[1] * Bn[1] + A[2] * Bn[2] < flip)) ok = false; }
      if (!ok) continue; const pairs = [[a, b]]; if (kind[a] === 2) { let v = next[a]; while (v !== a && loop[v] < 0) v = next[v]; if (v === a) continue; const d = loop[a] === b ? loopb[v] : loop[v]; if (d < 0 || rep[d] !== rb) continue; pairs.push([v, d]); } else if (kind[a] === 0 || kind[a] === 1) { let v = next[a]; while (v !== a) { map[v] = v; v = next[v]; } }
      for (const [x, y] of pairs) map[x] = y; for (let j = 0; j < 11; j++) Qd[rb * 11 + j] += Qd[ra * 11 + j]; busy[ra] = busy[rb] = 1;
      for (let q = adjN[ra]; q < adjN[ra + 1]; q++) { const t = adj[q] * 3; busy[rep[idx[t]]] |= 1; busy[rep[idx[t + 1]]] |= 1; busy[rep[idx[t + 2]]] |= 1; }
      done += gone; moved++; last = Math.max(last, e);
    }
    if (!moved) break; let w = 0; const out = new Uint32Array(idx.length); for (let t = 0; t < idx.length; t += 3) { let a = idx[t], b = idx[t + 1], c = idx[t + 2]; if (map[a] >= 0) a = map[a]; if (map[b] >= 0) b = map[b]; if (map[c] >= 0) c = map[c]; if (rep[a] === rep[b] || rep[b] === rep[c] || rep[a] === rep[c]) continue; out[w++] = a; out[w++] = b; out[w++] = c; } idx = out.slice(0, w);
  }
  idx.err = Math.sqrt(last); return idx;
}
/* лишити тільки вжиті вершини, у порядку вжитку (дружно до кешу): повертає { idx, order } — order[нова] = стара */
export function compact(I, n) { const m = new Int32Array(n).fill(-1), order = [], idx = new Uint32Array(I.length); for (let i = 0; i < I.length; i++) { const v = I[i]; if (m[v] < 0) { m[v] = order.length; order.push(v); } idx[i] = m[v]; } return { idx, order: Uint32Array.from(order) }; }
/* порядок трикутників під кеш вершин (жадібний, Forsyth) */
export function cacheOrder(I, n) {
  const T = I.length / 3, val = new Uint32Array(n), off = new Uint32Array(n + 1); for (const v of I) val[v]++; for (let i = 0; i < n; i++) off[i + 1] = off[i] + val[i]; const f = off.slice(), adj = new Uint32Array(I.length); for (let t = 0; t < I.length; t++) adj[f[I[t]]++] = t / 3 | 0;
  const pos = new Int32Array(n).fill(-1), left = val.slice(), done = new Uint8Array(T), score = v => { if (!left[v]) return -1; const p = pos[v]; let s = p < 0 ? 0 : p < 3 ? .75 : Math.pow(1 - (p - 3) / 29, 1.5); return s + 2 / Math.sqrt(left[v]); }; let cache = [], out = new Uint32Array(I.length), w = 0, cur = 0;
  while (w < I.length) { let best = -1, bs = -1; const seen = new Set(); for (const v of cache) for (let q = off[v]; q < off[v + 1]; q++) { const t = adj[q]; if (done[t] || seen.has(t)) continue; seen.add(t); const s = score(I[t * 3]) + score(I[t * 3 + 1]) + score(I[t * 3 + 2]); if (s > bs) { bs = s; best = t; } } if (best < 0) { while (done[cur]) cur++; best = cur; }
    done[best] = 1; const tri = [I[best * 3], I[best * 3 + 1], I[best * 3 + 2]]; for (const v of tri) { out[w++] = v; left[v]--; } for (const v of cache) pos[v] = -1; cache = [...tri, ...cache.filter(v => !tri.includes(v))].slice(0, 32); cache.forEach((v, i) => pos[v] = i); }
  return out;
}
