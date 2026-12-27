// Рівень 11: однакові плитки, а тримає лише захований шлях. Несправжня (trap) не тримає взагалі: хто на неї став — уже падає, ні пробігти, ні відштовхнутись (egg.js, doom).
import { start, end, along } from './common.js';
const GX = 9, GZ = 14, S = 2.6;
export default { id: 'maze', kind: 'race', theme: 'park', hint: 'Найди дорогу по плиткам!', time: 150, keep: .6, killY: -9, fluid: { y: -7, look: 'syrup' }, build(B) {
  const R = B.rnd, z0 = -5.4, way = new Map(), P = []; start(B, 0, GX * S); let x = Math.floor(R() * GX), y = 0, side = 0, fw = 0;      /* fw — скільки рядів поспіль прямо: довгу пряму пробігали б навмання */ const put = () => { way.set(x + ',' + y, P.length); P.push([x, y]); }; put();
  while (y < GZ - 1) { const q = R(), can = d => x + d >= 0 && x + d < GX && !way.has((x + d) + ',' + y) && !way.has((x + d) + ',' + (y - 1)); if (!side && (q < .62 || fw > 2)) { const o = [-1, 1].filter(can); side = o.length ? o[Math.floor(R() * o.length)] * (1 + Math.floor(R() * 3)) : 0; } if (side && can(Math.sign(side))) { x += Math.sign(side); side -= Math.sign(side); fw = 0; put(); } else { side = 0; y++; fw++; put(); if (y < GZ - 1 && R() < .5) { y++; fw++; put(); } } }
  const at = (i, j) => [(i - (GX - 1) / 2) * S, z0 - (j + .5) * S], cells = [];
  for (let j = 0; j < GZ; j++) for (let i = 0; i < GX; i++) { const [a, b] = at(i, j), w = way.get(i + ',' + j), st = B.state(); cells.push({ i, j, st, x: a, z: b, w: w === undefined ? -1 : w }); B.box(a, -.3, b, S - .1, .6, S - .1, { m: 'floorC', pt: 'none', e: .14, st, ...(w === undefined ? { tile: 1, trap: 1, mv: { t: 'tile', hold: .02 } } : { step: w }) }); }
  const z1 = z0 - GZ * S - .1; end(B, 0, z1, GX * S); along(B, -z1 + 14, 19, 0, 0); B.path([[0, 0, 5, 9], [0, 0, z0, 9], [0, 0, z1, 9], [0, 0, z1 - 6.3, 7]]); B.mazeOf({ cells, way: P.map(([i, j]) => { const [a, b] = at(i, j); return { i, j, x: a, z: b }; }), D: -1, GX, GZ, S, z0, z1 });
} };
