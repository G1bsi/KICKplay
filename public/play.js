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
const TOKEN_KEY = 'kp_play_token_' + ROOM;
const ANIMS = ['Idle', 'Run_Gun', 'Idle_Shoot', 'Run_Shoot', 'Death', 'Wave', 'HitReact'];
const LERP_DELAY = 130;                                  // рендеримо трохи минуле — завжди є пара пакетів для лерпу
const TOUCH = matchMedia('(pointer: coarse)').matches;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── екрани ──
const SCR = ['scr-code', 'scr-wait', 'scr-game', 'scr-off'];
function screen(id) { SCR.forEach(s => $(s).classList.toggle('hidden', s !== id)); document.body.classList.toggle('in-game', id === 'scr-game'); }

// ── зʼєднання ──
let ws = null, retry = 0, nick = '', myIdx = -1, phase = 'off', finalists = [];
function wsUrl() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/play?c=' + encodeURIComponent(ROOM); }
function send(o) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(o)); } catch (e) { /* ок */ } } }
function connect() {
  try { ws = new WebSocket(wsUrl()); } catch (e) { schedule(); return; }
  ws.onopen = () => { retry = 0; $('p-reconnect').classList.add('hidden'); let tok = null; try { tok = localStorage.getItem(TOKEN_KEY); } catch (e) {} send({ t: 'hello', role: 'player', token: tok }); };
  ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } onMsg(m); };
  ws.onclose = e => { ws = null; if (e && e.code === 4001) { $('p-off-t').textContent = 'Ты открыл игру в другой вкладке.'; screen('scr-off'); return; } $('p-reconnect').classList.remove('hidden'); schedule(); };
}
function schedule() { setTimeout(connect, Math.min(5000, 500 * (++retry))); }

function onMsg(m) {
  if (m.t === 'code') {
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
  let done = 0; const tick = () => setLoad(++done / 5);
  setLoad(0.05, 'загружаем остров…');
  loadP = Promise.all([BR3.loadKit().then(x => (tick(), x)), BR3.loadGLB('island2.glb').then(x => (tick(), x)), BR3.loadGLB('island_kit.glb').then(x => (tick(), x)),
    BR3.loadJSON('island2.json').then(x => (tick(), x)), BR3.loadGLB('soldier.glb').then(x => (tick(), x))]).then(([kit, glb, kitg, js, sold]) => {
    const cv = $('p-cv');
    const R = BR3.makeRenderer(cv, { dpr: TOUCH ? 1.25 : 1.5 });
    if (TOUCH) R.shadowMap.enabled = false;
    R.toneMappingExposure = 0.95;
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x2a8fd0); scene.fog = new THREE.Fog(0x63b7e6, 120, 320);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 600);
    const L = BR3.lights(scene, 60); L.hemi.intensity = 0.6; L.sun.intensity = 1.2;
    hmap = { e: js.e, step: js.step, n: js.n, h: js.h };
    const tMat = BR3.zoneMat({ grid: false });
    glb.scene.traverse(o => { if (o.isMesh) { o.material = tMat; o.receiveShadow = true; } });
    scene.add(glb.scene);
    // реквізит острова (дерева, скелі, будинки) — інстансами, як у лобі
    const protos = {};
    kitg.scene.updateMatrixWorld(true);
    kitg.scene.traverse(o => {
      if (!o.isMesh) return; let n = o; while (n && !/^K_/.test(n.name)) n = n.parent; if (!n) return;
      const key = n.name.slice(2), local = new THREE.Matrix4().copy(n.matrixWorld).invert().multiply(o.matrixWorld);
      (protos[key] = protos[key] || []).push({ geo: o.geometry, mat: o.material, local });
    });
    const byProto = {}; for (const p of js.place) (byProto[p[0]] = byProto[p[0]] || []).push(p);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V3(), v = V3(), Y = V3(0, 1, 0);
    for (const key in byProto) {
      const parts = protos[key]; if (!parts) continue; const list = byProto[key];
      for (const part of parts) {
        const mat = part.mat; if (mat && 'roughness' in mat) { mat.roughness = Math.max(0.75, mat.roughness); mat.metalness = 0; }
        const im = new THREE.InstancedMesh(part.geo, mat, list.length);
        list.forEach((p, i) => { q.setFromAxisAngle(Y, p[4]); s.set(p[5], p[5], p[5]); v.set(p[1], p[2], p[3]); m4.compose(v, q, s).multiply(part.local); im.setMatrixAt(i, m4); });
        im.castShadow = !TOUCH; im.receiveShadow = true; scene.add(im);
      }
    }
    // вода
    const n = js.n, data = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) { const vv = Math.max(0, Math.min(255, Math.round(((js.h[i] / 100) + 20) / 40 * 255))); data[i * 4] = vv; data[i * 4 + 3] = 255; }
    const hTex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat); hTex.magFilter = THREE.LinearFilter; hTex.minFilter = THREE.LinearFilter; hTex.needsUpdate = true;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200, 1, 1), BR3.waterMat(hTex, js.e)); water.rotation.x = -Math.PI / 2; water.position.y = 0.05; scene.add(water);
    const wall = BR3.zoneWall(false); wall.visible = false; scene.add(wall);
    const clips = {}; sold.animations.forEach(a => clips[a.name] = a);
    const fx = new BR3.Fx(scene, ground);
    const labels = new BR3.Labels($('scr-game'));
    // кільце під ногами (свій — яскравіше)
    const ringGeo = new THREE.RingGeometry(0.7, 0.95, 32).rotateX(-Math.PI / 2);
    const nadeGeo = new THREE.SphereGeometry(0.16, 10, 8), nadeMat = new THREE.MeshLambertMaterial({ color: 0x3a4a2a });
    W = { R, scene, camera, L, protos, clips, sold, fx, labels, wall, ringGeo, nadeGeo, nadeMat, nades: [], fighters: [], crates: [], camPos: V3(), camLook: V3(), camInit: false };
    buildViewModel();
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
// гвинтівка від першої особи: проста «стилізована» модель із блоків у стилі острова
function buildViewModel() {
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  sc.add(new THREE.HemisphereLight(0xe6f0ff, 0x4a3a2a, 0.9)); const dl = new THREE.DirectionalLight(0xfff0d8, 1.1); dl.position.set(-1, 2, 1); sc.add(dl);
  const g = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: 0x23262e }), mid = new THREE.MeshLambertMaterial({ color: 0x3a3f4a }), wood = new THREE.MeshLambertMaterial({ color: 0x7a4a26 }), gold = new THREE.MeshLambertMaterial({ color: 0xe8b94a });
  const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b; };
  box(0.09, 0.11, 0.5, dark, 0, 0, 0);                    // корпус
  box(0.04, 0.04, 0.42, mid, 0, 0.02, -0.44);             // ствол
  box(0.05, 0.05, 0.06, gold, 0, 0.02, -0.66);            // дульне гальмо
  box(0.06, 0.16, 0.08, dark, 0, -0.12, -0.05);           // магазин
  box(0.07, 0.12, 0.07, wood, 0, -0.1, 0.17);             // руків'я
  box(0.08, 0.1, 0.22, wood, 0, -0.02, 0.33);             // приклад
  box(0.03, 0.05, 0.1, dark, 0, 0.08, -0.05);             // приціл
  box(0.1, 0.02, 0.3, gold, 0, -0.06, -0.2);              // золота смуга
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ color: 0xffd25a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  fl.position.set(0, 0.02, -0.72); fl.visible = false; g.add(fl);
  const li = new THREE.PointLight(0xffc860, 0, 3); li.position.set(0, 0.05, -0.7); g.add(li);
  sc.add(g);
  W.vmScene = sc; W.vmCam = cam; W.vm = g; W.vmFlash = fl; W.vmLight = li;
}
function soldierMat(col) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, skinning: true });
  m.userData.tint = { value: col.clone() };
  m.onBeforeCompile = sh => {
    sh.uniforms.uTint = m.userData.tint;
    sh.vertexShader = 'uniform vec3 uTint;\n' + sh.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.xyz = color.xyz;\n  if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = uTint;\n#endif');
  };
  m.customProgramCacheKey = () => 'br-soldier';
  return m;
}

// ── карта бою: бійці й ящики ──
let pendingMap = null, mapMsg = null;
function onMap(m) {
  mapMsg = m;
  if (nick && (phase === 'fight' || phase === 'end')) screen('scr-game');
  if (!W) { pendingMap = m; return; }
  // старих прибрати
  W.fighters.forEach(f => { W.scene.remove(f.obj); W.scene.remove(f.ring); });
  W.crates.forEach(o => W.scene.remove(o));
  W.fighters = []; W.crates = [];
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
  // ящики (з набору острова — T_crate)
  const parts = W.protos.T_crate || [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V3(), v = V3(), Y = V3(0, 1, 0);
  m.crates.forEach((c, i) => {
    const g = new THREE.Group();
    for (const part of parts) { const mesh = new THREE.Mesh(part.geo, part.mat); q.setFromAxisAngle(Y, c[3]); s.set(c[4], c[4], c[4]); v.set(c[0], c[1], c[2]); m4.compose(v, q, s).multiply(part.local); mesh.applyMatrix4(m4); mesh.castShadow = !TOUCH; g.add(mesh); }
    if (!parts.length) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.25 * c[4], 1.25 * c[4], 1.25 * c[4]), new THREE.MeshLambertMaterial({ color: 0xb07a3c })); b.position.set(c[0], c[1] + 0.62 * c[4], c[2]); g.add(b); }
    W.scene.add(g); W.crates.push(g);
  });
  W.camInit = false;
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
  // постріли й вибухи — одразу (трасери короткі, лерп їм не потрібен)
  for (const sh of m.s || []) {
    const f = W.fighters[sh[0]]; if (!f) continue;
    if (f.me && fpsOn()) { if (sh[4]) { W.fx.star(V3(sh[1], sh[2], sh[3])); hitMarker(shotHead); } continue; }
    const from = V3(f.x + Math.sin(f.yaw) * 0.95, f.y + 1.3, f.z + Math.cos(f.yaw) * 0.95), to = V3(sh[1], sh[2], sh[3]);
    W.fx.tracer(from, to); if (sh[4]) W.fx.star(to); else W.fx.hit(to, null);
    const d = myF() ? Math.hypot(myF().x - from.x, myF().z - from.z) : 20;
    if (d < 30) BR3.snd(f.me ? 'br-shot' : 'br-shot2', f.me ? 0.4 : Math.max(0.08, 0.3 - d / 120), 0.92 + Math.random() * 0.16, 35);
  }
  for (const e of m.e || []) {
    if (e[0] === 'x') { W.fx.boom(V3(e[1], e[2], e[3]), e[4] || 1); BR3.snd('br-boom', 0.7, 0.9 + Math.random() * 0.2, 60); }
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
  const C = 2 * Math.PI * 18;
  $('pl-zone-t').textContent = z[0]; $('pl-zone-l').textContent = z[1];
  const ring = $('pl-zone-ring'); ring.style.strokeDashoffset = (C * (1 - Math.max(0, Math.min(1, z[2])))).toFixed(1); ring.classList.toggle('hot', !!z[3]);
}
const KF_ICO = { boom: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="6"/><path d="M15 7l3-3M17 4h3v3"/></svg>', zone: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  head: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>', gun: '<svg viewBox="0 0 24 24"><path d="M3 10h13l3-2h2v4h-3l-2 2H9l-1 4H5l1-4H3z"/></svg>' };
const feed = [];
function addFeed(ai, bi, kind) {
  if (!W) return;
  const A = W.fighters[ai], B = W.fighters[bi]; if (!B) return;
  feed.unshift({ a: A ? A.nick : null, b: B.nick, kind, t: performance.now(), meA: A && A.me, meB: B.me }); feed.length = Math.min(feed.length, 6);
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
  el.innerHTML = win ? '<div class="p-end-k">ТЫ ПОБЕДИЛ!</div><div class="p-end-n">🏆 @' + esc(nick) + '</div>'
    : '<div class="p-end-k">ФИНАЛ ОКОНЧЕН</div><div class="p-end-n">' + (m.nick ? 'Победил @' + esc(m.nick) : 'Ничья') + '</div>';
  el.classList.remove('hidden'); el.classList.toggle('win', win);
}

// ── інтерполяція й рендер ──
function lerpAng(a, b, t) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
let lastT = performance.now();
// ══ FPS: погляд гравця (свій, миттєвий), передбачення власного руху, зброя в кадрі ══
const view = { yaw: Math.PI, pitch: 0, init: false, px: 0, py: 0, pz: 0, bob: 0, kick: 0, sway: 0, fireCd: 0, flash: 0, hitT: 0, headT: 0 };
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
    const an = ANIMS[B[6]] || 'Idle'; play(f, an, an === 'Death' || an === 'HitReact');
    f.mixer.update(dt);
    f.obj.position.set(f.x, f.y, f.z); f.obj.rotation.set(0, f.yaw, 0); f.obj.scale.set(1, f.cs, 1);
    f.ring.visible = f.alive && !f.me; f.ring.position.set(f.x, ground(f.x, f.z) + 0.08, f.z);
    f.obj.visible = !(f.me && f.alive && fpsOn());            // від першої особи себе не бачимо
  });
  const dead = new Set(b.cr || []); W.crates.forEach((g, i) => { g.visible = !dead.has(i); });
  const ns = b.n || [];
  while (W.nades.length < ns.length) { const mm = new THREE.Mesh(W.nadeGeo, W.nadeMat); W.scene.add(mm); W.nades.push(mm); }
  W.nades.forEach((mm, i) => { mm.visible = i < ns.length; if (i < ns.length) mm.position.set(ns[i][0], ns[i][1], ns[i][2]); });
  if (b.z) { BR3.ZU.uZone.value.set(b.z[0], b.z[1], b.z[2], 1); W.wall.visible = true; W.wall.position.set(b.z[0], -1, b.z[1]); W.wall.scale.set(b.z[2], 22, b.z[2]); }
  else { BR3.ZU.uZone.value.w = 0; W.wall.visible = false; }
  BR3.ZU.uTime.value += dt;
  W.fx.step(dt, W.camera);
  const me = myF();
  $('p-alive').textContent = aliveN;
  if (me) {
    $('p-hpfill').style.width = Math.max(0, me.hp) + '%'; $('p-hptext').textContent = Math.max(0, me.hp);
    $('p-hpfill').style.background = me.hp > 50 ? '#5dff7a' : me.hp > 25 ? '#ffd23f' : '#ff4b4b';
    $('p-kills').textContent = me.kills || 0;
    ammoHud(me, dt);
    $('p-spec').classList.toggle('hidden', me.alive || endShown);
    if (me.lastHp != null && me.hp < me.lastHp) { $('p-dmg').classList.remove('on'); void $('p-dmg').offsetWidth; $('p-dmg').classList.add('on'); }
    me.lastHp = me.hp;
  }
  rosterT -= dt; if (rosterT <= 0) { rosterT = 0.25; renderRoster(); }
  if (b.w >= 0 && !endShown) onEnd({ w: b.w, nick: W.fighters[b.w] && W.fighters[b.w].nick });
  if (fpsOn()) fpsStep(dt, me); else camera(dt, me);
  document.body.classList.toggle('fps', fpsOn());
  labels(me);
  render();
}
function canAct() { return !!(lastState && lastState.ph === 'fight'); }
function fpsOn() { const me = myF(); return !!(me && me.alive && phase === 'fight' && !endShown); }
function render() {
  W.R.autoClear = true; W.R.render(W.scene, W.camera);
  if (fpsOn() && W.vm) { W.R.autoClear = false; W.R.clearDepth(); W.R.render(W.vmScene, W.vmCam); W.R.autoClear = true; }
}
const MAG = 10, RELOAD_T = 1.8;
const ammo = { n: MAG, reload: 0, syncT: 0 };
function startReload() { if (ammo.reload > 0 || ammo.n >= MAG) return; ammo.reload = RELOAD_T; reloadReq = performance.now() + 300; BR3.snd('br-clink', 0.5, 1.0); }
let reloadReq = 0;
function ammoHud(me, dt) {
  if (ammo.reload > 0) { ammo.reload -= dt * (view.sp || 1); if (ammo.reload <= 0) { ammo.reload = 0; ammo.n = MAG; BR3.snd('br-clink', 0.5, 1.3); } }
  // звірка з сервером (раз на секунду, якщо розійшлись — довіряємо серверу)
  ammo.syncT -= dt;
  if (ammo.syncT <= 0 && me.srvAmmo != null && me.srvAmmo >= 0) { ammo.syncT = 1; if (!me.srvReload && ammo.reload <= 0 && Math.abs(me.srvAmmo - ammo.n) > 1) ammo.n = me.srvAmmo; }
  $('p-ammo-n').textContent = ammo.n;
  const el = $('p-ammo'); el.classList.toggle('rl', ammo.reload > 0); el.classList.toggle('low', ammo.n <= 3);
}
// передбачення: свій боєць рухається одразу від клавіш, сервер лише поправляє (без відчуття затримки)
function fpsStep(dt, me) {
  if (!view.init) { view.px = me.sx != null ? me.sx : me.x; view.pz = me.sz != null ? me.sz : me.z; view.py = me.y; view.yaw = me.yaw; view.init = true; }
  // до «БОЙ!» (інтро й відлік 3-2-1) — стоїмо: сервер ще не рухає бійця, інакше його «відкидало» назад
  const mv = canAct() ? moveVec() : { x: 0, z: 0, len: 0 }, sp = (crouching() ? 2.4 : 5.2) * (view.sp || 1);
  view.px += mv.x * sp * dt; view.pz += mv.z * sp * dt;
  const sx = me.sx != null ? me.sx : me.x, sz = me.sz != null ? me.sz : me.z, err = Math.hypot(sx - view.px, sz - view.pz);
  const kc = err > 3 ? 1 : Math.min(1, dt * (mv.len > 0.1 ? 3 : 6));
  view.px += (sx - view.px) * kc; view.pz += (sz - view.pz) * kc;
  view.py += ((ground(view.px, view.pz)) - view.py) * Math.min(1, dt * 12);
  // похитування при бігу, віддача, повернення прицілу
  view.eye = (view.eye || 1.62) + ((crouching() ? 1.05 : 1.62) - (view.eye || 1.62)) * Math.min(1, dt * 12);
  view.bob += dt * (mv.len > 0.1 ? 11 : 0); view.kick *= Math.exp(-dt * 10); view.flash = Math.max(0, view.flash - dt);
  const bobY = mv.len > 0.1 ? Math.sin(view.bob) * 0.045 : 0, bobX = mv.len > 0.1 ? Math.cos(view.bob * 0.5) * 0.03 : 0;
  const cam = W.camera;
  if (cam.fov !== 74) { cam.fov = 74; cam.near = 0.08; cam.updateProjectionMatrix(); }
  cam.position.set(view.px, view.py + view.eye + bobY, view.pz);
  const pitch = Math.max(-1.35, Math.min(1.35, view.pitch + view.kick * 0.6));
  const dx = Math.sin(view.yaw) * Math.cos(pitch), dz = Math.cos(view.yaw) * Math.cos(pitch), dy = Math.sin(pitch);
  cam.lookAt(cam.position.x + dx, cam.position.y + dy, cam.position.z + dz);
  // зброя: трохи гойдається, відскакує при пострілі, спалах на дулі
  if (W.vm) {
    W.vm.position.set(0.24 + bobX, -0.24 + bobY * 0.6 - view.kick * 0.02, -0.5 + view.kick * 0.09);
    W.vm.rotation.set(view.kick * 0.35, 0, 0);
    W.vmFlash.visible = view.flash > 0; W.vmFlash.rotation.z = Math.random() * 3;
    W.vmLight.intensity = view.flash > 0 ? 2.5 : 0;
  }
  // стрільба (локально — миттєвий відгук; сервер рахує влучання)
  view.fireCd -= dt * (view.sp || 1);
  if (!canAct()) view.fireCd = Math.max(view.fireCd, 0);
  if (canAct() && wantFire() && view.fireCd <= 0 && phase === 'fight' && ammo.reload <= 0 && ammo.n <= 0) startReload();
  if (canAct() && wantFire() && view.fireCd <= 0 && phase === 'fight' && ammo.reload <= 0 && ammo.n > 0) {
    view.fireCd = 0.14; ammo.n--; if (ammo.n <= 0) startReload(); view.kick = Math.min(0.12, view.kick + 0.035); view.flash = 0.05;
    view.pitch += 0.006 + Math.random() * 0.004; view.yaw += (Math.random() - 0.5) * 0.006;   // легка віддача
    BR3.snd('br-shot', 0.45, 0.95 + Math.random() * 0.1);
    const hit = pickTarget();
    const from = V3(view.px, view.py + view.eye - 0.17, view.pz), to = hit ? hit.p : from.clone().add(V3(dx, dy, dz).multiplyScalar(40));
    from.add(V3(-Math.cos(view.yaw) * 0.2, -0.15, Math.sin(view.yaw) * 0.2));   // з правого плеча (там гвинтівка)
    W.fx.tracer(from, to); if (!hit) W.fx.hit(to, null);
    shotTg = hit ? hit.i : -1; shotHead = hit ? hit.head : false; shotUntil = performance.now() + 140;
  }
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
  return { x: sy * f - cy * r, z: cy * f + sy * r, len: L };
}
function wantFire() { return (mouseDown && locked()) || fireTouch; }
function locked() { return document.pointerLockElement === cv || TOUCH; }
// після загибелі — камера над живими (як на стрімі)
let specIdx = -1;
function camera(dt, me) {
  let t = me;
  if (!me || !me.alive) {
    if (specIdx < 0 || !W.fighters[specIdx] || !W.fighters[specIdx].alive) specIdx = W.fighters.findIndex(f => f.alive);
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
function hitMarker(head) { const el = $('p-hitm'); el.classList.toggle('head', !!head); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); BR3.snd('br-hit', 0.35, head ? 1.4 : 1.1); }

// ══ керування ══
const keys = {};
const inp = { mx: 0, mz: 0, aim: 0, fire: false, nade: false };
let mouseDown = false, fireTouch = false;
addEventListener('keydown', e => {
  keys[e.code] = true; if (e.code === 'KeyG' || e.code === 'KeyQ') inp.nade = true;
  if (e.code === 'KeyR') startReload();
  if (e.code === 'ControlLeft' || e.code === 'ControlRight') e.preventDefault();   // Ctrl+W не має закрити вкладку посеред бою
  unlockAudio();
});
let crouchToggle = false;
function crouching() { return !!(keys.ControlLeft || keys.ControlRight || keys.KeyC || crouchToggle); }
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseDown = false; });
const cv = $('p-cv');
// миша: захоплення курсора (як у шутерах), рух — поворот погляду
cv.addEventListener('mousedown', e => {
  unlockAudio();
  if (!TOUCH && document.pointerLockElement !== cv && fpsOn()) { try { cv.requestPointerLock(); } catch (er) {} return; }
  if (e.button === 2) { inp.nade = true; e.preventDefault(); } else mouseDown = true;
});
addEventListener('mouseup', e => { if (e.button !== 2) mouseDown = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
let sens = 0.0022;
try { sens = parseFloat(localStorage.getItem('kp_play_sens')) || sens; } catch (e) {}
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== cv) return;
  const mx = Math.max(-150, Math.min(150, e.movementX || 0)), my = Math.max(-150, Math.min(150, e.movementY || 0));
  view.yaw -= mx * sens; view.pitch = Math.max(-1.35, Math.min(1.35, view.pitch - my * sens));
});
addEventListener('wheel', e => {   // колесо — чутливість миші
  if (document.pointerLockElement !== cv) return;
  sens = Math.max(0.0006, Math.min(0.008, sens * (e.deltaY < 0 ? 1.1 : 0.91)));
  try { localStorage.setItem('kp_play_sens', sens); } catch (er) {}
  const el = $('p-sens'); el.textContent = 'Чувствительность ' + (sens * 1000).toFixed(1); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
});
document.addEventListener('pointerlockchange', () => { document.body.classList.toggle('locked', document.pointerLockElement === cv); if (document.pointerLockElement !== cv) mouseDown = false; });
function unlockAudio() { try { if (window.KPS) KPS.ctx(); } catch (e) {} }
// тач: лівий стік — біг; права половина — тягни, щоб дивитись; кнопка вогню
const sticks = { l: { id: null, x: 0, y: 0, dx: 0, dy: 0 } };
let lookTouch = null;
const touchLayer = $('p-touch');
touchLayer.addEventListener('touchstart', e => {
  unlockAudio();
  for (const t of e.changedTouches) {
    const id = t.target && t.target.id;
    if (id === 'p-nade' || id === 'p-fire' || id === 'p-crouch' || id === 'p-reloadb') continue;
    if (t.clientX < innerWidth / 2) {
      const S = sticks.l; if (S.id !== null) continue;
      S.id = t.identifier; S.x = t.clientX; S.y = t.clientY; S.dx = S.dy = 0;
      const el = $('p-stick-l'); el.style.left = t.clientX + 'px'; el.style.top = t.clientY + 'px'; el.classList.add('on'); el.firstChild.style.transform = '';
    } else if (!lookTouch) lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
  }
  e.preventDefault();
}, { passive: false });
touchLayer.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) {
    const S = sticks.l;
    if (S.id === t.identifier) {
      let dx = t.clientX - S.x, dy = t.clientY - S.y; const L = Math.hypot(dx, dy), R = 55; if (L > R) { dx *= R / L; dy *= R / L; }
      S.dx = dx / R; S.dy = dy / R; $('p-stick-l').firstChild.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    } else if (lookTouch && lookTouch.id === t.identifier) {
      view.yaw -= (t.clientX - lookTouch.x) * 0.006; view.pitch = Math.max(-1.35, Math.min(1.35, view.pitch - (t.clientY - lookTouch.y) * 0.005));
      lookTouch.x = t.clientX; lookTouch.y = t.clientY;
    }
  }
  e.preventDefault();
}, { passive: false });
function endTouch(e) {
  for (const t of e.changedTouches) {
    if (sticks.l.id === t.identifier) { sticks.l.id = null; sticks.l.dx = sticks.l.dy = 0; $('p-stick-l').classList.remove('on'); }
    if (lookTouch && lookTouch.id === t.identifier) lookTouch = null;
  }
}
touchLayer.addEventListener('touchend', endTouch); touchLayer.addEventListener('touchcancel', endTouch);
$('p-nade').addEventListener('touchstart', e => { inp.nade = true; e.preventDefault(); e.stopPropagation(); }, { passive: false });
$('p-nade').addEventListener('click', () => { inp.nade = true; });
$('p-crouch').addEventListener('touchstart', e => { crouchToggle = !crouchToggle; $('p-crouch').classList.toggle('on', crouchToggle); e.preventDefault(); e.stopPropagation(); }, { passive: false });
$('p-reloadb').addEventListener('touchstart', e => { startReload(); e.preventDefault(); e.stopPropagation(); }, { passive: false });
$('p-fire').addEventListener('touchstart', e => { fireTouch = true; e.preventDefault(); e.stopPropagation(); }, { passive: false });
$('p-fire').addEventListener('touchend', e => { fireTouch = false; e.preventDefault(); }, { passive: false });
if (TOUCH) document.body.classList.add('touch');
$('p-lock').addEventListener('click', () => { if (!TOUCH) { try { cv.requestPointerLock(); } catch (e) {} } });

// input на сервер 20 разів/с
setInterval(() => {
  const me = myF(); if (!me || !W || phase !== 'fight') return;
  const mv = fpsOn() && canAct() ? moveVec() : { x: 0, z: 0 };
  inp.mx = mv.x; inp.mz = mv.z; inp.aim = view.yaw;
  inp.fire = wantFire() && me.alive && fpsOn();
  const tg = performance.now() < shotUntil ? shotTg : -1;
  send({ t: 'input', mx: inp.mx, mz: inp.mz, aim: inp.aim, pitch: view.pitch, fire: inp.fire && ammo.reload <= 0, nade: inp.nade, tg, head: tg >= 0 && shotHead,
    cr: crouching() && fpsOn(), rl: performance.now() < reloadReq });
  inp.nade = false;
}, 50);

window.__pl = { get W() { return W; }, get me() { return myF(); }, view };   // для перевірок
// старт
if (!ROOM) { $('p-off-t').textContent = 'Открой ссылку из чата стримера — в ней указан канал.'; screen('scr-off'); }
else connect();
})();
