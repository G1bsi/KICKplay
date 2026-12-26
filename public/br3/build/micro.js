/* build/micro.js — лічба дрібних фактур, які не завантажуються, а рахуються: поверхні впритул (render/houses.js через build/detail.js) і сукно рук (render/arms_cloth.js). Без DOM і THREE: рахує робітник (build/meshwork.js), а без нього — сторінка.
     detailData() → Uint8 512×512×4 шари RGBA          clothData() → Uint8 256×256×3 шари RGBA */
/* Рахує процесор (≈ 90 мс, без завантажень): такий самий шейдер драйвер Windows збирав 30 секунд. Усе періодичне на плитці N×N. */
const N = 512, NN = N * N, rnd = a => () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, { min, max, abs, sqrt, floor, ceil } = Math;
// плавний шум: fx × fy клітинок на плитку, додається до H із силою k
function noise(H, fx, fy, k, seed) { const r = rnd(seed), G = new Float32Array(fx * fy).map(() => (r() * 2 - 1) * k), I = new Int32Array(N), J = new Int32Array(N), F = new Float32Array(N), A = new Float32Array(N), B = new Float32Array(N); let was = -9;
  for (let x = 0; x < N; x++) { const u = (x + .5) * fx / N - .5, i = floor(u), f = u - i; I[x] = (i + fx) % fx; J[x] = (i + 1) % fx; F[x] = f * f * (3 - 2 * f); }
  const row = (j, o) => { for (let x = 0, g = j * fx; x < N; x++) o[x] = G[g + I[x]] + (G[g + J[x]] - G[g + I[x]]) * F[x]; };
  for (let y = 0; y < N; y++) { const v = (y + .5) * fy / N - .5, j = floor(v); let f = v - j; f = f * f * (3 - 2 * f); if (j !== was) { row((j + fy) % fy, A); row((j + 1) % fy, B); was = j; } for (let x = 0, o = y * N; x < N; x++) H[o + x] += A[x] + (B[x] - A[x]) * f; } }
// зернини (k > 0) або пори (k < 0): у кожній клітинці не більше однієї; fill — частка заповнених, r0…r1 — радіус у клітинках
const TMP = new Float32Array(NN), blend = (H, k, M) => { for (let i = 0; i < NN; i++) if (TMP[i]) { H[i] += TMP[i] * k * (M ? M[i] : 1); TMP[i] = 0; } };
function dots(H, n, seed, fill, r0, r1, k, M) { const r = rnd(seed), c = N / n; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = r(), x = (i + .1 + r() * .8) * c, y = (j + .1 + r() * .8) * c, q = r(), R0 = r0 + (r1 - r0) * q * q, R = R0 * c; if (a > fill) continue; for (let v = ceil(y - R - .5); v <= y + R - .5; v++) for (let u = ceil(x - R - .5); u <= x + R - .5; u++) { const dx = (u + .5 - x) / R, dy = (v + .5 - y) / R, d = 1 - dx * dx - dy * dy; if (d > 0) { const o = ((v + N) % N) * N + (u + N) % N; TMP[o] = max(TMP[o], sqrt(d) * R0); } } } blend(H, k, M); }
// риски вздовж v; turn — впоперек; w — півширина в клітинках, tilt — нахил
function dash(H, nx, ny, seed, fill, w, tilt, k, turn) { const r = rnd(seed), cx = N / nx, cy = N / ny, W = max(w * cx, .8), kk = min(1, w * cx / .8); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = r(), x = (i + r()) * cx, y = (j + r()) * cy, L = (.25 + .5 * r()) * cy, t = (r() - .5) * tilt * cx / cy; if (a > fill) continue; for (let v = ceil(y - L); v < y + L; v++) { const e = (v - y) / L, m = x - (v - y) * t, h = (1 - e * e) * kk; for (let u = ceil(m - W - .5); u <= m + W - .5; u++) { const d = abs(u + .5 - m) / W, q = h * min(1, (1 - d) * 1.7), p = (u + N) % N, z = (v + N) % N, o = turn ? p * N + z : z * N + p; if (q > TMP[o]) TMP[o] = q; } } } blend(H, k); }
const MAKE = [H => { noise(H, 250, 250, .20, 1); noise(H, 170, 170, .22, 2); noise(H, 64, 64, .30, 3); noise(H, 23, 23, .34, 4); const Z = new Float32Array(NN); noise(Z, 9, 9, .7, 6); noise(Z, 21, 21, .5, 7); for (let i = 0; i < NN; i++) { const t = min(1, max(0, (Z[i] + .35) / 1.1)); Z[i] = t * t * (3 - 2 * t); } dots(H, 150, 11, .75, .3, .55, .5); dots(H, 190, 21, .8, .28, .5, .3); dots(H, 58, 31, .26, .10, .34, -3, Z); dots(H, 120, 41, .3, .14, .34, -1.9, Z); },
  H => { noise(H, 250, 14, .34, 5); noise(H, 170, 9, .42, 6); noise(H, 120, 5, .40, 7); noise(H, 46, 3, .34, 8); dash(H, 110, 9, 51, .55, .30, .10, -1.05); dash(H, 150, 16, 61, .5, .30, .10, -.6); },
  H => { noise(H, 150, 150, .16, 9); noise(H, 74, 74, .34, 10); noise(H, 31, 31, .34, 12); noise(H, 240, 240, .08, 13); dash(H, 46, 7, 71, .10, .05, 1.6, -.9, true); dash(H, 38, 6, 81, .10, .05, 2.2, -.8); dots(H, 64, 91, .10, .10, .26, -2.2); dots(H, 90, 95, .12, .12, .30, 1.4); },
  H => { noise(H, 96, 96, .34, 14); noise(H, 170, 170, .24, 15); noise(H, 48, 48, .30, 16); noise(H, 230, 230, .16, 17); noise(H, 15, 15, .22, 18); dash(H, 120, 50, 101, .35, .20, 2.4, -.22); dots(H, 40, 111, .07, .08, .20, -2.4); dots(H, 74, 121, .10, .10, .26, 1.1); }], SLOPE = [.30, .34, .42, .36];
export function detailData() {
  const D = new Uint8Array(NN * 16), H = new Float32Array(NN); for (let k = 0; k < 4; k++) { H.fill(0); MAKE[k](H); const s = SLOPE[k] * 127.5, q = v => max(0, min(255, 127.5 - v * s)); for (let y = 0, o = k * NN * 4; y < N; y++) { const u = ((y + 1) % N) * N, d = ((y + N - 1) % N) * N, r = y * N; for (let x = 0; x < N; x++, o += 4) { D[o] = q(H[r + (x + 1) % N] - H[r + (x + N - 1) % N]); D[o + 1] = q(H[u + x] - H[d + x]); D[o + 2] = max(0, min(255, 127.5 + H[r + x] * 76)); D[o + 3] = 255; } } }
  return D;
}

export const clothData = (() => {   // свої N і noise, тому окремо
const N = 256, { sin, cos, PI, abs, sqrt, min, max, floor, exp } = Math, fr = x => x - floor(x), ss = (a, b, x) => { x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 974634777); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x, y, p, s) => { const i = floor(x), j = floor(y), u = ss(0, 1, x - i), v = ss(0, 1, y - j), g = (a, b) => hash((a % p + p) % p, (b % p + p) % p, s); return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v - .5; };      // шум, що сходиться на краях плитки
// нитка навхрест: саржа 2/1 (рубчик навскіс), 20 ниток на плитку = 0,8 мм; кожна шоста пара — товща (рипстоп 5,3 мм)
function twill(u, v) {
  const n = 24, x = u * n, y = v * n, i = floor(x), j = floor(y), a = 2 * fr(x) - 1, b = 2 * fr(y) - 1, rx = i % 8 === 0 ? 1 : 0, ry = j % 8 === 0 ? 1 : 0, up = ((i + j) % 3 + 3) % 3 !== 0;
  const wx = (.72 + .22 * (hash(i, 0, 3) - .5) + .32 * rx) * sqrt(max(0, 1 - a * a * .96)), wy = (.72 + .22 * (hash(j, 1, 4) - .5) + .32 * ry) * sqrt(max(0, 1 - b * b * .96)), t = up ? wx * (1 - .30 * b * b) : wy * (1 - .30 * a * a), lo = up ? wy * .45 : wx * .45, h = max(t, lo);
  const id = up ? hash(i, floor(y / 3 + i), 5) : hash(j + 40, floor(x / 3 + j), 6), f = noise(u * (up ? 128 : 32), v * (up ? 32 : 128), up ? 128 : 128, 7);
  return [h + .10 * f, (.74 + .34 * h) * (1 + .20 * (id - .5) + .16 * f + .10 * (rx + ry) * h)]; }
// сітчаста в'язка: ряди петель, зсунуті на пів кроку, з темними вічками
function knit(u, v) {
  const n = 12, m = 14, y = v * m, j = floor(y), x = u * n + (j & 1) * .5, a = 2 * fr(x) - 1, b = 2 * fr(y) - 1, r = sqrt(a * a * .92 + b * b * .70), hole = 1 - ss(.30, .62, r), s = .5 + .5 * cos((a * .9 + (j & 1 ? b : -b) * .55) * PI * 2.0), f = noise(u * 64, v * 64, 64, 9);
  return [(1 - hole) * (.70 + .22 * s) + .12 * f, (1 - .52 * hole) * (.90 + .20 * s) * (1 + .20 * f + .14 * (hash(floor(x) % n, j, 8) - .5))]; }
// шкіра: дрібні подушечки між борозенками (комірки Вороного на 18 клітинок) і пори
function hide(u, v) {
  const n = 18, w = .35 * noise(u * 8, v * 8, 8, 11), x = u * n + w, y = v * n - w, i = floor(x), j = floor(y); let d1 = 9, d2 = 9, id = 0;
  for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const a = ((i + p) % n + n) % n, b = ((j + q) % n + n) % n, dx = i + p + .15 + .7 * hash(a, b, 12) - x, dy = j + q + .15 + .7 * hash(a, b, 13) - y, d = dx * dx + dy * dy; if (d < d1) { d2 = d1; d1 = d; id = hash(a, b, 14); } else if (d < d2) d2 = d; }
  const e = sqrt(d2) - sqrt(d1), g = ss(0, .34, e), f = noise(u * 64, v * 64, 64, 15), k = noise(u * 5, v * 5, 5, 16); return [g * (.62 + .22 * id) + .16 * f + .3 * k, (.80 + .24 * g) * (1 + .14 * (id - .5) + .14 * f)]; }
return () => {
  const L = [[twill, 1.5], [knit, 1.7], [hide, 1.25]], D = new Uint8Array(N * N * 4 * L.length), H = new Float32Array(N * N), C = new Float32Array(N * N);
  L.forEach(([fn, k], l) => { let m = 0; for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) { const r = fn((x + .5) / N, (y + .5) / N); H[i] = r[0]; m += C[i] = r[1]; } m /= N * N;
    for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) { const o = (l * N * N + i) * 4, X = y * N, a = H[X + (x + 1) % N] - H[X + (x + N - 1) % N], b = H[(y + 1) % N * N + x] - H[(y + N - 1) % N * N + x]; D[o] = 127.5 - max(-1, min(1, a * k)) * 127.5; D[o + 1] = 127.5 - max(-1, min(1, b * k)) * 127.5; D[o + 2] = min(255, C[i] / m * 128); D[o + 3] = max(0, min(255, H[i] * 200)); } });
  return D; }; })();
