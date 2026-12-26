// acts.js — спільні дії рук від першої особи (br3): граната, бинт, аптечка, напій, двері, перелаз, вікно, підняти річ. Рухи зняті з blender/br3_hands_moves.py (30 кадрів/с).
// Дані: data/acts.bin (python blender/br3_hands_glb.py acts). Без three і DOM. Простір той самий, що в arms.js: метри, x праворуч, y вперед, z угору; T = [qx qy qz qw x y z].
//   const ACTS = parseActs(arrayBuffer);  const s = actState();  sampleAct(ACTS.bandage, кадр, s);
//   s.R, s.L — зап'ястки (ліва — у дзеркалі, як W[1]); s.FR, s.FL — 21 кут пальців; s.gun — додаток до пози від стегна (м, градуси);
//   s.wR, s.wL — вага «кисть лежить на зброї» 1…0…1: змішати з власним хватом поточної зброї, тоді дія підходить до всіх шести;
//   s.items[i] = { name, on, T, len } — речі (справжній простір, не дзеркало); len — довжина хвоста бинта в мм (для решти 1).
const Q = 1 / 32767, M = 1 / 16000;
export function parseActs(buf) {
  const d = new DataView(buf); if (d.getUint32(0, true) !== 0x48335242) throw Error('acts.bin'); const n = d.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), D = new Int16Array(buf, 8 + n), o = {};
  for (const k in H.acts) o[k] = { ...H.acts[k], name: k, D }; return o;
}
export const actState = () => ({ R: new Float64Array(8), L: new Float64Array(8), FR: new Float64Array(21), FL: new Float64Array(21), gun: new Float64Array(6), wR: 1, wL: 1, items: Array.from({ length: 8 }, () => ({ name: '', on: false, T: new Float64Array(8), len: 1 })), ni: 0 });
/* рамка: згладжений кубічний сплайн через чотири сусідні кадри (запис 30 кадрів/с; по прямій між кадрами рука рухалася б ламаною й спинялася вмить) */
const BW = new Float64Array(4), bw = u => { const v = 1 - u; BW[0] = v * v * v / 6; BW[1] = (4 - 6 * u * u + 3 * u * u * u) / 6; BW[2] = (4 - 6 * v * v + 3 * v * v * v) / 6; BW[3] = u * u * u / 6; };
function pose(o, D, a, i, n) { let l = 0; o[0] = o[1] = o[2] = o[3] = o[4] = o[5] = o[6] = 0; const r = a + (i < 0 ? 0 : i > n - 1 ? n - 1 : i) * 7; for (let k = 0; k < 4; k++) { const j = i + k - 1, p = a + (j < 0 ? 0 : j > n - 1 ? n - 1 : j) * 7, w = BW[k], s = D[p] * D[r] + D[p + 1] * D[r + 1] + D[p + 2] * D[r + 2] + D[p + 3] * D[r + 3] < 0 ? -w : w; o[0] += D[p] * s; o[1] += D[p + 1] * s; o[2] += D[p + 2] * s; o[3] += D[p + 3] * s; o[4] += D[p + 4] * w * M; o[5] += D[p + 5] * w * M; o[6] += D[p + 6] * w * M; } for (let k = 0; k < 4; k++) l += o[k] * o[k]; l = 1 / Math.sqrt(l || 1); for (let k = 0; k < 4; k++) o[k] *= l; }
const val = (D, a, i, n, st) => { let x = 0; for (let k = 0; k < 4; k++) { const j = i + k - 1; x += D[a + (j < 0 ? 0 : j > n - 1 ? n - 1 : j) * st] * BW[k]; } return x; };
/* кадр f (дробовий, 0…n) дії a -> s; повертає s */
export function sampleAct(a, f, s) {
  const D = a.D, n = a.n; f = f < 0 ? 0 : f > n - 1 ? n - 1 : f; const i = Math.min(f | 0, n - 2), u = f - i, v = 1 - u; bw(u);
  pose(s.R, D, a.R, i, n); pose(s.L, D, a.L, i, n);
  for (let k = 0; k < 21; k++) { s.FR[k] = val(D, a.FR + k, i, n, 21) * .01; s.FL[k] = val(D, a.FL + k, i, n, 21) * .01; }
  for (let k = 0; k < 6; k++) s.gun[k] = val(D, a.gun + k, i, n, 6) * (k < 3 ? .0001 : .01);
  s.wR = val(D, a.w, i, n, 2) * Q; s.wL = val(D, a.w + 1, i, n, 2) * Q; s.ni = a.items.length;
  for (let k = 0; k < s.ni; k++) { const it = a.items[k], o = s.items[k] || (s.items[k] = { name: '', on: false, T: new Float64Array(8), len: 1 }), A = it[1], B = it[2]; o.name = it[0]; o.on = f >= A && f < B; if (!o.on) continue; const j = Math.min(i - A, B - A - 1), j2 = Math.min(j + 1, B - A - 1); pose(o.T, D, it[3], i - A, B - A); o.len = it[4] == null ? 1 : D[it[4] + Math.max(j, 0)] * v + D[it[4] + j2] * u; }
  return s;
}
