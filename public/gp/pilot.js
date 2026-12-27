/* ══════════════════════════════════════════════════════════════
   pilot.js — сторінка пілота: код → паддок → «Ты в гонке!» → практика → гонка → підсумок. Мережа й час — pilot-net.js, керування — controls.js,
   картинка — stage.js, прилади — pilot-hud.js, фізика — drive.js.

   3D (three, stage.js, модель, текстури) вантажиться лише після 'seat': хто просто чекає, трафіку майже не витрачає.
   Адреса: ?c=<канал>;  ?solo=1&bots=5&laps=3 — заїзд без сервера;  на localhost ще ?lag=&jit=&spike= (мс) — вдавати поганий зв'язок.
   Один кадр — frame(): гра → пози всіх машин X.cars → stage.put → камера → stage.render → X.addons (ефекти, звук) → прилади.
   Ефекти й звук: window.PILOT.addons.push(f) — f(X) щокадру; X = { stage, game, cars, you, own, t, dt, cut, cam, raw }.
   ══════════════════════════════════════════════════════════════ */
import { buildTrack } from './track.js';
import { createDrive, createBot } from './drive.js';
import { TEAMS } from './brands.js';
import { createLink, createClock, createGame } from './pilot-net.js';
import { createControls } from './controls.js';
import { createGuide } from './guide.js';

const $ = id => document.getElementById(id), { min, max, abs, sin, cos, exp, PI } = Math, cl = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - 2 * PI * Math.round(a / 2 / PI);
const P = new URLSearchParams(location.search), CH = P.get('c') || '', SOLO = P.has('solo'), LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)$/.test(location.hostname), TOUCH = matchMedia('(pointer: coarse)').matches, num = (k, a, b, d) => P.has(k) && Number.isFinite(+P.get(k)) ? cl(Math.round(+P.get(k)), a, b) : d;
// малий екран телефона — спокійна картинка: дрібні різкі деталі там ріжуть очі. На планшеті — звичайна. ?calm=1 / ?calm=0 — для перевірок, лише на локальній адресі
const CALM = LOCAL && P.has('calm') ? P.get('calm') !== '0' : TOUCH && min(screen.width, screen.height) < 700;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* приватне вікно */ } } }, TK = 'gp-token-' + (CH || 'main').toLowerCase();
// стрімер їде сам: сторінка відкрита в його вікні гонки (shell.js), token — від сервера, коду в чат не треба
const MINE = parent !== window && /^#me=(\w+)$/.test(location.hash) ? location.hash.slice(4) : '', tell = m => parent.postMessage({ cab: m }, location.origin);
const el = (tag, cls, txt, par) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; if (par) par.append(e); return e; };
const form = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c;

// ═══ СТАН СТОРІНКИ ═══
const SET = { help: 'pro', by: 'tilt', sens: 60, line: true, cam: 0, vol: 0.8, ...(() => { try { return JSON.parse(store.get('gp-set')) || {}; } catch (e) { return {}; } })() };
let T = null, D = null, game = null, stage = null, loop = null, hud = null, link = null, solo = null, SL = null, HUD = null, toWorld = null, loading = null, seat = -1, cast = [], view = '', lobby = { phase: 'lobby', online: 0, seats: 0, laps: 0 }, me = '', code = '', gate = 'wait', mini = null, ses = null, prog = [0, ''], ended = false, note = '', lock = null, FX = null, E = null, finDone = false;
const clock = createClock(), K = createControls({ el: { arrows: $('arrows'), wheel: $('wheel'), brake: $('brake'), gas: $('gas'), boost: $('boost') }, onKey: k => { if (view !== 'drive') return; if (k === 'cam') nextCam(); else if (k === 'set') sheet($('sheet').hidden); else if (spec >= 0) watchNext(k === 'next' ? 1 : -1); }, onTilt: () => { save(); if (!$('sheet').hidden) options($('sheetIn')); else if ($('opts')) options($('opts')); if (K.tilt.state === 'none' && SET.by === 'tilt' && hud) hud.notice('Датчика наклона нет: рули кнопками', 'info'); } }), ctl = { raw: K.raw, opt: {} };
// власник 25.12: лишився один рівень — «Профи»; щоб повернути вибір, додай сюди 'easy', 'norm'
const LEVELS = ['pro']; if (!LEVELS.includes(SET.help)) SET.help = LEVELS[0];
// рівні допомоги: новачкові машина підрулює й гальмує сама; звичайний — кермуєш сам, вона лише страхує; профі — нічого
const HELP = { easy: { steer: 0.6, brake: 1, tc: 1, stab: 2 }, norm: { steer: 0, brake: 0.5, tc: 0.6, stab: 2 }, pro: { steer: 0, brake: 0, tc: 0.6, stab: 2 } };
let spec = -1, outAt = 0, guide = null, shake = 0;
const save = () => { store.set('gp-set', JSON.stringify(SET)); Object.assign(ctl.opt, HELP[SET.help] || HELP.norm); K.tilt.sens = SET.sens / 100; const by = SET.by === 'tilt' && K.tilt.state === 'none' ? 'arrows' : SET.by; if (TOUCH && K.steerBy !== by) K.mode(by); $('pads').dataset.by = by; $('ask').hidden = !(TOUCH && view === 'drive' && by === 'tilt' && K.tilt.state === 'ask'); }; save();
if (TOUCH) for (const e of ['click', 'touchend']) addEventListener(e, () => { if (SET.by === 'tilt' && K.tilt.state === 'ask') K.tilt.ask(); });
const tx = o => { if (solo) solo.recv(seat, JSON.stringify(o)); else if (link) link.send(o); };
const X = { stage: null, game: null, cars: [], you: -1, own: false, t: 0, dt: 0, cut: true, cam: null, raw: K.raw, addons: [] };
window.PILOT = { X, addons: X.addons, SET, clock, K, ms: [], get view() { return view; }, get stage() { return stage; }, get link() { return link; }, get solo() { return solo; }, get fx() { return E; } };
const world = () => { if (T) return; T = buildTrack(); D = createDrive(T); X.game = game = createGame(T, D, { send: b => solo ? (solo.recv(seat, b), true) : link.bin(b), sync: () => tx({ t: 'sync' }) }); };

const HELPS = { easy: ['Новичок', 'Машина подруливает и сама тормозит перед поворотами.'], norm: ['Обычный', 'Рулишь сам. Машина помогает затормозить и не даёт сорваться в занос.'], pro: ['Профи', 'Всё сам: колёса блокируются, на газу может развернуть. Зато это самый быстрый режим.'] };
const BYS = { tilt: ['Наклон', 'Поворачивай телефон, как руль.'], wheel: ['Руль', 'Крути руль на экране пальцем.'], arrows: ['Кнопки', 'Две стрелки под левым пальцем.'] };
function options(par) {
  par.textContent = ''; const again = () => { save(); options(par); };
  const seg = (name, k, V, cur) => { const e = el('div', 'seg', null, par); el('span', '', name, e); const r = el('div', '', null, e); for (const v in V) { const b = el('button', '', V[v][0], r); b.setAttribute('aria-pressed', v === cur); b.onclick = () => { SET[k] = v; if (k === 'by' && v === 'tilt' && K.tilt.state === 'ask') K.tilt.ask(); again(); }; } el('small', '', V[cur][1], e); return e; };
  const range = (name, k, f) => { const l = el('label', 'opt', null, par); el('span', '', name, l); const v = el('input', '', null, l); v.type = 'range'; v.min = 0; v.max = 100; v.step = 5; v.value = SET[k]; v.oninput = () => { SET[k] = +v.value; save(); if (f) f(); }; };
  if (LEVELS.length > 1) seg('Помощь', 'help', Object.fromEntries(LEVELS.map(k => [k, HELPS[k]])), SET.help);
  if (TOUCH) { const no = K.tilt.state === 'none', e = seg('Чем рулить', 'by', no ? { wheel: BYS.wheel, arrows: BYS.arrows } : BYS, no && SET.by === 'tilt' ? 'arrows' : SET.by); if (SET.by === 'tilt' && !no) { if (K.tilt.state === 'ask') el('button', 'big', 'Разрешить наклон', e).onclick = () => K.tilt.ask(); else { el('button', 'big dim', 'Держу ровно: запомнить', e).onclick = x => { K.tilt.level(); x.target.textContent = 'Запомнили'; }; range('Чувствительность наклона', 'sens'); } } }
  for (const [k, a, b] of [['line', 'Подсказка траектории', 'Стрелки на асфальте: зелёные — газ, красные — тормоз']]) { const e = el('button', 'opt', null, par), s = el('span', '', a, e); el('small', '', b, s); el('i', '', null, e); e.setAttribute('role', 'switch'); const p = () => e.setAttribute('aria-checked', !!SET[k]); p(); e.onclick = () => { SET[k] = !SET[k]; save(); p(); }; }
  const l = el('label', 'opt', null, par); el('span', '', 'Громкость', l); const v = el('input', '', null, l); v.type = 'range'; v.min = 0; v.max = 100; v.step = 5; v.value = Math.round(SET.vol * 100); v.oninput = () => { SET.vol = v.value / 100; save(); if (E) E.volume(SET.vol); };
}

// ═══ ПОВІДОМЛЕННЯ СЕРВЕРА ═══
function json(m) {
  switch (m.t) {
    case 'pong': clock.pong(m.c, m.s); return;
    case 'code': if (MINE) { tell('lost'); return; } gate = 'code'; code = m.code; leave(); break;
    case 'full': case 'closed': case 'old': gate = m.t; leave(); break;
    case 'denied': note = m.only === 'yt' ? 'В этом заезде едут только зрители с YouTube.' : m.only ? 'В этом заезде едут только зрители основного чата.' : 'Этот ник не может участвовать.'; if (gate !== 'code') gate = 'denied'; leave(); break;
    case 'bound': gate = 'in'; me = m.nick; note = ''; if (m.token && !MINE) store.set(TK, m.token); break;
    case 'lobby': lobby = m; break;
    case 'cast': setCast(m.cast); break;
    case 'seat': chosen(m); break;
    case 'unseat': leave(); break;
    case 'session': ses = m; mini = null; ended = false; if (seat >= 0 && m.you >= 0) { seat = m.you; world(); if (game.json(m)) fresh(m); } break;
    case 'mini': mini = m; if (seat < 0) board(); return;
    case 'end': ended = true; break;
    case 'result': if (game && game.ses) game.json(m); { const a = m.times[m.order[0]]; mini = { o: m.order, g: m.order.map((i, k) => k ? (m.times[i] != null && a != null ? m.times[i] - a : null) : 0), lap: m.laps, done: true }; } break;
    case 'ev': if (game && game.ses) { game.json(m); for (const e of m.e) news(e); } return;
    default: if (game) game.json(m); if (m.t === 'auto' && m.why === 'lost' && hud) hud.notice('Связь вернулась', 'info'); return;
  }
  show();
}
// хто кого: коротко вгорі екрана
function news(e) {
  if (E && (e.type === 'contact' || e.type === 'hit' || e.type === 'crash')) E.event(e);
  if (!hud || !cast[e.a]) return; const me = game.you, who = cast[e.a].nick, by = e.by != null && cast[e.by] ? cast[e.by].nick : '';
  if (e.type === 'fastest' && e.a !== me) hud.notice('Лучший круг: ' + who, 'info');
  else if (e.type === 'crash') { if (e.a === me) hud.notice(by ? 'Тебя выбил ' + by : 'Машина разбита', 'bad'); else if (e.by === me) hud.notice('Ты выбил: ' + who, 'good'); }
  else if (e.type === 'out' && e.a !== me && e.by !== me) hud.notice(who + (by ? ' выбыл: столкнулся с ' + by : ' выбыл'), 'info');
}
function watchNext(q) { const O = game.places().filter(i => X.cars[i] && !game.outs.includes(i)); if (!O.length) return; const k = O.indexOf(spec); spec = O[((k < 0 ? 0 : k + q) + O.length) % O.length]; cut = true; }
function chosen(m) {
  const first = seat < 0; seat = m.i; setCast(m.cast); if (first) { try { if (navigator.vibrate) navigator.vibrate([200, 90, 200]); } catch (e) { /* ок */ } document.title = 'Ты в гонке!'; wake(); }
  if (stage) tx({ t: 'load', p: 100 }); else load();
}
function leave() { if (seat < 0) return; seat = -1; ses = null; document.title = 'Гран-при KICKPLAY'; if (game) game.end(); noFx(); if (hud) hud.destroy(); hud = null; if (loop) loop.stop(); X.you = -1; if (lock) lock.release().catch(() => {}); }
function setCast(c) { cast = c; if (stage) stage.setCast(c); if (hud && game.ses && game.n === c.length) { game.ses.cast = c; makeHud(); } }
function makeHud() { if (hud) hud.destroy(); const s = game.ses; hud = HUD.createPilotHud($('hud'), { T, n: game.n, laps: s.laps, cast, you: game.you, touch: TOUCH, tGo: s.kind === 'race' ? s.tGo / 60 : null }); }
function noFx() { if (E) E.destroy(); E = null; if (guide) guide.update(null, 1); spec = -1; outAt = 0; shake = 0; }
// дим, іскри, пил, звук: на кожен заїзд свої; створюємо в першому кадрі, коли час заїзду вже справжній (і не від'ємний: до нульового такту запису немає)
function newFx() { const s = game.ses; E = FX.createPilotFx({ T, stage, n: game.n, laps: s.laps, kind: s.kind, tOn: s.tOn.map(k => k / 60), tGo: s.tGo / 60, you: game.you, t: max(0, game.t), sound: true }); E.volume(SET.vol); finDone = game.car.fin > 0; }
function fresh(m) { noFx(); cast = m.cast; cut = true; lastLit = 0; if (stage) { stage.setCast(cast); stage.rows.forEach(r => { r.show = false; }); makeHud(); } }   // новий заїзд: практика або гонка

// ═══ 3D: лише для обраних ═══
const script = src => new Promise((r, j) => { if (window.THREE) return r(); const s = document.createElement('script'); s.src = src; s.onload = r; s.onerror = () => j(new Error('three')); document.head.append(s); });
function load() {
  if (loading) return; let sentP = -9, at = -1e9; const say = (p, t) => { prog = [p, t]; const q = Math.floor(min(99, p * 100)); if (q - sentP >= 5 && performance.now() - at > 250) { sentP = q; at = performance.now(); if (!SOLO) tx({ t: 'load', p: q }); } bar(); };
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@700&family=Manrope:wght@800&family=Oswald:wght@700&display=swap'; document.head.append(css);
  loading = (async () => {
    say(0.02, 'Загружаем трассу'); world(); await script('/assets/vendor/three-r187.js?v=20261216a'); say(0.1, 'Загружаем трассу'); const [S, H, Q, F] = await Promise.all([import('./stage.js'), import('./pilot-hud.js'), import('./pose.js'), import('./pilot-fx.js')]); HUD = H; FX = F; toWorld = Q.toWorld;
    const s = await S.createStage({ canvas: $('cv'), T, cast, quality: P.has('q') ? +P.get('q') : 'auto', calm: CALM, progress: (p, t) => say(0.1 + p * 0.88, t), early: F.warmLiveFx }); guide = createGuide({ T, D, stage: s }); await s.warmUp(); stage = X.stage = s; loop = S.createLoop(frame, 120); s.setCast(cast);
    if (SOLO) startSolo(); else { if (game.ses) { s.rows.forEach(r => { r.show = false; }); makeHud(); } if (seat >= 0) tx({ t: 'load', p: 100 }); } show();
  })().catch(e => { console.error(e); gate = 'err'; show(); });
}

// ═══ КАМЕРИ: позаду, низько позаду, над кабіною, з кабіни ═══
const CAMS = [{ n: 'Сзади', b: 6.2, h: 2.1, f: 50, g: 8 }, { n: 'Низко сзади', b: 5, h: 1.25, f: 54, g: 9 }, { n: 'Над кабиной', on: true, f: 56, g: 6 }, { n: 'Из кабины', eye: true, f: 58, g: 5 }], cam = { x: 0, y: 2, z: 0, lx: 0, ly: 1, lz: 1, roll: 0, fov: 50, near: 0.2, shutter: 0.4 }, w1 = {}, w2 = {}; let hd = 0, kl = 0, sv = 0, sg = 0, cut = true, lastLit = 0;
function nextCam() { SET.cam = (SET.cam + 1) % CAMS.length; save(); cut = true; if (hud) hud.notice('Камера: ' + CAMS[SET.cam].n, 'info'); }
const psi = S => T.at((S % T.L + T.L) % T.L, 0).psi;
function aim(c, r, dt, t) {
  const M = CAMS[SET.cam] || CAMS[0], v = max(0, c.v), a = abs(c.d), kerb = a > 6 && a < 8.4 && v > 12 ? min(1, v / 50) : 0; if (cut) { sv = v; hd = c.yaw; kl = sg = 0; } sv += (v - sv) * (1 - exp(-dt / 0.35)); const q = min(1, sv / 90), sh = (kerb * 0.02 + (c.flg & 8 && v > 8 ? 0.025 : 0)) * sin(t * 97) * (0.6 + 0.4 * sin(t * 61)) + shake * 0.11 * sin(t * 71) * sin(t * 23 + 1); cam.fov = M.f + M.g * q;
  r.noHead = !!M.eye && !K.back; if (K.back) { toWorld(r, 0, 1.45, -1.9, w1); toWorld(r, 0, 0.9, -14, w2); cam.near = 0.1; }
  else if (M.eye) { const [x, y, z] = stage.mounts.helmet || [0, 0.757, 0.11]; toWorld(r, x, y - 0.02, z + 0.04, w1); toWorld(r, 0, 0.3, 12, w2); cam.near = 0.04; }
  else if (M.on) { const [x, y, z] = stage.mounts.tcam || [0, 1.05, -0.4]; toWorld(r, x, y + 0.06, z, w1); toWorld(r, 0, 0.62, 12, w2); cam.near = 0.06; }
  else {   // напрям — згладжений курс машини; у поворот дивимось трохи наперед; крізь стіну не заходимо
    // у заносі камера йде за рухом, а не за носом — видно, як машину поставило боком; на газу машина відривається, на гальмах камера її наздоганяє
    sg += (cl((c.a || 0) * 0.012, -0.5, 0.22) - sg) * (1 - exp(-dt / 0.22)); hd += wrap(c.yaw - (v > 8 && game.own && spec < 0 ? cl(game.car.beta, -0.7, 0.7) * 0.75 : 0) - hd) * (1 - exp(-dt / 0.13)); kl += (cl(wrap(psi(c.S + v * 0.6) - psi(c.S)), -0.7, 0.7) * 0.22 - kl) * (1 - exp(-dt / 0.3));
    const b = M.b + 0.9 * q + sg; w1.x = c.x - sin(hd) * b; w1.z = c.z - cos(hd) * b; const p = game.road.proj(w1.x, w1.z, -1), L = T.faceL[p.j] - 0.4, R = -T.faceR[p.j] + 0.4; if (p.d > L || p.d < R) game.road.at(p.s, cl(p.d, R, L), w1);
    w1.y = M.h + 0.15 * q; const h = hd + kl; w2.x = c.x + sin(h) * 9; w2.y = 0.75; w2.z = c.z + cos(h) * 9; cam.near = 0.2;
  }
  cam.x = w1.x; cam.y = w1.y + sh; cam.z = w1.z; cam.lx = w2.x; cam.ly = w2.y + sh * 0.6; cam.lz = w2.z;
}

// ═══ КАДР ═══
const POSE = Array.from({ length: 32 }, () => ({})), MAP = Array.from({ length: 32 }, (_, i) => ({ i, x: 0, z: 0, S: 0 })), LAST = {}, st = { car: null, cars: [], help: { brake: 0 } }; let wrongT = 0, hit0 = 0, ersK = '', leanS = '', netT = 0;
function frame(dt, now) {
  if (!stage || !game || !game.ses) return; const p0 = performance.now(); if (solo) solo.update(); if (!clock.ok) return; K.read(dt); clock.calm(game.K > 0); game.frame(clock.get(now), ctl, dt); if (game.cut) { game.cut = false; cut = true; }
  const you = game.you, s = game.ses, race = s.kind === 'race', n = game.n; X.cars.length = n; st.cars.length = 0; for (let i = 0; i < n; i++) { const c = X.cars[i] = game.at(i, POSE[i]), r = stage.row(i); r.show = !!c; if (c) { stage.put(i, c, dt); const m = MAP[i]; m.x = c.x; m.z = c.z; m.S = c.S; st.cars.push(m); } }
  let c = X.cars[you], r = stage.row(you); const out = race && game.outs.includes(you); if (c) Object.assign(LAST, c); else if (out && LAST.x !== undefined) c = LAST; const mine = c;
  if (out) { if (!outAt) { outAt = now; K.clear(); $('pads').hidden = true; $('ask').hidden = true; } if (now - outAt > 2800 && !(spec >= 0 && X.cars[spec])) { const O = game.places().filter(i => X.cars[i] && !game.outs.includes(i)), h = O.find(i => cast[i] && !cast[i].bot) ?? O[0]; if (h !== undefined) { spec = h; cut = true; } } if (spec >= 0 && X.cars[spec]) { c = X.cars[spec]; r = stage.row(spec); } } else if (outAt) { outAt = 0; spec = -1; }
  if (!c) { const g = T.grid(you), p = T.at((g.s % T.L + T.L) % T.L, g.d); r = c = { S: g.s - T.L, d: g.d, x: p.x, z: p.z, yaw: p.psi, v: 0, flg: 0, lap: 1, gear: 1, rpm: 0, thr: 0, brk: 0, pitch: 0, roll: 0, heave: 0 }; }   // машину ще не видали: стоїмо біля її місця
  const go = !race || game.F >= s.tGo; let lit = 0; if (race && !go) for (const k of s.tOn) if (game.F >= k) lit++; if (lit > lastLit) K.rumble(0.3, 60); lastLit = lit; { const h = game.own ? game.car.hit || 0 : 0; shake = max(shake * exp(-dt / 0.16), h); } aim(c, r, dt, game.t); const eye = spec >= 0 && out ? spec : you; if (guide) guide.update(SET.line && game.own && !game.over && !K.back ? c : null, dt);
  X.you = you; X.own = game.own; X.t = game.t; X.dt = dt; X.cut = cut; X.cam = cam; if (!E) newFx(); E.focus(eye); E.before(max(0, game.t), X.cars, dt); stage.render({ cam, fx: E.fx, tFx: E.t, tSky: E.t, t: game.t, dt, w: now / 1000, cut, focus: eye, lit, cheer: race ? 0.35 : 0.12, go }); E.after(cam, cut); if (game.car.fin > 0 && !finDone) { finDone = true; E.finish(); } stage.watch(dt, cut); for (const f of X.addons) f(X); cut = false;
  // прилади
  const O = game.places(), k = O.indexOf(you), my = game.car; let top = 0; for (const b of game.best) if (b && (!top || b < top)) top = b; const best = min(game.mine || 1e9, game.best[you] || 1e9);
  st.kind = s.kind; st.car = mine || c; st.ers = my && game.own ? my.ers : null; st.boost = !!(K.raw.ers && my && my.ers > 0.01 && game.own); st.out = out; st.watch = spec >= 0 && out && cast[spec] ? cast[spec].nick : null; st.order = O; st.aheadI = race && k > 0 ? O[k - 1] : null; st.behindI = race && k < n - 1 ? O[k + 1] : null; st.gapF = st.aheadI != null ? game.gap(you, st.aheadI) : null; st.gapB = st.behindI != null ? game.gap(st.behindI, you) : null; st.best = best < 1e8 ? best : null; st.top = top || null; st.last = game.last || null; st.cur = go ? game.lapNow() : null; st.lit = lit; st.go = go;
  wrongT = game.own && c.v > 3 && cos(c.yaw - psi(c.S)) < -0.3 ? wrongT + dt : 0; st.wrong = wrongT > 0.8; st.help.brake = game.own && go && c.v > 5 && K.raw.brk < 0.05 ? c.brk : 0; st.ping = clock.rtt; st.result = game.res ? { winner: game.res.winner, order: game.res.order, times: game.res.times, bestI: game.res.best ? game.res.best.i : -1 } : null;
  if (hud) { hud.update(game.t, st); if (!solo && (link.quiet > 1800 || game.why === 'sleep') && now - netT > 1500) { netT = now; hud.notice('', 'net'); } }
  if (my && game.own) { if (TOUCH) { const l = -K.raw.steer, ls = l.toFixed(2); if (ls !== leanS) { leanS = ls; $('lean').style.setProperty('--l', ls); $('lean').classList.toggle('max', Math.abs(l) > 0.98); } const e = my.ers.toFixed(2); if (e !== ersK) { ersK = e; $('boost').style.setProperty('--e', e); $('boost').classList.toggle('low', my.ers < 0.05); } } if (my.hit > hit0 + 0.1) K.rumble(0.4 + my.hit, 160); hit0 = my.hit || 0; } foot(); const L = window.PILOT.ms; L.push(performance.now() - p0); if (L.length > 600) L.shift();
}

// ═══ ЕКРАНИ ═══
const BD = $('body'); let drawn = '';
function show() {
  view = gate === 'err' ? 'err' : seat >= 0 ? (stage && game.ses ? 'drive' : 'load') : gate === 'in' ? 'pad' : gate; const dr = view === 'drive'; document.body.classList.toggle('drive', dr); $('btns').hidden = !dr; $('pads').hidden = !dr || !TOUCH || !!outAt; save(); turn(); foot();
  if (dr) { drawn = 'drive'; if (!loop.on) { cut = true; loop.start(); } return; } $('sheet').hidden = true; if (loop) loop.stop();
  const race = lobby.phase === 'race' || lobby.phase === 'done', key = [view, code, me, note, race].join('|'); if (key !== drawn) { drawn = key; BD.textContent = ''; ({ code: vCode, pad: vPad, load: vLoad }[view] || vMsg)(race); } if (view === 'pad') { facts(); board(); } if (view === 'load') bar();
}
const head = (h, p) => { el('h1', '', h, BD); if (p) el('p', '', p, BD); };
function vMsg() {
  const M = { closed: P.get('k') ? ['Гонка закрыта', 'Новая ссылка появится на стриме.'] : ['Гонка пока не открыта', 'Ссылка на заезд появится на стриме.'], old: ['Нужна новая ссылка', 'У каждой гонки своя ссылка. Открой ту, что сейчас на стриме.'], full: ['Паддок заполнен', 'Мест для новых участников пока нет. Попробуй зайти чуть позже.'], denied: ['Войти не получилось', note], taken: ['Игра открыта в другой вкладке', 'Вернись сюда, и игра продолжится здесь.'], err: ['Не удалось загрузить гонку', SOLO ? 'Обнови страницу и попробуй ещё раз.' : 'Проверь интернет и попробуй ещё раз. Место остаётся за тобой.'] }[view] || ['Подключаемся…', '']; head(M[0], M[1]);
  if (view === 'taken') el('button', 'big', 'Играть здесь', BD).onclick = () => { gate = 'wait'; show(); link.revive(); }; if (view === 'err') el('button', 'big', 'Попробовать ещё раз', BD).onclick = () => location.reload();
}
function vCode() {
  head('Напиши этот код в чат', 'По нему мы узнаем твой ник, и ты попадёшь в список пилотов.'); if (note) el('p', '', note, BD); el('div', 'code', '!' + code, BD); const r = el('div', 'row', null, BD), b = el('button', 'big', 'Скопировать', r); b.onclick = async () => { let ok = true; try { await navigator.clipboard.writeText('!' + code); } catch (e) { ok = false; } b.textContent = ok ? 'Скопировано' : 'Не вышло, введи код вручную'; };
  if (LOCAL) el('button', 'big dim', 'Тест: войти без чата', r).onclick = () => fetch('/api/mock/bind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, nick: P.get('nick') || 'Пилот' + code }) });
}
function vPad(race) {
  head(race ? 'Заезд идёт' : 'Ты в паддоке, ' + me, race ? 'Ты участвуешь в выборе пилотов на следующий заезд.' : 'Стример случайно выберет пилотов. Если выпадет твой ник, гонка загрузится сама.'); el('div', 'facts', null, BD).id = 'facts'; if (race) { el('div', 'tab', null, BD).id = 'tab'; return; }
  const c = el('div', 'cols', null, BD), a = el('div', '', null, c), b = el('div', '', null, c); el('h2', '', 'Управление', a); const k = el('div', 'keys', null, a); for (const [x, y] of TOUCH ? [['Наклон', 'поворачивай телефон, как руль'], ['Слева', 'тормоз, рядом буст'], ['Справа', 'газ'], ['Кнопки', 'камера, возврат на трассу, настройки']] : [['← →  или  A D', 'руль'], ['↑ ↓  или  W S', 'газ и тормоз'], ['Пробел', 'буст: сильнее разгон, пока есть заряд'], ['C', 'камера'], ['Q', 'посмотреть назад'], ['R', 'вернуться на трассу'], ['Геймпад', 'стик, RT — газ, LT — тормоз, A — буст']]) { el('b', '', x, k); el('span', '', y, k); } el('p', 'rule', 'Соперника можно толкнуть, но и своя машина станет чуть медленнее. Совсем разбить её нельзя: до финиша могут доехать все.', a); el('h2', '', 'Настройки', b); { const o = el('div', '', null, b); o.id = 'opts'; options(o); }
}
function facts() { const f = $('facts'); if (!f) return; f.textContent = ''; for (const [n, ...w] of [[lobby.online || 0, 'человек в паддоке', 'человека в паддоке', 'человек в паддоке'], [lobby.seats || 0, 'место на старте', 'места на старте', 'мест на старте'], [lobby.laps || 0, 'круг', 'круга', 'кругов']]) { const s = el('span', '', null, f); el('b', '', n, s); s.append(form(n, ...w)); } }
function board() { const t = $('tab'); if (!t) return; const C = ses && ses.cast; t.textContent = ''; if (!mini || !C) { el('p', '', ended ? 'Заезд закончен.' : 'Ждём старта.', t); return; } mini.o.forEach((i, k) => { const c = C[i]; if (!c) return; const r = el('div', '', null, t); el('b', '', k + 1, r); el('i', '', null, r).style.background = (TEAMS[c.team] || {}).c1 || '#888'; el('span', '', c.nick, r); const g = mini.g[k]; el('em', '', k ? (g == null ? '—' : '+' + g.toFixed(1)) : mini.done ? 'победа' : 'круг ' + mini.lap + '/' + (ses.laps || lobby.laps), r); }); }
function vLoad() { head(SOLO ? 'Пробный заезд' : 'Ты в гонке!', SOLO ? '← → или A D — руль, ↑ — газ, ↓ — тормоз, пробел — буст, C — камера, R — вернуться на трассу.' : 'Сейчас загрузится трасса и начнётся практика: лучший круг даёт место на старте.'); el('i', '', null, el('div', 'load', null, BD)).id = 'bar'; el('p', '', '', BD).id = 'barT'; if (TOUCH) el('p', '', 'Поверни телефон горизонтально и коснись экрана: игра откроется на весь экран.', BD); }
function bar() { const b = $('bar'); if (!b) return; b.style.transform = 'scaleX(' + prog[0].toFixed(3) + ')'; $('barT').textContent = stage ? 'Ждём сервер' : prog[1]; }
// смужка внизу: що буде далі, коли від пілота вже нічого не залежить
let ft = null, ftK = ''; function foot() { const k = view !== 'drive' ? '' : game.res ? (SOLO ? 'again' : 'next') : ended ? 'start' : ''; if (k === ftK) return; ftK = k; if (ft) ft.remove(); ft = null; if (!k) return; $('pads').hidden = true; ft = el('div', '', null, document.body); ft.id = 'foot'; el('span', '', { again: 'Заезд окончен', next: 'Ждём следующий заезд', start: 'Ждём старта гонки' }[k], ft); if (k === 'again') el('button', 'big', 'Ещё раз', ft).onclick = () => again(); }
function sheet(on) { $('sheet').hidden = !on; if (on) { K.clear(); options($('sheetIn')); } else if (document.activeElement) document.activeElement.blur(); }
// Гра завжди лежить уздовж телефона. Браузер перекинув сторінку сторч (сильно повернув «кермо») чи поворот заборонено — малюємо боком, і для ока нічого не міняється.
let side = 0, wide = 0;                                                        // side: як намальовано зараз; wide: яким боком телефон тримали востаннє
function turn() {
  const W = innerWidth, H = innerHeight, tall = view === 'drive' && TOUCH && H > W, a = typeof window.orientation === 'number' ? window.orientation : screen.orientation ? screen.orientation.angle : 0; if (!(H > W) && a) wide = a === 90 ? 1 : -1;
  const s = tall ? wide || (K.tilt.up < -0.3 ? -1 : 1) : 0, b = document.body, r = b.style; K.turn(s, view === 'drive' ? s || wide : 0); if (s !== side) { side = s; b.classList.toggle('rl', s > 0); b.classList.toggle('rr', s < 0); }
  for (const [k, v] of [['--bw', H], ['--bh', W], ['--vw', H / 100], ['--vh', W / 100]]) if (s) r.setProperty(k, v + 'px'); else r.removeProperty(k); if (!document.documentElement.classList.contains('kbar')) scrollTo(0, 0);   // на iPhone прокручена сторінка тримає панель Safari схованою (full.js)
}

// ═══ ТЕЛЕФОН: екран не гасне, на весь екран, горизонтально ═══
async function wake() { try { if (!lock && navigator.wakeLock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch (e) { /* не дозволено */ } }
$('cv').addEventListener('pointerup', () => { if (spec >= 0 && TOUCH) watchNext(1); });
addEventListener('pointerup', () => { if (!TOUCH || MINE || seat < 0 || document.fullscreenElement || !document.documentElement.requestFullscreen) return; document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {}); });
for (const e of ['gesturestart', 'dblclick']) addEventListener(e, x => x.preventDefault(), { passive: false });
let rz = 0; addEventListener('orientationchange', () => { turn(); setTimeout(turn, 350); }); addEventListener('resize', () => { turn(); clearTimeout(rz); rz = setTimeout(() => { turn(); if (stage) { stage.resize(); cut = true; } if (hud) hud.resize(); }, 120); });
$('bCam').onclick = nextCam; $('bRes').onclick = () => { K.raw.reset = 1; }; $('bSet').onclick = () => sheet(true); $('sheetOk').onclick = () => sheet(false); for (const b of $('btns').children) b.addEventListener('click', () => b.blur());

// ═══ ЗАПУСК ═══
let sid = 0; function startSolo() { const t = performance.now(); solo = SL.createLocal(T, D, { createBot, cast, laps: num('laps', 1, 10, 3), seed: Date.now() % 1e6, seats: [seat], now: () => performance.now(), id: ++sid, t0: Math.ceil(t) + 700, tOn: [90, 150, 210, 270, 330], tGo: 400 + Math.floor(Math.random() * 60) }); if (!clock.ok) clock.pong(t, t); solo.join(seat, d => typeof d === 'string' ? json(JSON.parse(d)) : game.bin(new DataView(d))); }
function again() { solo.stop(); solo = null; startSolo(); }
if (SOLO) {
  SL = await import('./pilot-solo.js'); const b = num('bots', 0, 19, 5), g = Math.floor(Math.random() * 10); gate = 'in'; json({ t: 'seat', i: b, cast: Array.from({ length: b + 1 }, (_, i) => ({ nick: i === b ? 'Ты' : 'Бот ' + (i + 1), plat: 'kick', num: i === b ? 53 : 4 + i * 3, team: (i * 3 + g) % 10, bot: i !== b, slot: i })) });
} else {
  let n = 0, pt = 0; const lagOn = LOCAL ? { lag: num('lag', 0, 2000, 0), jit: num('jit', 0, 1000, 0), spike: num('spike', 0, 5000, 0) } : {};
  // годинник: спершу кілька частих запитів, за кермом — раз на секунду, у паддоку — рідко
  const ping = () => { clearTimeout(pt); link.send({ t: 'ping', c: performance.now() }); pt = setTimeout(ping, n++ < 6 ? 140 : seat >= 0 ? 1000 : 3000); };
  link = createLink({ url: () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/gp' + (CH ? '?c=' + encodeURIComponent(CH) : ''), hello: () => ({ t: 'hello', role: 'player', token: MINE || store.get(TK) || '', k: P.get('k') || '' }), onJson: json, onBin: d => { if (game) game.bin(d); },
    onUp: (up, c) => { if (up) { n = 0; setTimeout(ping, 0); return; } clearTimeout(pt); if (c === 4001) { gate = 'taken'; leave(); show(); } else if (seat < 0 && gate !== 'closed') { gate = 'wait'; show(); } }, ...lagOn });
  setInterval(() => link.check(seat >= 0 ? 4500 : 9000), 1000); show(); link.open();
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; link.wake(); n = 0; ping(); if (seat >= 0) wake(); }); addEventListener('online', () => link.wake());
  // стример відкрив іншу гру — та сама адреса /play покаже її
  if (/^\/play/.test(location.pathname)) setInterval(() => { if ((gate !== 'closed' && gate !== 'old') || document.hidden) return; fetch('/api/live?c=' + encodeURIComponent(CH)).then(r => r.json()).then(j => { if (j && !j.gp) location.reload(); }).catch(() => {}); }, 5000);
}
// кілька вкладок одного гравця: грає та, на яку він дивиться; решта чекають і не виганяють одна одну
const back = () => { if (gate !== 'taken' || document.hidden || !document.hasFocus()) return; gate = 'wait'; show(); link.revive(); };
addEventListener('focus', back); document.addEventListener('visibilitychange', back);
if (MINE) { const b = $('bTv'); b.hidden = false; b.onclick = () => tell('tv'); }
if (window.KPFull && !MINE) KPFull.play(() => view === 'drive');   // на весь екран від першого кліку чи клавіші в гонці
