// ─────────────────────────────────────────────────────────────
//  БАТЛ РОЯЛЬ 2.0 — лобі на 3D-острові (Blender: blender/br_build.py → models/br/island.glb).
//  Правила ті самі: глядачі пишуть у чат координату (A1…J10) — десант падає в цю клітинку на парашуті;
//  стрімер стискає зону (фіолетовий шторм + стіна) і кидає червону зону (ракетний удар).
//  Вибулих розкидає фізика (ragdoll). Остання клітинка зони → фінал на арені (shootout.js, window.RSO).
//  Classic script після app.js. Контракт: startRoyale, closeRoyaleOverlay, royHandleMessage, royRender,
//  royaleShrinkZone, royaleRedZone, royLaunchFight, royNewGame, royToggleTestForm, royTest*.
//  Рушій — public/br/brcore.js (window.BR3).
// ─────────────────────────────────────────────────────────────

const RL_COLS = 'ABCDEFGHIJ';
const RL_N = 10;                        // 10×10 клітинок
// карта: острів 160×160 (типово) або велика 1×1 км (прототип; ?map=big чи localStorage.brMap = 'big', кнопка в тестовій панелі на локалці)
// Поки що доступна ЛИШЕ велика карта (власник 2026-12-10: «зроби поки щоб лише велика була доступна»).
// Вибір карти (rlMapPick, кнопка «Карта») лишився в коді — щоб повернути, достатньо RL_ONE_MAP = false.
// Острів для перевірок: лише на локальному сервері, адресою ?map=island.
const RL_ONE_MAP = true;
const RL_BIG = (() => { try {
  const m = /[?&]map=(big|island)\b/.exec(location.search);
  if (RL_ONE_MAP) return !(m && m[1] === 'island' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname));
  return m ? m[1] === 'big' : localStorage.getItem('brMap') === 'big';
} catch (e) { return true; } })();
if (RL_ONE_MAP) document.documentElement.classList.add('kp-onemap');   // ховає кнопки зміни карти
const RL_CELL = RL_BIG ? 102.4 : 16;    // світових одиниць на клітинку (острів — blender/br_island3.py, велика карта — blender/br_bigmap.py)
const RL_K = RL_CELL / 16;              // у скільки разів карта більша за острів: на це множаться всі «картові» відстані лобі (на острові = 1)
const RL_ZMIN = RL_BIG ? 0.02 : 0.17;   // найближчий зум камери лобі
const RL_HALF = RL_N * RL_CELL / 2;      // пів-сторони поля
const RL_SAVE_KEY = 'royaleState';
const RL_MIN_RADIUS = 0.5;
const RL_SHRINK_K = 0.62, RL_SHRINK_B = 0.3;
const RL_ANCHOR_R = 1.2;
const RL_MAX_PLAYERS = Infinity;        // без ліміту місць: заходять усі, поки вхід не закриє перша зона
const RL_LABEL_MAX = 60;                // до стількох живих — ніки над усіма
const RL_SCALE = 2.1;                   // бійці на острові трохи «мультяшно» великі — щоб читались на стрімі
const RL_ZONE_MS = 2400;

let rlPlayers = {};       // nick -> {nick, num, col, row, alive, dying, removed, died}
let rlZone = null;        // квадрат по клітинках: {cx, cy — центр (у клітинках), radius — половина сторони, stage}
let rlJoinLocked = false;
let rlPhase = 'idle';     // idle | playing | shootout | finished
let rlPendingFight = null;
let rlWinner = null;
let rlTestMode = false;    // тестова гра з ботами (олівець): переможець НЕ йде в список переможців
let rlNextNum = 1;
let rlDeathSeq = 0;
let rlRedBusy = false;
let rlZoneBusy = false;
let rlRedTimers = [];
let rlDom = null;
let rlRenderRAF = 0;
let rlSaveT = 0;
let rlRecent = new Map();
let rlHoverKey = null;

// ── Утиліти ──────────────────────────────────────────────────
function rlFloat() { return secureRandomInt(1000000) / 1000000; }
function rlClamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function rlAlive() { return Object.values(rlPlayers).filter(p => p.alive); }
function rlDist(c, r, cx, cy) { return Math.hypot(c - cx, r - cy); }
function rlInZone(c, r, z) { z = z || rlZone; return !z || (Math.abs(c - z.cx) <= z.radius - 0.5 + 1e-6 && Math.abs(r - z.cy) <= z.radius - 0.5 + 1e-6); }
// відстань від клітинки до квадрата зони (0 — всередині)
function rlZoneDist(c, r, z) { const dx = Math.max(0, Math.abs(c - z.cx) - (z.radius - 0.5)), dy = Math.max(0, Math.abs(r - z.cy) - (z.radius - 0.5)); return Math.hypot(dx, dy); }
function rlCoordName(c, r) { return RL_COLS[c] + (r + 1); }
function rlEsc(s) { return (typeof escapeHtml === 'function') ? escapeHtml(String(s)) : String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
function rlParseCoord(text) {
  const m = String(text || '').trim().match(/^([A-Ja-j])\s*([1-9]|10)$/);
  if (!m) return null;
  const col = RL_COLS.indexOf(m[1].toUpperCase()), row = parseInt(m[2], 10) - 1;
  if (col < 0 || row < 0 || row >= RL_N) return null;
  return { col, row };
}
function rlStatus(msg) {
  if (!rlDom || !rlDom.status) return;
  rlDom.status.textContent = msg; rlDom.status.title = msg;
  if (rlDom.toast) {
    rlDom.toast.textContent = msg; rlDom.toast.classList.remove('rl-show'); void rlDom.toast.offsetWidth; rlDom.toast.classList.add('rl-show');
    clearTimeout(rlDom._toastT); rlDom._toastT = setTimeout(() => rlDom.toast && rlDom.toast.classList.remove('rl-show'), 4200);
  }
}
// клітинка → світ
function rlWX(c) { return (c - (RL_N - 1) / 2) * RL_CELL; }
function rlWZ(r) { return (r - (RL_N - 1) / 2) * RL_CELL; }

// ── DOM ──────────────────────────────────────────────────────
function rlEnsureDom() {
  if (rlDom && rlDom.root && document.body.contains(rlDom.root)) return rlDom;
  const root = document.getElementById('royale-overlay');
  if (!root) return null;
  const q = id => document.getElementById(id);
  rlDom = {
    root,
    status: q('rl-status'), alive: q('rl-alive-n'), zoneChip: q('rl-zone-chip'), lockChip: q('rl-lock-chip'),
    aliveList: q('rl-alive-list'), deadList: q('rl-dead-list'), aliveCnt: q('rl-alive-cnt'), deadCnt: q('rl-dead-cnt'),
    stage: q('rl-stage'), map: q('rl-map'), tip: q('rl-tip'), banner: q('rl-banner'), bannerNick: q('rl-banner-nick'),
    zoneBtn: q('rl-zone-btn'), redBtn: q('rl-red-btn'), fightBtn: q('rl-fight-btn'),
    testForm: q('rl-test-form'), testArea: q('rl-test-area'), testMsg: q('rl-test-msg'), testPartBtn: q('rl-test-part-btn'),
    dAlive: q('rl-d-alive'), dZone: q('rl-d-zone'), dSeat: q('rl-d-seat'), dSeatK: q('rl-d-seat-k'), fightN: q('rl-fight-n'),
    dRing: q('rl-d-ring'), dSRing: q('rl-d-sring'), dZmap: q('rl-d-zmap'),
  };
  // гарячі клавіші панелі: Q — зона, W — ракети, E — фінал (за фізичною клавішею — працює й на кирилиці)
  if (!window._rlKeys) {
    window._rlKeys = true;
    window.addEventListener('keydown', e => {
      if (!rlDom || !rlDom.root.classList.contains('visible') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const so = document.getElementById('royale-shootout'); if (so && so.classList.contains('visible')) return;
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const btn = e.code === 'KeyQ' ? rlDom.zoneBtn : e.code === 'KeyW' ? rlDom.redBtn : e.code === 'KeyE' ? rlDom.fightBtn : null;
      if (!btn || btn.disabled) return;
      e.preventDefault(); btn.classList.add('rl-press'); setTimeout(() => btn.classList.remove('rl-press'), 160); btn.click();
    });
  }
  if (!q('rl-toast') && rlDom.stage) { const t = document.createElement('div'); t.id = 'rl-toast'; t.className = 'rl-toast'; rlDom.stage.appendChild(t); }
  rlDom.toast = q('rl-toast');
  if (rlDom.aliveList && !rlDom.aliveList._rlHooked) {
    for (const list of [rlDom.aliveList, rlDom.deadList]) {
      if (!list) continue;
      list._rlHooked = true;
      list.addEventListener('mouseover', e => {
        const row = e.target.closest('.rl-row'); if (!row) return;
        rlHoverCell(+row.dataset.c, +row.dataset.r, false);
      });
      list.addEventListener('mouseleave', () => rlUnhover());
    }
  }
  return rlDom;
}

// ══════════════════════════ 3D-ОСТРІВ (MOBA-подача) ══════════════════════════
// Острів зібрано в Blender (blender/br_island3.py → models/br/island3.glb + island_kit3.glb + island3.json, будинки й техніка —
// зі старого island_kit.glb): рельєф із вершинними кольорами, дерева/будинки/табір — інстансами набору (BR3.buildIsland). Бійці — анімований мультяшний солдат
// (models/br/soldier3.glb — боєць із текстурою й HK416 зі Sketchfab на нашому скелеті, blender/br_soldier3.py; анімації Idle, Run, Death, Wave…), під ногами — кольорове коло гравця, над головою — нік і смужка.
// Камера — зверху під кутом, як у MOBA: колесо — зум, тягнути мишею — рух, мінімапа зліва внизу.
const RV = { ready: false, loading: null, vis: new Map(), t: 0, last: 0, raf: 0, cam: { x: 0, z: 2, zoom: 1, tx: 0, tz: 2, tzoom: 1, focus: null, fp: null },
  plane: null, missiles: [], zoneAnim: null, redK: 0, redTarget: 0, red: null, drag: null };
const RL_SOLDIER_S = 1.7;                // на великому острові бійці «мультяшно» більші — щоб читались на стрімі
function rlGround(x, z) {
  const H = RV.hmap; if (!H) return 0;
  const fx = (x + H.e) / H.step, fz = (z + H.e) / H.step, n = H.n;
  const i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
  const h = H.h, a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
  return ((a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz) / 100;
}
function rlStand(x, z) { return Math.max(rlGround(x, z), -0.3); }

// матеріал солдата: вершинні кольори, пурпур (форма) → колір гравця
function rlSoldierMat(col) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, skinning: true });   // r128: скінінг вмикається в матеріалі
  m.userData.tint = { value: col.clone() };
  m.onBeforeCompile = sh => {
    sh.uniforms.uTint = m.userData.tint;
    sh.vertexShader = 'uniform vec3 uTint;\n' + sh.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.xyz = color.xyz;\n  if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = uTint;\n#endif');
  };
  m.customProgramCacheKey = () => 'br-soldier';
  return m;
}
// текстура кола під ногами (MOBA-кільце з легким сяйвом)
function rlRingTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 30, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.62, 'rgba(255,255,255,0.18)'); g.addColorStop(0.78, 'rgba(255,255,255,1)');
  g.addColorStop(0.86, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.beginPath(); x.arc(64, 64, 63, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
}

function rl3dInit() {
  if (RV.ready) return Promise.resolve(true);
  if (RV.loading) return RV.loading;
  if (typeof THREE === 'undefined' || !window.BR3 || !THREE.SkeletonUtils) return Promise.resolve(false);
  RV.loading = Promise.all([BR3.loadKit(), (RL_BIG ? BR3.loadBig() : BR3.loadIsland()), BR3.loadGLB(BR3.SOLD_GLB)]).then(([kit, isl, sold]) => {
    const host = rlDom.stage;
    const cv = document.createElement('canvas'); cv.className = 'rl-cv'; host.insertBefore(cv, host.firstChild);
    const R = BR3.makeRenderer(cv, { dpr: 1.5 });
    R.toneMappingExposure = 0.95;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, RL_BIG ? 2 : 1, 1600 * RL_K);
    const L = BR3.lights(scene, RL_BIG ? 700 : 150, 4096);
    L.hemi.intensity = 0.55; L.sun.intensity = 1.2; L.sun.color.set(0xfff0d0); BR3.focusSun(L.sun, 0, 0, RL_BIG ? 600 : 122);
    // острів: рельєф (сітка, шторм, червона зона), реквізит інстансами, вода, небо — спільна збірка з brcore.js
    const batch = BR3.NEXT && R.extensions.has('WEBGL_multi_draw');   // будинки, камені, поодинокі дерева — одним викликом на матеріал
    const I = BR3.buildIsland(scene, isl, RL_BIG ? { grid: true, sun: L.sun, chunk: 96, farSmall: 200, fogNear: 1600, fogFar: 2700, batch } : { grid: true, sun: L.sun, batch, fogNear: 330, fogFar: 780 });
    if (RL_BIG) BR3.ZU.uGridW.value = 0.45;
    // фінал б'ється прямо на острові — йому потрібні моделі, розстановка й типи колайдерів
    RV.isl = I; RV.hmap = I.hmap; RV.foot = I.foot; RV.terrain = I.terrain; RV.protos = I.protos; RV.place = I.place; RV.props = I.props; RV.kinds = I.kinds;
    RV.wall = BR3.zoneWall(true); RV.wall.visible = false; scene.add(RV.wall);
    // солдат-шаблон
    RV.soldier = sold; RV.clips = {}; sold.animations.forEach(a => RV.clips[a.name] = a);
    RV.chuteGeo = kit.geo.Chute; RV.crownGeo = kit.geo.Crown;
    RV.chuteMat = BR3.tintMat({ side: THREE.DoubleSide }); RV.crownMat = BR3.tintMat();
    // кола під ногами
    RV.rings = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.2, 3.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: rlRingTex(), transparent: true, depthWrite: false, toneMapped: false }), 800);
    for (let i = 0; i < 800; i++) RV.rings.setColorAt(i, new THREE.Color(1, 1, 1));   // до count=0: r128 створює instanceColor під поточний count
    RV.rings.count = 0; RV.rings.frustumCulled = false; RV.rings.renderOrder = 2; RV.rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(RV.rings);
    RV.fx = new BR3.Fx(scene, rlStand);
    RV.labels = new BR3.Labels(host);
    RV.plane = new THREE.Mesh(kit.geo.Plane, BR3.tintMat()); RV.plane.visible = false; RV.plane.castShadow = true; scene.add(RV.plane);
    RV.missileGeo = kit.geo.Missile; RV.missileMat = BR3.tintMat();
    RV.spot = new THREE.SpotLight(0xfff1c2, 0, 60, 0.35, 0.6, 1.2); scene.add(RV.spot); scene.add(RV.spot.target);
    RV.list = [];
    Object.assign(RV, { R, scene, camera, L, cv, ready: true });
    rlMinimapInit(host);
    host.addEventListener('mousemove', rlMouseMove);
    host.addEventListener('mouseleave', () => { rlUnhover(); RV.drag = null; });
    host.addEventListener('mousedown', e => { if (e.target === RV.cv || e.target.classList.contains('br-labels')) RV.drag = { x: e.clientX, y: e.clientY, cx: RV.cam.tx, cz: RV.cam.tz, moved: false }; });
    window.addEventListener('mouseup', () => { RV.drag = null; });
    host.addEventListener('wheel', e => { e.preventDefault(); RV.cam.tzoom = Math.max(RL_ZMIN, Math.min(1, RV.cam.tzoom * (e.deltaY > 0 ? 1.12 : 0.89))); }, { passive: false });
    window.addEventListener('resize', rlResize3d);
    rlResize3d();
    rlSnapMinimap();
    rlSync3d(true);
    return true;
  }).catch(e => { console.warn('[royale] 3D не завантажилось', e); RV.loading = null; return false; });
  return RV.loading;
}
function rlResize3d() {
  if (!RV.ready) return;
  const r = rlDom.stage.getBoundingClientRect(), w = Math.max(10, r.width | 0), h = Math.max(10, r.height | 0);
  RV.R.setSize(w, h, false); RV.camera.aspect = w / h; RV.camera.updateProjectionMatrix();
  RV.labels.resize(w, h); RV.w = w; RV.h = h;
  // «весь острів»: найменша дистанція, за якої сітка (з полями) у кадрі; острів центруємо у вільній зоні між верхом
  // і доком (док знизу перекриває кадр, тож карту трохи піднято — без порожнечі зверху)
  const cam = RV.camera, pos = new THREE.Vector3(), look = new THREE.Vector3(), p = new THREE.Vector3();
  const dk = document.getElementById('rl-dock'), dr = dk && dk.offsetParent ? dk.getBoundingClientRect() : null;
  const dockPx = dr && dr.height ? Math.max(0, r.bottom - dr.top) : 0;
  const yTop = 0.95, yBot = -1 + 2 * (dockPx + 10) / h, yMid = (yTop + yBot) / 2;   // низ кадру — над доком: нижній ряд клітинок і букви колонок видно повністю
  const span = (hz) => { rlCamPose(0, hz, 1, pos, look); cam.position.copy(pos); cam.lookAt(look); cam.updateMatrixWorld(true);
    let y0 = 9, y1 = -9, xm = 0;
    for (const [x, z] of [[-RL_HALF - 8 * RL_K, -RL_HALF - 7 * RL_K], [RL_HALF + 8 * RL_K, -RL_HALF - 7 * RL_K], [-RL_HALF - 8 * RL_K, RL_HALF + 8 * RL_K], [RL_HALF + 8 * RL_K, RL_HALF + 8 * RL_K]]) { p.set(x, 1, z).project(cam); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); xm = Math.max(xm, Math.abs(p.x)); }
    return { y0, y1, xm }; };
  let lo = 40 * RL_K, hi = 1000 * RL_K, homeZ = 2;
  for (let it = 0; it < 30; it++) {
    const D = (lo + hi) / 2; RV.Dfit = D;
    // зсув погляду так, щоб середина острова припала на середину вільної зони
    let a = -70 * RL_K, b = 100 * RL_K;
    for (let k = 0; k < 22; k++) { const m = (a + b) / 2, S = span(m); if ((S.y0 + S.y1) / 2 < yMid) a = m; else b = m; }
    const hz = (a + b) / 2, S = span(hz);
    if (S.xm <= 0.96 && S.y1 <= yTop && S.y0 >= yBot) { hi = D; homeZ = hz; } else lo = D;
  }
  RV.Dfit = hi;
  const wasHome = Math.abs(RV.cam.tz - (RV.homeZ == null ? 2 : RV.homeZ)) < 0.01 && Math.abs(RV.cam.tx) < 0.01;
  RV.homeZ = homeZ;
  if (wasHome) { RV.cam.tz = homeZ; RV.cam.z = homeZ; }
}
function rlLoop() {
  RV.raf = 0;
  if (!RV.ready || rlPhase === 'idle') { BR3.sndLoop('br-amb', 0, 0.5); return; }
  const shootout = document.getElementById('royale-shootout');
  const paused = shootout && shootout.classList.contains('visible');
  if (!paused) { const sg = rlDom.stage; if (Math.abs(sg.offsetWidth - RV.w) > 1 || Math.abs(sg.offsetHeight - RV.h) > 1) rlResize3d(); }   // поворот телефона: resize буває раніше за нові розміри
  BR3.sndLoop('br-amb', !paused && rlDom.stage && rlDom.stage.offsetParent ? 0.035 : 0, 0.8);   // атмосфера острова (прибій, птахи, вітер) — поки лобі на екрані
  const now = performance.now(), dt = Math.min(0.05, (now - (RV.last || now)) / 1000); RV.last = now;
  if (!paused) {
    RV.t += dt; rlStep3d(dt);
    // великий натовп: карта тіней (весь острів + кожен солдат ще раз) — раз на 2–3 кадри; сонце нерухоме, тож на око різниці немає, а це ~3–4 мс кадру
    const sh = RV.R.shadowMap, skip = RV.list.length > 300 ? 3 : RV.list.length > 150 ? 2 : 1;
    if (skip > 1) { sh.autoUpdate = false; sh.needsUpdate = RV.fr % skip === 0; }
    RV.R.render(RV.scene, RV.camera);
    sh.autoUpdate = true;   // фінал і знімок мінімапи малюють тим самим рендерером — їм тіні щокадру
    rlDrawLabels(); rlDrawMinimap();
  }
  if (!RV.raf) RV.raf = requestAnimationFrame(rlLoop);   // якщо посеред кадру спрацював rlKick(), наступний кадр уже стоїть у черзі — другий цикл рендеру не запускаємо (раніше їх ставало дедалі більше, і FPS падав удвічі-утричі)
}
function rlKick() { if (!RV.raf && RV.ready) { RV.last = performance.now(); RV.raf = requestAnimationFrame(rlLoop); } }

// ── камера: MOBA-кут; зум колесом, рух мишею/мінімапою, на переможця — наїзд ──
const _rlV = new THREE.Vector3(), _rlV2 = new THREE.Vector3(), _rlP = { x: 0, y: 0, z: 0 };
const RL_PITCH = 0.98;   // ~56° вниз
function rlCamPose(cx, cz, zoom, out, look) {
  const D = (RV.Dfit || 230) * zoom;
  const ly = RL_BIG && zoom < 0.999 ? (RV.cam.ly || 1) : 1;   // велика карта: зблизька дивимось на висоту рельєфу, а не на рівень моря
  look.set(cx, ly, cz);
  out.set(cx, ly + Math.sin(RL_PITCH) * D, cz + Math.cos(RL_PITCH) * D);
  return D;
}
function rlCamera(dt) {
  const C = RV.cam, k = Math.min(1, dt * 5);
  const F = C.focus ? RV.vis.get(C.focus) : null;
  if (F) { C.tx = F.x; C.tz = F.z + (RL_BIG ? 0.5 : 1); C.tzoom = RL_BIG ? 0.024 : 0.2; }
  const lim = (RL_HALF + 5 * RL_K) * (1 - C.tzoom) + 4 * RL_K;
  C.tx = Math.max(-lim, Math.min(lim, C.tx)); C.tz = Math.max(-lim, Math.min(Math.max(lim + 6 * RL_K, (RV.homeZ == null ? 2 : RV.homeZ) + 1), C.tz));
  C.x += (C.tx - C.x) * k; C.z += (C.tz - C.z) * k; C.zoom += (C.tzoom - C.zoom) * k;
  if (RL_BIG) { const w = rlClamp((0.8 - C.zoom) / 0.5, 0, 1), ty = 1 + Math.max(0, rlGround(C.x, C.z)) * w; C.ly = C.ly == null ? ty : C.ly + (ty - C.ly) * k; }
  const pos = _rlV, look = _rlV2;
  const D = rlCamPose(C.x, C.z, C.zoom, pos, look);
  if (RL_BIG) {
    // туман і далека вода — від дистанції камери (згори видно всю карту, зблизька — глибина); тіні різкіші там, куди дивимось
    const f = RV.scene.fog; f.near = Math.max(350, D * 1.1); f.far = f.near + 1100; BR3.ZU.uWFar.value.set(f.near * 0.8, f.far);
    // ближня площина — від дистанції камери: з near = 2 м на віддалі 2+ км точності буфера глибини бракувало,
    // і вода «проїдала» мости й береги (мерехтіло саме на найдальшому зумі)
    { const cam = RV.camera, nr = Math.max(2, D * 0.12); if (Math.abs(nr - cam.near) > cam.near * 0.04) { cam.near = nr; cam.updateProjectionMatrix(); } }
    const half = Math.max(60, Math.min(600, D * 0.7));
    if (!RV.sunD || Math.abs(half - RV.sunD) > RV.sunD * 0.1 || Math.hypot(C.x - RV.sunX, C.z - RV.sunZ) > RV.sunD * 0.25) { RV.sunD = half; RV.sunX = C.x; RV.sunZ = C.z; BR3.focusSun(RV.L.sun, C.x, C.z, half); }
  }
  const sh = RV.fx.shake * (RV.sk || 1);
  if (sh > 0) { pos.x += (Math.random() - 0.5) * sh * 1.4; pos.y += (Math.random() - 0.5) * sh; pos.z += (Math.random() - 0.5) * sh * 1.4; }
  RV.camera.position.copy(pos); RV.camera.lookAt(look);
}

// ── бійці ──
function rlSpotIn(c, r, nick) {
  const x0 = rlWX(c), z0 = rlWZ(r), others = [];
  RV.vis.forEach(v => { if (!v.dead && v.c === c && v.r === r && v.nick !== nick) others.push(v); });
  // будівлі поруч із клітинкою — один раз на клітинку (на великій карті їх тисячі)
  const fk = c * 16 + r, fc = RV.footC || (RV.footC = {}), fm = RL_BIG ? 2.5 : 0.8, md0 = 3.5 * RL_K;
  const FL = fc[fk] || (fc[fk] = RV.foot.filter(f => Math.abs(f[0] - x0) < RL_CELL * 0.5 + f[2] + 3 && Math.abs(f[1] - z0) < RL_CELL * 0.5 + f[2] + 3));
  let best = null, bestS = -1e9;
  for (let k = 0; k < 26; k++) {
    const x = x0 + (Math.random() - 0.5) * RL_CELL * 0.84, z = z0 + (Math.random() - 0.5) * RL_CELL * 0.84;
    let s = 0;
    for (const f of FL) { const d = Math.hypot(x - f[0], z - f[1]) - f[2]; if (d < fm) s -= (fm - d) * 5; }
    let md = 99; for (const o of others) md = Math.min(md, Math.hypot(x - o.tx, z - o.tz));
    s += Math.min(md, md0) * 1.6 / RL_K;
    if (rlGround(x, z) < 0.15) s -= 5;
    if (s > bestS) { bestS = s; best = { x, z }; }
  }
  return best;
}
function rlVisAdd(p, drop) {
  const sp = rlSpotIn(p.col, p.row, p.nick);
  const col = BR3.colorOf(p.nick);
  const uni = new THREE.Color().setHSL(BR3.hue(p.nick) / 360, 0.85, 0.36);   // форма — насиченіша й темніша за нік
  const o = THREE.SkeletonUtils.clone(RV.soldier.scene);
  const mat = rlSoldierMat(uni); mat.map = BR3.soldMap(RV.soldier);
  let head = null;
  let skel = null;
  o.traverse(n => { if (n.isMesh) { n.material = mat; n.castShadow = true; n.frustumCulled = false; if (n.isSkinnedMesh) skel = n.skeleton; } if (n.isBone && /^Head$/.test(n.name)) head = n; });
  o.scale.setScalar(RL_SOLDIER_S * (RV.sk || 1));
  RV.scene.add(o);
  const mixer = new THREE.AnimationMixer(o);
  const v = { nick: p.nick, num: p.num, c: p.col, r: p.row, tx: sp.x, tz: sp.z, x: sp.x, z: sp.z, y: rlStand(sp.x, sp.z), yaw: (Math.random() - 0.5) * 1.2,
    col, css: BR3.cssOf(p.nick), obj: o, mat, mixer, head, act: null, mode: 'stand', dead: false, born: RV.t, vy: 0, vx: 0, vz: 0, air: false, pose: true };
  // кістки (43 матриці + завантаження в текстуру) — лише коли поза справді змінилась: при 300+ гравцях це ~5 мс на кадр
  if (skel) { const up = skel.update; skel.update = function () { if (v.pose) { v.pose = false; up.call(skel); } }; }
  if (drop) {
    v.mode = 'chute'; v.y += (30 + Math.random() * 8) * RL_K; v.drop = 1;
    const cm = rlSoldierMat(uni); cm.side = THREE.DoubleSide;
    v.chute = new THREE.Mesh(RV.chuteGeo, cm); v.chute.scale.setScalar(0.01); o.add(v.chute); v.chute.position.set(0, 1.55, 0);
    BR3.snd && BR3.snd('br-chute', 0.3, 1, 150);
  }
  rlPlay(v, drop ? 'Wave' : 'Idle');
  RV.vis.set(p.nick, v); RV.list.push(v);
  return v;
}
function rlPlay(v, name, once) {
  const clip = RV.clips[name]; if (!clip) return;
  if (v.actName === name) return;
  const a = v.mixer.clipAction(clip);
  a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = !!once;
  if (v.act) a.crossFadeFrom(v.act, 0.18, false);
  a.play(); v.act = a; v.actName = name;
}
function rlVisRemove(v) {
  RV.scene.remove(v.obj); v.mixer.stopAllAction(); v.mat.dispose();
  RV.vis.delete(v.nick);
  const i = RV.list.indexOf(v); if (i >= 0) RV.list.splice(i, 1);
}
// тіло вибитого прибираємо зі сцени (сам запис лишається — за ним список і повернення в гру)
function rlVisGone(v) { v.gone = true; v.air = false; v.obj.visible = false; RV.scene.remove(v.obj); v.mixer.stopAllAction(); }
function rlSync3d(initial) {
  if (!RV.ready) return;
  const seen = new Set();
  Object.values(rlPlayers).forEach(p => {
    seen.add(p.nick);
    let v = RV.vis.get(p.nick);
    if (p.removed) { if (v) { RV.fx.dust(new THREE.Vector3(v.x, v.y, v.z), 0.6); rlVisRemove(v); } return; }
    if (!v) { v = rlVisAdd(p, !initial && p.alive); if (!p.alive) rlVisDie(v, null, true); return; }
    if (p.alive && (v.c !== p.col || v.r !== p.row) && !v.dead) { v.c = p.col; v.r = p.row; const sp = rlSpotIn(p.col, p.row, p.nick); v.tx = sp.x; v.tz = sp.z; }
    if (!p.alive && !v.dead) rlVisDie(v, null, initial);
    if (p.alive && v.dead) { rlVisRemove(v); rlVisAdd(p, false); }
  });
  RV.vis.forEach((v, nick) => { if (!seen.has(nick)) rlVisRemove(v); });
  const w = rlWinner && rlPhase === 'finished' ? RV.vis.get(rlWinner) : null;
  RV.list.forEach(v => {
    const on = v === w;
    if (on && !v.crown && v.head) { v.crown = new THREE.Mesh(RV.crownGeo, RV.crownMat); v.crown.position.set(0, 0.62, 0); v.crown.scale.setScalar(1.35); v.head.add(v.crown); }
    if (!on && v.crown) { v.crown.parent && v.crown.parent.remove(v.crown); v.crown = null; }
  });
  if (w && RV.cam.focus !== w.nick) { RV.cam.focus = w.nick; RV.fx.confetti(new THREE.Vector3(w.x, w.y + 4 * (RV.sk || 1), w.z), 140, 10); }
  if (!w) RV.cam.focus = null;
  rlKick();
}
// смерть: анімація падіння + фізичний відкид (вибух/блискавка)
function rlVisDie(v, cause, quiet) {
  if (v.dead) return;
  v.dead = true; v.diedT = RV.t; v.mode = 'dead';
  if (v.chute) { v.obj.remove(v.chute); v.chute = null; }
  if (v.drop) { v.y = rlStand(v.x, v.z); v.drop = 0; }
  rlPlay(v, 'Death', true);
  if (quiet) { v.diedT = RV.t - 99; rlVisGone(v); return; }   // вибитий давно (сторінку оновили) — тіла вже нема
  let dx = (Math.random() - 0.5), dz = (Math.random() - 0.5), k = 4, up = 7; const sk = v.gk = RV.sk || 1;
  if (cause && cause.from) {
    dx = v.x - cause.from.x; dz = v.z - cause.from.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    if (cause.kind === 'boom') { k = Math.max(9, 26 - L / sk * 1.2); up = 15 + Math.random() * 7; } else { k = 7; up = 8; }
  }
  v.vx = dx * k * sk; v.vz = dz * k * sk; v.vy = up * sk; v.air = true; v.spin = (Math.random() - 0.5) * 12;
  v.yaw = Math.atan2(-dx, -dz);   // падає навзнак від удару
}

const _rlTmp = new THREE.Vector3(), _rlM4 = new THREE.Matrix4(), _rlQ = new THREE.Quaternion(), _rlS = new THREE.Vector3(), _rlY = new THREE.Vector3(0, 1, 0);
function rlStep3d(dt) {
  const t = RV.t;
  BR3.ZU.uTime.value = t;
  RV.isl.step(dt, RV.camera);
  // велика карта: фігурки здалеку великі (як фішки на мапі), зблизька — справжнього зросту; на острові sk = 1
  const sk = RL_BIG ? Math.max(1 / RL_SOLDIER_S, RL_K * Math.pow(Math.min(1, RV.cam.zoom), 0.8)) : 1, skCh = sk !== RV.sk;
  RV.sk = sk; RV.fx.S = sk;
  // зона
  const Z = RV.zoneAnim;
  let zc = null;
  if (Z) {
    const k = Math.min(1, (performance.now() - Z.t0) / Z.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    zc = { cx: Z.a.cx + (Z.b.cx - Z.a.cx) * e, cy: Z.a.cy + (Z.b.cy - Z.a.cy) * e, radius: Z.a.radius + (Z.b.radius - Z.a.radius) * e };
    if (k >= 1) { RV.zoneAnim = null; const d = Z.done; Z.done = null; if (d) d(); }
  } else zc = rlZone;
  RV.zc = zc;
  if (zc) {
    const X = rlWX(zc.cx), Zz = rlWZ(zc.cy), Rr = zc.radius * RL_CELL;
    BR3.ZU.uZone.value.set(X, Zz, Rr, 1);
    RV.wall.visible = true; RV.wall.position.set(X, -3 * RL_K, Zz); RV.wall.scale.set(Rr * Math.SQRT2, 36 * RL_K, Rr * Math.SQRT2);
  } else { BR3.ZU.uZone.value.w = 0; RV.wall.visible = false; }
  BR3.ZU.uGrid.value = 1; BR3.ZU.uZoneSq.value = 1;
  RV.redK += (RV.redTarget - RV.redK) * Math.min(1, dt * 5);
  if (RV.red) BR3.ZU.uRed.value.set(rlWX(RV.red.cx), rlWZ(RV.red.cy), RV.red.radius * RL_CELL, RV.redK * (0.75 + 0.25 * Math.sin(t * 9)));
  else BR3.ZU.uRed.value.w = 0;
  // ракети
  for (let i = RV.missiles.length - 1; i >= 0; i--) {
    const m = RV.missiles[i]; m.t += dt;
    const k = Math.min(1, Math.max(0, m.t) / m.dur);
    m.mesh.position.set(m.x + m.dx * (1 - k), m.gy + 60 * RL_K * (1 - k * k), m.z + m.dz * (1 - k));
    if (m.t > 0 && Math.random() < 0.9) RV.fx.trail(_rlTmp.copy(m.mesh.position).add(new THREE.Vector3(0, 2.5 * sk, 0)));
    if (k >= 1) {
      RV.scene.remove(m.mesh); RV.missiles.splice(i, 1);
      const at = new THREE.Vector3(m.x, m.gy, m.z);
      RV.fx.boom(at, 1.5); BR3.snd('br-boom', 0.75, 0.85 + Math.random() * 0.3, 60);
      if (m.onHit) m.onHit(at);
    }
  }
  // літак
  if (RV.plane.visible) {
    const P = RV.planeFly; P.t += dt; const k = P.t / P.dur;
    if (k >= 1) RV.plane.visible = false;
    else { RV.plane.position.set(P.ax + (P.bx - P.ax) * k, 78 * RL_K, P.az + (P.bz - P.az) * k); RV.plane.rotation.set(0, P.yaw, Math.sin(RV.t * 0.8) * 0.06); RV.plane.scale.setScalar(1.15 * RL_K); }
  } else if (!rlJoinLocked && rlPhase === 'playing' && Object.keys(rlPlayers).length && RV.t - (RV.planeAt || -99) > 26) rlFlyPlane();
  // бійці
  let ri = 0, fresh = 0;
  const crowd = RV.list.length > 150; RV.fr = (RV.fr || 0) + 1;
  for (const v of RV.list) {
    if (v.gone) continue;
    const gk = v.dead ? BR3.goneK(RV.t - v.diedT) : 0; if (gk >= 1) { rlVisGone(v); continue; }
    if (v.dead) {
      if (v.air) {
        v.vy -= 30 * (v.gk || 1) * dt; v.x += v.vx * dt; v.z += v.vz * dt; v.y += v.vy * dt;
        const gy = rlStand(v.x, v.z);
        if (v.y <= gy) { v.y = gy; if (v.vy < -6 * (v.gk || 1)) { v.vy = -v.vy * 0.25; v.vx *= 0.5; v.vz *= 0.5; RV.fx.dust(new THREE.Vector3(v.x, gy, v.z), 0.5); } else { v.air = false; v.vy = 0; } }
      }
    } else if (v.mode === 'chute') {
      const gy = rlStand(v.x, v.z);
      v.y -= dt * (10 + Math.sin(t * 2 + v.num) * 1.4) * RL_K; v.yaw += dt * 0.5;
      if (v.chute) { const c = Math.min(1, v.chute.scale.x + dt * 3); v.chute.scale.setScalar(c); v.chute.rotation.z = Math.sin(t * 2 + v.num) * 0.08; }
      if (v.y <= gy) {
        v.y = gy; v.mode = 'stand'; v.drop = 0; v.yaw = (Math.random() - 0.5) * 1.2;
        if (v.chute) { v.obj.remove(v.chute); v.chute = null; }
        rlPlay(v, 'Idle'); RV.fx.dust(new THREE.Vector3(v.x, gy, v.z), 0.7);
        if (fresh++ < 3) BR3.snd('br-land', 0.35, 0.9 + Math.random() * 0.3, 90);
      }
    } else {
      const dx = v.tx - v.x, dz = v.tz - v.z, d = Math.hypot(dx, dz);
      if (d > 0.3) {
        // швидка перебіжка: база 22 од./с (~пів секунди на клітинку), на далеку відстань — розгін, тож навіть через увесь острів ≈ 2 с
        const vel = Math.max(22 * RL_K, d * 1.7), sp = Math.min(d, dt * vel);
        v.x += dx / d * sp; v.z += dz / d * sp; v.y = rlStand(v.x, v.z);
        const want = Math.atan2(dx, dz); let a = want - v.yaw; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; v.yaw += a * Math.min(1, dt * 14);
        if (v.mode !== 'run') { v.mode = 'run'; rlPlay(v, 'Run'); }
        if (v.act) v.act.timeScale = Math.min(2.4, Math.max(1.4, vel / (16 * RL_K)));   // ноги встигають за швидкістю
      } else if (v.mode === 'run') { v.mode = 'stand'; rlPlay(v, 'Idle'); }
      if (v.crown && v.actName !== 'Wave') rlPlay(v, 'Wave');
      if (!v.crown && v.actName === 'Wave' && v.mode === 'stand') rlPlay(v, 'Idle');
    }
    // багато бійців: ті, що стоять, анімуються через кадр-два (з накопиченим dt), мертві після падіння — взагалі ні
    v.mdt = (v.mdt || 0) + dt;
    if (!crowd || (v.dead ? RV.t - v.diedT < 2.5 : v.mode !== 'stand' || (RV.fr + v.num) % 3 === 0)) { v.mixer.update(v.mdt); v.mdt = 0; v.pose = true; }
    if (v.px !== v.x || v.py !== v.y || v.pz !== v.z || v.pyaw !== v.yaw) { v.px = v.x; v.py = v.y; v.pz = v.z; v.pyaw = v.yaw; v.pose = true; }
    v.obj.position.set(v.x, v.y - gk * BR3.GONE_SINK * sk, v.z); v.obj.rotation.set(0, v.yaw, 0); if (gk > 0) v.pose = true;
    if (skCh) { v.obj.scale.setScalar(RL_SOLDIER_S * sk); v.pose = true; }
    // кільце
    if (!v.dead || RV.t - v.diedT < 1.2) {
      const gy = rlStand(v.x, v.z) + 0.07 + (sk - 1) * 0.1, sc = sk * (v.dead ? 1 - (RV.t - v.diedT) / 1.2 : (v.mode === 'chute' ? 0.6 + 0.4 * Math.sin(t * 6) : 1));
      _rlQ.identity(); _rlS.set(sc, 1, sc); _rlTmp.set(v.x, gy, v.z);
      RV.rings.setMatrixAt(ri, _rlM4.compose(_rlTmp, _rlQ, _rlS)); RV.rings.setColorAt(ri, v.dead ? BR3.C.red : v.col); ri++;
    }
  }
  RV.rings.count = ri; RV.rings.instanceMatrix.needsUpdate = true; if (RV.rings.instanceColor) RV.rings.instanceColor.needsUpdate = true;
  RV.fx.step(dt, RV.camera);
  const W = RV.cam.focus ? RV.vis.get(RV.cam.focus) : null;
  if (W) {
    RV.spot.intensity += (2.2 - RV.spot.intensity) * Math.min(1, dt * 2); RV.spot.distance = 60 * sk; RV.spot.position.set(W.x, W.y + 22 * sk, W.z + 4 * sk); RV.spot.target.position.set(W.x, W.y, W.z);
    if (RV.t - (RV.lastConf || 0) > 2.2) { RV.lastConf = RV.t; RV.fx.confetti(new THREE.Vector3(W.x, W.y + 5 * sk, W.z), 50, 12); }
  } else RV.spot.intensity *= 0.9;
  rlCamera(dt);
  { const c = RV.camera; c.updateMatrixWorld(); _rlFrM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); _rlFr.setFromProjectionMatrix(_rlFrM);
    for (const v of RV.list) {
      if (v.gone) continue;
      _rlSph.center.set(v.x, v.y + (v.mode === 'chute' ? 2.5 : 1) * sk, v.z); _rlSph.radius = (v.mode === 'chute' ? 6 : 4) * sk; v.obj.visible = _rlFr.intersectsSphere(_rlSph);
    } }
}
const _rlFr = new THREE.Frustum(), _rlFrM = new THREE.Matrix4(), _rlSph = new THREE.Sphere();
function rlFlyPlane() {
  RV.planeAt = RV.t;
  const a = Math.random() * Math.PI * 2, R = RL_HALF * 2;
  const ax = Math.cos(a) * R, az = Math.sin(a) * R;
  RV.planeFly = { ax, az, bx: -ax, bz: -az, t: 0, dur: 14, yaw: Math.atan2(-ax - ax, -az - az) };
  RV.plane.visible = true; BR3.snd('br-plane', 0.3, 1, 1000);
}

// ── ніки (MOBA: нік + сегментна смужка в кольорі гравця) і осі ──
function rlDrawLabels() {
  const Lb = RV.labels, c = Lb.begin(), cam = RV.camera, P = _rlP;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = '800 16px Unbounded, Manrope, sans-serif';
  c.lineJoin = 'round';
  // підпис кожної клітинки (A1…J10) у її куті — глядачам легше назвати місце в чаті; розмір шрифту — від масштабу карти на екрані
  {
    const cs = rlWX(1) - rlWX(0); let px = 0;
    if (Lb.project(cam, _rlV.set(0, 0.5, 0), P)) { const x0 = P.x; if (Lb.project(cam, _rlV.set(cs, 0.5, 0), P)) px = Math.abs(P.x - x0); }
    if (px > 30) {
      c.font = '700 ' + Math.round(Math.max(10, Math.min(22, px * 0.19))) + 'px Unbounded, Manrope, sans-serif'; c.lineWidth = 3;
      for (let r = 0; r < RL_N; r++) for (let q = 0; q < RL_N; q++) {
        const wx = rlWX(q) - cs * 0.28, wz = rlWZ(r) - cs * 0.34;
        if (!Lb.project(cam, _rlV.set(wx, Math.max(0.6, rlGround(wx, wz)) + 0.4, wz), P)) continue;
        const s = rlCoordName(q, r);
        c.strokeStyle = 'rgba(10,20,30,0.45)'; c.strokeText(s, P.x, P.y); c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText(s, P.x, P.y);
      }
    }
  }
  const alive = RV.list.filter(v => !v.dead);
  const many = alive.length > RL_LABEL_MAX && RV.cam.zoom > 0.6;
  const now = performance.now(), hover = rlHoverKey;
  const items = [];
  for (const v of RV.list) {
    if (v.dead) {
      const age = RV.t - (v.diedT || 0); if (age > 3) continue;
      if (Lb.project(cam, _rlV.set(v.x, v.y + 3 * (RV.sk || 1), v.z), P)) items.push({ x: P.x, y: P.y - age * 10, z: P.z, v, dead: 1, a: Math.max(0, 1 - age / 3) });
      continue;
    }
    const recent = (now - (rlRecent.get(v.nick) || 0)) < 5000 || v.mode === 'chute';
    if (many && !recent && hover !== v.c + ',' + v.r && !v.crown) continue;
    if (Lb.project(cam, _rlV.set(v.x, v.y + 2.75 * RL_SOLDIER_S * (RV.sk || 1), v.z), P)) items.push({ x: P.x, y: P.y, z: P.z, v });
  }
  items.sort((a, b) => b.z - a.z);
  const fs = Math.round(Math.max(10, Math.min(14, 13 / Math.sqrt(RV.cam.zoom))));
  for (const it of items) {
    const v = it.v;
    c.globalAlpha = it.a == null ? 1 : it.a;
    c.font = '800 ' + fs + 'px Manrope, system-ui, sans-serif';
    c.lineWidth = 3.5; c.strokeStyle = 'rgba(8,10,16,0.85)';
    const txt = it.dead ? '✕ ' + v.nick : v.nick;
    c.strokeText(txt, it.x, it.y - 9); c.fillStyle = it.dead ? '#ff8a8a' : (v.crown ? '#ffd23f' : '#fff'); c.fillText(txt, it.x, it.y - 9);
    if (!it.dead) {   // сегментна смужка
      const W = Math.max(34, Math.min(64, c.measureText(v.nick).width)), H = 5, x0 = it.x - W / 2, y0 = it.y;
      c.fillStyle = 'rgba(8,10,16,0.85)'; c.fillRect(x0 - 1.5, y0 - 1.5, W + 3, H + 3);
      c.fillStyle = v.css; c.fillRect(x0, y0, W, H);
      c.fillStyle = 'rgba(0,0,0,0.45)'; for (let k = 1; k < 5; k++) c.fillRect(x0 + W * k / 5 - 0.5, y0, 1, H);
    }
  }
  c.globalAlpha = 1;
}

// ── мінімапа (знімок острова згори + сітка, зона, гравці, рамка камери) ──
const RL_MM = 2 * (RL_HALF + 13 * RL_K);       // сторона знімка мінімапи у світових одиницях
function rlMinimapInit(host) {
  let mm = document.getElementById('rl-minimap');
  if (!mm) {
    mm = document.createElement('div'); mm.id = 'rl-minimap'; mm.className = 'rl-minimap';
    mm.innerHTML = '<canvas></canvas><button class="rl-mm-home" type="button" title="Весь остров">Весь остров</button>';
    host.appendChild(mm);
  }
  RV.mm = { el: mm, cv: mm.querySelector('canvas'), img: null };
  const go = e => {
    const r = RV.mm.cv.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, w = (e.clientY - r.top) / r.height;
    RV.cam.tx = (u - 0.5) * RL_MM; RV.cam.tz = (w - 0.5) * RL_MM; if (RV.cam.tzoom > 0.45) RV.cam.tzoom = 0.4; RV.cam.focus = null;
  };
  RV.mm.cv.addEventListener('mousedown', e => { RV.mm.down = true; go(e); });
  RV.mm.cv.addEventListener('mousemove', e => { if (RV.mm.down) go(e); });
  window.addEventListener('mouseup', () => { if (RV.mm) RV.mm.down = false; });
  mm.querySelector('.rl-mm-home').onclick = () => { RV.cam.tx = 0; RV.cam.tz = RV.homeZ == null ? 2 : RV.homeZ; RV.cam.tzoom = 1; RV.cam.focus = null; };
}
function rlSnapMinimap() {
  // один кадр згори ортокамерою → картинка мінімапи (RL_MM × RL_MM од.)
  const S = 384, M = RL_MM / 2, cam = new THREE.OrthographicCamera(-M, M, M, -M, 1, 400 * RL_K);
  cam.position.set(0, 200 * RL_K, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);
  const g = BR3.ZU.uGrid.value; BR3.ZU.uGrid.value = 0;
  const old = { w: RV.R.domElement.width, h: RV.R.domElement.height }, fog = RV.scene.fog; RV.scene.fog = null;
  RV.R.setSize(S, S, false); RV.R.render(RV.scene, cam);
  const c = document.createElement('canvas'); c.width = c.height = S; c.getContext('2d').drawImage(RV.R.domElement, 0, 0, S, S);
  RV.mm.img = c; RV.scene.fog = fog; BR3.ZU.uGrid.value = g;
  rlResize3d();
}
function rlDrawMinimap() {
  const M = RV.mm; if (!M) return;
  const cv = M.cv, size = cv.clientWidth | 0; if (!size) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== size * dpr) { cv.width = cv.height = size * dpr; }
  const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = size, k = W / RL_MM, toX = wx => (wx + RL_MM / 2) * k, toY = wz => (wz + RL_MM / 2) * k;
  x.clearRect(0, 0, W, W);
  if (M.img) x.drawImage(M.img, 0, 0, W, W);
  // сітка
  x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 1;
  for (let i = 0; i <= RL_N; i++) { const p = toX(-RL_HALF + i * RL_CELL); x.beginPath(); x.moveTo(p, toY(-RL_HALF)); x.lineTo(p, toY(RL_HALF)); x.stroke(); x.beginPath(); x.moveTo(toX(-RL_HALF), p); x.lineTo(toX(RL_HALF), p); x.stroke(); }
  x.font = '700 9px Manrope, sans-serif'; x.fillStyle = 'rgba(255,255,255,0.85)'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let i = 0; i < RL_N; i++) { x.fillText(RL_COLS[i], toX(rlWX(i)), toY(-RL_HALF - 6 * RL_K)); x.fillText(String(i + 1), toX(-RL_HALF - 6.5 * RL_K), toY(rlWZ(i))); }
  // зона
  const zc = RV.zc;
  if (zc) { const h = zc.radius * RL_CELL; x.strokeStyle = '#b48cff'; x.lineWidth = 2; x.strokeRect(toX(rlWX(zc.cx) - h), toY(rlWZ(zc.cy) - h), 2 * h * k, 2 * h * k); }
  if (RV.red && RV.redK > 0.05) { const h = RV.red.radius * RL_CELL; x.fillStyle = 'rgba(255,60,40,' + (0.35 * RV.redK) + ')'; x.fillRect(toX(rlWX(RV.red.cx) - h), toY(rlWZ(RV.red.cy) - h), 2 * h * k, 2 * h * k); }
  // гравці
  for (const v of RV.list) {
    if (v.dead) continue;
    x.fillStyle = v.css; x.beginPath(); x.arc(toX(v.x), toY(v.z), v.crown ? 4 : 2.4, 0, 7); x.fill();
  }
  // рамка камери (перетин променів з площиною y=1)
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const r = new THREE.Raycaster(); r.setFromCamera({ x: a, y: b }, RV.camera);
    const o = r.ray.origin, d = r.ray.direction; const t = d.y < -0.01 ? (1 - o.y) / d.y : 400 * RL_K;
    return [toX(o.x + d.x * t), toY(o.z + d.z * t)];
  });
  x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 1.5; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); x.stroke();
}

// ── наведення миші: клітинка під курсором; тягнути — рух камери ──
const _rlRay = new THREE.Raycaster(), _rlM = new THREE.Vector2();
function rlMouseMove(e) {
  if (!RV.ready || !RV.terrain) return;
  if (RV.drag) {
    const D = RV.drag, dx = e.clientX - D.x, dy = e.clientY - D.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) D.moved = true;
    const k = 0.26 * RL_K * RV.cam.zoom * (1100 / Math.max(600, RV.w));
    RV.cam.tx = D.cx - dx * k; RV.cam.tz = D.cz - dy * k * 1.25; RV.cam.focus = null;
    return;
  }
  const r = rlDom.stage.getBoundingClientRect();
  _rlM.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  _rlRay.setFromCamera(_rlM, RV.camera);
  const hp = RL_BIG ? rlRayGround(_rlRay.ray) : (_rlRay.intersectObject(RV.terrain, false)[0] || {}).point;
  if (!hp) { rlUnhover(); return; }
  const c = Math.floor((hp.x + RL_HALF) / RL_CELL), rr = Math.floor((hp.z + RL_HALF) / RL_CELL);
  if (c < 0 || rr < 0 || c >= RL_N || rr >= RL_N) { rlUnhover(); return; }
  rlHoverCell(c, rr, true);
}
// велика карта: промінь миші → рельєф кроками по карті висот (сітка рельєфу там надто велика для перебору трикутників на кожен рух миші)
function rlRayGround(ray) {
  const o = ray.origin, d = ray.direction; if (d.y > -0.01) return null;
  const tEnd = (o.y + 15) / -d.y;
  for (let t = Math.max(0, (o.y - 60) / -d.y); t <= tEnd; t += 2.5) { const x = o.x + d.x * t, z = o.z + d.z * t; if (o.y + d.y * t <= rlGround(x, z)) return { x, z }; }
  return { x: o.x + d.x * tEnd, z: o.z + d.z * tEnd };
}
function rlHoverCell(c, r, showTip) {
  if (!rlDom || isNaN(c) || isNaN(r)) return;
  const key = c + ',' + r;
  if (rlHoverKey === key) return;
  rlUnhover();
  rlHoverKey = key;
  BR3.ZU.uHover.value.set(c, r);
  const here = Object.values(rlPlayers).filter(p => p.col === c && p.row === r && !p.removed);
  here.forEach(p => { const row = document.getElementById('rl-row-' + p.num); if (row) row.classList.add('rl-hl'); });
  if (!showTip || !rlDom.tip || !RV.ready || !here.length) return;   // порожня клітинка — без картки (координата й так підписана на карті)
  const alive = here.filter(p => p.alive).sort((a, b) => a.num - b.num);
  const dead = here.filter(p => !p.alive);
  rlDom.tip.innerHTML = rlTipHtml(c, r, alive, dead);
  const L = rlDom.tip.querySelector('.rt-list.rt-multi');
  rlDom.tip.style.width = L ? (parseInt(L.style.getPropertyValue('--rt-cols'), 10) * (L.classList.contains('rt-tight') ? 118 : 160) + 24) + 'px' : '';
  rlDom.tip.classList.add('rl-show');
  const P = _rlP; RV.labels.project(RV.camera, _rlV.set(rlWX(c) + RL_CELL / 2, rlGround(rlWX(c), rlWZ(r)) + 2, rlWZ(r)), P);
  const sr = rlDom.stage.getBoundingClientRect(), tw = rlDom.tip.offsetWidth, th = rlDom.tip.offsetHeight;
  let left = P.x + 18, flip = false; if (left + tw > sr.width) { left = P.x - tw - 74; flip = true; }
  rlDom.tip.classList.toggle('rt-flip', flip);
  const top = rlClamp(P.y - th / 2, 0, Math.max(0, sr.height - th));
  rlDom.tip.style.setProperty('--rt-ay', Math.round(rlClamp(P.y - top, 18, th - 18)) + 'px');   // стрілка — на клітинку
  rlDom.tip.style.left = Math.round(left) + 'px'; rlDom.tip.style.top = Math.round(top) + 'px';
}
// картка клітинки: тайл-координата зі статусом зони, аватарки Kick, ніки кольорами гравців
function rlPlural(n) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'боец' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'бойца' : 'бойцов'; }
function rlTipAv(nick) {
  const l = String(nick).replace(/[^A-Za-zА-Яа-яІіЇїЄєҐґ0-9]/g, '').slice(0, 1).toUpperCase() || '?';
  return '<span class="rt-av" style="--pc:' + BR3.cssOf(nick) + '"><em>' + rlEsc(l) + '</em><img alt="" loading="lazy" src="/api/avatar/' + encodeURIComponent(nick) + '" onload="if(this.naturalWidth)this.classList.add(\'ok\')" onerror="this.remove()"></span>';
}
function rlTipHtml(c, r, alive, dead) {
  const red = RV.red && RV.redK > 0.05 && Math.abs(c - RV.red.cx) <= RV.red.radius - 0.5 + 1e-6 && Math.abs(r - RV.red.cy) <= RV.red.radius - 0.5 + 1e-6;
  const st = red ? 'red' : (rlZone && !rlInZone(c, r)) ? 'storm' : 'safe';
  const stTxt = red ? 'Красная зона' : st === 'storm' ? 'За зоной' : rlZone ? 'В зоне' : 'Безопасно';
  let h = '<div class="rt-top rt-' + st + '">' +
    '<div class="rt-meta"><div class="rt-st"><i></i>' + stTxt + '</div>' +
    '<div class="rt-cnt">' + (alive.length ? '<b>' + alive.length + '</b> ' + rlPlural(alive.length) : 'никого нет') + (dead.length ? '<s>✕ ' + dead.length + '</s>' : '') + '</div></div></div>';
  if (!alive.length && !dead.length) return h;
  if (alive.length) {
    const AV = 6;
    h += '<div class="rt-avs">' + alive.slice(0, AV).map(p => rlTipAv(p.nick)).join('') + (alive.length > AV ? '<span class="rt-av rt-more">+' + (alive.length - AV) + '</span>' : '') + '</div>';
  }
  // усі ніки, завжди: багато — розкладаємо в кілька колонок (і дрібніше), щоб картка влазила по висоті
  const list = alive.map(p => ({ p, d: 0 })).concat(dead.map(p => ({ p, d: 1 })));
  const tight = list.length > 36, rowH = tight ? 16 : 22;
  const stH = (rlDom && rlDom.stage && rlDom.stage.clientHeight) || 700, stW = (rlDom && rlDom.stage && rlDom.stage.clientWidth) || 1200;
  const perCol = Math.max(6, Math.floor((stH - 150) / rowH));
  const colW = tight ? 118 : 160, cols = Math.max(1, Math.min(Math.floor((stW * 0.7) / colW), Math.ceil(list.length / perCol)));
  h += '<div class="rt-list' + (cols > 1 ? ' rt-multi' : '') + (tight ? ' rt-tight' : '') + '" style="--rt-cols:' + cols + ';--rt-rows:' + Math.ceil(list.length / cols) + '">' +
    list.map(({ p, d }) => '<div class="rt-n' + (d ? ' rt-dead' : '') + '" style="--pc:' + BR3.cssOf(p.nick) + '"><i></i><span>' + rlEsc(p.nick) + '</span><em>#' + p.num + '</em></div>').join('') + '</div>';
  return h;
}
function rlUnhover() {
  if (!rlDom || !rlHoverKey) return;
  rlHoverKey = null;
  if (window.BR3) BR3.ZU.uHover.value.set(-9, -9);
  if (rlDom.tip) rlDom.tip.classList.remove('rl-show');
  rlDom.root.querySelectorAll('.rl-row.rl-hl').forEach(el => el.classList.remove('rl-hl'));
}

// ── Стан гри ─────────────────────────────────────────────────
function rlResetState() {
  if (typeof kpReplyHide === 'function') kpReplyHide();   // нова гра — плашка минулого переможця вже ні до чого
  rlPlayers = {}; rlZone = null; rlJoinLocked = false; rlPhase = 'playing';
  rlPendingFight = null; rlWinner = null; rlNextNum = 1; rlDeathSeq = 0;
  rlTestMode = false; rlBotsStop();
  rlRecent.clear(); rlClearRed();
  if (RV.ready) { [...RV.list].forEach(v => rlVisRemove(v)); RV.vis.clear(); RV.fx.clear(); RV.cam.focus = null; RV.zoneAnim = null; RV.planeAt = -99; RV.cam.tx = 0; RV.cam.tz = RV.homeZ == null ? 2 : RV.homeZ; RV.cam.tzoom = 1; }
}
function rlAddPlayer(nick, col, row) {
  const p = { nick, num: rlNextNum++, col, row, alive: true, dying: false, removed: false, died: 0 };
  rlPlayers[nick] = p;
  rlRecent.set(nick, performance.now());
  return p;
}
function rlKill(p) { p.alive = false; p.dying = true; p.died = ++rlDeathSeq; }
function rlPurgeDying() { Object.values(rlPlayers).forEach(p => { if (p.dying) { p.dying = false; p.removed = true; } }); }

// ── Збереження / відновлення ──────────────────────────────────
function roySaveState(force) {
  if (!rlPlayers || !Object.keys(rlPlayers).length) return;
  const now = Date.now();
  if (!force && now - rlSaveT < 700) return;
  rlSaveT = now;
  try {
    localStorage.setItem(RL_SAVE_KEY, JSON.stringify({
      v: 3, players: rlPlayers, zone: rlZone, joinLocked: rlJoinLocked,
      phase: rlPhase === 'finished' ? 'finished' : 'playing',
      pendingFight: rlPendingFight, winner: rlWinner, nextNum: rlNextNum, deathSeq: rlDeathSeq, savedAt: now, test: rlTestMode,
    }));
  } catch (e) {}
}
function royLoadState() {
  try {
    const raw = localStorage.getItem(RL_SAVE_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || !d.players || !Object.keys(d.players).length) return false;
    rlPlayers = {};
    let maxNum = 0, maxDied = 0;
    Object.keys(d.players).forEach(nick => {
      const s = d.players[nick] || {};
      const col = rlClamp(parseInt(s.col, 10) || 0, 0, RL_N - 1), row = rlClamp(parseInt(s.row, 10) || 0, 0, RL_N - 1);
      const p = { nick, num: parseInt(s.num, 10) || 0, col, row, alive: !!s.alive, dying: !!s.dying, removed: !!s.removed, died: parseInt(s.died, 10) || 0 };
      rlPlayers[nick] = p;
      if (p.num > maxNum) maxNum = p.num;
      if (p.died > maxDied) maxDied = p.died;
    });
    Object.values(rlPlayers).forEach(p => { if (!p.num) p.num = ++maxNum; });
    rlNextNum = Math.max(maxNum + 1, parseInt(d.nextNum, 10) || 1);
    rlDeathSeq = Math.max(maxDied, parseInt(d.deathSeq, 10) || 0);
    rlZone = null;
    if (d.zone && isFinite(d.zone.radius)) {
      const n = rlClamp(Math.round(+d.zone.radius * 2), 1, RL_N), x0 = rlClamp(Math.round(+d.zone.cx - (n - 1) / 2), 0, RL_N - n), y0 = rlClamp(Math.round(+d.zone.cy - (n - 1) / 2), 0, RL_N - n);
      rlZone = rlSquare(x0, y0, n); rlZone.stage = parseInt(d.zone.stage, 10) || 1;
    }
    rlJoinLocked = !!d.joinLocked;
    rlTestMode = !!d.test;
    rlPhase = d.phase === 'finished' ? 'finished' : 'playing';
    rlPendingFight = Array.isArray(d.pendingFight) && d.pendingFight.length ? d.pendingFight : null;
    rlWinner = (d.winner && rlPlayers[d.winner]) ? d.winner : null;
    if (rlPhase === 'finished' && !rlWinner && rlAlive().length === 1) rlWinner = rlAlive()[0].nick;
    return true;
  } catch (e) { return false; }
}

// ── Контракт: відкрити / закрити ─────────────────────────────
function startRoyale() {
  if (!rlEnsureDom()) return;
  rlClearRed();
  const resumed = royLoadState();
  // нова гра — спершу вибір карти (острів чи велика 1×1 км); збережена гра відкривається одразу на своїй карті
  if (!resumed && !rlSkipPick && !RL_ONE_MAP) { rlMapPick(); return; }
  rlSkipPick = false;
  if (!resumed) rlResetState();
  if (typeof phase !== 'undefined') phase = 'racing';
  rlDom.root.classList.add('visible');
  rlDom.stage.classList.add('rl-loading');
  rl3dInit().then(ok => {
    rlDom.stage.classList.remove('rl-loading');
    if (!ok) { rlStatus('Не удалось загрузить остров — обнови страницу'); return; }
    rlResize3d(); royRender(); rlKick();
  });
  royRender();
  if (resumed && rlPhase === 'finished') rlStatus(rlWinner ? 'Игра завершена · победитель: ' + rlWinner + ' · «Новая» — начать заново' : 'Игра завершена · «Новая» — начать заново');
  else if (resumed) rlStatus('Игра восстановлена · в игре: ' + rlAlive().length + (rlJoinLocked ? ' · вход закрыт' : '') + (rlPendingFight ? ' · финал готов' : ''));
  else rlStatus('Зрители пишут координату в чат (A1, G4…) — и десантируются в эту клетку');
}
// ── ВИБІР КАРТИ при вході в режим (власник 2026-12-10): дві картки; інша карта — це перезавантаження сторінки
// (карта читається один раз при старті, RL_BIG), після нього лобі відкривається саме. Кнопка «Карта» в панелі — те саме вікно.
let rlSkipPick = false;
function rlMapPick() {
  if (RL_ONE_MAP) return;
  let el = document.getElementById('rl-mappick');
  if (!el) {
    el = document.createElement('div'); el.id = 'rl-mappick';
    const card = (id, name, size, lines, svg) => '<button type="button" class="mpk-c" data-map="' + id + '"><span class="mpk-pic">' + svg + '</span><b>' + name + '</b><em>' + size + '</em><span class="mpk-d">' + lines + '</span><i>выбрана</i></button>';
    el.innerHTML = '<div class="mpk-box"><div class="mpk-h">Выбери карту</div><div class="mpk-row">' +
      card('island', 'Остров', '160 × 160 м', 'Компактная: деревня, лес, река. Финалисты могут играть сами по ссылке.',
        '<svg viewBox="0 0 120 80" aria-hidden="true"><path class="mpk-land" d="M22 44c-2-16 12-30 34-32 20-2 40 6 44 22 3 14-8 28-30 32-24 4-46-6-48-22z"/><path class="mpk-water" d="M58 14c6 12-6 18 2 30s-2 20 4 26"/><path class="mpk-grid" d="M36 20v46M52 14v56M68 14v56M84 20v44M24 30h74M22 44h78M26 58h70"/></svg>') +
      card('big', 'Большая', '1 × 1 км', 'Город, военная база, сёла, озеро. За финалистов играют боты, играть самому может стример.',
        '<svg viewBox="0 0 120 80" aria-hidden="true"><path class="mpk-land" d="M12 12c20-6 76-6 96 0 5 16 5 40 0 56-20 6-76 6-96 0-5-16-5-40 0-56z"/><path class="mpk-water" d="M50 8c8 14-6 22 2 36s-4 22 2 30"/><path class="mpk-grid" d="M30 10v60M70 10v60M90 11v58M10 26h100M9 40h102M10 54h100"/><rect class="mpk-town" x="66" y="34" width="14" height="10"/><rect class="mpk-town" x="84" y="16" width="8" height="6"/><rect class="mpk-town" x="24" y="46" width="8" height="5"/></svg>') +
      '</div><button type="button" class="mpk-x">Отмена</button></div>';
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-map]');
      if (b) royPickMap(b.dataset.map);
      else if (e.target === el || (e.target.closest && e.target.closest('.mpk-x'))) el.classList.remove('on');
    });
  }
  el.querySelectorAll('[data-map]').forEach(b => b.classList.toggle('cur', (b.dataset.map === 'big') === RL_BIG));
  el.classList.add('on');
}
function royPickMap(m) {
  const el = document.getElementById('rl-mappick'); if (el) el.classList.remove('on');
  if ((m === 'big') === RL_BIG) {   // та сама карта: просто заходимо (або лишаємось у лобі)
    if (rlPhase === 'idle') { rlSkipPick = true; startRoyale(); }
    return;
  }
  if (rlPhase === 'shootout') { rlStatus('Сначала закончи финал — потом можно сменить карту'); return; }
  if (rlPhase !== 'idle') roySaveState(true);   // гра в лобі переживе перезавантаження (клітинки ті самі)
  try { localStorage.setItem('brMap', m); sessionStorage.setItem('brAutoOpen', '1'); } catch (e) {}
  location.href = location.pathname;
}
// після зміни карти сторінка перезавантажилась — одразу відкриваємо лобі на вибраній карті
addEventListener('load', () => {
  let go = false; try { go = sessionStorage.getItem('brAutoOpen') === '1'; sessionStorage.removeItem('brAutoOpen'); } catch (e) {}
  if (!go) return;
  setTimeout(() => { if (typeof setGameMode === 'function') setGameMode('royale'); rlSkipPick = true; startRoyale(); }, 300);
});
function closeRoyaleOverlay() {
  if (rlPhase !== 'idle') roySaveState(true);
  if (window.RSO && typeof window.RSO.stop === 'function') { try { window.RSO.stop(); } catch (e) {} }
  rlClearRed(); rlBotsStop();
  rlPhase = 'idle';
  rlUnhover();
  const root = document.getElementById('royale-overlay');
  if (root) root.classList.remove('visible');
  if (typeof phase !== 'undefined' && phase === 'racing') phase = 'idle';
}
function royNewGame() {
  if (!rlEnsureDom()) return;
  if (Object.keys(rlPlayers).length && !confirm('Начать новую игру? Текущая будет удалена.')) return;
  try { localStorage.removeItem(RL_SAVE_KEY); } catch (e) {}
  if (window.RSO && typeof window.RSO.stop === 'function') { try { window.RSO.stop(); } catch (e) {} }
  rlResetState();
  royRender();
  rlStatus('Зрители пишут координату в чат (A1, G4…) — и десантируются в эту клетку');
}

// ── Контракт: повідомлення з чату ────────────────────────────
function royHandleMessage(nick, text) {
  if (rlPhase !== 'playing') return;
  const coord = rlParseCoord(text);
  if (!coord) return;
  nick = String(nick || '').trim();
  if (!nick || nick.length > 60) return;
  const existing = rlPlayers[nick];
  if (existing && !existing.alive) return;
  if (existing && (rlZoneBusy || rlRedBusy)) return;   // зона / червона зона вже натиснута — позиції зафіксовано, перебігти не можна
  if (!existing && rlJoinLocked) return;
  if (!existing && rlFull()) return;       // місць немає — хто не встиг, той не встиг
  if (existing) {
    if (existing.col === coord.col && existing.row === coord.row) return;
    existing.col = coord.col; existing.row = coord.row;
    rlRecent.set(nick, performance.now());
  } else {
    rlAddPlayer(nick, coord.col, coord.row);
  }
  rlScheduleRender();
}
function rlFull() { return Object.keys(rlPlayers).length >= RL_MAX_PLAYERS; }
function rlScheduleRender() {
  if (rlRenderRAF) return;
  rlRenderRAF = requestAnimationFrame(() => { rlRenderRAF = 0; royRender(); });
}

// ── Контракт: рендер ─────────────────────────────────────────
function royRender() {
  if (!rlEnsureDom()) return;
  rlSync3d(false);
  rlRenderBanner();
  rlRenderLists();
  rlRenderHud();
  rlSyncControls();
  roySaveState(false);
}
function rlRenderBanner() {
  if (!rlDom.banner) return;
  const on = false;   // плашку «Последний выживший» прибрано: переможця видно по короні й наїзду камери, у фіналі — картка чемпіона
  rlDom.banner.classList.toggle('rl-show', on);
  if (on && rlDom.bannerNick) rlDom.bannerNick.textContent = rlWinner;
}
function rlRenderLists() {
  const all = Object.values(rlPlayers);
  const alive = all.filter(p => p.alive).sort((a, b) => a.num - b.num);
  const dead = all.filter(p => !p.alive).sort((a, b) => b.died - a.died);
  const row = (p, cls) => '<div class="rl-row' + cls + '" id="rl-row-' + p.num + '" data-c="' + p.col + '" data-r="' + p.row + '" title="' + rlEsc(p.nick) + '">' +
    '<span class="rl-num" style="--pc:' + (window.BR3 ? BR3.cssOf(p.nick) : 'var(--accent)') + '">' + p.num + '</span><span class="rl-nick">' + rlEsc(p.nick) + '</span><span class="rl-pos">' + rlCoordName(p.col, p.row) + '</span></div>';
  rlDom.aliveList.innerHTML = alive.length
    ? alive.map(p => row(p, p.nick === rlWinner ? ' rl-win' : '')).join('')
    : '<div class="rl-empty">Пока никого.<br>Пиши координату в чат: A1 … J10</div>';
  rlDom.deadList.innerHTML = dead.length ? dead.map(p => row(p, ' rl-out')).join('') : '<div class="rl-empty">Все живы</div>';
  rlDom.aliveCnt.textContent = alive.length; rlDom.deadCnt.textContent = dead.length;
  rlDom.alive.textContent = alive.length;
}
function rlRenderHud() {
  const n = Object.keys(rlPlayers).length, shut = rlJoinLocked || n >= RL_MAX_PLAYERS;
  // кільце «живих»: частка живих від усіх, хто зайшов; кільце місць: заповнюється до 100 (далі — повне), ліміту немає; мінісітка — де зараз зона
  const C = 2 * Math.PI * 18, aliveN = rlAlive().length;
  if (rlDom.dAlive) rlDom.dAlive.textContent = aliveN;
  if (rlDom.dRing) rlDom.dRing.style.strokeDashoffset = (C * (1 - (n ? aliveN / n : 0))).toFixed(1);
  if (rlDom.dSeat) rlDom.dSeat.textContent = n;
  if (rlDom.dSRing) rlDom.dSRing.style.strokeDashoffset = (C * (shut ? 0 : 1 - Math.min(1, n / 100))).toFixed(1);
  if (rlDom.dSeatK) { rlDom.dSeatK.textContent = shut ? 'закрыто' : 'в игре'; rlDom.dSeatK.parentNode.classList.toggle('rl-shut', shut); }
  if (rlDom.dZone) rlDom.dZone.textContent = rlPhase === 'finished' ? 'финиш' : !rlZone ? 'весь остров' : 'зона ' + rlZoneN(rlZone) + '×' + rlZoneN(rlZone);
  if (rlDom.dZmap) {
    const x = rlDom.dZmap.getContext('2d'), W = 88, c = W / 10;
    x.clearRect(0, 0, W, W);
    x.fillStyle = 'rgba(120, 80, 200, 0.35)'; x.fillRect(0, 0, W, W);
    const z = rlZone || (rlPhase !== 'finished' ? rlInitialZone() : null);
    if (z) { const N = rlZoneN(z), x0 = Math.round(z.cx - (N - 1) / 2), y0 = Math.round(z.cy - (N - 1) / 2); x.fillStyle = '#7ddc5a'; x.fillRect(x0 * c, y0 * c, N * c, N * c); }
    x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = 1;
    for (let i = 1; i < 10; i++) { x.beginPath(); x.moveTo(i * c, 0); x.lineTo(i * c, W); x.stroke(); x.beginPath(); x.moveTo(0, i * c); x.lineTo(W, i * c); x.stroke(); }
  }
  const zc = rlDom.zoneChip, lc = rlDom.lockChip;
  if (zc) {
    if (rlPhase === 'finished') zc.innerHTML = 'ЗОНА <b>ФИНИШ</b>';
    else if (!rlZone) zc.innerHTML = 'ЗОНА <b>ОЖИДАНИЕ</b>';
    else zc.innerHTML = 'ЗОНА <b>ФАЗА ' + rlZone.stage + '</b>';
    zc.classList.toggle('rl-final', !!rlPendingFight && rlPhase === 'playing');
  }
  if (lc) {
    const n = Object.keys(rlPlayers).length, shut = rlJoinLocked || n >= RL_MAX_PLAYERS;
    lc.className = 'rl-chip ' + (shut ? 'rl-lock-closed' : 'rl-lock-open');
    lc.innerHTML = shut ? '<b>ВХОД ЗАКРЫТ</b> ' + n : 'ВХОД ОТКРЫТ · <b>' + n + '</b>';
  }
}
function rlFinalAvailable() {
  if (rlPhase !== 'playing' || rlRedBusy) return 0;
  if (rlPendingFight) return rlPendingFight.filter(f => rlPlayers[f.nick] && rlPlayers[f.nick].alive).length;
  return rlZoneBusy ? 0 : rlAlive().length;   // достроковий фінал: стрімер може почати його будь-коли, не чекаючи останньої клітинки
}
function rlSyncControls() {
  const playing = rlPhase === 'playing' && !rlRedBusy;
  const aliveN = rlAlive().length;
  if (rlDom.zoneBtn) {
    rlDom.zoneBtn.disabled = !playing || aliveN < 1 || rlZoneBusy || !!rlPendingFight;
    rlCooldown(rlDom.zoneBtn, rlZoneBusy, RL_ZONE_MS);
  }
  if (rlDom.redBtn) {
    rlDom.redBtn.disabled = !playing || aliveN <= 1 || rlZoneBusy || rlRedBusy;
    rlCooldown(rlDom.redBtn, rlRedBusy, 5600);
  }
  if (rlDom.fightBtn) {
    const n = rlFinalAvailable();
    rlDom.fightBtn.classList.toggle('rl-on', n >= 2 && !!rlPendingFight);   // підсвітка — лише коли фінал «назрів» сам
    rlDom.fightBtn.disabled = n < 2;
    if (rlDom.fightN) rlDom.fightN.textContent = n >= 2 ? n : '';
  }
  if (rlDom.testPartBtn) {
    const parts = (typeof state !== 'undefined' && state && Array.isArray(state.participants)) ? state.participants.length : 0;
    rlDom.testPartBtn.innerHTML = '<svg class="kp-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/></svg>Из участников (' + parts + ')';
    rlDom.testPartBtn.disabled = !parts;
  }
}

// «перезарядка» слота: поки дія триває, по слоту біжить сектор (CSS, тривалість — --cd)
function rlCooldown(btn, busy, ms) {
  if (busy && !btn.classList.contains('rl-cd')) { btn.style.setProperty('--cd', ms + 'ms'); btn.classList.add('rl-cd'); }
  if (!busy) btn.classList.remove('rl-cd');
}

// ── Зона ─────────────────────────────────────────────────────
// квадрат n×n клітинок: 10 → 7 → 5 → 3 → 2 → 1 (остання клітинка — фінал)
const RL_NEXT_N = { 10: 7, 7: 5, 5: 3, 3: 2, 2: 1 };
function rlSquare(x0, y0, n) { return { cx: x0 + (n - 1) / 2, cy: y0 + (n - 1) / 2, radius: n / 2, stage: 0, next: null }; }
function rlZoneN(z) { return Math.round(z.radius * 2); }
function rlNextRadius(r) { return Math.max(RL_MIN_RADIUS, r * RL_SHRINK_K - RL_SHRINK_B); }
function rlShiftedCenter(z, newR) {
  const maxShift = Math.max(0, z.radius - newR);
  return {
    cx: rlClamp(z.cx + (rlFloat() * 2 - 1) * maxShift * 0.6, 0, RL_N - 1),
    cy: rlClamp(z.cy + (rlFloat() * 2 - 1) * maxShift * 0.6, 0, RL_N - 1),
  };
}
function rlInitialZone() { return rlSquare(0, 0, RL_N); }
function rlAnimateZone(from, to, ms, done) {
  if (!RV.ready) { done && done(); return; }
  RV.zoneAnim = { a: { cx: from.cx, cy: from.cy, radius: from.radius }, b: { cx: to.cx, cy: to.cy, radius: to.radius }, t0: performance.now(), ms, done };
  BR3.snd('br-zone', 0.7);
  rlKick();
}
// блискавка зі стіни зони в кожного, хто лишився зовні
function rlFxZoneKills(players) {
  if (!RV.ready) return;
  const z = rlZone, X = rlWX(z.cx), Zz = rlWZ(z.cy), R = z.radius * RL_CELL;
  players.forEach((p, i) => {
    const v = RV.vis.get(p.nick); if (!v || v.dead) return;
    const delay = Math.min(i * 55, 1400);
    setTimeout(() => {
      if (v.dead) return;
      const dx = v.x - X, dz = v.z - Zz, d = Math.hypot(dx, dz) || 1;
      const m = Math.max(Math.abs(dx), Math.abs(dz)) || 1, ex = X + dx / m * R, ez = Zz + dz / m * R;   // точка на квадратній стіні
      const from = new THREE.Vector3(ex, rlStand(ex, ez) + 16 * RL_K, ez), to = new THREE.Vector3(v.x, v.y + 2.5 * (RV.sk || 1), v.z);
      if (i < 70) RV.fx.zap(from, to);
      rlVisDie(v, { kind: 'zap', from: new THREE.Vector3(ex, 0, ez) });
      if (i < 8) BR3.snd('br-zap', 0.55, 0.9 + Math.random() * 0.3, 70);
      if (i === 0) BR3.snd('br-death', 0.6, 1, 200);
    }, delay);
  });
}

function royaleShrinkZone() {
  if (rlPhase !== 'playing' || rlRedBusy || rlPendingFight || rlZoneBusy) return;
  const alive = rlAlive();
  if (alive.length <= 1) { rlCheckWinner(); return; }
  const firstLock = !rlJoinLocked;
  rlJoinLocked = true;
  rlPurgeDying();
  const cur = rlZone || rlInitialZone();
  let nz;
  {
    const n = rlZoneN(cur), n2 = RL_NEXT_N[n] || Math.max(1, n - 1);
    const x0 = Math.round(cur.cx - (n - 1) / 2), y0 = Math.round(cur.cy - (n - 1) / 2);
    if (n2 <= 1) {
      // остання клітинка — будь-яка клітинка поточної зони навмання (не «де найбільше людей»)
      nz = rlSquare(x0 + secureRandomInt(n), y0 + secureRandomInt(n), 1);
    } else {
      // великі зони (7×7, 5×5) — завжди всередині попередньої; маленькі (3×3, 2×2) можуть трохи «з'їхати»:
      // щонайбільше на 1 лінію за межі старої і лише по одній осі (не по діагоналі) — тож нова зона завжди
      // перекриває стару майже повністю (3×3 — мінімум 2 ряди, 2×2 — мінімум 1 ряд), а не однією клітинкою
      // 3×3 може з'їхати на 1 лінію; 2×2 (з 3×3) — без зсуву, завжди всередині попередньої
      const drift = n2 === 3 ? 1 : 0, rng = (lo, hi) => lo + secureRandomInt(hi - lo + 1);
      const loX = x0, hiX = x0 + n - n2, loY = y0, hiY = y0 + n - n2;
      let nx = rng(Math.max(0, loX - drift), Math.min(RL_N - n2, hiX + drift));
      let ny = rng(Math.max(0, loY - drift), Math.min(RL_N - n2, hiY + drift));
      // вийшли за стару зону по обох осях — одну з них повертаємо всередину
      if ((nx < loX || nx > hiX) && (ny < loY || ny > hiY)) { if (secureRandomInt(2)) nx = rng(loX, hiX); else ny = rng(loY, hiY); }
      nz = rlSquare(nx, ny, n2);
    }
  }
  const from = cur.stage === 0 ? Object.assign({}, cur, { radius: RL_N / 2 + 0.6 }) : cur;
  rlZone = { cx: nz.cx, cy: nz.cy, radius: nz.radius, stage: (cur.stage || 0) + 1, next: null };
  const outside = alive.filter(p => !rlInZone(p.col, p.row));
  const inside = alive.filter(p => rlInZone(p.col, p.row));
  rlZoneBusy = true; royRender();
  rlStatus('Зона сжимается…');
  rlAnimateZone(from, rlZone, RL_ZONE_MS, () => {
    rlZoneBusy = false;
    if (inside.length === 0 && outside.length >= 2) {
      const withDist = outside.map(p => ({ p, d: rlZoneDist(p.col, p.row, rlZone) }));
      const maxD = Math.max(0.01, ...withDist.map(w => w.d));
      const finalists = withDist.map(w => ({ nick: w.p.nick, col: w.p.col, row: w.p.row, startHP: Math.round(45 + (1 - w.d / maxD) * 55) }));
      royRender();
      rlPrepareFight(finalists, 'Все за зоной! Кто ближе — больше HP · Финал: ' + finalists.length);
      return;
    }
    if (inside.length === 0 && outside.length === 1) { royRender(); rlCheckWinner(); return; }
    outside.forEach(p => rlKill(p));
    rlFxZoneKills(outside);
    royRender();
    if (rlZoneN(rlZone) <= 1 && inside.length >= 2) {
      rlPrepareFight(inside.map(p => ({ nick: p.nick, col: p.col, row: p.row, startHP: 100 })),
        'Финальная клетка ' + rlCoordName(Math.round(rlZone.cx), Math.round(rlZone.cy)) + '! Перестрелка: ' + inside.length);
      return;
    }
    rlStatus((firstLock ? 'Вход закрыт! ' : '') + 'Зона ' + rlZone.stage + ': выбыло ' + outside.length + ', осталось ' + inside.length + (inside.length > 1 ? ' · Можно сменить клетку!' : ''));
    rlCheckWinner();
  });
}

// ── Червона зона: сирена → ракетний удар ──────────────────────
function rlClearRed() {
  rlRedTimers.forEach(t => clearTimeout(t)); rlRedTimers = [];
  rlRedBusy = false;
  RV.red = null; RV.redTarget = 0;
}
function rlRedLater(fn, ms) { const t = setTimeout(fn, ms); rlRedTimers.push(t); return t; }
function royaleRedZone() {
  if (rlPhase !== 'playing' || rlRedBusy || rlZoneBusy) return;
  if (rlAlive().length <= 1) return;
  rlJoinLocked = true;
  rlPurgeDying();
  const side = rlFloat() < 0.5 ? 2 : 3;
  const sq = rlSquare(Math.floor(rlFloat() * (RL_N - side + 1)), Math.floor(rlFloat() * (RL_N - side + 1)), side);
  const cx = sq.cx, cy = sq.cy, radius = side / 2;
  const cells = [];
  for (let r = 0; r < RL_N; r++) for (let c = 0; c < RL_N; c++) if (rlInZone(c, r, sq)) cells.push([c, r]);
  const inRed = p => cells.some(([c, r]) => c === p.col && r === p.row);
  // хто під ударом — вирішується в момент натискання (перебігти вже не можна — ходи з чату ігноруються до кінця удару)
  const alive0 = rlAlive(), hit = alive0.filter(inRed), survivors = alive0.filter(p => !inRed(p));
  rlRedBusy = true;
  RV.red = { cx, cy, radius }; RV.redTarget = 1;
  royRender();
  rlStatus('КРАСНАЯ ЗОНА!');
  BR3.snd('br-siren', 0.6);
  rlRedLater(() => {
    const impacts = [];
    const N = 9 + Math.round(radius * 3);
    BR3.snd('br-whistle', 0.55);
    for (let k = 0; k < N; k++) {
      const a = 0, d = 0;
      // частина ракет — точно в бійців у зоні (щоб удар виглядав влучним)
      let x = rlWX(cx) + (rlFloat() - 0.5) * 2 * radius * RL_CELL * 0.9 + a, z = rlWZ(cy) + (rlFloat() - 0.5) * 2 * radius * RL_CELL * 0.9 + d;
      const tgt = hit[k] && RV.vis.get(hit[k].nick);
      if (tgt && k < N - 3) { const j = 3 * (RV.sk || 1); x = tgt.x + (Math.random() - 0.5) * j; z = tgt.z + (Math.random() - 0.5) * j; }
      rlLaunchMissile(x, z, 0.75 + k * 0.11, at => impacts.push(at));
    }
    rlRedLater(() => {
      RV.redTarget = 0;
      rlRedBusy = false;
      if (survivors.length === 0 && hit.length >= 2) {
        royRender();
        rlPrepareFight(hit.map(p => ({ nick: p.nick, col: p.col, row: p.row, startHP: 100 })), 'Все в красной зоне! Финал: ' + hit.length);
        return;
      }
      hit.forEach(p => rlKill(p));
      hit.forEach(p => {
        const v = RV.vis.get(p.nick); if (!v) return;
        let best = impacts[0], bd = 1e9; for (const at of impacts) { const d = Math.hypot(at.x - v.x, at.z - v.z); if (d < bd) { bd = d; best = at; } }
        rlVisDie(v, { kind: 'boom', from: best || new THREE.Vector3(v.x + 1, 0, v.z) });
      });
      if (hit.length) BR3.snd('br-death', 0.6, 1, 200);
      royRender();
      rlStatus(hit.length ? 'Ракетный удар! Выбыло: ' + hit.length + '. Осталось: ' + survivors.length : 'Ракетный удар — промах, все целы');
      rlCheckWinner();
      rlRedLater(() => { if (!rlRedBusy) RV.red = null; }, 900);
    }, 0.75 * 1000 + N * 110 + 950);
  }, 2600);
}
function rlLaunchMissile(x, z, dur, onHit) {
  if (!RV.ready) { onHit && onHit(new THREE.Vector3(x, 0, z)); return; }
  const m = new THREE.Mesh(RV.missileGeo, RV.missileMat); m.scale.setScalar(2.2 * (RV.sk || 1)); m.rotation.x = Math.PI; m.castShadow = true;
  const gy = rlStand(x, z);
  RV.scene.add(m);
  RV.missiles.push({ mesh: m, x, z, gy, dx: (Math.random() - 0.5) * 30 * RL_K, dz: (-20 - Math.random() * 10) * RL_K, t: -Math.random() * 0.15, dur, onHit });
}

// ── Фінал / переможець ───────────────────────────────────────
function rlCheckWinner() {
  let alive = rlAlive();
  if (typeof isBlacklisted === 'function' && alive.length <= 1 && alive.length && isBlacklisted(alive[0].nick)) { rlKill(alive[0]); alive = []; }
  // кілька живих — гра триває, навіть якщо всі в одній клітинці: фінал лише на останній клітинці зони (або коли всі за зоною)
  if (alive.length > 1) return;
  if (alive.length === 0) {
    rlPhase = 'finished'; rlPendingFight = null;
    royRender(); rlStatus('Все выбыли! «Новая» — начать заново');
    roySaveState(true);
    return;
  }
  royDeclareWinner(alive[0]);
}
function rlPrepareFight(finalists, msg) {
  rlPendingFight = finalists;
  rlStatus(msg);
  rlRenderHud(); rlSyncControls();
  roySaveState(true);
}
function royLaunchFight() {
  if (rlPhase !== 'playing' || rlRedBusy) return;
  let finalists, early = false;
  if (rlPendingFight) {
    finalists = rlPendingFight.map(f => { const p = rlPlayers[f.nick]; return p && p.alive ? { nick: p.nick, col: p.col, row: p.row, startHP: f.startHP || 100 } : null; }).filter(Boolean);
  } else {
    // достроковий фінал (зона ще більша за клітинку): б'ються всі живі; питаємо, щоб не запустити випадковим кліком
    if (rlZoneBusy) return;
    const al = rlAlive(); if (al.length < 2) return;
    if (!confirm('Начать финал сейчас? Бойцов: ' + al.length)) return;
    finalists = al.map(p => ({ nick: p.nick, col: p.col, row: p.row, startHP: 100 }));
    rlJoinLocked = true; early = true;
  }
  if (typeof isBlacklisted === 'function') {
    const clean = finalists.filter(f => !isBlacklisted(f.nick));
    if (clean.length && clean.length < finalists.length) {
      finalists.forEach(f => { if (isBlacklisted(f.nick) && rlPlayers[f.nick]) rlKill(rlPlayers[f.nick]); });
      finalists = clean; royRender();
    }
  }
  if (finalists.length < 2) { rlPendingFight = null; rlSyncControls(); rlCheckWinner(); return; }
  if (!window.RSO || typeof window.RSO.start !== 'function') { rlStatus('Модуль финала не загружен'); return; }
  rlPendingFight = finalists;
  rlPhase = 'shootout';
  if (typeof kpReplyHide === 'function') kpReplyHide();
  rlSyncControls();
  roySaveState(true);
  rlStatus('ФИНАЛ: ' + finalists.length + ' бойцов');
  try {
    // фінал — прямо на острові: у центрі останньої зони, бійці стартують там, де стоять у лобі
    const z = rlZone || rlInitialZone(), pos = {};
    finalists.forEach(f => { const v = RV.vis.get(f.nick); if (v) pos[f.nick] = { x: v.x, z: v.z }; });
    // у клітинці нікого (усі за зоною / у червоній зоні) — фінал там, де стоять бійці, а не в порожній клітинці
    let center = { x: rlWX(z.cx), z: rlWZ(z.cy) };
    const P = Object.values(pos);
    if (P.length && (!finalists.some(f => rlInZone(f.col, f.row)) || (early && !rlZone))) center = { x: P.reduce((a, p) => a + p.x, 0) / P.length, z: P.reduce((a, p) => a + p.z, 0) / P.length };
    // достроковий фінал іде на всій поточній зоні (ціла карта, 5×5…): бійці лишаються там, де стоять
    const area = early ? { x: rlWX(z.cx), z: rlWZ(z.cy), half: z.radius * RL_CELL } : null;
    window.RSO.start(finalists, { onWinner: (f) => royDeclareWinner(f), center, pos, area });
  } catch (e) {
    rlPhase = 'playing'; rlSyncControls();
    rlStatus('Ошибка запуска финала: ' + (e && e.message ? e.message : e));
  }
}
function royDeclareWinner(f) {
  if (!f || !f.nick) { rlPhase = 'playing'; royRender(); rlStatus('Ничья — финал можно запустить ещё раз'); return; }
  let p = rlPlayers[f.nick];
  if (!p) p = rlAddPlayer(f.nick, rlClamp(parseInt(f.col, 10) || 0, 0, RL_N - 1), rlClamp(parseInt(f.row, 10) || 0, 0, RL_N - 1));
  Object.values(rlPlayers).forEach(q => { if (q !== p && q.alive) { q.alive = false; q.dying = false; q.removed = true; q.died = ++rlDeathSeq; } });
  p.alive = true; p.dying = false; p.removed = false;
  rlWinner = p.nick; rlPhase = 'finished'; rlPendingFight = null;
  royRender();
  rlStatus((rlTestMode ? 'ТЕСТ · ' : '') + 'ПОБЕДИТЕЛЬ: ' + p.nick);
  BR3.snd('br-win', 0.35, 1, 4000);   // тихіше (було 0.8) і не двічі: фінал і лобі грали його один за одним — звучало подвійно гучно
  // тестова гра з ботами — у список переможців не записуємо
  if (!rlTestMode && typeof addWinner === 'function') addWinner(p.nick);
  rlBotsStop();
  roySaveState(true);
}

// ── Тестова панель (олівець) ─────────────────────────────────
function royToggleTestForm() {
  if (!rlEnsureDom() || !rlDom.testForm) return;
  rlDom.testForm.classList.toggle('rl-open');
  const rb = document.getElementById('rl-roam-btn'); if (rb) rb.style.display = '';   // «Побегать по карте» — поруч із «Запустить ботов», і на сайті теж (з 2026-12-10); швидка кнопка біля олівця — лише локалка
  rlSyncControls();
}
// «прогулянка по острову» (лише локально): від першої особи з того місця, куди дивиться камера лобі; гра в лобі не змінюється
const RL_IS_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
if (RL_IS_LOCAL) document.documentElement.classList.add('kp-local');   // показує швидку кнопку «Побегать по карте» поруч з олівцем
// перемикач карти (лише локально, прототип): острів ↔ велика карта 1×1 км; сторінка перезавантажується, гра в лобі зберігається
function royToggleMap() {
  if (!RL_IS_LOCAL || RL_ONE_MAP) return;
  try { localStorage.setItem('brMap', RL_BIG ? 'island' : 'big'); } catch (e) {}
  location.href = location.pathname;
}
{ const b = document.getElementById('rl-map-btn'); if (b) { b.style.display = RL_IS_LOCAL && !RL_ONE_MAP ? '' : 'none'; b.textContent = RL_BIG ? 'Карта: большая 1×1 км · вернуть остров' : 'Карта: остров · включить большую 1×1 км'; } }
function royRoam() {
  if (!window.RSO || !RSO.sandbox || rlPhase === 'shootout' || typeof RV === 'undefined' || !RV.ready) return;
  if (rlDom && rlDom.testForm) rlDom.testForm.classList.remove('rl-open');
  RSO.sandbox({ x: RV.cam.x, z: RV.cam.z });
}
function rlTestMsg(s) { if (rlDom && rlDom.testMsg) rlDom.testMsg.textContent = s; }
function rlAddNicks(nicks) {
  let added = 0;
  for (const raw of nicks) {
    const nick = String(raw || '').trim();
    if (!nick || nick.length > 60 || rlPlayers[nick]) continue;
    if (rlJoinLocked || rlFull()) break;
    rlAddPlayer(nick, secureRandomInt(RL_N), secureRandomInt(RL_N));
    added++;
  }
  if (added) royRender();
  return added;
}
function royTestLoadFile(ev) {
  const file = ev && ev.target && ev.target.files && ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const text = String(e.target.result || '');
    const nicks = text.split(/[\r\n]+/).map(line => line.split(/[,;\t]/)[0].trim()).filter(Boolean);
    if (nicks.length && /^(nick|name|никнейм|ник|имя|user|username)$/i.test(nicks[0])) nicks.shift();
    const added = rlAddNicks(nicks);
    rlTestMsg('Из файла: +' + added);
    rlStatus('Из файла загружено: ' + added);
  };
  reader.readAsText(file);
  ev.target.value = '';
}
function royTestAddList() {
  if (!rlEnsureDom() || !rlDom.testArea) return;
  const nicks = rlDom.testArea.value.split(/[\r\n,;\t]+/).map(s => s.trim()).filter(Boolean);
  if (!nicks.length) { rlTestMsg('Список пуст'); return; }
  const added = rlAddNicks(nicks);
  rlDom.testArea.value = '';
  rlTestMsg('Добавлено: ' + added);
}
// ── Тестова гра з ботами: кількість і тактика; боти «пишуть у чат» після кожної зміни зони ──
// Тактики: center — у центральні клітинки зони; smart — випадкова клітинка в зоні; lazy — не рухаються;
// chaos — будь-яка клітинка поля; mix — як справжній чат (40% smart, 25% center, 20% lazy, 10% chaos, 5% «ледь встигають»)
let rlBots = null;
function rlBotsStop() { if (!rlBots) return; rlBots.timers.forEach(clearTimeout); clearInterval(rlBots.iv); rlBots = null; }
function rlSqCells(z) {   // клітинки квадратної зони {cx, cy, radius}
  if (!z) return { x0: 0, y0: 0, n: RL_N };
  const n = rlClamp(Math.round(z.radius * 2), 1, RL_N);
  return { x0: rlClamp(Math.round(z.cx - (n - 1) / 2), 0, RL_N - n), y0: rlClamp(Math.round(z.cy - (n - 1) / 2), 0, RL_N - n), n };
}
function rlBotTarget(kind) {
  const Z = rlSqCells(rlZone), red = RV.red ? rlSqCells(RV.red) : null;
  const inRed = (c, r) => red && c >= red.x0 && c < red.x0 + red.n && r >= red.y0 && r < red.y0 + red.n;
  const pick = list => { const ok = list.filter(([c, r]) => !inRed(c, r)); const L = ok.length ? ok : list; return L.length ? L[secureRandomInt(L.length)] : null; };
  const zone = []; for (let c = Z.x0; c < Z.x0 + Z.n; c++) for (let r = Z.y0; r < Z.y0 + Z.n; r++) zone.push([c, r]);
  if (kind === 'lazy') return null;
  if (kind === 'chaos') return [secureRandomInt(RL_N), secureRandomInt(RL_N)];
  if (kind === 'late' && secureRandomInt(2)) return null;
  if (kind === 'center') {
    const mx = Z.x0 + (Z.n - 1) / 2, my = Z.y0 + (Z.n - 1) / 2, lim = Z.n % 2 ? 1 : 1.5;
    return pick(zone.filter(([c, r]) => Math.max(Math.abs(c - mx), Math.abs(r - my)) <= lim));
  }
  return pick(zone);   // smart / late
}
function rlBotKind(tactic) {
  if (tactic !== 'mix') return tactic;
  const x = secureRandomInt(100);
  return x < 40 ? 'smart' : x < 65 ? 'center' : x < 85 ? 'lazy' : x < 95 ? 'chaos' : 'late';
}
function rlBotSig() { const z = rlZone, r = RV.red; return (z ? z.cx + ',' + z.cy + ',' + z.radius : '-') + '|' + (r ? r.cx + ',' + r.cy + ',' + r.radius : '-'); }
// після зміни зони кожен бот «пише в чат» з випадковою затримкою 0.5–6 с — як живі глядачі
function rlBotsReact() {
  if (!rlBots || rlPhase !== 'playing') return;
  // поки зона звужується — боти стоять: реагують лише ПІСЛЯ анімації (sig не оновлюємо — підхопимо наступним тіком)
  if (rlZoneBusy) return;
  const sig = rlBotSig(); if (sig === rlBots.sig) return; rlBots.sig = sig;
  for (const b of rlBots.list) {
    const go = () => {
      const p = rlPlayers[b.nick]; if (!p || !p.alive || rlPhase !== 'playing') return;
      // запізнілий хід припав на нове звуження — чекаємо, поки воно закінчиться
      if (rlZoneBusy) { rlBots && rlBots.timers.push(setTimeout(go, 300)); return; }
      const c = rlBotTarget(b.kind); if (c) royHandleMessage(b.nick, rlCoordName(c[0], c[1]));
    };
    rlBots.timers.push(setTimeout(go, 500 + secureRandomInt(5500)));
  }
  if (rlBots.timers.length > 3000) rlBots.timers.splice(0, rlBots.timers.length - 1000);
}
function royTestBots() {
  if (!rlEnsureDom()) return;
  if (rlPhase !== 'playing' || rlJoinLocked) { rlTestMsg('Вход закрыт — сначала «Новая»'); return; }
  const n = rlClamp(parseInt((document.getElementById('rl-bot-n') || {}).value, 10) || 30, 1, 1000);
  const tactic = (document.getElementById('rl-bot-tac') || {}).value || 'mix';
  rlBotsStop();
  rlTestMode = true;
  rlBots = { tactic, list: [], sig: '', timers: [], iv: setInterval(rlBotsReact, 700) };
  // заходять поступово, як чат у ролі: спершу по одному, далі — хвилями (≈ n·60 мс, але не довше 40 с)
  const names = { mix: 'как чат', center: 'в центр', smart: 'рандом в зоне', lazy: 'ленивые', chaos: 'хаос' };
  const span = Math.min(40000, Math.max(3000, n * 60));
  const plan = [];
  for (let i = 0; i < n; i++) { const u = (i + Math.random()) / n; plan.push(Math.round(span * Math.pow(u, 0.7) + Math.random() * 400)); }
  plan.sort((a, b) => a - b);
  let added = 0, k = 1;
  const B = rlBots;
  const joinOne = () => {
    if (rlBots !== B || rlPhase !== 'playing' || rlJoinLocked) return;
    let nick; do { nick = 'бот_' + String(k++).padStart(3, '0'); } while (rlPlayers[nick] && k < 9999);
    const kind = rlBotKind(tactic);
    // висадка: у випадкову клітинку (центр-тактика — одразу в центр)
    const c = kind === 'center' ? rlBotTarget('center') : [secureRandomInt(RL_N), secureRandomInt(RL_N)];
    royHandleMessage(nick, rlCoordName(c[0], c[1]));
    if (rlPlayers[nick]) { B.list.push({ nick, kind }); added++; }
    rlTestMsg('Ботов: ' + added + '/' + n + ' · ' + names[tactic] + ' · ТЕСТ (в победители не идёт)');
    if (added === n || added % 25 === 0) { B.sig = rlBotSig(); roySaveState(true); }
  };
  plan.forEach(ms => B.timers.push(setTimeout(joinOne, ms)));
  rlTestMsg('Ботов: 0/' + n + ' · заходят…');
  rlStatus('ТЕСТОВАЯ ИГРА: ' + n + ' ботов заходят (' + names[tactic] + ')');
}
function royTestFromParticipants() {
  const list = (typeof state !== 'undefined' && state && Array.isArray(state.participants)) ? state.participants : [];
  if (!list.length) { rlTestMsg('Участников нет'); return; }
  const added = rlAddNicks(list.map(x => (x && typeof x === 'object') ? (x.nick || x.name || x.username || '') : x));
  rlTestMsg('Из участников: +' + added);
}
