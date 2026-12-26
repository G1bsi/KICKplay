/* tools/rev2_gun_lite.mjs — полегшений список трикутників над тими самими вершинами (викликає blender/rev2_pack.py).
   node tools/rev2_gun_lite.mjs вхід.bin вихід.bin
   Вхід: Int32 вершин, трикутників, ціль, найбільший відхил (мм·10⁶; 0 — без межі) | Float64 місце[3n] мм | Float64 нормаль[3n] | Uint32 трикутники[3t]. Вихід: Uint32 трикутники.
   Точка й напрямок краю розгортки однакові для кількох вершин, тож шви лишаються цілими (br3_simplify.mjs). */
import fs from 'fs'; import { simplify } from './br3_simplify.mjs';
const [, , IN, OUT] = process.argv, b = fs.readFileSync(IN), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), H = new Int32Array(ab, 0, 4), [nv, nt, target] = H;
let o = 16; const P = new Float64Array(ab.slice(o, o += nv * 24)), N = new Float64Array(ab.slice(o, o += nv * 24)), I = new Uint32Array(ab.slice(o, o += nt * 12));
const r = simplify(P, I, target, H[3] ? { N, wn: .02, maxErr: (H[3] / 1e6) ** 2 } : { N, wn: .35 });
fs.writeFileSync(OUT, Buffer.from(Uint32Array.from(r).buffer)); console.log('відхил ' + (r.err || 0).toFixed(3) + ' мм');
