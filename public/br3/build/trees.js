/* ══════════════════════════════════════════════════════════════
   build/trees.js — дерева й чагарі з коду. Без DOM і без THREE: node і браузер, те саме зерно → те саме дерево.
     makePlant(kind, variant, level) → { position, normal, uv, color, wind, layer, index, wood, tris, trunk:{r,h}, box, card }
   kind:    pine birch oak poplar apple dead sapling | bush_a bush_b bush_c hedge   (пні, колоди, тюки — build/yard.js)
   variant: 0…2;  level: 0 — 3100…4900 трикутників (до 12 м), 1 — 780…1450, 2 — 160…370 (чагарі й молодняк — до 700)
   Подивитись: node tools/br3_trees_preview.mjs out.png trees 0 0,1,2 — аркуш без браузера за 2 с. Низ стовбурів — таблиця FOOT.
     position, normal  Float32 ×3 (y угору, z на південь, корінь у (0,0,0), дерево заглиблене на 0,3 м)
     uv      Float32 ×2, v росте ВНИЗ картинки (завантажувати з flipY = false)
     color   Uint8 ×4: rgb — відтінок (128 = ×1), a — запечене затінення кроною (255 = відкрите небо)
     wind    Uint8 ×4: x — розмах гілки, y — фаза, z — тремтіння листка, w — випадкове число пучка (для плавної зміни рівнів)
     layer   Uint8: номер матеріалу (LAYER нижче); index: спершу дерево (wood індексів), далі листя
   Нормалі листя вигнуті назовні крони, тож крона світиться як один об'єм; форму листка дає картинка нормалей.
   ══════════════════════════════════════════════════════════════ */
export const LAYER = { bark_pine: 0, bark_birch: 1, bark_oak: 2, leaf: 3, cut: 4, straw: 5 };
// клітинки атласа leaf_c / leaf_n: u0 v0 u1 v1 (обрізано по листю), u осі кріплення, метрів на всю ширину атласа — друкує blender/br3_tex_nature.py (atlas.json)
const RAW = {"pine_a": [0.00245, 0.02005, 0.2474, 0.25, 0.125, 3.61133], "pine_b": [0.26015, 0.00243, 0.49645, 0.25, 0.375, 3.33333], "oak_a": [0.52268, 0.00225, 0.74436, 0.25, 0.625, 4.25009], "oak_b": [0.75582, 0.02689, 0.99666, 0.25, 0.875, 4.48854], "birch_a": [0.01568, 0.25264, 0.24343, 0.625, 0.125, 3.34591], "birch_b": [0.25306, 0.25548, 0.4723, 0.625, 0.375, 3.16667], "bush_a": [0.51276, 0.25283, 0.73592, 0.5, 0.625, 1.9426], "bush_b": [0.7525, 0.26774, 0.97553, 0.5, 0.875, 2.33333], "litter": [0.50654, 0.50337, 0.61614, 0.625, 0.5625, 2.69154], "rosette": [0.63735, 0.50228, 0.74501, 0.625, 0.6875, 2.48203], "clover": [0.75734, 0.50632, 0.86677, 0.625, 0.8125, 2.0604], "cones": [0.87834, 0.51777, 0.98605, 0.625, 0.9375, 2.24206], "dead": [0.00511, 0.70761, 0.24675, 1.0, 0.125, 2.86036], "stalks": [0.25365, 0.72903, 0.49708, 1.0, 0.375, 2.74222], "fern": [0.50648, 0.62982, 0.61745, 1.0, 0.5625, 2.36477], "nettle": [0.62941, 0.65933, 0.74666, 1.0, 0.6875, 2.75087], "wheat": [0.7574, 0.72476, 0.87227, 1.0, 0.8125, 2.9187], "reed": [0.88058, 0.68941, 0.99387, 1.0, 0.9375, 6.35673]};
export const ATLAS = {}; for (const k in RAW) { const [u0, v0, u1, v1, uc, m] = RAW[k]; ATLAS[k] = { u0, v0, u1, v1, x0: (u0 - uc) * m, x1: (u1 - uc) * m, h: (v1 - v0) * m }; }
for (const [k, q, cut] of [['birch_c', 'birch_a', .19], ['birch_d', 'birch_b', .23]]) { const A = ATLAS[q], v1 = A.v1 - (A.v1 - A.v0) * cut; ATLAS[k] = { ...A, v1, h: A.h * (1 - cut) }; }   // бахрома: верх пучка берези без вузької основи — низ розпадається на окремі пасма, а не на «перо»   // x0…x1 — праворуч і ліворуч від кріплення, h — висота, м

/* ───────── числа ───────── */
const TAU = Math.PI * 2, GA = 2.399963;
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const cl = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]), nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const sph = R => { const y = R() * 2 - 1, a = R() * TAU, r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)]; };
const curve = (x, X, Y) => { let i = 1; while (i < X.length - 1 && x > X[i]) i++; return lerp(Y[i - 1], Y[i], cl((x - X[i - 1]) / (X[i] - X[i - 1]), 0, 1)); };
const perp = d => nrm(Math.abs(d[1]) < .9 ? cross([0, 1, 0], d) : cross([1, 0, 0], d));

/* ───────── кістяк: гілки (ламані з товщиною) і пучки листя ───────── */
const skel = (kind, v, o) => ({ kind, v, br: [], cl: [], bark: LAYER.bark_oak, ...o });
// ламана: n відрізків довжиною L разом; хитання jit, потяг trop(t) → вектор
function grow(R, p, d, L, n, jit, trop) { const P = [p]; let w = [0, 0, 0]; d = nrm(d); for (let i = 0; i < n; i++) { const t = (i + .5) / n, q = sph(R); w = [w[0] * .55 + q[0] * jit, w[1] * .55 + q[1] * jit, w[2] * .55 + q[2] * jit]; d = nrm(add(add(d, w), trop ? trop(t) : [0, 0, 0], 1 / n)); P.push(add(P[i], d, L / n)); } return P; }
function branch(S, P, par, at, lev, o = {}) { const b = { P, par, at, lev, dead: false, ph: 0, ...o }; b.L = 0; for (let i = 1; i < P.length; i++) b.L += len(add(P[i], P[i - 1], -1)); b.i = S.br.length; S.br.push(b); return b; }
function on(b, s) { const n = b.P.length - 1, q = cl(s, 0, 1) * n, i = Math.min(q | 0, n - 1), f = q - i; return { p: mix3(b.P[i], b.P[i + 1], f), d: nrm(add(b.P[i + 1], b.P[i], -1)) }; }
const leafAt = (S, b, s, d, n, size, cell, o = {}) => { S.cl.push({ p: on(b, s).p, d: nrm(d), n, k: size, cell, b: b.i, at: s, tint: [1, 1, 1], ph: b.ph, bend: .45, g: [0, -1, 0], ...o }); };
/* правило труб: переріз гілки = сума перерізів усього, що вона несе. R0 — радіус стовбура, e — степінь, tip — радіус кінчиків */
function pipe(S, R0, e = 2, tip = .006, tp = .5) {
  for (const b of S.br) b.A = new Float64Array(b.P.length).fill(.35); const put = (b, s, a) => { const n = b.P.length - 1; for (let i = 0; i <= n; i++) if (i / n <= s + 1e-6) b.A[i] += a; };
  for (const c of S.cl) if (!S.br[c.b].dead) put(S.br[c.b], c.at, c.k * c.k); for (let i = S.br.length - 1; i > 0; i--) { const b = S.br[i]; if (b.dead) continue; put(S.br[b.par], b.at, b.A[0]); }
  S.R0 = R0; const A0 = S.br[0].A[0]; for (const b of S.br) { if (b.r) continue; const n = b.P.length - 1; b.r = Array.from(b.A, (a, i) => { const s = i / n, r = R0 * Math.pow(a / A0, 1 / e); return b.i ? Math.max(tip * .7, r * (1 - .45 * s * s) + (s < .001 ? r * .28 : 0)) : Math.max(tip, r * (1 - .30 * sm(0, .55, s))); }); }
  if (S.H > 3.5 && S.kind !== 'sapling') { const T = S.br[0]; T.r = T.r.map((r, i) => Math.min(r, R0 * Math.pow(Math.max(0, 1 - i / (T.r.length - 1) * .985), tp))); const q = 1.1 / T.L * (T.r.length - 1), k = Math.min(q | 0, T.r.length - 2), f = R0 / lerp(T.r[k], T.r[k + 1], q - k); T.r = T.r.map(r => r * f); }   // на висоті 1,1 м стовбур точно такий, як перешкода в core/world.js
  // дитина не товща за матір у місці кріплення
  for (const b of S.br) if (b.i && !b.dead) { const m = S.br[b.par], n = m.P.length - 1, q = b.at * n, i = Math.min(q | 0, n - 1), rm = lerp(m.r[i], m.r[i + 1], q - i) * .82; if (b.r[0] > rm) { const k = rm / b.r[0]; b.r = b.r.map(r => Math.max(tip * .7, r * k)); } }
}
function trunk(S, R, { H, n, jit = .02, lean = .04, y0 = -.3, s = null }) { const a = R() * TAU, P = grow(R, [0, 0, 0], [Math.sin(lean) * Math.cos(a), 1, Math.sin(lean) * Math.sin(a)], H, n, jit, () => [0, .55, 0]); const b = branch(S, P, -1, 0, 0); return b; }
const pol = (th, az) => [Math.sin(th) * Math.cos(az), Math.cos(th), Math.sin(th) * Math.sin(az)];

/* ───────── породи ───────── */
function pine(v, R) {
  const q = v % 3, H = [17.4, 15.2, 18.6][q], cb = [.52, .40, .58][q], W = [2.85, 3.0, 2.7][q], S = skel('pine', v, { H, bark: LAYER.bark_pine, cb: cb * H }), T = trunk(S, R, { H, n: 15, jit: .014, lean: .01 + .02 * R() }), az0 = R() * TAU; let az = R() * TAU, y = cb * H;
  const pads = (b, s0, k, dens) => {   // лапи по боках і на кінці
    const m = Math.max(2, Math.round(b.L * (1 - s0) / dens)); for (let i = 0; i < m; i++) { const s = s0 + (1 - s0) * (i + .7) / m, o = on(b, s), sd = nrm(cross(o.d, [0, 1, 0])), a = i === m - 1 ? 0 : ((i & 1) ? 1 : -1) * (.75 + .5 * R()), d = add(add(o.d, sd, a * (1.15 - .4 * s)), [0, 1, 0], .22 + .40 * R()), f = nrm(add([0, .75, 0], sph(R), 1.15)), g = .92 + .22 * R(), br = .84 + .30 * R(); leafAt(S, b, s, d, f, k * (1.06 - .18 * s) * (.88 + .28 * R()), R() < .5 ? 'pine_a' : 'pine_b', { g: [0, 1, 0], bend: .30, tint: [br * g, br, br * (1.06 - .12 * R())], flip: R() < .5 }); }
  };
  while (y < H * .985) {
    const t = (y / H - cb) / (1 - cb), pr = curve(t, [0, .12, .34, .58, .80, .93, 1], [.42, .80, 1, .90, .68, .46, .24]), m = 3 + (R() * 1.9 | 0); az += .6 + R();
    for (let k = 0; k < m; k++) {
      az += TAU / m + .45 * (R() - .5); if (R() < .13 && t < .8) continue; const L = W * pr * (.60 + .55 * R()) * (1 + .24 * Math.cos(az - az0)), th = lerp(1.70, .55, Math.pow(t, .9)) + .26 * (R() - .5), at = cl((y + .25 * (R() - .5)) / H, .05, .985), o = on(T, at), P = grow(R, o.p, pol(th, az), L, 6, .075, s => s < .45 ? [0, -.45 * (1 - t), 0] : [0, .85 + .25 * R(), 0]), b = branch(S, P, 0, at, 1, { ph: R() });
      const ns = L > 1.5 ? Math.round(L * 1.15) : 0; let sd = R() < .5 ? 1 : -1;
      for (let j = 0; j < ns; j++) { const s = .34 + .46 * (j + .5 * R()) / ns; sd = -sd; const c = on(b, s), h = nrm(cross(c.d, [0, 1, 0])), l = (1 - s) * L * .62 + .22 + .18 * R(), Q = grow(R, c.p, add(add(c.d, h, sd * (.95 + .4 * R())), [0, 1, 0], .10 + .3 * R()), l, 3, .10, () => [0, .7, 0]), e = branch(S, Q, b.i, s, 2, { ph: b.ph + .13 * j }); pads(e, .30, .98, .34); }
      pads(b, ns ? .62 : .34, 1.0, .29);
    }
    y += lerp(.62, .34, t) * (.8 + .4 * R());
  }
  leafAt(S, T, .985, [0, 1, 0], sph(R), .8, 'pine_a', { bend: .1 }); leafAt(S, T, .97, [.3, 1, .2], sph(R), .75, 'pine_b', { bend: .1 }); leafAt(S, T, .955, [-.35, 1, -.2], sph(R), .8, 'pine_a', { bend: .1 });
  for (let y2 = .14 * H; y2 < cb * H * 1.02; y2 += .30 + .55 * R()) {   // сухі нижні сучки: обламані, провислі
    const u = y2 / (cb * H), L = (R() < .45 ? .10 + .25 * R() : .35 + 1.25 * R() * u), a = R() * TAU, o = on(T, y2 / H), r = (.010 + .013 * R()) * (.6 + .6 * u); const b = branch(S, grow(R, o.p, pol(1.45 + .45 * R(), a), L, L > .4 ? 3 : 1, .13, s => [0, -.35 + .5 * s, 0]), 0, y2 / H, 1, { dead: true, ph: R() }); b.r = b.P.map((p, i) => r * (i ? 1 - .55 * i / (b.P.length - 1) : 1.5)); if (L > .75) leafAt(S, b, .55, on(b, .6).d, sph(R), .55 + .3 * R(), 'dead', { bend: .25, tint: [.62, .56, .50] });
  }
  pipe(S, .24, 1.95, .007, .62); return S;
}
function birch(v, R) {   // головні гілки йдуть круто вгору, бічні розходяться віялом і перегинаються, з них звисають тонкі пасма
  const q = v % 3, H = [15.2, 13.6, 16.8][q], cb = [.22, .16, .28][q], W = [2.65, 2.75, 2.6][q], S = skel('birch', v, { H, bark: LAYER.bark_birch, cb: cb * H }), T = trunk(S, R, { H, n: 17, jit: .030, lean: .02 + .04 * R() }), N = [31, 29, 33][q], az0 = R() * TAU; let az = R() * TAU;
  const leaf = (b, s, d, k, o = {}) => { const br = .88 + .26 * R(), y = R() < .05 ? 1 : 0; leafAt(S, b, s, d, [R() - .5, .2 * (R() - .5), R() - .5], k, o.fr && R() < .8 ? (R() < .5 ? 'birch_c' : 'birch_d') : R() < .5 ? 'birch_a' : 'birch_b', { tint: [br * (y ? 1.3 : .97 + .1 * R()), br * (y ? 1.08 : 1), br * (y ? .85 : .95 + .1 * R())], bend: .30, flip: R() < .5, fl: 1, ...o }); };
  const hang = (b, s0, m, k) => { for (let j = 0; j < m; j++) { const s = s0 + (1 - s0) * (j + .35 + .5 * R()) / m, c = on(b, s), a = R() * TAU, o = .10 + .30 * R(); leaf(b, s, [c.d[0] * .22 + Math.cos(a) * o, -1, c.d[2] * .22 + Math.sin(a) * o], k * (.86 + .46 * R()), { nx: .62 + .36 * R(), fr: 1 }); } };
  for (let i = 0; i < N; i++) {
    const t = Math.pow((i + .6 * R()) / N, .95), at = cb + (1 - cb) * t * .96, pr = curve(t, [0, .10, .32, .58, .82, 1], [.58, .88, 1, .86, .58, .20]); az += GA + .7 * (R() - .5);
    const L = W * pr * (.74 + .50 * R()) * (1 + .18 * Math.cos(az - az0)) + .15, th = lerp(.80, .30, t) + .20 * (R() - .5), o = on(T, at), P = grow(R, o.p, pol(th, az), L * 1.12, 6, .085, s => [0, s < .6 ? .25 : -1.1 * (1 - .4 * t), 0]), b = branch(S, P, 0, at, 1, { ph: R() }), ns = Math.max(1, Math.round(L * 1.9)), k = 1 - .36 * t; let sd = R() < .5 ? 1 : -1;
    for (let j = 0; j < ns; j++) { const s = .20 + .62 * (j + .7 * R()) / ns, c = on(b, s), h = nrm(cross(c.d, sph(R))), l = (.42 + (1 - s) * L * .42) * (.75 + .5 * R()); sd = -sd; const e = branch(S, grow(R, c.p, add(add(c.d, h, 1.05), [Math.cos(az), .10, Math.sin(az)], .3), l, 3, .10, s2 => [0, s2 < .4 ? .1 : -1.7, 0]), b.i, s, 2, { ph: b.ph + .13 * j }); hang(e, .22, Math.max(2, Math.round(l * 3.6)), k); }
    hang(b, .55, Math.max(2, Math.round(L * 1.4)), k); for (let j = 0; j < 2; j++) { const a = R() * TAU, d = on(b, 1).d; leaf(b, .90 + .09 * j, [d[0] * .5 + Math.cos(a) * .25, -1, d[2] * .5 + Math.sin(a) * .25], (.62 + .30 * R()) * k, { nx: .70 + .3 * R(), fr: 1 }); } leaf(b, .99, add(on(b, 1).d, [0, -1, 0], .45), .42 * k + .10 * R(), { bend: 1.2, nx: .95 }); if (t < .9) leaf(b, .30 + .2 * R(), add(on(b, .4).d, sph(R), .5), .55 + .2 * R(), { bend: 1.1 });
  }
  for (let i = 0; i < 9; i++) { const a = i * GA, k = .985 - .013 * i; leaf(T, k, [.42 * Math.cos(a), 1, .42 * Math.sin(a)], .42 + .022 * i, { bend: 1.35 }); }
  for (let i = 0; i < 4; i++) { const at = .10 + .12 * R(), o = on(T, at), r = .009 + .008 * R(), L = .08 + .3 * R(), b = branch(S, grow(R, o.p, pol(1.2, R() * TAU), L, 1, .1), 0, at, 1, { dead: true }); b.r = [r * 1.4, r * .6]; }
  pipe(S, .20, 1.8, .005, .80); return S;
}
/* крислаті дерева: точки світла в об'ємі крони притягують ріст (space colonization) — гілки самі заповнюють простір */
function colonize(R, stem, att, { D, di, dk, up, jit, max }) {
  const X = [], par = [], near = new Int32Array(att.length).fill(-1), nd = new Float64Array(att.length).fill(1e9), alive = new Uint8Array(att.length).fill(1);
  const push = (p, q) => { const k = X.length; X.push(p); par.push(q); for (let a = 0; a < att.length; a++) if (alive[a]) { const d = (att[a][0] - p[0]) ** 2 + (att[a][1] - p[1]) ** 2 + (att[a][2] - p[2]) ** 2; if (d < nd[a]) { nd[a] = d; near[a] = k; } if (d < dk * dk) alive[a] = 0; } return k; };
  stem.forEach((p, i) => push(p, i - 1)); const kids = new Map();
  for (let it = 0; it < 70 && X.length < max; it++) {
    const G = new Map(); for (let a = 0; a < att.length; a++) if (alive[a] && nd[a] < di * di) { const k = near[a], d = nrm(add(att[a], X[k], -1)), g = G.get(k) || [0, 0, 0, 0]; g[0] += d[0]; g[1] += d[1]; g[2] += d[2]; g[3]++; G.set(k, g); }
    if (!G.size) break; let grew = 0; for (const [k, g] of G) { const pd = par[k] >= 0 ? nrm(add(X[k], X[par[k]], -1)) : [0, 1, 0], d = nrm(add(add(add(nrm(g), pd, .35), up, 1), sph(R), jit)), p = add(X[k], d, D); let ok = true; for (const c of kids.get(k) || []) if (len(add(X[c], p, -1)) < D * .45) ok = false; if (!ok) continue; const c = push(p, k); if (!kids.has(k)) kids.set(k, []); kids.get(k).push(c); grew++; } if (!grew) break;
  }
  return { X, par };
}
function chains(S, X, par, nTrunk) {   // граф → гілки: у кожному розгалуженні головною йде найважча дитина
  const n = X.length, A = new Float64Array(n).fill(0), K = Array.from({ length: n }, () => []); for (let i = n - 1; i > 0; i--) { if (!K[i].length) A[i] = 1; K[par[i]].unshift(i); A[par[i]] += A[i]; }
  const run = (i, pb, at, lev, first) => { const P = first != null ? [X[first]] : [], ids = first != null ? [first] : []; for (let k = i; ;) { P.push(X[k]); ids.push(k); if (!K[k].length) break; let m = K[k][0]; for (const c of K[k]) if (A[c] > A[m]) m = c; k = m; }
    for (let s = 0; s < 2; s++) for (let j = 1; j < P.length - 1; j++) P[j] = mix3(P[j], mix3(P[j - 1], P[j + 1], .5), .5); const b = branch(S, P, pb, at, lev); b.tips = A[i]; ids.forEach((k, j) => { if (first != null && !j) return; const next = ids[j + 1]; for (const c of K[k]) if (c !== next) run(c, b.i, j / (ids.length - 1), lev + 1, k); }); return b; };
  return run(0, -1, 0, 0, null);
}
function oak(v, R, ap = false) {
  const q = v % 3, H = ap ? [4.3, 3.9, 4.6][q] : [11.8, 10.6, 12.8][q], h0 = ap ? .95 + .2 * q : [2.5, 2.2, 2.9][q], W = ap ? [2.05, 2.2, 1.95][q] : [4.7, 4.9, 4.5][q], S = skel(ap ? 'apple' : 'oak', v, { H, cb: h0 }), cy = lerp(h0, H, .50), ry = (H - h0) * .54, ph = [R() * 6, R() * 6, R() * 6, R() * 6], lump = d => 1 + .13 * Math.sin(d[0] * 3.1 + ph[0]) + .11 * Math.sin(d[2] * 3.7 + ph[1]) + .10 * Math.sin(d[1] * 4.3 + d[0] * 2 + ph[2]) + .08 * Math.sin(d[2] * 6.1 - d[1] * 3 + ph[3]);
  const off = [W * .10 * (R() - .5), W * .10 * (R() - .5)], att = [], na = ap ? 170 : 380; let g = 0; while (att.length < na && g++ < 9000) { const d = sph(R), r = Math.pow(R(), .42), k = lump(d) * r, p = [d[0] * W * k + off[0], cy + d[1] * ry * k * (d[1] < 0 ? .86 : 1), d[2] * W * k + off[1]]; if (p[1] < h0 + .25 + .35 * R()) continue; if (r < .42 && R() < .8) continue; att.push(p); }
  const k = ap ? .42 : 1, la = .05 + .06 * R(), aa = R() * TAU, st = []; for (let i = 0; i <= 5; i++) { const t = i / 5; st.push([Math.cos(aa) * la * h0 * t * t * 1.3, h0 * t, Math.sin(aa) * la * h0 * t * t * 1.3]); } const n0 = 3 + (R() * 2 | 0);
  const G = colonize(R, st, att, { D: .42 * k, di: 3.4 * k, dk: .80 * k, up: [0, .16, 0], jit: .30, max: 900 }), T = chains(S, G.X, G.par, 6); for (const b of S.br) { b.ph = R(); if (b.i) for (let j = 1; j < b.P.length; j++) b.P[j] = add(b.P[j], sph(R), .045 * k * Math.min(2, b.tips)); }
  const c0 = [off[0], cy - ry * .25, off[1]], C = ap ? ['bush_a', 'bush_a'] : ['oak_a', 'oak_b'], ks = ap ? .94 : 1.10;
  for (const b of S.br) {   // листя — на останніх гілках і на кінцях
    const s0 = b.tips > 9 ? .48 : b.tips > 3 ? .24 : .04, m = Math.max(b.tips > 9 ? 3 : 4, Math.round(b.L * (1 - s0) / (ap ? .15 : .23)) + 1);
    for (let i = 0; i < m; i++) { const s = m > 1 ? s0 + (1 - s0) * i / (m - 1) : 1, o = on(b, s), out = nrm(add(o.p, c0, -1)), sd = nrm(cross(o.d, sph(R))), e = i === m - 1 ? .1 : .7 + .6 * R(), d = nrm(add(add(add(o.d, sd, e), out, .40), [0, 1, 0], .12)), br = .84 + .30 * R(), y = R() < .06; leafAt(S, b, s, d, R() < .5 ? sph(R) : nrm(add(add(out, [0, 1, 0], .45), sph(R), .95)), ks * (.80 + .36 * R()), C[R() < .5 ? 0 : 1], { bend: .50, tint: [br * (y ? 1.3 : .92 + .18 * R()), br * (y ? 1.08 : 1), br * (.88 + .2 * R())], flip: R() < .5 }); }
  }
  if (!ap) for (let i = 0; i < 3; i++) { const at = .35 + .5 * R(), o = on(T, at * h0 / H * 1.1), r = .02 + .02 * R(), b = branch(S, grow(R, o.p, pol(1.3, R() * TAU), .12 + .25 * R(), 1, .1), 0, at * h0 / T.L, 1, { dead: true }); b.r = [r * 1.5, r * .7]; }
  if (ap) { S.fruit = []; const L = S.cl.filter(c => c.p[1] > .9 && S.br[c.b].i); for (let i = 0; i < 36 && L.length; i++) { const c = L[R() * L.length | 0], a = R() * TAU; S.fruit.push({ p: [c.p[0] + .05 * Math.cos(a), c.p[1] - .05 - .06 * R(), c.p[2] + .05 * Math.sin(a)], r: .030 + .012 * R(), b: c.b, at: c.at, red: R() }); } }
  pipe(S, ap ? .16 : .30, ap ? 1.95 : 1.9, .008); return S;
}
function poplar(v, R) {   // пірамідальна: вузька щільна колона з «язиків»; гілки притиснуті до стовбура; унизу ребра, сухі сучки й молоді пагони
  const q = v % 3, H = [17.5, 15.2, 19][q], cb = [.085, .06, .11][q], S = skel('poplar', v, { H, cb: cb * H }), T = trunk(S, R, { H, n: 14, jit: .020, lean: .015 + .02 * R() }), N = [58, 52, 62][q]; let az = R() * TAU;
  const leaf = (b, s, d, k) => { const br = .82 + .28 * R(), g = .92 + .14 * R(); leafAt(S, b, s, d, [R() - .5, .25 * (R() - .5), R() - .5], k, R() < .5 ? 'birch_a' : 'birch_b', { bend: .22, tint: [br * .78 * g, br * .90, br * .80], fl: 1, flip: R() < .5, g: [0, 1, 0] }); };
  const gaps = Array.from({ length: 7 }, (_, i) => [R() * TAU, cb + (1 - cb) * (.08 + .80 * (i + R()) / 7), .55 + .35 * R(), .030 + .022 * R()]), open = (a, y) => { let k = 1; for (const [ga, gy, wa, wy] of gaps) { const d = Math.atan2(Math.sin(a - ga), Math.cos(a - ga)) / wa, h = (y - gy) / wy; k = Math.min(k, Math.sqrt(d * d + h * h)); } return k; };   // просвіти в кроні: крізь них видно гілки й небо
  for (let i = 0; i < N; i++) {
    const t = (i + .6 * R()) / N, at = cb + (1 - cb) * Math.pow(t, .94) * .95, pr = curve(t, [0, .10, .34, .66, .88, 1], [.55, .92, 1, .78, .48, .26]), long = R() < .16 ? 1.28 : 1, L = 3.1 * pr * (.72 + .44 * R()) * long; az += GA + .5 * (R() - .5); const th = .50 - .20 * t + .14 * (R() - .5), o = on(T, at), P = grow(R, o.p, pol(th, az), L, 5, .07, () => [0, .95, 0]), b = branch(S, P, 0, at, 1, { ph: R() }), m = Math.max(3, Math.round(L * 2.45)), s0 = R() < .55 ? .30 : .12;
    for (let j = 0; j < m; j++) { const s = s0 + (.98 - s0) * (j + .5) / m, c = on(b, s), a = az + (R() - .5) * 3.4, o2 = .10 + .42 * R(); if (open(az, (c.p[1]) / H) < 1) continue; leaf(b, s, [c.d[0] * .8 + Math.cos(a) * o2, c.d[1] * .8 + .75, c.d[2] * .8 + Math.sin(a) * o2], (.88 + .30 * R()) * (1 - .25 * t)); }
  }
  for (let y = cb + .02; y < .98; y += .040) { const a = R() * TAU, o2 = .22 + .25 * R(); leaf(T, y, [Math.cos(a) * o2, 1, Math.sin(a) * o2], (.90 + .2 * R()) * (1 - .30 * y)); }
  for (let i = 0; i < 4; i++) leaf(T, .985 - .012 * i, [.20 * Math.cos(i * 2.1), 1, .20 * Math.sin(i * 2.1)], .72); pipe(S, .20, 1.9, .006, .8);
  const low = (y, a, th, L, r, o) => branch(S, grow(R, on(T, y / T.L).p, pol(th, a), L, 3, .12, () => [0, .7, 0]), 0, y / T.L, 2, { ph: R(), r: [r, r * .85, r * .62, r * .30], ...o });   // пагони й сучки ростуть зі стовбура купками
  for (let g = 0; g < 4; g++) { const a0 = R() * TAU, y0 = .35 + 2.3 * (g + R()) / 4; for (let i = 0, n = 2 + 3 * R() | 0; i < n; i++) { const a = a0 + (R() - .5) * .9, y = y0 + (R() - .5) * .35, live = R() < .55, L = live ? .45 + .55 * R() : .18 + .55 * R(), b = low(y, a, .55 + .55 * R(), L, live ? .011 : .009, { dead: !live }); if (live) for (let j = 0; j < 2; j++) leaf(b, .45 + .45 * j, [Math.cos(a) * .6, .9, Math.sin(a) * .6], .42 + .22 * R()); } }
  for (let i = 0; i < 3; i++) low(1.3 + 2.4 * R(), R() * TAU, .9 + .4 * R(), .16 + .22 * R(), .020 + .012 * R(), { dead: true, broken: true, r: null }).r = [.030, .024, .021, .019]; return S;
}
function dead(v, R) {
  const q = v % 3, H = [8.6, 6.4, 10.4][q], R0 = [.20, .23, .19][q], S = skel('dead', v, { H, R0, cb: H * .3, grey: 1 }), T = trunk(S, R, { H, n: 12, jit: .040, lean: .05 + .05 * R() }), N = [13, 8, 16][q]; let az = R() * TAU; T.r = T.P.map((p, i) => R0 * (1 - .62 * i / 12) * (i > 10 ? .92 : 1)); T.broken = true;
  for (let i = 0; i < N; i++) { const t = (i + .6 * R()) / N, at = .24 + .70 * t, L = curve(t, [0, .3, 1], [1.6, 2.5, .8]) * (.45 + .8 * R()); az += GA + .6 * (R() - .5); const o = on(T, at), r = T.r[0] * (.17 + .13 * R()) * (1 - .45 * t), th = 1.15 - .35 * t + .3 * (R() - .5), P = grow(R, o.p, pol(th, az), L, 6, .15, s => [0, s < .4 ? -.2 : .5, 0]), b = branch(S, P, 0, at, 1, { dead: true, ph: R() }); b.r = P.map((p, j) => r * (j ? 1 - .72 * j / 6 : 1.35)); b.broken = R() < .4;
    for (let j = 0; j < 3; j++) { const s = .35 + .5 * (j + R()) / 3, c = on(b, s), h = nrm(cross(c.d, sph(R))), l = L * (1 - s) * (.6 + .5 * R()) + .15, Q = branch(S, grow(R, c.p, add(add(c.d, h, .8), [0, 1, 0], .2), l, 3, .16), b.i, s, 2, { dead: true, ph: b.ph }); Q.r = Q.P.map((p, m) => r * .45 * (1 - .7 * m / 3)); leafAt(S, Q, .55, on(Q, .8).d, sph(R), .75 + .45 * R(), 'dead', { bend: .12, tint: [.95, .95, .95] }); }
    if (!b.broken) leafAt(S, b, .82, on(b, 1).d, sph(R), .85 + .4 * R(), 'dead', { bend: .12, tint: [.95, .95, .95] }); }
  return S;
}
function sapling(v, R) {   // молодняк узлісся: 0 сосонка, 1 берізка, 2 дубок
  const q = v % 3; let az = R() * 6;
  if (q === 0) {
    const H = 2.5, S = skel('sapling', v, { H, bark: LAYER.bark_pine, cb: .1 }), T = trunk(S, R, { H, n: 7, jit: .03, lean: .05 });
    for (let y = .20; y < .97; y += .125 + .03 * R()) { const m = 4 + (R() * 2 | 0); for (let k = 0; k < m; k++) { az += TAU / m + .5 * (R() - .5); const L = (1.05 - y) * 1.0 * (.65 + .55 * R()) + .10, o = on(T, y), b = branch(S, grow(R, o.p, pol(1.35 - .7 * y, az), L, 3, .08, () => [0, .8, 0]), 0, y, 1, { ph: R() }), g = .92 + .28 * R(), K = L > .55 ? 2 : 1; for (let j = 0; j < K; j++) { const s = (j + .55) / K, c = on(b, s), h = nrm(cross(c.d, [0, 1, 0])); leafAt(S, b, s * .7, add(add(c.d, h, j === K - 1 ? 0 : (R() < .5 ? .8 : -.8)), [0, 1, 0], .35), nrm(add([0, .5, 0], sph(R))), (.30 + .38 * (1 - y)) * (.85 + .35 * R()), R() < .5 ? 'pine_a' : 'pine_b', { g: [0, 1, 0], bend: .3, tint: [g * 1.12, g * 1.12, g * .95], flip: R() < .5 }); } } }
    leafAt(S, T, .94, [0, 1, 0], sph(R), .36, 'pine_a', { bend: 0 }); leafAt(S, T, .90, [.2, 1, 0], [0, 0, 1], .34, 'pine_b', { bend: 0 }); pipe(S, .034, 2, .004); return S;
  }
  const bi = q === 1, H = bi ? 3.9 : 2.3, S = skel('sapling', v, { H, bark: bi ? LAYER.bark_birch : LAYER.bark_oak, cb: .3 }), T = trunk(S, R, { H, n: 9, jit: bi ? .035 : .055, lean: bi ? .035 : .08 }), N = bi ? 22 : 13;
  for (let i = 0; i < N; i++) {   // молода берізка ще не плакуча: тонкі гілки йдуть угору, листя дивиться вздовж них і лише трохи звисає
    const t = (i + .7 * R()) / N, at = (bi ? .11 : .16) + (bi ? .86 : .80) * t, L = (bi ? .92 : .80) * curve(t, [0, .3, 1], bi ? [.62, 1, .20] : [.75, 1, .25]) * (.65 + .6 * R()); az += GA + .5 * R(); const o = on(T, at), b = branch(S, grow(R, o.p, pol(bi ? .82 - .25 * t : .95, az), L, 3, .10, () => [0, bi ? .55 : .3, 0]), 0, at, 1, { ph: R() });
    for (let j = 0; j < 3; j++) { const s = .28 + .70 * j / 2, c = on(b, s), h = nrm(cross(c.d, bi ? [0, 1, 0] : sph(R))), g = .92 + .28 * R(), e = j === 2 ? 0 : (j ? .75 : -.75) * (R() < .5 ? 1 : -1); leafAt(S, b, s, bi ? add(add(add(c.d, h, e), sph(R), .35), [0, -1, 0], .25 + .65 * R()) : add(add(c.d, h, .8), [0, 1, 0], .2), bi ? add([0, .30, 0], sph(R)) : sph(R), bi ? .34 + .22 * R() : .44 + .20 * R(), bi ? (R() < .5 ? 'birch_a' : 'birch_b') : (R() < .5 ? 'oak_a' : 'oak_b'), { tint: [g * 1.03, g * 1.03, g * .95], fl: bi ? 1 : 0, flip: R() < .5, bend: bi ? .55 : .45 }); } }
  for (let i = 0; i < 3; i++) leafAt(S, T, .97 - .04 * i, [.4 * Math.cos(i * 2.2), 1, .4 * Math.sin(i * 2.2)], sph(R), bi ? .36 : .40, bi ? 'birch_b' : 'oak_a', { bend: .8 }); pipe(S, bi ? .026 : .030, 2, .004); return S;
}
/* чагарі до 0,9 м: багато пагонів з одного клаптя землі, листя від самого низу; просвіти лишаються — людину за кущем видно */
function bush(v, R, type) {
  const q = v % 3, T = { a: { n: 15, W: .78, H: .86, c: ['bush_a', 'bush_a'], k: .80, m: 4 }, b: { n: 11, W: .74, H: .88, c: ['bush_b', 'bush_b'], k: .84, m: 4 }, c: { n: 13, W: .86, H: .78, c: ['dead', 'bush_a'], k: .66, m: 4 } }[type], f = [1, .84, .93][q], S = skel('bush_' + type, v, { H: T.H * f, cb: 0, bush: 1, top: T.H * f }); let az = R() * TAU; const root = branch(S, [[0, -.05, 0], [0, .02, 0]], -1, 0, 0); root.r = [.03, .02]; root.hide = 1; const ex = 1 + .35 * R(), ea = R() * TAU;   // куш трохи витягнутий
  for (let i = 0; i < T.n; i++) {
    az += GA + .6 * (R() - .5); const e = 1 + (ex - 1) * Math.cos(az - ea) ** 2, o = T.W * f * e * (.20 + .85 * Math.sqrt((i + .5) / T.n)), h = T.H * f * lerp(.86, .50, i / T.n) * (.82 + .3 * R()), a0 = .05 + .20 * R(), p = [Math.cos(az) * a0, -.05, Math.sin(az) * a0], L = Math.sqrt(o * o + h * h) * 1.05, d = [Math.cos(az) * o * .7, h * 1.2, Math.sin(az) * o * .7], P = grow(R, p, d, L, 5, .10, s => [Math.cos(az) * .4, s > .5 ? (type === 'c' ? -1.3 : -.7) : 0, Math.sin(az) * .4]), b = branch(S, P, 0, 1, 1, { ph: R(), dead: true }), r = .0070 + .0055 * R(); b.r = P.map((x, j) => r * (1 - .7 * j / 5));
    for (let j = 0; j < T.m; j++) { const s = .10 + .86 * (j + .5 * R()) / (T.m - .5), c = on(b, Math.min(s, .97)), sd = nrm(cross(c.d, sph(R))), g = .84 + .30 * R(), cell = T.c[R() < (type === 'c' ? .42 : .5) ? 0 : 1], y = R() < .05, lo = c.p[1] < .25; leafAt(S, b, Math.min(s, .97), add(add(c.d, sd, .8), [0, 1, 0], lo ? .55 : .1), nrm(add([0, .5, 0], sph(R))), T.k * (.74 + .40 * R()) * (cell === 'dead' ? .8 : 1), cell, { bend: lo ? .2 : .5, tint: cell === 'dead' ? [.80, .68, .56] : [g * (type === 'c' ? 1.15 : 1) * (y ? 1.3 : 1), g * (type === 'c' ? .98 : 1) * (y ? 1.05 : 1), g * (type === 'c' ? .8 : 1)], flip: R() < .5 }); }
  }
  return S;
}
function hedge(v, R) {   // відрізок живоплоту 2,4 м уздовж x
  const S = skel('hedge', v, { H: .88, cb: 0, bush: 1, top: .88 }), root = branch(S, [[0, -.05, 0], [0, .02, 0]], -1, 0, 0); root.r = [.03, .02]; root.hide = 1;
  for (let i = 0; i < 24; i++) { const x = -1.2 + 2.4 * (i + R()) / 24, a = R() * TAU, h = .56 + .26 * R(), P = grow(R, [x, -.04, .22 * (R() - .5)], [.30 * Math.cos(a), h, .24 * Math.sin(a)], h * 1.1, 4, .10, () => [0, .1, 0]), b = branch(S, P, 0, 1, 1, { ph: R(), dead: true }), r = .007 + .006 * R(); b.r = P.map((q, j) => r * (1 - .7 * j / 4)); for (let j = 0; j < 4; j++) { const s = .10 + .84 * (j + .5 * R()) / 3.5, c = on(b, Math.min(s, .97)), sd = nrm(cross(c.d, sph(R))), g = .82 + .32 * R(), big = R() < .28, y = R() < .04; leafAt(S, b, Math.min(s, .97), add(add(c.d, sd, .75), [0, 1, 0], .1), nrm(add([0, .4, 0], sph(R))), .74 * (.75 + .40 * R()), big ? 'bush_b' : 'bush_a', { bend: .5, tint: [g * (y ? 1.5 : 1), g * (y ? 1.1 : 1), g], flip: R() < .5 }); } }
  return S;
}

/* ───────── світло всередині крони: густина листя у клітинках → затінення й напрям, звідки найбільше неба ───────── */
const DIRS = Array.from({ length: 18 }, (_, i) => { const y = 1 - (i + .5) / 9, r = Math.sqrt(1 - y * y), a = i * GA; return [r * Math.cos(a), y, r * Math.sin(a)]; }), DW = DIRS.map(d => Math.max(0, .22 + .78 * d[1]));
function shade(S) {
  const g = S.bush ? .22 : S.kind === 'sapling' || S.kind === 'apple' ? .35 : .6; let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const c of S.cl) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.p[k] - 1); hi[k] = Math.max(hi[k], c.p[k] + 1); } if (!S.cl.length) return () => ({ ao: 1, n: [0, 1, 0] });
  const n = hi.map((h, k) => Math.ceil((h - lo[k]) / g) + 1), F = new Float32Array(n[0] * n[1] * n[2]), put = (p, a) => { const i = (p[0] - lo[0]) / g | 0, j = (p[1] - lo[1]) / g | 0, k = (p[2] - lo[2]) / g | 0; if (i >= 0 && j >= 0 && k >= 0 && i < n[0] && j < n[1] && k < n[2]) F[(k * n[1] + j) * n[0] + i] += a; };
  for (const c of S.cl) { const A = ATLAS[c.cell], a = (A.x1 - A.x0) * A.h * c.k * c.k * (c.cell === 'dead' ? .05 : .42) / 4; for (let q = 0; q < 4; q++) put(add(c.p, c.d, A.h * c.k * (.15 + .25 * q)), a); }
  const K = .5 / (g * g);   // поглинання на крок довжиною g
  return p => { let s = 0, w = 0, b = [0, 0, 0]; for (let q = 0; q < DIRS.length; q++) { const d = DIRS[q]; let t = 0; for (let m = 1; m < 8; m++) { const l = (m - .35) * g, i = (p[0] + d[0] * l - lo[0]) / g | 0, j = (p[1] + d[1] * l - lo[1]) / g | 0, k = (p[2] + d[2] * l - lo[2]) / g | 0; if (i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2]) break; t += F[(k * n[1] + j) * n[0] + i]; } const e = Math.exp(-t * K); s += e * DW[q]; w += DW[q]; b = add(b, d, e); } return { ao: s / w, n: nrm(b) }; };
}

/* ───────── сітка ───────── */
class Mesh {
  constructor() { this.p = []; this.n = []; this.t = []; this.c = []; this.w = []; this.l = []; this.i = []; this.nv = 0; }
  v(p, n, u, v, c, ao, w, l) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.t.push(u, v); this.c.push(cl(c[0] * 128, 0, 255) | 0, cl(c[1] * 128, 0, 255) | 0, cl(c[2] * 128, 0, 255) | 0, cl(ao * 255, 0, 255) | 0); this.w.push(cl(w[0] * 255, 0, 255) | 0, (w[1] * 255 & 255), cl(w[2] * 255, 0, 255) | 0, (w[3] * 255 & 255)); this.l.push(l); return this.nv++; }
  q(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
}
function tube(M, S, b, sides, rings, sh, o) {   // гілка: кільця з паралельним перенесенням осей; кора не тягнеться (v росте пропорційно до товщини)
  const n = b.P.length - 1, m = Math.min(rings, n), rad = b.r; let ax = null, vv = b.ph * 3, prev = null, r1 = 0; const T = b.i === 0, rep = Math.max(1, Math.round(TAU * rad[0] / 1.0)); const id = []; const pick = []; for (let j = 0; j <= m; j++) pick.push(m === n ? j : (T && !S.bush) ? Math.pow(j / m, 1.25) * n : j / m * n);
  for (let j = 0; j <= m; j++) {
    const q = pick[j], k = Math.min(q | 0, n - 1), f = q - k, p = mix3(b.P[k], b.P[k + 1], f), r = lerp(rad[k], rad[k + 1], f), d = nrm(add(mix3(b.P[Math.min(k + 1, n)], b.P[Math.min(k + 2, n)], f), mix3(b.P[Math.max(k - 1, 0)], b.P[k], f), -1)); if (!ax) ax = perp(d); ax = nrm(add(ax, d, -dot(ax, d))); const ay = cross(d, ax); if (prev) vv += len(add(p, prev, -1)) / (TAU * (r + r1) / 2) * rep; prev = p; r1 = r; const A = sh(add(p, ax, r)), ring = [], sw = T && o.tw ? o.tw * (5 - Math.abs((vv + 5) % 10 - 5)) : 0;   // малюнок кори закручується навколо стовбура — однакові місця плитки не стоять одне над одним
    for (let i = 0; i <= sides; i++) { const a = i / sides * TAU, c = Math.cos(a), s = Math.sin(a), e = add([ax[0] * c, ax[1] * c, ax[2] * c], ay, s), k2 = o.shape ? o.shape(a, p[1], r) : 1, sl = o.slope ? o.slope(p[1]) : .05, sn = o.sn || o.shape, kd = sn ? (sn(a + .12, p[1], r) - sn(a - .12, p[1], r)) / .24 / k2 : 0; ring.push(M.v(add(p, e, r * k2), nrm(add(add(e, d, sl), [ay[0] * c - ax[0] * s, ay[1] * c - ax[1] * s, ay[2] * c - ax[2] * s], -kd)), i / sides * rep + (T ? sw : b.ph), vv, o.tint(p, r, a), A.ao * (o.ao ? o.ao(p, a) : 1), [T ? 0 : b.w0 + b.w1 * q / n, b.ph, 0, 0], o.layer)); } id.push(ring);
  }
  for (let j = 0; j < m; j++) for (let i = 0; i < sides; i++) M.q(id[j][i], id[j][i + 1], id[j + 1][i + 1], id[j + 1][i]);
  if (b.broken) { const k = n, d = nrm(add(b.P[k], b.P[k - 1], -1)), r = rad[k], base = id[m], c = add(b.P[k], d, r * 1.3), ci = M.v(c, d, .5, .5, [1.1, 1.0, .85], .9, [b.w0 || 0, b.ph, 0, 0], LAYER.cut); for (let i = 0; i < sides; i++) { const jag = q => { const a = q / sides * TAU, p = [M.p[base[q % sides] * 3], M.p[base[q % sides] * 3 + 1], M.p[base[q % sides] * 3 + 2]]; return M.v(add(p, d, r * (q % 2 ? 1.6 : .2)), nrm(add(d, add(p, b.P[k], -1), .5 / r)), .5 + .45 * Math.cos(a), .5 + .45 * Math.sin(a), [1.1, 1.0, .85], .8, [b.w0 || 0, b.ph, 0, 0], LAYER.cut); }; const x = jag(i), y = jag(i + 1); M.i.push(x, y, ci); M.q(base[i], base[i + 1], y, x); } }
}
function card(M, c, nu, nv, sh, S, gr = 0) {   // пучок: картка, зігнута вздовж (провисає) і жолобком упоперек
  const A = ATLAS[c.cell], h = A.h * c.k, sg = c.flip ? -1 : 1; let d = c.d, n = add(c.n, d, -dot(c.n, d)); n = len(n) < 1e-3 ? perp(d) : nrm(n); const x = nrm(cross(d, n)); let p = add(c.p, d, -.02); const B = sh(add(c.p, d, h * .25)), E = sh(add(c.p, d, h * .85)), row = [], cup = .16 + .10 * (c.ph * 7 % 1), rnd = c.p[0] * 7.13 + c.p[1] * 3.77 + c.p[2] * 5.31, id = (rnd - Math.floor(rnd));
  for (let j = 0; j <= nu; j++) {
    const b = j / nu; if (j) { d = nrm(add(d, c.g, c.bend / nu)); p = add(p, d, h / nu); } n = nrm(cross(x, d)); if (dot(n, c.n) < 0) n = [-n[0], -n[1], -n[2]]; const ao = lerp(B.ao, E.ao, b), o = nrm(mix3(B.n, E.n, b)), fn = dot(n, o) < 0 ? [-n[0], -n[1], -n[2]] : n, r = [], gk = 1 + gr * (b * 2 - 1.15), gt = c.tint.map((x, i) => x * gk * (i ? 1 : 1 + gr * .25 * (b - .5)));   // gr: основа пучка темніша за кінчики — здалеку, де листки вже злилися, пучок лишається об'ємним; fr: бахрома біля гілки зібрана вужче — зріз не видно
    for (let i = 0; i <= nv; i++) { const t = i / nv, a = lerp(A.x0, A.x1, t), s = a * c.k * sg * (c.nx || 1) * (c.fr && !j ? (nu > 1 ? .42 : .70) : 1), q = add(add(p, x, s), n, Math.abs(s) * cup), u = lerp(A.u0, A.u1, t), nn = nrm(add(add(add([0, 0, 0], o, 1), fn, .30), x, s / (h * .5) * .30)); r.push(M.v(q, nn, u, lerp(A.v1, A.v0, b), gt, ao, [c.w0, c.ph, c.fl ? .55 + .45 * b : .25 + .75 * b, id], LAYER.leaf)); }
    row.push(r);
  }
  for (let j = 0; j < nu; j++) for (let i = 0; i < nv; i++) M.q(row[j][i], row[j][i + 1], row[j + 1][i + 1], row[j + 1][i]);
}
/* рідший рівень: лишаємо рознесені пучки, кожен бере на себе площу сусідів, яких прибрали */
function thin(C, K, S) {
  if (K >= C.length) return C; const n = C.length, D = new Float64Array(n).fill(1e9), keep = [], mid = c => add(c.p, c.d, ATLAS[c.cell].h * c.k * .5), P = C.map(mid), of = new Int32Array(n); let k = 0; for (let i = 1; i < n; i++) if (P[i][1] > P[k][1]) k = i;
  for (let q = 0; q < K; q++) { keep.push(k); let m = -1, best = -1; for (let i = 0; i < n; i++) { const d = (P[i][0] - P[k][0]) ** 2 + (P[i][1] - P[k][1]) ** 2 + (P[i][2] - P[k][2]) ** 2; if (d < D[i]) { D[i] = d; of[i] = q; } if (D[i] > best) { best = D[i]; m = i; } } k = m; }
  const area = new Float64Array(K), sum = keep.map(() => [0, 0, 0]), tin = keep.map(() => [0, 0, 0]), cnt = new Float64Array(K); for (let i = 0; i < n; i++) { area[of[i]] += C[i].k ** 2; sum[of[i]] = add(sum[of[i]], P[i]); tin[of[i]] = add(tin[of[i]], C[i].tint); cnt[of[i]]++; }
  const mean = keep.map((i, q) => mix3(P[i], sum[q].map(v => v / cnt[q]), .75)), nn = mean.map((p, i) => { let d = 1e9, j = i; for (let q = 0; q < K; q++) if (q !== i) { const e = len(add(mean[q], p, -1)); if (e < d) { d = e; j = q; } } return [d, j]; }), md = nn.map(x => x[0]).sort((x, y) => x - y)[K >> 1], M = mean.map((p, q) => nn[q][0] > md * 1.2 ? mix3(p, mean[nn[q][1]], 1 - md * 1.1 / nn[q][0]) : p);   // пучок-одинак підсувається до сусіда, щоб не висів у повітрі без гілки
  return keep.map((i, q) => { const c = C[i], s = Math.min(c.b ? 2.6 : 1.35, Math.sqrt(area[q]) / c.k * .94), w = c.nx && c.fl ? Math.pow(s, .5) : 1, kk = c.k * s / Math.sqrt(w); return { ...c, k: kk, nx: (c.nx || 1) * w, p: add(M[q], c.d, -ATLAS[c.cell].h * kk * .5), tint: mix3(c.tint, tin[q].map(v => v / cnt[q]), .7) }; });
}
const CFG = [   // боки стовбура; [радіус, від якого гілка «товста»/«середня»]; [боки, кільця] товстої, середньої, тонкої; найтонша гілка; поділ картки
  { ts: 14, r: [.055, .024], big: [6, 5], mid: [4, 3], thin: [3, 2], min: 0, nu: 2, nv: 1, gr: .12 },
  { ts: 8, r: [.060, .034], big: [4, 3], mid: [3, 2], thin: [3, 1], min: .022, nu: 1, nv: 1, gr: .30 },
  { ts: 5, r: [.090, .060], big: [3, 2], mid: [3, 1], thin: [3, 1], min: .050, nu: 1, nv: 1, gr: .30 },
];
const FOOT = {   // низ стовбура: fl — лапи, fh — їхня висота, rib — ребра до висоти up, bump — нерівності; n — боки за рівнями; low, low1 — кільця біля землі
  pine: { fl: .45, fh: .38, rib: .014, up: 2, bump: .026, n: [14, 8, 5], low: [.12, .27, .52, .95, 1.5], low1: [.20, .70] },
  birch: { fl: .50, fh: .32, rib: .022, up: 2.5, bump: .034, n: [14, 8, 5], low: [.11, .24, .42, .66, .95, 1.4, 2], low1: [.17, .50, 1.0] },
  oak: { fl: .80, fh: .52, rib: .045, up: 4, bump: .044, n: [16, 9, 5], low: [.11, .27, .50, .82, 1.25, 1.8, 2.4], low1: [.22, .70, 1.5] },
  poplar: { fl: .50, fh: .55, rib: .055, up: 6, bump: .042, n: [18, 9, 5], low: [.13, .30, .55, .85, 1.2, 1.6, 2.05, 2.5, 3, 3.6, 4.4], low1: [.22, .75, 1.6, 2.8] },
  apple: { fl: .55, fh: .32, rib: .055, up: 2.5, bump: .060, n: [14, 8, 5], low: [.11, .25, .45, .72, 1.05], low1: [.18, .60] },
  sapling: { fl: .25, fh: .12, rib: 0, up: 1, bump: .02, n: [6, 4, 3], low: [.07, .18], low1: [.12] },
};
const MADE = { pine, birch, oak: (v, R) => oak(v, R), apple: (v, R) => oak(v, R, true), poplar, dead, sapling, bush_a: (v, R) => bush(v, R, 'a'), bush_b: (v, R) => bush(v, R, 'b'), bush_c: (v, R) => bush(v, R, 'c'), hedge }, SEED = { pine: 11, birch: 23, oak: 37, apple: 41, poplar: 53, dead: 67, sapling: 71, bush_a: 83, bush_b: 97, bush_c: 101, hedge: 113 }, CARDS = { pine: [400, 150, 56], birch: [400, 160, 60], oak: [500, 230, 84], apple: [230, 100, 36], poplar: [420, 170, 62], dead: [60, 24, 10], sapling: [70, 28, 12], bush_a: [70, 26, 10], bush_b: [50, 22, 9], bush_c: [60, 24, 10], hedge: [100, 40, 16] };
const memo = new Map();
export function skeleton(kind, v = 0) {   // кістяк один на всі рівні — тому рівні збігаються за формою
  const key = kind + v; if (memo.has(key)) return memo.get(key); const S = MADE[kind](v, rng(SEED[kind] * 1009 + v * 7919)); let lo = 1e9; for (const b of S.br) { const T = b.i === 0, p = b.P[0], D = Math.sqrt(p[0] ** 2 + p[2] ** 2); const m = S.br[b.par]; b.w0 = T ? 0 : m && m.i ? m.w0 + m.w1 * b.at : Math.min(.25, b.at * .2); b.w1 = T ? 0 : Math.min(.6, b.L * .24) * (b.dead && !S.bush ? .3 : 1); } for (const c of S.cl) { const b = S.br[c.b]; c.w0 = (b.w0 || 0) + (b.w1 || 0) * c.at + (b.i === 0 ? .2 : 0); c.ph = b.ph; } if (kind === 'oak') { const P = S.cl.map(c => add(c.p, c.d, ATLAS[c.cell].h * c.k * .5)); S.cl = S.cl.filter((c, i) => { let n = 0; for (const q of P) if (len(add(q, P[i], -1)) < 1.5) n++; return n > 9; }); }   // пучок, далекий від решти крони, здалеку висів би в небі окремою плямою
  S.sh = shade(S); memo.set(key, S); return S;
}
export function makePlant(kind, v = 0, level = 0) {
  if (PROPS[kind]) return PROPS[kind](v, level); const S = skeleton(kind, v), C = CFG[level], M = new Mesh(), T = S.br[0], sh = S.sh, P = S.bark, H = S.H, ph = v * 1.7 + 1, roots = 5 + v % 3;
  const birchy = P === LAYER.bark_birch, piney = P === LAYER.bark_pine, tint = (p, r, a) => { if (S.grey) { const q = .92 + .12 * Math.sin(p[1] * 3 + a); return [q * 1.28, q * 1.26, q * 1.25]; } if (birchy) { const k = S.kind === 'sapling' ? .62 * sm(.010, .024, r) : sm(.012, .042, r), lim = .46 + .20 * Math.sin(a * 2 + ph) + .15 * Math.sin(a * 5 + ph * 2), b = S.kind !== 'birch' ? 0 : level > 1 ? sm(.25, -.1, p[1]) : .30 * sm(lim + .7, lim * .5, p[1]), w = S.kind === 'birch' ? .93 - .10 * sm(2.2, .8, p[1]) + .05 * Math.sin(p[1] * 1.9 + a + ph) : .95; return mix3([.24, .17, .14], [lerp(w, .23, b), lerp(w * .985, .205, b), lerp(w * .95, .18, b)], k); } if (piney) { const k = S.kind === 'pine' ? sm(.30, .60, p[1] / H) : 1; return mix3([1, 1, 1], [1.72, 1.06, .62], k * (.55 + .45 * sm(.008, .05, r))); } if (S.kind === 'poplar') { const y = p[1], q = .92 + .10 * Math.sin(y * 2.1 + a * 2 + ph) + .07 * Math.sin(y * 5.3 - a + ph * 3), k = sm(.3, 5.5, y), t = r < .035 ? .86 : 1; return [q * t * lerp(.80, 1.10, k), q * t * lerp(.78, 1.12, k), q * t * lerp(.74, 1.02, k)]; } return S.kind === 'apple' ? [1.08, 1.08, 1.02] : [1, 1, 1]; };
  if (!T.hide) {   // стовбур із кореневими лапами, корінь іде в землю
    const R0 = T.r[0], sap = S.kind === 'sapling', F = FOOT[S.kind] || FOOT.oak, fl = F.fl, fh = F.fh, y0 = -.3, foot = [[T.P[0][0], y0, T.P[0][2]], [0, -.02, 0]], at = y => on(T, y / T.L).p;
    const low = level ? F.low1 : F.low, top = low[low.length - 1] + (level ? .5 : .35), base = { ...T, P: level < 2 ? foot.concat(low.map(at), T.P.filter(p => p[1] > top)) : [[0, y0, 0], on(T, .02).p].concat(T.P.slice(3)) }; const rr = y => { const q = cl(y, 0, T.L) / T.L * (T.r.length - 1), k = Math.min(q | 0, T.r.length - 2); return lerp(T.r[k], T.r[k + 1], q - k); }; base.r = base.P.map(p => rr(p[1])); if (level === 1) { const c = 2 + low.length, f = base.P.slice(0, c), g = base.P.slice(c), z = g.length > 20 ? 3 : 2, m = g.filter((p, i) => i % z === (g.length - 1) % z); base.P = f.concat(m); base.r = base.P.map(p => rr(p[1])); } if (level === 2) { const g = base.P.slice(2), z = g.length > 20 ? 7 : 4, m = g.filter((p, i) => i % z === (g.length - 1) % z); base.P = base.P.slice(0, 2).concat(m); base.r = base.P.map(p => rr(p[1])); }
    const lobe = (a, y) => .5 + .5 * Math.cos(a * roots + ph + .6 * Math.sin(a * 2 + ph) + .25 * Math.sin(y * 1.3 + ph)), rib = y => F.rib * (1 - sm(F.up * .25, F.up, y));   // ребра тягнуться від коріння вгору й гаснуть до висоти up
    const bump = (a, y) => F.bump * (Math.sin(a + y * 2.3 + ph) * Math.sin(y * 3.7 + ph * 2) + .8 * Math.sin(a * 3 - y * 4.1 + ph) * (1 - sm(3, 7, y)));
    const shape = (a, y) => { const k = Math.exp(-Math.max(0, y + .02) / fh), q = lobe(a, y); return 1 + fl * k * (.35 + .9 * Math.pow(q, 1.5)) + rib(y) * (2 * q - 1.1) + bump(a, y); }, slope = y => y < fh * 2 ? .55 * Math.exp(-Math.max(0, y) / fh) + .02 : .02, n = F.n[level];
    if (false) {   // чорний потрісканий низ берези: «панчоха» з грубої кори трохи ширша за стовбур; її верх пірнає під білу кору гострими язиками
      const hz = a => (.40 + .15 * Math.sin(a * 2 + ph) + .10 * Math.sin(a * 3 + ph * 2.3)) * (Math.round(a / TAU * n) % n % 2 ? 1.75 : .70), Q = foot.concat((level ? [.24, .50, .84] : [.11, .24, .38, .54, .72, .94]).map(at));
      tube(M, S, { ...T, P: Q, r: Q.map(p => rr(p[1])) }, n, 99, sh, { layer: LAYER.bark_oak, tint: (p, r, a) => { const q = .56 + .10 * Math.sin(a * 3 + p[1] * 9); return [q * 1.06, q, q * .95]; }, tw: .17, sn: shape, shape: (a, y) => { const h = hz(a) - y; return shape(a, y) * (h > 0 ? 1.002 + .042 * Math.min(1, h / .22) : .92); }, slope, ao: p => lerp(.5, 1, sm(-.05, .5, p[1])) });
    }
    tube(M, S, base, n, 99, sh, { layer: P, tint, tw: birchy ? .37 : .17, shape, slope, ao: (p, a) => lerp(.45, 1, sm(-.05, .7, p[1])) * (1 - Math.min(.30, F.rib * 6) * (1 - lobe(a, p[1])) * (1 - sm(F.up * .2, F.up, p[1]))) });
  }
  for (const b of S.br) { if (!b.i || b.hide) continue; const r = b.r[0]; if (r < C.min) continue; const k = r > C.r[0] ? C.big : r > C.r[1] ? C.mid : C.thin; if (level === 0 && b.lev > 1 && r < .017) { tube(M, S, b, 3, 1, sh, { layer: P, tint }); continue; } tube(M, S, b, k[0], k[1], sh, { layer: P, tint }); }
  if (S.fruit && level < 2) S.fruit.forEach((f, q) => {   // яблуко — два кільця й два полюси; на середньому рівні — чотирикутна біпіраміда й кожне друге
    if (level && q % 2) return; const n = level ? 3 : 4, b = S.br[f.b], g = f.red, col = mix3([.86, .92, .26], [1.05, .22, .14], sm(.25, .8, g)), w = [(b.w0 || 0) + (b.w1 || 0) * f.at, b.ph, 0, 0], ao = .72, y = level ? [0] : [.34, -.36], top = M.v([f.p[0], f.p[1] + f.r * .86, f.p[2]], [0, 1, 0], .5, .5, [col[0] * .75, col[1] * .8, col[2] * .7], ao, w, LAYER.cut), rows = y.map(k => Array.from({ length: n }, (_, i) => { const a = i / n * TAU + q + (k < 0 ? .6 : 0), c = Math.cos(a), z = Math.sin(a), rr = level ? 1 : k > 0 ? .95 : .82, side = .82 + .30 * Math.max(0, c * .77 + z * -.36 + .3); return M.v([f.p[0] + c * f.r * rr, f.p[1] + k * f.r, f.p[2] + z * f.r * rr], nrm([c, k * 1.1, z]), .5, .5, col.map(x => x * side), ao, w, LAYER.cut); })), bot = M.v([f.p[0], f.p[1] - f.r * .84, f.p[2]], [0, -1, 0], .5, .5, col.map(x => x * .8), ao * .7, w, LAYER.cut);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = rows[0], z = rows[rows.length - 1]; M.i.push(top, a[j], a[i], bot, z[i], z[j]); if (!level) M.i.push(a[i], a[j], z[i], a[j], z[j], z[i]); }
  });
  const wood = M.i.length, K = CARDS[kind][level]; const wide = kind === 'birch' ? [1, 1.12, 1.45][level] : 1; for (const c of thin(S.cl, K, S)) card(M, wide > 1 ? { ...c, nx: (c.nx || 1) * wide } : c, C.nu, C.nv, sh, S, C.gr);   // wide: 60 пучків мають закривати стільки ж неба, скільки 400
  if (S.top) { let y = 0; for (let i = 1; i < M.p.length; i += 3) y = Math.max(y, M.p[i]); const f = S.top / y; if (f < 1) for (let i = 0; i < M.p.length; i++) M.p[i] *= f; for (let i = 1; i < M.p.length; i += 3) if (M.p[i] < -.04) M.p[i] = -.04; }   // чагар не вищий за обіцяне (за ним видно людину), листя не йде в землю
  return finish(M, wood, { trunk: { r: S.R0 || 0, h: S.bush ? 0 : S.cb, H }, kind, v });
}
function finish(M, wood, o) {
  const p = new Float32Array(M.p); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k]); }
  let r = 0; for (let i = 0; i < p.length; i += 3) r = Math.max(r, Math.hypot(p[i], p[i + 2])); return { position: p, normal: new Float32Array(M.n), uv: new Float32Array(M.t), color: new Uint8Array(M.c), wind: new Uint8Array(M.w), layer: new Uint8Array(M.l), index: M.nv > 65535 ? new Uint32Array(M.i) : new Uint16Array(M.i), wood, tris: M.i.length / 3, box: { min: lo, max: hi }, card: { r, y0: Math.min(0, lo[1]), y1: hi[1] }, ...o };   // card: пів ширини й висота картинки-двійника
}
const PROPS = {};
