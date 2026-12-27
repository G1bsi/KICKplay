// Egg Guys 2 — екран стрімера: кілька раундів на вибування, фінальна гора, переможець. З панелі сайту (?host=1) — по мережі: перші 100 глядачів, що зайшли за посиланням і написали код, грають самі (net/host.js, реле ws-eggs.js).
// Без ?host=1 — проба на самих ботах.
// ?bots=60 — вигадані гравці замість списку; ?seed=; ?fast=1 — для перевірок (без пауз)
import { createGame } from './core/rules.js'; import { sweep, along, progress } from './core/world.js'; import { createStage } from './view/stage.js';
import { createTags } from './view/tags.js'; import { createPad } from './view/pad.js'; import { createHost } from './net/host.js'; import { qrSvg } from '../gp/qr.js'; import { createVote } from './view/vote.js'; import { createSound } from './view/sound.js';
import { RUN, HOLD, FINAL } from './core/levels/index.js'; import { copyText } from '../copy.js';
const MAX = 100, ROUNDS = 3, MOST = 7;
// скільки раундів грати, разом із фіналом: 0 — «Авто» за кількістю людей, інакше обирає стрімер; браузер пам'ятає вибір
let rounds = 0; try { const v = +localStorage.getItem('eggs2_rounds'); if (v >= 1 && v <= MOST) rounds = v | 0; } catch { /* без сховища */ }
const auto = n => n < 6 ? 0 : n < 14 ? 1 : n < 26 ? 2 : ROUNDS, before = n => rounds ? Math.min(rounds - 1, Math.max(0, n - 2)) : auto(n);      // відбіркових перед фіналом: у кожному хтось вибуває, у фінал — щонайменше двоє
// яку частку лишити в цьому раунді. «Авто» — 60 %, як завжди; коли раунди задано, вибування розкладене порівну, щоб людей вистачило до фіналу
function part(n, left) { if (!rounds) return .6; const goal = Math.max(2, Math.min(30, n - left, n * .6 ** left)), to = Math.max(1 + left, Math.min(n - 1, Math.round(n * Math.max(.4, (goal / n) ** (1 / left))))); return (to - .01) / n; }
const Q = new URLSearchParams(location.search), $ = i => document.getElementById(i), cv = $('c'), tg = $('tags'), touch = matchMedia('(pointer:coarse)').matches, NET = Q.has('host'), wait = ms => new Promise(r => setTimeout(r, Q.has('fast') ? ms / 8 : ms)), rnd = n => crypto.getRandomValues(new Uint32Array(1))[0] % n, mixv = (a, b, k) => a + (b - a) * k;
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const A = createSound(), POLL = 12000; let voting = false, CAM = null; const pad = createPad({ cv, touch, on: () => own() });
let S, G, level, names = [], eye = 0, manual = false, hold = 0, acc = 0, last = 0, was = 0, cd = 9, C = [0, 2, 0], gy = 0, me = -1, run = 0, bigT = '', play = Q.has('me'), my = Q.get('nick') || '', order = [], round = 0, winner = null;
const E2 = window.EGGS = { SH: null, ready: false, pad, get G() { return G; }, get round() { return round; }, get winner() { return winner; }, get H() { return H; }, get list() { return joined(); }, get voting() { return voting; }, A, get B() { return B; }, netClose() { run++; shut = true; tell({ t: 'close' }); } }; const keys = {}, O = {};
const big = (t, s) => { const h = t + '|' + (s || ''); if (h === bigT) return false; bigT = h; $('big').textContent = t; if (s) { const m = document.createElement('small'); m.textContent = s; $('big').append(m); } return true; };
const keep = e => { e.px = e.x; e.py = e.y; e.pz = e.z; e.pqx = e.qx; e.pqy = e.qy; e.pqz = e.qz; e.pqw = e.qw; }, race = () => level.kind === 'race' || level.kind === 'climb';
async function people() { if (Q.has('bots')) return Array.from({ length: +Q.get('bots') || 60 }, (_, i) => 'Игрок ' + (i + 1)); try { const j = await (await fetch('/api/raffle/state')).json(), yt = new Set(j.ytPlayers || []), only = Q.get('only'), bl = new Set((j.blacklist || []).map(b => String(b && b.nick || b).toLowerCase())); return (j.participants || []).filter(n => !bl.has(n.toLowerCase()) && (!only || (only === 'yt') === yt.has(n))); } catch { return []; } }
// ── мережа: реле /ws/eggs ──
const addBots = Q.has('fill');      // лише для перевірок: добрати ботами до 40
let ws = null, shut = false, room = 'main', key = '', renew = false, listAt = 0; const tell = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }, low = s => String(s).toLowerCase();
const H = NET ? createHost({ send: d => { if (ws && ws.readyState === 1 && (typeof d === 'string' || ws.bufferedAmount < 2.5e5)) ws.send(d); }, onList: () => { if (!listAt) listAt = setTimeout(() => { listAt = 0; people2(); }, 300); } }) : null;
const joined = () => H ? H.live : [], alive = n => joined().some(p => low(p.nick) === low(n)), url = () => location.origin + '/play?' + (room !== 'main' ? 'c=' + encodeURIComponent(room) + '&' : '') + 'k=' + key;      // черга — хто раніше написав код
function link() {
  if (shut) return; const w = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/eggs'); w.binaryType = 'arraybuffer'; w.onopen = () => tell({ t: 'hello', role: 'host' });
  w.onmessage = e => { if (w !== ws) return; if (typeof e.data !== 'string') return H.bin(e.data); const m = JSON.parse(e.data); if (m.t === 'bye') { w.onmessage = w.onclose = null; try { w.close(); } catch { /* ок */ } ended(m.c); return; } if (m.t === 'hosted') { room = m.room || 'main'; H.json(m); if (!winner) enter(); people2(); } else if (m.t === 'key') { key = m.k; if (m.fresh) { renew = false; H.P.clear(); } ticket(); people2(); } else H.json(m); };
  w.onclose = e => { if (w === ws) ended(e.code); };
  const ended = code => { if (shut) return; if (code === 4002) { shut = true; run++; E2.SH = null; card('Игра открыта в другом окне', '', [['Вернуть сюда', 'go', () => { shut = false; link(); lobby(); }]]); return; } if (code === 4003) { shut = true; card('Нужен вход', 'Обнови страницу сайта и войди заново', []); return; } setTimeout(link, 1200); };
}
// у кожної гри своє посилання: ключ видає реле. again — нова гра: попередні учасники виходять, старе посилання більше не пускає
function enter(again) { if (again) { renew = true; key = ''; ticket(); } tell({ t: 'open', only: Q.get('only') || null, v: 2, k: key, fresh: renew }); }
function ticket() {
  const d = $('lob'), q = d.querySelector('.qr'); if (!q) return; const u = url(), t = u.replace(/^https?:\/\//, ''), e = d.querySelector('b'); q.innerHTML = key ? qrSvg(u) : ''; e.textContent = key ? t : ''; e.style.fontSize = 'calc(' + Math.min(2.35, 23.4 / (t.length * .66)).toFixed(2) + '*var(--u))'; d.querySelector('.cp').disabled = !key;
}
const PAINT = ['#FF4F8B', '#6B4DF0', '#FFB01F', '#1FAFE2', '#2FBF71', '#FF6B3D']; let seen = new Set();
// хто вже зайшов: оновлюємо список у лобі й кажемо кожному його місце
function people2() {
  const L = joined(); if (!E2.SH && !winner) L.forEach((p, i) => { const k = (i + 1) + '/' + L.length; if (p.said !== k) { p.said = k; tell({ t: 'to', id: p.id, m: { t: 'wait', pos: i + 1, n: L.length, max: MAX } }); } }); const c = $('jn-n'); if (!c) return; c.innerHTML = Math.min(L.length, MAX) + '<u>/' + MAX + '</u>';
  const b = $('jn-l'), top = L.slice(0, MAX).reverse(); b.textContent = ''; for (const p of top.slice(0, 60)) { const e = document.createElement('span'); e.textContent = p.nick; e.style.setProperty('--c', PAINT[p.id % PAINT.length]); if (!seen.has(p.id)) { seen.add(p.id); e.className = 'in'; } b.append(e); } if (!L.length) b.innerHTML = '<p>Ждём первых игроков</p>';
  const all = Math.min(MAX, L.length + (play ? 1 : 0)), r = document.querySelector('#lob .rn'); if (r) { const q = r.querySelectorAll('button'); r.querySelector('b').textContent = rounds || 'Авто'; q[0].disabled = !rounds; q[1].disabled = rounds >= MOST; const real = before(all) + 1; r.querySelector('small').textContent = all > 1 && real !== rounds ? 'Раунды: ' + (rounds ? 'пока ' : 'будет ') + real : 'Раунды'; }
  const few = L.length + (play ? 1 : 0) < 2 && !addBots, go = document.querySelector('#lob .go'); if (go) go.disabled = few; $('jn-w').textContent = $('lob').dataset.msg || (L.length > MAX ? 'Ещё ' + (L.length - MAX) + ' смотрят' : few ? 'Для старта нужны двое' : 'Первые ' + MAX + ' играют');
}
// лобі: сцену з яйцями видно, меню — лише по краях: ліворуч квиток з QR і посиланням, унизу стрічка з тими, хто вже зайшов, і старт
function join(msg) {
  const d = $('lob'); d.innerHTML = '<h1>' + 'Чипи Гайс'.replace(/\S/g, '<i>$&</i>') + '</h1><section class="tk"><div class="qr"></div><b></b><ol><li>Открой ссылку</li><li>Напиши код в чат</li></ol><div class="bb"><button type="button" class="cp">Скопировать ссылку</button><button type="button" class="cp nw">Сбросить</button></div></section><section class="ln"><div class="ct"><em id="jn-n"></em><small id="jn-w"></small></div><div id="jn-l"></div><div class="rn"><small>Раунды</small><div><button type="button" aria-label="Меньше раундов">−</button><b></b><button type="button" aria-label="Больше раундов">+</button></div></div><div class="gb"><label class="sw"><input type="checkbox"><i></i>Играть самому</label><button type="button" class="go">Начать</button></div></section>';
  ticket(); const cp = d.querySelector('.cp'), ck = d.querySelector('input'); cp.onclick = async () => { cp.textContent = await copyText(url()) ? 'Ссылка скопирована' : 'Не скопировалась'; setTimeout(() => { cp.textContent = 'Скопировать ссылку'; }, 1800); };
  const rn = d.querySelector('.rn'), [less, more] = rn.querySelectorAll('button'), turn = k => { rounds = Math.max(0, Math.min(MOST, rounds + k)); try { localStorage.setItem('eggs2_rounds', rounds); } catch { /* без сховища */ } people2(); }; less.onclick = () => turn(-1); more.onclick = () => turn(1);
  // «Сбросить»: усі виходять, посилання й QR нові. Є кого викидати — просимо натиснути ще раз
  const nw = d.querySelector('.nw'); let sure = 0; nw.onclick = () => { const ask = joined().length && !sure; clearTimeout(sure); sure = 0; nw.textContent = ask ? 'Точно?' : 'Сбросить'; nw.classList.toggle('sure', !!ask); if (ask) sure = setTimeout(() => { sure = 0; nw.textContent = 'Сбросить'; nw.classList.remove('sure'); }, 3000); else enter(true); };
  ck.checked = play; ck.onchange = () => { play = ck.checked; people2(); }; d.querySelector('.go').onclick = () => show(); seen = new Set(); d.dataset.msg = msg || ''; d.hidden = false;
}
const tick = (t, v, f) => { const l = document.createElement('label'), i = document.createElement('input'); i.type = 'checkbox'; i.checked = v; i.onchange = () => { f(i.checked); if (NET) people2(); }; l.append(i, t); return l; };
// ── раунд ──
function load(l, seats, seed, keepK) { level = { ...l, keep: keepK }; G = createGame({ level, seed, seats }); for (const e of G.eggs) { keep(e); e.pal = e.id % 14; e.pat = (e.id * 7 + 3) % 16; } S.load(level, G.W); acc = 0; eye = me >= 0 ? me : 0; manual = me >= 0; hold = 0; const e = G.eggs[eye]; C = [e.x, e.y + 1, e.z]; gy = e.y; pad.yaw = race() ? e.yaw : .5; tags.clear(); }
const seatsOf = L => L.map((p, i) => ({ id: p.id, nick: p.nick, bot: !p.me && !p.live, skill: p.skill, look: p.id }));
const wipe = on => { $('wipe').classList.toggle('off', !on); return new Promise(r => setTimeout(r, 400)); };
const over = my_ => new Promise(r => { const f = () => { if (my_ !== run) return r(false); if (G.phase === 'over') return r(true); setTimeout(f, 60); }; f(); });
function pass(L) {      // хто йде далі
  if (!race()) { const S = L.filter((_, i) => G.eggs[i].st !== 10); if (!level.final && S.length < G.need) S.push(...L.map((p, i) => [p, G.eggs[i].out, G.eggs[i].st]).filter(q => q[2] === 10).sort((a, b) => b[1] - a[1]).slice(0, G.need - S.length).map(q => q[0])); /* кілька впали в одну мить — місця, яких бракує, дістаються останнім */ return level.final ? S.sort((a, b) => G.eggs[L.indexOf(b)].y - G.eggs[L.indexOf(a)].y).slice(0, 1) : S; } const P = G.place.slice(); if (NET && level.final && !P.length) { const i = G.eggs.map((e, i) => i).filter(i => L[i].me || L[i].live && alive(L[i].nick)).sort((a, b) => G.eggs[b].best - G.eggs[a].best)[0]; if (i >= 0) return [L[i]]; }      // час вийшов — найдалі з тих, хто справді тут
  if (!P.length) P.push(...G.eggs.map((e, i) => i).sort((a, b) => G.eggs[b].best - G.eggs[a].best).slice(0, G.need)); return P.map(i => L[i]);
}
// голосування: три картинки, 12 секунд; без голосів — навмання
const B = createVote({ onPick: (c, was) => { if (H) H.pick(c, was); else { if (solo[was] > 0) solo[was]--; solo[c]++; B.counts(solo); } }, onSound: (k, v) => A.play(k, v || .7) }); let solo = [];
async function choice(id, L) {
  for (const k of ['tm', 'ps', 'who']) $(k).hidden = true; big('', ''); const ids = L.map(l => l.id); voting = true; pad.release(); solo = ids.map(() => 0); B.open(ids, POLL, POLL, H ? '' : 'Нажми на картинку'); if (H) H.vote(ids, POLL, n => B.counts(n)); await wait(POLL); if (id !== run) return null;
  let w; if (H) w = H.voted(); else { const m = Math.max(...solo), T = ids.map((_, i) => i).filter(i => solo[i] === m); w = T[rnd(T.length)]; } B.done(w); await wait(1700); if (id !== run) return null; await wipe(true); voting = false; B.close(); return L[w];
}
async function show() {
  const id = ++run, live = joined().slice(0, MAX), pool = NET ? live.map(p => p.nick) : names.length > MAX ? shuffle(names).slice(0, MAX) : shuffle(names); if (NET && addBots) for (let i = 1; pool.length < 40; i++) pool.push('Бот ' + i); if (play) pool[pool.length < MAX ? pool.length : MAX - 1] = my || 'Стример'; let L = pool.map((n, i) => ({ id: i, nick: n, me: play && n === (my || 'Стример'), live: i < live.length && live[i].nick === n, skill: rnd(1000) / 1000 })); if (L.length < 2) return lobby('Нужно хотя бы два участника');
  L = shuffle(L); L.forEach((p, i) => { p.id = i; });
  E2.SH = { n: L.length }; winner = null; $('card').hidden = $('lob').hidden = true; B.close(); voting = false; const n = before(L.length); order = Array(n).fill(null).concat(FINAL); const used = new Set();
  for (round = 0; round < order.length; round++) {
    let l = order[round]; if (!l && L.length < 3) { order.splice(round, order.length, FINAL); l = FINAL; } if (!l) { const own = round % 2 ? HOLD : RUN, not = own.filter(q => !used.has(q)), more = shuffle(RUN.concat(HOLD).filter(q => !used.has(q) && !own.includes(q))); l = await choice(id, shuffle(not).concat(more).slice(0, 3)); if (!l || id !== run) return; order[round] = l; used.add(l); } await wipe(true); if (id !== run) return; me = L.findIndex(p => p.me); const keepK = l.final ? .6 : part(L.length, order.length - 1 - round); load(l, seatsOf(L), Q.has('seed') ? +Q.get('seed') + round : rnd(1e6), keepK); if (H) { if (me >= 0) G.eggs[me].host = true; H.round(G, { level: l, keep: keepK, no: round + 1 }); } for (const k of ['tm', 'ps']) $(k).hidden = false; $('who').hidden = me >= 0; big(l.final ? 'Финал' : 'Раунд ' + (round + 1), l.hint); await wipe(false); if (!await over(id)) return;
    const N = pass(L), inn = me < 0 || N.some(p => p.me); if (H) H.end(N.map(p => L.indexOf(p)), L.length); if (l.final) { winner = N[0]; break; }
    A.play(me >= 0 && !inn ? 'bad' : 'good', .6); big(me >= 0 ? inn ? 'Ты прошёл!' : 'Ты выбыл' : 'Дальше: ' + N.length, me >= 0 ? 'Дальше: ' + N.length : 'из ' + L.length); await wait(3200); if (id !== run) return; L = N;
  }
  if (id !== run) return; const i = G.eggs.findIndex(e => e.id === winner.id); if (i >= 0) { eye = i; manual = true; } big('', ''); $('who').hidden = $('tm').hidden = $('ps').hidden = true; E2.SH = null; const real = H && winner.live && alive(winner.nick); if (H) { H.win(winner.nick, winner.id); tell({ t: 'over' }); if (real && parent !== window) parent.postMessage({ eggs: 'winner', nick: winner.nick }, location.origin); } await wait(900); if (id !== run) return; card(winner.nick, H && !real ? winner.me ? 'Победитель — сам стример, в победители не записан' : 'Первым пришёл бот, победитель не записан' : 'Победитель', H ? [['Новая игра', 'go', () => { lobby(); enter(true); }]] : [['Ещё раз', 'go', () => show()], ['В начало', 'q', () => lobby()]]);
}
function card(h, p, B, extra) { const c = $('card'); if (!extra) c.classList.remove('wide'); c.textContent = ''; const H = document.createElement('h1'), P = document.createElement('p'), R = document.createElement('div'); H.textContent = h; P.textContent = p; R.className = 'r'; for (const [t, k, f] of B) { const b = document.createElement('button'); b.className = k; b.textContent = t; b.onclick = f; R.append(b); } c.append(H, P); if (extra) c.append(extra); c.append(R); c.hidden = false; }
async function lobby(msg) {
  run++; voting = false; B.close(); E2.SH = null; winner = null; me = -1; if (H) { H.lobby(); for (const p of H.P.values()) p.said = ''; } round = 0; for (const k of ['tm', 'ps', 'who']) $(k).hidden = true; big('', ''); await wipe(true); if (!NET) names = await people(); load(RUN[rnd(RUN.length)], seatsOf(Array.from({ length: 40 }, (_, i) => ({ id: i, nick: '', skill: .7 }))), rnd(1e6), .6); await wipe(false);
  if (NET) { $('card').hidden = true; join(msg); people2(); E2.ready = true; return; }
  const l = tick('Играть самому', play, v => { play = v; });
  card('Чипи Гайс', msg || (names.length > MAX ? `Участников: ${names.length}. В игру попадут ${MAX} случайных` : `Участников: ${names.length}`), [['Начать', 'go', () => show()]], l); E2.ready = true;
}
// ── камера: у гонці за лідером, на арені — збоку на всіх; ‹ › — вибрати людину ──
function pick(d) { const n = G.eggs.length; for (let k = 1; k <= n; k++) { const i = (eye + d * k + n * k) % n; if (G.eggs[i].st < 9) { eye = i; manual = true; return; } } }
$('pv').onclick = () => pick(-1); $('nx').onclick = () => pick(1); $('ld').onclick = () => { manual = false; hold = 0; };
function choose(dt) {
  hold -= dt; const e = G.eggs[eye]; if (me >= 0 && G.eggs[me].st < 9) { eye = me; return; } if (e.st < 9 && (manual || hold > 0)) return; if (e.st >= 9 && G.phase === 'over') return; if (e.st >= 9) manual = false;
  let b = -1, m = -1e9; G.eggs.forEach((q, i) => { if (q.st >= 9) return; const v = race() ? q.prog : -Math.hypot(q.x, q.z); if (v > m) { m = v; b = i; } }); if (b >= 0 && b !== eye) { eye = b; hold = 4; }
}
const VIEW = { tiles: [33, .72], combs: [38, .6], ring: [30, .5], drums: [34, .42], walls: [27, .44] };
function camera(dt, a, now) {
  choose(dt); const e = G.eggs[eye], x = mixv(e.px, e.x, a), y = mixv(e.py, e.y, a), z = mixv(e.pz, e.z, a), own = eye === me && e.st < 9, near = own || manual || race() || G.phase === 'over' && winner; let fov = .98;
  if (near) {
    if (e.st !== 8) { const k = 1 - Math.exp(-dt * (own ? 14 : 5)); C[0] += (x - C[0]) * k; C[2] += (z - C[2]) * k; if (e.gr >= 0) gy = y; C[1] += (Math.max(y, race() ? gy - .8 : -4) + (winner && G.phase === 'over' ? .1 : 1.2) - C[1]) * (1 - Math.exp(-dt * 6)); }
    let want = pad.yaw; if (!own) { if (winner && G.phase === 'over') { const g = G.W.goal ? G.W.goal.p.n * 12 : -1; want = (g < 0 ? e.yaw + Math.PI : Math.atan2(x - G.W.X[g], z - G.W.X[g + 2])) + Math.sin(now * .0004) * .35; e.yaw = pad.yaw + Math.PI; } /* камера з боку переможця, приз — за його спиною */ else if (race()) { along(G.W, Math.max(.5, progress(G.W, C[0], C[2], e.prog)), O); want = Math.atan2(-O.dx, -O.dz); } else want = e.yaw; const d = want - pad.yaw; pad.yaw += (d - 2 * Math.PI * Math.round(d / 2 / Math.PI)) * Math.min(1, dt * 1.5); pad.pit += ((winner ? .12 : .42) - pad.pit) * Math.min(1, dt * 2); }
    const far = winner && G.phase === 'over' ? 5.6 : own ? 7.4 : race() ? 11 : 8.5, cp = Math.cos(pad.pit), d = [Math.sin(pad.yaw) * cp, Math.sin(pad.pit), Math.cos(pad.yaw) * cp], free = sweep(G.W, C[0], C[1] + .3, C[2], ...d, far, .3); cd += (Math.max(1.8, free) - cd) * (free < cd ? Math.min(1, dt * 30) : Math.min(1, dt * 4)); return { p: [C[0] + d[0] * cd, C[1] + .3 + d[1] * cd, C[2] + d[2] * cd], q: [pad.yaw, pad.pit], fov, f: [C[0] - d[0] * 9, C[1], C[2] - d[2] * 9] };
  }
  const [D, P] = VIEW[level.id] || [30, .5]; let cx = 0, cy = 0, cz = 0, n = 0; for (const q of G.eggs) if (q.st < 8) { cx += q.x; cy += q.y; cz += q.z; n++; } n = n || 1; const k = Math.min(1, dt * 1.2); C[0] += (cx / n * .6 - C[0]) * k; C[1] += (cy / n + .5 - C[1]) * k; C[2] += (cz / n * .6 - C[2]) * k;
  pad.yaw = level.id === 'walls' || level.id === 'drums' ? .45 + Math.sin(now * .00012) * .35 : now * .00006; const far = innerWidth < innerHeight ? D * 1.5 : D, d = [Math.sin(pad.yaw) * Math.cos(P), Math.sin(P), Math.cos(pad.yaw) * Math.cos(P)]; return { p: [C[0] + d[0] * far, C[1] + d[1] * far, C[2] + d[2] * far], q: [pad.yaw, P], fov: .8, f: C.slice() };
}
const tags = createTags(tg, touch);
// ── цикл ──
function live2(now, lob) {      // прожити такти до «зараз»
  acc += Math.min(H && !lob ? .5 : .1, (now - last) / 1000 || 0); last = now;
  while (acc >= 1 / 60) { acc -= 1 / 60; for (const e of G.eggs) keep(e); if (me >= 0 && G.eggs[me].st < 9) { const k = pad.key(); G.input(me, k.x, k.z, 0, k.b); } else pad.idle(); const net = H && !lob && H.G === G; if (net) H.before(); G.step(); if (net) H.after(); if (!lob) A.events(G.events, me, CAM); if (lob && G.phase === 'over') G.phase = 'run'; for (const e of G.eggs) if (Math.abs(e.x - e.px) + Math.abs(e.y - e.py) + Math.abs(e.z - e.pz) > 3) keep(e); }
}
// сховану вкладку браузер не малює, а гра в глядачів має йти: такти підганяє годинник з окремого потоку
if (NET) { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),16)'], { type: 'text/javascript' }))); w.onmessage = () => { const n = performance.now(); if (G && E2.SH && n - last > 20) live2(n, voting); }; }
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(.1, (now - was) / 1000 || 0); was = now; if (!G) { last = now; return; } const lob = !E2.SH && !winner || voting; live2(now, lob);
  pad.step(dt, own() ? G.eggs[me] : null); const a = acc * 60, cam = CAM = camera(dt, a, now); S.resize(Math.min(devicePixelRatio || 1, touch ? 1.6 : 2)); if (document.body.classList.contains('own') !== own()) document.body.classList.toggle('own', own()); S.frame({ t: G.t + a / 60, a, cam, focus: cam.f, list: G.eggs, dt }); tags.draw(G.eggs, S.vp, a, { hot: manual || race() ? eye : -1, show: winner ? eye : -1 }); if (lob || winner) return;
  const s = Math.max(0, G.tick) / 60 | 0, tx = (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0'); if ($('tm').textContent !== tx) $('tm').textContent = tx; const pl = level.final ? `Осталось ${race() ? G.eggs.length : G.left}` : race() ? `Финиш ${G.place.length} / ${G.need}` : `Осталось ${G.left} / ${G.need}`; if ($('ps').textContent !== pl) $('ps').textContent = pl; const nm = race() || manual ? G.eggs[eye].nick : 'Все участники'; if ($('nm').textContent !== nm) $('nm').textContent = nm; $('who').hidden = me >= 0 && G.eggs[me].st < 9;
  if (G.phase !== 'over') { if (G.tick >= -90 && G.tick < 0) { if (big(String(Math.ceil(-G.tick / 30)))) A.play('beep', .6); } else if (G.tick >= 0 && G.tick < 45) { if (big('ГО!')) A.play('go', .7); } else if (G.tick >= 45) big(me >= 0 && G.eggs[me].st === 9 ? (G.place.indexOf(me) + 1) + ' место' : me >= 0 && G.eggs[me].st === 10 && G.tick - G.eggs[me].out < 120 ? 'Выбыл' : ''); }
}
const mute = () => $('sn').classList.toggle('mute', A.muted); $('sn').onclick = () => { A.mute(!A.muted); mute(); }; mute();
const own = () => me >= 0 && !!E2.SH && !voting && G.eggs[me].st < 9;
if (touch) document.body.classList.add('touch');
addEventListener('keydown', e => { if (e.repeat || own() || !E2.SH) return; if (e.code === 'ArrowLeft') pick(-1); if (e.code === 'ArrowRight') pick(1); if (e.code === 'KeyL') { manual = false; hold = 0; } });
$('cl').onclick = () => { if (parent !== window) parent.postMessage({ eggs: 'close' }, location.origin); else if (E2.SH) lobby(); };
createStage(cv, { q: touch ? 0 : 2 }).then(async s => { S = s; if (NET) link(); await lobby(); if (Q.has('me')) show(); last = performance.now(); requestAnimationFrame(loop); }).catch(e => { $('err').style.display = 'grid'; $('err').textContent = 'Не получилось запустить игру: ' + (e.message || e); console.error(e); });
