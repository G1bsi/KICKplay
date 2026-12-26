/* tools/br3_png.mjs — читає PNG (8 або 16 біт, сірий/RGB/RGBA, без черезрядковості) у Node без бібліотек: png(file) → { w, h, c, data: Uint8Array } — рядки згори вниз. mip(img, k) — зменшити в k разів (середнє). */
import fs from 'fs'; import zlib from 'zlib';
export function png(file) {
  const b = fs.readFileSync(file); let p = 8, w = 0, h = 0, bd = 8, ct = 2; const id = [];
  while (p < b.length) { const l = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + l); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bd = d[8]; ct = d[9]; if (d[12]) throw new Error('черезрядковий PNG'); } else if (t === 'IDAT') id.push(d); else if (t === 'IEND') break; p += 12 + l; }
  const c = { 0: 1, 2: 3, 4: 2, 6: 4 }[ct]; if (!c) throw new Error('PNG з палітрою'); const by = bd / 8, bp = c * by, st = w * bp, raw = zlib.inflateSync(Buffer.concat(id)), o = new Uint8Array(st * h); let q = 0;
  for (let y = 0; y < h; y++) { const f = raw[q++], r = y * st, u = r - st; for (let x = 0; x < st; x++) { const v = raw[q++], a = x >= bp ? o[r + x - bp] : 0, e = y ? o[u + x] : 0, k = x >= bp && y ? o[u + x - bp] : 0; let s = 0; if (f === 1) s = a; else if (f === 2) s = e; else if (f === 3) s = a + e >> 1; else if (f === 4) { const n = a + e - k, i = Math.abs(n - a), j = Math.abs(n - e), m = Math.abs(n - k); s = i <= j && i <= m ? a : j <= m ? e : k; } o[r + x] = v + s; } }
  if (by === 1) return { w, h, c, data: o }; const d = new Uint8Array(w * h * c); for (let i = 0; i < d.length; i++) d[i] = o[i * 2]; return { w, h, c, data: d };
}
export function mip(m, k) { const w = m.w / k | 0, h = m.h / k | 0, c = m.c, d = new Uint8Array(w * h * c); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let j = 0; j < c; j++) { let s = 0; for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) s += m.data[((y * k + b) * m.w + x * k + a) * c + j]; d[(y * w + x) * c + j] = s / (k * k) + .5; } return { w, h, c, data: d }; }
/* точка картинки за UV (v угору, як у Blender): найближчий тексель */
export const at = (m, u, v, o) => { const x = Math.min(m.w - 1, Math.max(0, u * m.w | 0)), y = Math.min(m.h - 1, Math.max(0, (1 - v) * m.h | 0)), i = (y * m.w + x) * m.c; for (let j = 0; j < Math.min(3, m.c); j++) o[j] = m.data[i + j]; return o; };
