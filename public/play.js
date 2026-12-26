/* ══════════════════════════════════════════════════════════════
   play.js — сторінка фіналіста Батл Рояля (/play?c=<канал>).
   1) показує 4 цифри → гравець пише їх у чат Kick зі свого акаунта → реле привʼязує сторінку до ніка
      (лише якщо нік у поточному фіналі); 2) чекаємо «СТАРТ» стрімера, тим часом вантажимо острів;
   3) бій у 3D (той самий острів і солдати, що на стрімі): бій рахує панель стрімера, сюди ~15 разів/с
      прилітає state, назад летить input (рух, приціл, вогонь, граната).
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const ROOM = new URLSearchParams(location.search).get('c') || '';
const FKEY = (new URLSearchParams(location.search).get('k') || '').toLowerCase();   // ключ фіналу: у кожного фіналу своє посилання
const TOKEN_KEY = 'kp_play_token_' + ROOM;
const ANIMS = ['Idle', 'Run_Gun', 'Idle_Shoot', 'Run_Shoot', 'Death', 'Wave', 'HitReact'];
const LERP_DELAY = 130;                                  // рендеримо трохи минуле — завжди є пара пакетів для лерпу
const TOUCH = matchMedia('(pointer: coarse)').matches || /[?&]touch=1\b/.test(location.search);   // ?touch=1 — примусово тач-керування (планшет із мишкою, перевірка на ПК)
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── екрани ──
const SCR = ['scr-code', 'scr-wait', 'scr-game', 'scr-off'];
function screen(id) { SCR.forEach(s => $(s).classList.toggle('hidden', s !== id)); document.body.classList.toggle('in-game', id === 'scr-game'); if (id === 'scr-game' || id === 'scr-wait') keepAwake(); }
// телефон не має гасити екран посеред фіналу
let wakeL = null;
function keepAwake() {
  if (!TOUCH || !navigator.wakeLock || wakeL) return;
  try { navigator.wakeLock.request('screen').then(l => { wakeL = l; l.addEventListener('release', () => { wakeL = null; }); }, () => {}); } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && document.body.classList.contains('in-game')) keepAwake(); });
function buzz(ms) { if (TOUCH && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }

// ── зʼєднання ──
let ws = null, retry = 0, nick = '', myIdx = -1, phase = 'off', finalists = [];
// те саме посилання веде й у «Забег»: поки не йде бій, раз на 4 с питаємо сервер — почався забіг → перезавантажуємось у нього
setInterval(() => { if (phase === 'fight' || document.hidden) return; fetch('/api/live?c=' + encodeURIComponent(ROOM)).then(r => r.json()).then(j => { if (j && j.run) location.reload(); }).catch(() => {}); }, 4000);
// відкрито як застосунок з екрана «Домой» (iPhone) — без панелей Safari; завжди йдемо в поточний фінал (k=cur), а не в той, з якого додали іконку
const STANDALONE = !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches));
const IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// посилання без ключа (постійне посилання каналу) або іконка з «Домой» — завжди поточний фінал
const FOLLOW = STANDALONE || !FKEY;
function wsUrl() { const k = FOLLOW ? 'cur' : FKEY; return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/play?c=' + encodeURIComponent(ROOM) + (k ? '&k=' + encodeURIComponent(k) : ''); }
function send(o) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(o)); } catch (e) { /* ок */ } } }
function connect() {
  try { ws = new WebSocket(wsUrl()); } catch (e) { schedule(); return; }
  ws.onopen = () => { retry = 0; $('p-reconnect').classList.add('hidden'); let tok = null; try { tok = localStorage.getItem(TOKEN_KEY); } catch (e) {} send({ t: 'hello', role: 'player', token: tok, tch: TOUCH ? 1 : 0 }); };
  ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m && m.t === 'bye') { const w = ws; if (w) { const f = w.onclose; w.onclose = w.onmessage = null; try { w.close(); } catch (e) {} f({ code: m.c }); } return; } onMsg(m); };
  ws.onclose = e => { ws = null; if (FOLLOW && e && e.code === 4004) { schedule(); return; }   // новий фінал — просто перепідключаємось
    if (staleLink || (e && e.code === 4004)) return;   // посилання від минулого фіналу — не перепідключаємось
    if (e && e.code === 4001) { $('p-off-t').textContent = 'Ты открыл игру в другой вкладке или на другом устройстве.'; $('p-off-btn').classList.remove('hidden'); screen('scr-off'); return; } $('p-reconnect').classList.remove('hidden'); schedule(); };
}
function schedule() { setTimeout(connect, Math.min(5000, 500 * (++retry))); }

let staleLink = false;
function onMsg(m) {
  if (m.t === 'stale' && FOLLOW) { nick = ''; return; }   // іконка з екрана «Домой»: переходимо в новий фінал сама
  if (m.t === 'stale') {
    staleLink = true; nick = '';
    $('p-off-t').textContent = 'Эта ссылка от прошлого финала. Возьми новую — она в чате стрима и на экране стримера.';
    $('p-off-btn').classList.add('hidden'); screen('scr-off');
  } else if (m.t === 'code') {
    $('p-code').textContent = m.code; screen('scr-code');
    renderFinals(m.finalists || []);
  } else if (m.t === 'denied') {
    const d = $('p-denied'); d.classList.remove('hidden');
    d.innerHTML = '<b>@' + esc(m.nick) + '</b> не в финале. Код должен отправить финалист <b>со своего аккаунта</b>.';
  } else if (m.t === 'bound') {
    nick = m.nick; try { localStorage.setItem(TOKEN_KEY, m.token); } catch (e) {}
    $('p-nick').textContent = '@' + nick;
    screen('scr-wait');   // карту вантажимо, щойно прийде склад фіналу (у ньому — яка карта)
  } else if (m.t === 'roster') {
    phase = m.phase; finalists = m.finalists || [];
    if (phase !== 'off' && bodyForce !== (m.cam === 'body')) { bodyForce = m.cam === 'body'; if (BC) BC.reset(); if (typeof tSetUi === 'function') tSetUi(); $('p-wait-cam').classList.toggle('hidden', !(bodyForce && BC)); }
    if (!nick) { renderFinals(finalists); return; }
    if (phase !== 'off') { setMap(m.map === 'big'); init3d(); }
    if (phase === 'off') { $('p-off-t').textContent = 'Финал закончился. Спасибо за игру!'; screen('scr-off'); return; }
    if (phase === 'wait') { screen('scr-wait'); return; }
    if ((phase === 'fight' || phase === 'end') && mapMsg) screen('scr-game');
  } else if (m.t === 'map') { if (nick) onMap(m); }
  else if (m.t === 'state') onState(m);
  else if (m.t === 'end') onEnd(m);
}
function renderFinals(list) {
  const el = $('p-finals'); if (!el) return;
  el.innerHTML = list.length ? '<span>Финалисты:</span> ' + list.map(f => '<b style="color:' + esc(f.col || '#fff') + '">@' + esc(f.nick) + '</b>').join(' ') : '';
  // локальне превʼю: чату Kick немає — кнопки «Войти как …» імітують повідомлення з кодом від фіналіста
  if (/^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)$/.test(location.hostname) && list.length) {   // + телефон у тій самій Wi-Fi
    el.innerHTML += '<div class="p-dev">ТЕСТ (только локально): ' + list.map(f => '<button type="button" data-n="' + esc(f.nick) + '">Войти как ' + esc(f.nick) + '</button>').join('') + '</div>';
    el.querySelectorAll('.p-dev button').forEach(b => b.onclick = () => fetch('/api/mock/bind', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: $('p-code').textContent, nick: b.dataset.n }) }));
  }
}

// ══ 3D ══
const V3 = (x, y, z) => new THREE.Vector3(x || 0, y || 0, z || 0);
let W = null, loadP = null;
let hmap = null;
// яка карта у фіналі: острів 160×160 чи велика 1×1 км (каже стрімер у складі фіналу й у карті бою); інша карта, ніж уже завантажена, — перезавантаження
let BIG = false, mapSet = false;
function setMap(big) { if (mapSet && loadP && BIG !== !!big) { location.reload(); return; } BIG = !!big; mapSet = true; }
function ground(x, z) {
  if (BIG && W && W.walk) return Math.max(W.walk.floor(x, z), -0.3);   // велика карта: дороги й тротуари — теж опора (як у стрімера)
  const H = hmap; if (!H) return 0;
  const fx = (x + H.e) / H.step, fz = (z + H.e) / H.step, n = H.n;
  const i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
  const h = H.h, a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
  return Math.max(-0.3, ((a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz) / 100);
}
function setLoad(k, t) { const b = $('p-load-bar'); if (b) b.style.width = Math.round(k * 100) + '%'; if (t) $('p-load-t').textContent = t; }
function init3d() {
  if (loadP) return loadP;
  if (typeof THREE === 'undefined' || !window.BR3) return Promise.resolve(false);
  const big = BIG, loadMap = big ? BR3.loadBig : BR3.loadIsland;
  let done = 0; const parts = 3 + loadMap.parts, tick = () => setLoad(++done / parts);
  setLoad(0.05, 'загружаем карту…');
  loadP = Promise.all([BR3.loadKit().then(x => (tick(), x)), loadMap(tick), BR3.loadGLB(BR3.SOLD_GLB).then(x => (tick(), x)),
    BR3.loadGLB(BR3.GUN_GLB).then(x => (tick(), x), () => (tick(), null))]).then(([kit, isl, sold, gun]) => {
    const cv = $('p-cv');
    const R = BR3.makeRenderer(cv, { dpr: TOUCH ? 1.25 : 1.5 });
    R.toneMappingExposure = 0.95;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.5, big ? (TOUCH ? 1100 : 1900) : 900);
    const L = BR3.lights(scene, 60); L.hemi.intensity = 0.6; L.sun.intensity = 1.2; L.sun.color.set(0xfff0d0);
    BR3.focusSun(L.sun, 0, 0, 46);
    // той самий острів, що на стрімі: рельєф, реквізит, вода, небо (спільна збірка з brcore.js)
    const I = BR3.buildIsland(scene, isl, big
      ? { grid: false, sun: L.sun, shadows: !TOUCH, lite: TOUCH, chunk: 96, farSmall: TOUCH ? 120 : 200, fogNear: TOUCH ? 220 : 350, fogFar: TOUCH ? 950 : 1450 }
      : { grid: false, sun: L.sun, shadows: !TOUCH, lite: TOUCH, fogNear: 150, fogFar: 560 });
    if (big && BR3.ZU.uWFar) BR3.ZU.uWFar.value.set((TOUCH ? 220 : 350) * 0.8, TOUCH ? 950 : 1450);
    hmap = I.hmap;
    const protos = I.protos;
    const wall = BR3.zoneWall(false); wall.visible = false; scene.add(wall);
    const clips = {}; sold.animations.forEach(a => clips[a.name] = a);
    const fx = new BR3.Fx(scene, ground);
    const labels = new BR3.Labels($('scr-game'));
    // кільце під ногами (свій — яскравіше)
    const ringGeo = new THREE.RingGeometry(0.7, 0.95, 32).rotateX(-Math.PI / 2);
    const nm = BR3.nadeModel(), nadeGeo = nm.geo.clone().scale(1.15, 1.15, 1.15), nadeMat = nm.mat;   // власна «лимонка» (brcore.js)
    const loot = new BR3.LootView(scene, ground, I.cropTop);
    W = { loot, big, sunX: 1e9, sunZ: 1e9, walk: new BR3.Walk(I, big ? { solid: true, slope: 1.1 } : undefined), shots: new BR3.Shots(I), R, scene, camera, L, isl: I, protos, clips, sold, fx, labels, wall, ringGeo, nadeGeo, nadeMat, nades: [], fighters: [], crates: [], camPos: V3(), camLook: V3(), camInit: false };
    // зброя в кадрі — спільна зі стрімом (BR3.ViewModel): HK416 з руками бійця й коліматором
    try { W.vm = gun ? new BR3.ViewModel(gun, sold) : null; } catch (e) { console.warn('[play] зброя в кадрі', e); W.vm = null; }
    document.body.classList.toggle('vm', !!W.vm);
    if (BR3.sndInit) BR3.sndInit();
    setLoad(1, 'карта загружена — ждём старт');
    window.addEventListener('resize', resize); applyQ();
    if (pendingMap) { const pm = pendingMap; pendingMap = null; onMap(pm); }
    requestAnimationFrame(loop);
    return true;
  }).catch(e => { console.warn('[play] 3D не завантажилось', e); setLoad(0, 'не удалось загрузить — обнови страницу'); loadP = null; return false; });
  return loadP;
}
// ── автоякість: якщо більшість кадрів довші за 24 мс (менше ~42 к/с), знижуємо якість на щабель (назад не піднімаємо — щоб не гойдалось).
//    0 — усе; 1 — роздільність не вища за 1×, тіні лише від карти й оновлюються раз на 4 кадри; 2 — без тіней, 0.8×; 3 — 0.62×, дальніх бійців не малюємо.
//    Щабель живе до закриття вкладки (sessionStorage), тож наступний фінал одразу стартує на підібраному. ──
let Q = 0, qN = 0, qSlow = 0, qHold = 0, qFrame = 0;
try { Q = Math.max(0, Math.min(3, +sessionStorage.getItem('br_play_q2') || 0)); } catch (e) {}
function applyQ() {
  if (!W) return;
  // телефон: екран щільний (2–3 точки на піксель) — нижче 1× картинка «мильна» й пікселі дерев видно; тож на тачі щаблі 2 → 1.6 → 1.3 → 1
  W.R.setPixelRatio(Math.min((TOUCH ? [2, 1.6, 1.3, 1] : [1.5, 1, 0.8, 0.62])[Q], window.devicePixelRatio || 1));
  resize();
}
function qTick(ms) {
  if (!W || Q >= 3 || !W.fighters.length || document.hidden || ms > 250) return;
  const now = performance.now(); if (now < qHold) return;
  // телефони часто тримають 30 к/с (режим енергозбереження, iPhone) — це нормально, якість знижуємо лише нижче ~25 к/с
  qN++; if (ms > (TOUCH ? 40 : 24)) qSlow++;
  if (qN < 90) return;
  if (qSlow > 54) { Q++; applyQ(); qHold = now + 1500; try { sessionStorage.setItem('br_play_q2', Q); } catch (e) {} }
  qN = qSlow = 0;
}
// бійців поза кадром не малюємо (у солдата 12 тис. трикутників і кістки — це найдорожче в сцені); тінь кидають лише ближні
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere();
function cullFighters() {
  const c = W.camera; c.updateMatrixWorld(); _pm.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
  const sh = Q === 0 && !TOUCH, cp = c.position;
  for (const f of W.fighters) {
    _sp.center.set(f.x, f.y + 1, f.z); _sp.radius = 2.4;
    const on = f.vis && _fr.intersectsSphere(_sp); f.obj.visible = on;
    if (!on) continue;
    const near = sh && (f.x - cp.x) * (f.x - cp.x) + (f.z - cp.z) * (f.z - cp.z) < 2025;
    if (f.sh !== near) { f.sh = near; for (const n of f.ms) n.castShadow = near; }
  }
}
function resize() {
  if (!W) return;
  const w = innerWidth, h = innerHeight; W.sw = w; W.sh = h;
  W.R.setSize(w, h, false); W.camera.aspect = w / h; W.camera.updateProjectionMatrix(); W.labels.resize(w, h);
}
function soldierMat(col, base) {
  const m = base || new THREE.MeshLambertMaterial({ vertexColors: true, skinning: true });
  m.userData.tint = { value: col.clone() };
  m.onBeforeCompile = sh => {
    sh.uniforms.uTint = m.userData.tint;
    sh.vertexShader = 'uniform vec3 uTint;\n' + sh.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.xyz = color.xyz;\n  if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = uTint;\n#endif');
  };
  m.customProgramCacheKey = () => 'br-soldier' + m.type;
  return m;
}

// ── карта бою: бійці й ящики ──
let pendingMap = null, mapMsg = null;
function onMap(m) {
  mapMsg = m;
  m.bo = (m.bx || []).map(b => { const o = { x: b[0], z: b[1], w: b[2], d: b[3], id: b[4], h: b[5] == null ? 1e9 : b[5], dead: false }; if (b[6]) { o.c = Math.cos(b[6]); o.sn = Math.sin(b[6]); } return o; });
  if (nick && (phase === 'fight' || phase === 'end')) screen('scr-game');
  setMap(!!m.big);
  if (!W) { pendingMap = m; init3d(); return; }
  // старих прибрати
  W.fighters.forEach(f => { W.scene.remove(f.obj); W.scene.remove(f.ring); });
  W.crates.forEach(o => W.scene.remove(o));
  W.fighters = []; W.crates = []; W.loot.set([]);
  endShown = false; $('p-end').classList.add('hidden'); states.length = 0; lastState = null; lastCount = 0;
  view.init = false; view.pitch = 0; gun.reset(); shots.length = 0; hist.length = 0; WP.reset(ammo); ammo.wantS = 0; gun.w = 0; adsToggle = false; { const b = $('p-ads'); if (b) b.classList.remove('on'); } specIdx = -1; killer = ''; myPlace = 0; blips.length = 0; zoneNow = null; deadCrates = new Set();
  rosterEls = null; $('pl-roster-l').innerHTML = ''; $('pl-roster-r').innerHTML = ''; feed.length = 0; $('pl-feed').innerHTML = '';
  document.body.classList.remove('lowhp');
  myIdx = m.finalists.findIndex(f => f.nick.toLowerCase() === nick.toLowerCase());
  for (const fz of m.finalists) {
    const o = THREE.SkeletonUtils.clone(W.sold.scene);
    const uni = new THREE.Color().setHSL(BR3.hue(fz.nick) / 360, 0.85, 0.36), mat = soldierMat(uni); mat.map = BR3.soldMap(W.sold);
    const ms = [];
    o.traverse(n => { if (n.isMesh) { n.material = mat; n.castShadow = false; n.frustumCulled = false; ms.push(n); } });   // тінь вмикає cullFighters — лише ближнім
    W.scene.add(o);
    const me = fz.nick.toLowerCase() === nick.toLowerCase();
    const ring = new THREE.Mesh(W.ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(fz.col || '#fff'), transparent: true, opacity: me ? 1 : 0.7, toneMapped: false, depthWrite: false }));
    W.scene.add(ring);
    W.fighters.push({ nick: fz.nick, col: fz.col, obj: o, ring, mixer: new THREE.AnimationMixer(o), act: null, actName: '', me, ms, sh: false, vis: true, x: 0, y: 0, z: 0, yaw: 0, hp: 100, alive: true });
  }
  // ящики (власна модель з набору острова — L_crate)
  const parts = W.protos.L_crate || [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V3(), v = V3(), Y = V3(0, 1, 0);
  m.crates.forEach((c, i) => {
    const g = new THREE.Group();
    for (const part of parts) { const mesh = new THREE.Mesh(part.geo, part.mat); q.setFromAxisAngle(Y, c[3]); s.set(c[4], c[4], c[4]); v.set(c[0], c[1], c[2]); m4.compose(v, q, s).multiply(part.local); mesh.applyMatrix4(m4); mesh.castShadow = !TOUCH; g.add(mesh); }
    if (!parts.length) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.25 * c[4], 1.25 * c[4], 1.25 * c[4]), new THREE.MeshLambertMaterial({ color: 0xb07a3c })); b.position.set(c[0], c[1] + 0.62 * c[4], c[2]); g.add(b); }
    W.scene.add(g); W.crates.push(g);
  });
  W.camInit = false;
  { const mf = W.fighters[myIdx]; if (mf && W.vm) W.vm.tint.value.setHSL(BR3.hue(mf.nick) / 360, 0.85, 0.36); }
  if (m.cx != null && !m.sq) BR3.focusSun(W.L.sun, m.cx, m.cz, 46);   // тіні — навколо поля бою (на широкому полі їдуть за камерою, див. loop)
  W.sunX = W.sunZ = 1e9;
  qN = qSlow = 0; qHold = performance.now() + 3000;   // перші секунди — компіляція шейдерів, їх не рахуємо
  if (!TOUCH) W.R.shadowMap.needsUpdate = true;
}
function play(f, name, once) {
  const clip = W.clips[name]; if (!clip || f.actName === name) return;
  const a = f.mixer.clipAction(clip);
  a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = !!once;
  if (f.act) a.crossFadeFrom(f.act, 0.15, false);
  a.play(); f.act = a; f.actName = name;
}

// ── стан бою ──
const states = [];
let myKit = null, lastState = null, endShown = false, lastCount = 0;
function onState(m) {
  m.at = performance.now();
  states.push(m); while (states.length > 30) states.shift();
  lastState = m;
  // на бій — лише коли бій справді йде і карта вже є (бійці на місцях); до того — екран очікування
  if (m.ph === 'lobby') return;
  if (phase !== 'fight' && phase !== 'end' && nick && mapMsg) { phase = 'fight'; screen('scr-game'); }
  if (!W) return;
  // скільки гранат лишилось (одна на фінал) — сервер знає точно; локально лише зменшуємо одразу після кидка
  // постріли й вибухи — одразу (трасери короткі, лерп їм не потрібен)
  for (const sh of m.s || []) {
    const f = W.fighters[sh[0]]; if (!f) continue;
    if (!f.me) {
      blips.push({ x: f.x, z: f.z, t: performance.now() });
      const mf = myF();
      if (mf && mf.alive && sh[4] && fpsOn() && Math.hypot(sh[1] - view.px, sh[3] - view.pz) < 1.4 && Math.abs(sh[2] - view.py - 1) < 1.7) { const hx = f.x, hz = f.z; W.fx.later(W.fx.flight(V3(hx, f.y + 1.3, hz), V3(sh[1], sh[2], sh[3]), sh[6] | 0), () => hurtFrom(hx, hz)); }
    }
    if (f.me && fpsOn()) { if (sh[4]) { const p = V3(sh[1], sh[2], sh[3]); W.fx.later(W.fx.flight(V3(view.px, view.py + 1.5, view.pz), p, sh[6] | 0) - (performance.now() - firedAt) / 1000, () => { W.fx.star(p); hitMarker(!!sh[5]); }); } continue; }   // позначка — коли куля долетіла
    const from = V3(f.x + Math.sin(f.yaw) * 0.95, f.y + 1.3, f.z + Math.cos(f.yaw) * 0.95), to = V3(sh[1], sh[2], sh[3]);
    W.fx.fly(from, to, sh[6] | 0, () => { if (sh[4]) W.fx.star(to); else W.fx.hit(to, null); });
    const fp = fpsOn(), d = fp ? Math.hypot(view.px - from.x, view.pz - from.z) : myF() ? Math.hypot(myF().x - from.x, myF().z - from.z) : 20;
    const sw = sh[6] | 0, er = sw === 1 ? 170 : sw ? 75 : 45;   // снайперку чути здалеку
    if (d < er) BR3.shotSnd(sw, f.me ? 0.4 : Math.max(0.06, 0.42 * Math.pow(1 - d / (er + 3), 1.6)), f.me, fp ? panOf(from.x, from.z) : 0);
    if (sw === 2) for (let q = 0; q < 5; q++) { const kk = 0.045 * Math.max(3, from.distanceTo(to)); W.fx.tracer(from, V3(to.x + (Math.random() - 0.5) * 2 * kk, to.y + (Math.random() - 0.5) * 2 * kk, to.z + (Math.random() - 0.5) * 2 * kk), 2); }
    // куля пролетіла повз голову — свист із того боку, де вона пройшла
    if (fp && !f.me && !sh[4]) {
      const hx = view.px, hy = view.py + 1.5, hz = view.pz, ax = to.x - from.x, ay = to.y - from.y, az = to.z - from.z, L2 = ax * ax + ay * ay + az * az || 1;
      const t = Math.max(0, Math.min(1, ((hx - from.x) * ax + (hy - from.y) * ay + (hz - from.z) * az) / L2)), cx = from.x + ax * t, cy = from.y + ay * t, cz = from.z + az * t;
      if (t > 0.05 && Math.hypot(cx - hx, cy - hy, cz - hz) < 2.4) BR3.snd('br-whiz', 0.5, 0.9 + Math.random() * 0.25, 140, panOf(cx, cz));
    }
  }
  for (const e of m.e || []) {
    if (e[0] === 'x') { W.fx.boom(V3(e[1], e[2], e[3]), e[4] || 1); BR3.snd('br-boom', fpsOn() ? Math.max(0.15, 0.85 - Math.hypot(e[1] - view.px, e[3] - view.pz) / 70) : 0.7, 0.9 + Math.random() * 0.2, 60, fpsOn() ? panOf(e[1], e[3]) : 0); if (fpsOn() && Math.hypot(e[1] - view.px, e[3] - view.pz) < 7) hurtFrom(e[1], e[3]); }
    else if (e[0] === 'k') addFeed(e[1], e[2], e[3]);
    else if (e[0] === 'a') announce(e[1], e[2], e[3]);
    else if (e[0] === 'l') { const f = W.fighters[e[1]], t = BR3.LOOT.types[e[2]]; if (f && f.me && t) { lootToast(t); BR3.snd('br-magin', 0.5, t === 'ammo' ? 1.1 : t === 'med' ? 1.3 : 0.75); buzz(20); } }
  }
  if (m.l) W.loot.set(m.l);
  { const vs = new Set(m.v || []); W.fighters.forEach((f, i) => W.loot.wear(f, vs.has(i))); }
  { const k = (m.k || []).find(r => r[0] === myIdx); myKit = k ? k.slice(1) : null; BR3.lootKit($('p-kit'), k ? k.slice(1, 6) : [0, 0, 0, 0, 0]); }
  { const g = new Map(m.g || []); W.fighters.forEach((f, i) => { f.wpn = g.get(i) || 0; }); }
  view.sp = m.sp > 0 ? m.sp : 1;
  reconcile(m);
  if (m.zt) zoneHud(m.zt);
  // відлік
  const c = $('p-count');
  if (m.ph === 'count' && m.cd > 0) { if (m.cd !== lastCount) { lastCount = m.cd; c.textContent = m.cd; pop(c); BR3.snd('br-beep', 0.6); } }
  else if (m.ph === 'fight' && lastCount > 0) { lastCount = 0; c.textContent = 'БОЙ!'; pop(c); BR3.snd('br-go', 0.7); setTimeout(() => { if (c.textContent === 'БОЙ!') c.textContent = ''; }, 900); }
}
// ── інтерфейс як у стрімера ──
function avatarHtml(n) {
  const l = (String(n).match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase();
  return '<span class="sf-av-l">' + esc(l) + '</span><img alt="" src="/api/avatar/' + encodeURIComponent(n) + (ROOM ? '?c=' + encodeURIComponent(ROOM) : '') + '" onload="if(this.naturalWidth)this.classList.add(\'ok\')" onerror="this.remove()">';
}
let rosterEls = null, rosterT = 0;
function renderRoster() {
  if (!W || !W.fighters.length) return;
  if (!rosterEls) rosterEls = new Array(W.fighters.length);
  const mk = i => { const f = W.fighters[i], el = document.createElement('div'); el.className = 'sf-pt' + (f.me ? ' me' : ''); el.style.setProperty('--pc', BR3.cssOf(f.nick));
    el.innerHTML = '<div class="sf-pt-av">' + avatarHtml(f.nick) + '</div><em></em><i><b></b></i>'; return el; };
  const list = W.fighters.map((f, i) => ({ f, i })).sort((a, b) => (b.f.alive - a.f.alive) || ((b.f.kills || 0) - (a.f.kills || 0)) || (a.i - b.i));
  const MAXR = 8, half = Math.min(MAXR, Math.ceil(list.length / 2)), Lh = $('pl-roster-l'), Rh = $('pl-roster-r');
  list.forEach(({ f, i }, k) => {
    const box = k < half ? Lh : k < half + MAXR ? Rh : null;
    if (!box) { const o = rosterEls[i]; if (o && o.parentNode) o.parentNode.removeChild(o); return; }
    const el = rosterEls[i] || (rosterEls[i] = mk(i));
    if (el.parentNode !== box) box.appendChild(el);
    el.style.order = k; el.classList.toggle('dead', !f.alive);
    el.querySelector('b').style.width = Math.max(0, Math.min(100, f.hp)) + '%';
    const em = el.querySelector('em'); em.textContent = f.kills || ''; em.style.display = f.kills ? '' : 'none';
  });
}
function zoneHud(z) {
  $('pl-zone-t').textContent = z[0]; $('pl-zone-l').textContent = z[1];
  const ring = $('pl-zone-ring'); ring.style.transform = 'scaleX(' + Math.max(0, Math.min(1, z[2])).toFixed(3) + ')'; ring.classList.toggle('hot', !!z[3]);
}
const KF_ICO = { sniper: BR3.W_ICO[1], shotgun: BR3.W_ICO[2], boom: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="6"/><path d="M15 7l3-3M17 4h3v3"/></svg>', zone: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  head: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>', gun: '<svg viewBox="0 0 24 24"><path d="M3 10h13l3-2h2v4h-3l-2 2H9l-1 4H5l1-4H3z"/></svg>' };
const feed = [];
function addFeed(ai, bi, kind) {
  if (!W) return;
  const A = W.fighters[ai], B = W.fighters[bi]; if (!B) return;
  feed.unshift({ a: A ? A.nick : null, b: B.nick, ca: A ? A.ctl : 1, cb: B.ctl, kind, t: performance.now(), meA: A && A.me, meB: B.me }); feed.length = Math.min(feed.length, 6);
  if (A && A.me && !B.me) killBanner(B.nick, kind === 'head');
  if (B.me) killer = A && !A.me ? '@' + A.nick : kind === 'zone' ? 'зона' : 'взрыв';
  const el = $('pl-feed');
  el.innerHTML = feed.map((x, k) => '<div class="sf-kf' + (k === 0 ? ' new' : '') + '" style="opacity:' + (1 - k * 0.12).toFixed(2) + '">' +
    (x.a ? '<b style="color:' + BR3.cssOf(x.a) + '">' + BR3.ctlSvg(x.ca) + esc(x.meA ? 'ТЫ' : x.a) + '</b>' : '<b class="sf-kf-env">' + (x.kind === 'zone' ? 'ЗОНА' : 'ВЗРЫВ') + '</b>') +
    '<i class="sf-kf-' + esc(x.kind) + '">' + (KF_ICO[x.kind] || KF_ICO.gun) + '</i>' +
    '<span style="color:' + BR3.cssOf(x.b) + '">' + BR3.ctlSvg(x.cb) + esc(x.meB ? 'ТЫ' : x.b) + '</span></div>').join('');
}
function announce(k, n, tone) {
  const a = $('pl-ann'); $('pl-ann-k').textContent = k; $('pl-ann-n').textContent = n || '';
  a.className = 'sf-announce ' + (tone || ''); void a.offsetWidth; a.classList.add('show');
  clearTimeout(a._t); a._t = setTimeout(() => a.classList.remove('show'), 2200);
}
function pop(el) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
function myF() { return W && W.fighters[myIdx]; }
function onEnd(m) {
  if (endShown) return; endShown = true;
  const el = $('p-end'), win = m.w === myIdx && myIdx >= 0;
  const mf = myF(), st = mf ? '<div class="p-end-s"><span>место <b>#' + (win ? 1 : (myPlace || 2)) + '</b></span><span>выбито <b>' + (lastState && lastState.f[myIdx] && lastState.f[myIdx][8] || mf.kills || 0) + '</b></span></div>' : '';
  el.innerHTML = (win ? '<div class="p-end-k">ТЫ ПОБЕДИЛ!</div><div class="p-end-n">@' + esc(nick) + '</div>'
    : '<div class="p-end-k">ФИНАЛ ОКОНЧЕН</div><div class="p-end-n">' + (m.nick ? 'Победил @' + esc(m.nick) : 'Ничья') + '</div>') + st;
  document.body.classList.remove('lowhp');
  if (document.exitPointerLock) try { document.exitPointerLock(); } catch (e) {}
  el.classList.remove('hidden'); el.classList.toggle('win', win);
}

// ── інтерполяція й рендер ──
function lerpAng(a, b, t) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
let lastT = performance.now();
// ══ FPS: погляд гравця (свій, миттєвий), передбачення власного руху, зброя в кадрі ══
const PST = { x: 0, z: 0, gy: 0, jy: 0, jvy: 0, vx: 0, vz: 0, shift: 0, landed: false }, CMD = {};   // свій боєць для BR3.fpMove (ті самі правила руху, що рахує стрімер)
const gun = new BR3.FpGun();                             // такт вогню, віддача, розкид — спільні зі стрімом
const shots = [];                                        // останні постріли [номер, ціль, частина, кут, нахил] — їдуть стрімеру з кожним пакетом
let shotN = Math.floor(Date.now() / 50) % 100000000;     // номери ростуть і після перезавантаження сторінки
const PART = { head: 1, body: 2, leg: 3 };
// Звірка з сервером. Сервер у кожному стані каже, який наш пакет керування він застосував останнім і скільки мс той уже діє, —
// тож порівнюємо його позицію з НАШОЮ ж у той самий момент (а не з теперішньою): затримка мережі руху не гальмує й не «тягне назад».
const hist = [], qT = new Float64Array(64); let inq = 0;
function reconcile(m) {
  const r = m.f && m.f[myIdx]; if (!r || !view.init || !hist.length) return;
  if (!(r[14] > 0) || inq - r[14] >= 64) return;
  const t = qT[r[14] & 63] + (r[15] || 0); let a = hist[0], b = hist[hist.length - 1];
  if (t < a.t) return;
  for (let i = hist.length - 1; i > 0; i--) if (hist[i - 1].t <= t) { a = hist[i - 1]; b = hist[i]; break; }
  const k = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1;
  let ex = r[0] - (a.x + (b.x - a.x) * k), ez = r[2] - (a.z + (b.z - a.z) * k); const e = Math.hypot(ex, ez);
  if (e < 0.02) return;
  const kk = e > 3 ? 1 : 0.3; ex *= kk; ez *= kk;   // дрібну розбіжність знімаємо плавно, велику (відкинуло, телепорт) — одразу
  PST.x += ex; PST.z += ez; for (const h of hist) { h.x += ex; h.z += ez; }
  if (e > 3) { PST.vx = PST.vz = 0; PST.gy = W.walk.probe(PST.x, PST.z, 1e9, W.walk.P).y; PST.jy = PST.jvy = 0; view.py = PST.gy; }
}
const view = { gy: null, yaw: Math.PI, pitch: 0, init: false, px: 0, py: 0, pz: 0, bob: 0, kick: 0, sway: 0, fireCd: 0, flash: 0, hitT: 0, headT: 0,
  adsK: 0, sprK: 0, jy: 0, jvy: 0, jn: 0, land: 0, stepD: 0, ads: false, sprint: false, afT: 0, onTg: false };
// звідки звук: -1 ліворуч … 1 праворуч відносно погляду гравця
function panOf(wx, wz) { const dx = wx - view.px, dz = wz - view.pz, d = Math.hypot(dx, dz) || 1; return Math.max(-1, Math.min(1, (-dx * Math.cos(view.yaw) + dz * Math.sin(view.yaw)) / d)) * 0.85; }
let lootTo = 0;
function lootToast(t) { const el = $('p-loot'); el.textContent = BR3.LOOT.name[t]; el.style.color = '#' + BR3.LOOT.col[t].toString(16).padStart(6, '0'); el.classList.add('on'); clearTimeout(lootTo); lootTo = setTimeout(() => el.classList.remove('on'), 1500); }
const STEPS = ['br-step1', 'br-step2', 'br-step3', 'br-step4'];
function stepSnd(vol, pan) { BR3.snd(STEPS[(Math.random() * 4) | 0], vol, 0.88 + Math.random() * 0.24, 0, pan || 0); }
function loop() {
  requestAnimationFrame(loop);
  if (W && (innerWidth !== W.sw || innerHeight !== W.sh)) resize();   // поворот/повний екран на телефоні: resize буває раніше за нові розміри
  const now = performance.now(), raw = now - lastT, dt = Math.min(0.05, raw / 1000); lastT = now; qTick(raw);
  if (!W || !W.fighters.length || !states.length) { if (W) render(); return; }
  // дві сусідні копії стану навколо «зараз мінус затримка»
  const rt = now - LERP_DELAY; let a = states[0], b = states[states.length - 1];
  for (let i = states.length - 1; i > 0; i--) { if (states[i - 1].at <= rt) { a = states[i - 1]; b = states[i]; break; } }
  const k = b.at > a.at ? Math.max(0, Math.min(1, (rt - a.at) / (b.at - a.at))) : 1;
  const latest = states[states.length - 1];
  let aliveN = 0; const many = W.fighters.length > 24;
  W.fighters.forEach((f, i) => {
    const A = a.f[i], B = b.f[i]; if (!A || !B) return;
    f.x = A[0] + (B[0] - A[0]) * k; f.y = A[1] + (B[1] - A[1]) * k; f.z = A[2] + (B[2] - A[2]) * k; f.yaw = lerpAng(A[3], B[3], k);
    f.hp = B[4]; f.alive = !!B[5]; f.kills = B[8] || 0; if (f.alive) aliveN++;
    f.ctl = latest.f[i] ? latest.f[i][7] : 1;   // 0 — бот, 1 — ПК, 2 — телефон
    if (f.me) { const L = latest.f[i]; if (L) { f.sx = L[0]; f.sy = L[1]; f.sz = L[2]; f.hp = L[4]; f.alive = !!L[5]; f.srvAmmo = L[10]; f.srvReload = !!L[11]; } }
    f.crouch = !!B[9]; f.cs = (f.cs || 1) + ((B[9] ? 0.7 : 1) - (f.cs || 1)) * Math.min(1, dt * 12);
    if (f.lx != null && f.alive && !f.me) {
      f.stepD = (f.stepD || 0) + Math.min(1, Math.hypot(f.x - f.lx, f.z - f.lz));
      if (f.stepD > 2.3) { f.stepD = 0; const d = Math.hypot(f.x - view.px, f.z - view.pz); if (!B[9] && d < 17 && fpsOn() && f.y - ground(f.x, f.z) < 0.2) stepSnd(0.5 * Math.pow(1 - d / 17, 1.5), panOf(f.x, f.z)); }
    }
    f.lx = f.x; f.lz = f.z;
    // вибитий полежав — і зник; хто вже був вибитий до нашого входу, того не показуємо взагалі
    if (f.alive || B[6] === 5) { f.deadT = 0; f.seen = true; } else f.deadT = f.seen ? (f.deadT || 0) + dt : 99;
    const gk = BR3.goneK(f.deadT); if (gk >= 1) { f.vis = false; f.ring.visible = false; return; }
    const an = ANIMS[B[6]] || 'Idle'; play(f, an, an === 'Death' || an === 'HitReact');
    const cd = many ? Math.hypot(f.x - W.camera.position.x, f.z - W.camera.position.z) : 0;
    if (cd < 140 && (f.obj.visible || !f.alive || f.me)) f.mixer.update(dt);   // живих за кадром не анімуємо
    BR3.holdGun(f, f.alive ? f.wpn || 0 : 0);
    f.obj.position.set(f.x, f.y - gk * BR3.GONE_SINK, f.z); f.obj.rotation.set(0, f.yaw, 0); f.obj.scale.set(1, f.cs, 1);
    f.ring.visible = f.alive && !f.me && cd < 200; f.ring.position.set(f.x, ground(f.x, f.z) + 0.08 + W.isl.cropTop(f.x, f.z), f.z);
    f.vis = !(f.me && f.alive && fpsOn()) && cd < (Q >= 3 ? 160 : 330);   // від першої особи себе не бачимо; дуже далеких не малюємо. Остаточно видимість ставить cullFighters()
  });
  const dead = new Set(b.cr || []); W.crates.forEach((g, i) => { g.visible = !dead.has(i); });
  const ns = b.n || [];
  while (W.nades.length < ns.length) { const mm = new THREE.Mesh(W.nadeGeo, W.nadeMat); W.scene.add(mm); W.nades.push(mm); }
  W.nades.forEach((mm, i) => { mm.visible = i < ns.length; if (i < ns.length) { mm.position.set(ns[i][0], ns[i][1], ns[i][2]); mm.rotation.set(performance.now() * 0.011 + i, i * 1.3, performance.now() * 0.007); } });
  zoneNow = b.z || null; deadCrates = dead;
  if (b.z) { BR3.ZU.uZone.value.set(b.z[0], b.z[1], b.z[2], 1); W.wall.visible = true; W.wall.position.set(b.z[0], -1, b.z[1]); W.wall.scale.set(b.z[2], 22, b.z[2]); }
  else { BR3.ZU.uZone.value.w = 0; W.wall.visible = false; }
  BR3.ZU.uTime.value += dt;
  W.fx.step(dt, W.camera);
  const me = myF();
  $('p-alive').textContent = aliveN;
  if (me) {
    $('p-hpfill').style.width = Math.max(0, me.hp) + '%'; $('p-hptext').textContent = Math.max(0, me.hp);
    $('p-hpfill').style.background = me.hp > 50 ? '#f2f4f5' : me.hp > 25 ? '#ffb62e' : '#ff4d3d';
    $('p-kills').textContent = me.kills || 0;
    ammoHud(me, dt);
    $('p-spec').classList.toggle('hidden', me.alive || endShown);
    if (me.wasAlive && !me.alive) { myPlace = aliveN + 1; if (document.exitPointerLock) try { document.exitPointerLock(); } catch (e) {} }
    me.wasAlive = me.alive;
    if (!me.alive) {
      const sp = W.fighters[specIdx], txt = (killer ? 'Тебя выбил' + (killer[0] === '@' ? ' ' : 'а ') + killer : 'Тебя выбили') + ' · место #' + (myPlace || aliveN + 1) + (sp && sp.alive ? ' — смотришь за @' + sp.nick + (TOUCH ? '  (тапни — другой боец)' : '  (← → другой боец)') : '');
      if ($('p-spec').textContent !== txt) $('p-spec').textContent = txt;
    }
    const low = me.alive && me.hp <= 30 && !endShown;
    document.body.classList.toggle('lowhp', low);
    if (low) { hbT -= dt; if (hbT <= 0) { hbT = 0.6 + me.hp / 75; BR3.snd('br-heart', 0.65); } } else hbT = 0;
    if (me.lastHp != null && me.hp < me.lastHp && me.alive) { BR3.snd('br-hurt', 0.5, 0.95 + Math.random() * 0.1, 220); buzz(30); }
    if (me.lastHp != null && me.hp < me.lastHp) { $('p-dmg').classList.remove('on'); void $('p-dmg').offsetWidth; $('p-dmg').classList.add('on'); }
    me.lastHp = me.hp;
  }
  rosterT -= dt; if (rosterT <= 0) { rosterT = 0.25; renderRoster(); }
  if (b.w >= 0 && !endShown) onEnd({ w: b.w, nick: W.fighters[b.w] && W.fighters[b.w].nick });
  if (fpsOn()) fpsStep(dt, me); else camera(dt, me);
  // фон: острів (вітер, море, птахи) і гул бурі — гучніше біля межі зони, найгучніше за нею
  { const live = phase === 'fight' && !endShown; let st = 0;
    if (live && zoneNow && me && me.alive) { const edge = zoneNow[2] - Math.hypot(view.px - zoneNow[0], view.pz - zoneNow[1]); st = edge < 0 ? 0.5 : Math.max(0, 1 - edge / 9) * 0.3; }
    BR3.sndLoop('br-amb', live ? 0.05 : 0, 0.8); BR3.sndLoop('br-storm', st, 0.35); }
  if (mapMsg && mapMsg.sq) { const cp = fpsOn() ? W.camera.position : W.camLook; if (Math.hypot(cp.x - W.sunX, cp.z - W.sunZ) > 14) { W.sunX = cp.x; W.sunZ = cp.z; BR3.focusSun(W.L.sun, cp.x, cp.z, 46); } }
  radar(me);
  document.body.classList.toggle('fps', fpsOn());
  labels(me);
  render();
}
// «Бодікамера»: вид із камери на грудях — ширококутний об'єктив, кадр доганяє зброю. Лише вигляд: правила ті самі.
// ПОКИ СХОВАНО (власник, 2026-12-21: «доробимо ще»): працює лише з ?cam=body в адресі (клавіша V, рядок у ⚙) або коли режим увімкнув стрімер зі своєї ?cam=body
const BODY_DEV = /[?&]cam=body\b/.test(location.search);
let bodyOn = BODY_DEV;
const BC = BR3.NEXT && BR3.BodyCam ? new BR3.BodyCam() : null;
let bodyForce = false;   // режим фіналу «Бодикамера» (вмикає стрімер): вигляд один для всіх, вимкнути не можна
function bodyWant() { return !!(BC && (bodyOn || bodyForce)); }
function bodyNow() { return !!(bodyWant() && fpsOn() && !(W.vm && W.vm.scoped())); }
function bodyToggle() {
  if (!BC || !(BODY_DEV || bodyForce)) return;
  if (!bodyForce) { bodyOn = !bodyOn; BC.reset(); }
  const el = $('p-sens'); el.textContent = bodyForce ? 'Бодикамера — режим финала' : 'Бодикамера: ' + (bodyOn ? 'вкл' : 'выкл'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}
function canAct() { return !!(lastState && lastState.ph === 'fight'); }
function fpsOn() { const me = myF(); return !!(me && me.alive && phase === 'fight' && !endShown); }
// накладка реєстратора: час і номер камери (раз на секунду)
let bodyHudT = 0;
function bodyHud() {
  const el = $('p-bc-t'); if (!el) return; const s = Math.floor(Date.now() / 1000); if (s === bodyHudT) return; bodyHudT = s;
  const d = new Date(), p = n => String(n).padStart(2, '0');
  el.textContent = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '  ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  const me = myF(), n = $('p-bc-n'); if (n && me) n.textContent = 'CAM ' + p((W.fighters.indexOf(me) + 1) % 100) + ' · ' + (me.nick || me.name || '');
}
function render() {
  W.isl.step(0, W.camera);   // небо — за камерою; вітряк і човни беруть час із uTime
  cullFighters();
  if (Q === 1 && !TOUCH && (++qFrame & 3) === 0) W.R.shadowMap.needsUpdate = true;
  const body = bodyNow(); document.body.classList.toggle('bcam', body);
  if (body) { BC.render(W.R, W.scene, W.camera, W.vm, TOUCH); bodyHud(); }
  else {
    BR3.BodyCam.off(W.vm);
    W.R.autoClear = true; W.R.render(W.scene, W.camera);
    if (fpsOn() && W.vm) W.vm.draw(W.R, W.camera.aspect);
  }
  BR3.scopeView($('scr-game'), !!(fpsOn() && W.vm && W.vm.scoped()));
}
const MAG = BR3.FP.MAG, WP = BR3.wpn, WPN = BR3.WPN;
let hbT = 0;
// набої й дві зброї — ті самі правила, що в стрімера (BR3.wpn); він головний, тут — передбачення
const ammo = { syncT: 0, rp: 0, spT: -1e9 }; BR3.wpn.reset(ammo);
// перемкнути зброю: 0 — автомат, 1 — знайдена
function swapTo(s) { if (!fpsOn()) return; const w0 = WP.cur(ammo); if (WP.slot(ammo, s)) { ammo.rp = 0; adsToggle = false; { const b = $('p-ads'); if (b) b.classList.remove('on'); } BR3.snd('br-ads', 0.4, 0.9); } if (w0 !== WP.cur(ammo)) { gun.reset(); gun.w = WP.cur(ammo); } }
// F: обміняти знайдену зброю на ту, що лежить поруч, — робить стрімер, сюди вона приходить у myKit
let takeN = 0;
function takeGun() { if (fpsOn() && takeL) takeN++; }
let takeL = null;
function startReload() { if (!fpsOn() || !WP.reload(ammo)) return; ammo.rp = 0; reloadReq = performance.now() + 300; BR3.snd('br-ads', 0.4, 1.15); }
let reloadReq = 0;
function ammoHud(me, dt) {
  const sdt = dt * (view.sp || 1), w = WP.cur(ammo), now = performance.now();
  if (ammo.reload > 0) {   // перезарядка: звуки — у такт анімації зброї
    const p = 1 - Math.max(0, ammo.reload - sdt) / ammo.rlT; BR3.rlSnd(w, ammo.rp, p); ammo.rp = p;
  } else ammo.rp = 0;
  WP.step(ammo, sdt);
  // що в другому слоті — знає стрімер: підібрав нову зброю — вона одразу в руках
  const k = myKit;
  if (k && k[5] !== ammo.sp && now - ammo.spT > 700) { const nw = k[5] || 0; ammo.sp = nw; ammo.sa = k[6] || 0; ammo.sr = k[7] || 0; ammo.spT = now; if (nw) { ammo.slot = 0; swapTo(1); } else { ammo.slot = 0; ammo.reload = 0; gun.reset(); gun.w = 0; } }
  // звірка набоїв (раз на секунду, якщо розійшлись — довіряємо стрімеру)
  ammo.syncT -= dt;
  if (ammo.syncT <= 0 && me.srvAmmo != null && me.srvAmmo >= 0) { ammo.syncT = 1;
    if (!me.srvReload && !(ammo.reload > 0) && now - firedAt > 600) { if (Math.abs(me.srvAmmo - ammo.ammo) > 1) ammo.ammo = me.srvAmmo; if (k && k[5] && k[5] === ammo.sp) { ammo.sa = k[6]; ammo.sr = k[7]; } }
    else if (k && k[5] && k[5] === ammo.sp) ammo.sr = Math.max(ammo.sr, ammo.reload > 0 ? 0 : k[7]); }
  const n = WP.left(ammo, WP.cur(ammo)), wc = WP.cur(ammo);
  $('p-ammo-n').textContent = n; $('p-ammo-r').textContent = '/ ' + (wc ? ammo.sr : MAG); BR3.wpnHud($('p-wp'), ammo); document.body.classList.toggle('two', !!ammo.sp);
  takeL = fpsOn() ? WP.near(ammo, W.loot.list, view.px, view.pz) : null; BR3.takeHint($('p-take'), takeL);
  const el = $('p-ammo'); el.classList.toggle('rl', ammo.reload > 0); el.classList.toggle('low', n <= (wc ? 1 : 6));
}
// передбачення: свій боєць рухається одразу від клавіш, сервер лише поправляє (без відчуття затримки)
function fpsStep(dt, me) {
  if (!view.init) {
    view.px = me.sx != null ? me.sx : me.x; view.pz = me.sz != null ? me.sz : me.z; view.py = view.gy = me.y; view.yaw = me.yaw; view.init = true;
    // старт — обличчям до центру поля бою (а не в найближче дерево)
    if (mapMsg && mapMsg.cx != null && Math.hypot(mapMsg.cx - view.px, mapMsg.cz - view.pz) > 1.5) view.yaw = Math.atan2(mapMsg.cx - view.px, mapMsg.cz - view.pz);
    view.pitch = 0; view.lyaw = view.yaw; view.lpitch = 0; view.swx = view.swy = 0;
    view.adsK = view.sprK = view.jy = view.jvy = view.land = view.stepD = view.afT = 0; nadeCd = 0; nadeLeft = 1;
    PST.x = view.px; PST.z = view.pz; PST.gy = view.gy; PST.jy = PST.jvy = PST.vx = PST.vz = 0; PST.coy = PST.jbuf = PST.slow = 0; gun.reset(); hist.length = 0; if (W.vm) W.vm.snap();
  }
  const opx = view.px, opz = view.pz, act = canAct(), gsp = view.sp || 1, sdt = dt * gsp, now = performance.now();
  // до «БОЙ!» (інтро й відлік 3-2-1) — стоїмо: сервер ще не рухає бійця
  const mv = act ? moveVec() : { x: 0, z: 0, len: 0, fwd: 0 };
  const cr = crouching(), fire = wantFire();
  // приціл (ПКМ) і спринт (Shift, лише вперед): приціл важливіший; стрільба й присідання спринт скасовують
  view.ads = act && adsWanted() && ammo.reload <= 0 && !(ammo.draw > 0);
  view.sprint = act && sprintWanted() && mv.fwd > 0.5 && !cr && !view.ads && !fire;
  view.adsK += ((view.ads ? 1 : 0) - view.adsK) * Math.min(1, dt * 15); view.sprK += ((view.sprint ? 1 : 0) - view.sprK) * Math.min(1, dt * 9);
  if (view.ads !== view.wasAds) { view.wasAds = view.ads; BR3.snd('br-ads', 0.3, view.ads ? 1.25 : 1.0, 120); }
  document.body.classList.toggle('ads', view.adsK > 0.5 && gun.w !== 2);   // у дробовика перехрестя лишається: воно показує конус шроту
  // рух — BR3.fpMove: розгін і гальмування, керування в повітрі, стрибок із «запасом» біля краю й перед приземленням,
  // будинки й стовбури не пускають, по мостах і каменях ходимо, у воду — вбрід. Стрімер рахує те саме; розбіжність знімає reconcile()
  const M = mapMsg, c = CMD;
  if (M && M.bo) for (const b of M.bo) if (b.id >= 0) b.dead = deadCrates.has(b.id);
  c.mx = mv.x; c.mz = mv.z; c.yaw = view.yaw; c.cr = cr; c.sp = view.sprint; c.ads = view.ads; c.jump = jumpReq && act;
  if (jumpReq && act) view.jn = (view.jn + 1) % 100000;   // стрімеру — «натиснув стрибок» (чи вийде стрибнути, він вирішує за тими самими правилами)
  jumpReq = false;
  BR3.fpMove(PST, c, sdt, W.walk, M && M.bo);
  if (M && M.cx != null) { const lim = M.sq ? M.sq - 0.3 : M.hr || M.ar - 0.3, ad = M.sq ? Math.max(Math.abs(PST.x - M.cx), Math.abs(PST.z - M.cz)) : Math.hypot(PST.x - M.cx, PST.z - M.cz); if (ad > lim) { PST.x = M.cx + (PST.x - M.cx) / ad * lim; PST.z = M.cz + (PST.z - M.cz) / ad * lim; } }   // за поле бою вибігти можна — назад жене зона
  view.px = PST.x; view.pz = PST.z; view.gy = PST.gy; view.jy = PST.jy; view.jvy = PST.jvy;
  view.py += PST.shift; view.py += (view.gy - view.py) * Math.min(1, dt * 16);
  hist.push({ t: now, x: PST.x, z: PST.z }); if (hist.length > 120) hist.shift();
  if (PST.jumped) stepSnd(0.4);
  if (PST.landed) { view.land = Math.min(1, 0.35 + PST.impact / 9); BR3.snd('br-jland', 0.45, 0.95 + Math.random() * 0.1, 120); }
  view.land = Math.max(0, view.land - dt * 4.5);
  const spd = Math.hypot(PST.vx, PST.vz), air = view.jy > 0.02, moving = spd > 0.6 && !air;
  // власні кроки — за пройденим шляхом (навприсядки тихіше, на спринті гучніше й частіше)
  if (moving) { view.stepD += Math.min(0.5, Math.hypot(view.px - opx, view.pz - opz)); if (view.stepD > (view.sprint ? 2.5 : cr ? 1.5 : 2.0)) { view.stepD = 0; stepSnd(cr ? 0.12 : view.sprint ? 0.42 : 0.3); } }
  // зброя: такт, віддача (приціл = погляд + зсув віддачі; коли черга скінчилась — зсув повертається)
  gun.step(sdt);
  const gs = { ads: view.ads, crouch: cr, air, speed: spd };
  const ay = view.yaw + gun.ry, ap = Math.max(-1.4, Math.min(1.4, view.pitch + gun.rp));
  view.eye = (view.eye || 1.62) + ((cr ? 1.05 : 1.62) - (view.eye || 1.62)) * Math.min(1, dt * 12);
  const cam = W.camera, vm = W.vm, A = view.adsK * view.adsK * (3 - 2 * view.adsK);
  const body = bodyWant();
  const fov = (body ? BR3.BodyCam.fov(gun.w, A) : 74 - (74 - (WPN[gun.w].FOV || 44)) * A) + 5 * view.sprK * Math.min(1, spd / 6);
  if (Math.abs(cam.fov - fov) > 0.05 || cam.near !== 0.08) { cam.fov = fov; cam.near = 0.08; cam.updateProjectionMatrix(); }
  cam.position.set(view.px, view.py + view.eye + view.jy + (vm ? vm.camBob || 0 : 0) - Math.sin(view.land * Math.PI) * 0.07, view.pz);
  const dx = Math.sin(ay) * Math.cos(ap), dz = Math.cos(ay) * Math.cos(ap), dy = Math.sin(ap);
  cam.lookAt(cam.position.x + dx, cam.position.y + dy, cam.position.z + dz); cam.updateMatrixWorld();
  if (body) {   // кадр доганяє зброю, хитається на ходу; приціл на екрані — там, куди дивиться зброя
    const sc = !!(vm && vm.scoped());
    BC.step(dt, { yaw: ay, pitch: ap, ads: sc ? 1 : A, speed: spd, air, land: PST.landed ? view.land : 0, touch: TOUCH });
    if (sc) { BC.yaw = ay; BC.pitch = ap; BC.ax = BC.ay = 0; }   // в окулярі снайперки — як завжди
    else BC.place(cam, vm, ay, ap, A);
    const g = $('scr-game').style, h = cv.clientHeight || innerHeight; g.setProperty('--bx', (BC.ax * h).toFixed(1) + 'px'); g.setProperty('--by', (BC.ay * h).toFixed(1) + 'px');
  }
  // перехрестя показує справжній розкид (кут → пікселі за поточного кута огляду); через приціл лишається червона точка коліматора
  { const gap = Math.max(3, Math.min(64, 1.5 + gun.spread(gs) * (innerHeight / 2) / Math.tan(fov * Math.PI / 360) + (view.sprint ? 6 : 0)));
    view.gap = (view.gap || 5) + (gap - (view.gap || 5)) * Math.min(1, dt * 18);
    $('p-cross').style.setProperty('--g', view.gap.toFixed(1) + 'px'); }
  // граната: відлік до наступної
  if (nadeCd > 0) { nadeCd = Math.max(0, nadeCd - sdt); }
  { const el = $('p-nadehud'); if (el) { const k = nadeLeft > 0 ? nadeCd / NADE_CD : 1; /* гранат не лишилось — значок погашений */ if (el._k !== k) { el._k = k; el.style.setProperty('--k', (k * 360).toFixed(0) + 'deg'); el.classList.toggle('cd', k > 0); $('p-nade').classList.toggle('cd', k > 0); } } }
  // телефон: приціл на ворогові (і між вами немає перешкоди) — стріляє сам
  view.onTg = false;
  if (TOUCH && act && autoFire) { const tg = pickTarget(); const far = gun.w === 1 ? (view.adsK > 0.9 ? 160 : 0) : gun.w === 2 ? 15 : 48; view.onTg = !!(tg && tg.t < far && clearTo(tg.p)); view.afT = view.onTg ? view.afT + dt : 0; } else view.afT = 0;
  // стрільба: куди влучила куля, рахуємо тут же (те, що на екрані, — те й рахується) і шлемо стрімеру; він перевіряє й знімає здоров'я
  const want = act && (fire || view.afT > 0.16) && phase === 'fight' && !view.sprint;
  if (want && ammo.reload > 0) BR3.snd('br-empty', 0.3, 1, 320);
  const gw = gun.w, P = WPN[gw], left = WP.left(ammo, gw);
  if (want && ammo.reload <= 0 && left <= 0) { BR3.snd('br-empty', 0.45, 1, 200); startReload(); }
  if (gun.trigger(want && ammo.reload <= 0 && left > 0 && !(ammo.draw > 0))) {
    const sp = gun.spread(gs), o = cam.position, from = V3(), got = new Map();
    if (vm) vm.muzzleWorld(cam, from); else from.set(o.x + dx * 0.8, o.y + dy * 0.8 - 0.15, o.z + dz * 0.8);
    for (let i = 0; i < P.N; i++) {   // дробовик — вісім шротин, кожна своїм променем
      const ra = Math.random() * Math.PI * 2, rr = sp * Math.sqrt(Math.random());
      const pt = Math.max(-1.5, Math.min(1.5, ap + rr * Math.sin(ra))), yw = ay + rr * Math.cos(ra) / Math.max(0.3, Math.cos(ap));
      const cp = Math.cos(pt), sx = Math.sin(yw) * cp, sy = Math.sin(pt), sz = Math.cos(yw) * cp;
      let hit = BR3.fpScan(W.fighters, me, o.x, o.y, o.z, sx, sy, sz, P.FAR);
      // куди насправді долетить куля: до цілі, до моделі на шляху (по її трикутниках, а не «коробці») або до землі
      const R = hit ? hit.t : P.FAR; let u = W.shots.cast(o.x, o.y, o.z, o.x + sx * R, o.y + sy * R, o.z + sz * R), solid = u < 1;
      for (let k = 1, n = Math.max(8, Math.ceil(R / 0.8)); k <= n; k++) { const q = k / n; if (q >= u) break; if (o.y + sy * R * q < W.walk.raw(o.x + sx * R * q, o.z + sz * R * q)) { u = q; solid = true; break; } }
      if (hit && u < 1) hit = null;   // між прицілом і ворогом — перешкода
      const to = V3(o.x + sx * R * u, o.y + sy * R * u, o.z + sz * R * u);
      W.fx.fly(from, to, gw, () => { if (!hit && solid && R * u > 2.2) W.fx.hit(to, V3(-sx, -sy, -sz)); });
      const id = hit ? hit.i : -1, q = got.get(id) || { n: 0, p: {}, yw, pt }; q.n++; if (hit) q.p[hit.part] = (q.p[hit.part] || 0) + 1; got.set(id, q);
    }
    // стрімеру — один рядок на постріл: у кого влучило найбільше, куди переважно і скільки шротин
    let bi = -1, bq = got.get(-1); for (const [i, q] of got) if (i >= 0 && (bi < 0 || q.n > bq.n)) { bi = i; bq = q; }
    const part = bi >= 0 ? Object.keys(bq.p).sort((x, y) => bq.p[y] - bq.p[x])[0] : '';
    shots.push([++shotN, bi, bi >= 0 ? PART[part] : 0, +(gw === 2 ? ay : bq.yw).toFixed(4), +(gw === 2 ? ap : bq.pt).toFixed(4), bi >= 0 ? bq.n : 1, gw]); if (shots.length > 8) shots.shift();
    gun.fire(gs); if (vm) vm.shot(); if (body) BC.shot(gw);
    WP.spend(ammo, gw); ammo.rp = 0; if (ammo.reload > 0) reloadReq = now + 300;
    if (gw && !ammo.sp) { ammo.spT = now; gun.reset(); gun.w = 0; }   // набоїв немає зовсім — знову автомат
    BR3.shotSnd(gw, 0.45, true);
    firedAt = now;
  }
  // зброя в кадрі
  if (vm) vm.setW(gun.w);
  if (vm) vm.update(dt, { ads: view.ads, sprint: view.sprint && spd > 5.4, speed: spd, air, vy: air ? view.jvy : 0, yaw: ay, pitch: ap,
    reload: ammo.reload > 0 ? 1 - ammo.reload / ammo.rlT : -1, land: PST.landed ? view.land : 0 });
}
function sstep(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
// чи вільна лінія від гравця до точки (у плані): ті самі коробки перешкод, що й для зіткнень
function clearTo(p) {
  const M = mapMsg; if (!M || !M.bo) return true;
  for (const b of M.bo) {
    if (b.id >= 0 && deadCrates.has(b.id)) continue;
    let ax = view.px - b.x, az = view.pz - b.z, dx = p.x - view.px, dz = p.z - view.pz;
    if (b.c !== undefined) { const ex = ax, ez = az, fx = dx, fz = dz; ax = ex * b.c - ez * b.sn; az = ex * b.sn + ez * b.c; dx = fx * b.c - fz * b.sn; dz = fx * b.sn + fz * b.c; }
    let t0 = 0, t1 = 1;
    for (const [o, d, h] of [[ax, dx, b.w / 2], [az, dz, b.d / 2]]) {
      if (Math.abs(d) < 1e-6) { if (Math.abs(o) > h) { t0 = 2; break; } continue; }
      let a = (-h - o) / d, e = (h - o) / d; if (a > e) { const q = a; a = e; e = q; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, e);
    }
    if (t0 <= t1 && t0 < 0.97) return false;
  }
  return true;
}
// ціль під прицілом: промінь із центру екрана в «капсули» бійців (те, що гравець бачить, — те й рахується)
const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2(0, 0), _tmp = new THREE.Vector3();
function pickTarget() {
  _ray.setFromCamera(_ndc, W.camera);
  if (bodyNow()) { const ay = view.yaw + gun.ry, ap = Math.max(-1.4, Math.min(1.4, view.pitch + gun.rp)); _ray.ray.direction.set(Math.sin(ay) * Math.cos(ap), Math.sin(ap), Math.cos(ay) * Math.cos(ap)); }   // «бодікамера»: приціл — це зброя, а не центр кадру
  const o = _ray.ray.origin, d = _ray.ray.direction; let best = null;
  W.fighters.forEach((f, i) => {
    if (f.me || !f.alive) return;
    // відстань від променя до осі бійця (вертикальний відрізок y..y+1.9), радіус ~0.45
    for (let s = 0; s <= 4; s++) {
      const py = f.y + 0.2 + s * 0.42; _tmp.set(f.x, py, f.z);
      const t = _tmp.clone().sub(o).dot(d); if (t < 0.5 || t > 160) continue;
      const cp = o.clone().add(d.clone().multiplyScalar(t)), dist = cp.distanceTo(_tmp);
      if (dist < (s === 4 ? 0.32 : 0.48) && (!best || t < best.t)) best = { i, t, p: cp, head: s === 4 };
    }
  });
  return best;
}
function moveVec() {
  let f = 0, r = 0;
  if (keys.KeyW || keys.ArrowUp) f += 1; if (keys.KeyS || keys.ArrowDown) f -= 1;
  if (keys.KeyD || keys.ArrowRight) r += 1; if (keys.KeyA || keys.ArrowLeft) r -= 1;
  if (sticks.l.id !== null) { f = -sticks.l.dy; r = sticks.l.dx; }
  let L = Math.hypot(f, r); if (L > 1) { f /= L; r /= L; L = 1; }
  // уперед — куди дивимось; праворуч — перпендикуляр
  const sy = Math.sin(view.yaw), cy = Math.cos(view.yaw);
  return { x: sy * f - cy * r, z: cy * f + sy * r, len: L, fwd: f };
}
function wantFire() { return (mouseDown && locked()) || fireTouch; }
function adsWanted() { return (adsHeld && locked()) || adsToggle; }
function sprintWanted() { return !!(keys.ShiftLeft || keys.ShiftRight) || (sticks.l.id !== null && sticks.l.dy < -0.92); }
const NADE_CD = 10;   // як PLAYER_NADE_CD у shootout.js: гранат без ліку, раз на 10 с
let adsHeld = false, adsToggle = false, jumpReq = false, nadeCd = 0, nadeLeft = 1, firedAt = 0;
function throwNade() { if (!fpsOn() || !canAct() || nadeCd > 0 || nadeLeft <= 0) return; nadeCd = NADE_CD; inp.nade = true; BR3.snd('br-pin', 0.55); }
function locked() { return document.pointerLockElement === cv || TOUCH; }
// після загибелі — камера над живими (як на стрімі)
let specIdx = -1, killer = '', myPlace = 0, zoneNow = null, deadCrates = new Set();
function specNext(dir) {
  if (!W) return;
  const al = W.fighters.map((f, i) => i).filter(i => W.fighters[i].alive && !W.fighters[i].me); if (!al.length) return;
  const k = al.indexOf(specIdx); specIdx = al[((k < 0 ? 0 : k + dir) + al.length) % al.length];
}
// звідки прилетіло: червона дуга з боку стрільця (0 — спереду)
function hurtFrom(wx, wz) {
  const a = Math.atan2(wx - view.px, wz - view.pz) - view.yaw, el = $('p-hurt');
  el.style.transform = 'rotate(' + (-a).toFixed(3) + 'rad)'; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}
function killBanner(n, head) {
  const el = $('p-killb'); el.innerHTML = '<span>' + (head ? 'В ГОЛОВУ' : 'ВЫБИЛ') + '</span><b style="color:' + BR3.cssOf(n) + '">@' + esc(n) + '</b>';
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  BR3.snd('br-kill', 0.6); buzz(45);
}
// міні-радар (лише від першої особи): «уперед» — угору; зона, край поля, спалахи пострілів поблизу; поза зоною — стрілка до неї
const blips = [];
function radar(me) {
  const cv2 = $('p-radar'), fps = fpsOn();
  $('p-zonewarn').classList.remove('on');
  if (!cv2 || !fps) return;
  const S = cv2.clientWidth; if (!S) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (cv2.width !== Math.round(S * dpr)) cv2.width = cv2.height = Math.round(S * dpr);
  const x = cv2.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, S, S);
  const R = S / 2, k = (R - 4) / 34, sy = Math.sin(view.yaw), cy = Math.cos(view.yaw);
  const to = (wx, wz) => { const dx = wx - view.px, dz = wz - view.pz; return [R + (-dx * cy + dz * sy) * k, R - (dx * sy + dz * cy) * k]; };
  x.save(); x.beginPath(); x.arc(R, R, R - 2, 0, 7); x.clip();
  x.fillStyle = 'rgba(10,14,24,0.6)'; x.fillRect(0, 0, S, S);
  x.strokeStyle = 'rgba(255,255,255,0.08)'; x.lineWidth = 1; for (const q of [0.33, 0.66]) { x.beginPath(); x.arc(R, R, (R - 4) * q, 0, 7); x.stroke(); }
  const M = mapMsg, Z = zoneNow; let out = false;
  if (M && M.cx != null && !M.sq) { const c = to(M.cx, M.cz); x.strokeStyle = 'rgba(255,255,255,0.3)'; x.setLineDash([4, 4]); x.beginPath(); x.arc(c[0], c[1], M.ar * k, 0, 7); x.stroke(); x.setLineDash([]); }
  if (Z) {
    const c = to(Z[0], Z[1]); out = Math.hypot(view.px - Z[0], view.pz - Z[1]) > Z[2];
    x.fillStyle = 'rgba(160,110,255,0.12)'; x.strokeStyle = out ? '#ff6b5a' : '#b48cff'; x.lineWidth = 2; x.beginPath(); x.arc(c[0], c[1], Math.max(1, Z[2] * k), 0, 7); x.fill(); x.stroke();
    if (out) {
      const a = Math.atan2(c[1] - R, c[0] - R), ex = R + Math.cos(a) * (R - 13), ey = R + Math.sin(a) * (R - 13);
      x.fillStyle = '#ff6b5a'; x.beginPath(); x.moveTo(ex + Math.cos(a) * 8, ey + Math.sin(a) * 8); x.lineTo(ex + Math.cos(a + 2.4) * 7, ey + Math.sin(a + 2.4) * 7); x.lineTo(ex + Math.cos(a - 2.4) * 7, ey + Math.sin(a - 2.4) * 7); x.fill();
    }
  }
  const now = performance.now();
  for (let i = blips.length - 1; i >= 0; i--) {
    const bl = blips[i], age = (now - bl.t) / 900; if (age >= 1) { blips.splice(i, 1); continue; }
    const c = to(bl.x, bl.z); x.fillStyle = 'rgba(255,90,70,' + (1 - age).toFixed(2) + ')'; x.beginPath(); x.arc(c[0], c[1], 3.2, 0, 7); x.fill();
  }
  x.restore();
  x.fillStyle = '#9dff6b'; x.beginPath(); x.moveTo(R, R - 7); x.lineTo(R + 5, R + 5); x.lineTo(R, R + 2); x.lineTo(R - 5, R + 5); x.closePath(); x.fill();
  x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = 2; x.beginPath(); x.arc(R, R, R - 2, 0, 7); x.stroke();
  $('p-zonewarn').classList.toggle('on', out && !!(me && me.alive));
}
function camera(dt, me) {
  let t = me;
  if (!me || !me.alive) {
    if (specIdx < 0 || !W.fighters[specIdx] || !W.fighters[specIdx].alive) specIdx = W.fighters.findIndex(f => f.alive && !f.me);
    if (specIdx >= 0) t = W.fighters[specIdx];
  }
  if (!t) return;
  if (W.camera.fov !== 40) { W.camera.fov = 40; W.camera.near = 0.5; W.camera.updateProjectionMatrix(); }
  const D = TOUCH ? 24 : 21, P = 0.98;
  const look = V3(t.x, ground(t.x, t.z) + 1, t.z), pos = V3(look.x, look.y + Math.sin(P) * D, look.z + Math.cos(P) * D);
  if (!W.camInit) { W.camPos.copy(pos); W.camLook.copy(look); W.camInit = true; }
  const k = Math.min(1, dt * 7); W.camPos.lerp(pos, k); W.camLook.lerp(look, k);
  W.camera.position.copy(W.camPos); W.camera.lookAt(W.camLook);
}
const _P = { x: 0, y: 0, z: 0 }, _fd = new THREE.Vector3();
// Нік ворога від першої особи видно лише тоді, коли дивишся просто на нього (≈6°) і між вами немає перешкод:
// ніки крізь стіни й через пів карти працювали як «легальний вх» (власник 2026-12-10).
function seenInSight(f) {
  const cp = W.camera.position, ex = f.x - cp.x, ey = f.y + (f.crouch ? 0.9 : 1.3) - cp.y, ez = f.z - cp.z, d = Math.hypot(ex, ey, ez); if (d > 60 || d < 0.01) return false;
  W.camera.getWorldDirection(_fd); if ((ex * _fd.x + ey * _fd.y + ez * _fd.z) / d < 0.9945) return false;
  if (W.shots && W.shots.cast(cp.x, cp.y, cp.z, cp.x + ex, cp.y + ey, cp.z + ez) < 1) return false;
  if (W.walk) for (let k = 1, n = Math.max(6, Math.ceil(d / 1.5)); k < n; k++) { const q = k / n; if (cp.y + ey * q < W.walk.raw(cp.x + ex * q, cp.z + ez * q)) return false; }
  return true;
}
function labels(me) {
  const L = W.labels; L.begin();
  const fps = fpsOn(), now = performance.now();
  for (const f of W.fighters) {
    if (!f.alive || (fps && f.me)) continue;
    if (!L.project(W.camera, V3(f.x, f.y + 2.3, f.z), _P)) continue;
    if (fps) { const d = Math.hypot(f.x - view.px, f.z - view.pz); if (seenInSight(f)) f.seenT = now; if (now - (f.seenT || -1e9) > 500) continue; L.pill(_P.x, _P.y, f.nick, { fs: 11, ctl: f.ctl, dot: f.col, hp: f.hp / 100, a: Math.max(0.35, 1 - d / 50) }); }
    else if (W.fighters.length <= 24 || f.me || Math.hypot(f.x - W.camLook.x, f.z - W.camLook.z) < 45) L.pill(_P.x, _P.y, f.me ? 'ТЫ' : f.nick, { fs: f.me ? 13 : 11, ctl: f.ctl, dot: f.col, hp: f.hp / 100, border: f.me ? '#53fc18' : null });
  }
}
// хіт-маркер: сервер підтвердив влучання гравця
function hitMarker(head) { const el = $('p-hitm'); el.classList.toggle('head', !!head); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); BR3.snd('br-hit', 0.35, head ? 1.4 : 1.1); if (head) BR3.snd('br-ping', 0.4, 0.95 + Math.random() * 0.1, 80); }

// ══ керування ══
const keys = {};
const inp = { mx: 0, mz: 0, aim: 0, fire: false, nade: false };
let mouseDown = false, fireTouch = false;
addEventListener('keydown', e => {
  keys[e.code] = true; if ((e.code === 'KeyG' || e.code === 'KeyQ') && !e.repeat) throwNade();
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyV' && !e.repeat) bodyToggle();
  if (!e.repeat) { if (e.code === 'Digit1') swapTo(0); else if (e.code === 'Digit2') swapTo(1); else if (e.code === 'KeyE') swapTo(ammo.slot ? 0 : 1); else if (e.code === 'KeyF') takeGun(); }
  if (e.code === 'Space' && !e.repeat && fpsOn()) jumpReq = true;
  if (e.code === 'Space' || e.code === 'ShiftLeft') e.preventDefault();
  if (W && phase === 'fight' && !fpsOn() && !e.repeat) { if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Space') specNext(1); else if (e.code === 'ArrowLeft' || e.code === 'KeyA') specNext(-1); }
  unlockAudio();
});
let crouchToggle = false;
// присісти — лише C: на Ctrl гравці тиснули Ctrl+W (присісти + вперед), і браузер закривав вкладку — це сполучення сторінка перехопити не може
function crouching() { return !!(keys.KeyC || crouchToggle); }
// якщо вкладку все ж закривають посеред бою (Ctrl+W, хрестик) — браузер перепитає «Покинуть сайт?»
addEventListener('beforeunload', e => { if (fpsOn()) { e.preventDefault(); e.returnValue = ''; } });
// у повноекранному режимі Chrome дозволяє забрати клавіші собі (Keyboard Lock) — тоді Ctrl+W взагалі не спрацює
document.addEventListener('fullscreenchange', () => { try { if (document.fullscreenElement && navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(() => {}); else if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); } catch (e) { /* не підтримується */ } });
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseDown = false; adsHeld = false; });
const cv = $('p-cv');
// миша: захоплення курсора (як у шутерах), рух — поворот погляду
cv.addEventListener('mousedown', e => {
  unlockAudio();
  if (W && phase === 'fight' && !fpsOn() && lastState) { specNext(1); return; }
  if (!TOUCH && document.pointerLockElement !== cv && fpsOn()) { goFs(); try { cv.requestPointerLock(); } catch (er) {} return; }
  if (e.button === 2) { adsHeld = true; e.preventDefault(); } else if (e.button === 1) { throwNade(); e.preventDefault(); } else mouseDown = true;
});
addEventListener('mouseup', e => { if (e.button === 2) adsHeld = false; else if (e.button === 0) mouseDown = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
let sens = 0.0022;
try { sens = parseFloat(localStorage.getItem('kp_play_sens')) || sens; } catch (e) {}
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== cv) return;
  const mx = Math.max(-150, Math.min(150, e.movementX || 0)), my = Math.max(-150, Math.min(150, e.movementY || 0));
  const sn = sens * (1 - (1 - WPN[gun.w].SENS) * view.adsK);   // через приціл — повільніше й точніше
  view.yaw -= mx * sn; view.pitch = Math.max(-1.35, Math.min(1.35, view.pitch - my * sn));
});
addEventListener('wheel', e => {   // колесо — чутливість миші
  if (document.pointerLockElement !== cv) return;
  sens = Math.max(0.0006, Math.min(0.008, sens * (e.deltaY < 0 ? 1.1 : 0.91)));
  try { localStorage.setItem('kp_play_sens', sens); } catch (er) {}
  const el = $('p-sens'); el.textContent = 'Чувствительность ' + (sens * 1000).toFixed(1); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
});
document.addEventListener('pointerlockchange', () => { document.body.classList.toggle('locked', document.pointerLockElement === cv); if (document.pointerLockElement !== cv) { mouseDown = false; adsHeld = false; } });
function unlockAudio() { try { if (window.KPS) KPS.ctx(); } catch (e) {} }
// ── телефон: лівий стік — біг (до упору вперед — спринт), права половина — обзор, кнопки під правим пальцем ──
const sticks = { l: { id: null, x: 0, y: 0, dx: 0, dy: 0 } };
let lookTouch = null;
let tSens = 1, autoFire = true;   // налаштування (⚙): чутливість обзору й автовогонь
try { tSens = Math.max(0.4, Math.min(2.5, parseFloat(localStorage.getItem('kp_play_tsens')) || 1)); autoFire = localStorage.getItem('kp_play_af') !== '0'; } catch (e) {}
const touchLayer = $('p-touch');
let fsAuto = false;   // Android: перший дотик у бою — на весь екран (один раз; вийшов сам — більше не нав'язуємо)
touchLayer.addEventListener('touchstart', e => {
  unlockAudio();
  if (!fsAuto && fpsOn() && !fsEl() && !STANDALONE) { fsAuto = true; toggleFs(); }
  for (const t of e.changedTouches) {
    if (t.target && t.target.closest && t.target.closest('button, .p-tpanel')) continue;
    if (W && phase === 'fight' && !fpsOn() && lastState) { specNext(t.clientX < innerWidth / 2 ? -1 : 1); continue; }   // вибитий: тап — інший боєць
    if (t.clientX < innerWidth / 2) {
      const S = sticks.l; if (S.id !== null) continue;
      S.id = t.identifier; S.x = t.clientX; S.y = t.clientY; S.dx = S.dy = 0;
      const el = $('p-stick-l'); el.style.left = t.clientX + 'px'; el.style.top = t.clientY + 'px'; el.classList.add('on'); el.classList.remove('run'); el.firstChild.style.transform = '';
      $('p-stickhint').classList.add('off');
    } else if (!lookTouch) lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
  }
  e.preventDefault();
}, { passive: false });
touchLayer.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) {
    const S = sticks.l;
    if (S.id === t.identifier) {
      let dx = t.clientX - S.x, dy = t.clientY - S.y; const L = Math.hypot(dx, dy), R = 55; if (L > R) { dx *= R / L; dy *= R / L; }
      S.dx = dx / R; S.dy = dy / R; const el = $('p-stick-l'); el.firstChild.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; el.classList.toggle('run', S.dy < -0.92);
    } else if (lookTouch && lookTouch.id === t.identifier) {
      const ls = (1 - (1 - WPN[gun.w].SENS) * view.adsK) * (view.onTg ? 0.6 : 1) * tSens;   // приціл на ворогові — обзор «липне» (легше втримати)
      view.yaw -= (t.clientX - lookTouch.x) * 0.006 * ls; view.pitch = Math.max(-1.35, Math.min(1.35, view.pitch - (t.clientY - lookTouch.y) * 0.005 * ls));
      lookTouch.x = t.clientX; lookTouch.y = t.clientY;
    }
  }
  e.preventDefault();
}, { passive: false });
function endTouch(e) {
  for (const t of e.changedTouches) {
    if (sticks.l.id === t.identifier) { sticks.l.id = null; sticks.l.dx = sticks.l.dy = 0; $('p-stick-l').classList.remove('on', 'run'); $('p-stickhint').classList.remove('off'); }
    if (lookTouch && lookTouch.id === t.identifier) lookTouch = null;
  }
}
touchLayer.addEventListener('touchend', endTouch); touchLayer.addEventListener('touchcancel', endTouch);
touchLayer.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('touchend', unlockAudio, { passive: true });   // iOS вмикає звук лише після відпускання пальця
// кнопка: дія одразу на дотик (down) або на відпускання (up), підсвітка натискання; click — для мишки
// (кінець дотику не глушимо: палець на «вогні» водночас веде приціл, його відпускання має дійти до шару)
function tbtn(id, down, up, click) {
  const el = $(id); if (!el) return;
  el.addEventListener('touchstart', e => { el.classList.add('dn'); unlockAudio(); if (down) down(e); e.preventDefault(); e.stopPropagation(); }, { passive: false });
  const end = e => { el.classList.remove('dn'); if (up) up(e); e.preventDefault(); };
  el.addEventListener('touchend', end, { passive: false }); el.addEventListener('touchcancel', end, { passive: false });
  if (click) el.addEventListener('click', () => { (up || down)(); });
}
tbtn('p-fire', e => { fireTouch = true; const t = e.changedTouches[0]; if (t && !lookTouch) lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY }; }, () => { fireTouch = false; });   // тим самим пальцем можна вести приціл
tbtn('p-nade', () => throwNade(), null, true);
tbtn('p-swap', () => swapTo(ammo.slot ? 0 : 1), null, true);
tbtn('p-take', () => takeGun(), null, true);
tbtn('p-ads', () => { adsToggle = !adsToggle; $('p-ads').classList.toggle('on', adsToggle); });
tbtn('p-jump', () => { if (fpsOn()) jumpReq = true; });
tbtn('p-crouch', () => { crouchToggle = !crouchToggle; $('p-crouch').classList.toggle('on', crouchToggle); });
// ⚙ — чутливість обзору та автовогонь; ⛶ — повний екран (де браузер дозволяє) із закріпленням горизонтальної орієнтації
function tSetUi() { $('p-ts-v').textContent = Math.round(tSens * 100) + '%'; const b = $('p-taf'); b.classList.toggle('on', autoFire); b.textContent = autoFire ? 'вкл' : 'выкл'; const c = $('p-tbc'); c.parentElement.classList.toggle('hidden', !(BODY_DEV || bodyForce)); c.classList.toggle('on', bodyWant()); c.textContent = bodyForce ? 'режим' : bodyOn ? 'вкл' : 'выкл'; }
function tSave() { try { localStorage.setItem('kp_play_tsens', tSens); localStorage.setItem('kp_play_af', autoFire ? '1' : '0'); } catch (e) {} tSetUi(); }
tbtn('p-tset', null, () => { $('p-tpanel').classList.toggle('hidden'); $('p-tset').classList.toggle('on', !$('p-tpanel').classList.contains('hidden')); }, true);
tbtn('p-ts-m', null, () => { tSens = Math.max(0.4, +(tSens - 0.1).toFixed(2)); tSave(); }, true);
tbtn('p-ts-p', null, () => { tSens = Math.min(2.5, +(tSens + 0.1).toFixed(2)); tSave(); }, true);
tbtn('p-taf', null, () => { autoFire = !autoFire; tSave(); }, true);
tbtn('p-tbc', null, () => { bodyToggle(); tSetUi(); }, true);
tSetUi();
function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement; }
// клік «играть» у фіналі (ПК) — одразу на весь екран: там же вмикається keyboard.lock, тож Ctrl+W / Ctrl+T не закривають вкладку
function goFs() { if (fpsOn() && !fsEl()) toggleFs(); }
function toggleFs() {
  const d = document.documentElement;
  try {
    if (fsEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    const lock = () => { try { const o = window.screen.orientation; if (o && o.lock) o.lock('landscape').catch(() => {}); } catch (e) {} };
    const r = (d.requestFullscreen || d.webkitRequestFullscreen).call(d, { navigationUI: 'hide' });
    if (r && r.then) r.then(lock, () => {}); else lock();
  } catch (e) {}
}
if (!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)) $('p-tfs').classList.add('hidden');   // iPhone: повного екрана для сторінок немає
tbtn('p-tfs', null, () => toggleFs(), true);
// iPhone у Safari: повного екрана для сторінок немає, але панель Safari можна сховати вручну (меню ≡ → «Скрыть панель инструментов»).
// Підказка — лише горизонтально, поки панель видно (висота вікна помітно менша за коротку сторону екрана); ✕ — більше не показувати
const IOS_BAR = TOUCH && !STANDALONE && !(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
let iosBarOff = false; try { iosBarOff = localStorage.getItem('kp_play_iosbar') === '1'; } catch (e) {}
function iosBarUpd() {
  if (!IOS_BAR) return;
  const land = innerWidth > innerHeight, full = innerHeight >= Math.min(screen.width, screen.height) - 40;
  $('p-iosbar').classList.toggle('hidden', iosBarOff || !land || full);
}
if (IOS_BAR) {
  tbtn('p-iosbar-x', null, () => { iosBarOff = true; try { localStorage.setItem('kp_play_iosbar', '1'); } catch (e) {} iosBarUpd(); }, true);
  addEventListener('resize', iosBarUpd); setInterval(iosBarUpd, 1500); iosBarUpd();
}
document.addEventListener('fullscreenchange', () => $('p-tfs').classList.toggle('on', !!fsEl()));
if (TOUCH) document.body.classList.add('touch');
// iPhone у Safari: повного екрана для сторінок нема — підказуємо додати гру на екран «Домой» (звідти вона відкривається без панелей)
if (IOS && !STANDALONE) document.querySelectorAll('.p-ios').forEach(el => el.classList.remove('hidden'));
if (STANDALONE) document.body.classList.add('standalone');
$('p-lock').addEventListener('click', () => { if (!TOUCH) { goFs(); try { cv.requestPointerLock(); } catch (e) {} } });

// input на сервер 20 разів/с
setInterval(() => {
  const me = myF(); if (!me || !W || phase !== 'fight') return;
  const mv = fpsOn() && canAct() ? moveVec() : { x: 0, z: 0 };
  inp.mx = mv.x; inp.mz = mv.z; inp.aim = view.yaw;
  inp.fire = (wantFire() || performance.now() - firedAt < 120) && me.alive && fpsOn() && !view.sprint;
  qT[++inq & 63] = performance.now();
  send({ t: 'input', q: inq, mx: +inp.mx.toFixed(3), mz: +inp.mz.toFixed(3), aim: +(view.yaw + gun.ry).toFixed(4), pitch: +(view.pitch + gun.rp).toFixed(4), fire: inp.fire && ammo.reload <= 0, nade: inp.nade, sh: shots,
    cr: crouching() && fpsOn(), rl: performance.now() < reloadReq, sp: view.sprint && fpsOn(), ads: view.ads && fpsOn(), w: ammo.slot, jn: view.jn, tk: takeN });
  inp.nade = false;
}, 50);

window.__pl = { get W() { return W; }, get q() { return Q; }, set q(v) { Q = Math.max(0, Math.min(3, v | 0)); applyQ(); }, map: m => onMap(m), draw: () => render(), get me() { return myF(); }, view, PST, gun, shots, ammo, set ads(v) { adsToggle = !!v; }, set fire(v) { fireTouch = !!v; }, reload: () => startReload() };   // для перевірок
// старт
if (!ROOM) { $('p-off-t').textContent = 'Открой ссылку из чата стримера — в ней указан канал.'; screen('scr-off'); }
else connect();
})();
