// node mk.mjs вхід.npz вихід.bin tw th us — як tools/br3_own.mjs, але з байтом «мм на тексель × 50» (M[2]) для нитки на спорядженні
import { npz } from '../br3_npz.mjs'; import { writeG, Geo } from '../br3_meshkit.mjs'; import zlib from 'zlib';
const [inp, out, tw, th, us] = process.argv.slice(2), Z = npz(inp), n = Z.P.shape[0], g = new Geo(), B = Z.B.data, M = Z.M.data; g.P = Array.from(Z.P.data); g.N = Array.from(Z.N.data); g.U = Array.from(Z.U2.data); g.I = Array.from(Z.I.data, Number); g.X = [];
for (let i = 0; i < n; i++) { g.B.push(B[i * 4], B[i * 4 + 1]); g.W.push(B[i * 4 + 2] / 255); g.M.push(B[i * 4 + 3], M[i * 4], M[i * 4 + 1]); g.X.push(M[i * 4 + 2]); }
const b = writeG(out, { own: g }, { tw: +tw, th: +th, us: +us }); console.log(out, g.n, 'вершин', g.I.length / 3, 'трикутників', b.length, 'Б, gzip', zlib.gzipSync(b, { level: 9 }).length, 'br', zlib.brotliCompressSync(b).length);
