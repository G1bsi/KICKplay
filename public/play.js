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
function wsUrl() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/play?c=' + encodeURIComponent(ROOM) + (FKEY ? '&k=' + encodeURIComponent(FKEY) : ''); }
function send(o) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(o)); } catch (e) { /* ок */ } } }
function connect() {
  try { ws = new WebSocket(wsUrl()); } catch (e) { schedule(); return; }
  ws.onopen = () => { retry = 0; $('p-reconnect').classList.add('hidden'); let tok = null; try { tok = localStorage.getItem(TOKEN_KEY); } catch (e) {} send({ t: 'hello', role: 'player', token: tok }); };
  ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } onMsg(m); };
  ws.onclose = e => { ws = null; if (staleLink || (e && e.code === 4004)) return;   // посилання від минулого фіналу — не перепідключаємось
    if (e && e.code === 4001) { $('p-off-t').textContent = 'Ты открыл игру в другой вкладке или на другом устройстве.'; $('p-off-btn').classList.remove('hidden'); screen('scr-off'); return; } $('p-reconnect').classList.remove('hidden'); schedule(); };
}
function schedule() { setTimeout(connect, Math.min(5000, 500 * (++retry))); }

let staleLink = false;
function onMsg(m) {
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
    screen('scr-wait'); init3d();
  } else if (m.t === 'roster') {
    phase = m.phase; finalists = m.finalists || [];
    if (!nick) { renderFinals(finalists); return; }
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
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && list.length) {
    el.innerHTML += '<div class="p-dev">ТЕСТ (только локально): ' + list.map(f => '<button type="button" data-n="' + esc(f.nick) + '">Войти как ' + esc(f.nick) + '</button>').join('') + '</div>';
    el.querySelectorAll('.p-dev button').forEach(b => b.onclick = () => fetch('/api/mock/bind', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: $('p-code').textContent, nick: b.dataset.n }) }));
  }
}

// ══ 3D ══
const V3 = (x, y, z) => new THREE.Vector3(x || 0, y || 0, z || 0);
let W = null, loadP = null;
let hmap = null;
function ground(x, z) {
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
  let done = 0; const parts = 3 + BR3.loadIsland.parts, tick = () => setLoad(++done / parts);
  setLoad(0.05, 'загружаем остров…');
  loadP = Promise.all([BR3.loadKit().then(x => (tick(), x)), BR3.loadIsland(tick), BR3.loadGLB('soldier.glb').then(x => (tick(), x)),
    BR3.loadGLB('fpgun.glb').then(x => (tick(), x), () => (tick(), null))]).then(([kit, isl, sold, gun]) => {
    const cv = $('p-cv');
    const R = BR3.makeRenderer(cv, { dpr: TOUCH ? 1.25 : 1.5 });
    if (TOUCH) R.shadowMap.enabled = false;
    R.toneMappingExposure = 0.95;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 900);
    const L = BR3.lights(scene, 60); L.hemi.intensity = 0.6; L.sun.intensity = 1.2; L.sun.color.set(0xfff0d0);
    BR3.focusSun(L.sun, 0, 0, 46);
    // той самий острів, що на стрімі: рельєф, реквізит, вода, небо (спільна збірка з brcore.js)
    const I = BR3.buildIsland(scene, isl, { grid: false, sun: L.sun, shadows: !TOUCH, lite: TOUCH, fogNear: 150, fogFar: 560 });
    hmap = I.hmap;
    const protos = I.protos;
    const wall = BR3.zoneWall(false); wall.visible = false; scene.add(wall);
    const clips = {}; sold.animations.forEach(a => clips[a.name] = a);
    const fx = new BR3.Fx(scene, ground);
    const labels = new BR3.Labels($('scr-game'));
    // кільце під ногами (свій — яскравіше)
    const ringGeo = new THREE.RingGeometry(0.7, 0.95, 32).rotateX(-Math.PI / 2);
    const nm = BR3.nadeModel(), nadeGeo = nm.geo.clone().scale(1.15, 1.15, 1.15), nadeMat = nm.mat;   // власна «лимонка» (brcore.js)
    W = { walk: new BR3.Walk(I), shots: new BR3.Shots(I), R, scene, camera, L, isl: I, protos, clips, sold, fx, labels, wall, ringGeo, nadeGeo, nadeMat, nades: [], fighters: [], crates: [], camPos: V3(), camLook: V3(), camInit: false };
    buildViewModel(gun);
    if (BR3.sndInit) BR3.sndInit();
    setLoad(1, 'остров загружен — ждём старт');
    window.addEventListener('resize', resize); resize();
    if (pendingMap) { const pm = pendingMap; pendingMap = null; onMap(pm); }
    requestAnimationFrame(loop);
    return true;
  }).catch(e => { console.warn('[play] 3D не завантажилось', e); setLoad(0, 'не удалось загрузить — обнови страницу'); loadP = null; return false; });
  return loadP;
}
function resize() {
  if (!W) return;
  const w = innerWidth, h = innerHeight;
  W.R.setSize(w, h, false); W.camera.aspect = w / h; W.camera.updateProjectionMatrix(); W.labels.resize(w, h);
  if (W.vmCam) { W.vmCam.aspect = w / h; W.vmCam.updateProjectionMatrix(); }
}
// гвинтівка від першої особи: власна модель з руками (blender/br_fpgun.py → models/br/fpgun.glb); рукави й стрічка на цівці —
// кольором гравця (пурпурні вершини, як у солдата). Малюється окремою сценою поверх світу — не «пірнає» у стіни.
const VM_POS = [0.2, -0.2, -0.66], VM_ADS = [0, -0.112, -0.5];   // зброя біля стегна / біля ока (ПКМ)
function buildViewModel(gun) {
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(56, 1, 0.01, 10);
  sc.add(new THREE.HemisphereLight(0xe6f0ff, 0x6a5a48, 0.7)); const dl = new THREE.DirectionalLight(0xfff0d8, 0.85); dl.position.set(-1.2, 2, 1.4); sc.add(dl);
  const g = new THREE.Group();
  // матеріал із відблиском (Phong): фаски на металі й дереві ловлять світло
  const mat = soldierMat(new THREE.Color(0.2, 0.55, 0.25), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 42, specular: 0x4a4a4a })); mat.skinning = false;
  if (gun) {
    gun.scene.updateMatrixWorld(true);
    gun.scene.traverse(o => {
      if (!o.isMesh) return;
      const m = new THREE.Mesh(o.geometry.clone().applyMatrix4(o.matrixWorld), mat); g.add(m);
      let mag = false; for (let a = o; a; a = a.parent) if (/^FP_Mag/.test(a.name)) mag = true;
      if (mag) W.vmMag = m;                                               // магазин — окремо: випадає під час перезарядки
    });
  }
  else {   // модель не завантажилась — простий силует, щоб не лишитись без зброї
    const dark = new THREE.MeshLambertMaterial({ color: 0x23262e });
    for (const [w, h, d, x, y, z] of [[0.06, 0.08, 0.5, 0, 0, 0], [0.03, 0.03, 0.4, 0, 0.01, -0.44], [0.045, 0.16, 0.07, 0, -0.11, -0.05]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), dark); b.position.set(x, y, z); g.add(b); }
  }
  // спалах: два схрещені «промені» на дулі
  const fc = document.createElement('canvas'); fc.width = fc.height = 64; const fx2 = fc.getContext('2d');
  const gr = fx2.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,200,90,0.85)'); gr.addColorStop(1, 'rgba(255,140,40,0)');
  fx2.fillStyle = gr; fx2.fillRect(0, 0, 64, 64);
  const fmat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide });
  const fl = new THREE.Group();
  for (const [sx, sy, rz] of [[0.34, 0.1, 0], [0.34, 0.1, Math.PI / 2], [0.2, 0.2, 0.6]]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), fmat); q.rotation.z = rz; fl.add(q); }
  fl.position.set(0, 0.004, -0.8); fl.visible = false; g.add(fl);
  const li = new THREE.PointLight(0xffc860, 0, 3); li.position.set(0, 0.05, -0.7); g.add(li);
  g.position.set(VM_POS[0], VM_POS[1], VM_POS[2]);
  sc.add(g);
  W.vmScene = sc; W.vmCam = cam; W.vm = g; W.vmFlash = fl; W.vmLight = li; W.vmMat = mat;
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
  if (!W) { pendingMap = m; return; }
  // старих прибрати
  W.fighters.forEach(f => { W.scene.remove(f.obj); W.scene.remove(f.ring); });
  W.crates.forEach(o => W.scene.remove(o));
  W.fighters = []; W.crates = [];
  endShown = false; $('p-end').classList.add('hidden'); states.length = 0; lastState = null; lastCount = 0;
  view.init = false; view.pitch = 0; view.rec = 0; view.bloom = 0; ammo.n = MAG; ammo.reload = 0; adsToggle = false; { const b = $('p-ads'); if (b) b.classList.remove('on'); } specIdx = -1; killer = ''; myPlace = 0; blips.length = 0; zoneNow = null; deadCrates = new Set();
  rosterEls = null; $('pl-roster-l').innerHTML = ''; $('pl-roster-r').innerHTML = ''; feed.length = 0; $('pl-feed').innerHTML = '';
  document.body.classList.remove('lowhp');
  myIdx = m.finalists.findIndex(f => f.nick.toLowerCase() === nick.toLowerCase());
  for (const fz of m.finalists) {
    const o = THREE.SkeletonUtils.clone(W.sold.scene);
    const uni = new THREE.Color().setHSL(BR3.hue(fz.nick) / 360, 0.85, 0.36), mat = soldierMat(uni);
    o.traverse(n => { if (n.isMesh) { n.material = mat; n.castShadow = !TOUCH; n.frustumCulled = false; } });
    W.scene.add(o);
    const me = fz.nick.toLowerCase() === nick.toLowerCase();
    const ring = new THREE.Mesh(W.ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(fz.col || '#fff'), transparent: true, opacity: me ? 1 : 0.7, toneMapped: false, depthWrite: false }));
    W.scene.add(ring);
    W.fighters.push({ nick: fz.nick, col: fz.col, obj: o, ring, mixer: new THREE.AnimationMixer(o), act: null, actName: '', me, x: 0, y: 0, z: 0, yaw: 0, hp: 100, alive: true });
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
  { const mf = W.fighters[myIdx]; if (mf && W.vmMat) W.vmMat.userData.tint.value.setHSL(BR3.hue(mf.nick) / 360, 0.85, 0.36); }
  if (m.cx != null) BR3.focusSun(W.L.sun, m.cx, m.cz, 46);   // тіні — навколо поля бою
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
let lastState = null, endShown = false, lastCount = 0;
function onState(m) {
  m.at = performance.now();
  states.push(m); while (states.length > 30) states.shift();
  lastState = m;
  // на бій — лише коли бій справді йде і карта вже є (бійці на місцях); до того — екран очікування
  if (m.ph === 'lobby') return;
  if (phase !== 'fight' && phase !== 'end' && nick && mapMsg) { phase = 'fight'; screen('scr-game'); }
  if (!W) return;
  // скільки гранат лишилось (одна на фінал) — сервер знає точно; локально лише зменшуємо одразу після кидка
  { const mi = W.fighters.findIndex(f => f.me), r = mi >= 0 && m.f ? m.f[mi] : null; if (r && r[13] != null) nadeLeft = Math.min(nadeLeft, r[13]); }
  // постріли й вибухи — одразу (трасери короткі, лерп їм не потрібен)
  for (const sh of m.s || []) {
    const f = W.fighters[sh[0]]; if (!f) continue;
    if (!f.me) {
      blips.push({ x: f.x, z: f.z, t: performance.now() });
      const mf = myF();
      if (mf && mf.alive && sh[4] && fpsOn() && Math.hypot(sh[1] - view.px, sh[3] - view.pz) < 1.4 && Math.abs(sh[2] - view.py - 1) < 1.7) hurtFrom(f.x, f.z);
    }
    if (f.me && fpsOn()) { if (sh[4]) { W.fx.star(V3(sh[1], sh[2], sh[3])); hitMarker(shotHead); } continue; }
    const from = V3(f.x + Math.sin(f.yaw) * 0.95, f.y + 1.3, f.z + Math.cos(f.yaw) * 0.95), to = V3(sh[1], sh[2], sh[3]);
    W.fx.tracer(from, to); if (sh[4]) W.fx.star(to); else W.fx.hit(to, null);
    const fp = fpsOn(), d = fp ? Math.hypot(view.px - from.x, view.pz - from.z) : myF() ? Math.hypot(myF().x - from.x, myF().z - from.z) : 20;
    if (d < 45) BR3.snd(f.me ? 'br-shot' : 'br-shot2', f.me ? 0.4 : Math.max(0.06, 0.42 * Math.pow(1 - d / 48, 1.6)), 0.92 + Math.random() * 0.16, 35, fp ? panOf(from.x, from.z) : 0);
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
  }
  view.sp = m.sp > 0 ? m.sp : 1;
  if (m.zt) zoneHud(m.zt);
  // відлік
  const c = $('p-count');
  if (m.ph === 'count' && m.cd > 0) { if (m.cd !== lastCount) { lastCount = m.cd; c.textContent = m.cd; pop(c); BR3.snd('br-beep', 0.6); } }
  else if (m.ph === 'fight' && lastCount > 0) { lastCount = 0; c.textContent = 'БОЙ!'; pop(c); BR3.snd('br-go', 0.7); setTimeout(() => { if (c.textContent === 'БОЙ!') c.textContent = ''; }, 900); }
}
// ── інтерфейс як у стрімера ──
function avatarHtml(n) {
  const l = (String(n).match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase();
  return '<span class="sf-av-l">' + esc(l) + '</span><img alt="" src="/api/avatar/' + encodeURIComponent(n) + '" onload="if(this.naturalWidth)this.classList.add(\'ok\')" onerror="this.remove()">';
}
let rosterEls = null, rosterT = 0;
function renderRoster() {
  if (!W || !W.fighters.length) return;
  if (!rosterEls) {
    rosterEls = W.fighters.map((f, i) => {
      const el = document.createElement('div'); el.className = 'sf-pt' + (f.me ? ' me' : ''); el.style.setProperty('--pc', BR3.cssOf(f.nick));
      el.innerHTML = '<div class="sf-pt-av">' + avatarHtml(f.nick) + '</div><em></em><i><b></b></i>'; return el;
    });
  }
  const list = W.fighters.map((f, i) => ({ f, i })).sort((a, b) => (b.f.alive - a.f.alive) || ((b.f.kills || 0) - (a.f.kills || 0)) || (a.i - b.i));
  const half = Math.ceil(list.length / 2), Lh = $('pl-roster-l'), Rh = $('pl-roster-r');
  list.forEach(({ f, i }, k) => {
    const el = rosterEls[i], box = k < half ? Lh : Rh;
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
const KF_ICO = { boom: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="6"/><path d="M15 7l3-3M17 4h3v3"/></svg>', zone: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  head: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>', gun: '<svg viewBox="0 0 24 24"><path d="M3 10h13l3-2h2v4h-3l-2 2H9l-1 4H5l1-4H3z"/></svg>' };
const feed = [];
function addFeed(ai, bi, kind) {
  if (!W) return;
  const A = W.fighters[ai], B = W.fighters[bi]; if (!B) return;
  feed.unshift({ a: A ? A.nick : null, b: B.nick, kind, t: performance.now(), meA: A && A.me, meB: B.me }); feed.length = Math.min(feed.length, 6);
  if (A && A.me && !B.me) killBanner(B.nick, kind === 'head');
  if (B.me) killer = A && !A.me ? '@' + A.nick : kind === 'zone' ? 'зона' : 'взрыв';
  const el = $('pl-feed');
  el.innerHTML = feed.map((x, k) => '<div class="sf-kf' + (k === 0 ? ' new' : '') + '" style="opacity:' + (1 - k * 0.12).toFixed(2) + '">' +
    (x.a ? '<b style="color:' + BR3.cssOf(x.a) + '">' + esc(x.meA ? 'ТЫ' : x.a) + '</b>' : '<b class="sf-kf-env">' + (x.kind === 'zone' ? 'ЗОНА' : 'ВЗРЫВ') + '</b>') +
    '<i class="sf-kf-' + esc(x.kind) + '">' + (KF_ICO[x.kind] || KF_ICO.gun) + '</i>' +
    '<span style="color:' + BR3.cssOf(x.b) + '">' + esc(x.meB ? 'ТЫ' : x.b) + '</span></div>').join('');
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
  const mf = myF(), st = mf ? '<div class="p-end-s"><span>место <b>#' + (win ? 1 : (myPlace || 2)) + '</b></span><span>выбито <b>' + (mf.kills || 0) + '</b></span></div>' : '';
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
const WST = { x: 0, z: 0, gy: 0, jy: 0, jvy: 0, shift: 0, landed: false };   // стан для BR3.Walk.move
const view = { gy: null, yaw: Math.PI, pitch: 0, init: false, px: 0, py: 0, pz: 0, bob: 0, kick: 0, sway: 0, fireCd: 0, flash: 0, hitT: 0, headT: 0,
  adsK: 0, sprK: 0, jy: 0, jvy: 0, jn: 0, land: 0, stepD: 0, ads: false, sprint: false, afT: 0, onTg: false };
// звідки звук: -1 ліворуч … 1 праворуч відносно погляду гравця
function panOf(wx, wz) { const dx = wx - view.px, dz = wz - view.pz, d = Math.hypot(dx, dz) || 1; return Math.max(-1, Math.min(1, (-dx * Math.cos(view.yaw) + dz * Math.sin(view.yaw)) / d)) * 0.85; }
const STEPS = ['br-step1', 'br-step2', 'br-step3', 'br-step4'];
function stepSnd(vol, pan) { BR3.snd(STEPS[(Math.random() * 4) | 0], vol, 0.88 + Math.random() * 0.24, 0, pan || 0); }
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now(), dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  if (!W || !W.fighters.length || !states.length) { if (W) render(); return; }
  // дві сусідні копії стану навколо «зараз мінус затримка»
  const rt = now - LERP_DELAY; let a = states[0], b = states[states.length - 1];
  for (let i = states.length - 1; i > 0; i--) { if (states[i - 1].at <= rt) { a = states[i - 1]; b = states[i]; break; } }
  const k = b.at > a.at ? Math.max(0, Math.min(1, (rt - a.at) / (b.at - a.at))) : 1;
  const latest = states[states.length - 1];
  let aliveN = 0;
  W.fighters.forEach((f, i) => {
    const A = a.f[i], B = b.f[i]; if (!A || !B) return;
    f.x = A[0] + (B[0] - A[0]) * k; f.y = A[1] + (B[1] - A[1]) * k; f.z = A[2] + (B[2] - A[2]) * k; f.yaw = lerpAng(A[3], B[3], k);
    f.hp = B[4]; f.alive = !!B[5]; f.kills = B[8] || 0; if (f.alive) aliveN++;
    if (f.me) { const L = latest.f[i]; if (L) { f.sx = L[0]; f.sy = L[1]; f.sz = L[2]; f.hp = L[4]; f.alive = !!L[5]; f.srvAmmo = L[10]; f.srvReload = !!L[11]; } }
    f.cs = (f.cs || 1) + ((B[9] ? 0.7 : 1) - (f.cs || 1)) * Math.min(1, dt * 12);
    if (f.lx != null && f.alive && !f.me) {
      f.stepD = (f.stepD || 0) + Math.min(1, Math.hypot(f.x - f.lx, f.z - f.lz));
      if (f.stepD > 2.3) { f.stepD = 0; const d = Math.hypot(f.x - view.px, f.z - view.pz); if (!B[9] && d < 17 && fpsOn() && f.y - ground(f.x, f.z) < 0.2) stepSnd(0.5 * Math.pow(1 - d / 17, 1.5), panOf(f.x, f.z)); }
    }
    f.lx = f.x; f.lz = f.z;
    const an = ANIMS[B[6]] || 'Idle'; play(f, an, an === 'Death' || an === 'HitReact');
    f.mixer.update(dt);
    f.obj.position.set(f.x, f.y, f.z); f.obj.rotation.set(0, f.yaw, 0); f.obj.scale.set(1, f.cs, 1);
    f.ring.visible = f.alive && !f.me; f.ring.position.set(f.x, ground(f.x, f.z) + 0.08, f.z);
    f.obj.visible = !(f.me && f.alive && fpsOn());            // від першої особи себе не бачимо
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
  radar(me);
  document.body.classList.toggle('fps', fpsOn());
  labels(me);
  render();
}
function canAct() { return !!(lastState && lastState.ph === 'fight'); }
function fpsOn() { const me = myF(); return !!(me && me.alive && phase === 'fight' && !endShown); }
function render() {
  W.isl.step(0, W.camera);   // небо — за камерою; вітряк і човни беруть час із uTime
  W.R.autoClear = true; W.R.render(W.scene, W.camera);
  if (fpsOn() && W.vm) { W.R.autoClear = false; W.R.clearDepth(); W.R.render(W.vmScene, W.vmCam); W.R.autoClear = true; }
}
const MAG = 30, RELOAD_T = 2.0;
let hbT = 0;
const ammo = { n: MAG, reload: 0, syncT: 0, rp: 0 };
function startReload() { if (ammo.reload > 0 || ammo.n >= MAG || !fpsOn()) return; ammo.reload = RELOAD_T; ammo.rp = 0; reloadReq = performance.now() + 300; BR3.snd('br-ads', 0.4, 1.15); }
let reloadReq = 0;
function ammoHud(me, dt) {
  if (ammo.reload > 0) {   // перезарядка: магазин геть → новий магазин → затвор (звуки — у такт анімації зброї)
    ammo.reload -= dt * (view.sp || 1); const p = 1 - Math.max(0, ammo.reload) / RELOAD_T;
    if (ammo.rp < 0.2 && p >= 0.2) BR3.snd('br-magout', 0.5); if (ammo.rp < 0.58 && p >= 0.58) BR3.snd('br-magin', 0.55); if (ammo.rp < 0.82 && p >= 0.82) BR3.snd('br-bolt', 0.5);
    ammo.rp = p;
    if (ammo.reload <= 0) { ammo.reload = 0; ammo.n = MAG; }
  }
  // звірка з сервером (раз на секунду, якщо розійшлись — довіряємо серверу)
  ammo.syncT -= dt;
  if (ammo.syncT <= 0 && me.srvAmmo != null && me.srvAmmo >= 0) { ammo.syncT = 1; if (!me.srvReload && ammo.reload <= 0 && Math.abs(me.srvAmmo - ammo.n) > 1) ammo.n = me.srvAmmo; }
  $('p-ammo-n').textContent = ammo.n;
  const el = $('p-ammo'); el.classList.toggle('rl', ammo.reload > 0); el.classList.toggle('low', ammo.n <= 6);
}
// передбачення: свій боєць рухається одразу від клавіш, сервер лише поправляє (без відчуття затримки)
function fpsStep(dt, me) {
  if (!view.init) {
    view.px = me.sx != null ? me.sx : me.x; view.pz = me.sz != null ? me.sz : me.z; view.py = view.gy = me.y; view.yaw = me.yaw; view.init = true;
    // старт — обличчям до центру поля бою (а не в найближче дерево)
    if (mapMsg && mapMsg.cx != null && Math.hypot(mapMsg.cx - view.px, mapMsg.cz - view.pz) > 1.5) view.yaw = Math.atan2(mapMsg.cx - view.px, mapMsg.cz - view.pz);
    view.pitch = 0; view.lyaw = view.yaw; view.lpitch = 0; view.swx = view.swy = 0;
    view.adsK = view.sprK = view.jy = view.jvy = view.land = view.stepD = view.afT = 0; nadeCd = 0; nadeLeft = 1;
  }
  const opx = view.px, opz = view.pz, act = canAct(), gsp = view.sp || 1;
  // до «БОЙ!» (інтро й відлік 3-2-1) — стоїмо: сервер ще не рухає бійця, інакше його «відкидало» назад
  const mv = act ? moveVec() : { x: 0, z: 0, len: 0, fwd: 0 };
  const cr = crouching(), fire = wantFire();
  // приціл (ПКМ) і спринт (Shift, лише вперед): приціл важливіший; стрільба й присідання спринт скасовують
  view.ads = act && adsWanted() && ammo.reload <= 0;
  view.sprint = act && sprintWanted() && mv.fwd > 0.5 && !cr && !view.ads && !fire;
  view.adsK += ((view.ads ? 1 : 0) - view.adsK) * Math.min(1, dt * 13); view.sprK += ((view.sprint ? 1 : 0) - view.sprK) * Math.min(1, dt * 9);
  if (view.ads !== view.wasAds) { view.wasAds = view.ads; BR3.snd('br-ads', 0.3, view.ads ? 1.25 : 1.0, 120); }
  document.body.classList.toggle('ads', view.adsK > 0.5);
  let sp = cr ? 2.4 : view.sprint ? 7.4 : view.ads ? 3.4 : 5.2;
  if (view.gy == null) view.gy = view.py;
  { const dp = W.walk.depth(view.px, view.pz, view.gy); if (dp > 0.3) sp = Math.min(sp, dp > 0.75 ? 2.6 : 3.8); }   // вбрід повільніше
  sp *= gsp;
  let tx = view.px + mv.x * sp * dt, tz = view.pz + mv.z * sp * dt;
  const sx = me.sx != null ? me.sx : me.x, sz = me.sz != null ? me.sz : me.z, err = Math.hypot(sx - tx, sz - tz);
  const kc = err > 3 ? 1 : Math.min(1, dt * (mv.len > 0.1 ? 3 : 6));
  tx += (sx - tx) * kc; tz += (sz - tz) * kc;
  // ті самі правила, що рахує стрімер (BR3.Walk): будинки й стовбури не пускають, по мостах і каменях ходимо, у воду — вбрід
  const M = mapMsg;
  if (M && M.bo && err <= 3) {
    for (const b of M.bo) if (b.id >= 0) b.dead = deadCrates.has(b.id);
    WST.x = view.px; WST.z = view.pz; WST.gy = view.gy; WST.jy = view.jy; WST.jvy = view.jvy;
    W.walk.move(WST, tx, tz, M.bo);
    view.px = WST.x; view.pz = WST.z; view.gy = WST.gy; view.jy = WST.jy; view.jvy = WST.jvy; view.py += WST.shift;
    if (WST.landed) { view.land = 1; BR3.snd('br-jland', 0.45, 0.95 + Math.random() * 0.1); }
    const lim = M.hr || M.ar - 0.3, ad = Math.hypot(view.px - M.cx, view.pz - M.cz); if (ad > lim) { view.px = M.cx + (view.px - M.cx) / ad * lim; view.pz = M.cz + (view.pz - M.cz) / ad * lim; }   // за поле бою вибігти можна — назад жене зона
  } else {   // далеко розійшлись із сервером — стаємо туди, де він каже
    view.px = tx; view.pz = tz; view.gy = W.walk.probe(tx, tz, 1e9, W.walk.P).y; view.py = view.gy; view.jy = view.jvy = 0;
  }
  view.py += (view.gy - view.py) * Math.min(1, dt * 16);
  // стрибок (Пробіл): та сама формула, що в стрімера; приземлення — присідає камера й чути удар
  if (jumpReq && act && view.jy <= 0) { view.jvy = 5.6; view.jn = (view.jn + 1) % 1000; stepSnd(0.4); }
  jumpReq = false;
  if (view.jvy || view.jy > 0) {
    view.jy += view.jvy * dt * gsp; view.jvy -= 16 * dt * gsp;
    if (view.jy <= 0) { view.jy = 0; view.jvy = 0; view.land = 1; BR3.snd('br-jland', 0.45, 0.95 + Math.random() * 0.1); }
  }
  view.land = Math.max(0, view.land - dt * 5);
  const air = view.jy > 0.02, moving = mv.len > 0.1 && !air;
  // власні кроки — за пройденим шляхом (навприсядки тихіше, на спринті гучніше й частіше)
  if (moving) { view.stepD += Math.min(0.5, Math.hypot(view.px - opx, view.pz - opz)); if (view.stepD > (view.sprint ? 2.5 : cr ? 1.5 : 2.0)) { view.stepD = 0; stepSnd(cr ? 0.12 : view.sprint ? 0.42 : 0.3); } }
  // похитування при бігу, віддача, повернення прицілу
  view.eye = (view.eye || 1.62) + ((cr ? 1.05 : 1.62) - (view.eye || 1.62)) * Math.min(1, dt * 12);
  view.bob += dt * (moving ? (view.sprint ? 14.5 : cr ? 7.5 : 11) : 0); view.kick *= Math.exp(-dt * 10); view.flash = Math.max(0, view.flash - dt);
  const bk = (view.sprint ? 1.5 : 1) * (1 - 0.75 * view.adsK);
  const bobY = moving ? Math.sin(view.bob) * 0.045 * bk : 0, bobX = moving ? Math.cos(view.bob * 0.5) * 0.03 * bk : 0;
  const cam = W.camera;
  const fov = 74 - 30 * view.adsK + 7 * view.sprK;
  if (Math.abs(cam.fov - fov) > 0.05 || cam.near !== 0.08) { cam.fov = fov; cam.near = 0.08; cam.updateProjectionMatrix(); }
  cam.position.set(view.px, view.py + view.eye + view.jy + bobY - Math.sin(view.land * Math.PI) * 0.09, view.pz);
  const pitch = Math.max(-1.35, Math.min(1.35, view.pitch + view.kick * 0.6));
  const dx = Math.sin(view.yaw) * Math.cos(pitch), dz = Math.cos(view.yaw) * Math.cos(pitch), dy = Math.sin(pitch);
  cam.lookAt(cam.position.x + dx, cam.position.y + dy, cam.position.z + dz);
  // зброя: гойдається на бігу, відстає від повороту погляду, відскакує при пострілі; ПКМ — до ока, спринт — стволом убік,
  // перезарядка — нахил, магазин униз, новий магазин, затвор
  if (W.vm) {
    let dyw = view.yaw - view.lyaw; while (dyw > Math.PI) dyw -= Math.PI * 2; while (dyw < -Math.PI) dyw += Math.PI * 2;
    const k = Math.min(1, dt * 9), A = view.adsK, S = view.sprK * (1 - A), sw = 1 - 0.7 * A;
    view.swx += (Math.max(-0.05, Math.min(0.05, dyw * 2.2)) - view.swx) * k; view.swy += (Math.max(-0.04, Math.min(0.04, (view.pitch - view.lpitch) * 2.2)) - view.swy) * k;
    view.lyaw = view.yaw; view.lpitch = view.pitch;
    const rp = ammo.reload > 0 ? Math.max(0, Math.min(1, 1 - ammo.reload / RELOAD_T)) : -1;
    const bump = (c, w) => rp < 0 ? 0 : Math.exp(-Math.pow((rp - c) / w, 2));
    const tilt = rp < 0 ? 0 : sstep(0, 0.13, rp) * (1 - sstep(0.87, 1, rp)), mOut = bump(0.22, 0.07), mIn = bump(0.6, 0.06), bolt = bump(0.84, 0.05);
    const hx = VM_POS[0] + (VM_ADS[0] - VM_POS[0]) * A, hy = VM_POS[1] + (VM_ADS[1] - VM_POS[1]) * A, hz = VM_POS[2] + (VM_ADS[2] - VM_POS[2]) * A;
    W.vm.position.set(hx + bobX * sw + view.swx * 0.5 * sw - S * 0.1 - tilt * 0.03,
      hy + bobY * 0.6 * sw - view.kick * 0.02 - view.swy * 0.4 * sw - S * 0.07 - tilt * 0.075 - mOut * 0.03 + mIn * 0.028 - view.jvy * 0.004 - Math.sin(view.land * Math.PI) * 0.03,
      hz + view.kick * (0.09 - 0.04 * A) + S * 0.06 + bolt * 0.045);
    W.vm.rotation.set(view.kick * (0.35 - 0.2 * A) + view.swy * 0.8 * sw + S * 0.18 + tilt * 0.3 - mIn * 0.07 + bolt * 0.05,
      view.swx * 1.4 * sw + S * 0.8 + tilt * 0.34,
      -view.swx * 0.9 * sw + S * 0.32 + tilt * 0.62);
    if (W.vmMag) {   // магазин: випадає вниз і повертається
      const out = rp < 0 ? 0 : sstep(0.18, 0.3, rp) * (1 - sstep(0.5, 0.6, rp));
      W.vmMag.position.set(0, -out * 0.26, out * 0.05); W.vmMag.visible = out < 0.97;
    }
    W.vmFlash.visible = view.flash > 0; W.vmFlash.rotation.z = Math.random() * 3; W.vmFlash.scale.setScalar((0.8 + Math.random() * 0.5) * (1 - 0.45 * A));
    W.vmLight.intensity = view.flash > 0 ? 2.5 : 0;
  }
  // приціл «дихає»: ширший на бігу, у стрибку й під час стрільби, вужчий навприсядки; через приціл (ПКМ) лишається тільки цятка
  view.bloom = (view.bloom || 0) * Math.exp(-dt * 5);   // черга «розходиться», пауза збирає її назад (як на сервері)
  if (view.rec > 0.0002) { const r = view.rec * (1 - Math.exp(-dt * 6)); view.pitch -= r; view.rec -= r; }   // віддача «відпускає»
  const gap = 3.5 + (mv.len > 0.1 ? 4 : 0) + (view.sprint ? 5 : 0) + (air ? 8 : 0) + view.bloom * 420 - (cr ? 1.5 : 0);
  view.gap = (view.gap || 5) + (gap - (view.gap || 5)) * Math.min(1, dt * 14);
  $('p-cross').style.setProperty('--g', view.gap.toFixed(1) + 'px');
  // граната: відлік до наступної
  if (nadeCd > 0) { nadeCd = Math.max(0, nadeCd - dt * gsp); }
  { const el = $('p-nadehud'); if (el) { const k = nadeLeft > 0 ? nadeCd / NADE_CD : 1; /* гранат не лишилось — значок погашений */ if (el._k !== k) { el._k = k; el.style.setProperty('--k', (k * 360).toFixed(0) + 'deg'); el.classList.toggle('cd', k > 0); $('p-nade').classList.toggle('cd', k > 0); } } }
  // телефон: приціл на ворогові (і між вами немає перешкоди) — стріляє сам
  view.onTg = false;
  if (TOUCH && act && autoFire) { const tg = pickTarget(); view.onTg = !!(tg && tg.t < 48 && clearTo(tg.p)); view.afT = view.onTg ? view.afT + dt : 0; } else view.afT = 0;
  // стрільба (локально — миттєвий відгук; сервер рахує влучання)
  view.fireCd -= dt * gsp;
  if (!act) view.fireCd = Math.max(view.fireCd, 0);
  const fireNow = act && (fire || view.afT > 0.16) && view.fireCd <= 0 && phase === 'fight' && !view.sprint;
  if (fireNow && ammo.reload > 0) BR3.snd('br-empty', 0.3, 1, 320);
  if (fireNow && ammo.reload <= 0 && ammo.n <= 0) { BR3.snd('br-empty', 0.45, 1, 200); startReload(); }
  if (fireNow && ammo.reload <= 0 && ammo.n > 0) {
    const rk = view.ads ? 0.55 : air ? 1.5 : 1;
    view.fireCd = 0.1; ammo.n--; if (ammo.n <= 0) startReload(); view.kick = Math.min(0.12, view.kick + 0.035 * rk); view.flash = 0.05;
    { const kp = (0.0085 + Math.random() * 0.004) * rk * (cr ? 0.8 : 1); view.pitch += kp; view.rec = (view.rec || 0) + kp * 0.75;   // віддача: вгору й трохи вбік
      view.yaw += (Math.random() - 0.5) * 0.007 * rk + (view.recSide || 0) * 0.0025 * rk; if (Math.random() < 0.2) view.recSide = Math.random() < 0.5 ? -1 : 1;
      view.bloom = Math.min(0.022, (view.bloom || 0) + (view.ads ? 0.0016 : 0.003)); }
    BR3.snd('br-shot', 0.45, 0.95 + Math.random() * 0.1);
    let hit = pickTarget();
    const from = V3(view.px, view.py + view.eye + view.jy - 0.17, view.pz);
    // куди насправді долетить куля: до цілі, до моделі на шляху (по її трикутниках, а не «коробці») або до землі
    const R = hit ? hit.t : 80, o = W.camera.position; let u = W.shots.cast(o.x, o.y, o.z, o.x + dx * R, o.y + dy * R, o.z + dz * R), solid = u < 1;
    for (let k = 1, n = Math.max(8, Math.ceil(R / 0.8)); k <= n; k++) { const q = k / n; if (q >= u) break; if (o.y + dy * R * q < W.walk.raw(o.x + dx * R * q, o.z + dz * R * q)) { u = q; solid = true; break; } }
    if (hit && u < 1) hit = null;   // між прицілом і ворогом — перешкода
    const to = hit ? hit.p : V3(o.x + dx * R * u, o.y + dy * R * u, o.z + dz * R * u);
    from.add(V3(-Math.cos(view.yaw) * 0.2 * (1 - view.adsK), -0.15, Math.sin(view.yaw) * 0.2 * (1 - view.adsK)));   // з правого плеча (там гвинтівка)
    W.fx.tracer(from, to); if (!hit && solid && R * u > 2.2) W.fx.hit(to, null);
    shotTg = hit ? hit.i : -1; shotHead = hit ? hit.head : false; shotUntil = performance.now() + 140;
    firedAt = performance.now();
  }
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
  const o = _ray.ray.origin, d = _ray.ray.direction; let best = null;
  W.fighters.forEach((f, i) => {
    if (f.me || !f.alive) return;
    // відстань від променя до осі бійця (вертикальний відрізок y..y+1.9), радіус ~0.45
    for (let s = 0; s <= 4; s++) {
      const py = f.y + 0.2 + s * 0.42; _tmp.set(f.x, py, f.z);
      const t = _tmp.clone().sub(o).dot(d); if (t < 0.5 || t > 70) continue;
      const cp = o.clone().add(d.clone().multiplyScalar(t)), dist = cp.distanceTo(_tmp);
      if (dist < (s === 4 ? 0.32 : 0.48) && (!best || t < best.t)) best = { i, t, p: cp, head: s === 4 };
    }
  });
  return best;
}
let shotTg = -1, shotHead = false, shotUntil = 0;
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
const NADE_CD = 9;
let adsHeld = false, adsToggle = false, jumpReq = false, nadeCd = 0, nadeLeft = 1, firedAt = 0;
function throwNade() { if (!fpsOn() || !canAct() || nadeCd > 0 || nadeLeft <= 0) return; nadeCd = NADE_CD; nadeLeft--; inp.nade = true; BR3.snd('br-pin', 0.55); }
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
  if (M && M.cx != null) { const c = to(M.cx, M.cz); x.strokeStyle = 'rgba(255,255,255,0.3)'; x.setLineDash([4, 4]); x.beginPath(); x.arc(c[0], c[1], M.ar * k, 0, 7); x.stroke(); x.setLineDash([]); }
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
const _P = { x: 0, y: 0, z: 0 };
function labels(me) {
  const L = W.labels; L.begin();
  const fps = fpsOn();
  for (const f of W.fighters) {
    if (!f.alive || (fps && f.me)) continue;
    if (!L.project(W.camera, V3(f.x, f.y + 2.3, f.z), _P)) continue;
    if (fps) { const d = Math.hypot(f.x - view.px, f.z - view.pz); if (d > 45) continue; L.pill(_P.x, _P.y, f.nick, { fs: 11, dot: f.col, hp: f.hp / 100, a: Math.max(0.35, 1 - d / 50) }); }
    else L.pill(_P.x, _P.y, f.me ? 'ТЫ' : f.nick, { fs: f.me ? 13 : 11, dot: f.col, hp: f.hp / 100, border: f.me ? '#53fc18' : null });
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
  if (e.code === 'Space' && !e.repeat && fpsOn()) jumpReq = true;
  if (e.code === 'Space' || e.code === 'ShiftLeft') e.preventDefault();
  if (W && phase === 'fight' && !fpsOn() && !e.repeat) { if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Space') specNext(1); else if (e.code === 'ArrowLeft' || e.code === 'KeyA') specNext(-1); }
  if (e.code === 'ControlLeft' || e.code === 'ControlRight') e.preventDefault();   // Ctrl+W не має закрити вкладку посеред бою
  unlockAudio();
});
let crouchToggle = false;
function crouching() { return !!(keys.ControlLeft || keys.ControlRight || keys.KeyC || crouchToggle); }
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseDown = false; adsHeld = false; });
const cv = $('p-cv');
// миша: захоплення курсора (як у шутерах), рух — поворот погляду
cv.addEventListener('mousedown', e => {
  unlockAudio();
  if (W && phase === 'fight' && !fpsOn() && lastState) { specNext(1); return; }
  if (!TOUCH && document.pointerLockElement !== cv && fpsOn()) { try { cv.requestPointerLock(); } catch (er) {} return; }
  if (e.button === 2) { adsHeld = true; e.preventDefault(); } else if (e.button === 1) { throwNade(); e.preventDefault(); } else mouseDown = true;
});
addEventListener('mouseup', e => { if (e.button === 2) adsHeld = false; else if (e.button === 0) mouseDown = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
let sens = 0.0022;
try { sens = parseFloat(localStorage.getItem('kp_play_sens')) || sens; } catch (e) {}
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== cv) return;
  const mx = Math.max(-150, Math.min(150, e.movementX || 0)), my = Math.max(-150, Math.min(150, e.movementY || 0));
  const sn = sens * (1 - 0.45 * view.adsK);   // через приціл — повільніше й точніше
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
touchLayer.addEventListener('touchstart', e => {
  unlockAudio();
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
      const ls = (1 - 0.45 * view.adsK) * (view.onTg ? 0.6 : 1) * tSens;   // приціл на ворогові — обзор «липне» (легше втримати)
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
tbtn('p-ads', () => { adsToggle = !adsToggle; $('p-ads').classList.toggle('on', adsToggle); });
tbtn('p-jump', () => { if (fpsOn()) jumpReq = true; });
tbtn('p-crouch', () => { crouchToggle = !crouchToggle; $('p-crouch').classList.toggle('on', crouchToggle); });
tbtn('p-reloadb', () => startReload());
// ⚙ — чутливість обзору та автовогонь; ⛶ — повний екран (де браузер дозволяє) із закріпленням горизонтальної орієнтації
function tSetUi() { $('p-ts-v').textContent = Math.round(tSens * 100) + '%'; const b = $('p-taf'); b.classList.toggle('on', autoFire); b.textContent = autoFire ? 'вкл' : 'выкл'; }
function tSave() { try { localStorage.setItem('kp_play_tsens', tSens); localStorage.setItem('kp_play_af', autoFire ? '1' : '0'); } catch (e) {} tSetUi(); }
tbtn('p-tset', null, () => { $('p-tpanel').classList.toggle('hidden'); $('p-tset').classList.toggle('on', !$('p-tpanel').classList.contains('hidden')); }, true);
tbtn('p-ts-m', null, () => { tSens = Math.max(0.4, +(tSens - 0.1).toFixed(2)); tSave(); }, true);
tbtn('p-ts-p', null, () => { tSens = Math.min(2.5, +(tSens + 0.1).toFixed(2)); tSave(); }, true);
tbtn('p-taf', null, () => { autoFire = !autoFire; tSave(); }, true);
tSetUi();
function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement; }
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
document.addEventListener('fullscreenchange', () => $('p-tfs').classList.toggle('on', !!fsEl()));
if (TOUCH) document.body.classList.add('touch');
$('p-lock').addEventListener('click', () => { if (!TOUCH) { try { cv.requestPointerLock(); } catch (e) {} } });

// input на сервер 20 разів/с
setInterval(() => {
  const me = myF(); if (!me || !W || phase !== 'fight') return;
  const mv = fpsOn() && canAct() ? moveVec() : { x: 0, z: 0 };
  inp.mx = mv.x; inp.mz = mv.z; inp.aim = view.yaw;
  inp.fire = (wantFire() || performance.now() - firedAt < 120) && me.alive && fpsOn() && !view.sprint;
  const tg = performance.now() < shotUntil ? shotTg : -1;
  send({ t: 'input', mx: inp.mx, mz: inp.mz, aim: inp.aim, pitch: view.pitch, fire: inp.fire && ammo.reload <= 0, nade: inp.nade, tg, head: tg >= 0 && shotHead,
    cr: crouching() && fpsOn(), rl: performance.now() < reloadReq, sp: view.sprint && fpsOn(), ads: view.ads && fpsOn(), jn: view.jn });
  inp.nade = false;
}, 50);

window.__pl = { get W() { return W; }, get me() { return myF(); }, view, VM_POS, VM_ADS, ammo, set ads(v) { adsToggle = !!v; }, set fire(v) { fireTouch = !!v; }, reload: () => startReload() };   // для перевірок
// старт
if (!ROOM) { $('p-off-t').textContent = 'Открой ссылку из чата стримера — в ней указан канал.'; screen('scr-off'); }
else connect();
})();
