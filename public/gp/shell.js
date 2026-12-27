/* ══════════════════════════════════════════════════════════════
   shell.js — сторінка стрімера «Гран-при»: вибір, хто їде → (лобі) → жеребкування → практика → гонка → підсумки.
   Картинку малює main.js (createGame, на 7 с пізніше за сервер), людей і саму гонку тримає сервер (/ws/gp, ws-gp.js), чесний вибір і запис переможця — панель (gp-host.js).

   Сторінка → панель:  ready · set {set} — змінили налаштування · pick {id, n, from: 'link'|'all', names, not} — обрати n пілотів · live {on} — пілотів обрано / знову лобі
                       winner {nick, plat, race} — перша жива людина перетнула лінію НА ЕКРАНІ · card — час показати картку переможця · close · full · error {text}
   Панель → сторінка:  init {set, only, main, pool} · pool {n} · pilots {id, pilots, pool} або {id, err} · again — «Рерол» · esc · bye — попередити сервер, що закриваємось
   Хто їде: 'all' — випадкові учасники розіграшу (обирає панель), 'link' — перші, хто зайшов за посиланням (лобі саме їде далі, коли місця зайняті).
   Ботів на вільні місця не садимо: хто не зайшов до старту — DNS (рахує сервер). Боти лишились тільки в показовому заїзді.
   Фази (body[data-st]): setup (перший екран) · lobby (лише 'link') · draw (жеребкування, воно ж завіса завантаження) · grid (практика) · race · end (підсумки на екрані)
   Сторінку перезавантажили — сервер 15 с тримає кімнату, а в hosted віддає все, щоб продовжити з того самого місця.
   ══════════════════════════════════════════════════════════════ */
import { qrSvg } from './qr.js'; import { copyText } from '../copy.js';
const $ = id => document.getElementById(id), P = new URLSearchParams(location.search), ROOT = document.documentElement, BODY = document.body;
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname), HOST = parent !== window && P.has('host');
const sleep = ms => new Promise(r => setTimeout(r, ms)), clock = () => performance.now();
const word = (n, a, b, c) => { const d = n % 100, e = n % 10; return d > 10 && d < 20 ? c : e === 1 ? a : e > 1 && e < 5 ? b : c; };   // 1 круг, 2 круга, 5 кругов
const num = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const mk = (par, cls, text, tag = 'div') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (tag === 'button') e.type = 'button'; if (par) par.append(e); return e; };
const say = (gp, more) => { if (HOST) parent.postMessage({ gp, ...more }, location.origin); };
const low = s => String(s).toLowerCase(), NAME = { kick: 'Kick', twitch: 'Twitch', youtube: 'YouTube' }, badge = p => '/assets/img/' + ({ youtube: 'yt', twitch: 'twitch' }[p] || 'kick') + '-badge.svg';
const LIM = { n: [2, 20], laps: [1, 5] }, COME = 90, CARD = 10000;   // COME — скільки секунд чекаємо того, кого обрали, а він ще не на сторінці; CARD — через скільки після підсумків з'являється картка панелі

const C = { n: 20, laps: 3, from: 'all' };              // налаштування заїзду
let st = 'setup', room = '', key = '', only = null, main = 'kick', pool = 0, crowd = new Map(), fresh = 0;
let cast = [], seats = [], sess = null, evs = [], buf = [], result = null, test = false, from = 'link', drawn = 0;   // drawn — зі скількох людей обирали
let won = null, cardAt = 0, sureAt = 0, want = null, landed = false, starting = 0, job = 0, bye = false;
let game = null, bad = '', shown = '', delay = 7;

// ── звук: гучність і «вимкнено» пам'ятає браузер; у лобі тихо, щоб не заважати стрімеру говорити ──
const S = { v: 0.8, m: 0 }, LEVEL = { setup: 0.2, lobby: 0.2, draw: 0.2, grid: 0.6 }; try { const o = JSON.parse(localStorage.getItem('gp_sound')) || {}; if (o.v > 0 && o.v <= 1) S.v = o.v; S.m = o.m ? 1 : 0; } catch (e) { /* без сховища */ }
function sound(save) {
  document.querySelector('.gs-snd').classList.toggle('mute', !!S.m); const x = S.m ? 0 : Math.round(S.v * 100); $('vol').value = x; $('vol').style.setProperty('--v', x + '%');
  if (game) game.setVolume(S.m || cab ? 0 : S.v * (LEVEL[st] || 1)); if (save) try { localStorage.setItem('gp_sound', JSON.stringify(S)); } catch (e) { /* без сховища */ }
}
const mute = () => { S.m = S.m ? 0 : 1; sound(true); };

const pre = () => st === 'setup' || st === 'lobby', stay0 = k => { try { if (k) sessionStorage.setItem('gp_step', k); return sessionStorage.getItem('gp_step'); } catch (e) { return ''; } };   // крок пам'ятаємо, щоб перезавантажена сторінка повернулась у те саме лобі
function go(k) { st = BODY.dataset.st = k; if (pre()) stay0(k); if (k !== 'end') $('end').hidden = true; if (k !== 'grid') BODY.classList.remove('allin'); if (pre() || k === 'end') cabOut(); sound(); meUi(); setTimeout(focusCab); say('live', { on: !pre() }); cam(); wake(); }
// ── стрімер сам за кермом. mine — хоче їхати; cab — його кабіна (сторінка пілота в iframe), поки вона є, ефір на паузі
let mine = false, cab = null, asked = 0; const myNick = () => (room && room !== 'main' ? room : 'Стример'), seated = () => cast.some(c => !c.bot && low(c.nick) === low(myNick()));
const focusCab = () => { if (cab) try { cab.contentWindow.focus(); } catch (e) { /* ще вантажиться */ } };
function drive() { if (cab || (asked && clock() - asked < 6000)) return; if (send({ t: 'me', nick: myNick(), plat: main })) asked = clock(); }      // сервер дасть місце (якщо ще немає) і token
function cabIn(k) { asked = 0; if (cab || st === 'end' || pre()) return; const f = cab = document.createElement('iframe'); f.title = 'Кабина'; f.allow = 'autoplay; fullscreen; gamepad'; f.src = '/gp?' + (room !== 'main' ? 'c=' + encodeURIComponent(room) + '&' : '') + 'k=' + key + '#me=' + k; f.onload = focusCab; $('cab').append(f); $('cab').hidden = false; BODY.classList.add('cab'); onAir(); list(); }
function cabOut() { asked = 0; if (!cab) return; cab.remove(); cab = null; $('cab').hidden = true; BODY.classList.remove('cab'); onAir(); list(); window.focus(); }
function onAir() { if (game && !bad) game.setPaused(!!cab); sound(); }
function meUi() { $('b-me').setAttribute('aria-checked', mine); const g = $('b-drive'); g.textContent = cab ? 'Показать трансляцию' : seated() ? 'За руль' : 'Играть самому'; const r = st === 'race' && !cab && !test && !result && seated(); $('c-me').hidden = $('c-sep').hidden = !r; }
addEventListener('message', e => { if (!cab || e.source !== cab.contentWindow || e.origin !== location.origin || !e.data) return; if (e.data.cab === 'tv') cabOut(); else if (e.data.cab === 'lost') { cabOut(); note('Не получилось сесть за руль — попробуйте ещё раз'); } });
let noteT = 0; function note(text) { const e = $('note'); e.hidden = true; e.textContent = text; void e.offsetWidth; e.hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { e.hidden = true; }, 4500); }
// довгий нік — вужчий кегль тієї самої родини; не вліз і так — трохи менший
function fit(list) {
  const long = list.filter(e => e.scrollWidth > e.clientWidth + 1); long.forEach(e => e.classList.add('x'));
  long.map(e => e.clientWidth / e.scrollWidth).forEach((k, i) => { if (k < 1) long[i].style.fontSize = Math.max(0.74, k * 0.99).toFixed(3) + 'em'; });
}

/* ═══ зв'язок із сервером: сам перепідключається, тримає його годинник ═══ */
let ws = null, up = false, off = false, tries = 0, nextAt = 0, heard = 0, pingAt = 0, shift = null, aim = 0, askedAt = 0; const pongs = [];
const raw = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }, send = o => { if (!up) { note('Нет связи с сервером — подождите пару секунд'); return false; } raw(o); return true; };
function connect() {
  if (off || ws) return; const q = ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws/gp'); q.binaryType = 'arraybuffer'; heard = clock(); tries++;
  q.onopen = () => { raw({ t: 'hello', role: 'host' }); };
  q.onmessage = e => {
    if (ws !== q) return; heard = clock(); if (typeof e.data !== 'string') return frames(e.data); let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && m.t === 'bye') { q.close(); q.onclose({ code: m.c }); return; }   // причина закриття: код сокета через Cloudflare не доходить
    if (m.t === 'pong') { const t = clock(), r = t - m.c; if (r >= 0 && r < 4000) { pongs.push([r, m.s + r / 2 - t]); if (pongs.length > 10) pongs.shift(); aim = pongs.reduce((a, b) => (b[0] < a[0] ? b : a))[1]; if (shift === null || Math.abs(aim - shift) > 400) shift = aim; } return; }
    try { message(m); } catch (x) { console.error('[gp]', m.t, x); }
  };
  q.onclose = e => {
    if (ws !== q) return; ws = null; up = false; if (off) return;
    if (e.code === 4002) { off = true; if (game) game.setVolume(0); return box('Открыто в другом окне', 'Эту гонку уже показывает другая страница.', 'Вернуть сюда', () => { off = false; $('err').hidden = true; sound(); connect(); }); }
    if (e.code === 4003) { off = true; return box('Нужен вход в панель', 'Сессия закончилась. Обновите панель, войдите заново и откройте гонку ещё раз.', '', null); }
    nextAt = clock() + Math.min(4000, 250 * 1.7 ** Math.min(tries, 6)); $('net').hidden = false;
  };
}
// час сервера, мс: поправку міняємо поволі, щоб картинка не смикалась
function now() { const t = clock(); if (shift === null) return Date.now(); const m = Math.min(1000, t - askedAt) * 0.02; askedAt = t; shift += Math.max(-m, Math.min(m, aim - shift)); return t + shift; }
addEventListener('online', () => { nextAt = 0; });

function message(m) {
  switch (m.t) {
    case 'hosted': return hosted(m);
    case 'add': crowd.set(m.id, { nick: m.nick, plat: m.plat }); fresh = m.id; return wall();
    case 'left': crowd.delete(m.id); return wall();
    case 'key': key = m.k; if (m.fresh) { crowd.clear(); fresh = 0; page = 0; fullAt = 0; } link(); return wall();   // у кожного заїзду своє посилання; fresh — попередні люди більше не в грі
    case 'cast': cast = m.cast; if (cab && !seated()) cabOut(); if (st === 'draw') paint(); return list();
    case 'st': seat(m.i, m); return list();
    case 'session': return session(m);
    case 'ev': evs.push(...m.e); if (shown && sess && shown === sess.key) game.events(m.e); return;
    case 'result': return done(m);
    case 'ticket': return cabIn(m.k);
    case 'err': note(m.m); starting = asked = 0; list(); if (st === 'draw' && want) { want = null; back(); } return;
    case 'closed': if (!bye && st !== 'end') { note('Сервер закрыл заезд — начните заново'); home(); } return;
    default:
  }
}
const openRoom = fresh => raw({ t: 'open', cfg: { seats: C.n, laps: C.laps, bots: false }, only, k: key, fresh: !!fresh });
function hosted(m) {
  up = true; tries = 0; $('net').hidden = true; pingAt = 0; const first = !room; room = m.room || 'main'; key = m.k || key; link(); crowd = new Map((m.list || []).map(p => [p.id, { nick: p.nick, plat: p.plat }])); fresh = 0; wall();
  if (!m.open || m.phase === 'lobby') {
    if (st === 'draw' && want) { openRoom(); raw(want); } else if (st === 'draw' || st === 'grid' || st === 'race') { note('Сервер перезапустился — начните заново'); home(); }
    else if (st === 'lobby') openRoom(); else if (first && m.open && C.from === 'link' && stay0() === 'lobby') { openRoom(); wait(); }
    return;
  }
  // гра вже йде: сторінку перезавантажили або блимнув зв'язок — далі прийдуть session і, можливо, result
  C.laps = m.cfg.laps; C.n = Math.max(LIM.n[0], m.cfg.seats); from = C.from; knobs(); cast = m.cast || []; seats = []; (m.st || []).forEach(q => seat(q.i, q)); list();
  if (pre()) { landed = true; if (m.phase === 'done') return raw({ t: 'again' }); curtain(cast.length); board(cast); $('who').textContent = 'Возвращаемся на трассу'; rows.forEach(r => r.e.classList.add('on')); paint(); go('draw'); }
}
function session(m) {
  const key = m.id + ':' + m.t0; if (sess && sess.key === key) { const add = (m.ev || []).slice(evs.length); evs.push(...add); if (shown === key && add.length) game.events(add); return; }   // те саме: просто блимнув зв'язок
  sess = { key, m }; evs = (m.ev || []).slice(); buf = []; result = null; want = null; starting = 0; sureAt = 0; cast = m.cast; test = m.kind === 'race' && cast.every(c => c.bot);
  if (m.kind === 'race') { won = null; if (!test) for (const c of cast) if (!c.bot) raced.add(low(c.nick)); if (st !== 'draw') go('race'); } else seats.forEach((q, i) => { q.best = (m.best && m.best[i]) || 0; });
  if (mine && !cab && st === 'draw' && m.kind !== 'race') drive();      // обрав «Играть самому» ще в лобі
  list(); attach();
}
// двійкові кадри: доки картинка не готова — тримаємо в себе (практики вистачить останніх секунд)
function frames(b) { if (!sess) return; if (shown === sess.key) return game.frames(b); buf.push(b); if (sess.m.kind !== 'race' && buf.length > 300) buf.shift(); }

/* ═══ картинка ═══ */
const webgl2 = () => { try { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return false; const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return true; } catch (e) { return false; } };
async function picture() {
  try {
    if (!webgl2()) throw { ru: 'Браузер не может показать 3D: включите аппаратное ускорение в его настройках и перезапустите браузер.' };
    await new Promise((r, j) => { const s = mk(null, '', null, 'script'); s.src = $('three').href; s.onload = r; s.onerror = () => j(new Error('import three')); document.head.append(s); });
    const own = LOCAL && P.get('main'), M = await import(own && /^(\/[\w.-]+)+\.m?js$/.test(own) ? own : './main.js'); delay = M.DELAY || 7;
    const g = await M.createGame({ canvas: $('cv'), hud: $('hud'), quality: P.has('q') ? +P.get('q') : 'auto', progress }); if (bye) return g.destroy();
    game = g; g.clock(now); if (cab) g.setPaused(true); g.on('results', finish); g.on('over', finish); progress(1, 'Готово'); sound(); attach();
  } catch (e) { broken(e); }
}
function progress(p, text) { const x = Math.max(0, Math.min(1, +p || 0)); for (const id of ['bar', 'l-bar']) $(id).style.transform = 'scaleX(' + x.toFixed(3) + ')'; $('pct').textContent = Math.round(x * 100) + '%'; if (text) { $('step').textContent = text; $('l-step').textContent = 'Готовим трассу: ' + text.toLowerCase(); } const b = document.querySelector('.gs-map .b'); if (b) b.style.strokeDashoffset = 1 - x; $('b-bots').disabled = !game; }
// що показувати: до вибору й у лобі — показовий заїзд ботів, далі — сесію сервера
function attach() {
  if (!game) { if (bad) enter(); return; }
  if (pre()) { if (shown !== 'demo') { shown = 'demo'; game.demo({ laps: 2 }).then(ok => { if (ok) BODY.classList.remove('nodemo'); }).catch(broken); } return; }
  if (!sess || shown === sess.key) return; const m = sess.m, k = buf.length ? new DataView(buf[0]).getUint32(1, true) : m.f0 || 0, late = m.kind === 'practice' && k > 6000;   // довга практика: запис починаємо з цього кадру, а не з нуля
  shown = sess.key; game.session(late ? { ...m, base: k, f0: k, ev: [] } : { ...m, ev: evs }, { pool: drawn > cast.length ? drawn : 0 }); BODY.classList.remove('nodemo'); for (const b of buf) game.frames(b); buf = []; if (result) game.result(result); enter();
}
// завіса відкривається, коли все приземлилось і є що показати
async function enter() { if (st !== 'draw' || !landed || !sess || !(game || bad)) return; const my = job; await sleep(900); if (st !== 'draw' || my !== job) return; go(sess.m.kind === 'race' ? 'race' : 'grid'); curtainOff(); list(); }
function broken(e) {
  if (bye) return; console.error('[gp]', e); const why = e && e.message ? String(e.message) : ''; bad = e && e.ru ? e.ru : /fetch|import|load|network|404/i.test(why) ? 'Не загрузились файлы гонки. Проверьте интернет.' : 'Картинка гонки сломалась. Сама гонка идёт на сервере — её можно показать заново.';
  try { if (game) game.setPaused(true); } catch (x) { /* вже зламано */ } $('l-step').textContent = ''; say('error', { text: bad + ' ' + why }); box('Нет картинки', bad, 'Перезапустить картинку', () => { bye = true; location.reload(); }, e && e.ru ? '' : why); attach();   // сервер тримає гонку 15 с — встигнемо повернутись
}
// одна помилка в кадрі — дрібниця, помилка в кожному кадрі — картинка стоїть
let errs = 0, errT = 0; const oops = e => { if (bad || !game) return; const t = clock(); if (t - errT > 3000) { errs = 0; errT = t; } if (++errs > 20) broken(e); };
addEventListener('error', e => { if (e.error) oops(e.error); }); addEventListener('unhandledrejection', e => oops(e.reason));
$('cv').addEventListener('webglcontextlost', () => { if (!bye && !bad) broken({ ru: 'Видеокарта перезапустилась. Гонка идёт на сервере — перезапустите картинку.' }); });

/* ═══ лобі ═══ */
const url = () => location.origin + '/play?' + (room && room !== 'main' ? 'c=' + encodeURIComponent(room) + '&' : '') + 'k=' + key;
// «Сбросить»: усі, хто зайшов, виходять, посилання й QR міняються. Є кого викидати — питаємо другим натисканням
let sureT = 0; function renew() {
  const b = $('b-new'), ask = crowd.size && !sureT; clearTimeout(sureT); sureT = 0; b.textContent = ask ? 'Точно сбросить?' : 'Сбросить'; b.classList.toggle('sure', !!ask);
  if (ask) { sureT = setTimeout(() => { sureT = 0; b.textContent = 'Сбросить'; b.classList.remove('sure'); }, 3000); return; } if (st !== 'lobby') return; if (!up) return note('Нет связи с сервером — подождите пару секунд');
  key = ''; link(); openRoom(true); auto = true; fullAt = 0; note('Все вышли, ссылка новая');
}
function link() {
  if (!key) { for (const id of ['url', 'url2', 'qr', 'qr2']) $(id).textContent = ''; return; } const u = url(), e = $('url'); $('url2').textContent = e.textContent = u.replace(/^https?:\/\//, ''); e.style.fontSize = ''; const k = (e.parentNode.clientWidth * 0.925) / e.scrollWidth; if (k < 1) e.style.fontSize = 'calc(' + (100 * k).toFixed(1) + ' * var(--g))'; $('qr2').innerHTML = $('qr').innerHTML = qrSvg(u); }
// стіна ніків: місця сталі, нові — в кінець; не вміщаються — гортаємо сторінками, а коли хтось зайшов — показуємо його
// черга за посиланням: хто раніше зайшов; хто вже їхав сьогодні — після тих, хто ще ні
const raced = new Set(), queue = () => { const A = [...crowd].filter(a => !mine || low(a[1].nick) !== low(myNick())), old = a => (raced.has(low(a[1].nick)) ? 1 : 0); return A.map((a, i) => [a, i]).sort((x, y) => old(x[0]) - old(y[0]) || x[1] - y[1]).map(x => x[0]); };
let page = 0, turnAt = 0, wallR = 0; const wall = () => { cancelAnimationFrame(wallR); wallR = requestAnimationFrame(drawWall); };
function drawWall() {
  const A = [...(mine ? [[-1, { nick: myNick(), plat: main }]] : []), ...queue()], n = A.length, box = $('names'), many = new Set(A.map(a => a[1].plat)).size > 1; $('w-n').textContent = num(n) + ' / ' + C.n; $('b-pick').disabled = n <= (mine ? 1 : 0); meUi(); const last = fresh && crowd.get(fresh);
  if (last) { $('w-last').textContent = 'Только что заехал '; mk($('w-last'), '', last.nick, 'b'); } else $('w-last').textContent = n >= C.n ? 'Все места заняты' : n ? 'Едут первые ' + C.n : 'Пока никого — ждём первых пилотов';
  const g = Math.min(innerHeight / 1080, innerWidth / 1920), H = box.clientHeight / g; let k = null; for (const q of [[2, 54, 6], [3, 38, 5], [4, 31, 4]]) { k = { c: q[0], h: q[1], g: q[2], per: q[0] * Math.max(1, Math.floor((H + q[2]) / (q[1] + q[2]))) }; if (A.length <= k.per) break; }
  const pages = Math.max(1, Math.ceil(A.length / k.per)); if (last) { page = pages - 1; turnAt = clock() + 6000; } if (page >= pages) page = 0; $('w-page').textContent = pages > 1 ? (page + 1) + ' / ' + pages : '';
  for (const [a, v] of [['--cols', k.c], ['--h', k.h], ['--gap', k.g]]) box.style.setProperty(a, v); box.textContent = '';
  for (const [j, [id, p]] of A.slice(page * k.per, (page + 1) * k.per).entries()) { const e = mk(box, (id === fresh ? 'new' : '') + (page * k.per + j < C.n ? '' : ' late')); mk(e, 'nk', p.nick, 'span'); if (many) { const i = mk(e, '', null, 'img'); i.alt = ''; i.src = badge(p.plat); } } fit([...box.querySelectorAll('.nk')]);
}
function knobs() {
  for (const k in LIM) for (const e of document.querySelectorAll('.v-' + k)) e.textContent = C[k]; for (const b of $('s-from').children) { const on = b.dataset.v === C.from; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  const k = Math.min(C.n, pool || C.n); $('s-pool').textContent = !HOST ? '' : pool ? k + ' из ' + num(pool) : 'В розыгрыше пока никого'; $('s-first').textContent = word(C.n, 'Первый ', 'Первые ', 'Первые ') + C.n; $('b-next').textContent = C.from === 'all' ? 'Выбрать пилотов' : 'Открыть вход'; $('b-bots').disabled = !game;
}
function setup(k, v) { C[k] = v; knobs(); say('set', { set: { ...C } }); if (up) raw({ t: 'cfg', seats: C.n, laps: C.laps, bots: false }); if (st === 'lobby') wall(); }
document.querySelectorAll('.lb-num button').forEach(b => { b.onclick = () => { const k = b.dataset.k; setup(k, Math.max(LIM[k][0], Math.min(LIM[k][1], C[k] + +b.dataset.d))); }; });
for (const b of $('s-from').children) b.onclick = () => setup('from', b.dataset.v);

$('b-me').onclick = e => { e.currentTarget.blur(); mine = !mine; meUi(); if (st === 'lobby') wall(); };
let auto = false, fullAt = 0;                                          // auto — місця зайняті: їдемо самі, без кнопки
function reset() { job++; cast = []; seats = []; sess = null; evs = []; buf = []; result = null; want = null; won = null; cardAt = sureAt = starting = 0; test = false; landed = false; auto = false; fullAt = 0; curtainOff(); }
function home() { reset(); knobs(); go('setup'); attach(); }                  // перший екран
function wait() { reset(); auto = true; go('lobby'); link(); wall(); attach(); }     // лобі: чекаємо перших за посиланням
const back = () => { if (from !== 'link') return home(); wait(); auto = false; };
function next() {
  if (st !== 'setup') return; if (!up) return note('Нет связи с сервером — подождите пару секунд'); if (C.from === 'all' && HOST && !pool) return note('В розыгрыше пока нет участников');
  openRoom(); if (C.from === 'all') return pick(); wait();
}

/* ═══ вибір пілотів: обирає панель (random.org), сторінка показує ═══ */
let asks = new Map(), askN = 0;
function ask(q) {
  if (!HOST) {   // без панелі — для перевірок
    const a = q.names.filter(p => !q.not.includes(low(p.nick))); for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return Promise.resolve(a.length ? { pilots: a.slice(0, q.n), pool: a.length } : { err: 'Больше некого выбрать' });
  }
  return new Promise(r => { const id = ++askN; asks.set(id, r); setTimeout(() => { if (asks.delete(id)) r({ err: 'Панель не ответила — попробуйте ещё раз' }); }, 20000); say('pick', { id, ...q }); });
}
const people = () => [...crowd.values()].map(p => ({ nick: p.nick, plat: p.plat }));
let rows = [];
function curtain(n) {   // порожня решітка й дані заїзду
  const g = $('rows'), one = n <= 10; g.textContent = ''; g.className = 'gs-rows' + (one ? ' one' : ''); g.style.setProperty('--h', one ? Math.min(92, Math.floor(676 / n) - 6) : 61); for (let i = 0; i < n; i++) mk(g, 'gs-cell');
  const f = $('facts'); f.textContent = ''; [[n, word(n, 'пилот', 'пилота', 'пилотов')], [C.laps, word(C.laps, 'круг', 'круга', 'кругов')]].forEach(([v, t], i) => { const e = mk(f); e.style.setProperty('--i', i); mk(e, '', v, 'b'); mk(e, '', t, 'span'); });
  document.querySelector('.gs-prog').hidden = !!game; const d = $('draw'); d.hidden = false; d.className = 'gs-load in';
}
function curtainOff() { const d = $('draw'); if (d.hidden || d.classList.contains('out')) return; d.className = 'gs-load out'; setTimeout(() => { if (d.classList.contains('out')) d.hidden = true; }, 900); }
function board(P) {
  const many = new Set(P.filter(p => !p.bot).map(p => p.plat)).size > 1;
  rows = P.map((p, i) => { const c = $('rows').children[i]; c.textContent = ''; const e = mk(c, 'gs-row' + (p.bot ? ' bot' : '')), q = mk(e); e.style.setProperty('--i', i); mk(q, 'br'); const nk = mk(q, 'nk', p.nick, 'span'); if (many && !p.bot) { const im = mk(q, '', null, 'img'); im.alt = ''; im.src = badge(p.plat); } return { e, nk, no: mk(q, 'no', '', 'b') }; }); rows.forEach(r => { r.nk.style.fontSize = ''; });
  const long = rows.map(r => r.nk).filter(e => e.scrollWidth > e.clientWidth + 1); long.forEach(e => e.classList.add('x')); long.map(e => e.clientWidth / e.scrollWidth).forEach((k, i) => { if (k < 1) long[i].style.fontSize = 'calc(var(--h) * ' + (0.67 * Math.max(0.74, k * 0.99)).toFixed(3) + ' * var(--g))'; });
}
let tint = null; const colors = () => tint || (tint = Promise.all([import('./brands.js'), import('./hud.js')]).then(([b, h]) => h.teamColors(b.TEAMS)));
const ink = h => { const L = [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2); return 0.21 * L[0] + 0.72 * L[1] + 0.07 * L[2] > 0.3 ? '#0c0f11' : '#fff'; };
async function paint() { try { const K = await colors(); if (st !== 'draw' || rows.length !== cast.length) return; cast.forEach((c, i) => { const r = rows[i], h = K[c.team] || '#9aa3ab'; r.no.textContent = c.num; r.e.style.setProperty('--c', h); r.e.style.setProperty('--ci', ink(h)); }); $('rows').classList.add('cast'); } catch (e) { console.warn('[gp] цвета', e); } }

async function pick() {
  if (!pre()) return; if (!up) return note('Нет связи с сервером — подождите пару секунд'); from = C.from; const first = from === 'link', plus = mine ? 1 : 0, room4 = C.n - plus, Q = queue().slice(0, room4).map(([, p]) => ({ nick: p.nick, plat: p.plat }));
  if (first && !Q.length) return note('Пока никто не зашёл. Скиньте ссылку в чат');
  const my = ++job; landed = false; go('draw'); curtain(first ? Q.length + plus : (HOST ? Math.min(room4, pool) : room4) + plus); $('who').textContent = first ? 'Первые по ссылке' : 'Случайный выбор…';
  const r = first ? { pilots: Q, pool: 0 } : await ask({ n: room4, from, names: people(), not: [] }); if (my !== job) return; if (r.err) { note(r.err); return back(); }
  if (plus) r.pilots = r.pilots.filter(p => low(p.nick) !== low(myNick())); const k = r.pilots.length, n = k + plus; if (!k) { note('Некого выбрать: кроме вас, участников нет'); return back(); } if (plus) r.pilots = [{ nick: myNick(), plat: main }, ...r.pilots]; drawn = r.pool; if (n !== $('rows').children.length) curtain(n);
  if (first) $('who').innerHTML = word(k, 'Едет первый', 'Едут первые', 'Едут первые') + ' <b>' + k + '</b> по ссылке'; else $('who').innerHTML = 'Случайно ' + word(k, 'выбран', 'выбраны', 'выбраны') + ' <b>' + k + '</b> из <b>' + num(r.pool) + '</b> ' + word(r.pool, 'участника', 'участников', 'участников') + (only ? ' ' + NAME[only === 'yt' ? 'youtube' : main] : '');
  board(r.pilots); const step = Math.min(450, (first ? 1800 : 4200) / n); await sleep(600);
  for (let i = 0; i < n; i++) { if (my !== job) return; rows[i].e.classList.add('on'); await sleep(step); } if (my !== job) return;
  landed = true; want = { t: 'seats', pilots: r.pilots }; if (up) raw(want);   // немає зв'язку — підуть одразу після hosted
  setTimeout(() => { if (my === job && st === 'draw' && want) { note('Сервер не ответил — попробуйте ещё раз'); back(); } }, 15000);
}

/* ═══ практика: хто готовий, заміна, старт ═══ */
let open = -1, laps = [];
function seat(i, m) { const q = seats[i] || (seats[i] = { best: 0 }); if (m.st === 'wait' && q.st !== 'wait') q.at = clock(); if (m.st === 'wait' || m.st === 'bot') q.best = 0; q.st = m.st; q.p = m.p; }
const lap = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(3).padStart(6, '0'), late = q => q && q.st === 'wait' && clock() - q.at > COME * 1000;
function list() {
  if (st !== 'grid' && st !== 'draw') return; meUi(); const box = $('g-rows'), n = cast.length; if (!n) return; const H = Math.min(44, ((innerHeight * 0.92) / Math.min(innerHeight / 1080, innerWidth / 1400) - 104 - 54 - 104 - 92 - (cab && !$('join').hidden ? 200 : 0)) / n); box.style.setProperty('--h', H.toFixed(1));
  while (box.children.length > n) box.lastChild.remove(); while (box.children.length < n) { const i = box.children.length, e = mk(box, 'gl-r'); mk(e, '', null, 'i'); mk(e, 'nk', '', 'span').style.display = 'block'; mk(e, '', '', 'em'); const s = mk(e, 'bt', null, 'span'); mk(s, '', '', 'button').onclick = x => { x.stopPropagation(); swap([i]); }; e.onclick = () => { open = open === i ? -1 : i; list(); }; }
  const here = new Set([...crowd.values()].map(p => low(p.nick)));   // «gone» у сервера — і хто закрив сторінку, і хто на ній, але не торкається керма
  let ready = 0, live = 0, miss = 0, no = 0; const best = Math.min(...seats.map(q => (q && q.best) || Infinity));
  cast.forEach((c, i) => {
    const e = box.children[i], q = seats[i] || {}, s = c.bot ? 'bot' : q.st || 'wait'; if (!c.bot) { live++; if (s === 'ready') ready++; if (late(q) || s === 'gone') miss++; if (s === 'wait' || (s === 'gone' && !here.has(low(c.nick)))) no++; }
    e.className = 'gl-r ' + s + (late(q) ? ' late' : '') + (q.best && s === 'ready' ? (q.best === best ? '' : ' lap') : '') + (open === i ? ' open' : ''); const nk = e.children[1]; if (nk.textContent !== c.nick) { nk.textContent = c.nick; nk.classList.remove('x'); nk.style.fontSize = ''; fit([nk]); }
    e.children[2].textContent = s === 'bot' ? 'бот' : s === 'ready' ? (q.best ? lap(q.best) : 'готов') : s === 'load' ? 'загружается ' + (q.p | 0) + ' %' : s === 'gone' ? (here.has(low(c.nick)) ? 'не рулит' : 'вышел') : late(q) ? 'не пришёл' : 'ждём ' + Math.max(0, Math.ceil(COME - (clock() - (q.at || clock())) / 1000)) + ' с'; e.style.setProperty('--p', s === 'load' ? (q.p || 0) / 100 : 0);
    e.querySelector('.bt').firstChild.textContent = 'Заменить'; if (tint) tint.then(K => e.style.setProperty('--c', K[c.team]));
  });
  $('g-n').textContent = 'готовы ' + ready + ' из ' + live; $('b-miss').hidden = !miss; $('b-miss').textContent = 'Заменить, кого нет: ' + miss; $('b-start').firstChild.textContent = starting ? 'Стартуем…' : 'Старт гонки'; $('b-dns').hidden = !no || !!starting; $('b-dns').textContent = 'кого нет — DNS: ' + no; $('b-start').disabled = !!starting; $('join').hidden = !no; BODY.classList.toggle('allin', st === 'grid' && live > 0 && ready === live && !starting);
}
let swapping = false;
async function swap(I) {
  open = -1; list(); if (swapping || st !== 'grid') return; swapping = true; const my = job, r = await ask({ n: I.length, from, names: people(), not: cast.filter(c => !c.bot).map(c => low(c.nick)) }); swapping = false; if (my !== job || st !== 'grid') return; if (r.err) return note(r.err);
  r.pilots.forEach((p, k) => send({ t: 'swap', i: I[k], pilot: p })); if (r.pilots.length < I.length) note('Нашлось только ' + r.pilots.length + '');
}
function start() { if (st !== 'grid' || starting) return; if (send({ t: 'start' })) { starting = clock(); list(); } }
function bots() { if (st !== 'setup' || starting || !game) return; if (up) openRoom(); if (send({ t: 'start', test: true })) starting = clock(); }

/* ═══ фініш ═══ */
function record(p) { if (won || !p || !p.nick) return; won = p; cardAt = clock() + 75000; say('winner', { nick: p.nick, plat: p.plat, race: sess ? sess.key + ':' + room : '' }); }
const card = () => { if (cardAt) { cardAt = 0; say('card'); } };
// хто виграв — вирішує лише сервер (подія winner, потім result): перша людина, яка справді їхала. Картинка своїм 'flag' показує першого не-бота — це може бути й порожнє місце під автопілотом
const winEv = () => evs.find(e => e.type === 'winner'), prize = () => { const i = test || !sess || sess.m.kind !== 'race' ? null : result ? result.winner : (winEv() || {}).a; return i == null ? null : cast[i]; };
// підсумок сервера приходить раніше, ніж фініш на екрані: лише тримаємо його; sureAt — запасний шлях, якщо вкладка схована або картинки немає
function done(m) { result = m; if (cab) setTimeout(cabOut, 2500); if (game && sess && shown === sess.key) game.result(m); sureAt = clock() + (bad ? delay * 1000 : 30000); }
function finish() {
  if (st !== 'race') return; if (!won) record(prize()); if (won) cardAt = clock() + CARD; go('end'); $('end').hidden = false;
  $('end-t').hidden = !!won; $('end-t').textContent = test ? 'Это был показ: розыгрыша не было' : seated() ? 'Из зрителей никто не проехал — розыгрыш без победителя' : 'Победили боты — розыгрыш без победителя'; $('b-again').textContent = test ? 'К настройкам' : 'Ещё гонка';
}
function again() { if (bye) return; card(); raw({ t: 'again' }); if (test && !crowd.size) raw({ t: 'close' }); home(); }
function quit() { if (bye) return; if (!won) record(prize()); card(); raw({ t: 'close' }); bye = off = true; say('close'); if (!HOST) home(); }

/* ═══ питання, помилки, кнопки, клавіші ═══ */
let retry = null; function box(h, t, b, f, small = '') { $('err-h').textContent = h; $('err-t').textContent = t; $('err-s').textContent = small.slice(0, 220); $('b-retry').textContent = b; $('b-retry').hidden = !b; retry = f; $('ask').hidden = true; $('err').classList.toggle('over', !pre()); $('err').hidden = false; wake(); }
function leave() {
  if (st === 'race' && test) return again(); if (st === 'end' || won || (pre() && !crowd.size)) return quit(); const n = crowd.size, L = pre(), R = st === 'race';
  $('ask-h').textContent = L ? 'В паддоке ' + num(n) + ' ' + word(n, 'пилот', 'пилота', 'пилотов') : R ? 'Гонка ещё идёт' : 'Пилоты уже выбраны'; $('ask-t').textContent = L ? 'Закрыть «Гран-при»?' : R ? 'Закрыть без победителя?' : 'Закрыть заезд?'; if (R && prize()) $('ask-t').textContent = 'Закрыть, не досмотрев финиш?';
  $('b-back').hidden = L; $('ask').hidden = false; wake(); $('b-stay').focus();
}
const stay = () => { $('ask').hidden = true; wake(); }, esc = () => { if (!$('err').hidden) return; if (!$('ask').hidden) stay(); else if (open >= 0) { open = -1; list(); } else leave(); };
const full = () => { if (HOST) return say('full'); if (document.fullscreenElement) document.exitFullscreen(); else ROOT.requestFullscreen().catch(() => {}); };   // у панелі — вся панель: картка переможця має лишатися поверх гонки
const on = (id, f) => { $(id).onclick = e => { e.currentTarget.blur(); f(); }; };
on('b-next', next); on('b-setup', home); on('b-new', renew); on('b-pick', pick); on('b-bots', bots); for (const id of ['b-copy', 'b-copy2']) on(id, async () => { if (!key) return note('Ссылка ещё готовится — подождите секунду'); const b = $(id), ok = await copyText(url()); note(ok ? 'Ссылка скопирована' : url()); if (!ok) return; b.textContent = 'Скопировано'; setTimeout(() => { b.textContent = 'Скопировать ссылку'; }, 1800); });
on('b-drive', () => (cab ? cabOut() : drive())); on('c-me', drive); addEventListener('click', () => setTimeout(() => { if (cab && $('ask').hidden && $('err').hidden) focusCab(); })); on('b-start', start); on('b-miss', () => swap(cast.map((c, i) => i).filter(i => !cast[i].bot && (late(seats[i]) || (seats[i] || {}).st === 'gone'))));
on('b-snd', mute); on('b-full', full); on('b-close', leave); on('b-again', again); on('b-quit', quit); on('b-stay', stay); on('b-back', () => { stay(); again(); }); on('b-leave', quit); on('b-retry', () => retry && retry()); on('b-exit', quit);
$('ask').addEventListener('click', e => { if (e.target === $('ask')) stay(); }); $('vol').addEventListener('input', e => { const v = +e.target.value / 100; S.m = v > 0 ? 0 : 1; if (v > 0) S.v = v; sound(true); });
addEventListener('keydown', e => { if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === 'Escape') { e.preventDefault(); esc(); } else if (e.code === 'KeyM') mute(); else if (e.code === 'KeyF') full(); else keys(e); });
// мишка стоїть 2,4 с — ховаємо кнопки й курсор (у лобі — ніколи); браузер шле pointermove і без руху мишки — такі не рахуємо
let idle = 0, mx = null, my = 0; const quiet = () => { if (!pre() && $('ask').hidden && $('err').hidden && !$('top').matches(':hover') && !$('cb').matches(':hover')) BODY.classList.add('quiet'); };
function wake() { BODY.classList.remove('quiet'); clearTimeout(idle); idle = setTimeout(quiet, 2400); }
addEventListener('pointermove', e => { const d = mx === null ? 0 : Math.abs(e.screenX - mx) + Math.abs(e.screenY - my); mx = e.screenX; my = e.screenY; if (d > 1) wake(); }); addEventListener('pointerdown', wake); document.addEventListener('pointerleave', quiet);
let rz = 0; addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (game) game.resize(); link(); wall(); list(); }); });
addEventListener('beforeunload', e => { if (!bye && (!pre() || crowd.size)) { e.preventDefault(); e.returnValue = ''; } }); addEventListener('pagehide', () => { bye = true; try { if (game) game.destroy(); } catch (e) { /* уже звільнено */ } });

/* ═══ камера стрімера: режисер сам або пілот, якого обрав стрімер ═══ */
const tower = () => [...document.querySelectorAll('#hud .gh-rw:not(.dns)')], eye = () => (game && !cab && (st === 'grid' || st === 'race') ? game.watching : null);
// порядок — як у таблиці на екрані; у практиці — лише ті, хто вже на трасі
function line() { return tower().map((e, i) => ({ i, y: parseFloat((/translateY\((-?[\d.]+)/.exec(e.style.transform) || [])[1]) || 0, no: e.classList.contains('ot') || (st === 'grid' && (seats[i] || {}).st !== 'ready' && !(cast[i] || {}).bot) })).filter(q => !q.no).sort((a, b) => a.y - b.y).map(q => q.i); }
function cam() { const q = eye(), i = q && q.car >= 0 ? q.car : -1; $('cb').hidden = !q; if (!q) return; $('c-nick').textContent = i < 0 ? 'сам выбирает кадр' : (cast[i] || {}).nick || ''; $('c-auto').classList.toggle('on', i < 0); for (const b of $('cb').querySelectorAll('[data-c]')) b.classList.toggle('on', i >= 0 && b.dataset.c === q.cam); }
function watch(i, c) { if (!eye()) return; game.watch(i, c); cam(); }
const seen = () => { const q = eye(); if (!q) return -1; if (q.car >= 0) return q.car; const f = game.P.V.focus; return f >= 0 ? f : line()[0] ?? -1; };      // кого показує режисер зараз — з нього й починаємо
const turn = d => { const L = line(); if (!L.length) return; const k = L.indexOf(seen()); watch(L[k < 0 ? 0 : (k + d + L.length) % L.length]); }, lens = c => { const i = seen(); if (i >= 0) watch(i, c); };
function keys(e) { if (!eye() || (e.target.matches && e.target.matches('input'))) return; const k = e.key, c = { 1: 'tv', 2: 'onboard', 3: 'chase', 4: 'heli' }[k]; if (k === 'ArrowUp' || k === 'ArrowLeft') turn(-1); else if (k === 'ArrowDown' || k === 'ArrowRight') turn(1); else if (c) lens(c); else if (k === '0' || e.code === 'KeyR') watch(-1); else return; e.preventDefault(); wake(); }
on('c-prev', () => turn(-1)); on('c-next', () => turn(1)); on('c-auto', () => watch(-1)); for (const b of $('cb').querySelectorAll('[data-c]')) b.onclick = () => { b.blur(); lens(b.dataset.c); };
$('hud').addEventListener('click', e => { const r = e.target.closest('.gh-rw:not(.dns)'), i = r ? tower().indexOf(r) : -1; if (i >= 0) { const q = eye(); watch(q && q.car === i ? -1 : i); } });      // клік по пілоту в таблиці; ще раз по ньому — назад до режисера

/* ═══ двічі на секунду — у Worker, бо таймери схованої вкладки браузер присипляє ═══ */
function tick() {
  const t = clock(); if (!off) { if (!ws) { if (t >= nextAt) connect(); } else if (ws.readyState === 1) { if (t >= pingAt) { pingAt = t + (pongs.length < 6 ? 400 : 3000); raw({ t: 'ping', c: t }); } if (t - heard > 10000) { const q = ws; ws = null; up = false; nextAt = 0; $('net').hidden = false; try { q.close(); } catch (e) { /* уже закрито */ } } } }
  if (cardAt && t >= cardAt) card(); if (sureAt && t >= sureAt) { sureAt = 0; if (st === 'race') { if (!won) record(prize()); if (bad || cab || document.hidden) finish(); } }
  if (st === 'lobby' && auto) { if (queue().length + (mine ? 1 : 0) < C.n) fullAt = 0; else if (!fullAt) fullAt = t; else if (t - fullAt > 2500) { auto = false; pick(); } } cam();
  if (st === 'lobby' && crowd.size && t >= turnAt) { turnAt = t + 6000; if ($('w-page').textContent) { page++; fresh = 0; wall(); } } if (starting && t - starting > 8000) { starting = 0; list(); }
  if (st === 'race' && !won && !test) { const e = winEv(); if (e && (now() - sess.m.t0) / 1000 - delay >= e.t) record(prize()); }   // записуємо тієї миті, коли він перетинає лінію на екрані
  if (st === 'grid') { const w = sess && sess.m.kind === 'practice' ? (now() - sess.m.t0) / 1000 - delay : -1; for (const e of evs) if (e.type === 'laptime' && !e.seen && e.t <= w) { e.seen = 1; const q = seats[e.a]; if (q && q.st !== 'bot' && (!q.best || e.time < q.best)) q.best = e.time; } list(); }   // час кола — коли його видно на екрані
}
try { new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 500)'], { type: 'text/javascript' }))).onmessage = tick; } catch (e) { setInterval(tick, 500); }

/* ═══ запуск ═══ */
import('./track.js').then(({ buildTrack }) => {   // обрис траси на завісі: смуга завантаження «проїжджає» коло
  const T = buildTrack(), B = T.bounds, m = $('map'), k = 17, x = T.x[0], z = T.z[0], nx = T.nx[0] * k, nz = T.nz[0] * k, c = T.corners.length; let d = ''; for (let i = 0; i < T.N; i += 5) d += (i ? 'L' : 'M') + T.x[i].toFixed(1) + ' ' + T.z[i].toFixed(1);
  m.setAttribute('viewBox', [B.x0 - 8, B.z0 - 20, B.x1 - B.x0 + 16, B.z1 - B.z0 + 28].join(' ')); m.setAttribute('preserveAspectRatio', 'xMinYMin'); m.innerHTML = '<path class="a" d="' + d + 'Z"/><path class="b" pathLength="1" d="' + d + 'Z"/><path class="s" d="M' + (x - nx) + ' ' + (z - nz) + 'L' + (x + nx) + ' ' + (z + nz) + '"/>'; if (game) document.querySelector('.gs-map .b').style.strokeDashoffset = 0;
  $('lap').textContent = 'Круг ' + (T.L / 1000).toFixed(2).replace('.', ',') + ' км, ' + c + ' ' + word(c, 'поворот', 'поворота', 'поворотов');
}).catch(() => { /* без карти теж добре */ });
const fonts = Promise.race([sleep(1200), (async () => { const l = $('gf'); if (l.media !== 'all') await new Promise(r => { l.addEventListener('load', r); l.addEventListener('error', r); }); await Promise.all(['900 40px Unbounded', '750 40px "Sofia Sans Condensed"', '750 40px "Sofia Sans Extra Condensed"'].map(f => document.fonts.load(f, 'ПК1').catch(() => {}))); })()]);
let begun = false; async function begin(d) {
  if (begun) return; begun = true; knobs(); if (d.set) for (const k in C) if (typeof d.set[k] === typeof C[k]) C[k] = d.set[k]; only = d.only || null; main = d.main || 'kick'; pool = d.pool || 0; if (only) { const p = only === 'yt' ? 'youtube' : main; mk($('only'), '', null, 'img').src = badge(p); mk($('only'), '', 'только ' + NAME[p], 'span'); $('only').hidden = false; }
  knobs(); sound(); link(); await fonts; ROOT.classList.add('fonts'); link(); wall(); connect(); await sleep(60); colors().catch(() => {}); picture();
}
if (HOST) {
  addEventListener('message', e => {
    if (e.origin !== location.origin || e.source !== parent || !e.data) return; const d = e.data;
    if (d.gp === 'init') begin(d); else if (d.gp === 'pool') { pool = d.n; knobs(); } else if (d.gp === 'pilots') { const r = asks.get(d.id); if (asks.delete(d.id)) r(d); } else if (d.gp === 'esc') esc(); else if (d.gp === 'again') { if (st === 'end') again(); } else if (d.gp === 'bye' && !bye) { raw({ t: 'close' }); bye = off = true; }
  }); say('ready');
} else { for (const id of ['b-close', 'b-quit', 'b-exit', 'b-leave']) $(id).hidden = true; C.from = 'link'; $('s-from').firstElementChild.hidden = true; begin({}); }
window.__gp = { get st() { return st; }, get game() { return game; }, get cast() { return cast; }, get seats() { return seats; }, get won() { return won; }, get result() { return result; }, get crowd() { return crowd; }, now, ws: () => ws };   // для відладки з консолі, як у сусідніх режимах
