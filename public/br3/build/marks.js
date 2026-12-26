/* ══════════════════════════════════════════════════════════════
   build/marks.js — п'ять мостів (орієнтири — landmarks.js). Без DOM і без THREE: ті самі числа беруть і карта (колізія), і картинка (сітка).
     bridgePlan(g, hAt)  → дописує в міст g: ab [v0, v1] — де починаються береги-упори, piers [v…] — опори в річці.  g = { kind, x, z, yaw, len, w, y0, y1, rise }
     bridgeBoxes(g, hAt) → [[x, y, z, hx, hy, hz, yaw, mat, flags], …] у світі: полотно, балки, опори, поручні. Викликає tools/br3_map.mjs (g з ab і piers треба зберегти в J.bridges)
     bridge(k, рівень, g) → сітка: місцеві u = x (упоперек), v = z (уздовж), y — висота у світі. Полотно — рівно W.deckAt.
   Під мостом немає щілин-схованок: де від землі до низу прольоту менше 1,9 м — там суцільний упор.
   ══════════════════════════════════════════════════════════════ */
import { lerp, sm, cl, TAU, lin, add, sub, nrm, len, noise3, curve, circ, FACE } from './propkit.js';
import { sin as nsin, cos as ncos } from '../core/num.js';
const { sin, cos, PI, abs, min, max, sqrt, ceil, round, floor, sign, atan2 } = Math;   // nsin/ncos — однакові до біта в усіх браузерах: колізію можна рахувати й на сервері, й на сторінці
export const deckY = (g, v) => { const t = cl(v / g.len + .5, 0, 1); return g.y0 + (g.y1 - g.y0) * t + 4 * t * (1 - t) * g.rise; };
const UNDER = { concrete: .60, steel: .62, wood: .65, foot: .50 }, PITCH = { concrete: 2.2, steel: 2, wood: 2.1, foot: 1.9 }, TH = 4.6;   // TH — висота ферми над полотном
const slope = (g, v) => (deckY(g, v + .1) - deckY(g, v - .1)) / .2;

export function bridgePlan(g, hAt) {
  const H = g.len / 2, c = ncos(g.yaw), s = nsin(g.yaw), gy = hAt ? v => { let m = -9; for (const u of [-g.w / 2, 0, g.w / 2]) m = max(m, hAt(g.x + c * u + s * v, g.z - s * u + c * v)); return m; } : v => max(-.9, (v < 0 ? g.y0 : g.y1) - .02 - .36 * (H - abs(v)));
  if (!g.ab) { g.ab = [-1, 1].map(e => { let v = H - .8; while (v > H * .3 && deckY(g, e * v) - UNDER[g.kind] - gy(e * v) < 1.92) v -= .1; return +(e * v).toFixed(2); }); g.piers = null; }
  if (!g.piers || !g.own) { const [a, b] = g.ab, L = b - a; g.own = 1; if (g.kind === 'steel') g.piers = []; else if (g.kind === 'concrete') { const p = +(L * .235).toFixed(2), m = (a + b) / 2; g.piers = [+(m - p).toFixed(2), +(m + p).toFixed(2)]; }
    else { const n = max(2, round(L / (g.kind === 'foot' ? 5.4 : 8.6))), E = []; for (let v = -H; v < H; v += .1) if (gy(v) * gy(v + .1) < 0) E.push(v); g.piers = []; for (let i = 1; i < n; i++) { let v = a + L * i / n; for (const e of E) if (abs(v - e) < 1.3) v = e + sign(e) * -1.35; g.piers.push(+v.toFixed(2)); } } }
  return g;
}

/* ───────── складові: { u, a — центр і пів ширини, v, b — уздовж, dy — від полотна до центра (чи y — у світі), h — пів висоти, m — матеріал сітки, c — матеріал колізії, f — прапорці, gr — волокна, bev, ry — поворот } ───────── */
const cache = new Map();
export function members(g) {
  const key = JSON.stringify([g.kind, g.x, g.z, g.len, g.y0, g.y1, g.ab, g.piers]); if (cache.has(key)) return cache.get(key);
  const M = [], H = g.len / 2, W = g.w / 2, [A, B] = g.ab, K = g.kind, add1 = o => { M.push({ f: 0, h: .1, bev: .006, ...o }); }, seg = (v0, v1, step, f) => { const n = max(1, round((v1 - v0) / step)); for (let i = 0; i < n; i++) f(lerp(v0, v1, (i + .5) / n), (v1 - v0) / n / 2, i, n); }, vis = -1, hid = null;
  const abut = (top, m, seat) => { for (const [e, v] of [[-1, A], [1, B]]) { const q = min(.7, H - abs(v)); add1({ u: 0, a: W - .04, v: e * (H + abs(v)) / 2, b: (H - abs(v)) / 2, y0: -1.8, dyTop: -top, m, c: 3, bev: .03, t: 'abut' }); if (seat) add1({ u: 0, a: W - .04, v: e * (H + abs(v) + q) / 2, b: (H - abs(v) - q) / 2, y0: 0, dyTop: -seat, m, c: 3, bev: .02, t: 'back' }); } };
  const n = round((g.len - .5) / PITCH[K]), post = lin(-H + .25, H - .25, n);
  if (K === 'concrete') {
    seg(-H, H, 1.5, (v, b) => add1({ u: 0, a: W, v, b, dy: -.30, h: .30, c: 3 })); abut(.60, 'concrete');
    // склепіння: стовпчики від дуги до плити; дуги спираються на опори (yS — п'ята)
    const [p, q] = g.piers, yS = .45, half = .60; g.arch = [[A, p - half], [p + half, q - half], [q + half, B]].map(([a, b]) => { const m = (a + b) / 2, r = (b - a) / 2, top = deckY(g, m) - .60 - .26; return { a, b, m, r, y: v => yS + (top - yS) * sqrt(max(0, 1 - ((v - m) / r) ** 2)) }; });
    for (const S of g.arch) seg(S.a, S.b, (S.b - S.a) / 12, (v, b) => { const y0 = S.y(v), y1 = deckY(g, v) - .60; if (y1 - y0 > .02) add1({ u: 0, a: W, v, b, y0, dyTop: -.60, c: 3 }); });
    for (const v of g.piers) { add1({ u: 0, a: W, v, b: half, y0: -1.8, dyTop: -.60, c: 3 }); for (const e of [-1, 1]) add1({ u: e * W, a: half * .7071, v, b: half * .7071, y0: -1.8, y1: yS + .35, c: 3, ry: PI / 4 }); }
    for (const e of [-1, 1]) { const u = e * (W - .17); for (const v of post) add1({ u, a: .13, v, b: .13, dy: .54, h: .54, m: 'concrete', c: 3, bev: .012, t: 'post' }); for (let i = 0; i < n; i++) { const v = (post[i] + post[i + 1]) / 2, b = (post[i + 1] - post[i]) / 2 - .13; add1({ u, a: .085, v, b: b + .02, dy: .93, h: .075, m: 'concrete', c: 3, bev: .010, t: 'rail' }); add1({ u, a: .055, v, b: b + .02, dy: .50, h: .055, m: 'concrete', c: 3, bev: .008, t: 'rail' }); } seg(-H, H, 2.75, (v, b) => { add1({ u, a: .17, v, b, dy: .07, h: .09, c: 3, m: 'concrete', bev: .012, t: 'kerb' }); add1({ u, a: .15, v, b, dy: .56, h: .52, c: 3, f: 4 }); }); }
  }
  if (K === 'steel') {
    seg(-H, H, 1.5, (v, b) => add1({ u: 0, a: W, v, b, dy: -.03, h: .03, c: 2 })); abut(.62, 'concrete', .06);
    const T0 = A - .55, T1 = B + .55, np = round((T1 - T0) / 3.9), N = lin(T0, T1, np), U = W + .16; g.truss = { N, U };
    for (let i = 0; i < np; i++) { const v = (N[i] + N[i + 1]) / 2, b = (N[i + 1] - N[i]) / 2; for (const e of [-1, 1]) { add1({ u: e * U, a: .11, v, b, dy: -.12, h: .16, m: 'paint', c: 2, bev: 0, t: 'chord' }); if (i && i < np - 1) add1({ u: e * U, a: .12, v, b, dy: TH, h: .12, m: 'paint', c: 2, bev: 0, t: 'chord' }); } for (const u of [-1.45, 0, 1.45]) add1({ u, a: .055, v, b, dy: -.18, h: .12, m: 'paint', c: 2, bev: 0, t: 'chord' }); }
    N.forEach((v, i) => { add1({ u: 0, a: U - .11, v: cl(v, T0 + .12, T1 - .12), b: .09, dy: -.42, h: .20, m: 'paint', c: 2, bev: 0, t: 'cross' }); if (i && i < np) { for (const e of [-1, 1]) add1({ u: e * U, a: .085, v, b: .085, dy: TH / 2, h: TH / 2 - .10, m: 'paint', c: 2, bev: 0, t: 'vert' }); add1({ u: 0, a: U, v, b: .08, dy: TH, h: .10, m: 'paint', c: 2, bev: 0, t: 'cross' }); } });
    // розкоси: тонкі — колізія стосиком коробочок
    g.diag = []; for (let i = 0; i < np; i++) { const up = i < np / 2, end = !i || i === np - 1, r = end ? .12 : .06, v0 = up ? N[i] : N[i + 1], v1 = up ? N[i + 1] : N[i], a = end ? [v0, .0] : [v1, .05], b = end ? [v1, TH] : [v0, TH - .05]; for (const e of [-1, 1]) { g.diag.push([e * U, ...a, ...b, r, end]); const m = end ? 14 : 12; for (let q = 0; q < m; q++) { const t = (q + .5) / m; add1({ u: e * U, a: r, v: lerp(a[0], b[0], t), b: r + abs(b[0] - a[0]) / m * .35, dy: lerp(a[1], b[1], t), h: (b[1] - a[1]) / m / 2, c: 2 }); } } }
    for (const e of [-1, 1]) { const u = e * (W - .05); for (const v of post) if (v < T0 || v > T1 || !N.some(q => abs(q - v) < .5)) add1({ u, a: .03, v, b: .03, dy: .52, h: .52, m: 'paint', c: 2, bev: 0, t: 'post' }); for (let i = 0; i < n; i++) { const v = (post[i] + post[i + 1]) / 2, b = (post[i + 1] - post[i]) / 2; for (const [dy, r] of [[1.04, .032], [.56, .024]]) add1({ u, a: r, v, b, dy, h: r, m: 'paint', c: 2, bev: 0, t: 'pipe' }); } seg(-H, H, 2.75, (v, b) => { add1({ u, a: .05, v, b, dy: .56, h: .52, c: 2, f: 4 }); add1({ u: e * (W - .02), a: .012, v, b, dy: .06, h: .09, m: 'paint', c: 2, bev: 0, t: 'chord' }); }); }
  }
  if (K === 'wood' || K === 'foot') {
    const F = K === 'foot', bt = F ? .023 : .027, sh = F ? .12 : .15, st = F ? [-.95, 0, .95] : [-1.75, -.6, .6, 1.75], sw = F ? .06 : .08, P = [A, ...g.piers, B];
    seg(-H, H, 1.5, (v, b) => add1({ u: 0, a: W, v, b, dy: -bt, h: bt, c: 1 })); abut(UNDER[K], F ? 'wood_d' : 'concrete', bt * 2); g.boards = [F ? .165 : .205, bt];
    for (let i = 0; i + 1 < P.length; i++) { const a = P[i] - (i ? 0 : .5), b = P[i + 1] + (i + 2 < P.length ? 0 : .5), m = max(1, round((b - a) / 3)); for (const u of st) for (let q = 0; q < m; q++) add1({ u: u + (i % 2 ? .02 : -.02), a: sw, v: lerp(a, b, (q + .5) / m), b: (b - a) / m / 2, dy: -bt * 2 - sh, h: sh, m: q ? null : 'wood_d', c: 1, gr: 'z', bev: .012, t: 'string', full: [a, b] }); }
    const cap = F ? .09 : .14, cy = -bt * 2 - sh * 2 - cap; for (const v of g.piers) { add1({ u: 0, a: W - (F ? .02 : .10), v, b: F ? .10 : .16, dy: cy, h: cap, m: 'wood_d', c: 1, gr: 'x', bev: .012, t: 'cap' }); if (F) for (const e of [-1, 1]) add1({ u: e * (W - .30), a: .10, v, b: .10, y0: -1.8, dyTop: cy - cap, m: 'wood_d', c: 1, gr: 'y', bev: .018, t: 'pile' }); else add1({ u: 0, a: W - .30, v, b: .36, y0: -1.8, dyTop: cy - cap, m: 'concrete', c: 3, bev: .05, t: 'pier' }); }
    for (const e of [-1, 1]) { const u = e * (W - (F ? .06 : .09)), pw = F ? .045 : .065; for (const v of post) add1({ u, a: pw, v, b: pw, dy: F ? .42 : .42, h: F ? .62 : .64, m: 'wood_d', c: 1, gr: 'y', bev: .008, t: 'post' }); const j = n >> 1; for (const [dy, a, h, o] of F ? [[1.055, .060, .020, 0], [.60, .016, .060, -.061]] : [[1.075, .080, .025, 0], [.68, .018, .070, -.083], [.36, .018, .070, -.083]]) for (let i = 0; i < n; i += 2) { const i1 = min(n, i + 2), v0 = post[i], v1 = post[i1]; add1({ u: u + e * o, a, v: (v0 + v1) / 2, b: (v1 - v0) / 2, dy, h, m: 'wood', c: 1, gr: 'z', bev: .004, t: 'rail' }); }
      if (!F) seg(-H, H, 4, (v, b) => add1({ u: e * (W - .22), a: .07, v, b: b - .01, dy: .07, h: .07, m: 'wood_d', c: 1, gr: 'z', bev: .012, t: 'kerb' })); seg(-H, H, 2.75, (v, b) => add1({ u, a: .09, v, b, dy: .55, h: .54, c: 1, f: 4 })); }
  }
  cache.set(key, M); return M;
}

/* колізія: похилі довгі шматки діляться, щоб прямий ящик не відходив від намальованого більше ніж на 2 см */
export function bridgeBoxes(g, hAt) {
  bridgePlan(g, hAt); const O = [], c = ncos(g.yaw), s = nsin(g.yaw), R = v => +v.toFixed(3); for (const m of members(g)) { if (m.c === undefined || m.t === 'back' && m.b < .02) continue; const n = m.dy === undefined ? 1 : max(1, ceil(abs(slope(g, m.v)) * m.b / .022)); for (let i = 0; i < n; i++) { const v = m.v - m.b + (i + .5) / n * 2 * m.b, b = m.b / n, d = deckY(g, v), y1 = m.dy !== undefined ? d + m.dy + m.h : m.y1 ?? d + m.dyTop, y0 = m.dy !== undefined ? d + m.dy - m.h : m.y0; O.push([R(g.x + c * m.u + s * v), R((y0 + y1) / 2), R(g.z - s * m.u + c * v), R(m.a), R((y1 - y0) / 2), R(b), g.yaw + (m.ry || 0), m.c, m.f]); } } return O;
}

/* ───────── сітка ───────── */
export function bridge(k, l, g) {
  const Mm = members(g), H = g.len / 2, W = g.w / 2, K = g.kind, D = v => deckY(g, v), F = K === 'foot', far = l > 1, B = b => l ? 0 : b;
  /* брусок між v0 і v1, що йде за полотном: a — пів ширини, y0/y1 — від полотна */
  const run = (u, a, v0, v1, y0, y1, bev, o = {}) => { const C = []; for (let q = 0; q < 8; q++) { const v = q & 4 ? v1 : v0; C.push([u + (q & 1 ? a : -a), D(v) + (q & 2 ? y1 : y0), v]); } k.hexa(C, bev, o); };
  const long = (u, a, v0, v1, y0, y1, bev, step, o) => { const n = max(1, round((v1 - v0) / step)); for (let i = 0; i < n; i++) run(u, a, lerp(v0, v1, i / n), lerp(v0, v1, (i + 1) / n), y0, y1, bev, { ...o, skip: (o?.skip || 0) | (i ? FACE.nz : 0) | (i < n - 1 ? FACE.pz : 0) }); };
  for (const m of Mm) { if (!m.m) continue; if (far && (m.t === 'kerb' || m.t === 'string')) continue; k.m(m.m).wear(m.c === 1 ? k.r(.05, .35) : m.t === 'post' ? k.r(.35) : .12).dirt(m.t === 'kerb' ? .5 : m.c === 3 ? .15 : .1); const o = { g: m.gr, end: m.gr ? 'end' : undefined };
    if (m.t === 'abut' || m.t === 'back' || m.t === 'pile' || m.t === 'pier') { const y = v => D(v) + m.dyTop, C = [], bk = m.t === 'back'; if (bk && m.b < .03) continue; const tp = m.t === 'pier' ? 1.12 : 1, ma = bk ? m.a - .03 : m.a; for (let q = 0; q < 8; q++) { const e = q & 4 ? 1 : -1, v = m.v + e * (m.b * (q & 2 ? 1 : tp) - (bk && e * m.v > 0 ? .03 : 0)), t = q & 2; C.push([m.u + (q & 1 ? ma : -ma) * (t ? 1 : tp), t ? y(v) : m.y0, v]); } if (m.t === 'abut' && F) { crib(k, l, g, m); continue; } if (m.t === 'abut') wing(k, l, g, m); k.hexa(C, B(m.bev), m.t === 'pier' && !far ? { ...o, skip: FACE.py } : o); if (m.t === 'pier' && !far) { k.m('concrete').wear(.3).dirt(.1); k.box(m.u, D(m.v) + m.dyTop - .12, m.v, m.a + .06, .12, m.b + .06, B(.02)); } continue; }
    if (m.t === 'string') { long(m.u, m.a, m.full[0], m.full[1], m.dy - m.h, m.dy + m.h, B(m.bev), 6, o); continue; }
    if (m.t === 'pipe') { if (far) { run(m.u, m.a * 1.6, m.v - m.b, m.v + m.b, m.dy - m.h * 1.6, m.dy + m.h * 1.6, 0); continue; } k.tube([[m.u, D(m.v - m.b) + m.dy, m.v - m.b], [m.u, D(m.v + m.b) + m.dy, m.v + m.b]], m.a, l ? 5 : 8, {}); continue; }
    if (m.t === 'vert' && !far) { const w = m.a, y0 = D(m.v) + m.dy - m.h, y1 = D(m.v) + m.dy + m.h; k.box(m.u, (y0 + y1) / 2, m.v, .007, m.h, w - .01, 0); for (const e of [-1, 1]) k.box(m.u, (y0 + y1) / 2, m.v + e * (w - .008), w, m.h, .008, 0); continue; }
    if (m.t === 'post' && m.c === 1) { const s = .012; k.in(m.u, D(m.v) + m.dy, m.v, k.s(.05), k.s(s), k.s(s), () => k.box(0, 0, 0, m.a, m.h + k.s(.012), m.b, B(m.bev), { ...o, tx: .92, tz: .92 })); continue; }
    run(m.u, m.a, m.v - m.b, m.v + m.b, m.dy - m.h + (m.t === 'rail' && m.c === 1 ? k.s(.006) : 0), m.dy + m.h, far ? 0 : B(m.bev), o); }
  if (K === 'concrete') concreteTop(k, l, g, run, long); if (K === 'steel') steelTop(k, l, g, run, long);
  if (F || K === 'wood') { // настил: кожна дошка своя
    const [bw, bt] = g.boards; if (far) { k.m('wood').wear(.3).dirt(.35); long(0, W, -H, H, -bt * 2, 0, 0, 6, { g: 'x' }); } else { const n = round(g.len / bw), p = g.len / n; for (let i = 0; i < n; i++) { const v = -H + p * (i + .5), d = k.r() < .12 ? k.r(.02, .07) : k.r(.02), e = k.s(F ? .008 : .018), r = k.r(); k.m(r < .12 ? 'wood_n' : r < .4 ? 'wood_d' : 'wood').wear(k.r(.1, .5)).dirt(.30 + k.r(.2)); const a = k.s(l ? .0014 : .0019), C = []; for (let q = 0; q < 8; q++) { const x = q & 1 ? W + e : -W + e, z = v + (q & 4 ? 1 : -1) * (p / 2 - (l ? .003 : .004 + k.r(.004))) + (q & 1 ? a : -a) * 2; C.push([x, D(z) + (q & 2 ? -d * .12 : -bt * 2), z]); } k.hexa(C, B(.004), { g: 'x', end: 'end', skip: l ? FACE.ny : 0 }); if (!l) { k.m('iron').wear(.2); for (const u of F ? [-.95, .95] : [-1.75, -.6, .6, 1.75]) k.box(u + k.s(.012), D(v) - d * .12 + .0005, v + k.s(.03), .007, .003, .007, 0, { skip: FACE.ny }); } } }
    if (!far) for (const m of Mm) if (m.t === 'post' && !l) { k.m('iron').wear(.3); const e = sign(m.u); for (const y of [-.13, .05]) k.box(m.u - e * (m.a + .003), D(m.v) + y, m.v, .008, .016, .016, .003); }
  }
}
/* упор пішохідного мосту: зруб із колод, засипаний землею */
function crib(k, l, g, m) { const e = sign(m.v), W = m.a, y1 = v => deckY(g, v) + m.dyTop, vf = m.v - e * m.b, n = 9; if (l > 1) { k.m('wood_d'); k.box(0, (y1(vf) - 1.8) / 2, m.v, W, (y1(vf) + 1.8) / 2, m.b, 0); return; } const top = y1(vf), h = .23; k.m('soil').dirt(0); k.box(0, (top - 1.8) / 2 - .02, m.v + e * .08, W - .09, (top + 1.8) / 2, m.b - .09, 0); for (let i = 0; i < n; i++) { const y = top - h * (i + .5); if (y < -.6) break; for (const [p, q] of [[[-W - .06, y, vf + e * .10], [W + .06, y, vf + e * .10]], [[-W + .1, y - h / 2, vf - e * .02], [-W + .1, y - h / 2, m.v + e * m.b]], [[W - .1, y - h / 2, vf - e * .02], [W - .1, y - h / 2, m.v + e * m.b]]]) { k.m('wood_d').wear(.15).dirt(.3); k.tube([p, q], .108 + k.s(.006), l ? 6 : 10, { cap: 1, end: 'cutg' }); } } }
/* крила бетонного упору: тримають насип обабіч дороги */
function wing(k, l, g, m) { if (l > 1) return; const e = sign(m.v), W = m.a, vf = m.v - e * m.b; k.m('concrete').wear(.2).dirt(.2); for (const s of [-1, 1]) { const y = deckY(g, m.v) + m.dyTop; for (const q of [.32, .72]) k.box(s * (W + .004), y - 1.6 * q, m.v, .012, .012, m.b - .06, 0); } }
function concreteTop(k, l, g, run, long) {
  const H = g.len / 2, W = g.w / 2, D = v => deckY(g, v), far = l > 1, half = .60, yS = .45;
  // проїзна частина: асфальт із латками й тріщинами, бруд попід бордюром
  const vs = lin(-H, H, far ? 6 : l ? 12 : 24), us = far ? [-W + .33, W - .33] : [-W + .33, -W + .62, -W + 1.3, -1.1, 1.1, W - 1.3, W - .62, W - .33]; k.m('asphalt').dirt(.1); k.panel((u, v) => [u, D(v) + .001, v], us, vs.slice().reverse(), { inv: 0, nrm: () => [0, 1, 0], uv: (u, v) => [u, v], wear: u => .05 }); 
  // дуги: лице мосту, склепіння, кільце з каменів
  for (const S of g.arch) { const n = far ? 8 : l ? 14 : 24, V = Array.from({ length: n + 1 }, (_, i) => S.m - cos(i / n * PI) * S.r); k.m('concrete').wear(.12).dirt(.08); for (const e of [-1, 1]) { const A = V.map(v => [e * W, S.y(v), v]), C = V.map(v => [e * W, D(v) - .30, v]); e > 0 ? k.strip(C, A, { n: [1, 0, 0], uv: p => [p[2], p[1]] }) : k.strip(A, C, { n: [-1, 0, 0], uv: p => [p[2], p[1]] }); }
    k.wear(.05).dirt(.05); k.strip(V.map(v => [W, S.y(v), v]), V.map(v => [-W, S.y(v), v]), { n: i => { const v = V[i], d = (S.y(v + .01) - S.y(v - .01)) / .02 || 0, L = sqrt(1 + min(d * d, 400)); return v < S.a + .02 ? [0, 0, 1] : v > S.b - .02 ? [0, 0, -1] : [0, -1 / L, cl(d, -20, 20) / L]; }, uv: p => [p[0], p[2] + p[1]] });
    if (!far) { const m = 2 * round(S.r * 2.4) + 1; for (const e of [-1, 1]) for (let i = 0; i < m; i++) { const q = j => { const t = PI * j / m, v = S.m - cos(t) * S.r, y = S.y(v), nx = -cos(t) * S.r, ny = sin(t) * S.r * 1.0, L = sqrt(nx * nx + ny * ny); return [v, y, nx / L, ny / L]; }, a = q(i + .03), b = q(i + .97), h = i === m >> 1 ? .46 : .34, C = []; for (let c = 0; c < 8; c++) { const p = c & 4 ? b : a, r = c & 2 ? h : -.015; C.push([c & 1 ? (e > 0 ? W + .045 : -W + .10) : (e > 0 ? W - .10 : -W - .045), p[1] + p[3] * r, p[0] + p[2] * r]); } k.m('stone_w').wear(k.r(.1, .4)).dirt(.05); k.hexa(C, l ? 0 : .012); } } }
  // бики: загострені носи, шапки
  for (const v of g.piers) { k.m('stone_w').wear(.15).dirt(.2); const n = far ? 0 : .02, P = [[W + half, 0], [W, half], [-W, half], [-W - half, 0], [-W, -half], [W, -half]], y1 = yS + .35; k.fr([0, 0, v], [1, 0, 0], [0, 0, -1], [0, 1, 0], () => { k.prism(P, -1.8, y1, n); k.m('concrete').wear(.25); const Q = P.map(([x, y]) => [x * 1.012, y * 1.10]); if (!far) k.prism(Q, y1 - .02, y1 + .14, .02); }); k.m('concrete').dirt(.1); for (const e of [-1, 1]) { const a = [e * (W + half), y1 + .14, v], q = [e * W, y1 + .95, v], b = [e * W, y1 + .14, v + half], c = [e * W, y1 + .14, v - half]; if (!far) { k.poly(e > 0 ? [a, q, b] : [a, b, q]); k.poly(e > 0 ? [a, c, q] : [a, q, c]); } const lo = yS + .3, hi = D(v) - .3; k.poly((e > 0 ? [[-1, lo], [1, lo], [1, hi], [-1, hi]].reverse() : [[-1, lo], [1, lo], [1, hi], [-1, hi]]).map(([t, y]) => [e * W, y, v + t * half])); } }
  // лице над упорами й карниз
  for (const [a, b] of [[-H, g.ab[0]], [g.ab[1], H]]) for (const e of [-1, 1]) { k.m('concrete').wear(.12).dirt(.1); const P = [[a, 0], [b, 0], [b, 1], [a, 1]].map(([v, t]) => [e * W, t ? D(v) - .30 : -.8, v]); k.poly(e > 0 ? P.slice().reverse() : P); }
  k.m('concrete').wear(.3).dirt(.15); for (const e of [-1, 1]) long(e * (W + .02), .07, -H + .015, H - .015, -.34, .145, l ? 0 : .015, far ? 8 : 3.3);
  if (!l) { k.m('core'); for (const v of [...g.piers, ...g.ab]) k.box(0, D(v) + .0025, v, W - .34, .002, .018, 0); k.m('zinc').wear(.3); for (const v of [-9, -3, 3, 9]) for (const e of [-1, 1]) k.rod([e * (W - .1), D(v) - .28, v + .8], [e * (W + .26), D(v) - .36, v + .8], .045, 7, { cap: [0, 1], end: 'core' }); }
}
function steelTop(k, l, g, run, long) {
  const H = g.len / 2, W = g.w / 2, D = v => deckY(g, v), far = l > 1, { N, U } = g.truss, np = N.length - 1;
  // настил зі сталевих листів, шви накрито смугами
  if (far) { k.m('rust'); long(0, W - .02, -H + .02, H - .02, -.06, 0, 0, 6); } else { const n = round(g.len / 1.9), p = g.len / n; for (let i = 0; i < n; i++) for (const e of [-1, 1]) { const v = -H + p * i; k.m(k.r() < .25 ? 'paint_g' : 'rust').wear(k.r(.15, .5)).dirt(.35); run(e * W / 2, W / 2 - .02, v + .004, v + p - .004, -.03, k.s(.002) - .001, l ? 0 : .003, { skip: FACE.ny }); } if (!l) { k.m('iron').wear(.5); for (let i = 1; i < n; i++) { const v = -H + p * i; run(0, W - .06, v - .035, v + .035, -.01, .006, 0, { skip: FACE.ny }); } long(0, .035, -H, H, -.01, .0085, 0, 1.9, { skip: FACE.ny }); } }
  for (const [j, [u, v0, y0, v1, y1, r, end]] of g.diag.entries()) { const du = .045 - (j >> 1 & 1) * .011; k.m('paint').wear(end ? .15 : .25).dirt(.05); const p = [u, D(v0) + y0, v0], q = [u, D(v1) + y1, v1]; if (far || end) { k.bar(p, q, [1, 0, 0], r * (1.92 - (j >> 1 & 1) * .14), r * 2, 0, { end: null }); continue; } for (const e of [-1, 1]) k.bar([u + e * du, p[1], p[2]], [u + e * du, q[1], q[2]], [0, 0, 1], .11, .010, 0, { end: null }); if (!l) for (const t of [.25, .5, .75]) { const c = add(p, sub(q, p), t); k.box(c[0], c[1], c[2], .045, .03, .03, 0); } }
  if (far) return;
  // косинки у вузлах, заклепки, верхні в'язі
  for (let i = 0; i <= np; i++) for (const e of [-1, 1]) { const v = N[i], top = i > 0 && i < np; for (const [y, s] of top ? [[.02, 1], [TH, -1]] : [[.02, 1]]) { k.m('paint').wear(.3); for (const q of [-1, 1]) { const x = e * U + q * .125; k.fr([x, D(v) + y, v], [0, 0, 1], [0, 1, 0], [-1, 0, 0], () => k.prism([[-.42, -.114 * s], [.42, -.114 * s], [.42, .10 * s], [.16, .46 * s], [-.16, .46 * s], [-.42, .10 * s]], -.006, .006, 0)); if (!l) { k.m('iron').wear(.3); for (const [a, b] of [[-.32, 0], [-.16, 0], [0, 0], [.16, 0], [.32, 0], [-.07, .2], [.07, .2], [-.07, .34], [.07, .34]]) k.box(x + q * .010, D(v) + y + b * s, v + a, .008, .014, .014, .004); k.m('paint'); } } } }
  k.m('paint').wear(.2); for (let i = 1; i + 1 < np; i++) { const a = N[i], b = N[i + 1]; for (const e of [-1, 1]) k.bar([-e * U, D(a) + TH, a], [e * U, D(b) + TH, b], [0, 1, 0], .07, .012, 0, { end: null }); }
  // портали на в'їздах: балка з косинцями; габаритна планка
  for (const [i, s] of [[1, -1], [np - 1, 1]]) { const v = N[i] + s * .02; k.m('paint'); for (const e of [-1, 1]) k.bar([e * (U - .1), D(v) + TH - .85, v], [e * (U - .95), D(v) + TH - .06, v], [0, 0, 1], .10, .012, 0, { end: null }); k.box(0, D(v) + TH - .34, v, U - .12, .012, .05, 0); }
  // підвіска під фермою: опорні подушки
  k.m('iron'); for (const v of [N[0], N[np]]) for (const e of [-1, 1]) k.box(e * U, D(v) - .45, v, .16, .164, .2, l ? 0 : .01);
}
