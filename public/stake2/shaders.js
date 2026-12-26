/* stake2/shaders.js — шейдери «Крейзи». Світло одне на всю сцену: головний прожектор згори ліворуч (рухома тінь), м'яке світло
   зали й лампочок, запечене в Blender (light.webp, light.json), і відблиски зали (env.webp). Колір виходить готовим на екран.
   Сума світла на лиці речей близька до 1: насичені кольори полів не мають вицвітати. */
export const UNITS = { uEnv: 0, uShad: 1, uText: 2, uCurt: 3, uLight: 4, uWood: 5, uMir: 6, uCards: 7, uSkin: 8, uRel: 9, uTmp: 10 };
export const ATTR = ['aP', 'aN', 'aK', 'aM0', 'aM1', 'aM2', 'aTint', 'aX'];
const BLOCK = `
layout(std140) uniform Scene {
  mat4 uVP; mat4 uLVP;
  vec4 uEye;     // око; w — час
  vec4 uKey;     // звідки світить прожектор; w — сила
  vec4 uKeyC;    // його колір; w — радіус світної плями
  vec4 uAim;     // куди світить; w — м'якість краю
  vec4 uRes;     // ширина й висота екрана; z: 0 екран, 1 дзеркало підлоги; w — є тінь
  vec4 uCol;     // завіса; w — номер сцени в light.webp
  vec4 uLacq;    // лак оздоби; w — сила розсіяного світла
  vec4 uRug;     // килим; w — експозиція
  vec4 uSH[9];
  vec4 uBlob[4]; // м'які плями затінення під рухомими речами: x, z, радіус, сила
};
`;
const LIT = BLOCK + `
#define PI 3.14159265
uniform samplerCube uEnv; uniform sampler2DShadow uShad;
float sat(float x) { return clamp(x, 0., 1.); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }
vec3 shE(vec3 n) { return max(uSH[0].rgb * .282095 + uSH[1].rgb * (.488603 * n.y) + uSH[2].rgb * (.488603 * n.z) + uSH[3].rgb * (.488603 * n.x) + uSH[4].rgb * (1.092548 * n.x * n.y) + uSH[5].rgb * (1.092548 * n.y * n.z)
  + uSH[6].rgb * (.315392 * (3. * n.z * n.z - 1.)) + uSH[7].rgb * (1.092548 * n.x * n.z) + uSH[8].rgb * (.546274 * (n.x * n.x - n.y * n.y)), 0.); }
float cone(vec3 P) { return smoothstep(uKeyC.w + uAim.w, uKeyC.w - uAim.w, length(cross(P - uAim.xyz, uKey.xyz))); }
float shade(vec3 P, vec3 N) {
  if (uRes.w < .5) return 1.; vec4 q = uLVP * vec4(P + N * .035, 1.); vec3 s = q.xyz * .5 + .5; if (s.x < .004 || s.x > .996 || s.y < .004 || s.y > .996 || s.z > 1.) return 1.; s.z -= .0012;
  float r = ign(gl_FragCoord.xy) * 6.2832, c = cos(r), n = sin(r), o = 0.; mat2 M = mat2(c, n, -n, c) * (2.6 / 2048.);
  o += texture(uShad, vec3(s.xy + M * vec2(.35, .1), s.z)); o += texture(uShad, vec3(s.xy + M * vec2(-.5, .45), s.z)); o += texture(uShad, vec3(s.xy + M * vec2(.1, -.75), s.z)); o += texture(uShad, vec3(s.xy + M * vec2(.85, .35), s.z));
  o += texture(uShad, vec3(s.xy + M * vec2(-.95, -.15), s.z)); o += texture(uShad, vec3(s.xy + M * vec2(.25, .95), s.z)); o += texture(uShad, vec3(s.xy + M * vec2(-.45, -.85), s.z)); o += texture(uShad, vec3(s.xy + M * vec2(.7, -.65), s.z)); return o * .125;
}
vec3 envF(vec3 f0, float r, float nv) { vec4 k = r * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); float a = min(k.x * k.x, exp2(-9.28 * nv)) * k.x + k.y; vec2 ab = vec2(-1.04, 1.04) * a + k.zw; return f0 * ab.x + ab.y; }
vec3 ggx(vec3 N, vec3 V, vec3 L, float nv, float a, vec3 f0) { float nl = dot(N, L); if (nl <= 0.) return vec3(0); vec3 H = normalize(V + L); float nh = sat(dot(N, H)), vh = sat(dot(V, H)), a2 = a * a, d = nh * nh * (a2 - 1.) + 1.; return (f0 + (1. - f0) * pow(1. - vh, 5.)) * min(a2 / (PI * d * d) * .25 / mix(2. * nl * nv, nl + nv, a) * 2., 60.) * nl; }
float envK = 1.;
vec3 lit(vec3 P, vec3 N, vec3 alb, float metal, float ro, float ao, float sheen) {
  vec3 V = normalize(uEye.xyz - P), f0 = mix(vec3(.04), alb, metal), dif = alb * (1. - metal), dx = dFdx(N), dy = dFdy(N); float nv = max(dot(N, V), .03), a = ro * ro; a = sqrt(sat(a * a + min(.3 * (dot(dx, dx) + dot(dy, dy)), .12))); ro = sqrt(a);
  vec3 L = uKey.xyz, E = uKeyC.rgb * (uKey.w * cone(P) * shade(P, N)), R = reflect(-V, N), c;
  c = dif * E * sat(dot(N, L)) + E * ggx(N, V, L, nv, max(a, .035), f0) * PI * .55;
  c += dif * shE(N) * (ao * uLacq.w);
  vec3 B = normalize(vec3(.55, .62, -.58)), Bc = vec3(.52, .50, .72) * uKey.w; c += Bc * (dif * sat(dot(N, B)) * .55 + ggx(N, V, B, nv, max(a, .12), f0) * PI * .5) * ao;                     // контровий: відділяє речі від завіси
  float so = sat(pow(nv + ao, exp2(-16. * a - 1.)) - 1. + ao); c += textureLod(uEnv, R, 4. * pow(sat((ro - .06) / .94), .625)).rgb * envF(f0, ro, nv) * so * envK;
  if (sheen > 0.) c += alb * sheen * pow(1. - nv, 2.5) * (E * (.35 + .65 * sat(dot(N, L))) + .5 * ao);
  return c;
}
vec4 show(vec3 c) {
  if (uRes.z > .5) return vec4(sqrt(clamp(c * .5, 0., 1.)), 1.);
  vec2 q = gl_FragCoord.xy / uRes.xy * 2. - 1.; c *= uRug.w * (1. - .42 * smoothstep(.55, 1.9, dot(q, q)));
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14); c = clamp(c, 0., 1.); c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); return vec4(c + (ign(gl_FragCoord.xy) - .5) / 200., 1.);
}
`;
const INST = `
in vec3 aP, aN; in vec2 aK; in vec4 aM0, aM1, aM2, aTint, aX;
vec3 mv(vec3 p) { vec4 q = vec4(p, 1.); return vec3(dot(aM0, q), dot(aM1, q), dot(aM2, q)); }
vec3 shape(vec3 p) { if (aK.y > 5.5 && aK.y < 6.5) p.y += aX.x * (1. - smoothstep(.72, 1., length(p.xz) / 2.9)); return p; }   // шкіра барабана вигинається, край стоїть
`;
// ══ усі речі: матеріал — номер у вершині ══
export const PROP_V = BLOCK + INST + `
out vec3 vP, vN, vL; out float vA; flat out int vM; flat out vec4 vT, vX;
void main() { vec3 p = shape(aP); vP = mv(p); vN = vec3(dot(aM0.xyz, aN), dot(aM1.xyz, aN), dot(aM2.xyz, aN)); vL = aP; vA = aK.x; vM = int(aK.y + .5); vT = aTint; vX = aX; gl_Position = uVP * vec4(vP, 1.); }`;
export const SHAD_V = BLOCK + INST + `void main() { gl_Position = uLVP * vec4(mv(shape(aP)), 1.); }`;
export const SHAD_F = `out vec4 o; void main() { o = vec4(1); }`;
export const PROP_F = LIT + `
in vec3 vP, vN, vL; in float vA; flat in int vM; flat in vec4 vT, vX; out vec4 o; uniform sampler2D uText, uWood; uniform highp sampler2DArray uCards;
vec4 pip(vec2 q, float v) {            // очко кубика: rg — напрямок від середини, a — чи є. Без циклу: очка не торкаються, тож досить найближчої клітинки 3 × 3
  float w = min(max(length(dFdx(q)), length(dFdy(q))) * .8, .06); vec2 c = clamp(floor(q / .5 + .5), -1., 1.); float m = c.x * c.y, odd = mod(v, 2.);
  float on = c.x == 0. && c.y == 0. ? odd : m > .5 ? step(1.5, v) : m < -.5 ? step(3.5, v) : c.y == 0. ? step(5.5, v) : 0.; vec2 d = q - c * .5; float R = v < 1.5 ? .235 : .185, l = length(d); return vec4(d / R, 0., on * smoothstep(R + w, R - w, l));
}
void main() {
  vec3 N = normalize(vN), alb = vec3(.5), em = vec3(0), L = vL; float metal = 0., ro = .5, ao = vA, sheen = 0.;
  // шум потрібен багатьом матеріалам, але рахуємо його в одному місці: кожен окремий виклик подовжував збірку шейдера
  vec2 a0 = L.xy * 9., a1 = a0, a2 = a0; if (vM == 0) { a0 = L.xy * 5. + L.z * 9.; a1 = L.zx * 3.1 + 7.; } else if (vM == 3) a0 = L.xy * vec2(3., 22.) + 3.; else if (vM == 6) { a0 = L.xz * 2.2; a1 = L.xz * 7.; a2 = L.xz * 31.; } else if (vM == 7) { a0 = L.xz * 60.; a1 = L.xz * 23.; } else if (vM == 14) a0 = L.xz * 14.;
  vec3 ns = vec3(vn(a0), vn(a1), vn(a2)); vec4 wd = texture(uWood, (vX.w > .5 ? vec2(L.y + L.z * .8, L.x) : vec2(L.x + L.z * .8, L.y)) * vec2(.42, .16)), tx = texture(uText, vX.xy + (vec2(L.x / max(vT.a, .01), -L.y) + .5) * vX.zw, -.35), cd = texture(uCards, vec3(L.x / 1.6 + .5, .5 - L.y / 2.3, vX.x));
  if (vM == 0) { alb = vec3(.93, .62, .235); metal = 1.; ro = .17 + .13 * ns.x * ns.y; }                                                      // латунь
  else if (vM == 1) { alb = uLacq.rgb; ro = .22; }                                                                                                                             // лак
  else if (vM == 2) { float w = wd.r; alb = vec3(.36, .135, .055) * (.35 + 1.25 * w * w) * (vT.a > 0. ? vT.rgb : vec3(1)); ro = .52 - .2 * w; }
  else if (vM == 3) { alb = vT.rgb; alb *= .90 + .14 * ns.x; ro = .42; em = vT.rgb * vX.y; }                                                 // фарбоване дерево
  else if (vM == 4) { alb = uRug.rgb; ro = .95; sheen = .5; }                                                                                                             // оксамит
  else if (vM == 5) { o = show(vT.rgb * vX.x * (.55 + .45 * sat(dot(N, normalize(uEye.xyz - vP)))) + textureLod(uEnv, reflect(normalize(vP - uEye.xyz), N), .6).rgb * .05); return; }
  else if (vM == 6) { float n = dot(ns, vec3(.6, .3, .1)), r = length(L.xz) / 2.9; alb = vec3(.80, .665, .47) * (.86 + .2 * n) * (1. - .28 * smoothstep(.80, 1., r)); ro = .58; ao *= 1. - .35 * smoothstep(.86, 1., r); }
  else if (vM == 7) { float n = (ns.x + ns.y) * .5; alb = vec3(.012, .150, .082) * (.72 + .56 * n); ro = .96; sheen = .5; float r = length(L.xz), w = fwidth(r); alb = mix(alb, vec3(.55, .40, .16), smoothstep(w, 0., abs(r - 2.72) - .018) * .7); }
  else if (vM == 8) { alb = pow(cd.rgb, vec3(2.9)) * vec3(.93, .915, .87); ro = .38; }
  else if (vM == 17) {                                                                                                                                                         // сорочка карти: рамка й сітка ромбів
    vec2 q = abs(L.xy), e = vec2(.8, 1.15) - q; float d = min(e.x, e.y), w = fwidth(d); vec2 g = vec2(L.x + L.y, L.x - L.y) * 5.; vec2 f = abs(fract(g) - .5); float l = smoothstep(.055, .02, .5 - max(f.x, f.y)), k = smoothstep(.17, .13, length(fract(g) - .5));
    vec3 red = vec3(.36, .012, .025), iv = vec3(.90, .86, .77); alb = mix(red, iv, max(l * .75, k) * step(.13, d)); alb = mix(alb, iv, smoothstep(w, -w, d - .075)); alb = mix(alb, iv, smoothstep(w, 0., abs(d - .125) - .008)); ro = .36; }
  else if (vM == 9) { alb = vec3(.86, .82, .72); }
  else if (vM == 10) { alb = vec3(.016, .017, .022); ro = .24 + .1 * ns.x; }
  else if (vM == 11) { alb = vec3(.02, .50, .16); ro = .24; em = vec3(.01, .26, .08); }
  else if (vM == 12) { alb = vec3(.115, .060, .040); ro = .9; em = vec3(1., .56, .24) * vX.x * (.05 + .13 * smoothstep(.2, .75, L.z)) ; }
  else if (vM == 13) { alb = vec3(.70, .585, .42) * (.93 + .1 * ns.x); ro = .5; em = alb * vX.y * .6; }
  else if (vM == 14) { float a = atan(L.z, L.x), r = length(L.xz), f = abs(fract(a * 6. / 6.2832) - .5) * 2., w = fwidth(f); alb = vT.rgb; float st = smoothstep(.42 + w, .42 - w, f) * step(.70, r); alb = mix(alb, vec3(.86, .82, .74), st); float rr = fwidth(r); alb = mix(alb, vec3(.86, .82, .74), smoothstep(rr, 0., abs(r - .63) - .022) * step(.05, L.y)); alb *= .92 + .12 * ns.x; ro = .42; }
  else if (vM == 15) { alb = vec3(.50, .012, .035); ro = .20; }
  else if (vM == 16) {                                                                                                                                                         // кубик
    vec3 q = L / .425, b = abs(q); float v; vec2 f; vec3 U, W; if (b.y > b.x && b.y > b.z) { v = q.y > 0. ? 1. : 6.; f = q.xz; U = vec3(1, 0, 0); W = vec3(0, 0, 1); } else if (b.x > b.z) { v = q.x > 0. ? 3. : 4.; f = q.zy; U = vec3(0, 0, 1); W = vec3(0, 1, 0); } else { v = q.z > 0. ? 2. : 5.; f = q.xy; U = vec3(1, 0, 0); W = vec3(0, 1, 0); }
    vec4 p = pip(f, v); alb = mix(vec3(.62, .012, .022), vec3(.93, .90, .84), p.a); ro = mix(.14, .30, p.a); vec3 dn = (U * p.x + W * p.y) * (.55 * p.a); vec3 g0 = dFdx(vP), g1 = dFdy(vP), l0 = dFdx(L), l1 = dFdy(L);
    float det = dot(l0, l0) * dot(l1, l1) - dot(l0, l1) * dot(l0, l1); if (p.a > 0. && det > 1e-14) { float a = dot(dn, l0), b2 = dot(dn, l1), c = dot(l0, l0), d = dot(l0, l1), e = dot(l1, l1); N = normalize(N - (g0 * (a * e - b2 * d) + g1 * (b2 * c - a * d)) / det); ao *= 1. - .35 * p.a * smoothstep(.4, 1., length(p.xy)); } }
  else if (vM == 18) { alb = vec3(.62, .60, .57); metal = 1.; ro = .22; }
  else if (vM == 19) {                                                                                                                                                         // білет, табличка: емаль і напис
    alb = vT.rgb; vec4 t = tx; vec3 tc = pow(t.rgb / max(t.a, .004), vec3(2.2)); if (vT.a < 1.9) { alb = tc * vT.rgb; em = alb * .30; ro = .34; envK = .30; } else { alb = mix(alb, tc, t.a); em = tc * t.a * .28; ro = .30; envK = .55; } }
  vec3 c = lit(vP, N, alb, metal, ro, ao, sheen) + em; o = show(c);
}`;
// ══ лице колеса: сектори, значки й латунні перегородки рахуються від кута, тож швидке колесо справді змазується, а не блимає ══
export const FACE_V = BLOCK + `in vec3 aP; uniform vec4 uAt; out vec3 vP; out vec2 vQ; void main() { vQ = aP.xy; vP = uAt.xyz + vec3(aP.xy, .135); gl_Position = uVP * vec4(vP, 1.); }`;
export const FACE_F = LIT + `
in vec3 vP; in vec2 vQ; out vec4 o; uniform sampler2D uText; uniform vec4 uTurn, uFld[5], uIco;   // uTurn: кут, змаз, сектор, що випав, наскільки притемнити решту
vec3 sector(float a, float r, out float rib, out float edge) {
  const float da = 6.2831853 / 30.; float s = a / da, i = mod(floor(s), 30.), f = fract(s); int k = int(mod(i, 5.) + .5); float x = (f - .5) * da * r, e = r * da * min(f, 1. - f), w = fwidth(r) * .8;
  vec3 c = uFld[k].rgb; c *= mix(.42, 1.06, smoothstep(.8, 2.75, r)); c *= 1. + .10 * (1. - 2. * f);
  vec2 q = vec2(x, 2.30 - r) / (k == 0 || k == 2 ? .46 : .43) + .5; int t = k == 1 ? 1 : k == 3 ? 2 : k == 4 ? 3 : 0;
  if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.) { vec4 T = textureGrad(uText, uIco.xy + (vec2(float(t), 0.) + q) * uIco.zw, vec2(uIco.z * w * 1.5, 0.), vec2(0., uIco.w * w * 1.5)); c = c * (1. - T.a) + pow(T.rgb, vec3(2.2)); }
  float hit = abs(i - uTurn.z) < .5 ? 1. : 0.; c *= mix(1., mix(.13, 1.25, hit), uTurn.w); rib = smoothstep(.021 + w, .021 - w, e); edge = e; return c;
}
void main() {
  float r = length(vQ), a = atan(vQ.x, vQ.y) - uTurn.x, rib = 0., e; if (r > 2.83 || r < .82) discard; vec3 c = vec3(0);
  a = mod(a, 6.2831853); if (uTurn.y < .004) c = sector(a, r, rib, e); else { float j = ign(gl_FragCoord.xy); for (int i = 0; i < 10; i++) { float q, e1; c += sector(mod(a - uTurn.y * ((float(i) + j) / 10. - .5), 6.2831853), r, q, e1); rib += q; } c *= .1; rib *= .1; e = .2; }
  float w = fwidth(r), ring = max(smoothstep(.016 + w, .016 - w, abs(r - 1.62)), max(smoothstep(.02 + w, .02 - w, abs(r - .875)), smoothstep(.02 + w, .02 - w, abs(r - 2.775)))); vec3 N = vec3(0, 0, 1); vec2 rd = vQ / r, td = vec2(rd.y, -rd.x); float da = 6.2831853 / 30., sd = fract(a / da) < .5 ? -1. : 1.;
  float br = max(rib, ring); if (uTurn.y < .004) N.xy += td * sd * (-1.) * (e < .021 ? e / .021 * .75 : -.38 * smoothstep(.075, .021, e)) * (1. - ring);
  vec3 br3 = vec3(.93, .62, .235) * mix(1., .35, uTurn.w); float ao = 1. - .45 * smoothstep(2.62, 2.83, r) - .35 * smoothstep(1.0, .82, r); c = mix(c, br3, br); envK = mix(.8, 1.1, br); o = show(lit(vP, normalize(N), c, br, mix(.24, .26, br), ao, 0.));
}`;
// ══ підлога: лакований паркет із віддзеркаленням і килим на помості ══
export const FLOOR_V = BLOCK + `in vec3 aP; uniform vec4 uAt; out vec3 vP; void main() { vP = vec3(aP.x * uAt.x, uAt.y, aP.y * uAt.x + uAt.z); gl_Position = uVP * vec4(vP, 1.); }`;
export const FLOOR_F = LIT + `
in vec3 vP; out vec4 o; uniform sampler2D uWood, uLight, uMir; uniform vec4 uAt;
float ln(float d, float h) { float w = fwidth(d) + .004; return smoothstep(h + w, h - w, abs(d)); }
void main() {
  vec2 q = vP.xz; float r = length(q); vec2 lm = vec2((uCol.w + clamp(q.x / 26. + .5, .01, .99)) * .25, (64. + clamp((q.y + 4.6) / 16., .01, .99) * 80.) / 144.); vec3 S = texture(uLight, lm).rgb; S *= S; float ao = 1.; vec3 N = vec3(0, 1, 0);
  for (int i = 0; i < 4; i++) { if (uBlob[i].w <= 0.) continue; float d = length(q - uBlob[i].xy) / uBlob[i].z; ao *= 1. - uBlob[i].w * exp(-d * d * 2.2); }
  vec3 E = uKeyC.rgb * (uKey.w * cone(vP) * shade(vP, N) * uKey.y), c;
  if (uAt.w > .5) {                                                 // килим: бордове поле, латунний візерунок «віял» по колах
    if (r > 6.505) discard; float a = atan(q.x, q.y), g = 0., n = vn(q * 44.) * .5 + vn(q * 19.) * .5; vec3 base = uRug.rgb;
    g = max(g, ln(r - 6.22, .035)); g = max(g, ln(r - 6.05, .012)); g = max(g, ln(r - 4.30, .022)); g = max(g, ln(r - 4.16, .010)); g = max(g, ln(r - 2.35, .022));
    float k = 6.2831853 / 36., f = (fract(a / k) - .5) * k; vec2 u = vec2(sin(f) * r, cos(f) * r - 4.42); float d = length(u); float fan = step(4.30, r) * step(r, 6.05); g = max(g, fan * ln(d - 1.36, .014)); base *= 1. + .55 * fan * step(d, 1.36) - .22 * fan * step(1.36, d);
    k = 6.2831853 / 24.; f = (fract(a / k) - .5) * k; u = vec2(sin(f) * r, cos(f) * r - 2.45); d = length(u); fan = step(2.35, r) * step(r, 4.16); g = max(g, fan * ln(d - 1.45, .013)); base *= 1. + .45 * fan * step(d, 1.45);
    c = mix(base, vec3(.50, .285, .085), g * .85) * (.74 + .5 * n); vec3 V = normalize(uEye.xyz - vP); c = c * (E + S * 1.5 * ao) + base * pow(1. - V.y, 3.) * (S + E * .5) * .5; o = show(c * (1. - .35 * smoothstep(6.3, 6.5, r))); return;
  }
  vec2 t = q * .155; float w = texture(uWood, t).r, w2 = texture(uWood, t, 5.).r; c = vec3(.235, .082, .034) * (.22 + 1.5 * w * w); vec3 V = normalize(uEye.xyz - vP);
  c *= E + S * 1.35 * ao; float fr = .045 + .60 * pow(1. - max(V.y, 0.), 4.); vec2 sc = gl_FragCoord.xy / uRes.xy; vec3 m = texture(uMir, sc + vec2((w2 - .5) * .010, (w - .55) * .022), 1.1).rgb; c += m * m * 2. * fr * (.55 + .6 * w) * mix(.4, 1., ao);
  c *= 1. - .75 * smoothstep(9., 14., abs(q.x)) ; o = show(c);
}`;
// ══ завіса: складки з Blender × колір сцени × світло ══
export const CURT_V = BLOCK + `in vec3 aP; out vec3 vP; void main() { vP = vec3(aP.x * 26., aP.y * 40. - .05, -4.6); gl_Position = uVP * vec4(vP, 1.); }`;
export const CURT_F = LIT + `
in vec3 vP; out vec4 o; uniform sampler2D uCurt, uLight;
void main() {
  float u = vP.x / 26. + .5; float f = texture(uCurt, vec2(u, 1. - (vP.y + .05) / 13.)).r; f *= f; vec2 lm = vec2((uCol.w + clamp(u, .01, .99)) * .25, (1. - clamp((vP.y + .05) / 13., .02, .985)) * 64. / 144.); vec3 S = texture(uLight, lm).rgb; S *= S;
  vec3 E = uKeyC.rgb * (uKey.w * cone(vP) * shade(vP, vec3(0, 0, 1)) * uKey.z); vec3 c = uCol.rgb * (pow(f, 1.15) * (E * 1.05 + S * 1.9)); c += uCol.rgb * uCol.rgb * pow(f, 3.) * (E + S) * 3.;
  c *= (1. - .8 * smoothstep(8., 13., abs(vP.x))) * mix(.35, 1., smoothstep(0., .5, vP.y)); o = show(c);
}`;
// ══ пінгвін: цілий, рухається лише всім тілом; вигин плавний по висоті, тож нічого не рветься ══
export const TOY_A = ['aP', 'aN', 'aUV'];
const TOY = `in vec3 aP; in vec3 aN; in vec2 aUV; uniform vec3 uB0, uB1; uniform vec4 uM[3], uBend;
vec3 pose(vec3 p, out vec3 n) { float y = max(p.y, 0.), s = uBend.z; n = aN; p.xz *= 1. + s * (.45 - .6 * abs(y - .35)); p.y *= 1. - s * .5; float a = uBend.x * y * y, c = cos(a), d = sin(a); p.xy = vec2(p.x * c + p.y * d, p.y * c - p.x * d); n.xy = vec2(n.x * c + n.y * d, n.y * c - n.x * d); a = uBend.y * y * y; c = cos(a); d = sin(a); p.zy = vec2(p.z * c + p.y * d, p.y * c - p.z * d); n.zy = vec2(n.z * c + n.y * d, n.y * c - n.z * d); return p; }
`;
export const TOY_V = BLOCK + TOY + `out vec3 vP, vN; out vec2 vUV; void main() { vec3 n, p = pose(uB0 + uB1 * aP, n); vP = vec3(dot(uM[0], vec4(p, 1.)), dot(uM[1], vec4(p, 1.)), dot(uM[2], vec4(p, 1.))); vN = vec3(dot(uM[0].xyz, n), dot(uM[1].xyz, n), dot(uM[2].xyz, n)); vUV = aUV; gl_Position = uVP * vec4(vP, 1.); }`;
export const TOYS_V = BLOCK + TOY + `void main() { vec3 n, p = pose(uB0 + uB1 * aP, n); gl_Position = uLVP * vec4(dot(uM[0], vec4(p, 1.)), dot(uM[1], vec4(p, 1.)), dot(uM[2], vec4(p, 1.)), 1.); }`;
export const TOY_F = LIT + `
in vec3 vP, vN; in vec2 vUV; out vec4 o; uniform sampler2D uSkin, uRel;
void main() {
  vec3 N = normalize(vN), a = pow(texture(uSkin, vUV).rgb, vec3(2.2)); vec2 q = vUV * .5, n = vec2(texture(uRel, q).r, texture(uRel, q + vec2(.5, 0.)).r) * 2. - 1.; float ro = clamp(texture(uRel, q + vec2(0., .5)).r, .16, .95), ao = texture(uRel, q + .5).r;
  vec3 q0 = dFdx(vP), q1 = dFdy(vP), A = cross(q1, N), B = cross(N, q0); vec2 s0 = dFdx(vUV), s1 = dFdy(vUV); vec3 T = A * s0.x + B * s1.x, U = A * s0.y + B * s1.y; float d = max(dot(T, T), dot(U, U)); if (d > 0.) N = normalize(N * sqrt(max(.04, 1. - dot(n, n))) + (T * n.x + U * n.y) * inversesqrt(d));
  o = show(lit(vP, N, a, 0., ro, ao, 0.));
}`;
// ══ сяйво лампочок (додається) й м'які тіні під білетами та фішками (віднімаються) ══
export const SPR_A = ['aV', 'aA', 'aB', 'aC'];
export const SPR_V = BLOCK + `in vec2 aV; in vec4 aA, aB, aC; out vec2 vQ; out vec4 vC; flat out vec4 vB; void main() { vQ = aV; vC = aC; vB = aB; if (aB.w > .5) { vec2 p = aA.xy + aV * (aB.xy + aB.z * 2.); vQ = aV * (aB.xy + aB.z * 2.); gl_Position = uVP * vec4(p, aA.z, 1.); } else { vec4 c = uVP * vec4(aA.xyz, 1.); c.xy += aV * aA.w * vec2(uVP[0][0], length(vec2(uVP[1][1], uVP[1][2]))); gl_Position = c; } }`;
export const SPR_F = `in vec2 vQ; in vec4 vC; flat in vec4 vB; out vec4 o; vec2 er(vec2 x) { vec2 s = sign(x), a = abs(x); x = 1. + (.278393 + (.230389 + .078108 * (a * a)) * a) * a; x *= x; return s - s / (x * x); }
void main() { if (vB.w > .5) { vec2 h = vB.xy, s = vec2(1.) / (vB.z * .8), q = er((vQ + h) * s) - er((vQ - h) * s); o = vec4(0., 0., 0., vC.a * .25 * q.x * q.y); return; } float d = dot(vQ, vQ); if (d > 1.) discard; float k = 1. - d; o = vec4(vC.rgb * (k * k * k * .35 + exp(-d * 26.) * .65) * vC.a, 0.); }`;
