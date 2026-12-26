/* ══════════════════════════════════════════════════════════════
   render/worldmat.js — матеріали всього, що стоїть над землею (сітки дає world.js): тверде, листя, сітка огорожі,
   LED-щити й екрани, банери, прожектори, скло, глядачі-картки. Світло — як у решти сцени (render/glsl.js),
   світло щогл запечене у вершини (aLamp, render/lamps.js).
   ══════════════════════════════════════════════════════════════ */
import { mat } from './glsl.js';
const T3 = window.THREE;

const VS = `in vec3 position, normal; in vec2 uv; in vec4 color, aMat, aLamp; out vec3 vP, vN; out vec2 vUv; out vec4 vC; flat out vec4 vM; out float vL;
void main() { vP = position; vN = normal; vUv = uv; vC = color; vM = aMat; vL = aLamp.x * 4.; gl_Position = projectionMatrix * (viewMatrix * vec4(position, 1.)); }`;   // v = 0 — низ картинки, тож у вибірці 1 − v
const VSL = `in vec3 position, normal; in vec2 uv; in vec4 color, aMat, aLamp; in float aLen; out vec3 vP, vN; out vec2 vUv; out vec4 vC; flat out vec4 vM; out float vL; flat out float vLen;
void main() { vP = position; vN = normal; vUv = uv; vC = color; vM = aMat; vL = aLamp.x * 4.; vLen = aLen; gl_Position = projectionMatrix * (viewMatrix * vec4(position, 1.)); }`;
const FH = `in vec3 vP, vN; in vec2 vUv; in vec4 vC; flat in vec4 vM; in float vL; layout(location = 0) out vec4 o; uniform sampler2DArray uW, uAd; uniform vec4 uPar;
const vec3 LAMP = vec3(1., .95, .84);
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
#ifdef CALM
// глядачі й сидіння одного куска трибуни близькі за кольором
vec3 zoneC(vec3 p) { return mix(vec3(.47, .43, .41), vec3(.38, .44, .50), vnoise(p.xz * .12 + 7.)); }
// реклама: напис через раз, решта — рівне тло того самого щита; колір трохи приглушений
vec3 adv(vec2 q, float row, vec2 dx, vec2 dy) { vec3 bg = textureLod(uAd, vec3(.004, .5, row), 3.).rgb, c = textureGrad(uAd, vec3(q, row), dx * 1.5, dy * 1.5).rgb; c = mix(bg, c, step(fract(q.x * .5), .5) * .85); return mix(vec3(dot(c, vec3(.3, .6, .1))), c, .82); }
#endif
// звичайна поверхня: сонце, небо, відбиток, світло щогл
vec3 lit(vec3 base, float rough, float metal, float ao, vec3 N, vec3 V, float spec) {
  float sh = min(shStatic(vP, N, .14), shDyn(vP, N, .03)), nl = max(dot(N, uSunDir), 0.), nv = max(dot(N, V), .03); vec3 dif = base * (1. - metal), f0 = mix(vec3(.04), base, metal);
  vec3 c = dif * (uSunCol * nl * sh + shIrr(N) * ao + LAMP * vL * mix(.6, 1., ao)); vec3 R = reflect(-V, N); float hz = sat(1. + 1.4 * dot(R, vec3(0, 1, 0)));
  return c + (uSunCol * PI * sunSpec(N, V, f0, max(rough, .12)) * sh + skySpec(R, rough) * envBRDF(f0, rough, nv) * ao * mix(.35, 1., hz)) * spec; }
`;

export function worldMaterials({ tex, ads, crowd, tv }) {
  const U = { uW: { value: tex }, uAd: { value: ads }, uTV: { value: tv }, uTVOn: { value: 0 }, uPar: { value: new T3.Vector4(0, 0, 0, 0) }, uStart: { value: 0 }, uCheer: { value: 0.25 }, uCr: { value: crowd } }, M = {};
  M.solid = mat({ uniforms: U, vs: VS, fsHead: FH, side: T3.DoubleSide, fs: `void main() { vec3 V = normalize(cameraPosition - vP), N = normalize(vN); if (!gl_FrontFacing) N = -N; 
#ifdef CALM
    vec4 t = texture(uW, vec3(vUv.x, 1. - vUv.y, vM.x), 4.); vec3 b = lin(t.rgb) * lin(vC.rgb); if (abs(vM.x - 8.) < .5) b = mix(b, lin(zoneC(vP)), .7);   // сидіння — у колір глядачів над ними
    b /= 1. + 1.1 * max(dot(b, vec3(.3, .6, .1)) - .20, 0.); float ao = .25 + .75 * vC.a, em = vM.w / 255.; vec3 c = lit(b * .97, clamp(vM.y / 255., .45, 1.), vM.z / 255. * .5, ao * (.35 + .65 * ao), N, V, .6) + b * em * 4.; o = outc(fog(c, vP)); return;
#else
    vec4 t = texture(uW, vec3(vUv.x, 1. - vUv.y, vM.x)); vec3 b = lin(t.rgb) * lin(vC.rgb); float ao = vC.a, em = vM.w / 255.;
    // пил і потертості: великі плями, щоб довгі стіни не були «пластмасові»
    float dn = vnoise(vP.xz * .35 + vP.y * .8) * .6 + vnoise(vP.xz * 1.7 + vP.y * 2.3) * .4; b *= .86 + .22 * dn; vec3 c = lit(b, clamp(vM.y / 255., .08, 1.), vM.z / 255., ao * (.35 + .65 * ao), N, V, 1.); c += lin(t.rgb) * lin(vC.rgb) * em * 5.; o = outc(fog(c, vP));
#endif
    }` });
  // листя: вирізане за альфою, світиться наскрізь проти сонця
  M.foliage = mat({ uniforms: U, vs: VS, fsHead: FH, side: T3.DoubleSide, a2c: true, fs: `void main() {
#ifdef CALM
    // крона — м'які плями замість окремих листків
    vec4 t = texture(uW, vec3(vUv.x, 1. - vUv.y, vM.x), 1.6); vec4 m9 = textureLod(uW, vec3(.5, .5, vM.x), 8.); t.rgb = mix(t.rgb, m9.rgb / max(m9.a, .25) * t.a, .5);
#else
    vec4 t = texture(uW, vec3(vUv.x, 1. - vUv.y, vM.x));
#endif
    vec2 fw = fwidth(vUv * 512.); float lod = max(0., log2(max(fw.x, fw.y))); float a = t.a * (1. + lod * .22); a = sat((a - .45) / max(fwidth(a), .05) + .5); if (a < .05) discard;
    vec3 V = normalize(cameraPosition - vP), N = normalize(vN); vec3 b = lin(t.rgb / max(t.a, .25)) * lin(vC.rgb); float ao = vC.a, sh = shStatic(vP + N * .25, N, .35), nl = dot(N, uSunDir), wr = sat((nl + .45) / 1.45), tr = pow(max(dot(-V, uSunDir), 0.), 4.);
    vec3 c = b * (uSunCol * sh * (wr * .85 + vec3(1.25, 1.2, .5) * (.10 + .95 * tr) * (.4 + .6 * ao)) + shIrr(N) * ao + LAMP * vL * .6); vec4 q = outc(fog(c, vP)); o = vec4(q.rgb, a); }` });
  // сітка огорожі: дріт 3 мм, вічко 5 × 7 см; далі за роздільність — просто напівпрозора вуаль
  M.fence = mat({ uniforms: U, vs: VS, fsHead: FH, side: T3.DoubleSide, transparent: true, depthWrite: false, fs: `void main() {
#ifdef CALM
    { vec3 b = lin(vC.rgb) * .55; vec4 k = outc(fog(b * (uSunCol * .35 + shIrr(vec3(0, 1, 0)) * .8) + LAMP * vL * b, vP)); o = vec4(k.rgb, .09); return; }   // замість дроту — ледь помітна вуаль
#endif
    vec2 p = vUv; vec2 q = vec2(p.x / .075 + p.y / .10, p.x / .075 - p.y / .10); vec2 w = fwidth(q) + 1e-4; vec2 f = abs(fract(q) - .5); float th = .055; vec2 L = (1. - smoothstep(vec2(th) - w * .7, vec2(th) + w * .7, .5 - f)) ; float far = smoothstep(.25, .9, max(w.x, w.y)); float a = mix(max(L.x, L.y), .20, far);
    vec2 cab = abs(fract(p.yy / vec2(.9, 9.) + .5) - .5) * vec2(.9, 9.); float cw = fwidth(p.y) * .7 + .001; a = max(a, 1. - smoothstep(.006 - cw * .3, .006 + cw, cab.x)); if (a < .01) discard;
    vec3 V = normalize(cameraPosition - vP), N = normalize(vN); if (dot(N, V) < 0.) N = -N; float sh = shStatic(vP, N, .2), sp = pow(max(1. - abs(dot(normalize(V + uSunDir), N)), 0.), 2.); vec3 b = lin(vC.rgb) * .55; vec3 c = b * (uSunCol * sh * (.42 + .5 * sp) + shIrr(vec3(0, 1, 0)) * .8) + LAMP * vL * b; vec4 k = outc(fog(c, vP)); o = vec4(k.rgb, a * .92); }` });
  // LED-щити, табло й великі екрани
  M.led = mat({ offset: -2, uniforms: U, vs: VSL, fsHead: FH + 'flat in float vLen; uniform sampler2D uTV; uniform float uTVOn;\n', side: T3.DoubleSide, fs: `void main() { vec3 V = normalize(cameraPosition - vP), N = normalize(vN); float face = gl_FrontFacing ? 1. : 0.; if (face < .5) { N = -N; o = outc(fog(lit(vec3(.03), .7, 0., .8, N, V, 1.), vP)); return; }
    float h = max(vM.z / 20., .3), n = max(1., floor(vLen / (8. * h) + .5)); int kind = int(vM.y + .5); vec2 u = vUv; vec3 c; float row = vM.x;
    if (row > 16.5 && uTVOn > .5) { c = lin(texture(uTV, u).rgb) * 1.35; }
    else { float x = u.x * n; if (kind == 1) x += uTime * (4.2 / (8. * h)); if (kind == 2) { float k = floor(uTime * 1.6); row = mix(row, 15., step(.5, fract(k * .5)) * 0.); } vec2 q = vec2(x, 1. - u.y); vec2 dx = dFdx(vec2(u.x * n, 1. - u.y)), dy = dFdy(vec2(u.x * n, 1. - u.y));
#ifdef CALM
      c = lin(adv(vec2(u.x * n, 1. - u.y), row, dx, dy)) * .62; }   // напис не біжить
#else
      c = lin(textureGrad(uAd, vec3(q, row), dx, dy).rgb); }
#endif
    // пікселі екрана зблизька
    vec2 px = u * vec2(vLen, h) / .016; float fw = max(fwidth(px.x), fwidth(px.y)); vec2 g = abs(fract(px) - .5); float dot_ = smoothstep(.5, .3, max(g.x, g.y)); float led = mix(dot_ * 1.7, 1., smoothstep(.25, .8, fw));
#ifdef CALM
    led = 1.;
#endif
    float ang = pow(max(dot(N, V), 0.), .35);
    vec3 e = c * lin(vC.rgb) * (vM.w / 255.) * 3.4 * led * ang; vec3 s = lit(vec3(.012), .62, 0., vC.a, N, V, .18); o = outc(fog(e + s, vP)); }` });
  M.banner = mat({ offset: -2, uniforms: U, vs: VSL, fsHead: FH + 'flat in float vLen;\n', side: T3.DoubleSide, fs: `void main() { vec3 V = normalize(cameraPosition - vP), N = normalize(vN); vec3 b; float r = clamp(vM.y / 255., .1, 1.); if (gl_FrontFacing) { float h = max(vM.z / 20., .3), n = max(1., floor(vLen / (8. * h) + .5)); vec2 q = vec2(vUv.x * n, 1. - vUv.y);
#ifdef CALM
      b = lin(adv(q, vM.x, dFdx(q), dFdy(q))) * lin(vC.rgb); }
#else
      b = lin(texture(uAd, vec3(q, vM.x)).rgb) * lin(vC.rgb); }
#endif
      else { N = -N; b = vec3(.22); }
    float dn = vnoise(vP.xz * .5 + vP.y); b *= .84 + .2 * dn; vec3 c = lit(b * .86, max(r, .55), 0., vC.a, N, V, .3) + b * (vM.w / 255.) * 2.6; o = outc(fog(c, vP)); }` });
  // ввімкнені ліхтарі: прожектори, стартові вогні, дрібні лампи
  M.lamp = mat({ uniforms: U, vs: VS, fsHead: FH + 'uniform float uStart;\n', side: T3.DoubleSide, fs: `void main() { vec3 V = normalize(cameraPosition - vP), N = normalize(vN); if (!gl_FrontFacing) N = -N; int k = int(vM.x + .5); float f = max(dot(N, V), 0.); vec3 e; vec2 q = abs(fract(vUv * vec2(6., 3.)) - .5); float md = smoothstep(.5, .36, max(q.x, q.y));
      if (k == 0) e = LAMP * mix(6., 70., pow(f, 1.4)) * mix(.35, 1., md); else if (k == 1) { float on = step(vM.y, uStart + .5) * step(.5, uStart); e = mix(vec3(.05, .004, .003), vec3(46., 1.5, .5), on) * (.5 + .5 * f); } else if (k == 2) e = vec3(1., .62, .30) * 9. * (.4 + .6 * f); else if (k == 3) e = vec3(20., .7, .3) * smoothstep(.2, 1., sin(uTime * 2.2 + vP.x * .1) * .5 + .5); else e = vM.y > 1.5 ? vec3(12., .5, .25) : vec3(.5, 10., 2.2);
      vec3 s = lit(vec3(.05), .2, 0., 1., N, V, 1.); o = outc(fog(e + s, vP)); }` });
  M.glass = mat({ uniforms: U, vs: VS, fsHead: FH, side: T3.DoubleSide, fs: `void main() { vec3 V = normalize(cameraPosition - vP), N = normalize(vN); if (!gl_FrontFacing) N = -N; float nv = max(dot(N, V), .02), F = .05 + .95 * pow(1. - nv, 5.); vec3 t = lin(texture(uW, vec3(vUv.x, 1. - vUv.y, vM.x)).rgb) * lin(vC.rgb); vec3 R = reflect(-V, N); float sh = shStatic(vP, N, .12);
#ifdef CALM
    o = outc(fog(t * (.05 + (vM.w / 255.) * 1.6) + skySpec(R, .5) * min(F * 1.2, .5) * vC.a, vP)); return;
#endif
    vec3 c = t * (.05 + (vM.w / 255.) * 2.4) + skySpec(R, .05) * min(F * 1.6, 1.) * vC.a + uSunCol * PI * sunSpec(N, V, vec3(.05), .12) * sh; o = outc(fog(c, vP)); }` });
  // глядачі: картки з атласу 8 × 4, живуть — похитуються, підскакують, коли гонка гаряча
  M.crowd = mat({ uniforms: U, side: T3.DoubleSide, a2c: true, vsHead: 'uniform float uCheer;\n', vs: `in vec3 position, aPos; in vec2 aYS; in vec4 aLamp; out vec3 vP, vN; out vec2 vUv; out vec4 vC; flat out vec4 vM; out float vL;
      void main() { float sd = aYS.y, cs = cos(aYS.x), sn = sin(aYS.x); float ex = step(fract(sd * 7.13), uCheer), hop = ex * abs(sin(uTime * (5. + sd * 3.) + sd * 40.)) * .22, sw = sin(uTime * (1.1 + sd) + sd * 60.) * .03 * (1. + 2. * ex); vec3 p = position; p.x = p.x * (fract(sd * 3.7) > .5 ? 1. : -1.) + sw * position.y; p.xy *= .94 + .12 * fract(sd * 11.3); vP = aPos + vec3(p.x * cs, p.y + hop, -p.x * sn); vN = normalize(vec3(-sn, .55, -cs)); vN = vec3(sn, .5, cs); 
#ifdef CALM
      vP = aPos + vec3(position.x * cs, position.y, -position.x * sn) * 1.12;
#endif
      float c = floor(sd * 31.99); vUv = (vec2(mod(c, 8.), 3. - floor(c / 8.)) + vec2(position.x + .5, position.y / 1.3)) / vec2(8., 4.); vUv.y = 1. - vUv.y; vC = vec4(.8 + .2 * fract(sd * 5.3)); vM = vec4(0); vL = aLamp.x * 4.; gl_Position = projectionMatrix * (viewMatrix * vec4(vP, 1.)); }`,
    fsHead: FH + 'uniform sampler2D uCr;\n', fs: `void main() {
#ifdef CALM
    // люди — м'які силуети, кольори сусідів зближені, щоб трибуна не рябіла
    vec2 g = vec2(vUv.x * 8., 4. - vUv.y * 4.), f = fract(g); g = (floor(g) + vec2(.5, .5)) / vec2(8., 4.); vec2 e = max(abs(f - vec2(.5, .33)) - vec2(.12, .19), 0.); float hd = length((f - vec2(.5, .80)) * vec2(1., 1.3)) - .125, d = min(length(e * vec2(1., 1.3)) - .18, hd), a = sat(.5 - d / .10); if (a < .05) discard;
    vec4 t = textureLod(uCr, vec2(g.x, 1. - g.y), 4.); vec3 zc = zoneC(vP); float zk = .52 + .22 * smoothstep(30., 130., length(vP - cameraPosition)); t.rgb = mix(t.rgb / max(t.a, .3), zc, zk); if (hd < .02) t.rgb = mix(vec3(.62, .49, .40), zc, zk);   // що далі, то одностайніша трибуна t.a = 1.;
#else
    vec4 t = texture(uCr, vUv); float a = sat((t.a - .4) / max(fwidth(t.a), .06) + .5); if (a < .05) discard;
#endif
    vec3 N = normalize(vN), V = normalize(cameraPosition - vP); if (dot(N, V) < 0.) N.xz = -N.xz; vec3 b = lin(t.rgb / max(t.a, .3)) * vC.x; float sh = shStatic(vP, N, .25); float wr = sat((dot(N, uSunDir) + .3) / 1.3); vec3 c = b * (uSunCol * sh * wr + shIrr(N) * .75 + LAMP * vL); vec4 q = outc(fog(c, vP)); o = vec4(q.rgb, a); }` });
  M.fence.forceSinglePass = true;   // двобічна сітка: одного проходу досить (інакше three малює її двічі)
  return { M, U };
}

// світ зі сіток world.js: матеріали, світло щогл у вершинах, глядачі. Повертає групу й список того, що кидає тінь
export function buildWorldGroup(W, mats, lampVerts) {
  const g = new T3.Group(), occ = [], L = W.lamps; g.name = 'world';
  for (const m of W.meshes) { const q = m.geometry; if (!q.attributes.aLamp) lampVerts(L, q); const k = mats.M[m.kind] || mats.M.solid, o = new T3.Mesh(q, k); o.name = m.name; o.matrixAutoUpdate = false; o.renderOrder = m.kind === 'fence' ? 20 : m.kind === 'foliage' ? 3 : 0; o.userData.kind = m.kind; o.userData.lod = m.lod; g.add(o); if (m.kind !== 'lamp') occ.push({ geometry: q, fence: m.kind === 'fence', leaf: m.kind === 'foliage' }); }
  const c = W.crowd; if (c && c.count) {   // глядачі порізані на шматки, щоб відсікати за кадром
    const cells = new Map(); for (let i = 0; i < c.count; i++) { const k = Math.floor(c.pos[i * 3] / 60) + ',' + Math.floor(c.pos[i * 3 + 2] / 60); (cells.get(k) || cells.set(k, []).get(k)).push(i); }
    const qp = new T3.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1.3, 0, -0.5, 1.3, 0]), 3); for (const ids of cells.values()) { const n = ids.length, P = new Float32Array(n * 3), Y = new Float32Array(n * 2), b = new T3.Box3(), v = new T3.Vector3(), t = new T3.BufferGeometry(), nn = new Float32Array(n * 3).fill(0); ids.forEach((i, j) => { P.set(c.pos.subarray(i * 3, i * 3 + 3), j * 3); Y[j * 2] = c.yaw[i]; Y[j * 2 + 1] = c.seed[i]; b.expandByPoint(v.set(P[j * 3], P[j * 3 + 1], P[j * 3 + 2])); nn[j * 3 + 1] = 1; });
      t.setAttribute('position', new T3.BufferAttribute(P, 3)); t.setAttribute('normal', new T3.BufferAttribute(nn, 3)); lampVerts(L, t); const q = new T3.InstancedBufferGeometry(); q.setAttribute('position', qp); q.setIndex([0, 1, 2, 0, 2, 3]); q.setAttribute('aPos', new T3.InstancedBufferAttribute(P, 3)); q.setAttribute('aYS', new T3.InstancedBufferAttribute(Y, 2)); q.setAttribute('aLamp', new T3.InstancedBufferAttribute(t.attributes.aLamp.array, 4, true)); q.instanceCount = n; q.boundingSphere = b.getBoundingSphere(new T3.Sphere()); q.boundingSphere.radius += 1.5; const o = new T3.Mesh(q, mats.M.crowd); o.matrixAutoUpdate = false; o.renderOrder = 2; o.name = 'crowd'; o.userData.kind = 'crowd'; g.add(o); } }
  return { group: g, occluders: occ };
}

// реклама: рядки атласу → шари масиву (кожен повторюється по ширині без щілин)
export function adsTexture(paint, rows, W = 2048) {
  const h = W / 8, cv = document.createElement('canvas'); cv.width = W; cv.height = h * rows; const c = cv.getContext('2d', { willReadFrequently: true }); paint(c, W, h * rows); const d = new Uint8Array(c.getImageData(0, 0, W, h * rows).data.buffer), t = new T3.DataArrayTexture(d, W, h, rows); t.format = T3.RGBAFormat; t.type = T3.UnsignedByteType; t.wrapS = T3.RepeatWrapping; t.wrapT = T3.ClampToEdgeWrapping; t.minFilter = T3.LinearMipmapLinearFilter; t.magFilter = T3.LinearFilter; t.generateMipmaps = true; t.anisotropy = 16; t.needsUpdate = true; return t;
}
