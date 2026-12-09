/* ══════════════════════════════════════════════════════════════
   guesses.js — «прогнози» з чату: глядач пише «!даст 15000», бот запамʼятовує.

   Навіщо окремо: сторонній віджет (трекер бонусок для OBS) показує на стрімі
   «Сколько даст <слот>?» і список ставок. Чат Kick уміє читати лише бот, тож
   віджет питає ставки тут — GET /api/guesses (див. bot.js), без пароля: у відповіді
   тільки нік і число, які й так видно всім у чаті.

   Бот НЕ знає, коли прийом відкрито: він памʼятає всі повідомлення виду
   «!слово число» за останній час, а вікно (since/until) і слово задає той, хто питає.
   Так нічого не треба синхронізувати між ботом і віджетом.

   Памʼять — лише в процесі: після рестарту книга порожня. Це прийнятно —
   модерка зберігає ставки у своїй базі, щойно прийом закрито.
   ══════════════════════════════════════════════════════════════ */

const MAX_ITEMS = 6000;                 // більше — викидаємо найстаріші
const MAX_AGE_MS = 6 * 60 * 60 * 1000;  // і все, що старше 6 годин

// «!даст 15000», «!даст 15 000», «! даст 1.5к» → слово й решта рядка
const LINE_RE = /^!\s*([^\s!]{1,24})\s+(.{1,24})$/u;

// Число так, як його пишуть у чаті: 15000 · 15 000 · 15.000 · 15,5 · 1.5к · 2м · 300$
export function parseAmount(raw) {
  const s = String(raw ?? '').toLowerCase()
    .replace(/[\s _']/g, '')
    .replace(/[$₽€₴]|руб\.?|грн\.?|usd|rub|uah|eur/g, '');
  const m = s.match(/^([\d.,]+)(кк|kk|к|k|млн|м|m)?$/u);
  if (!m) return null;
  const mul = !m[2] ? 1 : (m[2] === 'к' || m[2] === 'k') ? 1e3 : 1e6;
  let digits = m[1];
  // 15.000 або 15,000,000 — це розділювачі тисяч, а не дріб
  if (/^\d{1,3}([.,]\d{3})+$/.test(digits)) digits = digits.replace(/[.,]/g, '');
  else digits = digits.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(digits)) return null;
  const v = parseFloat(digits) * mul;
  if (!Number.isFinite(v) || v < 0 || v > 1e12) return null;
  return Math.round(v * 100) / 100;
}

export const normCmd = (cmd) => String(cmd ?? '').trim().toLowerCase().replace(/^!+/, '');

export function createGuessBook({ now = Date.now, max = MAX_ITEMS, maxAge = MAX_AGE_MS } = {}) {
  let items = [];   // { cmd, name, key, value, ts } у порядку надходження

  function trim() {
    const edge = now() - maxAge;
    if (items.length > max || (items.length && items[0].ts < edge)) {
      items = items.filter((x) => x.ts >= edge).slice(-max);
    }
  }

  return {
    // Повертає true, якщо повідомлення схоже на ставку і його записано.
    note(username, content) {
      const m = LINE_RE.exec(String(content ?? '').trim());
      if (!m || !username) return false;
      const value = parseAmount(m[2]);
      if (value == null) return false;
      const name = String(username);
      items.push({ cmd: m[1].toLowerCase(), name, key: name.toLowerCase(), value, ts: now() });
      trim();
      return true;
    },

    // Ставки за словом у вікні [since, until]. Від кожного глядача — лише перша.
    list({ cmd, since = 0, until = Infinity, limit = 2000 } = {}) {
      const want = normCmd(cmd);
      const seen = new Set();
      const out = [];
      for (const x of items) {
        if (x.ts < since || x.ts > until || (want && x.cmd !== want) || seen.has(x.key)) continue;
        seen.add(x.key);
        out.push({ name: x.name, value: x.value, ts: x.ts });
        if (out.length >= limit) break;
      }
      return out;
    },

    get size() { return items.length; },
  };
}
