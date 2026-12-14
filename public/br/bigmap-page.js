/* Сторінка /bigmap.html: перегляд великої карти на рушії Батл Рояля (лише локально). ?three=next — на новій версії three.js */
'use strict';
const cv = document.createElement('canvas'); document.body.prepend(cv);
const R = BR3.makeRenderer(cv, { dpr: 1.25 }); R.shadowMap.enabled = true;   // у грі тіней немає; тут — лише кнопкою, для порівняння
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 4000);
const L = BR3.lights(scene, 700, 4096);
function size() { R.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', size); size();

Promise.all([BR3.loadGLB('bigmap.glb'), BR3.loadJSON('bigmap.json'), BR3.loadGLB('bigmap_kit.glb'), BR3.loadGLB('bigmap_ext.glb'), BR3.loadGLB('island_kit.glb'), BR3.loadGLB('island_kitph.glb'), BR3.loadGLB('soldier3.glb')])
  .then(([glb, js, k1, k2, k3, k4, sold]) => BR3.loadTex().then(() => ({ glb, js, kits: [k1, k2, k3, k4], sold })))
  .then(start).catch(e => { document.getElementById('load').textContent = 'Помилка: ' + e; console.error(e); });

function start(D) {
  const I = BR3.buildIsland(scene, D, { sun: L.sun, chunk: 96, farSmall: 150, fogNear: 500, fogFar: 1500, grid: true, batch: BR3.NEXT && !/[?&]batch=0/.test(location.search) && R.extensions.has('WEBGL_multi_draw') });
  BR3.ZU.uGridW.value = 0.45;
  document.getElementById('load').remove(); document.getElementById('hud').hidden = false;
  // ── камера: орбіта навколо цілі ──
  const tgt = new THREE.Vector3(0, 10, 0); let yaw = 0.6, pitch = 0.9, dist = 1250;
  const views = { over: [0, 0, 0.6, 1.05, 1250], low: [130, -70, 0.9, 0.18, 120] };
  const go = (x, z, yw, pt, ds) => { tgt.set(x, I.ground(x, z) + 2, z); yaw = yw; pitch = pt; dist = ds; };
  // замір із консолі: __bench() — три сталі ракурси, час кадру без rAF (працює й у фоновій вкладці).
  // cpu — скільки JS віддає кадр відеокарті, full — разом із роботою відеокарти (gl.finish)
  const bench = (n = 120, shadows = true) => {
    const gl = R.getContext(), out = { three: THREE.REVISION, batched: I.props.filter(o => o.isBatchedMesh).length, objects: I.props.length, px: [cv.width, cv.height] };
    if (L.sun.castShadow !== shadows) shB.click();
    out.shadows = L.sun.castShadow;
    for (const [k, x, z, yw, pt, ds] of [['low', 130, -70, 0.9, 0.18, 120], ['mid', 0, 0, 0.6, 0.7, 380], ['town', -150, 120, 2.2, 0.35, 90], ['all', 0, 0, 0.6, 1.05, 1250]]) {
      const ty = I.ground(x, z) + 2;
      cam.position.set(x + Math.sin(yw) * Math.cos(pt) * ds, ty + Math.sin(pt) * ds, z + Math.cos(yw) * Math.cos(pt) * ds); cam.lookAt(x, ty, z);
      scene.fog.near = Math.max(350, ds * 1.1); scene.fog.far = scene.fog.near + 1100; BR3.ZU.uWFar.value.set(scene.fog.near * 0.8, scene.fog.far);
      BR3.focusSun(L.sun, x, z, Math.max(60, Math.min(600, ds * 0.7)));
      I.step(0.016, cam);
      for (let i = 0; i < 20; i++) R.render(scene, cam); gl.finish();
      let t = performance.now(); for (let i = 0; i < n; i++) R.render(scene, cam); const cpu = (performance.now() - t) / n; gl.finish();
      t = performance.now(); for (let i = 0; i < n; i++) { R.render(scene, cam); gl.finish(); } const full = (performance.now() - t) / n;
      out[k] = { cpu: +cpu.toFixed(2), full: +full.toFixed(2), calls: R.info.render.calls, tris: R.info.render.triangles };
    }
    return out;
  };
  window.__bench = bench;
  // ?bench=1 — замір одразу після завантаження, результат на екрані (щоб відкрити сторінку з телефона й прочитати цифри)
  if (/[?&]bench=1/.test(location.search)) setTimeout(() => {
    const a = bench(60, true), b = bench(60, false), row = (t, r) => t + ': ' + ['low', 'mid', 'town', 'all'].map(k => r[k].full.toFixed(1)).join(' / ');
    const d = document.createElement('pre'); d.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;margin:0;padding:10px;background:rgba(0,0,0,.85);color:#fff;font:14px/1.5 ui-monospace,monospace;white-space:pre-wrap;z-index:9';
    d.textContent = 'three r' + a.three + (a.batched ? ' + batch' : '') + ' · ' + a.px.join('×') + '\nмс на кадр: низько / середній / село / вся карта\n' + row('з тінями ', a) + '\n' + row('без тіней', b);
    document.body.appendChild(d);
  }, 2500);
  const poi = document.getElementById('poi'), labels = [];
  for (const [n, x, y, z] of (D.js.poi.names || [])) {
    const b = document.createElement('button'); b.textContent = n; b.onclick = () => go(x, z, yaw, 0.55, 190); poi.appendChild(b);
    const l = document.createElement('div'); l.className = 'lbl'; l.textContent = n; document.body.appendChild(l); labels.push({ l, p: new THREE.Vector3(x, y + 18, z) });
  }
  document.querySelectorAll('[data-v]').forEach(b => b.onclick = () => go(...views[b.dataset.v]));
  const shB = document.getElementById('shadows');
  shB.onclick = () => { L.sun.castShadow = !L.sun.castShadow; shB.textContent = 'Тіні: ' + (L.sun.castShadow ? 'так' : 'ні'); scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); };
  let drag = 0, px = 0, py = 0; const keys = {};
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => { drag = e.button === 2 ? 2 : 1; px = e.clientX; py = e.clientY; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointerup', () => drag = 0);
  cv.addEventListener('pointermove', e => {
    if (!drag) return; const dx = e.clientX - px, dy = e.clientY - py; px = e.clientX; py = e.clientY;
    if (drag === 1) { yaw -= dx * 0.005; pitch = Math.max(P ? -0.35 : 0.03, Math.min(1.5, pitch + dy * 0.004)); }
    else { const k = dist * 0.0016; tgt.x -= (Math.cos(yaw) * dx + Math.sin(yaw) * dy) * k; tgt.z -= (-Math.sin(yaw) * dx + Math.cos(yaw) * dy) * k; tgt.y = I.ground(tgt.x, tgt.z) + 2; }
  });
  cv.addEventListener('wheel', e => { dist = Math.max(P ? 2.5 : 6, Math.min(1800, dist * (e.deltaY > 0 ? 1.12 : 0.89))); }, { passive: true });
  addEventListener('keydown', e => { keys[e.code] = 1; if (e.code === 'Space') e.preventDefault(); }); addEventListener('keyup', e => keys[e.code] = 0);
  // ── боєць (soldier3.glb) і загін: біг по карті від третьої особи ──
  const clips = {}; D.sold.animations.forEach(a => clips[a.name] = a);
  const sMat = col => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, skinning: true }); m.userData.tint = { value: new THREE.Color(col) };
    m.onBeforeCompile = sh => { sh.uniforms.uTint = m.userData.tint; sh.vertexShader = 'uniform vec3 uTint;\n' + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.xyz = color.xyz;\n  if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = uTint;\n#endif'); };
    m.customProgramCacheKey = () => 'bm-soldier'; return m;
  };
  // прохідність: дороги й тротуари — опора, будинки/паркани — з їхньої геометрії, круті схили не пускають; стовбури й стовпи — коробки
  const WK = new BR3.Walk(I, { solid: true, slope: 1.1 }), boxes = [];
  for (const p of I.place) if (WK.kind(p[0]) === 'tree') boxes.push({ x: p[1], z: p[3], w: 0.7, d: 0.7, h: p[2] + 40 });
  const mkSold = (col, x, z) => {
    const o = THREE.SkeletonUtils.clone(D.sold.scene), mat = sMat(col); mat.map = BR3.soldMap(D.sold);
    o.traverse(n => { if (n.isMesh) { n.material = mat; n.castShadow = true; n.frustumCulled = false; } });
    scene.add(o); const gy = WK.floor(x, z);
    return { o, mixer: new THREE.AnimationMixer(o), act: null, name: '', x, z, y: gy, ys: gy, yaw: 0, st: { x, z, gy, jy: 0, jvy: 0 } };
  };
  // крок бійця: бажана точка → Walk.move (стіни, уступи, схили) → стрибок/падіння → згладжена висота
  const walkTo = (q, nx, nz, dt, jump) => {
    const st = q.st, ox = st.x, oz = st.z;
    if (jump && !(st.jy > 0)) st.jvy = 5.6;
    WK.move(st, nx, nz, boxes); q.ys += st.shift;
    if (st.jvy || st.jy > 0) { st.jy += st.jvy * dt; st.jvy -= 16 * dt; if (st.jy <= 0) { st.jy = 0; st.jvy = 0; } }
    q.ys += (st.gy - q.ys) * Math.min(1, dt * 16);
    q.x = st.x; q.z = st.z; q.y = q.ys + st.jy;
    return Math.hypot(st.x - ox, st.z - oz) / Math.max(dt, 1e-4);
  };
  const play = (s, n, ts) => {
    if (s.name !== n) { const a = s.mixer.clipAction(clips[n]); a.reset().play(); if (s.act) a.crossFadeFrom(s.act, 0.18, false); s.act = a; s.name = n; }
    s.act.timeScale = ts || 1;
  };
  const turn = (a, b, k) => { let d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * Math.min(1, k); };
  let P = null; const squad = [], SLOTS = [[-2.2, -2.6], [2.2, -2.6], [-1.2, -5.2], [1.4, -5.4]], COLS = ['#2f9e44', '#1c7ed6', '#e8590c', '#ae3ec9', '#f2c200'];
  const soldB = document.getElementById('sold');
  soldB.onclick = () => {
    if (P) { for (const s of [P, ...squad]) scene.remove(s.o); P = null; squad.length = 0; soldB.textContent = 'Боєць'; go(tgt.x, tgt.z, yaw, 0.5, 160); return; }
    let x = tgt.x, z = tgt.z; if (dist > 300) { const n0 = (D.js.poi.names || [])[0]; if (n0) { x = n0[1] + 20; z = n0[3] + 20; } }
    P = mkSold(COLS[0], x, z); SLOTS.forEach((sl, i) => squad.push(mkSold(COLS[i + 1], x + sl[0], z + sl[1])));
    yaw = 0.0; pitch = 0.32; dist = 7.5; soldB.textContent = 'Боєць: вийти';
  };
  const stepSold = (dt, fx, fz) => {
    let mx = 0, mz = 0;
    if (keys.KeyW) { mx += fx; mz += fz; } if (keys.KeyS) { mx -= fx; mz -= fz; } if (keys.KeyA) { mx += fz; mz -= fx; } if (keys.KeyD) { mx -= fz; mz += fx; }
    const m = Math.hypot(mx, mz), aim = !!keys.KeyF, wet = WK.depth(P.x, P.z, P.st.gy) > 0.35;
    const spd = (aim ? 3.2 : keys.ShiftLeft || keys.ShiftRight ? 6.6 : 4.6) * (wet ? 0.55 : 1);
    const v = walkTo(P, P.x + (m > 0 ? mx / m * spd * dt : 0), P.z + (m > 0 ? mz / m * spd * dt : 0), dt, keys.Space);
    P.yaw = turn(P.yaw, aim ? Math.atan2(fx, fz) : m > 0 ? Math.atan2(mx, mz) : P.yaw, dt * 10);
    const run = m > 0 && v > 0.8;
    play(P, run ? (aim ? 'Run_Shoot' : 'Run_Gun') : (aim ? 'Idle_Shoot' : 'Idle'), run ? Math.max(0.6, v / 4.6) : 1);
    const c = Math.cos(P.yaw), s = Math.sin(P.yaw);
    squad.forEach((q, i) => {
      const [ox, oz] = SLOTS[i], gx = P.x + ox * c + oz * s, gz = P.z - ox * s + oz * c, dx = gx - q.x, dz = gz - q.z, d = Math.hypot(dx, dz);
      const want = d < 0.35 ? 0 : Math.min(7.2, d * 2.2 + (m > 0 ? spd * 0.6 : 0));
      let vq = 0;
      if (want > 0.6) { vq = walkTo(q, q.x + dx / d * want * dt, q.z + dz / d * want * dt, dt, false); q.yaw = turn(q.yaw, Math.atan2(dx, dz), dt * 8); }
      else { walkTo(q, q.x, q.z, dt, false); q.yaw = turn(q.yaw, P.yaw, dt * 4); }
      q.moving = vq > 0.8;
      if (d > 40) { q.st.x = gx; q.st.z = gz; q.st.gy = q.ys = WK.floor(gx, gz); q.st.jy = 0; }   // відстав надто далеко (застряг за будинком) — наздоганяє
      play(q, q.moving ? 'Run_Gun' : (aim ? 'Idle_Shoot' : 'Idle'), q.moving ? Math.max(0.6, vq / 4.6) : 1);
    });
    for (const q of [P, ...squad]) { q.o.position.set(q.x, q.y, q.z); q.o.rotation.y = q.yaw; q.mixer.update(dt); }
    tgt.set(P.x, P.y + 1.55, P.z);
  };
  // ── сітка A1…J10 і розмір однієї клітинки ──
  const CELL = I.cell, HALF = I.half, cellLbl = []; let gridOn = false;
  for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) {
    const x = -HALF + (c + 0.5) * CELL, z = -HALF + (r + 0.5) * CELL, l = document.createElement('div');
    l.className = 'lbl cl'; l.textContent = 'ABCDEFGHIJ'[c] + (r + 1); l.style.display = 'none'; document.body.appendChild(l);
    cellLbl.push({ l, p: new THREE.Vector3(x, Math.max(I.ground(x, z), 0) + 4, z) });
  }
  const gridB = document.getElementById('grid'), cellInfo = document.getElementById('cellinfo');
  const setGrid = on => { gridOn = on; BR3.ZU.uGrid.value = on ? 1 : 0; gridB.textContent = 'Сітка: ' + (on ? 'так' : 'ні'); if (!on) { BR3.ZU.uHover.value.set(-9, -9); cellInfo.hidden = true; } };
  gridB.onclick = () => setGrid(!gridOn);
  document.getElementById('cellb').onclick = () => {
    const c = Math.max(0, Math.min(9, Math.floor((tgt.x + HALF) / CELL))), r = Math.max(0, Math.min(9, Math.floor((tgt.z + HALF) / CELL)));
    setGrid(true); BR3.ZU.uHover.value.set(c, r);
    go(-HALF + (c + 0.5) * CELL, -HALF + (r + 0.5) * CELL, 0, 1.3, CELL * 2.3);
    cellInfo.hidden = false;
    cellInfo.textContent = `Клітинка ${'ABCDEFGHIJ'[c]}${r + 1}: ${CELL.toFixed(0)}×${CELL.toFixed(0)} м. Перебігти: ≈${(CELL / 4.6).toFixed(0)} с бігом, ≈${(CELL / 6.6).toFixed(0)} с спринтом. На старому острові клітинка 16 м — ця у ${(CELL / 16).toFixed(1)} раза ширша.`;
  };
  // ── цикл ──
  const st = document.getElementById('stats'); let last = performance.now(), fpsT = 0, frames = 0, fps = 0;
  const v3 = new THREE.Vector3();
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    BR3.ZU.uTime.value += dt;
    const sp = dist * 0.9 * dt, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (P) stepSold(dt, fx, fz);
    else {
      if (keys.KeyW) { tgt.x += fx * sp; tgt.z += fz * sp; } if (keys.KeyS) { tgt.x -= fx * sp; tgt.z -= fz * sp; }
      if (keys.KeyA) { tgt.x += fz * sp; tgt.z -= fx * sp; } if (keys.KeyD) { tgt.x -= fz * sp; tgt.z += fx * sp; }
      if (keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD) tgt.y = I.ground(tgt.x, tgt.z) + 2;
    }
    cam.position.set(tgt.x + Math.sin(yaw) * Math.cos(pitch) * dist, tgt.y + Math.sin(pitch) * dist, tgt.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    const gy = I.ground(cam.position.x, cam.position.z) + 1.7; if (cam.position.y < gy) cam.position.y = gy;
    cam.lookAt(tgt);
    // туман і далека вода — від висоти камери: згори видно весь острів, знизу — як у грі
    scene.fog.near = Math.max(350, dist * 1.1); scene.fog.far = scene.fog.near + 1100; BR3.ZU.uWFar.value.set(scene.fog.near * 0.8, scene.fog.far);
    BR3.focusSun(L.sun, tgt.x, tgt.z, Math.max(60, Math.min(600, dist * 0.7)));
    I.step(dt, cam);
    R.render(scene, cam);
    for (const o of labels) { v3.copy(o.p).project(cam); const vis = v3.z < 1 && Math.abs(v3.x) < 1.1 && Math.abs(v3.y) < 1.1 && dist > 250; o.l.style.display = vis ? '' : 'none'; if (vis) { o.l.style.left = (v3.x + 1) / 2 * innerWidth + 'px'; o.l.style.top = (1 - v3.y) / 2 * innerHeight + 'px'; } }
    for (const o of cellLbl) { const vis = gridOn && dist > 60 && v3.copy(o.p).project(cam).z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05; o.l.style.display = vis ? '' : 'none'; if (vis) { o.l.style.left = (v3.x + 1) / 2 * innerWidth + 'px'; o.l.style.top = (1 - v3.y) / 2 * innerHeight + 'px'; } }
    frames++; fpsT += dt;
    if (fpsT > 0.5) { fps = frames / fpsT; frames = 0; fpsT = 0; const inf = R.info.render; st.textContent = `FPS ${fps.toFixed(0)}\nвиклики ${inf.calls}  трикутн. ${(inf.triangles / 1e6).toFixed(2)} млн`; }
  })(performance.now());
  window.__bm = { I, cam, R, go, keys, sold: () => P, squad, WK };
}
