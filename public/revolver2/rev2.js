/* ══════════════════════════════════════════════════════════════
   rev2.js — режим «Револьвер», нова версія: правила, ритм, ніки, кнопка, звук.
   Картинку малює сцена (stage.js): вона не знає ні часу, ні правил гри.

   openRevolver({
     root,                          порожній елемент на весь екран гри
     sides: [{ side, names, tag }], один револьвер або два (Kick і YouTube); names — від 2 до 6 людей, tag — підпис платформи (HTML).
                                    Можна обіцянку: сцена оживає одразу, а люди сідають у камори, щойно їх набрали (random.org)
     guns,                          скільки револьверів показати, поки sides ще в дорозі
     random(n),                     чесне ціле 0 … n−1: один виклик на постріл, ДО анімації
     sfx(cue, гучність, висота, панорама),   за замовчуванням — нарізки з public/sfx через KPS
     alive(),                       false — гру закрили, усе зупиняється
     onOut(k, name), onDone(names, winners),   winners — [{ name, side, source, proof, out }] у порядку sides
     close, after,                  кнопка «✕» і ряд кнопок після гри (елементи сайту, необов'язково)
     covered()                      true, коли гру повністю закриває картка переможця: тоді сцена не малюється
   }) → Promise: names, коли є переможці, або null, якщо гру закрили раніше

   Хід гри — генератори: `yield 0.3` — зачекати, `yield { d, f }` — рух на d секунд. Їх крутить один цикл кадрів,
   тому темп не залежить від частоти екрана, на схованій вкладці гра стоїть, а закриття просто перестає їх крутити.
   Той самий код без екрана проганяє tools/rev2_test.mjs (simulate).
   ══════════════════════════════════════════════════════════════ */
const VER = new URL(import.meta.url).search, BASE = new URL('.', import.meta.url).href;

/* Порядок пострілу, секунди — однаковий для кожного, скільки б людей не лишилось (як у revolver3d.js). Від прокруту до прокруту завжди 3,37 с:
   SPIN — рівно TURNS повних обертів і докрут до камори цілі однією плавною кривою в один бік; COCK — за цей час від початку прокруту курок стає на взвод;
   CALM — барабан став: видно, хто під курком; FALL — курок падає; PASS — патрон іде вперед крізь камору; REST — спокій, барабан не рухається */
export const BEAT = { TURNS: 3, SPIN: 1.7, COCK: .26, CALM: .26, FALL: .09, PASS: .32, REST: 1 };
const LAST = .8;                               // від останнього пострілу до афіші: спалах і дим
const OFFSET = .62;                            // другий револьвер починає пізніше; порядок однаковий, тож постріли ніколи не збігаються
const HALF = .4, STRIKE = -.2;                 // курок під час заряджання — на пів-взводі; удар по капсулю

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, k) => a + (b - a) * k;
const inOut = k => k * k * (3 - 2 * k), out3 = k => 1 - (1 - k) ** 3, wheel = k => 1 - (1 - k) ** 3.6;   // wheel — крива прокруту: розгін одразу, далі довге рівне гальмування

/* ── час: послідовність кроків, яку просуває цикл кадрів ── */
export class Seq {
  constructor(gen) { this.gen = gen; this.cur = null; this.t = 0; this.done = false; this.value = undefined; }
  // лишок часу переходить у наступний крок — сума завжди точна, хоч 30 кадрів, хоч 240
  step(dt) {
    while (!this.done) {
      const c = this.cur;
      if (c) {
        this.t += dt;
        if (c.until) { if (!c.until() && !(this.t >= c.max)) return; dt = 0; }
        else {
          const left = c.d - this.t;
          if (c.f) c.f(left > 0 ? this.t / c.d : 1);
          if (left > 0) return;
          dt = -left;
        }
      }
      const r = this.gen.next(); this.t = 0;
      if (r.done) { this.done = true; this.value = r.value; return; }
      this.cur = typeof r.value === 'number' ? { d: r.value } : typeof r.value === 'function' ? { until: r.value } : r.value;   // { until, max } — чекати, але не довше max
    }
  }
}

/* ── один револьвер: тут уся гра однієї сторони. st — зброя на сцені, ui — ніки, snd — звук ── */
export class Gun {
  constructor(k, names, { st, ui, snd, random, onOut, shared }) {
    this.k = k; this.st = st; this.snd = snd; this.random = random; this.onOut = onOut || (() => {}); this.shared = shared;
    this.at = 0; this.ajar = 0; this.ham = 0; this.outs = []; this.pan = 0; this.side = []; this.still = false; this.people(names, ui);   // still — барабан і кран стоять: ніки можна прибити до екрана
  }
  people(names, ui) { this.names = names; this.ui = ui; this.left = names.map((name, i) => ({ name, i })); }
  // дрібні рухи, які йдуть поруч із головним (курок зводиться чи вертається)
  fork(gen) { this.side.push(new Seq(gen)); }
  step(dt) { for (const s of this.side) s.step(dt); if (this.side.length && this.side.every(s => s.done)) this.side.length = 0; }
  // барабан: одиниця — одна камора; коли барабан стоїть, під курком камора at mod 6. Кут лише росте
  spin(v) { this.at = v; this.st.spin(-v * Math.PI / 3); }
  crane(v) { this.ajar = v; this.st.crane(v); }
  hammer(v) { this.ham = v; this.st.hammer(v); }
  sound(cue, vol, rate) { this.snd(cue, vol, rate, this.pan); }

  // ── барабан відкидається; патрони по одному сідають; барабан захлопується змахом ──
  *open() {
    this.hammer(HALF); this.sound('latch', .5, 1.15);
    yield { d: .5, f: k => this.crane(out3(k) + Math.sin(k * Math.PI) * .04) };
    this.sound('stop', .45, .9); this.still = true;
  }
  *fill(gap) {
    for (let i = 0; i < this.names.length; i++) { this.fork(this.insert(i)); yield gap; }
    yield .28;
    // захлопнути: розгін, прокрут на ходу, удар. Камера рушає разом із ним — поки ніків не видно
    this.shared.shut(this.k); this.fork((function* (me) { yield .2; me.sound('swing', .55, 1.25); })(this)); this.still = false;
    yield { d: .34, f: k => { this.crane(1 - k ** 2.6); this.spin(mix(0, 6, k ** 1.6)); } };
    this.spin(6); this.sound('shut', 1, .92);
    yield { d: .16, f: k => this.crane(.035 * Math.sin(k * Math.PI) * (1 - k)) };
    this.still = true;
  }
  *insert(i) {
    this.st.round(i, true); this.st.seat(i, 0);
    yield { d: .3, f: k => this.st.seat(i, k < .55 ? .72 * inOut(k / .55) : mix(.72, 1, ((k - .55) / .45) ** 1.7)) };
    this.sound('seat', .75, 1 + (i % 3 - 1) * .05); this.ui.show(i);
  }

  // ── один постріл: хто саме — вже вирішено, далі лише показ. Прокрут починається з того місця, де барабан став минулого разу ──
  *shot(v, last) {
    const { st, ui } = this, B = BEAT, from = this.at, way = B.TURNS * 6 + ((v.i - from) % 6 + 6) % 6, ham = this.ham;
    this.still = false; ui.under(-1); this.sound('spin', .9);
    this.fork((function* (me) { yield { d: B.COCK, f: k => me.hammer(mix(ham, 1, out3(k))) }; })(this));
    yield { d: B.SPIN, f: k => this.spin(from + way * wheel(k)) };
    this.spin(from + way); this.still = true; this.sound('stop', .8); ui.under(v.i);
    yield { d: B.CALM, f: k => st.trigger(.7 * inOut(clamp(k * 2 - 1, 0, 1))) };
    yield { d: B.FALL, f: k => { this.hammer(mix(1, STRIKE, k * k)); st.trigger(mix(.7, 1, k)); } };
    st.fire(v.i); this.sound('shot', 1); this.sound('tail', .45, .85); this.outs.push(v); ui.out(v.i); this.onOut(this.k, v.name);
    this.fork((function* (me) { yield { d: .14, f: k => { me.hammer(mix(STRIKE, 0, k)); st.trigger(1 - k); } }; })(this));
    yield B.PASS; ui.gone(v.i);
    yield last ? LAST - B.PASS : B.REST;                                            // останній постріл: спалах, дим — і одразу переможець
  }

  // ── гра: стріляємо, доки не лишиться один ──
  *play() {
    const left = this.left;
    while (left.length > 1) {
      const n = left.length, at = this.random(n);                                  // хто вибуває — один чесний виклик на постріл, ДО анімації
      if (!Number.isInteger(at) || at < 0 || at >= n) throw new Error('random(' + n + ') повернув ' + at);
      const v = left[at];
      yield* this.shot(v, n === 2);
      left.splice(at, 1);
    }
    return left[0];
  }
}

/* та сама гра без екрана й звуку — для перевірки чесності (tools/rev2_test.mjs) */
const NIL = new Proxy(function () {}, { get: (t, p) => (p === Symbol.iterator || p === 'then' ? undefined : NIL), apply: () => NIL });
export function simulate(names, random) {
  const g = new Gun(0, names, { st: NIL, ui: NIL, snd: () => {}, random, shared: { shut() {} } }), s = new Seq(g.play());
  while (!s.done) s.step(1e9);
  return { winner: s.value.name, seat: s.value.i, outs: g.outs.map(v => v.i), done: s.done };
}

/* ══ Ніки: чистий показ, два розміри, акуратне скорочення ══ */
const FONT = "'Oswald','Bahnschrift SemiCondensed','Arial Narrow',system-ui,sans-serif";
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const letters = s => (SEG ? Array.from(SEG.segment(s), x => x.segment) : Array.from(s));
/* для показу: без керівних і невидимих знаків та «веж» із діакритики. У запис і зворотні виклики йде оригінал */
export function tidy(name) {
  const s = String(name == null ? '' : name).normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffc]/g, ' ')
    .replace(/(\p{M}{3})\p{M}+/gu, '$1').replace(/\s+/g, ' ').trim();
  return s || '—';
}
/* великий розмір; не влазить — малий; не влазить і він — ріжемо цілими знаками й ставимо «…». Повертає [текст, розмір] */
export function fitNick(s, max, big, small, measure) {
  if (measure(s, big) <= max) return [s, big];
  if (measure(s, small) <= max) return [s, small];
  const g = letters(s), cut = n => g.slice(0, n).join('').replace(/[\s_.\-–—|]+$/u, '') + '…';
  let lo = 1, hi = g.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (measure(cut(m), small) <= max) lo = m; else hi = m - 1; }
  return [cut(lo), small];
}
let ctx2d = null;
function width(weight) {
  if (!ctx2d) ctx2d = document.createElement('canvas').getContext('2d');
  return (s, px) => { ctx2d.font = weight + ' ' + px + 'px ' + FONT; return ctx2d.measureText(s).width; };
}
const w600 = (s, px) => width(600)(s, px), w500 = (s, px) => width(500)(s, px);

/* ══ Звук: нарізки з готових файлів public/sfx (місця клацань виміряно), граємо в мить кадру ══ */
const CUES = {   // файл, з якої секунди, скільки секунд (0 — до кінця), рівень. Кожен відрізок — ОДИН удар і починається за 5–10 мс до нього; рівні зведено так, щоб найгучнішим був постріл
  latch: ['rev-load', .718, .12, .6], stop: ['rev-load', .738, .08, .6], seat: ['rev-load', .073, .16, .7], shut: ['rev-load', 1.294, .25, .58],
  shot: ['rev-shot', 0, 0], tail: ['br3-tail-room', .072, .72], swing: ['dnd-whoosh', .12, .3],
};
export const SOUNDS = [...new Set(Object.values(CUES).map(c => c[0]))];
const SPUN = '/assets/sfx/rev-spin.mp3';           // прокрут — той самий файл цілком і з тією ж швидкістю, що в старому режимі: звичайний <audio> розтягує звук, не міняючи висоти
export function kpsSound() {
  const buf = {}, on = new Set(), spins = new Set(); let tape = null;
  const K = () => window.KPS;
  const play = (cue, vol = 1, rate = 1, pan = 0) => {
    if (cue === 'win') { if (typeof window.playSfx === 'function') window.playSfx('win', vol); return; }   // цей файл сайт уже має
    if (cue === 'spin') {   // на ×2 прокрут удвічі коротший — і звук теж
      if (!tape || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
      const a = tape.cloneNode(), q = { a, pan }; a.volume = pan ? vol * .7 : vol; a.playbackRate = (window.KPSpeed && KPSpeed.speed || 1) / BEAT.SPIN; spins.add(q); a.onended = () => spins.delete(q); a.play().catch(() => spins.delete(q)); return;
    }
    if (cue === 'stop') for (const q of spins) if (q.pan === pan) { spins.delete(q); q.a.pause(); }   // барабан став — тріск скінчився, навіть якщо посеред прокруту ввімкнули ×2
    const q = CUES[cue], b = q && buf[q[0]], a = b && K() && K().ctx();
    if (!a) return;
    vol *= q[3] || 1;
    try {
      const s = a.createBufferSource(), g = a.createGain(), t = a.currentTime, d = q[2] ? q[2] / rate : 0;
      s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g);
      if (d) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .002); g.gain.setValueAtTime(vol, t + d * .7); g.gain.linearRampToValueAtTime(0, t + d); }   // відрізок із середини файла — без клацання на краях
      if (pan && a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(a.destination); } else g.connect(a.destination);
      s.start(0, q[1]); if (d) s.stop(t + d + .02);
      on.add(s); s.onended = () => on.delete(s);
    } catch (e) { /* звук не має зупиняти гру */ }
  };
  // перший AudioContext браузер створює ~60 мс: робимо це, поки на екрані ще нічого не рухається (до дотику до сторінки він однаково спав би)
  let up = false; play.wake = () => { const u = navigator.userActivation; if (!up && K() && (!u || u.hasBeenActive)) { up = true; K().ctx(); } };
  play.load = () => { if (!tape) { tape = new Audio(SPUN); tape.preload = 'auto'; } return Promise.all(K() ? SOUNDS.map(n => K().load(n).then(b => { if (b) buf[n] = b; }, () => {})) : []); };
  play.stop = () => { for (const s of on) try { s.stop(); } catch (e) { /* уже стих */ } on.clear(); for (const q of spins) q.a.pause(); spins.clear(); };
  return play;
}

/* ══ Екран: смужки з ніками на денцях, кнопка ══ */
const el = (cls, tag = 'div', html = '') => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; return e; };
const DRUM = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17.5" fill="none" stroke="currentColor" stroke-width="2.6"/>' +
  [0, 1, 2, 3, 4, 5].map(k => { const a = k * Math.PI / 3 - Math.PI / 2; return '<circle cx="' + (20 + Math.cos(a) * 9.8).toFixed(1) + '" cy="' + (20 + Math.sin(a) * 9.8).toFixed(1) + '" r="3.7" fill="currentColor"/>'; }).join('') + '</svg>';

const WIDE = 4.95;                                         // найдовша смужка, у радіусах денця; у fit() ще вужча, якщо літери великі проти денця: за жодного кута барабана сусідні не торкаються
export const bend = k => { k = clamp(k, -1, 1); return k * (1.5 - .5 * k * k); };   // −1…1 → −1…1 без зламів: смужка переходить з боку на бік майже з тією ж швидкістю, що й її камора, і не перескакує над курком
/* Ніки одного револьвера. У кожної камори смужка назовні від її денця: у лівих — ліворуч, у правих — праворуч, у тієї, що під курком, — над нею.
   Місце смужки — гладка функція місця своєї камори в цьому самому кадрі, тож весь прокрут вона їде разом із нею: видно, хто наближається до курка.
   Вибулий гасне: темна закреслена смужка лишається при порожній каморі. Поки барабан стоїть, смужки стоять на екрані НАМЕРТВО (подих камери їх не
   зсуває), а під час віддачі йдуть за зброєю. Коли камера їде (барабан захлопується) — їх нема */
class Side {
  constructor(k, s, two, tags, root) {
    this.k = k; this.two = two; this.lo = 0; this.hi = 1e5; this.at = -1; this.r = 0; this.min = 20; this.tall = this.shown = false;
    this.P = [0, 1, 2, 3, 4, 5].map(() => ({ x: 0, y: 0, r: 0 }));
    this.men = s.names.slice(0, 6).map((name, i) => {
      const text = tidy(name), tag = el('r2-nick'), t = el('', 'b');
      t.dir = 'auto'; tag.appendChild(t); tags.appendChild(tag);
      return { i, name, text, tag, t, on: false, w: 0, h: 0, x: 0, y: 0, st: '', o: 0, set: false };   // st — вигляд: '', under, shot, gone, win; set — місце вже взято й барабан стоїть
    });
    if (s.tag) root.append(this.mark = el('r2-plat' + (k ? ' r2-right' : ''), 'div', s.tag));
    this.big = el('r2-win' + (two ? (k ? ' r2-winr' : ' r2-winl') : '')); this.big.appendChild(el('', 'b')).dir = 'auto';
    root.append(this.big);
  }
  show(i) { this.men[i].on = true; }
  under(i) { if (this.at >= 0) this.set(this.at, ''); this.at = i; if (i >= 0) this.set(i, 'under'); }
  set(i, st) { const m = this.men[i]; if (m.st === st) return; m.st = st; m.tag.className = 'r2-nick ' + st; }   // міняється лише колір: розмір і місце ті самі
  out(i) { this.at = -1; this.set(i, 'shot'); }
  gone(i) { this.set(i, 'gone'); }
  win(i) { for (const m of this.men) if (m.st === 'shot') this.gone(m.i); this.set(i, 'win'); this.big.firstChild.textContent = this.men[i].text; this.big.classList.add('on'); this.fitWin(); }

  // розмір тексту — від розміру денця на екрані, але не дрібніший за той, що читається на стрімі 720p (3 % висоти); міряємо справжню ширину
  fit(m) {
    const r = this.r, b = Math.min(r * 1.15, Math.max(r * .5, 13, this.min)), s = Math.max(12, b * .8);
    const [text, px] = fitNick(m.text, Math.min(r * WIDE, r * 3.95 / (s * 1.42 / r) ** .65, (this.hi - this.lo) * .8) - b * .8, b, s, w600);
    m.t.textContent = text; m.tag.style.fontSize = px.toFixed(1) + 'px'; m.w = Math.ceil(w600(text, px) + px * .8); m.h = px * 1.42;
    m.tag.style.width = m.w + 'px';
  }
  fitWin() {
    const box = this.big.clientWidth || 600, H = (this.big.parentNode.clientHeight || 900) / (this.tall ? 2 : 1), t = this.big.firstChild, pad = .7, m = this.men.find(x => x.st === 'win'); if (!m) return;
    let px = Math.min(H * .105, 110); const w = w600(m.text, 100) / 100; px = Math.min(px, box / (w + pad));   // pad — поля смужки з боків (rev2.css, .r2-win b), у частках розміру тексту
    const small = Math.max(22, H * .034), f = px < small ? fitNick(m.text, box - small * pad, small, small, w600) : [m.text, px];
    t.textContent = f[0]; this.big.style.fontSize = f[1].toFixed(1) + 'px';
  }
  layout() {
    const box = this.big.parentNode, bw = box.clientWidth, bh = box.clientHeight, tall = this.tall = this.two && bh > bw, beside = this.two && !tall;      // tall — половини одна над одною (так само вирішує stage.js, resize)
    this.min = Math.min(tall ? bh / 2 : bh, bw / (beside ? 2 : 1) * 1.2) * .03;
    this.lo = beside && this.k ? bw / 2 + 8 : 8; this.hi = beside && !this.k ? bw / 2 - 8 : bw - 8;      // не на чужій половині й не за краєм екрана
    this.shown = false;
    this.fitWin();
  }
  /* після кадру сцени, у тому самому кадрі екрана. gun — зброя сцени; still — барабан стоїть; steady — камера вже приїхала */
  place(gun, still, steady) {
    const P = this.P, rest = still && !gun.kick; let cx = 0, cy = 0, rx = 0, ry = 0, r = 0;
    if (steady) for (let i = 0; i < 6; i++) { const c = P[i]; gun.anchor(i, c); cx += c.x / 6; cy += c.y / 6; r += c.r / 6; }
    const show = steady && r >= 13;
    if (show && !this.shown) { this.r = r; for (const m of this.men) { this.fit(m); m.set = false; } }   // смужки щойно з'являються: розмір тексту — один на весь час, поки вони на екрані
    this.shown = show;
    if (show) for (const c of P) { rx += (c.x - cx) ** 2 / 3; ry += (c.y - cy) ** 2 / 3; }               // коло камор на екрані — еліпс; його півосі від кута барабана не залежать
    rx = Math.sqrt(rx) || 1; ry = Math.sqrt(ry) || 1;
    for (const m of this.men) {
      const o = show && m.on;
      if (o && !(m.set && rest)) {
        const c = P[m.i], u = bend((c.x - cx) / rx), e = (c.y - cy) / ry, v = (e + e ** 3) / 2, gap = this.r * .46;
        m.x = clamp(c.x + u * (m.w / 2 + gap) - m.w / 2, this.lo, Math.max(this.lo, this.hi - m.w)); m.y = c.y + v * (m.h / 2 + gap) - m.h / 2; m.set = rest;
        m.tag.style.transform = 'translate(' + m.x.toFixed(1) + 'px,' + m.y.toFixed(1) + 'px)';
      }
      if (o !== m.o) { m.o = o; m.tag.style.visibility = o ? 'visible' : 'hidden'; }   // смужка або є, або немає: напівпрозорих шарів над сценою не буває (rev2.css пояснює чому)
    }
  }
}

/* ══ Сцена одна на всі ігри: після закриття трохи чекає на наступну, потім звільняє відеопам'ять ══ */
const pool = { p: null, st: null, cv: null, guns: 0, timer: 0, tell: null };
const REST = 60000;
function dropStage() { clearTimeout(pool.timer); const { st, p } = pool; pool.p = pool.st = pool.cv = null; if (st) st.dispose(); else if (p) p.then(s => s.dispose(), () => {}); }
function getStage(guns, make) {
  clearTimeout(pool.timer);
  if (pool.st && pool.st.lost) dropStage();
  if (pool.p) { if (pool.guns !== guns) { pool.guns = guns; if (pool.st) pool.st.setGuns(guns); } return pool.p; }   // ще вантажиться — число револьверів сцена дізнається, щойно буде готова
  const cv = pool.cv = el('r2-cv', 'canvas'); pool.guns = guns;
  // розмір потрібен сцені ще до показу
  cv.width = 1600; cv.height = 900;
  const p = pool.p = (make ? Promise.resolve(make) : import('./stage.js' + VER).then(m => m.createStage))
    .then(create => create({ canvas: cv, guns, base: BASE, ver: VER, onProgress(k) { if (sound && sound.wake) sound.wake(); if (pool.tell) pool.tell(k); } }))   // перший файл прийшов: сцена чекає на решту — саме час розбудити звук
    .then(async st => { await st.ready; if (st.warm) await st.warm(); if (pool.p === p) { pool.st = st; if (pool.guns !== guns) st.setGuns(pool.guns); } return st; });
  p.catch(() => { if (pool.p === p) { pool.p = pool.cv = null; } });
  return p;
}
let css = null;
const style = () => css || (css = new Promise(ok => { const l = el('', 'link'); l.rel = 'stylesheet'; l.href = BASE + 'rev2.css' + VER; l.onload = l.onerror = ok; document.head.appendChild(l); }));
const fonts = () => (document.fonts && document.fonts.load ? Promise.race([Promise.all(['500 20px Oswald', '600 20px Oswald'].map(f => document.fonts.load(f, 'AЯ'))), new Promise(r => setTimeout(r, 1500))]).catch(() => {}) : Promise.resolve());

/* Репетиція підписів. Коли на сторінці вперше з'являється новий вид малюнка (біла смужка, червона, напис із тінню, емодзі), Chrome
   збирає для нього шейдер — на порожньому кеші це 20–60 мс, і вони припадали саме на постріл і на переможця. Тож поки сцена вантажиться,
   справжні смужки й кнопки проходять усі свої стани майже прозорими (rev2.css, .r2-drill) і зникають. Стендів два: як з одним
   револьвером і як із двома — значок платформи поруч із текстом перемикає весь шматок екрана на згладжений малюнок, а це інші шейдери */
let drilled = false;
async function rehearse() {
  if (drilled) return; drilled = true;
  await Promise.all([style(), fonts()]);
  const stands = [false, true].map(two => {
    const root = el('rev2 r2-drill' + (two ? ' r2-two' : '')), tags = el('r2-tags'), foot = el('r2-foot', 'div', '<div class="r2-after"><button type="button">А</button><button type="button">Б</button></div>'); root.append(tags, foot); document.body.appendChild(root);
    const ui = new Side(0, { names: ['a_1', 'б.2', 'в🎣', 'd', '🎣 е', 'f'], tag: two ? '<svg viewBox="0 0 9 9" width="18" height="18"><path fill="currentColor" d="M1 1l7 3-6 4z"/></svg><b>K</b>' : '' }, two, tags, root), W = root.clientWidth, H = root.clientHeight; ui.layout();
    return { root, ui, gun: { kick: false, anchor: (i, o) => Object.assign(o, { x: W * (.4 + Math.sin(i * 1.05) * .09), y: H * (.45 - Math.cos(i * 1.05) * .12), r: H * .058 }) } };
  });
  const act = async (f, n) => { for (const s of stands) f(s.ui); for (let k = 0; k < n; k++) { for (const { ui, gun } of stands) ui.place(gun, false, true); await new Promise(r => setTimeout(r, 16)); } };
  await act(ui => { for (let i = 0; i < 6; i++) ui.show(i); }, 6);
  await act(ui => ui.under(0), 4);
  await act(ui => { ui.out(1); ui.out(2); ui.gone(2); }, 8);
  await act(ui => ui.win(4), 8);
  for (const s of stands) s.root.remove();
}

let sound = null;
/* завантажити й прогріти заздалегідь (наведення на картку режиму); without — лише файли, без сцени */
export function preload({ guns = 1, stage = true, make } = {}) {
  sound = sound || kpsSound(); rehearse();
  const all = [style(), fonts(), sound.load()];
  if (stage) all.push(getStage(guns, make).then(() => { if (!cur) rest(); }));
  return Promise.all(all).then(() => true, () => false);
}
function rest() { clearTimeout(pool.timer); pool.timer = setTimeout(() => { if (!cur) dropStage(); }, REST); }

let cur = null;                                        // гра на екрані: завжди щонайбільше одна
export const session = () => cur;
export function closeRevolver(free) { if (cur) cur.close(); if (free) dropStage(); }

export function openRevolver(o) {
  closeRevolver();                                      // нова гра обриває попередню, навіть якщо та ще вантажиться
  const me = cur = new Game(o);
  return me.run();
}

class Game {
  constructor(o) {
    this.o = o; this.live = true; this.phase = 'load'; this.clock = 0; this.last = 0; this.raf = 0; this.nap = 0; this.seqs = []; this.guns = []; this.sides = [];
    this.ms = 0; this.frames = 0; this.ticks = 0; this.born = performance.now(); this.shown = 0;      // заміри: скрипт на кадр і скільки від старту до першого кадру
    this.people = Array.isArray(o.sides) ? o.sides : null; this.n = this.people ? this.people.length : o.guns || 1;
    this.cam = [0, 0]; this.hid = 0; this.promise = new Promise((ok, no) => { this.ok = ok; this.no = no; });
    this.tick = this.tick.bind(this); this.onHide = () => { this.last = 0; };
  }
  get alive() { return this.live && (!this.o.alive || this.o.alive()); }

  async run() {
    const { o } = this;
    if (!this.people) Promise.resolve(o.sides).then(v => { if (v && v.length) this.people = v; else this.close(); }, () => this.close());   // не набрали — грати нема кому
    const root = this.root = el('rev2' + (this.n > 1 ? ' r2-two' : '')); this.tags = el('r2-tags'); this.foot = el('r2-foot'); this.wait = el('r2-wait', 'div', '<i></i>');
    root.append(this.tags, this.foot, this.wait); if (o.close) { o.close.classList.add('r2-x'); root.appendChild(o.close); }
    root.style.cssText = 'position:absolute;inset:0;background:#060505';           // стилі ще в дорозі, а екран уже темний
    o.root.appendChild(root);
    this.snd = o.sfx || (sound = sound || kpsSound());
    if (this.snd.load) this.snd.load();
    rehearse();
    pool.tell = k => { this.wait.firstChild.style.transform = 'scaleX(' + clamp(k, 0, 1).toFixed(3) + ')'; };
    try {
      const got = getStage(this.n, o.stage), cv = pool.cv;
      if (pool.st && this.snd.wake) this.snd.wake();                                  // сцену вже прогріто — чекати нема чого
      await style(); if (!this.alive) return this.close();
      root.style.cssText = '';
      if (cv) { cv.style.visibility = 'hidden'; root.insertBefore(cv, root.firstChild); }      // на полотні ще картинка прогріву чи кінець минулої гри: показуємо його лише з першим кадром вистави (tick)
      const st = await Promise.race([got, new Promise((ok, no) => setTimeout(() => no(new Error('сцена не завантажилась')), 25000))]);
      await fonts(); if (!this.alive) return this.close();
      this.begin(st);
    } catch (e) { const mine = this.live; this.close(); if (mine) { dropStage(); throw e; } }
    return this.promise;
  }

  begin(st) {
    const { root } = this; this.st = st;
    this.arm(); this.wait.remove(); this.resize();
    this.ro = new ResizeObserver(() => { this.dirty = true; }); this.ro.observe(root);
    document.addEventListener('visibilitychange', this.onHide);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', this.refit = () => { this.dirty = true; });
    this.seqs.push(new Seq(this.story()));
    this.raf = requestAnimationFrame(this.tick);
  }
  arm() {
    const { st, o, n } = this;
    this.guns = Array.from({ length: n }, (_, k) => { const g = new Gun(k, [], { st: st.gun(k), ui: null, snd: this.snd, random: o.random, onOut: o.onOut, shared: this }); g.pan = n > 1 ? (k ? .35 : -.35) : 0; st.gun(k).reset(); return g; });
  }
  // людей набрали: ніки на місці — і можна заряджати
  seat() {
    const { people, tags, root } = this, two = people.length > 1;
    if (people.length !== this.n) { this.n = people.length; root.classList.toggle('r2-two', two); pool.guns = this.n; this.st.setGuns(this.n); this.arm(); for (const g of this.guns) { g.hammer(HALF); g.crane(1); g.still = true; } }
    people.forEach((s, k) => { const ui = new Side(k, s, two, tags, root); this.sides.push(ui); this.guns[k].people(s.names.slice(0, 6), ui); });
    this.shape(); this.sides.forEach(s => s.layout());
  }
  camera(name, d, k) { this.st.camera(name, d, k); for (let i = 0; i < 2; i++) if (k === undefined || k === i) this.cam[i] = this.clock + d + .02; }   // пам'ятаємо, коли камера доїде: до того ніків на екрані нема
  also(gen) { const q = new Seq(gen); this.seqs.push(q); return q; }
  resize() { this.dirty = false; this.st.resize(); this.shape(); this.sides.forEach(s => s.layout()); }
  // половини поруч чи одна над одною; скільки місця внизу заберуть кнопки після гри (на вузькому екрані вони йдуть у два ряди) — великий нік стоїть над ними
  shape() {
    const { root, foot } = this, a = this.o.after; root.classList.toggle('r2-tall', this.n > 1 && root.clientHeight > root.clientWidth);
    if (!a) return; const on = a.parentNode === foot; if (!on) { a.style.visibility = 'hidden'; foot.appendChild(a); }
    const h = a.offsetHeight; if (!on) { a.remove(); a.style.visibility = ''; } root.style.setProperty('--foot', h + 'px');
  }

  // ── уся вистава ──
  *story() {
    const { st, o } = this;
    // клацнув вимикач — лампа горить, револьвер на столі. Поки набирають людей, барабан уже відкинуто
    st.light('off', 0); this.camera('intro', 0);
    yield .03; this.snd('latch', .35, 1.5, 0); st.light('on', .22); this.camera('load', .95);
    yield .22;
    const open = this.guns.map((g, k) => this.also((function* () { if (k) yield .16; yield* g.open(); })()));
    yield () => this.people && open.every(q => q.done);
    this.seat();
    const guns = this.guns, two = guns.length > 1, gap = two ? .28 : .22;
    yield .08;
    guns.forEach((g, k) => { g.seq = this.also((function* () { if (k) yield gap / 2; yield* g.fill(gap); })()); });
    yield () => guns.every(g => g.seq.done);
    yield .4;
    // кнопка: одна на всі барабани
    this.phase = 'ready'; let go = false;
    const b = el('r2-go', 'button', DRUM + '<span>Крутить ' + (two ? 'барабаны' : 'барабан') + '</span>'); b.type = 'button';
    b.onclick = () => { if (go) return; go = true; b.classList.add('off'); };
    this.foot.appendChild(b);
    yield () => go;
    this.phase = 'play';
    guns.forEach((g, k) => { g.seq = this.also((function* (me) { if (k) yield OFFSET; const w = yield* g.play(); me.sides[k].under(-1); me.sides[k].win(w.i); me.snd('win', .7, 1, 0); return w; })(this)); });
    yield .3; b.remove();
    yield () => guns.every(g => g.seq.done);                                         // хто закінчив раніше — показує свого переможця й чекає на другого
    const names = guns.map(g => g.seq.value.name);
    this.phase = 'done';
    if (o.after) this.foot.appendChild(o.after);
    if (o.onDone) o.onDone(names, guns.map((g, k) => { const s = this.people[k]; return { name: names[k], side: s.side, source: s.source, proof: s.proof, out: g.outs.map(v => v.name) }; }));
    this.ok(names);
  }
  shut(k) { this.camera('main', .8, k); }                                            // барабан захлопується — камера заходить за плече стрільця; далі вона стоїть до кінця гри

  tick(a, b) {
    if (!this.live) return;
    if (!this.alive) return this.close();
    // плакат сайту закрив екран: за пів секунди (доки він проявиться) сцена під ним завмирає й нічого не рахує
    if (this.phase === 'done' && this.o.covered && this.o.covered()) { const now = performance.now(); if (!this.hid) this.hid = now; if (now - this.hid > 500) { this.last = 0; this.nap = setTimeout(() => { this.raf = requestAnimationFrame(this.tick); }, 200); return; } } else this.hid = 0;
    this.raf = requestAnimationFrame(this.tick);
    const t = b === undefined ? a : b;                                              // kpspeed.js: другим іде рівний час кадру, вже з ×2
    if (!this.last) this.last = t - 16;                                             // перший кадр або вкладку щойно відкрили знову
    const t0 = performance.now(), dt = clamp((t - this.last) / 1000, 0, .1); this.last = t; this.clock += dt;
    if (this.dirty) this.resize();
    try {
      for (let i = 0; i < this.seqs.length; i++) this.seqs[i].step(dt);
      for (let i = this.seqs.length - 1; i >= 0; i--) if (this.seqs[i].done) this.seqs.splice(i, 1);
      for (const g of this.guns) g.step(dt);
    } catch (e) { this.no(e); this.close(); return; }
    if (!this.live) return;
    let drawn = false;
    if (!this.broken) try { drawn = this.st.frame(dt); } catch (e) { this.broken = true; console.error('[rev2] сцена', e); }   // картинка впала — гра й переможець ні
    // коли нічого не рухається, сцена малює 30 разів на секунду: підписи ставимо лише разом із намальованим кадром
    if (drawn !== false || this.broken) { for (let k = 0; k < this.sides.length; k++) this.sides[k].place(this.st.gun(k), this.guns[k].still, this.clock > this.cam[k]); if (!this.frames++) { this.shown = performance.now() - this.born; if (pool.cv) pool.cv.style.visibility = ''; } }
    this.ms += performance.now() - t0; this.ticks++;
  }

  close() {
    if (!this.live) return null;
    this.live = false; cancelAnimationFrame(this.raf); clearTimeout(this.nap); this.seqs.length = 0;
    if (this.ro) this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.onHide); if (this.refit) document.fonts.removeEventListener('loadingdone', this.refit);
    if (this.snd && this.snd.stop) this.snd.stop();
    if (this.st) { try { this.guns.forEach((g, k) => this.st.gun(k).reset()); } catch (e) { /* сцена вже впала */ } }
    if (this.root) this.root.remove();
    if (cur === this) { cur = null; pool.tell = null; rest(); }
    this.ok(null); return null;
  }
}
