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
  const ASSET = '/assets/marbles3/', LK = window.MB3Look;
  const VER = window.KP_MARBLES3_V || '1';
  // карти: id → назва, версія файлів (підняти після перебудови в Blender), тема оточення, кольори картки вибору
  const MAPS = {
    neon: { name: 'Неоновый каскад', v: '20261225f', theme: 'neon' },
    // авторська карта стрімера (маршрут — blender/mb2_towers.py): розвилки, три доріжки, дві вежі-спіралі
    towers: { name: 'Спиральные башни', v: '20261225f', theme: 'towers' },
    // авторська карта стрімера (маршрут — blender/mb2_winter.py): стіна-пачинко, «ялинка» з петель, тунель, стрибок на сніговий острів
    winter1: { name: 'Зима (старая)', v: '20261225b', theme: 'winter1', hidden: 1 },
    // «Зима» — своя санна траса (blender/mb3_zima.py): віраж-стіна, міст над яром, озеро з тумбами, льодові арки, селище
    winter: { name: 'Зима', v: '20261225f', theme: 'winter' },
    port: { name: 'Порт', v: '20261225h', theme: 'port' },
    // три нові (blender/mb3_volcano.py, mb3_kitchen.py, mb3_park.py): диски, гейзери, маятники, барабани — рухоме малює mb3-live.js
    volcano: { name: 'Вулкан', v: '20261225k', theme: 'volcano' },
    kitchen: { name: 'Кухня', v: '20261225i', theme: 'kitchen' },
    park: { name: 'Луна-парк', v: '20261225j', theme: 'park' },
  };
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
    if (Object.keys(MAPS).filter(id => !MAPS[id].hidden && MB3Specs[id]).length < 2) $('mb2-other').style.display = 'none';   // одна траса — вибирати нема з чого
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
  // карта — рамки (maps/<id>.pack.bin), картинка запеченого світла, небо й далекий шар; геометрію рахує окремий потік
  let worker = null; const jobs = {};
  function build(id, buf) {
    const here = () => new Promise(ok => setTimeout(ok, 0)).then(() => MB3Map.make(buf, id));
    if (worker === null) { try { worker = new Worker(ASSET + 'mb3-map.js?v=' + VER); worker.onmessage = e => { const f = jobs[e.data.id]; delete jobs[e.data.id]; if (f) f(e.data); }; worker.onerror = () => { worker = false; for (const k of Object.keys(jobs)) { jobs[k]({ err: 'потік' }); delete jobs[k]; } }; } catch (e) { worker = false; } }
    if (!worker) return here();
    return new Promise(ok => { jobs[id] = ok; worker.postMessage({ id, buf }); }).then(d => d.err ? here() : d.r);
  }
  function loadMap(id) {
    if (mapCache[id]) return mapCache[id];
    const url = x => ASSET + 'maps/' + id + x + '?v=' + MAPS[id].v, get = x => fetch(url(x)).then(r => { if (!r.ok) throw new Error(r.status + ' ' + id + x); return r; }), pic = x => get(x).then(r => r.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    return (mapCache[id] = Promise.all([get('.pack.bin').then(r => r.arrayBuffer()).then(b => build(id, b)), pic('.light.webp'), pic('.sky.webp')])
      .then(([{ map, geo }, light, sky]) => ({ map, geo, light, sky }))
      .catch(e => { delete mapCache[id]; throw e; }));
  }

  // ── текстури ──
  // підлога: темний індиго з розміткою — смуги поперек кожні 4 м дають відчуття швидкості
  // мармур: теплий білий із сірими прожилками, золота смуга поперек кожні 4 м
  // небо Олімпу: грозова синява згори → золотий захід на горизонті → світлі хмари внизу
  // ── «Зима»: сіро-білий туман, темний бірюзовий лід, «вʼязаний» орнамент на стіні-пачинко, снігопад ──
  const isDay = th => th === 'sky' || th === 'winter';   // світлі теми: море хмар під трасою, без зірок
  // лід жолоба: темна бірюза з графітовими плямами, інеєм і тонкими тріщинами (плитка безшовна)
  // плита пачинко: сіро-білий «вʼязаний» зимовий візерунок — ромби, зигзаги, крапки (10 рапортів на ширину стіни, плитка 8 м)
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
  // море хмар: білі купи з синіми розривами (шум із кількох октав, безшовний)
  // ── «Спиральные башни» v2: текстури малюємо тут (у GLB лише геометрія з UV) ──
  // u — поперек жолоба (0 — ліва кромка … 1 — права), v — уздовж траси, одна плитка = 8 м
  // всередині жолоба: світла перламутрова емаль, блакитні тонкі лінії на переході дно→борт, ледь помітні шеврони по центру
  // зовні й знизу: глибокий синій лак, тонка золота лінія під кромкою, шви панелей кожні 4 м
  // колони веж: перламутр із канелюрами (24 по колу)
  // фініш: картата підлога з золотою рамкою
  // синій «граніт» траси: синя база, світлі хмарні плями, білий і темний крап (як у ескізі стрімера)
  // показчик лідера: тонке кільце навколо кульки й стрілка над нею
  function chevronSprite() {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.lineWidth = 9; g.strokeStyle = 'rgba(20,14,0,.35)'; g.beginPath(); g.arc(128, 150, 74, 0, 7); g.stroke();
    g.lineWidth = 5; g.strokeStyle = '#ffd44a'; g.beginPath(); g.arc(128, 150, 74, 0, 7); g.stroke();
    g.fillStyle = '#ffd44a'; g.strokeStyle = 'rgba(20,14,0,.55)'; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); g.moveTo(108, 30); g.lineTo(148, 30); g.lineTo(128, 58); g.closePath(); g.stroke(); g.fill();
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }

  // оточення для відбиттів, кожне — коли вперше знадобиться: темна студія з неоновими панелями | світле небо й тепле сонце (золото й мармур)
  // ── сцена (один раз) ──
  function gfxInit() {
    if (G) return G;
    const renderer = new THREE.WebGLRenderer({ canvas: dom.canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.3, 1500);
    // єдине живе світло — сонце, і тінь воно кидає лише від рухомого: решту світла запечено
    const sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -32; sc.right = 32; sc.top = 32; sc.bottom = -32; sc.near = 1; sc.far = 130;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02; sun.shadow.radius = 2.2; scene.add(sun); scene.add(sun.target);
    const dome = LK.skyDome(); scene.add(dome);
    // показчик лідера
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: chevronSprite(), depthWrite: false, depthTest: false, transparent: true, toneMapped: false, fog: false }));
    halo.scale.set(2.1, 2.1, 1); halo.center.set(0.5, 1 - 150 / 256); halo.renderOrder = 20; halo.visible = false; scene.add(halo);
    // дві сітки кульок: близькі — гладкі, далекі — прості (силует той самий, вершин у рази менше)
    G = { renderer, scene, camera, sun, dome, built: {}, skies: {}, ballMat: LK.ballMat(), geoN: new THREE.SphereGeometry(MB2Core.R, 40, 26), geoF: new THREE.SphereGeometry(MB2Core.R, 14, 9), near: null, far: null, cap: 0, halo, track: null, trackId: null, gate: null, composer: null, bloom: null,
      cam: { pos: new THREE.Vector3(), look: new THREE.Vector3(), init: false, shot: 'chase', shotT: 0, subj: -1, free: false }, mtmp: new THREE.Matrix4(), v3: new THREE.Vector3() };
    window.addEventListener('resize', resize);
    return G;
  }
  // тема оточення під карту: небо, туман, світло, світіння, відбиття
  function applyTheme(id, M) {
    if (!G || G.theme === id) return; G.theme = id;
    if (G.snow) G.snow.pts.visible = /^winter/.test(id);
    if (/^winter/.test(id)) { buildSnow(); G.snow.pts.visible = true; }
    const L = LK.apply(id, G.skies[id] || (G.skies[id] = LK.texture(M.sky, { mip: true, wrap: true }))); G.L = L;
    G.renderer.toneMappingExposure = L.expo;
    G.ballMat.uniforms.uAmb.value.set(...L.ballAmb); G.ballMat.uniforms.uFloor.value.set(...L.floorC);
    if (G.bloom) { G.bloom.strength = L.bloom[0]; G.bloom.radius = L.bloom[1]; G.bloom.threshold = 0.98; G.bloom.enabled = L.bloom[0] > 0; }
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
    if (G.L) { G.bloom.strength = G.L.bloom[0]; G.bloom.radius = G.L.bloom[1]; G.bloom.threshold = 0.98; }
  }
  function resize() {
    if (!G || !dom) return;
    const w = dom.root.clientWidth || window.innerWidth, h = dom.root.clientHeight || window.innerHeight; if (w === G.w && h === G.h && G.pr === G.renderer.getPixelRatio() && G.sized === !!G.composer) return;
    G.w = w; G.h = h; G.pr = G.renderer.getPixelRatio(); G.sized = !!G.composer;
    G.renderer.setSize(w, h, false); G.camera.aspect = w / h; G.camera.updateProjectionMatrix();
    if (G.composer) { G.composer.setSize(w, h); G.composer.setPixelRatio && G.composer.setPixelRatio(G.renderer.getPixelRatio()); }
  }
  function ensureBalls(n) {
    if (G.near && G.cap >= n) return;
    for (const m of [G.near, G.far]) if (m) { G.scene.remove(m); m.dispose && m.dispose(); }
    const cap = Math.max(n, 64), mk = geo => {
      const g = geo.clone(), m = new THREE.InstancedMesh(g, G.ballMat, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (const [k, w] of [['col', 3], ['inf', 4], ['pat', 1]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * w), w); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); }
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; G.scene.add(m); return m; };
    G.near = mk(G.geoN); G.far = mk(G.geoF); G.cap = cap;
  }

  // ── траса ──
  function buildTrack(M) {
    if (G.trackId === mapId) { resetGate(); return; }
    if (G.track) G.scene.remove(G.track);
    const B = G.built[mapId] || (G.built[mapId] = LK.track(mapId, M.geo, M));
    G.ballMat.uniforms.uLight.value = B.light;
    if (M.map.pegsMove) buildPegs(M.map); else removePegs();
    buildBoosts(M.map); buildSpinners(M.map, M.map.spinners.length ? prop('spin') : null);
    MB3Live.build(G, mapId, M.map, prop);
    G.scene.add(B.root); G.track = B.root; G.trackId = mapId; G.gate = B.gate;
    resetGate();
  }
  // матеріал рухомої деталі карти (кілки, балки) — один на вид
  function prop(k) { const P = G.props || (G.props = {}), key = mapId + k; return P[key] || (P[key] = LK.propMat(Object.assign({ amb: LK.LOOK[mapId].ballAmb, floor: LK.LOOK[mapId].floorC }, LK.LOOK[mapId][k]))); }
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
    const bo = LK.LOOK[mapId].boost || { c: [1, 0.35, 0] }, mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(...bo.c), transparent: true, blending: bo.add ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false, toneMapped: false, fog: false });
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
  function removePegs() { for (const g of G.pegSets || []) G.scene.remove(g.body, g.cap); G.pegSets = null; }
  // два види: тонкі кілки поля й товщі стопчики спіралі (темний стовпчик із двома світними кільцями)
  function pegGeo(r, stop) {
    if (!stop) { const b = new THREE.CylinderGeometry(r, r, 1, 16); b.translate(0, 0.5, 0); return [b, new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.16, 16)]; }
    const L = a => new THREE.LatheGeometry(a.map(v => new THREE.Vector2(v[0], v[1])), LK.LOOK[mapId].pegSeg || 24), q = r + 0.035, pb = LK.LOOK[mapId].pegBody; if (pb) return pb.map(a => L(a.map(v => [v[0] * r, v[1]])));
    return [L([[r, 0], [r, 0.94], [r * 0.82, 1], [0, 1.012]]), L([[r * 0.9, -0.36], [q, -0.33], [q, -0.24], [r * 0.9, -0.21], [r * 0.9, -0.17], [q, -0.14], [q, -0.05], [r * 0.9, -0.02]])];
  }
  function buildPegs(map) {
    removePegs();
    const P = map.pegs; if (!P.length) return;
    const up = new THREE.Vector3(0, 1, 0), r0 = Math.min(...P.map(p => p.r));
    G.pegOff = new Float32Array(P.length);
    G.pegSets = [false, true].map(stop => {
      const at = []; P.forEach((p, q) => { if ((p.r > r0 * 1.1 || !!LK.LOOK[mapId].stops) === stop) at.push(q); }); if (!at.length) return null;
      const [bg, cg] = pegGeo(P[at[0]].r, stop), body = new THREE.InstancedMesh(bg, prop(stop ? 'stop' : 'peg'), at.length), cap = new THREE.InstancedMesh(cg, prop(stop ? 'ring' : 'cap'), at.length);
      body.castShadow = body.receiveShadow = true; cap.castShadow = !stop; body.instanceMatrix.setUsage(THREE.DynamicDrawUsage); cap.instanceMatrix.setUsage(THREE.DynamicDrawUsage); body.frustumCulled = cap.frustumCulled = false;
      at.forEach((q, n) => cap.setColorAt(n, new THREE.Color(1, 1, 1))); G.scene.add(body, cap);
      return { at, body, cap, soft: !!LK.LOOK[mapId].pegBody, r: P[at[0]].r, q: at.map(q => new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(P[q].ax, P[q].ay, P[q].az))) };
    }).filter(Boolean);
  }
  const _pv = { p: null, s: null, m: null, c: null, h: new THREE.Vector3() };
  function updatePegs(alpha) {
    if (!G.pegSets || !S) return;
    if (!_pv.p) { _pv.p = new THREE.Vector3(); _pv.s = new THREE.Vector3(); _pv.m = new THREE.Matrix4(); _pv.c = new THREE.Color(); }
    const P = S.map.pegs, off = G.pegOff;
    MB2Core.pegsAt(S, S.subT - (1 - alpha) * MB2Core.DT, off);
    for (const g of G.pegSets) {
      for (let n = 0; n < g.at.length; n++) {
        const q = g.at[n], p = P[q], vis = Math.max(0.001, 2 * p.h + off[q] + 0.06);
        // основа — трохи під підлогою; корпус росте вгору на vis
        _pv.p.set(p.x - p.ax * (p.h + 0.06), p.y - p.ay * (p.h + 0.06), p.z - p.az * (p.h + 0.06));
        const rs = p.r / g.r; _pv.m.compose(_pv.p, g.q[n], _pv.s.set(rs, vis, rs)); g.body.setMatrixAt(n, _pv.m);
        _pv.p.set(_pv.p.x + p.ax * vis, _pv.p.y + p.ay * vis, _pv.p.z + p.az * vis);
        const lv = 1 + off[q] / (2 * p.h + 0.08), cs = g.soft ? rs * Math.max(0.001, Math.min(1, lv * 5 - 0.3)) : rs; _pv.m.compose(_pv.p, g.q[n], _pv.s.set(cs, 1, cs)); g.cap.setMatrixAt(n, _pv.m);
          // 1 — піднятий, 0 — схований
        g.cap.setColorAt(n, _pv.c.setScalar(0.18 + 0.82 * lv));
      }
      g.body.instanceMatrix.needsUpdate = true; g.cap.instanceMatrix.needsUpdate = true; g.cap.instanceColor.needsUpdate = true;
    }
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
    ST = {
      M, N, phase: 'intro', t: 0, px0: new Float32Array(N), py0: new Float32Array(N), pz0: new Float32Array(N),
      q: new Float32Array(N * 4), q0: new Float32Array(N * 4), rx: new Float32Array(N), ry: new Float32Array(N), rz: new Float32Array(N), ranking: [], boardAcc: 1, feedSeen: 0, feed: [], winShown: false, endShown: false, bigTxt: '',
      colors: Array.from({ length: N }, (_, i) => hue(i).css), rgb: Float32Array.from({ length: N * 3 }, (_, k) => hue(k / 3 | 0).rgb[k % 3]), uv: new Float32Array(N * 3),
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
  // 14 чистих кольорів, що добре розрізняються; далі — ті самі з іншим візерунком
  const HUES = ['#e5202b', '#1f6fe0', '#f5b800', '#18a04a', '#8a35d6', '#ff6a13', '#12b5c9', '#e8368f', '#7fbf1a', '#23307e', '#b3261e', '#0e7a6d', '#c98a00', '#5a4bd8'], hueC = {};
  function hue(i) { const k = i % HUES.length; if (!hueC[k]) { const c = lin(HUES[k]); hueC[k] = { css: HUES[k], rgb: [c.r, c.g, c.b] }; } return hueC[k]; }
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
    const q = ST.q, N = S.N, A = G.near.instanceMatrix.array, B = G.far.instanceMatrix.array, m = S.map, fl = m.fl, cp = G.camera.position, geo = G.near.geometry.attributes, gef = G.far.geometry.attributes, T = [[geo.col.array, geo.inf.array, geo.pat.array], [gef.col.array, gef.inf.array, gef.pat.array]]; let nn = 0, nf = 0;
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
      if (sc <= 0) continue;
      const dx = x - cp.x, dy = y - cp.y, dz = z - cp.z, d2 = dx * dx + dy * dy + dz * dz, near = d2 < 900, a = near ? A : B, I = near ? nn++ : nf++, X = T[near ? 0 : 1], o = I * 16;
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
      const c = I * 3, e = i * 3, r = I * 4; X[0][c] = ST.rgb[e]; X[0][c + 1] = ST.rgb[e + 1]; X[0][c + 2] = ST.rgb[e + 2]; X[2][I] = (i * 5 + (i / 14 | 0)) % 6;
      // світло під кулькою: точка запеченої картинки на дні жолоба
      const zn = S.zone[i], k = S.idx[i] * 5; let on = 0, u = 0, v = 0;
      if (zn === 1 && fl[k + 4] > 0) { const f = S.idx[i] * 3, lx = (x - m.fp[f]) * m.fr[f] + (y - m.fp[f + 1]) * m.fr[f + 1] + (z - m.fp[f + 2]) * m.fr[f + 2], t = Math.max(0.02, Math.min(0.98, 0.5 + lx / fl[k + 4] * 0.5)); u = fl[k] + (fl[k + 2] - fl[k]) * t; v = fl[k + 1] + (fl[k + 3] - fl[k + 1]) * t; on = 1; }
      else if (zn === 2 && m.flZ) { const Z = m.flZ, ex = x - Z.c[0], ez = z - Z.c[2]; u = Z.u + Z.du * (ex * Z.a[0] + ez * Z.a[2]); v = Z.v + Z.dv * (ex * Z.b[0] + ez * Z.b[2]); on = 1; }
      if (on) { const w = i * 3; X[1][r] = u; X[1][r + 1] = v; } X[1][r + 2] = on;
    }
    G.near.count = nn; G.far.count = nf;
    for (const M of [G.near, G.far]) { const g = M.geometry.attributes, n = M.count; for (const [t, w] of [[M.instanceMatrix, 16], [g.col, 3], [g.inf, 4], [g.pat, 1]]) { t.clearUpdateRanges(); t.addUpdateRange(0, n * w); t.needsUpdate = true; } M.visible = n > 0; }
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
      vertexShader: `attribute vec4 at; attribute vec4 rect; uniform vec2 size, view; uniform float near; varying vec2 uvT; varying float al;
        void main() { vec4 c = projectionMatrix * viewMatrix * vec4(at.xyz, 1.0); float k = clamp(near / max(distance(cameraPosition, at.xyz), 0.01), 0.78, 1.0);
          al = at.w; uvT = vec2(rect.x + (position.x + 0.5) * rect.z, rect.y + (1.0 - position.y) * rect.w) / size;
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
    T.geo.dispose(); T.rects = R; T.a = new Float32Array(n); T.show = new Uint8Array(n); T.sx = new Float32Array(n * 3); T.next = 0; T.t = 0; T.geo.setAttribute('at', T.at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); T.geo.setAttribute('rect', T.rect = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); T.at.usage = T.rect.usage = THREE.DynamicDrawUsage; T.geo.instanceCount = 0; T.geo._maxInstanceCount = undefined;
  }
  // намалювати сцену, а поверх — ніки
  function draw() {
    if (G.composer) G.composer.render(); else G.renderer.render(G.scene, G.camera);
    const T = G.tags; if (!T || !T.mesh.visible || !T.geo.instanceCount) return;
    const r = G.renderer, ac = r.autoClear; r.setRenderTarget(null); r.autoClear = false; r.render(T.scene, G.camera); r.autoClear = ac;
  }
  // мітки з ніками над топ-10
  const pv = () => (G.v3);
  // які ніки показати: два ніколи не лежать один на одному й не лізуть під таблицю. Хто вже показаний — тримається,
  // при тісняві лишається той, хто вище за місцем; зʼявляється й зникає нік плавно, тож нічого не блимає
  const cells = new Map();
  function tagPick(w, h, boxed, ux, uy, uz) {
    const T = G.tags, R = T.rects, X = T.sx, far = T.mat.uniforms.near.value, dt = Math.min(0.1, Math.max(0, ST.t - T.t)); T.t = ST.t;
    {   // тісняву перевіряємо щокадру (інакше ніки встигали наїхати), а нових додаємо зрідка й лише туди, де просторо
      const add = ST.t >= T.next || ST.t < T.next - 1; if (add) T.next = ST.t + 0.25; cells.clear(); const v = pv(), cam = G.camera, CW = 96, CH = 24;
      const hit = (x0, y0, x1, y1, put) => { for (let a = Math.floor(x0 / CW); a <= Math.floor(x1 / CW); a++) for (let b = Math.floor(y0 / CH); b <= Math.floor(y1 / CH); b++) { const k = a * 4096 + b, L = cells.get(k); if (put) { if (L) L.push(x0, y0, x1, y1); else cells.set(k, [x0, y0, x1, y1]); } else if (L) for (let q = 0; q < L.length; q += 4) if (x0 < L[q + 2] && x1 > L[q] && y0 < L[q + 3] && y1 > L[q + 1]) return true; } return false; };
      if (!T.hud || T.hudW !== w || T.hudH !== h || ST.t > T.hudT) { T.hudW = w; T.hudH = h; T.hudT = ST.t + 2; const o = dom.root.getBoundingClientRect(); T.hud = [dom.board, dom.name.parentNode, dom.auto.parentNode].map(e => { const b = e.getBoundingClientRect(); return [b.left - o.left, b.top - o.top, b.right - o.left, b.bottom - o.top]; }); }
      for (const b of T.hud) if (b[2] > b[0]) hit(b[0], b[1], b[2], b[3], true);
      if (boxed >= 0) { v.set(ST.rx[boxed] + ux * 1.06, ST.ry[boxed] + uy * 1.06, ST.rz[boxed] + uz * 1.06).project(cam); if (v.z < 1) { const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h, q = R[boxed * 4 + 2] * 0.72 + 14; hit(x - q, y - 34, x + q, y + 8, true); const e = h * 0.62 / Math.tan(cam.fov * Math.PI / 360) / Math.max(1, cam.position.distanceTo(orb.see.set(ST.rx[boxed], ST.ry[boxed], ST.rz[boxed]))); hit(x - e / 2, y, x + e / 2, y + e, true); } }   // мітка лідера й сама його кулька
      const rk = ST.ranking || [];
      for (let i = 0; i < S.N; i++) X[i * 3 + 2] = 0;
      for (const i of rk) { if (!S.alive[i] || S.fin[i] || i === boxed) continue; v.set(ST.rx[i] + ux * 0.88, ST.ry[i] + uy * 0.88, ST.rz[i] + uz * 0.88); const d = v.distanceTo(cam.position); v.project(cam); if (v.z > 1 || Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02 || d > far * (T.show[i] ? 2.6 : 2.4)) continue; X[i * 3] = (v.x * 0.5 + 0.5) * w; X[i * 3 + 1] = (-v.y * 0.5 + 0.5) * h; X[i * 3 + 2] = Math.max(0.78, Math.min(1, far / d)); }
      for (let pass = 0; pass < (add ? 2 : 1); pass++) for (const i of rk) { const k = X[i * 3 + 2]; if (pass === 0 ? !T.show[i] : T.show[i]) continue; if (!k) { T.show[i] = 0; continue; }
        const g = pass ? 14 : 1, q = R[i * 4 + 2] * k / 2 - 3 + g, x = X[i * 3], y = X[i * 3 + 1] - 3 * k; if (hit(x - q, y - 15 * k - g, x + q, y + g * 0.6, false)) { if (!pass) { T.show[i] = 0; X[i * 3 + 2] = 0; } continue; } T.show[i] = 1; if (pass) T.show[i] = 2; hit(x - q + g, y - 15 * k, x + q - g, y, true); }
      for (let i = 0; i < S.N; i++) if (T.show[i] === 2) T.show[i] = 1;
    }
    for (let i = 0; i < S.N; i++) { const to = T.show[i] && S.alive[i] && !S.fin[i] && i !== boxed ? 1 : 0; T.a[i] += Math.max(-dt * 14, Math.min(dt * 5, to - T.a[i])); if (!S.alive[i] || i === boxed) T.a[i] = 0; }
  }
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
      v.set(ST.rx[i] + ux * 1.06, ST.ry[i] + uy * 1.06, ST.rz[i] + uz * 1.06);
      const d = v.distanceTo(cam.position);
      v.project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { if (L.on) { L.el.style.display = 'none'; L.on = false; } continue; }
      if (!L.on) { L.el.style.display = 'block'; L.on = true; }
      const txt = (won ? 1 : k + 1 + S.finishOrder.length) + ' ' + S.nicks[i];
      if (L.txt !== txt) { L.txt = txt; L.el.textContent = txt; L.el.style.borderColor = ST.colors[i]; L.el.classList.toggle('gold', k === 0); }
      L.el.style.transform = 'translate(' + ((v.x * 0.5 + 0.5) * w).toFixed(1) + 'px,' + ((-v.y * 0.5 + 0.5) * h).toFixed(1) + 'px) translate(-50%,-100%)';
    }
    tagPick(w, h, boxed, ux, uy, uz);
    const T = G.tags, at = T.at.array, rc = T.rect.array, R = T.rects; let n = 0;
    if (T.mesh.visible = ST.phase !== 'intro' && !fly.hideNames) for (let i = 0; i < S.N; i++) {
      if (T.a[i] < 0.02) continue;
      const a = n * 4, r = n * 4, q = i * 4; at[a] = ST.rx[i] + ux * 0.88; at[a + 1] = ST.ry[i] + uy * 0.88; at[a + 2] = ST.rz[i] + uz * 0.88; at[a + 3] = T.a[i]; rc[r] = R[q]; rc[r + 1] = R[q + 1]; rc[r + 2] = R[q + 2]; rc[r + 3] = R[q + 3]; n++;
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
    p: new THREE.Vector3(), dv: new THREE.Vector3(0, 0, 1), cp: new THREE.Vector3(), see: new THREE.Vector3(), cutT: -9, wall: null, wp: [0, 0, 0], glide: 0,
    hand: false, lift: 0, liftTo: 0, near: 1, nearTo: 1, liftV: 0, nearV: 0, win: [], occT: 0, swT: 0, shT: 0, shade: 0, fill: 0 }, FILL = 0.16, FARW = 0.8, NEAR0 = 0.36;
  // ── чи видно кульку: промінь від неї до камери крізь переріз жолобів (ті самі рамки, що й у фізиці) ──
  // рамки лежать у сітці по 4 м; тверде — дно, борти й заокруглення між ними, колони веж
  const OC = 4, okey = (x, y, z) => ((Math.floor(x / OC) + 1024) * 2048 + Math.floor(y / OC) + 1024) * 2048 + Math.floor(z / OC) + 1024;
  function occGrid(m) {
    if (m.occ) return m.occ; const g = new Map();
    for (let i = 0; i < m.n; i++) { if (m.open[i]) continue; const o = i * 3, W = m.W[i] + 0.5, H = Math.max(m.H[i], m.Rf[i] + 0.05) + 0.7, nx = Math.ceil(2 * W / 2.5), ny = Math.ceil(H / 2.5);
      for (let a = 0; a <= nx; a++) for (let b = 0; b <= ny; b++) { const l = -W + 2 * W * a / nx, u = -0.5 + H * b / ny, k = okey(m.fp[o] + m.fr[o] * l + m.fu[o] * u, m.fp[o + 1] + m.fr[o + 1] * l + m.fu[o + 1] * u, m.fp[o + 2] + m.fr[o + 2] * l + m.fu[o + 2] * u); let L = g.get(k); if (!L) g.set(k, L = []); if (L[L.length - 1] !== i) L.push(i); } }
    return (m.occ = { g, cols: (m.raw.towers || (m.raw.tower ? [m.raw.tower] : [])).map(t => ({ x: t.c[0], z: t.c[2], r: t.r + 0.1, y0: (t.z1 == null ? t.z0 - 20 : t.z1) - 6, y1: t.z0 + 5 })) });
  }
  // рамки зі скляними бортами: крізь скло кульку видно, це не перешкода
  // відстань від кульки до першої перешкоди на шляху до камери (1e9 — чисто)
  function sight(m, x, y, z, cx, cy, cz, noLip) {
    const O = occGrid(m), dx = cx - x, dy = cy - y, dz = cz - z, D = Math.hypot(dx, dy, dz), fp = m.fp, ft = m.ft, fu = m.fu, fr = m.fr;
    for (let t = 0.75; t < D; t += 0.28) {
      const px = x + dx * t / D, py = y + dy * t / D, pz = z + dz * t / D;
      for (const c of O.cols) if (py > c.y0 && py < c.y1 && Math.hypot(px - c.x, pz - c.z) < c.r) return t;
      const L = O.g.get(okey(px, py, pz)); if (!L) continue;
      for (let q = 0; q < L.length; q++) {
        const i = L[q], o = i * 3, ex = px - fp[o], ey = py - fp[o + 1], ez = pz - fp[o + 2], s2 = ex * ft[o] + ey * ft[o + 1] + ez * ft[o + 2]; if (s2 > 0.3 || s2 < -0.3) continue;
        const ax = Math.abs(ex * fr[o] + ey * fr[o + 1] + ez * fr[o + 2]), ly = ex * fu[o] + ey * fu[o + 1] + ez * fu[o + 2], W = m.W[i], Rf = m.Rf[i], H = Math.max(m.H[i], Rf + 0.05);   // борт намальовано до верху заокруглення
        if (ly < -0.4 || ly > H + 0.22 || ax > W + 0.4 || m.glassy[i] && ly > MB3Geo.glassY(m.H[i], Rf) && (noLip || ly < H - 0.12)) continue;   // скло — не перешкода, а ось кромка над ним — так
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
        // ще три точки — де кулька буде за 0,4, 0,8 і 1,25 с: камера встигає піднятись заздалегідь
        const P = [[x, y, z]]; for (const t of [0.4, 0.8, 1.25]) { const q = Math.min(end, S.idx[i] + Math.round(sp * t / m.ds)) * 3; P.push([x + m.fp[q] - m.fp[o], y + m.fp[q + 1] - m.fp[o + 1], z + m.fp[q + 2] - m.fp[o + 2]]); }
        const sy = Math.sin(orb.yaw), cy = Math.cos(orb.yaw), d = orb.dist * tall();
        let best = -1, bl = 0;
        // спершу шукаємо кут, де не заважає ніщо; якщо такого нема (вузька спіраль) — миримося з тонкою кромкою скла, аби не заступало дно верхнього витка
        for (let pass = 0; pass < 3 && best < 1e8; pass++) { best = -1; bl = 0; if (pass === 1) P.length = 3;   // найдальша точка — лише побажання
          for (let l = 0; orb.pitch + l <= 1.42 || l === 0; l += 0.09) {
            const a = orb.pitch + l, h = Math.cos(a) * d, u = Math.sin(a) * d + 0.6; let c = 1e9; for (const p of P) { c = Math.min(c, sight(m, p[0], p[1] + 0.2, p[2], p[0] - sy * h, p[1] + u, p[2] - cy * h, pass > 1)); if (c < best) break; }
            if (c > best) { best = c; bl = l; } if (c > 1e8) break;
          } }
        L = bl + (bl > 0 ? 0.08 : 0); if (best < 1e8) near = Math.max(NEAR0 / tall(), Math.min(1, (best - 0.7) / d));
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
        orb.shut = false; for (const l of [orb.lift, orb.liftTo]) { const c = hard(l); if (l === orb.lift && c < 1e8 && orb.liftTo > l + 0.05) orb.shut = true; if (c < 1e8 && (c > 3 || l === orb.liftTo && orb.lift > l - 0.1)) orb.nearTo = Math.min(orb.nearTo, Math.max(NEAR0 / tall(), (c - 0.7) / D)); }
      }
    }
    if (orb.cut) { orb.cut = false; orb.lift = orb.liftTo; orb.near = orb.nearTo; orb.liftV = orb.nearV = 0; }
    // пружина без перельоту: рушає й зупиняється м'яко
    const wl = orb.liftTo > orb.lift || orb.fast ? orb.shut ? 11 : 5.5 : 1.8, wn = orb.nearTo < orb.near ? 6 : 1.8, q = Math.min(dt, 0.05);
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
    if (!orb.on || silent) { orb.init = false; orb.pitch = (mc && mc.pitch) || 0.42; if (silent) { orb.dist = (mc && mc.dist) || 11; orb.wall = null; orb.cutT = -9; } orb.subj = -1; orb.lift = orb.liftTo = orb.liftV = orb.nearV = orb.swT = orb.win.length = 0; orb.near = orb.nearTo = 1; }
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
      // новий лідер поза кадром — чекаємо лише мить, але не частіше, ніж раз на 2,5 с; у кадрі його й так видно — не поспішаємо
      const seen = orb.see.set(ST.rx[i], ST.ry[i], ST.rz[i]).project(G.camera), out = Math.abs(seen.x) > 0.92 || Math.abs(seen.y) > 0.92 || seen.z > 1;
      if (S.prog[i] - S.prog[was] < 4 && (orb.swT += dt) < (far || out ? ST.t - orb.cutT < 2.5 && ST.t > orb.cutT ? FARW : 0.25 : 0.9)) i = was; else orb.swT = 0;
    } else orb.swT = 0;
    if (i !== orb.subj) {
      orb.subj = i; orb.cutT = ST.t; orb.glide = orb.init ? 0.0001 : 1;
      // нова кулька далеко — монтажний перехід: раніше камера секунду летіла над порожнечею і в кадрі не було нікого
      if (orb.init && Math.hypot(ST.rx[i] - orb.p.x, ST.ry[i] - orb.p.y, ST.rz[i] - orb.p.z) > 24) { orb.p.set(ST.rx[i], ST.ry[i], ST.rz[i]); orb.glide = 1; orb.occT = 0; orb.cut = true; dissolve(); }
    }
    const x = ST.rx[i], y = ST.ry[i], z = ST.rz[i];
    // «Зима»: поки лідер у вирві й на стіні-пачинко — нерухомий план стіни спереду (ззаду її закриває сама плита)
    const mcam = S.map.raw.cam, wc = mcam && mcam.wall;
    if (wc && S.raceOn && S.zone[i] !== 2 && (S.zone[i] === 0 || S.idx[i] <= wc.to)) {
      const cam = G.camera, go = S.zone[i] === 0 ? 0 : 1; orb.wall = orb.wall == null || !orb.init ? go * 0 : orb.wall + (go - orb.wall) * (1 - Math.exp(-1.6 * dt)); const k = orb.wall;
      // спершу видно всю стіну, далі камера підходить і м'яко веде того, хто попереду
      const e = !orb.init ? 1 : 1 - Math.exp(-3 * dt), W = orb.wp; W[0] += (x - W[0]) * e; W[1] += (y - W[1]) * e; W[2] += (z - W[2]) * e;
      orb.p.set(x, y, z); orb.init = true; orb.yaw = mcam.yaw; orb.glide = 1;
      const lx = wc.look[0] + (W[0] - wc.look[0]) * k * 0.5, ly = wc.look[1] + (W[1] + 1.5 - wc.look[1]) * k * 0.85, lz = wc.look[2] + (W[2] - wc.look[2]) * k * 0.4, n = 1 - 0.4 * k;
      cam.position.set(lx + (wc.pos[0] - wc.look[0]) * n, ly + (wc.pos[1] - wc.look[1]) * n, lz + (wc.pos[2] - wc.look[2]) * n);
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

  // тінь — за точкою огляду; крок тіні кратний клітинці, щоб край не «кипів» під час руху
  // лідера закрив виток, борт чи стовпчик — навколо нього в перешкоді тане «вікно» (шейдер hole у mb3-look.js)
  function holeAt(h, dt) {
    const i = ST.racing && ST.racing.length && ST.phase !== 'intro' ? orb.on && orb.subj >= 0 && S.alive[orb.subj] && !S.fin[orb.subj] ? orb.subj : ST.racing[0] : -1; let on = 0;
    if (i >= 0 && S.zone[i] === 1) {
      const x = ST.rx[i], y = ST.ry[i], z = ST.rz[i], c = G.camera.position; h.x = x; h.y = y; h.z = z; const hp = LK.LOOK[mapId].holes, ar = S.map.raw.parts && (hp ? S.map.raw.parts[hp.find(k => { const a = S.map.raw.parts[k]; return a && S.idx[i] > a[0] - 6 && S.idx[i] < a[1] + 14; })] : LK.LOOK[mapId].stops && S.map.raw.parts.cave), q0 = S.idx[i];   // «Зима»: сніговий вал вищий за борт, а в печері кадр перетинають льодові арки
      on = ar && q0 > ar[0] - 6 && q0 < ar[1] + 14 || sight(S.map, x, y + (ar ? -0.3 : 0.2), z, c.x, c.y, c.z) < 1e8 ? 1 : 0;
      if (!on && G.pegSets) { const D = c.distanceTo(_pv.h.set(x, y, z)), P = S.map.pegs; for (let q = 0; q < P.length && !on; q++) { const p = P[q], ax = p.x - x, ay = p.y - y, az = p.z - z, t = (ax * (c.x - x) + ay * (c.y - y) + az * (c.z - z)) / D; if (t > 0.9 && t < D && G.pegOff[q] > -p.h && Math.hypot(ax - (c.x - x) * t / D, ay - (c.y - y) * t / D, az - (c.z - z) * t / D) < 0.8) on = 1; } }
    }
    h.w += (on - h.w) * (1 - Math.exp(-dt * (on > h.w ? 16 : 5))); if (h.w < 0.01) h.w = 0;
  }
  function updateSun(dt) {
    const L = G.cam.look, s = G.sun, U = LK.base().U, d = U.uSunD.value, q = 64 / 2048 * 8, x = Math.round(L.x / q) * q, y = Math.round(L.y / q) * q, z = Math.round(L.z / q) * q;
    s.target.position.set(x, y, z); s.position.set(x + d.x * 60, y + d.y * 60, z + d.z * 60); s.target.updateMatrixWorld(); U.uCam.value.copy(G.camera.position); U.uT.value = ST.t; holeAt(U.uHole.value, dt);
    if (G.halo.visible = !!(ST.racing && ST.racing.length && ST.phase !== 'intro')) {
      const i = ST.winI != null && S.fin[ST.winI] === 1 ? ST.winI : ST.racing[0]; const e = G.camera.matrixWorld.elements, up = 0; G.camera.updateMatrixWorld(); G.halo.position.set(ST.rx[i] + e[4] * up, ST.ry[i] + e[5] * up, ST.rz[i] + e[6] * up);
    }
  }

  function updateFx(dt) {
    if (G.boostTex) G.boostTex.offset.y -= dt * 2.4;   // шеврони біжать уперед
    updateSnow(dt); if (S.strikes.length) S.strikes.length = 0;
  }

  // ── цикл ──
  function loop(ts) {
    raf = requestAnimationFrame(loop);
    if (window.__mb3.paused) { lastTs = ts; return; }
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
    MB3Live.update(G, S, dt, S.subT - (1 - Math.min(1, acc / MB2Core.DT)) * MB2Core.DT); updateFx(dt); updateCamera(dt); updateSun(dt); labels();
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
    const ids = Object.keys(MAPS).filter(id => !MAPS[id].hidden && MB3Specs[id]);
    if (ids.length < 2) return Promise.resolve(ids[0]);
    dom.pickCards.innerHTML = ids.map((id, k) => { const m = MAPS[id];
      return '<button class="mb2-card" type="button" data-id="' + id + '" style="--pic:url(' + ASSET + 'maps/' + id + '.thumb.webp?v=' + m.v + ')">' +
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
  const shown = () => Object.keys(MAPS).filter(id => !MAPS[id].hidden && MB3Specs[id]), visible = () => !!dom && dom.root.classList.contains('visible');
  // шейдери сцени збирає сама відеокарта у своєму потоці, сторінка тим часом жива; далі один кадр «у шухляду» — добирає дрібне (тіні, сяйво)
  let warmed = null;
  async function compile() {
    const r = G.renderer, key = G.trackId + '/' + !!G.composer; if (warmed === key) return;
    if (r.compileAsync) { r.setRenderTarget(G.composer ? G.composer.readBuffer : null); let p; try { p = r.compileAsync(G.scene, G.camera); } finally { r.setRenderTarget(null); } await p; }
    warmed = key;
  }
  // сяйво має дев'ять власних шейдерів: без цього перший кадр чекав на кожен по 11 мс
  let glowed = false;
  async function compileGlow() {
    if (glowed || !G.bloom || !G.renderer.compileAsync) return; glowed = true;
    const r = G.renderer, B = G.bloom, cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), geo = new THREE.PlaneGeometry(2, 2), wait = []; geo.deleteAttribute('normal');   // нормаль міняє ключ програми — вийшла б інша, марна
    const go = (mats, rt) => { const q = new THREE.Scene(); for (const m of mats) if (m && m.isMaterial) q.add(new THREE.Mesh(geo, m)); r.setRenderTarget(rt); try { wait.push(r.compileAsync(q, cam)); } finally { r.setRenderTarget(null); } };
    go([B.materialHighPassFilter, ...(B.separableBlurMaterials || []), B.compositeMaterial], B.renderTargetBright); go([B.blendMaterial || B.materialCopy, B.basic || B._basic, G.composer.copyPass && G.composer.copyPass.material], null);
    await Promise.all(wait);
  }
  function stage(id, M) { gfxInit(); resize(); setupComposer(); ensureBalls(64); const keep = mapId; mapId = id; buildTrack(M); applyTheme(id, M); mapId = keep; }
  // навели на картку режиму — качаємо карти (разом ~1 МБ); вибрали режим — ще й готуємо сцену, поки стрімер тисне СТАРТ і обирає трасу
  let filesP = null, prepP = null;
  const files = () => filesP || (filesP = (async () => { for (const id of shown()) await loadMap(id); })().catch(() => { filesP = null; }));
  const breath = () => new Promise(ok => window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 250 }) : setTimeout(ok, 30));
  const idle = () => typeof phase === 'undefined' || phase === 'idle', wanted = () => visible() || idle() && (typeof gameMode === 'undefined' || gameMode === 'marbles');
  const prep = () => prepP || (prepP = (async () => {
    if (typeof THREE === 'undefined') return;
    ensureDom();     for (const id of shown()) { const M = await loadMap(id); await breath(); if (S || busy) return; if (!wanted()) { prepP = null; return; } stage(id, M); await compile(); await breath(); if (S || busy) return; if (!warmShot && G.composer) { warmShot = true; const T = tagLayer(), R = G.renderer; T.mesh.visible = true; const tg = R.compileAsync ? R.compileAsync(T.scene, G.camera) : R.compile(T.scene, G.camera); T.mesh.visible = false; await compileGlow(); await tg; await breath(); if (S || busy) return;
      // перший кадр — частинами: сцена з тінню, далі сяйво
      R.setRenderTarget(G.composer.readBuffer); R.render(G.scene, G.camera); R.setRenderTarget(null); await breath(); if (S || busy) return; G.composer.render(); } }
  })().catch(e => { prepP = null; console.warn('[mb3] підготовка', e); }));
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
    if (typeof THREE === 'undefined') return alert('Шарики: three.js не загрузился');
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
      M = await loadMap(mapId); if (gone()) return;
      stage(mapId, M); const ready = compile();
      loading('Жеребьёвка стартовых мест…');
      [order] = await Promise.all([rollPick(list, list.length, 'Шарики: стартовый порядок ' + list.length + ' шариков'), ready]);
    } catch (e) { if (gone()) return; console.error('[mb3] карта не загрузилась', e); alert('Шарики: не удалось загрузить трассу'); closeMarbles2Overlay(); return; }
    if (gone()) return;
    await begin(order, M, gone);
  }
  async function begin(order, M, gone) {
    newRace(order, M);
    setFree(false);
    setOrbit(1, true);   // камера одразу за лідером — без режисера
    await new Promise(ok => setTimeout(ok, 0)); if (gone()) return;   // розстановка й перший кадр — у різних задачах, щоб сторінка не завмирала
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
    if (typeof phase !== 'undefined' && phase === 'racing') phase = 'idle';
  }
  function isMarbles2Open() { return !!(dom && dom.root.classList.contains('visible')); }

  // прогрів кешу в app.js карт більше не чіпає: качаємо їх, лише коли режим навели чи вибрали (див. files/prep)
  window.MB2_ASSETS = [];
  window.startMarbles2Game = startMarbles2Game;
  window.closeMarbles2Overlay = closeMarbles2Overlay;
  window.isMarbles2Open = isMarbles2Open;
  // налагодження: ручний кадр, коли вкладка прихована
  window.__mb3 = { frame: dt => frame(dt || 1 / 60), get S() { return S; }, get ST() { return ST; }, get G() { return G; }, orb, sight: (...a) => sight(S.map, ...a),
    // локальний превʼю (tools/preview.mjs): кадр канваса → файл у тимчасовій теці
    snap: name => { frame(0.001); const data = dom.canvas.toDataURL('image/jpeg', 0.85);
      return fetch('/api/dev/snap', { method: 'POST', body: JSON.stringify({ name, data }) }).then(r => r.json()); } };
})();
