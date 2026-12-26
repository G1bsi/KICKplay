/* plinko2/phys.js — правила й фізика «Плинко». Числа, порядок кілочків і сам крок — ті самі, що в public/plinko.js:
   лунку вирішує фізика з випадкової точки скидання (crypto) й crypto-зерна дрібних відхилень у ударах.
   Відмінність одна: крок сталий (1/360 с — як був на екрані 60 Гц), тому результат не залежить від частоти кадрів,
   а весь шлях відомий у мить кидка; на екрані він лише показується. Рівність зі старим кодом перевіряє tools/plinko2_test.mjs. */
export const X0 = -8.5, X1 = 8.5, TOP = 24, SLOT_H = 3, BED = 1.7, SLOTS = 16, SW = (X1 - X0) / SLOTS, START = TOP - 1, AIM = 7.2;
const BALL_R = .34, PEG_R = .13, G = 11, BOUNCE = 1.3, VMAX = 6.5;
export const STEP = 1 / 360, LIMIT = 25;                       // LIMIT — страховка: за 25 с зараховуємо лунку, над якою шарик

export const PEGS = [];
for (let r = 0; r < 14; r++) {
  const y = 21.4 - r * 1.36, off = r % 2 ? 1.3 / 2 : 0;
  for (let x = -7.15 + off; x <= 7.2; x += 1.3) if (Math.abs(x) <= 7.2) PEGS.push({ x, y, row: r });
  if (r % 2) PEGS.push({ x: X0, y, r: .45, row: r }, { x: X1, y, r: .45, row: r });      // напівкруглі відбійники на стінках
}
const FIRST = []; PEGS.forEach((p, i) => { if (FIRST[p.row] === undefined) FIRST[p.row] = i; }); FIRST.push(PEGS.length);
const DIVS = Array.from({ length: SLOTS + 1 }, (_, k) => X0 + k * SW);
export const slotX = k => X0 + (k + .5) * SW;
export const slotOf = x => Math.max(0, Math.min(SLOTS - 1, Math.floor((x - X0) / SW)));

export function jitter(seed) {   // та сама послідовність, що й у старому режимі
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* один крок. on(що, номер, швидкість удару, nx, ny) — для звуку й показу; на рух не впливає */
function step(b, dt, jit, on) {
  b.vy -= G * dt;
  b.x += b.vx * dt; b.y += b.vy * dt;
  // кілочки: дивимось лише ряди поруч (решта не дотягнеться), порядок — той самий
  const r0 = Math.max(0, Math.ceil((21.4 - b.y - 1.7) / 1.36)), r1 = Math.min(13, Math.floor((21.4 - b.y + 1.7) / 1.36));
  if (r0 <= r1) for (let i = FIRST[r0], e = FIRST[r1 + 1]; i < e; i++) {
    const p = PEGS[i], dx = b.x - p.x, dy = b.y - p.y, rr = BALL_R + (p.r || PEG_R), d2 = dx * dx + dy * dy;
    if (d2 >= rr * rr || d2 < 1e-6) continue;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
    b.x = p.x + nx * rr; b.y = p.y + ny * rr;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      const vt = b.vx * -ny + b.vy * nx;
      b.vx -= BOUNCE * vn * nx; b.vy -= BOUNCE * vn * ny;
      b.vx += (jit() - .5) * .9;
      if (on) on(p.r ? 'bump' : 'peg', i, -vn, nx, ny, vt);
    }
  }
  if (b.x < X0 + BALL_R) { b.x = X0 + BALL_R; if (on && b.vx < 0) on('wall', 0, -b.vx, 1, 0, b.vy); b.vx = Math.abs(b.vx) * .5; }
  if (b.x > X1 - BALL_R) { b.x = X1 - BALL_R; if (on && b.vx > 0) on('wall', 1, b.vx, -1, 0, -b.vy); b.vx = -Math.abs(b.vx) * .5; }
  // перегородки лунок (вище 3.42 жодна не дотягнеться)
  if (b.y < SLOT_H + .5) for (let k = 1; k < SLOTS; k++) {
    const x = DIVS[k], cy = Math.min(SLOT_H, Math.max(0, b.y)), dx = b.x - x, dy = b.y - cy, d2 = dx * dx + dy * dy, rr = BALL_R + .08;
    if (d2 >= rr * rr || d2 < 1e-6) continue;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
    b.x = x + nx * rr; b.y = cy + ny * rr;
    const vn = b.vx * nx + b.vy * ny; if (vn < 0) { const vt = b.vx * -ny + b.vy * nx; b.vx -= 1.4 * vn * nx; b.vy -= 1.4 * vn * ny; if (on) on('div', k, -vn, nx, ny, vt); }
    if (b.y > SLOT_H && Math.abs(dx) < .12 && Math.abs(b.vx) < .6) b.vx += (jit() < .5 ? -1 : 1) * 1.6;      // завис на верхівці — скочується
  }
  // дно лунки підняте (BED): лунки короткі, а куди впаде — не змінилось, бо між перегородками шарик уже не перескочить
  if (b.y < BED + BALL_R + .05) { b.y = BED + BALL_R + .05; if (on && b.vy < 0) on('floor', 0, -b.vy, 0, 1, -b.vx); b.vy = Math.abs(b.vy) * .3; b.vx *= .8; }
  const sp = Math.hypot(b.vx, b.vy); if (sp > VMAX) { b.vx *= VMAX / sp; b.vy *= VMAX / sp; }
}

/* увесь кидок: x — точка скидання, seed — зерно. rec — записати шлях (по точці на крок) і удари.
   → { slot, t, kicks, late, n, path: Float32Array(x,y,…), hits: [{ t, kind, i, v, nx, ny, vt }] } */
export function drop(x, seed, rec) {
  const jit = jitter(seed), b = { x, y: START, vx: 0, vy: -1 }, max = Math.round(LIMIT / STEP), path = rec ? new Float32Array((max + 2) * 2) : null, hits = [];
  let n = 0, calm = 0, stuck = 0, kicks = 0;
  const on = rec ? (kind, i, v, nx, ny, vt) => hits.push({ t: n * STEP, kind, i, v, nx, ny, vt }) : null;
  if (rec) { path[0] = b.x; path[1] = b.y; }
  while (n < max) {
    step(b, STEP, jit, on); n++;
    if (rec) { path[n * 2] = b.x; path[n * 2 + 1] = b.y; }
    const sp = Math.hypot(b.vx, b.vy);
    if (b.y < SLOT_H - .4 && sp < 1.2) { if (++calm > 120) break; } else calm = 0;
    if (b.y > SLOT_H && sp < .5) { if (++stuck > 180) { b.vx = (jit() < .5 ? -1 : 1) * (2 + jit() * 2); b.vy = 3; stuck = 0; kicks++; } } else stuck = 0;
  }
  return { slot: slotOf(b.x), t: n * STEP, n, kicks, late: n >= max, path: rec ? path.subarray(0, (n + 1) * 2) : null, hits };
}

// ── ікси: рівні, округлення й розкладка — як були ──
const TIERS = [
  { t: [1, 1], n: 1, edge: 4 },            // найбільший — рівно «до», лише в одній з 4 крайніх лунок
  { t: [.62, .85], n: 2, edge: 6 },        // великі — у 6 крайніх
  { t: [.3, .55], n: 4 },
  { t: [0, .25], n: 8 },
];
function niceX(v) { if (v < 100) return Math.max(2, Math.round(v)); const p = Math.pow(10, Math.floor(Math.log10(v)) - 1); return Math.round(v / p / 5) * p * 5; }
export function makeBoard(lo, hi, rnd, dbl = true) {   // dbl = false — без DOUBLE: замість нього ще один малий ікс
  const items = [];
  for (const t of TIERS) for (let k = 0; k < t.n + (!dbl && t === TIERS[3] ? 1 : 0); k++) { const f = t.t[0] + (t.t[1] - t.t[0]) * rnd(); items.push({ m: f >= 1 ? hi : Math.min(hi, Math.max(lo, niceX(lo * Math.pow(hi / lo, f)))), edge: t.edge || 0 }); }
  if (dbl) items.push({ dbl: true, edge: 0 }); return items;
}
export function placeOrder(items, rnd) {   // → номер лунки для кожного ікса
  const free = new Set([...Array(SLOTS).keys()]), order = Array(items.length), outer = n => { const a = []; for (let k = 0; k < n / 2; k++) a.push(k, SLOTS - 1 - k); return a; };
  for (const i of items.map((_, i) => i).sort((a, b) => (items[a].edge || 99) - (items[b].edge || 99))) {
    const pool = items[i].edge ? outer(items[i].edge).filter(x => free.has(x)) : [...free], pick = (pool.length ? pool : [...free])[Math.floor(rnd() * (pool.length || free.size))];
    order[i] = pick; free.delete(pick);
  }
  return order;
}
/* порядок відкриття: за зростанням, передостанній — DOUBLE, останній — найбільший */
export function revealOrder(items) {
  const idx = items.map((_, i) => i).filter(i => !items[i].dbl).sort((a, b) => items[a].m - items[b].m), top = idx.pop();
  return idx.concat(items.map((_, i) => i).filter(i => items[i].dbl), [top]);
}
export const fmt = v => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
/* межі іксів із полів вводу: цілі, від 2, «до» — щонайменше на 2 більше */
export function rangeX(a, b) {
  const num = v => parseFloat(String(v == null ? '' : v).replace(',', '.').replace(/[^\d.]/g, '')); let lo = num(a), hi = num(b);
  if (!(lo >= 2)) lo = 2; if (!(hi > 0)) hi = 100; lo = Math.round(lo); hi = Math.round(hi); if (hi < lo) [lo, hi] = [hi, lo]; if (hi < lo + 2) hi = lo + 2; return [lo, hi];
}
export function betOf(v) { let b = parseFloat(String(v == null ? '' : v).replace(/[^\d.]/g, '')); if (!(b > 0)) b = 100; return Math.max(1, Math.round(b)); }
