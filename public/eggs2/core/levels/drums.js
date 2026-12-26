// Рівень 9: пʼять барабанів під ногами крутяться в різні боки й розганяються; у них діри та стінки. Хто скотився — вибув.
import { balloon, T } from './common.js';
export default { id: 'drums', kind: 'last', theme: 'park', hint: 'Беги против вращения!', time: 120, keep: .6, killY: -9, fluid: { y: -7, look: 'syrup' }, build(B) {
  const R = B.rnd, N = 5, W2 = B.n > 60 ? 4.6 : 3.7, R1 = 9.5, S = 18, cy = -R1; B.spawn(0, .1, 0, N * W2 * 2 - 2, 5);
  for (let i = 0; i < N; i++) { const w = (i % 2 ? 1 : -1) * .12, mv = { t: 'spin', c: [0, cy, 0], ax: [1, 0, 0], w, ph: 0, up: .006, wmax: .5, wait: 1 }, xc = (i - (N - 1) / 2) * W2 * 2, c = () => R() < .5 ? 0 : 1, H = [[7 + c(), 13 + c()], [10 + c(), 16 + c()]];      // діри двох половин не збігаються, а верх (сектори 3–6) на старті цілий
    for (const s of [0, 1]) { const x = xc + (s - .5) * W2, hol = H[s].map(v => v % S).sort((a, b) => a - b); hol.forEach((h, k) => { const nx = hol[(k + 1) % hol.length], len = (nx - h - 1 + S) % S, mid = (h + .5 + len / 2 + .5) / S * T; B.arc(x, cy, 0, R1 - 1.2, R1, W2 - .06, len / S * T / 2, { m: ['floorA', 'floorB', 'floorC'][i % 3], pt: s ? 'stripes' : 'dots', ps: 2, e: .16, q: B.DRUM(mid), mv }); if (Math.abs(mid % T - T / 4) > 1.2 && !k === !s) { const a = mid + (R() - .5) * .3; B.box(x, cy + Math.sin(a) * (R1 + .55), -Math.cos(a) * (R1 + .55), W2 * .62, 1.5, .8, { m: 'danger2', pt: 'chevron', ps: 1, e: .3, q: B.RX(a - T / 4), mv }); } }); } }
  for (const s of [-1, 1]) { const x = s * (N * W2 + .8); B.cyl(x, cy, 0, 2, 1.2, { m: 'post', q: B.RZ(T / 4) }); B.cap(x + s * .4, cy, 0, .8, 3, { m: 'gold', q: B.RZ(T / 4) }); }
  for (let i = 0; i < 16; i++) { const a = i / 16 * T, d = 32 + R() * 14; balloon(B, i, Math.cos(a) * d, 2 + R() * 12, Math.sin(a) * d); } B.drums(R1);
} };
