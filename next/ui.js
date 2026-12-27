/* ══════════════════════════════════════════════════════════════
   KICKplay — тонкий шар інтерфейсу для нового каркаса (редизайн 2026-11).
   Логіку не чіпає: лише будує плитки режимів із GAME_MODES (app.js),
   дзеркалить лічильники у топбар і прикрашає рядки учасників
   аватаркою-ініціалом. Усе — через MutationObserver на вузлах, які
   оновлює app.js, тож старий код працює як раніше.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const $ = id => document.getElementById(id);

  // ── плитки режимів: клік = той самий setGameMode, що й стрілки каруселі ──
  // свій колір (RGB) і короткий підпис для кожного режиму
  const MODE_IMG = new Set(['guess', 'br3', 'gp', 'eggs', 'roulette', 'revolver', 'cashhunt', 'royale', 'chatgame', 'marbles', 'plinko', 'dnd', 'wheel', 'stake']);
  const MODE_LOOK = {
    roulette: { c: '255,196,61', sub: 'рулетка' },
    revolver: { c: '255,92,92', sub: 'барабан' },
    cashhunt: { c: '255,142,60', sub: 'тир мишеней' },
    royale:   { c: '168,120,255', sub: 'выживание' },
    chatgame: { c: '80,190,255', sub: 'решает чат' },
    marbles:  { c: '255,110,200', sub: 'гонка шаров' },
    plinko:   { c: '84,226,140', sub: 'иксы · DOUBLE' },
    dnd:      { c: '255,190,80', sub: 'кейсы · банкир' },
    wheel:    { c: '255,120,60', sub: 'колесо стрима' },
    stake:    { c: '255,190,70', sub: 'колесо · 3 бонуса' },
    eggs:     { c: '255,150,190', sub: 'играют зрители' },
    gp:       { c: '255,74,52', sub: 'гонка болидов' },
    br3:      { c: '120,190,90', sub: 'играют зрители' },
    guess:    { c: '150,110,255', sub: 'слово или число' },
    race:     { c: '255,214,90', sub: 'гонка' },
  };
  /* вкладки панелі — категорії розіграшів: «Рандом» — переможця вибирає випадок, «С чатом» — грають глядачі,
     «Интерактив» — переможець розіграшу грає на приз, «Другое» — не розіграші (group: 'other', напр. «Колесо стрима»).
     Порожня категорія не показується; режим без запису тут іде в «Рандом». */
  const CATS = [['rand', 'Рандом'], ['chat', 'С чатом'], ['bonus', 'Интерактив'], ['other', 'Другое']];
  const CAT_OF = { royale: 'chat', br3: 'chat', eggs: 'chat', gp: 'chat', guess: 'chat', dnd: 'bonus', stake: 'bonus' };
  let modeTab = null, lastMode = null, gridRO = null;
  const groupOf = m => !m ? 'rand' : m.group === 'other' ? 'other' : CAT_OF[m.id] || 'rand';
  // вкладка одразу вмикає режим зі свого списку (той, що був вибраний у ній востаннє, або перший доступний): інакше активним
  // лишався режим сусідньої вкладки, і СТАРТ на «Другое» запускав розіграш («Нет участников») замість колеса
  const tabMode = {};
  function setModeTab(tab) {
    if (tab === modeTab) return;
    const cur = typeof gameMode !== 'undefined' ? GAME_MODES.find(x => x.id === gameMode) : null;
    if (cur) tabMode[groupOf(cur)] = cur.id;
    modeTab = tab;
    if (!cur || groupOf(cur) !== tab) {
      const pick = GAME_MODES.find(m => m.id === tabMode[tab] && !m.off && groupOf(m) === tab) || GAME_MODES.find(m => groupOf(m) === tab && !m.off);
      if (pick && typeof setGameMode === 'function') setGameMode(pick.id);
    }
    buildModeTiles();
  }
  function buildModeTiles() {
    const grid = $('mode-grid');
    if (!grid || typeof GAME_MODES === 'undefined') return;
    const cats = CATS.filter(c => GAME_MODES.some(m => groupOf(m) === c[0]));
    if (modeTab === null) modeTab = groupOf(GAME_MODES.find(x => x.id === (typeof gameMode !== 'undefined' ? gameMode : null)));
    if (!cats.some(c => c[0] === modeTab)) modeTab = cats[0][0];
    const tabs = $('mode-tabs');
    if (tabs) {
      tabs.hidden = cats.length < 2;
      const key = cats.map(c => c[0]).join();
      if (tabs._key !== key) { tabs._key = key; tabs.innerHTML = cats.map(c => '<button type="button" role="tab" data-tab="' + c[0] + '">' + c[1] + '</button>').join(''); }
      tabs.querySelectorAll('button[data-tab]').forEach(b => {
        const on = b.dataset.tab === modeTab;
        b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.onclick = () => setModeTab(b.dataset.tab);
      });
    }
    // той самий набір плиток — не будуємо вдруге (після load і відповідей сервера сюди приходять по кілька разів)
    const sig = modeTab + '|' + GAME_MODES.map(m => m.id + (m.off ? '-' : '') + (m.beta ? 'b' : '') + m.label).join();
    if (grid._sig === sig && grid.children.length) return syncMode();
    grid._sig = sig;
    grid.innerHTML = '';
    for (const m of GAME_MODES) {
      if (groupOf(m) !== modeTab) continue;
      const b = document.createElement('button');
      const look = MODE_LOOK[m.id] || { c: '120,255,90', sub: '' };
      b.type = 'button'; b.className = 'mode-tile'; b.dataset.mode = m.id;
      b.style.setProperty('--mc', look.c);
      // велика розтягнута напівпрозора емодзі на пів плитки, назва — поверх неї
      b.innerHTML = '<span class="mt-ico" aria-hidden="true"></span><span class="mt-text"><span class="mt-label"></span></span>';
      // іконка-картинка режиму (public/img/modes/<id>.webp); нема файлу — лишається емодзі
      const ico = b.querySelector('.mt-ico');
      if (MODE_IMG.has(m.id)) {
        const img = new Image(); img.alt = ''; img.decoding = 'async';
        img.onerror = () => { b.classList.remove('mt-has-img'); img.remove(); ico.textContent = m.icon; };
        img.src = '/assets/img/modes/' + m.id + '.webp?v=20261225b';
        ico.appendChild(img); b.classList.add('mt-has-img');
      } else ico.textContent = m.icon;
      const lab = b.querySelector('.mt-label'); lab.textContent = m.label;
      if (m.beta) { const t = document.createElement('span'); t.className = 'mt-beta'; t.textContent = 'бета'; lab.appendChild(t); }
      if (m.off) { b.classList.add('mt-off'); b.title = 'Временно недоступен'; b.disabled = true; }
      else b.onclick = () => {
        if (typeof setGameMode === 'function') setGameMode(m.id);
        // у режиму є свої налаштування (#gp-field) — докручуємо пульт, щоб вони не лишилися під кнопкою СТАРТ
        const f = $(m.id + '-field'), st = f && f.closest('.stack'); if (st) st.scrollTo({ top: st.scrollHeight, behavior: 'smooth' });
      };
      grid.appendChild(b);
    }
    // шостий ряд плиток: на невисокому екрані вони трохи нижчі — час на відповідь, як і раніше, видно без прокрутки
    if (grid.children.length > 10) for (const t of grid.children) t.style.minHeight = 'clamp(52px, 5.6vh, 64px)';
    // емодзі розтягується рівно на ліву половину плитки (ширина плиток залежить від ширини колонки)
    // спершу міряємо всі плитки, потім пишемо: упереміш браузер перераховував усю сторінку на кожну плитку
    const fit = () => { const all = [...grid.querySelectorAll('.mode-tile')], size = all.map(t => [t.clientWidth * (t.matches(':last-child:nth-child(odd)') ? 0.3 : 0.5), t.clientHeight]); all.forEach((t, i) => {
      const [half, h] = size[i]; if (!half) return;
      t.style.setProperty('--sx', Math.max(1.15, Math.min(2.5, half / 56)).toFixed(3));   // >2.5 — емодзі вже нечитабельна
      // картинка — рівномірно збільшена (не розтягнута) до половини плитки, але не більше ~1.75 висоти плитки
      t.style.setProperty('--isz', Math.round(Math.max(64, Math.min(half, h * 1.75))) + 'px');
    }); };
    // спостерігач сам кличе fit одразу після підключення — уже в кінці кадру, коли розкладку все одно пораховано
    if (window.ResizeObserver) { if (gridRO) gridRO.disconnect(); gridRO = new ResizeObserver(fit); gridRO.observe(grid); } else fit();
    syncMode();
  }
  function syncMode() {
    const cur = typeof gameMode !== 'undefined' ? gameMode : null;
    // режим змінили (плиткою, стрілками чи кодом) — показати вкладку, де він лежить
    if (cur !== lastMode) {
      lastMode = cur;
      const g = typeof GAME_MODES !== 'undefined' ? GAME_MODES.find(x => x.id === cur) : null;
      if (g && modeTab !== null && groupOf(g) !== modeTab) { modeTab = groupOf(g); buildModeTiles(); return; }
    }
    document.querySelectorAll('.mode-tile').forEach(t => t.classList.toggle('active', t.dataset.mode === cur));
    const m = (typeof GAME_MODES !== 'undefined' && GAME_MODES.find(x => x.id === cur)) || null;
    const v = $('tstat-mode'); if (v) v.textContent = m ? m.icon + ' ' + m.label : '—';
  }

  // ── лічильники в топбарі ──
  function mirror(srcId, dstId) {
    const s = $(srcId), d = $(dstId); if (!s || !d) return;
    const upd = () => { d.textContent = s.textContent || '0'; };
    upd(); new MutationObserver(upd).observe(s, { childList: true, characterData: true, subtree: true });
  }

  // ── учасники: кольорова аватарка з першою літерою ніка (колір — від хеша ніка) ──
  function hueOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 360; }
  let lastCount = 0;
  // стан аватарок між перемальовуваннями списку (app.js оновлює його кожні 2 с):
  // 'ok' — фото є (з кешу браузера, без мигання), 'none' — фото немає, більше не питаємо
  const AV = new Map();
  // нові фото вантажаться по черзі: не більше 3 одночасно, лише для видимих рядків і не під час гри —
  // десятки запитів разом займали всі з'єднання, і модель режиму чекала в черзі
  const avUrl = kpAvUrl, avKey = n => kpPlatNow() + ':' + n.toLowerCase(), avBusy = new Set();
  let avT = 0;
  function avLater(ms) { if (!avT) avT = setTimeout(avPump, ms); }
  function avPump() {
    avT = 0;
    const box = $('main-box'); if (!box) return;
    if (typeof phase !== 'undefined' && phase !== 'idle') return avLater(1000);
    const b = box.getBoundingClientRect();
    // дивимось лише на рядки, що видно (рядки йдуть згори вниз — нижче екрана далі не шукаємо): на тисячі учасників
    // повний прохід після кожної аватарки коштував кілька мілісекунд
    const seen = [];
    for (const g of box.querySelectorAll('.participants-grid')) for (const row of g.children) {
      const r = row.getBoundingClientRect();
      if (r.top > b.bottom + 150) break;
      if (r.bottom >= b.top - 150) seen.push(row);
    }
    for (const row of seen) {
      const img = row.querySelector('img.p-img[data-n]'); if (!img) continue;
      if (avBusy.size >= 3) return;
      const name = img.dataset.n, key = avKey(name), st = AV.get(key);
      if (st === 'none') { img.remove(); continue; }
      if (st === 'ok') { delete img.dataset.n; img.src = avUrl(name); img.classList.add('ok'); img.parentNode.classList.add('pic'); continue; }
      if (avBusy.has(key)) continue;
      avBusy.add(key);
      const t = new Image(), end = ok => { AV.set(key, ok ? 'ok' : 'none'); avBusy.delete(key); avLater(0); };
      t.onload = () => end(true); t.onerror = () => end(false); t.src = avUrl(name);
    }
  }
  function decorate() {
    const rows = $('main-box').getElementsByClassName('participant-row');
    $('main-box').querySelectorAll('.participant-row:not([data-av])').forEach(r => {
      r.dataset.av = '1';
      const nameEl = r.querySelector('span:last-child'); if (!nameEl) return;
      const name = nameEl.textContent.trim();
      nameEl.classList.add('p-name');
      const av = document.createElement('span');
      av.className = 'p-av'; av.textContent = (name.match(/[\p{L}\p{N}]/u) || ['?'])[0];
      av.style.setProperty('--h', hueOf(name.toLowerCase()));
      // справжня аватарка Kick (сервер віддає редирект на картинку); літера лишається під нею,
      // якщо фото немає або воно не вантажиться
      const key = avKey(name), st = AV.get(key);
      if (st !== 'none') {
        const img = document.createElement('img');
        img.className = 'p-img'; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
        if (st === 'ok') { img.src = avUrl(name); img.classList.add('ok'); av.classList.add('pic'); }
        else { img.dataset.n = name; avLater(60); }
        av.appendChild(img);
      }
      r.insertBefore(av, r.firstChild);
    });
    // найсвіжіший учасник (перший рядок — список розвернутий) підсвічений, поки приходять нові
    if (document.querySelector('#main-box .pduo')) { lastCount = rows.length; return; }   // два списки — без підсвітки найсвіжішого
    // рядки живуть далі, а не малюються наново, тож зі вчорашнього «найсвіжішого» підсвітку знімаємо самі
    if (rows.length !== lastCount) for (const r of $('main-box').querySelectorAll('.participant-row.fresh')) if (r !== rows[0]) r.classList.remove('fresh');
    if (rows.length > lastCount && rows[0]) rows[0].classList.add('fresh');
    else if (rows[0] && rows.length === lastCount && document.body.dataset.fresh === '1') rows[0].classList.add('fresh');
    document.body.dataset.fresh = rows.length > lastCount ? '1' : (document.body.dataset.fresh || '0');
    lastCount = rows.length;
  }

  // ── «● регистрация» біля заголовка учасників, поки йде реєстрація ──
  function syncReg() {
    const b = $('btn-reg-toggle'); if (!b) return;
    document.body.classList.toggle('reg-open', b.classList.contains('btn-red'));
  }

  function init() {
    buildModeTiles();
    const mc = $('mode-current');
    if (mc) new MutationObserver(syncMode).observe(mc, { childList: true, subtree: true, characterData: true });
    mirror('participants-count-title', 'tstat-part');
    mirror('winners-count-title', 'tstat-win');
    const mb = $('main-box');
    if (mb) mb.addEventListener('scroll', () => avLater(120), { passive: true, capture: true });   // capture: колонки Kick / YouTube гортаються окремо
    if (mb) { decorate(); new MutationObserver(decorate).observe(mb, { childList: true, subtree: true }); }
    const rb = $('btn-reg-toggle');
    if (rb) { syncReg(); new MutationObserver(syncReg).observe(rb, { attributes: true, attributeFilter: ['class'] }); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  // GAME_MODES може дописати локальний Марблс (IS_LOCAL_DEV) — перебудувати плитки після повного завантаження
  window.addEventListener('load', buildModeTiles);
  window.kpBuildModeTiles = buildModeTiles;   // режими, що реєструються пізніше (напр. «Колесо стрима» після відповіді сервера)
})();
