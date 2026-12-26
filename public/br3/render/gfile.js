/* render/gfile.js — розбирає файл сіток BR3G (SPEC 11.4) у звичайні масиви. Без THREE і DOM: ним користуються і гра, і інструменти.
     const F = readG(arrayBuffer)            F.J — JSON файла, F.m[ім'я] = { n, P (м), N i8×4, U u16×2, B u8×4 (кістка0, кістка1, вага, маска), M u8×4 (тінь, матеріал, —, —), I }
   Два види запису: старий — вершина 24 байти підряд; J.z = 1 (пише writeG) — ті самі числа, але каналами: різниці із сусідньою вершиною, молодші й старші байти окремо, індекси — від найновішої вершини.
   Рівень деталізації може брати вершини іншої сітки: of — її ім'я (перші v вершин), у файлі лише індекси, s — з якої вершини почати лік.
   Після gzip це вдвічі менше, а розпаковується за кілька мілісекунд. */
export function readG(ab) {
  const d = new DataView(ab), jl = d.getUint32(4, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 8, jl))), base = 8 + jl, m = {}, k = J.scale;
  for (const name in J.meshes) {
    const q = J.meshes[name], n = q.v, h = q.of ? m[q.of] : null, P = h ? h.P.subarray(0, n * 3) : new Float32Array(n * 3), N = h ? h.N.subarray(0, n * 4) : new Int8Array(n * 4), U = h ? h.U.subarray(0, n * 2) : new Uint16Array(n * 2), B = h ? h.B.subarray(0, n * 4) : new Uint8Array(n * 4), M = h ? h.M.subarray(0, n * 4) : new Uint8Array(n * 4); let I;
    if (J.z) {
      const S = new Uint8Array(ab, base + q.o, (h ? 0 : n * 21) + q.i * 2); let o = 0;
      const wide = (put, w) => { let v = 0; for (let i = 0; i < n; i++) { const z = S[o + i] | S[o + n + i] << 8; v = v + (z >>> 1 ^ -(z & 1)) & 65535; put(i, v); } o += n * 2; }, thin = (a, c, w) => { let v = 0; for (let i = 0; i < n; i++) { v = v + S[o + i] & 255; a[i * w + c] = v; } o += n; };
      if (!h) { for (let c = 0; c < 3; c++) wide((i, v) => { P[i * 3 + c] = (v << 16 >> 16) * k; }); for (let c = 0; c < 2; c++) wide((i, v) => { U[i * 2 + c] = v; }); for (let c = 0; c < 3; c++) thin(N, c, 4); for (let c = 0; c < 4; c++) thin(B, c, 4); for (let c = 0; c < 4; c++) thin(M, c, 4); }
      const t = q.i; I = n > 65535 ? new Uint32Array(t) : new Uint16Array(t); let top = q.s || 0; for (let i = 0; i < t; i++) { const z = S[o + i] | S[o + t + i] << 8; I[i] = z ? top - z : top++; }
    } else {
      const s16 = new Int16Array(ab, base + q.vo, n * 12), u16 = new Uint16Array(ab, base + q.vo, n * 12), u8 = new Uint8Array(ab, base + q.vo, n * 24);
      for (let i = 0; i < n; i++) { const a = i * 12, b = i * 24, c = i * 4; P[i * 3] = s16[a] * k; P[i * 3 + 1] = s16[a + 1] * k; P[i * 3 + 2] = s16[a + 2] * k; N[c] = u8[b + 8]; N[c + 1] = u8[b + 9]; N[c + 2] = u8[b + 10]; U[i * 2] = u16[a + 6]; U[i * 2 + 1] = u16[a + 7]; for (let j = 0; j < 4; j++) { B[c + j] = u8[b + 16 + j]; M[c + j] = u8[b + 20 + j]; } }
      I = q.wide ? new Uint32Array(ab, base + q.io, q.i) : new Uint16Array(ab, base + q.io, q.i);
    }
    m[name] = { n, P, N, U, B, M, I };
  }
  return { J, m };
}
