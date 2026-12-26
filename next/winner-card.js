/* ══════════════════════════════════════════════════════════════
   Заставка переможця «Золота картка» — надбудова над showAnnounce / updateAnnounceMsg /
   closeAnnounce з app.js (вони й далі ведуть таймер, чат-перевірку і random.org).
   Тут лише показ: аватарка Kick (або кольорова літера), кільце-таймер, що плавно спадає
   (останні 10 с — червоне, після відповіді — зелене повне), конфеті на canvas.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const RING = 2 * Math.PI * 92;                         // довжина кола в SVG (r = 92)
  const orig = { show: window.showAnnounce, msg: window.updateAnnounceMsg, close: window.closeAnnounce };
  if (typeof orig.show !== 'function') return;
  const $ = id => document.getElementById(id);
  let loop = 0, fxLoop = 0, parts = [];

  function hueOf(s) { let h = 2166136261; s = String(s).toLowerCase(); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 360; }

  function setAvatar(name) {
    const av = $('wa-avatar'), img = $('wa-av-img'), letter = $('wa-av-letter');
    if (!av) return;
    av.style.setProperty('--h', hueOf(name));
    letter.textContent = ((String(name).match(/[\p{L}\p{N}]/u) || ['?'])[0]).toUpperCase();
    img.classList.remove('ok'); img.style.display = '';
    img.onload = () => { if (img.naturalWidth) img.classList.add('ok'); };
    img.onerror = () => { img.style.display = 'none'; };
    img.src = '/api/avatar/' + encodeURIComponent(name);
  }

  // ── кільце-таймер: плавно, а не стрибками по секунді ──
  function runRing(seconds) {
    cancelAnimationFrame(loop);
    const ov = $('winner-announce'), ring = $('wa-ring'), t0 = performance.now(); let drawn = 0;
    const step = () => {
      if (!ov.classList.contains('visible') || ov.classList.contains('answered')) return;
      const left = Math.max(0, seconds - (performance.now() - t0) / 1000);
      // кільце зі світінням перемальовуємо, лише коли воно зрушило бодай на третину точки: на хвилинному таймері це втричі рідше, а на вигляд те саме
      const off = RING * (1 - left / seconds); if (off - drawn >= 0.33 || left <= 0) { drawn = off; ring.style.strokeDashoffset = off.toFixed(1); }
      ov.classList.toggle('expiring', left <= 10 && left > 0);
      if (left <= 0) { ov.classList.remove('expiring'); ov.classList.add('timeout'); return; }
      loop = requestAnimationFrame(step);
    };
    loop = requestAnimationFrame(step);
  }

  // ── конфеті: золото + зелень, вилітають з-за аватарки й повільно опадають ──
  function confetti() {
    const cv = $('wa-fx'); if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    // з-за кожної видимої аватарки (на картці двох переможців їх дві — duo.js)
    const from = [...document.querySelectorAll('#winner-announce .wa-hero')].filter(h => h.clientWidth).map(h => { const r = h.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    if (!from.length) from.push([W / 2, H / 3]);
    const COLS = ['#ffc93d', '#ffe48a', '#ff9f1c', '#53fc18', '#9dff6b', '#ffffff', '#8b5cf6'];
    parts = [];
    for (let i = 0; i < 160; i++) {
      const [ox, oy] = from[i % from.length], a = Math.random() * Math.PI * 2, v = 260 + Math.random() * 620;
      parts.push({ x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 220, r: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
        s: 6 + Math.random() * 8, c: COLS[i % COLS.length], life: 2.4 + Math.random() * 1.6, sway: Math.random() * 6 });
    }
    cancelAnimationFrame(fxLoop);
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.vx *= 1 - 1.6 * dt; p.vy = p.vy * (1 - 1.2 * dt) + 520 * dt;
        p.x += (p.vx + Math.sin(now / 300 + p.sway) * 30) * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.life -= dt;
        if (p.life <= 0 || p.y > H + 20) { parts.splice(i, 1); continue; }
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.globalAlpha = Math.min(1, p.life);
        ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, (p.s / 2) * (0.35 + 0.65 * Math.abs(Math.sin(p.r * 2))));
        ctx.restore();
      }
      if (parts.length) fxLoop = requestAnimationFrame(step); else ctx.clearRect(0, 0, W, H);
    };
    fxLoop = requestAnimationFrame(step);
  }

  // нік — в один рядок, поки шрифт не стане замалим (тоді вже переносимо)
  function fitName() {
    const el = $('wa-name'); if (!el) return;
    el.style.fontSize = ''; el.style.whiteSpace = 'nowrap';
    const box = el.parentElement.clientWidth - 68, min = innerWidth < 760 ? 13 : 30;   // на телефоні нік цілим рядком, а не розірваний посередині
    let fs = parseFloat(getComputedStyle(el).fontSize); const w = el.scrollWidth;
    // розмір одразу за пропорцією, а далі — дотиск по 2 px: сторінка перераховується раз-два, а не двадцять
    if (w > box && box > 0) { fs -= 2 * Math.max(0, Math.floor((fs - fs * box / w) / 2) - 1); fs = Math.max(min, fs); el.style.fontSize = fs + 'px'; }
    while (el.scrollWidth > box && fs > min) { fs -= 2; el.style.fontSize = fs + 'px'; }
    if (el.scrollWidth > box) el.style.whiteSpace = '';
  }

  // ── інфо про переможця з Kick: акаунт, фоловінг, саб (/api/userinfo/<нік>) ──
  let infoSeq = 0;
  function ago(iso) {
    const d = new Date(iso); if (isNaN(d)) return null;
    const days = Math.max(0, Math.floor((Date.now() - d) / 864e5));
    const y = Math.floor(days / 365), m = Math.floor((days % 365) / 30.44);
    const date = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const span = y ? y + ' г.' + (m ? ' ' + m + ' мес.' : '') : m ? m + ' мес.' : days + ' дн.';
    return { date, span, days };
  }
  function chip(cls, k, v, title) {
    return '<div class="wa-ic ' + cls + '"' + (title ? ' title="' + title + '"' : '') + '>' + (k ? '<span>' + k + '</span>' : '') + '<b>' + v + '</b></div>';
  }
  function setInfo(name) {
    let box = document.querySelector('#winner-announce .wa-info');
    if (!box) { box = document.createElement('div'); box.className = 'wa-info'; const card = document.querySelector('#winner-announce .wa-card'); if (card) card.insertAdjacentElement('afterend', box); }
    if (!box) return;
    fillInfo(box, name, () => ++infoSeq, () => infoSeq);
  }
  // заповнює будь-який контейнер плашками інфо (і в інших режимах: Бонусбуря, Батл Рояль, Нищий кейс)
  function fillInfo(box, name, next, cur) {
    box.innerHTML = ''; box.classList.remove('show');
    if (!name) return;
    const my = next(), infoSeq_ = cur;
    // платформа переможця (Kick / YouTube) — першою плашкою, одразу; ютуберів на Kick не шукаємо (там може бути інша людина)
    const plat = window.kpPlatform ? kpPlatform(name) : 'kick';
    const platChip = !window.KP_MULTI ? '' : '<div class="wa-ic plat">' + (window.platformIcon ? platformIcon(plat) : '') + '<b>' + (plat === 'youtube' ? 'YouTube' : plat === 'twitch' ? 'Twitch' : 'Kick') + '</b></div>';
    box.innerHTML = platChip; if (platChip) box.classList.add('show');
    if (plat === 'youtube' || plat === 'twitch') return;   // дані акаунта є лише для Kick
    // Kick час від часу відповідає помилкою — до 3 спроб із паузою
    const load = (n) => fetch('/api/userinfo/' + encodeURIComponent(name), { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null).catch(() => null)
      .then(j => (j && j.ok) || n <= 1 || my !== infoSeq_() ? j : new Promise(res => setTimeout(res, 2200)).then(() => load(n - 1)));
    load(3)
      .then(j => {
        if (my !== infoSeq_() || !j || !j.ok) return;
        const out = [];
        const a = j.createdAt && ago(j.createdAt);
        if (a) out.push(a.days < 30 ? chip('warn', 'Новый аккаунт', a.span, 'Создан ' + a.date) : chip('', 'Аккаунт', a.date + ' · ' + a.span));
        const f = j.followingSince && ago(j.followingSince);
        if (f) out.push(chip(f.days < 1 ? 'warn' : 'ok', 'Отслеживает', 'с ' + f.date + ' · ' + f.span));
        else if (!j.owner) out.push(chip('warn', '', 'Не отслеживает'));
        if (j.subMonths > 0) out.push(chip('gold', 'Саб', j.subMonths + ' мес.'));
        if (j.moderator) out.push(chip('mod', 'Роль', 'модератор'));
        if (j.banned) out.push(chip('warn', 'Статус', 'забанен'));
        box.innerHTML = platChip + out.join('');
        if (platChip || out.length) box.classList.add('show');
      });
  }

  window.kpWinnerInfo = function (box, name) {
    if (!box) return;
    box._seq = box._seq || 0;
    fillInfo(box, name, () => ++box._seq, () => box._seq);
  };

  window.kpWinConfetti = confetti;
  // ── перший показ без ривка: картка один раз малюється майже прозорою, поки сайт стоїть у спокої (kpCalm в app.js).
  // Перше розмиття, світіння й тінь відеокарта «збирає» 100–200 мс — раніше це випадало саме на мить перемоги
  window.kpAnnounceWarm = function () {
    const ov = $('winner-announce'); if (!ov || ov.classList.contains('visible') || ov._warm) return;
    ov._warm = true;
    $('wa-name').textContent = 'Kick'; $('wa-av-letter').textContent = 'K'; if (typeof setKpTimer === 'function') setKpTimer($('wa-timer'), 'running', 60);
    // справжнє фото теж: обрізана колом картинка — окрема робота для відеокарти (беремо ту, що вже на сторінці)
    const pic = '/assets/img/modes/roulette.webp?v=20261125', img = $('wa-av-img'); img.style.display = ''; img.src = pic; img.classList.add('ok');
    ov.classList.add('wa-warm');
    const cv = $('wa-fx'), c = cv && cv.getContext('2d'); const t0 = performance.now(); let n = 0, undo = null;
    if (c) { cv.width = cv.clientWidth; cv.height = cv.clientHeight; }
    const step = () => {
      if (!ov.classList.contains('wa-warm')) { if (undo) undo(); return; }      // справжня картка вже на екрані
      if (c) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); c.translate(80 + n, 80); c.rotate(n * 0.3); c.globalAlpha = 0.5; c.fillStyle = '#ffc93d'; c.fillRect(-7, -3, 14, 6); }
      const t = performance.now() - t0; n++; ov.querySelectorAll('.wa-ring-fg').forEach(r => { r.style.strokeDashoffset = 2 + n * 0.4; });   // розімкнуте кільце малюється інакше, ніж повне
      // за часом, а не за кадрами: відеокарта мусить встигнути домалювати
      if (t > 600 && !undo && window.KPDuo && KPDuo.warm) undo = KPDuo.warm(pic);      // картка на двох — після звичайної, щоб пауза не складалась в одну
      if (t < 1300) return requestAnimationFrame(step);
      if (undo) undo(); $('wa-ring').style.strokeDashoffset = 0; img.classList.remove('ok'); img.removeAttribute('src');
      if (c) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); }
      ov.classList.remove('wa-warm'); if (typeof setKpTimer === 'function') setKpTimer($('wa-timer'), 'idle');
    };
    requestAnimationFrame(step);
  };
  window.spawnParticles = function () {};              // старі CSS-частинки замінює canvas-конфеті

  window.showAnnounce = function (name, seconds, confirmOn) {
    const ov = $('winner-announce');
    ov.classList.remove('answered', 'timeout', 'expiring', 'no-timer', 'wa-warm');
    $('wa-timer').style.display = '';                  // updateAnnounceMsg минулого разу його ховав
    $('wa-ring').style.strokeDashoffset = '0';
    setAvatar(name);
    setInfo(name);
    // виграш (Плинко передає суму через window.WA_PRIZE) — золотий бейдж під ніком
    let pz = document.querySelector('#winner-announce .wa-prize');
    if (!pz) { pz = document.createElement('div'); pz.className = 'wa-prize'; const card = document.querySelector('#winner-announce .wa-card'); if (card) card.appendChild(pz); }
    if (pz) { pz.textContent = window.WA_PRIZE ? '💰 ' + window.WA_PRIZE : ''; pz.style.display = window.WA_PRIZE ? '' : 'none'; }
    window.WA_PRIZE = null;
    const r = orig.show.apply(this, arguments);
    // перезапуск анімацій появи, якщо заставка вже була відкрита
    ov.classList.remove('visible'); void ov.offsetWidth; ov.classList.add('visible');
    if (confirmOn && seconds > 0) runRing(seconds); else ov.classList.add('no-timer');
    fitName();
    confetti();
    return r;
  };

  window.updateAnnounceMsg = function (name, message) {
    const r = orig.msg.apply(this, arguments);
    const ov = $('winner-announce'), m = $('wa-msg');
    if (ov.classList.contains('visible') && m && m.style.display !== 'none' && m.textContent) {
      cancelAnimationFrame(loop);
      ov.classList.remove('expiring', 'timeout'); ov.classList.add('answered');
    }
    return r;
  };

  window.closeAnnounce = function () {
    cancelAnimationFrame(loop); cancelAnimationFrame(fxLoop); parts = []; infoSeq++;
    const cv = $('wa-fx'); if (cv) { const c = cv.getContext('2d'); c && c.clearRect(0, 0, cv.width, cv.height); }
    $('winner-announce').classList.remove('answered', 'timeout', 'expiring', 'no-timer');
    return orig.close.apply(this, arguments);
  };
})();
