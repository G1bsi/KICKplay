// arms_toss.js — права рука в кидку гранати (br3). Запис знято 30 кадрів/с, і читати його по прямій між кадрами на швидкому маху — це ривки (19-138-40-197 мм за кадр).
// Тому від «тримає» до «опустив» рука їде гладкою кривою через ті самі пози, а граната до випуску лежить у руці.
//   const T = makeToss(ACTS.throw, sampleAct, actState());  toss(T, f, Q) — підміняє Q.R і гранату в кадрах F0…F1 (f — кадр запису); таблиця рахується один раз
import { T8, tmul, tinv } from './arms_math.js';
const F0 = 8, F1 = 20, N = 12, REL = 12;      // N — точок на кадр запису
// 8…9 — поза нерухома: сервер, поки гранату тримають, стоїть десь у цьому проміжку. Кадр кривої, кадр запису, нахил (1 — вільний, 0 — точка розвороту)
const KEY = [[8, 8, 0], [9, 8, 0], [10.4, 10, 0], [12, 12, 1], [13.7, 14, .9], [16.2, 16.6, .8], [20, 20, 0]];
export function makeToss(clip, sample, s) {
  const n = (F1 - F0) * N + 1, R = new Float64Array(n * 8), K = KEY.map(k => { sample(clip, k[1], s); return [...s.R].slice(0, 7); }), grip = T8(), inv = T8();
  for (let i = 1; i < K.length; i++) { let d = 0; for (let c = 0; c < 4; c++) d += K[i][c] * K[i - 1][c]; if (d < 0) for (let c = 0; c < 4; c++) K[i][c] *= -1; }
  const M = K.map((k, i) => k.map((v, c) => { if (!i || i === K.length - 1) return 0; const a = K[i - 1][c], b = K[i + 1][c], h0 = KEY[i][0] - KEY[i - 1][0], h1 = KEY[i + 1][0] - KEY[i][0]; return KEY[i][2] * ((v - a) / h0 * h1 + (b - v) / h1 * h0) / (h0 + h1); }));
  for (let j = 0; j < n; j++) { const f = F0 + j / N; let i = 0; while (i < K.length - 2 && f > KEY[i + 1][0]) i++; const h = KEY[i + 1][0] - KEY[i][0], u = (f - KEY[i][0]) / h, u2 = u * u, u3 = u2 * u; let l = 0;
    for (let c = 0; c < 7; c++) { const v = (2 * u3 - 3 * u2 + 1) * K[i][c] + (u3 - 2 * u2 + u) * h * M[i][c] + (3 * u2 - 2 * u3) * K[i + 1][c] + (u3 - u2) * h * M[i + 1][c]; R[j * 8 + c] = v; if (c < 4) l += v * v; } l = 1 / Math.sqrt(l); for (let c = 0; c < 4; c++) R[j * 8 + c] *= l; }
  sample(clip, REL - .01, s); tinv(inv, 0, s.R, 0); for (let k = 0; k < s.ni; k++) if (s.items[k].name === 'gren') tmul(grip, 0, inv, 0, s.items[k].T, 0); return { R, grip };
}
export function toss(T, f, Q) {
  if (!(f > F0 && f < F1)) return; const x = (f - F0) * N, j = Math.min(x | 0, (F1 - F0) * N - 1), u = x - j, a = j * 8, R = T.R; let l = 0;
  for (let c = 0; c < 7; c++) { const v = R[a + c] * (1 - u) + R[a + 8 + c] * u; Q.R[c] = v; if (c < 4) l += v * v; } l = 1 / Math.sqrt(l); for (let c = 0; c < 4; c++) Q.R[c] *= l;
  if (f < REL) for (let k = 0; k < Q.ni; k++) if (Q.items[k].name === 'gren' && Q.items[k].on) tmul(Q.items[k].T, 0, Q.R, 0, T.grip, 0);
}
