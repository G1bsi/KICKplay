/* ══════════════════════════════════════════════════════════════
   Підтвердження виходу з гри: «Закрыть» / ✕ / «Завершить» у будь-якому режимі
   більше не закривають гру з першого кліку — спершу питаємо.
   Ловимо лише кліки людини по цих кнопках (capture на document), тож програмні
   виклики close*Overlay() (зміна режиму, помилки завантаження) працюють як раніше.
   «Выйти» — вийти; Esc / «Остаться» / клік повз — лишитись (фокус на «Остаться», тож випадковий Enter теж лишає в грі).
   ══════════════════════════════════════════════════════════════ */
(function () {
  const SEL = [
    'button[onclick*="closeCashhuntOverlay"]', 'button[onclick*="closeRaceOverlay"]', 'button[onclick*="closeRouletteOverlay"]',
    'button[onclick*="closeRoyaleOverlay"]', 'button[onclick*="closeChatgameOverlay"]', 'button[onclick*="closeRevolverOverlay"]',
    'button[onclick*="closeMarblesOverlay"]', 'button[onclick*="closeF1Race"]', 'button[onclick*="closeDndOverlay"]',
    'button[onclick*="closePlinkoOverlay"]', '#mb2-close', '#mb2-close2', '#wheel-close'
  ].join(',');
  let pass = null, box = null, pending = null;

  function build() {
    if (box) return box;
    box = document.createElement('div');
    box.id = 'kp-exit';
    box.innerHTML = '<div class="kp-exit-card" role="dialog" aria-modal="true">' +
      '<div class="kp-exit-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5M12 16.5v.01"/><path d="M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg></div>' +
      '<b class="kp-exit-t">Выйти из игры?</b><p class="kp-exit-s">Текущая игра закроется.</p>' +
      '<div class="kp-exit-btns"><button type="button" class="kp-exit-stay">Остаться</button><button type="button" class="kp-exit-go">Выйти</button></div></div>';
    document.body.appendChild(box);
    box.addEventListener('click', e => { if (e.target === box) hide(false); });
    box.querySelector('.kp-exit-stay').addEventListener('click', () => hide(false));
    box.querySelector('.kp-exit-go').addEventListener('click', () => hide(true));
    return box;
  }
  function show(btn) {
    build(); pending = btn;
    box.classList.add('on');
    setTimeout(() => { const s = box.querySelector('.kp-exit-stay'); if (s) s.focus(); }, 0);   // за замовчуванням — «Остаться»
  }
  function hide(go) {
    if (!box) return;
    box.classList.remove('on');
    const b = pending; pending = null;
    if (go && b && b.isConnected) { pass = b; b.click(); pass = null; }
  }

  document.addEventListener('click', e => {
    const btn = e.target && e.target.closest ? e.target.closest(SEL) : null;
    if (!btn || btn === pass) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    show(btn);
  }, true);
  document.addEventListener('keydown', e => {
    if (!box || !box.classList.contains('on')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(false); }
  }, true);
})();
