/* ══════════════════════════════════════════════════════════════
   brcore.js — спільний 3D-рушій Батл Рояля 2.0 (лобі на острові + фінал на арені).
   Моделі — власні, з Blender (blender/br_build.py → public/models/br/*).
   window.BR3 = {
     loadKit(), loadIsland(), loadArena()           — GLB/JSON (кешуються)
     tintMat(), zoneMat(base)                       — матеріали: «фарба гравця», тонування зони/червоної зони/сітки
     Crowd                                          — бійці: InstancedMesh на кожну частину тіла, процедурна анімація
     Ragdoll                                        — верле-ragdoll (7 точок), падіння, вибухи, стіни
     Debris                                         — тверді уламки (дошки ящиків, гвинтівки)
     Fx                                             — мультяшні частинки: вогонь, дим, іскри, трасери, блискавки, конфеті
     Labels                                         — ніки/HP на 2D-канві поверх 3D
     snd(name, vol, rate)                           — звуки ElevenLabs через KPS
     hue(nick), colorOf(nick)
   }
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
const V = '20261209i';
const BASE = '/assets/models/br/';
const cache = {};
function loadGLB(name) {
  return cache[name] || (cache[name] = new Promise((res, rej) => new THREE.GLTFLoader().load(BASE + name + '?v=' + V, res, undefined, rej)));
}
function loadJSON(name) { return cache[name] || (cache[name] = fetch(BASE + name + '?v=' + V).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })); }

// ── кольори гравців ──
function hue(s) { let h = 2166136261; s = String(s).toLowerCase(); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 360; }
function colorOf(nick) { return new THREE.Color().setHSL(hue(nick) / 360, 0.78, 0.55); }
function cssOf(nick) { return 'hsl(' + hue(nick) + ',78%,60%)'; }

// ── звук ──
const SND = ['br-shot', 'br-shot2', 'br-boom', 'br-zap', 'br-chute', 'br-land', 'br-zone', 'br-siren', 'br-whistle', 'br-crate', 'br-hit', 'br-win', 'br-plane', 'br-clink', 'br-death', 'br-beep', 'br-go',
  'br-step1', 'br-step2', 'br-step3', 'br-step4', 'br-magout', 'br-magin', 'br-bolt', 'br-empty', 'br-hurt', 'br-heart', 'br-whiz', 'br-ping', 'br-jland', 'br-pin', 'br-ads', 'br-kill'];
// фонові петлі: назва → довжина петлі, с (див. KPS.loop)
const LOOPS = { 'br-amb': 26, 'br-storm': 9 };
let sndLoaded = false;
function sndInit() { if (sndLoaded || !window.KPS) return; sndLoaded = true; SND.forEach(n => KPS.load(n)); }
const lastSnd = {};
function snd(name, vol, rate, minGap, pan) {
  if (!window.KPS) return;
  const now = performance.now();
  if (minGap && lastSnd[name] && now - lastSnd[name] < minGap) return;
  lastSnd[name] = now;
  KPS.play(name, vol == null ? 0.7 : vol, rate || 1, pan || 0);
}
// фонова петля (атмосфера острова, гул бурі): одна на назву; гучність міняємо плавно
const loops = {};
function sndLoop(name, vol, smooth) {
  if (!window.KPS || !KPS.loop) return;
  let h = loops[name];
  if (!h) { if (!(vol > 0)) return; h = loops[name] = KPS.loop(name, 0, LOOPS[name]); }
  if (Math.abs(h.vol - vol) > 0.004) h.set(vol, smooth || 0.4);
}
function sndLoopStop(name) { const h = loops[name]; if (h) { h.stop(); delete loops[name]; } }

// ── матеріали ──
function patchColor(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', [
    '#include <color_vertex>',
    '#if defined( USE_COLOR ) && defined( USE_INSTANCING_COLOR )',
    '  vColor.xyz = color.xyz;',
    '  if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = instanceColor.xyz;',
    '#endif'].join('\n'));
}
// бійці: вершинні кольори; пурпурні вершини фарбуються кольором гравця, решта (шкіра, чоботи, зброя) — як є
function tintMat(extra) {
  const m = new THREE.MeshLambertMaterial(Object.assign({ vertexColors: true }, extra || {}));
  m.onBeforeCompile = patchColor;
  return m;
}
/* рельєф/споруди: + зона (фіолетовий шторм зовні), край зони, червона зона, сітка, підсвітка клітинки, тіні хмар, вітер */
const ZU = {
  uTime: { value: 0 }, uZone: { value: new THREE.Vector4(0, 0, 999, 0) },       // cx, cz, r, увімк
  uRed: { value: new THREE.Vector4(0, 0, 0, 0) },                               // cx, cz, r, сила
  uGrid: { value: 0 }, uHover: { value: new THREE.Vector2(-9, -9) }, uZoneSq: { value: 0 },   // uZoneSq=1 — зона й червона зона квадратні (лобі)
  uCell: { value: 16 }, uHalf: { value: 80 },                                    // сітка: клітинка й пів-сторони поля (з island3.json)
  uFog: { value: new THREE.Color(0.40, 0.68, 0.91) },                            // колір обрію: туман сцени, небо й далека вода — один
  uSun: { value: new THREE.Vector3(-0.5, 0.8, 0.33).normalize() },
};
const GLSL_NOISE = [
  'float brHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
  'float brNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
  '  return mix(mix(brHash(i), brHash(i + vec2(1.0, 0.0)), f.x), mix(brHash(i + vec2(0.0, 1.0)), brHash(i + vec2(1.0, 1.0)), f.x), f.y); }'].join('\n');
// вітер: верхівки дерев, кущі й трава гойдаються (фаза — від місця інстанса, амплітуда — від висоти вершини)
const GLSL_SWAY = [
  '#ifdef USE_INSTANCING',
  '  vec2 brIp = instanceMatrix[3].xz; float brH = max(position.y, 0.0);',
  '  float brPh = uTime * 1.5 + brIp.x * 0.31 + brIp.y * 0.23, brA = brH * 0.012 + brH * brH * 0.0035;',
  '  transformed.x += sin(brPh) * brA + sin(brPh * 2.7 + position.z * 1.3) * brA * 0.25;',
  '  transformed.z += cos(brPh * 0.8) * brA * 0.7;',
  '#endif'].join('\n');
// домішка до будь-якого матеріалу three (Lambert/Standard): o.grid — сітка, o.detail — зернистість ґрунту, o.sway — вітер
function zonePatch(sh, o) {
  o = o || {};
  Object.assign(sh.uniforms, ZU);
  if (o.splat) for (const k in o.splat) sh.uniforms[k] = { value: o.splat[k] };
  sh.vertexShader = 'varying vec3 vWPos;\nuniform float uTime;\n' + (o.splat ? 'attribute vec4 aSplat; attribute float aForest; varying vec4 vSplat; varying float vForest; varying vec3 vWN;\n' : '') + sh.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>' + (o.sway ? '\n' + GLSL_SWAY : ''))
    .replace('#include <project_vertex>', [
      '#include <project_vertex>',
      '#ifdef USE_INSTANCING',
      '  vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;',
      '#else',
      '  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      '#endif',
      (o.splat ? 'vSplat = aSplat; vForest = aForest; vWN = normalize(mat3(modelMatrix) * normal);' : '')].join('\n'));
  let fs = sh.fragmentShader;
  // «детальна» текстура: множник довкола 0.5 (0.5 = без змін) поверх вершинного кольору — палітра лишається своя
  if (o.tex2) fs = fs.replace('#include <map_fragment>', '#ifdef USE_MAP\n  vec4 texelColor = texture2D(map, vUv);\n  diffuseColor *= vec4(texelColor.rgb * 2.0, texelColor.a);\n#endif');
  // листя-картки: світло не залежить від боку картки, трохи просвічує
  if (o.leaf) fs = fs.replace('reflectedLight.indirectDiffuse += ( gl_FrontFacing ) ? vIndirectFront : vIndirectBack;', 'reflectedLight.indirectDiffuse += vIndirectFront;')
    .replace('reflectedLight.directDiffuse = ( gl_FrontFacing ) ? vLightFront : vLightBack;', 'reflectedLight.directDiffuse = vLightFront + vLightBack * 0.25;');
  // рельєф: шість текстур змішуються вагами з вершин (трава → ліс → ґрунт → пісок → скеля → сніг); скеля — з трьох боків (без розтягів на схилах)
  if (o.splat) fs = fs.replace('#include <color_fragment>', [
    '#include <color_fragment>',
    '{ vec2 tp = vWPos.xz;',
    '  vec3 dG = texture2D(tGrass, tp * 0.31).rgb, dM = texture2D(tGrass, tp * 0.027 + 0.37).rgb;',
    '  vec3 dF = texture2D(tForest, tp * 0.26).rgb, dD = texture2D(tDirt, tp * 0.3).rgb, dS = texture2D(tSand, tp * 0.36).rgb, dN = texture2D(tSnow, tp * 0.3).rgb;',
    '  vec3 wn = abs(normalize(vWN)); wn = wn * wn; wn = wn * wn; wn /= (wn.x + wn.y + wn.z);',
    '  vec3 dR = texture2D(tRock, vWPos.zy * 0.2).rgb * wn.x + texture2D(tRock, tp * 0.2).rgb * wn.y + texture2D(tRock, vWPos.xy * 0.2).rgb * wn.z;',
    '  vec3 det = mix(dG, dF, vForest);',
    '  det = mix(det, dD, vSplat.z); det = mix(det, dS, vSplat.y); det = mix(det, dR, vSplat.x); det = mix(det, dN, vSplat.w);',
    '  det = (det - 0.5) * 1.25 + 0.5;',
    '  det *= mix(vec3(1.0), dM * 2.0, 0.6 * (1.0 - max(vSplat.x, vSplat.w)));',
    '  diffuseColor.rgb *= det * 2.0; }'].join('\n'));
  sh.fragmentShader = ['varying vec3 vWPos;', (o.splat ? 'uniform sampler2D tGrass, tForest, tDirt, tSand, tRock, tSnow; varying vec4 vSplat; varying float vForest; varying vec3 vWN;' : ''), 'uniform float uTime; uniform vec4 uZone; uniform vec4 uRed; uniform float uGrid; uniform vec2 uHover; uniform float uZoneSq; uniform float uCell; uniform float uHalf;',
    GLSL_NOISE,
    'float zd(vec2 p, vec2 c, float r) { vec2 d = abs(p - c); return uZoneSq > 0.5 ? max(d.x, d.y) - r : length(p - c) - r; }'].join('\n') + '\n' +
    fs.replace('#include <tonemapping_fragment>', [
      'vec3 col = gl_FragColor.rgb;',
      (o.detail ? 'col *= 0.9 + 0.2 * (brNoise(vWPos.xz * 0.8) * 0.6 + brNoise(vWPos.xz * 3.3) * 0.4);' : ''),
      // тіні хмар повільно пливуть островом
      'col *= 1.0 - 0.2 * smoothstep(0.52, 0.8, brNoise(vWPos.xz * 0.02 + uTime * vec2(0.014, 0.008)));',
      (o.grid ? [
        'if (uGrid > 0.5 && abs(vWPos.x) < uHalf && abs(vWPos.z) < uHalf) {',
        '  vec2 gq = (vWPos.xz + uHalf) / uCell;',
        '  vec2 g = abs(fract(gq + 0.5) - 0.5) * uCell;',
        '  vec2 fw = fwidth(vWPos.xz) * 1.2;',
        '  float ln = 1.0 - min(smoothstep(0.07, 0.07 + fw.x, g.x), smoothstep(0.07, 0.07 + fw.y, g.y));',
        '  col = mix(col, vec3(1.0), ln * 0.36 * smoothstep(-1.0, -0.2, vWPos.y));',
        '  vec2 cell = floor(gq);',
        '  if (cell.x == uHover.x && cell.y == uHover.y) col = mix(col, vec3(1.0, 0.92, 0.45), 0.26);',
        '}'].join('\n') : ''),
      'if (uZone.w > 0.5) {',
      '  float dz = zd(vWPos.xz, uZone.xy, uZone.z);',
      '  if (dz > 0.0) {',
      // шторм: рельєф лишається читабельним (яскравість зберігається), але все тоне в темному фіолеті з рухомими пасмами
      '    float l = dot(col, vec3(0.3, 0.59, 0.11));',
      '    float n = brNoise(vWPos.xz * 0.09 + vec2(uTime * 0.22, -uTime * 0.15));',
      '    float n2 = brNoise(vWPos.xz * 0.33 - vec2(uTime * 0.35, uTime * 0.27));',
      '    vec3 st = mix(vec3(0.07, 0.035, 0.2), vec3(0.17, 0.08, 0.40), n) * (0.3 + min(l, 0.8) * 0.9);',
      '    st += vec3(0.45, 0.28, 0.95) * smoothstep(0.62, 0.8, n * 0.55 + n2 * 0.45) * 0.12;',
      '    col = mix(col, st, 0.82);',
      '  }',
      '  col += vec3(0.55, 0.35, 1.0) * exp(-abs(dz) * 0.9) * 0.55;',
      '}',
      'if (uRed.w > 0.001) {',
      '  float dr = zd(vWPos.xz, uRed.xy, uRed.z);',
      '  if (dr < 0.0) {',
      '    float st = step(0.5, fract((vWPos.x + vWPos.z) * 0.18 + uTime * 0.9));',
      '    col = mix(col, vec3(1.0, 0.12, 0.08), uRed.w * (0.5 + 0.22 * st));',
      '  }',
      '  col += vec3(1.0, 0.25, 0.15) * exp(-abs(dr) * 0.8) * uRed.w * 1.3;',
      '}',
      'gl_FragColor.rgb = col;',
      '#include <tonemapping_fragment>'].join('\n'));
}
function propMat(m, o) {
  o = o || {};
  m.extensions = Object.assign(m.extensions || {}, { derivatives: true });
  m.onBeforeCompile = sh => zonePatch(sh, o);
  m.customProgramCacheKey = () => 'brz' + (o.grid ? 'g' : '') + (o.detail ? 'd' : '') + (o.sway ? 's' : '') + (o.splat ? 'p' : '') + (o.tex2 ? 't' : '') + (o.leaf ? 'l' : '');
  return m;
}
function zoneMat(opts) {
  opts = opts || {};
  return propMat(new THREE.MeshLambertMaterial({ vertexColors: true, side: opts.side || THREE.FrontSide }), opts);
}
// текстури острова (Poly Haven, CC0; зведені до «множника» — tools/br_textures.py): рельєф t_*, поверхні споруд p_*, атлас листя
const TEXS = {};
const TEX_LIST = ['t_grass.jpg', 't_forest.jpg', 't_rock.jpg', 't_sand.jpg', 't_dirt.jpg', 't_snow.jpg', 'p_wood.jpg', 'p_bark.jpg', 'p_stone.jpg', 'p_plaster.jpg', 'p_metal.jpg', 'p_roof.jpg',
  'p_fabric.jpg', 'p_thatch.jpg', 'p_rockface.jpg', 'leaves.webp'];
const CLASS_TEX = { wood: 'p_wood', bark: 'p_bark', stone: 'p_stone', rock: 'p_rockface', plaster: 'p_plaster', metal: 'p_metal', roof: 'p_roof', fabric: 'p_fabric', thatch: 'p_thatch', grass: 't_grass', leaf: 'leaves' };
function loadTex() {
  return cache.__tex || (cache.__tex = Promise.all(TEX_LIST.map(f => new Promise(res => new THREE.TextureLoader().load(BASE + 'tex/' + f + '?v=' + V, t => {
    const n = f.replace(/\..*$/, '');
    t.flipY = false; t.anisotropy = 4;                                   // UV із glTF: v згори вниз
    if (n !== 'leaves') t.wrapS = t.wrapT = THREE.RepeatWrapping;
    TEXS[n] = t; res();
  }, undefined, () => res())))));                                        // не завантажилась — поверхня лишиться гладкою, без текстури
}
// вода: прозора мілина (видно дно), бірюза → синь із глибиною, рухома піна вздовж берега, відблиски; далеко — тане в обрії
function waterMat(hTex, e) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: ZU.uTime, uH: { value: hTex }, uE: { value: e }, uZone: ZU.uZone, uZoneSq: ZU.uZoneSq, uFog: ZU.uFog },
    transparent: true,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: [
      'uniform float uTime; uniform sampler2D uH; uniform float uE; uniform vec4 uZone; uniform float uZoneSq; uniform vec3 uFog; varying vec3 vW;',
      GLSL_NOISE,
      'void main(){',
      '  vec2 uv = (vW.xz + uE) / (2.0 * uE);',
      '  float h = -4.0; if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) h = texture2D(uH, uv).r * 6.0 - 4.0;',
      '  float sh = -h, depth = clamp(sh / 3.2, 0.0, 1.0);',
      '  vec2 p = vW.xz;',
      '  float n1 = brNoise(p * 0.3 + vec2(uTime * 0.32, uTime * 0.2)), n2 = brNoise(p * 0.85 - vec2(uTime * 0.28, -uTime * 0.36));',
      '  float wv = n1 * 0.65 + n2 * 0.35;',
      '  vec3 c = mix(vec3(0.10, 0.62, 0.62), vec3(0.035, 0.36, 0.62), smoothstep(0.0, 0.5, depth));',
      '  c = mix(c, vec3(0.022, 0.2, 0.5), smoothstep(0.45, 1.0, depth));',
      '  c += (wv - 0.5) * 0.07;',
      '  c += vec3(0.22) * smoothstep(0.78, 0.9, brNoise(p * 1.1 + vec2(uTime * 0.7, -uTime * 0.5)) * (0.6 + 0.4 * n1)) * (0.25 + 0.75 * depth);',
      '  float edge = smoothstep(0.26, 0.02, sh + (wv - 0.5) * 0.22);',
      '  float band = smoothstep(0.34, 0.16, abs(fract(sh * 1.5 - uTime * 0.3 + wv * 0.6) - 0.5)) * smoothstep(1.25, 0.2, sh) * (0.35 + 0.65 * n2);',
      '  float foam = clamp(edge + band * 0.6, 0.0, 1.0);',
      '  c = mix(c, vec3(1.25), foam * 0.85);',
      // під гострим кутом (вид від першої особи) вода майже непрозора, згори — видно дно на мілині
      '  float graz = 1.0 - clamp((cameraPosition.y - vW.y) / max(length(cameraPosition - vW), 0.001), 0.0, 1.0);',
      '  float a = max(mix(0.5, 0.97, smoothstep(0.0, 0.55, depth)), foam); a = max(a, 0.5 + 0.45 * graz * graz);',
      '  vec2 zq = abs(vW.xz - uZone.xy); float zdd = uZoneSq > 0.5 ? max(zq.x, zq.y) : length(vW.xz - uZone.xy);',
      '  if (uZone.w > 0.5 && zdd > uZone.z) { c = mix(c, vec3(0.16, 0.07, 0.42) * (0.7 + 0.6 * n1), 0.78); a = max(a, 0.9); }',
      '  float far = smoothstep(260.0, 640.0, length(vW.xz - cameraPosition.xz));',
      '  c = mix(c, uFog, far); a = max(a, far);',
      '  gl_FragColor = vec4(c, a);',
      '  #include <tonemapping_fragment>',
      '  #include <encodings_fragment>',
      '}'].join('\n'),
  });
}
// небо: купол навколо камери — градієнт до обрію, сонце з ореолом, легкі хмари
function makeSky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    uniforms: { uTime: ZU.uTime, uFog: ZU.uFog, uSun: ZU.uSun }, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform float uTime; uniform vec3 uFog; uniform vec3 uSun; varying vec3 vD;',
      GLSL_NOISE,
      'float brFbm(vec2 p) { return brNoise(p) * 0.5 + brNoise(p * 2.03 + 7.1) * 0.27 + brNoise(p * 4.1 + 3.3) * 0.15 + brNoise(p * 8.3) * 0.08; }',
      'void main(){',
      '  vec3 d = normalize(vD); float y = d.y;',
      '  vec3 c = mix(uFog, vec3(0.16, 0.42, 0.86), smoothstep(0.0, 0.3, y));',
      '  c = mix(c, vec3(0.045, 0.2, 0.72), smoothstep(0.2, 0.9, y));',
      '  float sd = max(dot(d, uSun), 0.0);',
      '  c += vec3(1.0, 0.86, 0.55) * (pow(sd, 420.0) * 3.0 + pow(sd, 14.0) * 0.16);',
      '  if (y > 0.0) {',
      '    vec2 q = d.xz / (y + 0.14) * 0.9 + vec2(uTime * 0.006, uTime * 0.003);',
      '    float cl = smoothstep(0.5, 0.74, brFbm(q)) * smoothstep(0.0, 0.16, y);',
      '    c = mix(c, vec3(1.1) - 0.25 * smoothstep(0.6, 0.9, brFbm(q + 0.35)), cl * 0.92);',
      '  }',
      '  gl_FragColor = vec4(c, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <encodings_fragment>',
      '}'].join('\n'),
  }));
  m.renderOrder = -100; m.frustumCulled = false; m.scale.setScalar(380);
  return m;
}
// стіна зони: прозорий циліндр з біжучими смугами
function zoneWall(square) {
  // square: 4 грані, повернуті на 45° — квадрат із півстороною 1/√2 (масштабувати на half·√2)
  const geo = square ? new THREE.CylinderGeometry(1, 1, 1, 4, 1, true).rotateY(Math.PI / 4) : new THREE.CylinderGeometry(1, 1, 1, 96, 1, true);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: ZU.uTime, uCol: { value: new THREE.Color(0.62, 0.38, 1.0) }, uSeg: { value: square ? 1 : 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: [
      'uniform float uTime; uniform vec3 uCol; uniform float uSeg; varying vec2 vUv;',
      'void main(){',
      '  float st = 0.5 + 0.5 * sin(vUv.x * (uSeg > 0.5 ? 120.0 : 380.0) + vUv.y * 14.0 - uTime * 4.0);',
      '  float hx = 0.5 + 0.5 * sin(vUv.y * 30.0 - uTime * 2.5);',
      '  float a = (1.0 - vUv.y) * (0.22 + 0.25 * st * hx) + smoothstep(0.08, 0.0, vUv.y) * 0.5;',
      '  gl_FragColor = vec4(uCol * a, a);',
      '}'].join('\n'),
  });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = 5; m.frustumCulled = false;
  return m;
}

// ── завантаження ──
let KIT = null;
function loadKit() {
  if (KIT) return Promise.resolve(KIT);
  return loadGLB('kit.glb').then(g => {
    const geo = {};
    g.scene.traverse(o => { if (o.isMesh) { o.updateMatrixWorld(true); const gg = o.geometry.clone(); gg.applyMatrix4(o.matrixWorld); geo[o.name.replace(/^BR_/, '')] = gg; } });
    // GLTF кладе об'єкт у вузол з тим самим іменем; якщо меш названо інакше — беремо ім'я батька
    if (!geo.Torso) g.scene.traverse(o => { if (o.isMesh && o.parent && /^BR_/.test(o.parent.name)) geo[o.parent.name.replace(/^BR_/, '')] = geo[o.parent.name.replace(/^BR_/, '')] || o.geometry; });
    KIT = { geo };
    return KIT;
  });
}

// ── бійці ──
const PARTS = ['LegL', 'LegR', 'Torso', 'Head', 'ArmL', 'ArmR', 'Gun'];
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(),
  _s = new THREE.Vector3(), _e = new THREE.Euler(), _up = new THREE.Vector3(0, 1, 0);
const M = { root: new THREE.Matrix4(), torso: new THREE.Matrix4(), part: {} };
PARTS.forEach(p => M.part[p] = new THREE.Matrix4());
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
function mT(x, y, z) { return _t.makeTranslation(x, y, z); }
function rx(a) { return _r.makeRotationX(a); }
function ry(a) { return _r.makeRotationY(a); }
function rz(a) { return _r.makeRotationZ(a); }

class Crowd {
  constructor(scene, cap, opts) {
    opts = opts || {};
    this.cap = cap; this.list = [];
    this.mat = tintMat();
    this.meshes = {};
    for (const p of PARTS) {
      const im = new THREE.InstancedMesh(KIT.geo[p], this.mat, cap);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = !!opts.shadows; im.receiveShadow = false; im.frustumCulled = false;
      for (let i = 0; i < cap; i++) { im.setMatrixAt(i, ZERO); im.setColorAt(i, new THREE.Color(1, 1, 1)); }
      im.count = 0;
      scene.add(im); this.meshes[p] = im;
    }
    this.chute = new THREE.InstancedMesh(KIT.geo.Chute, tintMat({ side: THREE.DoubleSide }), cap);
    this.chute.frustumCulled = false; this.chute.count = 0;
    for (let i = 0; i < cap; i++) { this.chute.setMatrixAt(i, ZERO); this.chute.setColorAt(i, new THREE.Color(1, 1, 1)); }
    scene.add(this.chute);
    this.crown = new THREE.Mesh(KIT.geo.Crown, tintMat()); this.crown.visible = false; this.crown.matrixAutoUpdate = false; scene.add(this.crown);
  }
  add(f) {
    if (this.list.length >= this.cap) return null;
    f.slot = this.list.length; this.list.push(f);
    f.col = f.col || new THREE.Color(1, 1, 1);
    for (const p of PARTS) this.meshes[p].setColorAt(f.slot, f.col);
    this.chute.setColorAt(f.slot, f.col);
    for (const p of PARTS) { this.meshes[p].count = this.list.length; this.meshes[p].instanceColor.needsUpdate = true; }
    this.chute.count = this.list.length; this.chute.instanceColor.needsUpdate = true;
    return f;
  }
  clear() { this.list = []; for (const p of PARTS) this.meshes[p].count = 0; this.chute.count = 0; this.crown.visible = false; }
  recolor(f, c) { f.col = c; for (const p of PARTS) { this.meshes[p].setColorAt(f.slot, c); this.meshes[p].instanceColor.needsUpdate = true; } }
  dispose() { for (const p of PARTS) { this.meshes[p].parent && this.meshes[p].parent.remove(this.meshes[p]); } this.chute.parent && this.chute.parent.remove(this.chute); }
  /* поза бійця f: {x,y,z,yaw,s, mode, ph (фаза кроку), aim (0..1), pitch, lean, chute (0..1), wave, hide, rag, gunOff} */
  pose(f, t) {
    const s = f.s || 1, i = f.slot;
    if (f.hide) { for (const p of PARTS) this.meshes[p].setMatrixAt(i, ZERO); this.chute.setMatrixAt(i, ZERO); return; }
    if (f.rag) { f.rag.write(this, i, s); this.chute.setMatrixAt(i, ZERO); if (f.crown) this.crown.visible = false; return; }
    const mode = f.mode || 'stand';
    let legL = 0, legR = 0, armLx = 0, armRx = 0, armLz = 0.08, armRz = -0.08, bob = 0, lean = f.lean || 0, look = 0;
    const aim = f.aim || 0;
    if (mode === 'walk' || mode === 'run') {
      const k = mode === 'run' ? 0.85 : 0.55, sw = Math.sin(f.ph || 0);
      legL = sw * k; legR = -sw * k; armLx = -sw * k * 0.9; armRx = sw * k * 0.9;
      bob = Math.abs(Math.cos(f.ph || 0)) * 0.07; lean += mode === 'run' ? 0.12 : 0.04;
    } else if (mode === 'stand') {
      bob = Math.sin(t * 2 + i) * 0.012; look = Math.sin(t * 0.5 + i * 1.7) * 0.4;
    } else if (mode === 'chute') {
      const sw = Math.sin(t * 3 + i);
      legL = 0.25 + sw * 0.15; legR = 0.25 - sw * 0.15; armLz = -2.65; armRz = 2.65; armLx = 0.1; armRx = 0.1;
    } else if (mode === 'win') {
      const w = Math.sin(t * 7);
      armLz = -2.55 - w * 0.25; armRz = 2.55 - w * 0.25; bob = Math.max(0, Math.sin(t * 5)) * 0.35; look = 0;
    } else if (mode === 'crouch') {
      legL = -0.9; legR = -0.2; bob = -0.32; lean += 0.25;
    } else if (mode === 'fall') {
      const sw = Math.sin(t * 9 + i);
      legL = sw * 0.6; legR = -sw * 0.6; armLz = -2.2 + sw * 0.4; armRz = 2.2 + sw * 0.4;
    }
    if (aim > 0) {   // гвинтівка до плеча
      armRx = armRx * (1 - aim) + (-1.5 + (f.pitch || 0)) * aim; armRz = armRz * (1 - aim) + (-0.18) * aim;
      armLx = armLx * (1 - aim) + (-1.42 + (f.pitch || 0)) * aim; armLz = armLz * (1 - aim) + 0.62 * aim;
      look *= (1 - aim);
    }
    _q.setFromAxisAngle(_up, f.yaw || 0); _s.set(s, s, s); _v.set(f.x, f.y, f.z);
    M.root.compose(_v, _q, _s);
    const hy = 0.95 + bob;
    const T = M.torso.copy(M.root).multiply(mT(0, hy, 0)).multiply(rx(lean));
    this.meshes.Torso.setMatrixAt(i, T);
    _m.copy(M.root).multiply(mT(-0.16, hy, 0)).multiply(rx(legL)); this.meshes.LegL.setMatrixAt(i, _m);
    _m.copy(M.root).multiply(mT(0.16, hy, 0)).multiply(rx(legR)); this.meshes.LegR.setMatrixAt(i, _m);
    _m.copy(T).multiply(mT(0, 0.72, 0)).multiply(ry(look)).multiply(rx(aim > 0 ? (f.pitch || 0) * 0.5 : 0)); this.meshes.Head.setMatrixAt(i, _m);
    if (f.crown) { this.crown.matrix.copy(_m).multiply(mT(0, 0.5, 0)); this.crown.matrixWorldNeedsUpdate = true; this.crown.visible = true; }
    _m.copy(T).multiply(mT(-0.42, 0.62, 0)).multiply(rz(armLz)).multiply(rx(armLx)); this.meshes.ArmL.setMatrixAt(i, _m);
    _m.copy(T).multiply(mT(0.42, 0.62, 0)).multiply(rz(armRz)).multiply(rx(armRx)); this.meshes.ArmR.setMatrixAt(i, _m);
    if (f.gunOff) this.meshes.Gun.setMatrixAt(i, ZERO);
    else if (aim > 0.5) { _m.copy(T).multiply(mT(0.17, 0.5, 0.42)).multiply(rx(f.pitch || 0)); this.meshes.Gun.setMatrixAt(i, _m); }
    else if (mode === 'chute' || mode === 'win' || mode === 'fall') { _m.copy(T).multiply(mT(0, 0.42, -0.42)).multiply(rz(0.9)).multiply(rx(Math.PI / 2)); this.meshes.Gun.setMatrixAt(i, _m); }
    else { _m.copy(T).multiply(mT(0.12, 0.3, 0.3)).multiply(ry(-0.9)).multiply(rx(-0.35)); this.meshes.Gun.setMatrixAt(i, _m); }
    if (mode === 'chute' && (f.chute || 0) > 0.01) {
      const c = f.chute, sw = Math.sin(t * 2 + i) * 0.08;
      _q.setFromEuler(_e.set(sw, f.yaw || 0, -sw * 0.7)); _s.set(s * c, s * (0.4 + 0.6 * c), s * c); _v.set(f.x, f.y + 1.55 * s, f.z);
      _m.compose(_v, _q, _s); this.chute.setMatrixAt(i, _m);
    } else this.chute.setMatrixAt(i, ZERO);
  }
  // корисно для камери/ефектів: світова позиція точки на бійці (дуло, голова)
  muzzle(f, out) {
    const s = f.s || 1, c = Math.cos(f.yaw || 0), sn = Math.sin(f.yaw || 0), p = f.pitch || 0;
    const fx = 0.17, fz = 1.0 * Math.cos(p), fy = 0.95 + 0.5 + 0.05 + Math.sin(p) * 0.9;
    return out.set(f.x + (fx * c + fz * sn) * s, f.y + fy * s, f.z + (-fx * sn + fz * c) * s);
  }
  commit() {
    for (const p of PARTS) this.meshes[p].instanceMatrix.needsUpdate = true;
    this.chute.instanceMatrix.needsUpdate = true;
  }
}

// ── ragdoll (верле) ──
// точки: 0 голова, 1 груди, 2 таз, 3 кисть Л, 4 кисть П, 5 стопа Л, 6 стопа П
const RAG_STICKS = [[0, 1, 1], [1, 2, 1], [0, 2, 1]];                       // жорсткий корпус
const RAG_RANGE = [[1, 3, 0.35, 0.82], [1, 4, 0.35, 0.82], [2, 5, 0.55, 0.95], [2, 6, 0.55, 0.95], [1, 5, 0.75, 1.9], [1, 6, 0.75, 1.9], [5, 6, 0.15, 1.2]];
class Ragdoll {
  constructor(f, crowd, ground, opts) {
    opts = opts || {};
    const s = f.s || 1; this.s = s; this.ground = ground; this.boxes = opts.boxes || null;
    this.p = []; this.o = [];
    const yaw = f.yaw || 0, c = Math.cos(yaw), sn = Math.sin(yaw);
    const L = (lx, ly, lz) => new THREE.Vector3(f.x + (lx * c + lz * sn) * s, f.y + ly * s, f.z + (-lx * sn + lz * c) * s);
    const aim = (f.aim || 0) > 0.5;
    const pts = [L(0, 1.94, 0), L(0, 1.6, 0), L(0, 0.97, 0), aim ? L(-0.1, 1.45, 0.55) : L(-0.47, 1.0, 0), aim ? L(0.25, 1.45, 0.55) : L(0.47, 1.0, 0), L(-0.16, 0.08, 0.05), L(0.16, 0.08, 0.05)];
    for (const q of pts) { this.p.push(q); this.o.push(q.clone()); }
    this.side = new THREE.Vector3(c, 0, -sn);
    this.len = RAG_STICKS.map(([a, b]) => pts[a].distanceTo(pts[b]));
    this.sleep = 0; this.still = 0; this.age = 0;
    if (opts.impulse) this.kick(opts.impulse, opts.at);
  }
  // імпульс: вектор швидкості; at — точка удару (ближчі точки отримують більше)
  kick(v, at, spin) {
    const dt = 1 / 60;
    for (let i = 0; i < this.p.length; i++) {
      let k = 1;
      if (at) { const d = this.p[i].distanceTo(at); k = 0.6 + 0.8 / (1 + d * d / (this.s * this.s)); }
      const jitter = 1 + (Math.random() - 0.5) * 0.5;
      this.o[i].x -= v.x * dt * k * jitter; this.o[i].y -= v.y * dt * k * jitter; this.o[i].z -= v.z * dt * k * jitter;
    }
    if (spin) { this.o[0].x += spin * dt; this.o[5].x -= spin * dt; }
    this.sleep = 0; this.still = 0;
  }
  step(dt) {
    if (this.sleep) return;
    this.age += dt;
    const g = -26 * this.s, sub = 2, h = dt / sub, s = this.s, R = 0.13 * s;
    for (let it = 0; it < sub; it++) {
      let mv = 0;
      for (let i = 0; i < this.p.length; i++) {
        const p = this.p[i], o = this.o[i];
        const vx = (p.x - o.x) * 0.995, vy = (p.y - o.y) * 0.995, vz = (p.z - o.z) * 0.995;
        o.copy(p);
        p.x += vx; p.y += vy + g * h * h; p.z += vz;
        mv += Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
      }
      for (let k = 0; k < 4; k++) {
        for (let j = 0; j < RAG_STICKS.length; j++) this.stick(RAG_STICKS[j][0], RAG_STICKS[j][1], this.len[j], this.len[j]);
        for (const [a, b, lo, hi] of RAG_RANGE) this.stick(a, b, lo * s, hi * s);
        for (let i = 0; i < this.p.length; i++) this.collide(i, R);
      }
      if (mv < 0.004 * s * this.p.length) this.still += h; else this.still = 0;
    }
    if (this.still > 0.8 && this.age > 1.2) this.sleep = 1;
  }
  stick(a, b, lo, hi) {
    const A = this.p[a], B = this.p[b];
    const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    let t = d < lo ? lo : (d > hi ? hi : d); if (t === d) return;
    const k = (d - t) / d * 0.5;
    A.x += dx * k; A.y += dy * k; A.z += dz * k; B.x -= dx * k; B.y -= dy * k; B.z -= dz * k;
  }
  collide(i, R) {
    const p = this.p[i], o = this.o[i];
    const gy = this.ground(p.x, p.z) + R;
    if (p.y < gy) {
      p.y = gy;
      const fr = 0.55; o.x = p.x - (p.x - o.x) * fr; o.z = p.z - (p.z - o.z) * fr; o.y = p.y + (p.y - o.y) * 0.25 * 0;   // тертя
    }
    if (this.boxes) {
      for (const b of this.boxes) {
        if (b.dead) continue;
        const hx = b.w / 2 + R, hz = b.d / 2 + R;
        const dx = p.x - b.x, dz = p.z - b.z;
        if (Math.abs(dx) < hx && Math.abs(dz) < hz && p.y < b.h + R) {
          const ox = hx - Math.abs(dx), oz = hz - Math.abs(dz), oy = b.h + R - p.y;
          if (oy < ox && oy < oz) { p.y = b.h + R; o.x = p.x - (p.x - o.x) * 0.6; o.z = p.z - (p.z - o.z) * 0.6; }
          else if (ox < oz) { p.x = b.x + Math.sign(dx || 1) * hx; o.x = p.x + (p.x - o.x) * 0.3; }
          else { p.z = b.z + Math.sign(dz || 1) * hz; o.z = p.z + (p.z - o.z) * 0.3; }
        }
      }
    }
  }
  center(out) { return out.copy(this.p[1]).add(this.p[2]).multiplyScalar(0.5); }
  // матриці частин з точок
  write(crowd, i, s) {
    const P = this.p;
    const up = _a.subVectors(P[1], P[2]).normalize();
    const side = this.side; side.addScaledVector(up, -side.dot(up)); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize();
    const fwd = _b.crossVectors(side, up).normalize();
    // тулуб
    basis(_m, side, up, fwd, P[2]); _m.scale(_s.set(s, s, s)); crowd.meshes.Torso.setMatrixAt(i, _m);
    // голова
    const hu = _c.subVectors(P[0], P[1]).normalize(); const hs = _d.copy(side).addScaledVector(hu, -side.dot(hu)).normalize(); const hf = _f.crossVectors(hs, hu);
    _v.copy(P[1]).addScaledVector(up, 0.08 * s);
    basis(_m, hs, hu, hf, _v); _m.scale(_s.set(s, s, s)); crowd.meshes.Head.setMatrixAt(i, _m);
    if (crowd.crown) crowd.crown.visible = false;
    // руки: від плеча до кисті
    limb(crowd.meshes.ArmL, i, _g.copy(P[1]).addScaledVector(side, -0.42 * s).addScaledVector(up, -0.05 * s), P[3], side, s, 0.62);
    limb(crowd.meshes.ArmR, i, _g.copy(P[1]).addScaledVector(side, 0.42 * s).addScaledVector(up, -0.05 * s), P[4], side, s, 0.62);
    limb(crowd.meshes.LegL, i, _g.copy(P[2]).addScaledVector(side, -0.16 * s), P[5], side, s, 0.9);
    limb(crowd.meshes.LegR, i, _g.copy(P[2]).addScaledVector(side, 0.16 * s), P[6], side, s, 0.9);
    crowd.meshes.Gun.setMatrixAt(i, ZERO);
  }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _g = new THREE.Vector3(),
  _h = new THREE.Vector3(), _k = new THREE.Vector3(), _l = new THREE.Vector3();
function basis(m, x, y, z, pos) {
  m.set(x.x, y.x, z.x, pos.x, x.y, y.y, z.y, pos.y, x.z, y.z, z.z, pos.z, 0, 0, 0, 1);
  return m;
}
function limb(im, i, from, to, side, s, len) {
  const y = _h.subVectors(from, to); const d = y.length() || 1e-6; y.multiplyScalar(1 / d);
  const x = _k.copy(side).addScaledVector(y, -side.dot(y)); if (x.lengthSq() < 1e-5) x.set(1, 0, 0); x.normalize();
  const z = _l.crossVectors(x, y);
  basis(_m, x, y, z, from); _m.scale(_s.set(s, s * Math.min(1.25, Math.max(0.8, d / (len * s))), s));
  im.setMatrixAt(i, _m);
}

// ── тверді уламки ──
class Debris {
  constructor(scene, geo, mat, cap, ground) {
    this.im = new THREE.InstancedMesh(geo, mat, cap); this.im.frustumCulled = false; this.im.castShadow = true;
    this.im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) this.im.setMatrixAt(i, ZERO);
    scene.add(this.im); this.cap = cap; this.list = []; this.ground = ground; this.boxes = null; this.k = 0;
  }
  spawn(pos, vel, scl, color, life) {
    const d = { p: pos.clone(), v: vel.clone(), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)),
      w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14), s: scl.clone(), life: life || 1e9, t: 0, slot: this.k, rest: 0 };
    this.k = (this.k + 1) % this.cap;
    const old = this.list.findIndex(x => x.slot === d.slot); if (old >= 0) this.list.splice(old, 1);
    this.list.push(d);
    if (color && this.im.instanceColor !== undefined) { this.im.setColorAt(d.slot, color); this.im.instanceColor.needsUpdate = true; }
    else if (color) { this.im.setColorAt(d.slot, color); }
    return d;
  }
  step(dt) {
    const dq = new THREE.Quaternion();
    for (let n = this.list.length - 1; n >= 0; n--) {
      const d = this.list[n]; d.t += dt;
      if (d.t > d.life) { this.im.setMatrixAt(d.slot, ZERO); this.list.splice(n, 1); continue; }
      if (!d.rest) {
        d.v.y -= 30 * dt; d.p.addScaledVector(d.v, dt);
        const r = Math.min(d.s.x, d.s.y, d.s.z) * 0.5;
        const gy = this.ground(d.p.x, d.p.z) + r;
        if (d.p.y < gy) { d.p.y = gy; d.v.y = Math.abs(d.v.y) * 0.3; d.v.x *= 0.62; d.v.z *= 0.62; d.w.multiplyScalar(0.6); if (d.v.lengthSq() < 0.6) d.rest = 1; }
        if (this.boxes) for (const b of this.boxes) {
          if (b.dead) continue;
          const dx = d.p.x - b.x, dz = d.p.z - b.z, hx = b.w / 2 + r, hz = b.d / 2 + r;
          if (Math.abs(dx) < hx && Math.abs(dz) < hz && d.p.y < b.h + r) {
            const ox = hx - Math.abs(dx), oz = hz - Math.abs(dz), oy = b.h + r - d.p.y;
            if (oy < ox && oy < oz) { d.p.y = b.h + r; d.v.y = Math.abs(d.v.y) * 0.3; d.v.x *= 0.7; d.v.z *= 0.7; if (d.v.lengthSq() < 0.6) d.rest = 1; }
            else if (ox < oz) { d.p.x = b.x + Math.sign(dx || 1) * hx; d.v.x *= -0.4; } else { d.p.z = b.z + Math.sign(dz || 1) * hz; d.v.z *= -0.4; }
          }
        }
        const wl = d.w.length();
        if (wl > 0.01) { dq.setFromAxisAngle(_a.copy(d.w).multiplyScalar(1 / wl), wl * dt); d.q.premultiply(dq); }
      }
      const sk = d.life < 1e8 ? Math.min(1, (d.life - d.t) / 0.6) : 1;
      _m.compose(d.p, d.q, _s.copy(d.s).multiplyScalar(Math.max(0.001, sk))); this.im.setMatrixAt(d.slot, _m);
    }
    this.im.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const d of this.list) this.im.setMatrixAt(d.slot, ZERO); this.list = []; this.im.instanceMatrix.needsUpdate = true; }
}

// ── мультяшні частинки ──
class Fx {
  constructor(scene, ground) {
    const ico = new THREE.IcosahedronGeometry(1, 0);
    this.glow = this.pool(scene, ico, new THREE.MeshBasicMaterial({ toneMapped: false }), 1600);
    this.smoke = this.pool(scene, ico, new THREE.MeshLambertMaterial({ flatShading: true }), 900);
    this.ground = ground || (() => 0);
    this.rings = [];
    this.scene = scene; this.shake = 0;
  }
  pool(scene, geo, mat, cap) {
    const im = new THREE.InstancedMesh(geo, mat, cap); im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) { im.setMatrixAt(i, ZERO); im.setColorAt(i, new THREE.Color(1, 1, 1)); }
    scene.add(im);
    return { im, cap, list: [], k: 0 };
  }
  add(pool, o) {
    const P = pool === 'glow' ? this.glow : this.smoke;
    const slot = P.k; P.k = (P.k + 1) % P.cap;
    const old = P.list.findIndex(x => x.slot === slot); if (old >= 0) P.list.splice(old, 1);
    o.slot = slot; o.t = 0; o.c0 = o.c0 || new THREE.Color(1, 1, 1); o.c1 = o.c1 || o.c0; o.s1 = o.s1 == null ? o.s0 : o.s1;
    o.v = o.v || new THREE.Vector3(); o.g = o.g || 0; o.drag = o.drag || 0; o.q = o.q || null; o.bounce = o.bounce || 0;
    P.list.push(o); return o;
  }
  step(dt, camera) {
    for (const P of [this.glow, this.smoke]) {
      for (let n = P.list.length - 1; n >= 0; n--) {
        const o = P.list[n]; o.t += dt;
        if (o.t >= o.life) { P.im.setMatrixAt(o.slot, ZERO); P.list.splice(n, 1); continue; }
        if (o.delay) { if (o.t < o.delay) { P.im.setMatrixAt(o.slot, ZERO); continue; } }
        o.v.y += o.g * dt; if (o.drag) o.v.multiplyScalar(Math.max(0, 1 - o.drag * dt));
        o.p.addScaledVector(o.v, dt);
        if (o.bounce) { const gy = this.ground(o.p.x, o.p.z) + 0.05; if (o.p.y < gy) { o.p.y = gy; o.v.y = Math.abs(o.v.y) * o.bounce; o.v.x *= 0.6; o.v.z *= 0.6; } }
        const k = (o.t - (o.delay || 0)) / (o.life - (o.delay || 0));
        const e = o.ease === 'pop' ? Math.sin(Math.min(1, k * 1.15) * Math.PI) : (o.ease === 'grow' ? Math.min(1, k * 4) * (1 - Math.max(0, (k - 0.6) / 0.4)) : 1 - k);
        const sc = o.s0 + (o.s1 - o.s0) * k;
        const S = Math.max(0.0001, sc * (o.ease ? e : 1));
        if (o.dir) {   // витягнута частинка (трасер, блискавка)
          _q.setFromUnitVectors(_up, o.dir); _s.set(o.w || 0.05, (o.len || 1) * (o.ease ? e : 1), o.w || 0.05);
          _m.compose(o.p, _q, _s);
        } else if (o.q) {
          if (o.spin) o.q.multiply(_q.setFromAxisAngle(o.spinAx, o.spin * dt));
          _m.compose(o.p, o.q, _s.set(S * (o.sx || 1), S * (o.sy || 1), S * (o.sz || 1)));
        } else { _m.makeScale(S, S, S); _m.setPosition(o.p); }
        P.im.setMatrixAt(o.slot, _m);
        if (o.c1 !== o.c0) { _col.copy(o.c0).lerp(o.c1, Math.min(1, k * (o.cs || 1))); P.im.setColorAt(o.slot, _col); }
        else if (!o.cset) { P.im.setColorAt(o.slot, o.c0); o.cset = 1; }
      }
      P.im.instanceMatrix.needsUpdate = true; if (P.im.instanceColor) P.im.instanceColor.needsUpdate = true;
    }
    for (let n = this.rings.length - 1; n >= 0; n--) {
      const r = this.rings[n]; r.t += dt; const k = r.t / r.life;
      if (k >= 1) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(n, 1); continue; }
      const sc = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - k, 2.2)); r.m.scale.set(sc, sc, sc); r.m.material.opacity = (1 - k) * r.a;
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }
  clear() {
    for (const P of [this.glow, this.smoke]) { for (const o of P.list) P.im.setMatrixAt(o.slot, ZERO); P.list = []; P.im.instanceMatrix.needsUpdate = true; }
    for (const r of this.rings) this.scene.remove(r.m); this.rings = [];
  }
  ring(pos, r0, r1, color, life, a) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: a || 0.8, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.position.copy(pos); m.position.y += 0.15; this.scene.add(m);
    this.rings.push({ m, r0, r1, life, t: 0, a: a || 0.8 });
  }
  // ── готові ефекти ──
  boom(pos, power) {
    power = power || 1; const P = power;
    this.add('glow', { p: pos.clone(), s0: 2.2 * P, s1: 4.2 * P, life: 0.16, c0: C.white, c1: C.yellow, ease: 'pop' });
    for (let i = 0; i < 16 * P; i++) {
      const v = rndDir(_a).multiplyScalar(4 + Math.random() * 7 * P); v.y = Math.abs(v.y) * 0.9 + 2;
      this.add('glow', { p: pos.clone().addScaledVector(v, 0.06), v: v.clone().multiplyScalar(0.5), drag: 2.5, g: 3, s0: (0.7 + Math.random() * 0.9) * P, s1: (1.3 + Math.random()) * P,
        life: 0.45 + Math.random() * 0.35, c0: C.yellow, c1: C.red, cs: 1.6, ease: 'pop' });
    }
    for (let i = 0; i < 12 * P; i++) {
      const v = rndDir(_a).multiplyScalar(2 + Math.random() * 3 * P); v.y = Math.abs(v.y) + 1.5;
      this.add('smoke', { p: pos.clone().addScaledVector(v, 0.15), v: v.clone(), drag: 1.4, g: 1.6, s0: (0.8 + Math.random()) * P, s1: (2 + Math.random() * 1.4) * P,
        life: 1.4 + Math.random() * 1.2, delay: 0.08 + Math.random() * 0.15, c0: C.smoke1, c1: C.smoke2, ease: 'grow' });
    }
    for (let i = 0; i < 22 * P; i++) {
      const v = rndDir(_a).multiplyScalar(9 + Math.random() * 12 * P); v.y = Math.abs(v.y) * 1.2 + 3;
      this.add('glow', { p: pos.clone(), v: v.clone(), g: -24, s0: 0.09, s1: 0.03, life: 0.5 + Math.random() * 0.6, c0: C.spark, c1: C.orange, bounce: 0.4 });
    }
    for (let i = 0; i < 8 * P; i++) {
      const v = rndDir(_a).multiplyScalar(6 + Math.random() * 8); v.y = Math.abs(v.y) * 1.3 + 4;
      this.add('smoke', { p: pos.clone(), v: v.clone(), g: -26, s0: 0.14 + Math.random() * 0.14, life: 1.6, c0: C.dirt, bounce: 0.35, q: new THREE.Quaternion(), spin: 8, spinAx: rndDir(new THREE.Vector3()) });
    }
    this.ring(pos, 0.5, 9 * P, 0xffe0a0, 0.5, 0.75);
    this.shake = Math.min(1.4, this.shake + 0.55 * P);
  }
  muzzle(pos, dir) {
    this.add('glow', { p: pos.clone(), s0: 0.32, s1: 0.1, life: 0.06, c0: C.white, c1: C.yellow });
    this.add('glow', { p: pos.clone().addScaledVector(dir, 0.25), dir: dir.clone(), len: 0.6, w: 0.14, life: 0.05, c0: C.yellow, ease: 'pop' });
  }
  tracer(from, to) {
    const d = _a.subVectors(to, from); const L = d.length(); if (L < 0.1) return; d.multiplyScalar(1 / L);
    const segL = Math.min(3.5, L * 0.5), sp = 140;
    const life = Math.max(0.05, (L - segL) / sp);
    this.add('glow', { p: from.clone().addScaledVector(d, segL / 2), v: d.clone().multiplyScalar(sp), dir: d.clone(), len: segL, w: 0.045, life, c0: C.tracer });
  }
  hit(pos, n) {
    for (let i = 0; i < 7; i++) {
      const v = rndDir(_a).multiplyScalar(3 + Math.random() * 5); if (n) v.addScaledVector(n, 4);
      this.add('glow', { p: pos.clone(), v: v.clone(), g: -18, s0: 0.08, s1: 0.02, life: 0.28 + Math.random() * 0.2, c0: C.white, c1: C.yellow });
    }
    this.add('smoke', { p: pos.clone(), v: new THREE.Vector3(0, 1, 0), s0: 0.25, s1: 0.6, life: 0.5, c0: C.puff, ease: 'grow' });
  }
  star(pos) {   // попадання в бійця — мультяшна «зірочка», без крові
    this.add('glow', { p: pos.clone(), s0: 0.45, s1: 0.1, life: 0.16, c0: C.white, c1: C.hitc });
    for (let i = 0; i < 5; i++) {
      const v = rndDir(_a).multiplyScalar(4 + Math.random() * 3);
      this.add('glow', { p: pos.clone(), v: v.clone(), g: -10, s0: 0.1, s1: 0.03, life: 0.3, c0: C.hitc });
    }
  }
  dust(pos, k) {
    k = k || 1;
    for (let i = 0; i < 10 * k; i++) {
      const a = Math.random() * Math.PI * 2, v = new THREE.Vector3(Math.cos(a), 0.25 + Math.random() * 0.3, Math.sin(a)).multiplyScalar(2.5 + Math.random() * 2.5 * k);
      this.add('smoke', { p: pos.clone().add(new THREE.Vector3(0, 0.2, 0)), v, drag: 2.6, s0: 0.35 * k, s1: 0.9 * k, life: 0.8 + Math.random() * 0.4, c0: C.dust, ease: 'grow' });
    }
  }
  zap(from, to, col) {
    col = col || C.zap;
    let a = from.clone(); const n = 9;
    for (let i = 1; i <= n; i++) {
      const b = from.clone().lerp(to, i / n);
      if (i < n) b.add(new THREE.Vector3((Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 2.4));
      const d = new THREE.Vector3().subVectors(b, a); const L = d.length(); d.multiplyScalar(1 / L);
      this.add('glow', { p: a.clone().lerp(b, 0.5), dir: d, len: L, w: 0.14, life: 0.32, c0: C.white, c1: col, ease: 'pop' });
      this.add('glow', { p: a.clone().lerp(b, 0.5), dir: d.clone(), len: L, w: 0.36, life: 0.22, c0: col, ease: 'pop' });
      a = b;
    }
    this.add('glow', { p: to.clone(), s0: 1.2, s1: 2.4, life: 0.25, c0: C.white, c1: col, ease: 'pop' });
    for (let i = 0; i < 10; i++) { const v = rndDir(_a).multiplyScalar(6); v.y = Math.abs(v.y) + 2; this.add('glow', { p: to.clone(), v: v.clone(), g: -20, s0: 0.1, s1: 0.03, life: 0.5, c0: col, bounce: 0.3 }); }
  }
  confetti(pos, n, spread) {
    for (let i = 0; i < (n || 80); i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * (spread || 8), 8 + Math.random() * 9, (Math.random() - 0.5) * (spread || 8));
      this.add('glow', { p: pos.clone(), v, g: -9, drag: 1.2, s0: 0.16, life: 2.6 + Math.random() * 1.6, c0: C.conf[i % C.conf.length], q: new THREE.Quaternion(), spin: 9, spinAx: rndDir(new THREE.Vector3()), sx: 1, sy: 0.15, sz: 0.65 });
    }
  }
  trail(pos) { this.add('smoke', { p: pos.clone(), v: new THREE.Vector3((Math.random() - .5), 0.6, (Math.random() - .5)), s0: 0.35, s1: 0.9, life: 0.9, c0: C.trail, ease: 'grow' }); }
}
const _col = new THREE.Color();
const C = {
  white: new THREE.Color(1, 1, 1), yellow: new THREE.Color(1, 0.85, 0.3), orange: new THREE.Color(1, 0.5, 0.1), red: new THREE.Color(0.85, 0.18, 0.05),
  spark: new THREE.Color(1, 0.95, 0.6), smoke1: new THREE.Color(0.32, 0.3, 0.32), smoke2: new THREE.Color(0.62, 0.6, 0.62), dirt: new THREE.Color(0.45, 0.33, 0.22),
  tracer: new THREE.Color(1, 0.92, 0.55), puff: new THREE.Color(0.85, 0.82, 0.78), dust: new THREE.Color(0.86, 0.8, 0.66), zap: new THREE.Color(0.55, 0.45, 1.0),
  hitc: new THREE.Color(1, 0.95, 0.4), trail: new THREE.Color(0.85, 0.85, 0.88),
  conf: [new THREE.Color(1, 0.3, 0.35), new THREE.Color(1, 0.85, 0.2), new THREE.Color(0.3, 0.8, 1), new THREE.Color(0.45, 1, 0.45), new THREE.Color(0.85, 0.45, 1), new THREE.Color(1, 0.6, 0.2)],
};
function rndDir(v) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u); return v.set(r * Math.cos(a), u, r * Math.sin(a)); }

// ── ніки поверх 3D ──
class Labels {
  constructor(host) {
    this.cv = document.createElement('canvas'); this.cv.className = 'br-labels';
    host.appendChild(this.cv); this.x = this.cv.getContext('2d'); this.w = 0; this.h = 0; this.dpr = 1;
  }
  resize(w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr; this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
  }
  begin() { const x = this.x; x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); x.clearRect(0, 0, this.w, this.h); return x; }
  project(cam, p, out) {
    _v.copy(p).project(cam);
    out.x = (_v.x * 0.5 + 0.5) * this.w; out.y = (-_v.y * 0.5 + 0.5) * this.h; out.z = _v.z;
    return out.z < 1 && out.z > -1;
  }
  pill(x, y, text, opt) {
    opt = opt || {};
    const c = this.x, fs = opt.fs || 12;
    c.font = '800 ' + fs + 'px Manrope, system-ui, sans-serif';
    const tw = c.measureText(text).width, pad = fs * 0.55, h = fs * 1.55, w = tw + pad * 2 + (opt.dot ? fs * 0.9 : 0);
    const X = Math.round(x - w / 2), Y = Math.round(y - h);
    c.globalAlpha = opt.a == null ? 1 : opt.a;
    c.fillStyle = opt.bg || 'rgba(12,14,22,0.78)';
    rr(c, X, Y, w, h, h / 2); c.fill();
    if (opt.border) { c.lineWidth = 1.5; c.strokeStyle = opt.border; c.stroke(); }
    let tx = X + pad;
    if (opt.dot) { c.fillStyle = opt.dot; c.beginPath(); c.arc(tx + fs * 0.3, Y + h / 2, fs * 0.3, 0, 7); c.fill(); tx += fs * 0.9; }
    c.fillStyle = opt.fg || '#fff'; c.textBaseline = 'middle'; c.fillText(text, tx, Y + h / 2 + 0.5);
    if (opt.hp != null) {
      const bw = w - 6, by = Y + h + 3;
      c.fillStyle = 'rgba(0,0,0,0.55)'; rr(c, X + 3, by, bw, 5, 2.5); c.fill();
      c.fillStyle = opt.hp > 0.5 ? '#5dff7a' : opt.hp > 0.25 ? '#ffd23f' : '#ff4b4b'; rr(c, X + 3, by, Math.max(2, bw * opt.hp), 5, 2.5); c.fill();
    }
    c.globalAlpha = 1;
    return { x: X, y: Y, w, h };
  }
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

// ── сцена: рендерер, світло, композер ──
function makeRenderer(canvas, opts) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(opts && opts.dpr || 1.5, window.devicePixelRatio || 1));
  r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.98;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  return r;
}
function lights(scene, size, mapSize) {
  const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x6b5a3a, 0.72); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d6, 1.2);
  sun.position.set(-0.55, 1, 0.35).multiplyScalar(size); sun.castShadow = true;
  sun.shadow.mapSize.set(mapSize || 2048, mapSize || 2048);
  const c = sun.shadow.camera; c.left = -size * 0.8; c.right = size * 0.8; c.top = size * 0.8; c.bottom = -size * 0.8; c.near = 1; c.far = size * 3.5;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  scene.add(sun); scene.add(sun.target);
  return { hemi, sun };
}
// сонце «дивиться» на ділянку (cx, cz) з пів-стороною half: тіні різкі там, де зараз дія (увесь острів у лобі, поле бою у фіналі)
const SUN_DIR = new THREE.Vector3(-78, 152, 64).normalize();
function focusSun(sun, cx, cz, half) {
  sun.target.position.set(cx, 0, cz); sun.target.updateMatrixWorld();
  sun.position.copy(SUN_DIR).multiplyScalar(half * 1.6 + 40).add(sun.target.position);
  const c = sun.shadow.camera; c.left = -half; c.right = half; c.top = half; c.bottom = -half; c.near = 1; c.far = half * 3.2 + 120; c.updateProjectionMatrix();
  ZU.uSun.value.copy(SUN_DIR);
}
function skyTex() {
  const c = document.createElement('canvas'); c.width = 2; c.height = 256; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#4aa3ff'); g.addColorStop(0.55, '#9fd4ff'); g.addColorStop(1, '#e9f6ff');
  x.fillStyle = g; x.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
}

// ══ острів (blender/br_island3.py → island3.glb + island_kit3.glb + island3.json; будинки й техніка — зі старого island_kit.glb) ══
// Одна збірка для лобі, фіналу й сторінки фіналіста: рельєф, реквізит інстансами, вода, небо, дрібна «живність»
// (вітряк крутиться, човни гойдаються, промінь маяка, жар вогнищ).
function loadIsland(tick) {
  const t = p => p.then(x => { if (tick) tick(); return x; });
  return Promise.all([t(loadGLB('island3.glb')), t(loadJSON('island3.json')), t(loadGLB('island_kit.glb')), t(loadGLB('island_kit3.glb')), t(loadGLB('island_kitph.glb')), t(loadTex())])
    .then(([glb, js, k1, k2, k3]) => ({ glb, js, kits: [k1, k2, k3] }));
}
loadIsland.parts = 6;
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function buildIsland(scene, D, opts) {
  opts = opts || {};
  const js = D.js, shadows = opts.shadows !== false;
  const I = { js, cell: js.cell || 10, half: js.half || 50, e: js.e, place: js.place, foot: js.foot || [], kinds: js.kinds || {}, poi: js.poi || {}, props: [], anim: [] };
  ZU.uCell.value = I.cell; ZU.uHalf.value = I.half;
  const H = I.hmap = { e: js.e, step: js.step, n: js.n, h: js.h };
  I.ground = (x, z) => {
    const fx = (x + H.e) / H.step, fz = (z + H.e) / H.step, n = H.n;
    const i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
    const h = H.h, a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
    return ((a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz) / 100;
  };
  if (opts.sun) ZU.uSun.value.copy(opts.sun.position).normalize();
  scene.background = ZU.uFog.value;
  scene.fog = new THREE.Fog(0, opts.fogNear || 300, opts.fogFar || 720); scene.fog.color = ZU.uFog.value;
  // рельєф
  const splat = TEXS.t_grass && TEXS.t_forest && TEXS.t_dirt && TEXS.t_sand && TEXS.t_rock && TEXS.t_snow
    ? { tGrass: TEXS.t_grass, tForest: TEXS.t_forest, tDirt: TEXS.t_dirt, tSand: TEXS.t_sand, tRock: TEXS.t_rock, tSnow: TEXS.t_snow } : null;
  const tMat = zoneMat({ grid: !!opts.grid, detail: !splat, splat });
  D.glb.scene.traverse(o => {
    if (!o.isMesh) return;
    o.material = tMat; o.receiveShadow = true; I.terrain = o;
    // ваги текстур лежать у трьох UV-шарах (blender/br_island3_place.py): (скеля, пісок), (ґрунт, сніг), (ліс, –)
    const g = o.geometry, n = g.attributes.position.count, a = new Float32Array(n * 4), f = new Float32Array(n);
    const u0 = g.attributes.uv, u1 = g.attributes.uv2, u2 = g.attributes.texcoord_2;
    if (u0 && u1 && u2) for (let i = 0; i < n; i++) { a[i * 4] = u0.getX(i); a[i * 4 + 1] = u0.getY(i); a[i * 4 + 2] = u1.getX(i); a[i * 4 + 3] = u1.getY(i); f[i] = u2.getX(i); }
    g.setAttribute('aSplat', new THREE.BufferAttribute(a, 4)); g.setAttribute('aForest', new THREE.BufferAttribute(f, 1));
  });
  scene.add(D.glb.scene);
  // прототипи набору
  const protos = I.protos = {}, sway = new Set(js.sway || []), own = {};
  // власні моделі: матеріал за класом поверхні (ім'я матеріалу в glTF — BR_<клас>): вершинний колір × детальна текстура
  const ownMat = (cls, sw) => {
    const key = cls + (sw ? '~' : '');
    if (own[key]) return own[key];
    const tex = TEXS[CLASS_TEX[cls]] || null, leaf = cls === 'leaf' && !!tex;
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex, side: leaf ? THREE.DoubleSide : THREE.FrontSide, alphaTest: leaf ? 0.36 : 0 });
    m.userData.leaf = leaf;
    return own[key] = propMat(m, { sway: !!sw, tex2: !!tex, leaf });
  };
  const leafDepth = TEXS.leaves ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: TEXS.leaves, alphaTest: 0.36, side: THREE.DoubleSide }) : null;
  // «пухкі» нормалі крони: від осередку назовні — картки листя освітлюються як об'єм, а не як папірці
  const puff = geo => {
    if (geo.userData.puff) return; geo.userData.puff = 1;
    geo.computeBoundingBox(); const b = geo.boundingBox, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, cy = b.min.y + (b.max.y - b.min.y) * 0.3;
    const p = geo.attributes.position, nn = geo.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i) - cx, y = p.getY(i) - cy, z = p.getZ(i) - cz; const l = Math.hypot(x, y, z) || 1; x /= l; y = y / l + 0.4; z /= l;
      const l2 = Math.hypot(x, y, z) || 1; nn.setXYZ(i, x / l2, y / l2, z / l2);
    }
    nn.needsUpdate = true;
    // затінення вглиб крони й донизу — у вершинний колір
    const c = geo.attributes.color; if (!c) return;
    let R = 0; for (let i = 0; i < p.count; i++) R = Math.max(R, Math.hypot(p.getX(i) - cx, p.getY(i) - cy, p.getZ(i) - cz));
    const hgt = Math.max(0.01, b.max.y - b.min.y), arr = c.array, sz = c.itemSize;
    for (let i = 0; i < p.count; i++) {
      const d = Math.min(1, Math.max(0, (Math.hypot(p.getX(i) - cx, p.getY(i) - cy, p.getZ(i) - cz) / (R || 1) - 0.12) / 0.75));
      const ao = (0.5 + 0.5 * d * d * (3 - 2 * d)) * (0.76 + 0.24 * (p.getY(i) - b.min.y) / hgt);
      for (let k = 0; k < 3; k++) arr[i * sz + k] *= ao;
    }
    c.needsUpdate = true;
  };
  for (const kit of D.kits) {
    kit.scene.updateMatrixWorld(true);
    kit.scene.traverse(o => {
      if (!o.isMesh) return;
      // вузол моделі — найвищий предок K_<назва> (у меша з кількома матеріалами частини звуться K_<назва>_1, _2…)
      let n = null; for (let a = o; a; a = a.parent) if (/^K_/.test(a.name)) n = a;
      if (!n) return;
      const key = n.name.slice(2), local = new THREE.Matrix4().copy(n.matrixWorld).invert().multiply(o.matrixWorld);
      let mat = o.material;
      if (/^L_/.test(key)) {
        const cls = (/^BR_(\w+)$/.exec(mat.name || '') || [])[1] || 'flat';
        mat = ownMat(cls, sway.has(key) ? 1 : 0);
        if (mat.userData.leaf) puff(o.geometry);
      }
      else if (!mat.userData.brz) {
        mat.userData.brz = 1;
        if (mat.map) mat.map.anisotropy = 4;
        if ('roughness' in mat) { mat.roughness = Math.max(0.75, mat.roughness); mat.metalness = 0; }
        propMat(mat, {});
      }
      (protos[key] = protos[key] || []).push({ geo: o.geometry, mat, local });
    });
  }
  // розстановка — інстансами; рухомі (вітряк, човни) оновлюються щокадру
  const byProto = {};
  for (const p of js.place) (byProto[p[0]] = byProto[p[0]] || []).push(p);
  const spin = js.spin || {}, bob = new Set(js.bob || []);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const rnd = (x, z, k) => { const t = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return t - Math.floor(t); };
  for (const key in byProto) {
    const parts = protos[key]; if (!parts) continue;
    const small = /^L_(grass|flowers|lily|reed|mushrooms|fern)/.test(key);
    // opts.lite (телефони): дрібної рослинності — третина, на бій вона не впливає, а трикутників значно менше
    const list = opts.lite && small ? byProto[key].filter((p, i) => i % 3 === 0) : byProto[key];
    const tint = sway.has(key) || /^(L_rock|R_)/.test(key), dyn = (key in spin) ? 'spin' : bob.has(key) ? 'bob' : null;
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
      list.forEach((p, i) => {
        q.setFromAxisAngle(Y, p[4]); s.set(p[5], p[5], p[5]); v.set(p[1], p[2], p[3]);
        m4.compose(v, q, s).multiply(part.local); im.setMatrixAt(i, m4);
        if (tint) { const b = 0.84 + 0.3 * rnd(p[1], p[3], 1), w = (rnd(p[1], p[3], 2) - 0.5) * 0.16; im.setColorAt(i, col.setRGB(b * (1 + w), b, b * (1 - w))); }
      });
      im.castShadow = shadows && !small; im.receiveShadow = true; im.frustumCulled = false;
      if (part.mat.userData.leaf && leafDepth) im.customDepthMaterial = leafDepth;   // межі інстансів three r128 не рахує — без цього острів «зникав» би при наближенні
      if (dyn) { im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); I.anim.push({ im, list, local: part.local, dyn, speed: spin[key] || 0 }); }
      scene.add(im); I.props.push(im);
    }
  }
  // вода (карта висот → глибина; 8 біт на проміжок −4…+2 м: біля берега точність ~2 см)
  const n = js.n, data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) { data[i * 4] = Math.max(0, Math.min(255, Math.round(((js.h[i] / 100) + 4) / 6 * 255))); data[i * 4 + 3] = 255; }
  const hTex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat); hTex.magFilter = THREE.LinearFilter; hTex.minFilter = THREE.LinearFilter; hTex.needsUpdate = true;
  I.water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 1, 1), waterMat(hTex, js.e));
  I.water.rotation.x = -Math.PI / 2; I.water.position.y = 0.05; I.water.renderOrder = -1; scene.add(I.water);
  I.sky = makeSky(); scene.add(I.sky);
  // промінь маяка й жар вогнищ
  const glow = glowTex();
  if (I.poi.light) {
    const g = new THREE.Group(); g.position.set(I.poi.light[0], I.poi.light[1], I.poi.light[2]);
    const cone = new THREE.CylinderGeometry(0.2, 3.6, 46, 18, 1, true); cone.translate(0, -23, 0); cone.rotateZ(Math.PI / 2);
    const bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; void main(){ float a = vUv.y * vUv.y * 0.3; gl_FragColor = vec4(vec3(1.0, 0.93, 0.7) * a, a); }' });
    for (const r of [0, Math.PI]) { const b = new THREE.Mesh(cone, bm); b.rotation.set(0, r, -0.07); b.renderOrder = 4; g.add(b); }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xfff0b0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.scale.setScalar(5); g.add(sp);
    scene.add(g); I.beam = g;
  }
  I.fires = (I.poi.fires || []).map((f, i) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xff9a3c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
    sp.position.set(f[0], f[1] + 0.7, f[2]); sp.userData.k = i * 1.7; scene.add(sp); return sp;
  });
  const m2 = new THREE.Matrix4(), q2 = new THREE.Quaternion(), e2 = new THREE.Euler();
  // ── життя острова: дим (вогнища, димарі хатин, уламки літака) і птахи ──
  const smokeSrc = (I.poi.smoke || []).map(f => ({ x: f[0], y: f[1], z: f[2], k: f[3] }));
  const SPP = 9, sN = smokeSrc.length * SPP;
  if (sN) {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(sN * 3), siz = new Float32Array(sN), alp = new Float32Array(sN), shd = new Float32Array(sN);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(siz, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(alp, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aShade', new THREE.BufferAttribute(shd, 1));
    for (let i = 0; i < sN; i++) shd[i] = smokeSrc[(i / SPP) | 0].k ? 0.06 + 0.06 * rnd(i, 3, 1) : 0.46 + 0.18 * rnd(i, 3, 1);
    const sm = new THREE.ShaderMaterial({
      uniforms: { uPx: { value: 400 } }, transparent: true, depthWrite: false,
      vertexShader: 'attribute float aSize; attribute float aAlpha; attribute float aShade; uniform float uPx; varying float vA; varying float vS;\nvoid main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uPx / max(0.1, -mv.z); vA = aAlpha; vS = aShade; }',
      fragmentShader: ['varying float vA; varying float vS;', 'void main(){', '  float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.2, d) * vA; if (a < 0.004) discard;',
        '  gl_FragColor = vec4(vec3(vS), a);', '  #include <tonemapping_fragment>', '  #include <encodings_fragment>', '}'].join('\n'),
    });
    const pts = new THREE.Points(g, sm); pts.frustumCulled = false; pts.renderOrder = 3;
    const sz2 = new THREE.Vector2();
    pts.onBeforeRender = (r, sc, cam) => { sm.uniforms.uPx.value = r.getDrawingBufferSize(sz2).y * 0.5 * cam.projectionMatrix.elements[5]; };
    scene.add(pts); I.smoke = { pts, pos, siz, alp };
  }
  // птахи: зграї кружляють над островом, чайки — над узбережжям; крило — трикутник, змах — поворотом інстанса
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0.2, 0, 0, -0.16, 1.15, 0, -0.1, 0, 0, 0.2, 1.15, 0, -0.1, 0.5, 0, 0.14]), 3));
  const FLOCKS = [{ c: [-30, 6], R: 46, h: 30, n: 7, sp: 0.11, col: 0x23262b, s: 1.0 }, { c: [34, -30], R: 34, h: 26, n: 6, sp: -0.13, col: 0x23262b, s: 0.9 },
    { c: [-58, 52], R: 26, h: 17, n: 5, sp: 0.16, col: 0xf2f2ee, s: 1.15 }, { c: [80, 4], R: 22, h: 21, n: 5, sp: -0.15, col: 0xf2f2ee, s: 1.15 }];
  I.birds = FLOCKS.map((F, fi) => {
    const im = new THREE.InstancedMesh(wing, new THREE.MeshBasicMaterial({ color: F.col, side: THREE.DoubleSide }), F.n * 2);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; scene.add(im);
    return { F, im, ph: Array.from({ length: F.n }, (_, i) => [rnd(i, fi, 5) * 6.283, (rnd(i, fi, 6) - 0.5) * 9, (rnd(i, fi, 7) - 0.5) * 5, 0.8 + 0.5 * rnd(i, fi, 8)]) };
  });
  const bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), bq2 = new THREE.Quaternion(), be = new THREE.Euler(), bs = new THREE.Vector3(), bp = new THREE.Vector3();
  I.step = (dt, camera) => {
    const t = ZU.uTime.value;
    if (camera) I.sky.position.copy(camera.position);
    if (I.smoke) {
      const S = I.smoke;
      for (let i = 0; i < sN; i++) {
        const src = smokeSrc[(i / SPP) | 0], big = src.k, T = big ? 9 : 6.5, a = ((t / T + (i % SPP) / SPP + rnd(i, 1, 2) * 0.08) % 1), up = a * T;
        const wob = Math.sin(t * 0.7 + i * 1.9) * (0.15 + a * (big ? 1.4 : 0.7));
        S.pos[i * 3] = src.x + up * (big ? 0.75 : 0.42) * a + wob; S.pos[i * 3 + 1] = src.y + up * (big ? 1.7 : 1.05); S.pos[i * 3 + 2] = src.z + up * 0.22 * a + Math.cos(t * 0.6 + i * 2.3) * (0.1 + a * 0.5);
        S.siz[i] = (big ? 1.8 : 0.7) + a * (big ? 7.5 : 3.4);
        S.alp[i] = Math.min(1, a * 6) * (1 - a) * (big ? 0.7 : 0.6);
      }
      S.pts.geometry.attributes.position.needsUpdate = true; S.pts.geometry.attributes.aSize.needsUpdate = true; S.pts.geometry.attributes.aAlpha.needsUpdate = true;
    }
    for (const B of I.birds) {
      const F = B.F, cx = F.c[0] + Math.sin(t * 0.021 + F.h) * 16, cz = F.c[1] + Math.cos(t * 0.017 + F.h) * 16;
      for (let i = 0; i < F.n; i++) {
        const ph = B.ph[i], ang = t * F.sp + ph[0], r = F.R + ph[1] + Math.sin(t * 0.23 + ph[0] * 3) * 5;
        bp.set(cx + Math.cos(ang) * r, F.h + ph[2] + Math.sin(t * 0.31 + ph[0]) * 2.2, cz + Math.sin(ang) * r);
        const hd = -ang - (F.sp > 0 ? Math.PI / 2 : -Math.PI / 2) + Math.PI / 2, glide = Math.sin(t * 0.4 + ph[0] * 2) > 0.55;
        const flap = glide ? 0.12 : Math.sin(t * 7.5 * ph[3] + ph[0] * 5) * 0.62;
        for (let sd = 0; sd < 2; sd++) {
          bq.setFromEuler(be.set(0, hd, F.sp > 0 ? -0.22 : 0.22, 'YXZ'));
          bq.multiply(bq2.setFromEuler(be.set(0, 0, (sd ? -1 : 1) * flap, 'XYZ')));
          bs.set((sd ? -1 : 1) * F.s, F.s, F.s); B.im.setMatrixAt(i * 2 + sd, bm.compose(bp, bq, bs));
        }
      }
      B.im.instanceMatrix.needsUpdate = true;
    }
    for (const A of I.anim) {
      A.list.forEach((p, i) => {
        s.set(p[5], p[5], p[5]);
        if (A.dyn === 'spin') { q.setFromAxisAngle(Y, p[4]); v.set(p[1], p[2], p[3]); m4.compose(v, q, s).multiply(m2.makeRotationZ(t * A.speed)).multiply(A.local); }
        else {
          const ph = t * 1.25 + p[1] * 0.37 + p[3] * 0.21;
          q.setFromAxisAngle(Y, p[4]); q.multiply(q2.setFromEuler(e2.set(Math.sin(ph) * 0.045, 0, Math.cos(ph * 0.8) * 0.06)));
          v.set(p[1], p[2] + Math.sin(ph * 1.1) * 0.05, p[3]); m4.compose(v, q, s).multiply(A.local);
        }
        A.im.setMatrixAt(i, m4);
      });
      A.im.instanceMatrix.needsUpdate = true;
    }
    if (I.beam) I.beam.rotation.y = t * 0.45;
    for (const f of I.fires) { const k = 2.4 + Math.sin(t * 9 + f.userData.k) * 0.3 + Math.sin(t * 23 + f.userData.k) * 0.15; f.scale.setScalar(k); }
  };
  return I;
}

// ══ Прохідність острова — спільна для стрімера (shootout.js) і сторінки гравця (/play) ══
// Мости, пірс, каміння, колоди, паркани, човни — «поверхні»: карта висот верху моделі; по ній ходять і на неї застрибують
// (уступ до 0.55 м береться кроком, вищий — стрибком). Будинки й стовбури — коробки, повернуті разом із моделлю.
// У воду можна зайти вбрід (дно не нижче −1 м: у морі «по груди»). Під мостом — прохід, якщо настил вище голови.
const WK_DECK = /^(L_bridge|Bridge|L_pier|L_helipad)/, WK_TREE = /^(T_tree|Tree1|pine|Palm)/,
  WK_SOLID = /^(house01|farmHouse|WaterHouse|BerrHouse|th|T_struct|T_container|Tent|T_watertank|T_tank|T_car|Tower2|Cylinder)/,
  WK_LOW = /^(T_sack|T_barrier|T_boxes|T_pallet|T_crate|T_barrel|T_tires)/, WK_ROCK = /^Rock/;
const WK_STEP = 0.55, WK_DSTEP = 1.0, WK_HEAD = 1.9, WK_WADE = -1.0, WK_R = 0.35, WK_SEA = 0.05, WK_NONE = -1e9;
function wkKind(key, kinds) {
  if (WK_DECK.test(key)) return 'deck';
  const k = kinds && kinds[key];
  if (k === 'tree' || WK_TREE.test(key)) return 'tree';
  return k || (WK_SOLID.test(key) ? 'wall' : WK_LOW.test(key) ? 'low' : WK_ROCK.test(key) ? 'rock' : null);
}
// карта висот верху моделі (у її власних координатах): трикутники «засіваються» точками, у вузол сітки йде найвища
function wkField(parts, deck) {
  const bb = new THREE.Box3();
  for (const p of parts) { if (!p.geo.boundingBox) p.geo.computeBoundingBox(); bb.union(p.geo.boundingBox.clone().applyMatrix4(p.local)); }
  const sx = bb.max.x - bb.min.x, sz = bb.max.z - bb.min.z, cell = Math.max(sx, sz, 0.02) / 44;
  const nx = Math.max(2, Math.ceil(sx / cell) + 1), nz = Math.max(2, Math.ceil(sz / cell) + 1), top = new Float32Array(nx * nz).fill(WK_NONE);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (const p of parts) {
    const pos = p.geo.attributes.position, idx = p.geo.index, n = idx ? idx.count : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      A.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(p.local);
      B.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(p.local);
      C.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(p.local);
      const L = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)), k = Math.min(56, Math.max(1, Math.ceil(L / (cell * 0.6))));
      for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) {
        const u = i / k, w = j / k, q = 1 - u - w, y = A.y * q + B.y * u + C.y * w;
        const ci = Math.round((A.x * q + B.x * u + C.x * w - bb.min.x) / cell), cj = Math.round((A.z * q + B.z * u + C.z * w - bb.min.z) / cell);
        if (ci < 0 || cj < 0 || ci >= nx || cj >= nz) continue;
        const m = cj * nx + ci; if (y > top[m]) top[m] = y;
      }
    }
  }
  // щілини між дошками: порожній вузол між двома заповненими — середнє (сама модель при цьому не «товстішає»)
  const fill = top.slice();
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const m = j * nx + i; if (top[m] > -1e8) continue;
    const l = i > 0 ? top[m - 1] : WK_NONE, r = i < nx - 1 ? top[m + 1] : WK_NONE, u = j > 0 ? top[m - nx] : WK_NONE, d = j < nz - 1 ? top[m + nx] : WK_NONE;
    if (l > -1e8 && r > -1e8) fill[m] = (l + r) / 2; else if (u > -1e8 && d > -1e8) fill[m] = (u + d) / 2;
  }
  if (deck) {
    // настил (міст із колод, пірс): рівна поверхня по верхах колод — без «гребінки», по якій трусило б на кожному кроці
    const mx = fill.slice();
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let v = WK_NONE; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < nx && b < nz && fill[b * nx + a] > v) v = fill[b * nx + a]; }
      mx[j * nx + i] = fill[j * nx + i] > -1e8 ? v : WK_NONE;
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (mx[j * nx + i] < -1e8) { fill[j * nx + i] = WK_NONE; continue; }
      let sum = 0, n = 0; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < nx && b < nz && mx[b * nx + a] > -1e8) { sum += mx[b * nx + a]; n++; } }
      fill[j * nx + i] = sum / n;
    }
  }
  let rr = 0; for (const x of [bb.min.x, bb.max.x]) for (const z of [bb.min.z, bb.max.z]) rr = Math.max(rr, Math.hypot(x, z));
  return { x0: bb.min.x, z0: bb.min.z, cell, nx, nz, top: fill, r: rr + cell, h: bb.max.y - bb.min.y };
}
// верх моделі q у точці світу (x, z) або WK_NONE
function wkTop(q, x, z) {
  const dx = x - q.x, dz = z - q.z; if (dx * dx + dz * dz > q.r * q.r) return WK_NONE;
  const F = q.f, fx = ((dx * q.c - dz * q.sn) / q.sc - F.x0) / F.cell, fz = ((dx * q.sn + dz * q.c) / q.sc - F.z0) / F.cell;
  if (fx < -0.5 || fz < -0.5 || fx > F.nx - 0.5 || fz > F.nz - 0.5) return WK_NONE;
  const i = Math.max(0, Math.min(F.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(F.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j)), T = F.top, k = j * F.nx + i;
  const a = T[k], b = T[k + 1], c = T[k + F.nx], d = T[k + F.nx + 1];
  let v;
  if (a > -1e8 && b > -1e8 && c > -1e8 && d > -1e8) v = (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  else { v = tz < 0.5 ? (tx < 0.5 ? a : b) : (tx < 0.5 ? c : d); if (v < -1e8) return WK_NONE; }   // край моделі — найближчий вузол
  return q.y + v * q.sc;
}
function Walk(I) {
  const H = this.H = I.hmap, kinds = I.kinds || {}, fields = {};
  this.kinds = kinds; this.P = { y: 0, block: false, high: 0 };
  const GC = this.GC = 4, GN = this.GN = Math.ceil(2 * H.e / GC) + 1, grid = this.grid = new Array(GN * GN).fill(null);
  this.n = 0;
  for (const p of I.place) {
    const kd = wkKind(p[0], kinds); if (kd !== 'deck' && kd !== 'rock' && kd !== 'low') continue;
    const parts = I.protos[p[0]]; if (!parts) continue;
    const f = fields[p[0]] || (fields[p[0]] = wkField(parts, kd === 'deck'));
    const q = { f, x: p[1], y: p[2], z: p[3], c: Math.cos(p[4]), sn: Math.sin(p[4]), sc: p[5], r: f.r * p[5], deck: kd === 'deck' };
    const i0 = Math.max(0, Math.floor((q.x - q.r + H.e) / GC)), i1 = Math.min(GN - 1, Math.floor((q.x + q.r + H.e) / GC));
    const j0 = Math.max(0, Math.floor((q.z - q.r + H.e) / GC)), j1 = Math.min(GN - 1, Math.floor((q.z + q.r + H.e) / GC));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) (grid[j * GN + i] || (grid[j * GN + i] = [])).push(q);
    this.n++;
  }
}
Walk.prototype.kind = function (key) { return wkKind(key, this.kinds); };
// рельєф без моделей (метри); floor — те саме, але не глибше, ніж «по груди»
Walk.prototype.raw = function (x, z) {
  const H = this.H, fx = (x + H.e) / H.step, fz = (z + H.e) / H.step, n = H.n;
  const i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
  const h = H.h, a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
  return ((a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz) / 100;
};
Walk.prototype.floor = function (x, z) { return Math.max(this.raw(x, z), WK_WADE); };
Walk.prototype.depth = function (x, z, y) { return WK_SEA - (y == null ? this.floor(x, z) : y); };   // наскільки ноги під водою
Walk.prototype.cell = function (x, z) {
  const i = Math.floor((x + this.H.e) / this.GC), j = Math.floor((z + this.H.e) / this.GC);
  return i < 0 || j < 0 || i >= this.GN || j >= this.GN ? null : this.grid[j * this.GN + i];
};
// настил моста/пірса в точці (для сітки ботів) або WK_NONE
Walk.prototype.deck = function (x, z) {
  const L = this.cell(x, z); let y = WK_NONE;
  if (L) for (const q of L) if (q.deck) { const t = wkTop(q, x, z); if (t > y) y = t; }
  return y;
};
// на чому стоятимемо в (x, z), якщо ноги на висоті feet: P.y — опора, P.block — попереду уступ вище кроку, P.high — найвищий верх
Walk.prototype.probe = function (x, z, feet, P) {
  let y = this.floor(x, z), block = false, high = y;
  const L = this.cell(x, z);
  if (L) for (const q of L) {
    const t = wkTop(q, x, z); if (t <= y) continue;
    if (q.deck && t - feet > WK_HEAD) continue;   // настил високо над головою — проходимо під ним
    if (t > high) high = t;
    if (t - feet > (q.deck ? WK_DSTEP : WK_STEP)) { block = true; continue; }   // на колоду моста з берега — крок вищий
    y = t;
  }
  P.y = y; P.block = block; P.high = high; return P;
};
// Крок гравця. st = { x, z, gy, jy, jvy }: gy — висота опори, jy — наскільки ноги над нею (стрибок/падіння).
// (nx, nz) — куди хоче стати; boxes — коробки { x, z, w, d, h, c?, sn?, dead?, soft? } (soft — каміння/колоди: їх замінює карта висот).
// Після виклику: st.shift — на скільки пересунути згладжену висоту (щоб перехід «опора ↔ політ» був без ривка), st.landed — щойно приземлився.
Walk.prototype.move = function (st, nx, nz, boxes) {
  const P = this.P, ox = st.x, oz = st.z; let feet = st.gy + (st.jy > 0 ? st.jy : 0);
  st.shift = 0; st.landed = false;
  this.probe(ox, oz, feet, P);
  if (P.block) { st.gy = P.high; st.jy = 0; feet = P.high; }   // опинився «всередині» каменя (поява, поправка сервера) — виштовхуємо нагору
  let x = nx, z = nz;
  const dx = nx - ox, dz = nz - oz, L = Math.hypot(dx, dz);
  // пробуємо точку й 0.3 м попереду (радіус тіла): уступ вище кроку не пускає; тоді ковзаємо вздовж осей
  const ok = (px, pz, ax, az) => !this.probe(px + ax, pz + az, feet, P).block && !this.probe(px, pz, feet, P).block;
  if (L > 1e-6 && !ok(nx, nz, dx / L * 0.3, dz / L * 0.3)) {
    if (Math.abs(dx) > 1e-6 && ok(nx, oz, Math.sign(dx) * 0.3, 0)) { x = nx; z = oz; }
    else if (Math.abs(dz) > 1e-6 && ok(ox, nz, 0, Math.sign(dz) * 0.3)) { x = ox; z = nz; }
    else { x = ox; z = oz; }
  }
  let top = WK_NONE;
  if (boxes) for (const b of boxes) {
    if (b.dead || b.soft) continue;
    const ex = x - b.x, ez = z - b.z; let lx = ex, lz = ez;
    if (b.c !== undefined) { lx = ex * b.c - ez * b.sn; lz = ex * b.sn + ez * b.c; }
    const hx = b.w / 2 + WK_R, hz = b.d / 2 + WK_R;
    if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) continue;
    if (b.h - feet <= WK_STEP) { if (Math.abs(lx) < b.w / 2 + 0.12 && Math.abs(lz) < b.d / 2 + 0.12 && b.h > top) top = b.h; continue; }   // на ящик можна застрибнути
    if (hx - Math.abs(lx) < hz - Math.abs(lz)) lx = Math.sign(lx || 1) * hx; else lz = Math.sign(lz || 1) * hz;
    if (b.c !== undefined) { x = b.x + lx * b.c + lz * b.sn; z = b.z - lx * b.sn + lz * b.c; } else { x = b.x + lx; z = b.z + lz; }
  }
  this.probe(x, z, feet, P);
  if (P.block) { x = ox; z = oz; this.probe(x, z, feet, P); }
  const S = Math.max(P.y, top), d = S - st.gy, moved = Math.hypot(x - ox, z - oz);
  st.x = x; st.z = z;
  if (st.jy > 0) {   // у повітрі: опора під ногами змінилась — політ рахуємо від нової
    const j0 = st.jy; st.gy = S; st.jy = j0 - d;
    if (st.jy <= 0) { if (st.jvy > 0) st.jy = 0.001; else { st.jy = 0; st.jvy = 0; st.landed = true; } }
    st.shift = j0 - st.jy;
  } else if (d < -(0.3 + 1.5 * moved)) { st.gy = S; st.jy = -d; st.jvy = 0; st.shift = d; }   // зійшов з уступу (край моста, каменя) — падає
  else st.gy = S;
};
Walk.STEP = WK_STEP; Walk.SEA = WK_SEA; Walk.R = WK_R;

// ── граната: власна модель «лимонки» (корпус із насічкою, запал, важіль, кільце) — одна геометрія з кольорами у вершинах ──
let _nadeModel = null;
function nadeModel() {
  if (_nadeModel) return _nadeModel;
  const pos = [], nor = [], col = [], c = new THREE.Color(), m4 = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  const add = (g, hex, x, y, z, rx, ry, rz, colFn) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.applyMatrix4(m4.compose(v.set(x || 0, y || 0, z || 0), q.setFromEuler(e.set(rx || 0, ry || 0, rz || 0)), one));
    const P = ng.attributes.position, N = ng.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i));
      c.setHex(colFn ? colFn(P.getX(i), P.getY(i), P.getZ(i)) : hex).convertSRGBToLinear(); col.push(c.r, c.g, c.b);
    }
  };
  // корпус: «яйце» з поясками насічки (у пазах радіус менший і колір темніший)
  const R = 0.108, HY = 0.128, prof = [new THREE.Vector2(0.001, -HY)], BANDS = 6;
  const rAt = y => R * Math.sqrt(Math.max(0, 1 - Math.pow(y / HY, 2))) * (y > 0 ? 1 - 0.1 * y / HY : 1);
  for (let b = 0; b < BANDS; b++) {
    const y0 = -HY * 0.9 + (b / BANDS) * HY * 1.78, y1 = -HY * 0.9 + ((b + 1) / BANDS) * HY * 1.78, g = (y1 - y0) * 0.14;
    prof.push(new THREE.Vector2(rAt(y0) - 0.009, y0), new THREE.Vector2(rAt(y0 + g), y0 + g), new THREE.Vector2(rAt(y1 - g), y1 - g), new THREE.Vector2(rAt(y1) - 0.009, y1));
  }
  prof.push(new THREE.Vector2(0.04, HY * 0.93));
  const body = new THREE.LatheGeometry(prof, 16); body.computeVertexNormals();
  const SEG = Math.PI * 2 / 8;
  add(body, 0, 0, 0, 0, 0, 0, 0, (x, y, z) => {
    const r = Math.hypot(x, z), groove = r < rAt(y) - 0.004 && Math.abs(y) < HY * 0.9, a = Math.atan2(z, x) + Math.PI, slit = Math.abs((a / SEG) - Math.round(a / SEG)) < 0.07 && Math.abs(y) < HY * 0.8;
    return groove || slit ? 0x2c3619 : 0x52632e;
  });
  add(new THREE.CylinderGeometry(0.043, 0.05, 0.03, 12), 0x3a3f36, 0, HY + 0.008);              // горловина
  add(new THREE.CylinderGeometry(0.03, 0.034, 0.06, 10), 0x8b9096, 0, HY + 0.05);               // запал
  add(new THREE.BoxGeometry(0.052, 0.02, 0.04), 0x767b81, 0.004, HY + 0.088);                    // головка запалу
  add(new THREE.BoxGeometry(0.075, 0.011, 0.034), 0x9aa0a6, 0.05, HY + 0.096, 0, 0, 0, -0.18);   // важіль: верхня полиця
  add(new THREE.BoxGeometry(0.011, 0.185, 0.034), 0x9aa0a6, 0.106, HY - 0.012, 0, 0, 0, 0.2);    // важіль уздовж корпусу
  add(new THREE.CylinderGeometry(0.005, 0.005, 0.07, 6), 0xd4d7da, -0.012, HY + 0.07, 0, Math.PI / 2, 0, 0);   // чека
  add(new THREE.TorusGeometry(0.034, 0.006, 6, 16), 0xd4d7da, -0.012, HY + 0.062, 0.062, 0, Math.PI / 2, 0);   // кільце
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return (_nadeModel = { geo, mat: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 26, specular: 0x30342c }) });
}

// ══ ТОЧНІ ПРОМЕНІ ДЛЯ КУЛЬ: трикутники самих моделей, а не коробки довкола них ══
// Коробки зіткнень більші за модель (дерево — 0.8 м при стовбурі 0.4; будинок — разом із повітрям під стріхою; камінь — прямокутник),
// тож куля «влучала» в порожнє місце поруч. Тут відрізок спершу відсіюється кулею довкола моделі, а далі звіряється з її трикутниками.
// Листя (картки з прозорістю) кулі пропускає. Спільне для фіналу (shootout.js) і сторінки гравця (play.js).
function shGeo(parts) {
  const use = []; let n = 0;
  for (const part of parts) {
    if (part.mat && part.mat.userData && part.mat.userData.leaf) continue;
    const pos = part.geo.attributes.position; if (!pos) continue;
    use.push(part); n += part.geo.index ? part.geo.index.count : pos.count;
  }
  n -= n % 3;
  const T = new Float32Array(n * 3), v = new THREE.Vector3(); let k = 0;
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (const part of use) {
    const pos = part.geo.attributes.position, idx = part.geo.index, N = idx ? idx.count : pos.count;
    for (let i = 0; i < N - N % 3; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(part.local); T[k++] = v.x; T[k++] = v.y; T[k++] = v.z;
      if (v.x < x0) x0 = v.x; if (v.x > x1) x1 = v.x; if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y; if (v.z < z0) z0 = v.z; if (v.z > z1) z1 = v.z;
    }
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2; let r2 = 0;
  for (let i = 0; i < k; i += 3) { const d = (T[i] - cx) * (T[i] - cx) + (T[i + 1] - cy) * (T[i + 1] - cy) + (T[i + 2] - cz) * (T[i + 2] - cz); if (d > r2) r2 = d; }
  return { T, n: k / 9, cx, cy, cz, r: Math.sqrt(r2) };
}
function Shots(I) {
  const kinds = I.kinds || {}, geos = {}; this.items = [];
  for (const p of I.place) {
    if (!wkKind(p[0], kinds)) continue;   // трава, квіти, кущі — не перешкода
    const parts = I.protos[p[0]]; if (!parts || !parts.length) continue;
    const g = geos[p[0]] || (geos[p[0]] = shGeo(parts)); if (!g.n) continue;
    const c = Math.cos(p[4]), s = Math.sin(p[4]), sc = p[5];
    this.items.push({ g, x: p[1], y: p[2], z: p[3], c, s, inv: 1 / sc, wx: p[1] + (g.cx * c + g.cz * s) * sc, wy: p[2] + g.cy * sc, wz: p[3] + (-g.cx * s + g.cz * c) * sc, r: g.r * sc });
  }
}
// частка відрізка (0…1) до першого влучання в модель; 1 — шлях вільний
Shots.prototype.cast = function (x0, y0, z0, x1, y1, z1) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L2 = dx * dx + dy * dy + dz * dz; let best = 1;
  if (L2 < 1e-9) return 1;
  for (const it of this.items) {
    const mx = it.wx - x0, my = it.wy - y0, mz = it.wz - z0; let u = (mx * dx + my * dy + mz * dz) / L2; u = u < 0 ? 0 : u > best ? best : u;
    const ex = mx - dx * u, ey = my - dy * u, ez = mz - dz * u; if (ex * ex + ey * ey + ez * ez > it.r * it.r) continue;
    const ax = (x0 - it.x) * it.inv, az = (z0 - it.z) * it.inv, ox = ax * it.c - az * it.s, oy = (y0 - it.y) * it.inv, oz = ax * it.s + az * it.c;
    const bx = dx * it.inv, bz = dz * it.inv, rx = bx * it.c - bz * it.s, ry = dy * it.inv, rz = bx * it.s + bz * it.c;
    const T = it.g.T;
    for (let i = 0, n = T.length; i < n; i += 9) {
      const e1x = T[i + 3] - T[i], e1y = T[i + 4] - T[i + 1], e1z = T[i + 5] - T[i + 2], e2x = T[i + 6] - T[i], e2y = T[i + 7] - T[i + 1], e2z = T[i + 8] - T[i + 2];
      const px = ry * e2z - rz * e2y, py = rz * e2x - rx * e2z, pz = rx * e2y - ry * e2x;
      const det = e1x * px + e1y * py + e1z * pz; if (det > -1e-12 && det < 1e-12) continue;
      const inv = 1 / det, tx = ox - T[i], ty = oy - T[i + 1], tz = oz - T[i + 2];
      const uu = (tx * px + ty * py + tz * pz) * inv; if (uu < 0 || uu > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const vv = (rx * qx + ry * qy + rz * qz) * inv; if (vv < 0 || uu + vv > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > 1e-4 && t < best) best = t;
    }
  }
  return best;
};

window.BR3 = {
  V, loadGLB, loadJSON, loadKit, loadIsland, buildIsland, hue, colorOf, cssOf, snd, sndInit, sndLoop, sndLoopStop, tintMat, zoneMat, propMat, waterMat, makeSky, zoneWall, ZU,
  Crowd, Ragdoll, Debris, Fx, Labels, makeRenderer, lights, focusSun, skyTex, rndDir, C, PARTS, ZERO,
  Walk, Shots, nadeModel,
};
})();
