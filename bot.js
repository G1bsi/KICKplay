import WebSocket from 'ws';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import crypto from 'crypto';
import zlib from 'zlib';
import { createPlayRelay } from './ws-play.js';
import { createEggsRelay } from './ws-eggs.js';
import { createGpRelay } from './ws-gp.js';
import { createBr3Relay } from './ws-br3.js';
import { createGuessBook, normCmd } from './guesses.js';
import { createYouTubeChat } from './yt-chat.js';
import { createTwitchChat, normTwitchChannel } from './twitch-chat.js';
import { createKickApi } from './kick-api.js';
import { createSevenTv } from './seventv.js';
import { createTwitchAvatars } from './twitch-avatars.js';
import { createGuess } from './guess.js';
import { createAI } from './guess-ai.js';
const MP_ENABLED = process.env.MP !== '0';   // мультиплеєр фіналу Батл Рояля (фіналісти грають самі); MP=0 — вимкнути

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── Настройки ──────────────────────────────────────────────
// Кілька стрімерів на одному сайті: кожен входить своїм паролем і бачить лише свій канал —
// свою реєстрацію, переможців, блеклист і чат. Задаються в Environment Variables на Render:
//   STREAMERS = канал1:пароль1;канал2:пароль2
//   або JSON: [{"channel":"канал1","password":"...","chatroom":123,"botToken":"..."}]
// Без STREAMERS працює як раніше — один стрімер з KICK_CHANNEL / KICK_CHATROOM / WEB_PASSWORD / BOT_TOKEN.
// Безкоштовний Render присипляє сервіс після 15 хв без запитів ззовні. Сплячий
// бот — це зупинений процес: сокет до чату Kick мертвий, повідомлення тих хвилин
// утрачені назавжди, а файл стану може обнулитись при пробудженні. Тому раз на
// KEEPALIVE_MIN хвилин смикаємо власний /healthz через зовнішню адресу (її Render
// сам кладе в RENDER_EXTERNAL_URL) — для платформи це вхідний запит, і сон не настає.
// Вимкнути: KEEPALIVE=0. Своя адреса: KEEPALIVE_URL=https://...
const KEEPALIVE_URL = (process.env.KEEPALIVE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const KEEPALIVE_MIN = Number(process.env.KEEPALIVE_MIN) || 10;
const KEEPALIVE_ON = KEEPALIVE_URL && process.env.KEEPALIVE !== '0';
// де лежать файли стану. На Render код стирається при кожному деплої, тож STATE_DIR має вказувати на постійний диск
// (Disks → Mount Path, напр. /var/data): тоді учасники, переможці, блеклист і «Колесо стрима» переживають оновлення сайту
let STATE_DIR = process.env.STATE_DIR || __dirname;
try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.accessSync(STATE_DIR, fs.constants.W_OK); }
catch (e) { console.error('[STATE] тека ' + STATE_DIR + ' недоступна для запису (' + e.message + ') — пишу поруч із кодом'); STATE_DIR = __dirname; }
console.log('[STATE] файли стану: ' + STATE_DIR + (process.env.STATE_DIR ? ' (STATE_DIR)' : ' (поруч із кодом — на Render зникає при деплої)'));
const STATE_FILE  = path.join(STATE_DIR, 'marble_state.json');

// ── Стрімери (окремі «сайти» за одним посиланням) ──
// чат-боти Kick: не реєструємо їх, коли участь — за будь-яке повідомлення
const CHAT_BOTS = new Set(['botrix', 'kicklet', 'kickbot', 'streamelements', 'nightbot', 'fossabot', 'moobot', 'sery_bot', 'wizebot']);
function parseStreamers() {
  const raw = (process.env.STREAMERS || '').trim();
  if (!raw) {
    // старий режим: один стрімер
    return [{ channel: (process.env.KICK_CHANNEL || '').trim().toLowerCase(), password: process.env.WEB_PASSWORD,
      chatroom: Number(process.env.KICK_CHATROOM) || 235222, botToken: process.env.BOT_TOKEN || '' }];
  }
  let list;
  if (raw[0] === '[') {
    try { list = JSON.parse(raw); } catch (e) { console.error('[STREAMERS] JSON не читається: ' + e.message); process.exit(1); }
  } else {
    list = raw.split(/[;\n]+/).map(x => x.trim()).filter(Boolean).map(x => {
      const k = x.indexOf(':');
      return k < 0 ? { channel: x } : { channel: x.slice(0, k).trim(), password: x.slice(k + 1).trim() };
    });
  }
  return list.map((c, i) => ({
    channel: String(c.channel || '').trim().toLowerCase().replace(/^@/, ''),
    password: c.password != null ? String(c.password) : '',
    chatroom: Number(c.chatroom) || (i === 0 ? Number(process.env.KICK_CHATROOM) || 0 : 0),
    // токен бота: свій у JSON, інакше BOT_TOKEN — лише для першого стрімера (як було)
    botToken: c.botToken || (i === 0 ? process.env.BOT_TOKEN || '' : ''),
    // мультистрім: YouTube-канал стрімера (@нік або id UC…) — його чат теж читаємо (потрібен YOUTUBE_API_KEY)
    youtube: String(c.youtube || '').trim(),
    twitch: String(c.twitch || '').trim(),   // Twitch-канал за замовчуванням (зазвичай стрімер вписує його сам у панелі)
  })).map(c => ({ ...c, youtube: c.youtube || YT_DEFAULTS[c.channel] || '' }));
}
// YouTube-канали за замовчуванням (якщо в STREAMERS поле youtube не вписано): канал=@нік через кому. Інший список — змінною YOUTUBE_CHANNELS на Render.
var YT_DEFAULTS = Object.fromEntries((process.env.YOUTUBE_CHANNELS ?? 'zloyn=@ZLOYnMoney').split(/[,;\s]+/).filter(x => x.includes('='))
  .map(x => { const [k, v] = x.split('='); return [k.trim().toLowerCase().replace(/^@/, ''), v.trim()]; }));
// «Только подписчики» (повзунок у панелі, T.subsOnly): у розіграш реєструються лише ті, у кого в чаті Kick значок
// subscriber / founder. Глядачів YouTube (мультистрім) це не обмежує. Подарована підписка дає той самий значок — чат Kick їх не розрізняє.
// Повзунок є лише в каналів зі списку SUBS_CHANNELS (за замовчуванням zloyn; інший список — змінною на Render, як WHEEL_CHANNELS).
const SUBS_CHANNELS = (process.env.SUBS_CHANNELS ?? 'zloyn').split(/[,;\s]+/).map(x => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
const subsAllowed = T => SUBS_CHANNELS.includes(String(T.channel || '').toLowerCase());
// Тестовий профіль: каналам зі списку TEST_CHANNELS (за замовчуванням g1bsi — канал власника, і skillzor, з ним тестуємо; порожнє значення вимикає) відкриті ВСІ режими:
// «Крейзи» і нові — Egg Guys, Гран-при, Батл Рояль 3 (крім «Колеса стрима» — воно лише в WHEEL_CHANNELS). Самі канал і пароль, як і в інших стрімерів, задаються в STREAMERS.
const TEST_CHANNELS = (process.env.TEST_CHANNELS ?? 'g1bsi,skillzor').split(/[,;\s]+/).map(x => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
const isTestChannel = T => TEST_CHANNELS.includes(String(T.channel || '').toLowerCase());
// Нова версія панелі й нові режими з 26.12.2026 відкриті ВСІМ стрімерам. Аварійний відкат без коду: NEW_MODES=test на Render — нове лишиться тільки в TEST_CHANNELS, решті повернеться стара панель.
const NEW_FOR_ALL = (process.env.NEW_MODES || 'all').trim().toLowerCase() === 'all';
const newModesAllowed = T => NEW_FOR_ALL || isTestChannel(T);
// Режим «Крейзи» з 26.12.2026 теж у всіх; за NEW_MODES=test — лише для каналів зі списку STAKE_CHANNELS (за замовчуванням stanislaw89; інший список — змінною на Render, через кому); на локалці він видний завжди.
const STAKE_CHANNELS = (process.env.STAKE_CHANNELS ?? 'stanislaw89').split(/[,;\s]+/).map(x => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
const stakeAllowed = T => NEW_FOR_ALL || isTestChannel(T) || STAKE_CHANNELS.includes(String(T.channel || '').toLowerCase());
const isSubscriber = badges => Array.isArray(badges) && badges.some(b => b && /^(subscriber|founder)$/i.test(String(b.type || '')));
function newKickState() {
  return { state: 'init', subscribed: false, msgs: 0, lastMsgAt: 0, lastError: '', reconnects: 0, since: Date.now() };
}
const TENANTS = parseStreamers().map((c, i) => ({
  id: c.channel || 'main', channel: c.channel, password: c.password, botToken: c.botToken, youtube: c.youtube || '', yt: null,
  ytOn: true,   // тумблер YouTube у «Связь»: вимкнено — чат YouTube не читаємо (і квота ключа не витрачається)
  twitch: c.twitch || '', tw: null, platform: 'kick',   // режим панелі KICK / TWITCH: з якого чату йде реєстрація (клік по логотипу)
  chatroomId: c.chatroom || (i === 0 ? 235222 : 0),   // іншим — без «чужого» дефолту: спершу знайдемо їхній чат
  // перший стрімер лишається на старому файлі стану (сумісність), решта — на своїх
  stateFile: i === 0 ? STATE_FILE : path.join(STATE_DIR, 'state_' + (c.channel || 'main').replace(/[^\w-]/g, '_') + '.json'),
  players: [], accepting: false, joinCmd: '', game: null, checks: {}, blacklist: [],
  subsOnly: false,   // повзунок «Только подписчики» в панелі
  plats: new Map(),     // нік учасника → 'kick' | 'twitch' | 'youtube': з якого чату він зареєструвався востаннє — за цим беремо аватарку (той самий нік на різних платформах — різні люди)
  twNames: new Set(),   // ніки з Twitch (малими літерами) — значок платформи, без пошуку акаунта на Kick
  ytPlayers: new Set(),   // хто з УЧАСНИКІВ зареєструвався з YouTube — для двох окремих списків і розіграшів (Kick / YouTube)
  ytNames: new Set(),   // ніки (малими літерами), що писали з YouTube — панель показує значок платформи й не шукає їх на Kick
  savedWinners: [], savedChatgameWinners: [],
  chatClients: [],        // SSE-підключення панелі цього стрімера (живий чат)
  kick: newKickState(),   // стан звʼязку з чатом — лампочка BOT STATUS у панелі
  guesses: createGuessBook(),   // «!даст 15000» з чату — їх читає віджет трекера через /api/guesses
}));
{
  const bad = TENANTS.filter(t => !t.password);
  const pw = TENANTS.map(t => t.password), dup = pw.filter((x, i) => x && pw.indexOf(x) !== i);
  const ids = TENANTS.map(t => t.id), dupId = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (bad.length || dup.length || dupId.length) {
    console.error('╔══════════════════════════════════════════════════╗');
    if (bad.length) console.error('║  ОШИБКА: не задан пароль (WEB_PASSWORD / STREAMERS) ║');
    if (dup.length) console.error('║  ОШИБКА: у двух стримеров одинаковый пароль        ║');
    if (dupId.length) console.error('║  ОШИБКА: канал указан дважды в STREAMERS           ║');
    console.error('║  Render Dashboard → Environment                    ║');
    console.error('╚══════════════════════════════════════════════════╝');
    process.exit(1);
  }
}

// Відправляє повідомлення від бота в чат стрімера (потребує його botToken)
async function sendChatAnnounce(T, msg) {
  if (!T.botToken) return;
  try {
    const res = await fetch(`https://kick.com/api/v2/messages/send/${T.chatroomId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + T.botToken,
        'Accept': 'application/json',
      },
      body: JSON.stringify({ content: msg, type: 'message' }),
    });
    if (!res.ok) {
      const text = await res.text();
      console.log(`[CHAT BOT ${T.id}] Помилка відправки:`, res.status, text.slice(0, 200));
    } else {
      console.log(`[CHAT BOT ${T.id}] Відправлено:`, msg);
    }
  } catch (e) {
    console.log(`[CHAT BOT ${T.id}] fetch error:`, e.message);
  }
}
// ───────────────────────────────────────────────────────────

// Kick вимкнув свій публічний Pusher (сокет рвався з кодом 4001 «App key not in
// this cluster») і перейшов на власний Centrifugo. Нинішній шлях: взяти гостьовий
// токен по HTTP, підключитись і підписатись на канал чату.
const KICK_WS_URL = process.env.KICK_WS_URL || 'wss://realtime.us-east-1.platform.kick.com/connection/websocket';
const KICK_TOKEN_URL = process.env.KICK_TOKEN_URL || 'https://web.kick.com/api/v1/realtime/auth/connection';

// Гостьовий токен живе ~45 хв; після розриву беремо новий
// запит із тайм-аутом: без нього fetch до Kick міг «висіти» безкінечно — і бот так і лишався без чату
// (лампочка «ЧАТ KICK» червона, перепідключення не відбувалось, бо помилки не було)
async function fetchT(url, opts, ms) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms || 10000);
  try { return await fetch(url, Object.assign({}, opts, { signal: ac.signal })); }
  catch (e) { throw new Error(e && e.name === 'AbortError' ? 'тайм-аут ' + Math.round((ms || 10000) / 1000) + 'с' : (e && e.message) || String(e)); }
  finally { clearTimeout(t); }
}
// токен realtime — один на всіх стрімерів: раніше кожен канал просив свій одночасно, і Kick відповідав
// другому 403 — один стрімер працював, інший висів без чату. Один запит на всіх + кеш на 4 хв
// Kick (Cloudflare) часто відповідає 403 на запит нового токена з хмарного IP — тоді беремо ОСТАННІЙ робочий токен:
// раніше після 4 хв кешу канал ішов по новий, отримував 403 і так і лишався без чату (інший канал жив на старому зʼєднанні)
let rtTok = null, rtTokAt = 0, rtTokP = null;
const rtBad = new Set();   // токени, які Kick відхилив при підключенні — їх більше не пропонуємо
function fetchRealtimeToken() {
  const good = rtTok && !rtBad.has(rtTok) ? rtTok : null;
  if (good && Date.now() - rtTokAt < 4 * 60000) return Promise.resolve(good);
  if (!rtTokP) rtTokP = fetchRealtimeTokenRaw()
    .then(t => { rtTok = t; rtTokAt = Date.now(); return t; })
    .catch(e => { if (good) { console.log('[WS] новий токен Kick не дали (' + e.message + ') — беру останній робочий'); return good; } throw e; })
    .finally(() => { rtTokP = null; });
  return rtTokP;
}
function dropRealtimeToken(t) { if (t) rtBad.add(t); if (!t || t === rtTok) rtTokAt = 0; }
async function fetchRealtimeTokenRaw() {
  const r = await fetchT(KICK_TOKEN_URL, {
    method: 'POST',
    // заголовки як у браузера — Cloudflare рідше відповідає 403
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9',
      'Origin': 'https://kick.com', 'Referer': 'https://kick.com/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' },
    body: JSON.stringify({ client_id: 'js' }),
  }, 10000);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const token = j && j.data && j.data.token;
  if (!token) throw new Error('у відповіді немає токена: ' + JSON.stringify(j).slice(0, 120));
  return token;
}
// ── Розіграш: стан кожного стрімера — у його обʼєкті T (players, accepting, joinCmd, game, checks, blacklist…) ──
// Блеклист («тіньовий бан»): ніки (у нижньому регістрі) ботів і мультиакаунтів. Вони реєструються й видні
// в списку учасників, але виграти не можуть — розіграші беруть лише допущених (eligible()).
// Клієнтські режими фільтрують так само (blacklist.js → blEligible).
// Головна копія живе в браузері панелі (localStorage) і приходить сюди через /api/blacklist:
// на Render файл стану зникає при кожному деплої, а список банів має жити довго.
const normNick = s => String(s || '').trim().replace(/^@+/, '').toLowerCase();
const isBanned = (T, name) => T.blacklist.includes(normNick(name));
const eligible = (T, list) => list.filter(n => !isBanned(T, n));

// Активні сесії: token → { exp, tid } — сесія привʼязана до стрімера, чий пароль ввели
const sessions = new Map();

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

// стрімер сесії або null
function sessionTenant(token) {
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (Date.now() > s.exp) { sessions.delete(token); return null; }
  return TENANTS.find(t => t.id === s.tid) || null;
}
function isValidSession(token) { return !!sessionTenant(token); }

// ── Збереження стану (кожен стрімер — свій файл) ────────────
const WHEEL_CHANNELS = (process.env.WHEEL_CHANNELS ?? 'kosteze231').split(/[,;\s]+/).map(x => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
// «Колесо стрима» (і вкладки «Розыгрыш / Другое» в панелі) — лише для каналу kosteze231 (рішення власника 26.12.2026: тестовим каналам теж не показуємо); інший список — змінною WHEEL_CHANNELS на Render,
// порожнє значення вимикає режим усім (локальне превʼю показує завжди)
function wheelEnabled(T) { return WHEEL_CHANNELS.includes(String(T.channel || '').toLowerCase()); }
/* Великий розіграш (десятки тисяч людей): пошук ніка — через Set, а файл стану пишемо не на кожного нового учасника, а раз на пару секунд.
   T.players лише росте або замінюється новим масивом, тож Set досить доповнювати хвостом; listRev — «той самий список» для панелі (?have=) */
function sendJson(req, res, body) {   // великий список стискаємо: 50 тисяч ніків — це майже мегабайт
  const h = { 'Content-Type': 'application/json' };
  if (body.length < 4096 || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, h); res.end(body); return; }
  zlib.gzip(body, { level: 4 }, (e, z) => { if (!e) h['Content-Encoding'] = 'gzip'; res.writeHead(200, h); res.end(e ? body : z); });
}
// картинки учасників з YouTube приходять лише разом із повідомленням — перепитати нема де, тож тримаємо їх у файлі стану (інакше після перезапуску лишались літери)
const YT_PIC = 'https://yt3.ggpht.com/';
function ytPics(T) {
  const out = {};
  for (const n of [...T.ytPlayers].slice(-5000)) { const c = avatarCache.get('youtube:' + n.toLowerCase()); if (c && c.url) out[n] = c.url.startsWith(YT_PIC) ? c.url.slice(YT_PIC.length) : c.url; }
  return out;
}
function hasPlayer(T, name) {
  let s = T._ps;
  if (!s || s.arr !== T.players || s.n > T.players.length) s = T._ps = { arr: T.players, n: 0, set: new Set(), rev: Math.random().toString(36).slice(2, 10) };
  while (s.n < T.players.length) s.set.add(T.players[s.n++]);
  return s.set.has(name);
}
const listRev = T => { hasPlayer(T, ''); return T._ps.rev; };
function saveSoon(T) { if (!T._saveT) T._saveT = setTimeout(() => { T._saveT = 0; saveState(T); }, 2000); }
process.on('SIGTERM', () => { for (const T of TENANTS) if (T._saveT) saveState(T); process.exit(0); });   // перезапуск на Render: дописуємо тих, хто зайшов за останні секунди
function saveState(T) {
  { let extra = T.plats.size - T.players.length - 5000; if (extra > 0) for (const n of T.plats.keys()) { T.plats.delete(n); if (--extra <= 0) break; } }   // памʼятаємо й минулі розіграші (переможці), але не без кінця; нинішні учасники — завжди найновіші
  const state = {
    rafflePlayers: T.players, raffleAccepting: T.accepting, raffleJoinCmd: T.joinCmd, raffleSubsOnly: !!T.subsOnly, ytNames: [...T.ytNames].slice(-5000), ytPlayers: [...T.ytPlayers], ytPics: ytPics(T),
    platform: T.platform || 'kick', twitchChannel: T.twitch || '', ytOn: T.ytOn !== false, twNames: [...T.twNames].slice(-5000),
    plats: [...T.plats].map(([n, p]) => p[0] + ':' + n),   // «k:нік» / «t:нік» / «y:нік»
    savedWinners: T.savedWinners, savedChatgameWinners: T.savedChatgameWinners, raffleBlacklist: T.blacklist, raffleBlacklistRev: T.blacklistRev || 0,
    wheelConfig: T.wheel || null, wheelTs: T.wheelTs || 0,
    savedAt: new Date().toISOString()
  };
  try {
    fs.writeFileSync(T.stateFile, JSON.stringify(state), 'utf8');
  } catch (e) {
    console.error(`[STATE ${T.id}] Ошибка сохранения:`, e.message);
  }
}

function loadState(T) {
  if (!fs.existsSync(T.stateFile)) return;
  try {
    const state = JSON.parse(fs.readFileSync(T.stateFile, 'utf8'));
    T.players   = Array.isArray(state.rafflePlayers) ? state.rafflePlayers : [];
    T.accepting = typeof state.raffleAccepting === 'boolean' ? state.raffleAccepting : false;
    T.joinCmd   = state.raffleJoinCmd || '';
    T.subsOnly  = state.raffleSubsOnly === true;
    T.ytNames   = new Set(Array.isArray(state.ytNames) ? state.ytNames : []);
    T.twNames   = new Set(Array.isArray(state.twNames) ? state.twNames : []);
    T.plats     = new Map((Array.isArray(state.plats) ? state.plats : []).map(x => [String(x).slice(2), { k: 'kick', t: 'twitch', y: 'youtube' }[String(x)[0]]]).filter(x => x[0] && x[1]));
    // старий файл без ytPlayers — визначаємо за ніками, що писали з YouTube
    T.ytPlayers = new Set(Array.isArray(state.ytPlayers) ? state.ytPlayers : T.players.filter(n => T.ytNames.has(String(n).toLowerCase())));
    for (const [n, u] of Object.entries(state.ytPics || {})) if (typeof u === 'string') avatarDone('youtube:' + n.toLowerCase(), /^https:\/\//.test(u) ? u : YT_PIC + u, 30 * 24 * 3600e3);
    T.platform  = state.platform === 'twitch' ? 'twitch' : 'kick';
    T.ytOn      = state.ytOn !== false;
    if (state.twitchChannel) T.twitch = normTwitchChannel(state.twitchChannel);
    T.savedWinners = Array.isArray(state.savedWinners) ? state.savedWinners : [];
    T.savedChatgameWinners = Array.isArray(state.savedChatgameWinners) ? state.savedChatgameWinners : [];
    T.blacklist = Array.isArray(state.raffleBlacklist) ? state.raffleBlacklist.map(normNick).filter(Boolean) : [];
    T.blacklistRev = +state.raffleBlacklistRev || 0;
    T.wheel = state.wheelConfig && typeof state.wheelConfig === 'object' ? state.wheelConfig : null;
    T.wheelTs = +state.wheelTs || 0;
    console.log(`[STATE ${T.id}] Восстановлено: ${T.players.length} участников, ${T.savedWinners.length} победителей, ${T.savedChatgameWinners.length} в чат-режиме`);
  } catch (e) {
    console.error(`[STATE ${T.id}] Ошибка загрузки:`, e.message);
  }
}

// Автозбереження кожні 30 секунд
setInterval(() => { for (const T of TENANTS) if (T.players.length > 0) saveState(T); }, 30000);

// ── Статика з public/ ───────────────────────────────────────
// Весь фронтенд (розмітка, стилі, клієнтський JS) живе у public/ окремими файлами.
// PROD: читається в пам'ять один раз на старті + gzip + ETag.
// DEV=1: перечитується з диска на кожен запит — правка CSS → F5 в OBS,
//        без рестарту процесу, без реконекту до Kick і без втрати активної гри.
const PUBLIC_DIR = path.join(__dirname, 'public');
// Нова версія сайту — для всіх (newModesAllowed; NEW_MODES=test повертає її лише тестовим каналам). У теці next/ лежать тільки ті файли зі старих, які в новій версії інші;
// решта береться з public/. Усе, що новій версії потрібно, вона просить за адресою /next/… (адреси /assets/ у її файлах сервер переписує сам),
// тому в решти стрімерів не міняється нічого, і кеші двох версій не змішуються. Стару версію тримаємо для відкату.
const NEXT_DIR = path.join(__dirname, 'next');
// `npm run dev` або `node bot.js --dev` — прапорець працює і на Windows,
// де інлайнове DEV=1 перед командою не задається.
const DEV = !!process.env.DEV || process.argv.includes('--dev');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',   // ESM (Rapier для марблс) — браузер вимагає JS-MIME для module-скриптів
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif':  'image/gif',
  '.woff2':'font/woff2',
  '.mp3':  'audio/mpeg',
  '.ico':  'image/x-icon',
  '.glb':  'model/gltf-binary',   // 3D-моделі перестрілки
};

// Медіа з довгим кешем (див. маршрут /assets/): міняється рідко, а на хостингу
// кожна зайва перевірка — окремий round-trip перед стартом режиму
const MEDIA_RE = /\.(webp|avif|png|jpe?g|gif|svg|ico|glb|mp3|woff2?)$/i;

const assetCache = new Map();

function loadAsset(name, dir = PUBLIC_DIR, fix = null) {
  const file = path.resolve(dir, name);
  if (!file.startsWith(dir + path.sep)) return null; // не випускаємо за межі теки
  let buf;
  try {
    if (!fs.statSync(file).isFile()) return null;
    buf = fs.readFileSync(file);
  } catch { return null; }
  if (fix) buf = fix(buf);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const etag = '"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + '"';
  // gzip лишаємо лише коли він реально менший: webp/mp3 уже стиснуті, і
  // «стиснута» копія виходила більшою за оригінал — ми слали зайві байти
  const gzTry = buf.length > 1024 ? zlib.gzipSync(buf, { level: 8 }) : null;
  const gz = gzTry && gzTry.length < buf.length * 0.92 ? gzTry : null;
  return { buf, gz, type, etag };
}

function getAsset(name) {
  if (DEV) return loadAsset(name);
  if (!assetCache.has(name)) assetCache.set(name, loadAsset(name));
  return assetCache.get(name);
}
// файл нової версії: свій із next/ або спільний із public/ (той самий буфер, без копії в пам'яті, якщо переписувати нічого)
const nextCache = new Map(), TEXT_RE = /\.(html|css|js|mjs|json)$/i;
const toNext = buf => buf.includes('/assets/') ? Buffer.from(buf.toString('utf8').replaceAll('/assets/', '/next/')) : buf;
function getNext(name) {
  if (!DEV && nextCache.has(name)) return nextCache.get(name);
  const text = TEXT_RE.test(name); let a = loadAsset(name, NEXT_DIR, text ? toNext : null);
  if (!a) { a = getAsset(name); if (a && text && a.buf.includes('/assets/')) a = loadAsset(name, PUBLIC_DIR, toNext); }
  if (!DEV && a) nextCache.set(name, a);
  return a;
}

// адреса сайту для robots.txt / sitemap.xml (інший домен — змінною SITE_URL на Render)
const SITE_URL = (process.env.SITE_URL || 'https://kickplay.app').replace(/\/+$/, '');
// контакт для «хочу доступ»: @нік → Telegram; приймаємо лише https/http/mailto, щоб у сторінку не потрапив javascript:
const CONTACT = (() => {
  let v = (process.env.CONTACT ?? '@g1bsi').trim();   // за замовчуванням — Telegram власника; порожня змінна CONTACT ховає контакт
  if (!v) return null;
  if (/^@?[A-Za-z0-9_]{4,32}$/.test(v)) v = 'https://t.me/' + v.replace(/^@/, '');
  if (!/^(https?:\/\/|mailto:)/i.test(v)) { console.log('[CONTACT] не схоже на посилання — ігнорую'); return null; }
  let label = (process.env.CONTACT_LABEL || '').trim().slice(0, 60);
  if (!label) { const m = v.match(/t\.me\/([^/?#]+)/i); label = m ? 'Telegram' : v.replace(/^(https?:\/\/|mailto:)/i, '').replace(/\/$/, ''); }
  return { url: v, label };
})();
// Віддає файл із public/. cacheControl: 'no-cache' для HTML, 'immutable' для /assets/*?v=
function sendAsset(req, res, name, cacheControl, next = false) {
  const a = next ? getNext(name) : getAsset(name);
  if (!a) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404');
    return;
  }
  if (req.headers['if-none-match'] === a.etag) {
    res.writeHead(304, { 'ETag': a.etag, 'Cache-Control': cacheControl });
    res.end();
    return;
  }
  const useGz = a.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const body  = useGz ? a.gz : a.buf;
  const headers = {
    'Content-Type': a.type,
    'Content-Length': body.length,
    'ETag': a.etag,
    'Cache-Control': cacheControl,
  };
  if (useGz) headers['Content-Encoding'] = 'gzip';
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

// Перевірка на старті: без public/ бот віддавав би 404 замість панелі
for (const required of ['index.html', 'login.html', 'app.css', 'app.js']) {
  if (!getAsset(required)) {
    console.error(`[STATIC] Не знайдено public/${required} — панель не працюватиме.`);
  }
}

// ── Парсинг cookies ─────────────────────────────────────────
function getCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === name) return v;
  }
  return null;
}

// ── HTTP сервер ─────────────────────────────────────────────
// ── Аватарки для панелі ─────────────────────────────────────
// У подіях чату Kick аватарки немає — беремо її з профілю (api/v1/users/<нік>,
// поле profilepic), кешуємо і віддаємо панелі як редирект на картинку
// (files.kick.com / s3 — <img> тягне без CORS). Запити — чергою по 3, щоб на
// розіграші з сотнями учасників не засипати Kick. Kick іноді ріже хмарні IP —
// тоді кеш тримає «немає» 15 хв, а панель показує кольорову літеру.
// Twitch — лише через офіційний API (twitch-avatars.js; без ключів — літера), YouTube присилає картинку разом із повідомленням.
// Кеш — окремо на кожну платформу: однаковий нік на Kick і на Twitch — різні люди, чужу картинку показувати не можна.
const avatarCache = new Map();        // 'платформа:нік' (lower) → { url|null, t, ttl }
const avatarQueue = [];               // ніки Kick, що чекають запиту
const avatarWaiters = new Map();      // 'платформа:нік' → [resolve]
let avatarActive = 0;
const twAvatars = createTwitchAvatars({
  clientId: (process.env.TWITCH_CLIENT_ID || '').trim(), clientSecret: (process.env.TWITCH_CLIENT_SECRET || '').trim(),
  // Twitch не відповів — за хвилину можна питати знову, а поки лишаємо стару картинку, якщо вона була
  onResult: (login, url, known) => { const key = 'twitch:' + login, old = avatarCache.get(key); if (known) avatarDone(key, url); else avatarDone(key, old ? old.url : null, 60e3); },
});
function avatarDone(key, url, ttl) {
  avatarCache.delete(key); if (avatarCache.size >= 20000) avatarCache.delete(avatarCache.keys().next().value);   // найдавніша
  avatarCache.set(key, { url, t: Date.now(), ttl: ttl || (url ? 24 * 3600e3 : 15 * 60e3) });
  (avatarWaiters.get(key) || []).forEach(fn => fn(url)); avatarWaiters.delete(key);
}
function avatarFetchOne(name) {
  const key = 'kick:' + name.toLowerCase();
  avatarActive++;
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 6000);
  fetch('https://kick.com/api/v1/users/' + encodeURIComponent(name), { signal: ac.signal, headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' } })
    .then(r => r.ok ? r.json() : null)
    .then(j => { const u = j && (j.profilepic || j.profile_pic); return typeof u === 'string' && /^https:\/\//.test(u) ? u : null; })
    .catch(() => null)
    .then(url => {
      clearTimeout(to); avatarActive--;
      avatarDone(key, url);
      avatarPump();
    });
}
function avatarPump() {
  while (avatarActive < 3 && avatarQueue.length) avatarFetchOne(avatarQueue.shift());
}
function avatarFresh(key) {
  const c = avatarCache.get(key);
  return !!c && Date.now() - c.t < c.ttl;
}
function avatarWant(plat, name) {
  const nick = String(name || '').toLowerCase(), key = plat + ':' + nick;
  if (avatarFresh(key)) return;
  if (plat === 'twitch') { twAvatars.want(nick); return; }
  if (plat !== 'kick' || !/^[a-z0-9_\-.]{1,40}$/i.test(nick)) return;
  if (avatarQueue.some(n => n.toLowerCase() === nick) || avatarWaiters.has(key)) return;
  avatarQueue.push(name); avatarPump();
}
function avatarGet(plat, name, ms) {
  const nick = String(name || '').toLowerCase(), key = plat + ':' + nick, c = avatarCache.get(key), was = c ? c.url : null;
  if (avatarFresh(key) || plat === 'youtube') return Promise.resolve(was);   // YouTube перепитати нема де — лише те, що прийшло з чату
  if (plat === 'twitch' ? !twAvatars.want(nick) : plat !== 'kick' || !/^[a-z0-9_\-.]{1,40}$/i.test(nick)) return Promise.resolve(was);
  return new Promise(res => {
    const list = avatarWaiters.get(key) || []; list.push(res); avatarWaiters.set(key, list);
    if (plat === 'kick' && !avatarQueue.some(n => n.toLowerCase() === nick) && list.length === 1) { avatarQueue.push(name); avatarPump(); }
    setTimeout(() => res(was), ms);
  });
}
// чия це аватарка. Головне — звідки людина зареєструвалась у цього стрімера; далі — в якому чаті її бачили; null — не знаємо
function platKnown(T, name) {
  const l = String(name).toLowerCase();
  return T.plats.get(name) || (T.ytNames.has(l) ? 'youtube' : T.twNames.has(l) ? 'twitch' : null);
}
// GET /api/avatar/<нік>?p=<режим панелі>  або  ?c=<кімната>: стрімер — із сесії, а на сторінці фіналіста (/play, без пароля) — з кімнати.
// Нік невідомий (доданий рукою, з CSV) — вважаємо, що він із платформи, обраної в панелі (T.platform; p потрібен лише тоді, коли стрімера не впізнали)
function avatarPlat(req, name) {
  const q = new URL(req.url, 'http://x').searchParams, c = q.get('c'), p = q.get('p');
  const T = (c && TENANTS.find(t => t.id === c)) || sessionTenant(getCookie(req, 'session')) || (TENANTS.length === 1 ? TENANTS[0] : null);
  if (T) return platKnown(T, name) || T.platform || 'kick';
  const all = new Set(TENANTS.map(t => platKnown(t, name)).filter(Boolean));   // чий це глядач, невідомо: у різних стрімерів той самий нік із різних платформ — краще літера, ніж чуже фото
  return all.size > 1 ? null : [...all][0] || (p === 'twitch' ? p : 'kick');
}

// ── Інфо про глядача відносно каналу стрімера (для картки переможця) ──
// Kick віддає created_at (акаунт), following_since (фоловить з…), subscribed_for (міс. сабу).
// Кеш: 10 хв на успіх, 2 с на «не вдалось» (Kick іноді віддає помилку — панель повторює запит).
const userInfoCache = new Map();   // канал|нік → { v, t }
function userInfoGet(T, name) {
  const nick = String(name || '').trim();
  if (!T.channel || !/^[a-z0-9_\-.]{1,40}$/i.test(nick)) return Promise.resolve(null);
  const key = T.channel + '|' + nick.toLowerCase(), c = userInfoCache.get(key);
  if (c && Date.now() - c.t < (c.v ? 600e3 : 2e3)) return Promise.resolve(c.v);
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 6000);
  return fetch('https://kick.com/api/v2/channels/' + encodeURIComponent(T.channel) + '/users/' + encodeURIComponent(nick),
    { signal: ac.signal, headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' } })
    .then(r => r.ok ? r.json() : null)
    .then(j => j && typeof j === 'object' && j.username ? {
      ok: true, username: j.username,
      createdAt: j.created_at || null,
      followingSince: j.following_since || null,
      subMonths: Number(j.subscribed_for) || 0,
      moderator: !!j.is_moderator, owner: !!j.is_channel_owner,
      banned: !!j.banned,
    } : null)
    .catch(() => null)
    .then(v => {
      clearTimeout(to);
      if (userInfoCache.size > 3000) userInfoCache.clear();
      userInfoCache.set(key, { v, t: Date.now() });
      return v;
    });
}

const MAX_BODY = 8 * 1048576;   // жоден запит панелі не буває більшим; без межі одне тіло могло з'їсти всю пам'ять процесу, спільного для всіх стрімерів
const server = http.createServer((req, res) => {
  // зіпсована адреса («/assets/%»): decodeURIComponent нижче кинув би виняток і поклав увесь процес разом з усіма стрімерами
  try { decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); res.end(); return; }
  if (req.method === 'POST') { let got = 0; req.on('data', d => { if ((got += d.length) > MAX_BODY) req.destroy(); }); }

  // Статика — ДО перевірки сесії. Інакше при протухлій сесії гейт віддає login.html
  // зі статусом 200 і Content-Type text/html замість CSS/JS, і панель рендериться
  // голим HTML прямо в ефірі.
  if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (req.url.startsWith('/assets/') || req.url.startsWith('/next/')) {
    const next = req.url.startsWith('/next/');
    const [rawPath, query] = req.url.split('?');
    const name = decodeURIComponent(rawPath.slice(next ? 6 : '/assets/'.length));
    // Медіа (картинки, моделі, звуки) кешуємо на тиждень: з 'no-cache' браузер
    // перепитував КОЖЕН файл, і бій на 80 моделях витрачав ~13 кіл RTT на самі
    // лише 304-і. Код (js/css/html) лишається no-cache — він міняється щодеплою
    sendAsset(req, res, name, /(^|&)v=/.test(query || '')
      ? 'public, max-age=31536000, immutable'
      : (MEDIA_RE.test(name) ? 'public, max-age=604800' : 'no-cache'), next);
    return;
  }

  // Сторінка гравця — публічна, БЕЗ сесійного гейта: глядачі заходять
  // з телефонів без пароля; привʼязка до ніка йде через код у чаті
  // Одне посилання на все: поки в каналі йде Egg Guys, Гран-при або новий Батл Рояль — тут сторінка цієї гри, інакше — фінал старого Батл Рояля
  if (MP_ENABLED && (req.url === '/play' || req.url === '/play/' || req.url.startsWith('/play?'))) {
    const g = liveGame(req); sendAsset(req, res, g === 'br3' ? 'br3/play.html' : g === 'gp' ? 'gp/pilot.html' : g === 'eggs' ? (eggsRelay.ver(urlRoom(req)) === 2 ? 'eggs2/play.html' : 'eggs/index.html') : 'play.html', 'no-cache', !!g || NEW_FOR_ALL);
    return;
  }
  // яку гру зараз показувати за посиланням /play (сторінки перепитують і перезавантажуються, коли гра змінилась)
  if (req.url.startsWith('/api/live?') || req.url === '/api/live') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    const g = liveGame(req);
    res.end(JSON.stringify({ run: !!g, eggs: g === 'eggs', gp: g === 'gp', br3: g === 'br3' }));   // run — «є інша гра, перезавантажся»
    return;
  }
  // Для пошуковиків (Google / Яндекс): robots.txt і sitemap.xml — публічні, до сесійного гейта.
  // Індексується лише стартова сторінка, API й сторінки гравців — ні.
  if (req.url === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    res.end('User-agent: *\nDisallow: /api/\nDisallow: /play\nDisallow: /eggs\nDisallow: /gp\nDisallow: /br3\nSitemap: ' + SITE_URL + '/sitemap.xml\n');
    return;
  }
  if (req.url === '/sitemap.xml') {
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' + SITE_URL + '/</loc><changefreq>weekly</changefreq></url></urlset>\n');
    return;
  }
  // Контакт власника на стартовій сторінці (щодо доступу): Render → CONTACT = https://t.me/нік або @нік; CONTACT_LABEL — підпис (необовʼязково)
  if (req.url === '/api/contact') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' });
    res.end(JSON.stringify(CONTACT || { url: null }));
    return;
  }

  if (MP_ENABLED && /^\/eggs\/?(\?|$)/.test(req.url)) { sendAsset(req, res, 'eggs/index.html', 'no-cache', true); return; }   // Egg Guys напряму
  if (MP_ENABLED && /^\/gp\/?(\?|$)/.test(req.url)) { sendAsset(req, res, 'gp/pilot.html', 'no-cache', true); return; }   // Гран-при напряму
  if (MP_ENABLED && /^\/br3\/?(\?|$)/.test(req.url)) { sendAsset(req, res, 'br3/play.html', 'no-cache', true); return; }   // Батл Рояль 3 напряму (сторінка стріму /br3/show — нижче, лише з паролем)

  // Повідомлення чату від офіційного API Kick (kick-api.js): без пароля, але з перевіркою підпису Kick
  if (req.url.split('?')[0] === '/kick/webhook') { kickApi.handle(req, res); return; }

  // Публічна перевірка живості — без пароля, щоб її міг смикати пінгер
  // (і щоб із телефона було видно, чи бот узагалі слухає чат)
  if (req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      ok: TENANTS.every(kickOk),
      uptimeSec: Math.round(process.uptime()),
      twitchAvatars: twAvatars.status(),   // аватарки Twitch: чи задано ключі, скільки запитів вдалося / ні
      random: rngStat,   // чи доходить до random.org (інакше розіграші йдуть на crypto)
      streamers: TENANTS.map(T => ({
        channel: T.channel || null, ok: kickOk(T), socket: T.kick.subscribed, api: kickApi.status(T.channel), state: T.kick.state, chatroom: T.chatroomId, msgs: T.kick.msgs,
        lastMsgAgo: T.kick.lastMsgAt ? Math.round((Date.now() - T.kick.lastMsgAt) / 1000) : null,
        reconnects: T.kick.reconnects, error: T.kick.lastError || null, accepting: T.accepting, players: T.players.length,
        // YouTube (мультистрім): стан пошуку ефіру — без ключів; page — що YouTube віддав серверу на сторінці /live
        youtube: T.youtube ? (T.yt ? (s => ({ on: T.ytOn !== false, state: s.state, live: s.live, via: s.via || null, apiLive: s.apiLive ?? null, error: s.error, msgs: s.msgs,
          page: s.page ? { ...s.page, agoSec: Math.round((Date.now() - s.page.at) / 1000), at: undefined } : null }))(T.yt.status()) : { error: 'нет YOUTUBE_API_KEY' }) : undefined,
        twitch: T.tw && T.twitch ? T.tw.status() : undefined,
      })),
    }));
    return;
  }

  // Прогнози з чату («!даст 15000») для віджета трекера бонусок — публічно, лише читання.
  // Віджет живе на іншому домені (GitHub Pages), тому CORS відкритий. У відповіді тільки
  // нік і число з чату; вікно часу й слово задає той, хто питає (див. guesses.js).
  //   GET /api/guesses?channel=<канал>&cmd=даст&since=<мс>&until=<мс>
  if (req.url === '/api/guesses' || req.url.startsWith('/api/guesses?')) {
    const q = new URL(req.url, 'http://x').searchParams;
    const ch = (q.get('channel') || '').trim().toLowerCase().replace(/^@/, '');
    const GT = ch ? TENANTS.find(t => t.channel === ch || t.id === ch) : (TENANTS.length === 1 ? TENANTS[0] : null);
    const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
    if (req.method !== 'GET') { res.writeHead(405, head); res.end('{"ok":false,"error":"method"}'); return; }
    if (!GT) { res.writeHead(404, head); res.end('{"ok":false,"error":"unknown channel"}'); return; }
    const since = Number(q.get('since')) || 0;
    const until = Number(q.get('until')) || Infinity;
    const cmd = normCmd(q.get('cmd'));
    const guesses = GT.guesses.list({ cmd, since, until });
    res.writeHead(200, head);
    // now — годинник бота: модерка бере з нього since/until, щоб не залежати від годинника ПК
    res.end(JSON.stringify({ ok: true, now: Date.now(), live: kickOk(GT), cmd, count: guesses.length, guesses }));
    return;
  }

  // Логін — відкритий маршрут
  if (req.url === '/api/login' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { password } = JSON.parse(body);
        const T = TENANTS.find(t => t.password === password);
        if (T) {
          const token = generateToken();
          sessions.set(token, { exp: Date.now() + 86400000, tid: T.id });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ token }));
        } else {
          setTimeout(() => { res.writeHead(401); res.end(); }, 1000);
        }
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  // аватарки — публічні (фото з профілю): їх показує й сторінка фіналіста /play без пароля. 302 на картинку або 404 (панель покаже літеру)
  if (req.url.startsWith('/api/avatar/')) {
    const name = decodeURIComponent(req.url.slice('/api/avatar/'.length).split('?')[0]), plat = avatarPlat(req, name);
    (plat ? avatarGet(plat, name, 5000) : Promise.resolve(null)).then(url => {
      // редирект памʼятаємо недовго й окремо для кожного входу: той самий нік завтра може зареєструватись з іншої платформи
      if (url) res.writeHead(302, { 'Location': url, 'Cache-Control': 'private, max-age=600', 'Vary': 'Cookie' });
      else res.writeHead(404, { 'Cache-Control': 'no-store' });
      res.end();
    });
    return;
  }

  // Перевірка сесії для всіх інших маршрутів
  const token = getCookie(req, 'session');
  const T = sessionTenant(token);   // стрімер, чий пароль ввели — усе нижче працює з його даними
  if (!T) {
    if (req.url.startsWith('/api/')) {
      res.writeHead(401); res.end();
    } else {
      sendAsset(req, res, 'login.html', 'no-cache', NEW_FOR_ALL);
    }
    return;
  }

  // SSE маршрут для живого чату (чат саме цього стрімера)
  if (req.url === '/api/chat/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    T.chatClients.push(res);
    req.on('close', () => {
      T.chatClients = T.chatClients.filter(c => c !== res);
    });
    return;
  }

  if (req.url === '/api/logout' && req.method === 'POST') {
    sessions.delete(token);
    res.writeHead(200); res.end();
    return;
  }

  // інфо про переможця для золотої картки: коли створив акаунт, з якого часу фоловить канал
  // стрімера, скільки місяців саб (api/v2/channels/<канал>/users/<нік>)
  if (req.url.startsWith('/api/userinfo/')) {
    const name = decodeURIComponent(req.url.slice('/api/userinfo/'.length).split('?')[0]);
    if (T.twNames.has(name.toLowerCase())) { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ok: false, platform: 'twitch' })); return; }
    if (T.ytNames.has(name.toLowerCase())) { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ok: false, platform: 'youtube' })); return; }
    userInfoGet(T, name).then(info => {
      res.writeHead(info ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(info || { ok: false }));
    });
    return;
  }

  // ── Розіграш (Cash Hunt) API ────────────────────────────────
  if (req.url.split('?')[0] === '/api/raffle/state') {
    // панель питає раз на 2 с і каже, скільки учасників уже має (?have=N&rev=…): шлемо лише нових. Без цього — весь список, як і було
    const q = new URLSearchParams(req.url.split('?')[1] || ''), rev = listRev(T), have = +q.get('have'), part = q.get('rev') === rev && have >= 0 && have <= T.players.length, from = part ? have : 0;
    sendJson(req, res, JSON.stringify({
      rev, from,
      tenant: T.id,
      channel: T.channel || null,
      joinCmd: T.joinCmd,
      accepting: T.accepting,
      subsOnly: !!T.subsOnly && subsAllowed(T),
      subsAllowed: subsAllowed(T),
      stakeAllowed: stakeAllowed(T),   // плитка «Крейзи» (STAKE_CHANNELS)
      newModes: newModesAllowed(T),   // плитки Egg Guys і Гран-при (TEST_CHANNELS / NEW_MODES)
      multistream: !!T.youtube,   // Kick + YouTube: панель показує значки платформ (лише таким стрімерам, напр. zloyn)
      ytNames: T.youtube ? [...T.ytNames] : [],
      ytPlayers: T.youtube ? T.players.filter(n => T.ytPlayers.has(n)) : [],   // учасники з YouTube — окремий список у панелі
      platform: T.platform || 'kick', twNames: part ? [...T.twNames].slice(-500) : [...T.twNames],   // хто з учасників / переможців із YouTube
      participants: from ? T.players.slice(from) : T.players,
      count: T.players.length,
      game: T.game,
      savedWinners: T.savedWinners,
      savedChatgameWinners: T.savedChatgameWinners,
      blacklist: T.blacklist, blacklistRev: T.blacklistRev || 0,
      // звʼязок із чатом Kick — щоб «бот не реєструє» було видно одразу в панелі
      kick: {
        ok: kickOk(T),
        api: kickApi.status(T.channel).state, apiError: kickApi.status(T.channel).error,
        state: T.kick.state,
        chatroom: T.chatroomId,
        channel: T.channel || null,
        msgs: T.kick.msgs,
        lastMsgAgo: T.kick.lastMsgAt ? Math.round((Date.now() - T.kick.lastMsgAt) / 1000) : null,
        error: T.kick.lastError || null,
        reconnects: T.kick.reconnects,
      },
      // чат YouTube (мультистрім), якщо для стрімера вказано канал
      // via: як знайшли ефір — page (сторінка каналу) чи api (запасний шлях, коли YouTube не пускає сервер)
      youtube: T.youtube && T.ytOn === false ? { handle: T.youtube, off: true, state: 'off', live: false, msgs: 0, lastMsgAgo: null, error: null }
        : T.yt ? (s => ({ handle: s.handle, via: s.via || null, state: s.state, live: s.live, msgs: s.msgs, lastMsgAgo: s.lastMsgAt ? Math.round((Date.now() - s.lastMsgAt) / 1000) : null, error: s.error }))(T.yt.status())
        : T.youtube ? { handle: T.youtube, state: 'error', live: false, msgs: 0, lastMsgAgo: null, error: 'на Render не задан YOUTUBE_API_KEY' } : null,
      twitch: T.tw ? T.tw.status() : { channel: T.twitch || '', state: 'off', msgs: 0, lastMsgAgo: null, error: null },
    }));
    return;
  }

  // Зберегти список переможців (викликається з клієнта)
  if (req.url === '/api/winners/save' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { winners } = JSON.parse(body);
        if (Array.isArray(winners)) {
          T.savedWinners = winners;
          saveState(T);
        }
        res.writeHead(200); res.end(JSON.stringify({ ok: true }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  // Зберегти список переможців режиму "Бонусбуря с чатом"
  if (req.url === '/api/chatgame-winners/save' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { winners } = JSON.parse(body);
        if (Array.isArray(winners)) {
          T.savedChatgameWinners = winners;
          saveState(T);
        }
        res.writeHead(200); res.end(JSON.stringify({ ok: true }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  // Очистити збережених переможців
  if (req.url === '/api/winners/clear' && req.method === 'POST') {
    T.savedWinners = [];
    saveState(T);
    res.writeHead(200); res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.url === '/api/raffle/csv') {
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="participants.csv"'
    });
    res.end(T.players.join('\n'));
    return;
  }

  if (req.url === '/api/raffle/setcmd' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { cmd } = JSON.parse(body);
        // порожнє слово = участь за будь-яке повідомлення в чаті
        const trimmed = (cmd || '').trim().toLowerCase();
        if (trimmed.length > 30) { res.writeHead(400); res.end(); return; }
        T.joinCmd = trimmed;
        saveState(T);
        console.log('[РОЗІГРАШ] Слово реєстрації: ' + (T.joinCmd || '(будь-яке повідомлення)'));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, cmd: T.joinCmd }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  // повзунок «Только подписчики»; панель ще й тримає його в localStorage і повторює після деплою (файл стану на Render зникає)
  // смайли 7TV для чату панелі: загальні + каналу тієї платформи, чий чат зараз показуємо → { e: { назва: id }, zw: [...] }
  if (req.url === '/api/emotes' && req.method === 'GET') {
    const tw = (T.platform || 'kick') === 'twitch';
    sevenTv.emotes(tw ? { twitch: T.tw && T.tw.roomId() } : { kick: T.kickUserId || kickApi.userId(T.channel) })
      .catch(() => ({ e: {}, zw: [] }))
      .then(j => { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(j)); });
    return;
  }

  // режим панелі KICK / TWITCH і Twitch-канал стрімера: { platform: 'kick'|'twitch', twitch: 'канал' } (обидва поля необов'язкові)
  if (req.url === '/api/raffle/platform' && req.method === 'POST') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 500) req.destroy(); });
    req.on('end', () => {
      try {
        const j = JSON.parse(body);
        if (j.platform === 'kick' || j.platform === 'twitch') T.platform = j.platform;
        if (typeof j.twitch === 'string') { T.twitch = normTwitchChannel(j.twitch); if (T.tw) T.tw.setChannel(T.twitch); }
        saveState(T);
        console.log(`[РОЗІГРАШ ${T.id}] Платформа: ${T.platform}, Twitch: ${T.twitch || '—'}`);
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, platform: T.platform, twitch: T.twitch }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  // тумблер YouTube у «Связь» (лише стрімерам із мультистрімом): { on: true|false }
  if (req.url === '/api/raffle/youtube' && req.method === 'POST') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 200) req.destroy(); });
    req.on('end', () => {
      try {
        T.ytOn = JSON.parse(body).on !== false; saveState(T);
        console.log(`[YT ${T.id}] Чат YouTube: ` + (T.ytOn ? 'ВКЛ' : 'выкл'));
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, on: T.ytOn }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/raffle/subsonly' && req.method === 'POST') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 200) req.destroy(); });
    req.on('end', () => {
      try {
        T.subsOnly = subsAllowed(T) && JSON.parse(body).on === true; saveState(T);
        console.log(`[РОЗІГРАШ ${T.id}] Только подписчики: ` + (T.subsOnly ? 'ВКЛ' : 'выкл'));
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, on: T.subsOnly }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/raffle/toggle' && req.method === 'POST') {
    T.accepting = !T.accepting;
    saveState(T);
    console.log('[РОЗІГРАШ] Реєстрація ' + (T.accepting ? 'ВІДКРИТА' : 'ЗАКРИТА'));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, accepting: T.accepting }));
    return;
  }

  // ── «Угадайка» (guess.js): стан, старт, підказка, показ відповіді, закриття ──
  if (req.url === '/api/guess/state') {
    sendJson(req, res, JSON.stringify({ g: guessOf(T).view(true), ai: !!guessAI, draw: guessDraw })); return;
  }
  if (/^\/api\/guess\/(start|hint|stop|close)$/.test(req.url) && req.method === 'POST') {
    let body = ''; const what = req.url.slice(11), G = guessOf(T);
    req.on('data', d => { body += d; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      let j; try { j = JSON.parse(body || '{}') || {}; } catch { res.writeHead(400); res.end(); return; }
      const r = what === 'start' ? G.start(j) : what === 'hint' ? { ok: G.hint(j.what) } : (G[what](), { ok: true });
      res.writeHead(r.err ? 400 : 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r));
    });
    return;
  }

  if (req.url === '/api/raffle/reset' && req.method === 'POST') {
    T.players = [];
    T.ytPlayers.clear();
    T.accepting = false;
    T.game = null;
    saveState(T);
    console.log('[РОЗІГРАШ] Список учасників очищено');
    res.writeHead(200); res.end();
    return;
  }

  // Блеклист: панель надсилає весь список (після правки або коли сервер перезапустився й список порожній)
  // «Колесо стріма»: налаштування коліс — окремо для кожного каналу. WHEEL_CHANNELS=канал1,канал2 на Render
  // задає інший список каналів (без змінної — лише kosteze231; порожня — нікому)
  if (req.url === '/api/wheel' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ enabled: wheelEnabled(T), config: wheelEnabled(T) ? (T.wheel || null) : null, ts: T.wheelTs || 0,
      tenant: T.id, legacy: WHEEL_CHANNELS.includes(String(T.channel || '').toLowerCase()) }));   // legacy — чи може це бути власник старої, спільної на весь браузер копії (wheel.js)
    return;
  }
  if (req.url === '/api/wheel' && req.method === 'POST') {
    if (!wheelEnabled(T)) { res.writeHead(403); res.end(); return; }
    let body = '';
    req.on('data', d => { body += d; if (body.length > 200000) req.destroy(); });
    req.on('end', () => {
      try {
        const { config, ts } = JSON.parse(body);
        if (!config || typeof config !== 'object' || !Array.isArray(config.categories)) { res.writeHead(400); res.end(); return; }
        T.wheel = config; T.wheelTs = +ts > 0 ? +ts : Date.now(); saveState(T);
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}');
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  // фінал Батл Рояля з живими гравцями: бот кидає в чат посилання для фіналістів (якщо в стрімера є токен бота)
  if (req.url === '/api/royale/announce' && req.method === 'POST') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      try {
        const { text } = JSON.parse(body);
        const msg = String(text || '').slice(0, 450);
        if (msg) sendChatAnnounce(T, msg);
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, bot: !!T.botToken, room: T.id }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/blacklist' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { list, rev } = JSON.parse(body);
        if (!Array.isArray(list)) { res.writeHead(400); res.end(); return; }
        // rev — коли список востаннє міняли руками. Старіша копія (друга вкладка/OBS/інший ПК з давнім списком) не перезаписує новішу:
        // інакше видалені з блеклиста поверталися назад
        const r = Math.min(+rev || 0, Date.now() + 60000);
        if (T.blacklistRev && r < T.blacklistRev) {   // і копія без позначки (стара версія панелі, не перезавантажена) — теж
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, stale: true, list: T.blacklist, rev: T.blacklistRev }));
          return;
        }
        T.blacklist = [...new Set(list.map(normNick).filter(n => n && n.length <= 40))].slice(0, 5000);
        T.blacklistRev = r || Date.now();
        saveState(T);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, list: T.blacklist, rev: T.blacklistRev, count: T.players.length }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/raffle/addtest' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { name } = JSON.parse(body);
        const trimmed = (name || '').trim();
        if (!trimmed) { res.writeHead(400); res.end(JSON.stringify({ error: 'Введите имя' })); return; }
        if (hasPlayer(T, trimmed)) { res.writeHead(200); res.end(JSON.stringify({ error: 'Уже в списке' })); return; }
        T.players.push(trimmed);
        saveState(T);
        console.log(`[РОЗІГРАШ +тест] ${trimmed} (${T.players.length})`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, count: T.players.length }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/raffle/addbulk' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { count } = JSON.parse(body);
        const n = Math.min(Math.max(parseInt(count) || 0, 1), 200);
        let added = 0;
        for (let i = 0; i < n; i++) {
          let name;
          do {
            name = 'Тестер' + Math.floor(Math.random() * 100000);
          } while (hasPlayer(T, name));
          T.players.push(name);
          added++;
        }
        saveState(T);
        console.log(`[РОЗІГРАШ +тест] добавлено ${added} тестовых участников (всего: ${T.players.length})`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, added, count: T.players.length }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/raffle/addcsv' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { names } = JSON.parse(body);
        if (!Array.isArray(names)) { res.writeHead(400); res.end(JSON.stringify({ error: 'invalid' })); return; }
        let added = 0;
        const have = new Set(T.players);   // без повного перебору списку на кожен нік: великий файл інакше зупиняв сервер на секунди
        names.forEach(name => {
          const n = String(name).trim().slice(0, 64);
          if (n && !have.has(n) && T.players.length < 20000) {
            have.add(n); T.players.push(n);
            added++;
          }
        });
        saveState(T);
        console.log(`[РОЗІГРАШ CSV] завантажено ${added} учасників (всього: ${T.players.length})`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, added, count: T.players.length }));
      } catch { res.writeHead(400); res.end(JSON.stringify({ error: 'parse error' })); }
    });
    return;
  }

  if (req.url === '/api/raffle/check/start' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { winner, seconds } = JSON.parse(body);
        const w = (winner || '').trim();
        const sec = Math.min(Math.max(parseInt(seconds) || 60, 5), 600);
        if (!w) { res.writeHead(400); res.end(); return; }
        T.checks[w] = { seconds: sec, startedAt: Date.now(), active: true, message: null, messageAt: null };
        console.log(`[РОЗІГРАШ] Таймер запущен для ${w} (${sec}с)`);

        // Відправляємо повідомлення в чат Kick
        sendChatAnnounce(T, `🏆 ПОБЕДИТЕЛЬ: @${w} | ⏳ У тебя ${sec} сек на ответ в чат!`);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/raffle/check/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ checks: T.checks }));
    return;
  }

  if (req.url === '/api/raffle/check/reset' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { winner } = JSON.parse(body);
        const w = (winner || '').trim();
        if (w) delete T.checks[w];
        res.writeHead(200); res.end();
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  // Відправка повідомлення в чат без підтвердження (коли toggle вимкнено)
  if (req.url === '/api/chat/announce' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { winner } = JSON.parse(body);
        const w = (winner || '').trim();
        if (w) sendChatAnnounce(T, `🏆 ПОБЕДИТЕЛЬ: @${w} — поздравляем!`);
        res.writeHead(200); res.end(JSON.stringify({ ok: true }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/raffle/finish' && req.method === 'POST') {
    T.game = null;
    T.checks = {};
    T.accepting = false;
    saveState(T);
    console.log('[РОЗІГРАШ] Завершено');
    res.writeHead(200); res.end();
    return;
  }

  // Випадкові числа для клієнтських розіграшів (рулетка/револьвер/чат-режим):
  // джерело — random.org, фолбек — crypto. Клієнт сам не ходить на random.org,
  // бо там немає CORS-заголовків.
  if (req.url.startsWith('/api/random/ints')) {
    const q = new URL(req.url, 'http://x').searchParams;
    const num = Math.min(Math.max(parseInt(q.get('n')) || 1, 1), 200);
    const max = Math.min(Math.max(parseInt(q.get('max')) || 2, 1), 1000000);
    const ctx = { chatroom: T.chatroomId };
    rollInts(num, max, ctx).then(ints => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ints, source: ctx.source, proof: ctx.proof }));
    });
    return;
  }

  // Перестановка 1..N для клієнтських розіграшів (револьвер, чат-режим):
  // на сторінці перевірки видно зрозумілий порядок, а не службові числа
  if (req.url.startsWith('/api/random/perm')) {
    const q = new URL(req.url, 'http://x').searchParams;
    const n = Math.min(Math.max(parseInt(q.get('n')) || 2, 2), 10000);
    // k — скільки треба вибрати (без k = перестановка всього списку)
    const k = Math.min(Math.max(parseInt(q.get('k')) || n, 1), n);
    // опис призначення ролла — глядач бачить його на сторінці перевірки
    const what = String(q.get('what') || '').slice(0, 200) || undefined;
    const ctx = { chatroom: T.chatroomId };
    truePick(n, k, what, ctx).then(order => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ order, source: ctx.source, proof: ctx.proof }));
    });
    return;
  }

  if (req.url === '/api/raffle/start' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', async () => {
      try {
        const { winners, side } = JSON.parse(body);
        const n = parseInt(winners), list = sideOf(T, side);   // side: 'main' (Kick) або 'yt' — окремі табло; без нього — усі разом
        if (!list.length) { res.writeHead(400); res.end(JSON.stringify({ error: 'Немає учасників' })); return; }
        const gridSize = list.length;
        if (!n || n < 1 || n > gridSize) {
          res.writeHead(400); res.end(JSON.stringify({ error: 'Некоректна кількість переможців (макс ' + gridSize + ')' })); return;
        }
        T.game = await buildRaffleGame(T, n, side);
        console.log(`[РОЗІГРАШ ${T.id}] Гра запущена: ${n} переможців з ${list.length} учасників (рандом: ${T.game.rollSource})`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, game: T.game }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (req.url === '/api/raffle/reroll' && req.method === 'POST') {
    if (!T.game) { res.writeHead(400); res.end(JSON.stringify({ error: 'Гра не запущена' })); return; }
    const n = T.game.winnersNeeded;
    buildRaffleGame(T, n, T.game.side).then(g => {
      T.game = g;
      console.log(`[РОЗІГРАШ ${T.id}] Рерол: нова гра, ${n} переможців (рандом: ${g.rollSource})`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, game: T.game }));
    });
    return;
  }

  if (req.url === '/api/raffle/fastreroll' && req.method === 'POST') {
    const n = T.game ? T.game.winnersNeeded :
      (() => { return null; })();
    let body = '';
    req.on('data', d => body += d);
    req.on('end', async () => {
      try {
        const parsed = body ? JSON.parse(body) : {};
        const count = parseInt(parsed.winners) || n;
        if (!T.players.length) { res.writeHead(400); res.end(JSON.stringify({ error: 'Немає учасників' })); return; }
        if (!count || count < 1 || count > T.players.length) {
          res.writeHead(400); res.end(JSON.stringify({ error: 'Некоректна кількість переможців' })); return;
        }
        const pool = eligible(T, T.players);
        if (!pool.length) { res.writeHead(400); res.end(JSON.stringify({ error: 'Немає учасників' })); return; }
        const ctx = { chatroom: T.chatroomId };
        const shuffled = await trueShuffle(pool,
          'Быстрый реролл: выбор ' + count + ' победителей из ' + pool.length, ctx);
        const winnersList = shuffled.slice(0, count);
        T.game = { winnersNeeded: count, cells: null, winners: winnersList, fast: true };
        console.log(`[РОЗІГРАШ ${T.id}] Швидкий рерол: ${winnersList.join(', ')} (рандом: ${ctx.source})`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, winners: winnersList, rollSource: ctx.source }));
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }

  if (MP_ENABLED && /^\/br3\/show\/?(\?|$)/.test(req.url)) { sendAsset(req, res, 'br3/index.html', 'no-cache', true); return; }   // Батл Рояль 3: сторінка стріму (у панелі — в iframe, в OBS — окремо; сесія вже перевірена)
  sendAsset(req, res, 'index.html', 'no-cache', newModesAllowed(T));   // нова версія панелі (next/); за NEW_MODES=test решті — стара
});

/* ── Мультиплеєр перестрілки: реле /ws/play на ТОМУ Ж http-сервері ──
   Хост (панель) підтверджується сесійною кукою; гравці — публічні,
   привʼязка ніка — кодом у чаті Kick (див. обробник ChatMessageEvent). */
/* реле створюється лише з MP=1; заглушка-обʼєкт тримає ті самі методи,
   щоб виклики з обробника чату не падали */
// кімната гравця = ?c=<канал> у посиланні (без нього — перший канал)
function urlRoom(req) { try { return new URL(req.url, 'http://x').searchParams.get('c') || TENANTS[0].id; } catch { return TENANTS[0].id; } }
const playRelay = MP_ENABLED ? createPlayRelay({
  server,
  // кімната = канал стрімера: хост — за сесією, гравець — за ?c= у посиланні з чату
  hostRoom: (req) => { const T = sessionTenant(getCookie(req, 'session')); return T ? T.id : null; },
  playerRoom: (req) => { try { return new URL(req.url, 'http://x').searchParams.get('c') || TENANTS[0].id; } catch { return TENANTS[0].id; } },
}) : { chatCode: () => false };
// Egg Guys: гру рахує сторінка стрімера, глядачі заходять тим самим кодом «!1234»
const eggsRelay = MP_ENABLED ? createEggsRelay({
  server,
  hostRoom: (req) => { const T = sessionTenant(getCookie(req, 'session')); return T && newModesAllowed(T) ? T.id : null; },
  playerRoom: urlRoom,
  isBanned: (room, nick) => { const T = TENANTS.find(t => t.id === room); return !!(T && isBanned(T, nick)); },
}) : { chatCode: () => false, isOpen: () => false };
// Гран-при: онлайн-гонку рахує сервер, машинами керують глядачі (той самий вхід кодом із чату)
const gpRelay = MP_ENABLED ? createGpRelay({
  server,
  hostRoom: (req) => { const T = sessionTenant(getCookie(req, 'session')); return T && newModesAllowed(T) ? T.id : null; },
  playerRoom: urlRoom,
  isBanned: (room, nick) => { const T = TENANTS.find(t => t.id === room); return !!(T && isBanned(T, nick)); },
}) : { chatCode: () => false, isOpen: () => false, hasHost: () => false };
// Батл Рояль 3: чат пише клітинки, бій рахує сервер (матч завантажується лише тоді, коли стрімер відкрив режим). Відкрити може лише той, кому дозволено нові режими
const br3Relay = MP_ENABLED ? createBr3Relay({
  server,
  hostRoom: (req) => { const T = sessionTenant(getCookie(req, 'session')); return T && newModesAllowed(T) ? T.id : null; },
  playerRoom: urlRoom,
  isBanned: (room, nick) => { const T = TENANTS.find(t => t.id === room); return !!(T && isBanned(T, nick)); },
  ignore: (room, nick) => CHAT_BOTS.has(String(nick || '').toLowerCase()),
}) : { chatCode: () => false, isOpen: () => false, hasHost: () => false, stats: () => null };
// яка гра зараз відкрита в каналі; дві одразу бувають лише 15 с після закриття вкладки — тоді вирішує, де ще є ведучий
function liveGame(req) { const id = urlRoom(req), e = eggsRelay.isOpen(id), g = gpRelay.isOpen(id); if (br3Relay.isOpen(id) && (br3Relay.hasHost(id) || !(e || g))) return 'br3'; return g && (!e || gpRelay.hasHost(id)) ? 'gp' : e ? 'eggs' : ''; }

// WebSocket на невідому адресу (стара сторінка, сканер) — закриваємо самі: інакше сокет лишається без обробника помилок,
// і перший же обрив з'єднання (ECONNRESET) валить увесь процес
const WS_PATHS = new Set(MP_ENABLED ? ['/ws/play', '/ws/eggs', '/ws/gp', '/ws/br3'] : []);
server.on('upgrade', (req, socket) => {
  socket.on('error', () => { /* клієнт обірвав з'єднання */ });
  if (!WS_PATHS.has((req.url || '').split('?')[0])) socket.destroy();
});

// ── Справжня випадковість: random.org (з фолбеком на crypto) ──
// Чому: розіграш має бути перевірюваним для глядачів — random.org видає
// атмосферний шум, а не псевдовипадкові числа. Мережа може лежати або
// вичерпатись квота, тому будь-який збій тихо падає назад на crypto.
const RANDOM_ORG_TIMEOUT = 3500;
// Ключ Signed API (безкоштовний на api.random.org) — Render → Environment →
// RANDOM_ORG_KEY. Є ключ → числа приходять ПІДПИСАНИМИ, і глядач може
// перевірити розіграш на офіційному сайті random.org. Немає — працює
// звичайний відкритий API, лише без сторінки перевірки.
const RANDOM_ORG_KEY = process.env.RANDOM_ORG_KEY || '';
// стан random.org для /healthz: чому розіграш пішов на crypto (без ключів і даних)
const rngStat = { key: !!RANDOM_ORG_KEY, ok: 0, fail: 0, lastErr: null, lastErrAt: null, lastOkAt: null };
function rngOk() { rngStat.ok++; rngStat.lastOkAt = new Date().toISOString(); }
function rngFail(where, e) { rngStat.fail++; rngStat.lastErr = where + ': ' + String((e && e.message) || e).slice(0, 160); rngStat.lastErrAt = new Date().toISOString(); }
// Джерело ролла ('random.org' | 'crypto') і доказ {url, serial} пишуться в ctx конкретного виклику:
// два стрімери можуть розігрувати одночасно, і спільна змінна переплутала б їхні посилання перевірки

// Підписаний ролл: JSON-RPC + посилання на форму перевірки random.org
async function randomOrgSigned(num, min, max, ctx) {
  if (!RANDOM_ORG_KEY) return null;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), RANDOM_ORG_TIMEOUT * 2);
  try {
    const res = await fetch('https://api.random.org/json-rpc/4/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ac.signal,
      body: JSON.stringify({
        jsonrpc: '2.0', method: 'generateSignedIntegers', id: Date.now(),
        params: {
          apiKey: RANDOM_ORG_KEY, n: num, min, max, replacement: true,
          userData: { app: 'KICKplay', chatroom: String(ctx.chatroom || '') },
        },
      }),
    });
    const j = await res.json();
    if (j.error) throw new Error(j.error.message || 'rpc error');
    const r = j.result;
    const data = r && r.random && r.random.data;
    if (!Array.isArray(data) || data.length !== num) throw new Error('bad payload');
    /* посилання на офіційну форму: random — base64(JSON об'єкта random),
       signature — як прийшла (base64). Саме такий формат random.org
       використовує у власних прикладах */
    const rnd64 = Buffer.from(JSON.stringify(r.random), 'utf8').toString('base64');
    ctx.proof = {
      url: 'https://api.random.org/signatures/form?format=json&random=' +
           encodeURIComponent(rnd64) + '&signature=' + encodeURIComponent(r.signature),
      serial: r.random.serialNumber || null,
    };
    return data;
  } catch (e) {
    console.log('[ROLL] signed API не спрацював (' + (e && e.message) + ') → відкритий API'); rngFail('signed', e);
    return null;
  } finally { clearTimeout(t); }
}
async function randomOrgInts(num, min, max) {
  if (num < 1 || max < min) return null;
  const url = 'https://www.random.org/integers/?num=' + num + '&min=' + min +
              '&max=' + max + '&col=1&base=10&format=plain&rnd=new';
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), RANDOM_ORG_TIMEOUT);
  try {
    const res = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': 'KICKplay raffle bot' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const out = (await res.text()).trim().split(/\s+/).map(Number);
    if (out.length !== num || out.some(v => !Number.isInteger(v) || v < min || v > max)) throw new Error('bad payload');
    return out;
  } catch (e) {
    console.log('[ROLL] random.org недоступний (' + (e && e.message) + ') → crypto'); rngFail('open', e);
    return null;
  } finally { clearTimeout(t); }
}
// n випадкових чисел [0, max) — з random.org, інакше crypto
async function rollInts(num, max, ctx = {}) {
  ctx.proof = null;
  if (max <= 1) { ctx.source = 'crypto'; return new Array(num).fill(0); }
  /* На random.org просимо діапазон 1..max — щоб число у підписаному записі
     збігалося з номером учасника у списку (людям зрозуміло: випало 29 —
     дивись 29-го). Всередині коду індекси лишаються 0-базовані. */
  const signed = await randomOrgSigned(num, 1, max, ctx);
  if (signed) { ctx.source = 'random.org'; rngOk(); return signed.map(v => v - 1); }
  const got = await randomOrgInts(num, 1, max);
  if (got) { ctx.source = 'random.org'; rngOk(); return got.map(v => v - 1); }
  ctx.source = 'crypto';
  return Array.from({ length: num }, () => crypto.randomInt(0, max));
}
// Підписана ПЕРЕСТАНОВКА 1..N з random.org (replacement:false — кожне число
// рівно раз). Саме її видно на сторінці перевірки: це і є порядок розсадки
// по клітинках, читабельний людиною, а не тисячі службових чисел.
async function randomOrgSignedPerm(n, what, total, ctx) {
  if (!RANDOM_ORG_KEY) return null;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), RANDOM_ORG_TIMEOUT * 2);
  try {
    const res = await fetch('https://api.random.org/json-rpc/4/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ac.signal,
      body: JSON.stringify({
        jsonrpc: '2.0', method: 'generateSignedIntegers', id: Date.now(),
        params: {
          apiKey: RANDOM_ORG_KEY, n, min: 1, max: total || n, replacement: false,
          userData: { app: 'KICKplay', what: what || 'случайный порядок участников' },
        },
      }),
    });
    const j = await res.json();
    if (j.error) throw new Error(j.error.message || 'rpc error');
    const r = j.result;
    const data = r && r.random && r.random.data;
    if (!Array.isArray(data) || data.length !== n) throw new Error('bad payload');
    const rnd64 = Buffer.from(JSON.stringify(r.random), 'utf8').toString('base64');
    ctx.proof = {
      url: 'https://api.random.org/signatures/form?format=json&random=' +
           encodeURIComponent(rnd64) + '&signature=' + encodeURIComponent(r.signature),
      serial: r.random.serialNumber || null,
    };
    return data;
  } catch (e) {
    console.log('[ROLL] підписана перестановка не вийшла (' + (e && e.message) + ')'); rngFail('signed-perm', e);
    return null;
  } finally { clearTimeout(t); }
}
// Те саме без ключа: відкритий сервіс послідовностей random.org
async function randomOrgPerm(n) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), RANDOM_ORG_TIMEOUT);
  try {
    const res = await fetch('https://www.random.org/sequences/?min=1&max=' + n +
                            '&col=1&format=plain&rnd=new', { signal: ac.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const out = (await res.text()).trim().split(/\s+/).map(Number);
    if (out.length !== n || out.some(v => !Number.isInteger(v) || v < 1 || v > n)) throw new Error('bad payload');
    return out;
  } catch (e) {
    console.log('[ROLL] перестановка з random.org не вийшла (' + (e && e.message) + ') → crypto'); rngFail('open-perm', e);
    return null;
  } finally { clearTimeout(t); }
}
/* Вибір k учасників зі списку n: у random.org просимо рівно k чисел без
   повторів у діапазоні 1..n. На сторінці перевірки видно саме тих, кого
   набрали («5, 20, 128…» = учасники з такими номерами), а не перестановку
   всього списку — коротко і зрозуміло. */
async function truePick(total, k, what, ctx = {}) {
  ctx.proof = null;
  if (k >= total) return trueShuffle(Array.from({ length: total }, (_, i) => i), what, ctx).then(a => a.slice(0, k));
  const signed = await randomOrgSignedPerm(k, what, total, ctx);
  if (signed) { ctx.source = 'random.org'; rngOk(); return signed.map(v => v - 1); }
  const perm = await randomOrgPerm(total);
  if (perm) { ctx.source = 'random.org'; rngOk(); return perm.slice(0, k).map(v => v - 1); }
  ctx.source = 'crypto';
  const a = Array.from({ length: total }, (_, i) => i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k);
}

// Перемішування: перестановка з random.org, інакше Фішер-Йейтс на crypto
async function trueShuffle(arr, what, ctx = {}) {
  ctx.proof = null;
  const a = [...arr];
  if (a.length < 2) { ctx.source = 'crypto'; return a; }
  const perm = (await randomOrgSignedPerm(a.length, what, undefined, ctx)) || (await randomOrgPerm(a.length));
  if (perm) {
    ctx.source = 'random.org'; rngOk();
    // perm[k] = який учасник (1-базовано) стає на k-ту клітинку
    return perm.map(v => a[v - 1]);
  }
  ctx.source = 'crypto';
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Генерує сітку: кількість клітинок = кількості учасників, без обмежень
// Криптографічно стійке перемішування (Фішер-Йейтс) на сервері
function secureShuffleServer(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    // crypto.randomInt — рівномірний розподіл без зміщення
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// учасники однієї платформи: 'yt' — зареєстровані з YouTube, 'main' — решта (Kick / Twitch), інакше — усі
function sideOf(T, side) {
  return side === 'yt' ? T.players.filter(n => T.ytPlayers.has(n)) : side === 'main' ? T.players.filter(n => !T.ytPlayers.has(n)) : T.players;
}

async function buildRaffleGame(T, n, side) {
  // Cash Hunt: розкладку по клітинках робить random.org (атмосферний шум) —
  // саме вона визначає, кому яка клітинка дістанеться
  const ctx = { chatroom: T.chatroomId };
  const list = sideOf(T, side);
  const shuffled = await trueShuffle(list,
    'Cash Hunt: раскладка ' + list.length + ' участников по ячейкам табло' + (side === 'yt' ? ' (YouTube)' : side === 'main' ? ' (' + (T.platform === 'twitch' ? 'Twitch' : 'Kick') + ')' : ''), ctx);
  const gridSize = shuffled.length;
  const cells = shuffled.slice(0, gridSize);

  return {
    winnersNeeded: n,
    side: side === 'yt' || side === 'main' ? side : null,
    gridSize,
    cells,
    rollSource: ctx.source,   // 'random.org' або 'crypto' — показуємо глядачам
    rollProof: ctx.proof,     // посилання на офіційну сторінку перевірки
  };
}


server.listen(process.env.PORT || 3000, () => {
  console.log(`[WEB] Сервер запущен на порту ${process.env.PORT || 3000}`);
});

// ── Kick realtime (Centrifugo) ──────────────────────────────
function kickState(T, st) { T.kick.state = st; T.kick.stateAt = Date.now(); }
// Кодове слово на початку повідомлення, далі — що завгодно: «призы», «!призы плиз», «призы!!!».
// Слово має закінчитись: «призыв» — не «призы». Знак «!» спереду не важливий ні в чаті, ні в панелі.
function joinCmdMatch(text, cmd) {
  const bare = s => String(s).toLowerCase().trim().replace(/^!+\s*/, '');
  const t = bare(text), c = bare(cmd);
  if (!c) return String(text).trim().startsWith(String(cmd).trim());   // слово з самих «!»
  return t.startsWith(c) && !/^[\p{L}\p{N}\p{M}_]/u.test(t.slice(c.length));
}
// ── одне повідомлення чату (Kick або YouTube): панель, коди /play і Egg Guys, прогнози, відповідь переможця, реєстрація ──
function handleChat(T, { username, content, color, badges, avatar, platform = 'kick', owner = false, at = 0 }) {
  // Відправляємо повідомлення у кастомний чат на фронтенді
  // у режимі TWITCH чат Kick у панелі не показуємо, у режимі KICK — чат Twitch (YouTube — як і було, за своїм тумблером)
  const offPlat = platform !== 'youtube' && platform !== (T.platform || 'kick');
  const chatMsg = JSON.stringify({ username, content, color, badges });
  if (!offPlat) T.chatClients.forEach(c => c.write(`data: ${chatMsg}\n\n`));

  // Привʼязка гравця перестрілки: у повідомленні є 4-значний код зі
  // сторінки гравця → реле привʼязує його сокет до цього ніка
  try { playRelay.chatCode(T.id, username, content); } catch (e) { /* реле не валить чат */ }
  try { eggsRelay.chatCode(T.id, username, content, platform); } catch (e) { /* реле не валить чат */ }
  try { gpRelay.chatCode(T.id, username, content, platform); } catch (e) { /* реле не валить чат */ }
  try { br3Relay.chatCode(T.id, username, content, platform); } catch (e) { /* реле не валить чат */ }

  // Прогноз для віджета трекера: «!даст 15000» (чат-ботів не слухаємо)
  try { if (!CHAT_BOTS.has(username.toLowerCase())) T.guesses.note(username, content); } catch (e) { /* не валить чат */ }

  const lower = content.toLowerCase();

  // Шукаємо переможця case-insensitive
  const checkKey = Object.keys(T.checks).find(
    k => k.toLowerCase() === username.toLowerCase()
  );
  console.log(`[CHAT ${T.id}] ${username}: "${content}" | keys: ${JSON.stringify(Object.keys(T.checks))} | found key: ${checkKey} | active: ${T.checks[checkKey]?.active}`);

  if (checkKey && T.checks[checkKey].active) {
    T.checks[checkKey].active = false;
    T.checks[checkKey].message = content;
    T.checks[checkKey].messageAt = Date.now();
    console.log(`[РОЗІГРАШ✓] ${username} ответил: ${content}`);
    // Push до клієнта — не чекаємо наступного poll
    const pushMsg = JSON.stringify({ type: 'winner_reply', name: checkKey, message: content });
    T.chatClients.forEach(c => c.write(`data: ${pushMsg}\n\n`));
  }

  // слово збігається з точністю до знаку «!»: стрімер пише в панель «призи»,
  // а глядачі в чаті — «!призи» (і навпаки), і реєстрація мовчки не працювала
  // слово не задане — бере участь будь-яке повідомлення, і стрімера теж (рішення власника 26.12.2026); чат-боти — ніколи
  const unameL = username.toLowerCase();
  const isOwner = owner || unameL.replace(/_/g, '-') === String(T.channel || '').replace(/_/g, '-');   // нік stas_refund — канал kick.com/stas-refund
  // оголошення «призы — пишите в чат» від бота чи самого стрімера — не реєстрація (коли слово задане, стрімер заходить, лише написавши рівно його)
  const onlyCmd = lower.trim().replace(/^!+/, '') === T.joinCmd.replace(/^!+/, '');
  const cmdMatch = !CHAT_BOTS.has(unameL) && (!isOwner || !T.joinCmd || onlyCmd) && (!T.joinCmd || joinCmdMatch(lower, T.joinCmd));
  // реєстрація — лише з чату платформи, обраної в панелі (KICK / TWITCH); YouTube (мультистрім) — завжди, як і було
  const platOk = platform === 'youtube' || platform === (T.platform || 'kick');
  // «Только подписчики» не стосується YouTube: платної підписки Kick там бути не може, тож звідти беруть участь усі (поки YouTube увімкнено)
  const subOk = platform === 'youtube' || !(T.subsOnly && subsAllowed(T)) || isOwner || isSubscriber(badges);   // на себе стрімер не підписаний
  // «Угадайка»: вгадують усі в чаті, без набору. Стрімер знає відповідь, тож не грає; заблоковані й чат-боти теж ні
  if (T.guess && T.guess.isOpen() && platOk && subOk && !isOwner && !CHAT_BOTS.has(unameL) && !isBanned(T, username)) {
    try { T.guess.chat({ nick: username, plat: platform, text: content, at, avatar }); } catch (e) { console.error('[УГАДАЙКА]', e.message); }
  }
  if (platform === 'youtube' && avatar && T.ytPlayers.has(username)) avatarDone('youtube:' + unameL, avatar);   // після перезапуску сервера картинки YouTube забуто — беремо з наступного повідомлення
  if (T.accepting && cmdMatch && platOk && subOk) {
    if (!hasPlayer(T, username)) {
    T.players.push(username);
    if (platform === 'youtube') T.ytPlayers.add(username);
    T.plats.delete(username); T.plats.set(username, platform);   // delete — щоб нинішні учасники стояли в кінці (saveState прибирає з початку)
    // аватар: з YouTube приходить готовий (шукати ник на Kick не можна — там може бути інша людина), для Kick — як було
    if (avatar) avatarDone(platform + ':' + unameL, avatar); else avatarWant(platform, username);   // кожен нік шукаємо лише на його платформі: на іншій може бути інша людина
    saveSoon(T);
    // одразу в панель (без чекання її опитування раз на 2 с — учасники з'являлися «пачками»)
    const joinMsg = JSON.stringify({ type: 'join', name: username, count: T.players.length, plat: platform });
    T.chatClients.forEach(c => c.write(`data: ${joinMsg}\n\n`));
    if (T.players.length < 300 || T.players.length % 100 === 0) console.log(`[РОЗІГРАШ + ${T.id}] ${username} (${T.players.length})`);
    }
  }
}

// Мультистрім: чат YouTube (yt-chat.js). Канал — поле "youtube" у STREAMERS, ключ — YOUTUBE_API_KEY (кілька — через кому).
// Ніки з YouTube у панелі мають значок YouTube; «Только подписчики» на них не діє — беруть участь усі.
const YT_KEYS = (process.env.YOUTUBE_API_KEY || '').split(/[,;\s]+/).filter(Boolean);
const YT_BADGE = { type: 'youtube', text: 'YouTube', src: '/assets/img/yt-badge.svg' };
function startYouTube(T) {
  if (!T.youtube) return;
  if (!YT_KEYS.length) { console.log(`[YT ${T.id}] Вказано канал ${T.youtube}, але нема YOUTUBE_API_KEY — чат YouTube не читаю`); return; }
  T.yt = createYouTubeChat({
    handle: T.youtube, keys: YT_KEYS,
    // як часто опитувати: 2 — йде реєстрація або чекаємо відповідь переможця; 1 — відкрита панель; 0 — панель закрита
    // читаємо YouTube лише під час набору, поки відкрито гру для глядачів (вхід кодом із чату) або коли чекаємо відповідь переможця — інакше квота не витрачається
    busy: () => T.ytOn === false ? 0 : (T.accepting || (T.guess && T.guess.isOpen()) || eggsRelay.isOpen(T.id) || gpRelay.isOpen(T.id) || br3Relay.isOpen(T.id) || Object.values(T.checks).some(c => c && c.active)) ? 2 : 0,   // вимкнено тумблером — спить
    onMessage: m => {
      if (T.ytOn === false) return;   // вимкнено тумблером у «Связь»
      const badges = [YT_BADGE];
      if (m.owner) badges.push({ type: 'broadcaster', text: 'Владелец канала' });
      if (m.mod) badges.push({ type: 'moderator', text: 'Модератор' });
      if (m.member) badges.push({ type: 'subscriber', text: 'Спонсор YouTube' });
      const nl = m.name.toLowerCase();
      if (!T.ytNames.has(nl)) { T.ytNames.add(nl); if (T.ytNames.size > 5000) T.ytNames.delete(T.ytNames.values().next().value); }
      handleChat(T, { username: m.name, content: m.text, color: '#ff4e45', badges, avatar: m.avatar, platform: 'youtube', owner: m.owner, at: m.at });
    },
  });
  console.log(`[YT ${T.id}] Чат YouTube: ${T.youtube}`);
}

// «Угадайка»: одна гра на стрімера; підказки до слова пише ШІ, якщо на Render є GROQ_API_KEY, OPENROUTER_API_KEY чи ANTHROPIC_API_KEY (подробиці — guess-ai.js; модель Claude можна змінити: GUESS_MODEL).
// «Рисунок» поки сховано на прохання власника: повертає його GUESS_DRAW=1, малює лише Claude
const guessAI = createAI({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim(), free: { groq: (process.env.GROQ_API_KEY || '').trim(), openrouter: (process.env.OPENROUTER_API_KEY || '').trim() }, ...((process.env.GUESS_MODEL || '').trim() ? { model: process.env.GUESS_MODEL.trim() } : {}) });
const guessDraw = process.env.GUESS_DRAW === '1' && !!(guessAI && guessAI.draw);
function guessOf(T) {
  return T.guess || (T.guess = createGuess({
    emit: o => { const s = `data: ${JSON.stringify(o)}\n\n`; T.chatClients.forEach(c => c.write(s)); },
    ytOn: () => !!T.yt && T.ytOn !== false && !!T.yt.status().live,
    hints: guessAI && (w => guessAI.hints(T.id, w)), draw: guessDraw ? w => guessAI.draw(T.id, w) : null,
    onWin: w => { T.plats.delete(w.nick); T.plats.set(w.nick, w.plat); if (w.avatar) avatarDone(w.plat + ':' + w.nick.toLowerCase(), w.avatar); else avatarWant(w.plat, w.nick); console.log(`[УГАДАЙКА ${T.id}] переміг ${w.nick} (${w.plat})`); },
  }));
}

const sevenTv = createSevenTv({ log: (...a) => console.log(...a) });

// Чат Twitch (twitch-chat.js): канал кожен стрімер вписує у своїй панелі (режим TWITCH) — читаємо анонімно, без ключів
const TW_BADGE = { type: 'twitch', text: 'Twitch', src: '/assets/img/twitch-badge.svg' };
function startTwitch(T) {
  T.tw = createTwitchChat({
    channel: T.twitch,
    log: (...a) => console.log(`[TW ${T.id}]`, ...a),
    onMessage: m => {
      const badges = [TW_BADGE];
      if (m.owner) badges.push({ type: 'broadcaster', text: 'Владелец канала' });
      if (m.mod) badges.push({ type: 'moderator', text: 'Модератор' });
      if (m.vip) badges.push({ type: 'vip', text: 'VIP' });
      if (m.sub) badges.push({ type: 'subscriber', text: 'Подписчик Twitch' });
      const nl = m.name.toLowerCase();
      if (!T.twNames.has(nl)) { T.twNames.add(nl); if (T.twNames.size > 5000) T.twNames.delete(T.twNames.values().next().value); }
      handleChat(T, { username: m.name, content: m.text, color: m.color || '#a970ff', badges, platform: 'twitch', owner: m.owner, at: m.at });
    },
  });
}

// ── офіційний API Kick — основний шлях чату; сокет нижче — запасний ──
const kickApi = createKickApi({
  clientId: (process.env.KICK_CLIENT_ID || '').trim(), clientSecret: (process.env.KICK_CLIENT_SECRET || '').trim(),
  channels: TENANTS.map(t => t.channel),
  ...(process.env.KICK_API_URL ? { api: process.env.KICK_API_URL } : {}), ...(process.env.KICK_ID_URL ? { idUrl: process.env.KICK_ID_URL } : {}),   // для тестів
  onMessage: (channel, m) => { const T = TENANTS.find(t => t.channel === channel); if (T) kickMessage(T, 'api', m); },
});
function kickOk(T) { return T.kick.subscribed || kickApi.status(T.channel).state === 'ok'; }
// Одне повідомлення може прийти обома шляхами — обробляємо раз: за id, а якщо id різні — за ніком і текстом з ІНШОГО шляху
// (двічі написане людиною те саме йде одним шляхом і рахується двічі, як і має бути)
function kickMessage(T, src, m) {
  const now = Date.now(), key = m.username.toLowerCase() + '\n' + m.content;
  const seen = T.kickSeen = (T.kickSeen || []).filter(x => now - x.at < 30000);
  if (m.id && seen.some(x => x.id === m.id)) return;
  const twin = seen.find(x => x.src !== src && x.key === key && !x.paired);
  if (twin) { twin.paired = true; return; }
  seen.push({ id: m.id, src, key, at: now });
  T.kick.msgs++; T.kick.lastMsgAt = now;
  handleChat(T, { username: m.username, content: m.content, color: m.color, badges: m.badges, at: m.at });
}
// наступна спроба сокета: поки чат іде через API, не стукаємо до Kick щосекунди
function retryConnect(T, ms) {
  clearTimeout(T.kick.retryT);
  T.kick.retryT = setTimeout(() => connect(T), kickApi.status(T.channel).state === 'ok' ? Math.max(ms, 5 * 60000) : ms);
}

async function connect(T) {
  if (T.kick.connecting) return;
  if (!T.chatroomId) {
    // чат каналу ще не знайдено (Kick не відповів) — шукаємо знову, а не слухаємо чужий
    kickState(T, 'no-chatroom');
    await resolveChatroom(T).catch(() => {});
    if (!T.chatroomId) { retryConnect(T, 20000); return; }
  }          // уже підключаємось (сторож і reconnect не мають запускати другий паралельно)
  T.kick.connecting = true;
  kickState(T, 'connecting');
  if (T.kick.ws) { const old = T.kick.ws; T.kick.ws = null; try { old.terminate(); } catch {} }
  let token;
  try {
    token = await fetchRealtimeToken();
  } catch (e) {
    T.kick.lastError = 'токен: ' + e.message;
    console.error(`[WS ${T.id}] Не вдалось отримати токен Kick: ` + e.message + ' — повтор через 10с');
    T.kick.connecting = false;
    retryConnect(T, 10000);
    return;
  }
  // рукостискання теж обмежене: «завислий» сокет без open/close інакше тримав стрімера без чату
  const ws = new WebSocket(KICK_WS_URL, { headers: { Origin: 'https://kick.com' }, handshakeTimeout: 15000 });
  T.kick.ws = ws; T.kick.connecting = false;
  let aliveTimer = null, subTimer = null;
  // будь-який байт = звʼязок живий; тиша довше 90с означає напівмертвий сокет
  // (на хмарному хостингу так буває після простою): сокет «відкритий», а чату вже нема
  const bump = () => {
    if (aliveTimer) clearTimeout(aliveTimer);
    aliveTimer = setTimeout(() => {
      console.log('[WS] 90с тиші від Kick — перепідключаюсь');
      T.kick.lastError = 'тиша 90с, перепідключення';
      try { ws.terminate(); } catch { try { ws.close(); } catch {} }
    }, 90000);
  };

  ws.on('open', () => {
    if (T.kick.ws !== ws) return;
    kickState(T, 'open'); T.kick.lastError = '';
    console.log('[WS] Подключено к Kick realtime');
    ws.send(JSON.stringify({ connect: { token, name: 'js' }, id: 1 }));
    ws.send(JSON.stringify({ subscribe: { channel: `chatrooms.${T.chatroomId}.v2`, flag: 1 }, id: 2 }));
    bump();
    // підписка не підтвердилась за 15с — сокет є, а чату не буде: пробуємо заново
    subTimer = setTimeout(() => {
      if (T.kick.subscribed) return;
      console.log('[WS] Підписка на chatroom ' + T.chatroomId + ' не підтвердилась за 15с — перепідключаюсь');
      T.kick.lastError = 'підписка не підтвердилась';
      try { ws.terminate(); } catch { try { ws.close(); } catch {} }
    }, 15000);
  });

  ws.on('message', (raw) => {
    if (T.kick.ws !== ws) return;          // повідомлення від замінено сокета — інакше учасники реєструвались би двічі
    bump();
    // Centrifugo шле кілька кадрів в одному повідомленні, розділених \n
    for (const line of String(raw).split('\n')) {
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }

      // порожній кадр — пінг сервера, відповідаємо тим самим
      if (Object.keys(msg).length === 0) { ws.send('{}'); continue; }

      if (msg.id === 1) {
        if (msg.error) {
          T.kick.lastError = 'connect: ' + JSON.stringify(msg.error).slice(0, 120);
          dropRealtimeToken(token);   // Kick не прийняв цей токен — наступна спроба з новим
          console.error('[WS] Kick відмовив у підключенні: ' + T.kick.lastError);
          try { ws.terminate(); } catch {}
        }
        continue;
      }
      if (msg.id === 2) {
        if (msg.error) {
          T.kick.lastError = 'subscribe: ' + JSON.stringify(msg.error).slice(0, 120);
          console.error('[WS] Не вдалось підписатись на chatroom ' + T.chatroomId + ': ' + T.kick.lastError);
          try { ws.terminate(); } catch {}
          continue;
        }
        kickState(T, 'subscribed'); T.kick.subscribed = true;
        console.log(`[WS] Подписка на chatroom ${T.chatroomId} активна`);
        console.log('[BOT] Бот работает! Жду команды в чате...\n');
        continue;
      }

      const pub = msg.push && msg.push.pub && msg.push.pub.data;
      if (!pub || pub.event !== 'App\\Events\\ChatMessageEvent') continue;
      let data;
      try { data = JSON.parse(pub.data); } catch { continue; }

    const username = data?.sender?.username;
    const content  = data?.content?.trim();
    const color = data?.sender?.identity?.color || '#53fc18';
    const badges = data?.sender?.identity?.badges || [];
    
      if (!username || !content) continue;
    kickMessage(T, 'ws', { id: data.id, at: Date.parse(data.created_at) || 0, username, content, color, badges });
    }
  });

  ws.on('error', (err) => { if (T.kick.ws !== ws && T.kick.ws) return; T.kick.lastError = err.message; console.error('[WS] Ошибка:', err.message); });

  ws.on('close', (code, reason) => {
    if (aliveTimer) clearTimeout(aliveTimer);
    if (subTimer) clearTimeout(subTimer);
    if (T.kick.ws !== ws) return;          // старий сокет, який ми самі замінили, — не перепідключаємо вдруге
    T.kick.ws = null;
    kickState(T, 'closed'); T.kick.subscribed = false; T.kick.reconnects++;
    const why = code ? (' код ' + code + (reason ? ' ' + String(reason).slice(0, 120) : '')) : '';
    console.log('[WS] Соединение закрыто' + why + ', переподключение через 5с...');
    retryConnect(T, 5000);
  });
}

// ── Старт ───────────────────────────────────────────────────
// Нік каналу → id чату. Без цього id був зашитий у код, і бот міг слухати
// чужий чат: панель працює, чат порожній, реєстрація «не бачить» нікого
async function resolveChatroom(T) {
  if (!T.channel) return;
  try {
    const r = await fetchT('https://kick.com/api/v2/channels/' + encodeURIComponent(T.channel), {
      headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' },
    }, 8000);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (j && j.user_id) T.kickUserId = j.user_id;   // id користувача Kick — за ним шукаємо смайли 7TV каналу
    const id = j && j.chatroom && j.chatroom.id;
    if (!id) throw new Error('у відповіді немає chatroom.id');
    if (id !== T.chatroomId) console.log(`[KICK] chatroom каналу ${T.channel}: ${id} (було ${T.chatroomId})`);
    T.chatroomId = id;
  } catch (e) {
    // Kick часто ріже запити з хмарних IP — тоді лишаємось на KICK_CHATROOM/дефолті
    T.kick.lastError = 'не вдалось знайти chatroom для ' + T.channel + ': ' + e.message;
    console.error('[KICK] ' + T.kick.lastError + (T.chatroomId ? ' — слухаю chatroom ' + T.chatroomId : ' — повторю пошук'));
  }
}

console.log('╔══════════════════════════════════════════════════╗');
console.log('║   KICKPLAY — бот розіграшів для Kick              ║');
console.log('╚══════════════════════════════════════════════════╝');
console.log('  Стримеров:             ' + TENANTS.length + (process.env.STREAMERS ? ' (STREAMERS)' : ' (KICK_CHANNEL / WEB_PASSWORD)'));
for (const T of TENANTS) {
  console.log('  • ' + (T.channel || '— канал не задан') + ' — chatroom ' + T.chatroomId + ', бот пишет в чат: ' + (T.botToken ? 'да' : 'нет'));
}
console.log('  Realtime:              ' + KICK_WS_URL.replace('wss://', '').split('/')[0]);
console.log('  Антисон (keepalive):   ' + (KEEPALIVE_ON ? KEEPALIVE_URL + '/healthz кожні ' + KEEPALIVE_MIN + ' хв' : 'вимкнено — на безкоштовному Render бот засне за 15 хв без відкритої панелі'));
console.log('  Далі чекай рядок «Подписка на chatroom ... активна» і [CHAT] на кожне повідомлення.');
console.log('  Якщо [CHAT] нема, а в чаті пишуть — це не той chatroom: перевір канал у STREAMERS / KICK_CHANNEL.\n');

for (const T of TENANTS) {
  loadState(T);
  resolveChatroom(T).catch(() => {}).then(() => connect(T));
  startYouTube(T);
  startTwitch(T);
}
// сторож: якщо стрімер довше 90 с без підписки на чат і нічого не відбувається (стан не змінюється) —
// примусово перепідключаємо. Раніше один «завислий» запит лишав канал без чату до перезапуску сервера
setInterval(() => {
  for (const T of TENANTS) {
    if (T.kick.subscribed) continue;
    const idle = Date.now() - (T.kick.stateAt || T.kick.since || 0);
    if (idle < (kickApi.status(T.channel).state === 'ok' ? 11 * 60000 : 90000)) continue;
    console.log(`[WS ${T.id}] ${Math.round(idle / 1000)}с без чату (стан ${T.kick.state}) — сторож перепідключає`);
    T.kick.lastError = (T.kick.lastError ? T.kick.lastError + '; ' : '') + 'сторож: перепідключення';
    T.kick.connecting = false;
    if (T.kick.ws) { try { T.kick.ws.terminate(); } catch {} } else connect(T);
    kickState(T, T.kick.state);   // не смикати щохвилини, поки йде нова спроба
  }
}, 30000);

// сам себе будить: інакше після 15 хв сну в чаті можна писати слово скільки завгодно —
// бот його не побачить, бо процес зупинено
if (KEEPALIVE_ON) {
  setInterval(() => {
    fetch(KEEPALIVE_URL + '/healthz', { headers: { 'User-Agent': 'KICKplay-keepalive' } })
      .then(r => { if (!r.ok) console.log('[KEEPALIVE] ' + KEEPALIVE_URL + ' відповів ' + r.status); })
      .catch(e => console.log('[KEEPALIVE] не достукався: ' + e.message));
  }, KEEPALIVE_MIN * 60000);
}

// Раз на хвилину нагадуємо в логи, якщо чат мовчить при відкритій реєстрації:
// саме так виглядає «бот не реєструє» — підписка є, а повідомлень нема
setInterval(() => {
  for (const T of TENANTS) {
    if (!T.accepting) continue;
    const quiet = T.kick.lastMsgAt ? Math.round((Date.now() - T.kick.lastMsgAt) / 1000) : null;
    if (!kickOk(T)) console.log(`[ДІАГ ${T.id}] Немає підписки на чат Kick (стан: ` + T.kick.state + ', помилка: ' + (T.kick.lastError || 'нема') + ')');
    else if (quiet === null) console.log(`[ДІАГ ${T.id}] Підписка на chatroom ` + T.chatroomId + ' є, але жодного повідомлення ще не прийшло — перевір, чи це твій чат');
    else if (quiet > 300) console.log(`[ДІАГ ${T.id}] Останнє повідомлення чату ` + quiet + 'с тому (chatroom ' + T.chatroomId + ')');
  }
}, 60000);
