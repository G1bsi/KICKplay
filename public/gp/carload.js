/* carload.js — читає модель боліда: car.json (опис) + car.pack.bin (ті самі байти, що в car.bin від blender/gp_car.py, але переставлені для кращого gzip — tools/gp_car_lite.mjs).
   Вершина — 20 байтів: int16 x,y,z,0 (метри = значення × scale) · int8 nx,ny,nz,0 · uint16 u,v · uint8 ao, mat, zone, misc.
   Повертає { geo: { L0_body: BufferGeometry, … }, meta: car.json }. Атрибути: position (уже в одиницях scale — множити в шейдері на uCarScale), normal, uv, aData. */
// car.pack.bin → пам'ять точно як у car.bin: 20 смуг байтів вершини (різниці), далі три смуги індексів (різниці, «зигзаг»)
export function unpackCar(meta, pack) {
  const Q = Object.values(meta.meshes), size = Math.max(...Q.map(q => Math.max(q.vo + q.v * 20, q.io + q.i * (q.wide ? 4 : 2)))), A = new Uint8Array(pack), out = new ArrayBuffer(size + 3 & ~3), B = new Uint8Array(out); let at = 0;
  for (const q of Q) {
    const n = q.v, m = q.i; for (const c of [0, 2, 4, 6, 12, 14]) { const lo = at + c * n, hi = lo + n; let p = 0; for (let i = 0, o = q.vo + c; i < n; i++, o += 20) { p = p + A[lo + i] + (A[hi + i] << 8) & 65535; B[o] = p; B[o + 1] = p >> 8; } }
    for (const c of [8, 9, 10, 11, 16, 17, 18, 19]) { const a = at + c * n; let p = 0; for (let i = 0, o = q.vo + c; i < n; i++, o += 20) B[o] = p = p + A[a + i] & 255; } at += n * 20;
    const I = q.wide ? new Uint32Array(out, q.io, m) : new Uint16Array(out, q.io, m); let p = 0; for (let i = 0; i < m; i++) { const z = A[at + i] | A[at + m + i] << 8 | A[at + 2 * m + i] << 16; I[i] = p += z >>> 1 ^ -(z & 1); } at += m * 3;
  }
  return out;
}
export async function loadCar(base = '/assets/gp/', v = '', name = 'car') {   // name = 'car-lite' — без найдетальнішої сітки (телефони)
  const T3 = window.THREE, [meta, pack] = await Promise.all([fetch(base + name + '.json' + v).then(r => r.json()), fetch(base + name + '.pack.bin' + v).then(r => r.arrayBuffer())]), bin = unpackCar(meta, pack), geo = {};
  for (const [key, m] of Object.entries(meta.meshes)) {
    const g = new T3.BufferGeometry(), n = m.v, P = new T3.InterleavedBuffer(new Int16Array(bin, m.vo, n * 10), 10);
    const N = new T3.InterleavedBuffer(new Int8Array(bin, m.vo, n * 20), 20), U = new T3.InterleavedBuffer(new Uint16Array(bin, m.vo, n * 10), 10), D = new T3.InterleavedBuffer(new Uint8Array(bin, m.vo, n * 20), 20);
    g.setAttribute('position', new T3.InterleavedBufferAttribute(P, 3, 0, false)); g.setAttribute('normal', new T3.InterleavedBufferAttribute(N, 3, 8, true));
    g.setAttribute('uv', new T3.InterleavedBufferAttribute(U, 2, 6, true)); g.setAttribute('aData', new T3.InterleavedBufferAttribute(D, 4, 16, false));
    g.setIndex(new T3.BufferAttribute(m.wide ? new Uint32Array(bin, m.io, m.i) : new Uint16Array(bin, m.io, m.i), 1));
    g.boundingSphere = new T3.Sphere(new T3.Vector3(0, 0.5, 0), 3.2); geo[key] = g;
  }
  return { geo, meta };
}
