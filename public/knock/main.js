// «Толкучка» — прототип масової гонки на вибування (до 100 учасників разом із ботами).
// Цей файл лише склеює частини: ядро (core/: фізика, боти, сітка, автомат станів) нічого не знає про картинку,
// а картинка (view/) — про правила. Адреса: /assets/knock/index.html
//   ?n=100 — учасників; ?auto=1 — одразу матч самих ботів (фон меню, автотести); ?play=1 — одразу грати;
//   ?seed=… — той самий матч ще раз; ?touch=1 — показати сенсорні кнопки на ПК.

import { Game, ST } from './core/game.js';
import { Sim, K } from './core/sim.js';
import { race1 } from './core/levels/race1.js';
import { World } from './view/world.js';
import { Chars } from './view/chars.js';
import { Fx } from './view/fx.js';

const THREE = window.THREE, $ = id => document.getElementById(id), qs = new URLSearchParams(location.search);
const POOL = [race1];   // сюди додаються карти інших типів (survival, hunt, final)
const ME = 'me';

// ── картинка ──
const cv = $('k-cv');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.3, 900);
const world = new World(scene), chars = new Chars(scene), fx = new Fx(scene);
let low = false;
function resize() {
  renderer.setPixelRatio(low ? 1 : Math.min(devicePixelRatio || 1, 2)); renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 72 : 60; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ── інтерфейс ──
const show = (el, on = true) => el.classList.toggle('hidden', !on);
let bigT = 0;
function big(text, cls = '', sec = 1.2) { const b = $('k-big'); b.textContent = text; b.className = 'k-big ' + cls; void b.offsetWidth; bigT = sec; }
function card(sub, title, text, html) {
  $('k-card-sub').textContent = sub; $('k-card-title').textContent = title;
  if (html) $('k-card-text').innerHTML = html; else $('k-card-text').textContent = text;
  show($('k-card'));
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mmss = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ── гра ──
let meI = -1, follow = -1, followT = 0, paused = false, watching = false;
const cam = { yaw: 0, pitch: 0.34, dist: 8.5, x: 0, y: 1, z: 0, auto: 0 };
let lobbySim = null, game = null;
game = new Game({ pool: POOL, seed: +qs.get('seed') || undefined, on });

function on(e, d) {
  const sim = game && game.sim;
  if (e === 'state') {
    show($('k-lobby'), d.name === ST.LOBBY); show($('k-hud'), d.name !== ST.LOBBY);
    if (d.name === ST.LOBBY) { show($('k-card'), false); lobbyScene(); }
    if (d.name !== ST.RESULTS && d.name !== ST.VICTORY && d.name !== ST.MAP_PICK) show($('k-card'), false);
  } else if (e === 'map') {
    world.build(sim); chars.reset(sim.players);
    meI = sim.players.findIndex(p => p.id === ME); follow = meI; followT = 0; cam.yaw = 0; cam.pitch = 0.34;
    const p = sim.players[Math.max(0, meI)]; cam.x = p.x; cam.y = p.y; cam.z = p.z;
    $('k-round').textContent = d.phase.label; $('k-time').classList.remove('hot');
    const rule = d.mode === 'points' ? 'Очки за место: 10 · 7 · 5 · 4 · 3…' : d.qualify === 1 ? 'Победит тот, кто первым добежит до финиша' : `Дальше проходят первые ${d.qualify} из ${d.n}`;
    card(d.phase.label, d.map.name, rule + (d.fallback && d.phase.key !== 'r1' ? '\nКарты других режимов появятся позже — пока снова гонка' : ''));
  } else if (e === 'count') big(String(d), '', 0.9);
  else if (e === 'go') big('ВПЕРЁД!', 'ok', 0.9);
  else if (e === 'hurry') $('k-time').classList.add('hot');
  else if (e === 'results') {
    if (d.mode === 'points') {
      const rows = d.rows.slice(0, 8).map(r => `<tr class="${r.id === ME ? 'me' : ''}"><td>${r.place}.</td><td>${esc(r.name)}</td><td>+${r.add}</td><td>${r.pts}</td></tr>`).join('');
      card(d.phase.label, 'Итоги раунда', '', `<table class="k-table">${rows}</table>`);
    } else if (meI >= 0 && d.mode === 'knockout') d.passed.includes(ME) ? big(d.winner ? 'ПОБЕДА!' : 'КВАЛИФИЦИРОВАН!', 'ok sm', 3.5) : big('ВЫБЫЛ', 'bad', 3.5);
    else big('РАУНД ОКОНЧЕН', 'sm', 2.5);
  } else if (e === 'victory') {
    card('Победитель', d.name, d.id === ME ? 'Это вы! Корона ваша.' : 'Новый матч начнётся из лобби');
    const w = sim.players.find(p => p.id === d.id); if (w) { follow = w.i; cam.auto = 1; fx.confetti(w.x, w.y, w.z, 80); }
  }
}

function startMatch(play) {
  watching = !play; cam.auto = 0;
  game.start({ total: +$('k-n').value || 100, humans: play ? [{ id: ME, name: 'Вы' }] : [] });
}

// у лобі показуємо порожню трасу з повільним прольотом камери
function lobbyScene() { lobbySim = new Sim(race1); world.build(lobbySim); chars.reset([]); meI = follow = -1; }

// ── керування ──
const keys = new Set(), touch = { x: 0, y: 0, jump: false, dive: false };
addEventListener('keydown', e => {
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyP' || e.code === 'Escape') menu(!paused && game.state !== ST.LOBBY);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let drag = null;
cv.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY }; if (game.state === ST.PLAY && meI >= 0 && cv.requestPointerLock) { try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* вбудоване вікно не дає захопити мишу — лишається перетягування */ } } });
addEventListener('mouseup', () => { drag = null; });
addEventListener('mousemove', e => {
  const lock = document.pointerLockElement === cv;
  if (!lock && !drag) return;
  look(lock ? e.movementX : e.clientX - drag.x, lock ? e.movementY : e.clientY - drag.y);
  if (drag) { drag.x = e.clientX; drag.y = e.clientY; }
});
cv.addEventListener('wheel', e => { cam.dist = Math.max(5, Math.min(15, cam.dist + Math.sign(e.deltaY) * 0.8)); }, { passive: true });
function look(dx, dy) { cam.yaw -= dx * 0.0028; cam.pitch = Math.max(0.04, Math.min(1.15, cam.pitch + dy * 0.0022)); cam.auto = 0; }

// сенсорне: ліва половина екрана — джойстик, права — камера, дві кнопки
if ('ontouchstart' in window || qs.get('touch')) {
  show($('k-touch')); const st = $('k-stick'), knob = st.firstElementChild; let sid = null, sx = 0, sy = 0, cid = null, cx = 0, cy = 0;
  cv.addEventListener('touchstart', e => {
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.45 && sid === null) { sid = t.identifier; sx = t.clientX; sy = t.clientY; st.style.display = 'block'; st.style.left = sx + 'px'; st.style.top = sy + 'px'; knob.style.transform = ''; }
      else if (cid === null) { cid = t.identifier; cx = t.clientX; cy = t.clientY; }
    }
    e.preventDefault();
  }, { passive: false });
  cv.addEventListener('touchmove', e => {
    for (const t of e.changedTouches) {
      if (t.identifier === sid) {
        let dx = t.clientX - sx, dy = t.clientY - sy; const d = Math.hypot(dx, dy), m = 52; if (d > m) { dx *= m / d; dy *= m / d; }
        touch.x = dx / m; touch.y = -dy / m; knob.style.transform = `translate(${dx}px,${dy}px)`;
      } else if (t.identifier === cid) { look((t.clientX - cx) * 1.6, (t.clientY - cy) * 1.6); cx = t.clientX; cy = t.clientY; }
    }
    e.preventDefault();
  }, { passive: false });
  const end = e => { for (const t of e.changedTouches) { if (t.identifier === sid) { sid = null; touch.x = touch.y = 0; st.style.display = 'none'; } if (t.identifier === cid) cid = null; } };
  cv.addEventListener('touchend', end); cv.addEventListener('touchcancel', end);
  const hold = (el, k) => { const on = v => e => { touch[k] = v; e.preventDefault(); }; el.addEventListener('touchstart', on(true), { passive: false }); el.addEventListener('touchend', on(false)); el.addEventListener('touchcancel', on(false)); el.addEventListener('mousedown', on(true)); el.addEventListener('mouseup', on(false)); };
  hold($('k-jump'), 'jump'); hold($('k-dive'), 'dive');
}

// кнопки гравця → напрям відносно камери
function applyInput() {
  const p = game.sim && game.sim.players[meI]; if (!p) return;
  let f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) + touch.y;
  let r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + touch.x;
  const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
  p.in.mx = s * f - c * r; p.in.mz = c * f + s * r;
  p.in.jump = keys.has('Space') || touch.jump; p.in.dive = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyE') || touch.dive;
}

// ── меню ──
function menu(open) { paused = open; show($('k-menu'), open); if (open && document.exitPointerLock) document.exitPointerLock(); }
$('k-menu-btn').onclick = () => menu(true); $('k-resume').onclick = () => menu(false);
$('k-exit').onclick = () => { menu(false); game.toLobby(); };
$('k-stats').onchange = e => show($('k-dev'), e.target.checked);
$('k-lowres').onchange = e => { low = e.target.checked; resize(); };
$('k-n').oninput = e => { $('k-n-val').textContent = e.target.value; };
$('k-play').onclick = () => startMatch(true); $('k-watch').onclick = () => startMatch(false);
if (qs.get('n')) { $('k-n').value = qs.get('n'); $('k-n-val').textContent = $('k-n').value; }

// ── події фізики → ефекти (лише для свого гравця й найближчих до камери) ──
let nearR2 = 400;
function effects(sim) {
  for (const e of sim.ev) {
    const c = chars.c[e.i], near = e.i === follow || (c && c.d2 < nearR2);
    if (e.k === 'land') { chars.land(e.i, e.v); if (near && e.v > 6) fx.dust(e.x, e.y, e.z, 5, 1.6); }
    else if (e.k === 'thud') { if (near) fx.dust(e.x, e.y, e.z, 6, 2.4); }
    else if (e.k === 'hit') { if (near) fx.burst(e.x, e.y, e.z, 8, 5, [0xffffff, 0xffd43b, 0xff6b6b]); }
    else if (e.k === 'boing') { world.boing(e.x, e.z); if (near) fx.dust(e.x, e.y, e.z, 4, 2.5); }
    else if (e.k === 'ram') world.ram(e.s);
    else if (e.k === 'gate') { if (!c || c.d2 < 70 * 70) fx.burst(e.x, e.y, e.z, 22, 7, [0xffffff, e.s.hp0 <= 8 ? 0xa6f03c : e.s.hp0 <= 16 ? 0xb46bff : 0xff4d5e], 0.3); }
    else if (e.k === 'fin') {
      if (!c || c.d2 < 60 * 60) fx.confetti(0, sim.L.finishY, sim.L.finishZ, e.v === 1 ? 60 : 10);
      if (e.i === meI) big('ФИНИШ · ' + e.v + ' место', 'ok sm', 2.5);
    }
  }
  sim.ev.length = 0;
}

// за ким дивимось, коли самі не граємо (або вже фінішували чи вилетіли): лідер серед тих, хто ще біжить
function pickFollow(sim, dt) {
  const me = sim.players[meI];
  if (me && !me.done) { follow = meI; return; }
  if (game.state === ST.VICTORY) return;
  followT -= dt; const cur = sim.players[follow];
  if (cur && !cur.done && followT > 0) return;
  let best = null; for (const p of sim.players) if (!p.done && (!best || p.z > best.z)) best = p;
  if (!best) best = me || sim.players[0];
  if (best && (!cur || cur.done || best.z > cur.z + 5 || cur === me)) { follow = best.i; cam.auto = 0; }
  followT = 1.5;
}

// ── кадр ──
let last = performance.now(), fN = 0, fT = 0, fps = 0, ms = 0, hudN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; const t0 = performance.now(), time = now / 1000;
  if (!paused) { applyInput(); game.update(dt); }
  const sim = game.sim, lobby = game.state === ST.LOBBY;
  if (lobby && lobbySim) {
    const z = 20 + ((time * 9) % 190); camera.position.set(Math.sin(time * 0.2) * 16, 13, z - 22); camera.lookAt(0, 0, z + 12);
    world.update(lobbySim, time, dt); chars.update(lobbySim, 1, dt, camera.position, -1, time);
  } else if (sim) {
    const playing = game.state === ST.PLAY && !paused, alpha = playing ? game.acc / K.DT : 1;
    effects(sim); pickFollow(sim, dt);
    const p = sim.players[follow];
    if (p) {
      const x = p.lx + (p.x - p.lx) * alpha, y = Math.max(p.ly + (p.y - p.ly) * alpha, sim.L.killY + 3), z = p.lz + (p.z - p.lz) * alpha;
      const a = Math.min(1, dt * 11); cam.x += (x - cam.x) * a; cam.z += (z - cam.z) * a; cam.y += (y - cam.y) * Math.min(1, dt * 6);
      if (Math.hypot(x - cam.x, z - cam.z) > 12) { cam.x = x; cam.y = y; cam.z = z; }
      if (cam.auto) cam.yaw = Math.PI + time * 0.25;                          // переможця показуємо з усіх боків
      else if (follow !== meI) cam.yaw += (0 - cam.yaw) * Math.min(1, dt * 3);   // у режимі глядача камера дивиться вздовж траси
    }
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    camera.position.set(cam.x - Math.sin(cam.yaw) * cp * cam.dist, cam.y + 1.3 + sp * cam.dist, cam.z - Math.cos(cam.yaw) * cp * cam.dist);
    camera.lookAt(cam.x, cam.y + 1.2, cam.z);
    world.update(sim, sim.t - (playing ? (1 - alpha) * K.DT : 0), dt);
    chars.setGhost(game.state === ST.COUNTDOWN || (game.state === ST.PLAY && sim.soft() < 0.5));
    chars.update(sim, alpha, dt, camera.position, meI, time);
    if (++hudN % 6 === 0) {
      $('k-pass').textContent = (game.match.mode === 'points' ? 'Финишировали: ' : 'Прошло: ') + sim.nFin + ' / ' + sim.qualify;
      $('k-time').textContent = mmss(sim.time - sim.t);
      const f = sim.players[follow]; show($('k-spect'), follow !== meI && !!f); if (f && follow !== meI) $('k-spect').textContent = 'Наблюдение: ' + f.name;
      const d = chars.c.map(c => c.d2 || 0).sort((a, b) => a - b); nearR2 = d[Math.min(8, d.length - 1)] || 400;
    }
  }
  world.sky.position.copy(camera.position);
  fx.update(dt);
  if (bigT > 0) { bigT -= dt; if (bigT <= 0) show($('k-big'), false); }
  renderer.render(scene, camera);
  ms += (performance.now() - t0 - ms) * 0.05; fN++; fT += dt;
  if (fT >= 0.5) {
    fps = fN / fT; fN = 0; fT = 0; const i = renderer.info.render;
    stats.fps = Math.round(fps); stats.frameMs = +ms.toFixed(2); stats.simMs = +game.simMs.toFixed(3); stats.calls = i.calls; stats.tris = i.triangles; stats.bodies = sim ? sim.players.length : 0;
    $('k-dev').textContent = `${stats.fps} кадр/с · кадр ${stats.frameMs} мс · физика ${stats.simMs} мс\nтел ${stats.bodies} · вызовов ${stats.calls} · треуг. ${(stats.tris / 1000).toFixed(0)}k`;
  }
}
const stats = {};
// прихована вкладка не малює кадри — матч усе одно має йти (панель стрімера, автотести)
setInterval(() => { if (document.hidden && !paused) { last = performance.now(); game.update(0.1); if (game.sim) game.sim.ev.length = 0; } }, 100);

window.KN = { game, stats, start: startMatch, cam, get sim() { return game.sim; } };
if (qs.get('auto')) startMatch(false); else if (qs.get('play')) startMatch(true);
requestAnimationFrame(frame);
