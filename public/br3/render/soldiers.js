/* ══════════════════════════════════════════════════════════════
   render/soldiers.js — усі бійці, яких видно збоку: до 100 людей, один виклик на рівень деталізації.
     const p = await createSoldiers(ctx)     частина сцени (ENGINE.md); дані — V.rows (SPEC 11.1), V.ids (номер бійця для кожного рядка, якщо є), V.selfId (номер)
     p.bone(рядок, 'muzzle' | 'eject' | 'top' | 'eye' | кістка, out3)   точне місце у світі (спалахи, ніки)
     p.stats = { drawn, posed, ms }
   Як це влаштовано: rig.js рахує позу кожного бійця (25 кісток) на процесорі → одна текстура RGBA32F (рядок текстури = боєць) → вершинний шейдер бере дві кістки на вершину.
   Тіло, три шоломи, три бронежилети (кожен рівень додає до попереднього), два рюкзаки — все це лежить в ОДНІЙ сітці на рівень; зайве згортається в точку за маскою. Стволи зблизька — окремими списками за видом, у тінях і вдалині — в тій самій сітці. Тож сто різних бійців = 3 виклики + по одному на вид зброї + 1 на кожен квадрат тіні.
   Друга зброя (на спині, в кобурі) — ті самі списки стволів із +.25 до номера бійця: шейдер бере тоді кістку 27 чи 28 (rig.X, текселі 53…57). Граната, бинт, бляшанка, кобура — items.js, окремий список лише для тих, у кого вони є.
   Далеких рахуємо рідше (місце й поворот — щокадру). Свого бійця у виді «очима» малюємо окремою докладнішою сіткою без голови й рук (data/own.bin) у позі, яку під камеру доводить ownbody.js; тінь — повне тіло в тій самій позі.
   Через 3 с після смерті тіло тане (окремий матеріал із прорідженням, щоб решта не платила за discard).
   ══════════════════════════════════════════════════════════════ */
import { NB, BS } from './skel.js';
import { createRig } from './rig.js'; import { ITEMS, fingers } from './items.js'; import { makeRay } from '../core/ray.js';
import { readG, levels, geometry, share } from './gmesh.js';
import { readClips } from './clips.js';
import { PAL, OUTFIT_GLSL } from './outfits.js'; import { createOwnBody, ownIndex, weave } from './ownbody.js';
const T3 = window.THREE, { min, max, hypot, floor } = Math, WT = 64, CAP = 128, META = NB * 2, RS = 20;

const HEAD = `uniform highp sampler2D uBones;
vec3 qr(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;
const VS = `in vec3 position; in vec4 aN, aB, aM; in vec2 aU; in float aS;
uniform vec3 uPal[48]; uniform float uTexOn;
centroid out vec3 vP, vN, vO; centroid out vec2 vU; out vec4 vC; flat out vec4 vI;
void main() {
  float m = aB.w; int s = int(aS + .5); bool z = aS - float(s) > .1; vec4 E = z || m > 29.5 ? texelFetch(uBones, ivec2(${META + 3}, s), 0) : vec4(-1.); vec4 G = texelFetch(uBones, ivec2(${META + 1}, s), 0);   // надягнуте: маски шолома, броні, рюкзака, зброї
  bool on = z ? m == E.x || m == E.y : m < .5 || m == G.x || (m > 4.5 && m < 7.5 && m <= G.y) || m == G.z || m == G.w || (m > 29.5 && (m == E.z || m == E.w));
  if (!on) { gl_Position = vec4(2., 2., 2., 1.); vP = vN = vO = vec3(0); vU = vec2(0); vC = vI = vec4(0); return; }
  int a = int(aB.x), b = int(aB.y); if (z) a = b = m < 11.5 ? 28 : 27; float w = aB.z * (1. / 255.); vec4 A = texelFetch(uBones, ivec2(${META}, s), 0), L = texelFetch(uBones, ivec2(${META + 2}, s), 0), q = texelFetch(uBones, ivec2(a * 2, s), 0); vec3 t = texelFetch(uBones, ivec2(a * 2 + 1, s), 0).xyz, p, n;
  { p = qr(q, position) + t; n = qr(q, aN.xyz); if (w < .998) { q = texelFetch(uBones, ivec2(b * 2, s), 0); t = texelFetch(uBones, ivec2(b * 2 + 1, s), 0).xyz; p = mix(qr(q, position) + t, p, w); n = mix(qr(q, aN.xyz), n, w); } }
  vP = rotY(p, A.w) + A.xyz; vN = rotY(n, A.w); vO = position; vI = vec4(aM.y, L.x, L.y, aM.z > 0. ? aM.z : L.z); float ao = aM.x * (1. / 255.);
  if (aM.y > 11.5) { vec2 k = floor(aU * 65535. + .5); float r = floor(k.x / 256.), b_ = floor(k.y / 256.), x = k.y - b_ * 256., mt = step(127.5, x); vC = vec4(vec3(r, k.x - r * 256., b_) / 255., ao); vC.rgb *= vC.rgb; vU = vec2((x - mt * 128.) / 127., mt); }   // зброя: колір, шорсткість і «метал» запечені у вершині
  else { vU = aU; vC = vec4(uPal[int(L.x + .5) * 12 + int(aM.y + .5)] * (.93 + .14 * fract(L.y * .37 + aM.y * .21)), ao); }
  vec4 V = viewMatrix * vec4(vP, 1.); gl_Position = projectionMatrix * V;
  if (aM.y > 5.5 && aM.y < 9.5) { V.z += .010; vec2 h = vec2(projectionMatrix[2][2] * V.z + projectionMatrix[3][2], projectionMatrix[2][3] * V.z + projectionMatrix[3][3]); gl_Position.z = h.x / h.y * gl_Position.w; }   // накладки й підсумки — на сантиметр ближче за глибиною: рукав під ними на згинах не протикає їх
}`;
const FS = `centroid in vec3 vP, vN, vO; centroid in vec2 vU; in vec4 vC; flat in vec4 vI; uniform sampler2D uC, uN, uWv; uniform float uTexOn, uUS; uniform vec4 uLook; uniform vec2 uGun; layout(location = 0) out vec4 o;
${OUTFIT_GLSL}
void main() {
#ifdef FADE
  if (hash12(gl_FragCoord.xy) < vI.w) discard;
#endif
  vec3 Ng = normalize(vN), N = Ng, c = vC.rgb, f0 = vec3(.04); float r = .9, ao = vC.a, d = distance(vP, uEye);
  if (vI.x > 11.5) { r = max(vU.x, .5); f0 = mix(f0, c, vU.y) * uGun.x; c *= (1. - vU.y) * uGun.y; }                              // великі пласкі грані без карти нормалей ловлять сонце цілком: без цього чорна рушниця на сонці біла
  else {
    c = outfit(c, vO, vI.x, vI.y, vI.z);
    if (uTexOn > .5) { vec4 t = texture(uC, vU); vec3 n = texture(uN, vU).rgb; n.xy = n.xy * 2. - 1.; c *= srgb(t.rgb) * 2.;
#ifndef LITE
      if (uLook.w > 0. && (vI.x < 7.5 ? vI.x < 2.5 || vI.x > 4.5 : vI.x > 8.5 && vI.x < 9.5)) { bool h = vI.x > 4.5; vec4 w = texture(uWv, vU * (h ? vI.w * 1.4525 : uUS * 107.5)) * 2. - 1.; if (h) w.zw = w.xy; float k = h ? .7 : .45; n.xy += w.zw * k; c *= 1. - 1.28 * k * dot(w.zw, w.zw); if (h) c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, .74); }      // власне тіло за пів метра від ока: справжнє переплетення (ownbody.js, weave)
#endif
      N = bump(Ng, vP, vU, n.xy); ao *= n.b; c *= mix(1., n.b, .8 * sat(d / 40. - .2)); }      // здалеку карта тіні грубша за щілину між жилетом і поясом: сонце туди не пускає запечене затінення
#ifndef LITE
    else if (d < 30.) { float k = sat(1.5 - d / 20.), f = vnoise(vO.xy * vec2(9., 13.) + vO.zx * 7. + vI.z), g = vnoise(vec2(vO.x + vO.z, vO.y) * 60.); c *= 1. + k * (.28 * (f - .5) + .14 * (g - .5)); }
#endif
    c = mix(c, vec3(.150, .118, .078), sat(.30 - (vP.y - hgt(vP.xz))) * 1.1 * (.5 + .5 * vnoise(vO.xy * 14. + vO.z * 9.)));            // пил на черевиках і колінах
    if (vI.x > 7.5 && vI.x < 8.5) { r = .08; f0 = vec3(.06); }
    else { f0 = vec3(uLook.z); float e = 1. - abs(dot(N, normalize(uEye - vP))); c *= uLook.x + uLook.y * e * e * e; }                       // тканина темніша за траву, а край тіла світиться ворсом: обрис видно і на сонці, і в тіні лісу
  }
  if (uLook.w > 0. && !gl_FrontFacing) { N = -N; Ng = -Ng; c *= .10; ao *= .2; }                      // виворіт власного тіла — темна підкладка, а не земля крізь край
  if (uLook.w > 0.) ao = sqrt(ao) * uLook.w;                                                        // своє тіло зблизька: у власній тіні його підсвічує земля довкола, запечене затінення вдвічі м'якше
  c = litX(c, vP, N, Ng, r, f0, ao); if (uLook.w > 0.) gSun = max(gSun, .5); o = outc(fog(c, vP));
#ifndef LITE
  MOVER(o)
#endif
}`;

export const looks = E => { E.mat({ vsHead: HEAD, vs: VS, fs: FS }); E.mat({ vsHead: HEAD, vs: VS, fs: FS, defines: { FADE: 1 } }); E.cast({ vsHead: HEAD, vs: VS }); };   // шейдери наперед (early.js)
export async function createSoldiers(ctx) {
  const { R, W, data, phone, mat, castMat, tex } = ctx, [sb, gb, cb, ob] = await Promise.all([data.bin(phone ? 'soldier-lite.bin' : 'soldier.bin'), data.bin('guns-w.bin'), data.bin('clips.bin').catch(() => null), data.bin('own.bin').catch(() => null)]);
  if (!W.ray) W.ray = makeRay(W);                                                    // край підвіконня для перелазу шукає rig.js; той самий промінь бере й match.js
  const S = readG(sb).m, _ = [S.L0, S.L1, S.L2].forEach(fingers), Gm = readG(gb).m, clips = cb ? readClips(cb) : null, rig = createRig({ W, n: CAP, clips }), bone = b => b === 3 || b === 4 ? 24 : 23;
  const GN = [1, 2, 3, 4, 5, 6], gun = (g, l) => [Gm[`w${g}_${phone ? min(2, l + 1) : l}`], { mask: 10 + g, bone }], level = l => [S['L' + l], ...GN.map(g => gun(g, l))];

  // ── текстура кісток: 25 × 2 текселі + [x y z yaw] [маски надягнутого] [костюм, номер, танення, —] ──
  const T = new Float32Array(WT * CAP * 4), bt = new T3.DataTexture(T, WT, CAP, T3.RGBAFormat, T3.FloatType); bt.minFilter = bt.magFilter = T3.NearestFilter; bt.generateMipmaps = false; bt.needsUpdate = true; R.initTexture(bt); const gl = R.getContext();
  // рядки 0…n−1 однією операцією (частини DataTexture three шле по рядку — сто викликів)
  const upload = n => { const p = R.properties.get(bt), st = R.state; if (!p.__webglTexture) return; st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D, p.__webglTexture); st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4); st.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); st.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); st.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WT, n, gl.RGBA, gl.FLOAT, T); };
  let uC = null, uN = null, oC = null, oN = null; const skin = async n => { const t = await tex.plain(n, { aniso: 8 }); return t.userData.missing ? null : t; }; [uC, uN, oC, oN] = await Promise.all([skin(phone ? 'soldier-lite.webp' : 'soldier.webp'), skin(phone ? 'soldier_n-lite.webp' : 'soldier_n.webp'), ob && skin(phone ? 'own_c-lite.webp' : 'own_c.webp'), ob && skin(phone ? 'own_n-lite.webp' : 'own_n.webp')]);
  const grey = new T3.DataTexture(new Uint8Array([188, 188, 188, 255]), 1, 1); grey.needsUpdate = true;
  const uniforms = { uBones: { value: bt }, uPal: { value: PAL.flat().map(c => new T3.Vector3(...c)) }, uC: { value: uC || grey }, uN: { value: uN || grey }, uTexOn: { value: uC && uN ? 1 : 0 }, uUS: { value: 1 }, uWv: { value: grey }, uLook: { value: new T3.Vector4(.7, 1.3, .02, 0) }, uGun: { value: new T3.Vector2(.2, .5) } };
  const M = mat({ vsHead: HEAD, vs: VS, fs: FS, uniforms, defines: { BODYM: '1.6' } }), MF = mat({ vsHead: HEAD, vs: VS, fs: FS, uniforms, defines: { FADE: 1, BODYM: '1.6' } }), D = castMat({ vsHead: HEAD, vs: VS, uniforms: { uBones: uniforms.uBones, uPal: uniforms.uPal, uTexOn: uniforms.uTexOn } });

  // ── сітки: L0 L1 L2 у кадрі, L1 танучі, L1 ближній квадрат тіні, L2 дальній. Стволи зблизька — окремими списками за видом: шість згорнутих гвинтівок у кожному бійці коштували б третину всіх трикутників ──
  const mesh = levels([...[0, 1, 2].map(level), [S.L0], [S.L1], ...GN.map(g => [gun(g, 0)]), ...GN.map(g => [gun(g, 1)]), GN.map(g => gun(g, 2)), [ITEMS]]), base = geometry(mesh), index = mesh.L.map(I => new T3.BufferAttribute(I, 1)), group = new T3.Group(), cast = new T3.Group(), all = [];
  const make = (l, m, to, o, b = base, I = index[l]) => { const g = share(b, I), a = new T3.InstancedBufferAttribute(new Float32Array(CAP), 1); a.setUsage(T3.DynamicDrawUsage); g.setAttribute('aS', a); g.instanceCount = 0; const h = new T3.Mesh(g, m); h.frustumCulled = false; h.matrixAutoUpdate = false; h.visible = false; if (o) h.renderOrder = o; to.add(h); const L = { h, g, a, n: 0, was: new Float32Array(CAP).fill(-1), wn: -1 }; all.push(L); return L; };
  const pic = [3, 4, 2].map(l => make(l, M, group)), arm = [0, 1].map(l => [null, ...GN.map(g => make(4 + l * 6 + g, M, group))]), arms = [...arm[0], ...arm[1]].filter(Boolean), fade = make(1, MF, group), hold = make(18, M, group), slung = make(17, M, group), fadeS = make(17, MF, group), more = [hold, slung, fadeS], nearS = make(17, D, cast), farS = make(17, D, cast), near = make(phone ? 2 : 1, D, cast), far = make(2, D, cast);
  // власне тіло «очима»: своя сітка й розгортка (tools/br3_own.py), та сама програма; нема файла — ті самі трикутники зі звичайного бійця
  const OF = ob && oC && oN ? readG(ob) : null, og = OF && geometry(OF.m.own); let wv = grey; if (OF && !phone) { const w = weave(); wv = new T3.DataTexture(w.px, w.n, w.n); wv.wrapS = wv.wrapT = T3.RepeatWrapping; wv.magFilter = T3.LinearFilter; wv.minFilter = T3.LinearMipmapLinearFilter; wv.generateMipmaps = true; wv.anisotropy = 4; wv.needsUpdate = true; R.initTexture(wv); }
  const MO = OF ? mat({ vsHead: HEAD, vs: VS, fs: FS, side: T3.DoubleSide, defines: { BODYM: '1.2' }, uniforms: { ...uniforms, uC: { value: oC }, uN: { value: oN }, uTexOn: { value: 1 }, uUS: { value: OF.J.us }, uWv: { value: wv }, uLook: { value: new T3.Vector4(.76, .5, .025, 2) } } }) : M, body = make(0, MO, group, 0, og || base, og ? og.index : new T3.BufferAttribute(ownIndex(mesh, mesh.L[3]), 1)), mine = createOwnBody();
  const begin = L => { L.n = 0; }, put = (L, v) => { if (L.n < CAP) L.a.array[L.n++] = v; };
  const end = L => { const { a, n } = L; L.h.visible = n > 0; L.g.instanceCount = n; if (!n) return; let same = n === L.wn; for (let i = 0; same && i < n; i++) same = a.array[i] === L.was[i]; if (same) return; L.was.set(a.array); L.wn = n; a.clearUpdateRanges(); a.addUpdateRange(0, n); a.needsUpdate = true; };

  // ── стан між кадрами ──
  const RC = new Float32Array(CAP * RS), seen = new Int32Array(CAP).fill(-9), acc = new Float32Array(CAP), lod = new Int8Array(CAP).fill(-1), dist = new Float32Array(CAP), slotOf = new Int16Array(CAP).fill(-1), list = new Int16Array(CAP); const lim = [210, 40]; let me = -1, bodyOk = false, frame = 0, clock = 0, nl = 0, t0 = 0, warmN = 0; const stats = { drawn: 0, posed: 0, ms: 0 };
  const inside = (pl, x, y, z, r) => { for (let k = 0; k < 6; k++) { const p = pl[k], n = p.normal; if (n.x * x + n.y * y + n.z * z + p.constant < -r) return false; } return true; };

  function advance(V, view) {
    t0 = performance.now(); frame++; const n = min(V.n | 0, CAP - 1), Rw = V.rows, ids = V.ids, dt = V.dt || 0, map = view.map, eyes = V.mode === 'eyes', K = 1.8 * view.pxPerRad, k0 = phone ? K / 6 : lim[0] / view.lod ** .5, k1 = phone ? K / 22 : lim[1] / view.lod ** .5; nl = 0; stats.posed = 0; pic.forEach(begin); arms.forEach(begin); more.forEach(begin); begin(fade); begin(body); clock += dt; let hi = -1;
    for (let r = 0; r < n; r++) {
      const o = r * RS, s = ids ? ids[r] & 127 : r, c = s * RS, x = Rw[o], y = Rw[o + 1], z = Rw[o + 2]; slotOf[r] = s; for (let k = 0; k < RS; k++) RC[c + k] = Rw[o + k]; const back = seen[s] !== frame - 1; seen[s] = frame; list[nl++] = s; if (s > hi) hi = s; if (back) { rig.reset(s); acc[s] = 0; lod[s] = -1; }
      const d = max(.3, hypot(x - view.x, y + .9 - view.y, z - view.z)), px = K / d, dead = RC[c + 17], vis = !map && inside(view.planes, x, y + .8, z, 1.35), own = eyes && s === V.selfId; dist[s] = d; acc[s] += dt;
      // рівень: за висотою на екрані, з запасом, щоб не смикався на межі
      let l = lod[s]; if (l < 0) l = px > k0 ? 0 : px > k1 ? 1 : 2; else { if (l > 0 && px > k0 * 1.08) l = 0; else if (l === 0 && px < k0 * .92) l = 1; if (l === 2 && px > k1 * 1.08) l = 1; else if (l === 1 && px < k1 * .92) l = 2; } lod[s] = l;
      // як часто рахувати позу
      const iv = own || back ? 0 : vis ? (dead > 1.8 ? .066 : px > 130 ? 0 : px > 64 ? .0155 : px > 34 ? .033 : .05) : d < 60 ? .05 : .13, tx = s * WT * 4, ph = clock + s * .618034 * iv;      // у секундах, а не в кадрах: на 240 к/с далекий бігун не коштує вчетверо дорожче
      if (!iv || floor(ph / iv) !== floor((ph - dt) / iv) || (vis && acc[s] > .1)) { rig.pose(s, RC, c, acc[s], d < 32 || own, T, tx); acc[s] = 0; stats.posed++; { const X = rig.X, e = tx + (META + 3) * 4; T[e] = X[7] ? 10 + X[7] : -1; T[e + 1] = X[15] ? 11 : -1; T[e + 2] = X[16] ? 30 + X[16] : -1; T[e + 3] = X[15] || RC[c + 12] === 1 ? 36 : -1; for (let k = 0; k < 4; k++) { T[e + 4 + k] = X[k]; T[e + 8 + k] = X[4 + k]; T[e + 12 + k] = X[8 + k]; T[e + 16 + k] = X[12 + k]; } } if (own) { if (back || dead >= 0 || s !== me) mine.cut(); me = s; bodyOk = dead < 0 && mine.bend(T, tx, RC, c, V.cam, dt); } }
      const m = tx + META * 4, g = RC[c + 15] | 0, lk = RC[c + 16] | 0, hl = g & 3, vs = g >> 2 & 3, bg = g >> 4 & 3; T[m] = x; T[m + 1] = y; T[m + 2] = z; T[m + 3] = RC[c + 3]; T[m + 4] = hl || 4; T[m + 5] = vs ? 4 + vs : -1; T[m + 6] = bg ? 7 + bg : -1; T[m + 7] = RC[c + 12] > .5 && RC[c + 9] < 1.5 ? 10 + RC[c + 12] : RC[c + 12] > .5 ? 10 + RC[c + 12] : -1; T[m + 8] = lk & 3; T[m + 9] = lk >> 2; T[m + 10] = dead > 2.3 ? min(1, (dead - 2.3) / .7) : 0;
      if (!vis) continue; if (own) { if (bodyOk && RC[c + 8] <= 1.6) put(body, s); continue; } const e = tx + (META + 3) * 4, b2 = T[e] - 10; if (dead > 2.3) { if (dead < 3) { put(fade, s); if (b2 > 0) put(fadeS, s + .25); } } else { put(pic[l], s); if (l < 2) { if (RC[c + 12] > .5 && RC[c + 12] < 6.5) put(arm[l][RC[c + 12] | 0] || arm[l][3], s); if (b2 > 0) put(arm[l][b2], s + .25); if (T[e + 1] > 0) put(arm[l][1], s + .25); if (T[e + 2] > 0 || T[e + 3] > 0) put(hold, s); } else if (b2 > 0) put(slung, s + .25); }
    }
    if (warmN > 0) { dry(...pic, ...arms, ...more, fade, body); hi = CAP - 1; }
    pic.forEach(end); arms.forEach(end); more.forEach(end); end(fade); end(body); stats.drawn = pic[0].n + pic[1].n + pic[2].n + fade.n + body.n; if (hi >= 0) upload(hi + 1); const ms = performance.now() - t0; stats.ms += (ms - stats.ms) * .05;
  }
  function shade(V, view, L, Z, r) { begin(L); begin(Z); if (V.mode !== 'map') for (let i = 0; i < nl; i++) { const s = list[i], c = s * RS; if (RC[c + 17] > 2.7 || s === V.bare && RC[c + 9] > 1.5) continue; if (inside(view.planes, RC[c], RC[c + 1] + .8, RC[c + 2], r)) { put(L, s); if (T[(s * WT + META + 3) * 4] > 0) put(Z, s + .25); } } if (warmN > 0) dry(L, Z); end(L); end(Z); }

  const none = (...L) => { for (const l of L) { begin(l); end(l); } };
  // прогін до бою: кожен рівень малюється один раз глибоко під землею, щоб його вершини потрапили на відеокарту зараз, а не коли підбіжить перший ворог
  const dry = (...L) => { T[(CAP - 1) * WT * 4 + META * 4 + 1] = -400; for (const l of L) if (!l.n) put(l, CAP - 1); };

  return { name: 'soldiers', order: 5, warm() { warmN = 8; }, group, cast, near: null, stats, lim, look: uniforms.uLook.value, ownLook: MO.uniforms.uLook.value, gunLook: uniforms.uGun.value, rig, rowSlot: slotOf,
    update(V, view) {
      if (view.pass === 0) advance(V, view);
      else if (view.pass === 1) none(near, nearS, far, farS);
      else if (view.pass === 2) { none(far, farS); shade(V, view, near, nearS, 1.2); }
      else { none(near, nearS); shade(V, view, far, farS, 1.2); if (warmN > 0) warmN--; }
    },
    bone(r, name, out) { const s = r >= 0 && r < CAP ? slotOf[r] : -1; if (s < 0 || seen[s] < frame - 1) return null; return rig.bone(s, name, RC, s * RS, out); },
    dispose() { for (const L of all) L.g.dispose(); base.dispose(); if (og) { og.dispose(); MO.dispose(); oC.dispose(); oN.dispose(); if (wv !== grey) wv.dispose(); } M.dispose(); MF.dispose(); D.dispose(); bt.dispose(); grey.dispose(); if (uC) uC.dispose(); if (uN) uN.dispose(); } };
}
