/* ══════════════════════════════════════════════════════════════
   br3-host.js — режим «Батл Рояль» у панелі: сторінка стріму (public/br3/index.html) поверх панелі в iframe.
   Людей ніхто не обирає: клітинки пишуть у чат, а перевіряє їх сервер (ws-br3.js — заблоковані, фільтр платформи, один нік — один боєць). Панель записує переможця, якого назвав сервер.
   Записуємо одразу, а картку, чат і час на відповідь запускаємо, коли глядачі вже побачили підсумок (addWinner … later).

   Вузол повідомлень — br3, те саме походження:
     сторінка → панель   { br3: 'ready' }   { br3: 'set', set }   { br3: 'live', on }   { br3: 'winner', nick, plat, race, proof }   { br3: 'card' }   { br3: 'again' }   { br3: 'full' }   { br3: 'close' }   { br3: 'error', text }
     панель → сторінка   { br3: 'init', set, only, main }   { br3: 'only', only }   { br3: 'again' }   { br3: 'esc' }   { br3: 'bye' }
   ══════════════════════════════════════════════════════════════ */
(function () {
  // На сайті плитка є лише там, де сервер прислав newModes (тестовий профіль або NEW_MODES=all); на локалці — завжди. Стає на місце старого «Батл Рояля»: двох поруч не показуємо.
  const addTile = () => { if (typeof GAME_MODES === 'undefined' || GAME_MODES.find(m => m.id === 'br3')) return false; const old = GAME_MODES.findIndex(m => m.id === 'royale'); GAME_MODES.splice(old < 0 ? GAME_MODES.length : old, old < 0 ? 0 : 1, { id: 'br3', icon: '🎯', label: 'Батл Рояль' }); return true; };
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) addTile();
  window.kpBr3Allow = () => { if (addTile() && window.kpBuildModeTiles) window.kpBuildModeTiles(); };
  // «Побегать по карте» бачить лише власник: канал g1bsi (і локальна копія сайту)
  const owner = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || typeof state === 'object' && !!state && String(state.channel || '').toLowerCase() === 'g1bsi';
  const $ = id => document.getElementById(id), KEY = 'br3_cfg', MEM = 'br3_live'; let set = {};
  try { set = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* без сховища */ }
  const keep = o => { if (!o || typeof o !== 'object') return; set = { ...set, ...o }; try { localStorage.setItem(KEY, JSON.stringify(set)); } catch (e) { /* без сховища */ } };
  // «Только YouTube» показує сама сторінка — плашка панелі (duo.js) лягла б поверх
  document.head.appendChild(document.createElement('style')).textContent = 'body:has(> #br3-overlay) > #duo-only { display: none !important }';

  let cur = null;                                          // { ov, fr, side, … } — вікно, яке зараз відкрите
  // який бій уже записано: пам'ятаємо й після перезавантаження панелі, і в другій вкладці — сервер тримає підсумок 10 хвилин і назве переможця ще раз. due — записано, але картки глядачі ще не бачили
  let mem = { races: [], due: '' }; const recall = () => { try { const m = JSON.parse(localStorage.getItem(MEM)); if (m && Array.isArray(m.races)) mem = { races: m.races, due: String(m.due || '') }; } catch (e) { /* без сховища */ } }, store = () => { try { localStorage.setItem(MEM, JSON.stringify(mem)); } catch (e) { /* без сховища */ } };
  const post = (me, m) => { if (me.fr.contentWindow) me.fr.contentWindow.postMessage(m, location.origin); }, cardOn = () => $('winner-announce').classList.contains('visible');

  function startBr3() {
    if (cur) { if (cardOn()) closeAnnounce(); return; }    // уже відкрито: подвійний СТАРТ нічого не змінить; нову карту починає кнопка на самій сторінці
    const ov = document.createElement('div'), fr = document.createElement('iframe'), me = cur = { ov, fr, side: KPDuo.only(), card: null }; ov.id = 'br3-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:var(--z-overlay,9990);background:#0f1214';                    // під карткою переможця (--z-announce)
    fr.title = 'Батл Рояль'; fr.allow = 'autoplay; fullscreen; clipboard-write; screen-wake-lock'; fr.style.cssText = 'width:100%;height:100%;border:0;display:block;color-scheme:dark'; fr.src = '/br3/show';
    me.wd = setTimeout(() => { if (cur === me && !me.ready) { closeBr3Overlay(); alert('Батл Рояль: страница не загрузилась'); } }, 25000);
    ov.appendChild(fr); document.body.appendChild(ov);
  }
  // один бій записуємо один раз; хто це — вирішив сервер, а доказ (зерно й підсумок) лягає поруч з переможцем
  function win(me, d) {
    const race = String(d.race || ''), nick = String(d.nick || '').slice(0, 60); if (!race || !nick) return; recall(); const o = { side: d.plat === 'youtube' ? 'yt' : 'main', later: true }, src = () => { lastRollSource = 'battle'; lastRollProof = null; }, sign = () => { const e = $('wa-source'); if (e) { e.textContent = 'последний живой'; if (d.proof) e.title = String(d.proof).slice(0, 120); } };                                             // підпис на картці: тут вирішив бій, а не «crypto»
    if (mem.races.includes(race)) {                                                                                   // уже в історії. Панель перезавантажили раніше, ніж показ дійшов до кінця, — картка й час на відповідь ще попереду
      if (mem.due === race && !me.card && typeof announceWinner === 'function') { phase = 'done'; me.card = () => { const s = getConfirmSeconds(); src(); announceWinner(nick, s, $('toggle-confirm').checked && s > 0, o); sign(); }; } return;
    }
    mem.races.push(race); if (mem.races.length > 20) mem.races.shift(); mem.due = race; store();
    phase = 'done'; src(); const show = addWinner(nick, o); me.card = () => { src(); if (typeof show === 'function') show(); sign(); };
  }
  const card = me => { const f = me.card; me.card = null; if (f) { mem.due = ''; store(); f(); } };
  function closeBr3Overlay() {
    const me = cur; if (!me) return; cur = null; clearTimeout(me.wd); card(me);
    post(me, { br3: 'bye' }); me.ov.style.visibility = 'hidden'; setTimeout(() => me.ov.remove(), 250);                // дати сторінці сказати серверу, що карту закрито; бій, який уже йде, сервер дограє
    if (me.full && document.fullscreenElement) document.exitFullscreen().catch(() => {}); phase = 'idle';
  }
  // повний екран — уся панель, а не iframe: інакше картка переможця лишилася б під грою
  function full(me, on) { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else if (on !== false) { me.full = true; document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } }

  window.addEventListener('message', e => {
    const me = cur, d = e.data; if (e.origin !== location.origin || !me || e.source !== me.fr.contentWindow || !d) return;
    switch (d.br3) {
      case 'ready': me.ready = true; clearTimeout(me.wd); me.fr.contentWindow.focus(); post(me, { br3: 'init', set: { ...set }, only: me.side || null, main: KPDuo.plat('main'), run: owner() }); break;
      case 'set': keep(d.set); break;
      case 'live': if (phase !== 'done' || !d.on) phase = d.on ? 'racing' : 'idle'; break;                              // поки пишуть клітинки, панель живе як завжди
      case 'winner': win(me, d); break;
      case 'card': card(me); break;
      case 'again': card(me); if (cardOn()) closeAnnounce(); break;
      case 'full': full(me, d.on); break;
      case 'close': closeBr3Overlay(); break;
      case 'error': console.warn('[br3]', d.text); break;
      default:
    }
  });
  // Esc, коли фокус лишився в панелі (після картки переможця): вирішує сторінка
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && cur && !cardOn()) post(cur, { br3: 'esc' }); });
  window.startBr3 = startBr3; window.closeBr3Overlay = closeBr3Overlay;
})();
