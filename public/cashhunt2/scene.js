/* cashhunt2/scene.js — тир: стіна, рама, лампи, рейки, мішені, рушниця, талісман, дим. Лише показ і рух; хто виграв і що коли — game.js.
   Одиниця сцени ≈ 25 см. Стіна — площина z = 0, дивимось уздовж −z із (0, 5, 17); висота кадру біля стіни — рівно 10 одиниць. */
import { context, Programs, Timer, texture, store, buffer, bitmap, ok, soon, pause, mesh } from './gl.js';
import * as S from './shaders.js';
import { FIGS, CELL, GRID, drawFig } from './figs.js';

export const D = 17, HV = 10, TY = HV / 2 / D, ZP = .55, FN = 22;                // відстань камери, висота кадру, тангенс, де висять мішені, чисел на мішень (3·4 + запас)
const UNITS = { uTin: 6, uFigs: 7, uNames: 8, uSkin: 9, uRel: 10 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const FONT = '"Oswald", "Arial Narrow", "Roboto Condensed", sans-serif';
export const letters = s => typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter().segment(s)].map(x => x.segment) : [...s];
export const tidy = s => String(s).replace(/[\u0000-\u001f\u007f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\u3164\u115f\u1160]/g, ' ').replace(/\s+/g, ' ').trim() || '—';

/* розкладка: скільки рядів, щоб нік вийшов найбільшим. box — місце на стіні {x0, x1, y0, y1} */
export function arrange(n, box) {
  const W = box.x1 - box.x0, H = box.y1 - box.y0; let best = null;
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows), px = Math.min(W / cols, 3.7), py = Math.min(H / rows, 2.15); let w = px * .945, h = py * .82;
    if (w > h * 2.4) w = h * 2.4; else if (w < h * 1.6) h = w / 1.6;
    const f = Math.max(Math.min(w * .9 / (8 * .47), h * .62), Math.min(w * .9 / (5 * .47), h * .40)); if (!best || f > best.f + 1e-6) best = { f, rows, cols, px, py, w, h };
    if (W / cols > 8 && rows > 40) break;
  }
  const { rows, cols, py } = best, base = Math.floor(n / rows), extra = n - base * rows, list = []; let i = 0, acc = 0; const px = Math.max(best.w / .945, Math.min(best.px, best.w * 1.25)), cy = (box.y0 + box.y1) / 2 + (H - rows * py) * .06;
  for (let r = 0; r < rows; r++) {   // довші ряди розкидані рівномірно, коротші — по центру: шахова розкладка
    acc += extra; let c = base; if (acc >= rows) { acc -= rows; c++; } const y = cy + rows * py / 2 - r * py - py * .08;
    list.push({ y, n: c, from: i, x: (box.x0 + box.x1) / 2 - (c - 1) * px / 2, px }); i += c;
  }
  return { rows: list, cols, px, py, w: best.w, h: best.h, gap: py * .10, r: best.h * .13 };
}

const pixels = (w, h, dpr) => { let k = Math.min(dpr || 1, 2); if (w * h * k * k > 3.8e6) k = Math.sqrt(3.8e6 / (w * h)); return [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))]; };      // скільки точок у полотна на такому вікні

export class Stage {
  constructor(canvas, dir, ver) {
    [canvas.width, canvas.height] = pixels(innerWidth, innerHeight, devicePixelRatio);      // розмір — одразу: перемалювання вже живого полотна чекало б відеокарту 20–40 мс посеред старту
    this.canvas = canvas; this.dir = dir; this.ver = ver || ''; this.gl = context(canvas); this.timer = new Timer(this.gl); this.t = 0; this.n = 0; this.ready = false; this.dead = false;
    this.cam = { x: 0, y: 5, f: 1, sx: 0, sy: 0 }; this.lamps = 0; this.dim = 1; this.spot = 0; this.flash = { x: 0, y: 0, z: 0, k: 0 }; this.shake = 0; this.aim = { x: 0, y: 5, z: ZP }; this.gun = { up: 0, yaw: 0, pit: 0, vy: 0, vp: 0, kick: 0, pump: 0, mx: 0, my: 0, mz: 0 };
    this.spr = []; this.win = null; this.toy = null; this.toys = {}; this.debris = []; this.rows = []; this.hot = this.sel = -1; this.ex = 0; this.ey = 5; this.ox = this.oy = 0; this.vp = new Float32Array(16); this.mats = new Float32Array(128);
    canvas.addEventListener('webglcontextlost', this.lost = e => { e.preventDefault(); this.dead = true; if (this.onlost) this.onlost(); });
  }
  // ── завантаження частинами; кожен крок віддає сторінці кадр ──
  async load() {
    const gl = this.gl, E = globalThis.__ch2files, get = f => { const u = this.dir + f + this.ver, p = E && E.get(u); if (p) E.delete(u); return ok(p || fetch(u)).catch(() => ok(fetch(u))); }, img = f => get(f).then(r => r.blob()).then(bitmap), P = this.P = new Programs(gl, UNITS);
    const files = ['back_c', 'back_n', 'side_c', 'side_n', 'desk_c', 'desk_n', 'tin'].map(f => img(f + '.webp')), gun = get('gun.chm').then(r => r.arrayBuffer()).then(mesh); [...files, gun].forEach(p => p.catch(() => {}));
    this.pWood = P.add('wood', S.BOX_V, S.WOOD_F, S.BOX_A); this.pIron = P.add('iron', S.BOX_V, S.IRON_F, S.BOX_A); this.pPlate = P.add('plate', S.PLATE_V, S.PLATE_F, S.PLATE_A); this.pShade = P.add('shade', S.SHADE_V, S.SHADE_F, S.PLATE_A);
    this.pGun = P.add('gun', S.MODEL_V, S.GUN_F, S.MODEL_A); this.pToy = P.add('toy', S.MODEL_V, S.TOY_F, S.MODEL_A); this.pSpr = P.add('spr', S.SPR_V, S.SPR_F, S.SPR_A); gl.flush();
    this.geometry(); await soon();
    await this.figures(); await P.ready(); if (this.dead) throw new Error('WebGL втрачено');      // картинки — після шейдерів: поки драйвер їх збирає, завантаження картинки зупиняє сторінку
    const F = ['srgb', 'rgba', 'srgb', 'rgba', 'srgb', 'rgba', 'rgba']; for (let i = 0; i < 7; i++) { const im = await files[i]; if (this.dead) return; texture(gl, i, { img: im, fmt: F[i] === 'srgb' ? 'rgba' : F[i], wrap: true, mips: true, aniso: i === 4 || i === 5 ? 8 : 4 }); im.close(); await soon(); }
    try { this.gunM = this.model(await gun); } catch (e) { console.warn('[cashhunt2] без рушниці', e); }
    // перше малювання кожним шейдером драйвер готує ще 10–20 мс: робимо це тут, у темряві, а не коли вперше вистрілять чи з'явиться талісман
    if (this.gunM) for (const P of [this.pGun, this.pToy]) { gl.activeTexture(gl.TEXTURE0 + UNITS.uSkin); gl.bindTexture(gl.TEXTURE_2D, this.tFig.t); gl.useProgram(P.p); gl.enable(gl.DEPTH_TEST); gl.bindVertexArray(this.gunM.v); gl.drawElements(gl.TRIANGLES, 3, gl.UNSIGNED_SHORT, 0); await soon(); }
    gl.useProgram(this.pSpr.p); gl.enable(gl.BLEND); gl.bindVertexArray(this.vSpr); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1); gl.disable(gl.BLEND); gl.bindVertexArray(null);
    this.ready = true;
  }
  async figures() {   // трафарети фігур — малюємо самі, чотирма смугами
    const gl = this.gl, W = CELL[0] * GRID, H = CELL[1], T = this.tFig = texture(gl, UNITS.uFigs, { w: W, h: H * GRID, fmt: 'r8', mips: true, aniso: 4 }), c = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = c.getContext('2d', { willReadFrequently: true });
    for (let r = 0; r < GRID; r++) {
      x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H); for (let k = 0; k < GRID; k++) if (FIGS[r * GRID + k]) drawFig(x, r * GRID + k, k * CELL[0] + 10, 5, CELL[0] - 20, H - 10);
      x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#000'; x.fillRect(0, 0, W, H); gl.activeTexture(gl.TEXTURE0 + T.unit); gl.bindTexture(gl.TEXTURE_2D, T.t); store(gl); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r * H, W, H, gl.RED, gl.UNSIGNED_BYTE, c); await soon();
    }
    gl.activeTexture(gl.TEXTURE0 + T.unit); gl.generateMipmap(gl.TEXTURE_2D);
  }
  vao(attrs, idx) {   // attrs: [місце, буфер, скільки, тип, норм, крок, зсув, дільник]
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v);
    for (const [l, b, n, t, nm, st, of, dv] of attrs) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, t || gl.FLOAT, !!nm, st || 0, of || 0); if (dv) gl.vertexAttribDivisor(l, dv); }
    if (idx) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx); gl.bindVertexArray(null); return v;
  }
  geometry() {
    const gl = this.gl, v = [], ix = [], put = (a, b, c, d, f, s) => { v.push(a, b, c, d, f, s); return v.length / 6 - 1; }, K = 5;
    for (const f of [0, 1]) { const c = put(0, 0, 0, 0, f, 0), ring = []; for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let k = 0; k <= K; k++) { const a = (a0 + k / K) * Math.PI / 2; ring.push(put(sx, sy, Math.cos(a), Math.sin(a), f, 0)); } ring.forEach((r, i) => { const n = ring[(i + 1) % ring.length]; f ? ix.push(c, n, r) : ix.push(c, r, n); }); }
    { const a = [], m = 4 * (K + 1); for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let k = 0; k <= K; k++) { const q = (a0 + k / K) * Math.PI / 2; a.push([put(sx, sy, Math.cos(q), Math.sin(q), 2, 1), put(sx, sy, Math.cos(q), Math.sin(q), 2, -1)]); } for (let i = 0; i < m; i++) { const [p, q] = a[i], [r, s] = a[(i + 1) % m]; ix.push(p, q, r, r, q, s); } }
    for (let k = 0; k < 4; k++) { const A = [[1, 1], [-1, 1], [-1, -1], [1, -1]], p = A[k], q = A[(k + 1) % 4], a = put(p[0], 0, p[1], 0, 3, 0), b = put(q[0], 0, q[1], 0, 3, 0), c = put(p[0], 1, p[1], 0, 3, 0), d = put(q[0], 1, q[1], 0, 3, 0); ix.push(a, c, b, b, c, d); }
    this.plateN = ix.length; this.bPlate = buffer(gl, new Float32Array(v)); this.iPlate = buffer(gl, new Uint16Array(ix), 0, gl.ELEMENT_ARRAY_BUFFER);
    this.bQuad = buffer(gl, new Float32Array([-1, -1, 0, 0, 1, -1, 0, 0, -1, 1, 0, 0, 1, 1, 0, 0]));
    this.bSpr = gl.createBuffer(); this.sprD = new Float32Array(12 * 400); gl.bindBuffer(gl.ARRAY_BUFFER, this.bSpr); gl.bufferData(gl.ARRAY_BUFFER, this.sprD.byteLength, gl.DYNAMIC_DRAW);
    this.vSpr = this.vao([[0, this.bQuad, 2, 0, 0, 16, 0], [1, this.bSpr, 4, 0, 0, 48, 0, 1], [2, this.bSpr, 4, 0, 0, 48, 16, 1], [3, this.bSpr, 4, 0, 0, 48, 32, 1]]);
    this.bWin = gl.createBuffer(); this.winD = new Float32Array(16); gl.bindBuffer(gl.ARRAY_BUFFER, this.bWin); gl.bufferData(gl.ARRAY_BUFFER, 64, gl.DYNAMIC_DRAW); this.vWin = this.plateVao(this.bWin);
  }
  plateVao(b) { return this.vao([[0, this.bPlate, 4, 0, 0, 24, 0], [1, this.bPlate, 2, 0, 0, 24, 16], [2, b, 4, 0, 0, 64, 0, 1], [3, b, 4, 0, 0, 64, 16, 1], [4, b, 4, 0, 0, 64, 32, 1], [5, b, 4, 0, 0, 64, 48, 1]], this.iPlate); }
  model(m) {
    const gl = this.gl, b = buffer(gl, m.verts), i = buffer(gl, m.index, 0, gl.ELEMENT_ARRAY_BUFFER), U = gl.UNSIGNED_SHORT, B = gl.UNSIGNED_BYTE, z = m.J.step || 20, a = [[0, b, 3, U, 1, z, 0], [1, b, 2, B, 0, z, 6], [2, b, 4, gl.BYTE, 1, z, 8], [3, b, 2, U, 1, z, 12]]; if (z > 16) a.push([4, b, 1, B, 1, z, 16]);      // у талісманів вершина коротша: зносу ребер нема
    return { J: m.J, img: m.img, n: m.J.index, b, i, v: this.vao(a, i) };
  }

  // ── розмір вікна й кількість людей → де що стоїть ──
  size(w, h, dpr) {
    const [W, H] = pixels(w, h, dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    this.W = w; this.H = h; const A = this.A = w / h, V = this.V = HV * A, tall = this.tall = ss(1.35, .62, A), low = mix(1.55, 3.1, tall), side = clamp(V * .098, .16, 1.80), wide = 1 - tall, R = side + wide * (.78 + clamp((A - 1.9) * 1.6, 0, 1.1)), l = side - .48 * wide * Math.min(1, side / 1.7);
    this.x0 = l - V / 2; this.x1 = V / 2 - R; this.edge = (this.x1 - this.x0) / 2; this.desk = low;      // дошки з боків: ліва вужча, права ширша — там на прилавку стоїть талісман
    this.box = { x0: this.x0 + .06, x1: this.x1 - .06, y0: 5 - (5 - low) * (D - ZP) / (D - 1.45) + .07, y1: HV - .78 }; this.lampY = HV - .92; this.nl = clamp(Math.round(V / 3.5), 2, 6); this.build(); if (this.n) this.place();
  }
  build() {   // площини будки: кожна вершина — місце, нормаль, напрям u, uv, [вид, затінення]
    const gl = this.gl, { V, box: b, desk: dk, nl } = this, w = [[], [], []], put = (L, p, n, t, uv, k, a) => L.push(...p, ...n, ...t, ...uv, k, a);
    const quad = (L, A, B, C, E, n, t, uv, k, a) => { const q = [A, B, C, A, C, E], u = [uv[0], uv[1], uv[2], uv[0], uv[2], uv[3]], s = Array.isArray(a) ? [a[0], a[1], a[2], a[0], a[2], a[3]] : null; q.forEach((p, i) => put(L, p, n, t, u[i], k, s ? s[i] : a)); };
    const X = V / 2 + 3, y0 = -1, y1 = HV + 1, Z = 1.15, U = 1 / 8, uvw = (x, y) => [x * U, -y * U];
    quad(w[0], [-X, y0, 0], [X, y0, 0], [X, y1, 0], [-X, y1, 0], [0, 0, 1], [1, 0, 0], [uvw(-X, y0), uvw(X, y0), uvw(X, y1), uvw(-X, y1)], 0, 1);
    const i0 = this.x0, i1 = this.x1, ed = .16;
    for (const [s, x] of [[-1, i0], [1, i1]]) {   // бокові дошки: лице, торець усередину, вузька планка по краю
      const xo = x + s * 6, a = Math.min(x, xo), c = Math.max(x, xo), u = q => (q - x) * s * .125 + (s > 0 ? .52 : .03);
      quad(w[1], [a, y0, Z], [c, y0, Z], [c, y1, Z], [a, y1, Z], [0, 0, 1], [1, 0, 0], [[u(a), -y0 * U], [u(c), -y0 * U], [u(c), -y1 * U], [u(a), -y1 * U]], 1, 1);
      quad(w[1], [x, y0, Z + .1], [x, y0, 0], [x, y1, 0], [x, y1, Z + .1], [-s, 0, 0], [0, 0, -1], [[.31, -y0 * U], [.45, -y0 * U], [.45, -y1 * U], [.31, -y1 * U]], 2, [.95, .35, .35, .95]);
      const p = x, q = x + s * ed, l = Math.min(p, q), r = Math.max(p, q); quad(w[1], [l, y0, Z + .1], [r, y0, Z + .1], [r, y1, Z + .1], [l, y1, Z + .1], [0, 0, 1], [1, 0, 0], [[.315, -y0 * U], [.335, -y0 * U], [.335, -y1 * U], [.315, -y1 * U]], 2, 1);
      quad(w[1], [q, y0, Z], [q, y0, Z + .1], [q, y1, Z + .1], [q, y1, Z], [s, 0, 0], [0, 0, 1], [[.315, -y0 * U], [.32, -y0 * U], [.32, -y1 * U], [.315, -y1 * U]], 2, .5);
    }
    const yb = HV - .62, zf = 1.55;   // навіс: дошка впоперек, нижній край, планка
    quad(w[1], [-X, yb, zf], [X, yb, zf], [X, y1 + 1, zf], [-X, y1 + 1, zf], [0, 0, 1], [0, 1, 0], [[.02 - yb * U, -X * U], [.02 - yb * U, X * U], [.02 - (y1 + 1) * U, X * U], [.02 - (y1 + 1) * U, -X * U]], 2, 1);
    quad(w[1], [-X, yb, 0], [X, yb, 0], [X, yb, zf + .08], [-X, yb, zf + .08], [0, -1, 0], [1, 0, 0], [[0, .31], [X * U * 2, .31], [X * U * 2, .4], [0, .4]].map(q => [q[1], q[0]]), 2, [.3, .3, 1, 1]);
    quad(w[1], [-X, yb, zf + .08], [X, yb, zf + .08], [X, yb + .13, zf + .08], [-X, yb + .13, zf + .08], [0, 0, 1], [1, 0, 0], [[.315, 0], [.315, X * U * 2], [.33, X * U * 2], [.33, 0]], 2, 1);
    quad(w[2], [-X, dk, 1.45], [-X, dk, 14], [X, dk, 14], [X, dk, 1.45], [0, 1, 0], [0, 0, 1], [[.21, -X * .11], [.21 + 12.55 * .055, -X * .11], [.21 + 12.55 * .055, X * .11], [.21, X * .11]], 3, 1);
    quad(w[2], [-X, dk - 1.2, 1.45], [X, dk - 1.2, 1.45], [X, dk, 1.45], [-X, dk, 1.45], [0, 0, -1], [1, 0, 0], [[0, 0], [1, 0], [1, .1], [0, .1]], 3, .4);
    const all = new Float32Array(w.flat()); this.wood = w.map((q, i) => [w.slice(0, i).reduce((s, z) => s + z.length, 0) / 13, q.length / 13]);
    if (!this.bWood) { this.bWood = gl.createBuffer(); this.bIron = gl.createBuffer(); const at = z => [[0, z, 3, 0, 0, 52, 0], [1, z, 3, 0, 0, 52, 12], [2, z, 3, 0, 0, 52, 24], [3, z, 2, 0, 0, 52, 36], [4, z, 2, 0, 0, 52, 44]]; gl.bindBuffer(gl.ARRAY_BUFFER, this.bIron); this.vWood = this.vao(at(this.bWood)); this.vIron = this.vao(at(this.bIron)); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bWood); gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
    // світло: лампи під навісом, дві підсвітки з-під прилавка
    const L = this.uL = new Float32Array(S.NL * 4), C = this.uLC0 = new Float32Array(S.NL * 3), st = V / nl; this.lampX = []; const pw = 9.2 * st / 3.5;
    for (let i = 0; i < nl; i++) { const x = (i - (nl - 1) / 2) * st * .92; this.lampX.push(x); L.set([x, this.lampY - .34, 2.75, .7], i * 4); C.set([pw * 1.0, pw * .60, pw * .285], i * 3); }
    for (const [k, s] of [[6, -1], [7, 1]]) { L.set([s * V * .24, dk - .06, 3.4, 1.6], k * 4); const q = Math.min(1, V / 15) * 9; C.set([q, q * .56, q * .25], k * 3); }
    this.uLC = new Float32Array(C.length);
  }
  iron() {   // рейки під ряди й плафони з лампами
    const gl = this.gl, L = [], put = (p, n, uv, k, a) => L.push(...p, ...n, 1, 0, 0, ...uv, k, a), M = 8, R = .042 * Math.min(1, this.g.h / .53), x0 = this.box.x0 - 1.2, x1 = this.box.x1 + 1.2;
    for (const r of this.rows) for (let i = 0; i < M; i++) { const P = [i, i + 1].map(k => { const a = k / M * Math.PI * 2; return [Math.cos(a), Math.sin(a), k / M]; }), q = [[x0, 0], [x1, 0], [x1, 1], [x0, 0], [x1, 1], [x0, 1]]; for (const [x, e] of q) { const [c, s, u] = P[e]; put([x, r.y + c * R, ZP + s * R], [0, c, s], [x * .35 + r.y * 1.7, u * .06 + r.y], 0, .9); } }
    this.railN = L.length / 13;
    const lathe = (cx, cy, cz, pr, k, a, N = 20, flip = 1) => { for (let j = 0; j < pr.length - 1; j++) for (let i = 0; i < N; i++) { const V4 = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]; for (const [u, v] of V4) { const an = u / N * 6.28319, p = pr[v], a0 = pr[Math.max(0, v - 1)], b0 = pr[Math.min(pr.length - 1, v + 1)]; let nr = -(b0[1] - a0[1]), ny = b0[0] - a0[0]; const l = Math.hypot(nr, ny) || 1; nr *= flip / l; ny *= flip / l; put([cx + Math.cos(an) * p[0], cy + p[1], cz + Math.sin(an) * p[0]], [Math.cos(an) * nr, ny, Math.sin(an) * nr], [u / N + cx, p[1]], k, Array.isArray(a) ? a[v] : a); } } };
    for (const x of this.lampX) { const y = this.lampY, z = 2.05; lathe(x, y, z, [[.035, .62], [.035, .26], [.10, .24], [.12, .14], [.16, .11], [.30, .03], [.40, -.10], [.42, -.12]], 1, 1, 24, -1); lathe(x, y, z, [[.41, -.12], [.29, .02], [.15, .09], [.0, .10]], 2, [.75, .95, 1.1, 1.2], 24, 1); const g = []; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; g.push([Math.sin(a) * .115, -.06 + Math.cos(a) * .125]); } lathe(x, y, z, g, 3, 1, 14, -1); }
    this.ironN = L.length / 13; gl.bindBuffer(gl.ARRAY_BUFFER, this.bIron); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L), gl.STATIC_DRAW);
  }

  // ── мішені ──
  people(n) {   // стільки мішеней; фігури й фарби — навмання
    const gl = this.gl; this.n = n; this.d = new Float32Array(n * 16); this.m = new Float32Array(n * 10);     // m: ry, vy, ціль ry, rx, vx, rz, vz, підсвітка, ціль підсвітки, запас
    if (!this.bInst) this.bInst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bInst); gl.bufferData(gl.ARRAY_BUFFER, this.d.byteLength, gl.DYNAMIC_DRAW); if (this.vPlate) gl.deleteVertexArray(this.vPlate), gl.deleteVertexArray(this.vShade);
    this.vPlate = this.plateVao(this.bInst); this.vShade = this.vao([[0, this.bQuad, 4, 0, 0, 16, 0], [2, this.bInst, 4, 0, 0, 64, 0, 1], [3, this.bInst, 4, 0, 0, 64, 16, 1]]);
    for (let i = 0; i < n; i++) { this.d[i * 16 + 3] = 1; this.d[i * 16 + 10] = Math.random(); this.d[i * 16 + 11] = i; this.repaint(i); }
    this.hot = this.sel = -1; this.gone = -1; this.place();
  }
  repaint(i) { const o = i * 16; this.d[o + 8] = Math.floor(Math.random() * FIGS.length); this.d[o + 9] = [0, 1, 1, 2, 2, 3, 4, 4, 5][Math.floor(Math.random() * 9)]; }
  place() {
    const old = this.rows, g = this.g = arrange(this.n, this.box); this.rows = g.rows; const mid = (this.box.x0 + this.box.x1) / 2, L = Math.max((g.cols + 1) * g.px, this.edge * 2 + g.w * 1.02 + .3);      // коло ряду: мішень переходить на інший бік, лише коли вся сховалась за бічною дошкою
    this.rows.forEach((r, i) => { const o = old[i]; r.mid = mid; r.L = L; r.off = o && o.n === r.n ? o.off / o.L * L : 0; r.v = 0; r.dir = i % 2 ? -1 : 1; r.run = o && o.n === r.n ? o.run : null; if (r.run) { const k = L / o.L; r.run.vm *= k; r.run.dist *= k; } });
    this.rowOf = new Uint16Array(this.n); this.rows.forEach((r, k) => { for (let i = 0; i < r.n; i++) this.rowOf[r.from + i] = k; }); this.iron();
  }
  at(i, o) { const r = this.rows[this.rowOf[i]]; o.x = r.x + (i - r.from) * r.px; if (r.off) { const a = r.mid - r.L / 2, q = o.x + r.off - a; o.x = a + q - Math.floor(q / r.L) * r.L; } o.y = r.y; o.z = ZP; return o; }
  // точка екрана → мішень (або null) і місце влучання на ній
  under(px, py) {
    const q = this.ray(px, py, ZP + .05), g = this.g; if (!g || !this.n) return null; let best = null, bd = 1e9; const cy = g.gap + g.h / 2;
    for (const r of this.rows) { const dy = Math.abs(q.y - (r.y - cy)); if (dy > g.py * .5) continue; const i = clamp(Math.round((q.x - r.x) / r.px), 0, r.n - 1), dx = Math.abs(q.x - r.x - i * r.px); if (dx < r.px * .5 && dy + dx < bd) { bd = dy + dx; best = { i: r.from + i, u: clamp(q.x - r.x - i * r.px, -g.w * .42, g.w * .42), v: clamp(q.y - (r.y - cy), -g.h * .36, g.h * .36) }; } }
    return best && best.i !== this.gone ? best : null;
  }
  ray(px, py, z) { const w = D / this.cam.f - z, x = px / this.W * 2 - 1, y = 1 - py / this.H * 2; return { x: this.ex + (x + this.ox) * TY * this.A * w, y: this.ey + (y + this.oy) * TY * w, z }; }
  spotOf(x, y, z) { const w = D / this.cam.f - z; return { x: ((x - this.ex) / (TY * this.A * w) - this.ox + 1) / 2 * this.W, y: (1 - ((y - this.ey) / (TY * w) - this.oy)) / 2 * this.H, k: this.H / (2 * TY * w) }; }
  center(i) { const g = this.g, p = this.at(i, {}); p.y -= g.gap + g.h / 2; return p; }

  // ніки: атлас малюємо шматками, щоб сторінка не завмирала. cells: скільки пікселів на нік
  async names(list, live) {
    const gl = this.gl, n = list.length, g = this.g, a = clamp(g.w * S.NW / (g.h * S.NH), 1.4, 2.8), want = clamp(g.w / this.V * this.W * Math.min(devicePixelRatio || 1, 2) * (this.near || 1) * 1.15, 96, 460), lim = Math.sqrt(7.5e6 / n * a), cw = Math.round(Math.min(want, lim) / 4) * 4, h = Math.round(cw / a / 2) * 2;
    const cols = Math.max(1, Math.min(n, Math.floor(4096 / cw))), rows = Math.ceil(n / cols), W = cols * cw, H = rows * h, u = UNITS.uNames, T = { cell: [cols, rows, 1 / cols, 1 / rows] };
    const t = texture(gl, u, { w: W, h: H, fmt: 'rgba', mips: true, aniso: 4 }); T.t = t.t; const c = this.pad || (this.pad = document.createElement('canvas')); c.width = W; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
    let t0 = performance.now(), real = Date.now();
    for (let r = 0; r < rows; r++) {
      x.clearRect(0, 0, W, h); for (let k = 0; k < cols && r * cols + k < n; k++) { writeNick(x, tidy(list[r * cols + k]), k * cw, 0, cw, h); if (Date.now() - real > 3) { await soon(); real = Date.now(); if (live && !live()) { gl.deleteTexture(T.t); return null; } } }
      gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, T.t); store(gl, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r * h, W, h, gl.RGBA, gl.UNSIGNED_BYTE, c); if (this.tNames) gl.bindTexture(gl.TEXTURE_2D, this.tNames.t);
    }
    if (live && !live()) { gl.deleteTexture(T.t); return null; }
    gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, T.t); gl.generateMipmap(gl.TEXTURE_2D); if (this.tNames) gl.deleteTexture(this.tNames.t); this.tNames = T; return T;
  }
  big(name) {   // нік переможця — окрема велика картинка
    const gl = this.gl, g = this.g, a = g.w * S.NW / (g.h * S.NH), w = 1024, h = Math.round(w / a / 2) * 2, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); writeNick(x, tidy(name), 0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0 + UNITS.uNames); const t = texture(gl, UNITS.uNames, { w, h, mips: true, aniso: 8 }); store(gl, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
    if (this.tWin) gl.deleteTexture(this.tWin.t); this.tWin = t; if (this.tNames) gl.bindTexture(gl.TEXTURE_2D, this.tNames.t);
  }

  // ── талісмани ──
  async toyLoad(kind, cfg) {
    if (this.toys[kind]) return this.toys[kind];
    const m = mesh(await (await ok(fetch(this.dir + 'toy_' + kind + '.chm' + this.ver))).arrayBuffer()), im = await bitmap(m.img), im2 = await bitmap(m.img2); if (this.dead) return null; await soon();
    // шматками, щоб жоден кадр не чекав: сітка, колір, рельєф
    const gl = this.gl, tex = i => { const t = texture(gl, 15, { img: i, mips: true, aniso: 4 }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4); i.close(); return t.t; }, o = this.model(m); await soon(); if (this.dead) return null;
    o.t = tex(im); await soon(); if (this.dead) return null; o.t2 = tex(im2); o.kind = kind; Object.assign(o, cfg); return (this.toys[kind] = o);
  }
  toyBox() {   // стоїть біля бічної стінки; завбільшки такий, щоб не затуляти мішеней, а у високому вікні — ближче до нас, нижче за останній ряд
    const F = (this.toy && this.toy.m.J.foot) || [[-.4, 0], [.4, 0]], right = this.rows.reduce((m, r) => Math.max(m, r.x + (r.n - 1) * r.px + this.g.w / 2), 0), z = mix(2.35, 7.2, this.tall), q = D - z, last = this.rows[this.rows.length - 1], low = last ? 5 + (last.y - this.g.gap - this.g.h - 5) * q / (D - ZP) - this.desk : 0;
    // місце — від краю останньої мішені до краю кадру; обрис талісмана беремо з перспективою: що ближче до нас, те на екрані більше й далі від середини
    const R = this.V / 2 * q / D - .06, free = R - right * q / (D - ZP) - .05; let h = 1.2, x = 0;
    for (let i = 0; ; i++) { x = 1e9; let left = 1e9; for (const [a, b] of F) x = Math.min(x, R * (1 - h * b / q) - h * a); for (const [a, b] of F) left = Math.min(left, (x + h * a) / (1 - h * b / q)); if (i > 3) break; h = clamp(Math.max(h * free / (R - left), low), .5, mix(2.7, 1.86, this.tall)); }
    return { x, y: this.desk, z, h };
  }

  // ── рух рядів: розгін, рівний хід, гальмування рівно на своє місце. hold — їдемо, поки сервер не розклав клітинки ──
  roll(k, o) { const r = this.rows[k], ta = o.ta || .55, td = o.td || .8, m = Math.max(1, Math.round(o.v * (o.T - ta / 2 - td / 2) / r.L)), dist = m * r.L, vm = dist / (o.T - ta / 2 - td / 2); r.run = { t: -(o.wait || 0), T: o.T, ta, td, vm, dist, hold: !!o.hold }; for (let i = r.from; i < r.from + r.n; i++) this.m[i * 10 + 9] = 0; }
  release() { for (const r of this.rows) { const q = r.run; if (!q || !q.hold) continue; q.hold = false; const s1 = q.vm * Math.max(0, q.t - q.ta / 2) + q.vm * q.td / 2 + .02; q.dist = Math.max(q.dist, Math.ceil(s1 / r.L) * r.L); q.T = q.dist / q.vm + q.ta / 2 + q.td / 2; } }
  get rolling() { return this.rows.some(r => r.run); }
  move(dt) {
    for (const r of this.rows) {
      const q = r.run; r.acc = 0; if (!q) { r.v = 0; continue; } q.t += dt; const t = q.t; if (t <= 0) continue; let v, s;
      if (!q.hold && t >= q.T) { r.off = 0; r.run = null; r.v = 0; continue; }
      if (t < q.ta) { v = q.vm * t / q.ta; s = v * t / 2; r.acc = q.vm / q.ta; } else if (q.hold || t < q.T - q.td) { v = q.vm; s = q.vm * (t - q.ta / 2); } else { const u = t - (q.T - q.td); v = q.vm * (1 - u / q.td); s = q.vm * (q.T - q.td - q.ta / 2 + u - u * u / (2 * q.td)); r.acc = -q.vm / q.td; }
      r.off = r.dir * s; r.v = r.dir * v; r.acc *= r.dir;
      const a = r.mid - r.L / 2; for (let i = r.from; i < r.from + r.n; i++) { const c = Math.floor((r.x + (i - r.from) * r.px + r.off - a) / r.L), o = i * 10 + 9; if (this.m[o] !== c) { this.m[o] = c; this.repaint(i); } }      // мішень саме зайшла за бічну дошку й виходить з іншого боку — там і міняє фігуру
    }
  }
  step(dt) {
    this.t += dt; const { m, d } = this, h = dt > .02 ? 2 : 1, e = dt / h, P = this.pt || (this.pt = {}), hw = this.n ? this.g.w / 2 : 0; this.move(dt);
    for (let i = 0; i < this.n; i++) {
      const j = i * 10, o = i * 16, r = this.rows[this.rowOf[i]], sh = .058 * Math.tanh(r.acc * .02 / .058);      // розгін і гальмо відхиляють мішень на 3–4°: далі її кути зайшли б на сусідні ряди
      for (let k = 0; k < h; k++) {
        m[j + 1] += ((m[j + 2] - m[j]) * 150 - m[j + 1] * 13) * e; m[j] += m[j + 1] * e;                       // поворот навколо підвісу
        m[j + 4] += (-m[j + 3] * 95 - m[j + 4] * 2.6) * e; m[j + 3] += m[j + 4] * e;                               // гойдання вперед-назад
        m[j + 6] += (-(m[j + 5] + sh) * 120 - m[j + 6] * 5.5) * e; m[j + 5] += m[j + 6] * e;                       // уздовж рейки: від розгону й гальмування
      }
      if (m[j + 3] < -.16) { m[j + 3] = -.16; if (m[j + 4] < 0) m[j + 4] *= -.35; }                              // далі — стіна
      m[j + 7] += ((i === this.hot || i === this.sel ? 1 : 0) - m[j + 7]) * Math.min(1, dt * 18);
      this.at(i, P); d[o] = P.x; d[o + 1] = P.y; d[o + 4] = -m[j + 3] - m[j + 7] * .10;      /* у шейдері плюс — низ мішені до стіни; прицілились — низ трохи до нас, лицем до ламп */ d[o + 2] = Math.max(P.z, .08 + hw * Math.abs(Math.sin(m[j])) + Math.max(0, d[o + 4]) * (this.g.gap + this.g.h)); d[o + 5] = m[j]; d[o + 6] = m[j + 5]; d[o + 7] = m[j + 7]; const b = Math.abs(r.v) * dt / this.g.w; d[o + 15] = b > .03 ? Math.min(.5, b * 1.1) : 0; if (i === this.gone) d[o] = 1e4;
    }
    // рушниця: пружинить за цілю
    const G = this.gun, A = this.gunAt(), dx = this.aim.x - A.x, dy = this.aim.y - A.y, dz = this.aim.z - A.z, ty = Math.atan2(-dx, -dz), tp = Math.atan2(dy, Math.hypot(dx, dz));
    for (let k = 0; k < h; k++) { G.vy += ((ty - G.yaw) * 210 - G.vy * 22) * e; G.yaw += G.vy * e; G.vp += ((tp - G.pit) * 210 - G.vp * 22) * e; G.pit += G.vp * e; }
    G.kick *= Math.exp(-dt * 11);
    // димок, іскри, крихти
    for (let i = this.spr.length - 1; i >= 0; i--) { const p = this.spr[i]; p.t += dt; if (p.t >= p.life) { this.spr[i] = this.spr[this.spr.length - 1]; this.spr.pop(); continue; } if (p.t < 0) continue; const f = Math.exp(-p.drag * dt); p.vx *= f; p.vy = p.vy * f - p.g * dt; p.vz *= f; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt; if (p.k === 3 && p.z > 1.45 && p.y < this.desk + .02) { p.y = this.desk + .02; p.vy *= -.3; p.vx *= .6; p.vz *= .6; p.vr *= .5; } }
    if (this.flash.k > 0) this.flash.k = Math.max(0, this.flash.k - dt / .09); this.shake *= Math.exp(-dt * 9);
    for (let i = this.debris.length - 1; i >= 0; i--) this.debris[i].step(dt) || this.debris.splice(i, 1);
  }
  gunAt() {   // вісь стояка — при нижньому краї кадру й завжди вище за прилавок
    const y = Math.max(5 - TY * 7.55, this.desk + .5), w = (5 - y) / TY / 1.02, k = w / 7.4 * mix(1, .8, this.tall); return { x: this.aim.x * .16 * w / 7.4 + .25 * k, y: y - ((1 - this.gun.up) * 2.6 + .08 * Math.max(0, 5 - this.aim.y)) * k, z: D - w, k };
  }

  // ── кадр ──
  draw() {
    const gl = this.gl, c = this.cam, A = this.A, w = D / c.f, sh = this.shake, T = this.t; if (this.dead || !this.ready) return;
    const jx = sh * Math.sin(T * 91) * .09, jy = sh * Math.sin(T * 77 + 1) * .09; this.ex = c.x + c.sx; this.ey = c.y + c.sy; this.ox = -c.sx / (TY * A * w) + jx / 5; this.oy = -c.sy / (TY * w) + jy / 5; this.lift = clamp((c.f - 1) * 1.6, 0, 1.6);      // камера впритул — лампи вгору: вони висять ближче за мішені й затуляли б перший ряд
    const V = this.vp, n = .4, f = 40; V.fill(0); { const a = 1 / (TY * A), b = 1 / TY, q = (f + n) / (n - f), e = 2 * f * n / (n - f); V[0] = a; V[5] = b; V[8] = this.ox; V[9] = this.oy; V[10] = q; V[11] = -1; V[12] = -a * this.ex - this.ox * w; V[13] = -b * this.ey - this.oy * w; V[14] = e - q * w; V[15] = w; }
    const L = this.lamps, C = this.uLC, C0 = this.uLC0, F = this.flash; for (let i = 0; i < S.NL; i++) { const k = L * this.dim * (1 + .012 * Math.sin(T * 11 + i * 4) + .010 * Math.sin(T * 23 + i * 9)); for (let q = 0; q < 3; q++) C[i * 3 + q] = C0[i * 3 + q] * k; }
    this.timer.poll(); this.timer.begin();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(0, 0, 0, 1); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const amb = mix(.10, 1, L * this.dim), front = mix(.35, 1, L) * this.dim;
    const use = (P, fr) => { gl.useProgram(P.p); const u = P.u; gl.uniformMatrix4fv(u.uVP, false, V); if (u.uEye) gl.uniform3f(u.uEye, this.ex, this.ey, w); if (u.uL) gl.uniform4fv(u.uL, this.uL); if (u.uLC) gl.uniform3fv(u.uLC, C); if (u.uF) { gl.uniform4f(u.uF, F.x, F.y, F.z, F.k > 0 ? .5 : 0); gl.uniform3f(u.uFC, 95 * F.k, 58 * F.k, 26 * F.k); } if (u.uSpot) gl.uniform4f(u.uSpot, 0, 0, amb, fr == null ? front : fr); if (u.uRes) gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height); if (u.uT) gl.uniform1f(u.uT, T); return u; };
    // мішені
    if (this.n) {
      const g = this.g, inst = (b, d) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d); }; inst(this.bInst, this.d);
      const u = use(this.pPlate); gl.uniform4f(u.uS, g.w, g.h, g.gap, g.r); gl.uniform1f(u.uTh, .05); gl.uniform1f(u.uDim, this.others == null ? 1 : this.others); gl.uniform1f(u.uWinner, 0); if (this.tNames) gl.uniform4f(u.uCell, ...this.tNames.cell); else gl.uniform4f(u.uCell, 1, 1, 0, 0);
      gl.bindVertexArray(this.vPlate); gl.drawElementsInstanced(gl.TRIANGLES, this.plateN, gl.UNSIGNED_SHORT, 0, this.n);
      if (this.win) { const W = this.win, q = this.winD; q.set([W.x, W.y, Math.max(W.z, .08 + g.w / 2 * W.s * Math.abs(Math.sin(W.ry))), W.s, W.rx, W.ry, W.rz, W.glow || 0, W.fig, W.paint, W.seed, 0, W.du, W.dv, W.dent, 0]); inst(this.bWin, q); use(this.pPlate, W.key); gl.uniform1f(u.uWinner, 1); gl.uniform1f(u.uDim, 1); if (this.tWin) { gl.activeTexture(gl.TEXTURE0 + UNITS.uNames); gl.bindTexture(gl.TEXTURE_2D, this.tWin.t); } gl.bindVertexArray(this.vWin); gl.drawElementsInstanced(gl.TRIANGLES, this.plateN, gl.UNSIGNED_SHORT, 0, 1); if (this.tNames) gl.bindTexture(gl.TEXTURE_2D, this.tNames.t); }
    }
    this.models(use);
    let u = use(this.pIron); gl.uniform1f(u.uOn, L * mix(.45, 1, this.dim)); gl.bindVertexArray(this.vIron); if (this.ironN) { gl.uniform1f(u.uLift, 0); gl.drawArrays(gl.TRIANGLES, 0, this.railN); gl.uniform1f(u.uLift, this.lift); gl.drawArrays(gl.TRIANGLES, this.railN, this.ironN - this.railN); }
    u = use(this.pWood); const b = this.box, tb = this.toy && this.toy.place; gl.uniform4f(u.uBox, this.x0, this.x1, this.desk - .3, HV - .75); gl.uniform4f(u.uBlob, tb ? tb.x : 0, tb ? tb.z : 0, tb ? tb.h * .36 : 1, tb ? .75 * Math.min(1, this.toy.pop) : 0); gl.bindVertexArray(this.vWood);
    [[1, 2, [.150, .017, .013, 1.25], [.150, .092, .055, 1]], [2, 4, [.62, .40, .27, 1.15], [0, 0, 0, 1]], [0, 0, [.070, .040, .024, 1.55], [0, 0, 0, 1]]].forEach(([k, un, ti, wo]) => { gl.uniform1i(u.uC, un); gl.uniform1i(u.uNm, un + 1); gl.uniform4f(u.uTint, ...ti); gl.uniform4f(u.uWood, ...wo); gl.drawArrays(gl.TRIANGLES, this.wood[k][0], this.wood[k][1]); });
    gl.enable(gl.BLEND); gl.depthMask(false);
    if (this.n) { gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); u = use(this.pShade); const g = this.g; gl.uniform4f(u.uS, g.w, g.h, g.gap, g.r); gl.uniform3f(u.uSun, 0, HV + .6, 3.4); gl.bindVertexArray(this.vShade); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n); }
    this.sprites(use);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null); this.timer.end(); this.frames = (this.frames || 0) + 1;
  }
  put(k, x, y, z, yaw, pit, s, back) { const M = this.mats, o = k * 16, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pit), sp = Math.sin(pit), b = back || 0; M[o] = cy * s; M[o + 1] = 0; M[o + 2] = -sy * s; M[o + 3] = 0; M[o + 4] = sy * sp * s; M[o + 5] = cp * s; M[o + 6] = cy * sp * s; M[o + 7] = 0; M[o + 8] = sy * cp * s; M[o + 9] = -sp * s; M[o + 10] = cy * cp * s; M[o + 11] = 0; M[o + 12] = x + sy * cp * b; M[o + 13] = y - sp * b; M[o + 14] = z + cy * cp * b; M[o + 15] = 1; }
  models(use) {
    const gl = this.gl, show = (P, m, set, fr) => { const u = use(P, fr), J = m.J; gl.uniform3f(u.uB0, ...J.min); gl.uniform3f(u.uB1, ...J.ext); gl.uniformMatrix4fv(u.uM, false, this.mats); set(u); gl.bindVertexArray(m.v); gl.drawElements(gl.TRIANGLES, m.cut || m.n, gl.UNSIGNED_SHORT, 0); };
    const G = this.gun; if (this.gunM && G.up > .001) {   // деталі рушниці: 0 корпус, 1 цівка (перезаряджання), 2 стояк (не хитається вгору-вниз)
      const a = this.gunAt(), J = this.gunM.J, p = G.pit + G.kick * .16, s = a.k; this.put(0, a.x, a.y, a.z, G.yaw, p, s, G.kick * .34); this.put(1, a.x, a.y, a.z, G.yaw, p, s, G.kick * .34 + G.pump * .42 * s); this.put(2, a.x, a.y, a.z, G.yaw, 0, s, 0);
      show(this.pGun, this.gunM, u => { gl.uniform1i(u.uC, 4); gl.uniform1i(u.uNm, 5); });
    }
    const draw = (t, whole) => { t.cut = whole ? t.J.cap : 0; show(this.pToy, t, u => { gl.activeTexture(gl.TEXTURE0 + UNITS.uSkin); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.activeTexture(gl.TEXTURE0 + UNITS.uRel); gl.bindTexture(gl.TEXTURE_2D, t.t2); gl.uniform3f(u.uInner, ...t.inner); }); };      // цілий — без зрізів, шматки у вибуху — зі зрізами
    if (this.toy && this.toy.pop > .01) { const t = this.toy, q = t.place = this.toyBox(), k = t.pop * q.h, br = 1 + .010 * Math.sin(this.t * 2.1); for (let i = 0; i < 8; i++) { this.put(i, q.x, q.y, q.z, t.yaw + (t.look || 0), 0, k, 0); this.mats[i * 16 + 5] *= br; } draw(t.m, 1); }
    for (const b of this.debris) { b.fill(this.mats); draw(b.m, 0); }
  }
  muzzle() {   // де кінець ствола просто зараз і куди він дивиться
    const G = this.gun, a = this.gunAt(), z = (this.gunM && this.gunM.J.muzzle) || [0, 0, -3], cy = Math.cos(G.yaw), sy = Math.sin(G.yaw), P = G.pit + G.kick * .16, cp = Math.cos(P), sp = Math.sin(P), k = a.k, b = G.kick * .34, y1 = cp * z[1] - sp * z[2], z1 = sp * z[1] + cp * z[2];
    return { x: a.x + k * (cy * z[0] + sy * z1) + sy * cp * b, y: a.y + k * y1 - sp * b, z: a.z + k * (cy * z1 - sy * z[0]) + cy * cp * b, dx: -sy * cp, dy: sp, dz: -cy * cp };
  }
  // влучили в талісмана: кожна частина летить дугою на своє місце на прилавку (місце вибираємо в кадрі, звідти рахуємо швидкість), відскакує й тане
  burst(toy, c) {
    const J = toy.m.J, q = toy.place, S1 = q.h, desk = this.desk, cy = Math.cos(toy.yaw), sy = Math.sin(toy.yaw), G = 13, far = D - (5 - desk) / TY, lim = (z, r) => this.V / 2 * (D - z) / D - r * 1.15 - .1;      // far — де прилавок виходить за нижній край кадру;  lim — край кадру на цій відстані
    const rnd = (a, b) => a + Math.random() * (b - a), parts = J.parts.map(p => {
      const [x, y, z] = p.c, r = p.r * S1, w = [q.x + S1 * (cy * x + sy * z), q.y + S1 * y, q.z + S1 * (cy * z - sy * x)], vy = rnd(2.6, 5.4) * Math.sqrt(S1 / 1.6), t = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(0, w[1] - desk - r * .5))) / G;
      const z1 = Math.min(q.z + rnd(-.1, 2.1) * (1 - p.r * 1.3), Math.max(q.z, far - r - .5)), l = lim(z1, r), x1 = clamp(w[0] - rnd(.05 + p.r * .7, 1) * Math.min(4.6, this.V * .30), -l * .7, l);      /* великі шматки — далі від краю кадру й не надто близько до нас */ return { p: w, c: p.c, r, v: [(x1 - w[0]) / t * .82, vy, (z1 - w[2]) / t * .82], a: [0, toy.yaw, 0], w: [0, 0, 0].map(() => rnd(-6.5, 6.5)) }; });
    return { m: toy.m, t: 0, step(dt) { this.t += dt; for (const p of parts) { p.v[1] -= G * dt; for (let k = 0; k < 3; k++) { p.p[k] += p.v[k] * dt; p.a[k] += p.w[k] * dt; } const l = lim(p.p[2], p.r); if (p.p[0] > l && p.v[0] > 0) p.v[0] *= -.4; const f = p.p[2] > 1.4 ? desk + p.r * .5 : -3; if (p.p[1] < f && p.p[1] > desk - 1) { p.p[1] = f; p.v[1] = Math.abs(p.v[1]) * .34; p.v[0] *= .68; p.v[2] *= .68; for (let k = 0; k < 3; k++) p.w[k] *= .55; } } return this.t < 2.5; },
      fill(M) { const k0 = S1 * Math.min(1, Math.max(.001, (2.5 - this.t) / .35)); parts.forEach((p, i) => { const o = i * 16, [ax, ay, az] = p.a, cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az), R = [cy * cz, cy * sz, -sy, sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy, cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy]; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) M[o + c * 4 + r] = R[c * 3 + r] * k0; M[o + 3] = M[o + 7] = M[o + 11] = 0; M[o + 15] = 1; for (let r = 0; r < 3; r++) M[o + 12 + r] = p.p[r] - k0 * (R[r] * p.c[0] + R[3 + r] * p.c[1] + R[6 + r] * p.c[2]); }); } };
  }
  sprites(use) {
    const gl = this.gl, D_ = this.sprD; let n = 0; const add = (x, y, z, s, r, g, b, a, k, rot, ar, seed) => { if (n >= 400) return; D_.set([x, y, z, s, r, g, b, a, k, rot, ar, seed], n * 12); n++; };
    const L = this.lamps * mix(.35, 1, this.dim); if (L > .01) for (const x of this.lampX) { const y = this.lampY - .08 + this.lift; add(x, y, 2.3, 1.25, 1, .62, .28, .50 * L, 0, 0, 1, 0); add(x, y, 2.3, .38, 1, .80, .52, .75 * L, 0, 0, 1, 0); }
    for (const p of this.spr) { if (p.t < 0) continue; const k = p.t / p.life, a = p.a * (p.k === 1 ? Math.min(1, k * 8) * (1 - k) * (1 - k) : p.k === 3 ? Math.min(1, (1 - k) * 4) : 1 - k); add(p.x, p.y, p.z, mix(p.s0, p.s1, p.k === 1 ? 1 - Math.pow(1 - k, 2.2) : k), p.r, p.gr, p.b, a, p.k, p.rot, p.ar, p.seed); }
    if (!n) return; gl.bindBuffer(gl.ARRAY_BUFFER, this.bSpr); gl.bufferSubData(gl.ARRAY_BUFFER, 0, D_, 0, n * 12); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); use(this.pSpr); gl.bindVertexArray(this.vSpr); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }

  emit(o) { if (this.spr.length < 380) this.spr.push(Object.assign({ vx: 0, vy: 0, vz: 0, g: 0, drag: 0, t: 0, life: 1, s0: .1, s1: .1, r: 1, gr: 1, b: 1, a: 1, k: 0, rot: 0, vr: 0, ar: 1, seed: Math.random() }, o)); }
  dispose() {
    if (this.gone2) return; this.gone2 = this.dead = true; const gl = this.gl; this.canvas.removeEventListener('webglcontextlost', this.lost); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); this.canvas.remove();
  }
}

// один нік на картинці w×h: в один рядок, довгий — у два; шрифт якнайбільший, задовгий ріжемо цілими знаками
const fontAt = (x, f) => { x.font = '600 ' + f.toFixed(1) + 'px ' + FONT; };
export function splitNick(s) {   // де розірвати: біля середини, краще на природній межі
  const L = letters(s), n = L.length; let k = Math.ceil(n / 2), bd = 1e9;
  for (let i = 2; i <= n - 2; i++) { const a = L[i - 1], b = L[i], sp = a === ' ' || b === ' ', nat = sp || /[_\-.]/.test(a) || (/\D/.test(a) && /\d/.test(b)) || (/[a-zа-яіїєґ]/.test(a) && /[A-ZА-ЯІЇЄҐ]/.test(b)), d = Math.abs(i - n / 2) - (sp ? n * .30 : nat ? n * .24 : 0); if (d < bd && (nat || d < 1)) { bd = d; k = i; } }
  return [L.slice(0, k).join('').trim(), L.slice(k).join('').trim()];
}
export function writeNick(x, name, ox, oy, w, h) {
  const W = w * .97, fit = (s, max) => { fontAt(x, 100); const m = x.measureText(s).width / 100 || 1; return Math.min(max, W / m); };
  let lines = [name], f = fit(name, h * .62); const n = letters(name).length, rtl = /[\u0590-\u08ff]/.test(name);
  if (n > 5 && f < h * .42 && !(rtl && !name.includes(' '))) { const two = splitNick(name), g = Math.min(fit(two[0], h * .45), fit(two[1], h * .45)); if (g > f * 1.12) { lines = two; f = g; } }
  const top = h * (lines.length > 1 ? .45 : .62), q = f < top ? Math.min(1.15, top / f) : 1; f *= q;      // довгий нік, що вперся в ширину, — літери вищі на 15 % і рівно настільки вужчі: так пишуть вивіски
  const min = h * .19, max = W * q; if (f < min) { f = min; fontAt(x, f); lines = lines.map(s => { let L = letters(s); while (L.length > 1 && x.measureText(L.join('') + '…').width > max) L.pop(); return L.length < letters(s).length ? L.join('') + '…' : s; }); }
  x.save(); x.beginPath(); x.rect(ox, oy, w, h); x.clip(); fontAt(x, f); x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = '#1b1512'; x.direction = rtl ? 'rtl' : 'ltr'; x.translate(ox + w / 2, 0); x.scale(1 / q, 1);
  const up = .72 * f, lh = f * 1.13, y0 = oy + h / 2 + up / 2 - (lines.length - 1) * lh / 2 - f * .02; lines.forEach((s, i) => x.fillText(s, 0, y0 + i * lh)); x.restore();
}
