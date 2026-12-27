// «Угадайка»: стрімер загадує слово або число, перемагає перший у чаті, хто його написав. «Рисунок» — те саме слово, але його малює ШІ, лінія за лінією. Одна гра на стрімера, усе рахує сервер:
// відповідь у браузер не потрапляє, доки гру не закінчено (панель видно на стрімі, та й сторінку можна відкрити в інспекторі).
// Панель: public/guess/guess.js. Події — { type: 'guess', g: стан, feed: [нові спроби] } через той самий потік, що й чат панелі.
import crypto from 'crypto';

const COOL = 3000;            // одна спроба від людини раз на 3 с: інакше число вгадує той, хто швидше сипле повідомленнями
const WAIT_YT = 8000;         // YouTube віддає чат пачками раз на 2,5–6 с: стільько чекаємо, чи не відповіли там раніше
const WAIT = 700;             // Kick може прийти двома шляхами трохи не в тому порядку
const DRAW = 45000;           // за скільки часу з'являється весь малюнок
const FLUSH = 200, FEED = 14; // спроби на екран — пачкою; у великому чаті показуємо лише останні з пачки

const LET = /[\p{L}\p{N}]/u;
// повідомлення → чистий текст: без невидимих знаків (Twitch додає їх до повторів), «!» на початку, розділових у кінці, «ё» = «е»
export const clean = s => String(s || '').normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/[\u200b-\u200f\u2060\ufeff\u{e0000}-\u{e007f}]/gu, '').replace(/[−–—]/g, '-')
  .trim().replace(/^[!#"'«(]+/, '').replace(/[.,!?…"'»)]+$/, '').replace(/\s+/g, ' ').trim();
const letters = s => [...clean(s)].filter(c => LET.test(c)).join('');
const number = s => { const t = clean(s).replace(/[\s_]/g, ''); return /^[+-]?\d{1,9}$/.test(t) ? +t : null; };

// перевірка того, що ввів стрімер; повертає { err } або готове завдання
export function task(o) {
  if (o.kind === 'num') {
    const lo = number(o.lo), hi = number(o.hi), a = number(o.answer);
    if (lo === null || hi === null) return { err: 'Укажите диапазон: два целых числа' };
    if (hi - lo < 1) return { err: 'Второе число диапазона должно быть больше первого' };
    if (a === null) return { err: 'Загадайте целое число' };
    if (a < lo || a > hi) return { err: 'Загаданное число не входит в диапазон' };
    return { kind: 'num', answer: String(a), key: a, lo, hi };
  }
  const answer = String(o.answer || '').normalize('NFC').replace(/\s+/g, ' ').trim(), key = letters(answer);
  if (key.length < 2) return { err: 'Загадайте слово хотя бы из двух букв' };
  if (answer.length > 32) return { err: 'Слишком длинно: до 32 знаков' };
  return { kind: o.kind === 'pic' ? 'pic' : 'word', answer, key };
}

/* emit(подія) — у панель; ytOn() — чи читається зараз чат YouTube; onWin(переможець); hints(слово) → Promise<[підказки]> або null, якщо ШІ не підключено; draw(слово) → Promise<[лінії]> */
export function createGuess({ emit, ytOn = () => false, onWin = () => {}, hints = null, draw = null, now = Date.now }) {
  let g = null, feed = [], flushT = null, endT = null, drawT = null;

  // full — разом з уже намальованим (для сторінки, що щойно відкрилась); у подіях ідуть лише нові лінії
  function view(full) {
    if (!g) return null;
    const done = g.phase === 'done', v = { id: g.id, kind: g.kind, phase: g.phase, n: g.n, people: g.last.size, hints: g.shown, more: g.queue.length, ai: g.ai, wait: g.phase === 'check' ? Math.max(0, g.till - now()) : 0, only: g.only, winner: g.winner, sec: Math.round(((g.endAt || now()) - g.at0) / 1000) };
    if (g.kind === 'num') Object.assign(v, { lo: g.lo, hi: g.hi, a: g.a, b: g.b, can: g.b - g.a > 4 });
    else { v.mask = [...g.answer].map((c, i) => !LET.test(c) ? c : done || g.open.has(i) ? c.toUpperCase() : ''); v.can = hidden().length > 1; }
    if (done) v.answer = g.answer;
    if (g.kind === 'pic') { v.lines = g.lines; v.step = g.step; if (full) v.pic = g.pic.slice(0, g.lines); }
    return v;
  }
  const hidden = () => [...g.answer].map((c, i) => i).filter(i => LET.test([...g.answer][i]) && !g.open.has(i));
  function send() { clearTimeout(flushT); flushT = null; const f = feed.slice(-FEED); feed = []; const e = { type: 'guess', g: view(), feed: f }; if (g && g.kind === 'pic' && g.lines > g.sent) { e.pic = g.pic.slice(g.sent, g.lines); g.sent = g.lines; } emit(e); }
  const soon = () => { if (!flushT) flushT = setTimeout(send, FLUSH); };

  function start(o) {
    const t = task(o); if (t.err) return t; if (t.kind === 'pic' && !draw) return { err: 'ИИ не подключён, рисовать некому' };
    clearTimeout(endT); clearInterval(drawT); feed = [];
    const me = g = { ...t, id: crypto.randomBytes(5).toString('hex'), phase: 'play', at0: now(), endAt: 0, n: 0, last: new Map(), cand: [], till: 0, winner: null, only: o.only === 'yt' || o.only === 'main' ? o.only : null, a: t.lo, b: t.hi, open: new Set(), shown: [], queue: [], ai: 'off', pic: [], lines: 0, sent: 0, step: 0 };
    const own = String(o.hint || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (own) g.shown.push(own);
    if (g.kind === 'word' && o.ai && hints) {
      g.ai = 'wait';
      hints(g.answer).then(l => { if (g !== me) return; me.queue = l; me.ai = l.length ? 'ok' : 'fail'; }, () => { if (g === me) me.ai = 'fail'; }).then(() => { if (g === me && me.phase !== 'done') send(); });
    }
    // малюнок: доки ШІ думає (10–30 с), спроби не приймаємо; далі відкриваємо лінію за лінією
    if (g.kind === 'pic') {
      g.phase = 'prep';
      draw(g.answer).then(l => l, () => []).then(l => {
        if (g !== me) return;
        if (l.length < 5) { g = null; return emit({ type: 'guess', g: null, feed: [], fail: me.id, err: 'ИИ не смог это нарисовать. Попробуй другое слово' }); }
        me.pic = l; me.step = Math.round(Math.max(350, Math.min(2500, DRAW / l.length))); me.phase = 'play'; me.at0 = now(); me.lines = 1; send();
        drawT = setInterval(() => { if (g !== me || me.phase === 'done' || me.lines >= me.pic.length) return clearInterval(drawT); me.lines++; send(); }, me.step);
      });
    }
    send(); return { ok: true, g: view() };
  }
  // text — наступна підказка ШІ; open — відкрити літеру або звузити діапазон удвічі
  function hint(what) {
    if (!g || g.phase !== 'play') return false;
    if (what === 'text') { if (!g.queue.length) return false; g.shown.push(g.queue.shift()); }
    else if (g.kind !== 'num') { const h = hidden(); if (h.length < 2) return false; g.open.add(h[crypto.randomInt(h.length)]); }
    else {
      const w = Math.ceil((g.b - g.a + 1) / 2); if (g.b - g.a <= 4) return false;
      const from = Math.max(g.a, g.key - w + 1), to = Math.min(g.key, g.b - w + 1); g.a = from + crypto.randomInt(to - from + 1); g.b = g.a + w - 1;   // де саме число всередині — випадково
    }
    send(); return true;
  }
  function finish(w) { clearTimeout(endT); clearInterval(drawT); g.phase = 'done'; g.lines = g.pic.length; g.endAt = now(); g.winner = w ? { nick: w.nick, plat: w.plat } : null; if (w) onWin(w); send(); }
  function stop() { if (g && g.phase === 'play') finish(null); }                              // «Показать ответ» — без переможця
  function close() { clearTimeout(endT); clearInterval(drawT); clearTimeout(flushT); flushT = null; g = null; feed = []; emit({ type: 'guess', g: null, feed: [] }); }

  // повідомлення з чату; at — коли його написано (за годинником платформи), avatar — картинка YouTube
  function chat({ nick, plat, text, at, avatar }) {
    if (!g || g.phase === 'done' || g.phase === 'prep' || g.only && (g.only === 'yt') !== (plat === 'youtube')) return;
    const t = now(), when = at > t - 30000 && at < t ? at : t; if (when < g.at0 - 1500) return;   // написане до старту не рахується (1,5 с — різниця годинників; Kick дає час без часток секунди)
    let val, ok;
    if (g.kind === 'num') { val = number(text); if (val === null || val < g.lo || val > g.hi) return; ok = val === g.key; }
    else { if (/[[\]]/.test(text)) return; const w = letters(text); if (w.length !== g.key.length) return; val = clean(text); ok = w === g.key; }   // рахуються лише слова тієї ж довжини — решта просто розмова
    const id = plat + ':' + nick.toLowerCase(), mark = plat === 'youtube' ? when : t, was = g.last.get(id);
    if (was !== undefined && Math.abs(mark - was) < COOL) return;
    g.last.set(id, mark); g.n++;
    if (ok) {
      g.cand.push({ nick, plat, at: when, avatar });
      if (g.phase === 'play') { const ms = ytOn() && plat !== 'youtube' && g.only !== 'main' ? WAIT_YT : WAIT; g.phase = 'check'; g.till = t + ms; endT = setTimeout(() => finish(g.cand.reduce((a, b) => b.at < a.at ? b : a)), ms); send(); }
      return;
    }
    if (g.phase === 'play') { feed.push({ nick, plat, text: g.kind === 'num' ? String(val) : val.slice(0, 40) }); soon(); }
  }
  return { start, hint, stop, close, chat, view, isOpen: () => !!g && g.phase !== 'done' };
}
