/* Шарики 3 — карта: розпакувати рамки й збудувати геометрію траси. Працює в окремому потоці (Worker),
   щоб сторінка не завмирала; якщо потоку нема — той самий код виконується просто на сторінці. THREE і DOM тут не потрібні. */
(function (root) {
  // файл: 'MBP1' · u32 довжина заголовка · заголовок JSON · смуги байтів (числа лежать площинами). Пише tools/mb3_pack.mjs, без втрат
  function unpack(buf) {
    const B = new Uint8Array(buf), hn = new DataView(buf).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(B.subarray(8, 8 + hn))), D = 8 + hn;
    if (B[0] !== 77 || B[1] !== 66 || B[2] !== 80 || h.v !== 1) throw new Error('не той файл карти');
    const strip = ([at, n, planes]) => { const r = new Int32Array(n); for (let q = 0; q < planes; q++) { const o = D + at + q * n, sh = q * 8; for (let i = 0; i < n; i++) r[i] |= B[o + i] << sh; } return r; };
    // цілі × 10⁴, друга різниця: ділення дає рівно те саме число, що й у початковому json
    const nums = s => { const r = strip(s), out = new Array(r.length); let p = 0, d = 0; for (let i = 0; i < r.length; i++) { const z = r[i]; d += z >>> 1 ^ -(z & 1); p += d; out[i] = p / 1e4; } return out; };
    const walk = v => {
      if (Array.isArray(v)) return v.map(walk);
      if (!v || typeof v !== 'object') return v;
      if (v.$) { if (!v.w) return nums(v.$); const c = v.$.map(nums); return c[0].map((_, i) => c.map(a => a[i])); }
      const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k]); return o;
    };
    return walk(h.map);
  }
  // нормалі й розгортка — у коротких числах: удвічі менше памʼяті відеокарти
  function compact(g) {
    for (const p of g.parts) { const n = p.N.length / 3, N = new Int8Array(n * 4), L = new Uint16Array(n * 2); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) N[i * 4 + k] = Math.round(p.N[i * 3 + k] * 127); L[i * 2] = Math.round(p.L[i * 2] * 65535); L[i * 2 + 1] = Math.round(p.L[i * 2 + 1] * 65535); } p.N = N; p.L = L; }
    return g;
  }
  function make(buf, id) {
    const j = unpack(buf), map = root.MB2Core.loadMap(j), spec = root.MB3Specs[id], geo = compact(root.MB3Geo.build(map, spec)), g = spec.glass ? spec.glass(map) : () => false;
    map.glassy = Uint8Array.from({ length: map.n }, (_, i) => g(i) ? 1 : 0); map.fl = geo.fl; map.flZ = geo.flZ; geo.fl = geo.flZ = geo.fix = null;
    const raw = {}; for (const k of Object.keys(j)) if (k !== 'frames' && k !== 'paths') raw[k] = j[k]; map.raw = raw;   // рамки вже лежать у map
    return { map, geo };
  }
  root.MB3Map = { unpack, make };
  if (typeof document === 'undefined' && typeof importScripts === 'function') {
    const q = location.search; importScripts('mb2-core.js' + q, 'mb3-geo.js' + q, 'mb3-specs.js' + q, 'mb3-specs2.js' + q);
    onmessage = e => { try { const r = make(e.data.buf, e.data.id), t = new Set(); for (const p of r.geo.parts) for (const k of 'PNALI') t.add(p[k].buffer); for (const k of Object.keys(r.map)) if (ArrayBuffer.isView(r.map[k])) t.add(r.map[k].buffer); postMessage({ id: e.data.id, r }, [...t]); } catch (x) { postMessage({ id: e.data.id, err: String(x && x.message || x) }); } };
  }
})(typeof window !== 'undefined' ? window : globalThis);
