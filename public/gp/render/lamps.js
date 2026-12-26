/* render/lamps.js — світло щогл: увімкнене, але надвечір воно лише підсвічує. Для землі — карта освітленості, для сіток світу — у вершини. */
const T3 = window.THREE;
const COL = [1.0, 0.95, 0.84];

export function lampList(T) {   // якщо світ ще не дав своїх ламп — рахуємо за щоглами траси
  return T.lights.map(q => { const c = T.at(q.s + 6, 0), dx = c.x - q.x, dz = c.z - q.z, l = Math.hypot(dx, dz, 19); return { x: q.x, y: 19, z: q.z, nx: dx / l, ny: -19 / l, nz: dz / l, w: 3.2, h: 1.5, s: q.s }; });
}
// освітленість у точці P з нормаллю N (|N| = 0 — рівномірно, для диму)
export function lampAt(L, x, y, z, nx, ny, nz, k = 1) {
  let e = 0; for (const q of L) { const dx = q.x - x, dy = q.y - y, dz = q.z - z, r2 = dx * dx + dy * dy + dz * dz; if (r2 > 4900) continue; const r = Math.sqrt(r2), c = -(q.nx * dx + q.ny * dy + q.nz * dz) / r; if (c <= 0) continue; const nl = nx || ny || nz ? (nx * dx + ny * dy + nz * dz) / r : 0.5; if (nl <= 0) continue; e += c * c * nl / (r2 + 4) * Math.max(0, 1 - r2 / 4900); } return e * 150 * k; }

export function lampGround(L, B, w = 512, h = 256, k = 1) {
  const O = new Uint16Array(w * h * 4), one = T3.DataUtils.toHalfFloat(1); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const e = lampAt(L, B.x0 + (i + 0.5) / w * (B.x1 - B.x0), 0, B.z0 + (j + 0.5) / h * (B.z1 - B.z0), 0, 1, 0, k), q = (j * w + i) * 4; for (let c = 0; c < 3; c++) O[q + c] = T3.DataUtils.toHalfFloat(e * COL[c]); O[q + 3] = one; }
  const t = new T3.DataTexture(O, w, h, T3.RGBAFormat, T3.HalfFloatType); t.magFilter = t.minFilter = T3.LinearFilter; t.needsUpdate = true; return t;
}
// запікання у вершини: атрибут aLamp (0…1 ↔ 0…4). Клітинки порізаного світу (worldlod.js) мають спільні вершини, тож і світло в них спільне: рахуємо й тримаємо у відеопам'яті один раз
const HAVE = new WeakMap(), key = (a, b) => (a + 512) * 1024 + b + 512; let grid = null, gridOf = null;
export function lampVerts(L, g, k = 1) {
  const p = g.attributes.position, n = g.attributes.normal, N = p.count, had = HAVE.get(p); if (had && had.L === L && had.n === n && had.k === k) { g.setAttribute('aLamp', had.a); return g; }
  if (gridOf !== L) { gridOf = L; grid = new Map(); for (const q of L) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const c = key(Math.floor(q.x / 35) + a, Math.floor(q.z / 35) + b); (grid.get(c) || grid.set(c, []).get(c)).push(q); } }
  const O = new Uint8Array(N * 4), P = p.array, raw = p.itemSize === 3 && !p.normalized && !p.isInterleavedBufferAttribute; let lk = null, ls = null;
  for (let i = 0; i < N; i++) { const x = raw ? P[i * 3] : p.getX(i), z = raw ? P[i * 3 + 2] : p.getZ(i), c = key(Math.floor(x / 35), Math.floor(z / 35)); if (c !== lk) { lk = c; ls = grid.get(c); } if (ls) O[i * 4] = Math.min(255, lampAt(ls, x, raw ? P[i * 3 + 1] : p.getY(i), z, n.getX(i), n.getY(i), n.getZ(i), k) / 4 * 255); }
  const a = new T3.BufferAttribute(O, 4, true); HAVE.set(p, { L, n, k, a }); g.setAttribute('aLamp', a); return g;
}
