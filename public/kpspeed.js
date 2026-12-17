/* ══════════════════════════════════════════════════════════════
   ×2 — прискорення гри в будь-якому режимі однією кнопкою.
   Усі режими рахують час через performance.now() / requestAnimationFrame / setTimeout,
   тож замість правок у кожному модулі тут «віртуальний годинник»: поки ×2 увімкнено
   і відкрита гра, ігровий час іде вдвічі швидше (анімації, твіни, фізика, паузи між кроками).
   НЕ прискорюємо: setInterval (таймери відповіді переможця, таймер чату в «Бонусбурі»,
   опитування сервера — вони всі на setInterval) і все, поки на екрані картка переможця.
   Вантажиться в <head> ДО ігрових скриптів.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const perf = window.performance;
  const realNow = perf.now.bind(perf);
  const realRAF = window.requestAnimationFrame.bind(window);
  const realST = window.setTimeout.bind(window);
  const realSI = window.setInterval.bind(window);

  let want = false;                 // кнопка натиснута
  let speed = 1;                    // фактична швидкість зараз
  let base = realNow(), vbase = base;
  const vnow = () => vbase + (realNow() - base) * speed;
  function apply(s) {
    if (s === speed) return;
    const v = vnow(); base = realNow(); vbase = v; speed = s;
  }

  perf.now = vnow;
  // другий аргумент — рівний час самого кадру (від екрана), а не мить, коли браузер дійшов до коду: за ним рух без дрібних ривків
  window.requestAnimationFrame = cb => realRAF(ts => cb(vnow(), vbase + (ts - base) * speed));
  window.setTimeout = function (fn, ms) {
    const args = Array.prototype.slice.call(arguments, 2);
    const d = speed > 1 && ms > 0 ? ms / speed : ms;
    return realST.apply(window, [fn, d].concat(args));
  };

  // ігрові оверлеї: якщо хоч один відкритий — гра йде (без «Бонусбурі с чатом» — там темп задає чат, і без Батл Рояля — у фіналі своя кнопка швидкості)
  const OVERLAYS = ['roulette-overlay', 'revolver-overlay', 'cashhunt-overlay',
    'mb2-overlay', 'marbles-overlay', 'plinko-overlay', 'dnd-overlay', 'race-overlay', 'f1-overlay'];
  function gameOpen() {
    for (const id of OVERLAYS) { const el = document.getElementById(id); if (el && el.classList.contains('visible')) return true; }
    return false;
  }
  function winnerUp() {
    const wa = document.getElementById('winner-announce');
    return !!(wa && wa.classList.contains('visible'));
  }

  let btn = null;
  function ensureBtn() {
    if (btn || !document.body) return btn;
    btn = document.createElement('button');
    btn.id = 'kp-speed'; btn.type = 'button'; btn.title = 'Ускорить игру ×2';
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5v11l8-5.5zM12 6.5v11l8-5.5z"/></svg><b>×2</b>';
    btn.addEventListener('click', e => { e.stopPropagation(); want = !want; try { sessionStorage.setItem('kpSpeed2', want ? '1' : ''); } catch (er) { /* без сховища */ } tick(); });
    document.body.appendChild(btn);
    return btn;
  }
  try { want = sessionStorage.getItem('kpSpeed2') === '1'; } catch (e) { /* без сховища */ }

  function tick() {
    const open = gameOpen();
    apply(want && open && !winnerUp() ? 2 : 1);
    const b = ensureBtn(); if (!b) return;
    b.classList.toggle('show', open);
    b.classList.toggle('on', want);
  }
  realSI(tick, 200);
  window.KPSpeed = { get speed() { return speed; }, toggle() { want = !want; tick(); }, set(on) { want = !!on; tick(); } };
})();
