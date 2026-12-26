/* ══════════════════════════════════════════════════════════════
   render/worldlod.js — Flock: багато однакових нерухомих речей (дерева, стовпи, меблі, коробки) одним викликом малювання на рівень деталізації.
   Сам відкидає те, чого не видно (клітинки 32 м → окремі речі), сам вибирає рівень за відстанню, сам пакує видимі у буфер. Без сміття в кадрі.
     const F = new Flock({ n, x, y, z, yaw, scale, va, r, h, lods: [{ geo, mat, cast, far }, …], fade })
        x, y, z, yaw, scale, va — масиви на n речей (scale, va можна не давати); r, h — радіус і висота речі при scale 1 (для відсікання)
        lods — від найдетальнішого: geo — BufferGeometry, mat — матеріал основного кадру, cast — castMat() або null (не кидає тіні), far — до якої відстані цей рівень, м
     F.group, F.cast — додати у part.group / part.cast;    у part.update(V, view) викликати F.cull(view)
   У вершинному шейдері: in vec4 aI (x, y, z, yaw), in vec4 aJ (scale, va, випадкове 0…1, плавність зміни рівня 0…1);   vec3 P = place(position, aI, aJ.x), N = rotY(normal, aI.w);
   ══════════════════════════════════════════════════════════════ */
const T3 = window.THREE, { floor, max, min, sqrt, sin } = Math, CS = 32;

export class Flock {
  constructor({ n, x, y, z, yaw = null, scale = null, va = null, r = 1, h = 2, lods, cap = n, name = 'flock', order = 0, castFar = 1e9, keep = null, seed = null }) {
    this.n = n; this.lods = lods; this.name = name; this.group = new T3.Group(); this.cast = new T3.Group(); this.group.name = this.cast.name = name; this.castFar = castFar; const D = this.D = new Float32Array(n * 8), R = this.R = new Float32Array(n * 2);
    // клітинки 32 м: речі однієї клітинки лежать підряд
    const key = new Int32Array(n), id = Array.from({ length: n }, (_, i) => i); for (let i = 0; i < n; i++) key[i] = floor((z[i] + 512) / CS) * 4096 + floor((x[i] + 512) / CS); id.sort((a, b) => key[a] - key[b] || a - b); this.id = Int32Array.from(id); const C = []; let last = -1;
    id.forEach((i, k) => { const s = scale ? scale[i] : 1, o = k * 8, q = sin(i * 12.9898 + x[i] * 78.233) * 43758.5453; D[o] = x[i]; D[o + 1] = y[i]; D[o + 2] = z[i]; D[o + 3] = yaw ? yaw[i] : 0; D[o + 4] = s; D[o + 5] = va ? va[i] : 0; D[o + 6] = seed ? seed[i] : q - floor(q); D[o + 7] = 1; const rr = (typeof r === 'number' ? r : r[i]) * s, hh = (typeof h === 'number' ? h : h[i]) * s; R[k * 2] = sqrt(rr * rr + hh * hh / 4); R[k * 2 + 1] = hh / 2;
      if (key[i] !== last) { last = key[i]; C.push([k, k, 1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); } const c = C[C.length - 1]; c[1] = k + 1; c[2] = min(c[2], x[i] - rr); c[3] = min(c[3], y[i]); c[4] = min(c[4], z[i] - rr); c[5] = max(c[5], x[i] + rr); c[6] = max(c[6], y[i] + hh); c[7] = max(c[7], z[i] + rr); }); this.C = Float32Array.from(C.flat()); this.nc = C.length;
    // по буферу на рівень: окремо для кадру й окремо для тіні (їх набирають різні камери)
    const mk = (l, m, g) => { const b = new T3.InstancedInterleavedBuffer(new Float32Array(cap * 8), 8, 1); b.setUsage(T3.DynamicDrawUsage); const q = new T3.InstancedBufferGeometry(); for (const k in l.geo.attributes) q.setAttribute(k, l.geo.attributes[k]); q.setIndex(l.geo.index); q.setAttribute('aI', new T3.InterleavedBufferAttribute(b, 4, 0)); q.setAttribute('aJ', new T3.InterleavedBufferAttribute(b, 4, 4)); q.instanceCount = 0; const o = new T3.Mesh(q, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order; o.name = name; g.add(o); return { b, q, o, a: b.array, k: 0, u: { start: 0, count: 0 } }; };
    this.main = lods.map(l => mk(l, l.mat, this.group)); this.shad = lods.map(l => l.cast ? mk(l, l.cast, this.cast) : null); this.keep = keep;   // keep(i) — додатковий відбір (номер речі)
  }
  /* view.pass: 0 — кадр, 1 — карта острова (усе, найгрубіший рівень із тінню), 2 і 3 — рухомі квадрати */
  cull(view) {
    const { D, R, C, nc, lods, keep, id } = this, L = view.pass ? this.shad : this.main, nl = lods.length, P = view.planes, ex = view.x, ey = view.y, ez = view.z, bake = view.pass === 1, lk = view.lod, big = view.pass > 1 ? this.castFar : 1e9; for (let l = 0; l < nl; l++) if (L[l]) L[l].k = 0; const FAR = bake ? 1e9 : min(lods[nl - 1].far * lk, big);
    for (let c = 0; c < nc; c++) { const o = c * 8, x0 = C[o + 2], y0 = C[o + 3], z0 = C[o + 4], x1 = C[o + 5], y1 = C[o + 6], z1 = C[o + 7]; const dx = max(x0 - ex, 0, ex - x1), dz = max(z0 - ez, 0, ez - z1); if (dx * dx + dz * dz > FAR * FAR) continue;
      let inside = true, out = false; for (let p = 0; p < 6; p++) { const q = P[p], nx = q.normal.x, ny = q.normal.y, nz = q.normal.z, w = q.constant; if (nx * (nx > 0 ? x1 : x0) + ny * (ny > 0 ? y1 : y0) + nz * (nz > 0 ? z1 : z0) + w < 0) { out = true; break; } if (inside && nx * (nx > 0 ? x0 : x1) + ny * (ny > 0 ? y0 : y1) + nz * (nz > 0 ? z0 : z1) + w < 0) inside = false; } if (out) continue;
      for (let i = C[o], e = C[o + 1]; i < e; i++) { const s = i * 8, x = D[s], y = D[s + 1], z = D[s + 2]; if (!inside) { const r = R[i * 2], cy = y + R[i * 2 + 1]; let ok = true; for (let p = 0; p < 6; p++) { const q = P[p]; if (q.normal.x * x + q.normal.y * cy + q.normal.z * z + q.constant < -r) { ok = false; break; } } if (!ok) continue; }
        if (keep && !keep(id[i], view)) continue; let l = 0; if (bake) { l = nl - 1; while (l > 0 && !L[l]) l--; } else { const ax = x - ex, ay = y - ey, az = z - ez, d = sqrt(ax * ax + ay * ay + az * az) / lk; while (l < nl && d > lods[l].far) l++; if (l >= nl) continue; } const T = L[l]; if (!T) continue; const a = T.a; let k = T.k * 8; if (k >= a.length) continue; T.k++; a[k++] = x; a[k++] = y; a[k++] = z; a[k++] = D[s + 3]; a[k++] = D[s + 4]; a[k++] = D[s + 5]; a[k++] = D[s + 6]; a[k] = 1; } }
    for (let l = 0; l < nl; l++) { const T = L[l]; if (!T) continue; T.q.instanceCount = T.k; T.o.visible = T.k > 0; if (T.k) { T.u.count = T.k * 8; const b = T.b; b.updateRanges.length = 0; b.updateRanges.push(T.u); b.needsUpdate = true; } }
  }
  dispose() { for (const T of [...this.main, ...this.shad]) if (T) T.q.dispose(); }
}
