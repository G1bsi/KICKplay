/* build/leaftex.js — рівні зменшення для картинки листя. Без DOM і THREE.
   Звичайне зменшення «з'їдає» прорізи за альфою: дальні крони лисіють. Тут у кожному рівні й кожній клітинці атласа альфа підсилюється так,
   щоб частка непрозорих пікселів (альфа > cut) лишалась, як у найбільшому. Колір усереднюється з вагою альфи — без темної чи світлої облямівки.
     leafMips(px, size, cells, cut = .5) → [{data, width, height}, …]   (віддати у texture.mipmaps; generateMipmaps = false)
   px — RGBA8 size×size, рядок 0 — верх картинки; cells — [[u0,v0,u1,v1], …] (ATLAS із trees.js). */
export function leafMips(px, size, cells, cut = .5) {
  const out = [{ data: px, width: size, height: size }], C = cells.map(c => ({ c, cov: 0 })), T = cut * 255; let src = Float32Array.from(px), n = size;
  const each = (q, n, f) => { const x0 = Math.floor(q.c[0] * n), x1 = Math.max(x0 + 1, Math.ceil(q.c[2] * n)), y0 = Math.floor(q.c[1] * n), y1 = Math.max(y0 + 1, Math.ceil(q.c[3] * n)); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) f(((y * n) + x) * 4 + 3); };
  for (const q of C) { let a = 0, m = 0; each(q, n, i => { a += px[i] > T; m++; }); q.cov = a / m; }
  while (n > 1) {
    const h = n >> 1, d = new Float32Array(h * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { const o = (y * h + x) * 4, i = (y * 2 * n + x * 2) * 4, J = [i, i + 4, i + n * 4, i + n * 4 + 4]; let r = 0, g = 0, b = 0, a = 0, w = 0; for (const j of J) { const k = src[j + 3] + 2; r += src[j] * k; g += src[j + 1] * k; b += src[j + 2] * k; a += src[j + 3]; w += k; } d[o] = r / w; d[o + 1] = g / w; d[o + 2] = b / w; d[o + 3] = a / 4; }
    const u = new Uint8Array(d.length), S = new Float32Array(h * h).fill(1); for (const q of C) { if ((q.c[2] - q.c[0]) * h < 3) continue; let lo = .5, hi = 6; for (let k = 0; k < 9; k++) { const s = (lo + hi) / 2; let a = 0, m = 0; each(q, h, i => { a += d[i] * s > T; m++; }); if (a / m < q.cov) lo = s; else hi = s; } const s = Math.max(1, (lo + hi) / 2); each(q, h, i => { S[(i - 3) >> 2] = s; }); }
    for (let i = 0; i < d.length; i += 4) { u[i] = d[i] + .5; u[i + 1] = d[i + 1] + .5; u[i + 2] = d[i + 2] + .5; u[i + 3] = Math.min(255, d[i + 3] * S[i >> 2] + .5); } out.push({ data: u, width: h, height: h }); src = d; n = h;
  }
  return out;
}
