/* ══════════════════════════════════════════════════════════════
   render/post.js — «нагрудна камера»: шлях від світла сцени до екрана (лише ПК; телефон малює просто на екран).
     hdr   сцена, стиснуте світло c/(1+max), 4× згладжування, глибина текстурою; в альфі — частка прямого сонця (туди контактна тінь не лягає)
     ao, sh  контактна тінь (1/2) і промені світла крізь карти тіней (1/4), обидва згладжені з оглядом на глибину
     lin   той самий стиснутий кадр + контактна тінь і промені; сюди fx.js домальовує дим і спалахи (теж стиснуто: fxc() і fxg() із glsl)
     bl[]  сяйво (піраміда), ev — експозиція в текстурі 1×1, без читання з відеокарти
     екран один прохід: викривлення об'єктива, кольорова облямівка, м'які краї, зсув рядків, крива, віньєтка, зерно, різкість
   Об'єктив: точка екрана p (x −1…1, y — у тих самих одиницях) ↔ тангенс кута t = a·p·(1 + k·|p|²); та сама формула в Stage.project / Stage.ray.
   Якість міняє лише uniform-и й використаний кут цілей, виділених одразу на повний розмір (use) — без нових текстур під час гри.
   ══════════════════════════════════════════════════════════════ */
import { G, HEAD, TONE, pass, draw, rt } from './glsl.js';
import { Steady } from './steady.js';
const T3 = window.THREE;

const COM = `
float mx(vec3 c) { return max(c.r, max(c.g, c.b)); }
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
vec3 cmp(vec3 c) { return c / (1. + mx(c)); }
vec3 unc(vec3 c) { return c / max(1. - mx(c), 1e-3); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;
// глибина → метри вздовж погляду. Перші 8 % глибини — власні руки зі своєю проєкцією (stage.js)
const ZED = `uniform sampler2D uD; uniform vec4 uPr, uPn;
float zOf(float d) { d = d * 2. - 1.; return d < -.84 ? uPn.w / ((d + .92) * 12.5 + uPn.z) : uPr.w / (d + uPr.z); }
vec2 kOf(float d) { return d < .08 ? uPn.xy : uPr.xy; }
`;
/* Контактна тінь: пів роздільності, радіус .6 м (для рук — 6 см). r — скільки розсіяного світла лишилося, g — глибина. Повороти вибірок 4×4, тож розмиття 4×4 прибирає зерно без решти */
const AO = COM + ZED + `uniform vec4 uS; layout(location = 0) out vec2 o;
vec3 pos(ivec2 i) { i = clamp(i, ivec2(0), ivec2(uS.xy) - 1); float d = texelFetch(uD, i, 0).r, z = zOf(d); return vec3(((vec2(i) + .5) / uS.xy * 2. - 1.) * kOf(d) * z, z); }
void main() { ivec2 c = ivec2(gl_FragCoord.xy) * 2; float d0 = texelFetch(uD, c, 0).r; vec3 P = pos(c); o = vec2(1., P.z); bool own = d0 < .08; if (P.z > 70.) return; float R = own ? .05 : .6, px = min(R / P.z / kOf(d0).x * uS.x * .5, 96.); if (px < 2.) return; R = px * P.z * kOf(d0).x * 2. / uS.x;
  vec3 a = pos(c + ivec2(1, 0)) - P, b = P - pos(c - ivec2(1, 0)), e = pos(c + ivec2(0, 1)) - P, f = P - pos(c - ivec2(0, 1)); vec3 N = normalize(cross(abs(e.z) < abs(f.z) ? e : f, abs(a.z) < abs(b.z) ? a : b)); if (dot(N, P) > 0.) N = -N;
  ivec2 k = ivec2(gl_FragCoord.xy) & 3; float ph = float((k.x * 5 + k.y * 7 + (k.x & k.y) * 3) & 15) / 16., s = 0., R2 = R * R, bias = .012 * P.z * .1 + R * .02;
  for (int j = 0; j < 11; j++) { float t = (float(j) + .3 + ph * .7) / 11., g = t * 25.1327 + ph * 6.2831; vec3 v = pos(c + ivec2(vec2(cos(g), sin(g)) * (t * px + 1.))) - P; float vv = dot(v, v), vn = dot(v, N) - bias, q = max(R2 - vv, 0.) / R2; s += q * q * max(vn, 0.) / (sqrt(vv) + R * .04); }
  float A = max(0., 1. - s * uS.z * .2); o = vec2(mix(A, 1., smoothstep(45., 70., P.z)), P.z); }`;
const BLUR = `uniform sampler2D uT; uniform vec2 uLim; layout(location = 0) out vec2 o;
void main() { ivec2 c = ivec2(gl_FragCoord.xy), m = ivec2(uLim) - 1; float z = texelFetch(uT, c, 0).g, a = 0., w = 0.; for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 q = texelFetch(uT, clamp(c + ivec2(x, y), ivec2(0), m), 0).rg; float g = 1. / (1e-3 + abs(q.g - z) / z * 40.); g = min(g, 20.); a += q.r * g; w += g; } o = vec2(a / w, z); }`;
/* Промені світла: чверть роздільності, 14 кроків уздовж погляду крізь карти тіней. Пил густіший у будинках. r — накопичене сонце, g — глибина */
const SHAFT = COM.replace(/float lum[^\n]*\n/, '') + ZED + `uniform vec4 uS; uniform vec3 uRx, uRy, uRz; uniform float uStep; layout(location = 0) out vec2 o;
void main() { ivec2 c = ivec2(gl_FragCoord.xy) * 4 + 1; float d = texelFetch(uD, min(c, ivec2(uS.xy) - 1), 0).r, z = d < .08 ? .4 : zOf(d); vec2 p = (vec2(c) + .5) / uS.xy * 2. - 1.; vec3 dir = uRx * p.x + uRy * p.y + uRz; float L = length(dir), T = min(z * L, 70.), s = 0.; dir /= L; ivec2 k = ivec2(gl_FragCoord.xy) & 3; float ph = (float((k.x * 5 + k.y * 7 + (k.x & k.y) * 3) & 15) + .5) / 16.;
  float t0 = 0.; for (float i = 0.; i < uStep; i++) { float t1 = pow((i + 1.) / uStep, 1.7) * T, t = mix(t0, t1, ph); vec3 P = cameraPosition + dir * t; float h = P.y - hgtL(P.xz), r = uAir.x * exp(-max(h, 0.) * .07); int b = houseAt(P.xz); if (b > 0 && lgtInside(lgtBox(b - 1), P) > .995) r = uAir.y; s += r * sunV(P) * (t1 - t0) * exp(-t * .012); t0 = t1; } o = vec2(s, z * L); }`;
/* зведення: контактна тінь темнить лише те, чого не світить сонце (альфа сцени), і додаються промені. Усе — над стиснутим кадром c/(1+max) */
const MIX = COM + ZED + `uniform sampler2D uT, uAO, uSh; uniform vec4 uS, uOn; uniform vec3 uRx, uRy, uRz, uSunDir, uSunCol; layout(location = 0) out vec4 o;
float up(sampler2D t, vec2 u, vec2 lim, float z) { vec2 q = clamp(u - .5, vec2(0), lim - 1.001), f = fract(q); ivec2 i = ivec2(q), j = min(i + 1, ivec2(lim) - 1); vec4 w = vec4((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y); vec2 a = texelFetch(t, i, 0).rg, b = texelFetch(t, ivec2(j.x, i.y), 0).rg, c = texelFetch(t, ivec2(i.x, j.y), 0).rg, d = texelFetch(t, j, 0).rg; w *= 1. / (.02 + abs(vec4(a.g, b.g, c.g, d.g) - z) / z); return dot(w, vec4(a.r, b.r, c.r, d.r)) / dot(w, vec4(1)); }
void main() { ivec2 i = ivec2(gl_FragCoord.xy); vec4 h = max(texelFetch(uT, i, 0), 0.); vec3 c = h.rgb; float d = texelFetch(uD, i, 0).r, z = zOf(d);
  if (uOn.x > 0. && z < 70.) { float a = up(uAO, gl_FragCoord.xy * .5, floor(uS.xy * .5), z), k = mix(1., mix(a, 1., h.a > 1.02 ? fract(h.a) : sat(h.a)), uOn.x), m = mx(c); c = c * k / (1. - m + k * m); }
  if (uOn.y > 0.) { vec2 p = gl_FragCoord.xy / uS.xy * 2. - 1.; vec3 dir = normalize(uRx * p.x + uRy * p.y + uRz); float q = dot(dir, uSunDir), g = uOn.w, f = (1. - g * g) / pow(1. + g * g - 2. * g * q, 1.5) * .25; float s = up(uSh, gl_FragCoord.xy * .25, floor(uS.xy * .25), min(z, 4000.) * length(uRx * p.x + uRy * p.y + uRz)); c = cmp(unc(c) + uSunCol * (s * f * uOn.y)); }
  if (uS.w > .5) { float a = up(uAO, gl_FragCoord.xy * .5, floor(uS.xy * .5), z), q = up(uSh, gl_FragCoord.xy * .25, floor(uS.xy * .25), z); c = cmp(vec3(uS.w < 1.5 ? a : uS.w < 2.5 ? q * 8. : uS.w < 3.5 ? h.a : z * .01) * .5); }   // перевірка: 1 контактна тінь, 2 промені, 3 частка сонця, 4 глибина
  o = vec4(c, h.a); }`;
const DOWN = COM + `uniform sampler2D uT; uniform vec4 uPx; uniform vec2 uLim; uniform float uFirst; layout(location = 0) out vec4 o; vec3 s(float x, float y) { vec3 c = textureLod(uT, min(vUv * uPx.zw + vec2(x, y) * uPx.xy, uLim), 0.).rgb; return uFirst > .5 ? unc(min(c, .996)) : c; }
vec3 bx(vec3 a, vec3 b, vec3 c, vec3 d, inout float w, float k) { vec3 q = (a + b + c + d) * .25; float g = k / (1. + uFirst * mx(q) * .5); w += g; return q * g; }
void main() { vec3 a = s(-2., 2.), b = s(0., 2.), c = s(2., 2.), d = s(-2., 0.), e = s(0., 0.), f = s(2., 0.), g = s(-2., -2.), h = s(0., -2.), i = s(2., -2.), j = s(-1., 1.), k = s(1., 1.), l = s(-1., -1.), m = s(1., -1.); float w = 0.;
  vec3 r = bx(j, k, l, m, w, .5) + bx(a, b, d, e, w, .125) + bx(b, c, e, f, w, .125) + bx(d, e, g, h, w, .125) + bx(e, f, h, i, w, .125); o = vec4(r / w, 1.); }`;
const UP = `uniform sampler2D uT; uniform vec2 uPx, uW; layout(location = 0) out vec4 o; vec3 s(float x, float y) { return textureLod(uT, vUv + vec2(x, y) * uPx, 0.).rgb; }
void main() { o = vec4((s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.) + 2. * (s(0., -1.) + s(0., 1.) + s(-1., 0.) + s(1., 0.)) + 4. * s(0., 0.)) / 16. * uW.x, uW.y); }`;
// r — log2 експозиції, g — виміряна яскравість. Вимір: середина кадру важить більше; дуже яскраве й дуже темне — менше
const EXPO = COM + `uniform sampler2D uT, uPrev; uniform vec4 uEx, uLim; uniform vec2 uRoom; layout(location = 0) out vec4 o;
void main() { vec4 p = texelFetch(uPrev, ivec2(0), 0); float m = 0., sun = 0., all = 0.; for (int k = 0; k < 2; k++) { float a = 0., b = 0.; for (int y = 0; y < 14; y++) for (int x = 0; x < 24; x++) { vec2 u = (vec2(x, y) + .5) / vec2(24., 14.), q = (u - vec2(.5, .45)) * vec2(1.5, 1.9); float l = log2(lum(textureLod(uT, u, 0.).rgb) + .0015), g = .18 + exp(-dot(q, q) * 4.); if (k == 1) { sun += g * smoothstep(-3.4, -2.2, l); all += g; float e = l - m; g *= e > 0. ? 1. / (1. + e * e * .5) : 1. / (1. + e * e * .22); } a += l * g; b += g; } m = a / b; }
  float hi = mix(uLim.y, min(uLim.y, .5), smoothstep(.22, .55, sun / all)), t = mix(clamp((uEx.x - m) * uEx.y, uLim.x, hi) + uLim.z, uRoom.x, uRoom.y);   /* коли сонячного в кадрі багато, зіниця не відкривається далі за + .5. У домі (uRoom.y → 1) експозиція стала й від кадру не залежить: двір крізь вікно однаковий із будь-якої відстані */
  o = uEx.w > .5 ? vec4(t, m, 0., 1.) : vec4(mix(clamp(p.r, -12., 12.), t, t > p.r ? uEx.z : uLim.w), m, 0., 1.); }`;

const FINAL = COM + `uniform sampler2D uC, uB, uE, uF; uniform vec4 uK, uRes, uUse, uL0, uL1, uL2, uCurve, uGrade; uniform vec3 uShad, uHigh; uniform float uFade; layout(location = 0) out vec4 o;
` + TONE + `
// бікубічна вибірка п'ятьма звертаннями; z — гострота (0.5 — звичайна Катмулл — Ром)
vec3 cub(vec2 uv, float z) { vec2 px = uRes.zw, s = uv * uRes.xy, t = floor(s - .5) + .5, f = s - t, f2 = f * f, f3 = f2 * f, w0 = -z * f3 + 2. * z * f2 - z * f, w1 = (2. - z) * f3 + (z - 3.) * f2 + 1., w2 = (z - 2.) * f3 + (3. - 2. * z) * f2 + z * f, w3 = z * f3 - z * f2, w12 = w1 + w2; vec2 a = (t - 1.) * px, c = (t + w2 / w12) * px, d = (t + 2.) * px, l = uUse.xy - px * .5; a = clamp(a, px * .5, l); c = clamp(c, px * .5, l); d = clamp(d, px * .5, l);
  float A = w12.x * w0.y, B = w0.x * w12.y, C = w12.x * w12.y, D = w3.x * w12.y, E = w12.x * w3.y; vec3 q = textureLod(uC, vec2(c.x, a.y), 0.).rgb, r = textureLod(uC, vec2(a.x, c.y), 0.).rgb, m = textureLod(uC, c, 0.).rgb, v = textureLod(uC, vec2(d.x, c.y), 0.).rgb, w = textureLod(uC, vec2(c.x, d.y), 0.).rgb;
  vec3 lo = min(m, min(min(q, r), min(v, w))), hi = max(m, max(max(q, r), max(v, w))); return clamp((q * A + r * B + m * C + v * D + w * E) / (A + B + C + D + E), lo, hi); }
// uL0: a, k, 1/тангенс півширини внутрішнього кадру, висота/ширина · uL1: облямівка, віньєтка, зерно, зерно-час · uL2: м'які краї, зсув рядків, приціл-труба, гострота
void main() {
  vec2 p = vUv * 2. - 1.; float sh = p.y; p.y *= uL0.w; p.x += uL2.y * sh; float r2 = dot(p, p); vec2 t = p * uL0.x * (1. + uL0.y * r2) * uL0.z, uv = vec2(t.x, t.y / uL0.w) * .5 + .5; float e = r2 / (1. + uL0.w * uL0.w);
  vec2 q = uv * uUse.xy; vec3 c; float soft = uL2.x * smoothstep(.30, 1.05, e);
  if (uL1.x > 0. && e > .16) { vec2 d = (uv - .5) * e * uL1.x * uUse.xy; c = cub(q, uL2.w); c.r = mix(c.r, textureLod(uC, clamp(q - d * 1.0, vec2(0), uUse.xy - uRes.zw), 0.).r, .85); c.b = mix(c.b, textureLod(uC, clamp(q + d * 1.0, vec2(0), uUse.xy - uRes.zw), 0.).b, .85); } else c = cub(q, uL2.w);
  c = unc(clamp(c, 0., .9988)); vec3 b = textureLod(uB, uv, 0.).rgb; float sc = 1.; if (uL2.z > 0.) { float r = length(vec2(p.x, p.y)); sc = mix(1., 1. - smoothstep(.40, .47, r) * .88, uL2.z); soft = max(soft, uL2.z * smoothstep(.40, .44, r)); }
  c = mix(c, b, min(uGrade.z + soft * .75, .85)); float E = texelFetch(uE, ivec2(0), 0).r; { float l = log2(lum(textureLod(uF, uv, 0.).rgb) + 1e-4) + E + 2.474; float q = log2(lum(c) + 1e-4) + E + 2.474; E += uK.z * max(-l - uK.w, 0.) * (1. - smoothstep(2.2, 4.2, q - l)) - uK.x * max(mix(max(l, q - 1.4), q - .2, uGrade.w) - uK.y, 0.); }   /* місцева експозиція, як у справжніх нагрудних камер: великі дуже яскраві місця (вікно з темної кімнати) притлумлюються, великі темні (ліс, затінена стіна) трохи світлішають — у тіні теж видно, хто там. У домі (uGrade.w) сусідство не рахується: воно міняло б двір у вікні з відстанню */ c *= exp2(E) * sc * (1. - uL1.y * e * (.35 + .65 * e)); c = tone(c); float l = lum(c);
  c += uShad * (1. - l) * (1. - l) * l * 4. + uHigh * l * l * (1. - l) * 4.; vec2 s = gl_FragCoord.xy; if (uL1.z > 0.) { float n = hash(floor(s * .75) + uL1.w) + hash(floor(s * .75) + uL1.w + 57.31) - 1.; c += n * uL1.z * (1.2 - l) * smoothstep(-.02, .12, l); }
  o = vec4(c * uFade + (vec3(hash(s + 11.7 + uL1.w), hash(s + 23.1 + uL1.w), hash(s + 37.9 + uL1.w)) - .5) / 255., 1.); }`;

/* вигляд «нагрудної камери»: усе, що варто крутити, — тут. Телефон бере звідси криву, насиченість і рівень чорного (stage.js) */
export const LOOK = { slope: .262, toe: 1.35, knee: 2.4, mid: .385, sat: .76, black: .025, key: -2.6, adapt: .8, evMin: -1.0, evMax: 1.3, room: 1.75, door: .35, yard: 2, peek: .62, ev: .78, open: .9, close: .5, bloom: .05, sharp: .62, contact: 2, keep: .7, keepAt: 2.3, lift: .45, liftAt: 1.1, steady: 1, steadyA: [.05, .25, .2, .15], steadyV: [.001, 10], steadyG: 1.4, steadyK: 3, crisp: .95, debug: 0, shad: [-.009, .001, .011], high: [.011, .004, -.013] };

export const looks = E => { for (const f of [AO, BLUR, MIX, DOWN, UP, EXPO, FINAL]) E.pass(f); E.pass(SHAFT, { common: true }); };   // шейдери наперед (early.js)
export class Post {
  constructor(renderer, { w, h, k = 1, samples = 4, both = false } = {}) {
    this.r = renderer; this.both = both; const N = () => ({ value: null }), F = (v = 0) => ({ value: v }), V4 = () => ({ value: new T3.Vector4() }), V2 = () => ({ value: new T3.Vector2() });
    // вигляд: усе, що варто крутити, — тут (стартові числа SPEC 7)
    this.look = { ...LOOK };
    const pr = { uD: N(), uPr: V4(), uPn: V4(), uS: V4(), uRx: { value: new T3.Vector3() }, uRy: { value: new T3.Vector3() }, uRz: { value: new T3.Vector3() } }; this.pr = pr;
    const P = this.p = { ao: pass(AO, pr), blur: pass(BLUR, { uT: N(), uLim: V2() }), shaft: pass(SHAFT, { ...pr, uStep: F(14) }, { common: true }), mix: pass(MIX, { ...pr, uT: N(), uAO: N(), uSh: N(), uOn: V4(), uSunDir: G.uSunDir, uSunCol: G.uSunCol }), dn: pass(DOWN, { uT: N(), uPx: V4(), uLim: V2(), uFirst: F() }), up: pass(UP, { uT: N(), uPx: V2(), uW: V2() }), ex: pass(EXPO, { uT: N(), uPrev: N(), uEx: V4(), uLim: V4(), uRoom: V2() }),
      fin: pass(FINAL, { uC: N(), uB: N(), uE: N(), uF: N(), uK: V4(), uRes: V4(), uUse: V4(), uL0: V4(), uL1: V4(), uL2: V4(), uCurve: G.uCurve, uGrade: G.uGrade, uShad: { value: new T3.Vector3() }, uHigh: { value: new T3.Vector3() }, uFade: F(1) }) };
    this.steady = new Steady(renderer, this.look); P.still = this.steady.p.still; P.crisp = this.steady.p.crisp;
    Object.assign(P.up, { blending: T3.CustomBlending, transparent: true, blendEquation: T3.AddEquation, blendSrc: T3.OneFactor, blendDst: T3.SrcAlphaFactor, blendSrcAlpha: T3.OneFactor, blendDstAlpha: T3.ZeroFactor });
    this.ev = [0, 1].map(() => rt(1, 1, { type: T3.FloatType, minFilter: T3.NearestFilter, magFilter: T3.NearestFilter })); this.ei = 0; G.uEvT.value = this.ev[0].texture; this.fresh = true; this.fr = 0; this.T = null; this.resize(w, h, k, samples);
  }
  /* w, h — полотно; k — найбільший множник внутрішнього кадру (пам'ять), samples — згладжування */
  resize(w, h, k = this.k, samples = this.samples) {
    w = Math.max(2, w | 0); h = Math.max(2, h | 0); if (this.T && w === this.w && h === this.h && k === this.k && samples === this.samples) return; this.free(); Object.assign(this, { w, h, k, samples }); const W = this.W = Math.round(w * k / 2) * 2, H = this.H = Math.round(h * k / 2) * 2;
    this.sets = {}; for (const n of this.both ? [4, 2] : [samples]) { const D = new T3.DepthTexture(W, H, T3.UnsignedIntType); D.minFilter = D.magFilter = T3.NearestFilter; this.sets[n] = rt(W, H, { samples: n, depthBuffer: true, depthTexture: D }); } this.hdr = this.sets[samples]; this.lin = rt(W, H); this.steady.size(W, H); const RG = { format: T3.RGFormat, minFilter: T3.NearestFilter, magFilter: T3.NearestFilter }; this.ao = [0, 1].map(() => rt(W >> 1, H >> 1, RG)); this.sh = [0, 1].map(() => rt(W >> 2, H >> 2, RG)); const bl = []; for (let i = 0, a = W >> 1, b = H >> 1; i < 6 && b > 6; i++, a >>= 1, b >>= 1) bl.push(rt(a, b)); this.T = { bl }; this.p.fin.uniforms.uRes.value.set(W, H, 1 / W, 1 / H); this.use(1); this.fresh = true;
  }
  // яку частку цілі займає кадр: s ≤ k (1 — точка в точку з полотном); aa — 4 або 2 (друга ціль готова наперед, якщо both)
  use(s, aa = this.samples) { this.hdr = this.sets[aa] || this.hdr; this.depth = this.hdr.depthTexture; this.pr.uD.value = this.depth; s = Math.min(s, this.k); this.s = s; this.rw = Math.round(this.w * s / 2) * 2; this.rh = Math.round(this.h * s / 2) * 2; this.p.fin.uniforms.uUse.value.set(this.rw / this.W, this.rh / this.H, this.rw, this.rh); this.hdr.viewport.set(0, 0, this.rw, this.rh); this.lin.viewport.set(0, 0, this.rw, this.rh); this.steady.use(this.rw, this.rh); for (const t of this.ao) t.viewport.set(0, 0, this.rw >> 1, this.rh >> 1); for (const t of this.sh) t.viewport.set(0, 0, this.rw >> 2, this.rh >> 2); }
  settle() { this.steady.go(this.lin, this.depth, this.pr, draw); }   // lin → спокійний lin (steady.js)
  go(name, target, set) { const m = this.p[name]; if (set) for (const k in set) m.uniforms[k].value = set[k]; draw(this.r, m, target); }
  /* після сцени: стиснутий кадр → lin, з контактною тінню й променями світла. cam — камера сцени, tn — тангенс півширини, asp — висота/ширина, near {a, A, B} — проєкція рук; ao, sh — сила (0 — без проходу) */
  compose({ cam, tn, asp, near, ao = 1, sh = 1 }) {
    const R = this.r, P = this.p, q = this.pr, e = cam.matrixWorld.elements, keep = R.autoClear, m = cam.projectionMatrix.elements; R.autoClear = false; q.uPr.value.set(tn, tn * asp, m[10], m[14]); q.uPn.value.set(near.a, near.a * asp, near.A, near.B); q.uS.value.set(this.rw, this.rh, this.look.contact, this.look.debug);
    q.uRx.value.set(e[0], e[1], e[2]).multiplyScalar(tn); q.uRy.value.set(e[4], e[5], e[6]).multiplyScalar(tn * asp); q.uRz.value.set(-e[8], -e[9], -e[10]);
    if (ao > 0) { this.go('ao', this.ao[0]); P.blur.uniforms.uT.value = this.ao[0].texture; P.blur.uniforms.uLim.value.set(this.rw >> 1, this.rh >> 1); this.go('blur', this.ao[1]); }
    if (sh > 0) { P.shaft.uniforms.cameraPosition = P.shaft.uniforms.cameraPosition || { value: null }; P.shaft.uniforms.cameraPosition.value = G.uEye.value; this.go('shaft', this.sh[0]); P.blur.uniforms.uT.value = this.sh[0].texture; P.blur.uniforms.uLim.value.set(this.rw >> 2, this.rh >> 2); this.go('blur', this.sh[1]); }
    const u = P.mix.uniforms; u.uT.value = this.hdr.texture; u.uAO.value = this.ao[1].texture; u.uSh.value = this.sh[1].texture; u.uOn.value.set(ao, sh * G.uAir.value.w, 0, G.uAir.value.z); this.go('mix', this.lin); R.autoClear = keep;
  }
  /* lens {a, k, soft, fringe, vig, grain, shear, scope}, tan — тангенс півширини внутрішнього кадру, exp {lo, hi, open, close} | null, dt, cut, fade, ev — поправка експозиції (ступені), room 0…1 — наскільки камера в домі, door — щойно пройшла двері: звикає швидко */
  finish({ lens, tan, exp = null, dt = 1 / 60, cut = false, fade = 0, ev = 0, room = 0, door = false, sat = 1, target = null }) {
    const R = this.r, L = this.look, P = this.p, { bl } = this.T, keep = R.autoClear; R.autoClear = false; cut = cut || this.fresh; this.fr = (this.fr + 1) % 256;
    { const u = P.dn.uniforms, U = P.fin.uniforms.uUse.value; for (let i = 0; i < bl.length; i++) { const w = i ? bl[i - 1].width : this.W, h = i ? bl[i - 1].height : this.H, x = i ? 1 : U.x, y = i ? 1 : U.y; u.uPx.value.set(1 / w, 1 / h, x, y); u.uLim.value.set(x - .5 / w, y - .5 / h); u.uFirst.value = i ? 0 : 1; u.uT.value = i ? bl[i - 1].texture : this.lin.texture; this.go('dn', bl[i]); }
      const e = P.ex.uniforms, x = exp || L, k = Math.min(4, bl.length - 1), n = this.ei ^ 1; e.uEx.value.set(L.key, L.adapt, 1 - Math.exp(-dt / (door ? L.door : (exp && exp.open) || L.open) * 2.3), cut ? 1 : 0); e.uLim.value.set(exp && exp.lo != null ? exp.lo : L.evMin, exp && exp.hi != null ? exp.hi : L.evMax, L.ev + ev, 1 - Math.exp(-dt / (door ? L.door : (exp && exp.close) || L.close) * 2.3)); e.uRoom.value.set(L.room + ev, room); e.uT.value = bl[k].texture; e.uPrev.value = this.ev[this.ei].texture; this.go('ex', this.ev[n]); this.ei = n; G.uEvT.value = this.ev[n].texture;
      const q = P.up.uniforms, m = bl.length; for (let i = m - 1; i > 0; i--) { q.uPx.value.set(1 / bl[i].width, 1 / bl[i].height); q.uW.value.set(i === m - 1 ? .16 : 1, i === 1 ? .22 : .17); q.uT.value = bl[i].texture; this.go('up', bl[i - 1]); } }
    const u = P.fin.uniforms; G.uCurve.value.set(L.slope, L.toe, L.knee, L.mid); G.uGrade.value.set(L.sat * sat, L.black, L.bloom, room); u.uShad.value.fromArray(L.shad); u.uHigh.value.fromArray(L.high);
    u.uL0.value.set(lens.a, lens.k, 1 / tan, this.h / this.w); u.uL1.value.set(lens.fringe, lens.vig, lens.grain, this.fr * 7.31 % 97); u.uL2.value.set(lens.soft, lens.shear, lens.scope, L.sharp); u.uC.value = this.lin.texture; u.uB.value = bl[0].texture; u.uF.value = bl[Math.min(4, bl.length - 1)].texture; u.uK.value.set(L.keep, L.keepAt, L.lift * (1 - room), L.liftAt); u.uE.value = this.ev[this.ei].texture; u.uFade.value = 1 - fade; this.go('fin', target); this.fresh = false; R.autoClear = keep;
  }
  free() { if (!this.T) return; this.steady.free(); this.T.bl.forEach(x => x.dispose()); this.ao.forEach(x => x.dispose()); this.sh.forEach(x => x.dispose()); for (const n in this.sets) { this.sets[n].depthTexture.dispose(); this.sets[n].dispose(); } this.lin.dispose(); this.T = null; }
  dispose() { this.free(); this.ev.forEach(x => x.dispose()); for (const k in this.p) this.p[k].dispose(); }
}
