// Чат Twitch для мультистріму: повідомлення йдуть у ту саму обробку, що й Kick (реєстрація, відповідь переможця, коди /play і Egg Guys).
// Читаємо анонімно (гість justinfanNNNN) через офіційний IRC-шлюз Twitch по WebSocket — без ключів, входу й квот.
// Канал можна міняти на льоту (поле в панелі): setChannel('нік') / setChannel('') — відключитись.
import WebSocket from 'ws';

// Два незалежні з'єднання на канал: одне обірвалось чи недоотримало — рядок прийде з другого; повтори відсіюємо за id повідомлення.
// status().peak — найбільше повідомлень за секунду, cmp / miss — скільки звірено й скільки з них не побачило кожне з'єднання (чи губить Twitch).
const URL = 'wss://irc-ws.chat.twitch.tv:443', LINKS = 2, GEN = 10000;
const normChan = s => String(s || '').trim().replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '').replace(/^[@#]/, '').split(/[/?#\s]/)[0].toLowerCase().replace(/[^a-z0-9_]/g, '');

// «@badge-info=;badges=subscriber/6,premium/1;color=#FF0000;display-name=Vasya;… :vasya!vasya@vasya.tmi.twitch.tv PRIVMSG #chan :текст»
function parseLine(line) {
  let tags = {}, rest = line;
  if (rest[0] === '@') {
    const sp = rest.indexOf(' ');
    for (const kv of rest.slice(1, sp).split(';')) { const i = kv.indexOf('='); tags[kv.slice(0, i)] = kv.slice(i + 1).replace(/\\s/g, ' ').replace(/\\:/g, ';').replace(/\\\\/g, '\\'); }
    rest = rest.slice(sp + 1);
  }
  let prefix = '';
  if (rest[0] === ':') { const sp = rest.indexOf(' '); prefix = rest.slice(1, sp); rest = rest.slice(sp + 1); }
  const ti = rest.indexOf(' :');
  const head = (ti >= 0 ? rest.slice(0, ti) : rest).split(' '), text = ti >= 0 ? rest.slice(ti + 2) : '';
  return { tags, prefix, cmd: head[0], params: head.slice(1), text };
}

export function createTwitchChat({ channel, onMessage, log = console.log, url = URL, links = LINKS, gen = GEN }) {
  const st = { channel: normChan(channel), state: 'idle', msgs: 0, lastMsgAt: 0, error: null, peak: 0, cmp: 0, miss: Array(links).fill(0) };
  const L = Array.from({ length: links }, (_, i) => ({ i, ws: null, retry: 0, timer: null, pingT: null, live: 0 }));
  let stopped = false, now = new Map(), old = new Map(), nowAt = Date.now(), oldAt = nowAt, sec = 0, secN = 0;
  const anyLive = () => L.some(l => l.live);
  const forget = () => { now = new Map(); old = new Map(); nowAt = oldAt = Date.now(); st.peak = st.cmp = 0; st.miss.fill(0); };
  // true — це повідомлення вже було з іншого з'єднання
  function seen(id, i) {
    if (!id) return i > 0;   // без id звірити нічим — беремо лише з першого
    const t = Date.now();
    if (t - nowAt > gen) {
      if (L.every(l => l.live && l.live < oldAt - 1000)) for (const m of old.values()) { st.cmp++; for (let k = 0; k < links; k++) if (!(m >> k & 1)) st.miss[k]++; }   // лише коли обидва весь час були на зв'язку
      old = now; oldAt = nowAt; now = new Map(); nowAt = t;
    }
    const g = old.has(id) ? old : now, m = g.get(id) || 0; g.set(id, m | 1 << i); return m > 0;
  }

  function connect(l) {
    clearTimeout(l.timer);
    if (stopped || !st.channel) { st.state = st.channel ? 'idle' : 'off'; return; }
    if (!anyLive()) st.state = 'connecting';
    const sock = l.ws = new WebSocket(url);
    sock.on('open', () => {
      sock.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      sock.send('PASS SCHMOOPIIE');
      sock.send('NICK justinfan' + (10000 + Math.floor(Math.random() * 80000)));
      sock.send('JOIN #' + st.channel);
      clearInterval(l.pingT); l.pingT = setInterval(() => { try { sock.send('PING :kickplay'); } catch (e) {} }, 240000);
    });
    sock.on('message', buf => {
      for (const line of String(buf).split('\r\n')) {
        if (!line) continue;
        const m = parseLine(line);
        if (sock === l.ws && m.tags['room-id'] && /^\d+$/.test(m.tags['room-id'])) st.roomId = m.tags['room-id'];   // числовий id каналу — за ним шукаємо смайли 7TV
        if (m.cmd === 'PING') { sock.send('PONG :' + (m.text || 'tmi.twitch.tv')); continue; }
        if (m.cmd === 'JOIN' && sock === l.ws) { l.live = l.live || Date.now(); l.retry = 0; if (st.state !== 'live') log(`[TW] Чат Twitch #${st.channel}: подключено`); st.state = 'live'; st.error = null; continue; }
        if (m.cmd === 'NOTICE' && /improperly formatted|login authentication failed/i.test(m.text)) { st.error = m.text; continue; }
        if (m.cmd === 'RECONNECT') { try { sock.close(); } catch (e) {} continue; }
        if (m.cmd !== 'PRIVMSG' || !m.text || sock !== l.ws || seen(m.tags.id, l.i)) continue;
        const login = m.prefix.split('!')[0];
        const name = m.tags['display-name'] && /^[\w]+$/.test(m.tags['display-name']) ? m.tags['display-name'] : login;   // ієрогліфи в display-name — беремо логін
        const badges = String(m.tags.badges || '').split(',').filter(Boolean).map(b => b.split('/')[0]);
        st.msgs++; st.lastMsgAt = Date.now(); { const s = Math.floor(st.lastMsgAt / 1000); if (s !== sec) { sec = s; secN = 0; } if (++secN > st.peak) st.peak = secN; }
        try {
          onMessage({ name, login, text: m.text.replace(/^\u0001ACTION (.*)\u0001$/, '$1').trim(), at: +m.tags['tmi-sent-ts'] || 0, color: m.tags.color || '',
            owner: badges.includes('broadcaster'), mod: badges.includes('moderator'), vip: badges.includes('vip'),
            sub: badges.includes('subscriber') || badges.includes('founder') });
        } catch (e) { log('[TW] помилка обробки:', e.message); }
      }
    });
    const down = () => {
      if (sock !== l.ws) return;   // старе з'єднання після зміни каналу
      clearInterval(l.pingT); l.ws = null; l.live = 0;
      if (stopped || !st.channel) { st.state = 'off'; return; }
      if (!anyLive()) st.state = 'reconnecting';
      const wait = Math.min(30000, 1000 * 2 ** Math.min(l.retry++, 5));
      l.timer = setTimeout(connect, wait, l);
    };
    sock.on('close', down);
    sock.on('error', e => { st.error = e.message; });
  }

  const all = () => L.forEach(connect);
  all();
  return {
    roomId: () => st.roomId || null,
    status: () => ({ channel: st.channel, state: st.state, msgs: st.msgs, lastMsgAgo: st.lastMsgAt ? Math.round((Date.now() - st.lastMsgAt) / 1000) : null, error: st.error, links: L.filter(l => l.live).length, peak: st.peak, cmp: st.cmp, miss: [...st.miss] }),
    setChannel(c) {
      const n = normChan(c);
      if (n === st.channel && L.some(l => l.ws)) return st.channel;
      st.channel = n; st.msgs = 0; st.lastMsgAt = 0; st.error = null; st.roomId = null; forget();
      for (const l of L) { const w = l.ws; clearInterval(l.pingT); l.ws = null; l.live = 0; l.retry = 0; if (w) try { w.close(); } catch (e) {} }
      all();
      return st.channel;
    },
    stop() { stopped = true; for (const l of L) { clearTimeout(l.timer); clearInterval(l.pingT); if (l.ws) try { l.ws.close(); } catch (e) {} } },
  };
}
export { normChan as normTwitchChannel };
