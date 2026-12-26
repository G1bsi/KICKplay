/* ══════════════════════════════════════════════════════════════
   brands.js — команди й спонсори гонки названі, як популярні слоти (так попросив власник). Беремо лише назву словом:
   шрифти, знаки й кольори свої, логотипів і картинок самих ігор тут немає.
   BRANDS[id] = { name, c (фірмовий колір), bg (тло банера), draw(ctx, x, y, w, h, { color, mono }) } — логотип: знак + напис,
   вписаний і відцентрований у прямокутник, тло прозоре. Один і той самий малюнок іде на машини, банери й LED-екрани.
   TEAMS — 10 команд по 2 машини; ROWS — порядок рядків у атласі реклами (0…13 — спонсори, 14 — KICKplay …).
   ══════════════════════════════════════════════════════════════ */

const F = { u: '800 100px Unbounded, "Arial Black", sans-serif', o: '700 100px Oswald, "Arial Narrow", sans-serif', m: '800 100px Manrope, Arial, sans-serif', oi: 'italic 700 100px Oswald, "Arial Narrow", sans-serif', mi: 'italic 800 100px Manrope, Arial, sans-serif', j: '700 100px "JetBrains Mono", monospace' };
let MC = null; const MW = {};
// межі напису шрифтом 100px (для точного вписування за висотою великих літер)
function measure(txt, font, track) {
  const k = txt + font + track; if (MW[k]) return MW[k];
  if (!MC) MC = (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : document.createElement('canvas')).getContext('2d');
  MC.font = font; if ('letterSpacing' in MC) MC.letterSpacing = (track || 0) + 'px'; const m = MC.measureText(txt);
  return (MW[k] = { w: m.actualBoundingBoxRight + m.actualBoundingBoxLeft, l: m.actualBoundingBoxLeft, a: m.actualBoundingBoxAscent, d: m.actualBoundingBoxDescent });
}
// напис у прямокутнику: h — висота літер
function word(c, txt, font, x, y, h, track) {
  const m = measure(txt, font, track), k = h / m.a; c.save(); c.translate(x + m.l * k, y); c.scale(k, k); c.font = font; if ('letterSpacing' in c) c.letterSpacing = (track || 0) + 'px'; c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.fillText(txt, 0, 0); c.restore();
  return m.w * k;
}
const wordW = (txt, font, h, track) => { const m = measure(txt, font, track); return m.w * h / m.a; };

/* знаки: малюються у квадраті 0…1 (y вниз), колір уже встановлено */
const P = (c, pts) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); };
const MARKS = {
  bolt: c => { P(c, [[0.62, 0], [0.12, 0.58], [0.44, 0.58], [0.34, 1], [0.9, 0.38], [0.56, 0.38]]); c.fill(); },
  drop: c => { c.beginPath(); c.moveTo(0.5, 0); c.bezierCurveTo(0.62, 0.26, 0.9, 0.44, 0.9, 0.66); c.arc(0.5, 0.64, 0.4, 0.05, Math.PI - 0.05); c.bezierCurveTo(0.1, 0.44, 0.38, 0.26, 0.5, 0); c.fill(); c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.arc(0.5, 0.64, 0.2, 0.2, Math.PI * 0.72); c.lineWidth = 0.075; c.lineCap = 'round'; c.stroke(); c.globalCompositeOperation = 'source-over'; },
  hex: c => { const h = r => { c.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; c.lineTo(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r); } c.closePath(); }; h(0.5); c.fill(); c.globalCompositeOperation = 'destination-out'; h(0.27); c.fill(); c.globalCompositeOperation = 'source-over'; h(0.13); c.fill(); },
  peak: c => { P(c, [[0, 0.92], [0.4, 0.12], [0.58, 0.48], [0.68, 0.3], [1, 0.92], [0.76, 0.92], [0.66, 0.68], [0.55, 0.92]]); c.fill(); },
  ring: c => { c.lineWidth = 0.17; c.beginPath(); c.arc(0.5, 0.5, 0.41, -0.55, Math.PI * 1.45); c.stroke(); c.beginPath(); c.arc(0.5, 0.5, 0.15, 0, 7); c.fill(); },
  wing: c => { for (let i = 0; i < 3; i++) { P(c, [[0.02 + i * 0.17, 0.2 + i * 0.24], [1 - i * 0.04, 0.2 + i * 0.24], [0.86 - i * 0.05, 0.36 + i * 0.24], [0.16 + i * 0.17, 0.36 + i * 0.24]]); c.fill(); } },
  bars: c => { for (let i = 0; i < 4; i++) { const h = [0.42, 0.72, 1, 0.58][i]; c.fillRect(i * 0.265, 1 - h, 0.18, h); } },
  gem: c => { P(c, [[0.24, 0.1], [0.76, 0.1], [1, 0.4], [0.5, 0.96], [0, 0.4]]); c.fill(); c.globalCompositeOperation = 'destination-out'; c.lineWidth = 0.055; c.beginPath(); c.moveTo(0, 0.4); c.lineTo(1, 0.4); c.moveTo(0.33, 0.4); c.lineTo(0.5, 0.96); c.lineTo(0.67, 0.4); c.stroke(); c.globalCompositeOperation = 'source-over'; },
  orbit: c => { c.beginPath(); c.arc(0.5, 0.5, 0.24, 0, 7); c.fill(); c.lineWidth = 0.085; c.save(); c.translate(0.5, 0.5); c.rotate(-0.5); c.beginPath(); c.ellipse(0, 0, 0.5, 0.2, 0, 0, 7); c.stroke(); c.restore(); },
  chev: c => { for (let i = 0; i < 2; i++) { const o = i * 0.36; P(c, [[o, 0.06], [o + 0.24, 0.06], [o + 0.62, 0.5], [o + 0.24, 0.94], [o, 0.94], [o + 0.38, 0.5]]); c.fill(); } },
  cloud: c => { c.beginPath(); c.arc(0.28, 0.6, 0.22, 0, 7); c.arc(0.52, 0.42, 0.29, 0, 7); c.arc(0.77, 0.6, 0.21, 0, 7); c.rect(0.28, 0.56, 0.5, 0.25); c.fill(); },
  gate: c => { c.lineWidth = 0.17; c.beginPath(); c.moveTo(0.1, 1); c.lineTo(0.1, 0.46); c.arc(0.5, 0.48, 0.4, Math.PI, 0); c.lineTo(0.9, 1); c.stroke(); c.fillRect(0.41, 0.5, 0.18, 0.5); },
  star: c => { c.beginPath(); for (let i = 0; i < 8; i++) { const a = -Math.PI / 2 + i * Math.PI / 4, r = i % 2 ? 0.17 : 0.52; c.lineTo(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r); } c.closePath(); c.fill(); },
  star5: c => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.22 : 0.53; c.lineTo(0.5 + Math.cos(a) * r, 0.53 + Math.sin(a) * r); } c.closePath(); c.fill(); },
  house: c => { P(c, [[0.5, 0.02], [1, 0.46], [0.88, 0.46], [0.88, 0.98], [0.12, 0.98], [0.12, 0.46], [0, 0.46]]); c.fill(); c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.moveTo(0.3, 1); c.lineTo(0.3, 0.68); c.arc(0.5, 0.68, 0.2, Math.PI, 0); c.lineTo(0.7, 1); c.fill(); c.globalCompositeOperation = 'source-over'; },
  mask: c => { c.beginPath(); c.moveTo(0, 0.3); c.quadraticCurveTo(0.5, 0.16, 1, 0.3); c.quadraticCurveTo(0.98, 0.76, 0.7, 0.78); c.quadraticCurveTo(0.56, 0.76, 0.5, 0.6); c.quadraticCurveTo(0.44, 0.76, 0.3, 0.78); c.quadraticCurveTo(0.02, 0.76, 0, 0.3); c.fill(); c.globalCompositeOperation = 'destination-out'; for (const x of [0.27, 0.73]) { c.beginPath(); c.ellipse(x, 0.48, 0.12, 0.085, 0, 0, 7); c.fill(); } c.globalCompositeOperation = 'source-over'; },
  cherry: c => { for (const [x, y] of [[0.26, 0.74], [0.74, 0.68]]) { c.beginPath(); c.arc(x, y, 0.23, 0, 7); c.fill(); } c.lineWidth = 0.075; c.beginPath(); c.moveTo(0.28, 0.54); c.quadraticCurveTo(0.34, 0.2, 0.62, 0.06); c.quadraticCurveTo(0.62, 0.3, 0.72, 0.48); c.stroke(); c.beginPath(); c.ellipse(0.8, 0.13, 0.18, 0.09, 0.3, 0, 7); c.fill(); },
  fish: c => { c.beginPath(); c.moveTo(0, 0.5); c.quadraticCurveTo(0.3, 0.1, 0.72, 0.46); c.lineTo(1, 0.2); c.lineTo(0.93, 0.5); c.lineTo(1, 0.8); c.lineTo(0.72, 0.54); c.quadraticCurveTo(0.3, 0.9, 0, 0.5); c.fill(); c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.arc(0.2, 0.44, 0.05, 0, 7); c.fill(); c.globalCompositeOperation = 'source-over'; },
  book: c => { P(c, [[0.47, 0.18], [0.47, 0.96], [0, 0.82], [0, 0.04]]); c.fill(); P(c, [[0.53, 0.18], [0.53, 0.96], [1, 0.82], [1, 0.04]]); c.fill(); },
  candy: c => { P(c, [[0.24, 0.5], [0, 0.2], [0, 0.8]]); c.fill(); P(c, [[0.76, 0.5], [1, 0.2], [1, 0.8]]); c.fill(); c.beginPath(); c.arc(0.5, 0.5, 0.3, 0, 7); c.fill(); c.globalCompositeOperation = 'destination-out'; c.lineWidth = 0.07; c.beginPath(); c.arc(0.3, 0.5, 0.24, -0.9, 0.9); c.moveTo(0.67, 0.31); c.arc(0.52, 0.5, 0.24, -0.9, 0.9); c.stroke(); c.globalCompositeOperation = 'source-over'; },
  fin: c => { c.beginPath(); c.moveTo(0.02, 0.76); c.quadraticCurveTo(0.42, 0.62, 0.62, 0.04); c.quadraticCurveTo(0.68, 0.5, 0.98, 0.76); c.closePath(); c.fill(); c.fillRect(0.1, 0.86, 0.8, 0.09); },
  lolly: c => { c.lineWidth = 0.09; c.beginPath(); c.moveTo(0.5, 0.6); c.lineTo(0.5, 1); c.stroke(); c.beginPath(); c.arc(0.5, 0.36, 0.36, 0, 7); c.fill(); c.globalCompositeOperation = 'destination-out'; c.lineWidth = 0.065; c.beginPath(); for (let i = 0; i <= 40; i++) { const a = i * 0.27, q = 0.012 + i * 0.0068; c.lineTo(0.5 + Math.cos(a) * q, 0.36 + Math.sin(a) * q); } c.stroke(); c.globalCompositeOperation = 'source-over'; },
  steps: c => { for (let i = 0; i < 4; i++) c.fillRect(0.36 - i * 0.12, 0.08 + i * 0.23, 0.28 + i * 0.24, 0.17); },
  grid: c => { for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) if ((x + y) % 2 === 0) c.fillRect(x * 0.36, y * 0.36, 0.28, 0.28); },
  // знак KICKplay: блочна «K» із піксельними сходинками, як у логотипі сайту
  kick: c => { const u = 1 / 6; for (const [x, y, w, h] of [[0, 0, 2, 6], [2, 2, 1, 2], [3, 1, 1, 1], [3, 4, 1, 1], [4, 0, 2, 1], [4, 5, 2, 1], [3, 1, 2, 1], [3, 4, 2, 1]]) c.fillRect(x * u, y * u, w * u + 0.002, h * u + 0.002); },
};

function brand(name, mark, font, o) {
  return { name, c: o.c, bg: o.bg, draw(ctx, x, y, w, h, opt = {}) {
    const txt = o.txt || name, tr = o.tr || 0, k = o.k || 0.66, ms = o.ms || 1, gap = o.gap == null ? 0.28 : o.gap;   // k — висота літер відносно знака
    let H = h; const W = q => (mark ? q * ms * (o.mw || 1) + q * gap : 0) + wordW(txt, F[font], q * k, tr); if (W(H) > w) H *= w / W(H);
    const tw = W(H); let cx = x + (w - tw) / 2; const cy = y + h / 2; ctx.save(); ctx.fillStyle = ctx.strokeStyle = opt.color || o.c;
    if (mark) { ctx.save(); ctx.translate(cx, cy - H * ms / 2); ctx.scale(H * ms, H * ms); if (o.mc && !opt.mono) ctx.fillStyle = ctx.strokeStyle = o.mc; layer(ctx, MARKS[mark], H * ms); ctx.restore(); cx += H * ms * (o.mw || 1) + H * gap; }
    word(ctx, txt, F[font], cx, cy + H * k / 2, H * k, tr); ctx.restore();
  } };
}
// знаки з «вирізами» (destination-out) малюємо на окремому полотні, щоб не пробити тло під ними
function layer(ctx, fn, px) {
  const s = Math.max(16, Math.ceil(px * 1.12)), cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(s, s) : Object.assign(document.createElement('canvas'), { width: s, height: s }), c = cv.getContext('2d');
  c.translate(s * 0.05, s * 0.05); c.scale(s * 0.9, s * 0.9); c.fillStyle = c.strokeStyle = ctx.fillStyle; fn(c); ctx.drawImage(cv, -0.0556, -0.0556, 1.1112, 1.1112);
}

export const BRANDS = {
  kickplay: brand('KICKplay', 'kick', 'u', { c: '#53fc18', bg: '#0b0e0a', k: 0.7, gap: 0.3 }),
  wanted: brand('Wanted Dead or a Wild', 'star5', 'o', { txt: 'WANTED', c: '#ffc21a', bg: '#141210', k: 0.8, tr: 10, gap: 0.2 }),
  olympus: brand('Gates of Olympus', 'bolt', 'o', { txt: 'GATES OF OLYMPUS', c: '#ffffff', mc: '#ffc83d', bg: '#2a49b8', k: 0.74, tr: 3, gap: 0.14 }),
  doghouse: brand('The Dog House', 'house', 'm', { txt: 'DOG HOUSE', c: '#ffffff', bg: '#cf2a16', k: 0.64, tr: 2 }),
  bandit: brand('Le Bandit', 'mask', 'mi', { c: '#0d1a0b', bg: '#7ddc3a', k: 0.72, mw: 1 }),
  fruitparty: brand('Fruit Party', 'cherry', 'm', { c: '#ffffff', mc: '#ff3b3b', bg: '#0b2a5b', k: 0.7 }),
  bigbass: brand('Big Bass Bonanza', 'fish', 'oi', { txt: 'BIG BASS BONANZA', c: '#ffffff', mc: '#ffd84a', bg: '#0c7f86', k: 0.76, tr: 3, gap: 0.2 }),
  starburst: brand('Starburst', 'star', 'u', { txt: 'STARBURST', c: '#ffffff', mc: '#ff6be0', bg: '#2a1155', k: 0.52, gap: 0.24 }),
  bookofdead: brand('Book of Dead', 'book', 'o', { txt: 'BOOK OF DEAD', c: '#e9c46a', bg: '#10261e', k: 0.76, tr: 6, gap: 0.26 }),
  sweetbonanza: brand('Sweet Bonanza', 'candy', 'm', { c: '#ffffff', mc: '#ffe14d', bg: '#e8437f', k: 0.7, ms: 1.05 }),
  razorshark: brand('Razor Shark', 'fin', 'oi', { txt: 'RAZOR SHARK', c: '#dff4ff', mc: '#38b6ff', bg: '#101a24', k: 0.78, tr: 4, gap: 0.2 }),
  sugarrush: brand('Sugar Rush', 'lolly', 'm', { c: '#5a1650', mc: '#e8437f', bg: '#ffc4e4', k: 0.72, gap: 0.16 }),
  gonzo: brand("Gonzo's Quest", 'steps', 'm', { c: '#1c1a10', mc: '#7a4a12', bg: '#f0b429', k: 0.66 }),
  mental: brand('Mental', 'ring', 'j', { txt: 'MENTAL', c: '#111418', mc: '#d21f1f', bg: '#e6e6e1', k: 0.7 }),
};
export const ROWS = ['wanted', 'fruitparty', 'olympus', 'starburst', 'doghouse', 'mental', 'bookofdead', 'gonzo', 'sweetbonanza', 'razorshark', 'bigbass', 'bandit', 'sugarrush', 'kickplay', 'kickplay'];

/* c1 — основний колір, c2 — другий, c3 — яскравий акцент, c4 — темний низ */
export const TEAMS = [
  { id: 'wanted', name: 'Wanted Dead or a Wild', short: 'WNT', c1: '#17181a', c2: '#ffd000', c3: '#ffffff', c4: '#0c0c0d', pattern: 0, sponsors: ['wanted', 'mental', 'olympus', 'kickplay'] },
  { id: 'olympus', name: 'Gates of Olympus', short: 'OLY', c1: '#f2f5f7', c2: '#2a49b8', c3: '#ffb81f', c4: '#10182b', pattern: 1, sponsors: ['olympus', 'fruitparty', 'bookofdead', 'kickplay'] },
  { id: 'doghouse', name: 'The Dog House', short: 'DOG', c1: '#d2200f', c2: '#ffffff', c3: '#111111', c4: '#1a0705', pattern: 2, sponsors: ['doghouse', 'gonzo', 'bandit', 'kickplay'] },
  { id: 'bandit', name: 'Le Bandit', short: 'BAN', c1: '#101410', c2: '#53fc18', c3: '#e9ffe0', c4: '#070907', pattern: 3, sponsors: ['bandit', 'sugarrush', 'razorshark', 'kickplay'] },
  { id: 'fruitparty', name: 'Fruit Party', short: 'FRU', c1: '#ff6a13', c2: '#0b2a5b', c3: '#8fdcff', c4: '#07162e', pattern: 4, sponsors: ['fruitparty', 'bigbass', 'mental', 'kickplay'] },
  { id: 'bigbass', name: 'Big Bass Bonanza', short: 'BAS', c1: '#17b5a6', c2: '#e9f4f2', c3: '#0d1c22', c4: '#07191a', pattern: 5, sponsors: ['bigbass', 'bookofdead', 'razorshark', 'kickplay'] },
  { id: 'starburst', name: 'Starburst', short: 'STB', c1: '#2a1743', c2: '#c9a6ff', c3: '#ff4fd8', c4: '#0f0819', pattern: 6, sponsors: ['starburst', 'sweetbonanza', 'sugarrush', 'kickplay'] },
  { id: 'bookofdead', name: 'Book of Dead', short: 'BOD', c1: '#0a3d2c', c2: '#d8b46a', c3: '#ffffff', c4: '#04150f', pattern: 7, sponsors: ['bookofdead', 'bandit', 'gonzo', 'kickplay'] },
  { id: 'sweetbonanza', name: 'Sweet Bonanza', short: 'SWB', c1: '#ff6fa8', c2: '#ffffff', c3: '#202a6b', c4: '#2a0d1b', pattern: 8, sponsors: ['sweetbonanza', 'olympus', 'bigbass', 'kickplay'] },
  { id: 'razorshark', name: 'Razor Shark', short: 'RAZ', c1: '#aab3bd', c2: '#14181d', c3: '#38b6ff', c4: '#0d1013', pattern: 9, sponsors: ['razorshark', 'wanted', 'doghouse', 'kickplay'] },
];

/* атлас реклами: 18 рядків, у кожному — картинка 8:1 (логотип на фірмовому тлі). 15 — шахи, 16 — зелена панель маршала, 17 — ТВ-екран (малює рендер) */
export const ATLAS_ROWS = 18;
export function paintBoards(ctx, W, H) {
  const h = H / ATLAS_ROWS; ctx.save(); ctx.fillStyle = '#0b0e0a'; ctx.fillRect(0, 0, W, H);
  ROWS.forEach((id, i) => { const b = BRANDS[id], y = i * h; ctx.fillStyle = b.bg; ctx.fillRect(0, y, W, h); b.draw(ctx, W * 0.09, y + h * 0.17, W * 0.82, h * 0.66); });
  { const y = 15 * h, q = h / 4; for (let r = 0; r < 4; r++) for (let x = 0; x < W / q; x++) { ctx.fillStyle = (r + x) % 2 ? '#f4f4f2' : '#0d0d0e'; ctx.fillRect(x * q, y + r * q, q + 1, q + 1); } }
  ctx.fillStyle = '#12e05a'; ctx.fillRect(0, 16 * h, W, h); ctx.fillStyle = '#10141a'; ctx.fillRect(0, 17 * h, W, h);
  ctx.restore();
}
