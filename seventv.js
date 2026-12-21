// Смайли 7TV для чату панелі: загальний набір + набір каналу (Kick або Twitch).
// Відкритий API 7tv.io, без ключів. Відповіді тримаємо в пам'яті: набір каналу — 10 хв, загальний — годину;
// якщо 7TV не відповідає — віддаємо попередній набір (або порожній) і пробуємо знову за хвилину.
const API = 'https://7tv.io/v3';
const ID_RE = /^[0-9A-Za-z]{20,32}$/;   // id смайла: старі — 24 hex, нові — 26 знаків

export function createSevenTv({ log = () => {}, fetchImpl = fetch } = {}) {
  const cache = new Map();   // ключ → { at, ttl, list, wait }

  async function load(path) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetchImpl(API + path, { headers: { Accept: 'application/json' }, signal: ctl.signal });
      if (r.status === 404) return [];   // каналу в 7TV немає — це не помилка
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(), set = j && (j.emote_set || j), out = [];
      for (const e of (set && set.emotes) || []) {
        const id = e && (e.id || (e.data && e.data.id)), name = e && e.name;
        if (!ID_RE.test(String(id)) || typeof name !== 'string' || !name || name.length > 60 || /\s/.test(name)) continue;
        out.push([name, id, e.data && (e.data.flags & 256) ? 1 : 0]);   // 256 — смайл-накладка (малюється поверх попереднього)
      }
      return out;
    } finally { clearTimeout(t); }
  }

  function get(key, path, ttl) {
    const now = Date.now(), c = cache.get(key) || { at: 0, ttl: 0, list: [], wait: null };
    cache.set(key, c);
    if (now - c.at < c.ttl) return Promise.resolve(c.list);
    if (!c.wait) {
      c.wait = load(path)
        .then(list => { c.list = list; c.at = Date.now(); c.ttl = ttl; return list; },
          e => { log('[7TV] ' + key + ': ' + e.message); c.at = Date.now(); c.ttl = 60000; return c.list; })
        .finally(() => { c.wait = null; });
    }
    return c.wait;
  }

  // { kick: id користувача Kick, twitch: id каналу Twitch } → { e: { назва: id }, zw: [назви накладок] }
  async function emotes({ kick, twitch } = {}) {
    const jobs = [get('global', '/emote-sets/global', 3600000)];
    if (twitch && /^\d+$/.test(String(twitch))) jobs.push(get('twitch:' + twitch, '/users/twitch/' + twitch, 600000));
    if (kick && /^\d+$/.test(String(kick))) jobs.push(get('kick:' + kick, '/users/kick/' + kick, 600000));
    const e = {}, zw = new Set();
    for (const list of await Promise.all(jobs)) {   // далі в списку — важливіше: набір каналу перекриває загальний
      for (const [name, id, z] of list) { e[name] = id; if (z) zw.add(name); else zw.delete(name); }
    }
    return { e, zw: [...zw] };
  }

  return { emotes };
}
