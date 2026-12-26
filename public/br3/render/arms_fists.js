/* render/arms_fists.js — порожні руки, вид «очима»: бойова стійка, прямі удари по черзі, біг із вільними руками. Чиста математика, як і render/arms.js (простір «лінза»: X праворуч, Y уперед, Z угору, метри; ліва рука рахується як права в дзеркалі).
     const K = createFists({ P, track, read })     K.step(S, H, dt, o) → ваги;  K.place(W, FP, S, add)  — кисті;  K.busy — кисть у різкому русі
   Веде кисть: передпліччя йде за нею (limb у arms.js), тож зап'ясток не ламається.
   Ряд ключа: [час, x, y, z, поворот досередини°, угору°, нахил великим пальцем угору° (0 — долонею донизу)]. Удар дістає людину на FIST.hit-му такті (0,133 с). */
import { FIST } from '../core/rules.js'; import { T8, tmix, eul } from './arms_math.js';
const { sin, cos, exp, min, max, PI } = Math, TAU = PI * 2, mix = (a, b, t) => a + (b - a) * t, cl = (v, a, b) => v < a ? a : v > b ? b : v, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
/* [права, ліва]: ліва трохи попереду, як у стійці */
export const REST = [[.150, .360, -.150, 30, 35, 95], [.140, .420, -.140, 30, 32, 92]], LOW = [.235, .130, -.440, 8, -20, 60], TUCK = [.215, .190, -.270, 30, 34, 60], RUN = [.205, .250, -.262, 16, 30, 66];
export const PUNCH = REST.map(r => [[0, ...r], [.045, r[0] + .012, r[1] - .040, r[2] - .004, r[3] + 4, r[4] - 5, r[5] - 4], [.133, .034, .548, -.098, 8, 6, 8], [.165, .026, .556, -.098, 7, 4, 4], [.255, .110, .420, -.140, -4, 30, 32], [.400, ...r]]);
const LEN = .4;
/* стиснутий кулак: по чотири числа на палець (згин, розведення, другий і третій суглоби), п'ять — великий */
export const CLOSE = [74, 2, 118, 82, 78, 0, 116, 82, 81, -1, 116, 80, 84, -4, 112, 78, -13, -31, 0, 56, 47];
export function createFists({ P, track, read }) {
  const TR = PUNCH.map(track), F6 = () => new Float64Array(6), cur = [F6(), F6()], tmp = F6(), from = [F6(), F6()], last = [F6(), F6()], T = [T8(), T8()], FF = CLOSE;
  let t = 9, v = 0, kn = -1, sT = 9, fb = 0, run = 0, tuck = 0, low = 0, up = 1, dn = 0; const away = [0, 0];                     // away — кисть зайнята дією (бинт, граната, край стіни)
  const K = { T, poses: { REST, LOW, TUCK, RUN }, get busy() { return t < LEN || low > .01 || away[0] > 0 && away[0] < 1 || away[1] > 0 && away[1] < 1; }, get t() { return t; }, get v() { return v; }, away,
    reset(H) { t = 9; kn = H.kickN; sT = 9; fb = 0; run = cl(H.sprint || 0, 0, 1); tuck = low = away[0] = away[1] = 0; up = 1; dn = 0; },
    /* o: ok, raise 0…1 (підіймає), drop 0…1 (ховає), two — дія забирає обидві руки (скільки секунд лишилось; −1 — ні), tail — коли вже вертати їх, vault */
    step(H, dt, o) {
      const s = H.shotT == null ? 9 : H.shotT; if (o.ok && (H.kickN !== kn || s < .05 && s < sT - .02) && s < .4) { t = s > .1 ? s : 0; v = (H.kickN | 0) & 1; from[0].set(last[0]); from[1].set(last[1]); fb = 1; } else t = min(9, t + dt); kn = H.kickN; sT = s;
      const e = q => o.ok ? 1 - exp(-dt / q) : 1; run += (cl(H.sprint || 0, 0, 1) - run) * e(.05); tuck += ((o.vault ? 1 : 0) - tuck) * e(.07); fb = max(0, fb - dt / .06);
      const act = o.two > o.tail; for (let i = 0; i < 2; i++) { const on = act || i && o.vault; away[i] = !o.ok ? on ? 1 : 0 : on ? min(1, away[i] + dt / .16) : max(0, away[i] - dt / .17); }
      up = o.raise; dn = sm(0, 1, o.drop) ** .8; low = max(1 - sm(0, .92, up), dn); },
    /* W[0], W[1] і пальці вже стоять як у вільних рук (arms.js) чи в дії; тут — кулаки поверх них */
    place(W, FP, H, add, time) {
      const sp = H.speed || 0, ph = H.phase || 0, walk = min(1, sp / 4.7) * (1 - run), st = H.stance || 0;
      for (let k = 0; k < 2; k++) { const q = cur[k], s = k ? -1 : 1, c = sin(TAU * ph) * s, d = cos(TAU * 2 * ph), R = REST[k]; for (let i = 0; i < 6; i++) q[i] = R[i];
        q[0] += .0016 * sin(time * 1.7 + k); q[2] += .0026 * sin(time * 1.45 + k * .5); q[4] += .8 * sin(time * 1.45 + .4 + k); q[1] += walk * .014 * c; q[2] += walk * (.007 * d - .022); q[4] += walk * 1.8 * c;
        if (run > .001) { const r = [RUN[0] - .030 * c, RUN[1] + .095 * c, RUN[2] + .052 * c + .014 * d, RUN[3] + 9 * c, RUN[4] + 17 * c, RUN[5] - 6 * c]; for (let i = 0; i < 6; i++) q[i] = mix(q[i], r[i], run); }
        q[2] -= .006 * min(1, st) + .010 * max(0, st - 1); if (H.land) { q[2] -= .028 * H.land; q[4] -= 5 * H.land; }
        let hit = 0; if (t < LEN) { hit = 1 - sm(.27, LEN, t); if (k === v) { read(TR[k], t, tmp); for (let i = 0; i < 6; i++) q[i] = mix(q[i], tmp[i], hit); } else { const b = sm(0, .12, t) * (1 - sm(.20, LEN, t)); q[1] -= .040 * b; q[2] += .012 * b; q[0] -= .012 * b; for (let i = 0; i < 6; i++) q[i] = mix(q[i], R[i] + (i === 1 ? -.040 * b : i === 2 ? .012 * b : i ? 0 : -.012 * b), run * hit); }
          if (fb > 0) { const u = fb * fb * (3 - 2 * fb); for (let i = 0; i < 6; i++) q[i] = mix(q[i], from[k][i], u); } }
        /* дістає кулаки: руки виходять знизу одна за одною розкритими, долоні стискаються вже перед обличчям, стійка трохи пружинить */
        const lw = up < 1 ? max(1 - sm(k ? -.22 : -.04, k ? .68 : .88, up), dn) : low, bmp = up < 1 ? sin(PI * cl((up - (k ? .50 : .64)) / .36, 0, 1)) : 0; q[1] += .030 * bmp; q[2] += .022 * bmp; q[4] += 7 * bmp;
        for (let i = 0; i < 6; i++) { if (!k) q[i] = mix(q[i], TUCK[i], tuck); q[i] = mix(q[i], LOW[i], lw); last[k][i] = q[i]; }
        const w = 1 - .6 * hit, a = away[k], u = a * a * (3 - 2 * a), Q = T[k]; eul(Q, 0, q[3] + s * add[3] * .6 * w, q[4] + add[4] * .6 * w, q[5] + s * add[5] * .5 * w); Q[4] = q[0] + s * add[0] * w; Q[5] = q[1] + add[1] * w; Q[6] = q[2] + add[2] * w;
        if (u > 0) tmix(W[k], 0, Q, 0, W[k], 0, u); else W[k].set(Q); const op = up < 1 ? 1 - sm(k ? .30 : .44, k ? .72 : .92, up) : 0; for (let i = 0; i < 21; i++) FP[k][i] = mix(mix(mix(FF[i], P.rest[i], run * .45), P.open[i], op), FP[k][i], u); } } };
  return K; }
