/* default2/scene.js — барабан у WebGL2 без бібліотек: форма деталей рахується тут, матеріали й світло — у shaders.js і картах із Blender.
   На барабані 22 справжні таблички; ніки й аватарки міняються на тильному боці, тож 1000 учасників коштують стільки ж, скільки 20. */
import { context, Programs, Timer, texture, unpack, bitmap, fence, soon } from './gl.js';
import * as S from './shaders.js';
import { VIS, fit, tidy, letters } from './motion.js';

const PLATES = 22, STEP = 1.34, A = Math.PI * 2 / PLATES, R0 = STEP / 2 / Math.tan(Math.PI / PLATES), R1 = R0 + .14, W = 1.25, SLOTS = 2 * VIS + 7;
const sat = v => v < 0 ? 0 : v > 1 ? 1 : v, ss = (a, b, v) => { v = sat((v - a) / (b - a)); return v * v * (3 - 2 * v); }, mix = (a, b, k) => a + (b - a) * k;
const FONT = '600 100px Oswald, "Bahnschrift SemiCondensed", "Arial Narrow", "Segoe UI", system-ui, sans-serif', font = px => FONT.replace('100px', px + 'px');
export const LOOK = {   // один барабан · два барабани
  one: { H: 1.36, gap: .60, eye: 1.62, dist: 2.32, floor: .95, lint: .42, disc: [.235, .365, -.405, .44], top: .105, bottom: .165, big: 1.62, wide: 1.72 },
  two: { H: .94, gap: .44, eye: 1.10, dist: 2.32, floor: .36, lint: .36, disc: [.170, .228, -.255, .385], top: .058, bottom: .058, big: 1.45, wide: 1.9 },
};

// ── форми ──  вершина: x, y-додаток, z, до чого прив'язана висота (±1 — половина таблички, ±5 — балка/підлога) · нормаль · ділянка матеріалу
class Mesh {
  constructor() { this.v = []; this.i = []; }
  add(p, w, n, u) { this.v.push(p[0], p[1], p[2], w, n[0], n[1], n[2], u ? u[0] : 0, u ? u[1] : 0); return this.v.length / 9 - 1; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  upload(gl) {
    const m = { n: this.i.length, vao: gl.createVertexArray() }; gl.bindVertexArray(m.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 36, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 16); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 28);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(this.i), gl.STATIC_DRAW); gl.bindVertexArray(null); return m;
  }
}
function plate() {      // плита з заокругленими кутами й м'якою фаскою; висоту задає шейдер
  const m = new Mesh(), hx = W / 2, r = .075, c = .017, n = 6, ring = (off, z, nr) => { const out = [];
    for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) for (let i = 0; i <= n; i++) { const q = [[1, 1], [-1, 1], [-1, -1], [1, -1]].findIndex(e => e[0] === sx && e[1] === sy), a = q * Math.PI / 2 + i / n * Math.PI / 2, x = Math.cos(a), y = Math.sin(a), e = r - off; out.push(m.add([sx * (hx - r) + x * e, -sy * r + y * e, z], sy, [x * nr, y * nr, Math.sqrt(1 - nr * nr)])); }
    return out; };
  const join = (a, b) => { for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length; m.quad(a[i], b[i], b[j], a[j]); } };
  const f = ring(c, 0, 0), mid = m.add([0, 0, 0], 0, [0, 0, 1]); for (let i = 0; i < f.length; i++) m.i.push(mid, f[i], f[(i + 1) % f.length]);
  const f2 = ring(c, 0, 0), e1 = ring(c * .3, -c * .3, .7), e2 = ring(0, -c, 1), b = ring(0, -.10, 1); join(f2, e1); join(e1, e2); join(e2, b); return m;
}
function lathe(prof, seg) {      // тіло обертання: [r, y, прив'язка, тінь, матеріал]; кожен відрізок профілю — свої нормалі
  const m = new Mesh();
  for (let k = 0; k + 1 < prof.length; k++) { const a = prof[k], b = prof[k + 1]; if (a === null || b === null) continue; const dy = b[1] - a[1] + (b[2] - a[2]) * .5, dr = b[0] - a[0], l = Math.hypot(dy, dr) || 1, nr = dy / l, ny = -dr / l; let p = null;
    for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2, s = Math.sin(t), c = Math.cos(t), q = [m.add([a[0] * s, a[1], a[0] * c], a[2], [nr * s, ny, nr * c], [a[3], a[4]]), m.add([b[0] * s, b[1], b[0] * c], b[2], [nr * s, ny, nr * c], [b[3], b[4]])]; if (p) m.quad(p[0], q[0], q[1], p[1]); p = q; } }
  return m;
}
const drumMesh = () => lathe([[4.40, -.27, -1, .2, 1], [R1 - .03, -.27, -1, .5, 1], [R1, -.24, -1, 1, 1], [R1, -.075, -1, 1, 1], [R1 - .025, -.05, -1, 1, 1], [R0 - .02, -.05, -1, .3, 1], [4.46, -.05, -1, .1, 0], [4.46, .05, 1, .06, 0], [R0 - .02, .05, 1, .1, 1], [R1 - .025, .05, 1, .3, 1], [R1, .075, 1, .8, 1], [R1, .185, 1, 1, 1], [R1 - .025, .21, 1, 1, 1], [4.36, .21, 1, 1, 1], [4.345, .195, 1, .8, 1], [4.345, .13, 1, .4, 0], [1.40, .13, 1, .8, 0], [1.38, .36, 1, .9, 1], [1.33, .40, 1, 1, 1], [0, .40, 1, 1, 1]], 176);
const pinMesh = () => lathe([[.046, 0, 0, 1, 1], [.046, .02, 0, 1, 1], [.034, .03, 0, 1, 1], [.034, .145, 0, 1, 1], [.027, .162, 0, 1, 1], [.013, .17, 0, 1, 1], [0, .17, 0, 1, 1]], 18);
function strip(m, pts, X) {      // профіль [y, z, прив'язка, тінь, прапорці], витягнутий уздовж x
  for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], b = pts[k + 1]; if (!a || !b) continue; const dy = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dy, dz) || 1, n = [0, dz / l, -dy / l];
    const v = [[-X, a], [X, a], [X, b], [-X, b]].map(([x, q]) => m.add([x, q[0], q[1]], q[2], n, [q[3], q[4]])); m.quad(v[3], v[2], v[1], v[0]); }
  return m;
}
const arc = (y, z, w, r, a0, a1, f) => Array.from({ length: 6 }, (_, i) => { const a = a0 + (a1 - a0) * i / 5; return [y + r * Math.cos(a), z + r * Math.sin(a), w, 1, f]; });
// полиця: верх (100), заокруглений край, торець (101), під нею — темний відступ; стіна за барабаном (102)
const floorMesh = () => { const m = strip(new Mesh(), [[0, -12, -5, .5, 100], [0, -.05, -5, 1, 100], null, ...arc(-.05, -.05, -5, .05, 0, Math.PI / 2, 101), [-.36, 0, -5, 1, 101], [-.40, -.03, -5, .5, 101], [-.41, -.30, -5, .05, 101], [-9, -.30, -5, .05, 101]], 30); m.quad(...[[-30, 0], [30, 0], [30, 6], [-30, 6]].map(q => m.add([q[0], q[1], -5.6], -5, [0, 0, 1], [1, 2]))); return m; };
function beamMesh() {      // балка над барабаном і вилка, в якій сидить язичок
  const m = strip(new Mesh(), [[6, 0, 5, 1, 13], ...arc(.05, -.05, 5, .05, Math.PI / 2, Math.PI, 13), [0, -.6, 5, .1, 13]], 30);
  const box = (x0, x1, y0, y1, z0, z1, c) => { const P = [[x0 + c, x1 - c, y0 + c, y1, z1], [x0, x1, y0, y1, z1 - c]]; const f = [[P[0][0], P[0][2]], [P[0][1], P[0][2]], [P[0][1], y1], [P[0][0], y1]].map(q => m.add([q[0], q[1], z1], 5, [0, 0, 1], [1, 4])); m.quad(...f);
    const side = (a, b, c1, d, n) => m.quad(...[a, b, c1, d].map(q => m.add(q, 5, n, [1, 4])));
    side([x0, y0 + c, z1 - c], [x0 + c, y0 + c, z1], [x0 + c, y1, z1], [x0, y1, z1 - c], [-.7, 0, .7]); side([x1 - c, y0 + c, z1], [x1, y0 + c, z1 - c], [x1, y1, z1 - c], [x1 - c, y1, z1], [.7, 0, .7]); side([x0 + c, y0, z1 - c], [x1 - c, y0, z1 - c], [x1 - c, y0 + c, z1], [x0 + c, y0 + c, z1], [0, -.7, .7]);
    side([x0, y0, z0], [x0, y0, z1 - c], [x0, y1, z1 - c], [x0, y1, z0], [-1, 0, 0]); side([x1, y0, z1 - c], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1 - c], [1, 0, 0]); };
  box(-.17, .17, -.17, .02, R0 - .16, R0 + .16, .018); return m;
}
const SCREW = R0 + .165;
function tongueMesh() {      // язичок: сталева пластина, звужена донизу, з кольоровим кінчиком; довжину знає шейдер (t = −y / L)
  const m = new Mesh(), N = 18, L = 1, w = t => mix(.074, .024, t ** 1.1), rows = []; for (let i = 0; i <= N; i++) { const t = i / N, x = t > .94 ? w(.94) * Math.sqrt(Math.max(.02, 1 - ((t - .94) / .06) ** 2)) : w(t), c = .010; rows.push([[-x, -t * L, -.05, -1, 0, 0], [-x, -t * L, .05 - c, -1, 0, 0], [-x, -t * L, .05 - c, -.7, 0, .7], [-x + c, -t * L, .05, -.7, 0, .7], [-x + c, -t * L, .05, 0, 0, 1], [x - c, -t * L, .05, 0, 0, 1], [x - c, -t * L, .05, .7, 0, .7], [x, -t * L, .05 - c, .7, 0, .7], [x, -t * L, .05 - c, 1, 0, 0], [x, -t * L, -.05, 1, 0, 0]].map(q => m.add([q[0], q[1], q[2]], 0, [q[3], q[4], q[5]]))); }
  for (let i = 0; i < N; i++) for (let k = 0; k < 10; k += 2) m.quad(rows[i + 1][k], rows[i + 1][k + 1], rows[i][k + 1], rows[i][k]); return m;
}

// ── аватарки: той самий адрес, що й у списку учасників; по шість одночасно, нема — лишається літера ──
const AVA = new Map(), wait = []; let busy = 0;
export function hue(s) { let h = 2166136261; s = String(s).toLowerCase(); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 360; }
export function avatar(name, url) {
  const k = String(name).toLowerCase(); let a = AVA.get(k); if (a) return a; a = { bm: null, no: !url }; AVA.set(k, a); if (AVA.size > 600) { const f = AVA.keys().next().value; const o = AVA.get(f); AVA.delete(f); if (o.bm && o.bm.close) o.bm.close(); }
  if (url) { wait.push([a, url(name)]); next(); } return a;
}
/* Фото лежить у сховищі Kick без дозволу CORS: старий режим малював його на звичайному canvas, а WebGL чужої картинки не бере. Тому просимо адресу з ?img=1 — сервер
   віддає сам файл. Сервер ще старий — він переадресовує; тоді більше не питаємо, лишаються літери (і жодної помилки в консолі) */
let plain = false;
async function photo(u) {
  const r = plain ? null : await fetch(u, { redirect: 'manual' }); if (!r || r.type === 'opaqueredirect') { plain = true; return null; } if (!r.ok) return null;
  const b = await r.blob(); if (!b.size || !/^image\//.test(b.type)) return null; const im = await createImageBitmap(b), k = Math.min(im.width, im.height);
  const sq = await createImageBitmap(im, (im.width - k) >> 1, (im.height - k) >> 1, k, k, { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'high' }); im.close(); return sq;
}
function next() { while (busy < 6 && wait.length) { const [a, u] = wait.pop(); busy++; photo(u).then(bm => { a.bm = bm; a.no = !bm; }, () => { a.no = true; }).finally(() => { busy--; next(); }); } }

/* карта світла: корінь у байтах → справжні числа; легке згладжування ховає сходинки 8 біт на великих плавних переходах */
const SQ = new Float32Array(256);
function smooth(bm) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); const px = g.getImageData(0, 0, 256, 512).data, a = new Float32Array(256 * 512 * 4), o = new Float32Array(a.length), E = [0, 64, 128, 192, 224, 240, 256];
  for (let i = 0; i < 256; i++) SQ[i] = (i / 255) ** 2 * 4; for (let i = 0; i < a.length; i++) a[i] = SQ[px[i]];
  for (let y = 0; y < 512; y++) for (let x = 0, i = y * 1024; x < 256; x++) for (let c = 0; c < 4; c++, i++) o[i] = .5 * a[i] + .25 * (a[x ? i - 4 : i] + a[x < 255 ? i + 4 : i]);
  for (let q = 0; q < 512; q += 256) for (let k = 0; k < 6; k++) for (let y = E[k]; y < E[k + 1]; y++) { const i0 = (q + y) * 1024, up = y > E[k] ? -1024 : 0, dn = y < E[k + 1] - 1 ? 1024 : 0; for (let i = i0; i < i0 + 1024; i++) a[i] = .5 * o[i] + .25 * (o[i + up] + o[i + dn]); }
  return a;
}

export class Scene {
  constructor(canvas, dir, v) {
    this.canvas = canvas; this.dir = dir; this.v = v; this.lanes = []; this.ok = false; this.scale = 1; this.lost = false; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.ok = false; });
  }
  // відеокарта прокидається частинами, з паузою для сторінки між ними: разом це 45–170 мс одним шматком, і перший кадр гри смикався
  async wake() {
    await soon(); const gl = this.gl = context(this.canvas); this.timer = new Timer(gl); await soon();
    const P = this.P = new Programs(gl, { uLight: 0, uGrit: 1, uWood: 5, uNick: 2, uAva: 3, uScene: 4 }, { Lane: 0 });
    this.pPlate = P.add('plate', S.PLATE_VS, S.PLATE_FS); await soon(); this.pBody = P.add('body', S.BODY_VS, S.BODY_FS); await soon(); this.pPost = P.add('post', S.POST_VS, S.POST_FS); gl.flush(); await soon();
  }
  async init() {
    const files = Promise.all(['light.webp', 'grit.webp', 'wood.webp'].map(f => bitmap(this.dir + f + this.v, this.files && this.files[f]))); files.catch(() => {});
    const font = Promise.race([Promise.resolve().then(() => document.fonts.load(FONT, 'AЯ')).catch(() => {}), new Promise(r => setTimeout(r, 1500))]);      // не приїхав — система має власний вузький шрифт
    await this.wake(); const gl = this.gl;
    await this.P.ready(); this.M = {}; for (const [k, f] of [['plate', plate], ['drum', drumMesh], ['pin', pinMesh], ['floor', floorMesh], ['beam', beamMesh], ['tongue', tongueMesh]]) { this.M[k] = f().upload(gl); await soon(); }
    this.empty = gl.createVertexArray(); this.ubo = gl.createBuffer(); this.data = new Float32Array(36); gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferData(gl.UNIFORM_BUFFER, 144, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    const [li, gr, wo] = await files; const lm = smooth(li); await soon(); this.light = texture(gl, 0, { w: 256, h: 512, fmt: gl.RGBA16F }); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 512, gl.RGBA, gl.FLOAT, lm); await soon(); this.grit = texture(gl, 1, { img: gr, wrap: true, mips: true, aniso: 8 }); await soon(); this.wood = texture(gl, 5, { img: wo, wrap: true, mips: true, aniso: 8 }); gl.activeTexture(gl.TEXTURE5); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    this.ink = document.createElement('canvas'); this.pen = this.ink.getContext('2d', { willReadFrequently: true }); this.dot = document.createElement('canvas'); this.dot.width = this.dot.height = 256; this.dotPen = this.dot.getContext('2d', { willReadFrequently: true });
    await font;
    this.ok = true; return this;
  }
  /* скільки барабанів і який екран. px — справжні пікселі */
  layout(cssW, cssH, dpr, n) {
    const gl = this.gl, k = Math.min(dpr, Math.sqrt(5.6e6 / Math.max(1, cssW * cssH))) * this.scale, w = Math.max(2, Math.round(cssW * k)), h = Math.max(2, Math.round(cssH * k)), K = this.K = n > 1 ? LOOK.two : LOOK.one; this.dpr = k; this.w = w; this.h = h;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; } if (!this.rt || this.rt.w !== w || this.rt.h !== h) this.target(w, h);
    const pw = Math.min((h / n) * .30, w / K.wide * W) * K.big * 1.2, NW = Math.min(1024, Math.max(384, Math.ceil(pw / 128) * 128)), NH = Math.round(NW * K.disc[3] / (W - .11)); if (this.ink.width !== NW || this.ink.height !== NH) { this.ink.width = NW; this.ink.height = NH; }
    if (this.lanes.length !== n || this.NW !== NW) { for (const l of this.lanes) for (const s of l.slots) { gl.deleteTexture(s.nick.t); gl.deleteTexture(s.ava.t); } this.NW = NW;
      this.lanes = Array.from({ length: n }, () => ({ slots: Array.from({ length: SLOTS }, () => ({ name: null, i: -1, see: 0, nick: texture(gl, 2, { w: NW, h: NH, mips: true, aniso: 8 }), ava: texture(gl, 3, { w: 256, h: 256, mips: true, aniso: 4 }) })), acc: [.06, .8, .02], blur: 0 })); }
    // місце кожного барабана на екрані: балка вгорі, край підлоги внизу; унизу — смуга під кнопки
    const dock = n > 1 ? Math.min(h * .12, Math.max(h * .085, 62 * k)) : 0, hh = n > 1 ? (h - dock) / 2 : h, eyeZ = R0 * K.dist, yT = K.H / 2 + .21, yB = -K.H / 2 - .27, yF = yB - .05, yL = yT + K.gap, zL = R0 + K.lint, zF = R0 + K.floor;
    this.lanes.forEach((l, i) => {
      const y0 = n > 1 ? (i ? 0 : hh + dock) : 0, LH = i || n < 2 ? hh + dock : hh, dockI = i ? dock : 0, a = (yL - K.eye) / (eyeZ - zL), b = (yF - K.eye) / (eyeZ - zF), room = LH - dockI, mT = room * K.top, mB = room * K.bottom;
      const f = Math.min((room - mT - mB) / (a - b), w * (eyeZ - R0) / K.wide), used = f * (a - b), free = room - mT - mB - used, cy = dockI + mB + free * .5 - f * b;
      Object.assign(l, { slab: 1 - (mT + mB) / (f / (eyeZ - zL)), x0: 0, y0: Math.round(y0), w, h: Math.round(LH), f, cx: w / 2, cy, eyeZ, eyeY: K.eye, zF, H: K.H, yT, yB, yF, yL, zL, L: K.gap - .10 - .055 });
      const sy = y => (l.y0 + l.cy + f * (y - K.eye) / (eyeZ - R0)) / k, base = l.y0 + l.cy + f * b;
      l.css = { mid: cssH - sy(0), beam: cssH - (l.y0 + l.cy + f * a) / k, floor: cssH - base / k, top: cssH - (l.y0 + LH) / k, bottom: cssH - l.y0 / k, plate: W * f / (eyeZ - R0) / k };
    });
    return this.lanes;
  }
  target(w, h) {
    const gl = this.gl, o = this.rt; if (o) { gl.deleteFramebuffer(o.fm); gl.deleteFramebuffer(o.ft); gl.deleteRenderbuffer(o.rc); gl.deleteRenderbuffer(o.rd); gl.deleteTexture(o.tex.t); }
    const n = Math.min(this.scale < 1 ? 2 : 4, gl.getParameter(gl.MAX_SAMPLES)), fm = gl.createFramebuffer(), rc = gl.createRenderbuffer(), rd = gl.createRenderbuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fm);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rc); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.RGB10_A2, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rc);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rd); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rd);
    const tex = texture(gl, 4, { w, h, fmt: gl.RGB10_A2 }), ft = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, ft); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.t, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.rt = { w, h, fm, ft, rc, rd, tex };
  }
  // ── фарба на табличці ──
  paint(l, s, name, url) {
    const gl = this.gl, c = this.pen, NW = this.ink.width, NH = this.ink.height, w = (t, px) => { if (this.wt !== t) { this.wt = t; c.font = font(100); this.ww = c.measureText(t).width / 100; } return this.ww * px; };
    const r = fit(name, NW * .985, NH, w); c.clearRect(0, 0, NW, NH); c.font = font(r.px); c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillStyle = '#f3efe6'; const lh = NH * .49;
    r.lines.forEach((t, i) => c.fillText(t, NW / 2, NH / 2 + (i - (r.lines.length - 1) / 2) * Math.min(lh, r.px * 1.16) + r.px * .37, NW)); this.wt = null;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, s.nick.t); unpack(gl, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.ink); gl.generateMipmap(gl.TEXTURE_2D);
    s.name = name; s.a = avatar(name, url); s.pic = false; this.face(s);
  }
  face(s) {      // аватарка, а поки її нема — літера на приглушеній емалі
    const gl = this.gl, a = s.a, p = this.dotPen; let src = a.bm; if (!src) { const h = hue(s.name), t = tidy(s.name), L = (letters(t).find(x => /[\p{L}\p{N}]/u.test(x)) || letters(t)[0] || '?').toUpperCase(); p.fillStyle = `hsl(${h},30%,38%)`; p.fillRect(0, 0, 256, 256); p.fillStyle = '#f1ece2'; p.font = font(158); p.textAlign = 'center'; p.textBaseline = 'alphabetic'; const m = p.measureText(L); p.fillText(L, 128, 128 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, 210); src = this.dot; }
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, s.ava.t); unpack(gl, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D); s.pic = !!a.bm;
  }
  /* підготувати таблички: видимі — від центру до країв, далі праворуч — наперед, на тильному боці; не більше кількох мілісекунд за кадр.
     На самому старті ніки проступають, поки розгоряється світло; потім кожна табличка виїжджає вже готовою */
  prepare(l, d, url, dt, all) {
    const c = Math.round(d.pos), t0 = performance.now(); let n = 0; const time = () => all || n === 0 || performance.now() - t0 < 4;
    for (let j = 0; j <= 2 * VIS + 5; j++) { const i = j <= 2 * VIS ? c + (j & 1 ? (j + 1) / 2 : -j / 2) : c + j - VIS, name = d.items[i]; if (name === undefined) continue; const s = l.slots[i % SLOTS];
      if (s.i === i && s.name === name) { if (!s.pic && s.a.bm && time()) { this.face(s); n++; } s.see = Math.min(1, s.see + (dt || 0) / .2); continue; }
      if (!time()) { s.i = -1; continue; } s.i = i; this.paint(l, s, name, url); s.see = !all && Math.abs(i - d.pos) < 4.4 ? 0 : 1; n++; }
    for (let i = c + VIS + 5; i < c + VIS + 22 && i < d.items.length; i++) avatar(d.items[i], url);
  }
  forget() { for (const l of this.lanes) for (const s of l.slots) { s.name = null; s.i = -1; } }
  // ── кадр ── st[i]: { drum, blur (кроків за кадр), light 0..1, time }
  uniforms(l, st) {
    const D = this.data, d = st.drum, K = this.K, e = ss(.10, 1, d.lift), dimd = mix(1, .22, ss(.05, .75, d.lift)) * st.light; D.set([l.f, l.cx, l.cy, l.eyeY, l.w, l.h, l.eyeZ, l.zF, l.H, l.yT, l.yB, l.yF, R0, R1, A, l.yL, (d.pos % PLATES) * A, st.blur * A, st.time, dimd, ...K.disc, ...l.acc, 1, l.winY || 0, 0, l.slab, e, d.tongue.a, l.zL, K === LOOK.two ? 1 : 0, l.L]);
    const gl = this.gl; gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, D);
  }
  mesh(m, n) { const gl = this.gl; gl.bindVertexArray(m.vao); if (n) gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, n); else gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); }
  plate(l, i, at, pose, lit, moving) {
    const gl = this.gl, s = l.slots[((i % SLOTS) + SLOTS) % SLOTS], u = this.pPlate.u; const see = s.i === i ? s.see : 0; gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, s.nick.t); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, s.ava.t);
    gl.uniform4f(u.uAt, ...at); gl.uniform3f(u.uPose, ...pose); gl.uniform4f(u.uSee, see, lit, moving ? 0 : -.9, ((i % PLATES) + PLATES) % PLATES); this.mesh(this.M.plate);
  }
  draw(st) {
    const gl = this.gl; if (!this.ok || this.lost) return; this.timer.begin();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.light.t); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.grit.t); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.wood.t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rt.fm); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST);
    const { pPlate: PP, pBody: PB, pPost: PO, M } = this;
    this.lanes.forEach((l, k) => { const q = st[k], d = q.drum; this.uniforms(l, q); gl.viewport(l.x0, l.y0, l.w, l.h); gl.scissor(l.x0, l.y0, l.w, l.h);
      gl.useProgram(PP.p); gl.uniform1f(PP.u.uOut, 0); const c = Math.round(d.pos), far = q.blur > .02; for (let j = -VIS; j <= VIS; j++) { const i = c + j; if (d.lift > 0 && i === d.win) continue; this.plate(l, i, [(i - d.pos) * A, 0, R0, 1], [0, 0, 0], 0, far); }
      gl.useProgram(PB.p); gl.uniform1f(PB.u.uOut, 0); gl.uniform4f(PB.u.uKind, 0, 0, 0, 0); this.mesh(M.drum); gl.uniform4f(PB.u.uKind, 1, 0, 0, 0); this.mesh(M.pin, PLATES); gl.uniform4f(PB.u.uKind, 2, 0, 0, 0); this.mesh(M.floor); });
    gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.rt.fm); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.rt.ft); gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.rt.tex.t);
    this.lanes.forEach((l, k) => { const q = st[k], d = q.drum; if (this.lanes.length > 1) this.uniforms(l, q); gl.viewport(l.x0, l.y0, l.w, l.h); gl.scissor(l.x0, l.y0, l.w, l.h);
      gl.disable(gl.DEPTH_TEST); gl.useProgram(PO.p); gl.uniform4f(PO.u.uRect, l.x0, l.y0, this.w, this.h); const T = d.lift > 0 ? this.pose(l, d, q.time) : null; if (T) { const g = l.f / (l.eyeZ - T[0][2]); gl.uniform4f(PO.u.uShade, l.cx, l.cy + g * (T[0][1] - l.eyeY) - g * .10 * ss(.1, 1, d.lift), W / 2 * g, l.H / 2 * g); } gl.uniform1f(PO.u.uDark, .72 * ss(.05, .7, d.lift)); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST);
      gl.useProgram(PB.p); gl.uniform1f(PB.u.uOut, 1); gl.uniform4f(PB.u.uKind, 2, 0, 0, 0); this.mesh(M.beam); gl.uniform4f(PB.u.uKind, 3, 0, 0, 0); this.mesh(M.tongue);
      if (d.lift > 0) { gl.useProgram(PP.p); gl.uniform1f(PP.u.uOut, 1); this.plate(l, d.win, ...T, 1, false); } });
    this.timer.end(); this.timer.poll();
  }
  // знята табличка: спершу виходить із гнізда, тоді пливе до глядача й ледь гойдається
  pose(l, d, time) {
    const K = this.K, e = ss(.10, 1, d.lift), out = ss(0, .3, d.lift) * .12, z = l.eyeZ - (l.eyeZ - R0) / mix(1, K.big, e), mid = (l.cy + l.f * ((l.yT + l.yF) / 2 - .06 - l.eyeY) / (l.eyeZ - R0)), y1 = (mid - l.cy) / l.f * (l.eyeZ - z) + l.eyeY, live = ss(.7, 1, d.lift);
    l.winY = mix(0, y1, e); return [[0, mix(0, y1, e), z + out * (1 - e), 1], [-.16 * Math.sin(Math.PI * e) + .018 * live * Math.sin(time * 1.1), .10 * Math.sin(Math.PI * e) + .05 * live * Math.sin(time * .73), 0]];
  }
  async rehearse(st) { for (const l of this.lanes) this.paint(l, l.slots[0], 'Аа Bb 09', null); this.forget(); this.draw(st); await fence(this.gl); }
  dispose() { if (!this.gl) return; const x = this.gl.getExtension('WEBGL_lose_context'); this.ok = false; if (x) x.loseContext(); }
}
