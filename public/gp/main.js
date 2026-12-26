/* ══════════════════════════════════════════════════════════════
   main.js — ефір гонки на сторінці стрімера: сцена (stage.js) + «програма», яку зараз показуємо.
   Програма = запис руху (готовий або той, що росте) + телережисер + ефекти + звук + телеграфіка.

   createGame({ canvas, hud, quality, progress, mute }) → game
     game.demo({ laps, seed })   показовий заїзд ботів (тло лобі), без графіки, крутиться без кінця
     game.session(msg, { pool }) повідомлення сервера `session`: жива практика або гонка. Показуємо із запізненням DELAY секунд,
                                 тому режисер бачить уперед, а рух завжди рівний, хоч би який зв'язок був у людей
     game.frames(ArrayBuffer)    двійкові кадри сервера · game.events([…]) · game.result(msg) · game.clock(f) — f() = час сервера, мс
     game.on('flag', f)          на екрані перетнула лінію перша жива людина: f({ winner, nick }) · 'results' · 'over'
   createShow({ … }) — той самий ефір для готового запису симуляції (перевірки, картинка режиму).
   ══════════════════════════════════════════════════════════════ */
import { createStage, createLoop, soft, TEAMS, MAXC } from './stage.js';
import { buildPose, livePose } from './pose.js';
import { createLiveRec, FR } from './liverec.js';
import { simulate, pickRace } from './sim.js';
import { createHud, teamColors } from './hud.js';
import { createDirector, direct } from './director.js';
import { createLiveDirector } from './livedir.js';
import { Fx } from './render/fx.js';
import { warmLiveFx } from './pilot-fx.js';
import { createAudio } from './audio.js';

// На скільки секунд ефір відстає від сервера. Рух рівний і з 2,5 с, але менше за 4,5 режисер не встигає: плани коротшають, обгони й аварії лишаються за кадром (перевірка: gp_test.mjs delay)
export const DELAY = 4.5;
const { min, max, abs, floor } = Math;
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const shuffle = (a, R) => { for (let i = a.length - 1; i > 0; i--) { const j = floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const NAMES = ['TurboKot', 'МирныйЁж', 'Vetra', 'Капитан_Пирожок', 'nitro_zaya', 'Grom_47', 'Лимонад', 'SlowMoMax', 'Шестерёнка', 'Bublik2000', 'Гайка_и_Болт', 'K1ra_Drive', 'Дрифтозавр', 'AsphaltPanda', 'Тихоход', 'zoom_zoomich', 'NeonLis', 'Чайник_на_трассе', 'RedLineRita', 'Пятое_колесо'];

// показовий заїзд: команди парами, номери випадкові
export function castPilots(rec, pilots, seed) {
  const n = rec.n, R = rng(seed * 7919 + 11), pairs = shuffle(TEAMS.map((_, i) => i), R), teams = shuffle(Array.from({ length: n }, (_, i) => pairs[i % TEAMS.length]), R), nums = new Set(); while (nums.size < n) nums.add(2 + floor(R() * 97)); const N = [...nums], out = [];
  rec.finish.forEach((car, k) => { const p = pilots[k] || { nick: 'Пилот ' + (k + 1), plat: 'kick' }; out[car] = { nick: String(p.nick), plat: p.plat || 'kick', num: N[car], team: teams[car], slot: car }; }); return out;
}

const nap = () => new Promise(r => setTimeout(r, 0));

/* ── програма ефіру ── */
const newFx = ({ T, mounts, q }, rec, pose, steps = false) => new Fx({ T, rec, pose, mounts, quality: max(0, q), star: i => i === rec.winner, steps });
function programme(stage, { rec, pose, dir, cast, hud, pool = 0, dns = [], ctx = null, sound = true, fx = null }) {
  const { T, mounts } = stage, n = rec.n, V = {}, prev = {}; fx = fx || newFx(stage, rec, pose); const snd = sound ? createAudio({ T, rec, pose, dir, fx, ctx }) : null, view = hud ? createHud(hud, { T, rec, pilots: cast, teams: TEAMS, laps: rec.laps, pool, dns }) : null;
  // трибуни: гул росте після обгонів, старту й фінішу
  const cheer = t => { const E = rec.events; let c = 0.16, k = E.length - 1; while (k >= 0 && E[k].t > t + 0.5) k--; for (; k >= 0 && E[k].t > t - 7; k--) { const e = E[k], w = { overtake: 1, lead: 1, go: 1, final: 1, flag: 1, finish: 1 }[e.type]; if (w) c = max(c, (e.type === 'flag' ? 0.95 : e.type === 'go' ? 0.7 : e.pos && e.pos < 4 ? 0.5 : 0.3) * (1 - max(0, t - e.t) / 7)); } const f = rec.finish[0]; return f !== undefined && t > rec.finishT[f] ? max(c, 0.6) : c; };
  let first = true;
  return { rec, pose, dir, fx, snd, view, cast, V,
    // w — час показу, dw — скільки минуло; over — підміна полів камери (перевірки), quiet — без звуку й графіки
    frame(w, dw, over, quiet) {
      if (rec.live) fx.extend(30); dir.at(w, V); if (over) Object.assign(V, over); const t = V.t, rate = V.rate || 1, dt = max(1e-4, dw * rate), cut = first || !!V.cut; first = false; let lit = 0; for (const a of rec.tOn) if (t >= a) lit++;
      for (let k = 0; k < n; k++) { const r = stage.row(k); pose.at(max(0, t - dt), k, prev); r.px = prev.x; r.pz = prev.z; r.pyaw = prev.yaw; pose.at(t, k, r); r.show = true; }
      stage.render({ cam: V, t, dt, w, cut, rate, focus: V.focus, lit: t < rec.tGo ? lit : 0, cheer: cheer(t), go: t >= rec.tGo, fx, own: true, tSky: rec.live && !V.replay ? max(t, w) : t }); if (quiet) return V;
      if (snd) snd.update(w, V, stage.cam); V.slow = V.slow || rate < 0.99; V.rt = w; if (view) view.update(t, V); return V;
    },
    cut() { first = true; if (snd) snd.reset(); },
    destroy() { for (const q of [view, snd]) if (q) try { q.destroy(); } catch (e) { /* ок */ } try { fx.dispose(); } catch (e) { /* ок */ } } };
}

export async function createGame({ canvas, hud, quality = 'auto', progress = () => {}, mute = false, dev = false }) {
  const stage = await createStage({ canvas, quality, progress, dev, early: warmLiveFx }), { T, mounts } = stage, cb = {}, fire = (e, x) => (cb[e] || []).forEach(f => f(x)), box = document.createElement('div'); box.style.cssText = 'position:absolute;inset:0'; hud.append(box);
  let ctx = null; if (!mute) try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* без звуку */ } const wake = () => { if (ctx && ctx.state === 'suspended' && !paused) ctx.resume().catch(() => {}); }; for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake);
  let P = null, S = null, now = () => Date.now(), paused = false, vol = 0.8, dead = false, w = 0, demoSeed = 0, flagged = false, shown = false, ended = false, last = 0;
  const use = p => { if (P) P.destroy(); P = p; stage.cut(); if (P.snd) P.snd.setVolume(vol); };

  // ── показовий заїзд: гонка порахована наперед, графіки немає, після фінішу — наступна ──
  // Рахується шматочками (soft), тому лобі не завмирає: поки готується наступна, їде попередня. → true, коли заїзд пішов в ефір; false — тим часом почалось щось інше
  let demoJob = 0, next = null, gone = false;                     // gone — живий заїзд уже закрито, але його картинка ще стоїть, доки рахується показовий
  async function makeDemo({ laps = 2, seed = 0 } = {}, my) {
    const sd = demoSeed = seed || (Math.random() * 1e6 | 0) + 1, on = () => my === demoJob && !dead, rec = await soft(simulate(T, { n: MAXC, laps, seed: sd }), on); if (!rec) return null; const cast = castPilots(rec, shuffle(NAMES.slice(), rng(sd)).map(nick => ({ nick })), sd); await nap(); const pose = buildPose(T, rec); await nap(); const dir = await soft(direct({ T, rec, pose, mounts, seed: sd }), on); if (!dir) return null; const fx = newFx(stage, rec, pose, true); await soft(fx.build(), on); return on() ? { rec, pose, dir, cast, laps, fx } : null;
  }
  function airDemo(d) { S = null; gone = false; box.textContent = ''; box.style.opacity = ''; stage.setCast(d.cast); use(programme(stage, { rec: d.rec, pose: d.pose, dir: d.dir, cast: d.cast, hud: null, ctx, sound: !!ctx, fx: d.fx })); w = 0; P.demo = { laps: d.laps }; }
  // закритий заїзд замовкає одразу, хоч його картинка ще стоїть, доки рахується показовий
  async function demo(o) { next = null; const my = ++demoJob; if (S) { gone = true; box.style.opacity = 0; if (P && P.snd) P.snd.destroy(); } const d = await makeDemo(o, my); if (!d || my !== demoJob || dead) return false; airDemo(d); return true; }
  // ── живий заїзд ──
  function session(m, { pool = 0 } = {}) {
    demoJob++; next = null; gone = false; box.style.opacity = ''; const hz = 30, n = m.cast.length, race = m.kind === 'race', base = m.base || 0, rec = createLiveRec(T, { n, laps: m.laps, kind: m.kind, tOn: (m.tOn || []).map(k => k / 60), tGo: (m.tGo || 0) / 60, hz, base, seed: m.id || 1 });
    // до першого кадру із сервера машини стоять на решітці
    if (!m.f0) rec.push(base, i => { const g = T.grid(i); return { S: g.s - T.L, d: g.d, v: 0, yaw: T.psi[T.idx(g.s)], brk: 0.4, rpm: 0.08, gear: 1 }; });
    const pose = livePose(T, rec, rec.cap), cast = m.cast.map((c, i) => ({ slot: i, ...c })); if (m.ev) rec.addEvents(m.ev); stage.setCast(cast); S = { m, rec, pose, cast, pool, race, got: 0, idle: 0 }; box.textContent = '';
    use(programme(stage, { rec, pose, dir: createLiveDirector({ T, rec, pose, mounts, seed: m.id || 1, cast }), cast, hud: box, pool, dns: m.dns || [], ctx, sound: !!ctx })); flagged = shown = ended = false; w = want(); point();
  }
  // камера за вибором стрімера: пам'ятаємо нік, бо на гоночній решітці номери машин інші, ніж у практиці
  const eye = { nick: null, cam: 'tv' }, point = () => { if (S && P.dir.watch && eye.nick !== null) P.dir.watch(S.cast.findIndex(c => c.nick === eye.nick), eye.cam); };
  function watch(i, cam) { if (!S || !P.dir.watch) return; if (cam) eye.cam = cam; eye.nick = i >= 0 && S.cast[i] ? S.cast[i].nick : null; P.dir.watch(eye.nick === null ? -1 : i, eye.cam); }
  const want = () => (now() - S.m.t0) / 1000 - DELAY - S.rec.base / S.rec.hz;
  function frames(buf) {
    if (!S) return; const v = new DataView(buf); if (v.getUint8(0) !== 3) return; const k = v.getUint32(1, true), n = v.getUint8(5); S.got = performance.now(); if (S.rec.packet(v, 6, n, k)) S.pose.extend();
    if (S.rec.full && !S.race) { const m = S.m; session({ ...m, base: k + 1, f0: k + 1, ev: [] }, { pool: S.pool }); }      // практика триває довго — починаємо новий запис
  }
  const events = list => { if (S) S.rec.addEvents(S.rec.base ? list.map(e => ({ ...e, t: e.t - S.rec.base / S.rec.hz, ...(e.t1 ? { t1: e.t1 - S.rec.base / S.rec.hz } : {}) })) : list); };
  const result = m => { if (S) S.rec.setResult(m); };

  const loop = createLoop((dt, tm) => {
    if (dead || paused || !P) return; let hop = false;
    if (S) {   // годинник ефіру тримається за час сервера; даних бракує — чекаємо, відстали — надолужуємо непомітно або стрибком
      const a = want(), edge = S.rec.edge, live = !S.rec.over || performance.now() - S.got < 1500, b = live ? min(a, max(w, edge - 0.05)) : a, e = b - w; if (abs(a - w) > 2.5 && abs(e) > 1) { w = b; hop = true; } else w += max(0, min(dt + e, dt * (e > dt * 2 ? 1.06 : 1.0), dt * 1.06)); if (!live && e < dt) w = max(w, min(w + dt, a));
    } else w += min(dt, 0.1);
    if (hop) P.cut(); const V = P.frame(w, max(dt, 1 / 240)); stage.watch(dt, V.cut); last = tm;
    if (gone) return; if (!S) { const left = P.dir.dur - 6 - w; if (left < 8 && !next) { const N = next = {}; makeDemo(P.demo, ++demoJob).then(d => { if (N === next) N.d = d; }); } if (left <= 0 && next && next.d) { const d = next.d; next = null; airDemo(d); } return; }
    const { rec } = S; if (!S.race || V.replay) return;
    if (!flagged) { const f = rec.winner; if (f != null && V.t >= rec.finishT[f]) { flagged = true; fire('flag', { winner: f, nick: S.cast[f].nick }); } }
    if (!shown && V.results) { shown = true; const f = rec.winner; fire('results', { winner: f, nick: f == null ? null : S.cast[f].nick }); } if (!ended && V.over) { ended = true; fire('over'); }
  });
  loop.start();
  return { stage, TEAMS, demo, session, frames, events, result, clock(f) { now = f; }, on(e, f) { (cb[e] || (cb[e] = [])).push(f); }, hud(b) { box.style.visibility = b ? '' : 'hidden'; }, teamColor: k => (game_col || (game_col = teamColors(TEAMS)))[k],
    get P() { return P; }, get S() { return S; }, watch, get watching() { const q = S && P.dir.watching; if (!q) return null; if (q.car < 0) eye.nick = null; return q; }, get w() { return w; }, setVolume(v) { vol = v; if (P && P.snd) P.snd.setVolume(v); wake(); }, setPaused(b) { paused = !!b; if (ctx) (b ? ctx.suspend() : ctx.resume()).catch(() => {}); }, resize: stage.resize,
    destroy() { dead = true; loop.stop(); for (const e of ['pointerdown', 'keydown']) removeEventListener(e, wake); if (P) P.destroy(); if (ctx) ctx.close().catch(() => {}); box.remove(); stage.destroy(); } };
}
let game_col = null;

/* ── готовий запис: для перевірок і картинки режиму ── */
export async function createShow({ canvas, hud, pilots, laps = 2, pool = 0, seed = 1, quality = 'auto', progress = () => {}, dev = false, mute = false }) {
  const n = max(2, min(MAXC, pilots.length)), stage = await createStage({ canvas, quality, progress: (p, t) => progress(p * 0.98, t), dev }), { T, mounts } = stage, rec = await pickRace(T, { n, laps, seed }), cast = castPilots(rec, pilots, seed), pose = buildPose(T, rec), dir = createDirector({ T, rec, pose, mounts, seed }); await stage.setCast(cast, false);
  const P = programme(stage, { rec, pose, dir, cast, hud, pool, sound: !mute }), cb = { flag: [], end: [] }, tF = rec.finishT[rec.finish[0]]; await stage.warmUp([P.fx]); let w = 0, run = false, paused = false, quiet = false, flagged = false, ended = false;
  const frame = (x, dw, over) => { const V = P.frame(x, dw, over, quiet); if (quiet) return; if (!flagged && V.t >= tF && !V.replay) { flagged = true; cb.flag.forEach(f => f()); } if (!ended && x >= dir.dur) { ended = true; cb.end.forEach(f => f()); } };
  const loop = createLoop(dt => { if (paused) return; dt = min(0.1, dt); w += dt; frame(w, max(dt, 1 / 240)); stage.watch(dt, P.V.cut); }); quiet = true; frame(0, 1 / 60); quiet = false; stage.cut(); frame(0, 1 / 60); progress(1, 'Готово');
  return { dur: dir.dur, rec, cast, T, dir, P, stage, V: P.V, view: P.view, fx: P.fx, audio: P.snd, TM: stage.TM, R: stage.R, post: stage.post, cars: stage.cars, scene: stage.scene, cam: stage.cam, G: stage.G, mats: stage.mats, gt: stage.gt, ground: stage.ground, WG: stage.WG, frame, get q() { return stage.q; }, setQ: stage.setQ, get time() { return w; },
    start() { if (!run) { run = true; loop.start(); } }, setPaused(b) { paused = !!b; if (P.snd) P.snd.setPaused(b); }, setVolume(v) { if (P.snd) P.snd.setVolume(v); }, resize: stage.resize, on(e, f) { (cb[e] || (cb[e] = [])).push(f); }, seek(x) { w = x; P.cut(); stage.cut(); },
    destroy() { loop.stop(); P.destroy(); stage.destroy(); } };
}
