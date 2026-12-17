/* ══════════════════════════════════════════════════════════════
   ws-run.js — реле /ws/run: режим «Забег» (смуга перешкод на вибування), хост (панель стрімера) ↔ усі глядачі.
   Спільний модуль для bot.js (прод) і tools/preview.mjs (мок).

   Чим відрізняється від /ws/play (фінал Батл Рояля): рух кожного пінгвіна рахує ЙОГО сторінка, перешкоди
   однакові в усіх за спільним годинником (час сервера), тож сервер лише збирає позиції й розсилає їх пачками.
   Хто пройшов / хто вибув — вирішує панель стрімера (вона ж перевіряє, чи фініш узагалі можливий).

   Вхід: сторінка /run?c=<канал> показує код, глядач пише в чат «!1234» — так ми знаємо нік. «!» обов'язковий:
   у чаті часто пишуть числа, і без нього чужа сторінка могла б привʼязатись до випадкового ніка.
   Token (нік → сторінка) живе, поки живе процес: на наступну гру код удруге не потрібен.

   Позиції — двійкові: гравець → сервер 8 байтів [x, y, z (int16, см), yaw (u8), стан (u8)];
   сервер → усі: [1 (u8), n (u16)] + n × [id (u16), x, y, z, yaw, стан]. Хост шле позиції ботів тим самим записом (10 байтів) з id.
   ══════════════════════════════════════════════════════════════ */
import { WebSocketServer } from 'ws';
import crypto from 'crypto';

const CODE_TTL_MS = 20 * 60 * 1000;
const TICK_MS = 100;          // пачка позицій — 10 разів/с
const REC = 10;               // байтів на пінгвіна в пачці
const NEAR_ALL = 50;          // до стількох пінгвінів — усім усе; більше — кожному лише найближчі
const NEAR_N = 40, FAR_N = 10;   // найближчі щотакту + решта по черзі
const HOST_GRACE_MS = 15000;  // панель стрімера перезавантажили — гра чекає стільки, перш ніж скинутись
const BOT_ID = 10000;         // id ботів — від цього числа
const MAX_PLAYERS = 600;

export function createRunRelay({ server, hostRoom, playerRoom, isBanned }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
  const rooms = new Map();
  function room(id) {
    id = String(id || 'main').toLowerCase();
    let r = rooms.get(id);
    if (!r) rooms.set(id, r = { id, open: false, only: null, plats: new Map(), hosts: new Set(), players: new Map(), tokens: new Map(), codes: new Map(), nextId: 1, round: null, st: null, bots: null, botPos: null, botDirty: false, hostGoneAt: 0, tick: 0 });
    return r;
  }
  server.on('upgrade', (req, socket, head) => {
    if ((req.url || '').split('?')[0] !== '/ws/run') return;
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });

  const raw = (ws, data) => { if (ws && ws.readyState === 1) { try { ws.send(data); } catch { /* сокет помер */ } } };
  const send = (ws, o) => raw(ws, JSON.stringify(o));
  const key = n => String(n || '').trim().toLowerCase();
  const online = p => !!(p.ws && p.ws.readyState === 1);
  function toHosts(r, o) { const s = JSON.stringify(o); for (const h of r.hosts) raw(h, s); }
  function toPlayers(r, o) { const s = JSON.stringify(o); for (const p of r.players.values()) raw(p.ws, s); }
  function toAll(r, o) { toHosts(r, o); toPlayers(r, o); }
  const list = r => [...r.players.values()].filter(online).map(p => [p.id, p.nick]);

  function giveCode(r, ws) {
    if (ws._code) return;
    if (r.players.size + r.codes.size >= MAX_PLAYERS) { send(ws, { t: 'full' }); return; }
    let c = null;
    for (let i = 0; i < 300 && !c; i++) { const x = String(crypto.randomInt(1000, 10000)); if (!r.codes.has(x)) c = x; }
    if (!c) { send(ws, { t: 'full' }); return; }
    r.codes.set(c, { ws, at: Date.now() }); ws._code = c;
    send(ws, { t: 'code', code: c });
  }
  function bind(r, ws, nick, token) {
    const k = key(nick); let p = r.players.get(k);
    if (p && p.ws && p.ws !== ws) { const old = p.ws; p.ws = null; old._p = null; try { old.close(4001, 'rebound'); } catch { /* ок */ } }
    if (!p) r.players.set(k, p = { id: r.nextId++, nick: String(nick), pos: null, dirty: false, ws: null });
    p.ws = ws; ws._p = p;
    if (ws._code) { r.codes.delete(ws._code); ws._code = null; }
    send(ws, { t: 'bound', id: p.id, nick: p.nick, token, list: list(r), bots: r.bots ? r.bots.list : [], round: r.round, st: r.st, win: r.win, host: r.hosts.size > 0 });
    const msg = JSON.stringify({ t: 'add', id: p.id, nick: p.nick });
    for (const q of r.players.values()) if (q !== p) raw(q.ws, msg);
    for (const h of r.hosts) raw(h, msg);
  }
  // «Ролл» лише однієї платформи: r.only = 'yt' (YouTube) або 'main' (решта); платформу ніка знаємо з чату
  const allowed = (r, nick) => !r.only || r.only === (r.plats.get(key(nick)) || 'main');
  // людину, що вже привʼязалась, пускаємо за token-ом; решті — код
  function admit(r, ws) {
    if (ws._p) return;
    const nick = ws._token && r.tokens.get(ws._token);
    if (nick && allowed(r, nick) && !(isBanned && isBanned(r.id, nick))) bind(r, ws, nick, ws._token);
    else giveCode(r, ws);
  }
  function openRoom(r, on) {
    if (r.open === on) return;
    r.open = on;
    if (!on) { r.round = r.st = r.win = r.bots = r.botPos = null; toPlayers(r, { t: 'closed' }); for (const ws of wss.clients) if (ws._room === r && ws._role === 'player' && !ws._p) { if (ws._code) { r.codes.delete(ws._code); ws._code = null; } send(ws, { t: 'closed' }); }
      for (const [k, p] of r.players) if (!online(p)) r.players.delete(k);
      return; }
    toPlayers(r, { t: 'open' });
    for (const ws of wss.clients) if (ws._room === r && ws._role === 'player' && !ws._p) admit(r, ws);
  }

  // чат Kick: «!1234» від nick
  function chatCode(roomId, nick, content, platform) {
    const r = rooms.get(String(roomId || 'main').toLowerCase());
    if (!r || !r.open || !nick || !r.codes.size) return false;
    const m = String(content || '').match(/!\s?(\d{4})(?!\d)/); if (!m) return false;
    const c = r.codes.get(m[1]); if (!c) return false;
    if (!c.ws || c.ws.readyState !== 1) { r.codes.delete(m[1]); return false; }
    if (isBanned && isBanned(r.id, nick)) { send(c.ws, { t: 'denied', nick: String(nick) }); return false; }
    r.plats.set(key(nick), platform === 'youtube' ? 'yt' : 'main');
    if (!allowed(r, nick)) { send(c.ws, { t: 'denied', nick: String(nick), only: r.only }); return false; }
    const k = key(nick);
    for (const [t, n] of r.tokens) if (key(n) === k) r.tokens.delete(t);   // старий token цього ніка більше не діє
    const token = crypto.randomBytes(16).toString('hex'); r.tokens.set(token, String(nick));
    c.ws._token = token; bind(r, c.ws, nick, token);
    return true;
  }

  function onHost(r, ws, m) {
    switch (m.t) {
      case 'open': {
        r.only = m.only === 'yt' || m.only === 'main' ? m.only : null;
        // хто лишився з минулої гри, але не з цієї платформи, — виходить і отримує новий код
        const bad = [...r.players].filter(([, p]) => !allowed(r, p.nick));
        for (const [k, p] of bad) { r.players.delete(k); if (p.ws) { p.ws._p = null; p.ws._token = ''; } toAll(r, { t: 'left', id: p.id }); }
        openRoom(r, true);
        for (const [, p] of bad) if (online(p) && !p.ws._p) { send(p.ws, { t: 'denied', nick: p.nick, only: r.only }); giveCode(r, p.ws); }
        return;
      }
      case 'close': openRoom(r, false); return;
      case 'lobby': r.round = r.st = r.win = null; toPlayers(r, { t: 'lobby' }); return;
      case 'round': r.round = m; r.st = r.win = null; toPlayers(r, m); return;
      case 'st': r.st = m; toPlayers(r, m); return;
      case 'res': if (r.round && m.r === r.round.r) toPlayers(r, { t: 'res', r: m.r, q: (m.q || []).slice(0, 600), next: m.next || null, nextTitle: String(m.nextTitle || '') }); return;
      case 'win': r.win = { t: 'win', id: m.id, nick: String(m.nick || '') }; toPlayers(r, r.win); return;
      case 'bots': r.bots = { t: 'bots', list: (m.list || []).slice(0, 200) }; r.botPos = null; toPlayers(r, r.bots); return;
      case 'kick': { for (const p of r.players.values()) if (p.id === m.id) send(p.ws, { t: 'out', why: String(m.why || '') }); return; }
      default:
    }
  }

  wss.on('connection', (ws, req) => {
    ws._alive = true; ws._n = 0; ws._nAt = 0;
    ws.on('pong', () => { ws._alive = true; });
    ws.on('error', () => { /* close прибере */ });
    ws.on('message', (data, isBinary) => {
      const now = Date.now(), r = ws._room;
      if (ws._role === 'player') {   // не більше 40 повідомлень на секунду від гравця
        if (now - ws._nAt > 1000) { ws._nAt = now; ws._n = 0; }
        if (++ws._n > 40) return;
      }
      if (isBinary) {
        if (!r) return;
        if (ws._role === 'player') { const p = ws._p; if (p && data.length === 8) { p.pos = data; p.dirty = true; } }
        else if (ws._role === 'host' && data.length % REC === 0) { r.botPos = data; r.botDirty = true; }
        return;
      }
      let m; try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      if (m.t === 'time') { send(ws, { t: 'time', c: +m.c || 0, s: now }); return; }
      if (m.t === 'hello' && !r) {
        if (m.role === 'host') {
          const id = hostRoom(req); if (!id) { try { ws.close(4003, 'unauthorized'); } catch { /* ок */ } return; }
          const q = room(id); ws._role = 'host'; ws._room = q; q.hosts.add(ws); q.hostGoneAt = 0;
          send(ws, { t: 'hosted', room: q.id, list: list(q), now }); return;
        }
        const q = room(playerRoom(req)); ws._role = 'player'; ws._room = q;
        ws._token = typeof m.token === 'string' ? m.token.slice(0, 64) : '';
        if (!q.open) send(ws, { t: 'closed' }); else admit(q, ws);
        return;
      }
      if (!r) return;
      if (ws._role === 'host') { onHost(r, ws, m); return; }
      const p = ws._p; if (!p || !r.round) return;
      // фініш / падіння — номер раунду звіряємо, щоб запізніле повідомлення не зачепило наступний раунд
      if ((m.t === 'fin' || m.t === 'out') && m.r === r.round.r) toHosts(r, { t: m.t, id: p.id, r: m.r, at: now });
    });
    ws.on('close', () => {
      const r = ws._room; if (!r) return;
      if (ws._role === 'host') { r.hosts.delete(ws); if (!r.hosts.size) r.hostGoneAt = Date.now(); return; }
      if (ws._code) r.codes.delete(ws._code);
      const p = ws._p; if (p && p.ws === ws) { p.ws = null; toAll(r, { t: 'left', id: p.id }); if (!r.open) r.players.delete(key(p.nick)); }
    });
  });

  // ── пачки позицій ──
  function pack(recs) {
    const b = Buffer.allocUnsafe(3 + recs.length * REC); b[0] = 1; b.writeUInt16LE(recs.length, 1);
    let o = 3; for (const q of recs) { b.writeUInt16LE(q.id, o); q.b.copy(b, o + 2, q.o, q.o + 8); o += REC; }
    return b;
  }
  function tickRoom(r) {
    r.tick++;
    const all = [], moved = [];
    for (const p of r.players.values()) if (p.pos && online(p)) { const q = { id: p.id, b: p.pos, o: 0, x: p.pos.readInt16LE(0), z: p.pos.readInt16LE(4) }; all.push(q); if (p.dirty) moved.push(q); p.dirty = false; }
    if (r.botPos) for (let o = 0; o + REC <= r.botPos.length; o += REC) { const q = { id: r.botPos.readUInt16LE(o), b: r.botPos, o: o + 2, x: r.botPos.readInt16LE(o + 2), z: r.botPos.readInt16LE(o + 6) }; if (q.id < BOT_ID) continue; all.push(q); if (r.botDirty) moved.push(q); }
    r.botDirty = false;
    if (!all.length) return;
    const full = r.tick % 20 === 0;                 // раз на 2 с — усі, навіть хто стоїть (для тих, хто щойно зайшов)
    const common = full ? all : moved; if (!common.length) return;
    const buf = pack(common);
    for (const h of r.hosts) raw(h, buf);
    if (all.length <= NEAR_ALL) { for (const p of r.players.values()) raw(p.ws, buf); return; }
    for (const p of r.players.values()) {
      if (!online(p) || p.ws.bufferedAmount > 64 * 1024) continue;   // повільний канал — не накопичуємо
      if (!p.pos) { raw(p.ws, buf); continue; }
      const x = p.pos.readInt16LE(0), z = p.pos.readInt16LE(4);
      const near = moved.map(q => [(q.x - x) * (q.x - x) + (q.z - z) * (q.z - z), q]).sort((a, b) => a[0] - b[0]).slice(0, NEAR_N).map(a => a[1]);
      const got = new Set(near);
      for (let i = 0; i < FAR_N; i++) { const q = all[(r.tick * FAR_N + i) % all.length]; if (!got.has(q)) { got.add(q); near.push(q); } }
      raw(p.ws, pack(near));
    }
  }
  const ticker = setInterval(() => {
    const now = Date.now();
    for (const r of rooms.values()) {
      if (r.open && !r.hosts.size && r.hostGoneAt && now - r.hostGoneAt > HOST_GRACE_MS) { r.hostGoneAt = 0; openRoom(r, false); }
      if (r.open && (r.players.size || r.botPos)) tickRoom(r);
    }
  }, TICK_MS);
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const r of rooms.values()) for (const [c, q] of r.codes) if (now - q.at > CODE_TTL_MS || !q.ws || q.ws.readyState > 1) { r.codes.delete(c); if (q.ws) { q.ws._code = null; if (q.ws.readyState === 1 && r.open) giveCode(r, q.ws); } }
    for (const ws of wss.clients) {
      if (!ws._alive) { try { ws.terminate(); } catch { /* ок */ } continue; }
      ws._alive = false; try { ws.ping(); } catch { /* ок */ }
    }
  }, 30000);
  if (ticker.unref) ticker.unref(); if (sweep.unref) sweep.unref();
  // чи йде зараз «Забег» у кімнаті: тоді /play?c=<канал> віддає сторінку забігу, а не фіналу Батл Рояля
  const isOpen = id => { const r = rooms.get(String(id || 'main').toLowerCase()); return !!(r && r.open); };
  return { chatCode, isOpen };
}
