/* ══════════════════════════════════════════════════════════════
   Kick і YouTube окремо (мультистрім): два списки учасників і два розіграші поруч.
   Перемикач «Kick и YouTube отдельно» — у «Регистрации», видно лише стрімерам із YouTube.
   • KPDuo.sides({min, drawn}) — хто грає: дві сторони ('main' — Kick/Twitch, 'yt' — YouTube) або одна;
     кожна: { key, all — увесь список для показу, elig — хто може виграти }
   • KPDuo.finish([{name, side, prize, source, proof}]) — записує обох переможців і показує картку на двох
   • KPDuo.reroll(side) — переграти лише одну сторону
   Режими: «Дефолт», «Револьвер», «Плинко» — одночасно; Cash Hunt — спершу табло Kick, потім YouTube.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const $ = id => document.getElementById(id);
  const low = s => String(s).toLowerCase();
  const st = () => (typeof state !== 'undefined' && state) || {};
  const key = () => 'kp_duo_' + (st().channel || 'main');
  let want = null, only = null, solo = null, toastT = 0;

  const avail = () => !!st().multistream && (!(st().youtube && st().youtube.off) || ytList().length > 0);
  const ytSet = () => new Set(st().ytPlayers || []);
  const ytList = () => { const y = ytSet(); return (st().participants || []).filter(n => y.has(n)); };
  function on() {
    if (!avail()) return false;
    if (want === null) { want = true; try { want = localStorage.getItem(key()) !== '0'; } catch (e) { /* без сховища */ } }
    return want;
  }
  function set(v) {
    want = !!v; try { localStorage.setItem(key(), want ? '1' : '0'); } catch (e) { /* без сховища */ }
    if (typeof phase !== 'undefined' && phase === 'idle') renderParticipants(st().participants || []);
  }
  // викликає app.js після кожного оновлення стану
  function sync() {
    const row = $('reg-duo-row'), box = $('reg-duo'); if (!row) return;
    row.style.display = avail() ? '' : 'none'; box.checked = on();
    if (solo && !$('duo-only')) chip();
  }
  const mainPlat = () => (st().platform === 'twitch' ? 'twitch' : 'kick');
  const plat = side => (side === 'yt' ? 'youtube' : mainPlat());
  const title = side => ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick' })[plat(side)];
  const tag = side => '<span class="duo-tag duo-' + plat(side) + '">' + platformIcon(plat(side)) + '<b>' + title(side) + '</b></span>';
  function split(list) { const y = ytSet(); return { main: list.filter(n => !y.has(n)), yt: list.filter(n => y.has(n)) }; }

  function sides(o) {
    const min = (o && o.min) || 1, all = st().participants || [];
    const drawn = o && o.drawn ? new Set(winnersHistory.map(w => low(w.name))) : null;
    const mk = (k, l) => ({ key: k, all: l, elig: (typeof blEligible === 'function' ? blEligible(l) : l).filter(n => !drawn || !drawn.has(low(n))) });
    if (!on()) return [mk(null, all)];
    const p = split(all), two = [mk('main', p.main), mk('yt', p.yt)], need = (o && o.elig) || 1, ok = s => s.all.length >= min && s.elig.length >= need;
    if (only || solo) return two.filter(s => s.key === (only || solo));
    const list = two.filter(ok);
    if (!list.length) return [];   // режим сам скаже, чого бракує (KPDuo.why)
    // друга сторона є, але зіграти не може — кажемо чому, щоб не виглядало як поломка
    const miss = two.find(s => !ok(s) && s.all.length);
    if (miss) toast(title(miss.key) + ': ' + (miss.all.length < min ? 'мало участников' : 'все уже выигрывали') + ' — играет только ' + title(list[0].key));
    return list;
  }

  // чому грати нема кому
  const why = min => ((st().participants || []).length ? ((min || 1) > 1 && Object.values(split(st().participants)).every(l => l.length < min) ? 'Нужно минимум ' + min + ' участника в одном из списков' : 'Все участники уже выпадали. Сбросьте розыгрыш и проведите новую регистрацию.') : 'Нет участников');
  const both = () => on() && !solo && Object.values(split(st().participants || [])).every(l => l.length);   // є кому грати на обох платформах
  function toast(text) {
    let el = $('duo-toast'); if (!el) { el = document.createElement('div'); el.id = 'duo-toast'; document.body.appendChild(el); }
    el.textContent = text; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 4500);
  }

  // ── переграти одну сторону / кнопки для цього ──
  function reroll(side) {
    if (typeof closeAnnounce === 'function') closeAnnounce();
    only = side;
    try { startGame(); } finally { only = null; }   // режими читають sides() одразу на старті
  }
  const ICO = '<svg class="kp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
  const rerollBtns = cls => ['main', 'yt'].map(s => '<button type="button" class="' + cls + '" onclick="KPDuo.reroll(\'' + s + '\')">' + ICO + 'Рерол ' + title(s) + '</button>').join('');

  // ── «Ролл» лише для однієї платформи (кнопка в шапці списку). Поки гру не закрили, «Рерол» і «Ещё раз» грають ту саму сторону ──
  // solo переживає перезавантаження сторінки: вибір карти в Батл Роялі саме її перезавантажує
  const SK = 'kp_duo_solo';
  let starting = false;
  try { solo = sessionStorage.getItem(SK) || null; } catch (e) { /* без сховища */ }
  function setSolo(v) { solo = v; try { v ? sessionStorage.setItem(SK, v) : sessionStorage.removeItem(SK); } catch (e) { /* без сховища */ } chip(); }
  const side1 = () => (solo && on() ? solo : null);
  // учасники цієї гри: усі або лише одна платформа
  const pool = () => { const l = st().participants || [], s = side1(); return s ? split(l)[s] : l; };
  const allows = p => { const s = side1(); return !s || (s === 'yt') === (p === 'youtube'); };
  const suffix = () => (side1() ? ' ' + title(side1()) : '');
  // плашка «Только YouTube», поки така гра на екрані
  let chipT = 0;
  function chip() {
    clearInterval(chipT);
    let el = $('duo-only'); if (!el) { el = document.createElement('div'); el.id = 'duo-only'; document.body.appendChild(el); }
    const s = side1(); el.className = s ? 'duo-' + plat(s) : ''; el.innerHTML = s ? platformIcon(plat(s)) + '<b>Только ' + title(s) + '</b>' : '';
    if (!s) return;
    el.classList.toggle('up', gameMode === 'royale');   // знизу ліворуч там мінімапа
    const upd = () => { const run = $('run-overlay'); el.classList.toggle('on', phase !== 'idle' || !!(run && run.classList.contains('visible'))); };
    upd(); chipT = setInterval(upd, 400);
  }
  const _start = window.startGame;
  window.startGame = function () { if (!starting && phase === 'idle') setSolo(null); return _start.apply(this, arguments); };   // СТАРТ — знову обидві
  function play(side) {
    if (phase !== 'idle') return;
    setSolo(side); starting = true;
    try { startGame(); } finally { starting = false; }
  }
  // «Колесо стрима» — не розіграш, там кнопок «Ролл» немає; у решті режимів — є
  const _mode = window.setGameMode;
  const modeCls = () => document.body.classList.toggle('duo-mode', gameMode !== 'wheel');
  window.setGameMode = function () { const r = _mode.apply(this, arguments); modeCls(); return r; };
  modeCls();

  // ── два списки учасників: шапка лишається на місці, перемальовується лише список, що змінився ──
  function lists(box, all, rows) {
    const p = split(all);
    let root = box.querySelector('.pduo');
    if (!root || root.dataset.main !== mainPlat()) {
      box.innerHTML = '<div class="pduo" data-main="' + mainPlat() + '">' + ['main', 'yt'].map(k =>
        '<section class="pduo-col duo-' + plat(k) + '" data-side="' + k + '"><header class="pduo-h">' + platformIcon(plat(k)) + '<h3>' + title(k) + '</h3><b class="pduo-n"></b>' +
        '<button type="button" class="pduo-roll" title="Разыграть только среди ' + title(k) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6L19 12z"/></svg>Ролл</button></header><div class="pduo-l"></div></section>').join('') + '</div>';
      root = box.querySelector('.pduo');
      root.querySelectorAll('.pduo-roll').forEach(b => { b.onclick = () => play(b.closest('.pduo-col').dataset.side); });
    }
    for (const k of ['main', 'yt']) {
      const col = root.querySelector('[data-side="' + k + '"]'), sig = p[k].join('\n');
      if (col._sig === sig) continue;
      col._sig = sig;
      col.querySelector('.pduo-n').textContent = p[k].length;
      col.querySelector('.pduo-roll').disabled = !p[k].length;
      const box2 = col.querySelector('.pduo-l'); let g = box2.querySelector('.participants-grid');
      if (!p[k].length) box2.innerHTML = '<div class="pduo-e">пока никого</div>';
      else { if (!g) { box2.innerHTML = '<div class="participants-grid"></div>'; g = box2.firstChild; } kpSyncRows(g, p[k], rows); }   // app.js: дописує лише новачків
    }
  }

  // ── картка на двох переможців ──
  let cards = [], raf = 0;
  const RING = 2 * Math.PI * 92;
  function hue(s) { let h = 2166136261; s = low(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 360; }
  function drop() { cancelAnimationFrame(raf); cards = []; document.querySelectorAll('#winner-announce .duo-row, #winner-announce .duo-close').forEach(e => e.remove()); $('winner-announce').classList.remove('duo'); }
  function card(w) {
    const el = document.createElement('div'); el.className = 'wa-stage duo-stage';
    el.innerHTML = tag(w.side) +
      '<div class="wa-hero"><div class="wa-rays" aria-hidden="true"></div><svg class="wa-ring" viewBox="0 0 200 200" aria-hidden="true"><circle class="wa-ring-bg" cx="100" cy="100" r="92"></circle><circle class="wa-ring-fg" cx="100" cy="100" r="92"></circle></svg>' +
      '<div class="wa-avatar"><span></span><img alt=""></div><div class="wa-timer kp-timer" data-st="idle"></div></div>' +
      '<div class="wa-card"><div class="wa-label">Победитель</div><div class="wa-name"></div>' + (w.prize ? '<div class="wa-prize">💰 ' + escapeHtml(w.prize) + '</div>' : '') + '</div>' +
      '<div class="wa-info"></div><div class="wa-msg" style="display:none"></div>' +
      '<div class="duo-foot">' + (w.proof && w.proof.url ? '<a class="wa-source is-link" target="_blank" rel="noopener"><span>Проверить рандом</span></a>' : '') +
      '<button type="button" class="duo-re duo-ban"></button><button type="button" class="duo-re" onclick="KPDuo.reroll(\'' + w.side + '\')">' + ICO + 'Рерол</button></div>';
    const q = s => el.querySelector(s);
    q('.wa-name').textContent = w.name;
    q('.wa-avatar').style.setProperty('--h', hue(w.name));
    q('.wa-avatar span').textContent = ((String(w.name).match(/[\p{L}\p{N}]/u) || ['?'])[0]).toUpperCase();
    const img = q('.wa-avatar img'); img.onload = () => { if (img.naturalWidth) img.classList.add('ok'); }; img.onerror = () => { img.style.display = 'none'; };
    img.src = w.warm || '/api/avatar/' + encodeURIComponent(w.name);
    if (w.proof && w.proof.url) q('.wa-source').href = w.proof.url;
    const ban = q('.duo-ban'), banned = () => typeof isBlacklisted === 'function' && isBlacklisted(w.name), lbl = () => { ban.textContent = banned() ? 'В блеклисте' : 'В блеклист'; ban.classList.toggle('on', banned()); };
    lbl(); ban.onclick = () => { if (window.blToggle) blToggle(w.name); lbl(); };
    return { name: w.name, side: w.side, el, ring: q('.wa-ring-fg'), timer: q('.wa-timer'), msg: q('.wa-msg'), info: q('.wa-info'), nameEl: q('.wa-name'), done: false };
  }
  // розмір одразу за пропорцією (ширина тексту росте разом із шрифтом), а не по 2 px із перерахунком сторінки на кожному кроці
  function fit(c) {
    const min = innerWidth < 760 ? 13 : 18;   // телефон: краще дрібніше, ніж остання літера на новому рядку
    const e = c.nameEl; e.style.whiteSpace = 'nowrap'; let fs = parseFloat(getComputedStyle(e).fontSize); const box = Math.max(e.parentElement.clientWidth - 48, e.clientWidth), w = e.scrollWidth;
    if (w > box && box > 0) { fs -= 2 * Math.max(0, Math.floor((fs - fs * box / w) / 2) - 1); e.style.fontSize = Math.max(min, fs) + 'px'; }
    while (e.scrollWidth > box && fs > min) { fs -= 2; e.style.fontSize = fs + 'px'; } if (e.scrollWidth > box) e.style.whiteSpace = '';
  }
  // підготовка першого показу (winner-card.js, kpAnnounceWarm): дві картки малюються невидимими, поки сайт у спокої; повертає, як прибрати
  function warm(pic) {
    const ov = $('winner-announce'); if (!on() || cards.length || ov.classList.contains('duo')) return () => {};
    const row = document.createElement('div'); row.className = 'duo-row';
    const two = ['main', 'yt'].map(side => card({ name: side === 'yt' ? 'GQ_kick' : 'Kick', side, warm: side === 'yt' ? 'data:,' : pic, proof: { url: '#' } }));   // одна з фото, друга з літерою
    two.forEach(c => { row.appendChild(c.el); setKpTimer(c.timer, 'running', 60); });
    ov.classList.add('duo'); ov.appendChild(row);
    return () => { row.remove(); if (!cards.length) ov.classList.remove('duo'); };
  }
  function show(list, seconds, confirmOn) {
    const ov = $('winner-announce');
    if (typeof closeAnnounce === 'function') closeAnnounce();
    drop();
    $('wa-name').textContent = '—';
    const row = document.createElement('div'); row.className = 'duo-row';
    cards = list.map(card); cards.forEach(c => row.appendChild(c.el));
    ov.insertBefore(row, ov.querySelector('.duo-close') || null);
    if (!ov.querySelector('.duo-close')) { const b = document.createElement('button'); b.className = 'wa-close duo-close'; b.type = 'button'; b.textContent = 'Закрыть'; b.onclick = () => closeAnnounce(); ov.appendChild(b); }
    ov.classList.remove('expiring', 'answered', 'timeout', 'no-timer', 'wa-warm'); ov.classList.add('duo'); void ov.offsetWidth; ov.classList.add('visible');
    cards.forEach(c => { fit(c); if (window.kpWinnerInfo) kpWinnerInfo(c.info, c.name); });
    if (window.kpWinConfetti) kpWinConfetti();
    if (!(confirmOn && seconds > 0)) return;
    const t0 = Date.now(); let last = -1, drawn = 0;
    const step = () => {
      if (!ov.classList.contains('visible') || !ov.classList.contains('duo')) return;
      const left = Math.max(0, seconds - (Date.now() - t0) / 1000), sec = Math.ceil(left);
      const off = RING * (1 - left / seconds), move = off - drawn >= 0.33 || left <= 0; if (move) drawn = off;   // як у winner-card.js: перемальовуємо, коли зрушення видно
      for (const c of cards) if (!c.done) {
        if (move) c.ring.style.strokeDashoffset = off.toFixed(1);
        c.el.classList.toggle('expiring', left <= 10 && left > 0); c.el.classList.toggle('timeout', left <= 0);
        if (sec !== last) setKpTimer(c.timer, left <= 0 ? 'timeout' : left <= 10 ? 'expiring' : 'running', sec);
      }
      last = sec;
      if (left > 0 && cards.some(c => !c.done)) raf = requestAnimationFrame(step);
    };
    step();
  }
  // повідомлення переможця — у його картку
  function message(name, text) {
    const c = cards.find(x => low(x.name) === low(name)); if (!c) return;
    const w = winnersHistory.find(x => low(x.name) === low(name));
    c.done = true; c.el.classList.remove('expiring', 'timeout'); c.el.classList.add('answered');
    setKpTimer(c.timer, 'answered'); c.msg.style.display = '';
    if (w && w.msgs && w.msgs.length) { c.msg.classList.add('wa-log'); c.msg.innerHTML = kpLogHtml(w, 'wa-line'); c.msg.scrollTop = c.msg.scrollHeight; }
    else c.msg.innerHTML = parseChatContent(String(text));
  }

  function finish(list) {
    const seconds = getConfirmSeconds(), confirmOn = $('toggle-confirm').checked && seconds > 0;
    for (const w of list) addWinner(w.name, { side: w.side, quiet: true });   // список, чат-анонс і таймер відповіді — як завжди, без загальної картки
    show(list, seconds, confirmOn);
  }
  // ролл для кожної сторони по черзі: адресу перевірки random.org app.js тримає одну на всіх — забираємо її одразу після свого ролла
  let chain = Promise.resolve();
  function roll(fn) {
    const p = chain.then(async () => { const v = await fn(); return { v, source: lastRollSource, proof: lastRollProof }; });
    chain = p.catch(() => {}); return p;
  }

  // ── підключення до загальної картки ──
  const o = { show: window.showAnnounce, msg: window.updateAnnounceMsg, log: window.updateWinnerLogViews, close: window.closeAnnounce };
  window.showAnnounce = function () { drop(); return o.show.apply(this, arguments); };
  window.updateAnnounceMsg = function (name, text) { const r = o.msg.apply(this, arguments); message(name, text); return r; };
  window.updateWinnerLogViews = function (w) { const r = o.log.apply(this, arguments); if (w && w.msgs && w.msgs.length) message(w.name, w.message); return r; };
  window.closeAnnounce = function () { const r = o.close.apply(this, arguments); drop(); return r; };

  window.KPDuo = { on, both, set, sync, sides, why, split, tag, title, plat, reroll, play, pool, allows, suffix, only: side1, lists, rerollBtns, finish, roll, toast, warm, get cards() { return cards; } };
})();
