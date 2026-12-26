/* render/layers.js — масив текстур, шари якого малюються на канвасі просто у відеопам'ять (без копій у пам'яті процесора).
   premul: колір, помножений на прозорість, — тоді зменшені копії напису не темніють по краях. */
const T3 = window.THREE;
export function layerTexture(renderer, w, h, n, { premul = false, aniso = 8, wrapS = T3.ClampToEdgeWrapping, wrapT = T3.ClampToEdgeWrapping } = {}) {
  const t = new T3.DataArrayTexture(null, w, h, n), gl = renderer.getContext(), st = renderer.state; t.format = T3.RGBAFormat; t.type = T3.UnsignedByteType; t.colorSpace = T3.NoColorSpace; t.wrapS = wrapS; t.wrapT = wrapT; t.minFilter = T3.LinearMipmapLinearFilter; t.magFilter = T3.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(aniso, AN); t.source.dataReady = false; t.needsUpdate = true; renderer.initTexture(t);
  const id = renderer.properties.get(t).__webglTexture, bind = () => { st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D_ARRAY, id); };
  return { t,
    // row — з якого рядка картинки починається шар (для стрічок «шар під шаром»)
    put(k, src, row = 0) { bind(); st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4); if (row) gl.pixelStorei(gl.UNPACK_SKIP_ROWS, row); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, src); if (row) gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); },
    done() { bind(); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); return t; } };
}
let AN = 16; export const maxAniso = v => { AN = v; };   // телефонам — слабша фільтрація
export const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export const breath = () => { let t = performance.now(); return async (ms = 8) => { if (performance.now() - t > ms) { await new Promise(r => setTimeout(r, 0)); t = performance.now(); } }; };   // довга робота шматками: сторінка встигає малюватись
// картинку розпаковуємо не в головному потоці: decode() — усюди, ImageBitmap — у Chrome (решта браузерів вантажить його у відеопам'ять по-своєму, там — старий надійний шлях через канвас)
export const image = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => res(i)); i.onerror = () => rej(new Error('не завантажилось: ' + url)); i.src = url; });
const BMP = typeof createImageBitmap === 'function' && /Chrom(e|ium)\//.test(navigator.userAgent);
export const strip = (url, solid = true) => !BMP ? image(url) : fetch(url).then(r => { if (!r.ok) throw new Error('не завантажилось: ' + url); return r.blob(); }).then(b => createImageBitmap(b, { premultiplyAlpha: solid ? 'none' : 'premultiply', colorSpaceConversion: 'none' })).then(m => { m.solid = solid; return m; });
// картинка-стрічка «шар під шаром» → масив. Прозорі шари (solid = false) завжди йдуть через канвас: він гасить колір під прозорими місцями, а без цього листя дістає світлу облямівку
export async function stripTexture(renderer, im, n, o = {}) {
  const s = im.width, L = layerTexture(renderer, s, s, n, Object.assign({ wrapS: T3.RepeatWrapping, wrapT: T3.RepeatWrapping, aniso: 16 }, o)), rest = breath();
  if (im.solid) { for (let k = 0; k < n; k++) { L.put(k, im, k * s); await rest(); } im.close(); return L.done(); }
  const c = canvas(s, s), x = c.getContext('2d'); for (let k = 0; k < n; k++) { x.clearRect(0, 0, s, s); x.drawImage(im, 0, k * s, s, s, 0, 0, s, s); L.put(k, c); await rest(); } if (im.close) im.close(); return L.done();
}
// нормалі збережено сірим (ліва половина картинки — x, права — y): збираємо їх у червоний і зелений канали
export async function normalTexture(renderer, im, n) { const rest = breath(), s = im.width / 2, L = layerTexture(renderer, s, s, n, { wrapS: T3.RepeatWrapping, wrapT: T3.RepeatWrapping, aniso: 16 }), c = canvas(s, s), d = canvas(s, s), half = (x, k, sx, col) => { x.globalCompositeOperation = 'copy'; x.drawImage(im, sx, k * s, s, s, 0, 0, s, s); x.globalCompositeOperation = 'multiply'; x.fillStyle = col; x.fillRect(0, 0, s, s); }, xc = c.getContext('2d'), xd = d.getContext('2d'); for (let k = 0; k < n; k++) { half(xc, k, 0, '#f00'); half(xd, k, s, '#0f0'); xc.globalCompositeOperation = 'lighter'; xc.drawImage(d, 0, 0); L.put(k, c); await rest(); } return L.done(); }
