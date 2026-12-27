/* ══════════════════════════════════════════════════════════════
   ws-gp.js — сервер /ws/gp: онлайн-гонка «Гран-при», машинами керують самі глядачі (до 20 на трасі, решта дивиться).
   Спільний модуль для bot.js (прод) і tools/preview.mjs (мок). Фізика — та сама, що на сторінках: public/gp/drive.js.

   Хто що рахує. Сторінка пілота веде СВОЮ машину одразу, без затримки, і шле лише натискання (6 байтів на такт, 60 тактів/с).
   Сервер крутить ту саму фізику з тих самих байтів — виходить біт у біт те, що бачив пілот, а підробити швидкість чи місце не можна.
   Усі живуть на спільному часі: t0 — мить нульового такту за годинником сервера, у кожної машини свій лічильник тактів car.tick.
     · такти, що забігли вперед годинника більше ніж на AHEAD, чекають у черзі — швидша за час сторінка нічого не виграє;
     · машина відстала більше ніж на BEHIND — пропущене проїжджає автопілот, сторінці йде 'resync' з повним станом;
     · сторінка мовчить LOST_MS або закрилась — машину веде автопілот (85 % темпу), доки людина не повернеться.
   Ефір (кадри, місця, обгони, фініш) рахується за рівним часом: кадр f = такт 2f, готовий, коли цей такт проїхали ВСІ машини.
   Тому «хто перший» вирішує час перетину лінії з точністю до частки такту, а не швидкість інтернету.

   Вхід — як у «Egg Guys»: код зі сторінки → «!1234» у чаті → нік; token діє, поки живе процес.

   Гравець → сервер: {t:'hello',role:'player',token} {t:'ping',c} {t:'load',p} (100 — готовий) {t:'sync'} (усе ще раз), двійкове [2][u32 перший такт][u8 n] n×IN
   Сервер → гравець: code, full, denied{nick,only?}, closed, bound{id,nick,token}, pong{c,s}, seat{i,cast}, unseat, cast{cast}, end{f},
     lobby{phase:'lobby'|'grid'|'race'|'done', online, seats, laps, chosen, bots}   (chosen — скільки живих пілотів обрано)
     session{id,kind,t0,laps,tOn,tGo,cast,you,now}   (tOn, tGo — такти; практика: tGo 0, laps 99)
     resync{tick,now,st,auto?}  — «твоя машина в цю мить така»: завантаж стан, додай СВОЇ натискання від tick до свого «зараз» і їдь далі.
        Приходить і на початку: саме з нього сторінка бере кермо (на решітці — з такту 0, у практиці — коли завантажилась)
     auto{on,tick,why}  — кермо в автопілота (why: 'fin' | 'lost' | 'over' | 'out' — вибув); власну машину тоді малюємо з [1], назад — через resync
     ev{e:[…]}, result{order,times,best,winner,laps}, mini{o,g,lap} (раз на секунду: порядок і відставання)
     двійкове [1][u32 такт][u8 n] n×CAR  — 15/с: 7 найближчих щоразу, решта — кожен третій; власна машина лише під автопілотом. age = такт − car.tick
     двійкове [4][u32 такт] SZ×f64  — власний стан двічі на секунду, щоб звірити прогноз
   Ведучий → сервер: {t:'hello',role:'host'} open{cfg:{seats,laps,bots},only} cfg{…} seats{pilots:[{nick,plat}]} swap{i,pilot|null}
     me{nick,plat} (стрімер сідає за кермо сам: місце в заїзді й token для сторінки пілота; розіграш він не виграє)
     start{test?} (test — заїзд самих ботів, коли людей не обрано) again close
   Сервер → ведучий: hosted{room,open,phase,cfg,only,list,cast,st}, add{id,nick,plat}, left{id}, cast{cast}, st{i,st,p}, lobby{…}, ev, result, mini, err{m}, closed, ticket{k}
     session{…,f0,ev,dns?}  — dns: [{nick,plat}] — кого обрали, але до старту вони не прийшли (заїзд без ботів); f0: з якого кадру підуть двійкові; ev: усі події дотепер (сторінку ведучого перезавантажили посеред гонки)
     end{f}  — кадрів більше не буде (останній — f−1)
     двійкове [3][u32 кадр][u8 n] n×FR  — 30/с
   CAR = u8 i · u8 age · i16 x·50 · i16 z·50 · u16 yaw·65536/2π · i16 vx·300 · i16 vz·300 · i16 r·8000 · i8 steer · u8 thr<<4|brk · u8 flg · u8 lap (+128 — вибув) · u8 dmg
   FR  = i32 S·1000 · i16 d·800 · u16 v·500 · i16 yawRel·10000 · i8 a·2 · i8 k·2 · i8 steer·250 · u8 thr<<4|brk · u8 rpm·255 · u8 gear · u8 flg · u8 pos (+128 — вибув) · u8 dmg
         dmg — див. dmgByte у drive.js
   Події: t — секунди від такту 0. laptime{a,lap,time,best} fastest{a,lap,time} overtake{a,b,pos,corner,s,S,side} lead{a,b} lap{a,k} final{a,k}
     finish{a,pos} flag{a} winner{a} (перша ЖИВА людина) off{a} spin{a} hit{a,q}
     contact{a,b,q} (зіткнення: a — хто наздоганяв, q — швидкість зближення, м/с) crash{a,by?} (розбита, by — хто вибив) out{a,by?,why:'crash'|'idle',k} (k — скільки лишилось)
   Зіткнення рахує лише сервер (createCrash у drive.js): удар одразу змінює машину тут, сторінка дізнається про нього з [4] і плавно доганяє.
   З 26.12.2026 ніхто не вибуває (crash і out лишились у форматі, але не стаються). Усі люди стоять STUCK с — заїзд закінчується, перемагає той із них, хто проїхав найдалі.
   Після прапора чекаємо GRACE с, а поки хтось із людей ще їде — до GRACE_MAX.
   ══════════════════════════════════════════════════════════════ */
import { WebSocketServer } from 'ws';
import crypto from 'crypto';
import { buildTrack } from './public/gp/track.js';
import { TEAMS } from './public/gp/brands.js';
import { createDrive, createBot, createCrash, dmgByte, HZ, IN } from './public/gp/drive.js';

const TK = 1000 / HZ;
const AHEAD = 9, BEHIND = 75, QUEUE = 120, RING = 512;   // тактів: виконуємо наперед · терпимо відставання · тримаємо в черзі · кільце керування
const LOST_MS = 3000;                 // мовчить стільки — веде автопілот
const LOOP_MS = 20, STALL_MS = 120;   // крок циклу; процес стояв довше — спершу хай прочитаються сокети, що накопичились
const FREEZE = 900;                   // тактів: сервер завмер на 15 с — таку гонку вже не наздогнати
const NEAR = 7, CAR = 19, FR = 19, FRN = 128, HIST = 240;   // сусідів щознімка; байтів на машину; кадрів у кільці машини; кадрів для ведучого, що перезайшов
const GRACE = 30, GRACE_MAX = 90, STUCK = 20, COOL = 20, LAP_MAX = 180, ALL_OUT = 6, BLAME = 6;                 // с: після прапора · ще показуємо після підсумку · найдовше коло
const PRACTICE_MAX = 10 * 60 * HZ;    // забута практика не має ганяти трафік вічно
const AUTO_PACE = 0.85, COOL_PACE = 0.6;
const XS_MAX = [40, 40, 20], XS_LEAK = [0.12, 0.35, 0.3];    // «зайва» допомога від сусідів (понад те, що бачить сервер): запас і стік за такт (буксир, поштовх, притримування), у частках повної шкали
const BLINK_MS = 8000;               // звʼязок блимнув просто перед стартом — це ще не DNS
const CODE_TTL_MS = 20 * 60 * 1000, HOST_GRACE_MS = 15000;
const MAX_PLAYERS = 400, MAX_SOCKETS = 2000, MAX_TOKENS = 5000;
const KEY_EV = new Set(['lead', 'lap', 'final', 'fastest', 'finish', 'flag', 'winner', 'crash', 'out']);   // глядачам без місця — лише головне

const cl = (x, m) => (x > m ? m : x < -m ? -m : Math.round(x) || 0), cu = (x, m) => (x > m ? m : x > 0 ? Math.round(x) : 0);
const PI2 = Math.PI * 2, wrap = a => a - PI2 * Math.round(a / PI2), r5 = x => Math.round(x * 1e5) / 1e5, r2 = x => Math.round(x * 100) / 100;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// траса й фізика — одні на всі кімнати, рахуються при першому відкритті гри
let W = null;
function world() {
  if (W) return W;
  const T = buildTrack(), D = createDrive(T), { N, L, ds } = T, corner = new Uint8Array(N);
  for (let i = 0; i < N; i++) { let m = 1e9; for (const c of T.corners) { let q = Math.abs(i * ds - c.apex); q = Math.min(q, L - q); if (q < m) { m = q; corner[i] = c.n; } } }
  return (W = { T, D, L, corner, buf: new Float64Array(D.SZ), at: S => { const s = S - L * Math.floor(S / L); return T.idx(s); } });
}

// ключ у посиланні /play?k=…: кожна гра має свій, тож за старим посиланням зайти наперед і зайняти місце не можна
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789', newKey = () => Array.from({ length: 5 }, () => ABC[crypto.randomInt(ABC.length)]).join(''), isKey = k => typeof k === 'string' && /^[a-z0-9]{5}$/.test(k);

export function createGpRelay({ server, hostRoom, playerRoom, isBanned, speed = 1, dev = false }) {   // speed, dev — лише для тестів
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const T0 = Date.now(), P0 = performance.now(), clock = () => T0 + (performance.now() - P0) * speed;   // рівний годинник: переведення системного часу гонку не зламає
  const rooms = new Map(), rid = id => String(id || 'main').toLowerCase().slice(0, 64);
  const room = id => {
    id = rid(id); let r = rooms.get(id);
    if (!r) rooms.set(id, r = { id, open: false, only: null, me: '', key: '', host: null, hostGoneAt: 0, socks: new Set(), players: new Map(), tokens: new Map(), codes: new Map(), nextId: 1,
      phase: 'lobby', cfg: { seats: 20, laps: 3, bots: true }, seats: [], dns: [], ses: null, sesId: 0, res: null, lobT: null, lobAt: 0, lobSoft: false, timer: null, out: 0, cpu: 0, bad: 0 });
    return r;
  };
  server.on('upgrade', (req, socket, head) => {
    if ((req.url || '').split('?')[0] !== '/ws/gp') return;
    if (wss.clients.size >= MAX_SOCKETS) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });

  // ── надсилання ──
  const raw = (ws, d) => { if (ws && ws.readyState === 1) { try { ws.send(d); if (ws._room) ws._room.out += d.length; } catch { /* сокет помер */ } } };
  const send = (ws, o) => raw(ws, JSON.stringify(o));
  const key = n => String(n || '').trim().toLowerCase();
  const online = p => !!(p && p.ws && p.ws.readyState === 1);
  const err = (r, m) => send(r.host, { t: 'err', m });
  const toPlayers = (r, o, pick) => { const s = JSON.stringify(o); for (const p of r.players.values()) if (!pick || pick(p)) raw(p.ws, s); };

  // ═════════════════════════════════════════════════════════════
  //  ВХІД: коди з чату, token-и, хто на звʼязку
  // ═════════════════════════════════════════════════════════════
  function giveCode(r, ws) {
    if (ws._code) return;
    let c = null;
    if (r.players.size + r.codes.size < MAX_PLAYERS) for (let i = 0; i < 300 && !c; i++) { const x = String(crypto.randomInt(1000, 10000)); if (!r.codes.has(x)) c = x; }
    if (!c) { send(ws, { t: 'full' }); return; }
    r.codes.set(c, { ws, at: Date.now() }); ws._code = c; send(ws, { t: 'code', code: c });
  }
  const dropCode = (r, ws) => { if (ws._code) { r.codes.delete(ws._code); ws._code = null; } };
  // «Ролл» лише однієї платформи: only = 'yt' (YouTube) або 'main' (решта)
  const allowed = (r, plat) => !r.only || (r.only === 'yt') === (plat === 'youtube');
  function bind(r, ws, nick, plat, token) {
    const k = key(nick); let p = r.players.get(k);
    if (p && p.ws && p.ws !== ws) { const old = p.ws; p.ws = null; old._p = null; try { send(old, { t: 'bye', c: 4001 }); old.close(4001, 'rebound'); } catch { /* ок */ } }
    if (!p) r.players.set(k, p = { id: r.nextId++, key: k, nick: String(nick).slice(0, 40), plat, ws: null, seat: null, load: 0, stAt: 0 });
    p.ws = ws; p.load = 0; p.plat = plat; ws._p = p; dropCode(r, ws);
    if (!p.seat) { const q = r.seats.find(x => !x.bot && x.key === k); if (q) { p.seat = q; q.p = p; } }
    leave(r, p);                                                     // стара сторінка вже не веде: поки нова вантажиться — автопілот
    send(ws, { t: 'bound', id: p.id, nick: p.nick, token });
    send(r.host, { t: 'add', id: p.id, nick: p.nick, plat: p.plat });
    welcome(r, p); stat(r, p.seat); lobby(r, true);
  }
  function admit(r, ws) {   // хто вже привʼязувався — заходить за token-ом, решті — код
    if (ws._p) return; if (r.key && ws._k !== r.key) { send(ws, { t: 'old' }); return; }   // сторінку відкрито за посиланням іншої гонки
    const w = ws._token && r.tokens.get(ws._token);
    if (w && (w.me || allowed(r, w.plat)) && !(isBanned && isBanned(r.id, w.nick))) bind(r, ws, w.nick, w.plat, ws._token); else giveCode(r, ws);
  }
  function gone(r, p) {   // людина відʼєдналась; хто має місце — лишається в списку й може повернутись
    p.ws = null; p.load = 0; p.goneAt = Date.now(); leave(r, p); send(r.host, { t: 'left', id: p.id }); if (p.seat) stat(r, p.seat); else r.players.delete(p.key); lobby(r, true);
  }
  function chatCode(roomId, nick, content, platform) {   // «!1234» у чаті — вхід у гру
    const r = rooms.get(rid(roomId)); if (!r || !r.open || !nick || !r.codes.size) return false;
    const m = String(content || '').match(/!\s?(\d{4})(?!\d)/), c = m && r.codes.get(m[1]); if (!c) return false;
    if (!c.ws || c.ws.readyState !== 1) { r.codes.delete(m[1]); return false; }
    const plat = platform === 'youtube' || platform === 'twitch' ? platform : 'kick';
    if (isBanned && isBanned(r.id, nick)) { send(c.ws, { t: 'denied', nick: String(nick) }); return false; }
    if (!allowed(r, plat)) { send(c.ws, { t: 'denied', nick: String(nick), only: r.only }); return false; }
    const k = key(nick); for (const [t, w] of r.tokens) if (key(w.nick) === k) r.tokens.delete(t);   // старий token цього ніка більше не діє
    if (r.tokens.size >= MAX_TOKENS) r.tokens.delete(r.tokens.keys().next().value);
    const token = crypto.randomBytes(16).toString('hex'); r.tokens.set(token, { nick: String(nick).slice(0, 40), plat });
    c.ws._token = token; safe(r, () => bind(r, c.ws, nick, plat, token)); return true;
  }

  // ── кому що показати ──
  const lobbyMsg = r => ({ t: 'lobby', phase: r.phase, online: [...r.players.values()].filter(online).length, seats: r.cfg.seats, laps: r.cfg.laps, bots: r.cfg.bots, chosen: r.seats.filter(q => !q.bot).length });
  // soft — змінилась лише кількість людей: таке розсилаємо рідше, бо глядачів багато
  function lobby(r, soft) {
    if (!r.open || (r.lobT && (soft || !r.lobSoft))) return;
    if (r.lobT) clearTimeout(r.lobT);
    r.lobSoft = !!soft; r.lobT = setTimeout(() => { r.lobT = null; r.lobAt = Date.now(); if (!r.open) return; const s = JSON.stringify(lobbyMsg(r)); raw(r.host, s); for (const ws of r.socks) raw(ws, s); }, Math.max(0, r.lobAt + (soft ? 3000 : 500) - Date.now()));
    if (r.lobT.unref) r.lobT.unref();
  }
  const castOf = list => list.map(q => ({ nick: q.nick, plat: q.plat, num: q.num, team: q.team, bot: q.bot, slot: q.slot }));
  const sesMsg = (r, s, you) => ({ t: 'session', id: s.id, kind: s.kind, t0: s.t0, laps: s.laps, tOn: s.tOn, tGo: s.tGo, cast: castOf(s.list), ...(s.dns.length ? { dns: s.dns } : null), ...(s.race ? null : { best: s.cars.map(c => c.best || 0) }), ...you, now: clock() });
  const inSes = (r, q) => { const s = r.ses; if (!s || !q) return -1; return s.list.indexOf(q); };
  function welcome(r, p) {   // усе, що сторінці треба знати про гру саме зараз
    const s = r.ses, q = p.seat; send(p.ws, lobbyMsg(r)); if (q) send(p.ws, { t: 'seat', i: (s ? s.list : r.seats).indexOf(q), cast: castOf(s ? s.list : r.seats) });
    if (s) { send(p.ws, sesMsg(r, s, { you: inSes(r, q) })); const e = s.ev.filter(x => KEY_EV.has(x.type)); if (e.length) send(p.ws, { t: 'ev', e }); }
    if (r.res) send(p.ws, r.res);
  }
  // стан місця для ведучого: wait — ще не приходив · load · ready · gone — вийшов або мовчить · bot
  function stat(r, q) {
    if (!q) return; const p = q.p, s = r.ses, i = (s ? s.list : r.seats).indexOf(q), c = s && !s.dead && i >= 0 ? s.cars[i] : null; if (i < 0) return;
    const st = q.bot ? 'bot' : !p ? 'wait' : !online(p) ? 'gone' : p.load < 100 ? 'load' : c && c.lost ? 'gone' : 'ready', v = q.bot ? 100 : p ? p.load : 0;
    if (q.st === st && Math.abs(q.sp - v) < 4 && !(v === 100 && q.sp < 100)) return; q.st = st; q.sp = v; send(r.host, { t: 'st', i, st, p: v });
  }

  // ═════════════════════════════════════════════════════════════
  //  КІМНАТА: лобі → місця → практика → гонка → підсумок
  // ═════════════════════════════════════════════════════════════
  // новий заїзд: інший ключ, усі люди, коди й token-и зникають. Ведучий сам повернувся зі своїм ключем (сервер перезапускався) — лишаємо його
  function setKey(r, k) {
    if (k === r.key) return false;
    stop(r); r.key = k; r.me = ''; r.seats = []; r.dns = []; r.res = null; r.phase = 'lobby'; r.tokens.clear(); r.codes.clear(); r.players.clear();
    for (const ws of [...r.socks]) { ws._code = null; ws._p = null; if (r.open) admit(r, ws); }
    return true;
  }
  function openRoom(r, on) {
    if (r.open === on) return;
    stop(r); r.open = on; r.me = ''; r.phase = 'lobby'; r.seats = []; r.res = null; r.lobAt = 0; if (on) { r.bad = 0; world(); }
    for (const p of r.players.values()) p.seat = null;
    for (const ws of [...r.socks]) { if (on) { if (!ws._p) admit(r, ws); } else { dropCode(r, ws); ws._p = null; send(ws, { t: 'closed' }); } }
    if (!on) { r.players.clear(); r.codes.clear(); clearTimeout(r.lobT); r.lobT = null; }
  }
  function setCfg(r, m) {
    const c = r.cfg, num = (v, a, b, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(a, Math.min(b, Math.round(+v))) : d);
    if (!m || typeof m !== 'object') return;
    c.seats = num(m.seats, 1, 20, c.seats); c.laps = num(m.laps, 1, 5, c.laps); if (m.bots !== undefined) c.bots = !!m.bots;
  }
  function setOnly(r, v) {
    r.only = v === 'yt' || v === 'main' ? v : null;
    for (const p of [...r.players.values()]) if (!allowed(r, p.plat) && !p.seat) { const ws = p.ws; r.players.delete(p.key); send(r.host, { t: 'left', id: p.id }); if (ws) { ws._p = null; send(ws, { t: 'denied', nick: p.nick, only: r.only }); if (r.open) giveCode(r, ws); } }
  }
  const platOf = v => (v === 'youtube' || v === 'yt' ? 'youtube' : v === 'twitch' ? 'twitch' : 'kick');
  const botName = r => { for (let k = 1; ; k++) { const n = 'Бот ' + k; if (!r.seats.some(q => q.nick === n)) return n; } };
  function newSeat(r, slot, num, team, o) {   // o — людина {nick, plat}; без неї — бот
    const q = { slot, num, team, bot: !o, nick: '', key: '', plat: 'kick', p: null, best: 0, skill: crypto.randomInt(1001) / 1000, st: '', sp: -9 }; seatFor(r, q, o); return q;
  }
  function seatFor(r, q, o) {
    q.bot = !o; q.nick = o ? o.nick : botName(r); q.key = o ? o.key : ''; q.plat = o ? o.plat : 'kick'; q.best = 0; q.st = ''; q.sp = -9; q.p = (o && r.players.get(q.key)) || null; if (q.p) q.p.seat = q;
  }
  function unseat(r, q) { const p = q.p; q.p = null; if (!p) return; p.seat = null; send(p.ws, { t: 'unseat' }); if (!online(p)) r.players.delete(p.key); }
  const person = o => { const nick = String((o && o.nick) || '').trim().slice(0, 40); return nick ? { nick, key: key(nick), plat: platOf(o.plat) } : null; };
  function takeSeats(r, list) {
    const n = r.cfg.bots ? Math.max(r.cfg.seats, list.length) : list.length, pairs = shuffle(TEAMS.map((_, i) => i)), teams = shuffle(Array.from({ length: n }, (_, i) => pairs[i % TEAMS.length])), nums = shuffle(Array.from({ length: 97 }, (_, i) => i + 2));
    r.seats = []; for (let i = 0; i < n; i++) r.seats.push(newSeat(r, i, nums[i], teams[i], list[i]));
  }
  function lineUp(r) {   // решітка: за найкращим колом практики; хто кола не проїхав — позаду за жеребом (люди перед ботами)
    return shuffle(r.seats.slice()).sort((a, b) => (a.best || 1e9) - (b.best || 1e9) || (a.best ? 0 : a.bot - b.bot));
  }

  function onHost(r, m) {
    switch (m.t) {
      case 'open': if (!r.open || r.phase === 'lobby') setCfg(r, m.cfg); setOnly(r, m.only); {
        let fresh = false; if (m.k === undefined) r.key = ''; else if (!r.open || m.fresh || !r.key) fresh = setKey(r, !m.fresh && isKey(m.k) ? m.k : newKey());
        openRoom(r, true); if (r.key) send(r.host, { t: 'key', k: r.key, fresh }); } lobby(r); return;
      case 'close': openRoom(r, false); return;
      case 'ping': send(r.host, { t: 'pong', c: m.c, s: clock() }); return;
      default: if (!r.open) return;
    }
    switch (m.t) {
      case 'cfg': setCfg(r, m.cfg || m); lobby(r); return;
      case 'seats': {
        if (r.phase === 'race') return err(r, 'Гонка идёт — новых пилотов можно выбрать после финиша.');
        const seen = new Set(), list = (Array.isArray(m.pilots) ? m.pilots : []).map(person).filter(o => o && !seen.has(o.key) && seen.add(o.key) && !(isBanned && isBanned(r.id, o.nick))).slice(0, r.cfg.seats);
        if (!list.length) return err(r, 'Не выбран ни один пилот.');
        stop(r); r.res = null; for (const q of r.seats) if (seen.has(q.key) && q.p) { q.p.seat = null; q.p = null; } else unseat(r, q);
        takeSeats(r, list); r.dns = []; r.phase = 'grid'; begin(r, false); lobby(r); return;
      }
      case 'me': {   // стрімер їде сам. Місця ще немає — додаємо, практика починається заново (найкращі кола лишаються)
        const o = person(m); if (!o) return; const has = r.seats.some(q => q.key === o.key);
        if (!has) {
          if (r.phase !== 'grid') return err(r, 'Сесть за руль можно до старта гонки.');
          if (r.seats.length >= 20) return err(r, 'Все 20 мест заняты — сначала уберите одного пилота.');
          const free = (n, f) => { let i = 0; while (r.seats.some(q => f(q) === i)) i++; return i < n ? i : 0; }, use = TEAMS.map((_, i) => r.seats.filter(q => q.team === i).length); let num; do num = crypto.randomInt(2, 99); while (r.seats.some(q => q.num === num));
          r.seats.push(newSeat(r, free(20, q => q.slot), num, use.indexOf(Math.min(...use)), o)); begin(r, false); lobby(r);
        }
        r.me = o.key; for (const [t, w] of r.tokens) if (key(w.nick) === o.key) r.tokens.delete(t);
        const k = crypto.randomBytes(16).toString('hex'); r.tokens.set(k, { nick: o.nick, plat: o.plat, me: true }); send(r.host, { t: 'ticket', k }); return;
      }
      case 'swap': {
        const s = r.ses, q = (s ? s.list : r.seats)[m.i]; if (!q || !(r.phase === 'grid' || (r.phase === 'race' && !m.pilot))) return;
        const o = m.pilot ? person(m.pilot) : null; if (m.pilot && !o) return;
        if (o && r.seats.some(x => x !== q && x.key === o.key)) return err(r, o.nick + ' уже в списке пилотов.');
        if (o && isBanned && isBanned(r.id, o.nick)) return err(r, o.nick + ' в чёрном списке.');
        if (o && q.key === o.key) return;
        unseat(r, q); seatFor(r, q, o); if (s && !s.dead) change(r, s, m.i | 0);
        const c = castOf(s ? s.list : r.seats); send(r.host, { t: 'cast', cast: c }); for (const x of r.seats) if (x !== q && x.p) send(x.p.ws, { t: 'cast', cast: c });
        if (online(q.p)) { welcome(r, q.p); if (q.p.load >= 100) wheel(r, q); } stat(r, q); lobby(r); return;
      }
      case 'start': {
        const live = r.seats.filter(q => !q.bot);
        if (r.phase === 'race') return err(r, 'Гонка уже идёт.');
        if (!live.length && m.test) { for (const q of r.seats) unseat(r, q); r.seats = []; r.res = null; const b = r.cfg.bots; r.cfg.bots = true; takeSeats(r, []); r.cfg.bots = b; }   // подивитись на гонку без людей
        else {
          if (r.phase !== 'grid') return err(r, 'Сначала выберите пилотов.');
          if (!live.some(q => online(q.p))) return err(r, 'Ни одного пилота нет на связи: никто не управляет машинами. Дождитесь пилотов или выберите других.');
          if (!live.some(q => online(q.p) && q.p.load >= 100)) return err(r, 'Пилоты ещё загружают гонку — подождите несколько секунд.');
        }
        r.dns = []; if (live.length && !r.cfg.bots) {   // без ботів місце порожнім не лишаємо: хто не прийшов — не стартує (DNS)
          const no = live.filter(q => !online(q.p) && !(q.p && Date.now() - q.p.goneAt < BLINK_MS)); r.dns = no.map(q => ({ nick: q.nick, plat: q.plat })); for (const q of no) unseat(r, q); r.seats = r.seats.filter(q => !no.includes(q));
        }
        r.phase = 'race'; begin(r, true); lobby(r); return;
      }
      case 'again':
        if (r.key && r.phase === 'done' && r.seats.some(q => !q.bot)) { setKey(r, newKey()); send(r.host, { t: 'key', k: r.key, fresh: true }); lobby(r); return; }   // гонку доїхали — далі нове посилання
        stop(r); for (const q of r.seats) unseat(r, q); r.seats = []; r.res = null; r.phase = 'lobby'; lobby(r); return;
      default:
    }
  }
  function hosted(r, ws) {   // сторінку ведучого відкрито або перезавантажено — віддаємо все, що є
    const s = r.ses, list = s ? s.list : r.seats;
    send(ws, { t: 'hosted', room: r.id, k: r.open ? r.key : '', open: r.open, phase: r.phase, cfg: { ...r.cfg }, only: r.only, list: [...r.players.values()].filter(online).map(p => ({ id: p.id, nick: p.nick, plat: p.plat })), cast: castOf(list), st: list.map((q, i) => { q.st = ''; const o = []; stat({ ...r, host: { readyState: 1, send: x => o.push(JSON.parse(x)) } }, q); return o[0] ? { i, st: o[0].st, p: o[0].p } : { i, st: 'wait', p: 0 }; }) });
    if (!s) return; const f0 = s.dead ? s.f : Math.max(0, s.f - HIST);
    send(ws, sesMsg(r, s, { f0, ev: s.ev })); if (r.res) send(ws, r.res); if (s.dead) send(ws, { t: 'end', f: s.f }); else for (let f = f0; f < s.f; f++) { const b = s.hist[f % HIST]; if (b) raw(ws, b); }
  }

  // ═════════════════════════════════════════════════════════════
  //  СЕСІЯ: практика або гонка
  // ═════════════════════════════════════════════════════════════
  const I = {}, E = {}, ID = new Uint8Array(32), DI = new Float64Array(32), SN = Buffer.alloc(32 * CAR);   // робочі буфери, спільні на всі кімнати
  function begin(r, race) {
    stop(r); const { T } = world(), list = race ? lineUp(r) : r.seats, n = list.length, laps = race ? r.cfg.laps : 99, now = clock();
    const s = r.ses = { id: ++r.sesId, dns: race ? r.dns : [], race, kind: race ? 'race' : 'practice', laps, end: laps * T.L, list, n, tOn: [6, 7, 8, 9, 10].map(q => (race ? q * HZ : 0)), tGo: race ? 10 * HZ + crypto.randomInt(60, 151) : 0,
      t0: Math.ceil(now) + (race ? 4000 : 500), at: now, wait: false, cars: [], N: -1e9, auto: 0, f: 0, snapT: -1e9, snapN: 0, miniT: 0, hist: new Array(HIST).fill(null), cross: [], hq: [], cr: createCrash(W.D, n), hot: new Float64Array(n * n).fill(-9), outs: 0, noHum: 0, ev: [], evq: [], od: Array.from({ length: n }, (_, i) => i),
      conf: new Int8Array(n * n), flip: new Float64Array(n * n), diff: new Float64Array(n * n), fp: new Uint8Array(n * n), fs: new Float64Array(n * n), lead: 0, lap: 1, best: null, done: 0, order: [], times: new Array(n).fill(null), flag: 0, win: -1, over: false, stopAt: race ? 0 : PRACTICE_MAX, dead: false,
      pt: race ? new Float32Array(n * (Math.ceil(laps * T.L / 25) + 2)) : null, PM: Math.ceil(laps * T.L / 25) + 2 };
    s.cap = s.tGo / HZ + laps * LAP_MAX;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) s.conf[i * n + j] = 1;
    s.cars = list.map((q, i) => newCar(s, q, i)); relist(s);
    // хто в грі: гонка — усі; практика — боти одразу, люди — коли сторінка завантажиться
    r.timer = setInterval(() => run(r, s), Math.max(1, LOOP_MS / speed));
    toHostSession(r, s); for (const p of r.players.values()) { if (p.seat) send(p.ws, { t: 'seat', i: list.indexOf(p.seat), cast: castOf(list) }); send(p.ws, sesMsg(r, s, { you: p.seat ? list.indexOf(p.seat) : -1 })); }
    for (const q of list) { q.st = ''; if (online(q.p) && q.p.load >= 100) wheel(r, q); stat(r, q); }
  }
  const toHostSession = (r, s) => { send(r.host, { t: 'cast', cast: castOf(s.list) }); send(r.host, sesMsg(r, s, { f0: 0, ev: [] })); };
  function newCar(s, q, i) {
    const { D } = W, c = { i, q, car: D.spawn(s.race ? i : q.slot, { go: s.tGo, laps: s.race ? s.laps : 0 }), live: s.race || q.bot, own: false, lost: false, drv: null, o: { i, S: 0, d: 0, v: 0, fin: 0, bot: true }, oth: [], xs: [0, 0, 0], cut: 0, side: 1,
      qb: new Uint8Array(RING * IN), qt: new Int32Array(RING).fill(-1), hi: 0, at: 0, sync: 0, syncs: 0, dirty: false, now: false, chk: false, us: 0, dd: false, gone: false, outAt: 0, by: -1, byT: -1e9, autoN: 0, drove: 0, l0: 0, best: s.race ? 0 : q.best || 0, place: 0, mk: 1, fl: 0,
      fr: Buffer.alloc(FRN * FR), fS: new Float64Array(FRN), fV: new Float32Array(FRN), fD: new Float32Array(FRN), fF: new Uint8Array(FRN), fB: new Float32Array(FRN), fH: new Float32Array(FRN), ofA: -9, ofOn: false, spA: -9, htA: -9 };
    park(s, c); return c;
  }
  const relist = s => { for (const c of s.cars) c.oth = s.cars.filter(x => x !== c && x.live && !x.gone).map(x => x.o); };
  function park(s, c) { rec(c); const a = (c.car.tick >> 1) % FRN; for (let k = 0; k < FRN; k++) if (k !== a) { c.fr.copy(c.fr, k * FR, a * FR, a * FR + FR); c.fS[k] = c.fS[a]; c.fV[k] = c.fV[a]; c.fD[k] = c.fD[a]; c.fF[k] = 0; } }   // стоїть на місці — однакові кадри на все кільце
  function change(r, s, i) {   // на місці i інша людина або бот
    const c = s.cars[i], q = c.q; c.own = false; c.lost = false; c.drv = null;
    if (!s.race) { const n = Math.max(0, s.N); c.car = W.D.spawn(q.slot, { go: n, laps: 0, tick: n }); c.live = q.bot; c.l0 = c.autoN = 0; park(s, c); relist(s); }
  }
  function stop(r) {   // кінець сесії: таймер геть, буфери — смітникові
    const s = r.ses; clearInterval(r.timer); r.timer = null; r.ses = null; if (s) { s.dead = true; s.cars = []; s.hist = []; s.pt = null; s.cross = []; s.hq = []; }
  }
  function finale(r, s) {   // усе показано: цикл стоїть, лишаємо тільки підсумок для тих, хто перезайде
    clearInterval(r.timer); r.timer = null; s.dead = true; s.cars = []; s.hist = []; s.pt = null; const m = JSON.stringify({ t: 'end', f: s.f }); raw(r.host, m); for (const q of s.list) if (q.p) raw(q.p.ws, m);
  }

  // ── кермо: сторінка бере машину / віддає автопілоту ──
  function wheel(r, q) {
    const s = r.ses, i = inSes(r, q); if (!s || s.dead || i < 0 || q.bot) return; const c = s.cars[i], n = Math.max(0, s.N); if (c.car.fin > 0 || c.gone || s.over) return;
    if (!c.live) { c.car = W.D.spawn(q.slot, { go: n, laps: 0, tick: n }); c.live = true; c.l0 = 0; park(s, c); relist(s); }
    c.own = true; c.lost = false; c.hi = c.car.tick; c.qt.fill(-1); c.at = Math.max(clock(), s.t0); c.dirty = c.now = true; stat(r, q);
  }
  function leave(r, p) { const s = r.ses, i = inSes(r, p.seat); if (s && !s.dead && i >= 0) { s.cars[i].own = false; s.cars[i].lost = false; } }
  function release(r, s, c, why) { if (!c.own) return; c.own = false; c.lost = why === 'lost'; if (c.q.p) send(c.q.p.ws, { t: 'auto', on: true, tick: c.car.tick, why }); stat(r, c.q); }

  // ── один такт однієї машини ──
  function look(s, k) { for (const c of s.cars) if (c.live) { const a = c.car, o = c.o; o.S = a.S + a.v * (k - a.tick) / HZ; o.d = a.d; o.v = a.v; o.fin = a.fin; o.bot = c.q.bot || !(c.own || c.drove); } }   // де всі будуть на такт k; порожнє місце під автопілотом для ботів — теж бот
  const rides = (c, t) => t - c.goT < STUCK && t - c.gas < STUCK;
  function tick(s, c, u) {
    const a = c.car, k = a.tick, S0 = a.S, cr = a.cross; W.D.step(a, u); if (a.tick !== k + 1) a.tick = k + 1; c.us = u.steer; if (u.thr > 0) c.gas = k / HZ; c.fl |= a.flg; s.cr.put(c.i, a);
    if (a.dead > 0 !== c.dd) { c.dd = a.dead > 0; if (c.dd && s.race) later(s, { t: k / HZ, type: 'crash', a: c.i, by: blame(c, k), c }); } if (a.out > 0 && !c.gone) { c.gone = true; later(s, { t: k / HZ, type: 'out', a: c.i, by: c.dd ? blame(c, k) : undefined, why: c.dd ? 'crash' : 'idle', c }); relist(s); }
    if (S0 < 0 && a.S >= 0 && !c.l0) c.l0 = k + S0 / (S0 - a.S);     // перший перетин лінії: звідси міряємо перше коло практики
    if (a.cross !== cr) { const m = Math.floor(a.top / W.L), x = { t: a.cross / HZ, i: c.i, m, time: (s.race || m > 1 || !c.l0 ? a.lapT : a.cross - c.l0) / HZ, ok: c.q.bot || c.autoN < a.lapT * 0.1 }; c.autoN = 0; let j = s.cross.length; while (j && s.cross[j - 1].t > x.t) j--; s.cross.splice(j, 0, x); }
    if (!(a.tick & 1)) rec(c);
  }
  // події зіткнень чекають свого кадру: машини живуть на різних тактах
  const later = (s, e) => { let j = s.hq.length; while (j && s.hq[j - 1].t > e.t) j--; s.hq.splice(j, 0, e); };
  const blame = (c, k) => (c.by >= 0 && k - c.byT < BLAME * HZ ? c.by : undefined);
  function bump(s, p, q, vn, k) {   // p і q зіткнулись на такт k
    p.chk = q.chk = true; if (vn < 2.5) return; if (vn > 4) { p.by = q.i; q.by = p.i; p.byT = q.byT = k; }
    const x = p.i * s.n + q.i; if (k / HZ - s.hot[x] < 1.2) return; s.hot[x] = k / HZ; const f = p.car.S < q.car.S; later(s, { t: k / HZ, type: 'contact', a: f ? p.i : q.i, b: f ? q.i : p.i, q: r2(vn), c: f ? p : q });
  }
  function crashes(s) { for (const c of s.cars) c.ai = c.q.bot || !c.own; s.cr.run(s.cars, (p, q, vn, k) => bump(s, p, q, vn, k)); }
  function auto(s, c) {   // бот або автопілот: ті самі байти керування, та сама фізика
    const q = c.q, b = c.drv || (c.drv = createBot(W.D, q.bot ? { seed: q.num * 31 + s.id, skill: q.skill, yield: s.race } : { seed: q.num, skill: 0.5, pace: AUTO_PACE }));
    if (c.gone) { I.steer = I.thr = I.brk = I.tow = I.push = I.hold = I.reset = I.ers = I.stab = 0; tick(s, c, I); return; } if (s.over && !(c.car.fin > 0)) b.pace = COOL_PACE; b.drive(c.car, c.oth, I); c.autoN++; tick(s, c, I);
  }
  // Буксир, поштовх і притримування сторінка рахує сама — за тим, де малює сусідів. Приймаємо, лише коли поруч справді хтось є (D.vet, з поправкою
  // на затримку звʼязку), а різницю з тим, що бачить сервер, списуємо з невеликого запасу: чесній сторінці його вистачає, а «вічний буксир» чи
  // «чуже гальмо» перед кожним поворотом швидко закінчуються.
  function vet(s, c, u, N) {
    const a = c.car, D = W.D, t = u.tow, p = u.push, h = u.hold, own = Math.max(0, N - a.tick);
    for (const o of c.oth) { const b = s.cars[o.i].car; o.S = b.S + b.v * (a.tick - b.tick) / HZ; o.d = b.d; o.v = b.v; o.lag = 6 + own + Math.max(0, N - b.tick); }
    D.vet(a, c.oth, u); D.env(a, c.oth, E); const x = c.xs;
    x[0] += Math.max(0, u.tow - E.tow) / 15; x[1] += Math.max(0, u.push * E.push > 0 ? Math.abs(u.push) - Math.abs(E.push) : Math.abs(u.push)) / 127; x[2] += Math.max(0, u.hold - E.hold) / 15;
    if (x[0] > XS_MAX[0]) { x[0] = XS_MAX[0]; u.tow = Math.min(u.tow, E.tow); } if (x[1] > XS_MAX[1]) { x[1] = XS_MAX[1]; u.push = u.push * E.push > 0 ? Math.sign(u.push) * Math.min(Math.abs(u.push), Math.abs(E.push)) : 0; } if (x[2] > XS_MAX[2]) { x[2] = XS_MAX[2]; u.hold = Math.min(u.hold, E.hold); }
    if (u.tow !== t || u.push !== p || u.hold !== h) { c.chk = true; c.cut++; }
  }
  function drivers(r, s, N, now) {
    const D = W.D;
    for (const c of s.cars) {
      if (!c.own) continue; if (now - c.at > LOST_MS) { release(r, s, c, 'lost'); continue; }
      const a = c.car; let got = 0;
      while (a.tick <= N + AHEAD) {
        const k = a.tick, q = k & (RING - 1);
        if (c.qt[q] === k) { D.unpack(c.qb, q * IN, I); const x = c.xs; for (let j = 0; j < 3; j++) x[j] = x[j] > XS_LEAK[j] ? x[j] - XS_LEAK[j] : 0; if (I.tow | I.push | I.hold) vet(s, c, I, N); tick(s, c, I); got++; if (k >= s.tGo) c.drove++; if (a.fin > 0 || a.out > 0) { release(r, s, c, a.fin > 0 ? 'fin' : 'out'); break; } }
        else if (c.hi > k || k < N - BEHIND) { look(s, k); auto(s, c); c.dirty = true; if (a.fin > 0 || a.out > 0) { release(r, s, c, a.fin > 0 ? 'fin' : 'out'); break; } }   // такт пропущено (зʼєднання впорядковане — вже не прийде) або надто пізно
        else break;
      }
      if (c.own && c.dirty && (got || c.now || now - c.sync > 1000)) { c.dirty = c.now = false; c.sync = now; c.syncs++; D.save(a, W.buf, 0); send(c.q.p.ws, { t: 'resync', tick: a.tick, now: clock(), st: Array.from(W.buf) }); }
    }
  }
  function autos(s, N) {
    let any = false; for (const c of s.cars) if (c.live && !c.own) any = true;
    if (any) for (let k = Math.max(0, s.auto); k < N; k++) { look(s, k); for (const c of s.cars) if (c.live && !c.own) while (c.car.tick <= k) auto(s, c); }
    s.auto = N;
  }

  // ── кадр машини: рахується на її власному часі, збирається — на спільному ──
  function rec(c) {
    const a = c.car, k = (a.tick >> 1) % FRN, o = k * FR, b = c.fr;
    b.writeInt32LE(cl(a.S * 1000, 2147483647), o); b.writeInt16LE(cl(a.d * 800, 32767), o + 4); b.writeUInt16LE(cu(a.v * 500, 65535), o + 6); b.writeInt16LE(cl(wrap(a.yaw - W.T.psi[W.at(a.S)]) * 10000, 32767), o + 8);
    b.writeInt8(cl(a.a * 2, 127), o + 10); b.writeInt8(cl(a.k * 2, 127), o + 11); b.writeInt8(cl(a.steer * 250, 127), o + 12); b[o + 13] = cu(a.thr * 15, 15) << 4 | cu(a.brk * 15, 15); b[o + 14] = cu(a.rpm * 255, 255); b[o + 15] = cu(a.gear, 255); b[o + 16] = c.fl | a.flg; b[o + 17] = 0; b[o + 18] = dmgByte(a);
    c.fS[k] = a.S; c.fV[k] = a.v; c.fD[k] = a.d; c.fF[k] = c.fl | a.flg; c.fB[k] = a.beta; c.fH[k] = a.hit || 0; c.fl = 0;
  }
  const ev = (s, t, type, o) => { const e = { t: r5(t), type, ...o }; if (s.ev.length < 4000) s.ev.push(e); s.evq.push(e); };
  const where = (S, L) => ({ s: r2(S - L * Math.floor(S / L)), S: r2(S), corner: W.corner[W.at(S)] });
  function frames(r, s) {
    let m = 1e9; for (const c of s.cars) if (c.live && c.car.tick < m) m = c.car.tick; if (m === 1e9) m = Math.max(0, s.N);
    while (2 * s.f <= m && !s.dead) frame(r, s, s.f++);
  }
  function line(r, s, x) {   // машина перетнула лінію (події йдуть у порядку справжнього часу)
    const c = s.cars[x.i]; if (!c || c.place) return; const best = x.ok && (!c.best || x.time < c.best); if (best) c.best = x.time;
    ev(s, x.t, 'laptime', { a: x.i, lap: x.m, time: r5(x.time), best });
    if (!s.race) { if (best && (!c.q.best || x.time < c.q.best)) c.q.best = x.time; return; }
    if ((x.m > 1 || s.laps < 2) && (!s.best || x.time < s.best.t)) { s.best = { i: x.i, t: r5(x.time), lap: x.m }; if (s.laps > 1) ev(s, x.t, 'fastest', { a: x.i, time: r5(x.time), lap: x.m }); }
    if (x.m < s.laps) { if (x.m >= s.lap) { s.lap = x.m + 1; ev(s, x.t, 'lap', { a: x.i, k: s.lap }); if (s.lap === s.laps) ev(s, x.t, 'final', { a: x.i, k: s.lap }); } return; }
    c.place = ++s.done; s.order.push(x.i); s.times[x.i] = r5(x.t); ev(s, x.t, 'finish', { a: x.i, pos: c.place });
    if (c.place === 1) { s.flag = x.t; ev(s, x.t, 'flag', { a: x.i }); }
    if (s.win < 0 && fair(r, c)) { s.win = x.i; ev(s, x.t, 'winner', { a: x.i }); }
  }
  const alive = c => !c.q.bot && c.drove >= HZ;   // переможець розіграшу — людина, яка справді їхала (хоч секунду сама), а не порожнє місце під автопілотом
  const fair = (r, c) => alive(c) && c.q.key !== r.me && !(isBanned && isBanned(r.id, c.q.nick));   // забанили вже під час заїзду — доїде, але не переможе
  function passed(s, i, j, t) {   // i обійшов j
    const c = s.cars[i], n = s.n, x = i < j ? i * n + j : j * n + i, pos = s.fp[x] || c.pos, S = s.fs[x] || 0, e = { a: i, b: j, pos, ...where(S, W.L), side: c.side };
    ev(s, t, 'overtake', e); if (pos === 1 && s.lead !== i) { ev(s, t, 'lead', { ...e, b: s.lead, side: undefined }); s.lead = i; }
  }
  function overtakes(s, q, t) {   // порядок пари змінився й протримався 0,4 с (або до фінішу) — дрібне «ніс у ніс» не рахуємо
    const n = s.n, C = s.cars;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const x = i * n + j, k = s.conf[x]; if (k > 1 || k < -1) continue; const a = C[i], b = C[j]; if (a.outAt || b.outAt) { s.conf[x] = (a.outAt && !b.outAt) || (b.outAt && !a.outAt) ? (a.outAt ? -2 : 2) : 2 * k; continue; } const u = a.fS[q] - b.fS[q];
      if (a.place || b.place) { const w = a.place && (!b.place || a.place < b.place) ? 1 : -1; if (w !== k) { const f = w > 0 ? i : j; if (!s.flip[x]) { s.fp[x] = C[f].pos; s.fs[x] = C[f].fS[q]; } passed(s, f, w > 0 ? j : i, s.flip[x] || s.times[C[f].i] || t); } s.conf[x] = 2 * w; continue; }
      if (u * k >= 0) s.flip[x] = 0;
      else {
        if (!s.flip[x]) { const f = k > 0 ? j : i, d = s.diff[x], z = d - u; s.flip[x] = t - 1 / 30 + (z ? Math.max(0, Math.min(1, d / z)) : 1) / 30; s.fp[x] = C[f].pos; s.fs[x] = C[f].fS[q]; C[f].side = C[f].fD[q] > C[k > 0 ? i : j].fD[q] ? 1 : -1; }
        const h = t - s.flip[x]; if ((h >= 0.4 && Math.abs(u) > 0.8) || h >= 1.2) { passed(s, k > 0 ? j : i, k > 0 ? i : j, s.flip[x]); s.conf[x] = -k; s.flip[x] = 0; }
      }
      s.diff[x] = u;
    }
  }
  function happened(r, s, e) {   // contact, crash, out — з місцем на трасі
    const { c, t, type, ...o } = e, q = Math.max(0, Math.floor(t * 30)) % FRN; if (c.place) return; Object.assign(o, { pos: c.pos, ...where(c.fS[q], W.L) });
    if (type === 'out') {
      c.outAt = t; s.outs++; o.k = s.cars.filter(x => !x.outAt && !x.place).length; ev(s, t, 'out', o); if (s.lead === c.i && !s.done) { let l = null; for (const x of s.cars) if (!x.outAt && (!l || x.fS[q] > l.fS[q])) l = x; if (l) { s.lead = l.i; ev(s, t, 'lead', { a: l.i, b: c.i }); } }
      if (!s.noHum && s.win < 0 && alive(c) && !s.cars.some(x => !x.outAt && !x.place && alive(x))) s.noHum = t;   // людей на трасі не лишилось
    } else ev(s, t, type, o);
  }
  function frame(r, s, f) {
    const q = f % FRN, t = f / 30, n = s.n, C = s.cars, od = s.od;
    while (s.cross.length && s.cross[0].t <= t) line(r, s, s.cross.shift());
    while (s.hq.length && s.hq[0].t <= t) happened(r, s, s.hq.shift());
    // місця: хто фінішував — за часом фінішу, решта — за дистанцією; у практиці — за найкращим колом
    for (const c of C) c.key = c.place ? 1e9 - c.place : s.race ? (c.outAt ? c.fS[q] - 1e7 : c.fS[q]) : c.best ? 1e6 - c.best : -c.i;
    for (let p = 1; p < n; p++) { const i = od[p], k = C[i].key; let j = p - 1; while (j >= 0 && C[od[j]].key < k) { od[j + 1] = od[j]; j--; } od[j + 1] = i; }
    for (let p = 0; p < n; p++) C[od[p]].pos = p + 1;
    const b = Buffer.allocUnsafeSlow(6 + n * FR); b[0] = 3; b.writeUInt32LE(f, 1); b[5] = n; for (const c of C) { c.fr.copy(b, 6 + c.i * FR, q * FR, q * FR + FR); b[6 + c.i * FR + 17] = c.pos | (c.gone && c.outAt ? 128 : 0); }
    s.hist[f % HIST] = b; if (r.host && r.host.bufferedAmount < 256 * 1024) raw(r.host, b);
    if (2 * f <= s.tGo) return;
    for (const c of C) if (c.live && !c.place && !c.gone) {   // помилки: виліт, занос боком, удар об стіну
      const F = c.fF[q], v = c.fV[q], off = !!(F & 8), be = Math.abs(c.fB[q]);
      if (off && !c.ofOn && t - c.ofA > 3 && v > 12) ev(s, t, 'off', { a: c.i, pos: c.pos, ...where(c.fS[q], W.L) }); if (off) c.ofA = t; c.ofOn = off;
      if (be > 0.7 && v > 5 && t - c.spA > 4) { c.spA = t; ev(s, t, 'spin', { a: c.i, pos: c.pos, ...where(c.fS[q], W.L) }); }
      if (F & 128 && c.fH[q] > 0.2 && t - c.htA > 1.5) { c.htA = t; ev(s, t, 'hit', { a: c.i, q: r2(c.fH[q]), pos: c.pos, ...where(c.fS[q], W.L) }); }
    }
    if (!s.race) return;
    for (const c of C) while (c.fS[q] >= c.mk * 25 && c.mk < s.PM) { s.pt[c.i * s.PM + c.mk] = t - (c.fS[q] - c.mk * 25) / Math.max(5, c.fV[q]); c.mk++; }   // коли хто проїхав кожні 25 м — звідси відставання
    // хто з людей ще їде: за STUCK секунд просунувся хоч на 50 м і хоч раз натиснув газ (без газу машина ще довго котиться)
    let going = false; for (const c of C) { if (!(c.goS > c.fS[q] - 50) || c.goT === undefined) { if (c.goT === undefined) c.gas = Math.max(c.gas || 0, t); c.goS = c.fS[q]; c.goT = t; } if (!c.place && !c.outAt && c.own && alive(c) && rides(c, t)) going = true; }
    const hum = C.filter(c => !c.place && !c.outAt && alive(c)); s.noHum = s.win >= 0 || !hum.length || hum.some(c => rides(c, t)) ? 0 : s.noHum || t;   // усі люди стоять — не чекаємо
    overtakes(s, q, t);
    if (!s.over && (s.done + s.outs >= n || (s.noHum && t >= s.noHum + ALL_OUT) || (s.flag && t >= s.flag + (going ? GRACE_MAX : GRACE)) || t >= s.cap)) result(r, s, f);
  }
  function result(r, s, f) {
    s.over = true; for (const i of s.od) if (!s.cars[i].place) s.order.push(i);
    if (s.win < 0) { s.win = s.order.find(i => fair(r, s.cars[i])) ?? -1; if (s.win >= 0) ev(s, f / 30, 'winner', { a: s.win }); }
    flush(r, s); s.stopAt = 2 * f + COOL * HZ; r.phase = 'done'; r.res = { t: 'result', order: s.order, times: s.times, best: s.best, winner: s.win < 0 ? null : s.win, laps: s.laps };
    for (const c of s.cars) release(r, s, c, 'over'); const m = JSON.stringify(r.res); raw(r.host, m); for (const p of r.players.values()) raw(p.ws, m); lobby(r);
  }
  function flush(r, s) {
    if (!s.evq.length) return; const e = s.evq; s.evq = []; const m = JSON.stringify({ t: 'ev', e }), k = e.filter(x => KEY_EV.has(x.type)), km = k.length ? JSON.stringify({ t: 'ev', e: k }) : null; raw(r.host, m);
    for (const p of r.players.values()) if (p.seat) raw(p.ws, m); else if (km) raw(p.ws, km);
  }
  function mini(r, s) {   // порядок і відставання в секундах — легка картинка для тих, хто без машини
    const q = Math.max(0, s.f - 1) % FRN, t = Math.max(0, s.f - 1) / 30, l = s.cars[s.od[0]], g = s.od.map(i => {
      const c = s.cars[i]; if (c === l) return 0; if (c.place && l.place) return r2(s.times[i] - s.times[l.i]); const S = c.fS[q], x = S / 25, m = Math.floor(x); if (m < 1 || m + 1 >= l.mk) return r2(Math.max(0, l.fS[q] - S) / Math.max(14, c.fV[q]));
      const a = s.pt[l.i * s.PM + m], b = s.pt[l.i * s.PM + m + 1]; return r2(Math.max(0, t - a - (b - a) * (x - m)));
    });
    const m = JSON.stringify({ t: 'mini', o: s.od, g, lap: s.lap }); raw(r.host, m); for (const p of r.players.values()) raw(p.ws, m);
  }
  function snaps(r, s, N) {
    let ref = Math.max(0, N); const C = s.cars, k = s.snapN++; for (const c of C) if (c.live && c.car.tick > ref) ref = c.car.tick;
    for (const c of C) if (c.live) {
      const a = c.car, o = c.i * CAR, y = a.yaw / PI2; SN[o] = c.i; SN[o + 1] = Math.min(255, ref - a.tick); SN.writeInt16LE(cl(a.x * 50, 32767), o + 2); SN.writeInt16LE(cl(a.z * 50, 32767), o + 4); SN.writeUInt16LE(Math.round((y - Math.floor(y)) * 65536) & 65535, o + 6);
      SN.writeInt16LE(cl(a.vx * 300, 32767), o + 8); SN.writeInt16LE(cl(a.vz * 300, 32767), o + 10); SN.writeInt16LE(cl(a.r * 8000, 32767), o + 12); SN.writeInt8(cl(c.us, 127), o + 14); SN[o + 15] = cu(a.thr * 15, 15) << 4 | cu(a.brk * 15, 15); SN[o + 16] = a.flg; SN[o + 17] = cu(a.lap, 127) | (a.out > 0 ? 128 : 0); SN[o + 18] = dmgByte(a);
    }
    for (const c of C) {
      const p = c.q.p; if (!online(p) || p.load < 100 || p.ws.bufferedAmount > 16384) continue;   // повільний канал — знімок пропускаємо: наступний однаково свіжіший
      let m = 0, h = 0; for (const x of C) if (x.live && x !== c) { const d = (x.car.x - c.car.x) ** 2 + (x.car.z - c.car.z) ** 2; let j = m++; while (j && DI[j - 1] > d) { DI[j] = DI[j - 1]; ID[j] = ID[j - 1]; j--; } DI[j] = d; ID[j] = x.i; }
      for (let j = 0; j < m; j++) if (j < NEAR || (ID[j] + k) % 3 === 0) ID[h++] = ID[j]; if (c.live && !c.own) ID[h++] = c.i;
      const b = Buffer.allocUnsafe(6 + h * CAR); b[0] = 1; b.writeUInt32LE(ref, 1); b[5] = h; for (let j = 0; j < h; j++) SN.copy(b, 6 + j * CAR, ID[j] * CAR, ID[j] * CAR + CAR); raw(p.ws, b);
      if (c.own && s.N >= 0 && ((k + c.i) % 8 === 0 || c.chk)) { c.chk = false; const D = W.D, z = Buffer.allocUnsafe(5 + D.SZ * 8); D.save(c.car, W.buf, 0); z[0] = 4; z.writeUInt32LE(c.car.tick, 1); Buffer.from(W.buf.buffer, W.buf.byteOffset, D.SZ * 8).copy(z, 5); raw(p.ws, z); }
    }
  }

  // ── цикл: один таймер на кімнату, де щось їде ──
  function run(r, s) {
    if (r.ses !== s || s.dead) return; const p0 = performance.now(), now = clock();
    if (!s.wait && now - s.at > STALL_MS * speed) { s.wait = true; setImmediate(() => run(r, s)); return; }   // процес стояв: спершу прочитати сокети, інакше покараємо пілотів за чужу паузу
    s.wait = false; s.at = now; safe(r, () => {
      const N1 = Math.floor((now - s.t0) / TK); if (s.N < -1e8) s.N = N1; if (N1 - s.N > FREEZE) throw new Error('цикл стояв ' + Math.round((N1 - s.N) / HZ) + ' с');
      for (let g = 0; s.N < N1 || !g; g++) { const N = s.N = N1 < 0 ? N1 : Math.min(N1, s.N + 4); drivers(r, s, N, now); if (N > 0) { autos(s, N); crashes(s); } if (N >= 0) frames(r, s); }
      if (N1 >= s.snapT) { s.snapT = N1 + (s.race && N1 < s.tGo - 30 ? 30 : 4); snaps(r, s, N1); }
      flush(r, s); if (s.race && N1 >= s.miniT && N1 > s.tGo && !s.over) { s.miniT = N1 + HZ; mini(r, s); }
      if (s.stopAt && N1 >= s.stopAt) finale(r, s);
    });
    r.cpu += performance.now() - p0;
  }
  // помилка в грі не має зачепити решту сайту: кімнату ввічливо закриваємо, у лог — один раз
  function safe(r, fn) {
    try { return fn(); } catch (e) {
      if (!r.bad++) console.error('[GP ' + r.id + '] помилка, кімнату закрито:', (e && e.stack) || e);
      try { send(r.host, { t: 'err', m: 'Ошибка на сервере гонки — откройте заезд заново.', fatal: true }); openRoom(r, false); send(r.host, { t: 'closed' }); } catch { clearInterval(r.timer); r.timer = null; r.ses = null; r.open = false; }
    }
  }

  // ═════════════════════════════════════════════════════════════
  //  СОКЕТИ
  // ═════════════════════════════════════════════════════════════
  function input(r, p, b) {   // натискання: [2][u32 перший такт][u8 n] n×IN
    const n = b[5], s = r.ses; if (b.length < 6 + IN || b.length !== 6 + n * IN || !s || s.dead || s.over || !p.seat || p.seat.bot) return; const c = s.cars[inSes(r, p.seat)]; if (!c || c.car.fin > 0 || c.gone || p.load < 100) return;
    const k0 = b.readUInt32LE(1), N = Math.floor((clock() - s.t0) / TK); if (k0 > N + QUEUE || k0 + n < N - 4 * BEHIND) return;
    if (!c.own) { if (k0 + n < N - BEHIND || clock() - c.sync < 1000) return; wheel(r, p.seat); }   // сторінка ожила — повертаємо кермо
    let ok = false; for (let i = 0; i < n; i++) { const k = k0 + i; if (k < c.car.tick || k > N + QUEUE || k >= c.car.tick + RING) continue; const q = k & (RING - 1); c.qt[q] = k; c.qb.set(b.subarray(6 + i * IN, 6 + i * IN + IN), q * IN); if (k >= c.hi) c.hi = k + 1; ok = true; }
    if (ok) c.at = Math.max(c.at, clock());
  }
  function onPlayer(r, ws, m) {
    if (m.t === 'ping') { send(ws, { t: 'pong', c: typeof m.c === 'number' ? m.c : 0, s: clock() }); return; }
    const p = ws._p; if (!p || !r.open) return;
    if (m.t === 'load') { const was = p.load, v = Number.isFinite(+m.p) ? Math.max(0, Math.min(100, Math.floor(+m.p))) : 0; p.load = v; if (v === 100 && was < 100) wheel(r, p.seat); if (v === 100 || Date.now() - p.stAt > 300) { p.stAt = Date.now(); stat(r, p.seat); } }
    else if (m.t === 'sync') { if (Date.now() - (p.syAt || 0) < 900) return; p.syAt = Date.now(); welcome(r, p); if (p.load >= 100) wheel(r, p.seat); }
  }
  wss.on('connection', (ws, req) => {
    ws._alive = true; ws._cr = 160; ws._crAt = Date.now(); ws._over = 0;
    ws.on('pong', () => { ws._alive = true; });
    ws.on('error', () => { /* close прибере */ });
    ws.on('message', (data, isBinary) => {
      const r = ws._room;
      if (ws._role !== 'host') {   // до 45 повідомлень/с і запас на ривок після паузи звʼязку; хто далеко за межею — відʼєднуємо
        const now = Date.now(); ws._cr = Math.min(160, ws._cr + (now - ws._crAt) * 0.045 * speed); ws._crAt = now; if (ws._cr < 1) { if (++ws._over > 2000) try { ws.terminate(); } catch { /* ок */ } return; } ws._cr--;
      }
      if (isBinary) { if (r && ws._p && data[0] === 2 && data.length <= 6 + 255 * IN) safe(r, () => input(r, ws._p, data)); return; }
      if (data.length > (ws._role === 'host' ? 16384 : 512)) return;
      let m; try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      if (m.t === 'hello' && !r) {
        if (m.role === 'host') {
          const id = hostRoom(req); if (!id) { try { send(ws, { t: 'bye', c: 4003 }); ws.close(4003, 'unauthorized'); } catch { /* ок */ } return; }
          const q = room(id); ws._role = 'host'; ws._room = q;
          if (q.host && q.host !== ws) { const old = q.host; q.host = null; try { send(old, { t: 'bye', c: 4002 }); old.close(4002, 'taken'); } catch { /* ок */ } }   // ведучий один: остання відкрита сторінка
          q.host = ws; q.hostGoneAt = 0; safe(q, () => hosted(q, ws)); return;
        }
        const q = room(playerRoom(req)); ws._role = 'player'; ws._room = q; q.socks.add(ws);
        ws._token = typeof m.token === 'string' ? m.token.slice(0, 64) : ''; ws._k = typeof m.k === 'string' ? m.k.slice(0, 16).toLowerCase() : '';
        if (q.open) safe(q, () => { admit(q, ws); if (!ws._p) send(ws, lobbyMsg(q)); }); else send(ws, { t: 'closed' });
        return;
      }
      if (!r) return;
      if (ws._role === 'host') { if (ws === r.host) safe(r, () => onHost(r, m)); return; }
      safe(r, () => onPlayer(r, ws, m));
    });
    ws.on('close', () => {
      const r = ws._room; if (!r) return;
      if (ws._role === 'host') { if (r.host === ws) { r.host = null; r.hostGoneAt = Date.now(); } return; }
      r.socks.delete(ws); dropCode(r, ws); const p = ws._p; if (p && p.ws === ws) safe(r, () => gone(r, p));
    });
  });

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const r of rooms.values()) {
      if (r.open && !r.host && r.hostGoneAt && now - r.hostGoneAt > HOST_GRACE_MS) { r.hostGoneAt = 0; safe(r, () => openRoom(r, false)); }
      for (const [c, q] of r.codes) if (now - q.at > CODE_TTL_MS || q.ws.readyState > 1) { r.codes.delete(c); q.ws._code = null; if (q.ws.readyState === 1 && r.open) giveCode(r, q.ws); }
      if (!r.open && !r.host && !r.socks.size && !r.tokens.size) rooms.delete(r.id);   // чужі ?c=… не накопичуються
    }
  }, 2000);
  const ping = setInterval(() => { for (const ws of wss.clients) { if (!ws._alive) { try { ws.terminate(); } catch { /* ок */ } continue; } ws._alive = false; try { ws.ping(); } catch { /* ок */ } } }, 30000);
  for (const t of [sweep, ping]) if (t.unref) t.unref();
  const get = id => rooms.get(rid(id));
  return {
    chatCode, isOpen: id => { const r = get(id); return !!(r && r.open); }, hasHost: id => { const r = get(id); return !!(r && r.open && r.host); },
    stats: id => { const r = get(id); return r ? { open: r.open, phase: r.phase, players: [...r.players.values()].filter(online).length, seats: r.seats.length, bytesOut: r.out, cpuMs: Math.round(r.cpu) } : null; },
    ...(dev ? { rooms, clock, world } : {}),
  };
}
