/* cashhunt2/game.js — хід гри Cash Hunt: ніки на стіні → переворот → ряди їдуть і стають → приціл і постріл → мішень вилітає з ніком.
   Хто на якому місці, вирішує сервер (game.cells) ДО показу; тут лише показ. Стіна ніків на початку — у порядку списку учасників, а не клітинок:
   поки ряди не проїхали, місця сервера на екрані не видно ніде. Увесь час — від кадрів (requestAnimationFrame), тож кнопка ×2 (kpspeed.js) прискорює все разом. */
import { Stage, tidy, D, ZP } from './scene.js';
import { soon } from './gl.js';
const V = (/[?&]v=[^&]*/.exec(import.meta.url) || [''])[0].replace('&', '?'), DIR = import.meta.url.replace(/[^/]*$/, '');
export const TOYS = { penguin: { inner: [.05, .055, .09], cols: [[.02, .02, .025], [.75, .75, .78], [.8, .33, .05]] }, hero: { inner: [.42, .10, .05], cols: [[.65, .09, .03], [.6, .3, .2], [.02, .35, .05]] }, egg: { inner: [.75, .42, .02], cols: [[.7, .42, .22], [.15, .06, .03], [.12, .28, .6]] }, dog: { inner: [.22, .07, .025], cols: [[.05, .02, .01], [.5, .17, .05], [.4, .02, .03]] } };
const SOUNDS = ['ch-flip', 'ch-reel', 'ch-stop', 'ch-aim', 'ch-fire', 'ch-hit', 'ch-cascade'], KIND = Object.keys(TOYS);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, rnd = (a, b) => a + Math.random() * (b - a);
const E = { out: t => 1 - Math.pow(1 - t, 3), io: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, back: t => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2), lin: t => t };

// ── сцена одна на всі ігри: готуємо при наведенні на картку режиму, після закриття ще хвилину тримаємо для наступної гри ──
let ST = null, stP = null, idle = 0, bag = [], S = null;
function stage() {
  clearTimeout(idle); if (stP && ST && !ST.dead) return stP;
  const c = document.createElement('canvas'); c.className = 'c2-canvas'; let s; try { s = new Stage(c, DIR, V); } catch (e) { return Promise.reject(e); }
  ST = s; stP = s.load().then(() => s); stP.catch(() => {}); s.onlost = () => { if (ST === s) { ST = stP = null; } if (S && S.st === s) S.lost(); }; return stP;
}
export function preload(size) {
  if (S) return; const p = stage(); for (const n of SOUNDS) if (window.KPS) KPS.load(n); if (window.KPS && navigator.userActivation && navigator.userActivation.hasBeenActive) setTimeout(() => KPS.ctx(), 30); if (document.fonts) document.fonts.load('600 40px Oswald', 'Aя').catch(() => {});
  nextToy(true); p.then(async s => { s.toyLoad(bag[0], TOYS[bag[0]]).catch(() => {}); if (!S && size && !s.n) { s.size(size[0], size[1], devicePixelRatio); s.people(size[2] || 60); s.lamps = 0; await soon(); s.draw(); } }).catch(() => {});   // перший кадр наперед: драйвер дозбирує своє тут, а не в грі
  clearTimeout(idle); idle = setTimeout(rest, 120000);
}
function rest() { if (!S && ST) { ST.dispose(); ST = stP = null; } }
function nextToy(peek, not) { if (!bag.length) { bag = KIND.slice(); for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; } if (bag[0] === not) bag.push(bag.shift()); } return peek ? bag[0] : bag.shift(); }
const snd = (n, v, r, p) => { if (window.KPS) KPS.play(n, v, r, p); };

/* o: { root, buttons() → HTML кнопок після гри, close — кнопка «Закрыть», phase(p), pick(i) → нік клітинки, win(name), covered(), confirm — клік лише вибирає мішень, стріляє кнопка }
   повертає { wall(names, need) — показати ніки, deal(cells) — сервер розклав клітинки, close() } */
export function openHunt(o) { if (S) S.close(); S = new Session(o); return S; }
export const session = () => S;

class Session {
  constructor(o) {
    this.o = o; this.phase = 'load'; this.waits = []; this.jobs = []; this.run = 0; this.ptr = null; this.picks = []; this.need = 1; this.last = 0; this.slow = 0;
    const r = this.root = o.root; r.classList.add('c2'); r.innerHTML = '<div class="c2-view"></div><svg class="c2-sight" viewBox="-50 -50 100 100" aria-hidden="true"><g class="u"><circle r="26"/><path d="M0-42V-15M0 42V15M-42 0H-15M42 0H15"/></g><g><circle r="26"/><path d="M0-42V-15M0 42V15M-42 0H-15M42 0H15"/></g><circle class="d" r="3.4"/></svg><div class="c2-mark"></div><div class="c2-ctl"></div>';
    this.view = r.querySelector('.c2-view'); this.sight = r.querySelector('.c2-sight'); this.mark = r.querySelector('.c2-mark'); this.ctl = r.querySelector('.c2-ctl'); if (o.close) { o.close.classList.add('c2-x'); r.appendChild(o.close); }
    this.on = []; const on = (t, e, f, p) => { t.addEventListener(e, f, p); this.on.push([t, e, f, p]); };
    on(this.view, 'pointermove', e => this.move(e), { passive: true }); on(this.view, 'pointerleave', () => { this.ptr = null; this.look(); }); on(this.view, 'pointerdown', e => this.down(e)); on(window, 'resize', () => { this.dirty = true; });
    if (window.KPS) { KPS.ctx(); SOUNDS.forEach(KPS.load); }      // звук прокидається до 50 мс — хай на темному екрані, а не посеред гри
    this.ready = stage().then(async s => { if (this.shut) return; this.st = s; r.classList.remove('c2-load'); this.fresh(); await soon(); if (this.shut) return; this.view.appendChild(s.canvas); this.fit(true); this.tick = this.tick.bind(this); this.raf = requestAnimationFrame(this.tick); this.light(1, .5); this.gone = false; this.callToy(1.0); });
    this.ready.catch(e => { if (!this.shut && o.fail) o.fail(e); });
  }
  fresh() { const s = this.st; Object.assign(s.cam, { x: 0, y: 5, f: 1, sx: 0, sy: 0 }); s.lamps = 0; s.dim = 1; s.others = null; s.win = null; s.n = 0; s.rows = []; s.spr = []; s.debris = []; s.toy = null; s.hot = s.sel = -1; s.gun.up = 0; s.flash.k = 0; s.shake = 0; }
  lost() { if (this.shut) return; const f = this.o.fail; if (f) f(new Error('відеокарта скинула сцену')); }
  close() {
    if (this.shut) return; this.shut = true; this.run++; cancelAnimationFrame(this.raf); this.waits = []; this.jobs = []; if (this.reel) this.reel.stop(); for (const [t, e, f, p] of this.on) t.removeEventListener(e, f, p);
    if (this.st) { this.st.canvas.remove(); } this.root.innerHTML = ''; this.root.classList.remove('c2', 'c2-aim'); if (S === this) S = null; clearTimeout(idle); idle = setTimeout(rest, 60000);
  }
  // ── час ──
  tick(a, b) {
    if (this.shut) return; this.raf = requestAnimationFrame(this.tick); const t = b === undefined ? a : b, dt = clamp((t - (this.last || t)) / 1000, 0, .1); this.last = t; if (this.dirty) { this.dirty = false; this.fit(); }
    for (let i = this.jobs.length - 1; i >= 0; i--) { const j = this.jobs[i]; j.t += dt; if (j.t < 0) continue; const k = Math.min(1, j.t / j.d); j.f(j.e(k), k); if (k >= 1) { const q = this.jobs.indexOf(j); if (q >= 0) this.jobs.splice(q, 1); j.ok(); } }
    for (let i = this.waits.length - 1; i >= 0; i--) { const w = this.waits[i]; if (w.f ? w.f() : (w.t -= dt) <= 0) { this.waits.splice(i, 1); w.ok(); } }
    this.dts = dt; const s = this.st, P = this.ptr; { const sx = P ? (P.x / s.W - .5) * .5 : 0, sy = P ? (.5 - P.y / s.H) * .22 : 0, k = 1 - Math.exp(-dt * 3); s.cam.sx += (sx - s.cam.sx) * k; s.cam.sy += (sy - s.cam.sy) * k; }
    s.step(dt); this.look(); if (this.o.covered && this.o.covered() && ++this.slow % 3) return; s.draw();
  }
  wait(t, keep) { return new Promise(ok => this.waits.push({ t, ok, keep })); }   // keep — не залежить від роздачі (талісман, світло): нова роздача такого не обриває
  until(f) { return new Promise(ok => this.waits.push({ f, ok })); }
  go(d, f, e = E.out, delay = 0, keep = false) { return new Promise(ok => this.jobs.push({ t: -delay, d, f, e, ok, keep })); }
  light(v, d) { const s = this.st, a = s.lamps; this.jobs = this.jobs.filter(j => j !== this.lampJob); const p = this.go(d, k => { s.lamps = v > a ? mix(a, v, k) * (k < .35 && Math.sin(k * 60) > .3 ? .55 : 1) : mix(a, v, k); }, E.lin, 0, true); this.lampJob = this.jobs[this.jobs.length - 1]; return p; }
  fit(first) { const r = this.root.getBoundingClientRect(), s = this.st, w = r.width || innerWidth, h = r.height || innerHeight; if (!first && w === s.W && h === s.H) return; const r0 = s.g && s.g.w / s.g.h; s.size(w, h, devicePixelRatio);
    if (s.win && s.n) { const g = s.g, q = this.to = this.card(); if (Math.abs(g.w / g.h / r0 - 1) > .01) s.big(s.win.name); if (this.landed) { s.win.y = q.y; s.win.s = q.s; } } if (this.repath) this.repath(); }
  card() { const s = this.st, g = s.g, z = 8.6, k = (D - z) / D, q = Math.min(s.V * k * mix(.50, .84, s.tall) / g.w, 10 * k * .42 / g.h); return { z, s: q, y: 5.15 + (g.gap + g.h / 2) * q }; }      // де й завбільшки яка зупиняється мішень переможця
  setPhase(p) { this.phase = p; this.root.classList.toggle('c2-aim', p === 'selecting'); if (this.o.phase) this.o.phase(p); this.look(); }

  // ── показати ніки. again — ті самі люди (рерол): коротше ──
  async wall(names, need) {
    this.cells = null; await this.ready; if (this.shut) return; const my = ++this.run, live = () => my === this.run && !this.shut, s = this.st, key = names.length + '|' + names.join('\n'), again = this.key === key && s.n === names.length; this.key = key; this.need = need || 1; this.picks = []; this.ctl.innerHTML = ''; this.setPhase('intro');
    this.firing = this.passing = this.toyShot = false; this.lock = this.repath = null; this.jobs = this.jobs.filter(j => j.keep); this.waits = this.waits.filter(w => w.keep); if (this.reel) { this.reel.stop(); this.reel = null; }
    this.go(.35, k => { s.gun.up = Math.min(s.gun.up, 1 - k); });
    if (again) {   // мішень переможця — назад на рейку, світло на місце
      if (s.win) { const w = s.win, a = { ...w }, c = s.at(w.i, {}); this.go(.5, k => { w.x = mix(a.x, c.x, k); w.y = mix(a.y, c.y, k); w.z = mix(a.z, c.z, k); w.s = mix(a.s, 1, k); w.key = mix(a.key, 1, k); }, E.io); }
      this.go(.45, k => { s.dim = mix(s.dim, 1, k); if (s.others != null) s.others = mix(s.others, 1, k); }); await this.wait(.5); if (!live()) return;
      if (s.win) { const j = s.win.i * 10; s.m[j] = s.m[j + 2] = Math.PI; s.win = null; s.gone = -1; } s.others = null; s.dim = 1;
      for (let i = 0; i < s.n; i++) { s.d[i * 16 + 11] = i; s.d[i * 16 + 14] = 0; } this.wave(i => { s.m[i * 10 + 2] = Math.PI; }, .045, .03); snd('ch-flip', .45, 1.05); await this.wait(.8 + 1.0); if (!live()) return;
    } else {
      if (s.n) { this.dark = true; await this.light(0, .22); if (!live()) return; s.win = null; s.others = null; s.dim = 1; }
      if (document.fonts) await Promise.race([document.fonts.load('600 40px Oswald', 'Aя').catch(() => {}), new Promise(r => setTimeout(r, 600))]); if (!live()) return;
      await soon(); if (!live()) return; s.gone = -1; s.near = 1; s.people(names.length); await soon(); if (!live()) return; if (s.lamps < .1) s.draw();      // раз намалювати мішені фігурами в темряві: інакше драйвер готував би це посеред першого перевороту
      s.near = 1; for (let i = 0; i < s.n; i++) { const j = i * 10; s.m[j] = s.m[j + 2] = Math.PI; s.m[j + 3] = rnd(-.05, .05); s.m[j + 6] = rnd(-.3, .3); }
      await s.names(names, live); if (!live()) return; if (this.dark) { this.dark = false; this.light(1, .45); }
      await this.wait(s.n > 200 ? 1.5 : 2.15); if (!live()) return;      // проїзду камерою вздовж ніків немає — так вирішив власник
    }
    // переворот хвилею: ніки ховаються, видно фігури
    this.wave(i => { s.m[i * 10 + 2] = 0; s.m[i * 10 + 4] += rnd(-1, 1); }, .055, .032); for (let r = 0; r < s.rows.length; r += Math.max(1, Math.round(s.rows.length / 7))) this.go(.01, () => {}, E.lin, r * .055 + .03).then(() => snd('ch-flip', .42, 1 + r * .02));
    await this.wait(.75 + Math.min(.8, s.rows.length * .055 + s.g.cols * .032)); if (!live()) return;
    // ряди їдуть; поки сервер не розклав клітинки — їдуть далі
    const R = s.rows.length, one = Math.min(.11, .9 / R); s.rows.forEach((r, k) => s.roll(k, { v: 12.5 + (k % 3), T: 2.15 + k * one, wait: k * .025, hold: !this.cells })); this.reel = window.KPS && KPS.loop ? KPS.loop('ch-reel', .5) : null;
    await this.until(() => this.cells || !live()); if (!live()) return; s.release(); let going = R;
    await this.until(() => { const n = s.rows.filter(r => r.run).length; if (n < going) { snd('ch-stop', .5, 1.1 - .25 * (1 - n / R) + rnd(-.03, .03)); going = n; } return !n || !live(); }); if (!live()) return;
    if (this.reel) { const q = this.reel; this.reel = null; q.set(0, .06); this.wait(.35).then(() => q.stop()); }
    for (let i = 0; i < s.n; i++) s.d[i * 16 + 11] = i; await this.wait(.38); if (!live()) return;
    this.go(.45, k => { s.gun.up = Math.max(s.gun.up, k); }, E.back); this.setPhase('selecting');
  }
  deal(cells) { this.cells = cells.slice(); if (this.st && this.st.n && this.st.n !== cells.length) return false; return true; }
  wave(f, dr, dc) { const s = this.st, w = s.rows; w.forEach((r, k) => { for (let c = 0; c < r.n; c++) { const i = r.from + c, k1 = Math.min(1, 14 / w.length); this.go(.001, () => {}, E.lin, k * dr * k1 + c * dc * Math.min(1, 16 / s.g.cols)).then(() => f(i)); } }); }

  // ── миша ──
  move(e) { const r = this.view.getBoundingClientRect(); this.ptr = { x: e.clientX - r.left, y: e.clientY - r.top, touch: e.pointerType === 'touch' }; if (this.st) this.sight.style.transform = 'translate3d(' + this.ptr.x + 'px,' + this.ptr.y + 'px,0)'; }
  toyAt(p) { const s = this.st, t = s.toy; if (!t || t.busy || !t.place || t.pop < .9) return false; const q = t.place, a = s.spotOf(q.x, q.y, q.z), b = s.spotOf(q.x, q.y + q.h, q.z), hw = q.h * .36 * a.k; return p.x > a.x - hw && p.x < a.x + hw && p.y > b.y && p.y < a.y; }
  look() {
    const s = this.st, p = this.ptr; if (!s) return; let hot = -1, on = false;
    if (p && !this.firing) {
      const toy = this.phase !== 'revealing' && this.phase !== 'load' && this.toyAt(p), sel = this.phase === 'selecting'; on = !p.touch && (sel || toy); if (sel && !toy) { const h = s.under(p.x, p.y); if (h && !this.picks.some(q => q.i === h.i)) hot = h.i; }
      if ((sel || toy) && !this.lock) { const q = s.ray(p.x, p.y, toy ? 2.3 : .6); s.aim.x = q.x; s.aim.y = q.y; s.aim.z = q.z; }
    }
    this.marked();
    s.hot = hot; const cls = (on ? 'on' : '') + (hot >= 0 ? ' hot' : ''); if (this.cls !== cls) { this.cls = cls; this.sight.setAttribute('class', 'c2-sight ' + cls); this.root.classList.toggle('c2-hide', on); }
  }
  // рамка вибраної мішені: стоїть на мішені, хоч куди веде миша; рушниця весь час дивиться туди ж
  marked() {
    const s = this.st, l = this.lock, m = this.mark, i = l ? l.i : -1; if (s.sel !== i) { s.sel = i; m.classList.toggle('on', i >= 0); if (i >= 0 && m.animate) m.animate([{ scale: '1.35', opacity: 0 }, { scale: '1', opacity: 1 }], { duration: 170, easing: 'ease-out' }); } if (i < 0) return;
    const c = s.center(i), g = s.g, q = s.spotOf(c.x, c.y, c.z + .12), t = Math.max(3, Math.round(g.h * q.k * .035)), w = Math.round(g.w * q.k + t * 3), h = Math.round(g.h * q.k + t * 3), z = w + 'x' + h; if (this.markZ !== z) { this.markZ = z; m.style.setProperty('--b', t + 'px'); m.style.width = w + 'px'; m.style.height = h + 'px'; m.style.margin = -h / 2 + 'px 0 0 ' + -w / 2 + 'px'; }
    m.style.transform = 'translate3d(' + q.x.toFixed(1) + 'px,' + q.y.toFixed(1) + 'px,0)'; if (!this.firing) { s.aim.x = c.x; s.aim.y = c.y; s.aim.z = c.z; }
  }
  choose(h) {   // null — зняти вибір
    this.lock = h && { i: h.i, u: 0, v: 0 }; if (!h) { this.ctl.innerHTML = ''; return this.look(); }
    snd('ch-aim', .5); if (!this.ctl.querySelector('.c2-fire')) { const b = document.createElement('button'); b.type = 'button'; b.className = 'c2-fire'; b.innerHTML = '<svg class="kp-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 1.8v5M12 17.2v5M1.8 12h5M17.2 12h5"/></svg><span>Выстрел</span>'; b.onclick = () => this.shoot(); this.ctl.replaceChildren(b); } this.look();
  }
  shoot() {   // кнопка «Выстрел»: якщо рушниця саме перезаряджається після талісмана — стрільне, щойно зможе
    const l = this.lock; if (!l || this.phase !== 'selecting') return; if (!this.firing) return void this.fire(l); this.until(() => !this.firing).then(() => { if (!this.shut && this.lock === l && this.phase === 'selecting' && !this.firing) this.fire(l); });
  }
  down(e) {
    if (e.button || !this.st) return; this.move(e); const p = this.ptr, s = this.st; if (this.passing) { this.skip = true; return; } if (this.firing && !this.toyShot) return;
    if (!this.firing && this.phase !== 'revealing' && this.phase !== 'load' && this.toyAt(p)) return void this.shootToy();
    if (this.phase !== 'selecting') return; const h = s.under(p.x, p.y); if (!h || this.picks.some(q => q.i === h.i)) return; const same = this.lock && this.lock.i === h.i;
    if (this.o.confirm) return this.choose(same ? null : h);                    // як у старому режимі: клік вибирає, ще раз по тій самій — знімає, по іншій — переносить; стріляє лише кнопка
    if (!this.firing) this.fire(h);
  }
  bang(x, y, z) {   // постріл: спалах, дим, віддача
    const s = this.st, G = s.gun; s.aim.x = x; s.aim.y = y; s.aim.z = z; const A = s.gunAt(); G.yaw = mix(G.yaw, Math.atan2(-(x - A.x), -(z - A.z)), .8); G.pit = mix(G.pit, Math.atan2(y - A.y, Math.hypot(x - A.x, z - A.z)), .8); G.vy = G.vp = 0;
    G.kick = 1; const m = s.muzzle(), fx = { x: m.x + m.dx * .22, y: m.y + m.dy * .22, z: m.z + m.dz * .22 }; s.flash = { ...fx, k: 1 }; s.shake = Math.max(s.shake, .5); snd('ch-fire', 1, rnd(.97, 1.03));
    s.emit({ ...fx, k: 2, s0: .62, s1: 1.05, life: .085, r: 5, gr: 2.9, b: 1.1, a: 1, rot: rnd(0, 6) }); s.emit({ ...fx, k: 0, s0: 1.5, s1: 2.3, life: .11, r: 1.6, gr: .8, b: .28, a: .8 });
    for (let i = 0; i < 7; i++) s.emit({ x: m.x, y: m.y, z: m.z, k: 1, t: -.05 - i * .016, s0: .12, s1: rnd(.6, 1.25), life: rnd(.7, 1.5), vx: rnd(-.35, .35) + m.dx * i * .45, vy: rnd(.15, .6) + m.dy * i * .45, vz: m.dz * i * .45, drag: 2.4, r: .62, gr: .55, b: .46, a: .30, rot: rnd(0, 6), vr: rnd(-.6, .6) });
  }
  async fire(h) {
    const s = this.st, my = this.run, live = () => my === this.run && !this.shut; this.firing = true; this.lock = null; this.ctl.innerHTML = ''; this.picks.push(h); const last = this.picks.length >= this.need; if (last) this.setPhase('revealing');
    const c = s.center(h.i), X = c.x + h.u, Y = c.y + h.v; this.bang(X, Y, c.z); await this.wait(.045); if (!live()) return;
    // влучання: мішень відкидає назад, від неї по стіні біжить дрож
    const j = h.i * 10, o = h.i * 16, g = s.g, col = [[.68, .60, .44], [.30, .03, .02], [.03, .12, .08], [.62, .54, .39], [.04, .07, .15], [.56, .32, .05]][s.d[o + 9]]; s.d[o + 12] = h.u; s.d[o + 13] = h.v; s.d[o + 14] = 1; s.m[j + 4] -= 9.5; s.m[j + 6] += h.u / g.w * 3; s.m[j + 1] += h.u / g.w * 26 + rnd(-2, 2); s.shake = Math.max(s.shake, .75); snd('ch-hit', .95, rnd(.96, 1.05));
    for (let i = 0; i < 12; i++) { const a = rnd(0, 6.28), v = rnd(2, 6); s.emit({ x: X, y: Y, z: .75, k: 4, s0: .022, s1: .008, ar: rnd(5, 11), rot: a, life: rnd(.10, .24), vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 4, gr: 2.3, b: .9 }); }
    s.emit({ x: X, y: Y, z: .8, k: 0, s0: .5, s1: .9, life: .12, r: 2.2, gr: 1.4, b: .7 }); for (let i = 0; i < 26; i++) { const a = rnd(0, 6.28), v = rnd(.4, 3.2), m = Math.random() < .3 ? .5 : 1.4, C = q => Math.pow(Math.min(1, col[q] * m + .03), .4545); s.emit({ x: X, y: Y, z: .75, k: 3, s0: rnd(.012, .038), s1: .012, life: rnd(.7, 1.5), vx: Math.cos(a) * v, vy: Math.sin(a) * v + 1.2, vz: rnd(1, 5), g: 13, drag: .8, r: C(0), gr: C(1), b: C(2), rot: a, vr: rnd(-14, 14), ar: rnd(.6, 2) }); }
    for (let i = 0; i < 3; i++) s.emit({ x: X, y: Y, z: .8, k: 1, t: -i * .02, s0: .08, s1: rnd(.4, .7), life: rnd(.5, .9), vx: rnd(-.3, .3), vy: rnd(0, .5), vz: .6, r: .58, gr: .52, b: .44, a: .28, rot: rnd(0, 6) });
    for (let i = 0; i < s.n; i++) if (i !== h.i) { const q = s.center(i), d = Math.hypot(q.x - X, q.y - Y); if (d < 7) this.go(.001, () => {}, E.lin, d / 22).then(() => { if (!live()) return; const k = Math.exp(-d / 2.1); s.m[i * 10 + 4] -= 5 * k * rnd(.6, 1.2); s.m[i * 10 + 1] += rnd(-9, 9) * k; s.m[i * 10 + 6] += rnd(-.8, .8) * k; }); }
    this.go(.16, k => { s.gun.pump = k; }, E.out, .28).then(() => this.go(.20, k => { s.gun.pump = 1 - k; }));
    if (!last) { await this.wait(.4); this.firing = false; return; }
    await this.wait(.62); if (!live()) return; this.go(.5, k => { s.gun.up = 1 - k; }, E.io); this.firing = false; for (const q of this.picks) { await this.show(q, live); if (!live()) return; }
    this.setPhase('done'); this.ctl.innerHTML = this.o.buttons ? this.o.buttons() : '';
  }
  async show(h, live) {   // мішень знімається з рейки, крутиться й приходить до нас ніком
    const s = this.st, g = s.g, o = h.i * 16, j = h.i * 10, name = this.o.pick(h.i); if (s.win) { s.win = null; } s.big(name); const c = s.at(h.i, {}), a = { x: c.x, y: c.y, z: c.z, ry: s.m[j], rx: -s.m[j + 3], rz: s.m[j + 5] };
    const W = s.win = { i: h.i, x: a.x, y: a.y, z: a.z, s: 1, rx: a.rx, ry: a.ry, rz: a.rz, fig: s.d[o + 8], paint: s.d[o + 9], seed: s.d[o + 10], du: h.u, dv: h.v, dent: 1, key: 1, name: tidy(name) }; s.gone = h.i;
    this.to = this.card(); this.landed = false; const d0 = s.dim, o0 = s.others == null ? 1 : s.others; snd('ch-cascade', .5); this.go(.7, k => { s.dim = mix(d0, .52, k); s.others = mix(o0, .62, k); });
    this.go(1.25, (k, t) => { const q = this.to; W.x = mix(a.x, 0, k); W.y = mix(a.y, q.y, k) + Math.sin(t * Math.PI) * .5; W.z = mix(a.z, q.z, k); W.s = mix(1, q.s, k); W.key = mix(1, 2.2, k); if (t >= 1) this.landed = true; }, E.io); this.go(1.55, k => { W.ry = mix(a.ry, Math.PI * 5, k); W.rx = mix(a.rx, 0, Math.min(1, k * 1.2)); W.rz = mix(a.rz, 0, k); }, E.back);
    await this.wait(1.2); if (!live()) return; snd('ch-stop', .6, .8); await this.wait(1.15); if (!live()) return; this.o.win(name); const t0 = s.t, sway = () => { if (s.win === W) { const q = Math.min(1, (s.t - t0) / 2); W.rz = Math.sin((s.t - t0) * 1.1) * .012 * q; W.ry = Math.PI * 5 + Math.sin((s.t - t0) * .8) * .06 * q; } return s.win !== W || !live(); }; this.until(sway); await this.wait(.6);
  }

  // ── талісман на прилавку ──
  async callToy(delay, not) { const s = this.st, kind = nextToy(false, not); let m; try { [m] = await Promise.all([s.toyLoad(kind, TOYS[kind]), this.wait(delay || 0, true)]); } catch (e) { console.warn('[cashhunt2] без талісмана', e); return; } if (this.shut || !m) return; s.toy = { m, kind, pop: 0, yaw: -.32, busy: true }; snd('ch-flip', .4, .9); await this.go(.55, k => { if (s.toy) s.toy.pop = Math.max(.01, k); }, E.back, 0, true); if (s.toy) s.toy.busy = false; }
  async shootToy() {
    const s = this.st, t = s.toy, q = t.place, x = q.x, y = q.y + q.h * .55, z = q.z; t.busy = true; this.firing = this.toyShot = true; const up = s.gun.up; if (up < .9) { const g = s.gun.up; s.aim.x = x; s.aim.y = y; s.aim.z = z; await this.go(.22, k => { s.gun.up = mix(g, 1, k); }, E.out, 0, true); if (this.shut) return; }
    this.bang(x, y, z); await this.wait(.04, true); if (this.shut) return; s.shake = 1; snd('ch-hit', 1, .8); s.debris.push(s.burst(t, [x, y, z])); s.toy = null;
    for (let i = 0; i < 40; i++) { const c = t.m.cols[i % 3]; s.emit({ x: x + rnd(-.3, .3), y: y + rnd(-.5, .5), z, k: 3, s0: rnd(.02, .06), s1: .02, life: rnd(1.2, 2.2), vx: rnd(-3.5, 1.8), vy: rnd(1, 5), vz: rnd(0, 3), g: 7, drag: 1.2, r: c[0], gr: c[1], b: c[2], rot: rnd(0, 6), vr: rnd(-10, 10), ar: rnd(.6, 2) }); }
    for (let i = 0; i < 6; i++) s.emit({ x: x + rnd(-.3, .3), y: y + rnd(-.4, .4), z: z + .3, k: 1, s0: .3, s1: rnd(.9, 1.5), life: rnd(.5, 1), vy: .4, r: .56, gr: .50, b: .43, a: .26, rot: rnd(0, 6) });
    this.go(.16, k => { s.gun.pump = k; }, E.out, .28, true).then(() => this.go(.2, k => { s.gun.pump = 1 - k; }, E.out, 0, true)); this.wait(.45, true).then(() => { if (this.phase !== 'selecting' && !this.shut) this.go(.4, k => { if (this.phase !== 'selecting') s.gun.up = 1 - k; }, E.out, 0, true); this.firing = this.toyShot = false; });
    this.callToy(1.25, t.kind);
  }
}
