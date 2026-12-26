/* ══════════════════════════════════════════════════════════════
   render/fx.js — ефекти гонки: іскри з-під днища, дим шин, пил, крихта, вихори за крилом, конфеті й салют.

   Усе — чиста функція часу гонки: частинка = (коли народилась, звідки, з якою швидкістю, зерно), стан на мить t рахує вершинний шейдер.
   Тому сповільнення, повтори й стрибки в часі нічого не ламають, а процесор щокадру лише перелічує живих.
   · Штрихи (іскри, крихта, каміння, салют): відрізок від місця наприкінці витримки до місця на її початку — камера за витримку теж зрушує.
     Частинки ніде не зберігаються: номер спалаху + номер частинки → решта з хешу й із запису руху машин (текстура uTrj).
   · Клуби (дим, пил): список на всю гонку рахується один раз. Світло — з шести боків (текстури-«знімки» об'єму, спечені на старті),
     м'який перетин зі сценою; малюються в зменшений буфер і склеюються з кадром за глибиною.
   Пише чисте лінійне світло (HDR) у post.lin; глибину сцени читає сам.
   ══════════════════════════════════════════════════════════════ */
import { G, HEAD, FCOM, pass, draw, settle } from './glsl.js';
const T3 = window.THREE;

const HZ = 30, TW = 2048, PT = 6, PR = 340, WIND = [0.9, -0.8];   // запис руху для шейдера, Гц; ширина його текстури; текселів на клуб; клубів у рядку; вітер (x, z), м/с
const SPARK = 0, SIDE = 1, NOSE = 2, RUBBER = 5, STONE = 6, SOIL = 7, STAR = 10, COMET = 11, CONF = 20;   // види штрихів; CONF — папірці конфеті
const TYRE = 0, GRAVEL = 1, GRASS = 2, ROAD = 3, HAZE = 4, GAS = 5, SOOT = 6;                            // види клубів
const LIFE = { [SPARK]: 1.3, [SIDE]: 1.0, [NOSE]: 1.0, [RUBBER]: 1.1, [STONE]: 1.7, [SOIL]: 1.6, [STAR]: 2.8, [COMET]: 0.35, [CONF]: 60 };
const cl = (x, a, b) => x < a ? a : x > b ? b : x, sm = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const RUN = { 1: 'paint', 2: 'grass', 3: 'gravel', 4: 'grass', 5: 'grass', 6: 'paint', 7: 'gravel', 8: 'grass', 9: 'gravel', 10: 'paint' };   // що за бордюром (як у ground.js)

/* ───────── шейдери ───────── */
const VF = FCOM.replace(/gl_FragCoord/g, 'vec4(0.)');            // те саме світло й тіні, але для вершинного шейдера
const VLIB = `
uvec3 pcg(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 rnd(uint a, uint b, uint c) { return vec3(pcg(uvec3(a, b, c))) / 4294967296.; }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(rnd(uint(int(i)), 5u, 9u).x, rnd(uint(int(i) + 1), 5u, 9u).x, f); }
uniform sampler2D uTrj; uniform vec2 uTrjP; uniform int uTrjN; uniform float uT, uTs;    // запис руху: (кадрів на машину, Гц); час гонки й час неба (салют, конфеті)
vec4 trj(int i) { return texelFetch(uTrj, ivec2(i & ${TW - 1}, i >> ${Math.log2(TW)}), 0); }
// тінь світу у вершинному шейдері (тут порівняльна вибірка можлива лише без явного mip-рівня)
float shV(vec3 P, float r) { vec3 c = (uSSM * vec4(P + uSunDir * .12, 1.)).xyz; if (any(lessThan(c.xy, vec2(0))) || any(greaterThan(c.xy, vec2(1)))) return 1.; vec2 R = r * vec2(length(vec3(uSSM[0][0], uSSM[1][0], uSSM[2][0])), length(vec3(uSSM[0][1], uSSM[1][1], uSSM[2][1]))); float v = texture(uSS, c); for (int i = 0; i < 6; i++) v += texture(uSS, vec3(c.xy + PK[i] * R, c.z)); return v / 7.; }
void carAt(int car, float t, out vec3 p, out vec2 v) { float f = clamp(t * uTrjP.y, 0., uTrjP.x - 1.001); int i = int(f), o = i * uTrjN + car; vec4 a = trj(o), b = trj(o + uTrjN); p = mix(a.xyz, b.xyz, f - float(i)); v = (b.xy - a.xy) * uTrjP.y; }
`;
const DEPTH = `uniform sampler2D uDepth; uniform vec2 uInv, uPz; float sceneZ(vec2 uv) { return uPz.y / (textureLod(uDepth, uv, 0.).r * 2. - 1. + uPz.x); }
`;

/* штрихи */
const STV = VF + VLIB + `
in vec2 position; in uint aK; uniform sampler2D uB; uniform mat4 uVP, uVQ; uniform vec2 uRes, uWind; uniform float uEx, uPx;
out vec4 vC; out vec3 vL; out vec4 vW; out float vZ;
vec3 kP, kV; float kT, kG, kE;
// політ: швидкість гасне в повітрі, угору-вниз — дуга, далі дедалі нижчі підскоки по асфальту
vec3 fly(float a) {
  float k = kT * (1. - exp(-a / kT)), v = kV.y, y = kP.y + v * a - .5 * kG * a * a; vec3 p = kP; p.xz += kV.xz * k + uWind * (a - k) * .8;
  float t1 = (v + sqrt(v * v + 2. * kG * kP.y)) / kG; if (a > t1) { float w = (kG * t1 - v) * kE, b = a - t1; y = 0.; for (int i = 0; i < 4; i++) { float h = 2. * w / kG; if (b < h) { y = w * b - .5 * kG * b * b; break; } b -= h; w *= kE; } }
  p.y = max(y, 0.) + .008; return p; }
// розжарений метал: колір і яскравість за температурою (q = 0 — щойно вирвало, 1 — згасла)
vec3 hot(float q) { float t = mix(3.6, 1.75, pow(q, .95)); vec3 c = vec3(1., .235 * (t - 1.), .27 * pow(sat((t - 1.9) / 1.6), 1.5)); return c * exp(-(23.98 / t - 6.66) * .5) * smoothstep(1., .88, q); }
float env(float u, float t, float s) { return smoothstep(0., .10, u) * smoothstep(1., .60, u) * (.22 + 1.05 * (.55 * n1(t * 31. + s) + .45 * n1(t * 83. + s * 1.7))); }
void main() {
  int b = int(aK >> 16), k = int(aK & 65535u); vec4 A = texelFetch(uB, ivec2(0, b), 0), B = texelFetch(uB, ivec2(1, b), 0), C = texelFetch(uB, ivec2(2, b), 0);
  int ty = int(B.y + .5); float pw = B.z; uint sd = uint(A.w); gl_Position = vec4(2., 2., 2., 1.); vC = vec4(0); vL = vec3(0); vW = vec4(1); vZ = 1.; vec3 q; vec2 v;
  if (k >= 65000) {                                              // сяйво під машиною й відсвіт на асфальті
    carAt(int(B.x), uT, q, v); vec2 d = normalize(v + 1e-4), lf = vec2(d.y, -d.x); float e = env((uT - A.x) / A.y, uT, A.w) * pw; vec3 c = vec3(1., .42, .10) * e;
    if (k == 65000) { vec3 P = vec3(q.x - d.x * 2.55, .10, q.y - d.y * 2.55); vec4 s = uVP * vec4(P, 1.); if (s.w < .3) return; float r = .36 * uPx / s.w, R = r * 2.3; vL = vec3(position * R, 0.); vW = vec4(.001, 1., r, .35); vZ = 1. / s.w; vC = vec4(c * 2.7 * smoothstep(.3, 3., s.w), 0.); gl_Position = vec4(s.xy / s.w + position * R / uRes * 2., 0., 1.); }
    else { vec2 p = q.xy - d * (4.6 - position.x * 5.4) + lf * position.y * 2.6; vec4 s = uVP * vec4(p.x, .012, p.y, 1.); vL = vec3(position, 0.); vW = vec4(.001, 1., .42, .06); vZ = -s.w; vC = vec4(c * .42, 0.); gl_Position = s; }
    return; }
  vec3 r1 = rnd(sd, uint(k), 1u), r2 = rnd(sd, uint(k), 2u), r3 = rnd(sd, uint(k), 3u); float u = (float(k) + r1.x) / A.z, tb = A.x + A.y * u, a1 = uT - tb, a0, hw = .0042, life; vec3 col; float al = 0., cov = 0., tail = 1., gw = .010; vec3 P1, P0;
  if (ty < 10) {
    if (a1 <= 0.) return; carAt(int(B.x), tb, q, v); float sp = length(v); vec2 d = sp > .5 ? v / sp : vec2(sin(q.z), cos(q.z)), lf = vec2(d.y, -d.x); float g = sqrt(-2. * log(max(r1.y, 1e-5))) * cos(6.2832 * r1.z), s = r3.z < .5 ? -1. : 1., x, y, z, f, vl, vu;
    if (ty <= 2) {                                               // ІСКРИ
      if (r3.x > env(u, tb, A.w)) return; vec3 r4 = rnd(sd, uint(k), 4u);
      bool side = ty == 1 || r4.x < .24; f = mix(.42, .97, sqrt(r2.x)); y = .02 + .05 * r4.y * r4.y;
      if (side) { x = (ty == 1 ? B.w : s) * (.70 + .10 * r4.z); z = mix(-1.7, .5, r1.y); vl = sign(x) * (1.2 + 7. * r2.y * r2.y); vu = .2 + 3.4 * r2.z * r2.z; }
      else { x = g * .19; z = ty == 2 ? mix(.2, 1.1, r4.z) : mix(-1.6, -2.5, r4.z); vl = g * 1.7 + (r4.y - .5) * (r2.y < .3 ? 4. : 8.5); vu = r2.y < .38 ? 1.8 * r2.z : .8 + 8.2 * pow(r2.z, 1.55); }
      life = (.14 + 1.15 * pow(r3.y, 2.1)) * mix(.8, 1.05, pw); if (a1 >= life) return; float m = exp2(5. * pow(r4.z, 1.6)); kT = mix(.22, .85, r3.y); kG = vu > 1.8 ? mix(5., 9.8, r4.y) : 9.8; kE = .30 + .28 * r2.y; kP = vec3(q.x + lf.x * x + d.x * z, y, q.y + lf.y * x + d.y * z); kV = vec3(d.x * sp * f + lf.x * vl, vu, d.y * sp * f + lf.y * vl);
      col = hot(a1 / life) * (11. * m * (.55 + .45 * pw)) * (.7 + .6 * n1(a1 * 70. + r1.x * 90.)); hw *= .60 + .020 * m; }
    else {                                                       // крихта гуми, каміння, земля з травою
      life = LF(ty) * (.35 + .65 * r3.y); if (a1 >= life) return; float w = ty == 5 && r2.y < .4 ? 1.65 : -2.0; x = s * (.80 + .15 * g * .5); z = w; y = .04; f = mix(.05, ty == 5 ? .42 : .62, r2.x); vl = s * 1.1 + g * 1.5; vu = .8 + (ty == 5 ? 3.6 : 6.) * r2.z * r2.z; kT = ty == 6 ? 1.6 : .7; kG = 9.8; kE = .34; if (B.w != 0. && s != B.w) return;
      kP = vec3(q.x + lf.x * x + d.x * z, y, q.y + lf.y * x + d.y * z); kV = vec3(d.x * sp * f + lf.x * vl, vu, d.y * sp * f + lf.y * vl); hw = ty == 5 ? .005 + .006 * r3.y : ty == 6 ? .006 + .014 * r3.y * r3.y : .008 + .020 * r3.y * r3.y;
      vec3 alb = ty == 5 ? vec3(.022) : ty == 6 ? vec3(.42, .35, .26) * (.6 + .7 * r2.y) : mix(vec3(.10, .072, .040), vec3(.075, .10, .022), step(.45, r2.y)) * (.6 + .8 * r1.x); col = alb * (uSunCol * .55 * shV(kP, .3) + shIrr(vec3(0, 1, 0))); al = 1.; gw = 0.; }
    a0 = max(a1 - uEx, 0.); P1 = fly(a1); P0 = fly(a0); }
  else {                                                         // САЛЮТ
    vec3 c = C.w < .5 ? vec3(1., .40, .06) : C.w < 1.5 ? vec3(.08, 1., .03) : C.w < 2.5 ? vec3(1., .80, .52) : vec3(.55, .12, 1.);
    if (ty == 11) { float w = (uTs - A.x) / A.y; if (w <= 0. || w >= 1. || k > 0) return; float w0 = max(w - .10, 0.); P1 = C.xyz * vec3(1., 1. - pow(1. - w, 2.), 1.) + vec3(sin(w * 30.) * .3, 0., 0.); P0 = C.xyz * vec3(1., 1. - pow(1. - w0, 2.), 1.); col = vec3(1., .6, .25) * 8.; hw = .10; tail = .02; }
    else { a1 = uTs - A.x; bool wl = C.w < .5; life = wl ? 1.7 + 1.1 * r2.x : 1.1 + .9 * r2.x; if (a1 <= 0. || a1 >= life) return; float z = r1.y * 2. - 1., h = 6.2832 * r1.z, s = sqrt(1. - z * z), v0 = B.w * (r2.y < .25 ? .45 + 1.2 * r2.y : .82 + .22 * r2.y) * (wl ? .92 : 1.), tt = wl ? .72 : .95; vec3 d = vec3(s * cos(h), z, s * sin(h)); a0 = max(a1 - (wl ? .30 + .30 * r2.z : .07 + .09 * r2.z), 0.);
      float k1 = tt * (1. - exp(-a1 / tt)), k0 = tt * (1. - exp(-a0 / tt)); P1 = C.xyz + d * v0 * k1 - vec3(0., 3.6 * (a1 - k1), 0.); P0 = C.xyz + d * v0 * k0 - vec3(0., 3.6 * (a0 - k0), 0.); P1.xz += uWind * a1; P0.xz += uWind * a0; float w = a1 / life; c = mix(vec3(1., .85, .6), c, smoothstep(0., .10, w)); float br = smoothstep(0., .09, a1) * smoothstep(1., .7, w) * (w > .45 ? .3 + 1. * n1(a1 * 26. + r3.x * 99.) : 1.); col = c * (wl ? 6.5 : 5.5) * (.5 + r3.y) * exp(-1.2 * w) * br; cov = min(br * 1.25, 1.) * exp(-.35 * w); hw = (wl ? .10 : .13) * pw; tail = .0; }
    gw = .10; }
  // на екран: кінець і початок витримки, кожен зі своєю камерою
  vec4 c1 = uVP * vec4(P1, 1.), c0 = (ty < 10 ? uVQ : uVP) * vec4(P0, 1.); float nz = .12; if (c1.w < nz && c0.w < nz) return; if (c1.w < nz) c1 = mix(c0, c1, (c0.w - nz) / (c0.w - c1.w)); if (c0.w < nz) c0 = mix(c1, c0, (c1.w - nz) / (c1.w - c0.w));
  vec2 s1 = c1.xy / c1.w * uRes * .5, s0 = c0.xy / c0.w * uRes * .5, e = s1 - s0; float L = length(e), zm = .5 * (c1.w + c0.w), hp = hw * uPx / zm, h2 = max(hp, 1.05); if (L > uRes.x * 1.5 || any(greaterThan(abs(s1 + s0), uRes * 1.3 + L))) return; e = L > .01 ? e / L : vec2(1., 0.);
  float R = h2 + .5 + (gw > 0. ? 2.2 + h2 * 1.2 : 0.); vec2 n = vec2(-e.y, e.x), p = mix(s0, s1, position.x * .5 + .5) + e * position.x * R + n * position.y * R; vL = vec3(position.x * (L * .5 + R), position.y * R, L * .5); vW = vec4(h2, gw, R * .46, .12); vZ = mix(1. / c0.w, 1. / c1.w, position.x * .5 + .5);
  float fg = 1. - fogAmt(P1) * (ty < 10 ? 1. : .30), thin = hp / h2;
  if (al > 0.) { float a = min(1., thin * 1.4) * (2.2 * h2) / (2.2 * h2 + L) * smoothstep(0., .02, a1); vC = vec4(mix(fogCol(normalize(P1 - cameraPosition)), col, fg) * a, a); }
  else vC = vec4(col * fg * pow(thin, .55) * (ty < 10 ? 30. / (30. + L) : 1.) * smoothstep(.12, .6, zm), cov * fg * pow(thin, .55));
  if (position.x < 0.) vC *= tail;
  gl_Position = vec4(p / uRes * 2., 0., 1.); }`.replace('LF(ty)', `(ty == 5 ? ${LIFE[5].toFixed(2)} : ty == 6 ? ${LIFE[6].toFixed(2)} : ${LIFE[7].toFixed(2)})`);
const STF = HEAD + DEPTH + `in vec4 vC; in vec3 vL; in vec4 vW; in float vZ; layout(location = 0) out vec4 o;
void main() { float z = sceneZ(gl_FragCoord.xy * uInv), zf = vZ > 0. ? 1. / vZ : -vZ, vis = smoothstep(-vW.w, 0., z - zf); if (vis <= 0.) discard; float dx = max(abs(vL.x) - vL.z, 0.), d2 = dx * dx + vL.y * vL.y, c = sat(1. - d2 / (vW.x * vW.x)), g = vW.y * exp(-d2 / (vW.z * vW.z)); c *= c; o = vec4(vC.rgb * (c + g), vC.a * c) * vis; }`;

/* вихори за кінцями заднього крила: тонка смуга вздовж пройденого шляху; видно лише проти сонця */
const VXV = VF + VLIB + `
in vec2 position; in uint aK; uniform mat4 uVP; uniform vec2 uRes; uniform float uPx; out vec4 vC; out float vE, vZ;
vec4 tip(int car, float sd, float a) { float f = clamp((uT - a) * uTrjP.y, 0., uTrjP.x - 1.001); int i = int(f), o = i * uTrjN + car; vec4 q = mix(trj(o), trj(o + uTrjN), f - float(i)); vec2 d = vec2(sin(q.z), cos(q.z)), l = vec2(d.y, -d.x), p = q.xy + l * sd * (.50 - .55 * a) - d * 2.46; return vec4(p.x, .80 + 1.3 * a, p.y, q.w); }
void main() {
  int car = int(aK >> 1); float sd = (aK & 1u) > 0u ? 1. : -1., u = position.x, a = u * u * .24; vec4 A = tip(car, sd, a), B = tip(car, sd, a + .012); float w = a * 60.; A.y += .012 * sin(w * 2.1 + sd) * u; B.y = A.y + (B.y - A.y);
  vec4 c0 = uVP * vec4(A.xyz, 1.), c1 = uVP * vec4(B.xyz, 1.); vC = vec4(0); vE = position.y; vZ = c0.w; if (c0.w < .2 || c1.w < .2) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 s0 = c0.xy / c0.w * uRes * .5, s1 = c1.xy / c1.w * uRes * .5, e = s1 - s0; e = dot(e, e) > 1e-6 ? normalize(e) : vec2(1., 0.); float r = .006 + .017 * u, hp = r * uPx / c0.w, h2 = max(hp, .9);
  gl_Position = vec4((s0 + vec2(-e.y, e.x) * position.y * h2 * 1.5) / uRes * 2., 0., 1.); vec3 V = normalize(cameraPosition - A.xyz); float mu = max(-dot(uSunDir, V), 0.), g = n1(dot(A.xz, vec2(.31, .17)) * 1.3 + sd * 40.);
  float al = A.w * smoothstep(0., .1, u) * pow(1. - u, 1.4) * smoothstep(.18, .75, g) * min(1., hp / h2 * 1.5) * smoothstep(.8, 3., c0.w) * .46; vec3 c = uSunCol * (.10 + .5 * pow(mu, 3.) + 1.9 * pow(mu, 14.)) * shV(A.xyz, .1) + shIrr(vec3(0., 1., 0.)) * .45; vC = vec4(mix(c, fogCol(-V), fogAmt(A.xyz)) * al, al); }`;
const VXF = HEAD + DEPTH + `in vec4 vC; in float vE, vZ; layout(location = 0) out vec4 o; void main() { float e = 1. - vE * vE, v = smoothstep(-.03, .02, sceneZ(gl_FragCoord.xy * uInv) - vZ); o = vC * e * e * v; if (o.a < .002) discard; }`;

/* конфеті: папірець — прямокутник, що крутиться навколо довгої осі; край згладжуємо самі (у цьому полотні немає згладжування) */
const CFV = VF + VLIB + `
in vec2 position; in uint aK; uniform sampler2D uB; uniform mat4 uVP; uniform vec2 uRes, uWind; out vec2 vU; flat out vec2 vR; flat out vec4 vC; flat out float vZ;
void main() {
  int b = int(aK >> 16), k = int(aK & 65535u); vec4 A = texelFetch(uB, ivec2(0, b), 0), B = texelFetch(uB, ivec2(1, b), 0), C = texelFetch(uB, ivec2(2, b), 0); uint sd = uint(A.w); gl_Position = vec4(2., 2., 2., 1.); vU = vec2(0); vR = vec2(1); vC = vec4(0); vZ = 1.;
  vec3 r1 = rnd(sd, uint(k), 1u), r2 = rnd(sd, uint(k), 2u), r3 = rnd(sd, uint(k), 3u), r4 = rnd(sd, uint(k), 4u); float a = uTs - A.x - A.y * r1.x; if (a <= 0.) return;
  // постріл гальмує повітря, далі папірець падає, гойдаючись; на землі лежить пласко
  float h = 6.2832 * r1.y, q = sqrt(r1.z) * .34, v0 = B.z * mix(.30, 1.06, sqrt(r2.x)), tt = .30 + .24 * r2.y, vt = .85 + .95 * r2.z; vec3 d = normalize(vec3(B.x + cos(h) * q, 1., B.w + sin(h) * q)); float aL = tt + (C.y + d.y * v0 * tt) / vt; bool ld = a > aL; a = min(a, aL);
  float kd = tt * (1. - exp(-a / tt)), fr = a - kd, sw = min(fr * .8, 1.) * (.10 + .32 * r3.y), w = 2.1 + 3.4 * r3.z; vec3 P = C.xyz + d * v0 * kd + vec3(uWind.x, -vt, uWind.y) * fr; P.xz += sw * vec2(sin(a * w + h), cos(a * w * .83 + h * 1.7)); P.y = max(P.y, .012 + .012 * r3.z);
  float yw = h + a * (r3.z - .5) * 3., an = (4. + 10. * r4.x) * a * (r4.y < .5 ? -1. : 1.) + r4.z * 6.2832; vec3 L = vec3(cos(yw), .32 * sin(a * w * .7 + r4.z * 9.), sin(yw)); if (ld) { an = .3 * (r4.x - .5) + (r4.y < .5 ? 3.1416 : 0.); L.y = 0.; } L = normalize(L);
  vec3 S = normalize(cross(vec3(0., 1., 0.), L)), N = cross(L, S) * cos(an) + S * sin(an), M = cross(N, L), V = cameraPosition - P; float ds = length(V); V /= ds; vec4 c = uVP * vec4(P, 1.); if (c.w < .5) return;
  vec4 c1 = uVP * vec4(P + L * (.036 + .016 * r4.y), 1.), c2 = uVP * vec4(P + M * (.019 + .008 * r4.z), 1.); vec2 p0 = c.xy / c.w, e1 = (c1.xy / c1.w - p0) * uRes * .5, e2 = (c2.xy / c2.w - p0) * uRes * .5; if (dot(e2, e2) > dot(e1, e1)) { vec2 t = e1; e1 = e2; e2 = t; }
  float al = smoothstep(.7, 2.4, ds), la = length(e1); vec2 ua = la > 1e-3 ? e1 / la : vec2(1., 0.), n = vec2(-ua.y, ua.x); if (la < .55) { al *= la / .55; la = .55; e1 = ua * la; } float pr = dot(e2, n), hh = abs(pr); if (hh < .5) { al *= max(hh * 2., .15); e2 += n * ((pr < 0. ? -.5 : .5) - pr); hh = .5; }
  vR = vec2(la * hh / length(e2), hh); vU = position * (1. + .6 / vR); gl_Position = vec4(p0 + (e1 * vU.x + e2 * vU.y) / uRes * 2., 0., 1.); vZ = c.w;
  vec3 Nf = dot(N, V) < 0. ? -N : N, Rf = reflect(-V, Nf), sun = uSunCol * shV(P, .25), col; float nl = dot(Nf, uSunDir);
  if (r3.x < .68) { vec3 alb = r3.x < .33 ? vec3(.085, .66, .04) : vec3(.84, .84, .81); col = alb * (sun * (max(nl, 0.) + .5 * max(-nl, 0.)) + shIrr(Nf) + shIrr(-Nf) * .3); }      // папір: трохи просвічує
  else col = (r3.x < .92 ? vec3(.95, .64, .22) : vec3(.80, .84, .88)) * (sun * (pow(max(dot(Rf, uSunDir), 0.), 16.) * 6. + .4 * abs(nl)) + shIrr(Rf) * .7 + shIrr(vec3(0., 1., 0.)) * .5);   // фольга
  vC = vec4(mix(col, fogCol(-V), fogAmt(P)), al); }`;
const CFF = HEAD + DEPTH + `in vec2 vU; flat in vec2 vR; flat in vec4 vC; flat in float vZ; layout(location = 0) out vec4 o; void main() { vec2 e = sat((1. - abs(vU)) * vR + .5); float a = e.x * e.y * vC.a * smoothstep(-.06, 0., sceneZ(gl_FragCoord.xy * uInv) - vZ); if (a < .004) discard; o = vec4(vC.rgb * a, a); }`;

/* клуби диму й пилу */
const SMV = VF + VLIB + `
in vec2 position; in uint aK; uniform sampler2D uP; uniform mat4 uVP; uniform vec2 uWind; uniform vec3 uAlb[7];
out vec2 vQ; out vec3 vS, vT, vD; out vec4 vF; out float vZ; flat out vec4 vA; flat out vec4 vM; flat out vec3 vSL;
vec3 rot(vec3 a, vec3 b, float s, float c) { return a * c + b * s; }
void main() {
  int i = int(aK), px = (i % ${PR}) * ${PT}, py = i / ${PR}; vec4 A = texelFetch(uP, ivec2(px, py), 0), B = texelFetch(uP, ivec2(px + 1, py), 0), C = texelFetch(uP, ivec2(px + 2, py), 0), D = texelFetch(uP, ivec2(px + 3, py), 0);
  float a = uT - A.w, u = a / B.w, s = D.w, tv = C.w < 0. ? .5 : .3, k = tv * (1. - exp(-a / tv)); int kd = int(mod(abs(C.w), 8.)); float vr = floor(abs(C.w) / 8.);
  float rg = 1. - exp(-a / (.36 * B.w)), r = C.x + C.y * rg, tau = C.z * pow(C.x / r, 1.25), up = D.z * a; vec3 P = A.xyz + B.xyz * k + vec3(uWind.x, 0., uWind.y) * (a - .7 * (1. - exp(-a / .7))) + vec3(0., up, 0.);
  float wb = min(a * 1.5, 1.) * r * .22; P += wb * vec3(sin(a * 1.9 + s * 40.), .5 * sin(a * 2.3 + s * 91.), cos(a * 1.6 + s * 63.));
  // машини, що проїхали крізь дим: тягнуть його за собою, розсувають і рвуть
  for (int e = 0; e < 2; e++) { vec4 E = texelFetch(uP, ivec2(px + 4 + e, py), 0); float q = uT - E.x + .04; if (q > 0. && E.x > 0.) { float w = exp(-E.y * E.y / 1.7), g = 1. - exp(-q * 3.), sg = E.y < 0. ? -1. : 1.; vec2 d = vec2(sin(E.w), cos(E.w)); P.xz += d * w * g * min(E.z * .13, 4.5) + vec2(d.y, -d.x) * sg * w * g * 1.1; P.y += w * g * .55 * (.4 + s); r *= 1. + .55 * w * g; tau *= 1. - .62 * w * g; } }
  P.y = max(P.y, r * .40); vec3 V = cameraPosition - P; float ds = length(V); V /= ds;
  tau *= smoothstep(0., .018, a) * pow(1. - u, 1.3) * smoothstep(r * .15, r * .7 + .5, ds);
  vec3 dr = vec3(sin(D.x), 0., cos(D.x)), ax = dr - V * dot(dr, V), X, Y; float la = length(ax), st = 1. + (D.y - 1.) * exp(-a * 1.1), an; if (D.y > 1.05 && la > .02) { X = ax / la; an = (s - .5) * .7 + (fract(s * 7.3) - .5) * a * .5; st = 1. + (st - 1.) * la; } else { X = normalize(cross(vec3(0, 1, 0), V)); an = s * 6.2832 + (fract(s * 7.3) - .5) * a * .7; st = 1.; }
  Y = cross(V, X); vec3 X1 = rot(X, Y, sin(an), cos(an)), Y1 = cross(V, X1); float fl = fract(s * 13.7) < .5 ? -1. : 1.; vec3 W = X1 * position.x * r * st + Y1 * position.y * r; vec3 Q = P + W; gl_Position = uVP * vec4(Q, 1.); vZ = gl_Position.w;
  vQ = position * vec2(fl, 1.); vSL = vec3(dot(uSunDir, X1) * fl, dot(uSunDir, Y1), dot(uSunDir, V)); vA = vec4(tau, r * .8, s, u); vM = vec4(mod(vr, 4.), floor(vr / 4.), float(kd), a);
  float mu = -vSL.z, ph = .46 + .66 * pow(max(mu, 0.), 4.) + 1.1 * pow(max(mu, 0.), 22.) - .10 * max(-mu, 0.); vec3 alb = uAlb[kd]; vS = uSunCol * ph * alb * shV(Q, r * .5 + .1);
  vec3 su = shIrr(vec3(0, 1, 0)), sf = shIrr(normalize(vec3(V.x, .2, V.z))), sd = shIrr(vec3(0, -1, 0)); vT = (su * .75 + sf * .35) * alb; vD = (sd * .8 + sf * .22) * alb;
  vec3 vd = normalize(Q - cameraPosition); vF = vec4(fogCol(vd), fogAmt(Q)); }`;
const SMF = HEAD + `in vec2 vQ; in vec3 vS, vT, vD; in vec4 vF; in float vZ; flat in vec4 vA, vM; flat in vec3 vSL; uniform sampler2D uZ, uNs, uSA, uSB; layout(location = 0) out vec4 o;
void main() {
  float z = texelFetch(uZ, ivec2(gl_FragCoord.xy), 0).r; vec4 n = texture(uNs, vQ * .22 + vec2(vA.z * 7.1, vA.z * 3.7 + vM.w * .03)); vec2 q = vQ * 1.02 + (n.xy - .5) * (.16 + .16 * vA.w); float rr = dot(q, q); if (rr > .98) discard;
  vec2 uv = (vM.xy + q * .5 + .5) * vec2(.25, .5); vec4 A = texture(uSA, uv), B = texture(uSB, uv); float tau = B.z * B.z * 4.5 * vA.x, th = vA.y * sqrt(1. - rr) + .02;
  tau *= sat((z - vZ + th) / (2. * th)) * sat((vZ + th - .2) / (2. * th)); float er = .11 + vA.w * .66; tau *= smoothstep(er - .35, er + .30, n.z * .7 + B.z * .45); if (tau < .002) discard; float al = 1. - exp(-tau);
  vec3 p = max(vSL, 0.), m = max(-vSL, 0.); p *= p; m *= m; float lit = p.x * A.x + m.x * A.y + p.y * A.z + m.y * A.w + p.z * B.x * (.34 + .86 * A.z * A.z + .16 * B.y) + m.z * B.y; float kd = clamp(vA.x * 2.2 + .35, .5, 1.2); lit = pow(lit, kd) * mix(1., .70 + .55 * n.z, p.z); float top = pow(A.z, kd), bot = pow(A.w, kd);
  vec3 c = vS * lit + vT * (.30 + .70 * top) + vD * (.3 + .7 * bot); o = vec4(mix(c, vF.rgb, vF.a) * al, al); }`;

/* зменшена глибина (шахівниця найближчих і найдальших) і склеювання зменшеного буфера з кадром */
const DDF = DEPTH + `uniform vec2 uRat; layout(location = 0) out vec4 o; void main() { vec2 p = gl_FragCoord.xy * uRat, h = uRat * .25; vec4 z = vec4(sceneZ((p + vec2(-h.x, -h.y)) * uInv), sceneZ((p + vec2(h.x, -h.y)) * uInv), sceneZ((p + vec2(-h.x, h.y)) * uInv), sceneZ((p + h) * uInv)); ivec2 i = ivec2(gl_FragCoord.xy); float a = min(min(z.x, z.y), min(z.z, z.w)), b = max(max(z.x, z.y), max(z.z, z.w)); o = vec4(min(b - a > a * .16 + .25 ? (((i.x + i.y) & 1) == 1 ? a : b) : .5 * (a + b), 60000.)); }`;
const CMV = HEAD + `in vec2 position; uniform vec4 uRect; out vec2 vUv; void main() { vUv = mix(uRect.xy, uRect.zw, position * .5 + .5); gl_Position = vec4(vUv * 2. - 1., 0., 1.); }`;
const CMF = HEAD + DEPTH + `in vec2 vUv; uniform sampler2D uLo, uZ; uniform vec2 uLoS; uniform vec4 uCl; uniform float uZm; layout(location = 0) out vec4 o; void main() { float z = sceneZ(gl_FragCoord.xy * uInv); vec2 p = vUv * uLoS - .5, f = fract(p); ivec2 i = ivec2(floor(p)), mn = ivec2(uCl.xy), mx = ivec2(uCl.zw); vec4 c = vec4(0); float W = 0., e = z * .015 + .08; for (int k = 0; k < 4; k++) { ivec2 d = ivec2(k & 1, k >> 1), j = clamp(i + d, mn, mx); vec2 g = mix(1. - f, f, vec2(d)); float w = (g.x * g.y + .003) / (.02 + abs(min(texelFetch(uZ, j, 0).r, uZm) - min(z, uZm)) / e); c += texelFetch(uLo, j, 0) * w; W += w; } o = c / W; }`;

/* випікання: шум, об'єм восьми клубів (зрізи 64³), «світло з шести боків» */
const N3 = `uvec3 pcg(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
float h3(ivec3 p, int s) { return float(pcg(uvec3(p + 512) + uvec3(s * 7001)).x) / 4294967296.; }
float n3(vec3 p, int s) { ivec3 i = ivec3(floor(p)); vec3 f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); ivec2 e = ivec2(0, 1); return mix(mix(mix(h3(i, s), h3(i + e.yxx, s), f.x), mix(h3(i + e.xyx, s), h3(i + e.yyx, s), f.x), f.y), mix(mix(h3(i + e.xxy, s), h3(i + e.yxy, s), f.x), mix(h3(i + e.xyy, s), h3(i + e.yyy, s), f.x), f.y), f.z); }
`;
const NSF = N3 + `layout(location = 0) out vec4 o; float t2(vec2 p, int P, int s) { ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); ivec2 a = i % P, b = (i + 1) % P; return mix(mix(h3(ivec3(a.x, a.y, 0), s), h3(ivec3(b.x, a.y, 0), s), f.x), mix(h3(ivec3(a.x, b.y, 0), s), h3(ivec3(b.x, b.y, 0), s), f.x), f.y); }
float fb(vec2 u, int P, int s, bool bl) { float v = 0., a = .5, w = 0.; for (int i = 0; i < 5; i++) { float n = t2(u * float(P), P, s + i); v += a * (bl ? 1. - abs(n * 2. - 1.) : n); w += a; a *= .55; P *= 2; } return v / w; }
void main() { vec2 w = vec2(fb(vUv, 4, 31, false), fb(vUv, 4, 41, false)) - .5; o = vec4(fb(vUv, 3, 1, false), fb(vUv, 3, 11, false), fb(vUv + w * .10, 4, 21, true), fb(vUv + w * .2, 6, 51, false)); o = sat((o - .5) * 1.7 + .5); }`;
const VOF = N3 + `layout(location = 0) out vec4 o; void main() { vec2 g = vUv * vec2(4., 2.); ivec2 c = ivec2(g); int v = c.y * 4 + c.x, s = v * 20 + 3; vec2 l = fract(g) * 8.; ivec2 m = ivec2(l); vec3 p = vec3(fract(l), (float(m.y * 8 + m.x) + .5) / 64.) * 2. - 1.;
  vec3 w = vec3(n3(p * 1.7 + 7., s), n3(p * 1.7 + 19., s + 1), n3(p * 1.7 + 41., s + 2)) - .5, q = p + w * .85; float b = 0., a = .5, f = 2.0; for (int i = 0; i < 4; i++) { b += a * (1. - abs(n3(q * f + float(i) * 13., s + 3 + i) * 2. - 1.)); a *= .56; f *= 2.1; }
  vec3 k = vec3(h3(ivec3(v, 1, 2), 77), h3(ivec3(v, 3, 5), 78), h3(ivec3(v, 7, 1), 79)); float r = length((p + w * .35 + (k.zxy - .5) * .22) * (.95 + .55 * k)), e = v < 4 ? .0 : -.16, d = (.80 - r) * 1.15 + (b - .62) * (v < 4 ? 1.9 : 2.5) + e; o = vec4(sat(d * (v < 4 ? 2.2 : 1.5)) * smoothstep(.97, .80, length(p))); }`;
const LTF = `uniform sampler2D uV; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB; vec2 O;
float D(vec3 p) { if (any(greaterThan(abs(p), vec3(.97)))) return 0.; p = p * .5 + .5; float z = p.z * 64. - .5, i = clamp(floor(z), 0., 62.); vec2 a = vec2(mod(i, 8.), floor(i / 8.)), b = vec2(mod(i + 1., 8.), floor((i + 1.) / 8.)); vec2 k = vec2(4., 2.); return mix(textureLod(uV, (O + (a + p.xy) / 8.) / k, 0.).r, textureLod(uV, (O + (b + p.xy) / 8.) / k, 0.).r, sat(z - i)); }
float M(vec3 p, vec3 d) { float s = 0.; for (int i = 0; i < 6; i++) s += D(p + d * (float(i) + .6) * .16); return exp(-s * .16 * 2.6); }
void main() { vec2 g = vUv * vec2(4., 2.); O = floor(g); vec2 q = fract(g) * 2. - 1.; float T = 1., tau = 0.; vec3 a = vec3(0), b = vec3(0); for (int i = 0; i < 30; i++) { vec3 p = vec3(q, 1. - (float(i) + .5) / 15.); float d = D(p); if (d < .004) continue; float dt = d * 4.6 / 15., w = T * (1. - exp(-dt)); a += w * vec3(M(p, vec3(1, 0, 0)), M(p, vec3(-1, 0, 0)), M(p, vec3(0, 1, 0))); b += w * vec3(M(p, vec3(0, -1, 0)), M(p, vec3(0, 0, 1)), M(p, vec3(0, 0, -1))); T *= exp(-dt); tau += dt; }
  float W = 1. - T; a = (a + .9 * .002) / (W + .002); b = (b + .9 * .002) / (W + .002); oA = vec4(a, b.x); oB = vec4(b.yz, sqrt(min(tau / 4.5, 1.)), 1.); }`;

/* ───────── ефекти ───────── */
const V2 = (x = 0, y = 0) => new T3.Vector2(x, y), V4 = (a = 0, b = 0, c = 0, d = 0) => new T3.Vector4(a, b, c, d), OVER = { transparent: true, depthTest: false, depthWrite: false, blending: T3.CustomBlending, blendEquation: T3.AddEquation, blendSrc: T3.OneFactor, blendDst: T3.OneMinusSrcAlphaFactor };
const KEEPA = { ...OVER, blendSrcAlpha: T3.ZeroFactor, blendDstAlpha: T3.OneFactor };   // альфу чужого кадру не чіпаємо

const BAKED = new WeakMap();   // відеокарта (renderer) → спільні випечені текстури
/* Зразок ефектів для прогріву, поки ще йде заставка: збирає шейдери диму й іскор, випікає їхні текстури, а повернута функція чекає, доки відеокарта закінчить. Лишається жити разом зі сценою — доки він є, відеокарта не викидає
   ці шейдери між заїздами, і новий заїзд починається без зупинки (було ~0,5 с у першому кадрі кожного заїзду). */
export async function warmFx({ T, R, q, mounts, warmUp }, o) {
  const f = new Fx({ T, mounts, quality: Math.max(0, q), ...o }); await warmUp([f]); f.prepare(R);
  return async () => { await settle(R); return f; };   // доки відеокарта не допекла — картинку не показуємо
}

export class Fx {
  constructor({ T, rec, pose, mounts = {}, quality = 2, renderer = null, star = null, steps = false } = {}) {   // steps — нічого не рахувати одразу: далі викликати build() шматочками
    this.T = T; this.rec = rec; this.pose = pose; this.mounts = mounts; this.q = cl(quality | 0, 0, 3); this.k = [0.35, 0.6, 1, 1.3][this.q]; this.t0 = -1; this.stat = {};
    this.star = star; if (steps) return; for (const _ of this.build()); if (renderer) this.prepare(renderer);
  }
  // записана гонка: ефекти на всю її довжину — 60–90 мс роботи; показ у лобі рахує їх наперед по кілька мілісекунд
  *build() { this._motion(); if (!this.live) { const end = Math.ceil(this.rec.dur * HZ) + 2; while (this.F < end) { this._track(Math.min(end, this.F + 400)); yield; } } this._bursts(); yield; if (this.live) { this._room(0); this.LM = 5; } else yield* this._puffsBy(); this._gpu(); }

  // запис руху машин, 30 Гц: x, z, курс (без стрибків через ±π), сила вихору за крилом (швидкі повороти, початок гальмування) — для шейдера і для відбору живих
  _motion() {
    const { rec } = this, n = rec.n; this.F = 0; this.live = !!rec.live; this.J = new Float32Array(TW * Math.ceil(n * (this.live ? rec.cap : Math.ceil(rec.dur * HZ) + 2) / TW) * 4); this.Yp = new Float32Array(n); if (this.live) this._track(rec.frames);
  }
  _track(F1) {   // дописати рух до кадру F1; у живому записі частота та сама — 30 Гц
    const { rec, J, Yp } = this, n = rec.n, o = {}, F0 = this.F;
    for (let f = F0; f < F1; f++) for (let i = 0; i < n; i++) { rec.at(Math.min(f / HZ, rec.dur), i, o); let y = o.yaw; if (f) y -= Math.round((y - Yp[i]) / (2 * Math.PI)) * 2 * Math.PI; Yp[i] = y; const k = (f * n + i) * 4, g = Math.min(rec.frames - 1, Math.round(f / HZ * rec.hz)) * n + i; J[k] = o.x; J[k + 1] = o.z; J[k + 2] = y; J[k + 3] = Math.max(sm(19, 38, Math.abs(rec.K[g])) * sm(44, 62, o.v), .8 * sm(.5, .95, rec.BRK[g]) * sm(64, 82, o.v)); }
    this.F = F1; return F0;
  }
  car(i, t, o) { const n = this.rec.n, m = n * 4, f = cl(t * HZ, 0, Math.max(0, this.F - 1.001)), a = f | 0, k = f - a, p = (a * n + i) * 4, J = this.J; o.x = J[p] + (J[p + m] - J[p]) * k; o.z = J[p + 1] + (J[p + m + 1] - J[p + 1]) * k; o.yaw = J[p + 2] + (J[p + m + 2] - J[p + 2]) * k; o.w = J[p + 3] + (J[p + m + 3] - J[p + 3]) * k; return o; }

  /* живий запис виріс: дораховуємо ефекти для нових кадрів. step — скільки кадрів чекати (ведучий: 30, дані йдуть наперед; пілот: 2).
     Ефекти короткі, тож шматки рахуються незалежно; буфери мають запас, а коли він скінчиться — лишаємо останні секунди */
  extend(step = 30) {
    const { rec } = this; if (!this.live) return; const F1 = rec.frames, a = this.done || 0, b0 = this.B.length; if (this.party !== 2 && rec.over && this.tf < Infinity) { this.party = 2; this._party(this.tf, rec.edge + 5, false, true); this.force = true; } if (F1 - a < step && !this.force) { this.B.length = b0; return; } this.force = false;
    const F0 = this._track(F1); if (this.tf === Infinity && rec.finish.length) { const i = rec.finish.find(q => !this.star || this.star(q)) ?? (rec.over ? rec.finish[0] : -1); if (i >= 0) { this.tf = rec.finishT[i]; this._winner(i, this.tf); this._party(this.tf, 1e9, true, false); } }
    this.fa = Math.max(0, a); this.fb = F1; this._runs(); const add = this.B.splice(b0).sort((x, y) => x.t0 - y.t0); if (b0 + add.length > this.capB) this.B = this.B.slice(-1500); const all = this.B.length !== b0; this.B.push(...add);
    const n0 = this.nP; this._puffs(); this.shells = []; this.guns = []; this.done = F1; if (!this.tTrj) return;
    const rows = (t, w, p0, p1) => { if (p1 - p0 > w * 24) { t.clearUpdateRanges(); t.needsUpdate = true; return; } for (let p = p0; p < p1;) { const e = Math.min(p1, (Math.floor(p / w) + 1) * w); t.addUpdateRange(p * 4, (e - p) * 4); p = e; } t.needsUpdate = true; };
    const n = rec.n; this.U.uTrjP.value.x = F1; rows(this.tTrj, TW, F0 * n, F1 * n); const bT = this.tB.image.data; for (let i = all ? 0 : b0; i < this.B.length; i++) this._burst(bT, i); if (all) { this.tB.clearUpdateRanges(); this.tB.needsUpdate = true; } else if (this.B.length > b0) rows(this.tB, 3, b0 * 3, this.B.length * 3); if (this.wrapped) { this.wrapped = false; this.tP.clearUpdateRanges(); this.tP.needsUpdate = true; } else if (this.nP > n0) rows(this.tP, PR * PT, n0 * PT, this.nP * PT);
  }
  _burst(b, i) { const q = this.B[i]; b.set([q.t0, q.dur, q.N, q.seed, q.type === CONF ? q.lean : q.car, q.type, q.pow, q.side, q.x, q.y, q.z, q.col], i * 12); }
  // коли машина i проїде дистанцію S (S монотонна)
  tAt(i, S) { const { rec } = this, n = rec.n, A = rec.S; let a = 0, b = rec.frames - 1; if (A[i] > S || A[b * n + i] < S) return -1; while (b - a > 1) { const m = (a + b) >> 1; if (A[m * n + i] < S) a = m; else b = m; } return a / rec.hz; }

  // спалахи штрихів: іскри на нерівностях прямих, на гальмуванні, на бордюрах; крихта й каміння; салют
  _bursts() {
    const { T, rec } = this, L = T.L; this.R = rng(rec.seed * 7919 + 11); this.R2 = rng(rec.seed * 104729 + 7); this.B = []; this.sd = 1; this.capB = 6000; this.fa = 0; this.fb = rec.frames; this.shells = []; this.guns = []; this.tf = Infinity; this.zones = this._zones();
    // «місця»: нерівності й просідання прямих — для всіх машин ті самі
    const spots = []; T.corners.forEach((c, i) => { const e = T.corners[(i + 1) % T.corners.length], a = c.apex + c.len / 2; let len = e.apex - e.len / 2 - a; if (len < 0) len += L; if (len < 230) return; for (const [f, p, d] of len > 600 ? [[.36, .30, .8], [.45, .52, 1], [.55, .5, 1.1], [.635, .62, 1.2], [.71, .5, .9], [.80, .42, .7]] : [[.42, .5, 1], [.56, .6, 1.1], [.68, .5, .9]]) spots.push([(a + len * f) % L, p, d]); });
    this.spots = spots; if (this.live) return; const win = rec.finish && rec.finish.length ? rec.finish[0] : -1; this.tf = ((rec.events || []).find(e => e.type === 'flag') || {}).t || (win >= 0 && rec.finishT && rec.finishT[win]) || Infinity;   // без фінішу (практика) свята немає
    this._runs(); if (isFinite(this.tf)) this._party(this.tf, rec.dur); this.B.sort((a, b) => a.t0 - b.t0); if (this.B.length > 2000) this.B.length = 2000;
  }
  _add(t0, dur, rate, car, type, pow, side = 0, o = {}) { const N = Math.min(60000, Math.round(rate * dur * this.k)); if (N > 0) this.B.push({ t0, dur, N, seed: 1 + (this.sd++ * 7717) % 60000, car, type, pow, side, x: 0, y: 0, z: 0, col: 0, life: LIFE[type], ...o }); }
  _winner(win, tf) { const { rec } = this, v = rec.V[Math.min(rec.frames - 1, Math.round(tf * rec.hz)) * rec.n + win]; if (v > 60) { this._add(tf - .62, .30, 8000, win, SPARK, .85); this._add(tf - .20, .55, 10500, win, SPARK, 1); } }
  // усе, що тягнеться за машинами в кадрах fa…fb
  _runs() {
    const { T, rec, R, spots, tf, fa, fb } = this, n = rec.n, L = T.L, hz = rec.hz, add = (...a) => this._add(...a);
    const role = (i, t) => {   // хто спереду, хто в боротьбі, чи останнє коло
      const f = Math.min(rec.frames - 1, Math.max(0, Math.round(t * hz))) * n, S = rec.S[f + i], v = Math.max(20, rec.V[f + i]); let first = 1, near = 9; for (let j = 0; j < n; j++) if (j !== i) { const d = rec.S[f + j] - S; if (d > 0) first = 0; near = Math.min(near, Math.abs(d) / v); } return .50 + .42 * first + .32 * (near < .40 ? 1 : near < .7 ? .45 : 0) + (S > (rec.laps - 1) * L ? .10 + .20 * (first || near < .4) : 0); };
    for (let i = 0; i < n; i++) {
      const Sa = rec.S[fa * n + i], Sb = rec.S[(fb - 1) * n + i], la = this.live ? Math.floor(Sa / L) - 1 : -1, lb = this.live ? Math.floor(Sb / L) + 1 : rec.laps; for (let l = la; l <= lb; l++) for (const [s, p, d] of spots) { const S = l * L + s; if (S < 0 || (this.live && (S <= Sa || S > Sb))) continue; const t = this.tAt(i, S); if (t < 0) continue; const v = rec.V[Math.round(t * hz) * n + i]; if (v < 67) { R(); continue; } if (rec.finishT && rec.finishT[i] && t > rec.finishT[i] + .4) continue; const k = role(i, t), x = R(), y = R(); if (x < p * k) add(t - .03 - .05 * R(), (.12 + .42 * y * y) * d * Math.min(1.25, k), 9500, i, SPARK, cl((v - 60) / 22, .35, 1) * (.6 + .4 * R())); }
      // гальмування з великої швидкості: ніс пірнає, дошка чиркає передом
      let on = fa ? rec.BRK[(fa - 1) * n + i] > .35 : 0; for (let f = Math.max(1, fa); f < fb; f++) { const k = f * n + i, br = rec.BRK[k] > .35; if (br && !on && rec.V[k] > 70 && R() < .5) add(f / hz + .03, .12 + .16 * R(), 5000, i, NOSE, .5 + .3 * R()); on = br; }
      // бордюр на швидкості: дошка й край днища
      let k0 = -1; for (let f = fa; f < fb; f += 2) { const k = f * n + i, d = rec.D[k], ad = Math.abs(d), v = rec.V[k]; let on = false; if (ad > 5.45 && v > 38) { const s = ((rec.S[k] % L) + L) % L, j = T.idx(s); on = (d > 0 ? T.kerbL[j] : T.kerbR[j]) && ad < 7.4; } if (on && k0 < 0) k0 = f; if (!on && k0 >= 0) { const m = (k0 + f) >> 1, sg = rec.D[m * n + i] > 0 ? 1 : -1; if (R() < .6) add(k0 / hz + .02, cl((f - k0) / hz * .6, .08, .22), 4400, i, SIDE, .45 + .3 * R(), sg); k0 = -1; } }
    }
    if (!this.live && isFinite(tf)) this._winner(rec.finish[0], tf);   // переможець перетинає лінію в снопі іскор
    // аварії: удар зриває шматки й висікає іскри; об стіну машина ще й тягнеться боком; зламана підвіска чиркає днищем
    const DM = rec.DMG; if (DM) for (let i = 0; i < n; i++) {
      for (let f = Math.max(1, fa); f < fb; f++) { const a = DM[(f - 1) * n + i], b = DM[f * n + i]; if (a === b) continue; const up = ((b >> 4 & 7) - (a >> 4 & 7)) / 7 + ((b & 15) - (a & 15)) / 15; if (up < .1) continue; const p = cl(up * 1.6, .4, 1), sg = b & 128 ? 1 : -1, t = f / hz; add(t - .02, .16 + .3 * p, 9000 * p, i, SIDE, p, sg); add(t - .02, .12 + .12 * p, 6000 * p, i, NOSE, p); add(t, .10 + .16 * p, 260 * p, i, RUBBER, 1); }
      let a = -1; for (let f = fa; f < fb; f++) { const k = f * n + i, q = rec.FLG[k] & 128 && rec.V[k] > 9; if (q && a < 0) a = f; if ((!q || f === fb - 1) && a >= 0) { add(a / hz, (f - a + 1) / hz, 4200, i, SIDE, .7, rec.D[a * n + i] > 0 ? 1 : -1); a = -1; } }
      a = -1; for (let f = fa; f < fb; f++) { const k = f * n + i, q = (DM[k] & 15) > 9 && rec.V[k] > 12; if (q && a < 0) a = f; if ((!q || f === fb - 1) && a >= 0) { const v = rec.V[f * n + i]; add(a / hz, (f - a + 1) / hz, (DM[f * n + i] & 15) > 14 ? 3600 : 700, i, SPARK, cl(v / 60, .35, .8)); a = -1; } }
    }
    // крихта на брудній лінії, каміння й дерен за межами полотна
    const W = (bit, i, fn) => { let a = -1; for (let f = fa; f < fb; f++) { const q = bit(f * n + i); if (q && a < 0) a = f; if ((!q || f === fb - 1) && a >= 0) { fn(a / hz, ((q && this.live ? f + 1 : f) - a) / hz, a); a = -1; } } }; this.eachWindow = W;
    for (let i = 0; i < n; i++) { W(k => rec.FLG[k] & 4 && rec.V[k] > 20, i, (t, d) => add(t, Math.max(.12, d), 90, i, RUBBER, 1)); W(k => rec.FLG[k] & 66 && rec.V[k] > 15, i, (t, d) => add(t, d, 70, i, RUBBER, 1));
      for (const sf of ['gravel', 'grass']) for (const sg of [1, -1]) W(k => this.surf(rec.S[k], rec.D[k] + sg * .8) === sf && rec.V[k] > 8, i, (t, d) => { if (d > .05) add(t, d, sf === 'gravel' ? 330 : 190, i, sf === 'gravel' ? STONE : SOIL, 1, sg); }); }
  }
  _party(tf, te, near = true, far = true) {
    const { T, rec, R, k: Q } = this, L = T.L, add = (...a) => this._add(...a);
    // САЛЮТ далеко за головною трибуною — рідко, по одному-два; у підсумках — за дальнім кінцем прямої, туди дивиться камера (якщо дано час неба, триває й тоді, коли гонка завмерла)
    { const st = T.stands[0], X = (near ? [[.9, -40, 95, 78, 0], [1.7, 60, 130, 92, 1], [2.9, -110, 150, 84, 2], [3.5, 10, 105, 70, 0], [4.8, 120, 170, 96, 1], [5.6, -60, 120, 80, 0], [6.3, 30, 190, 104, 2], [7.7, -20, 110, 76, 1], [8.1, 80, 140, 90, 0]] : []).map(([dt, s, d, h, c]) => { const p = T.at((s + L) % L, st.side * d); return [tf + dt, p.x, h, p.z, c]; }); this.shells = X.slice();
      if (far) for (let q = -3.1, k = 0; q < 34; q += k === 1 ? 3.2 : k % 4 === 3 ? .16 : .45 + 1.1 * R() * R(), k++) { const a = k % 5 === 4 ? -.09 + .13 * R() : .34 + .21 * R(), D = 400 + 120 * R(); X.push([te + q, 140 - D * Math.cos(a), 42 + D * (.07 + .09 * R()), 20 + D * Math.sin(a), [0, 1, 0, 1, 3][k % 5], 1]); }
      for (const [t, x, y, z, c, far] of X) { const o = { x, y, z, col: c }; if (t < te - 3 || t > te) add(t - 1.15, 1.15, 1 / 1.15 / Q, -1, COMET, 1, 0, { ...o, life: .2 }); add(t, .02, (170 + 60 * R()) * (far ? 1.35 : 1) / .02 / Math.max(Q, .6), -1, STAR, far ? 3.4 : 1, (26 + 8 * R()) * (far ? 1.9 : 1), o); } }
    // КОНФЕТІ: гармати за обома стінками вздовж прямої (коридор, що вибухає просто перед переможцем) і на арці старту; другий залп — з арки. pow — швидкість вильоту, side і lean — нахил
    if (near) { const G = this.guns, gun = (t, s, d, y, v, n, lx, lz) => { const p = T.at((s + L) % L, d); G.push([t, p.x, y, p.z, lx, lz, v]); add(t, .10, n / .10, -1, CONF, v, lz, { x: p.x, y, z: p.z, col: 0, lean: lx }); };
      for (const s of [-18, -4, 12, 24, 37, 51, 67, 86, 108, 132]) { const j = T.idx((s + L) % L), dt = .02 + Math.max(0, s < 0 ? -s * .012 : (s - 12) * .0022); for (const g of [1, -1]) gun(tf + dt + .05 * R(), s, g * (g > 0 ? T.wallL[j] + .9 : T.wallR[j] + .55), 1.3, 25 + 9 * R(), 235, (R() - .5) * .25, g * .32); }
      for (const d of [-7.5, -2.5, 2.5, 7.5]) for (const q of [.10, 1.45]) gun(tf + q + .12 * R(), 0, d, 9.5, 15 + 6 * R(), 190, (R() < .5 ? -1 : 1) * (.15 + .3 * R()), (R() - .5) * .3); }
  }

  // що під колесом: 'road' | 'kerb' | 'paint' | 'grass' | 'gravel' (ті самі межі, що малює ground.js)
  _zones() { const { T } = this, L = T.L, N = T.N, A = [new Uint8Array(N), new Uint8Array(N)]; for (const c of T.corners) { const k = RUN[c.n], out = A[c.dir > 0 ? 1 : 0], v = k === 'gravel' ? 2 : k === 'paint' ? 3 : 0; if (v) for (let i = 0; i < N; i++) { let q = i * T.ds - c.apex; if (q > L / 2) q -= L; if (q < -L / 2) q += L; if (q > -c.len / 2 - 17 && q < c.len / 2 + 34) out[i] = v; } } for (let i = 0; i < N; i++) if (Math.abs(T.z[i]) < 6 && T.tx[i] > .9 && T.x[i] > -400 && T.x[i] < 315) A[0][i] = A[1][i] = 3; return A; }
  surf(S, d) { const { T } = this, ad = Math.abs(d); if (ad < 6.5) return 'road'; const i = T.idx(S), z = this.zones[d > 0 ? 0 : 1][i]; if (ad < 8.1) return (d > 0 ? T.kerbL[i] : T.kerbR[i]) ? 'kerb' : 'paint'; return z === 3 ? 'paint' : z === 2 && ad > 9.3 ? 'gravel' : 'grass'; }

  // клуби диму й пилу на всю гонку
  _puffs() { for (const _ of this._puffsBy()); }
  *_puffsBy() {
    const { T, rec, k: Q } = this, n = rec.n, L = T.L, hz = rec.hz, R = this.R2, W = this.eachWindow, live = this.live, MAX = 48000, SZ = PT * 4; let D = this._D || (this._D = new Float32Array((live ? 1500 : 9000) * SZ)), N = 0; const c = {}, c2 = {};
    // клуб: коли, де (в осях машини), швидкість (частка швидкості машини вперед, убік, угору), життя, радіус на початку й приріст, густина, вид, видовження
    const puff = (t, x, y, z, vx, vy, vz, life, r0, r1, tau, kind, yaw, st, rise, slow = false) => { if (N >= MAX) return; if ((N + 1) * SZ > D.length) { const E = new Float32Array(D.length * 2); E.set(D); D = this._D = E; } const o = N++ * SZ; D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = t; D[o + 4] = vx; D[o + 5] = vy; D[o + 6] = vz; D[o + 7] = life; D[o + 8] = r0; D[o + 9] = r1; D[o + 10] = tau; D[o + 11] = (kind + 8 * (R() * 8 | 0)) * (slow ? -1 : 1); D[o + 12] = yaw; D[o + 13] = st; D[o + 14] = rise; D[o + 15] = R(); };
    const at = (i, t, x, y, z, f, vl, vu, ...rest) => { this.car(i, t, c); const s = Math.sin(c.yaw), k = Math.cos(c.yaw); this.car(i, t + .02, c2); const vx = (c2.x - c.x) * 50, vz = (c2.z - c.z) * 50; puff(t, c.x + k * x + s * z, y, c.z - s * x + k * z, vx * f + k * vl, vu, vz * f - s * vl, rest[0], rest[1], rest[2], rest[3], rest[4], c.yaw, rest[5], rest[6], rest[7]); };
    // рівномірно в часі, з імовірним дрібним зсувом
    const run = (t0, dur, rate, fn) => { const m = Math.max(1, Math.round(dur * rate * Q)); for (let q = 0; q < m; q++) fn(t0 + dur * (q + R()) / m, (q + .5) / m); };

    // СТАРТ: буксування задніх коліс. Прапорець стоїть і до сигналу — беремо лише після нього; якщо його немає, рахуємо самі
    if (live) for (let i = 0; i < n; i++) W(k => rec.FLG[k] & 1 && rec.V[k] < 45 && k >= rec.tGo * hz * n, i, (t0, d) => { const v = rec.V[Math.round(t0 * hz) * n + i], w = .8 * (1 - .75 * sm(5, 40, v)); for (const s of [1, -1]) run(t0, d + .05, 44, t => { const back = 1.6 + 5.2 * R(); at(i, t, s * (.80 + .22 * (R() - .5)), .06 + .42 * R() * R(), -1.95 - .35 * R(), 0, (R() - .62) * 3.4 * s, .35 + 1.5 * R(), 1.3 + 2.7 * R() * R(), .15 + .12 * R(), .70 + .85 * R(), .16 * w, TYRE, 1.35, .10 + .28 * R()); const o = (N - 1) * SZ; D[o + 4] -= Math.sin(c.yaw) * back; D[o + 6] -= Math.cos(c.yaw) * back; }); });
    else for (let i = 0; i < n; i++) {
      let t0 = -1, t1 = -1; const g = Math.floor(rec.tGo * hz); for (let f = g; f < Math.min(rec.frames, g + 240); f++) { const k = f * n + i; if (t0 < 0 && (rec.V[k] > .05 || rec.THR[k] > .55)) t0 = f / hz; if (t0 >= 0 && rec.FLG[k] & 1) t1 = f / hz; } if (t0 < 0) continue; const hard = t1 > 0 ? t1 - t0 : .35 + .5 * R() * R(); t1 = t0 + hard; const pw = .62 + .38 * R() + (hard > .8 ? .25 : 0), end = .55 + .35 * R();
      for (const s of [1, -1]) run(t0 + .02, hard + end, 44, (t, u) => { const x = Math.max(0, (t - t1) / end), w = pw * (1 - x) * (1 - x) * sm(0, .10, t - t0); if (w < .04) return; const r = R(), back = 1.6 + 5.2 * r;
        at(i, t, s * (.80 + .22 * (R() - .5)), .06 + .42 * R() * R(), -1.95 - .35 * R(), 0, (R() - .62) * 3.4 * s, .35 + 1.5 * R(), 1.3 + 2.7 * R() * R(), .15 + .12 * R(), .70 + .85 * R(), .16 * w, TYRE, 1.35, .10 + .28 * R()); const o = (N - 1) * SZ; D[o + 4] -= Math.sin(c.yaw) * back; D[o + 6] -= Math.cos(c.yaw) * back; });
      if (Q > .5) for (let q = 0; q < 5; q++) at(i, t0 + .3 + 1.1 * R(), (R() - .5) * 3, .5 + .5 * R(), -3 - 3 * R(), 0, 0, .1, 5 + 3.5 * R(), 1.2, 2.2 + 1.4 * R(), .030 * pw, HAZE, 1, .10, true);   // серпанок, що лишається над решіткою
    }
    yield;
    // БЛОКУВАННЯ передніх: сильніше — внутрішнє до повороту колесо (розвантажене)
    for (let i = 0; i < n; i++) W(k => rec.FLG[k] & 2 && rec.V[k] > 12, i, (t0, d, f) => { const S = rec.S[f * n + i]; let kp = 0; for (let q = 10; q < 150; q += 5) kp += T.kap[T.idx(S + q)]; const inn = kp >= 0 ? 1 : -1; for (const s of [inn, -inn]) { const w0 = s === inn ? 1 : .32; run(t0, d + .10, 150 * (w0 > .5 ? 1 : .55), (t, u) => { const v = rec.V[Math.min(rec.frames - 1, Math.round(t * hz)) * n + i], w = w0 * sm(0, .12, u) * (1 - sm(.80, 1, u)) * (.75 + .5 * R()) * .26; at(i, t, s * (.86 + .12 * (R() - .3)), .05 + .22 * R() * R(), 1.52 - .25 * R(), .10 + .32 * R(), s * (.3 + 1.7 * R()), .3 + 1.3 * R(), .8 + 2.2 * R() * R(), .11 + .07 * R(), .55 + .80 * R(), w, TYRE, 1 + Math.min(1.9, v * .030), .15 + .35 * R()); }); } });
    yield;
    // ЗАНОС: задні колеса, у розвороті — всі чотири
    for (let i = 0; i < n; i++) W(k => rec.FLG[k] & 64 && rec.V[k] > 5, i, (t0, d) => { const spin = d > 1.2; for (const s of [1, -1]) for (const z of spin ? [-1.9, 1.7] : [-1.9]) run(t0, d + .12, spin ? 75 : 90, (t, u) => { const f = Math.min(rec.frames - 1, Math.round(t * hz)) * n + i, w = sm(0, .15, u) * (1 - sm(.75, 1, u)) * (spin ? 1 : cl(Math.abs(rec.K[f]) / 24, .45, .9)) * (.7 + .5 * R()); at(i, t, s * (.80 + .16 * (R() - .5)), .05 + .22 * R() * R(), z - .2 * R(), .06 + .26 * R(), (R() - .5) * 2.4, .3 + 1.2 * R(), 1 + 2.4 * R() * R(), .13 + .08 * R(), .70 + .90 * R(), .24 * w, TYRE, 1.8, .14 + .32 * R()); }); });
    // ПИЛ: гравій, трава, вильоти, бордюри, брудна лінія
    for (let i = 0; i < n; i++) { if (i % 5 === 4) yield;
      for (const s of [1, -1]) for (const [sf, kind, rate, r0, r1, tau, life, vu] of [['gravel', GRAVEL, 60, .30, 1.9, .34, 3.4, 2.6], ['grass', GRASS, 48, .26, 1.5, .17, 2.6, 1.9], ['paint', ROAD, 36, .24, 1.3, .055, 1.7, 1.0], ['kerb', ROAD, 40, .20, 1.0, .06, 1.4, 1.1]]) W(k => rec.V[k] > 9 && this.surf(rec.S[k], rec.D[k] + s * .82) === sf, i, (t0, d) => run(t0, d + .04, rate, t => { const v = rec.V[Math.min(rec.frames - 1, Math.round(t * hz)) * n + i], w = cl(v / 34, .25, 1); at(i, t, s * (.80 + .3 * (R() - .5)), .10 + .3 * R(), R() < .3 ? 1.4 : -2.0, .12 + .38 * R(), s * (.2 + 1.6 * R()), vu * (.25 + .9 * R()), life * (.45 + .75 * R()), r0 * (.8 + .5 * R()), r1 * (.7 + .6 * R()), tau * w * (.7 + .5 * R()), kind, 1.9, .10 + .22 * R()); }));
      W(k => rec.FLG[k] & 4 && rec.V[k] > 25, i, (t0, d) => run(t0, d + .1, 34, t => at(i, t, (R() - .5) * 1.8, .15 + .2 * R(), -2.2, .18 + .3 * R(), (R() - .5) * 1.4, .4 + .9 * R(), .9 + 1.1 * R(), .34, 1.2 + .6 * R(), .030, ROAD, 2.2, .1)));
    }
    yield;
    // ДИМ З РОЗБИТОЇ МАШИНИ: пара з радіатора, далі темний і густий
    const DM = rec.DMG; if (DM) for (let i = 0; i < n; i++) { W(k => (DM[k] & 15) > 8 && (DM[k] & 15) < 15, i, (t0, d) => run(t0, d, 16, t => at(i, t, (R() - .5) * .7, .5 + .2 * R(), -1.3, .55, (R() - .5) * .8, .5 + .7 * R(), 1.1 + .9 * R(), .16, .9 + .6 * R(), .06, HAZE, 1.6, .35)));
      const F = f => (f / hz) < rec.outT[i]; W(k => (DM[k] & 15) === 15 && F(Math.floor(k / n)), i, (t0, d) => run(t0, d + .03, 46, t => { const v = rec.V[Math.min(rec.frames - 1, Math.round(t * hz)) * n + i], s = cl(v / 30, 0, 1); at(i, t, (R() - .5) * .8, .45 + .3 * R(), R() < .6 ? -1.2 - .5 * R() : 1.3 + .4 * R(), .45 * s, (R() - .5) * 1.1, 1.1 + 1.3 * R(), 2.2 + 2.6 * R(), .22 + .1 * R(), 1.3 + 1.3 * R(), .17 + .12 * R(), R() < .7 ? SOOT : HAZE, 1 + s, .75 + .5 * R()); })); }
    // дим від салюту
    for (const [t, x, y, z] of this.shells) if (Q > .5) for (let q = 0; q < 14; q++) { const a = R() * 6.28, b = R() * 2 - 1, r = 4 + 9 * R(), h = Math.sqrt(1 - b * b); puff(t + .05 + .2 * R(), x + Math.cos(a) * h * r * .3, y + b * r * .3, z + Math.sin(a) * h * r * .3, Math.cos(a) * h * r * 1.6, b * r * 1.6, Math.sin(a) * h * r * 1.6, 5 + 4 * R(), 2.2, 6 + 3 * R(), .16, HAZE, 0, 1, -.25, true); }

    // струмені газу з гармат конфеті
    for (const [t, x, y, z, lx, lz, v] of this.guns) for (let q = 0; q < 16; q++) { const k = (q + R()) / 16, w = v * (.12 + .95 * k), a = lx + (R() - .5) * .16, b = lz + (R() - .5) * .16; puff(t + .12 * R(), x, y, z, w * a, w, w * b, .45 + .75 * R(), .09 + .05 * R(), .45 + .75 * k, .10 * (1.15 - .6 * k), GAS, 0, 1, .15); }

    yield;
    // за часом народження; хто з машин проїде крізь клуб (двоє перших)
    const id = Array.from({ length: N }, (_, i) => i).sort((a, b) => D[a * SZ + 3] - D[b * SZ + 3]), base = live ? this._room(N) : 0, P = this.P || (this.P = new Float32Array(PR * PT * 4 * Math.max(1, Math.ceil(N / PR)))), Pt = this.Pt || (this.Pt = new Float32Array(N)), Pm = this.Pm || (this.Pm = Pt); let LM = this.LM || 0; const pj = (x, z, s0) => { let b = 0, m = 1e9; const a = T.idx(s0); for (let q = -14; q <= 14; q++) { const j = (a + q + T.N) % T.N, e = (x - T.x[j]) ** 2 + (z - T.z[j]) ** 2; if (e < m) { m = e; b = j; } } return [b * T.ds, (x - T.x[b]) * T.nx[b] + (z - T.z[b]) * T.nz[b]]; };
    const S = rec.S, F1 = rec.frames - 1; for (const [i0, q] of id.entries()) { if (i0 % 700 === 699) yield;
      const i = base + i0;
      const o = i * SZ, a = q * SZ; for (let k = 0; k < SZ; k++) P[o + k] = D[a + k]; const t = Pt[i] = P[o + 3]; if (live) { Pm[i] = i ? Math.max(Pm[i - 1], t) : t; P.fill(0, o + 16, o + SZ); } const life = P[o + 7], kind = Math.abs(P[o + 11]) & 7; LM = Math.max(LM, life); if (kind > 3) continue;
      const f0 = Math.min(F1, Math.round(t * hz)), f1 = Math.min(F1, Math.round((t + life) * hz)), x = P[o], z = P[o + 2]; let sp = -1, dp = 0, e = 0; const hit = [];
      for (let j = 0; j < n; j++) { const s0 = S[f0 * n + j], s1 = S[f1 * n + j]; let near = this.J[(Math.min(this.F - 1, Math.round(t * HZ)) * n + j) * 4]; if (Math.abs(near - x) > 420) continue; if (sp < 0) { [sp, dp] = pj(x, z, this._sOf(x, z, t)); } let lap = Math.round((s0 - sp) / L), Sp = sp + lap * L; if (Sp < s0 + 1.5) { if (Sp + L < s1) Sp += L; else continue; } if (Sp > s1) continue; let lo = f0, hi = f1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m * n + j] < Sp) lo = m; else hi = m; } const lat = dp - rec.D[lo * n + j]; if (Math.abs(lat) < 2.4) hit.push([lo / hz, lat, rec.V[lo * n + j], T.psi[T.idx(sp)]]); }
      hit.sort((a, b) => a[0] - b[0]); for (const h of hit.slice(0, 2)) { P.set(h, o + 16 + 4 * e++); } }
    this.nP = base + N; this.LM = LM;
  }
  // місце для N нових клубів: буфер зі сталою місткістю; повний — лишаємо останні (вони ще в повітрі)
  _room(N) {
    const SZ = PT * 4, cap = PR * 142; if (!this.P) { this.P = new Float32Array(cap * SZ); this.Pt = new Float32Array(cap); this.Pm = new Float32Array(cap); this.nP = 0; }
    if (this.nP + N > cap) { const k = Math.min(2500, this.nP), a = this.nP - k; this.P.copyWithin(0, a * SZ, this.nP * SZ); this.Pt.copyWithin(0, a, this.nP); this.Pm.copyWithin(0, a, this.nP); this.nP = k; this.wrapped = true; } return this.nP;
  }
  _sOf(x, z, t) { const { T } = this; let b = 0, m = 1e18; for (let i = 0; i < T.N; i += 6) { const q = (x - T.x[i]) ** 2 + (z - T.z[i]) ** 2; if (q < m) { m = q; b = i; } } return b * T.ds; }

  _gpu() {
    const { rec, k: Q } = this, tex = (a, w, h) => { const t = new T3.DataTexture(a, w, h, T3.RGBAFormat, T3.FloatType); t.minFilter = t.magFilter = T3.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
    this.tTrj = tex(this.J, TW, this.J.length / 4 / TW); const B = this.B, mB = this.live ? this.capB + 2500 : Math.max(1, B.length), b = new Float32Array(mB * 12); B.forEach((q, i) => this._burst(b, i)); this.tB = tex(b, 3, mB); this.tP = tex(this.P, PR * PT, this.P.length / (PR * PT * 4));
    const U = this.U = { uTrj: { value: this.tTrj }, uTrjP: { value: V2(this.F, HZ) }, uTrjN: { value: rec.n }, uT: { value: 0 }, uTs: { value: 0 }, uVP: { value: new T3.Matrix4() }, uVQ: { value: new T3.Matrix4() }, uRes: { value: V2(1, 1) }, uInv: { value: V2(1, 1) }, uPz: { value: V2(1, 1) }, uDepth: { value: null }, uWind: { value: V2(...WIND) }, uEx: { value: .009 }, uPx: { value: 1000 }, uB: { value: this.tB }, uP: { value: this.tP }, uZ: { value: null }, uNs: { value: null }, uSA: { value: null }, uSB: { value: null }, uLo: { value: null }, uLoS: { value: V2(1, 1) }, uCl: { value: new T3.Vector4() }, uRect: { value: V4(0, 0, 1, 1) }, uRat: { value: V2(2, 2) }, uZm: { value: 100 },
      uAlb: { value: [[.93, .95, 1.0], [.66, .54, .39], [.44, .38, .25], [.60, .54, .46], [.84, .86, .90], [.98, .98, 1.0], [.20, .19, .18]].map(c => new T3.Vector3(...c)) } };
    const mk = (vs, fs, o) => new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: Object.assign({}, G, U), side: T3.DoubleSide, ...o });
    const quad = cap => { const g = new T3.InstancedBufferGeometry(); g.setAttribute('position', new T3.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.boundingSphere = new T3.Sphere(); const a = new T3.InstancedBufferAttribute(new Uint32Array(cap), 1); a.setUsage(T3.DynamicDrawUsage); g.setAttribute('aK', a); g.instanceCount = 0; return { g, a: a.array, at: a, n: 0, cap }; };
    const mesh = (g, m, sc, ord = 0) => { const q = new T3.Mesh(g, m); q.frustumCulled = false; q.matrixAutoUpdate = false; q.renderOrder = ord; sc.add(q); return q; }, scene = () => { const s = new T3.Scene(); s.matrixWorldAutoUpdate = false; return s; };
    const strip = (n, cap) => { const g = new T3.InstancedBufferGeometry(), p = new Float32Array((n + 1) * 4), ix = []; for (let i = 0; i <= n; i++) { p.set([i / n, -1, i / n, 1], i * 4); if (i < n) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); } g.setAttribute('position', new T3.BufferAttribute(p, 2)); g.setIndex(ix); g.boundingSphere = new T3.Sphere(); const a = new T3.InstancedBufferAttribute(new Uint32Array(cap), 1); a.setUsage(T3.DynamicDrawUsage); g.setAttribute('aK', a); g.instanceCount = 0; return { g, a: a.array, at: a, cap }; };
    this.s0 = scene(); this.s1 = scene(); this.iS = quad(Math.round(14000 * Math.min(1, Q))); this.iP = quad(6000); this.iC = quad(7000); this.iV = strip(22, 2 * rec.n); this.key = new Uint16Array(6000); this.tmp = new Uint32Array(6000); this.cnt = new Uint32Array(1025);
    this.mSm = mk(SMV, SMF, OVER); this.mSt = mk(STV, STF, KEEPA); this.mCm = mk(CMV, CMF, KEEPA); mesh(this.iP.g, this.mSm, this.s0); const cg = new T3.BufferGeometry(); cg.setAttribute('position', this.iP.g.attributes.position); cg.setIndex(this.iP.g.index); cg.boundingSphere = new T3.Sphere(); this.cm = mesh(cg, this.mCm, this.s1, -1); this.st = mesh(this.iS.g, this.mSt, this.s1, 2); this.mVx = mk(VXV, VXF, KEEPA); this.mCf = mk(CFV, CFF, KEEPA); this.vx = mesh(this.iV.g, this.mVx, this.s1, 0); this.cf = mesh(this.iC.g, this.mCf, this.s1, 1);
    this.mDd = pass(DDF, U); this.lo = null; this.bake = [pass(NSF), pass(VOF), pass(LTF, { uV: { value: null } })];   // лише для prepare(); тут — щоб їх зібрали разом з усіма
  }

  // випікання текстур (шум, об'ємні клуби диму) — раз на відеокарту: наступні заїзди беруть готове
  prepare(R) {
    if (this.ready) return; this.ready = true; const s = this.q ? 256 : 128, own = BAKED.get(R) || BAKED.set(R, {}).get(R); let K = own[s]; if (!K) {
      const RT = (w, h, o) => new T3.WebGLRenderTarget(w, h, { type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false, stencilBuffer: false, minFilter: T3.LinearFilter, magFilter: T3.LinearFilter, generateMipmaps: false, ...o }), old = R.getRenderTarget(), au = R.autoClear; R.autoClear = false;
      const rN = RT(256, 256, { generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter, wrapS: T3.RepeatWrapping, wrapT: T3.RepeatWrapping }), v = RT(2048, 1024, { format: T3.RedFormat }), rL = RT(s * 4, s * 2, { count: 2, generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter });
      const [a, b, c] = this.bake; c.uniforms.uV.value = v.texture; draw(R, a, rN); draw(R, b, v); draw(R, c, rL); R.setRenderTarget(old); R.autoClear = au; v.dispose(); K = own[s] = { rN, rL }; }
    for (const m of this.bake) m.dispose(); this.bake = null; this.rN = K.rN; this.rL = K.rL; this.U.uNs.value = K.rN.texture; this.U.uSA.value = K.rL.textures[0]; this.U.uSB.value = K.rL.textures[1];
  }

  /* малює все живе на мить t поверх target (лінійне HDR). depth — глибина сцени; dt не обов'язковий: крок часу беремо з попереднього виклику.
     Необов'язкове: prevViewProj (Matrix4 попереднього кадру), cut (перший кадр плану), shutter (частка кадру, 0.55), tSky — час для салюту й конфеті (якщо гонка завмирає, а небо — ні);
     part: 'smoke' (дим, вихори, конфеті) | 'sparks' (штрихи) — лише частина: іскри вже мають власний слід руху, тож найкраще малювати їх після розмиття рухом */
  render(R, { target = null, depth, camera: c, t, dt = 1 / 60, rate = 1, focus = -1, w, h, prevViewProj = null, cut = false, shutter = .55, part = '', tSky = t }) {
    if (!this.ready) this.prepare(R); const U = this.U, W = target ? target.width : w, H = target ? target.height : h, old = R.getRenderTarget(), au = R.autoClear; R.autoClear = false; c.updateMatrixWorld();
    const VP = U.uVP.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), e = VP.elements, pe = c.projectionMatrix.elements; U.uT.value = t; U.uTs.value = tSky; U.uDepth.value = depth; U.uRes.value.set(W, H); U.uInv.value.set(1 / W, 1 / H); U.uPz.value.set(pe[10], pe[14]); const px = U.uPx.value = pe[5] * H / 2;
    this._prev(c, t, rate, prevViewProj, cut, shutter); const A = part !== 'sparks', smoke = A && this._smoke(R, c, t, e, W, H, px), v = A && this._vortex(c, t, e), k = A && this._confetti(tSky, e), n = part === 'smoke' ? 0 : this._streaks(c, t, tSky, e, px, focus);
    this.cm.visible = !!smoke; this.vx.visible = v > 0; this.cf.visible = k > 0; this.st.visible = n > 0; if (smoke || v || k || n) { R.setRenderTarget(target); R.render(this.s1, c); } R.setRenderTarget(old); R.autoClear = au;
  }

  // камера на початку витримки: з попереднього кадру (передали або запам'ятали самі); після склейки камера вважається нерухомою
  _prev(c, t, rate, pv, cut, sh) {
    const U = this.U, VP = U.uVP.value, P = this.pv || (this.pv = { m: new T3.Matrix4(), q: new T3.Matrix4(), p: new T3.Vector3(), d: new T3.Vector3(), t: -1, st: 0 }), ex = U.uEx.value = sh * Math.max(.02, rate || 1) / 60, x = c.matrixWorld.elements, d = t - P.t;
    if (d !== 0 || P.t < 0) { let ok = !cut && P.t >= 0 && d > 0 && d < .12; if (ok && !pv) { const mv = Math.hypot(x[12] - P.p.x, x[13] - P.p.y, x[14] - P.p.z), dot = -(x[8] * P.d.x + x[9] * P.d.y + x[10] * P.d.z); ok = mv < 1 + 130 * d && dot > .94; } P.q.copy(pv && !cut ? pv : P.m); P.st = ok ? d : pv && !cut ? Math.max(1e-4, rate / 60) : 0; P.m.copy(VP); P.p.set(x[12], x[13], x[14]); P.d.set(-x[8], -x[9], -x[10]); P.t = t; }
    const Q = U.uVQ.value.copy(VP); if (P.st > 0) { const f = Math.min(1.2, ex / P.st), a = Q.elements, b = P.q.elements; for (let i = 0; i < 16; i++) a[i] += (b[i] - a[i]) * f; }
  }

  // перелік живих штрихів: (спалах << 16 | номер). Далекі спалахи й тиснява понад межу рідшають плавно: частка fr зменшується, а набір лишається вкладеним — нічого не зникає стрибком
  _streaks(c, t0, ts, e, px, focus) {
    const B = this.B, I = this.iS, A = I.a, cap = I.cap, V = this._v || (this._v = []), q = this._o || (this._o = {}), ex = this.U.uEx.value, cp = c.matrixWorld.elements, kx = Math.hypot(e[0], e[4], e[8]) + 1, ky = Math.hypot(e[1], e[5], e[9]) + 1; let n = 0, m = 0, fix = 0, sum = 0;
    for (let b = 0; b < B.length; b++) { const s = B[b], t = s.type >= 10 ? ts : t0; if (s.t0 > t0 && s.t0 > ts) { if (this.live && s.t0 < Math.max(t0, ts) + 2) continue; break; } if (s.type === CONF || t < s.t0 || t > s.t0 + s.dur + s.life + ex) continue; let x, y, z, r;
      if (s.car >= 0) { const tm = cl(t - .12, s.t0, s.t0 + s.dur); this.car(s.car, tm, q); const k = s.type < 5 ? 9 : 5; x = q.x - Math.sin(q.yaw) * k; z = q.z - Math.cos(q.yaw) * k; y = 1; r = s.type < 5 ? 24 : 14; } else { x = s.x; y = s.type === COMET ? s.y / 2 : s.y - 4; z = s.z; r = s.type === COMET ? s.y / 2 + 4 : 40; }
      const cw = e[3] * x + e[7] * y + e[11] * z + e[15]; if (cw < -r || Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) > cw + r * kx || Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) > cw + r * ky) continue;
      if (s.type >= 10) { const k = s.type === COMET ? 1 : s.N; V[m++] = b; V[m++] = 0; V[m++] = k; V[m++] = 2; fix += k; continue; }
      const D = Math.hypot(x - cp[12], y - cp[13], z - cp[14]), fr = cl(px / Math.max(1, D - r * .5) / 34, s.car === focus ? .5 : .125, 1), k0 = Math.max(0, Math.floor((t - s.life - s.t0) / s.dur * s.N)), k1 = Math.min(s.N, Math.ceil((t - s.t0) / s.dur * s.N) + 1); if (k1 <= k0) continue;
      V[m++] = b; V[m++] = k0; V[m++] = k1; V[m++] = s.car === focus ? 1 + fr : fr; if (s.car === focus) fix += (k1 - k0) * fr + 2; else { sum += (k1 - k0) * fr; fix += 2; } }
    const g = Math.min(1, Math.max(0, cap * .97 - fix) / Math.max(1, sum));
    for (let j = 0; j < m; j += 4) { const b = V[j], s = B[b], h = b * 65536, k1 = V[j + 2]; let fr = V[j + 3]; if (s.type < 5 && t0 > s.t0 && t0 < s.t0 + s.dur && n < cap - 2) { A[n++] = h + 65000; A[n++] = h + 65001; }
      fr = fr > 1 ? fr - 1 : Math.max(.03, fr * g); const st = fr > .5 ? 1 : fr > .25 ? 2 : fr > .125 ? 4 : 8, lim = (fr * 2 * st - 1) * 65536; for (let k = V[j + 1] - V[j + 1] % st; k < k1 && n < cap; k += st) if (!(k / st & 1) || (k * 40503 & 65535) < lim) A[n++] = h + k; }
    I.g.instanceCount = n; if (n) { I.at.clearUpdateRanges(); I.at.addUpdateRange(0, n); I.at.needsUpdate = true; } return this.stat.streaks = n;
  }

  // вихори за крилом: лише близькі машини, де вони зараз є
  _vortex(c, t, e) { const I = this.iV, A = I.a, q = this._o || (this._o = {}), p = c.matrixWorld.elements; let n = 0; for (let i = 0; i < this.rec.n; i++) { this.car(i, t, q); let w = q.w; const x = q.x, z = q.z; if (e[3] * x + e[7] * .8 + e[11] * z + e[15] < -20 || Math.hypot(x - p[12], z - p[14]) > 130) continue; w = Math.max(w, this.car(i, Math.max(0, t - .1), q).w, this.car(i, Math.max(0, t - .2), q).w); if (w > .02) { A[n++] = i * 2; A[n++] = i * 2 + 1; } } if (n) { I.at.clearUpdateRanges(); I.at.addUpdateRange(0, n); I.at.needsUpdate = true; } I.g.instanceCount = n; return this.stat.vortex = n; }

  // конфеті: гармати, що вже вистрілили й лишили щось у кадрі
  _confetti(ts, e) { const B = this.B, I = this.iC, A = I.a; let n = 0; if (ts > this.tf) for (let b = 0; b < B.length; b++) { const s = B[b]; if (s.type !== CONF || ts < s.t0) continue; const a = ts - s.t0, w = Math.max(0, a - .6), x = s.x + WIND[0] * w + s.lean * 6, y = 7, z = s.z + WIND[1] * w + s.side * 6, r = 17, cw = e[3] * x + e[7] * y + e[11] * z + e[15]; if (cw < -r) continue; const kx = Math.hypot(e[0], e[4], e[8]), ky = Math.hypot(e[1], e[5], e[9]); if (Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) > cw + r * (kx + 1) || Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) > cw + r * (ky + 1)) continue; for (let k = 0; k < s.N && n < I.cap; k++) A[n++] = b * 65536 + k; }
    if (n) { I.at.clearUpdateRanges(); I.at.addUpdateRange(0, n); I.at.needsUpdate = true; } I.g.instanceCount = n; return this.stat.confetti = n; }

  // живі клуби: відбір, порядок від дальніх до ближніх, межі на екрані; далі — малювання в зменшений буфер
  _smoke(R, c, t, e, W, H, px) {
    const P = this.P, Pt = this.Pm, late = this.live ? 1.5 : 0, N = this.nP, SZ = PT * 4, K = this.key, X = this.tmp, C = this.cnt, I = this.iP, U = this.U; let a = 0, b = N; { let lo = 0, hi = N; const x = t - this.LM; while (lo < hi) { const m = (lo + hi) >> 1; if (Pt[m] < x) lo = m + 1; else hi = m; } a = lo; hi = N; while (lo < hi) { const m = (lo + hi) >> 1; if (Pt[m] < t + late) lo = m + 1; else hi = m; } b = lo; }
    let n = 0, x0 = 1, x1 = -1, y0 = 1, y1 = -1, area = 0, far = 0; C.fill(0); const kx = px * 2 / W, ky = px * 2 / H;
    for (let i = a; i < b && n < I.cap; i++) { const o = i * SZ, g = t - P[o + 3], L = P[o + 7]; if (g <= 0 || g >= L) continue; const tv = P[o + 11] < 0 ? .5 : .3, q = g / tv, k = tv * (1 - 1 / (1 + q + .48 * q * q + .235 * q * q * q)), wd = g * g / (g + 1.2), r = (P[o + 8] + P[o + 9] * g / (g + .30 * L)) * 1.25, x = P[o] + P[o + 4] * k + WIND[0] * wd, y = Math.max(P[o + 1] + P[o + 5] * k + P[o + 14] * g, r * .4), z = P[o + 2] + P[o + 6] * k + WIND[1] * wd;
      const cw = e[3] * x + e[7] * y + e[11] * z + e[15]; if (cw < -r) continue; const w1 = Math.max(cw, .3), sx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w1, sy = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w1, rs = r * Math.max(1, P[o + 13]) + (P[o + 16] > 0 && t > P[o + 16] ? 5 : .3), rx = rs * kx / w1, ry = rs * ky / w1; if (sx - rx > 1 || sx + rx < -1 || sy - ry > 1 || sy + ry < -1) continue;
      const l = Math.max(-1, sx - rx), m = Math.min(1, sx + rx), d = Math.max(-1, sy - ry), u = Math.min(1, sy + ry); x0 = Math.min(x0, l); x1 = Math.max(x1, m); y0 = Math.min(y0, d); y1 = Math.max(y1, u); area += (m - l) * (u - d) * .25 * (r * r) / (rs * rs); if (cw + r > far) far = cw + r; const key = 1023 - Math.min(1023, Math.max(0, Math.log2(Math.max(cw, .5) + 1) * 95 | 0)); K[n] = key; C[key + 1]++; X[n++] = i; }
    this.stat.puffs = n; this.stat.area = area; U.uZm.value = far; if (!n) return 0; for (let i = 0; i < 1024; i++) C[i + 1] += C[i]; const A = I.a; for (let i = 0; i < n; i++) A[C[K[i]]++] = X[i]; I.g.instanceCount = n; I.at.clearUpdateRanges(); I.at.addUpdateRange(0, n); I.at.needsUpdate = true;
    // роздільність буфера: не більше половини; коли дим закриває весь кадр багато разів — менше (він тоді й так розмитий)
    const mw = Math.ceil(W / 2), mh = Math.ceil(H / 2), bud = [1.2, 2.4, 4, 5][this.q] * 1e6, k = cl(Math.sqrt(bud / Math.max(1, area * W * H)), .2, [.34, .42, .5, .5][this.q]), lw = Math.max(16, Math.min(mw, Math.round(W * k))), lh = Math.max(9, Math.min(mh, Math.round(H * k))); this.stat.scale = k;
    if (!this.lo || this.lo.width !== mw || this.lo.height !== mh) { if (this.lo) { this.lo.dispose(); this.lz.dispose(); } const O = { type: T3.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: T3.NearestFilter, magFilter: T3.NearestFilter, generateMipmaps: false }; this.lo = new T3.WebGLRenderTarget(mw, mh, O); this.lz = new T3.WebGLRenderTarget(mw, mh, { ...O, format: T3.RedFormat }); U.uLo.value = this.lo.texture; U.uZ.value = this.lz.texture; }
    const sx0 = Math.max(0, Math.floor((x0 * .5 + .5) * lw) - 1), sy0 = Math.max(0, Math.floor((y0 * .5 + .5) * lh) - 1), sx1 = Math.min(lw, Math.ceil((x1 * .5 + .5) * lw) + 1), sy1 = Math.min(lh, Math.ceil((y1 * .5 + .5) * lh) + 1);
    for (const T of [this.lo, this.lz]) { T.viewport.set(0, 0, lw, lh); T.scissor.set(sx0, sy0, sx1 - sx0, sy1 - sy0); T.scissorTest = true; } U.uLoS.value.set(lw, lh); this.mDd.uniforms.uRat.value.set(W / lw, H / lh); U.uRect.value.set(sx0 / lw, sy0 / lh, sx1 / lw, sy1 / lh); U.uCl.value.set(sx0, sy0, sx1 - 1, sy1 - 1);   // за межами вирізки лишився дим попередніх кадрів
    draw(R, this.mDd, this.lz); const cc = R.getClearColor(this._c || (this._c = new T3.Color())), ca = R.getClearAlpha(); R.setRenderTarget(this.lo); R.setClearColor(0, 0); R.clear(true, false, false); R.render(this.s0, c); R.setClearColor(cc, ca); return n;
  }

  dispose() { for (const q of [this.tTrj, this.tB, this.tP, this.lo, this.lz, this.mSm, this.mSt, this.mCm, this.mDd, this.mVx, this.mCf, this.iS.g, this.iP.g, this.iC.g, this.iV.g, this.cm.geometry, ...(this.bake || [])]) if (q) q.dispose(); }
}
