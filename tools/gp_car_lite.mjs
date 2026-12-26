/* Модель боліда для сторінок. З public/gp/car.bin (пише blender/gp_car.py) робить:
     car.pack.bin       — та сама модель, байт у байт, але байти переставлено так, що gzip стискає її вдвічі краще (розпаковує carload.js)
     car-lite.pack.bin  — для телефонів: лише середня й далека деталізація; опис — car-lite.json
   Запуск: node tools/gp_car_lite.mjs — після кожної перебудови моделі. Сам перевіряє, що розпаковане збігається з початковим. */
import fs from 'fs';
import zlib from 'zlib';
import { unpackCar } from '../public/gp/carload.js';
const D = new URL('../public/gp/', import.meta.url), m = JSON.parse(fs.readFileSync(new URL('car.json', D), 'utf8')), b = fs.readFileSync(new URL('car.bin', D)), out = [], meshes = {}; let at = 0;
const add = (o, n) => { const p = at; out.push(b.subarray(o, o + n)); at += n; const r = (4 - at % 4) % 4; if (r) { out.push(Buffer.alloc(r)); at += r; } return p; };
for (const [k, q] of Object.entries(m.meshes)) if (!k.startsWith('L0_')) meshes[k] = { ...q, vo: add(q.vo, q.v * 20), io: add(q.io, q.i * (q.wide ? 4 : 2)) };

// вершини: різниця із сусідньою (x, y, z, запас, u, v — 16 біт, решта — 8), далі кожен байт вершини — окремою смугою; індекси: різниця, «зигзаг», три смуги
function pack(meta, bin) {
  const P = []; for (const q of Object.values(meta.meshes)) {
    const V = new DataView(bin.buffer, bin.byteOffset + q.vo, q.v * 20), A = new Uint8Array(q.v * 20), d16 = new Set([0, 2, 4, 6, 12, 14]);
    for (let c = 0; c < 20; c += d16.has(c) ? 2 : 1) { let p = 0; for (let i = 0; i < q.v; i++) if (d16.has(c)) { const x = V.getUint16(i * 20 + c, true), d = x - p & 65535; p = x; A[c * q.v + i] = d & 255; A[(c + 1) * q.v + i] = d >> 8; } else { const x = V.getUint8(i * 20 + c); A[c * q.v + i] = x - p & 255; p = x; } }
    const I = new DataView(bin.buffer, bin.byteOffset + q.io, q.i * (q.wide ? 4 : 2)), Z = new Uint8Array(q.i * 3); let p = 0; for (let i = 0; i < q.i; i++) { const x = q.wide ? I.getUint32(i * 4, true) : I.getUint16(i * 2, true), d = x - p, z = (d << 1) ^ (d >> 31); p = x; Z[i] = z & 255; Z[q.i + i] = z >> 8 & 255; Z[2 * q.i + i] = z >> 16 & 255; } P.push(Buffer.from(A), Buffer.from(Z)); }
  return Buffer.concat(P);
}
function write(name, meta, bin) {
  const p = pack(meta, bin), u = new Uint8Array(unpackCar(meta, p.buffer.slice(p.byteOffset, p.byteOffset + p.length))); for (const q of Object.values(meta.meshes)) for (const [o, n] of [[q.vo, q.v * 20], [q.io, q.i * (q.wide ? 4 : 2)]]) for (let i = o; i < o + n; i++) if (u[i] !== bin[i]) throw new Error(name + ': розпаковане не збігається, байт ' + i);
  fs.writeFileSync(new URL(name + '.pack.bin', D), p); console.log(name + '.pack.bin', p.length, 'байтів, у gzip', zlib.gzipSync(p, { level: 8 }).length, '(було', zlib.gzipSync(bin, { level: 8 }).length + ')', Object.keys(meta.meshes).join(' '));
}
const lite = { ...m, meshes }; fs.writeFileSync(new URL('car-lite.json', D), JSON.stringify(lite)); write('car', m, b); write('car-lite', lite, Buffer.concat(out));
