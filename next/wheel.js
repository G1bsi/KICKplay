/* ══════════════════════════════════════════════════════════════
   «Колесо стрима» — ланцюжок коліс для самого стрімера (або гостя на спільному стрімі), не розіграш для чату.
   1-ше колесо — що граємо (категорії: Блэкджек, Бонуска, Спины, Лайв…). Під те, що випало, по черзі
   відкриваються колеса кроків цієї категорії (ставка → скільки рук; слот → ставка → спінів → хто крутить…).
   Наприкінці — підсумкова картка й запис в історію. Усе редагується в ⚙ (категорії, шанси, кроки, варіанти).
   Налаштування — на сервері окремо для кожного каналу (/api/wheel) + копія в localStorage.
   Режим видно лише каналам із WHEEL_CHANNELS.
   v3 (грудень 2026): мінімалістичний вигляд — плоскі матові сегменти із заокругленими кутами, нейтральні кільця кроків,
   колір лише як акцент категорії; з Blender — кнопка-ковпак і стрілка.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // копія в браузері — своя для кожного каналу (tenant із /api/wheel): спільна копія перезаписувала колесо одного стрімера колесом іншого
  let LS_CFG = 'kpWheelCfg', LS_HIST = 'kpWheelHist', LS_TS = 'kpWheelCfgTs';

  const DEF = { v: 1, categories: [
    { name: 'Блэкджек', color: '#2fbf71', weight: 1, steps: [
      { title: 'Ставка', options: ['100', '200', '500', '1000', '2000'] },
      { title: 'Сколько рук', options: ['1', '2', '3', '5'] }] },
    { name: 'Бонуска', color: '#ff8a1f', weight: 1, steps: [
      { title: 'Цена бонуски', options: ['500', '1000', '2000', '5000'] },
      { title: 'Сколько бонусок', options: ['1', '2', '3', '5'] }] },
    { name: 'Спины', color: '#9b5cff', weight: 1, steps: [
      { title: 'Слот', options: ['Gates of Olympus', 'Sweet Bonanza', 'Sugar Rush', 'The Dog House', 'Big Bass Bonanza', 'Wanted Dead or a Wild'] },
      { title: 'Ставка', options: ['20', '50', '100', '200'] },
      { title: 'Сколько спинов', options: ['50', '100', '200'] },
      { title: 'Кто крутит', options: ['Я', 'Гость'] }] },
    { name: 'Лайв', color: '#ff3d6e', weight: 1, steps: [
      { title: 'Игра', options: ['Crazy Time', 'Monopoly Live', 'Lightning Roulette', 'Funky Time'] },
      { title: 'Ставка', options: ['100', '200', '500', '1000'] }] },
    { name: 'Чат решает', color: '#24c8ff', weight: 1, pct: 10, steps: [] },
  ] };

  // ── дані ──
  const clone = o => JSON.parse(JSON.stringify(o));
  // ── шанси ──
  // У кожної гри й у кожного варіанта може бути свій процент (pct). Без нього шанс «авто»: те, що лишилось
  // від 100% після власних процентів, ділиться порівну між рештою. shares() повертає реальні частки (у сумі 100).
  const r1 = v => Math.round(v * 10) / 10;
  function shares(list) {
    if (!list.length) return [];
    const fx = list.map(x => (x.pct > 0 ? Math.min(100, +x.pct) : 0));
    const fw = list.map((x, i) => (fx[i] ? 0 : (x.weight > 0 ? +x.weight : 1)));
    const F = fx.reduce((a, b) => a + b, 0), FW = fw.reduce((a, b) => a + b, 0), nf = fw.filter(Boolean).length;
    if (!nf) return fx.map(v => v / F * 100);                 // усі задані вручну — пропорційно до 100
    const room = Math.min(F, Math.max(0, 100 - nf)), k = F ? room / F : 0;   // «авто» завжди лишається хоча б по 1%
    return list.map((x, i) => (fx[i] ? fx[i] * k : fw[i] / FW * (100 - room)));
  }
  // старі «ваги» (×2, ×½, «реже/чаще») → власні проценти; далі вага скрізь 1, шанс задає лише pct
  function pin(list) {
    const free = list.filter(x => !(x.pct > 0));
    if (new Set(free.map(x => x.weight)).size > 1) {
      const cnt = {}; free.forEach(x => { cnt[x.weight] = (cnt[x.weight] || 0) + 1; });
      const base = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || Math.abs(a - 1) - Math.abs(b - 1))[0], sh = shares(list);
      list.forEach((x, i) => { if (!(x.pct > 0) && x.weight !== base) x.pct = Math.max(0.1, r1(sh[i])); });
    }
    list.forEach(x => { x.weight = 1; });
    return list;
  }
  const pctOf = v => { v = +v; return isFinite(v) && v > 0 ? Math.min(100, Math.max(0.1, r1(v))) : 0; };
  // варіант: рядок «Назва» або «Назва | шанс»
  function parseOpt(o) {
    if (o && typeof o === 'object') { const r = { label: String(o.label || ''), weight: Math.max(0, isFinite(+o.weight) ? +o.weight : 1) }, p = pctOf(o.pct); if (p) r.pct = p; return r; }
    const m = String(o).split('|'); const w = m.length > 1 ? parseFloat(m[1].replace(',', '.')) : 1;
    return { label: m[0].trim(), weight: isFinite(w) ? Math.max(0, w) : 1 };
  }
  function norm(cfg) {
    const c = cfg && Array.isArray(cfg.categories) ? cfg : clone(DEF);
    c.categories = pin(c.categories.map(k => {
      const r = { name: String(k.name || 'Без названия').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(k.color) ? k.color : '#9b5cff',
        weight: Math.max(0, isFinite(+k.weight) ? +k.weight : 1),
        steps: (Array.isArray(k.steps) ? k.steps : []).map(s => ({ title: String(s.title || 'Шаг').slice(0, 40),
          options: pin((Array.isArray(s.options) ? s.options : []).map(parseOpt).filter(o => o.label && o.weight > 0).slice(0, 40)) })).filter(s => s.options.length).slice(0, 7) };
      const p = pctOf(k.pct); if (p) r.pct = p;
      return r;
    }).filter(k => k.weight > 0).slice(0, 24));
    if (!c.categories.length) return norm(clone(DEF));
    c.v = 1; return c;
  }
  let CFG = norm(null);
  let HIST = [];
  // час останнього збереження: після оновлення сайту сервер починає з порожнього стану — тоді (або якщо на сервері старіша
  // копія) панель сама повертає йому свої налаштування; якщо на сервері новіша (зберегли з іншого компʼютера) — бере її
  let localTs = 0;
  function loadLocal(j) {
    const old = [LS_CFG, LS_HIST, LS_TS];
    if (j.tenant) {
      [LS_CFG, LS_HIST, LS_TS] = old.map(k => k + ':' + j.tenant);
      // стара спільна копія дістається лише каналу, в якого колесо було й раніше
      try { if (j.legacy && localStorage.getItem(old[0]) && !localStorage.getItem(LS_CFG)) old.forEach((k, i) => { const v = localStorage.getItem(k); if (v != null) localStorage.setItem([LS_CFG, LS_HIST, LS_TS][i], v); }); if (j.legacy) old.forEach(k => localStorage.removeItem(k)); } catch (e) {}
    }
    try { const l = JSON.parse(localStorage.getItem(LS_CFG) || 'null'); if (l) CFG = norm(l); } catch (e) {}
    try { HIST = JSON.parse(localStorage.getItem(LS_HIST) || '[]') || []; } catch (e) { HIST = []; }
    try { localTs = +localStorage.getItem(LS_TS) || 0; } catch (e) {}
  }
  function saveLocal(ts) { try { localStorage.setItem(LS_CFG, JSON.stringify(CFG)); if (ts) { localTs = ts; localStorage.setItem(LS_TS, String(ts)); } } catch (e) {} }
  function adopt(j) {
    const sTs = +j.ts || 0; let hasLocal = false; try { hasLocal = !!localStorage.getItem(LS_CFG); } catch (e) {}
    if (j.config && sTs >= localTs) { CFG = norm(j.config); saveLocal(sTs); return true; }
    if (hasLocal) saveServer(localTs || Date.now());
    return false;
  }
  function saveHist() { try { localStorage.setItem(LS_HIST, JSON.stringify(HIST.slice(0, 50))); } catch (e) {} }
  function saveServer(ts) {
    ts = ts || Date.now(); saveLocal(ts);
    return fetch('/api/wheel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: CFG, ts }) }).catch(() => {});
  }

  // ── реєстрація режиму (лише якщо сервер дозволяє цьому каналу) ──
  fetch('/api/wheel', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !j.enabled) return;
    loadLocal(j); adopt(j);
    if (typeof GAME_MODES !== 'undefined' && !GAME_MODES.find(m => m.id === 'wheel')) {
      GAME_MODES.push({ id: 'wheel', icon: '🎡', label: 'Колесо стрима', group: 'other' });
      if (typeof window.kpBuildModeTiles === 'function') window.kpBuildModeTiles();
    }
  }).catch(() => {});

  // ── кольори ──
  function hex2rgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function rgb2hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
    if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
    return [h * 360, s * 100, l * 100]; }
  const hsl = (h, s, l) => 'hsl(' + ((h % 360) + 360) % 360 + ',' + Math.max(0, Math.min(100, s)) + '%,' + Math.max(0, Math.min(100, l)) + '%)';
  // сектори кроку — відтінки кольору категорії (сусідні сектори відрізняються)
  function stepColors(base, n) {
    const [h, s, l] = rgb2hsl(...hex2rgb(base)); const out = [];
    for (let i = 0; i < n; i++) { const k = i % 3; out.push(hsl(h + (i % 2 ? 14 : -8), s * (k === 2 ? 0.8 : 1), l + (k === 0 ? 6 : k === 1 ? -6 : -14))); }
    if (n > 1 && n % 3 === 1) out[n - 1] = hsl(h + 24, s, l + 12);
    return out;
  }

  // ── DOM ──
  let dom = null;
  function ensureDom() {
    if (dom) return dom;
    const ov = document.createElement('div'); ov.id = 'wheel-overlay';
    ov.innerHTML =
      '<canvas id="wh-cv"></canvas>' +
      '<div class="wh-top" id="wh-top"><div class="wh-brand">КОЛЕСО <b>СТРИМА</b></div><div class="wh-chain" id="wh-chain"></div><div class="wh-step" id="wh-step"></div></div>' +
      '<button class="wh-hub" id="wh-hub" type="button" aria-label="Крутить"></button>' +
      '<button class="wh-spin" id="wh-spin" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>КРУТИТЬ</button>' +
      '<div class="wh-hint" id="wh-hint">Пробел — крутить</div>' +
      '<aside class="wh-hist"><div class="wh-hist-h">История<button type="button" id="wh-hist-clr" title="Очистить историю">очистить</button></div><div class="wh-hist-l" id="wh-hist-l"></div></aside>' +
      '<div class="wh-final" id="wh-final"></div>' +
      '<div class="wh-ctrl"><button class="wh-btn" id="wh-edit" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M18 7h2M4 17h2M11 17h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/></svg>Настроить</button><button class="wh-btn wh-x" id="wheel-close" type="button" title="Закрыть">✕</button></div>' +
      '<div class="wh-ed" id="wh-ed"></div>';
    document.body.appendChild(ov);
    dom = { ov, cv: $('wh-cv'), top: $('wh-top'), chain: $('wh-chain'), step: $('wh-step'), hub: $('wh-hub'), spinBtn: $('wh-spin'), final: $('wh-final'), hist: $('wh-hist-l'), ed: $('wh-ed'), hint: $('wh-hint') };
    dom.hub.onclick = () => spin(); dom.spinBtn.onclick = () => spin();
    dom.hub.onmouseenter = () => { if (T3) T3.hubHover = 1; }; dom.hub.onmouseleave = () => { if (T3) T3.hubHover = 0; };
    $('wheel-close').onclick = () => closeWheelOverlay();
    $('wh-edit').onclick = () => openEditor();
    $('wh-hist-clr').onclick = () => { if (HIST.length > 1 && !confirm('Очистить историю колеса?')) return; HIST = []; saveHist(); renderHist(); };
    window.addEventListener('resize', () => { if (ov.classList.contains('visible')) resize3d(); });
    window.addEventListener('keydown', e => {
      if (!ov.classList.contains('visible') || dom.ed.classList.contains('on') || document.querySelector('#kp-exit.on')) return;
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); if (e.repeat) return; if (dom.final.classList.contains('on')) newRound(); else spin(); }
    }, true);
    return dom;
  }

  // ── стан раунду ──
  let R = null;                 // { cat, idx (крок: -1 — категорія), picks: [] }
  // активне колесо (шар, що крутиться зараз)
  let W = { items: [], rot: 0, vel: 0, spinning: false, anim: null, lit: -1, under: -1, flash: 0 };
  function itemsFor(cat, idx) {
    if (!cat && R) { cat = R.cat; idx = R.idx; }
    if (!cat || idx < 0) { const sh = shares(CFG.categories); return CFG.categories.map((c, i) => ({ label: c.name, weight: sh[i], color: c.color })); }
    const st = cat.steps[idx], cols = stepColors(cat.color, st.options.length), sh = shares(st.options);
    return st.options.map((o, i) => ({ label: o.label, weight: sh[i], color: cols[i] }));
  }
  function newRound() {
    ensureDom();
    dom.final.classList.remove('on'); dom.final.innerHTML = '';
    R = { cat: null, idx: -1, picks: [] };
    W = { items: itemsFor(), rot: 0, vel: 0, spinning: false, anim: null, lit: -1, under: -1, flash: 0 };
    renderChain(); renderStep();
    if (init3d()) { setTint(null); showHub(true); updateLayout(); TEX = Math.round(Math.min(2048, Math.max(768, T3.lay.r * 2 * T3.renderer.getPixelRatio() * 1.4)) / 128) * 128; }
    clearLayers(); const L0 = addLayer(0, W.items); if (L0) W.rot = -(L0.spans[0][0] + L0.spans[0][1]) / 2;
    dom.hint.classList.remove('off');
    dom.ov.classList.remove('wh-busy');
    kick();
  }
  function renderStep() {
    const t = !R || R.idx < 0 ? 'Что играем?' : R.cat.steps[R.idx].title;
    dom.step.innerHTML = '<span>' + esc(t) + '</span>';
    dom.step.style.setProperty('--wc', R && R.cat ? R.cat.color : '#ffd25a');
    if (T3) { T3.layT = 0; T3.dirty = 1; }
  }
  function renderChain() {
    const out = [];
    if (!R || !R.cat) out.push('<div class="wh-chip cur"><span>Игра</span><b>?</b></div>');
    else {
      out.push('<div class="wh-chip done" style="--cc:' + R.cat.color + '"><span>Игра</span><b>' + esc(R.cat.name) + '</b></div>');
      R.cat.steps.forEach((s, i) => {
        const v = R.picks[i]; const cls = v != null ? 'done' : i === R.idx ? 'cur' : '';
        out.push('<i class="wh-arr">›</i><div class="wh-chip ' + cls + '" style="--cc:' + R.cat.color + '"><span>' + esc(s.title) + '</span><b>' + (v != null ? esc(v) : '?') + '</b></div>');
      });
    }
    dom.chain.innerHTML = out.join('');
    if (T3) { T3.layT = 0; T3.dirty = 1; }
  }
  function renderHist() {
    if (!dom) return;
    dom.ov.classList.toggle('wh-nohist', !HIST.length);   // порожню панель не показуємо
    dom.hist.innerHTML = HIST.length ? HIST.map(h => '<div class="wh-h" style="--cc:' + h.color + '"><i></i><div><b>' + esc(h.cat) + '</b>' +
      (h.parts.length ? '<span>' + h.parts.map(p => esc(p[0]) + ': <em>' + esc(p[1]) + '</em>').join(' · ') + '</span>' : '') + '</div><time>' + esc(h.t) + '</time></div>').join('')
      : '<div class="wh-h-empty">Пока пусто — крутани колесо</div>';
  }

  // ══ 3D-сцена (мінімалізм) ══
  // Колесо — стос плоских шарів: шар k більший і лежить трохи ГЛИБШЕ за попередній, тож нове колесо «виїжджає» з-під старого кільцем.
  // Сегменти — матові, із заокругленими кутами й тонкими проміжками; колір — лише як акцент (категорія), кроки — нейтральні.
  // З Blender (blender/wheel_build.py → models/wheel/wheel.glb) — кнопка-ковпак і стрілка; сегменти, підписи й тіні — текстури з канваса.
  const GAP = 0.05, DZ = 0.045, HOLE = 0.35;
  // грань малюємо під справжній розмір колеса на екрані: раніше завжди 2048×2048, і кожне нове кільце зупиняло кадр на 70–270 мс
  let TEX = 1024;
  const px = v => v * TEX / 2048;   // розміри шрифтів нижче задані для грані 2048
  function rad(k) { let r = 1; for (let i = 1; i <= k; i++) r += GAP + Math.max(0.4, 0.52 - 0.03 * (i - 1)); return r; }
  let T3 = null;
  const lin = c => new THREE.Color(c).convertSRGBToLinear();
  const css2hex = (() => { let g; return col => { g = g || document.createElement('canvas').getContext('2d'); g.fillStyle = '#000'; g.fillStyle = col; return g.fillStyle; }; })();
  const lum = hex => { const [r, g, b] = hex2rgb(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
  const easeOutBack = t => { const c1 = 1.3, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  function shade(col, k) {
    const [r, gg, b] = hex2rgb(col[0] === '#' ? col : css2hex(col));
    const f = v => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k));
    return 'rgb(' + f(r) + ',' + f(gg) + ',' + f(b) + ')';
  }
  function mix(a, b, k) { const A = hex2rgb(css2hex(a)), B2 = hex2rgb(css2hex(b)); return 'rgb(' + A.map((v, i) => Math.round(v + (B2[i] - v) * k)).join(',') + ')'; }
  function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }
  function bgTex() {
    const c = cnv(512), g = c.getContext('2d');
    const gr = g.createRadialGradient(256, 262, 30, 256, 262, 420);
    gr.addColorStop(0, '#14151f'); gr.addColorStop(0.55, '#0c0d14'); gr.addColorStop(1, '#07080c');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  function dotTex() {
    const c = cnv(256), g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(0.45, 'rgba(255,255,255,.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c);
  }
  // мʼяка тінь кільцем: темніша біля внутрішнього краю (fr0 — частка зовнішнього радіуса), сходить нанівець до зовнішнього
  function shadowTex(fr0) {
    const c = cnv(512), g = c.getContext('2d'), gr = g.createRadialGradient(256, 256, 256 * fr0, 256, 256, 256);
    gr.addColorStop(0, 'rgba(0,0,0,.5)'); gr.addColorStop(0.35, 'rgba(0,0,0,.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512); return new THREE.CanvasTexture(c);
  }
  function hubTex() {
    const c = cnv(512), g = c.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 74; g.font = '700 ' + fs + 'px Unbounded, Manrope, sans-serif';
    while (fs > 30 && g.measureText('КРУТИТЬ').width > 400) { fs -= 2; g.font = '700 ' + fs + 'px Unbounded, Manrope, sans-serif'; }
    g.fillStyle = '#ffffff'; g.fillText('КРУТИТЬ', 256, 260);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t;
  }
  function init3d() {
    if (T3) return T3;
    if (typeof THREE === 'undefined') return null;
    const renderer = new THREE.WebGLRenderer({ canvas: dom.cv, antialias: true, powerPreference: 'high-performance' });
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.NoToneMapping;
    const scene = new THREE.Scene(); scene.background = bgTex();
    const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 200);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a90a8, 0.78));
    const key = new THREE.DirectionalLight(0xffffff, 0.42); key.position.set(-2.5, 4, 6); scene.add(key);
    const root = new THREE.Group(); scene.add(root);
    const mats = {
      dark: new THREE.MeshStandardMaterial({ color: lin(0x171923), roughness: 0.85, metalness: 0 }),
      white: new THREE.MeshStandardMaterial({ color: lin(0xf4f5f8), roughness: 0.7, metalness: 0 }),
      line: new THREE.MeshStandardMaterial({ color: lin(0x4a5068), roughness: 0.8, metalness: 0 }),
    };
    const dot = dotTex();
    // ледь помітний ореол у кольорі категорії за колесом
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: dot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); halo.position.z = -1.2; scene.add(halo);
    // тонке кільце-«волосина» довкола найбільшого шару
    const hair = new THREE.Mesh(new THREE.RingGeometry(1, 1.006, 200), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13, depthWrite: false })); root.add(hair);
    // кнопка-ковпак: деталь із Blender + тінь під нею + напис
    const hub = new THREE.Group(); hub.position.z = 0.02; root.add(hub);
    const hubShadow = new THREE.Mesh(new THREE.CircleGeometry(0.46, 64), new THREE.MeshBasicMaterial({ map: shadowTex(0.6), transparent: true, depthWrite: false })); hubShadow.position.z = -0.012; hub.add(hubShadow);
    const hubLabel = new THREE.Mesh(new THREE.CircleGeometry(0.24, 48), new THREE.MeshBasicMaterial({ map: hubTex(), transparent: true, depthWrite: false })); hubLabel.position.z = 0.052; hub.add(hubLabel);
    const ptr = new THREE.Group(); ptr.visible = false; root.add(ptr);
    T3 = { renderer, scene, camera, root, mats, halo, hair, hub, hubLabel, hubS: 1, hubT: 1, hubHover: 0, ptr, flapA: 0, flapV: 0, ps: 1,
      parts: null, layers: [], tint: lin(0xffffff), tintT: lin(0xffffff), tintK: 0, tintKT: 0, fitR: 1.5, camD: 9, lay: null, layT: 0, mx: 0, my: 0, t: 0 };
    const pick = n => /WH_White/.test(n) ? mats.white : /WH_Line/.test(n) ? mats.line : mats.dark;
    if (THREE.GLTFLoader) new THREE.GLTFLoader().load('/assets/models/wheel/wheel.glb?v=20261207m', g => {
      const parts = {};
      g.scene.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(m => pick(m.name)) : pick(o.material.name); });
      g.scene.children.slice().forEach(o => { parts[o.name.replace(/\.\d+$/, '')] = o; });
      T3.parts = parts;
      if (parts.WH_Hub) hub.add(parts.WH_Hub);
      if (parts.WH_Pointer) { ptr.add(parts.WH_Pointer); ptr.visible = true; }
      T3.dirty = 1; if (!dom.ov.classList.contains('visible')) warmDraw();
    });
    dom.ov.addEventListener('mousemove', e => { const r = dom.ov.getBoundingClientRect(); T3.mx = (e.clientX - r.left) / r.width * 2 - 1; T3.my = (e.clientY - r.top) / r.height * 2 - 1; });
    return T3;
  }
  function resize3d() {
    if (!T3) return;
    const r = dom.ov.getBoundingClientRect(), w = Math.max(320, r.width), h = Math.max(240, r.height);
    T3.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); T3.renderer.setSize(w, h, false);
    T3.camera.aspect = w / h; T3.camera.updateProjectionMatrix(); T3.layT = 0; T3.dirty = 1;
  }
  function setTint(col) { if (!T3) return; T3.tintT = lin(col ? css2hex(col) : '#ffffff'); T3.tintKT = col ? 1 : 0; }
  function showHub(on) { if (!T3) return; T3.hubT = on ? 1 : 0; dom.ov.classList.toggle('wh-below', !on); T3.layT = 0; }

  // ── текстури граней ──
  const FONT = fs => '700 ' + fs + 'px Unbounded, Manrope, sans-serif';
  const NEUTRAL = ['#232737', '#2d3246', '#373d54'];   // сегменти кроків: нейтральні темні тони (колір зʼявляється лише на виграші)
  function spansOf(items) { const tot = items.reduce((a, b) => a + b.weight, 0) || 1; let a = 0; return items.map(it => { const s = a, e = a + it.weight / tot * Math.PI * 2; a = e; return [s, e]; }); }
  // ширина літери при кеглі 1 — міряємо раз і множимо на кегль (раніше кожен підпис міряли по літері на кожному кроці підбору)
  let CW = new Map();
  function cw(g, ch) { let w = CW.get(ch); if (w === undefined) { const f = g.font; g.font = FONT(100); w = g.measureText(ch).width / 100; g.font = f; CW.set(ch, w); } return w; }
  function glyphs(g, text, fs) { const out = []; let tot = 0; for (const ch of text) { const w = (cw(g, ch) + 0.03) * fs; out.push([ch, w]); tot += w; } return { out, tot: tot - 0.03 * fs }; }
  function fitArc(g, text, r, maxAng, fsMax, fsMin) {
    const one = t => glyphs(g, t, 1).tot, fs = Math.min(fsMax, Math.max(fsMin, maxAng * r / Math.max(0.01, one(text))));
    if (one(text) * fs / r <= maxAng * 1.001) return [fs, text];
    let t = text; while (t.length > 2 && one(t + '…') * fs / r > maxAng) t = t.slice(0, -1).trimEnd();
    return [fs, t + '…'];
  }
  // текст по дузі: літери «головою до обода», тож під стрілкою (вгорі) напис читається рівно
  function arcText(g, cx, text, r, mid, fs, ink) {
    g.font = FONT(fs); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
    const ls = fs * 0.03, G2 = glyphs(g, text, fs); let a = mid - G2.tot / (2 * r);
    for (const [ch, w] of G2.out) {
      const ca = a + (w - ls) / 2 / r;
      g.save(); g.translate(cx + Math.sin(ca) * r, cx - Math.cos(ca) * r); g.rotate(ca); g.fillText(ch, 0, 0); g.restore(); a += w / r;
    }
  }
  const inkOn = hex => lum(hex) > 0.68 ? '#12141c' : '#ffffff';
  // без перетворення кольору: перенесення полотна в sRGB-текстуру стояло ще ~45 мс; faceMat виводить кольори як є
  function toTex(c) { const t = new THREE.CanvasTexture(c); t.anisotropy = T3 ? T3.renderer.capabilities.getMaxAnisotropy() : 8; return t; }
  // сегмент кільця із заокругленими кутами: внутрішній контур (відступ = пів проміжку + радіус кута) обводиться товстою лінією з круглими стиками
  function segPath(g, cx, r0, r1, s, e, gap, cr) {
    const ro = r1 - cr, ri = r0 + cr, ao = Math.min((e - s) * 0.49, (gap / 2 + cr) / ro), ai = Math.min((e - s) * 0.49, (gap / 2 + cr) / ri);
    g.beginPath(); g.arc(cx, cx, ro, s + ao - Math.PI / 2, e - ao - Math.PI / 2); g.arc(cx, cx, ri, e - ai - Math.PI / 2, s + ai - Math.PI / 2, true); g.closePath();
  }
  function seg(g, cx, r0, r1, s, e, gap, cr, fill) { segPath(g, cx, r0, r1, s, e, gap, cr); g.fillStyle = g.strokeStyle = fill; g.lineJoin = 'round'; g.lineWidth = cr * 2; g.fill(); g.stroke(); }
  function segColor(it, i, n, ring) { if (!ring) return css2hex(it.color); return NEUTRAL[n % 2 && i === n - 1 && n > 1 ? 2 : i % 2]; }
  // грань шару. vis0 — де (у частках зовнішнього радіуса) починаються сегменти; win — індекс переможця (решта пригасає, він — у кольорі acc)
  function faceTexture(L, win, acc) {
    const items = L.items, ring = L.k > 0, c = cnv(TEX), g = c.getContext('2d'), cx = TEX / 2, Ro = TEX / 2 - 2, Rv = L.vis0 * Ro, sp = L.spans, ppw = Ro / L.Ro;
    const gap = Math.max(px(4), 0.03 * ppw), cr = Math.max(px(4), 0.03 * ppw), band = Ro - Rv;
    items.forEach((it, i) => {
      const [s, e] = sp[i], mid = (s + e) / 2, span = e - s, isWin = win === i;
      let col = segColor(it, i, items.length, ring); if (isWin && acc) col = acc;
      const dim = win != null && !isWin; if (dim) col = css2hex(mix(col, '#0d0e15', ring ? 0.45 : 0.74));
      if (items.length === 1) { g.beginPath(); g.arc(cx, cx, Ro, 0, Math.PI * 2); g.arc(cx, cx, Rv, 0, Math.PI * 2, true); g.fillStyle = col; g.fill('evenodd'); }
      else seg(g, cx, Rv, Ro, s, e, gap, cr, col);
      const ink = dim ? 'rgba(255,255,255,.3)' : inkOn(col);
      if (ring) {
        const r = Rv + band * 0.5, [fs, t] = fitArc(g, it.label, r, span * 0.8, band * 0.42, px(22));
        if (span < 0.6 && radial(g, it.label, band, span * Ro, 0.3)[0] > fs * 1.25) side(it.label, mid, span, ink, 0.3);   // багато варіантів: уздовж радіуса напис більший і не обрізаний
        else arcText(g, cx, t, r, mid, fs, ink);
      } else if (span >= 0.44) {
        const r1 = Rv + band * 0.52, one = fitArc(g, it.label, r1, span * 0.76, band * 0.2, px(26)), sp2 = it.label.indexOf(' ');
        if (one[0] < band * 0.11 && radial(g, it.label, band, span * Ro)[0] > one[0] * 1.15) side(it.label, mid, span, ink);   // у вузькому секторі вздовж радіуса виходить більше
        else if (sp2 > 0 && one[0] < band * 0.135) {   // довгий підпис із двох слів — у два рядки
          const m = it.label.length / 2; let cut = sp2; for (let q = 0; q < it.label.length; q++) if (it.label[q] === ' ' && Math.abs(q - m) < Math.abs(cut - m)) cut = q;
          const ra = Rv + band * 0.64, rb = Rv + band * 0.4, f1 = fitArc(g, it.label.slice(0, cut), ra, span * 0.76, band * 0.17, px(24)), f2 = fitArc(g, it.label.slice(cut + 1), rb, span * 0.76, band * 0.17, px(24)), fs = Math.min(f1[0], f2[0]);
          arcText(g, cx, f1[1], ra, mid, fs, ink); arcText(g, cx, f2[1], rb, mid, fs, ink);
        } else arcText(g, cx, one[1], r1, mid, one[0], ink);
      } else side(it.label, mid, span, ink);
    });
    return toTex(c);
    // вузькі сектори: напис уздовж радіуса
    function side(label, mid, span, ink, cap) {
      const [fs, t] = radial(g, label, band, span * Ro, cap);
      g.save(); g.translate(cx, cx); g.rotate(mid - Math.PI / 2); g.font = FONT(fs);
      g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillStyle = ink; g.fillText(t, Ro - band * 0.1, 0);
      g.restore();
    }
  }
  function radial(g, label, band, arc, cap) {
    const maxW = band * 0.8, min = px(20); let fs = Math.max(min, Math.min(band * (cap || 0.16), arc * 0.45)); g.font = FONT(fs);
    const w = g.measureText(label).width; if (w > maxW) { fs = Math.max(min, fs * maxW / w); g.font = FONT(fs); }
    let t = label; if (g.measureText(t).width > maxW * 1.03) { while (t.length > 2 && g.measureText(t + '…').width > maxW) t = t.slice(0, -1).trimEnd(); t += '…'; }
    return [fs, t];
  }
  // зафіксований шар: суцільне кільце в кольорі категорії й лише переможне слово (у кільця — вгорі, під стрілкою; у центрі — посередині)
  function lockTexture(L, label, col, base) {
    const c = cnv(TEX), g = c.getContext('2d'), cx = TEX / 2, Ro = TEX / 2 - 2, ring = L.k > 0, Rv = ring ? L.vis0 * Ro : 0, ink = inkOn(base || col);   // колір літер один на всі кільця гри
    g.beginPath(); g.arc(cx, cx, Ro, 0, Math.PI * 2); if (ring) g.arc(cx, cx, Rv, 0, Math.PI * 2, true); g.fillStyle = col; g.fill('evenodd');
    if (ring) {
      const band = Ro - Rv, r = Rv + band * 0.5, [fs, t] = fitArc(g, label, r, 2.4, band * 0.46, px(22));
      arcText(g, cx, t, r, 0, fs, ink);
    } else {
      // центр: довга назва — у два-три рядки, а не одним дрібним
      const W1 = t => { g.font = FONT(100); return g.measureText(t).width / 100; }, ws = label.split(' ').filter(Boolean);
      let best = [0, [label]];
      for (let n = 1; n <= Math.min(3, ws.length); n++) {
        let lim = 0, hi = W1(label); for (let q = 0; q < 12; q++) { const m = (lim + hi) / 2; wrap(m).length > n ? lim = m : hi = m; }
        const ls = wrap(hi), wmax = Math.max(...ls.map(W1)), fs = Math.min(Ro * (n > 1 ? 0.24 : 0.3), Ro * (n > 2 ? 1.38 : 1.5) / wmax);
        if (fs > best[0] * 1.15) best = [fs, ls];
      }
      function wrap(m) { const o = ['']; ws.forEach(w => { const t = o[o.length - 1]; if (!t) o[o.length - 1] = w; else if (W1(t + ' ' + w) <= m * 1.001) o[o.length - 1] = t + ' ' + w; else o.push(w); }); return o; }
      const [fs, ls] = best; g.font = FONT(fs); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
      ls.forEach((t, i) => g.fillText(t, cx, cx + fs * 0.03 + (i - (ls.length - 1) / 2) * fs * 1.2));
    }
    return toTex(c);
  }
  const raw = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <colorspace_fragment>', ''); };
  function faceMat(tex) { const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }); m.onBeforeCompile = raw; m.customProgramCacheKey = () => 'wh-raw'; return m; }   // без освітлення й перетворень — рівно ті кольори, що в текстурі

  // ── шари ──
  // Текстури результату, зафіксованого шару й наступного колеса малюємо по одній, ПОКИ колесо крутиться швидко (переможець уже вибраний):
  // у мить зупинки все готово, кадр не стоїть
  let NEXT = null, BASE = null;                       // NEXT — грань наступного колеса; BASE — перше колесо (однакове, доки не міняли налаштувань)
  const upload = t => { try { T3.renderer.initTexture(t); } catch (e) {} return t; };
  function dropNext() { if (NEXT) { NEXT.tex.dispose(); NEXT = null; } }
  const spec = (k, items) => { const Ro = rad(k), Ri = k ? rad(k - 1) : 0; return { k, Ro, Ri, vis0: k ? (Ri + GAP) / Ro : HOLE, items, spans: spansOf(items) }; };
  function baseTex(S) {
    const key = JSON.stringify([S.items, TEX, fontOk]);
    if (!BASE || BASE.key !== key) { if (BASE) BASE.tex.dispose(); BASE = { key, tex: faceTexture(S, null, null) }; BASE.tex.userData.keep = 1; }
    return BASE.tex;
  }
  function prepare(L, i) {
    const my = R, w = W, cat = L.k ? my.cat : CFG.categories[i], P = L.pre = { i };
    const alive = () => R === my && W === w && L.pre === P;
    [() => { P.res = upload(faceTexture(L, i, L.k ? css2hex(cat.color) : null)); },
     () => { P.lock = upload(lockTexture(L, L.items[i].label, css2hex(lockColor(L, cat)), css2hex(cat.color))); },
     () => { if (cat.steps[L.k]) { dropNext(); const it = itemsFor(cat, L.k); NEXT = { cat, k: L.k + 1, items: it, tex: upload(faceTexture(spec(L.k + 1, it), null, null)) }; } },
     () => { if (cat.steps[L.k]) shadowFor(L.k + 1); },
    ].forEach((f, n) => setTimeout(() => { if (alive()) f(); }, 500 + n * 260));
  }
  const SHADOW = {};                                  // тіні верхнього шару на нижньому: залежать лише від номера кільця
  const shadowFor = k => { const Ri = rad(k - 1), so = Ri + GAP + 0.24; return SHADOW[k] || (SHADOW[k] = upload(shadowTex(Ri / so))); };
  function clearLayers() {
    if (!init3d()) return;
    dropNext();
    for (const L of T3.layers) {
      T3.root.remove(L.spin); T3.root.remove(L.fixed);
      if (!L.tex.userData.keep) L.tex.dispose(); L.mat.dispose(); L.face.geometry.dispose();
      if (L.pre) { if (L.pre.res) L.pre.res.dispose(); if (L.pre.lock) L.pre.lock.dispose(); L.pre = null; }
      if (L.res) { L.res.material.map.dispose(); L.res.material.dispose(); }
      if (L.shadow) { L.shadow.geometry.dispose(); L.shadow.material.dispose(); }
      if (L.lock) { L.lock.tex.dispose(); L.lock.mesh.geometry.dispose(); L.lock.mesh.material.dispose(); }
    }
    T3.layers = [];
  }
  function addLayer(k, items) {
    if (!init3d()) return null;
    const z = -k * DZ, S = spec(k, items), { Ro, Ri } = S;
    const L = { ...S, z, rot: 0, sc: 1, born: performance.now(), locked: false, lock: null, res: null, resT: 0, pulseT: 0, shadow: null };
    if (NEXT && NEXT.k === k && NEXT.cat === R.cat) { L.tex = NEXT.tex; NEXT = null; } else L.tex = k ? faceTexture(L, null, null) : baseTex(S);
    L.mat = faceMat(L.tex);
    L.geo = () => k ? new THREE.RingGeometry(Ri, Ro, 192, 1) : new THREE.CircleGeometry(Ro, 160);
    L.face = new THREE.Mesh(L.geo(), L.mat); L.face.renderOrder = 10 - k;
    L.spin = new THREE.Group(); L.spin.add(L.face);
    L.fixed = new THREE.Group();
    if (k) {   // тінь попереднього (верхнього) шару на цьому
      const so = Ri + GAP + 0.24;
      L.shadow = new THREE.Mesh(new THREE.RingGeometry(Ri * 0.9, so, 128, 1), new THREE.MeshBasicMaterial({ map: shadowFor(k), transparent: true, depthWrite: false, opacity: 0.9 }));
      L.shadow.position.z = 0.006; L.shadow.renderOrder = 11 - k; L.fixed.add(L.shadow);
    }
    T3.root.add(L.spin); T3.root.add(L.fixed);
    T3.layers.push(L);
    return L;
  }
  function activeLayer() { return T3 && T3.layers[T3.layers.length - 1]; }
  // «шторка»: одне повне кільце зі швом унизу, відкриваємо його від стрілки в обидва боки діапазоном малювання (раніше щокадру збиралась нова сітка)
  const ARC = 720;
  function arcGeo(L) { return L.k ? new THREE.RingGeometry(L.Ri, L.Ro, ARC, 1, -Math.PI / 2, Math.PI * 2) : new THREE.CircleGeometry(L.Ro, ARC, -Math.PI / 2, Math.PI * 2); }
  function arcOpen(L, q) { const n = Math.max(2, Math.round(ARC / 2 * q)), per = L.k ? 6 : 3; L.lock.mesh.geometry.setDrawRange((ARC / 2 - n) * per, 2 * n * per); }
  // зупинка: переможний сегмент лишається яскравим (у кроків — заливається кольором категорії), решта плавно пригасає
  function showResult(L, i) {
    const acc = L.k ? css2hex(R.cat.color) : null;
    const m = new THREE.Mesh(L.face.geometry, faceMat(L.pre && L.pre.i === i && L.pre.res || faceTexture(L, i, acc))); m.material.opacity = 0; m.position.z = 0.002; m.renderOrder = L.face.renderOrder;
    if (L.pre) L.pre.res = null;   // далі текстура належить шару
    L.spin.add(m); L.res = m; L.resT = performance.now(); L.pulseT = performance.now();
  }
  // фіксація: шар «шторкою» від стрілки в обидва боки стає суцільним кольором категорії; лишається тільки слово
  function lockColor(L, cat) { return shade(css2hex((cat || R.cat).color), -Math.min(0.42, 0.11 * L.k)); }
  function lockLayer(L, i) {
    const it = L.items[i]; if (!it || L.locked) return;
    const tex = L.pre && L.pre.i === i && L.pre.lock || lockTexture(L, it.label, css2hex(lockColor(L)), css2hex(R.cat.color));
    if (L.pre) L.pre.lock = null;
    const mesh = new THREE.Mesh(arcGeo(L), faceMat(tex)); mesh.position.z = 0.004; mesh.visible = false; mesh.renderOrder = 10 - L.k; L.fixed.add(mesh);
    L.lock = { mesh, tex, t0: performance.now(), done: false }; L.locked = true;
    if (L.k === 0) showHub(false);
    if (window.KPS) KPS.play('rl-whoosh', 0.3, 1.5);
  }
  function updateLayout() {
    const r = dom.ov.getBoundingClientRect(), w = r.width, h = r.height;
    const ph = w <= 760, topB = dom.top.offsetTop + dom.top.offsetHeight + (ph ? 10 : 14), botB = ph ? 146 : dom.ov.classList.contains('wh-below') ? 104 : 44;
    const side = w > 1100 ? 300 : 12;
    T3.lay = { w, h, cx: w / 2, cy: topB + (h - topB - botB) / 2, r: Math.max(110, Math.min((h - topB - botB) / 2, w / 2 - side)) };
  }
  const _v = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
  function frame3d(now, dt) {
    if (!T3) return;
    const layers = T3.layers, act = activeLayer(); T3.t += dt;
    T3.tint.lerp(T3.tintT, 1 - Math.exp(-dt * 3)); T3.tintK += (T3.tintKT - T3.tintK) * (1 - Math.exp(-dt * 3));
    T3.halo.material.color.copy(T3.tint).multiplyScalar(0.02 + 0.075 * T3.tintK);
    for (const L of layers) {
      const t = Math.min(1, (now - L.born) / 700), s0 = L.k ? (L.Ri + GAP) / L.Ro * 0.98 : 0.7;
      let sc = s0 + (1 - s0) * (t >= 1 ? 1 : easeOutBack(t));
      if (L.pulseT) { const q = (now - L.pulseT) / 380; if (q < 1) sc *= 1 + 0.022 * Math.sin(q * Math.PI); else L.pulseT = 0; }
      L.sc = sc; L.spin.scale.setScalar(sc); L.fixed.scale.setScalar(sc);
      L.face.material.opacity = L.k ? Math.min(1, t * 2.2) : Math.min(1, t * 3);
      L.spin.position.z = L.fixed.position.z = L.z - (1 - t) * (1 - t) * 0.12;
      L.spin.rotation.z = -L.rot;
      if (L.res && !L.lock) { const q = Math.min(1, (now - L.resT) / 320); L.res.material.opacity = q; L.face.material.opacity = 1 - q; }
      if (L.lock && !L.lock.done) {
        const q = Math.min(1, (now - L.lock.t0) / 680), A = easeInOut(q);
        arcOpen(L, A); L.lock.mesh.visible = true;
        if (q >= 1) { L.lock.done = true; L.face.visible = false; if (L.res) L.res.visible = false; L.rot = 0; }
      }
    }
    if (act && !act.locked) act.rot = W.rot;
    // кнопка-ковпак
    T3.hubS += (T3.hubT * (1 + 0.045 * T3.hubHover) - T3.hubS) * Math.min(1, dt * 12);
    T3.hub.visible = T3.hubS > 0.02; T3.hub.scale.setScalar(Math.max(0.001, T3.hubS));
    T3.hubLabel.material.opacity = W.spinning || dom.ov.classList.contains('wh-busy') ? 0.35 : 0.9 + 0.1 * T3.hubHover;
    // стрілка над найбільшим шаром; хитається, коли її зачіпають межі сегментів
    if (act) {
      const ps = 1 + 0.1 * act.k; T3.ps += (ps - T3.ps) * Math.min(1, dt * 6);
      T3.ptr.position.set(0, act.Ro * act.sc + 0.165 * T3.ps, act.spin.position.z + 0.03); T3.ptr.scale.setScalar(T3.ps);
      T3.flapV += (-520 * T3.flapA - 20 * T3.flapV) * dt; T3.flapA = Math.max(-0.1, Math.min(0.5, T3.flapA + T3.flapV * dt));
      T3.ptr.rotation.z = T3.flapA;
      const hr = act.Ro * act.sc + 0.075; T3.hair.scale.setScalar(hr); T3.hair.position.z = act.spin.position.z - 0.01;
    }
    // камера: тримає весь стос у вільному місці екрана (під шапкою, над кнопкою) і плавно відʼїжджає з кожним новим шаром
    if ((T3.layT -= dt) <= 0) { T3.layT = 1.5; updateLayout(); }
    const lay = T3.lay, ps = act ? 1 + 0.1 * act.k : 1, E = (act ? act.Ro * Math.max(act.sc, 0.92) : 1) + 0.07 + 0.085 * ps;   // колесо + стрілка вгорі + «волосина» внизу
    T3.fitR += (E - T3.fitR) * Math.min(1, dt * (E > T3.fitR ? 10 : 3.4));   // нове кільце росте — камера встигає за ним, стрілка не заходить на заголовок
    const tanF = Math.tan(THREE.MathUtils.degToRad(T3.camera.fov / 2)), wpp = T3.fitR / lay.r;
    const D = wpp * lay.h / (2 * tanF), cy = (lay.cy + (0.085 * ps - 0.05) * lay.r / T3.fitR - lay.h / 2) * wpp;
    T3.camD += (D - T3.camD) * Math.min(1, dt * 8);
    T3.camera.position.set(T3.mx * 0.012 * T3.camD, cy - T3.my * 0.009 * T3.camD, T3.camD); T3.camera.lookAt(0, cy, 0);
    T3.halo.scale.setScalar(T3.fitR * 5.5);
    // колесо стоїть і ніщо не рухається — той самий кадр наново не малюємо (раніше відеокарта працювала без упину, і під розмиттям підсумку теж)
    const busy = W.anim || layers.some(L => now - L.born < 760 || L.pulseT || (L.res && !L.lock && now - L.resT < 400) || (L.lock && !L.lock.done));
    const sig = [T3.tintK, T3.tint.r, T3.tint.g, T3.hubS, T3.flapA, T3.ps, T3.fitR, T3.camD].reduce((a, v, i) => a + Math.round(v * 2000) * (i + 1), 0) + '|' + T3.mx.toFixed(3) + T3.my.toFixed(3) + W.spinning + cy.toFixed(3);
    if (busy) T3.dirty = 1;
    if (!T3.dirty && sig === T3.sig) return;
    T3.dirty = 0; T3.sig = sig;
    T3.camera.updateMatrixWorld();
    // невидима кнопка рівно над ковпаком
    _v.set(0, 0, 0.07).project(T3.camera); const hx = (_v.x * 0.5 + 0.5) * lay.w, hy = (-_v.y * 0.5 + 0.5) * lay.h;
    _v.set(0.3, 0, 0.07).project(T3.camera); const hr2 = Math.abs((_v.x * 0.5 + 0.5) * lay.w - hx);
    if (Math.abs(hx - (T3.hx || 0)) + Math.abs(hy - (T3.hy || 0)) + Math.abs(hr2 - (T3.hr || 0)) > 0.6) {
      T3.hx = hx; T3.hy = hy; T3.hr = hr2; dom.hub.style.left = hx + 'px'; dom.hub.style.top = hy + 'px'; dom.hub.style.width = dom.hub.style.height = (hr2 * 2) + 'px';
    }
    T3.renderer.render(T3.scene, T3.camera);
  }

  // ── обертання ──
  function rnd(n) { return typeof secureRandomInt === 'function' ? secureRandomInt(n) : Math.floor(Math.random() * n); }
  function pickWeighted(items) {
    const ws = items.map(x => Math.round(x.weight * 1000)), tot = ws.reduce((a, b) => a + b, 0);
    let r = rnd(tot); for (let i = 0; i < ws.length; i++) { if (r < ws[i]) return i; r -= ws[i]; } return ws.length - 1;
  }
  function underPointer() {
    const L = activeLayer(); if (!L) return -1;
    let a = (-W.rot) % (Math.PI * 2); if (a < 0) a += Math.PI * 2;
    for (let i = 0; i < L.spans.length; i++) if (a >= L.spans[i][0] && a < L.spans[i][1]) return i; return L.spans.length - 1;
  }
  // розгін за перші ~7% часу, далі довге плавне гальмування
  function spinEase(t) { const e = 1 - Math.pow(1 - t, 3.4), k = Math.min(1, t / 0.07); return e * (k * k * (3 - 2 * k)); }
  let raf = 0, lastNow = 0;
  function loop() {
    raf = 0;
    if (!dom || !dom.ov.classList.contains('visible')) return;
    const A = W.anim, now = performance.now(), dt = Math.min(0.05, Math.max(0.001, (now - (lastNow || now)) / 1000)); lastNow = now;
    if (A) {
      const t = Math.min(1, (now - A.t0) / A.dur), prev = W.rot;
      W.rot = A.from + (A.to - A.from) * spinEase(t); W.vel = (W.rot - prev) / dt;
      const u = underPointer();
      if (u !== W.under) { W.under = u; tick(Math.min(1, Math.abs(W.vel) / 14)); }
      if (t >= 1) { W.anim = null; W.spinning = false; W.vel = 0; landed(A.pick); }
    }
    if (W.flash > 0) W.flash = Math.max(0, W.flash - dt);
    frame3d(now, dt);
    raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf) { lastNow = 0; raf = requestAnimationFrame(loop); } }
  let lastTick = 0;
  function tick(speed) {
    if (T3) T3.flapV = Math.max(T3.flapV, 4 + 7 * speed);   // межа сегмента штовхає стрілку
    const now = performance.now(); if (now - lastTick < 45) return; lastTick = now;
    if (window.KPS) KPS.play('rl-tick', 0.3 + 0.35 * speed, 0.92 + 0.2 * speed + Math.random() * 0.06);
  }
  function spin() {
    ensureDom();
    if (W.spinning || dom.final.classList.contains('on') || !R || !W.items.length) return;
    const L = activeLayer(); if (!L || L.locked || performance.now() - L.born < 700) return;
    const pick = pickWeighted(W.items), sp = L.spans[pick], span = sp[1] - sp[0];
    const target = sp[0] + span * (0.5 + (rnd(1000) / 1000 - 0.5) * 0.5);      // подалі від штифтів — результат однозначний
    const full = Math.PI * 2, cur = W.rot;
    let delta = (-target - cur) % full; if (delta < 0) delta += full;
    const turns = (R.idx < 0 ? 6 : 4) + rnd(2);
    W.anim = { from: cur, to: cur + turns * full + delta, t0: performance.now(), dur: R.idx < 0 ? 6800 : 5000, pick };
    W.spinning = true; W.lit = -1; W.flash = 0; W.under = underPointer();
    dom.ov.classList.add('wh-busy'); dom.hint.classList.add('off');
    if (window.KPS) KPS.play('rl-whoosh', 0.6);
    prepare(L, pick);
    kick();
  }
  function landed(i) {
    const L = activeLayer();
    W.lit = i; W.flash = 1.5;
    if (L) showResult(L, i);
    const it = W.items[i];
    if (window.KPS) KPS.play('dnd-good', 0.6);
    if (R.idx < 0) { R.cat = CFG.categories[i]; setTint(R.cat.color); }   // сектори головного колеса — категорії в тому ж порядку
    else R.picks[R.idx] = it.label;
    renderChain();
    const chips = dom.chain.querySelectorAll('.wh-chip.done'); const last = chips[chips.length - 1]; if (last) last.classList.add('pop');
    const my = R;
    setTimeout(() => {
      if (R !== my) return;
      if (L) lockLayer(L, i);
      const next = R.idx + 1;
      if (next < R.cat.steps.length) {
        R.idx = next;
        W = { items: itemsFor(), rot: 0, vel: 0, spinning: false, anim: null, lit: -1, under: -1, flash: 0 };
        const Ln = addLayer(next + 1, W.items); if (Ln) { const q = rnd(Ln.spans.length); W.rot = -(Ln.spans[q][0] + Ln.spans[q][1]) / 2; }
        renderChain(); renderStep();
        dom.ov.classList.remove('wh-busy');
      } else setTimeout(() => { if (R === my) finish(); }, 1100);
    }, 1300);
  }
  function finish() {
    const parts = R.cat.steps.map((s, i) => [s.title, R.picks[i]]);
    const d = new Date(), t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    HIST.unshift({ cat: R.cat.name, color: R.cat.color, parts, t }); HIST = HIST.slice(0, 50); saveHist(); renderHist();
    if (window.KPS) KPS.play('rl-win', 0.8);
    dom.final.style.setProperty('--cc', R.cat.color);
    dom.final.innerHTML = '<div class="wh-card"><div class="wh-card-k">ВЫПАЛО</div><div class="wh-card-n">' + esc(R.cat.name) + '</div>' +
      (parts.length ? '<div class="wh-card-l">' + parts.map(p => '<div><span>' + esc(p[0]) + '</span><b>' + esc(p[1]) + '</b></div>').join('') + '</div>' : '') +
      '<div class="wh-card-b"><button type="button" class="wh-btn wh-go" id="wh-again"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>Крутить ещё</button></div></div><canvas class="wh-fx" id="wh-fx"></canvas>';
    dom.final.classList.add('on'); dom.ov.classList.remove('wh-busy');
    $('wh-again').onclick = () => newRound();
    confetti($('wh-fx'), R.cat.color);
  }
  function confetti(cv, col) {
    if (!cv) return; const g = cv.getContext('2d'), W2 = cv.clientWidth, H2 = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W2 * dpr; cv.height = H2 * dpr; g.scale(dpr, dpr);
    const C = [col, '#ffffff', shade(col, 0.4), shade(col, -0.25)], P = [];
    for (let i = 0; i < 150; i++) { const a = Math.random() * Math.PI * 2, v = 250 + Math.random() * 650; P.push({ x: W2 / 2, y: H2 * 0.42, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 260, r: Math.random() * 6, vr: (Math.random() - 0.5) * 12, s: 6 + Math.random() * 8, c: C[i % C.length], l: 2.4 + Math.random() * 1.4 }); }
    let last = performance.now();
    const step = now => { const dt = Math.min(0.05, (now - last) / 1000); last = now; g.clearRect(0, 0, W2, H2);
      for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.vx *= 1 - 1.5 * dt; p.vy = p.vy * (1 - 1.1 * dt) + 520 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.l -= dt;
        if (p.l <= 0) { P.splice(i, 1); continue; } g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.globalAlpha = Math.min(1, p.l); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); }
      if (P.length && dom.final.classList.contains('on')) requestAnimationFrame(step); else g.clearRect(0, 0, W2, H2); };
    requestAnimationFrame(step);
  }

  // ── редактор (налаштовує сам стрімер — тому простими словами, без «ваг» і спецсинтаксису) ──
  // зліва — ігри першого колеса (з відсотком, як часто випадає); справа — що крутиться далі, якщо випала вибрана гра:
  // колеса по черзі, у кожному варіанти-плашки (у плашці поле «%» — свій шанс, ✕ — прибрати, поле — додати).
  let ED = null, edSel = 0;
  const fp = v => String(r1(v)).replace('.', ',');
  const parsePct = s => pctOf(parseFloat(String(s).replace(',', '.').replace(/[^0-9.]/g, '')));
  const often = p => { const n = Math.round(100 / (p || 100)); return n <= 1 ? 'почти всегда' : 'примерно 1 раз из ' + n; };
  function openEditor() {
    if (W.spinning) return;
    ED = clone(CFG); edSel = 0; renderEditor(); dom.ed.classList.add('on');
  }
  // власний процент: порожньо/0 — «авто». final (поле покинули) — не даємо забрати все: кожному «авто» лишається ≥1%
  function setPct(list, x, raw, final) {
    let v = parsePct(raw), note = null;
    if (v && final) {
      const others = list.filter(y => y !== x), of = others.filter(y => y.pct > 0), nf = others.length - of.length;
      const max = nf ? Math.max(0.1, r1(100 - of.reduce((a, y) => a + y.pct, 0) - nf)) : 100;
      if (v > max) { v = max; note = { list, text: 'Больше ' + fp(max) + '% поставить нельзя — остальным без своего процента должно остаться хотя бы по 1%.' }; }
    }
    if (v) x.pct = v; else delete x.pct;
    return note;
  }
  function sumText(list, dflt) {
    const fx = list.filter(x => x.pct > 0), F = r1(fx.reduce((a, x) => a + x.pct, 0)), nf = list.length - fx.length;
    if (!fx.length) return ['', dflt || ''];
    if (!nf) return Math.abs(F - 100) < 0.05 ? ['', 'Свои проценты у всех, в сумме ровно 100%.'] : ['warn', 'В сумме ' + fp(F) + '%, а не 100 — пересчитаем пропорционально, чтобы вышло 100%.'];
    if (F > 100 - nf) return ['warn', 'Свои проценты заняли почти всё (' + fp(F) + '%) — остальным останется по 1%.'];
    return ['', 'Свои проценты: ' + fp(F) + '%. Оставшиеся ' + fp(100 - F) + '% делятся поровну между остальными (' + nf + ').'];
  }
  // оновити всі проценти на місці (без перемальовування — щоб не губився фокус і клік по сусідній кнопці)
  function refreshPct(skip, note) {
    if (!ED) return;
    const cats = ED.categories, k = cats[edSel], sh = shares(cats), q = s => dom.ed.querySelector(s);
    const put = (el, list, dflt) => {
      if (!el) return; let [cls, txt] = sumText(list, dflt); if (note && note.list === list) { cls = 'warn'; txt = note.text; }
      el.className = 'wh-ed-sum' + (cls ? ' ' + cls : ''); el.textContent = txt; el.hidden = !txt;
    };
    dom.ed.querySelectorAll('.wh-ed-cat').forEach((b, i) => { const em = b.querySelector('em'); em.textContent = fp(sh[i]) + '%'; em.classList.toggle('p', cats[i].pct > 0); });
    put(q('#wh-ed-catsum'), cats, 'Сейчас все игры выпадают одинаково часто. Свой шанс можно вписать у игры справа.');
    if (!k) return;
    const pi = q('#wh-ed-pct-in'), au = q('#wh-ed-auto'), inf = q('#wh-ed-pct');
    if (pi) { pi.placeholder = fp(sh[edSel]); if (pi !== skip) pi.value = k.pct > 0 ? fp(k.pct) : ''; pi.parentNode.classList.toggle('p', k.pct > 0); }
    if (au) au.hidden = !(k.pct > 0);
    if (inf) inf.textContent = (k.pct > 0 ? '' : 'авто — поровну с остальными · ') + often(sh[edSel]);
    dom.ed.querySelectorAll('.wh-ed-step').forEach(el => {
      const st = k.steps[+el.dataset.j]; if (!st) return; const s2 = shares(st.options);
      el.querySelectorAll('.wh-ed-chip').forEach(ch => {
        const i = +ch.dataset.o, o = st.options[i], inp = ch.querySelector('input'); if (!o || !inp) return;
        inp.placeholder = fp(s2[i]); if (inp !== skip) inp.value = o.pct > 0 ? fp(o.pct) : ''; ch.classList.toggle('w', o.pct > 0);
      });
      put(el.querySelector('.wh-ed-sum'), st.options, '');
    });
  }
  function renderEditor(focus) {
    const cats = ED.categories, k = cats[edSel], q = s => dom.ed.querySelector(s);
    const stepHtml = (s, j) => '<div class="wh-ed-step" data-j="' + j + '">' +
      '<div class="wh-ed-st-h"><em>Колесо ' + (j + 2) + '</em>' +
        '<input class="wh-ed-st-t" maxlength="40" value="' + esc(s.title) + '" placeholder="Что решаем? Например: Ставка">' +
        '<button type="button" data-a="up" title="Крутить раньше"' + (j === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button type="button" data-a="down" title="Крутить позже"' + (j === k.steps.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button type="button" class="wh-ed-st-del" data-a="del">Убрать</button></div>' +
      '<div class="wh-ed-opts">' + s.options.map((o, i) => '<span class="wh-ed-chip" data-o="' + i + '"><b>' + esc(o.label) + '</b>' +
          '<label class="wh-ed-pc" title="Шанс в процентах. Пусто — поровну с остальными"><input inputmode="decimal" maxlength="5" autocomplete="off" aria-label="Шанс, %"><u>%</u></label>' +
          '<i data-rm="1" title="Убрать вариант">✕</i></span>').join('') +
        '<span class="wh-ed-new"><input class="wh-ed-opt-in" maxlength="40" placeholder="' + (s.options.length ? 'Ещё вариант' : 'Первый вариант, например 100') + '"><button type="button" data-a="add">Добавить</button></span></div>' +
      (s.options.length === 0 ? '<div class="wh-ed-warn">Добавь хотя бы один вариант — пустое колесо не появится.</div>'
        : s.options.length === 1 ? '<div class="wh-ed-tip">Один вариант — он будет выпадать всегда. Добавь ещё, чтобы было из чего выбирать.</div>' : '<div class="wh-ed-sum" hidden></div>') + '</div>';
    dom.ed.innerHTML = '<div class="wh-ed-card">' +
      '<div class="wh-ed-h"><b>Настройка колеса</b><div class="wh-ed-how">' +
        '<span><i>1</i>Слева — игры на первом колесе</span><span><i>2</i>Справа — что крутим дальше, если игра выпала</span><span><i>3</i>В каждом колесе — свои варианты</span><span><i>%</i>Шанс можно вписать самому. Пусто — поровну</span></div></div>' +
      '<div class="wh-ed-body"><div class="wh-ed-cats"><div class="wh-ed-cap">Первое колесо · «Что играем?»</div>' +
        cats.map((c, i) => '<button type="button" class="wh-ed-cat' + (i === edSel ? ' on' : '') + '" data-i="' + i + '" style="--cc:' + c.color + '"><i></i><span>' + esc(c.name) + '</span><em></em></button>').join('') +
        (cats.length < 24 ? '<button type="button" class="wh-ed-add" id="wh-ed-addcat">+ Добавить игру</button>' : '') + '<div class="wh-ed-sum" id="wh-ed-catsum" hidden></div></div>' +
      (k ? '<div class="wh-ed-main" style="--cc:' + k.color + '">' +
        '<div class="wh-ed-sec"><div class="wh-ed-sec-t">Игра на первом колесе</div>' +
          '<div class="wh-ed-row"><label class="wh-ed-name">Название<input id="wh-ed-name" maxlength="40" value="' + esc(k.name) + '" placeholder="Например: Блэкджек"></label>' +
          '<label class="wh-ed-col">Цвет<input id="wh-ed-color" type="color" value="' + k.color + '"></label>' +
          (cats.length > 1 ? '<button type="button" class="wh-ed-del" id="wh-ed-delcat">Удалить игру</button>' : '') + '</div>' +
          '<div class="wh-ed-freq"><span>Шанс выпадения</span>' +
            '<label class="wh-ed-pc big"><input id="wh-ed-pct-in" inputmode="decimal" maxlength="5" autocomplete="off" aria-label="Шанс выпадения, %"><u>%</u></label>' +
            '<button type="button" class="wh-ed-auto" id="wh-ed-auto" title="Убрать свой процент — делить поровну с остальными" hidden>Вернуть авто</button>' +
            '<em id="wh-ed-pct"></em></div></div>' +
        '<div class="wh-ed-sec-t wh-ed-next">Если выпало «<b id="wh-ed-nm">' + esc(k.name) + '</b>» — дальше крутим по очереди</div>' +
        (k.steps.length ? '<div class="wh-ed-path"><span class="c">' + esc(k.name) + '</span>' + k.steps.map(s => '<i>→</i><span>' + esc(s.title || 'Колесо') + '</span>').join('') + '<i>→</i><span class="f">Итог</span></div>' : '') +
        '<div class="wh-ed-steps">' + k.steps.map(stepHtml).join('') +
          (k.steps.length ? '' : '<div class="wh-ed-none">Сейчас после этой игры ничего не крутится — сразу показываем итог.<br>Хочешь, чтобы колесо выбрало ещё, например, ставку или количество? Добавь колесо.</div>') +
          (k.steps.length < 7 ? '<button type="button" class="wh-ed-add" id="wh-ed-addstep">+ Добавить колесо' + (k.steps.length ? ' после «' + esc(k.steps[k.steps.length - 1].title || 'Колесо') + '»' : '') + '</button>' : '<div class="wh-ed-tip">Больше 7 колёс подряд добавить нельзя.</div>') +
        '</div></div>' : '') +
      '</div><div class="wh-ed-f"><button type="button" class="wh-btn" id="wh-ed-reset">Вернуть пример</button><span>Изменения применятся после «Сохранить»</span>' +
        '<button type="button" class="wh-btn" id="wh-ed-cancel">Отмена</button><button type="button" class="wh-btn wh-go" id="wh-ed-save">Сохранить</button></div></div>';
    dom.ed.querySelectorAll('.wh-ed-cat').forEach(b => b.onclick = () => { edSel = +b.dataset.i; renderEditor(); });
    const addCat = q('#wh-ed-addcat');
    if (addCat) addCat.onclick = () => {
      const pal = ['#2fbf71', '#ff8a1f', '#9b5cff', '#ff3d6e', '#24c8ff', '#ffd23f', '#3d7bff', '#ff5ad1'], used = new Set(cats.map(c => c.color.toLowerCase()));
      cats.push({ name: 'Новая игра', color: pal.find(c => !used.has(c)) || pal[cats.length % pal.length], weight: 1, steps: [] });
      edSel = cats.length - 1; renderEditor('name');
    };
    if (k) {
      const nm = q('#wh-ed-name');
      nm.oninput = () => {   // назва оновлюється скрізь одразу, без перемальовування (щоб не губився курсор)
        k.name = nm.value; const t = nm.value.trim() || 'Без названия';
        const li = dom.ed.querySelector('.wh-ed-cat.on span'); if (li) li.textContent = t;
        const n2 = q('#wh-ed-nm'); if (n2) n2.textContent = t; const pc = q('.wh-ed-path .c'); if (pc) pc.textContent = t;
      };
      q('#wh-ed-color').oninput = e => { k.color = e.target.value; const m = q('.wh-ed-main'); if (m) m.style.setProperty('--cc', k.color); const li = dom.ed.querySelector('.wh-ed-cat.on'); if (li) li.style.setProperty('--cc', k.color); };
      const del = q('#wh-ed-delcat');
      if (del) del.onclick = () => { if (!confirm('Удалить игру «' + (k.name.trim() || 'Без названия') + '» вместе с её колёсами?')) return; cats.splice(edSel, 1); edSel = Math.max(0, edSel - 1); renderEditor(); };
      const bindPct = (inp, list, x) => {   // набір — одразу видно решту процентів; вихід з поля — остаточне значення
        inp.oninput = () => { setPct(list, x, inp.value, false); refreshPct(inp); };
        inp.onchange = () => { refreshPct(null, setPct(list, x, inp.value, true)); };
        inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
        inp.onfocus = () => inp.select();
      };
      bindPct(q('#wh-ed-pct-in'), cats, k);
      q('#wh-ed-auto').onclick = () => { delete k.pct; refreshPct(); };
      const addStep = q('#wh-ed-addstep');
      if (addStep) addStep.onclick = () => { k.steps.push({ title: '', options: [] }); renderEditor('step' + (k.steps.length - 1)); };
      dom.ed.querySelectorAll('.wh-ed-step').forEach(el => {
        const j = +el.dataset.j, st = k.steps[j], ti = el.querySelector('.wh-ed-st-t'), oi = el.querySelector('.wh-ed-opt-in');
        ti.oninput = () => { st.title = ti.value; const ps = dom.ed.querySelectorAll('.wh-ed-path span:not(.c):not(.f)'); if (ps[j]) ps[j].textContent = ti.value.trim() || 'Колесо'; };
        const add = () => {   // можна вставити одразу кілька через кому або з нового рядка
          const parts = oi.value.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean); if (!parts.length) { oi.focus(); return; }
          for (const p of parts) if (st.options.length < 40 && !st.options.some(o => o.label.toLowerCase() === p.toLowerCase())) st.options.push({ label: p.slice(0, 40), weight: 1 });
          renderEditor('opt' + j);
        };
        oi.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
        el.querySelectorAll('button[data-a]').forEach(b => b.onclick = () => {
          const a = b.dataset.a, ss = k.steps;
          if (a === 'add') return add();
          if (a === 'del') { if (st.options.length && !confirm('Убрать колесо «' + (st.title.trim() || 'Колесо') + '» со всеми вариантами?')) return; ss.splice(j, 1); }
          if (a === 'up' && j > 0) [ss[j - 1], ss[j]] = [ss[j], ss[j - 1]];
          if (a === 'down' && j < ss.length - 1) [ss[j + 1], ss[j]] = [ss[j], ss[j + 1]];
          renderEditor();
        });
        el.querySelectorAll('.wh-ed-chip').forEach(ch => {
          const i = +ch.dataset.o;
          bindPct(ch.querySelector('input'), st.options, st.options[i]);
          ch.querySelector('i[data-rm]').onclick = () => { st.options.splice(i, 1); renderEditor(); };
        });
      });
    }
    q('#wh-ed-reset').onclick = () => { if (!confirm('Заменить все твои игры и колёса примером по умолчанию?')) return; ED = norm(clone(DEF)); edSel = 0; renderEditor(); };
    q('#wh-ed-cancel').onclick = () => { dom.ed.classList.remove('on'); ED = null; };
    q('#wh-ed-save').onclick = () => {
      ED.categories.forEach(c => { c.name = (c.name || '').trim() || 'Без названия'; c.steps.forEach((s, i) => { s.title = (s.title || '').trim() || 'Колесо ' + (i + 2); }); });
      CFG = norm(clone(ED)); ED = null; dom.ed.classList.remove('on'); saveServer(); newRound();
    };
    refreshPct();
    // фокус після перемальовування: нова гра → назва; нове колесо → його назва; доданий варіант → те саме поле
    if (focus === 'name') { const n = q('#wh-ed-name'); if (n) { n.focus(); n.select(); } }
    else if (focus && focus.startsWith('step')) { const el = dom.ed.querySelector('.wh-ed-step[data-j="' + focus.slice(4) + '"] .wh-ed-st-t'); if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }); } }
    else if (focus && focus.startsWith('opt')) { const el = dom.ed.querySelector('.wh-ed-step[data-j="' + focus.slice(3) + '"] .wh-ed-opt-in'); if (el) el.focus(); }
  }

  // ── відкриття / закриття ──
  let fontOk = false;
  const FT = ['700 40px Unbounded', 'Крутить'];
  function checkFont() { try { if (!fontOk && document.fonts.check(...FT)) { fontOk = true; CW = new Map(); if (T3 && !T3.hubFont) { T3.hubFont = 1; T3.hubLabel.material.map.dispose(); T3.hubLabel.material.map = hubTex(); T3.dirty = 1; } } } catch (e) {} return fontOk; }
  // підготовка до СТАРТу (режим навели або вибрали): модель, шейдери, перше колесо й звуки — щоб клік відкривав готову картинку
  let warmed = 0;
  function warmDraw() {
    if (!T3 || dom.ov.classList.contains('visible')) return;
    const draw = () => { if (dom.ov.classList.contains('visible') || !T3.lay) return; try { frame3d(performance.now(), 0.016); } catch (e) {} };
    if (T3.renderer.compileAsync) T3.renderer.compileAsync(T3.scene, T3.camera).then(draw, draw); else draw();
  }
  function warm() {
    if (warmed || typeof THREE === 'undefined') return; warmed = 1;
    if (window.KPS) ['rl-tick', 'rl-whoosh', 'dnd-good', 'rl-win'].forEach(n => KPS.load(n));
    document.fonts.load(...FT).catch(() => {}).then(() => {
      ensureDom(); if (dom.ov.classList.contains('visible')) return;
      const ov = dom.ov; ov.classList.add('wh-warm'); renderHist(); init3d(); checkFont(); resize3d(); newRound();
      T3.layT = 1e6; warmDraw();
      // усе, що вперше малюється посеред гри (кнопка під колесом, підсумок, грані результату), раз показуємо майже прозорим: інакше відеокарта збирає це в мить зупинки (до 0,2 с)
      const idle = () => !ov.classList.contains('visible'), L = T3.layers[0], tmp = [];
      const steps = [
        () => { ov.classList.add('wh-below'); tmp.push(upload(faceTexture(L, 0, null))); },
        () => { tmp.push(upload(lockTexture(L, L.items[0].label, '#3a3f55'))); },
        () => { const it = itemsFor({ color: '#9b5cff', steps: [{ options: ['1', '2', '3'].map(x => ({ label: x, weight: 1 })) }] }, 0); tmp.push(upload(faceTexture(spec(1, it), null, null)), upload(faceTexture(spec(1, it), 0, '#9b5cff'))); shadowFor(1); shadowFor(2); },
        () => { ov.classList.remove('wh-below'); dom.final.innerHTML = '<div class="wh-card"><div class="wh-card-n">.</div></div>'; dom.final.classList.add('on'); },
        () => { dom.final.classList.remove('on'); dom.final.innerHTML = ''; ED = clone(CFG); edSel = 0; renderEditor(); dom.ed.classList.add('on'); },
        () => { ED = null; dom.ed.innerHTML = ''; dom.ed.classList.remove('on'); ov.classList.remove('wh-warm'); },
      ];
      steps.forEach((f, n) => setTimeout(() => { if (idle()) f(); if (n === steps.length - 1 || !idle()) tmp.splice(0).forEach(t => t.dispose()); }, 250 + n * 180));
    });
  }
  // звуковий пристрій вмикається ~0,2 с — будимо його під час вибору режиму, а не в мить першого оберту (до першого кліку по сторінці браузер не дозволяє)
  let woke = 0; const wake = () => { if (!woke && window.KPS && navigator.userActivation && navigator.userActivation.hasBeenActive) { woke = 1; KPS.ctx(); } };
  if (typeof KP_WARM === 'object') KP_WARM.wheel = () => { setTimeout(warm, 0); setTimeout(wake, 350); return { files: [] }; };   // app.js: наведення, вибір плитки, наведення на СТАРТ
  window.startWheel = function () {
    ensureDom();
    if (dom.ov.classList.contains('wh-warm')) { dom.ov.classList.remove('wh-warm'); dom.ed.classList.remove('on'); ED = null; }   // СТАРТ посеред підготовки
    dom.ov.classList.add('visible'); document.body.classList.add('kp-under');
    if (typeof phase !== 'undefined') phase = 'racing';
    renderHist(); init3d(); checkFont(); resize3d(); newRound(); kick();
    // шрифт підписів міг ще не довантажитись — перемалюємо грані, коли буде готовий
    if (!fontOk && document.fonts && document.fonts.load) document.fonts.load(...FT).then(() => { if (checkFont() && dom.ov.classList.contains('visible') && R && R.idx < 0 && !R.cat && !W.spinning) newRound(); }).catch(() => {});
    // підтягнути свіжі налаштування з сервера (інший компʼютер міг їх змінити)
    fetch('/api/wheel', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
      if (j && j.enabled && !W.spinning && R && R.idx < 0 && !R.cat) { const was = JSON.stringify(CFG); if (adopt(j) && JSON.stringify(CFG) !== was) newRound(); }
    }).catch(() => {});
  };
  window.__wh = { get T3() { return T3; }, get W() { return W; }, get R() { return R; } };   // для перевірок у превʼю
  window.closeWheelOverlay = function () {
    if (!dom) return;
    if (dom.ov.classList.contains('visible')) document.body.classList.remove('kp-under');
    dom.ov.classList.remove('visible'); dom.ed.classList.remove('on'); dom.final.classList.remove('on');
    W.anim = null; W.spinning = false; R = null;
    if (typeof phase !== 'undefined') phase = 'idle';
  };
})();
