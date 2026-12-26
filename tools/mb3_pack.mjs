/* Шарики 3: фізичні дані карти → maps/<id>.pack.bin (лише рамки, без жодної сітки — її гра будує сама).
   node tools/mb3_pack.mjs <карта> <звідки: .json з blender/mb2_*.py чи старий .pack.bin>
   Без втрат: після запису розпаковує тим самим кодом, що й гра, і порівнює кожне число. */
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import assert from 'node:assert'; import { DIR, core } from './mb3_lib.mjs';
const [, , id, src] = process.argv, G = core(), S4 = 1e4, zz = v => v < 0 ? -2 * v - 1 : 2 * v;
const b = fs.readFileSync(src), j = src.endsWith('.json') ? JSON.parse(b) : G.MB3Map.unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
if (!j || !(j.frames || j.paths) || !j.funnel || !j.bowl) throw new Error('у файлі нема рамок траси');
const bytes = []; let at = 0;
const add = arr => { let m = 0; for (const v of arr) { if (!(v >= 0) || v > 0x7fffffff || v !== Math.floor(v)) throw new Error('погане число ' + v); if (v > m) m = v; } const pl = m < 256 ? 1 : m < 65536 ? 2 : m < 16777216 ? 3 : 4, B = Buffer.alloc(arr.length * pl); for (let q = 0; q < pl; q++) for (let i = 0; i < arr.length; i++) B[q * arr.length + i] = Math.floor(arr[i] / 256 ** q) & 255; const r = [at, arr.length, pl]; bytes.push(B); at += B.length; return r; };
const delta = a => { const r = []; let p = 0, d = 0; for (const v of a) { const nd = v - p; r.push(zz(nd - d)); d = nd; p = v; } return r; };
const ok = v => typeof v === 'number' && Object.is(Math.round(v * S4) / S4, v) && Math.abs(v) < 1e5;
const walk = v => {
  if (Array.isArray(v)) { if (v.length >= 24 && v.every(ok)) return { $: add(delta(v.map(x => Math.round(x * S4)))), w: 0 };
    if (v.length >= 12 && v.every(a => Array.isArray(a) && a.length === v[0].length && a.length && a.every(ok))) { const w = v[0].length, r = []; for (let c = 0; c < w; c++) r.push(add(delta(v.map(a => Math.round(a[c] * S4))))); return { $: r, w }; } return v.map(walk); }
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k]); return o; } return v; };
const h = Buffer.from(JSON.stringify({ v: 1, map: walk(j) })), n = Buffer.alloc(8); n.write('MBP1', 0, 'latin1'); n.writeUInt32LE(h.length, 4); const out = Buffer.concat([n, h, ...bytes]);
assert.deepStrictEqual(G.MB3Map.unpack(out.buffer.slice(out.byteOffset, out.byteOffset + out.length)), j); fs.writeFileSync(path.join(DIR, 'maps', id + '.pack.bin'), out);
console.log(id, 'збіглося до числа;', (out.length / 1024).toFixed(0), 'КБ, gzip', (zlib.gzipSync(out, { level: 9 }).length / 1024).toFixed(0), 'КБ');
