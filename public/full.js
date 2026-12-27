/* Повний екран на час гри й захист від випадкового Ctrl+W (Ctrl — присісти, W — уперед).
     KPFull.play(() => bool)   сторінка гравця: поки функція каже «йде гра», перший клік чи клавіша відкриває повний екран; гра скінчилась — виходимо
     KPFull.play(fn, { touch: true })  те саме й на телефоні (для ігор, які самі цього не роблять)
     KPFull.panel(() => bool)  панель стрімера: функція каже, чи почалась гра (не меню й не лобі); почалась — повний екран, скінчилась — виходимо
   Браузер дає відкрити повний екран лише у відповідь на клік або клавішу, самому по таймеру — ні. А Ctrl+W, Ctrl+T, Ctrl+N сторінка може перехопити
   лише в повному екрані (Keyboard Lock: Chrome, Edge, Opera, Brave). В інших браузерах і у вікні лишається запитання «Покинути сторінку?».
   iPhone взагалі не має повного екрана для сторінок, а сховати панель Safari сторінка не може ні сама, ні кнопкою. Зате панель ховається, коли людина гортає сторінку,
   тому на початку гри просимо один раз провести пальцем угору (sheet нижче), а не лізти в меню.
   Esc навмисно не чіпаємо: він завжди виводить із повного екрана. */
window.KPFull = (() => {
  const D = document, R = D.documentElement, TOP = window === window.top, TOUCH = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  let busy = null, armed = false, mine = false, idle = 0, timer = 0, phoned = false, calm = 6;
  const on = () => !!(D.fullscreenElement || D.webkitFullscreenElement), playing = () => { try { return !!(busy && busy()); } catch (e) { return false; } };
  // решту сполучень сторінка й так може скасувати; Alt+Tab і клавішу Windows не перехоплюємо
  const KEYS = ['KeyW', 'KeyT', 'KeyN', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'KeyO', 'KeyP', 'KeyR', 'KeyU', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'F4'];
  function enter() {
    if (!TOP || on()) return; const f = R.requestFullscreen || R.webkitRequestFullscreen; if (!f) return;
    try { const p = f.call(R, { navigationUI: 'hide' }); mine = true; if (p && p.catch) p.catch(() => { mine = false; }); } catch (e) { mine = false; }
  }
  function leave() { if (!mine) return; mine = false; if (on()) try { const p = (D.exitFullscreen || D.webkitExitFullscreen).call(D); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ок */ } }
  D.addEventListener('fullscreenchange', () => {
    const k = navigator.keyboard; if (!on()) mine = false; else armed = false; if (!TOP || !k) return;
    try { if (on()) k.lock(['KeyW', 'KeyT', 'KeyN']).catch(() => {}); else k.unlock(); } catch (e) { /* не підтримується */ }
  });
  // навіть перехоплена клавіша спрацює в браузері, якщо сторінка її не скасує; копіювати й вставляти можна, у полях вводу працює все, крім закриття вкладки
  addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !KEYS.includes(e.code)) return; const t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (/^(KeyW|F4)$/.test(e.code) || (!typing && (playing() || !TOP))) e.preventDefault();
  }, true);
  const watch = () => { if (timer) return; timer = setInterval(() => { if (playing()) { idle = 0; return; } if (mine && ++idle > calm) leave(); }, 500); };
  function play(fn, o) {
    busy = fn; watch(); if (TOUCH) { if (R.requestFullscreen) { if (o && o.touch) addEventListener('pointerup', () => { if (playing() && !on()) enter(); }); } else phone(); return; }             // решта ігор на Android відкриває повний екран сама
    const go = () => setTimeout(() => { if (playing() && !on()) enter(); }, 30);   // спершу гра забирає мишку, потім екран
    addEventListener('click', go); addEventListener('keydown', e => { if (!e.repeat && !/^(Escape|Control|Shift|Alt|Meta|Tab|F\d+)/.test(e.code)) go(); });
    addEventListener('beforeunload', e => { if (playing()) { e.preventDefault(); e.returnValue = ''; } });
  }
  /* iPhone: гра лежить закріпленою (position: fixed), тож сторінку під нею можна зробити довшою за екран; від помаху вгору Safari ховає панель. Прокрутку потім не чіпаємо, бо згори панель вертається.
     Чи видно панель, кажуть самі одиниці екрана: 100lvh — висота без панелі, innerHeight — теперішня. */
  function phone() {
    if (phoned || !TOP || navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)) return; const KEY = 'kp_bar_skip', get = () => { try { return sessionStorage.getItem(KEY); } catch (e) { return null; } };
    phoned = true; const ruler = D.createElement('div'); ruler.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100lvh;visibility:hidden;pointer-events:none'; R.append(ruler);
    const bar = () => ruler.offsetHeight - innerHeight > 12, safari = !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|GSA\//.test(navigator.userAgent); let el = null, was = false, tries = 0, down = false, t0 = 0;
    const css = D.createElement('style'); css.textContent = 'html.kbar{height:auto!important;min-height:calc(100lvh + 60vh)!important;overflow:visible!important;touch-action:pan-y!important}html.kbar>body{overflow:visible!important}'
      + '#kbar{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:rgba(10,12,14,.9);color:#f4f6f7;touch-action:pan-y;font:800 24px/1.25 "Sofia Sans Condensed","Arial Narrow",system-ui,sans-serif;text-align:center;-webkit-user-select:none;user-select:none}'
      + '#kbar svg{position:absolute;left:50%;top:50%;width:64px;height:120px;margin:-60px 0 0 -32px;fill:none;stroke:#53fc18;stroke-width:5;stroke-linecap:round;stroke-linejoin:round;animation:kbar 1.3s ease-out infinite}html[data-plat="twitch"] #kbar svg{stroke:#a970ff}@keyframes kbar{0%{transform:translateY(34px);opacity:0}30%{opacity:1}100%{transform:translateY(-34px);opacity:0}}'
      + '#kbar .t{position:absolute;display:flex;align-items:center;justify-content:space-between;gap:18px}#kbar small{display:block;font-size:17px;font-weight:600;opacity:.75}#kbar button{appearance:none;border:0;border-radius:4px;padding:12px 18px;background:#2a3036;color:inherit;font:inherit;font-size:18px}'
      + '#kbar .t{left:max(24px,env(safe-area-inset-left));right:max(24px,env(safe-area-inset-right));top:0;bottom:0;text-align:left}#kbar .t>span{width:calc(50% - 60px)}#kbar .t>div{width:calc(50% - 60px);text-align:right}'
      + '@media (orientation:portrait){#kbar .t{flex-direction:column;text-align:center;padding:14vh 0 12vh}#kbar .t>*{width:auto!important;text-align:center!important}#kbar.r .t{left:50%;right:auto;top:50%;bottom:auto;width:calc(100vh - 80px);height:100vw;padding:0;flex-direction:row;transform:translate(-50%,-50%) rotate(90deg)}#kbar.r.l .t{transform:translate(-50%,-50%) rotate(-90deg)}#kbar.r .t>*{width:calc(50% - 90px)!important;text-align:left!important}#kbar.r .t>div{text-align:right!important}}'; D.head.append(css);
    const close = () => { if (el) { el.remove(); el = null; } }, words = () => { if (!el) return; const c = D.body.classList, side = c.contains('rl') || c.contains('rr'); el.classList.toggle('r', side); el.classList.toggle('l', c.contains('rr'));
      el.querySelector('b').textContent = side ? 'Проведи пальцем по стрелке' : 'Проведи пальцем вверх'; el.querySelector('small').textContent = tries > 1 && safari ? 'Не скрылась? Кнопка слева в адресной строке → «Скрыть панель инструментов»' : 'Панель браузера скроется'; };
    function open() {
      R.classList.add('kbar'); tries = 0; el = D.createElement('div'); el.id = 'kbar'; el.innerHTML = '<svg viewBox="0 0 64 120"><path d="M32 112V12M8 36 32 10l24 26"/></svg><div class="t"><span><b></b><small></small></span><div><button type="button">Играть так</button></div></div>'; R.append(el); words();
      el.querySelector('button').onclick = () => { try { sessionStorage.setItem(KEY, '1'); } catch (e) { /* ок */ } R.classList.remove('kbar'); close(); };
      for (const n of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove']) el.addEventListener(n, e => { e.stopPropagation(); if (n === 'touchstart') down = true; if (n === 'touchend' || n === 'touchcancel') { down = false; t0 = performance.now(); } }, { passive: true });   // гра під плашкою цих дотиків не бачить
    }
    setInterval(() => {
      const p = playing(); if (p && !was && !get() && bar() && !el) open(); if (!p && was) { close(); R.classList.remove('kbar'); } was = p; if (!el) return; words(); if (down) return; if (!bar()) return close();
      if (scrollY > 40 && performance.now() - t0 > 900) { tries++; t0 = performance.now(); scrollTo(0, 0); }                      // догорнули, а панель на місці — ще раз із початку
    }, 150);
  }
  // Кнопка старту гри — в iframe, але дозвіл від кліку там бачить і панель (userActivation), він живе 5 с. Гра почалась пізніше — вистачить першого кліку чи клавіші в ній.
  // Вийшов сам через Esc — більше не нав'язуємось до початку наступної гри
  let was = false, eye = 0;
  function panel(fn) {
    busy = fn; calm = 2; watch(); if (TOUCH || eye) return;
    eye = setInterval(() => {
      const p = playing(), u = navigator.userActivation; if (p !== was) { was = p; armed = p && !on(); }
      if (!armed || on() || (u && !u.isActive)) return; if (!u) armed = false; enter();
    }, 150);
  }
  return { play, panel, enter, leave };
})();
