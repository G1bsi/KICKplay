/* ══════════════════════════════════════════════════════════════
   render/cars.js — болiди: інстанси за рівнями деталізації, один шейдер на всі матеріали моделі (лак, карбон, гума, метал, скло, тканина),
   наклони кузова, колеса, стоп-вогонь; тіні й контактне затемнення під машиною.
   Стан кожної машини — 4 вектори uCar[i*4…]: (x, підйом, z, курс) · (тангаж, крен, кермо, оберт передніх коліс) · (попередні x, z, курс, швидкість) · (команда, вогонь, розжарені гальма, оберт задніх коліс).
   Аварія — uDm[i]: (крило 0…1, підвіска 0…1, бік ±1, видимість 0…1): крило гнеться й відламується, колесо вивертає, розбита машина тане.
   ══════════════════════════════════════════════════════════════ */
import { G, HEAD, mat } from './glsl.js';
const T3 = window.THREE;
export const MAXC = 20;

const CARV = `in vec3 position, normal; in vec2 uv; in vec4 aData; in float aI; uniform vec4 uCar[${MAXC * 4}], uDm[${MAXC}]; uniform float uScale; uniform vec4 uWF, uWR, uHPv, uSTv;
mat2 r2(float a) { float s = sin(a), c = cos(a); return mat2(c, s, -s, c); }
// точка моделі → світ; k = 0 — цей кадр, 1 — попередній
void place(int i, int w, inout vec3 p, inout vec3 n, float k) {
  vec4 a = uCar[i * 4], b = uCar[i * 4 + 1], c = uCar[i * 4 + 2]; float yaw = mix(a.w, c.z, k); vec2 at = mix(a.xz, c.xy, k);
  vec4 g = uDm[i];
  if (w == 0 && g.x > .1 && p.z > 2.14 && p.y < .37) {   // переднє крило: гнеться назад і вниз, далі відламується — спершу з боку удару
    float s = p.x * g.z > 0. ? 1. : .35, e = clamp(g.x * (.55 + .6 * s), 0., 1.), ax = abs(p.x), l = mix(1.2, .27, smoothstep(.55, .78, e)) + .03 * sin(p.z * 41. + g.z * 2.);
    p.z -= e * ax * ax * .22; p.y -= e * ax * .10; p.y += e * .035 * sin(p.x * 9. + p.z * 7.); if (ax > l) p.x = sign(p.x) * l; p.y = max(p.y, .02); }
  if (w == 5) { mat2 q = r2(-b.z * 1.1); p.xz = q * p.xz; n.xz = q * n.xz; mat2 h = r2(b.y * 2.5); p.xy = h * p.xy; n.xy = h * n.xy; p += uHPv.xyz; }   // голова дивиться в поворот
  if (w == 6) { mat2 q = r2(-b.z * 2.6), h = r2(uSTv.w); p.xy = q * p.xy; n.xy = q * n.xy; p.yz = h * p.yz; n.yz = h * n.yz; p += uSTv.xyz; }   // кермо: навколо колонки, потім нахил
  if (w > 0 && w < 5) { float lf = (w == 1 || w == 3) ? 1. : -1.; bool fr = w < 3; vec4 h = fr ? uWF : uWR; float sp = (fr ? b.w : uCar[i * 4 + 3].w) * lf; mat2 m = r2(sp); p.yz = m * p.yz; n.yz = m * n.yz; if (lf < 0.) { p.xz = -p.xz; n.xz = -n.xz; } if (fr) { mat2 q = r2(-b.z); p.xz = q * p.xz; n.xz = q * n.xz; }
    float k = smoothstep(.3, 1., g.y) * (lf == g.z ? 1. : .12) * (fr ? 1. : .4); if (k > .01) { mat2 q = r2(k * .52 * lf), y = r2(-k * .42 * lf); p.xy = q * p.xy; n.xy = q * n.xy; p.xz = y * p.xz; n.xz = y * n.xz; p.x += lf * k * .07; p.z -= k * .10; }
    p += vec3(h.x * lf, h.y, h.z); }
  else { vec3 o = vec3(0., .25, 0.); p -= o; mat2 m = r2(b.x), q = r2(b.y); p.yz = m * p.yz; n.yz = m * n.yz; p.xy = q * p.xy; n.xy = q * n.xy; p += o; p.y += a.y; }
  mat2 y = r2(-yaw); p.xz = y * p.xz; n.xz = y * n.xz; p.x += at.x; p.z += at.y; }
`;

export class Cars {
  constructor({ geo, meta }, livery, textures) {
    this.meta = meta; this.group = new T3.Group(); this.group.name = 'cars'; this.shadowScene = new T3.Scene(); this.parts = []; const F = meta.wheels.front, R = meta.wheels.rear;
    this.state = Array.from({ length: MAXC * 4 }, () => new T3.Vector4()); this.dm = Array.from({ length: MAXC }, () => new T3.Vector4(0, 0, 1, 1)); this.uTeamCount = 10;
    const U = this.U = Object.assign({ uCar: { value: this.state }, uDm: { value: this.dm }, uScale: { value: meta.scale }, uWF: { value: new T3.Vector4(F.x, F.y, F.z, F.r) }, uWR: { value: new T3.Vector4(R.x, R.y, R.z, R.r) }, uHPv: { value: new T3.Vector4(...(meta.mounts.helmetPivot || [0, 0.626, 0]), 0) }, uSTv: { value: new T3.Vector4(...(meta.mounts.steer || [0, 0.59, 0.4]), meta.steerTilt || 0) }, uDecT: { value: textures.team }, uDecP: { value: textures.personal } }, livery.uniforms || {});
    this.main = mat({ uniforms: Object.assign({ uEnv: G.uEnv }, U), side: T3.DoubleSide, vsHead: CARV, vs: `out vec3 vP, vO, vN, vNo; out vec2 vUv; out float vAo; flat out vec3 vId; flat out vec4 vS, vDm;
      void main() { int i = int(mod(aI, 32.) + .5), w = int(aI / 32. + .01); vec3 p = position * uScale, n = normal; vO = p; vNo = n; place(i, w, p, n, 0.); vP = p; vN = n; vUv = uv; vDm = uDm[i]; vAo = aData.x / 255.; vId = vec3(aData.y, aData.z, float(w < 5 ? w : 0)); vS = vec4(uCar[i * 4 + 3].xyz, float(i)); vS.w = float(i) + min(uCar[i * 4 + 2].w, 99.) * .01 * .999; gl_Position = projectionMatrix * (viewMatrix * vec4(p, 1.)); }`,
      fsHead: `uniform samplerCube uEnv; uniform sampler2DArray uDecT, uDecP;\n${livery.glsl}\n`, fs: CARF });
    this.depth = new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, side: T3.DoubleSide, uniforms: Object.assign({ uVP: { value: new T3.Matrix4() } }, { uCar: U.uCar, uDm: U.uDm, uScale: U.uScale, uWF: U.uWF, uWR: U.uWR, uHPv: U.uHPv, uSTv: U.uSTv }), vertexShader: HEAD + CARV + `uniform mat4 uVP; void main() { int i = int(mod(aI, 32.) + .5), w = int(aI / 32. + .01); vec3 p = position * uScale, n = normal; place(i, w, p, n, 0.); gl_Position = uVP * vec4(p, 1.); }`, fragmentShader: 'precision mediump float; out vec4 o; void main() { o = vec4(1.); }' });
    this.vel = new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, side: T3.DoubleSide, uniforms: Object.assign({ uPVP: { value: new T3.Matrix4() } }, { uCar: U.uCar, uDm: U.uDm, uScale: U.uScale, uWF: U.uWF, uWR: U.uWR, uHPv: U.uHPv, uSTv: U.uSTv }), vertexShader: HEAD + `uniform mat4 viewMatrix, projectionMatrix, uPVP;` + CARV + `out vec4 vA, vB; void main() { int i = int(mod(aI, 32.) + .5), w = int(aI / 32. + .01); vec3 p = position * uScale, n = normal, q = p, m = n; place(i, w, p, n, 0.); place(i, w, q, m, 1.); vA = projectionMatrix * viewMatrix * vec4(p, 1.); vB = uPVP * vec4(q, 1.); gl_Position = vA; }`,
      fragmentShader: HEAD + `in vec4 vA, vB; layout(location = 0) out vec4 o; void main() { o = vec4((vA.xy / vA.w - vB.xy / vB.w) * .5, vA.w, 1.); }` });   // зсув на екрані за кадр (частки екрана) і відстань
    this.velScene = new T3.Scene();
    const part = (name, lod, wheels) => { const g0 = geo[name]; if (!g0) return; const g = new T3.InstancedBufferGeometry(); for (const k in g0.attributes) g.setAttribute(k, g0.attributes[k]); g.setIndex(g0.index); const cap = MAXC * (wheels ? 2 : 1), a = new T3.InstancedBufferAttribute(new Float32Array(cap), 1); a.setUsage(T3.DynamicDrawUsage); g.setAttribute('aI', a); g.instanceCount = 0;
      const mk = (m, sc) => { const q = new T3.Mesh(g, m); q.frustumCulled = false; q.matrixAutoUpdate = false; q.name = name; sc.add(q); return q; }; mk(this.main, this.group); if (lod < 2) mk(this.vel, this.velScene); const P = { name, lod, wheels, head: /helmet/.test(name), g, a, n: 0 }; if (lod === 1) mk(this.depth, this.shadowScene); this.parts.push(P); };
    for (const l of [0, 1, 2]) { part(`L${l}_body`, l); part(`L${l}_wheelF`, l, [1, 2]); part(`L${l}_wheelR`, l, [3, 4]); part(`L${l}_helmet`, l, [5]); part(`L${l}_steer`, l, [6]); }
    // контактна тінь під машиною
    const q = new T3.PlaneGeometry(3, 7); q.rotateX(-Math.PI / 2); const cg = new T3.InstancedBufferGeometry(); cg.setAttribute('position', q.attributes.position); cg.setAttribute('uv', q.attributes.uv); cg.setIndex(q.index); this.blobI = new T3.InstancedBufferAttribute(new Float32Array(MAXC), 1); cg.setAttribute('aI', this.blobI); cg.instanceCount = 0;
    this.blob = new T3.Mesh(cg, new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, transparent: true, depthWrite: false, blending: T3.CustomBlending, blendEquation: T3.AddEquation, blendSrc: T3.ZeroFactor, blendDst: T3.SrcColorFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uCar: U.uCar, uT: { value: textures.shadow } },
      vertexShader: HEAD + `uniform mat4 viewMatrix, projectionMatrix; uniform vec4 uCar[${MAXC * 4}]; in vec3 position; in vec2 uv; in float aI; out vec2 vUv; void main() { int i = int(aI + .5); vec4 a = uCar[i * 4]; float s = sin(a.w), c = cos(a.w); vec3 p = vec3(a.x + position.x * c + position.z * s, .012, a.z - position.x * s + position.z * c); vUv = vec2(position.z / 7. + .5, position.x / 3. + .5); gl_Position = projectionMatrix * (viewMatrix * vec4(p, 1.)); }`,
      fragmentShader: HEAD + `uniform sampler2D uT; in vec2 vUv; layout(location = 0) out vec4 o; void main() { vec2 e = smoothstep(vec2(0), vec2(.06, .1), vUv) * smoothstep(vec2(0), vec2(.06, .1), 1. - vUv); float a = texture(uT, vUv).r; o = vec4(vec3(mix(1., a, e.x * e.y)), 1.); }` })); this.blob.frustumCulled = false; this.blob.renderOrder = 8; this.group.add(this.blob);
  }
  // rows: [{ i, team, x, z, yaw, heave, pitch, roll, steer, spinF, spinR, px, pz, pyaw, v, light, brake }], lodOf(row) → 0 | 1 | 2 | -1
  update(rows, lodOf) {
    for (const P of this.parts) P.n = 0; let b = 0;
    for (const r of rows) { const S = this.state, k = r.i * 4; const ds = r.dS || 0, dk = ds > 0.3 ? (ds - 0.3) / 0.7 : 0, sd = r.pull < 0 ? -1 : 1; this.dm[r.i].set(r.dF || 0, ds, sd, r.fade == null ? 1 : r.fade); S[k].set(r.x, (r.heave || 0) - dk * 0.03, r.z, r.yaw); S[k + 1].set((r.pitch || 0) + dk * 0.012, (r.roll || 0) - sd * dk * 0.03, r.steer || 0, (r.spinF || 0) % (2 * Math.PI)); S[k + 2].set(r.px, r.pz, r.pyaw, r.v || 0); S[k + 3].set(r.team, r.light || 0, r.brake || 0, (r.spinR || 0) % (2 * Math.PI)); const l = lodOf(r); if (l >= 0 && !(r.fade < 0.5)) this.blobI.array[b++] = r.i;
      for (const P of this.parts) { if (P.lod !== l || (r.noHead && P.head)) continue; if (P.wheels) for (const w of P.wheels) P.a.array[P.n++] = r.i + 32 * w; else P.a.array[P.n++] = r.i; } }
    for (const P of this.parts) { P.g.instanceCount = P.n; P.a.needsUpdate = true; } this.blob.geometry.instanceCount = b; this.blobI.needsUpdate = true; this.rows = rows;
  }
  // для карти тіні — усі машини середньою моделлю
  shadowRows(idx) { this._keep = this.parts.map(P => [P.n, P.a.array.slice(0, P.n)]); for (const P of this.parts) if (P.lod === 1) { let n = 0; for (const i of idx) { if (P.wheels) for (const w of P.wheels) P.a.array[n++] = i + 32 * w; else P.a.array[n++] = i; } P.g.instanceCount = n; P.a.needsUpdate = true; } }
  restoreRows() { this.parts.forEach((P, k) => { const [n, a] = this._keep[k]; P.a.array.set(a); P.n = n; P.g.instanceCount = n; P.a.needsUpdate = true; }); }
}

const CARF = `in vec3 vP, vO, vN, vNo; in vec2 vUv; in float vAo; flat in vec3 vId; flat in vec4 vS, vDm; layout(location = 0) out vec4 o;
vec3 envC(vec3 R, float r) { return textureLod(uEnv, R, r * uEnvL).rgb; }
vec4 decal(vec2 uv, float car, float team) { if (uv.x + uv.y < .0008) return vec4(0); vec2 dx = dFdx(uv), dy = dFdy(uv); vec4 c = uv.y < .75 ? textureGrad(uDecT, vec3(uv.x, uv.y / .75, team), dx * vec2(1., 1.3333), dy * vec2(1., 1.3333)) : textureGrad(uDecP, vec3(uv.x, (uv.y - .75) * 4., car), dx * vec2(1., 4.), dy * vec2(1., 4.)); c.rgb = pow(c.rgb / max(c.a, .02), vec3(2.2)); return c; }
void main() {
  if (vDm.w < 1. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > vDm.w) discard;
  int m = int(vId.x + .5); float zone = vId.y; int w = int(vId.z + .5); float car = floor(vS.w), spd = fract(vS.w) * 100.; int team = int(vS.x + .5); vec3 V = normalize(cameraPosition - vP), N = normalize(vN), No = normalize(vNo); if (!gl_FrontFacing) { N = -N; No = -No; }
  // згладжування блиску на дрібних гранях
  vec3 du = dFdx(N), dv = dFdy(N); float kr = min(.5 * (dot(du, du) + dot(dv, dv)), .18);
  vec3 col = vec3(.03), f0 = vec3(.04), em = vec3(0); float r = .5, metal = 0., coat = 0., cr = .05, ao = vAo * vAo * .35 + vAo * .65;
#ifdef CALM
  ao = .22 + .78 * ao;
#endif
 
  if (m == 0 || m == 10) { float me, ro; if (m == 0) livery(vO, No, zone, team, col, me, ro); else { float me2, ro2; livery(vO + vec3(0., .3, 0.), No, 10., team, col, me2, ro2); me = .1; ro = .3; } metal = me; r = ro; coat = 1.; cr = .045; }
  else if (m == 1) { vec2 q = abs(No.y) > .6 ? vO.xz : abs(No.x) > .6 ? vO.zy : vO.xy; vec2 c = q * 260.; float f = max(fwidth(c.x), fwidth(c.y)); float wv = mod(floor(c.x) + floor(c.y), 2.); wv = mix(wv, .5, smoothstep(.25, .9, f)); col = vec3(.016, .0165, .018) * (.7 + .7 * wv); r = .34 + .1 * wv; coat = .75; cr = .13; metal = .15; }
  else if (m == 2) { float R = length(vO.yz); float side = smoothstep(.355, .340, R); col = vec3(.0125) * (1. + .35 * (1. - side)); float gr = vnoise(vec2(atan(vO.y, vO.z) * 60., vO.x * 90.)); col *= .85 + .4 * gr * (1. - side); r = mix(.62, .55, side); f0 = vec3(.035); }
  else if (m == 3) { col = vec3(.34, .33, .33); metal = .9; r = .34; }
  else if (m == 4) { col = vec3(.006); r = .08; coat = 1.; cr = .02; }
  else if (m == 5) { col = vec3(.10, .004, .003); r = .25; coat = .5; em = vec3(26., .55, .22) * vS.y; }
  else if (m == 6) { col = vec3(.5); em = vec3(5.); }
  else if (m == 7) { col = vec3(.05, .052, .058); r = .85; }
  else if (m == 8) { col = vec3(.014); r = .6; }
  else if (m == 9) { col = vec3(.85); metal = 1.; r = .06; }
  else if (m == 11) { col = vec3(.01); em = vec3(.25, .9, .5) * .9; r = .2; }
  vec4 dc = decal(vUv, car, vS.x); if (m != 5 && m != 11) { col = mix(col, dc.rgb, dc.a); metal *= 1. - dc.a * .8; r = mix(r, .38, dc.a * step(float(m), 1.5)); }
#ifdef CALM
  // спокійніше: лак відбиває м'яко, карбон і протектор без візерунка (номери й кольори команд — як були)
  if (coat > 0.) cr = max(cr, .30); if (m == 1) col = vec3(.024, .025, .027); if (m == 2) col = vec3(.017); if (m == 9) { col = vec3(.30); metal = .6; } r = max(r, .42); coat *= .75;
#endif
  // подряпини й кіптява біля удару
  if (vDm.x + vDm.y > .15 && m != 5 && m != 11) { float q = max(vDm.x * smoothstep(.6, 2.4, vO.z), vDm.y * smoothstep(-2.2, 1.2, vO.z + vO.x * vDm.z * 2.) * .8), h = vnoise(vO.zy * 9. + vO.x * 5.) * .6 + vnoise(vO.zx * 31.) * .4; q = smoothstep(.75 - q * .55, 1.02 - q * .45, h); col = mix(col, vec3(.028, .026, .024), q * .8); r = mix(r, .7, q); coat *= 1. - q; metal *= 1. - q; }
  r = sqrt(sat(r * r + kr)); cr = sqrt(sat(cr * cr + kr)); vec3 dif = col * (1. - metal); f0 = mix(f0, col, metal);
  float sh = min(shStatic(vP, N, .10), shDyn(vP, N, .018)); float nl = max(dot(N, uSunDir), 0.), nv = max(dot(N, V), .02); vec3 R = reflect(-V, N); float so = sat(pow(nv + ao, exp2(-16. * r - 1.)) - 1. + ao);
  vec3 L = dif * (uSunCol * nl * sh + shIrr(N) * ao) + uSunCol * PI * sunSpec(N, V, f0, r) * sh + envC(R, r) * envBRDF(f0, r, nv) * so;
  if (coat > 0.) { float F = (.04 + .96 * pow(1. - nv, 5.)) * coat; float oc = mix(ao, 1., .35) * smoothstep(-.25, .15, ao - .22); L = L * (1. - F) + envC(R, cr) * F * oc + uSunCol * PI * sunSpec(N, V, vec3(.04), cr) * sh * coat; }
  L += em; if (m == 3 && w > 0) L += vec3(9., 1.6, .25) * vS.z * vS.z * smoothstep(.20, .08, length(vO.yz)); o = outc(fog(L, vP)); }`;
