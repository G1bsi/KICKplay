/* default2/motion.js — рух барабана без екрана: стрічка ніків, розгін, гальмування, зупинка «на волосинку», язичок указівника.
   Одиниця — крок між табличками. x — номер таблички під стрілкою (росте: таблички їдуть ліворуч). Час дає той, хто викликає step(dt),
   тож кнопка ×2, фонова вкладка й тести без браузера працюють однаково. Хто виграв, сюди приходить готовим (decide) — рух лише показує. */

export const VIS = 5;                       // стільки табличок праворуч і ліворуч від центру може бути видно; далі — тильний бік барабана, там міняються ніки
const SLOW = { top: 6.6, up: 1.1, min: 3, brake: 12, hold: .65, settle: 1.05, w: 6.2, lift: 1.05, show: .75 };
const NORM = { top: 9.5, up: .8, min: .7, brake: 5, hold: .4, settle: .7, w: 9, lift: .8, show: .25 };
const FAST = { top: 9.5, up: .4, min: .25, brake: 1.9, hold: .24, settle: .5, w: 13, lift: .5, show: .3 };
const sat = v => v < 0 ? 0 : v > 1 ? 1 : v, ss = (a, b, v) => { v = sat((v - a) / (b - a)); return v * v * (3 - 2 * v); };

/* Язичок: штирі стоять між табличками (x = k + ½). Штир торкається язичка, веде його за собою, поки не вислизне — у ту саму мить і клацання.
   Після зриву язичок пружинить із загасанням. a — зсув кінчика в кроках. */
export const TOUCH = .049, SLIP = .17;
export class Tongue {
  constructor() { this.a = 0; this.va = 0; this.pin = null; this.on = null; }
  // барабан за dt пройшов від x0 до x1; on(швидкість) — клацання
  step(x0, x1, dt, tick) {
    const n = Math.min(64, Math.max(1, Math.ceil(Math.abs(x1 - x0) / .02), Math.ceil(dt / .003))), h = dt / n, v = dt > 0 ? (x1 - x0) / dt : 0;
    for (let i = 1; i <= n; i++) {
      const u = x0 + (x1 - x0) * i / n - .5 + TOUCH, k = Math.floor(u), s = u - k;
      if (this.pin === null) this.pin = s >= SLIP ? k : k - 1;          // pin — останній штир, що вже вислизнув
      if (h > 0) { this.va += (-5600 * this.a - 46 * this.va) * h; this.a += this.va * h; }
      if (this.pin > k) this.pin = k;                                   // барабан відкотився за цей штир
      if (this.pin < k) {
        if (k - this.pin > 1) { this.pin = k - 1; tick && tick(v); }    // штир проскочив цілком між двома кроками — клацання не губимо
        if (s >= SLIP) { this.pin = k; tick && tick(v); }
        else if (s > this.a) { this.a = s; this.va = Math.max(0, v); }  // штир веде язичок
      }
    }
  }
}

export class Drum {
  constructor(random) { this.rnd = random || Math.random; this.items = []; this.x = 0; this.pos = 0; this.v = 0; this.mode = 'still'; this.t = 0; this.lift = 0; this.win = -1; this.tongue = new Tongue(); this.job = null; this.pick = null; }
  int(n) { return Math.min(n - 1, Math.floor(this.rnd() * n)); }
  // чистий барабан: нова стрічка (інші люди, інша платформа)
  reset() { this.items = []; this.x = this.pos = 0; this.v = 0; this.mode = 'still'; this.lift = 0; this.win = -1; this.tongue = new Tongue(); this.job = null; }
  /* колода: кожен учасник проходить один раз, потім нове тасування; на стику колод той самий нік не двічі поспіль.
     Перша колода після минулого прокруту — спершу ті, кого зараз не видно */
  dealer(pool, seen) {
    let deck = [], first = seen && seen.size;
    return () => {
      if (!deck.length) {
        deck = pool.slice(); for (let i = deck.length - 1; i > 0; i--) { const j = this.int(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
        if (first) { deck = deck.filter(n => seen.has(n)).concat(deck.filter(n => !seen.has(n))); first = 0; }
        const n = deck.length - 1, prev = this.items[this.items.length - 1]; if (n > 0 && deck[n] === prev) [deck[n], deck[0]] = [deck[0], deck[n]];
      }
      return deck.pop();
    };
  }
  fill(n) { while (this.items.length < n) this.items.push(this.pick()); }
  /* новий прокрут: pool — усі, хто їде на барабані; fast / slow — темп */
  start({ pool, fast, slow }) {
    const K = this.K = fast ? FAST : slow ? SLOW : NORM, c = Math.round(this.x), old = this.items.length > 0;
    if (old) this.items.length = Math.min(this.items.length, c + VIS + 2);            // те, що видно, лишається; решта — уже з нової колоди
    this.pool = pool; this.pick = this.dealer(pool, new Set(old ? this.items.slice(Math.max(0, c - VIS)) : []));
    if (!old) { this.x = this.pos = VIS + 1; this.tongue = new Tongue(); }
    this.fill(Math.ceil(this.x) + 2 * VIS + 8);
    this.name = null; this.t = 0; this.back = this.lift; this.mode = this.lift > 0 ? 'dock' : 'free'; this.job = null;
  }
  decide(name) { this.name = name; }
  stop() { this.mode = 'still'; this.v = 0; this.name = null; this.job = null; }
  // гальмування: переможець стає туди, куди барабан і так докотився б, але не ближче, ніж за видимим краєм
  brake() {
    const K = this.K, v = Math.max(3, this.v), lo = Math.ceil(this.x) + VIS + 2, T = this.items, name = this.name, pool = this.pool, few = pool.length < 5; let W = Math.max(Math.round(this.x + v * K.brake / 3), lo);
    this.fill(W + VIS + 12);
    if (few) for (let k = 0; k < 10; k++) { if (T[W + k] === name) { W += k; break; } if (W - k >= lo && T[W - k] === name) { W -= k; break; } }      // людей двоє-четверо: чергування не ламаємо, стаємо на найближчій його табличці
    for (let j = Math.ceil(this.x) + VIS + 1; j < T.length; j++) if (T[j] === name) { T[j] = T[W]; break; }        // міняємось місцями з ще не показаною табличкою, щоб ніхто не зник
    T[W] = name; this.win = W;
    if (!few) for (const j of [W - 2, W - 1, W + 1, W + 2]) if (T[j] === name || T[j] === T[j - 1] || T[j] === T[j + 1]) { let o; do o = pool[this.int(pool.length)]; while (o === name || o === T[j - 1] || o === T[j + 1]); T[j] = o; }
    // або щойно переповз на переможця (штир ще тримає язичок), або ледь не проскочив його; стрілка завжди на самій табличці, не в щілині
    this.edge = this.rnd() < .5 ? -(.38 + this.rnd() * .05) : .33 + this.rnd() * .09;
    this.from = this.x; this.to = W + this.edge; this.T = Math.max(K === SLOW ? 2.5 : .9, (this.to - this.x) * 3 / v); this.mode = 'brake'; this.t = 0;
  }
  go(mode) { this.mode = mode; this.t = 0; }
  /* один крок часу; ev(подія, число): 'go' — рушив, 'tick' — клацання, 'stop', 'lock' — став рівно, 'lift' — табличка знялась, 'won' — показано */
  step(dt, ev) {
    const K = this.K, x0 = this.x, p0 = this.pos; if (dt <= 0) return;
    this.t += dt; const t = this.t;
    if (this.mode === 'dock') { this.lift = this.back * (1 - ss(0, K === FAST ? .28 : .5, t)); if (this.lift <= 0) { this.win = -1; this.go('free'); } }
    else if (this.mode === 'free') {
      if (t === dt || !this.gone) { this.gone = true; ev && ev('go', K === FAST ? 1 : 0); }
      const k = sat(t / K.up), v = K.top * (1 - (1 - k) * (1 - k)); this.x += (this.v + v) / 2 * dt; this.v = v;
      if (this.name != null && t >= K.min) this.brake(); else this.fill(Math.ceil(this.x) + 2 * VIS + 8);
    } else if (this.mode === 'brake') {
      const k = sat(t / this.T); this.x = this.from + (this.to - this.from) * (1 - (1 - k) ** 3); if (k >= 1) { this.go('hold'); ev && ev('stop'); }
    } else if (this.mode === 'hold') { if (t >= K.hold) this.go('settle'); }
    else if (this.mode === 'settle') {             // важкий барабан падає в защіпку: ледь-ледь переступає центр і стає
      const z = .74, w = K.w, wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t)); this.x = this.win + this.edge * e;
      if (!this.locked && e < .06) { this.locked = true; ev && ev('lock'); }
      if (t >= K.settle) { this.x = this.win; this.locked = false; this.go('lift'); ev && ev('lift'); }
    } else if (this.mode === 'lift') { this.lift = sat(t / K.lift); if (t >= K.lift + K.show) { this.lift = 1; this.gone = false; this.go('won'); ev && ev('won'); } }
    if (this.mode !== 'free') this.v = (this.x - x0) / dt;
    /* біля самої зупинки барабан «відчуває» штирі: на язичку трохи в'язне, зірвавшись — наздоганяє */
    const u = this.x - .5 + TOUCH, s = u - Math.floor(u), slow = this.mode === 'brake' ? ss(1.7, .35, this.v) : this.mode === 'hold' ? 1 : 0; this.mu = (this.mu || 0) + ((slow - (this.mu || 0)) * Math.min(1, dt * 9)); if (this.mode === 'settle' || this.mode === 'lift') this.mu *= Math.exp(-dt * 12);
    this.pos = Math.max(this.mode === 'settle' ? -1e9 : p0, this.x - (s < SLIP * 1.6 ? .03 * this.mu * Math.sin(Math.PI * s / (SLIP * 1.6)) ** 2 : 0));
    if (this.mode === 'won' || this.mode === 'still' || this.mode === 'lift') this.pos = this.x;
    this.tongue.step(p0, this.pos, dt, v => ev && ev('tick', Math.abs(v)));
  }
}

// ── ніки: прибрати невидиме й керівне, поділити довгий на два рядки, підібрати розмір ──
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ru', { granularity: 'grapheme' }) : null;
export const letters = s => SEG ? Array.from(SEG.segment(s), x => x.segment) : Array.from(s);
export const tidy = s => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0]/g, ' ').replace(/(\p{M}{3})\p{M}+/gu, '$1').replace(/\s+/g, ' ').trim() || '—';
/* fit(нік, ширина, висота, w(текст, розмір)) → { lines, px }: один рядок, а якщо від цього літери стають дрібні й є де поділити — два (посеред слова — лише зовсім довгі); далі — обрізка цілими знаками */
export function fit(name, W, H, w) {
  const s = tidy(name), one = Math.min(H * .66, W / Math.max(1e-3, w(s, 1))), two = H * .47, L = letters(s);
  if (one >= H * .4 || L.length < 9) return { lines: [cut(s, W, Math.max(one, H * .2), w)], px: Math.max(one, H * .2) };
  let best = null; const mid = w(s, 1) / 2; let acc = '';                                        // ділимо якнайближче до середини; пробіл, «_» та зміна регістру — кращі місця
  for (let i = 1; i < L.length; i++) { acc += L[i - 1]; const a = L[i - 1], b = L[i], a1 = w(acc, 1), join = /[\u0600-\u08ff\u0900-\u0dff]/.test(a + b) && a !== ' ' && b !== ' ', good = a === ' ' || /[_.\-|]/.test(a) ? 0 : /\p{Ll}/u.test(a) && /\p{Lu}/u.test(b) || /\p{L}/u.test(a) && /\p{N}/u.test(b) ? .04 : .2, cost = Math.abs(a1 - mid) / mid + good + (join ? 9 : 0); if (!best || cost < best.cost) best = { cost, i, good: good < .1 }; }
  const A = L.slice(0, best.i).join('').trim(), B = L.slice(best.i).join('').trim(), px = Math.min(two, W / Math.max(w(A, 1), w(B, 1)));
  if (best.cost > 5 || px <= one * 1.12 || !best.good && one > H * .27) return { lines: [cut(s, W, Math.max(one, H * .2), w)], px: Math.max(one, H * .2) };
  return { lines: [cut(A, W, px, w), cut(B, W, px, w)], px };
}
function cut(s, W, px, w) { if (w(s, px) <= W * 1.002) return s; const L = letters(s); while (L.length > 1 && w(L.join('') + '…', px) > W) L.pop(); return L.join('') + '…'; }
