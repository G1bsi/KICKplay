/* tools/br3_npz.mjs — читає .npz / .npy (масиви numpy) у Node без Python: await не треба, повертає { ім'я: { shape, data } }. Для tools/br3_pack.mjs. */
import fs from 'fs'; import zlib from 'zlib';
const TY = { '<f4': Float32Array, '<f8': Float64Array, '<i4': Int32Array, '<i8': BigInt64Array, '<u4': Uint32Array, '|u1': Uint8Array, '|i1': Int8Array, '<u2': Uint16Array, '<i2': Int16Array, '|b1': Uint8Array };
export function npy(b) {
  if (b[0] !== 0x93) throw new Error('не npy'); const v = b[6], hl = v === 1 ? b.readUInt16LE(8) : b.readUInt32LE(8), p = v === 1 ? 10 : 12, h = b.toString('latin1', p, p + hl), d = /'descr':\s*'([^']+)'/.exec(h)[1], sh = /'shape':\s*\(([^)]*)\)/.exec(h)[1].split(',').map(s => s.trim()).filter(Boolean).map(Number), fo = /'fortran_order':\s*True/.test(h);
  const n = sh.reduce((a, c) => a * c, 1), raw = b.subarray(p + hl); if (d.startsWith('<U')) { const w = +d.slice(2), out = []; for (let i = 0; i < n; i++) { let s = ''; for (let k = 0; k < w; k++) { const c = raw.readUInt32LE((i * w + k) * 4); if (c) s += String.fromCodePoint(c); } out.push(s); } return { shape: sh, data: out }; }
  const T = TY[d]; if (!T) throw new Error('тип ' + d); const by = n * T.BYTES_PER_ELEMENT, ab = new ArrayBuffer(by); new Uint8Array(ab).set(raw.subarray(0, by)); let a = new T(ab); if (T === BigInt64Array) a = Int32Array.from(a, Number); if (fo && sh.length === 2) { const q = new a.constructor(n), [r, c] = sh; for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) q[i * c + j] = a[j * r + i]; a = q; } return { shape: sh, data: a };
}
export function npz(file) {
  const b = fs.readFileSync(file), o = {}; let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; let n = b.readUInt16LE(e + 10), p = b.readUInt32LE(e + 16);
  while (n--) { const m = b.readUInt16LE(p + 10); let cs = b.readUInt32LE(p + 20), us = b.readUInt32LE(p + 24), lo = b.readUInt32LE(p + 42); const nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), kl = b.readUInt16LE(p + 32), nm = b.toString('utf8', p + 46, p + 46 + nl);
    if (cs === 0xffffffff || us === 0xffffffff || lo === 0xffffffff) { let q = p + 46 + nl; const end = q + xl; while (q < end) { const id = b.readUInt16LE(q), sz = b.readUInt16LE(q + 2); let r = q + 4; if (id === 1) { if (us === 0xffffffff) { us = Number(b.readBigUInt64LE(r)); r += 8; } if (cs === 0xffffffff) { cs = Number(b.readBigUInt64LE(r)); r += 8; } if (lo === 0xffffffff) lo = Number(b.readBigUInt64LE(r)); } q += 4 + sz; } }
    const s = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28), raw = b.subarray(s, s + cs); o[nm.replace(/\.npy$/, '')] = npy(m === 8 ? zlib.inflateRawSync(raw) : raw); p += 46 + nl + xl + kl; }
  return o;
}
