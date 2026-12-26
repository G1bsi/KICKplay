/* ══════════════════════════════════════════════════════════════
   build/yard.js — двір, поле й узбіччя: паркани, мури, камені, колоди, солома, дрова, колодязь, лави, стовпи. Без DOM і без THREE.
   Кожна функція: (k: Kit, l: рівень 0…3, v: варіант) → малює в k модель у метрах: y = 0 — земля, +z — перед, x — вздовж паркану.
   Межі тіла беремо з KIND (core/world.js), тож намальоване й перешкода — одні й ті самі числа.
   ══════════════════════════════════════════════════════════════ */
import { KIND } from '../core/world.js';
import { rockToKit } from './rocks.js';
import { Kit, rng, lerp, sm, cl, TAU, noise3, fbm, field, voronoi, inset, rrect, circ, curve, lin, nrm, add, sub, cross, len, FACE } from './propkit.js';
const { sin, cos, PI, abs, min, max, sqrt, floor } = Math, D2 = PI / 180;

/* ───────── штахетник: рейки позаду, штахети спереду; miss — скільки бракує ───────── */
const TOP = [w => [[-w, 1.10], [-w, 0], [w, 0], [w, 1.10], [0, 1.145]], w => [[-w, 1.10], [-w, 0], [w, 0], [w, 1.10], [w * .55, 1.135], [0, 1.147], [-w * .55, 1.135]], w => [[-w, 1.09], [-w, 0], [w, 0], [w, 1.14]]];
/* стулка воріт, розчинена до паркану: завіса на початку координат, полотно йде вздовж +x. v 0 хвіртка 1,3 м зі штахет, 1 — половина воріт 1,75 м із дощок.   Навхрест нічого не прибито. */
export function leaf(k, l, v) {
  const W = v ? 1.75 : 1.30, H = v ? 1.42 : 1.12, n = v ? 12 : 9, p = W / n; k.m('wood').wear(.15); for (const y of v ? [.32, 1.22] : [.32, .92]) k.box(W / 2 + .02, y, -.026, W / 2, .036, .018, l ? 0 : .003, { g: 'x' }); if (v) for (const x of [.07, W - .05]) k.box(x, .77, -.026, .04, .45, .016, l ? 0 : .003, { g: 'y' });
  k.m('wood_p'); for (let i = 0; i < n; i++) { const w = v ? p / 2 - .004 : p * .34, h = H - .10 + k.s(.012); k.wear(k.r(.05, .35)); k.in(.02 + p * (i + .5), .09, .001 + (i & 1) * .0016, 0, 0, k.s(.4) * D2, () => l > 1 ? k.box(0, h / 2, 0, w, h / 2, .009, 0, { g: 'y', skip: FACE.py | FACE.ny }) : v ? k.plank(h, w * 2, .019, { n: 1, brk: 0 }) : k.prism(TOP[1](w).map(q => [q[0], q[1] * h / 1.12]), 0, .018, l ? 0 : .003, {})); }
  if (l > 1) return; k.m('iron').wear(.3); for (const y of v ? [.32, 1.22] : [.32, .92]) { k.box(.20, y, .0215, .22, .020, .0022, 0, { g: 'x', skip: FACE.nz }); k.rod([-.012, y - .045, .012], [-.012, y + .045, .012], .012, l ? 5 : 8); if (!l) for (const x of [.10, .22, .36]) k.box(x, y, .0245, .008, .008, .003, .002); } k.box(W - .02, v ? .80 : .86, .024, .06, .020, .006, l ? 0 : .003); if (!l) k.rod([W - .05, (v ? .80 : .86) + .005, .03], [W - .05, (v ? .80 : .86) + .055, .034], .006, 6);
}
export function picket(k, l, v, miss = .03, mat = 'wood_p') {
  const st = TOP[v % 3], n = [19, 17, 21][v % 3], p = 2.5 / n, w = p * [.36, .33, .38][v % 3];
  if (l === 3) { k.m(mat).wear(.2); k.box(0, .60, .006, 1.25, .54, .010, 0, { g: 'y', skip: FACE.px | FACE.nx }); return; }
  k.m(mat); for (const y of [.30, .91]) { k.wear(.1); k.in(0, y + k.s(.012), -.017, 0, 0, k.s(.5) * D2, () => k.box(0, 0, 0, 1.25, .032, .016, l ? 0 : .003, { g: 'x', skip: l > 1 ? FACE.py | FACE.ny : 0 })); }
  const step = l === 2 ? 2 : 1, ww = l === 2 ? w * 1.9 : w; for (let i = 0; i < n; i += step) { if (k.R() < miss) { k.r(); continue; } const x = -1.25 + p * (i + (step > 1 ? 1 : .5)), hang = miss > .1 && k.R() < .12, a = hang ? k.s(16) : k.s(1.1), dy = k.s(.016), cut = miss > .1 && k.R() < .14 ? k.r(.25, .6) : 0; k.wear(k.r(.32)).dirt(0);
    k.in(x, .055 + dy, hang ? .0045 : (i & 1) * .0015, 0, k.s(.6) * D2, a * D2, () => { if (l === 2) k.box(0, .56, .009, ww, .565, .009, 0, { g: 'y', skip: FACE.py | FACE.ny | FACE.px | FACE.nx }); else if (cut) k.plank(1.1 - cut, w * 2, .018, { n: 1, brk: .09 }); else k.prism(st(ww), 0, .018, l ? 0 : .0035, { skip: 0 }); if (!l && !cut) { k.m('iron'); for (const y of [.25, .86]) for (const q of [-.4, .4]) k.box(q * w, y - dy, .0185, .004, .004, .0012, 0, { skip: FACE.nz }); k.m(mat); } }); }
}
/* глухий паркан із широких дощок упритул, сірий від часу */
export function boards(k, l, v) {
  const n = [17, 15, 19][v % 3], p = 2.5 / n, w = p * .5; k.m('wood'); if (l === 3) { k.box(0, .60, .006, 1.25, .585, .010, 0, { g: 'y', skip: FACE.px | FACE.nx }); return; }
  for (const y of [.26, .92]) { k.m('wood_d'); k.in(0, y, -.017, 0, 0, k.s(.4) * D2, () => k.box(0, 0, 0, 1.25, .038, .016, l ? 0 : .004, { g: 'x', skip: l > 1 ? FACE.py | FACE.ny : 0 })); } k.m('wood');
  for (let i = 0; i < n; i++) { const x = -1.25 + p * (i + .5), h = 1.16 + k.s(.028), gap = k.r(.001, .007), lean = k.s(.45); if (l === 2) { if (i % 2) continue; k.box(x + p / 2, .03 + h / 2, .009, p - .004, h / 2, .009, 0, { g: 'y', skip: FACE.py | FACE.ny | FACE.px | FACE.nx }); continue; } if (v === 1 && i === 9) { k.r(); continue; } k.wear(k.r(.25)); const brk = k.R() < .10 ? k.r(.05, .13) : 0;
    k.in(x, .025, .0, 0, 0, lean * D2, () => { if (brk && !l) k.plank(h, (w - gap) * 2, .02, { n: 1, brk }); else k.box(0, h / 2, .010 + (i & 1) * .0016, w - gap, h / 2, .010, l ? 0 : .003, { g: 'y', end: 'end' }); if (!l) { k.m('iron'); for (const y of [.24, .90]) for (const q of [-.55, .55]) k.box(q * w, y, .0205, .0045, .0045, .0012, 0, { skip: FACE.nz }); k.m('wood'); } }); }
}
/* загорожа для худоби: дві-три жердини */
export function rails(k, l, v) {
  const Y = v === 1 ? [.42, 1.02] : v === 2 ? [.34, .70, 1.06] : [.48, 1.06], n = l > 1 ? 4 : l ? 6 : 9; for (const [i, y] of Y.entries()) { const r = .034 + k.r(.008), dr = v === 2 && i === 1 ? .30 : k.s(.03); if (v === 1) { k.m('wood').wear(.3); k.in(0, y, .012, 0, 0, k.s(.7) * D2, () => k.box(0, 0, 0, 1.25, .055, .013, l ? 0 : .003, { g: 'x', end: 'end' })); continue; }
    k.m('bark'); const L = []; for (let j = 0; j <= (l ? 2 : 5); j++) { const t = j / (l ? 2 : 5); L.push([-1.25 + 2.5 * t, y + (v === 2 && i === 1 ? -dr * sm(.3, 1, t) * 1.0 : k.s(l ? .004 : .010)), .028 + k.s(l ? .003 : .008)]); } k.m(k.R() < .5 ? 'bark' : 'wood_d').wear(.35).tube(L, t => r * (1.08 - .22 * t), n, { cap: l > 1 ? 0 : 1, end: 'end', up: [0, 0, 1] }); }
}
/* стовпчик паркану: квадратний, круглий, бетонний */
export function post(k, l, v) {
  if (v === 2) { k.m('concrete').dirt(.1); k.box(0, .55, 0, .055, .70, .055, l ? 0 : .010, { tx: .86, tz: .86 }); return; }
  if (v === 1) { k.m('bark').wear(.6).tube([[0, -.15, 0], [k.s(.012), .6, k.s(.012)], [k.s(.018), 1.27, k.s(.018)]], t => .062 - .006 * t, l > 1 ? 5 : l ? 7 : 12, { cap: [0, 1], end: 'end' }); return; }
  k.m('wood_d').wear(.25); const h = 1.24, a = .046; k.hexa([[-a, -.15, -a], [a, -.15, -a], [-a, h - .03, -a], [a, h, -a], [-a, -.15, a], [a, -.15, a], [-a, h - .03, a], [a, h, a]], l ? 0 : .006, { g: 'y', end: 'end' });
}
export const gatePost = (k, l, v) => { k.m(v & 1 ? 'wood_d' : 'concrete').wear(.3); const h = 1.6; k.box(0, h / 2 - .1, 0, .10, h / 2 + .1, .10, l ? 0 : .012, { g: 'y', end: v & 1 ? 'end' : 'concrete' }); if (l < 2) { k.m(v & 1 ? 'zinc' : 'concrete'); k.box(0, h + .012, 0, .125, .02, .125, .004); k.m('iron'); for (const y of [.35, 1.25]) { k.box(.118, y, .02, .022, .018, .012, .002); k.rod([.135, y - .05, .02], [.135, y + .05, .02], .009, 6); } } };

/* ───────── бетонна огорожа: плита з кесонами між черевиками ───────── */
export function panelConcrete(k, l, v) {
  k.m('concrete'); const a = 1.485, h = 2.185, t = .062; if (l >= 2) { k.wear(.05); k.box(0, h / 2 - .06, 0, a, h / 2 + .06, t + .008, 0, { skip: FACE.ny }); if (l === 2) { k.m('concrete'); k.box(0, .02, 0, a - .004, .07, .10, 0); } return; }
  k.box(0, h / 2 - .06, 0, a, h / 2 + .06, t - .022, l ? 0 : .008);                                              // тіло плити
  // рамка й ребра з двох боків, між ними — неглибокі скошені кесони
  const nx = 4, ny = 3, x0 = -a, y0 = .10, W = 2 * a, H = h - y0 - .02, br = .055, cw = (W - br * (nx + 1)) / nx, ch = (H - br * (ny + 1)) / ny, hole = v === 1 ? 5 : v === 2 ? 11 : -1;
  for (const s of [1, -1]) k.fr([0, 0, 0], [s, 0, 0], [0, 1, 0], [0, 0, s], () => { const z0 = t - .022, z1 = t + .012; k.piece();
    for (let i = 0; i <= nx; i++) { const x = x0 + i * (cw + br); k.box(x + br / 2, y0 + H / 2, (z0 + z1) / 2, br / 2, H / 2 - .003, (z1 - z0) / 2, l ? 0 : .009, { keep: 1, skip: FACE.nz }); } for (let j = 0; j <= ny; j++) { const y = y0 + j * (ch + br); k.box(0, y + br / 2, (z0 + z1) / 2 - .003, a - .003, br / 2, (z1 - z0) / 2, l ? 0 : .009, { keep: 1, skip: FACE.nz }); }
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = x0 + br + i * (cw + br), y = y0 + br + j * (ch + br), q = .052, A = [[x, y, z1 - .004], [x + cw, y, z1 - .004], [x + cw, y + ch, z1 - .004], [x, y + ch, z1 - .004]], B = [[x + q, y + q, z0 + .001], [x + cw - q, y + q, z0 + .001], [x + cw - q, y + ch - q, z0 + .001], [x + q, y + ch - q, z0 + .001]]; for (let e = 0; e < 4; e++) k.strip([A[e], A[(e + 1) % 4]], [B[e], B[(e + 1) % 4]], { keep: 1 }); } });
  if (!l) { k.m('rust'); for (const x of [-.75, .75]) { k.tube(curve([[x - .07, h - .02, 0], [x - .065, h + .045, 0], [x, h + .062, 0], [x + .065, h + .045, 0], [x + .07, h - .02, 0]], 3), .008, 6); } }   // петлі, за які плиту ставив кран
}
export const boot = (k, l) => { k.m('concrete').dirt(.35); k.box(0, .0, 0, .26, .10, .19, l ? 0 : .02, { tx: .8, tz: .75 }); };   // бетонний черевик на стику плит, майже весь у землі

/* ───────── мур із польового каменю насухо ───────── */
function stoneFace(k, l, x0, x1, y0, y1, seed, dz = .045) {
  const R = rng(seed), pts = []; let y = y0; const rows = []; while (y < y1 - .04) { const h = lerp(.185, .095, (y - y0) / (y1 - y0)) * (.72 + .85 * R()); rows.push([y, min(y1, y + h)]); y += h; } if (rows.length > 1 && rows[rows.length - 1][1] - rows[rows.length - 1][0] < .07) { rows[rows.length - 2][1] = y1; rows.pop(); }
  for (const [a, b] of rows) { let x = x0 - R() * .1; while (x < x1) { const w = max(.09, (b - a) * (1.7 + 2.7 * R() ** 1.4)), m = (a + b) / 2 + (R() - .5) * (b - a) * .30, X = x + w / 2 + (R() - .5) * .03; if (b - a > .11 && R() < .22) pts.push([X - .01, m - (b - a) * .24], [X + .012, m + (b - a) * .24]); else pts.push([X, m]); x += w; } } const C = voronoi(pts, x0, y0, x1, y1, 1.95), g = .0035;
  for (const P of C) { if (P.length < 3) continue; { const q = R(); k.m(q < .20 ? 'stone_w' : q < .34 ? 'rock' : 'stone').wear(R() * .10).dirt(.05 + R() * .18).piece(); } const sz = sqrt(abs(P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2)), ks = min(1, sz / .16), A = inset(P, g * ks), B = inset(P, (g + .009) * ks), E = inset(P, (g + .030) * ks);
    const z = (R() - .5) * .046, cx = P.reduce((s, p) => s + p[0], 0) / P.length, cy = P.reduce((s, p) => s + p[1], 0) / P.length, tx = (R() - .5) * .20, ty = (R() - .5) * .26, m = P.length, Z = (p, d) => z + d + (p[0] - cx) * tx + (p[1] - cy) * ty, n0 = i => { const a = P[(i + m - 1) % m], b = P[(i + 1) % m]; return nrm([b[1] - a[1], -(b[0] - a[0]), 0]); };
    const ring = (Q, d, nz) => Q.map((p, i) => { const n = n0(i); return k.v(p[0], p[1], Z(p, d), n[0] * (1 - nz), n[1] * (1 - nz), nz, p[0], p[1]); }), r0 = ring(A, -dz, .02), r1 = ring(l ? B : A, l ? 0 : -.022, l ? .7 : .30), r2 = l ? null : ring(B, -.004, .72), r3 = l ? null : ring(E, .004, .97); const L = l ? [r0, r1] : [r0, r1, r2, r3]; for (let q = 0; q + 1 < L.length; q++) for (let i = 0; i < m; i++) { const j = (i + 1) % m; k.q(L[q][i], L[q][j], L[q + 1][j], L[q + 1][i]); } const T = L[L.length - 1]; for (let i = 1; i + 1 < m; i++) k.t(T[0], T[i], T[i + 1]); }
}
export function wallStone(k, l, v) {
  const a = 1.497, h = 1.09, t = .225; if (l >= 2) { k.m('stone'); const n = l === 3 ? 1 : 5, b = k.nv, i0 = k.ni, X = lin(-a, a, n), Y = X.map(() => 1.19 + k.s(.03)); for (let i = 0; i < n; i++) k.hexa([[X[i], -.12, -t], [X[i + 1], -.12, -t], [X[i], Y[i], -t + .02], [X[i + 1], Y[i + 1], -t + .02], [X[i], -.12, t], [X[i + 1], -.12, t], [X[i], Y[i], t - .02], [X[i + 1], Y[i + 1], t - .02]], 0, { keep: i > 0, skip: FACE.ny | (i ? FACE.nx : 0) | (i < n - 1 ? FACE.px : 0) }); return; }
  k.m('soil').wear(0).dirt(.3); k.box(0, h / 2 - .05, 0, a - .030, h / 2 + .05, t - .030, 0, { skip: FACE.ny });
  for (const [s, sd] of [[1, 11 + v * 7], [-1, 57 + v * 13]]) k.fr([0, 0, t * s], [s, 0, 0], [0, 1, 0], [0, 0, s], () => stoneFace(k, l, -a, a, -.10, h, sd)); for (const s of [1, -1]) k.fr([s * a, 0, 0], [0, 0, -s], [0, 1, 0], [s, 0, 0], () => stoneFace(k, l, -t + .01, t - .01, -.10, h, 91 + v * 5 + s));
  // пласкі камені зверху
  let x = -a; while (x < a - .05) { const w = min(k.r(.22, .44), a - x), hh = k.r(.085, .115), y = h + hh / 2 - .012; k.m(k.R() < .3 ? 'stone_w' : 'stone'); if (a - x - w < .12) { k.in(x + (a - x) / 2, y, 0, k.s(3) * D2, 0, 0, () => k.box(0, 0, 0, (a - x) / 2 - .004, hh / 2, t + .012, l ? 0 : .022, { j: l ? .008 : .014 })); break; } k.in(x + w / 2, y, k.s(.012), k.s(4) * D2, k.s(2) * D2, k.s(2.5) * D2, () => k.box(0, 0, 0, w / 2 - .004, hh / 2, t + .008 + k.s(.012), l ? 0 : .022, { j: l ? .008 : .016 })); x += w; }
}
/* руїна цегляної стіни: рваний верхній ряд, рештки тиньку */
export function wallBrick(k, l, v) {
  const a = 1.5, t = .235, H = 1.12, bw = .255, bh = .0775; k.m('brick'); k.piece(); k.uo = 0; k.vo = 0; const uv = { keep: 1 }; if (l >= 2) { k.box(0, H / 2 - .02, 0, a, H / 2 + .06, t, 0, { ...uv, skip: FACE.ny }); return; }
  k.box(0, H / 2 - .06, 0, a, H / 2 + .06, t, l ? 0 : .006, { ...uv, skip: FACE.ny }); for (let i = 0; i < 12; i++) for (const z of [-1, 1]) { if (k.R() < .38) continue; const x = -a + bw * (i + .5) - .03; if (x > a - .12) continue; k.in(x, H + bh / 2 - .002, z * .118, k.s(5) * D2, 0, k.s(2) * D2, () => k.box(0, 0, 0, .121, .034, .112, l ? 0 : .006, {})); }
  if (!l) for (const s of [1, -1]) k.fr([0, 0, s * t], [s, 0, 0], [0, 1, 0], [0, 0, s], () => { for (let q = 0; q < 2; q++) { const cx = k.s(1.0), cy = k.r(.35, .8), P = Array.from({ length: 13 }, (_, i) => { const an = i / 13 * TAU, r = k.r(.18, .42); return [cl(cx + cos(an) * r * 1.35, -a + .01, a - .01), cl(cy + sin(an) * r * .8, .02, H - .02)]; }); k.m('white').wear(.3).prism(P, -.01, .013 + q * .004, .004, { skip: 2 }); } });
}

/* ───────── камені ─────────
   Валун — перетин площин зі згладженими ребрами (як у відколотого льодовиком граніту). rockShape(вид, різновид) → r(d): відстань поверхні від осередку [0, C, 0] у напрямку d.
   Колізія того самого каменя — KIND[7|8].vars: шари з 1–3 коробок чи циліндрів, підібрані під цю форму (scratchpad work/props/fit.mjs); розбіжність перевіряє tools/br3_test_props.mjs */
/* каміння: шість вивітрених брил із build/rocks.js (4 рівні); колізія — ROCK_SOLIDS звідти ж, переписана в core/solids.js */
export function rock(k, l, v, kind) { rockToKit(k, kind, v, l); }
