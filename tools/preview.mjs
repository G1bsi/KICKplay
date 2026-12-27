/* ══════════════════════════════════════════════════════════════
   Дизайн-харнес: віддає public/ на http://localhost:4321 БЕЗ пароля
   і БЕЗ підключення до Kick, з підставними учасниками й чатом.

       npm run preview

   Навіщо: щоб крутити мініігри й правити верстку, не піднімаючи бота,
   не логінячись і не чіпаючи живий розіграш. Правиш CSS → F5.
   У прод це не їде — Render запускає лише bot.js.
   ══════════════════════════════════════════════════════════════ */
import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createPlayRelay } from '../ws-play.js';
import { createEggsRelay } from '../ws-eggs.js';
import { createGpRelay } from '../ws-gp.js';
import { createBr3Relay } from '../ws-br3.js';
import { createGuess } from '../guess.js';
import { strokes } from '../guess-ai.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const NEXT = path.join(ROOT, '..', 'next'), OLD = !!process.env.OLD;   // next/ — нова версія старих файлів (на сайті — лише тестовий профіль, див. bot.js); OLD=1 — сайт очима решти стрімерів
const PORT = parseInt(process.env.PORT) || 4321;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',   // ESM (Rapier для марблс) — module-скрипт вимагає JS-MIME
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
  '.glb':  'model/gltf-binary',
};

// Реальні ніки з експорту стріму (tools/mock-participants.csv);
// якщо файла немає — вбудований запасний список.
const FALLBACK_PLAYERS = [
  'GlebusMaximus','katya_777','ЛютийДраник','xX_Sniper_Xx','мамкин_вояка','PixelPusher',
  'Оксана','n1ghtmare','КотЛеопольд','tvoy_batya','Даринка','ZeroCool','Мурчик','SaltyPeanut',
  'Владислав_К','shrekoslav','Ліна','BigChungus','fedya_gg','Тарас','Sanya_Kyiv','moonlight',
  'Гриць','protonchik','wasd_wasd','Юля','TrashPanda','deadinside','Богдан','qwerty123',
];
let MOCK_PLAYERS = FALLBACK_PLAYERS;
try {
  const csv = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mock-participants.csv');
  const names = fs.readFileSync(csv, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (names.length) MOCK_PLAYERS = names;
} catch { /* файла немає — лишаємось на запасному списку */ }

// Перевірка під навантаженням: /api/dev/players?n=1000 (або MOCK_N=1000 при запуску) доповнює список вигаданими ніками; n=0 — як було
const MOCK_BASE = MOCK_PLAYERS, MOCK_FAKE = new Set();
function setMockN(n) {
  n = Math.min(5000, Math.max(0, Math.floor(+n) || 0)); MOCK_FAKE.clear(); if (!n) { MOCK_PLAYERS = MOCK_BASE; return; }
  const A = ['dark', 'Мега', 'silent', 'турбо', 'Lucky', 'злой', 'pixel', 'Сонный', 'neon', 'Дикий', 'frost', 'mr', 'Капитан', 'crazy', 'тихий', 'Night', 'super', 'Бешеный', 'real', 'x', 'Старый', 'ultra', 'мамкин', 'Golden', 'just'];
  const Z = ['wolf', 'Пельмень', 'raven', 'кот', 'Sniper', 'бобёр', 'panda', 'Гусь', 'fox', 'Барсук', 'storm', 'лось', 'Gamer', 'хомяк', 'ninja', 'Дракон', 'toad', 'Картошка', 'king', 'енот', 'shark', 'Борщ', 'pilot', 'медведь', 'coffee', 'Слот', 'zombie', 'капибара'];
  const S = ['', '_', '', '_', '-'], E = ['', '', '77', '_ua', '228', '1337', 'TV', '_x', '2007', 'uwu'], out = MOCK_BASE.slice(0, n), seen = new Set(out.map(s => s.toLowerCase()));
  let h = 7; const rn = k => { h = (Math.imul(h, 1103515245) + 12345) >>> 0; return (h >>> 12) % k; };
  while (out.length < n) { let s = A[rn(A.length)] + S[rn(S.length)] + Z[rn(Z.length)] + E[rn(E.length)]; if (out.length % 97 === 0) s += '_with_a_long_nick'; s = s.slice(0, 25); if (seen.has(s.toLowerCase())) s = s.slice(0, 20) + out.length; if (seen.has(s.toLowerCase())) continue; seen.add(s.toLowerCase()); MOCK_FAKE.add(s); out.push(s); }
  MOCK_PLAYERS = out;
}
if (process.env.MOCK_N) setMockN(process.env.MOCK_N);

// кожен третій підставний учасник — «з YouTube», щоб перевіряти окремі списки й розіграші
const mockYt = () => MOCK_PLAYERS.filter((_, i) => i % 3 === 2);
let lastSide = null;
let lastWinnersN = 1;   // скільки переможців було на минулому старті (для рерола без body)
const mockChecks = {};  // таймери підтвердження переможців — як raffleChecks у bot.js

/* кольори — як шле реальний Kick (sender.identity.color): у кожного свій */
// «Угадайка» на локалці: справжнє ядро (guess.js), вигадані глядачі сиплють варіантами, підказки — заготовка замість ШІ
const MOCK_SSE = new Set(); let MOCK_ANS = '';
const line = (d, color, width, fill = 'none') => ({ d, color, width, fill });
// зразок малюнка (кіт), щоб дивитись «Рисунок» без ключа ШІ
const MOCK_PIC = strokes([
  line('M6 74 C30 70 90 70 114 74 L114 84 L6 84 Z', 'lightgreen', 0.6, 'lightgreen'), line('M6 74 C30 70 90 70 114 74', 'green', 1.6),
  line('M84 68 C104 68 108 50 98 42 C95 39 91 42 94 46 C99 53 94 60 82 58', 'black', 1.6, 'orange'), line('M42 76 C38 52 48 42 62 42 C78 42 88 54 86 76 Z', 'black', 1.8, 'orange'),
  line('M54 76 C52 62 56 54 63 54 C70 54 74 62 72 76 Z', 'beige', 0.6, 'beige'), line('M50 76 C48 72 58 72 58 76 Z', 'black', 1.4, 'white'), line('M68 76 C68 72 78 72 77 76 Z', 'black', 1.4, 'white'),
  line('M84 54 L77 56 M86 61 L78 62 M86 68 L79 68', 'brown', 1.8), line('M40 30 C40 14 82 14 82 30 C82 46 72 50 61 50 C50 50 40 46 40 30 Z', 'black', 1.8, 'orange'),
  line('M61 19 L61 25 M55 20 L56 25 M67 20 L66 25', 'brown', 1.8), line('M52 40 C52 35 70 35 70 40 C70 47 52 47 52 40 Z', 'beige', 0.6, 'beige'), line('M59 38 L63 38 L61 40.5 Z', 'black', 0.8, 'pink'),
  line('M61 41 C61 44 56 45 55 42 M61 41 C61 44 66 45 67 42', 'black', 1.2), line('M52 28 C49 28 49 35 52 35 C55 35 55 28 52 28 Z', 'black', 1, 'black'), line('M70 28 C67 28 67 35 70 35 C73 35 73 28 70 28 Z', 'black', 1, 'black'),
  line('M48 39 L34 36 M48 42 L34 43 M74 39 L88 36 M74 42 L88 43', 'black', 0.9), line('M42 24 L41 8 L54 17 Z', 'black', 1.8, 'orange'), line('M80 24 L81 8 L68 17 Z', 'black', 1.8, 'orange'), line('M44 19 L44 13 L49 16.5 Z M78 19 L78 13 L73 16.5 Z', 'pink', 0.6, 'pink'),
]);
const GUESS = createGuess({ draw: () => new Promise(ok => setTimeout(ok, 3000, MOCK_PIC)), emit: o => MOCK_SSE.forEach(r => r.write('data: ' + JSON.stringify(o) + '\n\n')), hints: () => new Promise(ok => setTimeout(ok, 1500, ['Первая подсказка, совсем туманная (пример)', 'Вторая, уже ближе (пример)', 'Третья, почти понятно (пример)', 'Четвёртая (пример)', 'Пятая, самая простая (пример)'])) });
setInterval(() => {
  const g = GUESS.view(); if (!g || g.phase !== 'play') return; const R = Math.random, nick = 'viewer_' + (R() * 400 | 0);
  const text = R() < 0.006 ? MOCK_ANS : g.kind === 'num' ? String(g.a + Math.floor(R() * (g.b - g.a + 1))) : g.mask.map(c => c || 'абвгдежзиклмнопрстуя'[R() * 20 | 0]).join('');
  GUESS.chat({ nick, plat: ['kick', 'kick', 'youtube'][R() * 3 | 0], text, at: Date.now() });
}, 160);
const MOCK_CHAT = [
  ['katya_777',    '!призы меня меня меня', '#e9709b'],
  ['ЗлойПельмень', 'го уже крути',          '#f86754'],
  ['ZeroCool',     '!призы',                '#1e9df2'],
  ['Оксана',       'удачи всем 💛',         '#ff9d00'],
  ['BigChungus',   'LETS GOOO',             '#75fd46'],
  ['Мурчик',       '!призы',                '#ffd93d'],
  ['tvoy_batya',   'я выиграю 100%',         '#e05ecb'],
  ['Лина',         'o_O',                   '#31ec9f'],
  ['deadinside',   '!призы',                '#a970ff'],
  ['Гриша',        'ну что там',             '#53fc18'],
];

let MOCK_WHEEL = null, MOCK_WHEEL_TS = 0;   // «Колесо стріма» — налаштування в памʼяті превʼю
let MOCK_PLAT = 'kick', MOCK_TW = '', MOCK_YT_ON = true;
let MOCK_SUBS = false;   // повзунок «Только подписчики»
let MOCK_BL = [], MOCK_BL_REV = 0;   // блеклист у памʼяті превʼю (як raffleBlacklist у bot.js)
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);

  if (url === '/api/live') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ run: !!liveGame(), eggs: liveGame() === 'eggs', gp: liveGame() === 'gp', br3: liveGame() === 'br3', stats: eggsRelay.stats('main'), gpStats: gpRelay.stats('main') })); }

  if (url === '/api/dev/players') { setMockN(new URL(req.url, 'http://x').searchParams.get('n')); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ count: MOCK_PLAYERS.length })); }

  // Живий чат (SSE) — щоб бачити, як виглядає панель чату під навантаженням
  if (url === '/api/guess/state') return res.end(JSON.stringify({ g: GUESS.view(true), ai: true, draw: process.env.GUESS_DRAW === '1' }));
  if (/^\/api\/guess\/(start|hint|stop|close)$/.test(url) && req.method === 'POST') {
    let body = ''; req.on('data', d => body += d);
    req.on('end', () => { const j = JSON.parse(body || '{}'), w = url.slice(11), r = w === 'start' ? GUESS.start(j) : w === 'hint' ? { ok: GUESS.hint(j.what) } : (GUESS[w](), { ok: true }); if (r.ok && w === 'start') MOCK_ANS = String(j.answer); res.statusCode = r.err ? 400 : 200; res.end(JSON.stringify(r)); });
    return;
  }
  if (url === '/api/chat/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
    MOCK_SSE.add(res); req.on('close', () => MOCK_SSE.delete(res));
    const timer = setInterval(() => {
      const [username, content, color] = MOCK_CHAT[Math.floor(Math.random() * MOCK_CHAT.length)];
      res.write('data: ' + JSON.stringify({ username, content, color, badges: [] }) + '\n\n');
    }, 1500);
    req.on('close', () => clearInterval(timer));
    return;
  }

  // аватарка Kick (як у bot.js, без черги — для перевірки верстки): 302 на картинку або 404
  if (url.startsWith('/api/avatar/')) {
    const name = decodeURIComponent(url.slice('/api/avatar/'.length).split('?')[0]);
    if (MOCK_FAKE.has(name)) { res.writeHead(404, { 'Cache-Control': 'no-store' }); return res.end(); }   // вигаданих ніків на Kick не шукати
    fetch('https://kick.com/api/v1/users/' + encodeURIComponent(name), { headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' } })
      .then(r => r.ok ? r.json() : null).catch(() => null)
      .then(j => {
        const u = j && (j.profilepic || j.profile_pic);
        if (typeof u === 'string' && u.startsWith('https://') && /[?&]img=1\b/.test(req.url)) return fetch(u, { signal: AbortSignal.timeout(6000) }).then(async r => { const type = String(r.headers.get('content-type') || '').split(';')[0]; if (!r.ok || !/^image\/(webp|png|jpeg|gif|avif)$/.test(type)) throw 0; const body = Buffer.from(await r.arrayBuffer()); res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' }); res.end(body); }).catch(() => { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end(); });
        if (typeof u === 'string' && u.startsWith('https://')) res.writeHead(302, { Location: u, 'Cache-Control': 'private, max-age=86400' });
        else res.writeHead(404, { 'Cache-Control': 'no-store' });
        res.end();
      });
    return;
  }

  // інфо про переможця (як у bot.js): канал для перевірки — PREVIEW_CHANNEL або xqc
  if (url.startsWith('/api/userinfo/')) {
    const name = decodeURIComponent(url.slice('/api/userinfo/'.length).split('?')[0]);
    const ch = (process.env.PREVIEW_CHANNEL || 'xqc').toLowerCase();
    fetch('https://kick.com/api/v2/channels/' + encodeURIComponent(ch) + '/users/' + encodeURIComponent(name), { headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' } })
      .then(r => r.ok ? r.json() : null).catch(() => null)
      .then(j => {
        const v = j && j.username ? { ok: true, username: j.username, createdAt: j.created_at || null, followingSince: j.following_since || null,
          subMonths: Number(j.subscribed_for) || 0, moderator: !!j.is_moderator, owner: !!j.is_channel_owner, banned: !!j.banned } : { ok: false };
        res.writeHead(v.ok ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(v));
      });
    return;
  }

  // Лише для локальної перевірки графіки: сторінка шле кадр канваса (dataURL),
  // файл лягає в системну тимчасову теку — kp-snap-<name>.jpg
  if (url === '/api/dev/snap' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try {
        const { name, data } = JSON.parse(body);
        const file = path.join(os.tmpdir(), 'kp-snap-' + String(name || 'x').replace(/[^\w-]/g, '') + '.jpg');
        fs.writeFileSync(file, Buffer.from(String(data).split(',')[1], 'base64'));
        res.end(JSON.stringify({ file }));
      } catch (e) { res.end(JSON.stringify({ error: String(e) })); }
    });
    return;
  }

  if (url.startsWith('/api/')) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });

    // Імітація повідомлення в чаті Kick: привʼязує код зі сторінки гравця
    // до ніка — щоб тестувати мультиплеєр без живого чату
    if (url === '/api/mock/bind' && req.method === 'POST') {
      let body = '';
      req.on('data', d => body += d);
      req.on('end', () => {
        try {
          const { code, nick, plat, text } = JSON.parse(body);
          if (text && br3Relay.isOpen('main') && /^Тест\d{4}$/.test(nick || '')) return res.end(JSON.stringify({ ok: br3Test(String(nick), String(text)) }));   // кнопка «Тест: войти без чата» в Батл Роялі
          if (text) { for (const g of [eggsRelay, gpRelay, br3Relay]) g.chatCode('main', String(nick || '').trim(), String(text), plat); return res.end('{"ok":true}'); }   // довільне повідомлення (голос «1»–«3»)
          const ok = playRelay.chatCode('main', String(nick || '').trim(), String(code || '')) || eggsRelay.chatCode('main', String(nick || '').trim(), '!' + String(code || ''), plat) || gpRelay.chatCode('main', String(nick || '').trim(), '!' + String(code || ''), plat) || br3Relay.chatCode('main', String(nick || '').trim(), '!' + String(code || ''), plat);
          res.end(JSON.stringify({ ok }));
        } catch { res.end('{"ok":false}'); }
      });
      return;
    }
    if (url === '/api/wheel' && req.method === 'GET') return res.end(JSON.stringify({ enabled: true, config: MOCK_WHEEL, ts: MOCK_WHEEL_TS }));
    if (url === '/api/wheel' && req.method === 'POST') {
      let body = '';
      req.on('data', d => body += d);
      req.on('end', () => { try { const j = JSON.parse(body); MOCK_WHEEL = j.config || null; MOCK_WHEEL_TS = +j.ts || Date.now(); res.end('{"ok":true}'); } catch { res.end('{"ok":false}'); } });
      return;
    }
    if (url === '/api/blacklist' && req.method === 'POST') {
      let body = '';
      req.on('data', d => body += d);
      req.on('end', () => {
        try {
          const { list, rev } = JSON.parse(body);
          const r = Math.min(+rev || 0, Date.now() + 60000);   // як у bot.js: старіша копія не перезаписує новішу
          if (MOCK_BL_REV && r < MOCK_BL_REV) return res.end(JSON.stringify({ ok: false, stale: true, list: MOCK_BL, rev: MOCK_BL_REV }));
          MOCK_BL = [...new Set((list || []).map(n => String(n).trim().replace(/^@+/, '').toLowerCase()).filter(Boolean))];
          MOCK_BL_REV = r || Date.now();
          res.end(JSON.stringify({ ok: true, list: MOCK_BL, rev: MOCK_BL_REV }));
        } catch { res.end('{"ok":false}'); }
      });
      return;
    }
    if (url === '/api/contact') return res.end(JSON.stringify({ url: 'https://t.me/g1bsi', label: 'Telegram' }));   // як у bot.js
    if (url === '/api/raffle/youtube' && req.method === 'POST') {   // тумблер YouTube у «Связь» (як у bot.js)
      let body = ''; req.on('data', d => body += d);
      req.on('end', () => { try { MOCK_YT_ON = JSON.parse(body).on !== false; } catch { /* ок */ } res.end(JSON.stringify({ ok: true, on: MOCK_YT_ON })); });
      return;
    }
    if (url === '/api/raffle/platform' && req.method === 'POST') {   // режим KICK / TWITCH і канал (як у bot.js, без справжнього чату)
      let body = ''; req.on('data', d => body += d);
      req.on('end', () => { try { const j = JSON.parse(body); if (j.platform === 'kick' || j.platform === 'twitch') MOCK_PLAT = j.platform; if (typeof j.twitch === 'string') MOCK_TW = j.twitch.trim().replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '').replace(/^[@#]/, '').toLowerCase().replace(/[^a-z0-9_]/g, ''); } catch { /* ок */ } res.end(JSON.stringify({ ok: true, platform: MOCK_PLAT, twitch: MOCK_TW })); });
      return;
    }
    if (url === '/api/raffle/subsonly' && req.method === 'POST') {
      let body = ''; req.on('data', d => body += d);
      req.on('end', () => { try { MOCK_SUBS = JSON.parse(body).on === true; } catch { /* ок */ } res.end(JSON.stringify({ ok: true, on: MOCK_SUBS })); });
      return;
    }
    if (url === '/api/raffle/state') {
      const parts = MOCK_PLAYERS;   // тіньовий бан: заблоковані лишаються в списку (як у bot.js)
      return res.end(JSON.stringify({
        multistream: true, youtube: MOCK_YT_ON ? { handle: '@test', state: 'sleep', live: true, msgs: 0, lastMsgAgo: null, error: null } : { handle: '@test', off: true, state: 'off', live: false, msgs: 0 }, platform: MOCK_PLAT, twitch: { channel: MOCK_TW, state: MOCK_TW ? 'live' : 'off', msgs: 0, lastMsgAgo: null }, joinCmd: '!призы', accepting: true, subsOnly: MOCK_SUBS, subsAllowed: true,   // локально повзунок видно завжди (у проді — лише zloyn)
        newModes: !OLD, stakeAllowed: true,      // телефон відкриває локалку за адресою 192.168…, плитки нових режимів мають бути й там
        participants: parts, count: parts.length, ytPlayers: mockYt(),
        game: null, winners: [], chatgameWinners: [], blacklist: MOCK_BL, blacklistRev: MOCK_BL_REV,
      }));
    }
    if (url === '/api/raffle/check/state') return res.end(JSON.stringify({ checks: {} }));

    // Перестановка 1..N — як у bot.js (підписана з ключем, інакше відкритий
    // сервіс послідовностей, у крайньому разі локальний крипто-шафл)
    if (url.startsWith('/api/random/perm')) {
      const qp = new URL(req.url, 'http://x').searchParams;
      const n = Math.min(Math.max(parseInt(qp.get('n')) || 2, 2), 10000);
      const k = Math.min(Math.max(parseInt(qp.get('k')) || n, 1), n);
      const local = () => {
        const a = Array.from({ length: n }, (_, i) => i);
        for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
        return { order: a, source: 'crypto', proof: null };
      };
      const key = process.env.RANDOM_ORG_KEY || '';
      if (key) {
        fetch('https://api.random.org/json-rpc/4/invoke', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', method: 'generateSignedIntegers', id: 1,
            params: { apiKey: key, n: k, min: 1, max: n, replacement: false,
                      userData: { app: 'KICKplay preview',
                                  what: String(new URL(req.url, 'http://x').searchParams.get('what') || 'случайный порядок участников').slice(0, 200) } } }),
        })
          .then(r => r.json())
          .then(j => {
            if (j.error) throw new Error(j.error.message);
            const r = j.result;
            const rnd64 = Buffer.from(JSON.stringify(r.random), 'utf8').toString('base64');
            res.end(JSON.stringify({
              order: r.random.data.map(v => v - 1),   // k номерів учасників (0-базовано)
              source: 'random.org',
              proof: {
                url: 'https://api.random.org/signatures/form?format=json&random=' +
                     encodeURIComponent(rnd64) + '&signature=' + encodeURIComponent(r.signature),
                serial: r.random.serialNumber || null,
              },
            }));
          })
          .catch(e => { console.log('[preview] perm:', e.message); res.end(JSON.stringify(local())); });
        return;
      }
      fetch('https://www.random.org/sequences/?min=1&max=' + n + '&col=1&format=plain&rnd=new')
        .then(r => r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status)))
        .then(txt => {
          const seq = txt.trim().split(/\s+/).map(Number);
          if (seq.length !== n) throw new Error('bad');
          res.end(JSON.stringify({ order: seq.map(v => v - 1), source: 'random.org', proof: null }));
        })
        .catch(() => res.end(JSON.stringify(local())));
      return;
    }

    // Числа для роллів — як у bot.js: пробуємо random.org, інакше crypto
    if (url.startsWith('/api/random/ints')) {
      const q = new URL(req.url, 'http://x').searchParams;
      const num = Math.min(Math.max(parseInt(q.get('n')) || 1, 1), 200);
      const max = Math.min(Math.max(parseInt(q.get('max')) || 2, 1), 1000000);
      const fallback = () => ({
        ints: Array.from({ length: num }, () => crypto.randomInt(0, max)),
        source: 'crypto',
      });
      const key = process.env.RANDOM_ORG_KEY || '';
      // з ключем — підписаний ролл із посиланням на офіційну перевірку (як у bot.js)
      if (key) {
        fetch('https://api.random.org/json-rpc/4/invoke', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', method: 'generateSignedIntegers', id: 1,
            params: { apiKey: key, n: num, min: 1, max: max, replacement: true, userData: { app: 'KICKplay preview' } } }),
        })
          .then(r => r.json())
          .then(j => {
            if (j.error) throw new Error(j.error.message);
            const r = j.result;
            const rnd64 = Buffer.from(JSON.stringify(r.random), 'utf8').toString('base64');
            res.end(JSON.stringify({
              ints: r.random.data.map(v => v - 1),   // 1..max на сайті → 0..max-1 у коді
              source: 'random.org',
              proof: {
                url: 'https://api.random.org/signatures/form?format=json&random=' +
                     encodeURIComponent(rnd64) + '&signature=' + encodeURIComponent(r.signature),
                serial: r.random.serialNumber || null,
              },
            }));
          })
          .catch(e => { console.log('[preview] signed API:', e.message); res.end(JSON.stringify(fallback())); });
        return;
      }
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 2500);
      fetch('https://www.random.org/integers/?num=' + num + '&min=1&max=' + max +
            '&col=1&base=10&format=plain&rnd=new', { signal: ac.signal })
        .then(r => r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status)))
        .then(txt => {
          const ints = txt.trim().split(/\s+/).map(Number);
          if (ints.length !== num || ints.some(v => !Number.isInteger(v))) throw new Error('bad');
          res.end(JSON.stringify({ ints: ints.map(v => v - 1), source: 'random.org' }));
        })
        .catch(() => res.end(JSON.stringify(fallback())))
        .finally(() => clearTimeout(t));
      return;
    }

    // Чек-таймер переможця — поведінка bot.js, з навмисною затримкою 300мс,
    // щоб ловити гонку «poll обігнав check/start» (баг зеленої версії)
    if (url === '/api/raffle/check/start') {
      let body = '';
      req.on('data', d => body += d);
      req.on('end', () => {
        setTimeout(() => {
          try {
            const { winner, seconds } = JSON.parse(body);
            mockChecks[winner] = { seconds: Math.max(5, parseInt(seconds) || 60), startedAt: Date.now(), active: true, message: null };
          } catch { /* ігноруємо битий body */ }
          res.end('{"ok":true}');
        }, 300);
      });
      return;
    }
    if (url === '/api/raffle/check/state') {
      return res.end(JSON.stringify({ checks: mockChecks }));
    }

    // Кнопка СТАРТ у режимі Cash Hunt — віддаємо гру, як робить bot.js;
    // кількість переможців приходить у body ({winners: n}); рерол іде БЕЗ body —
    // як і bot.js, повторюємо число з попереднього старту (раніше мок тут
    // підставляв 2 і рерол вимагав вибрати дві клітинки)
    if (url === '/api/raffle/start' || url === '/api/raffle/reroll' || url === '/api/raffle/fastreroll') {
      let body = '';
      req.on('data', d => body += d);
      req.on('end', () => {
        let n = lastWinnersN;
        try { n = Math.max(1, parseInt(JSON.parse(body).winners) || n); lastSide = JSON.parse(body).side || null; } catch { /* без body — як минулого разу */ }
        lastWinnersN = n;
        const yt = new Set(mockYt());
        const shuffled = MOCK_PLAYERS.filter(p => !lastSide || yt.has(p) === (lastSide === 'yt')).sort(() => Math.random() - 0.5);
        if (url === '/api/raffle/fastreroll') {
          res.end(JSON.stringify({ ok: true, winners: shuffled.slice(0, n) }));
        } else {
          res.end(JSON.stringify({
            ok: true,
            game: { winnersNeeded: n, side: lastSide, gridSize: shuffled.length, cells: shuffled },
          }));
        }
      });
      return;
    }
    return res.end('{"ok":true}');
  }

  // /play — сторінка гравця (у проді bot.js теж віддає її без сесії)
  const rel  = url === '/' ? 'index.html'
             : url === '/play' ? ({ br3: 'br3/play.html', gp: 'gp/pilot.html', eggs: eggsRelay.ver('main') === 2 ? 'eggs2/play.html' : 'eggs/index.html' }[liveGame()] || 'play.html')
             : url === '/phone' ? 'phone.html'
             : url === '/eggs' ? 'eggs/index.html'
             : url === '/gp' ? 'gp/pilot.html'
             : url === '/br3' ? 'br3/play.html'
             : url === '/br3/show' ? 'br3/index.html'
             : url.replace(/^\/assets\//, '/');
  let file = path.resolve(ROOT, '.' + (rel.startsWith('/') ? rel : '/' + rel));
  if (!OLD && file.startsWith(ROOT + path.sep)) { const n = path.join(NEXT, path.relative(ROOT, file)); if (fs.existsSync(n)) file = n; }
  if (!file.startsWith(ROOT) && !file.startsWith(NEXT + path.sep)) { res.writeHead(403); return res.end('403'); }

  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
});

// Те саме реле /ws/play, що в bot.js; у моці хост приймається БЕЗ куки
const playRelay = createPlayRelay({ server, hostRoom: () => 'main', playerRoom: () => 'main' });
const eggsRelay = createEggsRelay({ server, hostRoom: () => 'main', playerRoom: () => 'main' });
const gpRelay = createGpRelay({ server, hostRoom: () => 'main', playerRoom: () => 'main' });
const br3Relay = createBr3Relay({ server, hostRoom: () => 'main', playerRoom: () => 'main', dev: true });
/* людина без чату: на карті спершу обирає клітинку, у фіналі й у бою бере бійця, за якого ще ніхто не зайшов (новий нік у складений список уже не потрапить) */
function br3Test(nick, text) { const r = br3Relay.rooms.get('main'); let plat = 'kick'; if (r.phase === 'map') br3Relay.chatCode('main', nick, 'ABCDEFGHIJ'[Math.random() * 10 | 0] + (1 + Math.random() * 10 | 0), plat); else { const free = k => k !== 'host:' && !r.players.has(k), L = r.g ? [...r.g.ids].filter(([k, i]) => free(k) && r.g.M.S[i].alive).map(([k, i]) => ({ nick: r.g.M.S[i].nick, plat: r.g.M.S[i].plat })) : r.fin ? [...r.fin.by.values()].filter(v => free(v.key) && v.kind !== 2) : [], v = L[Math.random() * L.length | 0]; if (v) { nick = v.nick; plat = v.plat || plat; } } return br3Relay.chatCode('main', nick, text, plat); }
const liveGame = () => { const e = eggsRelay.isOpen('main'), g = gpRelay.isOpen('main'); if (br3Relay.isOpen('main') && (br3Relay.hasHost('main') || !(e || g))) return 'br3'; return g && (!e || gpRelay.hasHost('main')) ? 'gp' : e ? 'eggs' : ''; };   // як у bot.js
server.on('upgrade', (req, socket) => { socket.on('error', () => {}); if (!['/ws/play', '/ws/eggs', '/ws/gp', '/ws/br3'].includes((req.url || '').split('?')[0])) socket.destroy(); });   // як у bot.js

server.listen(PORT, () => {
  console.log('');
  console.log('  Дизайн-харнес:  http://localhost:' + PORT);
  console.log('  ' + MOCK_PLAYERS.length + ' підставних учасників, чат сиплеться сам, пароля немає.');
  console.log('  WS-реле /ws/play активне; бінд: POST /api/mock/bind {code,nick}.');
  console.log('');
});
