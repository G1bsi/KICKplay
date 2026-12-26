/* stake2/rules.js — правила «Крейзи» без екрана: числа, шанси, драбини, випадковість і фізика кубиків. Перенесено зі старого
   public/stake.js дослівно (tools/stake2_test.mjs rules порівнює обидва на однакових випадкових числах). Сцени й кнопок тут немає. */
export const rnd = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };   // випадкове ціле 0…n−1

// ── поля ставок і колесо ──
export const FIELDS = [
  { k: 'x2',    name: 'x2',        col: '#12c268' },
  { k: 'tower', name: 'Башня',     col: '#8650ff' },
  { k: 'dice',  name: 'Кубики',    col: '#ff8414' },
  { k: 'cards', name: 'Выше-ниже', col: '#1f9dff' },
];
export const F = Object.fromEntries(FIELDS.map(f => [f.k, f]));
export const SEG = 30, WR = 3;
// 12 секторів x2 (у кожній п'ятірці — два) і по 6 на бонус: бонуси чергуються, однакові поруч не стоять
export const WHEEL = (() => { const b = ['tower', 'dice', 'cards'], out = []; let j = 0; for (let i = 0; i < SEG; i++) out.push(i % 5 === 0 || i % 5 === 2 ? 'x2' : b[j++ % 3]); return out; })();
export const ODDS = { x2: 40, tower: 20, dice: 20, cards: 20 };
{ const sum = FIELDS.reduce((a, f) => a + ODDS[f.k], 0); for (const f of FIELDS) f.share = (Math.round(ODDS[f.k] / sum * 1000) / 10).toString().replace('.', ',') + '%'; }
// сектор, на якому зупиниться колесо: спершу поле за шансами, потім випадковий сектор цього поля
export function pickSector() {
  const sum = FIELDS.reduce((a, f) => a + ODDS[f.k], 0);
  let r = rnd(Math.max(1, Math.round(sum * 100))) / 100, k = FIELDS[FIELDS.length - 1].k;
  for (const f of FIELDS) { if (r < ODDS[f.k]) { k = f.k; break; } r -= ODDS[f.k]; }
  const idxs = WHEEL.map((w, i) => w === k ? i : -1).filter(i => i >= 0);
  return idxs[rnd(idxs.length)];
}
// ── язичок: довжина, півширина з кілочком, висота осі; rel — кут (°), де кілочок відпускає язичок ──
export const FL = { head: 0.2, eff: 0.08, rp: WR - 0.06, piv: WR + 0.45, K: 520, C: 11, vMax: 12, aMax: 0.75 };
FL.L = FL.piv - FL.rp - FL.eff + 0.07;
FL.rel = Math.acos((FL.rp * FL.rp + FL.piv * FL.piv - (FL.L + FL.eff) ** 2) / (2 * FL.rp * FL.piv)) * 180 / Math.PI;
/* план спіну вирішується до руху: сектор idx опиниться під язичком. Фінал з інтригою: «ледь переліз» — кілочок щойно зіскочив,
   «не доліз» — колесо впирається кілочком у язичок і відкочується назад, або звичайна зупинка десь у секторі */
export function planSpin() {
  const idx = pickSector(), da = 360 / SEG, mode = rnd(100), jitter = mode < 35 ? FL.rel + 0.3 + rnd(900) / 1000 - 0.5 * da
    : mode < 70 ? 0.5 * da - FL.rel * (0.25 + rnd(250) / 1000)
    : (rnd(1000) / 1000 - 0.5) * da * 0.4;
  const back = mode >= 35 && mode < 70 ? FL.rel + 0.6 + rnd(1500) / 1000 : 0;
  return { idx, back, target: 360 - (idx + 0.5) * da + jitter };
}
// язичок не може лишитись на кілочку: наскільки ще відкотити колесо, щоб він звільнився, лишаючись у тому самому секторі
export function settle(rot, idx) { const da = 360 / SEG, c = 360 - (idx + 0.5) * da, off = ((rot - c) % 360 + 540) % 360 - 180, lim = Math.max(0.2, 0.5 * da - FL.rel - 0.45); return Math.abs(off) > lim ? Math.sign(off) * lim - off : 0; }

// ── «Башня»: 6 поверхів, 3 двері, за одною бомба (x0); забрати можна після будь-якого поверху ──
export const TOWER = [3, 4, 6, 9, 14, 20];
export const pickTrap = () => rnd(3);
// ── «Кубики»: множник — більший із двох, дубль подвоює, 6–6 — x15; одиниця на будь-якому — x0 ──
export const throwDice = () => { const a = 1 + rnd(6), b = 1 + rnd(6); return [a, b]; };
export const diceMult = (a, b) => { const hi = Math.max(a, b); return a === 1 || b === 1 ? 0 : a === b ? (hi === 6 ? 15 : hi * 2) : hi; };
// ── «Выше-ниже»: «выше или равно» / «ниже или равно», множник кроку = 0,97 / шанс; множники перемножуються, максимум x10; помилка — x0 ──
export const HL = [1.5, 2, 3, 5, 10], HL_MAX = 10, HL_RTP = 0.97, RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'], SUITS = ['♠', '♥', '♦', '♣'];
export const firstCard = () => ({ r: 3 + rnd(6), s: rnd(4) }), nextCard = () => ({ r: rnd(13), s: rnd(4) });   // перша — із середини колоди (5…10)
export const odds = (r, g) => { const p = g === 'hi' ? (13 - r) / 13 : (r + 1) / 13; return { p, m: p >= 1 ? 1.01 : Math.max(1.01, Math.floor(HL_RTP / p * 100) / 100) }; };
export const guessOk = (g, cur, nx) => nx === cur || (g === 'hi' ? nx > cur : nx < cur);
export const climb = (tot, m) => Math.min(HL_MAX, Math.round(tot * m * 100) / 100);
export const rung = tot => HL.filter(v => tot >= v - 1e-9).length;

// міні-правила бонусу (тексти узгоджені з власником 2026-12-15, не міняти без нього)
export const RULES = {
  tower: ['На каждом этаже 3 двери, за одной бомба.', 'Прошёл этаж: множитель растёт: x3 → x4 → x6 → x9 → x14 → x20.', 'Забрать можно после любого этажа.'],
  dice:  ['Один бросок двух кубиков. Множитель равен большему из них.', 'Дубль удваивает: 2–2 = x4, 5–5 = x10, а 6–6 = максималка (x15).', 'Выпала хоть одна единица: ставка сгорает.'],
  cards: ['Угадай, следующая карта выше или ниже. Равная засчитывается.', 'Чем рискованнее выбор, тем больше множитель, и они перемножаются, максимум x10.', 'Забрать можно после любой угаданной карты. Ошибка сжигает ставку.'],
};
export const FIRST = { tower: 'первый этаж', dice: 'бросок', cards: 'первая карта' };

// ══ кидок кубиків — справжня фізика твердих тіл: гравітація, удари кутами об шкіру барабана й борт, тертя, зіткнення між собою.
//    Результат не підкручуємо під час руху: кидок рахуємо наперед (до показу), дивимось, яка грань тіла опиниться вгорі,
//    і так розставляємо цифри на кубику, щоб там стояло потрібне число. Далі — чиста фізика. ══
export const DIE_N = { 1: [0, 1, 0], 6: [0, -1, 0], 3: [1, 0, 0], 4: [-1, 0, 0], 2: [0, 0, 1], 5: [0, 0, -1] };   // нормаль грані зі значенням
export const DRUM_Y = 1.7, DIE_UP = DRUM_Y + 0.04 + 0.425;                     // висота шкіри барабана й центру кубика, що лежить на ній
const PH = { g: 20, dt: 1 / 200, e: 0.5, mu: 0.45, wallR: 2.72, H: 0.425 };
PH.I = (2 * PH.H) ** 2 / 6;   // момент інерції куба (маса 1) — однаковий для всіх осей
const CORN = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CORN.push([x * PH.H, y * PH.H, z * PH.H]);
const qRot = (q, v) => { const [x, y, z, w] = q, [a, b, c] = v, ix = w * a + y * c - z * b, iy = w * b + z * a - x * c, iz = w * c + x * b - y * a, iw = -x * a - y * b - z * c;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; };
const qInv = q => [-q[0], -q[1], -q[2], q[3]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// імпульс у точці контакту (B — друге тіло або null для нерухомої поверхні); повертає величину нормального імпульсу
function phResolve(A, rA, n, pen, B, rB, sv) {   // sv — швидкість поверхні (мембрана, що трясеться)
  const sh = B ? 0.5 : 1; for (let k = 0; k < 3; k++) { A.p[k] += n[k] * pen * 0.6 * sh; if (B) B.p[k] -= n[k] * pen * 0.6 * sh; }
  const va = A.v.map((v, k) => v + cross(A.w, rA)[k]), vb = B ? B.v.map((v, k) => v + cross(B.w, rB)[k]) : (sv || [0, 0, 0]);
  const vr = [va[0] - vb[0], va[1] - vb[1], va[2] - vb[2]], vn = dot(vr, n); if (vn >= 0) return 0;
  const kk = (r, d) => { const c = cross(r, d); return 1 + dot(c, c) / PH.I; };
  const e = vn > -1.2 ? 0 : PH.e, j = -(1 + e) * vn / (kk(rA, n) + (B ? kk(rB, n) : 0));
  const push = (T, r, d, s) => { const c = cross(r, d); for (let k = 0; k < 3; k++) { T.v[k] += d[k] * s; T.w[k] += c[k] * s / PH.I; } };
  push(A, rA, n, j); if (B) push(B, rB, n, -j);
  const vt = [vr[0] - n[0] * vn, vr[1] - n[1] * vn, vr[2] - n[2] * vn], tl = Math.hypot(...vt);
  if (tl > 1e-5) { const t = vt.map(v => v / tl), jt = Math.min(tl / (kk(rA, t) + (B ? kk(rB, t) : 0)), PH.mu * j); push(A, rA, t, -jt); if (B) push(B, rB, t, jt); }
  return j;
}
function phStep(bs, floor, ev, fv) {   // floor — поточна висота мембрани, fv — її вертикальна швидкість
  const dt = PH.dt;
  for (const b of bs) {
    b.v[1] -= PH.g * dt; for (let k = 0; k < 3; k++) b.p[k] += b.v[k] * dt;
    const [wx, wy, wz] = b.w, [x, y, z, w] = b.q, h = 0.5 * dt;
    b.q = [x + h * (wx * w + wy * z - wz * y), y + h * (wy * w + wz * x - wx * z), z + h * (wz * w + wx * y - wy * x), w - h * (wx * x + wy * y + wz * z)];
    const ql = Math.hypot(...b.q); b.q = b.q.map(v => v / ql);
  }
  for (let it = 0; it < 2; it++) {
    for (const b of bs) for (const c of CORN) {
      const r = qRot(b.q, c), px = b.p[0] + r[0], py = b.p[1] + r[1], pz = b.p[2] + r[2];
      if (py < floor) { const j = phResolve(b, r, [0, 1, 0], floor - py, null, null, [0, fv, 0]); if (j > ev.floor) ev.floor = j; b.ground = true; }
      const rad = Math.hypot(px, pz); if (rad > PH.wallR) { const j = phResolve(b, r, [-px / rad, 0, -pz / rad], rad - PH.wallR, null); if (j > ev.hit) ev.hit = j; }
    }
    for (const [A, B] of [[bs[0], bs[1]], [bs[1], bs[0]]]) {   // кути одного кубика, що зайшли в інший
      const qi = qInv(B.q);
      for (const c of CORN) {
        const r = qRot(A.q, c), pw = [A.p[0] + r[0], A.p[1] + r[1], A.p[2] + r[2]], l = qRot(qi, [pw[0] - B.p[0], pw[1] - B.p[1], pw[2] - B.p[2]]);
        if (Math.abs(l[0]) >= PH.H || Math.abs(l[1]) >= PH.H || Math.abs(l[2]) >= PH.H) continue;
        let ax = 0; for (let k = 1; k < 3; k++) if (PH.H - Math.abs(l[k]) < PH.H - Math.abs(l[ax])) ax = k;
        const nl = [0, 0, 0]; nl[ax] = Math.sign(l[ax]) || 1; const n = qRot(B.q, nl);
        const j = phResolve(A, r, n, PH.H - Math.abs(l[ax]), B, [pw[0] - B.p[0], pw[1] - B.p[1], pw[2] - B.p[2]]); if (j > ev.hit) ev.hit = j;
      }
    }
  }
  for (const b of bs) if (b.ground) { const f = 1 - 1.6 * dt; for (let k = 0; k < 3; k++) { b.w[k] *= f; b.v[k] *= 1 - 0.6 * dt; } b.ground = false; }
}
export { qRot, qInv };
// грань, що дивиться вгору (значення 1…6) для орієнтації q
export const upFace = q => { const u = qRot(qInv(q), [0, 1, 0]); let best = 1, bd = -2; for (const v in DIE_N) { const d = dot(u, DIE_N[v]); if (d > bd) { bd = d; best = +v; } } return best; };
// мембрана-барабан трясеться SHAKE секунд (амплітуда «пливе», щоб стрибки були нерівні), потім завмирає — і кубики заспокоюються
export const SHAKE = 5;
export const memAt = t => { if (t > SHAKE + 0.5) return [0, 0];
  const fade = t < SHAKE ? 1 : 1 - (t - SHAKE) / 0.5, A = (0.075 + 0.035 * Math.sin(t * 1.7) + 0.02 * Math.sin(t * 4.1 + 1)) * fade, w = 2 * Math.PI * 5.2;
  return [A * Math.sin(w * t), A * w * Math.cos(w * t)]; };   // [зсув, швидкість]
export function* phRollG(starts) {   // віддає керування щокілька кроків: увесь кидок — до 0,1 с рахунку, а кадр чекати не може
  const base = DRUM_Y + 0.04, bs = starts.map(s => ({ p: [...s.p], q: [...s.q], v: [-s.p[0] * 0.25 + (Math.random() - 0.5) * 2.2, 6.4 + Math.random() * 1.4, -s.p[2] * 0.3 + (Math.random() - 0.5) * 1.6],
    w: [0, 0, 0].map(() => (Math.random() - 0.5) * 24), ground: false }));
  const fr = [], evs = []; let still = 0, ev = { floor: 0, hit: 0 };
  const per = Math.round(1 / 60 / PH.dt);
  for (let n = 0; n < 12 / PH.dt; n++) {
    if (n % 40 === 39) yield; const t = n * PH.dt, [mo, mv] = memAt(t);
    phStep(bs, base + mo, ev, mv);
    if (n % per === 0) { fr.push(bs.map(b => [...b.p, ...b.q])); ev.mem = mo; evs.push(ev); ev = { floor: 0, hit: 0 }; }
    const calm = t > SHAKE + 0.5 && bs.every(b => Math.hypot(...b.v) < 0.2 && Math.hypot(...b.w) < 0.35 && b.p[1] < base + PH.H + 0.03);
    still = calm ? still + PH.dt : 0;
    if (still > 0.4) break;
  }
  if (!bs.every(b => Math.max(...qRot(qInv(b.q), [0, 1, 0]).map(Math.abs)) > 0.97)) return null;   // лишився на ребрі — такий кидок не беремо
  return { fr, evs, bs };
}
export function phRoll(starts) { const g = phRollG(starts); for (;;) { const r = g.next(); if (r.done) return r.value; } }
// ── повороти [x, y, z, w] ──
export const qMul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qFrom = (a, b) => {   // найкоротший поворот одиничного a в одиничний b
  let r = dot(a, b) + 1, q; if (r < 1e-9) { r = 0; q = Math.abs(a[0]) > Math.abs(a[2]) ? [-a[1], a[0], 0, 0] : [0, -a[2], a[1], 0]; } else q = [...cross(a, b), r]; const l = Math.hypot(...q); return q.map(v => v / l); };
export const qYaw = t => [0, Math.sin(t / 2), 0, Math.cos(t / 2)];
export const qSlerp = (a, b, t) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (d < 0) { d = -d; s = -1; } let u = 1 - t, v = t; if (d < .9995) { const h = Math.acos(d), n = Math.sin(h); u = Math.sin(u * h) / n; v = Math.sin(t * h) / n; } const q = a.map((x, i) => x * u + b[i] * v * s), l = Math.hypot(...q); return q.map(x => x / l); };
const up = q => { const u = qRot(qInv(q), [0, 1, 0]); let ax = 0; for (let k = 1; k < 3; k++) if (Math.abs(u[k]) > Math.abs(u[ax])) ax = k; const n = [0, 0, 0]; n[ax] = Math.sign(u[ax]); return n; };   // вісь тіла, що дивиться вгору
export const flatQ = q => qMul(qFrom(qRot(q, up(q)), [0, 1, 0]), q);          // та сама поза, але рівно на грані
export const dieQuat = v => qMul(qYaw(Math.random() * 6.28), qFrom(DIE_N[v], [0, 1, 0]));
// підготовка: кубики лежать рівно з випадковим поворотом; рахуємо кидок і підбираємо розстановку цифр під результат a, b
export async function prepRoll(a, b, rest) {
  const starts = [{ p: [-0.8, DIE_UP, 0.3], q: qYaw(Math.random() * 6.28) }, { p: [0.8, DIE_UP, 0.3], q: qYaw(Math.random() * 6.28) }];
  let roll = null; for (let k = 0; k < 40 && !roll; k++) { const g = phRollG(starts); for (let t = performance.now(); ;) { const r = g.next(); if (r.done) { roll = r.value; break; } if (rest && performance.now() - t > 4) { await rest(); t = performance.now(); } } }
  if (!roll) return null;
  return { roll, starts, offs: roll.bs.map((bb, i) => qFrom(DIE_N[i ? b : a], up(bb.q))) };
}
