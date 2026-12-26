/* ══════════════════════════════════════════════════════════════
   render/water.js — річка, озеро й море до обрію, далекі береги в серпанку.
     createWater(ctx) → part
   Вода непрозора й лежить рівно на y = 0: дно під нею шейдер малює сам (колір землі з картинки острова, затемнений товщею води), тож край води м'який без сортування й другого проходу.
   Брижі — плитка схилів 256² (сума синусів, намальована раз): у річці їх несе течія (дві фази, що змінюють одна одну), на морі — вітер. Дрібне, чого піксель уже не бачить, переходить у шорсткість.
   Відбиття — кубмапа неба + короткий хід променя по карті верхівок (рельєф, дерева, будинки): лінія лісу й береги відбиваються без другого кадру.
   ══════════════════════════════════════════════════════════════ */
import { mat, pass, draw, rt } from './glsl.js';
import { groundOf, GROUND } from './terrain.js'; import { early } from './early.js'; import { one } from '../build/pool.js';
const T3 = window.THREE, { max, min, hypot, sin, cos, PI, floor, round } = Math, u = v => ({ value: v });

/* схили хвиль: rg — дрібна річкова рябь (майже в усі боки), ba — вітрова морська хвиля (гребені поперек вітру) */
const SLOPE = `layout(location = 0) out vec4 o; void main() { vec2 a = vec2(0), b = vec2(0); float s = 0., t = 0.; for (int i = 0; i < 44; i++) { vec4 r = hs(float(i)); float k = 1. + floor(pow(r.x, 1.7) * 17.), g = r.y * 6.2832; vec2 w = floor(vec2(cos(g), sin(g)) * k + .5); float l = max(length(w), 1.), A = pow(l, -.35), p = 6.2832 * (dot(w, vUv) + r.z); a += w / l * cos(p) * A; s += A * A;
    g = (r.w - .5) * 2.1 + (r.y - .5) * .5; k = 1. + floor(pow(r.z, 1.5) * 15.); w = floor(vec2(cos(g), sin(g)) * k + .5); l = max(length(w), 1.); A = pow(l, -.45); p = 6.2832 * (dot(w, vUv) + r.x * 3.7); float c = cos(p); b += w / l * (c + .35 * cos(p * 2. + .6)) * A; t += A * A; }
  o = vec4(a / sqrt(s) * .30 + .5, b / sqrt(t) * .30 + .5); }`;

const VS = `in vec3 position; out vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * (viewMatrix * vec4(position, 1.)); }`;
const FS = `in vec3 vP; layout(location = 0) out vec4 o; uniform sampler2D uWN, uWF, uWT; uniform float uTm; uniform vec4 uMan[6]; uniform int uManN;
const vec2 WD = vec2(.80, .60);                                                       // куди дме вітер над морем
vec2 slp(vec4 t, bool sea) { return (sea ? t.ba : t.rg) - .5; }
void main() {
  vec2 p = vP.xz, gx = dFdx(p), gy = dFdy(p), uv = p * .001; vec3 V = cameraPosition - vP; float D = length(V); V /= D; float lx = dot(gx, gx), ly = dot(gy, gy), fM = sqrt(max(lx, ly)), fS = abs(gx.x * gy.y - gx.y * gy.x) / max(fM, 1e-6);
  vec2 e = max(max(-p, p - 1000.), 0.); float out1 = max(e.x, e.y); bool isl = out1 <= 0.; float d = isl ? -hgt(p) : 2.4 + out1 * .03; if (d < -.05) discard;
  if (isl && d < .30) { d -= sat((textureLod(uGN, p * .173 + .4, 0.).y - .40) * .30 + (textureLod(uGN, p * .71, 0.).x - .5) * .10) * .13 * ss(.30, .10, d); if (d < 0.) discard; }        // берег нерівний: вода трохи відступає, під нею видно мул самої землі
 vec4 F = isl ? textureLod(uWF, uv, 0.) : vec4(0); vec2 fl = F.xy; float riv = F.z, sea = 1. - riv, t = uTm;
  // ── брижі ──
  float calm = textureLod(uGN, p * .021 - fl * t * .004 + t * .0012, 0.).x - .5, fr2 = ss(.5, 3., fM); vec2 pr = vec2(p.x * .55 - p.y * .84, p.x * .84 + p.y * .55);   // далі 300 м плитки по 50 м складались у ґратку: малюнок там більший і повернутий
  if (fr2 > 0.) calm = mix(calm, (textureLod(uGN, pr * .0021 + t * .0003, 0.).x + textureLod(uGN, p * .0057 - t * .0005, 1.).y - 1.) * .55, fr2); float ruf = mix(.55, 1.25, ss(-.16, .20, calm)); vec2 S = vec2(0); float va = 0.;
  if (riv > .02) { float a = fract(t * .23), b = fract(t * .23 + .5), w = abs(a * 2. - 1.); vec2 q0 = p - fl * (a - .5) * 4.3, q1 = p - fl * (b - .5) * 4.3 + 3.7; const float k = .43, m = .137;
    vec2 s0 = mix(slp(textureGrad(uWN, q0 * k, gx * k, gy * k), false), slp(textureGrad(uWN, q1 * k, gx * k, gy * k), false), w), s1 = mix(slp(textureGrad(uWN, q0.yx * m, gx.yx * m, gy.yx * m), false).yx, slp(textureGrad(uWN, q1.yx * m, gx.yx * m, gy.yx * m), false).yx, w); S += (s0 * .115 + s1 * .150) * riv * ruf; va += riv * ruf * ruf * (.00060 * ss(.05, .5, fM) + .0011 * ss(.2, 1.8, fM)); }
  if (sea > .02) { const float k = .31, m = .083, n = .0193; vec2 a = p * k - WD * t * .33, b = vec2(p.x * .94 + p.y * .34, p.y * .94 - p.x * .34) * m - WD * t * .13, c = p * n - WD * t * .042; vec2 s0 = slp(textureGrad(uWN, a, gx * k, gy * k), true), s1, s2 = slp(textureGrad(uWN, c, gx * n, gy * n), true); 
    { float r = (textureLod(uGN, p * .0091, 2.).x + textureLod(uGN, p.yx * .0034, 1.).y) * 7., i = floor(r); s1 = mix(slp(textureGrad(uWN, b + sin(vec2(3., 7.) * i) * 3., gx * m, gy * m), true), slp(textureGrad(uWN, b + sin(vec2(3., 7.) * (i + 1.)) * 3., gx * m, gy * m), true), ss(.2, .8, r - i)); }      // кожен клапоть води бере хвилю з іншого місця плитки: з висоти її 12 м складались у рівні промені
    if (fM > .25) { const mat2 M = mat2(.55, .84, -.84, .55) * .0067; s2 = mix(s2, slp(textureGrad(uWN, M * p - WD * t * .02, M * gx, M * gy), true) * .8, .85 * ss(.25, 1.4, fM)); } float sh = ss(.0, .9, d); S += (s0 * .17 + s1 * .26 * sh + s2 * .20 * sh) * sea * ruf * (1. - .8 * ss(1.4, 9., fM)); va += sea * ruf * ruf * (.0013 * ss(.06, .6, fM) + .0030 * ss(.3, 2.4, fM) + .0018 * ss(1.2, 10., fM)); }
  S *= 1. - .85 * ss(.45, 1.1, fS);
  // кола довкола бійців і опор
#ifndef LITE
  if (D < 60.) { for (int i = 0; i < uManN; i++) { vec2 q = p - uMan[i].xy; float l = length(q), a = ss(4.2, .3, l) * uMan[i].w; if (a > 0.) S += q / max(l, .05) * sin(l * 9. - t * 7.5) * a * .14; } }
#endif
  vec3 N = normalize(vec3(-S.x, 1., -S.y)); float sig = sqrt(va + .0004), nv = max(dot(N, V), .015), fr = .02 + .98 * pow(1. - nv, 5. * exp(-2.69 * sig * 1.4)) / (1. + 22.7 * pow(sig * 1.4, 1.5));
  // ── світло ──
  float s = sunAt(vec3(p.x, .02, p.y), vec3(0, 1, 0)); vec4 A = ambO(vec3(p.x, .05, p.y), vec3(0, 1, 0)); vec3 sun = uSunCol * uSunDir.y * s, L = sun + A.rgb;
  // ── товща й дно ──
  vec3 K = mix(vec3(1.05, .50, .52), vec3(1.65, 1.30, 2.6), riv), body = mix(vec3(.0080, .0165, .0185), vec3(.0135, .0185, .0105), riv) * (1. + calm * .35 * ss(1., .5, fS)); vec3 rf = refract(-V, N, .75); float cy = max(-rf.y, .30); vec3 c;
  if (d < 2.2) { vec2 b = p + rf.xz / cy * min(d, 1.2); vec4 g = textureLod(uGF, b * .001, 0.); vec3 bt = g.rgb * g.rgb * mix(vec3(1), vec3(.66, .68, .66), ss(.0, .10, d)); vec3 T = exp(-K * (d / cy + d * .8));
#ifndef LITE
    if (D < 45. && d > .03) { vec2 q = b + S * .8; float ca = min(textureLod(uGN, q * .61 + t * .023, 1.).b, textureLod(uGN, q.yx * .53 - t * .019, 1.).b); bt *= 1. + (pow(sat(ca * 1.45), 5.) * 1.5 - .16) * s * ss(.03, .16, d) * ss(45., 20., D); bt *= .84 + .5 * textureLod(uGN, b * .55, 0.).x; }   // сонячна сітка на дні, камінці
#endif
    c = bt * (T * (sun * .9 + A.rgb)) + body * (1. - T) * L; }
  else c = body * L;
  // ── відбиття: небо, а внизу — береги, дерева, будинки ──
  vec3 R = reflect(-V, N); R.y = abs(R.y) + sig * .45 * (1. - nv); R = normalize(R); vec3 sk = skySpec(R, min(sqrt(sig) * 1.1 + .30, 1.));
#ifndef LITE
  if (fr > .035 && D < 900.) { vec3 Q = normalize(vec3(R.x, max(R.y, .012), R.z)); float l = 1.1, h = 0., soft = .16 + sig * 1.6; vec3 rc = vec3(0); for (int i = 0; i < 12; i++) { vec2 q = p + Q.xz * l; if (q.x < 0. || q.y < 0. || q.x > 1000. || q.y > 1000.) break; float tp = textureLod(uWT, q * .001, max(log2(l * .20), 0.)).r * 51., y = Q.y * l, bw = l * (soft * .5 + Q.y * .30), a = ss(-bw - .10, bw + .15, tp - y - .12) * (1. - h); if (a > .01) { vec3 g = textureLod(uGF, q * .001, 2.).rgb; float w = ss(1.2, 3.5, tp - max(hgtL(q), 0.)); g = mix(g * g, vec3(.040, .050, .022), w); rc += a * g * mix(uSunCol * .36 + A.rgb * .7, uSunCol * .20 + A.rgb * .5, w) * mix(1., .6, ss(tp, 0., y)); h += a; } if (h > .97) break; l *= 1.52; } sk = sk * (1. - h) + rc; }
#endif
#ifdef LITE
  sk = mix(sk, vec3(.034, .044, .022) + sk * .16, riv * ss(.62, .10, R.y + (textureLod(uGN, p * .031, 1.).x - .5) * .5));   // телефон: лінія дерев на березі без ходу променя
#endif
  c = mix(c, sk, fr);
  // ── блиск сонця ──
  { float r = clamp(sqrt(sqrt(va * 2. + .0012)), .16, .55); vec3 g = uSunCol * s * sunSpec(N, V, vec3(.02), r); c += min(g, vec3(uFog.z < .01 ? .03 : 5.)); }
  // ── прибій: тонкі білі язики вздовж морського берега ──
  if (sea > .3 && d < .62 && isl) { vec4 n = textureLod(uGN, p * .19 + t * .004, max(log2(fM * 48.), 0.)) - .5, m = textureLod(uGN, p * .033, 0.) - .5; float ph = d * 13. - t * .85 + m.x * 9., k = pow(.5 + .5 * sin(ph), 5.) * ss(.60, .10, d) + ss(.055, .0, d + n.x * .03) * .7, f = k * ss(-.10, .22, n.y + n.x * .5 + k * .16) * sea * ss(1.6, .3, fS); c = mix(c, vec3(.62, .64, .63) * L, sat(f) * .75); }
  if (isl && gl_FrontFacing) { float w = ss(.0, .035 + fS * .02, d + (textureLod(uGN, p * .55, 0.).y - .5) * .02); if (w < 1.) { vec4 g = textureLod(uGF, uv, 0.); c = mix(g.rgb * g.rgb * .72 * L, c, w); } }                      // мокрий край без різкої лінії
  gSun = lum(sun) / (lum(L) + 1e-4) * .5; c = fog(c, vP);
  if (uFog.z < .01) { vec2 pr = vec2(p.x * .80 + p.y * .60, p.y * .80 - p.x * .60); float q = textureLod(uGN, p * .00093 + t * vec2(.0004, .0003), 0.).a + textureLod(uGN, pr * .0031 - t * .0005, 0.).x - 1., w = textureLod(uGN, pr * .0127 + t * .0021, 1.).y + textureLod(uGN, p * .0231 - t * .003, 1.5).x - 1.; c = mix(c, vec3(.0215, .0400, .0405) * L, riv * .8); vec2 pw = vec2(dot(p, WD), dot(p, vec2(-WD.y, WD.x))); float st = textureLod(uGN, pw * vec2(.0021, .0105) + t * .0006, 1.).y - .5, db = isl ? d : 2.4 + length(e) * .09, dd = db + ss(.9, 2.4, db) * ((textureLod(uGN, p * .0062, 0.).y + textureLod(uGN, pr * .0143, 0.).x - 1.) * 4. + max(textureLod(uGN, p * .00137 + .2, 0.).a - .42, 0.) * 26.); c *= 1. + q * .26 + st * .16 + w * .05; c = mix(c, vec3(.040, .070, .064) * L, (1. - riv) * .75 * exp(-max(dd, 0.) * .20)); }                                                 // екран карти: повільні смуги течій
  else { vec3 v = -V; float k = ss(2600., 4700., D); if (k > 0.) c = mix(c, mix(skyCol(vec3(v.x, max(v.y, 0.), v.z)), fogCol(v), .75), k); }                                                                                        // обрій зливається з небом
  o = outc(c); }`;

/* далекі береги: низькі лісисті смуги за 2,2–3,5 км */
const SVS = `in vec3 position; in vec2 aS; out vec3 vP; out vec2 vS; void main() { vP = position; vS = aS; gl_Position = projectionMatrix * (viewMatrix * vec4(position, 1.)); }`;
const SFS = `in vec3 vP; in vec2 vS; layout(location = 0) out vec4 o; void main() { vec2 q = vec2(vS.x * .012, vP.y * .03); float n = textureLod(uGN, q, 0.).x + textureLod(uGN, q * 3.1, 0.).y * .6 - .8; vec3 a = mix(vec3(.034, .044, .021), vec3(.085, .088, .042), ss(.0, .5, n + vS.y * .35)); vec3 N = normalize(vec3(-vP.x, 900., -vP.z)); a *= uSunCol * (.30 + .30 * max(dot(N, uSunDir), 0.)) + shIrr(N) * .8; gSun = 1.; o = outc(fog(a, vP)); }`;

const WAVES = 'vec4 hs(float i) { return fract(sin(vec4(i, i + 71., i + 151., i + 233.) * 12.9898 + 4.1) * 437.5453); }\n' + SLOPE;
export const bakes = E => { E.pass(WAVES); }, looks = E => { E.mat({ vs: VS, fs: FS, fsHead: GROUND }); E.mat({ vs: SVS, fs: SFS, fsHead: GROUND }); };

export async function createWater(ctx) {
  const { R, W, phone } = ctx, [gd, Q] = await Promise.all([groundOf(ctx), one('water', { phone: !!phone }), early(R, 'water bakes', bakes)]), group = new T3.Group(); group.name = 'water';
  const wn = rt(256, 256, { type: T3.UnsignedByteType, wrapS: T3.RepeatWrapping, wrapT: T3.RepeatWrapping, minFilter: T3.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: phone ? 2 : 8 }); { const p = pass(WAVES), o = R.getRenderTarget(); draw(R, p, wn); p.dispose(); R.setRenderTarget(o); }
  // течія: вздовж русла, від озера до моря; b — «прісна» частка (річка, озеро)
  const { n, fd, m, tp, mp, V, I } = Q;
  const half = a => { const h = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) h[i] = T3.DataUtils.toHalfFloat(a[i]); return h; }, wf = new T3.DataTexture(half(fd), n, n, T3.RGBAFormat, T3.HalfFloatType); wf.minFilter = wf.magFilter = T3.LinearFilter; wf.needsUpdate = true;
  // верхівки берегів: рельєф, крони, будинки над водою (build/water.js)
  const wt = new T3.DataTexture(tp, m, m, T3.RedFormat, T3.UnsignedByteType); wt.unpackAlignment = 1; wt.mipmaps = mp; wt.generateMipmaps = false; wt.minFilter = T3.LinearMipmapLinearFilter; wt.magFilter = T3.LinearFilter; wt.needsUpdate = true;

  // сітка — build/water.js
  const g = new T3.BufferGeometry(); g.setAttribute('position', new T3.BufferAttribute(V, 3)); g.setIndex(new T3.BufferAttribute(I, 1));
  const man = Array.from({ length: 6 }, () => new T3.Vector4()), T = u(0), mn = u(0), M = mat({ vs: VS, fs: FS, fsHead: GROUND, side: T3.DoubleSide, uniforms: { ...gd.u, uWN: u(wn.texture), uWF: u(wf), uWT: u(wt), uTm: T, uMan: u(man), uManN: mn } }), sea = new T3.Mesh(g, M); sea.frustumCulled = false; sea.matrixAutoUpdate = false; sea.name = 'water'; group.add(sea);

  // далекі береги: дві смуги з просвітами відкритого моря
  const SP = [], SS = [], SI = [], hash = i => { const s = sin(i * 127.1 + 311.7) * 43758.5453; return s - floor(s); }, vn = (x, per) => { const i = floor(x), f = x - i, s = f * f * (3 - 2 * f); return hash(((i % per) + per) % per) * (1 - s) + hash((((i + 1) % per) + per) % per) * s; };
  for (const [r0, sd, hm] of [[3350, 17, 58], [2500, 5, 26]]) { const K = phone ? 360 : 1300, k0 = SP.length / 3; for (let i = 0; i <= K; i++) { const t = i / K, a = t * 2 * PI, big = vn(t * 7 + sd, 7) * .7 + vn(t * 19 + sd * 3, 19) * .3, mid = vn(t * 90 + sd, 90), fin = vn(t * 640 + sd, 640), open = max(0, min(1, (big - (sd === 5 ? .52 : .30)) / .16)), h = open * (4 + hm * max(0, big - .3) * (.75 + .5 * mid) + 9 * fin * open) - 3, r = r0 + 420 * (vn(t * 11 + sd * 5, 11) - .5), x = 500 + sin(a) * r, z = 500 + cos(a) * r, l = t * 2 * PI * r0; SP.push(x, -4, z, x, h, z); SS.push(l, 0, l, max(0, h) / 40); if (i) { const k = k0 + i * 2; SI.push(k - 2, k, k - 1, k - 1, k, k + 1); } } }
  const sg = new T3.BufferGeometry(); sg.setAttribute('position', new T3.BufferAttribute(new Float32Array(SP), 3)); sg.setAttribute('aS', new T3.BufferAttribute(new Float32Array(SS), 2)); sg.setIndex(new T3.BufferAttribute(new Uint16Array(SI), 1)); const SM = mat({ vs: SVS, fs: SFS, fsHead: GROUND, side: T3.DoubleSide, uniforms: { ...gd.u } }), shore = new T3.Mesh(sg, SM); shore.frustumCulled = false; shore.matrixAutoUpdate = false; shore.name = 'shores'; shore.renderOrder = 59; group.add(shore);
  return { name: 'water', order: 60, group, cast: null, near: null,
    update(V, view) { if (view.pass) return; T.value = V.t % 3600; shore.visible = !view.map; let k = 0; if (V.rows && !view.map) for (let i = 0; i < (V.n || 0) && k < 6; i++) { const o = i * 20, x = V.rows[o], y = V.rows[o + 1], z = V.rows[o + 2]; if (y > -.05) continue; const dx = x - view.x, dz = z - view.z; if (dx * dx + dz * dz > 3600) continue; man[k++].set(x, z, 0, 1); } mn.value = k; },
    dispose() { g.dispose(); sg.dispose(); M.dispose(); SM.dispose(); wn.dispose(); wf.dispose(); wt.dispose(); } };
}
