/* tools/br3_pack_soldier.mjs — боєць для гри. Поки нема art/soldier/soldier.glb — підставний: манекен художника (collider.npz: та сама статура й ваги кісток) в «одязі», плюс прості шоломи, бронежилети, рюкзаки.
   Мітки вершин: mask — що це за річ (0 завжди видно; 1…3 шолом рівня 1…3, 4 — голова без шолома; 5…7 бронежилет 1…3; 8, 9 рюкзак 1, 2), mat — матеріал:
     0 обличчя (балаклава) 1 куртка 2 штани 3 рукавиці 4 черевики 5 шолом 6 бронежилет 7 рюкзак 8 окуляри 9 ремені й підсумки 10 гума, підошва */
import fs from 'fs'; import { Geo } from './br3_meshkit.mjs'; import { BI, JOINT, BN } from '../public/br3/render/skel.js';
const cl = (v, a, b) => v < a ? a : v > b ? b : v, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const MASK = { any: 0, h1: 1, h2: 2, h3: 3, bare: 4, v1: 5, v2: 6, v3: 7, b1: 8, b2: 9 };
function mannequin(npz, file) {
  const d = npz(file), P = d.P.data, F = d.F.data, W = d.W.data, nb = d.W.shape[1], n = d.P.shape[0], g = new Geo();
  for (let i = 0; i < n; i++) { let a = 0, b = 0, wa = -1, wb = -1; for (let k = 0; k < nb; k++) { const w = W[i * nb + k]; if (w > wa) { wb = wa; b = a; wa = w; a = k; } else if (w > wb) { wb = w; b = k; } } g.set({ bone: a, bone2: wb > 0 ? b : a, w: wa / (wa + Math.max(0, wb)) }); g.v(-P[i * 3], P[i * 3 + 2], P[i * 3 + 1], 0, 1, 0); }
  const m = F.length / 4; let vol = 0; for (let t = 0; t < m; t++) { const q = [F[t * 4], F[t * 4 + 1], F[t * 4 + 2], F[t * 4 + 3]]; g.t(q[0], q[1], q[2]).t(q[0], q[2], q[3]); }
  for (let t = 0; t < g.I.length; t += 3) { const [a, b, c] = [g.I[t], g.I[t + 1], g.I[t + 2]].map(v => v * 3), p = g.P; vol += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]); } if (vol < 0) for (let t = 0; t < g.I.length; t += 3) { const x = g.I[t + 1]; g.I[t + 1] = g.I[t + 2]; g.I[t + 2] = x; } return g.smooth();
}
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = t => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k); let r = 0; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) r += hash(i + a, j + b, k + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w); return r * 2 - 1; };
/* одяг: зсув уздовж нормалі зі складками біля суглобів, матеріал за місцем */
function dress(g) {
  const part = i => { const b = BN[g.B[i * 2]]; return b; };
  for (let i = 0; i < g.n; i++) { const x = g.P[i * 3], y = g.P[i * 3 + 1], z = g.P[i * 3 + 2], b = part(i); let k = .012, m = 1; const arm = /^(arm|fore)/.test(b), hand = /^(hand|fing)/.test(b), leg = /^(thigh|shin)/.test(b), foot = /^(foot|toe)/.test(b);
    if (b === 'head' || (b === 'neck' && y > 1.50)) { m = 0; k = .004; } else if (hand) { m = 3; k = .003; } else if (foot || (b.startsWith('shin') && y < .235)) { m = 4; k = .009 + .010 * sm(.03, .0, y); } else if (leg || (b === 'hips' && y < 1.0)) { m = 2; k = .015; } else m = 1;
    if (m === 1 || m === 2) { let f = noise(x * 26, y * 34, z * 26) * .5 + noise(x * 60, y * 70, z * 60) * .22; const s = x > 0 ? 'L' : 'R', dd = j => Math.hypot(x - JOINT[j][0], y - JOINT[j][1], z - JOINT[j][2]), q = Math.max(sm(.16, .04, dd('fore' + s)), sm(.18, .05, dd('shin' + s)), sm(.14, .03, Math.abs(y - .27)) * (leg ? 1 : 0), sm(.15, .05, dd('thigh' + s)) * .6); f += q * .55 * Math.sin((y * 95 + x * 30 + noise(x * 14, y * 14, z * 14) * 5)); k += f * .0052 * (1 + q); }
    g.P[i * 3] += g.N[i * 3] * k; g.P[i * 3 + 1] = Math.max(foot || m === 4 ? .0 : -1, y + g.N[i * 3 + 1] * k); g.P[i * 3 + 2] += g.N[i * 3 + 2] * k; if (m === 4 && y < .018) m = 10; g.M[i * 3 + 2] = m; g.M[i * 3] = b === 'head' && y > 1.70 ? MASK.any : 0; }
  return g.smooth();
}
function gear(q) {      // q: 0 докладно, 1 середнє, 2 далеке
  const g = new Geo(), bv = q > 1 ? 0 : .012, C = { bone: BI.chest, bone2: BI.chest, w: 1 }, SP = { bone: BI.spine, bone2: BI.chest, w: .5 }, H = { bone: BI.head, bone2: BI.head, w: 1 }, HP = { bone: BI.hips, bone2: BI.spine, w: .75 };
  // шоломи
  const nu = [28, 16, 8][q], nv = [9, 5, 3][q], hel = (mask, grow, cut) => { g.set({ ...H, mask, mat: 5 }).dome(0, 1.708, -.004, .104 + grow, .118 + grow, .124 + grow, nu, nv, cut, (p, t) => 1 + .05 * t * Math.max(0, Math.cos(p)) + .035 * t * Math.max(0, -Math.cos(p)) + .03 * t * Math.abs(Math.sin(p))); };
  hel(MASK.h1, .000, -.16); hel(MASK.h2, .004, -.20); hel(MASK.h3, .008, -.26);
  for (const k of [MASK.h2, MASK.h3]) if (q < 2) { g.set({ mask: k, mat: 9 }).box(0, 1.765, .122, .020, .024, .010, .004).box(.113, 1.715, .0, .008, .013, .055, .004).box(-.113, 1.715, .0, .008, .013, .055, .004); }
  if (q < 2) { g.set({ mask: MASK.h3, mat: 9 }).box(.100, 1.665, -.004, .017, .036, .028, .010).box(-.100, 1.665, -.004, .017, .036, .028, .010); }
  if (q < 2) g.set({ mask: 0, mat: 8 }).box(0, 1.690, .096, .064, .025, .018, .012);           // окуляри
  // бронежилети: плити, боки, плечі, підсумки
  for (const [mask, d, hy, side, extra] of [[MASK.v1, 0, .150, .07, 0], [MASK.v2, .006, .165, .085, 1], [MASK.v3, .012, .180, .10, 2]]) {
    g.set({ ...C, mask, mat: 6 }).box(0, 1.292, .128 + d, .138, hy, .021 + d * .5, bv * 1.6).box(0, 1.305, -.146 - d, .142, hy + .01, .021 + d * .5, bv * 1.6);
    g.set({ ...SP, mask, mat: 6 }).box(.168 + d, 1.20, -.008, .013, side, .118, bv).box(-.168 - d, 1.20, -.008, .013, side, .118, bv);
    if (q < 2) { g.set({ ...C, mask, mat: 9 }); for (const s of [1, -1]) g.box(s * .098, 1.478, -.006, .026, .012, .120, .008, [1, 0, 0, 0, Math.cos(.05), Math.sin(.05), 0, -Math.sin(.05), Math.cos(.05)]); }
    g.set({ ...SP, mask, mat: 9 }); for (const x of q < 2 ? [.088, 0, -.088] : [0]) g.box(x, 1.175, .165 + d * 1.6, q < 2 ? .037 : .125, .068, .017, bv);
    if (q < 2) g.box(.158, 1.13, .10, .022, .052, .036, bv).box(-.165, 1.14, .06, .026, .058, .045, bv).box(.125, 1.31, -.178, .032, .062, .022, bv);
    if (extra === 2) { g.set({ ...C, mask, mat: 6 }).box(.170, 1.415, -.004, .044, .060, .066, bv * 1.5).box(-.170, 1.415, -.004, .044, .060, .066, bv * 1.5); g.set({ ...HP, mask, mat: 6 }).box(0, .905, .122, .085, .075, .012, bv); } }
  g.set({ ...HP, mask: 0, mat: 9 }).box(0, 1.012, .004, .158, .019, .112, bv); if (q < 2) g.box(.165, .965, .045, .024, .062, .046, bv).box(-.170, .935, .030, .022, .085, .036, bv).box(.10, .97, -.115, .05, .045, .022, bv);
  // рюкзаки
  for (const [mask, w, h, d, y] of [[MASK.b1, .130, .185, .062, 1.29], [MASK.b2, .160, .255, .092, 1.27]]) { g.set({ ...C, mask, mat: 7 }).box(0, y, -.170 - d, w, h, d, bv * 3.2); if (q < 2) { g.box(0, y - h * .35, -.178 - d * 2, w * .78, h * .48, .026, .014).box(0, y + h * .78, -.170 - d, w * .92, h * .18, d * 1.04, .016); if (mask === MASK.b2) g.box(w + .018, y - .06, -.17 - d, .020, h * .52, d * .7, .012).box(-w - .018, y - .06, -.17 - d, .020, h * .52, d * .7, .012); } }
  // наколінники
  if (q < 2) for (const s of ['L', 'R']) { const k = JOINT['shin' + s]; g.set({ bone: BI['shin' + s], bone2: BI['thigh' + s], w: .6, mask: 0, mat: 9 }).box(k[0], k[1] - .004, k[2] + .062, .046, .060, .013, .012); }
  return g;
}
export async function soldierStandin({ ART, npz }) {
  const f = ART + '/soldier/work/collider.npz'; const body = dress(mannequin(npz, f)); const L = [5600, 2100, 640, 190].map(t => { const b = body.lod(t); return b; }), G = [gear(0), gear(1), gear(2)], mk = (b, g) => { const o = new Geo(); o.add(b); o.add(g); return o; };
  return { L0: mk(L[0], G[0]), L1: mk(L[1], G[1]), L2: mk(L[2], G[2]), L3: mk(L[3], G[2]), extra: { bones: BN, mask: MASK, standin: 1 } };
}
