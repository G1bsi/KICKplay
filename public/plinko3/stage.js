/* ══════════════════════════════════════════════════════════════
   plinko3/stage.js — неонова сцена «Плинко»: темне глянцеве поле, скляні трубки, кілочки зі світними шапками, жетони з іксами й кулька-світляк.
   WebGL2, без three.js і без жодної картинки: усе світло рахується формулами в шейдерах (відстань до трубки → осердя, ореол, пляма й відбиток на полі).
   Правил і часу не знає: гра (plinko3.js) пише стан у stage.board[k], сцена малює його одним кадром.
   Одиниці — ті самі, що у фізиці (phys.js): x праворуч, y вгору, z — від поля до глядача; поле лежить у z = 0. Два поля — два вікна в одному полотні.
   Порядок: спершу суцільне (жетони, кулька, метал, кілочки, поле, стіна з підлогою), потім світло (blend: alpha = 0 — додається, 1 — закриває).
   ══════════════════════════════════════════════════════════════ */
const VER = new URL(import.meta.url).search;      // ?v= — той самий для всіх частин
const [{ context, Programs, texture, buffer, Timer, soon, fence }, { PEGS, X0, X1, SLOTS, SW, SLOT_H, BED, slotX }] = await Promise.all([import('./gl.js' + VER), import('./phys.js' + VER)]);

export const BALL = .36, PIN = .11;                                  // видимі радіуси: разом рівно стільки, скільки у фізиці (.34 + .13)
export const FRAME = { l: -9.3, r: 9.3, b: -.2, t: 26.42 };        // край поля
export const TAG = { w: .92, h: .92, y: 1.12, z: .74, r: .2 };    // жетони: один ряд, кожен рівно під своєю лункою, з проміжками (так просив власник)
export const NAME = { x0: -8.3, x1: 8.3, y0: 24.42, y1: 25.68, z: .3 };       // рядок із ніком
const TUBE = { x: 8.66, b: .24, t: 25.98, R: .85, r: .115, z: .5 };         // контур: синя трубка; її внутрішній бік — рівно стінка фізики (±8.5)
const ARCH = { w: 14.6, t: 28.4, R: 5.2, r: .17, h: .7 }, WALL = -11, FLOOR = -.65;             // рожева арка на стіні позаду
const TEXT = { cols: 8, rows: 3, w: 152, h: Math.round(152 * TAG.h / TAG.w / 4) * 4 };          // клітинки з написами жетонів (по 16 на поле, остання — «?»)
const NW = 1536, NH = Math.round(NW * (NAME.y1 - NAME.y0) / (NAME.x1 - NAME.x0));
export const TRAIL = 18, NEAR = 7;                                          // точок сліду; кілочків, що кидають тінь від кульки
// барви (лінійні): дві основні — синя й рожева; проміжні ікси — їхня суміш; бурштин лише для DOUBLE
export const BLUE = [.025, .30, 1], VIOLET = [.38, .03, 1], ROSE = [1, .03, .28], AMBER = [1, .40, .02], ICE = [.30, .62, 1];
const f = v => (Number.isInteger(v) ? v + '.' : String(v)), v2 = (a, b) => 'vec2(' + f(a) + ',' + f(b) + ')', v3 = c => 'vec3(' + c.map(f) + ')';

// ══ шейдери ══
const VCOM = `
uniform vec4 uCam; uniform vec3 uEye; uniform vec2 uZ;
vec4 proj(vec3 p) { float w = (uEye.z - p.z) / uEye.z; return vec4(((p.xy - uEye.xy) + (uEye.xy - uCam.xy) * w) * uCam.zw, uZ.x + uZ.y * w, w); }
`;
const FCOM = `
uniform vec3 uEye; uniform vec4 uLight;      // uLight: контур 0…1, рожеве 0…1, —, година (для зерна)
layout(location=0) out vec4 o;
const vec3 BLUE = ${v3(BLUE)}, ROSE = ${v3(ROSE)}, ICE = ${v3(ICE)};
float sq(float x) { return x * x; }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float grain() { return (hash(gl_FragCoord.xy + uLight.w) + hash(gl_FragCoord.yx + 71.3 + uLight.w) - 1.) / 255.; }        // зерно в пів-рівня: темні переходи без сходинок і після стиснення
vec3 tone(vec3 c) { c = 1. - exp(-max(c, 0.)); return pow(c, vec3(.4545)) + grain(); }                                       // яскраве саме біліє в осерді, гама вже всередині
vec3 glow(vec3 c) { return 1. - exp(-c); }                                                                                    // ореоли — одразу в екранних одиницях: сходять у нуль без краю
float rbox(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
// контур поля: відстань до осі трубки. Унизу посередині — розрив, де в трубку заходить струм
float contour(vec2 p) {
  vec2 c = vec2(0., ${f((TUBE.t + TUBE.b) / 2)}), h = vec2(${f(TUBE.x)}, ${f((TUBE.t - TUBE.b) / 2)}); float d = abs(rbox(p - c, h, ${f(TUBE.R)}));
  if (p.y < 1.2 && abs(p.x) < .34) d = length(vec2(abs(p.x) - .34, p.y - (${f(TUBE.b)}))); return d;
}
float arch(vec2 p) { return abs(rbox(p - vec2(0., ${f(ARCH.t - 60)}), vec2(${f(ARCH.w)}, 60.), ${f(ARCH.R)})); }
float band(float d, float h) { return h * h / (d * d + h * h); }                 // світло довгої трубки на висоті h над поверхнею
vec3 tubeCore(vec3 hue, float x) { return hue * 2.4 * exp(-x * x * .5) + (hue * .65 + .35) * 3.6 * exp(-x * x * 5.); }       // x — частка радіуса: біле осердя, кольоровий край скла
`;
const SLOTU = `uniform vec4 uS[${SLOTS}];`;       // лунки: барва × сила, w — влучання
const SH = {
  // стіна з вертикальних пів-круглих ребер і глянцева підлога: що під лінією підлоги — те саме світло, віддзеркалене й розмите
  back: [VCOM + `layout(location=0) in vec2 a; out vec2 vP; void main() { vP = mix(${v2(-90, -60)}, ${v2(90, 90)}, a); gl_Position = proj(vec3(vP, ${f(WALL)})); }`,
    FCOM + `uniform vec3 uSeam; in vec2 vP;
    vec3 wall(vec2 p, float blur) {
      float k = 1.45, u = p.x / k, w = fwidth(u) * 1.5, c = fract(u) * 2. - 1., nx = c * .82, nz = sqrt(1. - nx * nx), gap = smoothstep(1., .86 - w * 2., abs(c));
      float detail = smoothstep(.55, .12, w + blur * .25); nx *= detail; nz = mix(1., nz, detail); gap = mix(.82, gap, detail);
      float d = arch(p), sx = abs(p.x) - ${f(ARCH.w)}, side = clamp(-sx * 3., -1., 1.) * sign(p.x) * smoothstep(${f(ARCH.t - 1)}, ${f(ARCH.t - ARCH.R)}, p.y);
      float l = clamp(nz * ${f(ARCH.h)} + nx * side * min(d, 6.) * .55, 0., 9.) / (d * d * .9 + 1.0);                       // рожева арка: ребра світяться з її боку
      vec3 c3 = ROSE * l * .20 * uLight.y;
      float b = length(max(vec2(abs(p.x) - 9.3, p.y - 23.), 0.)), q = 1. / (1. + b * b * .055); c3 += BLUE * q * q * .085 * clamp(nz - nx * sign(p.x) * .75, .05, 2.) * uLight.x;       // синій відсвіт поля
      c3 += vec3(.0045, .006, .011) * (.5 + .5 * nz) * mix(1., .4, smoothstep(12., 30., abs(p.x)));
      c3 *= gap * mix(.35, 1., smoothstep(${f(FLOOR)}, ${f(FLOOR + 3)}, p.y));
      float r = ${f(ARCH.r)} * (1. + blur * 1.4), x = d / r, body = smoothstep(1. + fwidth(x), 1. - fwidth(x), x); vec3 t = tubeCore(ROSE, x) / (1. + blur * 2.6);
      c3 = mix(c3, t * uLight.y + .004, blur > 0. ? exp(-x * x * .7) : body); if (blur <= 0.) c3 += ROSE * (.15 * exp(-max(d - r, 0.) * 2.6) + .02 * exp(-d * .7)) * uLight.y * (1. - body);
      return c3;
    }
    void main() {
      vec3 c; float seam = mix(1., .25 + .75 * smoothstep(0., uSeam.y, abs(gl_FragCoord.x - uSeam.x)), uSeam.z);
      if (vP.y > ${f(FLOOR)}) c = wall(vP, 0.);
      else { float k = (uEye.y - (${f(FLOOR)})) / (uEye.y - vP.y); vec3 F = uEye + (vec3(vP, ${f(WALL)}) - uEye) * k; float t = F.z - (${f(WALL)});
        c = wall(vec2(vP.x, 2. * ${f(FLOOR)} - vP.y), .25 + t * .10) * .42; float e = max(abs(F.x) - 9., 0.), z = F.z * .6; c += BLUE * .05 / (1. + e * e * .35 + z * z * .5) * uLight.x; c += vec3(.0012, .0016, .003);
        c *= smoothstep(0., .5, t) * .7 + .3; }
      o = vec4(tone(c * seam), 1.);
    }`],
  // поле: темний лак. Пляма й відбиток кожної трубки, стовпи світла в лунках, світло кульки з тінями кілочків
  board: [VCOM + `layout(location=0) in vec2 a; out vec2 vP; void main() { vP = mix(${v2(FRAME.l - .1, FRAME.b - .1)}, ${v2(FRAME.r + .1, FRAME.t + .1)}, a); gl_Position = proj(vec3(vP, 0.)); }`,
    FCOM + SLOTU + `in vec2 vP; uniform vec4 uBall; uniform vec3 uHue; uniform vec2 uNear[${NEAR}]; uniform float uBump[14];
    void main() {
      float ed = rbox(vP - ${v2(0, (FRAME.t + FRAME.b) / 2)}, ${v2((FRAME.r - FRAME.l) / 2, (FRAME.t - FRAME.b) / 2)}, 1.75), aa = fwidth(ed); if (ed > aa) discard;
      vec3 V = normalize(vec3(uEye.xy - vP, uEye.z)); vec2 m = vP - V.xy / V.z * ${f(TUBE.z)};                                   // де в лаці видно відбиток трубки, що висить над полем
      float d = contour(vP), dm = contour(m); vec3 alb = vec3(.036, .042, .066), c = vec3(.0016, .0024, .0060) * mix(.75, 1.25, vP.y / 26.);
      c += BLUE * (alb * band(d, .55) * 4.4 + band(d, 3.) * .0075) * uLight.x; c += (BLUE * .8 + .2) * exp(-sq(dm / .15)) * .17 * uLight.x;
      // рожеві відбійники на стінках
      float by = 21.4 - 1.36 - floor((21.4 - 1.36 - vP.y) / 2.72 + .5) * 2.72; int bi = int(floor((21.4 - 1.36 - vP.y) / 2.72 + .5)); if (bi >= 0 && bi < 7) { float s = vP.x < 0. ? 0. : 1., dd = abs(length(vec2(abs(vP.x) - 8.5, vP.y - by)) - .35); c += ROSE * alb * band(dd, .45) * smoothstep(1.36, .4, abs(vP.y - by)) * smoothstep(3.2, .4, dd) * (3.2 + uBump[bi * 2 + int(s)] * 16.) * uLight.y; }
      // лунки: світло стоїть стовпом від жетона вгору
      float k = floor((vP.x - ${f(X0)}) / ${f(SW)}); if (vP.y < ${f(SLOT_H + 1)} && k >= 0. && k < ${f(SLOTS)}) { vec4 s = uS[int(k)]; float h = clamp((vP.y - ${f(BED)}) / ${f(SLOT_H - BED)}, 0., 1.4), x = (vP.x - ${f(X0)}) / ${f(SW)} - k - .5;
        float up = vP.y > ${f(BED)} ? exp(-h * mix(2.6, 1.1, s.w)) * smoothstep(1.06, .55, h) : exp((vP.y - ${f(BED)}) * 2.4); c += s.rgb * up * (.085 + s.w * .50) * (1. - x * x * 2.); }
      if (uBall.w > 0.) {                                                                // кулька світить на поле; кілочки поруч кидають від неї тіні
        vec2 b = vP - uBall.xy; float q = dot(b, b), z = uBall.z, L = 1. / (1. + q / (z * z * 2.2)), sh = 1.; L = L * sqrt(L) + .028 * exp(-q * .16);
        if (q < 16.) for (int i = 0; i < ${NEAR}; i++) { vec2 e = uNear[i] - uBall.xy; float t = dot(e, b) / q; if (t > 0. && t < 1.) { float w = length(e - b * t), R = ${f(PIN)}; sh *= 1. - smoothstep(R + .03 + .22 * (1. - t), R - .05, w) * .8 * smoothstep(16., 5., q); } }
        c += uHue * (alb * 9. + .02) * L * sh * uBall.w; vec2 bm = m - uBall.xy + V.xy / V.z * (${f(TUBE.z)} - z); c += (uHue * .85 + .15) * exp(-dot(bm, bm) / .045) * .22 * uBall.w;
      }
      c += BLUE * exp(-sq((ed + .07) / .035)) * .035 * (.5 + uLight.x);                       // фаска по краю
      o = vec4(tone(c), smoothstep(aa, -aa, ed));                                    // край згладжує alpha-to-coverage: поле суцільне, тож стіна під ним не рахується
    }`],
  // тримачі трубок, перегородки лунок, рейка й скидач: m — матеріал, для скидача ще зсув uMove і розкриті губки
  solid: [VCOM + `layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=2) in float m; uniform vec2 uMove; out vec3 vP, vN; flat out float vM;
    void main() { vec3 p = a; vN = n; vM = m; if (m > 6.5) { float s = m > 7.5 ? 1. : -1., an = uMove.y * s, c = cos(an), z = sin(an); vec2 h = vec2(s * .62, 23.62), q = p.xy - h; p.xy = h + vec2(c * q.x - z * q.y, z * q.x + c * q.y); vN.xy = vec2(c * n.x - z * n.y, z * n.x + c * n.y); } if (m > 5.5) p.x += uMove.x; vP = p; gl_Position = proj(p); }`,
    FCOM + SLOTU + `uniform vec3 uHue; uniform vec4 uBall; uniform vec2 uMove; in vec3 vP, vN; flat in float vM;
    void main() {
      vec3 N = normalize(vN), V = normalize(uEye - vP), R = reflect(-V, N), c;
      vec3 env = BLUE * smoothstep(.45, .9, abs(R.x)) * .5 * uLight.x + vec3(.5, .6, .8) * smoothstep(.55, .95, R.y) * .22;            // студія: сині трубки з боків, холодне світло згори
      vec3 bl = vec3(0.); if (uBall.w > 0.) { vec3 l = uBall.xyz - vP; float q = dot(l, l); bl = uHue * max(dot(N, l) / sqrt(q) * .7 + .3, 0.) / (1. + q * 3.) * uBall.w; }
      if (vM < .5) c = vec3(.012, .014, .02) + env * .35 + BLUE * .05 * band(contour(vP.xy) - .1, .25) * uLight.x;                        // тримачі трубок
      else if (vM < 1.5) {                                                                                                          // перегородки: акрил, що світиться торцем
        float x = (vP.x - ${f(X0)}) / ${f(SW)}; int k = clamp(int(floor(x + .5)), 1, ${SLOTS - 1}); vec4 A = uS[k - 1], B = uS[k]; float h = clamp((vP.y - ${f(BED)}) / ${f(SLOT_H - BED)}, 0., 1.);
        c = BLUE * (.10 + .16 * h) * uLight.x + ICE * .9 * smoothstep(.955, .985, h) * uLight.x + (A.rgb * (.16 + A.w * .9) + B.rgb * (.16 + B.w * .9)) * exp(-h * 1.8) * .7; c = c * (N.z > .5 ? 1. : .42) + bl * .5; }
      else if (vM < 2.5) { c = vec3(.012, .016, .028) + env * .8 + BLUE * .10 * uLight.x + bl; }                                                            // рейка
      else { c = vec3(.016, .018, .026) + env * .55 + bl * 1.2; if (vM > 6.5) c += uHue * .16; else if (N.z > .9) { vec2 q = vec2(max(abs(vP.x - uMove.x) - .52, 0.), vP.y - 24.); c += (uHue * 2.2 + .5) * smoothstep(.055, .03, length(q)) + uHue * .16 * exp(-length(q) * 9.); } }
      o = vec4(tone(c), 1.);
    }`],
  // кілочки: темне тіло, світна шапка. b.xy — прогин і дзвін після удару, b.z — спалах
  pins: [VCOM + `layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=4) in vec2 i; layout(location=5) in vec4 b; out vec3 vP, vN; out vec2 vG; out float vH;
    void main() { vec3 p = a; p.xy += b.xy * a.z * a.z; vN = normalize(vec3(n.xy, n.z - dot(n.xy, b.xy) * 2. * a.z)); p.xy += i; vP = p; vG = b.zw; vH = a.z; gl_Position = proj(p); }`,
    FCOM + `uniform vec3 uHue; uniform vec4 uBall; in vec3 vP, vN; in vec2 vG; in float vH;
    void main() {
      vec3 N = normalize(vN), V = normalize(uEye - vP); float up = smoothstep(.42, .80, vH), nv = max(dot(N, V), 0.);
      vec3 c = vec3(.010, .012, .018) + BLUE * .05 * abs(N.x) * vG.y; if (uBall.w > 0.) { vec3 l = uBall.xyz - vP; float q = dot(l, l); c += uHue * max(dot(N, l) / sqrt(q) * .6 + .4, 0.) * .9 / (1. + q * 2.) * uBall.w; }
      c += up * (ICE * (.55 + .75 * nv) * vG.y + (uHue * 3.4 + vec3(1.6) * nv) * vG.x); o = vec4(tone(c), 1.);
    }`],
  // жетони: t0 — місце й оберт, t1 — клітинка напису, вид, підсвітка, t2 — розмір, виліт, влучання; hue — барва
  tags: [VCOM + `layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=4) in vec4 t0; layout(location=5) in vec4 t1; layout(location=6) in vec3 t2; layout(location=7) in vec3 hue; out vec3 vN; out vec2 vU; flat out vec4 vT; flat out float vF, vW; flat out vec3 vH;
    void main() { float c = cos(t0.w), s = sin(t0.w); vec3 p = vec3(a.x, a.y * c - a.z * s, a.y * s + a.z * c); vN = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c); vF = a.z > 0. ? 1. : -1.; vU = vec2(a.x, a.y * vF); vT = t1; vW = t2.z; vH = hue; p.xy *= t2.x; p += t0.xyz; p.z += abs(s) * ${f(TAG.h / 2 - .1)} + t2.y; gl_Position = proj(p); }`,
    FCOM + `uniform sampler2D tText; in vec3 vN; in vec2 vU; flat in vec4 vT; flat in float vF, vW; flat in vec3 vH;
    void main() {
      bool face = vF > 0.; vec2 cell = face ? vT.xy : vec2(0., ${f(TEXT.rows - 1)}), S = vec2(${f(TEXT.cols)}, ${f(TEXT.rows)}), q = vec2(vU.x / ${f(TAG.w)} + .5, .5 - vU.y / ${f(TAG.h)}), u = (clamp(q, .01, .99) + cell) / S;
      float ink = texture(tText, u, -.8).r, soft = textureLod(tText, (clamp(q, .06, .94) + cell) / S, 3.).r, lum = dot(vH, vec3(.25, .65, .1)); bool full = face && vT.z > 1.5, dark = full && lum > .30;
      vec3 hue = face ? vH : ICE * .5; float d = rbox(vU, ${v2(TAG.w / 2, TAG.h / 2)}, ${f(TAG.r)}), e = fwidth(d), rim = smoothstep(.030 + e, .030 - e * .5, abs(d + .034)), lift = clamp(1. + vT.w, 0., 2.);
      vec3 deep = hue * hue * .7 + hue * .3 * step(.5, hue), body = vec3(.003, .004, .008) + (full ? deep * 1.6 + (dark ? .07 : 0.) : deep * (.115 + .06 * q.y)) + deep * vW * (full ? .9 : .80);      // заливка чистіша за обідок: на стрімі колір тримає саме вона
      if (!dark) body += hue * soft * .13;
      vec3 c = mix(body, dark ? vec3(.004) : mix(vec3(2.6), hue * .4 + 2.2, .5) * (face ? 1. : .10), ink); c += rim * (deep * 1.3 + hue * .5 + .02 + vW * .25) * (face ? 1. : .30) * (1. - ink);
      c *= mix(.45, 1., abs(normalize(vN).z)) * lift; o = vec4(tone(c), 1.);
    }`],
  ball: [VCOM + `layout(location=0) in vec3 a; uniform vec4 uBall; uniform vec4 uRot; uniform float uR; out vec3 vP, vN, vO; vec3 rot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
    void main() { vN = rot(uRot, a); vO = a; vP = uBall.xyz + vN * uR; gl_Position = proj(vP); }`,
    FCOM + `uniform vec3 uHue; in vec3 vP, vN, vO;
    void main() {
      vec3 N = normalize(vN), V = normalize(uEye - vP), O = normalize(vO); float nv = max(dot(N, V), 0.), h = abs(O.y), w = fwidth(O.y), groove = smoothstep(.075 + w, .075 - w, abs(h - .34)) * smoothstep(.22, .05, w);      // дві тонкі борозни: видно, як котиться
      vec3 c = uHue * (1. + 3. * nv * nv) + vec3(2.2) * pow(nv, 6.) + uHue * .2 * N.y; c *= 1. - .72 * groove; o = vec4(tone(c), 1.);
    }`],
  // ── світло ──
  tube: [VCOM + `layout(location=0) in vec2 a; out vec2 vP; void main() { vP = a; gl_Position = proj(vec3(a, ${f(TUBE.z)})); }`,
    FCOM + `in vec2 vP; void main() {
      float d = contour(vP), x = d / ${f(TUBE.r)}, e = fwidth(x), body = smoothstep(1. + e, 1. - e, x); vec2 q = vP - ${v2(0, (TUBE.t + TUBE.b) / 2)};
      float run = smoothstep(0., .06, uLight.x * 1.06 - (vP.y - (${f(TUBE.b)})) / ${f(TUBE.t - TUBE.b)} * 1.);                         // запалюється знизу вгору
      vec3 c = tubeCore(BLUE, x); float sd = rbox(q, ${v2(TUBE.x, (TUBE.t - TUBE.b) / 2)}, ${f(TUBE.R)}); c += vec3(1.2) * exp(-sq((sd / ${f(TUBE.r)} - .52) / .16));            // відблиск на склі
      if (vP.y < 0. && abs(vP.x) < .62) c = mix(vec3(.004), c, smoothstep(.52, .62, abs(vP.x)));                                                       // чорні кінці трубки
      vec3 dead = vec3(.010, .014, .024), g = BLUE * (.62 * exp(-max(d - ${f(TUBE.r)}, 0.) * 6.) + .16 * exp(-d * 1.7)) * smoothstep(1.7, .6, d);
      o = vec4(tone(mix(dead, c, run)) * body + glow(g * run) * (1. - body), body);
    }`],
  // відбійники: рожеві півкільця біля стінок
  bump: [VCOM + `layout(location=0) in vec2 a; layout(location=4) in vec2 i; layout(location=5) in vec4 b; out vec2 vP; out float vG; void main() { vP = (a * 2. - 1.) * 1.5; vG = b.z; gl_Position = proj(vec3(i + vP, ${f(TUBE.z)})); vP.x *= -sign(i.x); }`,
    FCOM + `in vec2 vP; in float vG; void main() {
      if (vP.x < -.02) discard; float d = abs(length(vP) - .35), x = d / .10, e = fwidth(x), body = smoothstep(1. + e, 1. - e, x); vec3 c = tubeCore(ROSE, x) * (1. + vG * 1.6);
      vec3 g = ROSE * (.55 * exp(-max(d - .1, 0.) * 7.) + .10 * exp(-d * 2.6)) * (1. + vG * 2.) * smoothstep(1.08, .4, d); o = vec4(tone(c * uLight.y + .006) * body + glow(g * uLight.y) * (1. - body), body);
    }`],
  // ореоли кілочків: тихо — крихітний, після удару — великий
  haze: [VCOM + `layout(location=0) in vec2 a; layout(location=4) in vec2 i; layout(location=5) in vec4 b; out vec2 vP; out vec2 vG; void main() { float r = .34 + min(1., b.z * 2.5) * 1.05; vP = (a * 2. - 1.) * r; vG = b.zw; gl_Position = proj(vec3(i + b.xy * .7 + vP, .86)); }`,
    FCOM + `uniform vec3 uHue; in vec2 vP; in vec2 vG; void main() { float d = length(vP), R = .34 + min(1., vG.x * 2.5) * 1.05; o = vec4(glow((ICE * .34 * exp(-d * 9.) * vG.y + uHue * vG.x * (1.3 * exp(-d * 5.) + .30 * exp(-d * 2.2))) * smoothstep(R, R * .45, d)), 0.); }`],
  // ореол жетона на полі позаду
  halo: [VCOM + `layout(location=0) in vec2 a; layout(location=4) in vec4 t0; layout(location=5) in vec4 t1; layout(location=6) in vec3 t2; layout(location=7) in vec3 hue; out vec2 vP; flat out vec3 vC; void main() { float on = max(0., cos(t0.w)) * max(0., 1. + t1.w); vC = hue * on * (.30 + t2.z * 1.1 + (t1.z > 1.5 ? .25 : 0.)); vP = (a * 2. - 1.) * vec2(1.35, 1.6); gl_Position = proj(vec3(t0.xy + vP * t2.x, .06)); }`,
    FCOM + `in vec2 vP; flat in vec3 vC; void main() { float d = max(rbox(vP, ${v2(TAG.w / 2, TAG.h / 2)}, ${f(TAG.r)}), 0.); o = vec4(glow(vC * exp(-d * 4.2) * smoothstep(.9, .35, d)), 0.); }`],
  // кулька: ореол і слід. i — місце, сила; розмір
  aura: [VCOM + `layout(location=0) in vec2 a; layout(location=4) in vec4 i; uniform float uBz; out vec2 vP; flat out vec2 vA; void main() { vP = (a * 2. - 1.); vA = i.zw; gl_Position = proj(vec3(i.xy + vP * i.w, uBz)); }`,
    FCOM + `uniform vec3 uHue; in vec2 vP; flat in vec2 vA; void main() { float d = length(vP); if (vA.x < 0.) { float r = d * vA.y, q = max(r - ${f(BALL)}, 0.); o = vec4(glow(uHue * -vA.x * (.95 * exp(-q * 5.) + .20 * exp(-q * 1.5)) * smoothstep(1., .35, d)), 0.); } else o = vec4(glow((uHue + .12) * vA.x * exp(-d * d * 3.5) * smoothstep(1., .7, d)), 0.); }`],
  // нік — світними літерами: біле осердя, барва платформи довкола
  name: [VCOM + `layout(location=0) in vec2 a; uniform float uRow; out vec2 vU; void main() { vU = vec2(a.x, (uRow + 1. - a.y) * .5); gl_Position = proj(vec3(mix(${v2(NAME.x0, NAME.y0)}, ${v2(NAME.x1, NAME.y1)}, a), ${f(NAME.z)})); }`,
    FCOM + `uniform sampler2D tName; uniform vec3 uGlow; in vec2 vU; void main() { vec4 t = texture(tName, vU, -.5); float s = textureLod(tName, vU, 3.).a, s2 = textureLod(tName, vU, 4.6).a; float a = t.a * uLight.x; o = vec4(t.rgb * uLight.x + glow(uGlow * (s * .32 + s2 * .30) * uLight.x) * (1. - a), a); }`],
};

// ══ геометрія ══
class Mesh {
  constructor() { this.v = []; this.i = []; }
  vert(p, n, m) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], m || 0); return this.v.length / 7 - 1; }
  // брусок із заокругленими ребрами r
  box(x0, x1, y0, y1, z0, z1, r, m) {
    const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], e = r * .42;
    for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
      const u = (ax + 1) % 3, w = (ax + 2) % 3, g = a => [-h[a], -h[a] + e, -h[a] + r, h[a] - r, h[a] - e, h[a]], U = g(u), W = g(w), b = this.v.length / 7;
      for (const q of W) for (const t of U) {
        const p = [0, 0, 0]; p[ax] = s * h[ax]; p[u] = t; p[w] = q; const k = p.map((v, i) => Math.max(-h[i] + r, Math.min(h[i] - r, v))), d = p.map((v, i) => v - k[i]), l = Math.hypot(...d) || 1, n = d.map(v => v / l);
        this.vert(k.map((v, i) => v + n[i] * r + c[i]), n, m);
      }
      for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { const a = b + j * 6 + i; if (s > 0) this.i.push(a, a + 1, a + 7, a, a + 7, a + 6); else this.i.push(a, a + 7, a + 1, a, a + 6, a + 7); }
    }
    return this;
  }
  // жетон: закруглений прямокутник w×h, пів-товщина d, кути R, фаска e
  plate(w, h, d, R, e) {
    const n = 7, ring = (q, z, nz) => { const b = this.v.length / 7, k = Math.sqrt(1 - nz * nz); for (let c = 0; c < 4; c++) for (let i = 0; i < n; i++) { const a = (c + i / (n - 1)) * Math.PI / 2, x = Math.cos(a), y = Math.sin(a); this.vert([(c % 3 ? -1 : 1) * (w / 2 - R) + x * (R - q), (c < 2 ? 1 : -1) * (h / 2 - R) + y * (R - q), z], [x * k, y * k, nz], 0); } return b; };
    const N = n * 4, fan = (s) => { const c = this.vert([0, 0, s * d], [0, 0, s], 0), b = ring(e, s * d, s); for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (s > 0) this.i.push(c, b + i, b + j); else this.i.push(c, b + j, b + i); } };
    fan(1); fan(-1); const L = [ring(e, d, 1), ring(e * .3, d - e * .3, .7), ring(0, d - e, 0), ring(0, e - d, 0), ring(e * .3, e * .3 - d, -.7), ring(e, -d, -1)];
    for (let k = 0; k < 5; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, a = L[k] + i, b = L[k] + j, c = L[k + 1] + i, q = L[k + 1] + j; this.i.push(a, c, q, a, q, b); }
    return this;
  }
  // тіло обертання: профіль [радіус, висота]; axis: 'z' (кілочок) або 'x' (стрижень); at — місце
  lathe(prof, seg, axis, at, m) {
    const b = this.v.length / 7, n = prof.length, N = prof.map((p, i) => { const a = prof[Math.max(0, i - 1)], c = prof[Math.min(n - 1, i + 1)], x = c[1] - a[1], y = a[0] - c[0], l = Math.hypot(x, y) || 1; return [x / l, y / l]; });
    for (let j = 0; j < n; j++) for (let i = 0; i <= seg; i++) {
      const t = i / seg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), P = (r, z) => (axis === 'z' ? [c * r, s * r, z] : [z, c * r, s * r]);
      this.vert(P(prof[j][0], prof[j][1]).map((v, k) => v + at[k]), P(N[j][0], N[j][1]), m);
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < seg; i++) { const a = b + j * (seg + 1) + i, c = a + seg + 1; this.i.push(a, a + 1, c + 1, a, c + 1, c); }
    return this;
  }
}
const dome = (r, z, k, n = 5) => { const a = []; for (let i = 0; i <= n; i++) { const t = i / n * Math.PI / 2; a.push([Math.max(1e-4, r * Math.cos(t)), z + k * Math.sin(t)]); } return a; };

// знаки платформ — прості фігури
function badge(g, kind, x, y, h) {
  g.save(); g.translate(x - h / 2, y - h / 2); g.scale(h / 20, h / 20);
  if (kind === 'youtube') { g.fillStyle = '#ff3b30'; g.beginPath(); g.roundRect(-3, 1.5, 26, 17, 4.6); g.fill(); g.fillStyle = '#fff'; g.fill(new Path2D('M7.4 5.9v8.2l7-4.1z')); }
  else if (kind === 'twitch') { g.fillStyle = '#a97bff'; g.fill(new Path2D('M3.6 0 1 3.4V17h4.6v3h2.6l3-3h3.7L19 12.9V0zM16.9 11.9l-2.8 2.8h-4l-2.4 2.4v-2.4H4.2V2h12.7zM14.4 5v5.2h-2V5zM10 5v5.2H8V5z'), 'evenodd'); }
  else { g.fillStyle = '#5cf51e'; g.fill(new Path2D('M1.5 0h6v4.4h2V2.2h2.2V0h6.8v6.6h-2.2v2.2h-2.2v2.4h2.2v2.2h2.2V20h-6.8v-2.2H9.500v-2.200h-2V20h-6z')); }
  g.restore();
}
// барва ікса: 0 — найменший (синій), 1 — найбільший зі звичайних (рожевий), між ними — фіолетові
const heat = (t, out, o) => { const a = t < .5 ? BLUE : VIOLET, b = t < .5 ? VIOLET : ROSE, q = t < .5 ? t * 2 : t * 2 - 1; for (let i = 0; i < 3; i++) out[o + i] = a[i] + (b[i] - a[i]) * q; };

export async function createStage() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), gl = context(canvas), units = { tText: 0, tName: 1 }, P = new Programs(gl, units, {}), prog = {};
  let turn = 0; for (const k in SH) { prog[k] = P.add(k, SH[k][0], SH[k][1]); if (++turn % 4 === 0) await soon(); }

  // ── буфери ──
  const vao = (bind) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); bind(); gl.bindVertexArray(null); return v; };
  const at = (loc, n, stride, off, div) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, off); if (div) gl.vertexAttribDivisor(loc, div); };
  const quad = buffer(gl, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])), sheet = extra => vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, quad); at(0, 2, 8, 0); if (extra) extra(); }), vQuad = sheet();
  function mesh(m, extra) {
    const vb = buffer(gl, new Float32Array(m.v)), v = vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, vb); at(0, 3, 28, 0); at(1, 3, 28, 12); at(2, 1, 28, 24); if (extra) extra(); buffer(gl, new Uint16Array(m.i), gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); });
    return { v, n: m.i.length };
  }
  const rig = new Mesh();
  // тримачі: тонкі скоби поперек трубки
  const clip = (x, y, side) => { const a = side ? .24 : .07, b = side ? .07 : .24; rig.box(x - a, x + a, y - b, y + b, 0, TUBE.z + .2, .03, 0); };
  for (const y of [2.6, 9.16, 14.6, 22.76]) { clip(-TUBE.x, y, 1); clip(TUBE.x, y, 1); } for (const x of [-5.4, 0, 5.4]) clip(x, TUBE.t, 0); for (const x of [-5.4, 5.4]) clip(x, TUBE.b, 0);
  for (let k = 1; k < SLOTS; k++) rig.box(X0 + k * SW - .04, X0 + k * SW + .04, BED, SLOT_H + .04, 0, .62, .03, 1);
  const fixed = mesh(rig); await soon();
  const car = new Mesh();
  car.lathe([[.06, X0], [.06, X1]], 12, 'x', [0, 24.02, .5], 2);
  car.box(-.78, .78, 23.74, 24.26, .14, .86, .09, 6); car.box(-.53, -.42, 22.78, 23.80, .24, .74, .04, 7).box(.42, .53, 22.78, 23.80, .24, .74, .04, 8);
  const cart = mesh(car);
  // трубка контуру — рамка з чотирьох смуг: середину поля вона не чіпає
  const X = TUBE.x, Yb = TUBE.b, Yt = TUBE.t, q = 1.7, strip4 = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y0, x1, y1, x0, y1];
  const tubeB = buffer(gl, new Float32Array([...strip4(-X - q, Yb - q, X + q, Yb + q), ...strip4(-X - q, Yt - q, X + q, Yt + q), ...strip4(-X - q, Yb + q, -X + q, Yt - q), ...strip4(X - q, Yb + q, X + q, Yt - q)])), vTube = vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, tubeB); at(0, 2, 8, 0); });
  // кілочки
  const pins = PEGS.map((p, i) => i).filter(i => !PEGS[i].r), bumps = PEGS.map((p, i) => i).filter(i => PEGS[i].r), pinAt = new Int16Array(PEGS.length); pins.forEach((i, k) => { pinAt[i] = k; }); bumps.forEach((i, k) => { pinAt[i] = k; });
  const herd = list => { const pos = buffer(gl, new Float32Array(list.flatMap(i => [PEGS[i].x, PEGS[i].y]))), data = new Float32Array(list.length * 4), dyn = buffer(gl, data, gl.DYNAMIC_DRAW); return { data, dyn, count: list.length, bind: () => { gl.bindBuffer(gl.ARRAY_BUFFER, pos); at(4, 2, 8, 0, 1); gl.bindBuffer(gl.ARRAY_BUFFER, dyn); at(5, 4, 16, 0, 1); } }; };
  const pinH = herd(pins), bumpH = herd(bumps), pinM = mesh(new Mesh().lathe([[PIN * .74, 0], [PIN * .74, .44], [PIN, .50], [PIN, .80], ...dome(PIN, .80, PIN * .8)], 14, 'z', [0, 0, 0]), pinH.bind), vHaze = sheet(pinH.bind), vBump = sheet(bumpH.bind);
  // жетони
  const TN = 14, tagD = new Float32Array(SLOTS * TN), tagB = buffer(gl, tagD, gl.DYNAMIC_DRAW), tagBind = () => { gl.bindBuffer(gl.ARRAY_BUFFER, tagB); at(4, 4, TN * 4, 0, 1); at(5, 4, TN * 4, 16, 1); at(6, 3, TN * 4, 32, 1); at(7, 3, TN * 4, 44, 1); }, tags = mesh(new Mesh().plate(TAG.w, TAG.h, .05, TAG.r, .03), tagBind), vHalo = sheet(tagBind);
  const S = new Mesh(); { const a = 36, b = 20; for (let j = 0; j <= b; j++) for (let i = 0; i <= a; i++) { const t = i / a * Math.PI * 2, u = j / b * Math.PI; S.vert([Math.sin(u) * Math.cos(t), Math.cos(u), Math.sin(u) * Math.sin(t)], [0, 0, 0]); } for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) { const q = j * (a + 1) + i, w = q + a + 1; S.i.push(q, q + 1, w + 1, q, w + 1, w); } }
  const ballM = mesh(S), auraD = new Float32Array((TRAIL + 1) * 4), auraB = buffer(gl, auraD, gl.DYNAMIC_DRAW), vAura = sheet(() => { gl.bindBuffer(gl.ARRAY_BUFFER, auraB); at(4, 4, 16, 0, 1); }); await soon();

  // ── написи ──
  const font = (w, px) => w + ' ' + px + "px Oswald, 'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif";
  if (document.fonts) await Promise.race([Promise.all([document.fonts.load("800 40px Manrope", 'x0D'), document.fonts.load(font(600, 40), 'Аа')]).catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true }); };
  const wideFont = (w, px) => w + ' ' + px + 'px Manrope, Arial, sans-serif';      // цифри жетонів — звичайної ширини, не вузькі
  const tx = cv(TEXT.w, TEXT.h), nx = cv(NW, NH), texts = [];
  for (let k = 0; k < 2; k++) { texts[k] = texture(gl, 0, { w: TEXT.w * TEXT.cols, h: TEXT.h * TEXT.rows, fmt: 'rgba', mips: true, aniso: 4 }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3); }
  const names = texture(gl, 1, { w: NW, h: NH * 2, fmt: 'rgba', mips: true, aniso: 4 }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 5);
  let staleT = [true, true], staleN = true;
  function cell(k, i, str) {   // напис жетона i поля k: біле — літери
    const g = tx, w = TEXT.w, h = TEXT.h; g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    // усі числа однакові заввишки й своїх пропорцій: x менший, цифри більші; у DOUBLE зверху x2, знизу слово
    const size = (s, tall) => { g.font = wideFont(800, 200); return 200 * tall / g.measureText('0').actualBoundingBoxAscent; }, wide = w * .84;
    const line = (parts, y, tall) => {
      const L = parts.map(([s, q]) => { const px = size(s, tall * q); g.font = wideFont(800, px); return { s, px, w: g.measureText(s).width }; }), W = L.reduce((q, l) => q + l.w, 0), fit = Math.min(1, wide / W), sy = fit; let x = -W / 2;      // довші числа меншають цілком: пропорції цифр завжди свої
      g.save(); g.translate(w / 2, y + tall * sy / 2); g.scale(fit, fit); g.textAlign = 'left'; g.lineWidth = w * .014; for (const l of L) { g.font = wideFont(800, l.px); g.strokeText(l.s, x, 0); g.fillText(l.s, x, 0); x += l.w; } g.restore();
    };
    const num = /^x(\d+)$/.exec(str);
    if (num) line([['x', .66], [num[1], 1]], h / 2, w * .46);
    else if (str === 'DOUBLE') { line([['x', .7], ['2', 1]], h * .37, w * .40); line([[str, 1]], h * .76, w * .24); }
    else line([[str, 1]], h / 2, w * .46);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texts[k].t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, (i % TEXT.cols) * w, Math.floor(i / TEXT.cols) * h, gl.RGBA, gl.UNSIGNED_BYTE, g.canvas); staleT[k] = true;
  }
  for (let k = 0; k < 2; k++) cell(k, TEXT.cols * (TEXT.rows - 1), '?');

  await P.ready();
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const timer = new Timer(gl), sl = new Float32Array(SLOTS * 4), near = new Float32Array(NEAR * 2), bumpG = new Float32Array(14);
  const mk = () => ({
    cam: { x: 0, y: 11.3, h: 15, ex: 0, ey: 0 }, view: { x: 0, y: 0, w: 1, h: 1 }, hue: [.11, 1, .03], lamp: 1, calm: 1,
    pins: new Float32Array(PEGS.length * 3), ball: { on: false, x: 0, y: 0, z: .5, k: 1, q: [0, 0, 0, 1] }, trail: new Float32Array(TRAIL * 3), cart: { x: 0, jaw: 0 },      // k — розмір і сила кульки 0…1
    tags: Array.from({ length: SLOTS }, () => ({ turn: Math.PI, kind: 0, heat: 0, lit: 0, dy: 0, dz: 0, size: 1 })), slots: new Float32Array(SLOTS), dim: true,
  });
  const stage = { canvas, gl, timer, board: [mk(), mk()], n: 1, width: 0, height: 0, post: null };
  stage.reset = k => { const b = mk(); b.view = stage.board[k].view; b.cam = stage.board[k].cam; stage.board[k] = b; return b; };
  stage.label = (k, i, str) => cell(k, i, str);                       // i — номер лунки
  /* нік угорі поля; повертає, де місце для аватарки (одиниці сцени) */
  stage.name = (k, nick, o = {}) => {
    const g = nx, mid = NH / 2; g.clearRect(0, 0, NW, NH); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.direction = 'ltr'; stage.board[k].dim = !!o.dim;
    // знак платформи — ліворуч, на сталому місці: нік біжить, а він стоїть
    const left = o.icon ? NH * 1.6 : 0; if (o.icon) badge(g, o.icon, NH * .95, mid, NH * .62);
    // обраний — на суцільній плашці кольору платформи; поки ніки біжать — просто напис
    const win = !!o.avatar, av = win ? NH * .92 : 0, pad = win ? NH * .42 : 0, free = NW - (o.icon ? left + 60 : 120) - av - pad; let px = 68; g.font = wideFont(800, px); let w = nick ? g.measureText(nick).width : 0; if (w > free) { px *= free / w; g.font = wideFont(800, px); w = free; }
    const all = w + av + pad, x0 = Math.max(left + 15, (NW - all) / 2), ax = x0 + NH * .45, x = x0 + av, ph = NH * .86;
    if (win) { g.fillStyle = o.hue || '#5cff2e'; g.beginPath(); g.roundRect(x0, mid - ph / 2, all, ph, ph / 2); g.fill(); }
    const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(o.hue || ''), light = !m || m[1] * .3 + m[2] * .59 + m[3] * .11 > 140;
    g.font = wideFont(800, px); g.fillStyle = o.dim ? 'rgba(190,206,232,.82)' : win && light ? '#07110a' : '#fff'; if (nick) g.fillText(nick, x, mid + px * .36);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, names.t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, k * NH, gl.RGBA, gl.UNSIGNED_BYTE, g.canvas); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); staleN = true;
    const u = (NAME.x1 - NAME.x0) / NW; return { x: NAME.x0 + ax * u, y: (NAME.y0 + NAME.y1) / 2, d: NH * .68 * u, w: w * u };
  };
  stage.resize = (w, h, dpr) => {
    const k = Math.min(dpr || 1, 2, Math.sqrt(3.9e6 / Math.max(1, w * h))), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)); stage.width = w; stage.height = h; stage.scale = k;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  };
  // точка сцени → пікселі сторінки (для аватарки); камера — та сама, якою намальовано кадр
  stage.at = (k, x, y, z) => { const { cam: c, view: v } = stage.board[k], D = c.h * EYE, w = (D - z) / D, ex = c.x + c.ex, ey = c.y + c.ey, a = v.w / v.h; return { x: v.x + v.w * (.5 + ((x - ex) / w + ex - c.x) / (a * c.h) / 2), y: v.y + v.h * (.5 - ((y - ey) / w + ey - c.y) / c.h / 2), s: v.h / 2 / c.h / w }; };
  const EYE = 4.1;                                                     // відстань камери — у пів-висотах кадру (кут ≈ 27°)

  let only = null, mute = false, tick = 0;                             // пробний кадр малює по одному шейдеру
  const soft = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  function draw(k) {
    const b = stage.board[k], c = b.cam, v = b.view, a = v.w / v.h, D = c.h * EYE, wn = (D - 3) / D, wf = (D + 13) / D, A = -2 / (1 / wn - 1 / wf), B = 1 - A / wf, s = stage.scale, ball = b.ball, bk = ball.on ? ball.k : 0, rose = soft(.35, 1, b.lamp);
    const X = Math.round(v.x * s), Y = Math.round((stage.height - v.y - v.h) * s), W = Math.round(v.w * s), H = Math.round(v.h * s); gl.viewport(X, Y, W, H); gl.scissor(X, Y, W, H);
    const use = p => { mute = !!only && p !== only; gl.useProgram(p.p); const u = p.u; if (u.uCam) gl.uniform4f(u.uCam, c.x, c.y, 1 / (a * c.h), 1 / c.h); if (u.uEye) gl.uniform3f(u.uEye, c.x + c.ex, c.y + c.ey, D); if (u.uZ) gl.uniform2f(u.uZ, A, B); if (u.uLight) gl.uniform4f(u.uLight, b.lamp, rose, 0, tick % 8 * 17.3); if (u.uHue) gl.uniform3fv(u.uHue, b.hue); if (u.uBall) gl.uniform4f(u.uBall, ball.x, ball.y, ball.z, bk); if (u.uS) gl.uniform4fv(u.uS, sl); return u; };
    const el = (m, n) => { if (mute) return; gl.bindVertexArray(m.v); if (n) gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, n); else gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); };
    const flat = (vao, n) => { if (mute) return; gl.bindVertexArray(vao); if (n) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); else gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    const send = (buf, data) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data); };
    let u;
    // стан → масиви
    for (let i = 0; i < SLOTS; i++) {
      const t = b.tags[i], o = i * TN, h = o + 11; tagD[o] = slotX(i); tagD[o + 1] = TAG.y + t.dy; tagD[o + 2] = TAG.z; tagD[o + 3] = t.turn; tagD[o + 4] = i % TEXT.cols; tagD[o + 5] = Math.floor(i / TEXT.cols); tagD[o + 6] = t.kind; tagD[o + 7] = t.lit; tagD[o + 8] = t.size; tagD[o + 9] = t.dz; tagD[o + 10] = b.slots[i];
      if (t.kind === 1) { tagD[h] = AMBER[0]; tagD[h + 1] = AMBER[1]; tagD[h + 2] = AMBER[2]; } else if (t.kind === 2) { tagD[h] = b.hue[0]; tagD[h + 1] = b.hue[1]; tagD[h + 2] = b.hue[2]; } else heat(t.heat, tagD, h);
      const on = Math.max(0, Math.cos(t.turn)) * Math.max(0, 1 + t.lit); for (let j = 0; j < 3; j++) sl[i * 4 + j] = tagD[h + j] * on; sl[i * 4 + 3] = b.slots[i];
    }
    send(tagB, tagD);
    for (let i = 0; i < PEGS.length; i++) { const H = PEGS[i].r ? bumpH : pinH, d = H.data, o = pinAt[i] * 4; d[o] = b.pins[i * 3]; d[o + 1] = b.pins[i * 3 + 1]; d[o + 2] = b.pins[i * 3 + 2]; d[o + 3] = b.calm * soft(0, .25, b.lamp * 1.25 - (1 - PEGS[i].y / 26)); if (PEGS[i].r) bumpG[pinAt[i]] = d[o + 2]; }
    send(pinH.dyn, pinH.data); send(bumpH.dyn, bumpH.data);
    if (bk) {   // найближчі кілочки — для тіней
      const best = []; for (const i of pins) { const p = PEGS[i], d = (p.x - ball.x) ** 2 + (p.y - ball.y) ** 2; if (d < 7) best.push([d, p]); } best.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < NEAR; i++) { near[i * 2] = best[i] ? best[i][1].x : 99; near[i * 2 + 1] = best[i] ? best[i][1].y : 99; }
      auraD[0] = ball.x; auraD[1] = ball.y; auraD[2] = -bk; auraD[3] = 2.4; for (let i = 0; i < TRAIL; i++) { const o = (i + 1) * 4, q = i / TRAIL, p = b.trail[i * 3 + 2]; auraD[o] = b.trail[i * 3]; auraD[o + 1] = b.trail[i * 3 + 1]; auraD[o + 2] = p * bk * .42 * (1 - q) ** 1.4; auraD[o + 3] = BALL * (1.15 - .75 * q); }
      send(auraB, auraD);
    }
    // суцільне: спереду назад
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texts[k].t);
    use(prog.tags); el(tags, SLOTS);
    if (bk) { u = use(prog.ball); gl.uniform4fv(u.uRot, ball.q); gl.uniform1f(u.uR, BALL * bk); el(ballM); }
    u = use(prog.solid); gl.uniform2f(u.uMove, 0, 0); el(fixed); gl.uniform2f(u.uMove, b.cart.x, b.cart.jaw); el(cart);
    use(prog.pins); el(pinM, pinH.count);
    u = use(prog.board); gl.uniform2fv(u.uNear, near); gl.uniform1fv(u.uBump, bumpG); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); flat(vQuad); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    u = use(prog.back); gl.uniform3f(u.uSeam, k ? X : X + W, W * .10, stage.n > 1 && v.w < stage.width ? 1 : 0); flat(vQuad);
    // світло
    gl.enable(gl.BLEND); gl.depthMask(false);
    use(prog.halo); flat(vHalo, SLOTS); use(prog.haze); flat(vHaze, pinH.count);
    use(prog.bump); flat(vBump, bumpH.count); use(prog.tube); if (!mute) { gl.bindVertexArray(vTube); gl.drawArrays(gl.TRIANGLES, 0, 24); }
    if (bk) { u = use(prog.aura); gl.uniform1f(u.uBz, ball.z); flat(vAura, TRAIL + 1); }
    u = use(prog.name); gl.uniform1f(u.uRow, k); const g = b.dim ? BLUE : b.hue; gl.uniform3f(u.uGlow, g[0], g[1], g[2]); flat(vQuad); gl.depthMask(true); gl.disable(gl.BLEND);
  }
  /* стійка між двома полями — темний метал із тонкою синьою ниткою: смужки по пікселю, самими лише очищеннями. Градієнт у CSS Chrome збирав би 110 мс на першому ж кадрі гри */
  const BAR = [[0, 3, 4, 8], [.10, 20, 24, 36], [.16, 12, 15, 23], [.36, 9, 12, 20], [.42, 14, 62, 140], [.5, 120, 196, 255], [.58, 14, 62, 140], [.64, 9, 12, 20], [.84, 12, 15, 23], [.90, 20, 24, 36], [1, 3, 4, 8]];
  function post({ x, y, w, h }) {
    const s = stage.scale, side = w > h, n = Math.max(1, Math.round((side ? h : w) * s)), X = Math.round(x * s), Y = Math.round((stage.height - y - h) * s), L = Math.round((side ? w : h) * s);
    for (let i = 0; i < n; i++) { const t = (i + .5) / n, j = Math.max(1, BAR.findIndex(q => q[0] >= t)), a = BAR[j - 1], b = BAR[j], k = (t - a[0]) / (b[0] - a[0]), c = q => (a[q] + (b[q] - a[q]) * k) / 255; gl.clearColor(c(1), c(2), c(3), 1); if (side) gl.scissor(X, Y + i, L, 1); else gl.scissor(X + i, Y, 1, L); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.clearColor(0, 0, 0, 0);
  }
  stage.frame = () => {
    timer.poll(); timer.begin(); tick++; gl.clearColor(.012, .015, .028, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (let k = 0; k < stage.n; k++) if (staleT[k]) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texts[k].t); gl.generateMipmap(gl.TEXTURE_2D); staleT[k] = false; }
    if (staleN) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, names.t); gl.generateMipmap(gl.TEXTURE_2D); staleN = false; }
    gl.enable(gl.SCISSOR_TEST); for (let k = 0; k < stage.n; k++) draw(k); if (stage.post) post(stage.post); gl.disable(gl.SCISSOR_TEST); gl.bindVertexArray(null); timer.end();
  };
  // пробний кадр: драйвер доробляє шейдери саме тут, а не на першому живому кадрі
  stage.resize(64, 64, 1); stage.n = 2; for (const b of stage.board) { b.view = { x: 0, y: 0, w: 64, h: 64 }; b.ball.on = true; } for (const k in SH) { only = prog[k]; stage.frame(); await fence(gl); await soon(); } only = null; for (const b of stage.board) b.ball.on = false; stage.n = 1;
  stage.resize(innerWidth, innerHeight, window.devicePixelRatio); stage.frame(); await soon();                  // полотно справжнього розміру — теж наперед: у грі це коштувало б 20–30 мс
  stage.only = k => { only = k ? prog[k] : null; };                    // заміри: малювати лише один шейдер
  stage.lost = () => gl.isContextLost();
  stage.free = () => { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); };
  return stage;
}
