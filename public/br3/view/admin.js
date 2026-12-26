/* view/admin.js — «Побегать по карте»: пісочниця стрімера від першої особи. Матч живе лише в цій сторінці (view/solo.js), сервер про нього не знає: ні переможця, ні запису, карта глядачів ніде не міняється.
   const A = await createAdmin({ G, W, art, el, x, z, vol, onExit })     рахує дороги для ШІ (перший раз — до кількох секунд)
   A.start()  стати на землю біля x, z й грати      A.close()  прибрати панель і клавіші (сцену зупиняє main.js)      A.src, A.M, A.bots() — для перевірок
   Зони й обстрілів нема, матч не закінчується, набої не закінчуються. Клавіші, які бере собі пісочниця, — у KEYS; решта — звичайне керування гри. */
import { createSolo } from './solo.js'; import { paintMap } from './map.js'; import { makeSoldier } from '../core/move.js'; import { startSwap, gunOf } from '../core/guns.js'; import { gunItem, FITS } from '../core/loot.js'; import { GUNS, AMMO, WEAR, WEARH, FIST } from '../core/rules.js'; import { DT } from '../core/num.js';
const { sin, cos, min, max, floor, PI, hypot, random } = Math, POOL = 40, NEAR = 5, TAU = PI * 2;
const KEYS = { Digit1: 'g1', Digit2: 'g2', Digit3: 'g3', Digit4: 'g4', Digit5: 'g5', Digit6: 'g6', KeyU: 'x3', KeyL: 'supp', KeyB: 'one', KeyN: 'many', KeyJ: 'war', Backspace: 'wipe', KeyK: 'god', KeyY: 'fly', KeyM: 'map', KeyO: 'hide', KeyP: 'exit' };
const ROWS = [['fists', 'X', 'Без оружия'], ['x3', 'U', 'Прицел 3×'], ['supp', 'L', 'Глушитель'], 0, ['one', 'B', 'Бот впереди'], ['many', 'N', 'Пять ботов вокруг'], ['war', 'J', 'Боты'], ['wipe', '⌫', 'Убрать ботов'], 0, ['god', 'K', 'Бессмертие'], ['fly', 'Y', 'Полёт'], ['map', 'M', 'Перенестись по карте'], 0, ['hide', 'O', 'Скрыть панель'], ['exit', 'P', 'Вид сверху']];

export async function createAdmin({ G, W, art = null, el, x = 500, z = 500, yaw = 180, vol = () => .8, onExit = () => {} }) {
  const set = { x3: false, supp: false, war: false, god: true, fly: false, hide: false }, born = new Int32Array(POOL + 1), held = new Set(); let Y = W.ray, on = false, menu = null, chart = null, soft = false, deadT = 0, px = 0, py = 0, pz = 0;

  /* ── де можна стати ── */
  const ok = (a, b, y) => a > 6 && b > 6 && a < 994 && b < 994 && y > .4 && Y.free(a, b, y + .05, 1.7, .4);
  function ground(a, b, out) { for (let k = 0; k < 400; k++) { const r = .9 * Math.sqrt(k), u = k * 2.4, X = a + sin(u) * r, Z = b + cos(u) * r, y = Y.floor(X, Z, W.hAt(X, Z) + .3, .4); if (out && W.buildingAt(X, Z, .8) >= 0) continue; if (ok(X, Z, y)) return [X, y, Z]; } return null; }
  function dry(a, b) { let c = null, d = 1e9; for (const q of W.cell) if (q && q.land) for (const p of q.spawns) { const e = hypot(p[0] - a, p[1] - b); if (e < d) { d = e; c = p; } } return c; }
  if (!Y) Y = W.ray = (await import('../core/ray.js')).makeRay(W); let from = ground(x, z, true); if (!from) { const q = dry(x, z) || [x, z]; from = [q[0], 0, q[1]]; }

  const src = await createSolo({ W, bots: POOL, at: [from[0], from[2], yaw], events: false, people: 0, nick: 'Стример' }), M = src.M, me = src.S0, step = M.step, Q = M.zone;
  /* зони нема: час стіни стоїть на нулі, а розклад каже ботам не відсиджуватись */
  M.zone = { ...Q, at: (t, o) => { Q.at(0, o); o.known = false; return o; }, plan: () => 9999, stages: Q.stages.map(q => ({ ...q, t0: 1e9, t1: 1e9, t2: 1e9 })) }; M.zone.at(0, M.z); src.zone = (t, q) => { q.on = q.known = q.closing = false; q.x = q.z = q.nx = q.nz = 500; q.r = q.nr = 900; q.k = 0; q.left = -1; return q; };
  const pool = M.S.filter(s => s !== me), off = s => { s.alive = false; s.hp = 0; s.air = 0; s.dieT = -1e6; src.R.gone(s.id); }, bots = () => pool.filter(s => s.alive), count = () => M.setKind(me.id, me.kind); for (const s of pool) off(s); src.R.clear(); count();

  /* ── спорядження: усе є й не закінчується ── */
  const mod = q => { q.dot = FITS.dot.includes(q.g) ? 1 : 0; q.grip = FITS.grip.includes(q.g) ? 1 : 0; q.x3 = set.x3 && FITS.x3.includes(q.g) ? 1 : 0; q.supp = set.supp && FITS.supp.includes(q.g) ? 1 : 0; return q; }, gun = g => mod(gunItem(g));
  const fill = s => { for (let i = 0; i < 3; i++) { s.ammo[i] = AMMO.cap[2][i]; s.heal[i] = 3; } s.gren = s.smoke = 1; s.bag = 2; s.vest = 3; s.vestP = WEAR[3]; s.helm = 3; s.helmP = WEARH[3]; };
  const sync = () => { for (const o of [src.A, src.B]) for (const k in o) o[k] = me[k]; };
  const fists = () => { if (me.alive && (me.act < 3 || me.act > 5)) startSwap(me, me.slot === FIST.slot ? 0 : FIST.slot, null); };
  function weapon(g) { if (!me.alive || (me.act > 2 && me.act < 6)) return; let i = me.guns.findIndex(q => q && q.g === g); if (i < 0) { i = me.slot === 0 ? 1 : 0; me.guns[i] = gun(g); } startSwap(me, i, null); }
  /* новий боєць на місці старого: усі поля чисті, номер той самий */
  function renew(s, o) { const n = makeSoldier({ id: s.id, nick: s.nick, plat: s.plat, key: s.key, kind: s.kind, dev: s.dev, human: true, seen: -1, seq: -1, cell: 0, ...o }); for (const k in n) s[k] = n[k]; s.px = s.nx = s.x; s.pz = s.nz = s.z; s.nx = s.nz = 0; s.fallY = s.y; }
  const kit = (a, y, b, yaw) => { renew(me, { x: a, y, z: b, yaw, guns: [gun(3), gun(4), gun(1)], slot: 0 }); fill(me); sync(); };
  kit(me.x, me.y, me.z, src.yaw0);

  /* ── боти ── */
  function spawn(a, y, b) { let s = null; for (const q of pool) if (!q.alive && (!s || q.dieT < s.dieT)) s = q; if (!s) return false; const g = 2 + floor(random() * 5); src.R.gone(s.id); renew(s, { x: a, y, z: b, yaw: Math.atan2(me.x - a, me.z - b), guns: [gun(g), null, gunItem(1)], slot: 0, vest: 1, vestP: WEAR[1], helm: floor(random() * 3), bag: floor(random() * 3), heal: [2, 0, 0], ammo: [90, 120, 20], hp: 100 }); s.helmP = WEARH[s.helm]; born[s.id] = M.tick; count(); return true; }
  const spot = (u, d) => { const a = me.x + sin(u) * d, b = me.z + cos(u) * d, y = Y.floor(a, b, me.y + 1.2, .4); return ok(a, b, y) && Y.sees(me.x, me.y + 1.5, me.z, a, y + 1.3, b, M.doors, null) && !pool.some(q => q.alive && hypot(q.x - a, q.z - b) < .9) ? [a, y, b] : null; };
  function one() { const u = G.aim[0]; for (const d of [7, 5, 9, 4, 12, 3, 2]) for (const k of [0, .2, -.2, .45, -.45]) { const p = spot(u + k, d); if (p) return spawn(...p); } const p = ground(me.x + sin(u) * 6, me.z + cos(u) * 6); return !!p && spawn(...p); }
  function many() { const u = random() * TAU; let n = 0; for (let i = 0; i < NEAR; i++) { let p = null; for (let k = 0; k < 14 && !p; k++) p = spot(u + (i + (k % 3 - 1) * .3) / NEAR * TAU, 14 - k * .7); if (!p) p = ground(me.x + sin(u + i / NEAR * TAU) * 14, me.z + cos(u + i / NEAR * TAU) * 14); if (p && spawn(...p)) n++; } return n > 0; }

  /* ── такт: довкола кроку судді ── */
  M.step = () => {
    px = me.x; py = me.y; pz = me.z; if (me.alive) { fill(me); if (set.god || soft || set.fly) me.hp = 1000; }
    for (const s of bots()) { const h = !set.war || M.tick - born[s.id] < 3; s.human = h; if (h) { s.inp.b = s.inp.mv = 0; s.inp.yaw = Math.round((s.yaw % TAU + TAU) % TAU / TAU * 65536) & 65535; s.inp.pitch = 0; } else s.ammo[GUNS[s.guns[0] ? s.guns[0].g : 1].cal] = 90; }
    step(); if (me.alive && me.hp > 100) me.hp = me.hp > 900 || set.god ? 100 : me.hp; if (me.alive && (set.god || soft || set.fly)) me.hp = 100; if (soft && !set.fly && !me.air) soft = false;
    if (M.phase === 'over') { M.phase = 'fight'; M.result = null; for (let i = M.ev.length - 1; i >= 0; i--) if (M.ev[i][0] === 'over') M.ev.splice(i, 1); }
    if (set.fly && me.alive) { const i = me.inp, v = (i.b & 4 ? 45 : 13) * DT * [0, .3, .6, 1][i.mv >> 6], a = (i.mv & 63) / 64 * TAU, f = cos(a) * v, r = sin(a) * v, sy = sin(me.yaw), cy = cos(me.yaw), cp = cos(me.pitch), up = ((held.has('Space') ? 1 : 0) - (held.has('KeyC') ? 1 : 0)) * 9 * DT; me.x = min(990, max(10, px + f * sy * cp - r * cy)); me.z = min(990, max(10, pz + f * cy * cp + r * sy)); me.y = min(400, max(W.hAt(me.x, me.z) + .1, .1, py + f * sin(me.pitch) + up)); me.vx = me.vy = me.vz = 0; me.air = 0; me.fallY = me.y; }
  };

  /* ── панель ── */
  const box = el('div', 'adm'), guns = el('div', 'adm-g', null, box), B = {}; box.hidden = true;
  for (let g = 1; g < 7; g++) { const b = B['g' + g] = el('button', '', null, guns); el('kbd', '', g, b); el('span', '', GUNS[g].ui, b); b.onclick = () => act('g' + g); }
  for (const r of ROWS) { if (!r) { el('hr', '', null, box); continue; } const b = B[r[0]] = el('button', '', null, box); el('kbd', '', r[1], b); el('span', '', r[2], b); b.em = el('em', '', '', b); b.onclick = () => { b.blur(); act(r[0]); }; }
  let drawn = ''; function paint() { const g = gunOf(me), n = bots().length, k = [g && g.g, me.slot, set.x3, set.supp, set.war, set.god, set.fly, set.hide, n].join(); if (k === drawn) return; drawn = k; const c = g ? g.g : 0, yes = v => v ? 'вкл' : 'выкл'; for (let i = 1; i < 7; i++) B['g' + i].classList.toggle('on', i === c); B.fists.classList.toggle('on', me.slot === FIST.slot); for (const q of ['x3', 'supp', 'god', 'fly']) { B[q].em.textContent = yes(set[q]); B[q].classList.toggle('on', set[q]); } B.war.em.textContent = set.war ? 'воюют' : 'стоят'; B.war.classList.toggle('on', set.war); B.wipe.em.textContent = n || ''; B.x3.classList.toggle('no', !FITS.x3.includes(c)); B.supp.classList.toggle('no', !FITS.supp.includes(c)); box.classList.toggle('min', set.hide); }
  const say = (t, c = '') => G.hud.say(t, c, 1.6);

  function act(k) {
    if (!on) return; if (k === 'exit') return onExit(); if (k === 'map') return map(!chart); if (menu || chart) { if (!/^(x3|supp|war|god|wipe|hide)$/.test(k)) return; }
    if (k[0] === 'g' && k.length === 2) weapon(+k[1]); else if (k === 'fists') fists(); else if (k === 'one' || k === 'many') { if (!(k === 'one' ? one() : many())) say(bots().length >= POOL ? 'Больше ' + POOL + ' ботов нельзя' : 'Здесь нет места'); }
    else if (k === 'wipe') { for (const s of bots()) off(s); count(); } else { set[k] = !set[k]; if (k === 'x3' || k === 'supp') for (const q of me.guns) if (q) mod(q); if (k === 'fly') { held.clear(); soft = true; if (set.fly) say('Полёт: WASD, пробел выше, C ниже, Shift быстрее'); } }
    paint(); }
  const typing = e => /^(INPUT|TEXTAREA)$/.test(e.target.tagName || '');
  const down = e => { if (!on || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return; const c = e.code; if (set.fly && !menu && !chart && (c === 'Space' || c === 'KeyC')) { held.add(c); e.preventDefault(); e.stopImmediatePropagation(); return; } const k = KEYS[c]; if (!k) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) act(k); }, up = e => { held.delete(e.code); }, blur = () => held.clear();

  /* ── пауза й карта для перенесення ── */
  const drop = () => { if (menu) menu.remove(); if (chart) chart.remove(); menu = chart = null; };
  const play = () => { drop(); G.pause(false); G.controls.lock(); };
  function pause(title = 'Пауза') { if (menu || !on) return; drop(); G.pause(true); G.controls.unlock(); menu = el('div', 'own', null, document.body); const d = el('div', '', null, menu); el('h2', '', title, d); el('button', 'go', 'Продолжить', d).onclick = play; el('button', 'ln', 'Вид сверху', d).onclick = () => onExit(); }
  function map(v) {
    if (!v) { if (chart) play(); return; } if (!on || !me.alive) return; drop(); chart = el('div', 'own adm-m', null, document.body); G.pause(true); G.controls.unlock(); const d = el('div', '', null, chart), c = el('canvas', '', null, d), side = floor(min(innerHeight * .84, innerWidth * .6)), r = min(2, devicePixelRatio || 1); el('p', '', 'Кликни, куда перенестись', d); c.width = c.height = floor(side * r); c.style.width = c.style.height = side + 'px';
    const g = c.getContext('2d'), k = c.width / 1000, u = side / 900 * r; paintMap(g, art, c.width, c.width, { x: 500, z: 500, span: 1000 }, { me: { x: me.x, z: me.z, yaw: G.aim[0] } }, { grid: true, names: 17, px: u, big: true }); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#e5483a'; for (const s of bots()) { g.beginPath(); g.arc(s.x * k, s.z * k, 4 * u, 0, 7); g.fill(); }
    c.onclick = e => { const b = c.getBoundingClientRect(), a = (e.clientX - b.left) / b.width * 1000, q = (e.clientY - b.top) / b.height * 1000; go(a, q); play(); }; }
  function go(a, b) { let p = ground(a, b); if (!p) { const q = dry(a, b); p = q && ground(q[0], q[1]); } if (!p) return false; me.x = p[0]; me.y = p[1]; me.z = p[2]; me.vx = me.vy = me.vz = 0; me.air = 0; me.fallY = me.y; me.act = me.actT = 0; sync(); return true; }

  const cb = { onReady() { if (!G.controls.locked) pause('Кликни, чтобы играть'); }, onDead() { clearTimeout(deadT); deadT = setTimeout(() => { if (!on) return; src.yaw0 = G.aim[0]; src.pitch0 = 0; const p = ground(me.x, me.z) || [me.x, me.y, me.z]; kit(p[0], p[1], p[2], src.yaw0); G.play(src, { ...cb, onReady: null }); }, 1800); }, onMenu() { if (chart || menu) play(); else pause(); }, onLock(l, never) { if (l) { if (menu) { drop(); G.pause(false); } } else if (!chart && !menu) pause(never ? 'Кликни, чтобы играть' : undefined); } };
  let iv = 0;
  return { src, M, set, bots, act, go, get on() { return on; }, start() { on = true; document.body.append(box); document.body.classList.add('adm-on'); box.hidden = false; addEventListener('keydown', down, true); addEventListener('keyup', up, true); addEventListener('blur', blur); iv = setInterval(paint, 150); drawn = ''; paint(); G.play(src, cb); G.A.master(vol()); },
    close() { on = false; clearInterval(iv); clearTimeout(deadT); drop(); removeEventListener('keydown', down, true); removeEventListener('keyup', up, true); removeEventListener('blur', blur); box.remove(); document.body.classList.remove('adm-on'); G.pause(false); } };
}
