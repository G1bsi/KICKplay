/* ══════════════════════════════════════════════════════════════
   run-view.js — «Забег»: 3D-сцена (яскрава смуга перешкод над басейном) і натовп бігунів.
   Спільна для сторінки гравця (/play, /run) і панелі стрімера.
   - Небо й відбиття — HDRI Poly Haven (kloofendal 48d, CC0), перетворене в Blender на sky.jpg.
   - Платформи — м'які мати: верх із гумових плит (rubber_tiles), боки з пінопласту (polystyrene), обидві — Poly Haven, CC0.
   - Бігун — «Animated Platformer Character» Quaternius (Poly Pizza, CC0), підготовлений у Blender (models/run/runner.glb).
     Анімації запікаються при завантаженні в текстуру (кадр × вершина), і весь натовп — один InstancedMesh:
     сотня бігунів малюється одним викликом, а кожен має свій кадр анімації. Синє «тіло» фарбується в колір гравця.
   Геометрія рівня процедурна (рівні щоразу інші з seed), тож форми — тут, а текстури й моделі — з файлів.
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
const C = RUN, TAU = Math.PI * 2;
const col = h => new THREE.Color(h);
const lin = h => new THREE.Color(h).convertSRGBToLinear();   // кольори матеріалів задаємо в sRGB (як у дизайні), рендер — лінійний
const FOG = col('#bcd0ea');
const ASSET = '/assets/', V_ = '?v=20261215a';
const SUN_DIR = new THREE.Vector3(-0.55, 0.73, -0.4).normalize();   // збігається з сонцем на sky.jpg (небо повернуте на 180°)

// ── текстури (спільні для всіх сцен) ──
const TL = new THREE.TextureLoader();
const TEX = {};
function tex(name, rep) {
  if (!TEX[name]) { const t = TL.load(ASSET + 'img/run/' + name + V_); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; TEX[name] = t; }
  return TEX[name];
}
function canvasTex(w, h, draw, srgb) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb !== false) t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; }
const stripeTex = (a, b, n) => { const t = canvasTex(128, 16, (x, w, h) => { for (let i = 0; i < n; i++) { x.fillStyle = i & 1 ? b : a; x.fillRect(i * w / n, 0, w / n + 1, h); } }); t.wrapS = THREE.RepeatWrapping; return t; };
const bandTex = (a, b, n) => { const t = canvasTex(16, 128, (x, w, h) => { for (let i = 0; i < n; i++) { x.fillStyle = i & 1 ? b : a; x.fillRect(0, i * h / n, w, h / n + 1); } }); t.wrapT = THREE.RepeatWrapping; return t; };   // кільця вздовж циліндра
const sectorTex = (cols, n) => canvasTex(256, 256, (x) => { for (let i = 0; i < n; i++) { x.fillStyle = cols[i % cols.length]; x.beginPath(); x.moveTo(128, 128); x.arc(128, 128, 129, i / n * TAU, (i + 1) / n * TAU); x.fill(); } x.fillStyle = '#ffffff'; x.beginPath(); x.arc(128, 128, 20, 0, TAU); x.fill(); });
const ballTex = (cols) => canvasTex(512, 256, (x, w, h) => { const n = cols.length * 2; for (let i = 0; i < n; i++) { x.fillStyle = cols[i % cols.length]; x.fillRect(i * w / n, 0, w / n + 1, h); } x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, 14); x.fillRect(0, h - 14, w, 14); });
const checkTex = () => canvasTex(256, 64, (x) => { for (let j = 0; j < 4; j++) for (let i = 0; i < 16; i++) { x.fillStyle = (i + j) & 1 ? '#1b1530' : '#ffffff'; x.fillRect(i * 16, j * 16, 16, 16); } });
const blobTex = () => canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(20,20,50,0.5)'); g.addColorStop(0.6, 'rgba(20,20,50,0.26)'); g.addColorStop(1, 'rgba(20,20,50,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }, false);

// кольори верху платформ (як м'які мати на дитячому майданчику)
const TOP = { ice: '#4fc3ff', start: '#a67bff', check: '#36d97a', move: '#ffcc33', push: '#ff4f7b', post: '#7b5cff', tile: null };
const TILE = ['#ff6fb5', '#4fc3ff', '#ffcc33', '#9b7bff', '#36d97a'];
const SIDE = '#fbf7ff';

// ── море-басейн ──
function waterMat() {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uSun: { value: SUN_DIR }, uFog: { value: FOG } },
    vertexShader: 'uniform float uT; varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); w.y += sin(w.x*0.21+uT*1.1)*0.1 + sin(w.z*0.17-uT*0.8)*0.1; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: [
      'uniform float uT; uniform vec3 uSun, uFog; varying vec3 vW;',
      'void main(){',
      '  vec2 q = vW.xz; float a = sin(q.x*0.9+uT*1.7)*0.5 + sin(q.y*1.1-uT*1.3)*0.5 + sin((q.x+q.y)*0.53+uT)*0.7;',
      '  vec3 n = normalize(vec3(cos(q.x*0.9+uT*1.7)*0.08 + cos((q.x+q.y)*0.53+uT)*0.07, 1.0, cos(q.y*1.1-uT*1.3)*0.08));',
      '  vec3 v = normalize(cameraPosition - vW); float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);',
      '  vec3 deep = vec3(0.02, 0.36, 0.62), shal = vec3(0.12, 0.72, 0.86);',
      '  vec3 c = mix(deep, shal, 0.45 + a * 0.1); c = mix(c, vec3(0.72, 0.84, 0.96), fr * 0.8);',
      '  float cau = smoothstep(0.75, 1.0, sin(q.x*2.3+uT*1.9+sin(q.y*1.7)) * sin(q.y*2.1-uT*1.4+sin(q.x*1.3)));',
      '  c += vec3(0.25, 0.35, 0.35) * cau * 0.35;',
      '  float s = pow(max(dot(reflect(-v, n), uSun), 0.0), 140.0); c += vec3(1.0, 0.95, 0.85) * s * 1.4;',
      '  float d = length(cameraPosition.xz - vW.xz); c = mix(c, uFog, clamp((d - 80.0) / 300.0, 0.0, 1.0));',
      '  gl_FragColor = vec4(c, 1.0);',
      '}'].join('\n'),
  });
}

// ══ БІГУН: запікання анімацій у текстуру ══
// стани з run-core (ST): IDLE 0, RUN 1, AIR 2, SLIDE 3, STUN 4 → кліп і швидкість
const CLIPS = [['Idle', 18, 1], ['Run', 16, 1.25], ['Jump_Idle', 8, 1], ['Duck', 10, 1], ['HitReact', 10, 1.4], ['Wave', 18, 1]];
const MATC = { Main: null, Main_Light: '#f2c48d', Main2: '#ffe9c9', EyeColor: '#1a1030', White: '#ffffff', Black: '#14101c' };
let RUNNER = null, RUNNER_P = null;
function loadRunner() {
  if (RUNNER_P) return RUNNER_P;
  RUNNER_P = new Promise((ok) => {
    if (!THREE.GLTFLoader) { ok(null); return; }
    new THREE.GLTFLoader().load(ASSET + 'models/run/runner.glb' + V_, g => { try { RUNNER = bake(g); } catch (e) { console.warn('runner bake', e); } ok(RUNNER); }, undefined, () => ok(null));
  });
  return RUNNER_P;
}
function bake(g) {
  const root = g.scene, meshes = [];
  root.updateMatrixWorld(true);
  root.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
  // спільна геометрія: індекси, id вершини, колір (пурпуровий 1,0,1 = колір гравця)
  let nv = 0, ni = 0; for (const m of meshes) { nv += m.geometry.attributes.position.count; ni += m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count; }
  const vid = new Float32Array(nv), clr = new Float32Array(nv * 3), idx = new Uint32Array(ni), pos0 = new Float32Array(nv * 3);
  let ov = 0, oi = 0; const parts = [];
  for (const m of meshes) {
    const G = m.geometry, n = G.attributes.position.count, nm = (m.material && m.material.name) || '';
    const key = Object.keys(MATC).find(k => nm === k) || (/Main_Light/.test(nm) ? 'Main_Light' : /Main2/.test(nm) ? 'Main2' : /Eye/.test(nm) ? 'EyeColor' : /White/.test(nm) ? 'White' : /Black/.test(nm) ? 'Black' : 'Main');
    const c = MATC[key] ? col(MATC[key]).convertSRGBToLinear() : { r: 1, g: 0, b: 1 };
    for (let i = 0; i < n; i++) { vid[ov + i] = ov + i; clr.set([c.r, c.g, c.b], (ov + i) * 3); }
    if (G.index) for (let i = 0; i < G.index.count; i++) idx[oi + i] = G.index.getX(i) + ov; else for (let i = 0; i < n; i++) idx[oi + i] = ov + i;
    parts.push({ m, o: ov, n }); ov += n; oi += G.index ? G.index.count : n;
  }
  // кадри: позиції в просторі сцени, потім масштаб до росту ~1.3 і ноги на y = 0
  const mixer = new THREE.AnimationMixer(root), rows = [], meta = {};
  const v = new THREE.Vector3();
  const sample = () => { root.updateMatrixWorld(true); const out = new Float32Array(nv * 3); for (const p of parts) { p.m.skeleton.update(); for (let i = 0; i < p.n; i++) { v.fromBufferAttribute(p.m.geometry.attributes.position, i); p.m.boneTransform(i, v); v.applyMatrix4(p.m.matrixWorld); out[(p.o + i) * 3] = v.x; out[(p.o + i) * 3 + 1] = v.y; out[(p.o + i) * 3 + 2] = v.z; } } return out; };
  for (const [name, F] of CLIPS) {
    const clip = g.animations.find(a => a.name.split('|').pop() === name); if (!clip) continue;
    mixer.stopAllAction(); const act = mixer.clipAction(clip); act.reset().play();
    meta[name] = { row: rows.length, n: F, dur: clip.duration };
    for (let f = 0; f < F; f++) { mixer.setTime(clip.duration * f / F); rows.push(sample()); }
    act.stop();
  }
  if (!rows.length) return null;
  // масштаб і зсув — за кадром Idle 0
  let minY = 1e9, maxY = -1e9; const r0 = rows[meta.Idle ? meta.Idle.row : 0];
  for (let i = 0; i < nv; i++) { minY = Math.min(minY, r0[i * 3 + 1]); maxY = Math.max(maxY, r0[i * 3 + 1]); }
  const S = 1.32 / (maxY - minY);
  // нормалі кожного кадру — з трикутників (спільний індекс)
  const W = nv, H = rows.length, P = new Float32Array(W * H * 4), N = new Float32Array(W * H * 4), nrm = new Float32Array(nv * 3);
  for (let r = 0; r < H; r++) {
    const a = rows[r]; for (let i = 0; i < nv; i++) { a[i * 3] *= S; a[i * 3 + 1] = (a[i * 3 + 1] - minY) * S; a[i * 3 + 2] *= S; }
    nrm.fill(0);
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
      const ux = a[i1] - a[i0], uy = a[i1 + 1] - a[i0 + 1], uz = a[i1 + 2] - a[i0 + 2], wx = a[i2] - a[i0], wy = a[i2 + 1] - a[i0 + 1], wz = a[i2 + 2] - a[i0 + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      for (const k of [i0, i1, i2]) { nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz; }
    }
    for (let i = 0; i < nv; i++) {
      const o = (r * W + i) * 4, l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
      P[o] = a[i * 3]; P[o + 1] = a[i * 3 + 1]; P[o + 2] = a[i * 3 + 2]; P[o + 3] = 1;
      N[o] = nrm[i * 3] / l; N[o + 1] = nrm[i * 3 + 1] / l; N[o + 2] = nrm[i * 3 + 2] / l; N[o + 3] = 0;
    }
    if (r === (meta.Idle ? meta.Idle.row : 0)) pos0.set(a);
  }
  const dt = (arr) => { const t = new THREE.DataTexture(arr, W, H, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos0, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(clr, 3));
  geo.setAttribute('vid', new THREE.BufferAttribute(vid, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0), 1.2);
  return { geo, pos: dt(P), nor: dt(N), W, H, meta };
}
function runnerMat(B) {
  const m = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 38, specular: 0x333333 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uPos = { value: B.pos }; sh.uniforms.uNor = { value: B.nor }; sh.uniforms.uSz = { value: new THREE.Vector2(B.W, B.H) };
    sh.vertexShader = 'uniform sampler2D uPos, uNor; uniform vec2 uSz; attribute float vid; attribute vec3 aFr;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'float vx = (vid + 0.5) / uSz.x; vec2 ua = vec2(vx, (aFr.x + 0.5) / uSz.y), ub = vec2(vx, (aFr.y + 0.5) / uSz.y);\nvec3 objectNormal = normalize(mix(texture2D(uNor, ua).xyz, texture2D(uNor, ub).xyz, aFr.z));\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(tangent.xyz);\n#endif')
      .replace('#include <begin_vertex>', 'vec3 transformed = mix(texture2D(uPos, ua).xyz, texture2D(uPos, ub).xyz, aFr.z);')
      .replace('#include <color_vertex>', '#ifdef USE_COLOR\n vColor.xyz = color.xyz;\n#endif\n#ifdef USE_INSTANCING_COLOR\n if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = instanceColor.xyz;\n#endif');
  };
  m.customProgramCacheKey = () => 'run-vat';
  return m;
}

// ══ СЦЕНА ══
function View(canvas, opts) {
  opts = opts || {};
  this.touch = !!opts.touch;
  const R = this.R = new THREE.WebGLRenderer({ canvas, antialias: !this.touch, powerPreference: 'high-performance' });
  R.outputEncoding = THREE.sRGBEncoding; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
  R.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.touch ? 2 : 1.5));
  R.shadowMap.enabled = !this.touch; R.shadowMap.type = THREE.PCFSoftShadowMap;
  const sc = this.scene = new THREE.Scene(); sc.fog = new THREE.Fog(FOG, 110, 520); sc.background = FOG.clone();
  this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1400);
  // небо: HDRI Poly Haven → sky.jpg; воно ж — відбиття на платформах
  const skyT = TL.load(ASSET + 'img/run/sky.jpg' + V_, t => {
    t.encoding = THREE.sRGBEncoding; t.mapping = THREE.EquirectangularReflectionMapping;
    try { const pm = new THREE.PMREMGenerator(R); this.env = pm.fromEquirectangular(t).texture; pm.dispose(); sc.environment = this.env; } catch (e) { /* без відбиттів */ }
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), new THREE.MeshBasicMaterial({ map: skyT, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.rotation.y = Math.PI; sky.renderOrder = -10; sky.frustumCulled = false; sc.add(sky); this.sky = sky;
  sc.add(new THREE.HemisphereLight(0xdff0ff, 0x6a7ba8, 0.55));
  const sun = this.sun = new THREE.DirectionalLight(0xfff4e2, 1.35); sun.castShadow = !this.touch;
  sun.shadow.mapSize.set(2048, 2048); const s2 = sun.shadow.camera; s2.left = s2.bottom = -38; s2.right = s2.top = 38; s2.near = 1; s2.far = 200; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  sc.add(sun); sc.add(sun.target);
  this.water = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600, 1, 1).rotateX(-Math.PI / 2), waterMat()); this.water.position.y = C.WATER + 0.2; sc.add(this.water);
  this.decor();
  this.lvl = new THREE.Group(); sc.add(this.lvl);
  this.mats = {};
  // бігуни: модель вантажиться асинхронно; до того натовп просто не малюється
  this.cap = opts.cap || 600;
  this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false }), this.cap);
  this.blob.count = 0; this.blob.frustumCulled = false; this.blob.renderOrder = 1; sc.add(this.blob);
  this.crowdM = null;
  loadRunner().then(B => {
    if (!B) return;
    const cap = this.cap, g = B.geo.clone();
    this.aFr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); this.aFr.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aFr', this.aFr);
    const im = new THREE.InstancedMesh(g, runnerMat(B), cap); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.count = 0; im.frustumCulled = false;
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    sc.add(im); this.crowdM = im; this.B = B;
  });
  this.splashes = []; this.t = 0; this.L = null; this.Q = 0;
}
// далекі надувні кільця й кулі на воді — щоб басейн не був порожнім
View.prototype.decor = function () {
  const R = C.rng(11), g = new THREE.Group(), cols = ['#ff6fb5', '#ffcc33', '#4fc3ff', '#9b7bff', '#36d97a', '#ff8a3d'];
  const ring = new THREE.TorusGeometry(1, 0.38, 14, 36).rotateX(Math.PI / 2), ball = new THREE.SphereGeometry(1, 24, 16);
  for (let i = 0; i < 46; i++) {
    const a = R() * TAU, d = 150 + R() * 260, s = 3 + R() * 9, c = cols[i % cols.length];
    const isBall = R() < 0.4, m = new THREE.Mesh(isBall ? ball : ring, new THREE.MeshStandardMaterial({ color: isBall ? 0xffffff : lin(c), roughness: 0.35, metalness: 0, map: isBall ? ballTex([c, '#ffffff']) : null }));
    m.scale.setScalar(s); m.position.set(Math.cos(a) * d, C.WATER + (isBall ? s * 0.55 : 0.2 * s), 120 + Math.sin(a) * d); m.rotation.y = R() * TAU; if (!isBall) m.rotation.z = (R() - 0.5) * 0.2;
    g.add(m);
  }
  this.scene.add(g);
};
View.prototype.resize = function (w, h) { this.R.setSize(w, h, false); this.camera.aspect = w / h; this.camera.fov = w < h ? 74 : 60; this.camera.updateProjectionMatrix(); };
View.prototype.quality = function (q) { this.Q = q; this.R.setPixelRatio(Math.min(window.devicePixelRatio || 1, [this.touch ? 2 : 1.5, 1.25, 1, 0.75][q])); this.sun.castShadow = !this.touch && q < 2; const c = this.R.domElement; this.resize(c.clientWidth || innerWidth, c.clientHeight || innerHeight); };

// ── матеріали ──
View.prototype.topMat = function (hex, own) {
  const k = 'top' + hex; if (!own && this.mats[k]) return this.mats[k];
  const m = new THREE.MeshStandardMaterial({ color: lin(hex), roughness: 0.62, metalness: 0, normalMap: tex('tiles_n.jpg'), roughnessMap: tex('tiles_r.jpg'), normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.7 });
  if (!own) this.mats[k] = m; return m;
};
View.prototype.sideMat = function () {
  return this.mats.side || (this.mats.side = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, normalMap: tex('foam_n.jpg'), normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 0.5 }));
};
View.prototype.foamMat = function (hex, map) {
  const k = 'foam' + hex + (map ? map.uuid : ''); if (this.mats[k]) return this.mats[k];
  return (this.mats[k] = new THREE.MeshStandardMaterial({ color: map ? 0xffffff : lin(hex), map: map || null, roughness: 0.55, normalMap: tex('foam_n.jpg'), normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.6 }));
};
const foamNew = map => new THREE.MeshStandardMaterial({ map, roughness: 0.55, normalMap: tex('foam_n.jpg'), normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.6 });
const gloss = (hex, map) => new THREE.MeshStandardMaterial({ color: map ? 0xffffff : lin(hex), map: map || null, roughness: 0.28, metalness: 0, envMapIntensity: 0.9 });

// ── геометрія плит: боки (м'який пінопласт) + верх (кольоровий мат), між ними — світла окантовка ──
function sideGeo(w, h, d, top) {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, Math.max(1, top ? Math.round(d / 3) : 1)), P = g.attributes.position, N = g.attributes.normal, uv = g.attributes.uv, cl = new Float32Array(P.count * 3);
  const hi = col(SIDE).convertSRGBToLinear(), lo = col('#cdbcf0').convertSRGBToLinear();
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i), up = P.getY(i) > 0, t = top ? top(z) : 0, y = up ? t : t - h;
    P.setXYZ(i, x, y, z);
    const nx = Math.abs(N.getX(i)), ny = Math.abs(N.getY(i));
    if (ny > 0.5) uv.setXY(i, x / 1.5, z / 1.5); else if (nx > 0.5) uv.setXY(i, z / 1.5, y / 1.5); else uv.setXY(i, x / 1.5, y / 1.5);
    const c = up ? hi : lo; cl.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cl, 3)); g.computeVertexNormals(); return g;
}
function lidGeo(w, d, top, inset) {
  const g = new THREE.PlaneGeometry(w - inset * 2, d - inset * 2, 1, Math.max(1, top ? Math.round(d / 2) : 1)).rotateX(-Math.PI / 2), P = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < P.count; i++) { const z = P.getZ(i); P.setY(i, (top ? top(z) : 0) + 0.03); uv.setXY(i, P.getX(i) / 2, z / 2); }
  g.computeVertexNormals(); return g;
}

// ── рівень ──
View.prototype.setLevel = function (L) {
  const G = this.lvl;
  while (G.children.length) { const o = G.children.pop(); o.traverse(n => { if (n.geometry) n.geometry.dispose(); for (const m of [].concat(n.material || [])) if (m.userData.own) { if (m.map && m.userData.ownMap) m.map.dispose(); m.dispose(); } }); }
  this.L = L; this.parts = [];
  const sh = !this.touch, own = (m, map) => { m.userData.own = true; m.userData.ownMap = !!map; return m; };
  L.solids.forEach((s, si) => {
    const o = new THREE.Group();
    if (s.k === 'disc') {   // карусель: білий бортик + сектори
      const side = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r * 0.94, s.h, 48, 1, true), this.sideMat()); side.position.y = -s.h / 2; o.add(side);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(s.r - 0.12, 0.16, 10, 64).rotateX(Math.PI / 2), this.foamMat('#ffffff')); ring.position.y = 0.02; o.add(ring);
      const top = new THREE.Mesh(new THREE.CircleGeometry(s.r - 0.1, 48).rotateX(-Math.PI / 2), own(gloss(0, sectorTex(['#ff6fb5', '#ffcc33', '#4fc3ff', '#9b7bff'], 16)), true)); top.position.y = 0.03; o.add(top);
    } else {
      const fn = s.k === 'ramp' ? (lz => C.topAt(s, lz)) : null;
      o.add(new THREE.Mesh(sideGeo(s.w, s.h, s.d, fn), this.sideMat()));
      const hex = s.mat === 'tile' ? TILE[(Math.abs(Math.round(s.x * 7 + s.z * 3)) + si) % TILE.length] : (TOP[s.mat] || TOP.ice);
      const tm = s.tl ? own(this.topMat(hex, true)) : this.topMat(hex);
      const lid = new THREE.Mesh(lidGeo(s.w, s.d, fn, Math.min(0.16, s.w * 0.08, s.d * 0.08)), tm); o.add(lid);
      if (s.mat === 'move' || s.mat === 'push') {   // смуги-попередження на боці, що рухається
        const e = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.04, 0.16, s.d + 0.04), this.foamMat(0, s.mat === 'push' ? (this.mats.pushS || (this.mats.pushS = stripeTex('#ff4f7b', '#ffffff', 10))) : (this.mats.moveS || (this.mats.moveS = stripeTex('#ffcc33', '#1b1530', 10)))));
        e.position.y = -0.14; o.add(e);
      }
      if (s.tl) o.userData.tm = tm, o.userData.base = lin(hex);
    }
    o.traverse(n => { if (n.isMesh) { n.castShadow = sh && s.h < 3; n.receiveShadow = true; } });
    G.add(o); this.parts.push({ s, o, mat: s.tl ? o.userData.tm : null, base: o.userData.base });
  });
  // балки-вертушки: пінопластові валики в смужку
  this.bars = L.bars.map(b => {
    const o = new THREE.Group(); o.position.set(b.x, b.y, b.z);
    const t = bandTex('#ff4f7b', '#ffffff', 2); t.repeat.set(1, b.len / 1.2);
    for (let k = 0; k < b.arms; k++) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r, b.len, 16, 1).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0, b.len / 2), own(foamNew(t), true));
      arm.rotation.y = k * TAU / b.arms; arm.castShadow = sh; o.add(arm);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(b.r * 1.05, 14, 10), this.foamMat('#ffcc33')); cap.position.set(Math.sin(k * TAU / b.arms) * b.len, 0, Math.cos(k * TAU / b.arms) * b.len); o.add(cap);
    }
    o.add(new THREE.Mesh(new THREE.CylinderGeometry(b.r * 1.9, b.r * 1.9, b.r * 2.8, 20), gloss('#7b5cff')));
    this.lvl.add(o); return { b, o };
  });
  // маятники: глянцеві кулі на ланцюгах із фіолетової рами
  const frameM = gloss('#7b5cff');
  this.pends = L.pends.map((h, i) => {
    const o = new THREE.Group(); o.position.set(h.x, h.y, h.z);
    o.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, h.L, 6).translate(0, -h.L / 2, 0), gloss('#3a3550')));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(h.r, 32, 20), own(gloss(0, ballTex([['#ff4f7b', '#ffcc33', '#4fc3ff'][i % 3], '#ffffff'])), true)); ball.position.y = -h.L; ball.castShadow = sh; o.add(ball);
    const band = new THREE.Mesh(new THREE.TorusGeometry(h.r * 1.01, 0.09, 8, 40).rotateX(Math.PI / 2), gloss('#1b1530')); band.position.y = -h.L; o.add(band);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.5, 0.5), frameM); beam.position.set(h.x, h.y + 0.1, h.z); this.lvl.add(beam);
    for (const sx of [-6.2, 6.2]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, h.y + 2.2, 12), frameM); p.position.set(h.x + sx, (h.y + 0.3) / 2 - 1, h.z); p.castShadow = sh; this.lvl.add(p); }
    this.lvl.add(o); return { h, o };
  });
  // великі пляжні м'ячі, що котяться схилом
  this.rolls = L.rolls.map((h, i) => { const o = new THREE.Mesh(new THREE.SphereGeometry(h.r, 32, 20), own(gloss(0, ballTex([['#ff6fb5', '#ffcc33', '#4fc3ff', '#36d97a'][i % 4], '#ffffff', ['#9b7bff', '#ff8a3d'][i % 2]])), true)); o.castShadow = sh; this.lvl.add(o); return { h, o }; });
  // пружні тумби
  for (const b of L.bumps) {
    const t = stripeTex('#ffcc33', '#ffffff', 8); t.repeat.set(2, 1);
    const o = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r * 1.05, b.h, 24), own(foamNew(t), true)); o.position.set(b.x, b.y + b.h / 2, b.z); o.castShadow = sh; this.lvl.add(o);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(b.r, 20, 10, 0, TAU, 0, Math.PI / 2), gloss('#ff4f7b')); cap.position.set(b.x, b.y + b.h, b.z); this.lvl.add(cap);
  }
  // батути
  this.padMeshes = L.pads.map(q => {
    const g = new THREE.Group(); g.position.set(q.x, q.y, q.z);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(q.r, 0.16, 10, 32).rotateX(Math.PI / 2), gloss('#7b5cff')); rim.position.y = 0.16; g.add(rim);
    const top = new THREE.Mesh(new THREE.CircleGeometry(q.r - 0.05, 32).rotateX(-Math.PI / 2), own(new THREE.MeshStandardMaterial({ color: lin('#29e3ff'), emissive: 0x0a6f88, roughness: 0.3 }))); top.position.y = 0.12; g.add(top);
    this.lvl.add(g); return top;
  });
  // прапорці контрольних точок і надувна фінішна арка
  const flagM = own(new THREE.MeshStandardMaterial({ color: lin('#36d97a'), roughness: 0.5, side: THREE.DoubleSide })), poleM = gloss('#ffffff');
  L.cps.forEach((c, i) => { if (!i || L.kind !== 'race') return; for (const sx of [-1, 1]) { const x = c.x + sx * 6.7, p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.8, 8), poleM); p.position.set(x, c.y + 1.4, c.z - 2.6); this.lvl.add(p); const f = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.6), flagM); f.position.set(x + 0.5 * -sx, c.y + 2.45, c.z - 2.6); this.lvl.add(f); } });
  if (L.fin != null) {
    const arch = new THREE.Group(); arch.position.set(0, 0, L.fin);
    const rb = ['#ff4f7b', '#ff8a3d', '#ffcc33', '#36d97a', '#4fc3ff', '#9b7bff'];
    rb.forEach((c, k) => { const t = new THREE.Mesh(new THREE.TorusGeometry(8.6 - k * 0.5, 0.27, 12, 48, Math.PI), gloss(c)); t.position.y = 0; t.castShadow = sh; arch.add(t); });
    const ban = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.3, 0.3), [poleM, poleM, poleM, poleM, own(gloss(0, checkTex()), true), own(gloss(0, checkTex()), true)]); ban.position.y = 7.2; arch.add(ban);
    this.lvl.add(arch);
  }
  this.frame(0, 0);
};
const _P = {}, _Q = {}, _warn = lin('#ff2a3a');
View.prototype.frame = function (t, dt) {
  this.t = t; this.water.material.uniforms.uT.value = t;
  if (!this.L) return;
  for (const p of this.parts) {
    const s = p.s; C.pose(s, t, _P); const o = p.o;
    o.visible = _P.on || _P.y > s.y - C.SINK + 0.2;
    o.position.set(_P.x + (_P.warn ? Math.sin(t * 60) * 0.05 * _P.warn : 0), _P.y, _P.z); o.rotation.y = _P.yaw;
    if (p.mat) { const w = _P.warn; p.mat.color.copy(p.base).lerp(_warn, Math.min(1, w * 1.15)); p.mat.emissive.setRGB(w * 0.35, 0, 0); }
  }
  for (const b of this.bars) { b.o.visible = C.barOn(b.b, t) || !b.b.from || t > b.b.from - 3; b.o.rotation.y = C.barAngle(b.b, t); if (b.b.from && t < b.b.from) b.o.position.y = b.b.y - Math.max(0, Math.min(3, b.b.from - t)) * 1.2; else b.o.position.y = b.b.y; }
  for (const p of this.pends) { C.pendPos(p.h, t, _Q); p.o.rotation.z = _Q.a; }
  for (const r of this.rolls) { C.rollPos(r.h, t, _Q); r.o.position.set(_Q.x, _Q.y, _Q.z); r.o.rotation.x = -(_Q.z / r.h.r); r.o.scale.setScalar(Math.max(0.01, _Q.k)); }
  for (const m of this.padMeshes) m.material.emissive.setHSL(0.53, 1, 0.16 + Math.sin(t * 6) * 0.06);
  for (let i = this.splashes.length - 1; i >= 0; i--) { const s = this.splashes[i]; s.k += dt / 0.9; if (s.k >= 1) { this.scene.remove(s.o); s.o.geometry.dispose(); s.o.material.dispose(); this.splashes.splice(i, 1); continue; } s.o.scale.setScalar(0.4 + s.k * 2.6); s.o.material.opacity = 0.85 * (1 - s.k); }
};
View.prototype.splash = function (x, z) {
  const o = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.78, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false })); o.position.set(x, C.WATER + 0.25, z); this.scene.add(o); this.splashes.push({ o, k: 0 });
};

// ── натовп ──
// list: [{x,y,z,yaw,st,col (THREE.Color),ph (фаза анімації)}] — малюються в такому порядку
const M = new THREE.Matrix4(), Mp = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), Sx = new THREE.Vector3(1, 1, 1);
const ST_CLIP = ['Idle', 'Run', 'Jump_Idle', 'Jump_Idle', 'HitReact'], CLIP_SP = {}; for (const c of CLIPS) CLIP_SP[c[0]] = c[2];
View.prototype.crowd = function (list) {
  const n = Math.min(list.length, this.cap), t = this.t, L = this.L, im = this.crowdM, B = this.B;
  for (let i = 0; i < n; i++) {
    const p = list[i], st = p.st | 0, ph = p.ph || ((p.id || 0) * 0.137);
    if (im) {
      let pitch = 0, bob = 0;
      if (st === 3) { pitch = 1.35; bob = 0.32; }   // ковзання: лягає на живіт
      E.set(pitch, p.yaw || 0, 0, 'YXZ'); Q.setFromEuler(E); V.set(p.x, p.y + bob, p.z); M.compose(V, Q, Sx);
      if (st === 3) { Mp.makeTranslation(0, -0.45, 0); M.multiply(Mp); }
      im.setMatrixAt(i, M); im.setColorAt(i, p.col);
      const nm = B.meta[ST_CLIP[st]] ? ST_CLIP[st] : 'Idle', c = B.meta[nm], sp = CLIP_SP[nm];
      let u = ((t + ph) * sp / c.dur) % 1; if (u < 0) u += 1;
      const f = u * c.n, f0 = Math.floor(f) % c.n, f1 = (f0 + 1) % c.n;
      this.aFr.setXYZ(i, c.row + f0, c.row + f1, f - Math.floor(f));
    }
    // тінь-пляма на найближчій опорі
    const g = L ? C.support(L, p.x, p.z, p.y + 0.1, t) : -1;
    if (g >= 0) { const s = L.solids[g]; C.pose(s, t, _P); const c = Math.cos(_P.yaw), sn = Math.sin(_P.yaw), lz = (p.x - _P.x) * sn + (p.z - _P.z) * c, gy = _P.y + C.topAt(s, lz), k = Math.max(0.35, 1 - (p.y - gy) * 0.18); M.compose(V.set(p.x, gy + 0.05, p.z), Q.identity(), V2.set(k, 1, k)); }
    else M.compose(V.set(0, -50, 0), Q.identity(), Sx);
    this.blob.setMatrixAt(i, M);
  }
  this.blob.count = n; this.blob.instanceMatrix.needsUpdate = true;
  if (im) { im.count = n; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; this.aFr.needsUpdate = true; }
};
View.prototype.render = function (focus) {
  if (focus) { const s = this.sun; s.position.set(focus.x + SUN_DIR.x * 80, focus.y + SUN_DIR.y * 80, focus.z + SUN_DIR.z * 80); s.target.position.set(focus.x, focus.y, focus.z); s.target.updateMatrixWorld(); }
  this.sky.position.copy(this.camera.position);
  this.R.render(this.scene, this.camera);
};
// екранні координати точки (для підписів ніків); null — за камерою
const _v = new THREE.Vector3();
View.prototype.project = function (x, y, z, w, h) { _v.set(x, y, z).project(this.camera); if (_v.z > 1) return null; return [(_v.x + 1) / 2 * w, (1 - _v.y) / 2 * h]; };

// колір гравця з ніка: насичені, добре видні на яскравих матах
View.hue = nick => { let h = 0; for (const ch of String(nick).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 360; };
View.color = nick => new THREE.Color().setHSL(View.hue(nick) / 360, 0.85, 0.5);
View.css = nick => 'hsl(' + View.hue(nick) + ',85%,62%)';
View.preload = loadRunner;
window.RunView = View;
loadRunner();
})();
