/* ══════════════════════════════════════════════════════════════
   tv/mapscreen.js — усе, що глядач бачить ДО бою: заставка з картою, поки вантажиться 3D (клітинки з чату вже приймаються), живий острів (картинка й кнопки — view/show.js), фінал зі списком і посиланням.
   Карту веде ця сторінка (core/lobby.js), сервер лише проціджує чат (`picks`) і береже знімок (`save`), щоб перезавантаження нічого не загубило.

   const M = createMapScreen({ root, send, conf, url, on })
     root — куди класти;  send(об'єкт) → bool;  conf — налаштування сторінки { bots, … };  url() — посилання для глядачів;  on = { win(боєць, race), start(test), again(), play(), sheet(), run() — побігати самому, note(текст), sound(подія), full(), leave() | null }
     M.intro(art)  M.progress(0…1, текст)     заставка
     M.scene(G, W)                            3D готова: далі — живий острів;   M.hide() → камера карти (для прольоту)   M.back()  знову карта
     M.hosted(m)  M.picks(m)  M.unpick(m)  M.final(m)  M.lobby(m)  M.phase(p, left, why)       повідомлення сервера
     M.tick()                                 двічі на секунду: боти, знімок, гортання списку
     M.clear()                                чиста карта
   ══════════════════════════════════════════════════════════════ */
import { makeLobby, inZone, minutes, CROWD, fightOf } from '../core/lobby.js'; import { cellName } from '../core/num.js'; import { createMapStage } from '../view/show.js'; import { qrSvg } from '/assets/gp/qr.js'; import { ICO } from '../view/hud.js'; import { FULL, CLOSE } from './tools.js';
const { min, max, floor, random, round } = Math, clock = () => performance.now(), CAP = CROWD;
export const words = (n, a, b, c) => { const d = n % 100, e = n % 10; return d > 10 && d < 20 ? c : e === 1 ? a : e > 1 && e < 5 ? b : c; };
export const el = (tag, cls, text, par) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (tag === 'button') e.type = 'button'; if (par) par.append(e); return e; };
const keyOf = (nick, plat) => plat + ':' + String(nick).toLowerCase(), MEM = 'br3_mapwin';
const mem = v => { try { if (v === undefined) return JSON.parse(localStorage.getItem(MEM)); if (v) localStorage.setItem(MEM, JSON.stringify(v)); else localStorage.removeItem(MEM); } catch { /* без сховища */ } return null; };

export function createMapScreen({ root, send, conf, url, on }) {
  const L = makeLobby({ cap: CAP }), box = el('div', 'mp', null, root); let run = null, G = null, W = null, S = null, seq = 0, pend = 0, dirty = false, savedAt = 0, phase = 'map', botN = 0, asked = 0, fin = null, here = '', stat = null, left = -1, leftAt = 0, allIn = false, page = 0, pageAt = 0, lockAt = 0, art = null, prog = 0, shown = '';
  const people = (all = false) => { let n = 0; for (const p of L.P.values()) if (p.kind !== 2 && !p.auto && (all || p.alive)) n++; return n; }, bots = () => L.live().filter(p => p.kind === 2 || p.auto);

  /* ═══ заставка: лише смуга, поки збирається 3D ═══ */
  const intro = el('div', 'in', null, box), load = el('div', 'in-l', null, intro); el('span', '', 'Загрузка', load); const bar = el('i', '', null, el('i', '', null, load));

  /* ═══ живий острів ═══ */
  const net = { can: () => L.n() >= 2, final: openFinal, changed, win, many: () => { let n = 0; for (const p of L.P.values()) if (p.kind !== 2) n++; return n >= 2; }, reset: wipe };
  /* «Побегать по карте» — лише для власника (br3-host.js шле run: true тільки каналу g1bsi) */
  let mayRun = false; const runner = v => { if (v) mayRun = true; if (!mayRun || !S || !on.run || run) return; run = el('button', 'mp-run', 'Побегать по карте', box); run.title = 'Только для тебя: карта и участники останутся'; run.hidden = !!fin; run.onclick = () => { run.blur(); on.run(); }; };
  const stage = still => { if (S || !G) return; S = createMapStage({ G, W, L, el, root: box, bots: 0, net, settings: () => on.sheet() }); { const d = box.querySelector('.dm'); if (d) for (const [h, t, f] of [[FULL, 'На весь экран', on.full], [CLOSE, 'Закрыть игру', on.leave]]) if (f) { const e = el('button', '', '', d); e.innerHTML = h; e.title = t; e.onclick = () => { e.blur(); f(); }; } } runner(); if (still) S.stand(); else S.sync(); if (L.locked) S.say('Вход закрыт, живые могут сменить клетку'); if (S.lone() && L.stage) S.win();   intro.classList.add('out'); setTimeout(() => { intro.hidden = true; }, 700); };
  function put(nick, plat, cell) { const k = keyOf(nick, plat), o = { nick, plat, kind: 0 }; if (!L.P.has(k) && !L.locked && L.n() >= CAP) { const b = bots(); if (b.length) lose(b[floor(random() * b.length)].key); } { const q = L.P.get(k); if (q && q.auto) q.auto = false; } const v = S ? S.chat(k, o, cell) : L.put(k, { ...o, cell }); if (v === 'full') { if (!line.size && S && !S.busy) S.say('Остров полон: ' + CAP + ' бойцов'); if (line.size < 300) line.set(k, [nick, plat, cell]); } else line.delete(k); return v; }
  /* острів повний — хто прийшов пізніше, стає в чергу: звільниться місце (бан, прогнали), зайде сам, писати ще раз не треба */
  const line = new Map(); function fill() { if (!line.size || phase !== 'map' || S && S.busy) return; if (L.locked) return line.clear(); while (line.size && L.n() < CAP) { const [k, q] = line.entries().next().value; line.delete(k); put(...q); } }
  const lose = k => { L.remove(k); if (S) S.drop(k); };
  function changed() { if (S && !S.busy) seq = max(seq, pend); dirty = true; }
  /* боти тримають острів живим, поки людей мало: учасники розіграшу — до повного бою (fightOf), безіменні — лише до conf.bots; прийшла людина — один бот іде геть. Після першого звуження вони такі самі бійці, як усі */
  const free = () => { const C = L.counts(); let b = -1, s = 9; for (let k = 0; k < 40; k++) { const c = floor(random() * 100); if (C[c] < s) { s = C[c]; b = c; if (!s) break; } } return b; };
  /* боти бігають під ніками учасників розіграшу, які самі ще не зайшли (рішення власника): такий боєць — справжній учасник, може зайти за посиланням і грати сам або виграти. Скінчились учасники — «Бот-N» */
  const AUTO = 'br3_auto', auto = v => { try { if (v) sessionStorage.setItem(AUTO, JSON.stringify(v)); else return new Set(JSON.parse(sessionStorage.getItem(AUTO)) || []); } catch { /* без сховища */ } return new Set(); }; let folk = null, folkAt = -9e9;
  function crew() { if (clock() - folkAt < 12000) return; folkAt = clock(); fetch('/api/raffle/state').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => { const yt = new Set(j.ytPlayers || []), no = new Set([...(j.blacklist || []).map(b => b && b.nick || b), ...(j.savedWinners || []).map(w => w && w.name || w)].map(n => String(n).toLowerCase())), [only, main] = on.side();
    folk = (j.participants || []).filter(n => !no.has(String(n).toLowerCase()) && (!only || (only === 'yt') === yt.has(n))).map(n => [n, yt.has(n) ? 'youtube' : main]); for (let i = folk.length - 1; i > 0; i--) { const q = floor(random() * (i + 1)); [folk[i], folk[q]] = [folk[q], folk[i]]; } }); }
  function hire() { while (folk.length) { const [nick, plat] = folk.pop(), k = keyOf(nick, plat); if (L.P.has(k)) continue; if (S.chat(k, { nick, plat, kind: 0 }, free()) === 'in') { L.P.get(k).auto = true; dirty = true; } return; } const n = 'Бот-' + ++botN; S.chat('x:' + n, { nick: n, plat: '', kind: 2 }, free()); }
  function staff() { if (phase !== 'map' || L.locked || !S || S.busy) return; crew(); if (!folk) return; const b = bots(), named = b.filter(p => p.auto).length, fresh = conf.bots ? folk.filter(([n, q]) => !L.P.has(keyOf(n, q))).length : 0, no = b.filter(p => p.kind === 2), want = conf.bots ? max(0, min(fightOf(L.zone), max(conf.bots, people() + named + fresh)) - people()) : 0;
    if (b.length > want) { for (const p of [...no, ...b.filter(p => p.auto)].slice(0, b.length - want > 20 ? 6 : 2)) if (bots().length > want) lose(p.key); changed(); } else if (b.length === want && fresh && no.length) { lose(no[0].key); hire(); changed(); } else for (let i = min(want - b.length, want - b.length > 30 ? 4 : 2); i > 0; i--) hire(); }
  function save(now) { if (!dirty || phase !== 'map' || !now && clock() - savedAt < max(700, L.P.size * .8)) return; const z = L.zone, a = [...L.P.values()].map(p => [p.nick, p.plat, p.kind, p.cell, p.alive ? 0 : p.out || 1]), n = max(1, Math.ceil(a.length / 400)); let ok = true; for (let i = 0; i < n && ok; i++) ok = send({ t: 'save', i, n, seq, zone: [z.x, z.y, z.w, z.h], stage: L.stage, locked: L.locked, list: a.slice(i * 400, i * 400 + 400) }); if (ok) { dirty = false; savedAt = clock(); auto([...L.P.values()].filter(p => p.auto).map(p => p.key)); } }
  function restore(q) { L.reset(); botN = 0; const A = auto(); for (const [nick, plat, kind, cell, out] of q.list) { const key = kind ? (kind === 2 ? 'x:' : 'host:') + nick : keyOf(nick, plat); L.P.set(key, { key, nick, plat, kind, cell, alive: !out, out, auto: !kind && A.has(key) }); if (kind === 2) botN = max(botN, +nick.replace(/\D/g, '') || 0); } const z = q.zone; L.zone = { x: z[0], y: z[1], w: z[2], h: z[3] }; L.stage = q.stage; L.locked = q.locked; seq = pend = q.seq; }
  /* лишилась одна людина — вона й виграла, бою не буде */
  function win(p) { let q = mem(); if (!q || q.nick !== p.nick || q.plat !== p.plat) mem(q = { nick: p.nick, plat: p.plat, race: 'br3-map-' + Date.now().toString(36) + floor(random() * 1e6).toString(36) }); save(true); on.win(p, q.race); offer(); }
  const offer = () => { if (next) return; next = el('button', 'go mp-new', 'Новая карта', box); next.onclick = again; box.classList.add('won'); };
  /* вхід закрито, а бійців менше двох (грала одна людина, решту закрило): далі нікуди — кажемо це прямо */
  const dead = () => { if (next || phase !== 'map' || !S || S.busy || S.won || !L.stage || L.n() >= 2) return; const a = L.live()[0]; S.say(a ? 'Остался только ' + a.nick : 'Никого не осталось'); offer(); };
  let next = null, cameN = -1; function clear() { if (next) next.remove(); next = null; box.classList.remove('won'); mem(null); closeFinal(); line.clear(); L.reset(); seq = pend = botN = 0; dirty = false; here = ''; stat = null; if (S) S.clear(); }
  function again() { on.again(); }
  /* «↻» стоїть поруч із налаштуваннями: люди на карті — питаємо вдруге, щоб випадковий клік не стер усіх */
  let sureAt = -9e9; function wipe() { if (people(true) && !next && clock() - sureAt > 4000) { sureAt = clock(); on.note('Участники пропадут. Нажми ещё раз, чтобы начать новую карту'); return; } sureAt = -9e9; again(); }

  /* ═══ фінал: посилання, хто вже зайшов, старт ═══ */
  let pan = null, rows = [], ui = {};
  function openFinal() { if (clock() - asked < 1500) return; asked = clock(); const z = L.area(); save(true); if (!send({ t: 'final', area: z, list: L.pick(fightOf(L.zone)).map(p => ({ nick: p.nick, plat: p.plat, kind: p.kind, cell: p.cell })) })) asked = 0; }
  const closeFinal = () => { if (run) run.hidden = false; if (pan) pan.remove(); pan = null; fin = null; rows = []; shown = ''; if (S) { S.lock(false); S.room(0); } };
  function final(m) {
    asked = 0; fin = m; if (run) run.hidden = true; if (phase === 'map') phase = 'final'; if (S) S.lock(true); if (!pan) build(); const z = m.area ? { x: m.area[0], y: m.area[1], w: m.area[2], h: m.area[3] } : { x: 0, y: 0, w: 10, h: 10 }, n = m.list.length, real = m.list.filter(q => q[2] === 0).length, bot = m.list.filter(q => q[2] === 2).length;
    ui.h.textContent = `${n} ${words(n, 'боец', 'бойца', 'бойцов')}`; ui.sub.textContent = (z.w * z.h >= 100 ? 'весь остров' : z.w * z.h === 1 ? 'клетка ' + cellName(z.y * 10 + z.x) : `зона ${z.w}×${z.h}`) + `, бой около ${String(round(minutes(z) * 2) / 2).replace('.', ',')} мин`;
    { const a = L.n(); ui.cut.textContent = a > n && n >= fightOf(z) ? `Живых ${a}, в бой помещается ${fightOf(z)}. Кто идёт, решил жребий` : ''; ui.cut.hidden = !ui.cut.textContent; }
    ui.bots.textContent = bot ? `и ${bot} ${words(bot, 'бот', 'бота', 'ботов')}` : ''; ui.go.disabled = real < 2; ui.few.hidden = real >= 2; ui.few.textContent = real ? 'Для розыгрыша нужны хотя бы двое зрителей' : 'Зрителей пока нет: можно посмотреть пробный бой'; ui.go.hidden = real < 2; ui.test.hidden = real >= 2; ui.me.hidden = m.list.some(q => q[2] === 3); ui.meOn.hidden = !ui.me.hidden; page = 0; paint(true);
  }
  function build() {
    pan = el('section', 'fn', null, box); const hd = el('header', '', null, pan); el('b', '', 'Финал', hd); ui.h = el('span', '', '', hd); ui.sub = el('p', 'fn-s', '', pan); ui.cut = el('p', 'fn-s', '', pan);
    const j = el('div', 'fn-j', null, pan), qr = el('div', 'fn-q', null, j), t = el('div', '', null, j); el('p', '', 'Заходи и играй сам', t); ui.url = el('b', '', '', t); el('p', 'sm', 'По ссылке будет код, напиши его в чат. Кто не зайдёт, за того сыграет ИИ', t); const u = url(); ui.url.textContent = u.replace(/^https?:\/\//, ''); qr.innerHTML = qrSvg(u, 2); requestAnimationFrame(() => { const w = ui.url.clientWidth, s = ui.url.scrollWidth; if (s > w + 1) ui.url.style.fontSize = `calc(${floor(44 * w / s)} * var(--u))`; });
    const st = el('div', 'fn-c', null, pan); el('span', '', 'Зашли', st); ui.in = el('b', '', '0', st); ui.of = el('span', '', '', st); ui.bots = el('em', '', '', st); ui.pg = el('i', '', '', st); ui.list = el('div', 'fn-l', null, pan);
    ui.few = el('p', 'fn-w', '', pan); { const t = ui.tm = el('div', 'fn-t', null, pan); t.hidden = true; ui.tt = el('span', '', '', t); ui.tn = el('b', '', '', t); const m = el('button', 'ln', '+30 с', t); m.onclick = () => { m.blur(); send({ t: 'more', s: 30 }); }; } const bt = el('div', 'fn-b', null, pan), b = (c, tx, f) => { const e = el('button', c, tx, bt); e.onclick = x => { e.blur(); f(x); }; return e; }; ui.go = b('go', 'Начать бой', () => begin(false)); ui.test = b('go', 'Пробный бой', () => begin(true)); const r = el('div', 'fn-r', null, pan), b2 = (tx, f) => { const e = el('button', 'ln', tx, r); e.onclick = () => { e.blur(); f(); }; return e; };
    b2('Назад к карте', () => { send({ t: 'back' }); }); ui.me = b2('Играть самому', () => on.play()); ui.meOn = b2('Ты в игре. Выйти', () => on.play(false)); b2('Скопировать ссылку', () => on.link()); requestAnimationFrame(() => { if (S && pan) S.room(pan.offsetWidth + (innerWidth - pan.getBoundingClientRect().right)); });
  }
  function begin(test) { if (!fin || clock() - lockAt < 1200) return; lockAt = clock(); on.start(test); }
  /* рядки: спершу хто ще не зайшов (їх і кличемо), не вміщаються — гортаємо сторінками; «0129…» — по символу на бійця */
  function paint(full) {
    if (!pan || !fin) return; const R = fin.list.map((q, i) => ({ nick: q[0], plat: q[1], kind: q[2], s: here[i] || '0' })).filter(q => q.kind !== 2); let inN = 0; for (const q of R) if (q.s !== '0') inN++; if (inN > cameN && cameN >= 0) on.sound('pick'); cameN = inN; ui.in.textContent = inN; ui.of.textContent = 'из ' + R.length; pan.classList.toggle('all', R.length > 0 && inN === R.length);
    const H = ui.list.clientHeight, u = min(innerHeight / 1080, innerWidth / 1920), rh = 40 * u, cols = R.length > floor(H / rh) * 2 ? 3 : 2, per = max(cols, floor(H / rh) * cols), pages = max(1, Math.ceil(R.length / per)); if (page >= pages) page = 0; ui.pg.textContent = pages > 1 ? `${page + 1} / ${pages}` : '';
    const key = page + '|' + cols + '|' + R.slice(page * per, page * per + per).map(q => q.nick + q.s).join(); if (key === shown && !full) return; shown = key; ui.list.style.setProperty('--c', cols); ui.list.textContent = ''; for (const q of R.slice(page * per, page * per + per)) { const e = el('div', 's' + (q.s === '2' || q.s === '4' ? 2 : q.s === '0' ? 0 : 1), null, ui.list); el('i', '', null, e); el('span', '', q.nick, e); if (q.s === '3' || q.s === '4') e.insertAdjacentHTML('beforeend', ICO.phone); }
  }

  /* панель і напис show.js задані в пікселях для 900 рядків: на більшому екрані ростуть разом із ним */
  const zoom = () => box.style.setProperty('--z', max(1, min(innerHeight / 900, innerWidth / 1600)).toFixed(3)); zoom();

  /* зворотний відлік перед стрибком */
  const big = el('div', 'mp-n', '', box); big.hidden = true; let lockT = 0;
  function count(ms) { clearInterval(lockT); const t1 = clock() + ms, f = () => { const s = Math.ceil((t1 - clock()) / 1000); if (s <= 0 || phase !== 'lock') { clearInterval(lockT); big.hidden = true; return; } if (big.textContent !== '' + s) { big.textContent = s; big.hidden = true; void big.offsetWidth; big.hidden = false; on.sound('spin'); } }; big.textContent = ''; f(); lockT = setInterval(f, 60); }

  const api = { L, get S() { return S; }, get fin() { return fin; }, get el() { return box; }, people, get phase() { return phase; }, get lone() { return S ? S.won : null; }, begin, save, put, changed, runner: () => runner(true),
    intro(a) { art = a || art; }, progress(p) { prog = max(prog, min(1, p)); bar.style.transform = `scaleX(${prog.toFixed(3)})`; },
    scene(g1, w1) { G = g1; W = w1; }, show(still) { box.hidden = false; stage(still); if (fin) { S.lock(true); requestAnimationFrame(() => { if (S && pan) S.room(pan.offsetWidth + (innerWidth - pan.getBoundingClientRect().right)); }); } },
    hide() { const c = S && S.cam ? { ...S.cam } : null; if (S) { S.stop(); S = null; } box.hidden = true; return c; },
    /* перший раз (чи після чужого вікна) — беремо знімок із сервера; коли лише моргнув зв'язок, наша карта свіжіша: шлемо її назад */
    hosted(m, first) { phase = m.phase; if (first && !m.map) mem(null); if (m.map && (first || !L.P.size)) { restore(m.map); if (S) { S.men.clear(); S.stand(); } } else { if (!m.map) seq = pend = 0; if (L.P.size && m.phase === 'map') { dirty = true; savedAt = 0; } } if (m.phase !== 'final' && m.phase !== 'lock') closeFinal(); },
    rebase() { seq = pend = 0; dirty = true; savedAt = 0; if (S) { S.sync(); } },   // сервер почав з чистого листа, а люди на нашій карті вже нові
    left(ms) { left = ms; leftAt = clock(); timer(); }, failed() { asked = 0; lockAt = 0; }, get url() { return url(); },
    picks(m) { let wait = false; for (const [nick, plat, cell] of m.list) if (put(nick, plat, cell) === 'wait') wait = true; pend = m.s; if (!wait) seq = m.s; dirty = true; },
    unpick(m) { const k = keyOf(m.nick, m.plat); line.delete(k); lose(k); changed(); fill(); }, final,
    lobby(m) { if (m.here !== undefined) { here = m.here; paint(); } },
    phaseTo(p, ms, why) { const was = phase; phase = p; left = ms; leftAt = clock(); allIn = why === 'all' || allIn && p === 'final' && ms > 0 && !why; if (p === 'map') { closeFinal(); if (was === 'over' || was === 'drop' || was === 'fight') return; if (was === 'final' && S && why !== 'new') S.say('Можно ещё сузить зону'); } if (p === 'lock') { if (pan) pan.classList.add('bye'); count(ms > 0 ? ms : 3000); } else { big.hidden = true; if (pan) pan.classList.remove('bye'); } if (p === 'final' && was !== 'final' && why === 'stop') lockAt = 0; timer(); },
    tick() { fill(); staff(); dead(); save(false); if (pan && clock() - pageAt > 5000) { pageAt = clock(); page++; paint(); } timer(); }, clear, resize() { zoom(); if (pan) paint(true); } };
  /* таймер (якщо стрімер його ввімкнув) бачать і фіналісти: скільки ще можна заходити */
  function timer() { if (!pan || !ui.tm) return; const s = phase === 'final' && left > 0 ? Math.ceil((left - (clock() - leftAt)) / 1000) : -1; ui.tm.hidden = s <= 0; if (s <= 0) return; ui.tt.textContent = allIn ? 'Все зашли, начинаем через' : 'Начинаем через'; ui.tn.textContent = `${floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  return api;
}
