/* view/vaultcam.js — голова під час перелазу (вигляд від першої особи) і місце, на яке спирається ліва рука. Без DOM і THREE, без виділення пам'яті в кадрі.
   Тіло веде ядро (core/move.js, over): воно знає шлях, край і час. Тут лише голова: трохи відхиляється назад, поки рука лягає на край, присідає під поштовх, тоді подається вперед і вгору над краєм (у вікні — під рамою), хилиться до руки, падає, на землі присідає під вагою й випрямляється.
   Напрям погляду лишається за гравцем: усі кути — додаток, що вертається в нуль.
     const V = createVaultCam();   щокадру з view/bodycam.js:
     V.step(dt, st, base)  — base: звичайна висота лінзи (ступні + зріст пози);   V.on: 0 — нічого, 1 — лізе, 2 — вже на землі, вирівнюється
     V.lens(base, yaw, x, z) — x, z: місце лінзи без перелазу; V.x, V.z — додаток до місця лінзи, V.y — її висота (замість base), V.pit, V.roll — додаток до кутів, рад
     V.mark(cam, a)        — край у просторі лінзи → LEDGE (render/arms_vault.js): рука лягає на справжній край світу;  a — тангенс пів кута кадру
     V.cut()               — різкий перехід */
import { LEDGES, vaultWay } from '../core/move.js'; import { BODY } from '../core/rules.js'; import { LEDGE } from '../render/arms_vault.js';
const { sin, cos, atan2, abs, min, max, hypot, PI } = Math, D = PI / 180, cl = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t, qn = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * x * (10 - 15 * x + 6 * x * x); }, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
/* кубічна крива: значення й швидкості на краях, h — тривалість */
const her = (u, h, a, va, b, vb) => { const v = u * u, w = v * u, k = 3 * v - 2 * w; return a + (b - a) * k + (w - 2 * v + u) * h * va + (w - v) * h * vb; };
const TK = 1 / 30, NL = LEDGES.w;
/* характер: hc — очі над краєм, м; nod — кивок уперед, °; tilt — нахил до руки, °; back — голова відхиляється, поки лягає рука, lead — тоді попереду тіла, side — убік до руки, м; load — присів перед поштовхом, м; dip — присід на землі, м */
const KINDS = { 3: { hc: .52, low: .06, nod: 16, tilt: 6, back: .03, lead: .07, side: .05, load: .07, dip: .07 }, 4: { hc: .60, low: .02, nod: 17, tilt: 5.5, back: .05, lead: .11, side: .05, load: .10, dip: .08 } };
const TAIL = .34;                                                                    // скільки секунд після землі ще вирівнюється
const ROOM = .16;                                                                    // найменший просвіт голови вбік, м
const REACH = .88;                                                                   // як далеко перед лінзою рука дістає край, м

export function createVaultCam() {
  const L = new Float64Array(NL); let was = 0, lastT = 0, K = KINDS[4], t = 0, T = 1, tc = .4, tp = .15, tr = .5, h0 = 0, v0 = 0, hc = 0, mc = 0, h1 = 0, vl = 0, yL = NaN, vL = 0, seen = 0, up = 0, fall = 0, dirYaw = 0, ovx = 0, ovz = 0, kx = 0, kz = 0, nk = 10, bk = 0, ld = 0, tl = .3, cx = 0, cz = 0, hand = 1, bx = 0, bz = 0, gap = 1, gd = 0;
  /* де край: найближчий і найновіший початок перелазу з ядра; чужий боєць у мережі — без запису, тоді звичайне вікно просто перед ним */
  function find(st) { const a = LEDGES.a, m = LEDGES.n; let best = -1, bd = 1; for (let i = max(0, m - 16); i < m; i++) { const o = (i & 15) * NL; if (a[o + 9] !== st.act) continue; const d = abs(a[o] - st.x) + abs(a[o + 2] - st.z) + abs(a[o + 1] - st.y) * .5; if (d <= bd) { bd = d; best = o; } } if (best >= 0) { for (let i = 0; i < NL; i++) L[i] = a[best + i]; seen = 1; return; }
    seen = 0; const v = hypot(ovx, ovz), sy = v > .6 ? ovx / v : sin(st.yaw), cy = v > .6 ? ovz / v : cos(st.yaw), n = st.act === 4 ? 24 : 17; L[0] = st.x; L[1] = st.y; L[2] = st.z; L[3] = sy; L[4] = cy; L[5] = .75; L[6] = 1; L[7] = st.y + 1; L[8] = st.y; L[9] = st.act; L[10] = 1.5; L[11] = max(v, 2); L[12] = n; L[13] = min(2, L[11] * n * TK / 1.5); L[14] = 1; L[15] = 0; L[16] = st.stance > .5 ? 1 : 0; L[17] = .22; L[18] = L[7]; L[19] = .1; }
  /* скільки вільно над краєм на d метрах шляху */
  const roof = d => .06 + LEDGES.Y.ray(L[0] + L[3] * d, L[7] + .06, L[2] + L[4] * d, 0, 1, 0, 1, null, null);
  /* коли тіло проходить d метрів шляху */
  const when = d => { let a = 0, b = 1; for (let k = 0; k < 10; k++) { const m = (a + b) / 2; if (vaultWay(m, L[13], L[14]) * L[10] < d) a = m; else b = m; } return (a + b) / 2 * T; };
  function start(st, base) { find(st); K = KINDS[st.act] || KINDS[4]; T = L[12] * TK; const top = L[7], legs = BODY.cam[L[16] ? 1 : 0], v1 = L[10] / T; up = L[6] > L[10] - .02 ? 1 : 0; fall = L[15]; dirYaw = atan2(L[3], L[4]); gap = 1; cx = V.on ? V.x : 0; cz = V.on ? V.z : 0; kx = ovx - L[3] * L[13] * v1; kz = ovz - L[4] * L[13] * v1; t = 0; h0 = V.on ? V.y : base; v0 = cl(vL, -3.2, 3.2); hand = top - L[1] > .68 || (L[9] === 4 && h0 - top < 1.02) ? 1 : 0; ld = K.load * (L[16] ? .4 : 1) * (hand ? 1 : .4); bk = K.back + .15 * (1 - cl(L[11] / 2.2, 0, 1)); nk = K.nod + cl((h0 - top - .42) * 24, -2, 4) + 3 * (1 - cl(L[11] / 2.2, 0, 1));                      // край низько — нижче й погляд, щоб руку було видно
    
    h1 = L[8] + legs - (fall || up ? 0 : K.dip); if (fall) h1 = max(top - 1.30, L[8] + .30) + legs; tc = cl(when((up ? L[5] : (L[5] + L[6]) / 2) - .10), .32 * T, .66 * T);
    hc = max(top + K.hc - (L[16] ? .12 : 0), min(h0, h1) - K.low); if (L[9] === 4) hc = min(max(hc, top + K.hc + (h0 - top - K.hc) * .4), top + .80); if (LEDGES.Y && seen && L[9] === 4) { const r = roof(L[5] + .04), r2 = roof(min(L[6], L[5] + .5)); hc = max(top + .24, min(hc, top + min(r, r2) - ROOM)); }          // низька перемичка — нижче й голова
    if (up) hc = max(top + .62, mix(h0, h1, .5)); if (fall) hc = top + .55;
    const s1 = (hc - h0) / tc, s2 = (h1 - hc) / (T - tc); mc = !hand && s1 * s2 > 0 ? 2 / (1 / s1 + 1 / s2) : 0; vl = fall ? 9.8 * (T - tc) : up ? 0 : cl(1.4 * (hc - h1) / (T - tc), .9, 1.5);
    tp = cl(when(L[5] + L[19] + bk * .6 - REACH), .10 + .08 * (1 - cl(L[11] / 2.2, 0, 1)), .24); tl = min(tp * 2.6, tc * .8); tr = min(cl(when(L[5] + L[19] + .34), tc + .04, T), T - .06); }
  const V = { on: 0, x: 0, y: 0, z: 0, pit: 0, roll: 0, L, get t() { return t; }, get T() { return T; }, get tc() { return tc; }, get tp() { return tp; },
    cut() { V.on = 0; was = 0; yL = NaN; vL = 0; ovx = ovz = 0; LEDGE.on = 0; },
    step(dt, st, base) { bx = st.x; bz = st.z; gd = dt;
      const act = st.act === 3 || st.act === 4 ? st.act : 0, u = cl(st.actT || 0, 0, 1);
      if (act && (!was || act !== was || u < lastT - .25)) { start(st, base); V.on = 1; }
      if (!act) { const s = sin(st.yaw), c = cos(st.yaw); ovx = st.fwd * s - st.right * c; ovz = st.fwd * c + st.right * s; }
      { const y = V.on ? V.y : base; if (yL === yL && !act) vL += ((y - yL) / dt - vL) * min(1, dt * 40); yL = y; } was = act; lastT = act ? u : 0; if (!V.on) return;
      if (act) { const k = seen ? cl(u * T - TK, 0, T) : u * T; t = k > t || t === 0 ? k : t + dt * .5; } else t += dt;      // годинник — від такту ядра; останній такт і далі — свій
      if (V.on === 1 && t >= T) V.on = 2; if (t > T + TAIL) { V.on = 0; LEDGE.on = 0; } },
    /* st.y і base згладжує сторінка; тут — висота голови за власною кривою, а після землі плавно назад до base */
    lens(base, yaw, x, z) {
      const a = t - T; let y; if (t < tc) y = her(t / tc, tc, h0, v0, hc, mc); else if (a < 0) y = her((t - tc) / (T - tc), T - tc, hc, mc, h1, -vl); else if (fall) y = mix(h1 - vl * a - 4.9 * a * a, base, sm(0, .28, a)); else y = mix(L[8] + BODY.cam[L[16] ? 1 : 0], base, sm(0, .24, a)) + (up ? 0 : her(cl(a / .32, 0, 1), .32, -K.dip, -vl, 0, 0));
      const w = hand ? 1 : .45, lead = -bk * w * qn(-.02, tp + .03, t) + (bk * w + K.lead) * qn(tp - .02, tc + .12, t) - K.lead * qn(T - .24, T + .24, t), side = K.side * w * (qn(.02, tc, t) - qn(tc, T + .06, t)), c1 = 1 - qn(0, .20, t), q1 = cl(t / .30, 0, 1), j = t * (1 - q1) * (1 - q1);
      const jolt = hand ? sin(PI * cl((t - tp + .01) / .14, 0, 1)) ** 2 : 0;                       // долоня прийняла вагу
      { const q = sin(PI * cl(t / tl, 0, 1)); y -= ld * q * q; }                                    // спершу присів під поштовх, тоді вгору над краєм
      V.y = y - .012 * jolt; V.x = L[3] * lead + L[4] * side + cx * c1 + kx * j; V.z = L[4] * lead - L[3] * side + cz * c1 + kz * j;                 // убік — ліворуч від шляху: (dz, −dx)
      /* поруч стоїть стіна, рама чи бочка — голова лишається ближче до осі тіла: до твердого не менш як ROOM */
      { const Q = LEDGES.Y, tx = x + V.x - bx, tz = z + V.z - bz, l = hypot(tx, tz); let g = 1; if (Q && seen && l > .01) { const d = Q.ray(bx, V.y, bz, tx / l, 0, tz / l, l + ROOM, null, null); if (d < l + ROOM) g = cl((d - ROOM) / l, 0, 1); } gap = g < gap ? g : gap + (g - gap) * min(1, gd * 9); const q = 1 - (1 - gap) * (1 - sm(T, T + TAIL, t)); V.x = tx * q + bx - x; V.z = tz * q + bz - z; }
      const nod = (nk * (qn(-.03, tp + .02, t) - .5 * qn(tp + .05, tc + .10, t) - .5 * qn(tc, T - .04, t))) * w + (fall ? 0 : 3.2 * (qn(T - .04, T + .08, t) - qn(T + .07, T + TAIL, t))), tilt = .7 * jolt + K.tilt * w * (qn(.02, tc * .9, t) - qn(tc, T + .04, t)) - 1.4 * (qn(T - .05, T + .08, t) - qn(T + .08, T + TAIL, t)), d = yaw - dirYaw, q = cos(d), s = sin(d);
      V.pit = -(nod * q + tilt * s) * D; V.roll = (tilt * q - nod * s) * D; },
    /* край у просторі лінзи: X праворуч, Y уперед, Z угору. Пальці — уздовж шляху, трохи всередину; долоня — на верхній площині */
    mark(cam, a) {
      const E = LEDGE; E.on = V.on; E.n++; E.t = t; E.T = T; E.tc = tc; E.tp = tp; E.tr = tr; E.kind = L[9]; E.hand = hand; E.v = L[11]; E.fall = fall; E.a = a; if (!V.on) return;
      const dx = L[3], dz = L[4], f = L[5] + L[19], px = L[0] + dx * f + dz * L[17] - cam.x, py = L[18] - cam.y, pz = L[2] + dz * f - dx * L[17] - cam.z, sy = sin(cam.yaw), cy = cos(cam.yaw), sp = sin(cam.pitch), cp = cos(cam.pitch), sr = sin(cam.roll), cr = cos(cam.roll);
      /* осі камери: F уперед, R праворуч, U угору (з креном) */
      const Fx = sy * cp, Fy = sp, Fz = cy * cp, ax = -cy, az = sy, bx = -sy * sp, by = cp, bz = -cy * sp, Rx = ax * cr + bx * sr, Ry = by * sr, Rz = az * cr + bz * sr, Ux = bx * cr - ax * sr, Uy = by * cr, Uz = bz * cr - az * sr;
      E.x = px * Rx + py * Ry + pz * Rz; E.y = px * Fx + py * Fy + pz * Fz; E.z = px * Ux + py * Uy + pz * Uz;
      const an = -8 * D, ca = cos(an), sa = sin(an), gx = dx * ca + dz * sa, gz = dz * ca - dx * sa;                       // пальці: + ліворуч, − праворуч від шляху
      E.fx = gx * Rx + gz * Rz; E.fy = gx * Fx + gz * Fz; E.fz = gx * Ux + gz * Uz; E.ux = Ry; E.uy = Fy; E.uz = Uy; } };
  return V;
}
