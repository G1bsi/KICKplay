/* ══════════════════════════════════════════════════════════════
   Шарики 3 — геометрія траси просто з фізичних рамок (без THREE і DOM: той самий код
   працює в браузері й у node, де tools/mb3_dump.mjs віддає сітку в Blender на запікання світла).
   Чому так: сітка збігається з фізикою до міліметра, мережею не їде жодної вершини,
   а розгортка для запеченого світла (uv2) однакова в грі й у Blender.
   build(map, spec) → { parts:[{ mat, P, N, A, L, I, runs }], w, h }
     P/N — місце й нормаль; A — (s уздовж шляху, м; a поперек від середини дна, м; півперетин, м; вид);
     L — uv2 у картинці світла; runs — шматки індексів для відсікання [{ from, n, c, r }].
   ══════════════════════════════════════════════════════════════ */
(function (root) {
  const TH = 0.35, PI = Math.PI;
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // звідки борт на скляних ділянках прозорий (та сама межа — для променя камери)
  const glassY = (H, Rf) => Math.min(Rf, H * 0.5);
  function build(map, spec) {
    const { ft, fu, fr } = map; let fp = map.fp;
    if (spec.back) { fp = fp.slice(); for (let k = 0; k < 3; k++) fp[k] -= ft[k] * spec.back; }   // лише показ: жолоб на старті довший, ніж задня стінка у фізиці, щоб кульки не висіли за краєм
    const TX = spec.texel || 0.16, TS = spec.texelS || 0.2, TO = 0.55;
    const parts = {}, charts = [], floor = [], joins = [], FL = new Float32Array(map.n * 5); let zoneFl = null;
    const part = mat => parts[mat] || (parts[mat] = { mat, P: [], N: [], A: [], L: [], C: [], I: [], runs: [] });
    const chart = (w, h) => { charts.push({ w: Math.ceil(w), h: Math.ceil(h) }); return charts.length - 1; };
    // вершина: u,v — у клітинках своєї ділянки розгортки (центр клітинки = +0,5)
    const vert = (q, x, y, z, nx, ny, nz, s, a, half, kind, c, u, v) => { q.P.push(x, y, z); q.N.push(nx, ny, nz); q.A.push(s, a, half, kind); q.C.push(c); q.L.push(u, v); return q.P.length / 3 - 1; };
    const run = (q, from) => { if (q.I.length > from) q.runs.push({ from, n: q.I.length - from }); };

    // ── переріз: внутрішня поверхня, кромка, оболонка ── точки [x, y, nx, ny, довжина від початку]
    const NF = 7, NL = 5, NO = 5;
    function section(W, H, Rf) {
      const inn = [], out = []; H = Math.max(H, Rf + 0.05);
      const add = (L, x, y, nx, ny) => { const p = L[L.length - 1]; L.push([x, y, nx, ny, p ? p[4] + Math.hypot(x - p[0], y - p[1]) : 0]); };
      add(inn, -W, H, 1, 0); add(inn, -W, (H + Rf) / 2, 1, 0);
      for (let k = 0; k <= NF; k++) { const a = PI + k / NF * PI / 2; add(inn, -(W - Rf) + Rf * Math.cos(a), Rf + Rf * Math.sin(a), -Math.cos(a), -Math.sin(a)); }
      add(inn, 0, 0, 0, 1);
      for (let k = 0; k <= NF; k++) { const a = 1.5 * PI + k / NF * PI / 2; add(inn, (W - Rf) + Rf * Math.cos(a), Rf + Rf * Math.sin(a), -Math.cos(a), -Math.sin(a)); }
      add(inn, W, (H + Rf) / 2, -1, 0); add(inn, W, H, -1, 0);
      // кромка: валик, трохи ширший за стінку, щоб край читався чітко
      const rl = TH / 2 + 0.03, lipR = [], lipL = [];
      for (let k = 0; k <= NL; k++) { const a = PI - k / NL * PI; lipR.push([W + TH / 2 + rl * Math.cos(a), H + rl * Math.sin(a) * 1.05, Math.cos(a), Math.sin(a), k / NL]); lipL.push([-W - TH / 2 + rl * Math.cos(a), H + rl * Math.sin(a) * 1.05, Math.cos(a), Math.sin(a), k / NL]); }
      const Ro = Rf + TH; add(out, W + TH + 0.0, H, 1, 0);
      for (let k = 0; k <= NO; k++) { const a = -k / NO * PI / 2; add(out, (W - Rf) + Ro * Math.cos(a), Rf + Ro * Math.sin(a), Math.cos(a), Math.sin(a)); }
      for (let k = 0; k <= NO; k++) { const a = 1.5 * PI - k / NO * PI / 2; add(out, -(W - Rf) + Ro * Math.cos(a), Rf + Ro * Math.sin(a), Math.cos(a), Math.sin(a)); }
      add(out, -W - TH, H, -1, 0);
      return { inn, lipR, lipL, out };
    }
    const at = (i, x, y) => { const o = i * 3; return [fp[o] + fr[o] * x + fu[o] * y, fp[o + 1] + fr[o + 1] * x + fu[o + 1] * y, fp[o + 2] + fr[o + 2] * x + fu[o + 2] * y]; };
    const dir = (i, x, y) => { const o = i * 3; return [fr[o] * x + fu[o] * y, fr[o + 1] * x + fu[o + 1] * y, fr[o + 2] * x + fu[o + 2] * y]; };
    const ang = (A, i, k) => { const a = i * 3, b = k * 3; return Math.acos(Math.max(-1, Math.min(1, A[a] * A[b] + A[a + 1] * A[b + 1] + A[a + 2] * A[b + 2]))) * 180 / PI; };
    // показ: біля стику вузька доріжка має той самий радіус дна, що й широкий жолоб
    const RJ = spec.rfJoin || 0, dsOf = map.pa.map((a, k) => map.ds);
    const rf = (i, s, L) => { const R0 = map.Rf[i]; if (!RJ || R0 >= RJ - 1e-3) return R0; const k = 1 - Math.min(sm(0, 4, s), sm(0, 4, L - s)); return Math.min(map.W[i] - 0.05, R0 + (RJ - R0) * k); };
    const len = []; map.pa.forEach((A, k) => { const c = [0]; for (let i = A + 1; i <= map.pb[k]; i++) c.push(c[c.length - 1] + Math.hypot(fp[i * 3] - fp[i * 3 - 3], fp[i * 3 + 1] - fp[i * 3 - 2], fp[i * 3 + 2] - fp[i * 3 - 1])); len.push(c); });
    const isGlass = spec.glass ? spec.glass(map) : () => false, skip = spec.skip ? spec.skip(map) : () => false;

    // ── жолоб уздовж кожного шляху ──
    map.pa.forEach((A, k) => {
      const Z = map.pb[k], S = len[k], Ltot = S[S.length - 1], sg = map.gs[A];
      const co = spec.cont ? spec.cont(k) : 0;   // 1 — початок, 2 — кінець шляху продовжує сусіда без розвилки: суцільно, без торця
      let i0 = A; if (map.pprev[k].length && !(co & 1)) while (i0 + 1 < Z && S[i0 + 1 - A] <= 0.6 + 1e-3) i0++;
      if (!k && spec.round) i0 = spec.round(map);
      // рамки: на прямих рідше, на віражах і де міняється ширина — кожна
      let rows = [[]], cur = rows[0];
      const cut = () => { if (cur.length) { cur = []; rows.push(cur); } };
      let last = -1;
      for (let i = i0; i <= Z; i++) {
        if (map.open[i] || skip(i)) { if (last >= 0 && cur.length && cur[cur.length - 1] !== i - 1) cur.push(i - 1); cut(); last = -1; continue; }
        const rfc = (map.roof[i] > 0) !== (map.roof[Math.min(Z, i + 1)] > 0) || (map.roof[i] > 0) !== (map.roof[Math.max(i0, i - 1)] > 0), edge = rfc || i === i0 || i === Z || last < 0 || (i + 1 <= Z && (map.open[i + 1] || skip(i + 1))) || isGlass(i) !== isGlass(Math.min(Z, i + 1)) || isGlass(i) !== isGlass(Math.max(i0, i - 1));
        if (edge || i - last >= 4 || ang(ft, last, Math.min(Z, i + 1)) > 3.6 || ang(fu, last, Math.min(Z, i + 1)) > 2.5 || Math.abs(map.W[Math.min(Z, i + 1)] - map.W[last]) > 0.12 || Math.abs(map.H[Math.min(Z, i + 1)] - map.H[last]) > 0.12) { cur.push(i); last = i; }
      }
      for (const R of rows) {
        if (R.length < 2) continue;
        // шматки по ~45 м: своя ділянка розгортки, свій відрізок індексів
        for (let q = 0; q < R.length - 1;) {
          let e = q + 1; const g = isGlass(R[q]) && isGlass(R[q + 1]); while (e < R.length - 1 && S[R[e] - A] - S[R[q] - A] < 45 && (isGlass(R[e]) && isGlass(R[e + 1])) === g && (map.roof[R[e]] > 0 && map.roof[R[e + 1]] > 0) === (map.roof[R[q]] > 0 && map.roof[R[q + 1]] > 0)) e++;
          strip(R.slice(q, e + 1), g, q === 0 && !(co & 1 && R[0] === i0), e === R.length - 1 && !(co & 2 && R[R.length - 1] === Z)); q = e;
        }
      }
      function strip(R, glass, capA, capB) {
        const sec = R.map(i => { const c = section(map.W[i], map.H[i], rf(i, S[i - A], Ltot)); c.roof = [-1, 0, 1].map(e => [e * (map.W[i] + 0.1), map.roof[i] + 0.02, 0, 1, 0]); return c; }), s0 = S[R[0] - A];
        const mi = Math.max(...sec.map(c => c.inn[c.inn.length - 1][4])), mo = Math.max(...sec.map(c => c.out[c.out.length - 1][4]));
        const wi = Math.max(12, Math.ceil(mi / TX)), wo = Math.max(8, Math.ceil(mo / TO)), h = Math.max(4, Math.ceil((S[R[R.length - 1] - A] - s0) / TS));
        const c1 = chart(wi, h), c2 = chart(wo + 6, h), knd = spec.kind ? spec.kind(map, k, R[0]) : 0; charts[c1].fix = charts[c2].fix = (capA ? 1 : 0) + (capB ? 2 : 0);
        // де на картинці світла лежить дно під кожною рамкою — звідти кульки беруть своє освітлення
        for (let i = R[0]; i <= R[R.length - 1]; i++) { const c = section(map.W[i], map.H[i], rf(i, S[i - A], Ltot)), l = c.inn[c.inn.length - 1][4], fw = Math.max(0.3, map.W[i] - map.Rf[i]), v = (S[i - A] - s0) / Math.max(1e-6, S[R[R.length - 1] - A] - s0) * (h - 1) + 0.5; floor.push([i, c1, (0.5 - fw / l) * (wi - 1) + 0.5, (0.5 + fw / l) * (wi - 1) + 0.5, v, fw]); }
        // сітка смуги: нормалі — з самої форми (поперек × уздовж), тож звуження й віражі освітлені правильно
        const grid = (mat, pick, tag) => {
          const q = part(mat), n = pick(sec[0]).length, base = q.P.length / 3, from = q.I.length, pos = R.map((i, r) => pick(sec[r]).map(p => at(i, p[0], p[1])));
          for (let r = 0; r < R.length; r++) { const i = R[r], L = pick(sec[r]), a = pos[Math.max(0, r - 1)], b = pos[Math.min(R.length - 1, r + 1)];
            for (let c = 0; c < n; c++) { const p = L[c], m = dir(i, p[2], p[3]), tx = b[c][0] - a[c][0], ty = b[c][1] - a[c][1], tz = b[c][2] - a[c][2], tl = 1 / (tx * tx + ty * ty + tz * tz || 1), d = (m[0] * tx + m[1] * ty + m[2] * tz) * tl;
              let nx = m[0] - tx * d, ny = m[1] - ty * d, nz = m[2] - tz * d; const l = 1 / Math.hypot(nx, ny, nz); nx *= l; ny *= l; nz *= l;
              const s = S[i - A], t = tag(p, L, sec[r]); vert(q, pos[r][c][0], pos[r][c][1], pos[r][c][2], nx, ny, nz, sg + s, t[0], t[1], t[2], t[3], t[4] + 0.5, (s - s0) / Math.max(1e-6, S[R[R.length - 1] - A] - s0) * (h - 1) + 0.5); } }
          for (let r = 0; r < R.length - 1; r++) for (let c = 0; c < n - 1; c++) { const a = base + r * n + c, b = a + n;
            q.I.push(a, a + 1, b, a + 1, b + 1, b); }
          // орієнтація: перевіряємо один трикутник
          orient(q, from); run(q, from);
        };
        // мітки рахуємо від повного перерізу — і тоді, коли стінки скляні й дно йде окремою сіткою
        const inTag = (p, L, c) => { const l = c.inn[c.inn.length - 1][4]; return [p[4] - l / 2, l / 2, knd, c1, p[4] / l * (wi - 1)]; }, outTag = (p, L, c) => { const l = c.out[c.out.length - 1][4]; return [p[4] - l / 2, l / 2, 2, c2, 3 + p[4] / l * (wo - 1)]; };
        if (glass) {
          const i0 = R[0], gy = glassY(map.H[i0], map.Rf[i0]) + 0.02; let gi = 2, go = 1; while (gi < NF && sec[0].inn[gi][1] > gy) gi++; while (go < NO && sec[0].out[go][1] > gy) go++;
          grid('in', c => c.inn.slice(gi, c.inn.length - gi), inTag); grid('glass', c => c.inn.slice(0, gi + 1), inTag); grid('glass', c => c.inn.slice(c.inn.length - gi - 1), inTag);
          grid('glip', c => c.lipR, p => [p[4], 1, 1, c2, wo + 3 + p[4] * 2]); grid('glip', c => c.lipL, p => [p[4], 1, 1, c2, p[4] * 2]);
          grid('out', c => c.out.slice(go, c.out.length - go), outTag);
        } else {
          grid('in', c => c.inn, inTag);
          grid('lip', c => c.lipR, p => [p[4], 1, 1, c2, wo + 3 + p[4] * 2]); grid('lip', c => c.lipL, p => [p[4], 1, 1, c2, p[4] * 2]);
          grid('out', c => c.out, outTag);
        }
        if (map.roof[R[0]] > 0 && map.roof[R[R.length - 1]] > 0 && !glass) grid('glass', c => c.roof, () => [0, 1, 0, c1, 0]);
        // торці: переріз матеріалу (без нього крізь відкритий кінець біля розвилки видно зворот оболонки)
        for (const [on, r, sg1] of [[capA, 0, -1], [capB, R.length - 1, 1]]) if (on) cap(R[r], sec[r], sg1, c2, wo, r ? h - 1 : 0, sg + S[R[r] - A]);
        ribs(R, S, A, sec, c2, wo, s0, h, sg, glass, map.sib[k].length ? 4.5 : 0.6, map.sib[k].length ? Ltot - 4.5 : 1e9);
      }
    });
    function orient(q, from) {
      const I = q.I; for (let t = from; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, P = q.P, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (nx * (q.N[a] + q.N[b] + q.N[c]) + ny * (q.N[a + 1] + q.N[b + 1] + q.N[c + 1]) + nz * (q.N[a + 2] + q.N[b + 2] + q.N[c + 2]) < 0) { const w = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = w; } }
    }
    function cap(i, c, sg1, ch, wo, v, s) {
      const q = part('lip'), from = q.I.length, o = i * 3, n = [ft[o] * sg1, ft[o + 1] * sg1, ft[o + 2] * sg1];
      const pt = (p, u) => { const w = at(i, p[0], p[1]); return vert(q, w[0], w[1], w[2], n[0], n[1], n[2], s, 0.5, 1, 1, ch, u + 0.5, v + 0.5); };
      // смужка між внутрішнім і зовнішнім контуром: рівномірно за часткою довжини
      const lerp = (L, t) => { const d = t * L[L.length - 1][4]; let k = 1; while (k < L.length - 1 && L[k][4] < d) k++; const a = L[k - 1], b = L[k], f = (d - a[4]) / (b[4] - a[4] || 1); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
      const M = 36, inn = c.inn, out = c.out.slice().reverse().map((p, k, L) => [p[0], p[1], 0, 0, L[0][4] - p[4]]); let pa = null;
      for (let k = 0; k <= M; k++) { const a = pt(lerp(inn, k / M), 3 + k / M * (wo - 1)), b = pt(lerp(out, k / M), 3 + (1 - k / M) * (wo - 1)); if (pa) q.I.push(pa[0], pa[1], a, pa[1], b, a); pa = [a, b]; }
      for (const L of [c.lipR, c.lipL]) { const b0 = L.map(p => pt(p, wo + 3)); for (let k = 1; k < b0.length - 1; k++) q.I.push(b0[0], b0[k], b0[k + 1]); }
      orient(q, from); run(q, from);
    }
    // ребра оболонки: дають масштаб і відчуття швидкості, коли траса видна збоку
    function ribs(R, S, A, sec, ch, wo, s0, h, sg, glass, sMin, sMax) {   // біля розвилок ребер немає: там вони протикали б перегородку
      const step = spec.rib; if (!step) return; const q = part('rib'), from = q.I.length, Send = S[R[R.length - 1] - A];
      for (let m = Math.ceil((s0 + 0.6) / step); m * step < Send - 0.6; m++) {
        const s = m * step; if (s < sMin || s > sMax) continue; let r = 0; while (r < R.length - 2 && S[R[r + 1] - A] < s) r++; const i = R[r] + Math.max(0, Math.min(R[r + 1] - R[r], Math.round((s - S[R[r] - A]) / map.ds))), c = section(map.W[i], map.H[i], rf(i, S[i - A], 1e9)), o = i * 3;
        const gy = glassY(map.H[i], map.Rf[i]) + 0.02, L = glass ? c.out.filter(p => p[1] <= gy) : c.out, d0 = spec.ribD || 0.16, w = spec.ribW || 0.17, base = q.P.length / 3, hl = c.out[c.out.length - 1][4], rc = chart(wo, 4);
        // чотири ряди: бік, верх, верх, бік
        const row = (dx, e0, nT, nO, v) => { for (const p of L) { const e = p === L[0] || p === L[L.length - 1] ? 0 : e0, a = at(i, p[0] + p[2] * e, p[1] + p[3] * e - (e0 && !e ? 0.12 : 0)), n = dir(i, p[2] * nO, p[3] * nO); vert(q, a[0] + ft[o] * dx, a[1] + ft[o + 1] * dx, a[2] + ft[o + 2] * dx, n[0] + ft[o] * nT, n[1] + ft[o + 1] * nT, n[2] + ft[o + 2] * nT, sg + s, p[4] - hl / 2, hl / 2, 3, rc, p[4] / hl * (wo - 1) + 0.5, v); } };
        row(-w, 0, -1, 0, 0.1); row(-w, d0, -1, 0, 1.0); row(-w, d0, 0, 1, 1.0); row(w, d0, 0, 1, 3.0); row(w, d0, 1, 0, 3.0); row(w, 0, 1, 0, 3.9);
        const n = L.length; for (const r0 of [0, 2, 4]) for (let k = 0; k < n - 1; k++) { const a = base + r0 * n + k, b = a + n; q.I.push(a, a + 1, b, a + 1, b + 1, b); }
      }
      orient(q, from); run(q, from);
    }

    // ── тіло обертання: чаша, вирва, колона. prof [[r, y], …] згори вниз чи навпаки, side: 1 — нормаль від осі, −1 — до осі ──
    function lathe(mat, c, prof, N, side, o) {
      o = o || {}; const q = part(mat), from = q.I.length, base = q.P.length / 3, acc = [0]; for (let j = 1; j < prof.length; j++) acc.push(acc[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
      const pl = o.planar, La = acc[acc.length - 1], tx = o.tx || 0.35, rm = Math.max(...prof.map(p => p[0])), a0 = o.a0 || 0, a1 = o.a1 == null ? 2 * PI : o.a1, w = pl ? Math.ceil(2 * La / tx) : Math.min(500, Math.max(6, Math.ceil(rm * (a1 - a0) / tx))), h = pl ? w : Math.min(500, Math.max(3, Math.ceil(La / tx))), ch = chart(w, h), sharp = o.sharp;
      // гострі злами профілю — подвоєні кільця
      const rows = []; for (let j = 0; j < prof.length - 1; j++) { const dx = prof[j + 1][0] - prof[j][0], dy = prof[j + 1][1] - prof[j][1], l = Math.hypot(dx, dy) || 1; rows.push([j, dy / l, -dx / l], [j + 1, dy / l, -dx / l]); }
      if (!sharp) for (let j = 1; j < rows.length - 1; j += 2) { const a = rows[j], b = rows[j + 1]; if (a[1] * b[1] + a[2] * b[2] > 0.55) { const x = a[1] + b[1], y = a[2] + b[2], l = Math.hypot(x, y) || 1; a[1] = b[1] = x / l; a[2] = b[2] = y / l; } }
      const f = Math.sign(side) * (prof[prof.length - 1][1] - prof[0][1] >= 0 ? 1 : -1) * (o.flip || 1);
      for (const [j, nr, nh] of rows) for (let i = 0; i <= N; i++) { const a = a0 + i / N * (a1 - a0), ca = Math.cos(a), sa = Math.sin(a); const e = o.ax, X = prof[j][0] * ca, Y = prof[j][1], Z = prof[j][0] * sa, nx = nr * f * ca, ny = nh * f, nz = nr * f * sa, w3 = (x, y, z, k) => e ? e[0][k] * x + e[1][k] * y + e[2][k] * z : k ? k > 1 ? z : y : x; vert(q, c[0] + w3(X, Y, Z, 0), c[1] + w3(X, Y, Z, 1), c[2] + w3(X, Y, Z, 2), w3(nx, ny, nz, 0), w3(nx, ny, nz, 1), w3(nx, ny, nz, 2), a * (o.rk || rm), acc[j], o.top != null ? o.top - c[1] - prof[j][1] : acc[acc.length - 1], o.kind || 4, ch, pl ? (acc[j] / La * ca * 0.5 + 0.5) * (w - 1) + 0.5 : i / N * (w - 1) + 0.5, pl ? (acc[j] / La * sa * 0.5 + 0.5) * (h - 1) + 0.5 : acc[j] / (La || 1) * (h - 1) + 0.5); }
      if (o.mark) zoneFl = { ch, c, a: [1, 0, 0], b: [0, 0, 1], u: w / 2, v: h / 2, du: (w - 1) / (2 * La), dv: (h - 1) / (2 * La) };
      for (let r = 0; r < rows.length; r += 2) for (let i = 0; i < N; i++) { const a = base + r * (N + 1) + i, b = a + N + 1; q.I.push(a, a + 1, b, a + 1, b + 1, b); }
      orient(q, from); run(q, from);
    }
    // брус: c — центр, осі ex/ey/ez з півдовжинами; bev — фаска
    function box(mat, c, ex, ey, ez, hx, hy, hz, o) {
      o = o || {}; const q = part(mat), from = q.I.length, tx = o.tx || 0.4, E = [ex, ey, ez], Hh = [hx, hy, hz];
      for (let a = 0; a < 3; a++) for (const s of [1, -1]) { if (o.only && !o.only(a, s)) continue; const u = (a + 1) % 3, v = (a + 2) % 3, w = Math.max(2, Math.min(300, Math.ceil(2 * Hh[u] / tx))), h = Math.max(2, Math.min(300, Math.ceil(2 * Hh[v] / tx))), ch = chart(w, h), b = q.P.length / 3; if (o.mark && a === 1 && s > 0) zoneFl = { ch, c, a: E[u], b: E[v], u: w / 2, v: h / 2, du: (w - 1) / (2 * Hh[u]), dv: (h - 1) / (2 * Hh[v]) };
        for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p = [0, 1, 2].map(k => c[k] + E[a][k] * s * Hh[a] + E[u][k] * (i * 2 - 1) * Hh[u] + E[v][k] * (j * 2 - 1) * Hh[v]); vert(q, p[0], p[1], p[2], E[a][0] * s, E[a][1] * s, E[a][2] * s, (i * 2 - 1) * Hh[u], (j * 2 - 1) * Hh[v], o.top != null ? o.top - p[1] : Math.max(Hh[u], Hh[v]), o.kind || 5, ch, i * (w - 1) + 0.5, j * (h - 1) + 0.5); }
        q.I.push(b, b + 1, b + 2, b, b + 2, b + 3); }
      orient(q, from); run(q, from);
    }
    // ніс перегородки: обтічник зі заокругленим верхом (у фізиці — стовп)
    function nose(p, d, R0, W1, LT, ybot, ytop) {
      const sd = [-d[2], 0, d[0]], loop = [], NS = 16, NT = 8;
      for (let k = NT; k >= 1; k--) { const t = k / NT, w = R0 + (W1 - R0) * t * t * (3 - 2 * t); loop.push([-LT * t, -w]); }
      for (let k = 0; k <= NS; k++) { const a = -PI / 2 + PI * k / NS; loop.push([R0 * Math.cos(a), R0 * Math.sin(a)]); }
      for (let k = 1; k <= NT; k++) { const t = k / NT, w = R0 + (W1 - R0) * t * t * (3 - 2 * t); loop.push([-LT * t, w]); }
      const n2 = loop.map((o, k) => { const a = loop[Math.max(0, k - 1)], b = loop[Math.min(loop.length - 1, k + 1)], x = b[1] - a[1], y = -(b[0] - a[0]), l = Math.hypot(x, y) || 1; return [x / l, y / l]; });
      const RL = 0.16, vp = [[0, ybot, 1, 0], [0, ytop - RL, 1, 0]]; for (let k = 1; k <= 4; k++) { const a = k / 4 * PI / 2; vp.push([-RL + RL * Math.cos(a), ytop - RL + RL * Math.sin(a), Math.cos(a), Math.sin(a)]); }
      const acc = [0]; for (let k = 1; k < loop.length; k++) acc.push(acc[k - 1] + Math.hypot(loop[k][0] - loop[k - 1][0], loop[k][1] - loop[k - 1][1]));
      const w = Math.ceil(acc[acc.length - 1] / 0.22), h = Math.ceil((ytop - ybot) / 0.22) + 4, ch = chart(w, h);
      const put = (mat, js) => { const q = part(mat), from = q.I.length, base = q.P.length / 3, n = js.length; loop.forEach((o, k) => { for (const j of js) { const v = vp[j], x = o[0] + n2[k][0] * v[0], y = o[1] + n2[k][1] * v[0]; vert(q, p[0] + d[0] * x + sd[0] * y, p[1] + v[1], p[2] + d[2] * x + sd[2] * y, (d[0] * n2[k][0] + sd[0] * n2[k][1]) * v[2], v[3], (d[2] * n2[k][0] + sd[2] * n2[k][1]) * v[2], acc[k], v[1], ytop, js.length > 2 ? 1 : 6, ch, acc[k] / acc[acc.length - 1] * (w - 1) + 0.5, Math.min(h - 0.5, (v[1] - ybot) / 0.22 + 0.5 + (j > 1 ? j * 0.4 : 0))); } });
        for (let k = 0; k < loop.length - 1; k++) for (let j = 0; j < n - 1; j++) { const a = base + k * n + j, b = a + n; q.I.push(a, a + 1, b, a + 1, b + 1, b); } orient(q, from); run(q, from); };
      put('nose', [0, 1]); put('lip', [1, 2, 3, 4, 5]);
      // верх — поперечними смужками між лівим і правим боком: форма не опукла, віяло з однієї точки лишало діри
      const q = part('lip'), from = q.I.length, ids = loop.map((o, k) => { const x = o[0] - n2[k][0] * RL, y = o[1] - n2[k][1] * RL; return vert(q, p[0] + d[0] * x + sd[0] * y, p[1] + ytop, p[2] + d[2] * x + sd[2] * y, 0, 1, 0, 0, 0.5, 2, 1, ch, acc[k] / acc[acc.length - 1] * (w - 1) + 0.5, h - 0.5); }), m = ids.length;
      for (let k = 0; k < (m >> 1); k++) { const a = ids[k], b = ids[k + 1], c = ids[m - 1 - k], e = ids[m - 2 - k]; if (b !== e) q.I.push(a, b, e); q.I.push(a, e, c); }
      orient(q, from); run(q, from);
    }

    // чотирикутник (плоский): p — чотири точки по колу, n — куди дивиться
    function quad(mat, p, n, o) {
      o = o || {}; const q = part(mat), from = q.I.length, tx = o.tx || 0.4, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), wd = Math.max(d(p[0], p[1]), d(p[2], p[3])), hd = Math.max(d(p[1], p[2]), d(p[3], p[0])), w = Math.max(2, Math.min(400, Math.ceil(wd / tx))), h = Math.max(2, Math.min(400, Math.ceil(hd / tx))), ch = chart(w, h), M = o.sub || 1, b = q.P.length / 3;
      for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) { const u = i / M, v = j / M, P = [0, 1, 2].map(k => (p[0][k] * (1 - u) + p[1][k] * u) * (1 - v) + (p[3][k] * (1 - u) + p[2][k] * u) * v); vert(q, P[0], P[1], P[2], n[0], n[1], n[2], (u - 0.5) * wd, (v - 0.5) * hd, Math.max(wd, hd) / 2, o.kind || 5, ch, u * (w - 1) + 0.5, v * (h - 1) + 0.5); }
      for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const a = b + j * (M + 1) + i, c = a + M + 1; q.I.push(a, a + 1, c, a + 1, c + 1, c); }
      if (o.mark) { const c = [0, 1, 2].map(k => (p[0][k] + p[2][k]) / 2), a = [0, 1, 2].map(k => (p[1][k] - p[0][k]) / wd), e = [0, 1, 2].map(k => (p[3][k] - p[0][k]) / hd); zoneFl = { ch, c, a, b: e, u: w / 2, v: h / 2, du: (w - 1) / wd, dv: (h - 1) / hd }; }
      orient(q, from); run(q, from);
    }
    // показ і фізика мають збігатись: кілок стоїть у власних осях рамки
    const pegAx = p => { const o = p.i * 3, u = p.a, t = [ft[o], ft[o + 1], ft[o + 2]]; return [[fr[o], fr[o + 1], fr[o + 2]], u, t]; }, pegAt = (p, y) => [0, 1, 2].map(k => p.p[k] + p.a[k] * (y - p.h));
    const kit = { joins, quad, pegAx, pegAt, map, part, vert, chart, run, orient, section, at, dir, lathe, box, nose, len, rf, TH };
    if (map.posts.length) noses(kit, spec);
    if (spec.extra) spec.extra(kit);

    // ── розкладка ділянок світла полицями ──
    const AW = spec.atlasW || 1024, PAD = 2, ord = charts.map((c, k) => k).sort((a, b) => charts[b].h - charts[a].h); let x = PAD, y = PAD, hh = 0;
    for (const k of ord) { const c = charts[k]; if (x + c.w + PAD > AW) { x = PAD; y += hh + PAD; hh = 0; } c.x = x; c.y = y; x += c.w + PAD; hh = Math.max(hh, c.h); }
    const AH = Math.ceil((y + hh + PAD) / 4) * 4;
    for (const [i, k, u0, u1, v, fw] of floor) { const c = charts[k], o = i * 5; FL[o] = (c.x + u0) / AW; FL[o + 1] = FL[o + 3] = (c.y + v) / AH; FL[o + 2] = (c.x + u1) / AW; FL[o + 4] = fw; }
    if (zoneFl) { const z = zoneFl, c = charts[z.ch]; z.u = (c.x + z.u) / AW; z.v = (c.y + z.v) / AH; z.du /= AW; z.dv /= AH; }
    const out = []; for (const q of Object.values(parts)) {
      const V = q.P.length / 3, L = new Float32Array(V * 2); for (let i = 0; i < V; i++) { const c = charts[q.C[i]]; L[i * 2] = (c.x + Math.min(c.w - 0.5, q.L[i * 2])) / AW; L[i * 2 + 1] = (c.y + Math.min(c.h - 0.5, q.L[i * 2 + 1])) / AH; }
      const P = new Float32Array(q.P), I = V > 65535 ? new Uint32Array(q.I) : new Uint16Array(q.I);
      for (const r of q.runs) { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = r.from; i < r.from + r.n; i++) for (let k = 0; k < 3; k++) { const v = P[I[i] * 3 + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; } r.c = mn.map((v, k) => (v + mx[k]) / 2); r.r = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2; }
      // сусідні шматки одного матеріалу — однією командою малювання, поки їхня куля не більша за 42 м
      const M = []; for (const r of q.runs) { const m = M[M.length - 1]; if (m && m.from + m.n === r.from) { const d = Math.hypot(m.c[0] - r.c[0], m.c[1] - r.c[1], m.c[2] - r.c[2]), R = Math.max(m.r, r.r, (d + m.r + r.r) / 2); if (R < 42) { const f = R <= m.r ? 0 : R <= r.r ? 1 : d ? (R - m.r) / d : 0; m.c = m.c.map((v, k) => v + (r.c[k] - v) * f); m.r = R; m.n += r.n; continue; } } M.push(r); } q.runs = M;
      out.push({ mat: q.mat, P, N: new Float32Array(q.N), A: new Float32Array(q.A), L, I, runs: q.runs });
    }
    return { parts: out, w: AW, h: AH, fl: FL, flZ: zoneFl, joins: joins.map(j => j.map(q => [charts[q].x, charts[q].y, charts[q].w, charts[q].h])), fix: charts.filter(c => c.fix).map(c => [c.x, c.y, c.w, c.h, c.fix]) };
  }

  // носи й хвости перегородок: куди дивиться обтічник, видно з рамок поруч (розвилка — проти течії, злиття — за течією)
  function noses(K, spec) {
    const m = K.map;
    for (const p of m.posts) {
      let best = null; for (let k = 0; k < m.pa.length; k++) for (const [i, start] of [[m.pa[k], 1], [m.pb[k], 0]]) { const o = i * 3, d = Math.hypot(m.fp[o] - p.x, m.fp[o + 1] - p.y, m.fp[o + 2] - p.z); if (start ? m.pprev[k].length && m.sib[k].length : m.sib[k].length) if (!best || d < best[0]) best = [d, i, start]; }
      if (!best || best[0] > 9) continue; const o = best[1] * 3, sg = best[2] ? -1 : 1, l = Math.hypot(m.ft[o], m.ft[o + 2]) || 1;
      K.nose([p.x, p.y, p.z], [m.ft[o] * sg / l, 0, m.ft[o + 2] * sg / l], p.r, K.TH + 0.02, spec.noseL || 2.6, -p.h - 0.35, p.h + 0.26);
    }
  }
  root.MB3Geo = { build, TH, glassY };
})(typeof window !== 'undefined' ? window : globalThis);
