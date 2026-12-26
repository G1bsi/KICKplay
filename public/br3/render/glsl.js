/* ══════════════════════════════════════════════════════════════
   render/glsl.js — спільні шматки шейдерів br3 (GLSL ES 3.00), спільні uniform-и G, фабрики матеріалів mat() і castMat().
   Основа — render/glsl.js гонки; світло своє: сонце 32° над обрієм, карта тіней острова + два рухомі квадрати, видимість неба зверху (uTop), запечене світло кімнат (uLgt).
   Одиниця світла: 1 = біла горизонтальна поверхня на сонці. Усе лінійне, тонова крива — лише в кінці (render/post.js; на телефоні — в outc).
   Кожен фрагментний шейдер закінчується: o = outc(fog(c, P));      Як писати частину сцени — scratchpad/br3/ENGINE.md
   ══════════════════════════════════════════════════════════════ */
import { LIGHT_GLSL } from '../build/lightgrid.js';
const T3 = window.THREE;

export const SUN = new T3.Vector3(-0.7685, 0.5299, 0.3584).normalize();                    // напрямок НА сонце (SPEC 7), сталий для всієї гри
export const LIGHT = { sun: [1.00 * .83 / .5299, .86 * .83 / .5299, .66 * .83 / .5299], sky: [.62 * .17, .78 * .17, 1.00 * .17], bounce: [.34 * .68, .31 * .68, .21 * .68], room: .03 };   // сонце — на поверхню, повернуту до нього; небо — на горизонтальну
const v3 = a => new T3.Vector3(...a), V4 = (...a) => ({ value: new T3.Vector4(...a) });
export const G = {
  uTime: { value: 0 }, uEye: { value: new T3.Vector3() }, uSunDir: { value: SUN.clone() }, uSunCol: { value: v3(LIGHT.sun) }, uBnc: { value: v3(LIGHT.bounce) }, uSH: { value: Array.from({ length: 9 }, () => new T3.Vector3()) },
  uSky: { value: null }, uSkyP: V4(5, .02, 90, 1.6), uSkyR: V4(0, .5, 1, 1), uSkyG: { value: new T3.Vector3(1, 1, 1) },     // картинка неба: межа, A, M, степінь; азимут сонця, u сонця; множник кольору
  uFog: V4(.00035, .0, 1, .20), uFogC: { value: new T3.Vector3(.4, .43, .46) },                                            // густина 1/м, спад із висотою, сила (0 на екрані карти), сяйво навколо сонця
  uSS: { value: null }, uSSM: V4(), uSSD: V4(1, 1 / 4096, 0, 0),                                                            // нерухома тінь острова (коса проєкція вздовж сонця): (x0, z0, 1/розмір, 1/розмір), (y верх, тексель, —, —)
  uDS: { value: null }, uDSM: { value: [new T3.Vector4(), new T3.Vector4()] }, uDSD: { value: [new T3.Vector4(), new T3.Vector4()] }, uDSOn: { value: 0 },   // два рухомі квадрати в одному атласі
  uNS: { value: null }, uNSM: V4(), uNSD: V4(1, 1, 1, 0),                                                                    // власна тінь рук і зброї (1024, квадрат 1,6 м); .w — чи є
  uTop: { value: null }, uHgt: { value: null }, uHgtL: { value: null },                                                      // світло надворі (3D: 4 висоти): R небо, GB з якого боку воно відкрите, A сонячна земля поруч; рельєф 513×513 точний і згладжений
  uLgt: { value: null }, uLgtT: { value: null }, uHMap: { value: null }, uRoomS: { value: v3(LIGHT.sky) }, uRoomB: { value: v3([LIGHT.sun[0] * .5299 * .952, LIGHT.sun[1] * .5299 * 1.014, LIGHT.sun[2] * .5299 * 1.128]) }, uRoomK: V4(.67, .40, .45, .68), uYard: { value: 1 },   // світло кімнат (build/lightgrid.js) і карта «який будинок тут»; uRoomB — відбите сонце, майже біле: до його тепла око в кімнаті звикає, зі справжнім (.88 .71 .45) усі кімнати жовті; uRoomK — рівень, стиснення, найтемніша грань, сила напрямку (roomLit); uYard — у скільки разів світліша тінь надворі, коли дивимося з кімнати (stage.js)
  uFlash: { value: Array.from({ length: 4 }, () => new T3.Vector4()) }, uFlashC: { value: new T3.Vector3(1, .64, .34) },     // спалахи пострілів: x, y, z, сила = освітленість на 1 м (заповнює fx.js; 0 — немає)
  uAir: V4(.0009, .02, .55, 1),                                                                                            // промені світла: густина пилу надворі й у будинку (1/м), витягнутість уперед, сила
  uZone: V4(0, 0, 1e4, 0), uRoofCut: V4(-1, 9, 0, 0), uWind: V4(1, .35, 1, 0),                                              // стіна зони; розріз даху; вітер: напрям x, z, сила, —
  uBake: { value: 0 },                                                                                                      // 1 — саме зараз острів малюється з боку неба (видимість неба), 0 — усе інше: листя може стати прозорішим
  uNP: { value: new T3.Matrix4() },                                                                                         // проєкція власних рук і зброї (62°), ставить stage.js
  uEvT: { value: null }, uLV: V4(0, 0, 0, .76), uLK: V4(.40, 2.0, .50, .7), uEnvS: { value: null }, uEnvL: { value: 6 }, uExpo: V4(1, 1, 1, 0), uRaw: { value: 0 }, uPxR: { value: new T3.Vector2(.0015, 0) }, uCurve: V4(.19, 1.6, 1.7, .40), uGrade: V4(.86, .03, 0, 0),
};

/* малий екран телефона — спокійна картинка (#define CALM; CK(звичайно, спокійно) у шейдерах); планшет лишається з докладною. ?calm=1|0 — перевірка */
// телефон: колір одразу екранний (без HDR-кадру й кінцевої обробки), одна вибірка тіні. Вмикати до першого матеріалу
export const LITE = { on: false, calm: false }; export const setLite = v => { LITE.on = !!v; const q = typeof location === 'object' && /[?&]calm=([01])/.exec(location.search), s = typeof screen === 'object' ? Math.min(screen.width, screen.height) : 0; LITE.calm = LITE.on && (q ? q[1] === '1' : s > 0 && s < 700); };
export const HEAD = `precision highp float; precision highp int; precision highp sampler2D; precision highp samplerCube; precision highp sampler2DShadow; precision highp sampler2DArray; precision highp sampler3D; precision highp usampler2D;
#define PI 3.14159265359
#define sat(x) clamp(x, 0.0, 1.0)
`;
const HGT = `uniform sampler2D uHgt;
// висота рельєфу: ті самі трикутники, що малюються й у колізіях (W.hAt)
float hgt(vec2 p) { vec2 q = clamp(p * .512, vec2(0), vec2(511.999)); ivec2 i = ivec2(q); vec2 f = q - vec2(i); float a = texelFetch(uHgt, i, 0).r, d = texelFetch(uHgt, i + 1, 0).r; if (f.x >= f.y) { float b = texelFetch(uHgt, i + ivec2(1, 0), 0).r; return a + (b - a) * f.x + (d - b) * f.y; } float c = texelFetch(uHgt, i + ivec2(0, 1), 0).r; return a + (d - c) * f.x + (c - a) * f.y; }
vec3 hgtN(vec2 p) { vec2 q = clamp(p * .512, vec2(0), vec2(511.999)); ivec2 i = ivec2(q); vec2 f = q - vec2(i); float a = texelFetch(uHgt, i, 0).r, b = texelFetch(uHgt, i + ivec2(1, 0), 0).r, c = texelFetch(uHgt, i + ivec2(0, 1), 0).r, d = texelFetch(uHgt, i + 1, 0).r; return normalize(vec3(-mix(b - a, d - c, f.y) * .512, 1., -mix(c - a, d - b, f.x) * .512)); }
`;
/* Місце на екрані — лише projectionMatrix * (viewMatrix * vec4(P, 1.)), саме з дужками: без них матриці множаться між собою, і за сотні метрів від нуля карти глибина помиляється на 5–15 мм — таблички, рами, плити б'ються зі стіною. */
export const VCOM = HEAD + `
uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uTime; uniform vec3 uEye; uniform vec4 uWind;
` + HGT + `
// місцеве → світ для речі в точці a.xyz, повернутої на a.w (SPEC 9.1), і поворот нормалі
vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
vec3 place(vec3 p, vec4 a, float k) { return rotY(p * k, a.w) + a.xyz; }
// вітер: пориви, що йдуть полем; amp — розмах у метрах для цієї вершини, ph — своя фаза
vec3 sway(vec3 P, float amp, float ph) { float g = sin(dot(P.xz, uWind.xy) * .11 - uTime * 1.3) * .5 + .5, q = sin(uTime * 2.3 + ph * 6.2831 + dot(P.xz, vec2(.31, .23))) * .6 + sin(uTime * 5.1 + ph * 17.) * .25; return vec3(uWind.x, 0., uWind.y) * (amp * uWind.z * (.35 + .65 * g) * (.6 + q)); }
float vhash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;
// тонова крива br3: середній сірий .18 → uCurve.w, нахил на один ступінь експозиції uCurve.x, м'які п'ятка (y) й коліно (z); uGrade: насиченість, рівень чорного
export const TONE = `
const mat3 AI = mat3(.842479062, .0423282423, .0423756549, .0784336, .878468636, .0784336, .0792237451, .0791661275, .879142974), AX = mat3(1.19687901, -.0528968518, -.0529716355, -.0980208811, 1.15190313, -.0980434501, -.0990297441, -.0989611768, 1.15107367);
vec3 curve(vec3 v) { vec3 x = log2(max(v, 1e-6) / .18) * uCurve.x; float a = uCurve.w, b = 1. - a; vec3 t = x / pow(1. + pow(max(-x, 0.) / a, vec3(uCurve.y)), vec3(1. / uCurve.y)), h = x / pow(1. + pow(max(x, 0.) / b, vec3(uCurve.z)), vec3(1. / uCurve.z)); return a + mix(t, h, step(0., x)); }
vec3 tone(vec3 c) { c = curve(max(AI * c, 0.)); float l = dot(c, vec3(.2126, .7152, .0722)); c = AX * (l + (c - l) * uGrade.x); return uGrade.y + (1. - uGrade.y) * clamp(c, 0., 1.); }
`;

/* ── світло, спільне для вершинного й фрагментного шейдерів (без похідних і gl_FragCoord) ── */
const ROOM = /lightIn\(LBox b, vec3 P, vec3 Ng/.test(LIGHT_GLSL) ? 'lightIn(b, P, Ng, N)' : 'lightIn(b, P, N)';
const LCOM = `
uniform vec4 uAir, uRoomK; uniform float uYard; uniform vec3 uSunDir, uSunCol, uBnc, uRoomS, uRoomB; uniform vec3 uSH[9]; uniform vec4 uFog; uniform vec3 uFogC; uniform samplerCube uEnvS; uniform float uEnvL;
uniform sampler2DShadow uSS; uniform vec4 uSSM, uSSD; uniform sampler2DShadow uDS; uniform vec4 uDSM[2], uDSD[2]; uniform float uDSOn;
uniform sampler3D uTop; uniform sampler2D uHgtL; uniform usampler2D uHMap; uniform vec4 uFlash[4]; uniform vec3 uFlashC;
` + LIGHT_GLSL + `
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
vec3 shIrr(vec3 n) { return max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[6] * (3. * n.z * n.z - 1.) + uSH[7] * n.x * n.z + uSH[8] * (n.x * n.x - n.y * n.y), vec3(0)); }
float hgtL(vec2 p) { return textureLod(uHgtL, (p * .512 + .5) / 513., 0.).r; }                    // висота землі одним згладженим читанням (±5 см): для світла й туману
// ── серпанок ──
vec3 fogCol(vec3 v) { vec3 h = normalize(vec3(v.x, max(v.y, 0.) * .6 + .035, v.z)); float m = max(dot(v, uSunDir), 0.); return mix(uFogC, textureLod(uEnvS, h, 4.2).rgb, .6) + uSunCol * uFog.w * (.16 * pow(m, 5.) + .22 * pow(m, 32.)); }
float fogAmt(vec3 P) { return (1. - exp(-uFog.x * distance(P, cameraPosition))) * uFog.z; }
/* Коса проєкція вздовж сонця: X = x − y·Sx/Sy, Z = z − y·Sz/Sy; глибина = висота. Тексель карти лежить на землі квадратом і не «пливе», коли камера рухається. */
vec3 shX(vec3 P) { float y = P.y / uSunDir.y; return vec3(P.x - uSunDir.x * y, P.z - uSunDir.z * y, P.y); }
// чи світить сонце в точці простору (одна вибірка, без нормалі): для диму, пилу, вершин. Саме texture(), не textureLod(): у вершинному шейдері D3D інакше не збирається
float sunV(vec3 P) { vec3 q = shX(P); if (uDSOn > .5) for (int i = 0; i < 2; i++) { vec2 c = (q.xy - uDSM[i].xy) * uDSM[i].zw, e = min(c, 1. - c); if (min(e.x, e.y) < .004) continue; return texture(uDS, vec3(c.x * .5 + float(i) * .5, c.y, (uDSD[i].x - q.z - .06) * uDSD[i].z)); }
  vec2 c = (q.xy - uSSM.xy) * uSSM.zw; return c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. ? 1. : texture(uSS, vec3(c, (uSSD.x - q.z - .25) * uSSD.z)); }
// ── розсіяне світло ──
int houseAt(vec2 p) { ivec2 i = ivec2(p); return i.x < 0 || i.y < 0 || i.x > 999 || i.y > 999 ? 0 : int(texelFetch(uHMap, i, 0).r); }   // номер будинку + 1, 0 — надворі
/* topAt — світло надворі біля точки P: x — яку частку неба видно в бік N (стіни, крони, ґанки), y — сонячна частка землі поруч. Чотири висоти над землею в одній 3D-текстурі, одне читання */
vec2 topAt(vec3 P, vec3 N) { float h = max(P.y - hgtL(P.xz), 0.), l = clamp((log2(1. + h * .8) - .31) / 1.13, 0., 3.); vec4 t = textureLod(uTop, vec3((P.xz + N.xz) * .001, (l + .5) * .25), 0.); float v = mix(pow(t.r, 1.25), t.r, N.y * N.y) + dot(t.gb * 2. - 1.0039, N.xz); return vec2(clamp(v, .02, 1.), t.a); }
/* ambX — усе, крім прямого сонця, для поверхні з нормаллю N (Ng — нормаль грані): rgb — світло (множити на альбедо), a — видимість неба 0…1. Надворі: небо + відбите сонячною землею; у будинку — запечена решітка кімнат. ambO — лише надворі, дешевше (листя, трава) */
/* bnc — світло, відбите від землі: стіна й боєць у тіні світяться від сонячної землі ПЕРЕД ними (тому місце виміру відсунуте за нормаллю на 2,6 м), а не від тієї, на якій стоять; затінена земля теж трохи віддає небо */
vec3 bnc(vec3 P, vec3 N, float sky) { float h = max(P.y - hgtL(P.xz), 0.), l = clamp((log2(1. + h * .8) - .31) / 1.13, 0., 3.); return uBnc * ((textureLod(uTop, vec3((P.xz + N.xz * 2.6) * .001, (l + .5) * .25), 0.).a * .88 + .12 * sky) * (.5 - .5 * N.y)); }
vec4 ambO(vec3 P, vec3 N) { vec2 t = topAt(P, N); vec3 c = shIrr(N) * t.x + uSunCol * vec3(.013, .015, .008) * (1. - t.x); if (N.y < .95) c += bnc(P, N, t.x); return vec4(c * uYard, t.x); }
/* roomLit — кімната такою, як її бачить людина, що стоїть у ній: у справжніх числах глибина кімнати в 30 разів темніша за двір, і камера мусила б «звикати» — тоді вікно біліло б. Тож експозиція в домі стала й майже така, як надворі (post.js, LOOK.room),
   а стиснуте саме світло: L^.4 — темні кути підняті всемеро, місця біля вікна вдвічі, колір лишається з решітки. Напрямок (l.z) стискаємо окремо, інакше стіна довкола вікна була б чорна.
   Верх (підлога, столи, речі на них, дим) дістає в 1.75 раза більше за стіни; біля воріт світло впирається в стелю (i²·1.8), інакше підлога в тіні була б ясніша за сонячну пляму. FILLK — тканина бійців і чорна зброя відбивають утричі менше за шпалери, тож їх піднято: видно, хто в кутку */
#ifdef NEARM
#define FILLK 1.5
#elif defined(BODYM)
#define FILLK BODYM
#else
#define FILLK 1.
#endif
vec3 roomLit(vec3 l, float k) { vec3 c = uRoomS * l.x + uRoomB * l.y; float y = lum(c) + 1e-5, i = k * pow(y, uRoomK.y) * (uRoomK.z + (1. - uRoomK.z) * pow(l.z, uRoomK.w)); return c * (uRoomK.x * i / (y * sqrt(1. + i * i * 1.8))); }
vec4 ambX(vec3 P, vec3 Ng, vec3 N) { int h = houseAt(P.xz); if (h == 0) return ambO(P, N); LBox b = lgtBox(h - 1); float w = lgtInside(b, P + Ng * .2); if (w <= 0.) return ambO(P, N); vec3 l = ${ROOM}; vec4 I = vec4(roomLit(l, b.g * FILLK * (1. + .75 * max(N.y, 0.))), l.x * l.z); return w >= .999 ? I : mix(ambO(P, N), I, w); }
vec3 amb(vec3 P, vec3 N) { return ambX(P, N, N).rgb; }
float skyAt(vec3 P, vec3 N) { return ambX(P, N, N).a; }
vec3 bounce(vec3 P, vec3 N) { return bnc(P, N, 0.); }
// спалахи пострілів: світло на поверхню з альбедо 1; гасне за ~6·√w м
vec3 flash(vec3 P, vec3 N) { float s = 0.; for (int i = 0; i < 4; i++) { float w = uFlash[i].w; if (w <= 0.) continue; vec3 d = uFlash[i].xyz - P; float r = dot(d, d), k = sat(1. - r / max(36. * w, 25.)); s += w * k * k * sat(dot(N, d) * inversesqrt(r + 1e-4) * .8 + .2) / (r + .05); } return s * uFlashC; }
vec3 flashV(vec3 P) { float s = 0.; for (int i = 0; i < 4; i++) { float w = uFlash[i].w; if (w <= 0.) continue; vec3 d = uFlash[i].xyz - P; float r = dot(d, d), k = sat(1. - r / max(36. * w, 25.)); s += w * k * k * .4 / (r + .05); } return s * uFlashC; }   // для диму: без нормалі
/* для fx.js: колір у стиснутий кадр post.lin. Змішування: One, OneMinusSrcAlpha. fxc — дим, пил, краплі (a — непрозорість); fxg — світіння (додається й ніколи не вибиває кадр) */
vec4 fxc(vec3 c, float a) { return vec4(c / (1. + max(c.r, max(c.g, c.b))) * a, a); }
vec4 fxg(vec3 c) { float m = max(c.r, max(c.g, c.b)); return vec4(c / (1. + m), m / (1. + m)); }
`;
export const VLIT = LCOM;

export const FCOM = HEAD + `
uniform vec3 cameraPosition, uEye; uniform float uTime; uniform sampler2D uSky; uniform vec4 uSkyP, uSkyR; uniform vec3 uSkyG; uniform sampler2DShadow uNS; uniform vec4 uNSM, uNSD;
uniform vec4 uZone, uRoofCut; uniform float uRaw; uniform vec2 uPxR; uniform vec4 uCurve, uGrade;
float gSun = 1.;   // яка частка світла цієї точки — пряме сонце: туди контактна тінь (SSAO) не лягає. Заповнюють lit()/leaf(), забирає outc() в альфу
` + HGT + TONE + LCOM + `
#ifdef LITE
uniform vec4 uExpo, uLV, uLK; float expo() { return uExpo.x; }
vec4 outc(vec3 c) { c = clamp(c, vec3(0), vec3(900.)); if (uRaw > .5) return vec4(c, 1.); vec2 v = gl_FragCoord.xy * uLV.xy - 1.; float e = (v.x * v.x + v.y * v.y * uLV.w) * uLV.w; c *= uExpo.x * (1. - uLV.z * e * (.35 + .65 * e)); float l = log2(lum(c) + 1e-4) + 2.474; return vec4(tone(c * exp2(uLK.z * max(-l - uLK.w, 0.) - uLK.x * max(l - uLK.y, 0.))), 1.); }   // те саме, що місцева експозиція на ПК (post.js), лише на кожен піксель: темні місця світлішають, пересвіт притлумлюється
#else
uniform sampler2D uEvT; float expo() { return exp2(texelFetch(uEvT, ivec2(0), 0).r); }   // множник експозиції цього кадру: те, що світиться саме (марка прицілу), ділити на нього — і яскравість на екрані стала
#define uExpo vec4(expo())
vec4 outc(vec3 c) { c = clamp(c, vec3(0), vec3(900.)); return vec4(c / (1. + max(c.r, max(c.g, c.b)) * (1. - uRaw)), gSun); }
#define MOVER(o) o.a = o.a * .98 + 4.;   /* цей піксель їде сам, без камери (боєць, купол, гільза): steady.js шукає його попереднє місце за V.rows. Ціла частина альфи — скільки з чотирьох проб такі, дробова — частка сонця: sunOf() */
float sunOf(float a) { return a > 1.02 ? fract(a) : sat(a); }
#endif
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec3 srgb(vec3 c) { return c * (c * (c * .305306011 + .682171111) + .012522878); }   // колір із текстури (sRGB) → лінійний
vec3 rotIn(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z); }   // світ → місцеве речі, повернутої на a
// нормаль із карти без дотичних у вершинах: n — з текстури (−1…1), uv — ті самі координати, що у вибірці
vec3 bump(vec3 N, vec3 P, vec2 uv, vec2 n) { vec3 a = dFdx(P), b = dFdy(P); vec2 s = dFdx(uv), t = dFdy(uv); vec3 q = cross(b, N), r = cross(N, a), T = q * s.x + r * t.x, B = q * s.y + r * t.y; float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); return normalize(N + (T * n.x + B * n.y) * k); }
// ── небо ──
vec3 skyDecode(vec3 c) { return (exp2(c * log2(1. + uSkyP.z / uSkyP.y)) - 1.) * uSkyP.y; }
vec2 skyUV(vec3 d) { float el = degrees(asin(clamp(d.y, -1., 1.))); float v = 1. - pow(max((uSkyP.x + el) / (90. + uSkyP.x), 0.), 1. / uSkyP.w); return vec2((atan(d.x, d.z) - uSkyR.x) / (2. * PI) + uSkyR.y, v); }
vec3 skyCol(vec3 d) { d.y = max(d.y, -.07); return skyDecode(textureLod(uSky, skyUV(d), 0.).rgb) * uSkyG * 1.35 + vec3(.025, .0265, .028); }   // друга частина — серпнева імла: без неї зеніт навпроти сонця надто синій
vec3 fog(vec3 c, vec3 P) { float a = fogAmt(P); gSun = mix(gSun, 1., a); return mix(c, fogCol(normalize(P - cameraPosition)), a); }
// ── сонце ── нахил поверхні N дає точну поправку глибини в кожній вибірці — ні «вугрів», ні відриву тіні від предмета
/* Проби лежать спіраллю; на кожен піксель вона повернута по-своєму і щокадру інакше (uPxR.y — фаза, ставить steady.js): вісім кадрів докупи дають рівний м'який край. Телефон кадрів не складає — там кут сталий, без зерна */
const vec2 SP[24] = vec2[24](vec2(.144, .000), vec2(-.184, .169), vec2(.028, -.322), vec2(.232, .303), vec2(-.426, -.075), vec2(.404, -.257), vec2(-.135, .503), vec2(-.258, -.496), vec2(.559, .204), vec2(-.582, .240), vec2(.280, -.599), vec2(.207, .660), vec2(-.624, -.362), vec2(.733, -.161), vec2(-.447, .636), vec2(-.103, -.797), vec2(.634, .534), vec2(-.853, .035), vec2(.622, -.619), vec2(-.042, .900), vec2(-.592, -.710), vec2(.938, .126), vec2(-.795, .553), vec2(.217, -.965)), SQ[8] = vec2[8](vec2(.000, .000), vec2(-.275, .252), vec2(.046, -.525), vec2(.393, .512), vec2(-.734, -.130), vec2(.703, -.447), vec2(-.237, .882), vec2(-.454, -.875));
float grain() { return fract(ign(gl_FragCoord.xy) + uPxR.y * .375); }   // у пікселя за вісім кадрів — вісім рівномірно розкладених чисел
mat2 turn() {
#ifdef LITE
  return mat2(.765, .644, -.644, .765);
#else
  float a = grain() * 6.2831, s = sin(a), c = cos(a); return mat2(c, s, -s, c);
#endif
}
/* слід одного пікселя на карті тіні, метри (uPxR.x — кут пікселя, ставить stage.js): поперек погляду — кут · відстань, уздовж — ще й у 1/|cos| разів довший. Проби розкладаються на весь слід, тож далека тінь паркану чи крони зливається в рівний тон, а не мерехтить.
   Корінь з J·Jᵀ — завжди «додатна» матриця: еліпс складається з колом півтіні й ніколи не згортається */
mat2 foot(vec3 P, vec3 N) { vec3 D = P - cameraPosition; float d = length(D), c = dot(D, N) / max(d, 1e-4); vec3 a = cross(D, N); float l = length(a); a *= d * uPxR.x / max(l, 1e-4); vec3 b = cross(a, N) / max(abs(c), .05); vec2 e = shX(a).xy, f = shX(b).xy; float s = abs(e.x * f.y - e.y * f.x), xy = e.x * e.y + f.x * f.y; vec2 q = vec2(e.x * e.x + f.x * f.x, e.y * e.y + f.y * f.y); return mat2(q.x + s, xy, xy, q.y + s) / sqrt(q.x + q.y + 2. * s + 1e-9); }
const vec2 PK[8] = vec2[8](vec2(-.326, -.406), vec2(-.840, -.074), vec2(-.696, .457), vec2(-.203, .621), vec2(.962, -.195), vec2(.473, -.480), vec2(.519, .767), vec2(.185, -.893));
const vec2 SL[4] = vec2[4](vec2(-.72, -.27), vec2(.27, -.72), vec2(.72, .27), vec2(-.27, .72));
vec2 shK(vec3 N) { return -uSunDir.y * N.xz / max(dot(N, uSunDir), .12); }                       // як висота поверхні змінюється на метр карти
float shStatic(vec3 P, vec3 N) {
  vec3 q = shX(P + N * .10); vec2 k = clamp(shK(N), -3., 3.), c = (q.xy - uSSM.xy) * uSSM.zw; if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1.) return 1.; float z = (uSSD.x - q.z - .10) * uSSD.z; vec2 kz = k * uSSD.z / uSSM.zw;
#ifdef LITE
  return textureLod(uSS, vec3(c, z - (abs(kz.x) + abs(kz.y)) * uSSD.y * .6), 0.);
#endif
  // гладкий фільтр 5×5 дев'ятьма вибірками (кожна вже змішана 2×2): без зерна, край завширшки ~0,6 м
  float px = uSSD.y; vec2 t = c / px, b = floor(t + .5); float s = t.x + .5 - b.x, r = t.y + .5 - b.y; b = (b - .5) * px;
  vec3 uw = vec3(4. - 3. * s, 7., 1. + 3. * s), vw = vec3(4. - 3. * r, 7., 1. + 3. * r), u = vec3((3. - 2. * s) / uw.x - 2., (3. + s) / uw.y, s / uw.z + 2.) * px, v = vec3((3. - 2. * r) / vw.x - 2., (3. + r) / vw.y, r / vw.z + 2.) * px; float a = 0.;
  for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) { vec2 e = b + vec2(u[i], v[j]); a += uw[i] * vw[j] * textureLod(uSS, vec3(e, z - dot(e - c, kz)), 0.); } return a / 144.;
}
#ifndef LITE
float shSq(int i, vec2 c, vec3 q, vec2 k, vec3 P, vec3 N) {   // тінь з одного рухомого квадрата, c — місце в ньому 0…1
    float z = (uDSD[i].x - q.z - uDSD[i].w) * uDSD[i].z, x = float(i) * .5; vec2 kz = k * uDSD[i].z / uDSM[i].zw;
    float g = uDSM[i].z, v = 0., Rn = uDSD[i].y * 1.5, R = max(Rn, .035 * g); mat2 T = turn(), M = foot(P, N) * (g * .75), K;
#ifndef SOFT0
    /* сонце — не точка: край тіні тим м'якший, чим вище над землею те, що її кидає (паркан — різка, гілка дуба — розмита). Проба: вісім місць (перше — сама точка, щоб тінь травинки чи дроту не губилась), у кожному — чи затінює щось вище за 0, 1,5 і 5 м; з цього ширина півтіні */
    float m0 = 0., m1 = 0.; K = (mat2(max(Rn, .12 * g)) + M) * T; for (int j = 0; j < 8; j++) { vec2 o = K * SQ[j], t = clamp(c + o, .002, .998); float zz = z - dot(o, kz); vec2 u = vec2(t.x * .5 + x, t.y);
      float b = 1. - textureLod(uDS, vec3(u, zz), 0.); if (b > 0.) { m0 += b; m1 += b * (.6 + 2.6 * (1. - textureLod(uDS, vec3(u, zz - 1.5 * uDSD[i].z), 0.)) + 6. * (1. - textureLod(uDS, vec3(u, zz - 5. * uDSD[i].z), 0.))); } }
    if (m0 <= 0.) return 1.; if (m0 >= 7.999) return 0.; K = (mat2(clamp(m1 / m0 * .012 * g, Rn, max(Rn, .12 * g))) + M) * T;
    for (int j = 0; j < 24; j++) { vec2 o = K * SP[j], t = clamp(c + o, .002, .998); v += textureLod(uDS, vec3(t.x * .5 + x, t.y, z - dot(t - c, kz)), 0.); } return v / 24.; }
#else
    K = (mat2(R) + M) * T; for (int j = 0; j < 8; j++) { vec2 o = K * PK[j], t = clamp(c + o, .002, .998); v += textureLod(uDS, vec3(t.x * .5 + x, t.y, z - dot(t - c, kz)), 0.); } return v / 8.; }
#endif
#endif
float shDyn(vec3 P, vec3 N, float up, out float w) {          // w — наскільки точка в межах рухомих квадратів (решту дає карта острова); up — на скільки метрів угору відсунути від власної тіні
  w = 0.; if (uDSOn < .5) return 1.; vec3 q = shX(P + N * .012); q.z += up; vec2 k = clamp(shK(N), -4., 4.); float s0 = 1., a = 0.;
  for (int i = 0; i < 2; i++) { vec2 c = (q.xy - uDSM[i].xy) * uDSM[i].zw, e = min(c, 1. - c); float m = min(e.x, e.y); if (m < .004) continue;
#ifdef LITE
    w = smoothstep(.004, .12, m);
    float z = (uDSD[i].x - q.z - uDSD[i].w) * uDSD[i].z, x = float(i) * .5; vec2 kz = k * uDSD[i].z / uDSM[i].zw;
    // телефон: чотири проби на слід пікселя (без зерна — його нема чим згладити); де слід довший за пів метра (дорога чи дах під гострим кутом), решту дає плавна карта острова
    { vec3 D = P - cameraPosition; float dd = dot(D, D), ln = dd * uPxR.x / max(abs(dot(D, N)), .05 * sqrt(dd)), s = 0., b = (abs(kz.x) + abs(kz.y) + 1.5 * uDSD[i].z / uDSM[i].z * .5) * uDSD[i].y * .8; w *= 1. - smoothstep(.25, .8, ln); if (w <= 0.) return 1.;
      mat2 K = mat2(uDSD[i].y * .7) + foot(P, N) * (uDSM[i].z * .8); for (int j = 0; j < 4; j++) { vec2 o = K * SL[j], t = clamp(c + o, .002, .998); s += textureLod(uDS, vec3(t.x * .5 + x, t.y, z - b - dot(t - c, kz)), 0.); } return s * .25; }
  }
#else
    // край чіткого квадрата: у смузі близько метра рахуються обидва й перетікають один в одного — інакше на стіні видно рівну косу межу
    float d = shSq(i, c, q, k, P, N); if (i == 0) { a = smoothstep(.004, .07, m); w = 1.; if (a > .999) return d; s0 = d; continue; } w = max(a, smoothstep(.004, .06, m)); return mix(d, s0, a); }
#endif
  return s0;
}
/* sunAt(P, N) — яка частка сонця дійшла до точки, 0…1. N — геометрична нормаль (не з карти нормалей). Близько — лише рухомі квадрати: у них є ВСЕ, тому світло з вікна на підлозі різке */
#ifdef NEARM
float shNear(vec3 P, vec3 N) { if (uNSD.w < .5) return 1.; vec3 q = shX(P + N * .0012); vec2 k = clamp(shK(N), -4., 4.), c = (q.xy - uNSM.xy) * uNSM.zw; if (min(min(c.x, c.y), min(1. - c.x, 1. - c.y)) < .01) return 1.; float z = (uNSD.x - q.z - .0015) * uNSD.z, v = 0.; mat2 T = turn() * (uNSD.y * 2.6); vec2 kz = k * uNSD.z / uNSM.zw;
  for (int j = 0; j < 8; j++) { vec2 o = T * PK[j]; v += textureLod(uNS, vec3(c + o, min(z - dot(o, kz), 1.)), 0.); } return v / 8.; }
float sunAt(vec3 P, vec3 N) { if (dot(N, uSunDir) <= 0.) return 0.; float a = shNear(P, N); if (a <= 0.) return 0.; float w, d = shDyn(P, vec3(0, 1, 0), .42, w); return a * (w > .999 ? d : mix(shStatic(P, vec3(0, 1, 0)), d, w)); }   // руки й зброя: своя дрібна карта × тінь світу далі ніж за 0,8 м (власне тіло не рахується)
#else
float sunAt(vec3 P, vec3 N) { if (dot(N, uSunDir) <= 0.) return 0.; float w, d = shDyn(P, N, 0., w); return w > .999 ? d : mix(shStatic(P, N), d, w); }
#endif
// ── блиск ──
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.; return a2 / (PI * d * d); }
float vis(float nl, float nv, float a) { float a2 = a * a; return .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2) + 1e-4); }
vec3 envBRDF(vec3 f0, float r, float nv) { vec4 q = r * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; vec2 ab = vec2(-1.04, 1.04) * a + q.zw; return f0 * ab.x + ab.y * sat(50. * f0.g); }
vec3 sunSpec(vec3 N, vec3 V, vec3 f0, float r) { vec3 H = normalize(V + uSunDir); float a = max(r * r, .002), nl = max(dot(N, uSunDir), 0.), nv = max(dot(N, V), 1e-3); float vh = max(dot(V, H), 0.); vec3 F = f0 + (1. - f0) * pow(1. - vh, 5.); return F * ggx(max(dot(N, H), 0.), a) * vis(nl, nv, a) * nl * PI; }
vec3 skySpec(vec3 R, float r) { return textureLod(uEnvS, R, r * uEnvL).rgb; }
/* ── готове світло. alb — лінійний колір поверхні; N — нормаль (можна з карти), Ng — геометрична; r — шорсткість 0…1; f0 — відбиття прямо (.04 — не метал); ao — своя щілинна тінь 0…1 ── */
vec3 litX(vec3 alb, vec3 P, vec3 N, vec3 Ng, float r, vec3 f0, float ao) {
  vec3 V = normalize(cameraPosition - P); float nl = max(dot(N, uSunDir), 0.), s = nl > 0. ? sunAt(P, Ng) : 0.; vec4 q = ambX(P, Ng, N); vec3 A = q.rgb * ao, D = uSunCol * (nl * s), F = flash(P, N);
  vec3 c = alb * (D + A + F); float a = lum(D), b = lum(A); gSun = a / (a + b + 1e-4);
#ifndef LITE
  float nv = max(dot(N, V), 1e-3), k = smoothstep(.06, .4, q.a); vec3 R = reflect(-V, N); k *= smoothstep(-.28, .06, R.y); R.y = abs(R.y); c += envBRDF(f0, r, nv) * mix(q.rgb * .55, skySpec(R, r) * q.a, k) * ao; if (s > 0.) c += uSunCol * s * sunSpec(N, V, f0, max(r, .12));   // у кімнаті й знизу річ віддзеркалює не небо, а освітлене довкілля (q.rgb)
#endif
  return c; }
vec3 lit(vec3 alb, vec3 P, vec3 N, float r, float ao) { return litX(alb, P, N, N, r, vec3(.04), ao); }
/* листя й трава: t — скільки світла проходить крізь (0…1), N — вигнута назовні крони */
vec3 leaf(vec3 alb, vec3 P, vec3 N, float t, float ao) { float d = dot(N, uSunDir), s = sunAt(P, d > 0. ? N : -N); vec3 V = normalize(cameraPosition - P); float f = max(d, 0.) * .85 + .15 * sat(d * .5 + .5), b = t * (sat(-d * .6 + .4) * .7 + .9 * pow(sat(dot(-V, uSunDir)), 4.)); gSun = 1.;
  return alb * (uSunCol * s * (f + b * vec3(1.05, 1.15, .55)) + ambO(P, N).rgb * ao + flash(P, N)); }
`;

const NEARV = 'uniform mat4 uNP;\n#define projectionMatrix uNP\n';   // near: true — річ у власних руках: своя проєкція 62° (ствол дивиться туди ж, куди й у світі) і місце в глибині перед усім світом
const head = () => LITE.on ? '#define LITE\n' + (LITE.calm ? '#define CALM\n#define CK(a, b) (b)\n' : '#define CK(a, b) (a)\n') : '';
/* mat({ vs, fs, vsHead, fsHead, uniforms, side, transparent, a2c, near, vlight, … }) — матеріал зі спільними uniform-ами (vlight: true — світло LCOM ще й у вершинному). У вершинному: in vec3 position; …; gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.)); */
export function mat(o) {
  const u = Object.assign({}, G, o.uniforms || {});
  return new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, vertexShader: head() + VCOM + (o.vlight ? VLIT : '') + (o.near ? NEARV : '') + (o.vsHead || '') + o.vs, fragmentShader: head() + (o.near ? '#define NEARM\n' : '') + FCOM + (o.fsHead || '') + o.fs, uniforms: u, side: o.side == null ? T3.FrontSide : o.side, transparent: !!o.transparent,
    depthWrite: o.depthWrite !== false, depthTest: o.depthTest !== false, blending: o.blending == null ? T3.NormalBlending : o.blending, defines: o.defines || {}, polygonOffset: !!o.offset, polygonOffsetFactor: o.offset || 0, polygonOffsetUnits: o.offset || 0, alphaToCoverage: !!o.a2c, ...(o.extra || {}) });
}
/* castMat({ vs, vsHead, uniforms, cut }) — матеріал тіні: той самий вершинний шейдер, що й у mat(); cut — тіло «cut()» для дірок за альфою: 'if (texture(uT, vU).a < .5) discard;' */
export function castMat(o) {
  return new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, vertexShader: head() + '#define CAST\n' + VCOM + (o.vsHead || '') + o.vs, fragmentShader: HEAD + (o.cut ? (o.fsHead || '') + 'void main() { ' + o.cut + ' }' : 'void main() {}'), uniforms: Object.assign({}, G, o.uniforms || {}), side: o.side == null ? T3.DoubleSide : o.side, defines: o.defines || {}, colorWrite: false });
}

/* повноекранний прохід */
const FSQ = new T3.BufferGeometry(); FSQ.setAttribute('position', new T3.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const cam0 = new T3.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene0 = new T3.Scene(), mesh0 = new T3.Mesh(FSQ, null); mesh0.frustumCulled = false; scene0.add(mesh0); scene0.matrixAutoUpdate = false; scene0.matrixWorldAutoUpdate = false; cam0.matrixWorldAutoUpdate = false;
export const FSV = 'precision highp float; in vec3 position; out vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
export function pass(fs, uniforms = {}, o = {}) {
  return new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, vertexShader: FSV, fragmentShader: HEAD + (o.common ? FCOM.slice(HEAD.length) : '') + 'in vec2 vUv;\n' + fs, uniforms: o.common ? Object.assign({}, G, uniforms) : uniforms, depthTest: false, depthWrite: false, blending: o.blending == null ? T3.NoBlending : o.blending, transparent: o.blending != null, defines: o.defines || {} });
}
// збірка шейдерів заздалегідь і паралельно (KHR_parallel_shader_compile)
export function collectMats(o, out = new Set(), seen = new Set(), d = 0) { if (!o || typeof o !== 'object' || seen.has(o) || d > 5) return out; seen.add(o); if (o.isMaterial) { out.add(o); return out; } if (o.isTexture || o.isBufferGeometry || o.isWebGLRenderer || ArrayBuffer.isView(o) || (typeof Node !== 'undefined' && o instanceof Node)) return out; if (o.isObject3D) { o.traverse(q => { if (q.material) out.add(q.material); }); return out; } for (const k of Array.isArray(o) ? o : Object.values(o)) if (k && typeof k === 'object') collectMats(k, out, seen, d + 1); return out; }
export function draw(renderer, material, target, layer = 0) { mesh0.material = material; renderer.setRenderTarget(target || null, layer); renderer.render(scene0, cam0); }
export const rt = (w, h, o = {}) => new T3.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), Object.assign({ type: T3.HalfFloatType, format: T3.RGBAFormat, minFilter: T3.LinearFilter, magFilter: T3.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false }, o));
export const solid = (r, g, b, a = 255) => { const t = new T3.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.minFilter = t.magFilter = T3.LinearFilter; t.needsUpdate = true; return t; };   // заглушка, доки справжньої картинки нема
