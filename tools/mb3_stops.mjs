/* Шарики 3: стопчики на спіралі й випуску «Неону» — додає їх до кілків карти (ті самі рухомі кілки, що й на полі вище).
   node tools/mb3_stops.mjs <куди.json>; далі node tools/mb3_pack.mjs neon <куди.json>. Перші 85 кілків — поле до трампліна, їх не чіпаємо. */
import fs from 'node:fs'; import { raw, core } from './mb3_lib.mjs';
const j = raw('neon'), m = core().MB2Core.loadMap(j), R = 0.4, HH = 0.7, rows = [], r4 = v => Math.round(v * 1e4) / 1e4 + 0;
// ряд — [рамка, відхилення від осі, м]; між сусідніми в ряду > 2.4 м, інакше кулька клинить у просвіті
const turn = [[0.2, 2.6], [1.4], [2], [-0.6, 1.8]]; for (let i = 456, k = 0; i <= 764; i += 14, k++) rows.push([i, turn[k % 4]]);
rows.push([784, [-1.2, 1.6]], [791, [-2.4, 0.2, 2.8]], [798, [-1.2, 1.6]], [805, [-2.4, 0.2, 2.8]]);
j.pegs = j.pegs.slice(0, 85);
for (const [i, xs] of rows) for (const x of xs) {
  const o = i * 3, Rf = m.Rf[i], a = Math.max(0, Math.abs(x) - (m.W[i] - Rf)), y = Rf - Math.sqrt(Rf * Rf - a * a), nx = -a / Rf * Math.sign(x), ny = (Rf - y) / Rf;   // стоїть поперек поверхні жолоба
  const up = [0, 1, 2].map(q => m.fr[o + q] * nx + m.fu[o + q] * ny), l = Math.hypot(...up);
  j.pegs.push({ p: up.map((n, q) => r4(m.fp[o + q] + m.fr[o + q] * x + m.fu[o + q] * y + n * HH)), a: up.map(n => r4(n / l)), r: R, h: HH, i });
}
fs.writeFileSync(process.argv[2], JSON.stringify(j)); console.log('стопчиків', j.pegs.length - 85);
