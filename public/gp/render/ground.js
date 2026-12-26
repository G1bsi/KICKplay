/* ══════════════════════════════════════════════════════════════
   render/ground.js — усе, що лежить на площині: асфальт із гумою на траєкторії, білі лінії, бордюри, зони вильоту, гравій, трава,
   піт-лейн, решітка, лінія старту, написи на вильотах; далі — луг, під'їзна дорога й паддок до обрію.
   Поверхня рахується в шейдері за координатами траси (s, d), тому краї ліній різкі на будь-якій відстані.
   Дані вздовж траси лежать у маленькій текстурі (рядок = величина, стовпець = метр траси).
   ══════════════════════════════════════════════════════════════ */
import { G, mat } from './glsl.js';
const T3 = window.THREE;
export const GB = { x0: -560, x1: 500, z0: -92, z1: 392 };       // прямокутник землі, для якого порахована м'яка тінь

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// що лежить за бордюром: вага гравію / фарбованого асфальту / простого асфальту (решта — трава), окремо ліворуч і праворуч
const RUN = { 1: 'paint', 2: 'grass', 3: 'gravel', 4: 'grass', 5: 'grass', 6: 'paint', 7: 'gravel', 8: 'grass', 9: 'gravel', 10: 'paint' };

// гума, лінія й місця гальмування лежать у готовій сірій картинці tex/rubber.png (її робить tools/gp_rubber.mjs)
export function readRubber(T, im) { const N = T.N, RW = 64, c = document.createElement('canvas'); c.width = N; c.height = RW + 2; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, N, RW + 2).data, R8 = new Uint8Array(N * RW), line = new Float32Array(N), brk = new Float32Array(N); for (let i = 0; i < R8.length; i++) R8[i] = d[i * 4]; for (let i = 0; i < N; i++) { line[i] = d[(RW * N + i) * 4] / 255 * 16 - 8; brk[i] = d[((RW + 1) * N + i) * 4] / 255; } return { R8, line, brk, RW }; }

export function trackData(T, rub) {
  const N = T.N, L = T.L, A = new Float32Array(N * 4 * 8), set = (row, i, a, b, c, d) => { const k = (row * N + i) * 4; A[k] = a; A[k + 1] = b; A[k + 2] = c; A[k + 3] = d; };
  const ds2 = (a, b) => { let q = a - b; while (q > L / 2) q -= L; while (q < -L / 2) q += L; return q; };
  const kl = Float32Array.from(T.kerbL), kr = Float32Array.from(T.kerbR), soft = (B, r) => { const C = B.slice(); for (let i = 0; i < N; i++) { let q = 0; for (let k = -r; k <= r; k++) q += C[(i + k + N) % N]; B[i] = q / (2 * r + 1); } }; soft(kl, 3); soft(kr, 3);
  const gL = new Float32Array(N), gR = gL.slice(), pL = gL.slice(), pR = gL.slice(), aL = gL.slice(), aR = gL.slice();
  for (const c of T.corners) { const k = RUN[c.n], out = c.dir > 0 ? 'R' : 'L', g = out === 'L' ? gL : gR, p = out === 'L' ? pL : pR; for (let i = 0; i < N; i++) { const q = ds2(i * T.ds, c.apex), v = sm(-c.len / 2 - 26, -c.len / 2 - 8, q) * (1 - sm(c.len / 2 + 24, c.len / 2 + 44, q)); if (k === 'gravel') g[i] = Math.max(g[i], v); else if (k === 'paint') p[i] = Math.max(p[i], v); } }
  for (let i = 0; i < N; i++) { const X = T.x[i], m = Math.abs(T.z[i]) < 6 && T.tx[i] > 0.9 ? sm(-420, -380, X) * (1 - sm(300, 330, X)) : 0; aL[i] = Math.max(aL[i], m); aR[i] = Math.max(aR[i], m); }   // головна пряма — асфальт до стінок
  // траєкторія, гума й місця гальмування — готова картинка (tools/gp_rubber.mjs): 64 рядки гуми впоперек дороги, далі рядок лінії і рядок гальм
  const { R8, line, brk, RW } = rub;
  for (let i = 0; i < N; i++) {
    set(0, i, T.kap[i], T.wallL[i], T.wallR[i], line[i]); set(1, i, kl[i], kr[i], brk[i], 0); set(2, i, gL[i], gR[i], pL[i], pR[i]); set(3, i, aL[i], aR[i], 0, 0);
  }
  const H = Uint16Array.from(A, q => T3.DataUtils.toHalfFloat(q)), t = new T3.DataTexture(H, N, 8, T3.RGBAFormat, T3.HalfFloatType); t.wrapS = T3.RepeatWrapping; t.magFilter = t.minFilter = T3.LinearFilter; t.needsUpdate = true;
  const r = new T3.DataTexture(R8, N, RW, T3.RedFormat, T3.UnsignedByteType); r.wrapS = T3.RepeatWrapping; r.wrapT = T3.ClampToEdgeWrapping; r.magFilter = T3.LinearFilter; r.minFilter = T3.LinearMipmapLinearFilter; r.generateMipmaps = true; r.anisotropy = 16; r.needsUpdate = true;
  return { tex: t, rubber: r };
}

// відстань до стінки (від'ємна — всередині траси), для лугу: де не малювати землю й де йде під'їзна дорога
function wallField(T, w = 1024, h = 512) {
  const X0 = -640, X1 = 580, Z0 = -170, Z1 = 460, D = new Float32Array(w * h).fill(60), S = [];
  for (let i = 0; i < T.N; i += 2) for (const [q, sg] of [[T.wallL[i], 1], [T.wallR[i], -1]]) S.push(T.x[i] + T.nx[i] * q * sg, T.z[i] + T.nz[i] * q * sg);
  const cx = (X1 - X0) / w, cz = (Z1 - Z0) / h, r = 46; for (let k = 0; k < S.length; k += 2) { const a = Math.floor((S[k] - r - X0) / cx), b = Math.ceil((S[k] + r - X0) / cx), c = Math.floor((S[k + 1] - r - Z0) / cz), d = Math.ceil((S[k + 1] + r - Z0) / cz); for (let y = Math.max(0, c); y < Math.min(h, d); y++) { const dz = (y + 0.5) * cz + Z0 - S[k + 1]; for (let x = Math.max(0, a); x < Math.min(w, b); x++) { const dx = (x + 0.5) * cx + X0 - S[k], q = dx * dx + dz * dz, j = y * w + x; if (q < D[j] * D[j]) D[j] = Math.sqrt(q); } } }
  // знак: усередині смуги між стінками
  const inn = new Uint8Array(w * h); for (let i = 0; i < T.N; i++) { const j = (i + 1) % T.N; for (let f = 0; f < 1; f += 0.25) { const X = T.x[i] + (T.x[j] - T.x[i]) * f, Z = T.z[i] + (T.z[j] - T.z[i]) * f, nx = T.nx[i] + (T.nx[j] - T.nx[i]) * f, nz = T.nz[i] + (T.nz[j] - T.nz[i]) * f, a = T.wallR[i] + (T.wallR[j] - T.wallR[i]) * f, b = T.wallL[i] + (T.wallL[j] - T.wallL[i]) * f; for (let q = -a; q <= b; q += 0.45) { const x = Math.floor((X + nx * q - X0) / cx), y = Math.floor((Z + nz * q - Z0) / cz); if (x >= 0 && y >= 0 && x < w && y < h) inn[y * w + x] = 1; } } }
  const O = new Uint16Array(w * h * 2); for (let i = 0; i < w * h; i++) { O[i * 2] = T3.DataUtils.toHalfFloat(inn[i] ? -D[i] : D[i]); O[i * 2 + 1] = 0; }
  // чи всередині кола (з боку боксів): правий бік траси
  const t = new T3.DataTexture(O, w, h, T3.RGFormat, T3.HalfFloatType); t.magFilter = t.minFilter = T3.LinearFilter; t.needsUpdate = true; return { tex: t, box: new T3.Vector4(X0, Z0, 1 / (X1 - X0), 1 / (Z1 - Z0)) };
}

const COMMON = `
#ifdef CALM
#define KPER 3.
#define EDGE 6.32
#else
#define KPER 1.5
#define EDGE 6.36
#endif
uniform sampler2DArray uGC, uGN; uniform sampler2D uTD, uRub, uGS, uLogo, uLampG; uniform vec4 uGB, uLB; uniform float uL, uN; uniform vec4 uPit; uniform vec4 uGridP; uniform vec3 uKerb[4]; uniform vec4 uLg[4];
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
vec4 td(float s, float row) { return textureLod(uTD, vec2(s / uL + .5 / uN, (row + .5) / 8.), 0.); }
float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
float sunG(vec2 p) { vec2 u = (p - uGB.xy) * uGB.zw; if (any(lessThan(u, vec2(0))) || any(greaterThan(u, vec2(1)))) return 1.; return texture(uGS, u).r; }
struct Surf { vec3 c; float r; vec2 n; float spec; float grass; };
// слід пікселя на землі: рахуємо один раз, далі вибірки з готовими похідними — їх можна пропускати за умовою (земля займає пів кадру, тож це головна економія)
vec2 gX, gY; float gFP, gFm; void foot(vec2 p) { gX = dFdx(p); gY = dFdy(p); float a = dot(gX, gX), b = dot(gY, gY); gFP = sqrt(max(a, b)); gFm = sqrt(sqrt(a * b)) + 1e-5; }
#ifdef CALM
vec3 mac(vec2 p, float sc) { return .503 + .30 * (textureLod(uGC, vec3(p / sc, 3.), max(2., log2(gFm * float(textureSize(uGC, 0).x) / sc) + 1.)).rgb - .503); }   // плями лишаються, але ледь помітні
#else
vec3 mac(vec2 p, float sc) { return textureLod(uGC, vec3(p / sc, 3.), max(0., log2(gFm * float(textureSize(uGC, 0).x) / sc))).rgb; }   // великі плями: дешева вибірка без анізотропії
#endif
// шар текстури без видимих повторів: дві копії з різним поворотом, змішані плямами
const mat2 RT = mat2(.79, .61, -.61, .79);
Surf layer(float L, vec2 p, float tile, float nk) {
#ifdef CALM
  // спокійна картинка: майже рівний колір шару, від зерна й камінців — лише слабкі м'які плями
  Surf z; vec3 A = L < .5 ? vec3(.240, .241, .234) : L < 1.5 ? vec3(.273, .359, .156) : vec3(.548, .511, .453); z.c = lin(mix(A, textureLod(uGC, vec3(p / tile, L), max(4., log2(gFm * float(textureSize(uGC, 0).x) / tile) + 2.)).rgb, .45)); z.n = vec2(0); z.r = .9; z.spec = .8; z.grass = 0.; return z;
#endif
#ifdef LITE
  Surf q; vec2 e = p / tile; vec3 t = textureGrad(uGC, vec3(e, L), gX / tile, gY / tile).rgb; q.c = lin(t); q.n = vec2((t.g - .3) * .12 * nk * smoothstep(.08, .02, gFP)); q.r = .9; q.spec = 1.; q.grass = 0.; return q;
#endif
  vec2 u = p / tile, v = RT * p / (tile * 1.37) + .37, ux = gX / tile, uy = gY / tile, vx = RT * gX / (tile * 1.37), vy = RT * gY / (tile * 1.37); float m = smoothstep(.35, .65, mac(p, 11.3).g); vec3 a = vec3(0), b = a, na = a, nb = a; bool nr = gFP < .45;
  if (m < .995) { a = textureGrad(uGC, vec3(u, L), ux, uy).rgb; if (nr) na = textureGrad(uGN, vec3(u, L), ux, uy).rgb * 2. - 1.; }
  if (m > .005) { b = textureGrad(uGC, vec3(v, L), vx, vy).rgb; if (nr) nb = textureGrad(uGN, vec3(v, L), vx, vy).rgb * 2. - 1.; } nb.xy = vec2(nb.x * .79 - nb.y * -.61, nb.x * -.61 + nb.y * .79);
  Surf s; s.c = lin(mix(a, b, m)); s.n = mix(na.xy, nb.xy, m) * nk * smoothstep(.45, .2, gFP); s.r = .9; s.spec = 1.; s.grass = 0.; return s; }
Surf asphalt(vec2 p) { Surf s = layer(0., p, 2., .55); vec3 w = vec3(mac(p, 37.).r, mac(p.yx, 7.7).b, mac(p, 163.).b); s.c *= .72 + .34 * w.x + .22 * w.y; s.c = mix(vec3(dot(s.c, vec3(.33))), s.c, .55) * mix(vec3(.93, 1., 1.10), vec3(1.0, 1.0, 1.0), w.z); s.r = .74 + .12 * w.x; s.spec = .40; return s; }
Surf grassS(vec2 p, vec3 V, float mow) { Surf s = layer(1., p, 3., .5); vec3 w = vec3(mac(p, 29.).r, mac(p.yx, 143.).b, mac(p, 9.1).b); float gz = 1. - abs(V.y); vec3 tip = vec3(.098, .118, .036); s.c = mix(vec3(dot(s.c, vec3(.3, .6, .1))), s.c, .74) * vec3(1.10, 1., .92);
  s.c = mix(s.c, tip * (.75 + .5 * w.z), smoothstep(.55, .98, gz) * .72); s.c *= .74 + .34 * w.x + .24 * w.y; s.c = mix(s.c, s.c * vec3(1.42, 1.08, .80), smoothstep(.50, .8, w.y) * .75); 
#ifdef CALM
  mow *= .35;
#endif
  s.c *= 1. + .13 * mow; s.r = .85; s.spec = .35; s.grass = 1.; return s; }
Surf mixS(Surf a, Surf b, float k) { Surf s; s.c = mix(a.c, b.c, k); s.r = mix(a.r, b.r, k); s.n = mix(a.n, b.n, k); s.spec = mix(a.spec, b.spec, k); s.grass = mix(a.grass, b.grass, k); return s; }
Surf paintS(Surf a, vec3 col, float k, float wear) { Surf s = a; s.c = mix(a.c, col * (.9 + .2 * wear), k * (.80 + .2 * wear)); s.r = mix(a.r, .52, k); s.n *= 1. - .6 * k; return s; }
// освітлення землі
vec3 shadeGround(Surf s, vec3 P, vec3 V, vec3 N0, float ao, float lampK) {
  vec3 N = normalize(N0 + vec3(s.n.x, 0., s.n.y)); float sh = sunG(P.xz); sh = min(sh, shDyn(P, vec3(0, 1, 0), .035)); float nl = max(dot(N, uSunDir), 0.), nv = max(dot(N, V), .02);
  // шорстка зерниста поверхня: світліша, коли сонце за спиною, і блищить проти сонця
  float back = max(dot(V, uSunDir), 0.), fwd = max(-dot(normalize(V.xz), normalize(uSunDir.xz)), 0.); vec3 d = s.c * (uSunCol * nl * sh * (1. + .45 * pow(back, 3.)) + shIrr(N) * ao);
  if (s.grass > .01) { float tr = pow(max(dot(-V, uSunDir), 0.), 3.); d += s.grass * s.c * uSunCol * sh * (.055 + .75 * tr * (1. - .6 * abs(V.y))) * vec3(1.1, 1.15, .55); d *= mix(1., .92, s.grass); }
  float r = clamp(s.r, .3, 1.), gz = s.spec * mix(.38, 1., smoothstep(.0, .26, nv)); vec3 f0 = vec3(.04); vec3 sp = uSunCol * PI * sunSpec(N, V, f0, r) * sh * gz;   // під гострим кутом зерна затуляють одне одного — інакше дорога проти сонця біліє
  vec3 R = reflect(-V, normalize(mix(vec3(0, 1, 0), N, .5))); R.y = abs(R.y); vec3 e = skySpec(R, r) * envBRDF(f0, r, nv) * gz * ao; vec3 q = d + sp + e;
  return q + s.c * texture(uLampG, (P.xz - uGB.xy) * uGB.zw).rgb * lampK; }
`;

// великі написи на асфальтових вильотах: (x, z, кут, довжина) — читаються з боку операторів, тобто ззовні повороту
function logos(T) { const o = []; for (const c of T.corners) if (RUN[c.n] === 'paint') { const sg = -c.dir, i = T.idx(c.apex + c.len * 0.18), d = sg * Math.min(6.5 + 8.6, (sg > 0 ? T.wallL[i] : T.wallR[i]) - 5), p = T.at(c.apex + c.len * 0.18, d); o.push(new T3.Vector4(p.x, p.z, Math.atan2(T.tz[i], T.tx[i]) + (sg < 0 ? 0 : Math.PI), 27)); } while (o.length < 4) o.push(new T3.Vector4(1e6, 0, 0, 1)); return o.slice(0, 4); }
export function logoMask(draw) { const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 2048, 256); draw(x, 30, 26, 1988, 204); const t = new T3.CanvasTexture(c); t.colorSpace = T3.NoColorSpace; t.flipY = false; t.anisotropy = 16; t.minFilter = T3.LinearMipmapLinearFilter; t.needsUpdate = true; return t; }

export function buildGround(T, texC, texN, data, shadow, logoTex, lampTex, hints) {   // hints — дороги й майданчики від world.js
  const N = T.N, L = T.L, field = wallField(T);
  const U = { uGC: { value: texC }, uGN: { value: texN }, uTD: { value: data.tex }, uRub: { value: data.rubber }, uGS: { value: shadow.ground.texture }, uGB: { value: shadow.bounds }, uLogo: { value: logoTex }, uLampG: { value: lampTex }, uL: { value: L }, uN: { value: N }, uLB: { value: field.box }, uField: { value: field.tex },
    uPit: { value: new T3.Vector4(T.pit.s0 - 30, T.pit.s1 + 30 + (T.pit.s1 < T.pit.s0 ? L : 0), T.pit.lane0, T.pit.front) }, uGridP: { value: new T3.Vector4(6, 8, 3, 20) },
    uLg: { value: logos(T) }, uKerb: { value: [new T3.Vector3(0.50, 0.022, 0.018), new T3.Vector3(0.62, 0.61, 0.58), new T3.Vector3(0.05, 0.36, 0.035), new T3.Vector3(0.62, 0.61, 0.58)] } };

  // смуга траси: поперечні ряди через 1 м, стовпці — де міняється поверхня; бордюр трохи піднятий
  const cols = [-1, -0.55, 'kR2', 'kR1', 'kR0', -3, 0, 3, 'kL0', 'kL1', 'kL2', 0.55, 1], C = cols.length, pos = new Float32Array((N + 1) * C * 3), sd = new Float32Array((N + 1) * C * 2), idx = new Uint32Array(N * (C - 1) * 6);
  for (let i = 0; i <= N; i++) { const j = i % N, s = i * T.ds, wl = T.wallL[j] + 1.3, wr = T.wallR[j] + 1.3; cols.forEach((c, k) => { let d, y = 0; if (typeof c === 'string') { const sg = c[1] === 'L' ? 1 : -1, q = +c[2], e = sg > 0 ? T.kerbL[j] : T.kerbR[j]; d = sg * (6.5 + [0.02, 0.95, 1.55][q]); y = e * [0, 0.045, 0][q]; } else if (Math.abs(c) === 3) d = c; else if (c === 0) d = 0; else { const w = c > 0 ? wl : wr; d = Math.sign(c) * (Math.abs(c) === 1 ? w : 8.3 + (w - 8.3) * 0.4); }
      const p = (i * C + k); pos[p * 3] = T.x[j] + T.nx[j] * d; pos[p * 3 + 1] = y; pos[p * 3 + 2] = T.z[j] + T.nz[j] * d; sd[p * 2] = s; sd[p * 2 + 1] = d; if (i < N && k < C - 1) { const o = (i * (C - 1) + k) * 6, a = p, b = p + 1, e = p + C, f = p + C + 1; idx.set([a, e, b, b, e, f], o); } }); }
  const chunks = [], CH = 24, per = Math.ceil(N / CH), g0 = new T3.BufferGeometry(); g0.setAttribute('position', new T3.BufferAttribute(pos, 3)); g0.setAttribute('aSD', new T3.BufferAttribute(sd, 2));
  const VS = `in vec3 position; in vec2 aSD; out vec3 vP; out vec2 vSD; void main() { vP = position; vSD = aSD; gl_Position = projectionMatrix * (viewMatrix * vec4(position, 1.)); }`;
  const track = mat({ vs: VS, uniforms: U, fsHead: COMMON, side: T3.DoubleSide, fs: `in vec3 vP; in vec2 vSD; layout(location = 0) out vec4 o;
  void main() {
    vec3 V = normalize(cameraPosition - vP); vec2 p = vP.xz; float s = vSD.x, d = vSD.y, ad = abs(d); vec2 fw = fwidth(vSD); if (fw.x > 100.) fw.x = .1; float wd = fw.y * .7 + .002, ws = fw.x * .7 + .002; bool lf = d > 0.;
    vec4 a = td(s, 0.), k = td(s, 1.), g = td(s, 2.), e = td(s, 3.); float kerb = lf ? k.x : k.y, gravel = lf ? g.x : g.y, paint = lf ? g.z : g.w, asph = lf ? e.x : e.y, wall = lf ? a.y : a.z; foot(p); vec3 wear = mac(p, 5.3), wear2 = mac(p, 1.9);
    Surf A = asphalt(p); vec3 N0 = vec3(0, 1, 0);
#ifndef CALM
    // шви укладання й латки асфальту
    float seam = (1. - smoothstep(0., .035 + wd, abs(ad - 2.25))) + .7 * (1. - smoothstep(0., .02 + ws, abs(fract(s / 191.7 + .3) - .5) * 191.7)); A.c *= 1. - .22 * seam * (.5 + wear.r); float patch_ = step(.62, hash12(vec2(floor(s / 47.), floor((d + 6.75) / 4.5)))) * step(ad, 6.75); A.c *= 1. - .13 * patch_;
#endif
    // гума: темна гладка смуга там, де справді їдуть; поза нею — світліший пил і гумова крихта
    float rub = texture(uRub, vec2(s / uL + .5 / uN, (d + 8.) / 16.)).r * smoothstep(7.4, 6.2, ad); float grain = .72 + .5 * (wear2.g - .5) + .3 * (wear.b - .5); rub = sat(rub * grain * 1.12);
#ifdef CALM
    A.c *= 1.55; { float q = (d - a.w) / 1.5; A.c *= 1. - .40 * exp(-q * q) * step(ad, 6.5); }   // полотно світліше, а траєкторія — одна м'яка темна смуга замість окремих слідів
#endif
    A.c = mix(A.c, vec3(.0135, .0132, .0140), rub * .62); A.r = mix(A.r, .56, rub * .75); A.spec = mix(A.spec, .58, rub); A.n *= 1. - .35 * rub;
    float off = smoothstep(.25, .0, rub) * step(ad, 6.5); A.c *= 1. + .16 * off * wear.g * 2.;
#ifndef CALM
    // сліди гальмування: довгі темні штрихи перед поворотами
    { float lane = floor((d + 8.) / .33), h = hash12(vec2(lane, floor(s / 58.))), h2 = hash12(vec2(lane * 3.1, floor(s / 58.) + 9.)); float st = fract(s / 58.); float m = band(st, h * .5, h * .5 + .16 + .3 * h2, .03) * step(.72, h2 + k.z * .35) * band(fract((d + 8.) / .33), .16, .84, .12 + wd * 3.); A.c *= 1. - .42 * m * k.z * step(ad, 6.3); }
#endif
    // решітка: сліди старту й розмітка місць
    float sg = uL - s; if (sg < 175. && sg > .5) { float q = (sg - uGridP.x) / uGridP.y; float slot = floor(q + .5), side = mod(slot, 2.) < .5 ? 1. : -1.; if (slot >= 0. && slot < uGridP.w) { float x = d - side * uGridP.z, y = (sg - uGridP.x) - slot * uGridP.y; float front = -2.85;   // y > 0 — далі від лінії старту
          float ln = band(y, front - .07, front + .07, ws) * band(abs(x), -1., 1.32, wd) + band(y, front, front + 1.0, ws) * band(abs(x), 1.18, 1.32, wd); A = paintS(A, vec3(.60), sat(ln), wear2.g); }
        for (float i = 0.; i < 2.; i++) { float sl = floor(q) + i, sd2 = mod(sl, 2.) < .5 ? 1. : -1.; float y2 = sg - uGridP.x - sl * uGridP.y; float x2 = d - sd2 * uGridP.z; float tr = band(abs(x2), .60, 1.0, .05 + wd) * smoothstep(1.2, -1., y2) * smoothstep(-26., -4., y2); A.c *= 1. - .5 * tr * (.5 + wear2.r); A.r = mix(A.r, .5, tr * .5); } }
    // білі лінії по краях, лінія старту-фінішу
    float edge = band(ad, EDGE, 6.52, wd); float sl = min(s, uL - s) * (s > uL * .5 ? -1. : 1.); A = paintS(A, vec3(.62, .62, .60), edge * (.80 + .3 * wear2.g) , wear.g);
    { float y = sl + .6, m = band(y, 0., 1.2, ws) * step(ad, 6.36); vec2 c = floor(vec2(y / .4, (d + 6.4) / .4)); float ch = mod(c.x + c.y, 2.); float aa = sat(max(fw.x, fw.y) / .4); A = paintS(A, mix(mix(vec3(.022), vec3(.66), ch), vec3(.33), smoothstep(.3, .9, aa)), m, wear2.g); }
    Surf S = A;
    // за межею полотна
    if (ad > 6.45) {
      float w0 = 6.52, kw = kerb * 1.5, x = ad - w0; float ed = .16 * (wear.r - .5) + .10 * (wear2.b - .5), hard = max(max(asph, smoothstep(.45, .55, paint)), 1. - smoothstep(1.5, 1.62 + wd, x + ed * .15)); Surf B = A;
      if (hard < .995) { B = grassS(p, V, sign(sin(s * 1.047)) * .5 + sign(sin(ad * 1.257)) * .3);
      if (gravel > .01) { Surf Gv = layer(2., p, 2.6, .9); Surf G2 = layer(2., mat2(.92, .39, -.39, .92) * p + 7.3, 6.1, .6); float far_ = smoothstep(.01, .05, fw.y); Gv.c = mix(Gv.c, G2.c, .35 + .3 * far_); vec3 gw = vec3(mac(p, 23.).r, mac(p.yx, 61.).b, 0.); Gv.c = mix(Gv.c, vec3(dot(Gv.c, vec3(.33))) * vec3(1.18, 1.02, .80), .35) * (.62 + .42 * gw.x + .34 * gw.y); Gv.spec = .5; float ph = (ad * .92 + s * .30 + gw.x * 3.4 + gw.y * 2.) * 7.5, rake = sin(ph) * (.35 + .65 * wear2.b);
#ifdef CALM
        far_ = 1.;   // без борозен
#endif
        Gv.n += vec2(rake * .11) * (1. - far_); Gv.c *= 1. + .05 * cos(ph) * (1. - far_); B = mixS(B, Gv, smoothstep(.45, .55, gravel + ed * .5) * smoothstep(2.6, 3.1, x + ed)); } }
      if (hard > .005) { Surf R = A; R.c *= 1.12;
      if (paint > .01) { float k = smoothstep(.45, .6, paint); R = paintS(R, vec3(.022, .150, .034), band(x, 1.75, 3.9, wd) * k * .94, wear.g); R = paintS(R, vec3(.46, .47, .45), band(x, 3.9, 4.08, wd) * k * .9, wear2.g); R = paintS(R, vec3(.030, .115, .042), band(x, 13.2, 14.6, wd) * k * .8, wear.g); R = paintS(R, vec3(.40, .41, .39), band(x, 15.1, 15.55, wd) * k * .75, wear2.g);
        for (int q = 0; q < 4; q++) { vec4 l = uLg[q]; vec2 e = p - l.xy; float cs = cos(l.z), sn = sin(l.z); vec2 u = vec2(e.x * cs + e.y * sn, -e.x * sn + e.y * cs) / vec2(l.w, l.w * .125) * .5 + .5; if (all(greaterThan(u, vec2(0))) && all(lessThan(u, vec2(1)))) { float t = textureGrad(uLogo, u, vec2(gX.x * cs + gX.y * sn, -gX.x * sn + gX.y * cs) / vec2(l.w, l.w * .125) * .5, vec2(gY.x * cs + gY.y * sn, -gY.x * sn + gY.y * cs) / vec2(l.w, l.w * .125) * .5).r; R = paintS(R, vec3(.52, .53, .51), t * .9, wear2.g); } } }
      B = mixS(B, R, hard); }
      // бордюр
      if (kerb > .02) { float in_ = band(x, .0, 1.5, wd) * smoothstep(.3, .55, kerb); float per = KPER, t = fract(s / per / 2.), q = band(t, .0, .5, ws / per / 2. + .004) + (1. - smoothstep(0., .004, t)); bool alt = mod(floor(s / 460.) , 2.) > .5; vec3 kc = mix(uKerb[1], alt ? uKerb[2] : uKerb[0], sat(q)); kc = mix(kc, (uKerb[1] + uKerb[0]) * .5, smoothstep(.5, 1.6, fw.x / per)); Surf K = A; K.c = kc * (.82 + .3 * wear2.g); K.c = mix(K.c, vec3(.02), sat(rub * .8 + .30 * smoothstep(.9, .0, x) * wear.r)); K.r = .55; K.n = A.n * .4; float saw = fract(s / .5), sl2 = (saw - .5) * smoothstep(.6, .0, fw.x); 
#ifndef CALM
        K.n += sl2 * .11; K.c *= 1. - .35 * smoothstep(.86, 1., saw) * smoothstep(.3, .0, fw.x);
#endif
        N0 = normalize(vec3(0, 1, 0)); B = mixS(B, K, in_); }
      // напис на вильоті
      S = mixS(S, B, smoothstep(6.52 - wd, 6.52 + wd, ad)); }
    float ao = 1. - .55 * exp(-abs(wall - ad) * 1.6); vec3 c = shadeGround(S, vP, V, N0, ao, 1.); o = outc(fog(c, vP)); }` });
  const group = new T3.Group(); group.name = 'ground';
  for (let c = 0; c < CH; c++) { const a = c * per, b = Math.min(N, a + per); if (a >= b) break; const g = new T3.BufferGeometry(); g.setAttribute('position', g0.attributes.position); g.setAttribute('aSD', g0.attributes.aSD); g.setIndex(new T3.BufferAttribute(idx.slice(a * (C - 1) * 6, b * (C - 1) * 6), 1)); const m = Math.floor((a + b) / 2) % N; let r = 0; for (let i = a; i <= b; i += 4) r = Math.max(r, Math.hypot(T.x[i % N] - T.x[m], T.z[i % N] - T.z[m])); g.boundingSphere = new T3.Sphere(new T3.Vector3(T.x[m], 0, T.z[m]), r + 42); const q = new T3.Mesh(g, track); q.renderOrder = 4; q.matrixAutoUpdate = false; group.add(q); chunks.push(q); }

  // луг до обрію, під'їзна дорога вздовж стінок, піт-лейн і паддок
  const pl = new T3.PlaneGeometry(9000, 9000, 60, 60); pl.rotateX(-Math.PI / 2); const land = mat({ uniforms: U, fsHead: COMMON + 'uniform sampler2D uField;', vs: `in vec3 position; out vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * (viewMatrix * vec4(position.x, -.035, position.z, 1.)); }`, fs: `in vec3 vP; layout(location = 0) out vec4 o;
  void main() { vec2 p = vP.xz, u = (p - uLB.xy) * uLB.zw; float f = 60.; if (all(greaterThan(u, vec2(.002))) && all(lessThan(u, vec2(.998)))) f = texture(uField, u).r; if (f < -.7) discard;
    foot(p); vec3 V = normalize(cameraPosition - vP); vec3 wear = mac(p, 5.3); float ed = (wear.r - .5) * .5, w = fwidth(f) + .02; Surf S = grassS(p, V, 0.); vec3 far = vec3(mac(p, 611.).b, mac(p.yx, 251.).r, 0.); S.c = mix(S.c, S.c * vec3(1.35, 1.05, .70), smoothstep(.45, .75, far.x) * .8); S.c *= .8 + .4 * far.y;
    // під'їзна дорога
    float road = band(f, 6., 11.5, w), shd = band(f + ed, 5.2, 12.3, .2 + w); if (shd > .005) { Surf Gv = layer(2., p, 2., .8); Gv.c *= .6; S = mixS(S, Gv, shd * .75); } if (road > .005) { Surf R = asphalt(p + 77.); R.c *= 1.25; S = mixS(S, R, road); }
    // бокси: піт-лейн, плити перед гаражами, паддок
    bool pitX = p.x > -300. && p.x < 268. && p.y > 9. && p.y < 105.; if (pitX) { float z = p.y, wx = fwidth(p.x) + .003, wz = fwidth(z) + .003; float inX = smoothstep(-300., -299., p.x) * (1. - smoothstep(267., 268., p.x)); float lane = band(z, 9.4, 23.2, wz) * inX; Surf Pl = asphalt(p + 13.); Pl.c *= 1.05; float ap = band(z, 17.2, 23.2, wz); Pl.c = mix(Pl.c, vec3(.17, .165, .155) * (.8 + .4 * wear.g), ap); float ln = band(z, 17.05, 17.2, wz) + band(z, 11.0, 11.15, wz); float bx = fract((p.x + 210.) / 20.); ln += band(z, 17.2, 22.6, wz) * (1. - smoothstep(.0, .0045 + wx / 20., abs(bx - .5) )) ; Pl = paintS(Pl, vec3(.6), sat(ln), wear.g);
      float slab = max(1. - smoothstep(.0, .02 + wx, abs(fract(p.x / 4.) - .5) * 4.), 1. - smoothstep(.0, .02 + wz, abs(fract(z / 4.) - .5) * 4.)) * ap; Pl.c *= 1. - .25 * slab; S = mixS(S, Pl, lane); float pad = band(z, 38., 104., .3) * band(p.x, -235., 226., .3); Surf Pd = asphalt(p + 5.); Pd.c *= 1.35; float pk = (1. - smoothstep(.0, .09 + wx, abs(fract(p.x / 12.) - .5) * 12.)) * band(z, 46., 60., .1); Pd = paintS(Pd, vec3(.5), pk * .8, wear.g); S = mixS(S, Pd, pad); }
    // асфальт за головною трибуною
    { float q = band(p.x, -345., 290., .4) * band(p.y, -64., -9., .3); if (q > .005) { Surf Q = asphalt(p + 9.); Q.c *= 1.4; S = mixS(S, Q, q * smoothstep(-.3, .0, f)); } }
    float ao = 1. - .5 * exp(-abs(f) * 1.6); vec3 c = shadeGround(S, vP, V, vec3(0, 1, 0), ao, 1.); o = outc(fog(c, vP)); }` });
  const lm = new T3.Mesh(pl, land); lm.frustumCulled = false; lm.matrixAutoUpdate = false; lm.renderOrder = 5;   // земля після всього, що її закриває
  group.add(lm); return { group, track, land, uniforms: U, field };
}

// смуга шарів «один під одним» → масив текстур
export async function loadStrip(url, layers, { srgb = false, aniso = 16 } = {}) {
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }), s = im.width, cv = document.createElement('canvas'); cv.width = s; cv.height = s * layers; const c = cv.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' }); c.drawImage(im, 0, 0);
  const d = new Uint8Array(c.getImageData(0, 0, s, s * layers).data.buffer), t = new T3.DataArrayTexture(d, s, s, layers); t.format = T3.RGBAFormat; t.type = T3.UnsignedByteType; t.wrapS = t.wrapT = T3.RepeatWrapping; t.minFilter = T3.LinearMipmapLinearFilter; t.magFilter = T3.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t;
}
