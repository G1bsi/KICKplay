/* ══════════════════════════════════════════════════════════════
   ws-play.js — реле /ws/play: хост (панель стрімера) ↔ гравці-фіналісти Батл Рояля.
   Спільний модуль для bot.js (прод) і tools/preview.mjs (мок), щоб протокол не розходився.

   Кімнати: у кожного стрімера своя (id каналу). Хост потрапляє в кімнату за своєю сесією
   (hostRoom(req)), гравець — за ?c=<канал> у посиланні з чату.

   Ключ фіналу: на кожен фінал хост вигадує новий ключ (roster.key), посилання для гравців —
   /play?c=<канал>&k=<ключ>. Щойно ключ змінився, усі, хто сидить за старим посиланням, отримують
   { t: 'stale' } і відʼєднуються, а старі token-и згоряють: зайти в новий фінал старим посиланням не можна.

   Ролі:
     host   — панель стрімера (сесійна кука; у моці — без неї).
     player — публічний. Привʼязується до ніка КОДОМ У ЧАТІ Kick: сторінка показує 4 цифри,
              гравець пише їх у чат зі свого акаунта — бот бачить, ХТО написав. Привʼязка лише
              для ніків із поточного фіналу (roster.finalists): чужий акаунт код не «забере».
              Повторний вхід — за token-ом без коду.

   Сервер НЕ рахує бій — лише ретранслює: input гравців → хосту, state/map/roster хоста → гравцям кімнати.
   ══════════════════════════════════════════════════════════════ */
import { WebSocketServer } from 'ws';
import crypto from 'crypto';

const CODE_TTL_MS  = 15 * 60 * 1000;   // код привʼязки живе 15 хвилин
const INPUT_MIN_MS = 33;               // ≤30 input-пакетів/с на гравця

export function createPlayRelay({ server, hostRoom, playerRoom }) {
  const wss = new WebSocketServer({ noServer: true });
  const rooms = new Map();
  function room(id) {
    id = String(id || 'main').toLowerCase();
    let r = rooms.get(id);
    if (!r) {
      r = { id, key: null, pending: new Map(), tokens: new Map(), bound: new Map(), hosts: new Set(), lastMap: null, lastRoster: null, finalists: new Set() };
      rooms.set(id, r);
    }
    return r;
  }

  server.on('upgrade', (req, socket, head) => {
    if ((req.url || '').split('?')[0] !== '/ws/play') return;   // інші upgrade-и (якщо зʼявляться) — не наші
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });

  function send(ws, obj) {
    if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch { /* сокет помер між перевіркою і send */ } }
  }
  function toHosts(r, obj) { for (const h of r.hosts) send(h, obj); }
  function toPlayers(r, obj) {
    const raw = JSON.stringify(obj);   // один stringify на всіх — state летить ~15 разів/с
    for (const b of r.bound.values()) if (b.ws && b.ws.readyState === 1) { try { b.ws.send(raw); } catch { /* ок */ } }
  }
  function boundList(r) { return [...r.bound.values()].map(b => b.nick); }
  function phones(r) { return [...r.bound.values()].filter(b => b.ws && b.ws._touch).map(b => b.nick); }   // хто грає з телефону
  function newCode(r) {
    for (let i = 0; i < 200; i++) {
      const c = String(crypto.randomInt(0, 10000)).padStart(4, '0');
      if (!r.pending.has(c)) return c;
    }
    return null;
  }
  const isFinalist = (r, nick) => r.finalists.has(String(nick).toLowerCase());
  const KEY_RE = /^[a-z0-9]{4,16}$/;
  // k=cur — «поточний фінал»: так заходить іконка з екрана «Домой» на iPhone (збережене посилання без ключа конкретного фіналу); вхід однаково лише кодом із чату
  function keyOf(req) { try { const k = String(new URL(req.url, 'http://x').searchParams.get('k') || '').toLowerCase(); return k === 'cur' || KEY_RE.test(k) ? k : ''; } catch { return ''; } }
  // посилання від минулого фіналу: кажемо сторінці й закриваємо сокет (4004 — сторінка не перепідключається)
  function stale(ws) {
    if (ws._code) ws._code = null;
    ws._nickKey = null;
    send(ws, { t: 'stale' });
    try { ws.close(4004, 'stale link'); } catch { /* ок */ }
  }
  // новий фінал → новий ключ: старі привʼязки, коди й token-и більше не діють
  function rotateKey(r, key) {
    r.key = key; r.tokens.clear();
    for (const [c, p] of r.pending) if (!p.ws || p.ws._k !== key) { r.pending.delete(c); if (p.ws) stale(p.ws); }
    let kicked = false;
    for (const [nk, b] of r.bound) if (!b.ws || b.ws._k !== key) { r.bound.delete(nk); kicked = true; if (b.ws) stale(b.ws); }
    if (kicked) toHosts(r, { t: 'left', nick: '', list: boundList(r), ph: phones(r) });
  }

  function bindPlayer(r, ws, nick, token) {
    const key = String(nick).toLowerCase();
    const old = r.bound.get(key);
    if (old && old.ws && old.ws !== ws) {
      old.ws._nickKey = null;   // щоб close старого сокета не зняв НОВУ привʼязку
      try { send(old.ws, { t: 'bye', c: 4001 }); old.ws.close(4001, 'rebound'); } catch { /* ок */ }
    }
    r.bound.set(key, { ws, nick: String(nick), token });
    ws._role = 'player'; ws._nickKey = key;
    if (ws._code) { r.pending.delete(ws._code); ws._code = null; }
    send(ws, { t: 'bound', nick: String(nick), token });
    if (r.lastRoster) send(ws, r.lastRoster);
    if (r.lastMap) send(ws, r.lastMap);
    toHosts(r, { t: 'joined', nick: String(nick), list: boundList(r), ph: phones(r) });
  }

  /* Повідомлення з чату Kick від nick у кімнаті roomId: якщо містить код, який чекає, і nick — фіналіст,
     привʼязуємо той сокет до nick. Не фіналіст — сторінці кажемо, що цей акаунт не у фіналі (код лишається). */
  function chatCode(roomId, nick, content) {
    const r = rooms.get(String(roomId || 'main').toLowerCase());
    if (!r || !nick || !r.pending.size) return false;
    const codes = String(content || '').match(/\d{4}/g);
    if (!codes) return false;
    for (const c of codes) {
      const pend = r.pending.get(c);
      if (!pend) continue;
      if (!pend.ws || pend.ws.readyState !== 1) { r.pending.delete(c); continue; }
      if (!isFinalist(r, nick)) { send(pend.ws, { t: 'denied', nick: String(nick) }); return false; }
      r.pending.delete(c);
      const token = crypto.randomBytes(16).toString('hex');
      r.tokens.set(token, String(nick));
      bindPlayer(r, pend.ws, nick, token);
      return true;
    }
    return false;
  }

  wss.on('connection', (ws, req) => {
    ws._alive = true;
    ws.on('pong', () => { ws._alive = true; });
    ws.on('error', () => { /* обрив мережі — close прибере */ });

    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m.t !== 'string') return;

      if (m.t === 'hello') {
        if (m.role === 'host') {
          const id = hostRoom(req);
          if (!id) { try { ws.close(4003, 'unauthorized'); } catch { /* ок */ } return; }
          const r = room(id); ws._role = 'host'; ws._room = r; r.hosts.add(ws);
          send(ws, { t: 'hosted', room: r.id, list: boundList(r), ph: phones(r) });
          return;
        }
        const r = room(playerRoom(req)); ws._role = 'player'; ws._room = r; ws._k = keyOf(req); ws._touch = !!m.tch;
        if (r.key && ws._k !== r.key && ws._k !== 'cur') { stale(ws); return; }   // посилання від іншого (минулого) фіналу
        if (typeof m.token === 'string' && r.tokens.has(m.token) && isFinalist(r, r.tokens.get(m.token))) {
          bindPlayer(r, ws, r.tokens.get(m.token), m.token);   // повторний вхід без коду
          return;
        }
        const code = newCode(r);
        if (!code) { try { ws.close(1013, 'busy'); } catch { /* ок */ } return; }
        r.pending.set(code, { ws, at: Date.now() });
        ws._code = code;
        send(ws, { t: 'code', code, finalists: r.lastRoster ? r.lastRoster.finalists : [] });
        return;
      }

      const r = ws._room; if (!r) return;
      if (ws._role === 'host') {
        if (m.t === 'roster') {
          // склад фіналу: хто може привʼязатись; тих, хто вже не у фіналі, — відʼєднуємо
          if (typeof m.key === 'string' && KEY_RE.test(m.key) && m.key !== r.key) rotateKey(r, m.key);
          delete m.key;   // ключ гравцям не розсилаємо — він у них у посиланні
          r.lastRoster = m;
          r.finalists = new Set((m.finalists || []).map(f => String(f.nick || f).toLowerCase()));
          if (m.phase === 'off') { r.lastMap = null; }
          for (const [key, b] of r.bound) if (!r.finalists.has(key)) { send(b.ws, { t: 'roster', phase: 'off', finalists: [] }); }
          toPlayers(r, m);
          return;
        }
        if (m.t === 'map')   { r.lastMap = m; toPlayers(r, m); return; }
        if (m.t === 'state' || m.t === 'end') { toPlayers(r, m); return; }
        return;
      }

      if (ws._role === 'player' && m.t === 'input' && ws._nickKey) {
        const now = Date.now();
        if (now - (ws._lastInputAt || 0) < INPUT_MIN_MS) return;
        ws._lastInputAt = now;
        const rec = r.bound.get(ws._nickKey);
        if (!rec || rec.ws !== ws) return;
        const num = v => (typeof v === 'number' && isFinite(v)) ? v : 0;
        const c1 = v => Math.max(-1, Math.min(1, num(v)));
        // постріли гравця: до 8 останніх [номер, ціль (індекс бійця або −1), частина тіла (1 голова, 2 тулуб, 3 ноги; 0 — повз), кут, нахил] —
        // куди влучила куля, рахує сторінка гравця (що на екрані, те й рахується), а стрімер перевіряє й знімає здоров'я
        const sh = Array.isArray(m.sh) ? m.sh.slice(-8).filter(s => Array.isArray(s) && Number.isInteger(s[0]))
          .map(s => [s[0], Number.isInteger(s[1]) && s[1] >= 0 && s[1] < 2048 ? s[1] : -1, Number.isInteger(s[2]) && s[2] >= 0 && s[2] <= 3 ? s[2] : 0, num(s[3]), Math.max(-1.5, Math.min(1.5, num(s[4]))), Number.isInteger(s[5]) ? Math.max(1, Math.min(8, s[5])) : 1, s[6] === 1 || s[6] === 2 ? s[6] : 0]) : [];   // далі: скільки шротин влучило й з якої зброї
        // q — номер пакета (стрімер повертає його в стані: сторінка гравця звіряє своє передбачення руху); jn — лічильник стрибків
        toHosts(r, { t: 'input', nick: rec.nick, q: Number.isInteger(m.q) && m.q > 0 ? m.q : 0, mx: c1(m.mx), mz: c1(m.mz), aim: num(m.aim), pitch: Math.max(-1.4, Math.min(1.4, num(m.pitch))), fire: !!m.fire, nade: !!m.nade, sh,
          cr: !!m.cr, rl: !!m.rl, sp: !!m.sp, ads: !!m.ads, w: m.w ? 1 : 0, tk: Number.isInteger(m.tk) ? m.tk : null, jn: Number.isInteger(m.jn) ? m.jn : null });
      }
    });

    ws.on('close', () => {
      const r = ws._room; if (!r) return;
      if (ws._code) r.pending.delete(ws._code);
      if (ws._role === 'host') {
        r.hosts.delete(ws);
        if (!r.hosts.size) {
          r.lastRoster = { t: 'roster', phase: 'off', finalists: [] }; r.lastMap = null;
          toPlayers(r, r.lastRoster);
        }
      } else if (ws._nickKey) {
        const rec = r.bound.get(ws._nickKey);
        if (rec && rec.ws === ws) {
          r.bound.delete(ws._nickKey);
          toHosts(r, { t: 'left', nick: rec.nick, list: boundList(r), ph: phones(r) });   // хост поверне бійця боту
        }
      }
    });
  });

  // чистка: протухлі коди + мертві сокети (ping/pong кожні 30 с)
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const r of rooms.values())
      for (const [c, p] of r.pending) if (now - p.at > CODE_TTL_MS || !p.ws || p.ws.readyState > 1) r.pending.delete(c);
    for (const ws of wss.clients) {
      if (!ws._alive) { try { ws.terminate(); } catch { /* ок */ } continue; }
      ws._alive = false;
      try { ws.ping(); } catch { /* ок */ }
    }
  }, 30000);
  if (sweep.unref) sweep.unref();

  return { chatCode };
}
