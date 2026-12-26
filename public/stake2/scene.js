/* stake2/scene.js — сцена «Крейзи» на чистому WebGL 2: колесо, поміст, завіса, пінгвін, башня, барабан, стіл із картами, білети.
   Правил гри тут немає: гра (stake2.js) міняє числа в st.* і кличе render(). Осі: x праворуч, y вгору, z до глядача.
   Білети й фішки малюються своєю камерою в пікселях екрана, тож ніколи не «пливуть» разом із наїздом на колесо. */
import * as G from './gl.js';
import * as S from './shaders.js';
import { FIELDS, SEG, TOWER, HL, FL, WR, DRUM_Y } from './rules.js';
const { sin, cos, PI, min, max, abs, hypot, round } = Math, clamp = (v, a, b) => max(a, min(b, v)), mix = (a, b, k) => a + (b - a) * k, sm = t => t * t * (3 - 2 * t);
export const WY = 4.75, DAIS = .22, FH = 1.24, TY0 = .58, DX = [-1.5, 0, 1.5], CARD = { y: 2.09 + 1.15, cur: -1.02, next: 1.02, s: 1 }, PLATE = 1.813;
const lin = hex => [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
export const xs = m => 'x' + String(round(m * 100) / 100).replace('.', ',');
// екранна крива трохи зсуває відтінок (помаранчевий у жовте, синій у блакить), тож барви полів узято з поправкою
const TON = { x2: '#12c268', tower: '#8650ff', dice: '#ff6206', cards: '#1a84ff' };
const FONT = '"Unbounded", "Manrope", sans-serif';
/* сцени: завіса, лак, килим, куди світить прожектор; box — що має влізти в кадр (x0, x1, y0, y1), площина z, нахил камери */
const SETS = {
  main:  { cur: '#7d1020', lacq: '#5e0d1a', rug: '#5c1122', aim: [0, 4.2, 0], rad: 6.6, box: [-3.75, 6.0, 1.30, 8.62], z: 0, tilt: .085, pg: { x: 4.75, y: DAIS + 1.28, z: 1.1, yaw: -.42, h: 2.75 } },
  tower: { cur: '#43217e', lacq: '#5a1026', rug: '#3b1a63', aim: [0, 4.6, 0], rad: 7.2, box: [-3.95, 5.6, .15, 10.5], z: .7, tilt: .055, pg: { x: 4.55, y: DAIS, z: 1.9, yaw: -.42, h: 2.5 } },
  dice:  { cur: '#7a2a07', lacq: '#7e1410', rug: '#5e1c0a', aim: [0, 2.4, 0], rad: 6.0, box: [-3.6, 5.8, -.35, 5.4], z: .8, tilt: .36, pg: { x: 4.7, y: DAIS, z: .5, yaw: -.5, h: 2.6 } },
  cards: { cur: '#0c5a43', lacq: '#5e0d1a', rug: '#123f36', aim: [0, 2.8, 0], rad: 6.2, box: [-4.1, 6.3, .55, 5.75], z: .3, tilt: .13, pg: { x: 5.25, y: DAIS, z: -.2, yaw: -.5, h: 2.6 } },
};
const KEY = (() => { const v = [-6, 10.5, 12.5], l = hypot(...v); return v.map(x => x / l); })();

// ── матриці 3×4 рядками ──
const M = (a, b, c, d, e, f, g, h, i, x, y, z) => [a, b, c, x, d, e, f, y, g, h, i, z];
const T = (x, y, z, s = 1, sy = s, sz = s) => [s, 0, 0, x, 0, sy, 0, y, 0, 0, sz, z];
const RZ = a => { const c = cos(a), s = sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; }, RY = a => { const c = cos(a), s = sin(a); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]; }, RX = a => { const c = cos(a), s = sin(a); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]; };
const mul = (A, B) => { const r = new Array(12); for (let i = 0; i < 3; i++) { const a = A[i * 4], b = A[i * 4 + 1], c = A[i * 4 + 2]; for (let j = 0; j < 4; j++) r[i * 4 + j] = a * B[j] + b * B[4 + j] + c * B[8 + j] + (j === 3 ? A[i * 4 + 3] : 0); } return r; };
const QM = (q, p) => { const [x, y, z, w] = q; return M(1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), ...p); };
const mul4 = (a, b) => { const r = new Float32Array(16); for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + i] * b[c * 4 + k]; r[c * 4 + i] = s; } return r; };
const inv4 = m => { const r = new Float64Array(32); for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) r[i * 8 + j] = m[j * 4 + i]; r[i * 8 + 4 + i] = 1; } for (let c = 0; c < 4; c++) { let p = c; for (let i = c + 1; i < 4; i++) if (abs(r[i * 8 + c]) > abs(r[p * 8 + c])) p = i; for (let k = 0; k < 8; k++) { const t = r[c * 8 + k]; r[c * 8 + k] = r[p * 8 + k]; r[p * 8 + k] = t; } const d = r[c * 8 + c]; for (let k = 0; k < 8; k++) r[c * 8 + k] /= d; for (let i = 0; i < 4; i++) if (i !== c) { const f = r[i * 8 + c]; for (let k = 0; k < 8; k++) r[i * 8 + k] -= f * r[c * 8 + k]; } } const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) o[j * 4 + i] = r[i * 8 + 4 + j]; return o; };

// ── пластина із заокругленими кутами: латунна рамка й трохи опукла емаль (ширина w, висота 1) ──
function slab(w, r, trim, mat) {
  const h = 1, C = [], n = 7, V = [], I = []; for (const [cx, cy, a0] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 90], [-w / 2 + r, -h / 2 + r, 180], [w / 2 - r, -h / 2 + r, 270]]) for (let i = 0; i <= n; i++) { const a = (a0 + 90 * i / n) * PI / 180; C.push([cx, cy, cos(a), sin(a)]); }
  const t = trim, P = [[0, -.075, 1, 0, 0], [0, .02, 1, 0, 0], [0, .02, 1, .25, 0], [t * .2, .036, .7, .7, 0], [t * .44, .042, .1, 1, 0], [t * .72, .042, -.1, 1, 0], [t * .92, .034, -.7, .7, 0], [t, .022, -1, .4, 0], [t, .022, .30, 1, mat], [t + .03, .032, .22, 1, mat], [t + .09, .042, .08, 1, mat], [t + .16, .045, 0, 1, mat]], m = C.length;
  for (const [d, z, a, b, k] of P) for (const [cx, cy, nx, ny] of C) { const l = hypot(a, b), R = max(0, r - d), q = d > r ? d - r : 0; V.push(cx + nx * R - Math.sign(cx) * q, cy + ny * R - Math.sign(cy) * q, z, nx * a / l, ny * a / l, b / l, k ? .92 + .08 * min(1, (d - t) / .1) : 1, k); }
  for (let j = 0; j + 1 < P.length; j++) { if (j === 1 || j === 7) continue; for (let i = 0; i < m; i++) { const a = j * m + i, b = j * m + (i + 1) % m; I.push(a, b, b + m, a, b + m, a + m); } }
  const c = V.length / 8; V.push(0, 0, .045, 0, 0, 1, 1, mat); for (let i = 0; i < m; i++) I.push(c, (P.length - 1) * m + i, (P.length - 1) * m + (i + 1) % m); return [new Float32Array(V), new Uint32Array(I)];
}

// ══ малюнки: значки полів і написи ══
function rrect(x, a, b, w, h, r) { x.beginPath(); x.roundRect ? x.roundRect(a, b, w, h, r) : x.rect(a, b, w, h); }
export function icon(x, k, s) {                              // білий значок поля з центром у (0, 0), завбільшки s
  const cut = 'rgba(0,0,0,1)'; x.fillStyle = '#fff'; x.lineJoin = 'round';
  if (k === 'x2') { let f = s * .8; x.font = '800 ' + f + 'px ' + FONT; const w = x.measureText('x2').width; if (w > s * .94) x.font = '800 ' + f * s * .94 / w + 'px ' + FONT; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('x2', 0, s * .03); return; }
  const hole = f => { x.save(); x.globalCompositeOperation = 'destination-out'; x.shadowColor = 'transparent'; x.fillStyle = cut; f(); x.restore(); }, rect = (a, b, w, h) => x.fillRect(a * s, b * s, w * s, h * s);
  if (k === 'tower') {                                         // вежа: дах, карниз, два поверхи, двері
    x.beginPath(); x.moveTo(0, -.5 * s); x.lineTo(.30 * s, -.19 * s); x.lineTo(-.30 * s, -.19 * s); x.closePath(); x.fill(); rect(-.25, -.15, .5, .06); rect(-.21, -.06, .42, .50); rect(-.29, .44, .58, .06);
    hole(() => { rect(-.13, .01, .09, .13); rect(.04, .01, .09, .13); x.beginPath(); x.arc(0, .30 * s, .075 * s, PI, 0); x.lineTo(.075 * s, .44 * s); x.lineTo(-.075 * s, .44 * s); x.fill(); }); return; }
  if (k === 'dice') { x.save(); x.rotate(-.14); rrect(x, -.38 * s, -.38 * s, .76 * s, .76 * s, .15 * s); x.fill(); hole(() => { for (const [a, b] of [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]]) { x.beginPath(); x.arc(a * s * .2, b * s * .2, s * .078, 0, 7); x.fill(); } }); x.restore(); return; }
  const card = (a, cx) => { x.save(); x.translate(cx * s, .02 * s); x.rotate(a); rrect(x, -.2 * s, -.34 * s, .40 * s, .60 * s, .06 * s); x.fill(); x.restore(); };
  x.save(); x.globalAlpha *= .72; card(-.24, -.17); x.restore(); hole(() => { x.save(); x.translate(.11 * s, .02 * s); x.rotate(.16); rrect(x, -.235 * s, -.375 * s, .47 * s, .67 * s, .08 * s); x.fill(); x.restore(); }); card(.16, .11);
  hole(() => { x.save(); x.translate(.11 * s, .0); x.rotate(.16); x.beginPath(); x.moveTo(0, -.21 * s); x.lineTo(.105 * s, -.075 * s); x.lineTo(-.105 * s, -.075 * s); x.closePath(); x.fill(); x.beginPath(); x.moveTo(0, .15 * s); x.lineTo(.105 * s, .015 * s); x.lineTo(-.105 * s, .015 * s); x.closePath(); x.fill(); x.restore(); });
}
const A = 1024, TK = { w: 512, h: 282 }, IC = { y: 570, s: 168 }, PL = { y: 742, w: 146, h: 73 };          // розкладка полотна з написами

export async function createStage({ canvas, base, ver, files }) {
  const gl = G.context(canvas), P = new G.Programs(gl, S.UNITS, { Scene: 0 }), tm = new G.Timer(gl), t0 = performance.now(), marks = [], mark = n => marks.push([n, round(performance.now() - t0)]);
  const add = (n, v, f, a) => P.add(n, v, f, a), pr = { prop: add('prop', S.PROP_V, S.PROP_F, S.ATTR), shad: add('shad', S.SHAD_V, S.SHAD_F, S.ATTR), face: add('face', S.FACE_V, S.FACE_F, ['aP']), floor: add('floor', S.FLOOR_V, S.FLOOR_F, ['aP']), curt: add('curt', S.CURT_V, S.CURT_F, ['aP']), toy: add('toy', S.TOY_V, S.TOY_F, S.TOY_A), toys: add('toys', S.TOYS_V, S.SHAD_F, S.TOY_A), spr: add('spr', S.SPR_V, S.SPR_F, S.SPR_A) };
  gl.flush(); const rdy = P.ready(); rdy.catch(() => {});
  const get = n => { const p = files && files.get(n); if (p) { files.delete(n); return p; } return fetch(base + n + '?v=' + ver); },      // відповідь, яку вже везе host.js, прочитати можна лише раз
     body = async (n, k) => (await G.ok(get(n)))[k](), img = async n => G.bitmap(await body(n, 'blob'));
  const [kb, pb, ienv, icur, ili, iwo, itk, lj] = await Promise.all([body('kit.bin', 'arrayBuffer'), body('penguin.chm', 'arrayBuffer'), img('env.webp'), img('curtain.webp'), img('light.webp'), img('wood.webp'), img('tick.webp'), body('light.json', 'json')]); mark('файли');
  const st = { gl, canvas, stats: { marks, gpu: tm }, dead: false, W: 0, H: 0, dpr: 1, name: 'main', wheel: 0, blur: 0, hit: -1, dim: 0, flap: 0, chase: 0, spinning: false, zoom: 0, pg: { dx: 0, jump: 0, sq: 0, lean: 0, reach: 0, turn: 0 },
    tk: FIELDS.map(f => ({ k: f.k, col: lin(TON[f.k]), lift: 0, dim: 0, chips: [], bet: 0, miss: false })), hover: null, floors: TOWER.map(() => ({ lit: 0, door: [0, 0, 0], shake: [0, 0, 0], what: [0, 0, 0], done: 0 })), hotDoor: -1, floorNow: -1, dice: [{ p: [-.8, 2.165, .3], q: [0, 0, 0, 1], o: [0, 0, 0, 1] }, { p: [.8, 2.165, .3], q: [0, 0, 0, 1], o: [0, 0, 0, 1] }], skin: 0, cards: [], rung: 0, pad: { l: 0, r: 0, t: 0, b: 0 }, hud: null };
  if (gl.isContextLost()) throw new Error('WebGL втрачено');
  // ── сітки ──
  await G.soon(); const K = G.kit(kb); K.put('plate', ...slab(PLATE, .115, .030, 19).map((a, i) => i ? a.map(x => x + K.nv) : a)); K.put('sign', ...slab(2, .16, .055, 19).map((a, i) => i ? a.map(x => x + K.nv) : a)); await G.soon();
  const join = (L, C) => { const r = new C(L.reduce((s, a) => s + a.length, 0)); let o = 0; for (const a of L) { r.set(a, o); o += a.length; } return r; }, vb = G.buffer(gl, join(K.V, Float32Array)), ib = join(K.I, K.nv < 65536 ? Uint16Array : Uint32Array), it = K.nv < 65536 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, isz = K.nv < 65536 ? 2 : 4; K.V = K.I = null;
  const MAXI = 420, D = new Float32Array(MAXI * 20), bi = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferData(gl.ARRAY_BUFFER, D.byteLength, gl.DYNAMIC_DRAW);
  const va = gl.createVertexArray(); gl.bindVertexArray(va); gl.bindBuffer(gl.ARRAY_BUFFER, vb); for (const [i, n, o] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, o); } gl.bindBuffer(gl.ARRAY_BUFFER, bi); for (let i = 3; i < 8; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); } G.buffer(gl, ib, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null);
  const flat = d => { const v = gl.createVertexArray(); gl.bindVertexArray(v); G.buffer(gl, new Float32Array(d)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); return v; }, vq = flat([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0].map(x => x)), vc = flat([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 0, 0, .5, 1, 0, -.5, 1, 0]);
  const fd = []; for (let i = 0; i < 96; i++) for (const [r, j] of [[2.83, 0], [2.83, 1], [.82, 1], [2.83, 0], [.82, 1], [.82, 0]]) { const a = (i + j) / 96 * 2 * PI; fd.push(r * cos(a) * (r > 1 ? 1.0006 : 1), r * sin(a) * (r > 1 ? 1.0006 : 1), 0); } const vf = flat(fd);
  // сяйво й тіні
  const SMAX = 140, SD = new Float32Array(SMAX * 12), bs = gl.createBuffer(), vs = gl.createVertexArray(); gl.bindVertexArray(vs); G.buffer(gl, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, bs); gl.bufferData(gl.ARRAY_BUFFER, SD.byteLength, gl.DYNAMIC_DRAW); for (let i = 1; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null); await G.soon();
  // пінгвін
  const pm = G.mesh(pb), pj = pm.J, vt = gl.createVertexArray(); gl.bindVertexArray(vt); G.buffer(gl, pm.verts); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 16, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 16, 8); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, true, 16, 12); G.buffer(gl, pm.index, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); await G.soon();
  const [i1, i2] = await Promise.all([G.bitmap(pm.img), G.bitmap(pm.img2)]), U = S.UNITS; G.texture(gl, U.uSkin, { img: i1, mips: true, aniso: 4 }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4); await G.soon(); G.texture(gl, U.uRel, { img: i2, mips: true, aniso: 4 }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4); await G.soon();
  G.envCube(gl, U.uEnv, G.pixels(ienv), ienv.width); await G.soon(); G.texture(gl, U.uCurt, { img: icur, mips: true, aniso: 4 }); G.texture(gl, U.uLight, { img: ili }); G.texture(gl, U.uWood, { img: iwo, mips: true, aniso: 8, wrap: true }); await G.soon();
  // полотно з написами
  const tex = G.texture(gl, U.uText, { w: A, h: A, fmt: 'rgba', mips: true, aniso: 8 }), pad = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true }); }, cT = pad(TK.w, TK.h), cI = pad(IC.s * 4, IC.s), cP = pad(PL.w, PL.h); let mipDirty = false;
  const put = (c, x, y) => { gl.activeTexture(gl.TEXTURE0 + U.uText); gl.bindTexture(gl.TEXTURE_2D, tex.t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, c.getImageData(0, 0, c.canvas.width, c.canvas.height)); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); mipDirty = true; };
  function drawIcons() { const x = cI, s = IC.s; x.clearRect(0, 0, s * 4, s); FIELDS.forEach((f, i) => { const c = pad(s, s); c.translate(s / 2, s / 2); icon(c, f.k, s * .86); x.save(); x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = s * .045; x.shadowOffsetY = s * .022; x.drawImage(c.canvas, i * s, 0); x.restore(); }); put(x, 0, IC.y); }
  const signs = [...TOWER, ...HL]; function drawSigns() { signs.forEach((m, i) => { const x = cP; x.clearRect(0, 0, PL.w, PL.h); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '800 40px ' + FONT; const w = x.measureText(xs(m)).width; if (w > PL.w * .84) x.font = '800 ' + 40 * PL.w * .84 / w + 'px ' + FONT; x.fillText(xs(m), PL.w / 2, PL.h * .53); put(x, i % 7 * PL.w, PL.y + (i / 7 | 0) * PL.h); }); }
  // білет: готовий малюнок (tick.webp, blender/stake2_tick.py) і назва внизу зліва — малюються раз; угорі зліва шанс, поруч ставка (на кожен клік перемальовуємо лише цю смужку). На x2 назва — сам малюнок
  const SY = 30, SHH = 60, cS = pad(TK.w, SHH), B = [];
  function drawTicket(i, name, share, bet) {
    const W = TK.w, H = TK.h, tx = i % 2 * TK.w, ty = (i >> 1) * TK.h; let b = B[i];
    if (!b) { const x = b = B[i] = pad(W, H), big = FIELDS[i].k === 'x2'; x.drawImage(itk, i % 2 * W, (i >> 1) * H, W, H, 0, 0, W, H); x.save(); x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 8; x.shadowOffsetY = 3;
      if (!big) { x.fillStyle = '#fff'; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.font = '800 37px ' + FONT; const L = name.toUpperCase().split(/(?<=-)/); L.forEach((s, k) => x.fillText(s, 32, H - 34 - (L.length - 1 - k) * 42)); } x.restore(); put(x, tx, ty); }
    const x = cS, y = 34 - SY; x.clearRect(0, 0, W, SHH); x.drawImage(b.canvas, 0, -SY); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '800 32px ' + FONT; const bw = x.measureText(share).width; x.fillStyle = '#fff'; x.fillText(share, 32 + bw / 2, y + 28);
    if (bet) { const w = x.measureText(bet).width + 36, a = 32 + bw + 16; x.fillStyle = '#ffd25a'; rrect(x, a, y, w, 52, 26); x.fill(); x.fillStyle = '#241500'; x.fillText(bet, a + w / 2, y + 28); }
    put(x, tx, ty + SY);
  }
  // карти: шар на кожну карту на столі
  const CL = 6, tc = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + U.uCards); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tc); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 9, gl.RGBA8, 256, 512, CL); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); if (gl.kpAniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, 0x84FE, min(8, gl.kpAniso));
  function setCard(layer, im) { gl.activeTexture(gl.TEXTURE0 + U.uCards); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tc); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, 256, 512, 1, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
  // тінь і дзеркало
  const SH = 2048, ts = G.texture(gl, U.uShad, { w: SH, h: SH, fmt: 'depth', cmp: true }), fs = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fs); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, ts.t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  let mir = null; const fm = gl.createFramebuffer(), rm = gl.createRenderbuffer(); G.texture(gl, U.uMir, { w: 1, h: 1 });
  const ub = gl.createBuffer(), UB = new Float32Array(32 + 4 * (8 + 9 + 4)); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ub); gl.bufferData(gl.UNIFORM_BUFFER, UB.byteLength, gl.DYNAMIC_DRAW); lj.sh.forEach((v, i) => UB.set(v, 32 + 32 + i * 4));
  mark('дані'); await rdy; mark('шейдери'); st.stats.prog = P.all.map(p => [p.name, p.t]);

  // ══ камери ══
  const TAN = .27; let cam = null;
  // кадр: ділянка світу box вписується в вільну частину екрана (без панелей); повертає ціль, масштаб (пікселів на одиницю) і точку екрана
  function fit(name) {
    const s = SETS[name], [x0, x1, y0, y1] = s.box, p = st.pad, W = st.W - p.l - p.r, H = st.H - p.t - p.b, k = min(W / (x1 - x0), H / (y1 - y0)); let cx = (x0 + x1) / 2, sx = p.l + W / 2;
    if (W / k > x1 - x0) { const want = st.W / 2, room = (W - k * (x1 - x0)) / 2, off = clamp(want - (sx - cx * k), -room, room); sx += off; }        // є місце — вісь сцени стає посередині екрана
    return { T: [cx, (y0 + y1) / 2, s.z], k, sx, sy: p.t + H / 2, a: s.tilt };
  }
  function aim() {
    let c = fit(st.name); if (st.name === 'main' && st.zoom > 0) { const z = st.zoom, p = st.pad, H = st.H - p.t - p.b, k = min(H / 3.5, st.W / 5.4), q = { T: [0, WY + 2.15, 0], k, sx: st.W / 2, sy: p.t + H * .5, a: .03 }, kk = Math.exp(mix(Math.log(c.k), Math.log(q.k), z)); c = { T: c.T.map((v, i) => mix(v, q.T[i], z)), k: kk, sx: mix(c.sx, q.sx, z), sy: mix(c.sy, q.sy, z), a: mix(c.a, q.a, z) }; }
    const d = st.H / (2 * TAN * c.k), sa = sin(c.a), ca = cos(c.a), E = [c.T[0], c.T[1] + d * sa, c.T[2] + d * ca], n = max(.4, d * .2), f = d + 40, ax = st.W / st.H, ox = c.sx / st.W * 2 - 1, oy = 1 - c.sy / st.H * 2;
    const V = new Float32Array([1, 0, 0, 0, 0, ca, sa, 0, 0, -sa, ca, 0, -E[0], -(ca * E[1] - sa * E[2]), -(sa * E[1] + ca * E[2]), 1]), Pj = new Float32Array([1 / (TAN * ax), 0, 0, 0, 0, 1 / TAN, 0, 0, -ox, -oy, -(f + n) / (f - n), -1, 0, 0, -2 * f * n / (f - n), 0]);
    cam = { E, vp: mul4(Pj, V), d }; cam.inv = null; return cam;
  }
  const LV = (() => { const l = KEY, u = [0, 1, 0], x = [u[1] * l[2] - u[2] * l[1], u[2] * l[0] - u[0] * l[2], u[0] * l[1] - u[1] * l[0]], n = hypot(...x), X = x.map(v => v / n), Y = [l[1] * X[2] - l[2] * X[1], l[2] * X[0] - l[0] * X[2], l[0] * X[1] - l[1] * X[0]]; return { X, Y, Z: l }; })();
  function lightVP(c, r) { const { X, Y, Z } = LV, dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], zr = 16, m = new Float32Array(16); for (let i = 0; i < 3; i++) { m[i * 4] = X[i] / r; m[i * 4 + 1] = Y[i] / r; m[i * 4 + 2] = -Z[i] / zr; } m[12] = -dt(X, c) / r; m[13] = -dt(Y, c) / r; m[14] = dt(Z, c) / zr; m[15] = 1; return m; }
  const project = (p, vp = cam.vp) => { const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; return [(vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / w * .5 * st.W + st.W / 2, st.H / 2 - (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / w * .5 * st.H]; };
  st.project = p => project(p);

  // ══ список того, що малювати ══
  let ni = 0, runs = []; const ONE = [1, 1, 1, 1], NO = [0, 0, 0, 0];
  function I(part, m, tint = ONE, x = NO, cast = true) { if (ni >= MAXI) return; const r = runs[runs.length - 1]; if (r && r.part === part && r.cast === cast) r.n++; else runs.push({ part, first: ni, n: 1, cast }); const o = ni * 20; for (let i = 0; i < 12; i++) D[o + i] = m[i]; D[o + 12] = tint[0]; D[o + 13] = tint[1]; D[o + 14] = tint[2]; D[o + 15] = tint[3]; D[o + 16] = x[0]; D[o + 17] = x[1]; D[o + 18] = x[2]; D[o + 19] = x[3]; ni++; }
  let ns = 0; const glow = (x, y, z, r, c, a) => { if (ns < SMAX) SD.set([x, y, z, r, 0, 0, 0, 0, c[0], c[1], c[2], a], ns++ * 12); }, dark = (x, y, z, hw, hh, s, a) => { if (ns < SMAX) SD.set([x, y, z, 0, hw, hh, s, 1, 0, 0, 0, a], ns++ * 12); };
  const WARM = [1, .60, .23, 1], uvT = i => [i % 2 * TK.w / A, (i >> 1) * TK.h / A, TK.w / A, TK.h / A], uvS = i => [i % 7 * PL.w / A, (PL.y + (i / 7 | 0) * PL.h) / A, PL.w / A, PL.h / A];
  const FC = [0, 1, 2, 3, 4].map(i => { const c = lin(['#12c268', TON.tower, '#0aa890', TON.dice, TON.cards][i]); return [...c, 1]; }).flat(), ANG = 2 * PI / SEG;
  const bulb = (m, on, r, x, y, z) => { I('bulb', m, WARM, [mix(.16, 3.1, on), 0, 0, 0], false); if (on > .02) glow(x, y, z, r, WARM, on * .62); };
  function build(now) {
    ni = 0; ns = 0; runs = []; const t = now / 1000, n = st.name; I('dais', T(0, 0, 0));
    if (n === 'main') {
      const w = -st.wheel * PI / 180, C = T(0, WY, 0), CR = mul(C, RZ(w)), ro = cos(w), so = sin(w), run = st.spinning ? now / 70 : now / 420; I('rim', C); I('hub', C); I('star', CR); const st1 = 1 + min(st.blur, .3) * 9;
      const at = (r, a, z, s, sx = s) => { const c = cos(a), d = sin(a); return [c * s, -d * sx, 0, r * c, d * s, c * sx, 0, WY + r * d, 0, 0, s, z]; };        // a — кут проти годинникової; sx тягне вздовж обода
      for (let i = 0; i < SEG; i++) I('peg', at(WR - .06, PI / 2 - i * ANG + w, .165, 1, st1));
      const phase = Math.floor(run);
      for (let i = 0; i < SEG; i++) { const on = st.hit >= 0 ? (i === st.hit && Math.floor(now / 180) % 2 === 0 ? 1.25 : .0) : ((i + phase) % 3 + 3) % 3 === 0 ? 1 : 0, a = PI / 2 - (i + .5) * ANG + w; bulb(at(3.145, a, .055, .86, .86 * (1 + (st1 - 1) * .35)), on, .30, 3.145 * cos(a), WY + 3.145 * sin(a), .20); }
      I('halo', T(0, WY, -1.45)); for (let i = 0; i < 44; i++) { const a = (i + .5) / 44 * 2 * PI, x = 5.30 * cos(a), y = WY + 5.30 * sin(a); if (y < .3) continue; bulb(T(x, y, -1.42, 1.75), ((i - phase) % 4 + 4) % 4 === 0 ? 1 : .42, .55, x, y, -1.2); }
      I('stand', T(0, DAIS, 0)); I('brack', T(0, WY + FL.piv, .28)); I('flap', mul(T(0, WY + FL.piv, .21), RZ(st.flap)));
      I('ped', T(SETS.main.pg.x, DAIS, SETS.main.pg.z)); for (let i = 0; i < 12; i++) I('rod', mul(T(SETS.main.pg.x, DAIS, SETS.main.pg.z), RY(i * PI / 6 + .26)));
    }
    if (n === 'tower') {
      I('tbase', T(0, DAIS, 0), ONE, [0, 0, 0, 1]); const vio = lin('#6d35d6');
      st.floors.forEach((f, i) => { const y = TY0 + i * FH, l = f.lit, k = mix(f.done ? .55 : .30, 1.15, l); I('tfloor', T(0, y, 0), [vio[0] * k, vio[1] * k, vio[2] * k, 1], [mix(f.done ? .4 : 0, .9, l), l * .10, 0, 0]); });
      st.floors.forEach((f, i) => { const y = TY0 + i * FH + .06, hot = f.lit; for (let d = 0; d < 3; d++) { const h = st.hotDoor === d && st.floorNow === i ? 1 : 0, a = f.door[d], w = mix(.55, 1.5, hot) * (1 + .35 * h); I('tdoor', mul(T(DX[d] - .5 + f.shake[d] * .5, y, .75 + .045), RY(-a - abs(f.shake[d]) * .9)), [w, w * mix(1, .96, hot), w * mix(1, .85, hot), 1]);
        if (f.what[d] && a > .02) { if (f.what[d] === 1) I('arrow', T(DX[d], y + .45, .75 - .16, 1), ONE); else I('bomb', T(DX[d] - .04, y + .33, .75 - .20, 1.12)); } if (f.what[d] === 2 && a > .4) glow(DX[d] + .31, y + .77, .62, .20 + .03 * sin(t * 31), [1, .55, .16], .9); } });
      I('troof', T(0, TY0 + 6 * FH + .06, 0)); st.floors.forEach((f, i) => sign(i, -3.42, TY0 + i * FH + .56, .62, .56, f.lit, f.done));
    }
    if (n === 'dice') { const G0 = T(0, DAIS, 0); I('drum', G0); I('hoop1', G0); I('hoop2', G0); for (let i = 0; i < 14; i++) I('lug', mul(G0, RY((i + .5) * PI / 7))); I('skin', T(0, DRUM_Y + .04, 0), ONE, [st.skin, 0, 0, 0]); for (const d of st.dice) I('die', mul(QM(d.q, d.p), QM(d.o, [0, 0, 0]))); }
    if (n === 'cards') { I('table', T(0, DAIS, .3)); I('rail', T(0, 2.09 - .235, .05), ONE, [0, 0, 0, 1]); for (const c of st.cards) I('card', mul(T(c.x, 2.09 + 1.15 * c.s + (c.y || 0), .0 + (c.z || 0), c.s), mul(RZ(c.rz || 0), RY(c.ry))), ONE, [c.layer, 0, 0, 0]); HL.forEach((m, i) => { const r = st.rung; sign(6 + i, -2.5 + i * 1.25, 5.28, -.4, .52, r === i + 1 ? 1 : 0, r > i + 1); }); }
    return t;
  }
  const GOLD = lin('#e8a92e'), GRN = lin('#12a35a'), OFF = lin('#2a2233');
  function sign(i, x, y, z, s, on, done) { const c = [0, 1, 2].map(k => mix(done ? GRN[k] : OFF[k], GOLD[k], on)); I('sign', T(x, y, z, s * (1 + .10 * on)), [c[0], c[1], c[2], 2], uvS(i), false); }

  // ══ білети у пікселях екрана: hud = { x, y, w } для кожного — центр і ширина ══
  function buildHud(now) {
    if (!st.hud) return; st.tk.forEach((k, i) => { const q = st.hud[i]; if (!q) return; const s = q.w / PLATE, y = st.H - q.y + k.lift * s * .06, L = k.lift, g = k.dim; dark(q.x + 3, y - 8 - L * 5, -30, q.w / 2 - 6, s / 2 - 6, 9 + L * 4, .62); });
    st.tk.forEach((k, i) => { const q = st.hud[i]; if (!q) return; const s = q.w / PLATE * (1 + .025 * k.lift), y = st.H - q.y + k.lift * s * .06, g = k.dim, c = [0, 1, 2].map(() => mix(1 + .14 * k.lift, .16, g)); I('plate', mul(T(q.x, y, 0, s), RX(-.02 - .05 * k.lift)), [c[0], c[1], c[2], PLATE], uvT(i)); });
    st.tk.forEach((k, i) => { const q = st.hud[i]; if (!q) return; const s = q.w / PLATE, y0 = st.H - q.y + k.lift * s * .06, r = s * .165, cx = q.x + q.w / 2 - r * 1.02, cy = y0 + s / 2 - r * .92; if (k.chips.length) dark(cx + 2, cy - 5, 20, r * .7, r * .7, r * .30, .55);
      k.chips.forEach((c, j) => { const h = c.h * s * 2.2, col = k.col.map((v, z) => mix(v * .82 + .02, .05, k.dim)); I('chip', mul(T(cx + (j % 3 - 1) * r * .035 + c.jx * r * .05, cy + j * r * .137 + h, 26 + j * r * .225 + h * .5, r), mul(RX(PI / 2 - .55), RY(c.a))), [...col, 1], NO); }); });
  }
  st.ticketAt = (x, y) => { if (!st.hud) return null; for (let i = 0; i < 4; i++) { const q = st.hud[i], h = q.w / PLATE; if (abs(x - q.x) < q.w / 2 && abs(y - q.y) < h / 2) return st.tk[i]; } return null; };
  st.doorAt = (x, y) => { if (st.name !== 'tower' || st.floorNow < 0 || !cam) return -1; const y0 = TY0 + st.floorNow * FH; for (let d = 0; d < 3; d++) { const a = project([DX[d] - .56, y0 + FH - .08, .8]), b = project([DX[d] + .56, y0 + .02, .8]); if (x > a[0] - 4 && x < b[0] + 4 && y > a[1] - 2 && y < b[1] + 2) return d; } return -1; };
  st.doorPoint = d => project([DX[d], TY0 + st.floorNow * FH + .5, .8]);

  // ══ кадр ══
  function scene(vp, eye, mode, o = {}) {
    const s = SETS[st.name], z = st.name === 'main' ? st.zoom : 0; UB.set(vp, 0); UB.set(LVP, 16); let i = 32; const p = (a, b, c, d) => { UB[i++] = a; UB[i++] = b; UB[i++] = c; UB[i++] = d; };
    p(...eye, st.t || 0); p(...KEY, o.key == null ? 1 : o.key); p(1.0, .90, .76, o.hud ? 1e5 : s.rad); p(...(o.hud ? [0, 0, 0] : s.aim), o.hud ? 1 : 2.4); p(o.w || st.pw, o.h || st.ph, mode, o.hud ? 0 : 1); p(...o0.cur, ['main', 'tower', 'dice', 'cards'].indexOf(st.name)); p(...o0.lacq, o.amb == null ? .46 : o.amb); p(...o0.rug, o.hud ? 1.0 : 1.12); i += 36; const B = st.blobs; for (let k = 0; k < 4; k++) p(...(B[k] || NO));
    gl.bindBuffer(gl.UNIFORM_BUFFER, ub); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, UB);
  }
  let LVP = null, o0 = null; const colors = {}; for (const k in SETS) colors[k] = { cur: lin(SETS[k].cur), lacq: lin(SETS[k].lacq), rug: lin(SETS[k].rug) };
  function parts(list, onlyCast) { gl.bindVertexArray(va); gl.bindBuffer(gl.ARRAY_BUFFER, bi); for (const r of list) { if (onlyCast && !r.cast) continue; const q = K.parts[r.part]; for (let i = 0; i < 5; i++) gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 80, r.first * 80 + i * 16); gl.drawElementsInstanced(gl.TRIANGLES, q.count, it, q.first * isz, r.n); } }
  function toy(p) { const s = SETS[st.name].pg, g = st.pg, h = s.h, a = s.yaw - g.turn, c = cos(a) * h, d = sin(a) * h, br = sin((st.t || 0) * 1.93) * .006, u = p.u; gl.useProgram(p.p); gl.uniform3f(u.uB0, ...pj.min); gl.uniform3f(u.uB1, ...pj.ext);
    gl.uniform4fv(u.uM, [c, 0, d, s.x + g.dx, 0, h * (1 + br), 0, s.y + g.jump, -d, 0, c, s.z + (g.dz || 0)]); gl.uniform4f(u.uBend, -(g.lean + g.reach * .55) * cos(a) + sin((st.t || 0) * 1.1) * .012, (g.nod || 0), g.sq * .30 - br, 0); gl.bindVertexArray(vt); gl.drawElements(gl.TRIANGLES, pj.cap, gl.UNSIGNED_SHORT, 0); }
  function face() { const u = pr.face.u; gl.useProgram(pr.face.p); gl.uniform4f(u.uAt, 0, WY, 0, 0); gl.uniform4f(u.uTurn, st.wheel % 360 * PI / 180, st.blur, st.hit, st.dim); gl.uniform4fv(u.uFld, FC); gl.uniform4f(u.uIco, 0, IC.y / A, IC.s / A, IC.s / A); gl.bindVertexArray(vf); gl.drawArrays(gl.TRIANGLES, 0, fd.length / 3); }
  function sprites(from, n) { if (!n) return; gl.useProgram(pr.spr.p); gl.bindVertexArray(vs); gl.bindBuffer(gl.ARRAY_BUFFER, bs); for (let i = 0; i < 3; i++) gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 48, from * 48 + i * 16); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.depthMask(true); gl.disable(gl.BLEND); }
  function curtain() { gl.useProgram(pr.curt.p); gl.bindVertexArray(vc); gl.drawArrays(gl.TRIANGLES, 0, 6); }
  st.render = function (now) {
    if (st.dead || !st.W || gl.isContextLost()) return; st.t = now / 1000 % 3600; const s = SETS[st.name]; o0 = colors[st.name]; const g = s.pg; if (mipDirty) { gl.activeTexture(gl.TEXTURE0 + U.uText); gl.bindTexture(gl.TEXTURE_2D, tex.t); gl.generateMipmap(gl.TEXTURE_2D); mipDirty = false; }
    st.blobs = [[g.x + st.pg.dx, g.z, .95 / (1 + st.pg.jump * .8), st.name === 'main' ? 0 : .8 / (1 + st.pg.jump)], NO, NO, NO]; build(now); const n0 = runs.length, s0 = ns; buildHud(now); const w0 = runs.slice(0, n0), w1 = runs.slice(n0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferSubData(gl.ARRAY_BUFFER, 0, D, 0, ni * 20); gl.bindBuffer(gl.ARRAY_BUFFER, bs); gl.bufferSubData(gl.ARRAY_BUFFER, 0, SD, 0, ns * 12);
    aim(); LVP = lightVP([.6, st.name === 'tower' ? 4.7 : 4.0, .4], st.name === 'tower' ? 7.4 : 7.0); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); tm.begin();
    // тінь
    scene(cam.vp, cam.E, 0); gl.activeTexture(gl.TEXTURE0 + U.uTmp); gl.bindFramebuffer(gl.FRAMEBUFFER, fs); gl.viewport(0, 0, SH, SH); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3); gl.useProgram(pr.shad.p); parts(w0, true); toy(pr.toys); gl.disable(gl.POLYGON_OFFSET_FILL);
    // дзеркало підлоги: та сама сцена догори дриґом у маленьку картинку
    if (st.zoom < .98) { const w = max(2, st.pw >> 1), h = max(2, st.ph >> 1); if (!mir || mir.w !== w || mir.h !== h) { if (mir) gl.deleteTexture(mir.t); mir = G.texture(gl, U.uMir, { w, h, mips: true }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3); gl.bindRenderbuffer(gl.RENDERBUFFER, rm); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, fm); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mir.t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rm); }
      gl.activeTexture(gl.TEXTURE0 + U.uMir); gl.bindTexture(gl.TEXTURE_2D, null); const vp = cam.vp.slice(); for (let i = 4; i < 8; i++) vp[i] = -vp[i]; scene(vp, [cam.E[0], cam.E[1], cam.E[2]], 1, { w, h }); gl.bindFramebuffer(gl.FRAMEBUFFER, fm); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.useProgram(pr.prop.p); parts(w0); if (st.name === 'main') face(); toy(pr.toy); curtain(); sprites(0, s0); gl.bindTexture(gl.TEXTURE_2D, mir.t); gl.activeTexture(gl.TEXTURE0 + U.uMir); gl.bindTexture(gl.TEXTURE_2D, mir.t); gl.generateMipmap(gl.TEXTURE_2D); }
    // екран
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, st.pw, st.ph); gl.clearColor(.02, .004, .008, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); scene(cam.vp, cam.E, 0); gl.useProgram(pr.prop.p); parts(w0); if (st.name === 'main') face(); toy(pr.toy);
    gl.useProgram(pr.floor.p); gl.bindVertexArray(vq); gl.uniform4f(pr.floor.u.uAt, 6.55, DAIS + .001, 0, 1); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.uniform4f(pr.floor.u.uAt, 26, 0, 21.4, 0); gl.drawArrays(gl.TRIANGLES, 0, 6); curtain(); sprites(0, s0);
    if (st.hud) { const d = st.H / .5, c = [st.W / 2, st.H / 2, d], n = d * .5, f = d * 1.5, a = 2 * d / st.W, b = 2 * d / st.H, zc = -(f + n) / (f - n), zd = -2 * f * n / (f - n), vp = new Float32Array([a, 0, 0, 0, 0, b, 0, 0, 0, 0, zc, -1, -a * c[0], -b * c[1], -zc * d + zd, d]); gl.clear(gl.DEPTH_BUFFER_BIT); scene(vp, c, 0, { hud: true, key: .92, amb: .40 }); const nb = st.tk.length; sprites(s0, nb); const pl = w1.filter(r => r.part === 'plate'), ch = w1.filter(r => r.part !== 'plate'); gl.useProgram(pr.prop.p); parts(pl); sprites(s0 + nb, ns - s0 - nb); gl.useProgram(pr.prop.p); parts(ch); }
    tm.end(); tm.poll();
  };
  st.resize = (w, h, dpr) => { st.W = w; st.H = h; st.dpr = dpr; const pw = max(2, round(w * dpr)), ph = max(2, round(h * dpr)); if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; } st.pw = pw; st.ph = ph; };
  st.drawTicket = drawTicket; st.drawIcons = drawIcons; st.drawSigns = drawSigns; st.setCard = setCard; st.fence = () => G.fence(gl); st.SETS = SETS;
  st.kill = () => { st.dead = true; const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); };
  return st;
}
