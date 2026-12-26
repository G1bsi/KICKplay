/* ══════════════════════════════════════════════════════════════
   render/decals.js — бруд і сміття поверх будинків та землі біля них: патьоки під карнизами й підвіконнями, тріщини від кутів прорізів, кіптява, мох біля підошви, дірки від куль, листя, папірці.
     const D = await createDecals(ctx) → part { name, order, group, cast: null, update(V, view), dispose(), n }
   Аркуш — tex/decals.avif|webp (малює blender/br3_tex_decals.py), розкладка — build/decals.js. Ніде нічого не зберігається: усе розставлено за планом будинку й зерном його номера, тож у всіх гравців однаково.
   Як влаштовано: один виклик малювання (екземпляри сітки 4×4), змішування лише кольору (альфа кадру — частка сонця, її не чіпаємо), світло те саме, що в стіни; у буфер ідуть будинки поруч і лише тоді, коли їх набір змінився.
   ══════════════════════════════════════════════════════════════ */
import { mat } from './glsl.js';
import { DECALS, DEPTH } from '../build/decals.js';
import { FH, plan } from '../core/plans.js';
import { TY, SL, openings, houseSlots } from '../build/house.js';
const T3 = window.THREE, { min, max, abs, sin, cos, atan2, sqrt, floor, PI } = Math, SUN = [-.7685, .3584], CAP = 2048, FAR = [70, 26];   // далекість: велике (патьоки, мох, кіптява) і дрібне (дірки, сміття)
const VS = `
in vec3 position; in vec4 aI, aJ, aK, aL;                    // aI — точка, поворот нормалі; aJ — ширина, висота, вид (0 стіна, 1 підошва стіни, 2 земля, 3 підлога), сила; aK — вікно аркуша; aL — підлога будинку, відтінок, далекість, —
out vec3 vP, vN, vT; out vec2 vU; flat out vec4 fA;
void main() {
  float c = cos(aI.w), s = sin(aI.w), m = aJ.z; vec3 n = vec3(s, 0., c), t = vec3(c, 0., -s), P = aI.xyz + t * position.x * aJ.x; vT = t; vN = n;
  if (m < .5) { P.y += position.y * aJ.y; P += n * .005; }
  else if (m < 1.5) { P.y = hgt(P.xz + n.xz * .05) - .015 + position.y * aJ.y; P += n * (P.y < aL.x + .205 ? .036 : .005); }
  else { P += n * position.y * aJ.y; if (m < 2.5) { P.y = hgt(P.xz) + .014; vN = hgtN(P.xz); } else { P.y = aI.y + .005; vN = vec3(0., 1., 0.); } }
  vU = vec2(mix(aK.x, aK.z, position.x + .5), mix(aK.w, aK.y, position.y)); float d = distance(P, uEye); fA = vec4(aJ.w, aL.y, (aK.z - aK.x) / aJ.x, (aK.y - aK.w) / aJ.y); fA.x *= smoothstep(aL.z, aL.z * .72, distance(aI.xyz, uEye)); P += (uEye - P) * .0007; vP = P;
  gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.));
}`, FS = `
in vec3 vP, vN, vT; in vec2 vU; flat in vec4 fA; uniform sampler2D uC, uH; layout(location = 0) out vec4 o;
void main() {
  vec4 T = texture(uC, vU); float a = T.a * fA.x; if (a < .015) discard; vec3 c = srgb(T.rgb) * fA.y, Ng = normalize(vN), N = Ng;
#ifndef LITE
  if (distance(vP, uEye) < 16.) { vec2 e = 1. / vec2(textureSize(uH, 0)), g = (vec2(texture(uH, vU + vec2(e.x, 0.)).r, texture(uH, vU + vec2(0., e.y)).r) - texture(uH, vU).r) * ${DEPTH.toFixed(3)} * fA.zw / e; vec3 X = normalize(vT - Ng * dot(vT, Ng)), Y = cross(Ng, X); N = normalize(Ng - (X * g.x + Y * g.y) * sat(a * 1.6)); }
#endif
  o = outc(fog(litX(c, vP, N, Ng, .93, vec3(.04), 1.), vP)); o.a = a;
}`;
const rng = s => { let a = (s * 2654435761) >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

/* усе для одного будинку: put(група 0|1, назва, x, y, z, поворот, ширина, висота, вид, сила, {flip, flop, crop}) у світових координатах */
function dress(b, put) {
  const e = plan(b.type), t = TY[b.type], O = openings(e), r = rng(b.i + 11), R = (a, c) => a + (c - a) * r(), q = b.mir ? -1 : 1, slot = houseSlots(b.type, b.skin & 3)[SL.OUT], ml = [].concat(slot.l)[0] || 'plaster', wood = /plank/.test(ml), brick = /brick/.test(ml), hard = !wood, old = .55 + .6 * r();   // old — занедбаність будинку
  const world = (lx, lz) => { lx *= q; return [b.x + b.c * lx + b.s * lz, b.z - b.s * lx + b.c * lz]; }, burnt = hard && r() < .16;
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const L = 2 * (nz ? e.hw : e.hd), hh = nz ? e.hd : e.hw, tx = nz, tz = -nx, ox = nx * hh - tx * L / 2, oz = nz * hh - tz * L / 2, W0 = world(ox, oz), W1 = world(ox + tx, oz + tz), Wn = world(ox + nx, oz + nz), dx = W1[0] - W0[0], dz = W1[1] - W0[1], wx = Wn[0] - W0[0], wz = Wn[1] - W0[1], yaw = atan2(wx, wz), sun = wx * SUN[0] + wz * SUN[1], rev = dx * wz - dz * wx < 0 ? 1 : 0;   // rev — у дзеркального будинку «праворуч» стає «ліворуч»
    const E = O.filter(o => o.out && o.nx === nx && o.nz === nz).map(o => ({ p: (o.x - ox) * tx + (o.z - oz) * tz, h: o.h, a: o.y + o.c, d: o.y + o.d, w: o.type === 'W', y: o.y })), hit = (p, y0, y1, w) => E.some(h => abs(p - h.p) < h.h + w && y1 > h.a - .12 && y0 < h.d + .1);
    const wall = (g, nm, p, y, w, h, k, x = {}) => put(g, nm, W0[0] + dx * p, b.y + y, W0[1] + dz * p, yaw, w, h, x.mode || 0, k, { ...x, flip: !!x.flip !== !!rev }), top = t.par ? e.top + t.par - .37 : e.top - .01, eave = nz || t.par, cl = .16;
    // патьоки з-під карниза: де вікно — коротші
    if (eave) for (let p = R(.5, 1.6); p < L - .5; p += R(.9, 3.2) / old) { const w = R(.75, 1.5); let h = R(1., 2.) * (t.par ? 1.15 : 1); for (const o of E) if (abs(p - o.p) < o.h + w * .42 && o.d < top) h = min(h, top - o.d - .06); if (h > .45 && p - w / 2 > cl && p + w / 2 < L - cl) wall(0, 'streak_l', p, top - h, w, h, R(.45, .95) * (wood ? .62 : .85), { flip: r() < .5 }); }
    for (const o of E) {
      if (o.w && r() < .8) { const w = min(2 * o.h / .69, 3), h = min(R(.75, 1.15), o.a - .02 - (o.y ? o.y - .7 : .02)); if (w < 2.4) wall(0, 'streak_s', o.p, o.a - .035 - h, w, h, R(.5, .95) * (wood ? .6 : .9), { flip: r() < .5 }); }
      if (burnt && o.w && r() < .5) { const w = 2 * o.h + R(.35, .6), h = min(R(.95, 1.35), max(.8, top - o.d - .04)); wall(0, 'soot', o.p, o.d + (t.sur || t.trim ? .09 : .0), w, h, R(.75, .95), { flip: r() < .5 }); }
      if (hard && !t.shut && r() < .26 * old) { const s = r() < .5 ? 1 : -1, up = r() < .62 || !o.w, k = R(.55, .9), w = .9 * k, h = 1.35 * k, p = o.p + s * (o.h + w / 2 - .02), y = up ? o.d - .02 : o.a + .02 - h; if (p - w / 2 > cl && p + w / 2 < L - cl && y > .1 && y + h < top && !E.some(x => x !== o && abs(p - x.p) < x.h + w * .4 && y + h > x.a && y < x.d)) wall(0, 'crack_l', p, y, w, h, brick ? .75 : .95, { flip: s < 0, flop: !up }); }
    }
    if (hard && r() < .3 * old) { const p = R(.8, L - .8), y = R(.5, 1.7), k = R(.6, .95); if (!hit(p, y, y + .9 * k, .5 * k)) wall(1, 'crack_s', p, y, .9 * k, .9 * k, .9, { flip: r() < .5 }); }
    // черга з автомата навскоси по стіні
    if (r() < .22) { const n = 4 + floor(r() * 5), nm = wood ? 'hole_wood' : brick ? 'hole_brick' : 'hole_plaster', s0 = DECALS[nm + 1][4]; let p = R(.6, max(.7, L - 2.2)), y = R(.95, 1.75); const dy = R(-.05, .09); for (let i = 0; i < n; i++, p += R(.14, .42), y += dy + R(-.09, .09)) { if (p > L - .25 || y < .4 || hit(p, y - .1, y + .1, .14)) continue; const k = R(.75, 1.1) * s0; wall(1, nm + (r() < .5 ? 1 : 2), p, y - k / 2, k, k, 1, { flip: r() < .5, flop: !wood && r() < .5 }); } }
    // мох і бризки землі біля підошви, між дверима; з тіньового боку густіше
    const D = E.filter(o => !o.w && o.a < .1).sort((a, c) => a.p - c.p); let a0 = .02; for (const o of [...D, { p: L + .03, h: .05 }]) { const a1 = o.p - o.h - .02; for (let p = a0; p < a1 - .25; p += 2.4) { const w = min(2.4, a1 - p); if (r() < (sun < .1 ? .92 : .6)) wall(0, 'moss', p + w / 2, 0, w, R(.42, .72), (sun < .1 ? R(.75, 1) : R(.35, .7)), { mode: 1, flip: r() < .5, crop: w / 2.4 }); } a0 = o.p + o.h + .02; }
    // листя, що його намело під стіну, й папірці біля входу
    const gr = (nm, p, o, w, k, x = {}) => put(1, nm, W0[0] + dx * p + wx * o, b.y, W0[1] + dz * p + wz * o, yaw + (x.a || 0), w, w, 2, k, { flip: r() < .5 });
    for (let p = R(.7, 2.4); p < L - .7; p += R(1.3, 4)) if (!D.some(o => abs(o.p - p) < o.h + .5)) gr('leaves_b', p, .03, R(.95, 1.5), R(.8, 1));
    if (r() < .35) gr(r() < .55 ? 'paper' : 'leaves_a', R(.6, L - .6), R(.3, 1.6), R(.9, 1.3), .95, { a: R(-.5, .5) });
  }
  // у кімнатах: листя, занесене крізь двері, й папери на підлозі
  for (const o of O) if (!o.w && o.out && o.type !== 'W' && r() < .5) { const s = R(.75, 1.1), a = R(-.4, .4), P = world(o.x - o.nx * (s + .35), o.z - o.nz * (s + .35)), Q = world(o.x, o.z); put(1, 'leaves_a', P[0], b.y + o.y, P[1], atan2(Q[0] - P[0], Q[1] - P[1]) + a, s, s, 3, .95, { flip: r() < .5 }); }
  for (const k in e.rooms) { const N = e.rooms[k]; if (!N.length || r() > .30) continue; const n = N[floor(r() * N.length)]; if (n.st) continue; const w = R(.8, 1.15), a = R(0, 6.28), P = world(n.x, n.z); put(1, 'paper', P[0] - sin(a) * w / 2, b.y + n.y, P[1] - cos(a) * w / 2, a, w, w, 3, .95, { flip: r() < .5 }); }
}
export const looks = E => { E.mat({ vs: VS, fs: FS }); };   // шейдер наперед (early.js)
export async function createDecals(ctx) {
  const { W, phone, tex } = ctx, pick = async (n, o) => { let t = await tex.plain(n + '.avif', o); return t.userData.missing ? tex.plain(n + '.webp', o) : t; }, [C, H] = await Promise.all([pick('decals', { aniso: 8 }), pick('decals_h', { aniso: 4 })]);
  const L = [], put = (g, nm, x, y, z, yaw, w, h, mode, k, o) => { const [u0, v0, u1, v1] = DECALS[nm], uc = o.crop ? u0 + (u1 - u0) * o.crop : u1; let a = u0, c = uc, d = v0, e = v1; if (o.flip) [a, c] = [c, a]; if (o.flop) [d, e] = [e, d]; cur[g].push([x, y, z, yaw, w, h, mode, k, a, d, c, e, base, .92 + .16 * ((L.length * .618 + cur[g].length * .381) % 1), FAR[g] * (phone ? .6 : 1), 0]); }; let cur = null, base = 0;
  for (const b of W.B) { cur = [[], []]; base = b.y; dress(b, put); const e = b.e, rad = sqrt(e.hw * e.hw + e.hd * e.hd) + 2; for (let g = 0; g < 2; g++) if (cur[g].length) L.push({ b: b.i, x: b.x, y: b.y + e.top / 2, z: b.z, r: max(rad, e.top / 2 + 1.5), far: FAR[g] * (phone ? .6 : 1), d: Float32Array.from(cur[g].flat()), n: cur[g].length }); }
  const S = 4, V0 = [], I0 = []; for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) V0.push(i / S - .5, j / S, 0); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i; I0.push(a, a + 1, a + S + 2, a, a + S + 2, a + S + 1); }
  const geo = new T3.InstancedBufferGeometry(), D = new Float32Array(CAP * 16), B = new T3.InstancedInterleavedBuffer(D, 16, 1); B.setUsage(T3.DynamicDrawUsage); geo.setAttribute('position', new T3.Float32BufferAttribute(V0, 3)); geo.setIndex(I0); ['aI', 'aJ', 'aK', 'aL'].forEach((n, i) => geo.setAttribute(n, new T3.InterleavedBufferAttribute(B, 4, i * 4))); geo.instanceCount = 1;
  const M = mat({ vs: VS, fs: FS, uniforms: { uC: { value: C }, uH: { value: H } }, side: T3.DoubleSide, transparent: true, depthWrite: false, offset: -1, blending: T3.CustomBlending, extra: { blendEquation: T3.AddEquation, blendSrc: T3.SrcAlphaFactor, blendDst: T3.OneMinusSrcAlphaFactor, blendSrcAlpha: T3.ZeroFactor, blendDstAlpha: T3.OneFactor } });
  const mesh = new T3.Mesh(geo, M), group = new T3.Group(); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 55; group.add(mesh); const now = new Int16Array(L.length), was = new Int16Array(L.length); let nw = -1, total = 0; for (const l of L) total += l.n;
  return { name: 'decals', order: 55, group, cast: null, n: total,
    update(V, view) {
      if (view.pass) return; const P = view.planes, cut = V.cutT > .01 ? V.cutB : -1; let n = 0, c = 0;
      for (let i = 0; i < L.length; i++) { const l = L[i], dx = l.x - view.x, dy = l.y - view.y, dz = l.z - view.z, q = l.far + l.r; if (l.b === cut || dx * dx + dy * dy + dz * dz > q * q) continue; let ok = true; for (let k = 0; k < P.length && ok; k++) { const p = P[k], N = p.normal; if (N.x * l.x + N.y * l.y + N.z * l.z + p.constant < -l.r) ok = false; } if (ok && c + l.n <= CAP) { now[n++] = i; c += l.n; } }
      let same = n === nw; for (let i = 0; i < n && same; i++) if (now[i] !== was[i]) same = false; mesh.visible = n > 0; if (same) return;
      let o = 0; for (let i = 0; i < n; i++) { D.set(L[now[i]].d, o); o += L[now[i]].d.length; was[i] = now[i]; } nw = n; geo.instanceCount = max(1, c); B.clearUpdateRanges(); B.addUpdateRange(0, o); B.needsUpdate = true;
    },
    dispose() { geo.dispose(); M.dispose(); } };
}
