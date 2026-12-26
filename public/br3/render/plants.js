/* ══════════════════════════════════════════════════════════════
   render/plants.js — усі дерева, підріст, кущі й живоплоти острова (W.obj, види 0–6 і 23; ~15 700 рослин).
     const P = await createPlants(ctx); stage.add(P);        ctx — як в ENGINE.md; картинки: tex/leaf_c.webp, leaf_n.webp, bark.webp
   Близько — сітки makePlant() трьох рівнів, далі — картинки-двійники: 40 знімків кожної моделі (8 сторін × 5 висот ока), зроблені раз у warm() з тих самих сіток.
   У знімку лежать колір, нормаль, глибина й затінення, а світло рахується щокадру тією самою функцією crown() і тією самою картою тіней, що й для сіток, —
   тому на межі «сітка → картинка» дерево не міняє ні яскравості, ні кольору.
   Швидкість: усі моделі лежать в одному буфері; порода × рівень — лише піддіапазон. Mesh має порожній drawRange, а справжнє малювання йде в onAfterRender одним
   «багатовикликом» WEBGL_multi_draw (нема розширення — цикл). Процесор дивиться на окремі рослини лише в клітинках (50 м) ближче за межу сіток.
   Порядок: стовбури → листя 0, 1, 2 рівня → картинки за клітинками від ока вдалину: закриті пікселі відпадають, не дійшовши до шейдера.
   Стовбур — укриття: до висоти STRAIGHT вісь сітки не відходить від осі циліндрів у колізіях далі ніж на 2,5 см (upright), товщина й висоти циліндрів — KIND[…].cyls у core/world.js.
   ══════════════════════════════════════════════════════════════ */
import { ATLAS } from '../build/trees.js';
import { KINDS, NM, NT, U, NA, NE, EL0, ELS, EL, thruPass, plainT } from '../build/plantwork.js'; import { job, one, ready as madeFile, KEEP } from '../build/pool.js';
import { mat, castMat, pass, draw, rt, G } from './glsl.js'; import { early } from './early.js';
const T3 = window.THREE, { PI, min, max, sqrt, sin, cos, floor, ceil, hypot, abs, round } = Math, cl = (v, a, b) => v < a ? a : v > b ? b : v, nap = () => new Promise(r => setTimeout(r, 0));

/* ───────── налаштування ───────── */
export const OPT = { md: true, bake: true, force: -1 };                  // для перевірок: без багатовиклику; без картинок; один рівень на все (0…2 — сітка, 3 — картинка)
// моделі, їхні назви й поправки кольору — build/plantwork.js: модель = порода × 3 + варіант, перші 15 — дерева
// межі рівнів (м, якість 2): кінець рівня 0, 1, 2 і пів ширини смуги, де один рівень переходить у другий
const LOD = { pc: { tree: [13, 48, 136], small: [10, 24, 74], band: [2, 6, 12] }, phone: { tree: [-9, 17, 72], small: [-9, 11, 32], band: [2, 3, 6] } }, FAR_SMALL = 300;   // сітка 2 рівня дешева (≈300 трикутників): до 150 м вона коштує +0,02 мс, а картинка поблизу видна як картинка
const FORCE = [[900, 910, 920], [-9, 900, 920], [-9, -8, 900], [-90, -80, -70]], TW = NA * NE * 2 + NE * 2 + 1, NB = 120, G1 = 20, CS = 50;
// яка частка пучків листя не кидає тіні: [дерево стоїть саме, у гущі лісу]. Крони моделей щільніші за справжні, а листок ще й просвічує — без цього в дубовому лісі чорно, як у підвалі, і не видно, хто там стоїть.
// Окреме дерево лишається з густою тінню. Неба затуляє ще менше (0,55 решти): розсіяне світло йде з усіх боків
const DROP = { pine: [0, .24], birch: [0, .48], oak: [.22, .74], poplar: [0, .3], apple: [.05, .3] };


/* ───────── де що росте ───────── */
function gather(W, M) {
  const O = W.obj, id = [], kind = []; for (let i = 0; i < O.n; i++) { const k = O.kind[i]; if (k <= 6 || k === 23) id.push(i); }
  const cell = i => cl(O.z[i] / CS | 0, 0, G1 - 1) * G1 + cl(O.x[i] / CS | 0, 0, G1 - 1), wave = (x, z) => sin(x * .043 + 1.3) + sin(z * .051 + .4) + sin((x + z) * .029 + 2.1);
  // підріст — тієї ж породи, що й дерева довкола
  const sort = new Uint8Array(CS * CS * 4), acc = new Map(); for (const i of id) if (O.kind[i] < 3) { const k = (O.x[i] / 12 | 0) + (O.z[i] / 12 | 0) * 100, a = acc.get(k) || [0, 0, 0]; a[O.kind[i]]++; acc.set(k, a); }
  const near = i => { const n = [0, 0, 0], a = O.x[i] / 12 | 0, b = O.z[i] / 12 | 0; for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const e = acc.get(a + p + (b + q) * 100); if (e) for (let c = 0; c < 3; c++) n[c] += e[c]; } const m = max(...n); return m ? n.indexOf(m) : 1 + (i & 1); };
  // тип куща — плямами: дрібнолистий, крупнолистий, а напівсухий зрідка (кожен шостий)
  const bt = (x, z, i) => (i * 7 % 41) < 6 ? 2 : wave(x, z) + ((i * 13 % 17) / 17 - .5) * 1.5 > 0 ? 1 : 0;
  const model = i => { const k = O.kind[i], v = O.var[i] % 3; return k < 5 ? k * 3 + v : k === 5 ? 15 + near(i) : k === 23 ? 27 + v : 18 + 3 * bt(O.x[i], O.z[i], i) + v; }, mo = new Map(id.map(i => [i, model(i)])), key = i => (mo.get(i) < NT ? 0 : 1) * 400 + cell(i); id.sort((a, b) => key(a) - key(b) || a - b);
  // як густо довкола: скільки дерев ближче 9 м
  const cg = new Map(), ck = (x, z) => (x / 9 | 0) + (z / 9 | 0) * 200, thin = new Float32Array(id.length); for (const i of id) if (O.kind[i] < 5) { const k = ck(O.x[i], O.z[i]), a = cg.get(k); a ? a.push(i) : cg.set(k, [i]); }
  id.forEach((i, q) => { const d = DROP[W.KIND ? W.KIND[O.kind[i]].name : KINDS[O.kind[i]]]; if (!d || O.kind[i] > 4) return; let c = -1; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) for (const e of cg.get(ck(O.x[i] + a * 9, O.z[i] + b * 9)) || []) if ((O.x[e] - O.x[i]) ** 2 + (O.z[e] - O.z[i]) ** 2 < 81) c++; thin[q] = d[0] + (d[1] - d[0]) * cl((c - 1.5) / 3.5, 0, 1); });
  const n = id.length, D = new Float32Array(n * 8), start = new Int32Array(801), box = new Float32Array(800 * 6).fill(1e9); for (let c = 0; c < 800; c++) for (let k = 3; k < 6; k++) box[c * 6 + k] = -1e9; for (const i of id) start[key(i) + 1]++; for (let c = 0; c < 800; c++) start[c + 1] += start[c];
  id.forEach((i, q) => { const m = mo.get(i), e = M[m], small = m >= NT, x = O.x[i], z = O.z[i], q1 = sin(i * 12.9898 + x * 78.233) * 43758.5453; let s = O.scale[i]; if (small && m > 17) s = min(s, .985 / e.y1);   // кущ не вищий за метр: за ним видно людину
    let gx = 0, gz = 0, y = O.y[i]; if (small) { const h = .7; gx = cl((W.hAt(x + h, z) - W.hAt(x - h, z)) / (2 * h), -.6, .6); gz = cl((W.hAt(x, z + h) - W.hAt(x, z - h)) / (2 * h), -.6, .6); y = W.hAt(x, z) - .02; }   // чагар лягає на схил, а не висить над ним
    D.set([x, y, z, O.yaw[i], s, m, q1 - floor(q1), round((gx + .64) * 1600) + 2048 * round((gz + .64) * 1600)], q * 8); const b = key(i) * 6, r = e.r * s, h = e.y1 * s; box[b] = min(box[b], x - r); box[b + 1] = min(box[b + 1], y); box[b + 2] = min(box[b + 2], z - r); box[b + 3] = max(box[b + 3], x + r); box[b + 4] = max(box[b + 4], y + h); box[b + 5] = max(box[b + 5], z + r); });
  return { n, D, start, box, thin };
}

/* ───────── шейдери ───────── */
const HEAD_I = `#define SC .000666666667
in vec4 aP, aN, aC, aW; in vec2 aU; uniform sampler2D uI; uniform int uB[${NB}]; vec4 iA, iB;
#ifdef MD
#define DRAW gl_DrawID
#else
#define DRAW 0
#endif
// своє місце: номер у списку = початок піддіапазону + номер екземпляра. Чагар зсунуто за нахилом землі
vec3 inst() { int i = uB[DRAW] + gl_InstanceID; ivec2 t = ivec2((i & 63) * 2, i >> 6); iA = texelFetch(uI, t, 0); iB = texelFetch(uI, t + ivec2(1, 0), 0); vec3 q = rotY(aP.xyz * SC * iB.x, iA.w); float g = floor(iB.w / 2048.); q.y += dot(q.xz, vec2(iB.w - g * 2048., g) / 1600. - .64); return q + iA.xyz; }
// вітер: близько видно, як ходять гілки й тремтить лист, далі 15 м — лише подих (до 2 см), далі 40 м нічого
vec3 windy(vec3 P, float d, float fl) { if (d > 40. || aW.x + fl < .01) return P; vec3 q = sway(P, aW.x * iB.x * mix(.085, .012, smoothstep(5., 17., d)), aW.y); float f = .011 * fl * (1. - smoothstep(5., 15., d)); return P + q + vec3(sin(uTime * 5.3 + P.x * 9. + aW.y * 40.), sin(uTime * 4.3 + P.z * 9. + aW.y * 31.), sin(uTime * 4.7 + P.y * 7.)) * f; }
`;
/* світло крони. n — вигнута назовні нормаль крони, x — косинус кута «око — листок — сонце», s — скільки сонця дійшло, A — розсіяне світло, ao — затінення всередині крони.
   Листок тонкий: до ока повернута або освітлена сторона (f), або просвічена (b) — середнє за всіма нахилами листя рахується точно (фазова функція ламбертової кулі) */
const CROWN = `const vec3 THRU = vec3(1.04, 1.12, .52);
vec3 crown(vec3 n, float x, float s, vec3 A, float ao, float thk) { float v = sat(dot(n, uSunDir) * .62 + .38), q = .212 + .122 * x * x, k = sat(-x); vec3 T = THRU * thk, d = mix((q + .333 * x + (q - .333 * x) * T) * mix(.55, 1.45, v), (.72 + T * (.84 * k * k)) * v, .35); return uSunCol * (d * (s * .90) + vec3(.96, 1.02, .62) * (.170 * ao * (.45 + .55 * v))) + A * (ao * (1. + .5 * THRU.g * thk)); }
float stat1(vec3 P) { vec3 q = shX(P); vec2 c = (q.xy - uSSM.xy) * uSSM.zw; return c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. ? 1. : SHT(uSS, vec3(c, (uSSD.x - q.z - .25) * uSSD.z)); }
`;
const SHV = '#define SHT(t, v) texture(t, v)\n', SHF = '#define SHT(t, v) textureLod(t, v, 0.)\n';   // ANGLE (Direct3D 11) не вміє textureLod для тіні у вершинному шейдері, а texture() там і так бере рівень 0
const LEAF = `uniform sampler2D uLeaf;
// край листка: зблизька різкий, а де листок менший за піксель — альфа й є часткою пікселя, яку він закриває (хвоя лишається пухнастою, а не злипається в плями)
float edge(float a, vec2 u) { vec2 x = dFdx(u) * 1024., y = dFdy(u) * 1024.; float l = .5 * log2(max(dot(x, x), dot(y, y)) + 1e-6), q = smoothstep(.1, 1.1, l); return sat((a - .5) / mix(clamp(fwidth(a), .02, 1.), 1., q) + .5 + .5 * q * a); }   // + .5·a: далека крона щільніша, щоб між листям не блимало яскраве небо
// пучок, повернутий до ока ребром, зникає листок за листком, а не блідне: напівпрозора картка на тлі неба видна як сизе пір'я
float melt(float k, vec2 u) { return k > .995 ? 1. : smoothstep(-.09, .09, k * 1.18 - .09 - vnoise(u)); }
`;
const BARK = `uniform sampler2DArray uBark, uBarkN;
// колір кори: у сосни вгорі рудий тон притишено; унизу бруд, з півночі мох
const vec3 BM[3] = vec3[3](vec3(.112, .088, .069), vec3(.478, .441, .391), vec3(.120, .106, .087));
vec3 barkCol(vec3 u, vec3 tint, float y, vec3 N, vec2 w, float sd, float n, float thin, float near) { if (u.z > 2.5) return tint * vec3(.29, .23, .15); int l = int(u.z + .5); vec3 c = mix(BM[l], max(srgb(texture(uBark, u, thin * 6.).rgb), vec3(.050, .042, .034)), .80) * ((1. + .55 * thin) * mix(1., .74 + .52 * vnoise(vec2(w.x * 2.6, w.y * .62) + sd * 13.), l == 1 ? .45 : 1.));
  if (near > 0.) c *= mix(1., clamp(lum(srgb(texture(uBark, vec3(u.xy * vec2(3.7, 3.1) + .37, u.z)).rgb)) / lum(BM[l]), .35, 1.5), near); c = c * mix(vec3(lum(tint)), tint, .82) * (l == 0 ? vec3(.80, .84, .86) : vec3(1.)); float side = .5 + .5 * dot(N.xz, vec2(.35, -.94)), birch = step(.5, u.z) * step(u.z, 1.5);
  if (birch > .5) { float e = vnoise(vec2(w.x * 9., w.y * 2.2) + sd * 7.) * .62 + vnoise(vec2(w.x * 31., w.y * 5.) + sd * 3.) * .38, q = smoothstep(.46, .54, .5 + (.62 - y) * .55 + (e - .5) * 1.5) * smoothstep(1.9, .9, y); c = mix(c, vec3(.088, .078, .068) * (.35 + 1.1 * n), q * .90); }   // у старих берез низ чорний і потрісканий
  float m = smoothstep(.52, .80, side * .62 + n * .52 - y * .16) * (1. - birch * .45); c = mix(c, vec3(.086, .104, .036) * (.6 + .8 * n), m * .70); float d = smoothstep(.50, .02, y + (n - .5) * .34); return mix(c, c * .50 + vec3(.052, .042, .028) * (.5 + n), d * .75); }
float barkN(vec2 w, float sd) { return vnoise(w * 7. + sd * 31.) * .55 + vnoise(w * 23. + sd * 17.) * .45; }
`;
/* Стовбур не «стоїть на землі», а виходить із неї: біля самої землі він ширшає лапами коріння, нижні сантиметри вкриває та сама підстилка, що й довкола (колір із карти землі),
   і світло на них падає, як на землю. Висоту рахуємо від справжньої землі під цією вершиною, тому на схилі все теж сходиться */
const VS_WOOD = `const vec2 BS[3] = vec2[3](vec2(2., 1.5), vec2(1., 1.), vec2(2., 1.4)); uniform sampler2D uGF;
out vec3 vP, vN, vA, vC; out vec2 vU; out vec4 vY; out vec4 vG; out float vT; flat out vec3 vF;
void main() { vec3 P = inst(); float d = distance(uEye, P), gy = aP.y * SC * iB.x, e = 0.; vN = rotY(aN.xyz, iA.w);
  if (aW.w > .5 && d < 70.) { gy = P.y - hgt(P.xz); e = exp(-max(gy, 0.) * 8.); float a = atan(aN.x, aN.z) + iB.y * 6.283, q = .5 + .5 * sin(a * 3. + iB.y * 40. + 1.4 * sin(a * 2. + iB.y * 23.)); P += vec3(vN.x, 0., vN.z) * (e * iB.x * length(aP.xz) * SC * (.05 + .42 * q * q)); }
  vP = windy(P, d, 0.);
#ifndef CAST
  // де небо затулене кронами, звідти світить саме листя: зеленкувате, з усіх боків (1 − видимість неба)
  int l = int(aP.w); vU = aU * vec2(4., 96.) * BS[min(l, 2)] + fract(iB.y * vec2(7.13, 3.77)); vC = aC.rgb * 1.9921875; vec4 A = ambO(vP, vN); vA = A.rgb + uSunCol * vec3(.044, .050, .023) * (1. - A.a); vF = vec3(aP.w, iB.z, iB.y); vT = aW.z; vY = vec4(gy, d, aC.a, e);
  vG = vec4(0.); if (aW.w > .5) { vec3 g = textureLod(uGF, iA.xz * .001, 1.).rgb; vG = vec4(g * g, 1.); }
#endif
  gl_Position = projectionMatrix * (viewMatrix * vec4(vP, 1.)); }`;
const SUNW = `
// сонце на корі: гладкий фільтр 5×5 дев'ятьма змішаними вибірками — без зерна (на корі воно виглядало б як тканина)
float sunW(vec3 P, vec3 N) {
#ifdef LITE
  return sunAt(P, N);
#else
  if (dot(N, uSunDir) <= 0.) return 0.; if (uDSOn > .5) { vec3 q = shX(P + N * .012); vec2 k = clamp(shK(N), -4., 4.); for (int i = 0; i < 2; i++) { vec2 c = (q.xy - uDSM[i].xy) * uDSM[i].zw, e = min(c, 1. - c); float m = min(e.x, e.y); if (m < .006) continue;
    float z = (uDSD[i].x - q.z - uDSD[i].w) * uDSD[i].z, px = uDSD[i].y, a = 0.; vec2 kz = k * uDSD[i].z / uDSM[i].zw, t = c / px, b = floor(t + .5); float s = t.x + .5 - b.x, r = t.y + .5 - b.y; b = (b - .5) * px;
    vec3 uw = vec3(4. - 3. * s, 7., 1. + 3. * s), vw = vec3(4. - 3. * r, 7., 1. + 3. * r), u = vec3((3. - 2. * s) / uw.x - 2., (3. + s) / uw.y, s / uw.z + 2.) * px, v = vec3((3. - 2. * r) / vw.x - 2., (3. + r) / vw.y, r / vw.z + 2.) * px;
    for (int j = 0; j < 3; j++) for (int l = 0; l < 3; l++) { vec2 g = clamp(b + vec2(u[l], v[j]), .002, .998); a += uw[l] * vw[j] * textureLod(uDS, vec3(g.x * .5 + float(i) * .5, g.y, z - dot(g - c, kz)), 0.); } a /= 144.; return i == 0 || m > .06 ? a : mix(shStatic(P, N), a, smoothstep(.006, .06, m)); } } return shStatic(P, N);
#endif
}
`;
const FS_WOOD = SUNW + `in vec3 vP, vN, vA, vC; in vec2 vU; in vec4 vY, vG; in float vT; flat in vec3 vF; layout(location = 0) out vec4 o;
void main() { vec3 Ng = normalize(vN), N = Ng, V = normalize(uEye - vP), u = vec3(vU, vF.x); vec2 w = vec2(vU.x, vP.y); float n = barkN(w, vF.z), cav = 1., nl, s; vec3 al = barkCol(u, vC, vY.x, Ng, w, vF.z, n, vT, .42 * smoothstep(5., 1.5, vY.y) * (1. - vT)), c, D, A;
  float ft = vG.a > .5 ? smoothstep(.15, .01, vY.x + (n - .5) * .20) : 0.;
  if (vY.y < 28.) { vec4 h = texture(uBarkN, u); N = bump(Ng, vP, vU, (h.xy * 2. - 1.) * ((1. - smoothstep(18., 28., vY.y)) * (1. - max(ft, vT)))); cav = mix(h.z, 1., max(ft, vT)); }
  if (ft > 0.) { al = mix(al, vG.rgb * (.72 + .5 * n), ft); N = normalize(N + vec3(0., 1.1 * ft, 0.)); }
  nl = sat(dot(N, uSunDir)); s = nl <= 0. ? 0. : vY.y < 28. ? sunW(vP, Ng) : stat1(vP + Ng * .15 + uSunDir * .55);
  D = uSunCol * (s * nl * mix(.72, 1., cav)); A = vA * (mix(.35, 1., vY.z) * mix(.66, 1., cav) * mix(1., .80, vY.w)); c = al * (D + A + flash(vP, N)); gSun = lum(D) / (lum(D) + lum(A) + 1e-4);
#ifndef LITE
  if (vY.y < 28. && s > 0.) c += uSunCol * (s * cav * (1. - ft)) * sunSpec(N, V, vec3(.03), .74);
#endif
  o = outc(fog(c, vP));
#ifdef FADING
  // перехід між рівнями: новий спершу з'являється повністю, аж тоді зникає старий — ні дірок, ні крапок (частку пікселя ділять зразки згладжування)
  float a = vF.y > 0. ? smoothstep(0., .5, vF.y) : smoothstep(0., .5, -vF.y);
  if (ft > 0.) a *= smoothstep(-.35, .35, (vY.x + .012) * 22. - vnoise(vP.xz * 34.) * .9 - vnoise(vP.xz * 95.) * .7);   // низ сходить у підстилку рваним краєм
  if (a < .03) discard; o.a = a + (grain() - .5) * a * (1. - a);
#endif
}`;
/* листя рівня 0: кожен листок світиться сам — нахил і товщина з leaf_n.webp */
const TOP = `float top() { return aU.x < .48 && aU.y > .2515 && aU.y < .626 ? max(aW.z - .55, 0.) * 2.2222 : 1.; }   // верх звислого пучка (клітинки берези в атласі) тане, а не сходить рівним зрізом
`;
const VS_LEAF = TOP + `#ifdef CAST
uniform float uSky;   // G.uBake: 1 — рахується видимість неба, 0 — тінь сонця
#endif
out vec3 vP, vN, vA; out vec2 vU; out vec4 vC; out vec2 vK;
void main() { vec3 P = inst(); float f = iB.z, k = abs(f) > .999 ? 1. : f > 0. ? sat((f * 1.15 - aW.w) / .15) : sat((aW.w - (1. + f) * 1.15 + .15) / .15);
#ifdef CAST
  float th = max(iB.z - 1., 0.); if (aN.w < (uSky > .5 ? 1. - (1. - th) * .55 : th)) k = 0.;   // пучки, що пропускають світло (DROP)
#else
  k *= smoothstep(.85, 1.6, distance(uEye, P));   // лист просто перед очима не розмазується на пів екрана
#endif
  if (k <= 0.) { gl_Position = vec4(0., 0., 2., 1.); return; } vK = vec2(k, top()); vP = windy(P, distance(uEye, P), aW.z); vU = aU;
#ifndef CAST
  vN = rotY(aN.xyz, iA.w); vC = vec4(aC.rgb * 1.9921875, aC.a); vA = ambO(vP, vN).rgb;
#endif
  gl_Position = projectionMatrix * (viewMatrix * vec4(vP, 1.)); }`;
const FS_LEAF = `
#ifdef CALM
#define SOFT .85   /* телефон: крона світиться цілою масою, а не кожним листком окремо */
#else
#define SOFT 0.
#endif
in vec3 vP, vN, vA; in vec2 vU; in vec4 vC; in vec2 vK; layout(location = 0) out vec4 o; uniform sampler2D uLeafN;
float sunL(vec3 P) { vec3 q = shX(P); if (uDSOn > .5) for (int i = 0; i < 2; i++) { vec2 c = (q.xy - uDSM[i].xy) * uDSM[i].zw, e = min(c, 1. - c); if (min(e.x, e.y) < .006) continue; float z = (uDSD[i].x - q.z - .05) * uDSD[i].z, r = uDSD[i].y * 1.4; c = vec2(c.x * .5 + float(i) * .5, c.y); return .25 * (textureLod(uDS, vec3(c + vec2(r * .25, r), z), 0.) + textureLod(uDS, vec3(c + vec2(-r * .5, r * .5), z), 0.) + textureLod(uDS, vec3(c + vec2(r * .5, -r * .5), z), 0.) + textureLod(uDS, vec3(c + vec2(-r * .25, -r), z), 0.)); } return stat1(P); }
void main() { vec4 t = texture(uLeaf, vU); vec3 V = normalize(uEye - vP), fn = normalize(cross(dFdx(vP), dFdy(vP))); float g = dot(fn, V), a; if (g < 0.) { fn = -fn; g = -g; } a = edge(t.a, vU) * melt(smoothstep(.07, .38, g) * vK.x * smoothstep(.02, .24, vK.y), vU * 44.); if (a < .03) discard;
  vec3 al = mix(srgb(t.rgb), srgb(textureLod(uLeaf, vU, 5.).rgb), SOFT) * vC.rgb, m = texture(uLeafN, vU).xyz, n = normalize(vN), ln = normalize(mix(bump(fn, vP, vU, m.xy * 2. - 1.), n, SOFT)), T = THRU * m.z; float ao = vC.a, s = sunL(vP + uSunDir * .05), nl = dot(ln, uSunDir), v = sat(dot(n, uSunDir) * .62 + .38), k = sat(-dot(V, uSunDir));
  vec3 d = mix((nl > 0. ? vec3(1) : T) * (abs(nl) * mix(.55, 1.45, v)), (.72 + T * (.84 * k * k)) * v, .35), c = al * (uSunCol * (d * (s * .90) + vec3(.96, 1.02, .62) * (.170 * ao * (.45 + .55 * v))) + vA * (ao * (1. + .5 * T) * (1. + .22 * ln.y)) + flash(vP, n) * .8);
#ifndef LITE
  if (nl > 0.) c += uSunCol * min(sunSpec(ln, V, vec3(.035), .50) * (s * .16 * smoothstep(.05, .55, g)), .030);
#endif
  gSun = 1.; o = outc(fog(c, vP)); o.a = a; }`;
/* рівні 1 і 2: сонце, тінь, небо й туман — у вершинах, на піксель лишається одна картинка */
const VS_FAR = TOP + `out vec3 vP, vL; out vec2 vU; out vec4 vG; out vec2 vK;
void main() { vec3 P = inst(); float f = iB.z, k = abs(f) > .999 ? 1. : f > 0. ? sat((f * 1.15 - aW.w) / .15) : sat((aW.w - (1. + f) * 1.15 + .15) / .15); if (k <= 0.) { gl_Position = vec4(0., 0., 2., 1.); return; } vK = vec2(k, top()); float d = distance(uEye, P); vP = windy(P, d, aW.z); vU = aU;
  vec3 n = normalize(rotY(aN.xyz, iA.w)), e = (uEye - vP) / d; vL = aC.rgb * 1.9921875 * (crown(n, dot(e, uSunDir), .94 * stat1(vP + uSunDir * .1), ambO(vP, n).rgb, aC.a, (aP.w - 100.) * .001) + flash(vP, n) * .8); vG = vec4(fogCol(-e), fogAmt(vP));
  gl_Position = projectionMatrix * (viewMatrix * vec4(vP, 1.)); }`;
const FS_FAR = `in vec3 vP, vL; in vec2 vU; in vec4 vG; in vec2 vK; layout(location = 0) out vec4 o;
void main() { vec4 t = texture(uLeaf, vU); vec3 fn = cross(dFdx(vP), dFdy(vP)); float g = abs(dot(fn, normalize(uEye - vP))) * inversesqrt(dot(fn, fn) + 1e-20), a = edge(t.a, vU) * melt(smoothstep(.12, .36, g) * vK.x * smoothstep(.02, .24, vK.y), vU * 26.); if (a < .03) discard; gSun = 1.; o = outc(mix(srgb(t.rgb) * vL, vG.rgb, vG.a)); o.a = a; }`;

/* ── картинки-двійники ── вершини нема: усе за gl_VertexID (рослина × 8 кутів контуру) */
const OCT = `vec3 od(vec2 e) { e = e * 2. - 1.; vec3 n = vec3(e.x, 1. - abs(e.x) - abs(e.y), e.y); float t = max(-n.y, 0.); n.xz += vec2(n.x >= 0. ? -t : t, n.z >= 0. ? -t : t); return normalize(n); }
vec2 oe(vec3 n) { n /= abs(n.x) + abs(n.y) + abs(n.z); vec2 e = n.xz; if (n.y < 0.) e = (1. - abs(e.yx)) * vec2(e.x >= 0. ? 1. : -1., e.y >= 0. ? 1. : -1.); return e * .5 + .5; }
`;
const VS_CARD = `uniform sampler2D uI, uK; uniform vec4 uCd, uCs; const float ELV[${NE}] = float[${NE}](${EL.map(e => e.toFixed(6)).join(', ')});
out vec3 vP, vAu, vAs; out vec4 vQ0, vQ1, vG; out vec2 vZ; flat out vec4 vR0, vB0, vR1, vB1, vF, vH; flat out float vT;
// точка картки у площині знімка (a, r) та нахил променя: місце на глибині h = xy + h·zw
vec4 ray(int a, int r, vec3 l, vec3 e, out vec2 dz) { float z = float(a) * .785398163, w = ELV[r], sz = sin(z), cz = cos(z), se = sin(w), ce = cos(w); mat3 F = mat3(cz, -se * sz, ce * sz, 0., ce, se, -sz, -se * cz, ce * cz); vec3 p = F * l, d = p - F * e; vec2 k = d.xy / d.z; dz = vec2(p.z, length(d) / max(-d.z, .1 * length(d))); return vec4(p.xy - p.z * k, k); }
void main() { int id = gl_VertexID >> 3, c = gl_VertexID & 7; ivec2 t = ivec2((id & 63) * 2, id >> 6); vec4 A = texelFetch(uI, t, 0), B = texelFetch(uI, t + ivec2(1, 0), 0); int m = int(B.y); float s = B.x; vec4 I = texelFetch(uK, ivec2(${TW - 1}, m), 0); if (m < 3) { vec3 q = uEye - A.xyz; float l = length(q); s *= 1. + .20 * smoothstep(.5, .9, q.y / l) * smoothstep(180., 420., l); }
  bool sm = m >= ${NT}; float D = sm ? uCd.z : uCd.x, b = sm ? uCd.w : uCd.y, d = length(vec3(A.x - uEye.x, clamp(uEye.y, A.y, A.y + I.y * s) - uEye.y, A.z - uEye.z)), f = smoothstep(0., .6, (d - D + b) / (2. * b)); if (sm) f *= 1. - smoothstep(.75, 1., d / uCs.y);
  if (f <= 0.) { gl_Position = vec4(0., 0., 2., 1.); return; }
  vec3 C = A.xyz + vec3(0., I.x * s, 0.), e = uEye - C; float az = atan(e.x, e.z), el = atan(e.y, length(e.xz)), ec = clamp(el, -.3, 1.5), sa = sin(az), ca = cos(az), se = sin(ec), ce = cos(ec); vec3 R = vec3(ca, 0., -sa), Uw = vec3(-se * sa, ce, -se * ca);
  float q = clamp((el - ELV[0]) * ${(180 / PI / ELS).toFixed(6)}, 0., ${NE - 1}.); int r0 = int(q + .5), lo = min(int(q), ${NE - 2}), k = c >> 1; float dq = q - float(r0), ql = q - float(lo);
  int cx = ${NA * NE * 2} + lo * 2; vec4 p0 = mix(texelFetch(uK, ivec2(cx, m), 0), texelFetch(uK, ivec2(cx + 2, m), 0), ql), p1 = mix(texelFetch(uK, ivec2(cx + 1, m), 0), texelFetch(uK, ivec2(cx + 3, m), 0), ql); vec2 g = k == 0 ? p0.xy : k == 1 ? p0.zw : k == 2 ? p1.xy : p1.zw; vP = C + (R * ((c & 1) == 0 ? -g.y : g.y) + Uw * g.x) * s;
  // найближчий знімок і сусід, у який він переходить (за стороною або за висотою ока)
  float ka = (az - A.w) * 1.27323954; ka -= floor(ka * .125) * 8.; float kr = floor(ka + .5), da = ka - kr, wa = smoothstep(.34, .66, abs(da)), wq = smoothstep(.34, .66, abs(dq)); int a0 = int(kr) & 7, a1 = a0, r1 = r0; if (wa >= wq) a1 = (a0 + (da > 0. ? 1 : 7)) & 7; else r1 = clamp(dq > 0. ? r0 + 1 : r0 - 1, 0, ${NE - 1});
  float yc = cos(A.w), ys = sin(A.w); vec3 l = (vP - C) / s, le = e / s; l = vec3(yc * l.x - ys * l.z, l.y, ys * l.x + yc * l.z); le = vec3(yc * le.x - ys * le.z, le.y, ys * le.x + yc * le.z); vec2 z1; vQ1 = ray(a1, r1, l, le, z1); vQ0 = ray(a0, r0, l, le, vZ); vZ *= vec2(s, 1.);
  int x0 = (r0 * ${NA} + a0) * 2, x1 = (r1 * ${NA} + a1) * 2; vR0 = texelFetch(uK, ivec2(x0, m), 0); vB0 = texelFetch(uK, ivec2(x0 + 1, m), 0); vR1 = texelFetch(uK, ivec2(x1, m), 0); vB1 = texelFetch(uK, ivec2(x1 + 1, m), 0);
  vT = I.w; float w = length(e) / (uCs.x * s) * uCs.z; vF = vec4(max(wa, wq), log2(vR0.z / vB0.z * w), log2(vR1.z / vB1.z * w), f); vec3 V = normalize(uEye - vP); vH = vec4(yc, ys, s * I.z, dot(normalize(e), uSunDir)); vAu = ambO(vP, vec3(0., 1., 0.)).rgb; vAs = ambO(vP, normalize(vec3(V.x, .15, V.z))).rgb; vG = vec4(fogCol(-V), fogAmt(vP)); gl_Position = projectionMatrix * (viewMatrix * vec4(vP, 1.)); }`;
const FS_CARD = `in vec3 vP, vAu, vAs; in vec4 vQ0, vQ1, vG; in vec2 vZ; flat in vec4 vR0, vB0, vR1, vB1, vF, vH; flat in float vT; layout(location = 0) out vec4 o; uniform sampler2D uPC, uPN;
// один знімок: глибина (згладжена — форма гілок, а не кожен листок) зсуває картинку так, як її видно з цього місця
vec4 pic(vec4 Q, vec4 r, vec4 b, float l, out vec4 g) { float h = 0.; vec2 k, u;
#ifndef LITE
  if (l < 2.6) for (int i = 0; i < 2; i++) { k = clamp((Q.xy + h * Q.zw - b.xy) / b.zw, 0., 1.); h = (textureLod(uPN, r.xy + k * r.zw, max(l, 2.6)).z * 2. - 1.) * vH.z; }
#endif
  k = (Q.xy + h * Q.zw - b.xy) / b.zw; u = r.xy + clamp(k, 0., 1.) * r.zw; l = clamp(l, 0., 4.5); g = textureLod(uPN, u, l); vec4 c = textureLod(uPC, u, l); vec2 i = step(abs(k - .5), vec2(.5)); c.a *= i.x * i.y; return c; }
// тінь на кроні: чотири вибірки за пів метра — як у сіток, де її рахують вершини, а не кожен піксель
float sunC(vec3 P) {
#ifdef LITE
  return stat1(P);
#else
  vec3 q = shX(P); vec2 c = (q.xy - uSSM.xy) * uSSM.zw; if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1.) return 1.; float z = (uSSD.x - q.z - .25) * uSSD.z, r = .55 * uSSM.z; return .25 * (textureLod(uSS, vec3(c + vec2(r * .4, r), z), 0.) + textureLod(uSS, vec3(c + vec2(-r, r * .4), z), 0.) + textureLod(uSS, vec3(c + vec2(r, -r * .4), z), 0.) + textureLod(uSS, vec3(c + vec2(-r * .4, -r), z), 0.));
#endif
}
void main() { vec4 g, c = pic(vQ0, vR0, vB0, vF.y, g); if (vF.x > .02) { vec4 g1, c1 = pic(vQ1, vR1, vB1, vF.z, g1); float w0 = c.a * (1. - vF.x), w1 = c1.a * vF.x, w = w0 + w1; c = vec4((c.rgb * w0 + c1.rgb * w1) / (w + 1e-4), w); g = (g * w0 + g1 * w1) / (w + 1e-4); }
  // картинку розтягнуто (телефон, приціл): край стовбура рівний, а не розмитий
  
#ifdef CALM
  { vec4 q = textureLod(uPC, vR0.xy + clamp((vQ0.xy - vB0.xy) / vB0.zw, 0., 1.) * vR0.zw, 4.); c.rgb = mix(c.rgb, q.rgb, .7 * step(.1, q.a)); }      // далеке дерево — одна м'яка пляма зелені, а не тисяча іскор
#endif
  vec3 al = c.rgb * c.rgb; float lf = smoothstep(.64, .52, al.b / max(al.g, 1e-3)) * smoothstep(1.55, 1.30, al.r / max(al.g, 1e-3)), mg = sat(-vF.y * .9); if (mg > 0.) c.a = mix(c.a, smoothstep(.28, .72, c.a), mg * (1. - lf));
  // здалеку згори (карта, парашут) між рідкими кронами сосон рудіють стовбури й підстилка: там крони щільніші, а деревина темніша
  vec3 ev = uEye - vP; float el = length(ev), up = smoothstep(.5, .9, ev.y / el) * smoothstep(180., 420., el);
  float a = mix(sat(c.a * 1.35), sqrt(c.a), up) * vF.w; if (a < .03) discard; vec3 n = od(g.xy);
#ifdef CALM
  n = normalize(mix(n, vec3(0., .75, .66), .5));
#endif
  n = vec3(vH.x * n.x + vH.y * n.z, n.y, vH.x * n.z - vH.y * n.x); float ao = g.w, s = .94 * sunC(vP + normalize(uEye - vP) * (((g.z * 2. - 1.) * vH.z - vZ.x) * vZ.y) + uSunDir * mix(.75, .15, lf));   // справжня точка на промені ока, а не на площині картки; стовбур не затіняє сам себе (тексель карти більший за нього)
  vec3 A = mix(vAs, vAu, n.y * .5 + .5), L = crown(n, vH.w, s, A, ao, vT); if (lf < 1.) { L = mix(uSunCol * (s * sat(dot(n, uSunDir))) + A * ao, L, lf); al *= mix(1., .34, up * (1. - lf)); } if (vT < .2) al *= 1. - .06 * up * lf; gSun = 1.; o = outc(mix(al * L, vG.rgb, vG.a)); o.a = a + (ign(gl_FragCoord.xy) - .5) * .45 * a * (1. - a); }`;

/* ───────── багатовиклик ───────── */
class Multi {   // список піддіапазонів спільного індексного буфера: початок, скільки, екземплярів, з якого номера у списку
  constructor(cap) { this.n = 0; this.tri = 0; this.c = new Int32Array(cap); this.o = new Int32Array(cap); this.i = new Int32Array(cap); this.b = new Int32Array(cap); }
  clear() { this.n = this.tri = 0; }
  add(start, count, inst, base) { if (!count || !inst || this.n >= this.c.length) return; const k = this.n++; this.c[k] = count; this.o[k] = start * 4; this.i[k] = inst; this.b[k] = base; this.tri += count / 3 * inst; }
}

/* шейдери наперед (early.js) */
const extMD = (m, md) => { if (md) m.vertexShader = '#extension GL_ANGLE_multi_draw : require\n#define MD\n' + m.vertexShader; return m; }, CUTL = { fsHead: 'uniform sampler2D uCut; in vec2 vU;\n', cut: 'if (texture(uCut, vU).r < .5) discard;' };
export const bakes = E => { E.pass(READ(0)); E.pass(READ(1)); };
export const looks = E => { const md = OPT.md ? E.R.getContext().getExtension('WEBGL_multi_draw') : null, m = o => E.add(extMD(mat({ vlight: true, ...o }), md)), w = { vsHead: HEAD_I, vs: VS_WOOD, fsHead: SHF + CROWN + BARK, fs: FS_WOOD }; m(w); m({ ...w, fsHead: '#define FADING\n' + w.fsHead }); if (!E.lite) m({ vsHead: HEAD_I, vs: VS_LEAF, fsHead: LEAF + SHF + CROWN, fs: FS_LEAF }); m({ vsHead: HEAD_I + SHV + CROWN, vs: VS_FAR, fsHead: LEAF, fs: FS_FAR }); E.add(extMD(castMat({ vsHead: HEAD_I, vs: VS_WOOD }), md)); E.add(extMD(castMat({ vsHead: HEAD_I, vs: VS_LEAF, ...CUTL }), md)); E.mat({ vlight: true, vs: VS_CARD, fsHead: OCT + SHF + CROWN, fs: FS_CARD }); early(E.R, 'plants shots', shots); };

export async function createPlants(ctx) {
  const { R, W, phone, tex } = ctx, gl = R.getContext(), md = OPT.md ? gl.getExtension('WEBGL_multi_draw') : null, cfg = phone ? LOD.phone : LOD.pc, T0 = performance.now(), TM = {};
  const { M, K, FR } = await one('plants', { phone: !!phone }), P = gather(W, M), N = P.n; TM.сітки = Math.round(performance.now() - T0); await nap();

  /* картинки */
  const [lc, ln, bark] = await Promise.all([tex.plain('leaf_c.webp', { mips: false }), tex.plain('leaf_n.webp', { aniso: 2 }), tex.layers('bark.webp', { n: 3, size: 1, depth: [.034, .006, .030] }), early(R, 'plants bakes', bakes)]);
  // колір — із чесною часткою покриття в кожному рівні; для тіней окремо лише альфа, підсилена так, щоб прорізи не «з'їдались»
  let leaf = lc, cutT = lc, TH = null; if (!lc.userData.missing) { const w = lc.image.width, F = phone && madeFile('leaf-lite') ? await madeFile('leaf-lite').catch(() => null) : null, own = !F || F.w !== w, nm = !own || ln.userData.missing ? Promise.resolve(null) : readBack(R, ln, w, w, true), px = own ? await readBack(R, lc, w, w) : null, [q, cut] = !own ? [F.q, F.cut] : await Promise.all([nm.then(nm => job('leaf', { px, nm, w, soft: OPT.soft })), job('cut', { px, w })]), dt = (mp, f, q) => { const t = new T3.DataTexture(mp[0].data, w, w, f, T3.UnsignedByteType); t.mipmaps = mp; t.generateMipmaps = false; t.minFilter = T3.LinearMipmapLinearFilter; t.magFilter = T3.LinearFilter; t.anisotropy = q; t.unpackAlignment = 1; t.needsUpdate = true; R.initTexture(t); return t; };
    if (own) KEEP('leaf', { w, q, cut }); TH = q.T; leaf = dt(q.leaf, T3.RGBAFormat, phone ? 2 : 4); cutT = dt(cut, T3.RedFormat, 1); lc.dispose(); } thruPass(M, K, TH || plainT()); TM.лист = Math.round(performance.now() - T0); await nap();

  /* списки: 64 рослини в рядку, по два тексели */
  const list = rows => { const a = new Float32Array(rows * 512), t = new T3.DataTexture(a, 128, rows, T3.RGBAFormat, T3.FloatType); t.minFilter = t.magFilter = T3.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; R.initTexture(t); return { a, t, rows }; };
  const LM = list(64), LC = list(ceil(N / 64) + 1), LS = list(ceil(N / 64)); LS.a.set(P.D); for (let i = 0; i < N; i++) { const o = i * 8; LS.a[o + 4] = P.D[o + 4]; LS.a[o + 5] = P.D[o + 5]; } LS.t.needsUpdate = true;
  const send = (L, n) => { if (!n) return; R.state.activeTexture(gl.TEXTURE0); R.state.bindTexture(gl.TEXTURE_2D, R.properties.get(L.t).__webglTexture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 128, ceil(n / 64), gl.RGBA, gl.FLOAT, L.a, 0); };

  /* сітки */
  const geo = new T3.BufferGeometry(), at = (k, a, n, q) => geo.setAttribute(k, new T3.BufferAttribute(a, n, q)); at('aP', K.aP, 4, false); at('aN', K.aN, 4, true); at('aU', K.aU, 2, true); at('aC', K.aC, 4, true); at('aW', K.aW, 4, true); geo.setIndex(new T3.BufferAttribute(K.I, 1)); geo.setDrawRange(0, 0);
  // колір землі під стовбуром — з карти, яку раз малює terrain.js (нема її — просто бура підстилка)
  let ground = null; try { ground = (await (await import('./terrain.js')).groundOf(ctx)).u.uGF; } catch {} if (!ground || !ground.value) { const t = new T3.DataTexture(new Uint8Array([66, 58, 42, 255]), 1, 1); t.needsUpdate = true; ground = { value: t }; }
  const u = { uLeaf: { value: leaf }, uLeafN: { value: ln }, uBark: { value: bark.c }, uBarkN: { value: bark.n } }, ext = m => extMD(m, md), IM = { value: LM.t }, IC = { value: LC.t };
  const wood = o => ext(mat({ vlight: true, vsHead: HEAD_I, vs: VS_WOOD, fsHead: SHF + CROWN + BARK, fs: FS_WOOD, uniforms: { uI: IM, uGF: ground, ...u }, ...o })), Mw = wood({}), Mv = wood({ a2c: true, fsHead: '#define FADING\n' + SHF + CROWN + BARK }), Mn = ext(mat({ vlight: true, vsHead: HEAD_I, vs: VS_LEAF, fsHead: LEAF + SHF + CROWN, fs: FS_LEAF, a2c: true, side: T3.DoubleSide, uniforms: { uI: IM, ...u } })), Mf = ext(mat({ vlight: true, vsHead: HEAD_I + SHV + CROWN, vs: VS_FAR, fsHead: LEAF, fs: FS_FAR, a2c: true, side: T3.DoubleSide, uniforms: { uI: IM, ...u } }));
  const Cw = ext(castMat({ vsHead: HEAD_I, vs: VS_WOOD, uniforms: { uI: IC, uGF: ground } })), Cl = ext(castMat({ vsHead: HEAD_I, vs: VS_LEAF, ...CUTL, uniforms: { uI: IC, uCut: { value: cutT }, uSky: G.uBake || { value: 0 } } }));
  const group = new T3.Group(), cast = new T3.Group(), mesh = (g, m, q, to, order, name) => { const o = new T3.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order; o.name = 'plants ' + name; o.onAfterRender = q; to.add(o); return o; };
  const uB = m => { const p = R.properties.get(m).currentProgram; if (p._uB === undefined) { const e = p.getUniforms().map.uB; p._uB = e ? e.addr : null; } return p._uB; };
  const fire = L => (r, s, c, g, m) => { const n = L.n; if (!n) return; const a = uB(m); if (md) { gl.uniform1iv(a, L.b, 0, n); md.multiDrawElementsInstancedWEBGL(gl.TRIANGLES, L.c, 0, gl.UNSIGNED_INT, L.o, 0, L.i, 0, n); R.info.render.calls++; } else for (let k = 0; k < n; k++) { gl.uniform1i(a, L.b[k]); gl.drawElementsInstanced(gl.TRIANGLES, L.c[k], gl.UNSIGNED_INT, L.o[k], L.i[k]); R.info.render.calls++; } R.info.render.triangles += L.tri; };
  const Lw = new Multi(NB), Lv = new Multi(NB), L0 = new Multi(NB), L1 = new Multi(NB), Sw = new Multi(NB), Sl = new Multi(NB), Lp = new Multi(810); mesh(geo, Mw, fire(Lw), group, 40, 'стовбури'); mesh(geo, Mv, fire(Lv), group, 40.5, 'стовбури: зміна рівня'); if (!phone) mesh(geo, Mn, fire(L0), group, 41, 'листя 0'); mesh(geo, Mf, fire(L1), group, 42, 'листя 1–2'); mesh(geo, Cw, fire(Sw), cast, 0, 'тінь стовбурів'); mesh(geo, Cl, fire(Sl), cast, 0, 'тінь листя');

  /* картинки-двійники: таблиця знімків і матеріал; самі знімки — у warm() */
  const tab = new Float32Array(TW * NM * 4), tabT = new T3.DataTexture(tab, TW, NM, T3.RGBAFormat, T3.FloatType); tabT.minFilter = tabT.magFilter = T3.NearestFilter; tabT.needsUpdate = true;
  const ci = new Uint32Array(N * 18), ct = [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4, 4, 5, 7, 4, 7, 6]; for (let i = 0; i < N; i++) for (let k = 0; k < 18; k++) ci[i * 18 + k] = i * 8 + ct[k]; const cg = new T3.BufferGeometry(); cg.setIndex(new T3.BufferAttribute(ci, 1)); cg.setDrawRange(0, 0);
  const uc = { uI: { value: LS.t }, uK: { value: tabT }, uPC: { value: null }, uPN: { value: null }, uCd: { value: new T3.Vector4(60, 6, 44, 4) }, uCs: { value: new T3.Vector4(816, FAR_SMALL, 2048, 0) } }, Mc = mat({ vlight: true, vs: VS_CARD, fsHead: OCT + SHF + CROWN, fs: FS_CARD, a2c: true, side: T3.DoubleSide, uniforms: uc });
  const cards = mesh(cg, Mc, () => { const n = Lp.n; if (!n) return; if (md) { md.multiDrawElementsWEBGL(gl.TRIANGLES, Lp.c, 0, gl.UNSIGNED_INT, Lp.o, 0, n); R.info.render.calls++; } else for (let k = 0; k < n; k++) { gl.drawElements(gl.TRIANGLES, Lp.c[k], gl.UNSIGNED_INT, Lp.o[k]); R.info.render.calls++; } R.info.render.triangles += Lp.tri; }, group, 43, 'картинки');

  /* ───────── відбір ───────── */
  const { D, start, box, thin } = P, F = new Float64Array(24), CAP = 64 * 64, eB = new Uint8Array(LC.rows * 64), eI = new Int32Array(LC.rows * 64), eF = new Float32Array(LC.rows * 64), cnt = new Int32Array(NM * 6), pos = new Int32Array(NM * 6), HR = new Float32Array(NM * 3), cc = new Int32Array(800), cd = new Float32Array(800), bn = new Int32Array(66); let ne = 0;
  M.forEach((m, i) => { HR[i * 3] = m.y1 / 2; HR[i * 3 + 1] = hypot(m.r, m.y1 / 2) + .2; HR[i * 3 + 2] = m.y1; });
  const planes = v => { for (let k = 0; k < 6; k++) { const q = v.planes[k]; F[k * 4] = q.normal.x; F[k * 4 + 1] = q.normal.y; F[k * 4 + 2] = q.normal.z; F[k * 4 + 3] = q.constant; } };
  const outBox = b => { for (let k = 0; k < 24; k += 4) { const x = F[k], y = F[k + 1], z = F[k + 2]; if (x * (x > 0 ? box[b + 3] : box[b]) + y * (y > 0 ? box[b + 4] : box[b + 1]) + z * (z > 0 ? box[b + 5] : box[b + 2]) + F[k + 3] < 0) return true; } return false; };
  const outBall = (x, y, z, r) => { for (let k = 0; k < 24; k += 4) if (F[k] * x + F[k + 1] * y + F[k + 2] * z + F[k + 3] < -r) return true; return false; };
  const put = (m, l, i, f, cap) => { if (ne >= cap) return; const b = (f < 1 && f > -1 ? l + 3 : l) * NM + m; eB[ne] = b; eI[ne] = i; eF[ne++] = f; cnt[b]++; };
  // список → текстура, відсортована за рівнем і моделлю; піддіапазони → багатовиклики
  function pack(L, wood, fade, near, far) { let s = 0; for (let b = 0; b < NM * 6; b++) { pos[b] = s; s += cnt[b]; } const a = L.a; for (let k = 0; k < ne; k++) { const o = pos[eB[k]]++ * 8, q = eI[k] * 8; a[o] = D[q]; a[o + 1] = D[q + 1]; a[o + 2] = D[q + 2]; a[o + 3] = D[q + 3]; a[o + 4] = D[q + 4]; a[o + 5] = D[q + 6]; a[o + 6] = eF[k]; a[o + 7] = D[q + 7]; } send(L, ne);
    wood.clear(); fade.clear(); near.clear(); far.clear(); s = 0; for (let l = 0; l < 6; l++) for (let m = 0; m < NM; m++) { const n = cnt[l * NM + m]; if (!n) continue; const r = (m * 3 + l % 3) * 4; (l > 0 && l < 3 ? wood : fade).add(K.R[r], K.R[r + 1], n, s); (l % 3 ? far : near).add(K.R[r + 2], K.R[r + 3], n, s); s += n; cnt[l * NM + m] = 0; } st.n = ne; ne = 0; }
  const st = { n: 0, cells: 0 };

  function update(V, view) {
    planes(view); const ex = view.x, ey = view.y, ez = view.z, pz = view.pass;
    if (pz) {   // тіні: карта острова (все, раз) і два рухомі квадрати
      const cap = LC.rows * 64, lt = phone ? 2 : pz === 3 ? 2 : 1, ls = phone || pz === 3 ? 2 : 1; for (let c = 0; c < 800; c++) { const i0 = start[c], i1 = start[c + 1]; if (i0 === i1 || pz > 1 && outBox(c * 6)) continue; for (let i = i0; i < i1; i++) { const q = i * 8, m = D[q + 5], s = D[q + 4]; if (pz > 1 && outBall(D[q], D[q + 1] + HR[m * 3] * s, D[q + 2], HR[m * 3 + 1] * s)) continue; put(m, m < NT ? lt : ls, i, 1 + thin[i], cap); } } pack(LC, Sw, Sw, Sl, Sl); return; }
    const z = view.lod * cl(Math.pow(view.pxPerRad / 816, .8), .8, 3.2), fo = OPT.force, t = fo < 0 ? cfg.tree : FORCE[fo], w = fo < 0 ? cfg.small : FORCE[fo], bd = cfg.band, vis = cards.visible; uc.uCd.value.set(t[2] * z, bd[2] * z, w[2] * z, bd[2] * z); const fs = FAR_SMALL * view.lod * max(1, view.pxPerRad / 816) * (view.map ? 9 : 1); uc.uCs.value.set(view.pxPerRad, fs, api.atlas ? api.atlas.size : 2048, 0); let nc = 0;
    for (let c = 0; c < 800; c++) {
      const i0 = start[c], i1 = start[c + 1]; if (i0 === i1) continue; const b = c * 6; if (outBox(b)) continue; const small = c >= 400, dx = max(box[b] - ex, 0, ex - box[b + 3]), dy = max(box[b + 1] - ey, 0, ey - box[b + 4]), dz = max(box[b + 2] - ez, 0, ez - box[b + 5]), dn = sqrt(dx * dx + dy * dy + dz * dz), A = small ? w : t, end = (A[2] + bd[2]) * z; if (small && dn > fs) continue;
      if (vis) { const fx = max(abs(box[b] - ex), abs(box[b + 3] - ex)), fz = max(abs(box[b + 2] - ez), abs(box[b + 5] - ez)); const n0 = max(0, A[2] - bd[2]) * z; if (fx * fx + fz * fz + dy * dy > n0 * n0) { cc[nc] = c; cd[nc++] = dn; } }
      if (dn > end) continue; const a0 = A[0] * z, a1 = A[1] * z, a2 = A[2] * z, b0 = bd[0] * z, b1 = bd[1] * z, b2 = bd[2] * z;
      for (let i = i0; i < i1; i++) { const q = i * 8, x = D[q], y = D[q + 1], zz = D[q + 2], m = D[q + 5], s = D[q + 4], ry = ey < y ? y - ey : ey > y + HR[m * 3 + 2] * s ? ey - y - HR[m * 3 + 2] * s : 0, d = sqrt((x - ex) * (x - ex) + ry * ry + (zz - ez) * (zz - ez)); if (d >= end || outBall(x, y + HR[m * 3] * s, zz, HR[m * 3 + 1] * s)) continue;
        if (d < a0 - b0) put(m, 0, i, 1, CAP); else if (d < a0 + b0) { const f = (d - a0 + b0) / (2 * b0); put(m, 0, i, f - 1, CAP); put(m, 1, i, max(f, .001), CAP); } else if (d < a1 - b1) put(m, 1, i, 1, CAP); else if (d < a1 + b1) { const f = (d - a1 + b1) / (2 * b1); put(m, 1, i, f - 1, CAP); put(m, 2, i, max(f, .001), CAP); } else if (d < a2 - b2) put(m, 2, i, 1, CAP); else { let f = (d - a2 + b2) / (2 * b2); f = cl((f - .4) / .6, 0, 1); f = f * f * (3 - 2 * f); if (f < 1) put(m, 2, i, f > 0 ? f - 1 : 1, CAP); } }
    }
    pack(LM, Lw, Lv, L0, L1);
    // клітинки картинок — від ока вдалину (кошики по 16 м)
    bn.fill(0); for (let k = 0; k < nc; k++) bn[min(64, cd[k] / 16 | 0) + 1]++; for (let k = 0; k < 65; k++) bn[k + 1] += bn[k]; Lp.n = nc; Lp.tri = 0; for (let k = 0; k < nc; k++) { const j = bn[min(64, cd[k] / 16 | 0)]++, c = cc[k], n = start[c + 1] - start[c]; Lp.c[j] = n * 18; Lp.o[j] = start[c] * 72; Lp.tri += n * 6; } st.cells = nc;
  }

  /* ───────── знімки ───────── */
  async function warm() {
    const t0 = performance.now(); if (!OPT.bake) { cards.visible = false; return; }
    const A = await (shot || live()); uc.uPC.value = A.color; uc.uPN.value = A.normal; tabT.needsUpdate = true; Object.assign(TM, A.TM); api.key = shotKey(K); TM.знімки = Math.round(performance.now() - t0); api.atlas = A;
  }
  const live = () => bake({ R, M, K, FR, geo, u, tab, phone }), shot = !OPT.bake ? null : phone && !globalThis.BR3_LIVE_SHOTS ? ready({ R, K, tab, tex, data: ctx.data, FR }).catch(e => { console.warn('знімки дерев:', e.message); return live(); }) : live(); if (shot) shot.catch(() => {});   // знімаємо одразу, а не в самому кінці: поки решта сцени чекає на свої моделі, відеокарта вільна
  TM.разом = Math.round(performance.now() - T0);
  const api = { name: 'plants', order: 40, group, cast, near: null, update, warm, TM, st, n: N, info: () => ({ рослин: N, вершин: K.nv, списком: st.n, клітинок: st.cells, діапазонів: Lw.n + Lv.n + L0.n + L1.n + Lp.n, ...TM }), cfg, lists: { Lw, Lv, L0, L1, Lp, Sw, Sl }, mats: { Mw, Mv, Mn, Mf, Mc }, models: M, dispose() { geo.dispose(); cg.dispose(); for (const m of [Mw, Mv, Mn, Mf, Mc, Cw, Cl]) m.dispose(); for (const t of [LM.t, LC.t, LS.t, tabT, leaf, cutT, ln, bark.c]) t.dispose(); if (bark.target) bark.target.dispose(); if (api.atlas) api.atlas.dispose(); } };
  return api;
}

// картинка з відеопам'яті → байти без множення на альфу
const READ = scale => 'uniform sampler2D uT; uniform vec2 uS; layout(location = 0) out vec4 o; void main() { o = ' + (scale ? 'textureLod(uT, gl_FragCoord.xy / uS, 0.)' : 'texelFetch(uT, ivec2(gl_FragCoord.xy), 0)') + '; }';
function readBack(R, t, w, h, scale) { const q = new T3.WebGLRenderTarget(w, h, { type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false }), m = pass(READ(scale), { uT: { value: t }, uS: { value: new T3.Vector2(w, h) } }), px = new Uint8Array(w * h * 4); draw(R, m, q); R.setRenderTarget(null); m.dispose(); return R.readRenderTargetPixelsAsync(q, 0, 0, w, h, px).then(() => { q.dispose(); return px; }); }

/* ══════ знімальний майданчик: 30 моделей × 40 поглядів → два атласи з власними рівнями зменшення ══════
   color:  rgb — корінь із лінійного кольору, a — яку частку тексела закриває рослина (іде в alpha to coverage — крона рідшає з відстанню правильно, без мерехтіння)
   normal: rg — нормаль моделі (октаедр), b — глибина відносно площини знімка, a — затінення всередині крони */
const SHOTV = `in vec4 aP, aN, aC, aW; in vec2 aU; out float vT; ` + TOP + ` uniform vec3 uR, uU, uF, uC; uniform vec4 uX; uniform float uZ; out vec3 vP, vN; out vec4 vC; out vec2 vU; flat out float vL; flat out float vI; out float vD; void main() { vT = aP.w > 2.5 ? top() : 1.; vI = aP.w > 2.5 ? aW.w : aW.z; vP = aP.xyz * .000666666667; vec3 p = vP - uC, q = vec3(dot(p, uR), dot(p, uU), dot(p, uF)); vN = aN.xyz; vC = vec4(aC.rgb * 1.9921875, aC.a); vL = aP.w; vU = aP.w > 2.5 ? aU : aU * vec2(4., 96.) * vec2(aP.w > .5 && aP.w < 1.5 ? 1. : 2., aP.w > .5 && aP.w < 1.5 ? 1. : 1.45); vD = q.z / uZ; gl_Position = vec4((q.xy - uX.xy) / uX.zw * 2. - 1., -vD, 1.); }`;
const SHOTF = `uniform sampler2D uLeaf; uniform vec3 uF; flat in float vI; float bayer(ivec2 p) { int x = p.x ^ p.y, y = p.y; return (float((x & 1) << 3 | (y & 1) << 2 | (x & 2) | (y & 2) >> 1) + .5) / 16.; } in float vT; in vec3 vP, vN; in vec4 vC; in vec2 vU; flat in float vL; in float vD; layout(location = 0) out vec4 o; layout(location = 1) out vec4 b; void main() { if (vP.y < -.06) discard; vec3 al; if (vL > 2.5) { vec4 t = texture(uLeaf, vU); vec3 f = normalize(cross(dFdx(vP), dFdy(vP))); if (t.a * smoothstep(.02, .24, vT) * smoothstep(.07, .38, abs(dot(f, uF))) < fract(bayer(ivec2(gl_FragCoord.xy)) + vI * 7.31)) discard; al = srgb(t.rgb) * vC.rgb; } else al = barkCol(vec3(vU, vL), vC.rgb, vP.y, normalize(vN), vec2(vU.x, vP.y), .5, barkN(vec2(vU.x, vP.y), .5), vI, 0.); o = vec4(sqrt(al), 1.); b = vec4(oe(normalize(vN)), vD * .5 + .5, vC.a); }`;
const SHRINK = S => OCT + `uniform sampler2D uA, uB; uniform vec2 uO; layout(location = 0) out vec4 o; layout(location = 1) out vec4 b; void main() { ivec2 p = (ivec2(gl_FragCoord.xy) - ivec2(uO)) * ${S}; vec4 s = vec4(0); vec3 n = vec3(0); vec2 g = vec2(0); for (int j = 0; j < ${S}; j++) for (int i = 0; i < ${S}; i++) { vec4 c = texelFetch(uA, p + ivec2(i, j), 0); if (c.a < .5) continue; vec4 q = texelFetch(uB, p + ivec2(i, j), 0); s += vec4(c.rgb * c.rgb, 1.); n += od(q.xy); g += q.zw; } float a = s.a / ${S * S}.;
    if (s.a < .5) for (int j = -8; j < ${S + 8}; j += 2) for (int i = -8; i < ${S + 8}; i += 2) { ivec2 k = p + ivec2(i, j); if (k.x < 0 || k.y < 0) continue; vec4 c = texelFetch(uA, k, 0); if (c.a < .5) continue; vec4 q = texelFetch(uB, k, 0); s += vec4(c.rgb * c.rgb, 1.); n += od(q.xy); g += q.zw; }
    if (s.a < .5) { o = vec4(.27, .30, .18, 0.); b = vec4(.5, .5, .5, .6); return; } o = vec4(sqrt(s.rgb / s.a), a); b = vec4(oe(normalize(n + vec3(0., 1e-4, 0.))), g / s.a); }`;
const LEVEL = q => OCT + `uniform sampler2D uA, uB; uniform int uL; layout(location = 0) out vec4 o; void main() { ivec2 p = ivec2(gl_FragCoord.xy) * 2; vec4 s = vec4(0); vec3 n = vec3(0); float a = 0.; for (int k = 0; k < 4; k++) { ivec2 e = p + ivec2(k & 1, k >> 1); vec4 c = texelFetch(uA, e, uL); float w = c.a + .002; a += c.a; ${q ? 'vec4 b = texelFetch(uB, e, uL); n += od(b.xy) * w; s += vec4(b.zw, 0., 1.) * w;' : 's += vec4(c.rgb * c.rgb, 1.) * w;'} } o = ${q ? 'vec4(oe(normalize(n + vec3(0., 1e-5, 0.))), s.xy / s.a)' : 'vec4(sqrt(s.rgb / s.a), a * .25)'}; }`;
const shots = E => { E.mat({ vs: SHOTV, fsHead: OCT + BARK, fs: SHOTF }); E.pass(SHRINK(E.lite ? 3 : 4)); E.pass(LEVEL(0)); E.pass(LEVEL(1)); };
function levels(R, at, AT, want) {
  const gl = R.getContext(), mip = q => pass(LEVEL(q), { uA: { value: at.textures[0] }, uB: { value: at.textures[1] }, uL: { value: 0 } }), P0 = mip(0), P1 = mip(1), tmp = []; let alpha = null;
  for (let l = 1; AT >> l >= 32; l++) { const n = AT >> l; for (const [q, p] of [[0, P0], [1, P1]]) { const t = new T3.WebGLRenderTarget(n, n, { type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false, minFilter: T3.NearestFilter, magFilter: T3.NearestFilter }); p.uniforms.uL.value = l - 1; p.uniformsNeedUpdate = true; draw(R, p, t); R.setRenderTarget(t); if (want && l === 1 && !q) { const px = new Uint8Array(n * n * 4); alpha = R.readRenderTargetPixelsAsync(t, 0, 0, n, n, px).then(() => px); R.setRenderTarget(t); } R.state.activeTexture(gl.TEXTURE0); R.state.bindTexture(gl.TEXTURE_2D, R.properties.get(at.textures[q]).__webglTexture); gl.copyTexSubImage2D(gl.TEXTURE_2D, l, 0, 0, 0, 0, n, n); tmp.push(t); } }
  return { alpha, free() { for (const t of tmp) t.dispose(); P0.dispose(); P1.dispose(); } };
}
/* телефон: знімки лежать готовими файлами. 1200 знімків — це 2400 перемикань кадру, і відеокарта айфона робила їх 5–7 с щоразу наново.
   plants_shots-lite.webp — колір, під ним покриття; plants_shotn-lite.webp — чотири сірі чверті: нормаль x, нормаль y, глибина, затінення (без альфи: Safari множить на неї колір); data/shots-lite.bin — ключ сіток і таблиця.
   Змінили дерева, листя чи кору — перезніміть: node tools/br3_plantshots.mjs. Ключ не збігся або файла нема — знімаємо на місці, як на ПК */
const COMPOSE = `uniform sampler2D uA, uB; uniform int uN; layout(location = 0) out vec4 o; layout(location = 1) out vec4 b; void main() { ivec2 p = ivec2(gl_FragCoord.xy); float a = texelFetch(uA, p + ivec2(0, uN), 0).r; o = vec4(texelFetch(uA, p, 0).rgb, a < .012 ? 0. : a); b = vec4(texelFetch(uB, p, 0).r, texelFetch(uB, p + ivec2(uN, 0), 0).r, texelFetch(uB, p + ivec2(0, uN), 0).r, texelFetch(uB, p + uN, 0).r); }`;
const filed = E => { E.pass(COMPOSE); E.pass(LEVEL(0)); E.pass(LEVEL(1)); };
export const shotKey = K => { let h = 2166136261; for (const v of [K.aP.length, K.aU.length, K.I.length, ...K.R]) h = Math.imul(h ^ v, 16777619); return h >>> 0; };   // лише кількості й діапазони: самі вершини в Safari можуть різнитись на одиницю
async function ready({ R, K, tab, tex, data, FR }) {
  const t0 = performance.now(), [d, A, B] = await Promise.all([data.bin('shots-lite.bin'), tex.plain('plants_shots-lite.webp', { mips: false }), tex.plain('plants_shotn-lite.webp', { mips: false }), early(R, 'plants filed', filed)]), H = new Uint32Array(d, 0, 2), n = H[1];
  if (H[0] !== shotKey(K) || d.byteLength !== 8 + tab.byteLength || A.userData.missing || B.userData.missing) throw new Error('знімки дерев застаріли');
  const at = new T3.WebGLRenderTarget(n, n, { count: 2, type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter, magFilter: T3.LinearFilter }), m = pass(COMPOSE, { uA: { value: A }, uB: { value: B }, uN: { value: n } }), au = R.autoClear; R.autoClear = false; R.setRenderTarget(at); for (const t of at.textures) t.generateMipmaps = false; draw(R, m, at);
  const lev = levels(R, at, n, false); R.setRenderTarget(null); R.autoClear = au; lev.free(); m.dispose(); for (const t of [A, B]) { t.dispose(); if (t.image && t.image.close) t.image.close(); } tab.set(new Float32Array(d, 8));
  return { color: at.textures[0], normal: at.textures[1], size: n, frames: FR, TM: { зФайла: round(performance.now() - t0) }, target: at, dispose() { at.dispose(); } };
}
async function bake({ R, M, K, FR, geo, u, tab, phone }) {
  const gl = R.getContext(), S = phone ? 3 : 4, AT = phone ? 1536 : 2048, RK = phone ? [1.5, .84, .6, .5, .45] : [1, .84, .74, .68, .64], TM = {}, t0 = performance.now(), lv = phone ? 1 : 0;
  // розкладка полицями; дрібність — найбільша, що ще вміщується. Рівень ока — чіткіше, згори — грубіше
  const order = FR.slice().sort((a, b) => b.h * RK[b.r] * (b.k < NT ? 1 : SK) - a.h * RK[a.r] * (a.k < NT ? 1 : SK)), lay = q => { let x = 0, y = 0, row = 0; for (const f of order) { const s = q * RK[f.r] * (f.k < NT ? 1 : SK); f.s = s; f.pw = ceil(f.w * s) + 2; f.ph = ceil(f.h * s) + 2; const aw = (f.pw + 6 + 7) & ~7, ah = (f.ph + 6 + 7) & ~7; if (x + aw > AT) { x = 0; y += row; row = 0; } if (y + ah > AT) return false; f.px = x + 3; f.py = y + 3; x += aw; row = max(row, ah); } return true; };
  let lo = 1, hi = 40; for (let k = 0; k < 14; k++) { const q = (lo + hi) / 2; lay(q) ? lo = q : hi = q; } lay(lo); TM.пікселівНаМетр = +lo.toFixed(1); let sw = 0, sh = 0; for (const f of FR) { sw = max(sw, f.pw); sh = max(sh, f.ph); }
  const two = (w, h, mips, depth) => { const t = new T3.WebGLRenderTarget(w, h, { count: 2, type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: depth, generateMipmaps: mips, minFilter: mips ? T3.LinearMipmapLinearFilter : T3.NearestFilter, magFilter: mips ? T3.LinearFilter : T3.NearestFilter }); return t; };
  const big = two(sw * S, sh * S, false, true), at = two(AT, AT, true, false), sc = new T3.Scene(), cam = new T3.Camera(), g = new T3.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); g.setIndex(geo.index); sc.matrixWorldAutoUpdate = false; cam.matrixWorldAutoUpdate = false;
  const v3 = () => ({ value: new T3.Vector3() }), ub = { uR: v3(), uU: v3(), uF: v3(), uC: v3(), uX: { value: new T3.Vector4() }, uZ: { value: 1 }, ...u };
  const Mb = mat({ side: T3.DoubleSide, uniforms: ub, vs: SHOTV, fsHead: OCT + BARK, fs: SHOTF });
  const mb = new T3.Mesh(g, Mb); mb.frustumCulled = false; sc.add(mb);
  const Md = pass(SHRINK(S), { uA: { value: big.textures[0] }, uB: { value: big.textures[1] }, uO: { value: new T3.Vector2() } });
  await early(R, 'plants shots', shots); const cc = new T3.Color(); let au, ca; const on = () => { au = R.autoClear; R.getClearColor(cc); ca = R.getClearAlpha(); R.autoClear = false; R.setClearColor(0, 0); }, off = () => { R.setRenderTarget(null); R.autoClear = au; R.setClearColor(cc, ca); }; on(); R.setRenderTarget(at); for (const t of at.textures) t.generateMipmaps = false; R.clear(true, false, false); let nd = 0;
  big.scissorTest = at.scissorTest = true; for (const f of FR) { const m = M[f.k], r = (f.k * 3 + lv) * 4, w = f.pw * S, h = f.ph * S; big.viewport.set(0, 0, w, h); big.scissor.set(0, 0, w, h); R.setRenderTarget(big); R.clear(true, true, false); ub.uR.value.fromArray(f.R); ub.uU.value.fromArray(f.U); ub.uF.value.fromArray(f.F); ub.uC.value.set(0, m.cy, 0); const X = f.x - 1 / f.s, Y = f.y - 1 / f.s; f.bw = f.pw / f.s; f.bh = f.ph / f.s; f.bx = X; f.by = Y; ub.uX.value.set(X, Y, f.bw, f.bh); ub.uZ.value = m.Z; g.setDrawRange(K.R[r], K.R[r + 1] + K.R[r + 3]); Mb.uniformsNeedUpdate = true; R.render(sc, cam);
    at.viewport.set(f.px, f.py, f.pw, f.ph); at.scissor.set(f.px, f.py, f.pw, f.ph); Md.uniforms.uO.value.set(f.px, f.py); Md.uniformsNeedUpdate = true; draw(R, Md, at); if (++nd % 120 === 0) { gl.flush(); off(); await nap(); on(); } }
  TM.знято = Math.round(performance.now() - t0);
  // рівні зменшення: колір і нормаль — із вагою покриття, саме покриття — чесне середнє
  const lev = levels(R, at, AT, true); let alpha = lev.alpha;
  R.setRenderTarget(null); R.autoClear = au; R.setClearColor(cc, ca); alpha = await alpha; lev.free(); big.dispose(); g.dispose(); Mb.dispose(); Md.dispose();
  // таблиця: місце знімка в атласі, його межі в метрах, контур
  const put = (k, x, a) => tab.set(a, (k * TW + x) * 4); for (const f of FR) { const x = (f.r * NA + f.a) * 2; put(f.k, x, [f.px / AT, f.py / AT, f.pw / AT, f.ph / AT]); put(f.k, x + 1, [f.bx, f.by, f.bw, f.bh]); }
  const CT = await job('contour', { alpha, AT, FR: FR.map(({ k, r, by, bh, py, ph, px, pw, bx, bw, s }) => ({ k, r, by, bh, py, ph, px, pw, bx, bw, s })) }); M.forEach((m, k) => { for (let r = 0; r < NE; r++) { const c = CT[k * NE + r], x = NA * NE * 2 + r * 2; put(k, x, c.slice(0, 4)); put(k, x + 1, c.slice(4)); } put(k, TW - 1, [m.cy, m.y1, m.Z, m.thru]); });
  TM.рівні = Math.round(performance.now() - t0); return { color: at.textures[0], normal: at.textures[1], size: AT, frames: FR, TM, target: at, dispose() { at.dispose(); } };
}
const SK = 1.7;                                      // дрібність знімків: рівень ока … майже згори; дрібне (кущі, підріст) — чіткіше

