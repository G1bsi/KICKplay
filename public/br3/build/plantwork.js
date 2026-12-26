/* build/plantwork.js — уся лічба рослин для render/plants.js: сітки всіх рівнів одним буфером, межі знімків, рівні зменшення листя, контури. Без DOM і THREE: рахує робітник (build/meshwork.js), а без нього — сторінка.
     plantJob({ phone })                      → { M: [{ kind, v, r, y0, y1, cy, Z, tc }], K: { aP, aN, aU, aC, aW, I, R, nv, lc }, FR }      lc — клітинка атласа кожної вершини листя (+1), tc — кожного трикутника останнього рівня
     leafJob({ px, nm, w, soft })             → { T, leaf }      T — скільки світла пропускає кожна клітинка; рівні зменшення кольору;   cutJob({ px, w }) → рівні прорізів для тіні
     thruPass(M, K, T)                        — вписує T у сітки, коли є і те, і те
     contourJob({ alpha, AT, FR })            → контури знімків, рядок на модель × рівень погляду */
import { makePlant, skeleton, ATLAS } from './trees.js';
import { leafMips } from './leaftex.js';
const { PI, min, max, sqrt, sin, cos, floor, ceil, hypot, abs, round } = Math, cl = (v, a, b) => v < a ? a : v > b ? b : v;
export const KINDS = ['pine', 'birch', 'oak', 'poplar', 'apple', 'sapling', 'bush_a', 'bush_b', 'bush_c', 'hedge'], NM = 30, NT = 15, U = 1500;   // модель = порода × 3 + варіант, перші 15 — дерева; U — одиниць Int16 на метр
export const NA = 8, NE = 5, EL0 = 3, ELS = 17, EL = [0, 1, 2, 3, 4].map(i => (EL0 + ELS * i) * PI / 180);
// поправка кольору листя до SPEC 7 (хвоя — холодніша зелень) і гілок у кроні сосни (їх затінює хвоя; без цього ліс згори рудий)
const TINT = { pine: [1.02, 1.06, .96], birch: [.96, .97, .96], oak: [.92, .92, .98], poplar: [.96, .95, .94], apple: [.92, .94, 1.0] };
// до якої висоти (м) стовбур стоїть рівно над своєю точкою; вище гнеться, як виріс
const STRAIGHT = { pine: 9, birch: 6.4, oak: 3, poplar: 7.5, apple: 1.5 };

/* ───────── моделі: одна сітка на всіх ───────── */
export function upright(kind, v) {   // зсув вершини на висоті y: унизу лишається 2,5 см природної кривизни, вище STRAIGHT крона переїжджає цілою
  const T = skeleton(kind, v).br[0], P = T.P; if (T.hide || kind.startsWith('bush') || kind === 'hedge') return () => [0, 0];
  const at = y => { let i = 0; while (i < P.length - 2 && P[i + 1][1] < y) i++; const a = P[i], b = P[i + 1], t = cl((y - a[1]) / (b[1] - a[1]), 0, 1); return [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t]; };
  const Y = STRAIGHT[kind] || .3; let m = 1e-6; for (let y = 0; y <= Y; y += .1) m = max(m, hypot(...at(y))); const k = 1 - min(1, .025 / m);
  return y => { if (y <= 0) return [0, 0]; const a = at(y < Y ? y : Y + .8 * (1 - Math.exp((Y - y) / .8))); return [a[0] * k, a[1] * k]; };
}
export function plantModels(levels = [0, 1, 2]) {
  const M = []; for (const kind of KINDS) for (let v = 0; v < 3; v++) { const up = upright(kind, v), o = { kind, v, L: [], r: 0, y0: 0, y1: 0 };
    for (const l of levels) { const m = makePlant(kind, v, l), p = m.position; for (let i = 0; i < p.length; i += 3) { const s = up(p[i + 1]); p[i] -= s[0]; p[i + 2] -= s[1]; o.r = max(o.r, hypot(p[i], p[i + 2])); o.y1 = max(o.y1, p[i + 1]); } o.L[l] = m; } M.push(o); }
  return M;
}
// скільки світла пропускає листя кожної клітинки атласа (синій канал leaf_n, вага — альфа): хвоя 0,1, береза 0,6, кущі 0,75
function thickness(lc, ln, w) { const T = {}; for (const k in ATLAS) { const a = ATLAS[k]; let s = 0, n = 0; if (ln) for (let y = a.v0 * w | 0; y < a.v1 * w; y += 2) for (let x = a.u0 * w | 0; x < a.u1 * w; x += 2) { const i = (y * w + x) * 4, q = lc[i + 3]; s += ln[i + 2] * q; n += q; } T[k] = n ? s / n / 255 : .5; } return T; }
function packModels(M) {
  let nv = 0, ni = 0; for (const o of M) for (const m of o.L) if (m) { nv += m.position.length / 3; ni += m.index.length; }
  const aP = new Int16Array(nv * 4), aN = new Int8Array(nv * 4), aU = new Uint16Array(nv * 2), aC = new Uint8Array(nv * 4), aW = new Uint8Array(nv * 4), I = new Uint32Array(ni), R = new Int32Array(NM * 12); let v0 = 0, i0 = 0;
  const names = Object.keys(ATLAS), lc = new Uint8Array(nv), cells = Object.entries(ATLAS), cell = (u, v) => { for (const [k, a] of cells) if (u > a.u0 && u < a.u1 && v > a.v0 && v < a.v1) return k; return cells[0][0]; };
  M.forEach((o, k) => o.L.forEach((m, l) => { if (!m) return; const n = m.position.length / 3, X = m.index, uv = m.uv, tc = new Uint8Array(max(0, (X.length - m.wood) / 3)); for (let i = m.wood, q = 0; i < X.length; i += 3) { const a = X[i], b = X[i + 1], c = X[i + 2], t = tc[q++] = names.indexOf(cell((uv[a * 2] + uv[b * 2] + uv[c * 2]) / 3, (uv[a * 2 + 1] + uv[b * 2 + 1] + uv[c * 2 + 1]) / 3)); lc[v0 + a] = lc[v0 + b] = lc[v0 + c] = t + 1; } o.tc = tc;
    const rad = new Float32Array(n), P = m.position; for (let i = 0; i < m.wood; i += 3) for (let e = 0; e < 3; e++) { const a = X[i + e], b = X[i + (e + 1) % 3], du = abs(uv[a * 2] - uv[b * 2]), dv = abs(uv[a * 2 + 1] - uv[b * 2 + 1]); if (du < .02 || du > .6) continue; const L = hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]); if (dv > L * .8) continue; const r = L / (2 * sin(PI * du)); rad[a] = rad[a] ? min(rad[a], r) : r; rad[b] = rad[b] ? min(rad[b], r) : r; } for (let i = 0; i < n; i++) { const a = i * 3, b = (v0 + i) * 4, leaf = m.layer[i] === 3; for (let c = 0; c < 3; c++) { aP[b + c] = round(m.position[a + c] * U); aN[b + c] = round(m.normal[a + c] * 127); } if (leaf) { const h = sin(m.wind[i * 4 + 3] * 12.9898 + 4.1) * 43758.5453; aN[b + 3] = (h - floor(h)) * 126 | 0; } aP[b + 3] = leaf ? 100 : m.layer[i]; aU[(v0 + i) * 2] = round(cl(leaf ? m.uv[i * 2] : m.uv[i * 2] / 4, 0, 1) * 65535); aU[(v0 + i) * 2 + 1] = round(cl(leaf ? m.uv[i * 2 + 1] : m.uv[i * 2 + 1] / 96, 0, 1) * 65535); const tn = leaf ? TINT[o.kind] : null, br = !leaf && o.kind === 'pine' && P[a + 1] > m.trunk.h * .8 ? rad[i] > .07 ? .84 : .58 : 1; for (let c = 0; c < 4; c++) { aC[b + c] = c < 3 ? min(255, round(m.color[i * 4 + c] * (tn ? tn[c] : br))) : m.color[i * 4 + c]; aW[b + c] = m.wind[i * 4 + c]; } if (!leaf) { aW[b + 2] = round(255 * (1 - cl((rad[i] - .025) / .055, 0, 1))); aW[b + 3] = k < NT && m.position[i * 3 + 1] < .62 ? 255 : 0; } }   // деревина: z — «тонка гілка», w — «низ стовбура»
    for (let i = 0; i < m.index.length; i++) I[i0 + i] = m.index[i] + v0; R.set([i0, m.wood, i0 + m.wood, m.index.length - m.wood], (k * 3 + l) * 4); v0 += n; i0 += m.index.length; }));
  return { aP, aN, aU, aC, aW, I, R, nv, lc };
}

/* межі знімків — за вершинами рівня lv */
function frames(M, lv) { const FR = [];
  M.forEach((m, k) => { const p = m.L[lv].position, cy = m.y1 / 2; m.cy = cy; let Z = 0; for (let r = 0; r < NE; r++) for (let a = 0; a < NA; a++) { const z = a / NA * 2 * PI, sz = sin(z), cz = cos(z), se = sin(EL[r]), ce = cos(EL[r]); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1] - cy, w = p[i + 2]; if (p[i + 1] < -.1) continue; const X = cz * x - sz * w, Y = -se * sz * x + ce * y - se * cz * w, D = ce * sz * x + se * y + ce * cz * w; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; if (abs(D) > Z) Z = abs(D); } FR.push({ k, r, a, x: x0, y: y0, w: x1 - x0, h: y1 - y0, R: [cz, 0, -sz], U: [-se * sz, ce, -se * cz], F: [ce * sz, se, ce * cz] }); } m.Z = Z * 1.02; }); return FR;
}
export function plantJob({ phone }) { const M = plantModels(phone ? [1, 2] : [0, 1, 2]), FR = frames(M, phone ? 1 : 0), K = packModels(M); return { M: M.map(({ kind, v, r, y0, y1, cy, Z, tc }) => ({ kind, v, r, y0, y1, cy, Z, tc })), K, FR }; }
export function thruPass(M, K, T) { const V = Object.keys(ATLAS).map(k => T[k]), W = V.map(t => 100 + round(Math.fround(t) * 1000)), { lc, aP } = K; for (let i = 0; i < lc.length; i++) if (lc[i]) aP[i * 4 + 3] = W[lc[i] - 1]; for (const m of M) { let ts = 0; for (const c of m.tc) ts += V[c]; m.thru = m.tc.length ? ts / m.tc.length : .5; } }

/* рівні зменшення: колір — із вагою альфи, альфа — просте середнє, тобто частка площі.
   Далі 12 м окремого листка вже не освітлюють, тож пучок виглядав би вирізаним із зафарбованого паперу. Тому в зменшених рівнях лежить світлотінь самого пучка: нахил кожного листка (nm — leaf_n),
   тінь від сусідів вище й темнота в прогалинах; середній колір клітинки (cells — [[u0,v0,u1,v1],…]) не міняється, отже яскравість дерева теж. GAIN повертає контраст, який з'їдає усереднення */
const GAIN = 1.10;
function softMips(px, n, nm, cells) {
  const out = [{ data: px, width: n, height: n }]; let sh = null;
  if (nm && n >= 256) { const q = n >> 3, A = new Float32Array(q * q), at = (x, y) => A[min(q - 1, max(0, y)) * q + min(q - 1, max(0, x))]; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) A[(y >> 3) * q + (x >> 3)] += px[(y * n + x) * 4 + 3] / 16320;
    const B = new Float32Array(q * q); for (let y = 0; y < q; y++) for (let x = 0; x < q; x++) { let t = 0; for (let j = -2; j <= 0; j++) for (let i = -1; i <= 1; i++) t += at(x + i, y + j); B[y * q + x] = t / 9; }   // скільки листя просто вище (v росте вниз)
    sh = new Float32Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = y * n + x, i = k * 4; if (!px[i + 3]) { sh[k] = 1; continue; } const fx = min(q - 1.001, max(0, (x - 3.5) / 8)), fy = min(q - 1.001, max(0, (y - 3.5) / 8)), ix = fx | 0, iy = fy | 0, u = fx - ix, v = fy - iy, o = iy * q + ix, d = (B[o] * (1 - u) + B[o + 1] * u) * (1 - v) + (B[o + q] * (1 - u) + B[o + q + 1] * u) * v; sh[k] = cl(1 + .50 * ((nm[i + 1] - 128) * .8 - (nm[i] - 128) * .6) / 100 - .55 * (d - .45), .35, 1.8); } }
  const C = cells && sh ? cells.map(c => { let a = 0, b = 0; const x0 = c[0] * n | 0, x1 = c[2] * n | 0, y0 = c[1] * n | 0, y1 = c[3] * n | 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * n + x) * 4, w = px[i + 3] * (px[i] + 2 * px[i + 1]); a += w; b += w * sh[y * n + x]; } const k = b ? a / b : 1; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sh[y * n + x] *= k; return c; }) : null;
  while (n > 1) { const h = n >> 1, d = new Uint8Array(h * h * 4), s = out[out.length - 1].data, S = out.length === 1 ? sh : null, l = out.length; for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { const i = (y * 2 * n + x * 2) * 4; let r = 0, g = 0, b = 0, a = 0, w = 0; for (let k = 0; k < 4; k++) { const j = i + (k & 1) * 4 + (k >> 1) * n * 4, q = s[j + 3] + 1, e = S ? q * S[j >> 2] : q; r += s[j] * e; g += s[j + 1] * e; b += s[j + 2] * e; a += s[j + 3]; w += q; } const o = (y * h + x) * 4; d[o] = min(255, r / w + .5); d[o + 1] = min(255, g / w + .5); d[o + 2] = min(255, b / w + .5); d[o + 3] = a / 4 + .5; }
    if (C && l < 6) for (const c of C) { const x0 = ceil(c[0] * h), x1 = c[2] * h | 0, y0 = ceil(c[1] * h), y1 = c[3] * h | 0; let m = 0, w = 0, v = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * h + x) * 4; m += d[i + 3] * (d[i] + 2 * d[i + 1]); w += d[i + 3]; } if (!w) continue; m /= w;   // контраст навколо середнього й темніші прогалини, тоді повернути середнє
      const f = (i) => { const q = (d[i] + 2 * d[i + 1]) / m, a = d[i + 3] / 255; return cl(Math.pow(max(q, .05), GAIN - 1), .5, 1.6) * (.76 + .24 * cl((a - .15) / .55, 0, 1)); }; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * h + x) * 4; v += d[i + 3] * (d[i] + 2 * d[i + 1]) * f(i); } const k = m * w / (v || 1); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * h + x) * 4, e = f(i) * k; for (let p = 0; p < 3; p++) d[i + p] = min(255, d[i + p] * e + .5); } }
    out.push({ data: d, width: h, height: h }); n = h; }
  return out;
}
const CELLS = () => { const AT = Object.values(ATLAS); return AT.filter(a => !AT.some(b => b !== a && b.u0 <= a.u0 && b.u1 >= a.u1 && b.v0 <= a.v0 && b.v1 >= a.v1 && (b.u1 - b.u0) * (b.v1 - b.v0) > (a.u1 - a.u0) * (a.v1 - a.v0))).map(a => [a.u0, a.v0, a.u1, a.v1]); };
export const leafJob = ({ px, nm, w, soft }) => ({ T: thickness(px, nm, w), leaf: softMips(px, w, soft ? null : nm, CELLS()) });
export const cutJob = ({ px, w }) => leafMips(px, w, CELLS()).map(m => { const d = new Uint8Array(m.width * m.height); for (let i = 0; i < d.length; i++) d[i] = m.data[i * 4 + 3]; return { data: d, width: m.width, height: m.height }; });
export const plainT = () => thickness(null, null, 0);

/* контур із трьох трапецій, що накриває профіль ширини: зайві порожні пікселі — найдорожче в густому лісі */
function contour(w, y0, dv) {
  let a = 0, b = w.length; while (a < b - 4 && !w[a]) a++; while (b > a + 4 && !w[b - 1]) b--; let best = 1e9, R = null;
  for (let i = a + 1; i < b - 1; i++) for (let j = i + 1; j < b; j++) { const X = [a, i, j, b], H = [w[a], max(w[i - 1], w[i]), max(w[j - 1], w[min(j, b - 1)]), w[b - 1]]; for (let q = 0; q < 14; q++) for (let k = 0; k < 3; k++) for (let e = X[k]; e < X[k + 1]; e++) for (let c = 0; c < 2; c++) { const t = (e + c - X[k]) / (X[k + 1] - X[k]), d = w[e] - (H[k] + (H[k + 1] - H[k]) * t); if (d > 0) { const n = (1 - t) * (1 - t) + t * t; H[k] += d * (1 - t) / n; H[k + 1] += d * t / n; } } let s = 0; for (let k = 0; k < 3; k++) s += (H[k] + H[k + 1]) * (X[k + 1] - X[k]); if (s < best) { best = s; R = X.flatMap((x, k) => [y0 + x * dv, H[k] * 1.05]); } }
  R[0] -= dv * .15; R[6] += dv * .15; return R;
}
export function contourJob({ alpha, AT, FR }) { const HB = 28, out = [];
  for (let k = 0; k < NM; k++) { for (let r = 0; r < NE; r++) { const Q = FR.filter(f => f.k === k && f.r === r), y0 = min(...Q.map(f => f.by)), y1 = max(...Q.map(f => f.by + f.bh)), w = new Float32Array(HB), dv = (y1 - y0) / HB; for (const f of Q) for (let j = f.py >> 1; j <= (f.py + f.ph - 1) >> 1; j++) { let x = 0; for (let i = f.px >> 1; i <= (f.px + f.pw - 1) >> 1; i++) if (alpha[(j * (AT >> 1) + i) * 4 + 3] > 5) { const X = f.bx + ((i * 2 - f.px) + 1) / f.pw * f.bw; x = max(x, abs(X) + 1.2 / f.s); } if (!x) continue; const v = f.by + (j * 2 - f.py) / f.ph * f.bh; for (const q of [v, v + 2 / f.s]) { const b = cl((q - y0) / dv | 0, 0, HB - 1); w[b] = max(w[b], x); } }
      const c = contour(w, y0, dv); out.push(c); } }
  return out; }
