/* cashhunt2/shaders.js — шейдери тиру. Одне світло на всіх (LIT): лампи під навісом, підсвітка з-під прилавка, вечір знадвору,
   спалах пострілу. Тінь мішені на стіні рахується прямо, без карт тіней. Колір виходить готовим на екран (тон, sRGB, легкий шум проти смуг). */
export const NW = .92, NH = .88;                                         // частка мішені під нік: відколи фарби лишаються за цим полем, щоб не скидалися на коми біля літер
export const NL = 8;                                                      // 0…5 лампи, 6…7 підсвітка; спалах і прожектор на переможця — окремо
const SCENE = `
uniform mat4 uVP; uniform vec3 uEye; uniform vec4 uL[${NL}]; uniform vec3 uLC[${NL}]; uniform vec4 uF; uniform vec3 uFC; uniform vec4 uSpot; uniform vec2 uRes; uniform float uT;
`;
const LIT = SCENE + `
const float PI = 3.14159265;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// що віддзеркалює метал і емаль: темний вечір спереду, теплий ряд ламп угорі, прилавок знизу
vec3 env(vec3 r, float ro) {
  float up = r.y, w = mix(.05, .5, ro);
  vec3 c = mix(vec3(.020, .026, .042), vec3(.085, .060, .040), smoothstep(-.2, .9, -r.z));
  c += vec3(1.0, .56, .24) * 1.15 * exp(-pow((up - .62) / (w + .10), 2.)) * (1. - .55 * ro);
  c += vec3(.36, .20, .10) * .42 * smoothstep(.1, -.8, up); c += vec3(.10, .13, .20) * .7 * smoothstep(.3, 1., r.z);
  return c;
}
vec3 one(vec3 L, vec3 C, vec3 N, vec3 V, vec3 kd, vec3 f0, float a2, float k) {
  float nl = dot(N, L); if (nl <= 0.) return vec3(0); vec3 H = normalize(L + V); float nh = max(dot(N, H), 0.), nv = max(dot(N, V), .02), d = nh * nh * (a2 - 1.) + 1.;
  float D = a2 / (PI * d * d), G = .25 / ((nl * (1. - k) + k) * (nv * (1. - k) + k)); vec3 F = f0 + (1. - f0) * pow(1. - max(dot(V, H), 0.), 5.);
  return C * nl * (kd / PI + min(D * G, 40.) * F);
}
float gloss = 1.;   // наскільки ненасичений блиск емалі чи дерева: на літерах він приглушений, щоб нік лишався темним
vec3 lit(vec3 P, vec3 N, vec3 alb, float metal, float ro, float ao) {
  vec3 V = normalize(uEye - P), kd = alb * (1. - metal), f0 = mix(vec3(.045 * gloss), alb, metal), o = vec3(0); float a = max(ro * ro, .012), a2 = a * a, k = (ro + 1.) * (ro + 1.) / 8.;
  for (int i = 0; i < ${NL}; i++) { if (uL[i].w <= 0.) continue; vec3 d = uL[i].xyz - P; float q = dot(d, d); o += one(d * inversesqrt(q), uLC[i] / (q + uL[i].w), N, V, kd, f0, a2, k); }
  if (uF.w > 0.) { vec3 d = uF.xyz - P; float q = dot(d, d); o += one(d * inversesqrt(q), uFC / (q + uF.w), N, V, kd, f0, a2, k); }
  o += one(normalize(vec3(-.25, .42, 1.)), vec3(.60, .62, .70) * uSpot.w, N, V, kd, f0, a2, k);      // вечір знадвору: рівне світло спереду, щоб ніки читались усюди
  vec3 amb = mix(vec3(.150, .092, .058), vec3(.105, .078, .062), N.y * .5 + .5) + vec3(.035, .045, .070) * max(N.z, 0.);
  vec3 R = reflect(-V, N); float fr = pow(1. - max(dot(N, V), 0.), 5.); vec3 F = f0 + (max(vec3(1. - ro) * gloss, f0) - f0) * fr;
  return o * mix(1., ao, .55) + (kd * amb + env(R, ro) * F) * ao * uSpot.z;
}
vec4 show(vec3 c) {   // тон, віньєтка, sRGB
  vec2 q = gl_FragCoord.xy / uRes - .5; c *= 1. - .55 * smoothstep(.30, .95, length(q * vec2(1., .9)) * 1.25);
  c *= 1.18; c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14); c = clamp(c, 0., 1.); c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  return vec4(c + (hash(gl_FragCoord.xy) - .5) / 255. * 1.5, 1.);
}
`;

// ── будка: стіна, рама, навіс, прилавок (площини з готовими картами) та залізо (рейки, плафони) ──
export const BOX_A = ['aP', 'aN', 'aT', 'aUV', 'aK'];
export const BOX_V = SCENE + `
in vec3 aP; in vec3 aN; in vec3 aT; in vec2 aUV; in vec2 aK; out vec3 vP; out vec3 vN; out vec3 vT; out vec2 vUV; out vec2 vK; uniform float uLift;
void main() { vP = aP + vec3(0., uLift, 0.); vN = aN; vT = aT; vUV = aUV; vK = aK; gl_Position = uVP * vec4(vP, 1.); }`;
export const WOOD_F = LIT + `
in vec3 vP; in vec3 vN; in vec3 vT; in vec2 vUV; in vec2 vK; out vec4 o; uniform sampler2D uC, uNm; uniform vec4 uTint, uWood; uniform vec4 uBox; uniform vec4 uBlob;
void main() {
  // прилавок — окремі дошки: у кожної свій шматок малюнка й тон, між ними щілина зі стертими ребрами, на стиках цвяхи
  vec2 uv = vUV, gx = dFdx(vUV), gy = dFdy(vUV); float tone = 1., slit = 0., rub = 0., nail = 0., tilt = 0.;
  if (vK.x > 2.5 && vN.y > .5) {
    float z = (vP.z - 1.45) / 1.02, i = floor(z), f = (z - i) * 1.02, h = fract(sin(i * 12.9 + 4.1) * 437.5), x = vP.x + h * 9., j = floor(x / 8.6), xf = x - j * 8.6, h2 = fract(sin(i * 7.7 + j * 3.3 + 1.7) * 291.3);
    vec2 k = vec2(.13, .15); uv = vec2(f * k.x + h2 * .83, vP.x * k.y + h * .7 + h2 * .4); gx = dFdx(vP.zx) * k; gy = dFdy(vP.zx) * k; tone = .80 + .42 * h2;
    float e = min(f, 1.02 - f), ex = min(xf, 8.6 - xf), px = fwidth(vP.z), wz = max(.022, px * .6); slit = 1. - smoothstep(wz * .5, wz + px, e); slit = max(slit, 1. - smoothstep(.010, .010 + fwidth(vP.x) * 1.5, ex));
    rub = exp(-e / .085) * (1. - slit); tilt = (f < .5 ? -1. : 1.) * exp(-e / .05) * .55;
    vec2 q = vec2(ex - .17, abs(f - .51) - .27); nail = 1. - smoothstep(.030, .030 + fwidth(vP.x) * 1.5, length(q));
  }
  vec4 c = textureGrad(uC, uv, gx, gy); vec3 n = textureGrad(uNm, uv, gx, gy).xyz; vec3 N = normalize(vN), T = normalize(vT), B = cross(N, T); float ro = n.z; vec2 g = (n.xy * 2. - 1.) * 1.25;
  float lum = dot(c.rgb, vec3(.299, .587, .114)); vec3 a = c.rgb * c.rgb;
  if (vK.x < .5) a = uTint.rgb * pow(lum * 1.7, uTint.w);                                         // стіна: старі темні дошки
  else if (vK.x < 2.5) { float w = smoothstep(.0, .07, c.r - c.b + .015); a = mix(uTint.rgb * pow(lum * 1.9, uTint.w), uWood.rgb * pow(lum * 1.7, 1.6), w); ro = mix(ro * .72, ro, w); }   // рама й навіс: фарба, а де облізла — дерево
  else { a = uTint.rgb * pow(a, vec3(uTint.w)) * tone; a = mix(a, a * 2.1 + .012, rub * smoothstep(.16, .34, lum)); a = mix(a, vec3(.055, .045, .040), nail); a *= 1. - .93 * slit; ro = clamp(ro * mix(.92, .74, rub), .2, .9); }
  N = normalize(N + T * (g.x + tilt) + B * g.y);
  float ao = 1.;
  if (vK.x < .5) { vec4 d = vec4(vP.x - uBox.x, uBox.y - vP.x, vP.y - uBox.z, uBox.w - vP.y); ao = (1. - .72 * exp(-max(d.x, 0.) / .55)) * (1. - .72 * exp(-max(d.y, 0.) / .55)) * (1. - .75 * exp(-max(d.w, 0.) / .8)) * (1. - .5 * exp(-max(d.z, 0.) / .6)); }
  else if (vK.x > 2.5) { vec2 q = (vP.xz - uBlob.xy) / uBlob.z; ao = 1. - uBlob.w * exp(-dot(q, q) * 1.6); ao *= 1. - .6 * exp(-max(vP.z - 1.5, 0.) / .35); }
  else ao = 1. - .5 * exp(-max(uBox.w + .3 - vP.y, 0.) / .5) * step(vK.x, 1.5);
  o = show(lit(vK.x > 2.5 ? vP + vec3(0., .3, 0.) : vP, N, a, 0., ro, ao * vK.y));      // прилавок трохи «вище»: підсвітка з-під нього не має блищати в щілинах
}`;
export const IRON_F = LIT + `
in vec3 vP; in vec3 vN; in vec3 vT; in vec2 vUV; in vec2 vK; out vec4 o; uniform sampler2D uTin; uniform float uOn;
void main() {
  vec3 N = normalize(vN); vec3 t = texture(uTin, vUV).rgb; vec3 a; float m = 1., r = .34; int k = int(vK.x + .5);
  if (k == 0) { a = mix(vec3(.42, .40, .38), vec3(.16, .085, .045), smoothstep(.50, .72, t.b)); m = 1. - .75 * smoothstep(.50, .72, t.b); r = .30 + .4 * t.b; }          // рейка: сталь, місцями іржа
  else if (k == 1) { float ch = smoothstep(.70, .74, t.r); a = mix(vec3(.018, .050, .036), vec3(.12, .08, .06), ch); m = ch * .6; r = mix(.22, .6, ch); }             // плафон зверху — темна емаль
  else if (k == 2) { o = show(vec3(.95, .86, .70) * (.10 + uOn * vK.y * vec3(1.9, 1.25, .62))); return; }                                                          // усередині — біла, світиться від лампи
  else if (k == 3) { o = show(vec3(3.6, 2.5, 1.35) * (.03 + uOn)); return; }                                                                                          // сама лампа
  else { a = vec3(.05, .046, .044); m = .2; r = .6; }
  o = show(lit(vP, N, a, m, r, vK.y));
}`;

// ── мішені: одна модель на всіх, усе інше — з даних мішені ──
// aV: кут (±1, ±1), нормаль заокруглення (x, y), грань: 0 перед, 1 зад, 2 ребро, 3 підвіс;  aA: x y z масштаб;  aB: повороти x y z, підсвітка;  aD: фігура, фарба, зерно, номер ніка;  aE: вм'ятина u v сила, розмиття руху
export const PLATE_A = ['aV', 'aF', 'aA', 'aB', 'aD', 'aE'];
const PLACE = `
uniform vec4 uS;   // ширина, висота, відступ від рейки, радіус кутів
mat3 turn(vec3 r) { vec3 c = cos(r), s = sin(r); mat3 X = mat3(1, 0, 0, 0, c.x, s.x, 0, -s.x, c.x), Y = mat3(c.y, 0, -s.y, 0, 1, 0, s.y, 0, c.y), Z = mat3(c.z, s.z, 0, -s.z, c.z, 0, 0, 0, 1); return X * Z * Y; }`;
export const PLATE_V = SCENE + PLACE + `
in vec4 aV; in vec2 aF; in vec4 aA, aB, aD, aE; out vec3 vP; out vec2 vL; out vec3 vN; out vec3 vT; flat out vec4 vD, vE; flat out vec2 vK; uniform float uTh; uniform highp float uWinner;
void main() {
  vec3 p, n; float th = uTh; vec2 h = uS.xy * .5;
  // підвіс (мішень переможця з нього знято)
  if (aF.x > 2.5) { float k = min(1., uS.y / .53); p = vec3(aV.x * .045 * k, mix(-uS.z - uS.y * .05, .07 * k, aV.y), aV.z * .045 * k) * (1. - uWinner); n = normalize(vec3(aV.x, 0., aV.z)); vL = aV.xy; }
  else { p = vec3(aV.xy * (h - uS.w) + aV.zw * uS.w, 0.); vL = p.xy; p.z = aF.x > 1.5 ? aF.y * th * .5 : (aF.x < .5 ? th * .5 : -th * .5); n = aF.x > 1.5 ? vec3(aV.zw, 0.) : vec3(0, 0, aF.x < .5 ? 1. : -1.); p.y -= uS.z + h.y; }
  mat3 R = turn(aB.xyz); vP = aA.xyz + R * (p * aA.w); vN = R * n; vT = R * vec3(1, 0, 0); vD = aD; vE = aE; vK = vec2(aF.x, aB.w); gl_Position = uVP * vec4(vP, 1.);
}`;
export const PLATE_F = LIT + PLACE + `
in vec3 vP; in vec2 vL; in vec3 vN; in vec3 vT; flat in vec4 vD, vE; flat in vec2 vK; out vec4 o; uniform sampler2D uTin, uFigs, uNames; uniform vec4 uCell; uniform float uDim, uWinner;
const vec3 PAINT[6] = vec3[6](vec3(.68, .60, .44), vec3(.30, .030, .022), vec3(.022, .105, .070), vec3(.62, .54, .39), vec3(.030, .062, .135), vec3(.56, .315, .045));
const vec3 FIG[6] = vec3[6](vec3(.030, .026, .024), vec3(.74, .66, .50), vec3(.74, .66, .50), vec3(.34, .034, .024), vec3(.74, .66, .50), vec3(.034, .028, .026));
void main() {
  vec3 N = normalize(vN), T = normalize(vT), B = cross(N, T);
  if (vK.x > 2.5) { o = show(lit(vP, N, vec3(.30, .28, .26), 1., .45, .75) * uDim); return; }
  vec2 h = uS.xy * .5; float back = vK.x > .5 && vK.x < 1.5 ? 1. : 0., u = uS.y;                                      // усе міряємо висотою мішені
  vec2 q = abs(vL) - (h - uS.w); float d = uS.w - (length(max(q, 0.)) + min(max(q.x, q.y), 0.));                      // відстань до краю
  vec2 gd = q.x > 0. && q.y > 0. ? normalize(q) : (q.x > q.y ? vec2(1, 0) : vec2(0, 1)); gd *= sign(vL + 1e-6);
  float seed = vD.z; vec2 tuv = vL / u * .23 + vec2(fract(seed * 7.13), fract(seed * 3.71)) + back * .37; vec3 t = texture(uTin, tuv).rgb;
  // штампований обідок: валик по краю і рівна середина
  float s = d / u, bead = exp(-pow((s - .052) / .020, 2.)); vec2 sl = -gd * (s - .052) / .020 * bead * .85;                              // нахил валика
  sl += gd * exp(-s / .012) * .9;
  // дрібні вм'ятини від дробу: свої в кожної мішені
  float dirt = 0.; for (int i = 0; i < 4; i++) { float k = fract(seed * (17.3 + float(i) * 9.1)); vec2 c = (vec2(fract(k * 31.7), fract(k * 57.9)) - .5) * vec2(uS.x, uS.y) * .82, e = (vL - c) / u; float r = .030 + .035 * fract(k * 91.), g = exp(-dot(e, e) / (r * r)) * step(.35, k); sl -= e / r * g * (.9 - .45 * back); dirt += g; }
  // свіжий слід кулі
  vec2 he = (vL - vE.xy) / u; float hr = length(he), hg = vE.z * exp(-hr * hr / .010), an = atan(he.y, he.x), ray = .5 + .5 * sin(an * 9. + seed * 40.) * sin(an * 5. + 1.); sl -= he / .10 * hg * (2.6 - 1.2 * back);
  float edge = exp(-s / .035), wd = fract(seed * 5.7), th = back > .5 ? mix(1.2, .86 - .22 * exp(-s / .024) * wd, smoothstep(.072, .034, s)) : .865 - .06 * wd - .17 * edge * (.4 + .6 * wd) - .10 * dirt - vE.z * .50 * exp(-hr / (.055 + .05 * ray));
  float w = fwidth(t.r) + .012, chip = smoothstep(th, th + w, t.r), lip = smoothstep(th - .05, th - .01, t.r) - chip;     // відколи й світлий край ґрунту навколо них
  int st = int(vD.y + .5); vec3 a; float ink = 0.;
  if (back < .5 && vK.x < .5) {
    vec2 uv = vL / vec2(min(uS.x, u * 2.) * .5, u * .5) / .80 ; float m = 0.; vec2 cell = vec2(mod(vD.x, 4.), floor(vD.x / 4.));
    if (vE.w > .002) { for (int i = -2; i <= 2; i++) { vec2 z = uv + vec2(float(i) * vE.w * .5, 0.); vec2 f = vec2(z.x, -z.y) * .5 + .5; if (all(lessThan(abs(f - .5), vec2(.498)))) m += texture(uFigs, (cell + f) / 4.).r * .2; } }
    else { vec2 f = vec2(uv.x, -uv.y) * .5 + .5; m = textureGrad(uFigs, (cell + clamp(f, .004, .996)) / 4., dFdx(f) / 4., dFdy(f) / 4.).r; }
    a = mix(PAINT[st], FIG[st], m * (1. - .35 * t.g)); a = mix(a, FIG[st], (smoothstep(.100, .108, s) - smoothstep(.122, .130, s)) * .85);
  } else if (back > .5) {
    a = vec3(.76, .715, .60) * mix(vec3(1.), vec3(1.04, .97, .86), uWinner); vec2 f = vec2(-vL.x, -vL.y) / (uS.xy * vec2(${NW}, ${NH})) + .5; float i = vD.w; vec2 cell = vec2(mod(i, uCell.x), floor(i / uCell.x));
    if (all(lessThan(abs(f - .5), vec2(.5)))) { vec4 n = uWinner > .5 ? texture(uNames, f) : textureGrad(uNames, (cell + clamp(f, .003, .997)) * uCell.zw, dFdx(f) * uCell.zw * .7, dFdy(f) * uCell.zw * .7); vec3 q = n.rgb / max(n.a, .004); a = a * (1. - n.a) + q * q * n.a; ink = n.a; }
  } else a = PAINT[st] * .6;
  float gr = smoothstep(.45, .85, t.b); a *= 1. - (back > .5 ? .16 : .34) * gr - .22 * edge * t.b - .20 * exp(-s / .02) - .30 * bead * gr;
  a = mix(a, vec3(.19, .085, .035), .5 * exp(-abs(vL.x) / (u * .05)) * smoothstep(-.05, .5, vL.y / u) * smoothstep(.42, .62, t.b + .2 * t.r));                          // іржавий патьок від підвісу
  a = mix(a, vec3(.70, .66, .58), lip * .5); float sc = t.g * (back > .5 ? .35 : .8); a = mix(a, a * .55 + .10, sc);
  float met = chip * .75; vec3 bare = mix(vec3(.115, .062, .036), vec3(.36, .34, .32), smoothstep(.45, .2, t.b) + vE.z * exp(-hr / .05)); a = mix(a, bare, chip); float ro = mix((back > .5 ? .50 : .27) + .30 * gr + .25 * sc, .52, chip);      // бік з ніком матовіший: відблиск лампи не з'їдає літери
  N = normalize(N + (T * sl.x * (back > .5 ? -1. : 1.) + B * sl.y) * .8);
  float ao = 1. - .30 * smoothstep(.12, .5, vL.y / u) * (1. - uWinner);
  gloss = back > .5 ? mix(.55, .10, ink) : 1.; vec3 c = lit(vP, N, a, met, ro, ao); c *= uDim * (1. + vK.y * .46);
  o = show(c);
}`;
// тінь мішені на стіні: розмита коробка, зсунута від ламп
export const SHADE_V = SCENE + PLACE + `
in vec4 aV; in vec4 aA, aB; out vec2 vQ; flat out vec2 vH; flat out float vG; uniform vec3 uSun;
void main() {
  mat3 R = turn(aB.xyz); vec2 h = uS.xy * .5; vec3 c = aA.xyz + R * vec3(0, -(uS.z + h.y), 0) * aA.w; vec3 ax = R * vec3(h.x, 0, 0), ay = R * vec3(0, h.y, 0); vH = vec2(length(vec2(ax.x, ay.x * .5)), length(vec2(ax.y, ay.y))) * aA.w;
  float zp = c.z, k = zp / max(uSun.z - zp, .5); c.xy += vec2((c.x - uSun.x) * k * .25, (c.y - uSun.y) * k); vG = .10 + .22 * zp; vec2 e = vH + vG * 2.4; vQ = aV.xy * e; gl_Position = uVP * vec4(c.xy + vQ, .015, 1.);
}`;
export const SHADE_F = `in vec2 vQ; flat in vec2 vH; flat in float vG; out vec4 o; vec2 er(vec2 x) { vec2 s = sign(x), a = abs(x); x = 1. + (.278393 + (.230389 + .078108 * (a * a)) * a) * a; x *= x; return s - s / (x * x); }
void main() { vec2 a = (er((vQ + vH) / vG) - er((vQ - vH) / vG)) * .5; o = vec4(0., 0., 0., .78 * a.x * a.y); }`;

// ── моделі: рушниця (матеріал за номером) і талісмани (своя картинка) ──
export const MODEL_A = ['aP', 'aI', 'aN', 'aUV', 'aW'];
export const MODEL_V = SCENE + `
in vec3 aP; in vec2 aI; in vec4 aN; in vec2 aUV; in float aW; uniform vec3 uB0, uB1; uniform mat4 uM[8]; out vec3 vP, vN, vO; out vec2 vUV; out vec3 vK;
void main() { vec3 p = uB0 + uB1 * aP; mat4 M = uM[int(aI.x + .5)]; vO = p; vP = (M * vec4(p, 1.)).xyz; vN = mat3(M) * aN.xyz; vUV = aUV; vK = vec3(aI.y, aN.w, aW); gl_Position = uVP * vec4(vP, 1.); }`;
export const TOY_F = LIT + `
in vec3 vP, vN, vO; in vec2 vUV; in vec3 vK; out vec4 o; uniform sampler2D uSkin, uRel; uniform vec3 uInner;
void main() {
  vec3 N = normalize(vN), a; float ro = .85, ao = 1.;
  if (vK.x > .5) {                                                                                                   // зріз після вибуху: стінка завтовшки з палець, далі западина. vK.y: 1 — край, 0 — середина
    vec3 A = cross(dFdy(vP), N), B = cross(N, dFdx(vP)), g = A * dFdx(vK.y) + B * dFdy(vK.y); float t = vK.y, w = smoothstep(.80, .83, t); g /= max(length(g), 1e-6);
    gloss = .15; a = uInner * mix(.62, 1.15, w); ao = mix(.22 + .78 * t * t, 1., w); N = normalize(N - g * mix(1.1 * t, -.25, w));
  } else if (!gl_FrontFacing) { gloss = .15; a = uInner * .5; N = -N; }
  else {
    // uRel — чотири сірі чверті: нахил поверхні по u і по v, шорсткість, затінення
    vec2 q = vUV * .5, n = vec2(texture(uRel, q).r, texture(uRel, q + vec2(.5, 0.)).r) * 2. - 1.; ro = clamp(texture(uRel, q + vec2(0., .5)).r, .16, .95); ao = texture(uRel, q + .5).r;
    a = texture(uSkin, vUV).rgb; a = pow(a, vec3(2.2));
    vec3 q0 = dFdx(vP), q1 = dFdy(vP), A = cross(q1, N), B = cross(N, q0); vec2 s0 = dFdx(vUV), s1 = dFdy(vUV); vec3 T = A * s0.x + B * s1.x, U = A * s0.y + B * s1.y; float d = max(dot(T, T), dot(U, U));
    if (d > 0.) N = normalize(N * sqrt(max(.04, 1. - dot(n, n))) + (T * n.x + U * n.y) * inversesqrt(d));
  }
  // своє м'яке світло спереду згори: риси обличчя читаються й на вечірньому тлі; позаду — холодний край
  vec3 V = normalize(uEye - vP), c = lit(vP, N, a, 0., ro, ao), f0 = vec3(.04 * gloss); float r2 = max(ro * ro, .03), k = (ro + 1.) * (ro + 1.) / 8.;
  c += one(normalize(vec3(-.42, .50, .85)), vec3(1.92, 1.85, 1.73) * uSpot.w, N, V, a, f0, r2 * r2, k) * mix(1., ao, .7);
  c += a * vec3(.070, .073, .083) * uSpot.w * ao + vec3(.15, .18, .25) * uSpot.w * pow(1. - max(dot(N, V), 0.), 4.) * smoothstep(-.1, .7, N.y * .6 + N.x * .55) * ao * .5 * gloss;
  o = show(c);
}`;
export const GUN_F = LIT + `
in vec3 vP, vN, vO; in vec2 vUV; in vec3 vK; out vec4 o; uniform sampler2D uTin, uC, uNm;
void main() {
  vec3 N = normalize(vN); int k = int(vK.x + .5); float ao = vK.y, wear = vK.z; vec3 t = texture(uTin, vUV * .9 + vO.xz * .31).rgb, a; float m = 1., r = .3;
  if (k == 1) { vec3 w = texture(uC, vec2(vUV.y * .9 + .3, vUV.x * .16)).rgb; a = pow(w, vec3(2.)) * vec3(1.05, .60, .36) * mix(1., 1.5, wear); a = mix(a, vec3(.03, .02, .015), .5 * smoothstep(.5, .8, t.b)); m = 0.; r = .30 + .25 * t.b + .2 * t.g; }
  else if (k == 2) { a = mix(vec3(.52, .33, .13), vec3(.12, .07, .035), smoothstep(.42, .75, t.b) * .8); r = .28 + .25 * t.b; }
  else if (k == 3) { a = vec3(.012); m = 0.; r = .8; }
  else { float e = smoothstep(.45, .95, wear + .35 * (t.r - .5) + .5 * t.g); a = mix(vec3(.060, .064, .074), vec3(.52, .50, .47), e); a = mix(a, vec3(.13, .075, .045), .35 * smoothstep(.62, .85, t.b)); r = mix(.30, .24, e) + .22 * t.b; }
  o = show(lit(vP, N, a, m, r, ao));
}`;

// ── димок, спалах, іскри, крихти фарби, сяйво ламп: aA: x y z розмір;  aB: колір і сила;  aC: вид, поворот, витягнутість, частка «світла» ──
export const SPR_A = ['aV', 'aA', 'aB', 'aC'];
export const SPR_V = SCENE + `in vec2 aV; in vec4 aA, aB, aC; out vec2 vQ; out vec4 vC; flat out vec4 vK; uniform vec3 uTanX;
void main() { vQ = aV; vC = aB; vK = aC; float c = cos(aC.y), s = sin(aC.y); vec2 q = aV * vec2(aC.z, 1.) * aA.w; q = vec2(c * q.x - s * q.y, s * q.x + c * q.y); gl_Position = uVP * vec4(aA.xyz + vec3(q, 0.), 1.); }`;
export const SPR_F = `in vec2 vQ; in vec4 vC; flat in vec4 vK; out vec4 o; uniform sampler2D uTin; uniform float uT;
void main() {
  float r = length(vQ), a; int k = int(vK.x + .5);
  if (k == 0) { a = exp(-r * r * 5.5) * .55 + exp(-r * r * 60.) * .5; a *= smoothstep(1., .7, r); }                                             // сяйво
  else if (k == 1) { vec2 p = vQ * .13 + vK.w * vec2(.37, .71); float n = texture(uTin, p).b * .62 + texture(uTin, p * 2.7 + .31).b * .38; a = smoothstep(.95, .05, r + (n - .36) * 2.1) * smoothstep(1., .55, r); }      // дим
  else if (k == 2) { float an = atan(vQ.y, vQ.x), st = pow(abs(cos(an * 2.5 + vK.w * 9.)), 5.) * .75 + .25; a = exp(-r * r * 30.) * 2.2 + exp(-r * 4.6 / st) * 1.3; a *= smoothstep(1., .6, r); }   // спалах
  else if (k == 3) { a = step(abs(vQ.x + vQ.y * .4), .8) * step(abs(vQ.y - vQ.x * .3), .7); }                                                           // крихта
  else a = smoothstep(1., 0., abs(vQ.y)) * smoothstep(1., .2, abs(vQ.x));                                                                                       // іскра
  float add = k == 1 || k == 3 ? 0. : 1.; a *= vC.a; o = vec4(vC.rgb * a, a * (1. - add)); if (a < .003) discard;
}`;
