/* ══════════════════════════════════════════════════════════════
   qr.js — QR-код посилання для лобі «Гран-при». Без бібліотек: байтовий режим, корекція M (до 15 % пошкоджень), версії 1…10 (до 213 байтів).
     qrMatrix(text) → { n, v, at(x, y) → 0 | 1 }        qrSvg(text, quiet = 4) → рядок <svg>: темні модулі — currentColor, тло прозоре
   Порядок — за стандартом: дані → блоки з кодом Ріда — Соломона → розкладка змійкою → найкраща з восьми масок.
   ══════════════════════════════════════════════════════════════ */
// за версіями: усього слів · корекційних на блок · блоків · центри вирівнювальних міток
const TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346], EC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => ((y >> 1) + Math.floor(x / 3)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

// множення в полі GF(256) і корекційні слова блоку
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 285; }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function correction(data, k) {
  let g = [1]; for (let i = 0; i < k; i++) { const q = new Array(g.length + 1).fill(0); g.forEach((c, j) => { q[j] ^= c; q[j + 1] ^= mul(c, EXP[i]); }); g = q; }
  const r = new Array(k).fill(0); for (const d of data) { const f = d ^ r.shift(); r.push(0); for (let i = 0; i < k; i++) r[i] ^= mul(g[i + 1], f); }
  return r;
}
// число з контрольними розрядами БЧХ (формат, версія)
const bch = (v, poly) => { const k = 31 - Math.clz32(poly); let r = v << k; for (let t = 31 - Math.clz32(r); r && t >= k; t = 31 - Math.clz32(r)) r ^= poly << (t - k); return v << k | r; };

export function qrMatrix(text) {
  const bytes = new TextEncoder().encode(text), v = TOTAL.findIndex((t, i) => t - EC[i] * BLOCKS[i] - (i > 8 ? 3 : 2) >= bytes.length) + 1; if (!v) throw new Error('qr: текст завеликий');
  const n = 17 + 4 * v, ec = EC[v - 1], bl = BLOCKS[v - 1], cap = TOTAL[v - 1] - ec * bl;

  // дані: режим, довжина, байти, доповнення
  const bits = [], put = (x, k) => { while (k--) bits.push(x >> k & 1); };
  put(4, 4); put(bytes.length, v > 9 ? 16 : 8); for (const b of bytes) put(b, 8); put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let p = 236; data.length < cap; p ^= 236 ^ 17) data.push(p);
  // блоки (коротші — першими), слова беремо з них по черзі
  const short = Math.floor(cap / bl), more = cap % bl, parts = []; for (let i = 0, o = 0; i < bl; i++) { const k = short + (i >= bl - more ? 1 : 0), d = data.slice(o, o + k); o += k; parts.push([d, correction(d, ec)]); }
  const out = []; for (let i = 0; i <= short; i++) for (const [d] of parts) if (i < d.length) out.push(d[i]); for (let i = 0; i < ec; i++) for (const [, e] of parts) out.push(e[i]);

  // службові візерунки: M — модулі, F — чи зайнято службовим
  const M = Array.from({ length: n }, () => new Uint8Array(n)), F = Array.from({ length: n }, () => new Uint8Array(n)), set = (x, y, b) => { if (x >= 0 && y >= 0 && x < n && y < n) { M[y][x] = b ? 1 : 0; F[y][x] = 1; } };
  const square = (cx, cy, r, dark) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) set(cx + x, cy + y, dark(Math.max(Math.abs(x), Math.abs(y)))); };
  for (const [x, y] of [[3, 3], [n - 4, 3], [3, n - 4]]) square(x, y, 4, r => r !== 2 && r !== 4);
  const A = ALIGN[v - 1], z = A.length - 1; A.forEach((y, j) => A.forEach((x, i) => { if (!((i === 0 && j === 0) || (i === 0 && j === z) || (i === z && j === 0))) square(x, y, 2, r => r !== 1); }));
  for (let i = 8; i < n - 8; i++) { if (!F[6][i]) set(i, 6, i % 2 === 0); if (!F[i][6]) set(6, i, i % 2 === 0); }
  const format = m => {   // дві копії; рівень корекції M позначають нулі
    const f = bch(m, 1335) ^ 21522; for (let i = 0; i < 15; i++) { const b = f >> i & 1; set(8, i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, b); set(i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, 8, b); } set(8, n - 8, 1);
  };
  format(0); if (v > 6) { const f = bch(v, 7973); for (let i = 0; i < 18; i++) { const a = Math.floor(i / 3), b = n - 11 + i % 3; set(a, b, f >> i & 1); set(b, a, f >> i & 1); } }

  // дані змійкою: парами стовпців справа наліво, перша пара — знизу вгору
  let k = 0; for (let x = n - 1, up = true; x > 0; x -= 2, up = !up) { if (x === 6) x--; for (let i = 0; i < n; i++) { const y = up ? n - 1 - i : i; for (const c of [x, x - 1]) if (!F[y][c]) { M[y][c] = k < out.length * 8 ? out[k >> 3] >> (7 - (k & 7)) & 1 : 0; k++; } } }

  // маска з найменшим штрафом: без довгих смуг, суцільних квадратів і місць, схожих на кутові мітки
  const cost = G => {
    let s = 0, dark = 0;
    for (const at of [(i, j) => G[j][i], (i, j) => G[i][j]]) for (let j = 0; j < n; j++) {
      let run = 0, was = -1, line = ''; for (let i = 0; i < n; i++) { const b = at(i, j); if (b === was) { run++; if (run === 5) s += 3; else if (run > 5) s++; } else { was = b; run = 1; } line += b; }
      for (const p of ['10111010000', '00001011101']) for (let q = line.indexOf(p); q >= 0; q = line.indexOf(p, q + 1)) s += 40;
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const b = G[y][x]; dark += b; if (x && y && b === G[y - 1][x] && b === G[y][x - 1] && b === G[y - 1][x - 1]) s += 3; }
    return s + Math.floor(Math.abs(dark * 20 / (n * n) - 10)) * 10;
  };
  let best = null, low = Infinity; for (let m = 0; m < 8; m++) { format(m); const G = M.map((r, y) => Array.from(r, (b, x) => (F[y][x] ? b : b ^ (MASK[m](x, y) === 0 ? 1 : 0)))), c = cost(G); if (c < low) { low = c; best = G; } }
  return { n, v, at: (x, y) => best[y][x] };
}

export function qrSvg(text, quiet = 4) {
  const q = qrMatrix(text), s = q.n + 2 * quiet; let d = '';
  for (let y = 0; y < q.n; y++) for (let x = 0; x < q.n; x++) if (q.at(x, y)) { let w = 1; while (x + w < q.n && q.at(x + w, y)) w++; d += 'M' + x + ' ' + y + 'h' + w + 'v1h-' + w + 'z'; x += w; }
  return '<svg viewBox="' + [-quiet, -quiet, s, s].join(' ') + '" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>';
}
