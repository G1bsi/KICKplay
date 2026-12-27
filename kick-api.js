// Чат Kick через ОФІЦІЙНИЙ API (docs.kick.com): Kick сам надсилає кожне повідомлення на наш сервер (webhook),
// тож гостьовий токен, на який Kick відповідає серверу 403, не потрібен. Старий сокет (connect() у bot.js) лишається запасним.
// Потрібно: застосунок на kick.com/settings/developer, Webhook URL = https://<сайт>/kick/webhook,
// на Render — KICK_CLIENT_ID і KICK_CLIENT_SECRET. Без них модуль просто вимкнений.
import crypto from 'crypto';

const EVENT = 'chat.message.sent';

export function createKickApi({ clientId, clientSecret, channels, onMessage, log = console.log,
  api = 'https://api.kick.com/public/v1', idUrl = 'https://id.kick.com/oauth/token', checkMs = 5 * 60000 }) {
  const enabled = !!(clientId && clientSecret);
  // delivered — чи прийшло хоч одне справжнє повідомлення: лише це доводить, що Webhook URL вписано правильно
  const st = { enabled, error: null, delivered: 0, rejected: 0 };
  const chans = new Map(channels.filter(Boolean).map(c => [c, { channel: c, userId: 0, sub: false, msgs: 0, lastMsgAt: 0, error: null }]));
  const byId = new Map();
  let tok = null, tokExp = 0, key = null, keyAt = 0, keyP = null, timer = null, running = false;

  async function http(url, opts = {}) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 12000);
    try {
      const r = await fetch(url, { ...opts, signal: ac.signal });
      const text = await r.text();
      let j = null; try { j = JSON.parse(text); } catch { /* не JSON */ }
      if (!r.ok) { const e = new Error('HTTP ' + r.status + (j && (j.message || j.error) ? ' ' + String(j.message || j.error).slice(0, 100) : '')); e.status = r.status; throw e; }
      return j || {};
    } catch (e) { if (e.name === 'AbortError') throw new Error('тайм-аут'); throw e; }
    finally { clearTimeout(t); }
  }
  async function appToken() {
    if (tok && Date.now() < tokExp) return tok;
    let j;
    try { j = await http(idUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }) }); }
    catch (e) { throw new Error('вход в API (проверь KICK_CLIENT_ID / KICK_CLIENT_SECRET): ' + e.message); }
    if (!j.access_token) throw new Error('вход в API: нет токена в ответе');
    tok = j.access_token;
    tokExp = Date.now() + Math.max(60, (Number(j.expires_in) || 3600) - 300) * 1000;
    return tok;
  }
  async function call(path, opts = {}) {
    const go = async () => http(api + path, { ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}), Authorization: 'Bearer ' + await appToken() } });
    try { return await go(); } catch (e) { if (e.status !== 401) throw e; tok = null; return go(); }   // токен відкликали — беремо новий один раз
  }

  // нік каналу → id власника
  async function resolveIds() {
    const need = [...chans.values()].filter(c => !c.userId);
    if (!need.length) return;
    const j = await call('/channels?' + need.map(c => 'slug=' + encodeURIComponent(c.channel)).join('&'));
    for (const d of j.data || []) {
      const c = chans.get(String(d.slug || '').toLowerCase());
      if (c && d.broadcaster_user_id) { c.userId = d.broadcaster_user_id; byId.set(String(c.userId), c); c.error = null; }
    }
    for (const c of need) if (!c.userId) c.error = 'канал не найден в API Kick';
  }
  async function ensureSub(c) {
    const j = await call('/events/subscriptions?broadcaster_user_id=' + c.userId);
    const has = (j.data || []).some(s => s.event === EVENT && String(s.broadcaster_user_id) === String(c.userId));
    if (!has) {
      const r = await call('/events/subscriptions', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ broadcaster_user_id: c.userId, method: 'webhook', events: [{ name: EVENT, version: 1 }] }) });
      const bad = (r.data || []).find(x => x.error);
      if (bad) throw new Error('подписка: ' + bad.error);
      log('[KICK API] підписка на чат ' + c.channel + ' оформлена');
    }
    c.sub = true; c.error = null;
  }
  // раз на 5 хв перевіряємо, що підписки живі (Kick знімає їх, якщо сайт довго не відповідав)
  async function check() {
    if (running) return; running = true;
    let fail = false;
    try {
      await resolveIds();
      for (const c of chans.values()) {
        if (!c.userId) { fail = true; continue; }
        try { await ensureSub(c); } catch (e) { fail = true; c.error = e.message; if (e.status) c.sub = false; log('[KICK API] ' + c.channel + ': ' + e.message); }
      }
      st.error = null;
    } catch (e) { fail = true; st.error = e.message; log('[KICK API] ' + e.message); }
    finally { running = false; clearTimeout(timer); timer = setTimeout(check, fail ? Math.min(30000, checkMs) : checkMs); }
  }

  function loadKey() {
    if (!keyP) keyP = http(api + '/public-key').then(j => {
      const pem = j.data && j.data.public_key; if (!pem) throw new Error('нет публичного ключа');
      key = crypto.createPublicKey(pem); keyAt = Date.now(); return key;
    }).finally(() => { keyP = null; });
    return keyP;
  }
  async function verify(h, raw) {
    const sig = Buffer.from(String(h['kick-event-signature'] || ''), 'base64');
    if (!sig.length) return false;
    const data = Buffer.concat([Buffer.from(h['kick-event-message-id'] + '.' + h['kick-event-message-timestamp'] + '.'), raw]);
    const ok = () => crypto.verify('RSA-SHA256', data, key, sig);
    if (!key) await loadKey();
    if (ok()) return true;
    if (Date.now() - keyAt < 60000) return false;   // ключ щойно брали — підпис чужий
    await loadKey(); return ok();                   // Kick міг змінити ключ
  }

  // POST /kick/webhook
  function handle(req, res) {
    const end = code => { if (!res.headersSent) { res.writeHead(code); res.end(); } };
    if (!enabled || req.method !== 'POST') { req.resume(); return end(enabled ? 405 : 404); }
    const parts = []; let size = 0;
    req.on('error', () => end(400));
    req.on('data', d => { size += d.length; if (size > 262144) { end(413); req.destroy(); } else parts.push(d); });
    req.on('end', async () => {
      const raw = Buffer.concat(parts), h = req.headers;
      try { if (!await verify(h, raw)) { st.rejected++; return end(401); } }
      catch (e) { log('[KICK API] перевірка підпису: ' + e.message); return end(503); }   // ключа нема — хай Kick повторить
      end(200);
      try {
        if (h['kick-event-type'] !== EVENT) return;
        const sent = Date.parse(h['kick-event-message-timestamp']);
        if (sent && Date.now() - sent > 5 * 60000) return;      // старе повідомлення (повтор після збою) — у новий розіграш не тягнемо
        const m = JSON.parse(raw.toString('utf8')), c = byId.get(String(m.broadcaster && m.broadcaster.user_id))
          || chans.get(String(m.broadcaster && m.broadcaster.channel_slug || '').toLowerCase());
        const s = m.sender || {}, content = String(m.content || '').trim();
        if (!c || !s.username || !content) return;
        c.sub = true; c.msgs++; c.lastMsgAt = Date.now(); st.delivered++;
        onMessage(c.channel, { id: m.message_id || h['kick-event-message-id'], at: Date.parse(m.created_at) || sent || 0, username: s.username, content,
          color: (s.identity && s.identity.username_color) || '#53fc18', badges: (s.identity && s.identity.badges) || [] });
      } catch (e) { log('[KICK API] повідомлення: ' + e.message); }
    });
  }

  // ok — чат справді йде; wait — підписка є, але жодного повідомлення сайт ще не отримав; off / error
  function status(channel) {
    const c = chans.get(channel);
    if (!enabled || !c) return { state: 'off', error: null, msgs: 0 };
    const error = st.error || c.error;
    return { state: c.sub && st.delivered ? 'ok' : error ? 'error' : c.sub ? 'wait' : 'connecting', error: error || null, msgs: c.msgs, rejected: st.rejected || undefined };
  }
  if (enabled) { loadKey().catch(e => log('[KICK API] публічний ключ: ' + e.message)); check(); }
  return { enabled, handle, status, userId: channel => { const c = chans.get(channel); return c && c.userId || null; }, stop() { clearTimeout(timer); } };
}
