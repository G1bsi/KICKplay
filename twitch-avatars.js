// Аватарки глядачів Twitch через ОФІЦІЙНИЙ API (Helix, GET /users): до 100 ніків за один запит.
// Потрібні TWITCH_CLIENT_ID і TWITCH_CLIENT_SECRET (застосунок на dev.twitch.tv/console) — лише змінними на Render.
// Без ключів модуль вимкнений: нікуди не ходить, панель показує літеру. Секрет і токен у логи й у status() не потрапляють.
const LOGIN = /^[a-z0-9_]{1,25}$/;
const PIC = /^https:\/\/static-cdn\.jtvnw\.net\//;   // сервер переадресовує браузер лише сюди
const API = 'https://api.twitch.tv/helix/users', TOKEN = 'https://id.twitch.tv/oauth2/token';

// onResult(нік, адреса|null, відомо): відомо = false — Twitch не відповів (це не «немає картинки», довго не памʼятати)
export function createTwitchAvatars({ clientId, clientSecret, onResult, log = console.log }) {
  const on = !!(clientId && clientSecret), st = { ok: 0, fail: 0 };
  const queue = new Set(), busy = new Set();   // чекають запиту / саме запитуються
  let tok = null, tokExp = 0, timer = null, running = false, until = 0, dead = false, said = '';
  const say = m => { if (m !== said) { said = m; log('[TW-AVA] ' + m); } };   // та сама біда — один рядок у логах, а не тисяча

  // dead — чекати нема чого (ключі не прийнято, Twitch лежить): черзі одразу кажемо «невідомо»; інакше (429) вона дочекається
  function pause(ms, why, isDead) {
    until = Date.now() + ms; dead = isDead; say(why);
    if (isDead) { const all = [...queue]; queue.clear(); for (const l of all) onResult(l, null, false); }
  }
  async function http(url, opts = {}) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
    try { const r = await fetch(url, { ...opts, signal: ac.signal }), text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* не JSON */ } return { status: r.status, h: r.headers, j }; }
    catch { return { status: 0, h: new Headers(), j: null }; }   // текст помилки не показуємо: у ньому може бути адреса запиту
    finally { clearTimeout(t); }
  }
  async function token() {
    if (tok && Date.now() < tokExp) return true;
    const r = await http(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials' }) });
    if (r.status === 200 && r.j && r.j.access_token) { tok = r.j.access_token; tokExp = Date.now() + Math.max(60, (Number(r.j.expires_in) || 3600) - 300) * 1000; return true; }
    st.fail++;
    if (r.status >= 400 && r.status < 500 && r.status !== 429) pause(10 * 60000, 'Twitch не прийняв ключі (HTTP ' + r.status + ') — перевір TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET; повтор за 10 хв', true);
    else pause(30000, 'вхід у Twitch не вдався (' + (r.status ? 'HTTP ' + r.status : 'немає звʼязку') + ') — повтор за 30 с', true);
    return false;
  }
  const get = list => http(API + '?' + list.map(l => 'login=' + l).join('&'), { headers: { 'Client-Id': clientId, Authorization: 'Bearer ' + tok } });
  // скільки чекати до скидання ліміту (заголовок Ratelimit-Reset — секунди епохи)
  const resetMs = h => { const s = Number(h.get('ratelimit-reset')); return Math.min(60000, Math.max(1000, s ? s * 1000 - Date.now() : 5000)); };

  async function batch(list) {
    const done = known => { for (const l of list) onResult(l, null, known); };
    if (!await token()) return done(false);
    let r = await get(list);
    if (r.status === 401) { tok = null; if (!await token()) return done(false); r = await get(list); }   // токен відкликали або він застарів — беремо новий один раз
    if (r.status === 200 && r.j && Array.isArray(r.j.data)) {
      st.ok++; said = '';
      const by = new Map(r.j.data.map(u => [String(u && u.login || '').toLowerCase(), u && u.profile_image_url]));
      for (const l of list) { const u = by.get(l); onResult(l, typeof u === 'string' && PIC.test(u) ? u : null, true); }
      if (r.h.get('ratelimit-remaining') === '0') { until = Date.now() + resetMs(r.h); dead = false; }
      return;
    }
    if (r.status === 400) {   // один нік, якого Twitch не приймає, валить увесь запит — ділимо навпіл, поки не знайдемо його
      if (list.length === 1) return done(true);
      const m = list.length >> 1; await batch(list.slice(0, m));
      if (Date.now() < until) { if (dead) for (const l of list.slice(m)) onResult(l, null, false); else for (const l of list.slice(m)) queue.add(l); return; }
      return batch(list.slice(m));
    }
    st.fail++;
    if (r.status === 429) { for (const l of list) queue.add(l); const ms = resetMs(r.h); pause(ms, 'ліміт запитів Twitch — чекаю ' + Math.ceil(ms / 1000) + ' с', false); return; }
    if (r.status === 401) { tok = null; pause(10 * 60000, 'Twitch відхиляє токен — перевір ключі; повтор за 10 хв', true); }
    else pause(30000, 'Twitch не віддав аватарки (' + (r.status ? 'HTTP ' + r.status : 'немає звʼязку') + ') — повтор за 30 с', true);
    done(false);
  }
  async function run() {
    timer = null; if (running) return; running = true;
    try {
      while (queue.size && Date.now() >= until) {
        const list = [...queue].slice(0, 100); for (const l of list) { queue.delete(l); busy.add(l); }
        try { await batch(list); } catch { st.fail++; for (const l of list) onResult(l, null, false); }
        for (const l of list) busy.delete(l);
      }
    } finally { running = false; if (queue.size) plan(until - Date.now()); }
  }
  // кілька сотень мс збираємо ніки разом: реєстрація йде пачками, і сотня новачків — це один запит
  function plan(ms) { if (!timer && !running) timer = setTimeout(run, Math.max(250, ms)); }

  return {
    // true — відповідь прийде в onResult; false — питати нема сенсу (без ключів, не нік Twitch, Twitch поки недоступний)
    want(login) {
      if (!on || !LOGIN.test(login) || (dead && Date.now() < until)) return false;
      if (busy.has(login) || queue.has(login)) return true;
      if (queue.size >= 20000) return false;
      queue.add(login); plan(until - Date.now()); return true;
    },
    status: () => ({ on, ok: st.ok, fail: st.fail }),
  };
}
