/* render/clips.js — записані рухи (падіння) з data/clips.bin: формат BR3A (SPEC 11.4), пише tools/br3_falls.mjs. Без THREE і DOM.
     const C = readClips(arrayBuffer)   C.n, C.names
     C.pick(v, уперед, ліворуч, постава, випадкове 0…1) → номер кліпу
     C.at(k, t, out, oo, from, fo, w)   поза в мить t (с): out — NB × BS чисел (як rig.pose); from — остання жива поза, w = 0…1 — скільки вже від запису (на початку тіло ще продовжує свій рух)
   Після розпаковування на кадр і кістку — 6 чисел i16: кватерніон xyz (w ≥ 0) · 32767, місце суглоба, м · 8000. */
import { NB, BS, R0, PAR, HIPS, GUN, MAG } from './skel.js';
const { sqrt, floor, min, max } = Math, K = NB * 6;
/* v 2: у файлі — повороти, таз і зброя (різниці між кадрами, байти по площинах); місця решти суглобів — від батька */
function unpack(J, U) {
  const n = Object.values(J.clips).reduce((s, c) => s + c[1], 0), CH = NB * 3 + 6, N = n * CH, D = new Int16Array(n * K), P = new Float32Array(NB * 3), Q = new Float32Array(NB * 4);
  for (let c = 0; c < CH; c++) { const b = c < NB * 3 ? c / 3 | 0 : c - NB * 3 < 3 ? HIPS : GUN, e = b * 6 + c % 3 + (c < NB * 3 ? 0 : 3); for (const [o, m] of Object.values(J.clips)) { let v = 0; for (let i = 0; i < m; i++) { const p = c * n + o + i, z = U[p] | U[N + p] << 8; v = (v + (z >>> 1 ^ -(z & 1))) << 16 >> 16; D[(o + i) * K + e] = v; } } }
  for (let f = 0; f < n; f++) for (let b = 0; b < NB; b++) { const e = f * K + b * 6, x = D[e] / 32767, y = D[e + 1] / 32767, z = D[e + 2] / 32767; Q[b * 4] = x; Q[b * 4 + 1] = y; Q[b * 4 + 2] = z; Q[b * 4 + 3] = sqrt(max(0, 1 - x * x - y * y - z * z)); if (b !== HIPS && b !== GUN) { const p = b === MAG ? GUN : PAR[b], q = p * 4, vx = R0[b * 3] - R0[p * 3], vy = R0[b * 3 + 1] - R0[p * 3 + 1], vz = R0[b * 3 + 2] - R0[p * 3 + 2], tx = 2 * (Q[q + 1] * vz - Q[q + 2] * vy), ty = 2 * (Q[q + 2] * vx - Q[q] * vz), tz = 2 * (Q[q] * vy - Q[q + 1] * vx), w = Q[q + 3]; P[b * 3] = P[p * 3] + vx + w * tx + Q[q + 1] * tz - Q[q + 2] * ty; P[b * 3 + 1] = P[p * 3 + 1] + vy + w * ty + Q[q + 2] * tx - Q[q] * tz; P[b * 3 + 2] = P[p * 3 + 2] + vz + w * tz + Q[q] * ty - Q[q + 1] * tx; for (let k = 0; k < 3; k++) D[e + 3 + k] = max(-32767, min(32767, Math.round(P[b * 3 + k] * 8000))); } else for (let k = 0; k < 3; k++) P[b * 3 + k] = D[e + 3 + k] / 8000; }
  return D;
}
export function readClips(ab) {
  const d = new DataView(ab), jl = d.getUint32(4, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 8, jl))), D = J.v > 1 ? unpack(J, new Uint8Array(ab, 8 + jl)) : new Int16Array(ab, 8 + jl), names = Object.keys(J.clips), L = names.map(k => J.clips[k]), rate = J.rate;
  const by = {}; names.forEach((n, i) => { const g = n.split('_')[0]; (by[g] = by[g] || []).push(i); }); const any = g => by[g] || by.stand || [0], one = (g, h) => { const a = any(g); return a[min(a.length - 1, floor(h * a.length))]; };
  return { n: names.length, names, J, dur: k => (L[k][1] - 1) / rate,
    /* run — на бігу вперед, back — штовхнуло назад, stand — стоячи (осідає, набік), low — навпочіпки, prone — лежачи */
    pick(v, vf, vl, st, h) { if (st > 1.5) return one('prone', h); if (st > .5) return one('low', h); if (v > 3 && vf > 1.5) return one('run', h); if (v > 2 && vf < -1.2) return one('back', h); return h < .38 ? one('back', h / .38) : one('stand', (h - .38) / .62); },
    at(k, t, out, oo, from, fo, w) {
      const c = L[k], x = min(max(t, 0) * rate, c[1] - 1), i = min(floor(x), c[1] - 2), u = x - i, a = (c[0] + i) * K, b = a + K;
      for (let j = 0; j < NB; j++) {
        const p = a + j * 6, q = b + j * 6, e = oo + j * BS; let x0 = D[p] / 32767, y0 = D[p + 1] / 32767, z0 = D[p + 2] / 32767, w0 = sqrt(max(0, 1 - x0 * x0 - y0 * y0 - z0 * z0)), x1 = D[q] / 32767, y1 = D[q + 1] / 32767, z1 = D[q + 2] / 32767, w1 = sqrt(max(0, 1 - x1 * x1 - y1 * y1 - z1 * z1)); if (x0 * x1 + y0 * y1 + z0 * z1 + w0 * w1 < 0) { x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1; }
        let X = x0 + (x1 - x0) * u, Y = y0 + (y1 - y0) * u, Z = z0 + (z1 - z0) * u, W = w0 + (w1 - w0) * u, px = (D[p + 3] + (D[q + 3] - D[p + 3]) * u) / 8000, py = (D[p + 4] + (D[q + 4] - D[p + 4]) * u) / 8000, pz = (D[p + 5] + (D[q + 5] - D[p + 5]) * u) / 8000; const r = j * 3, rx = R0[r], ry = R0[r + 1], rz = R0[r + 2];
        if (w < 1 && from) { const f = fo + j * BS; let qx = from[f], qy = from[f + 1], qz = from[f + 2], qw = from[f + 3]; const tx = 2 * (qy * rz - qz * ry), ty = 2 * (qz * rx - qx * rz), tz = 2 * (qx * ry - qy * rx), fx = from[f + 4] + rx + qw * tx + qy * tz - qz * ty, fy = from[f + 5] + ry + qw * ty + qz * tx - qx * tz, fz = from[f + 6] + rz + qw * tz + qx * ty - qy * tx; if (qx * X + qy * Y + qz * Z + qw * W < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; } X = qx + (X - qx) * w; Y = qy + (Y - qy) * w; Z = qz + (Z - qz) * w; W = qw + (W - qw) * w; px = fx + (px - fx) * w; py = fy + (py - fy) * w; pz = fz + (pz - fz) * w; }
        const l = 1 / sqrt(X * X + Y * Y + Z * Z + W * W || 1); X *= l; Y *= l; Z *= l; W *= l; const tx = 2 * (Y * rz - Z * ry), ty = 2 * (Z * rx - X * rz), tz = 2 * (X * ry - Y * rx); out[e] = X; out[e + 1] = Y; out[e + 2] = Z; out[e + 3] = W; out[e + 4] = px - (rx + W * tx + Y * tz - Z * ty); out[e + 5] = py - (ry + W * ty + Z * tx - X * tz); out[e + 6] = pz - (rz + W * tz + X * ty - Y * tx);
      } return out; } };
}
