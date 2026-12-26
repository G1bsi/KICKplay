/* ══════════════════════════════════════════════════════════════
   host.js — новий Cash Hunt (game.js) на сайті замість cashhunt3d.js.
   Вмикається лише адресою ?cashhunt2=1 або localStorage kp_cashhunt2 = '1' (?cashhunt2=0 — старий, навіть якщо запам'ятали новий).
   Вимкнений — нічого не робить і не качає; увімкнений — качає, лише коли навели на картку режиму чи відкрили його.
   Підключати після cashhunt3d.js і duo.js. Немає WebGL 2 або щось не завантажилось — грає старий режим.
   Хто на якій клітинці — як і було, вирішує сервер (/api/raffle/start, /reroll → random.org); переможець — cells[клітинка, куди влучили].
   ══════════════════════════════════════════════════════════════ */
(function () {
  const V = '20261225220000', DIR = '/assets/cashhunt2/';
  const CONFIRM = false;      // true — як у старому режимі: клік вибирає мішень (ще раз — знімає), стріляє кнопка «Выстрел»;  false — клік одразу стріляє
  const want = /[?&]cashhunt2=(\w+)/.exec(location.search), on = want ? want[1] === '1' : (() => { try { return localStorage.getItem('kp_cashhunt2') === '1'; } catch (e) { return false; } })();
  if (!on || typeof window.startCashhuntSide !== 'function') return;
  window.KP_CASHHUNT2 = true;                             // cashhunt3d.js за цим прапорцем не качає свою модель і звуки всім підряд

  const $ = id => document.getElementById(id), OV = $('cashhunt-overlay');
  const old = { side: window.startCashhuntSide, reroll: window.reroll, render: window.renderGame, close: window.closeCashhuntOverlay, reset: window.resetGameUI, keep: window.resetGameUIKeepMode };
  let mod = null, modP = null, css = null, bad = typeof WebGL2RenderingContext === 'undefined', cur = null, turn = 0;      // bad — ця машина грає старий режим; cur — { h: сцена, root, names, game }; turn — номер роздачі: спізніла відповідь сервера нікому не потрібна
  const FILES = 'ch2.css scene.js gl.js shaders.js figs.js gun.chm back_c.webp back_n.webp side_c.webp side_n.webp desk_c.webp desk_n.webp tin.webp'.split(' ');   // усе одразу, а не ланцюжком «файл за файлом»
  const early = window.__ch2files = new Map();      // картинки й моделі качаємо самі, сцена забирає готові відповіді: через <link rel=preload> такий самий fetch, поки файл їде, у Chrome обривається
  function load() {
    if (modP) return modP;
    for (const f of FILES) { const l = document.createElement('link'), js = f.endsWith('.js'), css0 = f.endsWith('.css'); if (!js && !css0) { const u = new URL(DIR + f + '?v=' + V, location.href).href, p = fetch(u); p.catch(() => {}); early.set(u, p); continue; } l.rel = js ? 'modulepreload' : 'stylesheet'; l.href = DIR + f + (js ? '' : '?v=' + V); document.head.appendChild(l); if (css0) css = l; }      // модулі — без ?v=: саме так їх просить import усередині game.js, інакше кожен їде двічі
    return (modP = import(DIR + 'game.js?v=' + V).then(m => (mod = m), e => { modP = null; throw e; }));
  }

  // ── хто на табло цієї сторони: ті самі списки, що й у сервера (sideOf у bot.js) ──
  const people = side => { const l = (typeof state !== 'undefined' && state && state.participants) || []; if (side !== 'main' && side !== 'yt') return l.slice(); const y = new Set(state.ytPlayers || []); return l.filter(n => y.has(n) === (side === 'yt')); };

  // ── навели на картку режиму (чи на СТАРТ, коли він уже вибраний) — готуємо все, щоб гра відкрилась миттєво ──
  const tile = e => e.target && e.target.closest && e.target.closest('.mode-tile[data-mode="cashhunt"]'), grid = $('mode-grid'), start = document.querySelector('.hero-start');
  let hover = 0;
  const warm = () => { if (!bad && phase === 'idle' && !cur) load().then(m => { if (!cur) m.preload([innerWidth, innerHeight, people().length]); }).catch(() => {}); };
  if (grid) {
    grid.addEventListener('pointerover', e => { clearTimeout(hover); if (tile(e)) hover = setTimeout(warm, 90); }, { passive: true });
    grid.addEventListener('focusin', e => { if (tile(e)) warm(); });
    grid.addEventListener('click', e => { if (tile(e)) warm(); });
  }
  if (start) for (const ev of ['pointerenter', 'focus']) start.addEventListener(ev, () => { if (gameMode === 'cashhunt') warm(); }, { passive: true });

  // Поки гра на весь екран, список учасників під нею не верстаємо: на 1000 людей браузер перекладав його наново (40–60 мс) щоразу, як довантажувався шрифт чи хтось дописувався в чат. Висоту тримаємо, тож прокрутка списку лишається на місці
  // (Kick і YouTube окремо — списків два, у кожного своя прокрутка)
  function under(on) { const L = [...document.querySelectorAll('#main-box .participants-grid')].filter(l => (l.style.contentVisibility === 'hidden') !== on), H = on && L.map(l => l.offsetHeight); L.forEach((l, i) => { l.style.containIntrinsicHeight = on ? H[i] + 'px' : ''; l.style.contentVisibility = on ? 'hidden' : ''; }); }
  // ── сцена на екрані ──
  function clear() { turn++; const c = cur; cur = null; if (c) { if (c.h) c.h.close(); c.root.remove(); } OV.classList.remove('ch2on'); OV.style.backdropFilter = ''; document.documentElement.classList.remove('ch2on'); under(false); }
  function open() {
    if (cur) return cur;
    under(true); const root = document.createElement('div'), me = cur = { root, h: null, names: null, game: null }; root.className = 'c2 c2-load'; root.style.cssText = 'position:absolute;inset:0;z-index:4;background:#070504'; OV.appendChild(root);   // стилі ще в дорозі, а старого табла вже не видно
    OV.style.backdropFilter = 'none';                       // розмивати під нею нічого: сцена непрозора
    OV.classList.remove('ch3d', 'selecting-mode'); OV.classList.add('visible', 'ch2on'); document.documentElement.classList.add('ch2on');
    const close = document.createElement('button'); close.type = 'button'; close.title = 'Закрыть'; close.setAttribute('onclick', 'closeCashhuntOverlay()'); close.textContent = 'Закрыть';   // kpconfirm.js перепитує за onclick
    const p = load(), x = () => { if (cur === me && !me.h) { close.className = 'c2-x'; root.appendChild(close); } }; if (css.sheet) x(); else css.addEventListener('load', x);      // повільна мережа: вийти можна, ще поки все в дорозі
    p.then(m => {
      if (cur !== me) return;
      me.h = m.openHunt({
        root, close, confirm: CONFIRM, fail: e => fallback(me, e), buttons: () => cashhuntDoneHtml(), covered: () => $('winner-announce').classList.contains('visible'),
        phase(p) { if (cur === me && p !== 'load') phase = p; },
        pick(i) { selected.add(i); if (typeof blFixCell === 'function') blFixCell(currentGame, i); return currentGame.cells[i]; },
        win: name => { if (cur === me) addWinner(name); },
      });
      if (me.names) me.h.wall(me.names, me.need); if (me.game) me.h.deal(me.game.cells);
    }).catch(e => fallback(me, e));
    return me;
  }
  function fallback(me, e) {   // не запустилось (або відеокарта скинула сцену) — та сама роздача на старому таблі
    if (cur !== me) return; console.warn('[cashhunt2] новий режим не запустився — граємо старий', e); bad = true; const g = me.game, t = turn, done = phase === 'done'; clear(); turn = t; if (done) return void old.close(); if (g) old.render(g); else OV.classList.remove('visible');
  }
  // показати ніки одразу, ще до відповіді сервера
  function show(names, need) { const me = open(); phase = 'intro'; selected = new Set(); me.names = names; me.need = need; me.game = null; if (me.h) me.h.wall(names, need); return me; }
  function deal(game) {   // сервер розклав людей по клітинках
    if (game.rollSource) { lastRollSource = game.rollSource; lastRollProof = game.rollProof || null; }
    if (bad) return old.render(game);
    const me = cur || open(); currentGame = game; cashhuntTag(game); me.game = game;
    // поки питали сервер, хтось дописався чи список змінився — ніки показуємо наново, у порядку списку, а не клітинок
    const same = me.names && me.names.length === game.cells.length && (() => { const s = new Set(game.cells); return me.names.every(n => s.has(n)); })();
    if (!same) { const at = new Map(people(game.side).map((n, i) => [n, i])); me.names = game.cells.slice().sort((a, b) => (at.has(a) ? at.get(a) : 1e6) - (at.has(b) ? at.get(b) : 1e6) || (a < b ? -1 : 1)); me.need = game.winnersNeeded || 1; phase = 'intro'; selected = new Set(); if (me.h) me.h.wall(me.names, me.need); }
    if (me.h) me.h.deal(game.cells);
  }
  async function ask(url, body) {   // ті самі запити й ті самі слова, що й у app.js
    const my = turn; let res, data; const stop = () => { if (my !== turn) return; if (cur && !cur.game) window.closeCashhuntOverlay(); };
    try { res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { method: 'POST' }); data = await res.json(); } catch (e) { stop(); throw e; }
    if (my !== turn) return; if (!res.ok) { stop(); return alert(data.error || 'Ошибка'); }
    if (!data.game || !Array.isArray(data.game.cells) || !data.game.cells.length) { stop(); return alert('Сервер не вернул игру — нет участников?'); }
    deal(data.game);
  }
  window.startCashhuntSide = async function (n, side, next) {
    if (bad) return old.side.apply(this, arguments);
    chNextSide = next || null; const list = people(side); turn++; if (list.length) { cashhuntTag({ side }); show(list, n); }
    return ask('/api/raffle/start', { winners: n, side });
  };
  window.reroll = async function () {
    if (bad || gameMode !== 'cashhunt') return old.reroll.apply(this, arguments);
    const side = currentGame && currentGame.side, list = people(side); turn++; if (list.length) show(cur && cur.names && cur.names.length === list.length ? cur.names : list, 1);
    return ask('/api/raffle/reroll');
  };
  window.renderGame = function (game) { return bad ? old.render.apply(this, arguments) : deal(game); };
  window.closeCashhuntOverlay = function () { clear(); return old.close.apply(this, arguments); };
  // скидання розіграшу чи режиму ховає табло саме — сцена не лишається крутитись за ним
  for (const [k, n] of [['reset', 'resetGameUI'], ['keep', 'resetGameUIKeepMode']]) if (old[k]) window[n] = function () { const r = old[k].apply(this, arguments); if (cur && !OV.classList.contains('visible')) clear(); return r; };
  window.__ch2 = () => cur && cur.h;                       // гра на екрані — для перевірок і відладки з консолі
})();
