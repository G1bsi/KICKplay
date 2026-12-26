/* ══════════════════════════════════════════════════════════════
   render/shadow.js — сонячні тіні.
   1) Світ нерухомий, сонце теж: одна велика карта глибини на все коло + заздалегідь порахована м'яка тінь на землі
      (розмиття росте з відстанню до того, що її кидає, як у справжнього сонця) — у кадрі лише одна вибірка.
   2) Машини: щокадру два квадрати (ближній — для великих планів, дальній — на весь видимий гурт) в одному атласі.
   ══════════════════════════════════════════════════════════════ */
import { G, HEAD, pass, draw, SUN } from './glsl.js';
const T3 = window.THREE;

const R = new T3.Vector3(SUN.z, 0, -SUN.x).normalize(), U = new T3.Vector3().crossVectors(SUN, R).negate(); if (U.y < 0) U.negate();   // осі світлового простору: праворуч (горизонтально) і вгору
// матриця світ → (0…1, 0…1, глибина 0…1)
function lightMat(r0, r1, u0, u1, d0, d1, out) {
  const a = 1 / (r1 - r0), b = 1 / (u1 - u0), c = -1 / (d1 - d0);
  return out.set(R.x * a, R.y * a, R.z * a, -r0 * a, U.x * b, U.y * b, U.z * b, -u0 * b, SUN.x * c, SUN.y * c, SUN.z * c, d1 * -c, 0, 0, 0, 1);
}
const BIAS = new T3.Matrix4().set(2, 0, 0, -1, 0, 2, 0, -1, 0, 0, 2, -1, 0, 0, 0, 1);

function depthTarget(w, h, raw) {
  const t = new T3.WebGLRenderTarget(w, h, { type: raw ? T3.FloatType : T3.UnsignedByteType, format: raw ? T3.RedFormat : T3.RedFormat, minFilter: T3.NearestFilter, magFilter: T3.NearestFilter, generateMipmaps: false });
  t.depthTexture = new T3.DepthTexture(w, h, T3.UnsignedIntType); t.depthTexture.compareFunction = T3.LessEqualCompare; t.depthTexture.minFilter = t.depthTexture.magFilter = T3.LinearFilter; return t;
}

/* occluders: [{ geometry, fence }] — сітки світу; bounds — межі землі для карти тіні {x0,x1,z0,z1} */
export function bakeStatic(renderer, occluders, bounds, { w = 6144, h = 2048, gw = 8192, gh = 4096, leafTex = null } = {}) {
  const box = { r0: 1e9, r1: -1e9, u0: 1e9, u1: -1e9 }; let d0 = 1e9, d1 = -1e9; const V = new T3.Vector3();
  for (const x of [bounds.x0, bounds.x1]) for (const z of [bounds.z0, bounds.z1]) for (const y of [0, 34]) { V.set(x, y, z); const r = V.dot(R), u = V.dot(U), d = V.dot(SUN); box.r0 = Math.min(box.r0, r); box.r1 = Math.max(box.r1, r); box.u0 = Math.min(box.u0, u); box.u1 = Math.max(box.u1, u); d0 = Math.min(d0, d); d1 = Math.max(d1, d); }
  d1 += 500; const M = lightMat(box.r0, box.r1, box.u0, box.u1, d0 - 20, d1, new T3.Matrix4()); G.uSSM.value.copy(M); G.uSST.value.set(1 / w, 1 / h);
  const t = depthTarget(w, h, true), sc = new T3.Scene(), cam = new T3.Camera(), VP = new T3.Matrix4().multiplyMatrices(BIAS, M);
  // k: 0 — суцільне, 1 — сітка огорожі (тінь-вуаль: лишаємо кожен шостий тексель), 2 — листя (вирізане за альфою картинки)
  const mk = k => new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, side: T3.DoubleSide, uniforms: { uVP: { value: VP }, uW: { value: leafTex } }, vertexShader: HEAD + `uniform mat4 uVP, modelMatrix; in vec3 position; in vec2 uv; ${k === 2 ? 'in vec4 aMat;' : ''} out vec3 vUv; void main() { vUv = vec3(uv.x, 1. - uv.y, ${k === 2 ? 'aMat.x' : '0.'}); gl_Position = uVP * modelMatrix * vec4(position, 1.); }`,
    fragmentShader: HEAD + `in vec3 vUv; uniform sampler2DArray uW; layout(location = 0) out vec4 o; void main() { ${['', 'vec2 g = floor(mod(gl_FragCoord.xy, vec2(3., 2.))); if (g.x + g.y > .5) discard;', 'if (texture(uW, vUv).a < .4) discard;'][k]} o = vec4(gl_FragCoord.z); }` });
  const mm = [mk(0), mk(1), leafTex ? mk(2) : mk(1)]; for (const q of occluders) { const m = new T3.Mesh(q.geometry, mm[q.fence ? 1 : q.leaf ? 2 : 0]); m.frustumCulled = false; sc.add(m); }
  const cl = renderer.getClearColor(new T3.Color()), ca = renderer.getClearAlpha(); renderer.setClearColor(0xffffff, 1); renderer.setRenderTarget(t); renderer.clear(); renderer.render(sc, cam); renderer.setRenderTarget(null); renderer.setClearColor(cl, ca);
  G.uSS.value = t.depthTexture;

  // тінь на площині y = 0: пошук того, хто затуляє → ширина півтіні → розмита вибірка. Плитками, щоб слабка відеокарта не «задумалась»
  const g = new T3.WebGLRenderTarget(gw, gh, { type: T3.UnsignedByteType, format: T3.RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter, magFilter: T3.LinearFilter, anisotropy: 8 }), W = box.r1 - box.r0, H = box.u1 - box.u0, D = d1 - d0 + 20;
  const p = pass(`uniform sampler2D uRaw; uniform mat4 uM; uniform vec4 uB; uniform vec3 uS; layout(location = 0) out vec4 o;
    float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
    void main() { vec3 P = vec3(mix(uB.x, uB.y, vUv.x), .0, mix(uB.z, uB.w, vUv.y)); vec3 c = (uM * vec4(P, 1.)).xyz; c.z -= .12 / uS.z; float a = ign(gl_FragCoord.xy) * 6.2831, b = 0., n = 0.;
      for (int i = 0; i < 40; i++) { float r = sqrt((float(i) + .5) / 40.), t = a + float(i) * 2.39996; vec2 q = c.xy + vec2(cos(t), sin(t)) * r * 1.1 / uS.xy; float z = textureLod(uRaw, q, 0.).r; if (z < c.z) { b += c.z - z; n++; } }
      if (n < .5) { o = vec4(1.); return; } float dist = b / n * uS.z, rad = clamp(dist * .0052, .04, 1.4), v = 0.;
      for (int i = 0; i < 64; i++) { float r = sqrt((float(i) + .5) / 64.), t = a + float(i) * 2.39996; vec2 q = c.xy + vec2(cos(t), sin(t)) * r * rad / uS.xy; v += step(c.z, textureLod(uRaw, q, 0.).r); } o = vec4(v / 64.); }`,
    { uRaw: { value: t.texture }, uM: { value: M }, uB: { value: new T3.Vector4(bounds.x0, bounds.x1, bounds.z0, bounds.z1) }, uS: { value: new T3.Vector3(W, H, D) } });
  g.scissorTest = true; const nx = 4, ny = 4, gl = renderer.getContext(); const old = renderer.autoClear; renderer.autoClear = false;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { g.scissor.set(x * gw / nx, y * gh / ny, gw / nx, gh / ny); draw(renderer, p, g); gl.flush(); }
  renderer.autoClear = old; g.scissorTest = false; renderer.setRenderTarget(null); p.dispose();
  return { target: t, ground: g, bounds: new T3.Vector4(bounds.x0, bounds.z0, 1 / (bounds.x1 - bounds.x0), 1 / (bounds.z1 - bounds.z0)) };
}

/* динамічні тіні машин. render(scene) — сцена лише з машинами (матеріали глибини); центри й радіуси квадратів рахує fit() */
export class CarShadow {
  constructor(size = 2048) { this.size = size; this.t = depthTarget(size * 2, size, false); this.cam = [new T3.Camera(), new T3.Camera()]; this.vp = [new T3.Matrix4(), new T3.Matrix4()]; G.uDS.value = this.t.depthTexture; G.uDST.value.set(1 / (size * 2), 1 / size); }
  // pts — [Vector3 центр машини…], k — який квадрат; тінь видовжена, тож квадрат охоплює і машину, і її тінь (сама тінь лежить на тих самих променях — у світлових осях це ті самі координати)
  fit(k, pts, pad = 3.3) {
    let r0 = 1e9, r1 = -1e9, u0 = 1e9, u1 = -1e9, d0 = 1e9, d1 = -1e9; for (const p of pts) { const r = p.dot(R), u = p.x * U.x + 0.5 * U.y + p.z * U.z, d = p.dot(SUN); r0 = Math.min(r0, r); r1 = Math.max(r1, r); u0 = Math.min(u0, u); u1 = Math.max(u1, u); d0 = Math.min(d0, d); d1 = Math.max(d1, d); }
    if (r1 < r0) { r0 = r1 = u0 = u1 = d0 = d1 = 1e5; } const pu = 1.35; const M = lightMat(r0 - pad, r1 + pad, u0 - pu, u1 + pu, d0 - 60, d1 + 12, G.uDSM.value[k]); this.vp[k].multiplyMatrices(BIAS, M);
  }
  render(renderer, scene, setVP, only = 2) {   // only = 1 — лише ближній квадрат
    const s = this.size, cl = renderer.getClearColor(new T3.Color()), ca = renderer.getClearAlpha(), au = renderer.autoClear; renderer.setClearColor(0xffffff, 1); renderer.autoClear = false; this.t.viewport.set(0, 0, s * 2, s); renderer.setRenderTarget(this.t); renderer.clear();
    for (let k = 0; k < only; k++) { this.t.viewport.set(k * s, 0, s, s); renderer.setRenderTarget(this.t); setVP(this.vp[k]); renderer.render(scene, this.cam[k]); }
    renderer.autoClear = au; renderer.setClearColor(cl, ca); renderer.setRenderTarget(null); G.uDSOn.value = 1;
  }
}
