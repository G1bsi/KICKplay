/* ══════════════════════════════════════════════════════════════
   render/sky.js — небо: власна картинка data/sky.jpg (робить tools/br3_sky.py, яскравість стиснута логарифмом) → купол, кубмапа для відблисків, гармоніки розсіяного світла.
   Яскравість картинки зводиться до чисел SPEC 7: відкрите небо дає горизонтальній поверхні LIGHT.sky. Диск сонця малює купол, на картинці — лише сяйво.
   ══════════════════════════════════════════════════════════════ */
import { G, mat, SUN, LIGHT } from './glsl.js'; import { grab } from './files.js'; import { early } from './early.js';
const T3 = window.THREE;

/* шейдери наперед (early.js): купол кадру й кубмапа для відблисків */
const VS = `in vec3 position; out vec3 vD; void main() { vD = position; vec4 q = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = q.xyww; }`;
const DOME = `in vec3 vD; layout(location = 0) out vec4 o; uniform float uDisc; void main() { vec3 d = normalize(vD), c = skyCol(d); float m = dot(d, uSunDir), g = acos(clamp(m, -1., 1.));
      c = mix(c, fogCol(d), exp(-max(d.y, 0.) * 22.) * .75 * uFog.z); c += uSunCol * (uDisc * smoothstep(.0068, .0050, g) * 400. + .30 * exp(-g * 34.) + .10 * exp(-g * 9.)); gSun = 1.; o = outc(c); }`;
const FLAT = `in vec3 vD; layout(location = 0) out vec4 o; uniform vec3 uGr; void main() { vec3 d = normalize(vD), s = skyCol(vec3(d.x, max(d.y, .004), d.z)); float g = acos(clamp(dot(d, uSunDir), -1., 1.)); s += uSunCol * .2 * exp(-g * 16.); vec3 e = mix(uGr, uGr * 1.3 + s * .15, exp(-abs(d.y) * 9.)); o = vec4(mix(e, s, smoothstep(-.02, .02, d.y)), 1.); }`;
export const bakes = E => { E.mat({ vs: VS, fs: FLAT }); }, looks = E => { E.mat({ vs: VS, fs: DOME }); };
export async function loadSky(renderer, base = '/assets/br3/data/', v = '', lite = false) {
  let meta, im; try { const z = await Promise.all([grab(base + 'sky.json' + v, 'json'), grab(base + (lite ? 'sky-lite.jpg' : 'sky.jpg') + v)]); meta = z[0]; im = await createImageBitmap(z[1], { colorSpaceConversion: 'none' }); } catch (e) { meta = null; }
  const cv = document.createElement('canvas'), w = cv.width = 128, h = cv.height = 64, c2 = cv.getContext('2d', { willReadFrequently: true }); c2.imageSmoothingQuality = 'high';
  if (!meta || !im) { meta = { low: 5, a: .02, m: 90, sunU: .5, pow: 1.6 }; const g = c2.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5c6f86'); g.addColorStop(.8, '#8d98a1'); g.addColorStop(1, '#9a9c9c'); c2.fillStyle = g; c2.fillRect(0, 0, w, h); im = null; } else c2.drawImage(im, 0, 0, w, h);
  const tex = new T3.Texture(im || cv); tex.wrapS = T3.RepeatWrapping; tex.wrapT = T3.ClampToEdgeWrapping; tex.minFilter = tex.magFilter = T3.LinearFilter; tex.generateMipmaps = false; tex.flipY = false; tex.colorSpace = T3.NoColorSpace; tex.needsUpdate = true;
  G.uSky.value = tex; G.uSkyP.value.set(meta.low, meta.a, meta.m, meta.pow); G.uSkyR.value.set(Math.atan2(SUN.x, SUN.z), meta.sunU, 1, 1);

  // розсіяне світло: інтеграл картинки по верхній півсфері (землю додає bounce() окремо)
  const px = c2.getImageData(0, 0, w, h).data, K = Math.log2(1 + meta.m / meta.a), dec = b => (2 ** (b / 255 * K) - 1) * meta.a, sh = Array.from({ length: 9 }, () => [0, 0, 0]), up = [0, 0, 0], hz = [0, 0, 0]; let hw = 0;
  const az0 = G.uSkyR.value.x, elv = q => (90 - (90 + meta.low) * (1 - (1 - q) ** meta.pow)) * Math.PI / 180;
  for (let y = 0; y < h; y++) { const e0 = elv(y / h), e1 = elv((y + 1) / h), e = (e0 + e1) / 2; if (e < 0) continue; const dw = Math.cos(e) * (e0 - e1) * 2 * Math.PI / w;
    for (let x = 0; x < w; x++) { const a = ((x + .5) / w - meta.sunU) * 2 * Math.PI + az0, k = (y * w + x) * 4, L = [dec(px[k]), dec(px[k + 1]), dec(px[k + 2])], X = Math.sin(a) * Math.cos(e), Y = Math.sin(e), Z = Math.cos(a) * Math.cos(e), Q = [.282095, .488603 * Y, .488603 * Z, .488603 * X, 1.092548 * X * Y, 1.092548 * Y * Z, .315392 * (3 * Z * Z - 1), 1.092548 * X * Z, .546274 * (X * X - Y * Y)];
      for (let c = 0; c < 3; c++) { up[c] += L[c] * Y * dw / Math.PI; for (let i = 0; i < 9; i++) sh[i][c] += Q[i] * L[c] * dw; if (e < .16) hz[c] += L[c] * dw; } if (e < .16) hw += dw; } }
  const gain = LIGHT.sky.map((q, i) => q / up[i]); G.uSkyG.value.set(...gain); G.uFogC.value.set(...hz.map((q, i) => q / hw * gain[i]));
  // згортка з косинусом і множники базису — одразу в коефіцієнтах (shIrr); результат — освітленість / π
  const k = [.282095, .488603 * 2 / 3, .488603 * 2 / 3, .488603 * 2 / 3, 1.092548 / 4, 1.092548 / 4, .315392 / 4, 1.092548 / 4, .546274 / 4]; // небо на поверхнях — менш синє, ніж на картинці: камера й око звикають, а сіра стіна в тіні має лишатися сірою (сила кольору .58)
  sh.forEach((q, i) => { const c = [0, 1, 2].map(j => q[j] * k[i] * gain[j]), l = c[0] * .2126 + c[1] * .7152 + c[2] * .0722; G.uSH.value[i].set(...c.map(x => l + (x - l) * .58)); });

  const ball = new T3.SphereGeometry(1, 48, 24);
  const dome = new T3.Mesh(ball, mat({ side: T3.BackSide, depthWrite: false, vs: VS, fs: DOME, uniforms: { uDisc: { value: 1 } } })); dome.frustumCulled = false; dome.renderOrder = 90; dome.name = 'sky';

  // кубмапа для відблисків: небо + рівна земля, освітлена сонцем
  const gr = [0, 1, 2].map(i => (LIGHT.sun[i] * SUN.y + LIGHT.sky[i]) * [.16, .15, .11][i]), cube = new T3.WebGLCubeRenderTarget(128, { type: T3.HalfFloatType, generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter, magFilter: T3.LinearFilter, depthBuffer: false });
  const flat = new T3.Mesh(ball, mat({ side: T3.BackSide, depthWrite: false, depthTest: false, vs: VS, fs: FLAT, uniforms: { uGr: { value: new T3.Vector3(...gr) } } })); flat.frustumCulled = false;
  await early(renderer, 'sky bakes', bakes); const sc = new T3.Scene(); sc.add(flat); const cc = new T3.CubeCamera(.1, 10, cube); G.uEnvS.value = null; cc.update(renderer, sc); G.uEnvS.value = cube.texture; G.uEnvL.value = 6; flat.material.dispose();
  return { dome, cube };
}
