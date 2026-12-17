/* ══════════════════════════════════════════════════════════════
   run-host.js — «Забег» у панелі стрімера: відкриває забіг для всіх глядачів (/run?c=<канал>), веде раунди
   (забіг → тонкий лід → фінал), вирішує, хто пройшов, і показує гру для стріму. Тестові боти рахуються тут же.
   Переможець іде в addWinner, лише якщо це жива людина (не бот).
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
// ПОКИ ПРИХОВАНО НА САЙТІ: плитка режиму є лише на локалці. Щоб відкрити всім — прибрати перевірку IR_LOCAL у наступному рядку.
const IR_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
if (IR_LOCAL && typeof GAME_MODES !== 'undefined' && !GAME_MODES.find(m => m.id === 'icerun')) GAME_MODES.push({ id: 'icerun', icon: '🏃', label: 'Забег' });
const C = RUN, EV = C.EV, BOT_ID = 10000, DT = 1 / 60;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sfx = (n, v, r) => { try { if (window.KPS) KPS.play(n, v == null ? 0.6 : v, r || 1); } catch (e) { /* без звуку */ } };
const BOT_NAMES = ['Шустрик', 'Попрыгун', 'Колобок', 'Пончик', 'Зефирка', 'Ракета', 'Мармелад', 'Тапок', 'Батут', 'Кузнечик', 'Пружинка', 'Бублик', 'Карамель', 'Вжух', 'Кекс', 'Носок', 'Фантик', 'Желейка', 'Леденец', 'Шарик'];

let H = null, V = null, raf = 0;
function ensureDom() {
  if ($('run-overlay')) return;
  const o = document.createElement('div'); o.id = 'run-overlay'; o.className = 'ir-overlay';
  o.innerHTML = '<canvas id="ir-cv"></canvas><div id="ir-labels" class="ir-labels"></div>'
    + '<button class="ir-close" type="button" title="Закрыть" onclick="closeIcerunOverlay()">✕</button>'
    + '<div id="ir-title" class="ir-title"><b>Забег</b><span>Разминка — ждём игроков</span></div>'
    + '<div id="ir-stat" class="ir-stat"></div><div id="ir-count" class="ir-count"></div><div id="ir-toast" class="ir-toast"></div>'
    + '<div class="ir-side"><div class="ir-box" id="ir-join"><h4>Вход для зрителей</h4><div id="ir-link" class="ir-link">…</div><div class="ir-hint">Зритель открывает ссылку и пишет в чат код со страницы. <span id="ir-who">Играть может любой.</span></div></div>'
    + '<div class="ir-box ir-list"><h4><span id="ir-lh">Игроки</span><span id="ir-n">0</span></h4><div id="ir-rows"></div></div></div>'
    + '<div class="ir-bar" id="ir-bar"></div>'
    + '<div id="ir-res" class="ir-res"><div class="card"><div class="k" id="ir-rk"></div><div class="v" id="ir-rv"></div><div class="s" id="ir-rs"></div><div class="b" id="ir-rb"></div></div></div>';
  document.body.appendChild(o);
  $('ir-rows').addEventListener('click', e => { const r = e.target.closest('.row'); if (r && H) { H.camId = +r.dataset.id; H.camMode = 'one'; bar(); } });
}

// ── старт / закриття ──
function startIcerun() {
  ensureDom();
  const ov = $('run-overlay');
  if (!V) { V = new RunView($('ir-cv'), { cap: 700 }); addEventListener('resize', () => { if (V && ov.classList.contains('visible')) V.resize(ov.clientWidth, ov.clientHeight); }); }
  ov.classList.add('visible'); V.resize(ov.clientWidth, ov.clientHeight);
  $('ir-who').textContent = KPDuo.only() ? 'Играют только зрители' + KPDuo.suffix() + '.' : 'Играть может любой.';
  if (!H) {
    H = { players: new Map(), bots: [], room: null, stage: 'lobby', r: 0, round: null, L: C.build('lobby'), ids: [], plan: [], k: 0, done: [], out: new Set(), gone: new Map(), outAt: new Map(),
      camMode: 'auto', camId: 0, lastBots: 0, lastSt: 0, stDirty: false, announced: false, endAt: 0, cd: null, rnd: C.rng(Date.now() & 0xffffff) };
    H.net = new RunNet({ hello: () => ({ t: 'hello', role: 'host' }), msg: onMsg, open: () => H && H.net.send({ t: 'open', only: KPDuo.only() }), close: code => { if (code === 4003) toast('Нет доступа', 'Войди в панель заново', 6000); } });
    H.net.o.me = -1;
  }
  V.setLevel(H.L); toLobby(true);
  if (typeof phase !== 'undefined') phase = 'idle';
  if (!raf) raf = requestAnimationFrame(frame);
}
function closeIcerunOverlay() {
  if (H) { try { H.net.send({ t: 'close' }); } catch (e) { /* ок */ } H.net.close(); clearTimeout(H.nextT); H = null; }
  const ov = $('run-overlay'); if (ov) ov.classList.remove('visible');
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  if (typeof phase !== 'undefined' && typeof gameMode !== 'undefined' && gameMode === 'icerun') phase = 'idle';
}
const link = () => location.origin + '/play?c=' + encodeURIComponent(H.room || 'main');   // те саме посилання, що й фінал Батл Рояля
function announce() {
  if (!H || !H.room) return;
  fetch('/api/royale/announce', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '🏃 Забег для всех зрителей! Заходи: ' + link() + ' — и напиши в чат код со страницы' }) })
    .then(r => r.json()).then(j => toast(j && j.bot ? 'Ссылка в чате' : 'Скопируй ссылку', j && j.bot ? '' : 'бот чата не подключён — вставь ссылку сам', 3500)).catch(() => {});
}

// ── мережа ──
function onMsg(m) {
  if (!H) return;
  switch (m.t) {
    case 'hosted': H.room = m.room; H.players.clear(); for (const [id, n] of m.list || []) H.players.set(id, n); $('ir-link').textContent = link(); if (!H.announced) { H.announced = true; announce(); } sendBots(); rows();
      if (H.stage === 'lobby') H.net.send({ t: 'lobby' });   // панель перезавантажили посеред гри — гравців назад у розминку
      else if (H.round) H.net.send(H.round);
      break;
    case 'add': H.players.set(m.id, m.nick); H.gone.delete(m.id); rows(); if (H.stage === 'lobby') bar(); break;
    case 'left': if (H.stage === 'lobby') H.players.delete(m.id); else H.gone.set(m.id, performance.now()); rows(); if (H.stage === 'lobby') bar(); break;
    case 'fin': onFin(m.id, m.r); break;
    case 'out': onOut(m.id, m.r); break;
    default:
  }
}
function sendBots() { if (H) H.net.send({ t: 'bots', list: H.bots.map(b => [b.id, b.nick]) }); }
function addBots(n) {
  for (let i = 0; i < n && H.bots.length < 120; i++) {
    const id = BOT_ID + H.bots.length + 1, nick = BOT_NAMES[H.bots.length % BOT_NAMES.length] + (H.bots.length >= BOT_NAMES.length ? ' ' + (1 + (H.bots.length / BOT_NAMES.length | 0)) : '');
    const b = { id, nick, bot: true, p: null, b: {}, col: RunView.color(nick) }; H.bots.push(b); spawnBot(b, H.bots.length - 1, 40);
  }
  sendBots(); rows(); bar();
}
function spawnBot(b, i, n) { const s = H.L.spawn(i, n); b.p = C.player(s.x, s.y + 0.02, s.z, H.L.kind === 'race' ? 0 : Math.atan2(-s.x, -s.z)); b.b = {}; }
const nick = id => id >= BOT_ID ? (H.bots.find(b => b.id === id) || {}).nick || 'бот' : H.players.get(id) || '…';

// ── хід гри ──
function toLobby(first) {
  clearTimeout(H.nextT); H.freezeT = null; H.stage = 'lobby'; H.round = null; H.L = C.build('lobby'); V.setLevel(H.L); H.done = []; H.out = new Set(); H.ids = [];
  H.bots.forEach((b, i) => spawnBot(b, i, 40));
  if (!first) H.net.send({ t: 'lobby' });
  for (const id of [...H.players.keys()]) if (H.gone.has(id)) { H.players.delete(id); H.gone.delete(id); }
  title('Забег', 'Разминка — зрители заходят по ссылке'); $('ir-stat').innerHTML = ''; $('ir-res').classList.remove('show'); $('ir-join').style.display = '';
  if (typeof phase !== 'undefined') phase = 'idle';
  rows(); bar();
}
function begin() {
  const ids = [...H.players.keys()].filter(id => !H.gone.has(id)).concat(H.bots.map(b => b.id));
  if (!ids.length) return;
  H.plan = C.plan(ids.length); H.k = 0; H.ids = ids; $('ir-join').style.display = 'none';
  if (typeof phase !== 'undefined') phase = 'racing';
  stage();
}
function stage() {
  const [lvl, need0] = H.plan[H.k], n = H.ids.length, last = H.k === H.plan.length - 1;
  const need = last ? 1 : Math.max(1, Math.min(need0, n - 1));
  H.r++; H.stage = 'round'; H.done = []; H.out = new Set(); H.outAt = new Map(); H.cd = null;
  const seed = (Math.random() * 1e9) | 0, at = H.net.now() + 7000;
  H.round = { t: 'round', r: H.r, lvl, seed, n, at, ids: H.ids.slice(), need };
  H.L = C.build(lvl, seed, n); V.setLevel(H.L);
  H.ids.forEach((id, i) => { if (id >= BOT_ID) { const b = H.bots.find(q => q.id === id); if (b) { spawnBot(b, i, n); b.done = b.out = false; } } });
  H.net.send(H.round); H.stDirty = true;
  title(H.L.title, H.L.hint); H.camMode = 'auto'; sfx('br-whistle', 0.5);
  rows(); bar();
}
const rt = () => H.round ? (H.net.now() - H.round.at) / 1000 : 0;
function onFin(id, r) {
  if (!H.round || r !== H.round.r || H.stage !== 'round' || !H.round.ids.includes(id) || H.done.includes(id) || H.out.has(id) || H.L.kind !== 'race') return;
  // проста перевірка: занадто швидко або востаннє бачили далеко від фінішу — не зараховуємо
  const t = rt(), p = H.net.peers.get(id);
  if (t < H.L.len / 13 || (p && p.tz < H.L.fin - 25)) { console.warn('[icerun] фініш не зараховано', nick(id), t.toFixed(1), p && p.tz); return; }
  H.done.push(id); H.stDirty = true; rows();
  if (H.done.length <= 3) toast(nick(id), H.done.length === 1 ? 'первым пересёк финиш' : 'финишировал ' + H.done.length + '-м', 2500);
}
function onOut(id, r) {
  if (!H.round || r !== H.round.r || H.stage !== 'round' || !H.round.ids.includes(id) || H.done.includes(id) || H.out.has(id) || H.L.kind === 'race') return;
  H.out.add(id); H.outAt.set(id, performance.now()); H.stDirty = true; rows();
}
function alive() { return H.round.ids.filter(id => !H.out.has(id) && !H.done.includes(id)); }
function check() {
  if (H.stage !== 'round') return;
  const t = rt(), R = H.round, L = H.L;
  // хто відвалився надовго — вибув
  for (const [id, at] of H.gone) if (R.ids.includes(id) && performance.now() - at > 15000 && !H.out.has(id) && !H.done.includes(id)) { if (H.players.has(id) && H.net.peers.get(id) && !H.net.peers.get(id).gone) { H.gone.delete(id); continue; } H.out.add(id); H.stDirty = true; }
  let q = null;
  if (L.kind === 'race') {
    if (H.done.length >= R.need) q = H.done.slice(0, R.need);
    else if (t > L.time || alive().length === 0) {
      q = H.done.slice();
      if (!q.length) { const a = alive().map(id => [id, pos(id)]).filter(x => x[1]).sort((x, y) => y[1].z - x[1].z); if (a.length) q = [a[0][0]]; }
    }
  } else {
    const a = alive();
    if (a.length <= R.need || t > L.time + 3) {
      q = a.slice(0, Math.max(R.need, a.length <= R.need ? a.length : R.need));
      if (t > L.time + 3 && a.length > R.need) q = a.slice().sort(() => H.rnd() - 0.5).slice(0, R.need);
      if (!q.length) { const o = [...H.outAt.entries()].sort((x, y) => y[1] - x[1]); if (o.length) q = [o[0][0]]; }
    }
  }
  if (q) endRound(q);
}
function pos(id) { if (id >= BOT_ID) { const b = H.bots.find(q => q.id === id); return b && b.p; } const p = H.net.peers.get(id); return p && !p.gone ? p : null; }
function endRound(q) {
  H.stage = 'res'; const last = H.k >= H.plan.length - 1 || q.length <= 1;
  const next = last ? null : H.plan[H.k + 1][0], nextTitle = next ? C.build(next, 1, 4).title : '';
  H.net.send({ t: 'st', r: H.r, done: H.done, out: [...H.out], need: H.round.need }); H.net.send({ t: 'res', r: H.r, q, next, nextTitle });
  if (last) { win(q[0]); return; }
  toast('Раунд окончен', 'Дальше проходят ' + q.length + ' · следующий: ' + nextTitle, 5500); sfx('br-whistle', 0.5);
  H.ids = q; H.k++; H.nextT = setTimeout(() => { if (H && H.stage === 'res') stage(); }, 6500);
  rows(); bar();
}
function win(id) {
  H.freezeT = roundT(); H.stage = 'win'; const n = nick(id), bot = id >= BOT_ID;   // світ завмирає: переможець лишається стояти на льоду
  H.net.send({ t: 'win', id, nick: n }); H.camMode = 'one'; H.camId = id;
  $('ir-rk').textContent = 'Победитель забега'; $('ir-rv').textContent = n; $('ir-rs').textContent = bot ? 'это тестовый бот — в победители не записан' : 'последний на ногах';
  $('ir-rb').innerHTML = '<button class="ir-btn go" type="button" id="ir-again">Ещё забег</button><button class="ir-btn" type="button" onclick="closeIcerunOverlay()">Закрыть</button>';
  $('ir-again').onclick = () => toLobby(false);
  setTimeout(() => { if (H && H.stage === 'win') $('ir-res').classList.add('show'); }, 2200);
  sfx('br-win', 0.7);
  if (typeof phase !== 'undefined') phase = 'idle';
  if (!bot) { try { if (typeof addWinner === 'function') addWinner(n); } catch (e) { console.warn('[icerun] addWinner', e); } }
  rows(); bar();
}

// ── інтерфейс ──
function title(a, b) { $('ir-title').innerHTML = '<b>' + esc(a) + '</b>' + (b ? '<span>' + esc(b) + '</span>' : ''); }
let toastT = 0;
function toast(a, b, ms) { $('ir-toast').innerHTML = '<b>' + esc(a) + '</b>' + (b ? '<span>' + esc(b) + '</span>' : ''); clearTimeout(toastT); toastT = setTimeout(() => { if ($('ir-toast')) $('ir-toast').innerHTML = ''; }, ms || 3000); }
function bar() {
  if (!H) return; const b = $('ir-bar'), n = [...H.players.keys()].filter(id => !H.gone.has(id)).length + H.bots.length;
  if (H.stage === 'lobby') b.innerHTML = '<button class="ir-btn go" type="button" id="ir-go"' + (n ? '' : ' disabled') + '>СТАРТ · ' + n + '</button><button class="ir-btn" type="button" id="ir-ann">Ссылка в чат</button><button class="ir-btn" type="button" id="ir-bots">+10 ботов</button>' + (H.bots.length ? '<button class="ir-btn" type="button" id="ir-nob">Убрать ботов</button>' : '');
  else b.innerHTML = '<button class="ir-btn' + (H.camMode === 'auto' ? ' on' : '') + '" type="button" data-c="auto">Лидер</button><button class="ir-btn' + (H.camMode === 'top' ? ' on' : '') + '" type="button" data-c="top">Обзор</button><button class="ir-btn" type="button" data-c="-1">◀</button><button class="ir-btn" type="button" data-c="1">▶</button><button class="ir-btn" type="button" id="ir-stop">В лобби</button>';
  b.onclick = e => {
    const t = e.target.closest('button'); if (!t || !H) return;
    if (t.id === 'ir-go') begin(); else if (t.id === 'ir-ann') announce(); else if (t.id === 'ir-bots') addBots(10);
    else if (t.id === 'ir-nob') { H.bots = []; sendBots(); rows(); bar(); }
    else if (t.id === 'ir-stop') { if (confirmStop()) toLobby(false); }
    else if (t.dataset.c === 'auto' || t.dataset.c === 'top') { H.camMode = t.dataset.c; bar(); }
    else if (t.dataset.c) { const a = visible(); if (!a.length) return; let i = a.findIndex(p => p.id === H.camId); i = (i + +t.dataset.c + a.length) % a.length; H.camId = a[i].id; H.camMode = 'one'; bar(); }
  };
}
function confirmStop() { return H.stage !== 'round' || window.confirm('Остановить забег и вернуться в лобби?'); }
let rowsT = 0;
function rows() {
  if (!H || rowsT) return;
  rowsT = setTimeout(() => {
    rowsT = 0; if (!H) return;
    let a;
    if (H.round && H.stage !== 'lobby') a = H.round.ids.map(id => ({ id, d: H.done.indexOf(id), o: H.out.has(id) || (H.stage !== 'round' && !H.ids.includes(id) && H.stage !== 'win') }));
    else a = [...H.players.keys()].map(id => ({ id, d: -1, o: false })).concat(H.bots.map(b => ({ id: b.id, d: -1, o: false })));
    a.sort((x, y) => (x.d < 0 ? 1e6 : x.d) - (y.d < 0 ? 1e6 : y.d) || (x.o - y.o));
    $('ir-n').textContent = H.round && H.stage !== 'lobby' ? (a.filter(x => !x.o).length + ' / ' + a.length) : a.length;
    $('ir-lh').textContent = H.stage === 'lobby' ? 'В лобби' : 'Участники';
    $('ir-rows').innerHTML = a.slice(0, 150).map(x => { const n = nick(x.id); return '<div class="row' + (x.o ? ' out' : '') + (x.id >= BOT_ID ? ' bot' : '') + '" data-id="' + x.id + '"><i style="background:' + RunView.css(n) + '"></i>' + esc(n) + (x.id >= BOT_ID ? ' 🤖' : '') + '<s>' + (x.d >= 0 ? '✓ ' + (x.d + 1) : x.o ? '✕' : '') + '</s></div>'; }).join('') + (a.length > 150 ? '<div class="row">… ещё ' + (a.length - 150) + '</div>' : '');
    stat();
  }, 120);
}
function stat() {
  if (!H.round || H.stage === 'lobby') { $('ir-stat').innerHTML = ''; return; }
  const R = H.round, out = R.ids.filter(id => H.out.has(id)).length;
  $('ir-stat').innerHTML = H.L.kind === 'race' ? '<div>Прошли <em>' + H.done.length + '</em> / ' + R.need + '</div><div>Бегут ' + (R.ids.length - H.done.length) + '</div>' : '<div>В игре <em>' + (R.ids.length - out) + '</em> / ' + R.ids.length + '</div>' + (R.need > 1 ? '<div>Пройдут ' + R.need + '</div>' : '');
}

// ── кадр ──
let last = performance.now(), acc = 0, lastLogic = performance.now();
function visible() {
  const a = [];
  const inR = id => !H.round || H.stage === 'lobby' || H.round.ids.includes(id);
  for (const p of H.net.peers.values()) if (!p.gone && p.st !== C.ST.OUT && p.id < BOT_ID && inR(p.id)) { const n = nick(p.id); if (!p.col || p._n !== n) { p._n = n; p.col = RunView.color(n); } a.push(p); }
  for (const b of H.bots) if (b.p && !b.done && !b.out && inR(b.id)) a.push({ id: b.id, x: b.p.x, y: b.p.y, z: b.p.z, yaw: b.p.yaw, st: b.p.st, col: b.col, ph: b.id });
  return a;
}
const roundT = () => { if (H.freezeT != null) return H.freezeT; const srv = H.net.now(); return H.round && H.stage !== 'lobby' ? (srv - H.round.at) / 1000 : (srv % 600000) / 1000; };
// логіка гри (боти, хто пройшов, розсилка) — окремо від малювання: якщо вкладку панелі сховали, браузер
// зупиняє requestAnimationFrame, а таймер (хай і раз на секунду) іде далі
function logic() {
  if (!H) return;
  const now = performance.now(), dt = Math.min(1.5, (now - lastLogic) / 1000); lastLogic = now;
  const L = H.L, t = roundT();
  // відлік
  if (H.stage === 'round') {
    const c = Math.ceil(-t), e = $('ir-count');
    if (t < 0 && c <= 3 && c !== H.cd) { H.cd = c; e.textContent = c; e.className = 'ir-count'; sfx('br-beep', 0.5); }
    else if (t >= 0 && H.cd !== 0 && H.cd != null) { H.cd = 0; e.textContent = 'ВПЕРЁД!'; e.className = 'ir-count go'; sfx('br-go', 0.6); setTimeout(() => { if (H && H.cd === 0) e.textContent = ''; }, 1000); }
    if (t > 7 && $('ir-title').style.opacity !== '0') $('ir-title').style.opacity = '0';
  } else { $('ir-count').textContent = ''; $('ir-title').style.opacity = H.stage === 'lobby' ? '' : '0'; }
  // боти
  acc += dt;
  const sim = H.stage === 'lobby' || H.stage === 'round' || H.stage === 'res';
  while (acc >= DT) {
    acc -= DT; if (!sim) continue; const st = t - acc;
    for (const b of H.bots) {
      if (b.done || b.out || !b.p) continue;
      if (H.stage !== 'lobby' && !H.round.ids.includes(b.id)) continue;
      const I = H.stage === 'round' && st >= 0 ? C.bot(b.p, L, st, b.b, H.rnd) : { mx: 0, mz: 0 };
      C.step(b.p, I, DT, st, L, null);
      if (b.p.ev & EV.FALL) {
        if (L.kind === 'race' || H.stage === 'lobby') C.respawn(b.p, L, H.rnd);
        else if (H.stage === 'round') { b.out = true; onOut(b.id, H.r); }
        else C.respawn(b.p, L, H.rnd);
      }
      if (b.p.ev & EV.FIN && H.stage === 'round') { b.done = true; H.done.includes(b.id) || (H.done.push(b.id), H.stDirty = true, rows()); if (H.done.length <= 3) toast(b.nick, H.done.length === 1 ? 'первым пересёк финиш' : 'финишировал ' + H.done.length + '-м', 2500); }
    }
  }
  // позиції ботів гравцям
  if (H.bots.length && now - H.lastBots > 100) {
    H.lastBots = now; const live = H.bots.filter(b => b.p);
    const buf = new ArrayBuffer(live.length * 10), d = new DataView(buf), u = new Uint8Array(buf);
    live.forEach((b, i) => { d.setUint16(i * 10, b.id, true); u.set(new Uint8Array(RunNet.enc(b.p, b.done || b.out || (H.stage !== 'lobby' && H.round && !H.round.ids.includes(b.id)) ? C.ST.OUT : b.p.st)), i * 10 + 2); });
    if (live.length) H.net.send(buf);
  }
  if (H.stage === 'round') check();
  if (H.stDirty && now - H.lastSt > 300 && H.round) { H.stDirty = false; H.lastSt = now; H.net.send({ t: 'st', r: H.r, done: H.done, out: [...H.out], need: H.round.need }); rows(); }
}
setInterval(() => { if (H && performance.now() - lastLogic > 120) logic(); }, 100);
function frame() {
  raf = requestAnimationFrame(frame);
  if (!H) return;
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  logic();
  const t = roundT();
  H.net.smooth(dt);
  V.frame(t, dt);
  const list = visible(); V.crowd(list);
  camera(dt, list);
  V.render(cam.t);
  labels(list);
}
const cam = { p: new THREE.Vector3(0, 12, -20), t: { x: 0, y: 0, z: 0 } };
function camera(dt, list) {
  const L = H.L; let tx = 0, ty = 0, tz = 0, px, py, pz;
  let f = null;
  if (H.camMode === 'one') f = list.find(p => p.id === H.camId) || null;
  if (H.camMode === 'auto' && L.kind === 'race' && list.length) f = list.reduce((a, p) => p.z > a.z ? p : a, list[0]);
  if (f && H.camMode !== 'top') {
    // з-за спини лідера, трохи збоку; якщо пінгвінів позаду багато — видно й їх
    tx = f.x * 0.7; ty = f.y; tz = f.z; px = tx + 5; py = ty + 7.5; pz = tz - 13;
    if (L.kind !== 'race') { px = tx * 0.6; pz = tz - 14; py = ty + 10; }
  } else if (L.kind === 'race' && H.camMode === 'top') {
    const z = list.length ? list.reduce((s, p) => s + p.z, 0) / list.length : 0; tx = 0; tz = z + 6; ty = 0; px = 22; py = 26; pz = z - 18;
  } else {
    // арена: огляд згори, повільно обертаємось
    const r = L.half ? L.half * 1.35 + 10 : 26, a = (performance.now() / 1000) * 0.05; tx = 0; tz = 0; ty = 0; px = Math.sin(a) * r; pz = -Math.cos(a) * r; py = r * 0.85;
  }
  const k = 1 - Math.exp(-dt * 3), T = cam.t;
  T.x += (tx - T.x) * k; T.y += (ty - T.y) * k; T.z += (tz - T.z) * k;
  cam.p.x += (px - cam.p.x) * k; cam.p.y += (py - cam.p.y) * k; cam.p.z += (pz - cam.p.z) * k;
  V.camera.position.copy(cam.p); V.camera.lookAt(T.x, T.y + 1, T.z);
}
const LB = [];
function labels(list) {
  const box = $('ir-labels'), ov = $('run-overlay'), W = ov.clientWidth, Hh = ov.clientHeight, cp = V.camera.position;
  const a = list.map(p => [(p.x - cp.x) ** 2 + (p.y - cp.y) ** 2 + (p.z - cp.z) ** 2, p]).sort((x, y) => x[0] - y[0]).slice(0, 24);
  let i = 0;
  for (const [d2, p] of a) {
    if (d2 > 3600) break;
    const s = V.project(p.x, p.y + 1.75, p.z, W, Hh); if (!s || s[0] < -60 || s[0] > W + 60 || s[1] < -20 || s[1] > Hh + 20) continue;
    let e = LB[i]; if (!e) { e = LB[i] = document.createElement('div'); e.className = 'lb'; box.appendChild(e); }
    const n = nick(p.id); if (e._n !== n) { e._n = n; e.textContent = n; e.style.color = RunView.css(n); }
    e.style.display = ''; e.style.transform = 'translate(' + s[0].toFixed(0) + 'px,' + s[1].toFixed(0) + 'px) translate(-50%,-100%)'; i++;
  }
  for (; i < LB.length; i++) LB[i].style.display = 'none';
}

window.startIcerun = startIcerun;
window.closeIcerunOverlay = closeIcerunOverlay;
window.__ir = () => H;   // для перевірок
})();
