/* ══════════════════════════════════════════════════════════════
   render/grass.js — трава, стерня, пшениця, бур'яни: справжня геометрія з карти трави ground.uGK (висота, густота, сухість, вид + тінь сусідніх купин).
     createGrass(ctx) → part
   Кожен пучок будує вершинний шейдер зі свого номера (gl_VertexID + клітинка 2 м) — у пам'яті лише список видимих клітинок, і жоден пучок на острові не повторюється.
   Далі від камери пучків менше, а листки ширші (не вужчі за піксель). Пучки зникають за рангом: рідший рівень — підмножина густішого, тож нічого не стрибає, лише поволі сідає в землю.
   Світло рахується у вершинах: сонце з карти тіней, тінь від вищих купин, гасіння вглиб трави, видимість неба, просвіт крізь листок. Колір біля кореня — колір землі під ним (картинка острова).
   Бур'яни (кропива під стінами, щавель, полин, папороть у лісі, осока біля води…) — ті самі клітинки, форми з build/herbs.js у текстурі; вид і місце обирає шейдер за картами землі.
   Стоячу пшеницю вдалині малює окрема поверхня (полог) на КОЖНОМУ рівні якості: поле не стає прозорим, коли трави мало.
   ══════════════════════════════════════════════════════════════ */
import { mat, solid, LITE } from './glsl.js'; import { grab } from './files.js';
import { groundOf, GROUND } from './terrain.js';
import { herbData } from '../build/herbs.js';
const T3 = window.THREE, { max, min, floor, ceil, sqrt, abs } = Math, u = v => ({ value: v });

/* рівні якості: R — дальність трави, м; n — множник густоти; h0 — до якої відстані бур'яни детальні, h1 — до якої взагалі є */
const LEVEL = { 3: { R: 90, n: 1.25, h0: 20, h1: 62 }, 2: { R: 75, n: 1, h0: 17, h1: 52 }, 1: { R: 45, n: .62, h0: 11, h1: 36 }, 0: { R: 30, n: .40, h0: 7, h1: 24 }, '-1': { R: 35, n: .19, h0: 0, h1: 22 }, '-2': { R: 26, n: .15, h0: 0, h1: 12 } };
const NT = 440, NH = 14;                                                 // пучків у клітинці 2 × 2 м біля камери (110 на м²); бур'янів-кандидатів у клітинці 4 × 4 м
/* кільця: [до якої відстані (частка дальності), вид листка]; вид: [листків, відрізків, клітинка] */
const KIND = [[8, 3, 2], [6, 2, 2], [5, 1, 4], [4, 1, 4]], RINGS = [[4.5, 0], [8, 0], [13, 1], [20, 1], [30, 2], [43, 2], [58, 3], [75, 3]];

const HEAD = GROUND + `
uniform vec4 uMan[12]; uniform int uManN; uniform float uKS; uniform vec4 uR;
uvec3 pcg(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 h3(uvec3 v) { return vec3(pcg(v)) * 2.3283064e-10; }
// бійці розсувають і притоптують: зсув точки P, що росте з кореня P0 (t — частка висоти)
vec3 press(vec3 P, vec3 P0, float H, float t) { for (int i = 0; i < uManN; i++) { vec2 m = P0.xz - uMan[i].xz; float l = length(m), c = 1. - l / uMan[i].w; if (c > 0. && abs(P0.y - uMan[i].y) < 1.3) { c = ss(0., .7, c); P.xz += m / (l + .03) * (c * H * .62 * t); P.y -= (P.y - P0.y) * c * .80; } } return P; }
`;
const OUTV = 'out vec3 vC; out float vG;';
const VS = `in vec2 aC; uniform ivec4 uN; ` + OUTV + `
void main() {
  int nb = uN.x, sg = uN.y, nv = sg * 2 + 1, v = gl_VertexID % nv, bi = (gl_VertexID / nv) % nb, t = gl_VertexID / (nv * nb); vec2 b = aC; if (uN.z > 2) { b += vec2(t & 1, (t >> 1) & 1) * 2.; t >>= 2; }
  gl_Position = vec4(0, 0, -3, 1); vC = vec3(0); vG = 1.;
  uvec3 key = uvec3(ivec2(b * .5 + .25), t); vec3 r = h3(key); vec2 p = b + 2. * fract(h3(uvec3(key.xy, 99991u)).xy + float(t) * vec2(.7548776662, .5698402910) + (r.xy - .5) * .06); float rank = (float(t) + .5) / float(${NT});
  ivec2 kc = ivec2((p + (r.yz - .5) * .36) * uKS); vec4 k = texelFetch(uGK, kc, 0); if (k.g < .02) return; float ka = k.a * 255. + .5; int ty = int(ka / 64.); float sh = (ka - .5 - float(ty) * 64.) / 63. * 1.25; vec2 rw = vec2(1, 0);
  if (ty == 1 || ty == 2) { int id = int(texelFetch(uGI, ivec2(p * .001 * vec2(textureSize(uGI, 0))), 0).r * 255. + .5); if (id > 0) { vec4 f = texelFetch(uGT, ivec2(id - 1, 0), 0); vec2 q = p - f.xy, l = vec2(f.z * q.x + f.w * q.y, f.z * q.y - f.w * q.x); l.y = (floor(l.y * 8.) + .5) * .125 + (r.y - .5) * .024; p = f.xy + vec2(f.z * l.x - f.w * l.y, f.w * l.x + f.z * l.y); rw = f.zw; } }   // стебла стоять у рядках сівалки
  float y = hgt(p); if (y < .04) return; vec3 e = vec3(p.x, y, p.y) - uEye; float D = length(e), d = D * uR.x * (1. + 1.7 * ss(.30, .75, -e.y / max(D, .01)) * ss(5., 14., D)), fade = 1. - ss(.70, 1., d / uR.y), keep = k.g * min(1., pow(5. / max(d, .1), 1.05)) * uR.z * fade; if (ty == 1) keep *= .72; if (ty == 2) keep *= mix(1., .45, ss(15., 24., d)); float s = sat((keep - rank) / (keep * .30 + .003)); if (s <= 0.) return;
  vec3 q = h3(key + uvec3(0, 0, (bi + 1) * 4099)); float a = (float(bi) + q.x) / float(nb) * 6.2832 + r.z * 6.2832, tt = float(v >> 1) / float(sg), side = v == nv - 1 ? 0. : float(v & 1) * 2. - 1.; vec2 dr = vec2(cos(a), sin(a));
  float Hc = k.r * 1.25, H = Hc, dry = k.b, px = D * uR.w, w = mix(.0020, .0038, q.x), lean = mix(.20, 1.05, q.z * q.z * .6 + q.y * .4), drop = .30, wp, ph = r.x; vec3 alb; vec2 ro = p + dr * (.008 + .036 * q.y);
#ifdef LITE
  w *= 1.9; ro += dr * .045 * q.y;                                         // телефон: пучків мало, тож кожен ширший і рихліший
#endif
  if (ty == 1) { H = .055 + .085 * q.y + .02 * r.x; Hc = .15; lean = (q.z - .3) * .45; drop = 0.; w = .0023; ro = p + rw * (float(bi) / float(nb) - .5) * .15 + (q.xy - .5) * .02; wp = 1.; alb = mix(vec3(.235, .175, .080), vec3(.430, .335, .175), q.x) * (.80 + .35 * tt); }
  else if (ty == 2) { float lg = ss(.44, .30, Hc); H = mix(H, .62, lg) * (.84 + .24 * q.y); Hc = .66; lean = mix(.10 + .16 * q.z, .95 + .35 * q.z, lg); drop = mix(.10, .78, lg); w = tt > .55 && tt < .99 ? .0054 : .0016; ro = p + (q.xy - .5) * .12; dr = normalize(dr * mix(.6, .35, lg) + uWind.xy * .5 + 1e-3); wp = 1.; alb = wheatCol(p) * mix(.82, 1.30, q.x * .6 + tt * .4); }
  else {
    // купина розвалюється назовні: листки хиляться туди, де трава нижча
    if (d < 26.) { vec2 g = vec2(texelFetch(uGK, kc + ivec2(1, 0), 0).r - texelFetch(uGK, kc - ivec2(1, 0), 0).r, texelFetch(uGK, kc + ivec2(0, 1), 0).r - texelFetch(uGK, kc - ivec2(0, 1), 0).r); dr = normalize(dr - g * 3.2 + 1e-4); lean += min(length(g) * .9, .35) * q.y; }
    H *= (.50 + .66 * q.y) * (.76 + .46 * r.x); bool st = bi == 0 && r.y < .46 && H > .09;
#ifdef CALM
    st = false; H *= .80; dry *= .7;                                       // телефон: без сухих колосків — світлі нитки мерехтять на малому екрані
#endif
    float old = step(.80, q.z);
    if (st) { H = H * 1.35 + .13; lean *= .45; drop = .45; w = tt > .5 && tt < .99 && sg > 1 ? .0046 : .0011; dry = min(dry * .5 + .62, 1.); } else if (q.y > .90) { lean = 1.15; drop = .74; dry = dry * .6 + .4; }      // колосок; зігнута стара стеблина
    wp = 1. - .45 * tt * tt; alb = grassCol(sat(dry + (r.y - .5) * .42 + (q.y - .5) * .22 + old * .30), q.x); alb = mix(alb, alb * vec3(1.32, 1.22, 1.08) + vec3(.018, .014, .005), tt * tt * .6); }
  H *= sqrt(s) * (.55 + .45 * fade);
  // листок — дуга: корінь, опора, кінчик
  vec3 P0 = vec3(ro.x, y - .012, ro.y), D3 = vec3(dr.x, 0, dr.y), P1 = P0 + vec3(0, H * .64, 0) + D3 * (H * lean * .14), P2 = P0 + vec3(0, H * (1. - drop * lean), 0) + D3 * (H * lean * .78), P = mix(mix(P0, P1, tt), mix(P1, P2, tt), tt), T = normalize(mix(P1 - P0, P2 - P1, tt) + vec3(0, 1e-4, 0));
  P += sway(P0, H * .10 * tt * tt * (1. - .75 * ss(10., 34., d)), ph); if (d < 26. && uManN > 0) P = press(P, P0, H, tt);
  vec3 V = -e / max(D, .01), sv = vec3(-dr.y, 0, dr.x), cs = cross(T, V); cs /= max(length(cs), .02); if (dot(cs, sv) < 0.) cs = -cs; sv = normalize(mix(sv, cs, mix(.42, 1., ss(3., 12., d))) + 1e-5); w = max(w, px * mix(.50, .62, ss(8., 40., d))) * wp * (sg == 1 ? 1.45 : 1.); P += sv * (side * w * mix(.72, 1., min(tt * 4., 1.)));
  // світло: вниз у траву сонце гасне (шар стебел), вища купина поруч затіняє все, що нижче її тіні
  float zc = max(P.y - y, 0.), open = exp((min(zc / max(Hc * 1.08, .05), 1.) - 1.) * (ty == 1 ? .8 : .40 + 1.15 * k.g)); vec3 N = normalize(cross(sv, T)); if (N.y < 0.) N = -N; float dn = dot(N, uSunDir), vn = dot(N, V), flat1 = ss(9., 30., d); vec3 up = normalize(vec3(N.x * .35, 1., N.z * .35)); float sun = sunV(P + vec3(0, .10, 0)) * mix(.42, 1., ss(sh - .12, sh + .05, zc));
  float same = dn * vn > 0. ? 1. : 0., sv1 = dot(V, uSunDir), lam = mix(.22 + .56 * abs(dn) * mix(.80, 1.12, same), .60, flat1 * .7) * (1. + .30 * sq(sat(sv1))), back = pow(sat(-sv1), 3.) * .60; vec3 tr = ty == 0 ? vec3(1.04, 1.10, .74) : vec3(1.08, .98, .72);
  vec3 S = uSunCol * sun * open * (lam * mix(tr, vec3(1), mix(same, 1., flat1 * .7)) + back * tr), A = ambO(P, up).rgb * mix(.34, 1., sqrt(open)); vec4 gn = textureLod(uGE, p * .001, 0.); S *= clamp(.42 + 1.09 * dot(vec3(gn.z, sqrt(max(1. - dot(gn.zw, gn.zw), .05)), gn.w), uSunDir), .55, 1.5);   // схил до сонця: стебла освітлені краще, ніж на рівному
  vec3 rc = textureLod(uGF, p * .001, 0.).rgb; alb = mix(rc * rc, alb, ss(-.10, ty == 1 ? .25 : .40, tt)); alb *= 1. + side * .10 * (1. - flat1);
#ifdef LITE
  alb = mix(alb, rc * rc, CK(0., .45)); S *= CK(1.85, 1.7); A *= 1.35;                                                    // рідкі стебла не затіняють одне одного
#endif
  vec3 c = alb * (S + A + flash(P, up)); vG = lum(S) / (lum(S) + lum(A) + 1e-4); float fa = fogAmt(P); vC = mix(c, fogCol(-V), fa); vG = mix(vG, 1., fa);
  gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.)); }`;
const FS = `in vec3 vC; in float vG; layout(location = 0) out vec4 o; void main() { gSun = vG; o = outc(vC); }`;

// бур'яни поруч: папороть бере форму листочків із картинки (клітинка fern атласа leaf_c), решта — суцільні трикутники
const HFS = `in vec3 vC, vU; in float vG; uniform sampler2D uHL; layout(location = 0) out vec4 o; void main() { vec4 t = texture(uHL, vU.xy); gSun = vG; if (vU.z < .5) { o = outc(vC); o.a = 1.; return; } vec2 q = vec2(abs(vU.x - .5) * 2.17, 1. - vU.y); float e = min(1., .30 + 2.4 * q.y) * pow(max(1. - q.y, 0.), .75) * 1.12, x = q.x / max(e, .02), z = q.y * 19. - q.x * 2.1 + (vU.x < .5 ? .5 : 0.), f = abs(fract(z) - .5) * 2., w = q.y < .09 ? 0. : .90 * pow(max(1. - x * x, 0.), .55) * (.70 + .30 * cos(q.x * 74.)), fz = max(fwidth(z) * 2., .04), a = max(sat((w - f) / fz + .5) * step(.03, w), sat((.030 - q.x) / max(fwidth(q.x), .004) + .5)); if (a < .02) discard; o = outc(vC * mix(vec3(.070, .096, .026), srgb(t.rgb) * 1.1, .35) * (1.12 - .42 * f * f)); o.a = a; }`;

/* бур'яни. uHN: вершин на рослину, рядок рівня, —; uHR: від якої й до якої відстані малює цей рівень, частка кандидатів */
const HVS = `in vec2 aC; uniform sampler2D uHT; uniform ivec4 uHN; uniform vec4 uHR; ` + OUTV + `
#ifdef TEXED
out vec3 vU;
#endif
#define PICK(k_, w_) { float w = w_; if (id < 0 && u < w) id = k_; u -= max(w, 0.); }
void main() {
  int v = gl_VertexID % uHN.x, t = gl_VertexID / uHN.x, id = -1; vec2 wn = vec2(0); gl_Position = vec4(0, 0, -3, 1); vC = vec3(0); vG = 1.; uvec3 key = uvec3(ivec2(aC * .25 + .25), t + 7001);
  vec3 r = h3(key), q = h3(key + uvec3(0, 0, 513)); vec2 p = aC + 4. * fract(h3(uvec3(key.xy, 31337u)).xy + float(t) * vec2(.7548776662, .5698402910)), uv = p * .001; float y = hgt(p), d = distance(vec3(p.x, y, p.y), uEye) * uR.x; if (y < -.22 || d < uHR.x || d > uHR.y || dot(p - uEye.xz, p - uEye.xz) < .36 || r.y > uHR.z * mix(1., .55, ss(16., 46., d))) return;
  vec4 C = textureLod(uGC, uv, 0.); float wd = textureLod(uGD, vec3(uv, 1), 0.).w;
  if (wd < 2.4 && wd > -.05) { const float h = .0004; vec2 g = vec2(textureLod(uGD, vec3(uv + vec2(h, 0), 1), 0.).w - textureLod(uGD, vec3(uv - vec2(h, 0), 1), 0.).w, textureLod(uGD, vec3(uv + vec2(0, h), 1), 0.).w - textureLod(uGD, vec3(uv - vec2(0, h), 1), 0.).w); float l = length(g); if (l > .1) wn = g / l; if (l > .1 && C.x < .45 && q.y < .80) { p -= wn * (wd - mix(.22, .74, q.x * q.x)); uv = p * .001; y = hgt(p); wd = textureLod(uGD, vec3(uv, 1), 0.).w; } }   // найбільше бур'янів — під самими стінами й парканами
  if (C.z > .22 && y < 1.4 && y > -.7 && q.y < .90) { vec3 hn = hgtN(p); vec2 g = -hn.xz / max(hn.y, .2); float l = length(g); if (l > .06) { p += g / l * clamp((mix(-.17, .46, q.x * q.x) - y) / l, -2.2, 2.2); uv = p * .001; y = hgt(p); C = textureLod(uGC, uv, 0.); } }   // осока й очерет туляться до самої води
  vec4 k = texelFetch(uGK, ivec2(p * uKS), 0), A = textureLod(uGD, vec3(uv, 0), 0.), B = textureLod(uGD, vec3(uv, 1), 0.); float ka = k.a * 255. + .5; int ty = int(ka / 64.); float sh = (ka - .5 - float(ty) * 64.) / 63. * 1.25, rd = min(A.x + .1, min(A.y + .9, A.z + .2));
  if (wd < .07 || B.x < .06 || rd < 0. || ty == 2 || A.w < .5) return; vec4 f = textureLod(uGN, p * .0231 + .17, 1.) - .5, g = textureLod(uGN, p * .0177 + .59, 1.) - .5; float u = r.x, w1 = ss(1.05, .45, wd) * ss(.15, .6, rd), fo = ss(.42, .75, C.x), lu = ss(.22, .6, C.z), me = k.g * (1. - fo) * (1. - ss(.35, .8, C.y) * .8), fe = B.z < 3. ? ss(2.2, 1.0, abs(B.z - .5)) : 0.;
  if (ty == 1) { PICK(10, .16) PICK(1, .02) }
  else {
    PICK(9, .90 * lu * ss(.46, .10, y) * ss(-.05, .07, g.y))  PICK(8, .86 * lu * ss(1.25, .40, y) * ss(-.20, .02, f.x))
    if (y < .05) id = id < 0 ? 99 : id;
    PICK(0, w1 * .86 * ss(-.08, .12, f.y))  PICK(1, w1 * .42 * ss(-.06, .16, g.x))  PICK(6, w1 * .40 * ss(.0, .18, g.w))  PICK(11, w1 * .16)  PICK(4, w1 * .16)
    PICK(1, fe * .30 * ss(-.05, .18, g.x))  PICK(4, fe * .30 * ss(-.02, .18, g.y))  PICK(5, fe * .18)  PICK(11, fe * .10)
    PICK(10, ss(1.9, .7, rd) * .40)  PICK(7, fo * .84 * ss(-.03, .13, f.w))  PICK(10, fo * .10)
    PICK(2, me * .30 * ss(.05, .22, f.w))  PICK(3, me * .34 * ss(.03, .20, g.x))  PICK(4, me * .36 * ss(.11, .25, g.y))  PICK(5, me * .14 * ss(.05, .20, g.w))  PICK(10, me * .14)  PICK(11, me * .04)  PICK(1, me * .02) }
  float fr = ss(14., 38., d); if (id < 0 || id > 90 || ((id == 1 || id == 2 || id == 5 || id == 11) && r.y > uHR.z * mix(1., .32, fr))) return;
  int row = uHN.y + id * 4; vec4 a = texelFetch(uHT, ivec2(v, row), 0), b = texelFetch(uHT, ivec2(v, row + 1), 0), c4 = texelFetch(uHT, ivec2(v, row + 2), 0), d4 = texelFetch(uHT, ivec2(v, row + 3), 0);
  float an = r.z * 6.2832, s = mix(.72, 1.12, q.z) * (1. - ss(.72, 1., d / uHR.w)) * mix(.35, 1., ss(.60, 1.30, distance(p, uEye.xz)));   // просто під ногами бур'ян нижчає: грубих трикутників біля самих очей не видно
  if (id == 10) s *= 1.15; if (ty == 1) s *= .6; vec3 P0 = vec3(p.x, y - .015, p.y), P = P0 + rotY(a.xyz * s, an), V = normalize(uEye - P), N; float D = distance(P, uEye), px = D * uR.w; if (id == 10) P.y += hgt(P.xz) - y;
  if (b.w > .5) { vec3 T = rotY(c4.xyz, an), sv = cross(T, V); sv /= max(length(sv), .05); P += sv * (sign(b.x) * max(abs(b.x) * s, px * .42)); N = normalize(V + vec3(0, .5, 0)); } else { vec3 o = rotY(b.xyz * s, an); float l = length(o); if (l > 1e-4) o *= max(1., px * .55 / l); P += o; N = rotY(c4.xyz, an); }
  float zc = max(P.y - y, 0.); P += sway(P0, s * .075 * a.w * (1. - .75 * ss(10., 34., d)), r.x); if (d < 26. && uManN > 0) P = press(P, P0, .6 * s, sat(zc)); P.xz += wn * max(.17 + .05 * fract(a.y * 7.) - wd - dot(P.xz - p, wn), 0.);   // листя не проходить крізь стіну, паркан чи розчинену стулку — лягає вздовж них
 
  float dn = dot(N, uSunDir), vn = dot(N, V), same = dn * vn > 0. ? 1. : 0., bk = pow(sat(-dot(V, uSunDir)), 3.) * .55 * c4.w, sun = sunV(P + vec3(0, .10, 0)) * mix(.55, 1., ss(sh - .09, sh + .05, zc)); vec3 tr = vec3(1.02, 1.10, .62), up = normalize(vec3(N.x, abs(N.y) + .35, N.z));
#ifdef TEXED
  vU = vec3(0); if (c4.w > 1.5) { c4.w -= 2.; vU = vec3(d4.rg, 1.); d4.rgb = mix(vec3(.74, .80, .78), vec3(1.30, 1.02, .66), d4.b); }
#endif
  d4.w = mix(d4.w, 1., fr * .6); d4.rgb = mix(d4.rgb, vec3(.150, .130, .070), b.w > .5 ? fr * .6 : fr * .15); vec3 S = uSunCol * sun * mix(.45, 1., d4.w) * (b.w > .5 ? vec3(.52) : mix(tr * c4.w * .8, vec3(1.), same) * (.14 + .80 * abs(dn)) + bk * tr), A2 = ambO(P, up).rgb * (b.w > .5 ? d4.w : mix(.35, 1.15, d4.w)), alb = d4.rgb * mix(.78, 1.16, q.x); alb = mix(alb, alb * vec3(1.40, 1.14, .92) + vec3(.012, .008, .002), sat(k.b * .55 - .05) * c4.w);
  vec3 c = alb * (S + A2 + flash(P, up)); vG = lum(S) / (lum(S) + lum(A2) + 1e-4); float fa = fogAmt(P); vC = mix(c, fogCol(-V), fa); vG = mix(vG, 1., fa); gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.)); }`;

/* полог пшениці: смуга вздовж рядків поля шматками по 4 м, з боками до землі; поруч сідає вниз — там стоять справжні стебла. Край нерівний (wedge), є полеглі плями (lodge).
   position: x — уздовж 0…1 (−1 і 2 — низ торця), y — 0 низ, 1 верх, z — упоперек −1…1; aC: середина й поворот; aW: ширина, торці (1 — початок, 2 — кінець) */
const WVS = `in vec3 position; in vec4 aC; in vec2 aW; uniform vec4 uR, uMan[12]; uniform int uManN; out vec3 vP; out vec4 vW; out vec2 vL;
void main() { float x = clamp(position.x, 0., 1.), top = position.y; if (position.x < -.5) top = mod(aW.y, 2.) > .5 ? 0. : 1.; else if (position.x > 1.5) top = aW.y > 1.5 ? 0. : 1.; top *= position.y; vec2 l = vec2((x - .5) * 4., position.z * aW.x * .5), p = aC.xy + vec2(aC.z * l.x - aC.w * l.y, aC.w * l.x + aC.z * l.y);
  float e = clamp(wedge(p), -1.2, 1.7), z3 = position.z * position.z * position.z, ex = 0.; if (mod(aW.y, 2.) > .5) ex += pow(1. - x, 3.); if (aW.y > 1.5) ex -= x * x * x; l -= vec2(-ex * e, z3 * min(e, aW.x * .42)); p = aC.xy + vec2(aC.z * l.x - aC.w * l.y, aC.w * l.x + aC.z * l.y);
  vec4 n = textureLod(uGN, p * .11, 2.) - .5; float d0 = distance(vec3(p.x, hgt(p), p.y), uEye) * uR.x; if (position.y > .5) p += n.xy * .30;
  vec3 P = vec3(p.x, hgt(p), p.y); float d = d0, lg = lodge(p), k = mix(-.25, .93, ss(8., 20., d)), h = (.56 + .22 * n.y + .14 * n.z) * (1. - .66 * lg) * top; P.y += h * k - (1. - top) * .06; for (int i = 0; i < uManN; i++) { float c = 1. - distance(p, uMan[i].xz) / 1.35; if (c > 0. && abs(P.y - uMan[i].y) < 1.4) P.y -= h * max(k, 0.) * .92 * ss(0., .45, c); }   // боєць прим'яв пшеницю: лежачого видно й здалеку
  vP = P; vW = vec4(h, k, d, lg); vL = vec2(aC.z * p.x + aC.w * p.y, aC.z * p.y - aC.w * p.x); gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.)); }`;
const WFS = `in vec3 vP; in vec4 vW; in vec2 vL; layout(location = 0) out vec4 o; void main() { vec2 p = vP.xz; float ft = max(length(dFdx(p)), length(dFdy(p))), f = ss(.05, .012, ft), f2 = ss(.30, .06, ft), n = vnoise(p * 34.) * .5 + vnoise(p * 71. + 9.) * .5, sr = vnoise(vL * vec2(.9, 7.6)) * .6 + vnoise(vL * vec2(2.6, 19.)) * .4, m = vnoise(vL * vec2(.22, 1.1) + 7.); vec4 E = textureLod(uGE, p * .001, 0.); vec3 Ng = normalize(vec3(E.z, .95, E.w));
  vec3 N = normalize(Ng + vec3(n - .5, 0., vnoise(p * 37. + 40.) - .5) * f * .9 + vec3(sr - .5, 0., m - .5) * f2 * .55); float side = ss(.40, .04, vW.x) * (1. - vW.w), st = vnoise(vec2(vL.x + vL.y * .7, 3.) * 13.) * .6 + vnoise(vec2(vL.x - vL.y * .6, 9.) * 5.) * .4; vec3 a = wheatCol(p) * mix(.80, 1.05, mix(.5, n, f)) * (.80 + .34 * m) * mix(1., .74 + .52 * sr, max(f2, .35)) * mix(vec3(1), vec3(1.08, 1.03, .94), vW.w); a *= mix(1., .52, side) * mix(1., .70 + .5 * n, f) * mix(1., .62 + .76 * st, ss(.42, .30, vW.x) * f2 * (1. - vW.w));
  vec3 V = normalize(cameraPosition - vP); float s = sunAt(vP + vec3(0, .12, 0), Ng); vec4 q = ambO(vP, N); float nd = dot(N, uSunDir); vec3 S = uSunCol * s * (mix(max(nd, 0.) * .92, .50, side) + .55 * pow(sat(dot(-V, uSunDir)), 3.)); vec3 c = a * (S + q.rgb * mix(1., .75, side) + flash(vP, N)); gSun = lum(S) / (lum(S) + lum(q.rgb) + 1e-4); o = outc(fog(c, vP)); }`;

export const looks = E => { E.mat({ vs: VS, fs: FS, vsHead: HEAD, vlight: true }); if (!E.lite) E.mat({ vs: HVS, fs: HFS, vsHead: HEAD, vlight: true, defines: { TEXED: 1 } }); E.mat({ vs: HVS, fs: FS, vsHead: HEAD, vlight: true }); E.mat({ vs: WVS, fs: WFS, vsHead: GROUND, fsHead: GROUND }); };   // шейдери наперед (early.js)
export async function createGrass(ctx) {
  const { R, W, phone } = ctx, gd = await groundOf(ctx), cell = gd.cell, group = new T3.Group(); group.name = 'grass';
  const man = Array.from({ length: 12 }, () => new T3.Vector4(0, -99, 0, .5)), R4 = new T3.Vector4(1, 75, 1, .001), com = { ...gd.u, uR: u(R4), uMan: u(man), uManN: u(0), uKS: u(gd.size / 1000) }, uManN = com.uManN;
  // індекси листка: 2·відрізків + 1 вершина
  const kinds = (phone ? [[5, 2, 2], [4, 2, 2], [4, 1, 4], [3, 1, 4]] : KIND).map(([nb, sg, cs]) => { const nv = sg * 2 + 1, nt = NT * (cs === 4 ? 4 : 1), one = []; for (let i = 0; i < sg; i++) { const a = i * 2; if (i < sg - 1) one.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else one.push(a, a + 1, a + 2); } const cap = cs === 4 ? ceil(nt * .30) : nt, I = new Uint32Array(cap * nb * one.length); let k = 0; for (let t = 0; t < cap * nb; t++) for (const i of one) I[k++] = t * nv + i; return { nb, sg, cs, nt, cap, per: nb * one.length, index: new T3.BufferAttribute(I, 1), mat: mat({ vs: VS, fs: FS, vsHead: HEAD, vlight: true, side: T3.DoubleSide, uniforms: { ...com, uN: u(new T3.Vector4(nb, sg, cs, 0)) } }) }; });
  const mk = (cap, index, m, name, order) => { const b = new T3.InstancedBufferAttribute(new Float32Array(cap * 2), 2); b.setUsage(T3.DynamicDrawUsage); const g = new T3.InstancedBufferGeometry(); g.setAttribute('aC', b); if (index) g.setIndex(index); g.instanceCount = 0; const o = new T3.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.visible = false; o.name = name; o.renderOrder = order; group.add(o); return { b, g, o, a: b.array, cap, n: 0, u: { start: 0, count: 0 } }; };
  const rings = RINGS.map(([r, k], i) => { const q = mk(kinds[k].cs === 2 ? 320 : 1500, kinds[k].index, kinds[k].mat, 'grass' + i, 50 + i * .1); q.r = r / 75; q.k = kinds[k]; return q; });
  // бур'яни: форми в текстурі, два рівні деталей
  const HD = herbData(), HT = new T3.DataTexture(HD.data, HD.w, HD.h, T3.RGBAFormat, T3.FloatType); HT.minFilter = HT.magFilter = T3.NearestFilter; HT.generateMipmaps = false; HT.needsUpdate = true; const nh = phone ? 7 : NH;
  const HL = phone ? null : await (async () => { try { const b = await createImageBitmap(await grab(ctx.base + 'tex/leaf_c.webp' + (ctx.ver || '')), 512, 640, 128, 384, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = new T3.Texture(b); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = T3.NoColorSpace; t.minFilter = T3.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; R.initTexture(t); return t; } catch (e) { console.warn('нема листя для папороті', e.message); return solid(80, 96, 40); } })();
  const herbs = [0, 1].map(l => { const hr = new T3.Vector4(0, 50, 1, 50), tx = HL && !l, q = mk(l ? 640 : 150, null, mat({ vs: HVS, fs: tx ? HFS : FS, vsHead: HEAD, vlight: true, side: T3.DoubleSide, a2c: tx, defines: tx ? { TEXED: 1 } : {}, uniforms: { ...com, uHL: u(HL), uHT: u(HT), uHN: u(new T3.Vector4(HD.HV[l], l * HD.S * 4, 0, 0)), uHR: u(hr) } }), 'herb' + l, 49 + l * .5), n = HD.HV[l] * nh; q.g.setAttribute('position', new T3.BufferAttribute(new Uint8Array(n * 3), 3)); q.g.setDrawRange(0, n); q.hr = hr; return q; });
  // полог пшениці: шматки по 4 м, два рівні деталей
  const wm = mat({ vs: WVS, fs: WFS, vsHead: GROUND, fsHead: GROUND, side: T3.DoubleSide, uniforms: com }), grid = (nx, nz) => { const X = [-1, ...Array.from({ length: nx + 1 }, (_, i) => i / nx), 2], Z = [[-1, 0], ...Array.from({ length: nz + 1 }, (_, i) => [i / nz * 2 - 1, 1]), [1, 0]], P = new Float32Array(X.length * Z.length * 3), I = []; let k = 0; for (const [z, y] of Z) for (const x of X) { P[k++] = x; P[k++] = y; P[k++] = z; } const n = X.length; for (let j = 0; j + 1 < Z.length; j++) for (let i = 0; i + 1 < n; i++) { const a = j * n + i; I.push(a, a + n + 1, a + 1, a, a + n, a + n + 1); } return [new T3.BufferAttribute(P, 3), new T3.BufferAttribute(new Uint16Array(I), 1)]; };
  const WT = []; for (const q of gd.strips) for (let i = 0; i < q.n; i++) { const l = (i - (q.n - 1) / 2) * 4, x = q.x + q.c * l, z = q.z + q.s * l; WT.push([x, z, q.c, q.s, q.w, (i === 0 ? 1 : 0) + (i === q.n - 1 ? 2 : 0), W.hAt(x, z)]); }
  const wheat = [[8, 10], [4, 5]].map(([nx, nz], i) => { const [P, I] = grid(nx, nz), n = max(1, WT.length), ib = new T3.InstancedInterleavedBuffer(new Float32Array(n * 6), 6), g = new T3.InstancedBufferGeometry(); ib.setUsage(T3.DynamicDrawUsage); g.setAttribute('position', P); g.setIndex(I); g.setAttribute('aC', new T3.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute('aW', new T3.InterleavedBufferAttribute(ib, 2, 4)); g.instanceCount = 0; const o = new T3.Mesh(g, wm); o.frustumCulled = o.matrixAutoUpdate = o.visible = false; o.name = 'wheat' + i; o.renderOrder = 41 + i * .1; group.add(o); return { b: ib, g, o, a: ib.array, n: 0, u: { start: 0, count: 0 } }; });
  // блоки 16 м: чи є тут узагалі трава, межі висот
  const BN = 63, bg = new Uint8Array(BN * BN), b0 = new Float32Array(BN * BN), b1 = new Float32Array(BN * BN); for (let j = 0; j < BN; j++) for (let i = 0; i < BN; i++) { let g = 0, a = 1e9, b = -1e9; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const X = i * 4 + x, Z = j * 4 + y; if (X < 250 && Z < 250) g = max(g, cell[(Z * 250 + X) * 4]); } for (let y = 0; y <= 8; y++) for (let x = 0; x <= 8; x++) { const h = W.hAt(i * 16 + x * 2, j * 16 + y * 2); a = min(a, h); b = max(b, h); } bg[j * BN + i] = g; b0[j * BN + i] = a - .1; b1[j * BN + i] = b + 1.2; }
  /* коробка для відсікання лежить у bx, а не в параметрах: сотня викликів на кадр по шість десяткових чисел — це 7 КБ сміття щокадру */
  let P = null; const bx = new Float64Array(6), cull = () => { const x0 = bx[0], y0 = bx[1], z0 = bx[2], x1 = bx[3], y1 = bx[4], z1 = bx[5]; let ins = 1; for (let k = 0; k < 6; k++) { const q = P[k], n = q.normal, w = q.constant; if (n.x * (n.x > 0 ? x1 : x0) + n.y * (n.y > 0 ? y1 : y0) + n.z * (n.z > 0 ? z1 : z0) + w < 0) return -1; if (n.x * (n.x > 0 ? x0 : x1) + n.y * (n.y > 0 ? y0 : y1) + n.z * (n.z > 0 ? z0 : z1) + w < 0) ins = 0; } return ins; };
  const add = (o, x, z) => { if (o.n < o.cap) { o.a[o.n * 2] = x; o.a[o.n++ * 2 + 1] = z; } };
  let hot = 60;                                                            // перші кадри (stage.warm) сітки «видимі» навіть порожні: three одразу відправляє буфери, посеред бою нічого не створюється
  const flush = (q, k = 2) => { q.g.instanceCount = q.n; q.o.visible = q.n > 0 || hot > 0; if (!q.n) return; q.u.count = q.n * k; const b = q.b; b.updateRanges[0] = q.u; b.needsUpdate = true; }, near = new Float32Array(12);
  return { name: 'grass', order: 50, group, cast: null, near: null,
    update(V, view) {
      // крізь приціл смугу трави видно пологіше й у zoom разів довшою — стебел на метр треба менше, інакше 4,5 млн трикутників (dn)
      if (view.pass) return; if (hot) hot--; P = view.planes; const L = LEVEL[view.level < 0 && LITE.calm ? -2 : view.level] || LEVEL[2], zoom = min(816 / view.pxPerRad, 1), ex = view.x, ey = view.y, ez = view.z, far = L.R / zoom, dn = L.n * min(1, Math.pow(zoom / .6, .8)); for (let i = 0; i < rings.length; i++) { const q = rings[i]; q.n = 0; q.f = q.r * L.R; } R4.set(zoom, L.R, dn, 1 / view.pxPerRad);
      const h0 = herbs[0], h1 = herbs[1]; h0.n = h1.n = 0; h0.hr.set(0, L.h0, 1, L.h1); h1.hr.set(L.h0, L.h1, view.level < 1 ? .6 : 1, L.h1);
      // найближчі бійці притоптують траву
      let m = 0; if (V.rows && !view.map) for (let i = 0, n = V.n || 0; i < n; i++) { const o = i * 20, x = V.rows[o], y = V.rows[o + 1], z = V.rows[o + 2], dx = x - ex, dz = z - ez, d = dx * dx + dz * dz; if (d > 8100) continue; let k = m < 12 ? m++ : -1; if (k < 0) { let w = 0; for (let j = 1; j < 12; j++) if (near[j] > near[w]) w = j; if (near[w] > d) k = w; else continue; } near[k] = d; man[k].set(x, y, z, .62); } if (V.mode === 'eyes' && m < 12) man[m++].set(ex, ey - 1.4 > W.hAt(ex, ez) - .5 ? W.hAt(ex, ez) : -99, ez, .55); uManN.value = m;
      if (!view.map) { const i0 = max(0, floor((ex - far) / 16)), i1 = min(BN - 1, floor((ex + far) / 16)), j0 = max(0, floor((ez - far) / 16)), j1 = min(BN - 1, floor((ez + far) / 16));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * BN + i; if (bg[k] < 8) continue; const x = i * 16, z = j * 16, dx = max(x - ex, 0, ex - x - 16), dz = max(z - ez, 0, ez - z - 16), dy = max(b0[k] - ey, 0, ey - b1[k]); if (dx * dx + dy * dy + dz * dz > far * far) continue; bx[0] = x - 2.4; bx[1] = b0[k]; bx[2] = z - 2.4; bx[3] = x + 18.4; bx[4] = b1[k]; bx[5] = z + 18.4; const c = cull(); if (c < 0) continue;
          for (let q = 0; q < 16; q++) { const X = i * 4 + (q & 3), Z = j * 4 + (q >> 2); if (X > 249 || Z > 249) continue; if (cell[(Z * 250 + X) * 4] < 8) continue; const wx = X * 4, wz = Z * 4; if (!c) { bx[0] = wx - 2.4; bx[2] = wz - 2.4; bx[3] = wx + 6.4; bx[5] = wz + 6.4; if (cull() < 0) continue; } const ax = max(wx - ex, 0, ex - wx - 4), az = max(wz - ez, 0, ez - wz - 4), d = sqrt(ax * ax + az * az + dy * dy) * zoom; if (d > L.R) continue;
            if (d < L.h1) { if (d < L.h0) add(h0, wx, wz); if (d + 6 > L.h0) add(h1, wx, wz); }
            if (d < rings[3].f) for (let h = 0; h < 4; h++) { const hx = wx + (h & 1) * 2, hz = wz + (h >> 1) * 2; if (!c) { bx[0] = hx; bx[2] = hz; bx[3] = hx + 2; bx[5] = hz + 2; if (cull() < 0) continue; } const qx = max(hx - ex, 0, ex - hx - 2), qz = max(hz - ez, 0, ez - hz - 2), e = sqrt(qx * qx + qz * qz + dy * dy) * zoom; let r = 0; while (r < 3 && e >= rings[r].f) r++; add(rings[r], hx, hz); }
            else { if (!c) { bx[0] = wx; bx[2] = wz; bx[3] = wx + 4; bx[5] = wz + 4; if (cull() < 0) continue; } let r = 4; while (r < 7 && d >= rings[r].f) r++; add(rings[r], wx, wz); } } } }
      let start = 0; for (let i = 0; i < rings.length; i++) { const q = rings[i], s = start, k = q.k, top = min(1, Math.pow(5 / max(s, .1), 1.05)) * dn, n = min(k.cap, ceil(k.nt * min(top, 1) * 1.002)); q.g.drawRange.count = n * k.per; start = q.f; flush(q); } flush(h0); flush(h1);
      // полог пшениці — до самого обрію
      wheat[0].n = wheat[1].n = 0; for (let k = 0; k < WT.length; k++) { const t = WT[k], x = t[0], z = t[1], y = t[6]; bx[0] = x - 5.4; bx[1] = y - .8; bx[2] = z - 5.4; bx[3] = x + 5.4; bx[4] = y + 1.4; bx[5] = z + 5.4; if (cull() < 0) continue; const dx = x - ex, dz = z - ez, dy = y - ey, q = wheat[(dx * dx + dy * dy + dz * dz) * zoom * zoom < 3600 ? 0 : 1], o = q.n++ * 6; for (let i = 0; i < 6; i++) q.a[o + i] = t[i]; } flush(wheat[0], 6); flush(wheat[1], 6); },
    stats: () => [...rings.map(q => q.n), 'бур\'яни', ...herbs.map(q => q.n)], rings, dispose() { for (const q of [...rings, ...herbs, ...wheat]) q.g.dispose(); for (const k of kinds) k.mat.dispose(); for (const q of herbs) q.o.material.dispose(); wm.dispose(); HT.dispose(); if (HL) HL.dispose(); } };
}
