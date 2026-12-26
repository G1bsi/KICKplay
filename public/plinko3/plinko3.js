/* ══════════════════════════════════════════════════════════════
   plinko3.js — режим «Плинко», неоновий вигляд: хід гри, камера, панель ставки, підсумок, звук.
   Картинку малює stage.js, правила й фізику рахує phys.js (ті самі числа, що в public/plinko.js).

   openPlinko({
     root,                         порожній елемент на весь екран гри
     sides: [{ side, pool, pick, icon }],   одне поле або два (Kick і YouTube): pool — ніки для перебору, pick() → обіцянка ніка (random.org), icon — знак платформи на балці: 'kick' | 'twitch' | 'youtube'
     tint: [side → [r,g,b]],       барва кульки й найбільшого ікса (лінійна)
     random(),                     чесне число 0 … 1 (crypto): ікси, розкладка, точка скидання, зерно
     store: { get(k), set(k, v) }, запам'ятати ставку й межі іксів
     alive(),                      false — гру закрили
     onDone(res),                  [{ name, prize, side, x, sum }] у порядку sides
     close, after,                 кнопка «✕» і кнопки після гри (елементи сайту)
     avatar(name),                 адреса аватарки
     covered()                     true, коли гру закрила картка переможця: сцена не малюється
   })
   Хід гри — генератори: `yield .3` — зачекати, `yield { d, f }` — рух на d секунд, `yield () => умова`. Їх крутить один цикл кадрів:
   на схованій вкладці гра стоїть, закрили — просто перестали крутити. ×2 (kpspeed.js) прискорює сам годинник.
   ══════════════════════════════════════════════════════════════ */
const VER = new URL(import.meta.url).search;      // ?v= — той самий для всіх частин, інакше браузер качає їх двічі
const [{ createStage, FRAME, NAME, BALL, TRAIL }, { drop, makeBoard, placeOrder, revealOrder, rangeX, betOf, fmt, slotX, slotOf, PEGS, SLOTS, STEP, START, AIM }] = await Promise.all([import('./stage.js' + VER), import('./phys.js' + VER)]);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, k) => a + (b - a) * k, soft = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const inOut = k => k * k * (3 - 2 * k), out3 = k => 1 - (1 - k) ** 3, TAU = Math.PI * 2;

class Seq {
  constructor(g) { this.g = g; this.c = null; this.t = 0; this.done = false; }
  step(dt) {
    while (!this.done) {
      const c = this.c;
      if (c) {
        this.t += dt;
        if (typeof c === 'function') { if (!c()) return; dt = 0; }
        else { const left = c.d - this.t; if (c.f) c.f(left > 0 ? this.t / c.d : 1); if (left > 0) return; dt = -left; }     // лишок часу переходить у наступний крок
      }
      const r = this.g.next(); this.t = 0; if (r.done) { this.done = true; this.value = r.value; return; }
      this.c = typeof r.value === 'number' ? { d: r.value } : r.value;
    }
  }
}
// плавний хід до мети без ривків (критично загашена пружина); T — приблизний час у дорозі
function glide(s, k, to, T, dt) { const w = 2 / Math.max(.01, T), x = w * dt, e = 1 / (1 + x + .48 * x * x + .235 * x * x * x), d = s[k] - to, v = s['v' + k] || 0, q = (v + w * d) * dt; s['v' + k] = (v - w * q) * e; s[k] = to + (d + q) * e; }

const el = (cls, tag, html) => { const e = document.createElement(tag || 'div'); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const SVG = (d, extra) => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + (extra || '') + '</svg>';
const MIX = SVG('<path d="M3 7h3.5c2 0 3.2 1 4.3 2.6l2.4 4.8C14.3 16 15.5 17 17.5 17H21M17.5 7H21M3 17h3.5c1.2 0 2.1-.4 2.9-1.1M18 4l3 3-3 3M18 14l3 3-3 3"/>');
const PANEL = '<label class="p3-bet"><span>Ставка</span><input inputmode="numeric" maxlength="9"></label><div class="p3-range"><label><span>Икс от</span><input inputmode="numeric" maxlength="6"></label><label><span>до</span><input inputmode="numeric" maxlength="6"></label></div><label class="p3-sw"><span>DOUBLE</span><input type="checkbox" role="switch"></label><p></p><button type="button" class="p3-mix">' + MIX + '<span>Новые иксы</span></button>';
const SIGN = { kick: '<path fill="#5cf51e" d="M1.5 0h6v4.4h2V2.2h2.2V0h6.8v6.6h-2.2v2.2h-2.2v2.4h2.2v2.2h2.2V20h-6.8v-2.2H9.5v-2.2h-2V20h-6z"/>', youtube: '<rect x="-3" y="1.5" width="26" height="17" rx="4.6" fill="#ff3b30"/><path fill="#fff" d="M7.4 5.9v8.2l7-4.1z"/>', twitch: '<path fill="#a97bff" fill-rule="evenodd" d="M3.6 0 1 3.4V17h4.6v3h2.6l3-3h3.7L19 12.9V0zM16.9 11.9l-2.8 2.8h-4l-2.4 2.4v-2.4H4.2V2h12.7zM14.4 5v5.2h-2V5zM10 5v5.2H8V5z"/>' };
const WHO = icon => '<svg viewBox="-3 0 26 20" aria-hidden="true">' + (SIGN[icon] || '') + '</svg><span dir="auto"></span>';
const letter = s => ((String(s).match(/[\p{L}\p{N}]/u) || ['?'])[0]).toUpperCase();

// ── звук: готові файли сайту ──
const last = {};
function sound(n, vol, rate, pan) { const t = performance.now(); if (n !== 'pl-peg' && t - (last[n] || -1e9) < 60) return; last[n] = t; if (window.KPS && vol > .01) window.KPS.play(n, vol, rate, pan); }

const pure = c => { const m = Math.max(...c) || 1; return c.map(v => v / m); };      // найчистіша й найяскравіша та сама барва: вона світиться
const css = c => 'rgb(' + c.map(v => Math.round(255 * Math.min(1, v * .93 + .012) ** .4545)).join(',') + ')';
// сусіди кожного кілочка — хвиля від удару біжить по них
const REACH = 3.1, KIN = PEGS.map(p => PEGS.map((q, j) => [j, Math.hypot(p.x - q.x, p.y - q.y)]).filter(e => e[1] < REACH));

// ══ одне поле ══
class Lane {
  constructor(G, k, src) {
    this.G = G; this.k = k; this.src = src; this.b = G.st.reset(k); this.b.hue = pure((G.o.tint && G.o.tint(src.side)) || [.05, .42, .02]);
    this.values = null; this.order = null; this.name = ''; this.doubles = 0; this.shake = new Map(); this.waves = []; this.focus = 'head'; this.pan = G.n > 1 ? (k ? .4 : -.4) : 0; this.T = .9; this.time = 0; this.swing = null;
    this.el = el('p3-lane p3-lane' + k); this.el.style.setProperty('--acc', css(this.b.hue)); if (!k) G.root.style.setProperty('--acc', css(this.b.hue)); this.res = el('p3-res'); this.av = el('p3-av', 'div', '<span></span><img alt="">'); this.who = el('p3-who', 'div', WHO(src.icon)); this.el.append(this.av, this.who, this.res); G.root.append(this.el);
    this.write('', true);
  }
  snd(n, v, r, x) { sound(n, v, r, clamp(this.pan + (x || 0) / 8.5 * (this.G.n > 1 ? .25 : .5), -1, 1)); }
  write(nick, dim, avatar) { this.said = [nick, dim, avatar]; this.spot = this.G.st.name(this.k, nick, { dim, avatar, icon: this.src.icon, hue: css(this.b.hue) }); this.av.classList.toggle('on', !!avatar); }
  // ── хто кидає: ніки біжать, поки random.org обирає ──
  *pick() {
    const pool = this.src.pool, G = this.G; let got = null, err = null, held = 0, i = 0; this.src.pick().then(v => { got = v; }, e => { err = e || new Error('ролл'); });
    while (got === null || held < .9) { if (err) throw err; this.write(pool[Math.floor(Math.random() * pool.length)], true); this.snd('rl-tick', .2, 1.25); if (got !== null) held += .07; yield .07; i++; }
    this.name = got; this.who.lastChild.textContent = got; this.write(got, false, true); this.snd('pl-pick', .7);
    const [s, im] = [this.av.firstChild, this.av.lastChild]; s.textContent = letter(got); im.className = ''; im.onload = () => { if (im.naturalWidth) im.className = 'ok'; }; const url = G.o.avatar && G.o.avatar(got); if (url) im.src = url;
    let h = 2166136261; for (const c of got.toLowerCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } this.av.style.setProperty('--h', (h >>> 0) % 360);
    G.fork(this.load()); yield 2.6;                  // нік стоїть великим, щоб його встигли прочитати, і лише потім ідуть ікси
  }
  // кулька розгорається під рейкою у губках скидача
  *load() {
    const b = this.b.ball; b.on = true; b.x = this.b.cart.x; b.z = .5; b.q = [.25, .1, .12, .95]; this.held = true;
    yield { d: .34, f: k => { b.y = mix(24.6, START, k * k); b.k = Math.min(1, k * 2.4); } }; b.k = 1; this.snd('pl-peg', .35, .62, b.x);
    yield { d: .22, f: k => { b.y = START + .10 * Math.sin(k * Math.PI) * (1 - k); } }; b.y = START;
  }
  // ── ікси: таблички відвертаються, пишемо нові, відкриваємо по одній від найменшого ──
  *board() {
    const G = this.G, [lo, hi] = G.span; this.values = null; G.info();
    const T = this.b.tags, redo = !!this.order; for (const t of T) t.lit = 0; if (T.some(t => t.turn < 3)) { this.snd('pl-pop', .5, .7); for (let i = 0; i < SLOTS; i++) { const t = T[i], from = t.turn; G.fork((function* () { yield i * .018; yield { d: .26, f: k => { t.turn = mix(from, Math.PI, inOut(k)); } }; })()); } yield .62; }
    const v = makeBoard(lo, hi, G.o.random, G.dbl), order = placeOrder(v, G.o.random); this.order = order; this.hidden = v;
    for (let i = 0; i < v.length; i++) { this.face(order[i], v[i], v); if (i % 4 === 3) yield .017; } yield redo ? .12 : .43;      // написи — по чотири на кадр: усі разом гальмували б його до 50 мс
    const seq = revealOrder(v);
    for (let n = 0; n < seq.length; n++) {
      const slot = order[seq[n]], end = n === seq.length - 1, slow = n >= seq.length - 2; G.fork(this.turn(slot, 0, end ? .5 : .3, end ? 1.6 : .7));
      if (end) this.snd('pl-big', .85, 1, slotX(slot)); else this.snd('pl-pop', .5, .8 + n * .045, slotX(slot));
      yield end ? .9 : slow ? .75 : .21 + n * .014;
    }
    this.values = v; G.info();
  }
  redo() { this.write(...this.said); const v = this.values || this.hidden; if (v) v.forEach((it, i) => this.face(this.order[i], it, v)); }
  face(slot, it, all) {      // барва — від холодної (найменший ікс) до гарячої (найбільший зі звичайних)
    const m = all.filter(v => !v.dbl).map(v => v.m).sort((a, b) => a - b), lo = m[0], hi = m[m.length - 2]; if (!it.dbl) this.b.tags[slot].heat = hi > lo ? clamp(Math.log(it.m / lo) / Math.log(hi / lo), 0, 1) : 0;
    this.G.st.label(this.k, slot, it.dbl ? 'DOUBLE' : 'x' + it.m); this.b.tags[slot].kind = it.dbl ? 1 : it.m === Math.max(...all.filter(v => !v.dbl).map(v => v.m)) && it.edge === 4 ? 2 : 0; }
  *turn(slot, to, d, lit) { const t = this.b.tags[slot], from = t.turn; yield { d, f: k => { t.turn = mix(from, to, k < 1 ? out3(k) + Math.sin(k * Math.PI) * .10 * (1 - k) : 1); t.lit = Math.max(0, lit * Math.sin(Math.min(1, k * 1.3) * Math.PI)); } }; t.lit = 0; }
  // ── кидок ──
  *fall() {
    const G = this.G, B = this.b, b = B.ball, rnd = G.o.random;
    for (;;) {
      const tx = (rnd() * 2 - 1) * AIM, seed = Math.floor(rnd() * 1e9), run = drop(tx, seed, true); this.run = run;            // куди впаде — вирішено тут, чесним випадком і фізикою; далі лише показ
      this.focus = 'fall'; this.low = 99; this.up = null; this.snd('pl-drop', .7); const from = B.cart.x; this.swing = null; yield { d: .9, f: k => { B.cart.x = mix(from, tx, inOut(k)); } };
      this.held = false; G.fork((function* () { yield { d: .12, f: k => { B.cart.jaw = .5 * out3(k); } }; yield .5; yield { d: .3, f: k => { B.cart.jaw = .5 * (1 - inOut(k)); } }; })());
      this.snd('pl-peg', .25, .7, tx);
      this.time = 0; this.hit = 0; this.spin = 0; const end = run.t; yield { d: end, f: k => this.follow(k * end) };
      if (!this.up) this.up = G.fork(this.raise(run.slot, true)); const vi = this.order.indexOf(run.slot), it = this.values[vi]; this.win = run.slot; this.focus = 'slot'; this.T = .55;
      if (!it.dbl) {
        const bet = G.bet(), sum = bet * it.m; this.snd('pl-win', .75, 1, slotX(run.slot)); G.fork(this.shine(run.slot));
        this.say('<i></i><b>' + fmt(sum) + '</b><span>' + fmt(bet) + ' × x' + it.m + (this.doubles ? ' · DOUBLE ×' + 2 ** this.doubles : '') + '</span>', this.name); yield 1.6;
        return { name: this.name, prize: fmt(sum) + ' · x' + it.m, side: this.src.side, x: it.m, sum };
      }
      yield* this.double();
    }
  }
  // показ шляху: місце шарика в мить t, оберт, удари, що сталися з минулого кадру
  follow(t) {
    const { run, b: B } = this, b = B.ball, p = run.path, s = Math.min(run.n, t / STEP), i = Math.min(run.n - 1, Math.floor(s)), q = s - i, x = mix(p[i * 2], p[i * 2 + 2], q), y = mix(p[i * 2 + 1], p[i * 2 + 3], q), dt = Math.max(1e-4, t - this.time), dx = x - b.x, dy = y - b.y;
    this.time = t; for (; this.hit < run.hits.length && run.hits[this.hit].t <= t; this.hit++) this.strike(run.hits[this.hit]);
    // котиться по дошці (вісь у її площині) й підкручується об кілочки (вісь z)
    this.spin *= Math.exp(-dt * 1.2); turnBy(b.q, -dy / BALL, dx / BALL, this.spin * dt); b.x = x; b.y = y;
    // слід — той самий шлях трохи раніше; де кулька стоїть, сліду немає
    const T = B.trail; let ax = x, ay = y; for (let k = 0; k < TRAIL; k++) { const j = Math.max(0, Math.round((t - (k + 1) * .0135) / STEP)), px = p[j * 2], py = p[j * 2 + 1], o = k * 3; T[o] = px; T[o + 1] = py; T[o + 2] = Math.min(1, Math.hypot(px - ax, py - ay) / .045); ax = px; ay = py; }
  }
  strike(h) {
    const v = h.v, now = this.G.clock; this.spin += clamp(h.vt / BALL - this.spin, -14, 14) * .45;
    if (h.kind === 'peg' || h.kind === 'bump') {
      const old = this.shake.get(h.i); if (old && now - old.t < .07) return;
      this.shake.set(h.i, { t: now, x: -h.nx, y: -h.ny, a: h.kind === 'peg' ? Math.min(.17, .02 + v * .032) : 0, v }); this.waves.push({ t: now, i: h.i, a: clamp(v / 4.5, .16, 1) }); const p = PEGS[h.i];
      if (h.kind === 'peg') this.snd('pl-peg', clamp(.06 + .5 * (v / 5) ** 1.25, .05, .6), .92 + (h.i * 37 % 11) * .022 + v * .012, p.x); else this.snd('pl-peg', clamp(.3 * v / 5, .04, .3), .55, p.x);
    } else { if (h.kind === 'floor' && !this.up) this.up = this.G.fork(this.raise(this.run.slot, true)); if (v > .5) this.snd('pl-peg', clamp((h.kind === 'floor' ? .5 : .3) * v / 4, .03, .5), h.kind === 'floor' ? .5 : .72, this.b.ball.x); }
  }
  // виграшна табличка виходить уперед просто під лунку, решта гасне: видно, який ікс узяв шарик
  *raise(slot, up) { const T = this.b.tags, t = T[slot], S = this.b.slots; yield { d: up ? .42 : .3, f: k => { const q = up ? out3(k) + Math.sin(k * Math.PI) * .12 * (1 - k) : 1 - inOut(k); t.size = 1 + .24 * q; t.dz = .22 * q; t.dy = .12 * q; t.lit = .18 * q; S[slot] = Math.max(0, q); for (let i = 0; i < SLOTS; i++) if (i !== slot) T[i].lit = -.70 * clamp(q, 0, 1); } }; }
  *shine(slot) { this.waves.push({ t: this.G.clock, all: true, x: slotX(slot), y: 3, a: .5 });      // від лунки вгору по кілочках біжить одна м'яка хвиля
    yield () => this.up.done; const t = this.b.tags[slot], S = this.b.slots; for (;;) yield { d: 1.6, f: k => { const q = .5 + .5 * Math.cos(k * TAU); t.lit = .05 + .13 * q; S[slot] = .6 + .4 * q; } }; }
  // DOUBLE: усі ікси ×2, той самий шарик падає ще раз
  *double() {
    const G = this.G, B = this.b, b = B.ball, v = this.values; this.doubles++; this.snd('pl-double', .8, 1, b.x);
    this.say('<b>DOUBLE</b><span>Все иксы ×2, шарик падает ещё раз</span>', '', true); yield () => this.up.done; yield 1; yield* this.raise(this.win, false);
    this.focus = 'low'; this.T = .8; for (const x of v) if (!x.dbl) x.m *= 2;
    const y0 = b.y; G.fork((function* () { yield { d: .32, f: k => { b.y = y0 - .3 * k * k; b.k = 1 - k * k; } }; b.on = false; })());      // кулька гасне в лунці й розгорається знову вгорі
    for (let i = 0; i < SLOTS; i++) { const vi = this.order.indexOf(i), it = v[vi], me = this; if (it.dbl) continue; G.fork((function* () { yield .25 + i * .045; const q = B.tags[i]; yield { d: .16, f: k => { q.turn = k * Math.PI; } }; me.face(i, it, v); me.snd('pl-pop', .4, .9 + i * .03, slotX(i)); yield { d: .22, f: k => { q.turn = Math.PI + out3(k) * Math.PI; q.lit = .5 * Math.sin(k * Math.PI); } }; q.turn = 0; q.lit = 0; })()); }
    yield 1.4; this.values = v; G.info(); this.say(''); this.win = -1;
    this.focus = 'fall'; b.y = 24.6; yield .35; yield* this.load(); yield .1;
  }
  say(html, who, dbl) { if (html) this.res.classList.toggle('p3-dbl', !!dbl); this.res.innerHTML = html; if (who) this.res.firstChild.textContent = who; if (who) this.res.firstChild.dir = 'auto'; this.res.classList.toggle('on', !!html); if (html) this.G.fitRes(this); }

  frame(dt) {
    const B = this.b, now = this.G.clock, T = this.b.pins;
    if (this.swing) { this.swing.a += dt * 1.25; B.cart.x = Math.sin(this.swing.a) * 6.5 * soft(0, 1.2, this.swing.t += dt); }     // чекає — гойдається по рейці
    if (this.held) B.ball.x = B.cart.x;
    for (const [i, s] of this.shake) { const t = now - s.t, o = i * 3; if (t > .8) { T[o] = T[o + 1] = 0; this.shake.delete(i); continue; } const e = Math.exp(-t * 6.5) * s.a * Math.cos(t * 62 - .5); T[o] = s.x * e; T[o + 1] = s.y * e; }
    // спалахи: сам кілочок — одразу, сусіди — слабше й пізніше; гаснуть плавно
    for (let i = 2; i < T.length; i += 3) T[i] = 0;
    if (this.waves.length) { this.waves = this.waves.filter(w => now - w.t < (w.all ? 3 : 1.4)); for (const w of this.waves) { const age = now - w.t; if (w.all) { for (let j = 0; j < PEGS.length; j++) flash(T, j, age - Math.hypot(PEGS[j].x - w.x, PEGS[j].y - w.y) / 15, w.a, 3.4); } else for (const [j, d] of KIN[w.i]) flash(T, j, age - d / 11, w.a * (d ? .42 * Math.exp(-(d - 1.3) * .75) : 1), 4.6); } }
    this.camera(dt);
  }
  /* камера: який шматок дошки показати. full — усю; head — балка з ніком; low — таблички; slot — лунка.
     fall — низ приколотий, ікси видно весь політ: поки шарик високо — УСІ лунки, в останніх рядах кадр звужується до тих, куди він ще може впасти (від решти його вже відділяє відстань, заміряна на 6000 кидків) */
  camera(dt, now) {
    const c = this.b.cam, v = this.b.view, s = this.safe, full = Math.min(s.w / (FRAME.r - FRAME.l + .5), s.h / (FRAME.t - FRAME.b + .3)), wide = s.w / (FRAME.r - FRAME.l + .5), b = this.b.ball, stack = this.G.stack;
    let z = full, x = 0, y = (FRAME.t + FRAME.b) / 2, T = this.T; const near = stack ? wide : Math.min(wide, full * 1.7), lowY = q => FRAME.b - .15 + s.h / q / 2, topY = q => FRAME.t + .15 - s.h / q / 2, f = stack && this.focus === 'full' ? 'low' : this.focus;
    if (f === 'head') { z = Math.max(full, near); y = topY(z); } else if (f === 'low') { z = Math.max(full, near); if (z < full * 1.2) z = full; y = lowY(z); }      // коли наближення майже нічого не дає (два поля), показуємо все поле: нік лишається на екрані
    else if (f === 'fall' && !this.held) {
      const q = this.low = Math.min(this.low, b.y), R = mix(17, 1 + .95 * Math.max(0, q - 3.2), soft(6.6, 5, q)), a = Math.max(-9.1, b.x - R - .8), e = Math.min(9.1, b.x + R + .8), k = stack ? soft(20, 12, q) : soft(14, 5, q);
      z = mix(full, Math.max(full, Math.min(stack ? wide * 1.4 : Math.max(full * 1.75, Math.min(wide * 1.25, full * 1.9)), s.w / (e - a), s.h / (q + 6.6))), k); y = lowY(z) + (1 - k) * ((FRAME.t + FRAME.b) / 2 - lowY(full)); x = mix((a + e) / 2, clamp(b.x * .55, e - s.w / z / 2, a + s.w / z / 2), s.w / z > e - a ? 1 : 0) * k; T = .5;
    } else if (f === 'slot') { z = stack ? wide * 1.25 : Math.max(full * 2.05, Math.min(wide * 1.3, full * 2.3)); y = lowY(z) - .22; x = b.x * .72; }
    const lim = Math.max(0, (FRAME.r + (this.G.n > 1 ? .25 : 1.2)) - s.w / z / 2); x = clamp(x, -lim, lim);
    const h = Math.log(v.h / 2 / z), tx = x - (s.x + s.w / 2 - v.w / 2) / z, ty = y + (s.y + s.h / 2 - v.h / 2) / z; const lo = ty - Math.exp(h);        // пливе не середина, а нижній край: так таблички не зникають з екрана, поки камера від'їжджає
    if (now || c.lh === undefined) { c.lh = h; c.x = tx; c.lo = lo; c.vlh = c.vx = c.vlo = 0; } else { glide(c, 'lh', h, T, dt); glide(c, 'x', tx, T, dt); glide(c, 'lo', lo, T, dt); }
    c.h = Math.exp(c.lh); c.y = c.lo + c.h; const t = this.G.clock; c.ex = Math.sin(t * .31) * c.h * .16 * (this.k ? -1 : 1); c.ey = c.h * (.10 + .07 * Math.sin(t * .23));      // голова глядача ледь гуляє: відблиски живі
  }
  place() {
    if (this.G.stack) { const on = !!this.name && this.b.cam.y + this.b.cam.h < NAME.y0 + .3; if (on !== this.seen) this.who.classList.toggle('on', this.seen = on); } else if (this.seen) this.who.classList.toggle('on', this.seen = false);
    const a = this.av; if (!this.spot || !a.classList.contains('on')) return; const p = this.G.st.at(this.k, this.spot.x, this.spot.y, NAME.z), v = this.b.view, d = this.spot.d * p.s; a.style.transform = 'translate(' + (p.x - v.x).toFixed(2) + 'px,' + (p.y - v.y).toFixed(2) + 'px) scale(' + (d / 64).toFixed(4) + ') translate(-32px,-32px)';
  }
}
function flash(T, j, t, a, fade) { if (t > 0) { const o = j * 3 + 2; T[o] = Math.min(1.15, T[o] + a * (1 - Math.exp(-t * 45)) * Math.exp(-t * fade)); } }
function turnBy(q, x, y, z) {   // додати малий оберт (вектор кута) до орієнтації шарика
  const a = Math.hypot(x, y, z); if (a < 1e-6) return; const s = Math.sin(a / 2) / a, bx = x * s, by = y * s, bz = z * s, bw = Math.cos(a / 2), [ax, ay, az, aw] = q;
  q[0] = bw * ax + bx * aw + by * az - bz * ay; q[1] = bw * ay - bx * az + by * aw + bz * ax; q[2] = bw * az + bx * ay - by * ax + bz * aw; q[3] = bw * aw - bx * ax - by * ay - bz * az; const l = Math.hypot(...q); for (let i = 0; i < 4; i++) q[i] /= l;
}

// ══ гра ══
class Game {
  constructor(o) {
    this.o = o; this.n = o.sides.length; this.clock = 0; this.seqs = []; this.live = true; this.phase = 'load'; this.born = performance.now(); this.log = [];
    const r = this.root = el('p3' + (this.n > 1 ? ' p3-duo' : '')); o.root.append(r); this.wait = el('p3-wait'); r.append(this.wait); this.stack = false; this.free = false; this.pad = this.padTo = 0;
    this.tick = this.tick.bind(this); if (o.close) { o.close.classList.add('p3-x'); r.append(o.close); }
  }
  start(st) {
    this.st = st; st.n = this.n; st.canvas.className = 'p3-cv'; st.canvas.style.visibility = 'hidden'; this.root.prepend(st.canvas); this.wait.remove();      // на полотні ще кінець минулої гри — показуємо з першим кадром
    this.lanes = this.o.sides.map((s, k) => new Lane(this, k, s)); this.panel(); this.layout(true); this.ro = new ResizeObserver(() => { this.dirty = true; }); this.ro.observe(this.root);
    this.fork(this.story()); this.raf = requestAnimationFrame(this.tick);
  }
  async heal() {
    if (this.sick) return; this.sick = true; const was = this.st; stageP = null;
    try { const st = await preload(); if (!this.live) return; was.canvas.remove(); this.st = st; st.n = this.n; st.canvas.className = 'p3-cv'; this.root.prepend(st.canvas); this.lanes.forEach((l, k) => { st.board[k] = l.b; l.redo(); }); this.layout(true); } catch (e) { console.warn('[plinko3] сцену не відновлено', e); }
    this.sick = false;
  }
  fork(g) { const q = new Seq(g); q.open = this.phase === 'open'; this.seqs.push(q); return q; }
  // ── панель ставки ──
  panel() {
    const s = this.o.store, num = (v, d) => (v > 0 ? v : d), X = s.get('x') || [2, 50], side = this.side = el('p3-side');
    const p = this.pan = el('p3-panel', 'div', PANEL);
    const [bet, lo, hi] = this.inp = p.querySelectorAll('input'); bet.value = num(s.get('bet'), 100); lo.value = num(X[0], 2); hi.value = num(X[1], 50); this.max = p.querySelector('p');
    const sw = p.querySelector('.p3-sw input'); this.dbl = sw.checked = s.get('dbl') !== false; sw.onchange = () => { this.dbl = sw.checked; s.set('dbl', this.dbl); this.redraw(); };
    this.go = el('p3-go', 'button', '<span>Бросить ' + (this.n > 1 ? 'шарики' : 'шарик') + '</span>'); this.go.type = 'button'; this.go.hidden = true;
    side.append(p, this.go); this.root.append(side);
    bet.oninput = () => this.info(); bet.onchange = () => { this.bet(); bet.value = betOf(bet.value); this.info(); };
    this.range(); let wait = 0;      // помінялись межі — нові ікси самі, ще під час набору: коротка пауза, щоб «100» не перекидало поле на «1» і «10»; почате відкриття обривається (redraw)
    const apply = end => { clearTimeout(wait); if (!this.live || !end && !(lo.value.trim() && hi.value.trim())) return; const [a, b] = this.span, q = end ? this.range() : (this.span = rangeX(lo.value, hi.value)); if (q[0] === a && q[1] === b) return; this.o.store.set('x', q); this.redraw(); };
    lo.oninput = hi.oninput = () => { clearTimeout(wait); wait = setTimeout(apply, 250); }; lo.onchange = hi.onchange = () => apply(true); this.mix = p.querySelector('.p3-mix'); this.mix.disabled = true; this.mix.onclick = () => this.ask('mix'); this.go.onclick = () => this.ask('drop');
    for (const i of this.inp) i.onkeydown = e => { if (e.key === 'Enter') i.blur(); };
  }
  ask(w) { if (this.phase === 'ready') this.want = w; }
  redraw() {      // ікси ще відкриваються — обриваємо на півслові й одразу починаємо з новими
    if (this.phase === 'open') { this.again = true; for (const q of this.seqs) if (q.open) q.done = true; } else this.ask('mix');
  }
  bet() { const v = betOf(this.inp[0].value); this.o.store.set('bet', v); return v; }
  range() { const [lo, hi] = rangeX(this.inp[1].value, this.inp[2].value); this.inp[1].value = lo; this.inp[2].value = hi; this.o.store.set('x', [lo, hi]); return (this.span = [lo, hi]); }
  info() { const v = this.lanes.map(l => l.values); if (v.some(x => !x)) { this.max.innerHTML = 'Максимум <b>…</b>'; return; } const top = Math.max(...v.flat().filter(x => !x.dbl).map(x => x.m)); this.max.innerHTML = 'Максимум <b>' + fmt(betOf(this.inp[0].value) * top) + '</b>'; }
  // ── уся вистава ──
  *story() {
    const L = this.lanes, all = f => { const q = L.map((l, k) => this.fork(f(l, k))); return () => q.every(s => s.done); }, foc = (f, T) => L.forEach(l => { l.focus = f; l.T = T; });
    for (const l of L) l.b.lamp = .0; this.fork((function* () { yield { d: .5, f: k => { for (const l of L) l.b.lamp = out3(k); } }; })()); this.phase = 'pick';
    yield all(l => l.pick());
    foc('low', .5); yield .7;
    for (;;) {
      this.phase = 'open'; this.go.hidden = true; this.mix.disabled = true; foc('low', .6); this.again = false; yield all(l => l.board()); if (this.again) continue;
      foc('full', .42); for (const l of L) if (!l.swing) l.swing = { a: 0, t: 0 }; this.want = ''; this.phase = 'ready'; this.go.hidden = false; this.mix.disabled = false; yield () => !!this.want;
      if (this.want === 'drop') break;
    }
    this.phase = 'fall'; this.bet(); this.go.hidden = true; for (const i of this.inp) { i.blur(); i.disabled = true; } this.side.classList.add('off'); this.free = this.dirty = true;
    const runs = L.map((l, k) => this.fork(l.fall())); yield () => runs.every(s => s.done);                                      // чий шарик упав раніше — чекає на другий
    this.phase = 'done'; this.done = runs.map(s => s.value); if (this.o.after) { this.pan.remove(); this.go.remove(); this.side.append(this.o.after); this.side.classList.add('end'); }
    this.o.onDone(this.done); yield .8; this.side.classList.remove('off'); this.free = false; this.dirty = true; foc('full', .7);      // кнопки — разом із від'їздом камери: на близькому плані вони лежали б на дошках
  }
  // ── розкладка екрана: де поля, де панель ──
  layout(now) {
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight, two = this.n > 1, low = w / h < (two ? 1.25 : 1), FW = FRAME.r - FRAME.l + .5, FH = FRAME.t - FRAME.b + .3; this.w = w; this.h = h;
    if (this.dirty || now) {      // розміри панелі питаємо лише тут: поки смуга їде, розкладка рахується щокадру
      this.dirty = false; this.root.classList.toggle('p3-low', low); this.root.classList.toggle('p3-free', this.free); const sh = this.side.offsetHeight + 14, H = (h - 60 - sh) / 2;
      this.stack = two && low && Math.min(w / FW, H / 13) > 1.35 * Math.min(w / 2 / FW, (h - sh) / FH); this.root.classList.toggle('p3-stack', this.stack);      // телефон: поруч табличка була б 8 px завширшки — ставимо поля одне над одним
      this.padTo = low && !this.free ? sh : 0; this.sw = low ? 0 : this.side.offsetWidth; if (now || low !== this.was) this.pad = this.padTo; this.was = low; this.st.resize(w, h, window.devicePixelRatio);
    }
    const st = this.stack, g = two ? Math.max(10, 2 * Math.round(Math.min(w, h) * .011)) : 0, sh = this.pad, sw = this.free ? 0 : this.sw, W = two && !st ? (w - g) / 2 : w, H = h - sh, gap = Math.max(14, w * .015), scale = H / FH, bw = (FRAME.r - FRAME.l) * scale,
      top = low && (st || (W - Math.min(bw, W)) / 2 < 104) ? 60 : 0, VH = st ? (H - top - g) / 2 : low ? H - top : h;            // у вузькому вікні ×2 і хрестик лягали б на нік — даємо їм власну смугу згори
    this.lanes.forEach((l, k) => {
      const v = l.b.view; v.x = st ? 0 : k * (W + g); v.y = top + (st ? k * (VH + g) : 0); v.w = W; v.h = VH;
      const s = l.safe = { x: 0, y: 0, w: W, h: VH }; if (!low) { if (two) { if (sw) { s.w = W + g / 2 - sw / 2 - gap; if (k) s.x = W - s.w; } } else if (!sw) { /* панелі нема — увесь екран */ } else if ((w - bw) / 2 < sw + gap * 2) { s.w = w - sw - gap * 2; } else { s.x = sw + gap * 2; s.w = w - s.x * 2; } }
      Object.assign(l.el.style, { left: v.x + 'px', top: v.y + 'px', width: W + 'px', height: v.h + 'px' }); l.camera(0, now); if (l.res.classList.contains('on')) this.fitRes(l);
    });
    this.st.post = !two ? null : st ? { x: 0, y: top + VH, w, h: g } : { x: W, y: top, w: g, h: VH };      // стійка між полями
  }
  // підсумок стоїть над серединою поля, а не вікна: коли збоку панель, поле зсунуте
  fitRes(l) { const s = l.safe; l.res.style.left = s.x + s.w / 2 + 'px'; const W = Math.min(s.w * .95, l.b.view.w * .92) - 2 * parseFloat(getComputedStyle(l.res).paddingLeft); for (const e of l.res.children) { e.style.fontSize = ''; const m = e.scrollWidth; if (m > W) e.style.fontSize = parseFloat(getComputedStyle(e).fontSize) * W / m + 'px'; } }
  tick(a, b) {
    if (!this.live) return; if (!this.o.alive()) return this.close();
    // картка переможця закрила екран — сцена під нею завмирає
    if (this.phase === 'done' && this.o.covered && this.o.covered()) { const n = performance.now(); if (!this.hid) this.hid = n; if (n - this.hid > 700) { this.last = 0; this.nap = setTimeout(() => { this.raf = requestAnimationFrame(this.tick); }, 200); return; } } else this.hid = 0;
    this.raf = requestAnimationFrame(this.tick); const t = b === undefined ? a : b, t0 = performance.now(); if (!this.last) this.last = t - 16;
    const dt = clamp((t - this.last) / 1000, 0, .1); this.last = t; this.clock += dt; if (this.dirty) this.layout(); else if (this.pad !== this.padTo) { glide(this, 'pad', this.padTo, .32, dt); if (Math.abs(this.pad - this.padTo) < .6) { this.pad = this.padTo; this.vpad = 0; } this.layout(); }
    try { for (let i = 0; i < this.seqs.length; i++) this.seqs[i].step(dt); this.seqs = this.seqs.filter(s => !s.done); for (const l of this.lanes) l.frame(dt); } catch (e) { this.close(); (this.o.onError || console.error)(e); return; }
    if (!this.live) return; if (this.st.lost()) this.heal(); try { this.st.frame(); } catch (e) { if (!this.broken) console.error('[plinko3] сцена', e); this.broken = true; } for (const l of this.lanes) l.place();
    if (!this.shown) { this.shown = performance.now() - this.born; this.st.canvas.style.visibility = ''; } this.ms = performance.now() - t0; if (this.stat) this.stat(this.ms);
  }
  close() { if (!this.live) return; this.live = false; cancelAnimationFrame(this.raf); clearTimeout(this.nap); this.seqs = []; if (this.ro) this.ro.disconnect(); if (this.st) this.st.canvas.remove(); this.root.remove(); if (cur === this) cur = null; idle(); }
}

// ══ одна сцена на всі ігри: готуємо, коли навели на картку режиму ══
let cur = null, stageP = null, off = 0, drilled = false, tuned = false;
/* репетиція: Chrome збирає малюнок кожного нового виду (риска, літера, шар із обертом) на першому показі — до 60 мс, і саме посеред гри.
   Тож поки сцена вантажиться, усі підписи й кнопки один раз малюються майже прозорими поверх сторінки: око цього не бачить, кліки проходять крізь них */
function drill() {
  if (drilled) return; drilled = true; const ico = '<svg class="kp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12C20 16.42 16.42 20 12 20C7.58 20 4 16.42 4 12C4 7.58 7.58 4 12 4C14.2 4 16.2 4.9 17.66 6.34"/><path d="M20 4v5h-5"/></svg>';
  const box = q => '<div class="p3-side ' + q + '"><div class="p3-panel">' + PANEL + '</div><button class="p3-go"><span>Бросить шарик</span></button><div class="p3-after"><button>' + ico + 'Ещё раз</button><button>' + ico + 'Рерол</button><button>Закрыть</button></div></div>';
  const d = el('p3 p3-drill', 'div', '<div class="p3-lane" style="inset:0"><div class="p3-av on" style="transform:translate(40px,9px) scale(.7)"><span>А</span></div><div class="p3-who on">' + WHO('kick') + '</div><div class="p3-res on"><i>нік</i><b>1 200</b><span>100 × x12</span></div></div>' + box('end') + '<button class="p3-x"></button>'); d.setAttribute('aria-hidden', 'true'); d.inert = true;
  document.body.append(d); let n = 0; const f = () => { if (++n < 6) return requestAnimationFrame(f); d.remove(); }; requestAnimationFrame(f);
}
export function preload() {
  if (!tuned) { tuned = true; setTimeout(() => { try { if (window.KPS && KPS.ctx) KPS.ctx(); } catch (e) { /* без звуку */ } }, 0); }      // перше відкриття звуку спиняє сторінку на 0,2 с: хай це станеться до гри, а не на її першому кадрі
  clearTimeout(off); drill(); if (!stageP) stageP = createStage().catch(e => { stageP = null; throw e; }); if (!cur) idle(); return stageP; }
function idle() { clearTimeout(off); off = setTimeout(() => { if (cur || !stageP) return; const p = stageP; stageP = null; p.then(s => s.free()).catch(() => {}); }, 240000); }      // 4 хвилини без гри — віддаємо відеопам'ять
export async function openPlinko(o) {
  if (cur) cur.close(); const g = cur = new Game(o); let st = await preload(); if (st.lost()) { stageP = null; st = await preload(); }
  if (!g.live || !o.alive()) { g.close(); return null; } clearTimeout(off); g.start(st); return g;
}
export function closePlinko() { if (cur) cur.close(); }
export const session = () => cur;
