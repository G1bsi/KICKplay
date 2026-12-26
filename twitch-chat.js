// Чат Twitch для мультистріму: повідомлення йдуть у ту саму обробку, що й Kick (реєстрація, відповідь переможця, коди /play і Egg Guys).
// Читаємо анонімно (гість justinfanNNNN) через офіційний IRC-шлюз Twitch по WebSocket — без ключів, входу й квот.
// Канал можна міняти на льоту (поле в панелі): setChannel('нік') / setChannel('') — відключитись.
import WebSocket from 'ws';

const URL = 'wss://irc-ws.chat.twitch.tv:443';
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

export function createTwitchChat({ channel, onMessage, log = console.log }) {
  const st = { channel: normChan(channel), state: 'idle', msgs: 0, lastMsgAt: 0, error: null };
  let ws = null, retry = 0, timer = null, pingT = null, stopped = false;

  function connect() {
    clearTimeout(timer);
    if (stopped || !st.channel) { st.state = st.channel ? 'idle' : 'off'; return; }
    st.state = 'connecting';
    const sock = ws = new WebSocket(URL);
    sock.on('open', () => {
      sock.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      sock.send('PASS SCHMOOPIIE');
      sock.send('NICK justinfan' + (10000 + Math.floor(Math.random() * 80000)));
      sock.send('JOIN #' + st.channel);
      clearInterval(pingT); pingT = setInterval(() => { try { sock.send('PING :kickplay'); } catch (e) {} }, 240000);
    });
    sock.on('message', buf => {
      for (const line of String(buf).split('\r\n')) {
        if (!line) continue;
        const m = parseLine(line);
        if (sock === ws && m.tags['room-id'] && /^\d+$/.test(m.tags['room-id'])) st.roomId = m.tags['room-id'];   // числовий id каналу — за ним шукаємо смайли 7TV
        if (m.cmd === 'PING') { sock.send('PONG :' + (m.text || 'tmi.twitch.tv')); continue; }
        if (m.cmd === 'JOIN' && sock === ws) { if (st.state !== 'live') log(`[TW] Чат Twitch #${st.channel}: подключено`); st.state = 'live'; st.error = null; retry = 0; continue; }
        if (m.cmd === 'NOTICE' && /improperly formatted|login authentication failed/i.test(m.text)) { st.error = m.text; continue; }
        if (m.cmd === 'RECONNECT') { try { sock.close(); } catch (e) {} continue; }
        if (m.cmd !== 'PRIVMSG' || !m.text) continue;
        const login = m.prefix.split('!')[0];
        const name = m.tags['display-name'] && /^[\w]+$/.test(m.tags['display-name']) ? m.tags['display-name'] : login;   // ієрогліфи в display-name — беремо логін
        const badges = String(m.tags.badges || '').split(',').filter(Boolean).map(b => b.split('/')[0]);
        st.msgs++; st.lastMsgAt = Date.now();
        try {
          onMessage({ name, login, text: m.text.replace(/^\u0001ACTION (.*)\u0001$/, '$1').trim(), color: m.tags.color || '',
            owner: badges.includes('broadcaster'), mod: badges.includes('moderator'), vip: badges.includes('vip'),
            sub: badges.includes('subscriber') || badges.includes('founder') });
        } catch (e) { log('[TW] помилка обробки:', e.message); }
      }
    });
    const down = () => {
      clearInterval(pingT);
      if (sock !== ws) return;   // старе з'єднання після зміни каналу
      ws = null;
      if (stopped || !st.channel) { st.state = 'off'; return; }
      st.state = 'reconnecting';
      const wait = Math.min(30000, 1000 * 2 ** Math.min(retry++, 5));
      timer = setTimeout(connect, wait);
    };
    sock.on('close', down);
    sock.on('error', e => { st.error = e.message; });
  }

  connect();
  return {
    roomId: () => st.roomId || null,
    status: () => ({ channel: st.channel, state: st.state, msgs: st.msgs, lastMsgAgo: st.lastMsgAt ? Math.round((Date.now() - st.lastMsgAt) / 1000) : null, error: st.error }),
    setChannel(c) {
      const n = normChan(c);
      if (n === st.channel && ws) return st.channel;
      st.channel = n; st.msgs = 0; st.lastMsgAt = 0; st.error = null; st.roomId = null; retry = 0;
      const old = ws; ws = null; if (old) try { old.close(); } catch (e) {}
      connect();
      return st.channel;
    },
    stop() { stopped = true; clearTimeout(timer); clearInterval(pingT); if (ws) try { ws.close(); } catch (e) {} },
  };
}
export { normChan as normTwitchChannel };
