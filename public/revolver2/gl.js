/* revolver2/gl.js — найменша обгортка над WebGL2 для сцени револьвера (без three.js).
   • Program — паралельна збірка шейдерів (KHR_parallel_shader_compile): сторінка не завмирає;
   • текстури, рамки (FBO), буфери;  • Timer — час відеокарти на кадр (EXT_disjoint_timer_query);
   • glb() — читач gun.glb: вузли, KHR_mesh_quantization, картинки webp. Meshopt/draco не підтримує навмисно. */

export function context(canvas) {
  const o = { alpha: false, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  const gl = canvas.getContext('webgl2', o);
  if (!gl) throw new Error('WebGL2 недоступний');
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
  const b = src instanceof Blob ? src : await (await ok(fetch(src))).blob();
  return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
export async function ok(p) { const r = await p; if (!r.ok) throw new Error(r.status + ' ' + r.url); return r; }
export function pixels(bm) {   // байти картинки (для карт, які розкодовуємо самі)
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bm.width, bm.height) : Object.assign(document.createElement('canvas'), { width: bm.width, height: bm.height });
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, bm.width, bm.height).data;
}

export async function small(bm, n) {   // зменшена до n×n картинка, байти: зменшення — у фоновому потоці
  try { bm = await createImageBitmap(bm, { resizeWidth: n, resizeHeight: n, resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch { /* старий браузер: зменшить полотно */ }
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), { width: n, height: n }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0, n, n); return g.getImageData(0, 0, n, n).data;
}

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
  if (o.aniso) { const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x) { if (!gl.maxA) gl.maxA = gl.getParameter(x.MAX_TEXTURE_MAX_ANISOTROPY_EXT); gl.texParameterf(G, x.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso, gl.maxA)); } }
  return { t, w, h, unit, fmt: F };
}

// велика картинка — смугами, рівні — окремим кроком: між ними сторінка малює свої кадри
export async function textureA(gl, unit, o, rest) {
  if (o.img.height < 1024) { const x = texture(gl, unit, o); await rest(); return x; }
  const x = texture(gl, unit, { ...o, later: true }), G = gl.TEXTURE_2D, bind = () => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(G, x.t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); };
  for (let y = 0; y < x.h; y += 512) { bind(); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y); gl.texSubImage2D(G, 0, 0, y, x.w, Math.min(512, x.h - y), x.fmt[1], x.fmt[2], o.img); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); await rest(); }
  if (o.mips) { bind(); gl.generateMipmap(G); await rest(); } if (o.img.close) o.img.close(); return x;
}

/* env_*.webp → кубічна карта RGB9E5 з готовими рівнями шорсткості (розкладку пише blender/rev2_env.py) */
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

export function target(gl, colors, depth) {
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  colors.forEach((c, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, c.t, 0));
  if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth.t, 0);
  gl.drawBuffers(colors.length ? colors.map((c, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); return f;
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

// ── модель ──
const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, NRM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
export function glb(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('не glb');
  const n = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), B = 20 + n + 8;
  const bad = (J.extensionsRequired || []).filter(e => !/^(KHR_mesh_quantization|EXT_texture_webp|KHR_materials_.*)$/.test(e)); if (bad.length) throw new Error('gun.glb: не вмію ' + bad.join(', '));
  function acc(i) {   // → Float32Array (нормовані цілі вже поділені) або Uint32Array для індексів
    const a = J.accessors[i], v = J.bufferViews[a.bufferView], T = CT[a.componentType], c = NC[a.type], sz = T.BYTES_PER_ELEMENT, st = v.byteStride || sz * c, o = B + (v.byteOffset || 0) + (a.byteOffset || 0), idx = a.type === 'SCALAR';
    const out = idx ? new Uint32Array(a.count) : new Float32Array(a.count * c), k = a.normalized ? 1 / NRM[a.componentType] : 1, get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    if (o % sz === 0 && st % sz === 0) { const s = st / sz, src = new T(buf, o, (a.count - 1) * s + c); for (let e = 0, w = 0; e < a.count; e++) for (let x = 0; x < c; x++) out[w++] = src[e * s + x] * k; }
    else for (let e = 0, w = 0; e < a.count; e++) for (let x = 0; x < c; x++) out[w++] = dv[get](o + e * st + x * sz, true) * k;
    return out;
  }
  const img = i => { const t = J.textures[i], m = J.images[(t.extensions && t.extensions.EXT_texture_webp || t).source], v = J.bufferViews[m.bufferView]; return new Blob([new Uint8Array(buf, B + (v.byteOffset || 0), v.byteLength)], { type: m.mimeType }); };
  const mats = (J.materials || []).map(m => { const p = m.pbrMetallicRoughness || {}, T = x => (x ? img(x.index) : null); return { name: m.name || '', col: p.baseColorFactor || [1, 1, 1, 1], metal: p.metallicFactor ?? 1, rough: p.roughnessFactor ?? 1, nscale: m.normalTexture && m.normalTexture.scale || 1, ao: !!m.occlusionTexture, map: T(p.baseColorTexture), orm: T(p.metallicRoughnessTexture), nrm: T(m.normalTexture) }; });
  const nodes = {}, up = {};
  J.nodes.forEach((d, i) => (d.children || []).forEach(c => { up[c] = i; }));
  const local = d => d.matrix ? Float32Array.from(d.matrix) : trs(d.translation || [0, 0, 0], d.rotation || [0, 0, 0, 1], d.scale || [1, 1, 1]);
  J.nodes.forEach((d, i) => {
    let m = local(d); for (let p = up[i]; p !== undefined; p = up[p]) m = mul(new Float32Array(16), local(J.nodes[p]), m);
    nodes[d.name || 'n' + i] = { name: d.name, world: m, parent: up[i] !== undefined ? J.nodes[up[i]].name : null, prims: d.mesh === undefined ? [] : J.meshes[d.mesh].primitives.map(p => ({ pos: acc(p.attributes.POSITION), nrm: acc(p.attributes.NORMAL), uv: p.attributes.TEXCOORD_0 !== undefined ? acc(p.attributes.TEXCOORD_0) : null, idx: p.indices !== undefined ? acc(p.indices) : null, lite: p.extras && p.extras.lite !== undefined ? acc(p.extras.lite) : null, mat: p.material || 0 })) };
  });
  return { nodes, mats };
}

// ── матриці 4×4 (стовпцями, як у GL); усе пише в out, у кадрі нічого не створюється ──
export function mul(o, a, b) {
  for (let c = 0; c < 4; c++) { const x = b[c * 4], y = b[c * 4 + 1], z = b[c * 4 + 2], w = b[c * 4 + 3];
    T4[0] = a[0] * x + a[4] * y + a[8] * z + a[12] * w; T4[1] = a[1] * x + a[5] * y + a[9] * z + a[13] * w; T4[2] = a[2] * x + a[6] * y + a[10] * z + a[14] * w; T4[3] = a[3] * x + a[7] * y + a[11] * z + a[15] * w;
    TM[c * 4] = T4[0]; TM[c * 4 + 1] = T4[1]; TM[c * 4 + 2] = T4[2]; TM[c * 4 + 3] = T4[3]; }
  o.set(TM); return o;
}
const T4 = new Float32Array(4), TM = new Float32Array(16);
export function trs(t, q, s) { const o = new Float32Array(16); return compose(o, t[0], t[1], t[2], q[0], q[1], q[2], q[3], s[0], s[1], s[2]); }
export function compose(o, tx, ty, tz, x, y, z, w, sx, sy, sz) {
  const xx = x * x * 2, yy = y * y * 2, zz = z * z * 2, xy = x * y * 2, xz = x * z * 2, yz = y * z * 2, wx = w * x * 2, wy = w * y * 2, wz = w * z * 2;
  o[0] = (1 - yy - zz) * sx; o[1] = (xy + wz) * sx; o[2] = (xz - wy) * sx; o[3] = 0; o[4] = (xy - wz) * sy; o[5] = (1 - xx - zz) * sy; o[6] = (yz + wx) * sy; o[7] = 0; o[8] = (xz + wy) * sz; o[9] = (yz - wx) * sz; o[10] = (1 - xx - yy) * sz; o[11] = 0; o[12] = tx; o[13] = ty; o[14] = tz; o[15] = 1; return o;
}
// поворот на a навколо осі X/Z, що проходить через точку (x, y, z)
export function rotX(o, a, y, z) { const c = Math.cos(a), s = Math.sin(a); o.fill(0); o[0] = 1; o[5] = c; o[6] = s; o[9] = -s; o[10] = c; o[13] = y - (c * y - s * z); o[14] = z - (s * y + c * z); o[15] = 1; return o; }
export function rotZ(o, a, x, y) { const c = Math.cos(a), s = Math.sin(a); o.fill(0); o[0] = c; o[1] = s; o[4] = -s; o[5] = c; o[10] = 1; o[12] = x - (c * x - s * y); o[13] = y - (s * x + c * y); o[15] = 1; return o; }
export function look(o, ex, ey, ez, rx, ry, rz, ux, uy, uz, fx, fy, fz) {   // вид камери з готовою трійкою (праворуч, вгору, вперед)
  o[0] = rx; o[4] = ry; o[8] = rz; o[12] = -(rx * ex + ry * ey + rz * ez); o[1] = ux; o[5] = uy; o[9] = uz; o[13] = -(ux * ex + uy * ey + uz * ez); o[2] = -fx; o[6] = -fy; o[10] = -fz; o[14] = fx * ex + fy * ey + fz * ez; o[3] = o[7] = o[11] = 0; o[15] = 1; return o;
}
export function persp(o, tx, ty, n, f, cx, cy) { o.fill(0); o[0] = 1 / tx; o[5] = 1 / ty; o[8] = cx || 0; o[9] = cy || 0; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; }
