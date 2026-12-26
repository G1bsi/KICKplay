/* Шарики 3 — що й де будувати на кожній карті (вхід для mb3-geo.js). Однаковий код у грі й у tools/mb3_dump.mjs. */
(function (root) {
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], PI = Math.PI;
  // стартовий контейнер: скло, стійки, верхня рама; дно-ворота — окрема деталь (зникає на старті)
  function startBox(K) {
    const B = K.map.box, c = B.c, H = B.half, h = B.h, q = H + 0.3;
    K.box('gate', [c[0], c[1] - 0.2, c[2]], X, Y, Z, q, 0.2, q, { tx: 1 });
    for (const [x, z, ex] of [[0, q - 0.15, X], [0, -q + 0.15, X], [q - 0.15, 0, Z], [-q + 0.15, 0, Z]]) K.box('glass', [c[0] + x, c[1] + h / 2, c[2] + z], ex, Y, ex === X ? Z : X, H, h / 2, 0.06, { tx: 2 });
    for (const x of [-1, 1]) for (const z of [-1, 1]) K.box('metal', [c[0] + x * q, c[1] + h / 2, c[2] + z * q], X, Y, Z, 0.24, h / 2 + 0.3, 0.24, { tx: 0.5 });
    for (const y of [-0.2, h]) for (const s of [-1, 1]) { K.box('metal', [c[0], c[1] + y, c[2] + s * q], X, Y, Z, q - 0.24, 0.15, 0.15, { tx: 0.8 }); K.box('metal', [c[0] + s * q, c[1] + y, c[2]], X, Y, Z, 0.15, 0.15, q - 0.24, { tx: 0.8 }); }
  }
  const lead = f => [f[0], 0, f[2]];
  // квадратний фініш (вежі, зима): дно, борти, світна кромка
  function finishBox(K, R, Hh, o) {
    const m = K.map, b = m.bowl.c, i = m.endIdx * 3, l = Math.hypot(m.ft[i], m.ft[i + 2]) || 1, t = [m.ft[i] / l, 0, m.ft[i + 2] / l], s = [-t[2], 0, t[0]];
    K.box('finish', [b[0], b[1] - 0.15, b[2]], t, Y, s, R, 0.15, R, { tx: 0.2, kind: 7, mark: 1, only: (a, g) => a === 1 && g > 0 });
    K.box('out', [b[0], b[1] - 0.42, b[2]], t, Y, s, R + 0.5, 0.25, R + 0.5, { tx: 0.8 });
    for (const [a, g] of [[t, 1], [s, 1], [s, -1]]) { const e = a === t ? s : t, c = [0, 1, 2].map(k => b[k] + a[k] * g * (R + 0.25)); c[1] += Hh / 2; K.box('wall', c, a, Y, e, 0.25, Hh / 2, R + 0.5, { tx: 0.25 }); K.box('glow', [c[0], c[1] + Hh / 2 + 0.09, c[2]], a, Y, e, 0.27, 0.09, R + 0.52, { tx: 1 }); }
    for (const g of [1, -1]) { const w = K.map.W[K.map.endIdx] + 0.35, hw = (R - w) / 2; if (hw < 0.2) continue; const c = [0, 1, 2].map(k => b[k] - t[k] * (R + 0.25) + s[k] * g * (w + hw)); c[1] += Hh / 2; K.box('wall', c, t, Y, s, 0.25, Hh / 2, hw + 0.25, { tx: 0.25 }); K.box('glow', [c[0], c[1] + Hh / 2 + 0.09, c[2]], t, Y, s, 0.27, 0.09, hw + 0.26, { tx: 1 }); }
  }
  // бики-опори: товсті, підпирають жолоб знизу й тонуть у хмарах
  function piers(K, o) {
    const m = K.map, used = [];
    for (let k = 0; k < m.pa.length; k++) for (let i = m.pa[k] + (o.from || 20); i < m.pb[k] - 12; i++) {
      const p = K.at(i, 0, 0), W = m.W[i], c = [p[0], p[1], p[2]];
      if (used.some(q => Math.hypot(q[0] - c[0], q[2] - c[2]) < o.step)) continue;
      // під биком не має бути іншої доріжки
      let ok = true; for (let q = 0; q < m.n && ok; q += 2) if (m.fp[q * 3 + 1] < c[1] - 3 && Math.hypot(m.fp[q * 3] - c[0], m.fp[q * 3 + 2] - c[2]) < m.W[q] + 3.2) ok = false;
      if (m.bowl && Math.hypot(m.bowl.c[0] - c[0], m.bowl.c[2] - c[2]) < 14) ok = false;
      if (!ok || !o.ok(i, m, k)) continue; used.push(c);
      o.make(K, i, c, W);
    }
    return used.length;
  }

  const vec = { add: (a, b, k) => a.map((v, i) => v + b[i] * k), nrm: a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] };
  // вирва під контейнером: чаша, борт зі склом, оболонка
  function funnel(K, o) {
    const F = K.map.funnel.c, p = K.map.funnel.prof, R = p[p.length - 1][0], y1 = p[p.length - 2][1], y2 = p[p.length - 1][1], r0 = p[0][0];
    K.lathe('bowl', F, p.slice(0, -1), 96, -1, { tx: 0.3 });
    K.lathe('lip', F, [[R, y1], [R + 0.02, y1 + 0.2], [R + 0.2, y1 + 0.32], [R + 0.4, y1 + 0.2], [R + 0.45, y1]], 96, 1, { tx: 0.5, kind: 1 });
    const sh = [[r0 + 0.4, 0]]; for (let k = 1; k < p.length - 1; k++) sh.push([p[k][0] + 0.45, p[k][1] - 0.5]); sh.push([R + 0.45, y1]);
    K.lathe('out', F, sh, 96, 1, { tx: 0.6 }); K.lathe('glass', F, [[R + 0.1, y1 + 0.3], [R + 0.1, y2]], 96, -1, { tx: 1.5 });
    K.lathe('metal', F, tube(R + 0.1, y2 + 0.05, 0.16), 96, 1, { tx: 0.6 });
  }
  let sd = 7; const rnd = (a, b) => { sd = (sd * 16807) % 2147483647; return a + (b - a) * (sd / 2147483647); };

  const SPECS = {
    neon: {
      atlasW: 1024, texel: 0.17, texelS: 0.2, rib: 4, ribD: 0.12, back: 0.76,
      // на витках спіралі стінки скляні: лідера не ховає край, хоч би де стояла камера
      glass: m => { const t = m.raw.tower; return i => i > 415 && i < 790 && Math.abs(Math.hypot(m.fp[i * 3] - t.c[0], m.fp[i * 3 + 2] - t.c[2]) - t.hr) < 2.5; },
      extra(K) {
        const m = K.map, t = m.raw.tower, b = m.bowl, P = b.prof, R = P[P.length - 1][0], yt = P[P.length - 1][1];
        startBox(K); funnel(K); startRail(K);
        // вежа всередині спіралі: темне скло з вікнами, світлові пояси
        K.lathe('tower', [t.c[0], -70, t.c[2]], [[t.r + 0.9, 0], [t.r + 0.9, 62], [t.r - 0.1, 64], [t.r - 0.1, 96], [t.r - 0.9, 97.5], [t.r - 0.9, 101], [0, 101.4]], 48, 1, { tx: 0.5, kind: 8, top: 30 });
        for (const y of [-6, 0, 6.7, 13.4, 20, 26]) K.lathe('glow', [t.c[0], y, t.c[2]], [[t.r - 0.08, -0.07], [t.r + 0.06, -0.07], [t.r + 0.06, 0.07], [t.r - 0.08, 0.07]], 48, 1, { tx: 0.6 });
        K.lathe('metal', [t.c[0], 31.3, t.c[2]], [[0.3, 0], [0.12, 1], [0.05, 9], [0, 9.2]], 10, 1, { tx: 0.4 });
        // фінішна чаша
        K.lathe('finish', b.c, P, 96, -1, { tx: 0.17, planar: 1, mark: 1, kind: 7 });
        K.lathe('lip', b.c, [[R, yt], [R + 0.02, yt + 0.18], [R + 0.2, yt + 0.3], [R + 0.38, yt + 0.18], [R + 0.4, yt]], 96, 1, { tx: 0.4, kind: 1 });
        K.lathe('out', b.c, [[0, -0.5], [5.2, -0.3], [9.1, 0.8], [R + 0.4, 3.1], [R + 0.4, yt]], 96, 1, { tx: 0.6 });
        K.lathe('stone', [b.c[0], b.c[1] - 66, b.c[2]], [[2.2, 0], [2.2, 60], [4.6, 65.6]], 32, 1, { tx: 0.8, kind: 8, top: b.c[1] });
        K.count = piers(K, { step: 30, from: 30, ok: i => i < 400, make: (K, i, c, W) => pierStone(K, i, c, W * 0.6) });
      },
    },
    // «Зима» — санна траса в синю годину
    winter: {
      atlasW: 2048, texel: 0.2, texelS: 0.22, rib: 5, ribD: 0.14, ribW: 0.16,
      round: m => Math.round(m.startRound / m.ds),
      cont: k => k === 1 ? 2 : k === 3 ? 1 : 0,
      kind: (m, k) => { return k === 2 ? 12 : k === 1 ? 13 : 0; },
      extra(K) {
        const m = K.map, P = m.raw.parts, b = m.bowl.c, fr = i => [m.fr, m.fu, m.ft].map(a => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]); sd = 11; const U3 = Y;
        roundStart(K); startBox(K); funnel(K);
        const plan = i => { const o = i * 3, l = Math.hypot(m.ft[o], m.ft[o + 2]) || 1; const t = [m.ft[o] / l, 0, m.ft[o + 2] / l]; return [t, [-t[2], 0, t[0]]]; };
        const near = (x, z, k) => { let d = 1e9; for (let q = 0; q < m.n; q += 3) d = Math.min(d, Math.hypot(m.fp[q * 3] - x, m.fp[q * 3 + 2] - z) - m.W[q]); return Math.min(d, Math.hypot(b[0] - x, b[2] - z) - 9); };
        // снігові вали на бортах (мосту нема: там поручні)
        const wob = (s, g) => 0.5 + 0.28 * Math.sin(s * 0.55 + g) + 0.22 * Math.sin(s * 1.37 + g * 2.1);
        for (const k of [0, 1, 3]) for (const g of [-1, 1]) {
          const L = []; for (let i = m.pa[k] + (k ? 0 : 9); i <= m.pb[k]; i += 2) if (!m.open[i]) L.push(i); if (L[L.length - 1] < m.pb[k] && !m.open[m.pb[k]]) L.push(m.pb[k]);
          const q = K.part('snow'); let was = -1;
          for (let a = 0; a < L.length - 1; a += 22) { const R = L.slice(a, a + 23), from = q.I.length, base = q.P.length / 3, ch = K.chart(9, R.length * 2), n = 7; if (was >= 0) K.joins.push([was, ch]); was = ch;
            for (let r = 0; r < R.length; r++) { const i = R[r], W = m.W[i], H = Math.max(m.H[i], m.Rf[i] + 0.05), s = i * m.ds, w = wob(s, g), e = k === 0 && i < 14 || i > m.pb[3] - 4 ? 0.5 : 1; const qe = Math.min(k === 3 ? 1 : (a + r) / 4, k === 1 ? 1 : (L.length - 1 - a - r) / 4, 1), z = Math.max(0.03, Math.sqrt(qe * (2 - qe)));   // торець валу плавно сходить нанівець
             
              const S = [[W - 0.1, H - 0.1, -1, 0.1], [W - 0.04, H + 0.3 + 0.1 * w, -0.7, 0.7], [W + 0.45, H + 0.34 + 0.26 * w * e, 0, 1], [W + 1.0 * e, H + 0.24 + 0.2 * w * e, 0.4, 0.9], [W + 1.45 * e + 0.2 * w, H - 0.12, 0.95, 0.3], [W + 1.3 * e + 0.2 * w, H - 0.6 - 0.35 * w, 0.7, -0.7], [W + 0.34, H - 0.95 - 0.5 * w, 0.2, -1]];
              S.forEach((p, c) => { const l = Math.hypot(p[2], p[3]), d = K.dir(i, p[2] / l * g, p[3] / l), at = K.at(i, (W + (p[0] - W) * z) * g, H - 0.05 + (p[1] - H + 0.05) * z); K.vert(q, ...at, ...d, s, c, 6, 4, ch, c / 6 * 8 + 0.5, r / (R.length - 1) * (R.length * 2 - 1) + 0.5); }); }
            for (let r = 0; r < R.length - 1; r++) for (let c = 0; c < n - 1; c++) { const x = base + r * n + c, y = x + n; q.I.push(x, x + 1, y, x + 1, y + 1, y); } K.orient(q, from); K.run(q, from); }
        }
        // ліхтарі: стовпчик із теплим ліхтарем і сніговою шапкою
        const lamp = (c, h) => { K.box('metal', [c[0], c[1] + h / 2, c[2]], X, Y, Z, 0.09, h / 2, 0.09, { tx: 0.6 }); K.box('glow', [c[0], c[1] + h + 0.3, c[2]], X, Y, Z, 0.24, 0.3, 0.24, { tx: 0.3 }); K.lathe('snow', [c[0], c[1] + h + 0.6, c[2]], [[0.42, -0.04], [0.4, 0.1], [0.2, 0.26], [0, 0.3]], 10, 1, { tx: 0.4 }); };
        let nl = 0; for (const k of [0, 1, 3]) for (let i = m.pa[k] + (k ? 14 : 34); i < m.pb[k] - 6; i += k === 1 ? 30 : i > P.lake[0] - 20 && i < P.neck[0] ? 24 : 34) { if (m.open[i]) continue; const g = nl++ % 2 ? 1 : -1; lamp(K.at(i, g * (m.W[i] + 0.75), Math.max(m.H[i], m.Rf[i]) + 0.3), 2.3); }
        // міст: поручні, стійки з ліхтарями, підкоси
        for (let i = m.pa[2] + 4, q = 0; i <= m.pb[2]; i += 6, q++) for (const g of [-1, 1]) { const c = K.at(i, g * (m.W[i] + 0.25), m.H[i]); K.box('house', [c[0], c[1] + 0.1, c[2]], X, Y, Z, 0.16, 0.9, 0.16, { tx: 0.4 }); if (q % 2 === 0) { K.box('glow', [c[0], c[1] + 1.22, c[2]], X, Y, Z, 0.17, 0.2, 0.17, { tx: 0.3 }); } }
        // тумби на озері: пень, обшитий деревом, зі сніговою шапкою
        for (const p of m.raw.bumpers) { const ax = K.pegAx(p), r = p.r, h = 2 * p.h; K.lathe('house', K.pegAt(p, 0), [[r, 0], [r, h * 0.72]], 24, 1, { tx: 0.25, ax }); K.lathe('metal', K.pegAt(p, h * 0.3), [[r, 0], [r + 0.05, 0.02], [r + 0.05, 0.16], [r, 0.18]], 24, 1, { tx: 0.4, ax }); K.lathe('snow', K.pegAt(p, h * 0.72 + 0.1), [[0, 0.43], [r * 0.4, 0.42], [r * 0.8, 0.38], [r + 0.08, 0.26], [r + 0.13, 0.08], [r + 0.02, -0.02]], 24, 1, { tx: 0.2, ax, planar: 1 }); }
        // льодова печера: арки з криги й кристали обабіч
        for (let i = P.cave[0] + 3; i < P.cave[1] - 2; i += 9) { const [r, u, t] = fr(i), c = K.at(i, 0, 1.2), W = m.W[i] + 1.0; K.lathe('crystal', c, tube(W, 0, 0.42), 22, 1, { tx: 0.45, ax: [r, t, u], a0: -0.12, a1: PI + 0.12 });
          for (const g of [-1, 1]) for (let q = 0; q < 2; q++) { const w = K.at(i + 3 + q * 2, g * (m.W[i] + 1.3 + rnd(0, 0.9)), rnd(-1.2, 0.4)), y = vec.nrm([rnd(-0.2, 0.2) + r[0] * g * 0.12, 1, rnd(-0.2, 0.2) + r[2] * g * 0.12]), x = vec.nrm(vec.cross(X, y)), h = rnd(3.4, 6), R = rnd(0.5, 0.9); K.lathe('crystal', w, [[R * 0.7, 0], [R, h * 0.3], [R * 0.75, h * 0.72], [0.02, h]], 6, 1, { tx: 0.7, sharp: 1, ax: [x, y, vec.cross(x, y)] }); } }
        // ялинка
        const tree = (c, h) => { const w = h * 0.26; K.lathe('tree', c, [[w, h * 0.1], [w * 0.42, h * 0.42], [w * 0.78, h * 0.4], [w * 0.3, h * 0.7], [w * 0.52, h * 0.68], [0, h]], 8, 1, { tx: 1.2, sharp: 1 }); };
        // острів: снігова шапка на скелі, що тане в тумані
        const isle = (c, r, d) => { K.lathe('snow', c, [[0, 0.12], [r * 0.7, 0.05], [r * 0.96, -0.08], [r, -0.5]], 26, 1, { tx: 0.5, planar: 1 }); K.lathe('rock', [c[0], c[1] - 0.5, c[2]], [[r, 0], [r * 1.02, -1.2], [r * 0.8, -5], [r * 0.62, -13], [r * 0.4, -24], [r * 0.2, -34]], 22, 1, { tx: 1.4, kind: 8, top: c[1] }); };
        // хатинка: зруб, двосхилий дах під снігом, теплі вікна, димар
        const house = (c, t, s, w, d, h) => { const B = (u, v, y) => [c[0] + t[0] * u + s[0] * v, c[1] + y, c[2] + t[2] * u + s[2] * v], rh = w * 0.85, e = 0.55, neg = a => a.map(v => -v);
          K.box('house', B(0, 0, h / 2), t, Y, s, w, h / 2, d, { tx: 0.35 }); for (const g of [-1, 1]) K.quad('house', [B(-w, g * d, h), B(w, g * d, h), B(0, g * d, h + rh), B(0, g * d, h + rh)], g > 0 ? s : neg(s), { tx: 0.35 });
          for (const g of [-1, 1]) { const n = vec.nrm([t[0] * g * rh, w, t[2] * g * rh]), lo = g * (w + e), y0 = h - e * rh / w, th = 0.34; const A = [B(lo, -d - e, y0), B(lo, d + e, y0), B(0, d + e, h + rh), B(0, -d - e, h + rh)], T = A.map(p => vec.add(p, n, th)); K.quad('snow', T, n, { tx: 0.4 }); K.quad('snow', [A[0], A[1], T[1], T[0]], t.map(v => v * g), { tx: 0.4 }); K.quad('snow', [A[1], A[2], T[2], T[1]], s, { tx: 0.4 }); K.quad('snow', [A[0], A[3], T[3], T[0]], neg(s), { tx: 0.4 }); K.quad('house', A, neg(n), { tx: 0.6 }); }
          for (const g of [-1, 1]) for (const v of d > 2.6 ? [-d * 0.5, d * 0.5] : [0]) K.box('win', B(g * (w + 0.03), v, h * 0.55), s, Y, t, 0.5, 0.55, 0.05, { tx: 0.4, only: (a, q) => a === 2 && q === g });
          for (const g of [-1, 1]) { K.box('win', B(-w * 0.42, g * (d + 0.03), h * 0.55), t, Y, s, 0.45, 0.55, 0.05, { tx: 0.4, only: (a, q) => a === 2 && q === g }); K.box('win', B(0, g * (d + 0.03), h + rh * 0.35), t, Y, s, 0.36, 0.36, 0.05, { tx: 0.4, only: (a, q) => a === 2 && q === g }); K.box('metal', B(w * 0.45, g * (d + 0.03), h * 0.42), t, Y, s, 0.45, h * 0.42, 0.05, { tx: 0.4, only: (a, q) => a === 2 && q === g }); }
          K.box('house', B(w * 0.5, d * 0.4, h + rh * 0.75), t, Y, s, 0.36, rh * 0.5, 0.36, { tx: 0.4 }); K.box('snow', B(w * 0.5, d * 0.4, h + rh * 1.25 + 0.1), t, Y, s, 0.42, 0.1, 0.42, { tx: 0.4 }); };
        // село: хатинки обабіч вулиці й довкола фінішу, кожна на своєму острові
        const spots = [[P.gate[1] - 14, -1, 11], [P.street[0] + 14, 1, 10.5], [P.street[0] + 34, -1, 10.5], [P.street[0] + 56, 1, 11], [P.street[0] + 78, -1, 10.5], [P.street[0] + 98, 1, 11]]; let nh = 0;
        for (const [i, g, off] of spots) { const [t, s] = plan(i), p = K.at(i, 0, 0), D = m.W[i] + off, c = [p[0] + s[0] * D * g, p[1] - 0.6, p[2] + s[2] * D * g]; if (near(c[0], c[2]) < 6) continue; isle(c, 7.6, 0); const w = rnd(2.5, 3.1); house(c, t, s, w, rnd(2.8, 3.5), rnd(2.3, 2.8)); nh++; for (let q = 0; q < 3; q++) { const a = (g > 0 ? 0 : PI) + (q - 1) * 0.9, v = [s[0] * Math.cos(a) + t[0] * Math.sin(a), s[2] * Math.cos(a) + t[2] * Math.sin(a)]; tree([c[0] + v[0] * 5.9, c[1], c[2] + v[1] * 5.9], rnd(4.5, 7.5)); } }
        // фініш: чаша на великому острові, довкола хатинки, ялини й головна ялинка з вогниками
        const [ft, fs] = plan(m.endIdx), P9 = m.bowl.prof, R9 = P9[P9.length - 1][0], yt = P9[P9.length - 1][1];
        K.lathe('finish', b, P9, 64, -1, { tx: 0.2, planar: 1, mark: 1, kind: 7 });
        const ain = Math.atan2(-ft[2], -ft[0]), gp = 0.72;   // валик довкола чаші розірваний там, де в'їжджає траса
        K.lathe('snow', b, [[R9, yt], [R9 + 0.1, yt + 0.4], [R9 + 0.7, yt + 0.62], [R9 + 1.6, yt + 0.35], [R9 + 3, yt - 0.3]], 52, 1, { tx: 0.35, a0: ain + gp, a1: ain + 2 * PI - gp });
        K.lathe('snow', b, [[R9 - 0.02, yt - 0.02], [R9 + 0.4, yt], [R9 + 3, yt - 0.3]], 14, 1, { tx: 0.35, a0: ain - gp, a1: ain + gp });
        K.lathe('snow', b, [[R9 + 3, yt - 0.3], [22, yt - 0.7], [23.6, yt - 1.4]], 64, 1, { tx: 0.45 });
        K.lathe('rock', [b[0], b[1] + yt - 1.4, b[2]], [[23.6, 0], [23.2, -2], [18, -7], [12, -15], [7, -25], [3, -34]], 40, 1, { tx: 1.4, kind: 8, top: b[1] });
        for (let q = 0; q < 9; q++) { const a = (q - 4) * 0.55, v = [ft[0] * Math.cos(a) + fs[0] * Math.sin(a), 0, ft[2] * Math.cos(a) + fs[2] * Math.sin(a)], w = [-v[2], 0, v[0]], y = b[1] + yt - 0.7; if (q % 2 === 0) house([b[0] + v[0] * 17.5, y, b[2] + v[2] * 17.5], v, w, rnd(2.4, 3), rnd(2.8, 3.4), rnd(2.3, 2.9)); else for (const e of [15.5, 19.5]) tree([b[0] + v[0] * e + w[0] * rnd(-1, 1), y, b[2] + v[2] * e + w[2] * rnd(-1, 1)], rnd(5, 8.5)); lamp([b[0] + v[0] * 11.6 + w[0] * 2.2, b[1] + yt + 0.2, b[2] + v[2] * 11.6 + w[2] * 2.2], 2.2); }
        // острівці з ялинами біля віражів, озера й уздовж траси
        let ni = 0; for (let i = 70, q = 0; i < P.gate[0]; i += 23, q++) { const k = m.pathOf[i]; if (k === 1 || k === 2 || m.open[i]) continue; const g = q % 2 ? 1 : -1, [t, s] = plan(i), p = K.at(i, 0, 0), r = rnd(3.6, 6), D = m.W[i] + r + rnd(3, 5), c = [p[0] + s[0] * D * g, p[1] + rnd(-4.5, -2.5), p[2] + s[2] * D * g]; if (near(c[0], c[2]) < r + 1.6) continue; isle(c, r, 0); ni++; const n = Math.round(r * 0.9); for (let e = 0; e < n; e++) { const a = e / n * 2 * PI + rnd(-0.3, 0.3), R = r * rnd(0.35, 0.72); tree([c[0] + Math.cos(a) * R, c[1], c[2] + Math.sin(a) * R], rnd(3.6, 7)); } }
        K.count = piers(K, { step: 24, from: 24, ok: (i, m, k) => k !== 2 && Math.hypot(m.fp[i * 3] - b[0], m.fp[i * 3 + 2] - b[2]) > 26, make: timber }); K.info = { nh, ni, nl };
      },
    },
    winter1: {
      atlasW: 2048, texel: 0.18, texelS: 0.2, rfJoin: 1.6, rib: 3, ribD: 0.14, ribW: 0.13,
      kind: (m, k, i) => k === 0 ? 11 : k === m.pa.length - 1 && i > 3410 ? 12 : 0,
      extra(K) {
        const m = K.map, w0 = 38 * 3, b = m.bowl.c, fr = i => [m.fr, m.fu, m.ft].map(a => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]); sd = 7;
        startBox(K); funnel(K);
        // кілки: на стіні — штирі, на перемичках і петлях — ялинки під снігом, у тунелі — крижані стовпчики, на широких майданчиках — крижані шайби
        for (const p of m.raw.pegs) {
          const k = m.pathOf[p.i], ax = K.pegAx(p), o = { tx: 0.3, ax };
          if (k === 0) { if (p.r > 0.29 && p.r < 0.31) { K.lathe('pin', K.pegAt(p, 0), [[0.3, 0], [0.3, 1.36], [0.2, 1.48], [0, 1.5]], 14, 1, o); } }
          else if (p.r > 1.5) { K.lathe('crystal', K.pegAt(p, 0), [[2.0, 0], [2.0, 0.92], [1.86, 1.05]], 6, 1, Object.assign({ sharp: 1 }, o)); K.lathe('flake', K.pegAt(p, 1.05), [[1.86, 0], [0, 0]], 6, 1, Object.assign({ kind: 13, rk: 1 }, o)); }
          else if (k === m.pa.length - 1) { K.lathe('crystal', K.pegAt(p, 0), [[0.5, 0], [0.5, 1.5]], 18, 1, o); K.lathe('snow', K.pegAt(p, 1.5), [[0.5, 0], [0.57, 0.06], [0.5, 0.18], [0.25, 0.27], [0, 0.3]], 18, 1, o); }
          else K.lathe('tree', K.pegAt(p, 0), [[0.14, 0], [0.14, 0.12], [0.46, 0.14], [0.2, 0.56], [0.38, 0.58], [0.14, 0.95], [0.28, 0.97], [0, 1.42]], 14, 1, Object.assign({ sharp: 1, kind: 14 }, o));
        }
        // три розділювачі внизу стіни: снігові клини (у фізиці — кола вздовж тих самих сторін)
        const iw = 66, F = fr(iw), s0 = iw * m.ds, W = (x, s, y) => { const p = K.at(iw, x, y); return vec.add(p, F[2], s - s0); };
        for (const [xc, sa, sb, hb] of [[0, 29.5, 35.6, 2.6], [-6.3, 31.6, 35.6, 1.7], [6.3, 31.6, 35.6, 1.7]]) {
          const A = y => W(xc, sa, y), B = y => W(xc - hb, sb, y), C = y => W(xc + hb, sb, y), H = 1.5, mid = W(xc, (sa + 2 * sb) / 3, 0), side = (p, q) => { const e = p(0).map((v, k) => q(0)[k] - v), n = vec.nrm(vec.cross(e, F[1])), c = p(0).map((v, k) => (v + q(0)[k]) / 2 - mid[k]), g = n[0] * c[0] + n[1] * c[1] + n[2] * c[2] < 0 ? -1 : 1; K.quad('snow', [p(0), q(0), q(H), p(H)], n.map(v => v * g), { tx: 0.25 }); };
          side(A, B); side(B, C); side(C, A); K.quad('snow', [A(H), A(H), B(H), C(H)], F[1], { tx: 0.25 });
        }
        // фінішний острів: квадратна крижана чаша в снігу, корона з кристалів
        const hF = 5.5, hB = 8, yB = 2.2, q = (r, y, a, c) => [b[0] + r * a, b[1] + y, b[2] + r * c], cr = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        K.quad('finish', cr.map(c => q(hF, 0.1, c[0], c[1])), Y, { tx: 0.17, mark: 1, kind: 7 });
        for (let k = 0; k < 4; k++) { const a = cr[k], e = cr[(k + 1) % 4], o = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2]; K.quad('finish', [q(hF, 0.1, ...a), q(hF, 0.1, ...e), q(hB, yB, ...e), q(hB, yB, ...a)], vec.nrm([-o[0] * 2.1, 2.5, -o[1] * 2.1]), { tx: 0.17, kind: 15 });
          K.box('glow', [b[0] + o[0] * (hB + 0.12), b[1] + yB + 0.06, b[2] + o[1] * (hB + 0.12)], X, Y, Z, o[0] ? 0.12 : hB + 0.24, 0.07, o[1] ? 0.12 : hB + 0.24, { tx: 1 });
          // сніг довкола чаші — чотири сектори до краю острова
          const f = (u, v) => { const x = a[0] + (e[0] - a[0]) * u, z = a[1] + (e[1] - a[1]) * u, l = Math.hypot(x, z), rr = (hB + 0.24) * (1 - v) + 30 / l * v; return [b[0] + x * rr, b[1] + yB - 0.02, b[2] + z * rr]; }; for (let g = 0; g < 12; g++) K.quad('snow', [f(g / 12, 0), f((g + 1) / 12, 0), f((g + 1) / 12, 1), f(g / 12, 1)], Y, { tx: 0.45 }); }
        K.lathe('snow', [b[0], b[1] + yB, b[2]], [[29.98, -0.02], [30.8, -0.7], [30.6, -1.8], [29, -3.2]], 64, 1, { tx: 0.8 });
        K.lathe('rock', [b[0], b[1] + yB, b[2]], [[29, -3.2], [23, -9], [13, -17], [5, -27], [0, -33]], 40, 1, { tx: 1.2, kind: 8 });
        const spike = (p, ax, r, h) => { const y = vec.nrm(ax), x = vec.nrm(vec.cross(Math.abs(y[1]) > 0.9 ? X : Y, y)); K.lathe('crystal', p, [[r, 0], [r * 0.8, h * 0.55], [0.02, h]], 6, 1, { tx: 0.6, sharp: 1, ax: [x, y, vec.cross(x, y)] }); };
        for (let i = 0; i < 40; i++) { const a = 2 * PI * i / 40 + rnd(-0.05, 0.05); if (Math.abs(Math.atan2(Math.sin(a - PI), Math.cos(a - PI))) < 0.42) continue; for (const [r, h, w] of [[rnd(26, 28.4), rnd(6, 15), rnd(1.3, 2.3)], [rnd(22.8, 25), rnd(3, 7), rnd(0.8, 1.4)]]) { const u = [Math.cos(a), 0, Math.sin(a)], g = rnd(0.12, 0.36); spike([b[0] + u[0] * r, b[1] + yB - 0.6, b[2] + u[2] * r], [u[0] * Math.sin(g), Math.cos(g), u[2] * Math.sin(g)], w, h); } }
        for (let i = 0; i < 10; i++) { const a = rnd(0, 2 * PI), r = rnd(5, 21); spike([b[0] + r * Math.cos(a), b[1] + yB - 6 - (30 - r) * 0.35, b[2] + r * Math.sin(a)], [rnd(-0.15, 0.15), -1, rnd(-0.15, 0.15)], rnd(1.4, 2.8), rnd(8, 16)); }
        // опори з колод
        K.count = piers(K, { step: 26, from: 22, ok: i => i > 130 && i < 3290, make: timber });
      },
    },
    port: {
      atlasW: 1024, texel: 0.2, texelS: 0.24, rib: 3, ribD: 0.16,
      round: m => Math.round(m.startRound / m.ds),
      extra(K) {
        const m = K.map, t = m.raw.tower, y0 = t.z1, H = t.z0 - t.z1, c = [t.c[0], y0, t.c[2]];
        roundStart(K); startBox(K); funnel(K);
        // буї й кнехти
        for (const p of m.raw.pegs) { const o = { tx: 0.3, ax: K.pegAx(p) }, r = p.r, h = p.h * 2; K.lathe('buoy', K.pegAt(p, 0), r > 0.5 ? [[r, 0], [r, h * 0.62], [r * 0.7, h * 0.9], [r * 0.3, h], [0, h + 0.05]] : [[r, 0], [r, 0.1], [r * 0.72, 0.25], [r * 0.72, h - 0.35], [r, h - 0.25], [r, h - 0.06], [r * 0.8, h], [0, h]], 18, 1, o); }
        // маяк: смугаста вежа, галерея, ліхтар із куполом
        K.lathe('tower', [c[0], y0 - 60, c[2]], [[4.6, 0], [3.4, 60], [t.r - 0.2, 60 + H]], 40, 1, { tx: 0.5, kind: 8, top: y0 });
        K.lathe('lip', [c[0], y0 + H, c[2]], [[t.r - 0.2, 0], [t.r + 1.0, 0.5], [t.r + 1.0, 0.8], [0, 0.8]], 40, 1, { tx: 0.4, kind: 1 });
        K.lathe('metal', [c[0], y0 + H + 1.7, c[2]], tube(t.r + 0.9, 0, 0.08), 40, 1, { tx: 0.5 });
        for (let k = 0; k < 12; k++) { const a = k / 6 * PI; K.box('metal', [c[0] + Math.cos(a) * (t.r + 0.9), y0 + H + 1.2, c[2] + Math.sin(a) * (t.r + 0.9)], X, Y, Z, 0.05, 0.5, 0.05, { tx: 0.3 }); }
        K.lathe('glow', [c[0], y0 + H + 0.8, c[2]], [[1.15, 0], [1.15, 2.4]], 24, 1, { tx: 0.4 }); for (let k = 0; k < 8; k++) { const a = k / 4 * PI; K.box('metal', [c[0] + Math.cos(a) * 1.45, y0 + H + 2, c[2] + Math.sin(a) * 1.45], X, Y, Z, 0.07, 1.25, 0.07, { tx: 0.3 }); }
        K.lathe('buoy', [c[0], y0 + H + 3.2, c[2]], [[1.9, 0], [1.9, 0.2], [1.2, 1.1], [0.2, 1.7], [0.08, 3], [0, 3]], 32, 1, { tx: 0.4 });
        finishBox(K, 8, 1.6);
        K.count = piers(K, { step: 22, from: 40, ok: i => Math.hypot(m.fp[i * 3] - t.c[0], m.fp[i * 3 + 2] - t.c[2]) > 7, make: timber });
      },
    },
    towers: {
      atlasW: 2048, texel: 0.17, texelS: 0.19, rfJoin: 1.6, rib: 4,
      round: m => Math.round(m.startRound / m.ds),
      // скло — лише на витках навколо веж
      glass: m => { const T = m.raw.towers; return i => { const o = i * 3; return T.some(t => m.fp[o + 1] < t.z0 + 1 && m.fp[o + 1] > t.z1 - 1 && Math.abs(Math.hypot(m.fp[o] - t.c[0], m.fp[o + 2] - t.c[2]) - t.hr) < m.W[i] + 0.6); }; },
      extra(K) {
        const m = K.map, F = m.funnel.c;
        roundStart(K); startBox(K);
        // вирва: чаша, товстий борт зі скляним огородженням, оболонка
        K.lathe('bowl', F, m.funnel.prof.slice(0, -1), 96, -1, { tx: 0.3 });
        K.lathe('lip', F, [[22, 19.8], [22.02, 20.02], [22.2, 20.12], [22.4, 20.02], [22.45, 19.8]], 96, 1, { tx: 0.5, kind: 1 });
        K.lathe('out', F, [[3.4, 0], [3.4, 7.7], [6.9, 11.3], [10.9, 14.0], [14.9, 16.2], [18.9, 18.0], [22.45, 19.4], [22.45, 19.8]], 96, 1, { tx: 0.6 });
        K.lathe('glass', F, [[22.1, 20.1], [22.1, 23]], 96, -1, { tx: 1.5 });
        K.lathe('metal', F, tube(22.1, 23.05, 0.16), 96, 1, { tx: 0.6 }); K.lathe('metal', F, tube(3.25, 0.06, 0.2), 48, 1, { tx: 0.5 });
        // дві вежі
        for (const t of m.raw.towers) {
          const h = t.z0 - t.z1, y1 = t.z1, c = [t.c[0], y1, t.c[2]], r = 2.75;
          K.lathe('stone', c, [[4.4, -62], [4.4, -11], [3.6, -9.6], [3.6, -8.6], [3.1, -8], [2.95, -7.2], [2.95, h + 5.0], [3.15, h + 5.5]], 40, 1, { tx: 0.3, kind: 8, top: y1 });
          for (let k = 0; k <= 4; k++) K.lathe('metal', [c[0], y1 - 2 + k * (h + 5) / 4, c[2]], tube(3.0, 0, 0.17), 48, 1, { tx: 0.4 });
          // альтанка з куполом
          K.lathe('lip', [c[0], y1 + h + 5.5, c[2]], [[3.15, 0], [3.9, 0.35], [3.9, 0.75], [3.6, 0.85], [0, 0.85]], 48, 1, { tx: 0.4, kind: 1 });
          for (let k = 0; k < 8; k++) { const a = k / 8 * 2 * PI; K.lathe('stone', [c[0] + Math.cos(a) * 3.0, y1 + h + 6.3, c[2] + Math.sin(a) * 3.0], [[0.36, 0], [0.26, 0.3], [0.22, 2.6], [0.36, 2.9]], 10, 1, { tx: 0.25, kind: 8, top: y1 + h }); }
          K.lathe('lip', [c[0], y1 + h + 9.2, c[2]], [[3.7, 0], [3.75, 0.4], [3.4, 0.5]], 48, 1, { tx: 0.4, kind: 1 });
          const dome = []; for (let k = 0; k <= 12; k++) dome.push([3.4 * Math.cos(k / 12 * PI / 2), 0.5 + 3.3 * Math.sin(k / 12 * PI / 2)]); K.lathe('dome', [c[0], y1 + h + 9.2, c[2]], dome, 48, 1, { tx: 0.35, kind: 9 });
          K.lathe('metal', [c[0], y1 + h + 13, c[2]], [[0.34, -0.1], [0.4, 0.2], [0.12, 0.5], [0.06, 2.4], [0, 2.6]], 12, 1, { tx: 0.3 });
        }
        finishBox(K, 8, 1.6);
        K.count = piers(K, { step: 34, from: 14, ok: (i, m, k) => m.fp[i * 3] < 700 && !m.raw.towers.some(t => Math.hypot(m.fp[i * 3] - t.c[0], m.fp[i * 3 + 2] - t.c[2]) < 17), make: pierStone });
      },
    },
  };
  const tube = (R, y, r) => { const p = []; for (let k = 0; k <= 10; k++) { const a = k / 10 * 2 * PI; p.push([R + r * Math.cos(a), y + r * Math.sin(a)]); } return p; };
  function pierStone(K, i, c, W) {
    const o = i * 3, m = K.map, f = lead([m.ft[o], 0, m.ft[o + 2]]), l = Math.hypot(f[0], f[2]) || 1, t = [f[0] / l, 0, f[2] / l], s = [-t[2], 0, t[0]], w = Math.min(W * 0.62, 3.2), top = c[1] - 0.45 - 1.35 * Math.abs(m.ft[o + 1]) / l - (w + 0.7) * Math.abs(m.fr[o + 1]);   // нижче на нахил дна, щоб ріг не проткнув жолоб
    // оголовок ступінчастий, далі — стовп, що тоне в хмарах
    K.box('stone', [c[0], top - 0.5, c[2]], t, Y, s, 1.35, 0.5, w + 0.7, { tx: 0.4, kind: 10, top });
    K.box('stone', [c[0], top - 1.5, c[2]], t, Y, s, 1.05, 0.5, w + 0.1, { tx: 0.4, kind: 10, top });
    K.box('stone', [c[0], top - 32, c[2]], t, Y, s, 0.85, 30, w - 0.5, { tx: 0.6, kind: 10, top });
  }
  // опора зимової траси: дві колоди з поперечками, що тонуть у долині
  function timber(K, i, c, W) {
    const o = i * 3, m = K.map, l = Math.hypot(m.ft[o], m.ft[o + 2]) || 1, t = [m.ft[o] / l, 0, m.ft[o + 2] / l], s = [-t[2], 0, t[0]], w = W * 0.7, top = c[1] - 0.5 - 0.3 * Math.abs(m.ft[o + 1]) / l - (W + 0.5) * Math.abs(m.fr[o + 1]);
    K.box('wood', [c[0], top - 0.2, c[2]], t, Y, s, 0.3, 0.24, W + 0.5, { tx: 0.4, kind: 10, top });
    for (const g of [-1, 1]) K.box('wood', [c[0] + s[0] * w * g, top - 24, c[2] + s[2] * w * g], t, Y, s, 0.24, 23.7, 0.24, { tx: 0.6, kind: 10, top });
    for (let k = 1; k < 5; k++) K.box('wood', [c[0], top - k * 5, c[2]], t, Y, s, 0.14, 0.16, w + 0.2, { tx: 0.5, kind: 10, top });
  }
  // огорожа на початку траси з пласкою задньою стінкою: стійки й тонкі трубки одразу за кульками (стінка у фізиці — там, де рамка 0; жолоб видно на spec.back далі)
  function startRail(K) {
    const m = K.map, W = m.W[0], H = m.H[0], Rf = m.Rf[0], ax = k => [m[k][0], m[k][1], m[k][2]], R = ax('fr'), U = ax('fu'), T = ax('ft'), top = H + 0.75, z = 0.1;   // z — від торця жолоба до площини трубок
    const pt = (x, y, d) => vec.add(K.at(0, x, y), T, z + (d || 0)), wide = y => y >= Rf ? W : W - Rf + Math.sqrt(Rf * Rf - (Rf - y) * (Rf - y));
    const bar = (mat, a, b, r, n) => { const d = vec.add(b, a, -1), l = Math.hypot(...d), y = vec.nrm(d), x = Math.abs(vec.nrm(d)[1]) > 0.7 ? R : U, zz = vec.cross(x, y); K.lathe(mat, a, [[0, 0], [r, 0], [r, l], [0, l]], n, 1, { tx: 0.3, sharp: 1, kind: 1, ax: [x, y, zz] }); };
    for (let y = 0.5; y < top - 0.3; y += 0.68) { const w = y < H ? wide(y) + 0.12 : W + K.TH / 2; bar('rail', pt(-w, y), pt(w, y), 0.05, 8); }
    bar('rail', pt(-W - K.TH / 2, top), pt(W + K.TH / 2, top), 0.1, 12);
    const n = 4; for (let q = 0; q <= n; q++) { const e = q === 0 || q === n, x = (q / n * 2 - 1) * (W + (e ? K.TH / 2 : 0)); bar('metal', pt(x, e ? H - 0.1 : 0, -0.08), pt(x, top, -0.08), 0.085, 10); }
  }
  // закруглений початок траси: права половина перерізу, обернута півколом
  function roundStart(K) {
    const m = K.map, i = Math.round(m.startRound / m.ds), W = m.W[i], sec = K.section(W, m.H[i], m.Rf[i]), o = i * 3, N = 32;
    const half = s => [s.inn.slice((s.inn.length - 1) / 2), s.out.slice(0, s.out.length / 2)], Rf = m.Rf[i];
    // видимий кут не вищий за той, де кулька справді лежить: збоку — як у жолоба, ззаду — майже прямий (у фізиці дно там рівне до самої стінки)
    const secAt = a => { const e = Math.max(0, (W - 0.5) * Math.abs(Math.sin(a)) - (W - Rf)), y = Rf - Math.sqrt(Math.max(0, (Rf - 0.5) * (Rf - 0.5) - e * e)); return half(K.section(W, m.H[i], Math.max(0.48, Math.min(Rf, y)))); };
    const [inn, out] = half(sec), hi = inn[inn.length - 1][4] - inn[0][4], ho = out[out.length - 1][4] + (W - m.Rf[i]);
    out.push([0, -K.TH, 0, -1, ho]);
    const c1 = K.chart(Math.ceil(hi / 0.17), Math.ceil(W * PI / 0.19)), w1 = Math.ceil(hi / 0.17), h1 = Math.ceil(W * PI / 0.19), w2 = Math.ceil(ho / 0.55) + 3, c2 = K.chart(w2, h1);
    const grid = (mat, L, tag) => { const q = K.part(mat), base = q.P.length / 3, from = q.I.length, n = L.length;
      for (let r = 0; r <= N; r++) { const a = -PI / 2 + PI * r / N, d = [0, 1, 2].map(k => -m.ft[o + k] * Math.cos(a) + m.fr[o + k] * Math.sin(a)), U = [m.fu[o], m.fu[o + 1], m.fu[o + 2]], S = L === inn ? secAt(a)[0] : L === out ? secAt(a)[1].concat([[0, -K.TH, 0, -1]]) : L;
        for (let j = 0; j < L.length; j++) { const p = S[j], g = tag(L[j]); K.vert(q, ...[0, 1, 2].map(k => m.fp[o + k] + d[k] * p[0] + U[k] * p[1]), ...[0, 1, 2].map(k => d[k] * p[2] + U[k] * p[3]), m.gs[0] + r / N * 3, g[0], g[1], g[2], g[3], g[4] + 0.5, r / N * (h1 - 1) + 0.5); } }
      for (let r = 0; r < N; r++) for (let c = 0; c < n - 1; c++) { const a = base + r * n + c, b = a + n; q.I.push(a, a + 1, b, a + 1, b + 1, b); } K.orient(q, from); K.run(q, from); };
    grid('in', inn, p => [p[4] - inn[0][4], hi, 0, c1, (p[4] - inn[0][4]) / hi * (w1 - 1)]); grid('lip', sec.lipR, p => [p[4], 1, 1, c2, p[4] * 2]); grid('out', out, p => [ho - p[4], ho, 2, c2, 3 + p[4] / ho * (w2 - 4)]);
  }
  root.MB3Specs = SPECS; root.MB3SpecKit = { startBox, funnel, roundStart, piers, tube, vec, X, Y, Z, seed: v => { sd = v; }, rnd };   // решта карт — у mb3-specs2.js
})(typeof window !== 'undefined' ? window : globalThis);
