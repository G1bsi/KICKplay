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
const V = '20261221a';
const BASE = '/assets/models/br/';
const cache = {};
// нова three (r187, public/vendor/three-r187.js): кольори «як є» й світло як у r128 дає її шар сумісності (tools/three-compat.js);
// тут лише нові назви шматків шейдера й UV-шарів. NEXT = false — запасна стара r128 (сторінка з ?three=old)
const NEXT = +THREE.REVISION >= 152, LI = 1;
const ENC = NEXT ? '  #include <colorspace_fragment>' : '  #include <encodings_fragment>';
const srgb = t => { if (NEXT) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding; return t; };
// текстура бійця: матеріал у грі власний (колір гравця в шейдері), тож карту кольору беремо з матеріалу моделі
function soldMap(g) {
  if (g._map === undefined) { let t = null; g.scene.traverse(n => { if (n.isMesh && n.material && n.material.map) t = n.material.map; }); g._map = t; }
  return g._map;
}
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
  'br-step1', 'br-step2', 'br-step3', 'br-step4', 'br-magout', 'br-magin', 'br-bolt', 'br-empty', 'br-hurt', 'br-heart', 'br-whiz', 'br-ping', 'br-jland', 'br-pin', 'br-ads', 'br-kill', 'br-sniper', 'br-shotgun', 'br-pump', 'br-boltact'];
// фонові петлі: назва → довжина петлі, с (див. KPS.loop)
const LOOPS = { 'br-amb': 26, 'br-storm': 9 };
// Загальна гучність режиму на сторінці стрімера (лобі й фінал): два стрімери сказали, що гучно (2026-12-10) — удвічі тихіше.
// Сторінка гравця /play лишається як була: там гравець чує лише свій бій.
const SND_K = /\/play(\.html)?\/?$/.test(location.pathname) ? 1 : 0.25;
let sndLoaded = false;
function sndInit() { if (sndLoaded || !window.KPS) return; sndLoaded = true; SND.forEach(n => KPS.load(n)); }
const lastSnd = {};
function snd(name, vol, rate, minGap, pan) {
  if (!window.KPS) return;
  const now = performance.now();
  if (minGap && lastSnd[name] && now - lastSnd[name] < minGap) return;
  lastSnd[name] = now;
  KPS.play(name, (vol == null ? 0.7 : vol) * SND_K, rate || 1, pan || 0);
}
// фонова петля (атмосфера острова, гул бурі): одна на назву; гучність міняємо плавно
const loops = {};
function sndLoop(name, vol, smooth) {
  if (!window.KPS || !KPS.loop) return;
  vol *= SND_K;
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
  uCell: { value: 16 }, uHalf: { value: 80 }, uGridW: { value: 0.07 },                                    // сітка: клітинка й пів-сторони поля (з island3.json)
  uFog: { value: new THREE.Color(0.40, 0.68, 0.91) },                            // колір обрію: туман сцени, небо й далека вода — один
  uSun: { value: new THREE.Vector3(-0.5, 0.8, 0.33).normalize() },
  uWFar: { value: new THREE.Vector2(260, 640) },                                 // де далека вода зливається з обрієм (велика карта рухає це разом із туманом)
};
const GLSL_NOISE = [
  'float brHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
  'float brNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
  '  return mix(mix(brHash(i), brHash(i + vec2(1.0, 0.0)), f.x), mix(brHash(i + vec2(0.0, 1.0)), brHash(i + vec2(1.0, 1.0)), f.x), f.y); }'].join('\n');
// вітер: верхівки дерев, кущі й трава гойдаються (фаза — від місця інстанса, амплітуда — від висоти вершини)
const GLSL_SWAY = [
  '#if defined( USE_INSTANCING ) || defined( USE_BATCHING )',
  '  #ifdef USE_BATCHING',
  '  vec2 brIp = batchingMatrix[3].xz; float brH = max(position.y, 0.0);',
  '  #else',
  '  vec2 brIp = instanceMatrix[3].xz; float brH = max(position.y, 0.0);',
  '  #endif',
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
      '#ifdef USE_BATCHING',
      '  vWPos = (modelMatrix * batchingMatrix * vec4(transformed, 1.0)).xyz;',
      '#elif defined( USE_INSTANCING )',
      '  vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;',
      '#else',
      '  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      '#endif',
      (o.splat ? 'vSplat = aSplat; vForest = aForest; vWN = normalize(mat3(modelMatrix) * normal);' : '')].join('\n'));
  let fs = sh.fragmentShader;
  // «детальна» текстура: множник довкола 0.5 (0.5 = без змін) поверх вершинного кольору — палітра лишається своя
  if (o.tex2) fs = fs.replace('#include <map_fragment>', '#ifdef USE_MAP\n  vec4 texelColor = texture2D(map, ' + (NEXT ? 'vMapUv' : 'vUv') + ');\n  diffuseColor *= vec4(texelColor.rgb * 2.0, texelColor.a);\n#endif');
  // листя-картки: світло не залежить від боку картки, трохи просвічує
  if (o.leaf) fs = fs.replace('reflectedLight.indirectDiffuse += ( gl_FrontFacing ) ? vIndirectFront : vIndirectBack;', 'reflectedLight.indirectDiffuse += vIndirectFront;')
    .replace('reflectedLight.directDiffuse = ( gl_FrontFacing ) ? vLightFront : vLightBack;', 'reflectedLight.directDiffuse = vLightFront + vLightBack * 0.25;')
    // r152+: Lambert рахується в пікселі, нормаль зворотного боку перевертається — повертаємо її назад (обидва боки картки світяться однаково)
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n  normal *= faceDirection;\n#endif');
  // рельєф: шість текстур змішуються вагами з вершин (трава → ліс → ґрунт → пісок → скеля → сніг); скеля — з трьох боків (без розтягів на схилах)
  if (o.splat) fs = fs.replace('#include <color_fragment>', [
    '#include <color_fragment>',
    '{ vec2 tp = vWPos.xz;',
    '  vec3 dG = texture2D(tGrass, tp * 0.31).rgb, dM = texture2D(tGrass, tp * 0.027 + 0.37, 4.5).rgb;',
    '  vec3 dF = texture2D(tForest, tp * 0.26).rgb, dD = texture2D(tDirt, tp * 0.3).rgb, dS = texture2D(tSand, tp * 0.36).rgb, dN = texture2D(tSnow, tp * 0.3).rgb;',
    '  vec3 wn = abs(normalize(vWN)); wn = wn * wn; wn = wn * wn; wn /= (wn.x + wn.y + wn.z);',
    '  vec3 dR = texture2D(tRock, vWPos.zy * 0.2).rgb * wn.x + texture2D(tRock, tp * 0.2).rgb * wn.y + texture2D(tRock, vWPos.xy * 0.2).rgb * wn.z;',
    '  vec3 det = mix(dG, dF, vForest);',
    '  det = mix(det, dD, vSplat.z); det = mix(det, dS, vSplat.y); det = mix(det, dR, vSplat.x); det = mix(det, dN, vSplat.w);',
    '  det = (det - 0.5) * 1.25 + 0.5;',
    '  det *= mix(vec3(1.0), dM * 2.0, 0.6 * (1.0 - max(vSplat.x, vSplat.w)));',
    '  diffuseColor.rgb *= det * 2.0; }'].join('\n'));
  sh.fragmentShader = ['varying vec3 vWPos;', (o.splat ? 'uniform sampler2D tGrass, tForest, tDirt, tSand, tRock, tSnow; varying vec4 vSplat; varying float vForest; varying vec3 vWN;' : ''), 'uniform float uTime; uniform vec4 uZone; uniform vec4 uRed; uniform float uGrid; uniform vec2 uHover; uniform float uZoneSq; uniform float uCell; uniform float uHalf; uniform float uGridW;',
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
        '  float ln = 1.0 - min(smoothstep(uGridW, uGridW + fw.x, g.x), smoothstep(uGridW, uGridW + fw.y, g.y));',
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
  m.userData.brzOpt = { sway: !!o.sway, tex2: !!o.tex2, leaf: !!o.leaf, grid: !!o.grid, detail: !!o.detail };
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
  'p_fabric.jpg', 'p_thatch.jpg', 'p_rockface.jpg', 'leaves.webp', 'p_brick.jpg', 'p_asphalt.jpg', 'p_corr.jpg', 'p_concrete.jpg', 'p_paving.jpg', 'p_glass.jpg'];
// o_* — власні процедурні поверхні споруд (tools/br_textures_own.py); ?ext=old повертає попередні p_* (Poly Haven)
const OLD_ART = /[?&]ext=old/.test(location.search), OWN_TEX = { wood: 1, bark: 1, stone: 1, plaster: 1, metal: 1, roof: 1, fabric: 1, thatch: 1, brick: 1, corr: 1 };
// p_brick / p_asphalt / p_corr / p_concrete / p_paving — процедурні (tools/br_textures_extra.py), для великої карти
const CLASS_TEX = { wood: 'p_wood', bark: 'p_bark', stone: 'p_stone', rock: 'p_rockface', plaster: 'p_plaster', metal: 'p_metal', roof: 'p_roof', fabric: 'p_fabric', thatch: 'p_thatch', grass: 't_grass', leaf: 'leaves',
  brick: 'p_brick', asphalt: 'p_asphalt', corr: 'p_corr', concrete: 'p_concrete', paving: 'p_paving', glass: 'p_glass', dirt: 't_dirt' };
TEX_LIST.push('o_slate.jpg', 'o_rust.jpg', 'o_asphalt.jpg'); CLASS_TEX.rasph = 'o_asphalt'; CLASS_TEX.rdirt = 't_dirt'; TEX_LIST.push('o_tuft.webp'); CLASS_TEX.slate = 'o_slate'; CLASS_TEX.rust = 'o_rust';
if (!OLD_ART) for (const k in OWN_TEX) { TEX_LIST[TEX_LIST.indexOf('p_' + k + '.jpg')] = 'o_' + k + '.jpg'; CLASS_TEX[k] = 'o_' + k; }
// природа (tools/br_textures_nature.py): рельєф t_*, камінь брил, атлас листя — файли o_t_*, o_rock, o_leaves під тими самими ключами
if (!OLD_ART) { TEX_LIST.forEach((f, i) => { if (/^t_/.test(f)) TEX_LIST[i] = 'o_' + f; }); TEX_LIST[TEX_LIST.indexOf('leaves.webp')] = 'o_leaves.webp'; TEX_LIST[TEX_LIST.indexOf('p_rockface.jpg')] = 'o_rock.jpg'; CLASS_TEX.rock = 'o_rock'; }
TEX_LIST.push('o_trees.webp'); CLASS_TEX.leaf2 = 'o_trees'; TEX_LIST.push('o_crops.webp'); CLASS_TEX.crop = 'o_crops';   // власні дерева й кущі (tools/br_textures_trees.py + blender/br_trees.py): нормалі й затінення вже в моделі
function loadTex() {
  return cache.__tex || (cache.__tex = Promise.all(TEX_LIST.map(f => new Promise(res => new THREE.TextureLoader().load(BASE + 'tex/' + f + '?v=' + V, t => {
    const n = f.replace(/\..*$/, '').replace(/^o_(t_|leaves)/, '$1');
    t.flipY = false; t.anisotropy = 4;                                   // UV із glTF: v згори вниз
    if (n !== 'leaves' && n !== 'o_trees' && n !== 'o_crops') t.wrapS = t.wrapT = THREE.RepeatWrapping;
    TEXS[n] = t; res();
  }, undefined, () => res())))));                                        // не завантажилась — поверхня лишиться гладкою, без текстури
}
// вода: прозора мілина (видно дно), бірюза → синь із глибиною, рухома піна вздовж берега, відблиски; далеко — тане в обрії
function waterMat(hTex, e) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: ZU.uTime, uH: { value: hTex }, uE: { value: e }, uZone: ZU.uZone, uZoneSq: ZU.uZoneSq, uFog: ZU.uFog, uWFar: ZU.uWFar },
    transparent: true,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: [
      'uniform float uTime; uniform sampler2D uH; uniform float uE; uniform vec4 uZone; uniform float uZoneSq; uniform vec3 uFog; uniform vec2 uWFar; varying vec3 vW;',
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
      '  float far = smoothstep(uWFar.x, uWFar.y, length(vW.xz - cameraPosition.xz));',
      '  c = mix(c, uFog, far); a = max(a, far);',
      '  gl_FragColor = vec4(c, a);',
      '  #include <tonemapping_fragment>',
      ENC,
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
      ENC,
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
// ── парашут і корона переможця: будуються тут (вершинні кольори; пурпурний (1,0,1) фарбується кольором гравця) ──
const KC = h => { const c = new THREE.Color(h).convertSRGBToLinear(); return [c.r, c.g, c.b]; };
const K_TINT = [1, 0, 1];
// збирач трикутників із пласкими нормалями
function kitGeo(build) {
  const P = [], C = [];
  const tri = (a, b, c, col) => { P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); for (let i = 0; i < 3; i++) C.push(col[0], col[1], col[2]); };
  const quad = (a, b, c, d, col) => { tri(a, b, c, col); tri(a, c, d, col); };
  // тонка «линва» між двома точками (тригранна)
  const rope = (a, b, r, col) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), u = new THREE.Vector3(0, 0, 1).cross(d);
    if (u.lengthSq() < 1e-4) u.set(1, 0, 0); u.normalize(); const w = new THREE.Vector3().crossVectors(d, u);
    const ring = q => [0, 1, 2].map(k => { const an = k * 2.094; return [q[0] + (u.x * Math.cos(an) + w.x * Math.sin(an)) * r, q[1] + (u.y * Math.cos(an) + w.y * Math.sin(an)) * r, q[2] + (u.z * Math.cos(an) + w.z * Math.sin(an)) * r]; });
    const A = ring(a), B = ring(b); for (let k = 0; k < 3; k++) quad(A[k], A[(k + 1) % 3], B[(k + 1) % 3], B[k], col);
  };
  // готова геометрія three (куля, конус…) із матрицею й кольором
  const add = (g, m, col) => {
    const n = g.index ? g.toNonIndexed() : g; if (m) n.applyMatrix4(m); const a = n.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) { P.push(a[i], a[i + 1], a[i + 2]); C.push(col[0], col[1], col[2]); }
  };
  build({ tri, quad, rope, add });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}
// парашут-«крило»: прямокутний купол із дев'яти секцій, вигнутий дугою, з відкритими повітрозабірниками спереду (+z),
// стабілізаторами по краях і стропами до двох вільних кінців над плечима. Початок координат — плечі бійця.
function makeChute() {
  const WHITE = KC('#ece8dc'), DARK = KC('#23262b'), LINE = KC('#d9d5c8'), WEB = KC('#3a3d42');
  return kitGeo(({ tri, quad, rope }) => {
    const N = 9, R = 3.3, TOP = 3.35, HALF = 0.62;                       // секцій, радіус дуги, висота верху, пів-кута дуги
    // профіль секції (z — уздовж хорди, y — товщина): верх і низ
    const TOPP = [[1.0, -0.02], [0.82, 0.15], [0.35, 0.2], [-0.35, 0.13], [-1.05, 0.0]], BOT = [[1.0, -0.02], [0.84, -0.13], [0.35, -0.12], [-0.35, -0.07], [-1.05, 0.0]];
    // точка купола: s — уздовж розмаху (−1…1), профільна (z, dy); bulge — секція трохи надута між нервюрами
    const at = (s, z, dy, bulge) => { const th = s * HALF, rr = R + dy + bulge; return [Math.sin(th) * rr, TOP - R + Math.cos(th) * rr, z]; };
    for (let c = 0; c < N; c++) {
      const col = c % 2 === 0 ? K_TINT : WHITE;
      for (let h = 0; h < 2; h++) {
        const s0 = -1 + (c + h * 0.5) * 2 / N, s1 = s0 + 1 / N, b0 = h ? 0.05 : 0, b1 = h ? 0 : 0.05;
        for (let k = 0; k < 4; k++) {
          quad(at(s0, TOPP[k][0], TOPP[k][1], b0), at(s1, TOPP[k][0], TOPP[k][1], b1), at(s1, TOPP[k + 1][0], TOPP[k + 1][1], b1), at(s0, TOPP[k + 1][0], TOPP[k + 1][1], b0), col);
          if (k > 0) quad(at(s0, BOT[k][0], BOT[k][1], 0), at(s0, BOT[k + 1][0], BOT[k + 1][1], 0), at(s1, BOT[k + 1][0], BOT[k + 1][1], 0), at(s1, BOT[k][0], BOT[k][1], 0), col);
        }
        // повітрозабірник: темна «паща» спереду між верхньою й нижньою кромками
        quad(at(s0, 0.8, 0.13, b0), at(s1, 0.8, 0.13, b1), at(s1, 0.8, -0.12, 0), at(s0, 0.8, -0.12, 0), DARK);
      }
    }
    for (const sg of [-1, 1]) {                                          // бічні стабілізатори
      const top = at(sg, 0.7, 0, 0), topB = at(sg, -0.9, 0, 0), dn = at(sg * 1.02, 0.45, -0.7, 0), dnB = at(sg * 1.02, -0.5, -0.55, 0);
      quad(top, topB, dnB, dn, K_TINT);
    }
    // стропи: від чотирьох нервюр (перед і зад) — до вільних кінців над плечима
    for (const sg of [-1, 1]) {
      const riser = [sg * 0.26, 0.42, 0], sh = [sg * 0.19, -0.02, 0.02];
      rope(sh, riser, 0.022, WEB);
      for (const rib of [1, 0.45]) for (const z of [0.6, -0.45]) rope(riser, at(sg * rib, z, z > 0 ? -0.12 : -0.08, 0), 0.009, LINE);
      rope(riser, at(sg, -1.0, 0, 0), 0.007, LINE);                      // стропа керування до задньої кромки
    }
  });
}
// корона: обруч із валиками, вісім зубців (високі з кулями й низькі — навперемін), камені на обручі, оксамитова шапочка всередині
function makeCrown() {
  const GOLD = KC('#e3ae2a'), GOLD2 = KC('#f4cf5a'), GOLD3 = KC('#b47f16'), VELVET = KC('#7c1626'), GEMS = [KC('#c8172f'), KC('#1f6fd6'), KC('#1f9a55')], PEARL = KC('#f3efe4');
  return kitGeo(({ tri, quad, add }) => {
    const M = new THREE.Matrix4(), R = 0.255, SEG = 24, mT = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    const ring = (r, y) => { const o = []; for (let k = 0; k <= SEG; k++) { const a = k / SEG * Math.PI * 2; o.push([Math.cos(a) * r, y, Math.sin(a) * r]); } return o; };
    const band = (A, B, col) => { for (let k = 0; k < SEG; k++) quad(A[k], B[k], B[k + 1], A[k + 1], col); };
    // обруч: нижній валик, стінка, верхній валик; ізсередини — темніше золото
    band(ring(R + 0.018, 0), ring(R + 0.018, 0.03), GOLD2); band(ring(R + 0.018, 0.03), ring(R, 0.04), GOLD2);
    band(ring(R, 0.04), ring(R, 0.12), GOLD);
    band(ring(R, 0.12), ring(R + 0.016, 0.13), GOLD2); band(ring(R + 0.016, 0.13), ring(R + 0.016, 0.155), GOLD2); band(ring(R + 0.016, 0.155), ring(R - 0.012, 0.155), GOLD2);
    band(ring(R - 0.012, 0.155), ring(R - 0.012, 0), GOLD3); band(ring(R + 0.018, 0), ring(R - 0.012, 0), GOLD3);
    // зубці: плаский «лист» із трьох точок, вигнутий по колу
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2, tall = k % 2 === 0, hw = tall ? 0.2 : 0.15, h = tall ? 0.25 : 0.15, rr = R - 0.003;
      const pt = (da, y, r) => [Math.cos(a + da) * (r || rr), y, Math.sin(a + da) * (r || rr)];
      const L = pt(-hw, 0.15), Rr = pt(hw, 0.15), Lm = pt(-hw * 0.42, 0.15 + h * 0.5), Rm = pt(hw * 0.42, 0.15 + h * 0.5), T = pt(0, 0.15 + h, rr + 0.012), C0 = pt(0, 0.15);
      for (const [p, q, r3] of [[L, C0, Lm], [C0, Rm, Lm], [C0, Rr, Rm], [Lm, Rm, T]]) { tri(p, q, r3, GOLD); }
      add(new THREE.SphereGeometry(tall ? 0.03 : 0.021, 8, 6), mT(T[0], T[1] + (tall ? 0.022 : 0.014), T[2]), tall ? PEARL : GOLD2);
      // камінь на обручі під зубцем (великий під високим)
      M.makeRotationY(-a).premultiply(mT(Math.cos(a) * (R + 0.006), 0.08, Math.sin(a) * (R + 0.006)));
      add(new THREE.OctahedronGeometry(tall ? 0.034 : 0.022, 0).scale(0.55, 1, 1), M.clone(), GEMS[k % 3]);
    }
    // оксамитова шапочка й золота кулька зверху
    add(new THREE.SphereGeometry(R - 0.02, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1), mT(0, 0.14, 0), VELVET);
    add(new THREE.SphereGeometry(0.032, 8, 6), mT(0, 0.14 + (R - 0.02) * 0.62 + 0.02, 0), GOLD2);
  });
}
function loadKit() {
  if (KIT) return Promise.resolve(KIT);
  return loadGLB('kit.glb').then(g => {
    const geo = {};
    g.scene.traverse(o => { if (o.isMesh) { o.updateMatrixWorld(true); const gg = o.geometry.clone(); gg.applyMatrix4(o.matrixWorld); geo[o.name.replace(/^BR_/, '')] = gg; } });
    // GLTF кладе об'єкт у вузол з тим самим іменем; якщо меш названо інакше — беремо ім'я батька
    if (!geo.Torso) g.scene.traverse(o => { if (o.isMesh && o.parent && /^BR_/.test(o.parent.name)) geo[o.parent.name.replace(/^BR_/, '')] = geo[o.parent.name.replace(/^BR_/, '')] || o.geometry; });
    geo.Chute = makeChute(); geo.Crown = makeCrown();   // власні моделі замість мультяшних із kit.glb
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
const BUL = [260, 520, 220];   // швидкість кулі, м/с: автомат, снайперка, дробовик
class Fx {
  constructor(scene, ground) {
    const ico = new THREE.IcosahedronGeometry(1, 0);
    this.glow = this.pool(scene, ico, new THREE.MeshBasicMaterial({ toneMapped: false }), 1600);
    this.smoke = this.pool(scene, ico, new THREE.MeshLambertMaterial({ flatShading: true }), 900);
    this.ground = ground || (() => 0);
    this.rings = [];
    this.scene = scene; this.shake = 0;
    this.S = 1;   // масштаб ефектів (лобі великої карти: фігурки здалеку великі — і пил/вибухи теж)
    this.soft = this.softPool(scene, 700);
  }
  // М'які клуби (дим, пил, вогонь): плоскі «хмарки» обличчям до камери з розмитими краями — замість гранчастих куль,
  // які зблизька (від першої особи) виглядали сірою брилою. aFx = (прозорість, поворот, частка «світіння»).
  softPool(scene, cap) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x = cv.getContext('2d');
    let sd = 7; const rn = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 70; i++) {   // хмарка з багатьох плям різної яскравості: нерівний край, грудкувата середина, згори світліша
      const a = rn() * 6.283, d = Math.sqrt(rn()) * 66, r = 20 + rn() * 34, cx = 128 + Math.cos(a) * d, cy = 128 + Math.sin(a) * d;
      const sh = Math.round(Math.max(90, Math.min(255, 178 - (cy - 128) * 0.7 + (rn() - 0.5) * 90))), c = 'rgba(' + sh + ',' + sh + ',' + sh + ',';
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, c + '0.5)'); g.addColorStop(0.5, c + '0.24)'); g.addColorStop(1, c + '0)');
      x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    }
    const tex = new THREE.CanvasTexture(cv); tex.premultiplyAlpha = false;
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null } }]), fog: true, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: ['attribute vec3 aFx;', 'varying vec2 vUv;', 'varying vec3 vCol;', 'varying vec2 vA;', 'varying float vDepth;', 'void main() {',
        '  vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);',
        '  float sc = length(instanceMatrix[0].xyz), cr = cos(aFx.y), sr = sin(aFx.y);',
        '  c.xy += vec2(position.x * cr - position.y * sr, position.x * sr + position.y * cr) * sc * 2.6;',   // розмита пляма займає ~3/4 квадрата — тож квадрат трохи більший за «радіус»
        '  vUv = uv; vA = vec2(aFx.x, aFx.z); vDepth = -c.z;',
        '  #ifdef USE_INSTANCING_COLOR', '  vCol = instanceColor;', '  #else', '  vCol = vec3(1.0);', '  #endif',
        '  gl_Position = projectionMatrix * c;', '}'].join('\n'),
      fragmentShader: ['uniform sampler2D map;', 'varying vec2 vUv;', 'varying vec3 vCol;', 'varying vec2 vA;', 'varying float vDepth;',
        '#ifdef USE_FOG', 'uniform vec3 fogColor;', '#ifdef FOG_EXP2', 'uniform float fogDensity;', '#else', 'uniform float fogNear;', 'uniform float fogFar;', '#endif', '#endif',
        'void main() {',
        '  vec4 t = texture2D(map, vUv);',
        '  float a = clamp((t.a - 0.06) * 1.7, 0.0, 1.0) * vA.x;',
        '  if (a < 0.004) discard;',
        '  vec3 col = vCol * (0.4 + 0.85 * t.r);',   // грудки світліші й темніші — клуб не виглядає рівною плямою
        '  #ifdef USE_FOG', '  #ifdef FOG_EXP2', '  float ff = 1.0 - exp(-fogDensity * fogDensity * vDepth * vDepth);', '  #else', '  float ff = smoothstep(fogNear, fogFar, vDepth);', '  #endif',
        '  col = mix(col, fogColor * (1.0 - vA.y), ff);', '  #endif',
        '  gl_FragColor = vec4(col, 1.0);',
        ENC,
        '  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vA.y));',
        '}'].join('\n') });
    mat.uniforms.map.value = tex;
    const geo = new THREE.PlaneGeometry(1, 1), fxA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); fxA.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aFx', fxA);
    const im = new THREE.InstancedMesh(geo, mat, cap); im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.renderOrder = 5;
    for (let i = 0; i < cap; i++) { im.setMatrixAt(i, ZERO); im.setColorAt(i, new THREE.Color(1, 1, 1)); }
    scene.add(im);
    return { im, cap, list: [], k: 0, fx: fxA, soft: true };
  }
  pool(scene, geo, mat, cap) {
    const im = new THREE.InstancedMesh(geo, mat, cap); im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) { im.setMatrixAt(i, ZERO); im.setColorAt(i, new THREE.Color(1, 1, 1)); }
    scene.add(im);
    return { im, cap, list: [], k: 0 };
  }
  add(pool, o) {
    // дим без власного обертання (не уламок) — м'який клуб; уламки й іскри лишаються гранчастими
    const P = pool === 'glow' ? this.glow : (pool === 'soft' || (!o.q && !o.dir)) ? this.soft : this.smoke;
    if (P.soft) { if (o.a == null) o.a = 0.55; if (o.rot == null) o.rot = Math.random() * 6.283; if (o.rv == null) o.rv = (Math.random() - 0.5) * 0.9; o.cset = 0; }
    const slot = P.k; P.k = (P.k + 1) % P.cap;
    const old = P.list.findIndex(x => x.slot === slot); if (old >= 0) P.list.splice(old, 1);
    const S = this.S; if (S !== 1) { if (o.s0 != null) o.s0 *= S; if (o.s1 != null) o.s1 *= S; if (o.v) o.v.multiplyScalar(S); if (o.g) o.g *= S; if (o.w) o.w *= S; }
    o.slot = slot; o.t = 0; o.c0 = o.c0 || new THREE.Color(1, 1, 1); o.c1 = o.c1 || o.c0; o.s1 = o.s1 == null ? o.s0 : o.s1;
    o.v = o.v || new THREE.Vector3(); o.g = o.g || 0; o.drag = o.drag || 0; o.q = o.q || null; o.bounce = o.bounce || 0;
    P.list.push(o); return o;
  }
  step(dt, camera) {
    if (this.wait && this.wait.length) { const due = []; this.wait = this.wait.filter(q => (q.t -= dt) > 0 || (due.push(q), false)); for (const q of due) q.fn(); }
    for (const P of [this.glow, this.smoke, this.soft]) {
      for (let n = P.list.length - 1; n >= 0; n--) {
        const o = P.list[n]; o.t += dt;
        if (o.t >= o.life) { P.im.setMatrixAt(o.slot, ZERO); P.list.splice(n, 1); continue; }
        if (o.delay) { if (o.t < o.delay) { P.im.setMatrixAt(o.slot, ZERO); continue; } }
        o.v.y += o.g * dt; if (o.drag) o.v.multiplyScalar(Math.max(0, 1 - o.drag * dt));
        o.p.addScaledVector(o.v, dt);
        if (o.bounce) { const gy = this.ground(o.p.x, o.p.z) + 0.05; if (o.p.y < gy) { o.p.y = gy; o.v.y = Math.abs(o.v.y) * o.bounce; o.v.x *= 0.6; o.v.z *= 0.6; } }
        const k = (o.t - (o.delay || 0)) / (o.life - (o.delay || 0));
        const e = o.ease === 'pop' ? Math.sin(Math.min(1, k * 1.15) * Math.PI) : (o.ease === 'grow' ? Math.min(1, k * (o.fin || 4)) * (1 - Math.max(0, (k - 0.6) / 0.4)) : 1 - k);
        const sc = o.s0 + (o.s1 - o.s0) * k;
        if (P.soft) {   // клуб: росте рівно (швидко на початку), а «крива» керує прозорістю — тане, а не стискається
          const S2 = o.s0 + (o.s1 - o.s0) * (1 - (1 - k) * (1 - k)); _m.makeScale(S2, S2, S2); _m.setPosition(o.p); P.im.setMatrixAt(o.slot, _m);
          o.rot += o.rv * dt; P.fx.setXYZ(o.slot, o.a * Math.max(0, e), o.rot, o.add || 0);
          if (o.c1 !== o.c0) { _col.copy(o.c0).lerp(o.c1, Math.min(1, k * (o.cs || 1))); P.im.setColorAt(o.slot, _col); }
          else if (!o.cset) { P.im.setColorAt(o.slot, o.c0); o.cset = 1; }
          continue;
        }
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
      P.im.instanceMatrix.needsUpdate = true; if (P.im.instanceColor) P.im.instanceColor.needsUpdate = true; if (P.fx) P.fx.needsUpdate = true;
    }
    for (let n = this.rings.length - 1; n >= 0; n--) {
      const r = this.rings[n]; r.t += dt; const k = r.t / r.life;
      if (k >= 1) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(n, 1); continue; }
      const sc = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - k, 2.2)); r.m.scale.set(sc, sc, sc); r.m.material.opacity = (1 - k) * r.a;
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }
  clear() {
    for (const P of [this.glow, this.smoke, this.soft]) { for (const o of P.list) P.im.setMatrixAt(o.slot, ZERO); P.list = []; P.im.instanceMatrix.needsUpdate = true; }
    for (const r of this.rings) this.scene.remove(r.m); this.rings = [];
  }
  ring(pos, r0, r1, color, life, a) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: a || 0.8, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.position.copy(pos); m.position.y += 0.15; this.scene.add(m);
    this.rings.push({ m, r0: r0 * this.S, r1: r1 * this.S, life, t: 0, a: a || 0.8 });
  }
  // ── готові ефекти ──
  // вибух (граната, бочка, ракета): спалах → вогняна куля з клубів → темний дим, що росте, підіймається й тане → пил низом; іскри й дрібні уламки
  boom(pos, power) {
    power = power || 1; const P = power;
    this.add('soft', { p: pos.clone().add(_a.set(0, 0.4 * P, 0)), s0: 1.1 * P, s1: 2.4 * P, life: 0.11, c0: C.white, c1: C.yellow, add: 1, a: 0.9, ease: 'pop', rv: 0 });
    for (let i = 0; i < 9 * P; i++) {
      const v = rndDir(_a).multiplyScalar(1.5 + Math.random() * 3.5 * P); v.y = Math.abs(v.y) * 0.9 + 1.2;
      this.add('soft', { p: pos.clone().addScaledVector(v, 0.08), v: v.clone(), drag: 3.2, g: 1.5, s0: (0.45 + Math.random() * 0.35) * P, s1: (1.1 + Math.random() * 0.7) * P,
        life: 0.32 + Math.random() * 0.28, c0: C.fire0, c1: C.fire1, cs: 1.5, add: 0.8, a: 0.55, ease: 'pop' });
    }
    for (let i = 0; i < 14 * P; i++) {
      const v = rndDir(_a).multiplyScalar(1.2 + Math.random() * 2.6 * P); v.y = Math.abs(v.y) * 0.8 + 1.1;
      this.add('soft', { p: pos.clone().addScaledVector(v, 0.18), v: v.clone(), drag: 1.7, g: 0.7, s0: (0.5 + Math.random() * 0.4) * P, s1: (1.25 + Math.random() * 0.8) * P,
        life: 1.9 + Math.random() * 1.5, delay: 0.04 + Math.random() * 0.12, c0: C.smoke0, c1: C.smoke1, a: 0.7, fin: 16, ease: 'grow' });
    }
    for (let i = 0; i < 10 * P; i++) {
      const a = Math.random() * Math.PI * 2, v = new THREE.Vector3(Math.cos(a), 0.06 + Math.random() * 0.12, Math.sin(a)).multiplyScalar(4 + Math.random() * 4 * P);
      this.add('soft', { p: pos.clone().add(_a.set(0, 0.25, 0)), v, drag: 3.2, s0: 0.35 * P, s1: (1.0 + Math.random() * 0.5) * P, life: 1.0 + Math.random() * 0.7, c0: C.dust, a: 0.22, ease: 'grow' });
    }
    for (let i = 0; i < 20 * P; i++) {
      const v = rndDir(_a).multiplyScalar(9 + Math.random() * 12 * P); v.y = Math.abs(v.y) * 1.2 + 3;
      this.add('glow', { p: pos.clone(), v: v.clone(), g: -24, s0: 0.05, s1: 0.015, life: 0.4 + Math.random() * 0.5, c0: C.spark, c1: C.orange, bounce: 0.4 });
    }
    for (let i = 0; i < 9 * P; i++) {
      const v = rndDir(_a).multiplyScalar(5 + Math.random() * 7); v.y = Math.abs(v.y) * 1.3 + 4;
      this.add('smoke', { p: pos.clone(), v: v.clone(), g: -26, s0: 0.035 + Math.random() * 0.05, life: 1.6, c0: C.dirt, bounce: 0.35, q: new THREE.Quaternion(), spin: 8, spinAx: rndDir(new THREE.Vector3()) });
    }
    this.ring(pos, 0.5, 7 * P, 0xffe0a0, 0.32, 0.4);
    this.shake = Math.min(1.4, this.shake + 0.55 * P);
  }
  muzzle(pos, dir) {
    this.add('glow', { p: pos.clone(), s0: 0.32, s1: 0.1, life: 0.06, c0: C.white, c1: C.yellow });
    this.add('glow', { p: pos.clone().addScaledVector(dir, 0.25), dir: dir.clone(), len: 0.6, w: 0.14, life: 0.05, c0: C.yellow, ease: 'pop' });
  }
  // куля: w — зброя (швидкість BUL). Повертає, за скільки секунд вона долетить
  tracer(from, to, w) {
    const d = _a.subVectors(to, from); const L = d.length(); if (L < 0.1) return 0; d.multiplyScalar(1 / L);
    const sp = BUL[w | 0] || BUL[0], segL = Math.min(w === 1 ? 7 : 3.5, L * 0.5), fly = (L - segL) / sp;
    const life = Math.max(0.05, fly);
    this.add('glow', { p: from.clone().addScaledVector(d, segL / 2), v: d.clone().multiplyScalar(sp), dir: d.clone(), len: segL, w: 0.045, life, c0: C.tracer });
    return fly;
  }
  flight(from, to, w) { const L = from.distanceTo(to); return (L - Math.min(w === 1 ? 7 : 3.5, L * 0.5)) / (BUL[w | 0] || BUL[0]); }
  // зробити через t ігрових секунд: влучання (урон, іскри, пил) настає тоді, коли куля долетіла, а не в мить пострілу
  later(t, fn) { if (t > 0.012) (this.wait || (this.wait = [])).push({ t, fn }); else fn(); }
  fly(from, to, w, fn) { this.later(this.tracer(from, to, w), fn); }
  hit(pos, n) {
    if (n) pos = pos.clone().addScaledVector(n, 0.07);
    for (let i = 0; i < 5; i++) {
      const v = rndDir(_a).multiplyScalar(2 + Math.random() * 3.5); if (n) v.addScaledVector(n, 3);
      this.add('glow', { p: pos.clone(), v: v.clone(), g: -16, s0: 0.035, s1: 0.01, life: 0.14 + Math.random() * 0.16, c0: C.white, c1: C.yellow });
    }
    for (let i = 0; i < 2; i++) {
      const v = rndDir(_a).multiplyScalar(0.3 + Math.random() * 0.35); v.y = Math.abs(v.y) + 0.2; if (n) v.addScaledVector(n, 0.6);
      this.add('soft', { p: pos.clone().addScaledVector(v, 0.04), v: v.clone(), drag: 2.6, s0: 0.04, s1: 0.13 + Math.random() * 0.09, life: 0.42 + Math.random() * 0.25, c0: C.chip, a: 0.34, fin: 10, ease: 'grow' });
    }
    for (let i = 0; i < 3; i++) {
      const v = rndDir(_a).multiplyScalar(1.5 + Math.random() * 2); v.y = Math.abs(v.y) + 1; if (n) v.addScaledVector(n, 1.5);
      this.add('smoke', { p: pos.clone(), v: v.clone(), g: -16, s0: 0.014 + Math.random() * 0.014, life: 0.55, c0: C.dirt, bounce: 0.3, q: new THREE.Quaternion(), spin: 10, spinAx: rndDir(new THREE.Vector3()) });
    }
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
  spark: new THREE.Color(1, 0.95, 0.6), smoke0: new THREE.Color(0.04, 0.038, 0.036), smoke1: new THREE.Color(0.2, 0.19, 0.18), chip: new THREE.Color(0.4, 0.37, 0.33), fire0: new THREE.Color(1, 0.6, 0.2), fire1: new THREE.Color(0.6, 0.11, 0.02), dirt: new THREE.Color(0.45, 0.33, 0.22),
  tracer: new THREE.Color(1, 0.92, 0.55), puff: new THREE.Color(0.85, 0.82, 0.78), dust: new THREE.Color(0.86, 0.8, 0.66), zap: new THREE.Color(0.55, 0.45, 1.0),
  hitc: new THREE.Color(1, 0.95, 0.4), trail: new THREE.Color(0.85, 0.85, 0.88),
  conf: [new THREE.Color(1, 0.3, 0.35), new THREE.Color(1, 0.85, 0.2), new THREE.Color(0.3, 0.8, 1), new THREE.Color(0.45, 1, 0.45), new THREE.Color(0.85, 0.45, 1), new THREE.Color(1, 0.6, 0.2)],
};
function rndDir(v) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u); return v.set(r * Math.cos(a), u, r * Math.sin(a)); }

// ── хто керує бійцем — значок перед ніком: 0 бот (робот), 1 людина з ПК (без значка), 2 людина з телефону ──
const CTL = ['M11 1h2v5h-2zM4 6h16v14H4zM7.5 10v3.5H11V10zM13 10v3.5h3.5V10zM8 16v1.6h8V16zM1 10h2v6H1zM21 10h2v6h-2z', '', 'M6 1h12v22H6zM8 4v13h8V4zM11 19v2h2v-2z'];
const CTL_P = [];
function ctlSvg(k) { return CTL[k] ? '<svg class="br-ctl" viewBox="0 0 24 24" role="img" aria-label="' + (k ? 'играет с телефона' : 'играет бот') + '"><path fill-rule="evenodd" d="' + CTL[k] + '"/></svg>' : ''; }
// на канві: лівий край x, середина y, сторона s; line — темний контур, як у ніків
function ctlDraw(c, k, x, y, s, line) {
  if (!CTL[k]) return; const p = CTL_P[k] || (CTL_P[k] = new Path2D(CTL[k]));
  c.save(); c.translate(x, y - s / 2); c.scale(s / 24, s / 24); if (line) { c.lineWidth = 3 * 24 / s; c.stroke(p); } c.fill(p, 'evenodd'); c.restore();
}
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
    const ic = CTL[opt.ctl] ? fs * 1.35 : 0, tw = c.measureText(text).width, pad = fs * 0.55, h = fs * 1.55, w = tw + pad * 2 + ic + (opt.dot ? fs * 0.9 : 0);
    const X = Math.round(x - w / 2), Y = Math.round(y - h);
    c.globalAlpha = opt.a == null ? 1 : opt.a;
    c.fillStyle = opt.bg || 'rgba(12,14,22,0.78)';
    rr(c, X, Y, w, h, h / 2); c.fill();
    if (opt.border) { c.lineWidth = 1.5; c.strokeStyle = opt.border; c.stroke(); }
    let tx = X + pad;
    if (opt.dot) { c.fillStyle = opt.dot; c.beginPath(); c.arc(tx + fs * 0.3, Y + h / 2, fs * 0.3, 0, 7); c.fill(); tx += fs * 0.9; }
    c.fillStyle = opt.fg || '#fff'; if (ic) { ctlDraw(c, opt.ctl, tx, Y + h / 2, fs * 1.1); tx += ic; }
    c.textBaseline = 'middle'; c.fillText(text, tx, Y + h / 2 + 0.5);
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
  if (NEXT) r.outputColorSpace = THREE.SRGBColorSpace; else r.outputEncoding = THREE.sRGBEncoding;
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.98;
  r.shadowMap.enabled = false;   // тіней у Батл Роялі немає (власник, 2026-12-14): кадр удвічі легший, на вигляд майже не впливають
  return r;
}
function lights(scene, size, mapSize) {
  const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x6b5a3a, 0.72 * LI); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d6, 1.2 * LI);
  sun.position.set(-0.55, 1, 0.35).multiplyScalar(size); sun.castShadow = false;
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
  return srgb(new THREE.CanvasTexture(c));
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
// велика карта 1×1 км (blender/br_bigmap.py → bigmap.glb + bigmap_kit.glb + bigmap_ext.glb + bigmap.json) — той самий формат, що й острів
// будинки й авто S_* — власні (blender/br_bigmap_own.py); ?ext=old повертає попередні моделі зі Sketchfab для порівняння
// власні боєць і автомат (blender/br_fighter.py, br_fighter_hd.py); ?sold=old — попередній, для порівняння
const OWN_SOLD = !/[?&]sold=old/.test(location.search), SOLD_GLB = OWN_SOLD ? 'soldier4.glb' : 'soldier3.glb', GUN_GLB = OWN_SOLD ? 'fpgun4.glb' : 'fpgun2.glb';
const EXT_GLB = OLD_ART ? 'bigmap_ext.glb' : 'bigmap_own.glb';
// каміння, скеля, пеньок, цистерна — власні (blender/br_nature.py); раніше заради них вантажились два набори острова (4,2 МБ)
const NATURE_GLB = OLD_ART ? ['island_kit.glb', 'island_kitph.glb', 'bigmap_trees.glb'] : ['bigmap_nature.glb', 'bigmap_trees.glb'];
function loadBig(tick) {
  const t = p => p.then(x => { if (tick) tick(); return x; });
  // bigmap_props.glb — ящики й бочки фіналу (вирізані з island_kit3.glb: node tools/glb-extract.mjs … K_L_crate K_L_barrel);
  // без них /play малював кубики-заглушки, а фінал на стрімі — нічого (ящики при цьому лишались невидимими перешкодами)
  return Promise.all([t(loadGLB('bigmap.glb')), t(loadJSON('bigmap.json')), t(loadGLB('bigmap_kit.glb')), t(loadGLB(EXT_GLB)), ...NATURE_GLB.map(f => t(loadGLB(f))), t(loadGLB('bigmap_props.glb')), t(loadGLB('bigmap_roads.glb')), t(loadTex())])
    .then(([glb, js, ...rest]) => ({ glb, js, kits: rest.slice(0, -1), big: true }));
}
loadBig.parts = 7 + NATURE_GLB.length;
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function buildIsland(scene, D, opts) {
  opts = opts || {};
  const js = D.js, shadows = opts.shadows !== false;
  const I = { js, cell: js.cell || 10, half: js.half || 50, e: js.e, place: js.place, foot: js.foot || [], kinds: js.kinds || {}, groundKeys: js.ground || [], poi: js.poi || {}, props: [], anim: [] };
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
    const u0 = g.attributes.uv, u1 = NEXT ? g.attributes.uv1 : g.attributes.uv2, u2 = NEXT ? g.attributes.uv2 : g.attributes.texcoord_2;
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
    const tex = TEXS[CLASS_TEX[cls]] || null, leaf = (cls === 'leaf' || cls === 'leaf2' || cls === 'crop') && !!tex;
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex, side: leaf ? THREE.DoubleSide : THREE.FrontSide, alphaTest: leaf ? 0.36 : 0 });
    m.userData.leaf = leaf;
    // дороги (blender/br_roads.py): ґрунт і узбіччя — з прозорим краєм (альфа у вершинах), розмітка — трохи ближче до камери, щоб здалеку не мерехтіла
    if (cls === 'rdirt') { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; }
    if (cls === 'rline') { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; }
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
    const roadsKit = !!kit.scene.getObjectByName('K_L_grass1') || !!kit.scene.getObjectByName('K_L_bridge_c');   // старі дороги з основного набору не беремо — є bigmap_roads.glb
    kit.scene.updateMatrixWorld(true);
    kit.scene.traverse(o => {
      if (!o.isMesh) return;
      // вузол моделі — найвищий предок K_<назва> (у меша з кількома матеріалами частини звуться K_<назва>_1, _2…)
      let n = null; for (let a = o; a; a = a.parent) if (/^K_/.test(a.name)) n = a;
      if (!n) return;
      const key = n.name.slice(2); if (key === 'L_Broads' && roadsKit) return;
      const local = new THREE.Matrix4().copy(n.matrixWorld).invert().multiply(o.matrixWorld);
      let mat = o.material;
      if (/^L_/.test(key) || /^BR_/.test(mat.name || '')) {
        const cls = (/^BR_(\w+)$/.exec(mat.name || '') || [])[1] || 'flat';
        mat = ownMat(cls, sway.has(key) ? 1 : 0);
        if (cls === 'leaf' && mat.userData.leaf) puff(o.geometry);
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
  // трава: латка з кількох пучків-карток (tools/br_textures_nature.py → o_tuft.webp), нахилених назовні — і зблизька, і згори це пучок, а не шпички.
  // Колір кожна латка бере в рельєфу під собою (grassTint), нормалі — вгору, тож світиться так само, як земля
  let grassTint = null;
  if (!OLD_ART && protos.L_grass_m && TEXS.o_tuft && I.terrain) {
    const P = [], U = [], Cc = [], Nn = [], Ix = []; let sd = 7; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let t = 0; t < 6; t++) {
      const a0 = t * 2.4 + R(), rr = t ? 0.45 + 0.75 * R() : 0, cx = Math.cos(a0) * rr, cz = Math.sin(a0) * rr, sc = (t ? 0.6 : 0.85) * (0.8 + 0.4 * R());
      for (let k = 0; k < 3; k++) {
        const a = a0 + k * 2.094 + R() * 0.5, dx = Math.cos(a), dz = Math.sin(a), w = 0.52 * sc, h = 0.62 * sc, ln = 0.34 * sc, v0 = R() < 0.5 ? 0 : 0.5, b = P.length / 3, g = 0.95 + 0.14 * R();
        for (const [s, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
          P.push(cx - dz * w * s + dx * (0.04 + ln * y), y * h - 0.05, cz + dx * w * s + dz * (0.04 + ln * y)); U.push(v0 + (s > 0 ? 0.5 : 0), 1 - y); Nn.push(0, 1, 0); Cc.push(g, g, g);
        }
        Ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); geo.setIndex(Ix);
    const mat = propMat(new THREE.MeshLambertMaterial({ vertexColors: true, map: TEXS.o_tuft, side: THREE.DoubleSide, alphaTest: 0.4 }), { sway: true, tex2: true, leaf: true });
    protos.L_grass_m = [{ geo, mat, local: new THREE.Matrix4() }];
    const tp = I.terrain.geometry.attributes.position, tc = I.terrain.geometry.attributes.color, n = H.n, gc = new Float32Array(n * n * 3);
    for (let i = 0; i < tp.count; i++) { const k = (Math.round((tp.getZ(i) + H.e) / H.step) * n + Math.round((tp.getX(i) + H.e) / H.step)) * 3; gc[k] = tc.getX(i); gc[k + 1] = tc.getY(i); gc[k + 2] = tc.getZ(i); }
    grassTint = (p, c, b) => { const k = (Math.round((p[3] + H.e) / H.step) * n + Math.round((p[1] + H.e) / H.step)) * 3; return c.setRGB(gc[k] * b, gc[k + 1] * b, gc[k + 2] * b); };
  }
  // розстановка — інстансами; рухомі (вітряк, човни) оновлюються щокадру
  const byProto = {};
  for (const p of js.place) (byProto[p[0]] = byProto[p[0]] || []).push(p);
  // посіви (tools/br_fields.py): [назва, поворот, [x, z, …] у дециметрах] — латки по 3 м; лише вигляд, зіткнень не мають
  for (const [k, rot, xz] of js.crops || []) for (let i = 0; i < xz.length; i += 2) { const x = xz[i] / 10, z = xz[i + 1] / 10; (byProto[k] = byProto[k] || []).push([k, x, I.ground(x, z), z, rot + (i % 4 ? Math.PI : 0), 1]); }
  // висота посіву в точці (0 — нема): кільця бійців і лут піднімаються над хлібом, щоб їх було видно
  const cropH = new Map(), CTOP = { C_wheat: 0.85 }, ck = (x, z) => Math.floor(x) * 4096 + Math.floor(z);
  for (const [k, rot, xz] of js.crops || []) if (CTOP[k]) { const c = Math.cos(rot), s = Math.sin(rot);
    for (let i = 0; i < xz.length; i += 2) for (let u = -1.35; u < 1.5; u += 0.54) for (let w = -0.6; w < 0.7; w += 0.6) cropH.set(ck(xz[i] / 10 + u * c + w * s, xz[i + 1] / 10 - u * s + w * c), CTOP[k]); }
  I.cropTop = (x, z) => cropH.get(ck(x, z)) || 0;
  const spin = js.spin || {}, bob = new Set(js.bob || []);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const rnd = (x, z, k) => { const t = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return t - Math.floor(t); };
  // opts.chunk (велика карта): інстанси кожного прототипу діляться на квадрати chunk×chunk м — у кожного своя межа (sphere),
  // і three не малює квадрати поза кадром; дрібниця (трава, кущі) ще й ховається далі за opts.farSmall м від камери
  const CH = opts.chunk || 0, farSmall = opts.farSmall || 140;
  I.far = [];
  const proxyGeo = g => { const p = new THREE.BufferGeometry(); for (const k in g.attributes) p.setAttribute(k, g.attributes[k]); p.index = g.index; p.groups = g.groups; return p; };
  const _bs = new THREE.Sphere(), _bb = new THREE.Box3();
  // opts.batch (нова версія three + WEBGL_multi_draw): усе «штучне» оточення — будинки, техніка, камені, поодинокі дерева (менше ніж BATCH_MAX
  // штук на карту) — збирається в BatchedMesh, по одному на матеріал: один виклик малювання на матеріал замість виклику на кожну частину
  // кожної моделі в кожному квадраті. Масова рослинність (трава, кущі, сосни) лишається інстансами — там один виклик малює сотні копій
  const BATCH = NEXT && opts.batch && THREE.BatchedMesh ? {} : null, BATCH_MAX = 250;
  const gsig = g => Object.keys(g.attributes).sort().map(k => { const a = g.attributes[k]; return k + a.itemSize + a.array.constructor.name[0] + (a.normalized ? 'n' : ''); }).join(',') + (g.index ? '|i' + g.index.array.constructor.name[1] : '|-');
  for (const key in byProto) {
    const parts = protos[key]; if (!parts) continue;
    const small = /^L_(grass|flowers|lily|reed|mushrooms|fern)/.test(key), crop = /^C_/.test(key), hideFar = small || crop || /^L_bush/.test(key);
    if (BATCH && !hideFar && !(key in spin) && !bob.has(key) && byProto[key].length < BATCH_MAX) {
      const tintB = sway.has(key) || /^(L_rock|R_)/.test(key);
      for (const part of parts) {
        const k = part.mat.uuid + '|' + gsig(part.geo), b = BATCH[k] || (BATCH[k] = { mat: part.mat, items: [], geos: new Set(), inst: 0 });
        b.items.push({ geo: part.geo, local: part.local, list: byProto[key], tint: tintB }); b.geos.add(part.geo); b.inst += byProto[key].length;
      }
      continue;
    }
    // opts.lite (телефони): дрібної рослинності — третина, на бій вона не впливає, а трикутників значно менше
    const list0 = opts.lite && small ? byProto[key].filter((p, i) => i % 3 === 0) : byProto[key];
    const tint = sway.has(key) || /^(L_rock|R_)/.test(key), dyn = (key in spin) ? 'spin' : bob.has(key) ? 'bob' : null;
    if (CH && !dyn) {
      const groups = {};
      for (const p of list0) { const k = Math.floor(p[1] / CH) + ',' + Math.floor(p[3] / CH); (groups[k] = groups[k] || []).push(p); }
      for (const gk in groups) {
        const list = groups[gk];
        for (const part of parts) {
          if (!part.geo.boundingSphere) part.geo.computeBoundingSphere();
          const geo = proxyGeo(part.geo), im = new THREE.InstancedMesh(geo, part.mat, list.length);
          _bb.makeEmpty(); let rMax = 0;
          list.forEach((p, i) => {
            q.setFromAxisAngle(Y, p[4]); s.set(p[5], p[5], p[5]); v.set(p[1], p[2], p[3]);
            m4.compose(v, q, s);
            if (crop) {   // латка посіву лягає вздовж схилу (зсув, а не поворот: стебла лишаються вертикальними)
              const e = m4.elements, sx = (I.ground(p[1] + 1.2, p[3]) - I.ground(p[1] - 1.2, p[3])) / 2.4, sz = (I.ground(p[1], p[3] + 1.2) - I.ground(p[1], p[3] - 1.2)) / 2.4;
              e[1] += sx * e[0] + sz * e[2]; e[9] += sx * e[8] + sz * e[10];
            }
            m4.multiply(part.local); im.setMatrixAt(i, m4);
            _bs.copy(part.geo.boundingSphere).applyMatrix4(m4); _bb.expandByPoint(_bs.center); rMax = Math.max(rMax, _bs.radius);
            if (tint) { const b = crop ? 0.95 + 0.1 * rnd(p[1], p[3], 1) : 0.84 + 0.3 * rnd(p[1], p[3], 1), w = (rnd(p[1], p[3], 2) - 0.5) * (crop ? 0.06 : 0.16); im.setColorAt(i, grassTint && key === 'L_grass_m' ? grassTint(p, col, 0.7 + 0.24 * rnd(p[1], p[3], 1)) : col.setRGB(b * (1 + w), b, b * (1 - w))); }
          });
          geo.boundingSphere = _bb.getBoundingSphere(new THREE.Sphere()); geo.boundingSphere.radius += rMax;
          im.castShadow = shadows && !small && !crop; im.receiveShadow = true; im.frustumCulled = true;
          if (NEXT) im.boundingSphere = geo.boundingSphere;   // нові версії відсікають інстанси за межею самого InstancedMesh
          if (part.mat.userData.leaf && leafDepth && part.mat.map === TEXS.leaves) im.customDepthMaterial = leafDepth;
          if (hideFar) I.far.push({ im, c: geo.boundingSphere.center, r: geo.boundingSphere.radius + (crop ? farSmall : 0) });   // посіви видно вдвічі далі за траву
          scene.add(im); I.props.push(im);
        }
      }
      continue;
    }
    const list = list0;
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
      list.forEach((p, i) => {
        q.setFromAxisAngle(Y, p[4]); s.set(p[5], p[5], p[5]); v.set(p[1], p[2], p[3]);
        m4.compose(v, q, s).multiply(part.local); im.setMatrixAt(i, m4);
        if (tint) { const b = crop ? 0.95 + 0.1 * rnd(p[1], p[3], 1) : 0.84 + 0.3 * rnd(p[1], p[3], 1), w = (rnd(p[1], p[3], 2) - 0.5) * (crop ? 0.06 : 0.16); im.setColorAt(i, grassTint && key === 'L_grass_m' ? grassTint(p, col, 0.7 + 0.24 * rnd(p[1], p[3], 1)) : col.setRGB(b * (1 + w), b, b * (1 - w))); }
      });
      im.castShadow = shadows && !small && !crop; im.receiveShadow = true; im.frustumCulled = false;
      if (part.mat.userData.leaf && leafDepth && part.mat.map === TEXS.leaves) im.customDepthMaterial = leafDepth;   // межі інстансів three r128 не рахує — без цього острів «зникав» би при наближенні
      if (dyn) { im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); I.anim.push({ im, list, local: part.local, dyn, speed: spin[key] || 0 }); }
      scene.add(im); I.props.push(im);
    }
  }
  if (BATCH) for (const k in BATCH) {
    const b = BATCH[k]; let nv = 0, ni = 0;
    for (const g of b.geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : 0; }
    // матеріал — власна копія: якщо той самий об'єкт матеріалу ділять BatchedMesh і InstancedMesh, three на кожному перемиканні
    // між ними заново збирає опис програми (це дорожче, ніж самі виклики малювання)
    const bmat = propMat(b.mat.clone(), b.mat.userData.brzOpt || {}); bmat.userData.leaf = b.mat.userData.leaf;
    const bm = new THREE.BatchedMesh(b.inst, nv, ni, bmat), ids = new Map();
    bm.sortObjects = false;                                             // непрозорі: порядок не важить, а сортування щокадру — зайва робота
    for (const it of b.items) {
      let gid = ids.get(it.geo); if (gid === undefined) ids.set(it.geo, gid = bm.addGeometry(it.geo));
      for (const p of it.list) {
        q.setFromAxisAngle(Y, p[4]); s.set(p[5], p[5], p[5]); v.set(p[1], p[2], p[3]);
        const id = bm.addInstance(gid); bm.setMatrixAt(id, m4.compose(v, q, s).multiply(it.local));
        if (it.tint) { const br = 0.84 + 0.3 * rnd(p[1], p[3], 1), w = (rnd(p[1], p[3], 2) - 0.5) * 0.16; bm.setColorAt(id, col.setRGB(br * (1 + w), br, br * (1 - w))); }
      }
    }
    bm.castShadow = shadows; bm.receiveShadow = true;
    if (b.mat.userData.leaf && leafDepth) bm.customDepthMaterial = leafDepth;
    scene.add(bm); I.props.push(bm);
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
        '  gl_FragColor = vec4(vec3(vS), a);', '  #include <tonemapping_fragment>', ENC, '}'].join('\n'),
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
    if (camera && I.far.length) for (const f of I.far) f.im.visible = camera.position.distanceTo(f.c) - f.r < farSmall;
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
// ── будинок як стовпчики висот: у кожній клітинці — верхи геометрії по шарах 0.25 м (до 6 м від низу моделі) ──
const WK_WALL = 1e9, WK_BIN = 0.25, WK_NB = 24, WK_SLIDE = [0.5, -0.5, 0.95, -0.95, 1.35, -1.35];
const WK_RING = []; for (let k = 0; k < 6; k++) WK_RING.push(Math.cos(k * Math.PI / 3) * 0.32, Math.sin(k * Math.PI / 3) * 0.32);
function wkVox(parts) {
  const bb = new THREE.Box3();
  for (const p of parts) { if (!p.geo.boundingBox) p.geo.computeBoundingBox(); bb.union(p.geo.boundingBox.clone().applyMatrix4(p.local)); }
  const sx = bb.max.x - bb.min.x, sz = bb.max.z - bb.min.z, cell = Math.min(0.5, Math.max(0.22, Math.max(sx, sz) / 64));
  const nx = Math.max(2, Math.ceil(sx / cell) + 1), nz = Math.max(2, Math.ceil(sz / cell) + 1), col = new Float32Array(nx * nz * WK_NB).fill(WK_NONE);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), y0 = bb.min.y, step = Math.min(cell * 0.6, 0.18);
  for (const p of parts) {
    if (p.mat && p.mat.userData && p.mat.userData.leaf) continue;
    const pos = p.geo.attributes.position, idx = p.geo.index, n = idx ? idx.count : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      A.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(p.local);
      B.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(p.local);
      C.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(p.local);
      if (Math.min(A.y, B.y, C.y) - y0 > WK_NB * WK_BIN) continue;
      const L = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)), k = Math.min(220, Math.max(1, Math.ceil(L / step)));
      for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) {
        const u = i / k, w = j / k, q = 1 - u - w, y = A.y * q + B.y * u + C.y * w - y0, b = Math.floor(y / WK_BIN);
        if (b >= WK_NB) continue;
        const ci = Math.round((A.x * q + B.x * u + C.x * w - bb.min.x) / cell), cj = Math.round((A.z * q + B.z * u + C.z * w - bb.min.z) / cell);
        if (ci < 0 || cj < 0 || ci >= nx || cj >= nz) continue;
        const m = (cj * nx + ci) * WK_NB + Math.max(0, b); if (y + y0 > col[m]) col[m] = y + y0;
      }
    }
  }
  let rr = 0; for (const x of [bb.min.x, bb.max.x]) for (const z of [bb.min.z, bb.max.z]) rr = Math.max(rr, Math.hypot(x, z));
  return { x0: bb.min.x, z0: bb.min.z, y0, cell, nx, nz, col, r: rr + cell, h: bb.max.y - bb.min.y };
}
// що під ногами в будинку q у точці (x, z): WK_NONE — нічого, WK_WALL — стіна (геометрія між «кроком» і головою), інакше — висота опори
function wkCol(q, x, z, feet) {
  const dx = x - q.x, dz = z - q.z; if (dx * dx + dz * dz > q.r * q.r) return WK_NONE;
  const F = q.f, ci = Math.round(((dx * q.c - dz * q.sn) / q.sc - F.x0) / F.cell), cj = Math.round(((dx * q.sn + dz * q.c) / q.sc - F.z0) / F.cell);
  if (ci < 0 || cj < 0 || ci >= F.nx || cj >= F.nz) return WK_NONE;
  const col = F.col, m = (cj * F.nx + ci) * WK_NB; let stand = WK_NONE;
  for (let b = 0; b < WK_NB; b++) {
    const t = col[m + b]; if (t < -1e8) continue;
    const wy = q.y + t * q.sc;
    if (wy <= feet + WK_STEP) { if (wy > stand) stand = wy; }
    else if (q.y + (F.y0 + b * WK_BIN) * q.sc < feet + WK_HEAD) return WK_WALL;
  }
  return stand;
}
// ── дороги й тротуари (I.groundKeys): точна висота з трикутників стрічки; сітка 4 м зі списками трикутників ──
function wkGround(I, H) {
  const keys = I.groundKeys || []; if (!keys.length) return null;
  const tris = [], GC = 4, GN = Math.ceil(2 * H.e / GC) + 1, cells = new Map();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), v3 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  for (const p of I.place) {
    if (keys.indexOf(p[0]) < 0) continue;
    for (const part of I.protos[p[0]] || []) {
      m4.compose(v3.set(p[1], p[2], p[3]), q4.setFromAxisAngle(Y, p[4]), s3.set(p[5], p[5], p[5])).multiply(part.local);
      const pos = part.geo.attributes.position, idx = part.geo.index, n = idx ? idx.count : pos.count;
      for (let t = 0; t + 2 < n; t += 3) {
        A.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(m4); B.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(m4); C.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(m4);
        const det = (B.z - C.z) * (A.x - C.x) + (C.x - B.x) * (A.z - C.z); if (Math.abs(det) < 1e-5) continue;   // вертикальні (бордюри) — не опора
        const k = tris.length; tris.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z);
        const i0 = Math.floor((Math.min(A.x, B.x, C.x) + H.e) / GC), i1 = Math.floor((Math.max(A.x, B.x, C.x) + H.e) / GC), j0 = Math.floor((Math.min(A.z, B.z, C.z) + H.e) / GC), j1 = Math.floor((Math.max(A.z, B.z, C.z) + H.e) / GC);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const key = j * GN + i; let c = cells.get(key); if (!c) cells.set(key, c = []); c.push(k); }
      }
    }
  }
  return { T: new Float32Array(tris), cells, GC, GN, e: H.e };
}
function wkGroundTop(G, x, z) {
  const c = G.cells.get(Math.floor((z + G.e) / G.GC) * G.GN + Math.floor((x + G.e) / G.GC)); if (!c) return WK_NONE;
  const T = G.T; let best = WK_NONE;
  for (let n = 0; n < c.length; n++) {
    const k = c[n], ax = T[k], az = T[k + 2], bx = T[k + 3], bz = T[k + 5], cx = T[k + 6], cz = T[k + 8];
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz), u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det, w = 1 - u - v;
    if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
    const y = T[k + 1] * u + T[k + 4] * v + T[k + 7] * w; if (y > best) best = y;
  }
  return best;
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
// opt (велика карта): solid — будинки й паркани з їхньої геометрії (стовпчики висот: на ґанок/плиту можна зійти, стіна не пускає,
// під козирком — прохід); slope — найкрутіший схил, на який можна вийти (тангенс); дороги й тротуари (I.groundKeys) — опора завжди.
function Walk(I, opt) {
  const H = this.H = I.hmap, kinds = I.kinds || {}, fields = {};
  opt = this.opt = opt || {};
  this.kinds = kinds; this.P = { y: 0, block: false, high: 0 }; this.P2 = { y: 0, block: false, high: 0 };
  this.G = wkGround(I, H); this.fields = fields;
  const GC = this.GC = 4, GN = this.GN = Math.ceil(2 * H.e / GC) + 1, grid = this.grid = new Array(GN * GN).fill(null);
  this.n = 0;
  for (const p of I.place) {
    const kd = wkKind(p[0], kinds), vox = kd === 'wall' && !!opt.solid; if (kd !== 'deck' && kd !== 'rock' && kd !== 'low' && !vox) continue;
    const parts = I.protos[p[0]]; if (!parts) continue;
    const f = fields[p[0]] || (fields[p[0]] = vox ? wkVox(parts) : wkField(parts, kd === 'deck'));
    const q = { f, x: p[1], y: p[2], z: p[3], c: Math.cos(p[4]), sn: Math.sin(p[4]), sc: p[5], r: f.r * p[5], deck: kd === 'deck', vox };
    const i0 = Math.max(0, Math.floor((q.x - q.r + H.e) / GC)), i1 = Math.min(GN - 1, Math.floor((q.x + q.r + H.e) / GC));
    const j0 = Math.max(0, Math.floor((q.z - q.r + H.e) / GC)), j1 = Math.min(GN - 1, Math.floor((q.z + q.r + H.e) / GC));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) (grid[j * GN + i] || (grid[j * GN + i] = [])).push(q);
    this.n++;
  }
}
Walk.prototype.kind = function (key) { return wkKind(key, this.kinds); };
// Суцільний слід будівлі на рівні тіла (лише з opt.solid): прямокутники [x0, x1, z0, z1] у координатах моделі.
// Стіни беруться з тих самих вокселів, що не пускають гравця, а все, куди знадвору не дійти (кімнати), вважається суцільним.
// Це коробки для ботів, їхньої сітки шляхів і променів: рамка всієї моделі тут не годиться — під звисом даху, на ґанку
// чи у внутрішньому куті Г-подібного будинку вона давала «невидиму стіну», а зменшена на 10 % пускала бота в стіну великого цеху.
Walk.prototype.rects = function (key) {
  const F = this.fields[key]; if (!F || !F.col) return null;
  if (F.rects) return F.rects;
  const nx = F.nx, nz = F.nz, W = nx + 2, Hn = nz + 2, g = new Uint8Array(W * Hn), st = [0];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const m = (j * nx + i) * WK_NB;
    for (let b = 0; b < WK_NB; b++) { const t = F.col[m + b]; if (t > WK_STEP && F.y0 + b * WK_BIN < WK_HEAD) { g[(j + 1) * W + i + 1] = 1; break; } }
  }
  g[0] = 2;   // заливка знадвору (рамка в одну клітинку довкола — вільна)
  while (st.length) {
    const c = st.pop(), ci = c % W, cj = (c - ci) / W;
    if (ci > 0 && !g[c - 1]) { g[c - 1] = 2; st.push(c - 1); } if (ci < W - 1 && !g[c + 1]) { g[c + 1] = 2; st.push(c + 1); }
    if (cj > 0 && !g[c - W]) { g[c - W] = 2; st.push(c - W); } if (cj < Hn - 1 && !g[c + W]) { g[c + W] = 2; st.push(c + W); }
  }
  // розкладаємо слід на кілька найбільших прямокутників (хата — один, Г-подібний будинок — два, силос — до восьми);
  // смужки в одну клітинку (підвіконня, наличники) не беремо — це не перешкода
  const out = [], hh = new Int32Array(W), sk = new Int32Array(W + 1), cell = F.cell, cut = cell * 0.25;
  for (let n = 0; n < 8; n++) {
    let best = 0, bi0 = 0, bi1 = 0, bj0 = 0, bj1 = 0; hh.fill(0);
    for (let j = 0; j < Hn; j++) {
      let top = 0;
      for (let i = 0; i <= W; i++) {
        if (i < W) hh[i] = g[j * W + i] !== 2 ? hh[i] + 1 : 0;
        const h = i < W ? hh[i] : 0;
        while (top && hh[sk[top - 1]] >= h) { const k = sk[--top], l = top ? sk[top - 1] + 1 : 0, a = hh[k] > 1 && i - l > 1 ? hh[k] * (i - l) : 0; if (a > best) { best = a; bi0 = l; bi1 = i - 1; bj1 = j; bj0 = j - hh[k] + 1; } }
        sk[top++] = i;
      }
    }
    if (best < 2 || best * cell * cell < 0.08) break;
    for (let j = bj0; j <= bj1; j++) for (let i = bi0; i <= bi1; i++) g[j * W + i] = 2;
    out.push([F.x0 + (bi0 - 1.5) * cell + cut, F.x0 + (bi1 - 0.5) * cell - cut, F.z0 + (bj0 - 1.5) * cell + cut, F.z0 + (bj1 - 0.5) * cell - cut]);
  }
  return (F.rects = out);
};
// рельєф без моделей (метри); floor — те саме, але не глибше, ніж «по груди»
Walk.prototype.raw = function (x, z) {
  const H = this.H, fx = (x + H.e) / H.step, fz = (z + H.e) / H.step, n = H.n;
  const i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
  const h = H.h, a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
  return ((a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz) / 100;
};
Walk.prototype.floor = function (x, z) { const g = this.G ? wkGroundTop(this.G, x, z) : WK_NONE, r = Math.max(this.raw(x, z), WK_WADE); return g > r ? g : r; };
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
    if (q.vox) { const t = wkCol(q, x, z, feet); if (t === WK_WALL) block = true; else if (t > y) { y = t; if (t > high) high = t; } continue; }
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
  // крутий схил: якщо крок веде вгору, а нахил опори попереду (в будь-який бік) крутіший за slope — не пускає; навскоси теж не вилізти.
  // Сходинка (бордюр, ґанок) — це не схил: уступ до кроку на базі 0.7 м дає нахил, менший за межу. Униз і вздовж схилу — вільно.
  const SL = this.opt.slope || 0, P2 = this.P2, air = st.jy > 0;
  const steep = (ux, uz) => {
    if (!SL || air) return false;
    const px = ox + ux * 0.35, pz = oz + uz * 0.35;
    if (this.probe(px, pz, feet, P2).y - feet < 0.09) return false;
    const gx = this.probe(px + 0.35, pz, feet + 0.6, P2).y - this.probe(px - 0.35, pz, feet + 0.6, P2).y, gz = this.probe(px, pz + 0.35, feet + 0.6, P2).y - this.probe(px, pz - 0.35, feet + 0.6, P2).y;
    return Math.hypot(gx, gz) / 0.7 > SL;
  };
  // тіло — коло радіусом 0.32 м (з opt.solid): стіна не пускає ближче, тож боєць не «влипає» в неї плечем
  const body = this.opt.solid ? (px, pz) => { for (let k = 0; k < 6; k++) if (this.probe(px + WK_RING[k * 2], pz + WK_RING[k * 2 + 1], feet, P).block) return true; return false; } : null;
  const free = body && !body(ox, oz);   // уже впритул до стіни (поява, зсув) — перевіряємо лише точку попереду, щоб можна було відійти
  const ok = (px, pz, ax, az) => !(free ? body(px, pz) : this.probe(px + ax, pz + az, feet, P).block) && !this.probe(px, pz, feet, P).block && !steep(ax / 0.3, az / 0.3);
  if (L > 1e-6 && !ok(nx, nz, dx / L * 0.3, dz / L * 0.3)) {
    x = ox; z = oz;
    if (this.opt.solid) {   // ковзання вздовж стіни під будь-яким кутом: пробуємо напрямки, відхилені від бажаного
      const ux = dx / L, uz = dz / L;
      for (const a of WK_SLIDE) {
        const c = Math.cos(a), sn = Math.sin(a), vx = ux * c - uz * sn, vz = ux * sn + uz * c, l = L * c;
        if (ok(ox + vx * l, oz + vz * l, vx * 0.3, vz * 0.3)) { x = ox + vx * l; z = oz + vz * l; break; }
      }
    }
    else if (Math.abs(dx) > 1e-6 && ok(nx, oz, Math.sign(dx) * 0.3, 0)) { x = nx; z = oz; }
    else if (Math.abs(dz) > 1e-6 && ok(ox, nz, 0, Math.sign(dz) * 0.3)) { x = ox; z = nz; }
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

// ══ ВІД ПЕРШОЇ ОСОБИ: спільні правила руху й зброї ══
// Те саме рахують і сторінка стрімера (вона «сервер» фіналу), і сторінка фіналіста (передбачення свого руху) — тому воно тут, одне на всіх.
const FP = {
  WALK: 5.0, SPRINT: 7.3, CROUCH: 2.4, ADS: 3.3, BACK: 0.82,      // швидкості, м/с (назад — повільніше)
  ACC: 46, FRIC: 40, AIR: 9,                                       // розгін, гальмування, керування в повітрі, м/с²
  JUMP: 5.9, GRAV: 17.5, COYOTE: 0.1, JBUF: 0.15, LAND: 0.26,      // стрибок; «запас» після краю уступу й перед приземленням; пригальмовування після приземлення, с
  FIRE_DT: 0.086, MAG: 30, RELOAD_T: 2.1,                          // ≈700 пострілів/хв
  DMG_HEAD: 22, DMG_BODY: 9, DMG_LEG: 7
};
// ── ЗБРОЯ: 0 — автомат (є в кожного, запас без ліку), 1 — снайперка, 2 — дробовик (лежать на землі, патронів обмаль) ──
// DT — час між пострілами; MAG — магазин; RES — скільки ще патронів дається з нею; RL — перезарядка; N — шротин у пострілі;
// FAR — дальність, м; FOV — кут огляду через приціл; SENS — чутливість миші через приціл; KICK — віддача; EAR — звідки чути постріл, м.
const WPN = [
  { k: 'ar', name: 'Автомат', kind: 'rifle', DT: FP.FIRE_DT, MAG: FP.MAG, RL: FP.RELOAD_T, N: 1, HEAD: FP.DMG_HEAD, BODY: FP.DMG_BODY, LEG: FP.DMG_LEG, FAR: 120, SENS: 0.55, EAR: 150 },
  { k: 'sr', name: 'Снайперка', kind: 'sniper', DT: 1.25, MAG: 5, RES: 10, RL: 2.7, N: 1, HEAD: 120, BODY: 58, LEG: 38, FAR: 300, FOV: 14, SENS: 0.17, EAR: 260, KICK: 0.036, snd: 'br-sniper', cyc: 'br-boltact', cycAt: 0.36 },
  { k: 'sg', name: 'Дробовик', kind: 'shotgun', DT: 0.9, MAG: 6, RES: 12, RL: 2.5, N: 8, HEAD: 10, BODY: 8, LEG: 6, FAR: 60, FOV: 58, SENS: 0.75, EAR: 150, KICK: 0.05, snd: 'br-shotgun', cyc: 'br-pump', cycAt: 0.3 },
];
const W_DRAW = 0.45;   // дістати іншу зброю, с
// урон однієї кулі (шротини) за частиною тіла й відстанню
function wDmg(w, part, d) {
  const p = WPN[w] || WPN[0], b = part === 'head' ? p.HEAD : part === 'leg' ? p.LEG : p.BODY;
  return b * (w === 1 ? 1 : w === 2 ? fpClamp(1 - (d - 9) / 24, 0.08, 1) : d > 45 ? Math.max(0.6, 1 - (d - 45) / 120) : 1);
}
// Набої й перемикання — однакові в бійця на сторінці стрімера й у гравця в себе. v = { slot: 0 | 1, ammo — в автоматі,
// sp — яка зброя в другому слоті (0 — немає), sa — в її магазині, sr — у запасі, reload, rlT, draw }
const wpn = {
  reset(v) { v.slot = 0; v.ammo = FP.MAG; v.sp = v.sa = v.sr = 0; v.reload = v.draw = 0; v.rlT = FP.RELOAD_T; },
  cur: v => v.slot && v.sp ? v.sp : 0,
  left: (v, w) => w ? (w === v.sp ? v.sa : 0) : v.ammo,
  reload(v) {
    const w = wpn.cur(v), W = WPN[w]; if (v.reload > 0 || (w ? v.sa >= W.MAG || !(v.sr > 0) : v.ammo >= W.MAG)) return false;
    v.reload = v.rlT = W.RL; return true;
  },
  step(v, dt) {
    if (v.draw > 0) v.draw -= dt;
    if (!(v.reload > 0)) return; v.reload -= dt; if (v.reload > 0) return; v.reload = 0;
    const w = wpn.cur(v); if (w) { const n = Math.min(WPN[w].MAG - v.sa, v.sr); v.sa += n; v.sr -= n; } else v.ammo = FP.MAG;
  },
  // постріл: магазин порожній — сама перезарядка; набоїв не лишилось зовсім — зброю викинуто, в руках знову автомат
  spend(v, w) {
    if (!w) { if (--v.ammo <= 0) { v.ammo = 0; if (!wpn.cur(v)) wpn.reload(v); } return; }
    if (--v.sa > 0) return; v.sa = 0;
    if (v.sr > 0) { if (wpn.cur(v) === w) wpn.reload(v); } else { v.sp = v.slot = 0; v.reload = 0; v.draw = W_DRAW * 2; }
  },
  slot(v, s) { s = s && v.sp ? 1 : 0; if (s === (v.slot || 0)) return false; v.slot = s; v.reload = 0; v.draw = W_DRAW; return true; },
  wants: (v, w) => !v.sp || (v.sp === w && v.sr < WPN[w].RES),
  // підібрав: n — скільки набоїв у ній лишилось (null — повна)
  take(v, w, n) {
    const W = WPN[w]; if (n == null) n = W.MAG + W.RES;
    if (v.sp === w) { v.sr = Math.min(W.RES, v.sr + n); return false; }
    if (v.slot) { v.reload = 0; v.draw = W_DRAW; }   // міняємо ту, що в руках: стара перезарядка вже ні до чого
    v.sp = w; v.sa = Math.min(W.MAG, n); v.sr = Math.max(0, n - v.sa); return true;
  },
  // обмін (F): найближча поруч знайдена зброя іншого типу; list — лут стрімера {t,x,z} або рядки [id, тип, x, z]
  near(v, list, x, z, R) {
    if (!v.sp) return null; let best = null, bd = R || 2;
    for (const l of list) {
      const t = l.t || LOOT.types[l[1]], w = LOOT.WPN[t]; if (!w || w === v.sp) continue;
      const d = Math.hypot((l.t ? l.x : l[2]) - x, (l.t ? l.z : l[3]) - z); if (d < bd) { bd = d; best = l; }
    }
    return best;
  },
};
// звуки: постріл (near — поруч/свій), перезарядка в такт руху (p0 → p1)
function shotSnd(w, vol, near, pan) { const W = WPN[w] || WPN[0]; snd(W.snd || (near ? 'br-shot' : 'br-shot2'), vol * (w ? 1.5 : 1), 0.94 + Math.random() * 0.12, 35, pan || 0); }
function rlSnd(w, p0, p1) {
  const at = t => p0 < t && p1 >= t;
  if (w === 2) { for (const t of [0.22, 0.4, 0.58]) if (at(t)) snd('br-magin', 0.4, 1.35); if (at(0.8)) snd('br-pump', 0.6); return; }
  if (at(0.2)) snd('br-magout', 0.5); if (at(0.58)) snd('br-magin', 0.55); if (at(0.82)) snd(w === 1 ? 'br-boltact' : 'br-bolt', 0.5);
}
// дві плашки зброї над набоями: [1] автомат, [2] знайдена
const W_ICO = ['<svg viewBox="0 0 64 24"><path d="M2 9h12l3-2h20l2 2h22v3H42l-2 2h-5l2 8h-6l-3-8h-5l-3 7h-6l2-8-4-1-10 3z"/></svg>',
  '<svg viewBox="0 0 64 24"><path d="M20 2h16l2 2h5v4H18V4zM2 11h14l3-2h24v2h20v2H44l-3 3H25l-3 6h-5l1-6-5-1-11 4z"/></svg>',
  '<svg viewBox="0 0 64 24"><path d="M2 10l14-3h12v1h35v3h-2v3H50v3H36v-3h-8l-2 2h-4l-3 6h-5l2-7-4-1-10 4z"/></svg>'];
function wpnHud(el, v) {
  if (!el) return; const w = wpn.cur(v), key = v.sp + '.' + w; if (el._k === key) return; el._k = key;
  el.innerHTML = [0, v.sp].filter((x, i) => !i || x).map((x, i) => '<span class="wp' + (x === w ? ' on' : '') + '"><b>' + (i + 1) + '</b>' + W_ICO[x] + '<i>' + WPN[x].name + '</i></span>').join('');
  el.classList.toggle('two', !!v.sp);
}
// підказка «F — взять …»; на телефоні вона ж — кнопка
function takeHint(el, l) {
  if (!el) return; const w = l ? LOOT.WPN[l.t || LOOT.types[l[1]]] : 0; if (el._w === w) return; el._w = w;
  if (w) el.innerHTML = '<b>F</b>' + W_ICO[w] + '<span>' + (w === 1 ? 'Взять снайперку' : 'Взять дробовик') + '</span>';
  el.classList.toggle('on', !!w);
}
// окуляр снайперки поверх гри: чорні краї, тонке перехрестя з поділками
function scopeView(root, on) {
  let el = root._scope; if (!el) { if (!on) return; el = root._scope = document.createElement('div'); el.className = 'br-scope';
    let t = ''; for (let i = 1; i < 7; i++) { const q = i * 6, l = i % 2 ? 1 : 1.8; t += 'M' + (50 + q) + ' ' + (50 - l) + 'v' + 2 * l + 'M' + (50 - q) + ' ' + (50 - l) + 'v' + 2 * l + 'M' + (50 - l) + ' ' + (50 + q) + 'h' + 2 * l; }
    el.innerHTML = '<svg viewBox="0 0 100 100"><path class="t" d="M9 50h38.500M52.500 50H91M50 9v38.500M50 52.500V91' + t + '"/><path class="b" d="M1 50h11M88 50h11M50 88v11"/><circle cx="50" cy="50" r=".35"/></svg>'; root.appendChild(el); }
  if (el._on !== on) { el._on = on; el.classList.toggle('on', on); }
}
const fpClamp = (v, a, b) => v < a ? a : v > b ? b : v;
// Крок гравця. st = { x, z, gy, jy, jvy, vx, vz } (+ службові coy, jbuf, slow); cmd = { mx, mz — куди хоче йти (світ, довжина ≤ 1),
// yaw — куди дивиться, cr, sp, ads, jump — щойно натиснув стрибок, px, pz — стороння швидкість (розштовхування) }.
// Після виклику: st.shift (див. Walk.move), st.landed, st.impact (швидкість удару об землю), st.jumped.
function fpMove(st, cmd, dt, walk, boxes) {
  if (st.vx == null) { st.vx = 0; st.vz = 0; }
  const air = st.jy > 0.02;
  let wl = Math.hypot(cmd.mx || 0, cmd.mz || 0), wx = 0, wz = 0;
  if (wl > 0.05) { wx = cmd.mx / wl; wz = cmd.mz / wl; if (wl > 1) wl = 1; } else wl = 0;
  const fwd = wx * Math.sin(cmd.yaw) + wz * Math.cos(cmd.yaw);
  let top = cmd.cr ? FP.CROUCH : cmd.sp && fwd > 0.5 ? FP.SPRINT : cmd.ads ? FP.ADS : FP.WALK;
  if (fwd < -0.3) top *= FP.BACK;
  const dp = walk.depth(st.x, st.z, st.gy); if (dp > 0.3) top = Math.min(top, dp > 0.75 ? 2.6 : 3.8);   // вбрід повільніше
  if (st.slow > 0) { top *= 1 - 0.5 * Math.min(1, st.slow / FP.LAND); st.slow -= dt; }
  if (!air || wl > 0) {   // у повітрі без клавіш швидкість зберігається; із клавішами — лише трохи довертає
    const tx = wx * top * wl, tz = wz * top * wl, ex = tx - st.vx, ez = tz - st.vz, el = Math.hypot(ex, ez), a = (air ? FP.AIR : wl > 0 ? FP.ACC : FP.FRIC) * dt;
    if (el <= a) { st.vx = tx; st.vz = tz; } else { st.vx += ex / el * a; st.vz += ez / el * a; }
  }
  const ox = st.x, oz = st.z, vy0 = st.jvy || 0, px = cmd.px || 0, pz = cmd.pz || 0;
  walk.move(st, ox + (st.vx + px) * dt, oz + (st.vz + pz) * dt, boxes);
  if (dt > 1e-5) {   // вперся в стіну — швидкість упоперек гасне, уздовж лишається (ковзання)
    const ax = (st.x - ox) / dt - px, az = (st.z - oz) / dt - pz;
    if (Math.hypot(ax, az) < Math.hypot(st.vx, st.vz) * 0.97) { st.vx = ax; st.vz = az; }
  }
  let landed = !!st.landed, jumped = false;
  if (st.jvy || st.jy > 0) {   // політ: точна формула (висота стрибка однакова за будь-якої частоти кадрів)
    st.jy += st.jvy * dt - 0.5 * FP.GRAV * dt * dt; st.jvy -= FP.GRAV * dt;
    if (st.jy <= 0) { st.jy = 0; st.jvy = 0; landed = true; }
  }
  st.coy = st.jy > 0.02 ? (st.coy || 0) - dt : FP.COYOTE;
  st.jbuf = cmd.jump ? FP.JBUF : (st.jbuf || 0) - dt;
  if (st.jbuf > 0 && (st.jy <= 0.02 || (st.coy > 0 && !(st.jvy > 0)))) { st.jvy = FP.JUMP; if (!(st.jy > 0)) st.jy = 0.001; st.jbuf = 0; st.coy = 0; jumped = true; }
  if (landed) st.slow = FP.LAND * fpClamp(-vy0 / 7, 0.3, 1);
  st.landed = landed; st.jumped = jumped; st.impact = landed ? Math.max(0, -vy0) : 0;
}
// Візерунок віддачі: завжди той самий (його можна вивчити й гасити мишею). [вгору, вбік], рад на постріл.
const FP_PAT = [];
for (let i = 0; i < 30; i++) FP_PAT.push([i < 2 ? 0.012 : i < 9 ? 0.0105 : 0.0042, i < 3 ? (i % 2 ? 0.0012 : -0.0012) : i < 11 ? -0.0044 : i < 20 ? 0.0052 : -0.0046]);
// Стан зброї гравця: такт вогню, віддача (rp, ry — зсув прицілу, додається до кута погляду), «розігрів» черги.
// o = { ads, crouch, air, speed } — у якому стані стрілець.
function FpGun() { this.reset(); }
FpGun.prototype.reset = function () { this.i = 0; this.since = 9; this.rp = this.ry = this.tp = this.ty = 0; this.bloom = 0; this.cd = 0; this.w = 0; };
FpGun.prototype.spread = function (o) {   // розкид, рад: точно — стоячи через приціл; гірше з рук, на ходу (що швидше, то гірше), найгірше в стрибку
  const v = Math.min(1.5, (o.speed || 0) / FP.WALK);
  if (this.w === 1) return (o.ads ? 0.0003 + 0.012 * v * v : 0.05) * (o.crouch ? 0.7 : 1) + (o.air ? 0.05 : 0);   // снайперка: з рук — навмання, через приціл стоячи — точно в центр
  if (this.w === 2) return (o.ads ? 0.034 : 0.046) + 0.008 * v + (o.air ? 0.02 : 0);                                  // дробовик: це конус, у який розлітається шріт
  let s = (o.ads ? 0.0009 : 0.0105) + (o.ads ? 0.0055 : 0.015) * v * v;
  if (o.crouch) s *= 0.7;
  if (o.air) s += o.ads ? 0.028 : 0.045;
  return s + this.bloom;
};
FpGun.prototype.step = function (dt) {
  this.since += dt; this.cd -= dt;
  const k = 1 - Math.exp(-dt * 34); this.rp += (this.tp - this.rp) * k; this.ry += (this.ty - this.ry) * k;
  if (this.since > (this.w ? 0.16 : FP.FIRE_DT * 1.5)) { const d = Math.exp(-dt * 7.5); this.tp *= d; this.ty *= d; this.i = Math.max(0, this.i - dt * 22); }   // черга скінчилась — приціл повертається, візерунок починається знову
  this.bloom *= Math.exp(-dt * 6.5);
};
// чи час стріляти (want — гравець тисне й може стріляти); залишок такту переноситься, тож темп рівний за будь-якої частоти кадрів
FpGun.prototype.trigger = function (want) {
  if (!want) { if (this.cd < 0) this.cd = 0; return false; }
  if (this.cd > 0) return false;
  const DT = WPN[this.w].DT; this.cd = this.cd < -DT ? DT : this.cd + DT; return true;
};
FpGun.prototype.fire = function (o) {
  if (this.w) { const k = WPN[this.w].KICK * (o.crouch ? 0.8 : 1) * (o.ads && this.w === 1 ? 0.6 : 1); this.tp += k; this.ty += (Math.random() - 0.5) * k * 0.4; this.since = 0; return; }
  const p = FP_PAT[Math.min(FP_PAT.length - 1, this.i | 0)], m = (o.ads ? 0.62 : 1) * (o.crouch ? 0.82 : 1) * (o.air ? 1.5 : 1);
  this.tp += p[0] * m; this.ty += p[1] * m; this.i = Math.min(FP_PAT.length - 1, (this.i | 0) + 1); this.since = 0;
  this.bloom = Math.min(0.012, this.bloom + (o.ads ? 0.0006 : 0.002));
};
// Найближче влучання променя в бійця: кулі-«хітбокси» [висота, радіус, частина]. list — бійці { x, y, z, alive, crouch }.
const FP_HB_UP = [[1.72, 0.27, 'head'], [1.28, 0.4, 'body'], [0.88, 0.4, 'body'], [0.42, 0.34, 'leg']], FP_HB_CR = [[1.24, 0.27, 'head'], [0.82, 0.42, 'body'], [0.36, 0.36, 'leg']];
function fpScan(list, self, ox, oy, oz, dx, dy, dz, far) {
  let best = null; far = far || 120;
  for (let i = 0; i < list.length; i++) {
    const e = list[i]; if (e === self || !e.alive) continue;
    for (const hb of (e.crouch ? FP_HB_CR : FP_HB_UP)) {
      const vx = e.x - ox, vy = e.y + hb[0] - oy, vz = e.z - oz, t = vx * dx + vy * dy + vz * dz;
      if (t < 0.3 || t > far) continue;
      const px = vx - dx * t, py = vy - dy * t, pz = vz - dz * t;
      if (px * px + py * py + pz * pz > hb[1] * hb[1]) continue;
      if (!best || t < best.t) best = { e, i, t, part: hb[2] };
      break;
    }
  }
  return best;
}
// висота точки влучання над ногами бійця (для трасера й іскор, коли відома лише частина тіла)
function fpPartY(e, part) { return part === 'head' ? (e.crouch ? 1.24 : 1.72) : part === 'leg' ? (e.crouch ? 0.36 : 0.45) : (e.crouch ? 0.8 : 1.2); }

// ── зброя в кадрі: HK416 з руками бійця й коліматором (blender/br_soldier3.py → models/br/fpgun2.glb) ──
// Нуль моделі — око при прицілюванні: через приціл модель стоїть «як є», з рук — зсунута вниз-праворуч. Малюється окремою сценою
// поверх світу (не «пірнає» у стіни). Руху немає у файлі — усе рахується тут: гойдання на ходу, відставання за поглядом,
// віддача, спринт, перезарядка (магазин і ліва рука йдуть униз і назад), кидок гранати.
function ViewModel(gunGlb, soldGlb) {
  const sc = this.scene = new THREE.Scene(), cam = this.cam = new THREE.PerspectiveCamera(50, 1, 0.01, 80);
  sc.add(new THREE.HemisphereLight(0xe8f0ff, 0x6a5a48, 0.85 * LI)); const dl = new THREE.DirectionalLight(0xfff0d8, 0.9 * LI); dl.position.set(-1.2, 2, 1.4); sc.add(dl);
  const g = this.g = new THREE.Group(); sc.add(g);
  this.tint = { value: new THREE.Color(0.2, 0.55, 0.25) };
  gunGlb.scene.updateMatrixWorld(true);
  const src = name => { const o = gunGlb.scene.getObjectByName(name); let m = null; if (o) o.traverse(c => { if (c.isMesh && !m) m = c; }); return m; };
  const part = (name, mat) => { const s = src(name); if (!s) return null; const m = new THREE.Mesh(s.geometry.clone().applyMatrix4(s.matrixWorld), mat || s.material); m.frustumCulled = false; g.add(m); return m; };
  const gs = src('FP_Gun'), lin = h => new THREE.Color(h).convertSRGBToLinear(),   // кольори матеріалів тут лінійні
    gmat = new THREE.MeshPhongMaterial({ vertexColors: !!(gs && gs.geometry.attributes.color), map: gs && gs.material.map || null, color: new THREE.Color(0.5, 0.52, 0.56), shininess: 34, specular: lin(0x50545c) });
  const amat = new THREE.MeshPhongMaterial({ vertexColors: true, map: soldGlb ? soldMap(soldGlb) : null, shininess: 6, specular: lin(0x1c1c1c) }), tint = this.tint;
  amat.onBeforeCompile = sh => {
    sh.uniforms.uTint = tint;
    sh.vertexShader = 'uniform vec3 uTint;\n' + sh.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.xyz = color.xyz;\n  if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = uTint;\n#endif');
  };
  amat.customProgramCacheKey = () => 'br-fp-arm';
  this.gun = part('FP_Gun', gmat); this.mag = part('FP_Mag', gmat);
  this.armR = part('FP_ArmR', amat); this.armL = part('FP_ArmL', amat);
  part('FP_Sight', new THREE.MeshPhongMaterial({ color: lin(0x17181c), shininess: 22, specular: lin(0x30333a) }));
  const lens = part('FP_Lens', new THREE.MeshBasicMaterial({ color: 0x8fd0ee, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide })); if (lens) lens.renderOrder = 2;
  // знайдена зброя: ті самі руки, інша модель (guns.glb); частини автомата ховаються
  this.own = g.children.filter(m => m !== this.armR && m !== this.armL); this.alt = {}; this.w = 0; this.drw = 0; this.cyc = 9;
  loadGLB('guns.glb').then(gl => {
    gl.scene.updateMatrixWorld(true);
    for (const [w, K] of [[1, 'SR_'], [2, 'SG_']]) {
      const a = this.alt[w] = { all: [] };
      for (const n of ['Gun', 'Mag', 'Bolt', 'Pump']) {
        const o = gl.scene.getObjectByName(K + n); if (!o) continue; let s = null; o.traverse(c => { if (c.isMesh && !s) s = c; }); if (!s) continue;
        if (!this.gmat2) { this.gmat2 = gmat.clone(); this.gmat2.map = s.material.map; this.gmat2.vertexColors = true; this.gmat2.color.setRGB(0.62, 0.62, 0.62); }
        const m = new THREE.Mesh(s.geometry.clone().applyMatrix4(s.matrixWorld), this.gmat2); m.frustumCulled = false; m.visible = false; g.add(m); a[n.toLowerCase()] = m; a.all.push(m);
      }
      a.muz = gl.scene.getObjectByName(K + 'Muzzle').getWorldPosition(new THREE.Vector3());
    }
    const w = this.w; this.w = 0; this.setW(w);
  }).catch(e => console.warn('[br] guns.glb', e));
  const mz = gunGlb.scene.getObjectByName('FP_Muzzle'); this.muz = mz ? mz.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, -0.055, -0.73);
  // червона точка: «на нескінченності» по осі погляду — тому завжди рівно в центрі екрана, а віконце прицілу ходить навколо неї
  const dc = document.createElement('canvas'); dc.width = dc.height = 64; const dx = dc.getContext('2d');
  const dg = dx.createRadialGradient(32, 32, 0, 32, 32, 32); dg.addColorStop(0, 'rgba(255,240,230,1)'); dg.addColorStop(0.16, 'rgba(255,70,45,1)'); dg.addColorStop(0.3, 'rgba(255,40,25,0.85)'); dg.addColorStop(0.55, 'rgba(255,30,20,0.2)'); dg.addColorStop(1, 'rgba(255,0,0,0)');
  dx.fillStyle = dg; dx.fillRect(0, 0, 64, 64);
  this.dot = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(dc), transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));   // звичайне змішування: на світлому тлі точка лишається червоною
  this.dot.position.set(0, 0, -30); this.dot.renderOrder = 3; this.dot.visible = false; sc.add(this.dot);
  // спалах на дулі + коротке світло на зброю
  const fc = document.createElement('canvas'); fc.width = fc.height = 64; const fx2 = fc.getContext('2d');
  const gr = fx2.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,200,90,0.85)'); gr.addColorStop(1, 'rgba(255,140,40,0)');
  fx2.fillStyle = gr; fx2.fillRect(0, 0, 64, 64);
  const fmat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide });
  const fl = this.flash = new THREE.Group();
  for (const [sx, sy, rz] of [[0.26, 0.075, 0], [0.26, 0.075, Math.PI / 2], [0.15, 0.15, 0.6]]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), fmat); q.rotation.z = rz; q.renderOrder = 4; fl.add(q); }
  fl.position.copy(this.muz); fl.position.z -= 0.05; fl.visible = false; g.add(fl);
  this.light = new THREE.PointLight(0xffc860, 0, 2.5); this.light.decay = 1; this.light.position.copy(this.muz); this.light.position.y += 0.06; g.add(this.light);
  this.ads = 0; this.spr = 0; this.snap();
}
ViewModel.HIP = [0.088, -0.08, -0.012];   // з рук: праворуч, униз, трохи вперед від положення «через приціл»
ViewModel.prototype.snap = function () { this.lyaw = null; this.swx = this.swy = 0; this.kick = 0; this.kr = 0; this.flashT = 0; this.bob = 0; this.mvk = 0; this.landK = 0; };
// яка зброя в руках: 0 автомат, 1 снайперка, 2 дробовик
ViewModel.prototype.setW = function (w) {
  if (w === this.w) return; this.w = w; this.drw = 1; this.cyc = 9;
  const a = this.alt[w] || null, A = w && a;
  for (const m of this.own) m.visible = !w; for (const k in this.alt) for (const m of this.alt[k].all) m.visible = +k === w;
  if (!this.muz0) this.muz0 = this.muz.clone(); this.muz.copy(A ? a.muz : this.muz0); this.flash.position.copy(this.muz); this.flash.position.z -= 0.05; this.light.position.copy(this.muz); this.light.position.y += 0.06;
};
ViewModel.prototype.shot = function () { this.cyc = 0; this.kick = Math.min(this.w ? 2.6 : 1.5, this.kick + (this.w ? 2.4 : 1)); this.kr = (Math.random() - 0.5) * 2; this.flashT = 0.045; };
// s = { ads, sprint, speed, air, vy, yaw, pitch, reload (−1 або 0…1), nade (0…1), land (щойно приземлився: сила 0…1), k (масштаб часу) }
ViewModel.prototype.update = function (dt, s) {
  const sm = (a, b, x) => { const t = fpClamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  this.ads += ((s.ads ? 1 : 0) - this.ads) * Math.min(1, dt * 15); this.spr += ((s.sprint ? 1 : 0) - this.spr) * Math.min(1, dt * 9);
  const A = sm(0, 1, this.ads), H = 1 - A, S = sm(0, 1, this.spr) * H;
  // відставання за поглядом — за кутовою швидкістю (однакове за будь-якої частоти кадрів)
  if (this.lyaw == null) { this.lyaw = s.yaw; this.lpitch = s.pitch; }
  let dyw = s.yaw - this.lyaw; while (dyw > Math.PI) dyw -= Math.PI * 2; while (dyw < -Math.PI) dyw += Math.PI * 2;
  const idt = 1 / Math.max(dt, 0.004), k = Math.min(1, dt * 10);
  this.swx += (fpClamp(dyw * idt * 0.011, -0.05, 0.05) - this.swx) * k; this.swy += (fpClamp((s.pitch - this.lpitch) * idt * 0.011, -0.04, 0.04) - this.swy) * k;
  this.lyaw = s.yaw; this.lpitch = s.pitch;
  // гойдання на ходу: частота й розмах — від швидкості
  const sp = s.air ? 0 : (s.speed || 0), mv = Math.min(1.5, sp / FP.WALK);
  this.mvk += (mv - this.mvk) * Math.min(1, dt * 10);
  if (sp > 0.3) this.bob += dt * (4.4 + sp * 1.3);
  const bw = this.mvk * (1 - 0.82 * A), bx = Math.cos(this.bob * 0.5) * 0.0075 * bw, by = Math.sin(this.bob) * 0.0055 * bw;
  this.camBob = Math.sin(this.bob) * 0.028 * this.mvk * (1 - 0.7 * A);
  if (s.land > 0) this.landK = Math.max(this.landK, s.land); this.landK = Math.max(0, this.landK - dt * 4.5);
  const ld = Math.sin(this.landK * Math.PI) * 0.022, jv = fpClamp((s.vy || 0) * 0.0035, -0.022, 0.022);
  this.kick *= Math.exp(-dt * 17); this.flashT -= dt;
  const kc = this.kick;
  // перезарядка: нахил зброї → магазин униз → новий магазин → затвор
  const rp = s.reload >= 0 ? fpClamp(s.reload, 0, 1) : -1, bump = (c, w) => rp < 0 ? 0 : Math.exp(-Math.pow((rp - c) / w, 2));
  const tilt = rp < 0 ? 0 : sm(0, 0.13, rp) * (1 - sm(0.87, 1, rp)), mOut = bump(0.22, 0.07), mIn = bump(0.6, 0.06), bolt = bump(0.84, 0.05), nd = s.nade || 0;
  const HIP = ViewModel.HIP, g = this.g, w = this.w, alt = this.alt[w], P = WPN[w];
  // затвор снайперки / цівка дробовика після пострілу; дістаємо зброю знизу
  const c0 = this.cyc; this.cyc += dt; this.drw = Math.max(0, this.drw - dt / W_DRAW);
  if (w && c0 < P.cycAt && this.cyc >= P.cycAt && !(rp >= 0)) snd(P.cyc, 0.5);
  const cy = w ? Math.max(bolt, sm(P.cycAt, P.cycAt + 0.14, this.cyc) * (1 - sm(P.cycAt + 0.2, P.cycAt + 0.36, this.cyc))) : 0, dr = this.drw * this.drw;
  if (w && alt) { if (alt.bolt) { alt.bolt.position.z = cy * 0.07; } if (alt.pump) alt.pump.position.z = cy * 0.06; }
  const adsY = w === 2 ? 0.0165 : 0, fz = w === 1 ? -0.12 * H : w === 2 ? -0.06 * H - 0.13 * A : 0;   // дробовик: око — врівень із мушкою; обидві — трохи далі від очей, ніж автомат
  g.position.set((HIP[0] + (w === 1 ? 0.022 : 0)) * H + bx + this.swx * 0.35 * (1 - 0.8 * A) - S * 0.05 - tilt * 0.02 + nd * 0.05,
    (HIP[1] - (w === 1 ? 0.02 : 0)) * H + adsY * A - dr * 0.22 - cy * 0.008 + by - this.swy * 0.3 * (1 - 0.8 * A) - kc * (0.004 + 0.004 * H) - S * 0.05 - tilt * 0.05 - mOut * 0.02 + mIn * 0.018 - jv - ld - nd * 0.12,
    HIP[2] * H + fz + kc * (0.014 + 0.02 * H) + S * 0.02 + bolt * 0.03);
  // через приціл зброя не обертається (червона точка — це центр екрана, куди летять кулі); з рук — «живе»
  g.rotation.set(-dr * 0.5 + (kc * 0.05 + this.swy * 0.7 + S * -0.32 + tilt * 0.26 - mIn * 0.06 + bolt * 0.04 - nd * 0.35) * H + tilt * 0.26 * A,
    (0.03 + this.swx * 1.2 + S * 0.72 + tilt * 0.3 + nd * 0.3) * H + tilt * 0.3 * A + this.kr * kc * 0.006 * H,
    (-0.035 - this.swx * 0.8 + S * 0.3 + tilt * 0.55 + this.kr * kc * 0.02) * H + tilt * 0.55 * A + (w === 1 ? cy * 0.16 * H : 0));
  // магазин і ліва рука: рука знімає магазин униз, зникає за кадром і повертається з новим
  const out = rp < 0 ? 0 : sm(0.16, 0.3, rp) * (1 - sm(0.48, 0.62, rp));
  if (this.mag && !w) { this.mag.position.set(0, -out * 0.3, out * 0.06); this.mag.visible = out < 0.985; }
  if (alt && alt.mag) { alt.mag.position.set(0, -out * 0.3, out * 0.06); alt.mag.visible = out < 0.985; }
  if (this.armL) { const l = rp < 0 ? 0 : sm(0.05, 0.2, rp) * (1 - sm(0.6, 0.76, rp)); this.armL.position.set(-l * 0.05, -l * 0.17 - out * 0.16, l * 0.19 + out * 0.04 + (w === 2 ? cy * 0.06 : 0)); this.armL.rotation.set(l * 0.35, 0, -l * 0.2); }
  const on = this.flashT > 0; this.flash.visible = on; this.light.intensity = on ? 2.2 * LI : 0;
  if (on) { this.flash.rotation.z = Math.random() * 3; this.flash.scale.setScalar((0.8 + Math.random() * 0.5) * (1 - 0.5 * A)); }
  const da = sm(0.8, 1, this.ads) * (rp < 0 && !w ? 1 : 0); this.dot.visible = da > 0.02; this.dot.material.opacity = da;
  const fov = 50 - 7 * A; if (Math.abs(this.cam.fov - fov) > 0.05) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
};
ViewModel.prototype.scoped = function () { return this.w === 1 && this.ads > 0.82 && !(this.drw > 0.3); };
ViewModel.prototype.fov = function (hip, ads) { const A = this.ads * this.ads * (3 - 2 * this.ads); return hip + ((WPN[this.w].FOV || ads) - hip) * A; };
ViewModel.prototype.draw = function (R, aspect) {
  if (this.scoped()) return;   // дивимось в окуляр — самої зброї не видно
  const c = this.cam; if (Math.abs(c.aspect - aspect) > 1e-4) { c.aspect = aspect; c.updateProjectionMatrix(); }
  const ac = R.autoClear; R.autoClear = false; R.clearDepth(); R.render(this.scene, c); R.autoClear = ac;
};
// де дуло на екрані — у світових координатах (звідти летить трасер)
ViewModel.prototype.muzzleWorld = function (worldCam, out) {
  out.copy(this.muz).applyMatrix4(this.g.matrix);
  if (this.bc) out.applyEuler(this.scene.rotation).add(this.scene.position);   // «бодікамера» повертає зброю відносно кадру
  const k = Math.tan(worldCam.fov * Math.PI / 360) / Math.tan(this.cam.fov * Math.PI / 360);
  out.x *= k; out.y *= k;
  return out.applyMatrix4(worldCam.matrixWorld);
};

// ══ «Бодікамера»: вид із камери на грудях бійця (власний режим показу; правила бою ті самі) ══
// 1) камера «висить» на тілі: зброя веде, кадр доганяє з відставанням (вільний приціл у невеликому вікні), на ходу кадр
//    хитає й кренить, постріл і приземлення його струшують;
// 2) об'єктив: ширококутне «риб'яче око», кольорова облямівка по краях, темні кути, шум матриці, «дихання» експозиції.
// Кулі летять туди, куди дивиться зброя (ті самі кути, що й без режиму) — перевірка влучань не змінюється.
function BodyCam() {
  this.yaw = null; this.pitch = 0; this.oy = 0; this.op = 0; this.ph = 0; this.mvk = 0; this.t = 0; this.jolt = 0; this.jr = 0; this.landK = 0;
  this.lean = 0; this.lay = null; this.exp = 1; this.flash = 0; this.ax = 0; this.ay = 0; this.rt = null; this.fovW = BodyCam.HIP; this.asp = 1.78;
}
BodyCam.HIP = 98; BodyCam.K = 0.42; BodyCam.EYE = -0.1;   // кут огляду з рук; сила «риб'ячого ока»; камера нижче очей, м
// кут огляду: з рук — широкий; через приціл камера не «зумить» так, як око (снайперка в окулярі — як завжди)
BodyCam.fov = function (w, A) { const f = WPN[w].FOV || 44; return BodyCam.HIP - (BodyCam.HIP - (w === 1 ? f : f + 26)) * A; };
BodyCam.prototype.reset = function () { this.yaw = null; this.lay = null; this.oy = this.op = this.jolt = this.landK = this.lean = this.flash = 0; };
BodyCam.prototype.shot = function (w) { this.jolt = Math.min(1.6, this.jolt + (w ? 1.3 : 0.6)); this.jr = Math.random() * 2 - 1; this.flash = 1; };
// s = { yaw, pitch — куди дивиться зброя; ads 0…1; speed; air; land (сила приземлення цього кадру); touch }
BodyCam.prototype.step = function (dt, s) {
  const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
  if (this.yaw == null) { this.yaw = s.yaw; this.pitch = s.pitch; this.lay = s.yaw; }
  this.t += dt;
  // кадр доганяє зброю; далі вікна вільного прицілу зброя «тягне» кадр за собою
  const A = s.ads, k = 1 - Math.exp(-dt * (5 + 14 * A)), free = s.touch ? 0.35 : 1;
  let dy = wrap(s.yaw - this.yaw), dp = s.pitch - this.pitch;
  this.yaw += dy * k; this.pitch += dp * k; dy *= 1 - k; dp *= 1 - k;
  const my = (0.15 - 0.138 * A) * free, mp = (0.095 - 0.087 * A) * free;
  if (dy > my) { this.yaw += dy - my; dy = my; } else if (dy < -my) { this.yaw += dy + my; dy = -my; }
  if (dp > mp) { this.pitch += dp - mp; dp = mp; } else if (dp < -mp) { this.pitch += dp + mp; dp = -mp; }
  this.oy = dy; this.op = dp;
  // хода: та сама частота кроків, що й у зброї в кадрі
  const sp = s.air ? 0 : (s.speed || 0);
  this.mvk += (Math.min(1.7, sp / FP.WALK) - this.mvk) * Math.min(1, dt * 8);
  if (sp > 0.3) this.ph += dt * (4.4 + sp * 1.3);
  // нахил у поворот — за кутовою швидкістю зброї
  const rate = wrap(s.yaw - this.lay) / Math.max(dt, 0.004); this.lay = s.yaw;
  this.lean += (fpClamp(rate * 0.018, -0.06, 0.06) - this.lean) * Math.min(1, dt * 6);
  this.jolt *= Math.exp(-dt * 13); this.flash *= Math.exp(-dt * 9);
  if (s.land > 0) this.landK = Math.max(this.landK, s.land); this.landK = Math.max(0, this.landK - dt * 3.6);
  // «автоекспозиція»: у небо — темнішає, під ноги — світлішає, зі спалахом пострілу — коротко вибілює
  const e = 1.06 - 0.32 * Math.max(0, this.pitch) + 0.2 * Math.max(0, -this.pitch);
  this.exp += (e - this.exp) * Math.min(1, dt * 1.4);
};
// ставить камеру світу й зброю в кадрі; eye — точка очей (уже з присіданням і стрибком)
BodyCam.prototype.place = function (cam, vm, aimYaw, aimPitch, A) {
  const w = this.mvk * (1 - 0.6 * A), t = this.t, j = this.jolt, ld = Math.sin(this.landK * Math.PI);
  const yaw = this.yaw + Math.sin(t * 0.7) * 0.003 + Math.sin(t * 83) * j * 0.004;
  const pitch = fpClamp(this.pitch + Math.sin(this.ph) * 0.009 * w + Math.sin(t * 1.3) * 0.004 + j * 0.011 - ld * 0.035, -1.45, 1.45);
  const roll = Math.cos(this.ph * 0.5) * 0.024 * w + this.lean + this.jr * j * 0.018 + Math.sin(t * 0.9) * 0.003;
  const cp = Math.cos(pitch), dx = Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = Math.cos(yaw) * cp;
  // хитання вбік (уздовж «правої» осі кадру) і вгору-вниз
  const side = Math.cos(this.ph * 0.5) * 0.035 * w, p = cam.position;
  p.x += -Math.cos(yaw) * side; p.z += Math.sin(yaw) * side; p.y += BodyCam.EYE + Math.sin(this.ph) * 0.022 * w - ld * 0.05;
  cam.up.set(0, 1, 0); cam.lookAt(p.x + dx, p.y + dy, p.z + dz); cam.rotateZ(roll); cam.updateMatrixWorld();
  this.fovW = cam.fov; this.asp = cam.aspect;
  // зброя: повертаємо на різницю «зброя − кадр» (з поправкою на те, що зброю малює камера з іншим кутом огляду)
  if (vm) {
    const kf = Math.tan(vm.cam.fov * Math.PI / 360) / Math.tan(cam.fov * Math.PI / 360), H = 1 - A;
    vm.scene.rotation.set(Math.atan(Math.tan(this.op) * kf), Math.atan(Math.tan(this.oy) * kf), -roll * 0.35, 'YXZ');
    vm.scene.position.set(-ViewModel.HIP[0] * 0.5 * H, 0.012 * H, 0);   // камера на грудях — зброя ближче до середини кадру
    vm.bc = true;
  }
  // де на екрані точка прицілу (з урахуванням викривлення об'єктива), пікселі від центру
  const ap = aimPitch, v = BodyCam.V.set(Math.sin(aimYaw) * Math.cos(ap), Math.sin(ap), Math.cos(aimYaw) * Math.cos(ap)).transformDirection(cam.matrixWorldInverse);
  const th = Math.tan(cam.fov * Math.PI / 360), sx = v.z < -0.05 ? v.x / -v.z / th * 0.5 : 0, sy = v.z < -0.05 ? v.y / -v.z / th * 0.5 : 0;   // у частках висоти кадру
  const K = BodyCam.K, n = 1 + K * (cam.aspect * 0.5) * (cam.aspect * 0.5); let cx = sx, cy = sy;
  for (let i = 0; i < 6; i++) { const f = n / (1 + K * (cx * cx + cy * cy)); cx = sx * f; cy = sy * f; }
  this.ax = cx; this.ay = -cy;
};
// без режиму — повернути зброю на місце
BodyCam.off = function (vm) { if (vm && vm.bc) { vm.scene.rotation.set(0, 0, 0); vm.scene.position.set(0, 0, 0); vm.bc = false; } };
BodyCam.V = new THREE.Vector3();
// кадр: світ і зброя — у буфер, далі об'єктив
BodyCam.prototype.render = function (R, scene, cam, vm, lite) {
  const sz = R.getDrawingBufferSize(BodyCam.S || (BodyCam.S = new THREE.Vector2()));
  if (!this.rt || this.rt.width !== sz.x || this.rt.height !== sz.y) {
    if (this.rt) this.rt.dispose();
    const hf = R.capabilities.isWebGL2 !== false && (R.extensions.has('EXT_color_buffer_float') || R.extensions.has('EXT_color_buffer_half_float'));
    this.rt = new THREE.WebGLRenderTarget(sz.x, sz.y, { type: hf ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: lite ? 0 : 4, depthBuffer: true });
    this.rt.texture.minFilter = this.rt.texture.magFilter = THREE.LinearFilter; this.rt.texture.generateMipmaps = false;
  }
  if (!this.mat) {
    this.mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, defines: lite ? { LITE: 1 } : {},
      uniforms: { tD: { value: null }, uAsp: { value: 1 }, uK: { value: BodyCam.K }, uT: { value: 0 }, uExp: { value: 1 }, uPx: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: [
        'uniform sampler2D tD; uniform float uAsp, uK, uT, uExp; uniform vec2 uPx; varying vec2 vUv;',
        'float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
        // точка екрана → точка знятого кадру: до країв картинка стискається («риб\'яче око»), кути лишаються поза кадром
        'vec2 lens(vec2 c, float k){ float f = (1.0 + k * dot(c, c)) / (1.0 + k * uAsp * uAsp * 0.25); return 0.5 + c * f / vec2(uAsp, 1.0); }',
        'vec3 tap(vec2 u){ vec2 m = step(vec2(0.0), u) * step(u, vec2(1.0)); return texture2D(tD, u).rgb * m.x * m.y; }',
        'void main(){',
        '  vec2 c = (vUv - 0.5) * vec2(uAsp, 1.0); float r2 = dot(c, c), rn = r2 / (uAsp * uAsp * 0.25 + 0.25);',
        '  vec2 ug = lens(c, uK);',
        // кольорова облямівка до країв
        '  vec3 col = vec3(tap(lens(c, uK * 1.045)).r, tap(ug).g, tap(lens(c, uK * 0.955)).b);',
        '#ifndef LITE',
        // дешева оптика: до країв мильно, у центрі — «перегострено»
        '  vec2 d = uPx * (1.2 + 3.0 * rn);',
        '  vec3 bl = (tap(ug + vec2(d.x, d.y)) + tap(ug + vec2(-d.x, d.y)) + tap(ug + vec2(d.x, -d.y)) + tap(ug + vec2(-d.x, -d.y))) * 0.25;',
        '  col = mix(col + (col - bl) * 0.35, bl, smoothstep(0.25, 1.0, rn) * 0.75);',
        '#endif',
        '  col = max(col, 0.0) * uExp;',
        '  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));',
        '  col = mix(vec3(l), col, 0.8) * vec3(1.0, 1.015, 0.95);',          // вицвілий колір із теплувато-зеленим відтінком матриці
        '  col += vec3(max(l - 0.85, 0.0) * 0.55);',                           // яскраве «вибиває» в біле
        '  col *= mix(0.16, 1.0, smoothstep(1.1, 0.42, rn));',                // темні кути
        '  float n = h(gl_FragCoord.xy + fract(uT) * 61.0) - 0.5;',
        '  col += n * (0.035 + 0.05 * (1.0 - clamp(l, 0.0, 1.0)));',           // шум матриці, у тінях сильніший
        '  col *= 0.985 + 0.015 * sin(gl_FragCoord.y * 1.6 + uT * 40.0);',
        '  gl_FragColor = vec4(max(col, 0.0), 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <' + (NEXT ? 'colorspace_fragment' : 'encodings_fragment') + '>',
        '}'].join('\n'),
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.quad.frustumCulled = false;
    this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  const ac = R.autoClear;
  R.setRenderTarget(this.rt); R.autoClear = true; R.render(scene, cam);
  if (vm) vm.draw(R, cam.aspect);
  R.setRenderTarget(null);
  const u = this.mat.uniforms; u.tD.value = this.rt.texture; u.uAsp.value = cam.aspect; u.uT.value = this.t; u.uExp.value = this.exp + this.flash * 0.35; u.uPx.value.set(1 / sz.x, 1 / sz.y);
  R.autoClear = true; R.render(this.qs, this.qc); R.autoClear = ac;
};

// ══ ЛУТ: бронежилет, шолом, аптечка, бронебійні патрони ══ (моделі — blender/br_loot.py)
// Правила — тут, рахує їх господар (shootout.js); сторінка гравця лише показує.
const LOOT = {
  types: ['vest', 'helm', 'med', 'ammo', 'sniper', 'shotgun'], WPN: { sniper: 1, shotgun: 2 },
  name: { vest: 'Бронежилет', helm: 'Шлем', med: 'Аптечка', ammo: 'Бронебойные', sniper: 'Снайперка', shotgun: 'Дробовик' },
  col: { vest: 0x5aa9ff, helm: 0xb9c4d0, med: 0x46d47c, ammo: 0xffb62e, sniper: 0xc98bff, shotgun: 0xff7043 },
  weight: { vest: 0.19, helm: 0.13, med: 0.25, ammo: 0.11, sniper: 0.15, shotgun: 0.17 },
  VEST: 50, HELM: 30, SOAK: 0.5,          // міцність; яку частку урону бере на себе броня
  MED_MAX: 2, HEAL: 45, HEAL_T: 3, HEAL_AT: 65, HEAL_WAIT: 2.5,   // аптечка: +45 HP за 3 с, сама, коли HP ≤ 65 і 2.5 с не влучали
  AP: 45, AP_MAX: 90, AP_K: 1.2,          // бронебійні: патронів у ящику; урон ×1.2 і броню не помічають
  R: 1.5,                                 // з якої відстані підбирається
};
const LOOT_ICO = {
  vest: '<svg viewBox="0 0 24 24"><path d="M7 3v4c0 2-3 2.5-3 5v8h16v-8c0-2.500-3-3-3-5V3h-3c0 4-4 4-4 0z"/></svg>',
  helm: '<svg viewBox="0 0 24 24"><path d="M3 16c0-7 4-11 9-11s9 4 9 11l-5 1v-2H8v2z"/></svg>',
  med: '<svg viewBox="0 0 24 24"><path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5z"/></svg>',
  ammo: '<svg viewBox="0 0 24 24"><path d="M5 21V10c0-3 1-5 2-7 1 2 2 4 2 7v11zM15 21V10c0-3 1-5 2-7 1 2 2 4 2 7v11z"/></svg>',
};
// рядок спорядження під смугою здоров'я: [броня, шолом, аптечки, бронебійні, лікується]
function lootKit(el, k) {
  if (!el) return;
  const key = k.map(v => Math.ceil(v)).join(); if (el._k === key) return; el._k = key;
  const one = (t, v, txt) => '<span class="lk lk-' + t + (v > 0 ? ' on' : '') + '">' + LOOT_ICO[t] + '<b>' + txt + '</b></span>';
  el.innerHTML = one('vest', k[0], Math.ceil(k[0] / LOOT.VEST * 100) + '%') + one('helm', k[1], Math.ceil(k[1] / LOOT.HELM * 100) + '%') + one('med', k[2], k[4] ? '…' : k[2]) + one('ammo', k[3], k[3]);
}
let _lootGeo = null;
function lootGeo() {
  return _lootGeo || (_lootGeo = Promise.all([loadGLB('loot.glb'), loadGLB('guns.glb')]).then(([g, gg]) => {
    const out = {}; g.scene.updateMatrixWorld(true); gg.scene.updateMatrixWorld(true);
    for (const [t, n] of [['sniper', 'SR_Loot'], ['shotgun', 'SG_Loot']]) { const o = gg.scene.getObjectByName(n); if (o) o.traverse(c => { if (c.isMesh) out[t] = c.geometry.clone().applyMatrix4(c.matrixWorld); }); }
    g.scene.traverse(n => { if (!n.isMesh) return; const t = LOOT.types.find(k => n.name.indexOf('Loot_' + k) === 0); if (t) out[t] = n.geometry.clone().applyMatrix4(n.matrixWorld); });
    return out;
  }));
}
// предмети на землі: по одному InstancedMesh на тип + кільце й тонкий промінь, щоб було видно здалеку
class LootView {
  constructor(scene, ground, top) {   // top(x, z) — висота посіву: речі лежать зверху на ньому
    this.scene = scene; this.ground = top ? (x, z) => ground(x, z) + top(x, z) : ground; this.cap = 160; this.list = []; this.im = {}; this.t = 0; this.S = 1.35;
    this.ring = this.inst(new THREE.RingGeometry(0.53, 0.58, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    const bg = new THREE.CylinderGeometry(0.018, 0.018, 1, 6, 1, true).translate(0, 0.5, 0);
    this.beam = this.inst(bg, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.32, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    this.mat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 18, specular: 0x24262a });
    this.ready = lootGeo().then(g => { this.geo = g; for (const t in g) { const m = this.inst(g[t], this.mat); m.castShadow = true; this.im[t] = m; } this.set(this.list); }).catch(e => console.warn('[loot] моделі не завантажились', e));
  }
  inst(geo, mat) { const m = new THREE.InstancedMesh(geo, mat, this.cap); m.setColorAt(0, new THREE.Color(1, 1, 1)); m.count = 0; m.frustumCulled = false; this.scene.add(m); return m; }
  // list: [id, тип (номер), x, z]
  set(list) {
    this.list = list.slice(0, this.cap);
    const M = LootView.M, p = LootView.P, q = LootView.Q, s = LootView.SC, c = LootView.COL, n = {}; let k = 0;
    for (const L of this.list) {
      const t = LOOT.types[L[1]], x = L[2], z = L[3], y = this.ground(x, z), im = this.im[t];
      if (im) { const i = n[t] = (n[t] || 0); q.setFromAxisAngle(LootView.Y, (L[0] * 2.4) % 6.283); im.setMatrixAt(i, M.compose(p.set(x, y + 0.02, z), q, s.setScalar(this.S))); im.setColorAt(i, c.setRGB(1, 1, 1)); n[t]++; }
      q.identity(); c.setHex(LOOT.col[t]);
      this.ring.setMatrixAt(k, M.compose(p.set(x, y + 0.07, z), q, s.setScalar(1))); this.ring.setColorAt(k, c);
      this.beam.setMatrixAt(k, M.compose(p.set(x, y, z), q, s.set(1, 2.4, 1))); this.beam.setColorAt(k, c); k++;
    }
    for (const t in this.im) { const m = this.im[t]; m.count = n[t] || 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    for (const m of [this.ring, this.beam]) { m.count = k; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  }
  // вдягнений бронежилет на бійці (кістка Torso)
  wear(f, on) {
    if (on && !f.vestMesh && this.geo && this.geo.vest && f.obj) {
      let b = null; f.obj.traverse(n => { if (n.isBone && n.name === 'Torso') b = n; }); if (!b) return;
      f.vestMesh = new THREE.Mesh(this.geo.vest, this.mat); f.vestMesh.position.set(0, -0.13, 0.0); f.vestMesh.scale.set(1.0, 0.86, 1.0); b.add(f.vestMesh);
    }
    if (f.vestMesh) f.vestMesh.visible = !!on;
  }
}
// ── знайдена зброя в руках бійця ──
// Автомат намертво вплавлений у модель бійця, тож для іншої зброї міняємо геометрію на ту саму без трикутників автомата
// (спільну для всіх), а снайперку чи дробовик вішаємо на кістку правої руки — туди ж, де був автомат.
const _noGun = new Map(); let _gunW = null;
function noGunGeo(m) {
  let g = _noGun.get(m.geometry); if (g) return g;
  const G = m.geometry, J = G.attributes.skinIndex, W = G.attributes.skinWeight, U = G.attributes.uv, I = G.index, b = m.skeleton.bones.findIndex(x => x.name.replace(/[._]/g, '') === 'Index1R');
  const key = i => U.getX(i).toFixed(3) + ',' + U.getY(i).toFixed(3), n = J.count, on = new Uint8Array(n), cnt = {}; let mx = 0;
  for (let i = 0; i < n; i++) mx = Math.max(mx, W.getX(i));
  for (let i = 0; i < n; i++) if (J.getX(i) === b && W.getX(i) > mx * 0.99) { on[i] = 1; const k = key(i); cnt[k] = (cnt[k] || 0) + 1; }
  const wh = Object.keys(cnt).sort((a, c) => cnt[c] - cnt[a])[0], idx = [];
  for (let i = 0; i < n; i++) if (on[i] && key(i) !== wh) on[i] = 0;
  for (let i = 0; i < I.count; i += 3) { const a = I.getX(i), c = I.getX(i + 1), d = I.getX(i + 2); if (!(on[a] && on[c] && on[d])) idx.push(a, c, d); }
  g = new THREE.BufferGeometry(); for (const k in G.attributes) g.setAttribute(k, G.attributes[k]);
  g.setIndex(idx); g.boundingSphere = G.boundingSphere; g.boundingBox = G.boundingBox; _noGun.set(G, g); _noGun.set(g, g); return g;
}
function holdGun(f, w) {
  if ((f.gunW || 0) === w || !f.obj) return;
  if (!_gunW) { _gunW = {}; loadGLB('guns.glb').then(g => { g.scene.updateMatrixWorld(true); const mat = new THREE.MeshLambertMaterial({ vertexColors: true }); [[1, 'SR_World'], [2, 'SG_World']].forEach(([k, n]) => { const o = g.scene.getObjectByName(n); if (o) o.traverse(c => { if (c.isMesh) _gunW[k] = { geo: c.geometry.clone().applyMatrix4(c.matrixWorld), mat }; }); }); }).catch(() => {}); }
  if (w && !_gunW[w]) return;   // ще вантажиться — поки з автоматом
  let sk = null; f.obj.traverse(n => { if (n.isSkinnedMesh && !sk) sk = n; }); if (!sk) return;
  f.gunW = w; if (!f.geo0) f.geo0 = sk.geometry;
  sk.geometry = w ? noGunGeo(sk) : f.geo0;
  if (w && !f.gunMesh) {
    const i = sk.skeleton.bones.findIndex(x => x.name.replace(/[._]/g, '') === 'Index1R'); if (i < 0) return;
    f.gunMesh = new THREE.Mesh(_gunW[w].geo, _gunW[w].mat); f.gunMesh.frustumCulled = false; f.gunMesh.matrixAutoUpdate = false;
    f.gunMesh.matrix.multiplyMatrices(sk.skeleton.boneInverses[i], sk.bindMatrix); sk.skeleton.bones[i].add(f.gunMesh); if (f.ms) f.ms.push(f.gunMesh);
  }
  if (f.gunMesh) { f.gunMesh.visible = !!w; f.gunMesh.castShadow = sk.castShadow; if (w) f.gunMesh.geometry = _gunW[w].geo; }
}
LootView.M = new THREE.Matrix4(); LootView.P = new THREE.Vector3(); LootView.Q = new THREE.Quaternion(); LootView.SC = new THREE.Vector3(); LootView.COL = new THREE.Color(); LootView.Y = new THREE.Vector3(0, 1, 0);

// вибитий боєць лежить 3 с, за 0.6 с плавно йде під землю й зникає: 0 — ще лежить, 1 — вже нема (age — секунди від смерті)
const goneK = age => age <= 3 ? 0 : Math.min(1, (age - 3) / 0.6), GONE_SINK = 0.7;
window.BR3 = { goneK, GONE_SINK, NEXT, LI, LOOT, LootView, lootKit,
  WPN, W_ICO, W_KIND: { sniper: 1, shotgun: 2 }, wpn, wDmg, shotSnd, rlSnd, wpnHud, takeHint, ctlSvg, ctlDraw, ctlHas: k => !!CTL[k], scopeView, holdGun,
  FP, fpMove, FpGun, fpScan, fpPartY, ViewModel, BodyCam,
  V, SOLD_GLB, GUN_GLB, loadGLB, soldMap, loadJSON, loadKit, loadIsland, loadBig, EXT_GLB, NATURE_GLB, loadTex, buildIsland, hue, colorOf, cssOf, snd, sndInit, sndLoop, sndLoopStop, tintMat, zoneMat, propMat, waterMat, makeSky, zoneWall, ZU,
  Crowd, Ragdoll, Debris, Fx, Labels, makeRenderer, lights, focusSun, skyTex, rndDir, C, PARTS, ZERO,
  Walk, Shots, nadeModel,
};
})();
