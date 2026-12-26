/* ══════════════════════════════════════════════════════════════
   render/props.js — усі речі, що стоять у світі й не є будинком чи рослиною: паркани, камені, стовпи з дротами, авто, мости, орієнтири, а ще здобич на підлозі й ящик із парашутом.
     createProps(ctx) → part (SPEC 11.2).   Моделі — build/props.js, матеріали — MAT у build/propkit.js, розміри колізій — KIND у core/world.js.
   Як малюється: усі моделі й усі рівні лежать в ОДНОМУ буфері вершин; розстановка — у текстурі uInst (3 текселі на річ). За кадр процесор відкидає невидиме (клітинки 32 м → речі), вибирає рівень
   за відстанню і видає відеокарті один список (WEBGL_multi_draw). Для three це один об'єкт на прохід: скрипт майже нічого не коштує, скільки б видів речей не було на екрані.
   Колір: шар текстури ÷ його середній колір × колір матеріалу (або речі) + стерті ребра, пил згори, бризки землі знизу, мох із затінку; щілинна тінь запечена у вершини (propbake.js).
   ══════════════════════════════════════════════════════════════ */
import { mat, castMat, G } from './glsl.js';
import { MAT } from '../build/propkit.js';
import { layout, WIRE } from '../build/props.js'; import { one as worker, ready as madeFile, KEEP } from '../build/pool.js';
import { bakeAO, aoShaders } from './propbake.js'; import { early } from './early.js';
const T3 = window.THREE, { floor, max, min, sqrt, ceil, abs } = Math, CS = 32, IW = 256;
const lin = h => { const c = parseInt(h.slice(1), 16), f = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return [f(c >> 16), f(c >> 8 & 255), f(c & 255)]; };

/* ───────── шейдер ───────── */
const VS = `in vec3 position; in vec4 aN; in vec2 aU; in vec4 aM; uniform highp sampler2D uInst; uniform highp usampler2D uIds; uniform ivec4 uBase[UBN];
#ifndef CAST
uniform highp sampler2D uMt, uAO; uniform sampler2DArray uW, uB; out vec3 vP, vN; out vec4 vQ, vK; out vec2 vU; out float vH; flat out vec4 fA, fB, fC, fD, fE; flat out float fV;
#endif
void main() { int k = uBase[DRAWID >> 2][DRAWID & 3] + gl_InstanceID, id = int(texelFetch(uIds, ivec2((k >> 2) & 63, k >> 8), 0)[k & 3]); ivec2 q = ivec2((id & 255) * 3, id >> 8); vec4 A = texelFetch(uInst, q, 0), B = texelFetch(uInst, q + ivec2(1, 0), 0);
  vec3 l = position * vec3(B.x, B.y, B.y); l.y += B.z * l.x + B.w * l.z; vec3 P = rotY(l, A.w) + A.xyz;
#ifndef CAST
  vec4 C = texelFetch(uInst, q + ivec2(2, 0), 0); vec3 n = aN.xyz; n = vec3(n.x - B.z * n.y, n.y, n.z - B.w * n.y); vP = P; vN = rotY(n / max(length(n), 1e-5), A.w); int s = int(aM.x * 255. + .5);
  vec4 a = texelFetch(uMt, ivec2(0, s), 0), b = texelFetch(uMt, ivec2(1, s), 0), c = texelFetch(uMt, ivec2(2, s), 0), d = texelFetch(uMt, ivec2(3, s), 0), e = texelFetch(uMt, ivec2(4, s), 0); int f = int(e.w);
  float h1 = fract(C.x * 7.317 + aM.w * 157.77), h2 = fract(C.x * 3.731 + aM.w * 91.17); vec3 t = (f & 1) > 0 && C.y >= 0. ? pow(vec3(floor(C.y / 65536.), mod(floor(C.y / 256.), 256.), mod(C.y, 256.)) / 255., vec3(2.2)) : a.rgb;
  t *= (1. + (h1 - .5) * e.x) * mix(vec3(1.03, 1., .95), vec3(.96, 1., 1.05), h2); fA = vec4(t, a.w); fB = b; fC = c; fD = d * vec4(1., C.z, C.z, 1.); if (C.w > 0.) fD.w = 0.;
  vec3 m = a.w < 32. ? textureLod(uW, vec3(.5, .5, a.w), 20.).rgb : textureLod(uB, vec3(.5, .5, a.w - 32.), 20.).rgb; fE = vec4(max(m * m, vec3(.003)), e.w); fV = e.y; vU = aU * 64. * b.y + ((f & 16) > 0 ? vec2(0) : vec2(h1 * 5.3, h2 * 3.7));
  vK = vec4(fA.rgb, b.z); if ((f & 32) > 0) { vec2 k = floor(aU * 32767. + 32768.5); float r = floor(k.x / 256.), bl = floor(k.y / 256.), x = k.y - bl * 256., mt = step(127.5, x); vec3 q = vec3(r, k.x - r * 256., bl) / 255.; vK = vec4(q * q, (x - mt * 128.) / 127.); fB.w = mt * .85; vU = l.xz * 3.; }   // зброя: колір, шорсткість і метал — у вершині
  vQ = vec4(texelFetch(uAO, ivec2(gl_VertexID & 1023, gl_VertexID >> 10), 0).r, aM.yz, C.x); vH = C.w > 0. ? 9. : l.y;
#endif
  gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.)); }`;
const FS = `in vec3 vP, vN; in vec4 vQ, vK; in vec2 vU; in float vH; flat in vec4 fA, fB, fC, fD, fE; flat in float fV; uniform sampler2DArray uW, uWn, uB, uBn; uniform vec4 uMo; layout(location = 0) out vec4 o;
void main() { float q = dot(vN, vN), dist = distance(vP, cameraPosition), near = 1. - smoothstep(25., 60., dist); vec3 Ng = vN * inversesqrt(max(q, 1e-6)); float ed = smoothstep(.05, .36, 1. - q); int f = int(fE.w); vec2 dx = dFdx(vU), dy = dFdy(vU); vec4 T; vec3 n;
#ifdef CALM
  dx *= 4.; dy *= 4.;                                                    // телефон: малюнок м'якший
#endif
  // малюнок поверхні: відносно середнього кольору шару
  if (fA.w < 32.) { vec3 u = vec3(vU, fA.w); T = textureGrad(uW, u, dx, dy); n = textureGrad(uWn, u, dx, dy).xyz;
#ifndef LITE
    if ((f & 2) > 0) T = mix(T, textureGrad(uW, vec3(vU.yx * .57 + vec2(.31, .77), fA.w), dy * .57, dx * .57), smoothstep(.36, .64, vnoise(vP.xz * .43 + vP.y * .37 + vQ.w * 23.)));   // великі залізні стіни: друга вибірка ламає повтор плям
#endif
  } else { vec3 u = vec3(vU, fA.w - 32.); T = textureGrad(uB, u, dx, dy); n = textureGrad(uBn, u, dx, dy).xyz; }
  vec3 raw = T.rgb * T.rgb, tx = clamp(raw / fE.rgb, 0., 3.); float big = vnoise(vP.xz * 1.7 + vP.y * 1.1 + vQ.w * 37.) * .62 + vnoise(vP.xz * 7.3 + vP.yy * vec2(6.1, 5.3)) * .38, g = T.a * .55 + big * .45, rough = vK.a, met = fB.w, ao = vQ.x * mix(1., n.z, .85);
  vec3 c = vK.rgb * mix(vec3(1.), (f & 2) > 0 ? vec3(min(lum(tx), 1.7)) : tx, fB.x); c *= 1. + fV * (big - .5) * 2.; float ru = 0.; if ((f & 2) > 0) { float rr = smoothstep(.01, .09, (T.r - T.g) / (T.r + T.g + .02)); ru = rr * smoothstep(.38, .60, vnoise(vP.xz * .55 + vP.y * .6 + vQ.w * 61.) + vQ.y * .5); c = mix(c * mix(1., 1. / max(mix(1., min(lum(tx), 1.7), fB.x), .12), rr), raw * 1.25, ru); }
  // під власним дахом (зупинка, кіоск, вагон) небо вже відібрала карта затінку рушія: беремо менше з двох, а не добуток — інакше всередині чорно
  float op = smoothstep(.70, .42, vQ.x); if (op > 0.) ao = mix(ao, ao / max(topAt(vP, Ng).x, vQ.x), op);
  // стерте: ребра, місця з wear — видно те, що під фарбою (чи світліше старе дерево, камінь)
  float w = clamp((ed * .85 + vQ.y * 1.5 + (g - .5) * 1.1 - (1. - fC.w)) * 3.2, 0., 1.); c = mix(c, fC.rgb * mix(1., lum(tx), .45), w); ru = max(ru, (f & 2) > 0 ? w : 0.); rough = mix(rough, .93, ru); met *= 1. - ru;
  vec3 N = near > 0. || dist < 200. ? bump(Ng, vP, vU, (n.xy * 2. - 1.) * fD.x) : Ng;
  // пил і дрібне сміття на верхніх гранях, бризки землі біля низу, загальний бруд
  float up = smoothstep(.45, .92, Ng.y), du = fD.z * up * smoothstep(.12, .75, big + (.5 - T.a) * .5 + vQ.z * .5); c = mix(c, vec3(.185, .155, .105) * (.75 + .5 * big), du * .8); rough = mix(rough, .97, du); met *= 1. - du;
  float so = fD.w * smoothstep(.50, .04, vH + (g - .5) * .38) * (.45 + .55 * smoothstep(.3, .7, big)) + vQ.z * smoothstep(.25, .85, g + vQ.z * .4) * .8; so = min(so, .92); c = mix(c, vec3(.135, .108, .072) * (.7 + .6 * T.a), so); rough = mix(rough, .96, so); met *= 1. - so;
  // мох і лишайник: там, куди сонце не дістає, і де довго лежить вода
  if (fD.y > .01) { float m = fD.y * smoothstep(.50, .82, big * .45 + vnoise(vP.xz * 5.1 + vP.y * 4.3) * .25 + (1. - T.a) * .14 + max(dot(Ng, vec3(.80, 0., -.38)), 0.) * .24 + max(Ng.y, 0.) * .20 + (1. - ao) * .16 - ed * .10 + smoothstep(.7, 0., vH) * .10); if (m > .004) { vec3 mc = vec3(.082, .098, .034); if (uMo.x >= 0.) { vec3 u = vec3(vU * uMo.y, uMo.x); vec4 mt = textureGrad(uB, u, dx * uMo.y, dy * uMo.y); mc = mt.rgb * mt.rgb * vec3(1.05, .95, .9); m = smoothstep(.12, .75, m * (.55 + .9 * mt.a)); } c = mix(c, mc, m * .9); rough = mix(rough, 1., m); met *= 1. - m; } }
#ifndef LITE
  rough = clamp(rough + (.5 - T.a) * .12, .08, 1.);
#endif
  vec3 f0 = mix(vec3(.04), c, met); if ((f & 8) > 0) f0 *= .35; vec3 lt = litX(c * (1. - met), vP, N, Ng, rough, f0, ao); if ((f & 64) > 0) lt += c * uSunCol * .42 * smoothstep(.15, -.7, dot(N, uSunDir)); o = outc(fog(lt, vP)); }`;   // 64 — тканина купола: сонце просвічує; тінь тут не питаємо, бо купол сам кидає її на свою вивороту плямами

/* дроти: стрічка, повернута до ока, не тонша за піксель; тонше — прозоріша */
const WVS = `in vec3 position; in vec4 aA, aB; out vec3 vP; out float vA; uniform vec2 uPx; void main() { float t = position.x; vec3 P = mix(aA.xyz, aB.xyz, t); P.y -= 4. * aA.w * t * (1. - t); vec3 T = aB.xyz - aA.xyz; T.y -= 4. * aA.w * (1. - 2. * t); P.xz += uWind.xy * sin(uTime * 1.7 + aA.x) * .05 * aA.w * 4. * t * (1. - t); vec3 V = P - uEye; float d = length(V); vec3 S = normalize(cross(T, V)); float r = aB.w, m = max(r, d * uPx.x * .62); vA = clamp(r / m * 1.6, .27, 1.); vP = P; gl_Position = projectionMatrix * (viewMatrix * vec4(P + S * m * position.y, 1.)); }`;
/* мітка «тут є що підняти»: біла крапка 4 пікселі, світність прив'язано до витримки, тож у хаті й надворі однакова */
const TVS = `in vec2 position; in vec4 aT; out vec2 vQ; uniform vec2 uPx; void main() { vQ = position; vec3 P = aT.xyz, V = P - uEye; float d = length(V); P -= V / d * .10; vec4 q = projectionMatrix * (viewMatrix * vec4(P, 1.)); q.xy += position * uPx * q.w; gl_Position = q; }`;
/* світіння зброї на підлозі: м'який стовпчик світла й пляма під нею; стіни його закривають, здалеку плавно зникає */
const GVS = `in vec3 position; in vec4 aT; out vec3 vQ; out float vA; uniform vec2 uR; void main() { vec3 P = aT.xyz, V = P - uEye; float d = length(V); vQ = position; vA = smoothstep(uR.x, uR.y, d) * mix(.45, 1., smoothstep(1., 4., d)) * (.86 + .14 * sin(uTime * 2.6 + aT.x + aT.z)); if (position.z > .5) P += vec3(position.x, .05, position.y) * .62; else { vec3 S = normalize(vec3(V.z, 0., -V.x) + vec3(1e-5, 0., 0.)); P += S * position.x * max(.24, d * .0085) + vec3(0., (position.y * .5 + .5) * max(1.7, d * .085), 0.); } gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.)); }`;
const GFS = `in vec3 vQ; in float vA; layout(location = 0) out vec4 o; void main() { float g; if (vQ.z > .5) g = pow(max(0., 1. - length(vQ.xy)), 1.7) * .75; else { float x = 1. - abs(vQ.x), y = vQ.y * .5 + .5; g = x * x * pow(1. - y, .9) * smoothstep(0., .05, y); } o = outc(mix(vec3(.10, .62, 1.), vec3(.75, .95, 1.), g * g) * g * vA * 1.15 / max(expo(), 1e-3)); o.a = clamp(g * vA * .75, 0., 1.); }`;
const TFS = `in vec2 vQ; layout(location = 0) out vec4 o; void main() { float r = dot(vQ, vQ); if (r > 1.) discard; o = outc(mix(vec3(1.6), vec3(.02), smoothstep(.45, .62, r)) / max(expo(), 1e-3)); }`;
const WFS = `in vec3 vP; in float vA; layout(location = 0) out vec4 o; void main() { o = outc(fog(vec3(.012, .0115, .011) * (uSunCol * .35 + ambO(vP, vec3(0, 1, 0)).rgb), vP)); o.a = vA; }`;

/* ───────── шейдери наперед (early.js) ─────────
   UB — місць під рівні моделей (по чотири у векторі): сталою, щоб текст не чекав на самі моделі; зараз їх 472 на ПК */
const UB = phone => phone ? 96 : 128, HD = ext => ext ? '#extension GL_ANGLE_multi_draw : require\n#define DRAWID gl_DrawID\n' : 'uniform int uDraw;\n#define DRAWID uDraw\n', VSN = n => VS.replace('UBN', n);
const drawId = (m, ext) => { m.vertexShader = (ext ? HD(ext) : '') + (ext ? m.vertexShader : m.vertexShader.replace('uniform mat4 modelMatrix', HD(ext) + 'uniform mat4 modelMatrix')); return m; };
/* затінення речей із файла: той самий R8 1024×h, що його пече bakeAO */
const aoTex = ({ h, d }) => { const t = new T3.DataTexture(d, 1024, h, T3.RedFormat, T3.UnsignedByteType); t.minFilter = t.magFilter = T3.NearestFilter; t.unpackAlignment = 1; t.needsUpdate = true; t.userData = { target: t }; return t; };
export const bakes = E => { if (!E.lite || window.BR3_KEEP) aoShaders(E); }, looks = E => { const ext = E.R.getContext().getExtension('WEBGL_multi_draw'), vs = VSN(UB(E.lite)); E.add(drawId(mat({ vs, fs: FS }), ext)); E.add(drawId(castMat({ vs }), ext)); E.mat({ vs: WVS, fs: WFS }); E.mat({ vs: TVS, fs: TFS }); };

/* ───────── частина сцени ───────── */
export async function createProps(ctx) {
  const { R, W, phone } = ctx, gl = R.getContext(), t0 = performance.now(), [TW, TB, guns] = await Promise.all([ctx.tex.layers('walls.webp', { n: 12 }), ctx.tex.layers('bark.webp', { n: 7 }), ctx.data ? ctx.data.bin('guns-w.bin').catch(() => null) : null]), T1 = performance.now();
  const ext = gl.getExtension('WEBGL_multi_draw'), { models, nml, nv, ni, P, N, U, M, I, tile, box, LO, LC } = await worker('props', { phone: !!phone, guns }), L = layout(W, models), nm = models.length;

  /* 1. усі моделі — одним буфером із build/props.js packProps (рахує робітник); ml — «модель × рівень» */
  const UBN = max(UB(phone), ceil(nml / 4));
  const T2 = performance.now(), aoF = phone && madeFile('ao-lite') ? await madeFile('ao-lite').catch(() => null) : null, AO = aoF && aoF.nv === nv && aoF.nb === box.length ? aoTex(aoF) : (await early(R, 'props bakes', bakes), bakeAO(R, { P, N, I: I.subarray(0, ni), tile, box, dirs: phone ? 48 : 96, size: phone ? 2048 : 4096 })); if (window.BR3_KEEP) KEEP('ao', { nv, nb: box.length, h: AO.image.height, t: AO }); const T3a = performance.now();

  /* 2. таблиця матеріалів: 5 текселів на рядок */
  const names = (T, def) => (T.info && T.info.length ? T.info.map(q => q.name) : def), nW = names(TW, ['plaster', 'plaster2', 'brick', 'concrete', 'planks', 'floor', 'lino', 'slate', 'tiles', 'corr', 'barrel', 'paint2']), nB = names(TB, ['pine', 'birch', 'oak', 'straw', 'cut', 'rock', 'moss']), hasB = !TB.missing;
  const ALT = { barrel: ['barrel', 'paint', 'paint2', 'metal', 'corr', 'concrete'], planksp: ['planksp', 'planks'], seam: ['seam', 'corr'], slate: ['slate', 'corr'], plaster: ['plaster', 'plaster2', 'concrete'], bark: ['pine', 'bark_pine', 'oak', 'bark_oak'], birch: ['birch', 'bark_birch'], cut: ['cut'], straw: ['straw'], rock: ['rock'], moss: ['moss'] }, FB = { bark: 'planks', birch: 'plaster', cut: 'planks', straw: 'planks', rock: 'concrete' };
  const find = n => { for (const a of ALT[n] || [n]) { let i = nW.indexOf(a); if (i >= 0 && i < TW.count) return [i, (TW.info && TW.info[i] && [].concat(TW.info[i].size)[0]) || 2.5]; i = hasB ? nB.indexOf(a) : -1; if (i >= 0 && i < TB.count) return [32 + i, (TB.info && TB.info[i] && [].concat(TB.info[i].size)[0]) || 1]; } return FB[n] ? find(FB[n]) : [Math.min(3, TW.count - 1), 2.5]; };
  const mt = new Float32Array(MAT.length * 20); MAT.forEach((q, i) => { const [l, sz] = find(q.l), t = lin(q.t), e = lin(q.e); mt.set([...t, l, q.k, q.s / sz, q.r, q.m, ...e, q.w, q.n1, q.moss, q.dust, q.soil, q.v ?? .24, q.mv ?? .12, 0, q.f], i * 20); }); const uMt = new T3.DataTexture(mt, 5, MAT.length, T3.RGBAFormat, T3.FloatType); uMt.needsUpdate = true; const mo = find('moss');

  /* 3. речі: нерухомі впорядковано за клітинками 32 м, рухомі (здобич, ящики) — у хвості таблиці */
  const ns = L.n, NI = 1400, NC = 12, cap = ns + NI + NC, IH = ceil(cap / IW), inst = new Float32Array(IW * IH * 12), key = new Int32Array(ns), ord = Array.from({ length: ns }, (_, i) => i); for (let i = 0; i < ns; i++) key[i] = floor((L.z[i] + 512) / CS) * 4096 + floor((L.x[i] + 512) / CS); ord.sort((a, b) => key[a] - key[b] || a - b);
  const mod = new Uint16Array(cap), RR = new Float32Array(cap), CY = new Float32Array(cap), C = []; let last = -1; const put = (j, m, x, y, z, yaw, S, SY, tx, tz, seed, tint, age, free) => { inst.set([x, y, z, yaw, S, SY, tx, tz, seed, tint, age, free], j * 12); mod[j] = m; const q = models[m], k = max(S, SY); RR[j] = q.r * k + (abs(tx) + abs(tz)) * q.r; CY[j] = q.cy * k; };
  ord.forEach((i, j) => { put(j, L.m[i], L.x[i], L.y[i], L.z[i], L.yaw[i], L.S[i], L.SY[i], L.tx[i], L.tz[i], L.seed[i], L.tint[i], L.age[i], 0); if (key[i] !== last) { last = key[i]; C.push([j, j, 1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); } const c = C[C.length - 1], r = RR[j], y = L.y[i] + CY[j]; c[1] = j + 1; c[2] = min(c[2], L.x[i] - r); c[3] = min(c[3], y - r); c[4] = min(c[4], L.z[i] - r); c[5] = max(c[5], L.x[i] + r); c[6] = max(c[6], y + r); c[7] = max(c[7], L.z[i] + r); }); const CE = Float32Array.from(C.flat()), nc = C.length;
  const FARS = new Float32Array(nm * 4).fill(1e9), CF = new Float32Array(nm); models.forEach((m, k) => { for (let l = 0; l + 1 < m.lv; l++) FARS[k * 4 + l] = m.far[l]; CF[k] = m.castFar ?? 1e9; FARS[k * 4 + 3] = m.vis ?? 1e9; });
  const uInst = new T3.DataTexture(inst, IW * 3, IH, T3.RGBAFormat, T3.FloatType); uInst.needsUpdate = true;

  /* 4. один об'єкт на прохід; справжні виклики — у onAfterRender, коли програма, буфери й текстури вже ввімкнено */
  const geo = new T3.BufferGeometry(); geo.setAttribute('position', new T3.BufferAttribute(P, 3)); geo.setAttribute('aN', new T3.BufferAttribute(N, 4, true)); geo.setAttribute('aU', new T3.BufferAttribute(U, 2, true)); geo.setAttribute('aM', new T3.BufferAttribute(M, 4, true)); geo.setIndex(new T3.BufferAttribute(I, 1)); geo.setDrawRange(ni, 3); geo.boundingSphere = new T3.Sphere(new T3.Vector3(500, 0, 500), 2000);
  const group = new T3.Group(), cast = new T3.Group();
  const mk = shadow => { const ids = new Uint16Array(256 * ceil(cap / 256)), t = new T3.DataTexture(ids, 64, ids.length / 256, T3.RGBAIntegerFormat, T3.UnsignedShortType); t.internalFormat = 'RGBA16UI'; t.needsUpdate = true; const base = new Int32Array(UBN * 4), vs = VSN(UBN), u = { uInst: { value: uInst }, uIds: { value: t }, uBase: { value: base }, uMt: { value: uMt }, uAO: { value: AO }, uW: { value: TW.c }, uWn: { value: TW.n }, uB: { value: TB.c }, uBn: { value: TB.n }, uMo: { value: new T3.Vector4(mo[0] >= 32 ? mo[0] - 32 : -1, 0, 0, 0) } }; u.uMo.value.y = 1.6;
    const m = drawId(shadow ? castMat({ vs, uniforms: u }) : mat({ vs, fs: FS, uniforms: u }), ext), o = new T3.Mesh(geo, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.name = shadow ? 'props-cast' : 'props'; (shadow ? cast : group).add(o);
    const S = { shadow, ids, t, base, m, o, n: 0, d: 0, cnt: new Int32Array(nml), start: new Int32Array(nml), vm: new Uint16Array(cap), vi: new Uint16Array(cap), dc: new Int32Array(nml), df: new Int32Array(nml), di: new Int32Array(nml), loc: null, prog: null };
    o.onBeforeRender = () => { m.uniformsNeedUpdate = true; }; o.onAfterRender = () => { if (!S.d) return; if (ext) ext.multiDrawElementsInstancedWEBGL(gl.TRIANGLES, S.dc, 0, gl.UNSIGNED_INT, S.df, 0, S.di, 0, S.d); else { const p = gl.getParameter(gl.CURRENT_PROGRAM); if (S.prog !== p) { S.prog = p; S.loc = gl.getUniformLocation(p, 'uDraw'); } for (let k = 0; k < S.d; k++) { gl.uniform1i(S.loc, k); gl.drawElementsInstanced(gl.TRIANGLES, S.dc[k], gl.UNSIGNED_INT, S.df[k], S.di[k]); } } let t = 0; for (let k = 0; k < S.d; k++) t += S.dc[k] * S.di[k]; R.info.update(t, gl.TRIANGLES, 1); if (!ext) R.info.render.calls += S.d - 1; }; return S; };   // multi-draw — це один виклик на всі моделі
  const main = mk(false), shad = mk(true); let nd = 0;   // nd — рухомих речей зараз (місця ns…ns+nd)

  function flush(S) { const { cnt, start, vm, vi, ids, base } = S, n = S.n; let a = 0, d = 0; for (let j = 0; j < nml; j++) { start[j] = a; if (cnt[j]) { base[d] = a; S.dc[d] = LC[j]; S.df[d] = LO[j]; S.di[d] = cnt[j]; d++; a += cnt[j]; } } for (let k = 0; k < n; k++) ids[start[vm[k]]++] = vi[k]; S.d = d; S.o.visible = d > 0;
    if (n) { const st = R.state, p = R.properties.get(S.t); if (p.__webglTexture) { st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D, p.__webglTexture); st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, ceil(n / 256), gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, ids); } else S.t.needsUpdate = true; } }
  /* відбір: view.pass 0 — кадр, 1 — карта тіней острова, 2 і 3 — рухомі квадрати тіні */
  let cS = main, pl = null, ex = 0, ey = 0, ez = 0, lk = 1, vl = 1, bake = false, sh = false, cn = 0;
  const one = (j, inside) => { const o = j * 12, x = inst[o], y = inst[o + 1] + CY[j], z = inst[o + 2]; if (!inside) { const r = RR[j]; for (let p = 0; p < 6; p++) { const q = pl[p], w = q.normal; if (w.x * x + w.y * y + w.z * z + q.constant < -r) return; } } const m = mod[j], M0 = models[m]; let l = 0; if (bake) l = M0.lv - 1; else { const ax = x - ex, ay = y - ey, az = z - ez, d = sqrt(ax * ax + ay * ay + az * az), dd = d / lk; if (d > FARS[m * 4 + 3] * vl || (sh && d > CF[m])) return; while (l < M0.lv - 1 && dd > FARS[m * 4 + l]) l++; if (sh && M0.shLv !== undefined && l < M0.shLv) l = M0.shLv; } const k = M0.first + l; cS.cnt[k]++; cS.vm[cn] = k; cS.vi[cn++] = j; };
  function cull(view) {
    cS = view.pass ? shad : main; pl = view.planes; ex = view.x; ey = view.y; ez = view.z; vl = view.lod; lk = vl * (phone ? .55 : 1); bake = view.pass === 1; sh = view.pass > 1; cn = 0; cS.cnt.fill(0);
    for (let c = 0; c < nc; c++) { const o = c * 8, x0 = CE[o + 2], y0 = CE[o + 3], z0 = CE[o + 4], x1 = CE[o + 5], y1 = CE[o + 6], z1 = CE[o + 7]; let inside = true, out = false; for (let p = 0; p < 6; p++) { const q = pl[p], nx = q.normal.x, ny = q.normal.y, nz = q.normal.z, w = q.constant; if (nx * (nx > 0 ? x1 : x0) + ny * (ny > 0 ? y1 : y0) + nz * (nz > 0 ? z1 : z0) + w < 0) { out = true; break; } if (inside && nx * (nx > 0 ? x0 : x1) + ny * (ny > 0 ? y0 : y1) + nz * (nz > 0 ? z0 : z1) + w < 0) inside = false; } if (out) continue; for (let i = CE[o], e = CE[o + 1]; i < e; i++) one(i, inside); }
    if (!bake) for (let i = ns, e = ns + nd; i < e; i++) one(i, false); cS.n = cn; flush(cS);
  }

  /* 5. дроти */
  let wires = null; if (L.wire.length) { const nw = L.wire.length / 8, SG = phone ? 6 : 10, vp = new Float32Array((SG + 1) * 6), ix = []; for (let i = 0; i <= SG; i++) { vp.set([i / SG, -1, 0, i / SG, 1, 0], i * 6); if (i < SG) ix.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2); } const g = new T3.InstancedBufferGeometry(), ib = new T3.InstancedInterleavedBuffer(Float32Array.from(L.wire), 8, 1); g.setAttribute('position', new T3.BufferAttribute(vp, 3)); g.setIndex(ix); g.setAttribute('aA', new T3.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute('aB', new T3.InterleavedBufferAttribute(ib, 4, 4)); g.instanceCount = nw; wires = new T3.Mesh(g, mat({ vs: WVS, fs: WFS, uniforms: { uPx: { value: new T3.Vector2(.001, 0) } }, a2c: !phone, transparent: phone, side: T3.DoubleSide })); wires.frustumCulled = false; wires.matrixAutoUpdate = false; wires.name = 'wires'; wires.renderOrder = 31; group.add(wires); }

  const sz = new T3.Vector2(), TN = 48, tp = new Float32Array(TN * 4), tb = new T3.InstancedBufferAttribute(tp, 4), tg = new T3.InstancedBufferGeometry(); tb.setUsage(T3.DynamicDrawUsage); tg.setAttribute('position', new T3.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2)); tg.setIndex([0, 1, 2, 0, 2, 3]); tp[1] = -999; tg.setAttribute('aT', tb); tg.instanceCount = 1; tg.boundingSphere = new T3.Sphere(new T3.Vector3(500, 0, 500), 2000);
  const marks = new T3.Mesh(tg, mat({ vs: TVS, fs: TFS, uniforms: { uPx: { value: new T3.Vector2(.002, .003) } } })); marks.frustumCulled = false; marks.matrixAutoUpdate = false; marks.name = 'marks'; marks.renderOrder = 32; group.add(marks);
  const GN = 96, gp = new Float32Array(GN * 4), gb = new T3.InstancedBufferAttribute(gp, 4), gg = new T3.InstancedBufferGeometry(); gb.setUsage(T3.DynamicDrawUsage); gg.setAttribute('position', new T3.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]), 3)); gg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]); gg.setAttribute('aT', gb); gp[1] = -999; gg.instanceCount = 1; gg.boundingSphere = new T3.Sphere(new T3.Vector3(500, 0, 500), 2000);
  const gunGlow = new T3.Mesh(gg, mat({ vs: GVS, fs: GFS, uniforms: { uR: { value: phone ? new T3.Vector2(27, 20) : new T3.Vector2(44, 34) } }, transparent: true, depthWrite: false, side: T3.DoubleSide, blending: T3.CustomBlending, extra: { blendSrc: T3.OneFactor, blendDst: T3.OneMinusSrcAlphaFactor, blendSrcAlpha: T3.ZeroFactor, blendDstAlpha: T3.OneFactor } })); gunGlow.frustumCulled = false; gunGlow.matrixAutoUpdate = false; gunGlow.name = 'gunGlow'; gunGlow.renderOrder = 33; group.add(gunGlow);
  const glowUp = V => { const q = V.items; let n = 0, ch = false; if (q) for (let i = 0; i < q.n && n < GN; i++) if (q.k[i] >= 1 && q.k[i] <= 6) { const o = n++ * 4, y = Math.fround(q.y[i]); if (gp[o] !== Math.fround(q.x[i]) || gp[o + 1] !== y || gp[o + 2] !== Math.fround(q.z[i])) { gp[o] = q.x[i]; gp[o + 1] = y; gp[o + 2] = q.z[i]; ch = true; } } if (!n && gp[1] > -900) { gp[1] = -999; ch = true; } gg.instanceCount = max(1, n); if (ch) gb.needsUpdate = true; };
  const marksUp = V => { const q = V.items; let n = 0, ch = false; if (q && q.tick) for (let i = 0; i < q.n && n < TN; i++) if (q.tick[i]) { const o = n++ * 4, y = q.y[i] + .16; if (tp[o] !== q.x[i] || tp[o + 1] !== Math.fround(y) || tp[o + 2] !== q.z[i]) { tp[o] = q.x[i]; tp[o + 1] = y; tp[o + 2] = q.z[i]; ch = true; } } if (!n && tp[1] > -900) { tp[1] = -999; ch = true; } tg.instanceCount = max(1, n); if (ch) tb.needsUpdate = true; };   // без міток лишається одна під землею: буфери мають жити від warm()

  /* 6. здобич і ящики зі стану кадру: переписуємо рядок таблиці лише тоді, коли річ змінилася */
  const dyn = L.dynamic(models), hash = new Float64Array(NI + NC), itemsUp = V => { let k = 0, lo = 1e9, hi = -1; const set = (m, x, y, z, yaw, seed, tint, S) => { if (m < 0 || k >= NI + NC) return; const h = m * 1e6 + x * 911 + y * 7919 + z * 104.7 + yaw * 13.1, j = ns + k; if (hash[k] !== h || k >= nd) { hash[k] = h; put(j, m, x, y, z, yaw, S, S, 0, 0, seed, tint, 1, 1); lo = min(lo, j); hi = max(hi, j); } k++; }; if (V.items) dyn.items(V, set); if (V.crates) dyn.crates(V, set); nd = k; if (hi >= lo) { const a = floor(lo / IW), b = floor(hi / IW), st = R.state, p = R.properties.get(uInst); if (p.__webglTexture) { st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D, p.__webglTexture); st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, a, IW * 3, b - a + 1, gl.RGBA, gl.FLOAT, inst, a * IW * 12); } else uInst.needsUpdate = true; } };

  const TM = { тек: T1 - t0 | 0, моделі: T2 - T1 | 0, ао: T3a - T2 | 0, разом: performance.now() - t0 | 0, nv, tris: ni / 3, ml: nml, речей: ns }; if (!phone) console.log('props', JSON.stringify(TM));
  return { name: 'props', order: 30, group, cast, near: null, TM, models, layout: L, main, shad, uniforms: main.m.uniforms,
    update(V, view) { if (view.pass === 0) { itemsUp(V); marksUp(V); glowUp(V); R.getDrawingBufferSize(sz); const k = max(2.8, sz.y / 1080 * 3.2); marks.material.uniforms.uPx.value.set(k * 2 / sz.x, k * 2 / sz.y); if (wires) wires.material.uniforms.uPx.value.x = 1 / view.pxPerRad; } cull(view); },
    dispose() { tg.dispose(); marks.material.dispose(); gg.dispose(); gunGlow.material.dispose(); geo.dispose(); for (const s of [main, shad]) { s.m.dispose(); s.t.dispose(); } uInst.dispose(); uMt.dispose(); AO.userData.target.dispose(); if (wires) { wires.geometry.dispose(); wires.material.dispose(); } } };
}
