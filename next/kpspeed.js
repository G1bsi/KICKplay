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
  let speed = 1;                    // швидкість, до якої йдемо
  // перемикання не миттєве: різке 2 → 1 виглядало так, ніби гра на секунду зупинилась. RAMP мс швидкість плавно міняється від from до speed
  const RAMP = 700;
  let from = 1, base = realNow(), vbase = base;
  // ігровий час у мить r. r < base — кадр почався ще до перемикання (компʼютер під навантаженням): та частина йде за старою швидкістю
  function at(r) {
    const d = r - base;
    if (d <= 0) return vbase + d * from;
    if (d < RAMP) return vbase + d * from + (speed - from) * d * d / (2 * RAMP);
    return vbase + RAMP * (from + speed) / 2 + (d - RAMP) * speed;
  }
  const vnow = () => at(realNow());
  // скільки справжніх мс мине, поки ігровий час пройде ms: паузи між кроками мають збігатися з анімаціями і під час плавного переходу
  function realMs(ms) {
    const r = realNow(), need = at(r) + ms - vbase, full = RAMP * (from + speed) / 2;
    if (need >= full) return Math.max(0, base + RAMP + (need - full) / speed - r);
    return Math.max(0, base + 2 * need / (from + Math.sqrt(from * from + 2 * (speed - from) * need / RAMP)) - r);
  }
  function apply(s) {
    if (s === speed) return;
    const r = realNow(), v = at(r), k = Math.min(1, (r - base) / RAMP);
    from += (speed - from) * k; base = r; vbase = v; speed = s;
  }
  // час самого кадру; назад ніколи не йде — інакше від частих натискань ×2 стрічка стрибала між різними ніками
  let lastEven = 0;
  function even(ts) { lastEven = Math.max(lastEven, at(ts)); return lastEven; }

  perf.now = vnow;
  // другий аргумент — рівний час самого кадру (від екрана), а не мить, коли браузер дійшов до коду: за ним рух без дрібних ривків
  window.requestAnimationFrame = cb => realRAF(ts => cb(vnow(), even(ts)));
  window.setTimeout = function (fn, ms) {
    const args = Array.prototype.slice.call(arguments, 2);
    const d = ms > 0 && (speed > 1 || (from !== speed && realNow() - base < RAMP)) ? realMs(+ms) : ms;
    return realST.apply(window, [fn, d].concat(args));
  };

  // ігрові оверлеї: якщо хоч один відкритий — гра йде (без «Бонусбурі с чатом» — там темп задає чат, і без Батл Рояля — у фіналі своя кнопка швидкості)
  // у Дефолті, Крейзи й Нищому кейсі кнопки немає, у Револьвері є — так вирішив власник
  const OVERLAYS = ['revolver-overlay', 'cashhunt-overlay', 'mb2-overlay', 'marbles-overlay', 'plinko-overlay', 'race-overlay', 'f1-overlay'];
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
