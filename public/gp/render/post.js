/* ══════════════════════════════════════════════════════════════
   render/post.js — «телекамера»: усе, що стається зі світлом між сценою і екраном.
   Порядок кадру:
     hdr (стиснуте світло, згладжені краї) → resolve(): чисте світло в lin → [fx.js малює туди іскри й дим] → finish():
     1. підготовка: тремтіння гарячого повітря; для кожної точки — розмір кружка нерізкості та зсув за час відкритого затвора (нерухоме — з глибини й матриць, машини — з vel);
     2. глибина різкості: дрібна нерізкість — у повному розмірі, велика — у половинному, ближній план — окремим шаром;
     3. розмиття рухом: два проходи вздовж сліду (грубий і той, що заповнює проміжки) — сліди гладкі, без зерна; машина, за якою веде оператор, лишається різкою;
     4. світіння (піраміда), автоекспозиція й видимість сонця (текстура 1×1, без читання з відеокарти);
     5. об'єктив (відблиски, серпанок від сонця, віньєтка), тонова крива, колір; 6. різкість, зерно, вивід.
   Одиниці всередині: пікселі внутрішнього кадру (rw × rh); він може бути меншим за полотно — вивід збільшує.
   ══════════════════════════════════════════════════════════════ */
import { pass, draw, rt } from './glsl.js';
const T3 = window.THREE;

// масштаб кадру, межа висоти, вибірки згладжування (сцена / маска машин), вибірки нерізкості, розмиття рухом (зразків уздовж сліду), рівні світіння
const QS = [
  { k: 0.67, max: 720, aa: 0, va: 0, dof: 18, small: 6, mb: 6, lv: 6 },
  { k: 0.85, max: 936, aa: 2, va: 2, dof: 28, small: 8, mb: 8, lv: 7 },
  { k: 1, max: 1200, aa: 4, va: 4, dof: 44, small: 12, mb: 12, lv: 7 },
  { k: 1, max: 1620, aa: 4, va: 4, dof: 72, small: 16, mb: 16, lv: 8 },
];
const SENSOR = 13.5e-3;   // висота кадру на матриці, м
const MAXB = 0.22;        // найдовший слід руху (частка висоти кадру)

const COM = `
float mx(vec3 c) { return max(c.r, max(c.g, c.b)); }
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
vec3 cmp(vec3 c) { return c / (1. + mx(c)); }
vec3 unc(vec3 c) { return c / max(1. - mx(c), 1e-3); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

/* ── 0. стиснуте світло → чисте. Яскрава лінія чи точка завтовшки в один піксель після згладжування має то всю яскравість, то вдвічі-втричі меншу (як ляже на сітку пікселів):
   у русі це миготіння, а в розмитті — гребінець. Тому обмежуємо таку точку середнім (стиснутим) світлом квадрата 3×3; широких яскравих місць це не торкається */
const RESOLVE = COM + `uniform sampler2D uT; layout(location = 0) out vec4 o;
void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec3 c = max(texelFetch(uT, p, 0).rgb, 0.); float k = min(mx(c), .9989), g = 1. / (1. - k);
  if (k > .42) { ivec2 m = textureSize(uT, 0) - 1; float s = k; for (int i = 0; i < 9; i++) if (i != 4) s += min(mx(texelFetch(uT, clamp(p + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), m), 0).rgb), .9989); float n = min(s * .17, .9989); if (n < k) g *= n * (1. - k) / (k * (1. - n)); }
  o = vec4(c * g, 1.); }`;

/* ── 1. підготовка */
const PREP = COM + `uniform sampler2D uLin, uD, uVel; uniform mat4 uM; uniform vec4 uNF, uRes, uMB, uCam, uHeat, uAng; uniform vec2 uCoc; uniform vec3 uRx, uRy, uRz;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
float lz(float d) { return uNF.x * uNF.y / (uNF.x + (1. - d) * (uNF.y - uNF.x)); }
float coc(float z) { return clamp(uCoc.x * (1. - uCoc.y / z), -uMB.w, uMB.w); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y) - .5; }
// скільки гарячого приземного повітря на шляху променя: ∫ exp(−y / H) dl
vec2 shimmer(vec2 uv, float z) { vec3 r = uRz + uRx * uv.x + uRy * uv.y; float a = uCam.y / uCam.w, b = max(uCam.y + r.y * z, 0.) / uCam.w, k = abs(a - b) < .02 ? exp(-a) : (exp(-b) - exp(-a)) / (a - b), w = min(z, 2500.) * k; w = w / (w + 90.);
  vec2 q = (uAng.xy + (uv - .5) * uRes.xy) / uHeat.z; float t = uHeat.y; vec2 d = vec2(vn(vec2(q.x * .55 + t * .7, q.y * 1.7 - t * 3.1)) + .6 * vn(vec2(q.x * 1.3 - t * 1.6, q.y * 3.9 - t * 6.3) + 17.), vn(vec2(q.x * .45 - t * .9, q.y * 1.5 - t * 2.7) + 41.) + .6 * vn(vec2(q.x * 1.1 + t * 1.3, q.y * 3.3 - t * 7.1) + 73.)); return d * vec2(1.15, .8) * w * uHeat.x; }
void main() {
  vec2 uv = vUv; ivec2 p = ivec2(gl_FragCoord.xy), m = ivec2(uRes.xy) - 1;
  if (uHeat.x > 0.) { float z0 = lz(texelFetch(uD, p, 0).r); vec2 s = shimmer(uv, z0); uv = clamp(uv + s * uRes.zw, uRes.zw * .5, 1. - uRes.zw * .5); p = ivec2(uv * uRes.xy); }
  vec3 c = clamp(textureLod(uLin, uv, 0.).rgb, 0., 600.); float d = texelFetch(uD, p, 0).r, z = lz(d);
  float d1 = texelFetch(uD, min(p + ivec2(1, 0), m), 0).r, d2 = texelFetch(uD, max(p - ivec2(1, 0), ivec2(0)), 0).r, d3 = texelFetch(uD, min(p + ivec2(0, 1), m), 0).r, d4 = texelFetch(uD, max(p - ivec2(0, 1), ivec2(0)), 0).r;
  // машина: видно, якщо її відстань не більша за відстань сцени; частка покриття — зі згладжування
  vec4 e = texelFetch(uVel, p, 0); float cov = 0., zf = z, zc = z; vec2 v;
  if (e.a > .01) { zc = e.z / e.a; float zm = lz(max(d, max(max(d1, d2), max(d3, d4)))); if (zc < z * 1.012 + .12 || (zc < z + 1.5 && zc < zm * 1.012 + .12)) cov = min(e.a, 1.); if (cov > 0. && cov < .985 && zm < zc * 1.02 + .35) cov = 1.; }
  if (cov > .985) { v = e.xy / e.a * uNF.z * 2.; cov = 1.; }
  else { if (cov > 0.) { d = max(d, max(max(d1, d2), max(d3, d4))); zf = lz(d); } vec2 n = uv * 2. - 1.; vec4 q = uM * vec4(n, d * 2. - 1., 1.); float f = min(uNF.z, .9 / max(1. - q.w, 1e-4)); v = (n - mix(n, q.xy, f) / (1. + f * (q.w - 1.))) * uNF.z / max(f, 1e-5); }   // пів затвора назад; точки, що кадр тому були позаду камери, обрізаємо перед нею
  v *= uMB.xy; float l = length(v); v *= min(1., uMB.z / max(l, 1e-4));
  // нерізкість; тонка облямівка навколо різких нерухомих речей лишається різкою — тоді край гладкий
  float r = coc(zf); if (cov > 0. && cov < 1.) { r = coc(zc); if (abs(r) < .8) r = 0.; } else if (r > .5) { float n = abs(coc(lz(min(min(d1, d2), min(d3, d4))))); if (n < r * .6) r = mix(r, n, .8); }
  o0 = vec4(c, r); o1 = vec4(v, zf, cov); }`;

/* ── 2. глибина різкості */
const DHALF = COM + `uniform sampler2D uC; layout(location = 0) out vec4 o;
void main() { ivec2 p = ivec2(gl_FragCoord.xy) * 2, m = textureSize(uC, 0) - 1; vec4 q[4]; q[0] = texelFetch(uC, p, 0); q[1] = texelFetch(uC, min(p + ivec2(1, 0), m), 0); q[2] = texelFetch(uC, min(p + ivec2(0, 1), m), 0); q[3] = texelFetch(uC, min(p + 1, m), 0);
  float k = q[0].a; for (int i = 1; i < 4; i++) if (abs(q[i].a) > abs(k)) k = q[i].a; vec3 s = vec3(0); float w = 0.; for (int i = 0; i < 4; i++) { float g = max(1. - abs(q[i].a - k) / (.3 * abs(k) + .6), 0.) / (1. + mx(q[i].rgb) * .02); s += q[i].rgb * g; w += g; }
  o = vec4(s / max(w, 1e-4), k); }`;
// найбільша ближня нерізкість у плитці 16×16 (половинний кадр) і навколо неї
const DTILE1 = `uniform sampler2D uH; layout(location = 0) out vec4 o; void main() { ivec2 p = ivec2(gl_FragCoord.xy) * 4, m = textureSize(uH, 0) - 1; float n = 0.; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) n = max(n, -texelFetch(uH, min(p + ivec2(x, y), m), 0).a); o = vec4(n); }`;
const DTILE2 = `uniform sampler2D uH; layout(location = 0) out vec4 o; void main() { ivec2 p = ivec2(gl_FragCoord.xy) * 4, m = textureSize(uH, 0) - 1; float n = 0.; for (int y = -4; y < 8; y++) for (int x = -4; x < 8; x++) n = max(n, texelFetch(uH, clamp(p + ivec2(x, y), ivec2(0), m), 0).r); o = vec4(n); }`;
const DGATHER = COM + `uniform sampler2D uH, uN; uniform vec4 uRes; uniform int uNum; layout(location = 0) out vec4 oF; layout(location = 1) out vec4 oN;
void main() { vec4 x = texelFetch(uH, ivec2(gl_FragCoord.xy), 0); float cf = max(x.a, 0.) * .5, nr = texelFetch(uN, ivec2(gl_FragCoord.xy) / 16, 0).r * .5; if (nr < .55) nr = 0.; float R = max(cf, nr); if (R < .5) { oF = vec4(x.rgb, step(.01, x.a)); oN = vec4(0); return; }
  vec3 sf = vec3(0), sn = vec3(0); float wf = 0., wn = 0., N = float(uNum); vec2 d = vec2(1., 0.); const mat2 G = mat2(-.73736888, .67549029, -.67549029, -.73736888);
  for (int i = 0; i < uNum; i++) { float r = sqrt((float(i) + .5) / N) * R; d = G * d; vec4 h = textureLod(uH, vUv + d * r * uRes.zw, 0.); float c = h.a * .5, w = clamp(min(c, cf) - r + 1., 0., 1.) * step(.05, c); sf += h.rgb * w; wf += w;
    float a = clamp(-c - r + 1., 0., 1.) * smoothstep(.5, 1.1, -c) * R * R / (N * max(c * c, 1.)); sn += h.rgb * a; wn += a; }
  oF = wf > .01 ? vec4(sf / wf, 1.) : vec4(x.rgb, 0.); oN = vec4(sn, wn) / max(1., wn); }`;
// заповнення проміжків між вибірками
const DFILL = `uniform sampler2D uF, uNr, uH, uN; uniform vec4 uRes; uniform float uNum; layout(location = 0) out vec4 oF; layout(location = 1) out vec4 oN;
void main() { ivec2 ip = ivec2(gl_FragCoord.xy); float cf = max(texelFetch(uH, ip, 0).a, 0.) * .5, nr = texelFetch(uN, ip / 16, 0).r * .5, g = 1.7725 / sqrt(uNum) / 2.6; vec2 kf = uRes.zw * clamp(cf * g, .5, 2.2), kn = uRes.zw * clamp(nr * g, .75, 2.2); vec3 s = vec3(0); float w = 0.; vec4 n = vec4(0);
  if (cf > .4) for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec4 f = textureLod(uF, vUv + vec2(x, y) * kf, 0.); s += f.rgb * f.a; w += f.a; }
  if (nr > .5) { for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) n += textureLod(uNr, vUv + vec2(x, y) * kn, 0.); n /= 9.; }
  oF = w > .01 ? vec4(s / w, 1.) : texelFetch(uF, ip, 0); oN = n; }`;
// край машини: сусідня точка, цілком закрита машиною, поверх нового тла — у стиснутому світлі, як і згладжування сцени; у тонких деталей такої точки нема — лишаємо як було
const EDGE = `vec3 edge(ivec2 p, vec3 bg, vec3 c0, float k) { float b = .985; vec3 c = c0; ivec2 m = textureSize(uV, 0) - 1; for (int i = 0; i < 4; i++) { ivec2 q = clamp(p + (i == 0 ? ivec2(1, 0) : i == 1 ? ivec2(-1, 0) : i == 2 ? ivec2(0, 1) : ivec2(0, -1)), ivec2(0), m); float w = texelFetch(uV, q, 0).w; if (w > b) { b = w; c = texelFetch(uC, q, 0).rgb; } } return b > .985 ? unc(mix(cmp(bg), cmp(c), k)) : c0; }
`;
const DCOMP = COM + `uniform sampler2D uC, uV, uF, uNr; uniform vec4 uRes; uniform vec3 uCoc; uniform int uNum; layout(location = 0) out vec4 o;
` + EDGE + `void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec4 x = texelFetch(uC, p, 0), g = texelFetch(uV, p, 0); bool e = g.w > 0. && g.w < 1. && x.a == 0.; float r = e ? clamp(uCoc.x * (1. - uCoc.y / g.z), 0., uCoc.z) : x.a, ar = abs(r); vec3 c = x.rgb;
  if (ar > .3) { float big = r > 0. ? smoothstep(2.2, 3.6, r) : 0.; vec3 s = vec3(0); float w = 0.;
    if (big < 1.) { float R = min(ar, 3.6), N = float(uNum); vec2 d = vec2(1., 0.); const mat2 G = mat2(-.73736888, .67549029, -.67549029, -.73736888); if (!e) { s = x.rgb; w = 1.; }
      for (int i = 0; i < uNum; i++) { float q = sqrt((float(i) + 1.) / N) * R; d = G * d; vec4 h = textureLod(uC, vUv + d * q * uRes.zw, 0.); float k = r > 0. ? clamp(min(h.a, R) - q + .9, 0., 1.) * step(.02, h.a) : clamp(abs(h.a) - q + .9, 0., 1.); s += h.rgb * k; w += k; } s = w > .01 ? s / w : x.rgb; }
    if (big > 0.) s = mix(s, textureLod(uF, vUv, 0.).rgb, big); c = e ? edge(p, s, x.rgb, g.w) : s; }
  vec4 n = textureLod(uNr, vUv, 0.); o = vec4(c * (1. - n.a) + n.rgb, 1.); }`;

/* ── 3. розмиття рухом. Плитки 16×16: що в них рухається найпомітніше й чи дістає його слід до сусідів. Перевага: нерухоме перед машиною (сітка, стовп) → рухома машина → найшвидше.
   w = (1, якщо поруч є машина) + 2 × клас переможця: 0 — нерухоме, 1 — рухома машина, 2 — нерухоме перед машиною */
const MTILE = `uniform sampler2D uV; uniform float uFirst; layout(location = 0) out vec4 o;
void main() { ivec2 p = ivec2(gl_FragCoord.xy) * 4, m = textureSize(uV, 0) - 1; vec4 a = vec4(0), b = vec4(0); float ka = 0., kb = -1., car = 0., cl = 0.;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec4 g = texelFetch(uV, min(p + ivec2(x, y), m), 0); float l = length(g.xy), c = uFirst > .5 ? step(.01, g.w) : mod(g.w, 2.), k = uFirst > .5 ? step(.99, g.w) * step(1.5, l) : floor(g.w * .5 + .01); car = max(car, c);
    if (uFirst > .5) { if (k > .5) { if (l > ka) { ka = l; a = g; } } else if (g.w < .01 && l > kb) { kb = l; b = g; } } else { l += k * 1e4; if (l > kb) { kb = l; b = g; cl = k; } } }
  if (uFirst > .5) { if (ka > 0. && !(kb > 1.5 && kb > ka * .6 && b.z < a.z * .97)) { b = a; cl = 1.; } else if (car > .5 && ka > 0.) cl = 2.; }
  o = vec4(b.xyz, car + cl * 2.); }`;
const MNEAR = `uniform sampler2D uV; uniform int uR; layout(location = 0) out vec4 o;
void main() { ivec2 p = ivec2(gl_FragCoord.xy), m = textureSize(uV, 0) - 1; vec4 b = texelFetch(uV, p, 0); float lo = length(b.xy), cl = floor(b.w * .5 + .01), k = lo + cl * 1e4, car = mod(b.w, 2.);
  for (int y = -uR; y <= uR; y++) for (int x = -uR; x <= uR; x++) { ivec2 q = p + ivec2(x, y); if (any(lessThan(q, ivec2(0))) || any(greaterThan(q, m))) continue; vec4 g = texelFetch(uV, q, 0); vec2 D = vec2(x, y) * 16.; float l = length(g.xy); vec2 u = g.xy / max(l, 1e-3); float ex = 16. * (abs(u.x) + abs(u.y));
    if (abs(dot(D, u)) < l * .5 + ex && abs(D.x * u.y - D.y * u.x) < ex) { float c = floor(g.w * .5 + .01), w = l + c * 1e4; if (w > k) { k = w; b = g; cl = c; } } if (mod(g.w, 2.) > .5 && length(D) < lo * .5 + 26.) car = 1.; }
  o = vec4(b.xyz, car + cl * 2.); }`;
const MCOM = COM + `uniform sampler2D uC, uV, uT; uniform vec4 uRes, uW; uniform float uN; layout(location = 0) out vec4 o;
float mj(vec2 v) { return max(abs(v.x), abs(v.y)); }
// крок між зразками — ціле число пікселів уздовж головної осі: тоді другий прохід заповнює проміжки точно, без гребінця. x — крок, y — крок заповнення
vec2 stp(float m) { float g = m > uN * 8. ? 2. : 1.; return vec2(g * clamp(ceil(m / (uN * g)), 1., 8.), g); }
// чи може повз точку пройти щось інше: рухома машина поруч або ближча нерухома річ з іншою швидкістю (паралакс)
bool over(vec4 g, vec4 T) { float l = length(T.xy); return l > 1.5 && distance(T.xy, g.xy) > max(1., .2 * l) && (abs(T.w - 2.5) < 1. || T.z < g.z * .97); }
// за краєм кадру нічого не знаємо — такі зразки пропускаємо (інакше крайній стовпчик тягнувся б смугами)
float inside(vec2 y) { return step(abs(y.x - .5), .5) * step(abs(y.y - .5), .5); }
// затвор відкривається й закривається не миттєво: краї сліду м'які
float shut(float t) { return smoothstep(.5, .30, abs(t)); }
` + EDGE;
/* Два шари. Власний: зразки вздовж сліду самої точки (без тих, що належать ближчій речі, яка рухається інакше, — інакше навколо різкої машини був би ореол).
   Передній: усе ближче, чий власний слід справді проходить крізь цю точку; частка часу = довжина кроку / довжина його сліду. Нерухомі речі вздовж сліду ще й змінюють відстань
   (дорога під бортовою камерою) — uW дає її зміну, тому асфальт не наповзає на колеса. */
const MB1 = MCOM + `void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec4 c0 = texelFetch(uC, p, 0), g = texelFetch(uV, p, 0), T = texelFetch(uT, p / 16, 0); float lv = length(g.xy), lt = length(T.xy);
  if (g.w == 0. && lv > 3. && mod(T.w, 2.) > .5) for (int i = 0; i < 8; i++) { int k = i & 3; ivec2 q = p + (i < 4 ? 2 : 3) * (k == 0 ? ivec2(1, 0) : k == 1 ? ivec2(-1, 0) : k == 2 ? ivec2(0, 1) : ivec2(0, -1)); vec4 h = texelFetch(uV, q, 0); if (h.w > .99 && h.z > g.z * 1.03 && distance(h.xy, g.xy) > .3 * lv) { g = h; c0 = texelFetch(uC, q, 0); lv = length(g.xy); break; } }   // тонкий дріт перед машиною: за ним — та сама машина, що й поруч
  float mg = mj(g.xy), mt = mj(T.xy); bool fg = over(g, T), mv = lv > .7; if (!fg && !mv) { o = vec4(c0.rgb, 0.); return; }
  float S = stp(mg).x, S2 = stp(mt).x, w = .01, wf = 0., f = .001; int n = int(max(mv ? mg * .5 / S : 0., fg ? mt * .5 / S2 : 0.));   // у кожного шару свій крок: повільна машина на тлі, що летить, інакше пропускала б власний слід
  vec3 s = c0.rgb * w, sf = vec3(0); bool chk = fg || mod(T.w, 2.) > .5, ed = g.w > 0. && g.w < .99;
  for (int i = -n; i <= n; i++) { float t = float(i) * S2 / mt, q = shut(t);
    if (fg && q > 0.) { f += q; vec2 D = T.xy * t, y = vUv + D * uRes.zw; vec4 h = textureLod(uV, y, 0.); if (h.w > 0. && h.w < .99 && abs(T.w - 2.5) < 1.) h.xy = T.xy; float l2 = dot(h.xy, h.xy); if (l2 > 1.) { float e = -dot(D, h.xy) / l2; if (abs(e) < .5) {
      if (h.w == 0.) h.z *= 1. - e * (dot(uW.xy, y * 2. - 1.) + uW.z + uW.w / h.z); float k = step(h.z, g.z * .985) * shut(e) * (1. - smoothstep(1., 2.6, length(D + h.xy * e))) * min(lt / sqrt(l2), 3.) * (h.w > 0. ? h.w : 1.); if (k > 0.) { sf += textureLod(uC, y, 0.).rgb * k; wf += k; } } } }
    if (mv) { t = float(i) * S / mg; float k = shut(t); vec2 y = vUv + g.xy * t * uRes.zw; k *= inside(y); if (k > 0.) { if (chk) { vec4 h = textureLod(uV, y, 0.); k *= h.w > 0. && h.w < .99 ? 1. - h.w : max(step(g.z * 1.02, h.z), 1. - smoothstep(1.5, 3. + .30 * lv, distance(h.xy, g.xy) * abs(t) * 2.)); } s += textureLod(uC, y, 0.).rgb * k; w += k; } } }
  float a = min(wf / f, 1.), e = max(smoothstep(0., .75, a), mv ? smoothstep(.15, .8, mg / S) : 0.); vec3 r = s / w; if (wf > 0.) r = mix(r, sf / wf, a); if (ed && a < .08) { r = edge(p, r, c0.rgb, g.w * (1. - a / .08)); e = 0.; } o = vec4(r, e); }`;
// другий прохід — лінійна інтерполяція між зразками першого (трикутник); альфа — наскільки точка розмита: різкі сусіди участі не беруть
const MB2 = MCOM + `void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec4 c0 = texelFetch(uC, p, 0); o = c0; if (c0.a < .02) return; vec4 g = texelFetch(uV, p, 0), T = texelFetch(uT, p / 16, 0); vec2 d = over(g, T) && mj(T.xy) > mj(g.xy) ? T.xy : g.xy; float M = mj(d); vec2 S = stp(M); int k = int(S.x / S.y + .5); if (k < 2) return;
  d /= M; float w = .02; vec3 s = c0.rgb * w; for (int j = 1 - k; j < k; j++) { vec4 c = textureLod(uC, vUv + d * (float(j) * S.y + (S.y - 1.) * .5) * uRes.zw, 0.); float q = c.a * float(k - abs(j)); s += c.rgb * q; w += q; } o = vec4(mix(c0.rgb, s / w, c0.a), 1.); }`;

/* ── 4. світіння й автоекспозиція */
const DOWN = COM + `uniform sampler2D uT; uniform vec2 uPx; uniform float uFirst; layout(location = 0) out vec4 o; vec3 s(float x, float y) { return textureLod(uT, vUv + vec2(x, y) * uPx, 0.).rgb; }
vec3 bx(vec3 a, vec3 b, vec3 c, vec3 d, inout float w, float k) { vec3 q = (a + b + c + d) * .25; float g = k / (1. + uFirst * mx(q) * .25); w += g; return q * g; }
void main() { vec3 a = s(-2., 2.), b = s(0., 2.), c = s(2., 2.), d = s(-2., 0.), e = s(0., 0.), f = s(2., 0.), g = s(-2., -2.), h = s(0., -2.), i = s(2., -2.), j = s(-1., 1.), k = s(1., 1.), l = s(-1., -1.), m = s(1., -1.); float w = 0.;
  vec3 r = bx(j, k, l, m, w, .5) + bx(a, b, d, e, w, .125) + bx(b, c, e, f, w, .125) + bx(d, e, g, h, w, .125) + bx(e, f, h, i, w, .125); o = vec4(min(r / w, vec3(uFirst > .5 ? 160. : 1e4)), 1.); }`;
const UP = `uniform sampler2D uT; uniform vec2 uPx; uniform vec2 uW; layout(location = 0) out vec4 o; vec3 s(float x, float y) { return textureLod(uT, vUv + vec2(x, y) * uPx, 0.).rgb; }
void main() { o = vec4((s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.) + 2. * (s(0., -1.) + s(0., 1.) + s(-1., 0.) + s(1., 0.)) + 4. * s(0., 0.)) / 16. * uW.x, uW.y); }`;
// точка 0: r — log2 експозиції, g — яка частка диска сонця відкрита, b — виміряна яскравість (log2). Вимір: середина кадру й усе на відстані різкості (машина, за якою веде оператор).
// точка 1: колір найтемніших місць кадру — за ним «режисер картинки» опускає рівень чорного в камерах, що дивляться на сонце крізь серпанок
const EXPO = COM + `uniform sampler2D uT, uT2, uPrev, uD; uniform vec4 uSun, uEx, uLim, uNF; uniform float uSunK; layout(location = 0) out vec4 o;
void main() { vec4 p = texelFetch(uPrev, ivec2(gl_FragCoord.x, 0), 0); bool cut = uEx.w > .5;
  if (gl_FragCoord.x > 1.) { vec3 s = vec3(0), t = vec3(0); float w = 0.; for (int y = 0; y < 24; y++) for (int x = 0; x < 42; x++) { vec3 c = textureLod(uT2, (vec2(x, y) + .5) / vec2(42., 24.), 0.).rgb; float l = lum(c), g = 1. / (l * l * l + 1e-7); s += c * g; w += g; t += c; } s = mix(s / w, t / 1008., uLim.w); o = vec4(cut ? s : mix(clamp(p.rgb, 0., 50.), s, uEx.z), 1.); return; }
  float s = 0., w = 0., m = 0.; for (int k = 0; k < 2; k++) { float a = 0., b = 0.; for (int y = 0; y < 17; y++) for (int x = 0; x < 30; x++) { vec2 u = (vec2(x, y) + .5) / vec2(30., 17.), q = (u - vec2(.5, .44)) * vec2(1.35, 1.7); float l = log2(lum(textureLod(uT, u, 0.).rgb) + .002), g = .22 + exp(-dot(q, q) * 4.2), z = uNF.x * uNF.y / (uNF.x + (1. - textureLod(uD, u, 0.).r) * (uNF.y - uNF.x)), f = abs(z - uNF.z) / (uNF.z * .02 + 2.5); g *= 1. + uNF.w * max(1. - f * f, 0.);
      if (k == 1) { float e = l - m; g *= e > 0. ? 1. / (1. + e * e * .55) : 1. / (1. + e * e * .18); } a += l * g; b += g; } m = a / b; }
  float e = m - uEx.x, t = clamp(uEx.x - e * (e < 0. ? uLim.z : uEx.y), uLim.x, uLim.y), v = 0.; if (uSun.w > 0.) { for (int i = 0; i < 24; i++) { float r = sqrt((float(i) + .5) / 24.), k = float(i) * 2.39996; vec2 u = uSun.xy + vec2(cos(k), sin(k)) * r * uSun.z * vec2(uSun.w, 1.); if (all(greaterThan(u, vec2(0))) && all(lessThan(u, vec2(1)))) v += step(.999999, textureLod(uD, u, 0.).r); } v /= 24.; }
  o = cut ? vec4(t, v, m, 1.) : vec4(mix(clamp(p.r, -9., 9.), t, uEx.z), mix(clamp(p.g, 0., 1.), v, uSunK), m, 1.); }`;

/* ── 5. об'єктив, тонова крива, колір */
const TONE = COM + `uniform sampler2D uC, uB, uE; uniform vec4 uRes, uSun, uLens, uCurve, uGrade; uniform vec3 uShad, uHigh, uSunC, uWB, uBlk; uniform float uFade; layout(location = 0) out vec4 o;
const mat3 AI = mat3(.842479062, .0423282423, .0423756549, .0784336, .878468636, .0784336, .0792237451, .0791661275, .879142974), AX = mat3(1.19687901, -.0528968518, -.0529716355, -.0980208811, 1.15190313, -.0980434501, -.0990297441, -.0989611768, 1.15107367);
// листя й трава — трохи спокійніші (насиченість лише жовто-зелених; яскравий фірмовий зелений і жовті машини не чіпаємо)
// крива: середній сірий 0,18 → uCurve.w; нахил — на одну ступінь експозиції; коліно й «п'ятка» м'які
vec3 curve(vec3 v) { vec3 x = log2(max(v, 1e-6) / .18) * uCurve.x; float a = uCurve.w, b = 1. - a; vec3 t = x / pow(1. + pow(max(-x, 0.) / a, vec3(uCurve.y)), vec3(1. / uCurve.y)), h = x / pow(1. + pow(max(x, 0.) / b, vec3(uCurve.z)), vec3(1. / uCurve.z)); return a + mix(t, h, step(0., x)); }
vec3 grade(vec3 c) { c = curve(max(AI * c, 0.)); float l = lum(c); c = l + (c - l) * uGrade.x; c = AX * c; l = clamp(lum(c), 0., 1.); c += uShad * (1. - l) * (1. - l) * l * 4. + uHigh * l * l * (1. - l) * 4.; vec2 k = c.rb / max(c.g, .02); return mix(c, vec3(l), uGrade.y * smoothstep(.40, .66, k.x) * (1. - smoothstep(1.02, 1.14, k.x)) * (1. - smoothstep(.55, .9, k.y))); }
// сонце в кадрі: ореол, промені від пелюсток діафрагми, ледь помітні розмиті відблиски лінз. Кути — у радіанах: у довгого об'єктива ореол більший
vec3 ghost(vec2 a, vec2 s, float k, float r, vec3 t) { float d = length(a + s * k) / r, e = smoothstep(1., .55, d) * (.55 + .45 * d * d); return t * e; }
vec3 lens(vec2 uv, float vis) { vec2 A = vec2(uRes.x * uRes.w, 1.), a = (uv - .5) * A, s = (uSun.xy - .5) * A, q = a - s; float th = length(q) * uSun.z, ph = atan(q.y, q.x), n = th / .034, g = 70. * exp(-th / .0100) + 6.5 / (1. + n * n) + .27 * exp(-th / .20);
  float ray = pow(.5 + .5 * cos(ph * 14. + .7), 22.) * (.55 + .45 * sin(ph * 3. + 1.1)) + .35 * pow(.5 + .5 * cos(ph * 38. + 2.), 9.); g += ray * 5. * exp(-th / .024) * smoothstep(0., .006, th);
  vec3 c = uSunC * g; float f = 1. - smoothstep(.55, 1.15, length(s)); c += f * uSunC.r * (ghost(a, s, .42, .060, vec3(.018, .024, .014)) + ghost(a, s, .74, .030, vec3(.026, .020, .012)) + ghost(a, s, 1.28, .110, vec3(.012, .016, .021)) + ghost(a, s, 1.72, .050, vec3(.016, .011, .018))); return c * vis; }
void main() { vec2 uv = vUv, q = (uv - .5) * vec2(uRes.x * uRes.w, 1.); float r2 = dot(q, q) / (.25 * (1. + uRes.x * uRes.x * uRes.w * uRes.w)); vec4 E = texelFetch(uE, ivec2(0), 0);
  vec2 ca = (uv - .5) * r2 * uLens.x; vec3 c = uLens.x > 0. && r2 > .12 ? vec3(textureLod(uC, uv - ca, 0.).r, textureLod(uC, uv, 0.).g, textureLod(uC, uv + ca, 0.).b) : texelFetch(uC, ivec2(gl_FragCoord.xy), 0).rgb;
  vec3 b = textureLod(uB, uv, 0.).rgb; c = mix(c, b, uLens.y); if (uBlk.x > 0.) { vec3 k = texelFetch(uE, ivec2(1, 0), 0).rgb; float l = lum(k) * exp2(E.r); k *= uBlk.x * min(max(l - uBlk.y, 0.), uBlk.z) / max(l, 1e-4) + 1e-6; c -= k * (1. - exp(-c / k)); }
  if (uSun.w > 0. && E.g > .002) c += lens(uv, E.g * uSun.w);
  c *= uWB * exp2(E.r + uLens.w) * (1. - uLens.z * r2 * (.55 + .45 * r2)); o = vec4(grade(c) * uFade, 1.); }`;

/* ── 6. різкість, зерно, вивід (і збільшення, якщо внутрішній кадр менший) */
const OUT = COM + `uniform sampler2D uC; uniform vec4 uRes, uP; uniform float uAA; layout(location = 0) out vec4 o;
// найнижча якість малює сцену без апаратного згладжування: на контрастному краї беремо кілька вибірок уздовж нього
vec3 T(vec2 uv) { return textureLod(uC, uv, 0.).rgb; }
vec3 soft(vec2 uv, vec3 m) { vec2 q = uRes.zw * .5; float a = lum(T(uv - q)), b = lum(T(uv + vec2(q.x, -q.y))), c = lum(T(uv + vec2(-q.x, q.y))), d = lum(T(uv + q)), e = lum(m), lo = min(e, min(min(a, b), min(c, d))), hi = max(e, max(max(a, b), max(c, d))); if (hi - lo < max(.045, hi * .12)) return m;
  vec2 g = vec2(c + d - a - b, a + c - b - d); g = clamp(g / (min(abs(g.x), abs(g.y)) + max((a + b + c + d) * .03, .008)), -6., 6.) * uRes.zw; vec3 A = .5 * (T(uv - g / 6.) + T(uv + g / 6.)), B = .5 * A + .25 * (T(uv - g * .5) + T(uv + g * .5)); float l = lum(B); return l < lo || l > hi ? A : B; }
void main() { vec3 e, b, d, f, h; vec2 px = uRes.zw; if (uP.w < .5) { ivec2 p = ivec2(gl_FragCoord.xy), m = ivec2(uRes.xy) - 1; e = texelFetch(uC, p, 0).rgb; b = texelFetch(uC, min(p + ivec2(0, 1), m), 0).rgb; h = texelFetch(uC, max(p - ivec2(0, 1), ivec2(0)), 0).rgb; d = texelFetch(uC, max(p - ivec2(1, 0), ivec2(0)), 0).rgb; f = texelFetch(uC, min(p + ivec2(1, 0), m), 0).rgb; }
  else { vec2 s = vUv * uRes.xy, t = floor(s - .5) + .5, k = s - t, w0 = k * (-.5 + k * (1. - .5 * k)), w1 = 1. + k * k * (-2.5 + 1.5 * k), w2 = k * (.5 + k * (2. - 1.5 * k)), w3 = k * k * (-.5 + .5 * k), w12 = w1 + w2, o12 = w2 / w12; vec2 a = (t - 1.) * px, z = (t + o12) * px, y = (t + 2.) * px;   // бікубічне збільшення п'ятьма вибірками
    e = (textureLod(uC, vec2(z.x, a.y), 0.).rgb * w12.x * w0.y + textureLod(uC, vec2(a.x, z.y), 0.).rgb * w0.x * w12.y + textureLod(uC, z, 0.).rgb * w12.x * w12.y + textureLod(uC, vec2(y.x, z.y), 0.).rgb * w3.x * w12.y + textureLod(uC, vec2(z.x, y.y), 0.).rgb * w12.x * w3.y) / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y);
    b = textureLod(uC, vUv + vec2(0, px.y), 0.).rgb; h = textureLod(uC, vUv - vec2(0, px.y), 0.).rgb; d = textureLod(uC, vUv - vec2(px.x, 0), 0.).rgb; f = textureLod(uC, vUv + vec2(px.x, 0), 0.).rgb; }
  if (uAA > .5) e = soft(vUv, e);
  // різкість, що сама слабшає на вже контрастних краях
  float le = lum(e), lb = lum(b), ld = lum(d), lf = lum(f), lh = lum(h), mn = max(min(le, min(min(lb, lh), min(ld, lf))), 0.), mm = max(le, max(max(lb, lh), max(ld, lf))), am = sqrt(clamp(min(mn, 1. - mm) / max(mm, 1e-3), 0., 1.)) * uP.x, l = (le + (lb + ld + lf + lh) * am) / (1. + 4. * am);
  vec3 c = e + clamp(l - le, -.12, .12); vec3 ch = (b + d + f + h) * .125 + e * .5; c = mix(c, c + (ch - lum(ch)) - (e - le), .5);   // колір трохи м'якший за яскравість — як у телесигналі
  vec2 s = gl_FragCoord.xy; float n = hash(s + uP.y) + hash(s + uP.y + 57.31) - 1., y = clamp(lum(c), 0., 1.); c += n * uP.z * (1.15 - y) * smoothstep(-.02, .10, y); vec3 t = vec3(hash(s + 11.7 + uP.y), hash(s + 23.1 + uP.y), hash(s + 37.9 + uP.y)) - .5; o = vec4(c + t / 255., 1.); }`;

export class Post {
  constructor(renderer, { w, h, quality = 2 } = {}) {
    this.r = renderer; const V2 = () => ({ value: new T3.Vector2() }), V3 = () => ({ value: new T3.Vector3() }), V4 = () => ({ value: new T3.Vector4() }), N = () => ({ value: null }), F = (v = 0) => ({ value: v }), M = () => ({ value: new T3.Matrix4() });
    const res = this.uRes = V4(), half = this.uHalf = V4(), cocU = V3();
    // вигляд: усе, що варто крутити, — тут
    this.look = { slope: 0.198, toe: 1.9, knee: 3.0, mid: 0.45, sat: 1.12, shad: [-0.010, 0.000, 0.016], high: [0.020, 0.006, -0.022], key: -1.15, adapt: 0.62, adaptLo: 0.70, subj: 2, evMin: -3.6, evMax: 1.6, wb: [1, 1, 1], wbSun: [0.95, 1, 1.10], black: 0.8, blackSun: [0.10, 0.85], blackTele: 0.45, floor: 0.016, leaf: 0.30, bloom: 0.045, flare: 1, sun: [1, 0.74, 0.44], vig: 0.24, ca: 0.0011, sharp: 0.10, grain: 0.007 };
    const P = this.p = {
      res: pass(RESOLVE, { uT: N() }), prep: pass(PREP, { uLin: N(), uD: N(), uVel: N(), uM: M(), uNF: V4(), uRes: res, uMB: V4(), uCam: V4(), uHeat: V4(), uAng: V4(), uCoc: V2(), uRx: V3(), uRy: V3(), uRz: V3() }),
      dh: pass(DHALF, { uC: N() }), dt1: pass(DTILE1, { uH: N() }), dt2: pass(DTILE2, { uH: N() }), dg: pass(DGATHER, { uH: N(), uN: N(), uRes: half, uNum: F() }), df: pass(DFILL, { uF: N(), uNr: N(), uH: N(), uN: N(), uRes: half, uNum: F() }), dc: pass(DCOMP, { uC: N(), uV: N(), uF: N(), uNr: N(), uRes: res, uCoc: cocU, uNum: F() }),
      mt: pass(MTILE, { uV: N(), uFirst: F() }), mn: pass(MNEAR, { uV: N(), uR: F() }), m1: pass(MB1, { uC: N(), uV: N(), uT: N(), uRes: res, uW: V4(), uN: F(8) }), m2: pass(MB2, { uC: N(), uV: N(), uT: N(), uRes: res, uW: V4(), uN: F(8) }),
      dn: pass(DOWN, { uT: N(), uPx: V2(), uFirst: F() }), up: pass(UP, { uT: N(), uPx: V2(), uW: V2() }), ex: pass(EXPO, { uT: N(), uT2: N(), uPrev: N(), uD: N(), uSun: V4(), uEx: V4(), uLim: V4(), uNF: V4(), uSunK: F(1) }),
      tone: pass(TONE, { uC: N(), uB: N(), uE: N(), uRes: res, uSun: V4(), uLens: V4(), uCurve: V4(), uGrade: V4(), uShad: V3(), uHigh: V3(), uSunC: V3(), uWB: V3(), uBlk: V3(), uFade: F(1) }), out: pass(OUT, { uC: N(), uRes: res, uP: V4(), uAA: F() }) };
    Object.assign(P.up, { blending: T3.CustomBlending, transparent: true, blendEquation: T3.AddEquation, blendSrc: T3.OneFactor, blendDst: T3.SrcAlphaFactor, blendSrcAlpha: T3.OneFactor, blendDstAlpha: T3.ZeroFactor });   // додаємо ширший рівень, свій множимо на вагу
    this.expo = [0, 1].map(() => rt(2, 1, { type: T3.FloatType, minFilter: T3.NearestFilter, magFilter: T3.NearestFilter })); this.ei = 0; this.fresh = true; this.time = 0; this._m = new T3.Matrix4(); this._pv = new T3.Matrix4(); this._v = new T3.Vector3(); this._f = 0; this.T = null; this.resize(w, h, quality);
  }

  resize(w, h, quality = this.quality) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); if (this.T && w === this.w && h === this.h && quality === this.quality) return; this.free(); this.w = w; this.h = h; this.quality = quality = Math.max(0, Math.min(3, quality | 0)); const q = this.q = QS[quality], k = Math.min(q.k, q.max / h), W = this.rw = Math.round(w * k / 2) * 2, H = this.rh = Math.round(h * k / 2) * 2;
    const D = new T3.DepthTexture(W, H, T3.UnsignedIntType); D.minFilter = D.magFilter = T3.NearestFilter; const near = { minFilter: T3.NearestFilter, magFilter: T3.NearestFilter }, w2 = W >> 1, h2 = H >> 1, up = x => Math.ceil(x);
    this.hdr = rt(W, H, { samples: q.aa, depthBuffer: true, depthTexture: D, ...near }); this.depth = D; this.vel = rt(W, H, { samples: q.va, depthBuffer: true, resolveDepthBuffer: false, ...near }); this.lin = rt(W, H);
    const t = this.T = { pc: rt(W, H, { count: 2 }), a: rt(W, H), b: rt(W, H), ldr: rt(W, H), h: rt(w2, h2), n1: rt(up(w2 / 4), up(h2 / 4), near), n2: rt(up(w2 / 16), up(h2 / 16), near), g: rt(w2, h2, { count: 2 }), f: rt(w2, h2, { count: 2 }), t1: rt(up(W / 4), up(H / 4), near), t2: rt(up(W / 16), up(H / 16), near), t3: rt(up(W / 16), up(H / 16), near) };
    t.pc.textures[1].minFilter = t.pc.textures[1].magFilter = T3.NearestFilter; t.bl = []; for (let i = 0, a = w2, b = h2; i < q.lv && a > 3 && b > 3; i++) { t.bl.push(rt(a, b)); a = Math.max(1, a >> 1); b = Math.max(1, b >> 1); }
    this.uRes.value.set(W, H, 1 / W, 1 / H); this.uHalf.value.set(w2, h2, 1 / w2, 1 / h2); this.fresh = true;
  }

  // оптика кадру в пікселях для шейдерів сцени: x, y — ширина й висота × частка відкритого затвора, z — радіус кружка нерізкості далекого тла, w — відстань різкості
  optics(camera, { rate = 1, shutter = 0.55, focusDist = 50, fstop = 0, cut = false } = {}) { const H = this.rh, f = SENSOR / 2 / Math.tan(camera.fov * Math.PI / 360) * (camera.zoom || 1), s = Math.max(focusDist, f * 3), sh = cut ? 0 : shutter * (rate < 1 ? 0.65 + 0.35 * Math.max(0, rate) : 1); return (this._o || (this._o = new T3.Vector4())).set(this.rw * sh, H * sh, fstop > 0 ? 0.5 * H * f * f / (fstop * SENSOR * (s - f)) : 0, s); }

  // машини в рух: очищає як слід (нуль у всіх каналах — інакше порожнє місце вважалося б машиною) і малює сцену швидкостей
  renderVel(renderer, scene, camera) { const c = renderer.getClearColor(this._c || (this._c = new T3.Color())), a = renderer.getClearAlpha(), k = renderer.autoClear; renderer.autoClear = false; renderer.setClearColor(0, 0); renderer.setRenderTarget(this.vel); renderer.clear(); renderer.render(scene, camera); renderer.setClearColor(c, a); renderer.autoClear = k; }

  go(name, target, set) { const m = this.p[name]; if (set) for (const k in set) m.uniforms[k].value = set[k]; draw(this.r, m, target); }

  resolve(renderer = this.r) { this.r = renderer; const k = renderer.autoClear; renderer.autoClear = false; this.go('res', this.lin, { uT: this.hdr.texture }); renderer.autoClear = k; }

  finish(renderer, o, target = null) {
    this.r = renderer; const { camera: c, prevViewProj = null, rate = 1, shutter = 0.55, focusDist = 50, fstop = 0, exposure = 0, heat = 0, time = 0, fade = 0, sunDir = null } = o, L = this.look, P = this.p, t = this.T, q = this.q, W = this.rw, H = this.rh, keep = renderer.autoClear; let cut = !!o.cut || this.fresh; renderer.autoClear = false; this._f = (this._f + 1) % 512;
    const tanV = Math.tan(c.fov * Math.PI / 360) / (c.zoom || 1), aspect = W / H, vp = this._pv.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), dt = Math.max(0, Math.min(0.1, time - this.time)); this.time = time;

    // 1. підготовка
    { const u = P.prep.uniforms, X = this.optics(c, { rate, shutter, focusDist, fstop }), K = X.z, s = X.w, sh = X.x / W, max = H / 40; this.K = K; u.uLin.value = this.lin.texture; u.uD.value = this.depth; u.uVel.value = this.vel.texture; u.uNF.value.set(c.near, c.far, sh * 0.5, 0); u.uCoc.value.set(K, s); P.dc.uniforms.uCoc.value.set(K, s, max);
      const mv = !cut && prevViewProj && sh > 0; this.moving = !!mv; if (mv) u.uM.value.copy(vp).invert().premultiply(prevViewProj); else u.uM.value.identity(); { const e = u.uM.value.elements, n = c.near, r = c.far, A = (r + n) / (r - n), B = -2 * r * n / (r - n); P.m1.uniforms.uW.value.set(e[3], e[7], e[11] * A + e[15] - 1, e[11] * B).multiplyScalar(sh); } u.uMB.value.set(mv ? W : 0, mv ? H : 0, H * MAXB, max);
      if (heat > 0) { const e = c.matrixWorld.elements, X = u.uRx.value.set(e[0], e[1], e[2]).multiplyScalar(2 * tanV * aspect), Y = u.uRy.value.set(e[4], e[5], e[6]).multiplyScalar(2 * tanV), px = 2 * tanV / H; u.uRz.value.set(-e[8], -e[9], -e[10]).addScaledVector(X, -0.5).addScaledVector(Y, -0.5); u.uCam.value.set(e[12], e[13], e[14], 1.6); const yaw = Math.atan2(-e[8], -e[10]), pit = Math.asin(Math.max(-1, Math.min(1, -e[9]))), vx = this._yaw === undefined || cut ? 0 : Math.abs(yaw - this._yaw) / px; this._yaw = yaw;
        u.uHeat.value.set(heat * Math.min(6.5 * H / 1080, 3.0e-4 / px) / (1 + vx * 0.12), time % 600, Math.max(12, 26 * H / 1080), 0); u.uAng.value.set(-yaw / px, pit / px, 0, 0); } else u.uHeat.value.x = 0; }
    this.go('prep', t.pc); const C = t.pc.textures[0], V = t.pc.textures[1]; let cur = C;

    // 2. глибина різкості (вимкнена, якщо діафрагму не задано)
    if (this.K > 0.02) { this.go('dh', t.h, { uC: C }); this.go('dt1', t.n1, { uH: t.h.texture }); this.go('dt2', t.n2, { uH: t.n1.texture }); this.go('dg', t.g, { uH: t.h.texture, uN: t.n2.texture, uNum: q.dof }); this.go('df', t.f, { uF: t.g.textures[0], uNr: t.g.textures[1], uH: t.h.texture, uN: t.n2.texture, uNum: q.dof }); this.go('dc', t.a, { uC: C, uV: V, uF: t.f.textures[0], uNr: t.f.textures[1], uNum: q.small }); cur = t.a.texture; }

    // 3. розмиття рухом
    if (this.moving) { this.go('mt', t.t1, { uV: V, uFirst: 1 }); this.go('mt', t.t2, { uV: t.t1.texture, uFirst: 0 }); this.go('mn', t.t3, { uV: t.t2.texture, uR: Math.ceil((H * MAXB / 2 + 16) / 16) }); const N = q.mb; this.go('m1', t.b, { uC: cur, uV: V, uT: t.t3.texture, uN: N }); this.go('m2', t.a, { uC: t.b.texture, uV: V, uT: t.t3.texture, uN: N }); cur = t.a.texture; }

    // 4. світіння вниз → експозиція → світіння вгору
    { const b = t.bl, u = P.dn.uniforms; let src = cur, w = W, h = H; for (let i = 0; i < b.length; i++) { u.uPx.value.set(1 / w, 1 / h); this.go('dn', b[i], { uT: src, uFirst: i ? 0 : 1 }); src = b[i].texture; w = b[i].width; h = b[i].height; }
      const e = P.ex.uniforms, S = P.tone.uniforms.uSun.value; S.set(0, 0, 2 * tanV, 0); e.uSun.value.set(0, 0, 0, 0); if (sunDir) { const v = this._v.copy(sunDir).multiplyScalar(5000).add(c.position).applyMatrix4(c.matrixWorldInverse); if (v.z < 0) { v.applyMatrix4(c.projectionMatrix); const x = v.x * 0.5 + 0.5, y = v.y * 0.5 + 0.5, m = Math.min(x, 1 - x, y, 1 - y); if (m > 0) { S.x = x; S.y = y; S.w = L.flare * Math.min(1, m / 0.09) ** 1.5; e.uSun.value.set(x, y, 0.0075 / (2 * tanV), H / W); } } } P.tone.uniforms.uSunC.value.fromArray(L.sun);
      { const z = c.matrixWorld.elements, a = sunDir ? Math.max(0, -(z[8] * sunDir.x + z[9] * sunDir.y + z[10] * sunDir.z)) : 0, f = Math.max(0, Math.min(1, (a - L.blackSun[0]) / (L.blackSun[1] - L.blackSun[0]))), k = f * f * (3 - 2 * f), u = P.tone.uniforms; u.uWB.value.set(...L.wb.map((x, i) => x * (1 + (L.wbSun[i] - 1) * k))); const t = Math.max(0, Math.min(1, (0.105 - tanV) / 0.065)); u.uBlk.value.set(L.black * Math.max(k, L.blackTele * t), L.floor, 0.16); }   // що пряміше камера дивиться на сонце, то нижчий чорний і холодніший баланс білого; довгий об'єктив (товстий шар повітря) — теж трохи нижчий чорний
      e.uEx.value.set(L.key, L.adapt, 1 - Math.exp(-dt / 0.3), cut ? 1 : 0); e.uLim.value.set(L.evMin, L.evMax, L.adaptLo, L.bloom * 0.3); e.uNF.value.set(c.near, c.far, focusDist, L.subj); e.uSunK.value = 1 - Math.exp(-dt / 0.05); const lv = Math.min(b.length - 1, 4), nx = this.ei ^ 1; this.go('ex', this.expo[nx], { uT: b[lv].texture, uT2: b[Math.max(0, lv - 1)].texture, uPrev: this.expo[this.ei].texture, uD: this.depth }); this.ei = nx;
      const g = [0.24, 0.21, 0.17, 0.13, 0.10, 0.07, 0.05, 0.03].slice(0, b.length), sum = g.reduce((a, x) => a + x, 0), un = P.up.uniforms; for (let i = b.length - 1; i > 0; i--) { un.uPx.value.set(1 / b[i].width, 1 / b[i].height); un.uW.value.set(i === b.length - 1 ? g[i] / sum : 1, g[i - 1] / sum); this.go('up', b[i - 1], { uT: b[i].texture }); } }

    // 5–6. об'єктив, крива, вивід
    { const u = P.tone.uniforms; u.uLens.value.set(q.k < 0.8 ? 0 : L.ca, L.bloom, L.vig, exposure); u.uCurve.value.set(L.slope, L.toe, L.knee, L.mid); u.uGrade.value.set(L.sat, L.leaf, 0, 0); u.uShad.value.fromArray(L.shad); u.uHigh.value.fromArray(L.high); this.go('tone', t.ldr, { uC: cur, uB: t.bl[0].texture, uE: this.expo[this.ei].texture, uFade: 1 - fade });
      const out = P.out.uniforms, tw = target ? target.width : this.w, th = target ? target.height : this.h; out.uP.value.set(L.sharp, this._f * 7.31 % 97, L.grain, tw === W && th === H ? 0 : 1); out.uAA.value = q.aa ? 0 : 1; this.go('out', target, { uC: t.ldr.texture }); }
    this.fresh = false; renderer.autoClear = keep;
  }

  // відеодрайвер докомпільовує шейдер аж під час першого малювання (розмиття рухом і різкість — до півсекунди): малюємо кожним прохід у крихітну картинку ще під час завантаження
  async prime(renderer = this.r) {
    const T = [1, 2].map(count => rt(2, 2, { count })); for (const k in this.p) { const old = renderer.getRenderTarget(), au = renderer.autoClear; renderer.autoClear = false; draw(renderer, this.p[k], T[/location = 1/.test(this.p[k].fragmentShader) ? 1 : 0]); renderer.setRenderTarget(old); renderer.autoClear = au; renderer.getContext().flush(); await new Promise(r => setTimeout(r, 0)); } T.forEach(t => t.dispose());
  }

  free() { if (!this.T) return; const t = this.T; for (const k in t) for (const x of [].concat(t[k])) x.dispose(); this.hdr.dispose(); this.depth.dispose(); this.vel.dispose(); this.lin.dispose(); this.T = null; }
  dispose() { this.free(); this.expo.forEach(x => x.dispose()); for (const k in this.p) this.p[k].dispose(); }
}
