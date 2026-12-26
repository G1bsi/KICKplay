/* ══════════════════════════════════════════════════════════════
   render/sky.js — небо: картинка (tex/sky.jpg, log-кодована) → купол, кубмапа неба з mip-рівнями (відблиски), сферичні гармоніки (розсіяне світло).
   Сонце — окремим джерелом: на картинці лишається тільки сяйво навколо нього, диск малює купол.
   ══════════════════════════════════════════════════════════════ */
import { G, FCOM, mat, SUN } from './glsl.js';
const T3 = window.THREE;

export async function loadSky(renderer, base = '/assets/gp/tex/', v = '') {
  const meta = await fetch(base + 'sky.json' + v).then(r => r.json());
  const tex = await new Promise((res, rej) => new T3.TextureLoader().load(base + 'sky.jpg' + v, res, undefined, rej));
  tex.wrapS = T3.RepeatWrapping; tex.wrapT = T3.ClampToEdgeWrapping; tex.minFilter = tex.magFilter = T3.LinearFilter; tex.generateMipmaps = false; tex.flipY = false; tex.colorSpace = T3.NoColorSpace; tex.needsUpdate = true;
  G.uSky.value = tex; G.uSkyP.value.set(meta.low, meta.a, meta.m, meta.pow); G.uSkyR.value.set(Math.atan2(SUN.x, SUN.z), meta.sunU);

  // розсіяне світло: інтеграл картинки по півсфері (земля знизу — теплий відбиток асфальту й трави)
  const w = 128, h = 64, cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c2 = cv.getContext('2d', { willReadFrequently: true }); c2.imageSmoothingQuality = 'high'; c2.drawImage(tex.image, 0, 0, w, h);
  const px = c2.getImageData(0, 0, w, h).data, K = Math.log2(1 + meta.m / meta.a), dec = b => (2 ** (b / 255 * K) - 1) * meta.a, sh = Array.from({ length: 9 }, () => [0, 0, 0]);
  const add = (d, L, dw) => { const [X, Y, Z] = d, Q = [0.282095, 0.488603 * Y, 0.488603 * Z, 0.488603 * X, 1.092548 * X * Y, 1.092548 * Y * Z, 0.315392 * (3 * Z * Z - 1), 1.092548 * X * Z, 0.546274 * (X * X - Y * Y)]; for (let i = 0; i < 9; i++) for (let c = 0; c < 3; c++) sh[i][c] += Q[i] * L[c] * dw; };
  const az0 = G.uSkyR.value.x, elv = q => (90 - (90 + meta.low) * (1 - (1 - q) ** meta.pow)) * Math.PI / 180; let up = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    const e0 = elv(y / h), e1 = elv((y + 1) / h), e = (e0 + e1) / 2; if (e < 0) continue; const dw = Math.cos(e) * (e0 - e1) * 2 * Math.PI / w;
    for (let x = 0; x < w; x++) { const a = ((x + 0.5) / w - meta.sunU) * 2 * Math.PI + az0, k = (y * w + x) * 4, L = [dec(px[k]), dec(px[k + 1]), dec(px[k + 2])], d = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; add(d, L, dw); for (let c = 0; c < 3; c++) up[c] += L[c] * d[1] * dw; }
  }
  const S = G.uSunCol.value, E = [up[0] + S.x * SUN.y * Math.PI, up[1] + S.y * SUN.y * Math.PI, up[2] + S.z * SUN.y * Math.PI], alb = [0.10, 0.10, 0.075], g = E.map((q, i) => q * alb[i] / Math.PI);
  for (let i = 0; i < 400; i++) { const y = -(i + 0.5) / 400, r = Math.sqrt(1 - y * y), a = i * 2.399963; add([Math.cos(a) * r, y, Math.sin(a) * r], g, 2 * Math.PI / 400); }
  // згортка з косинусом і множники базису одразу в коефіцієнтах (див. shIrr); результат — освітленість / π
  const A0 = 1, A1 = 2 / 3, A2 = 1 / 4, k = [0.282095 * A0, 0.488603 * A1, 0.488603 * A1, 0.488603 * A1, 1.092548 * A2, 1.092548 * A2, 0.315392 * A2, 1.092548 * A2, 0.546274 * A2];
  sh.forEach((q, i) => G.uSH.value[i].set(q[0] * k[i], q[1] * k[i], q[2] * k[i]));

  // купол
  const dome = new T3.Mesh(new T3.SphereGeometry(1, 48, 24), mat({ side: T3.BackSide, depthWrite: false, vs: `in vec3 position; out vec3 vD; void main() { vD = position; vec4 q = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = q.xyww; }`,
    fs: `in vec3 vD; layout(location = 0) out vec4 o; uniform float uDisc; void main() { vec3 d = normalize(vD); vec3 c = skyCol(d); float m = dot(d, uSunDir), g = acos(clamp(m, -1., 1.));
#ifdef CALM
      c = mix(c, textureLod(uEnvS, d.y < .004 ? vec3(d.x, .004, d.z) : d, 3.2).rgb, .65);   // хмари — м'якими плямами
#endif
     
      float hz = exp(-max(d.y, 0.) * 26.); c = mix(c, fogCol(d), hz * .55);                                   // серпанок біля обрію
      c += uSunCol * (uDisc * smoothstep(.0068, .0052, g) * 60. + .12 * exp(-g * 26.) + .05 * exp(-g * 7.)); o = outc(c); }`, uniforms: { uDisc: { value: 1 } } }));
  dome.frustumCulled = false; dome.renderOrder = 8;   /* останнім — лише там, де нічого не намальовано */ dome.name = 'sky';

  // кубмапа неба (для відблисків): небо + рівна земля
  const cube = new T3.WebGLCubeRenderTarget(256, { type: T3.HalfFloatType, generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter, magFilter: T3.LinearFilter, depthBuffer: false });
  const flat = new T3.Mesh(new T3.SphereGeometry(1, 48, 24), mat({ side: T3.BackSide, depthWrite: false, depthTest: false, vs: `in vec3 position; out vec3 vD; void main() { vD = position; vec4 q = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = q.xyww; }`,
    fs: `in vec3 vD; layout(location = 0) out vec4 o; uniform vec3 uGr; void main() { vec3 d = normalize(vD); vec3 s = skyCol(vec3(d.x, max(d.y, .004), d.z)); float g = acos(clamp(dot(d, uSunDir), -1., 1.)); s += uSunCol * .1 * exp(-g * 16.); vec3 e = mix(uGr, uGr * 1.5 + s * .10, exp(-abs(d.y) * 9.)); o = vec4(mix(e, s, smoothstep(-.006, .006, d.y)), 1.); }`, uniforms: { uGr: { value: new T3.Vector3(...g) } } }));
  flat.frustumCulled = false; const sc = new T3.Scene(); sc.add(flat); const cc = new T3.CubeCamera(0.1, 10, cube); G.uEnvS.value = null; cc.update(renderer, sc); G.uEnvS.value = cube.texture; G.uEnv.value = cube.texture; G.uEnvL.value = 7;
  return { dome, cube, ground: g, upE: up };
}
