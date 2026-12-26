/* ══════════════════════════════════════════════════════════════
   Шарики 2.0 — рендер, режисер камери, HUD (фізика — mb2-core.js).
   • До 1000 кульок: одна InstancedMesh, матриці пишуться прямо в буфер,
     кочення — кватерніон на кульку; між кроками фізики — інтерполяція.
   • Траса з Blender (maps/<id>.glb) + та сама геометрія для фізики (maps/<id>.json).
   • Графіка: тіні від сонця, що їде за лідером; неон зі світінням (UnrealBloom);
     відбиття від простої студії-оточення; зоряне небо й туман.
   Глобали app.js: state, rollPick, addWinner, phase.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const ASSET = '/assets/marbles2/';
  // карти: id → назва, версія файлів (підняти після перебудови в Blender), тема оточення, кольори картки вибору
  const MAPS = {
    neon: { name: 'Неоновый каскад', v: '20261124a', theme: 'neon', look: ['#0b0b26', '#3a1450', '#2fe8ff'] },
    zeus: { name: 'Гнев Зевса', v: '20261123z4', theme: 'zeus', hidden: true,   // прихована: власнику не сподобалась (файли лишаються)
            look: ['#27315f', '#f0c27a', '#ffffff'] },
    // авторська карта стрімера (blender/mb2_towers.py): розвилки, три доріжки, дві вежі-спіралі
    towers: { name: 'Спиральные башни', v: '20261202d', theme: 'sky', look: ['#bfd6f2', '#3f62aa', '#e3172a'] },
    // авторська карта стрімера (blender/mb2_winter.py): стіна-пачинко, «ялинка» з петель, тунель, стрибок на сніговий острів
    winter: { name: 'Зима', v: '20261216c', theme: 'winter', look: ['#e6edf2', '#0f4a55', '#ffc21f'] },
  };
  const PP_BASE = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/';
  const PP_FILES = ['shaders/CopyShader.js', 'shaders/LuminosityHighPassShader.js',
    'postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js', 'postprocessing/ShaderPass.js', 'postprocessing/UnrealBloomPass.js'];
  const INTRO = 4.2;          // секунд огляду контейнера до старту
  const LABELS = 10;

  let dom = null, G = null, S = null, raf = 0, lastTs = 0, acc = 0;
  let baseList = [], mapId = 'neon', winnerName = null, announced = false, annTimer = 0;
  const mapCache = {};
  // r128 без керування кольором: hex — це sRGB, а шейдер рахує в лінійному просторі
  const lin = hex => new THREE.Color(hex).convertSRGBToLinear();

  // ── DOM ──
  function ensureDom() {
    if (dom) return dom;
    const root = document.createElement('div');
    root.id = 'mb2-overlay';
    root.innerHTML = `
      <canvas id="mb2-canvas"></canvas>
      <div class="mb2-hud">
        <div class="mb2-pill"><span class="mb2-pill-name" id="mb2-name">Шарики</span>
          <span class="mb2-pill-it"><i class="mb2-i-ball"></i><b id="mb2-alive">0/0</b></span>
          <span class="mb2-pill-it"><i class="mb2-i-clock"></i><b id="mb2-time">00:00.0</b></span></div>
        <div class="mb2-pill mb2-cd" id="mb2-cd">60</div>
      </div>
      <div class="mb2-board" id="mb2-board"></div>
      <div class="mb2-feed" id="mb2-feed"></div>
      <div class="mb2-labels" id="mb2-labels"></div>
      <div class="mb2-big" id="mb2-big"></div>
      <div class="mb2-win" id="mb2-win"><div class="mb2-win-k">ПОБЕДИТЕЛЬ</div><div class="mb2-win-n" id="mb2-win-n"></div></div>
      <div class="mb2-load" id="mb2-load"><div class="mb2-spin"></div><span id="mb2-load-t">Загрузка…</span></div>
      <div class="mb2-cam">
        <button class="mb2-btn" id="mb2-free" title="Свободная камера (мышь)">Свободная</button>
        <button class="mb2-btn on" id="mb2-auto" title="Камера за лидером (1–9 — другое место)">За лидером</button>
        <button class="mb2-btn mb2-x" id="mb2-close" title="Закрыть">✕</button>
      </div>
      <div class="mb2-hint" id="mb2-hint">WASD — движение · мышь — обзор · Space/E — вверх · C/Q — вниз · Shift — быстрее · колесо — скорость · Esc — отпустить мышь</div>
      <div class="mb2-flash" id="mb2-flash"></div>
      <div class="mb2-pick" id="mb2-pick"><div class="mb2-pick-t">Выбери трассу</div><div class="mb2-pick-cards" id="mb2-pick-cards"></div>
        <button class="mb2-btn" id="mb2-pick-x" type="button">Закрыть</button></div>
      <div class="mb2-end" id="mb2-end"><button class="btn-dark" id="mb2-again">Ещё раз</button><button class="btn-dark" id="mb2-other">Другая трасса</button><button class="btn-primary" id="mb2-close2">Закрыть</button></div>`;
    document.body.appendChild(root);
    const $ = id => root.querySelector('#' + id);
    dom = { root, canvas: $('mb2-canvas'), name: $('mb2-name'), alive: $('mb2-alive'), time: $('mb2-time'), cd: $('mb2-cd'), board: $('mb2-board'),
      feed: $('mb2-feed'), labels: $('mb2-labels'), big: $('mb2-big'), win: $('mb2-win'), winN: $('mb2-win-n'), load: $('mb2-load'), loadT: $('mb2-load-t'),
      free: $('mb2-free'), auto: $('mb2-auto'), hint: $('mb2-hint'), end: $('mb2-end'), flash: $('mb2-flash'), pick: $('mb2-pick'), pickCards: $('mb2-pick-cards'), rows: [], lab: [] };
    $('mb2-other').onclick = () => otherMap();
    if (Object.keys(MAPS).filter(id => !MAPS[id].hidden).length < 2) $('mb2-other').style.display = 'none';   // одна траса — вибирати нема з чого
    $('mb2-pick-x').onclick = () => { if (pickResolve) { const r = pickResolve; pickResolve = null; r(null); } };
    $('mb2-close').onclick = $('mb2-close2').onclick = () => closeMarbles2Overlay();
    $('mb2-again').onclick = () => restart();
    dom.free.onclick = () => setFree(!fly.on);
    dom.auto.onclick = () => setOrbit(1);
    // ніки всіх кульок — один канвас під мітками топ-10 (DOM-мітка на кожну з 1000 кульок важка)
    for (let k = 0; k < LABELS; k++) { const d = document.createElement('div'); d.className = 'mb2-lab'; dom.labels.appendChild(d); dom.lab.push({ el: d, txt: '' }); }
    return dom;
  }
  function loading(t) { if (!dom) return; dom.load.classList.toggle('on', !!t); if (t) dom.loadT.textContent = t; }

  // ── завантаження ──
  function loadScript(url) {
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = url; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  }
  let ppP = null;
  function loadPost() {
    // нова three (vendor/three-r187.js) уже містить сяйво; файли r128 потрібні лише запасній старій версії (?three=old)
    if (!ppP) ppP = (async () => { if (THREE.EffectComposer && THREE.UnrealBloomPass) return; for (const f of PP_FILES) await loadScript(PP_BASE + f); })().catch(e => { console.warn('[mb2] bloom недоступний', e); ppP = null; });
    return ppP;
  }
  // карта — один стиснений файл maps/<id>.pack.bin (з .glb і .json його збирає tools/mb2_pack.mjs: мережею вп'ятеро менше)
  function loadMap(id) {
    if (mapCache[id]) return mapCache[id];
    return (mapCache[id] = fetch(ASSET + 'maps/' + id + '.pack.bin?v=' + MAPS[id].v).then(r => { if (!r.ok) throw new Error(r.status + ' ' + id); return r.arrayBuffer(); })
      .then(buf => { const { j, parts } = unpackMap(buf); const map = MB2Core.loadMap(j); markGlass(map, parts); return { j, map, scene: partsToScene(parts) }; })
      .catch(e => { delete mapCache[id]; throw e; }));
  }
  /* unpack:start — без THREE і DOM: цей шматок перевіряє node (tools/mb2_pack_check.mjs) */
  // файл: 'MBP1' · u32 довжина заголовка · заголовок JSON · смуги байтів (числа лежать площинами: спершу молодші байти всіх, далі старші)
  function unpackMap(buf) {
    const B = new Uint8Array(buf), hn = new DataView(buf).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(B.subarray(8, 8 + hn))), D = 8 + hn;
    if (B[0] !== 77 || B[1] !== 66 || B[2] !== 80 || h.v !== 1) throw new Error('не той файл карти');
    const strip = ([at, n, planes]) => { const r = new Int32Array(n); for (let q = 0; q < planes; q++) { const o = D + at + q * n, sh = q * 8; for (let i = 0; i < n; i++) r[i] |= B[o + i] << sh; } return r; };
    // фізичні дані: цілі × 10⁴, друга різниця. Ділення на 10⁴ дає рівно те саме число, що й у json
    const nums = s => { const r = strip(s), out = new Array(r.length); let p = 0, d = 0; for (let i = 0; i < r.length; i++) { const z = r[i]; d += z >>> 1 ^ -(z & 1); p += d; out[i] = p / 1e4; } return out; };
    const walk = v => {
      if (Array.isArray(v)) return v.map(walk);
      if (!v || typeof v !== 'object') return v;
      if (v.$) { if (!v.w) return nums(v.$); const c = v.$.map(nums); return c[0].map((_, i) => c.map(a => a[i])); }
      const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k]); return o;
    };
    const parts = h.parts.map(p => {
      const nc = p.uv ? 7 : 5, V = p.v, A = new Int32Array(V * nc), I = V > 65535 ? new Uint32Array(p.t * 3) : new Uint16Array(p.t * 3), code = strip(p.i), back = strip(p.b), R = p.a.map(strip);
      let hi = 0;
      for (let t = 0; t < p.t; t++) {
        const o = t * 3; let fresh = 0; const base = hi;
        for (let c = 0; c < 3; c++) { const k = code[o + c]; I[o + c] = hi - k; if (!k) { hi++; fresh++; } }
        if (!fresh) continue;
        for (let c = 0; c < 3; c++) {
          const me = I[o + c]; if (me < base) continue;
          const a = I[o + (c + 1) % 3], b = I[o + (c + 2) % 3], bk = back[me], w = me * nc;
          if (bk) {      // паралелограм за сусіднім трикутником: a + b − протилежна вершина
            const e = (t - bk) * 3; let d = I[e]; if (d === a || d === b) d = I[e + 1]; if (d === a || d === b) d = I[e + 2];
            for (let k = 0; k < nc; k++) { const z = R[k][me]; A[w + k] = A[a * nc + k] + A[b * nc + k] - A[d * nc + k] + (z >>> 1 ^ -(z & 1)); }
          } else {
            const q = a < me && b < me ? Math.max(a, b) : a < me ? a : b < me ? b : me - 1;
            for (let k = 0; k < nc; k++) { const z = R[k][me]; A[w + k] = (q < 0 ? 0 : A[q * nc + k]) + (z >>> 1 ^ -(z & 1)); }
          }
        }
      }
      const P = new Float32Array(V * 3), N = new Float32Array(V * 3), U = p.uv ? new Float32Array(V * 2) : null;
      for (let i = 0; i < V; i++) {
        const o = i * nc, q = i * 3; P[q] = A[o] / h.pq; P[q + 1] = A[o + 1] / h.pq; P[q + 2] = A[o + 2] / h.pq;
        let x = A[o + 3] / h.nq, y = A[o + 4] / h.nq; const z = 1 - Math.abs(x) - Math.abs(y), f = z < 0 ? -z : 0; x += x < 0 ? f : -f; y += y < 0 ? f : -f; const l = 1 / Math.hypot(x, y, z); N[q] = x * l; N[q + 1] = y * l; N[q + 2] = z * l;
        if (U) { U[i * 2] = A[o + 5] / h.uq; U[i * 2 + 1] = A[o + 6] / h.uq; }
      }
      // шматки вздовж траси: спільні вершини, свій відрізок індексів і своя куля меж — що за кадром, те не малюється
      const chunks = p.c.map(([from, n]) => { const J = I.subarray(from, from + n), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = P[J[i] * 3 + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
        return { I: J, c: mn.map((v, k) => (v + mx[k]) / 2), r: Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2 }; });
      return { name: p.n, mat: p.m, P, N, U, chunks };
    });
    return { j: walk(h.map), parts };
  }
  /* unpack:end */
  function partsToScene(parts) {
    const root = new THREE.Group(), mats = {};
    for (const p of parts) {
      const pos = new THREE.BufferAttribute(p.P, 3), nor = new THREE.BufferAttribute(p.N, 3), uv = p.U && new THREE.BufferAttribute(p.U, 2), m = mats[p.mat] || (mats[p.mat] = new THREE.MeshStandardMaterial({ name: p.mat }));
      for (const c of p.chunks) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setAttribute('normal', nor); if (uv) g.setAttribute('uv', uv);
        g.setIndex(new THREE.BufferAttribute(c.I, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(c.c[0], c.c[1], c.c[2]), c.r + 0.01);
        const o = new THREE.Mesh(g, m); o.name = p.name; root.add(o);
      }
    }
    return root;
  }

  // ── текстури ──
  function swirlTexture() {
    const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = x / W * Math.PI * 2, v = y / H * Math.PI;
      const w = Math.sin(u * 2 + Math.sin(v * 3 + u) * 1.6 + v * 2.2);
      const band = Math.pow(Math.abs(w), 6), vein = Math.pow(1 - Math.abs(Math.sin(u * 3 - v * 4 + w * 1.4)), 18);
      const k = 0.62 + 0.38 * (1 - band) , wh = vein * 0.8;
      const o = (y * W + x) * 4, val = Math.min(255, (k + wh) * 255);
      d[o] = d[o + 1] = d[o + 2] = val; d[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t;
  }
  // підлога: темний індиго з розміткою — смуги поперек кожні 4 м дають відчуття швидкості
  function floorTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#1f2350'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(120,140,255,.07)'; for (let k = 0; k < 4; k++) g.fillRect(0, k * 64, 256, 2);
    g.fillStyle = 'rgba(90,230,255,.16)'; g.fillRect(0, 0, 256, 5);
    g.fillStyle = 'rgba(120,140,255,.10)'; g.fillRect(62, 0, 3, 256); g.fillRect(191, 0, 3, 256);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }
  // мармур: теплий білий із сірими прожилками, золота смуга поперек кожні 4 м
  function marbleTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    g.fillStyle = '#f1ece3'; g.fillRect(0, 0, 512, 512);
    let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 26; k++) {
      g.strokeStyle = 'rgba(110,104,98,' + (0.05 + r() * 0.12).toFixed(3) + ')'; g.lineWidth = 0.6 + r() * 1.8;
      g.beginPath(); let x = r() * 512, y = r() * 512; g.moveTo(x, y);
      for (let q = 0; q < 6; q++) { const nx = x + (r() - 0.3) * 160, ny = y + (r() - 0.5) * 120; g.quadraticCurveTo(x + (r() - 0.5) * 90, y + (r() - 0.5) * 90, nx, ny); x = nx; y = ny; }
      g.stroke();
    }
    g.fillStyle = 'rgba(214,170,74,.55)'; g.fillRect(0, 0, 512, 6);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }
  // небо Олімпу: грозова синява згори → золотий захід на горизонті → світлі хмари внизу
  function zeusSky() {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#2b3a72'); gr.addColorStop(0.32, '#4a5a95'); gr.addColorStop(0.5, '#8a86a8'); gr.addColorStop(0.6, '#f0c27a'); gr.addColorStop(0.7, '#e9d6bf'); gr.addColorStop(1, '#aab3c9');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  // ── «Зима»: сіро-білий туман, темний бірюзовий лід, «вʼязаний» орнамент на стіні-пачинко, снігопад ──
  const isDay = th => th === 'sky' || th === 'winter';   // світлі теми: море хмар під трасою, без зірок
  function winterSky() {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#aab6c0'); gr.addColorStop(0.35, '#c6d0d8'); gr.addColorStop(0.6, '#dbe2e8'); gr.addColorStop(1, '#dbe2e8');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  // лід жолоба: темна бірюза з графітовими плямами, інеєм і тонкими тріщинами (плитка безшовна)
  function wnIceTexture() {
    const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    g.fillStyle = '#0e4651'; g.fillRect(0, 0, N, N);
    let seed = 31; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const wrap = (x, y, rr, fn) => { for (const dx of [0, x < N / 2 ? N : -N]) for (const dy of [0, y < N / 2 ? N : -N]) fn(x + dx, y + dy, rr); };
    for (let k = 0; k < 90; k++) {
      const col = r() < 0.5 ? '26,116,128' : '6,34,42', a = 0.16 + r() * 0.2;
      wrap(r() * N, r() * N, 24 + r() * 80, (x, y, rr) => { const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(' + col + ',' + a.toFixed(2) + ')'); gr.addColorStop(1, 'rgba(' + col + ',0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); });
    }
    for (let k = 0; k < 2600; k++) { g.fillStyle = r() < 0.4 ? 'rgba(210,238,244,' + (0.08 + r() * 0.18).toFixed(2) + ')' : 'rgba(3,22,28,' + (0.15 + r() * 0.3).toFixed(2) + ')'; const s2 = 0.8 + r() * 1.1; g.fillRect(r() * N, r() * N, s2, s2); }
    g.lineCap = 'round';
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = 'rgba(170,225,235,' + (0.1 + r() * 0.14).toFixed(2) + ')'; g.lineWidth = 0.7 + r();
      let x = r() * N, y = r() * N; g.beginPath(); g.moveTo(x, y);
      for (let q = 0; q < 5; q++) { x += (r() - 0.5) * 90; y += (r() - 0.5) * 90; g.lineTo(x, y); }
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }
  // плита пачинко: сіро-білий «вʼязаний» зимовий візерунок — ромби, зигзаги, крапки (10 рапортів на ширину стіни, плитка 8 м)
  function wnKnitTexture() {
    const CW = 128, COLS = 10, W = CW * COLS, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    g.fillStyle = '#6c828d'; g.fillRect(0, 0, W, H);
    // фактура вʼязання: дрібні «петельки»
    g.fillStyle = 'rgba(40,58,68,.16)';
    for (let y = 0; y < H; y += 8) for (let x = (y / 8) % 2 ? 4 : 0; x < W; x += 8) g.fillRect(x, y, 3, 5);
    const white = '#eef3f6', dark = '#48606b';
    const diamond = (cx, cy, rx, ry, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(cx, cy - ry); g.lineTo(cx + rx, cy); g.lineTo(cx, cy + ry); g.lineTo(cx - rx, cy); g.closePath(); g.stroke(); };
    for (const y of [10, 246, 266, 500]) { g.fillStyle = white; g.fillRect(0, y - 3, W, 6); }
    g.fillStyle = dark; g.fillRect(0, 254, W, 4);
    for (let k = 0; k < COLS; k++) {
      const x0 = k * CW, cx = x0 + CW / 2;
      diamond(cx, 128, 50, 92, white, 9); diamond(cx, 128, 28, 52, white, 6);
      g.fillStyle = white; g.beginPath(); g.moveTo(cx, 128 - 16); g.lineTo(cx + 9, 128); g.lineTo(cx, 128 + 16); g.lineTo(cx - 9, 128); g.fill();
      g.fillStyle = dark; for (const [dx, dy] of [[-CW / 2, 128], [-CW / 2, 40], [-CW / 2, 216]]) { g.beginPath(); g.arc(x0 + CW / 2 + dx, dy, 7, 0, 6.3); g.fill(); g.beginPath(); g.arc(x0 + CW / 2 - dx, dy, 7, 0, 6.3); g.fill(); }
      // зигзаг
      g.strokeStyle = white; g.lineWidth = 8; g.lineJoin = 'miter'; g.beginPath();
      g.moveTo(x0, 370); g.lineTo(x0 + CW / 4, 310); g.lineTo(x0 + CW / 2, 370); g.lineTo(x0 + 3 * CW / 4, 310); g.lineTo(x0 + CW, 370); g.stroke();
      g.strokeStyle = dark; g.lineWidth = 5; g.beginPath();
      g.moveTo(x0, 400); g.lineTo(x0 + CW / 4, 340); g.lineTo(x0 + CW / 2, 400); g.lineTo(x0 + 3 * CW / 4, 340); g.lineTo(x0 + CW, 400); g.stroke();
      // крапки-сніжинки
      g.fillStyle = white; for (const dx of [16, 48, 80, 112]) { g.fillRect(x0 + dx - 5, 440, 10, 10); g.fillRect(x0 + dx - 13 + 16, 462, 6, 6); }
    }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }
  // сніжинка для снігопаду: мʼяка біла пляма
  function snowSprite() {
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  }
  // снігопад: точки в коробці навколо камери; хто вийшов за край — зʼявляється з іншого боку
  const SNOW_N = 2600, SNOW_BOX = [130, 80, 130];
  function buildSnow() {
    if (G.snow) return;
    const base = new Float32Array(SNOW_N * 3), pos = new Float32Array(SNOW_N * 3), ph = new Float32Array(SNOW_N);
    for (let i = 0; i < SNOW_N; i++) { for (let k = 0; k < 3; k++) base[i * 3 + k] = Math.random() * SNOW_BOX[k]; ph[i] = Math.random() * 6.28; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: snowSprite(), color: 0xffffff, size: 0.42, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false, fog: false, toneMapped: false }));
    pts.frustumCulled = false; pts.renderOrder = 6; G.scene.add(pts);
    G.snow = { pts, base, ph, t: 0 };
  }
  function updateSnow(dt) {
    const sn = G.snow; if (!sn || !sn.pts.visible) return;
    sn.t += dt;
    const c = G.camera.position, pos = sn.pts.geometry.attributes.position.array, b = sn.base, B = SNOW_BOX, t = sn.t;
    for (let i = 0; i < SNOW_N; i++) {
      const o = i * 3, sp = 3.2 + (i % 7) * 0.35;
      let x = b[o] + t * 1.6 + Math.sin(t * 0.7 + sn.ph[i]) * 0.9, y = b[o + 1] - t * sp, z = b[o + 2] + Math.cos(t * 0.5 + sn.ph[i]) * 0.9;
      x = c.x + ((((x - c.x) % B[0]) + B[0]) % B[0]) - B[0] / 2; y = c.y + ((((y - c.y) % B[1]) + B[1]) % B[1]) - B[1] / 2; z = c.z + ((((z - c.z) % B[2]) + B[2]) % B[2]) - B[2] / 2;
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    }
    sn.pts.geometry.attributes.position.needsUpdate = true;
  }
  // денне небо над морем хмар («Спиральные башни»): глибока синява згори → світлий горизонт
  function daySky() {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    // низ градієнта = колір туману: дальній край моря хмар зливається з небом без шва
    gr.addColorStop(0, '#4f7fcf'); gr.addColorStop(0.3, '#82a8e0'); gr.addColorStop(0.5, '#b4cdee'); gr.addColorStop(0.62, '#c9daf1'); gr.addColorStop(1, '#c9daf1');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  // море хмар: білі купи з синіми розривами (шум із кількох октав, безшовний)
  function cloudSeaTexture(winter) {
    const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N), d = im.data;
    let seed = 11; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const oct = [4, 8, 16, 32].map(f => { const a = []; for (let k = 0; k < f * f; k++) a.push(r()); return { f, a }; });
    const val = (o, x, y) => { const f = o.f, gx = x * f, gy = y * f, ix = Math.floor(gx), iy = Math.floor(gy), tx = gx - ix, ty = gy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (i, j) => o.a[((j % f + f) % f) * f + ((i % f + f) % f)];
      return (at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0, w = 0.5; for (const o of oct) { v += val(o, x / N, y / N) * w; w *= 0.5; }
      const k = Math.max(0, Math.min(1, (v / 0.94 - 0.42) / 0.2)), o2 = (y * N + x) * 4;
      if (winter) { d[o2] = 168 + k * 66; d[o2 + 1] = 180 + k * 58; d[o2 + 2] = 191 + k * 50; }   // зима: сіро-білі хмари без синіх розривів
      else { d[o2] = 60 + k * 190; d[o2 + 1] = 96 + k * 157; d[o2 + 2] = 168 + k * 85; }
      d[o2 + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); t.anisotropy = 8; return t;
  }
  // ── «Спиральные башни» v2: текстури малюємо тут (у GLB лише геометрія з UV) ──
  // u — поперек жолоба (0 — ліва кромка … 1 — права), v — уздовж траси, одна плитка = 8 м
  // всередині жолоба: світла перламутрова емаль, блакитні тонкі лінії на переході дно→борт, ледь помітні шеврони по центру
  function tsEnamelTexture() {
    const W = 512, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#9fbde6'); gr.addColorStop(0.17, '#b3cbec'); gr.addColorStop(0.24, '#c9daf2'); gr.addColorStop(0.5, '#d6e3f5');
    gr.addColorStop(0.76, '#c9daf2'); gr.addColorStop(0.83, '#b3cbec'); gr.addColorStop(1, '#9fbde6');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // перламутрові переливи — мʼякі плями (з дублем по v, щоб плитка була безшовною)
    let seed = 21; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 60; k++) {
      const x = r() * W, y = r() * H, rr = 30 + r() * 90, a = r() < 0.5 ? 'rgba(235,243,255,.16)' : 'rgba(150,180,230,.16)';
      for (const dy of [0, y < H / 2 ? H : -H]) {
        const gg = g.createRadialGradient(x, y + dy, 0, x, y + dy, rr);
        gg.addColorStop(0, a); gg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gg; g.fillRect(x - rr, y + dy - rr, 2 * rr, 2 * rr);
      }
    }
    // тонкі лінії на переході дно→борт (обидва боки)
    g.fillStyle = 'rgba(52,96,178,.6)'; g.fillRect(W * 0.205, 0, 3, H); g.fillRect(W * 0.795 - 3, 0, 3, H);
    g.fillStyle = 'rgba(52,96,178,.3)'; g.fillRect(W * 0.225, 0, 1.5, H); g.fillRect(W * 0.775 - 1.5, 0, 1.5, H);
    // шеврони вниз за течією (два на плитку) — відчуття напрямку й швидкості
    g.strokeStyle = 'rgba(70,115,200,.14)'; g.lineWidth = 10; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const y0 of [H * 0.25, H * 0.75]) { g.beginPath(); g.moveTo(W * 0.36, y0 - 34); g.lineTo(W * 0.5, y0 + 14); g.lineTo(W * 0.64, y0 - 34); g.stroke(); }
    // поперечна смужка раз на 8 м
    g.fillStyle = 'rgba(60,105,190,.2)'; g.fillRect(W * 0.21, 0, W * 0.58, 3);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }
  // зовні й знизу: глибокий синій лак, тонка золота лінія під кромкою, шви панелей кожні 4 м
  function tsLacquerTexture() {
    const W = 256, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#2b4592'); gr.addColorStop(0.3, '#1d2d68'); gr.addColorStop(0.5, '#141e4a'); gr.addColorStop(0.7, '#1d2d68'); gr.addColorStop(1, '#2b4592');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = '#e8b94a'; g.fillRect(W * 0.035, 0, 2.5, H); g.fillRect(W * 0.965 - 2.5, 0, 2.5, H);
    for (const y of [0, H / 2]) { g.fillStyle = 'rgba(5,10,30,.45)'; g.fillRect(0, y, W, 2); g.fillStyle = 'rgba(140,170,255,.12)'; g.fillRect(0, y + 2, W, 1); }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }
  // колони веж: перламутр із канелюрами (24 по колу)
  function tsColumnTexture() {
    const W = 512, H = 16, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const n = 24, w = W / n;
    for (let k = 0; k < n; k++) {
      const gr = g.createLinearGradient(k * w, 0, (k + 1) * w, 0);
      gr.addColorStop(0, '#f6f8fd'); gr.addColorStop(0.18, '#dfe7f5'); gr.addColorStop(0.5, '#c9d6ee'); gr.addColorStop(0.82, '#dfe7f5'); gr.addColorStop(1, '#f6f8fd');
      g.fillStyle = gr; g.fillRect(k * w, 0, w, H);
    }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }
  // фініш: картата підлога з золотою рамкою
  function tsFinishTexture() {
    const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    const k = 8, s2 = N / k;
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { g.fillStyle = (i + j) % 2 ? '#141a33' : '#f4f6fb'; g.fillRect(i * s2, j * s2, s2, s2); }
    g.strokeStyle = '#e8b94a'; g.lineWidth = 14; g.strokeRect(7, 7, N - 14, N - 14);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t;
  }
  // синій «граніт» траси: синя база, світлі хмарні плями, білий і темний крап (як у ескізі стрімера)
  function graniteTexture() {
    const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    g.fillStyle = '#3b5fa8'; g.fillRect(0, 0, N, N);
    let seed = 5; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 70; k++) { const x = r() * N, y = r() * N, rr = 20 + r() * 70, gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, 'rgba(120,150,215,' + (0.18 + r() * 0.2).toFixed(2) + ')'); gr.addColorStop(1, 'rgba(120,150,215,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    for (let k = 0; k < 2600; k++) { g.fillStyle = r() < 0.55 ? 'rgba(235,242,255,' + (0.35 + r() * 0.5).toFixed(2) + ')' : 'rgba(14,26,66,' + (0.3 + r() * 0.5).toFixed(2) + ')'; const s2 = 1 + r() * 2.2; g.fillRect(r() * N, r() * N, s2, s2); }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }
  function skyTexture() {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#04040c'); gr.addColorStop(0.45, '#0b0b26'); gr.addColorStop(0.72, '#231040'); gr.addColorStop(1, '#0a0618');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  // золотий шеврон над лідером
  function chevronSprite() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.shadowColor = 'rgba(255,190,60,.9)'; g.shadowBlur = 10;
    g.fillStyle = '#ffd25a'; g.beginPath(); g.moveTo(12, 18); g.lineTo(52, 18); g.lineTo(32, 46); g.closePath(); g.fill();
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  function glowSprite(col) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, col); gr.addColorStop(0.25, col.replace(/[\d.]+\)$/, '0.45)')); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  // оточення для відбиттів, кожне — коли вперше знадобиться: темна студія з неоновими панелями | світле небо й тепле сонце (золото й мармур)
  const ENVS = { neon: [0x0c0d1c, [0x33e6ff, 30, 18, 20, 30, 6], [0xff2aa8, -30, 14, -18, 26, 6], [0x8a96c0, 0, 40, 0, 16, 16], [0xffa21a, 10, 6, -40, 20, 4]],
    zeus: [0x6f7fae, [0xfff2d6, 0, 42, 0, 40, 40], [0xffc77a, 40, 10, 10, 40, 12], [0xdfe6f5, -40, 0, -10, 50, 14]] };
  function envMap(k) {
    const E = G.envs || (G.envs = {}); if (E[k]) return E[k];
    const env = new THREE.Scene(), [back, ...panels] = ENVS[k];
    env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), new THREE.MeshBasicMaterial({ color: lin(back), side: THREE.BackSide })));
    for (const [col, x, y, z, w, h] of panels) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: lin(col), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); }
    const pm = new THREE.PMREMGenerator(G.renderer), t = pm.fromScene(env, 0.02).texture; pm.dispose(); return (E[k] = t);
  }
  // ── сцена (один раз) ──
  function gfxInit() {
    if (G) return G;
    const renderer = new THREE.WebGLRenderer({ canvas: dom.canvas, antialias: !THREE.EffectComposer, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = +THREE.REVISION > 180 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;   // нова three однаково міняє «м'які» на PCF — уже в першому кадрі, і всі шейдери збирались удруге
    const scene = new THREE.Scene();
    scene.background = skyTexture();
    scene.fog = new THREE.FogExp2(lin(0x0a0a20), 0.0042);
    const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.3, 1500);
    const hemi = new THREE.HemisphereLight(lin(0x8fa8ff), lin(0x2a1840), 0.55); scene.add(hemi);
    const flashL = new THREE.PointLight(lin(0xcfe2ff), 0, 46, 2); scene.add(flashL);
    const sun = new THREE.DirectionalLight(lin(0xfff1dd), 1.9);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 160;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
    scene.add(sun); scene.add(sun.target);
    // зорі
    const sp = new Float32Array(2400 * 3);
    for (let i = 0; i < 2400; i++) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 700, q = Math.sqrt(1 - u * u); sp[i * 3] = r * q * Math.cos(a); sp[i * 3 + 1] = Math.abs(u) * r * 0.9 + 40; sp[i * 3 + 2] = r * q * Math.sin(a); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbfd0ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
    scene.add(stars);
    // кулі: одна інстансна сітка на всіх (ємність росте за потреби)
    const ballMat = new THREE.MeshStandardMaterial({ map: swirlTexture(), roughness: 0.16, metalness: 0.08, envMapIntensity: 1.1 });
    const ballGeo = new THREE.SphereGeometry(MB2Core.R, 18, 12);
    // німб лідера і золоте кільце
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: chevronSprite(), depthWrite: false, depthTest: false, transparent: true, toneMapped: false, fog: false }));
    halo.scale.set(0.9, 0.9, 1); halo.renderOrder = 20; halo.visible = false; scene.add(halo);
    G = { renderer, scene, camera, sun, hemi, envTex: null, flashL, bolts: [], skies: { neon: scene.background, zeus: zeusSky(), sky: daySky(), winter: winterSky() }, built: {}, ballMat, ballGeo, balls: null, cap: 0, halo, stars, track: null, trackId: null, gate: null, composer: null, bloom: null,
      cam: { pos: new THREE.Vector3(), look: new THREE.Vector3(), init: false, shot: 'chase', shotT: 0, subj: -1, free: false }, mtmp: new THREE.Matrix4(), v3: new THREE.Vector3() };
    window.addEventListener('resize', resize);
    return G;
  }
  // тема оточення під карту: небо, туман, світло, світіння, відбиття
  function applyTheme(theme) {
    if (!G || G.theme === theme) return; G.theme = theme;
    if (G.snow) G.snow.pts.visible = theme === 'winter';
    if (theme === 'winter') {
      // похмурий зимовий день у хмарах: сіро-білий туман, мʼяке світло без різкого сонця, снігопад
      buildSnow(); G.snow.pts.visible = true;
      G.scene.background = G.skies.winter;
      G.scene.fog.color.copy(lin(0xdbe2e8)); G.scene.fog.density = 0.0042;
      G.hemi.color.copy(lin(0xf4f8fb)); G.hemi.groundColor.copy(lin(0x8b9aa6)); G.hemi.intensity = 0.9;
      G.sun.color.copy(lin(0xf6fbff)); G.sun.intensity = 1.45;
      G.stars.visible = false;
      G.envTex = envMap('zeus'); G.ballMat.envMap = G.envTex; G.ballMat.needsUpdate = true;
      G.renderer.toneMappingExposure = 0.9;
      if (G.bloom) { G.bloom.strength = 0.42; G.bloom.radius = 0.35; G.bloom.threshold = 0.985; }
      return;
    }
    if (theme === 'sky') {
      // день над морем хмар: світле небо, яскраве сонце, світлі відбиття; неону майже нема — світіння ледь-ледь
      G.scene.background = G.skies.sky;
      G.scene.fog.color.copy(lin(0xc9daf1)); G.scene.fog.density = 0.0026;
      G.hemi.color.copy(lin(0xeaf2ff)); G.hemi.groundColor.copy(lin(0x5a6f9e)); G.hemi.intensity = 0.7;
      G.sun.color.copy(lin(0xfff4e2)); G.sun.intensity = 2.1;
      G.stars.visible = false;
      G.envTex = envMap('zeus'); G.ballMat.envMap = G.envTex; G.ballMat.needsUpdate = true;
      G.renderer.toneMappingExposure = 0.95;
      if (G.bloom) { G.bloom.strength = 0.38; G.bloom.radius = 0.35; G.bloom.threshold = 0.985; }   // світиться лише неон, не світла траса
      return;
    }
    const z = theme === 'zeus';
    G.scene.background = G.skies[z ? 'zeus' : 'neon'];
    G.scene.fog.color.copy(lin(z ? 0xaeb6cf : 0x0a0a20)); G.scene.fog.density = z ? 0.0038 : 0.0042;
    G.hemi.color.copy(lin(z ? 0xe6edff : 0x8fa8ff)); G.hemi.groundColor.copy(lin(z ? 0x8a7a66 : 0x2a1840)); G.hemi.intensity = z ? 0.55 : 0.55;
    G.sun.color.copy(lin(z ? 0xfff0d2 : 0xfff1dd)); G.sun.intensity = z ? 1.9 : 1.9;
    G.stars.visible = !z;
    G.envTex = envMap(z ? 'zeus' : 'neon');
    G.ballMat.envMap = G.envTex; G.ballMat.needsUpdate = true;
    G.renderer.toneMappingExposure = z ? 0.88 : 1.05;
    if (G.bloom) { G.bloom.strength = z ? 0.45 : 0.8; G.bloom.radius = z ? 0.35 : 0.45; G.bloom.threshold = z ? 0.97 : 0.72; }
  }
  function setupComposer() {
    if (G.composer || !THREE.EffectComposer || !THREE.UnrealBloomPass) return;
    // HDR-буфер: неон яскравіший за 1.0 — саме він і світиться, решта сцени після ACES ≤ 1
    const sz0 = G.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(sz0.x, sz0.y, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType });
    rt.texture.encoding = THREE.sRGBEncoding;   // сцена пишеться вже в sRGB: світіння рахується в «видимих» яскравостях, без підсилення темних хвостів гамою
    // гладкі краї: сцена малюється у буфер сяйва, тож згладжувати треба його (на екран іде готова копія) — без цього кромки жолоба були «сходинками» й мерехтіли
    rt.samples = Math.min(4, G.renderer.capabilities.maxSamples || 0);
    const c = new THREE.EffectComposer(G.renderer, rt); c.renderTarget1.samples = 0;   // сцена йде у другий буфер, перший — лише для обміну
    c.addPass(new THREE.RenderPass(G.scene, G.camera));
    const sz = G.renderer.getSize(new THREE.Vector2());
    G.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(sz.x, sz.y), 0.8, 0.45, 0.72);
    c.addPass(G.bloom);
    // світиться лише неон (яскравість понад 1): раніше поріг за яскравістю чіпляв і світлі кульки, емаль та відблиски сонця — кадр вигорав у біле
    const hp = G.bloom.materialHighPassFilter, from = 'smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v )';
    if (hp && +THREE.REVISION > 180 && hp.fragmentShader.includes(from)) { hp.fragmentShader = hp.fragmentShader.replace(from, from + ' * smoothstep( 1.02, 1.1, max( texel.r, max( texel.g, texel.b ) ) )'); hp.needsUpdate = true; }
    G.composer = c; resize();
    const th = G.theme; G.theme = null; if (th) applyTheme(th);
  }
  function resize() {
    if (!G || !dom) return;
    const w = dom.root.clientWidth || window.innerWidth, h = dom.root.clientHeight || window.innerHeight; if (w === G.w && h === G.h && G.pr === G.renderer.getPixelRatio() && G.sized === !!G.composer) return;
    G.w = w; G.h = h; G.pr = G.renderer.getPixelRatio(); G.sized = !!G.composer;
    G.renderer.setSize(w, h, false); G.camera.aspect = w / h; G.camera.updateProjectionMatrix();
    if (G.composer) { G.composer.setSize(w, h); G.composer.setPixelRatio && G.composer.setPixelRatio(G.renderer.getPixelRatio()); }
  }
  function ensureBalls(n) {
    if (G.balls && G.cap >= n) return;
    if (G.balls) { G.scene.remove(G.balls); G.balls.dispose && G.balls.dispose(); }
    const cap = Math.max(n, 64);
    const m = new THREE.InstancedMesh(G.ballGeo, G.ballMat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    G.scene.add(m); G.balls = m; G.cap = cap;
  }

  // ── траса ──
  function buildTrack(M) {
    if (G.trackId === mapId) { resetGate(); return; }
    if (G.track) G.scene.remove(G.track);
    if (!G.built[mapId]) G.built[mapId] = dressTrack(M);
    const { root, gate, bumpers, red, steel } = G.built[mapId];
    G.bumpers = bumpers;
    // кілки: рухомі (неон) малюємо самі інстансами, нерухомі (колони Олімпу) — як є в карті
    const day0 = isDay(MAPS[mapId].theme);
    if (M.map.pegsMove) buildPegs(M.map, day0 ? red() : steel(), day0 ? 0xff7a7a : 0xff2fae); else removePegs();
    buildBoosts(M.map);
    buildSpinners(M.map, M.map.spinners.length ? red() : null);
    placeClouds(M);
    G.scene.add(root); G.track = root; G.trackId = mapId; G.gate = gate;
    resetGate();
  }
  // матеріали гри на сітку карти
  function dressTrack(M) {
    const root = M.scene.clone(true);
    // матеріал чи текстура народжується, лише коли карта її справді має
    const lazy = f => { let v = null; const g = () => v || (v = f()); g.is = m => !!v && m === v; return g; };
    const glass = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x9fdcff), roughness: 0.05, metalness: 0, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMap: G.envTex, envMapIntensity: 0.7 }));
    const floor = lazy(() => new THREE.MeshStandardMaterial({ color: 0xffffff, map: floorTexture(), roughness: 0.42, metalness: 0.2, envMap: G.envTex, envMapIntensity: 0.6 }));
    const under = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x232856), roughness: 0.55, metalness: 0.3, envMap: G.envTex, envMapIntensity: 0.5 }));
    const tower = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x161a36), roughness: 0.3, metalness: 0.7, envMap: G.envTex }));
    const floorPlain = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x1f2350), roughness: 0.42, metalness: 0.2, envMap: G.envTex, envMapIntensity: 0.6 }));
    const chrome = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xb8c0e8), roughness: 0.22, metalness: 0.9, envMap: G.envTex, envMapIntensity: 1.3 }));
    const gateM = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x3a1450), roughness: 0.4, metalness: 0.3, emissive: lin(0x5a0e6a), emissiveIntensity: 0.5, transparent: true, opacity: 1 }));
    const neon = (col, k) => new THREE.MeshBasicMaterial({ color: lin(col).multiplyScalar(k || 1.9), toneMapped: false, fog: false });
    // «Гнев Зевса»: мармур, кришталь, золото, хмари, бампери
    const zMarble = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xe6e0d6), map: marbleTexture(), roughness: 0.36, metalness: 0, envMap: G.envTex, envMapIntensity: 0.55 }));
    const zMarblePlain = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xd9d2c4), roughness: 0.38, metalness: 0, envMap: G.envTex, envMapIntensity: 0.55 }));
    const zGlass = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xe8f6ff), roughness: 0.05, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMap: G.envTex, envMapIntensity: 0.9 }));
    const zGold = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xffcf5a), roughness: 0.22, metalness: 1, envMap: G.envTex, envMapIntensity: 1.25, emissive: lin(0x3a2600), emissiveIntensity: 0.25 }));
    const zUnder = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xc9c2b4), roughness: 0.7, metalness: 0, envMap: G.envTex, envMapIntensity: 0.3 }));
    const zColumn = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xf4f0e8), roughness: 0.45, metalness: 0, envMap: G.envTex, envMapIntensity: 0.4 }));
    const zCloud = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xffffff), roughness: 1, metalness: 0, emissive: lin(0x9aa3bd), emissiveIntensity: 0.35 }));
    const zBump = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xbfe8ff), roughness: 0.2, metalness: 0, emissive: lin(0x4fc3ff), emissiveIntensity: 1.1, envMap: G.envTex }));
    const zGate = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xc9a24a), roughness: 0.3, metalness: 0.8, envMap: G.envTex, transparent: true, opacity: 1 }));
    // «Спиральные башни»: синій граніт, темний низ, червоні кілочки, світні жовті краї фінішу
    const twMarble = lazy(() => new THREE.MeshStandardMaterial({ color: 0xffffff, map: G.twGranite || (G.twGranite = graniteTexture()), roughness: 0.32, metalness: 0.05, envMap: G.envTex, envMapIntensity: 0.6 }));
    const twMarblePlain = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x5576b8), roughness: 0.34, metalness: 0.05, envMap: G.envTex, envMapIntensity: 0.6 }));
    const twUnder = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x1c2754), roughness: 0.6, metalness: 0.05, envMap: G.envTex, envMapIntensity: 0.35 }));
    const twGlass = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xdff0ff), roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMap: G.envTex, envMapIntensity: 0.9 }));
    const twRed = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xe3172a), roughness: 0.3, metalness: 0.1, emissive: lin(0x8a0612), emissiveIntensity: 0.6, envMap: G.envTex, envMapIntensity: 0.7 }));
    const twTower = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x2f4282), roughness: 0.45, metalness: 0.1, envMap: G.envTex, envMapIntensity: 0.5 }));
    const twGate = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x3f62aa), roughness: 0.3, metalness: 0.1, envMap: G.envTex, transparent: true, opacity: 1 }));
    // «Спиральные башни» v2: емаль усередині, синій лак зовні, перламутрова кромка, золото, скло
    const own = G.trackTex || (G.trackTex = {}), tex = (k, f) => own[k] || (own[k] = f());
    // колір-множник приглушує емаль: на сонці світла підлога ставала яскравішою за поріг світіння й «горіла» білим
    const tsInner = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xc4cddd), map: tex('enamel', tsEnamelTexture), roughness: 0.5, metalness: 0.0, envMap: G.envTex, envMapIntensity: 0.3 }));
    const tsOuter = lazy(() => new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex('lacquer', tsLacquerTexture), roughness: 0.24, metalness: 0.35, envMap: G.envTex, envMapIntensity: 1.0 }));
    const tsLip = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xd9e2f0), roughness: 0.3, metalness: 0.1, envMap: G.envTex, envMapIntensity: 0.6 }));
    const tsGlass = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xe4f3ff), roughness: 0.04, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMap: G.envTex, envMapIntensity: 1.0 }));
    const tsGold = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xffcf5a), roughness: 0.22, metalness: 1, envMap: G.envTex, envMapIntensity: 1.3, emissive: lin(0x3a2600), emissiveIntensity: 0.22 }));
    const tsColumn = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xcdd6e6), map: tex('column', tsColumnTexture), roughness: 0.4, metalness: 0.05, envMap: G.envTex, envMapIntensity: 0.4 }));
    const tsPylon = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xd9e2f0), roughness: 0.4, metalness: 0.05, envMap: G.envTex, envMapIntensity: 0.4 }));
    const tsBowl = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xa9bedf), roughness: 0.45, metalness: 0.0, envMap: G.envTex, envMapIntensity: 0.3 }));
    const tsFinish = lazy(() => new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex('finish', tsFinishTexture), roughness: 0.35, metalness: 0.05, envMap: G.envTex, envMapIntensity: 0.5 }));
    // «Зима»: темний бірюзовий лід, графіт зовні, засніжені кромки, крижані шипи, золоті лінії
    const wnIce = lazy(() => new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex('ice', wnIceTexture), roughness: 0.2, metalness: 0.25, envMap: G.envTex, envMapIntensity: 0.75 }));
    const wnOut = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x0b2a33), roughness: 0.32, metalness: 0.45, envMap: G.envTex, envMapIntensity: 0.8 }));
    const wnLip = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xd6e0e7), roughness: 0.8, metalness: 0, envMap: G.envTex, envMapIntensity: 0.25 }));
    const wnSnow = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xdbe4ea), roughness: 0.92, metalness: 0, envMap: G.envTex, envMapIntensity: 0.15 }));
    // дно фініш-боксу: на гладкому льоду сонце давало білу пляму на пів підлоги — кульки в ній губились; тут лід матовіший
    const wnFloor = lazy(() => { const m = wnIce().clone(); m.roughness = 0.95; m.metalness = 0; m.color.setScalar(0.62); m.envMapIntensity = 0.25; return m; });
    const wnWall = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xd0d8de), map: tex('knit', wnKnitTexture), roughness: 0.7, metalness: 0, envMap: G.envTex, envMapIntensity: 0.2 }));
    const wnGlass = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0xe6f6ff), roughness: 0.04, metalness: 0, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMap: G.envTex, envMapIntensity: 1.0 }));
    const wnCrystal = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x1f8a9a), roughness: 0.1, metalness: 0.25, flatShading: true, emissive: lin(0x0b4b56), emissiveIntensity: 0.3, envMap: G.envTex, envMapIntensity: 1.3 }));
    const wnPost = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x25b4c0), roughness: 0.22, metalness: 0.15, emissive: lin(0x0b5058), emissiveIntensity: 0.4, envMap: G.envTex, envMapIntensity: 0.9 }));
    const wnGate = lazy(() => new THREE.MeshStandardMaterial({ color: lin(0x0f4a55), roughness: 0.3, metalness: 0.2, envMap: G.envTex, transparent: true, opacity: 1 }));
    const pick = (name, old) => {
      if (/^WN_Ice/.test(name)) return wnIce();
      if (/^WN_Out/.test(name)) return wnOut();
      if (/^WN_Lip/.test(name)) return wnLip();
      if (/^WN_Snow/.test(name)) return wnSnow();
      if (/^WN_Wall/.test(name)) return wnWall();
      if (/^WN_Glass/.test(name)) return wnGlass();
      if (/^WN_Gold/.test(name)) return neon(0xffc21f);
      if (/^WN_Crystal/.test(name)) return wnCrystal();
      if (/^WN_Post/.test(name)) return wnPost();
      if (/^WN_Gate/.test(name)) return wnGate();
      if (/^TS_Inner/.test(name)) return tsInner();
      if (/^TS_Outer/.test(name)) return tsOuter();
      if (/^TS_GlassLip/.test(name)) return neon(0xcfe9ff, 1.15);   // кромка скла на вежах: на денному небі сильніше світіння заливало кадр білим
      if (/^TS_Lip/.test(name)) return tsLip();
      if (/^TS_Glass/.test(name)) return tsGlass();
      if (/^TS_Gold/.test(name)) return tsGold();
      if (/^TS_Column/.test(name)) return tsColumn();
      if (/^TS_Pylon/.test(name)) return tsPylon();
      if (/^TS_Bowl/.test(name)) return tsBowl();
      if (/^TS_Finish/.test(name)) return tsFinish();
      if (/^TW_Marble/.test(name)) return twMarble();
      if (/^TW_Under/.test(name)) return twUnder();
      if (/^TW_Glass/.test(name)) return twGlass();
      if (/^TW_Red/.test(name)) return twRed();
      if (/^TW_Yellow/.test(name)) return neon(0xffd21f);
      if (/^TW_Rim/.test(name)) return neon(0xcfe9ff);
      if (/^TW_Tower/.test(name)) return twTower();
      if (/^TW_Gate/.test(name)) return twGate();
      if (/^ZS_Marble/.test(name)) return zMarble();
      if (/^ZS_Glass/.test(name)) return zGlass();
      if (/^ZS_Gold/.test(name)) return zGold();
      if (/^ZS_Under/.test(name)) return zUnder();
      if (/^ZS_Column/.test(name)) return zColumn();
      if (/^ZS_Cloud/.test(name)) return zCloud();
      if (/^ZS_Bumper/.test(name)) return zBump();
      if (/^ZS_Gate/.test(name)) return zGate();
      if (/Glass/.test(name)) return glass();
      if (/NeonCyan/.test(name)) return neon(0x2fe8ff);
      if (/NeonPink/.test(name)) return neon(0xff2fae);
      if (/NeonGold/.test(name)) return neon(0xffa52a);
      if (/Floor/.test(name)) return floor();
      if (/Under/.test(name)) return under();
      if (/Tower/.test(name)) return tower();
      if (/Gate/.test(name)) return gateM();
      return old;
    };
    let gate = null;
    root.traverse(o => {
      if (!o.isMesh) return;
      if (Array.isArray(o.material)) o.material = o.material.map(m => pick(m.name, m)); else o.material = pick(o.material.name, o.material);
      if (!o.geometry.attributes.uv) { const a = (Array.isArray(o.material) ? o.material : [o.material]).map(m => floor.is(m) ? floorPlain() : zMarble.is(m) ? zMarblePlain() : twMarble.is(m) ? twMarblePlain() : m); o.material = a.length === 1 ? a[0] : a; }
      if (/^WN_IslandTop/.test(o.name)) { const a = (Array.isArray(o.material) ? o.material : [o.material]).map(m => wnIce.is(m) ? wnFloor() : m); o.material = a.length === 1 ? a[0] : a; }
      if (/Pegs/.test(o.name)) { const a = (Array.isArray(o.material) ? o.material : [o.material]).map(m => tower.is(m) ? chrome() : m); o.material = a.length === 1 ? a[0] : a; }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const isGlass = mats.every(m => glass.is(m) || zGlass.is(m) || twGlass.is(m) || tsGlass.is(m) || wnGlass.is(m)), isNeon = mats.every(m => m.isMeshBasicMaterial);
      if (mats.every(m => zCloud.is(m))) { o.castShadow = false; o.receiveShadow = false; return; }
      o.castShadow = !isGlass && !isNeon; o.receiveShadow = !isNeon;
      if (isGlass) o.renderOrder = 5;
      // ворота зникають на старті (прозорість) — свій матеріал, щоб не зникало все, що має такий самий (чаша тощо)
      if (/GATE/.test(o.name)) { gate = o; o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone(); }
    });
    if (M.map.pegsMove) root.traverse(o => { if (o.isMesh && /Pegs/.test(o.name)) o.visible = false; });
    // хмарні бампери: у кожного свій матеріал — спалахує при ударі
    const bumpers = [];
    root.traverse(o => { const mm = o.isMesh && /ZS_Bumper_(\d+)/.exec(o.name); if (!mm) return;
      const k = +mm[1]; const mats = (Array.isArray(o.material) ? o.material : [o.material]).map(m => zBump.is(m) ? zBump().clone() : m);
      o.material = mats.length === 1 ? mats[0] : mats; const bm = mats.find(m => m.emissive && m.emissiveIntensity === 1.1); if (bm) bumpers[k] = bm; });
    if (gate) gate.userData.y0 = gate.position.y;
    return { root, gate, bumpers, red: twRed, steel: chrome };
  }
  function placeClouds(M) {
    // море хмар під трасою — лише в денній темі
    const day = isDay(MAPS[mapId].theme), wint = MAPS[mapId].theme === 'winter';
    if (day && !G.cloudSea) {
      const tex = cloudSeaTexture();
      G.cloudTex = { sky: tex, winter: null };
      G.cloudSea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshBasicMaterial({ map: tex, fog: true }));
      G.cloudSea.rotation.x = -Math.PI / 2; G.cloudSea.renderOrder = -1; G.scene.add(G.cloudSea);
    }
    if (G.cloudSea) {
      G.cloudSea.visible = day;
      if (wint && !G.cloudTex.winter) G.cloudTex.winter = cloudSeaTexture(true);
      if (day) { G.cloudSea.material.map = wint ? G.cloudTex.winter : G.cloudTex.sky; G.cloudSea.material.needsUpdate = true; }
      if (day) { const m = M.map; let y0 = 1e9, cx = 0, cz = 0; for (let i = 0; i < m.n; i++) { y0 = Math.min(y0, m.fp[i * 3 + 1]); cx += m.fp[i * 3]; cz += m.fp[i * 3 + 2]; }
        G.cloudSea.position.set(cx / m.n, y0 - 45, cz / m.n); }
    }
  }
  // рухомі кілки: корпус «виростає» з підлоги (масштаб по осі), неонова кришка тьмяніє, коли кілок схований
  // бусти: неонова смуга на підлозі з шевронами, що біжать уперед (текстура зсувається щокадру)
  function chevronTex() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = '#fff'; g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(22, 92); g.lineTo(64, 44); g.lineTo(106, 92); g.stroke();
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  }
  function buildBoosts(map) {
    if (G.boosts) G.boosts.forEach(b => G.scene.remove(b));
    G.boosts = []; G.boostTex = null;
    if (!map.boost || !map.boost.length) return;
    const tex = chevronTex(); G.boostTex = tex;
    // нітро: на світлій трасі (денна тема) — помаранчеве без адитивного змішування (на світлому мармурі воно перепалювалось у біле)
    const day = MAPS[mapId] && isDay(MAPS[mapId].theme), wint = MAPS[mapId] && MAPS[mapId].theme === 'winter';
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: wint ? lin(0xffb000).multiplyScalar(1.5) : day ? lin(0xff5a00) : lin(0x2fe8ff).multiplyScalar(2.2), transparent: true, blending: day ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    for (const r of map.boost) {
      const pos = [], uv = [], idx = [];
      for (let i = r[0], k = 0; i <= r[1]; i++, k++) {
        const o = i * 3, half = Math.max(0.6, (map.W[i] - map.Rf[i]) * 0.9);
        for (const sd of [-1, 1]) {
          pos.push(map.fp[o] + map.fu[o] * 0.04 + map.fr[o] * half * sd, map.fp[o + 1] + map.fu[o + 1] * 0.04 + map.fr[o + 1] * half * sd, map.fp[o + 2] + map.fu[o + 2] * 0.04 + map.fr[o + 2] * half * sd);
          uv.push(sd < 0 ? 0 : 1, k * map.ds / 2.2);
        }
        if (k) { const a = (k - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 3; mesh.frustumCulled = false;
      G.scene.add(mesh); G.boosts.push(mesh);
    }
  }
  // обертова балка з арками знизу (той самий обрис, що й у фізиці: зубці до підлоги + балка над арками)
  function buildSpinners(map, mat) {
    if (G.spinners) G.spinners.forEach(o => G.scene.remove(o.g));
    G.spinners = [];
    for (const p of map.spinners || []) {
      const sh = new THREE.Shape(), A = p.arm, top = p.hb[1], arch = p.hb[0];
      const T = p.teeth.slice().sort((a, b) => a[0] - b[0]);
      sh.moveTo(-A, 0); sh.lineTo(-A, top); sh.lineTo(A, top); sh.lineTo(A, 0);
      // низ справа наліво: зубці стоять на підлозі, між ними — арки висотою до низу балки
      for (let k = T.length - 1; k >= 0; k--) {
        const t = T[k]; sh.lineTo(t[0] + t[1], 0); sh.lineTo(t[0] - t[1], 0);
        if (k > 0) {
          const x1 = t[0] - t[1], x0 = T[k - 1][0] + T[k - 1][1], rr = (x1 - x0) / 2, cx = (x0 + x1) / 2, yb = Math.max(0.05, arch - rr);
          sh.lineTo(x1, yb); sh.absarc(cx, yb, rr, 0, Math.PI, false); sh.lineTo(x0, 0);
        }
      }
      sh.lineTo(-A, 0);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 2 * p.th, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10 });
      geo.translate(0, 0, -p.th);
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
      // вісь-тримач у центрі
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, top + 0.5, 16), mat); hub.position.set(0, (top + 0.5) / 2 - 0.1, 0); m.add(hub);
      G.scene.add(m); G.spinners.push({ g: m, p });
    }
  }
  const _sq = { x: null, y: null, z: null, m: null };
  function updateSpinners(alpha) {
    if (!G.spinners || !G.spinners.length || !S) return;
    if (!_sq.m) { _sq.x = new THREE.Vector3(); _sq.y = new THREE.Vector3(); _sq.z = new THREE.Vector3(); _sq.m = new THREE.Matrix4(); }
    const t = S.subT - (1 - alpha) * MB2Core.DT;
    for (const o of G.spinners) {
      const p = o.p, th = p.ph + (S.spinW ? S.spinW[G.spinners.indexOf(o)] : p.w) * t, c = Math.cos(th), sn = Math.sin(th);
      _sq.x.set(p.e1[0] * c + p.e2[0] * sn, p.e1[1] * c + p.e2[1] * sn, p.e1[2] * c + p.e2[2] * sn);
      _sq.y.set(p.u[0], p.u[1], p.u[2]);
      _sq.z.crossVectors(_sq.x, _sq.y);
      _sq.m.makeBasis(_sq.x, _sq.y, _sq.z); o.g.quaternion.setFromRotationMatrix(_sq.m); o.g.position.set(p.c[0], p.c[1], p.c[2]);
    }
  }
  function removePegs() { if (G.pegBody) { G.scene.remove(G.pegBody); G.scene.remove(G.pegCap); G.pegBody = G.pegCap = null; } }
  function buildPegs(map, chrome, capCol) {
    removePegs();
    const P = map.pegs; if (!P.length) return;
    const r = P[0].r;
    const bg = new THREE.CylinderGeometry(r, r, 1, 16); bg.translate(0, 0.5, 0);
    const cg = new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.16, 16);
    const body = new THREE.InstancedMesh(bg, chrome, P.length), cap = new THREE.InstancedMesh(cg, new THREE.MeshBasicMaterial({ color: lin(capCol || 0xff2fae).multiplyScalar(1.9), toneMapped: false, fog: false }), P.length);
    body.castShadow = true; body.receiveShadow = true; body.instanceMatrix.setUsage(THREE.DynamicDrawUsage); cap.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    body.frustumCulled = cap.frustumCulled = false;
    const up = new THREE.Vector3(0, 1, 0);
    G.pegQ = P.map(p => new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(p.ax, p.ay, p.az)));
    G.pegOff = new Float32Array(P.length);
    for (let q = 0; q < P.length; q++) cap.setColorAt(q, new THREE.Color(1, 1, 1));
    G.scene.add(body); G.scene.add(cap); G.pegBody = body; G.pegCap = cap;
  }
  const _pv = { p: null, s: null, m: null, c: null };
  function updatePegs(alpha) {
    if (!G.pegBody || !S) return;
    if (!_pv.p) { _pv.p = new THREE.Vector3(); _pv.s = new THREE.Vector3(); _pv.m = new THREE.Matrix4(); _pv.c = new THREE.Color(); }
    const P = S.map.pegs, off = G.pegOff;
    MB2Core.pegsAt(S, S.subT - (1 - alpha) * MB2Core.DT, off);
    for (let q = 0; q < P.length; q++) {
      const p = P[q], vis = Math.max(0.001, 2 * p.h + off[q] + 0.06);
      // основа — трохи під підлогою; корпус росте вгору на vis
      _pv.p.set(p.x - p.ax * (p.h + 0.06), p.y - p.ay * (p.h + 0.06), p.z - p.az * (p.h + 0.06));
      _pv.m.compose(_pv.p, G.pegQ[q], _pv.s.set(1, vis, 1)); G.pegBody.setMatrixAt(q, _pv.m);
      _pv.p.set(_pv.p.x + p.ax * vis, _pv.p.y + p.ay * vis, _pv.p.z + p.az * vis);
      _pv.m.compose(_pv.p, G.pegQ[q], _pv.s.set(1, 1, 1)); G.pegCap.setMatrixAt(q, _pv.m);
      const lv = 1 + off[q] / (2 * p.h + 0.08);   // 1 — піднятий, 0 — схований
      G.pegCap.setColorAt(q, _pv.c.setScalar(0.18 + 0.82 * lv));
    }
    G.pegBody.instanceMatrix.needsUpdate = true; G.pegCap.instanceMatrix.needsUpdate = true; G.pegCap.instanceColor.needsUpdate = true;
  }
  function resetGate() { const g = G.gate; if (!g) return; g.visible = true; g.position.y = g.userData.y0; g.material.opacity = 1; }

  // ── гонка ──
  let ST = null;   // стан відображення поточної гонки
  function newRace(order, M) {
    const N = order.length;
    // тіньовий бан: заблоковані їдуть разом з усіма, але не перелітають трамплін і виграти не можуть
    const noWin = []; if (typeof isBlacklisted === 'function') order.forEach((n, i) => { if (isBlacklisted(n)) noWin.push(i); });
    S = MB2Core.createSim(order, M.map, null, { noWin });
    ensureBalls(N);
    const col = new THREE.Color();
    for (let i = 0; i < G.cap; i++) {
      col.setHSL(((i * 137.508) % 360) / 360, 0.85, i % 3 === 0 ? 0.6 : 0.52).convertSRGBToLinear();
      G.balls.setColorAt(i, col);
    }
    G.balls.instanceColor.needsUpdate = true;
    G.balls.count = N;
    ST = {
      M, N, phase: 'intro', t: 0, px0: new Float32Array(N), py0: new Float32Array(N), pz0: new Float32Array(N),
      q: new Float32Array(N * 4), q0: new Float32Array(N * 4), rx: new Float32Array(N), ry: new Float32Array(N), rz: new Float32Array(N), ranking: [], boardAcc: 1, feedSeen: 0, feed: [], winShown: false, endShown: false, bigTxt: '',
      colors: Array.from({ length: N }, (_, i) => 'hsl(' + Math.round((i * 137.508) % 360) + ',78%,60%)'),
      gaps: gapCenters(M.map), finFocus: 0, winI: null,
      bbox: trackBox(M.map),
    };
    for (let i = 0; i < N; i++) { ST.q[i * 4 + 3] = 1; const a = Math.random() * 6.28; ST.q[i * 4 + 1] = Math.sin(a); ST.q[i * 4 + 3] = Math.cos(a); }
    copyPrev(); ST.q0.set(ST.q);
    winnerName = null; announced = false; if (annTimer) { clearTimeout(annTimer); annTimer = 0; }
    S.onWinner = i => {
      winnerName = S.nicks[i]; ST.winI = i; ST.finFocus = 3.2;
      annTimer = setTimeout(announce, 1600);
    };
    Object.assign(G.cam, { init: false, mode: null, modeT: 0, si: 0, subj: -1, subjT: 0, spInit: false, cut: false });
    dom.board.innerHTML = ''; dom.rows = []; dom.feed.innerHTML = ''; dom.win.classList.remove('on'); dom.end.classList.remove('on');
    dom.cd.style.display = 'none'; dom.name.textContent = MAPS[mapId].name;
    dom.alive.textContent = N + '/' + N; dom.time.textContent = '00:00.0'; makeTags(order);
  }
  function trackBox(m) {
    const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = 0; i < m.n * 3; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], m.fp[i + k]); b[k + 3] = Math.max(b[k + 3], m.fp[i + k]); }
    b[4] = Math.max(b[4], m.box.c[1] + m.box.h);
    return b;
  }
  function gapCenters(m) {
    const out = []; let a = -1;
    for (let i = 0; i < m.n; i++) { if (m.open[i] && a < 0) a = i; if (!m.open[i] && a >= 0) { out.push([a, i, (a + i) >> 1]); a = -1; } }
    return out;
  }
  function copyPrev() { ST.px0.set(S.px); ST.py0.set(S.py); ST.pz0.set(S.pz); }
  function announce() {
    annTimer = 0;
    if (announced || !winnerName) return;
    announced = true;
    dom.winN.textContent = winnerName; dom.win.classList.add('on');
    setTimeout(() => dom && dom.win.classList.remove('on'), 5200);
    if (typeof addWinner === 'function') addWinner(winnerName);
  }

  // фізичний крок + кочення
  function physStep() {
    copyPrev(); ST.q0.set(ST.q);
    MB2Core.step(S);
    const q = ST.q, dt = MB2Core.DT, R = MB2Core.R;
    for (let i = 0; i < S.N; i++) {
      if (!S.alive[i] || S.fin[i] === 2) continue;
      const wx = S.vz[i] / R, wz = -S.vx[i] / R, w = Math.hypot(wx, wz);
      if (w < 1e-3) continue;
      const ang = w * dt * 0.5, s = Math.sin(ang) / w, ax = wx * s, az = wz * s, aw = Math.cos(ang);
      const o = i * 4, x = q[o], y = q[o + 1], z = q[o + 2], ww = q[o + 3];
      // dq * q, dq = (ax, 0, az, aw)
      q[o] = aw * x + ax * ww + 0 * z - az * y;
      q[o + 1] = aw * y - ax * z + 0 * ww + az * x;
      q[o + 2] = aw * z + ax * y - 0 * x + az * ww;
      q[o + 3] = aw * ww - ax * x - 0 * y - az * z;
      const n = Math.hypot(q[o], q[o + 1], q[o + 2], q[o + 3]); q[o] /= n; q[o + 1] /= n; q[o + 2] /= n; q[o + 3] /= n;
    }
  }

  // запис матриць інстансів
  function writeInstances(alpha) {
    const a = G.balls.instanceMatrix.array, q = ST.q, N = S.N;
    for (let i = 0; i < N; i++) {
      let x, y, z, sc = 1;
      if (!S.alive[i]) {
        // вибулий падає далі ще 2 с і зникає
        const t = S.raceT - S.elimT[i];
        if (t > 2) sc = 0;
        x = S.px[i] + S.vx[i] * t; y = S.py[i] + S.vy[i] * t - 7.5 * t * t; z = S.pz[i] + S.vz[i] * t;
      } else {
        x = ST.px0[i] + (S.px[i] - ST.px0[i]) * alpha; y = ST.py0[i] + (S.py[i] - ST.py0[i]) * alpha; z = ST.pz0[i] + (S.pz[i] - ST.pz0[i]) * alpha;
        if (S.fin[i] === 2) sc = 0;
        else if (S.fin[i] === 1) { const t = S.raceT - S.finT[i]; if (t > 3.5) sc = Math.max(0, (4 - t) / 0.5); }
      }
      ST.rx[i] = x; ST.ry[i] = y; ST.rz[i] = z;
      const o = i * 16;
      if (sc <= 0) { a.fill(0, o, o + 16); continue; }
      // обертання теж інтерполюємо (nlerp між кроками фізики), інакше візерунок «стрибає» на 144 Гц
      const j = i * 4, q0 = ST.q0, sg = (q0[j] * q[j] + q0[j + 1] * q[j + 1] + q0[j + 2] * q[j + 2] + q0[j + 3] * q[j + 3]) < 0 ? -1 : 1;
      let qx = q0[j] + (q[j] * sg - q0[j]) * alpha, qy = q0[j + 1] + (q[j + 1] * sg - q0[j + 1]) * alpha,
        qz = q0[j + 2] + (q[j + 2] * sg - q0[j + 2]) * alpha, qw = q0[j + 3] + (q[j + 3] * sg - q0[j + 3]) * alpha;
      const ql = 1 / Math.hypot(qx, qy, qz, qw); qx *= ql; qy *= ql; qz *= ql; qw *= ql;
      const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz, xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
      a[o] = (1 - (yy + zz)) * sc; a[o + 1] = (xy + wz) * sc; a[o + 2] = (xz - wy) * sc; a[o + 3] = 0;
      a[o + 4] = (xy - wz) * sc; a[o + 5] = (1 - (xx + zz)) * sc; a[o + 6] = (yz + wx) * sc; a[o + 7] = 0;
      a[o + 8] = (xz + wy) * sc; a[o + 9] = (yz - wx) * sc; a[o + 10] = (1 - (xx + yy)) * sc; a[o + 11] = 0;
      a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
    }
    G.balls.instanceMatrix.needsUpdate = true;
  }

  // ── рейтинг, HUD, лідерборд, кілфід ──
  function rankNow() {
    const out = S.finishOrder.slice(), rest = [];
    for (let i = 0; i < S.N; i++) if (S.alive[i] && !S.fin[i]) rest.push(i);
    rest.sort((a, b) => S.prog[b] - S.prog[a]);
    ST.ranking = out.concat(rest); ST.racing = rest;
  }
  function fmtT(t) { const m = Math.floor(t / 60), s = t - m * 60; return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function hud(dt) {
    dom.time.textContent = fmtT(S.raceT);
    let left = 0; for (let i = 0; i < S.N; i++) if (S.alive[i] && !S.fin[i]) left++;
    dom.alive.textContent = left + '/' + S.N;
    if (S.firstFinishT != null && !S.done) { dom.cd.style.display = ''; dom.cd.textContent = Math.max(0, Math.ceil(60 - (S.raceT - S.firstFinishT))); }
    else dom.cd.style.display = 'none';
    ST.boardAcc += dt;
    if (ST.boardAcc >= 0.25) { ST.boardAcc = 0; rankNow(); board(); }
    // кілфід
    while (ST.feedSeen < S.eliminated.length) {
      const i = S.eliminated[ST.feedSeen++];
      const el = document.createElement('div'); el.className = 'mb2-kill';
      el.innerHTML = '<i style="background:' + ST.colors[i] + '"></i><b>' + esc(S.nicks[i]) + '</b><span>' + esc(S.cause[i]) + '</span>';
      dom.feed.prepend(el); ST.feed.push({ el, t: 0 });
      while (dom.feed.children.length > 5) { dom.feed.lastChild.remove(); }
    }
    for (const f of ST.feed) { f.t += dt; if (f.t > 4.5 && !f.gone) { f.gone = true; f.el.classList.add('out'); setTimeout(() => f.el.remove(), 400); } }
    ST.feed = ST.feed.filter(f => f.t < 6);
  }
  function board() {
    const top = ST.ranking.slice(0, 10), lead = top.length ? top[0] : -1;
    while (dom.rows.length < top.length) { const r = document.createElement('div'); r.className = 'mb2-row'; r.innerHTML = '<span class="mb2-pos"></span><i></i><b></b><span class="mb2-gap"></span>'; dom.board.appendChild(r); dom.rows.push(r); }
    for (let k = 0; k < dom.rows.length; k++) {
      const r = dom.rows[k], i = top[k];
      if (i == null) { r.style.display = 'none'; continue; }
      r.style.display = '';
      if (r._i !== i) { r._i = i; r.children[1].style.background = ST.colors[i]; r.children[2].textContent = S.nicks[i]; r.children[0].textContent = k + 1; r.classList.toggle('gold', k === 0); }
      else r.children[0].textContent = k + 1;
      let gap = '';
      if (S.fin[i]) gap = fmtT(S.finT[i]);
      else if (k > 0 && !S.fin[lead]) gap = '−' + Math.max(0, S.prog[lead] - S.prog[i]).toFixed(0) + ' м';
      else if (k === 0) gap = Math.min(100, Math.max(0, S.prog[i] / S.map.len * 100)).toFixed(0) + '%';
      else gap = Math.max(0, S.map.len - S.prog[i]).toFixed(0) + ' м';
      r.children[3].textContent = gap;
    }
  }
  // ── ніки над кульками: усі написи один раз малюємо в спільну картинку, а щокадру відеокарта ставить їх на місця одним викликом.
  // Раніше кожен нік щокадру обводився наново — це коштувало більше, ніж уся решта гри разом ──
  function tagLayer() {
    if (G.tags) return G.tags;
    const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]); geo.instanceCount = 0;
    const px = new THREE.DataTexture(new Uint8Array(4), 1, 1); px.needsUpdate = true;
    const mat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { atlas: { value: px }, size: { value: new THREE.Vector2(1, 1) }, view: { value: new THREE.Vector2(1, 1) }, near: { value: 20 } },
      // далекі плавно дрібнішають і тьмянішають: здалеку натовп не зливається в суцільну білу кашу, а ближні читаються
      vertexShader: `attribute vec3 at; attribute vec4 rect; uniform vec2 size, view; uniform float near; varying vec2 uvT; varying float al;
        void main() { vec4 c = projectionMatrix * viewMatrix * vec4(at, 1.0); float k = clamp(near / max(distance(cameraPosition, at), 0.01), 0.6, 1.0);
          al = 0.5 + 0.5 * (k - 0.6) / 0.4; uvT = vec2(rect.x + (position.x + 0.5) * rect.z, rect.y + (1.0 - position.y) * rect.w) / size;
          vec2 p = vec2(position.x * rect.z, position.y * rect.w - 3.0) * k * 2.0 / view;
          gl_Position = c.w < 0.3 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(c.xy / c.w + p, 0.0, 1.0); }`,
      fragmentShader: 'uniform sampler2D atlas; varying vec2 uvT; varying float al; void main() { gl_FragColor = texture2D(atlas, uvT) * al; }' });
    const mesh = new THREE.Mesh(geo, mat), scene = new THREE.Scene(); mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh);
    return (G.tags = { geo, mat, mesh, scene, tex: null, rects: null, at: null });
  }
  function makeTags(nicks) {
    const T = tagLayer(), n = nicks.length, W = 2048, H = 22, R = new Float32Array(n * 4), cv = document.createElement('canvas'), c = cv.getContext('2d'), font = '700 12px Manrope, Inter, sans-serif';
    let q = Math.min(2, Math.max(1, G.renderer.getPixelRatio()) * 1.5);   // запас чіткості
    const lay = () => { let x = 0, y = 0; c.font = font; for (let i = 0; i < n; i++) { const w = Math.min(W / q - 1, Math.ceil(c.measureText(nicks[i]).width) + 8); if (x + w > W / q) { x = 0; y += H; } R.set([x, y, w, H], i * 4); x += w; } return y + H; };
    let h = lay(); if (h * q > 4096) { q = 1; h = lay(); }
    cv.width = W; cv.height = Math.ceil(h * q); c.scale(q, q);
    c.textAlign = 'center'; c.textBaseline = 'bottom'; c.lineJoin = 'round'; c.font = font; c.lineWidth = 3.2; c.strokeStyle = 'rgba(6,8,18,.9)'; c.fillStyle = '#ffffff';
    for (let i = 0; i < n; i++) { const mx = R[i * 4] + R[i * 4 + 2] / 2, my = R[i * 4 + 1] + H - 3; c.strokeText(nicks[i], mx, my); c.fillText(nicks[i], mx, my); }
    if (T.tex) T.tex.dispose(); const t = T.tex = new THREE.CanvasTexture(cv); t.flipY = false; t.premultiplyAlpha = true; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
    T.mat.uniforms.atlas.value = t; T.mat.uniforms.size.value.set(W / q, cv.height / q);
    T.geo.dispose(); T.rects = R; T.geo.setAttribute('at', T.at = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); T.geo.setAttribute('rect', T.rect = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); T.at.usage = T.rect.usage = THREE.DynamicDrawUsage; T.geo.instanceCount = 0; T.geo._maxInstanceCount = undefined;
  }
  // намалювати сцену, а поверх — ніки
  function draw() {
    if (G.composer) G.composer.render(); else G.renderer.render(G.scene, G.camera);
    const T = G.tags; if (!T || !T.mesh.visible || !T.geo.instanceCount) return;
    const r = G.renderer, ac = r.autoClear; r.setRenderTarget(null); r.autoClear = false; r.render(T.scene, G.camera); r.autoClear = ac;
  }
  // мітки з ніками над топ-10
  const pv = () => (G.v3);
  function labels() {
    const w = G.w, h = G.h, cam = G.camera, v = pv();
    // матриці камери оновлює лише render() — а мітки малюємо ДО нього; без цього ніки відставали на кадр
    // і на камері, «прилиплій» до кульки, смикались
    cam.updateMatrixWorld();
    // «вгору» беремо від камери, а не від світу: коли вона дивиться згори, нік лишається над кулькою, а не лягає на неї
    const ce = cam.matrixWorld.elements, ux = ce[4], uy = ce[5], uz = ce[6];
    // у рамці — лише перший у гонці (золота рамка й місце); усі інші — білі ніки на канвасі нижче
    // щойно хтось переміг — рамка лишається на ньому, поки він котиться у фініші
    const won = ST.winI != null && S.fin[ST.winI] === 1, boxed = won ? ST.winI : ST.racing && ST.racing.length ? ST.racing[0] : -1, list = boxed < 0 ? [] : [boxed];
    for (let k = 0; k < LABELS; k++) {
      const L = dom.lab[k], i = list[k];
      if (i == null || ST.phase === 'intro') { if (L.on) { L.el.style.display = 'none'; L.on = false; } continue; }
      v.set(ST.rx[i] + ux * 1.05, ST.ry[i] + uy * 1.05, ST.rz[i] + uz * 1.05);
      const d = v.distanceTo(cam.position);
      v.project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { if (L.on) { L.el.style.display = 'none'; L.on = false; } continue; }
      if (!L.on) { L.el.style.display = 'block'; L.on = true; }
      const txt = (won ? 1 : k + 1 + S.finishOrder.length) + ' ' + S.nicks[i];
      if (L.txt !== txt) { L.txt = txt; L.el.textContent = txt; L.el.style.borderColor = ST.colors[i]; L.el.classList.toggle('gold', k === 0); }
      L.el.style.transform = 'translate(' + ((v.x * 0.5 + 0.5) * w).toFixed(1) + 'px,' + ((-v.y * 0.5 + 0.5) * h).toFixed(1) + 'px) translate(-50%,-100%)';
    }
    // кожна кулька — свій нік над нею, без пріоритетів і без приховування (відбір «ближчі першими» перемикав ніки щокадру — мерехтіло)
    const T = G.tags, at = T.at.array, rc = T.rect.array, R = T.rects; let n = 0;
    if (T.mesh.visible = ST.phase !== 'intro' && !fly.hideNames) for (let i = 0; i < S.N; i++) {
      if (!S.alive[i] || S.fin[i] || i === boxed) continue;
      const a = n * 3, r = n * 4, q = i * 4; at[a] = ST.rx[i] + ux * 0.88; at[a + 1] = ST.ry[i] + uy * 0.88; at[a + 2] = ST.rz[i] + uz * 0.88; rc[r] = R[q]; rc[r + 1] = R[q + 1]; rc[r + 2] = R[q + 2]; rc[r + 3] = R[q + 3]; n++;
    }
    T.geo.instanceCount = n; T.at.needsUpdate = T.rect.needsUpdate = true;
    T.mat.uniforms.view.value.set(w, h); T.mat.uniforms.near.value = Math.max(20, (orb.on ? orb.dist : 11) * 1.7);
  }

  // ── режисер камери ──
  // План обирається з «гістерезисом» (мінімум 2.5 с до наступної склейки), обʼєкт зйомки
  // тримається щонайменше 2.5 с, а позиція кульки й напрям траси для камери згладжені —
  // інакше кадр смикається на кожній зміні лідера і на кожній рамці траси.
  // як у Marbles on Stream: один безперервний план без склейок — камера позаду лідера, низько й близько,
  // дивиться туди, куди котиться кулька (напрям — згладжена швидкість), і плавно повертає на віражах
  const SHOTS = ['follow'];
  const HOLD = 1.5;
  // рамка траси в дробовій позиції (між сусідніми рамками — лінійно)
  // lo/hi — межі шляху (на трасі з розвилками рамки сусідніх шляхів лежать підряд у масиві)
  function frameLerp(sIdx, out, lo, hi) {
    const m = S.map, n = m.n; lo = lo || 0; hi = hi == null ? n - 1 : hi; sIdx = Math.max(lo, Math.min(hi, sIdx));
    const i0 = Math.max(lo, Math.min(Math.max(lo, hi - 1), Math.floor(sIdx))), i1 = Math.min(hi, i0 + 1), t = Math.max(0, Math.min(1, sIdx - i0)), a = i0 * 3, b = i1 * 3;
    for (let k = 0; k < 3; k++) {
      out.p[k] = m.fp[a + k] + (m.fp[b + k] - m.fp[a + k]) * t; out.t[k] = m.ft[a + k] + (m.ft[b + k] - m.ft[a + k]) * t;
      out.u[k] = m.fu[a + k] + (m.fu[b + k] - m.fu[a + k]) * t; out.r[k] = m.fr[a + k] + (m.fr[b + k] - m.fr[a + k]) * t;
    }
    return out;
  }
  const FR = { p: [0, 0, 0], t: [0, 0, 0], u: [0, 0, 0], r: [0, 0, 0] };
  function wantMode(subj) {
    const C = G.cam, m = S.map;
    if (ST.phase === 'intro' || S.raceT < 1.2) return 'intro';
    if (ST.finFocus > 0) return 'fin';
    if (subj < 0) return 'end';
    if (S.zone[subj] === 0 || (S.map.raw.theme === 'zeus' && S.idx[subj] < 70)) return 'funnel';
    const idx = S.idx[subj];
    // вежа-спіраль (одна в «Неоні», дві в «Спиральных башнях»)
    const tws = m.raw.towers || (m.raw.tower ? [m.raw.tower] : []);
    if (S.zone[subj] === 1) for (const tw of tws) {
      if (!tw.hr) continue;
      const d = Math.hypot(ST.rx[subj] - tw.c[0], ST.rz[subj] - tw.c[2]);
      if (Math.abs(d - tw.hr) < 6 && ST.ry[subj] < tw.z0 + 2.5 && (tw.z1 == null || ST.ry[subj] > tw.z1 - 2)) { C.tw = tw; return SHOTS[0]; }
    }
    return SHOTS[C.si || 0];
  }
  function pickSubject(dt) {
    const C = G.cam, racing = ST.racing || [];
    C.subjT = (C.subjT || 0) + dt;
    const ok = C.subj >= 0 && C.subj < S.N && S.alive[C.subj] && !S.fin[C.subj];
    let want = racing.length ? racing[0] : -1;
    if ((!ok || C.subjT > HOLD) && want !== C.subj) { C.subj = want; C.subjT = 0; C.snapSubj = true; }
    return C.subj;
  }
  function camTarget(dt, pos, look) {
    const C = G.cam, m = S.map;
    const subj = pickSubject(dt);
    // вибір плану
    C.modeT = (C.modeT || 0) + dt;
    const want = wantMode(subj);
    if (want !== C.mode && (C.modeT > HOLD || !C.mode || C.mode === 'intro' || C.mode === 'fin' || C.mode === 'end' || want === 'fin' || want === 'end')) {
      C.mode = want; C.modeT = 0; C.cut = true;
    }
    // згладжені позиція обʼєкта і напрям траси
    if (subj >= 0) {
      const sp = C.sp || (C.sp = new THREE.Vector3()), tv = C.tv || (C.tv = new THREE.Vector3()), rv = C.rv || (C.rv = new THREE.Vector3());
      // точка траси трохи попереду кульки — у межах її шляху (рамка кульки, а не загальний прогрес: на розвилках він спільний)
      const bi = S.idx[subj], pk = m.pathOf[bi];
      const sIdx = S.zone[subj] === 1 ? (m.pa.length > 1 ? bi : Math.max(0, S.prog[subj] / m.ds)) : 0;
      frameLerp(sIdx + 6, FR, m.pa[pk], m.pb[pk]);
      const snap = C.cut || C.snapSubj || !C.spInit; C.snapSubj = false; C.spInit = true;
      // зміна обʼєкта без зміни плану — плавно перевозимо камеру (повільніше, ніж стежимо)
      const ks = snap && C.cut ? 1 : 1 - Math.exp(-(C.subjT < 1 ? 2.5 : 4.5) * dt), kt = C.cut ? 1 : 1 - Math.exp(-2.5 * dt);
      sp.x += (ST.rx[subj] - sp.x) * ks; sp.y += (ST.ry[subj] - sp.y) * ks; sp.z += (ST.rz[subj] - sp.z) * ks;
      tv.x += (FR.t[0] - tv.x) * kt; tv.y += (FR.t[1] - tv.y) * kt; tv.z += (FR.t[2] - tv.z) * kt; tv.normalize();
      rv.x += (FR.r[0] - rv.x) * kt; rv.y += (FR.r[1] - rv.y) * kt; rv.z += (FR.r[2] - rv.z) * kt; rv.normalize();
      // напрям руху: швидкість кульки, згладжена ~0.4 с; повільна кулька — тримаємо попередній (або напрям траси)
      const dv = C.dv || (C.dv = new THREE.Vector3().copy(tv));
      const vx = S.vx[subj], vy = S.vy[subj], vz = S.vz[subj], spd = Math.hypot(vx, vy, vz);
      if (C.cut) dv.copy(tv);
      const kd = 1 - Math.exp(-2.6 * dt);
      if (spd > 1.2) { dv.x += (vx / spd - dv.x) * kd; dv.y += (vy / spd - dv.y) * kd; dv.z += (vz / spd - dv.z) * kd; }
      else { dv.x += (tv.x - dv.x) * kd * 0.5; dv.y += (tv.y - dv.y) * kd * 0.5; dv.z += (tv.z - dv.z) * kd * 0.5; }
      dv.normalize();
    }
    const mode = C.mode;
    if (mode === 'intro') {
      const B = m.box.c, a = 0.9 + ST.t * 0.22, r = 30;
      pos.set(B[0] + Math.cos(a) * r, B[1] + 14, B[2] + Math.sin(a) * r); look.set(B[0], B[1] - 2, B[2]); return 1.5;
    }
    if (mode === 'fin' || mode === 'end') {
      const b = m.bowl.c, f = frameLerp(m.endIdx, FR), zs = m.raw.theme === 'zeus';
      pos.set(b[0] - f.t[0] * (zs ? 12 : 16) + f.r[0] * (zs ? 4 : 9), b[1] + (zs ? 17 : 11), b[2] - f.t[2] * (zs ? 12 : 16) + f.r[2] * (zs ? 4 : 9)); look.set(b[0], b[1] + 1, b[2]); return 2;
    }
    if (mode === 'funnel') {
      const F = m.funnel.c;
      pos.set(F[0] + 16, F[1] + 20, F[2] + 18); look.set(F[0], F[1] - 4, F[2] - 3); return 2;
    }
    const P = C.sp, T = C.tv, Rr = C.rv, x = P.x, y = P.y, z = P.z;
    if (mode.startsWith('gap')) {
      // статична камера збоку від провалу, погляд — між кулькою і центром стрибка
      const f = frameLerp(+mode.slice(3), FR);
      pos.set(f.p[0] + f.r[0] * 11 - f.t[0] * 2, f.p[1] + 2.6, f.p[2] + f.r[2] * 11 - f.t[2] * 2);
      look.set((x + f.p[0]) * 0.5, (y + f.p[1]) * 0.5 - 1, (z + f.p[2]) * 0.5); return 3;
    }
    if (mode === 'helix') {
      // всередині спіралі, між вежею і жолобом: віраж нахилений до центру, внутрішній борт низький
      const tw = C.tw || m.raw.tower, dx = x - tw.c[0], dz = z - tw.c[2], d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d, R2 = tw.r + 1.6;
      pos.set(tw.c[0] + ux * R2 - T.x * 6, y + 4.2, tw.c[2] + uz * R2 - T.z * 6); look.set(x + T.x * 3, y + 0.3, z + T.z * 3); return 4;
    }
    if (mode === 'follow') {
      // вид зверху-збоку, як з літака, що летить поряд: тримаємо лідера, але відлітаємо так, щоб у кадр влазила вся група
      // (кульки в межах 60 м від лідера; хто відстав далі — уже не тягне камеру на пів траси)
      const racing = ST.racing || [];
      let cx = x, cy = y, cz = z, n = 1;
      for (let k = 0; k < racing.length; k++) {
        const i = racing[k]; if (i === subj) continue;
        const dx = ST.rx[i] - x, dy2 = ST.ry[i] - y, dz = ST.rz[i] - z;
        if (dx * dx + dy2 * dy2 + dz * dz > 3600) continue;
        cx += ST.rx[i]; cy += ST.ry[i]; cz += ST.rz[i]; n++;
      }
      cx /= n; cy /= n; cz /= n;
      // центр кадру — між лідером і центром групи (лідер ближче до переднього краю кадру)
      const fx = x * 0.45 + cx * 0.55, fy = y * 0.45 + cy * 0.55, fz = z * 0.45 + cz * 0.55;
      let spread = Math.hypot(x - fx, y - fy, z - fz);
      for (let k = 0; k < racing.length; k++) {
        const i = racing[k]; const dx = ST.rx[i] - x, dy2 = ST.ry[i] - y, dz = ST.rz[i] - z;
        if (dx * dx + dy2 * dy2 + dz * dz > 3600) continue;
        spread = Math.max(spread, Math.hypot(ST.rx[i] - fx, ST.ry[i] - fy, ST.rz[i] - fz));
      }
      C.spread = C.spread == null ? spread : C.spread + (spread - C.spread) * (1 - Math.exp(-(spread > C.spread ? 2.2 : 0.8) * dt));
      const dist = Math.max(16, Math.min(70, C.spread * 1.75 + 10));
      // напрям руху (горизонтально) і бік; висота ~40°
      const D = C.dv, hl = Math.hypot(D.x, D.z) || 1, bx = D.x / hl, bz = D.z / hl, sx = -bz, sz = bx;
      const el = 0.7, hor = Math.cos(el) * dist, up = Math.sin(el) * dist;
      // камера попереду групи й трохи збоку, дивиться назад — лідер найближчий, за ним видно всю погоню
      pos.set(fx + bx * hor * 0.9 + sx * hor * 0.38, fy + up, fz + bz * hor * 0.9 + sz * hor * 0.38);
      look.set(fx - bx * 2, fy, fz - bz * 2);
      return 4;
    }
    if (mode === 'chase') { pos.set(x - T.x * 9, y - T.y * 9 + 4.2, z - T.z * 9); look.set(x + T.x * 6, y + T.y * 6, z + T.z * 6); return 3; }
    if (mode === 'side') { pos.set(x + Rr.x * 10 + T.x * 3, y + 3.5, z + Rr.z * 10 + T.z * 3); look.set(x + T.x * 2, y, z + T.z * 2); return 2.5; }
    if (mode === 'top') { pos.set(x - T.x * 4, y + 17, z - T.z * 4); look.set(x + T.x * 3, y, z + T.z * 3); return 2.5; }
    pos.set(x - T.x * 16 + Rr.x * 6, y + 10, z - T.z * 16 + Rr.z * 6); look.set(x + T.x * 4, y, z + T.z * 4); return 2;
  }
  const tp = { a: null, b: null };
  function updateCamera(dt) {
    const C = G.cam, cam = G.camera;
    if (!tp.a) { tp.a = new THREE.Vector3(); tp.b = new THREE.Vector3(); }
    if (fly.on) { flyUpdate(dt); return; }
    if (orb.on && orbitUpdate(dt)) return;
    const k = camTarget(dt, tp.a, tp.b);
    // новий план — жорстка склейка, як у трансляції (а не проліт крізь пів траси)
    if (C.cut) { C.cut = false; C.init = false; }
    const vel = C.vel || (C.vel = new THREE.Vector3());
    if (!C.init) { C.pos.copy(tp.a); C.look.copy(tp.b); C.init = true; vel.set(0, 0, 0); C.roll = 0; C.yawP = null; }
    if (C.mode === 'follow' && dt > 0) {
      // «як на літаку»: позиція — пружина з інерцією (камера розганяється, проноситься трохи далі й плавно гальмує),
      // а не миттєве підтягування; у поворотах — крен, як у літака на віражі
      const w = 2.4, sub = Math.max(1, Math.ceil(dt / 0.02)), h = dt / sub;
      for (let i = 0; i < sub; i++) {
        vel.x += ((tp.a.x - C.pos.x) * w * w - vel.x * 1.6 * w) * h;
        vel.y += ((tp.a.y - C.pos.y) * w * w - vel.y * 1.6 * w) * h;
        vel.z += ((tp.a.z - C.pos.z) * w * w - vel.z * 1.6 * w) * h;
        C.pos.addScaledVector(vel, h);
      }
      C.look.lerp(tp.b, 1 - Math.exp(-5 * dt));
      // крен: від швидкості повороту напрямку польоту
      const D = C.dv, yaw = D ? Math.atan2(D.x, D.z) : 0;
      let yr = 0; if (C.yawP != null) { let d = yaw - C.yawP; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; yr = d / dt; }
      C.yawP = yaw;
      const want = Math.max(-0.22, Math.min(0.22, yr * 0.18));
      C.roll += (want - C.roll) * (1 - Math.exp(-2.2 * dt));
    } else {
      vel.set(0, 0, 0); C.yawP = null; C.roll = (C.roll || 0) * Math.exp(-4 * dt);
      C.pos.lerp(tp.a, 1 - Math.exp(-k * dt)); C.look.lerp(tp.b, 1 - Math.exp(-k * 1.8 * dt));
    }
    cam.position.copy(C.pos); cam.lookAt(C.look);
    if (C.roll) cam.rotateZ(C.roll);
    if (C.shake > 0.01) { const a = C.shake; cam.position.x += (Math.random() - 0.5) * a; cam.position.y += (Math.random() - 0.5) * a; cam.position.z += (Math.random() - 0.5) * a; C.shake *= Math.exp(-7 * dt); }
  }
  // ── вільний політ (як у старих Шариках): WASD — рух, миша — огляд (pointer lock або затиснута кнопка),
  //    Space/E — вгору, C/Q — вниз, Shift — швидше, колесо — швидкість. Ctrl не чіпаємо: Ctrl+W закриває вкладку ──
  const PITCH_MAX = 1.45;
  const FLY_HINT = 'WASD — движение · мышь — обзор · Space/E — вверх · C/Q — вниз · Shift — быстрее · колесо — скорость · Esc — отпустить мышь';
  const fly = { on: false, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, mul: 1, k: {}, drag: false, lx: 0, ly: 0, big: 0, bound: false };
  function flyLock() {
    const cv = dom.canvas; if (document.pointerLockElement === cv) return;
    // unadjustedMovement — «сирий» рух без прискорення ОС (з ним у Chrome трапляються фантомні стрибки)
    const plain = () => { try { const r2 = cv.requestPointerLock(); if (r2 && r2.catch) r2.catch(() => {}); } catch (e) { /* лишається drag-огляд */ } };
    try { const r = cv.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch(plain); } catch (e) { plain(); }
  }
  function flyLook(mx, my) {
    const big = Math.max(Math.abs(mx), Math.abs(my));
    // поодинокий викид movementX у сотні пікселів — не рух руки, відкидаємо
    if (big > 160 && big > fly.big * 4 + 40) { fly.big = Math.min(fly.big, 60); return; }
    fly.big = big;
    mx = Math.max(-120, Math.min(120, mx)); my = Math.max(-120, Math.min(120, my));
    fly.yaw += mx * 0.0022;
    fly.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, fly.pitch - my * 0.0022));
    hint(false);
  }
  const KEYS = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', Space: 'up', KeyE: 'up', KeyC: 'dn', KeyQ: 'dn', ShiftLeft: 'boost', ShiftRight: 'boost' };
  function bindFly() {
    if (fly.bound) return; fly.bound = true;
    const act = () => fly.on && dom && dom.root.classList.contains('visible');
    window.addEventListener('keydown', e => {
      if (!act()) return;
      const k = KEYS[e.code]; if (!k) return;
      // поле вводу (чат тощо) не перехоплюємо
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      fly.k[k] = true; e.preventDefault(); e.stopPropagation(); hint(false);
    }, true);
    window.addEventListener('keyup', e => { const k = KEYS[e.code]; if (k) fly.k[k] = false; }, true);
    window.addEventListener('blur', () => { fly.k = {}; });
    dom.canvas.addEventListener('mousedown', e => {
      if (!act()) return;
      if (document.pointerLockElement !== dom.canvas) flyLock();
      fly.drag = true; fly.lx = e.clientX; fly.ly = e.clientY;
    });
    window.addEventListener('mouseup', () => { fly.drag = false; });
    document.addEventListener('pointerlockchange', () => { fly.drag = false; fly.big = 0; });
    window.addEventListener('mousemove', e => {
      if (!act()) return;
      if (document.pointerLockElement === dom.canvas) flyLook(e.movementX || 0, e.movementY || 0);
      else if (fly.drag) { flyLook(e.clientX - fly.lx, e.clientY - fly.ly); fly.lx = e.clientX; fly.ly = e.clientY; }
    });
    dom.canvas.addEventListener('wheel', e => {
      if (!act()) return;
      e.preventDefault();
      fly.mul = Math.max(0.15, Math.min(8, fly.mul * Math.pow(1.15, -e.deltaY / 100)));
    }, { passive: false });
  }
  let hintTo = 0;
  function hint(show) {
    if (!dom) return;
    clearTimeout(hintTo); dom.hint.classList.toggle('on', !!show);
    if (show) hintTo = setTimeout(() => dom && dom.hint.classList.remove('on'), 5000);
  }
  function flyUpdate(dt) {
    const k = fly.k, spd = 22 * fly.mul * (k.boost ? 2.6 : 1);
    const cp = Math.cos(fly.pitch), sp = Math.sin(fly.pitch), cy = Math.cos(fly.yaw), sy = Math.sin(fly.yaw);
    let tx = 0, ty = 0, tz = 0;
    if (k.w) { tx += cp * cy; ty += sp; tz += cp * sy; }
    if (k.s) { tx -= cp * cy; ty -= sp; tz -= cp * sy; }
    if (k.a) { tx += sy; tz -= cy; }
    if (k.d) { tx -= sy; tz += cy; }
    if (k.up) ty += 1;
    if (k.dn) ty -= 1;
    const len = Math.hypot(tx, ty, tz), s = len > 1e-4 ? spd / len : 0, a = 1 - Math.exp(-dt * 8);
    fly.vx += (tx * s - fly.vx) * a; fly.vy += (ty * s - fly.vy) * a; fly.vz += (tz * s - fly.vz) * a;
    fly.px += fly.vx * dt; fly.py += fly.vy * dt; fly.pz += fly.vz * dt;
    // не відлітаємо від траси далі ніж на 150 м
    const B = ST && ST.bbox;
    if (B) {
      fly.px = Math.max(B[0] - 150, Math.min(B[3] + 150, fly.px)); fly.py = Math.max(B[1] - 40, Math.min(B[4] + 150, fly.py)); fly.pz = Math.max(B[2] - 150, Math.min(B[5] + 150, fly.pz));
    }
    const cam = G.camera;
    cam.position.set(fly.px, fly.py, fly.pz);
    cam.lookAt(fly.px + cp * cy, fly.py + sp, fly.pz + cp * sy);
    G.cam.look.set(fly.px + cp * cy * 25, fly.py + sp * 25, fly.pz + cp * sy * 25);   // сюди ж ставимо тінь
  }
  function setFree(on) {
    const C = G && G.cam; if (!C || !dom) return;
    on = !!on;
    if (orb.on) { orb.on = false; orb.drag = false; C.cut = true; hint(false); }
    if (on && !fly.on) {
      bindFly();
      const cam = G.camera, d = new THREE.Vector3().subVectors(C.look, cam.position);
      fly.px = cam.position.x; fly.py = cam.position.y; fly.pz = cam.position.z;
      fly.yaw = Math.atan2(d.z, d.x); fly.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, Math.atan2(d.y, Math.hypot(d.x, d.z) || 1e-4)));
      fly.vx = fly.vy = fly.vz = 0; fly.k = {}; fly.mul = 1; fly.on = true;
      dom.hint.textContent = FLY_HINT; flyLock(); hint(true);
    } else if (!on && fly.on) {
      fly.on = false; fly.drag = false; fly.k = {};
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) { /* не наш lock */ } }
      hint(false);
      C.cut = true;
      // режисера немає — після вільної камери знову за лідером (або за тим місцем, що було обране)
      orb.on = true; orb.rank = orb.rank || 1; orb.init = false; orb.drag = false;
    }
    C.free = fly.on;
    dom.free.classList.toggle('on', fly.on); dom.auto.classList.toggle('on', !fly.on);
  }

  // ── камера «прилипає» до місця: цифра 1–9 — стежити за тим, хто зараз на цьому місці (1 — лідер),
  //    затиснута кнопка миші + рух — обертати навколо кульки, колесо — ближче/далі, 0 — назад до режисера ──
  const orb = { on: false, rank: 1, yaw: 0, pitch: 0.42, dist: 11, drag: false, lx: 0, ly: 0, bound: false, subj: -1, init: false,
    p: new THREE.Vector3(), dv: new THREE.Vector3(0, 0, 1), cp: new THREE.Vector3(), glide: 0,
    hand: false, lift: 0, liftTo: 0, near: 1, nearTo: 1, liftV: 0, nearV: 0, win: [], occT: 0, swT: 0, shT: 0, shade: 0, fill: 0 }, FILL = 0.16, FARW = 0.8;
  // ── чи видно кульку: промінь від неї до камери крізь переріз жолобів (ті самі рамки, що й у фізиці) ──
  // рамки лежать у сітці по 4 м; тверде — дно, борти й заокруглення між ними, колони веж
  const OC = 4, okey = (x, y, z) => ((Math.floor(x / OC) + 1024) * 2048 + Math.floor(y / OC) + 1024) * 2048 + Math.floor(z / OC) + 1024;
  function occGrid(m) {
    if (m.occ) return m.occ; const g = new Map();
    for (let i = 0; i < m.n; i++) { if (m.open[i]) continue; const o = i * 3, W = m.W[i] + 0.5, H = m.H[i] + 0.7, nx = Math.ceil(2 * W / 2.5), ny = Math.ceil(H / 2.5);
      for (let a = 0; a <= nx; a++) for (let b = 0; b <= ny; b++) { const l = -W + 2 * W * a / nx, u = -0.5 + H * b / ny, k = okey(m.fp[o] + m.fr[o] * l + m.fu[o] * u, m.fp[o + 1] + m.fr[o + 1] * l + m.fu[o + 1] * u, m.fp[o + 2] + m.fr[o + 2] * l + m.fu[o + 2] * u); let L = g.get(k); if (!L) g.set(k, L = []); if (L[L.length - 1] !== i) L.push(i); } }
    return (m.occ = { g, cols: (m.raw.towers || (m.raw.tower ? [m.raw.tower] : [])).map(t => ({ x: t.c[0], z: t.c[2], r: t.r + 0.1, y0: (t.z1 == null ? t.z0 - 20 : t.z1) - 6, y1: t.z0 + 5 })) });
  }
  // рамки зі скляними бортами: крізь скло кульку видно, це не перешкода
  function markGlass(m, parts) {
    m.glassy = new Uint8Array(m.n); const g = occGrid(m).g;
    for (const p of parts) if (/Glass$/.test(p.mat) && /Track/.test(p.name)) for (let v = 0; v < p.P.length; v += 3) { const x = p.P[v], y = p.P[v + 1], z = p.P[v + 2], L = g.get(okey(x, y, z)); if (!L) continue; let bi = -1, bd = 1e9; for (const i of L) { const o = i * 3, d = Math.abs((x - m.fp[o]) * m.ft[o] + (y - m.fp[o + 1]) * m.ft[o + 1] + (z - m.fp[o + 2]) * m.ft[o + 2]), lx = Math.abs((x - m.fp[o]) * m.fr[o] + (y - m.fp[o + 1]) * m.fr[o + 1] + (z - m.fp[o + 2]) * m.fr[o + 2]); if (lx < m.W[i] + 0.6 && d < bd) { bd = d; bi = i; } } if (bi >= 0) for (let q = Math.max(0, bi - 1); q <= Math.min(m.n - 1, bi + 1); q++) m.glassy[q] = 1; }
  }
  // відстань від кульки до першої перешкоди на шляху до камери (1e9 — чисто)
  function sight(m, x, y, z, cx, cy, cz, noLip) {
    const O = occGrid(m), dx = cx - x, dy = cy - y, dz = cz - z, D = Math.hypot(dx, dy, dz), fp = m.fp, ft = m.ft, fu = m.fu, fr = m.fr;
    for (let t = 0.75; t < D; t += 0.28) {
      const px = x + dx * t / D, py = y + dy * t / D, pz = z + dz * t / D;
      for (const c of O.cols) if (py > c.y0 && py < c.y1 && Math.hypot(px - c.x, pz - c.z) < c.r) return t;
      const L = O.g.get(okey(px, py, pz)); if (!L) continue;
      for (let q = 0; q < L.length; q++) {
        const i = L[q], o = i * 3, ex = px - fp[o], ey = py - fp[o + 1], ez = pz - fp[o + 2], s2 = ex * ft[o] + ey * ft[o + 1] + ez * ft[o + 2]; if (s2 > 0.3 || s2 < -0.3) continue;
        const ax = Math.abs(ex * fr[o] + ey * fr[o + 1] + ez * fr[o + 2]), ly = ex * fu[o] + ey * fu[o + 1] + ez * fu[o + 2], W = m.W[i], H = m.H[i], Rf = m.Rf[i];
        if (ly < -0.4 || ly > H + 0.22 || ax > W + 0.4 || m.glassy[i] && ly > Math.min(Rf, H * 0.5) && (noLip || ly < H - 0.12)) continue;   // скло — не перешкода, а ось кромка над ним — так
        if (ly < 0 || ax > W || ly < Rf && ax > W - Rf && Math.hypot(ax - (W - Rf), Rf - ly) > Rf) return t;
      }
    }
    return 1e9;
  }
  // кульку закрив борт чи верхній виток — камера сама плавно піднімається над перешкодою (або під'їжджає), а потім вертається.
  // Кут повороту не чіпаємо; щойно стрімер сам покрутив камеру — не втручаємось, поки не натисне «За лидером» чи цифру
  const tall = () => G.camera.aspect < 0.8 ? 1.4 : 1;   // телефон сторч: кадр вузький — відходимо, щоб було видно й сусідів
  function orbitClear(i, dt) {
    orb.occT -= dt;
    if (orb.occT <= 0) {
      orb.occT = 0.08; let L = 0, near = 1; const m = S.map;
      if (orb.hand) { /* кут стрімера */ }
      else if (S.zone[i] === 2) { L = Math.max(0, (MAPS[mapId].theme === 'neon' ? 1.05 : 0.82) - orb.pitch); near = Math.max(1, 14.5 / orb.dist); }   // фініш: згори видно всю чашу, а не її край (неонова глибша — дивимось крутіше)
      else if (S.zone[i] === 1) {
        const o = S.idx[i] * 3, x = ST.rx[i], y = ST.ry[i], z = ST.rz[i], sp = Math.hypot(S.vx[i], S.vy[i], S.vz[i]), end = m.pb[m.pathOf[S.idx[i]]];
        // ще дві точки — де кулька буде за 0,4 і 0,8 с: камера встигає піднятись заздалегідь
        const P = [[x, y, z]]; for (const t of [0.4, 0.8]) { const q = Math.min(end, S.idx[i] + Math.round(sp * t / m.ds)) * 3; P.push([x + m.fp[q] - m.fp[o], y + m.fp[q + 1] - m.fp[o + 1], z + m.fp[q + 2] - m.fp[o + 2]]); }
        const sy = Math.sin(orb.yaw), cy = Math.cos(orb.yaw), d = orb.dist * tall();
        let best = -1, bl = 0;
        // спершу шукаємо кут, де не заважає ніщо; якщо такого нема (вузька спіраль) — миримося з тонкою кромкою скла, аби не заступало дно верхнього витка
        for (let pass = 0; pass < 2 && best < 1e8; pass++) { best = -1; bl = 0;
          for (let l = 0; orb.pitch + l <= 1.42 || l === 0; l += 0.09) {
            const a = orb.pitch + l, h = Math.cos(a) * d, u = Math.sin(a) * d + 0.6; let c = 1e9; for (const p of P) { c = Math.min(c, sight(m, p[0], p[1] + 0.2, p[2], p[0] - sy * h, p[1] + u, p[2] - cy * h, pass)); if (c < best) break; }
            if (c > best) { best = c; bl = l; } if (c > 1e8) break;
          } }
        L = bl + (bl > 0 ? 0.08 : 0); if (best < 1e8) near = Math.max(0.34 / tall(), Math.min(1, (best - 0.7) / d));
      }
      // тримаємось найвищого з кутів за останні 1,5 с: вгору — завчасно, вниз — лише коли шлях чистий уже довго, тож камера не гойдається над кожним бортом
      const Q = orb.win; if (S.zone[i] === 2 || orb.hand || orb.cut) Q.length = 0; Q.push([L, near]); if (Q.length > 19) Q.shift();
      orb.liftTo = 0; orb.nearTo = 9; for (let k = 0; k < Q.length; k++) { orb.liftTo = Math.max(orb.liftTo, Q[k][0]); if (k >= Q.length - 12) orb.nearTo = Math.min(orb.nearTo, Q[k][1]); }
      // а чи не впирається обраний кут (і теперішній, поки камера ще в дорозі) у дно верхнього витка: тоді вертаємось до найновішого кута й під'їжджаємо ближче
      orb.fast = false;
      if (S.zone[i] === 1 && !orb.hand) {
        const D = orb.dist * tall(), x = ST.rx[i], y = ST.ry[i], z = ST.rz[i], hard = l => { const a = Math.min(1.5, orb.pitch + l), h = Math.cos(a) * D; return sight(m, x, y + 0.2, z, x - Math.sin(orb.yaw) * h, y + Math.sin(a) * D + 0.6, z - Math.cos(orb.yaw) * h, 1); };
        if (orb.liftTo > L + 0.1 && hard(orb.liftTo) < 1e8) { Q.splice(0, Q.length - 1); orb.liftTo = L; orb.nearTo = near; orb.fast = true; }
        orb.nearTo = 1;
        // під'їжджаємо лише під дно верхнього витка (воно за 3+ м); ближній борт камера просто перевищить, наближатись до нього не треба
        for (const l of [orb.lift, orb.liftTo]) { const c = hard(l); if (c < 1e8 && (c > 3 || l === orb.liftTo && orb.lift > l - 0.1)) orb.nearTo = Math.min(orb.nearTo, Math.max(0.34 / tall(), (c - 0.7) / D)); }
      }
    }
    if (orb.cut) { orb.cut = false; orb.lift = orb.liftTo; orb.near = orb.nearTo; orb.liftV = orb.nearV = 0; }
    // пружина без перельоту: рушає й зупиняється м'яко
    const wl = orb.liftTo > orb.lift || orb.fast ? 5 : 1.8, wn = orb.nearTo < orb.near ? 6 : 1.8, q = Math.min(dt, 0.05);
    for (let r = dt; r > 1e-4; r -= q) { orb.liftV += (wl * wl * (orb.liftTo - orb.lift) - 2 * wl * orb.liftV) * q; orb.lift += orb.liftV * q; orb.nearV += (wn * wn * (orb.nearTo - orb.near) - 2 * wn * orb.nearV) * q; orb.near += orb.nearV * q; }
  }
  function bindOrbit() {
    if (orb.bound || !dom) return; orb.bound = true;
    const vis = () => dom && dom.root.classList.contains('visible') && S && ST;
    window.addEventListener('keydown', e => {
      if (!vis() || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code); if (!m) return;
      const n = +m[1];
      e.preventDefault(); e.stopPropagation();
      if (n === 0) { setOrbit(0); return; }
      setOrbit(n);
    }, true);
    dom.canvas.addEventListener('mousedown', e => { if (!orb.on) return; orb.drag = true; if (!orb.hand) { orb.hand = true; orb.pitch = Math.min(1.5, orb.pitch + orb.lift); orb.lift = orb.liftTo = orb.liftV = orb.win.length = 0; } orb.lx = e.clientX; orb.ly = e.clientY; e.preventDefault(); });
    window.addEventListener('mouseup', () => { orb.drag = false; });
    window.addEventListener('blur', () => { orb.drag = false; });
    window.addEventListener('mousemove', e => {
      if (!orb.on || !orb.drag) return;
      const dx = e.clientX - orb.lx, dy = e.clientY - orb.ly; orb.lx = e.clientX; orb.ly = e.clientY;
      orb.yaw -= dx * 0.0065; orb.pitch = Math.max(0.08, Math.min(1.5, orb.pitch + dy * 0.005));   // нижче — камера пірнає під жолоб
    });
    dom.canvas.addEventListener('wheel', e => {
      if (!orb.on) return; e.preventDefault();
      orb.dist = Math.max(2.5, Math.min(90, orb.dist * Math.pow(1.13, e.deltaY / 100)));
    }, { passive: false });
    dom.canvas.addEventListener('contextmenu', e => { if (orb.on) e.preventDefault(); });
  }
  function setOrbit(n, silent) {
    const C = G && G.cam; if (!C || !dom) return;
    if (n <= 0) n = 1;   // 0 — назад до лідера (режисера більше немає)
    if (fly.on) setFree(false);
    const mc = S && S.map.raw.cam;   // підказки карти: кут і відстань камери за замовчуванням
    if (!orb.on || silent) { orb.init = false; orb.pitch = (mc && mc.pitch) || 0.42; if (silent) orb.dist = (mc && mc.dist) || 11; orb.subj = -1; orb.lift = orb.liftTo = orb.liftV = orb.nearV = orb.swT = orb.win.length = 0; orb.near = orb.nearTo = 1; }
    if (orb.hand) { orb.hand = false; if (!silent) orb.pitch = (mc && mc.pitch) || 0.42; }
    orb.on = true; orb.rank = n; orb.glide = 0;
    hint(false);   // без підказки-плашки внизу (стрімер попросив прибрати)
    dom.free.classList.toggle('on', fly.on); dom.auto.classList.toggle('on', !fly.on && orb.on);
  }
  // монтажний перехід: останній кадр зі старого місця лягає копією поверх і тане — кадр не темніє й не блимає
  function dissolve() {
    if (!dom.canvas.animate || ST.phase === 'intro') return;
    let c = dom.cut; if (!c) { c = dom.cut = document.createElement('canvas'); c.className = 'mb2-cut'; dom.canvas.after(c); }
    const w = dom.canvas.width, h = dom.canvas.height; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    draw(); c.getContext('2d').drawImage(dom.canvas, 0, 0);
    c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: 'ease-in-out' });
  }
  function orbitUpdate(dt) {
    const rk = ST.ranking || [], racing = ST.racing || [];
    let i = rk[orb.rank - 1]; if (i == null) i = racing[0]; if (i == null) i = rk[0];
    if (i == null) return false;
    // двоє йдуть поряд і щомиті міняються місцями — камера не літає між ними: новий лідер має втриматись 0,9 с або відірватись на 4 м
    const was = orb.subj;
    if (orb.rank === 1 && was >= 0 && was < S.N && i !== was && S.alive[was] && !S.fin[was] && !S.fin[i]) {
      const far = Math.hypot(ST.rx[i] - ST.rx[was], ST.ry[i] - ST.ry[was], ST.rz[i] - ST.rz[was]) > 24;   // на іншому рукаві: туди-сюди не стрибаємо
      if (S.prog[i] - S.prog[was] < 4 && (orb.swT += dt) < (far ? FARW : 0.9)) i = was; else orb.swT = 0;
    } else orb.swT = 0;
    if (i !== orb.subj) {
      orb.subj = i; orb.glide = orb.init ? 0.0001 : 1;
      // нова кулька далеко — монтажний перехід: раніше камера секунду летіла над порожнечею і в кадрі не було нікого
      if (orb.init && Math.hypot(ST.rx[i] - orb.p.x, ST.ry[i] - orb.p.y, ST.rz[i] - orb.p.z) > 24) { orb.p.set(ST.rx[i], ST.ry[i], ST.rz[i]); orb.glide = 1; orb.occT = 0; orb.cut = true; dissolve(); }
    }
    const x = ST.rx[i], y = ST.ry[i], z = ST.rz[i];
    // «Зима»: поки лідер у вирві й на стіні-пачинко — нерухомий план стіни спереду (ззаду її закриває сама плита)
    const mcam = S.map.raw.cam, wc = mcam && mcam.wall;
    if (wc && S.raceOn && S.zone[i] !== 2 && (S.zone[i] === 0 || S.idx[i] <= wc.to)) {
      const cam = G.camera, k = S.zone[i] === 0 ? 0 : 0.35;
      orb.p.set(x, y, z); orb.init = true; orb.yaw = mcam.yaw; orb.glide = 1;
      cam.position.set(wc.pos[0], wc.pos[1], wc.pos[2]);
      const lx = wc.look[0] + (x - wc.look[0]) * k, ly = wc.look[1] + (y - wc.look[1]) * k, lz = wc.look[2] + (z - wc.look[2]) * k;
      cam.lookAt(lx, ly, lz);
      G.cam.pos.copy(cam.position); G.cam.look.set(lx, ly, lz);
      return true;
    }
    // центр: на зміні кульки — плавний переліт, далі — щільно за кулькою
    orb.glide = Math.min(1, orb.glide + dt / 0.9);
    const kc = !orb.init ? 1 : orb.glide < 1 ? 1 - Math.exp(-4 * dt) : 1 - Math.exp(-14 * dt);
    if (!orb.init) orb.p.set(x, y, z); else orb.p.set(orb.p.x + (x - orb.p.x) * kc, orb.p.y + (y - orb.p.y) * kc, orb.p.z + (z - orb.p.z) * kc);
    // кут камери — сталий у світі: сама вона не повертає за трасою, лише мишкою.
    // Стартовий кут — позаду кульки в напрямку її руху на момент натискання цифри
    if (!orb.init) {
      const vx = S.vx[i], vz = S.vz[i];
      orb.yaw = mcam && mcam.yaw != null ? mcam.yaw : Math.hypot(vx, vz) > 0.5 ? Math.atan2(vx, vz) : Math.atan2(orb.p.x - G.camera.position.x, orb.p.z - G.camera.position.z);
    }
    const head = orb.yaw;
    orbitClear(i, dt);
    const ptc = Math.min(1.5, orb.pitch + orb.lift), cpch = Math.cos(ptc), d = orb.dist * orb.near * tall();
    const tx = orb.p.x - Math.sin(head) * cpch * d, ty = orb.p.y + Math.sin(ptc) * d + 0.6, tz = orb.p.z - Math.cos(head) * cpch * d;
    orb.cp.set(tx, ty, tz); orb.init = true;   // жорстко за кулькою — без власних «доворотів»
    const cam = G.camera;
    cam.position.copy(orb.cp); cam.lookAt(orb.p.x, orb.p.y + 0.4, orb.p.z);
    G.cam.pos.copy(orb.cp); G.cam.look.set(orb.p.x, orb.p.y, orb.p.z);   // тінь і режисер підхоплять звідси
    return true;
  }

  // сонце й тінь — за точкою огляду
  function updateSun() {
    const L = G.cam.look, s = G.sun;
    s.target.position.copy(L); s.position.set(L.x + 30, L.y + 60, L.z + 22); s.target.updateMatrixWorld();
    if (G.halo.visible = !!(ST.racing && ST.racing.length && ST.phase !== 'intro')) {
      const i = ST.winI != null && S.fin[ST.winI] === 1 ? ST.winI : ST.racing[0]; const e = G.camera.matrixWorld.elements, up = 1.17 + Math.sin(ST.t * 5) * 0.12; G.camera.updateMatrixWorld(); G.halo.position.set(ST.rx[i] + e[4] * up, ST.ry[i] + e[5] * up, ST.rz[i] + e[6] * up);
    }
  }

  // ── блискавки (події з ядра: S.strikes) ──
  const boltMat = () => new THREE.MeshBasicMaterial({ color: lin(0xd6e9ff).multiplyScalar(5), toneMapped: false, fog: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  function boltPath(a, b, segs, jag) {
    const path = new THREE.CurvePath(); let prev = a.clone();
    for (let k = 1; k <= segs; k++) {
      const t = k / segs, p = a.clone().lerp(b, t);
      if (k < segs) { p.x += (Math.random() - 0.5) * jag * (1 - t * 0.6); p.z += (Math.random() - 0.5) * jag * (1 - t * 0.6); }
      path.add(new THREE.LineCurve3(prev, p)); prev = p;
    }
    return path;
  }
  function spawnStrike(e) {
    const end = new THREE.Vector3(e.x, e.y, e.z), top = new THREE.Vector3(e.x + (Math.random() - 0.5) * 14, e.y + 46, e.z + (Math.random() - 0.5) * 14);
    const grp = new THREE.Group(), mat = boltMat();
    grp.add(new THREE.Mesh(new THREE.TubeGeometry(boltPath(top, end, 16, 5), 64, 0.13, 5), mat));
    for (let k = 0; k < 3; k++) {     // гілки
      const from = top.clone().lerp(end, 0.25 + Math.random() * 0.5), to = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 12, -6 - Math.random() * 8, (Math.random() - 0.5) * 12));
      grp.add(new THREE.Mesh(new THREE.TubeGeometry(boltPath(from, to, 6, 3), 24, 0.06, 4), mat));
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 40), new THREE.MeshBasicMaterial({ color: lin(0xbfe0ff).multiplyScalar(4), toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.copy(end).y += 0.15; ring.rotation.x = -Math.PI / 2; grp.add(ring);
    G.scene.add(grp);
    G.bolts.push({ grp, ring, mat, t: 0 });
    G.flashL.position.copy(end).y += 4; G.flashT = 0.38;
    const d = end.distanceTo(G.camera.position);
    if (d < 70) { G.cam.shake = Math.max(G.cam.shake || 0, 0.7 * (1 - d / 70)); dom.flash.classList.remove('on'); void dom.flash.offsetWidth; dom.flash.classList.add('on'); }
  }
  function updateFx(dt) {
    if (G.boostTex) G.boostTex.offset.y -= dt * 2.4;   // шеврони біжать уперед
    updateSnow(dt);
    if (S && S.strikes.length) { for (const e of S.strikes) spawnStrike(e); S.strikes.length = 0; }
    for (let i = G.bolts.length - 1; i >= 0; i--) {
      const b = G.bolts[i]; b.t += dt;
      b.grp.children.forEach(c => { if (c !== b.ring) c.visible = b.t < 0.32 && (b.t < 0.08 || Math.random() > 0.35); });   // мерехтіння
      b.mat.opacity = Math.max(0, 1 - b.t / 0.32);
      const k = Math.min(1, b.t / 0.5); b.ring.scale.setScalar(1 + k * 4.5); b.ring.material.opacity = 1 - k;
      if (b.t > 0.55) { G.scene.remove(b.grp); b.grp.traverse(o => { if (o.geometry) o.geometry.dispose(); }); b.mat.dispose(); b.ring.material.dispose(); G.bolts.splice(i, 1); }
    }
    if (G.flashT > 0) { G.flashT -= dt; G.flashL.decay = 2; G.flashL.intensity = Math.max(0, G.flashT / 0.38) * 14 * (Math.random() > 0.3 ? 1 : 0.4); }
    else if (MAPS[mapId].theme === 'neon' && orb.on && orb.subj >= 0 && ST.phase !== 'intro') {
      // неонова спіраль: під верхнім витком сонця нема, і лідер був темною плямою — м'яко підсвічуємо його від камери
      const i = orb.subj, x = ST.rx[i], y = ST.ry[i], z = ST.rz[i], cp = G.camera.position;
      if ((orb.shT -= dt) <= 0) { orb.shT = 0.12; orb.shade = S.zone[i] === 1 && sight(S.map, x, y + 0.3, z, x + 30, y + 60, z + 22) < 1e8 ? 1 : 0; }
      orb.fill += (orb.shade - orb.fill) * (1 - Math.exp(-3 * dt));
      G.flashL.decay = 0; G.flashL.intensity = orb.fill * FILL;   // рівне світло без спадання: інакше кульки ближче до камери вигорали
      G.flashL.position.set(cp.x, cp.y + 1.2, cp.z);
    } else G.flashL.intensity = 0;
    // хмарні бампери спалахують при ударі
    if (G.bumpers && S) S.map.bumpers.forEach((bp, k) => { const m = G.bumpers[k]; if (!m) return; const age = S.t - bp.hit; m.emissiveIntensity = 1.1 + (age >= 0 && age < 0.3 ? (1 - age / 0.3) * 3.5 : 0); });
  }

  // ── цикл ──
  function loop(ts) {
    raf = requestAnimationFrame(loop);
    if (window.__mb2.paused) { lastTs = ts; return; }
    const dt = Math.min(0.1, (ts - lastTs) / 1000 || 0); lastTs = ts;
    frame(dt);
  }
  function frame(dt) {
    if (!S || !ST) return;
    ST.t += dt;
    if (ST.phase === 'intro') {
      const left = INTRO - ST.t;
      const txt = left > 3 ? '' : left > 0 ? String(Math.ceil(left)) : '';
      bigText(txt);
      if (left <= 0) { ST.phase = 'race'; MB2Core.openGate(S); bigText('СТАРТ!', 900); }
    }
    // ворота опускаються
    if (G.gate && S.gateOpen && G.gate.visible) {
      G.gate.position.y -= dt * 6; G.gate.material.opacity = Math.max(0, G.gate.material.opacity - dt * 2.2);
      if (G.gate.material.opacity <= 0) G.gate.visible = false;
    }
    acc += dt; let n = 0;
    while (acc >= MB2Core.DT && n < 8) { physStep(); acc -= MB2Core.DT; n++; }
    if (n === 4) acc = 0;
    if (ST.finFocus > 0) ST.finFocus -= dt;
    if (ST.phase === 'race') {
      hud(dt);
      if (S.done && !ST.endShown) {
        ST.endShown = true; ST.phase = 'done'; rankNow(); board();
        const fin = MB2Core.standings(S);
        window.mbLastResults = fin.slice(0, 10).map(i => S.nicks[i]);
        if (!winnerName && fin.length) { winnerName = S.nicks[fin[0]]; announce(); }
        dom.end.classList.add('on'); dom.cd.style.display = 'none';
      }
    } else if (ST.phase === 'intro') { if (!ST.ranking.length) { rankNow(); } }
    writeInstances(Math.min(1, acc / MB2Core.DT)); updatePegs(Math.min(1, acc / MB2Core.DT)); updateSpinners(Math.min(1, acc / MB2Core.DT));
    updateFx(dt); updateCamera(dt); updateSun(); labels();
    draw();
  }
  let bigTo = 0;
  function bigText(t, ms) {
    if (ST.bigTxt === t && !ms) return; ST.bigTxt = t;
    dom.big.textContent = t; dom.big.classList.toggle('on', !!t);
    if (t) { dom.big.classList.remove('pop'); void dom.big.offsetWidth; dom.big.classList.add('pop'); }
    if (ms) { clearTimeout(bigTo); bigTo = setTimeout(() => { if (dom) { dom.big.classList.remove('on'); ST && (ST.bigTxt = ''); } }, ms); }
  }

  // ── вибір траси ──
  let pickResolve = null;
  function pickMap() {
    const ids = Object.keys(MAPS).filter(id => !MAPS[id].hidden);
    if (ids.length < 2) return Promise.resolve(ids[0]);
    dom.pickCards.innerHTML = ids.map((id, k) => { const m = MAPS[id];
      return '<button class="mb2-card" type="button" data-id="' + id + '" style="--c1:' + m.look[0] + ';--c2:' + m.look[1] + ';--c3:' + m.look[2] + '">' +
        '<span class="mb2-card-art"></span><span class="mb2-card-n">' + m.name + '</span><span class="mb2-card-k">' + (k + 1) + '</span></button>'; }).join('') +
      '<button class="mb2-card mb2-card-rnd" type="button" data-id="*"><span class="mb2-card-art"></span><span class="mb2-card-n">Случайная</span><span class="mb2-card-k">' + (ids.length + 1) + '</span></button>';
    dom.pick.classList.add('on');
    return new Promise(res => {
      pickResolve = res;
      const done = id => { if (!pickResolve) return; pickResolve = null; dom.pick.classList.remove('on'); document.removeEventListener('keydown', onKey, true);
        res(id === '*' ? ids[Math.floor(Math.random() * ids.length)] : id); };
      dom.pickCards.onclick = e => { const b = e.target.closest('.mb2-card'); if (b) done(b.dataset.id); };
      const onKey = e => { const k = parseInt(e.key, 10); if (k >= 1 && k <= ids.length + 1) { e.preventDefault(); done(k === ids.length + 1 ? '*' : ids[k - 1]); } };
      document.addEventListener('keydown', onKey, true);
      const prev = pickResolve; pickResolve = id => { document.removeEventListener('keydown', onKey, true); dom.pick.classList.remove('on'); prev(id); };
    });
  }
  async function otherMap() {
    if (!baseList.length) return;
    dom.end.classList.remove('on');
    if (S && !announced && winnerName) announce();
    const id = await pickMap();
    if (!id || !dom.root.classList.contains('visible')) { dom.end.classList.add('on'); return; }
    mapId = id; return restart();
  }

  // ── публічний контракт ──
  const shown = () => Object.keys(MAPS).filter(id => !MAPS[id].hidden), visible = () => !!dom && dom.root.classList.contains('visible');
  // шейдери сцени збирає сама відеокарта у своєму потоці, сторінка тим часом жива; далі один кадр «у шухляду» — добирає дрібне (тіні, сяйво)
  let warmed = null;
  async function compile() {
    const r = G.renderer, key = G.trackId + '/' + !!G.composer; if (warmed === key) return;
    if (r.compileAsync) { r.setRenderTarget(G.composer ? G.composer.readBuffer : null); let p; try { p = r.compileAsync(G.scene, G.camera); } finally { r.setRenderTarget(null); } await p; }
    warmed = key;
  }
  function stage(id, M) { gfxInit(); resize(); setupComposer(); ensureBalls(64); const keep = mapId; mapId = id; applyTheme(MAPS[id].theme); buildTrack(M); mapId = keep; }
  // навели на картку режиму — качаємо карти (разом ~1 МБ); вибрали режим — ще й готуємо сцену, поки стрімер тисне СТАРТ і обирає трасу
  let filesP = null, prepP = null;
  const files = () => filesP || (filesP = (async () => { for (const id of shown()) await loadMap(id); })().catch(() => { filesP = null; }));
  const breath = () => new Promise(ok => window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 250 }) : setTimeout(ok, 30));
  const idle = () => typeof phase === 'undefined' || phase === 'idle', wanted = () => visible() || idle() && (typeof gameMode === 'undefined' || gameMode === 'marbles');
  const prep = () => prepP || (prepP = (async () => {
    if (typeof THREE === 'undefined' || !THREE.GLTFLoader) return;
    ensureDom(); await loadPost();
    for (const id of shown()) { const M = await loadMap(id); await breath(); if (S || busy) return; if (!wanted()) { prepP = null; return; } stage(id, M); await compile(); await breath(); if (S || busy) return; if (!warmShot && G.composer) { warmShot = true; const T = tagLayer(); G.composer.render(); T.mesh.visible = true; G.renderer.compile(T.scene, G.camera); T.mesh.visible = false; } }
  })().catch(e => { prepP = null; console.warn('[mb2] підготовка', e); }));
  let warmShot = false, busy = false;   // стрімер уже вибрав трасу — підготовка більше не чіпає сцену
  (function wire() {
    const grid = document.getElementById('mode-grid'), start = document.querySelector('.hero-start'), tile = e => e.target && e.target.closest && e.target.closest('.mode-tile[data-mode="marbles"]'); let hover = 0;
    if (grid) { grid.addEventListener('pointerover', e => { clearTimeout(hover); if (tile(e)) hover = setTimeout(() => idle() && files(), 90); }, { passive: true });
      grid.addEventListener('focusin', e => { if (tile(e) && idle()) files(); }); grid.addEventListener('click', e => { if (tile(e) && idle()) { files(); setTimeout(prep, 350); } }); }
    if (start) for (const ev of ['pointerenter', 'focus']) start.addEventListener(ev, () => { if (typeof gameMode !== 'undefined' && gameMode === 'marbles' && idle()) prep(); }, { passive: true });
  })();
  async function startMarbles2Game() {
    ensureDom();
    const list = KPDuo.pool().slice();   // усі або лише одна платформа (duo.js)
    if (list.length < 2) return alert('Нужно минимум 2 участника');
    if (typeof THREE === 'undefined' || !THREE.GLTFLoader) return alert('Шарики: three.js не загрузился');
    baseList = list;
    if (typeof phase !== 'undefined') phase = 'racing';
    dom.root.classList.add('visible'); dom.end.classList.remove('on');
    busy = false; bindOrbit(); setTimeout(prep, 60);   // вибір трас — на екрані одразу, сцена готується, поки він відкритий
    const picked = await pickMap();
    if (!picked || !visible()) { if (!picked) closeMarbles2Overlay(); return; }
    mapId = picked;
    return play();
  }
  // траса + жеребкування + готові шейдери — і лише тоді прибираємо заставку завантаження
  let run = 0;
  async function play() {
    const my = ++run, gone = () => my !== run || !visible(); busy = true; loading('Загружаем трассу…');
    let M, order; const list = baseList;
    try {
      [M] = await Promise.all([loadMap(mapId), loadPost()]); if (gone()) return;
      stage(mapId, M); const ready = compile();
      loading('Жеребьёвка стартовых мест…');
      [order] = await Promise.all([rollPick(list, list.length, 'Шарики: стартовый порядок ' + list.length + ' шариков'), ready]);
    } catch (e) { if (gone()) return; console.error('[mb2] карта не загрузилась', e); alert('Шарики: не удалось загрузить трассу'); closeMarbles2Overlay(); return; }
    if (gone()) return;
    begin(order, M);
  }
  function begin(order, M) {
    newRace(order, M);
    setFree(false);
    setOrbit(1, true);   // камера одразу за лідером — без режисера
    G.halo.visible = true; labels(); G.tags.mesh.visible = true; G.tags.geo.instanceCount = Math.max(1, G.tags.geo.instanceCount); draw();   // кадр під заставкою: дрібні шейдери й текстури вже на відеокарті
    loading(null);
    if (!raf) { lastTs = performance.now(); acc = 0; raf = requestAnimationFrame(loop); }
  }
  async function restart() {
    if (!baseList.length) return;
    dom.end.classList.remove('on');
    if (S && !announced && winnerName) announce();
    return play();
  }
  function closeMarbles2Overlay() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (annTimer) { clearTimeout(annTimer); annTimer = 0; }
    if (S && !announced && winnerName) announce();     // закрили до заставки — переможець усе одно в історії
    S = null; ST = null; busy = false; run++;
    if (dom) {
      dom.root.classList.remove('visible'); loading(null); dom.end.classList.remove('on'); dom.win.classList.remove('on'); dom.big.classList.remove('on');
      dom.board.innerHTML = ''; dom.rows = []; dom.feed.innerHTML = '';
      for (const L of dom.lab) { L.el.style.display = 'none'; L.on = false; L.txt = ''; }
      if (G && G.tags) G.tags.mesh.visible = false;
    }
    if (G && fly.on) setFree(false);
    if (dom) dom.pick.classList.remove('on');
    if (pickResolve) { const r = pickResolve; pickResolve = null; r(null); }
    if (G) { for (const b of G.bolts) G.scene.remove(b.grp); G.bolts.length = 0; G.flashL.intensity = 0; }
    if (typeof phase !== 'undefined' && phase === 'racing') phase = 'idle';
  }
  function isMarbles2Open() { return !!(dom && dom.root.classList.contains('visible')); }

  // прогрів кешу в app.js карт більше не чіпає: качаємо їх, лише коли режим навели чи вибрали (див. files/prep)
  window.MB2_ASSETS = [];
  window.startMarbles2Game = startMarbles2Game;
  window.closeMarbles2Overlay = closeMarbles2Overlay;
  window.isMarbles2Open = isMarbles2Open;
  // налагодження: ручний кадр, коли вкладка прихована
  window.__mb2 = { frame: dt => frame(dt || 1 / 60), get S() { return S; }, get ST() { return ST; }, get G() { return G; }, orb, sight: (...a) => sight(S.map, ...a),
    // локальний превʼю (tools/preview.mjs): кадр канваса → файл у тимчасовій теці
    snap: name => { frame(0.001); const data = dom.canvas.toDataURL('image/jpeg', 0.85);
      return fetch('/api/dev/snap', { method: 'POST', body: JSON.stringify({ name, data }) }).then(r => r.json()); } };
})();
