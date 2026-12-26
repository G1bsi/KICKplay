// Egg Guys 2 — сторінка глядача (/play): код із чату → місце серед перших ста → гра. Своє яйце рухається одразу, решту присилає стрімер.
import { sweep, along, progress } from './core/world.js'; import { createStage } from './view/stage.js'; import { createTags } from './view/tags.js'; import { createPad } from './view/pad.js'; import { createPlayer } from './net/player.js'; import { createVote } from './view/vote.js'; import { createSound } from './view/sound.js';
const Q = new URLSearchParams(location.search), CH = Q.get('c') || '', LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)$/.test(location.hostname), $ = i => document.getElementById(i), touch = matchMedia('(pointer:coarse)').matches, TK = 'eggs2-token-' + (CH || 'main'), store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } }, mix = (a, b, k) => a + (b - a) * k;
if (touch) document.body.classList.add('touch'); let S = null, ws = null, up = false, heard = 0, still = 5000, nick = '', code = '', gate = '', msg = '', wait = null, last = 0, eye = 0, manual = false, hold = 0, shown = '', bigT = '', end = null, won = '', C = [0, 2, 0], cd = 7, gy = 0, a = 0, lookAt = -1, op = [0, 0, 0], tries = 0, gone = false; const O = {};
const N = createPlayer({ send: d => { if (ws && ws.readyState === 1) ws.send(d); } }), say = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }, A = createSound(), V = createVote({ keys: true, onPick: c => say({ t: 'v', c }), onSound: (k, v) => A.play(k, v || .7) }), own = () => !!N.me && !V.on && N.me.st < 9 && !end && gate === 'in', pad = createPad({ cv: $('c'), touch, on: own, grabKey: true }), tags = createTags($('tags'), touch), race = () => N.G.level.kind === 'race' || N.G.level.kind === 'climb';
const big = (t, s = '') => { const h = t + '|' + s; if (h === bigT) return false; bigT = h; $('big').textContent = t; if (s) { const m = document.createElement('small'); m.textContent = s; $('big').append(m); } return true; }, keep = e => { e.px = e.x; e.py = e.y; e.pz = e.z; e.pqx = e.qx; e.pqy = e.qy; e.pqz = e.qz; e.pqw = e.qw; };
// ── екрани до гри ──
function screen() {
  const play = gate === 'in' && N.G && !wait, k = [gate, code, msg, play, wait && wait.pos, wait && wait.n, wait && wait.max].join('|'); if (k === shown) return; shown = k; $('gate').hidden = play; for (const i of ['tm', 'ps']) $(i).hidden = !play; if (play) return; big('');
  const d = document.createElement('div'), add = (t, x, c) => { const e = document.createElement(t); if (c) e.className = c; e.textContent = x; d.append(e); return e; };
  if (gate === 'code') { add('h1', 'Напиши в чат'); add('div', '!' + code, 'code'); add('p', msg || 'Как только код появится в чате, ты в игре. Первые 100 играют, остальные смотрят'); add('button', 'Скопировать код').onclick = e => { const b = e.target, ok = () => { b.textContent = 'Скопировано'; }; if (navigator.clipboard) navigator.clipboard.writeText('!' + code).then(ok, () => {}); }; if (LOCAL) { d.append(' '); add('button', 'Тест: войти без чата', 'q').onclick = () => fetch('/api/mock/bind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, nick: Q.get('nick') || 'Гость ' + code, plat: 'kick' }) }); } }
  else if (gate === 'in') { add('h1', nick); if (!wait || !wait.pos) add('p', 'Ты в игре. Ждём стримера'); else if (wait.pos > wait.max) add('p', `Все ${wait.max} мест заняты. Ты зритель: если кто-то выйдет до старта, место твоё`); else add('p', `Ты играешь! Место ${wait.pos} из ${wait.max}. Ждём, когда стример начнёт`); }
  else if (gate === 'full') { add('h1', 'Мест нет'); add('p', 'Слишком много людей. Попробуй в следующей игре'); } else if (gate === 'taken') { add('h1', 'Открыто на другом экране'); add('p', 'Вернись сюда, и игра продолжится здесь.'); add('button', 'Играть здесь').onclick = back; }
  else if (gate === 'closed') { add('h1', Q.get('k') ? 'Игра закрыта' : 'Игра ещё не началась'); add('p', Q.get('k') ? 'Новая ссылка появится на стриме' : 'Ссылка на игру появится на стриме'); } else if (gate === 'old') { add('h1', 'Нужна новая ссылка'); add('p', 'У каждой игры своя ссылка. Открой ту, что сейчас на стриме'); } else if (gate === 'err') { add('h1', 'Не запустилось'); add('p', msg); } else { add('h1', 'Чипи Гайс'); add('p', 'Подключаемся…'); }
  $('gate').textContent = ''; $('gate').append(d);
}
// ── зв'язок ──
function back() { if (gate !== 'taken') return; gone = false; gate = ''; screen(); open(); }
function open() {
  if (gone) return; heard = performance.now(); const w = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/eggs' + (CH ? '?c=' + encodeURIComponent(CH) : '')); w.binaryType = 'arraybuffer'; w.onopen = () => { up = true; tries = 0; $('net').hidden = true; w.send(JSON.stringify({ t: 'hello', role: 'player', token: store(TK) || '', k: Q.get('k') || '' })); };
  w.onmessage = e => { if (w !== ws) return; heard = performance.now(); if (typeof e.data !== 'string') { still = 5000; N.bin(e.data); return; } let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t === 'bye') { w.onmessage = w.onclose = null; try { w.close(); } catch { /* ок */ } ended(m.c); return; } json(m); };
  w.onclose = e => { if (w === ws) ended(e.code); };
  const ended = code => { up = false; if (code === 4001) { gone = true; gate = 'taken'; screen(); return; } $('net').hidden = false; setTimeout(open, Math.min(4000, 400 * 1.6 ** tries++)); };
}
function json(m) {
  if (V.on && !/^(vote|votes|voted|ev|end|win)$/.test(m.t)) V.close();
  switch (m.t) {
    case 'vote': big(''); pad.release(); document.body.classList.remove('own'); V.open(m.ids, m.ms, m.dur, 'Нажми на картинку', m.my); V.counts(m.n); $('gate').hidden = true; shown = ''; return; case 'votes': V.counts(m.n); return; case 'voted': V.done(m.w); return;
    case 'code': gate = 'code'; code = m.code; break;
    case 'bound': gate = 'in'; nick = m.nick; msg = ''; store(TK, m.token); wait = { pos: 0 }; break;
    case 'denied': gate = 'code'; msg = m.only ? 'Сейчас играют только зрители ' + (m.only === 'yt' ? 'YouTube' : 'Kick') : 'Этот ник не может играть'; break;
    case 'closed': case 'old': gate = m.t; wait = null; break; case 'full': gate = 'full'; break;
    case 'wait': wait = m; end = null; won = ''; break;
    case 'round': begin(m); break; case 'ev': N.events(m); if (cam0 && N.G && m.r === N.r) for (const [k, , s] of m.e) if (k === 'tile' || k === 'door') { const p = N.G.W.pieces.find(p => p.st === s); if (p) { const X = N.G.W.X, q = p.n * 12; A.at(k, X[q], X[q + 1], X[q + 2], cam0); } } break;
    case 'end': if (N.G && m.r === N.r) finish(m); break; case 'win': won = m.nick; big(m.nick, won.toLowerCase() === nick.toLowerCase() ? 'Ты победил!' : 'Победитель'); { const i = N.G ? N.G.eggs.findIndex(e => e.id === m.id) : -1; if (i >= 0) { eye = i; manual = true; } } break; default:
  } screen();
}
async function begin(m) {
  if (!S) { late = m; return; } const w = $('wipe'); w.classList.remove('off'); wait = null; end = null; won = ''; const G = N.round(m, nick); if (!G) { gate = 'err'; msg = 'Обнови страницу'; screen(); return; } for (const e of G.eggs) { keep(e); e.pal = e.id % 14; e.pat = (e.id * 7 + 3) % 16; } S.load(G.level, G.W); tags.clear(); A.reset();
  eye = N.me ? N.i : lead(); manual = false; const e = G.eggs[Math.max(0, eye)]; C = [e.x, e.y + 1, e.z]; gy = e.y; pad.yaw = race() ? e.yaw : .5; pad.pit = .4; op = [0, 0, 0]; lookAt = -1; a = 0; if (G.phase === 'count') big(G.level.final ? 'Финал' : 'Раунд ' + m.no, m.hint); else big(''); if (m.end) finish(m.end); screen(); setTimeout(() => w.classList.add('off'), 60);
} let late = null;
function finish(m) { end = m; const inn = N.me && m.pass.includes(N.i); if (!m.old) A.play(N.me && !inn ? 'bad' : 'good', .6); if (N.G.level.final) big(''); else big(N.me ? inn ? 'Ты прошёл!' : 'Ты выбыл' : 'Дальше: ' + m.pass.length, N.me ? 'Дальше: ' + m.pass.length + ' из ' + m.of : 'из ' + m.of); }
// ── камера: своє яйце, а коли фінішував чи вибув — за ким дивитись ──
function lead() { let b = 0, v = -1e9; N.G.eggs.forEach((e, i) => { if (e.st >= 9) return; const k = race() ? progress(N.G.W, e.x, e.z, e.prog) : -Math.hypot(e.x, e.z); if (race()) e.prog = k; if (k > v) { v = k; b = i; } }); return b; }
function pick(d) { const E = N.G.eggs, n = E.length; for (let k = 1; k <= n; k++) { const i = (eye + d * k + n * k) % n; if (E[i].st < 9) { eye = i; manual = true; return; } } } $('pv').onclick = () => pick(-1); $('nx').onclick = () => pick(1);
function camera(dt, now) {
  const G = N.G, mine = own(); pad.step(dt, mine ? N.me : null); if (mine || N.me && N.me.st === 9 && now - doneAt < 1800) eye = N.i; else { const e = G.eggs[eye]; if (e.st >= 9 && !won) { hold -= dt; if (hold <= 0) { eye = lead(); manual = false; hold = 1; } } }
  if (lookAt !== eye) { lookAt = eye; say({ t: 'view', i: eye }); } const e = G.eggs[eye], x = mix(e.px, e.x, a), y = mix(e.py, e.y, a), z = mix(e.pz, e.z, a);
  if (e.st !== 8) { const k = 1 - Math.exp(-dt * (mine ? 14 : 5)); C[0] += (x - C[0]) * k; C[2] += (z - C[2]) * k; if (e.gr >= 0) gy = y; C[1] += (Math.max(y, race() ? gy - .8 : -4) + 1.2 - C[1]) * (1 - Math.exp(-dt * 7)); }
  if (!mine && now - pad.look > 2500) { let w = e.yaw; if (race()) { along(G.W, Math.max(.5, progress(G.W, C[0], C[2], e.prog)), O); w = Math.atan2(-O.dx, -O.dz); } if (won) w = e.yaw + Math.PI; const d = w - pad.yaw; pad.yaw += (d - 2 * Math.PI * Math.round(d / 2 / Math.PI)) * Math.min(1, dt * 1.5); pad.pit += (.42 - pad.pit) * Math.min(1, dt * 2); }
  const cp = Math.cos(pad.pit), d = [Math.sin(pad.yaw) * cp, Math.sin(pad.pit), Math.cos(pad.yaw) * cp], tall = innerWidth < innerHeight, free = sweep(G.W, C[0], C[1] + .3, C[2], ...d, won ? 5.6 : mine ? 7.4 : 9.5, .3); cd += (Math.max(1.7, free) - cd) * (free < cd ? Math.min(1, dt * 30) : Math.min(1, dt * 4)); return { p: [C[0] + d[0] * cd, C[1] + .3 + d[1] * cd, C[2] + d[2] * cd], q: [pad.yaw, pad.pit], fov: tall ? 1.25 : .98, f: [C[0] - d[0] * 9, C[1], C[2] - d[2] * 9] };
}
let doneAt = 0, wasSt = 0, cam0 = null;
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(.25, (now - last) / 1000 || 0); last = now; const G = N.G; if (!G || wait || gate !== 'in') return;
  a = N.frame(dt, () => { for (const e of G.eggs) keep(e); op = N.off.slice(); return own() ? pad.key() : { x: 0, z: 0, b: 0 }; }, () => { if (N.me) A.events(G.events.filter(v => v.k !== 'tile' && v.k !== 'door'), N.i, cam0); for (const e of G.eggs) if (Math.abs(e.x - e.px) + Math.abs(e.y - e.py) + Math.abs(e.z - e.pz) > 3) keep(e); });
  const me = N.me, f = N.off; if (me) { if (me.st !== wasSt) { if (me.st === 9) doneAt = now; wasSt = me.st; } me.x += f[0]; me.y += f[1]; me.z += f[2]; me.px += op[0]; me.py += op[1]; me.pz += op[2]; }      // поправка від стрімера тане за кілька кадрів, а не смикає картинку
  const cam = cam0 = camera(Math.min(.1, dt), now); A.watch(G.eggs, N.i, cam); S.resize(Math.min(devicePixelRatio || 1, touch ? 1.6 : 2)); S.frame({ t: G.t + a / 60, a, cam, focus: cam.f, list: G.eggs, dt: Math.min(.1, dt) }); tags.draw(G.eggs, S.vp, a, { hot: own() ? -1 : eye, show: won ? eye : -1, skip: own() ? N.i : -1 });
  if (me) { me.x -= f[0]; me.y -= f[1]; me.z -= f[2]; me.px -= op[0]; me.py -= op[1]; me.pz -= op[2]; }
  const o = own(); if (document.body.classList.contains('own') !== o) document.body.classList.toggle('own', o); if ($('who').hidden !== (o || !!won)) $('who').hidden = o || !!won; const nm = G.eggs[eye].nick; if ($('nm').textContent !== nm) $('nm').textContent = nm;
  const s = Math.max(0, G.tick) / 60 | 0, tx = (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0'); if ($('tm').textContent !== tx) $('tm').textContent = tx; const pl = G.level.final ? `Осталось ${race() ? G.eggs.length : G.left}` : race() ? `Финиш ${G.place.length} / ${G.need}` : `Осталось ${G.left} / ${G.need}`; if ($('ps').textContent !== pl) $('ps').textContent = pl;
  if (end || won) return; if (G.tick >= -90 && G.tick < 0) { if (big(String(Math.ceil(-G.tick / 30)))) A.play('beep', .6); } else if (G.tick >= 0 && G.tick < 45) { if (big('ГО!')) A.play('go', .7); } else if (G.tick >= 45) big(me && me.st === 9 ? (G.place.indexOf(N.i) + 1 || G.place.length + 1) + ' место' : me && me.st === 10 && G.tick - me.out < 120 ? 'Выбыл' : '');
}
const mute = () => $('sn').classList.toggle('mute', A.muted); $('sn').onclick = () => { A.mute(!A.muted); mute(); }; mute();
window.EGP = { N, V, A, pad, get gate() { return gate; }, get code() { return code; }, get wait() { return wait; }, get end() { return end; }, get won() { return won; }, own, ws: () => ws };
// у каналі почалась інша гра — перезавантажуємось: /play віддасть її сторінку
setInterval(async () => { if (gate !== 'closed' && gate !== 'old') return; try { const j = await (await fetch('/api/live' + (CH ? '?c=' + encodeURIComponent(CH) : ''))).json(); if (j.run && !j.eggs) location.reload(); } catch { /* ще раз потім */ } }, 6000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && up) say({ t: 'sync' }); });
// гру забрала інша вкладка — повертаємо, щойно людина глянула сюди (ніколи не за таймером, щоб сторінки не виганяли одна одну)
const look = () => { if (!document.hidden && document.hasFocus()) back(); }; addEventListener('focus', look); document.addEventListener('visibilitychange', look);
// раунд іде, а від сервера кілька секунд ні звуку: телефон перескочив на іншу мережу, старе зʼєднання мертве — беремо нове, не чекаючи, поки це помітить система
setInterval(() => { if (!up || gone || document.hidden || gate !== 'in' || !N.G || wait || V.on || end || won) { heard = performance.now(); return; } if (performance.now() - heard > still) { still = Math.min(40000, still * 2); up = false; $('net').hidden = false; const w = ws; open(); w.onmessage = w.onclose = null; try { w.close(); } catch { /* ок */ } } }, 1000);
if (window.KPFull) KPFull.play(() => gate === 'in' && !won && (V.on || !!N.G && !wait), { touch: true });   // на весь екран від першого кліку; Ctrl+W у грі не закриває вкладку
open(); createStage($('c'), { q: touch ? 0 : 2 }).then(s => { S = s; last = performance.now(); requestAnimationFrame(loop); if (late) { const m = late; late = null; begin(m); } }).catch(e => { gone = true; gate = 'err'; msg = 'Телефон или браузер не смог открыть игру: ' + (e.message || e); screen(); console.error(e); });
