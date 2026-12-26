/* cashhunt2/gl.js — найменша обгортка над WebGL2 для сцени тиру (без three.js).
   • Programs — шейдери збираються паралельно (KHR_parallel_shader_compile), сторінка не завмирає;
   • текстури, буфери;  • Timer — час відеокарти на кадр;  • mesh() — читач моделей .chm (blender/cashhunt2_lib.py). */
export function context(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 недоступний');
  // усе, що треба спитати в драйвера, — ДО шейдерів: будь-яке питання, поки він їх збирає, зупиняє сторінку на 200–350 мс
  gl.getExtension('KHR_parallel_shader_compile'); gl.kpAniso = gl.getExtension('EXT_texture_filter_anisotropic') ? gl.getParameter(0x84FF) : 0;
  return gl;
}
export const pause = ms => new Promise(r => setTimeout(r, ms));
// віддати сторінці кадр і продовжити одразу (setTimeout(0) після кількох разів чекає 4 мс)
const ch = new MessageChannel(), qu = []; ch.port1.onmessage = () => { const r = qu.shift(); if (r) r(); };
export const soon = () => new Promise(r => { qu.push(r); ch.port2.postMessage(0); });

// UNITS: кожен семплер має сталий номер блока, тож текстури ставимо раз, а не перед кожним викликом
export class Programs {
  constructor(gl, units) { this.gl = gl; this.units = units; this.all = []; this.par = gl.getExtension('KHR_parallel_shader_compile'); }
  add(name, vs, fs, attrs) {
    const gl = this.gl, p = gl.createProgram(), H = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n';
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, H + s); gl.compileShader(x); gl.attachShader(p, x); return x; };
    const P = { name, p, v: sh(gl.VERTEX_SHADER, vs), f: sh(gl.FRAGMENT_SHADER, fs), u: {} };
    attrs.forEach((a, i) => gl.bindAttribLocation(p, i, a)); gl.linkProgram(p); this.all.push(P); return P;
  }
  async ready() {   // чекаємо, поки драйвер збере все у своїх потоках, і лише тоді питаємо стан
    const gl = this.gl;
    if (this.par) for (let i = 0; i < 2500; i++) { if (this.all.every(P => P.ok || gl.getProgramParameter(P.p, this.par.COMPLETION_STATUS_KHR))) break; await pause(4); }
    for (const P of this.all) if (!P.ok) { this.finish(P); await soon(); }
  }
  finish(P) {
    const gl = this.gl;
    if (!gl.getProgramParameter(P.p, gl.LINK_STATUS)) throw new Error(gl.isContextLost() ? 'WebGL втрачено' : 'шейдер ' + P.name + ': ' + (gl.getShaderInfoLog(P.v) || '') + (gl.getShaderInfoLog(P.f) || '') + (gl.getProgramInfoLog(P.p) || ''));
    gl.deleteShader(P.v); gl.deleteShader(P.f); gl.useProgram(P.p);
    for (let i = 0, n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const a = gl.getActiveUniform(P.p, i), k = a.name.replace('[0]', ''), l = gl.getUniformLocation(P.p, a.name); if (!l) continue;
      if (k in this.units) gl.uniform1i(l, this.units[k]); else P.u[k] = l;
    }
    P.ok = true;
  }
}

// ── картинки ──
export async function ok(p) { const r = await p; if (!r.ok) throw new Error(r.status + ' ' + r.url); return r; }
export const bitmap = b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
export function texture(gl, unit, o) {   // o: { img | w,h, fmt, wrap, mips, aniso }
  const t = gl.createTexture(), F = { srgb: [gl.SRGB8_ALPHA8, gl.RGBA], rgba: [gl.RGBA8, gl.RGBA], r8: [gl.R8, gl.RED] }[o.fmt || 'rgba'], w = o.img ? o.img.width : o.w, h = o.img ? o.img.height : o.h, G = gl.TEXTURE_2D;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(G, t); store(gl);
  gl.texStorage2D(G, o.mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, F[0], w, h);
  if (o.img) gl.texSubImage2D(G, 0, 0, 0, w, h, F[1], gl.UNSIGNED_BYTE, o.img);
  if (o.mips && o.img) gl.generateMipmap(G);
  const wr = o.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(G, gl.TEXTURE_WRAP_S, wr); gl.texParameteri(G, gl.TEXTURE_WRAP_T, wr);
  gl.texParameteri(G, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(G, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (o.aniso && gl.kpAniso) gl.texParameterf(G, 0x84FE, Math.min(o.aniso, gl.kpAniso));
  return { t, w, h, unit, fmt: F };
}
export function store(gl, pre) { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!pre); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); }
export function buffer(gl, data, usage, kind) { const b = gl.createBuffer(), k = kind || gl.ARRAY_BUFFER; gl.bindBuffer(k, b); gl.bufferData(k, data, usage || gl.STATIC_DRAW); return b; }

// ── час відеокарти: по одному запиту на кадр, відповідь приходить за кілька кадрів ──
export class Timer {
  constructor(gl) { this.gl = gl; this.x = null; this.free = []; this.live = []; this.log = null; }
  start(log) { this.x = this.gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.log = this.x ? log : null; return !!this.x; }
  begin() { if (!this.log || this.live.length > 8) return; const q = this.free.pop() || this.gl.createQuery(); this.gl.beginQuery(this.x.TIME_ELAPSED_EXT, q); this.cur = q; }
  end() { if (!this.cur) return; this.gl.endQuery(this.x.TIME_ELAPSED_EXT); this.live.push(this.cur); this.cur = null; }
  poll() {
    const gl = this.gl; if (!this.x) return;
    while (this.live.length && gl.getQueryParameter(this.live[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.live.shift(), bad = gl.getParameter(this.x.GPU_DISJOINT_EXT); if (!bad && this.log) this.log.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); this.free.push(q); }
  }
}

/* модель .chm: 'CHM1', довжина опису, опис (JSON), вершини по 20 байтів (pos u16×3, частина u8, матеріал u8, нормаль s8×3, затінення u8, uv u16×2, знос u8, запас), індекси u16, картинка webp */
export function mesh(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x314d4843) throw new Error('не chm');
  const n = dv.getUint32(4, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), z = J.step || 20, v = 8 + n, i = v + J.verts * z, t = i + J.index * 2, g = J.enc ? unpack(J, new Uint8Array(buf, v, t - v)) : { verts: new Uint8Array(buf, v, J.verts * z), index: new Uint8Array(buf, i, J.index * 2) };
  return { J, ...g, img: J.img ? new Blob([new Uint8Array(buf, t, J.img)], { type: 'image/webp' }) : null, img2: J.img2 ? new Blob([new Uint8Array(buf, t + J.img, J.img2)], { type: 'image/webp' }) : null };
}
// сітка талісмана: номер вершини — «скільки тому її вперше згадали» (0 — нова), числа — різниця з серединою вже відомого ребра, байти стовпцями (blender/cashhunt2_toys.py → encode). Разом 2–3 мс
function unpack(J, b) {
  const n = J.verts, m = J.index, p = b.subarray(2 * m), X = new Int32Array(n * 11), ix = new Uint16Array(m), t = [0, 0, 0]; let seen = 0, s = 0;
  for (let q = 0; q < m; q += 3) {
    for (let j = 0; j < 3; j++) { const d = b[q + j] | b[m + q + j] << 8; ix[q + j] = t[j] = s - d; if (!d) s++; }
    for (let j = 0; j < 3; j++) {
      const i = t[j]; if (i !== seen) continue; const a = t[(j + 1) % 3], c = t[(j + 2) % 3], o = i * 11, two = a < seen && c < seen, A = (a < seen ? a : c < seen ? c : i - 1) * 11, C = c * 11;
      for (let k = 0; k < 11; k++) { const d = k < 5 ? p[2 * k * n + i] | p[(2 * k + 1) * n + i] << 8 : p[(k + 5) * n + i], g = i === 0 ? 0 : two && k < 8 ? (X[A + k] + X[C + k]) >> 1 : X[A + k]; let r = g + (d & 1 ? -(d + 1 >> 1) : d >> 1); if (k > 4 && k < 8) r = r << 24 >> 24; X[o + k] = r; }
      seen++;
    }
  }
  const v = new Uint8Array(n * 16), w = new Uint16Array(v.buffer), S = 65535 / 8191, U = 65535 / 4095;
  for (let i = 0; i < n; i++) { const o = i * 11, h = i * 8, q = i * 16; w[h] = X[o] * S + .5; w[h + 1] = X[o + 1] * S + .5; w[h + 2] = X[o + 2] * S + .5; w[h + 6] = X[o + 3] * U + .5; w[h + 7] = X[o + 4] * U + .5; v[q + 6] = X[o + 8]; v[q + 7] = X[o + 9]; v[q + 8] = X[o + 5]; v[q + 9] = X[o + 6]; v[q + 10] = X[o + 7]; v[q + 11] = X[o + 10]; }
  return { verts: v, index: ix };
}
