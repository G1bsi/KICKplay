/* Шарики 3: сітка карти (та сама, що й у грі) → файли для Blender (blender/mb3_bake.py запікає на неї світло).
   node tools/mb3_dump.mjs <карта> <тека>  → <карта>.json (перелік частин) + <карта>.bin (місце, нормаль, uv2, індекси) */
import fs from 'node:fs'; import path from 'node:path'; import { loadAll } from './mb3_lib.mjs';
const [, , id, dir] = process.argv, { build, map } = await loadAll(id), t = performance.now(), g = build(), ms = performance.now() - t;
const head = { id, w: g.w, h: g.h, fix: g.fix, joins: g.joins, parts: [] }, buf = []; let at = 0;
const put = a => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), r = [at, a.length]; buf.push(b); at += b.length; return r; };
let V = 0, T = 0; for (const p of g.parts) { const I = new Uint32Array(p.I); head.parts.push({ mat: p.mat, P: put(p.P), N: put(p.N), A: put(p.A), L: put(p.L), I: put(I) }); V += p.P.length / 3; T += I.length / 3; }
fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(head)); fs.writeFileSync(path.join(dir, id + '.bin'), Buffer.concat(buf));
console.log(id, 'світло', g.w + '×' + g.h, 'вершин', V, 'трикутників', T, 'за', ms.toFixed(0), 'мс;', g.parts.map(p => p.mat + ' ' + p.P.length / 3).join(', '));
