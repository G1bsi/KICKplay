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
  // На сайті плитка є лише в каналів зі списку STAKE_CHANNELS (сервер присилає stakeAllowed → kpStakeAllow); на локалці — завжди.
  const SK_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const skAddTile = () => { if (typeof GAME_MODES === 'undefined' || GAME_MODES.find(m => m.id === 'stake')) return false; GAME_MODES.push({ id: 'stake', icon: '🎡', label: 'Крейзи' }); return true; };
  if (SK_LOCAL) skAddTile();
  window.kpStakeAllow = () => { if (skAddTile() && window.kpBuildModeTiles) window.kpBuildModeTiles(); };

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
    { k: 'dice',  name: 'Кубики',     sub: 'бонус',       top: 'x0 … x15',  col: '#ff8414', col2: '#ff8414', share: '20%' },
    { k: 'cards', name: 'Выше-ниже',  sub: 'бонус',       top: 'x0 … x10',    col: '#1f9dff', col2: '#1f9dff', share: '20%' },
  ];
  const F = Object.fromEntries(FIELDS.map(f => [f.k, f]));
  const SEG = 30;
  // 12 секторів x2 (у кожній п'ятірці — два) і по 6 на бонус: бонуси чергуються, однакові поруч не стоять
  const WHEEL = (() => { const b = ['tower', 'dice', 'cards'], out = []; let j = 0; for (let i = 0; i < SEG; i++) out.push(i % 5 === 0 || i % 5 === 2 ? 'x2' : b[j++ % 3]); return out; })();
  // ── шанси полів: стандартні (x2 40%, бонуси по 20%) ──
  const ODDS_KEY = 'stake_odds', ODDS_DEF = { x2: 40, tower: 20, dice: 20, cards: 20 };
  // 2026-12-15 власник прибрав кнопку шансів — завжди стандартні шанси, старі налаштування з браузера не діють
  let ODDS = { ...ODDS_DEF }; try { localStorage.removeItem(ODDS_KEY); } catch (e) {}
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
  const PENGUIN_URL = '/assets/models/stake/penguin2.glb?v=20261225a';
  const FONT = '"Unbounded", "Manrope", sans-serif';

  let S = null, R = null, token = 0, wheelRot = 0;   // wheelRot — кут колеса в градусах (за годинниковою, якщо дивитись із камери)
  const CHATTERS = [];

  // ── розмітка ──
  function ensureDom() {
    if ($('stake-overlay')) return;
    const o = document.createElement('div'); o.id = 'stake-overlay'; o.className = 'sk-overlay';
    o.innerHTML =
      '<canvas class="sk-canvas" id="sk-canvas"></canvas>' +
      '<button class="sk-close" type="button" onclick="closeStakeOverlay()" aria-label="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
      '<div class="sk-odds" id="sk-odds"></div>' +
      '<div class="sk-top">' +
        '<div class="sk-who"><div class="sk-av" id="sk-av"></div><div><div class="sk-who-k">Играет</div><div class="sk-who-n" id="sk-who-n"></div><div class="kp-winfo" id="sk-winfo"></div></div></div>' +
        '<div class="sk-chat" id="sk-chat"></div>' +
      '</div>' +
      '<div class="sk-bank"><label>Банк<input id="sk-bank-in" type="number" min="100" step="100" inputmode="numeric"></label><i></i><span>Осталось разложить</span><b id="sk-left">0</b></div>' +
      '<div class="sk-bar"><div class="sk-tools" id="sk-tools"></div><div class="sk-ctrl" id="sk-ctrl"></div></div>' +
      '<div class="sk-info" id="sk-info"><span id="sk-info-t"></span><b id="sk-info-v"></b></div>' +
      '<div class="sk-rules" id="sk-rules"></div>' +
      '<div class="sk-fade" id="sk-fade"></div>' +
      '<div class="sk-result" id="sk-result"><div class="sk-result-card"><div class="sk-result-k" id="sk-result-k"></div><div class="sk-result-v" id="sk-result-v"></div><div class="sk-result-s" id="sk-result-s"></div><div class="sk-result-b" id="sk-result-b"></div></div></div>';
    document.body.appendChild(o);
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
  const say = () => {};   // текстові підказки внизу прибрано на прохання стрімера — результат видно вгорі (sk-info) і на підсумковій картці
  const setCtrl = h => { const e = $('sk-ctrl'); if (e) e.innerHTML = h || ''; };

  // ══ 3D-сцена ══
  const WR = 3, WY = 4.75;                          // радіус колеса і висота його осі
  const DESK = { y: 2.0, z: 6.1, tilt: Math.PI / 2 - 0.12 };   // білети висять у повітрі лицем до камери (стола немає)
  const TK = { w: 2.15, h: 1.3, gap: 0.2 };         // розмір білета

  // пластина із заокругленими кутами (карти, білети); групи матеріалів: 0 — торець, 4 — лице (+z), 5 — зворот (−z)
  function roundSlab(w, h, r, d) {
    const sh = new THREE.Shape(); sh.moveTo(-w / 2 + r, -h / 2); sh.lineTo(w / 2 - r, -h / 2); sh.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); sh.lineTo(w / 2, h / 2 - r); sh.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    sh.lineTo(-w / 2 + r, h / 2); sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); sh.lineTo(-w / 2, -h / 2 + r); sh.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
    const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false, curveSegments: 8 }); g.translate(0, 0, -d / 2);
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, n = pos.count;
    for (let k = 0; k < n; k++) { const nz = nor.getZ(k); if (Math.abs(nz) > 0.5) uv.setXY(k, (nz > 0 ? pos.getX(k) + w / 2 : w / 2 - pos.getX(k)) / w, (pos.getY(k) + h / 2) / h); }
    g.clearGroups(); let cur = -1, st = 0;
    for (let k = 0; k < n; k += 3) { const nz = nor.getZ(k), mi = nz > 0.5 ? 4 : nz < -0.5 ? 5 : 0; if (mi !== cur) { if (cur >= 0) g.addGroup(st, k - st, cur); cur = mi; st = k; } }
    g.addGroup(st, n - st, cur); return g;
  }
  function canvasTex(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
    return { c, x: c.getContext('2d'), t };
  }
  // лице колеса: без написів — лише кольори білетів, золоті перегородки й кільця; hit — індекс сектора, що випав (решта тьмяніє)
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16), f = v => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)))); return 'rgb(' + f(n >> 16) + ',' + f(n >> 8 & 255) + ',' + f(n & 255) + ')'; };
  // значок поля на секторі (білий, вістрям до обода): x2 — напис, Башня — вежа, Кубики — кубик, Выше-ниже — дві карти
  function fieldIcon(x, k, s) {
    x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineJoin = 'round';
    if (k === 'x2') {   // напис підганяємо під ширину значка, щоб не вилазив за сектор
      let fs = Math.round(s * 0.8); x.font = '900 ' + fs + 'px ' + FONT; const w = x.measureText('x2').width; if (w > s * 0.8) { fs = Math.floor(fs * s * 0.8 / w); x.font = '900 ' + fs + 'px ' + FONT; }
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('x2', 0, s * 0.04); return;
    }
    if (k === 'tower') {
      x.fillRect(-s * 0.26, -s * 0.12, s * 0.52, s * 0.6);
      x.beginPath(); x.moveTo(-s * 0.36, -s * 0.1); x.lineTo(0, -s * 0.5); x.lineTo(s * 0.36, -s * 0.1); x.closePath(); x.fill();
      x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(-s * 0.08, s * 0.2, s * 0.16, s * 0.28); x.fillRect(-s * 0.16, -s * 0.02, s * 0.1, s * 0.12); x.fillRect(s * 0.06, -s * 0.02, s * 0.1, s * 0.12); return;
    }
    if (k === 'dice') {
      rrect(x, -s * 0.4, -s * 0.4, s * 0.8, s * 0.8, s * 0.16); x.fill(); x.fillStyle = 'rgba(0,0,0,.55)';
      for (const [a, b] of [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]]) { x.beginPath(); x.arc(a * s * 0.2, b * s * 0.2, s * 0.075, 0, 7); x.fill(); } return;
    }
    x.save(); x.rotate(-0.22); rrect(x, -s * 0.38, -s * 0.36, s * 0.46, s * 0.66, s * 0.07); x.globalAlpha = 0.6; x.fill(); x.restore();
    x.save(); x.rotate(0.18); rrect(x, -s * 0.12, -s * 0.38, s * 0.46, s * 0.66, s * 0.07); x.fill(); x.restore();
  }
  // лице колеса: сектори з глибоким градієнтом (світліше біля обода), значок поля біля обода, золоті перегородки й кільця; hit — сектор, що випав (решта тьмяніє)
  //    Обидві картинки (звичайна і вся притемнена) малюються один раз; коли колесо стало — лише підміна й накладка-сектор:
  //    раніше полотно 2048×2048 перемальовувалось і заливалось саме в мить зупинки, і картинка завмирала на 0,2 с
  function drawFace(hit) {
    const m = R.faceMesh; if (!R.face.ok) { R.face.ok = true; paintFace(R.face, false); paintFace(R.faceDim, true); }
    m.material.map = hit == null ? R.face.t : R.faceDim.t;
    if (R.sector) { R.wheel.remove(R.sector); R.sector.geometry.dispose(); R.sector = null; }
    if (hit == null) return;
    const da = Math.PI * 2 / SEG, sm = R.secMat || (R.secMat = m.material.clone()); sm.map = R.face.t;
    const sec = R.sector = new THREE.Mesh(new THREE.CircleGeometry(WR, 8, Math.PI / 2 - (hit + 1) * da, da), sm);
    sec.position.z = m.position.z + 0.002; sec.receiveShadow = true; R.wheel.add(sec);
  }
  function paintFace(face, dim) {
    const { c, x, t } = face, N = c.width, C = N / 2, da = Math.PI * 2 / SEG, r1 = C * 0.965, r0 = C * 0.27;
    x.clearRect(0, 0, N, N);
    x.fillStyle = '#1a0a10'; x.beginPath(); x.arc(C, C, C, 0, 7); x.fill();
    for (let i = 0; i < SEG; i++) {
      const f = F[WHEEL[i]], col = f.k === 'x2' && (i % 5 === 2) ? f.col2 : f.col, a0 = i * da - Math.PI / 2, a1 = (i + 1) * da - Math.PI / 2;
      x.globalAlpha = dim ? 0.22 : 1;
      const g = x.createRadialGradient(C, C, r0, C, C, r1);
      g.addColorStop(0, shade(col, -0.55)); g.addColorStop(0.55, shade(col, -0.12)); g.addColorStop(0.9, col); g.addColorStop(1, shade(col, 0.25));
      x.fillStyle = g; x.beginPath(); x.arc(C, C, r1, a0, a1); x.arc(C, C, r0, a1, a0, true); x.closePath(); x.fill();
      // м'який відблиск по лівому краю сектора — сектори виглядають опуклими
      x.fillStyle = 'rgba(255,255,255,.10)'; x.beginPath(); x.arc(C, C, r1, a0, a0 + da * 0.35); x.arc(C, C, r0, a0 + da * 0.35, a0, true); x.closePath(); x.fill();
      const am = (a0 + a1) / 2, ri = r1 * 0.8, sz = Math.min(2 * Math.PI * ri / SEG * 0.62, N * 0.07);
      x.save(); x.translate(C + Math.cos(am) * ri, C + Math.sin(am) * ri); x.rotate(am + Math.PI / 2);
      x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = sz * 0.12; x.shadowOffsetY = sz * 0.04; fieldIcon(x, f.k, sz); x.restore();
      x.globalAlpha = 1;
    }
    x.strokeStyle = '#e8b54a'; x.lineCap = 'butt';
    for (let i = 0; i < SEG; i++) { const a = i * da - Math.PI / 2; x.lineWidth = N * 0.006; x.beginPath(); x.moveTo(C + Math.cos(a) * r0, C + Math.sin(a) * r0); x.lineTo(C + Math.cos(a) * r1, C + Math.sin(a) * r1); x.stroke(); }
    x.lineWidth = N * 0.008; x.beginPath(); x.arc(C, C, r1, 0, 7); x.stroke();
    x.lineWidth = N * 0.005; x.beginPath(); x.arc(C, C, r1 * 0.66, 0, 7); x.stroke();
    x.lineWidth = N * 0.008; x.beginPath(); x.arc(C, C, r0, 0, 7); x.stroke();
    t.needsUpdate = true;
  }
  // білет — опукла плашка кольору поля: великий значок як на колесі, під ним назва; угорі зліва — шанс у %, поруч сума ставки золотим бейджем (лише коли ставка є)
  function drawTicket(tk) {
    const { c, x, t } = tk.tex, W = c.width, H = c.height, f = tk.f, bet = S ? S.bets[f.k] : 0;
    const miss = !!(S && S.hit && S.hit !== f.k), col = miss ? '#3a3a48' : f.col, key = [bet, miss, f.share].join();
    if (tk.key === key) return; tk.key = key;   // не змінився — не перемальовуємо й не заливаємо у відеокарту
    x.save();
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, shade(col, 0.22)); g.addColorStop(0.5, col); g.addColorStop(1, shade(col, -0.3));
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 6; rrect(x, 18, 18, W - 36, H - 36, 40); x.stroke();
    x.globalAlpha = miss ? 0.45 : 1;
    const big = f.k === 'x2';   // x2 — просто великий «x2» на всю плашку, без підпису
    x.save(); x.translate(W / 2, H * (big ? 0.56 : 0.37)); x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 14; x.shadowOffsetY = 6; fieldIcon(x, f.k, H * (big ? 0.86 : 0.46)); x.restore();
    const cap = big ? '' : f.name.toUpperCase();
    if (cap) {
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff';
    let fs = 96; x.font = '900 ' + fs + 'px ' + FONT; const w = x.measureText(cap).width; if (w > W * 0.86) { fs = Math.floor(fs * W * 0.86 / w); x.font = '900 ' + fs + 'px ' + FONT; }
    x.lineJoin = 'round'; x.lineWidth = fs * 0.16; x.strokeStyle = 'rgba(0,0,0,.35)'; x.strokeText(cap, W / 2, H * 0.8); x.fillText(cap, W / 2, H * 0.8);
    }
    x.globalAlpha = 1; x.textAlign = 'center'; x.textBaseline = 'middle';
    // шанс — у лівому верхньому куті
    x.font = '900 72px ' + FONT; const pw = x.measureText(f.share).width + 56;
    x.fillStyle = 'rgba(8,8,16,.5)'; rrect(x, 40, 40, pw, 100, 50); x.fill(); x.fillStyle = '#fff'; x.fillText(f.share, 40 + pw / 2, 93);
    if (bet) {   // ставка — золотий бейдж поруч із шансом (правий верхній кут зайнятий фішками)
      const bt = fmt(bet); x.font = '900 72px ' + FONT; const bw = x.measureText(bt).width + 56, bx = 40 + pw + 16;
      x.fillStyle = '#ffd25a'; rrect(x, bx, 40, bw, 100, 50); x.fill(); x.fillStyle = '#2a1a00'; x.fillText(bt, bx + bw / 2, 93);
    }
    x.restore();
    t.needsUpdate = true;
    if (tk.side) tk.side.color.set(shade(col, -0.45));
  }
  // стопка фішок біля білета: одна фішка — 1/20 банку (щонайменше одна, якщо ставка є)
  function setChips(tk) {
    const bet = S ? S.bets[tk.f.k] : 0, n = !bet ? 0 : clamp(Math.round(bet / (S.bank / 20)), 1, 20);
    tk.chips.forEach((m, i) => { m.visible = i < n; });
  }
  // відеоконтекст і відбиття (студія env_studio.jpg) готуються до збирання сцени, не спиняючи сторінку. Файл не приїхав — ensureScene зробить просту «кімнату» зі світними панелями
  let glP = null, envMap0 = null;
  const makeGL = () => glP || (glP = new THREE.WebGLRenderer({ canvas: $('sk-canvas'), antialias: true, alpha: false, powerPreference: 'high-performance' }));
  async function studioEnv() {
    const t = await Promise.race([new Promise(ok => new THREE.TextureLoader().load('/assets/img/stake/env_studio.jpg', ok, undefined, () => ok(null))), wait(4000)]); if (!t) return;
    t.mapping = THREE.EquirectangularReflectionMapping; t.encoding = THREE.sRGBEncoding;
    ensureDom(); const make = pm => pm.fromEquirectangular(t), r = makeGL();
    if (window.KPWarm) { await KPWarm.later(); envMap0 = await KPWarm.env(r, make); } else { const pm = new THREE.PMREMGenerator(r); envMap0 = make(pm).texture; pm.dispose(); }
    t.dispose();
  }
  function ensureScene() {
    if (R) return R;
    if (typeof THREE === 'undefined') throw new Error('three.js не загрузился');
    ensureDom();
    const canvas = $('sk-canvas');
    const renderer = makeGL();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = +THREE.REVISION > 170 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;   // нова версія м'яких тіней не має й сама міняє тип посеред першого кадру — через це всі шейдери складались двічі
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#1c0409');
    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 80);
    R = { renderer, scene, camera, canvas, raf: 0, t: 0, tweens: [], tickets: [], bulbs: [], ray: new THREE.Raycaster(), hover: null, pg: null, flap: 0, spinning: false, hitIdx: null, stage: 'main', cam: null, pgAt: null, pick: null };

    // відбиття для золота й лаку — справжня студія; запасна — маленька «кімната» зі світними панелями
    if (envMap0) R.env = envMap0;
    else { const es = new THREE.Scene(); es.background = new THREE.Color('#2a120c');
      const pan = (c, x, y, z, w, h, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); es.add(m); };
      pan('#fff2d6', 0, 6, 0, 9, 0.2, 9); pan('#ffb060', -7, 1, 0, 0.2, 5, 9); pan('#ff6a7a', 7, 1, 0, 0.2, 5, 9); pan('#ffe2a0', 0, 1, 7, 9, 5, 0.2); pan('#5a2a18', 0, -5, 0, 12, 0.2, 12);
      const pm = new THREE.PMREMGenerator(renderer); R.env = pm.fromScene(es, 0.04).texture; pm.dispose(); }   // лише для металу й лаку — не для всієї сцени, інакше все вицвітає
    // PBR-текстури з Poly Haven (CC0): паркет, оксамит, шкіра; відбиття для металу — студійна HDRI (public/img/stake)
    const LM = R.lm = new THREE.LoadingManager(), TL = new THREE.TextureLoader(LM), texC = {}; R.loaded = new Promise(ok => { LM.onLoad = ok; });
    const ptex = (f, rep, srgb) => { const k = f + rep; if (texC[k]) return texC[k]; const t = TL.load('/assets/img/stake/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; if (srgb) t.encoding = THREE.sRGBEncoding; return (texC[k] = t); };
    R.ptex = ptex;
    R.wood = rep => ({ map: ptex('wood_col.jpg', rep, true), normalMap: ptex('wood_nor.jpg', rep), roughnessMap: ptex('wood_rough.jpg', rep) });   // лакований дерев'яний набір (Башня)
    const gold = new THREE.MeshStandardMaterial({ color: '#e8b040', roughnessMap: ptex('metal_rough.jpg', 1), roughness: 0.5, metalness: 1, envMap: R.env, envMapIntensity: 1.1 });
    const red = new THREE.MeshStandardMaterial({ color: '#e06070', map: ptex('leather_col.jpg', 2, true), normalMap: ptex('leather_nor.jpg', 2), roughnessMap: ptex('leather_rough.jpg', 2), roughness: 0.75, metalness: 0.05, envMap: R.env, envMapIntensity: 0.5 });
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
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: '#6a4636', map: ptex('floor_col.jpg', 16, true), normalMap: ptex('floor_nor.jpg', 16), roughnessMap: ptex('floor_rough.jpg', 16), roughness: 0.9, metalness: 0.1, envMap: R.env, envMapIntensity: 0.25 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    // поле сцени — власний килим: бордо з золотими «віялами» ар-деко по колах і зіркою-розою в центрі
    const rug = canvasTex(2048, 2048); { const x = rug.x, N = 2048, C = N / 2;
      x.fillStyle = '#5e1424'; x.fillRect(0, 0, N, N);
      const ring = (r, wdt, col) => { x.strokeStyle = col; x.lineWidth = wdt; x.beginPath(); x.arc(C, C, r, 0, 7); x.stroke(); };
      for (const [r0, r1, n] of [[330, 560, 24], [620, 860, 36]]) {      // пояси з віялами
        for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, cx = C + Math.cos(a) * r0, cy = C + Math.sin(a) * r0;
          x.save(); x.translate(cx, cy); x.rotate(a + Math.PI / 2);
          x.fillStyle = k % 2 ? '#74192c' : '#6a1628'; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, r1 - r0, -Math.PI / 2 - Math.PI / n * 1.6, -Math.PI / 2 + Math.PI / n * 1.6); x.closePath(); x.fill();
          x.strokeStyle = 'rgba(232,184,90,.55)'; x.lineWidth = 4;
          for (let q = 1; q <= 3; q++) { x.beginPath(); x.arc(0, 0, (r1 - r0) * q / 3.2, -Math.PI / 2 - Math.PI / n * 1.4, -Math.PI / 2 + Math.PI / n * 1.4); x.stroke(); }
          x.restore(); }
        ring(r0, 10, '#d9a64a'); ring(r1, 6, 'rgba(217,166,74,.7)');
      }
      ring(960, 18, '#d9a64a'); ring(990, 6, 'rgba(217,166,74,.7)');
      x.fillStyle = '#d9a64a'; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, rr = k % 2 ? 150 : 270;   // роза
        x.beginPath(); x.moveTo(C, C); x.lineTo(C + Math.cos(a - 0.12) * 60, C + Math.sin(a - 0.12) * 60); x.lineTo(C + Math.cos(a) * rr, C + Math.sin(a) * rr); x.lineTo(C + Math.cos(a + 0.12) * 60, C + Math.sin(a + 0.12) * 60); x.closePath(); x.fill(); }
      ring(300, 8, '#d9a64a'); }
    rug.t.anisotropy = 16;
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.5, 0.22, 96), [
      new THREE.MeshStandardMaterial({ color: '#4a1020', roughness: 0.6 }),
      new THREE.MeshStandardMaterial({ map: rug.t, normalMap: ptex('velvet_nor.jpg', 10), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.92, metalness: 0 }),
      new THREE.MeshStandardMaterial({ color: '#4a1020' })]);
    stage.position.set(0, 0.11, 0.6); stage.receiveShadow = true; scene.add(stage);
    const srim = new THREE.Mesh(new THREE.TorusGeometry(7.35, 0.1, 10, 96), gold); srim.rotation.x = Math.PI / 2; srim.position.set(0, 0.2, 0.6); scene.add(srim);
    // задник: темна шоу-сцена — оксамитова завіса зі складками, за колесом золотий ореол із лампочками.
    //    Кожна гра має свою тему: колір завіси; ореол — лише на колесі (див. THEMES / applyTheme)
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 30, 48, 1, true), new THREE.MeshStandardMaterial({ color: '#0b090e', roughness: 0.9, side: THREE.BackSide }));
    wall.position.set(0, 12, 2); scene.add(wall);
    const curG = new THREE.PlaneGeometry(40, 20, 400, 1), cp = curG.attributes.position;
    for (let k = 0; k < cp.count; k++) { const x = cp.getX(k); cp.setZ(k, 0.38 * Math.sin(x * 2.1) + 0.16 * Math.sin(x * 5.3 + 1.3) + 0.08 * Math.sin(x * 11.7)); }   // складки
    curG.computeVertexNormals();
    const curtainM = new THREE.MeshStandardMaterial({ color: '#5a0f1c', map: ptex('velvet_col.jpg', 6, true), normalMap: ptex('velvet_nor.jpg', 6), roughness: 0.85, metalness: 0 });
    const curtain = new THREE.Mesh(curG, curtainM); curtain.position.set(0, 10, -4.4); curtain.receiveShadow = true; scene.add(curtain);
    const halo = new THREE.Group(); scene.add(halo);
    const lamps = [], HALO = { r: 6.3, y: WY, z: -1.2 };
    const haloDisc = new THREE.Mesh(new THREE.RingGeometry(HALO.r - 0.9, HALO.r, 96), new THREE.MeshStandardMaterial({ color: '#120d16', roughness: 0.35, metalness: 0.4, envMap: R.env, envMapIntensity: 0.5 }));
    haloDisc.position.set(0, HALO.y, HALO.z); halo.add(haloDisc);
    for (const [r, t] of [[HALO.r, 0.16], [HALO.r - 0.9, 0.09]]) { const tr = new THREE.Mesh(new THREE.TorusGeometry(r, t, 12, 120), gold); tr.position.set(0, HALO.y, HALO.z + 0.05); tr.castShadow = true; halo.add(tr); }
    { const n = 56; for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, rr = HALO.r - 0.45; lamps.push([Math.cos(a) * rr, HALO.y + Math.sin(a) * rr, HALO.z + 0.08]); } }
    R.theme = { curtainM, halo };
    const lampM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 1.8, 0.95) }), lamps.length), mt = new THREE.Matrix4();   // колір яскравіший за 1.0 — світиться в bloom
    lamps.forEach((l, i) => { mt.makeTranslation(l[0], l[1], l[2]); lampM.setMatrixAt(i, mt); }); halo.add(lampM);

    // стійка колеса
    const add = (geo, mat, x, y, z, sh) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (sh) m.castShadow = true; main.add(m); return m; };
    add(new THREE.BoxGeometry(0.9, WY + 0.4, 0.5), red, 0, (WY + 0.4) / 2, -0.55, true);
    add(new THREE.BoxGeometry(4.2, 0.3, 1.9), gold, 0, 0.36, -0.4, true).receiveShadow = true;
    add(new THREE.BoxGeometry(0.5, WR + 1.2, 0.3), red, 0, WY + (WR + 1.2) / 2, -0.5, false);
    add(new THREE.BoxGeometry(0.6, 0.6, 1.0), red, 0, WY + WR + 0.75, -0.1, true);   // корпус язичка: шкіра (золото під прожектором засвічувалось у білу пляму)

    // тумба пінгвіна
    const pod = add(new THREE.CylinderGeometry(1.25, 1.35, PG.y - 0.2, 40), dark, 4.6, 0.2 + (PG.y - 0.2) / 2, PG.z, true); pod.receiveShadow = true;
    add(new THREE.CylinderGeometry(1.3, 1.3, 0.08, 40), chrome, 4.6, PG.y - 0.055, PG.z, false).receiveShadow = true;   // на 15 мм нижче верху тумби: врівень дві площини миготіли чорними смугами

    // колесо (обертається навколо осі Z; rotation.z = −кут → за годинниковою з боку камери)
    const wheel = new THREE.Group(); wheel.position.set(0, WY, 0); main.add(wheel); R.wheel = wheel;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(WR + 0.16, WR + 0.16, 0.34, 96), dark); drum.rotation.x = Math.PI / 2; drum.castShadow = true; wheel.add(drum);
    R.face = canvasTex(2048, 2048); R.faceDim = canvasTex(2048, 2048);
    const face = new THREE.Mesh(new THREE.CircleGeometry(WR, 96), new THREE.MeshStandardMaterial({ map: R.face.t, normalMap: ptex('metal_nor.jpg', 2), normalScale: new THREE.Vector2(0.15, 0.15), roughnessMap: ptex('metal_rough.jpg', 2), roughness: 0.6, metalness: 0.05, envMap: R.env, envMapIntensity: 0.25 }));   // лакована фарба з дрібними подряпинами
    face.position.z = 0.175; face.receiveShadow = true; wheel.add(face); R.faceMesh = face;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(WR + 0.1, 0.13, 16, 120), chrome); rim.position.z = 0.17; rim.castShadow = true; wheel.add(rim);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.0, 0.3, 48), gold); hub.rotation.x = Math.PI / 2; hub.position.z = 0.3; hub.castShadow = true; wheel.add(hub);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.78, 0.12, 48), new THREE.MeshStandardMaterial({ color: '#16121c', roughness: 0.2, metalness: 0.3, envMap: R.env, envMapIntensity: 0.8 })); cap.rotation.x = Math.PI / 2; cap.position.z = 0.47; wheel.add(cap);   // темна емаль
    const starS = new THREE.Shape(); for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 0.22 : 0.52; starS[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    const star = new THREE.Mesh(new THREE.ExtrudeGeometry(starS, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 2 }), gold); star.position.z = 0.53; star.castShadow = true; wheel.add(star);   // золота зірка в центрі
    const pegG = new THREE.CylinderGeometry(0.06, 0.06, 0.4, 14), bulbG = new THREE.SphereGeometry(0.075, 12, 8);
    for (let i = 0; i < SEG; i++) {
      const a = i * Math.PI * 2 / SEG, am = (i + 0.5) * Math.PI * 2 / SEG;
      const p = new THREE.Mesh(pegG, chrome); p.rotation.x = Math.PI / 2; p.position.set(Math.sin(a) * (WR - 0.06), Math.cos(a) * (WR - 0.06), 0.37); p.castShadow = true; wheel.add(p);
      const b = new THREE.Mesh(bulbG, new THREE.MeshBasicMaterial({ color: '#fff4c8' })); b.position.set(Math.sin(am) * (WR + 0.1), Math.cos(am) * (WR + 0.1), 0.3); wheel.add(b); R.bulbs.push(b);
    }
    // покажчик: металева «крапля» з червоною емаллю, крутиться на болті під корпусом; вістря заходить між кілочки
    const flap = new THREE.Group(); flap.position.set(0, WY + FL.piv, 0.47); main.add(flap); R.flapper = flap;
    const drop = (r, L) => {   // контур краплі: коло радіуса r навколо осі + дотичні до вістря на L нижче
      const sh = new THREE.Shape(), be = Math.acos(r / L);
      sh.moveTo(0, -L); sh.lineTo(r * Math.cos(-Math.PI / 2 + be), r * Math.sin(-Math.PI / 2 + be));
      sh.absarc(0, 0, r, -Math.PI / 2 + be, Math.PI * 1.5 - be, false); sh.lineTo(0, -L); return sh;
    };
    const ptrBody = new THREE.Mesh(new THREE.ExtrudeGeometry(drop(FL.head, FL.L), { depth: 0.07, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.022, bevelSegments: 4, curveSegments: 40 }), chrome);
    ptrBody.position.z = -0.06; ptrBody.castShadow = true; flap.add(ptrBody);
    const enamel = new THREE.MeshStandardMaterial({ color: '#b3111f', roughness: 0.18, metalness: 0.1, envMap: R.env, envMapIntensity: 0.9 });   // глянцева червона емаль
    const inlay = new THREE.Mesh(new THREE.ExtrudeGeometry(drop(FL.head * 0.68, FL.L * 0.72), { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2, curveSegments: 40 }), enamel);
    inlay.position.set(0, -0.015, 0.035); flap.add(inlay);
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.07, 24), chrome); bolt.rotation.x = Math.PI / 2; bolt.position.z = 0.07; flap.add(bolt);

    // білети
    const desk = new THREE.Group(); desk.position.set(0, DESK.y, DESK.z); desk.rotation.x = DESK.tilt; main.add(desk); R.desk = desk;
    const total = FIELDS.length * TK.w + (FIELDS.length - 1) * TK.gap;
    const chipG = new THREE.CylinderGeometry(0.2, 0.2, 0.035, 28);
    FIELDS.forEach((f, i) => {
      const g = new THREE.Group(); g.position.set(-total / 2 + TK.w / 2 + i * (TK.w + TK.gap), 0.012, 0); desk.add(g);
      const tex = canvasTex(1024, Math.round(1024 * TK.h / TK.w));
      const side = new THREE.MeshStandardMaterial({ color: '#333', roughness: 0.5 });
      const m = new THREE.Mesh(roundSlab(TK.w, TK.h, 0.16, 0.09), [side, side, side, side, new THREE.MeshStandardMaterial({ map: tex.t, roughness: 0.38, envMap: R.env, envMapIntensity: 0.45 }), side]);   // лакована плашка
      m.rotation.x = -Math.PI / 2; m.position.y = 0.045; m.receiveShadow = true; m.castShadow = true; g.add(m);
      const chips = [];
      for (let c = 0; c < 20; c++) {                                  // стопка фішок на правому верхньому куті білета, росте в бік камери
        const ch = new THREE.Mesh(chipG, new THREE.MeshStandardMaterial({ color: c % 2 ? '#f4f1e6' : f.col, roughnessMap: ptex('metal_rough.jpg', 1), roughness: 0.6 }));
        ch.position.set(TK.w / 2 - 0.2, 0.115 + c * 0.037, -TK.h / 2 + 0.16); ch.castShadow = true; ch.visible = false; g.add(ch); chips.push(ch);
      }
      R.tickets.push({ f, g, m, tex, chips, side, lift: 0 });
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
    const rt = new THREE.WebGLRenderTarget(sz0.x, sz0.y, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType, samples: 4 });   // samples — рівні краї колеса, карт і пінгвіна, без «сходинок»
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
    const sk = w + 'x' + h + (R.composer ? 'c' : ''); if (R.sizeKey !== sk) { R.sizeKey = sk; R.renderer.setSize(w, h, false); if (R.composer) R.composer.setSize(w, h); }   // наїзд камери кличе resize щокадру — полотно тоді не чіпаємо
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
    new THREE.GLTFLoader(R.lm).load(PENGUIN_URL, g => {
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
    flapStep(dt, now);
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
  // ── язичок як фізичне тіло: пружина тягне його вниз, кілочки колеса штовхають (жорстке обмеження «не проходить крізь кілочок»).
  //    Кілочок упирається, гне язичок, зісковзує з кінчика — і язичок клацає назад із відскоком. Колесо, що зупинилось
  //    на кілочку, лишає язичок відігнутим. ──
  // L — довжина язичка від осі до кінчика, eff — півширина язичка + радіус кілочка, piv — висота осі над центром колеса
  //    вісь — під корпусом угорі; L — від осі до вістря; head — радіус круглої «голови» покажчика; вістря заходить за коло кілочків на 7 см
  const FL = { head: 0.2, eff: 0.08, rp: WR - 0.06, piv: WR + 0.45, K: 520, C: 11, vMax: 12, aMax: 0.75 };
  FL.L = FL.piv - FL.rp - FL.eff + 0.07;
  FL.rel = Math.acos((FL.rp * FL.rp + FL.piv * FL.piv - (FL.L + FL.eff) ** 2) / (2 * FL.rp * FL.piv)) * 180 / Math.PI;   // кут (°), де кілочок відпускає язичок
  let flapPrevRot = null, flapTouch = false, flapTickAt = 0;
  function flapStep(dt, now) {
    if (!R.flapper) return;
    const r0 = flapPrevRot == null ? wheelRot : flapPrevRot, r1 = wheelRot; flapPrevRot = wheelRot;
    const N = 6, h = dt / N, da = 360 / SEG;
    let touch = false;
    for (let s = 1; s <= N; s++) {
      const rot = r0 + (r1 - r0) * s / N, prev = R.flap;
      R.flapV = (R.flapV || 0) + (-FL.K * R.flap - FL.C * (R.flapV || 0)) * h;
      R.flap += R.flapV * h;
      // кілочки біля верху: світовий кут (за годинниковою від верху) = i·da + поворот колеса
      const i0 = Math.round(-rot / da);
      for (let i = i0 - 2; i <= i0 + 2; i++) {
        const th = (i * da + rot) * Math.PI / 180, qx = FL.rp * Math.sin(th), qy = FL.rp * Math.cos(th) - FL.piv;
        const d = Math.hypot(qx, qy), beta = Math.atan2(qx, -qy);
        let del;
        if (d <= FL.L) del = Math.asin(Math.min(1, FL.eff / d));
        else { const c = (d * d + FL.L * FL.L - FL.eff * FL.eff) / (2 * d * FL.L); if (c >= 1) continue; del = Math.acos(Math.max(-1, c)); }
        if (prev >= beta) { const lo = beta + del; if (R.flap < lo) { R.flapV = Math.min(FL.vMax, (lo - prev) / h); R.flap = lo; touch = true; } }   // кілочок ліворуч штовхає вправо
        else { const hi = beta - del; if (R.flap > hi) { R.flapV = Math.max(-FL.vMax, (hi - prev) / h); R.flap = hi; touch = true; } }               // колесо відкочується — кілочок справа
      }
    }
    // клац — коли кілочок зіскочив із кінчика
    if (flapTouch && !touch && R.spinning && now - flapTickAt > 60) { flapTickAt = now; sfx('rl-tick', R.tickVol || 0.05, 0.62 + Math.min(0.2, Math.abs(R.flapV) * 0.01)); }
    flapTouch = touch;
    R.flap = clamp(R.flap, -FL.aMax, FL.aMax);   // не далі ~43° — язичок не перекидається
    R.flapper.rotation.z = R.flap;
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
    return KPDuo.pool().filter(p => !drawn.has(norm(p)));   // усі або лише одна платформа (duo.js)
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
      rb.textContent = pool.length ? 'Рулетка среди участников' + KPDuo.suffix() + ' (' + pool.length + ')' : 'Рулетка — нет участников';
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
    $('sk-who-n').textContent = p; if (window.ResizeObserver && !R.whoRO) (R.whoRO = new ResizeObserver(fitTop)).observe(document.querySelector('#stake-overlay .sk-who'));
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
    // сектор idx має опинитись під язичком (угорі): центр сектора — на куті (idx + 0.5)·da за годинниковою.
    // Фінал з інтригою: «ледь переліз» — кілочок щойно зіскочив із язичка; «не доліз» — колесо впирається кілочком
    // у язичок, гне його й відкочується назад; або звичайна зупинка десь у секторі
    const mode = rnd(100), jitter = mode < 35 ? FL.rel + 0.3 + rnd(900) / 1000 - 0.5 * da    // кілочок щойно зіскочив — ледь переліз
      : mode < 70 ? 0.5 * da - FL.rel * (0.25 + rnd(250) / 1000)                              // кілочок наступного сектора тисне на язичок…
      : (rnd(1000) / 1000 - 0.5) * da * 0.4;
    const back = mode >= 35 && mode < 70 ? FL.rel + 0.6 + rnd(1500) / 1000 : 0;               // …і колесо відкочується назад
    const target = 360 - (idx + 0.5) * da + jitter;
    await penguinPull(my); if (my !== token) return;
    const from = wheelRot, to = Math.ceil(from / 360) * 360 + 360 * 5 + target, T = 8200;
    R.spinning = true; R.hitIdx = null; R.tickVol = 0.03;
    penguinBack(my);
    R.zoom = 0;
    await tween(T, k => {
      wheelRot = from + (to - from) * k;
      // камера плавно наїжджає на верх колеса, коли воно сповільнюється (за часом спіну 42…72 %), і тримає крупний план до зупинки
      const tt = 1 - Math.pow(1 - k, 1 / 3.4), zz = smooth(clamp((tt - 0.42) / 0.3, 0, 1));
      if (zz !== R.zoom) { R.zoom = zz; resize(); }
      R.tickVol = 0.03 + 0.05 * k;   // клацання язичка (flapStep): на розгоні тихо, під кінець — голосніше
    }, t => 1 - Math.pow(1 - t, 3.4));
    if (my !== token) return;
    if (back) {   // язичок «виштовхує» колесо назад — пауза на кілочку й відкат
      await wait(380); if (my !== token) return;
      const b0 = wheelRot; await tween(900, k => { wheelRot = b0 - back * k; }, t => 1 - Math.pow(1 - t, 2.2)); if (my !== token) return;
    }
    { // язичок не може лишитись на кілочку: якщо колесо стало, а кілочок ще підпирає язичок, язичок відштовхує колесо назад,
      // доки кілочок не вийде з-під нього; колесо при цьому лишається в тому самому секторі (вільне вікно — центр сектора ± lim)
      const c = 360 - (idx + 0.5) * da, off = ((wheelRot - c) % 360 + 540) % 360 - 180, lim = Math.max(0.2, 0.5 * da - FL.rel - 0.45);
      if (Math.abs(off) > lim) { await wait(220); if (my !== token) return; const w0 = wheelRot, dd = Math.sign(off) * lim - off; await tween(650, k => { wheelRot = w0 + dd * k; }, t => 1 - Math.pow(1 - t, 2.4)); if (my !== token) return; }
    }
    R.spinning = false; wheelRot = wheelRot % 360; flapPrevRot = wheelRot;
    const k = WHEEL[idx]; S.hit = k; R.hitIdx = idx; drawFace(idx);
    renderBets();
    const stake = S.bets[k];
    penguinReact(my, stake > 0);
    await wait(1300); if (my !== token) return;   // потримати крупний план сектора, що випав
    await tween(750, z => { R.zoom = 1 - z; resize(); }); if (my !== token) return;
    R.zoom = 0; resize();
    if (k === 'x2') {
      if (stake > 0) { sfx('pl-double', 0.7); say('Выпало <b>x2</b> — ставка ' + fmt(stake) + ' удваивается'); await wait(1500); if (my !== token) return; return finish(stake * 2, 'x2 · ставка ' + fmt(stake)); }
      say('Выпало <b>x2</b>, но на него не ставили'); await wait(1700); if (my !== token) return; return finish(0, 'выпало x2 — ставки не было');
    }
    if (stake <= 0) { say('Выпал бонус «' + F[k].name + '», но на него не ставили'); await wait(1900); if (my !== token) return; return finish(0, 'выпал бонус «' + F[k].name + '» — ставки не было'); }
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
  // тема сцени: колір завіси, свій для кожної гри
  const THEMES = {
    main:  { cur: '#3a0a14' },
    tower: { cur: '#1e0e3c' },
    dice:  { cur: '#401205' },
    cards: { cur: '#062a21' },
  };
  function applyTheme(name) {
    const th = THEMES[name] || THEMES.main, T = R.theme; if (!T) return;
    T.curtainM.color.set(th.cur); T.halo.visible = name === 'main';
  }
  // міні-правила бонусу — плашка зліва, поки бонус на екрані (тексти узгоджені з власником 2026-12-15, не міняти без нього)
  const RULES = {
    tower: ['На каждом этаже 3 двери, за одной бомба.', 'Прошёл этаж: множитель растёт: x3 → x4 → x6 → x9 → x14 → x20.', 'Забрать можно после любого этажа.'],
    dice:  ['Один бросок двух кубиков. Множитель равен большему из них.', 'Дубль удваивает: 2–2 = x4, 5–5 = x10, а 6–6 = максималка (x15).', 'Выпала хоть одна единица: ставка сгорает.'],
    cards: ['Угадай, следующая карта выше или ниже. Равная засчитывается.', 'Чем рискованнее выбор, тем больше множитель, и они перемножаются, максимум x10.', 'Забрать можно после любой угаданной карты. Ошибка сжигает ставку.'],
  };
  const FIRST = { tower: 'первый этаж', dice: 'бросок', cards: 'первая карта' };   // підпис плашки, поки бонус тільки відкривається
  function setStage(name) {
    if (!R) return;
    const rl = RULES[name], re = $('sk-rules');
    re.innerHTML = rl ? '<b>' + esc(F[name].name) + '</b>' + rl.map(t => '<p>' + esc(t) + '</p>').join('') : '';
    re.classList.toggle('show', !!rl);
    R.stage = name; R.main.visible = name === 'main'; applyTheme(name);
    R.tower.g.visible = name === 'tower'; R.dice.g.visible = name === 'dice'; R.cards.g.visible = name === 'cards';
    R.table.visible = name === 'cards';
    R.cam = CAMS[name]; R.pgAt = PGAT[name]; R.pick = null; pgReset(); resize();
    if (rl) info(F[name].name, FIRST[name]);
    $('sk-info').classList.toggle('show', name !== 'main'); fitTop();
  }
  async function toStage(name) {
    const f = $('sk-fade'); f.classList.add('on'); await wait(380);
    setStage(name);
    await wait(80); f.classList.remove('on'); await wait(380);
  }
  const info = (t, v) => { $('sk-info-t').textContent = t; $('sk-info-v').textContent = v; fitTop(); };
  // плашка бонусу стоїть по центру, але не залазить під картку гравця: вузьке вікно — зсувається ліворуч, зовсім вузьке (телефон) — стає під картку
  function fitTop() {
    const el = $('sk-info'), who = document.querySelector('#stake-overlay .sk-who'), ov = $('stake-overlay'); if (!el || !who || !ov) return;
    el.style.left = el.style.top = '';
    const w = who.getBoundingClientRect(), top = ov.getBoundingClientRect().top; if (!w.width) return;
    ov.style.setProperty('--sk-who', Math.round(w.bottom - top) + 'px');
    if (!el.classList.contains('show')) return;
    const a = el.getBoundingClientRect(), over = a.right + 12 - w.left; if (over <= 0) return;
    if (a.left - over >= 68) el.style.left = 'calc(50% - ' + Math.round(over) + 'px)'; else el.style.top = Math.round(w.bottom - top + 10) + 'px';
  }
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
    const felt = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 0.3, 64), new THREE.MeshStandardMaterial({ color: '#0f6b46', normalMap: R.ptex('velvet_nor.jpg', 6), roughness: 0.97 })); felt.position.y = 1.05; felt.receiveShadow = true; table.add(felt);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.16, 12, 80), M.gold); trim.rotation.x = Math.PI / 2; trim.position.y = 1.2; trim.castShadow = true; table.add(trim);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.5, 0.9, 32), M.red); leg.position.y = 0.45; leg.castShadow = true; table.add(leg);

    // ── Башня ──
    const tg = new THREE.Group(); scene.add(tg);
    const T = R.tower = { g: tg, floors: [] }, fh = 1.24, w = 5.4, d = 1.5, y0 = 0.6;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.4, d + 0.8), M.gold); base.position.y = 0.4; base.castShadow = true; base.receiveShadow = true; tg.add(base);
    const doorG = new THREE.BoxGeometry(1.05, 0.9, 0.07), knobG = new THREE.SphereGeometry(0.05, 10, 8);
    // за дверима: зелена стрілка «вгору» (пройшов поверх) або бомба з ґнотом
    const gemM = new THREE.MeshStandardMaterial({ color: '#2ee07a', emissive: '#0c7a3c', emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.2 });
    const arrowSh = new THREE.Shape([[0, 0.36], [0.3, 0.04], [0.12, 0.04], [0.12, -0.34], [-0.12, -0.34], [-0.12, 0.04], [-0.3, 0.04]].map(([x, y]) => new THREE.Vector2(x, y)));
    const arrowG = new THREE.ExtrudeGeometry(arrowSh, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 3 }); arrowG.translate(0, 0, -0.03);
    const bombM = new THREE.MeshStandardMaterial({ color: '#1a1a20', roughness: 0.28, metalness: 0.35, envMap: R.env, envMapIntensity: 0.8 });
    const fuseG = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.12, 0.24, 0), new THREE.Vector3(0.2, 0.36, 0), new THREE.Vector3(0.32, 0.38, 0), new THREE.Vector3(0.36, 0.3, 0)]), 12, 0.022, 6);
    const fuseM = new THREE.MeshStandardMaterial({ color: '#c9a46a', roughness: 0.9 }), sparkM = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.3, 0.3) });
    const makeArrow = () => { const g = new THREE.Group(); const a = new THREE.Mesh(arrowG, gemM); a.castShadow = true; g.add(a); return g; };
    const makeBomb = () => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 16), bombM); body.scale.z = 0.5; g.add(body);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.09, 14), M.gold); cap.position.set(0.09, 0.23, 0); cap.rotation.z = -0.35; g.add(cap);
      g.add(new THREE.Mesh(fuseG, fuseM));
      const sp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), sparkM); sp.position.set(0.36, 0.3, 0); g.add(sp);   // іскра — світиться в bloom
      return g;
    };
    const holeM = new THREE.MeshBasicMaterial({ color: '#12050a' });
    for (let i = 0; i < TOWER.length; i++) {
      const y = y0 + i * fh, bm = new THREE.MeshStandardMaterial({ color: '#6a2bb0', normalMap: R.ptex('wood_nor.jpg', 1), roughnessMap: R.ptex('wood_rough.jpg', 1), roughness: 0.8, metalness: 0.05, emissive: '#000' });   // лакована дерев'яна панель
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, fh - 0.1, d), bm); body.position.y = y + (fh - 0.1) / 2; body.castShadow = true; body.receiveShadow = true; tg.add(body);
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.1, d + 0.2), M.gold); ledge.position.y = y + fh - 0.05; ledge.castShadow = true; tg.add(ledge);
      const lab = label(xs(TOWER[i]), 1.3, '#fff'); lab.position.set(-w / 2 - 0.85, y + fh / 2, d / 2); tg.add(lab);
      const doors = [];
      for (let k = 0; k < 3; k++) {
        const cx = (k - 1) * 1.5 + 0.3, cy = y + (fh - 0.1) / 2;
        const hole = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.9), holeM); hole.position.set(cx, cy, d / 2 + 0.005); tg.add(hole);
        const gem = makeArrow(); gem.position.set(cx, cy, d / 2 + 0.14); gem.visible = false; tg.add(gem);
        const bomb = makeBomb(); bomb.position.set(cx - 0.04, cy - 0.06, d / 2 + 0.14); bomb.visible = false; tg.add(bomb);
        const piv = new THREE.Group(); piv.position.set(cx - 0.525, cy, d / 2 + 0.3); tg.add(piv);
        const dm = new THREE.MeshStandardMaterial({ color: '#ffcf5a', ...R.wood(0.6), roughness: 0.8, metalness: 0.1 });   // двері — дерево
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
    const faceM = [0, 1, 2, 3, 4, 5, 6].map(v => v ? new THREE.MeshStandardMaterial({ map: pipTex(v), roughnessMap: R.ptex('metal_rough.jpg', 1), roughness: 0.5 }) : null);
    const dieG = new THREE.BoxGeometry(0.85, 0.85, 0.85);
    // барабан: червоний корпус із золотими обручами, світла мембрана зверху (прогинається під кубиками)
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 2.8, DRUM_Y - 0.2, 64, 1, true), M.red); drum.position.y = 0.2 + (DRUM_Y - 0.2) / 2; drum.castShadow = true; drum.receiveShadow = true; dg.add(drum);
    for (const [y, r] of [[DRUM_Y, 3.1], [0.3, 2.82]]) { const hp = new THREE.Mesh(new THREE.TorusGeometry(r, 0.13, 12, 80), M.gold); hp.rotation.x = Math.PI / 2; hp.position.y = y; hp.castShadow = true; dg.add(hp); }
    for (let i = 0; i < 12; i++) {                                    // шнурівка зиґзаґом по корпусу
      const a0 = i * Math.PI / 6, a1 = (i + 0.5) * Math.PI / 6, up = i % 2 === 0;
      const A = new THREE.Vector3(Math.sin(a0) * (up ? 2.86 : 3.12), up ? 0.36 : DRUM_Y - 0.1, Math.cos(a0) * (up ? 2.86 : 3.12)), B = new THREE.Vector3(Math.sin(a1 + Math.PI / 12) * (up ? 3.12 : 2.86), up ? DRUM_Y - 0.1 : 0.36, Math.cos(a1 + Math.PI / 12) * (up ? 3.12 : 2.86));
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, A.distanceTo(B), 6), M.gold); rope.position.copy(A).add(B).multiplyScalar(0.5); rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); dg.add(rope);
    }
    const mem = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.08, 64), new THREE.MeshStandardMaterial({ color: '#f3e6c8', normalMap: R.ptex('leather_nor.jpg', 3), roughnessMap: R.ptex('leather_rough.jpg', 3), roughness: 0.9 })); mem.position.y = DRUM_Y; mem.receiveShadow = true; dg.add(mem);
    // кубик — власна модель (blender: заокруглений лаковий куб із вдавленими точками); поки вантажиться — простий куб
    R.dice = { g: dg, mem, d: [0, 1].map(() => { const g = new THREE.Group(), m = new THREE.Mesh(dieG, [3, 4, 1, 6, 2, 5].map(v => faceM[v])); m.castShadow = true; g.add(m); dg.add(g); return g; }) };
    new THREE.GLTFLoader(R.lm).load('/assets/models/stake/die.glb?v=20261214a', gl => {
      const src = gl.scene;
      src.traverse(o => { if (o.isMesh) { o.castShadow = true; const mm = o.material; mm.envMap = R.env; mm.envMapIntensity = 0.9; if (/pip/.test(mm.name)) { mm.color.set('#f4f0e6'); mm.roughness = 0.45; } else { mm.roughness = 0.12; mm.metalness = 0; } } });
      for (const g of R.dice.d) { g.clear(); const c = src.clone(true); c.scale.setScalar(0.85); g.add(c); }
    });

    // ── Выше-ниже ──
    const cg = new THREE.Group(); scene.add(cg);
    const rack = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.22, 0.7), M.gold); rack.position.set(-0.9, 1.74, 0); rack.castShadow = true; cg.add(rack);
    // сорочка: власний візерунок — бордо з золотою ґраткою-ромбами, рамка й медальйон з короною посередині
    const bt = canvasTex(512, 736); { const x = bt.x, W = 512, H = 736;
      x.fillStyle = '#f6f1e4'; x.fillRect(0, 0, W, H);
      x.fillStyle = '#7c0f22'; rrect(x, 26, 26, W - 52, H - 52, 30); x.fill();
      x.save(); rrect(x, 46, 46, W - 92, H - 92, 20); x.clip();
      x.strokeStyle = 'rgba(255,207,90,.55)'; x.lineWidth = 3;
      for (let k = -H; k < W + H; k += 34) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + H, H); x.stroke(); x.beginPath(); x.moveTo(k, H); x.lineTo(k + H, 0); x.stroke(); }
      x.restore();
      x.strokeStyle = '#ffcf5a'; x.lineWidth = 6; rrect(x, 46, 46, W - 92, H - 92, 20); x.stroke();
      x.fillStyle = '#7c0f22'; x.beginPath(); x.ellipse(W / 2, H / 2, 120, 150, 0, 0, 7); x.fill();
      x.lineWidth = 8; x.stroke(); x.lineWidth = 3; x.beginPath(); x.ellipse(W / 2, H / 2, 100, 130, 0, 0, 7); x.stroke();
      x.fillStyle = '#ffcf5a'; x.beginPath();   // корона
      x.moveTo(W / 2 - 60, H / 2 + 34); x.lineTo(W / 2 - 66, H / 2 - 30); x.lineTo(W / 2 - 30, H / 2); x.lineTo(W / 2, H / 2 - 50); x.lineTo(W / 2 + 30, H / 2); x.lineTo(W / 2 + 66, H / 2 - 30); x.lineTo(W / 2 + 60, H / 2 + 34); x.closePath(); x.fill();
      x.fillRect(W / 2 - 62, H / 2 + 44, 124, 14);
      for (const dx of [-66, 0, 66]) { x.beginPath(); x.arc(W / 2 + dx, H / 2 + (dx ? -36 : -58), 9, 0, 7); x.fill(); } }
    const cardGeo = roundSlab;
    const lad = HL.map((m, i) => { const l = label(xs(m), 1.15, '#fff', '#3a1420'); l.position.set((i - 2) * 1.3 - 0.5, 5.05, 0); cg.add(l); return l; });
    R.cards = { g: cg, back: new THREE.MeshStandardMaterial({ map: bt.t, roughness: 0.35, envMap: R.env, envMapIntensity: 0.35, normalMap: R.ptex('linen_nor.jpg', 3), normalScale: new THREE.Vector2(0.35, 0.35) }), edge: new THREE.MeshStandardMaterial({ color: '#e8e0cc', roughness: 0.7 }), geo: cardGeo(1.6, 2.3, 0.13, 0.03), list: [], lad };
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
        if (pick === trap) { say('Бомба! Ставка сгорела'); info('Башня', 'x0'); penguinReact(my, false); return res(0); }
        mult = TOWER[fl]; fl++;         info('Башня', xs(mult) + ' = ' + fmt(stake * mult));
        if (fl >= TOWER.length) { towerLight(-1); say('Вершина башни — <b>' + xs(mult) + '</b>!'); sfx('pl-win', 0.7); penguinReact(my, true); return res(mult); }
        await wait(800); if (my !== token) return res(null);
        busy = false; upd();
      };
      upd();
    });
  }
  // ── бонус «Кубики»: один підкид; множник = більший із двох кубиків, дубль подвоює (x4…x10, 6–6 — x15); одиниця на будь-якому кубику — x0 (11 із 36) ──
  const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
  const DIE_N = { 1: [0, 1, 0], 6: [0, -1, 0], 3: [1, 0, 0], 4: [-1, 0, 0], 2: [0, 0, 1], 5: [0, 0, -1] };   // нормаль грані зі значенням
  const dieQuat = v => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28)
    .multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...DIE_N[v]), new THREE.Vector3(0, 1, 0)));
  const DRUM_Y = 1.7, DIE_UP = DRUM_Y + 0.04 + 0.425;                     // висота мембрани барабана й центру кубика, що лежить на ній
  function diceRest(a, b) { R.dice.mem.position.y = DRUM_Y; R.dice.d.forEach((m, i) => { m.children.forEach(c => c.quaternion.identity()); m.position.set(i ? 0.8 : -0.8, DIE_UP, 0.3); m.quaternion.copy(dieQuat(i ? b : a)); }); }
  // ── кидок кубиків — справжня фізика твердих тіл: гравітація, удари кутами об мембрану й борт, тертя, зіткнення кубиків між собою.
  //    Результат не підкручуємо під час руху: кидок прораховуємо наперед (до показу кубиків), дивимось, яка грань тіла опиниться вгорі,
  //    і так розставляємо цифри на кубику (поворот моделі всередині тіла), щоб там стояло потрібне число. Далі — чиста фізика. ──
  const PH = { g: 20, dt: 1 / 200, e: 0.5, mu: 0.45, wallR: 2.72, H: 0.425 };
  PH.I = (2 * PH.H) ** 2 / 6;   // момент інерції куба (маса 1) — однаковий для всіх осей
  const CORN = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CORN.push([x * PH.H, y * PH.H, z * PH.H]);
  const qRot = (q, v) => { const [x, y, z, w] = q, [a, b, c] = v, ix = w * a + y * c - z * b, iy = w * b + z * a - x * c, iz = w * c + x * b - y * a, iw = -x * a - y * b - z * c;
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; };
  const qInv = q => [-q[0], -q[1], -q[2], q[3]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // імпульс у точці контакту (B — друге тіло або null для нерухомої поверхні); повертає величину нормального імпульсу
  function phResolve(A, rA, n, pen, B, rB, sv) {   // sv — швидкість поверхні (мембрана, що трясеться)
    const sh = B ? 0.5 : 1; for (let k = 0; k < 3; k++) { A.p[k] += n[k] * pen * 0.6 * sh; if (B) B.p[k] -= n[k] * pen * 0.6 * sh; }
    const va = A.v.map((v, k) => v + cross(A.w, rA)[k]), vb = B ? B.v.map((v, k) => v + cross(B.w, rB)[k]) : (sv || [0, 0, 0]);
    const vr = [va[0] - vb[0], va[1] - vb[1], va[2] - vb[2]], vn = dot(vr, n); if (vn >= 0) return 0;
    const kk = (r, d) => { const c = cross(r, d); return 1 + dot(c, c) / PH.I; };
    const e = vn > -1.2 ? 0 : PH.e, j = -(1 + e) * vn / (kk(rA, n) + (B ? kk(rB, n) : 0));
    const push = (T, r, d, s) => { const c = cross(r, d); for (let k = 0; k < 3; k++) { T.v[k] += d[k] * s; T.w[k] += c[k] * s / PH.I; } };
    push(A, rA, n, j); if (B) push(B, rB, n, -j);
    const vt = [vr[0] - n[0] * vn, vr[1] - n[1] * vn, vr[2] - n[2] * vn], tl = Math.hypot(...vt);
    if (tl > 1e-5) { const t = vt.map(v => v / tl), jt = Math.min(tl / (kk(rA, t) + (B ? kk(rB, t) : 0)), PH.mu * j); push(A, rA, t, -jt); if (B) push(B, rB, t, jt); }
    return j;
  }
  function phStep(bs, floor, ev, fv) {   // floor — поточна висота мембрани, fv — її вертикальна швидкість
    const dt = PH.dt;
    for (const b of bs) {
      b.v[1] -= PH.g * dt; for (let k = 0; k < 3; k++) b.p[k] += b.v[k] * dt;
      const [wx, wy, wz] = b.w, [x, y, z, w] = b.q, h = 0.5 * dt;
      b.q = [x + h * (wx * w + wy * z - wz * y), y + h * (wy * w + wz * x - wx * z), z + h * (wz * w + wx * y - wy * x), w - h * (wx * x + wy * y + wz * z)];
      const ql = Math.hypot(...b.q); b.q = b.q.map(v => v / ql);
    }
    for (let it = 0; it < 2; it++) {
      for (const b of bs) for (const c of CORN) {
        const r = qRot(b.q, c), px = b.p[0] + r[0], py = b.p[1] + r[1], pz = b.p[2] + r[2];
        if (py < floor) { const j = phResolve(b, r, [0, 1, 0], floor - py, null, null, [0, fv, 0]); if (j > ev.floor) ev.floor = j; b.ground = true; }
        const rad = Math.hypot(px, pz); if (rad > PH.wallR) { const j = phResolve(b, r, [-px / rad, 0, -pz / rad], rad - PH.wallR, null); if (j > ev.hit) ev.hit = j; }
      }
      for (const [A, B] of [[bs[0], bs[1]], [bs[1], bs[0]]]) {   // кути одного кубика, що зайшли в інший
        const qi = qInv(B.q);
        for (const c of CORN) {
          const r = qRot(A.q, c), pw = [A.p[0] + r[0], A.p[1] + r[1], A.p[2] + r[2]], l = qRot(qi, [pw[0] - B.p[0], pw[1] - B.p[1], pw[2] - B.p[2]]);
          if (Math.abs(l[0]) >= PH.H || Math.abs(l[1]) >= PH.H || Math.abs(l[2]) >= PH.H) continue;
          let ax = 0; for (let k = 1; k < 3; k++) if (PH.H - Math.abs(l[k]) < PH.H - Math.abs(l[ax])) ax = k;
          const nl = [0, 0, 0]; nl[ax] = Math.sign(l[ax]) || 1; const n = qRot(B.q, nl);
          const j = phResolve(A, r, n, PH.H - Math.abs(l[ax]), B, [pw[0] - B.p[0], pw[1] - B.p[1], pw[2] - B.p[2]]); if (j > ev.hit) ev.hit = j;
        }
      }
    }
    for (const b of bs) if (b.ground) { const f = 1 - 1.6 * dt; for (let k = 0; k < 3; k++) { b.w[k] *= f; b.v[k] *= 1 - 0.6 * dt; } b.ground = false; }
  }
  // грань, що дивиться вгору (значення 1…6) для орієнтації q
  const upFace = q => { const u = qRot(qInv(q), [0, 1, 0]); let best = 1, bd = -2; for (const v in DIE_N) { const d = dot(u, DIE_N[v]); if (d > bd) { bd = d; best = +v; } } return best; };
  // мембрана-барабан трясеться SHAKE секунд (амплітуда «пливе», щоб стрибки були нерівні), потім завмирає — і кубики заспокоюються
  const SHAKE = 5;
  const memAt = t => { if (t > SHAKE + 0.5) return [0, 0];
    const fade = t < SHAKE ? 1 : 1 - (t - SHAKE) / 0.5, A = (0.075 + 0.035 * Math.sin(t * 1.7) + 0.02 * Math.sin(t * 4.1 + 1)) * fade, w = 2 * Math.PI * 5.2;
    return [A * Math.sin(w * t), A * w * Math.cos(w * t)]; };   // [зсув, швидкість]
  function phRoll(starts) {
    const base = DRUM_Y + 0.04, bs = starts.map(s => ({ p: [...s.p], q: [...s.q], v: [-s.p[0] * 0.25 + (Math.random() - 0.5) * 2.2, 6.4 + Math.random() * 1.4, -s.p[2] * 0.3 + (Math.random() - 0.5) * 1.6],
      w: [0, 0, 0].map(() => (Math.random() - 0.5) * 24), ground: false }));
    const fr = [], evs = []; let still = 0, ev = { floor: 0, hit: 0 };
    const per = Math.round(1 / 60 / PH.dt);
    for (let n = 0; n < 12 / PH.dt; n++) {
      const t = n * PH.dt, [mo, mv] = memAt(t);
      phStep(bs, base + mo, ev, mv);
      if (n % per === 0) { fr.push(bs.map(b => [...b.p, ...b.q])); ev.mem = mo; evs.push(ev); ev = { floor: 0, hit: 0 }; }
      const calm = t > SHAKE + 0.5 && bs.every(b => Math.hypot(...b.v) < 0.2 && Math.hypot(...b.w) < 0.35 && b.p[1] < base + PH.H + 0.03);
      still = calm ? still + PH.dt : 0;
      if (still > 0.4) break;
    }
    if (!bs.every(b => Math.max(...qRot(qInv(b.q), [0, 1, 0]).map(Math.abs)) > 0.97)) return null;   // лишився на ребрі — такий кидок не беремо
    return { fr, evs, bs };
  }
  // пласка поза в кінці (дотягуємо останні міліметри, щоб кубик лежав рівно)
  const flatQ = q => { const u = qRot(qInv(q), [0, 1, 0]); let ax = 0; for (let k = 1; k < 3; k++) if (Math.abs(u[k]) > Math.abs(u[ax])) ax = k;
    const a = [0, 0, 0]; a[ax] = Math.sign(u[ax]); const wa = qRot(q, a), Q = new THREE.Quaternion(...q);
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...wa), new THREE.Vector3(0, 1, 0)).multiply(Q); };
  // підготовка: кубики лежать рівно з випадковим поворотом; прораховуємо кидок і підбираємо розстановку цифр (offs) під результат a, b
  function prepRoll(a, b) {
    const yaw = () => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28).toArray();
    const starts = [{ p: [-0.8, DIE_UP, 0.3], q: yaw() }, { p: [0.8, DIE_UP, 0.3], q: yaw() }];
    let roll = null; for (let k = 0; k < 40 && !roll; k++) roll = phRoll(starts);
    if (!roll) return null;
    const offs = roll.bs.map((bb, i) => {   // вісь тіла, що в кінці дивиться вгору → туди ставимо грань із потрібним числом
      const u = qRot(qInv(bb.q), [0, 1, 0]); let ax = 0; for (let k = 1; k < 3; k++) if (Math.abs(u[k]) > Math.abs(u[ax])) ax = k;
      const n = [0, 0, 0]; n[ax] = Math.sign(u[ax]);
      return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...DIE_N[i ? b : a]), new THREE.Vector3(...n));
    });
    return { roll, starts, offs };
  }
  function placeRoll(pr) {
    R.dice.mem.position.y = DRUM_Y;
    R.dice.d.forEach((m, i) => { m.position.fromArray(pr.starts[i].p); m.quaternion.fromArray(pr.starts[i].q); m.children.forEach(c => c.quaternion.copy(pr.offs[i])); });
  }
  async function bounceDice(pr) {
    const D = R.dice, roll = pr.roll;
    sfx('rl-whoosh', 0.4, 1.3);
    await tween(200, k => { const dip = Math.sin(k * Math.PI * 0.5) * 0.25; D.mem.position.y = DRUM_Y - dip; D.d.forEach(m => { m.position.y = DIE_UP - dip; }); });   // мембрана «заряджається»
    const F = roll.fr, N = F.length, endQ = roll.bs.map(bb => flatQ(bb.q)); let dip = 0, lastSnd = 0;
    await tween(N / 60 * 1000 + 160, (k, ms) => {
      const f = Math.min(N - 1, k * (N + 10) ), i0 = Math.min(N - 1, Math.floor(f)), i1 = Math.min(N - 1, i0 + 1), u = f - i0;
      D.d.forEach((m, d) => {
        const A = F[i0][d], B = F[i1][d];
        m.position.set(A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u);
        m.quaternion.set(A[3], A[4], A[5], A[6]).slerp(new THREE.Quaternion(B[3], B[4], B[5], B[6]), u);
        if (f >= N - 1) { const kk = Math.min(1, (f - (N - 1)) / 10); m.quaternion.slerp(endQ[d], kk); m.position.y += (DIE_UP - m.position.y) * kk; }
      });
      const e = roll.evs[i0] || { floor: 0, hit: 0 };
      if (e.floor > 0.6) dip = Math.max(dip, Math.min(0.14, e.floor * 0.02));
      const now = performance.now(), hj = Math.max(e.floor, e.hit);
      if (hj > 1.2 && now - lastSnd > 70) { lastSnd = now; sfx('pl-peg', Math.min(0.7, 0.15 + hj * 0.05), 0.55 + Math.random() * 0.25); }
      dip *= 0.85; D.mem.position.y = DRUM_Y + (e.mem || 0) - dip;
    }, t => t);
    D.mem.position.y = DRUM_Y;
    D.d.forEach((m, d) => { m.quaternion.copy(endQ[d]); m.position.y = DIE_UP; });
  }
  async function playDice(my, stake) {
    // результат і сам кидок рахуємо до показу — щоб розставити цифри на кубиках
    const a = 1 + rnd(6), b = 1 + rnd(6), pr = prepRoll(a, b);
    if (pr) placeRoll(pr); else diceRest(a, b);
    await toStage('dice'); if (my !== token) return null;
    return new Promise(res => {
      info('Кубики', 'бросок'); say('Множитель — больший кубик, дубль удваивает. Выпала единица — всё сгорает');
      setCtrl('<button class="sk-btn sk-go" type="button" id="sk-roll">Подбросить кубики</button>');
      $('sk-roll').onclick = async () => {
        setCtrl('');
        const hi = Math.max(a, b), mult = a === 1 || b === 1 ? 0 : a === b ? (hi === 6 ? 15 : hi * 2) : hi;   // 6–6 — максимум x15
        if (pr) await bounceDice(pr); if (my !== token) return res(null);
        info('Кубики', mult ? xs(mult) + ' = ' + fmt(stake * mult) : 'x0');
        if (!mult) { say('Выпала единица (' + a + ' и ' + b + ') — ставка сгорела'); }
        else if (a === b) { sfx('pl-double', 0.7); say('Дубль ' + a + '–' + b + ': x' + hi + ' удваивается — <b>' + xs(mult) + '</b>'); }
        else { if (mult >= 5) sfx('pl-win', 0.7); say('Выпало ' + a + ' и ' + b + ' — больший ' + hi + ', итог <b>' + xs(mult) + '</b>'); }
        penguinReact(my, mult >= 4); res(mult);
      };
    });
  }
  // ── бонус «Выше-ниже» (як hi-lo у казино): «выше или равно» / «ниже или равно», множник кроку = 0.97 / шанс
  //    (ниже короля — 12 із 13, 92 % → x1,05; выше двійки так само; рідкісний вибір — великий множник). Множники кроків
  //    перемножуються, максимум x10 — тоді бонус закінчується сам. Вибір зі 100 % (ниже туза) недоступний.
  //    Помилка згоряє все (x0); після кожної вгаданої можна забрати. HL — позначки на драбині (світяться, коли загальний множник їх досяг). ──
  const HL = [1.5, 2, 3, 5, 10], HL_MAX = 10, HL_RTP = 0.97, RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'], SUITS = ['♠', '♥', '♦', '♣'];
  const CARD = { cur: [-1.0, 3.0], next: [0.9, 3.0], y0: 1.85 };
  // розкладка значків на числових картах (частки ширини/висоти поля всередині рамки)
  const PIPL = { 2: [[.5, 0], [.5, 1]], 3: [[.5, 0], [.5, .5], [.5, 1]], 4: [[0, 0], [1, 0], [0, 1], [1, 1]], 5: [[0, 0], [1, 0], [.5, .5], [0, 1], [1, 1]],
    6: [[0, 0], [1, 0], [0, .5], [1, .5], [0, 1], [1, 1]], 7: [[0, 0], [1, 0], [.5, .25], [0, .5], [1, .5], [0, 1], [1, 1]], 8: [[0, 0], [1, 0], [.5, .25], [0, .5], [1, .5], [.5, .75], [0, 1], [1, 1]],
    9: [[0, 0], [1, 0], [0, 1 / 3], [1, 1 / 3], [.5, .5], [0, 2 / 3], [1, 2 / 3], [0, 1], [1, 1]], 10: [[0, 0], [1, 0], [.5, 1 / 6], [0, 1 / 3], [1, 1 / 3], [0, 2 / 3], [1, 2 / 3], [.5, 5 / 6], [0, 1], [1, 1]] };
  // лице карти — текстура з колоди «52-Card Deck» (Yanez-Designs, Sketchfab, CC BY 4.0); файл r_s.jpg, r: 0 — двійка … 12 — туз, s — як у SUITS.
  //    У файлах картинка віддзеркалена — перевертаємо по горизонталі. Поки вантажиться — видно намальоване лице нижче.
  const CARD_TL = new THREE.TextureLoader();
  function cardFace(c) {
    const m = cardFaceDrawn(c), fb = m.map;
    CARD_TL.load('/assets/img/stake/cards/' + c.r + '_' + c.s + '.jpg?v=1', t => {
      t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; t.offset.x = 1;
      if (m.map !== fb) { t.dispose(); return; } m.map = t; m.needsUpdate = true; fb.dispose();
    });
    return m;
  }
  function cardFaceDrawn(c) {
    const W = 512, H = 736, t = canvasTex(W, H), x = t.x, red = c.s === 1 || c.s === 2, ink = red ? '#c4142c' : '#15151d', rk = RANKS[c.r], su = SUITS[c.s];
    x.fillStyle = '#fbf8f0'; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = ink;
    const corner = () => { x.font = '800 ' + (rk === '10' ? 64 : 76) + 'px ' + FONT; x.fillText(rk, 62, 72); x.font = '60px "Segoe UI Symbol", sans-serif'; x.fillText(su, 62, 140); };
    corner(); x.save(); x.translate(W - 124, H - 212); corner(); x.restore();   // індекс у двох кутах; нижній не перевертаємо — інакше 9 читається як 6
    const n = +rk;
    if (n) {
      const L = 150, T = 120, w = W - 300, h = H - 240;
      x.font = '112px "Segoe UI Symbol", sans-serif';
      for (const [u, v] of PIPL[n]) { x.save(); x.translate(L + u * w, T + v * h); if (v > .5) x.rotate(Math.PI); x.fillText(su, 0, 0); x.restore(); }
    } else {
      // J/Q/K/A — рамка з великою літерою й мастю (без чужих портретів)
      x.strokeStyle = ink; x.lineWidth = 5; rrect(x, 120, 110, W - 240, H - 220, 18); x.stroke();
      x.globalAlpha = 0.08; x.fillRect(120, 110, W - 240, H - 220); x.globalAlpha = 1;
      if (rk === 'A') { x.font = '300px "Segoe UI Symbol", sans-serif'; x.fillText(su, W / 2, H / 2 + 10); }
      else { x.font = '800 230px ' + FONT; x.fillText(rk, W / 2, H / 2 - 50); x.font = '120px "Segoe UI Symbol", sans-serif'; x.fillText(su, W / 2, H / 2 + 150); }
    }
    return new THREE.MeshStandardMaterial({ map: t.t, roughness: 0.35, envMap: R.env, envMapIntensity: 0.35 });   // лакований картон — легкий блиск
  }
  // карта стоїть на планці; сорочкою до камери, поки не розкрита (rotation.y = π)
  function newCard(c, x, faceUp) {
    const C = R.cards, m = new THREE.Mesh(C.geo, [C.edge, C.edge, C.edge, C.edge, c ? cardFace(c) : C.edge, C.back]);
    m.castShadow = true; m.position.set(x, 3.0, 0.05); m.rotation.y = faceUp ? 0 : Math.PI; C.g.add(m); C.list.push(m); return m;
  }
  function cardsClear() { const C = R.cards; for (const m of C.list) { C.g.remove(m); if (m.material[4] !== C.edge) { if (m.material[4].map) m.material[4].map.dispose(); m.material[4].dispose(); } } C.list = []; }
  function ladder(tot) { const step = HL.filter(v => tot >= v - 1e-9).length; R.cards.lad.forEach((l, i) => l.userData.set(xs(HL[i]), i === step - 1 ? '#0c0c14' : i < step ? '#fff' : '#a08890', i === step - 1 ? '#ffcf5a' : i < step ? '#0f6b46' : '#3a1420')); }   // tot — загальний множник
  async function playCards(my, stake) {
    cardsClear(); ladder(0);   // жодна позначка ще не досягнута
    // перша карта — із середини колоди (5…10), щоб перше рішення не було очевидним
    let cur = { r: 3 + rnd(6), s: rnd(4) }, step = 0, tot = 1, busy = false;
    let mCur = newCard(cur, CARD.cur[0], true), mNext = newCard(null, CARD.next[0], false); const trail = [];
    await toStage('cards'); if (my !== token) return null;
    return new Promise(res => {
      const cur_x = () => (step ? tot : 0);
      // шанс «выше или равно» / «ниже или равно» для поточної карти (r: 0 — двійка … 12 — туз) і множник кроку
      const odds = g => { const p = g === 'hi' ? (13 - cur.r) / 13 : (cur.r + 1) / 13; return { p, m: p >= 1 ? 1.01 : Math.max(1.01, Math.floor(HL_RTP / p * 100) / 100) }; };   // на тузі «ниже» (на двійці «выше») — 100 %, тож мінімальний x1,01: можна пройти крок і не забирати
      const show = () => { ladder(tot); info('Выше-ниже', step ? xs(cur_x()) + ' = ' + fmt(stake * cur_x()) : 'первая карта'); };
      const offer = () => {
        const btn = (g, t) => { const o = odds(g); return o.m ? '<button class="sk-btn sk-go" type="button" data-g="' + g + '">' + t + ' ' + xs(o.m) + ' · ' + Math.round(o.p * 100) + '%</button>' : ''; };
        setCtrl(btn('hi', 'Выше ▲') + btn('lo', 'Ниже ▼') + (step ? '<button class="sk-btn sk-ghost" type="button" id="sk-take">Забрать ' + xs(cur_x()) + '</button>' : ''));
        $('sk-ctrl').querySelectorAll('[data-g]').forEach(b => b.onclick = () => guess(b.dataset.g));
        if ($('sk-take')) $('sk-take').onclick = () => { if (busy) return; busy = true; setCtrl(''); sfx('dnd-deal', 0.7); say('Забрал <b>' + xs(cur_x()) + '</b>'); penguinReact(my, true); res(cur_x()); };
        say('Карта ' + RANKS[cur.r] + ' — следующая выше или ниже? Равная засчитывается, чем вероятнее — тем меньше множитель. Ошибка сжигает всё, максимум ' + xs(HL_MAX));
      };
      const guess = async g => {
        if (busy || my !== token) return; const gm = odds(g).m; if (!gm) return; busy = true; setCtrl(''); sfx('dnd-tick', 0.6);
        const nx = { r: rnd(13), s: rnd(4) };
        mNext.material[4] = cardFace(nx);
        await tween(450, k => { mNext.position.y = 3.0 + Math.sin(k * Math.PI) * 0.25; });                    // карта підстрибує перед розкриттям
        if (my !== token) return res(null);
        sfx('ch-flip', 0.6);
        await tween(480, k => { mNext.rotation.y = Math.PI * (1 - k); });
        if (my !== token) return res(null);
        const ok = nx.r === cur.r || (g === 'hi' ? nx.r > cur.r : nx.r < cur.r);
        await wait(500); if (my !== token) return res(null);
        if (!ok) { tween(500, k => { mNext.rotation.z = Math.sin(k * Math.PI * 4) * 0.08 * (1 - k); }); say('Не угадал — ставка сгорела'); info('Выше-ниже', 'x0'); penguinReact(my, false); return res(0); }
        step++; tot = Math.min(HL_MAX, Math.round(tot * gm * 100) / 100); show();
        // розкрита карта стає поточною, попередня йде в ряд ліворуч (не більше трьох)
        trail.unshift(mCur); const old = trail.length > 3 ? trail.pop() : null;
        const from = trail.map(m => ({ x: m.position.x, s: m.scale.x })), nx0 = mNext.position.x, oldX = old ? old.position.x : 0;
        await tween(450, k => {
          trail.forEach((m, i) => { const tx = -3.0 - i * 1.1, ts = 0.6; m.position.x = from[i].x + (tx - from[i].x) * k; const s = from[i].s + (ts - from[i].s) * k; m.scale.setScalar(s); m.position.y = CARD.y0 + 1.15 * s; });
          mNext.position.x = nx0 + (CARD.cur[0] - nx0) * k;
          if (old) { const s = Math.max(0.01, 0.6 * (1 - k)); old.scale.setScalar(s); old.position.y = CARD.y0 + 1.15 * s; old.position.x = oldX - 0.7 * k; }   // найстаріша карта зменшується, стоячи на полиці (раніше провалювалась крізь неї)
        });
        if (old) { R.cards.g.remove(old); R.cards.list.splice(R.cards.list.indexOf(old), 1); }
        if (my !== token) return res(null);
        mCur = mNext; cur = nx;
        if (tot >= HL_MAX) { sfx('pl-win', 0.7); say('Максимум — <b>' + xs(HL_MAX) + '</b>!'); penguinReact(my, true); return res(HL_MAX); }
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
    if (win > S.bank) sfx('rl-win', 0.7);   // звуки «вгадав / не вгадав» прибрано — лишився тільки звук великого виграшу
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
  // шейдери, текстури й сяйво всіх сцен (колесо й три бонуси) — заздалегідь і паралельно, не спиняючи сторінку (kpwarm.js). Робиться один раз
  let gpuP = null;
  function ensureGpu() {
    if (!gpuP) gpuP = (async () => {
      const fonts = document.fonts && document.fonts.load ? Promise.race([Promise.all([document.fonts.load('900 40px "Unbounded"', 'x2 БАШНЯ'), document.fonts.load('800 40px "Unbounded"', 'x2 БАШНЯ')]), wait(1500)]).catch(() => {}) : 0;
      const post = loadPost(), env = R ? 0 : studioEnv().catch(e => console.warn('[stake] відбиття', e));
      await fonts; await env; ensureScene(); await post; setupComposer();
      await Promise.race([R.loaded, wait(9000)]);
      resize(); for (const tk of R.tickets) drawTicket(tk);
      drawFace(0);   // накладка-сектор і притемнене лице — теж у прогрів
      const kit = newCard({ r: 0, s: 0 }, 0, true), all = [R.main, R.tower.g, R.dice.g, R.cards.g, R.table, R.theme.halo];
      const frame = () => { if (R.raf) return; const was = all.map(g => g.visible), hid = []; all.forEach(g => { g.visible = true; }); R.scene.traverse(q => { if (!q.visible) { hid.push(q); q.visible = true; } });
        if (R.composer) R.composer.render(); else R.renderer.render(R.scene, R.camera); hid.forEach(q => { q.visible = false; }); all.forEach((g, i) => { g.visible = was[i]; }); };
      if (window.KPWarm) await KPWarm.gpu({ renderer: R.renderer, scene: R.scene, camera: R.camera, composer: R.composer, targets: [R.composer ? R.composer.readBuffer : null], frame });
      if (R.cards.list.includes(kit)) cardsClear();
      if (R.hitIdx == null) drawFace(null);
    })().catch(e => { gpuP = null; throw e; });
    return gpuP;
  }
  // навели на картку режиму чи вибрали її — сцена збирається тихо у фоні, і «Старт» відкриває вже готову
  if (window.KPWarm) KPWarm.on('stake', () => { if (window.KP_STAKE2) return; ensureGpu().catch(e => console.warn('[stake] прогрів', e)); });
  // сцена й шрифти для написів на колесі та білетах — заздалегідь (поки крутиться рулетка вибору гравця)
  async function prepScene() {
    try {
      if (document.fonts && document.fonts.load) await Promise.race([Promise.all([document.fonts.load('800 40px "Unbounded"', 'x2 БАШНЯ'), document.fonts.load('700 30px "Unbounded"', 'шанс')]), wait(1500)]);
      await ensureGpu();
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
    // клік — копіює повідомлення (напр. ставку чи ID, які гравець написав у чат); якщо виділено шматок мишкою — не заважаємо
    el.title = 'Нажми, чтобы скопировать';
    el.addEventListener('click', () => {
      if (String(getSelection()).trim()) return;
      const t = String(content);
      const done = () => { el.classList.add('copied'); setTimeout(() => el.classList.remove('copied'), 1200); };
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(done, () => {});
    });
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
