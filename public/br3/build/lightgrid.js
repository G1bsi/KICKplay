/* build/lightgrid.js — світло в кімнатах. Решітки типів (W.light, запікає tools/br3_light.mjs) розкладає в одну 3D-текстуру, по блоку на кожен будинок: дзеркало й поворот до сонця
   вже враховані, тож на піксель лишається одна вибірка прапорців стін і два згладжені читання. Без THREE і DOM: той самий файл у запікачі, у тестах і на сторінці.
     const A = lightAtlas(W);      A.data → Data3DTexture RGBA8 A.w × A.h × A.d (LinearFilter, ClampToEdge, без mip);   A.table → DataTexture RGBA32F ширина A.n, висота 2 (NearestFilter)
     setLight(W, buffer) — розкладає data/light.bin у W.light (один раз, до lightAtlas); без нього скрізь рівне тьмяне світло, нічого не ламається
     шейдер: LIGHT_GLSL → lgtBox(будинок), lgtLocal(box, L, Ng, N) у метрах будинку, lightIn(box, P, Ng, N) у світі, lgtInside(box, P);   Ng — нормаль грані, N — нормаль із карти
     процесор: probe(W, i, x, y, z, nx, ny, nz, out) — те саме число для бійців, експозиції й перевірок
   Відповідь: x — небо (1 = відкрите небо на горизонталі), y — відбите сонце (1 = сонце на горизонталі). Прямого сонця тут немає: його дає карта тіней.
   Шари 0…11 (по висоті): R небо, G відбите сонце (обидва — корінь: значення = c², щоб темні кути мали дрібніші сходинки), B прапорці стін (1 −x, 2 +x, 4 −z, 8 +z, 16 підлога, 32 стеля), A 1 усередині стін.
   Шари 12…23: звідки йде світло — вектор до вікон і сонячних плям, довжина 0 (звідусіль) … 1 (з одного боку). Без нього в кімнаті всі грані однаково світлі й рельєфу не видно; рахується тут, з прорізів плану, тому не займає місця у файлі.
   Вузли стоять по два на клітинку плану (±0,3125 м від лінії стіни) і по чотири на поверх, тому жоден не потрапляє в стіну чи плиту, а прапорці не дають згладжуванню тягнути світло крізь стіну. */
import { PLAN, TYPES, plan, Q, FH } from '../core/plans.js';
export const GX = .625, GY = .75, SUN = [-.7685, .5299, .3584], SUNFULL = .5;      // крок решітки, м; напрямок на сонце; 255 у шарах сонця = 0,5
export const OFF = .30;                                                               // на скільки відступити від поверхні вздовж нормалі, м: тоді сусідня кімната не потрапляє у згладжування
/* камера бачить кімнату світлішою, ніж вона є: g — у скільки разів піднято темне, k — де підйом зникає (надворі все лишається справжнім), f — найтемніший кут */
export const LIFT = { g: 3, k: [.62, .26], f: [.060, .012] };
export const lift = (v, c) => { const q = LIFT.g * v / (1 + v * (LIFT.g - 1) / LIFT.k[c]); return Math.sqrt(q * q + LIFT.f[c] ** 2); }, unlift = (b, c) => { const q = Math.sqrt(Math.max(0, b * b - LIFT.f[c] ** 2)); return q / Math.max(.05, LIFT.g - q * (LIFT.g - 1) / LIFT.k[c]); };
export const lightDims = e => ({ nx: 2 * e.W + 2, ny: 4 * e.NF, nz: 2 * e.D + 2, ox: -(2 * e.W + 1) * GX / 2, oy: GY / 2, oz: -(2 * e.D + 1) * GX / 2 });

/* літера клітинки (сходи й отвір над ними належать сусідній кімнаті) */
const letters = name => { const e = plan(name), t = PLAN[name], { W, D, NF } = e, raw = (k, x, z) => x < 0 || z < 0 || x >= W || z >= D || k < 0 || k >= NF ? '.' : t.f[k][z][x]; return { e, t, raw, at: (k, x, z) => { const c = raw(k, x, z); if (c !== '#' && c !== '_') return c; for (const b of [-1, 1]) { const q = raw(k, x, z + b); if (q !== '#' && q !== '_' && q !== '.') return q; } return 'h'; } }; };
/* прапорці стін для кожного вузла плану (без дзеркала): стіна з прорізом на висоті вузла прапорця не має */
export function wallBits(name) {
  const { e, t, raw, at } = letters(name), g = lightDims(e), { W, D, NF } = e, out = new Uint8Array(g.nx * g.ny * g.nz), H = [.375, 1.125, 1.875, 2.625];
  const S = { N: [0, 0, 'h'], S: [0, 1, 'h'], W: [0, 0, 'v'], E: [1, 0, 'v'] }, op = new Map(); for (const o of t.o) { const s = S[o[3]]; op.set(o[0] + s[2] + (o[1] + s[0]) + ',' + (o[2] + s[1]), o[4]); }
  const shut = (k, dir, x, z, h) => { const a = dir === 'h' ? at(k, x, z - 1) : at(k, x - 1, z), b = at(k, x, z); if (a === b || (a === '~' && b !== '.') || (b === '~' && a !== '.')) return 0; const o = op.get(k + dir + x + ',' + z); return !o ? 1 : o === 'W' ? (h > .92 && h < 2.1 ? 0 : 1) : o === 'A' ? 0 : h < 2.1 ? 0 : 1; };
  const slab = (k, x, z) => k <= 0 ? 1 : k >= NF ? (x >= 0 && z >= 0 && x < W && z < D ? 1 : 0) : raw(k, x, z) !== '_' && raw(k, x, z) !== '~' && raw(k, x, z) !== '.' ? 1 : 0;
  for (let j = 0; j < g.ny; j++) { const k = j >> 2, h = H[j & 3]; for (let kz = 0; kz < g.nz; kz++) for (let i = 0; i < g.nx; i++) { const x = (i + 1 >> 1) - 1, z = (kz + 1 >> 1) - 1;
    out[(j * g.nz + kz) * g.nx + i] = shut(k, 'v', x, z, h) | shut(k, 'v', x + 1, z, h) << 1 | shut(k, 'h', x, z, h) << 2 | shut(k, 'h', x, z + 1, h) << 3 | slab(k, x, z) << 4 | slab(k + 1, x, z) << 5; } }
  return out; }

/* спільний повітряний простір: кімната + порожнеча над нею + усе, що відділене лише поруччям */
export function spaces(name) { const { e, raw, at } = letters(name), { W, D, NF } = e, par = new Map(), find = a => { while (par.has(a) && par.get(a) !== a) a = par.get(a); return a; }, join = (a, b) => { a = find(a); b = find(b); if (a !== b) par.set(a, b); };
  for (let k = 1; k < NF; k++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) if (raw(k, x, z) === '~') { join(k + '~', k - 1 + at(k - 1, x, z)); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = at(k, x + a, z + b); if (q !== '.' && q !== '~') join(k + '~', k + q); } }
  return (k, x, z) => { const c = at(k, x, z); return c === '.' ? '' : find(k + c); }; }
/* небо за нахилом погляду: біля обрію його закривають дерева й сусідні хати (та сама функція в запікачі) */
export const skyL = dy => { let t = (dy - .03) / .17; t = t < 0 ? 0 : t > 1 ? 1 : t; return .35 + .65 * t * t * (3 - 2 * t); };
/* перша коробка на промені: [відстань, вісь грані]; any — досить знати, що щось заступає */
function hit(B, p, d, max, any) { let best = max, ax = -1; for (const q of B) { if (q[6] === 5) continue; let a = 0, b = best, k = -1, ok = true; for (let i = 0; i < 3; i++) { const u = p[i] - q[i], h = q[i + 3]; if (Math.abs(d[i]) < 1e-9) { if (Math.abs(u) > h) { ok = false; break; } continue; } let s = (-h - u) / d[i], e = (h - u) / d[i]; if (s > e) { const w = s; s = e; e = w; } if (s > a) { a = s; k = i; } if (e < b) b = e; if (a > b) { ok = false; break; } } if (ok && k >= 0 && a > 1e-4 && a < best) { best = a; ax = k; if (any) return HIT; } } if (!any && d[1] < -1e-6) { const t = -p[1] / d[1]; if (t > 1e-4 && t < best) { best = t; ax = 1; } } return ax < 0 ? null : [best, ax]; }
const HIT = [0, 0], CSKY = .13, CSUN = .727;                                            // яскравість неба й сонця на горизонталі (SPEC 7)
const DIR = { near: .05, sun: .4, hole: .4, cap: .42 };                                  // підібрано за точним розрахунком: м'який радіус, вага сонячних плям і прорізів, найбільша довжина вектора

/* усе про тип, що не залежить від сонця: простори, прорізи, що заступає всередині */
const T = new Map();
function typeInfo(name) { let i = T.get(name); if (i) return i; const e = plan(name), g = lightDims(e), sp = spaces(name), n = g.nx * g.ny * g.nz, ids = [''], id = s => { let k = ids.indexOf(s); if (k < 0) k = ids.push(s) - 1; return k; }, space = new Uint8Array(n), hole = [], lo3 = [], hi3 = [];
  for (let j = 0, q = 0; j < g.ny; j++) for (let z = 0; z < g.nz; z++) for (let x = 0; x < g.nx; x++, q++) { const r = space[q] = id(sp(j >> 2, (x + 1 >> 1) - 1, (z + 1 >> 1) - 1)); lo3[r] = Math.min(lo3[r] ?? 99, j >> 2); hi3[r] = Math.max(hi3[r] ?? -1, j >> 2); }
  const node = (x, y, z) => (Math.min(g.ny - 1, Math.max(0, Math.floor(y / GY))) * g.nz + Math.min(g.nz - 1, Math.max(0, Math.floor(z / GX + g.nz / 2)))) * g.nx + Math.min(g.nx - 1, Math.max(0, Math.floor(x / GX + g.nx / 2)));
  for (const o of e.open) { const h = o.dir === 'h', lo = o.type === 'W' ? .92 : 0, hi = o.type === 'A' ? 2.6 : 2.1, y = o.y + (lo + hi) / 2; for (const s of [-1, 1]) { const qi = node(o.x - (h ? 0 : s * .32), y, o.z - (h ? s * .32 : 0)), qo = node(o.x + (h ? 0 : s * .32), y, o.z + (h ? s * .32 : 0)); if (!space[qi] || space[qi] === space[qo]) continue; hole.push({ o, h, s, lo, hi, room: space[qi], ext: !space[qo], qo, A: Q * (hi - lo) / 4, c: [o.x - (h ? 0 : s * .16), y, o.z - (h ? s * .16 : 0)], p: [[-.25, .25], [.25, .25], [-.25, .75], [.25, .75]].map(([u, v]) => [o.x + (h ? u * Q : 0), o.y + lo + (hi - lo) * v, o.z + (h ? 0 : u * Q)]) }); } }
  const tall = space.map(r => r && hi3[r] > lo3[r] ? 1 : 0), X = e.W * Q / 2 - .3, Z = e.D * Q / 2 - .3, inner = e.B.filter(q => (q[6] === 1 || q[6] === 2) && Math.abs(q[0]) - q[3] < X && Math.abs(q[2]) - q[5] < Z && (q[6] === 2 || Math.abs(q[0]) < X && Math.abs(q[2]) < Z) && q[1] < e.top - .3);   // заступати світло всередині можуть лише настил і внутрішні стіни, і лише у двоповерхових просторах
  i = { e, g, n, bits: wallBits(name), space, tall, inner, hole, node }; T.set(name, i); return i; }
const SQ = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2);
/* блок типу для сонця під кутом az до осі +z будинку: 8 байтів на вузол (4 — світло й прапорці, 4 — напрямок) */
export function solveBlock(name, data, az) {
  const I = typeInfo(name), { g, n, e } = I, u = az / (Math.PI / 4), v = u - Math.floor(u / 8) * 8, k0 = Math.floor(v) % 8, k1 = (k0 + 1) % 8, f = v - Math.floor(v), a0 = n * (1 + k0), a1 = n * (1 + k1), out = new Uint8Array(n * 8), S = new Float32Array(n), Y = new Float32Array(n);
  for (let q = 0; q < n; q++) { S[q] = data ? SQ[data[q]] : .18; Y[q] = data ? SUNFULL * (SQ[data[a0 + q]] * (1 - f) + SQ[data[a1 + q]] * f) : .06; }
  const cy = Math.sqrt(1 - SUN[1] ** 2), sun = [Math.sin(az) * cy, SUN[1], Math.cos(az) * cy], L = [], put = (r, o) => (L[r] ||= []).push(o);
  /* джерело: [0 проріз | 1 пляма, x, y, z, площа, вісь (або 2/0), надвір | знак, небо за ним, сонце за ним, видимість по вузлах, x, y, z точки для перевірки видимості] */
  for (const h of I.hole) { const sky = unlift(S[h.qo], 0), y = unlift(Y[h.qo], 1); h.vis ||= new Uint8Array(I.inner.length ? n : 0); put(h.room, [0, h.o.x, h.o.y + (h.lo + h.hi) / 2, h.o.z, h.A * 4 * DIR.hole / 12.566, h.h ? 2 : 0, h.ext ? 1 : 0, sky, y, h.vis, h.c[0], h.c[1], h.c[2], h.p]);
    if (h.ext && (h.h ? sun[2] : sun[0]) * h.s > .05) { const G = {}; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { const c = ((a + .5) / 4 - .5) * Q, p = [h.o.x + (h.h ? c : 0), h.o.y + h.lo + (h.hi - h.lo) * (b + .5) / 4, h.o.z + (h.h ? 0 : c)], d = [-sun[0], -sun[1], -sun[2]], w = hit(e.B, p, d, 60); if (!w) continue; const t = w[0] - .02, ax = w[1], x = p[0] + d[0] * t, yy = p[1] + d[1] * t, z = p[2] + d[2] * t, r = I.space[I.node(x, yy, z)]; if (!r) continue; const m = G[r + ',' + ax + ',' + Math.round([x, yy, z][ax] * 20)] ||= [r, ax, 0, 0, 0, 0]; m[2] += x; m[3] += yy; m[4] += z; m[5]++; }   // сонячна пляма на підлозі чи стіні світить сама: по одному джерелу на кожну площину
      for (const m of Object.values(G)) { const k = m[5], x = m[2] / k, yy = m[3] / k, z = m[4] / k; put(m[0], [1, x, yy, z, Math.abs(h.h ? sun[2] : sun[0]) / sun[1] * Q * (h.hi - h.lo) / 16 * k * (m[1] === 1 ? .26 : .48) * DIR.sun / 12.566, m[1], sun[m[1]] > 0 ? 1 : -1, 0, 0, new Uint8Array(I.inner.length ? n : 0), x, yy, z]); } } }
  for (let j = 0, q = 0; j < g.ny; j++) for (let z = 0; z < g.nz; z++) for (let x = 0; x < g.nx; x++, q++) { const l = I.space[q] ? L[I.space[q]] : null, o = q * 8; let kx = 0, ky = 0, kz = 0; out[o] = Math.round(255 * Math.sqrt(Math.min(1, S[q]))); out[o + 1] = Math.round(255 * Math.sqrt(Math.min(1, Y[q] / SUNFULL))); out[o + 2] = I.bits[q]; out[o + 3] = x && z && x < g.nx - 1 && z < g.nz - 1 ? 255 : 0;
    if (l) { const px = g.ox + x * GX, py = g.oy + j * GY, pz = g.oz + z * GX, us = unlift(S[q], 0), uy = unlift(Y[q], 1), gs = CSKY * (us > 1e-5 ? S[q] / us : LIFT.g), gy = CSUN * (uy > 1e-5 ? Y[q] / uy : LIFT.g), los = I.tall[q];
      for (const s of l) { if (los) { const V = s[9]; if (!V[q]) { const dx = s[10] - px, dy = s[11] - py, dz = s[12] - pz, r = Math.hypot(dx, dy, dz); V[q] = hit(I.inner, [px, py, pz], [dx / r, dy / r, dz / r], r - .12, true) ? 1 : 2; } if (V[q] === 1) continue; }
        let dx = s[1] - px, dy = s[2] - py, dz = s[3] - pz, r2 = dx * dx + dy * dy + dz * dz + DIR.near;
        if (s[0]) { const c = (s[5] === 0 ? dx : s[5] === 1 ? dy : dz) * -s[6]; if (c <= 0) continue; const w = gy * s[4] * c / (r2 * r2); kx += w * dx; ky += w * dy; kz += w * dz; continue; }
        const near = r2 < 6 ? 4 : 1; for (let i = 0; i < near; i++) { if (near > 1) { const p = s[13][i]; dx = p[0] - px; dy = p[1] - py; dz = p[2] - pz; r2 = dx * dx + dy * dy + dz * dz + DIR.near; }   // зблизька отвір — чотири точки, здалека одна
          const up = dy > 0, w = s[4] / near * Math.abs(s[5] ? dz : dx) / (r2 * r2) * (s[6] ? gs * (up ? skyL(dy / Math.sqrt(r2)) : .18) + gy * s[8] * (up ? .1 : 2) : gs * s[7] + gy * s[8]); kx += w * dx; ky += w * dy; kz += w * dz; } }
      const R = CSKY * S[q] + CSUN * Y[q], m = Math.sqrt(kx * kx + ky * ky + kz * kz) / R / DIR.cap, c = 127 / (R * Math.cbrt(1 + m * m * m)); kx *= c; ky *= c; kz *= c; }
    out[o + 4] = 128 + Math.round(kx); out[o + 5] = 128 + Math.round(ky); out[o + 6] = 128 + Math.round(kz); out[o + 7] = 255; }
  return out; }
/* data/light.bin: 'BR3L' | u32 версія | u32 відбиток планів | u32 довжина JSON | JSON {types:{назва:[nx,ny,nz,ox,oy,oz]}} | до кратного 4 | залишки передбачення.
   Число = попередні сусіди (зліва, спереду, навскіс) + залишок, крок 3 із 255: так файл стискається вдвічі краще. Кладе решітки у W.light, тож map.bin їх не містить і сервер їх не читає */
export const LSTEP = 3, med = (a, b, c) => { const p = a + b - c, lo = a < b ? a : b, hi = a < b ? b : a; return p < lo ? lo : p > hi ? hi : p; };
export function readGrid(buf) { const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.length); if (u.length < 16 || v.getUint32(0) !== 0x4252334C) return null; const n = v.getUint32(12, true), types = JSON.parse(new TextDecoder().decode(u.subarray(16, 16 + n))).types, out = {}; let o = 16 + n + 3 & ~3;
  for (const t of Object.keys(types)) { const [nx, ny, nz, ox, oy, oz] = types[t], m = nx * ny * nz, d = new Uint8Array(m * 9), r = new Uint8Array(nx * nz); for (let l = 0, w = 0; l < 9 * ny; l++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++, w++, o++) { const q = z * nx + x, a = x ? r[q - 1] : 0, b = z ? r[q - nx] : 0; r[q] = med(a, b, x && z ? r[q - nx - 1] : 0) + u[o] & 255; d[w] = Math.min(255, r[q] * LSTEP); } out[t] = { nx, ny, nz, ox, oy, oz, step: GX, stepY: GY, data: d }; }
  return { ver: v.getUint32(4, true), plans: v.getUint32(8, true), types: out }; }
export function setLight(W, buf) { const L = buf && readGrid(buf); if (!L) return false; W.light ||= {}; for (const t in L.types) { const g = lightDims(plan(t)), q = L.types[t]; if (q.nx === g.nx && q.ny === g.ny && q.nz === g.nz) W.light[t] = q; } CACHE.delete(W); return true; }

/* світло одного будинку: 8 байтів на вузол, порядок висота → z → x, осі будинку (після дзеркала) */
export function buildingLight(W, b) {
  const L = W.light[b.type], I = typeInfo(b.type), g = I.g, az = Math.atan2(SUN[0], SUN[2]) - b.yaw, o = solveBlock(b.type, L && L.data && L.data.length === I.n * 9 ? L.data : null, b.mir ? -az : az); if (!b.mir) return o; const t = new Uint8Array(o.length);
  for (let j = 0; j < g.ny * g.nz; j++) for (let x = 0; x < g.nx; x++) { const s = (j * g.nx + g.nx - 1 - x) * 8, d = (j * g.nx + x) * 8; for (let k = 0; k < 8; k++) t[d + k] = o[s + k]; const v = o[s + 2]; t[d + 2] = v & ~3 | (v & 1) << 1 | (v & 2) >> 1; t[d + 4] = 256 - Math.max(1, o[s + 4]); } return t; }

/* у скільки разів світліший тип, ніж звичайна кімната: стара дошка клуні відбиває втричі менше за шпалери, біла фарба гаража — удвічі більше */
export const FILL = { barn: 1.95, hall: 1.1, shop: .9, garage: .75, barrack: .8 };
export function lightAtlas(W, { w = 256 } = {}) {
  const d = 12, B = W.B, at = new Array(B.length), shelf = []; let h = 0;                 // три яруси по 4 шари: низькі будинки стають один над одним
  const place = (i, g) => { for (const s of shelf) { if (s.h < g.nz || s.h > g.nz + 4) continue; for (const c of s.col) if (c.w === g.nx && c.nz === g.nz && c.top + g.ny <= d) { at[i] = [c.x, s.y, c.top]; c.top += g.ny; return; } if (s.x + g.nx <= w) { s.col.push({ x: s.x, w: g.nx, nz: g.nz, top: g.ny }); at[i] = [s.x, s.y, 0]; s.x += g.nx; return; } } shelf.push({ y: h, h: g.nz, x: g.nx, col: [{ x: 0, w: g.nx, nz: g.nz, top: g.ny }] }); at[i] = [0, h, 0]; h += g.nz; };
  const dims = B.map(b => lightDims(b.e)); B.map((b, i) => i).sort((p, q) => dims[q].nz - dims[p].nz || dims[q].nx - dims[p].nx || p - q).forEach(i => place(i, dims[i])); h = Math.max(4, h + 3 & ~3);
  const data = new Uint8Array(w * h * d * 8), half = w * h * d * 4, table = new Float32Array(Math.max(1, B.length) * 8);
  B.forEach((b, i) => { const g = dims[i], [ax, ay, az] = at[i], L = buildingLight(W, b); for (let j = 0, q = 0; j < g.ny; j++) for (let z = 0; z < g.nz; z++) { let o = (((az + j) * h + ay + z) * w + ax) * 4; for (let x = 0; x < g.nx; x++, q += 8, o += 4) for (let k = 0; k < 4; k++) { data[o + k] = L[q + k]; data[half + o + k] = L[q + 4 + k]; } }
    table.set([b.x, b.y, b.z, b.c], i * 4); table.set([b.s, ax + 1024 * ay, az + (FILL[b.type] || 1) / 8, g.nx + 64 * g.nz + 4096 * g.ny], (B.length + i) * 4); });
  return { w, h, d: d * 2, data, table, n: B.length, at }; }

/* те саме на процесорі: точка й нормаль у світі → out[0] небо, out[1] відбите сонце. D — блок будинку (buildingLight), n — розміри [x, z, висота], p і N — у кроках решітки, Nd — одинична нормаль у осях будинку [x, z, y] */
const CACHE = new WeakMap();
export function probe(W, i, x, y, z, nx = 0, ny = 0, nz = 0, out = [0, 0]) {
  let C = CACHE.get(W); if (!C) CACHE.set(W, C = new Map()); const b = W.B[i], g = lightDims(b.e); let D = C.get(i); if (!D) C.set(i, D = buildingLight(W, b));
  const dx = x - b.x, dz = z - b.z, a = b.c * nx - b.s * nz, c = b.s * nx + b.c * nz; return sample(D, [g.nx, g.nz, g.ny], [(b.c * dx - b.s * dz) / GX + g.nx / 2, (b.s * dx + b.c * dz) / GX + g.nz / 2, (y - b.y) / GY], [a, c, ny], out); }
export function sample(D, n, p, Nd, out) {
  const N = [Nd[0] / GX, Nd[1] / GX, Nd[2] / GY], t = [0, 1, 2].map(k => Math.min(n[k] - 1, Math.max(0, Math.floor(p[k] + N[k] * .05)))), w = D[((t[2] * n[1] + t[1]) * n[0] + t[0]) * 8 + 2], c = [t[0] + 1 >> 1 << 1, t[1] + 1 >> 1 << 1], f = t[2] >> 2 << 2;
  const lo = [w & 1 ? c[0] - .5 : .5, w & 4 ? c[1] - .5 : .5, w & 16 ? f + .5 : .5], hi = [w & 2 ? c[0] + .5 : n[0] - .5, w & 8 ? c[1] + .5 : n[1] - .5, w & 32 ? f + 3.5 : n[2] - .5], q = [0, 1, 2].map(k => Math.min(Math.min(hi[k], n[k] - .5), Math.max(Math.max(lo[k], .5), p[k] + N[k] * OFF)) - .5), a = q.map(Math.floor), r = q.map((v, k) => v - a[k]), s = [0, 0, 0, 0, 0];
  for (let e = 0; e < 8; e++) { const u = [0, 1, 2].map(k => Math.min(n[k] - 1, a[k] + (e >> k & 1))), g = [0, 1, 2].reduce((m, k) => m * (e >> k & 1 ? r[k] : 1 - r[k]), 1), o = ((u[2] * n[1] + u[1]) * n[0] + u[0]) * 8; s[0] += g * D[o]; s[1] += g * D[o + 1]; s[2] += g * (D[o + 4] - 128); s[3] += g * (D[o + 5] - 128); s[4] += g * (D[o + 6] - 128); }
  const k = [s[2] / 127, s[4] / 127, s[3] / 127], l = Math.hypot(...k), d = .5 + .5 * (k[0] * Nd[0] + k[1] * Nd[1] + k[2] * Nd[2]) / Math.max(l, 1e-3), P = 1 + 2 * l, z = (1 - l) / (1 + l), m = z + (1 - z) * (P + 1) * Math.max(0, d) ** P; out[0] = (s[0] / 255) ** 2 * m; out[1] = SUNFULL * (s[1] / 255) ** 2 * m; return out; }

export const LIGHT_GLSL = `
uniform highp sampler3D uLgt; uniform highp sampler2D uLgtT;
struct LBox { vec3 o; vec2 cs; vec3 a; vec3 n; float g; };              // місце будинку, поворот, початок блока в текстурі, розмір блока (x, z, висота), підсилення світла (FILL)
LBox lgtBox(int b) { vec4 p = texelFetch(uLgtT, ivec2(b, 0), 0), q = texelFetch(uLgtT, ivec2(b, 1), 0); int d = int(q.w + .5), a = int(q.y + .5); return LBox(p.xyz, vec2(p.w, q.x), vec3(a & 1023, a >> 10, floor(q.z)), vec3(d & 63, d >> 6 & 63, d >> 12), fract(q.z) * 8.); }
vec3 lgtLocal(LBox b, vec3 L, vec3 Ng, vec3 N) {                       // L — метри від середини будинку, підлога 0; нормалі — в осях будинку. Відповідь: небо, сонце (звідусіль), z — у скільки разів світліша саме ця грань
  vec3 p = vec3(L.xz / ${GX} + b.n.xy * .5, L.y / ${GY}), M = Ng.xzy / vec3(${GX}, ${GX}, ${GY}), t = clamp(floor(p + M * .05), vec3(0.), b.n - 1.), S = vec3(textureSize(uLgt, 0));
  int w = int(texelFetch(uLgt, ivec3(b.a + t), 0).b * 255. + .5); vec2 c = floor((t.xy + 1.) * .5) * 2.; float f = floor(t.z * .25) * 4.;
  vec3 lo = max(vec3((w & 1) != 0 ? c.x - .5 : .5, (w & 4) != 0 ? c.y - .5 : .5, (w & 16) != 0 ? f + .5 : .5), .5), hi = min(vec3((w & 2) != 0 ? c.x + .5 : 99., (w & 8) != 0 ? c.y + .5 : 99., (w & 32) != 0 ? f + 3.5 : 99.), b.n - .5);
  vec3 q = (b.a + clamp(p + M * ${OFF.toFixed(3)}, lo, hi)) / S; vec2 s = texture(uLgt, q).rg; s *= s; s.y *= ${SUNFULL.toFixed(3)};
  vec3 k = texture(uLgt, q + vec3(0., 0., .5)).rgb * 2.00787 - 1.00787; float l = length(k), d = .5 + .5 * dot(k, N) / max(l, 1e-3), P = 1. + 2. * l, a = (1. - l) / (1. + l); return vec3(s, a + (1. - a) * (P + 1.) * pow(max(d, 1e-3), P)); }   // відбудова світла з одного напрямку: грань до вікна ясна, від вікна — темна
vec3 lgtToLocal(LBox b, vec3 P) { vec3 d = P - b.o; return vec3(b.cs.x * d.x - b.cs.y * d.z, d.y, b.cs.y * d.x + b.cs.x * d.z); }
vec3 lgtTurn(LBox b, vec3 N) { return vec3(b.cs.x * N.x - b.cs.y * N.z, N.y, b.cs.y * N.x + b.cs.x * N.z); }
vec3 lightIn(LBox b, vec3 P, vec3 Ng, vec3 N) { return lgtLocal(b, lgtToLocal(b, P), lgtTurn(b, Ng), lgtTurn(b, N)); }
float lgtInside(LBox b, vec3 P) { vec3 d = lgtToLocal(b, P); vec2 q = abs(d.xz) - (b.n.xy * ${GX / 2} - ${GX}); return (1. - smoothstep(-.14, .30, max(q.x, q.y))) * step(d.y, b.n.z * ${GY} - .1); }
`;
export { TYPES, FH, Q };
