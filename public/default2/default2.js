/* ══════════════════════════════════════════════════════════════
   default2.js — «Дефолт», нова версія: важкий барабан із табличками. Гра на екрані: один або два барабани (Kick і YouTube),
   звуки, розмір вікна, закриття будь-якої миті. Хто виграв, вирішує сайт (random.org) ДО зупинки — сюди приходить готовий нік.
     preload({ lanes })                      — зібрати шейдери й сцену заздалегідь (навели на картку режиму)
     openDrums({ root, lanes: [{ key, tag, color }], url, covered, close }) → гра:
       game.spin(номер, { pool, pick, fast, slow }) → нік переможця або null, якщо прокрут перервали
       game.lanes(список) — інший набір барабанів;   game.close()
   Рух — motion.js (працює й без екрана), картинка — scene.js.
   ══════════════════════════════════════════════════════════════ */
import { Scene } from './scene.js';
import { Drum } from './motion.js';
const V = new URL(import.meta.url).search, DIR = new URL('.', import.meta.url).href;
const ss = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const lin = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

// ── сцена одна на сторінку: переживає закриття гри, тож друга гра відкривається миттєво; дві хвилини без гри — звільняємо відеопам'ять ──
let stage = null, cur = null, idle = 0, files = null;
export const give = f => { files = f; };          // файли картинок, які host.js уже качає: { 'grit.webp': обіцянка з Blob }
function warm(n) {
  clearTimeout(idle);
  if (stage && stage.scene.lost) stage = null;
  if (!stage) {
    const canvas = document.createElement('canvas'), scene = new Scene(canvas, DIR, V), me = stage = { canvas, scene };
    scene.files = files; me.ready = scene.init().then(async () => {       // репетиція: один повний кадр поза екраном — драйвер збирає все потрібне зараз, а не посеред прокруту
      if (!cur || !cur.L) { const m = Math.max(1, n || 1); scene.layout(innerWidth, innerHeight, Math.min(2, devicePixelRatio || 1), m); await scene.rehearse(Array.from({ length: m }, () => ({ drum: blank(), blur: .1, light: 1, time: 0 }))); } setTimeout(() => { if (window.KPS && stage === me) window.KPS.ctx(); }, 90); return me;       // звук відкривається ~45 мс одним шматком — окремим кадром, щоб ні з чим не склалось
    });
    me.ready.catch(() => { if (stage === me) stage = null; });
  }
  return stage;
}
const blank = () => { const d = new Drum(Math.random); d.lift = .5; d.win = 0; return d; };
export const preload = o => { const p = warm(o && o.lanes); if (!cur) idle = setTimeout(rest, 120000); return p.ready; };
function rest() { if (cur || !stage) return; stage.scene.dispose(); stage = null; }

const said = {};          // два барабани рушають і стають разом — «вжух» і дзвін граємо один раз
const snd = (n, v, r) => { const t = performance.now(); if (n !== 'rl-tick' && t - (said[n] || -1e9) < 90) return; said[n] = t; if (window.KPS) window.KPS.play(n, v, r); };

class Game {
  constructor(o) {
    this.o = o; this.time = 0; this.light = 0; this.dt = 1 / 60; this.dead = false; this.last = null; this.raf = 0; this.stat = { ticks: 0, frames: 0, worst: 0 };
    const el = this.el = document.createElement('div'); el.className = 'df2'; o.root.appendChild(el); if (o.close) { o.close.classList.add('df2-x'); el.appendChild(o.close); }
    const st = warm(o.lanes.length); this.scene = st.scene; st.canvas.className = 'df2-cv'; el.prepend(st.canvas); this.lanes(o.lanes);
    this.onsize = () => { this.dirty = true; this.wake(); }; addEventListener('resize', this.onsize); if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(this.onsize); this.ro.observe(el); }
    this.ready = st.ready.then(() => { if (this.dead) return; this.on = true; this.dirty = true; this.wake(); });
  }
  lanes(list) {
    const same = this.L && this.L.length === list.length && this.L.every((l, i) => l.key === list[i].key); if (same) return;
    if (this.L) for (const l of this.L) { if (l.end) l.end(null); if (l.tag) l.tag.remove(); }
    this.L = list.map(d => { const l = { key: d.key, drum: new Drum(random), end: null, color: lin(d.color || '#53fc18'), tag: null, tickAt: -1 }; if (d.tag) { l.tag = document.createElement('div'); l.tag.className = 'df2-tag'; l.tag.innerHTML = d.tag; this.el.appendChild(l.tag); } return l; });
    this.dirty = true; this.fresh = true; this.light = 0;
  }
  /* pool — усі, хто їде на барабані; pick() — обіцянка з ніком переможця. Барабан рушає одразу, гальмує, коли відповідь прийшла */
  spin(k, { pool, pick, fast, slow }) {
    const l = this.L[k]; if (l.end) l.end(null); if (window.KPS && navigator.userActivation && navigator.userActivation.isActive) window.KPS.ctx();        // будимо звук у межах кліку
    return new Promise((ok, no) => {
      const end = l.end = v => { if (l.end === end) l.end = null; ok(v); }, mine = () => l.end === end && !this.dead;
      this.ready.then(() => { if (!mine()) return; l.drum.start({ pool, fast: !!fast, slow: !!slow }); this.wake(); }, e => { if (l.end === end) l.end = null; no(e); });
      Promise.resolve().then(pick).then(name => { if (!mine()) return; if (!name) { l.drum.stop(); return end(null); } this.ready.then(() => { if (mine()) l.drum.decide(name); }); }, e => { if (mine()) { l.drum.stop(); l.end = null; no(e); } });
    });
  }
  wake() { if (this.on && !this.raf && !this.dead) { this.last = null; this.raf = requestAnimationFrame((n, e) => this.frame(n, e)); } }
  size() {
    const r = this.el.getBoundingClientRect(), w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height)), s = this.scene, NW = s.NW; s.layout(w, h, Math.min(2, window.devicePixelRatio || 1), this.L.length); this.dirty = false;
    s.lanes.forEach((l, i) => { l.acc = this.L[i].color; const t = this.L[i].tag; if (t) { const b = l.css.beam - l.css.top, wall = w > h * 1.25, H = wall ? Math.min(44, Math.max(15, (l.css.bottom - l.css.top) * .078)) : Math.min(34, Math.max(12, b * .66)); t.style.top = (wall ? l.css.beam + H * .55 : l.css.top + (b - H) / 2) + 'px'; t.style.setProperty('--h', H + 'px'); /* на вузькому екрані стіни збоку не видно — назва стає на балку */ } });
    const a = s.lanes[0].css; this.o.root.style.setProperty('--beam', Math.max(0, a.beam) + 'px'); this.o.root.style.setProperty('--foot', Math.max(0, h - s.lanes[s.lanes.length - 1].css.floor) + 'px'); if (this.o.onLayout) this.o.onLayout(s.lanes.map(l => l.css));
    if (NW !== s.NW || this.fresh) { s.forget(); this.fresh = false; }
  }
  frame(now, even) {
    this.raf = 0; if (this.dead) return; this.raf = requestAnimationFrame((n, e) => this.frame(n, e));
    const t = even != null ? even : now, first = this.last === null, dt = first ? 0 : Math.min(.12, Math.max(0, (t - this.last) / 1000)); this.last = t;
    if (this.scene.lost) return this.revive(); if (this.dirty) this.size();
    if (this.o.covered && this.o.covered() && this.L.every(l => l.drum.mode === 'won' || l.drum.mode === 'still')) return;       // поверх — картка переможця: барабан чекає
    this.time += dt; this.light = Math.min(1, this.light + dt / .7); if (dt > 0) this.dt += (Math.min(.05, dt) - this.dt) * .12; const st = this.st || (this.st = []); st.length = this.L.length;
    this.L.forEach((l, k) => {
      const d = l.drum; d.step(dt, (e, v) => this.event(l, d, e, v));
      const go = Math.abs(d.v) * this.dt, blur = go < .003 ? 0 : go * (.55 + .45 * ss(.1, .28, go));       // витримка — трохи більша за пів кадра; на великій швидкості — цілий кадр: стрічка зливається, а не «стоїть»
      const s = st[k] || (st[k] = {}); s.drum = d; s.blur = blur; s.light = .12 + .88 * ss(0, 1, this.light); s.time = this.time; this.scene.prepare(this.scene.lanes[k], d, this.o.url, dt);
    });
    this.scene.draw(st); this.stat.frames++; this.thrift();
  }
  // слабка відеокарта: меншаємо роздільність, а не кадри
  thrift() { const T = this.scene.timer; T.on = true; if (T.log.length < 40) return; const a = T.log.slice(-30).sort((x, y) => x - y)[15]; if (!this.keep) T.log.length = 0; if (a > 9 && this.scene.scale > .5) { this.scene.scale *= .78; this.scene.rt.w = 0; this.dirty = true; } }
  event(l, d, e, v) {
    if (e === 'tick') { this.stat.ticks++; if (this.time - l.tickAt < .028) return; l.tickAt = this.time; const two = this.L.length > 1 ? .8 : 1; snd('rl-tick', (d.mode === 'brake' || d.mode === 'free' ? .42 : .5) * two, .88 + Math.min(1, v / 14) * .36); }
    else if (e === 'go') snd('rl-whoosh', .5, v ? 1.35 : .8);
    else if (e === 'lock') snd('rl-tick', .7, .55);
    else if (e === 'lift') snd('rl-win', .8);
    else if (e === 'won' && l.end) l.end(d.items[d.win]);
  }
  // відеокарта «відпала» (сон, драйвер): гра чекає на тому самому місці, поки сцена збереться знову
  revive() { if (this.fix) return; this.fix = true; this.on = false; cancelAnimationFrame(this.raf); this.raf = 0; this.scene.canvas.remove(); const s = warm(this.L.length); this.scene = s.scene; s.canvas.className = 'df2-cv'; this.el.prepend(s.canvas); this.ready = s.ready.then(() => { this.fix = false; if (this.dead) return; this.on = true; this.dirty = this.fresh = true; this.wake(); }); }
  close() {
    if (this.dead) return; this.dead = true; cancelAnimationFrame(this.raf); for (const l of this.L) if (l.end) l.end(null);
    removeEventListener('resize', this.onsize); if (this.ro) this.ro.disconnect(); this.scene.canvas.remove(); this.el.remove(); if (cur === this) cur = null; clearTimeout(idle); idle = setTimeout(rest, 120000);
  }
}
export function openDrums(o) { if (cur) cur.close(); cur = { L: null }; try { return (cur = new Game(o)); } catch (e) { cur = null; throw e; } }
export const session = () => cur;
export function closeDrums() { if (cur) cur.close(); }
