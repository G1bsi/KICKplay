/* ══════════════════════════════════════════════════════════════
   tv/tools.js — пульт стрімера під час бою. Плаский рядок унизу: з'являється від руху миші, сам ховається (глядачі бачать цю сторінку), H ховає його зовсім.
   const T = createTools({ root, on })     on = { cam(режим), next(±1), pause(), shell(), crate(), fast(), play(), stop(), nicks(), vol(0…1), sheet(), follow(id), kick(id), full(), leave() | null }
     T.set({ cam, nick, paused, phase, nicks, vol, used: { shell, crate }, mine })     показати стан;   T.show(bool)   T.poke()   T.hidden (bool, H)   T.list(рядки | null)   T.isList
   createSheet({ root, conf, on })         налаштування: один плаский аркуш на мапу й на бій; кожна зміна — on(ключ, значення)
   ══════════════════════════════════════════════════════════════ */
import { el } from './mapscreen.js';
export { FULL, CLOSE };
export const CAMS = [['auto', 'Режиссёр'], ['eyes', 'Глазами'], ['out', 'Снаружи'], ['map', 'Карта'], ['free', 'Свободная']];
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">${d}</svg>`, SND = svg('<path d="M4 9.500h3.500L12 5v14l-4.500-4.500H4z" fill="currentColor"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>'), MUTE = svg('<path d="M4 9.500h3.500L12 5v14l-4.500-4.500H4z" fill="currentColor"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>'), FULL = svg('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'), CLOSE = svg('<path d="M5 5l14 14M19 5L5 19"/>'), GEAR = svg('<path d="M3 7h9M18 7h3M3 17h3M12 17h9"/><path d="M12 4h5v6h-5zM6 14h5v6H6z" fill="currentColor" stroke="none"/>');

export function createTools({ root, on }) {
  const box = el('div', 'tl', null, root), L = el('div', 'tl-l', null, box), R = el('div', 'tl-r', null, box), cams = {}; let vis = false, off = false, dead = 0, held = false, st = {}, stopT = 0, over = false;
  const b = (p, t, title, f, c = '') => { const e = el('button', c, t, p); if (title) e.title = title; e.onclick = () => { e.blur(); f(e); poke(); }; return e; };
  const seg = el('div', 'sg', null, L); for (const [k, t] of CAMS) cams[k] = b(seg, t, '', () => on.cam(k)); const w = el('div', 'nx', null, L); b(w, '‹', 'Предыдущий (Q)', () => on.next(-1)); const nick = b(w, '', 'Все бойцы', () => on.list(), 'nk'); b(w, '›', 'Следующий (E)', () => on.next(1));
  const shell = b(R, 'Обстрел', 'Один раз за бой: выбери место на карте', () => on.shell()), crate = b(R, 'Ящик', 'Один раз за бой: выбери клетку на карте', () => on.crate()), fast = b(R, 'Сжать круг', 'Круг начнёт сжиматься сейчас', () => on.fast()), play = b(R, 'Играть самому', '', () => on.play()), pause = b(R, 'Пауза', 'Пробел', () => on.pause());
  const stop = b(R, 'Остановить', '', e => { if (performance.now() - stopT < 3000) { stopT = 0; e.textContent = 'Остановить'; e.classList.remove('sure'); on.stop(); } else { stopT = performance.now(); e.textContent = 'Точно?'; e.classList.add('sure'); setTimeout(() => { e.textContent = 'Остановить'; e.classList.remove('sure'); }, 3000); } });
  const snd = b(R, '', 'Звук (M)', () => on.mute(), 'ic'), vol = el('input', '', null, R); vol.type = 'range'; vol.min = 0; vol.max = 100; vol.setAttribute('aria-label', 'Громкость'); vol.oninput = () => { on.vol(vol.value / 100); poke(); }; const gear = b(R, '', 'Настройки', () => on.sheet(), 'ic'); gear.innerHTML = GEAR; b(R, '', 'На весь экран', () => on.full(), 'ic').innerHTML = FULL; if (on.leave) b(R, '', 'Закрыть игру', () => on.leave(), 'ic').innerHTML = CLOSE;
  box.onpointerenter = () => { over = true; }; box.onpointerleave = () => { over = false; poke(); };

  /* список бійців: клік — дивимось на нього, «убрать» — лише глядача */
  const list = el('div', 'tl-list', null, root); list.hidden = true; let sure = -1, sureAt = 0, roll = null;                       // список перебудовується з кожною смертю: прокрутка й «точно?» мають це пережити
  function fill(rows) { const y = roll ? roll.scrollTop : 0; list.textContent = ''; const h = el('header', '', null, list); el('b', '', 'Живые: ' + rows.filter(r => r.alive).length, h); b(h, '×', 'Закрыть', () => api.list(null)); const u = roll = el('div', 'u', null, list); for (const r of rows) { const e = el('div', 'p' + (r.alive ? '' : ' x') + (r.sel ? ' sel' : ''), null, u), n = b(e, r.nick, '', () => on.follow(r.id), 'n' + (r.bot ? ' bot' : '')); n.disabled = !r.alive; el('i', '', r.kills ? '' + r.kills : '', e); if (r.kick) { const mark = q => { const v = sure === r.id && performance.now() - sureAt < 3000; q.classList.toggle('sure', v); q.textContent = v ? 'точно?' : 'убрать'; if (v) setTimeout(mark, sureAt + 3020 - performance.now(), q); }; mark(b(e, '', 'Выбывает из боя сразу', q => { if (q.classList.contains('sure')) { sure = -1; mark(q); return on.kick(r.id); } sure = r.id; sureAt = performance.now(); mark(q); }, 'k')); } } u.scrollTop = y; }

  const apply = () => { const v = vis && !off && (performance.now() < dead || over || held || !list.hidden); box.classList.toggle('on', v); root.classList.toggle('tl-open', v); };
  const poke = () => { dead = performance.now() + 2600; apply(); }, timer = setInterval(apply, 300);
  const api = { el: box, get hidden() { return off; }, poke, get isList() { return !list.hidden; }, get on() { return box.classList.contains('on'); },
    toggle() { off = !off; if (off) list.hidden = true; else poke(); apply(); return off; }, show(v) { vis = v; if (!v) list.hidden = true; apply(); }, hold(v) { held = v; apply(); },
    list(rows) { if (rows) fill(rows); list.hidden = !rows; apply(); },
    set(s) { st = { ...st, ...s }; for (const k in cams) cams[k].classList.toggle('on', st.cam === k); nick.textContent = st.nick || 'Все бойцы'; pause.textContent = st.paused ? 'Продолжить' : 'Пауза'; pause.classList.toggle('on', !!st.paused); const f = st.phase === 'fight', u = st.used || {}; shell.hidden = !!u.small; crate.hidden = !!u.small; shell.disabled = !f || !!u.shell; crate.disabled = !f || !!u.crate; shell.classList.toggle('on', st.pick === 'shell'); crate.classList.toggle('on', st.pick === 'crate'); fast.disabled = !f; play.hidden = !st.mine; pause.disabled = !/drop|fight|paused/.test(st.phase); stop.hidden = !/drop|fight|paused/.test(st.phase); snd.innerHTML = st.vol > 0 ? SND : MUTE; if (document.activeElement !== vol) vol.value = Math.round((st.vol || 0) * 100); vol.style.setProperty('--v', vol.value + '%'); },
    dispose() { clearInterval(timer); box.remove(); list.remove(); } };
  return api;
}

const ROWS = [
  ['bots', 'Боты на карте', 'С никами участников розыгрыша, пока сами они не зашли', [[0, 'Нет'], [30, '30'], [60, '60'], [100, '100']]],
  ['timer', 'Таймер начала', 'От «Финала» до боя', [[0, 'Нет'], [60, '1 мин'], [120, '2 мин'], [180, '3 мин']]],
  ['auto', 'Когда все зашли', '', [[false, 'Жду кнопку'], [true, 'Начинать']]],
  ['tempo', 'Темп боя', '', [[.8, 'Быстрый'], [1, 'Обычный'], [1.2, 'Долгий']]],
  ['events', 'Обстрел и ящики', 'Голосует весь чат', [[true, 'Да'], [false, 'Нет']]],
  ['nicks', 'Ники', '', [['shot', 'Кто в кадре'], ['all', 'Все']]],
  ['webcam', 'Место под вебкамеру', 'Графика обходит этот угол', [['', 'Нет'], ['tl', '↖'], ['tr', '↗'], ['bl', '↙'], ['br', '↘']]],
  ['quality', 'Графика', '', [['auto', 'Авто'], [0, 'Легче'], [1, 'Средне'], [2, 'Высоко'], [3, 'Макс']]]];
export function createSheet({ root, conf, on }) {
  const back = el('div', 'st', null, root), s = el('section', '', null, back), h = el('header', '', null, s); back.hidden = true; el('b', '', 'Настройки', h); const x = el('button', '', '×', h); x.setAttribute('aria-label', 'Закрыть'); x.onclick = () => api.open(false); back.onclick = e => { if (e.target === back) api.open(false); }; const seg = new Map();
  for (const [k, t, d, o] of ROWS) { const r = el('div', 'r', null, s), q = el('div', '', null, r); el('span', '', t, q); if (d) el('small', '', d, q); const g = el('div', 'sg', null, r); seg.set(k, o.map(([v, n]) => { const e = el('button', '', n, g); e.onclick = () => { e.blur(); conf[k] = v; paint(); on(k, v); }; return [v, e]; })); }
  { const r = el('div', 'r', null, s), q = el('div', '', null, r); el('span', '', 'Громкость', q); const v = el('input', '', null, r); v.type = 'range'; v.min = 0; v.max = 100; v.setAttribute('aria-label', 'Громкость'); v.oninput = () => { v.style.setProperty('--v', v.value + '%'); on('vol', v.value / 100); }; seg.vol = v; } const keys = el('p', '', 'Клавиши в бою: V камера, Q и E боец, F свободная камера, пробел пауза, M звук, H спрятать кнопки', s); keys.className = 'k';
  const paint = () => { for (const [k, L] of seg) for (const [v, e] of L) e.classList.toggle('on', conf[k] === v); seg.vol.value = Math.round(conf.vol * 100); seg.vol.style.setProperty('--v', seg.vol.value + '%'); };
  const api = { open(v = true) { if (v) paint(); back.hidden = !v; }, get isOpen() { return !back.hidden; } }; return api;
}
