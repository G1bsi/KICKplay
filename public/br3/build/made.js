/* build/made.js — готові відповіді робітників у файлах data/made-*.bin: телефонові не треба щоразу рахувати те саме (айфон: паркани й авто 10 с, світло кімнат 15 с, дерева 5 с).
     pack(o, gz)  → Uint8Array ще без стиснення (кличе tools/br3_made.mjs; gz(байти) → довжина після gzip, щоб вибрати найкращий порядок)
     unpack(buf)  → той самий об'єкт, байт у байт: числа й рядки з JSON, масиви — з різниць сусідніх значень, розкладених по байтах
     await made(url) → об'єкт; нема файла чи старий браузер — помилка, і робітник порахує сам */
const T = { Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array }, INT = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array };
function split(v, step) {   // step 0 — без різниць
  const B = v.BYTES_PER_ELEMENT, n = v.length, out = new Uint8Array(n * B); if (B === 8) { out.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); return out; }
  const a = new INT[B](v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)); for (let i = 0; i < n; i++) { const d = step && i >= step ? a[i] - a[i - step] : a[i]; for (let b = 0; b < B; b++) out[b * n + i] = d >>> b * 8; } return out;
}
function join(src, off, name, n, step) {
  const C = T[name], B = C.BYTES_PER_ELEMENT; if (B === 8) return new C(src.slice(off, off + n * 8).buffer); const a = new INT[B](n);
  if (B === 1) { if (step) { for (let i = 0; i < n; i++) a[i] = i < step ? src[off + i] : src[off + i] + a[i - step]; } else a.set(src.subarray(off, off + n)); }
  else if (B === 2) { const h = off + n; for (let i = 0; i < n; i++) { const d = src[off + i] | src[h + i] << 8; a[i] = step && i >= step ? d + a[i - step] : d; } }
  else { const h = off + n, h2 = h + n, h3 = h2 + n; for (let i = 0; i < n; i++) { const d = src[off + i] | src[h + i] << 8 | src[h2 + i] << 16 | src[h3 + i] << 24; a[i] = step && i >= step ? d + a[i - step] : d; } }
  return new C(a.buffer);
}
export function pack(o, gz, steps = [0, 1, 2, 3, 4]) {
  const L = []; let off = 0; const J = JSON.stringify(o, (k, v) => { if (!ArrayBuffer.isView(v)) return v; let best = null, bs = 0, bl = 1 / 0; for (const s of steps) { if (s >= v.length && s) continue; const p = split(v, s), l = gz(p); if (l < bl) { best = p; bs = s; bl = l; } } best ||= split(v, 0); L.push(best); const r = { $: [v.constructor.name, v.length, bs, off] }; off += best.length; return r; }), h = new TextEncoder().encode(J), r = new Uint8Array(4 + h.length + off);
  new DataView(r.buffer).setUint32(0, h.length, true); r.set(h, 4); let q = 4 + h.length; for (const p of L) { r.set(p, q); q += p.length; } return r;
}
export function unpack(buf) { const u = new Uint8Array(buf), n = new DataView(u.buffer, u.byteOffset).getUint32(0, true), q = 4 + n; return JSON.parse(new TextDecoder().decode(u.subarray(4, q)), (k, v) => v && v.$ ? join(u, q + v.$[3], v.$[0], v.$[1], v.$[2]) : v); }
export async function made(url) { const r = await fetch(url); if (!r.ok) throw new Error(r.status + ' ' + url); return unpack(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
