// Фінал (завжди він): п'ять поверхів сот. Наступив — плитка здригнулась і впала, назад не відростає. З часом поверхи ще й самі осипаються від краю до середини, згори донизу, тож до 100-ї секунди лишається один.
import { round } from './tiles.js';
const N = 5, GAP = 6.4, R = 1.72;
export default { id: 'combs', kind: 'last', final: true, theme: 'park', hint: 'Прыгай по сотам — останься последним!', time: 130, killY: -9, fluid: { y: -7, look: 'syrup' }, build(B) {
  const RND = B.rnd, rings = B.n > 20 ? 8 : B.n > 10 ? 7 : B.n > 5 ? 6 : 5, top = (N - 1) * GAP, look = ['gold', 'prop2', 'prop4', 'danger2', 'floorC'];
  B.spawn(0, top, 0, rings * 3, rings * 3);
  for (let l = 0; l < N; l++) B.tiles(0, top - l * GAP, 0, rings, R, l, { till: 0, hold: .7, m: look[l], pt: 'none', skip: l ? (q, r) => RND() < .05 * l : null,
    fall: (q, r) => 20 + l * 15 + (1 - Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) / rings) * 14 + RND() * 2.4 });
  round(B, rings, top + 8);
} };
