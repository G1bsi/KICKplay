/* render/hands.js — власні руки й зброя, вид «очима» (SPEC 9.5, 11.4). Рухи — render/arms.js, сітки — data/hands.bin і data/guns.bin (пише tools/br3_pack_hands.mjs).
     const H = await createHands(ctx);  stage.add(H);         далі все саме: update читає V.self (його заповнює view/game.js)
     H.muzzle(out6), H.eject(out6)      місце й напрям дула та вікна гільз у світі — саме там, де їх видно в кадрі (у просторі рук; у світ — fx.toWorld через view.nearVP)
     H.A                                рух (render/arms.js): H.A.events — що сталося в цьому кадрі: 'magout' 'magin' 'bolt' 'grab' 'pin' 'toss' … (звук і вібрація)
   Кістки лежать у просторі камери, тож руки не тремтять, хоч де на карті стоїть боєць. near — картинка (проєкція 62°), nearCast — власна карта тіні 1,6 мм.
   Викликів: руки, зброя, приціл, руків'я, глушник, річ — кожен окремо, разом зазвичай два-чотири. Після warm() нічого не створюється. */
import { readG, geometry, merge } from './gmesh.js';
import { createArms, NB, PB, B_SIGHT, B_GRIP, B_SUPP, B_ITEM, B_ITEM2 } from './arms.js'; import { parseActs } from './acts.js'; import { clothTex } from './arms_cloth.js'; import { one as worker } from '../build/pool.js';
const T3 = window.THREE;
const HEAD = `uniform vec4 uB[${NB * 2}]; uniform mat4 uCam; uniform float uWrap; uniform vec3 uAim;
vec3 qr(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;
const VS = `in vec3 position; in vec4 aN, aB, aM; in vec2 aU;
out vec3 vP, vN, vE, vO; out vec2 vU, vM; out vec4 vC;
void main() {
  int a = int(aB.x) * 2, b = int(aB.y) * 2; float w = aB.z * (1. / 255.); vec4 q = uB[a], t = uB[a + 1]; vec3 P = position; P.z *= max(t.w, 1.); if (aB.w > 8.5) P.y = max(P.y, uWrap);      // хвіст бинта одиничний, довжина — у t.w; намотане — від зап'ястка до uWrap
  vec3 p = qr(q, P) + t.xyz, n = qr(q, aN.xyz); if (w < .998) { vec4 r = uB[b]; p = mix(qr(r, P) + uB[b + 1].xyz, p, w); n = mix(qr(r, aN.xyz), n, w); } if (t.w < .5) p = vec3(0., 0., 9.);
  mat3 R = mat3(uCam); vE = R * p; vP = vE + uCam[3].xyz; vN = R * n; vU = aU; vM = vec2(aM.x * (1. / 255.), aM.y + step(8.5, aB.w)); vO = P * 1000.; vC = vec4(0);
  if (aM.y > 11.5) { vec2 k = floor(aU * 65535. + .5); float r = floor(k.x / 256.), b_ = floor(k.y / 256.), x = k.y - b_ * 256., mt = step(127.5, x); vC = vec4(vec3(r, k.x - r * 256., b_) / 255., mt); vC.rgb *= vC.rgb; vU = vec2((x - mt * 128.) / 127., 0.); }   // модель без текстури: колір, шорсткість і «метал» у вершині
#ifdef CAST
  gl_Position = projectionMatrix * (viewMatrix * vec4(vP, 1.));
#else
  p.xy = mix(uAim.xy * -p.z, p.xy, uAim.z); gl_Position = projectionMatrix * vec4(p, 1.);      // свій кут зору рук: від стегна ширший, у прицілі 62° — розтяг довкола напряму ствола, тож лінія ствола не зсувається
#endif
}`;
const FS = `in vec3 vP, vN, vE, vO; in vec2 vU, vM; in vec4 vC; uniform sampler2D uC, uN; uniform highp sampler2DArray uDt; uniform float uTone; uniform vec2 uMix; uniform vec4 uAx[3], uOc; layout(location = 0) out vec4 o;
float bh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } float blot(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(bh(i), bh(i + vec2(1, 0)), f.x), mix(bh(i + vec2(0, 1)), bh(i + 1.), f.x), f.y); }      // плями тканини; vnoise на дрібній сітці дає смуги вздовж x
vec3 relief(vec3 N, vec3 P, float h) { vec3 a = dFdx(P), b = dFdy(P), q = cross(b, N), r = cross(N, a); float k = dot(a, q); return normalize(abs(k) * N - sign(k) * (dFdx(h) * q + dFdy(h) * r)); }      // рельєф із висоти в метрах
void main() {
  if (uOc.w > 0.) { vec3 d = vec3(dot(vE, uAx[0].xyz), dot(vE, uAx[1].xyz), dot(vE, uAx[2].xyz)); if (d.z > uOc.z + .003) { vec2 h = d.xy * (uOc.z / d.z) - uOc.xy; if (dot(h, h) < uOc.w * uOc.w) discard; } }      // крізь окуляр видно світ, а не нутро трубки й ствол
  vec3 Ng = normalize(vN), N = Ng, c, f0 = vec3(.04); float r, m, ao = vM.x;
  if (vM.y > 11.5) { c = vC.rgb; r = vU.x; m = vC.a; float bw = step(12.5, vM.y), cl = max(bw, smoothstep(.70, .86, r)); c *= mix(1., .74, cl * smoothstep(.30, .42, c.g));      // світла марля на сонці не вибілюється до плями
#ifndef LITE
    { vec3 on = abs(cross(dFdx(vO), dFdy(vO))); vec2 q = on.x > max(on.y, on.z) ? vO.yz : on.y > on.z ? vO.xz : vO.xy; float w = sat(1.5 - length(fwidth(vO))), h = 0.;
      if (bw > .5) {      // намотаний бинт: спіраль 13 мм, край витка, рідке плетиво
        float th = atan(vO.x, vO.z + 1.) / 6.2832, s = th - vO.y / 13., e = fract(s), g = vnoise(vec2(th * 30., vO.y * .55)) - .5; q = vec2(th * 300., vO.y);
        c *= (1. - .34 * exp(-e * 11.) - .10 * exp((e - 1.) * 9.)) * (.95 + .10 * hash12(vec2(floor(s), 3.))) * (1. + .22 * g); h = 5.5e-4 * smoothstep(0., .10, e) * (1. - .8 * e) + 2.4e-4 * g; }
      vec4 A = texture(uDt, vec3(q / mix(20., 13., bw), 0.)); c *= mix(1., A.b * 1.992, cl * mix(.85, .45, bw)) * (1. + .22 * (cl - bw) * (blot(q * .10) + blot(q * .31) - 1.)); h += cl * w * 2.6e-4 * A.a;
      N = relief(Ng, vE, h); }
#endif
  }
  else { c = srgb(texture(uC, vU).rgb); vec3 n = texture(uN, vU).rgb; vec2 d = vec2(0.); float m0 = 1. - vM.y;
#ifndef LITE
    if (uMix.x > .9) {      // руки: сукно, в'язка, шкіра (render/arms_cloth.js, плитка 16 мм) — за місцем на розгортці й жорсткістю; гума та годинник гладкі
      float sl = step(.572, vU.y), le = 1. - smoothstep(.74, .85, n.b), l = dot(c, vec3(.3, .6, .1)); vec2 q = vU * mix(25., 40., sl); vec4 A = texture(uDt, vec3(q, sl > .5 ? 0. : 1.)), B = texture(uDt, vec3(q, 2.));
      A = mix(A, B, le * (1. - sl));  float k = l > .16 && sl < .5 ? 1. - smoothstep(.17, .24, l) : sl > .5 ? mix(1., step(.5, m0) * step(.6, n.b), step(.885, vU.x)) : mix(1., smoothstep(.030, .046, l), le); d = (A.xy * 2. - 1.) * k * mix(.55, .62, sl); c *= mix(1., A.b * 1.992, k * mix(1., .75, le)); }
#endif
    N = bump(Ng, vE, vU, n.xy * 2. - 1. + d); if (uMix.x > .9) { float e = dot(N, uSunDir); N = normalize(N - uSunDir * max(e, 0.) * (1. - smoothstep(0., .34, dot(Ng, uSunDir)))); } r = n.b; m = vM.y; if (uMix.x < .9) { float hi = max(c.r, max(c.g, c.b)); f0 -= .010 * m; m *= smoothstep(.075, .26, hi); } }      // зброя: голий метал видно з кольору (світлий), покриття темне й лишається матовим — окремої карти металу нема
#ifndef LITE
  if (vM.y > 11.5) { }      // речі з кольором у вершинах уже мають свою тканину вище
  else if (uMix.x < .9) {      // зброя: зерно покриття в міліметрах самої деталі (фосфат, анодировка, полімер), а на гладкому металі ще й напрям обробки вздовж ствола; пляма за розгорткою давала хмари
    vec3 on = abs(cross(dFdx(vO), dFdy(vO))); vec2 q = on.x > max(on.y, on.z) ? vO.zy : on.y > on.z ? vO.zx : vO.xy; float w = sat(1.75 - 1.15 * length(fwidth(q))), a = vnoise(q * vec2(1.15, 1.3)) - .5, b = vnoise(q * vec2(.07, 1.05) + 9.) - .5;
    c *= 1. + w * .17 * a + .055 * b * vM.y; r = clamp(r + w * (.15 - .05 * vM.y) * a + .07 * b * vM.y, .12, 1.); }
  else { vec2 q = vU * 640.; float w = sat(1.7 - length(fwidth(q))), a = uMix.x > .9 ? 0. : vnoise(q) - .5, b = (vnoise(vU * 190. + 7.) - .5) * (uMix.x > .9 ? .4 : 1.); c *= 1. + uMix.x * (.62 * w * a + .34 * b); r = clamp(r + uMix.x * .25 * b + .10 * w * a * (1. - m), .12, 1.); }      // дрібна фактура: в'язка рукавиці, зерно полімеру
#endif
  float hi = max(c.r, max(c.g, c.b)), sa = (hi - min(c.r, min(c.g, c.b))) / max(hi, .001);
  c *= uTone; f0 = mix(f0, c, m);
#ifdef LITE
  c = mix(c, c * .9 / (1. + 7. * lum(c)), m); c = mix(c, vec3(lum(c)), .24 * (1. - m) * step(uMix.x, .9));      // телефон без відблисків: метал сірий, а не чорний; дерево й полімер без вогкого блиску надто яскраві
#else
  c *= 1. - m;
#endif
   vec3 l = litX(c, vP, N, Ng, r, f0, ao); float y = dot(l, vec3(.2126, .7152, .0722));
  l = mix(l, y * vec3(1.03, 1., .95), uMix.y * (1. - (uMix.x > .9 || vM.y > .5 ? smoothstep(.22, .45, sa) : smoothstep(.08, .26, sa))));                    // баланс білого камери: чорна зброя в тіні сіра, а не синя
  o = outc(l);
}`;
/* скло прицілу (пише просто у стиснений кадр, повз освітлення): цятка й сітка — у нескінченності, тобто точно там, куди дивиться ствол, хай як зсунеться голова */
const FG = `in vec3 vP, vN, vE; in vec2 vU, vM; in vec4 vC; uniform vec4 uAx[3]; uniform float uKind; layout(location = 0) out vec4 o;
void main() {
  vec3 d = normalize(vE), z = uAx[2].xyz; vec2 k = vec2(dot(d, uAx[0].xyz), dot(d, uAx[1].xyz)) / max(dot(d, z), .05); float px = max(length(dFdx(k)), length(dFdy(k))) * .75;
  if (uKind < .5) { float e = length(k), a = 1. - smoothstep(.0019 - px * .3, .0019 + px * 1.2, e), h = exp(-e * e / 2.6e-5) * .34; o = vec4(mix(vec3(.93, .10, .05), vec3(1., .46, .30), 1. - smoothstep(.0002, .0013, e)) * a + vec3(.34, .03, .015) * h, 1. - a * .96); return; }
  vec2 s = abs(k), h = (vU - .5) * 2.; float R = length(h), w = .00042 + px * .5, L = 0.; L = max(L, (1. - smoothstep(w - px * .5, w + px * .5, s.x)) * step(k.y, 0.)); L = max(L, (1. - smoothstep(w - px * .5, w + px * .5, s.y)) * step(.010, s.x));      // перехрестя: горизонталь із просвітом і нижня риска
  for (int i = 1; i < 5; i++) { float y = -.0135 * float(i) * (1. + .06 * float(i)); L = max(L, (1. - smoothstep(w - px * .5, w + px * .5, abs(k.y - y))) * step(s.x, .0085 - .0012 * float(i))); }
  L = max(L, (1. - smoothstep(.0021, .0021 + px, min(s.y + step(s.x, .085), s.x + step(-k.y, .085)))));                                                              // товсті кінці
  float dt = 1. - smoothstep(.0011, .0011 + px, length(k)), v = smoothstep(.80, 1., R); o = vec4(vec3(.84, .07, .04) * dt, 1. - max(max(L * .93, v * v), dt));
}`;
export const looks = E => { E.mat({ near: true, vsHead: HEAD, vs: VS, fs: FS }); E.mat({ near: true, vsHead: HEAD, vs: VS, fs: FG }); E.cast({ vsHead: HEAD, vs: VS }); };   // шейдери наперед (early.js)
export async function createHands(ctx) {
  const { data, phone, mat, castMat, tex, R } = ctx, [hb, gb, ab] = await Promise.all([data.bin(phone ? 'hands-lite.bin' : 'hands.bin'), data.bin(phone ? 'guns-lite.bin' : 'guns.bin'), data.bin('acts.bin')]), Hm = readG(hb), Gm = readG(gb), A = createArms(Hm.J.rig, phone, Gm.J.marks, parseActs(ab));
  const ID = ['', 'pistol', 'smg', 'rifle', 'carbine', 'shotgun', 'sniper'], T = {}; await Promise.all(['arms', 'gun_kit', ...(Gm.J.tex || []).map(g => 'gun_' + ID[g])].map(async n => { const [c, m] = await Promise.all([tex.plain(n + '_c.webp', { aniso: phone ? 2 : 8 }), tex.plain(n + '_n.webp', { aniso: phone ? 2 : 8 })]); T[n] = [c, m]; }));
  const uDt = { value: phone ? null : clothTex(8, await worker('cloth')) }, uAx = { value: new Float32Array(12) }, uOc = { value: new T3.Vector4() }, uKind = { value: 0 }, uB = { value: A.B }, uCam = { value: new T3.Matrix4() }, uWrap = { value: 0 }, uAim = { value: new T3.Vector3(0, 0, 1) }, TN = Math.tan(31 * Math.PI / 180), grey = T.arms, mk = (t, k, tex_, gr) => mat({ near: true, vsHead: HEAD, vs: VS, fs: FS, uniforms: { uB, uCam, uWrap, uAim, uC: { value: t[0] }, uN: { value: t[1] }, uTone: { value: k }, uMix: { value: new T3.Vector2(tex_, gr) }, uAx, uOc, uDt } }), D = castMat({ vsHead: HEAD, vs: VS, uniforms: { uB, uCam, uWrap, uAim } });
  const near = new T3.Group(), nearCast = new T3.Group(), Ma = mk(T.arms, .80, 1, .18), Mg = mk(grey, 1.12, .20, .74), Mk = mk(T.gun_kit, 1.05, .45, .5), bone = b => () => b, one = (n, b) => geometry(merge([[Gm.m[n], { bone: bone(b) }]]));
  const mesh = (g, m, cast = true) => { const o = new T3.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; near.add(o); let c = null; if (cast) { c = new T3.Mesh(g, D); c.frustumCulled = false; c.matrixAutoUpdate = false; nearCast.add(c); } const s = { o, c, set(g_, on) { o.visible = on; if (c) c.visible = on; if (on && g_ && o.geometry !== g_) { o.geometry = g_; if (c) c.geometry = g_; } } }; s.set(null, false); return s; };
  const G = [null, 1, 2, 3, 4, 5, 6].map(g => g && geometry(merge([[Gm.m['g' + g], { bone: b => b + PB }]]))), S = [null, one('a_dot', B_SIGHT), one('a_x3', B_SIGHT)], IT = {}, IT2 = {}; { const P = Gm.m.i_riser && Gm.m.i_riser.P; if (P) for (let i = 1; i < P.length; i += 3) if (P[i] < -.03) P[i] = -.03 + (P[i] + .03) * .27; }      // клеванта: стрічка кінчається одразу під кулаком, а не висить обрізком
  for (const k in Gm.m) if (k.startsWith('i_')) { IT[k.slice(2)] = geometry(merge([[Gm.m[k], { bone: b => b + B_ITEM }]])); if (k === 'i_riser') IT2.riser = one(k, B_ITEM2); }
  const arms = mesh(geometry(Hm.m.arms), Ma), gun = mesh(G[3], Mg), sight = mesh(S[1], Mk), grip = mesh(one('a_grip', B_GRIP), Mk), supp = mesh(one('a_supp', B_SUPP), Mk), item = mesh(IT.throw, Mk), item2 = mesh(IT2.riser, Mk), wrap = mesh(geometry(Hm.m.wrap), Ma);
  // скло: чотирикутник у вікні коліматора чи в окулярі
  const quad = (hx, hy, y, z, n = 0) => { const P = [], I = []; if (n) { P.push(0, y, z); for (let i = 0; i < n; i++) { P.push(Math.cos(i / n * 6.2832) * hx, y + Math.sin(i / n * 6.2832) * hy, z); I.push(0, 1 + i, 1 + (i + 1) % n); } } else { P.push(-hx, y - hy, z, hx, y - hy, z, hx, y + hy, z, -hx, y + hy, z); I.push(0, 1, 2, 0, 2, 3); } const k = P.length / 3, g = { n: k, P: new Float32Array(P), N: new Int8Array(k * 4), U: new Uint16Array(k * 2), B: new Uint8Array(k * 4), M: new Uint8Array(k * 4), I: new Uint16Array(I) }; for (let i = 0; i < k; i++) { g.N[i * 4 + 2] = -127; g.B[i * 4] = g.B[i * 4 + 1] = B_SIGHT; g.B[i * 4 + 2] = 255; g.M[i * 4] = 255; g.U[i * 2] = (P[i * 3] / hx * .5 + .5) * 65535; g.U[i * 2 + 1] = ((P[i * 3 + 1] - y) / hy * .5 + .5) * 65535; } return geometry(g); };
  const Q = [null, quad(.0142, .0142, .0660, -.001), quad(.0174, .0174, .066, -.0570, 40), quad(.0173, .0173, .066, A.G[6].ocS.y + .0005, 40)], glass = mesh(Q[1], mat({ near: true, vsHead: HEAD, vs: VS, fs: FG, side: T3.DoubleSide, depthWrite: false, transparent: true, uniforms: { uB, uCam, uWrap, uAim, uAx, uKind }, extra: { blending: T3.CustomBlending, blendSrc: T3.OneFactor, blendDst: T3.SrcAlphaFactor, blendEquation: T3.AddEquation, blendSrcAlpha: T3.ZeroFactor, blendDstAlpha: T3.OneFactor } }), false); glass.o.renderOrder = -19;
  let warmN = 0, on = false, was = false, m4 = null, tm = 0; const idle = { g: 3, dot: 0, x3: 0, mag: 20, chamber: 1, shotT: 9, kickN: 0 }, v = new T3.Vector3();
  const set = (g, sg, gr, su, i1, i2, wr) => { arms.set(null, true); gun.set(G[g], !!g); if (g) { const t = T['gun_' + ID[g]] || grey; Mg.uniforms.uC.value = t[0]; Mg.uniforms.uN.value = t[1]; } sight.set(S[sg], !!S[sg] && !!g); glass.set(Q[sg], sg > 0 && !!g); grip.set(null, gr > 0 && !!g); supp.set(null, su > 0 && !!g); item.set(IT[i1], !!i1 && !!IT[i1]); item2.set(IT2[i2], !!i2 && !!IT2[i2]); wrap.set(null, wr); }, names = Object.keys(IT);
  function axes(kind) { const B = A.B, o = B_SIGHT * 8, x = B[o], y = B[o + 1], z = B[o + 2], w = B[o + 3], u = uAx.value, m = uCam.value.elements, K = [[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]]; for (let i = 0; i < 3; i++) { const a = K[i]; for (let j = 0; j < 3; j++) u[i * 4 + j] = m[j] * a[0] + m[4 + j] * a[1] + m[8 + j] * a[2]; } uKind.value = kind; const c = A.oc; if (c && A.aS > .55) { const v0 = qv(x, y, z, w, .066, sightZ(c)), px = v0[0] + B[o + 4], py = v0[1] + B[o + 5], pz = v0[2] + B[o + 6]; uOc.value.set(px * K[0][0] + py * K[0][1] + pz * K[0][2], px * K[1][0] + py * K[1][1] + pz * K[1][2], px * K[2][0] + py * K[2][1] + pz * K[2][2], c.r * Math.min(1, (A.aS - .55) / .35)); } else uOc.value.w = 0; }
  const V0 = [0, 0, 0], sightZ = c => A.sight === 3 ? c.y : -.058, qv = (x, y, z, w, py, pz) => { const cx = y * pz - z * py + 0, cy = -x * pz + 0, cz = x * py; const ux = cx, uy = cy + w * py, uz = cz + w * pz; V0[0] = 2 * (y * uz - z * uy); V0[1] = py + 2 * (z * ux - x * uz); V0[2] = pz + 2 * (x * uy - y * ux); return V0; };
  const P = { name: 'hands', order: -20, group: null, cast: null, near, nearCast, A,
    warm() { warmN = 10; near.visible = nearCast.visible = true; },
    update(V, view) {
      if (view.pass) return; const cam = ctx.stage.cam, t0 = performance.now(); m4 = cam.matrixWorld; uCam.value.copy(m4);
      if (warmN > 0) { const k = warmN--; if (!A.S.ok) A.step(idle, .016); set(1 + k % 6, 1 + k % 3, 1, 1, names[k % names.length], 'riser', true); near.visible = nearCast.visible = true; axes(0); if (!warmN) A.cut(); return; }      // прогін: кожна сітка й текстура потрапляє на відеокарту зараз, а не посеред бою
      const H = V.self; on = !!H && V.mode === 'eyes' && (!H.hide || H.air > 1.5); if (V.cut || on !== was) A.cut(); was = on; near.visible = nearCast.visible = on; if (!on) return;
      A.look = V.cam.pitch; A.lookY = H.offY || 0; A.step(H, V.dt || 0); uAim.value.set(A.dir[0], A.dir[1], TN / A.tan); uWrap.value = -.084 - .098 * A.wrap; set(A.gun, A.sight, A.grip, A.supp, A.item, A.item2, A.wrap > 0); if (A.sight && A.gun) axes(A.sight - 1); else uOc.value.w = 0; tm += (performance.now() - t0 - tm) * .05;
    },
    /* коротко штовхнути двері лівою (кличе гра, коли двері рушили) */
    push() { A.push(); },
    /* точки зброї у світі */
    muzzle: o => put(o, 'muzzle'), eject: o => put(o, 'eject'), get ms() { return tm; }, dispose() { for (const o of near.children) o.geometry.dispose(); Ma.dispose(); Mg.dispose(); Mk.dispose(); D.dispose(); } };
  const O = new Float64Array(6); function put(o, k) { if (!on || !m4 || !A.point(O, k, uAim.value.z)) { o[0] = NaN; return null; } v.set(O[0], O[1], O[2]).applyMatrix4(m4); o[0] = v.x; o[1] = v.y; o[2] = v.z; v.set(O[3], O[4], O[5]).transformDirection(m4); o[3] = v.x; o[4] = v.y; o[5] = v.z; return o; }
  return P;
}
