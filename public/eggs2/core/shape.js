// Egg Guys 2 — відстань до деталі формулою (SDF) і напрям від неї. Точка — в місцевих координатах деталі; g — куди писати нормаль.
const H = Math.sqrt(3) / 2;
// Загальний хвіст: до трьох «осей» q (мінус — усередині) з нормалями по осях; e — радіус фаски.
function edge(q0, q1, q2, e, k) {
  const a = q0 > 0 ? q0 : 0, b = q1 > 0 ? q1 : 0, c = q2 > 0 ? q2 : 0;
  if (a + b + c > 0) { const l = Math.sqrt(a * a + b * b + c * c); k[0] = a / l; k[1] = b / l; k[2] = c / l; return l - e; }
  k[0] = k[1] = k[2] = 0; if (q0 >= q1 && q0 >= q2) { k[0] = 1; return q0 - e; } if (q1 >= q2) { k[1] = 1; return q1 - e; } k[2] = 1; return q2 - e;
}
const K = new Float64Array(3);
export function sd(p, x, y, z, g) {
  switch (p.k) {
    case 'box': { const s = p.s, e = p.e, d = edge(Math.abs(x) - s[0] + e, Math.abs(y) - s[1] + e, Math.abs(z) - s[2] + e, e, K); g[0] = x < 0 ? -K[0] : K[0]; g[1] = y < 0 ? -K[1] : K[1]; g[2] = z < 0 ? -K[2] : K[2]; return d; }
    case 'cyl': { const r = Math.sqrt(x * x + z * z) || 1e-9, d = edge(r - p.R + p.e, Math.abs(y) - p.h + p.e, -1e9, p.e, K); g[0] = K[0] * x / r; g[1] = y < 0 ? -K[1] : K[1]; g[2] = K[0] * z / r; return d; }
    case 'hex': {                                                  // вершина в −Z, грані — у ±X
      let u = Math.abs(x), v = Math.abs(z); const ap = p.R * H - p.e, t = u * .5 + v * H; let nx = 1, nz = 0, d0 = u - ap, off = Math.abs(v) - ap / H * .5;
      if (t > u) { nx = .5; nz = H; d0 = t - ap; off = Math.abs(u * H - v * .5) - ap / H * .5; }
      let q = d0; if (d0 > 0 && off > 0) { q = Math.hypot(d0, off); const s = (t > u ? (u * H - v * .5) : v) < 0 ? -1 : 1, tx = t > u ? H : 0, tz = t > u ? -.5 : 1; nx = (nx * d0 + tx * s * off) / q; nz = (nz * d0 + tz * s * off) / q; }
      const d = edge(q, Math.abs(y) - p.h + p.e, -1e9, p.e, K); g[0] = K[0] * (x < 0 ? -nx : nx); g[1] = y < 0 ? -K[1] : K[1]; g[2] = K[0] * (z < 0 ? -nz : nz); return d;
    }
    case 'cap': { const dy = y - (y > p.h ? p.h : y < -p.h ? -p.h : y), l = Math.sqrt(x * x + dy * dy + z * z) || 1e-9; g[0] = x / l; g[1] = dy / l; g[2] = z / l; return l - p.R; }
    case 'sph': { const l = Math.sqrt(x * x + y * y + z * z) || 1e-9; g[0] = x / l; g[1] = y / l; g[2] = z / l; return l - p.R; }
    case 'tor': { const r = Math.sqrt(x * x + z * z) || 1e-9, a = r - p.R, l = Math.sqrt(a * a + y * y) || 1e-9; g[0] = a / l * x / r; g[1] = y / l; g[2] = a / l * z / r; return l - p.q; }
    case 'arc': {                                                  // сектор кільця: середина дивиться в −Z
      const r = Math.sqrt(x * x + z * z) || 1e-9, th = Math.atan2(x, -z), sg = th < 0 ? -1 : 1, full = p.a >= Math.PI - 1e-6, m = (p.R0 + p.R1) / 2, w = (p.R1 - p.R0) / 2, e = p.e;
      const ca = Math.cos(p.a), sa = Math.sin(p.a), out = !full && Math.abs(th) > p.a; let al = r, pe = -1e9;
      if (!full) { const X = Math.abs(x), Z = -z; pe = X * ca - Z * sa; if (out) al = X * sa + Z * ca; else if (Math.abs(th) < p.a - 1.5) pe = -1e9; if (out && pe < 0) pe = 1e-6; }
      const d = edge(Math.abs(al - m) - w + e, Math.abs(y) - p.h + e, pe + (pe > -1e8 ? e : 0), e, K), s = al < m ? -1 : 1; let ux = x / r, uz = z / r; if (out) { ux = sg * sa; uz = -ca; }
      g[0] = K[0] * s * ux + K[2] * sg * ca; g[1] = y < 0 ? -K[1] : K[1]; g[2] = K[0] * s * uz + K[2] * sa; return d;
    }
  }
  return 1e9;
}
// Півгабарити в місцевих координатах
export function half(p) {
  switch (p.k) { case 'box': return p.s; case 'cyl': case 'hex': return [p.R, p.h, p.R]; case 'cap': return [p.R, p.h + p.R, p.R]; case 'sph': return [p.R, p.R, p.R]; case 'tor': return [p.R + p.q, p.q, p.R + p.q]; default: return [p.R1, p.h, p.R1]; }
}
