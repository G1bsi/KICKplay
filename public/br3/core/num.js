/* core/num.js — спільна арифметика. У коді руху, зброї й зони дозволено лише + - * / Math.sqrt Math.floor Math.abs Math.min Math.max і sin/cos ЗВІДСИ:
   Math.sin/cos/atan2/pow у різних браузерах відрізняються останнім бітом, а передбачення гравця має збігатися з сервером до біта. */
export const HZ = 30, DT = 1 / HZ, MAP = 1000, CELL = 100, TAU = 6.283185307179586, PI = TAU / 2;
const N = 4096, S = new Float64Array(N + 1); for (let i = 0; i <= N; i++) S[i] = Math.round(Math.sin(i / N * TAU) * 1e9) / 1e9;
export const sin = a => { let q = a / TAU; q = (q - Math.floor(q)) * N; const i = Math.min(N - 1, Math.floor(q)); return S[i] + (S[i + 1] - S[i]) * (q - i); };
export const cos = a => sin(a + TAU / 4);
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const wrap = a => a - TAU * Math.floor((a + PI) / TAU);                      // у межі [-π, π)
export const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const hash = (a, b, c = 0) => { let h = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x7F4A7C15 | 0, 0xC2B2AE35) ^ Math.imul(c + 0x165667B1 | 0, 0x27D4EB2F); h ^= h >>> 15; h = Math.imul(h, 0x85EBCA6B); h ^= h >>> 13; h = Math.imul(h, 0xC2B2AE35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };   // 0…1, однакове всюди
/* квантування мережі */
export const qPos = v => clamp(Math.round(v * 65.535), 0, 65535), uPos = q => q / 65.535;            // 0…1000 м, крок 1,526 см
export const qYaw = a => Math.round(a / TAU * 65536) & 65535, uYaw = q => q / 65536 * TAU;
export const PMAX = 1.4835, qPit = a => Math.round(clamp(a, -PMAX, PMAX) / (PI / 2) * 32767), uPit = q => q / 32767 * (PI / 2);   // ±85°
/* клітинки: літера — стовпчик (захід→схід), число — рядок (північ→південь); індекс = рядок*10 + стовпчик */
const LET = 'ABCDEFGHIJ', CYR = { 'А': 'A', 'В': 'B', 'Б': 'B', 'С': 'C', 'Ц': 'C', 'Д': 'D', 'Е': 'E', 'Ф': 'F', 'Г': 'G', 'Н': 'H', 'Х': 'H', 'І': 'I', 'И': 'I', 'Й': 'J', 'Ж': 'J' };
export const cellIdx = (x, z) => clamp(Math.floor(z / CELL), 0, 9) * 10 + clamp(Math.floor(x / CELL), 0, 9), cellName = i => LET[i % 10] + (Math.floor(i / 10) + 1);
export function parseCell(text) { const m = /^[\s!]*([A-Za-zА-Яа-яІі])[\s\-_.,:]*(10|[1-9])[\s.!)]*$/.exec(String(text)); if (!m) return -1; const c = m[1].toUpperCase(), k = LET.indexOf(CYR[c] || c); return k < 0 ? -1 : (m[2] - 1) * 10 + k; }   // −1 — це не клітинка
