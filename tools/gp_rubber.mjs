/* Гума на трасі гонки: гонка ботів → де їхали колеса → public/gp/tex/rubber.png
   (сіра картинка: 64 рядки гуми впоперек дороги, рядок середньої лінії, рядок гальмування; стовпець = вузол траси).
   Запуск: node tools/gp_rubber.mjs <тимчасовий.raw>  — png складає python (PIL). */
import fs from 'fs'; import { execFileSync } from 'child_process'; import { fileURLToPath } from 'url';
import { buildTrack } from '../public/gp/track.js'; import { simulateRace } from '../public/gp/sim.js';

// гума на дорозі із запису гонки: там, де справді їхали колеса
function rubberOf(T, rec) {
  const N = T.N, L = T.L, soft = (B, r) => { const C = B.slice(); for (let i = 0; i < N; i++) { let q = 0; for (let k = -r; k <= r; k++) q += C[(i + k + N) % N]; B[i] = q / (2 * r + 1); } };
  const RW = 64, rub = new Float32Array(N * RW), brk = new Float32Array(N), line = new Float32Array(N), cnt = new Float32Array(N);
  if (rec) {
    const st = {}; for (let i = 0; i < rec.n; i++) for (let f = 0; f < rec.frames; f += 1) { const k = f * rec.n + i, S = rec.S[k]; if (S < -200 || S > rec.laps * L + 200) continue; const v = rec.V[k]; if (v < 1) continue; const s = ((S % L) + L) % L, j = Math.floor(s / T.ds) % N, d = rec.D[k], w = v / 60 / T.ds; line[j] += d * w; cnt[j] += w; brk[j] += (rec.BRK[k] > 0.35 ? 1 : 0) * w; const hard = 0.5 + 1.2 * Math.min(1, Math.abs(rec.K[k]) / 30) + 1.4 * rec.BRK[k];
      for (const o of [-0.82, 0.82]) { const q = (d + o + 8) / 16 * RW - 0.5, a = Math.floor(q), t = q - a; if (a >= 0 && a + 1 < RW) { rub[a * N + j] += w * hard * (1 - t); rub[(a + 1) * N + j] += w * hard * t; } } }
  }
  for (let i = 0; i < N; i++) { if (cnt[i] > 0) { line[i] /= cnt[i]; brk[i] /= cnt[i]; } }
  for (let p = 0; p < 2; p++) for (let r = 0; r < RW; r++) { const row = rub.subarray(r * N, r * N + N); soft(row, 9); } soft(line, 6); soft(brk, 5);
  { const t = rub.slice(); for (let r = 0; r < RW; r++) for (let i = 0; i < N; i++) { let q = 0, w = 0; for (let k = -2; k <= 2; k++) { const y = r + k; if (y < 0 || y >= RW) continue; const g = [6, 4, 1][Math.abs(k)]; q += t[y * N + i] * g; w += g; } rub[r * N + i] = q / w; } }
  let mx = 0; for (let i = 0; i < N; i += 7) { let m = 0; for (let r = 0; r < RW; r++) m = Math.max(m, rub[r * N + i]); mx += m; } mx /= N / 7; const R8 = new Uint8Array(N * RW); if (mx > 0) for (let i = 0; i < R8.length; i++) R8[i] = Math.min(255, 255 * (1 - Math.exp(-rub[i] / mx * 1.15)));
  return { R8, line, brk, RW };
}

const T = buildTrack(), rec = simulateRace(T, { n: 20, laps: 3, seed: 4242 }), { R8, line, brk, RW } = rubberOf(T, rec), N = T.N, O = new Uint8Array(N * (RW + 2));
O.set(R8); for (let i = 0; i < N; i++) { O[RW * N + i] = Math.round((line[i] + 8) / 16 * 255); O[(RW + 1) * N + i] = Math.round(Math.min(1, brk[i]) * 255); }
const raw = process.argv[2], out = fileURLToPath(new URL('../public/gp/tex/rubber.png', import.meta.url)); fs.writeFileSync(raw, O);
execFileSync('python', ['-c', `from PIL import Image; import sys; Image.frombytes('L', (${N}, ${RW + 2}), open(sys.argv[1], 'rb').read()).save(sys.argv[2], optimize=True)`, raw, out]);
console.log(N, 'x', RW + 2, fs.statSync(out).size, 'байтів', 'лінія', Math.min(...line).toFixed(2), Math.max(...line).toFixed(2));
