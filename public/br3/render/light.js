/* ══════════════════════════════════════════════════════════════
   render/light.js — розсіяне світло острова. Усе рахується один раз у Stage.warm(), далі шейдери лише читають (topAt, ambX у glsl.js).
     houseMap(W)            — «який будинок у цій клітинці», 1000×1000, номер + 1;
     await roomLight(W, bin) — запечене світло кімнат (build/lightgrid.js + data/light.bin) у двох текстурах; без файла скрізь рівне тьмяне світло;
     bakeTop(R, shadow, o)  — видимість неба: острів малюється з 48 напрямків неба тією ж косою проєкцією, що й сонячна тінь, і для кожного квадратного метра на чотирьох висотах (0,3 · 2,1 · 6,2 · 15 м над землею)
                              складається, скільки неба видно і з якого боку воно відкрите. Тому крони, ґанки, паркани, сусідні будинки затіняють так, як справді стоять. Разом із нею — яка частка землі поруч на сонці (відбите світло).
   ══════════════════════════════════════════════════════════════ */
import { G, pass, draw, rt, LITE } from './glsl.js';
import { oblique, depthTarget } from './shadow.js';
import { setLight } from '../build/lightgrid.js'; import { one } from '../build/pool.js';
const T3 = window.THREE;

export function houseMap(W) {
  const N = 1000, m = new Uint16Array(N * N), best = new Float32Array(N * N).fill(-1);
  W.B.forEach((b, i) => { const hx = b.e.W * .625 + .75, hz = b.e.D * .625 + .75, r = Math.hypot(hx, hz) + 1; for (let z = Math.max(0, Math.floor(b.z - r)); z <= Math.min(N - 1, b.z + r); z++) for (let x = Math.max(0, Math.floor(b.x - r)); x <= Math.min(N - 1, b.x + r); x++) {
    const dx = x + .5 - b.x, dz = z + .5 - b.z, lx = b.c * dx - b.s * dz, lz = b.s * dx + b.c * dz, d = Math.min(hx - Math.abs(lx), hz - Math.abs(lz)) + .7; if (d > 0 && d > best[z * N + x]) { best[z * N + x] = d; m[z * N + x] = i + 1; } } });
  const t = new T3.DataTexture(m, N, N, T3.RedIntegerFormat, T3.UnsignedShortType); t.internalFormat = 'R16UI'; t.minFilter = t.magFilter = T3.NearestFilter; t.unpackAlignment = 1; t.needsUpdate = true; G.uHMap.value = t; return m;
}
export async function roomLight(W, bin) {
  let b8 = null; if (bin && setLight) try { b8 = await bin; setLight(W, b8); } catch (e) { b8 = null; console.warn('світло кімнат: рівне, бо', e.message); }
  const A = await one('light', { bin: b8 }), t = new T3.Data3DTexture(A.data, A.w, A.h, A.d); t.format = T3.RGBAFormat; t.type = T3.UnsignedByteType; t.minFilter = t.magFilter = T3.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T3.ClampToEdgeWrapping; t.unpackAlignment = 1; t.needsUpdate = true; G.uLgt.value = t;
  const b = new T3.DataTexture(A.table, Math.max(1, A.n), 2, T3.RGBAFormat, T3.FloatType); b.minFilter = b.magFilter = T3.NearestFilter; b.needsUpdate = true; G.uLgtT.value = b; return { bytes: A.data.length };
}

const YL = 'float yl(float l) { return (exp2(.31 + 1.13 * l) - 1.) / .8; }\n';   // висота шару l над землею; обернена — у topAt
const ACC = YL + `uniform sampler2DShadow uD; uniform vec4 uM, uZ, uW; uniform vec3 uDir; layout(location = 0) out vec4 o;
void main() { vec2 t = vUv * 2.; ivec2 c = ivec2(t); vec2 p = fract(t) * 1000.; float y = hgt(p) + yl(float(c.x + c.y * 2)); vec2 q = (vec2(p.x - y * uZ.z, p.y - y * uZ.w) - uM.xy) * uM.z; float v = q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1. ? 1. : textureLod(uD, vec3(q, (uZ.x - y - .12) * uZ.y), 0.);
  o = vec4(v * uDir.y * uW.x, v * uDir.x * uW.y, v * uDir.z * uW.z, 1.); }`;
/* складання шару: усередині будинків темно — ці клітинки беруть світло від сусідів надворі, інакше стіна знадвору темніла б від власної кімнати; потім легке згладжування.
   Багаторазове відбиття: v / (1 − .3(1 − v)) — у глибокій тіні стає трохи світліше, як у житті */
const FIN = YL + `uniform sampler2D uA; uniform float uL; layout(location = 0) out vec4 o;
bool ins(vec2 p, float y) { int h = houseAt(p); if (h == 0) return false; LBox b = lgtBox(h - 1); vec3 d = lgtToLocal(b, vec3(p.x, y, p.y)); vec2 q = abs(d.xz) - (b.n.xy * .3125 - .625); return max(q.x, q.y) < .1 && d.y < b.n.z * .75 + 1.8; }
void main() { ivec2 i = ivec2(gl_FragCoord.xy), n = textureSize(uA, 0) / 2, o0 = ivec2(int(uL) & 1, int(uL) >> 1) * n; vec2 p = vUv * 1000.; float m = 1000. / float(n.x); vec4 s = vec4(0); float w = 0.; bool a = ins(p, hgt(p) + yl(uL)); int R = a ? 4 : 1;
  for (int y = -R; y <= R; y++) for (int x = -R; x <= R; x++) { ivec2 k = i + ivec2(x, y); if (k.x < 0 || k.y < 0 || k.x >= n.x || k.y >= n.y) continue; vec2 q = (vec2(k) + .5) * m; float g = exp(-float(x * x + y * y) * (a ? .5 : 1.1)); if (ins(q, hgt(q) + yl(uL))) g *= 1e-3; s += texelFetch(uA, o0 + k, 0) * g; w += g; }
  s /= w; float R0 = 1.6 + yl(uL) * 1.1, e = 0.; for (int j = 0; j < 32; j++) { float r = sqrt((float(j) + .5) / 32.) * R0, f = float(j) * 2.39996 + hash12(p) * 6.28; vec2 q = p + vec2(cos(f), sin(f)) * r; e += sunV(vec3(q.x, hgt(q) + .06, q.y)); } e /= 32.;
  float v = s.r / (1. - .3 * (1. - s.r)); o = vec4(v, s.gb * .5 + .5, e); }`;

export const bakes = E => { E.pass(ACC, { common: true }); E.pass(FIN, { common: true }); };   // шейдери наперед (early.js); stage.js чекає їх перед bakeTop
export function bakeTop(R, shadow, { size = LITE.on ? 512 : 1024, dirs = LITE.on ? 20 : 48, map = LITE.on ? 1024 : 2048 } = {}) {
  const keep = R.autoClear, on = G.uDSOn.value, D = depthTarget(map, map), A = rt(size * 2, size * 2, { minFilter: T3.NearestFilter, magFilter: T3.NearestFilter }), out = new T3.WebGL3DRenderTarget(size, size, 4, { type: T3.UnsignedByteType, format: T3.RGBAFormat, minFilter: T3.LinearFilter, magFilter: T3.LinearFilter, depthBuffer: false, generateMipmaps: false });
  const V = [], S = [0, 0, 0]; for (let i = 0; i < dirs; i++) { const y = .16 + .84 * (i + .5) / dirs, a = i * 2.399963, r = Math.sqrt(1 - y * y); V.push([Math.cos(a) * r, y, Math.sin(a) * r]); S[0] += y; S[1] += Math.abs(V[i][0]); S[2] += Math.abs(V[i][2]); }
  const acc = pass(ACC, { uD: { value: D.depthTexture }, uM: { value: new T3.Vector4() }, uZ: { value: new T3.Vector4() }, uDir: { value: new T3.Vector3() }, uW: { value: new T3.Vector4(1 / S[0], 1 / S[1], 1 / S[2], 0) } }, { common: true, blending: T3.CustomBlending }); Object.assign(acc, { blendEquation: T3.AddEquation, blendSrc: T3.OneFactor, blendDst: T3.OneFactor });
  const fin = pass(FIN, { uA: { value: A.texture }, uL: { value: 0 } }, { common: true }), M = new T3.Matrix4(), top = 92, bot = -5, u = acc.uniforms; R.autoClear = false; const cc = R.getClearColor(new T3.Color()).clone(), ca = R.getClearAlpha(); R.setClearColor(0, 0); R.setRenderTarget(A); R.clear(true, false, false); R.setClearColor(0xffffff, 1);
  G.uBake.value = 1; for (const d of V) { const kx = d[0] / d[1], kz = d[2] / d[1], lo = k => Math.min(-k * 56, k * 3), hi = k => 1000 + Math.max(-k * 56, k * 3), s = Math.max(hi(kx) - lo(kx), hi(kz) - lo(kz)); oblique(lo(kx), lo(kz), s, top, bot, M, kx, kz); shadow.cam.projectionMatrix.copy(M); R.setRenderTarget(D); R.clear(true, true, false); R.render(shadow.scene, shadow.cam);
    u.uM.value.set(lo(kx), lo(kz), 1 / s, 0); u.uZ.value.set(top, 1 / (top - bot), kx, kz); u.uDir.value.set(...d); draw(R, acc, A); }
  G.uBake.value = 0; G.uDSOn.value = 0; for (let l = 0; l < 4; l++) { fin.uniforms.uL.value = l; draw(R, fin, out, l); } G.uDSOn.value = on;
  R.setRenderTarget(null); R.setClearColor(cc, ca); R.autoClear = keep; D.depthTexture.dispose(); D.dispose(); A.dispose(); acc.dispose(); fin.dispose(); if (G.uTop.value && G.uTop.value.userData.own) G.uTop.value.userData.own.dispose(); out.texture.userData.own = out; G.uTop.value = out.texture; return out;
}

/* те саме світло надворі для процесора (телефон рахує експозицію сам): шар 2,1 м над землею, RGBA8 n×n; r — небо, a — сонячна земля поруч */
export function topCPU(R, out, layer = 1) {
  const gl = R.getContext(), n = out.width, d = new Uint8Array(n * n * 4), old = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, R.properties.get(out.texture).__webglTexture, 0, layer); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old); gl.deleteFramebuffer(f);
  return (x, z, o) => { const i = (Math.max(0, Math.min(n - 1, z * n / 1000 | 0)) * n + Math.max(0, Math.min(n - 1, x * n / 1000 | 0))) * 4; o[0] = d[i] / 255; o[1] = d[i + 3] / 255; return o; };
}
