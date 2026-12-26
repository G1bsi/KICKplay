/* ══════════════════════════════════════════════════════════════
   render/tex.js — текстури-шари: webp «шар під шаром» → масив кольору з висотою й масив нормалей, порахований відеокартою.
     const T = await layers(R, '/assets/br3/tex/walls.webp', { size, depth })          (у частинах — ctx.tex.layers('walls.webp'))
       T.c  sampler2DArray: rgb — колір (sRGB! у шейдері srgb(texture(uC, vec3(uv, шар)).rgb)), a — висота 0…1 (метри = (a − .5) · depth)
       T.n  sampler2DArray: rg — нахил (n.xy = rg*2−1, x — уздовж u, y — уздовж v), b — щілинна тінь 0…1, a — .5
       T.info — рядки з tex/layers.json (name, alias, size, depth, rough, mean …); T.at('planks') — номер шару за назвою або аліасом (−1 — нема); T.count, T.size
     Висота — з файла «ім'я_h.webp» поруч (сірий, може бути дрібніший), а як його нема — з альфи кольору. На телефоні сам береться «ім'я-lite.webp».
     Файл читається один раз: другий виклик із тим самим ім'ям віддає ті самі текстури — тому dispose() для них не кликати.
     await plain(R, url, { srgb, repeat, mips, aniso })  — звичайна картинка → THREE.Texture (альфа не множиться на колір), теж один раз
   Нема файла — повертається рівна сіра текстура тієї ж форми, сторінка не падає (T.missing = true).
   Усе створюється до Stage.warm(); після нього — нічого нового.
   ══════════════════════════════════════════════════════════════ */
import { pass, LITE } from './glsl.js'; import { grab } from './files.js';
const T3 = window.THREE; let AN = 16; export const maxAniso = v => { AN = v; };
/* Стик плитки: webp розмазує 1–2 рядки між сусідніми шарами смуги, тож верх і низ плитки не збігаються. Різниця країв розходиться на 8 рядків — шва не видно, малюнок цілий */
const SEAM = `vec4 fixS(sampler2D t, ivec2 p, int s) { p = ((p % s) + s) % s; vec4 c = texelFetch(t, p, 0); int e = min(p.y, s - 1 - p.y), R = max(s / 112, 3); if (e >= R) return c; vec4 d = (texelFetch(t, ivec2(p.x, s - 1), 0) - texelFetch(t, ivec2(p.x, 0), 0)) * (.5 - (float(e) + .5) / float(2 * R)); return p.y < R ? c + d : c - d; }
`;
// висота: лагодимо стик і згладжуємо сходинки 8 біт (3×3)
const HFIX = SEAM + `uniform sampler2D uH; uniform float uA; layout(location = 0) out vec4 o; void main() { ivec2 i = ivec2(gl_FragCoord.xy); int s = textureSize(uH, 0).x; float h = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 q = fixS(uH, i + ivec2(x, y), s); h += (uA > .5 ? q.a : q.g) * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); } o = vec4(h / 16.); }`;
// кубічний B-сплайн висоти з похідними: нормалі гладкі, без сходинок, навіть коли файл висоти вдвічі дрібніший
const BSP = `uniform sampler2D uHF; vec3 hB(vec2 p) { float S = float(textureSize(uHF, 0).x); vec2 t = p * S - .5, i = floor(t), f = t - i, a = 1. - f, f2 = f * f, a2 = a * a; vec4 wx = vec4(a2.x * a.x, 4. - 6. * f2.x + 3. * f2.x * f.x, 4. - 6. * a2.x + 3. * a2.x * a.x, f2.x * f.x) / 6., wy = vec4(a2.y * a.y, 4. - 6. * f2.y + 3. * f2.y * f.y, 4. - 6. * a2.y + 3. * a2.y * a.y, f2.y * f.y) / 6., dx = vec4(-a2.x, 3. * f2.x - 4. * f.x, 4. * a.x - 3. * a2.x, f2.x) * .5, dy = vec4(-a2.y, 3. * f2.y - 4. * f.y, 4. * a.y - 3. * a2.y, f2.y) * .5;
  int n = int(S); vec3 r = vec3(0); for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { float q = texelFetch(uHF, (((ivec2(i) + ivec2(x - 1, y - 1)) % n) + n) % n, 0).r; r += q * vec3(wx[x] * wy[y], dx[x] * wy[y], wx[x] * dy[y]); } return vec3(r.x, r.yz * S); }
`;
const FILL = SEAM + BSP + `uniform sampler2D uC; layout(location = 0) out vec4 o; void main() { o = vec4(fixS(uC, ivec2(gl_FragCoord.xy), textureSize(uC, 0).x).rgb, hB(vUv).x); }`;
/* HA — висота для щілинної тіні: 16 проб на піксель; на телефоні — одне згладжене читання замість шістнадцяти */
/* uS — глибина рельєфу / сторона плитки; uF — скільки дрібної висоти доточує яскравість кольору (її у файлі висоти вже не видно) */
const NORM = lite => SEAM + BSP + (lite ? 'float HA(vec2 p) { return textureLod(uHF, p, 0.).r; }\n' : 'float HA(vec2 p) { return hB(p).x; }\n') + `uniform sampler2D uC; uniform float uS, uF; layout(location = 0) out vec4 o; float L(ivec2 p) { return dot(fixS(uC, p, textureSize(uC, 0).x).rgb, vec3(.2126, .7152, .0722)); }
void main() { ivec2 i = ivec2(gl_FragCoord.xy); float S = float(textureSize(uC, 0).x); vec3 h = hB(vUv); vec2 s = h.yz; if (uF > 0.) s += vec2(L(i + ivec2(1, 0)) - L(i - ivec2(1, 0)), L(i + ivec2(0, 1)) - L(i - ivec2(0, 1))) * .5 * S * uF; vec3 n = normalize(vec3(-s * uS, 1.));
  float z = 0.; for (int k = 0; k < 16; k++) { float t = float(k) * 2.39996, r = (k < 8 ? 4. : 11.) / 896.; z += max(HA(vUv + vec2(cos(t), sin(t)) * r) - h.x, 0.) * (k < 8 ? 1. : .7); } o = vec4(n.xy * .5 + .5, 1. - clamp(z / 16. * uS * 896. * .034, 0., .8), .5); }`;

const BM = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
const get = async url => createImageBitmap(await grab(url), BM);
const INFO = new Map(), info = u => { if (!INFO.has(u)) INFO.set(u, grab(u, 'json').catch(() => null)); return INFO.get(u); };
const S0 = new T3.Scene(), C0 = new T3.OrthographicCamera(-1, 1, 1, -1, 0, 1), M0 = new T3.Mesh(new T3.BufferGeometry().setAttribute('position', new T3.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), null); M0.frustumCulled = false; S0.add(M0);
export function drawLayer(R, m, t, k = 0) { M0.material = m; R.setRenderTarget(t, k); R.render(S0, C0); }
/* AVIF на тих самих байтах чіткіший за WebP і не має межі 16 383 px на висоту стрічки; старий браузер бере .webp. Які стрічки його мають — ключ avif у layers.json */
let AV = null; const avifOK = () => AV || (AV = fetch('data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAJQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAgAAAAIAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAALW1kYXQSAAoIGAA2iAhoNCAyFxrHh4XhzDDDAoRAAJA2IJvItv/1ufai').then(r => r.blob()).then(createImageBitmap).then(b => { b.close(); return true; }, () => false));
const cache = new WeakMap(), once = (R, key, f) => { let m = cache.get(R); if (!m) cache.set(R, m = new Map()); if (!m.has(key)) m.set(key, f()); return m.get(key); };   // на кожен контекст — своє

/* три проходи збірки — одні на весь контекст і збираються драйвером у фоні, щойно є відеокарта (createStage кличе kit): доки їдуть картинки, шейдери вже готові */
export const kit = R => once(R, 'kit', () => { const V = v => ({ value: v }), K = { pc: pass(FILL, { uC: V(null), uHF: V(null) }), ph: pass(HFIX, { uH: V(null), uA: V(0) }), pn: pass(NORM(LITE.on), { uC: V(null), uHF: V(null), uS: V(1), uF: V(0) }) }, s = new T3.Scene(); for (const k in K) s.add(new T3.Mesh(M0.geometry, K[k])); K.ready = R.compileAsync(s, C0).catch(() => {}); return K; });

/* depth — глибина рельєфу шару в метрах, size — сторона плитки в метрах (число або масив); без них — із layers.json, інакше 0.02 і 2.5. n — скільки шарів удавати, коли файла нема */
export const layers = (R, url, o = {}) => once(R, url + JSON.stringify([o.size, o.depth, o.normals, o.lite]), () => load(R, url, o));
async function load(R, url, { n = 0, size = null, depth = null, normals = true, lite = LITE.on } = {}) {
  const m = /^(.*\/)?([^/?]*?)(\.\w+)(\?.*)?$/.exec(url), dir = m[1] || '', q = m[4] || '', J = await info(dir + 'layers.json' + q); let name = m[2]; if (lite && J && J[name + '-lite']) name += '-lite';
  const ext = J && J.avif && J.avif.includes(name) && await avifOK() ? '.avif' : m[3], rows = J && Array.isArray(J[name]) ? J[name] : null, two = await Promise.all([name + ext, name + '_h' + ext].map((f, i) => i && !rows ? null : get(dir + f + q).catch(e => { console.warn('нема текстури', f, e.message); return null; }))), [im, ih] = two;
  const s = im ? im.width : 8, sh = ih ? ih.width : s, N = im ? Math.max(1, Math.round(im.height / s)) : Math.max(1, n || (rows && rows.length) || 1), keep = R.getRenderTarget(), au = R.autoClear; R.autoClear = false;
  const arr = () => new T3.WebGLArrayRenderTarget(s, s, N, { type: T3.UnsignedByteType, format: T3.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter, magFilter: T3.LinearFilter, wrapS: T3.RepeatWrapping, wrapT: T3.RepeatWrapping, anisotropy: Math.min(AN, R.capabilities.getMaxAnisotropy()) }), C = arr(), D = normals ? arr() : null;
  const tx = () => { const t = new T3.Texture(); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = T3.NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = T3.NearestFilter; return t; }, tc = tx(), th = ih ? tx() : tc, H = new T3.WebGLRenderTarget(sh, sh, { type: T3.HalfFloatType, format: T3.RedFormat, depthBuffer: false, generateMipmaps: false, minFilter: T3.LinearFilter, magFilter: T3.LinearFilter, wrapS: T3.RepeatWrapping, wrapT: T3.RepeatWrapping }), V = v => ({ value: v });
  const { pc, ph, pn, ready } = kit(R), val = (a, k, key, def) => Array.isArray(a) ? a[k] ?? def : a != null ? a : rows && rows[k] && rows[k][key] != null ? [].concat(rows[k][key])[0] : def;
  const flat = im ? null : new ImageData(new Uint8ClampedArray(s * s * 4).map((_, i) => i % 4 === 3 ? 128 : 118), s, s), cut = (b, w, k) => createImageBitmap(b, 0, k * w, w, w, BM), next = im ? k => Promise.all([cut(im, s, k), ih ? cut(ih, sh, k) : null]) : async () => [flat, null]; let job = next(0); await ready;
  for (let k = 0; k < N; k++) { const [a, b] = await job; if (k + 1 < N) job = next(k + 1); R.autoClear = false; tc.image = a; tc.needsUpdate = true; if (b) { th.image = b; th.needsUpdate = true; } ph.uniforms.uH.value = th; ph.uniforms.uA.value = ih ? 0 : 1; pc.uniforms.uC.value = pn.uniforms.uC.value = tc; pc.uniforms.uHF.value = pn.uniforms.uHF.value = H.texture; drawLayer(R, ph, H); C.texture.generateMipmaps = k === N - 1; drawLayer(R, pc, C, k);
    if (D) { pn.uniforms.uS.value = val(depth, k, 'depth', .02) / val(size, k, 'size', 2.5); pn.uniforms.uF.value = rows && rows[k] && rows[k].fine != null ? rows[k].fine : im ? .10 : 0; D.texture.generateMipmaps = k === N - 1; drawLayer(R, pn, D, k); } R.setRenderTarget(null); R.autoClear = au; if (a.close) a.close(); if (b) b.close(); }
  R.setRenderTarget(keep); R.autoClear = au; for (const x of [tc, th, H]) x.dispose(); if (im) im.close(); if (ih) ih.close();
  return { c: C.texture, n: D && D.texture, count: N, size: s, missing: !im, info: rows, targets: [C, D], at: w => rows ? rows.findIndex(r => r.name === w || (r.alias && r.alias.includes(w))) : -1 };
}

export const plain = (R, url, o = {}) => once(R, 'p' + url + JSON.stringify(o), async () => { const { srgb = false, repeat = false, mips = true, aniso = 4 } = o, small = LITE.on && !/-lite\./.test(url) ? url.replace(/(\.\w+)(\?.*)?$/, '-lite$1$2') : null; let im = null;
  if (small) im = await get(small).catch(() => null); if (!im) try { im = await get(url); } catch (e) { console.warn('нема картинки', url, e.message); }
  const t = im ? new T3.Texture(im) : new T3.DataTexture(new Uint8Array([118, 118, 118, 255]), 1, 1); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = srgb ? T3.SRGBColorSpace : T3.NoColorSpace; t.wrapS = t.wrapT = repeat ? T3.RepeatWrapping : T3.ClampToEdgeWrapping; t.magFilter = T3.LinearFilter; t.generateMipmaps = mips; t.minFilter = mips ? T3.LinearMipmapLinearFilter : T3.LinearFilter; t.anisotropy = Math.min(AN, aniso); t.needsUpdate = true; R.initTexture(t); t.userData.missing = !im; return t; });
