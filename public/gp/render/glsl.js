/* ══════════════════════════════════════════════════════════════
   render/glsl.js — спільні шматки шейдерів гонки (GLSL ES 3.00) і спільні uniform-и G.
   Світло: низьке вечірнє сонце (карта тіней), небо (кубмапа з mip-рівнями + сферичні гармоніки), щогли (вже запечені у вершини / карту землі), серпанок.
   Усе рахується в лінійних величинах, тонова крива — лише в кінці (render/post.js).
   ══════════════════════════════════════════════════════════════ */
const T3 = window.THREE;

export const SUN = new T3.Vector3(-0.973, 0.158, 0.170).normalize();
export const G = {
  uTime: { value: 0 }, uSunDir: { value: SUN.clone() }, uSunCol: { value: new T3.Vector3(6.15, 4.55, 3.0) }, uSH: { value: Array.from({ length: 9 }, () => new T3.Vector3()) },
  uSky: { value: null }, uSkyP: { value: new T3.Vector4(5, 0.02, 90, 1.6) }, uSkyR: { value: new T3.Vector2(0, 0.5) },   // (нижня межа, A, M, степінь), (азимут сонця у світі, u сонця на картинці)
  uFog: { value: new T3.Vector4(0.00015, 0.010, 1, 0.20) },   // густина, спад із висотою, —, сила сяйва навколо сонця
  uSS: { value: null }, uSSM: { value: new T3.Matrix4() }, uSST: { value: new T3.Vector2(1 / 6144, 1 / 2048) },           // нерухома тінь світу
  uDS: { value: null }, uDSM: { value: [new T3.Matrix4(), new T3.Matrix4()] }, uDST: { value: new T3.Vector2(1 / 4096, 1 / 2048) }, uDSOn: { value: 0 },   // тіні машин: два квадрати в одному атласі
  uEnv: { value: null }, uEnvS: { value: null }, uEnvL: { value: 6 }, uExpo: { value: new T3.Vector4(1, 1, 1, 0) }, uRaw: { value: 0 },   // uRaw = 1 — писати чисте світло (кубмапа), 0 — стиснуте c/(1+max) для згладжування країв (розтискає post.js)
};

// легкий режим для телефонів: колір одразу екранний (без проміжного кадру й фінальної обробки), менше вибірок тіні й текстур. Вмикати до створення матеріалів
// calm — спокійна картинка для малих екранів телефонів: без дрібного візерунка, м'якші тіні й контраст (#ifdef CALM). На планшеті, ПК і в ефірі її нема
export const LITE = { on: false, calm: false }; export const setLite = (v, calm = false) => { LITE.on = !!v; LITE.calm = !!(v && calm); }; const defs = () => (LITE.on ? '#define LITE\n' : '') + (LITE.calm ? '#define CALM\n' : '');
export const HEAD = `precision highp float; precision highp int; precision highp sampler2D; precision highp samplerCube; precision highp sampler2DShadow; precision highp sampler2DArray;
#define PI 3.14159265359
#define sat(x) clamp(x, 0.0, 1.0)
`;

export const VCOM = HEAD + `
uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uTime;
`;

export const FCOM = HEAD + `
uniform vec3 cameraPosition; uniform float uTime; uniform vec3 uSunDir, uSunCol; uniform vec3 uSH[9];
uniform sampler2D uSky; uniform vec4 uSkyP; uniform vec2 uSkyR; uniform vec4 uFog;
uniform sampler2DShadow uSS; uniform mat4 uSSM; uniform vec2 uSST; uniform sampler2DShadow uDS; uniform mat4 uDSM[2]; uniform vec2 uDST; uniform float uDSOn;
uniform samplerCube uEnvS; uniform float uEnvL, uRaw;
#ifdef LITE
uniform vec4 uExpo;   // множник кольору (експозиція × баланс білого), w — рівень чорного
vec4 outc(vec3 c) { c = clamp(c, vec3(0), vec3(900.)); if (uRaw > .5) return vec4(c, 1.); c = max(c - uExpo.w, 0.) * uExpo.rgb;   // та сама крива й ті самі матриці, що в render/post.js
  const mat3 AI = mat3(.842479062, .0423282423, .0423756549, .0784336, .878468636, .0784336, .0792237451, .0791661275, .879142974), AX = mat3(1.19687901, -.0528968518, -.0529716355, -.0980208811, 1.15190313, -.0980434501, -.0990297441, -.0989611768, 1.15107367);
  vec3 x = log2(max(AI * c, 1e-6) / .18) * .198, t = x / pow(1. + pow(max(-x, 0.) / .45, vec3(1.9)), vec3(.5263)), h = x / pow(1. + pow(max(x, 0.) / .55, vec3(3.)), vec3(.3333)); c = .45 + mix(t, h, step(0., x)); float l = dot(c, vec3(.2126, .7152, .0722)); c = AX * (l + (c - l) * 1.12); l = dot(c, vec3(.2126, .7152, .0722)); vec2 k = c.rb / max(c.g, .02); c = mix(c, vec3(l), .30 * smoothstep(.40, .66, k.x) * (1. - smoothstep(1.02, 1.14, k.x)) * (1. - smoothstep(.55, .9, k.y)));
#ifdef CALM
  c = pow(clamp(c, 0., 1.), vec3(.92)) * .875 + .052; l = dot(c, vec3(.2126, .7152, .0722)); c = l + (c - l) * 1.08;   // найтемніше — темно-сіре, найсвітліше — не сліпить
#endif
  return vec4(clamp(c, 0., 1.), 1.); }
#else
vec4 outc(vec3 c) { c = clamp(c, vec3(0), vec3(900.)); return vec4(c / (1. + max(c.r, max(c.g, c.b)) * (1. - uRaw)), 1.); }
#endif
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
// небо
vec3 skyDecode(vec3 c) { return (exp2(c * log2(1. + uSkyP.z / uSkyP.y)) - 1.) * uSkyP.y; }
vec2 skyUV(vec3 d) { float el = degrees(asin(clamp(d.y, -1., 1.))); float v = 1. - pow(max((uSkyP.x + el) / (90. + uSkyP.x), 0.), 1. / uSkyP.w); return vec2((atan(d.x, d.z) - uSkyR.x) / (2. * PI) + uSkyR.y, v); }
vec3 skyCol(vec3 d) { d.y = max(d.y, -.07); return skyDecode(textureLod(uSky, skyUV(d), 0.).rgb); }
vec3 shIrr(vec3 n) { return max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[6] * (3. * n.z * n.z - 1.) + uSH[7] * n.x * n.z + uSH[8] * (n.x * n.x - n.y * n.y), vec3(0)); }
// серпанок: колір — небо біля обрію в той самий бік + сяйво навколо сонця
vec3 fogCol(vec3 v) { vec3 h = normalize(vec3(v.x, max(v.y, 0.) * .6 + .035, v.z)); vec3 c = textureLod(uEnvS, h, 4.2).rgb; float m = max(dot(v, uSunDir), 0.); return c * .92 + uSunCol * uFog.w * (.10 * pow(m, 6.) + .30 * pow(m, 40.)); }
float fogAmt(vec3 P) { vec3 d = P - cameraPosition; float L = length(d), k = uFog.y, y = d.y / max(L, 1e-3); float q = abs(k * y * L) < 1e-3 ? L : (1. - exp(-k * y * L)) / (k * y); q = max(q, 0.); float sn = max(dot(d, uSunDir) / max(L, 1e-3), 0.), far = q * (.00042 + .00030 * sn * sn); return 1. - exp(-uFog.x * exp(-k * cameraPosition.y) * q - far * far); }   // квадратичний доданок — повітряна перспектива: далекі пагорби світлішають, надто проти сонця
vec3 fog(vec3 c, vec3 P) { vec3 v = normalize(P - cameraPosition); return mix(c, fogCol(v), fogAmt(P)); }
// тіні: апаратне порівняння (кожна вибірка вже згладжена 2×2), розмите коло з поворотом
const vec2 PK[8] = vec2[8](vec2(-.326, -.406), vec2(-.840, -.074), vec2(-.696, .457), vec2(-.203, .621), vec2(.962, -.195), vec2(.473, -.480), vec2(.519, .767), vec2(.185, -.893));
float shStatic(vec3 P, vec3 N, float r) {   // r — радіус розмиття, м
  vec2 R = vec2(uSSM[0][0] * uSSM[0][0] + uSSM[1][0] * uSSM[1][0] + uSSM[2][0] * uSSM[2][0], uSSM[0][1] * uSSM[0][1] + uSSM[1][1] * uSSM[1][1] + uSSM[2][1] * uSSM[2][1]); R = sqrt(R);
  // сонце низько, а тексель карти тіні — десятки сантиметрів: відходимо по нормалі на стільки, скільки тексель разом із розмиттям «підіймається» над поверхнею, інакше освітлена площина смугами затуляє сама себе
  float nl = dot(N, uSunDir), h = max(uSST.x / R.x, uSST.y / R.y) * 1.1 + r; P += N * clamp(h * sqrt(max(1. - nl * nl, 0.)), .06, .5) * (nl < 0. ? .3 : 1.); R *= r;
  vec4 q = uSSM * vec4(P + uSunDir * .05, 1.); vec3 c = q.xyz; if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1.) return 1.;
  float a = ign(gl_FragCoord.xy) * 6.2831, s = sin(a), k = cos(a), v = 0.;
#ifdef LITE
#ifdef CALM
  return .30 + .70 * textureLod(uSS, vec3(c.xy, c.z), 0.);   // тінь є, але не чорна
#endif
  return textureLod(uSS, vec3(c.xy, c.z), 0.);
#endif
  for (int i = 0; i < 6; i++) { vec2 o = PK[i]; v += textureLod(uSS, vec3(c.xy + vec2(o.x * k - o.y * s, o.x * s + o.y * k) * R, c.z), 0.); } return v / 6.;
}
float shDyn(vec3 P, vec3 N, float r) {      // тіні машин: ближній квадрат, інакше дальній
  if (uDSOn < .5) return 1.; vec3 Q = P + N * .012 + uSunDir * .008;
#ifdef LITE
  vec3 c = (uDSM[0] * vec4(Q, 1.)).xyz; if (any(lessThan(c.xy, vec2(.006))) || any(greaterThan(c.xy, vec2(.994))) || c.z > 1.) return 1.; vec2 d = uDST * vec2(1., 1.); c.x *= .5;
#ifdef CALM
  d *= 2.2; return .22 + .39 * (textureLod(uDS, vec3(c.xy + d * vec2(-.7, -.3), c.z), 0.) + textureLod(uDS, vec3(c.xy + d * vec2(.3, .7), c.z), 0.));
#endif
  return (textureLod(uDS, vec3(c.xy + d * vec2(-.7, -.3), c.z), 0.) + textureLod(uDS, vec3(c.xy + d * vec2(.3, .7), c.z), 0.)) * .5;
#endif
  for (int k = 0; k < 2; k++) { vec3 c = (uDSM[k] * vec4(Q, 1.)).xyz; if (all(greaterThan(c.xy, vec2(.004))) && all(lessThan(c.xy, vec2(.996))) && c.z < 1.) {
    float a = ign(gl_FragCoord.xy + 7.) * 6.2831, s = sin(a), z = cos(a), v = 0.; vec2 R = vec2(length(vec3(uDSM[k][0][0], uDSM[k][1][0], uDSM[k][2][0])), length(vec3(uDSM[k][0][1], uDSM[k][1][1], uDSM[k][2][1]))) * r; R = max(R, uDST.y * 1.4);
    for (int i = 0; i < 8; i++) { vec2 o = PK[i], t = clamp(c.xy + vec2(o.x * z - o.y * s, o.x * s + o.y * z) * R, .002, .998); v += textureLod(uDS, vec3((t.x + float(k)) * .5, t.y, c.z), 0.); } return v / 8.; } }
  return 1.;
}
// блиск
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.; return a2 / (PI * d * d); }
float vis(float nl, float nv, float a) { float a2 = a * a; return .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2) + 1e-4); }
vec3 envBRDF(vec3 f0, float r, float nv) { vec4 q = r * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; vec2 ab = vec2(-1.04, 1.04) * a + q.zw; return f0 * ab.x + ab.y * sat(50. * f0.g); }
vec3 sunSpec(vec3 N, vec3 V, vec3 f0, float r) { vec3 H = normalize(V + uSunDir); float a = max(r * r, .002), nl = max(dot(N, uSunDir), 0.), nv = max(dot(N, V), 1e-3); float vh = max(dot(V, H), 0.); vec3 F = f0 + (1. - f0) * pow(1. - vh, 5.); return F * ggx(max(dot(N, H), 0.), a) * vis(nl, nv, a) * nl; }
vec3 skySpec(vec3 R, float r) { return textureLod(uEnvS, R, r * uEnvL).rgb; }
`;

// матеріал зі спільними uniform-ами
export function mat(o) {
  const u = Object.assign({}, G, o.uniforms || {});
  return new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, vertexShader: defs() + VCOM + (o.vsHead || '') + o.vs, fragmentShader: defs() + FCOM + (o.fsHead || '') + o.fs, uniforms: u, side: o.side == null ? T3.FrontSide : o.side, transparent: !!o.transparent,
    depthWrite: o.depthWrite !== false, depthTest: o.depthTest !== false, blending: o.blending == null ? T3.NormalBlending : o.blending, defines: o.defines || {}, polygonOffset: !!o.offset, polygonOffsetFactor: o.offset || 0, polygonOffsetUnits: o.offset || 0, alphaToCoverage: !!o.a2c, ...(o.extra || {}) });
}

/* повноекранний прохід */
const FSQ = new T3.BufferGeometry(); FSQ.setAttribute('position', new T3.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const cam0 = new T3.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene0 = new T3.Scene(), mesh0 = new T3.Mesh(FSQ, null); mesh0.frustumCulled = false; scene0.add(mesh0); scene0.matrixAutoUpdate = false;
export const FSV = 'precision highp float; in vec3 position; out vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
export function pass(fs, uniforms = {}, o = {}) {
  return new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, vertexShader: FSV, fragmentShader: HEAD + (o.common ? FCOM.slice(HEAD.length) : '') + 'in vec2 vUv;\n' + fs, uniforms: o.common ? Object.assign({}, G, uniforms) : uniforms, depthTest: false, depthWrite: false, blending: o.blending == null ? T3.NoBlending : o.blending, transparent: o.blending != null, defines: o.defines || {} });
}
// збірка шейдерів заздалегідь і паралельно (KHR_parallel_shader_compile), щоб перший кадр не «висів» кілька секунд
export function collectMats(o, out = new Set(), seen = new Set(), d = 0) { if (!o || typeof o !== 'object' || seen.has(o) || d > 5) return out; seen.add(o); if (o.isMaterial) { out.add(o); return out; } if (o.isTexture || o.isBufferGeometry || o.isWebGLRenderer || ArrayBuffer.isView(o) || o instanceof Node) return out; if (o.isObject3D) { o.traverse(q => { if (q.material) out.add(q.material); }); return out; } for (const k of Array.isArray(o) ? o : Object.values(o)) if (k && typeof k === 'object') collectMats(k, out, seen, d + 1); return out; }
export async function warm(renderer, mats) { const s = new T3.Scene(), g = mesh0.geometry; for (const m of mats) { const q = new T3.Mesh(g, m); q.frustumCulled = false; s.add(q); } await renderer.compileAsync(s, cam0);
  // перше звернення до зібраного шейдера ще змушує драйвер дочекатись і перелічити його змінні (десятки мс на кожен): робимо це тут, з перервами, а не в першому кадрі, де він знадобиться
  let t = performance.now(); for (const m of mats) { const p = renderer.properties.get(m).currentProgram; if (p) p.getUniforms(); if (performance.now() - t > 8) { await new Promise(r => setTimeout(r, 0)); t = performance.now(); } } }
// дочекатись, поки відеокарта виконає все надіслане (сторінка тим часом не стоїть). Саме запит, а не fenceSync: на той Chrome відповідає аж за 0,2 с, навіть коли роботи нема
export async function settle(renderer, tries = 400) { const gl = renderer.getContext(), q = gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED, q); gl.endQuery(gl.ANY_SAMPLES_PASSED); gl.flush(); for (let k = 0; k < tries; k++) { await new Promise(r => setTimeout(r, 3)); if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break; } gl.deleteQuery(q); }
export function draw(renderer, material, target) { mesh0.material = material; renderer.setRenderTarget(target || null); renderer.render(scene0, cam0); }
export const rt = (w, h, o = {}) => new T3.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), Object.assign({ type: T3.HalfFloatType, format: T3.RGBAFormat, minFilter: T3.LinearFilter, magFilter: T3.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false }, o));
