/* default2/gl.js — найменша обгортка над WebGL2: шейдери збираються паралельно (сторінка не завмирає), текстури, рамки, час відеокарти. */
export function context(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 недоступний');
  return gl;
}
export class Programs {
  constructor(gl, units, blocks) { this.gl = gl; this.units = units; this.blocks = blocks; this.all = []; this.par = gl.getExtension('KHR_parallel_shader_compile'); }
  add(name, vs, fs) {
    const gl = this.gl, p = gl.createProgram(), H = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n';
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, H + s); gl.compileShader(x); gl.attachShader(p, x); return x; };
    const P = { name, p, v: sh(gl.VERTEX_SHADER, vs), f: sh(gl.FRAGMENT_SHADER, fs), u: {} };
    ['aP', 'aN', 'aU'].forEach((a, i) => gl.bindAttribLocation(p, i, a)); gl.linkProgram(p); this.all.push(P); return P;
  }
  async ready() {                                            // чекаємо, поки драйвер збере все у своїх потоках, і лише тоді питаємо стан
    const gl = this.gl;
    if (this.par) for (let i = 0; i < 3000 && this.all.some(P => !P.ok && !gl.getProgramParameter(P.p, this.par.COMPLETION_STATUS_KHR)); i++) await pause(3);
    for (const P of this.all) if (!P.ok) { this.finish(P); await soon(); }
  }
  finish(P) {
    const gl = this.gl;
    if (!gl.getProgramParameter(P.p, gl.LINK_STATUS)) { if (gl.isContextLost()) throw new Error('WebGL втрачено'); throw new Error('шейдер ' + P.name + ': ' + (gl.getShaderInfoLog(P.v) || '') + (gl.getShaderInfoLog(P.f) || '') + (gl.getProgramInfoLog(P.p) || '')); }
    gl.deleteShader(P.v); gl.deleteShader(P.f); gl.useProgram(P.p);
    for (let i = 0, n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(P.p, i), k = a.name.replace('[0]', ''), l = gl.getUniformLocation(P.p, a.name); if (!l) continue; if (k in this.units) gl.uniform1i(l, this.units[k]); else P.u[k] = l; }
    for (const b in this.blocks) { const i = gl.getUniformBlockIndex(P.p, b); if (i !== gl.INVALID_INDEX) gl.uniformBlockBinding(P.p, i, this.blocks[b]); }
    P.ok = true;
  }
}
export const pause = ms => new Promise(r => setTimeout(r, ms));
const ch = new MessageChannel(), qu = []; ch.port1.onmessage = () => { const r = qu.shift(); if (r) r(); };
export const soon = () => new Promise(r => { qu.push(r); ch.port2.postMessage(0); });      // віддати сторінці кадр і продовжити одразу
export async function fence(gl) { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (!s) return; for (let i = 0; i < 500; i++) { if (gl.clientWaitSync(s, 0, 0) !== gl.TIMEOUT_EXPIRED) break; await pause(2); } gl.deleteSync(s); }
const within = (p, ms, what) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('довго: ' + what)), ms); p.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); no(e); }); });
/* картинка з файла. given — обіцянка з уже замовленим файлом (host.js качає його заздалегідь). <link rel=preload> тут не годиться: fetch, що чіпляється до нього,
   поки тіло ще їде, у Chrome обривається або висне (16 з 120 спроб). Не приїхало вчасно — просимо ще раз, далі помилка, і грає старий режим */
export async function bitmap(src, given) {
  const get = cache => fetch(src, { cache }).then(r => { if (!r.ok) throw new Error(r.status + ' ' + src); return r.blob(); }), open = p => p.then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  try { return await within(open(given || get('default')), 12000, src); } catch { return within(open(get('reload')), 15000, src); }
}

export function texture(gl, unit, o) {   // o: { img | w,h, wrap, mips, aniso, fmt }
  const t = gl.createTexture(), G = gl.TEXTURE_2D, w = o.img ? o.img.width : o.w, h = o.img ? o.img.height : o.h;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(G, t); unpack(gl, false);
  gl.texStorage2D(G, o.mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, o.fmt || gl.RGBA8, w, h);
  if (o.img) gl.texSubImage2D(G, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, o.img); if (o.mips && o.img) gl.generateMipmap(G);
  gl.texParameteri(G, gl.TEXTURE_WRAP_S, o.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(G, gl.TEXTURE_WRAP_T, o.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(G, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(G, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (o.aniso) { const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x) gl.texParameterf(G, x.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso, gl.maxA || (gl.maxA = gl.getParameter(x.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))); }
  return { t, w, h };
}
export function unpack(gl, premult) { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premult); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); }

// час відеокарти: по одному запиту на кадр, відповідь приходить за кілька кадрів
export class Timer {
  constructor(gl) { this.gl = gl; this.x = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.free = []; this.live = []; this.log = []; this.on = false; }
  begin() { if (!this.x || !this.on || this.live.length > 8) return; const q = this.free.pop() || this.gl.createQuery(); this.gl.beginQuery(this.x.TIME_ELAPSED_EXT, q); this.cur = q; }
  end() { if (!this.cur) return; this.gl.endQuery(this.x.TIME_ELAPSED_EXT); this.live.push(this.cur); this.cur = null; }
  poll() { const gl = this.gl; if (!this.x) return; while (this.live.length && gl.getQueryParameter(this.live[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.live.shift(), bad = gl.getParameter(this.x.GPU_DISJOINT_EXT), v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; this.free.push(q); if (!bad) this.log.push(v); } }
}
