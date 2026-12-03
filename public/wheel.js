/* ══════════════════════════════════════════════════════════════
   «Колесо стрима» — ланцюжок коліс для самого стрімера (або гостя на спільному стрімі), не розіграш для чату.
   1-ше колесо — що граємо (категорії: Блэкджек, Бонуска, Спины, Лайв…). Під те, що випало, по черзі
   відкриваються колеса кроків цієї категорії (ставка → скільки рук; слот → ставка → спінів → хто крутить…).
   Наприкінці — підсумкова картка й запис в історію. Усе редагується в ⚙ (категорії, шанси, кроки, варіанти).
   Налаштування — на сервері окремо для кожного каналу (/api/wheel) + копія в localStorage.
   Режим видно лише каналам із WHEEL_CHANNELS (порожньо — всім).
   ══════════════════════════════════════════════════════════════ */
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS_CFG = 'kpWheelCfg', LS_HIST = 'kpWheelHist';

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
    { name: 'Чат решает', color: '#24c8ff', weight: 0.5, steps: [] },
  ] };

  // ── дані ──
  const clone = o => JSON.parse(JSON.stringify(o));
  // варіант: рядок «Назва» або «Назва | шанс»
  function parseOpt(o) {
    if (o && typeof o === 'object') return { label: String(o.label || ''), weight: Math.max(0, +o.weight || 0) };
    const m = String(o).split('|'); const w = m.length > 1 ? parseFloat(m[1].replace(',', '.')) : 1;
    return { label: m[0].trim(), weight: isFinite(w) ? Math.max(0, w) : 1 };
  }
  function norm(cfg) {
    const c = cfg && Array.isArray(cfg.categories) ? cfg : clone(DEF);
    c.categories = c.categories.map(k => ({ name: String(k.name || 'Без названия').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(k.color) ? k.color : '#9b5cff',
      weight: Math.max(0, isFinite(+k.weight) ? +k.weight : 1),
      steps: (Array.isArray(k.steps) ? k.steps : []).map(s => ({ title: String(s.title || 'Шаг').slice(0, 40),
        options: (Array.isArray(s.options) ? s.options : []).map(parseOpt).filter(o => o.label && o.weight > 0).slice(0, 40) })).filter(s => s.options.length) }))
      .filter(k => k.weight > 0).slice(0, 24);
    if (!c.categories.length) return norm(clone(DEF));
    c.v = 1; return c;
  }
  let CFG = norm(null);
  try { const l = JSON.parse(localStorage.getItem(LS_CFG) || 'null'); if (l) CFG = norm(l); } catch (e) {}
  let HIST = [];
  try { HIST = JSON.parse(localStorage.getItem(LS_HIST) || '[]') || []; } catch (e) { HIST = []; }
  function saveLocal() { try { localStorage.setItem(LS_CFG, JSON.stringify(CFG)); } catch (e) {} }
  function saveHist() { try { localStorage.setItem(LS_HIST, JSON.stringify(HIST.slice(0, 50))); } catch (e) {} }
  function saveServer() {
    saveLocal();
    return fetch('/api/wheel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: CFG }) }).catch(() => {});
  }

  // ── реєстрація режиму (лише якщо сервер дозволяє цьому каналу) ──
  fetch('/api/wheel', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !j.enabled) return;
    if (j.config) { CFG = norm(j.config); saveLocal(); }
    if (typeof GAME_MODES !== 'undefined' && !GAME_MODES.find(m => m.id === 'wheel')) {
      GAME_MODES.push({ id: 'wheel', icon: '🎡', label: 'Колесо стрима' });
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
      '<div class="wh-bg"></div>' +
      '<div class="wh-top"><div class="wh-brand">КОЛЕСО <b>СТРИМА</b></div><div class="wh-chain" id="wh-chain"></div></div>' +
      '<div class="wh-stage"><div class="wh-step" id="wh-step"></div>' +
        '<div class="wh-wrap" id="wh-wrap"><canvas id="wh-cv"></canvas>' +
        '<button class="wh-hub" id="wh-hub" type="button"><span>КРУТИТЬ</span></button></div>' +
        '<div class="wh-hint" id="wh-hint">Пробел — крутить</div></div>' +
      '<aside class="wh-hist"><div class="wh-hist-h">История<button type="button" id="wh-hist-clr" title="Очистить историю">очистить</button></div><div class="wh-hist-l" id="wh-hist-l"></div></aside>' +
      '<div class="wh-final" id="wh-final"></div>' +
      '<div class="wh-ctrl"><button class="wh-btn" id="wh-edit" type="button">⚙ Настроить</button><button class="wh-btn wh-x" id="wheel-close" type="button" title="Закрыть">✕</button></div>' +
      '<div class="wh-ed" id="wh-ed"></div>';
    document.body.appendChild(ov);
    dom = { ov, cv: $('wh-cv'), wrap: $('wh-wrap'), chain: $('wh-chain'), step: $('wh-step'), hub: $('wh-hub'), final: $('wh-final'), hist: $('wh-hist-l'), ed: $('wh-ed'), hint: $('wh-hint') };
    dom.hub.onclick = () => spin();
    $('wheel-close').onclick = () => closeWheelOverlay();
    $('wh-edit').onclick = () => openEditor();
    $('wh-hist-clr').onclick = () => { HIST = []; saveHist(); renderHist(); };
    window.addEventListener('resize', () => { if (ov.classList.contains('visible')) resize3d(); });
    window.addEventListener('keydown', e => {
      if (!ov.classList.contains('visible') || dom.ed.classList.contains('on')) return;
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); if (dom.final.classList.contains('on')) newRound(); else spin(); }
    }, true);
    return dom;
  }

  // ── стан раунду ──
  let R = null;                 // { cat, idx (крок: -1 — категорія), picks: [] }
  // активне колесо (шар, що крутиться зараз)
  let W = { items: [], rot: 0, spinning: false, anim: null, lit: -1, under: -1, flash: 0 };
  function itemsFor() {
    if (!R || R.idx < 0) return CFG.categories.map(c => ({ label: c.name, weight: c.weight, color: c.color }));
    const st = R.cat.steps[R.idx], cols = stepColors(R.cat.color, st.options.length);
    return st.options.map((o, i) => ({ label: o.label, weight: o.weight, color: cols[i] }));
  }
  function newRound() {
    ensureDom();
    dom.final.classList.remove('on'); dom.final.innerHTML = '';
    R = { cat: null, idx: -1, picks: [] };
    W = { items: itemsFor(), rot: 0, spinning: false, anim: null, lit: -1, under: -1, flash: 0 };
    renderChain(); renderStep();
    clearLayers(); addLayer(0, W.items);
    if (T3 && T3.hub) T3.hub.visible = true; dom.hub.classList.remove('below'); T3 && (T3.hubPx = 0);
    kick();
  }
  function renderStep() {
    const t = !R || R.idx < 0 ? 'Что играем?' : R.cat.steps[R.idx].title;
    dom.step.innerHTML = '<span>' + esc(t) + '</span>';
    dom.step.style.setProperty('--wc', R && R.cat ? R.cat.color : '#ffd25a');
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
  }
  function renderHist() {
    if (!dom) return;
    dom.hist.innerHTML = HIST.length ? HIST.map(h => '<div class="wh-h" style="--cc:' + h.color + '"><i></i><div><b>' + esc(h.cat) + '</b>' +
      (h.parts.length ? '<span>' + h.parts.map(p => esc(p[0]) + ': <em>' + esc(p[1]) + '</em>').join(' · ') + '</span>' : '') + '</div><time>' + esc(h.t) + '</time></div>').join('')
      : '<div class="wh-h-empty">Пока пусто — крутани колесо</div>';
  }

  // ══ 3D: колесо з шарів. Шар k — більший і ГЛИБШЕ за попередній: видно кільце нового колеса навколо старих ══
  // деталі (обіддя, ковпак, стрілка, підставка) — з Blender (blender/wheel_build.py → models/wheel/wheel.glb),
  // сектори й підписи кожного шару малюються на канвасі (кількість і текст змінюються)
  const RADII = [1.0, 1.55, 2.05, 2.5, 2.9], DZ = 0.14, BELT = 0.11;
  let T3 = null;   // { renderer, scene, camera, root, parts:{}, layers:[], pointer, hub, stand, column, camD, camT, standR }
  function lin(c) { return new THREE.Color(c).convertSRGBToLinear(); }
  function envTex(renderer) {
    // простий «студійний» відбиток для золота: теплі софтбокси зверху, темна підлога
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#3a3550'); gr.addColorStop(0.45, '#1a1a2a'); gr.addColorStop(1, '#07070d');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
    for (const [x, w] of [[60, 70], [230, 110], [420, 60]]) { const sg = g.createLinearGradient(0, 20, 0, 90); sg.addColorStop(0, 'rgba(255,240,210,1)'); sg.addColorStop(1, 'rgba(255,220,160,.2)'); g.fillStyle = sg; g.fillRect(x, 20, w, 70); }
    g.fillStyle = 'rgba(255,90,140,.35)'; g.fillRect(0, 150, 512, 10);
    const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.encoding = THREE.sRGBEncoding;
    const pm = new THREE.PMREMGenerator(renderer); const e = pm.fromEquirectangular(t).texture; pm.dispose(); t.dispose(); return e;
  }
  function init3d() {
    if (T3) return T3;
    if (typeof THREE === 'undefined') return null;
    const renderer = new THREE.WebGLRenderer({ canvas: dom.cv, antialias: true, alpha: true });
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const env = envTex(renderer);
    scene.add(new THREE.HemisphereLight(0xe8eeff, 0x1a1020, 0.75));
    const key = new THREE.DirectionalLight(0xfff1dc, 1.6); key.position.set(-3, 5, 8); scene.add(key);
    const rim = new THREE.PointLight(0xffc96b, 1.2, 30); rim.position.set(4, -2, 4); scene.add(rim);
    const root = new THREE.Group(); scene.add(root);
    T3 = { renderer, scene, camera, env, root, parts: null, layers: [], camD: 6, camT: 6, standR: 1, standT: 1 };
    // матеріали деталей з Blender
    const gold = new THREE.MeshStandardMaterial({ color: lin(0xe8b94a), metalness: 1, roughness: 0.24, envMap: env, envMapIntensity: 1.4 });
    const dark = new THREE.MeshStandardMaterial({ color: lin(0x141833), metalness: 0.4, roughness: 0.32, envMap: env, envMapIntensity: 0.8 });
    const ruby = new THREE.MeshStandardMaterial({ color: lin(0xe0143c), metalness: 0.1, roughness: 0.08, emissive: lin(0xff2d55), emissiveIntensity: 0.6, envMap: env, envMapIntensity: 1.2 });
    const led = new THREE.MeshBasicMaterial({ color: lin(0xffd25a).multiplyScalar(1.6), toneMapped: false });
    const socket = new THREE.MeshStandardMaterial({ color: lin(0x3a2c10), metalness: 0.8, roughness: 0.4, envMap: env });
    const pick = n => /WH_Gold/.test(n) ? gold : /WH_Dark/.test(n) ? dark : /WH_Ruby/.test(n) ? ruby : /WH_LED/.test(n) ? led : /WH_Socket/.test(n) ? socket : gold;
    if (THREE.GLTFLoader) new THREE.GLTFLoader().load('/assets/models/wheel/wheel.glb?v=20261202a', g => {
      const parts = {};
      g.scene.traverse(o => { if (o.isMesh) { o.material = Array.isArray(o.material) ? o.material.map(m => pick(m.name)) : pick(o.material.name); } });
      g.scene.children.slice().forEach(o => { parts[o.name.replace(/\.\d+$/, '')] = o; });
      T3.parts = parts;
      T3.pointer = parts.WH_Pointer; T3.hub = parts.WH_Hub; T3.stand = parts.WH_Stand; T3.column = parts.WH_Column;
      [T3.pointer, T3.hub, T3.stand, T3.column].forEach(o => o && root.add(o));
      if (T3.hub && dom.hub.classList.contains('below')) T3.hub.visible = false;
      T3.layers.forEach(attachRim);
    });
    return T3;
  }
  function resize3d() {
    if (!T3) return;
    const r = dom.wrap.getBoundingClientRect(), w = Math.max(200, r.width), h = Math.max(200, r.height);
    T3.renderer.setSize(w, h, false); dom.cv.style.width = w + 'px'; dom.cv.style.height = h + 'px';
    T3.camera.aspect = w / h; T3.camera.updateProjectionMatrix();
  }
  // текстура шару: сектори між rIn і 1 (у частках зовнішнього радіуса); кут — за годинниковою від верху
  function layerTexture(items, rIn, ring, rLab) {
    const N = ring ? 2048 : 1024, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    const cx = N / 2, Ro = N / 2 - 2, Ri = rIn * Ro;
    const tot = items.reduce((a, b) => a + b.weight, 0) || 1; let a = 0;
    const P = (th, r) => [cx + Math.sin(th) * r, cx - Math.cos(th) * r];
    items.forEach(it => {
      const s = a, e = a + it.weight / tot * Math.PI * 2; a = e;
      const gr = g.createRadialGradient(cx, cx, Math.max(0, Ri), cx, cx, Ro);
      gr.addColorStop(0, shade(it.color, 0.28)); gr.addColorStop(0.6, it.color); gr.addColorStop(1, shade(it.color, -0.28));
      g.beginPath(); g.arc(cx, cx, Ro, s - Math.PI / 2, e - Math.PI / 2); if (Ri > 0) g.arc(cx, cx, Ri, e - Math.PI / 2, s - Math.PI / 2, true); else g.lineTo(cx, cx); g.closePath();
      g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(10,12,24,.6)'; g.lineWidth = N * 0.004; g.stroke();
      const mid = (s + e) / 2, span = e - s;
      g.save(); g.fillStyle = '#fff'; g.strokeStyle = 'rgba(8,10,22,.6)'; g.lineJoin = 'round';
      if (!ring) {
        // повний диск: підпис уздовж радіуса, від краю до центру
        g.translate(cx, cx); g.rotate(mid - Math.PI / 2);
        const maxW = Ro * 0.62, maxH = Math.max(14, Math.min(N * 0.07, span * Ro * 0.5));
        let fs = maxH; g.font = '800 ' + fs + 'px Unbounded, Manrope, sans-serif';
        while (fs > 12 && g.measureText(it.label).width > maxW) { fs -= 2; g.font = '800 ' + fs + 'px Unbounded, Manrope, sans-serif'; }
        let txt = fitText(g, it.label, maxW);
        g.textAlign = 'right'; g.textBaseline = 'middle'; g.lineWidth = fs * 0.16; g.strokeText(txt, Ro * 0.93, 0); g.fillText(txt, Ro * 0.93, 0);
      } else {
        // кільце: підпис по дотичній посередині кільця (зверху читається рівно)
        const Rl = (rLab || rIn) * Ro, rm = (Rl + Ro) / 2, maxW = Math.min(span * rm * 0.86, Ro * 0.9), maxH = (Ro - Rl) * 0.66;
        let fs = maxH; g.font = '800 ' + fs + 'px Unbounded, Manrope, sans-serif';
        while (fs > 12 && g.measureText(it.label).width > maxW) { fs -= 2; g.font = '800 ' + fs + 'px Unbounded, Manrope, sans-serif'; }
        const txt = fitText(g, it.label, maxW);
        const [x, y] = P(mid, rm); g.translate(x, y); g.rotate(mid);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = fs * 0.16; g.strokeText(txt, 0, 0); g.fillText(txt, 0, 0);
      }
      g.restore();
    });
    // штифти на межах
    a = 0; g.fillStyle = '#f4e1a6';
    items.forEach(it => { const [x, y] = P(a, Ro * 0.975); g.beginPath(); g.arc(x, y, N * 0.006, 0, Math.PI * 2); g.fill(); a += it.weight / tot * Math.PI * 2; });
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t;
  }
  function lockedTexture(L, label, color) {
    const ring = L.k > 0, N = ring ? 2048 : 1024, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    const cx = N / 2, Ro = N / 2 - 2, Ri = ring ? L.Ri / L.Ro * Ro : 0;
    const gr = g.createRadialGradient(cx, cx * 0.8, Ri * 0.5, cx, cx, Ro);
    gr.addColorStop(0, shade(color, 0.3)); gr.addColorStop(0.65, color); gr.addColorStop(1, shade(color, -0.3));
    g.beginPath(); g.arc(cx, cx, Ro, 0, Math.PI * 2); if (Ri > 0) g.arc(cx, cx, Ri, 0, Math.PI * 2, true); g.fillStyle = gr; g.fill('evenodd');
    g.fillStyle = '#fff'; g.strokeStyle = 'rgba(8,10,22,.55)'; g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (!ring) {
      // центральний круг — слово рівно по центру
      const maxW = Ro * 1.55; let fs = Ro * 0.42; g.font = '900 ' + fs + 'px Unbounded, Manrope, sans-serif';
      while (fs > 20 && g.measureText(label).width > maxW) { fs -= 4; g.font = '900 ' + fs + 'px Unbounded, Manrope, sans-serif'; }
      const t = fitText(g, label, maxW); g.lineWidth = fs * 0.14; g.strokeText(t, cx, cx); g.fillText(t, cx, cx);
    } else {
      // кільце — слово вгорі, під стрілкою (видима частина кільця — поза поясом лампочок попереднього шару)
      const Rl = (RADII[L.k - 1] + BELT + 0.03) / L.Ro * Ro, rm = (Rl + Ro) / 2, band = Ro - Rl;
      const maxW = Math.sqrt(Math.max(0, Ro * Ro - (rm - band * 0.5) * (rm - band * 0.5))) * 1.5;
      let fs = band * 0.62; g.font = '900 ' + fs + 'px Unbounded, Manrope, sans-serif';
      while (fs > 16 && g.measureText(label).width > maxW) { fs -= 3; g.font = '900 ' + fs + 'px Unbounded, Manrope, sans-serif'; }
      const t = fitText(g, label, maxW); g.lineWidth = fs * 0.14; g.strokeText(t, cx, cx - rm); g.fillText(t, cx, cx - rm);
    }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t;
  }
  function lockLayer(L, i) {
    const it = L.items[i]; if (!it) return;
    const tex = lockedTexture(L, it.label, it.color);
    L.tex.dispose(); L.tex = tex; L.mat.map = tex; L.mat.emissiveMap = tex; L.mat.color.setRGB(1, 1, 1); L.mat.emissiveIntensity = 0.45; L.mat.needsUpdate = true;
    L.rot = 0; L.locked = true; L.hl.material.opacity = 0; L.lockT = performance.now();
    if (L.k === 0) { if (T3.hub) T3.hub.visible = false; dom.hub.classList.add('below'); }   // слово по центру — кнопка переїжджає під колесо
  }
  function fitText(g, s, maxW) { let t = s; if (g.measureText(t).width <= maxW) return t; while (t.length > 2 && g.measureText(t + '…').width > maxW) t = t.slice(0, -1); return t + '…'; }
  function spansOf(items) { const tot = items.reduce((a, b) => a + b.weight, 0) || 1; let a = 0; return items.map(it => { const s = a, e = a + it.weight / tot * Math.PI * 2; a = e; return [s, e]; }); }
  function clearLayers() {
    if (!init3d()) return;
    T3.layers.forEach(L => { T3.root.remove(L.group); T3.root.remove(L.fixed); L.tex.dispose(); });
    T3.layers = [];
  }
  function addLayer(k, items) {
    if (!init3d()) return;
    const Ro = RADII[Math.min(k, RADII.length - 1)], Ri = k ? RADII[k - 1] : 0, z = -k * DZ;
    // підписи — у видимій частині кільця (зовні пояса лампочок попереднього шару)
    const tex = layerTexture(items, Ri / Ro, k > 0, k ? (RADII[k - 1] + BELT + 0.03) / Ro : 0);
    const geo = k ? new THREE.RingGeometry(Ri, Ro, 160, 1) : new THREE.CircleGeometry(Ro, 160);
    // емісія тією ж текстурою — кольори секторів соковиті, як на справжньому колесі з підсвіткою
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.38, metalness: 0.05, envMap: T3.env, envMapIntensity: 0.3 });
    const disc = new THREE.Mesh(geo, mat);
    const group = new THREE.Group(); group.position.z = z; group.add(disc);
    // підсвітка сектора-результату (клин поверх диска)
    const hl = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.001, Ri), Ro, 48, 1, 0, 0.1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    hl.position.z = 0.004; group.add(hl);
    // нерухома частина шару: обіддя (з Blender) і лампочки
    const fixed = new THREE.Group(); fixed.position.z = z;
    const nb = 24 + 8 * k;
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.026, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), nb);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < nb; i++) { const a = i / nb * Math.PI * 2; m4.makeTranslation(Math.cos(a) * (Ro + BELT / 2), Math.sin(a) * (Ro + BELT / 2), 0.06); bulbs.setMatrixAt(i, m4); bulbs.setColorAt(i, new THREE.Color(0x5a4a22)); }
    fixed.add(bulbs);
    const L = { k, Ro, Ri, z, items, spans: spansOf(items), tex, mat, disc, hl, group, fixed, bulbs, nb, rot: 0, born: performance.now(), locked: false };
    T3.root.add(group); T3.root.add(fixed);
    attachRim(L);
    T3.layers.push(L);
    return L;
  }
  function attachRim(L) {
    if (!T3.parts || L.rim) return;
    const src = T3.parts['WH_Rim_' + Math.min(L.k, RADII.length - 1)]; if (!src) return;
    L.rim = src.clone(); L.rim.position.set(0, 0, 0); L.fixed.add(L.rim);
  }
  function activeLayer() { return T3 && T3.layers[T3.layers.length - 1]; }
  function setHighlight(L, i, op) {
    const [s, e] = L.spans[i];
    L.hl.geometry.dispose();
    L.hl.geometry = new THREE.RingGeometry(Math.max(0.001, L.Ri), L.Ro, 48, 1, Math.PI / 2 - e, e - s);
    L.hl.material.opacity = op;
  }
  // скільки шарів буде в цьому раунді (для камери й підставки)
  function plannedLayers() { return R && R.cat ? 1 + R.cat.steps.length : 1; }
  function frame3d(now) {
    if (!T3) return;
    const layers = T3.layers, act = activeLayer();
    // поява нового шару: виїжджає з-під попереднього (з глибини) і росте
    for (const L of layers) {
      const t = Math.min(1, (now - L.born) / 650), e = t < 1 ? 1 - Math.pow(1 - t, 3) * (1 - 0.6 * Math.sin(t * Math.PI)) : 1;
      const sc = L.k ? 0.72 + 0.28 * Math.min(1.04, e) : 1;
      L.group.scale.setScalar(sc); L.fixed.scale.setScalar(sc);
      L.group.position.z = L.fixed.position.z = L.z - (1 - Math.min(1, t)) * 0.5;
      L.group.rotation.z = -L.rot;
      if (L.lockT) { const q = Math.min(1, (now - L.lockT) / 450); const p = 1 + 0.06 * Math.sin(q * Math.PI); L.group.scale.multiplyScalar(p); }
    }
    if (act) {
      act.rot = W.rot;
      // лампочки: біжать під час обертання, блимають на результаті, повільно мерехтять у спокої
      const ph = Math.floor(now / (W.spinning ? 70 : 420)), c = new THREE.Color();
      for (const L of layers) {
        const live = L === act;
        for (let i = 0; i < L.nb; i++) {
          let on;
          if (!live) on = (i + Math.floor(now / 900)) % 6 === 0;
          else on = W.flash > 0 ? ph % 2 === 0 : W.spinning ? (i + ph) % 4 === 0 : (i + ph) % 2 === 0;
          L.bulbs.setColorAt(i, on ? c.setRGB(2.2, 1.9, 1.2) : c.setRGB(0.35, 0.28, 0.12));
        }
        L.bulbs.instanceColor.needsUpdate = true;
      }
      if (W.flash > 0 && W.lit >= 0) act.hl.material.opacity = 0.18 + 0.22 * (0.5 + 0.5 * Math.sin(now / 90));
    }
    // камера: віддаляється, коли шарів більшає (весь стос у кадрі + стрілка + підставка)
    const Rout = act ? RADII[Math.min(act.k, RADII.length - 1)] : 1;
    const fit = (Rout + BELT + 0.32) / Math.tan(THREE.MathUtils.degToRad(T3.camera.fov / 2));
    T3.camT = fit * (T3.camera.aspect < 1 ? 1 / T3.camera.aspect : 1);
    T3.camD += (T3.camT - T3.camD) * 0.08;
    T3.camera.position.set(0, 0, T3.camD); T3.camera.lookAt(0, 0, 0);   // центр колеса — у центрі кадру (під кнопкою «Крутить»)
    // стрілка над зовнішнім шаром, ковпак у центрі, підставка під найбільшим запланованим шаром
    const Rp = RADII[Math.min(plannedLayers() - 1, RADII.length - 1)];
    T3.standT = Rp; T3.standR += (T3.standT - T3.standR) * 0.06;
    if (T3.pointer) {
      const py = (act ? act.Ro * act.group.scale.x : 1) + BELT * 0.6;
      T3.pointer.position.set(0, py, 0.12); T3.pointer.rotation.set(0, 0, T3.flap || 0); T3.pointer.scale.setScalar(1.35 + 0.12 * (act ? act.k : 0));
      T3.flap = (T3.flap || 0) * 0.82;
    }
    if (T3.hub) T3.hub.position.set(0, 0, 0.02);
    const backZ = -(layers.length) * DZ - 0.25;
    if (T3.stand) T3.stand.position.set(0, -T3.standR - 0.9, backZ);
    if (T3.column) { T3.column.position.set(0, -T3.standR - 0.9 - 0.34, backZ); T3.column.scale.set(1, T3.standR + 0.9 + 0.34, 1); }
    // кнопка «Крутить» — рівно над 3D-ковпаком (розмір стежить за віддаленням камери)
    const hpx = 0.3 / (Math.tan(THREE.MathUtils.degToRad(T3.camera.fov / 2)) * T3.camD) * (dom.wrap.clientHeight / 2);
    if (!dom.hub.classList.contains('below') && Math.abs((T3.hubPx || 0) - hpx) > 0.5) { T3.hubPx = hpx; dom.hub.style.width = dom.hub.style.height = Math.round(hpx * 2) + 'px'; dom.hub.style.fontSize = Math.max(7, Math.round(hpx * 0.22)) + 'px'; }
    T3.renderer.render(T3.scene, T3.camera);
  }

  function shade(col, k) {
    let r, gg, b;
    if (col[0] === '#') [r, gg, b] = hex2rgb(col);
    else { const m = col.match(/hsl\(([\d.-]+),([\d.]+)%,([\d.]+)%\)/); if (!m) return col; return hsl(+m[1], +m[2], +m[3] + k * 40); }
    const f = v => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k));
    return 'rgb(' + f(r) + ',' + f(gg) + ',' + f(b) + ')';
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
  let raf = 0;
  function loop() {
    raf = 0;
    if (!dom || !dom.ov.classList.contains('visible')) return;
    const A = W.anim, now = performance.now();
    if (A) {
      const t = Math.min(1, (now - A.t0) / A.dur), e = 1 - Math.pow(1 - t, 4);
      W.rot = A.from + (A.to - A.from) * e;
      const u = underPointer();
      if (u !== W.under) { W.under = u; tick(1 - t); }
      if (t >= 1) { W.anim = null; W.spinning = false; landed(A.pick); }
    }
    if (W.flash > 0) W.flash = Math.max(0, W.flash - 1 / 60);
    frame3d(now);
    raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(loop); }
  let lastTick = 0;
  function tick(speed) {
    const now = performance.now(); if (now - lastTick < 45) return; lastTick = now;
    if (window.KPS) KPS.play('rl-tick', 0.35 + 0.3 * speed, 0.95 + Math.random() * 0.1);
    if (T3) T3.flap = 0.28;   // язичок стрілки відскакує на штифті
  }
  function spin() {
    ensureDom();
    if (W.spinning || dom.final.classList.contains('on') || !R || !W.items.length) return;
    const L = activeLayer(); if (!L || performance.now() - L.born < 600) return;
    const pick = pickWeighted(W.items), sp = L.spans[pick], span = sp[1] - sp[0];
    const target = sp[0] + span * (0.5 + (rnd(1000) / 1000 - 0.5) * 0.4);      // ближче до середини сектора — результат однозначний
    const full = Math.PI * 2, cur = W.rot;
    let delta = (-target - cur) % full; if (delta < 0) delta += full;
    const turns = (R.idx < 0 ? 6 : 4) + rnd(2);
    W.anim = { from: cur, to: cur + turns * full + delta, t0: performance.now(), dur: R.idx < 0 ? 6200 : 4600, pick };
    W.spinning = true; W.lit = -1; W.flash = 0; W.under = underPointer(); L.hl.material.opacity = 0;
    dom.hub.classList.add('busy'); dom.hint.classList.add('off');
    if (window.KPS) KPS.play('rl-whoosh', 0.6);
    kick();
  }
  function landed(i) {
    const L = activeLayer();
    W.lit = i; W.flash = 1.6; dom.hub.classList.remove('busy');
    if (L) setHighlight(L, i, 0.3);
    const it = W.items[i];
    if (window.KPS) KPS.play('dnd-good', 0.7);
    if (R.idx < 0) R.cat = CFG.categories[i];   // сектори головного колеса — категорії в тому ж порядку
    else R.picks[R.idx] = it.label;
    renderChain();
    const chips = dom.chain.querySelectorAll('.wh-chip.done'); const last = chips[chips.length - 1]; if (last) last.classList.add('pop');
    setTimeout(() => {
      if (!R) return;
      if (L) lockLayer(L, i);   // попередні шари — притемнені, результат підсвічено
      const next = R.idx + 1;
      if (next < R.cat.steps.length) {
        R.idx = next;
        W = { items: itemsFor(), rot: rnd(1000) / 1000 * Math.PI * 2, spinning: false, anim: null, lit: -1, under: -1, flash: 0 };
        addLayer(next + 1, W.items);
        renderChain(); renderStep();
      } else finish();
    }, 1400);
  }
  function finish() {
    const parts = R.cat.steps.map((s, i) => [s.title, R.picks[i]]);
    const d = new Date(), t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    HIST.unshift({ cat: R.cat.name, color: R.cat.color, parts, t }); HIST = HIST.slice(0, 50); saveHist(); renderHist();
    if (window.KPS) KPS.play('rl-win', 0.8);
    dom.final.style.setProperty('--cc', R.cat.color);
    dom.final.innerHTML = '<div class="wh-card"><div class="wh-card-k">ВЫПАЛО</div><div class="wh-card-n">' + esc(R.cat.name) + '</div>' +
      (parts.length ? '<div class="wh-card-l">' + parts.map(p => '<div><span>' + esc(p[0]) + '</span><b>' + esc(p[1]) + '</b></div>').join('') + '</div>' : '') +
      '<div class="wh-card-b"><button type="button" class="wh-btn wh-go" id="wh-again">↻ Крутить ещё</button></div></div><canvas class="wh-fx" id="wh-fx"></canvas>';
    dom.final.classList.add('on');
    $('wh-again').onclick = () => newRound();
    confetti($('wh-fx'), R.cat.color);
  }
  function confetti(cv, col) {
    if (!cv) return; const g = cv.getContext('2d'), W2 = cv.clientWidth, H2 = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W2 * dpr; cv.height = H2 * dpr; g.scale(dpr, dpr);
    const C = [col, '#ffd25a', '#ffffff', '#53fc18', shade(col, 0.4)], P = [];
    for (let i = 0; i < 150; i++) { const a = Math.random() * Math.PI * 2, v = 250 + Math.random() * 650; P.push({ x: W2 / 2, y: H2 * 0.42, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 260, r: Math.random() * 6, vr: (Math.random() - 0.5) * 12, s: 6 + Math.random() * 8, c: C[i % C.length], l: 2.4 + Math.random() * 1.4 }); }
    let last = performance.now();
    const step = now => { const dt = Math.min(0.05, (now - last) / 1000); last = now; g.clearRect(0, 0, W2, H2);
      for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.vx *= 1 - 1.5 * dt; p.vy = p.vy * (1 - 1.1 * dt) + 520 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.l -= dt;
        if (p.l <= 0) { P.splice(i, 1); continue; } g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.globalAlpha = Math.min(1, p.l); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); }
      if (P.length && dom.final.classList.contains('on')) requestAnimationFrame(step); else g.clearRect(0, 0, W2, H2); };
    requestAnimationFrame(step);
  }

  // ── редактор ──
  let ED = null, edSel = 0;
  function openEditor() {
    if (W.spinning) return;
    ED = clone(CFG); edSel = 0; renderEditor(); dom.ed.classList.add('on');
  }
  function optsToText(st) { return st.options.map(o => o.weight !== 1 ? o.label + ' | ' + o.weight : o.label).join('\n'); }
  function renderEditor() {
    const cats = ED.categories, k = cats[edSel];
    dom.ed.innerHTML = '<div class="wh-ed-card">' +
      '<div class="wh-ed-h"><b>Настройка колёс</b><span>Шанс — относительный вес (2 — в два раза чаще, чем 1). Варианты — по одному в строке, свой шанс: «Название | 2».</span></div>' +
      '<div class="wh-ed-body"><div class="wh-ed-cats">' +
        cats.map((c, i) => '<button type="button" class="wh-ed-cat' + (i === edSel ? ' on' : '') + '" data-i="' + i + '" style="--cc:' + c.color + '"><i></i><span>' + esc(c.name) + '</span><em>×' + c.weight + '</em></button>').join('') +
        '<button type="button" class="wh-ed-add" id="wh-ed-addcat">+ Категория</button></div>' +
      (k ? '<div class="wh-ed-main">' +
        '<div class="wh-ed-row"><label>Название<input id="wh-ed-name" maxlength="40" value="' + esc(k.name) + '"></label>' +
        '<label class="sm">Цвет<input id="wh-ed-color" type="color" value="' + k.color + '"></label>' +
        '<label class="sm">Шанс<input id="wh-ed-w" type="number" min="0" step="0.5" value="' + k.weight + '"></label>' +
        '<button type="button" class="wh-ed-del" id="wh-ed-delcat" title="Удалить категорию">Удалить</button></div>' +
        '<div class="wh-ed-steps">' + k.steps.map((s, j) => '<div class="wh-ed-step" data-j="' + j + '"><div class="wh-ed-st-h"><em>' + (j + 1) + '</em>' +
          '<input class="wh-ed-st-t" maxlength="40" value="' + esc(s.title) + '" placeholder="Название колеса">' +
          '<button type="button" data-a="up" title="Выше">↑</button><button type="button" data-a="down" title="Ниже">↓</button><button type="button" data-a="del" title="Удалить колесо">✕</button></div>' +
          '<textarea class="wh-ed-st-o" rows="4" placeholder="Вариант 1&#10;Вариант 2 | 2">' + esc(optsToText(s)) + '</textarea></div>').join('') +
          (k.steps.length ? '' : '<div class="wh-ed-none">Без дополнительных колёс — после этой категории сразу итог.</div>') +
        '<button type="button" class="wh-ed-add" id="wh-ed-addstep">+ Колесо после «' + esc(k.name) + '»</button></div></div>' : '') +
      '</div><div class="wh-ed-f"><button type="button" class="wh-btn" id="wh-ed-reset">Пример по умолчанию</button><span></span>' +
        '<button type="button" class="wh-btn" id="wh-ed-cancel">Отмена</button><button type="button" class="wh-btn wh-go" id="wh-ed-save">Сохранить</button></div></div>';
    const q = s => dom.ed.querySelector(s);
    dom.ed.querySelectorAll('.wh-ed-cat').forEach(b => b.onclick = () => { pull(); edSel = +b.dataset.i; renderEditor(); });
    q('#wh-ed-addcat').onclick = () => { pull(); ED.categories.push({ name: 'Новая', color: '#24c8ff', weight: 1, steps: [] }); edSel = ED.categories.length - 1; renderEditor(); };
    if (k) {
      q('#wh-ed-delcat').onclick = () => { if (ED.categories.length <= 1) return; ED.categories.splice(edSel, 1); edSel = Math.max(0, edSel - 1); renderEditor(); };
      q('#wh-ed-addstep').onclick = () => { pull(); k.steps.push({ title: 'Новое колесо', options: [{ label: '1', weight: 1 }, { label: '2', weight: 1 }] }); renderEditor(); };
      dom.ed.querySelectorAll('.wh-ed-step button').forEach(b => b.onclick = () => {
        pull(); const j = +b.closest('.wh-ed-step').dataset.j, a = b.dataset.a, st = k.steps;
        if (a === 'del') st.splice(j, 1);
        if (a === 'up' && j > 0) [st[j - 1], st[j]] = [st[j], st[j - 1]];
        if (a === 'down' && j < st.length - 1) [st[j + 1], st[j]] = [st[j], st[j + 1]];
        renderEditor();
      });
      ['#wh-ed-name', '#wh-ed-color', '#wh-ed-w'].forEach(s => q(s).addEventListener('change', () => { pull(); renderEditor(); }));
    }
    q('#wh-ed-reset').onclick = () => { ED = clone(DEF); ED = norm(ED); edSel = 0; renderEditor(); };
    q('#wh-ed-cancel').onclick = () => { dom.ed.classList.remove('on'); ED = null; };
    q('#wh-ed-save').onclick = () => { pull(); CFG = norm(clone(ED)); ED = null; dom.ed.classList.remove('on'); saveServer(); newRound(); };
  }
  // форма → ED
  function pull() {
    const k = ED && ED.categories[edSel]; if (!k) return;
    const q = s => dom.ed.querySelector(s);
    if (q('#wh-ed-name')) { k.name = q('#wh-ed-name').value.trim() || 'Без названия'; k.color = q('#wh-ed-color').value; k.weight = Math.max(0, parseFloat(q('#wh-ed-w').value) || 0); }
    dom.ed.querySelectorAll('.wh-ed-step').forEach(el => {
      const j = +el.dataset.j; if (!k.steps[j]) return;
      k.steps[j].title = el.querySelector('.wh-ed-st-t').value.trim() || 'Колесо';
      k.steps[j].options = el.querySelector('.wh-ed-st-o').value.split('\n').map(x => x.trim()).filter(Boolean).map(parseOpt).filter(o => o.label && o.weight > 0);
    });
  }

  // ── відкриття / закриття ──
  window.startWheel = function () {
    ensureDom();
    dom.ov.classList.add('visible');
    if (typeof phase !== 'undefined') phase = 'racing';
    renderHist(); init3d(); resize3d(); newRound(); kick();
    // підтягнути свіжі налаштування з сервера (інший компʼютер міг їх змінити)
    fetch('/api/wheel', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
      if (j && j.config && !W.spinning && R && R.idx < 0 && !R.cat && JSON.stringify(norm(j.config)) !== JSON.stringify(CFG)) { CFG = norm(j.config); saveLocal(); newRound(); }
    }).catch(() => {});
  };
  window.__wh = { get T3() { return T3; }, get W() { return W; }, get R() { return R; } };   // для перевірок у превʼю
  window.closeWheelOverlay = function () {
    if (!dom) return;
    dom.ov.classList.remove('visible'); dom.ed.classList.remove('on'); dom.final.classList.remove('on');
    W.anim = null; W.spinning = false; R = null;
    if (typeof phase !== 'undefined') phase = 'idle';
  };
})();
