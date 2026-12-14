/* ══════════════════════════════════════════════════════════════
   KICKplay — режим «Крейзи» (id stake; спершу називався «Ставка»). Власна гра: механіка «колесо + ставки + бонусні раунди»,
   оформлення, правила бонусів і назви — свої.

   Хід: гравець (переможець рулетки серед учасників або вписаний нік) отримує банк (типово 5 000)
   і розкладає його між чотирма білетами: «x2» і три бонуси. Колесо крутиться ОДИН раз.
     • x2 (12 секторів із 30, 40 %) — ставка на це поле подвоюється;
     • бонус (по 6 секторів, 20 %)  — грається міні-гра, ставка на це поле множиться на її результат;
     • ставки на інші поля згорають. Те, що вийшло, — приз гравця.
   Бонуси (теж у 3D, кожен — окрема сцена): «Башня» (двері поверх за поверхом, можна забрати), «Кубики» (множник — більший із двох кубиків, дубль подвоює),
   «Выше-ниже» (вгадати, чи наступна карта старша).
   Сцена — 3D (three.js): вертикальне колесо з кілочками й язичком, чотири білети з фішками, що висять у повітрі перед колесом,
   колесо розкручує пінгвін із Cash Hunt (models/cashhunt/penguin2.glb — власна модель, порізана на частини).
   Керує лише стрімер: клік по білету ставить фішку, правий клік (або Shift+клік) знімає.
   Звуки — готові згенеровані файли через KPS.play (kpsfx.js).
   ══════════════════════════════════════════════════════════════ */
(function () {
  // ПОКИ ПРИХОВАНО НА САЙТІ: плитка режиму є лише на локалці. Щоб відкрити всім — прибрати перевірку SK_LOCAL у наступному рядку.
  const SK_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (SK_LOCAL && typeof GAME_MODES !== 'undefined' && !GAME_MODES.find(m => m.id === 'stake')) GAME_MODES.push({ id: 'stake', icon: '🎡', label: 'Крейзи' });

  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const fmt = v => (Math.round(v * 100) / 100).toLocaleString('ru-RU').replace(/ /g, ' ');
  const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'));
  const norm = n => String(n || '').trim().replace(/^@+/, '').toLowerCase();
  const rnd = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };   // випадкове ціле 0…n−1
  const sfx = (n, vol, rate) => { try { if (window.KPS) KPS.play(n, vol == null ? 0.6 : vol, rate || 1); } catch (e) {} };
  const xs = m => 'x' + String(Math.round(m * 100) / 100).replace('.', ',');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = t => t * t * (3 - 2 * t);

  // ── поля ставок і колесо ──
  const FIELDS = [
    { k: 'x2',    name: 'x2',         sub: 'ставка × 2',  top: 'x2',        col: '#12c268', col2: '#0aa890', share: '40%' },
    { k: 'tower', name: 'Башня',      sub: 'бонус',       top: 'x0 … x20',    col: '#8650ff', col2: '#8650ff', share: '20%' },
    { k: 'dice',  name: 'Кубики',     sub: 'бонус',       top: 'x0 … x12',  col: '#ff8414', col2: '#ff8414', share: '20%' },
    { k: 'cards', name: 'Выше-ниже',  sub: 'бонус',       top: 'x0 … x10',    col: '#1f9dff', col2: '#1f9dff', share: '20%' },
  ];
  const F = Object.fromEntries(FIELDS.map(f => [f.k, f]));
  const SEG = 30;
  // 12 секторів x2 (у кожній п'ятірці — два) і по 6 на бонус: бонуси чергуються, однакові поруч не стоять
  const WHEEL = (() => { const b = ['tower', 'dice', 'cards'], out = []; let j = 0; for (let i = 0; i < SEG; i++) out.push(i % 5 === 0 || i % 5 === 2 ? 'x2' : b[j++ % 3]); return out; })();
  // ── шанси полів (⚙ у лівому верхньому куті): стрімер може підкрутити, щоб швидше побачити потрібний бонус ──
  // зберігаються в localStorage цього браузера; на колесі сектори ті самі, міняється лише ймовірність, на якому з них зупиниться
  const ODDS_KEY = 'stake_odds', ODDS_DEF = { x2: 40, tower: 20, dice: 20, cards: 20 };
  function loadOdds() {
    try { const o = JSON.parse(localStorage.getItem(ODDS_KEY) || 'null'); if (o && FIELDS.every(f => Number.isFinite(+o[f.k]) && +o[f.k] >= 0) && FIELDS.some(f => +o[f.k] > 0)) return Object.fromEntries(FIELDS.map(f => [f.k, +o[f.k]])); } catch (e) {}
    return { ...ODDS_DEF };
  }
  let ODDS = loadOdds();
  // підпис «шанс …» на білетах — справжній відсоток від суми
  function applyShares() { const sum = FIELDS.reduce((a, f) => a + ODDS[f.k], 0) || 1; for (const f of FIELDS) f.share = (Math.round(ODDS[f.k] / sum * 1000) / 10).toString().replace('.', ',') + '%'; }
  applyShares();
  // сектор, на якому зупиниться колесо: спершу поле за шансами, потім випадковий сектор цього поля
  function pickSector() {
    const sum = FIELDS.reduce((a, f) => a + ODDS[f.k], 0);
    let r = rnd(Math.max(1, Math.round(sum * 100))) / 100, k = FIELDS[FIELDS.length - 1].k;
    for (const f of FIELDS) { if (r < ODDS[f.k]) { k = f.k; break; } r -= ODDS[f.k]; }
    const idxs = WHEEL.map((w, i) => w === k ? i : -1).filter(i => i >= 0);
    return idxs[rnd(idxs.length)];
  }
  function toggleOdds(force) {
    const p = $('sk-odds'); if (!p) return;
    const open = force != null ? force : !p.classList.contains('on');
    p.classList.toggle('on', open);
    if (open) renderOdds();
  }
  function renderOdds() {
    const p = $('sk-odds'), sum = FIELDS.reduce((a, f) => a + ODDS[f.k], 0);
    p.innerHTML = '<div class="sk-odds-t">Шансы колеса</div>' + FIELDS.map(f =>
      '<label class="sk-odds-r"><i style="background:' + f.col + '"></i><span>' + esc(f.name) + '</span>' +
      '<input type="number" min="0" max="100" step="1" data-k="' + f.k + '" value="' + ODDS[f.k] + '"><em>' + f.share + '</em></label>').join('') +
      '<div class="sk-odds-f"><span>' + (sum === 100 ? 'сумма 100' : 'сумма ' + sum + ' — считается долями') + '</span><button type="button" class="sk-odds-reset">Сбросить</button></div>';
    p.querySelectorAll('input').forEach(inp => inp.addEventListener('input', () => {
      const v = Math.max(0, Math.min(1000, parseFloat(inp.value) || 0)); const next = { ...ODDS, [inp.dataset.k]: v };
      if (!FIELDS.some(f => next[f.k] > 0)) return;   // усі нулі — колесу нема куди зупинитись
      ODDS = next; try { localStorage.setItem(ODDS_KEY, JSON.stringify(ODDS)); } catch (e) {}
      applyShares(); if (R) for (const tk of R.tickets) drawTicket(tk);
      p.querySelectorAll('em').forEach((e, i) => { e.textContent = FIELDS[i].share; });
      const s2 = FIELDS.reduce((a, f) => a + ODDS[f.k], 0); p.querySelector('.sk-odds-f span').textContent = s2 === 100 ? 'сумма 100' : 'сумма ' + s2 + ' — считается долями';
    }));
    p.querySelector('.sk-odds-reset').onclick = () => { ODDS = { ...ODDS_DEF }; try { localStorage.removeItem(ODDS_KEY); } catch (e) {} applyShares(); if (R) for (const tk of R.tickets) drawTicket(tk); renderOdds(); };
  }
  const CHIPS = [100, 500, 1000];
  const BANK_KEY = 'stake_bank', BANK_DEF = 5000;
  const PENGUIN_URL = '/assets/models/cashhunt/penguin2.glb?v=20261122';
  const FONT = '"Unbounded", "Manrope", sans-serif';

  let S = null, R = null, token = 0, wheelRot = 0;   // wheelRot — кут колеса в градусах (за годинниковою, якщо дивитись із камери)
  const CHATTERS = [];

  // ── розмітка ──
  function ensureDom() {
    if ($('stake-overlay')) return;
    const o = document.createElement('div'); o.id = 'stake-overlay'; o.className = 'sk-overlay';
    o.innerHTML =
      '<canvas class="sk-canvas" id="sk-canvas"></canvas>' +
      '<button class="sk-close" type="button" onclick="closeStakeOverlay()" aria-label="Закрыть">✕</button>' +
      '<button class="sk-close sk-gear" id="sk-gear" type="button" aria-label="Шансы колеса" title="Шансы колеса">⚙</button>' +
      '<div class="sk-odds" id="sk-odds"></div>' +
      '<div class="sk-top">' +
        '<div class="sk-who"><div class="sk-av" id="sk-av"></div><div><div class="sk-who-k">Играет</div><div class="sk-who-n" id="sk-who-n"></div><div class="kp-winfo" id="sk-winfo"></div></div></div>' +
        '<div class="sk-chat" id="sk-chat"></div>' +
      '</div>' +
      '<div class="sk-bank"><label>Банк<input id="sk-bank-in" type="number" min="100" step="100" inputmode="numeric"></label><i></i><span>Осталось разложить</span><b id="sk-left">0</b></div>' +
      '<div class="sk-bar"><div class="sk-say" id="sk-say"></div><div class="sk-tools" id="sk-tools"></div><div class="sk-ctrl" id="sk-ctrl"></div></div>' +
      '<div class="sk-info" id="sk-info"><span id="sk-info-t"></span><b id="sk-info-v"></b></div>' +
      '<div class="sk-fade" id="sk-fade"></div>' +
      '<div class="sk-result" id="sk-result"><div class="sk-result-card"><div class="sk-result-k" id="sk-result-k"></div><div class="sk-result-v" id="sk-result-v"></div><div class="sk-result-s" id="sk-result-s"></div><div class="sk-result-b" id="sk-result-b"></div></div></div>';
    document.body.appendChild(o);
    $('sk-gear').onclick = () => toggleOdds();
    const m = document.createElement('div'); m.id = 'stake-start'; m.className = 'sk-start';
    m.innerHTML =
      '<div class="sk-start-card" role="dialog" aria-label="Кто играет">' +
        '<button class="sk-start-x" id="sk-start-x" type="button" aria-label="Закрыть">✕</button>' +
        '<div class="sk-start-t">Кто играет в «Крейзи»?</div>' +
        '<div class="sk-start-row"><input id="sk-start-nick" type="text" list="sk-start-list" autocomplete="off" spellcheck="false" placeholder="Ник игрока">' +
          '<button class="sk-btn sk-go" id="sk-start-go" type="button">Играть</button></div>' +
        '<datalist id="sk-start-list"></datalist>' +
        '<div class="sk-start-or"><span>или</span></div>' +
        '<button class="sk-btn sk-ghost" id="sk-start-roll" type="button"></button>' +
      '</div>';
    document.body.appendChild(m);
  }
  const say = t => { const e = $('sk-say'); if (e) e.innerHTML = t || ''; };
  const setCtrl = h => { const e = $('sk-ctrl'); if (e) e.innerHTML = h || ''; };

  // ══ 3D-сцена ══
  const WR = 3, WY = 4.75;                          // радіус колеса і висота його осі
  const DESK = { y: 2.0, z: 6.1, tilt: Math.PI / 2 - 0.12 };   // білети висять у повітрі лицем до камери (стола немає)
  const TK = { w: 2.15, h: 1.3, gap: 0.2 };         // розмір білета

  function canvasTex(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
    return { c, x: c.getContext('2d'), t };
  }
  // лице колеса: без написів — лише кольори білетів, золоті перегородки й кільця; hit — індекс сектора, що випав (решта тьмяніє)
  function drawFace(hit) {
    const { c, x, t } = R.face, N = c.width, C = N / 2, da = Math.PI * 2 / SEG, r1 = C * 0.965, r0 = C * 0.27;
    x.clearRect(0, 0, N, N);
    x.fillStyle = '#f2c04a'; x.beginPath(); x.arc(C, C, C, 0, 7); x.fill();
    for (let i = 0; i < SEG; i++) {
      const f = F[WHEEL[i]], a0 = i * da - Math.PI / 2 + 0.011, a1 = (i + 1) * da - Math.PI / 2 - 0.011, dim = hit != null && hit !== i;
      const seg = (ra, rb) => { x.beginPath(); x.arc(C, C, ra, a0, a1); x.arc(C, C, rb, a1, a0, true); x.closePath(); x.fill(); };
      x.fillStyle = '#2a0810'; seg(r1, r0);
      x.globalAlpha = dim ? 0.2 : 1;
      x.fillStyle = f.k === 'x2' && (i % 5 === 2) ? f.col2 : f.col; seg(r1, r0);
      x.fillStyle = 'rgba(255,255,255,.3)'; seg(r1, r1 * 0.9);                 // світле «віконце» біля обода
      x.fillStyle = 'rgba(0,0,0,.14)'; seg(r0 * 1.5, r0);                      // затемнення до центру
      x.globalAlpha = 1;
    }
    x.strokeStyle = '#f2c04a'; x.lineWidth = N * 0.006; x.beginPath(); x.arc(C, C, r1 * 0.9, 0, 7); x.stroke();
    t.needsUpdate = true;
  }
  // білет: корінець із сумою ставки зліва від перфорації, назва поля й шанс — справа
  function drawTicket(tk) {
    const { c, x, t } = tk.tex, W = c.width, H = c.height, f = tk.f, bet = S ? S.bets[f.k] : 0;
    const miss = !!(S && S.hit && S.hit !== f.k);
    x.clearRect(0, 0, W, H);
    const r = 34, cut = W * 0.36, notch = 30;
    x.beginPath();
    x.moveTo(r, 0); x.lineTo(cut - notch, 0); x.arc(cut, 0, notch, Math.PI, 0, true); x.lineTo(W - r, 0); x.quadraticCurveTo(W, 0, W, r);
    x.lineTo(W, H - r); x.quadraticCurveTo(W, H, W - r, H); x.lineTo(cut + notch, H); x.arc(cut, H, notch, 0, Math.PI, true); x.lineTo(r, H);
    x.quadraticCurveTo(0, H, 0, H - r); x.lineTo(0, r); x.quadraticCurveTo(0, 0, r, 0); x.closePath();
    x.save(); x.clip();
    x.fillStyle = miss ? '#3a3a48' : f.col; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,.16)'; x.fillRect(cut, 0, W - cut, H * 0.2);
    x.fillStyle = miss ? '#2c2c38' : '#efe6cf'; x.fillRect(0, 0, cut, H);
    x.restore();
    x.strokeStyle = 'rgba(12,12,20,.55)'; x.lineWidth = 6; x.setLineDash([14, 16]);
    x.beginPath(); x.moveTo(cut, notch + 12); x.lineTo(cut, H - notch - 12); x.stroke(); x.setLineDash([]);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = miss ? '#8a8aa0' : '#0c0c14';
    x.font = '800 30px ' + FONT; x.fillText('СТАВКА', cut / 2, H * 0.2);
    const bt = bet ? fmt(bet) : '—';
    x.font = '800 ' + (bt.length > 5 ? 58 : bt.length > 3 ? 72 : 92) + 'px ' + FONT; x.fillText(bt, cut / 2, H * 0.55);
    x.font = '700 26px ' + FONT; x.fillText('шанс ' + f.share, cut / 2, H * 0.86);
    const mx = cut + (W - cut) / 2;
    x.font = '800 ' + (f.name.length > 7 ? 68 : f.k === 'x2' ? 150 : 92) + 'px ' + FONT; x.fillText(f.name.toUpperCase(), mx, H * (f.k === 'x2' ? 0.5 : 0.46));
    x.font = '700 32px ' + FONT;
    x.fillText(f.k === 'x2' ? f.sub : f.sub + ' · ' + f.top, mx, H * (f.k === 'x2' ? 0.86 : 0.78));
    t.needsUpdate = true;
  }
  // стопка фішок біля білета: одна фішка — 1/20 банку (щонайменше одна, якщо ставка є)
  function setChips(tk) {
    const bet = S ? S.bets[tk.f.k] : 0, n = !bet ? 0 : clamp(Math.round(bet / (S.bank / 20)), 1, 20);
    tk.chips.forEach((m, i) => { m.visible = i < n; });
  }
  function ensureScene() {
    if (R) return R;
    if (typeof THREE === 'undefined') throw new Error('three.js не загрузился');
    const canvas = $('sk-canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#1c0409');
    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 80);
    R = { renderer, scene, camera, canvas, raf: 0, t: 0, tweens: [], tickets: [], bulbs: [], ray: new THREE.Raycaster(), hover: null, pg: null, flap: 0, spinning: false, hitIdx: null, stage: 'main', cam: null, pgAt: null, pick: null };

    // відбиття для золота й лаку: маленька «кімната» зі світними панелями → карта оточення
    { const es = new THREE.Scene(); es.background = new THREE.Color('#2a120c');
      const pan = (c, x, y, z, w, h, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); es.add(m); };
      pan('#fff2d6', 0, 6, 0, 9, 0.2, 9); pan('#ffb060', -7, 1, 0, 0.2, 5, 9); pan('#ff6a7a', 7, 1, 0, 0.2, 5, 9); pan('#ffe2a0', 0, 1, 7, 9, 5, 0.2); pan('#5a2a18', 0, -5, 0, 12, 0.2, 12);
      const pm = new THREE.PMREMGenerator(renderer); R.env = pm.fromScene(es, 0.04).texture; pm.dispose(); }   // лише для металу й лаку — не для всієї сцени, інакше все вицвітає
    const gold = new THREE.MeshStandardMaterial({ color: '#e0a830', roughness: 0.3, metalness: 1, envMap: R.env, envMapIntensity: 0.9 });
    const red = new THREE.MeshStandardMaterial({ color: '#8c0f1a', roughness: 0.35, metalness: 0.2, envMap: R.env, envMapIntensity: 0.35 });
    const dark = red, chrome = gold;
    R.mats = { gold, red };
    const main = new THREE.Group(); scene.add(main); R.main = main;

    // світло — тепле, як у студії шоу
    scene.add(new THREE.HemisphereLight('#ffe6c8', '#2a0c0a', 0.3));
    const sun = new THREE.DirectionalLight('#fff0d8', 0.5); sun.position.set(5, 12, 10); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -10; sc.right = 10; sc.top = 12; sc.bottom = -3; sc.near = 1; sc.far = 36; sun.shadow.bias = -0.0004;
    scene.add(sun);
    const pl1 = new THREE.PointLight('#ff7a4a', 0.3, 24); pl1.position.set(-8, 6, 4); scene.add(pl1);
    const pl2 = new THREE.PointLight('#ffc860', 0.3, 24); pl2.position.set(8, 6, 4); scene.add(pl2);

    // прожектор на центр сцени: середина яскрава, краї студії йдуть у тінь
    const spot = new THREE.SpotLight('#fff4e0', 0.45, 40, 0.5, 0.7, 1); spot.position.set(0, 12, 15); spot.target.position.set(0, 3.6, 0); scene.add(spot); scene.add(spot.target);

    // підлога й сцена
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: '#2a110b', roughness: 0.4, metalness: 0.3 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.5, 0.22, 72), new THREE.MeshStandardMaterial({ color: '#500c14', roughness: 0.4, metalness: 0.25 }));
    stage.position.set(0, 0.11, 0.6); stage.receiveShadow = true; scene.add(stage);
    const srim = new THREE.Mesh(new THREE.TorusGeometry(7.35, 0.1, 10, 96), gold); srim.rotation.x = Math.PI / 2; srim.position.set(0, 0.2, 0.6); scene.add(srim);
    // задник: арки, що йдуть углиб «тунелем», червоні й зелені навперемін, по краю кожної — золотий кант і ряд лампочок
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 30, 48, 1, true), new THREE.MeshStandardMaterial({ color: '#30060e', roughness: 0.9, side: THREE.BackSide }));
    wall.position.set(0, 12, 2); scene.add(wall);
    const ARCH = [[11.2, 17, '#7a0818'], [8.7, 11.4, '#065c38'], [6.5, 8.9, '#8a0a1e'], [4.6, 6.7, '#054a2e']], lamps = [];
    ARCH.forEach((A, i) => {
      const z = -1.4 - i * 1.5, cy = 1.2;
      const ring = new THREE.Mesh(new THREE.RingGeometry(A[0], A[1], 72, 1, 0, Math.PI), new THREE.MeshStandardMaterial({ color: A[2], roughness: 0.75, metalness: 0.05 }));
      ring.position.set(0, cy, z); ring.receiveShadow = true; scene.add(ring);
      for (const sg of [-1, 1]) { const leg = new THREE.Mesh(new THREE.PlaneGeometry(A[1] - A[0], cy), ring.material); leg.position.set(sg * (A[0] + A[1]) / 2, cy / 2, z); scene.add(leg); }   // ніжки арки до підлоги
      const edge = new THREE.Mesh(new THREE.TorusGeometry(A[0], 0.11, 10, 72, Math.PI), gold); edge.position.set(0, cy, z + 0.02); scene.add(edge);
      const n = Math.round(Math.PI * (A[0] + 0.45) / 0.62);
      for (let k = 0; k <= n; k++) { const a = Math.PI * k / n; lamps.push([Math.cos(a) * (A[0] + 0.45), cy + Math.sin(a) * (A[0] + 0.45), z + 0.06]); }
    });
    const back = new THREE.Mesh(new THREE.CircleGeometry(4.8, 64), new THREE.MeshStandardMaterial({ color: '#2a0a36', roughness: 0.8 })); back.position.set(0, 1.2, -7.6); scene.add(back);
    const lampM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 1.8, 0.95) }), lamps.length), mt = new THREE.Matrix4();   // колір яскравіший за 1.0 — світиться в bloom
    lamps.forEach((l, i) => { mt.makeTranslation(l[0], l[1], l[2]); lampM.setMatrixAt(i, mt); }); scene.add(lampM);

    // стійка колеса
    const add = (geo, mat, x, y, z, sh) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (sh) m.castShadow = true; main.add(m); return m; };
    add(new THREE.BoxGeometry(0.9, WY + 0.4, 0.5), red, 0, (WY + 0.4) / 2, -0.55, true);
    add(new THREE.BoxGeometry(4.2, 0.3, 1.9), gold, 0, 0.36, -0.4, true).receiveShadow = true;
    add(new THREE.BoxGeometry(0.5, WR + 1.2, 0.3), red, 0, WY + (WR + 1.2) / 2, -0.5, false);
    add(new THREE.BoxGeometry(0.6, 0.6, 1.0), gold, 0, WY + WR + 0.75, -0.1, true);

    // тумба пінгвіна
    const pod = add(new THREE.CylinderGeometry(1.25, 1.35, PG.y - 0.2, 40), dark, 4.6, 0.2 + (PG.y - 0.2) / 2, PG.z, true); pod.receiveShadow = true;
    add(new THREE.CylinderGeometry(1.3, 1.3, 0.08, 40), chrome, 4.6, PG.y - 0.04, PG.z, false).receiveShadow = true;

    // колесо (обертається навколо осі Z; rotation.z = −кут → за годинниковою з боку камери)
    const wheel = new THREE.Group(); wheel.position.set(0, WY, 0); main.add(wheel); R.wheel = wheel;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(WR + 0.16, WR + 0.16, 0.34, 96), dark); drum.rotation.x = Math.PI / 2; drum.castShadow = true; wheel.add(drum);
    R.face = canvasTex(2048, 2048);
    const face = new THREE.Mesh(new THREE.CircleGeometry(WR, 96), new THREE.MeshStandardMaterial({ map: R.face.t, roughness: 0.55, metalness: 0.05 }));
    face.position.z = 0.175; face.receiveShadow = true; wheel.add(face);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(WR + 0.1, 0.13, 16, 120), chrome); rim.position.z = 0.17; rim.castShadow = true; wheel.add(rim);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.0, 0.3, 48), gold); hub.rotation.x = Math.PI / 2; hub.position.z = 0.3; hub.castShadow = true; wheel.add(hub);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.62, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), red); cap.rotation.x = Math.PI / 2; cap.position.z = 0.44; cap.scale.y = 0.45; wheel.add(cap);
    const pegG = new THREE.CylinderGeometry(0.05, 0.05, 0.3, 12), bulbG = new THREE.SphereGeometry(0.075, 12, 8);
    for (let i = 0; i < SEG; i++) {
      const a = i * Math.PI * 2 / SEG, am = (i + 0.5) * Math.PI * 2 / SEG;
      const p = new THREE.Mesh(pegG, chrome); p.rotation.x = Math.PI / 2; p.position.set(Math.sin(a) * (WR - 0.06), Math.cos(a) * (WR - 0.06), 0.32); p.castShadow = true; wheel.add(p);
      const b = new THREE.Mesh(bulbG, new THREE.MeshBasicMaterial({ color: '#fff4c8' })); b.position.set(Math.sin(am) * (WR + 0.1), Math.cos(am) * (WR + 0.1), 0.3); wheel.add(b); R.bulbs.push(b);
    }
    // язичок: висить над колесом, кілочки його відхиляють
    const flap = new THREE.Group(); flap.position.set(0, WY + WR + 0.42, 0.36); main.add(flap); R.flapper = flap;
    const fl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.08), new THREE.MeshStandardMaterial({ color: '#ff4d5e', roughness: 0.4 })); fl.position.y = -0.3; fl.castShadow = true; flap.add(fl);
    const fpin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 16), chrome); fpin.rotation.x = Math.PI / 2; flap.add(fpin);

    // білети
    const desk = new THREE.Group(); desk.position.set(0, DESK.y, DESK.z); desk.rotation.x = DESK.tilt; main.add(desk); R.desk = desk;
    const total = FIELDS.length * TK.w + (FIELDS.length - 1) * TK.gap;
    const chipG = new THREE.CylinderGeometry(0.2, 0.2, 0.035, 28);
    FIELDS.forEach((f, i) => {
      const g = new THREE.Group(); g.position.set(-total / 2 + TK.w / 2 + i * (TK.w + TK.gap), 0.012, 0); desk.add(g);
      const tex = canvasTex(1024, Math.round(1024 * TK.h / TK.w));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(TK.w, TK.h), new THREE.MeshStandardMaterial({ map: tex.t, transparent: true, alphaTest: 0.5, roughness: 0.7 }));
      m.rotation.x = -Math.PI / 2; m.receiveShadow = true; g.add(m);
      const chips = [];
      for (let c = 0; c < 20; c++) {                                  // стопка фішок на правому верхньому куті білета, росте в бік камери
        const ch = new THREE.Mesh(chipG, new THREE.MeshStandardMaterial({ color: c % 2 ? '#f4f1e6' : f.col, roughness: 0.45 }));
        ch.position.set(TK.w / 2 - 0.2, 0.025 + c * 0.037, -TK.h / 2 + 0.16); ch.castShadow = true; ch.visible = false; g.add(ch); chips.push(ch);
      }
      R.tickets.push({ f, g, m, tex, chips, lift: 0 });
    });

    buildBonuses();
    loadPenguin();
    canvas.addEventListener('pointermove', e => { R.hover = S && S.state === 'bet' ? pickTicket(e) : null; canvas.style.cursor = R.hover || pickBonus(e) ? 'pointer' : ''; });
    canvas.addEventListener('pointerleave', () => { R.hover = null; });
    canvas.addEventListener('click', e => { const o = pickBonus(e); if (o) return R.pick.fn(o); if (R.stage !== 'main') return; const tk = pickTicket(e); if (tk) bet(tk.f.k, e.shiftKey ? '-' : '+'); });
    canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (R.stage !== 'main') return; const tk = pickTicket(e); if (tk) bet(tk.f.k, '-'); });
    window.addEventListener('resize', resize);
    drawFace(null);
    return R;
  }
  // світіння (bloom) — ті самі файли three@0.128, що й у «Нищому кейсі»; не завантажились — малюємо без нього
  const PP_BASE = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/';
  const PP_FILES = [['shaders/CopyShader.js', 'CopyShader'], ['shaders/LuminosityHighPassShader.js', 'LuminosityHighPassShader'],
    ['postprocessing/EffectComposer.js', 'EffectComposer'], ['postprocessing/RenderPass.js', 'RenderPass'], ['postprocessing/ShaderPass.js', 'ShaderPass'], ['postprocessing/UnrealBloomPass.js', 'UnrealBloomPass']];
  let ppP = null;
  function loadPost() {
    const one = url => new Promise((ok, no) => { const el = document.createElement('script'); el.src = url; el.onload = ok; el.onerror = no; document.head.appendChild(el); });
    if (!ppP) ppP = (async () => { for (const [f, name] of PP_FILES) if (!THREE[name]) await one(PP_BASE + f); })().catch(e => { console.warn('[stake] свечение недоступно', e); });
    return Promise.race([ppP, wait(5000)]);
  }
  function setupComposer() {
    if (!R || R.composer || !THREE.EffectComposer || !THREE.UnrealBloomPass) return;
    const sz0 = R.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(sz0.x, sz0.y, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType });
    rt.texture.encoding = THREE.sRGBEncoding;
    const c = new THREE.EffectComposer(R.renderer, rt);
    c.addPass(new THREE.RenderPass(R.scene, R.camera));
    const sz = R.renderer.getSize(new THREE.Vector2());
    c.addPass(new THREE.UnrealBloomPass(new THREE.Vector2(sz.x, sz.y), 0.5, 0.4, 1.1));   // поріг високий: світяться лише лампочки й кристали
    R.composer = c;
  }
  function pickTicket(e) {
    if (!R) return null;
    const b = R.canvas.getBoundingClientRect(), v = new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1);
    R.ray.setFromCamera(v, R.camera);
    const hit = R.ray.intersectObjects(R.tickets.map(t => t.m), false)[0];
    return hit ? R.tickets.find(t => t.m === hit.object) : null;
  }
  function pickBonus(e) {
    if (!R || !R.pick) return null;
    const b = R.canvas.getBoundingClientRect(), v = new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1);
    R.ray.setFromCamera(v, R.camera);
    const hit = R.ray.intersectObjects(R.pick.list, false)[0];
    return hit ? hit.object : null;
  }
  function resize() {
    if (!R) return;
    const ov = $('stake-overlay'), w = ov.clientWidth || innerWidth, h = ov.clientHeight || innerHeight, asp = w / h;
    R.renderer.setSize(w, h, false);
    if (R.composer) R.composer.setSize(w, h);
    const k = Math.max(1, 1.5 / asp);                 // вузький екран — камера відʼїжджає, щоб чотири білети вміщались по ширині
    const cm = R.cam || CAMS.main, z = R.stage === 'main' ? (R.zoom || 0) : 0, Z = CAMS.top;
    const mix = (a, b) => a.map((v, i) => v + (b[i] - v) * z), P = mix(cm.p, Z.p), L = mix(cm.l, Z.l);   // наїзд на верх колеса під кінець спіну
    R.camera.aspect = asp; R.camera.position.set(L[0] + (P[0] - L[0]) * k, L[1] + (P[1] - L[1]) * k, L[2] + (P[2] - L[2]) * k); R.camera.lookAt(L[0], L[1], L[2]); R.camera.updateProjectionMatrix();
    pinDesk(cm.p, cm.l, k);
  }
  // білети не мають тікати з кадру під час наїзду камери: тримаємо їх на тому самому місці екрана.
  // Беремо їхнє положення відносно камери загального плану і переносимо до поточної камери, стиснувши до неї (s < 1) —
  // перспектива та сама (кут огляду не міняється), а білети опиняються ближче за колесо й не ховаються за ним
  function pinDesk(P0, L0, k) {
    const d = R.desk; if (!d) return;
    if (!d.userData.base) d.userData.base = d.matrix.clone().compose(d.position, d.quaternion, d.scale);
    const z = R.stage === 'main' ? (R.zoom || 0) : 0;
    if (!z) { d.matrixAutoUpdate = true; d.position.setFromMatrixPosition(d.userData.base); d.quaternion.setFromRotationMatrix(d.userData.base); d.scale.set(1, 1, 1); return; }
    const c0 = new THREE.PerspectiveCamera(); c0.position.set(L0[0] + (P0[0] - L0[0]) * k, L0[1] + (P0[1] - L0[1]) * k, L0[2] + (P0[2] - L0[2]) * k); c0.lookAt(L0[0], L0[1], L0[2]); c0.updateMatrixWorld(true);
    R.camera.updateMatrixWorld(true);
    const sc = 1 - 0.6 * z;
    const m = new THREE.Matrix4().copy(R.camera.matrixWorld).multiply(new THREE.Matrix4().makeScale(sc, sc, sc)).multiply(c0.matrixWorld.clone().invert()).multiply(d.userData.base);
    d.matrixAutoUpdate = false; d.matrix.copy(m); d.matrixWorldNeedsUpdate = true;
  }

  // ── пінгвін: стоїть праворуч від колеса; частини моделі окремі, тож рука й тіло рухаються самі ──
  const PG = { x: 4.95, y: 1.5, z: 0.9, yaw: -0.45, h: 2.7 };   // стоїть на тумбі, щоб діставати до обода
  function loadPenguin() {
    new THREE.GLTFLoader().load(PENGUIN_URL, g => {
      if (!R) return;
      const m = g.scene, root = new THREE.Group();
      m.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
      const box = new THREE.Box3().setFromObject(m), hh = box.getSize(new THREE.Vector3()).y || 1, s = PG.h / hh;
      m.position.y = -box.min.y; root.add(m); root.scale.setScalar(s);
      root.position.set(PG.x, PG.y, PG.z); root.rotation.y = PG.yaw; R.scene.add(root);
      const pg = { root, m, s, dx: 0, jump: 0, sq: 0, lean: 0, reach: 0, turn: 0 };
      // модель порізана на частини без «шкіри» на зрізах: окремо рухати голову чи руку не можна (рветься шия, з рукою відривається шмат газети),
      // тож пінгвін рухається лише цілим — стрибок, нахил, присідання
      R.pg = pg;
    }, undefined, e => console.warn('[stake] пингвин не загрузился', e));
  }
  // найпростіший твін: fn(0…1), повертає проміс
  function tween(ms, fn, ease) {
    return new Promise(res => { if (!R) return res(); R.tweens.push({ t0: performance.now(), ms, fn, ease: ease || smooth, res }); });
  }
  function frame(now) {
    if (!R) return;
    R.raf = requestAnimationFrame(frame);
    const ov = $('stake-overlay'); if (!ov || !ov.classList.contains('visible')) return;
    const dt = Math.min(0.05, (now - (R.t || now)) / 1000); R.t = now;
    for (let i = R.tweens.length - 1; i >= 0; i--) {
      const tw = R.tweens[i], k = clamp((now - tw.t0) / tw.ms, 0, 1);
      try { tw.fn(tw.ease(k)); } catch (e) { console.warn('[stake] tween', e); }
      if (k >= 1) { R.tweens.splice(i, 1); tw.res(); }
    }
    // колесо, язичок, лампочки
    R.wheel.rotation.z = -wheelRot * Math.PI / 180;
    const da = 360 / SEG, ph = ((wheelRot % da) + da) % da / da;       // 0 — кілочок щойно пройшов під язичком
    const want = R.spinning ? (ph < 0.4 ? (1 - ph / 0.4) : 0) * -0.55 : 0;
    R.flap += (want - R.flap) * Math.min(1, dt * 30); R.flapper.rotation.z = R.flap;
    const run = R.spinning ? Math.floor(now / 70) : Math.floor(now / 420);
    R.bulbs.forEach((b, i) => { const on = R.hitIdx != null ? (i === R.hitIdx && Math.floor(now / 180) % 2 === 0) : (i + run) % 3 === 0; if (on) b.material.color.setRGB(2.4, 1.95, 1.1); else b.material.color.setRGB(0.42, 0.3, 0.12); });
    // білети: той, що під мишкою, трохи підіймається
    for (const tk of R.tickets) { const w = R.hover === tk ? 0.09 : 0; tk.lift += (w - tk.lift) * Math.min(1, dt * 14); tk.g.position.y = 0.012 + tk.lift; }
    // пінгвін: дихає, погойдується; стрибок / нахил / рука — з анімації розкрутки
    const pg = R.pg;
    if (pg) {
      const br = Math.sin(now / 520) * 0.012;
      const at = R.pgAt || PG;
      pg.root.position.set(at.x + pg.dx, at.y + pg.jump, at.z);
      pg.root.scale.set(pg.s * (1 + pg.sq * 0.12), pg.s * (1 + br - pg.sq * 0.16), pg.s * (1 + pg.sq * 0.12));
      pg.root.rotation.set(0, at.yaw - pg.turn, pg.lean + pg.reach * 0.32 + Math.sin(now / 900) * 0.015);   // reach — нахил усім тілом до колеса / столу
    }
    if (R.composer) R.composer.render(); else R.renderer.render(R.scene, R.camera);
  }
  function pgReset() { const pg = R && R.pg; if (pg) Object.assign(pg, { dx: 0, jump: 0, sq: 0, lean: 0, reach: 0, turn: 0 }); }
  // пінгвін підходить, присідає, стрибає до обода й хапає його; далі колесо стартує, а він повисає й приземляється
  async function penguinPull(my) {
    const pg = R && R.pg; if (!pg) return;
    pgReset();
    const step = PG.x - (WR + 1.15);                        // скільки підійти, щоб дістати до обода
    for (let i = 0; i < 3; i++) {                          // три перевальці
      const a = pg.dx, b = -step * (i + 1) / 3;
      sfx('br-step' + (1 + i % 4), 0.35);
      await tween(190, k => { pg.dx = a + (b - a) * k; pg.jump = Math.sin(k * Math.PI) * 0.16; pg.lean = (i % 2 ? 1 : -1) * 0.12 * Math.sin(k * Math.PI); pg.turn = 0.3 * (i + k) / 3; });
      if (my !== token) return;
    }
    await tween(200, k => { pg.sq = k; pg.reach = k * 0.5; });                                   // присів
    if (my !== token) return;
    sfx('rl-whoosh', 0.22);
    await tween(300, k => { pg.sq = 1 - k * 1.5; pg.jump = k * 0.95; pg.reach = 0.5 + k * 0.5; pg.lean = 0.2 * k; }, t => 1 - (1 - t) * (1 - t));   // стрибок до обода
  }
  async function penguinBack(my) {
    const pg = R && R.pg; if (!pg) return;
    const j0 = pg.jump, d0 = pg.dx;
    await tween(260, k => { pg.jump = j0 * (1 - k * k); pg.reach = 1 - k * 0.8; pg.sq = -0.5 + k * 1.3; pg.lean = 0.2 * (1 - k); });   // тягне обід вагою й приземляється
    if (my !== token) return;
    sfx('br-land', 0.4);
    await tween(220, k => { pg.sq = 0.8 * (1 - k); pg.reach = 0.2 * (1 - k); });
    for (let i = 0; i < 3 && my === token; i++) {
      const a = pg.dx, b = d0 * (1 - (i + 1) / 3);
      await tween(200, k => { pg.dx = a + (b - a) * k; pg.jump = Math.sin(k * Math.PI) * 0.14; pg.lean = (i % 2 ? -1 : 1) * 0.1 * Math.sin(k * Math.PI); pg.turn = 0.3 * (1 - (i + k) / 3); });
    }
  }
  // радіє (ставка зіграла) або сутулиться (нічого не випало)
  async function penguinReact(my, good) {
    const pg = R && R.pg; if (!pg) return;
    if (good) for (let i = 0; i < 3 && my === token; i++) await tween(300, k => { pg.jump = Math.sin(k * Math.PI) * 0.55; pg.reach = Math.sin(k * Math.PI) * 0.7; pg.sq = -0.3 * Math.sin(k * Math.PI); });
    else await tween(500, k => { pg.lean = -0.16 * k; pg.sq = 0.35 * k; });
  }

  // ── хто грає ──
  function poolNow() {
    const drawn = new Set((typeof winnersHistory !== 'undefined' ? winnersHistory : []).map(w => norm(w.name)));
    return (typeof state !== 'undefined' && state.participants ? state.participants : []).filter(p => !drawn.has(norm(p)));
  }
  function askPlayer() {
    ensureDom();
    return new Promise(res => {
      const m = $('stake-start'), pool = poolNow(), nick = $('sk-start-nick');
      const done = v => { m.classList.remove('show'); res(v); };
      const list = [...new Set([...CHATTERS.slice().reverse(), ...((typeof state !== 'undefined' && state.participants) || [])])].slice(0, 300);
      $('sk-start-list').innerHTML = list.map(n => '<option value="' + esc(n) + '"></option>').join('');
      nick.value = '';
      const rb = $('sk-start-roll'); rb.disabled = !pool.length;
      rb.textContent = pool.length ? 'Рулетка среди участников (' + pool.length + ')' : 'Рулетка — нет участников';
      const go = () => { const n = String(nick.value || '').trim().replace(/^@+/, ''); if (!n) { nick.focus(); nick.classList.add('err'); setTimeout(() => nick.classList.remove('err'), 500); return; } done({ player: n }); };
      $('sk-start-go').onclick = go;
      nick.onkeydown = e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') done(null); };
      rb.onclick = () => { if (!rb.disabled) done({ roll: true }); };
      $('sk-start-x').onclick = () => done(null);
      m.classList.add('show'); setTimeout(() => nick.focus(), 50);
    });
  }
  async function pickPlayer(pool) {
    const drawPool = typeof blEligible === 'function' && blEligible(pool).length ? blEligible(pool) : pool;
    const pick = async () => (typeof rollPick === 'function' ? (await rollPick(drawPool, 1, 'Крейзи: кто играет (из ' + drawPool.length + ')'))[0] : drawPool[rnd(drawPool.length)]);
    if (typeof window.rouletteSpin === 'function') return window.rouletteSpin({ pool, pick, hint: 'Кто играет в «Крейзи»?' });
    return pick();
  }
  function setPlayer(p) {
    $('sk-who-n').textContent = p;
    const av = $('sk-av'); av.innerHTML = '<span>' + esc((p[0] || '?').toUpperCase()) + '</span>';
    if (window.WC && WC.avatar) { try { WC.avatar(av, p); } catch (e) {} }
    if (window.kpWinnerInfo) kpWinnerInfo($('sk-winfo'), p);
  }

  // ── ставки ──
  const placed = () => FIELDS.reduce((a, f) => a + S.bets[f.k], 0);
  function renderBets() {
    const left = S.bank - placed(), lock = S.state !== 'bet', bank = $('sk-left').parentElement;
    $('sk-left').textContent = fmt(left); bank.classList.toggle('zero', left === 0); bank.classList.toggle('hide', lock);
    if (R) for (const tk of R.tickets) { drawTicket(tk); setChips(tk); }
    $('sk-tools').innerHTML = lock ? '' :
      '<div class="sk-chips">' + CHIPS.map(c => '<button type="button" class="sk-chip' + (S.chip === c ? ' on' : '') + '" data-chip="' + c + '">' + fmt(c) + '</button>').join('') +
      '<button type="button" class="sk-chip' + (S.chip === 'all' ? ' on' : '') + '" data-chip="all">всё</button></div>' +
      '<button type="button" class="sk-btn sk-ghost sk-sm" data-t="even">Поровну</button><button type="button" class="sk-btn sk-ghost sk-sm" data-t="clear">Сброс</button>';
    if (!lock) {
      setCtrl('<button class="sk-btn sk-go sk-spin" type="button" id="sk-spin"' + (left === 0 ? '' : ' disabled') + '>Крутить колесо</button>');
      $('sk-spin').onclick = spin;
      say(left === 0 ? 'Ставки сделаны — можно крутить' : 'Клик по билету ставит фишку, правый клик — снимает');
    }
  }
  // новий банк під час розкладки: ставки, що вже лежать, лишаються, якщо вміщаються; інакше скидаються
  function setBank(v) {
    if (!S || S.state !== 'bet') return;
    const b = Math.max(100, Math.round((+v || BANK_DEF) / 100) * 100);
    S.bank = b; $('sk-bank-in').value = b;
    try { localStorage.setItem(BANK_KEY, String(b)); } catch (e) {}
    if (placed() > b) for (const f of FIELDS) S.bets[f.k] = 0;
    renderBets();
  }
  function bet(k, a) {
    if (!S || S.state !== 'bet') return;
    const left = S.bank - placed(), chip = S.chip === 'all' ? Infinity : S.chip;
    if (a === '+') { const v = Math.min(chip, left); if (v <= 0) return; S.bets[k] += v; sfx('pl-pick', 0.5); }
    else { const v = Math.min(chip, S.bets[k]); if (v <= 0) return; S.bets[k] -= v; sfx('pl-pick', 0.4, 0.75); }
    renderBets();
  }
  function onToolsClick(e) {
    if (!S || S.state !== 'bet') return;
    const chip = e.target.closest('[data-chip]'); if (chip) { S.chip = chip.dataset.chip === 'all' ? 'all' : +chip.dataset.chip; renderBets(); return; }
    const tool = e.target.closest('[data-t]'); if (!tool) return;
    if (tool.dataset.t === 'clear') for (const f of FIELDS) S.bets[f.k] = 0;
    else { const q = Math.floor(S.bank / 4 / 100) * 100; for (const f of FIELDS) S.bets[f.k] = q; S.bets.x2 += S.bank - q * 4; }
    sfx('pl-pick', 0.5); renderBets();
  }

  // ── колесо ──
  async function spin() {
    if (!S || S.state !== 'bet' || S.bank - placed() !== 0) return;
    const my = token; S.state = 'spin'; renderBets(); setCtrl(''); say('Пингвин крутит колесо…');
    toggleOdds(false);
    const idx = pickSector(), da = 360 / SEG;
    // сектор idx має опинитись під язичком (угорі): центр сектора — на куті (idx + 0.5)·da за годинниковою
    const jitter = (rnd(1000) / 1000 - 0.5) * da * 0.6, target = 360 - (idx + 0.5) * da + jitter;
    await penguinPull(my); if (my !== token) return;
    const from = wheelRot, to = Math.ceil(from / 360) * 360 + 360 * 5 + target, T = 8200;
    let last = Math.floor(from / da), tickAt = 0;
    R.spinning = true; R.hitIdx = null;
    penguinBack(my);
    R.zoom = 0;
    await tween(T, k => {
      wheelRot = from + (to - from) * k;
      // камера плавно наїжджає на верх колеса, коли воно сповільнюється (за часом спіну 42…72 %), і тримає крупний план до зупинки
      const tt = 1 - Math.pow(1 - k, 1 / 3.4), zz = smooth(clamp((tt - 0.42) / 0.3, 0, 1));
      if (zz !== R.zoom) { R.zoom = zz; resize(); }
      const c = Math.floor(wheelRot / da); if (c !== last) { last = c; const nw = performance.now(); if (nw - tickAt > 110) { tickAt = nw; sfx('rl-tick', 0.03 + 0.03 * k, 0.72 - 0.12 * k); } }   // тихо, нижчим тоном і не частіше ніж раз на 70 мс — на розгоні не тріщить
    }, t => 1 - Math.pow(1 - t, 3.4));
    if (my !== token) return;
    R.spinning = false; wheelRot = to % 360;
    const k = WHEEL[idx]; S.hit = k; R.hitIdx = idx; drawFace(idx);
    renderBets();
    const stake = S.bets[k];
    penguinReact(my, stake > 0);
    await wait(1300); if (my !== token) return;   // потримати крупний план сектора, що випав
    await tween(750, z => { R.zoom = 1 - z; resize(); }); if (my !== token) return;
    R.zoom = 0; resize();
    if (k === 'x2') {
      if (stake > 0) { sfx('pl-double', 0.7); say('Выпало <b>x2</b> — ставка ' + fmt(stake) + ' удваивается'); await wait(1500); if (my !== token) return; return finish(stake * 2, 'x2 · ставка ' + fmt(stake)); }
      sfx('dnd-bad', 0.6); say('Выпало <b>x2</b>, но на него не ставили'); await wait(1700); if (my !== token) return; return finish(0, 'выпало x2 — ставки не было');
    }
    if (stake <= 0) { sfx('dnd-bad', 0.6); say('Выпал бонус «' + F[k].name + '», но на него не ставили'); await wait(1900); if (my !== token) return; return finish(0, 'выпал бонус «' + F[k].name + '» — ставки не было'); }
    sfx('pl-big', 0.7); say('Бонус «<b>' + F[k].name + '</b>» — ставка ' + fmt(stake));
    await wait(1400); if (my !== token) return;
    S.state = 'bonus';
    const mult = await (k === 'tower' ? playTower : k === 'dice' ? playDice : playCards)(my, stake);
    if (my !== token || mult == null) return;
    await wait(2400); if (my !== token) return;   // дати роздивитись підсумок бонусу, перш ніж його закриє картка виграшу
    finish(stake * mult, mult ? '«' + F[k].name + '» ' + xs(mult) + ' · ставка ' + fmt(stake) : 'бонус «' + F[k].name + '» — ставка ' + fmt(stake) + ' сгорела');
  }
  // ══ бонуси у 3D: кожен — своя «сцена» в тій самій студії; перехід — через коротке затемнення ══
  const CAMS = {
    main:  { p: [0, 5.6, 17],   l: [0, 3.75, 0] },
    top:   { p: [0, 7.5, 6.4],  l: [0, 7.05, 0] },   // крупний план язичка й верхніх секторів (вісь колеса — WY, радіус WR)
    tower: { p: [0, 5.0, 17.5], l: [0, 4.9, 0] },
    dice:  { p: [0, 6.0, 11.5], l: [0, 2.7, 0] },
    cards: { p: [0, 3.9, 10.8], l: [-0.5, 3.1, 0] },
  };
  const PGAT = { main: null, tower: { x: 5.6, y: 0.22, z: 1.4, yaw: -0.55 }, dice: { x: 5.3, y: 0.22, z: -0.6, yaw: -0.55 }, cards: { x: 5.3, y: 0.22, z: -0.4, yaw: -0.5 } };
  function setStage(name) {
    if (!R) return;
    R.stage = name; R.main.visible = name === 'main';
    R.tower.g.visible = name === 'tower'; R.dice.g.visible = name === 'dice'; R.cards.g.visible = name === 'cards';
    R.table.visible = name === 'cards';
    R.cam = CAMS[name]; R.pgAt = PGAT[name]; R.pick = null; pgReset(); resize();
    $('sk-info').classList.toggle('show', name !== 'main');
  }
  async function toStage(name) {
    const f = $('sk-fade'); f.classList.add('on'); await wait(380);
    setStage(name);
    await wait(80); f.classList.remove('on'); await wait(380);
  }
  const info = (t, v) => { $('sk-info-t').textContent = t; $('sk-info-v').textContent = v; };
  function rrect(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
  // табличка з текстом (площина з canvas-текстурою); m.userData.set(текст, колір, тло) перемальовує
  function label(text, sw, col, bg) {
    const tx = canvasTex(256, 128), m = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw / 2), new THREE.MeshBasicMaterial({ map: tx.t, transparent: true }));
    m.userData.set = (t, c, b) => {
      const x = tx.x; x.clearRect(0, 0, 256, 128);
      if (b) { x.fillStyle = b; rrect(x, 6, 14, 244, 100, 30); x.fill(); }
      x.fillStyle = c || '#fff'; x.font = '800 ' + (String(t).length > 3 ? 54 : 66) + 'px ' + FONT; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 128, 68);
      tx.t.needsUpdate = true;
    };
    m.userData.set(text, col, bg); return m;
  }
  function buildBonuses() {
    const M = R.mats, scene = R.scene;
    // спільний стіл (кубики, карти)
    const table = new THREE.Group(); scene.add(table); R.table = table;
    const felt = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 0.3, 64), new THREE.MeshStandardMaterial({ color: '#0f6b46', roughness: 0.95 })); felt.position.y = 1.05; felt.receiveShadow = true; table.add(felt);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.16, 12, 80), M.gold); trim.rotation.x = Math.PI / 2; trim.position.y = 1.2; trim.castShadow = true; table.add(trim);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.5, 0.9, 32), M.red); leg.position.y = 0.45; leg.castShadow = true; table.add(leg);

    // ── Башня ──
    const tg = new THREE.Group(); scene.add(tg);
    const T = R.tower = { g: tg, floors: [] }, fh = 1.24, w = 5.4, d = 1.5, y0 = 0.6;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.4, d + 0.8), M.gold); base.position.y = 0.4; base.castShadow = true; base.receiveShadow = true; tg.add(base);
    const doorG = new THREE.BoxGeometry(1.05, 0.9, 0.07), gemG = new THREE.OctahedronGeometry(0.3, 0), bombG = new THREE.SphereGeometry(0.27, 20, 14), knobG = new THREE.SphereGeometry(0.05, 10, 8);
    const gemM = new THREE.MeshStandardMaterial({ color: '#35e08a', emissive: '#0f8a4a', roughness: 0.2, metalness: 0.3 });
    const bombM = new THREE.MeshStandardMaterial({ color: '#2a0508', emissive: '#c8101e', emissiveIntensity: 0.8, roughness: 0.5 });
    const holeM = new THREE.MeshBasicMaterial({ color: '#12050a' });
    for (let i = 0; i < TOWER.length; i++) {
      const y = y0 + i * fh, bm = new THREE.MeshStandardMaterial({ color: '#6a2bb0', roughness: 0.5, metalness: 0.15, emissive: '#000' });
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, fh - 0.1, d), bm); body.position.y = y + (fh - 0.1) / 2; body.castShadow = true; body.receiveShadow = true; tg.add(body);
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.1, d + 0.2), M.gold); ledge.position.y = y + fh - 0.05; ledge.castShadow = true; tg.add(ledge);
      const lab = label(xs(TOWER[i]), 1.3, '#fff'); lab.position.set(-w / 2 - 0.85, y + fh / 2, d / 2); tg.add(lab);
      const doors = [];
      for (let k = 0; k < 3; k++) {
        const cx = (k - 1) * 1.5 + 0.3, cy = y + (fh - 0.1) / 2;
        const hole = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.9), holeM); hole.position.set(cx, cy, d / 2 + 0.005); tg.add(hole);
        const gem = new THREE.Mesh(gemG, gemM); gem.position.set(cx, cy, d / 2 + 0.14); gem.scale.set(0.8, 1, 0.4); gem.visible = false; tg.add(gem);
        const bomb = new THREE.Mesh(bombG, bombM); bomb.position.set(cx, cy - 0.05, d / 2 + 0.14); bomb.scale.z = 0.45; bomb.visible = false; tg.add(bomb);
        const piv = new THREE.Group(); piv.position.set(cx - 0.525, cy, d / 2 + 0.3); tg.add(piv);
        const dm = new THREE.MeshStandardMaterial({ color: '#ffcf5a', roughness: 0.45, metalness: 0.35 });
        const mesh = new THREE.Mesh(doorG, dm); mesh.position.x = 0.525; mesh.castShadow = true; mesh.userData.d = k; piv.add(mesh);
        const knob = new THREE.Mesh(knobG, M.red); knob.position.set(0.93, 0, 0.06); piv.add(knob);
        doors.push({ piv, mesh, dm, gem, bomb });
      }
      T.floors.push({ bm, doors, lab });
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.66, 1.5, 4), M.red); roof.rotation.y = Math.PI / 4; roof.position.y = y0 + TOWER.length * fh + 0.75; roof.castShadow = true; tg.add(roof);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), M.gold); ball.position.y = y0 + TOWER.length * fh + 1.6; tg.add(ball);

    // ── Кубики ──
    const dg = new THREE.Group(); scene.add(dg);
    const pipTex = v => { const t = canvasTex(128, 128), x = t.x; x.fillStyle = '#f6f1e4'; x.fillRect(0, 0, 128, 128); x.fillStyle = v === 1 ? '#c8172f' : '#14141c';
      for (const p of PIPS[v]) { x.beginPath(); x.arc(28 + (p % 3) * 36, 28 + Math.floor(p / 3) * 36, v === 1 ? 17 : 12, 0, 7); x.fill(); } return t.t; };
    const faceM = [0, 1, 2, 3, 4, 5, 6].map(v => v ? new THREE.MeshStandardMaterial({ map: pipTex(v), roughness: 0.35 }) : null);
    const dieG = new THREE.BoxGeometry(0.85, 0.85, 0.85);
    // барабан: червоний корпус із золотими обручами, світла мембрана зверху (прогинається під кубиками)
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 2.8, DRUM_Y - 0.2, 64, 1, true), M.red); drum.position.y = 0.2 + (DRUM_Y - 0.2) / 2; drum.castShadow = true; drum.receiveShadow = true; dg.add(drum);
    for (const [y, r] of [[DRUM_Y, 3.1], [0.3, 2.82]]) { const hp = new THREE.Mesh(new THREE.TorusGeometry(r, 0.13, 12, 80), M.gold); hp.rotation.x = Math.PI / 2; hp.position.y = y; hp.castShadow = true; dg.add(hp); }
    for (let i = 0; i < 12; i++) {                                    // шнурівка зиґзаґом по корпусу
      const a0 = i * Math.PI / 6, a1 = (i + 0.5) * Math.PI / 6, up = i % 2 === 0;
      const A = new THREE.Vector3(Math.sin(a0) * (up ? 2.86 : 3.12), up ? 0.36 : DRUM_Y - 0.1, Math.cos(a0) * (up ? 2.86 : 3.12)), B = new THREE.Vector3(Math.sin(a1 + Math.PI / 12) * (up ? 3.12 : 2.86), up ? DRUM_Y - 0.1 : 0.36, Math.cos(a1 + Math.PI / 12) * (up ? 3.12 : 2.86));
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, A.distanceTo(B), 6), M.gold); rope.position.copy(A).add(B).multiplyScalar(0.5); rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); dg.add(rope);
    }
    const mem = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.08, 64), new THREE.MeshStandardMaterial({ color: '#f3e6c8', roughness: 0.85 })); mem.position.y = DRUM_Y; mem.receiveShadow = true; dg.add(mem);
    R.dice = { g: dg, mem, d: [0, 1].map(() => { const m = new THREE.Mesh(dieG, [3, 4, 1, 6, 2, 5].map(v => faceM[v])); m.castShadow = true; dg.add(m); return m; }) };

    // ── Выше-ниже ──
    const cg = new THREE.Group(); scene.add(cg);
    const rack = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.22, 0.7), M.gold); rack.position.set(-0.9, 1.74, 0); rack.castShadow = true; cg.add(rack);
    const bt = canvasTex(256, 368); { const x = bt.x; x.fillStyle = '#8c1226'; x.fillRect(0, 0, 256, 368); x.strokeStyle = '#ffcf5a'; x.lineWidth = 8; rrect(x, 18, 18, 220, 332, 22); x.stroke();
      x.fillStyle = '#ffcf5a'; for (let i = 0; i < 5; i++) for (let j = 0; j < 7; j++) { x.beginPath(); x.arc(48 + i * 40, 64 + j * 40, 6, 0, 7); x.fill(); } }
    const lad = HL.map((m, i) => { const l = label(xs(m), 1.15, '#fff', '#3a1420'); l.position.set((i - 2) * 1.3 - 0.5, 5.05, 0); cg.add(l); return l; });
    R.cards = { g: cg, back: new THREE.MeshStandardMaterial({ map: bt.t, roughness: 0.6 }), edge: new THREE.MeshStandardMaterial({ color: '#f6f1e4', roughness: 0.7 }), geo: new THREE.BoxGeometry(1.6, 2.3, 0.03), list: [], lad };
    tg.visible = dg.visible = cg.visible = table.visible = false;
  }

  // ── бонус «Башня»: шість поверхів, на кожному три двері, за одними — пастка. Пройшов — множник росте, можна забрати.
  //    Бомба згоряє все (x0) — ризик справжній, інакше бонус був би завжди кращий за x2. ──
  const TOWER = [3, 4, 6, 9, 14, 20];
  function towerLight(fl) {
    R.tower.floors.forEach((f, i) => {
      f.bm.emissive.set(i === fl ? '#3a1470' : '#000'); f.bm.color.set(i === fl ? '#8a44e0' : i < fl ? '#5a2a90' : '#432060');
      f.lab.userData.set(xs(TOWER[i]), i === fl ? '#ffe9a8' : i < fl ? '#35e08a' : '#b9a6d6');
      for (const d of f.doors) d.dm.color.set(i === fl ? '#ffcf5a' : '#9a7a4a');
    });
  }
  function towerReset() {
    for (const f of R.tower.floors) for (const d of f.doors) { d.piv.rotation.y = 0; d.gem.visible = d.bomb.visible = false; }
    towerLight(0);
  }
  async function playTower(my, stake) {
    towerReset(); await toStage('tower'); if (my !== token) return null;
    return new Promise(res => {
      let fl = 0, mult = 0, busy = false;
      const upd = () => {
        towerLight(fl); info('Башня', mult ? xs(mult) + ' = ' + fmt(stake * mult) : 'первый этаж');
        setCtrl(fl > 0 ? '<button class="sk-btn sk-go" type="button" id="sk-take">Забрать ' + xs(mult) + '</button>' : '');
        if ($('sk-take')) $('sk-take').onclick = () => { if (busy) return; busy = true; R.pick = null; sfx('dnd-deal', 0.7); setCtrl(''); say('Забрал <b>' + xs(mult) + '</b>'); penguinReact(my, true); res(mult); };
        say(fl === 0 ? 'За одной из трёх дверей — бомба: она сжигает всё. Выбери дверь' : 'Идём выше (бомба сожжёт всё) или забираем?');
        R.pick = { list: R.tower.floors[fl].doors.map(d => d.mesh), fn: onDoor };
      };
      const onDoor = async mesh => {
        if (busy || my !== token) return;
        busy = true; R.pick = null; setCtrl('');
        const doors = R.tower.floors[fl].doors, trap = rnd(3), pick = mesh.userData.d;
        doors.forEach((d, i) => { d.bomb.visible = i === trap; d.gem.visible = i !== trap; });
        sfx('dnd-tick', 0.6);
        await tween(650, k => { doors[pick].piv.rotation.y = Math.sin(k * Math.PI * 5) * 0.07; });        // двері тремтять — інтрига
        if (my !== token) return res(null);
        sfx('ch-flip', 0.6);
        await tween(420, k => { doors[pick].piv.rotation.y = -1.8 * k; });
        tween(420, k => { doors.forEach((d, i) => { if (i !== pick) d.piv.rotation.y = -1.8 * k; }); });   // решта відчиняється слідом
        if (my !== token) return res(null);
        if (pick === trap) { sfx('dnd-bad', 0.7); say('Бомба! Ставка сгорела'); info('Башня', 'x0'); penguinReact(my, false); return res(0); }
        mult = TOWER[fl]; fl++; sfx('dnd-good', 0.7, 1 + fl * 0.05);
        info('Башня', xs(mult) + ' = ' + fmt(stake * mult));
        if (fl >= TOWER.length) { towerLight(-1); say('Вершина башни — <b>' + xs(mult) + '</b>!'); sfx('pl-win', 0.7); penguinReact(my, true); return res(mult); }
        await wait(800); if (my !== token) return res(null);
        busy = false; upd();
      };
      upd();
    });
  }
  // ── бонус «Кубики»: один підкид; множник = більший із двох кубиків, дубль подвоює (x2…x12); одиниця на будь-якому кубику — x0 (11 із 36) ──
  const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
  const DIE_N = { 1: [0, 1, 0], 6: [0, -1, 0], 3: [1, 0, 0], 4: [-1, 0, 0], 2: [0, 0, 1], 5: [0, 0, -1] };   // нормаль грані зі значенням
  const dieQuat = v => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28)
    .multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...DIE_N[v]), new THREE.Vector3(0, 1, 0)));
  const DRUM_Y = 1.7, DIE_UP = DRUM_Y + 0.04 + 0.425;                     // висота мембрани барабана й центру кубика, що лежить на ній
  function diceRest(a, b) { R.dice.mem.position.y = DRUM_Y; R.dice.d.forEach((m, i) => { m.position.set(i ? 0.8 : -0.8, DIE_UP, 0.3); m.quaternion.copy(dieQuat(i ? b : a)); }); }
  // барабан-батут: мембрана прогинається й підкидає кубики, вони кілька разів підстрибують (щораз нижче), крутяться й завмирають потрібною гранню догори
  async function bounceDice(a, b) {
    const D = R.dice, H = [3.1, 2.3, 1.5, 0.8, 0.3], dur = H.map(h => 330 + 190 * Math.sqrt(h)), T = dur.reduce((x, y) => x + y, 0);
    sfx('rl-whoosh', 0.4, 1.3);
    await tween(240, k => { const dip = Math.sin(k * Math.PI * 0.5) * 0.28; D.mem.position.y = DRUM_Y - dip; D.d.forEach(m => { m.position.y = DIE_UP - dip; }); });   // мембрана «заряджається»
    const kick = [0, 0];
    await Promise.all(D.d.map((m, i) => {
      const fin = dieQuat(i ? b : a), ax = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), sq = new THREE.Quaternion();
      const x0 = m.position.x, z0 = m.position.z, x1 = (i ? 0.85 : -0.85) + (Math.random() - 0.5) * 0.7, z1 = 0.2 + (Math.random() - 0.5) * 1.2, off = i * 0.07;
      let seg = 0;
      return tween(T, k => {
        let t = Math.max(0, k - off) / (1 - off) * T, j = 0;                 // другий кубик трохи відстає — стрибають не синхронно
        while (j < H.length - 1 && t > dur[j]) { t -= dur[j]; j++; }
        const u = Math.min(1, t / dur[j]);
        if (j !== seg) { seg = j; kick[i] = 1; sfx('pl-peg', 0.55 - j * 0.08, 0.6 + i * 0.08 + j * 0.05); }
        m.position.set(x0 + (x1 - x0) * smooth(k), DIE_UP + H[j] * 4 * u * (1 - u), z0 + (z1 - z0) * smooth(k));
        sq.setFromAxisAngle(ax, Math.pow(1 - k, 1.8) * 26); m.quaternion.copy(sq).multiply(fin);
        if (i === 0) { kick[0] *= 0.86; kick[1] *= 0.86; D.mem.position.y = DRUM_Y - Math.max(kick[0], kick[1]) * 0.16; }   // мембрана здригається від кожного удару
      }, t => t);
    }));
    D.mem.position.y = DRUM_Y; D.d.forEach(m => { m.position.y = DIE_UP; });
  }
  async function playDice(my, stake) {
    diceRest(6, 6); await toStage('dice'); if (my !== token) return null;
    return new Promise(res => {
      info('Кубики', 'бросок'); say('Множитель — больший кубик, дубль удваивает. Выпала единица — всё сгорает');
      setCtrl('<button class="sk-btn sk-go" type="button" id="sk-roll">Подбросить кубики</button>');
      $('sk-roll').onclick = async () => {
        setCtrl('');
        const a = 1 + rnd(6), b = 1 + rnd(6), hi = Math.max(a, b), mult = a === 1 || b === 1 ? 0 : a === b ? hi * 2 : hi;
        await bounceDice(a, b); if (my !== token) return res(null);
        info('Кубики', mult ? xs(mult) + ' = ' + fmt(stake * mult) : 'x0');
        if (!mult) { sfx('dnd-bad', 0.7); say('Выпала единица (' + a + ' и ' + b + ') — ставка сгорела'); }
        else if (a === b) { sfx('pl-double', 0.7); say('Дубль ' + a + '–' + b + ': x' + hi + ' удваивается — <b>' + xs(mult) + '</b>'); }
        else { sfx(mult >= 5 ? 'pl-win' : 'dnd-good', 0.7); say('Выпало ' + a + ' и ' + b + ' — больший ' + hi + ', итог <b>' + xs(mult) + '</b>'); }
        penguinReact(my, mult >= 4); res(mult);
      };
    });
  }
  // ── бонус «Выше-ниже»: вгадати, старша наступна карта чи молодша (рівна — зараховується). До п'яти вгадувань: x2 → x10.
  //    Помилка згоряє все (x0); після кожної вгаданої можна забрати. HL[n − 1] — множник за n вгаданих. ──
  const HL = [2, 3, 4, 6, 10], RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'В', 'Д', 'К', 'Т'], SUITS = ['♠', '♥', '♦', '♣'];
  const CARD = { cur: [-1.0, 3.0], next: [0.9, 3.0], y0: 1.85 };
  function cardFace(c) {
    const t = canvasTex(256, 368), x = t.x, red = c.s === 1 || c.s === 2;
    x.fillStyle = '#f6f1e4'; x.fillRect(0, 0, 256, 368); x.fillStyle = red ? '#c8172f' : '#14141c'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '800 150px ' + FONT; x.fillText(RANKS[c.r], 128, 150); x.font = '110px sans-serif'; x.fillText(SUITS[c.s], 128, 285);
    x.font = '800 40px ' + FONT; x.fillText(RANKS[c.r], 38, 40);
    return new THREE.MeshStandardMaterial({ map: t.t, roughness: 0.6 });
  }
  // карта стоїть на планці; сорочкою до камери, поки не розкрита (rotation.y = π)
  function newCard(c, x, faceUp) {
    const C = R.cards, m = new THREE.Mesh(C.geo, [C.edge, C.edge, C.edge, C.edge, c ? cardFace(c) : C.edge, C.back]);
    m.castShadow = true; m.position.set(x, 3.0, 0.05); m.rotation.y = faceUp ? 0 : Math.PI; C.g.add(m); C.list.push(m); return m;
  }
  function cardsClear() { const C = R.cards; for (const m of C.list) { C.g.remove(m); if (m.material[4] !== C.edge) { if (m.material[4].map) m.material[4].map.dispose(); m.material[4].dispose(); } } C.list = []; }
  function ladder(step) { R.cards.lad.forEach((l, i) => l.userData.set(xs(HL[i]), i === step - 1 ? '#0c0c14' : i < step ? '#fff' : '#a08890', i === step - 1 ? '#ffcf5a' : i < step ? '#0f6b46' : '#3a1420')); }   // step — скільки вже вгадано
  async function playCards(my, stake) {
    cardsClear(); ladder(0);   // жоден щабель ще не взято
    // перша карта — із середини колоди (5…10), щоб перше рішення не було очевидним
    let cur = { r: 3 + rnd(6), s: rnd(4) }, step = 0, busy = false;
    let mCur = newCard(cur, CARD.cur[0], true), mNext = newCard(null, CARD.next[0], false); const trail = [];
    await toStage('cards'); if (my !== token) return null;
    return new Promise(res => {
      const cur_x = () => (step ? HL[step - 1] : 0);
      const show = () => { ladder(step); info('Выше-ниже', step ? xs(cur_x()) + ' = ' + fmt(stake * cur_x()) : 'первая карта'); };
      const offer = () => {
        setCtrl('<button class="sk-btn sk-go" type="button" data-g="hi">Выше ▲</button><button class="sk-btn sk-go" type="button" data-g="lo">Ниже ▼</button>' + (step ? '<button class="sk-btn sk-ghost" type="button" id="sk-take">Забрать ' + xs(cur_x()) + '</button>' : ''));
        $('sk-ctrl').querySelectorAll('[data-g]').forEach(b => b.onclick = () => guess(b.dataset.g));
        if ($('sk-take')) $('sk-take').onclick = () => { if (busy) return; busy = true; setCtrl(''); sfx('dnd-deal', 0.7); say('Забрал <b>' + xs(cur_x()) + '</b>'); penguinReact(my, true); res(cur_x()); };
        say('Карта ' + RANKS[cur.r] + ' — следующая старше или младше? Равная засчитывается, ошибка сжигает всё');
      };
      const guess = async g => {
        if (busy || my !== token) return; busy = true; setCtrl(''); sfx('dnd-tick', 0.6);
        const nx = { r: rnd(13), s: rnd(4) };
        mNext.material[4] = cardFace(nx);
        await tween(450, k => { mNext.position.y = 3.0 + Math.sin(k * Math.PI) * 0.25; });                    // карта підстрибує перед розкриттям
        if (my !== token) return res(null);
        sfx('ch-flip', 0.6);
        await tween(480, k => { mNext.rotation.y = Math.PI * (1 - k); });
        if (my !== token) return res(null);
        const ok = nx.r === cur.r || (g === 'hi' ? nx.r > cur.r : nx.r < cur.r);
        await wait(500); if (my !== token) return res(null);
        if (!ok) { sfx('dnd-bad', 0.7); tween(500, k => { mNext.rotation.z = Math.sin(k * Math.PI * 4) * 0.08 * (1 - k); }); say('Не угадал — ставка сгорела'); info('Выше-ниже', 'x0'); penguinReact(my, false); return res(0); }
        step++; sfx('dnd-good', 0.7, 1 + step * 0.05); show();
        // розкрита карта стає поточною, попередня йде в ряд ліворуч (не більше трьох)
        trail.unshift(mCur); const old = trail.length > 3 ? trail.pop() : null;
        const from = trail.map(m => ({ x: m.position.x, s: m.scale.x })), nx0 = mNext.position.x;
        await tween(450, k => {
          trail.forEach((m, i) => { const tx = -3.0 - i * 1.1, ts = 0.6; m.position.x = from[i].x + (tx - from[i].x) * k; const s = from[i].s + (ts - from[i].s) * k; m.scale.setScalar(s); m.position.y = CARD.y0 + 1.15 * s; });
          mNext.position.x = nx0 + (CARD.cur[0] - nx0) * k;
          if (old) { old.position.y -= 0.06; old.scale.setScalar(Math.max(0.01, 0.6 * (1 - k))); }
        });
        if (old) { R.cards.g.remove(old); R.cards.list.splice(R.cards.list.indexOf(old), 1); }
        if (my !== token) return res(null);
        mCur = mNext; cur = nx;
        if (step >= HL.length) { sfx('pl-win', 0.7); say('Пять из пяти — <b>' + xs(cur_x()) + '</b>!'); penguinReact(my, true); return res(cur_x()); }
        mNext = newCard(null, 6.5, false);
        await tween(350, k => { mNext.position.x = 6.5 + (CARD.next[0] - 6.5) * k; });
        if (my !== token) return res(null);
        busy = false; offer();
      };
      show(); offer();
    });
  }

  // ── підсумок ──
  function finish(win, how) {
    if (!S) return;
    S.state = 'done'; S.win = win; setCtrl(''); say('');
    const profit = win - S.bank;
    $('sk-result-k').innerHTML = win > 0 ? '<b>' + esc(S.player) + '</b> выигрывает' : '<b>' + esc(S.player) + '</b> — без выигрыша';
    $('sk-result-v').textContent = win > 0 ? fmt(win) : '0';
    $('sk-result-v').classList.toggle('lose', win <= 0);
    $('sk-result-s').textContent = how + (win > 0 ? ' · банк был ' + fmt(S.bank) + (profit >= 0 ? ' (+' + fmt(profit) + ')' : ' (−' + fmt(-profit) + ')') : '');
    // «Ещё спин» — той самий гравець, без вибору заново (крутити скільки завгодно); «Другой игрок» — як раніше, з вибором
    $('sk-result-b').innerHTML = '<button class="sk-btn sk-go" type="button" id="sk-again">Ещё спин</button><button class="sk-btn sk-ghost" type="button" onclick="startStake()">Другой игрок</button><button class="sk-btn sk-ghost" type="button" onclick="closeStakeOverlay()">Закрыть</button>';
    const again = S.player; $('sk-again').onclick = () => startStake(again);
    $('sk-result').classList.add('show');
    sfx(win > S.bank ? 'rl-win' : win > 0 ? 'dnd-good' : 'dnd-bad', 0.7);
    if (typeof phase !== 'undefined') phase = 'idle';
    // у переможці — один раз за гравця, а не за кожен повторний спін
    if (norm(S.player) !== lastAdded) { lastAdded = norm(S.player); try { if (typeof addWinner === 'function') addWinner(S.player); } catch (e) { console.warn('[stake] addWinner', e); } }
  }

  // ── старт / закриття ──
  function resetBoard() {
    $('sk-result').classList.remove('show'); $('sk-fade').classList.remove('on');
    $('sk-chat').innerHTML = '';
    if (R) { R.tweens.length = 0; R.spinning = false; R.hitIdx = null; R.zoom = 0; drawFace(null); setStage('main'); }
  }
  // сцена й шрифти для написів на колесі та білетах — заздалегідь (поки крутиться рулетка вибору гравця)
  async function prepScene() {
    try {
      if (document.fonts && document.fonts.load) await Promise.race([Promise.all([document.fonts.load('800 40px "Unbounded"', 'x2 БАШНЯ'), document.fonts.load('700 30px "Unbounded"', 'шанс')]), wait(1500)]);
      ensureScene();
      await loadPost(); setupComposer();
      return true;
    } catch (e) { console.warn('[stake] сцена не собралась', e); return false; }
  }
  let lastAdded = null;   // кого вже записали в переможці (повторні спіни того самого гравця не дублюють запис)
  async function startStake(samePlayer) {
    ensureDom();
    const choice = typeof samePlayer === 'string' && samePlayer ? { player: samePlayer } : await askPlayer(); if (!choice) return;
    if (!(typeof samePlayer === 'string' && samePlayer)) lastAdded = null;
    const my = ++token, ov = $('stake-overlay');
    ov.classList.remove('visible');
    if (typeof phase !== 'undefined') phase = 'racing';
    const sceneP = prepScene();
    let player = choice.player;
    if (choice.roll) {
      player = await pickPlayer(poolNow());
      if (my !== token || !player) { if (typeof phase !== 'undefined') phase = 'idle'; return; }
      const hint = document.getElementById('roulette-overlay-hint'); if (hint) hint.innerHTML = '🎉 Играет: <b>' + esc(player) + '</b>';
      await wait(1300); if (my !== token) return;
      if (typeof hideRouletteOverlay === 'function') hideRouletteOverlay();
    }
    const ok = await sceneP; if (my !== token) return;
    if (!ok || !R) { alert('Не удалось собрать сцену «Крейзи» — обнови страницу'); if (typeof phase !== 'undefined') phase = 'idle'; return; }
    resetBoard();
    let bank = BANK_DEF; try { bank = +localStorage.getItem(BANK_KEY) || BANK_DEF; } catch (e) {}      // банк — той, що був минулого разу; міняється в самій грі
    S = { state: 'bet', player, bank, bets: { x2: 0, tower: 0, dice: 0, cards: 0 }, chip: bank >= 2000 ? 500 : 100, hit: null, win: 0 };
    const bin = $('sk-bank-in'); bin.value = bank; bin.onchange = () => setBank(bin.value); bin.onkeydown = e => { if (e.key === 'Enter') bin.blur(); };
    setPlayer(player);
    $('sk-tools').onclick = onToolsClick;
    ov.classList.add('visible'); resize(); renderBets();
    if (!R.raf) R.raf = requestAnimationFrame(frame);
    sfx('dnd-good', 0.6);
  }
  function closeStakeOverlay() {
    token++; S = null;
    const m = $('stake-start'); if (m) m.classList.remove('show');
    const ov = $('stake-overlay'); if (ov) { ov.classList.remove('visible'); }
    if ($('sk-result')) $('sk-result').classList.remove('show');
    if (R) { R.tweens.length = 0; R.spinning = false; if (R.raf) { cancelAnimationFrame(R.raf); R.raf = 0; } }
    if (typeof phase !== 'undefined' && typeof gameMode !== 'undefined' && gameMode === 'stake') phase = 'idle';
  }
  // повідомлення гравця з чату — бульбашками біля плашки «Играет»
  function stakeChat(user, content) {
    if (!user) return;
    const k = CHATTERS.indexOf(user); if (k >= 0) CHATTERS.splice(k, 1); CHATTERS.push(user); if (CHATTERS.length > 300) CHATTERS.shift();
    if (!S || !S.player || norm(user) !== norm(S.player)) return;
    const ov = $('stake-overlay'), box = $('sk-chat'); if (!ov || !box || !ov.classList.contains('visible')) return;
    const el = document.createElement('div'); el.className = 'sk-msg';
    el.innerHTML = typeof parseChatContent === 'function' ? parseChatContent(String(content)) : esc(content);
    box.appendChild(el);
    while (box.children.length > 3) box.removeChild(box.firstElementChild);
    const fade = () => { if (el.matches(':hover')) return setTimeout(fade, 1000); el.classList.add('out'); setTimeout(() => el.remove(), 600); };
    setTimeout(fade, 15000);
  }

  window.startStake = startStake;
  window.closeStakeOverlay = closeStakeOverlay;
  window.stakeChat = stakeChat;
  window.__stake = { get S() { return S; }, get R() { return R; }, WHEEL, bet, spin, setBank, TOWER, HL };
})();
