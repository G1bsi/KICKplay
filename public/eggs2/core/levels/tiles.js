// Рівень 3 (схема власника): чотири шари шестикутних плиток. Наступив — плитка здригнулась і впала. Спершу плитки відростають, з 12-ї секунди (понад 60 гравців — з 15-ї) верхній шар перестає, далі кожні 9 с — наступний. Хто в сиропі, той вибув.
const N = 4, GAP = 6.4, R = 1.72;
export default { id: 'tiles', kind: 'last', theme: 'park', hint: 'Не упади! Плитки падают', time: 150, keep: .6, killY: -9, fluid: { y: -7, look: 'syrup' }, build(B) {
  const RND = B.rnd, rings = B.n > 60 ? 9 : B.n > 30 ? 8 : 6, top = (N - 1) * GAP, look = [['gold', 'star'], ['prop1', 'dots'], ['soft', 'waves'], ['floorC', 'none']];
  B.spawn(0, top, 0, rings * 3.3, rings * 3.3);
  for (let l = 0; l < N; l++) B.tiles(0, top - l * GAP, 0, rings, R, l, { till: (B.n > 60 ? 15 : 12) + 9 * l, m: look[l][0], pt: 'none', skip: l ? (q, r) => RND() < .06 : null });
  round(B, rings, 28);
} };
// огорожа-кільце над сиропом і кульки довкола
export function round(B, rings, H) {
  const RND = B.rnd;
  const D = rings * 3.1 + 9; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.2832, x = Math.cos(a) * D, z = Math.sin(a) * D; B.cap(x, -4, z, .7, 7, { m: 'post', pt: 'stripes', ps: 1.4 }); B.sph(x, 0, z, 1.05, { m: 'gold' }); B.cap(Math.cos(a + .2618) * D * .966, -2.2, Math.sin(a + .2618) * D * .966, .42, D * .5, { m: 'rail', pt: 'stripes', ps: 1.4, q: B.LAY(Math.PI / 2 - a - .2618 - Math.PI / 2) }); }
  for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, d = D + 8 + RND() * 16, r = 1.1 + RND() * 1.5, x = Math.cos(a) * d, z = Math.sin(a) * d, y = 2 + RND() * (H - 2), mv = { t: 'slide', d: [0, 1.4, 0], per: 5 + RND() * 3, ph: RND() }; B.sph(x, y, z, r, { m: 'prop' + (1 + i % 4), pt: ['stripes', 'dots', 'star', 'none'][i % 4], ps: r, ghost: true, mv }); B.cap(x, y - r - 1.5, z, .05, 3, { m: 'white', ghost: true, mv }); }
}
