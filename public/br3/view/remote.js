/* view/remote.js — чужі бійці між знімками: зберігає останні стани, малює на 0,1 с позаду сервера, плавно ховає похибку (SPEC 10.6, 11.5).
   const R = createRemote();                       час усюди — секунди матчу (тік / 30)
   R.put(id, t, x, y, z, yaw, pitch, stance 0…2, air 0|1|2, aim, act 0…7, lean −1|0|1, gun, helm, vest, bag)    стан бійця в момент t (з пакета або з M.S)
   R.still(id, t)                                   до моменту t стояв, як стояв: рух почався щойно (стоячих сервер не шле)
   R.gone(id)  R.die(id, t)  R.shot(id, t)  R.hurt(id, t)  R.clear()
   R.rows(t, dt, rows, ids, skip) → n               рядки V.rows (SPEC 11.1) у момент t; skip — свій номер (свого бійця пише predict)
   R.has(id)  R.row(id) → номер рядка | −1           чи намальовано зараз
   R.push(t, подія) і R.events(t, cb)                події чекають свого моменту: постріл видно тоді, коли видно стрільця
   Нічого не створює під час гри: кільця й черга мають сталий розмір. */
import { GUNS, HEAL, MOVE, FIST } from '../core/rules.js'; import { HAND } from '../core/guns.js'; import { stepPhase } from './bodycam.js';
const { floor, min, max, abs, sin, cos, exp, sqrt, PI } = Math, TAU = PI * 2, wrap = a => a - TAU * floor((a + PI) / TAU), KR = 12, F = 14, NP = 100;
const ACT_T = [1, 0, 0, MOVE.vault / 30, MOVE.window / 30, (HAND.pull + HAND.toss) / 30, 14 / 30, HAND.pick / 30], COCK = HAND.pull / (HAND.pull + HAND.toss), OUT = 1 - HAND.letGo / (HAND.pull + HAND.toss);     // скільки триває дія, с (перезарядка, лікування, зміна зброї — нижче); частки кидка: рука відведена й чекає · граната вилітає
export const BODY_LIFE = 3;                                                                 // тіло зникає через 3 с, лишається сумка
export function createRemote({ ahead = .15 } = {}) {
  const Q = new Float64Array(NP * KR * F), head = new Int16Array(NP).fill(-1), cnt = new Uint8Array(NP), on = new Uint8Array(NP), rowOf = new Int16Array(NP).fill(-1);
  // стан між кадрами: похибка положення, згладжені швидкість, постава, приціл, нахил, фаза кроку, дія
  const S = new Float64Array(NP * 24), dead = new Float64Array(NP).fill(-1), shotT = new Float64Array(NP).fill(-99), hurtT = new Float64Array(NP).fill(-99), stabN = new Uint8Array(NP), tossT = new Float64Array(NP).fill(-99);
  const EX = 0, EY = 1, EZ = 2, EW = 3, LX = 4, LY = 5, LZ = 6, LW = 7, VF = 8, VR = 9, PH = 10, ST = 11, AM = 12, LN = 13, ACT = 14, ACT0 = 15, SEEN = 16, LATE = 17, VX = 18, VZ = 19, OK = 20, SL = 21, NEW = 22, WAIT = .08, FULL = .2, STOP = .2;
  const NE = 512, ev = new Array(NE).fill(null), et = new Float64Array(NE); let e0 = 0, e1 = 0;
  const R = {
    put(id, t, x, y, z, yaw, pitch, stance, air, aim, act, lean, gun, helm, vest, bag) {
      if (!on[id]) { on[id] = 1; cnt[id] = 0; head[id] = -1; S.fill(0, id * 24, id * 24 + 24); S[id * 24 + ST] = stance; dead[id] = -1; } else if (cnt[id] && t <= Q[(id * KR + head[id]) * F]) return;
      const h = head[id] = (head[id] + 1) % KR, o = (id * KR + h) * F; if (cnt[id] < KR) cnt[id]++; Q[o] = t; Q[o + 1] = x; Q[o + 2] = y; Q[o + 3] = z; Q[o + 4] = yaw; Q[o + 5] = pitch; Q[o + 6] = stance; Q[o + 7] = air; Q[o + 8] = aim; Q[o + 9] = act; Q[o + 10] = lean; Q[o + 11] = gun; Q[o + 12] = helm + 4 * vest + 16 * bag; },
    still(id, t) { if (!on[id] || !cnt[id]) return; const a = (id * KR + head[id]) * F; if (t <= Q[a] + 1e-4) return; const h = head[id] = (head[id] + 1) % KR, o = (id * KR + h) * F; if (cnt[id] < KR) cnt[id]++; for (let k = 1; k < F; k++) Q[o + k] = Q[a + k]; Q[o] = t; },
    gone(id) { on[id] = 0; rowOf[id] = -1; }, die(id, t) { if (on[id]) dead[id] = t; }, shot(id, t) { shotT[id] = t; }, stab(id, t, no) { shotT[id] = t; stabN[id] = no; }, hurt(id, t) { hurtT[id] = t; },
    clear() { on.fill(0); head.fill(-1); cnt.fill(0); dead.fill(-1); rowOf.fill(-1); shotT.fill(-99); hurtT.fill(-99); e0 = e1 = 0; ev.fill(null); }, has: id => on[id] === 1, row: id => rowOf[id],
    /* остання відома точка бійця (для звуку й підписів) */
    last(id, o) { if (!cnt[id]) return false; const k = (id * KR + head[id]) * F; o.x = Q[k + 1]; o.y = Q[k + 2]; o.z = Q[k + 3]; return true; },
    push(t, e) { if ((e[0] === 110 || e[0] === 'throw') && e[1] >= 0 && e[1] < NP) tossT[e[1]] = t; if (e1 - e0 >= NE) e0++; const k = e1++ % NE; ev[k] = e; et[k] = t; }, events(t, cb) { while (e0 < e1 && et[e0 % NE] <= t + 1e-6) { const k = e0++ % NE, e = ev[k]; ev[k] = null; cb(e, et[k]); } },
    rows(t, dt, rows, ids, skip = -1) {
      let n = 0; const ke = exp(-dt / .14), kv = 1 - exp(-dt / .07);
      for (let id = 0; id < NP; id++) {
        rowOf[id] = -1; if (!on[id] || id === skip || !cnt[id]) continue; const s = id * 24; if (dead[id] >= 0 && t - dead[id] > BODY_LIFE) { on[id] = 0; continue; }
        // між якими двома станами зараз час t
        let a = -1, b = -1, b2 = -1; for (let k = 0; k < cnt[id]; k++) { const o = (id * KR + (head[id] - k + KR) % KR) * F; if (Q[o] <= t) { a = o; break; } b2 = b; b = o; }
        const o = n * 20; let x, y, z, w, p, vx = 0, vz = 0, d; if (a < 0) {                                                                       // щойно з'явився, а показуємо ще мить до того: ведемо назад за його ж швидкістю, інакше він на 0,1 с застигав би за рогом. Швидкості ще не знаємо — чекаємо другого стану (не довше WAIT: хто стоїть, того вдруге не шлють)
          if (b2 < 0 && !S[s + OK] && (S[s + NEW] += dt) < WAIT) continue; a = b; x = Q[b + 1]; y = Q[b + 2]; z = Q[b + 3]; w = Q[b + 4]; p = Q[b + 5]; d = b; if (b2 >= 0) { const T = Q[b2] - Q[b], dx = Q[b2 + 1] - Q[b + 1], dz = Q[b2 + 3] - Q[b + 3], q = min(.25, Q[b] - t); if (T < .3 && dx * dx + dz * dz < 100 * T * T) { vx = dx / T; vz = dz / T; x -= vx * q; z -= vz * q; } } if (S[s + OK] && S[s + SL] === 0) S[s + LATE] = 1; }
        else if (b >= 0) { const T = Q[b] - Q[a], u = (t - Q[a]) / T, dx = Q[b + 1] - Q[a + 1], dz = Q[b + 3] - Q[a + 3]; if (dx * dx + dz * dz > 9 * max(1, T * 4)) { x = Q[b + 1]; y = Q[b + 2]; z = Q[b + 3]; } else { x = Q[a + 1] + dx * u; y = Q[a + 2] + (Q[b + 2] - Q[a + 2]) * u; z = Q[a + 3] + dz * u; vx = dx / T; vz = dz / T; } w = Q[a + 4] + wrap(Q[b + 4] - Q[a + 4]) * u; p = Q[a + 5] + (Q[b + 5] - Q[a + 5]) * u; d = u > .5 ? b : a; }
        else { const q0 = cnt[id] > 1 ? (id * KR + (head[id] + KR - 1) % KR) * F : -1, gapT = q0 >= 0 ? max(0, Q[a] - Q[q0] - ahead) : 0, full = min(.45, FULL + gapT), far = full + STOP, lt = min(far, t - Q[a]), br = max(0, lt - full), k = 1 - br / STOP; vx = S[s + VX]; vz = S[s + VZ]; const q = lt - .5 * br * br / STOP; x = Q[a + 1] + vx * q; y = Q[a + 2]; z = Q[a + 3] + vz * q; w = Q[a + 4]; p = Q[a + 5]; d = a; S[s + SL] = k; vx *= k; vz *= k; S[s + LATE] = 1; }   // нового стану ще нема: FULL с біжить, як біг, STOP с гальмує, далі стоїть (на телефоні загублений пакет — діра 0,4 с; довше не можна: забіжить у стіну)
        if (b >= 0) { if (S[s + LATE]) { S[s + LATE] = 0; const k = S[s + SL] * dt, ex = S[s + LX] + S[s + VX] * k - x, ez = S[s + LZ] + S[s + VZ] * k - z; if (ex * ex + ez * ez < 4) { S[s + EX] = ex; S[s + EY] = S[s + LY] - y; S[s + EZ] = ez; S[s + EW] = wrap(S[s + LW] - w); } } S[s + VX] = vx; S[s + VZ] = vz; }
        S[s + EX] *= ke; S[s + EY] *= ke; S[s + EZ] *= ke; S[s + EW] *= ke; const X = x + S[s + EX], Y = y + S[s + EY], Z = z + S[s + EZ], W = w + S[s + EW]; if (!S[s + OK]) { S[s + OK] = 1; S[s + ST] = Q[d + 6]; S[s + AM] = Q[d + 8]; S[s + LN] = Q[d + 10]; } S[s + LX] = X; S[s + LY] = Y; S[s + LZ] = Z; S[s + LW] = W;
        const sn = sin(W), c = cos(W), vf = vx * sn + vz * c, vr = -vx * c + vz * sn; S[s + VF] += (vf - S[s + VF]) * kv; S[s + VR] += (vr - S[s + VR]) * kv; const sp = sqrt(S[s + VF] ** 2 + S[s + VR] ** 2), g = Q[d + 11], die = dead[id] >= 0;
        { const go = Q[d + 6] - S[s + ST], q = dt / .28; S[s + ST] += go > q ? q : go < -q ? -q : go; } { const go = Q[d + 8] - S[s + AM], q = dt * 30 / (g > 0 && GUNS[g] ? GUNS[g].ads : 8); S[s + AM] += go > q ? q : go < -q ? -q : go; } { const go = Q[d + 10] - S[s + LN], q = dt / .2; S[s + LN] += go > q ? q : go < -q ? -q : go; }
        if (!die && Q[d + 7] === 0 && sp > .2) S[s + PH] = stepPhase(S[s + PH], sp, S[s + ST], dt); const act = Q[d + 9]; if (act !== S[s + ACT]) { S[s + ACT] = act; S[s + ACT0] = Q[d]; }
        const L = act === 1 ? (g > 0 && GUNS[g] ? GUNS[g].rel / 30 : 2) : act === 2 ? HEAL.band.t / 30 : act === 6 ? (HAND.draw[g] || 14) / 30 : ACT_T[act] || 1, q = act ? max(0, t - S[s + ACT0]) / L : 0, w5 = tossT[id] - S[s + ACT0];
        // набої дробовика йдуть один за одним; бинт чи аптечка — ще невідомо, тож руки працюють, доки не скінчить; граната летить тоді, коли прийшла подія, а до того рука чекає відведена
        const at = !act ? 0 : act === 1 && g === 5 ? q - floor(q) : act === 2 ? min(.84, q) : act !== 5 ? min(1, q) : w5 > -.05 && w5 < 9 ? min(1, max(min(COCK, q), OUT + (t - tossT[id]) / L)) : min(.5, q);
        rows[o] = X; rows[o + 1] = Y; rows[o + 2] = Z; rows[o + 3] = W; rows[o + 4] = p; rows[o + 5] = die ? 0 : S[s + VF]; rows[o + 6] = die ? 0 : S[s + VR]; rows[o + 7] = S[s + PH]; rows[o + 8] = S[s + ST]; rows[o + 9] = Q[d + 7]; rows[o + 10] = act; rows[o + 11] = at;
        rows[o + 12] = g; rows[o + 13] = g === FIST.g ? stabN[id] & 1 : S[s + AM]; rows[o + 14] = S[s + LN]; rows[o + 15] = Q[d + 12]; rows[o + 16] = (id * 7 & 3) + 4 * (id % 25); rows[o + 17] = die ? max(0, t - dead[id]) : -1; rows[o + 18] = min(99, t - shotT[id]); rows[o + 19] = min(99, t - hurtT[id]); ids[n] = id; rowOf[id] = n; n++;
      } return n; } };
  return R;
}
