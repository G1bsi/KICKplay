/* ══════════════════════════════════════════════════════════════
   ws-eggs.js — реле /ws/eggs: гра «Egg Guys» (до 100 учасників), сторінка стрімера ↔ глядачі.
   Спільний модуль для bot.js (прод) і tools/preview.mjs (мок).

   Хто що рахує: УСЮ гру рахує сторінка стрімера («суддя»). Глядач шле лише свої натискання, тож накрутити
   собі швидкість чи політ зі своєї сторінки не можна. Реле нічого про гру не знає: пускає людей за кодом із чату,
   збирає натискання в пачки для судді й роздає його знімки — кожному насамперед тих, хто поруч.

   Вхід — як у «Забезі»: сторінка показує код, глядач пише в чат «!1234», і так ми дізнаємось нік. Token (нік → сторінка)
   живе, поки живе процес: на наступну гру код удруге не потрібен.

   Двійкові повідомлення (little-endian):
     суддя → реле  [1][u32 такт][u8 n] n×REC [u8 wl][світ] [u8 k] k×([u16 id][OWN]);  [3]… — події плиток, усім без змін
     реле → гравець [1][u32 такт][u8 n] n×REC [u8 wl][світ] [u8 0|1][OWN]
     гравець → реле, реле → суддя [4][u32 такт] — «знімок дійшов» (за цим видно забитий канал)
     гравець → реле [2]… (натискання);  реле → суддя [2] ([u16 id][u8 довжина][дані])…
   ══════════════════════════════════════════════════════════════ */
import { WebSocketServer } from 'ws';
import crypto from 'crypto';

const REC = 10, OWN = 36;            // байтів: яйце в знімку / повний стан власного яйця
const NEAR = 24, MID = 30;           // найближчі — у кожному знімку, далі 30 — у кожному третьому, решта — у кожному шостому
const FLUSH_MS = 15;                 // натискання йдуть судді пачкою
const CODE_TTL_MS = 20 * 60 * 1000;
const HOST_GRACE_MS = 15000;         // сторінку судді перезавантажили — стільки чекаємо, перш ніж закрити гру
const MAX_PLAYERS = 400;             // грають до 100, решта дивиться й голосує

// скільки знімків у дорозі: сторінка підтверджує кожен третій [4][u32 такт]. Найстаріший не дійшов на 240 мс довше, ніж звичайно, — канал забитий, нові не шлемо
// (bufferedAmount цього не бачить: перші сотні КБ ховаються в буферах системи й проксі, а це вже секунди відставання)
const sent = (ws, u, now) => { const q = ws._q || (ws._q = []); ws._at = now; q.push(u, now); if (q.length > 400) q.splice(0, 2); };
const acked = (ws, u, now) => { const q = ws._q; if (!q) return; for (let i = 0; i < q.length; i += 2) if (q[i] === u) { const d = now - q[i + 1]; ws._rt = !(ws._rt <= d) ? d : ws._rt + (d - ws._rt) * .02; q.splice(0, i + 2); return; } };
const busy = (ws, now) => ws.bufferedAmount > 48 * 1024 || ws._rt >= 0 && ws._q.length > 0 && now - ws._q[1] > Math.min(ws._rt, 400) + 240 && now - ws._at < 1000;

// ключ у посиланні /play?k=…: кожна гра має свій, тож за старим посиланням зайти наперед і зайняти місце не можна
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789', newKey = () => Array.from({ length: 5 }, () => ABC[crypto.randomInt(ABC.length)]).join(''), isKey = k => typeof k === 'string' && /^[a-z0-9]{5}$/.test(k);

export function createEggsRelay({ server, hostRoom, playerRoom, isBanned }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const rooms = new Map();
  const room = id => {
    id = String(id || 'main').toLowerCase(); let r = rooms.get(id);
    if (!r) rooms.set(id, r = { id, open: false, only: null, key: '', over: false, host: null, hostGoneAt: 0, players: new Map(), tokens: new Map(), codes: new Map(), plats: new Map(), ver: 1, nextId: 1, vote: 0, voted: new Map(), snap: 0, inbox: [], out: 0 });
    return r;
  };
  server.on('upgrade', (req, socket, head) => {
    if ((req.url || '').split('?')[0] !== '/ws/eggs') return;
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });

  const raw = (ws, d) => { if (ws && ws.readyState === 1) { try { ws.send(d); } catch { /* сокет помер */ } } };
  const send = (ws, o) => raw(ws, JSON.stringify(o));
  // проксі сайту (Render, Cloudflare) не передає браузеру код закриття: сторінка бачить 1005, думає «пропав звʼязок», зʼєднується знову й виганяє сусідню вкладку. Тому причину спершу кажемо повідомленням
  const bye = (ws, c, why) => { send(ws, { t: 'bye', c }); try { ws.close(c, why); } catch { /* ок */ } };
  const key = n => String(n || '').trim().toLowerCase();
  const online = p => !!(p.ws && p.ws.readyState === 1);
  const toPlayers = (r, s) => { for (const p of r.players.values()) raw(p.ws, s); };
  const list = r => [...r.players.values()].filter(online).map(p => [p.id, p.nick]);

  function giveCode(r, ws) {
    if (ws._code) return;
    let c = null, n = r.codes.size; for (const p of r.players.values()) if (online(p)) n++;   // хто вийшов, місця не займає
    if (n < MAX_PLAYERS) for (let i = 0; i < 300 && !c; i++) { const x = String(crypto.randomInt(1000, 10000)); if (!r.codes.has(x)) c = x; }
    if (!c) { send(ws, { t: 'full' }); return; }
    r.codes.set(c, { ws, at: Date.now() }); ws._code = c; send(ws, { t: 'code', code: c });
  }
  const dropCode = (r, ws) => { if (ws._code) { r.codes.delete(ws._code); ws._code = null; } };
  function bind(r, ws, nick, token) {
    const k = key(nick); let p = r.players.get(k);
    if (p && p.ws && p.ws !== ws) { const old = p.ws; p.ws = null; old._p = null; bye(old, 4001, 'rebound'); }
    if (!p) r.players.set(k, p = { id: r.nextId++, nick: String(nick), ws: null, view: 255 });
    p.ws = ws; p.view = 255; ws._p = p; dropCode(r, ws);
    send(ws, { t: 'bound', id: p.id, nick: p.nick, token });
    send(r.host, { t: 'add', id: p.id, nick: p.nick });
  }
  // «Ролл» лише однієї платформи: only = 'yt' (YouTube) або 'main' (решта); платформу ніка знаємо з чату
  const allowed = (r, nick) => !r.only || r.only === (r.plats.get(key(nick)) || 'main');
  const stale = (r, ws) => !!r.key && ws._k !== r.key;                   // сторінку відкрито за посиланням іншої гри
  function admit(r, ws) {   // хто вже привʼязувався — заходить за token-ом, решті — код
    if (ws._p) return; if (stale(r, ws)) { send(ws, { t: 'old' }); return; }
    const nick = ws._token && r.tokens.get(ws._token);
    if (nick && allowed(r, nick) && !(isBanned && isBanned(r.id, nick))) bind(r, ws, nick, ws._token); else giveCode(r, ws);
  }
  // нова гра: інший ключ, усі учасники, коди й token-и зникають. Стрімер сам повернувся зі своїм ключем (сервер перезапускався) — лишаємо його
  function setKey(r, k) {
    r.over = false; if (k === r.key) return false;
    r.key = k; r.tokens.clear(); r.codes.clear(); r.players.clear(); r.inbox.length = 0; r.vote = 0; r.voted.clear();
    for (const ws of wss.clients) if (ws._room === r && ws._role === 'player') { ws._code = null; ws._p = null; if (r.open) admit(r, ws); }
    return true;
  }
  function openRoom(r, on) {
    if (r.open === on) return;
    r.open = on; r.vote = 0; r.voted.clear();
    for (const ws of wss.clients) if (ws._room === r && ws._role === 'player') {
      if (on) { if (!ws._p) admit(r, ws); } else { dropCode(r, ws); ws._p = null; send(ws, { t: 'closed' }); }
    }
    if (!on) { r.players.clear(); r.inbox.length = 0; }
  }

  // чат: «!1234» — вхід у гру. У новій грі голосують лише на своїй сторінці (клік по картинці); у старій — ще й «1», «2» чи «3» у чат
  function chatCode(roomId, nick, content, platform) {
    const r = rooms.get(String(roomId || 'main').toLowerCase());
    if (!r || !r.open || !nick) return false;
    const tx = String(content || '').trim();
    if (r.ver !== 2 && r.vote && /^[1-9]$/.test(tx) && +tx <= r.vote) { vote(r, nick, +tx - 1); return false; }
    const m = r.codes.size && tx.match(/!\s?(\d{4})(?!\d)/), c = m && r.codes.get(m[1]); if (!c) return false;
    if (!c.ws || c.ws.readyState !== 1) { r.codes.delete(m[1]); return false; }
    if (isBanned && isBanned(r.id, nick)) { send(c.ws, { t: 'denied', nick: String(nick) }); return false; }
    r.plats.set(key(nick), platform === 'youtube' ? 'yt' : 'main');
    if (!allowed(r, nick)) { send(c.ws, { t: 'denied', nick: String(nick), only: r.only }); return false; }
    const k = key(nick); for (const [t, n] of r.tokens) if (key(n) === k) r.tokens.delete(t);   // старий token цього ніка більше не діє
    const token = crypto.randomBytes(16).toString('hex'); r.tokens.set(token, String(nick));
    c.ws._token = token; bind(r, c.ws, nick, token); return true;
  }
  // один голос від ніка; поки час іде, у новій грі його можна змінити: p — за що був попередній
  function vote(r, nick, c) { const k = key(nick), p = r.voted.get(k); if (p === c || p !== undefined && r.ver !== 2 || r.voted.size > 20000) return; r.voted.set(k, c); send(r.host, p === undefined ? { t: 'v', c } : { t: 'v', c, p }); }

  function onHost(r, m) {
    switch (m.t) {
      case 'open':
        r.ver = m.v === 2 ? 2 : 1;                 // 2 — нова гра (public/eggs2): /play віддає її сторінку
        r.only = m.only === 'yt' || m.only === 'main' ? m.only : null;
        for (const [k, p] of r.players) if (!allowed(r, p.nick)) { r.players.delete(k); send(r.host, { t: 'left', id: p.id }); if (p.ws) { p.ws._p = null; send(p.ws, { t: 'denied', nick: p.nick, only: r.only }); if (r.open) giveCode(r, p.ws); } }
        { let fresh = false; if (m.k === undefined) r.key = ''; else if (!r.open || m.fresh || r.over || !r.key) fresh = setKey(r, !m.fresh && !r.over && isKey(m.k) ? m.k : newKey());
          openRoom(r, true); if (r.key) send(r.host, { t: 'key', k: r.key, fresh }); } return;
      case 'over': r.over = true; return;          // переможець уже є: навіть якщо сторінку стрімера перезавантажать, далі буде нова гра з новим посиланням
      case 'close': openRoom(r, false); return;
      case 'all': if (m.m) toPlayers(r, JSON.stringify(m.m)); return;
      case 'to': for (const p of r.players.values()) if (p.id === m.id) { const v = m.m && m.m.t === 'vote' ? r.voted.get(key(p.nick)) : undefined; send(p.ws, v === undefined ? m.m : { ...m.m, my: v }); return; } return;
      case 'vote': r.vote = Math.max(0, Math.min(9, m.n | 0)); r.voted.clear(); return;
      default:
    }
  }

  // знімок від судді → кожному глядачеві свій: найближчі яйця частіше, далекі рідше
  const buf2 = new Map();
  function fan(r, b) {
    if (b.length < 8) return;
    const n = b[5], wo = 6 + n * REC; if (b.length < wo + 2) return;
    const wl = b[wo], po = wo + 1 + wl; if (b.length < po + 1) return;
    const own = new Map(), k = b[po]; if (b.length < po + 1 + k * (2 + OWN)) return;
    for (let i = 0; i < k; i++) { const o = po + 1 + i * (2 + OWN); own.set(b.readUInt16LE(o), o + 2); }
    const now = Date.now(), u = b.readUInt32LE(1); { const a = Buffer.allocUnsafe(5); a[0] = 4; a.writeUInt32LE(u, 1); raw(r.host, a); }
    const s = r.snap++, xs = new Int16Array(n), zs = new Int16Array(n), at = new Int16Array(256).fill(-1), dd = new Float64Array(n), ss = new Float64Array(n);
    for (let i = 0; i < n; i++) { const o = 6 + i * REC; xs[i] = b.readInt16LE(o + 1); zs[i] = b.readInt16LE(o + 5); at[b[o]] = i; }
    buf2.clear();
    for (const p of r.players.values()) {
      if (!online(p) || busy(p.ws, now)) continue;   // повільний канал — знімок пропускаємо, наступний однаково свіжіший
      const c = at[p.view]; let ids = null, bk = null;
      if (n > NEAR + 6) {
        bk = c; if (!buf2.has(bk)) {
          for (let i = 0; i < n; i++) dd[i] = c < 0 ? i : (xs[i] - xs[c]) ** 2 + (zs[i] - zs[c]) ** 2;
          ss.set(dd); ss.sort(); const a = ss[NEAR - 1], m = ss[Math.min(n, NEAR + MID) - 1]; ids = []; for (let i = 0; i < n; i++) if (dd[i] <= a || (i + s) % (dd[i] <= m ? 3 : 6) === 0) ids.push(i);
        }
      } else bk = 'all';
      let body = buf2.get(bk);
      if (!body) {
        if (!ids) body = b.subarray(0, po);
        else { body = Buffer.allocUnsafe(6 + ids.length * REC + 1 + wl); b.copy(body, 0, 0, 5); body[5] = ids.length; let o = 6; for (const i of ids) { b.copy(body, o, 6 + i * REC, 6 + (i + 1) * REC); o += REC; } b.copy(body, o, wo, po); }
        buf2.set(bk, body);
      }
      const oo = own.get(p.id), msg = Buffer.allocUnsafe(body.length + 1 + (oo ? OWN : 0));
      body.copy(msg, 0); msg[body.length] = oo ? 1 : 0; if (oo) b.copy(msg, body.length + 1, oo, oo + OWN);
      r.out += msg.length; raw(p.ws, msg); sent(p.ws, u, now);
    }
  }

  wss.on('connection', (ws, req) => {
    ws._alive = true; ws._n = 0; ws._nAt = 0;
    ws.on('pong', () => { ws._alive = true; });
    ws.on('error', () => { /* close прибере */ });
    ws.on('message', (data, isBinary) => {
      const now = Date.now(), r = ws._room;
      if (ws._role === 'player') { if (now - ws._nAt > 1000) { ws._nAt = now; ws._n = 0; } if (++ws._n > 60) return; }   // не більше 60 повідомлень на секунду
      if (isBinary) {
        if (!r) return;
        if (ws._role === 'host') { if (ws !== r.host) return; if (data[0] === 1) fan(r, data); else if (data[0] === 3) { for (const p of r.players.values()) if (online(p)) { r.out += data.length; raw(p.ws, data); } } }
        else if (data[0] === 4 && data.length === 5) acked(ws, data.readUInt32LE(1), now);
        else if (ws._p && data[0] === 2 && data.length < 250) { const h = Buffer.allocUnsafe(3); h.writeUInt16LE(ws._p.id, 0); h[2] = data.length; r.inbox.push(h, data); }
        return;
      }
      let m; try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      if (m.t === 'hello' && !r) {
        if (m.role === 'host') {
          const id = hostRoom(req); if (!id) { bye(ws, 4003, 'unauthorized'); return; }
          const q = room(id); ws._role = 'host'; ws._room = q;
          if (q.host && q.host !== ws) { const old = q.host; q.host = null; bye(old, 4002, 'taken'); }   // суддя один: остання відкрита сторінка
          q.host = ws; q.hostGoneAt = 0; send(ws, { t: 'hosted', room: q.id, k: q.open ? q.key : '', list: list(q) }); return;
        }
        const q = room(playerRoom(req)); ws._role = 'player'; ws._room = q;
        ws._token = typeof m.token === 'string' ? m.token.slice(0, 64) : ''; ws._k = typeof m.k === 'string' ? m.k.slice(0, 16).toLowerCase() : '';
        if (q.open) admit(q, ws); else send(ws, { t: 'closed' });
        return;
      }
      if (!r) return;
      if (ws._role === 'host') { if (ws === r.host) onHost(r, m); return; }
      const p = ws._p; if (!p) return;
      if (m.t === 'view') p.view = m.i >= 0 && m.i < 255 ? m.i | 0 : 255;
      else if (m.t === 'v' && r.vote && m.c >= 0 && m.c < r.vote) vote(r, p.nick, m.c | 0);
      else if (m.t === 'sync') send(r.host, { t: 'add', id: p.id, nick: p.nick });   // сторінка просить стан гри ще раз
    });
    ws.on('close', () => {
      const r = ws._room; if (!r) return;
      if (ws._role === 'host') { if (r.host === ws) { r.host = null; r.hostGoneAt = Date.now(); } return; }
      dropCode(r, ws); const p = ws._p; if (p && p.ws === ws) { p.ws = null; send(r.host, { t: 'left', id: p.id }); }
    });
  });

  const flush = setInterval(() => { for (const r of rooms.values()) if (r.inbox.length) { if (r.host && r.host.readyState === 1) raw(r.host, Buffer.concat([Buffer.from([2]), ...r.inbox])); r.inbox.length = 0; } }, FLUSH_MS);
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const r of rooms.values()) {
      if (r.open && !r.host && r.hostGoneAt && now - r.hostGoneAt > HOST_GRACE_MS) { r.hostGoneAt = 0; openRoom(r, false); }
      // заблокували вже під час гри — виводимо з кімнати, щоб не став переможцем
      if (r.open && isBanned) for (const [k, p] of r.players) if (online(p) && isBanned(r.id, p.nick)) {
        const ws = p.ws; r.players.delete(k); for (const [t, n] of r.tokens) if (key(n) === k) r.tokens.delete(t);
        p.ws = null; ws._p = null; ws._token = null; send(r.host, { t: 'left', id: p.id }); send(ws, { t: 'denied', nick: p.nick }); giveCode(r, ws);
      }
      for (const [c, q] of r.codes) if (now - q.at > CODE_TTL_MS || q.ws.readyState > 1) { r.codes.delete(c); q.ws._code = null; if (q.ws.readyState === 1 && r.open) giveCode(r, q.ws); }
    }
  }, 2000);
  const ping = setInterval(() => { for (const ws of wss.clients) { if (!ws._alive) { try { ws.terminate(); } catch { /* ок */ } continue; } ws._alive = false; try { ws.ping(); } catch { /* ок */ } } }, 30000);
  for (const t of [flush, sweep, ping]) if (t.unref) t.unref();
  const isOpen = id => { const r = rooms.get(String(id || 'main').toLowerCase()); return !!(r && r.open); };
  const ver = id => { const r = rooms.get(String(id || 'main').toLowerCase()); return r && r.open ? r.ver : 1; };
  return { chatCode, isOpen, ver, stats: id => { const r = rooms.get(String(id || 'main').toLowerCase()); return r ? { open: r.open, players: list(r).length, bytesOut: r.out } : null; } };
}
