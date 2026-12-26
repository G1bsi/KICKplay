/* stake2/gl.js — найменша обгортка над WebGL2 для «Крейзи» (без three.js): паралельна збірка шейдерів, картинки без ривків,
   кубічна карта відблисків, читачі сіток kit.bin і .chm, час відеокарти. Виріс із revolver2/gl.js; режими незалежні, спільного коду немає. */

export function context(canvas) {
  const o = { alpha: false, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  const gl = canvas.getContext('webgl2', o);
  if (!gl) throw new Error('WebGL2 недоступний');
  // усе, що треба спитати в драйвера, — ДО шейдерів: будь-яке питання, поки він їх збирає, зупиняє сторінку
  gl.getExtension('KHR_parallel_shader_compile'); gl.kpAniso = gl.getExtension('EXT_texture_filter_anisotropic') ? gl.getParameter(0x84FF) : 0;
  return gl;
}

// ── шейдери ──
// UNITS: кожен семплер має сталий номер блока, тож текстури ставимо раз, а не перед кожним викликом
export class Programs {
  constructor(gl, units, blocks) { this.gl = gl; this.units = units; this.blocks = blocks; this.all = []; this.t0 = performance.now(); this.par = gl.getExtension('KHR_parallel_shader_compile'); }
  add(name, vs, fs) {
    const gl = this.gl, p = gl.createProgram(), H = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D; precision highp samplerCube; precision highp sampler2DShadow;\n';
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, H + s); gl.compileShader(x); gl.attachShader(p, x); return x; };
    const P = { name, p, v: sh(gl.VERTEX_SHADER, vs), f: sh(gl.FRAGMENT_SHADER, fs), u: {} };
    gl.linkProgram(p); this.all.push(P); return P;
  }
  async ready() {   // чекаємо, поки драйвер збере все у своїх потоках, і лише тоді питаємо стан
    const gl = this.gl;
    if (this.par) for (let i = 0; i < 3000; i++) { let w = 0; for (const P of this.all) if (!P.ok && !P.t) { if (gl.getProgramParameter(P.p, this.par.COMPLETION_STATUS_KHR)) P.t = Math.round(performance.now() - this.t0); else w++; } if (!w) break; await pause(3); }
    for (const P of this.all) if (!P.ok) { this.finish(P); await soon(); }
  }
  finish(P) {
    const gl = this.gl;
    if (!gl.getProgramParameter(P.p, gl.LINK_STATUS)) { if (gl.isContextLost()) throw new Error('WebGL втрачено'); throw new Error('шейдер ' + P.name + ': ' + (gl.getShaderInfoLog(P.v) || '') + (gl.getShaderInfoLog(P.f) || '') + (gl.getProgramInfoLog(P.p) || '')); }
    gl.deleteShader(P.v); gl.deleteShader(P.f); gl.useProgram(P.p);
    for (let i = 0, n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const a = gl.getActiveUniform(P.p, i), k = a.name.replace('[0]', ''), l = gl.getUniformLocation(P.p, a.name); if (!l) continue;
      if (k in this.units) gl.uniform1i(l, this.units[k]); else P.u[k] = l;
    }
    for (const b in this.blocks) { const i = gl.getUniformBlockIndex(P.p, b); if (i !== gl.INVALID_INDEX) gl.uniformBlockBinding(P.p, i, this.blocks[b]); }
    P.ok = true;
  }
}
export const pause = ms => new Promise(r => setTimeout(r, ms));
// віддати сторінці кадр і продовжити одразу (setTimeout(0) після кількох разів чекає 4 мс)
const ch = new MessageChannel(), qu = []; ch.port1.onmessage = () => { const r = qu.shift(); if (r) r(); };
export const soon = () => new Promise(r => { qu.push(r); ch.port2.postMessage(0); });
export async function fence(gl) {   // дочекатись відеокарти, не зупиняючи сторінку
  const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (!s) return;
  for (let i = 0; i < 500; i++) { const r = gl.clientWaitSync(s, 0, 0); if (r !== gl.TIMEOUT_EXPIRED) break; await pause(2); } gl.deleteSync(s);
}

// ── картинки ──
export async function bitmap(src) {   // адреса або Blob; без перерахунку кольорів і множення на прозорість
  const E = globalThis.__st2files, p = E && !(src instanceof Blob) && E.get(src); if (p) E.delete(src);      // файл, який host.js уже везе
  const b = src instanceof Blob ? src : await (await (p ? ok(p).catch(() => ok(fetch(src))) : ok(fetch(src)))).blob();
  return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
export async function ok(p) { const r = await p; if (!r.ok) throw new Error(r.status + ' ' + r.url); return r; }
export function texture(gl, unit, o) {   // o: { img | w,h,data, fmt, wrap, mips, aniso, near, cmp }
  const t = gl.createTexture(), F = { srgb: [gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE], rgba: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE], rg8: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE], half: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], depth: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT] }[o.fmt || 'rgba'];
  const w = o.img ? o.img.width : o.w, h = o.img ? o.img.height : o.h, G = gl.TEXTURE_2D;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(G, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texStorage2D(G, o.mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, F[0], w, h);
  if (o.img && !o.later) gl.texSubImage2D(G, 0, 0, 0, w, h, F[1], F[2], o.img); else if (o.data) gl.texSubImage2D(G, 0, 0, 0, w, h, F[1], F[2], o.data);
  if (o.mips && !o.later && (o.img || o.data)) gl.generateMipmap(G);
  const wr = o.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE, lin = o.near ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(G, gl.TEXTURE_WRAP_S, o.wrapS ? gl.REPEAT : wr); gl.texParameteri(G, gl.TEXTURE_WRAP_T, wr); gl.texParameteri(G, gl.TEXTURE_MAG_FILTER, lin); gl.texParameteri(G, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : lin);
  if (o.cmp) { gl.texParameteri(G, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(G, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
  if (o.aniso && gl.kpAniso) gl.texParameterf(G, 0x84FE, Math.min(o.aniso, gl.kpAniso));
  return { t, w, h, unit, fmt: F };
}

// велика картинка — смугами, рівні — окремим кроком: між ними сторінка малює свої кадри
export async function textureA(gl, unit, o, rest) {
  if (o.img.height < 1024) { const x = texture(gl, unit, o); await rest(); return x; }
  const x = texture(gl, unit, { ...o, later: true }), G = gl.TEXTURE_2D, bind = () => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(G, x.t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); };
  for (let y = 0; y < x.h; y += 512) { bind(); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y); gl.texSubImage2D(G, 0, 0, y, x.w, Math.min(512, x.h - y), x.fmt[1], x.fmt[2], o.img); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); await rest(); }
  if (o.mips) { bind(); gl.generateMipmap(G); await rest(); } if (o.img.close) o.img.close(); return x;
}

export function buffer(gl, data, usage, kind) { const b = gl.createBuffer(), k = kind || gl.ARRAY_BUFFER; gl.bindBuffer(k, b); gl.bufferData(k, data, usage || gl.STATIC_DRAW); return b; }

// ── час відеокарти: по одному запиту на кадр, відповідь приходить за кілька кадрів ──
export class Timer {
  constructor(gl) { this.gl = gl; this.x = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.free = []; this.live = []; this.ms = 0; this.log = null; this.on = false; }
  begin() { if (!this.x || !this.on || this.live.length > 8) return; const q = this.free.pop() || this.gl.createQuery(); this.gl.beginQuery(this.x.TIME_ELAPSED_EXT, q); this.cur = q; }
  end() { if (!this.cur) return; this.gl.endQuery(this.x.TIME_ELAPSED_EXT); this.live.push(this.cur); this.cur = null; }
  poll() {
    const gl = this.gl; if (!this.x) return;
    while (this.live.length && gl.getQueryParameter(this.live[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.live.shift(), bad = gl.getParameter(this.x.GPU_DISJOINT_EXT), v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; this.free.push(q);
      if (!bad) { this.ms = this.ms ? this.ms * .9 + v * .1 : v; if (this.log) this.log.push(v); }
    }
  }
}

export function pixels(bm) {   // байти картинки (для карт, які розкодовуємо самі)
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bm.width, bm.height) : Object.assign(document.createElement('canvas'), { width: bm.width, height: bm.height });
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, bm.width, bm.height).data;
}

export function envCube(gl, unit, px, W) {
  const SZ = [64, 32, 16, 8, 4], H = 124, t = gl.createTexture(), G = gl.TEXTURE_CUBE_MAP, buf = new Uint32Array(64 * 64);
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(G, t); gl.texStorage2D(G, 5, gl.RGB9_E5, 64, 64);
  let y0 = 0;
  SZ.forEach((n, l) => {
    for (let f = 0; f < 6; f++) {
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const i = ((y0 + y) * W + f * n + x) * 4, e = px[i + H * W * 4] - 128;   // порядок: колір = байт/255·2^e; у RGB9E5: колір = m·2^(E−24)
        const k = 511 / 255; let E = e + 15; let m = E < 0 ? 0 : k; if (E < 0) E = 0;
        buf[y * n + x] = ((E << 27) | (Math.round(px[i + 2] * m) << 18) | (Math.round(px[i + 1] * m) << 9) | Math.round(px[i] * m)) >>> 0;
      }
      gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, l, 0, 0, n, n, gl.RGB, gl.UNSIGNED_INT_5_9_9_9_REV, buf, 0);
    }
    y0 += n;
  });
  gl.texParameteri(G, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(G, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(G, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(G, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { t, unit };
}

/* kit.bin (blender/stake2_kit.py): сітки стовпцями різниць і профілі тіл обертання. Усе складається в один буфер вершин:
   місце f32×3, нормаль f32×3, затінення f32, матеріал f32. Повертає { data, index, parts: { ім'я: { first, count } } } */
export function kit(buf) {
  const dv = new DataView(buf), b = new Uint8Array(buf); if (dv.getUint32(0, true) !== 0x4b324b53) throw new Error('не kit');
  const n = dv.getUint32(4, true), J = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))), V = [], I = [], parts = {}; let o = 8 + n, nv = 0, ni = 0;
  const col = (n, sum) => { const r = new Int32Array(n); let s = 0; for (let i = 0; i < n; i++) { const z = b[o + i] | b[o + n + i] << 8, d = z >>> 1 ^ -(z & 1); r[i] = sum ? (s = s + d & 65535) : d; } o += 2 * n; return r; }, s16 = x => (x << 16 >> 16) / 32767;
  for (const k in J) {
    if (k === 'rev') continue; const m = J[k], v = m.v, X = col(v, 1), Y = col(v, 1), Z = col(v, 1), A = col(v, 1), B = col(v, 1), ao = b.subarray(o, o + v), mt = b.subarray(o + v, o + 2 * v); o += 2 * v; const D = col(m.i, 0), f = new Float32Array(v * 8), ix = new Uint32Array(m.i);
    for (let i = 0; i < v; i++) { let a = s16(A[i]), c = s16(B[i]), z = 1 - Math.abs(a) - Math.abs(c); if (z < 0) { const t = a; a = (1 - Math.abs(c)) * (a < 0 ? -1 : 1); c = (1 - Math.abs(t)) * (c < 0 ? -1 : 1); } const l = Math.hypot(a, c, z), q = i * 8; f[q] = X[i] / 65535 * m.ext[0] + m.min[0]; f[q + 1] = Y[i] / 65535 * m.ext[1] + m.min[1]; f[q + 2] = Z[i] / 65535 * m.ext[2] + m.min[2]; f[q + 3] = a / l; f[q + 4] = c / l; f[q + 5] = z / l; f[q + 6] = ao[i] / 255; f[q + 7] = mt[i]; }
    let seen = 0; for (let i = 0; i < m.i; i++) { ix[i] = seen - D[i] + nv; if (!D[i]) seen++; }
    put(k, f, ix);
  }
  function put(k, f, ix) { V.push(f); I.push(ix); parts[k] = { first: ni, count: ix.length }; nv += f.length / 8; ni += ix.length; }
  for (const k in J.rev) { const { seg, ax, p, s } = J.rev[k], m = p.length / 6, f = new Float32Array(m * (seg + 1) * 8), ix = new Uint32Array(s.length / 2 * seg * 6); let q = 0;
    for (let t = 0; t <= seg; t++) { const a = t / seg * 2 * Math.PI, c = Math.cos(a), d = Math.sin(a); for (let i = 0; i < m; i++) { const [r, h, nr, nh, ao, mt] = p.slice(i * 6, i * 6 + 6); f.set(ax === 'y' ? [r * c, h, -r * d, nr * c, nh, -nr * d, ao, mt] : [r * c, r * d, h, nr * c, nr * d, nh, ao, mt], q); q += 8; } }
    q = 0; for (let i = 0; i < s.length; i += 2) for (let t = 0; t < seg; t++) { const a = nv + t * m + s[i], c = nv + t * m + s[i + 1], a1 = a + m, c1 = c + m; ix[q++] = a; ix[q++] = a1; ix[q++] = c1; ix[q++] = a; ix[q++] = c1; ix[q++] = c; }
    put(k, f, ix); }
  return { V, I, parts, put, get nv() { return nv; }, get ni() { return ni; } };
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
