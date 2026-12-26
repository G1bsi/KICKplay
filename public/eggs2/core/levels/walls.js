// Рівень 10: стіни насуваються одна за одною й прискорюються. Шукай просвіт, низькі перестрибуй. Зіштовхнуло з краю — вибув.
import { pool } from './common.js';
const C = 6, CW = 4;
export default { id: 'walls', kind: 'last', theme: 'park', hint: 'Найди просвет в стене!', time: 120, keep: .6, killY: -9, fluid: { y: -7, look: 'syrup' }, build(B) {
  const R = B.rnd, N = 7, gap = 12.5, L = N * gap, z0 = -L + 14; B.spawn(0, 0, 0, C * CW - 3, 8); B.floor(0, 0, 0, C * CW, 12, { m: 'floorB', pt: 'chevron', ps: 3 }); for (const s of [-1, 1]) B.rail(s * C * CW / 2, 0, 0, 11.6, { r: .5 });
  for (let i = 0; i < N; i++) { const cells = Array.from({ length: C }, () => { const q = R(); return q < .30 ? 1 : 2; }), g = Math.floor(R() * C); cells[g] = 0; if (i < 3) { cells[(g + 2 + Math.floor(R() * 3)) % C] = 0; } const out = []; let p = null;
    cells.forEach((k, j) => { if (!k) return; const h = k === 1 ? 1.15 : 3.3, x = (j - (C - 1) / 2) * CW; const q = B.box(0, 0, 0, CW - .12, h, 1.5, { m: k === 1 ? 'prop4' : ['danger', 'prop1', 'floorC'][i % 3], pt: k === 1 ? 'dots' : 'star', ps: 1.6, e: .3, mv: { t: 'path', v: 4.6, up: .11, ph: -i / N, hold0: 1, pts: [[x, -5, z0 - 2], [x, h / 2 + .03, z0 + 3], [x, h / 2 + .03, 6.4], [x, -8, 11]] } }); p = p || q; }); B.wall({ p, cells, cw: CW }); }
  // доріжка-рейки, звідки їдуть стіни
  for (const s of [-1, 0, 1]) B.cap(s * 9, -.9, z0 / 2 - 2.5, .3, -z0 - 6, { m: 'post', pt: 'stripes', ps: 1.6, q: B.RX(Math.PI / 2) }); pool(B, 26, 17);
} };
