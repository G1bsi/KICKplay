/* ══════════════════════════════════════════════════════════════
   br3/play.js — сторінка гравця. До фіналу — «дивись стрім, клітинку пиши в чат»; у фіналі — код → «ти у фіналі» → завантаження → гра → смерть → підсумок. Сама гра — view/game.js, сервер — view/link.js + view/net.js, прилади — view/hud.js.

   Поки людина не у фіналі, three і моделі не вантажимо (сторінка з картинкою острова — до 0,35 МБ).
   Адреса: ?c=<канал>;   ?solo=1 — матч без сервера, ще bots= seed= speed= cell=E5 go=1 (одразу в бій) at=x,z,кут° (стати на землі, без парашута)
   Лише localhost: lag= jit= spike= (мс, поганий зв'язок)  grey=1 (сірі підставки замість моделей)  q=-1…3  nolock=1 (без захоплення миші)  phone=1|0  screen=<екран> (показати екран без сервера)
   Для перевірок: window.BR3 = { page, G, src, SET };  window.READY = 1, коли екран намальовано (у грі — після прогріву й кількох кадрів).
   ══════════════════════════════════════════════════════════════ */
import { createLink, createClock, asset, LOCAL, VER, WIRE } from './view/link.js';
import { loadCfg, saveCfg, ROWS } from './view/cfg.js'; import { soloLobby } from './view/lobby.js';

const $ = id => document.getElementById(id), P = new URLSearchParams(location.search), CH = P.get('c') || '', SOLO = P.has('solo'), num = (k, a, b, d) => P.has(k) && P.get(k) !== '' && Number.isFinite(+P.get(k)) ? Math.min(b, Math.max(a, +P.get(k))) : d;
const PHONE = LOCAL && P.has('phone') ? P.get('phone') !== '0' : matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches || matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* приватне вікно */ } } }, TK = 'br3-token-' + (CH || 'main').toLowerCase();
const el = (tag, cls, txt, par) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; if (par) par.append(e); return e; };
const btn = (par, txt, f, cls = 'big') => { const b = el('button', cls, txt, par); b.type = 'button'; b.onclick = f; return b; };
const form = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c;
const cellName = i => i < 0 ? '' : 'ABCDEFGHIJ'[i % 10] + (Math.floor(i / 10) + 1), cellOf = t => { const m = /^([A-J])(10|[1-9])$/i.exec(t || ''); return m ? (m[2] - 1) * 10 + 'ABCDEFGHIJ'.indexOf(m[1].toUpperCase()) : -1; };
const GUN = ['', 'Пистолет', 'ПП', 'Автомат', 'Карабин', 'Дробовик', 'Снайперская'], KN = 9, AC = () => getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() || '#53fc18';

// ═══ СТАН СТОРІНКИ ═══
const SET = loadCfg(PHONE); let gate = SOLO ? 'in' : 'wait', code = '', me = '', note = '', lobby = { phase: SOLO ? 'lobby' : '', left: -1, cells: null, n: 0, cap: 100, me: -1 }, seat = null, bout = null, G = null, W = null, loading = null, prog = [0, ''], src = null, dead = null, ended = null, mini = null, votes = null, want = SOLO, view = '', mode = '', menu = false, side = 0, wide = 0, wakeL = null, link = null, myCell = -1, leftAt = 0, pickT = -1e9, failed = '', eager = false, peek = false;   // eager — серверу сказано «я завантажився»; peek — глядач попросив показати бій
const clock = createClock(), steps = [], now = () => performance.now(), tx = o => link && link.send(o);
const page = { get view() { return view; }, get mode() { return mode; }, get lobby() { return lobby; }, get seat() { return seat; }, link: null, clock, json, show, start, menu: sheet };
window.BR3 = { page, SET, steps, get G() { return G; }, get src() { return src; }, get W() { return W; } }; if (P.has('fps')) import('./view/fps.js').then(m => m.show(() => G)).catch(() => {});

// ═══ ПОВІДОМЛЕННЯ СЕРВЕРА ═══
/* матч скінчився, знову лобі: старе забуваємо, гру (важке) лишаємо */
const calm = p => /^(map|final|lobby|lock)$/.test(p), idle = (was, p) => { if (p !== 'final') eager = false; if (!calm(p)) return; want = true; if (p === 'map') { myCell = -1; peek = false; } if (calm(was)) return; ended = dead = mini = votes = bout = null; if (seat || src) { seat = null; stop(); } };
function json(m) {
  if (gate === 'closed' && (m.t === 'lobby' || m.t === 'phase')) gate = 'wait';   // стример щойно відкрив кімнату
  switch (m.t) {
    case 'pong': clock.pong(m.c, m.s); return;
    case 'code': gate = 'code'; code = m.code; break;
    case 'bound': gate = 'in'; me = m.nick; note = ''; if (m.token) store.set(TK, m.token); break;
    case 'denied': gate = 'denied'; note = m.why || ''; break;
    case 'full': case 'closed': gate = m.t; stop(); break;
    case 'lobby': { const was = lobby.phase; lobby = { ...lobby, zone: null, fin: 1, ...m, left: m.left / 1000 }; leftAt = now(); if (m.me >= 0) myCell = m.me; else if (m.me === -1 && calm(m.phase) && now() - pickT > 1500) myCell = -1; idle(was, m.phase); if (gate === 'in' && (m.phase === 'final' ? lobby.fin : calm(m.phase) && myCell >= 0)) load(); arrive(); break; }
    case 'phase': { const was = lobby.phase; lobby.phase = m.p; lobby.left = m.left / 1000; leftAt = now(); idle(was, m.p); if (src && src.json) src.json(m); if (mode === 'play') return; break; }
    /* мій боєць у матчі. Той самий матч удруге — повернувся зв'язок: гра триває з того самого місця */
    case 'seat': { const same = src && !SOLO && bout && bout.match === m.match && src.me === m.id; bout = m; if (m.cell >= 0) myCell = m.cell; if (same) { src.json(m); return; } if (src) stop(); dead = ended = null; seat = m.id >= 0 && m.alive ? m : null; if (m.id >= 0 && !m.alive) dead = { place: m.place || 0 }; if (seat && want) { load(); join(); } else if (peek && !seat) spectate(); break; }
    case 'mini': mini = m; if (src && src.json) src.json(m); if (view === 'light') facts(); return;
    case 'old': { const k = 'br3-old', v = String(m.v); if (store.get(k) !== v) { store.set(k, v); location.reload(); } else { gate = 'err'; failed = 'версия ' + v; } break; }   // сервер оновили, а сторінка стара: перезавантажуємось один раз
    case 'vote': votes = m; break;
    case 'dead': dead = { ...(dead || {}), ...m }; if (src && src.json) src.json(m); break;
    case 'end': ended = m; if (src && src.json) src.json(m); break;
    case 'err': note = m.m || ''; break;
    default: if (src && src.json) src.json(m); return;
  }
  show();
}

// ═══ ЗАВАНТАЖЕННЯ: лише для тих, хто гратиме ═══
const script = s => new Promise((r, j) => { if (window.THREE) return r(); const e = el('script'); e.src = s; e.onload = r; e.onerror = () => j(new Error('three')); document.head.append(e); });
function load() {
  if (loading) return loading; const t0 = now(), say = (p, t) => { prog = [p, t]; if (LOCAL) steps.push([Math.round(now() - t0), +p.toFixed(3), t]); bar(); };
  loading = (async () => {
    /* усе водночас: щойно є three — відкриваємо відеокарту й віддаємо шейдери драйверові (він збирає їх у своїх потоках), щойно є карта — робітники рахують моделі, а сторінка тим часом розкладає острів */
    say(.02, 'Остров'); const g = $('g'), grey = LOCAL && P.has('grey'), quality = P.has('q') ? num('q', -1, 3, 2) : SET.quality === 'auto' ? 'auto' : +SET.quality, only = LOCAL && P.get('only') ? P.get('only').split(',') : null, ver = VER ? '?v=' + VER : '', phone = PHONE || +quality < 0, nap = () => new Promise(r => setTimeout(r));
    const three = script('/assets/vendor/three-r187.js?v=20261216a'), pre = grey ? null : three.then(() => import('./view/game.js')).then(m => m.prepare({ root: g, phone: PHONE, quality, only })).catch(e => { console.warn('відеокарта', e.message); return null; });
    const [buf, core] = await Promise.all([fetch(asset('data/map.bin')).then(async r => { if (!r.ok) throw new Error('map ' + r.status); const b = await r.arrayBuffer(); if (!grey) import('./build/pool.js').then(p => { p.world({ map: b, phone }); p.ahead({ ver, phone }); }).catch(() => {}); return b; }), import('./core/world.js'), three]);
    { const { TYPES, plan } = await import('./core/plans.js'); for (const t of TYPES) for (const m of [0, 1]) { plan(t, m); await nap(); } } W = core.loadWorld(buf); if (SOLO) import('./view/solo.js').then(m => m.ways(W)).catch(() => {}); const open = await pre; say(.16, 'Движок');
    const [{ createGame }, { loadMap }] = await Promise.all([import('./view/game.js'), import('./view/map.js')]), art = await loadMap(asset(PIC), 2).catch(() => loadMap(asset('view/map.webp'))).catch(() => null); g.hidden = false;
    G = await createGame({ root: g, W, phone: PHONE, grey, quality, pre: open, art, ac: AC(), cfg: SET, nolock: LOCAL && P.has('nolock'), ver: LOCAL ? '' : '?v=' + VER, only, say: (p, t) => say(.18 + .82 * p, t) });
    turn(); arrive(); show(); return G;
  })().catch(e => { console.error(e.stack || e); failed = String(e.message || e); gate = 'err'; show(); throw e; }); loading.catch(() => {}); return loading;
}

// ═══ БІЙ ═══
const HOOK = { onReady() { if (mode === 'wait') { mode = src.me < 0 || HOOK.spec ? 'spec' : 'play'; show(); if (mode === 'play' && !PHONE && !G.controls.locked) ask(); } }, onDead(d) { dead = { ...d, place: src.place ? src.place() : 0 }; mode = 'dead'; show(); }, onWatch(i, why) { clearTimeout(HOOK.t); if (mode === 'wait') { HOOK.spec = i >= 0; return; } if (i < 0) { if (mode !== 'play' && mode !== 'light') light(); return; }   // до першого знімка на екрані ще стара гра
  mode = why === 'killer' && mode === 'dead' ? 'killer' : 'spec'; show(); }, onFall(d) { if (!SOLO) return; if (d.by >= 0 && d.by !== src.me && src.alive > 1) { G.look(d.by); mode = 'killer'; clearTimeout(HOOK.t); HOOK.t = setTimeout(() => { if (mode === 'killer') light(); }, 6000); } else setTimeout(() => { if (mode === 'dead') light(); }, 1200); show(); }, onEnd(won, nick) { if (nick && !ended) ended = { nick }; if (won) { dead = { place: 1, kills: G.kills, won: true }; mode = 'won'; show(); setTimeout(() => { if (mode === 'won') light(); }, 7000); } else if (mode !== 'light') { const w = src.M && src.M.result ? src.name(src.M.result.winner) : ''; if (w) ended = { nick: w }; setTimeout(() => { if (mode === 'spec' || mode === 'killer' || mode === 'dead') light(); }, 3500); } }, onLost() { if (SOLO) next(1); }, onMenu() { sheet(!menu); }, onLock(l, never) { if (never) { ask(); if (!tried) return; const q = document.querySelector('.click>b'); if (q) q.textContent = 'Открой в обычном Chrome: этот браузер не отдаёт мышь'; return; } if (!l && mode === 'play' && !menu && !PHONE && !G.hud.bagOn) ask(); else if (l) ask(false); } };
async function start(c = myCell) {   // матч у самій сторінці
  await load(); const { createSolo } = await import('./view/solo.js'), at = P.get('at') ? P.get('at').split(',').map(Number) : null; stop(); ended = null; myCell = c < 0 ? 14 : c; if (at) myCell = Math.floor(at[1] / 100) * 10 + Math.floor(at[0] / 100);
  const ar = P.get('area') ? P.get('area').split(',').map(Number) : null; begin(await createSolo({ W, ...(FIN ? { area: FIN.area, list: FIN.list } : LB && !P.has('go') ? LB.take() : ar ? { area: { x: ar[0], y: ar[1], n: ar[2] } } : null), cell: myCell, bots: num('bots', 0, 99, 59), seed: P.has('seed') ? num('seed', 0, 1e9, 1) : undefined, speed: num('speed', .5, 3, 1), at, phone: PHONE, nick: FIN ? FIN.nick : P.get('nick') || 'Ты', brain: P.get('brain') !== '0', god: P.has('god') }));
}
async function join() { const s = seat; await load(); if (seat !== s || !s) return; const { createNet } = await import('./view/net.js'), n = await createNet({ link, clock, W, seat: s, phone: PHONE, S: G }); if (seat !== s) return; stop(); begin(n, 'wait'); }
/* фіналіст завантажився: сервер може починати, коли готові всі */
function arrive() { if (G && !SOLO && !eager && gate === 'in' && lobby.phase === 'final' && lobby.fin) { eager = true; tx({ t: 'ready' }); } }
/* глядач без бійця або після смерті: сервер сам вибирає, чиїми очима цікавіше */
async function spectate() { if (!src) { if (!bout) return; const b = bout; await load(); const { createNet } = await import('./view/net.js'), n = await createNet({ link, clock, W, seat: { ...b, id: -1 }, phone: PHONE, S: G }); if (bout !== b || src) return; begin(n, 'wait'); } G.run(true); src.look(-1); }
function begin(s, m = 'play') { src = s; HOOK.spec = false; if (m === 'play' || s.me >= 0) dead = null; mode = m; menu = false; $('m').hidden = true; $('g').hidden = false; turn(); G.resize(); G.play(s, { ...HOOK }); G.pause(false); wake(); show();
  let k = 0; const hold = mode === 'play' && !PHONE && !G.controls.locked, warm = navigator.userActivation && navigator.userActivation.isActive; tried = false; if (hold && warm) G.controls.lock();   // бій почали кліком — мишу беремо одразу; не дали — просимо клікнути, коли перший кадр уже намальовано
  const f = () => { if (hold && k === (warm ? 14 : 2) && src === s && mode === 'play' && !menu && !G.controls.locked) ask(); if (++k > 8) window.READY = 1; if (k < 16) requestAnimationFrame(f); }; requestAnimationFrame(f); }
function stop() { clearTimeout(HOOK.t); if (G) G.stop(); src = null; mode = ''; ask(false); $('o').hidden = true; }
function light() { mode = 'light'; if (G) { G.run(false); G.hud.hide(true); G.controls.unlock(); G.audio.quiet(); } show(); }
function next(q) { if (!G || !src) return; const L = src.living(), i = L.indexOf(src.eye); if (!L.length) return light(); const to = L[(i + q + L.length) % L.length]; if (src.look) { src.look(to); return; } src.eye = to; G.look(to); overlay(); }
function watch() { if (!SOLO) return spectate(); mode = 'spec'; G.run(true); G.hud.hide(false); const L = src.living(); if (!L.includes(src.eye)) src.eye = L[0] ?? -1; if (src.eye >= 0) G.look(src.eye); show(); }

// ═══ ЕКРАНИ ═══
const S = $('s'), O = $('o'); let drawn = '';
function show() {
  const inGame = G && src && mode && mode !== 'light' && mode !== 'wait', ph = lobby.phase; view = P.get('screen') && LOCAL ? P.get('screen') : !SOLO && ph === 'map' && /^(wait|code|in)$/.test(gate) ? 'watch' : gate !== 'in' ? gate : inGame ? 'game' : mode === 'light' || dead && !SOLO && !calm(ph) ? 'light' : seat && !want ? 'take' : seat || mode === 'wait' || SOLO && mode === 'go' ? 'load' : SOLO || calm(ph) ? 'map' : ph ? 'late' : 'wait';
  const live = view === 'map' && SOLO && !PHONE && !P.has('map2d'), full = view === 'game' || live && !!G;   // live — карта стрімера просто на острові (view/show.js)
  document.body.classList.toggle('play', view === 'game'); $('p').hidden = full; $('g').hidden = !full && !(loading && !G); if (G || !loading) $('g').style.visibility = full ? '' : 'hidden'; turn(); if (MS && !live) { MS.stop(); MS = null; }
  if (live && !loading) setTimeout(() => load().catch(() => {}), 0);
  if (live && G) { drawn = 'live'; O.hidden = true; S.textContent = ''; stage(); return; }
  if (view === 'game') { drawn = 'game'; overlay(); return; } O.hidden = true; const key = [view, code, me, note, seat && seat.id, JSON.stringify(dead), votes && votes.until, ph === 'final' && lobby.fin, peek, ended && ended.nick].join('|'); if (key !== drawn) { drawn = key; S.textContent = ''; ({ code: vCode, map: live ? vLoad : vMap, load: vLoad, light: vLight, take: vTake, late: vLate, watch: vWatch }[view] || vMsg)(); } if (view === 'map') cells(); if (view === 'load' || view === 'map') bar(); facts(); if (view !== 'load') window.READY = 1;
}
const mid = (h, p) => { const m = el('div', 'mid', null, S); el('h1', '', h, m); if (p) el('p', '', p, m); return m; };
function vMsg() {
  const M = { closed: ['Матч пока не открыт', 'Оставь страницу открытой: она включится сама.'], full: ['Все места заняты', 'Попробуй зайти к следующему матчу.'], denied: ['Войти не получилось', note || 'Этот ник не может участвовать.'], taken: ['Игра открыта в другой вкладке', 'Вернись сюда, и игра продолжится здесь.'], err: ['Не удалось загрузить игру', 'Обнови страницу и попробуй ещё раз.' + (LOCAL && failed ? ' (' + failed + ')' : '')] }[view] || ['Подключаемся…', '']; const m = mid(M[0], M[1]);
  if (view === 'taken') btn(m, 'Играть здесь', () => { gate = 'wait'; show(); link.revive(); }); if (view === 'err') btn(m, 'Обновить', () => location.reload());
}
function vCode() {
  const m = mid('Напиши этот код в чат'); el('div', 'code', '!' + code, m); const r = el('div', 'row', null, m), b = btn(r, 'Скопировать', async () => { let ok = true; try { await navigator.clipboard.writeText('!' + code); } catch { ok = false; } b.textContent = ok ? 'Скопировано' : 'Введи код вручную'; }); if (note) el('p', '', note, m);
  const q = el('div', 'steps', null, m); for (const [i, t] of [['1', 'Код в чат'], ['2', 'Загрузка'], ['3', 'Прыжок']]) { const e = el('span', '', null, q); el('b', '', i, e); e.append(t); }
  if (LOCAL) btn(r, 'Тест: войти без чата', () => fetch('/api/mock/bind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nick: P.get('nick') || 'Тест' + code, plat: 'kick', text: '!' + code }) }), 'big dim');
}
/* до фіналу грають лише в чаті: сторінка сама перемкнеться, коли стример відкриє фінал */
function vWatch() { const m = mid('Сейчас всё решает чат', 'Смотри стрим и напиши в чат свою клетку, например:'); el('div', 'code', 'E5', m); el('p', '', 'Вход для выживших откроется здесь, когда стример запустит финал. Страницу можно не закрывать.', m); }
let PIC = 'view/map.avif';   // старий браузер без AVIF бере .webp
/* острів із сіткою: у грі без сервера клітинку вибирають дотиком, в інших місцях це лише карта */
function isle(par, on, sel) {
  const q = el('div', 'isle' + (on ? '' : ' off'), null, par), im = el('div', 'im', null, q); const show = p => { const t = new Image(); t.onload = () => { im.style.backgroundImage = `url(${t.src})`; }; t.onerror = () => { if (p === PIC && !p.endsWith('.webp')) show(PIC = 'view/map.webp'); else setTimeout(() => show(p), 1500); }; t.src = asset(p); }; show(PIC); for (let i = 0; i < 10; i++) { const a = el('span', 'ax', 'ABCDEFGHIJ'[i], q), b = el('span', 'ax', i + 1, q); a.style.cssText = `top:0;width:var(--c);left:calc(100% - ${10 - i}*var(--c))`; b.style.cssText = `left:0;width:22px;top:calc(100% - ${10 - i}*var(--c));height:var(--c);line-height:var(--c)`; }
  for (let i = 0; i < 100; i++) { const b = el('button', '', null, im); b.type = 'button'; b.setAttribute('aria-label', cellName(i)); b.dataset.i = i; } if (on) im.onclick = e => { const i = e.target.dataset && e.target.dataset.i; if (i !== undefined) on(+i); }; q.im = im; if (sel >= 0) im.children[sel].classList.add('me'); return q;
}
let mapEl = null;
let MS = null, msGo = false, FIN = null;
async function stage() { if (MS || msGo) return; msGo = true; try { const [{ createMapStage }, { makeLobby }] = await Promise.all([import('./view/show.js'), import('./core/lobby.js')]); if (view !== 'map') return; FIN = null; MS = createMapStage({ G, W, L: makeLobby(), el, root: $('g'), bots: num('bots', 0, 900, 60), link: location.host + '/br3', settings: () => sheet(true), go: q => { FIN = q; MS = null; myCell = q.cell; mode = 'go'; show(); start(); } }); if (LOCAL) window.MS = MS; window.READY = 1; } finally { msGo = false; } }
let LB = null;   // карта перед боєм у грі без сервера: звуження зони й старт будь-коли (view/lobby.js)
function vMap() {
  const p = el('div', 'pick', null, S), fin = !SOLO; mapEl = isle(p, fin ? null : i => { if (lobby.phase === 'lock' || LB && !LB.pick(i)) return; myCell = i; pickT = now(); load(); cells(); }, -1); const s = el('div', 'side', null, p), a = el('div', '', null, s), b = el('div', '', null, s); el('h1', '', '', a).id = 'mh'; el('div', 'tm', null, a).id = 'tm'; el('div', 'who', null, a).id = 'who'; if (fin) { ZN = el('div', 'zn', null, mapEl.im); el('p', '', '', a).id = 'zl'; if (lobby.fin || lobby.phase !== 'final' || peek) el('i', '', null, el('div', 'load', null, a)).id = 'bar'; }
  if (fin && !lobby.fin && lobby.phase === 'final') { const q = btn(b, peek ? 'Бой включится сам' : 'Смотреть бой', () => { peek = true; load(); show(); }, 'big dim'); q.disabled = peek; } else if (!PHONE) { const k = el('div', 'keys pc', null, b); keys(k, KEYS.slice(0, 9)); } if (SOLO) LB = soloLobby({ el, btn, box: b, info: a, map: mapEl, bots: num('bots', 0, 99, 99), get: () => myCell, set: c => { myCell = c; cells(); }, cells: n => { lobby.cells = n; cells(); }, go: () => { mode = 'go'; show(); start(); } }); btn(b, 'Настройки', () => sheet(true), 'lnk'); el('p', '', '', b).id = 'ln';
}
/* зона, що лишилась після карти: [x, y, n], [x, y, w, h] або {x, y, w, h} у клітинках */
let ZN = null; const box = z => !z ? null : Array.isArray(z) ? { x: z[0], y: z[1], w: z[2], h: z[3] || z[2] } : z, sq = (e, z) => { if (e) { e.hidden = !z || z.w * z.h >= 100; if (!e.hidden) e.style.cssText = `left:${z.x * 10}%;top:${z.y * 10}%;width:${z.w * 10}%;height:${z.h * 10}%`; } };
const KEYS = [['W A S D', 'идти'], ['Shift', 'бежать'], ['Мышь', 'стрелять, правая — прицел'], ['Пробел', 'прыжок, забор, окно'], ['C · Z', 'присесть, лечь'], ['R', 'перезарядка'], ['F · 1 2 3', 'оружие'], ['G · T', 'граната, дым: выстрел бросает, ещё раз — убрать'], ['H', 'лечиться'], ['Q · E', 'выглянуть'], ['M · Tab', 'карта, рюкзак'], ['Alt', 'осмотреться'], ['Колесо', 'чувствительность']];
const keys = (k, L) => { for (const [x, y] of L) { el('b', '', x, k); el('span', '', y, k); } };
function cells() { if (!mapEl) return; const C = lobby.cells, im = mapEl.im; let top = 4; if (C) for (const n of C) if (n > top) top = n; for (let i = 0; i < 100; i++) { const b = im.children[i], n = C ? C[i] : 0, m = i === myCell; if (n > 0) { if (b.dataset.n !== '' + n) { b.dataset.n = n; b.style.setProperty('--k', (n / top).toFixed(2)); } } else if (b.dataset.n) delete b.dataset.n; b.classList.toggle('me', m); } const h = $('mh'), f = !SOLO; if (h) h.textContent = f && !lobby.fin ? 'Ты не в этом финале' : lobby.phase === 'lock' ? 'Летим' : f && lobby.phase === 'final' ? 'Ты в финале' : myCell < 0 ? 'Выбери клетку' : 'Твоя клетка ' + cellName(myCell); const g = $('go'); if (g) g.disabled = myCell < 0; mapEl.classList.toggle('off', f || lobby.phase === 'lock'); if (f) sq(ZN, box(lobby.zone));
  const zl = $('zl'); if (zl) { const s = !lobby.fin ? 'В финал попали те, чья клетка осталась на карте. Новая карта будет сразу после боя: напиши клетку в чат.' : failed ? '' : (myCell >= 0 ? 'Твоя клетка ' + cellName(myCell) + '. ' : '') + (G ? 'Всё загружено, ждём начала.' : 'Загружаем игру…'); if (zl.textContent !== s) zl.textContent = s; } }
function facts() {
  const t = $('tm'), w = $('who'), n = $('ln'); if (t) { const l = lobby.left < 0 || !leftAt && !SOLO ? -1 : Math.max(0, Math.ceil(lobby.left - (now() - leftAt) / 1000)), s = SOLO || l < 0 ? '' : Math.floor(l / 60) + ':' + String(l % 60).padStart(2, '0'); if (t.dataset.s !== s) { t.dataset.s = s; t.textContent = ''; if (s) { el('small', '', 'Начнём через', t); t.append(s); } t.hidden = !s; } }
  if (w && !SOLO) { const k = lobby.n + '/' + lobby.in; if (w.dataset.k !== k) { w.dataset.k = k; w.textContent = ''; const s = el('span', '', null, w); el('b', '', lobby.in ?? lobby.n, s); s.append(lobby.in === undefined ? 'в игре' : 'из ' + lobby.n + ' уже здесь'); } const q = lobby.res > 0 ? 'Ты в запасе: ' + lobby.res + '-й' : ''; if (w.dataset.q !== q) { w.dataset.q = q; let e = w.querySelector('p'); if (!e) e = el('p', '', '', w); e.textContent = q; } }
  if (n) { const s = failed || !loading || !SOLO ? '' : G ? 'Игра загружена' : 'Загрузка ' + Math.round(prog[0] * 100) + '%'; if (n.textContent !== s) n.textContent = s; } const a = $('al'); if (a) { const k = ended ? 0 : src ? src.alive : mini ? mini.alive : 0; a.textContent = k ? 'В живых ' + k : ''; }
}
function vLoad() { const m = mid(seat && /^(drop|fight)$/.test(lobby.phase) ? 'Твой боец уже в небе' : 'Готовим высадку', seat ? 'Пока грузится, за него играет ИИ.' : ''); el('i', '', null, el('div', 'load', null, m)).id = 'bar'; el('p', '', '', m).id = 'barT'; if (PHONE) el('p', 'trn', 'Поверни телефон боком.', m); else { const k = el('div', 'keys', null, m); keys(k, KEYS.slice(0, 9)); } }
function bar() { const b = $('bar'), t = $('barT'); if (b) { b.style.transform = 'scaleX(' + (G ? 1 : prog[0]).toFixed(3) + ')'; if (view === 'map') { b.parentNode.hidden = !loading; if (G && mapEl) cells(); } } if (t) t.textContent = prog[1]; facts(); }
function vTake() { const m = mid('Твой боец в игре', 'Сейчас за него играет ИИ.'), r = el('div', 'row', null, m); btn(r, 'Взять управление', () => { want = true; load(); join(); show(); }); el('p', '', '', m).id = 'al'; }
function vLate() { const m = mid('Бой уже идёт', 'Новая карта будет сразу после него: напиши клетку в чат.'); el('p', '', '', m).id = 'al'; btn(el('div', 'row', null, m), 'Смотреть бой', () => { peek = true; spectate(); show(); }, 'big dim'); }
function vLight() {
  const r = el('div', 'res', null, S), a = el('div', '', null, r), b = el('div', '', null, r), d = dead || {}, w = d.won; const p = el('div', 'plc' + (w ? ' win' : ''), d.place || '—', a); el('small', '', w ? 'Победа' : 'место', p);
  const y = el('div', 'by', null, a), line = d.nick ? ['Выбил ', d.nick, (d.g === KN ? ' · кулаки' : d.g && GUN[d.g] ? ' · ' + GUN[d.g] : d.why === 'nade' ? ' · граната' : '') + (d.dist > 1 ? ' · ' + Math.round(d.dist) + ' м' : '')] : [w ? '' : { zone: 'Остался за кругом', shell: 'Попал под обстрел', fall: 'Разбился' }[d.why] || '']; if (line.length > 1) { y.append(line[0]); el('b', '', line[1], y); y.append(line[2]); } else y.append(line[0]); const T = G && G.stat && G.stat.t > 3 ? G.stat : null, N = [[d.kills || 0, 'убил']]; if (T) { if (T.shots) N.push([Math.round(100 * Math.min(1, T.hits / T.shots)) + ' %', 'точность']); N.push([Math.floor(T.t / 60) + ':' + String(Math.floor(T.t % 60)).padStart(2, '0'), 'прожил'], [T.dist < 950 ? Math.round(T.dist / 10) * 10 + ' м' : (T.dist / 1000).toFixed(1).replace('.', ',') + ' км', 'прошёл']); } if (T || d.kills) { const q = el('div', 'nums', null, a); for (const [v, t] of N) { const e = el('span', '', null, q); el('b', '', v, e); e.append(t); } }
  if (ended && ended.nick) { const e = el('div', 'by', null, a); e.append('Победил '); el('b', '', ended.nick, e); }
  const q = el('div', 'row', null, a); if (SOLO) btn(q, 'Ещё раз', () => { mode = ''; dead = null; stop(); drawn = ''; show(); }); if (!ended && (src ? src.living().length > 1 : bout && /^(drop|fight)$/.test(lobby.phase)) && !w) { if (SOLO) btn(q, 'Смотреть бой', () => watch(), 'big dim'); else el('p', '', 'Бой смотри на стриме', q); }   // хто вибув, дивиться на стрімі (рішення власника 26.12.2026)
  el('p', '', '', a).id = 'al';
  const v = !SOLO && votes && votes.cells; if (v) { el('h2', '', votes.kind === 'shell' ? 'Куда ударить?' : 'Куда сбросить ящик?', b); const m = isle(b, i => { if (!v.includes(i)) return; tx({ t: 'vote', cell: i }); for (const c of m.im.querySelectorAll('button')) c.classList.toggle('me', +c.dataset.i === i); }, -1); m.classList.add('vt'); for (const c of v) m.im.children[c].classList.add('v'); way(m.im, T, w); }
  else if (T) { const m = isle(b, null, -1); way(m.im, T, w); }
}
/* мій шлях по острову: кільце — приземлення, хрест — де вибили */
function way(im, T, won) { if (!T || T.n < 2) return; const w = T.way, n = T.n, x1 = w[n * 2 - 2], z1 = w[n * 2 - 1]; let d = ''; for (let i = 0; i < n; i++) d += (i ? 'L' : 'M') + w[i * 2].toFixed(0) + ' ' + w[i * 2 + 1].toFixed(0); im.insertAdjacentHTML('beforeend', `<svg class="way" viewBox="0 0 1000 1000" aria-hidden="true"><path class="u" d="${d}"/><path d="${d}"/><circle cx="${w[0].toFixed(0)}" cy="${w[1].toFixed(0)}" r="9"/><path class="${won ? 'w' : 'x'}" d="${won ? `M${x1 - 14} ${z1}l10 11 20 -24` : `M${x1 - 12} ${z1 - 12}l24 24M${x1 + 12} ${z1 - 12}l-24 24`}"/></svg>`); }

/* ── поверх гри ── */
function overlay() {
  O.textContent = ''; O.hidden = false; if (mode === 'play') { O.hidden = true; return; } const d = dead || {}, s = el('div', 'strip', null, O);
  if (mode === 'dead' || mode === 'killer') { if (d.place) el('b', '', '#' + d.place, s); const y = el('span', '', null, s); if (d.nick) { y.append('Выбил '); el('b', '', d.nick, y); y.append((d.g === KN ? ' · кулаки' : GUN[d.g] ? ' · ' + GUN[d.g] : '') + (d.dist > 1 ? ' · ' + Math.round(d.dist) + ' м' : '')); } else y.append({ zone: 'Остался за кругом', shell: 'Попал под обстрел', fall: 'Разбился' }[d.why] || ''); btn(s, 'Дальше', () => light(), 'big dim'); }
  else if (mode === 'spec') { const w = el('span', 'who', 'Глазами', s); w.insertAdjacentHTML('beforeend', G.MARK[src.mark(src.eye)] || ''); el('b', '', src.name(src.eye), w); if (!PHONE) el('span', 'ar', '← →', s); btn(s, 'Следующий', () => next(1), 'big dim'); btn(s, 'Выйти', () => light(), 'big dim'); } else if (mode === 'won') { el('b', '', 'Победа', s); btn(s, 'Дальше', () => light(), 'big dim'); } else O.hidden = true;
}
/* мишу відпущено: клік повертає в гру */
let tried = false; function ask(on = true) { let c = document.querySelector('.click'); if (!on) { if (c) { c.remove(); if (SOLO && G && !menu) G.pause(false); } if (mode === 'play') O.hidden = true; return; } if (c || PHONE || LOCAL && P.has('nolock')) return; O.textContent = ''; O.hidden = false; c = el('div', 'click', null, O); el('b', '', 'Кликни, чтобы играть', c); const k = el('div', 'keys', null, c); keys(k, KEYS); const b = btn(c, 'Меню', e => { e.stopPropagation(); sheet(true); }, 'lnk'); b.style.color = '#fff'; c.onclick = () => { tried = true; G.controls.lock(); G.audio.unlock(); }; if (SOLO && G) G.pause(true); }
/* меню: налаштування; у грі ще «отдать ИИ» і «выйти» */
function sheet(on) {
  menu = on; const M = $('m'), q = $('mi'); M.hidden = !on; if (!on) { if (document.activeElement) document.activeElement.blur(); if (SOLO && G) G.pause(false); if (mode === 'play' && !PHONE) { ask(false); G.controls.lock(); if (!G.controls.locked) setTimeout(() => { if (!G.controls.locked && mode === 'play' && !menu) ask(); }, 250); } return; }
  if (SOLO && G) G.pause(true); if (G) { G.controls.reset(); G.controls.unlock(); } q.textContent = ''; const h = el('div', 'hd', null, q); el('b', '', 'Настройки', h); btn(h, 'Готово', () => sheet(false));
  const upd = () => { saveCfg(SET); if (G) G.set(SET); }; for (const r of ROWS) { if (r.phone !== undefined && r.phone !== PHONE) continue;
    if (r.v === 'b') { const e = el('button', 'opt', null, q), s = el('span', '', r.t, e); if (r.d) el('small', '', r.d, s); el('i', '', null, e); e.type = 'button'; e.setAttribute('role', 'switch'); const p = () => e.setAttribute('aria-checked', !!SET[r.k]); p(); e.onclick = () => { SET[r.k] = !SET[r.k]; p(); upd(); }; }
    else if (r.v === 'n') { const e = el('label', 'opt', null, q), s = el('span', '', r.t, e); if (r.d) el('small', '', r.d, s); const i = el('input', '', null, e), o = el('output', '', '', e); i.type = 'range'; i.min = r.a; i.max = r.b; i.step = r.s; i.value = SET[r.k]; const p = () => { o.textContent = Math.round(SET[r.k] * r.m); }; p(); i.oninput = () => { SET[r.k] = +i.value; p(); upd(); }; }
    else { const e = el('div', 'opt', null, q); el('span', '', r.t, e); const g = el('div', 'seg', null, e), bs = r.o.map(([v, t]) => { const b = btn(g, t, () => { SET[r.k] = v; p(); upd(); }, ''); b.v = v; return b; }), p = () => bs.forEach(b => b.setAttribute('aria-pressed', b.v === SET[r.k])); p(); } }
  if (mode === 'play') { const r = el('div', 'row', null, q); if (!SOLO) btn(r, 'Отдать бойца ИИ', () => { tx({ t: 'leave' }); want = false; sheet(false); stop(); show(); }, 'big dim'); else btn(r, 'Закончить матч', () => { sheet(false); stop(); drawn = ''; show(); }, 'big dim'); }
}
$('m').addEventListener('pointerdown', e => { if (e.target === $('m')) sheet(false); });

// ═══ ТЕЛЕФОН: гра завжди лежить уздовж екрана, екран не гасне, на весь екран ═══
function turn() {
  const w = innerWidth, h = innerHeight, a = typeof window.orientation === 'number' ? window.orientation : screen.orientation ? screen.orientation.angle : 0; if (h <= w && a) wide = a === 90 ? 1 : -1; const s = view === 'game' && PHONE && h > w ? wide || 1 : 0, b = document.body, r = b.style; if (s !== side) { side = s; b.classList.toggle('rl', s > 0); b.classList.toggle('rr', s < 0); }
  for (const [k, v] of [['--bw', h], ['--bh', w], ['--vw', h / 100], ['--vh', w / 100]]) if (s) r.setProperty(k, v + 'px'); else r.removeProperty(k); if (!document.documentElement.classList.contains('kbar')) scrollTo(0, 0); if (G) { const g = $('g'), W2 = g.clientWidth, H2 = g.clientHeight; if (W2 && H2) G.resize(W2, H2, side); }
}
async function wake() { try { if (!wakeL && navigator.wakeLock && !document.hidden) { wakeL = await navigator.wakeLock.request('screen'); wakeL.addEventListener('release', () => { wakeL = null; }); } } catch { /* не дозволено */ } }
addEventListener('pointerup', () => { if (G) G.audio.unlock(); if (!PHONE || view !== 'game' || document.fullscreenElement || !document.documentElement.requestFullscreen) return; document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {}); });
addEventListener('keydown', e => { if (G) G.audio.unlock(); if (mode === 'spec' || mode === 'killer' && SOLO) { if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Space') { mode = 'spec'; next(1); overlay(); } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') { mode = 'spec'; next(-1); overlay(); } } if (e.code === 'Escape' && menu) sheet(false); });
for (const e of ['gesturestart', 'dblclick', 'contextmenu']) addEventListener(e, x => { if (view === 'game' || e !== 'contextmenu') x.preventDefault(); }, { passive: false });
let rz = 0; addEventListener('orientationchange', () => { turn(); setTimeout(turn, 350); }); addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(turn, 60); });
$('g').addEventListener('pointerup', e => { if (mode === 'spec' && e.target.tagName === 'CANVAS') next(1); });

// ═══ ЗАПУСК ═══
setInterval(() => { if (view !== 'game') facts(); }, 250);
if (LOCAL && P.get('screen')) { gate = 'in'; code = '4821'; me = 'Вася'; lobby = { phase: P.get('ph') || 'final', left: num('left', -1, 999, -1), n: 20, in: 12, fin: num('fin', 0, 1, 1), cap: 100, me: -1, cells: Array.from({ length: 100 }, (_, i) => (i * 7 + (i >> 2)) % 5 === 0 ? 1 + i * 13 % 6 : 0), zone: P.get('zone') ? P.get('zone').split(',').map(Number) : null }; leftAt = now(); myCell = P.has('cell') ? cellOf(P.get('cell')) : 44; dead = { place: +P.get('place') || 23, nick: 'ночной_гость', g: 3, dist: 41, kills: 2, won: P.get('place') === '1' }; prog = [.62, 'Модели']; if (P.get('vote')) votes = { cells: [34, 45, 56], until: 1 }; show(); }
else if (SOLO) { myCell = cellOf(P.get('cell')); if (P.has('go')) { mode = 'go'; show(); start().catch(() => {}); } else { show(); if (myCell >= 0) load(); } }
else {
  let n = 0, pt = 0; const bad = LOCAL ? { lag: num('lag', 0, 2000, 0), jit: num('jit', 0, 1000, 0), spike: num('spike', 0, 5000, 0) } : {}, ping = () => { clearTimeout(pt); link.send({ t: 'ping', c: now() }); pt = setTimeout(ping, n++ < 6 ? 140 : src ? 1000 : 4000); };
  link = page.link = createLink({ url: () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/br3' + (CH ? '?c=' + encodeURIComponent(CH) : ''), hello: () => ({ t: 'hello', role: 'player', token: store.get(TK) || '', dev: PHONE ? 'phone' : 'pc', v: WIRE }), onJson: json, onBin: b => { if (src && src.bin) src.bin(b); },
    onUp: (up, c) => { if (up) { n = 0; eager = false; setTimeout(ping, 0); return; } clearTimeout(pt); if (c === 4001) { gate = 'taken'; stop(); show(); } else if (!src && !G && gate !== 'closed' && gate !== 'err') { gate = 'wait'; show(); } }, ...bad });
  setInterval(() => link.check(src ? 4500 : 9000), 1000); show(); link.open(); document.addEventListener('visibilitychange', () => { if (document.hidden) return; link.wake(); n = 0; ping(); if (src) wake(); }); addEventListener('online', () => link.wake());
  if (/^\/play/.test(location.pathname)) setInterval(() => { if (gate !== 'closed' || document.hidden) return; fetch('/api/live?c=' + encodeURIComponent(CH)).then(r => r.json()).then(j => { if (j && !j.br3) location.reload(); }).catch(() => {}); }, 5000);   // стример відкрив іншу гру — та сама адреса покаже її
}
// кілька вкладок одного гравця: грає та, на яку він дивиться; решта чекають і не виганяють одна одну
const back = () => { if (gate !== 'taken' || document.hidden || !document.hasFocus()) return; gate = 'wait'; show(); link.revive(); };
addEventListener('focus', back); document.addEventListener('visibilitychange', back);
if (window.KPFull) KPFull.play(() => view === 'game');   // на весь екран від першого кліку в грі; Ctrl+W там не закриває вкладку
