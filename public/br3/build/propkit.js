/* ══════════════════════════════════════════════════════════════
   build/propkit.js — «верстат» для речей із коду: дошки, камені, труби, точені форми, гнуті панелі. Без DOM і без THREE (node і браузер).
     const k = new Kit(зерно); k.m('wood'); k.box(0, .5, 0, .4, .5, .02, .004, { g: 'y' }); … const mesh = k.done();
   mesh = { P: Float32 ×3 (м), N: Float32 ×3, U: Float32 ×2 (м), M: Uint8 ×4 [матеріал, стертість, бруд, 255], S: Uint8 (зерно шматка), I: Uint32, nv, ni, lo, hi }
   Осі — як усюди в br3: +Z вперед, +Y угору, +X ліворуч; трикутники — проти годинникової, якщо дивитися зовні.
   Матеріал — номер рядка в MAT (нижче): який шар текстури, який колір, що під фарбою. Малює render/props.js.
   Хитрість із краями: фаска з'єднує дві грані їхніми ж вершинами, тож довжина згладженої нормалі посеред фаски < 1 — за цим шейдер сам знаходить стерті ребра.
   ══════════════════════════════════════════════════════════════ */
const { sqrt, sin, cos, PI, abs, min, max, floor, round, atan2 } = Math; export const TAU = PI * 2;
export const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const cl = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => sqrt(dot(a, a)), nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// гладкий шум у просторі, −1…1
const h3 = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 2147483648 - 1; };
export const noise3 = (x, y, z) => { const i = floor(x), j = floor(y), k = floor(z), q = t => t * t * (3 - 2 * t), a = q(x - i), b = q(y - j), c = q(z - k); let r = 0; for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) for (let w = 0; w < 2; w++) r += h3(i + u, j + v, k + w) * (u ? a : 1 - a) * (v ? b : 1 - b) * (w ? c : 1 - c); return r; };
export const fbm = (x, y, z, o = 3) => { let a = .5, s = 0, f = 1; for (let i = 0; i < o; i++) { s += a * noise3(x * f, y * f, z * f + i * 17.3); f *= 2.03; a *= .5; } return s; };

/* ───────── матеріали ─────────
   l — шар tex/walls.webp за назвою (нема — найближчий, див. render/props.js), t — середній колір (sRGB), k — наскільки видно малюнок шару, s — у скільки разів дрібніше,
   r — шорсткість, m — метал, n — сила рельєфу, e — колір стертих ребер і потертостей, w — як легко стирається, moss — мох і лишайник із затінку, dust — пил і сміття на верхніх гранях, soil — бризки землі знизу,
   f: 1 — фарбується кольором речі (tint), 2 — іржа шару лишається іржею, коли фарба змінює колір, 4 — листок із двох боків, 8 — солома й кора без блиску */
const Q = (n, l, t, o = {}) => ({ n, l, t, k: 1, s: 1, r: .85, m: 0, n1: 1, e: t, w: .3, moss: 0, dust: .5, soil: .6, f: 0, ...o });
export const MAT = [
  Q('rock', 'rock', '#716d65', { k: 1.25, n1: .8, e: '#8a867c', w: .22, moss: .75, r: .93, dust: .55, soil: 1, mv: .30 }),
  Q('stone', 'rock', '#6f6c64', { mv: .34, k: 1.1, s: 1, n1: 1, e: '#8e8a7f', w: .35, moss: .75, r: .92 }),
  Q('stone_w', 'rock', '#7b7060', { mv: .3, k: 1, s: 1.3, n1: 1, e: '#968d7d', w: .35, moss: .5, r: .92 }),
  Q('core', 'concrete', '#2e2a24', { k: .5, s: 1.5, r: 1, dust: 0, moss: .1 }),
  Q('concrete', 'concrete', '#8b887e', { k: 1, e: '#a5a196', w: .55, moss: .35, r: .9 }),
  Q('white', 'plaster', '#b9b4a6', { k: 1, e: '#8d8878', w: .5, moss: .25, r: .88 }),
  Q('brick', 'brick', '#7e5a4a', { k: 1, e: '#94705c', w: .3, moss: .25, r: .93 }),
  Q('wood', 'oldwood', '#7b7062', { k: 1.1, e: '#9a8f7d', w: .45, moss: .3, r: .88 }),
  Q('wood_d', 'oldwood', '#5a5044', { k: 1.1, e: '#7d7262', w: .4, moss: .4, r: .9 }),
  Q('wood_n', 'oldwood', '#93795a', { k: 1.2, e: '#a98e6b', w: .4, moss: .05, r: .86 }),
  Q('wood_p', 'pwood', '#7f9086', { k: 1, e: '#8b7f6c', w: .75, moss: .15, r: .8, f: 1 }),
  Q('end', 'oldwood', '#8c7a5f', { k: .9, s: 1.7, e: '#6b5d49', w: .3, moss: .2, r: .95 }),
  Q('bark', 'bark', '#5e4c3d', { k: .9, s: 1.7, n1: 1, e: '#8a7556', w: .5, moss: .8, r: .96, f: 8 }),
  Q('bark2', 'oak', '#5b5449', { k: .9, s: 1.7, n1: 1, e: '#8a7556', w: .5, moss: .6, r: .96, f: 8 }),
  Q('cut', 'cut', '#80704f', { k: 1.25, mv: .22, e: '#6d5c41', w: .2, moss: .15, r: .95, f: 24, disc: 1, v: .55 }),
  Q('cutg', 'cut', '#6b645a', { k: 1.15, mv: .22, e: '#5a5247', w: .2, moss: .25, r: .95, f: 24, disc: 1, v: .5 }),
  Q('straw', 'straw', '#95845f', { k: 1.25, n1: 1.2, e: '#b09c70', w: .4, moss: .10, dust: .2, r: .95, f: 8, mv: .30, soil: .8 }),
  Q('paint', 'barrel', '#5f6f63', { k: .9, e: '#6d4a35', w: .42, r: .55, m: 0, dust: .55, f: 3 }),
  Q('car', 'barrel', '#77827f', { k: .55, n1: .22, e: '#69452f', w: .30, r: .36, m: 0, dust: .8, soil: 1, f: 3, mv: .05, v: .02 }),
  Q('paint_g', 'barrel', '#6b6d68', { k: .7, e: '#5b3f2f', w: .42, r: .5, m: .1, dust: .5, f: 2 }),
  Q('rust', 'barrel', '#6a4230', { k: 1.1, e: '#85583c', w: .3, r: .92, m: .1, dust: .4 }),
  Q('steel', 'concrete', '#6d6e6c', { k: .5, s: 2.5, n1: .4, e: '#8d8d89', w: .5, r: .48, m: .75, dust: .35 }),
  Q('iron', 'barrel', '#4a3d35', { k: .6, s: 1.5, e: '#7a685c', w: .5, r: .72, m: .35, dust: .35 }),
  Q('zinc', 'corr', '#878a89', { k: .6, s: 1, n1: .25, e: '#9fa19f', w: .3, r: .5, m: .55, dust: .3, f: 2 }),
  Q('corr', 'corr', '#85827c', { k: 1, e: '#9fa19f', w: .3, r: .55, m: .4, dust: .3 }),
  Q('rubber', 'concrete', '#2b2a28', { k: .35, s: 3, n1: .5, e: '#3d3b37', w: .4, r: .88, dust: .8, soil: 1 }),
  Q('plastic', 'concrete', '#2f3032', { k: .3, s: 4, n1: .3, e: '#4a4a49', w: .5, r: .6, dust: .7 }),
  Q('glass', 'concrete', '#5d6c68', { k: .25, s: 3, n1: .05, e: '#9fb4ae', w: 1, r: .12, dust: .5, soil: .2, f: 4 }),
  Q('lamp', 'concrete', '#868a86', { k: .35, s: 3, n1: .1, e: '#a4a8a2', w: .2, r: .16, m: .62, dust: .6 }),
  Q('amber', 'concrete', '#9a4a1c', { k: .2, s: 3, n1: .1, e: '#b8682d', w: .2, r: .22, dust: .5 }),
  Q('redglass', 'concrete', '#6d1f18', { k: .2, s: 3, n1: .1, e: '#8f3a2c', w: .2, r: .22, dust: .5 }),
  Q('cloth', 'plaster', '#837d6a', { k: .35, s: 3, n1: .5, e: '#9a9480', w: .3, r: .97, dust: .4 }),
  Q('canvas', 'plaster', '#62634d', { k: .45, s: 2.2, n1: .6, e: '#7a7a62', w: .3, r: .96, dust: .5 }),
  Q('soil', 'concrete', '#5d5040', { k: .9, s: 2, n1: 1.6, e: '#6c5e4b', w: .2, r: 1, moss: .2, dust: 0 }),
  Q('char', 'concrete', '#211e1b', { k: .8, s: 2.5, n1: 1.5, e: '#4b4640', w: .4, r: 1, dust: .2 }),
  Q('porcelain', 'plaster', '#b6b4aa', { k: .25, s: 4, n1: .05, e: '#c9c7be', w: .2, r: .25, dust: .4 }),
  Q('plate', 'plaster', '#a7a497', { k: .5, s: 4, n1: .2, e: '#6d4a35', w: .8, r: .6, dust: .4, f: 1 }),
  Q('roof', 'slate', '#6f7268', { k: 1, e: '#8a8d82', w: .2, moss: .5, r: .92 }),
  Q('felt', 'concrete', '#3b3a38', { k: .8, s: 2, n1: 1, e: '#55534e', w: .3, r: .95, moss: .5, dust: .6 }),
  Q('gravel', 'concrete', '#7d786c', { k: 1.3, s: 3, n1: 2, e: '#8f8a7e', w: .3, r: .98, moss: .2, dust: 0 }),
  Q('chrome', 'concrete', '#a0a19d', { k: .3, s: 3, n1: .15, e: '#6d4a35', w: .55, r: .28, m: .9, dust: .4 }),
  Q('foam', 'plaster', '#8a7446', { k: .8, s: 4, n1: 1, e: '#a08a58', w: .3, r: 1, dust: .4 }),
  Q('seat', 'plaster', '#453c33', { k: .45, s: 4, n1: .4, e: '#5d5246', w: .5, r: .8, dust: .8 }),
  Q('grey', 'plaster', '#7c7d78', { k: .3, s: 3, n1: .3, e: '#989993', w: .4, r: .6, dust: .4, f: 1 }),
  Q('polymer', 'plaster', '#2c2d2c', { k: .15, s: 6, n1: .3, e: '#4c4d4a', w: .45, r: .64, dust: .15, f: 1, mv: .03, v: .06 }),
  Q('gunmetal', 'concrete', '#27282a', { k: .10, s: 7, n1: .2, e: '#595b5e', w: .30, r: .48, m: .35, dust: .06, mv: .02, v: .06 }),
  Q('brass', 'concrete', '#94713a', { k: .3, s: 5, n1: .1, e: '#b08a4c', w: .3, r: .35, m: .8, dust: .1 }),
  Q('label', 'plaster', '#a9a18a', { k: .2, s: 4, n1: .1, e: '#c0b79d', w: .2, r: .8, dust: .1, f: 1 }),
  Q('paint_w', 'barrel', '#b3b0a4', { k: .6, e: '#7a4f38', w: .30, r: .55, dust: .3, f: 2, mv: .08 }),
  Q('paint_r', 'barrel', '#8f3f30', { k: .7, e: '#6b4a3c', w: .30, r: .6, dust: .3, f: 2, mv: .12 }),
  Q('walnut', 'oldwood', '#4a3626', { k: .5, s: 2.5, n1: .3, e: '#70583f', w: .35, r: .5, dust: .15, mv: .05 }),
  Q('paint_o', 'barrel', '#565a3f', { k: .6, s: 2, e: '#77756a', w: .4, r: .55, m: 0, dust: .35, f: 2 }),
  Q('paint_med', 'plaster', '#3d5346', { k: .3, s: 4, n1: .3, e: '#7f9a88', w: .35, r: .5, dust: .25 }),
  Q('camo', 'plaster', '#6a6248', { k: .45, s: 3, n1: .7, e: '#8a8164', w: .3, r: .96, dust: .3, mv: .34 }),
  Q('bagc', 'plaster', '#4a5560', { k: .4, s: 3, n1: .7, e: '#6d7780', w: .3, r: .95, dust: .3 }),
  Q('can', 'concrete', '#2f5f86', { k: .15, s: 6, n1: .05, e: '#a9adad', w: .3, r: .3, m: .55, dust: .05 }),
  Q('crate', 'plaster', '#5c6457', { k: .5, s: 2, n1: .4, e: '#8b8c80', w: .4, r: .7, dust: .4, mv: .1 }),
  Q('chute', 'plaster', '#93968f', { k: .3, s: 1, n1: .4, e: '#a9aba4', w: .1, r: .9, dust: 0, mv: .06, f: 64 }),
  Q('box_red', 'plaster', '#75392f', { k: .25, s: 4, n1: .3, e: '#a08a7c', w: .4, r: .8, dust: .1, mv: .05 }),
  Q('hay', 'straw', '#79694a', { k: 1.7, s: .62, n1: 1.9, e: '#93825a', w: .35, moss: .22, dust: .10, r: .97, f: 8, mv: .5, v: .62, soil: 1 }),
  Q('gunv', 'concrete', '#808080', { k: .18, n1: .25, e: '#8a8d8e', w: .10, r: .5, dust: .30, soil: 0, mv: 0, v: 0, f: 32 }),
  Q('dishw', 'plaster', '#b2b3ad', { k: .55, s: 2, n1: .3, e: '#8b8a82', w: .16, moss: .10, r: .62, dust: .25, soil: 0, mv: .06, v: .10 }),
  Q('asphalt', 'concrete', '#5f5e5b', { k: 1.1, s: 1.7, n1: 1.5, e: '#7d7970', w: .35, moss: .10, r: .93, dust: .30, soil: 0, mv: .22, v: .1 }),
  Q('ply', 'oldwood', '#8a7452', { k: .8, s: .8, n1: .5, e: '#a38b64', w: .5, r: .85, dust: .4, f: 1 }),
];
/* межі дощок на самій текстурі (частки плитки): окрема дошка бере малюнок з середини однієї намальованої дошки — чужий шов посеред неї не проходить */
const SEAM = { planks: [2, [0, .0635, .1289, .2061, .2803, .3594, .4375, .5137, .5732, .6338, .7129, .7939, .8633, .9365, 1]], pwood: [1, [0, .2, .39, .6, .79, 1]] };
export const MI = {}; MAT.forEach((q, i) => { MI[q.n] = i; const b = SEAM[q.l]; q.bd = b ? b[1].slice(1).map((e, k) => [(e + b[1][k]) / 2 * b[0] / q.s, (e - b[1][k]) * b[0] / q.s]) : null; });

/* ───────── таблиця «брусок із фасками»: 8 кутів → 24 вершини, 6 граней + 12 ребер + 8 кутиків ───────── */
const BX = (() => {
  const V = [], id = {}, F = [];   // вершина = (грань, кут)
  const faces = [[0, 1], [0, 0], [1, 1], [1, 0], [2, 1], [2, 0]];   // [вісь, знак]
  faces.forEach(([ax, sg], f) => { for (let c = 0; c < 8; c++) if ((c >> ax & 1) === sg) { id[f * 8 + c] = V.length; V.push([f, c]); } });
  const co = c => [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1], pos = i => { const [f, c] = V[i], p = co(c), ax = faces[f][0]; return p.map((v, k) => k === ax ? v : v * .8); };
  const push = (a, b, c, out, kind, f) => { const p = pos(a), n = cross(sub(pos(b), p), sub(pos(c), p)); if (dot(n, out) < 0) [b, c] = [c, b]; F.push([a, b, c, kind, f]); };
  faces.forEach(([ax, sg], f) => { const o = [0, 0, 0]; o[ax] = sg ? 1 : -1; const u = (ax + 1) % 3, v = (ax + 2) % 3, q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => id[f * 8 + ((sg << ax) | (a << u) | (b << v))]); push(q[0], q[1], q[2], o, 0, f); push(q[0], q[2], q[3], o, 0, f); });
  for (let ax = 0; ax < 3; ax++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) { const u = (ax + 1) % 3, v = (ax + 2) % 3, c0 = (a << u) | (b << v), c1 = c0 | (1 << ax), A = u * 2 + (a ? 0 : 1), B = v * 2 + (b ? 0 : 1), o = [0, 0, 0]; o[u] = a ? 1 : -1; o[v] = b ? 1 : -1; push(id[A * 8 + c0], id[A * 8 + c1], id[B * 8 + c1], o, 1, A * 8 + B); push(id[A * 8 + c0], id[B * 8 + c1], id[B * 8 + c0], o, 1, A * 8 + B); }
  for (let c = 0; c < 8; c++) push(id[(c & 1 ? 0 : 1) * 8 + c], id[(c & 2 ? 2 : 3) * 8 + c], id[(c & 4 ? 4 : 5) * 8 + c], co(c), 2, c);
  return { V, F, id, faces };
})();
export const FACE = { px: 1, nx: 2, py: 4, ny: 8, pz: 16, nz: 32 };   // біти для o.skip

export class Kit {
  constructor(seed = 1, level = 0) { this.R = rng(seed * 7919 + 13); this.level = level; this.P = new Float32Array(3 * 2048); this.N = new Float32Array(3 * 2048); this.U = new Float32Array(2 * 2048); this.M = new Uint8Array(4 * 2048); this.S = new Uint8Array(2048); this.I = new Uint32Array(3 * 4096); this.nv = this.ni = 0; this.T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]; this.slot = 0; this.sd = 128; this.wr = 0; this.dr = 0; this.uo = 0; this.vo = 0; this.flip = false; }
  r(a = 1, b) { return b === undefined ? this.R() * a : a + (b - a) * this.R(); }      // випадкове 0…a або a…b
  s(a) { return (this.R() * 2 - 1) * a; }                                               // ±a
  m(n) { const i = MI[n]; if (i === undefined) throw new Error('нема матеріалу ' + n); this.slot = i; return this; }
  wear(w = 0, d = this.dr) { this.wr = round(cl(w, 0, 1) * 255); this.dr = d > 1 ? d : round(cl(d, 0, 1) * 255); return this; }
  dirt(d = 0) { this.dr = round(cl(d, 0, 1) * 255); return this; }
  piece() { this.sd = 1 + floor(this.R() * 254); this.uo = this.R() * 6; this.vo = this.R() * 6; return this; }   // новий шматок: свій відтінок і своє місце на текстурі
  grow() { const g = (a, C) => { const b = new C(a.length * 2); b.set(a); return b; }; this.P = g(this.P, Float32Array); this.N = g(this.N, Float32Array); this.U = g(this.U, Float32Array); this.M = g(this.M, Uint8Array); this.S = g(this.S, Uint8Array); }
  v(x, y, z, nx, ny, nz, u = 0, v = 0) { const i = this.nv++, T = this.T; if (i >= this.S.length) this.grow(); const { P, N, U, M } = this, o = i * 3; P[o] = T[0] * x + T[1] * y + T[2] * z + T[3]; P[o + 1] = T[4] * x + T[5] * y + T[6] * z + T[7]; P[o + 2] = T[8] * x + T[9] * y + T[10] * z + T[11];
    const a = T[0] * nx + T[1] * ny + T[2] * nz, b = T[4] * nx + T[5] * ny + T[6] * nz, c = T[8] * nx + T[9] * ny + T[10] * nz, l = 1 / (sqrt(a * a + b * b + c * c) || 1); N[o] = a * l; N[o + 1] = b * l; N[o + 2] = c * l; U[i * 2] = u + this.uo; U[i * 2 + 1] = v + this.vo; M[i * 4] = this.slot; M[i * 4 + 1] = this.wr; M[i * 4 + 2] = this.dr; M[i * 4 + 3] = 255; this.S[i] = this.sd; return i; }
  t(a, b, c) { if (this.ni + 3 > this.I.length) { const q = new Uint32Array(this.I.length * 2); q.set(this.I); this.I = q; } if (this.flip) { const w = b; b = c; c = w; } this.I[this.ni++] = a; this.I[this.ni++] = b; this.I[this.ni++] = c; }
  q(a, b, c, d) { this.t(a, b, c); this.t(a, c, d); }
  /* вкладена система координат: зсув, повороти (Y, X, Z), масштаб; f малює всередині */
  in(x, y, z, ...a) { const f = a.pop(), [ry = 0, rx = 0, rz = 0, k = 1] = a, cy = cos(ry), sy = sin(ry), cx = cos(rx), sx = sin(rx), cz = cos(rz), sz = sin(rz); return this.fr([x, y, z], [(cy * cz + sy * sx * sz) * k, cx * sz * k, (-sy * cz + cy * sx * sz) * k], [(-cy * sz + sy * sx * cz) * k, cx * cz * k, (sy * sz + cy * sx * cz) * k], [sy * cx * k, -sx * k, cy * cx * k], f); }
  /* те саме, але осі задано векторами: o — початок, a, b, c — куди дивляться місцеві x, y, z */
  fr(o, a, b, c, f) { const T = this.T, Z = this.flip, q = v => [T[0] * v[0] + T[1] * v[1] + T[2] * v[2], T[4] * v[0] + T[5] * v[1] + T[6] * v[2], T[8] * v[0] + T[9] * v[1] + T[10] * v[2]], O = q(o), A = q(a), B = q(b), C = q(c); this.T = [A[0], B[0], C[0], O[0] + T[3], A[1], B[1], C[1], O[1] + T[7], A[2], B[2], C[2], O[2] + T[11]]; if (dot(cross(a, b), c) < 0) this.flip = !this.flip; f(this); this.T = T; this.flip = Z; return this; }
  mir(f) { f(1); this.fr([0, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], () => f(-1)); return this; }   // ліва й права половини

  /* брусок за 8 кутами (біт 1 — +x, 2 — +y, 4 — +z), b — ширина фаски (0 — гострий, 12 трикутників; інакше 44).
     o: g — вісь волокон 'x'|'y'|'z' (уздовж неї v текстури), end — матеріал торців, skip — біти невидимих граней (FACE), keep — не міняти зерно шматка */
  hexa(C, b = 0, o = {}) {
    if (!o.keep) this.piece(); const { V, F, faces } = BX, ga = o.g ? 'xyz'.indexOf(o.g) : -1, skip = o.skip || 0, base = this.nv, sl = this.slot, es = o.end ? MI[o.end] : sl, W = [];
    for (let f = 0; f < 6; f++) { const [ax, sg] = faces[f], u = ga < 0 ? (ax === 1 ? 0 : ax === 0 ? 2 : 0) : ga === ax ? (ax + 1) % 3 : [0, 1, 2].find(k => k !== ax && k !== ga), v = ga < 0 ? (ax === 1 ? 2 : 1) : ga === ax ? (ax + 2) % 3 : ga; const c0 = sg << ax, P0 = C[c0], Pu = C[c0 | 1 << u], Pv = C[c0 | 1 << v], P3 = C[c0 | 1 << u | 1 << v], eu = nrm(add(sub(Pu, P0), sub(P3, Pv))), ev0 = add(sub(Pv, P0), sub(P3, Pu)), ev = nrm(add(ev0, eu, -dot(ev0, eu))); let n = cross(sub(P3, P0), sub(Pv, Pu)); const w = nrm(sub(add(add(P0, P3), add(Pu, Pv)), C.reduce((a, q) => add(a, q, .5), [0, 0, 0]))); n = nrm(n); if (dot(n, w) < 0) n = [-n[0], -n[1], -n[2]]; W.push({ u, v, P0, eu, ev, n }); }
    const bd = MAT[sl].bd, bj = bd ? bd[floor(this.R() * bd.length)] : null; if (bj) for (const q of W) { const i = W.indexOf(q), [ax, sg] = faces[i], c0 = sg << ax; q.w = 0; for (const k of [1 << q.u, 1 << q.v, 1 << q.u | 1 << q.v]) q.w = max(q.w, dot(sub(C[c0 | k], q.P0), q.eu)); q.k = min(1, bj[1] * .9 / (q.w || 1)); q.o = bj[0] - q.w * q.k / 2 - this.uo; }
    for (const [f, c] of V) { const q = W[f], [ax] = faces[f], p = C[c]; let a = p; if (b > 0) for (const k of [(ax + 1) % 3, (ax + 2) % 3]) { const e = sub(C[c ^ 1 << k], p), l = len(e) || 1; a = add(a, e, min(b, l * .45) / l); } const d = sub(a, q.P0); this.slot = ga === ax ? es : sl; this.v(a[0], a[1], a[2], q.n[0], q.n[1], q.n[2], bj && ga !== ax ? dot(d, q.eu) * q.k + q.o : dot(d, q.eu), dot(d, q.ev)); }
    this.slot = sl; for (const [a, c, d, kind, f] of F) { if (kind === 0 ? skip >> f & 1 : b <= 0) continue; if (kind === 1 && (skip >> (f >> 3) & 1) && (skip >> (f & 7) & 1)) continue; this.t(base + a, base + c, base + d); } return this;
  }
  /* прямий брусок: центр і півроз-міри; o.j — випадковий зсув кутів, o.tx/tz — звуження верху */
  box(x, y, z, hx, hy, hz, b = 0, o = {}) { const C = [], j = o.j || 0; for (let c = 0; c < 8; c++) { const u = c & 2, kx = u && o.tx !== undefined ? o.tx : 1, kz = u && o.tz !== undefined ? o.tz : 1; C.push([x + (c & 1 ? hx : -hx) * kx + this.sj(j), y + (u ? hy : -hy) + this.sj(j), z + (c & 4 ? hz : -hz) * kz + this.sj(j)]); } return this.hexa(C, b, o); }
  sj(j) { return j ? (this.R() * 2 - 1) * j : 0; }
  /* дошка чи балка від p до q: w — ширина (уздовж side), t — товщина; o.n — відрізків (вигин bow, скрут tw), o.brk — зламаний кінець */
  bar(p, q, side, w, t, b = 0, o = {}) { const d = sub(q, p), L = len(d), y = nrm(d); let x = nrm(add(side, y, -dot(side, y))); const z = cross(x, y); return this.fr(p, x, y, z, () => { if (o.n > 1 || o.brk) this.plank(L, w, t, o); else this.box(0, L / 2, 0, w / 2, L / 2, t / 2, b, { g: 'y', end: 'end', ...o }); }); }
  /* гнута дошка вздовж y: 0…L; bow — прогин (м) у бік z, tw — скрут (рад), brk — довжина рваного кінця */
  plank(L, w, t, o = {}) {
    this.piece(); const n = o.n || 1, bow = o.bow || 0, tw = o.tw || 0, brk = o.brk || 0, cx = brk ? 5 : 1, sl = this.slot, es = o.end ? MI[o.end] : sl, top = []; for (let i = 0; i <= cx; i++) top.push(L - (brk ? this.R() * brk * (i % 2 ? 1 : .35) : 0));
    const bd = MAT[sl].bd, bj = bd ? bd[floor(this.R() * bd.length)] : null, bk = bj ? min(1, bj[1] * .9 / w) : 1; if (bj) this.uo = bj[0];
    const pt = (i, j, s) => { const h = top[i] * j / n, k = h / L, a = tw * k, x = (i / cx - .5) * w, z = s * t / 2 + bow * 4 * k * (1 - k); return [x * cos(a) - z * sin(a), h, x * sin(a) + z * cos(a), a]; };
    for (const s of [1, -1]) { const g = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= cx; i++) { const [x, y, z, a] = pt(i, j, s); g.push(this.v(x, y, z, -sin(a) * s, 0, cos(a) * s, (i / cx - .5) * w * bk, y)); } for (let j = 0; j < n; j++) for (let i = 0; i < cx; i++) { const a = g[j * (cx + 1) + i], b = g[j * (cx + 1) + i + 1], c = g[(j + 1) * (cx + 1) + i + 1], d = g[(j + 1) * (cx + 1) + i]; s > 0 ? this.q(a, b, c, d) : this.q(b, a, d, c); } }
    for (const s of [0, 1]) { const g = []; for (let j = 0; j <= n; j++) for (const q of [-1, 1]) { const [x, y, z, a] = pt(s ? cx : 0, j, q); g.push(this.v(x, y, z, (s ? 1 : -1) * cos(a), 0, (s ? 1 : -1) * sin(a), q * t / 2, y)); } for (let j = 0; j < n; j++) { const a = g[j * 2], b = g[j * 2 + 1], c = g[j * 2 + 3], d = g[j * 2 + 2]; s ? this.q(b, a, d, c) : this.q(a, b, c, d); } }
    this.slot = es; for (const e of o.closed ? [1] : [0, 1]) for (let i = 0; i < cx; i++) { const j = e ? n : 0, a = pt(i, j, 1), b = pt(i + 1, j, 1), c = pt(i + 1, j, -1), d = pt(i, j, -1), nn = e ? nrm(cross(sub(b, a), sub(d, a))) : [0, -1, 0], q = [a, b, c, d].map(p => this.v(p[0], p[1], p[2], nn[0], nn[1], nn[2], p[0], p[2])); e ? this.q(...q) : this.q(q[0], q[3], q[2], q[1]); } this.slot = sl; return this;
  }

  /* труба вздовж ламаної: rad — число, масив або f(t 0…1); n — граней; o.cap: 0 без, 1 торець (матеріал o.end), 2 округлий; o.shape(кут, t) — множник радіуса; o.smooth=false — грані */
  tube(L, rad, n = 8, o = {}) {
    if (!o.keep) this.piece(); const m = L.length, R = i => typeof rad === 'function' ? rad(i / (m - 1)) : Array.isArray(rad) ? rad[i] : rad, sl = this.slot; let up = o.up || (abs(nrm(sub(L[1], L[0]))[1]) > .9 ? [1, 0, 0] : [0, 1, 0]), d0 = null; const rings = []; let vv = 0;
    for (let i = 0; i < m; i++) { const d = nrm(i === 0 ? sub(L[1], L[0]) : i === m - 1 ? sub(L[i], L[i - 1]) : add(nrm(sub(L[i + 1], L[i])), nrm(sub(L[i], L[i - 1])))); up = nrm(add(up, d, -dot(up, d))); const s = cross(d, up), r = R(i), rp = R(max(0, i - 1)), rn = R(min(m - 1, i + 1)), ds = len(sub(L[min(m - 1, i + 1)], L[max(0, i - 1)])) || 1, sl2 = (rp - rn) / ds, ring = []; if (i) vv += len(sub(L[i], L[i - 1])); d0 = d;
      for (let k = 0; k <= n; k++) { const a = k / n * TAU, q = o.shape ? o.shape(a % TAU, i / (m - 1)) : 1, w = add([up[0] * cos(a), up[1] * cos(a), up[2] * cos(a)], s, sin(a)), p = add(L[i], w, r * q), nn = add(w, d, sl2); ring.push(this.v(p[0], p[1], p[2], nn[0], nn[1], nn[2], a * r * (o.us || 1), vv)); } rings.push(ring); }
    for (let i = 0; i + 1 < m; i++) for (let k = 0; k < n; k++) this.q(rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]);
    if (o.shape) this.smooth(rings[0][0], this.nv, this.ni - (m - 1) * n * 6, this.ni, n + 1);
    const cap = (i, e) => { const c = L[i], d = nrm(e ? sub(L[m - 1], L[m - 2]) : sub(L[0], L[1])), g = rings[i].slice(0, n), kind = Array.isArray(o.cap) ? o.cap[e] : o.cap; if (!kind) return; const T = this.T; this.slot = kind === 1 && o.end ? MI[o.end] : sl; const inv = g.map(j => j), r = R(i), h = kind === 2 ? r * (o.dome || .35) : 0; let u2 = nrm(add([0, 1, .01], d, -dot([0, 1, .01], d))), s2 = cross(d, u2); this.T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]; const D = [T[0] * d[0] + T[1] * d[1] + T[2] * d[2], T[4] * d[0] + T[5] * d[1] + T[6] * d[2], T[8] * d[0] + T[9] * d[1] + T[10] * d[2]], C = [T[0] * c[0] + T[1] * c[1] + T[2] * c[2] + T[3], T[4] * c[0] + T[5] * c[1] + T[6] * c[2] + T[7], T[8] * c[0] + T[9] * c[1] + T[10] * c[2] + T[11]], P = this.P, w = inv.map((j, k) => { const p = [P[j * 3], P[j * 3 + 1], P[j * 3 + 2]], a = k / n * TAU, q = kind === 2 ? nrm(add(nrm(sub(p, C)), nrm(D), .6)) : D; return this.v(p[0], p[1], p[2], q[0], q[1], q[2], ...this.duv(cos(a), sin(a), r)); }), z = this.v(C[0] + D[0] * h, C[1] + D[1] * h, C[2] + D[2] * h, D[0], D[1], D[2], ...this.duv(0, 0, r)); this.T = T; for (let k = 0; k < n; k++) e ? this.t(z, w[k], w[(k + 1) % n]) : this.t(z, w[(k + 1) % n], w[k]); this.slot = sl; };
    cap(0, 0); cap(m - 1, 1); return this;
  }
  /* координати торця: зріз колоди («cut») — намальований круг посеред плитки, решта — просто метри */
  duv(x, y, r) { return MAT[this.slot].disc ? [.5 + x * .455 - this.uo, .5 + y * .455 - this.vo] : [x * r, y * r]; }
  rod(p, q, r, n = 6, o = {}) { return this.tube([p, q], r, n, { cap: 1, ...o }); }

  /* точена форма навколо місцевої осі y: prof — [[радіус, висота], …] знизу вгору ЗОВНІ (для чаші далі — всередину вниз); злам понад hard градусів лишається ребром */
  lathe(prof, n = 12, o = {}) {
    if (!o.keep) this.piece(); const m = prof.length, hard = cos((o.hard ?? 38) * PI / 180), a0 = o.a0 || 0, a1 = o.a1 ?? TAU, sn = []; for (let i = 0; i + 1 < m; i++) { const dr = prof[i + 1][0] - prof[i][0], dy = prof[i + 1][1] - prof[i][1], l = sqrt(dr * dr + dy * dy) || 1; sn.push([dy / l, -dr / l]); }
    let L = 0; for (let i = 0; i + 1 < m; i++) { const A = sn[max(0, i - 1)], B = sn[i], C = sn[min(m - 2, i + 1)], s0 = i && A[0] * B[0] + A[1] * B[1] > hard, s1 = i < m - 2 && B[0] * C[0] + B[1] * C[1] > hard, n0 = s0 ? [A[0] + B[0], A[1] + B[1]] : B, n1 = s1 ? [C[0] + B[0], C[1] + B[1]] : B, [r0, y0] = prof[i], [r1, y1] = prof[i + 1], l = sqrt((r1 - r0) ** 2 + (y1 - y0) ** 2), ru = max(r0, r1), p = [], q = []; if (prof[i][2]) this.m(prof[i][2]);
      for (let k = 0; k <= n; k++) { const a = lerp(a0, a1, k / n), c = cos(a), s = sin(a), w0 = o.shape ? o.shape(a, y0) : 1, w1 = o.shape ? o.shape(a, y1) : 1; p.push(this.v(s * r0 * w0, y0, c * r0 * w0, s * n0[0], n0[1], c * n0[0], a * ru, L)); q.push(this.v(s * r1 * w1, y1, c * r1 * w1, s * n1[0], n1[1], c * n1[0], a * ru, L + l)); }
      for (let k = 0; k < n; k++) { if (r0 > 1e-6) this.t(p[k], p[k + 1], q[k + 1]); if (r1 > 1e-6) this.t(p[k], q[k + 1], q[k]); } L += l; } return this;
  }
  /* коло-диск (торець) у площині y: нормаль угору (up=1) або вниз */
  disc(x, y, z, r, n = 12, up = 1) { this.piece(); const c = this.v(x, y, z, 0, up, 0, 0, 0), g = []; for (let k = 0; k <= n; k++) { const a = k / n * TAU; g.push(this.v(x + sin(a) * r, y, z + cos(a) * r, 0, up, 0, sin(a) * r, cos(a) * r)); } for (let k = 0; k < n; k++) up > 0 ? this.t(c, g[k], g[k + 1]) : this.t(c, g[k + 1], g[k]); return this; }

  /* гнута панель: f(u, v) → [x, y, z], us і vs — параметри сітки; нормаль — з самої функції (тож відблиск гладкий за будь-якої густоти). o.uv(u, v) — метри текстури; o.edge — 'lrbt' з яких країв загнути кромку, o.d — глибина кромки, o.gap — радіус краю */
  panel(f, us, vs, o = {}) {
    if (!o.keep) this.piece(); const nu = us.length, nv = vs.length, e = o.eps || 1e-3, sg = o.inv ? -1 : 1, nr = o.nrm || ((u, v) => { const a = sub(f(u + e, v), f(u - e, v)), b = sub(f(u, v + e), f(u, v - e)); return nrm(cross(a, b)); }), G = [], PP = [], NN = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const p = f(us[i], vs[j]); let n = nr(us[i], vs[j]); if (sg < 0) n = [-n[0], -n[1], -n[2]]; const t = o.uv ? o.uv(us[i], vs[j], p) : [us[i], vs[j]]; if (o.wear) this.wear(o.wear(us[i], vs[j], p)); G.push(this.v(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1])); PP.push(p); NN.push(n); }
    for (let j = 0; j + 1 < nv; j++) for (let i = 0; i + 1 < nu; i++) { const a = G[j * nu + i], b = a + 1, c = b + nu, d = a + nu; sg > 0 ? this.q(a, b, c, d) : this.q(b, a, d, c); }
    const D = o.d ?? .014, r = o.gap ?? .003; for (const ch of o.edge || '') { const L = []; if (ch === 'b') for (let i = 0; i < nu; i++) L.push(i); if (ch === 'r') for (let j = 0; j < nv; j++) L.push(j * nu + nu - 1); if (ch === 't') for (let i = nu - 1; i >= 0; i--) L.push((nv - 1) * nu + i); if (ch === 'l') for (let j = nv - 1; j >= 0; j--) L.push(j * nu); this.hem(L.map(i => PP[i]), L.map(i => NN[i]), D, r, sg); }
    return this;
  }
  /* кромка вздовж ламаної L (край панелі, нормалі NN): заокруглення r і відгин усередину на D; sg — з якого боку панель */
  hem(L, NN, D = .014, r = .003, sg = 1) { const g = []; let s = 0; for (let i = 0; i < L.length; i++) { const t = nrm(sub(L[min(L.length - 1, i + 1)], L[max(0, i - 1)])), n = NN[i]; let out = nrm(cross(t, n)); if (sg < 0) out = [-out[0], -out[1], -out[2]]; const a = L[i], b = add(add(a, out, r), n, -r), c = add(b, n, -(D - r)); if (i) s += len(sub(L[i], L[i - 1])); g.push([this.v(a[0], a[1], a[2], n[0], n[1], n[2], s, 0), this.v(b[0], b[1], b[2], out[0], out[1], out[2], s, r), this.v(c[0], c[1], c[2], out[0], out[1], out[2], s, D)]); } for (let i = 0; i + 1 < L.length; i++) for (let k = 0; k < 2; k++) sg > 0 ? this.q(g[i][k], g[i][k + 1], g[i + 1][k + 1], g[i + 1][k]) : this.q(g[i + 1][k], g[i + 1][k + 1], g[i][k + 1], g[i][k]); return this; }
  /* смуга між двома ламаними однакової довжини (рамка вікна, кільце): A — край, B — край; нормаль рахується або задається */
  strip(A, B, o = {}) { if (!o.keep) this.piece(); const m = A.length, g = []; let s = 0; for (let i = 0; i < m; i++) { const j = min(i, m - 2), n = o.n ? (typeof o.n === 'function' ? o.n(i) : o.n) : nrm(cross(sub(A[j + 1], A[j]), sub(B[j], A[j]))), w = len(sub(B[i], A[i])); if (i) s += len(sub(A[i], A[i - 1])); const uv = o.uv || ((p, q) => [s, q * w]), a = uv(A[i], 0), b = uv(B[i], 1); g.push(this.v(...A[i], ...n, a[0], a[1]), this.v(...B[i], ...n, b[0], b[1])); } for (let i = 0; i + 1 < m; i++) this.q(g[i * 2], g[i * 2 + 2], g[i * 2 + 3], g[i * 2 + 1]); return this; }
  /* плоский многокутник (простий, можна вгнутий): pts — точки 3D в одній площині проти годинникової зовні; o.uv(p) */
  poly(pts, o = {}) { if (!o.keep) this.piece(); let n = [0, 0, 0]; const m = pts.length; for (let i = 0; i < m; i++) n = add(n, cross(sub(pts[i], pts[0]), sub(pts[(i + 1) % m], pts[0]))); n = nrm(n); const ax = nrm(abs(n[1]) < .9 ? cross([0, 1, 0], n) : cross([0, 0, 1], n)), ay = cross(n, ax), uv = o.uv || (p => [dot(p, ax), dot(p, ay)]), id = pts.map(p => { const t = uv(p); return this.v(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1]); }); for (const [a, b, c] of ears(pts.map(p => [dot(p, ax), dot(p, ay)]))) this.t(id[a], id[b], id[c]); return this; }
  /* призма: плоский контур (x, y) витягнуто від z0 до z1; b — фаска ребер торця */
  prism(P2, z0, z1, b = 0, o = {}) { if (!o.keep) { this.piece(); const bd = MAT[this.slot].bd; if (bd) this.uo = bd[floor(this.R() * bd.length)][0]; } const m = P2.length, area = P2.reduce((a, p, i) => a + p[0] * P2[(i + 1) % m][1] - P2[(i + 1) % m][0] * p[1], 0), Q2 = area < 0 ? P2.slice().reverse() : P2, ins = b > 0 ? inset(Q2, b) : Q2, sk = o.skip || 0; if (!(sk & 1)) this.poly(ins.map(p => [p[0], p[1], z1]), { keep: 1 }); if (!(sk & 2)) this.poly(ins.map(p => [p[0], p[1], z0]).reverse(), { keep: 1 });
    let s = 0; for (let i = 0; i < m; i++) { const a = Q2[i], c = Q2[(i + 1) % m], l = sqrt((c[0] - a[0]) ** 2 + (c[1] - a[1]) ** 2), nx = (c[1] - a[1]) / (l || 1), ny = -(c[0] - a[0]) / (l || 1), pa = Q2[(i + m - 1) % m], pc = Q2[(i + 2) % m], sN = (p, q, r) => { const l1 = sqrt((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2) || 1, l2 = sqrt((r[0] - q[0]) ** 2 + (r[1] - q[1]) ** 2) || 1, a1 = [(q[1] - p[1]) / l1, -(q[0] - p[0]) / l1], a2 = [(r[1] - q[1]) / l2, -(r[0] - q[0]) / l2]; return a1[0] * a2[0] + a1[1] * a2[1] > .78 ? [a1[0] + a2[0], a1[1] + a2[1]] : null; }, na = sN(pa, a, c) || [nx, ny], nc = sN(a, c, pc) || [nx, ny], g = [[a, z0 + b, na, s], [c, z0 + b, nc, s + l], [c, z1 - b, nc, s + l], [a, z1 - b, na, s]].map(([p, z, n, u]) => this.v(p[0], p[1], z, n[0], n[1], 0, u, z)); this.q(...g);
      if (b > 0) { const ia = ins[i], ic = ins[(i + 1) % m]; for (const e of [1, -1]) { if (sk & (e > 0 ? 1 : 2)) continue; const z = e > 0 ? z1 : z0, w = [[a, z - e * b, [na[0], na[1], 0]], [c, z - e * b, [nc[0], nc[1], 0]], [ic, z, [0, 0, e]], [ia, z, [0, 0, e]]].map(([p, zz, n]) => this.v(p[0], p[1], zz, n[0], n[1], n[2], s, zz)); e > 0 ? this.q(...w) : this.q(w[1], w[0], w[3], w[2]); } } s += l; } return this; }
  /* обтягнути хмару напрямів сферою: f(d) → відстань від центра; lv — подрібнення ікосфери. Для каменів, мішків, куп */
  blob(c, lv, f, o = {}) { this.piece(); const S = ico(lv), b = this.nv, i0 = this.ni, us = o.us || 1; for (const d of S.V) { const r = f(d), p = [c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r]; this.v(p[0], p[1], p[2], d[0], d[1], d[2], (abs(d[0]) > abs(d[2]) ? p[2] : p[0]) * us, p[1] * us); } for (const [x, y, z] of S.F) { if (o.floor !== undefined && min(this.P[(b + x) * 3 + 1], this.P[(b + y) * 3 + 1], this.P[(b + z) * 3 + 1]) < o.floor && max(this.P[(b + x) * 3 + 1], this.P[(b + y) * 3 + 1], this.P[(b + z) * 3 + 1]) < o.floor) continue; this.t(b + x, b + y, b + z); } this.smooth(b, this.nv, i0, this.ni); return this; }
  /* перерахувати нормалі вершин [a, b) за трикутниками [i0, i1): гладке тіло; wrap — у кільцях перша й остання вершини збігаються */
  smooth(a, b, i0, i1, wrap = 0) { const { P, N, I } = this, A = new Float32Array((b - a) * 3); for (let i = i0; i < i1; i += 3) { const x = I[i] * 3, y = I[i + 1] * 3, z = I[i + 2] * 3, ux = P[y] - P[x], uy = P[y + 1] - P[x + 1], uz = P[y + 2] - P[x + 2], wx = P[z] - P[x], wy = P[z + 1] - P[x + 1], wz = P[z + 2] - P[x + 2], nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; for (const q of [I[i], I[i + 1], I[i + 2]]) { const o = (q - a) * 3; if (o < 0 || q >= b) continue; A[o] += nx; A[o + 1] += ny; A[o + 2] += nz; } }
    if (wrap) for (let r = 0; r + wrap <= b - a; r += wrap) for (let k = 0; k < 3; k++) { const p = r * 3 + k, q = (r + wrap - 1) * 3 + k, s = A[p] + A[q]; A[p] = A[q] = s; } for (let i = 0; i < b - a; i++) { const o = i * 3, l = sqrt(A[o] ** 2 + A[o + 1] ** 2 + A[o + 2] ** 2); if (l > 1e-12) { N[(a + i) * 3] = A[o] / l; N[(a + i) * 3 + 1] = A[o + 1] / l; N[(a + i) * 3 + 2] = A[o + 2] / l; } } return this; }
  /* змінити вже зроблені вершини [a, nv): f(p) → нова точка (вм'ятини, хвилі); нормалі перерахуй сам, якщо треба */
  warp(a, f) { const { P } = this; for (let i = a; i < this.nv; i++) { const q = f([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], i); P[i * 3] = q[0]; P[i * 3 + 1] = q[1]; P[i * 3 + 2] = q[2]; } return this; }
  done() { const { nv, ni } = this, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) { const v = this.P[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } return { P: this.P.slice(0, nv * 3), N: this.N.slice(0, nv * 3), U: this.U.slice(0, nv * 2), M: this.M.slice(0, nv * 4), S: this.S.slice(0, nv), I: this.I.slice(0, ni), nv, ni, lo, hi }; }
}

/* вушка: простий многокутник 2D проти годинникової → трикутники */
export function ears(p) { const n = p.length, ix = p.map((_, i) => i).filter((_, i) => { const a = p[i], b = p[(i + 1) % n]; return abs(a[0] - b[0]) + abs(a[1] - b[1]) > 1e-7; }), out = [], cr = (a, b, c) => (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]); let g = 0; while (ix.length > 3 && g++ < 4000) { let ok = false; for (let i = 0; i < ix.length; i++) { const a = ix[(i + ix.length - 1) % ix.length], b = ix[i], c = ix[(i + 1) % ix.length]; if (cr(a, b, c) <= 1e-12) continue; let hit = false; for (const q of ix) if (q !== a && q !== b && q !== c && cr(a, b, q) >= -1e-12 && cr(b, c, q) >= -1e-12 && cr(c, a, q) >= -1e-12) { hit = true; break; } if (hit) continue; out.push([a, b, c]); ix.splice(i, 1); ok = true; break; } if (!ok) { ix.splice(0, 1); } } if (ix.length === 3) out.push([ix[0], ix[1], ix[2]]); return n < 3 ? [] : out; }
/* контур 2D (проти годинникової), зсунутий усередину на b */
export function inset(P, b) { const m = P.length; return P.map((p, i) => { const a = P[(i + m - 1) % m], c = P[(i + 1) % m], l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, n1 = [-(p[1] - a[1]) / l1, (p[0] - a[0]) / l1], n2 = [-(c[1] - p[1]) / l2, (c[0] - p[0]) / l2], k = b / max(.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]); return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k]; }); }
/* прямокутник із круглими кутами: пів сторони a, b, радіус r, n відрізків на кут */
export const rrect = (a, b, r, n = 3, cx = 0, cy = 0) => { const o = []; if (r <= 0) return [[cx + a, cy - b], [cx + a, cy + b], [cx - a, cy + b], [cx - a, cy - b]]; for (const [sx, sy, s] of [[1, -1, -PI / 2], [1, 1, 0], [-1, 1, PI / 2], [-1, -1, PI]]) for (let k = 0; k <= n; k++) { const q = s + k / n * PI / 2; o.push([cx + sx * (a - r) + cos(q) * r, cy + sy * (b - r) + sin(q) * r]); } return o; };
export const circ = (r, n, cx = 0, cy = 0, a0 = 0) => Array.from({ length: n }, (_, k) => [cx + cos(a0 + k / n * TAU) * r, cy + sin(a0 + k / n * TAU) * r]);
const ICO = []; export function ico(l) { if (ICO[l]) return ICO[l]; if (!l) { const t = (1 + sqrt(5)) / 2; const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm), F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]; return ICO[0] = { V, F }; } const p = ico(l - 1), V = p.V.slice(), F = [], M = new Map(), md = (a, b) => { const k = a < b ? a * 1e5 + b : b * 1e5 + a; let i = M.get(k); if (i === undefined) { i = V.length; V.push(nrm(add(V[a], V[b]))); M.set(k, i); } return i; }; for (const [a, b, c] of p.F) { const x = md(a, b), y = md(b, c), z = md(c, a); F.push([a, x, z], [b, y, x], [c, z, y], [x, y, z]); } return ICO[l] = { V, F }; }
/* гладка крива через точки (Катмулл—Ром), n відрізків на проміжок */
export function curve(p, n = 6) { const o = []; for (let i = 0; i + 1 < p.length; i++) { const a = p[max(0, i - 1)], b = p[i], c = p[i + 1], d = p[min(p.length - 1, i + 2)]; for (let k = 0; k < n; k++) { const t = k / n, u = t * t, v = u * t; o.push(b.map((_, j) => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * v))); } } o.push(p[p.length - 1].slice()); return o; }
export const lin = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
/* таблиця x → y, плавно (монотонні шматки без «перельотів») */
export function spline(X, Y) { const n = X.length, d = [], m = new Array(n).fill(0); for (let i = 0; i + 1 < n; i++) d.push((Y[i + 1] - Y[i]) / (X[i + 1] - X[i])); m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i + 1 < n; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]); return x => { if (x <= X[0]) return Y[0] + m[0] * (x - X[0]) * 0; if (x >= X[n - 1]) return Y[n - 1]; let i = 1; while (x > X[i]) i++; const h = X[i] - X[i - 1], t = (x - X[i - 1]) / h, u = t * t, v = u * t; return (2 * v - 3 * u + 1) * Y[i - 1] + (v - 2 * u + t) * h * m[i - 1] + (-2 * v + 3 * u) * Y[i] + (v - u) * h * m[i]; }; }
/* перевірка тіла: об'єм за знаком (додатний — грані дивляться назовні), вироджені трикутники */
export function audit(g) { let vol = 0, bad = 0, area = 0; const { P, I } = g; for (let i = 0; i < g.ni; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, A = [P[a], P[a + 1], P[a + 2]], B = [P[b], P[b + 1], P[b + 2]], C = [P[c], P[c + 1], P[c + 2]], n = cross(sub(B, A), sub(C, A)), l = len(n); vol += dot(A, cross(B, C)) / 6; area += l / 2; if (!(l > 1e-9)) bad++; if (l > 1e-7) { const N = g.N, m = [N[a] + N[b] + N[c], N[a + 1] + N[b + 1] + N[c + 1], N[a + 2] + N[b + 2] + N[c + 2]]; if (dot(m, n) < -1e-9 * l) g.back = (g.back || 0) + 1; } } return { vol, bad, area, back: g.back || 0 }; }

/* ───────── камені: рівна сума тіл (коробки й циліндри з колізії) зі згладженими стиками й шумом ─────────
   parts — рядки KIND.parts/vars (cx,cy,cz,hx,hy,hz,mat,flags,yaw), cyls — (cx,cz,y0,y1,r). Поверхня каменя — рівно та, що й перешкода, лише заокруглена (r) і пошерхла (±2–3 см). */
export function field(parts, cyls, r = .1, k = .12) {
  const B = (parts || []).map(p => ({ c: [p[0], p[1], p[2]], h: [p[3] - r, p[4] - r, p[5] - r], ca: cos(p[8] || 0), sa: sin(p[8] || 0) })), C = (cyls || []).map(p => ({ x: p[0], z: p[1], y: (p[2] + p[3]) / 2, h: (p[3] - p[2]) / 2 - r, r: p[4] - r }));
  return (x, y, z) => { let d = 1e9; const un = v => { const h = max(k - abs(d - v), 0) / k; d = min(d, v) - h * h * k * .25; };
    for (const b of B) { const px = x - b.c[0], pz = z - b.c[2], u = abs(b.ca * px - b.sa * pz) - b.h[0], v = abs(y - b.c[1]) - b.h[1], w = abs(b.sa * px + b.ca * pz) - b.h[2], a = max(u, 0), e = max(v, 0), f = max(w, 0); un(sqrt(a * a + e * e + f * f) + min(max(u, v, w), 0) - r); }
    for (const c of C) { const u = sqrt((x - c.x) ** 2 + (z - c.z) ** 2) - c.r, v = abs(y - c.y) - c.h, a = max(u, 0), e = max(v, 0); un(sqrt(a * a + e * e) + min(max(u, v), 0) - r); } return d; };
}
/* зоряне тіло за полем f довкола центра c: ікосфера рівня lv, нормалі — з самого поля; disp(x, y, z) — шум назовні, м; floor — нижче не малюємо */
Kit.prototype.stone = function (f, c, lv, R0, disp = () => 0, o = {}) {
  this.piece(); const S = ico(lv), base = this.nv, i0 = this.ni, e = o.eps || .012, F = (x, y, z) => f(x, y, z) - disp(x, y, z), at = (d, r) => F(c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r);
  for (const d of S.V) { let r = R0; for (let i = 0; i < 48; i++) { const v = at(d, r); if (v < .0015) break; r -= max(v * .75, .002); if (r < .05) break; } const p = [c[0] + d[0] * r, max(c[1] + d[1] * r, o.floor ?? -1e9), c[2] + d[2] * r], n = nrm([F(p[0] + e, p[1], p[2]) - F(p[0] - e, p[1], p[2]), F(p[0], p[1] + e, p[2]) - F(p[0], p[1] - e, p[2]), F(p[0], p[1], p[2] + e) - F(p[0], p[1], p[2] - e)]); this.v(p[0], p[1], p[2], n[0], n[1], n[2]); }
  const fl = o.floor ?? -1e9; for (const [x, y, z] of S.F) { const Y = q => this.P[(base + q) * 3 + 1]; if (Y(x) <= fl + 1e-4 && Y(y) <= fl + 1e-4 && Y(z) <= fl + 1e-4) continue; this.t(base + x, base + y, base + z); } return this.boxmap(base, i0, o.us || 1);
};
/* накласти текстуру «з трьох боків»: трикутники діляться за тим, куди дивляться; на межі вершини подвоюються */
Kit.prototype.boxmap = function (v0, i0, us = 1) {
  const { P, I } = this, M = new Map(), n0 = this.nv, own = new Int8Array(n0 - v0).fill(-1), T = this.T; for (let i = i0; i < this.ni; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, g = cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]).map(abs), ax = g[1] > g[0] * 1.05 && g[1] > g[2] * 1.05 ? 1 : g[0] > g[2] ? 0 : 2;
    for (let q = 0; q < 3; q++) { const v = this.I[i + q], u = [ax === 0 ? 2 : 0, ax === 1 ? 2 : 1]; let w = v; if (own[v - v0] < 0) own[v - v0] = ax; else if (own[v - v0] !== ax) { const k = v * 4 + ax; w = M.get(k); if (w === undefined) { w = this.nv; if (w >= this.S.length) this.grow(); this.nv++; for (let j = 0; j < 3; j++) { this.P[w * 3 + j] = this.P[v * 3 + j]; this.N[w * 3 + j] = this.N[v * 3 + j]; } for (let j = 0; j < 4; j++) this.M[w * 4 + j] = this.M[v * 4 + j]; this.S[w] = this.S[v]; M.set(k, w); } } this.I[i + q] = w; this.U[w * 2] = this.P[w * 3 + u[0]] * us + this.uo; this.U[w * 2 + 1] = this.P[w * 3 + u[1]] * us + this.vo; } } return this;
};
/* клітинки Вороного у прямокутнику [x0, x1]×[y0, y1] довкола точок pts [[x, y], …] (sy — у скільки разів сплюснуто): опуклі багатокутники проти годинникової */
export function voronoi(pts, x0, y0, x1, y1, sy = 1) {
  return pts.map((p, i) => { let P = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; for (let j = 0; j < pts.length && P.length; j++) { if (j === i) continue; const q = pts[j], nx = q[0] - p[0], ny = (q[1] - p[1]) * sy * sy, mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, s = v => (v[0] - mx) * nx + (v[1] - my) * ny, O = []; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length], u = s(a), w = s(b); if (u <= 0) O.push(a); if ((u < 0 && w > 0) || (u > 0 && w < 0)) { const t = u / (u - w); O.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } P = O; } return P.filter((a, k) => { const b = P[(k + 1) % P.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > .004; }); });
}
