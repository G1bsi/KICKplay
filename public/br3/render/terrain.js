/* ══════════════════════════════════════════════════════════════
   render/terrain.js — земля острова 1 × 1 км: сітка, розфарбування, матеріал.
     createTerrain(ctx) → part                 (update сам обирає плитки сітки; cast — та сама земля для тіней)
     groundOf(ctx) → Promise<ground>           спільне для трави (grass.js) й води (water.js): карти «що де лежить», намальовані раз відеокартою
        ground.u      — uniform-и карт;  GROUND — GLSL: soil(), середній колір землі groundCol(p), колір трави grassCol()
        ground.cell   — 250×250 клітинок по 4 м на процесорі: [густота, висота, вид] трави (для відсікання)
   Сітка: дерево плиток (CDLOD). Поруч — точно ті трикутники, що в колізіях (та сама діагональ), далі вдвічі рідші; зайві вершини плавно лягають на рідшу сітку, тож ні щілин, ні стрибків.
   Розфарбування: дороги, поля, двори, будинки, паркани малюються як ВІДСТАНІ до них (2048², ~0,5 м), тому краї різкі зблизька; поперечний профіль дороги, колії, тріщини, стерню рахує шейдер із цих відстаней.
   Три дальності за розміром пікселя на землі: до ~3 см — шари з рельєфом; до ~25 см — лише колір шарів; далі — готова картинка острова (uGF).
   ══════════════════════════════════════════════════════════════ */
import { mat, castMat, pass, draw, rt, solid } from './glsl.js'; import { grab } from './files.js'; import { early } from './early.js';
const T3 = window.THREE, { max, min, floor, ceil, hypot, sqrt, abs, PI, sin, cos, round, atan2 } = Math;
const MAP = 1000, HS = MAP / 512, FAR = 30;
const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const u = v => ({ value: v });

/* ═════════ GLSL: що де лежить ═════════ */
export const GROUND = `
uniform sampler2DArray uGD; uniform sampler2D uGC, uGE, uGF, uGN, uGI, uGT, uGK;   // uGD: 0 — асфальт, ґрунтова, стежка, пшениця · 1 — бетон, ділянка, поле, речі · 2 — латки, тріщини
float ss(float a, float b, float x) { return smoothstep(a, b, x); }
float sq(float x) { return x * x; }
// колір трави: d — суха 0…1, r — своє випадкове 0…1 (лінійний, без світла)
// край смуги пшениці нерівний (на скільки метрів його з'їдено), є полеглі плями — однаково для землі, стебел і полога
float wedge(vec2 p) { vec4 a = textureLod(uGN, p * .0431 + .37, 1.5) - .5, b = textureLod(uGN, p * .19 + .11, 1.5) - .5; return .22 + a.y * 1.15 + b.x * .42; }
float lodge(vec2 p) { vec4 a = textureLod(uGN, p * .0173 + .71, 1.) - .5; return ss(.14, .28, a.y * .85 + a.x * .55); }
vec3 wheatCol(vec2 p) { vec4 a = textureLod(uGN, p * .0117 + .33, 1.) - .5, b = textureLod(uGN, p * .071 + .77, 1.) - .5; return mix(vec3(.355, .262, .116), vec3(.300, .245, .100), ss(-.1, .3, a.x)) * (1. + b.x * .34 + a.w * .30); }
vec3 grassCol(float d, float r) { vec3 g = mix(vec3(.050, .084, .020), vec3(.096, .140, .038), r), y = mix(vec3(.180, .158, .078), vec3(.285, .246, .134), r); return mix(g, y, sat(d * 1.10 - .22 + (r - .5) * .6)); }
// наскільки темніша лука за рівну землю того ж кольору: стебла затіняють одне одного (виміряно на справжній траві)
float grassDim(float cov, float h) { return mix(1., .60, sat(cov) * ss(.03, .44, h)); }
`;
/* soil() — серце розфарбування. Вхід: точка p, висота y, макрокарта E, розмір пікселя ft. Вихід — глобальні g*: ваги шарів gW, сухість, колії, ряди поля… */
const SOIL = `
float gW[8], gDry, gWet, gDust, gCov, gTall, gWheat, gAO, gPat, gSwath, gKind, gEdge, gSlab, gLush, gBare; vec2 gRel; vec4 gFr; vec4 gA, gB, gC, gN, gM;
#define OV(k, w) { float q_ = 1. - (w); gW[0] *= q_; gW[1] *= q_; gW[2] *= q_; gW[3] *= q_; gW[4] *= q_; gW[5] *= q_; gW[6] *= q_; gW[7] *= q_; gW[k] += (w); }
void soil(vec2 p, float y, vec4 E, float ft) {
  vec2 uv = p * .001; vec4 A = textureLod(uGD, vec3(uv, 0), 0.), B = textureLod(uGD, vec3(uv, 1), 0.), C = textureLod(uGC, uv, 0.); float lf = log2(max(ft, .002) * 88.);
  vec2 pr = vec2(p.x * .80 + p.y * .60, p.y * .80 - p.x * .60); vec4 n = textureLod(uGN, p * .345, lf) - .5, m = (textureLod(uGN, p * .0431 + .37, max(lf - 3., 0.)) + textureLod(uGN, pr * .0267 + .11, max(lf - 3.7, 0.)) - 1.) * .76, k = textureLod(uGN, pr * .0863 + vec2(.21, .63), max(lf - 2., 0.)) - .5; gA = A; gB = B; gC = C; gN = n; gM = m;
  for (int i = 0; i < 8; i++) gW[i] = 0.; gW[0] = 1.; gRel = vec2(0); gWet = 0.; gPat = 0.; gSwath = 0.; gKind = 0.; gWheat = 0.; gEdge = 9.; gFr = vec4(1, 0, 0, 0); gSlab = 0.;
  float sl = length(E.zw), hs = C.a * 8.; gDry = sat(E.x + m.x * .75 + k.w * .42 + n.y * .16); gLush = C.z; gDust = .5 + m.x * .8 + n.x * .3;
  // лука — не газон: високі плями 3–6 м, купини ~0,8 м, між ними низьке й голі місця з землею
  float cl = ss(.06, .30, m.y * .85 + k.y * .34 + n.x * .14 + (.5 - E.x) * .30), tu = ss(.04, -.22, k.z + n.x * .20 - m.y * .45); gDry = sat(gDry - tu * .12 + cl * .06); gTall = .12 + m.y * .12 + k.x * .06 + n.x * .05 + cl * (.15 + m.w * .22) + tu * (.14 + .30 * sat(.5 + k.w * 1.5)) * (.55 + .45 * cl);
  gBare = ss(.13, .30, m.w * .75 - m.y * .3 + n.x * .30 + (E.x - .5) * .15) * (1. - tu * .8); OV(3, gBare * ss(.02, .22, k.x * .9 + n.y * .35) * .75)
  // лісова підстилка
  float mF = ss(.26, .60, C.x + m.y * .40 + n.x * .30); OV(1, mF)
  // схили: видно землю
  OV(3, ss(.62, .82, sl + m.x * .30 + k.w * .26 + n.x * .16) * .80)
  // подвір'я: витоптане, але з острівцями трави
  float mY = ss(.36, .74, C.y * .97 + m.z * .92 + k.y * .30 + n.y * .42); OV(3, mY * .97) gTall = mix(gTall, .12, sat(C.y * 1.5)); gDry = mix(gDry, gDry * .8 + .05, C.y);
  // смуга краплі під дахом і бруд під стіною
  float dr = ss(.75, .45, hs + n.x * .25) * ss(-.02, .06, hs); OV(4, dr * .55 * ss(-.15, .15, m.y + n.y * .5))
  // поля: рядки, смуги комбайна, технологічні колії, неорана межа
  float f = B.z; if (f < 2.) { int id = int(texelFetch(uGI, ivec2(uv * vec2(textureSize(uGI, 0))), 0).r * 255. + .5); if (id > 0) { vec4 a = texelFetch(uGT, ivec2(id - 1, 0), 0), b = texelFetch(uGT, ivec2(id - 1, 1), 0); vec2 d = p - a.xy, l = vec2(a.z * d.x + a.w * d.y, a.z * d.y - a.w * d.x); gKind = b.x; gEdge = f; gFr = vec4(l, a.zw);
    float e = f + m.y * 1.1 + n.x * .5; float in1 = ss(.30, -.25, e);
    if (gKind < 2.5) { OV(2, in1)
      float t = abs(abs(mod(l.y + b.y * 9., 18.) - 9.) - .9), tr = ss(.34, .16, t + n.x * .12) * in1; OV(3, tr * .55) gSwath = (sin(l.y * 1.2566 + b.y * 40.) * .7 + sin(l.y * .6283 + 1.7) * .3) * in1; gDust += tr * .3;
      gWheat = A.w < 3. ? ss(.14, -.14, A.w + wedge(p) + n.x * .15) * ss(1.0, 1.3, B.w) : 0.; }
    else if (gKind < 3.5) { gTall = mix(gTall, .13 + m.y * .08, in1); gDry = mix(gDry, sat(.62 + m.x * .4 + .22 * sin(l.y * .9)), in1 * .8); }   // скошена лука
    gTall = mix(gTall, .52 + n.y * .2, ss(-.6, .2, f) * ss(1.9, .8, f)); } }                          // бур'ян на межі
  // городня ділянка: грядки
  if (B.y < 1.) { float a = ss(.16, -.14, B.y + n.x * .4 + m.y * .3); OV(3, a * .92) gDust -= a * .35; gTall = mix(gTall, .35, a); }
  // берег: пісок і галька біля води, темніший і мокрий унизу
  float mS = gLush * ss(.50, .16, y + m.x * .62 + k.y * .30 + n.x * .20); OV(6, mS) gWet = ss(.30, .05, y + n.y * .08 + m.y * .16); gDry = mix(gDry, gDry * .35, gLush * ss(1.6, .5, y)); gTall += gLush * ss(1.2, .4, y) * .35;
  // стежки й лісові дороги: витоптане — найглибше там, де ступає нога або колесо
  if (A.z < 1.2) { float w = A.z + m.y * .22, t = exp(-sq((w + .60) / .34)), a = ss(.34, .66, t + n.x * .55 + n.y * .3 + m.x * .35); OV(3, a * .95) float b = ss(1.1, -.2, A.z); gTall = mix(gTall, .10, b * .85); gDust += .25 * t; gRel.x -= t; }
  // ґрунтова дорога: дві колії, трава посередині, розмитий край, жорства
  if (A.y < 1.6) { float dc = A.y + 2.2, c = dc + m.y * .26 + n.x * .10, rut = exp(-sq((c - .80) / .27)), mid = ss(.50, .24, c + n.y * .26 + m.w * .30) * ss(-.34, -.10, m.x + n.z * .2), ed = ss(1.18, 2.10, c + n.x * .55 + m.z * .85), bare = 1. - max(mid * .92, ed);
    float a = ss(.06, .80, bare + n.y * .34 + n.x * .12); OV(3, a * .97) float g = ss(.10, .34, m.z + n.z * .5 + .10 * ss(.5, 1.6, dc)) * (1. - rut * .8) * ss(2.5, 1.5, c); OV(4, g * .75 * a)
    gRel = vec2(rut, dc); gDust = mix(gDust, .75 + m.x * .5, rut * a); gWet = max(gWet, ss(.24, .40, m.w + n.x * .12 + rut * .12) * rut * a * .8); gTall = mix(gTall, .13 + .08 * n.x, ss(2.6, 1.2, dc)); }
  // асфальт: щебеневе узбіччя, обкришений край, латки, тріщини, пил
  if (A.x < 2.4) { float g = ss(1.30, .15, A.x + n.y * .9 + m.x * 1.1) * ss(-.42, -.12, m.w + n.x * .3 + .25); OV(4, g * .9) gTall = mix(gTall, .15, ss(2.2, .3, A.x));
    float e = A.x + n.x * .26 + m.w * .40 + n.z * .30, q = ss(.03 + ft, -.03 - ft, e); OV(5, q) gEdge = min(gEdge, 9.); gDust = mix(gDust, .24 + .72 * ss(-1.1, .1, A.x + m.x * 1.6) + m.y * .55 + .5 * ss(2., -2., A.y), q); if (q > .5) gWet = 0.; }
  // бетон: плити
  if (B.x < .8) { float q = ss(.02 + ft, -.02 - ft, B.x + n.z * .10 + n.x * .05); int id = int(texelFetch(uGI, ivec2(uv * vec2(textureSize(uGI, 0))), 0).g * 255. + .5); vec4 a = texelFetch(uGT, ivec2(max(id - 1, 0), 2), 0); vec2 d = p - a.xy, l = vec2(a.z * d.x + a.w * d.y, a.z * d.y - a.w * d.x); gFr = vec4(l, a.zw); OV(7, q) gSlab = q;
    vec2 j = abs(fract(l / vec2(3., 3.) + .5) - .5) * 3.; float jt = min(j.x, j.y), k = ss(.035 + ft * .5, .008, jt - n.x * .03) * q; OV(0, k * ss(.0, .25, m.y + n.y * .6 + .1)) OV(3, k * .85) gWet = max(gWet * (1. - q), k); }
  gCov = max(gW[0] - .05, 0.) * 1.05 * (1. - .82 * gBare) * mix(.68, 1., max(tu, cl)) + gW[1] * .16 + gW[6] * .10 * gLush + gW[3] * .10 * ss(.05, .30, m.y + n.y * .5) * (1. - gRel.x); gAO = ss(-.05, .34, B.w + n.x * .10); float ft1 = ss(1.05, .14, B.w) * ss(-.40, -.04, m.z + k.y * .5); gTall += .46 * ft1 * (1. - ss(.3, .8, C.y) * .45) + .20 * ss(2.2, .6, hs) * ss(.0, .3, m.y);   // біля парканів, стін і стовбурів ніхто не косить
  gCov = max(gCov, ft1 * .85 * (1. - gW[5]) * (1. - gW[7]) * ss(.2, .7, min(A.x, min(A.y, A.z))));
}
// поправка кольору шару k (множник) — однакова зблизька й на картинці острова
vec3 tint(int k, vec3 c, float y) {
  if (k == 0) return c * mix(vec3(.44, .60, .37), vec3(.92, .88, .76), gDry) * (1. + gM.z * .30);
  if (k == 1) return mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .66) * mix(vec3(.92, .96, .96), vec3(.70, .88, .74), sat(.5 + gM.x)) * (1. + gM.z * .35);
  if (k == 2) return c * (1. + gSwath * .11 + gM.z * .22) * mix(vec3(.88, .86, .74), vec3(1.06, .98, .78), gDry);
  if (k == 3) return c * mix(vec3(.62, .60, .58), vec3(1.10, 1.08, 1.05), sat(gDust)) * mix(vec3(1), vec3(.52, .50, .48), gWet);
  if (k == 4) return c * mix(vec3(.84, .82, .78), vec3(1.04, 1.02, .98), sat(gDust + .2)) * mix(vec3(1), vec3(.55), gWet);
  if (k == 5) { float dc = 3.4 + gA.x, tr = exp(-sq((dc - .92) / .34)) + exp(-sq((dc - 2.45) / .34)); c *= vec3(.66, .655, .66) * (1. + gM.x * .30 + gM.w * .24 - tr * .16) * mix(1., .60, gPat); return mix(c, vec3(.185, .155, .116), sat(gDust - .34 - tr * .22) * .60 * (.55 + gN.y)); }
  if (k == 6) return c * mix(mix(vec3(.86, .84, .80), vec3(.50, .47, .40), gLush * ss(-.22, .12, gM.x)), vec3(.34, .33, .30), gWet) * (1. + gM.z * .25);
  // старий бетон: плити різного віку, темні затіки, від країв наносить ґрунт
  c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .8) * vec3(.700, .672, .612) * (1. + gM.x * .26) * (.86 + .24 * fract(sin(dot(floor(gFr.xy / 3. + .5), vec2(12.9898, 78.233))) * 43758.5453)) * (1. - .30 * ss(.02, .26, gM.w * .8 + gM.y * .45 + gN.x * .22)); return mix(c, vec3(.170, .146, .108), .62 * ss(-1.7, .1, gB.x + gM.y * 1.6 + gN.x * .7) * (.6 + gN.y)); }
`;

/* ═════════ карти острова ═════════ */
const CACHE = new WeakMap();
export function groundOf(ctx) { let p = CACHE.get(ctx.R); if (!p) CACHE.set(ctx.R, p = makeGround(ctx)); return p; }

const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], cam0 = new T3.OrthographicCamera(-1, 1, 1, -1, 0, 1); cam0.matrixWorldAutoUpdate = false;
const HP = 'precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D; precision highp sampler2DArray;\n';
/* фігури: повернуті прямокутники з заокругленням (відрізок дороги = прямокутник без ширини + радіус). a: [cx, cz, c, s, пів x, пів z, радіус, запас, канал, сила, —, —] */
const BOXV = HP + `in vec3 position; in vec4 aA, aB, aC; out vec2 vQ; flat out vec4 vB, vC; void main() { vec2 q = position.xy * (aB.xy + aB.z + aB.w); vQ = q; vB = aB; vC = aC; gl_Position = vec4((aA.xy + vec2(aA.z * q.x + aA.w * q.y, aA.z * q.y - aA.w * q.x)) * .002 - 1., 0., 1.); }`;
const BOXD = 'vec2 q = abs(vQ) - vB.xy; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - vB.z; if (d > vB.w) discard;';
const PUT = 'vec4 v = vec4(' + FAR.toFixed(1) + '); int c = int(vC.x); if (c == 0) v.x = d; else if (c == 1) v.y = d; else if (c == 2) v.z = d; else v.w = d; o = v;';
/* опуклі многокутники до 8 кутів */
const POLV = HP + `in vec3 position; in vec4 aA, aB, aC, aD, aE; flat out vec4 vA, vB, vC2, vD; flat out vec4 vC; out vec2 vP; void main() { vec2 a = min(min(min(aA.xy, aA.zw), min(aB.xy, aB.zw)), min(min(aC.xy, aC.zw), min(aD.xy, aD.zw))), b = max(max(max(aA.xy, aA.zw), max(aB.xy, aB.zw)), max(max(aC.xy, aC.zw), max(aD.xy, aD.zw))); vA = aA; vB = aB; vC2 = aC; vD = aD; vC = aE; vP = mix(a - aE.z, b + aE.z, position.xy * .5 + .5); gl_Position = vec4(vP * .002 - 1., 0., 1.); }`;
const BOXH = 'in vec2 vQ; flat in vec4 vB, vC; layout(location = 0) out vec4 o; void main() { ', BOXF = BOXH + BOXD + PUT + ' }';
const CRACK = BOXH + 'vec2 q = abs(vQ) - vB.xy; if (max(q.x, q.y) > vB.w) discard; o = vec4(' + FAR.toFixed(1) + ', q.x > 0. ? (vQ.y < 0. ? -1. : 1.) * (abs(vQ.y) + q.x) : vQ.y, ' + FAR.toFixed(1) + ', ' + FAR.toFixed(1) + '); }';
const WOOD = BOXH + BOXD + ' float k = 1. - d / vB.w; k = k * k * (3. - 2. * k) * vC.y; o = vC.x < .5 ? vec4(k, 0, 0, 1) : vec4(0, k, 0, 1); }', WALL = BOXH + BOXD + ' o = vec4(0, 0, 0, max(d, 0.) / 8.); }';
const POLD = `vec2 V[8] = vec2[8](vA.xy, vA.zw, vB.xy, vB.zw, vC2.xy, vC2.zw, vD.xy, vD.zw); float d = 1e9, s = 1.; for (int i = 0, j = 7; i < 8; j = i, i++) { vec2 e = V[j] - V[i], w = vP - V[i]; float ee = dot(e, e); if (ee < 1e-6) continue; vec2 b = w - e * clamp(dot(w, e) / ee, 0., 1.); d = min(d, dot(b, b)); bvec3 c = bvec3(vP.y >= V[i].y, vP.y < V[j].y, e.x * w.y > e.y * w.x); if (all(c) || all(not(c))) s = -s; } d = s * sqrt(d); if (d > vC.z) discard;`;
const PF = 'flat in vec4 vA, vB, vC2, vD, vC; in vec2 vP; layout(location = 0) out vec4 o; void main() { ' + POLD, POLF = PF + PUT + ' }', IDF = PF + 'gl_FragDepth = clamp(d * .02 + .5, 0., 1.); o = vec4(vC.y / 255.); }';

function shapes(R, target, vs, fs, rows, sizes, { eq = T3.MinEquation, eqA = null, blend = true, depth = false, uniforms = {} } = {}) {
  if (!rows.length) return; const n = rows.length, g = new T3.InstancedBufferGeometry(), N = sizes.reduce((a, b) => a + b, 0), d = new Float32Array(n * N); rows.forEach((r, i) => d.set(r, i * N)); const ib = new T3.InstancedInterleavedBuffer(d, N); g.setAttribute('position', new T3.BufferAttribute(new Float32Array(QUAD), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); let o = 0; sizes.forEach((s, k) => { g.setAttribute('a' + 'ABCDE'[k], new T3.InterleavedBufferAttribute(ib, s, o)); o += s; }); g.instanceCount = n;
  const m = new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, vertexShader: vs, fragmentShader: HP + fs, uniforms, depthTest: depth, depthWrite: depth, side: T3.DoubleSide, transparent: true, blending: blend ? T3.CustomBlending : T3.NoBlending, blendEquation: eq, blendSrc: T3.OneFactor, blendDst: T3.OneFactor, blendEquationAlpha: eqA, blendSrcAlpha: T3.OneFactor, blendDstAlpha: T3.OneFactor }), q = new T3.Mesh(g, m), s = new T3.Scene(); q.frustumCulled = false; s.add(q); if (Array.isArray(target)) R.setRenderTarget(target[0], target[1]); else R.setRenderTarget(target); R.render(s, cam0); g.dispose(); m.dispose();
}
const box = (x, z, c, s, hx, hz, r, reach, ch, k = 1) => [x, z, c, s, hx, hz, r, reach, ch, k, 0, 0];
const seg = (ax, az, bx, bz, r, reach, ch, k = 1) => { const dx = bx - ax, dz = bz - az, l = hypot(dx, dz) || 1e-6; return [(ax + bx) / 2, (az + bz) / 2, dx / l, -dz / l, l / 2, 0, r, reach, ch, k, 0, 0]; };
const polyRow = (p, reach, ch, id) => { const a = []; for (let i = 0; i < 8; i++) a.push(...p[min(i, p.length - 1)].slice(0, 2)); return [...a, ch, id, reach, 0]; };

/* шари «сканів»: колір (sRGB) + висота в альфі, нормалі. Дрібну висоту доточує яскравість (файл висоти вдвічі менший — так легше завантажити) */
const MIXC = `uniform sampler2D uC, uH; uniform float uK, uN, uF, uS; layout(location = 0) out vec4 o; in vec2 vUv; float L(vec2 p) { return dot(textureLod(uC, vec2(fract(p.x), (uK + clamp(fract(p.y), 1.5 / uS, 1. - 1.5 / uS)) / uN), 0.).rgb, vec3(.2126, .7152, .0722)); }
// стиснення змазує 1–2 рядки між сусідніми плитками стрічки: зводимо верх і низ плитки докупи плавно за 8 рядків
vec4 px(sampler2D t, ivec2 p, int k, int s) { return texelFetch(t, ivec2(p.x, p.y + k * s), 0); } vec4 cl(sampler2D t, ivec2 p, int k, int s) { p = (p + s) % s; int e = min(p.y, s - 1 - p.y); if (e > 7) return px(t, p, k, s); vec4 a = px(t, ivec2(p.x, max(p.y, 2)), k, s), d = (px(t, ivec2(p.x, s - 3), k, s) - px(t, ivec2(p.x, 2), k, s)) * (.5 - float(e) / 16.); if (p.y >= s - 2) a = px(t, ivec2(p.x, s - 3), k, s); return p.y < 8 ? a + d : a - d; }
float H(vec2 p) { vec2 t = p * uS * .5 - .5, i = floor(t), f = t - i; f = f * f * (3. - 2. * f); vec4 q; for (int k = 0; k < 4; k++) q[k] = cl(uH, ivec2(i) + ivec2(k & 1, k >> 1), int(uK), int(uS * .5)).g; return mix(mix(q.x, q.y, f.x), mix(q.z, q.w, f.x), f.y); }
void main() { vec2 p = vUv; vec3 c = cl(uC, ivec2(gl_FragCoord.xy), int(uK), int(uS)).rgb; float l = dot(c, vec3(.2126, .7152, .0722)), b = 0., w = 0.; for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { float g = exp(-float(x * x + y * y) * .16); b += L(p + vec2(x, y) / uS) * g; w += g; } o = vec4(c, sat(H(p) + uF * (l - b / w))); }`;
const NRM = `uniform sampler2DArray uT; uniform float uK, uS; layout(location = 0) out vec4 o; in vec2 vUv; float h(vec2 d) { return textureLod(uT, vec3(vUv + d, uK), 0.).a; }
void main() { vec2 p = 1. / vec2(textureSize(uT, 0).xy); float a = h(-p), b = h(vec2(0, -p.y)), c = h(vec2(p.x, -p.y)), d = h(vec2(-p.x, 0)), m = h(vec2(0)), e = h(vec2(p.x, 0)), f = h(vec2(-p.x, p.y)), g = h(vec2(0, p.y)), i = h(p); vec2 s = vec2((c + 2. * e + i) - (a + 2. * d + f), (f + 2. * g + i) - (a + 2. * b + c)) / 8. * uS; vec3 n = normalize(vec3(-s, 1.));
  float z = 0.; for (int k = 0; k < 16; k++) { float t = float(k) * 2.39996, r = (k < 8 ? 4. : 11.) * p.x; z += max(h(vec2(cos(t), sin(t)) * r) - m, 0.) * (k < 8 ? 1. : .7); } o = vec4(n.xy * .5 + .5, 1. - clamp(z / 16. * uS * .034, 0., .8), .5); }`;
const FLAT = 'layout(location = 0) out vec4 o; void main() { o = vec4(.45, .42, .36, .5); }', LCOPY = 'uniform sampler2DArray uT; uniform float uK; layout(location = 0) out vec4 o; void main() { o = texelFetch(uT, ivec3(gl_FragCoord.xy, int(uK)), 0); }', bare = p => { p.fragmentShader = p.fragmentShader.replace('in vec2 vUv;\n', ''); return p; };
async function loadLayers(ctx, lite) {
  const { R } = ctx, J = await grab(ctx.base + 'tex/layers.json' + (ctx.ver || ''), 'json').catch(() => null), name = lite ? 'ground-lite' : 'ground', info = J && (J[name] || J.ground) || Array.from({ length: 8 }, () => ({ size: 2.5, depth: .03, rough: .9, fine: 0, mean: [.18, .16, .12] }));
  const img = async f => { try { return await createImageBitmap(await grab(ctx.base + 'tex/' + f + (ctx.ver || '')), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch (e) { console.warn('нема текстури землі', f, e.message); return null; } };
  const [ci, hi] = await Promise.all([img(name + '.webp'), img(name + '_h.webp'), early(R, 'terrain bakes', bakes)]), ac = R.autoClear, S = ci ? ci.width : 8, N = 8, tx = (im, v) => { if (!im) return solid(v, v, v); const t = new T3.Texture(im); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = T3.NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = T3.LinearFilter; t.needsUpdate = true; return t; };
  const C = tx(ci, 110), H = tx(hi, 128), arr = () => new T3.WebGLArrayRenderTarget(S, S, lite ? N : N * 2, { type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter, magFilter: T3.LinearFilter, wrapS: T3.RepeatWrapping, wrapT: T3.RepeatWrapping, anisotropy: lite ? 2 : 4 }), c = arr();
  R.autoClear = false; if (ci && hi) { const p = bare(pass(MIXC, { uC: u(C), uH: u(H), uK: u(0), uN: u(N), uF: u(0), uS: u(S) })); for (let k = 0; k < N; k++) { p.uniforms.uK.value = k; p.uniforms.uF.value = info[k].fine || 0; layer(R, p, c, k, k === N - 1); } p.dispose(); } else { const p = pass(FLAT); for (let k = 0; k < N; k++) layer(R, p, c, k, k === N - 1); p.dispose(); }
  if (!lite) { const t = new T3.WebGLArrayRenderTarget(S, S, N, { type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false }), p = bare(pass(NRM, { uT: u(c.texture), uK: u(0), uS: u(1) })), q = pass(LCOPY, { uT: u(t.texture), uK: u(0) });   // читати й писати той самий масив не можна — через проміжний
    for (let k = 0; k < N; k++) { p.uniforms.uK.value = k; p.uniforms.uS.value = (info[k].depth || .02) / (info[k].size || 2.5) * S; layer(R, p, t, k, false); } for (let k = 0; k < N; k++) { q.uniforms.uK.value = k; layer(R, q, c, k + N, k === N - 1); } p.dispose(); q.dispose(); t.dispose(); }
  C.dispose(); H.dispose(); if (ci) ci.close(); if (hi) hi.close(); R.setRenderTarget(null); R.autoClear = ac; return { c, info };
}
function layer(R, m, t, k, last) { t.texture.generateMipmaps = last; draw3(R, m, t, k); }
const S3 = new T3.Scene(), M3 = new T3.Mesh(new T3.BufferGeometry().setAttribute('position', new T3.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), null); M3.frustumCulled = false; S3.add(M3);
const draw3 = (R, m, t, k) => { M3.material = m; R.setRenderTarget(t, k); R.render(S3, cam0); };

/* плитка шуму 256²: r, g — хмари двох масштабів, b — клітинки (грудки, відколи), a — повільні хмари; середнє .5, розмах ≈ ±.5 */
const NOISE = `layout(location = 0) out vec4 o; uvec3 pcg(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec2 g2(ivec2 i, int per, int s) { i = ((i % per) + per) % per; float a = float(pcg(uvec3(i, s)).x) * 1.4629e-9; return vec2(cos(a), sin(a)); }
float pn(vec2 p, int per, int s) { ivec2 i = ivec2(floor(p)); vec2 f = fract(p), w = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(dot(g2(i, per, s), f), dot(g2(i + ivec2(1, 0), per, s), f - vec2(1, 0)), w.x), mix(dot(g2(i + ivec2(0, 1), per, s), f - vec2(0, 1)), dot(g2(i + 1, per, s), f - 1.), w.x), w.y); }
float fb(vec2 u, int per, int oct, int s, float g) { float a = 1., r = 0., t = 0.; for (int k = 0; k < oct; k++) { r += pn(u * float(per), per, s + k * 7) * a; t += a * a; a *= g; per *= 2; } return r / sqrt(t); }
float cell(vec2 u, int per, int s) { vec2 p = u * float(per); ivec2 i = ivec2(floor(p)); float d = 9.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 k = i + ivec2(x, y), q = ((k % per) + per) % per; uvec3 h = pcg(uvec3(q, s)); vec2 c = vec2(k) + vec2(h.xy) * 2.3283e-10; d = min(d, distance(p, c)); } return d; }
void main() { float a = fb(vUv, 4, 6, 11, .62), b = fb(vUv, 7, 5, 47, .6), c = (cell(vUv, 14, 91) * .65 + cell(vUv, 31, 17) * .35) - .48, d = fb(vUv, 3, 4, 71, .55); o = vec4(sat(.5 + a * .95), sat(.5 + b * .95), sat(.5 + c * 1.3), sat(.5 + d * .95)); }`;
/* E: r — сухість (пагорби сухі, западини й береги вологі), g — плавний номер «візерунка» для чергування плиток, ba — нормаль згладженого рельєфу (xz) */
const MACRO = `layout(location = 0) out vec4 o; uniform sampler2D uGN;
void main() { vec2 p = vUv * 1000., t = p * .512, i = floor(t), f = t - i; vec4 wx, wy, dx, dy; { vec2 a = 1. - f, f2 = f * f, a2 = a * a; wx = vec4(a2.x * a.x, 4. - 6. * f2.x + 3. * f2.x * f.x, 4. - 6. * a2.x + 3. * a2.x * a.x, f2.x * f.x) / 6.; wy = vec4(a2.y * a.y, 4. - 6. * f2.y + 3. * f2.y * f.y, 4. - 6. * a2.y + 3. * a2.y * a.y, f2.y * f.y) / 6.; dx = vec4(-a2.x, -4. * f.x + 3. * f2.x, 4. * a.x - 3. * a2.x, f2.x) * .5; dy = vec4(-a2.y, -4. * f.y + 3. * f2.y, 4. * a.y - 3. * a2.y, f2.y) * .5; }
  float h = 0., gx = 0., gz = 0., wide = 0.; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { float q = texelFetch(uHgt, clamp(ivec2(i) + ivec2(x - 1, y - 1), ivec2(0), ivec2(512)), 0).r; h += q * wx[x] * wy[y]; gx += q * dx[x] * wy[y]; gz += q * wx[x] * dy[y]; }
  for (int k = 0; k < 8; k++) { float a = float(k) * .7854; wide += texelFetch(uHgt, clamp(ivec2(i + vec2(cos(a), sin(a)) * 14.), ivec2(0), ivec2(512)), 0).r * .125; } vec3 N = normalize(vec3(-gx * .512, 1., -gz * .512));
  vec4 a = textureLod(uGN, p / 211. + .13, 0.) - .5, b = textureLod(uGN, p / 67. + .57, 0.) - .5; float dry = .50 + (h - wide) * .075 + a.a * .75 + b.a * .40 + dot(N.xz, normalize(uSunDir.xz)) * .55 - .10 * smoothstep(3., .5, h);
  o = vec4(sat(dry), vnoise(p / 5.3) * .62 + vnoise(p / 2.3 + 31.) * .38, N.x, N.z); }`;
/* C, основа: з сітки поверхонь (1 м) — розмиті маски лісу й двору; близькість води; відстань до стіни (альфа) доливають фігури */
const SOFT = `layout(location = 0) out vec4 o; uniform usampler2D uSF; void main() { vec2 p = vUv * 1000.; ivec2 c = ivec2(p); float f = 0., y = 0., w = 0., b = 0., v = 0.; for (int j = -5; j <= 5; j++) for (int i = -5; i <= 5; i++) { ivec2 k = c + ivec2(i, j); float g = exp(-float(i * i + j * j) * .13); w += g; if (k.x < 0 || k.y < 0 || k.x > 999 || k.y > 999) { v += g; continue; } uint s = texelFetch(uSF, k, 0).r; if (s == 3u) f += g; if (s == 6u) y += g; }
  for (int k = 0; k < 40; k++) { float a = float(k) * 2.39996, r = sqrt(float(k) + .5) * 1.75; vec2 q = p + vec2(cos(a), sin(a)) * r; float h = hgt(q); b += h < .02 ? 1. : 0.; } o = vec4(f / w * .30, y / w, sat(b / 40. * 5.), 1.); }`;

const FARF = `layout(location = 0) out vec4 o; void main() { o = vec4(${FAR}.); }`, IDS = 'uniform sampler2D uI, uJ; layout(location = 0) out vec4 o; void main() { ivec2 i = ivec2(gl_FragCoord.xy); o = vec4(texelFetch(uI, i, 0).r, texelFetch(uJ, i, 0).r, 0, 1); }';
/* картинка острова (середній колір) і карта трави — тими самими формулами, що й зблизька */
const ISLE = () => `layout(location = 0) out vec4 o; layout(location = 1) out vec4 k; uniform sampler2DArray uTC;\n` + GROUND + SOIL + `void main() { vec2 p = vUv * 1000.; vec4 E = textureLod(uGE, vUv, 0.); float y = hgt(p); soil(p, y, E, .25); vec3 c = vec3(0); for (int i = 0; i < 8; i++) if (gW[i] > .004) c += gW[i] * tint(i, srgb(textureLod(uTC, vec3(.5, .5, float(i)), 12.).rgb), y);
    c *= mix(.62, 1., gAO); float h = clamp(gTall, .05, 1.2), cov = gCov * step(.03, gB.w), hf = mix(h, .24, .82); c = mix(c, grassCol(mix(gDry, E.x, .4), .45), sat(gCov) * ss(.04, .30, hf) * .80) * grassDim(gCov, hf);
    float type = 0.; if (gW[2] > .45) { type = 1.; cov = gW[2]; h = .11; } if (gWheat > .35) { type = 2.; cov = 1.; h = .62; } 
    if (gWheat > 0.) { c = mix(c, wheatCol(p), gWheat); h *= 1. - .68 * lodge(p) * step(1.5, type); } if (gC.a * 8. < .10) cov = 0.; o = vec4(sqrt(c), 1.); k = vec4(sat(h / 1.25), sat(cov), gDry, type / 3.); }`;
/* висока купина затіняє низьку траву за собою (сонце 32° — тінь у півтора рази довша за висоту). uGF.a — скільки сонця лишилося верхівкам; uGK.a = вид · 64 + висота тіні (0…63 → 0…1,25 м) */
const TUFT = `layout(location = 0) out vec4 o; layout(location = 1) out vec4 k; uniform sampler2D uA, uB; void main() { ivec2 i = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(uA, i, 0), g = texelFetch(uB, i, 0); float h = g.r * 1.25 * smoothstep(.05, .4, g.g), s = 0., tn = uSunDir.y / length(uSunDir.xz); vec2 d = normalize(uSunDir.xz);
    for (int q = 1; q < 9; q++) { float r = float(q) * .28; vec4 b = textureLod(uB, vUv + d * r * .001, 0.); s = max(s, b.r * 1.25 * smoothstep(.12, .55, b.g) * .95 - r * tn); } float t = floor(g.a * 3. + .5); if (t > 1.5) s = 0.;
    o = vec4(c.rgb, 1. - sat((s - h * .30) / (h * .75 + .07))); k = vec4(g.rgb, (t * 64. + floor(sat(s / 1.25) * 63. + .5)) / 255.); }`;
const CELL = `uniform sampler2D uGK; layout(location = 0) out vec4 o; void main() { ivec2 s = textureSize(uGK, 0); vec4 m = vec4(0); float w = 0.; vec2 b = floor(gl_FragCoord.xy) * 4.; for (int y = 0; y < 9; y++) for (int x = 0; x < 9; x++) { vec4 k = texelFetch(uGK, clamp(ivec2((b + vec2(x, y) * .5) * .001 * vec2(s)), ivec2(0), s - 1), 0); m.xy = max(m.xy, k.yx); if (k.a > .5) w += 1.; if (k.a > .249 && k.a < .5) m.a += 1. / 81.; } o = vec4(m.x, m.y, w / 81., m.a); }`;
/* усе, чим печемо, — драйверові наперед (early.js) */
export const bakes = E => { const c = { common: true }; E.pass(ISLE(), c); E.add(bare(pass(MIXC))); if (!E.lite) { E.add(bare(pass(NRM))); E.pass(LCOPY); E.raw(BOXV, HP + CRACK); } E.pass(NOISE); E.pass(FARF); for (const f of [BOXF, WOOD, WALL]) E.raw(BOXV, HP + f); for (const f of [POLF, IDF]) E.raw(POLV, HP + f); E.pass(IDS); E.pass(SOFT, c); E.pass(MACRO, c); E.pass(TUFT, c); E.pass(CELL); };
export const looks = E => { E.mat({ vs: VS, fsHead: GROUND + SOIL, fs: FS }); E.cast({ vs: VS }); };

/* латки й поперечні тріщини старого асфальту */
function asphaltMarks(W) { const r = rng(4711), P = [], K = []; for (const q of W.roads) if (q.type === 'a') { let s = 3 + r() * 9, k = 4 + r() * 8, acc = 0; for (let i = 0; i + 1 < q.pts.length; i++) { const [ax, , az] = q.pts[i], [bx, , bz] = q.pts[i + 1], l = hypot(bx - ax, bz - az) || 1e-6, dx = (bx - ax) / l, dz = (bz - az) / l;
    while (s < acc + l) { const t = s - acc, a = (r() - .5) * 3.6, w = .45 + r() * r() * 1.1, h = .6 + r() * r() * 3.2, j = (r() - .5) * .09, c = dx * cos(j) - dz * sin(j), d = -(dz * cos(j) + dx * sin(j)); P.push(box(ax + dx * t - dz * a, az + dz * t + dx * a, c, d, h, w, .06, 3, 0)); if (r() < .3) P.push(box(ax + dx * (t + h) - dz * (a + w * .6), az + dz * (t + h) + dx * (a + w * .6), c, d, h * .5, w * .7, .05, 3, 0)); s += 7 + r() * 26; }
    while (k < acc + l) { const t = k - acc, j = (r() - .5) * .35, c = -dz * cos(j) - dx * sin(j), d = -(dx * cos(j) - dz * sin(j)), a = r() < .35 ? (r() - .5) * 2.4 : 0; K.push([ax + dx * t - dz * a, az + dz * t + dx * a, c, d, a ? 1.7 : 3.5, 0, 0, .9, 1, 1, 0, 0]); k += 3.2 + r() * 9; } acc += l; } } return { P, K }; }
/* якщо карта ще не має стежок: від кожних вхідних дверей — до найближчої дороги */
function doorPaths(W) { const out = [], r = rng(99); for (const b of W.B) for (const o of b.e.open) if (o.type === 'D' && (o.a === '.' || o.b === '.')) { const x = b.x + b.c * o.x + b.s * o.z, z = b.z - b.s * o.x + b.c * o.z, nx = o.dir === 'h' ? 0 : Math.sign(o.x), nz = o.dir === 'h' ? Math.sign(o.z) : 0, ux = b.c * nx + b.s * nz, uz = -b.s * nx + b.c * nz, sx = x + ux * 1.6, sz = z + uz * 1.6; let best = 1e9, q = null; for (const R of W.roads) { const w = R.type === 'a' ? 3.2 : R.type === 'd' ? 1.9 : 1; for (const p of R.pts) { const d = hypot(p[0] - sx, p[2] - sz) - w + (((p[0] - sx) * ux + (p[2] - sz) * uz) < 0 ? 6 : 0); if (d < best) { best = d; q = p; } } }
    if (!q || best > 42) { out.push({ w: .5, s: 4, pts: [[x, z], [sx + ux * 2, sz + uz * 2]] }); continue; } const pts = [[x, z], [sx, sz]], n = 6, k = (r() - .5) * .35, dx = q[0] - sx, dz = q[2] - sz; let ok = true; for (let i = 1; i <= n; i++) { const t = i / n, e = sin(t * PI) * k, X = sx + dx * t - dz * e, Z = sz + dz * t + dx * e; if (W.buildingAt(X, Z, .5) >= 0) { ok = false; break; } pts.push([X, Z]); } if (ok) out.push({ w: .46 + r() * .12, s: 4, pts }); else out.push({ w: .5, s: 4, pts: [[x, z], [sx + ux * 2.5, sz + uz * 2.5]] }); } return out; }

async function makeGround(ctx) {
  const { R, W, phone } = ctx, lite = !!phone, S = lite ? 1024 : 2048, S2 = lite ? 512 : 1024, r = rng(20261), KIND = W.KIND, O = W.obj;
  const L = await loadLayers(ctx, lite), keep = R.autoClear, old = R.getRenderTarget(), own = [L.c], T = (w, o) => { const t = rt(w, w, o); own.push(t); return t; }, near = { minFilter: T3.NearestFilter, magFilter: T3.NearestFilter };
  R.autoClear = false; const N = T(256, { type: T3.UnsignedByteType, wrapS: T3.RepeatWrapping, wrapT: T3.RepeatWrapping, minFilter: T3.LinearMipmapLinearFilter, generateMipmaps: true }); { const p = pass(NOISE); draw(R, p, N); p.dispose(); }
  // відстані: A — асфальт, ґрунтова, стежка, — · B — бетон, ділянка, поле, будь-яка річ · D — латки, тріщини
  const AB = new T3.WebGLArrayRenderTarget(S, S, lite ? 2 : 3, { type: T3.HalfFloatType, format: T3.RGBAFormat, depthBuffer: false, minFilter: T3.LinearFilter, magFilter: T3.LinearFilter, generateMipmaps: false }), A = [AB, 0], B = [AB, 1], D = lite ? null : [AB, 2], C = T(S2, { type: T3.UnsignedByteType }), E = T(S2); own.push(AB); { const p = pass(FARF); for (let k = 0; k < (lite ? 2 : 3); k++) draw3(R, p, AB, k); p.dispose(); }
  const ra = [], rb = [], RW = { a: 3.4, d: 2.2, t: 1.3 }; for (const q of W.roads) for (let i = 0; i + 1 < q.pts.length; i++) ra.push(seg(q.pts[i][0], q.pts[i][2], q.pts[i + 1][0], q.pts[i + 1][2], q.w > 0 && q.type !== 'd' && q.type !== 't' ? q.w : RW[q.type] || 2, 8, q.type === 'a' ? 0 : q.type === 'd' ? 1 : 2));
  const paths = W.paths && W.paths.length ? W.paths : doorPaths(W); for (const q of paths) for (let i = 0; i + 1 < q.pts.length; i++) (q.s === 8 ? rb : ra).push(seg(q.pts[i][0], q.pts[i][1], q.pts[i + 1][0], q.pts[i + 1][1], q.s === 4 ? max(q.w, .5) : q.w, 6, q.s === 8 ? 0 : q.s === 5 ? 0 : 2));
  for (const b of W.B) { const n = b.type === 'block3' || b.type === 'hall' || b.type === 'barrack' || b.type === 'shop'; if (n && !(W.areas && W.areas.length)) rb.push(box(b.x, b.z, b.c, b.s, b.e.hw + .9, b.e.hd + .9, 0, 6, 0)); rb.push(box(b.x, b.z, b.c, b.s, b.e.hw, b.e.hd, 0, 6, 3)); }
  for (let i = 0; i < O.n; i++) { const k = KIND[O.kind[i]]; if (!k || k.name === 'bush' || k.name === 'sapling' || k.name === 'hedge' || k.name === 'nest') continue; const s = O.scale[i]; if (k.r) rb.push(box(O.x[i], O.z[i], 1, 0, 0, 0, k.r * s, 4, 3)); else if (k.box) rb.push(box(O.x[i], O.z[i], cos(O.yaw[i]), sin(O.yaw[i]), k.box[0] * s, k.box[1] * (k.long ? 1 : s), 0, 4, 3)); }
  shapes(R, A, BOXV, BOXF, ra, [4, 4, 4]); shapes(R, B, BOXV, BOXF, rb, [4, 4, 4]);
  // поля й ділянки: відстань до межі + номер (хто найближчий)
  const F = W.fields.map(f => { const a = f[4] * PI / 180, c = cos(a), s = sin(a), [x, z, hw, hd] = f; return { x, z, c, s, hw, hd, kind: { s: 1, w: 2, m: 3, o: 4 }[f[5]] || 3, p: f[6] || [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + c * i * hw - s * j * hd, z + s * i * hw + c * j * hd]) }; });
  const strips = []; F.forEach((f, i) => { if (f.kind !== 2) return; const r = rng(7001 + i * 131), L = f.p.map(q => { const dx = q[0] - f.x, dz = q[1] - f.z; return [f.c * dx + f.s * dz, f.c * dz - f.s * dx]; }), y0 = min(...L.map(q => q[1])), y1 = max(...L.map(q => q[1])), at = y => { let a = 1e9, b = -1e9; L.forEach((q, k) => { const n = L[(k + 1) % L.length]; if ((q[1] - y) * (n[1] - y) <= 0 && q[1] !== n[1]) { const x = q[0] + (n[0] - q[0]) * (y - q[1]) / (n[1] - q[1]); a = min(a, x); b = max(b, x); } }); return [a, b]; };
    for (let y = y0 + 4 + r() * 5; y < y1 - 7;) { const w = 4 + floor(r() * 4), p = at(y), q = at(y + w); let a = max(p[0], q[0]) + 3, b = min(p[1], q[1]) - 3; const n = b - a; if (n > 16) { const k = r(); if (k < .45) a += n * (.1 + r() * .35); else if (k < .8) b -= n * (.1 + r() * .35); const m = round((b - a) / 4), cx = a + m * 2, cy = y + w / 2; if (m > 2) strips.push({ x: f.x + f.c * cx - f.s * cy, z: f.z + f.s * cx + f.c * cy, c: f.c, s: f.s, n: m, w }); } y += w + 6 + r() * 11; } });   // комбайн лишив прямі смуги різної довжини
  shapes(R, A, BOXV, BOXF, strips.map(q => box(q.x, q.z, q.c, -q.s, q.n * 2, q.w / 2, 0, 4, 3)), [4, 4, 4]);
  const AR = (W.areas || []).map(a => { let L = 0, c = 1, s = 0; a.p.forEach((q, i) => { const n = a.p[(i + 1) % a.p.length], dx = n[0] - q[0], dz = n[1] - q[1], l = hypot(dx, dz); if (l > L) { L = l; c = dx / l; s = dz / l; } }); return { x: a.p[0][0], z: a.p[0][1], c, s, a }; }); if (!AR.length) for (const b of W.B) if (b.type === 'block3' || b.type === 'hall' || b.type === 'barrack' || b.type === 'shop') { const w = b.e.hw + .9, d = b.e.hd + .9; AR.push({ x: b.x, z: b.z, c: b.c, s: -b.s, a: { s: 8, own: 1, p: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [b.x + b.c * i * w + b.s * j * d, b.z - b.s * i * w + b.c * j * d]) } }); }
  const ch = a => a.s === 8 ? 0 : a.s === 4 ? 1 : -1; shapes(R, B, POLV, POLF, [...F.map((f, i) => polyRow(f.p, 6, 2, i + 1)), ...AR.filter(q => ch(q.a) >= 0 && !q.a.own).map(q => polyRow(q.a.p, 5, ch(q.a), 0))], [4, 4, 4, 4, 4]); shapes(R, A, POLV, POLF, AR.filter(q => q.a.s === 5).map(q => polyRow(q.a.p, 5, 0, 0)), [4, 4, 4, 4, 4]);
  const idm = () => { const t = T(S2, { type: T3.UnsignedByteType, depthBuffer: true, ...near }); const c = R.getClearColor(new T3.Color()).clone(), a = R.getClearAlpha(); R.setClearColor(0, 0); R.setRenderTarget(t); R.clear(true, true, false); R.setClearColor(c, a); return t; }, I = idm(), J = idm();
  shapes(R, I, POLV, IDF, F.map((f, i) => polyRow(f.p, 4, 0, i + 1)), [4, 4, 4, 4, 4], { blend: false, depth: true }); shapes(R, J, POLV, IDF, AR.slice(0, 255).map((q, i) => q.a.s === 8 ? polyRow(q.a.p, 3, 0, i + 1) : null).filter(Boolean), [4, 4, 4, 4, 4], { blend: false, depth: true }); const ID = T(S2, { type: T3.UnsignedByteType, ...near }); { const p = pass(IDS, { uI: u(I.texture), uJ: u(J.texture) }); draw(R, p, ID); p.dispose(); I.dispose(); J.dispose(); own.splice(own.indexOf(I), 1); own.splice(own.indexOf(J), 1); }
  // рядок 0 — поля: центр, поворот; 1 — вид, зерно, пів сторони; 2 — плити: початок, поворот
  const nt = max(1, F.length, min(AR.length, 255)), td = new Float32Array(nt * 12); F.forEach((f, i) => { td.set([f.x, f.z, f.c, f.s], i * 4); td.set([f.kind, .11 + (i * .6180339) % 1, f.hw, f.hd], (nt + i) * 4); }); AR.slice(0, 255).forEach((q, i) => td.set([q.x, q.z, q.c, q.s], (nt * 2 + i) * 4)); const TF = new T3.DataTexture(td, nt, 3, T3.RGBAFormat, T3.FloatType); TF.minFilter = TF.magFilter = T3.NearestFilter; TF.needsUpdate = true; own.push(TF);
  if (D) { const q = asphaltMarks(W); shapes(R, D, BOXV, CRACK, q.K, [4, 4, 4], { blend: false }); shapes(R, D, BOXV, BOXF, q.P, [4, 4, 4]); }
  // C: ліс від справжніх дерев, двори, береги, стіни
  { const sf = new T3.DataTexture(W.SF, 1000, 1000, T3.RedIntegerFormat, T3.UnsignedByteType); sf.internalFormat = 'R8UI'; sf.unpackAlignment = 1; sf.needsUpdate = true; const p = pass(SOFT, { uSF: u(sf) }, { common: true }); draw(R, p, C); p.dispose(); sf.dispose(); const rows = [], K = { pine: [2.6, .55], birch: [2.6, .42], oak: [4.2, .55], poplar: [2.0, .40], apple: [2.4, .22], sapling: [1.0, .12], bush: [.9, .20], hedge: [1.0, .15] };
    for (let i = 0; i < O.n; i++) { const k = K[KIND[O.kind[i]] && KIND[O.kind[i]].name]; if (k) rows.push(box(O.x[i], O.z[i], 1, 0, 0, 0, 0, k[0] * O.scale[i] * 1.35, 0, k[1])); } for (const b of W.B) for (const o of b.e.open) if (o.type === 'D' && (o.a === '.' || o.b === '.')) rows.push(box(b.x + b.c * o.x + b.s * o.z, b.z - b.s * o.x + b.c * o.z, 1, 0, 0, 0, 0, 2.6, 1, .75));
    shapes(R, C, BOXV, WOOD, rows, [4, 4, 4], { eq: T3.AddEquation, eqA: T3.MinEquation });
    shapes(R, C, BOXV, WALL, W.B.map(b => box(b.x, b.z, b.c, b.s, b.e.hw, b.e.hd, 0, 8, 0)), [4, 4, 4], { eq: T3.AddEquation, eqA: T3.MinEquation }); }
  { const p = pass(MACRO, { uGN: u(N.texture) }, { common: true }); draw(R, p, E); p.dispose(); }
  const gu = { uGD: u(AB.texture), uGC: u(C.texture), uGE: u(E.texture), uGN: u(N.texture), uGI: u(ID.texture), uGT: u(TF), uTC: u(L.c.texture), uGF: u(null), uGK: u(null) };
  const F0 = new T3.WebGLRenderTarget(S, S, { count: 2, type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false, minFilter: T3.LinearFilter, magFilter: T3.LinearFilter }), FK = new T3.WebGLRenderTarget(S, S, { count: 2, type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false, minFilter: T3.LinearFilter, magFilter: T3.LinearFilter }); own.push(FK); FK.textures[0].generateMipmaps = true; FK.textures[0].minFilter = T3.LinearMipmapLinearFilter; FK.textures[0].anisotropy = lite ? 4 : 8; FK.textures[1].minFilter = FK.textures[1].magFilter = T3.NearestFilter;
  { const p = pass(ISLE(), gu, { common: true }); draw(R, p, F0); p.dispose(); }
  { const p = pass(TUFT, { uA: u(F0.textures[0]), uB: u(F0.textures[1]) }, { common: true }); draw(R, p, FK); p.dispose(); F0.dispose(); }
  gu.uGF.value = FK.textures[0]; gu.uGK.value = FK.textures[1];
  // клітинки 4 м для процесора: скільки тут трави (одне читання під час завантаження)
  const cell = new Uint8Array(250 * 250 * 4), ct = T(250, { type: T3.UnsignedByteType, ...near }); { const p = pass(CELL, { uGK: gu.uGK }); draw(R, p, ct); p.dispose(); }
  R.setRenderTarget(old); R.autoClear = keep; await R.readRenderTargetPixelsAsync(ct, 0, 0, 250, 250, cell);   // не чекаємо відеокарти на місці: сторінка тим часом живе
  return { u: gu, cell, strips, fields: F, areas: AR, info: L.info, paths, lite, size: S, dispose() { for (const t of own) t.dispose(); } };
}

/* ═════════ матеріал ═════════ */
const RELIEF = [.42, .60, .50, .95, .90, .90, .95, 1.];   // сила рельєфу шарів: стебла пропускають світло, тому тіні між ними слабші, ніж між камінцями
const VS = `in vec3 position; in vec4 aT; out vec3 vP; uniform vec4 uLR[6];
float H(ivec2 i) { return texelFetch(uHgt, clamp(i, ivec2(0), ivec2(512)), 0).r; }
void main() { int s = int(aT.z); ivec2 g = ivec2(position.xz), i = ivec2(aT.xy) + g * s; float h = H(i); vec2 p = vec2(i) * 1.953125;
#ifndef CAST
  ivec2 e = (g & 1) * s; if (e.x + e.y > 0) { vec4 r = uLR[int(aT.w)]; float k = sat((distance(vec3(p.x, h, p.y), uEye) - r.x) * r.y); h = mix(h, .5 * (H(i - e) + H(i + e)), k); }   // зайва вершина лягає на ребро (чи діагональ) рідшої сітки
#endif
  vP = vec3(p.x, h, p.y); gl_Position = projectionMatrix * (viewMatrix * vec4(vP, 1.)); }`;
const FS = `in vec3 vP; layout(location = 0) out vec4 o; uniform sampler2DArray uTC; uniform vec4 uLS[8]; uniform vec4 uAvg[8]; uniform vec4 uTQ; uniform vec4 uHB[8];
float hs1(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
// один шар: плитка лежить плямами 1–3 м, кожна повернута по-своєму, межа плям рвана — повтору не видно, а вибірка лише одна. c — колір (лінійний) + висота, n — нахил у світі + щілини
void lay(int k, vec2 p, vec2 gx, vec2 gy, float idx, bool nr, out vec4 c, out vec3 n) {
  float s = uLS[k].x, h = floor(idx + .5 + gN.x * .42 + gN.z * .30 + gN.y * .2) + float(k) * 7.; vec2 q = p, qx = gx, qy = gy, of = vec2(hs1(h), hs1(h + 3.7)); mat2 M; n = vec3(0, 0, 1);
  if (k == 2 || k == 7) { M = mat2(gFr.z, -gFr.w, gFr.w, gFr.z); q = gFr.xy; if (k == 2) of.y = floor(of.y * 20.) * .05; else of = vec2(0., hs1(dot(floor(q / 3. + .5), vec2(3.1, 7.7)))); qx = M * gx; qy = M * gy; }
  else { float a = hs1(h + 1.3) * 6.2832, ca = cos(a), sa = sin(a); M = mat2(ca, sa, -sa, ca); q = M * p; qx = M * gx; qy = M * gy; }
  vec3 t = vec3(q * s + of, float(k)); vec2 tx = qx * s, ty = qy * s;
#ifdef CALM
  tx *= 5.; ty *= 5.;                                                      // телефон: земля м'якша, без піску в очах
#endif
  c = textureGrad(uTC, t, tx, ty); c.rgb = srgb(c.rgb);
  if (nr) { vec4 e = textureGrad(uTC, t + vec3(0, 0, 8), tx, ty); n = vec3((e.xy * 2. - 1.) * M * uLS[k].w, mix(1., e.z, uLS[k].w)); } }
void main() {
  vec2 p = vP.xz, gx = dFdx(p), gy = dFdy(p); if (vP.y < -.16) { gSun = 1.; o = outc(vec3(.02)); return; }                      // під водою: цей піксель усе одно закриє вода
  vec3 V = cameraPosition - vP; float D = length(V); V /= D; float lx = dot(gx, gx), ly = dot(gy, gy), fM = sqrt(max(lx, ly)), fS = max(abs(gx.x * gy.y - gx.y * gy.x) / fM, 1e-5), ft = max(fS, fM * .125); vec2 uv = p * .001; float far = ss(.17, .30, fS);
  vec4 E = textureLod(uGE, uv, 0.); vec3 Ng = normalize(vec3(E.z, sqrt(max(1. - dot(E.zw, E.zw), .05)), E.w)), N = Ng, c = vec3(0); float ao = 1., rough = .95, cov = 0., gl = 0.;
  if (far < 1.) { soil(p, vP.y, E, ft); cov = sat(gCov); bool nr = ft < .028;
#ifdef LITE
    nr = false;
#else
    vec4 dm = vec4(9); if (gA.x < 0. && ft < .12) { dm = textureLod(uGD, vec3(uv, 2), 0.); gPat = ss(.02, -.02, dm.x + gN.x * .05) * gW[5]; }
#endif
    // три найважчі шари
    int k1 = 0, k2 = 0, k3 = 0; float w1 = 0., w2 = 0., w3 = 0.; for (int k = 0; k < 8; k++) { float w = gW[k]; if (w > w1) { k3 = k2; w3 = w2; k2 = k1; w2 = w1; k1 = k; w1 = w; } else if (w > w2) { k3 = k2; w3 = w2; k2 = k; w2 = w; } else if (w > w3) { k3 = k; w3 = w; } }
    vec3 rel = vec3(0, 0, 1);
    if (ft > .30) { c = tint(k1, uAvg[k1].rgb, vP.y) * w1 + tint(k2, uAvg[k2].rgb, vP.y) * w2 + tint(k3, uAvg[k3].rgb, vP.y) * w3; c /= w1 + w2 + w3; }
    else { vec4 c1, c2 = vec4(0), c3 = vec4(0); vec3 n1, n2 = vec3(0, 0, 1), n3 = n2; float id = E.y * 9.; lay(k1, p, gx, gy, id, nr, c1, n1); if (w2 > .04) lay(k2, p, gx, gy, id + .37, nr, c2, n2); if (w3 > .10) lay(k3, p, gx, gy, id + .71, nr, c3, n3);
      // межа за висотою: вище лишається зверху, край різкий і нерівний
      float hk = 1. - ss(.03, .20, ft), b1 = w1 + (c1.a - uHB[k1].x) * uHB[k1].y * hk, b2 = w2 > .04 ? w2 + (c2.a - uHB[k2].x) * uHB[k2].y * hk : -9., b3 = w3 > .10 ? w3 + (c3.a - uHB[k3].x) * uHB[k3].y * hk : -9., mx = max(b1, max(b2, b3)) - mix(.11, 1., ss(.03, .25, ft)); b1 = max(b1 - mx, 0.) * step(.02, w1); b2 = max(b2 - mx, 0.); b3 = max(b3 - mx, 0.); if (hk < .02) { b1 = w1; b2 = w2; b3 = w3; } float bs = 1. / (b1 + b2 + b3 + 1e-5); b1 *= bs; b2 *= bs; b3 *= bs;
      c = tint(k1, c1.rgb, vP.y) * b1; if (b2 > 0.) c += tint(k2, c2.rgb, vP.y) * b2; if (b3 > 0.) c += tint(k3, c3.rgb, vP.y) * b3; rel = n1 * b1 + n2 * b2 + n3 * b3; rough = uLS[k1].z * b1 + uLS[k2].z * b2 + uLS[k3].z * b3;
      { float bg = (k1 == 0 ? b1 : 0.) + (k2 == 0 ? b2 : 0.) + (k3 == 0 ? b3 : 0.); c *= 1. - .42 * ss(.10, .55, gW[0]) * (1. - bg) * hk; }                       // земля під краєм трави темніша
#ifndef LITE
      if (ft < .011) { float q = ss(.011, .004, ft), l = log2(ft * 545.); vec2 qa = p * 2.13, qb = p.yx * 5.3 + .31; float z = (textureLod(uGN, qa, max(l, 0.)).r - textureLod(uGN, qa, max(l, 0.) + 2.6).r) * 1.5 + (textureLod(uGN, qb, max(l + 1.3, 0.)).b - textureLod(uGN, qb, max(l + 1.3, 0.) + 3.).b) * .8, gr = (uHB[k1].z * b1 + uHB[k2].z * b2 + uHB[k3].z * b3) * q, zx = dFdx(z), zy = dFdy(z), dt = gx.x * gy.y - gx.y * gy.x; c *= 1. + z * gr * .42; dt = sign(dt) * max(abs(dt), 1e-9); rel.xy -= clamp(vec2(zx * gy.y - zy * gx.y, zy * gx.x - zx * gy.x) / dt * .0007, -.5, .5) * gr; }   // піщинки й порошинки: лише під самими ногами
#endif
#ifdef LITE
      if (ft < .035) { float z = c1.a * b1 * uLS[k1].y * uLS[k1].w + c2.a * b2 * uLS[k2].y * uLS[k2].w + c3.a * b3 * uLS[k3].y * uLS[k3].w, zx = dFdx(z), zy = dFdy(z), dt = gx.x * gy.y - gx.y * gy.x; dt = sign(dt) * max(abs(dt), 1e-9); rel.xy = -clamp(vec2(zx * gy.y - zy * gx.y, zy * gx.x - zx * gy.x) / dt, -.9, .9) * ss(.030, .010, ft) * CK(.50, .25); }   // телефон: рельєф із висоти в альфі, без окремих нормалей
#endif
      gl = (k1 == 5 ? b1 : 0.) + (k2 == 5 ? b2 : 0.) + (k3 == 5 ? b3 : 0.); }
    vec2 g = -rel.xy;                                                                                                            // схил дрібного рельєфу (dh/dx, dh/dz)
#ifndef LITE
    if (nr || ft < .10) {
      if (gRel.y > 0. && gA.y < .6) { const float e = .55; vec2 q = vec2(textureLod(uGD, vec3(uv + vec2(e * .001, 0), 0), 0.).y, textureLod(uGD, vec3(uv + vec2(0, e * .001), 0), 0.).y) - gA.y; q /= max(length(q), .05); float dc = gRel.y + gM.y * .26, r = (dc - .80) / .30; g += q * (.42 * r * exp(-r * r) - .10 * ss(1.0, 1.5, dc) * ss(2.3, 1.7, dc)); ao *= 1. - .16 * gRel.x; }   // колії й валик на краю
      if (gl > .02 && dm.x < 8. ) { float t = abs(dm.y + gN.x * .16 + gM.y * .5), k = ss(.016 + ft * .7, .004, t) * ss(.9, .5, abs(dm.y)) * gl; c *= 1. - .72 * k; ao *= 1. - .5 * k; float pe = ss(.03 + ft, .0, abs(dm.x + gN.x * .05)) * gl; c *= 1. - .38 * pe; }   // поперечні тріщини, шов навколо латки
    }
#endif
    N = normalize(vec3(Ng.x, Ng.y, Ng.z) - vec3(g.x, 0., g.y) * .95); ao *= mix(1., rel.z, .9) * mix(.50, 1., gAO);
    // далі, ніж росте справжня трава, землю видно крізь неї: колір і розсіювання — як у трави
    float gf = ss(uTQ.x, uTQ.y, D) * cov * ss(.05, .30, gTall);
#ifdef LITE
    gf = max(gf, cov * CK(.86, .94));                                                                                                     // телефон малює мало стебел — решту трави вдає сама земля
#endif
    c = mix(c, grassCol(gDry, .45 + gN.x * .5), gf * .80) * mix(1., grassDim(gCov, gTall), gf); ao *= 1. - (1. - gf) * cov * mix(.24, .50, ss(.06, .34, gTall)); if (gWheat > 0.) c = mix(c, wheatCol(p), gWheat); cov *= gf;
    if (gWet > 0.) rough = mix(rough, .30, gWet * .8); }
  vec4 f = far > 0. ? textureGrad(uGF, uv, gx * .001, gy * .001) : textureLod(uGF, uv, 0.); if (far > 0.) { c = mix(c, f.rgb * f.rgb, far); cov = mix(cov, .6, far); }
  // світло
  vec3 PL = vP; if (D > 40.) PL.y = mix(vP.y, max(vP.y, hgtL(p) + .06), ss(40., 110., D));      // рідка сітка вдалині лежить трохи нижче справжньої — тінь шукаємо для справжньої висоти
  float nl = dot(N, uSunDir), s = nl > -.2 ? sunAt(PL, Ng) : 0.; vec4 q = ambO(PL, N); float bk = pow(sat(dot(-V, uSunDir)), 3.) * cov; vec3 S = uSunCol * s * (mix(max(nl, 0.), max(nl * .55 + .24, 0.), cov) + bk * .45), A = q.rgb * ao; S *= mix(1., ao, .35) * mix(.22 + .78 * f.a, .42 + .58 * f.a, far); A *= .78 + .22 * f.a;
  c *= S + A + flash(vP, N); gSun = lum(S) / (lum(S) + lum(A) + 1e-4);
#ifndef LITE
  float sp = far < 1. ? max(gWet * (1. - gSlab), max(gW[5], gW[7]) * .30) * (1. - far) : 0.; if (sp > .02) { float nv = max(dot(N, V), 1e-3), r = max(rough, .16); vec3 R = reflect(-V, N); R.y = abs(R.y); c += (envBRDF(vec3(.03), r, nv) * skySpec(R, r) * q.a * ao + uSunCol * s * sunSpec(N, V, vec3(.03), r)) * sp; }
#endif
#ifdef SHOW
  { soil(p, vP.y, E, ft); int w = SHOW; vec3 q = w == 1 ? vec3(gW[0], gW[3], gW[5]) + vec3(gW[4], gW[4], 0) * .5 : w == 2 ? vec3(gW[1], gW[2], gW[6]) : w == 3 ? vec3(gDry) : w == 4 ? vec3(gCov, gTall, gWheat) : w == 5 ? vec3(ft < .034, far, fS > .1) : w == 6 ? N * .5 + .5 : fract(vec3(gA.x, gA.y, gB.w)); o = vec4(q * .5, 1.); return; }
#endif
  o = outc(fog(c, vP)); }`;

/* ═════════ сітка ═════════ */
export async function createTerrain(ctx) {
  const { R, W, phone } = ctx, gd = await groundOf(ctx), QN = phone ? 8 : 16, L0 = 512 / QN, LV = Math.log2(L0) | 0, TILE = QN * HS, R0 = phone ? 84 : 158;                       // QN квадратів у плитці, LV — найгрубіший рівень
  // найнижча й найвища точка кожної плитки кожного рівня
  const lo = [], hi = []; for (let l = 0; l <= LV; l++) { const n = L0 >> l, a = new Float32Array(n * n).fill(1e9), b = new Float32Array(n * n).fill(-1e9); if (!l) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let y = 0; y <= QN; y++) for (let x = 0; x <= QN; x++) { const h = W.H[(j * QN + y) * 513 + i * QN + x], k = j * n + i; if (h < a[k]) a[k] = h; if (h > b[k]) b[k] = h; } else for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let q = 0; q < 4; q++) { const k = (j * 2 + (q >> 1)) * n * 2 + i * 2 + (q & 1), m = j * n + i; a[m] = min(a[m], lo[l - 1][k]); b[m] = max(b[m], hi[l - 1][k]); } lo.push(a); hi.push(b); }
  const V = new Uint8Array((QN + 1) * (QN + 1) * 4), I = []; for (let j = 0, k = 0; j <= QN; j++) for (let i = 0; i <= QN; i++, k += 4) { V[k] = i; V[k + 2] = j; } for (let j = 0; j < QN; j++) for (let i = 0; i < QN; i++) { const a = j * (QN + 1) + i, b = a + 1, c = a + QN + 1, d = c + 1; I.push(a, d, b, a, c, d); }
  const pos = new T3.InterleavedBufferAttribute(new T3.InterleavedBuffer(V, 4), 3, 0), idx = new T3.BufferAttribute(new Uint16Array(I), 1), CAP = max(L0 * L0, 1024), mk = () => { const b = new T3.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); b.setUsage(T3.DynamicDrawUsage); const g = new T3.InstancedBufferGeometry(); g.setAttribute('position', pos); g.setIndex(idx); g.setAttribute('aT', b); g.instanceCount = 0; return { b, g, a: b.array, n: 0, u: { start: 0, count: 0 } }; }, main = mk(), shad = mk();
  const LR = Array.from({ length: 6 }, () => new T3.Vector4()), info = gd.info, avg = info.map(q => new T3.Vector4(...(q.mean || [.18, .16, .12]), 1)), HB = [[.29, 1.45, .12], [.30, 1.2, .5], [.19, 1.9, .4], [.38, .85, 1], [.25, 1., .6], [.62, 1.3, .9], [.23, 1.2, .8], [.72, 1.2, .7]].map(q => new T3.Vector4(...q, 0)), Q = new T3.Vector4(48, 74, 0, 0), show = typeof location !== 'undefined' && +new URLSearchParams(location.search).get('gshow') || 0;
  const M = mat({ vs: VS, fsHead: GROUND + SOIL, fs: FS, uniforms: { ...gd.u, uLR: u(LR), uLS: u(info.map((q, i) => new T3.Vector4(1 / q.size, q.depth, q.rough || .9, RELIEF[i]))), uAvg: u(avg), uTQ: u(Q), uHB: u(HB) }, defines: show && show < 9 ? { SHOW: show } : {} }), D = castMat({ vs: VS, uniforms: { uLR: u(LR) }, side: T3.DoubleSide });
  const group = new T3.Group(), cast = new T3.Group(), m = new T3.Mesh(main.g, M), d = new T3.Mesh(shad.g, D); m.frustumCulled = d.frustumCulled = false; m.name = d.name = 'terrain'; m.matrixAutoUpdate = d.matrixAutoUpdate = false; group.add(m); cast.add(d);
  const rl = new Float32Array(LV + 1); let P = null, ex = 0, ey = 0, ez = 0, T = main, under = -1.2;
  function out(l, x, z, y0, y1) { const s = TILE * (1 << l), x1 = x + s, z1 = z + s; for (let k = 0; k < 6; k++) { const q = P[k], n = q.normal; if (n.x * (n.x > 0 ? x1 : x) + n.y * (n.y > 0 ? y1 : y0) + n.z * (n.z > 0 ? z1 : z) + q.constant < 0) return true; } return false; }
  function pick(l, i, j) { const n = L0 >> l, k = j * n + i, y0 = lo[l][k], y1 = hi[l][k], s = TILE * (1 << l), x = i * s, z = j * s; if (y1 < under || out(l, x, z, y0, y1)) return;
    if (l > 0) { const dx = max(x - ex, 0, ex - x - s), dy = max(y0 - ey, 0, ey - y1), dz = max(z - ez, 0, ez - z - s), r = rl[l - 1]; if (dx * dx + dy * dy + dz * dz < r * r) { const a = ex > x + s / 2 ? 1 : 0, b = ez > z + s / 2 ? 1 : 0; pick(l - 1, i * 2 + a, j * 2 + b); pick(l - 1, i * 2 + 1 - a, j * 2 + b); pick(l - 1, i * 2 + a, j * 2 + 1 - b); pick(l - 1, i * 2 + 1 - a, j * 2 + 1 - b); return; } }
    if (T.n >= CAP) return; const o = T.n++ * 4, a = T.a; a[o] = i * QN << l; a[o + 1] = j * QN << l; a[o + 2] = 1 << l; a[o + 3] = l; }
  const flush = () => { T.g.instanceCount = T.n; T.u.count = T.n * 4; const b = T.b; b.updateRanges.length = 0; b.updateRanges.push(T.u); b.needsUpdate = true; };
  return { name: 'terrain', order: 55, group, cast, near: null, ground: gd,
    update(V, view) { P = view.planes; ex = view.x; ey = view.y; ez = view.z;
      if (view.pass) { T = shad; T.n = 0; under = -9; rl.fill(1e9); pick(LV, 0, 0); flush(); return; }                       // тіні: завжди повна сітка
      T = main; T.n = 0; under = -1.2; const k = R0 * max(view.pxPerRad / 935, .5) * (phone ? 1 : .55 + .45 * view.lod); for (let l = 0; l <= LV; l++) { rl[l] = k * (1 << l); const e = min(l, 5); LR[e].set(rl[l] * .8, 1 / (rl[l] * .2), 0, 0); }
      pick(LV, 0, 0); flush(); const g = view.level >= 3 ? 90 : view.level === 2 ? 75 : view.level === 1 ? 45 : view.level === 0 ? 30 : 35; Q.set(g * .62, g * .98, 0, 0); if (show === 9) Q.set(.01, .02, 0, 0); },
    stats: () => main.n, dispose() { main.g.dispose(); shad.g.dispose(); M.dispose(); D.dispose(); gd.dispose(); CACHE.delete(R); } };
}
