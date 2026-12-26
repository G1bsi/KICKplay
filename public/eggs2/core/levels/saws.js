// Рівень 7: ряди широких гойдалок, що хиляться вбік під вагою натовпу. Далі ряди зсунуті, а дошки вужчі.
import { start, end, along } from './common.js';
export default { id: 'saws', kind: 'race', theme: 'park', hint: 'Не дай доске перевернуться!', time: 140, keep: .6, killY: -9, fluid: { y: -7, look: 'syrup' }, build(B) {
  start(B, 0, 24); const P = [[0, 0, 5, 9], [0, 0, -5, 9]]; let z = -5, id = 0;
  const row = (xs, w, d) => { z -= 1; const c = z - d / 2; xs.forEach((x, i) => B.seesaw(x, 0, c, w, d, { lead: 1, max: .36, m: ['floorB', 'floorC', 'floorA'][(i + id) % 3] })); const k = 'r' + id++; for (const f of [.12, .5, .88]) B.fork(k, 0, z - d * f, xs); z -= d; P.push([0, 0, z, 8]); };
  const rest = (sw) => { z -= 1; const c = z - 3.4; B.floor(0, 0, c, 23, 6.8); if (sw) for (const s of [-1, 1]) B.sweeper(s * 5.6, 0, c, 2.4, s * sw, { arms: 2, r: .26 }); B.check(5 - c - 1, [[-9.6, 0, c], [0, 0, c], [9.6, 0, c]]); z -= 6.8; P.push([0, 0, z, 8]); };
  row([-6.2, 6.2], 11.2, 10); row([-6.2, 6.2], 11.2, 10); rest(1.5);
  row([-8.4, 0, 8.4], 7.4, 9.5); row([-4.2, 4.2], 7.4, 9.5); row([-8.4, 0, 8.4], 7.4, 9.5); rest(-1.8);
  row([-9, -3, 3, 9], 5, 9); row([-6, 0, 6], 5, 9); row([-9, -3, 3, 9], 5, 9); z -= .8;
  end(B, 0, z, 23); P.push([0, 0, z - 6.3, 7]); B.path(P); along(B, -z + 12, 21, 0, 0);
} };
