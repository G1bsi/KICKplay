/* ══════════════════════════════════════════════════════════════
   run-page.js — «Забег», сторінка гравця /play?c=<канал> (те саме посилання, що й фінал Батл Рояля; /run?c= теж працює).
   Свій пінгвін рахується тут (60 кроків/с), перешкоди — з годинника сервера, тож у всіх однакові.
   Позицію шлемо 10 разів/с; фініш і падіння — повідомленням панелі стрімера, вона веде гру.
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
const C = RUN, EV = C.EV, $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TOUCH = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (TOUCH) document.body.classList.add('touch');
const ROOM = new URLSearchParams(location.search).get('c') || 'main', TOK = 'run_tok_' + ROOM;
const ON_PLAY = /^\/play\/?$/.test(location.pathname);   // зайшли за спільним посиланням /play?c=
const sfx = (n, v, r) => { try { if (window.KPS) KPS.play(n, v == null ? 0.6 : v, r || 1); } catch (e) { /* без звуку */ } };

// ── стан ──
const G = { me: null, nicks: new Map(), mode: 'conn', round: null, L: null, lobbyL: C.build('lobby'), p: null, active: false, done: false, out: false, st: null,
  spec: 0, camYaw: 0, camPitch: 0.32, camDist: 7, lastSend: 0, lastBuf: null, acc: 0, jump: false, slide: false, cd: null, msgT: 0, open: false };
const view = new RunView($('rv'), { touch: TOUCH, cap: 700 });
function size() { view.resize(innerWidth, innerHeight); }
addEventListener('resize', size); size();
view.setLevel(G.lobbyL);

function show(id) { for (const s of ['scr-code', 'scr-closed']) $(s).classList.toggle('hidden', s !== id); }
function nickOf(id) { return G.nicks.get(id) || '…'; }
function setNick(id, n) { G.nicks.set(id, { nick: n, col: RunView.color(n), css: RunView.css(n) }); }
function msg(cls, big, small, ms) { const e = $('h-msg'); e.className = 'h-msg ' + (cls || ''); e.innerHTML = big ? '<b>' + esc(big) + '</b>' + (small ? '<span>' + esc(small) + '</span>' : '') : ''; G.msgT = ms ? performance.now() + ms : 0; }
function title(L, keep) { const e = $('h-title'); e.querySelector('b').textContent = L.title; e.querySelector('span').textContent = L.hint || ''; e.classList.remove('fade'); clearTimeout(G.titleT); if (!keep) G.titleT = setTimeout(() => e.classList.add('fade'), 7000); }

// ── мережа ──
const net = new RunNet({
  hello: () => ({ t: 'hello', role: 'player', token: localStorage.getItem(TOK) || '' }),
  open: () => $('r-conn').classList.add('hidden'),
  close: code => { $('r-conn').classList.remove('hidden'); if (code === 4001) { $('r-conn').innerHTML = 'игра открыта в другой вкладке'; } },
  msg: onMsg,
});
function onMsg(m) {
  switch (m.t) {
    case 'closed': G.open = false; G.mode = 'closed'; show('scr-closed'); $('hud').classList.add('hidden'); endRound(); if (ON_PLAY) setTimeout(() => location.reload(), 1500); break;   // забіг закрили — за цим посиланням знову фінал Батл Рояля
    case 'open': break;   // далі прийде code або bound
    case 'full': show('scr-code'); $('r-code').textContent = '—'; $('r-denied').textContent = 'Слишком много игроков — попробуй чуть позже'; $('r-denied').classList.remove('hidden'); break;
    case 'code': G.open = true; G.mode = 'code'; $('r-code').textContent = '!' + m.code; show('scr-code'); devButtons(m.code); break;
    case 'denied': $('r-denied').textContent = m.only ? 'Сейчас играют только зрители ' + (m.only === 'yt' ? 'YouTube' : 'Kick') : 'Ник ' + m.nick + ' не может участвовать'; $('r-denied').classList.remove('hidden'); break;
    case 'bound': {
      G.open = true; G.me = { id: m.id, nick: m.nick }; net.o.me = m.id; localStorage.setItem(TOK, m.token || '');
      setNick(m.id, m.nick); for (const [id, n] of m.list || []) setNick(id, n); for (const [id, n] of m.bots || []) setNick(id, n);
      $('r-who').innerHTML = '<i style="background:' + RunView.css(m.nick) + '"></i>' + esc(m.nick); $('r-who').classList.remove('hidden');
      show(null); $('hud').classList.remove('hidden'); if (TOUCH) $('tc').classList.remove('hidden');
      if (m.round && (m.win || net.now() < m.round.at + (C.build(m.round.lvl, m.round.seed, m.round.n).time + 20) * 1000)) { startRound(m.round, m.st); if (m.win) onWin(m.win); } else toLobby();
      break;
    }
    case 'add': setNick(m.id, m.nick); break;
    case 'bots': for (const [id, n] of m.list || []) setNick(id, n); break;
    case 'lobby': toLobby(); break;
    case 'round': startRound(m, null); break;
    case 'st': if (G.round && m.r === G.round.r) { G.st = m; hudSt(); } break;
    case 'out': if (G.round && G.active) { goOut(m.why || 'Время вышло'); } break;
    case 'res': onRes(m); break;
    case 'win': onWin(m); break;
    default:
  }
}
// локальне превʼю: чату немає — кнопки імітують повідомлення з кодом
function devButtons(code) {
  const el = $('r-dev'); el.innerHTML = '';
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
  el.innerHTML = 'ТЕСТ (только локально): ' + ['Бегун', 'Прыгун', 'Шустрик'].map(n => '<button type="button" data-n="' + n + '">Войти как ' + n + '</button>').join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => fetch('/api/mock/bind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, nick: b.dataset.n + (Math.random() * 90 + 10 | 0) }) }));
}

// ── раунди ──
function spawnAt(L, i, n) { const s = L.spawn(i, n); G.p = C.player(s.x, s.y + 0.02, s.z, L.kind === 'race' ? 0 : Math.atan2(-s.x, -s.z)); G.camYaw = G.p.yaw; }
function toLobby() {
  endRound(); G.freezeT = null; G.mode = 'lobby'; G.L = G.lobbyL; view.setLevel(G.L); spawnAt(G.L, (Math.random() * 30) | 0, 30); G.active = true; G.done = G.out = false;
  title({ title: 'Разминка', hint: 'Ждём, пока стример начнёт забег. Побегай и привыкни к управлению' }, true); $('h-st').innerHTML = ''; $('h-time').textContent = ''; msg(''); spec(false);
}
function endRound() { G.round = null; G.st = null; G.cd = null; $('h-count').textContent = ''; }
function startRound(r, st) {
  G.round = r; G.st = st; G.mode = 'round'; G.freezeT = null; G.L = C.build(r.lvl, r.seed, r.n); view.setLevel(G.L); title(G.L);
  const i = G.me ? r.ids.indexOf(G.me.id) : -1; G.done = G.out = false; msg('');
  if (i >= 0) { spawnAt(G.L, i, r.ids.length); G.active = true; spec(false); }
  else { G.active = false; G.p = null; spec(true); msg('', 'Ты зритель', G.me && r.r > 1 ? 'Дождись следующей игры' : 'Опоздал к старту — следующая игра скоро', 6000); }
  if (st) { const t = (net.now() - r.at) / 1000; if (i >= 0 && t > 2) { if (st.done && st.done.includes(G.me.id)) finish(true); else if (st.out && st.out.includes(G.me.id)) goOut(); } }
  hudSt();
}
function hudSt() {
  const r = G.round, s = G.st || {}, el = $('h-st'); if (!r) { el.innerHTML = ''; return; }
  const total = r.ids.length, done = (s.done || []).length, out = (s.out || []).length;
  el.innerHTML = G.L.kind === 'race' ? '<div>Прошли <em>' + done + '</em> / ' + r.need + '</div>' : '<div>В игре <em>' + (total - out) + '</em> / ' + total + '</div>' + (r.need > 1 ? '<div>Пройдут ' + r.need + '</div>' : '');
}
function finish(quiet) { if (G.done) return; G.done = true; G.active = false; sendPos(true); if (!quiet) { net.send({ t: 'fin', r: G.round.r }); sfx('dnd-good', 0.7); msg('ok', 'ПРОШЁЛ!', 'Ждём остальных', 0); } else msg('ok', 'ПРОШЁЛ!', '', 4000); spec(true); }
function goOut(why) { if (G.out || !G.round) return; G.out = true; G.active = false; sendPos(true); if (why == null) net.send({ t: 'out', r: G.round.r }); sfx('dnd-bad', 0.6); msg('bad', 'ВЫБЫЛ', why || 'Смотри, кто дойдёт до конца', 5000); spec(true); }
function onRes(m) {
  if (!G.me || !G.round || m.r !== G.round.r) return;
  const inR = G.round.ids.includes(G.me.id), q = (m.q || []).includes(G.me.id);
  if (!inR) return;
  if (m.next) msg(q ? 'ok' : 'bad', q ? 'ТЫ ДАЛЬШЕ' : 'ВЫБЫЛ', q ? 'Следующий раунд: ' + m.nextTitle : 'Смотри, кто победит', 6000);
  else if (!q) msg('bad', 'ВЫБЫЛ', '', 5000);
  G.active = false; spec(true);
}
function onWin(m) {
  const me = G.me && m.id === G.me.id; G.active = false; if (G.round) G.freezeT = (net.now() - G.round.at) / 1000;
  msg(me ? 'win' : '', me ? 'ПОБЕДА!' : 'Победитель', me ? 'Ты забираешь приз' : m.nick, 0); sfx(me ? 'br-win' : 'dnd-good', 0.7);
  spec(true, m.id);
}

// ── спостереження ──
function spec(on, focusId) { G.specOn = on; $('h-spec').classList.toggle('hidden', !on); if (focusId) G.specId = focusId; }
function specList() {
  const a = []; for (const p of net.peers.values()) if (!p.gone && p.st !== C.ST.OUT && (!G.round || G.round.ids.includes(p.id))) a.push(p);
  if (G.L && G.L.kind === 'race') a.sort((x, y) => y.z - x.z); else a.sort((x, y) => x.id - y.id);
  return a;
}
$('h-spec').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const a = specList(); if (!a.length) return; let i = a.findIndex(p => p.id === G.specId); i = (i + +b.dataset.d + a.length) % a.length; G.specId = a[i].id; G.specPin = performance.now() + 15000; });

// ── керування ──
const K = {};
addEventListener('keydown', e => { if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; } K[e.code] = true; if (e.code === 'Space') { G.jump = true; e.preventDefault(); } if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') G.slide = true; if (e.code === 'KeyQ' || e.code === 'KeyR') { const b = $('h-spec').querySelector('[data-d="' + (e.code === 'KeyQ' ? -1 : 1) + '"]'); if (G.specOn) b.click(); } });
addEventListener('keyup', e => { K[e.code] = false; });
addEventListener('blur', () => { for (const k in K) K[k] = false; });
const cv = $('rv');
if (!TOUCH) {
  cv.addEventListener('mousedown', e => { if (document.pointerLockElement !== cv) { try { cv.requestPointerLock(); } catch (x) { /* ок */ } } else if (e.button === 0) G.slide = true; });
  addEventListener('mousemove', e => { if (document.pointerLockElement === cv) look(e.movementX, e.movementY, 0.0026); else if (e.buttons & 2) look(e.movementX, e.movementY, 0.004); });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('wheel', e => { G.camDist = C.clamp(G.camDist + Math.sign(e.deltaY) * 0.8, 4, 14); }, { passive: true });
}
function look(dx, dy, k) { G.camYaw -= dx * k; G.camPitch = C.clamp(G.camPitch + dy * k, -0.15, 1.15); }
// тач: ліва половина — стік (де торкнувся, там і центр), права — камера
const T = { stick: null, sx: 0, sy: 0, mx: 0, my: 0, look: null, lx: 0, ly: 0 };
if (TOUCH) {
  const st = $('tc-stick'), knob = st.querySelector('i');
  addEventListener('touchstart', e => { for (const t of e.changedTouches) { if (t.target.closest && t.target.closest('.tc-b, .h-spec, .r-scr')) continue; if (t.clientX < innerWidth * 0.45 && T.stick == null) { T.stick = t.identifier; T.sx = t.clientX; T.sy = t.clientY; T.mx = T.my = 0; st.style.left = T.sx + 'px'; st.style.top = T.sy + 'px'; st.classList.add('on'); } else if (T.look == null) { T.look = t.identifier; T.lx = t.clientX; T.ly = t.clientY; } } }, { passive: true });
  addEventListener('touchmove', e => { for (const t of e.changedTouches) { if (t.identifier === T.stick) { let dx = t.clientX - T.sx, dy = t.clientY - T.sy; const l = Math.hypot(dx, dy), R = 50; if (l > R) { dx *= R / l; dy *= R / l; } T.mx = dx / R; T.my = dy / R; knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; } else if (t.identifier === T.look) { look((t.clientX - T.lx) * 1.4, (t.clientY - T.ly) * 1.1, 0.006); T.lx = t.clientX; T.ly = t.clientY; } } }, { passive: true });
  const end = e => { for (const t of e.changedTouches) { if (t.identifier === T.stick) { T.stick = null; T.mx = T.my = 0; st.classList.remove('on'); knob.style.transform = ''; } if (t.identifier === T.look) T.look = null; } };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
  const btn = (id, f) => $(id).addEventListener('touchstart', e => { e.preventDefault(); f(); }, { passive: false });
  btn('tc-jump', () => { G.jump = true; }); btn('tc-slide', () => { G.slide = true; });
}
function input() {
  let f = 0, s = 0;
  if (K.KeyW || K.ArrowUp) f += 1; if (K.KeyS || K.ArrowDown) f -= 1; if (K.KeyD || K.ArrowRight) s += 1; if (K.KeyA || K.ArrowLeft) s -= 1;
  if (T.stick != null) { f = -T.my; s = T.mx; const l = Math.hypot(f, s); if (l < 0.18) f = s = 0; }
  const cy = G.camYaw, sn = Math.sin(cy), cs = Math.cos(cy);
  // камера дивиться вздовж (sin, cos); праворуч на екрані — (−cos, sin)
  return { mx: f * sn - s * cs, mz: f * cs + s * sn };
}

// ── позиція на сервер ──
function sendPos(force) {
  const now = performance.now(); if (!G.p) return;
  const st = G.active ? G.p.st : C.ST.OUT, b = RunNet.enc(G.p, st), u = new Uint8Array(b);
  const same = G.lastBuf && u.every((v, i) => v === G.lastBuf[i]);
  if (!force && (now - G.lastSend < 100 || (same && now - G.lastSend < 1000))) return;
  G.lastSend = now; G.lastBuf = u; net.send(b);
}

// ── кадр ──
const DT = 1 / 60; let last = performance.now(), fpsT = 0, fpsN = 0, slowS = 0, Q = 0;
const near = [];
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  // якість: стабільно повільно — менша роздільність і без тіней
  fpsN++; fpsT += dt; if (fpsT > 2) { const fps = fpsN / fpsT; fpsN = 0; fpsT = 0; if (fps < 38 && Q < 3) { if (++slowS >= 2) { Q++; slowS = 0; view.quality(Q); } } else slowS = 0; }
  const srv = net.now(), L = G.L || G.lobbyL;
  const t = G.freezeT != null ? G.freezeT : G.round ? (srv - G.round.at) / 1000 : (srv % 600000) / 1000;
  // відлік
  if (G.round) {
    const c = Math.ceil(-t);
    if (t < 0 && c <= 3 && c !== G.cd) { G.cd = c; const e = $('h-count'); e.textContent = c; e.className = 'h-count pop'; sfx('br-beep', 0.5); }
    else if (t >= 0 && G.cd !== 0 && G.cd != null) { G.cd = 0; const e = $('h-count'); e.textContent = 'ВПЕРЁД!'; e.className = 'h-count go pop'; e.style.fontSize = 'min(14vw, 110px)'; sfx('br-go', 0.6); setTimeout(() => { if (G.cd === 0) e.textContent = ''; }, 1000); }
    const left = Math.max(0, Math.ceil(L.time - Math.max(0, t))); $('h-time').textContent = t > -10 && L.time < 1e8 ? (left / 60 | 0) + ':' + String(left % 60).padStart(2, '0') : '';
  }
  if (G.msgT && now > G.msgT) msg('');
  // свій пінгвін
  if (G.active && G.p) {
    G.acc += dt; const I = t < 0 ? { mx: 0, mz: 0 } : input();
    near.length = 0; for (const q of net.peers.values()) if (!q.gone && q.st !== C.ST.OUT && Math.abs(q.x - G.p.x) < 1.2 && Math.abs(q.z - G.p.z) < 1.2) near.push(q);
    while (G.acc >= DT) {
      G.acc -= DT; const st = t - G.acc;
      I.jump = G.jump && t >= 0; I.slide = G.slide && t >= 0; G.jump = G.slide = false;
      C.step(G.p, I, DT, st, L, near);
      const ev = G.p.ev;
      if (ev & EV.JUMP) sfx('br-jland', 0.25, 1.5);
      if (ev & EV.LAND) sfx('br-jland', 0.35);
      if (ev & EV.HIT) sfx('br-hit', 0.45);
      if (ev & EV.PAD) sfx('pl-pop', 0.5);
      if (ev & EV.FALL) {
        view.splash(G.p.x, G.p.z); sfx('pl-drop', 0.55);
        if (!G.round || L.kind === 'race') { C.respawn(G.p, L); if (G.round) G.camYaw = 0; }
        else { goOut(); break; }
      }
      if (ev & EV.FIN && G.round && L.kind === 'race') { finish(); break; }
    }
    // натискання НЕ скидаємо тут: на моніторі 144–240 Гц у більшості кадрів кроку фізики немає,
    // і стрибок губився. Його забирає найближчий крок (рядок з I.jump вище)
    sendPos(false);
  } else { G.acc = 0; G.jump = G.slide = false; }
  net.smooth(dt);
  view.frame(t, dt);
  // натовп: я + інші
  const list = [];
  if (G.p && G.active) list.push({ x: G.p.x, y: G.p.y, z: G.p.z, yaw: G.p.yaw, st: G.p.st, col: G.nicks.get(G.me.id) ? G.nicks.get(G.me.id).col : RunView.color('me'), ph: 0, id: G.me.id });
  for (const p of net.peers.values()) { if (p.gone || p.st === C.ST.OUT) continue; if (G.round && !G.round.ids.includes(p.id)) continue; const n = G.nicks.get(p.id); p.col = n ? n.col : p.col || RunView.color(String(p.id)); list.push(p); }
  view.crowd(list);
  camera(dt, list);
  view.render(G.camT);
  labels(list);
}
// камера: за своїм пінгвіном або за тим, на кого дивимось
const cam = { x: 0, y: 3, z: -8 }, camT = { x: 0, y: 0, z: 0 };
G.camT = camT;
function camera(dt, list) {
  let f = null;
  if (G.active && G.p) f = G.p;
  else {
    const a = specList(); let p = a.find(q => q.id === G.specId);
    if (!p || (G.L && G.L.kind === 'race' && !(G.specPin > performance.now()) && a[0] && a[0] !== p && a[0].z > p.z + 8)) p = a[0];
    if (p) { G.specId = p.id; f = p; }
    const sp = $('h-spec').querySelector('span'); sp.textContent = p ? nickOf(p.id).nick || '…' : 'никого нет';
  }
  const k = 1 - Math.exp(-dt * 8);
  if (f) { camT.x += (f.x - camT.x) * k; camT.y += (f.y - camT.y) * k; camT.z += (f.z - camT.z) * k; }
  if (!G.active && f && !TOUCH && document.pointerLockElement !== cv) G.camYaw += C.wrap((f.yaw || 0) - G.camYaw) * (1 - Math.exp(-dt * 1.2));
  const d = G.camDist * (innerWidth < innerHeight ? 1.3 : 1), cp = Math.cos(G.camPitch), sp = Math.sin(G.camPitch);
  const tx = camT.x - Math.sin(G.camYaw) * d * cp, ty = camT.y + 1.2 + d * sp, tz = camT.z - Math.cos(G.camYaw) * d * cp;
  const kc = 1 - Math.exp(-dt * 14); cam.x += (tx - cam.x) * kc; cam.y += (ty - cam.y) * kc; cam.z += (tz - cam.z) * kc;
  if (cam.y < C.WATER + 0.6) cam.y = C.WATER + 0.6;
  view.camera.position.set(cam.x, cam.y, cam.z); view.camera.lookAt(camT.x, camT.y + 1.1, camT.z);
}
// ніки над головами: найближчі до камери, не більше 14
const LB = [], lbBox = $('labels');
function labels(list) {
  const W = innerWidth, H = innerHeight, cx = view.camera.position.x, cz = view.camera.position.z;
  const a = list.filter(p => G.nicks.has(p.id) && (!G.me || p.id !== G.me.id)).map(p => [(p.x - cx) ** 2 + (p.z - cz) ** 2, p]).sort((x, y) => x[0] - y[0]).slice(0, 14);
  let i = 0;
  for (const [d2, p] of a) {
    if (d2 > 2500) break;
    const s = view.project(p.x, p.y + 1.75, p.z, W, H); if (!s || s[0] < -50 || s[0] > W + 50 || s[1] < -20 || s[1] > H + 20) continue;
    let e = LB[i]; if (!e) { e = LB[i] = document.createElement('div'); e.className = 'lb'; lbBox.appendChild(e); }
    const n = G.nicks.get(p.id); if (e._n !== n.nick) { e._n = n.nick; e.textContent = n.nick; e.style.color = n.css; }
    e.style.display = ''; e.style.transform = 'translate(' + s[0].toFixed(0) + 'px,' + s[1].toFixed(0) + 'px) translate(-50%,-100%)'; i++;
  }
  for (; i < LB.length; i++) LB[i].style.display = 'none';
}
if (!localStorage.getItem(TOK)) show('scr-closed');
requestAnimationFrame(frame);
window.__run = { G, net, view };   // для перевірок у браузері
})();
