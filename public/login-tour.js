// Слайдшоу режимів на стартовій сторінці: автоперемикання раз на 4,5 с, стрілки, крапки, свайп; пауза під курсором і у фоновій вкладці
(() => {
  const root = document.getElementById('tour'); if (!root) return;
  const slides = [...root.querySelectorAll('.tour-slide')], dotsEl = root.querySelector('.tour-dots');
  let i = 0, timer = null;
  const dots = slides.map((s, k) => {
    const d = document.createElement('button'); d.type = 'button'; d.className = 'tour-dot' + (k ? '' : ' on');
    d.setAttribute('aria-label', s.querySelector('b').textContent); d.onclick = () => { show(k); restart(); };
    dotsEl.appendChild(d); return d;
  });
  function show(k) {
    i = (k + slides.length) % slides.length;
    slides.forEach((s, n) => s.classList.toggle('on', n === i));
    dots.forEach((d, n) => d.classList.toggle('on', n === i));
    const nx = slides[(i + 1) % slides.length].querySelector('img'); if (nx.loading === 'lazy') nx.loading = 'eager';   // підвантажити наступний заздалегідь
  }
  const restart = () => { clearInterval(timer); timer = setInterval(() => { if (!document.hidden) show(i + 1); }, 4500); };
  root.querySelector('.prev').onclick = () => { show(i - 1); restart(); };
  root.querySelector('.next').onclick = () => { show(i + 1); restart(); };
  root.addEventListener('mouseenter', () => clearInterval(timer));
  root.addEventListener('mouseleave', restart);
  let x0 = null;
  root.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  root.addEventListener('touchend', e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) { show(i + (dx < 0 ? 1 : -1)); restart(); } });
  restart();
})();
