/* ══════════════════════════════════════════════════════════════
   run-view.js — «Ледоход»: 3D-сцена (море на заході сонця, крижини, перешкоди) і натовп пінгвінів.
   Спільна для сторінки гравця (/run) і панелі стрімера. Усе — власна процедурна геометрія, без файлів моделей:
   сцена вантажиться миттєво й на телефоні. Пінгвіни — кілька InstancedMesh: сотня малюється п'ятьма викликами.
   Колір гравця — шапка й шарф (у вершинах позначено пурпуровим 1,0,1 → підміна на колір екземпляра).
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
const C = RUN, TAU = Math.PI * 2;
const col = h => new THREE.Color(h);
const SKY_TOP = col('#1b2d5c'), SKY_MID = col('#5c6fb0'), SKY_LOW = col('#ffb48a'), FOG = col('#a9a9cf');

// ── геометрія ──
function merge(parts) {   // [{g, c (колір або null — залишити вершинні)}] → одна геометрія з кольорами вершин
  let n = 0; const gs = parts.map(p => { const g = p.g.index ? p.g.toNonIndexed() : p.g; n += g.attributes.position.count; return [g, p.c]; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), cl = new Float32Array(n * 3); let o = 0;
  for (const [g, c] of gs) {
    const P = g.attributes.position, N = g.attributes.normal, K = g.attributes.color;
    for (let i = 0; i < P.count; i++, o++) {
      pos[o * 3] = P.getX(i); pos[o * 3 + 1] = P.getY(i); pos[o * 3 + 2] = P.getZ(i);
      nor[o * 3] = N.getX(i); nor[o * 3 + 1] = N.getY(i); nor[o * 3 + 2] = N.getZ(i);
      const cc = c || (K ? { r: K.getX(i), g: K.getY(i), b: K.getZ(i) } : { r: 1, g: 1, b: 1 }); cl[o * 3] = cc.r; cl[o * 3 + 1] = cc.g; cl[o * 3 + 2] = cc.b;
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
  return g;
}
const TINT = { r: 1, g: 0, b: 1 };
const xf = (g, x, y, z, rx, ry, rz, sx, sy, sz) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(sx || 1, sy || sx || 1, sz || sx || 1))); return g; };
function penguinGeo() {
  // тулуб-«яйце»: спина темна, живіт і лице світлі
  const prof = [[0, 0.04], [0.26, 0.05], [0.38, 0.2], [0.42, 0.42], [0.39, 0.64], [0.32, 0.8], [0.27, 0.92], [0.24, 1.0], [0.17, 1.1], [0.08, 1.15], [0, 1.16]].map(p => new THREE.Vector2(p[0], p[1]));
  const body = new THREE.LatheGeometry(prof, 22).toNonIndexed(); body.computeVertexNormals();
  const P = body.attributes.position, N = body.attributes.normal, cl = new Float32Array(P.count * 3), back = col('#1f2638'), belly = col('#f4f1ea');
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), r = Math.hypot(x, z) || 1, fz = z / r; const w = (y < 0.84 && fz > 0.05 + Math.abs(x / r) * 0.15) || (y >= 0.84 && y < 1.06 && fz > 0.45) ? belly : back; cl.set([w.r, w.g, w.b], i * 3); }
  body.setAttribute('color', new THREE.BufferAttribute(cl, 3));
  const eye = (s) => [{ g: xf(new THREE.SphereGeometry(0.055, 8, 6), s * 0.1, 0.97, 0.21), c: col('#101218') }, { g: xf(new THREE.SphereGeometry(0.02, 6, 4), s * 0.11, 0.99, 0.265), c: col('#ffffff') }];
  const beak = xf(new THREE.ConeGeometry(0.075, 0.2, 8), 0, 0.9, 0.3, Math.PI / 2, 0, 0, 1, 1, 0.75);
  const hat = xf(new THREE.SphereGeometry(0.27, 14, 8, 0, TAU, 0, Math.PI / 2), 0, 1.02, -0.01, -0.12);
  const brim = xf(new THREE.TorusGeometry(0.245, 0.055, 6, 18), 0, 1.03, -0.01, Math.PI / 2 - 0.12);
  const pom = xf(new THREE.IcosahedronGeometry(0.09, 1), 0, 1.31, -0.05);
  const scarf = xf(new THREE.TorusGeometry(0.31, 0.065, 6, 20), 0, 0.8, 0, Math.PI / 2 + 0.08);
  const tail = xf(new THREE.ConeGeometry(0.1, 0.2, 6), 0, 0.12, -0.36, -1.9);
  return merge([{ g: body }, ...eye(1), ...eye(-1), { g: beak, c: col('#ff9a1f') }, { g: hat, c: TINT }, { g: brim, c: col('#f4f1ea') }, { g: pom, c: col('#ffffff') }, { g: scarf, c: TINT }, { g: tail, c: col('#1f2638') }]);
}
const flipperGeo = () => merge([{ g: xf(new THREE.SphereGeometry(0.2, 10, 6), 0, -0.2, 0, 0, 0, 0, 0.32, 1.1, 0.6), c: col('#1f2638') }]);
const footGeo = () => merge([{ g: xf(new THREE.SphereGeometry(0.13, 8, 5), 0, 0.03, 0.06, 0, 0, 0, 1, 0.35, 1.45), c: col('#ff9a1f') }]);
function tintMat() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#ifdef USE_COLOR\n vColor.xyz = color.xyz;\n#endif\n#ifdef USE_INSTANCING_COLOR\n if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = instanceColor.xyz;\n#endif'); };
  m.customProgramCacheKey = () => 'run-peng'; return m;
}
// крижана плита з фаскою: верх — сніг, боки — лід, що темніє донизу
const PAL = {
  ice: ['#f4fbff', '#bfe6f7', '#3d8fb4'], start: ['#fff7ef', '#ffd9b8', '#c07a5a'], check: ['#f2fff6', '#b6f0d0', '#3c9a76'],
  move: ['#fff6df', '#ffd27a', '#c97f1c'], tile: ['#f4fbff', '#a9dcf2', '#2f7ea6'], push: ['#ffe4e4', '#ff6a6a', '#9c2a3a'], post: ['#3b4458', '#2a3142', '#1a1f2c'],
};
function slab(w, h, d, pal, top) {   // top(lz) — висота верху для схилу (локально), інакше 0
  const f = Math.min(0.22, w * 0.12, d * 0.12), g = new THREE.BoxGeometry(w, h, d, 1, 1, 1).toNonIndexed(), P = g.attributes.position, cl = new Float32Array(P.count * 3);
  const [ct, cs, cb] = pal.map(col);
  // фаска: верхні вершини трохи всередину; верх — окремою «кришкою», щоб край був світлим
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i); const up = y > 0;
    const t = top ? top(z) : 0; y = up ? t : t - h;
    P.setXYZ(i, x, y, z);
    const c = up ? cs.clone().lerp(ct, 0.35) : cb; cl.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
  const lid = new THREE.PlaneGeometry(w - f * 2, d - f * 2, 1, Math.max(1, Math.round(d / 3))).toNonIndexed(); lid.rotateX(-Math.PI / 2);
  const LP = lid.attributes.position; for (let i = 0; i < LP.count; i++) LP.setY(i, (top ? top(LP.getZ(i)) : 0) + 0.025);
  const out = merge([{ g }, { g: lid, c: ct }]); out.computeVertexNormals(); return out;
}
// текстура смуг (балки, тумби)
function stripeTex(a, b, n) { const c = document.createElement('canvas'); c.width = 64; c.height = 8; const x = c.getContext('2d'); for (let i = 0; i < n; i++) { x.fillStyle = i & 1 ? b : a; x.fillRect(i * 64 / n, 0, 64 / n + 1, 8); } const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; return t; }
function sectorTex(a, b, n) { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); for (let i = 0; i < n; i++) { x.fillStyle = i & 1 ? b : a; x.beginPath(); x.moveTo(128, 128); x.arc(128, 128, 128, i / n * TAU, (i + 1) / n * TAU); x.fill(); } x.fillStyle = '#ffffff'; x.beginPath(); x.arc(128, 128, 22, 0, TAU); x.fill(); return new THREE.CanvasTexture(c); }
function checkTex() { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d'); for (let j = 0; j < 4; j++) for (let i = 0; i < 16; i++) { x.fillStyle = (i + j) & 1 ? '#11131c' : '#ffffff'; x.fillRect(i * 16, j * 16, 16, 16); } return new THREE.CanvasTexture(c); }
function blobTex() { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(10,20,40,0.55)'); g.addColorStop(0.6, 'rgba(10,20,40,0.3)'); g.addColorStop(1, 'rgba(10,20,40,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); }

// ── море ──
function waterMat() {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uSun: { value: new THREE.Vector3(-0.35, 0.22, 0.9).normalize() }, uFog: { value: FOG }, uLow: { value: SKY_LOW }, uMid: { value: SKY_MID } },
    vertexShader: 'uniform float uT; varying vec3 vW; void main(){ vec3 p = position; vec4 w = modelMatrix * vec4(p,1.0); w.y += sin(w.x*0.21+uT*1.1)*0.12 + sin(w.z*0.17-uT*0.8)*0.12; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: [
      'uniform float uT; uniform vec3 uSun, uFog, uLow, uMid; varying vec3 vW;',
      'void main(){',
      '  vec2 q = vW.xz; float a = sin(q.x*0.9+uT*1.7)*0.5 + sin(q.y*1.1-uT*1.3)*0.5 + sin((q.x+q.y)*0.53+uT)*0.7 + sin((q.x-q.y)*1.9-uT*2.3)*0.25;',
      '  vec3 n = normalize(vec3(cos(q.x*0.9+uT*1.7)*0.09 + cos((q.x+q.y)*0.53+uT)*0.08, 1.0, cos(q.y*1.1-uT*1.3)*0.09 + cos((q.x-q.y)*1.9-uT*2.3)*0.05));',
      '  vec3 v = normalize(cameraPosition - vW); float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);',
      '  vec3 deep = vec3(0.04, 0.17, 0.3), shal = vec3(0.1, 0.42, 0.55);',
      '  vec3 c = mix(deep, shal, 0.35 + a * 0.08); c = mix(c, mix(uMid, uLow, 0.6), fr * 0.75);',
      '  float s = pow(max(dot(reflect(-v, n), uSun), 0.0), 120.0); c += vec3(1.0, 0.82, 0.6) * s * 1.6;',
      '  float d = length(cameraPosition.xz - vW.xz); c = mix(c, uFog, clamp((d - 70.0) / 260.0, 0.0, 1.0));',
      '  gl_FragColor = vec4(c, 1.0);',
      '}'].join('\n'),
  });
}
function skyMesh() {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uTop: { value: SKY_TOP }, uMid: { value: SKY_MID }, uLow: { value: SKY_LOW }, uSun: { value: new THREE.Vector3(-0.35, 0.22, 0.9).normalize() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 uTop, uMid, uLow, uSun; varying vec3 vD; void main(){ float h = vD.y; vec3 c = h > 0.18 ? mix(uMid, uTop, smoothstep(0.18, 0.75, h)) : mix(uLow, uMid, smoothstep(-0.02, 0.18, h)); float s = max(dot(vD, uSun), 0.0); c += vec3(1.0,0.75,0.5) * (pow(s, 600.0) * 2.0 + pow(s, 12.0) * 0.35); float au = smoothstep(0.25, 0.6, h) * (0.5 + 0.5 * sin(vD.x * 9.0 + vD.z * 4.0)) * smoothstep(0.0, 0.5, -vD.z); c += vec3(0.1, 0.55, 0.4) * au * 0.35; gl_FragColor = vec4(c, 1.0); }' });
  const s = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), m); s.frustumCulled = false; s.renderOrder = -10; return s;
}

// ══ СЦЕНА ══
function View(canvas, opts) {
  opts = opts || {};
  this.touch = !!opts.touch;
  const R = this.R = new THREE.WebGLRenderer({ canvas, antialias: !this.touch, powerPreference: 'high-performance' });
  R.outputEncoding = THREE.sRGBEncoding; R.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.touch ? 2 : 1.5));
  R.shadowMap.enabled = !this.touch; R.shadowMap.type = THREE.PCFSoftShadowMap;
  const sc = this.scene = new THREE.Scene(); sc.fog = new THREE.Fog(FOG, 90, 420);
  this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
  sc.add(skyMesh());
  sc.add(new THREE.HemisphereLight(0xcfe3ff, 0x5a6a8a, 0.75));
  const sun = this.sun = new THREE.DirectionalLight(0xffe2c4, 0.95); sun.castShadow = !this.touch;
  sun.shadow.mapSize.set(2048, 2048); const sc2 = sun.shadow.camera; sc2.left = sc2.bottom = -38; sc2.right = sc2.top = 38; sc2.near = 1; sc2.far = 160; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
  sc.add(sun); sc.add(sun.target);
  this.water = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400, 1, 1).rotateX(-Math.PI / 2), waterMat()); this.water.position.y = C.WATER + 0.2; sc.add(this.water);
  this.bergs();
  this.lvl = new THREE.Group(); sc.add(this.lvl);
  // пінгвіни
  const cap = this.cap = opts.cap || 600, pm = tintMat();
  const mk = (g, m) => { const im = new THREE.InstancedMesh(g, m, cap); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.count = 0; im.frustumCulled = false; im.castShadow = !this.touch; sc.add(im); return im; };
  this.pBody = mk(penguinGeo(), pm); const lm = new THREE.MeshLambertMaterial({ vertexColors: true });
  this.pFl = mk(flipperGeo(), lm); this.pFr = mk(flipperGeo(), lm); this.pLl = mk(footGeo(), lm); this.pLr = mk(footGeo(), lm);
  // масив кольорів — явно на всю місткість (setColorAt у r128 бере розмір із count, а він тут 0)
  this.pBody.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); this.pBody.instanceColor.setUsage(THREE.DynamicDrawUsage);
  this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false }), cap);
  this.blob.count = 0; this.blob.frustumCulled = false; this.blob.renderOrder = 1; sc.add(this.blob);
  this.splashes = []; this.t = 0; this.L = null; this.Q = 0;
}
View.prototype.bergs = function () {
  const R = C.rng(7), g = new THREE.IcosahedronGeometry(1, 0), m = new THREE.MeshLambertMaterial({ color: 0xdff3ff, flatShading: true }), n = 40;
  const im = new THREE.InstancedMesh(g, m, n), M = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const a = R() * TAU, d = 140 + R() * 320, h = 6 + R() * 30; v.set(Math.cos(a) * d, C.WATER - 1, 100 + Math.sin(a) * d); q.setFromEuler(new THREE.Euler(0, R() * TAU, 0)); s.set(h * (0.8 + R()), h, h * (0.7 + R())); M.compose(v, q, s); im.setMatrixAt(i, M); }
  this.scene.add(im);
};
View.prototype.resize = function (w, h) { this.R.setSize(w, h, false); this.camera.aspect = w / h; this.camera.fov = w < h ? 74 : 60; this.camera.updateProjectionMatrix(); };   // вертикальний телефон — ширший кут
View.prototype.quality = function (q) { this.Q = q; this.R.setPixelRatio(Math.min(window.devicePixelRatio || 1, [this.touch ? 2 : 1.5, 1.25, 1, 0.75][q])); this.sun.castShadow = !this.touch && q < 2; const c = this.R.domElement; this.resize(c.clientWidth || innerWidth, c.clientHeight || innerHeight); };

// ── рівень ──
View.prototype.setLevel = function (L) {
  const G = this.lvl; while (G.children.length) { const o = G.children.pop(); o.traverse(n => { if (n.geometry) n.geometry.dispose(); for (const m of [].concat(n.material || [])) { if (m.map) m.map.dispose(); m.dispose(); } }); }
  this.L = L; this.parts = [];
  const lam = (o) => new THREE.MeshLambertMaterial(o);
  for (const s of L.solids) {
    let o;
    if (s.k === 'disc') {
      o = new THREE.Group();
      const side = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r * 0.94, s.h, 40, 1, true), lam({ color: 0xd29a3a }));
      side.position.y = -s.h / 2; o.add(side);
      const top = new THREE.Mesh(new THREE.CircleGeometry(s.r, 40).rotateX(-Math.PI / 2), lam({ map: sectorTex('#fff4dc', '#ffc457', 12) })); top.position.y = 0.01; o.add(top);
    } else if (s.k === 'ramp') {
      o = new THREE.Mesh(slab(s.w, s.h, s.d, PAL.ice, lz => C.topAt(s, lz)), lam({ vertexColors: true }));
    } else {
      const pal = PAL[s.mat] || PAL.ice;
      o = new THREE.Mesh(slab(s.w, s.h, s.d, pal), s.tl ? lam({ vertexColors: true, color: 0xffffff }) : lam({ vertexColors: true }));
      if (s.mat === 'move' || s.mat === 'push') { const e = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.04, 0.12, s.d + 0.04), lam({ color: s.mat === 'push' ? 0xff5050 : 0xffa630 })); e.position.y = -0.12; o.add(e); }
    }
    o.traverse(n => { if (n.isMesh) { n.castShadow = !this.touch && s.h < 3; n.receiveShadow = true; } });
    G.add(o); this.parts.push({ s, o, mat: s.tl ? o.material : null });
  }
  // балки
  this.bars = L.bars.map(b => {
    const o = new THREE.Group(); o.position.set(b.x, b.y, b.z);
    const tex = stripeTex('#ffffff', '#ff4646', 12); tex.repeat.set(b.len / 2.6, 1);
    for (let k = 0; k < b.arms; k++) { const arm = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r, b.len, 12, 1).rotateX(Math.PI / 2).translate(0, 0, b.len / 2), lam({ map: tex })); arm.rotation.y = k * TAU / b.arms; arm.castShadow = !this.touch; o.add(arm); }
    o.add(new THREE.Mesh(new THREE.CylinderGeometry(b.r * 1.8, b.r * 1.8, b.r * 2.6, 14), lam({ color: 0x2a3142 })));
    this.lvl.add(o); return { b, o };
  });
  this.pends = L.pends.map(h => {
    const o = new THREE.Group(); o.position.set(h.x, h.y, h.z);
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, h.L, 6).translate(0, -h.L / 2, 0), lam({ color: 0x6b5a4a })); o.add(rope);
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(h.r, 1), lam({ color: 0x9fe6ff, flatShading: true })); ball.position.y = -h.L; ball.castShadow = !this.touch; o.add(ball);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12, 0.4, 0.4), lam({ color: 0x3b4458 })); this.lvl.add(beam); beam.position.set(h.x, h.y + 0.1, h.z);
    for (const sx of [-6, 6]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, h.y + 2.2, 0.4), lam({ color: 0x3b4458 })); p.position.set(h.x + sx, (h.y + 0.3) / 2 - 1, h.z); this.lvl.add(p); }
    this.lvl.add(o); return { h, o };
  });
  this.rolls = L.rolls.map(h => { const o = new THREE.Mesh(new THREE.IcosahedronGeometry(h.r, 2), lam({ color: 0xffffff, flatShading: true })); o.castShadow = !this.touch; this.lvl.add(o); return { h, o }; });
  for (const b of L.bumps) { const tex = stripeTex('#ffffff', '#ff7a1a', 8); const o = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r * 1.05, b.h, 18), lam({ map: tex })); o.position.set(b.x, b.y + b.h / 2, b.z); o.castShadow = !this.touch; this.lvl.add(o); const cap = new THREE.Mesh(new THREE.SphereGeometry(b.r, 16, 8, 0, TAU, 0, Math.PI / 2), lam({ color: 0xff7a1a })); cap.position.set(b.x, b.y + b.h, b.z); this.lvl.add(cap); }
  this.padMeshes = L.pads.map(q => { const o = new THREE.Mesh(new THREE.CylinderGeometry(q.r, q.r * 1.1, 0.16, 24), new THREE.MeshBasicMaterial({ color: 0x4df0ff })); o.position.set(q.x, q.y + 0.08, q.z); this.lvl.add(o); return o; });
  // прапорці контрольних точок і фінішна арка
  const flagM = lam({ color: 0x3cd28a }), poleM = lam({ color: 0xf0f4ff });
  L.cps.forEach((c, i) => { if (!i || L.kind !== 'race') return; for (const sx of [-1, 1]) { const x = c.x + sx * 6.7, p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), poleM); p.position.set(x, c.y + 1.3, c.z - 2.6); this.lvl.add(p); const f = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), flagM); f.material.side = THREE.DoubleSide; f.position.set(x + 0.45 * -sx, c.y + 2.3, c.z - 2.6); this.lvl.add(f); } });
  if (L.fin != null) {
    const m = lam({ color: 0xffffff }), ct = checkTex();
    for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 5.5, 0.7), m); p.position.set(sx * 8, 2.75, L.fin); p.castShadow = true; this.lvl.add(p); }
    const ban = new THREE.Mesh(new THREE.BoxGeometry(16.7, 1.3, 0.3), [m, m, m, m, lam({ map: ct }), lam({ map: ct })]); ban.position.set(0, 5.1, L.fin); this.lvl.add(ban);
  }
  this.frame(0, 0);
};
const _P = {}, _Q = {};
View.prototype.frame = function (t, dt) {
  this.t = t; this.water.material.uniforms.uT.value = t;
  if (!this.L) return;
  for (const p of this.parts) {
    const s = p.s; C.pose(s, t, _P); const o = p.o;
    o.visible = _P.on || _P.y > s.y - C.SINK + 0.2;
    o.position.set(_P.x + (_P.warn ? Math.sin(t * 60) * 0.05 * _P.warn : 0), _P.y, _P.z); o.rotation.y = _P.yaw;
    if (p.mat) { const w = _P.warn; p.mat.color.setRGB(1, 1 - w * 0.62, 1 - w * 0.7); }
  }
  for (const b of this.bars) { b.o.visible = C.barOn(b.b, t) || !b.b.from || t > b.b.from - 3; b.o.rotation.y = C.barAngle(b.b, t); if (b.b.from && t < b.b.from) b.o.position.y = b.b.y - Math.max(0, Math.min(3, b.b.from - t)) * 1.2; else b.o.position.y = b.b.y; }
  for (const p of this.pends) { C.pendPos(p.h, t, _Q); p.o.rotation.z = _Q.a; }
  for (const r of this.rolls) { C.rollPos(r.h, t, _Q); r.o.position.set(_Q.x, _Q.y, _Q.z); r.o.rotation.x = -(_Q.z / r.h.r); r.o.scale.setScalar(Math.max(0.01, _Q.k)); }
  for (const m of this.padMeshes) m.material.color.setHSL(0.52, 1, 0.55 + Math.sin(t * 6) * 0.1);
  for (let i = this.splashes.length - 1; i >= 0; i--) { const s = this.splashes[i]; s.k += dt / 0.9; if (s.k >= 1) { this.scene.remove(s.o); s.o.geometry.dispose(); this.splashes.splice(i, 1); continue; } s.o.scale.setScalar(0.4 + s.k * 2.6); s.o.material.opacity = 0.8 * (1 - s.k); }
};
View.prototype.splash = function (x, z) {
  const o = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false })); o.position.set(x, C.WATER + 0.25, z); this.scene.add(o); this.splashes.push({ o, k: 0 });
};

// ── натовп ──
// list: [{x,y,z,yaw,st,col (THREE.Color),ph (фаза анімації),sp (швидкість)}] — малюються в такому порядку
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Mp = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), Sx = new THREE.Vector3(1, 1, 1);
View.prototype.crowd = function (list) {
  const n = Math.min(list.length, this.cap), t = this.t, L = this.L;
  for (let i = 0; i < n; i++) {
    const p = list[i], st = p.st, ph = p.ph || 0, run = st === 1, air = st === 2, slide = st === 3, stun = st === 4;
    let roll = 0, pitch = 0, bob = 0, flap = 0.25, step = 0;
    if (run) { const w = t * 13 + ph; roll = Math.sin(w) * 0.17; bob = Math.abs(Math.sin(w)) * 0.06; flap = 0.5 + Math.sin(w) * 0.15; step = Math.sin(w); }
    else if (air) { flap = 1.25 + Math.sin(t * 24 + ph) * 0.35; pitch = 0.12; }
    else if (slide) { pitch = 1.45; bob = 0.34; flap = 1.35; }
    else if (stun) { roll = Math.sin(t * 9 + ph) * 0.6; pitch = -0.25 + Math.sin(t * 7) * 0.2; flap = 1.4; }
    else { roll = Math.sin(t * 2 + ph) * 0.04; flap = 0.22 + Math.sin(t * 3 + ph) * 0.05; }
    E.set(pitch, p.yaw, roll, 'YXZ'); Q.setFromEuler(E);
    V.set(p.x, p.y + bob, p.z); M.compose(V, Q, Sx);
    // при ковзанні пінгвін лежить: обертаємо довкола середини тулуба, а не ніг
    if (slide) { M2.makeTranslation(0, -0.5, 0); Mp.makeTranslation(0, 0.18, 0); M.multiply(Mp); }
    this.pBody.setMatrixAt(i, M); this.pBody.setColorAt(i, p.col);
    for (const [im, sx] of [[this.pFl, -1], [this.pFr, 1]]) { E.set(0, 0, sx * flap, 'XYZ'); Q.setFromEuler(E); Mp.compose(V.set(sx * 0.36, 0.74, -0.02), Q, Sx); M2.multiplyMatrices(M, Mp); im.setMatrixAt(i, M2); }
    for (const [im, sx] of [[this.pLl, -1], [this.pLr, 1]]) { Mp.makeTranslation(sx * 0.15, slide ? 0.1 : Math.max(0, sx * step) * 0.08, slide ? -0.55 : sx * step * 0.12); M2.multiplyMatrices(M, Mp); im.setMatrixAt(i, M2); }
    // тінь-пляма на найближчій опорі
    const g = L ? C.support(L, p.x, p.z, p.y + 0.1, t) : -1;
    if (g >= 0) { const s = L.solids[g]; C.pose(s, t, _P); const c = Math.cos(_P.yaw), sn = Math.sin(_P.yaw), lz = (p.x - _P.x) * sn + (p.z - _P.z) * c, gy = _P.y + C.topAt(s, lz), k = Math.max(0.35, 1 - (p.y - gy) * 0.18); M.compose(V.set(p.x, gy + 0.04, p.z), Q.identity(), V2.set(k, 1, k)); }
    else M.compose(V.set(0, -50, 0), Q.identity(), Sx);
    this.blob.setMatrixAt(i, M);
  }
  for (const im of [this.pBody, this.pFl, this.pFr, this.pLl, this.pLr, this.blob]) { im.count = n; im.instanceMatrix.needsUpdate = true; }
  if (this.pBody.instanceColor) this.pBody.instanceColor.needsUpdate = true;
};
const V2 = new THREE.Vector3();
View.prototype.render = function (focus) {
  if (focus) { const s = this.sun; s.position.set(focus.x - 30, focus.y + 55, focus.z - 40); s.target.position.set(focus.x, focus.y, focus.z); s.target.updateMatrixWorld(); }
  this.R.render(this.scene, this.camera);
};
// екранні координати точки (для підписів ніків); null — за камерою
const _v = new THREE.Vector3();
View.prototype.project = function (x, y, z, w, h) { _v.set(x, y, z).project(this.camera); if (_v.z > 1) return null; return [(_v.x + 1) / 2 * w, (1 - _v.y) / 2 * h]; };

// колір гравця з ніка: насичені, добре видні на снігу
View.hue = nick => { let h = 0; for (const ch of String(nick).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 360; };
View.color = nick => new THREE.Color().setHSL(View.hue(nick) / 360, 0.85, 0.52);
View.css = nick => 'hsl(' + View.hue(nick) + ',85%,62%)';
window.RunView = View;
})();
