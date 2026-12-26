/* ══════════════════════════════════════════════════════════════
   render/houses.js — будинки острова: стіни, дахи, двері, скло й меблі одним матеріалом (сітки — build/house.js і build/furniture.js).
     const H = await createHouses(ctx) → part { name, order, group, cast, update(V, view), dispose() }
   Зі стану кадру читає: V.doors[i] −1…1 (100°, «+» — вільний край до місцевого −z дверей), V.cutB — будинок, у якому показ знімає верх, V.cutFloor — поверх, що лишається (усе вище його стелі тане), V.cutT 0…1.
   Як влаштовано
     • партія (Batch) = тип будинку × рівень деталізації, один виклик малювання; усі партії кадру діляться одним буфером екземплярів, у відеокарту йдуть лише змінені шматки
     • матеріалів десятки, програма одна: рядок таблиці uSlot (тип × забарвлення) × слот вершини → шар текстури, колір, що під фарбою, шорсткість…
     • повторів малюнка не видно: цегла, черепиця, листи й дошки переставляються цілими клітинками, штукатурка й бетон — плавною сумішшю двох зсувів
     • меблі беруться з build/furniture.js і малюються КІМНАТАМИ: від кімнати глядача крізь відчинені двері, проходи й сходи; дрібне (part.small) — до 9 м; у чужому будинку далі 9 м — прості коробки
   ══════════════════════════════════════════════════════════════ */
import { TYPES, PLAN, plan } from '../core/plans.js';
import { detail, DETAIL } from '../build/detail.js';
import { doorMesh, doorKind, houseSlots, CUT, SL } from '../build/house.js';
import { one, HOUSES as COST } from '../build/pool.js';
const T3 = window.THREE, { min, max, abs, sqrt, sin, cos, round, floor, hypot, atan2 } = Math, TAU = Math.PI * 2, TX = 6, NS = 128, OPEN = 100 * Math.PI / 180;
const lin = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4, rgb = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255)), hash = (a, b) => { const v = sin(a * 127.1 + b * 311.7 + 7.3) * 43758.5453; return v - floor(v); };

/* як переставляти малюнок шару: m 1 — клітинками (b — клітинка, q — крок зсуву, у частках плитки), 0 — плавно, 2 — ніяк */
const NOREP = { brick: [1, 2 / 3, .5, 1 / 9, .125], brickw: [1, 2 / 3, .5, 1 / 9, .125], slate: [1, .25, .5, .25, .5], tiles: [1, .5, .5, .1, 1 / 6], lino: [1, 1, 1, .2, .2], planks: [1, 1, 1e3, 1, .137], planksp: [1, 1, 1e3, 1, .137], floor: [1, 1, 1e3, 1, .137], corr: [1, 1, 1e3, 1, .137], wallpaper: [2, 1, 1, 0, 0] };
// наскільки охоче облазить верхній шар там, де його ніхто не чіпав
const PEEL = { OUT: 1, OUT2: .9, PLINTH: .5, TRIM: .9, FRAME: 1.1, SILLO: .8, SILLI: .8, DOORO: .9, DOORI: .5, CASE: .5, SKIRT: .6, FLOORA: .9, KIT: .7, CORR: .7, PAPER: .75, PAPER2: .75, WHITE: .7, WBRICK: .5, FASCIA: 1.1, GUTTER: .8, GATE: .9, SHUT: 1.1, REVEAL: .7, REVIN: .6, CEIL: .7, CEILB: .5, RAIL: .4, RISER: .4, STEP: .4, COPING: .8 };

/* таблиця матеріалів: рядок = тип·4 + забарвлення, по TX текселів на слот */
function slotTable(T, FS) {
  const w = NS * TX, rows = TYPES.length * 4, D = new Float32Array(w * rows * 4), info = T.info || [], pick = l => { for (const n of [].concat(l)) { const k = T.at(n); if (k >= 0) return k; } return 0; };
  for (let r = 0; r < rows; r++) { const S = houseSlots(TYPES[r >> 2], r & 3).concat(new Array(64)).slice(0, 64); FS.forEach((f, i) => { const sk = v => Array.isArray(v) ? v[r & 3] : v; S[64 + i] = f && { sv: 1, t2: null, ...f, t: sk(f.t), ut: sk(f.ut), dr: f.r || 0, r: null, f: 1 }; });   // і верх, і підкладка можуть мати чотири забарвлення
    for (let s = 0; s < NS; s++) { const m = S[s]; if (!m) continue; const L = pick(m.l), I = info[L] || { name: 'plaster', size: 2.5, mean: [.18, .17, .16], rough: .85 }, u = m.u ? pick(m.u) : -1, J = info[u] || I, me = I.mean, mu = J.mean, k = (r * w + s * TX) * 4, t = rgb(m.t), a = rgb(m.ut || m.t), q = NOREP[I.name] || [0, 1, 1, 0, 0], z = (m.s || 1) / I.size, c = m.t2 ? rgb(m.t2) : null, div = (x, y) => min(4, x / max(.02, y));
      const ro = m.r != null ? m.r : max(.08, min(1, I.rough + (m.dr || 0)));
      D.set([L, z, z * (m.sv || 1), q[0] + .45 * min(.99, me[0] * .2126 + me[1] * .7152 + me[2] * .0722), div(t[0], me[0]), div(t[1], me[1]), div(t[2], me[2]), ro, div(a[0], mu[0]), div(a[1], mu[1]), div(a[2], mu[2]), u, c ? div(c[0], me[0]) : -1, c ? div(c[1], me[1]) : 0, c ? div(c[2], me[2]) : 0, m.m || 0, q[1], q[2], q[3], q[4], 1 / J.size, m.f ? .5 : (PEEL[m.n] || 0) * (I.name === 'concrete' && /^(OUT|REV)/.test(m.n) ? .35 : 1), 1, m.cl != null ? 3 + m.cl + (m.pr || 0) : m.tl ? -m.tl : m.n === 'PLATE' ? 1 : m.n === 'SOOT' ? 2 : 0], k); } }
  for (let i = 0; i < D.length; i++) if (D[i] !== D[i]) { console.error('таблиця матеріалів: NaN, рядок', floor(i / (w * 4)), 'слот', floor(i / 4 % w / TX)); D[i] = 0; }   // NaN у таблиці — чорні плями й зіпсоване світіння кадру
  const t = new T3.DataTexture(D, w, rows, T3.RGBAFormat, T3.FloatType); t.minFilter = t.magFilter = T3.NearestFilter; t.needsUpdate = true; return t;
}
// цифри номерних табличок: смужка 0…9
function digits() { const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(640, 96) : Object.assign(document.createElement('canvas'), { width: 640, height: 96 }), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, 640, 96); g.fillStyle = '#fff'; g.font = '700 92px "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (let i = 0; i < 10; i++) g.fillText(i, i * 64 + 32, 52); const d = g.getImageData(0, 0, 640, 96).data, o = new Uint8Array(640 * 96); for (let i = 0; i < o.length; i++) o[i] = d[i * 4]; const t = new T3.DataTexture(o, 640, 96, T3.RedFormat, T3.UnsignedByteType); t.minFilter = T3.LinearMipmapLinearFilter; t.magFilter = T3.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return t; }

/* ═════════ GLSL ═════════ */
const VS = `
in vec4 position, aN, aM; in vec2 aU; in vec4 aI, aJ;      // aI — x, y, z, поворот; aJ — рядок таблиці, покрівля + 4·дзеркало, номер будинку, маска варіантів
uniform vec4 uCut;                                          // показ зверху: висота зрізу над підлогою будинку, прозорість верху
#ifndef CAST
uniform sampler2D uSlot; out vec3 vP, vN; out vec2 vU; out vec4 vM, vL; flat out vec4 fA, fB, fC, fD, fE, fF, fG;
#else
out vec3 vL;
#endif
void main() {
  int fl = int(aM.w + .5), op = (fl >> 3) & 7; if (op > 0 && (((int(aJ.w + .5) >> op) & 1) == 1) == ((fl & 64) != 0)) { gl_Position = vec4(0., 0., -2., 1.); return; }
  float mi = aJ.y > 3.5 ? -1. : 1., sd = mod(position.w, 256.) / 255., sw = floor(position.w / 256.) / 127.; vec3 p = position.xyz * .0005; p.x *= mi; vec3 P = rotY(p, aI.w) + aI.xyz; if (sw > 0.) P += sway(P, sw * .06, sd);
#ifdef CAST
  vL = vec3(p.y, P.xz);
#else
  vec3 n = aN.xyz / 127.; n.x *= mi; vN = rotY(n, aI.w); vP = P; vU = aU / 2048.; float ins = (fl & 1) != 0 ? 1. : 0.; vM = vec4(aM.yz / 255., aN.w / 127., ins); vL = vec4(p.y, ins > .5 ? 9. : P.y - hgt(P.xz), p.xz);
  int s = int(aM.x + .5); if (s == ${SL.ROOF} || s == ${SL.RIDGE}) s += int(aJ.y + .5) & 3; ivec2 q = ivec2(s * ${TX}, int(aJ.x + .5)); fA = texelFetch(uSlot, q, 0); fB = texelFetch(uSlot, q + ivec2(1, 0), 0); fC = texelFetch(uSlot, q + ivec2(2, 0), 0); fD = texelFetch(uSlot, q + ivec2(3, 0), 0); fE = texelFetch(uSlot, q + ivec2(4, 0), 0); fG = texelFetch(uSlot, q + ivec2(5, 0), 0);
  fF = vec4(sd, vhash(vec2(aJ.z, 3.)), (aJ.z + 1.) * mi, vhash(vec2(aJ.z, 11.)));
#endif
  gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.));
#ifndef CAST
  if (s == ${SL.TRIM} || s == ${SL.SHUT} || s == ${SL.FASCIA} || s == ${SL.PLATE} || s == ${SL.SIGN}) gl_Position.z -= 4.8e-7 * gl_Position.w;   // виступ лиштви — 12–26 мм, а крок глибини далі 150 м більший: накладне завжди на чотири кроки ближче
#endif
}`;
const FH = `
in vec3 vP, vN; in vec2 vU; in vec4 vM, vL; flat in vec4 fA, fB, fC, fD, fE, fF, fG; layout(location = 0) out vec4 o;
uniform sampler2DArray uC, uN; uniform sampler2D uDig; uniform vec4 uCut, uLay; uniform vec3 uPl;   // uLay: x, w — шари чистого й брудного тиньку (uPl — у скільки разів чистий світліший), y — рівень mip, де від плитки лишаються 8×8 плям, z — шар цегли
`;
const FS = `
#ifdef CUT
#define EDGE if (vL.x > uCut.x) { float k = sat((vL.x - uCut.x) * 1.2) * .25 + uCut.y * 1.25 - .25 * uCut.y; if (ign(gl_FragCoord.xy) < k) discard; }
#else
#define EDGE
#endif
void main() { EDGE
  vec3 P = vP, Ng = normalize(vN), N = Ng; float sd = fF.x, lay = fA.x, h0 = vL.y, out_ = 1. - vM.w, ao = vM.z, ro = fB.w, me = fD.w; int mode = int(fA.w + .5); vec2 uv = vU * fA.yz;
#ifdef LITE
#ifdef CALM
  vec4 c = mix(texture(uC, vec3(uv, lay), 1.3), textureLod(uC, vec3(uv, lay), 6.), .6);   // телефон: спокійні стіни без дрібного зерна — на малому екрані воно ріже очі
#else
  vec4 c = texture(uC, vec3(uv, lay));
#endif
  float y = out_ > .5 ? vL.x : vL.x - 3. * floor((vL.x + .1) * .33333), yl = fG.w < 0. ? -fG.w : 1.4; vec3 al = srgb(c.rgb) * (fD.x >= 0. && y < yl ? fD.rgb : fB.rgb); al *= (.93 + .14 * sd) * (1. - .45 * vM.y) * (1. - .4 * out_ * exp(-h0 * h0 * 7.)); al = mix(al, fC.rgb * .3, vM.x * .4 * step(0., fC.w)); o = outc(fog(lit(al, P, N, ro, ao), P));
#else
  vec2 gx = dFdx(uv), gy = dFdy(uv), mx = dFdx(vU), my = dFdy(vU); vec3 px = dFdx(P), py = dFdy(P); float fp = sqrt(max(dot(mx, mx), dot(my, my)));       // fp — метрів поверхні на піксель
  // ── малюнок без повторів ──
  vec2 a = uv; vec4 c;
  if (mode == 1) { vec2 k = floor(uv / fE.xy + 1e-4); a = uv + floor(hash22(k + fF.xy * 57. + 3.) * 29.) * fE.zw; c = textureGrad(uC, vec3(a, lay), gx, gy); if (fE.y < 99.) c.rgb *= mix(vec3(1.), textureLod(uC, vec3(a, lay), 14.).rgb / max(textureLod(uC, vec3(a, lay), uLay.y).rgb, vec3(.04)), .55); }   // клітинки зрівнюються за середнім кольором, інакше мур виходить у латках
  else if (mode == 0) { float n = vnoise(vU * .45 + sd * 31.) * 4. + sd * 40., i = floor(n), f = smoothstep(.2, .8, n - i); vec2 b = uv + hash22(vec2(i + 1., 3.7)); a = uv + hash22(vec2(i, 3.7)); if (f > .003 && f < .997) c = mix(textureGrad(uC, vec3(a, lay), gx, gy), textureGrad(uC, vec3(b, lay), gx, gy), f); else c = textureGrad(uC, vec3(f > .5 ? b : a, lay), gx, gy); if (f > .5) a = b; }
  else c = texture(uC, vec3(uv, lay));
  float y = out_ > .5 ? vL.x : vL.x - 3. * floor((vL.x + .1) * .33333), yl = fG.w < 0. ? -fG.w : 1.4, nb = vnoise(vU * .9 + sd * 17.), nm = vnoise(vU * 3.1 + sd * 9.), nf = fp < .05 ? vnoise(vU * 11.) : .5; vec3 al = srgb(c.rgb);
  if (fp < .06 && (mode == 1 && fE.y > 99. || out_ < .5 && Ng.y > .9)) al *= pow(clamp(lum(al) / max(fract(fA.w) * 2.2222, .004), .12, 4.), out_ > .5 ? -.24 : -.42);   // дошки, листи й підлоги: сусідні не сперечаються одна з одною, лишаються щілини
  if (out_ > .5 && abs(lay - uLay.x) < .5) { float w = smoothstep(.30, .74, vM.y + (nb - .5) * .72 + (nm - .5) * .34); if (w > .004) { vec4 q = textureGrad(uC, vec3(a, uLay.w), gx, gy); al = mix(al, srgb(q.rgb) * uPl, w); c.a = mix(c.a, q.a, w); if (w > .5) lay = uLay.w; } }   // тиньк чистий там, де сухо; де бризкає від землі, тече з-під відливів і карниза — брудний
  if (fD.x >= 0.) { float e = y - yl + (vnoise(vec2(vU.x * 2.3, 5.)) - .5) * .012; al *= mix(fD.rgb, fB.rgb, smoothstep(-fp - .001, fp + .001, e)); al *= 1. - .45 * smoothstep(.016 + fp, .012, abs(e - .010)); } else al *= fB.rgb;
  bool cloth = fG.w > 2.99; float thr = cloth ? fract(fG.w + 1e-4) : 0.; if (cloth) { if (fG.w < 3.999) al = srgb(textureLod(uC, vec3(uv, lay), 6.5).rgb) * fB.rgb; float wk = 1. - smoothstep(.0012, .0045, fp), nw = vnoise(vU * vec2(260., 34.)) + vnoise(vU * vec2(34., 260.) + 7.) - 1.; vec2 q = vU * vec2(2300., 2050.); al *= (1. + .22 * (1. - smoothstep(.0004, .0012, fp)) * sin(q.x) * sin(q.y) + .30 * wk * nw) * (.72 + .34 * nb + .24 * nm); ro = .93; }
  // ── що під верхнім шаром: куточки, де труться, і плями, де відпало ──
  float wr = vM.x, k = 0., kb = 0., kh = 0., f3 = nb * .5 + nm * .32 + nf * .18;
  if (fC.w >= 0.) { float lo = out_ * exp(-max(h0, 0.) * 1.6), q = wr * .82 + (f3 - .5) * (fG.y * 2.1 + wr * .7) + (c.a - .5) * .3 * (wr + .3) + lo * .16 * fG.y + (fF.w - .5) * .22 * fG.y, qw = fwidth(q); k = smoothstep(.5 - .035 - fp * 2., .5 + .035 + fp * 2., q); float br = mode == 1 ? 0. : step(abs(fC.w - uLay.z), .5); if (br < .5 && fp < .02 && abs(q - .42) < .26) k = mix(k, smoothstep(.5 - .010 - fp * 2., .5 + .010 + fp * 2., q + ((vnoise(vU * vec2(52., 6.) + sd * 9.) - .5) * .22 + (vnoise(vU * vec2(130., 21.)) - .5) * .10) * smoothstep(.32, .5, q)), 1. - smoothstep(.01, .02, fp)); kb = k; float ww = clamp(qw * 4., .05, .25); if (q > .5 - ww) kh = -(smoothstep(.5 - ww, .5 + ww, q) * .006 + br * smoothstep(.557 - ww, .557 + ww, q) * .008);
    if (k > .004) { vec2 v = vU * fG.x; vec4 u = textureGrad(uC, vec3(v, fC.w), mx * fG.x, my * fG.x); kb = mix(k, smoothstep(.548 - fp * 2., .566 + fp * 2., q + (u.a - .5) * .07 + (nf - .5) * .05), br); al = mix(al, mix(mix(al, vec3(.262, .238, .202), .8) * (.66 + .40 * nf + .4 * c.a), srgb(u.rgb) * fC.rgb, mix(1., kb, br)), k); ro = mix(ro, .9, k); me *= 1. - k; c.a = mix(c.a, u.a * .5, k); } }
  // ── рельєф ──
  if (!cloth && fp < .02) { float st = fG.z * (1. - smoothstep(.008, .02, fp)); vec4 n = kb > .5 ? textureGrad(uN, vec3(vU * fG.x, fC.w), mx * fG.x, my * fG.x) : textureGrad(uN, vec3(a, lay), gx, gy); vec2 g = kb > .5 ? mx * fG.x : gx, h = kb > .5 ? my * fG.x : gy, m = (n.xy * 2. - 1.) * st; ao *= mix(1., n.b, st); vec3 q = cross(py, Ng), r = cross(Ng, px), T = q * g.x + r * h.x, B = q * g.y + r * h.y; N = normalize(Ng + (T * m.x + B * m.y) * inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20))); }
  if (kh < 0.) { float hh = kh * step(.0001, fG.y) * smoothstep(.012, .003, fp), dhx = dFdx(hh), dhy = dFdy(hh); vec3 q = cross(py, Ng), r = cross(Ng, px); float d = dot(px, q); if (abs(dhx) + abs(dhy) > 1e-6 && abs(d) > 1e-12) { vec3 g = (dhx * q + dhy * r) * sign(d); float m = length(g) / abs(d); if (m > .9) g *= .9 / m; N = normalize(abs(d) * N - g); } }
  if (!cloth && fp < .0024) { vec2 m = vec2(0.); detail(k > .5 ? fC.w : lay, vU + sd * 3., fp, m, al, ro); vec3 q = cross(py, Ng), r = cross(Ng, px), T = q * mx.x + r * my.x, B = q * mx.y + r * my.y; N = normalize(N + (T * m.x + B * m.y) * inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20))); }
  // ── час і погода ──
  float di = vM.y, up = max(Ng.y, 0.), wide = vnoise(vec2(dot(P.xz, vec2(.37, .29)), P.y * .33) + fF.y * 9.); al *= (.92 + .16 * sd) * (.86 + .28 * wide) * mix(vec3(1.), mix(vec3(1.05, .99, .93), vec3(.93, 1., 1.06), nb), out_ * .8);
  if (out_ > .5) { float hg = max(h0, 0.), st = vnoise(vec2(vU.x * 9. + sd * 7., vU.y * .55)), mud = exp(-hg * hg * 9.) * (.55 + .6 * nm), damp = smoothstep(.95, .1, hg + (nb - .5) * .9) * (1. - up);
    al *= 1. - .30 * damp; al = mix(al, vec3(.098, .078, .052) * (.7 + .6 * nf), sat(mud) * .62); al = mix(al, al * vec3(.60, .66, .42), sat(smoothstep(-.1, .9, -Ng.z) * exp(-hg * 1.3) * (nb + nm - .55) * 1.3)); al *= 1. - sat(di * (.35 + .9 * st)) * .62; ro = mix(ro, .95, sat(mud)); }
  else { float d = sat(di * (.55 + .7 * nm)); vec3 du = mix(vec3(.052, .043, .034), vec3(.215, .185, .145), up * .8 + .1); al = mix(al, du * (.75 + .5 * nf), d * (up > .5 ? .62 : .5)); ro = mix(ro, .95, d * .8); }
  if (fG.w > .5) { if (fG.w < 1.5) { // номер на емалевій табличці
      vec2 p = vU; float nn = abs(fF.z); if (fF.z < 0.) p.x = .24 - p.x; float dc = nn >= 100. ? 3. : nn >= 10. ? 2. : 1.; float bd = min(min(p.x, .24 - p.x), min(p.y, .16 - p.y)); al = mix(vec3(.62, .60, .54), vec3(.030, .055, .105), smoothstep(.007, .009, bd) - smoothstep(.013, .015, bd) + smoothstep(.0145, .016, bd)); vec2 t = vec2((p.x - .12) / .058 + dc * .5, (p.y - .025) / .11); if (t.x > 0. && t.x < dc && t.y > 0. && t.y < 1.) { float i = floor(t.x), dg = mod(floor(nn / pow(10., dc - 1. - i) + .001), 10.); vec2 e = vec2((dg + .5 + (fract(t.x) - .5) * .78) * .1, 1. - t.y); al = mix(al, vec3(.62, .60, .54), smoothstep(.35, .65, textureLod(uDig, e, clamp(log2(fp * 900.), 0., 4.)).r)); }
      float rs = smoothstep(.62, .75, vnoise(p * 60. + fF.y * 40.) * .5 + vnoise(p * 21.) * .3 + (.03 - min(bd, .03)) * 9.); al = mix(al, vec3(.14, .055, .025), rs); ro = mix(.28, .9, rs); N = Ng; } }
  vec3 f0 = mix(vec3(.04), al, me); al *= 1. - me; ro = clamp(ro + (c.a - .5) * -.08, .08, 1.);
  bool bk = thr > .01 && dot(Ng, uSunDir) < 0.; float ty = bk ? -1. : 1.; vec3 L = litX(bk ? al * thr : al, P, N * ty, Ng * ty, ro, f0, ao); if (thr > .01) L += L * (1. - gSun) * (bk ? 1. / thr : thr);   // тканина просвічує: світло рахуємо раз — з того боку, де сонце (друге звертання коштувало .35 мс на всіх стінах)
#ifdef CUT
  L += al * shIrr(N) * .55 * uCut.y;
#endif
  o = outc(fog(L, P));
#endif
}`;
/* рештки скла: пил на поверхні й відблиск неба. Колір уже помножений на непрозорість; альфа кадру (частка сонця) лишається чужою */
const GS = `void main() { vec3 N = normalize(vN), V = normalize(cameraPosition - vP); if (dot(N, V) < 0.) N = -N; float nv = max(dot(N, V), .02), F = .04 + .96 * pow(1. - nv, 5.), n = vnoise((vP.xz + vP.y) * 9. + fF.x * 20.) * .6 + vnoise((vP.xz - vP.y) * 37.) * .4, eg = min(vU.x, vU.y), fp = length(fwidth(vP)), ed = (1. - smoothstep(.0008, .0026 + fp, eg)) * min(1., .003 / max(fp, .003)) * (.25 + 1.1 * vnoise(vP.xy * 23. + vP.z * 19.)), d = .035 + .20 * n * n * n + .06 * vM.y + .15 * ed; vec3 c = lit(mix(vec3(.24, .24, .21), vec3(.30, .38, .34), ed), vP, N, .9, 1.) * d; float s = sunAt(vP, N);
  c += (skySpec(reflect(-V, N), .06) * skyAt(vP, N) + (s > 0. ? uSunCol * s * sunSpec(N, V, vec3(.04), .10) / max(F, .04) * .04 : vec3(0))) * max(F * .8, .03); o = vec4(outc(c).rgb, sat(d + F)); }`;

/* ═════════ партії ═════════ */
class Pool { constructor() { this.n = 0; this.L = []; } take(c) { const s = this.n; this.n += c; return s; } make() { this.b = new T3.InstancedInterleavedBuffer(new Float32Array(max(1, this.n) * 8), 8, 1); this.b.setUsage(T3.DynamicDrawUsage); for (const f of this.L) f(this.b); } }
class Batch {   // geo — вершини, first/count — шматок індексів, cap — найбільше екземплярів
  constructor(pool, geo, mat, cap, group, order, name, first = 0, count = Infinity) { this.s = pool.take(cap); this.cap = cap; this.pool = pool; this.k = 0; this.chg = false; this.r = { start: 0, count: 0 }; const g = this.g = new T3.InstancedBufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); g.setIndex(geo.index); g.setDrawRange(first, count); g.instanceCount = 0; pool.L.push(b => { g.setAttribute('aI', new T3.InterleavedBufferAttribute(b, 4, this.s * 8)); g.setAttribute('aJ', new T3.InterleavedBufferAttribute(b, 4, this.s * 8 + 4)); this.a = b.array; });
    const m = this.m = new T3.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order; m.name = name; m.visible = false; group.add(m); }
  open() { this.k = 0; this.chg = false; }
  /* готовий рядок із таблиці T (Float32, по 8): без десяткових чисел у параметрах — кожне з них було б новим об'єктом у пам'яті. Таблиця тієї ж точності, що й буфер, тож незмінений будинок справді впізнається і нічого не вивантажується */
  put(T, o) { if (this.k >= this.cap) return; const a = this.a, k = (this.s + this.k++) * 8; for (let j = 0; j < 8; j++) if (a[k + j] !== T[o + j]) { this.chg = true; for (; j < 8; j++) a[k + j] = T[o + j]; } }
  add(x, y, z, yaw, r, f, i, o) { const a = this.a, k = (this.s + this.k++) * 8; if (a[k] !== x || a[k + 1] !== y || a[k + 2] !== z || a[k + 3] !== yaw || a[k + 6] !== i) { this.chg = true; a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = yaw; a[k + 4] = r; a[k + 5] = f; a[k + 6] = i; a[k + 7] = o; } }
  close() { this.g.instanceCount = this.k; this.m.visible = this.k > 0; if (this.chg) { this.r.start = this.s * 8; this.r.count = this.k * 8; this.pool.b.updateRanges.push(this.r); this.pool.b.needsUpdate = true; } }
}
const geoOf = M => { const g = new T3.BufferGeometry(); g.setAttribute('position', new T3.BufferAttribute(M.P, 4)); g.setAttribute('aN', new T3.BufferAttribute(M.N, 4)); g.setAttribute('aU', new T3.BufferAttribute(M.U, 2)); g.setAttribute('aM', new T3.BufferAttribute(M.M, 4)); g.setIndex(new T3.BufferAttribute(M.n < 65536 ? Uint16Array.from(M.I) : M.I, 1)); g.userData.parts = M.parts; return g; };
const flip = g => { const f = new T3.BufferGeometry(), i = g.index.array.slice(); for (let k = 0; k < i.length; k += 3) { const t = i[k + 1]; i[k + 1] = i[k + 2]; i[k + 2] = t; } for (const k in g.attributes) f.setAttribute(k, g.attributes[k]); f.setIndex(new T3.BufferAttribute(i, 1)); f.userData.parts = g.userData.parts; return f; };   // дзеркальний будинок: той самий обхід граней
const span = (P, f) => { let a = Infinity, b = 0; for (const p of P) if (f(p)) { a = min(a, p.first); b = max(b, p.first + p.count); } return b > a ? [a, b - a] : null; };

/* ═════════ меблі за кімнатами ═════════
   Індекси переставлені: поверх → велике, дрібне → кімната. Тож і кімната, і цілий поверх — суцільні шматки одного буфера. */
const QC = 1.25, LAY = new Map();
function layout(type) { let Y = LAY.get(type); if (Y) return Y; const e = plan(type, 0), by = {}, R = [], links = [], cell = Array.from({ length: e.NF }, () => new Int16Array(e.W * e.D).fill(-1));
  for (const n of e.nodes) { const id = n.k + n.r; let r = by[id]; if (!r) R.push(r = by[id] = { i: R.length, k: n.k, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, to: [] }); r.x0 = min(r.x0, n.x - .7); r.x1 = max(r.x1, n.x + .7); r.z0 = min(r.z0, n.z - .7); r.z1 = max(r.z1, n.z + .7); r.rr = hypot(r.x1 - r.x0, r.z1 - r.z0) / 2; cell[n.k][n.cz * e.W + n.cx] = r.i; }
  for (let k = 0; k < e.NF; k++) for (let c = 0; c < cell[k].length; c++) if (cell[k][c] < 0) { let b = 1e9, q = 0; for (const n of e.nodes) if (n.k === k) { const d = hypot(n.cx - c % e.W, n.cz - floor(c / e.W)); if (d < b) { b = d; q = by[n.k + n.r].i; } } cell[k][c] = q; }   // діра над сходами — до найближчої кімнати
  const at = (k, x, z) => cell[k][max(0, min(e.D - 1, floor(z / QC + e.D / 2))) * e.W + max(0, min(e.W - 1, floor(x / QC + e.W / 2)))], link = (a, b, o, x, z, hx, hz) => { if (a === b) return; const l = { i: links.length, a, b, o, x, z, hx, hz }; links.push(l); R[a].to.push(l); R[b].to.push(l); };   // o — номер отвору з дверима, −1 — завжди відкрито; x, z, hx, hz — сам отвір: крізь нього погляд іде далі
  e.open.forEach((o, i) => { if (o.type === 'W' || o.a === '.' || o.b === '.') return; const a = by[o.k + o.a], b = by[o.k + o.b]; if (a && b) link(a.i, b.i, o.type === 'D' ? i : -1, o.x, o.z, o.dir === 'h' ? QC / 2 + .05 : 0, o.dir === 'h' ? 0 : QC / 2 + .05); });
  const loft = PLAN[type].f.some(l => l.some(q => q.includes('~')));   // горище з поруччям: вниз видно не лише крізь сходи
  for (const r of e.ramps) { const k = round(r.y0 / 3), x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2; if (k + 1 < e.NF) link(at(k, x, z), at(k + 1, x, z), -1, x, z, loft ? 99 : (r.x1 - r.x0) / 2 + .05, loft ? 99 : (r.z1 - r.z0) / 2 + .05); }
  Y = { R, links, at, NF: e.NF, hx: e.W * QC / 2 + .05, hz: e.D * QC / 2 + .05 }; LAY.set(type, Y); return Y; }
function byRoom(M, Y) { const nR = Y.R.length, nK = Y.NF * 2 * nR, nt = M.I.length / 3, K = new Uint16Array(nt).fill(65535), C = new Uint32Array(nK + 1), I = new Uint32Array(M.I.length), J = M.I, P = M.P;
  for (const p of M.parts) if (!p.glass) { const f = min(Y.NF - 1, p.floor), s = (f * 2 + (p.small ? 1 : 0)) * nR; for (let t = p.first / 3, e = (p.first + p.count) / 3; t < e; t++) { const a = J[t * 3] * 4, b = J[t * 3 + 1] * 4, c = J[t * 3 + 2] * 4, q = K[t] = s + Y.at(f, (P[a] + P[b] + P[c]) / 6000, (P[a + 2] + P[b + 2] + P[c + 2]) / 6000); C[q + 1]++; } }
  for (let q = 0; q < nK; q++) C[q + 1] += C[q]; const w = C.slice(); for (let t = 0; t < nt; t++) if (K[t] < 65535) { const o = w[K[t]]++ * 3; I[o] = J[t * 3]; I[o + 1] = J[t * 3 + 1]; I[o + 2] = J[t * 3 + 2]; }
  const cut = (a, b) => C[b] > C[a] ? [C[a] * 3, (C[b] - C[a]) * 3] : null;
  return { M: { ...M, I }, room: (r, s) => { const q = (Y.R[r].k * 2 + s) * nR + r; return cut(q, q + 1); }, big: f => cut(f * 2 * nR, (f * 2 + 1) * nR), floor: f => cut(f * 2 * nR, (f + 1) * 2 * nR) }; }

// перепочинок між типами: разом сітки рахуються ~2 с, а екран завантаження має жити. Не setTimeout — його фонові вкладки притримують
const breath = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

/* сітки всіх типів рахують робітники (build/pool.js), найдовші — першими */
async function meshes(types) { const M = new Map(); await Promise.all(types.slice().sort((a, b) => COST.indexOf(a) - COST.indexOf(b)).map(async type => { const o = await one('house', { type }); if (o.bad) console.warn(o.bad); M.set(type, o); })); return M; }

/* шейдери наперед (early.js) */
const CUTF = 'in vec3 vL; uniform vec4 uCut;\n', CUTB = 'if (vL.x > uCut.x && uCut.y > .5) discard;';
export const looks = E => { const FD = (E.lite ? '' : DETAIL) + FH; E.mat({ vs: VS, fsHead: FD, fs: FS }); E.mat({ vs: VS, fsHead: '#define CUT\n' + FD, fs: FS }); E.mat({ vs: VS, fsHead: FH, fs: GS }); E.cast({ vs: VS }); E.cast({ vs: VS, fsHead: CUTF, cut: CUTB }); };

export async function createHouses(ctx) {
  const { W, mat, castMat, phone, tex } = ctx; let FM = null, FSL = []; try { FM = await import('../build/furniture.js'); FSL = FM.FSLOT || []; } catch (e) { console.warn('меблів ще нема:', e.message); }
  const [T, MS] = await Promise.all([tex.layers('walls.webp', { n: 18 }), meshes([...new Set(W.B.map(b => b.type))])]);
  const group = new T3.Group(), cast = new T3.Group(), uCut = { value: new T3.Vector4(99, 0, 0, 0) }, uNo = { value: new T3.Vector4(99, 0, 0, 0) }, slot = slotTable(T, FSL), dig = digits(), U = { uSlot: { value: slot }, uC: { value: T.c }, uN: { value: T.n }, uDig: { value: dig }, uCut: uNo, uLay: { value: new T3.Vector4(T.at('plasterl') >= 0 && T.at('plaster') >= 0 ? T.at('plasterl') : -9, Math.log2((T.c.image && T.c.image.width) || (phone ? 512 : 1024)) - 3, T.at('brick'), max(0, T.at('plaster'))) }, uPl: { value: new T3.Vector3(...[0, 1, 2].map(i => { const g = n => ((T.info || [])[T.at(n)] || { mean: [1, 1, 1] }).mean[i]; return g('plasterl') / g('plaster'); })) } }, UC = { ...U, uCut }; group.name = cast.name = 'houses';
  const DT = phone ? { glsl: '', uniforms: {} } : await detail(ctx.R, T.info), FD = DT.glsl + FH; Object.assign(U, DT.uniforms); Object.assign(UC, DT.uniforms);
  const M0 = mat({ vs: VS, fsHead: FD, fs: FS, uniforms: U }), MC = mat({ vs: VS, fsHead: '#define CUT\n' + FD, fs: FS, uniforms: UC }), C0 = castMat({ vs: VS, uniforms: { uCut: uNo } }), CC = castMat({ vs: VS, fsHead: CUTF, cut: CUTB, uniforms: { uCut } });
  const MG = mat({ vs: VS, fsHead: FH, fs: GS, uniforms: U, transparent: true, depthWrite: false, side: T3.DoubleSide, blending: T3.CustomBlending, extra: { blendSrc: T3.OneFactor, blendDst: T3.OneMinusSrcAlphaFactor, blendSrcAlpha: T3.ZeroFactor, blendDstAlpha: T3.OneFactor } });
  // спершу лише глибина будинку, в якому стоїть глядач: стіни сусідніх кімнат і все надворі за ними не рахуються даремно (цей прохід на волосину далі за справжній). Лише ПК: телефонні відеочипи приховане відкидають самі
  const MP = castMat({ vs: VS, uniforms: { uCut: uNo }, side: T3.FrontSide }); MP.polygonOffset = true; MP.polygonOffsetFactor = 1; MP.polygonOffsetUnits = 2;
  const B = W.B, nB = B.length, keys = [...new Set(B.map(b => b.type + (b.mir ? 'm' : '')))], pm = new Pool(), ps = [null, new Pool(), new Pool(), new Pool()], K = {}, all = [], geos = [], mainB = [], shB = [null, [], [], []];
  const mk = (p, g, m, cap, gr, or, nm, s) => { if (!s) return null; const b = new Batch(p, g, m, cap, gr, or, nm, s[0], s[1]); all.push(b); if (p === pm) mainB.push(b); else shB[ps.indexOf(p)].push(b); return b; };
  for (const key of keys) { await breath(); const mir = key.endsWith('m'), type = mir ? key.slice(0, -1) : key, n = B.filter(b => b.type === type && !!b.mir === mir).length, MT = MS.get(type), G = [0, 1].map(l => { let g = geoOf(l ? MT.h1 : MT.h0); if (mir) g = flip(g); geos.push(g); return g; }), solid = g => span(g.userData.parts, p => !p.glass), big = g => span(g.userData.parts, p => !p.glass && !p.small), gl = span(G[0].userData.parts, p => p.glass);
    const Y = layout(type), FLS = Array.from({ length: Y.NF }, (_, i) => i); let F = null, F1 = null, FR = null; if (FM) try { const m = MT.f0; if (m && m.I.length) { FR = byRoom(m, Y); F = geoOf(FR.M); if (mir) F = flip(F); geos.push(F); } const q = MT.f1; if (q && q.I.length) { F1 = geoOf(q); if (mir) F1 = flip(F1); geos.push(F1); } } catch (e) { console.warn('меблі', type, e.message); }
    K[key] = { n, pre: phone ? null : mk(pm, G[0], MP, 1, group, 9.5, type + ' глибина', solid(G[0])), L0: mk(pm, G[0], M0, n, group, 10, type + '0', solid(G[0])), L1: mk(pm, G[1], M0, n, group, 10.6, type + '1', solid(G[1])), gl: phone ? null : mk(pm, G[0], MG, min(n, 8), group, 75, type + ' скло', gl), Y, rooms: F ? Y.R.map((r, j) => ({ b: mk(pm, F, M0, min(n, 3), group, 10.4, type + ' меблі' + j, FR.room(j, 0)), s: mk(pm, F, M0, min(n, 3), group, 10.45, type + ' дрібне' + j, FR.room(j, 1)), c: phone ? mk(ps[2], F, C0, 1, cast, 0, type + ' тінь меблів' + j, FR.room(j, 0)) : null })) : null, fl: F1 ? FLS.map(f => mk(pm, F1, M0, min(n, 4), group, 10.5, type + ' коробки' + f, span(F1.userData.parts, p => p.floor === f))) : null, f1: F1 ? mk(pm, F1, M0, min(n, 14), group, 10.5, type + ' коробки', solid(F1)) : null,
      c0: mk(pm, G[0], MC, 1, group, 10.7, type + ' зріз', solid(G[0])), cap: (() => { let g = geoOf(MT.cap); if (mir) g = flip(g); geos.push(g); return g.userData.parts.map(q => mk(pm, g, MC, 1, group, 10.8, type + ' торці' + q.floor, [q.first, q.count])); })(), cf: F ? FLS.map(f => mk(pm, F, MC, 1, group, 10.7, type + ' зріз меблі' + f, FR.floor(f))) : null, s1: mk(ps[1], G[1], C0, n, cast, 0, type + ' тінь1', solid(G[1])), s2: phone ? mk(ps[2], G[1], C0, min(n, 12), cast, 0, type + ' тінь2', solid(G[1])) : mk(ps[2], G[0], C0, min(n, 12), cast, 0, type + ' тінь2', big(G[0])), s3: mk(ps[3], G[1], C0, n, cast, 0, type + ' тінь3', solid(G[1])), f2: F && !phone ? FLS.map(f => mk(ps[2], F, C0, 1, cast, 0, type + ' меблі тінь' + f, FR.big(f))) : null, x2: mk(ps[2], G[0], CC, 1, cast, 0, type + ' зріз тінь', big(G[0])), x3: mk(ps[3], G[1], CC, 1, cast, 0, type + ' зріз тінь3', solid(G[1])) }; }
  // двері: чотири види полотна, кожне — своїм екземпляром
  const DK = [0, 1, 2, 3].map(k => [0, 1].map(l => { const g = geoOf(doorMesh(k, l)); geos.push(g); return g; })), dk = new Uint8Array(W.doors.length), dO = new Int16Array(W.doors.length), dn = [0, 0, 0, 0], byB = Array.from({ length: nB }, () => []);
  W.doors.forEach((d, i) => { const b = B[d.b], dx = d.x - b.x, dz = d.z - b.z, lx = (b.c * dx - b.s * dz) * (b.mir ? -1 : 1), lz = b.s * dx + b.c * dz, y = d.y - b.y; let o = null, q = 1e9; for (const e of b.e.open) if (e.type === 'D' || e.k === 'D' || e.door || true) { const r = hypot(e.x - lx, e.z - lz) + abs((e.y || 0) - y) * .5; if (r < q) { q = r; o = e; } } dk[i] = doorKind(b.type, o); dO[i] = b.e.open.indexOf(o); dn[dk[i]]++; byB[d.b].push(i); });
  const D = DK.map((g, k) => dn[k] ? { m0: mk(pm, g[0], M0, dn[k], group, 10.2, 'двері' + k, [0, Infinity]), m1: mk(pm, g[1], M0, dn[k], group, 10.3, 'двері+' + k, [0, Infinity]), mc: mk(pm, g[0], MC, min(24, dn[k]), group, 10.7, 'двері зріз' + k, [0, Infinity]), s1: mk(ps[1], g[1], C0, dn[k], cast, 0, 'двері тінь1', [0, Infinity]), s2: mk(ps[2], g[1], C0, min(80, dn[k]), cast, 0, 'двері тінь2', [0, Infinity]), s3: mk(ps[3], g[1], C0, min(200, dn[k]), cast, 0, 'двері тінь3', [0, Infinity]) } : null);
  pm.make(); for (const p of ps) if (p) p.make();
  /* сталі дані будинку: рядок таблиці, покрівля, маска варіантів (стулки 1–3, віконниці 4–5, дірка в даху 6, ринва 7), коробка для відсікання */
  const R = B.map((b, i) => { const e = b.e, x = e.hw + 1.1, z = e.hd + 1.1, h = (e.top || 3) + 3.6; let o = 0; for (let k = 1; k < 8; k++) if (hash(i, k) < [0, .75, .7, .65, .62, .55, .3, .6][k]) o |= 1 << k; return { k: K[b.type + (b.mir ? 'm' : '')], row: TYPES.indexOf(b.type) * 4 + (b.skin & 3), rf: (b.roof || 0) + (b.mir ? 4 : 0), o, r: hypot(x, z), h, x, z }; });
  for (let i = 0; i < nB; i++) { const Lk = R[i].k.Y.links, a = R[i].lk = new Int32Array(Lk.length).fill(-1); for (const q of byB[i]) for (const l of Lk) if (l.o === dO[q]) a[l.i] = q; }   // які двері стоять між кімнатами саме цього будинку
  /* меблі одного будинку поруч: зсередини — кімнати, до яких є відкрита дорога для погляду; знадвору — ті, що близько, на поверсі глядача, решта поверхів коробками */
  const seen = new Uint8Array(128), qu = new Int16Array(160), ql = new Int16Array(160), qc = new Float64Array(160), qh = new Float64Array(160), sc = new Float64Array(128), sw = new Float64Array(128), turn = a => a - TAU * floor((a + TAU / 2) / TAU); let inH = -1, inF = 0;
  /* кімнати, які справді видно з ока (lx, lz) кімнати q0: погляд — це кут; кожен отвір його звужує, порожній кут далі не йде. Раніше малювалося все, куди можна дійти відчиненими дверима: у найбільшому домі до 24 кімнат замість 2–8 */
  function flood(V, r, RR, q0, lx, lz, P, b, m) { seen.fill(0); seen[q0] = 1; qu[0] = q0; ql[0] = -1; qc[0] = 0; qh[0] = 9; let a = 0, z = 1;
    // спершу кут самого кадру: чотири ребра піраміди погляду на підлозі; дивиться круто вгору чи вниз — кут повний
    { let fx = 0, fy = 0, fz = 0; for (let k = 0; k < 4; k++) { const n = P[k].normal; fx += n.x; fy += n.y; fz += n.z; } const gx = (b.c * fx - b.s * fz) * m, gz = b.s * fx + b.c * fz; let lo = 9, hi = -9; for (let k = 0; k < 4; k++) { const n = P[k & 1].normal, o = P[2 + (k >> 1)].normal; let x = n.y * o.z - n.z * o.y, y = n.z * o.x - n.x * o.z, w = n.x * o.y - n.y * o.x; const g = x * fx + y * fy + w * fz < 0 ? -m : m, e = (b.c * x - b.s * w) * g, u = (b.s * x + b.c * w) * g * m, d = e * gx + u * gz; if (d < .05) { lo = -9; hi = 9; break; } const t = atan2(e * gz - u * gx, d); lo = min(lo, t); hi = max(hi, t); } if (hi < 4) { qc[0] = atan2(gx, gz) + (lo + hi) / 2; qh[0] = (hi - lo) / 2 + .04; } } sc[q0] = qc[0]; sw[q0] = qh[0];
    while (a < z) { const q = qu[a], c0 = qc[a], h0 = qh[a], via = ql[a++], t = RR[q].to; for (let j = 0; j < t.length; j++) { const l = t[j]; if (l.i === via) continue; const o = l.a === q ? l.b : l.a, di = l.o < 0 ? -1 : r.lk[l.i]; if (di >= 0 && V.doors && abs(V.doors[di]) < .02) continue;
      let c = c0, h = h0; const ex = l.x - lx, ez = l.z - lz; if (abs(ex) > l.hx + .45 || abs(ez) > l.hz + .45) { const p = atan2(ex, ez); let w = 0; for (let s = 0; s < 4; s++) w = max(w, abs(turn(atan2(ex + (s & 1 ? l.hx : -l.hx), ez + (s & 2 ? l.hz : -l.hz)) - p))); if (h0 > 4) { c = p; h = w; } else { const d = turn(p - c0), u = max(-h0, d - w), v = min(h0, d + w); if (v <= u) continue; c = c0 + (u + v) / 2; h = (v - u) / 2; } }
      if (seen[o] && (z >= 160 || abs(turn(c - sc[o])) + h <= sw[o] + 1e-4)) continue; if (!seen[o] || h > sw[o]) { sc[o] = c; sw[o] = h; } seen[o] = 1; if (z < 160) { qu[z] = o; ql[z] = l.i; qc[z] = c; qh[z++] = h; } } } }
  function furn(V, view, i, zoom) { const b = B[i], r = R[i], k = r.k, Y = k.Y, RR = Y.R, P = view.planes, m = b.mir ? -1 : 1, dx = view.x - b.x, dz = view.z - b.z, lx = (b.c * dx - b.s * dz) * m, lz = b.s * dx + b.c * dz, h = view.y - b.y, fl = max(0, min(Y.NF - 1, floor((h + .2) / 3))), inn = abs(lx) < Y.hx && abs(lz) < Y.hz && h > -.5 && h < Y.NF * 3 + .3;
    if (inn) { inH = i; inF = fl; flood(V, r, RR, Y.at(fl, lx, lz), lx, lz, P, b, m); }
    const LB = (inn ? phone ? 16 : 22 : phone ? 5 : 9) * zoom, LS = (inn ? phone ? 6 : 9 : phone ? 3 : 5) * zoom;
    for (let q = 0; q < RR.length; q++) { const o = RR[q]; if (inn ? !seen[q] : o.k !== fl) continue; const ax = max(0, o.x0 - lx, lx - o.x1), az = max(0, o.z0 - lz, lz - o.z1), dr = sqrt(ax * ax + az * az); if (dr > LB) continue;
      const cx = (o.x0 + o.x1) * .5 * m, cz = (o.z0 + o.z1) * .5, wx = b.x + b.c * cx + b.s * cz, wz = b.z - b.s * cx + b.c * cz, wy = b.y + o.k * 3 + 1.4; let ok = true; for (let t = 0; t < 6; t++) { const a = P[t], n = a.normal; if (n.x * wx + n.y * wy + n.z * wz + a.constant < -(o.rr * sqrt(max(0, 1 - n.y * n.y)) + 1.5 * abs(n.y))) { ok = false; break; } } if (!ok) continue; put(k.rooms[q].b, i); if (dr < LS) put(k.rooms[q].s, i); if (dr < LS && inn && o.k === fl) seen[q] = 2; }
    if (!inn && k.fl) for (let f = 0; f < Y.NF; f++) if (f !== fl) put(k.fl[f], i); }
  const vis = new Int32Array(nB), dist = new Float32Array(nB), lod = new Uint8Array(nB).fill(1), prime = [2, 2, 2, 2], T0 = performance.now;
  const TB = new Float32Array(nB * 8), TD = new Float32Array(max(1, W.doors.length) * 8), put = (q, i) => { if (q) q.put(TB, i * 8); }; for (let i = 0; i < nB; i++) { const b = B[i], r = R[i]; TB.set([b.x, b.y, b.z, b.yaw, r.row, r.rf, i, r.o], i * 8); } W.doors.forEach((d, i) => { const w = d.w / 2, r = R[d.b]; TD.set([d.x - cos(d.yaw) * w, d.y, d.z + sin(d.yaw) * w, d.yaw, r.row, r.rf & 3, d.b, r.o], i * 8); });
  const door = (V, i, batch) => { TD[i * 8 + 3] = W.doors[i].yaw + max(-1, min(1, V.doors ? V.doors[i] : 0)) * OPEN; batch.put(TD, i * 8); };
  function update(V, view) {
    const p = view.pass, L = p ? shB[p] : mainB; if (p) for (let q = 1; q < 4; q++) if (q !== p) { const O = shB[q]; for (let i = 0; i < O.length; i++) O[i].m.visible = false; } for (let i = 0; i < L.length; i++) L[i].open();
    const P = view.planes, ex = view.x, ey = view.y, ez = view.z, zoom = max(.35, min(4, view.pxPerRad / 1067)), D0 = p ? 1e9 : (phone ? 16 : 45) * view.lod * (view.map ? 0 : zoom), cb = V.cutB >= 0 && V.cutT > 0 && V.mode === 'tv' ? V.cutB : -1; let n = 0;
    if (!p) inH = -1; if (cb >= 0) uCut.value.set((V.cutFloor || 0) * 3 + CUT, V.cutT, 0, 0);
    for (let i = 0; i < nB; i++) { const b = B[i], r = R[i], cy = b.y + r.h * .5 - .4, hh = r.h * .5 + .6; let ok = true; if (p !== 1) for (let q = 0; q < 6; q++) { const a = P[q], N = a.normal; if (N.x * b.x + N.y * cy + N.z * b.z + a.constant < -(r.r * sqrt(max(0, 1 - N.y * N.y)) + hh * abs(N.y))) { ok = false; break; } } if (!ok) continue;
      const dx = ex - b.x, dz = ez - b.z, lx = abs(b.c * dx - b.s * dz) - r.x, lz = abs(b.s * dx + b.c * dz) - r.z, dy = max(0, ey - b.y - r.h, b.y - ey), mx = max(lx, 0), mz = max(lz, 0), d = sqrt(mx * mx + mz * mz + dy * dy); let j = n++; if (!p) while (j > 0 && dist[j - 1] > d) { dist[j] = dist[j - 1]; vis[j] = vis[j - 1]; j--; } dist[j] = d; vis[j] = i; }   // ближчі — першими: далекі стіни сховаються за ними
    for (let j = 0; j < n; j++) { const i = vis[j], b = B[i], r = R[i], k = r.k, d = dist[j], ds = byB[i], cut = i === cb;
      if (p) { put(cut ? (p === 2 ? k.x2 : p === 3 ? k.x3 : k.s1) : p === 1 ? k.s1 : p === 2 ? k.s2 : k.s3, i); if (p === 2 && k.f2) { if (cut) put(k.f2[V.cutFloor || 0], i); else if (i === inH) put(k.f2[inF], i); } if (p === 2 && phone && i === inH && k.rooms) for (let q = 0; q < k.rooms.length; q++) if (seen[q] === 2) put(k.rooms[q].c, i); for (let q = 0; q < ds.length; q++) { const e = D[dk[ds[q]]], t = p === 1 ? e.s1 : p === 2 ? e.s2 : e.s3; if (cut && V.cutT > .5 && W.doors[ds[q]].y - b.y > uCut.value.x - 1) continue; door(V, ds[q], t); } continue; }
      if (cut) { put(k.c0, i); if (k.cf) put(k.cf[V.cutFloor || 0], i); if (V.cutT > .6) put(k.cap[V.cutFloor || 0], i); for (let q = 0; q < ds.length; q++) { const e = D[dk[ds[q]]].mc; if (V.cutT > .35 && W.doors[ds[q]].y - b.y > uCut.value.x - 1) continue; door(V, ds[q], e); } continue; }
      const near = lod[i] ? d < D0 : d < D0 * 1.1; lod[i] = near ? 0 : 1; put(near ? k.L0 : k.L1, i); if (near) { if (d <= 0) put(k.pre, i); if (d < 26 * zoom) put(k.gl, i); if (d < (phone ? 5 : 9) * zoom && k.rooms) furn(V, view, i, zoom); else if (d < 34 * zoom * view.lod) put(k.f1, i); } if (!view.map) for (let q = 0; q < ds.length; q++) { const e = D[dk[ds[q]]]; door(V, ds[q], near && d < 30 * zoom ? e.m0 : e.m1); } }
    if (prime[p] > 0) { prime[p]--; for (let i = 0; i < L.length; i++) if (!L[i].k) L[i].add(0, -900, 0, 0, 0, 0, 0, 0); }   // прогрів: кожна партія хоч раз малюється, щоб нічого не створювалося під час гри
    for (let i = 0; i < L.length; i++) L[i].close();
  }
  return { name: 'houses', order: 10, group, cast, near: null, update, stats: () => ({ видно: mainB.filter(b => b.k).map(b => b.m.name + '×' + b.k).join(' '), трикутників: mainB.reduce((s, b) => s + b.k * min(b.g.drawRange.count, b.g.index.count) / 3, 0) }), dispose() { for (const b of all) b.g.dispose(); for (const g of geos) g.dispose(); for (const m of [M0, MC, C0, CC, MG, MP]) m.dispose(); slot.dispose(); dig.dispose(); } };
}
