/* view/link.js — зв'язок сторінки гравця з сервером: адреси файлів, сокет, годинник сервера. Без DOM і three: ті самі функції ганяють перевірки в node.
   asset('data/map.bin')   повна адреса з версією (одна стала на всі важкі файли; на localhost без версії, щоб правки було видно одразу)
   createLink              сокет: сам перепідключається, помічає «мертве» з'єднання, на локалці вміє вдавати поганий зв'язок (lag, jit, spike, мс)
   createClock             час сервера: медіана найшвидших відповідей на ping, далі лише повільний дрейф, без стрибків
   Обидві перевірено в гонці (public/gp/pilot-net.js), тут — без машин і траси. */
/* WIRE — версія мови сервера, та сама, що VER у core/wire.js (сам файл легкій сторінці ні до чого); збіг стереже tools/br3_test_view.mjs net */
const L0 = typeof location === 'undefined' ? null : location;
export const LOCAL = !L0 || /^(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)$/.test(L0.hostname), VER = '20261226s', WIRE = 3, ASSET_BASE = '/assets/br3/';
export const asset = p => (p[0] === '/' ? p : ASSET_BASE + p) + (LOCAL ? '' : (p.includes('?') ? '&v=' : '?v=') + VER);
const { min, max, abs } = Math, cl = (x, a, b) => x < a ? a : x > b ? b : x;

export function createLink({ url, hello, onJson, onBin, onUp = () => {}, lag = 0, jit = 0, spike = 0, Socket = typeof WebSocket === 'undefined' ? null : WebSocket }) {
  let ws = null, dead = false, tries = 0, timer = 0, seen = 0, born = 0, up = false; const now = () => performance.now(), stat = { in: 0, out: 0, msgs: 0 };
  // штучна затримка: черга зберігає порядок, як TCP; spike — раз на кілька секунд усе завмирає на стільки мс
  const queue = () => { const F = []; let at = 0, stall = 0, next = now() + 3000 + Math.random() * 3000; return lag || jit || spike ? f => { const t = now(); if (spike && t > next) { stall = t + spike; next = t + 4000 + Math.random() * 5000; } at = max(at, t + lag / 2 + Math.random() * jit, stall); F.push(f); setTimeout(() => F.shift()(), at - t); } : f => f(); }, out = queue(), inp = queue();
  const raw = d => { if (!up) return false; stat.out += d.byteLength ?? d.length; out(() => { if (ws && ws.readyState === 1) try { ws.send(d); } catch { /* закривається */ } }); return true; };
  function open() {
    clearTimeout(timer); if (dead || (ws && ws.readyState < 2)) return; let w; try { w = new Socket(url()); } catch { again(); return; } ws = w; w.binaryType = 'arraybuffer'; born = now();
    w.onopen = () => { if (ws !== w) return; seen = now(); up = true; onUp(true, 0); send(hello()); };
    w.onmessage = e => { const d = e.data; stat.in += typeof d === 'string' ? d.length : d.byteLength; stat.msgs++; inp(() => { if (ws !== w) return; seen = now(); tries = 0; if (typeof d === 'string') { let m; try { m = JSON.parse(d); } catch { return; } if (m && m.t === 'bye') { w.onclose = w.onmessage = w.onopen = null; try { w.close(); } catch { /* ок */ } lost(m.c); return; } onJson(m); } else onBin(d); }); };
    w.onclose = e => { if (ws === w) lost(e.code); };
  }
  function lost(code) { ws = null; up = false; if (code === 4001 || code === 4003) dead = true; onUp(false, code); if (!dead) again(); }
  function again() { clearTimeout(timer); timer = setTimeout(open, min(3000, 200 * 1.8 ** tries++) * (.8 + Math.random() * .4)); }
  function drop() { const w = ws; if (!w) return; w.onclose = w.onmessage = w.onopen = null; try { w.close(); } catch { /* ок */ } lost(0); }
  // раз на секунду: на кожен ping є відповідь, тож довга тиша — мертве з'єднання (телефон перейшов з Wi-Fi на мобільну мережу)
  const check = (lim = 4500) => { if (!ws) return; if (up ? now() - seen > lim : now() - born > 7000) drop(); };
  const send = o => raw(JSON.stringify(o)), wake = () => { tries = 0; if (!ws) open(); else check(2500); };
  return { open, send, bin: raw, check, wake, drop, stat, revive() { dead = false; tries = 0; open(); }, close() { dead = true; clearTimeout(timer); if (ws) try { ws.close(); } catch { /* ок */ } },
    get up() { return up; }, get dead() { return dead; }, get quiet() { return up ? now() - seen : now() - born; } };
}

export function createClock(now = () => performance.now()) {
  const Q = []; let off = 0, goal = 0, ok = false, at = 0, rtt = 0, jit = 0, calm = false, jumps = 0;
  const mid = a => { a.sort((p, q) => p - q); const m = a.length >> 1; return a.length & 1 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const pull = t => { const dt = cl(t - at, 0, 1000); if (t > at) at = t; const m = dt * .004; off += cl(goal - off, -m, m); };   // повзе не швидше за 4 мс на секунду
  return {
    // c — наш час відправлення, s — час сервера. Найшвидші відповіді найточніші: черги немає ні туди, ні назад
    pong(c, s) { const t = now(), r = t - c; if (!(r >= 0 && r < 9000)) return; Q.push({ r, o: s + r / 2 - t }); if (Q.length > 20) Q.shift(); const last = Q.slice(-8).map(q => q.r); jit = Math.max(...last) - Math.min(...last); rtt = mid(last.slice(-5)); pull(t);
      goal = mid(Q.slice().sort((p, q) => p.r - q.r).slice(0, max(1, Math.ceil(Q.length * .4))).map(q => q.o)); if (!ok || !calm || abs(goal - off) > 90) { if (ok && calm) jumps++; off = goal; at = t; } ok = true; },
    get(t = now()) { pull(t); return t + off; },
    calm(b) { calm = b; },                         // граємо — жодних стрибків; чекаємо — одразу точний час
    reset() { Q.length = 0; ok = false; }, get ok() { return ok; }, get rtt() { return rtt; }, get jit() { return jit; }, get err() { return goal - off; }, get jumps() { return jumps; }, get n() { return Q.length; } };
}
