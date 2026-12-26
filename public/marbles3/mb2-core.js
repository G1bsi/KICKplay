/* ══════════════════════════════════════════════════════════════
   Шарики 2.0 — ядро симуляції (без DOM і без рушія фізики).
   Розраховано на 1000 кульок: власна фізика під жанр.
   • Траса — рамки через 0.5 м (позиція, напрям T, «вгору» U, «вправо» R) і переріз жолоба:
     підлога y=0, заокруглення радіуса Rf, борти x=±W висотою H. Кулька штовхається від цього
     перерізу аналітично — без трикутників і без широкої фази.
   • Вирва під контейнером і фінішна чаша — тіла обертання (профіль r(h)).
   • Кілки — циліндри вздовж «вгору» рамки.
   • Кулька ↔ кулька — сітка-хеш (комірка = діаметр), позиційна корекція + імпульс.
   Зони кульки: 0 — контейнер і вирва, 1 — траса, 2 — фінішна чаша.
   ══════════════════════════════════════════════════════════════ */
(function (root) {
  const R = 0.5, D = 2 * R;
  const G = 15;                 // гравітація (трохи важча — відчуття швидкості)
  const SUB = 2, DT = 1 / 60;   // крок кадру й підкроки
  const E_WALL = 0.32, E_BALL = 0.22, FR_ROLL = 0.04, VMAX = 30, AIR = 0.012;
  const STUCK_V = 0.35, STUCK_T = 2.2;
  const BOOST_A = 16, BOOST_V = 14;   // прискорення на бусті (м/с²) і до якої швидкості вздовж траси
  const BOOST_KEEP_A = 7;             // після стрілок і до фінішу: підтримка швидкості BOOST_V (м/с²)
  const BUMP = 7.5;             // швидкість, з якою хмарний бампер відкидає кульку
  const HASH = 8192;            // розмір хеш-таблиці (степінь 2)

  // ── карта ──
  // Траса — один шлях (j.frames) або кілька (j.paths: [{frames, next, s0, scale}]) — розвилки й злиття.
  // Шляхи склеюються в один масив рамок (кулька тримається діапазону свого шляху); у кінці шляху
  // кулька переходить на найближчий за положенням початок наступного (на розвилці — у ту доріжку,
  // навпроти якої опинилась). Прогрес: s0 шляху + пройдене × scale (паралельні гілки — спільний відрізок).
  function loadMap(j) {
    const paths = j.paths || [{ frames: j.frames, next: [] }];
    let n = 0; for (const P of paths) n += P.frames.p.length;
    const fp = new Float32Array(n * 3), ft = new Float32Array(n * 3), fu = new Float32Array(n * 3), fr = new Float32Array(n * 3);
    const W = new Float32Array(n), H = new Float32Array(n), Rf = new Float32Array(n), open = new Uint8Array(n);
    const tube = new Uint8Array(n);     // 1 — повна кругла труба радіуса W (петля, барабан): вісь на висоті W над дном
    const roof = new Float32Array(n);   // стеля над жолобом (скло пачинко, тунель): 0 — немає
    const pathOf = new Int16Array(n), gs = new Float32Array(n), gsc = new Float32Array(n);
    const pa = [], pb = [], pnext = [], pprev = paths.map(() => []);
    let o = 0;
    paths.forEach((P, k) => {
      const F = P.frames, m = F.p.length, s0 = P.s0 || 0, sc = P.scale || 1;
      pa.push(o); pb.push(o + m - 1); pnext.push(P.next || []);
      for (let i = 0; i < m; i++) {
        const g = o + i;
        for (let q = 0; q < 3; q++) { fp[g * 3 + q] = F.p[i][q]; ft[g * 3 + q] = F.T[i][q]; fu[g * 3 + q] = F.U[i][q]; fr[g * 3 + q] = F.R[i][q]; }
        W[g] = F.W[i]; H[g] = F.H[i]; Rf[g] = F.Rf[i]; open[g] = F.open[i]; if (F.roof) roof[g] = F.roof[i]; if (F.tube) tube[g] = F.tube[i];
        pathOf[g] = k; gs[g] = s0 + i * j.ds * sc; gsc[g] = sc;
      }
      o += m;
    });
    pnext.forEach((nx, k) => nx.forEach(q => pprev[q].push(k)));
    // сусідні доріжки однієї розвилки (спільний попередній шлях)
    const sib = paths.map((P, k) => pprev[k].length ? paths.map((_, q) => q).filter(q => q !== k && pprev[q].join() === pprev[k].join()) : []);
    const ends = pb.filter((e, k) => !pnext[k].length);
    const map = {
      raw: j, n, ds: j.ds, fp, ft, fu, fr, W, H, Rf, open, roof, tube,
      sinks: paths.map(P => P.sink || null),       // раковини: шлях, де кульки кружляють у чаші, доки не впадуть у злив (sink: {c, prof, exitY, k})
      live: j.live || [],                          // рухомі пристрої: диски, гейзери, маятники, барабани (див. liveStep)
      pathOf, gs, gsc, pa, pb, pnext, pprev, sib, endIdx: ends[0],
      // запас «товщини» борту для розрахунку: скільки кулька може заглибитись у борт і ще бути відштовхнутою
      // (стандарт 0.3 / 0.6 м; траси з різкими злиттями дають більше)
      wallT: j.wallT || 0.3, edgeT: j.edgeT || 0.6,
      len: Math.max(...ends.map(e => gs[e])),
      funnel: { c: j.funnel.c, prof: j.funnel.prof, exitY: j.funnel.exitY },
      bowl: { c: j.bowl.c, prof: j.bowl.prof },
      box: j.box, eliminate: !!j.eliminate,
      pegs: j.pegs.map(p => ({ x: p.p[0], y: p.p[1], z: p.p[2], ax: p.a[0], ay: p.a[1], az: p.a[2], r: p.r, h: p.h, i: p.i })),
    };
    map.pegs.sort((a, b) => a.i - b.i);
    map.faces = []; for (let i = 1; i < n; i++) if (pathOf[i] === pathOf[i - 1] && map.open[i - 1] && !map.open[i]) map.faces.push(i);
    map.gapStarts = []; for (let i = 1; i < n; i++) if (pathOf[i] === pathOf[i - 1] && !map.open[i - 1] && map.open[i]) map.gapStarts.push(i);   // губи трамплінів
    map.pegWin = j.pegWin || 4;                      // скільки рамок у кожен бік шукати кілки (великі перешкоди — більше)
    map.pegFirst = map.pegs.length ? map.pegs[0].i - map.pegWin - 2 : 1e9; map.pegLast = map.pegs.length ? map.pegs[map.pegs.length - 1].i + map.pegWin + 2 : -1;
    map.pegsMove = j.pegsMove !== 0;                 // «Гнев Зевса» — колони стоять на місці
    // хмарні бампери: циліндри, що відкидають кульку з запасом енергії (як у пінболі)
    map.bumpers = (j.bumpers || []).map(p => ({ x: p.p[0], y: p.p[1], z: p.p[2], ax: p.a[0], ay: p.a[1], az: p.a[2], r: p.r, h: p.h, i: p.i, hit: 0 }));
    map.storm = j.storm || [];                       // ділянки рамок, куди б'ють блискавки
    map.boost = j.boost || [];                       // бусти: ділянки рамок, де кульку розганяє вздовж траси
    map.posts = (j.posts || []).map(p => ({ x: p.p[0], y: p.p[1], z: p.p[2], r: p.r, h: p.h }));   // нерухомі вертикальні стовпи (носи перегородок)
    map.maxPen = j.maxPen || 0;
    map.floorT = j.floorT || 0.3;                    // запас «товщини» підлоги: під тиском купи кульку не продавлює крізь дно
    map.startRound = j.startRound || 0;               // закруглений початок траси: центр півкола на цій відстані від рамки 0
    map.cap = j.cap || [];                           // стеля швидкості [від, до, м/с] — круті віражі, вежі-спіралі
    // обертові балки з арками: c — центр на підлозі, u — «вгору», r0 — напрям плеча при куті 0, w — рад/с,
    // arm — півдовжина, teeth — [x, півширина] зубців до підлоги, hb — [низ, верх] балки над арками, th — півтовщина
    map.spinners = (j.spinners || []).map(p => {
      const u = p.u, a = p.r0, b = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]];   // b = u × r0
      return { c: p.c, u, e1: a, e2: b, w: p.w, ph: p.ph || 0, arm: p.arm, teeth: p.teeth, hb: p.hb, th: p.th, i: p.i };
    });
    return map;
  }

  // ── створення гонки ──
  // opts.noWin — індекси кульок, що не можуть виграти (тіньовий бан): їдуть як усі, але не перелітають провал на трампліні
  // (на трасі без провалу — вилітають за борт на 70% траси); переможець — лише допущений
  function createSim(nicks, map, rnd, opts) {
    rnd = rnd || Math.random;
    const N = nicks.length;
    const s = {
      map, N, nicks,
      px: new Float32Array(N), py: new Float32Array(N), pz: new Float32Array(N),
      vx: new Float32Array(N), vy: new Float32Array(N), vz: new Float32Array(N),
      zone: new Uint8Array(N), idx: new Int32Array(N), prog: new Float32Array(N),
      alive: new Uint8Array(N).fill(1), fin: new Uint8Array(N), fallT: new Float32Array(N), stuck: new Float32Array(N),
      finT: new Float32Array(N), elimT: new Float32Array(N), cause: new Array(N).fill(''),
      cellOf: new Int32Array(N), cellStart: new Int32Array(HASH + 1), cellBalls: new Int32Array(N),
      t: 0, raceT: 0, raceOn: false, gateOpen: false, frame: 0, subT: 0,
      seed: Math.floor(rnd() * 0x7fffffff), rnd, strikes: [], noWin: new Uint8Array(N), ejected: new Uint8Array(N), ghost: new Uint8Array(N), weakV: new Float32Array(N), ejT: new Float32Array(N), struckT: new Float32Array(N).fill(-99), pegOff: new Float32Array(map.pegs.length), pegV: new Float32Array(map.pegs.length),
      finishOrder: [], eliminated: [], firstFinishT: null, done: false, kicks: 0, oob: 0,
    };
    // напрям обертання балок — свій на кожну гонку (від зерна): потік зносить то в один бік, то в інший
    s.spinW = map.spinners.map((p, q) => p.w * (hash2(s.seed, 9001 + q, 7) < 0.5 ? -1 : 1));
    if (opts && opts.noWin) for (const i of opts.noWin) if (i >= 0 && i < N) { s.noWin[i] = 1; s.weakV[i] = 5.2 + rnd() * 0.9; }
    s.liveW = map.live.map((p, q) => (p.w || 0) * (p.rnd && hash2(s.seed, 9100 + q, 7) < 0.5 ? -1 : 1));   // напрям обертання — свій на кожну гонку
    s.liveHit = map.live.map(() => -9);   // коли востаннє вдарили (для показу)
    // розставляємо кульки в контейнері ярусами (порядок з розіграшу: перші — ближче до центру нижнього ярусу)
    const B = map.box, half = B.half - 0.6, step = 1.06;
    const per = Math.floor((2 * half) / step) + 1;
    const slots = [];
    // стійка укладка: кожен наступний ярус лежить у ямках попереднього (зсув на пів кроку),
    // висота ярусу sqrt(D² − step²/2) — кульки не «осідають» і не тремтять на заставці
    const lh = Math.sqrt(Math.max(0.2, D * D - step * step / 2)) + 0.01;
    for (let l = 0; slots.length < N; l++) {
      const off = (l % 2) * step / 2, cnt = per - (l % 2);
      for (let a = 0; a < cnt; a++) for (let b = 0; b < cnt; b++) slots.push([-half + off + a * step, B.c[1] + R + 0.02 + l * lh, -half + off + b * step, l]);
    }
    slots.sort((p, q) => p[3] - q[3] || (Math.hypot(p[0], p[2]) - Math.hypot(q[0], q[2])));
    for (let i = 0; i < N; i++) {
      const sl = slots[i];
      s.px[i] = B.c[0] + sl[0] + (rnd() - 0.5) * 0.04; s.py[i] = sl[1]; s.pz[i] = B.c[2] + sl[2] + (rnd() - 0.5) * 0.04;
    }
    // наперед «утрамбовуємо» купу з сильним гасінням швидкостей — на заставці кульки вже лежать спокійно
    for (let k = 0; k < 240; k++) substep(s, DT / SUB);
    for (let i = 0; i < N; i++) s.vx[i] = s.vy[i] = s.vz[i] = 0;
    return s;
  }

  // ── сітка-хеш для пар кульок ──
  function cellKey(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    return ((ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791)) & (HASH - 1);
  }
  function buildHash(s) {
    const { cellStart, cellBalls, cellOf, N } = s;
    cellStart.fill(0);
    for (let i = 0; i < N; i++) {
      if (!s.alive[i] || s.fin[i] === 2 || s.ghost[i]) { cellOf[i] = -1; continue; }   // «привид» (приречений заблокований) нікого не штовхає
      const k = cellKey(s.px[i], s.py[i], s.pz[i]); cellOf[i] = k; cellStart[k + 1]++;
    }
    for (let k = 0; k < HASH; k++) cellStart[k + 1] += cellStart[k];
    const fill = s._fill || (s._fill = new Int32Array(HASH));
    fill.set(cellStart.subarray(0, HASH));
    for (let i = 0; i < N; i++) { const k = cellOf[i]; if (k >= 0) cellBalls[fill[k]++] = i; }
  }
  function ballBall(s) {
    const { px, py, pz, vx, vy, vz, cellStart, cellBalls, cellOf, N } = s;
    const D2 = D * D;
    for (let i = 0; i < N; i++) {
      if (cellOf[i] < 0) continue;
      const x = px[i], y = py[i], z = pz[i];
      const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const k = (((ix + dx) * 73856093) ^ ((iy + dy) * 19349663) ^ ((iz + dz) * 83492791)) & (HASH - 1);
        for (let q = cellStart[k], e = cellStart[k + 1]; q < e; q++) {
          const j = cellBalls[q]; if (j <= i) continue;
          const ex = px[j] - x, ey = py[j] - y, ez = pz[j] - z, d2 = ex * ex + ey * ey + ez * ez;
          if (d2 >= D2 || d2 < 1e-10) continue;
          const d = Math.sqrt(d2), nx = ex / d, ny = ey / d, nz = ez / d, ov = (D - d) * 0.5;
          px[i] -= nx * ov; py[i] -= ny * ov; pz[i] -= nz * ov; px[j] += nx * ov; py[j] += ny * ov; pz[j] += nz * ov;
          const rv = (vx[j] - vx[i]) * nx + (vy[j] - vy[i]) * ny + (vz[j] - vz[i]) * nz;
          if (rv < 0) {
            const jm = -(1 + (rv < -1 ? E_BALL : 0)) * rv * 0.5;
            vx[i] -= jm * nx; vy[i] -= jm * ny; vz[i] -= jm * nz; vx[j] += jm * nx; vy[j] += jm * ny; vz[j] += jm * nz;
          }
        }
      }
    }
  }

  // відштовхнути кульку i від поверхні: нормаль n (одинична, «з поверхні до кульки»), глибина pen
  function resolve(s, i, nx, ny, nz, pen) {
    // траса з глибоким «запасом» борту: виштовхуємо не більше maxPen за підкрок — інакше кулька помітно «стрибала» вбік
    if (s.map.maxPen && pen > s.map.maxPen) pen = s.map.maxPen;
    s.px[i] += nx * pen; s.py[i] += ny * pen; s.pz[i] += nz * pen;
    const vn = s.vx[i] * nx + s.vy[i] * ny + s.vz[i] * nz;
    if (vn < 0) {
      // повільний дотик (кочення, лежання) — без відскоку, інакше кулька дрібно тремтить
      const k = (1 + (vn < -1.2 ? E_WALL : 0)) * vn;
      s.vx[i] -= k * nx; s.vy[i] -= k * ny; s.vz[i] -= k * nz;
      // кочення: невелике тертя дотичної складової
      const f = 1 - FR_ROLL * Math.min(1, -vn * 0.25);
      s.vx[i] *= f; s.vy[i] *= f; s.vz[i] *= f;
    }
  }

  // тіло обертання: профіль [(r, h)] навколо вертикальної осі в точці c; кулька всередині
  function lathe(s, i, c, prof) {
    const dx = s.px[i] - c[0], dz = s.pz[i] - c[2], h = s.py[i] - c[1];
    const rho = Math.hypot(dx, dz) || 1e-6, ux = dx / rho, uz = dz / rho;
    let best = 1e9, bq = 0, bh = 0;
    for (let k = 0; k + 1 < prof.length; k++) {
      const a = prof[k], b = prof[k + 1];
      const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey;
      let t = ((rho - a[0]) * ex + (h - a[1]) * ey) / (L2 || 1); t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = a[0] + ex * t, qy = a[1] + ey * t, d2 = (rho - qx) * (rho - qx) + (h - qy) * (h - qy);
      if (d2 < best) { best = d2; bq = qx; bh = qy; }
    }
    const d = Math.sqrt(best);
    if (d >= R || d < 1e-6) return;
    // нормаль від поверхні до кульки (у площині r-h); кулька всередині — нормаль має бути «до осі/вгору»
    let nr = (rho - bq) / d, nh = (h - bh) / d;
    resolve(s, i, nr * ux, nh, nr * uz, R - d);
  }

  // трек: найближча рамка (локальний пошук) і зіткнення з перерізом
  // найближча до кульки рамка з переліку (початки/кінці сусідніх шляхів)
  function nearestFrame(s, i, list) {
    const fp = s.map.fp; let best = list[0], bd = 1e18;
    for (const k of list) { const ex = s.px[i] - fp[k * 3], ey = s.py[i] - fp[k * 3 + 1], ez = s.pz[i] - fp[k * 3 + 2], d2 = ex * ex + ey * ey + ez * ez; if (d2 < bd) { bd = d2; best = k; } }
    return best;
  }
  function trackStep(s, i, hop) {
    const m = s.map, fp = m.fp;
    const x = s.px[i], y = s.py[i], z = s.pz[i];
    let bi = s.idx[i], bd = 1e18;
    const pk = m.pathOf[bi], A = m.pa[pk], Z = m.pb[pk];
    if (m.sinks[pk]) return sinkStep(s, i, pk, m.sinks[pk]);
    const lo = Math.max(A, bi - 4), hi = Math.min(Z, bi + 10);
    for (let k = lo; k <= hi; k++) {
      const ex = x - fp[k * 3], ey = y - fp[k * 3 + 1], ez = z - fp[k * 3 + 2], d2 = ex * ex + ey * ey + ez * ez;
      if (d2 < bd) { bd = d2; bi = k; }
    }
    s.idx[i] = bi;
    const o = bi * 3, ft = m.ft, fu = m.fu, fr = m.fr;
    const ex = x - fp[o], ey = y - fp[o + 1], ez = z - fp[o + 2];
    const lx = ex * fr[o] + ey * fr[o + 1] + ez * fr[o + 2];
    const ly = ex * fu[o] + ey * fu[o + 1] + ez * fu[o + 2];
    const ls = ex * ft[o] + ey * ft[o + 1] + ez * ft[o + 2];
    s.prog[i] = m.gs[bi] + ls * m.gsc[bi];
    if (m.live.length) liveStep(s, i, bi);
    const W = m.W[bi], H = m.H[bi], Rf = m.Rf[bi];
    // закруглений початок траси: стінка-півколо (радіус = півширина жолоба) навколо точки startRound від рамки 0
    if (m.startRound && pk === 0 && bi - A < m.startRound / m.ds + 4) {
      const oA = A * 3, ax0 = x - fp[oA], ay0 = y - fp[oA + 1], az0 = z - fp[oA + 2];
      const sA = ax0 * ft[oA] + ay0 * ft[oA + 1] + az0 * ft[oA + 2], xA = ax0 * fr[oA] + ay0 * fr[oA + 1] + az0 * fr[oA + 2], yA = ax0 * fu[oA] + ay0 * fu[oA + 1] + az0 * fu[oA + 2];
      const Wr = m.W[A];
      if (sA < m.startRound && yA > -0.9 && yA < m.H[A]) {
        const dsx = sA - m.startRound, d = Math.hypot(dsx, xA);
        if (d > Wr - R && d < Wr + m.wallT) {
          const nt = -dsx / d, nr = -xA / d;
          resolve(s, i, ft[oA] * nt + fr[oA] * nr, ft[oA + 1] * nt + fr[oA + 1] * nr, ft[oA + 2] * nt + fr[oA + 2] * nr, d - (Wr - R));
        }
      }
    }
    if (bi === A && ls < 0) {
      const pv = m.pprev[pk];
      // початок траси — задня стінка; початок гілки — кулька відкотилась назад у попередній шлях
      if (!pv.length || m.sinks[pv[0]]) resolve(s, i, ft[o], ft[o + 1], ft[o + 2], -ls);
      else if (ls < -0.6 && !hop) { s.idx[i] = nearestFrame(s, i, pv.map(q => m.pb[q])); return trackStep(s, i, 1); }
    }
    if (bi === Z && ls > 0) {
      const nx = m.pnext[pk];
      // кінець траси — кулька в чаші
      if (!nx.length) { if (ls > 0.2) { s.zone[i] = 2; return; } }
      // кінець шляху — на найближчий початок наступного (розвилка: доріжка навпроти кульки)
      else if (!hop) { s.idx[i] = nearestFrame(s, i, nx.map(q => m.pa[q])); return trackStep(s, i, 1); }
    }
    if (m.tube[bi]) {
      const cy = ly - W, d = Math.hypot(lx, cy);
      if (d > W + 0.9) { s.fallT[i] += DT / SUB; return; }
      s.fallT[i] = 0;
      if (d > W - R) resolve(s, i, -(fr[o] * lx + fu[o] * cy) / d, -(fr[o + 1] * lx + fu[o + 1] * cy) / d, -(fr[o + 2] * lx + fu[o + 2] * cy) / d, d - (W - R));
      return pegStep(s, i, bi);
    }
    const ax = Math.abs(lx);
    // торець траси за провалом: хто не долетів і йде нижче кромки — відбивається від торця і падає,
    // а не «підстрибує» на трасу
    for (let q = 0; q < m.faces.length; q++) {
      const f0 = m.faces[q]; if (bi < f0 - 6 || bi > f0 + 3) continue;
      const o0 = f0 * 3, ex0 = x - fp[o0], ey0 = y - fp[o0 + 1], ez0 = z - fp[o0 + 2];
      const ls0 = ex0 * ft[o0] + ey0 * ft[o0 + 1] + ez0 * ft[o0 + 2], ly0 = ex0 * fu[o0] + ey0 * fu[o0 + 1] + ez0 * fu[o0 + 2];
      const lx0 = ex0 * fr[o0] + ey0 * fr[o0 + 1] + ez0 * fr[o0 + 2];
      if (Math.abs(lx0) < m.W[f0] + 0.35 && ly0 < 0 && ly0 > -0.35 - R && ls0 > -R && ls0 < 0.6) resolve(s, i, -ft[o0], -ft[o0 + 1], -ft[o0 + 2], ls0 + R);
    }
    // розвилка: кулька перескочила перегородку — переходить у сусідню доріжку, де вона фізично є
    if (!hop && ax > W + m.wallT && m.sib[pk].length && bi - A < 80) {
      for (const q of m.sib[pk]) {
        const qa = m.pa[q], qb = m.pb[q], loc = bi - A;
        let bk = -1, bd2 = 1e18;
        for (let k = Math.max(qa, qa + loc - 14); k <= Math.min(qb, qa + loc + 14); k++) {
          const dx = x - fp[k * 3], dy = y - fp[k * 3 + 1], dz = z - fp[k * 3 + 2], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bd2) { bd2 = d2; bk = k; }
        }
        if (bk < 0) continue;
        const o2 = bk * 3, ex2 = x - fp[o2], ey2 = y - fp[o2 + 1], ez2 = z - fp[o2 + 2];
        const lx2 = ex2 * fr[o2] + ey2 * fr[o2 + 1] + ez2 * fr[o2 + 2], ly2 = ex2 * fu[o2] + ey2 * fu[o2 + 1] + ez2 * fu[o2 + 2];
        if (Math.abs(lx2) < m.W[bk] + m.wallT && ly2 > -0.9 && ly2 < m.H[bk] + 1.2) { s.idx[i] = bk; return trackStep(s, i, 1); }
      }
    }
    const onTrack = !m.open[bi] && ax < W + m.edgeT && ly > -0.6 - m.floorT && ly < H + 1.2;
    if (!onTrack) {
      if (!m.open[bi] || ly < -1.5) s.fallT[i] += DT / SUB; // поза жолобом або вже нижче провалу — падає
      return;
    }
    s.fallT[i] = 0;
    const inner = W - Rf;
    if (ax <= inner) {
      if (ly < R && ly > -m.floorT) resolve(s, i, fu[o], fu[o + 1], fu[o + 2], R - ly);
    } else if (ly < Rf) {
      const sx = lx > 0 ? 1 : -1, cx = sx * inner, cy = Rf;
      const dx = lx - cx, dy = ly - cy, d = Math.hypot(dx, dy) || 1e-6;
      if (d > Rf - R && d < Rf + m.wallT) {
        const pen = d - (Rf - R), nlx = -dx / d, nly = -dy / d;
        resolve(s, i, fr[o] * nlx + fu[o] * nly, fr[o + 1] * nlx + fu[o + 1] * nly, fr[o + 2] * nlx + fu[o + 2] * nly, pen);
      }
    }
    if (ly >= Rf * 0.5 && ly < H && ax > W - R && ax < W + m.wallT) {
      const sx = lx > 0 ? 1 : -1, pen = ax - (W - R);
      resolve(s, i, -fr[o] * sx, -fr[o + 1] * sx, -fr[o + 2] * sx, pen);
    }
    // стеля (скло над стіною-пачинко, склепіння тунелю): кулька не вилітає з-під неї
    const rfH = m.roof[bi];
    if (rfH > 0 && ly > rfH - R && ly < rfH + 1.2) resolve(s, i, -fu[o], -fu[o + 1], -fu[o + 2], ly - (rfH - R));
    pegStep(s, i, bi);
  }
  function pegStep(s, i, bi) {
    const m = s.map;
    // кілки поруч
    if (bi >= m.pegFirst && bi <= m.pegLast) {
      const P = m.pegs;
      for (let q = 0; q < P.length; q++) {
        const p = P[q]; if (p.i < bi - m.pegWin) continue; if (p.i > bi + m.pegWin) break;
        const off = s.pegOff[q];
        if (2 * p.h + off < 0.03) continue;                 // сховався в підлогу
        const qx = s.px[i] - p.x, qy = s.py[i] - p.y, qz = s.pz[i] - p.z;
        const along = qx * p.ax + qy * p.ay + qz * p.az - off;   // відносно зсунутого центру
        if (along > p.h + R || along < -p.h - R) continue;
        const rx = qx - p.ax * (along + off), ry = qy - p.ay * (along + off), rz = qz - p.az * (along + off), rd = Math.hypot(rx, ry, rz) || 1e-6;
        if (along <= p.h) {
          if (rd < p.r + R) resolve(s, i, rx / rd, ry / rd, rz / rd, p.r + R - rd);
        } else if (rd <= p.r) {
          // над кришкою — виштовхує вгору (кілок, що піднімається, підкидає кульку)
          resolve(s, i, p.ax, p.ay, p.az, p.h + R - along);
          if (s.pegV[q] > 0) { const vn = s.vx[i] * p.ax + s.vy[i] * p.ay + s.vz[i] * p.az; if (vn < s.pegV[q]) { const d = s.pegV[q] - vn; s.vx[i] += p.ax * d; s.vy[i] += p.ay * d; s.vz[i] += p.az * d; } }
        } else {
          // ребро кришки
          const ex = rd - p.r, ey = along - p.h, d = Math.hypot(ex, ey);
          if (d < R && d > 1e-6) { const nr = ex / d, na = ey / d; resolve(s, i, rx / rd * nr + p.ax * na, ry / rd * nr + p.ay * na, rz / rd * nr + p.az * na, R - d); }
        }
      }
    }
    // носи перегородок: вертикальні циліндри — кулька відскакує в одну з доріжок (без них проходила крізь намальований ніс)
    const PO = m.posts;
    for (let q = 0; q < PO.length; q++) {
      const p = PO[q], qy = s.py[i] - p.y;
      if (qy > p.h + R || qy < -p.h - R) continue;
      const qx = s.px[i] - p.x, qz = s.pz[i] - p.z, rd = Math.hypot(qx, qz);
      if (rd >= p.r + R || rd < 1e-6) continue;
      resolve(s, i, qx / rd, 0, qz / rd, p.r + R - rd);
    }
    // обертові балки: зубці (від підлоги) + балка над арками; кулька відштовхується з урахуванням швидкості балки
    const SP = m.spinners;
    for (let q = 0; q < SP.length; q++) {
      const p = SP[q]; if (p.i < bi - 30 || p.i > bi + 30) continue;
      const dx = s.px[i] - p.c[0], dy = s.py[i] - p.c[1], dz = s.pz[i] - p.c[2];
      const yy = dx * p.u[0] + dy * p.u[1] + dz * p.u[2];
      if (yy > p.hb[1] + R || yy < -R) continue;
      const px = dx * p.e1[0] + dy * p.e1[1] + dz * p.e1[2], pz = dx * p.e2[0] + dy * p.e2[1] + dz * p.e2[2];
      const w = s.spinW[q], th = p.ph + w * s.subT, ct = Math.cos(th), st = Math.sin(th);
      const lx = px * ct + pz * st, lz = -px * st + pz * ct;
      if (Math.abs(lx) > p.arm + R || Math.abs(lz) > p.th + R) continue;
      // найглибший дотик серед коробок (зубці + верхня балка)
      let best = null;
      const test = (x0, x1, y0, y1) => {
        const qx = lx < x0 ? x0 : lx > x1 ? x1 : lx, qy = yy < y0 ? y0 : yy > y1 ? y1 : yy, qz = lz < -p.th ? -p.th : lz > p.th ? p.th : lz;
        let ex = lx - qx, ey = yy - qy, ez = lz - qz, d = Math.hypot(ex, ey, ez);
        if (d >= R) return;
        if (d < 1e-6) { ex = 0; ey = 0; ez = lz >= 0 ? 1 : -1; d = 0; }   // центр усередині — виштовхуємо поперек балки
        const pen = d < 1e-6 ? p.th + R - Math.abs(lz) : R - d;
        if (!best || pen > best.pen) best = { nx: d < 1e-6 ? 0 : ex / d, ny: d < 1e-6 ? 0 : ey / d, nz: d < 1e-6 ? ez : ez / d, pen };
      };
      for (const t of p.teeth) test(t[0] - t[1], t[0] + t[1], 0, p.hb[1]);
      test(-p.arm, p.arm, p.hb[0], p.hb[1]);
      if (!best) continue;
      // нормаль у світі: x — уздовж плеча, y — «вгору», z — поперек
      const ax = p.e1[0] * ct + p.e2[0] * st, ay = p.e1[1] * ct + p.e2[1] * st, az = p.e1[2] * ct + p.e2[2] * st;
      const bx = -p.e1[0] * st + p.e2[0] * ct, by = -p.e1[1] * st + p.e2[1] * ct, bz = -p.e1[2] * st + p.e2[2] * ct;
      const nx = ax * best.nx + p.u[0] * best.ny + bx * best.nz, ny = ay * best.nx + p.u[1] * best.ny + by * best.nz, nz = az * best.nx + p.u[2] * best.ny + bz * best.nz;
      // швидкість балки в точці дотику: w·(u × r), r = lx·a + lz·b → w·(lx·b − lz·a)
      const vbx = w * (lx * bx - lz * ax), vby = w * (lx * by - lz * ay), vbz = w * (lx * bz - lz * az);
      s.px[i] += nx * best.pen; s.py[i] += ny * best.pen; s.pz[i] += nz * best.pen;
      const rvx = s.vx[i] - vbx, rvy = s.vy[i] - vby, rvz = s.vz[i] - vbz, vn = rvx * nx + rvy * ny + rvz * nz;
      if (vn < 0) { const k = (1 + 0.3) * vn; s.vx[i] -= k * nx; s.vy[i] -= k * ny; s.vz[i] -= k * nz; }
      s.stuck[i] = 0;
    }
    // хмарні бампери: відштовхують і додають швидкості вздовж нормалі (мінімум BUMP м/с)
    const BB = m.bumpers;
    for (let q = 0; q < BB.length; q++) {
      const p = BB[q]; if (p.i < bi - 8 || p.i > bi + 8) continue;
      const qx = s.px[i] - p.x, qy = s.py[i] - p.y, qz = s.pz[i] - p.z;
      const along = qx * p.ax + qy * p.ay + qz * p.az;
      if (along > p.h + R * 0.6 || along < -p.h - R) continue;
      const rx = qx - p.ax * along, ry = qy - p.ay * along, rz = qz - p.az * along, rd = Math.hypot(rx, ry, rz) || 1e-6;
      if (rd >= p.r + R) continue;
      const nx = rx / rd, ny = ry / rd, nz = rz / rd;
      s.px[i] += nx * (p.r + R - rd); s.py[i] += ny * (p.r + R - rd); s.pz[i] += nz * (p.r + R - rd);
      const vn = s.vx[i] * nx + s.vy[i] * ny + s.vz[i] * nz;
      const out = Math.max(BUMP, -vn * 1.15);
      if (vn < out) { const d = out - vn; s.vx[i] += nx * d; s.vy[i] += ny * d; s.vz[i] += nz * d; }
      p.hit = s.t;                                   // для підсвітки в рендері
    }
  }

  // ── рухомі пристрої карти (j.live). Усе — чиста функція часу гонки й зерна: рендер малює рівно те, що рахує фізика
  //  disc  {i, c, u, r, w, a, win}      — диск у підлозі, що крутиться й тягне за собою кульку тертям (a — чіпкість, 1/с)
  //  jet   {i, c, r, h, v, T, on, p, win} — гейзер: раз на T с із імовірністю p б'є протягом on с і надає кульці швидкість v
  //  swing {i, c, d, u, f, L, A, w, ph, r, hl, win} — маятник: капсула радіуса r (вісь f, півдовжина hl) на підвісі завдовжки L
  //  bump  {i, c, u, r, a, n, w, v, h, win} — обертовий відбійник: пелюстковий обрис r + a·cos(n·кут), удар надає щонайменше v назовні й тягне за обертом
  //  roll  {a, b, w, k}                 — барабан: стінки труби обертаються навколо осі траси
  function jetOn(s, q, t) { const p = s.map.live[q], tt = t + (p.ph || 0) + hash2(s.seed, 9300 + q, 1) * p.T * 4, k = Math.floor(tt / p.T); return hash2(s.seed, 9400 + q, k) < p.p ? Math.max(0, 1 - (tt - k * p.T) / p.on) : 0; }
  function swingAt(p, t) { return p.A * Math.sin(p.w * t + p.ph); }
  function liveStep(s, i, bi) {
    const V = s.map.live, h = DT / SUB;
    for (let q = 0; q < V.length; q++) {
      const p = V[q];
      if (p.k === 'roll') {
        if (bi < p.a || bi > p.b) continue;
        const m = s.map, o = bi * 3, ex = s.px[i] - m.fp[o], ey = s.py[i] - m.fp[o + 1], ez = s.pz[i] - m.fp[o + 2], W = m.W[bi];
        const lx = ex * m.fr[o] + ey * m.fr[o + 1] + ez * m.fr[o + 2], cy = ex * m.fu[o] + ey * m.fu[o + 1] + ez * m.fu[o + 2] - W, d = Math.hypot(lx, cy);
        if (d < W - R - 0.12) continue;
        const tx = -cy / d, ty = lx / d, gx = m.fr[o] * tx + m.fu[o] * ty, gy = m.fr[o + 1] * tx + m.fu[o + 1] * ty, gz = m.fr[o + 2] * tx + m.fu[o + 2] * ty;
        const dv = (s.liveW[q] * W - (s.vx[i] * gx + s.vy[i] * gy + s.vz[i] * gz)) * Math.min(1, p.kf * h); s.vx[i] += gx * dv; s.vy[i] += gy * dv; s.vz[i] += gz * dv;
        continue;
      }
      if (bi < p.i - p.win || bi > p.i + p.win) continue;
      if (p.k === 'swing') {
        const th = swingAt(p, s.subT), sn = Math.sin(th), cs = Math.cos(th), om = p.A * p.w * Math.cos(p.w * s.subT + p.ph) * p.L;
        let x = s.px[i] - p.c[0] - p.L * (sn * p.d[0] - cs * p.u[0]), y = s.py[i] - p.c[1] - p.L * (sn * p.d[1] - cs * p.u[1]), z = s.pz[i] - p.c[2] - p.L * (sn * p.d[2] - cs * p.u[2]);
        let f = x * p.f[0] + y * p.f[1] + z * p.f[2]; f = f < -p.hl ? -p.hl : f > p.hl ? p.hl : f; x -= p.f[0] * f; y -= p.f[1] * f; z -= p.f[2] * f;
        const d = Math.hypot(x, y, z); if (d >= p.r + R || d < 1e-6) continue; x /= d; y /= d; z /= d;
        const wx = om * (cs * p.d[0] + sn * p.u[0]), wy = om * (cs * p.d[1] + sn * p.u[1]), wz = om * (cs * p.d[2] + sn * p.u[2]), pen = Math.min(0.2, p.r + R - d);
        s.px[i] += x * pen; s.py[i] += y * pen; s.pz[i] += z * pen;
        const vn = (s.vx[i] - wx) * x + (s.vy[i] - wy) * y + (s.vz[i] - wz) * z; if (vn < 0) { const k = 1.3 * vn; s.vx[i] -= k * x; s.vy[i] -= k * y; s.vz[i] -= k * z; }
        const g = 0.35 - 0.05 * (s.vx[i] * p.f[0] + s.vz[i] * p.f[2]); if (g > 0) { s.vx[i] += p.f[0] * g; s.vz[i] += p.f[2] * g; }   // корпус ще й штовхає вперед: ніхто не катається на ньому вічно
        continue;
      }
      const x = s.px[i] - p.c[0], y = s.py[i] - p.c[1], z = s.pz[i] - p.c[2], u = p.u, hh = x * u[0] + y * u[1] + z * u[2], ax = x - u[0] * hh, ay = y - u[1] * hh, az = z - u[2] * hh;
      if (p.k === 'bump') {
        const d = Math.hypot(ax, ay, az), far = p.r + p.a + R; if (d >= far || d < 1e-6 || hh < -R || hh > p.h + R) continue;
        // осі в площині підлоги: e — «праворуч» рамки, z = e × u; кут росте так само, як у обертанні навколо u
        const m = s.map, o = p.i * 3, w = s.liveW[q], ex = m.fr[o], ey = m.fr[o + 1], ez = m.fr[o + 2], zx = ey * u[2] - ez * u[1], zy = ez * u[0] - ex * u[2], zz = ex * u[1] - ey * u[0];
        const th = -Math.atan2(ax * zx + ay * zy + az * zz, ax * ex + ay * ey + az * ez) - w * s.subT, ro = p.r + p.a * Math.cos(p.n * th), sl = -p.a * p.n * Math.sin(p.n * th) / ro, g = 1 / Math.sqrt(1 + sl * sl), pen = R - (d - ro) * g; if (pen <= 0) continue;
        const rx = ax / d, ry = ay / d, rz = az / d, tx = u[1] * rz - u[2] * ry, ty = u[2] * rx - u[0] * rz, tz = u[0] * ry - u[1] * rx, nx = (rx - tx * sl) * g, ny = (ry - ty * sl) * g, nz = (rz - tz * sl) * g, k = Math.min(0.25, pen);
        s.px[i] += nx * k; s.py[i] += ny * k; s.pz[i] += nz * k;
        const vn = s.vx[i] * nx + s.vy[i] * ny + s.vz[i] * nz, vt = s.vx[i] * tx + s.vy[i] * ty + s.vz[i] * tz; const v = p.v * (1 + 0.45 * Math.min(0, nx * m.ft[o] + ny * m.ft[o + 1] + nz * m.ft[o + 2]));   /* назад, угору схилом, — слабше: гонка не тупцює */ if (vn < v) { const dn = v - vn, dt = (w * d - vt) * 0.35; s.vx[i] += nx * dn + tx * dt; s.vy[i] += ny * dn + ty * dt; s.vz[i] += nz * dn + tz * dt; }
        s.stuck[i] = 0; s.liveHit[q] = s.subT; continue;
      }
      if (ax * ax + ay * ay + az * az > p.r * p.r) continue;
      if (p.k === 'disc') {
        if (hh > R + 0.2 || hh < -R) continue;
        const w = s.liveW[q], sx = w * (u[1] * az - u[2] * ay), sy = w * (u[2] * ax - u[0] * az), sz = w * (u[0] * ay - u[1] * ax), a = Math.min(1, p.a * h);
        s.vx[i] += (sx - s.vx[i]) * a; s.vy[i] += (sy - s.vy[i]) * a; s.vz[i] += (sz - s.vz[i]) * a;
      } else if (p.k === 'jet') {
        if (hh > p.h || hh < -R || !(jetOn(s, q, s.subT) > 0)) continue;
        const j = 0.92 + 0.16 * hash2(s.seed, i, q), side = (hash2(s.seed, i + 5000, q) - 0.5) * (p.side || 0), o = p.i * 3, m = s.map; if (s.vy[i] > p.v[1] * 0.8) continue;
        s.vx[i] = p.v[0] * j + m.fr[o] * side; s.vy[i] = p.v[1] * j; s.vz[i] = p.v[2] * j + m.fr[o + 2] * side; s.stuck[i] = 0;
      }
    }
  }
  // раковина: кулька кружляє в чаші обертання, помалу гублячи швидкість, і падає у злив — на початок наступного шляху
  function sinkStep(s, i, pk, sk) {
    const m = s.map, A = m.pa[pk], Z = m.pb[pk], y = s.py[i] - sk.c[1], P = sk.prof, top = P[P.length - 1][1];
    s.fallT[i] = 0;
    if (y < sk.exitY) { s.idx[i] = m.pa[m.pnext[pk][0]]; return trackStep(s, i, 1); }
    const f = Math.max(0, Math.min(1, (top - y) / (top - sk.exitY))), b = A + Math.round(f * (Z - A)); s.idx[i] = b; s.prog[i] = m.gs[A] + f * (m.gs[Z] - m.gs[A]);
    lathe(s, i, sk.c, P);
    const dx = s.px[i] - sk.c[0], dz = s.pz[i] - sk.c[2], d = Math.hypot(dx, dz), RR = P[P.length - 1][0] - R;
    if (d > RR) resolve(s, i, -dx / d, 0, -dz / d, d - RR);   // край чаші: далі не вилітає
    const k = 1 - (sk.k || 0.3) * DT / SUB; s.vx[i] *= k; s.vz[i] *= k;
  }

  // ── рухомі кілки: кожен за власним випадковим розкладом то ховається в підлогу, то виїжджає.
  // Розклад — чиста функція від часу й зерна гонки: рендер рахує те саме, що й фізика.
  function hash2(seed, a, b) {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ seed;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  }
  const PEG_TR = 0.4;   // секунд на опускання / підйом
  // 0 — піднятий, 1 — повністю в підлозі
  function pegLevel(seed, q, t) {
    const L = 2.6 + hash2(seed, q, -1) * 2.8;
    const tt = t + hash2(seed, q, -2) * L, k = Math.floor(tt / L), u = (tt - k * L);
    if (hash2(seed, q, k) > 0.5) return 0;
    const a = (0.08 + hash2(seed, q, k + 7777) * 0.3) * L, b = Math.min(L - PEG_TR - 0.05, a + PEG_TR + (0.25 + hash2(seed, q, k + 999) * 0.35) * L);
    const sm = x => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };
    return sm((u - a) / PEG_TR) * (1 - sm((u - b) / PEG_TR));
  }
  function pegsAt(s, t, outOff, outV) {
    const P = s.map.pegs;
    if (!s.map.pegsMove) { outOff.fill(0); if (outV) outV.fill(0); return; }
    for (let q = 0; q < P.length; q++) {
      const D = 2 * P[q].h + 0.08, o = -pegLevel(s.seed, q, t) * D;
      if (outV) outV[q] = (o - outOff[q]) / (DT / SUB);
      outOff[q] = o;
    }
  }

  function boxStep(s, i) {
    const B = s.map.box, h = B.half;
    const lx = s.px[i] - B.c[0], lz = s.pz[i] - B.c[2], y = s.py[i];
    if (y > B.c[1] - 0.6 && y < B.c[1] + B.h + 2) {
      if (lx > h - R) resolve(s, i, -1, 0, 0, lx - (h - R)); else if (lx < -h + R) resolve(s, i, 1, 0, 0, -h + R - lx);
      if (lz > h - R) resolve(s, i, 0, 0, -1, lz - (h - R)); else if (lz < -h + R) resolve(s, i, 0, 0, 1, -h + R - lz);
      if (!s.gateOpen && y < B.c[1] + R) resolve(s, i, 0, 1, 0, B.c[1] + R - y);
    }
  }

  function substep(s, h) {
    const m = s.map, N = s.N;
    s.subT += h; pegsAt(s, s.subT, s.pegOff, s.pegV);
    for (let i = 0; i < N; i++) {
      if (!s.alive[i] || s.fin[i] === 2) continue;
      s.vy[i] -= G * h;
      const air = 1 - AIR * h; s.vx[i] *= air; s.vy[i] *= air; s.vz[i] *= air;
      const v2 = s.vx[i] * s.vx[i] + s.vy[i] * s.vy[i] + s.vz[i] * s.vz[i];
      if (v2 > VMAX * VMAX) { const k = VMAX / Math.sqrt(v2); s.vx[i] *= k; s.vy[i] *= k; s.vz[i] *= k; }
      s.px[i] += s.vx[i] * h; s.py[i] += s.vy[i] * h; s.pz[i] += s.vz[i] * h;
    }
    buildHash(s);
    ballBall(s);
    for (let i = 0; i < N; i++) {
      if (!s.alive[i] || s.fin[i] === 2) continue;
      const zn = s.zone[i];
      if (zn === 0) {
        // до старту купа в контейнері лежить спокійно (підлога без тертя інакше дає вічне ковзання)
        if (!s.gateOpen) { s.vx[i] *= 0.9; s.vz[i] *= 0.9; if (s.vy[i] > 0) s.vy[i] *= 0.9; }
        boxStep(s, i);
        if (s.py[i] < m.box.c[1] - 0.5) lathe(s, i, m.funnel.c, m.funnel.prof);
        s.prog[i] = (s.py[i] - m.box.c[1]) * -0.01 - 30;   // поки в контейнері/вирві — всі майже рівні
        if (s.py[i] < m.funnel.exitY) { s.zone[i] = 1; s.idx[i] = 0; }
      } else if (zn === 1) {
        trackStep(s, i);
      } else {
        lathe(s, i, m.bowl.c, m.bowl.prof);
      }
    }
  }

  // ── крок кадру: підкроки, фініш, вибування, «застряглі», відлік ──
  function step(s) {
    const h = DT / SUB, m = s.map;
    for (let k = 0; k < SUB; k++) substep(s, h);
    s.t += DT; s.frame++;
    stormTick(s, DT);
    if (s.raceOn) s.raceT += DT;
    for (let i = 0; i < s.N; i++) {
      if (!s.alive[i]) continue;
      // заблокований таки долетів до чаші — вилітає з неї за край (і вибуває); рендер домалює політ
      if (s.zone[i] === 2 && !s.fin[i] && s.noWin[i]) {
        const b = m.bowl.c, dx = s.px[i] - b[0], dz = s.pz[i] - b[2], d = Math.hypot(dx, dz) || 1;
        s.vx[i] = dx / d * 9; s.vz[i] = dz / d * 9; s.vy[i] = 9;
        s.alive[i] = 0; s.elimT[i] = s.raceT; s.cause[i] = 'вылетел с трассы'; s.eliminated.push(i);
        continue;
      }
      if (s.zone[i] === 2 && !s.fin[i]) {
        s.fin[i] = 1; s.finT[i] = s.raceT; s.prog[i] = m.len + 10;
        s.finishOrder.push(i);
        if (s.firstFinishT == null && !s.noWin[i]) { s.firstFinishT = s.raceT; if (s.onWinner) s.onWinner(i); }
      }
      // край миски для тих, хто вже фінішував: розігнана кулька не вистрибує за борт (на місця не впливає)
      if (s.fin[i] && s.zone[i] === 2) {
        const b = m.bowl.c, P = m.bowl.prof, e = P[P.length - 1], dx = s.px[i] - b[0], dz = s.pz[i] - b[2], d = Math.hypot(dx, dz), y = s.py[i] - b[1];
        if (d > e[0] - R && y > -1 && y < e[1] + 5) { const vn = (s.vx[i] * dx + s.vz[i] * dz) / d; if (vn > 0) { const k = 1.4 * vn / d; s.vx[i] -= dx * k; s.vz[i] -= dz * k; if (s.vy[i] > 2) s.vy[i] = 2; } }
      }
      if (s.fin[i] === 1 && s.raceT - s.finT[i] > 4) s.fin[i] = 2;
      // буст: на ділянці зі стрілками кулька розганяється вздовж траси (до BOOST_V)
      if (s.alive[i] && s.zone[i] === 1 && m.boost.length) {
        const b = s.idx[i];
        // [від, до] — розгін на смузі й підтримка швидкості до кінця траси; [від, до, 0] — лише на самій смузі (траси з розвилками)
        for (const r of m.boost) if (b >= r[0] && (r[2] !== 0 || b <= r[1])) {
          // на стрілках — розгін; після них буст тримає швидкість до кінця траси (м'якше, щоб не смикало)
          const a = b <= r[1] ? BOOST_A : BOOST_KEEP_A;
          const o = b * 3, vf = s.vx[i] * m.ft[o] + s.vy[i] * m.ft[o + 1] + s.vz[i] * m.ft[o + 2];
          if (vf < BOOST_V && !m.open[b]) { const d = Math.min(a * DT, BOOST_V - vf); s.vx[i] += m.ft[o] * d; s.vy[i] += m.ft[o + 1] * d; s.vz[i] += m.ft[o + 2] * d; }
          break;
        }
      }
      // стеля швидкості на ділянці (вежі-спіралі, круті віражі): швидша кулька перелітала б борт
      if (s.alive[i] && s.zone[i] === 1 && m.cap.length) {
        const b = s.idx[i];
        for (const r of m.cap) if (b >= r[0] && b <= r[1]) {
          const v2 = s.vx[i] * s.vx[i] + s.vy[i] * s.vy[i] + s.vz[i] * s.vz[i];
          if (v2 > r[2] * r[2]) { const k = r[2] / Math.sqrt(v2); s.vx[i] *= k; s.vy[i] *= k; s.vz[i] *= k; }
          break;
        }
      }
      // тіньовий бан: заблокований вилітає з траси.
      //  • у провалі (трамплін) — гасимо швидкість уперед: не долітає;
      //  • запасний варіант — на 70% траси викидає за борт (на трасі з грозою — блискавкою)
      if (s.noWin[i] && s.alive[i] && !s.fin[i] && s.zone[i] === 1 && (!s.ejected[i] || s.t - s.ejT[i] > 2.5)) {   // повернувся на трасу — ще раз
        const b = s.idx[i];
        // на розгоні перед трампліном (останні ~6 м) плавно втрачає швидкість, як від тертя, — злітає слабше і по звичайній дузі
        // не долітає. У повітрі вже нічого не робимо. Із цього моменту — «привид»: його не штовхають і він нікого не збиває
        const g0 = m.gapStarts.find(g => b >= g - 12 && b < g);
        if (g0 != null) {
          const o = b * 3, vf = s.vx[i] * m.ft[o] + s.vz[i] * m.ft[o + 2], target = s.weakV[i];
          if (vf > target) { const f = Math.max(target / vf, 0.95); s.vx[i] *= f; s.vz[i] *= f; }
          s.ghost[i] = 1;
        }
        else if (!m.faces.length && s.prog[i] > m.len * 0.7) {   // траса без провалу — запасний варіант
          if (m.storm.length) { const x = s.px[i], y = s.py[i] - 0.3, z = s.pz[i]; s.strikes.push({ x, y, z, hit: strike(s, x, y, z, 1.2, STORM_POWER, s.rnd), t: s.raceT }); }
          else eject(s, i, s.rnd);
        }
      }     // фінішер «зникає» з чаші
      // падіння з траси: кілька секунд поза жолобом — вибув (або повертається на трасу)
      if (s.zone[i] === 1 && s.fallT[i] > 1.4) {
        const o = s.idx[i] * 3;
        if (m.eliminate && s.py[i] < m.fp[o + 1] - 4) {
          s.alive[i] = 0; s.elimT[i] = s.raceT;
          s.cause[i] = s.t - s.struckT[i] < 5 ? 'сбит молнией' : (s.ghost[i] && !s.ejected[i]) || m.open[s.idx[i]] || m.open[Math.max(0, s.idx[i] - 6)] ? 'не допрыгнул' : 'вылетел с трассы';
          s.eliminated.push(i); s.fallT[i] = 0;
        } else if (!m.eliminate || s.py[i] < m.fp[o + 1] - 12) {
          s.px[i] = m.fp[o]; s.py[i] = m.fp[o + 1] + 1; s.pz[i] = m.fp[o + 2]; s.vx[i] = s.vy[i] = s.vz[i] = 0; s.fallT[i] = 0; s.oob++;
        }
      }
      // застряг — поштовх уперед по трасі
      if (s.raceOn && s.zone[i] === 1 && !s.fin[i]) {
        const v2 = s.vx[i] * s.vx[i] + s.vy[i] * s.vy[i] + s.vz[i] * s.vz[i];
        if (v2 < STUCK_V * STUCK_V) { s.stuck[i] += DT; if (s.stuck[i] > STUCK_T) { const o = s.idx[i] * 3, kk = s.noWin[i] ? 12 : 3; s.vx[i] += m.ft[o] * kk; s.vy[i] += 2; s.vz[i] += m.ft[o + 2] * kk; s.stuck[i] = 0; s.kicks++; } }   // заблокований, що скотився з трампліна, штовхаємо сильніше: злітає в провал
        else s.stuck[i] = 0;
      }
    }
    // кінець: усі фінішували/вибули, або 60 с після першого фінішу
    if (!s.done) {
      let left = 0; for (let i = 0; i < s.N; i++) if (s.alive[i] && !s.fin[i]) left++;
      if (!left || (s.firstFinishT != null && s.raceT - s.firstFinishT > 60)) s.done = true;
    }
  }
  // удар блискавки в точку (x, y, z): кульки в радіусі r отримують поштовх угору й від центру
  // (сила спадає до краю). Повертає індекси зачеплених — для спалахів у рендері.
  function strike(s, x, y, z, r, power, rnd) {
    rnd = rnd || Math.random;
    const hit = [];
    for (let i = 0; i < s.N; i++) {
      if (!s.alive[i] || s.fin[i] || s.zone[i] !== 1) continue;
      const dx = s.px[i] - x, dy = s.py[i] - y, dz = s.pz[i] - z, d = Math.hypot(dx, dy, dz);
      if (d > r) continue;
      const k = 1 - d / r, hd = Math.hypot(dx, dz) || 1e-6;
      s.struckT[i] = s.t;
      if (s.noWin[i]) { eject(s, i, rnd); hit.push(i); continue; }
      const side = power * 0.7 * k * (0.6 + 0.8 * rnd());
      s.vx[i] += dx / hd * side + (rnd() - 0.5) * 2; s.vz[i] += dz / hd * side + (rnd() - 0.5) * 2;
      s.vy[i] += power * k * (0.75 + 0.5 * rnd());
      s.stuck[i] = 0; hit.push(i);
    }
    return hit;
  }
  // викинути кульку за борт: убік від середини жолоба (вздовж «вправо» рамки) + угору — перелітає будь-який борт
  function eject(s, i, rnd) {
    const m = s.map, o = s.idx[i] * 3;
    const lx = (s.px[i] - m.fp[o]) * m.fr[o] + (s.py[i] - m.fp[o + 1]) * m.fr[o + 1] + (s.pz[i] - m.fp[o + 2]) * m.fr[o + 2];
    const sd = Math.abs(lx) > 0.3 ? Math.sign(lx) : (rnd() < 0.5 ? -1 : 1);
    const sp = 9 + rnd() * 3;
    s.vx[i] = m.fr[o] * sd * sp + m.ft[o] * 3; s.vz[i] = m.fr[o + 2] * sd * sp + m.ft[o + 2] * 3;
    s.vy[i] = 8 + rnd() * 3;
    s.ejected[i] = 1; s.ejT[i] = s.t; s.stuck[i] = 0; s.ghost[i] = 1;
  }
  // гроза: поки гонка йде, раз на 1.1–2.6 с блискавка б'є в кульку, що зараз у грозовій ділянці
  // (ціль — випадкова кулька з тих, хто там; так удар припадає туди, де густо). Події — у s.strikes для рендера.
  const STORM_R = 2.8, STORM_POWER = 12.5;
  function stormTick(s, dt) {
    const m = s.map; if (!m.storm.length || !s.raceOn || s.done) return;
    s.stormT = (s.stormT == null ? 1.5 : s.stormT) - dt;
    if (s.stormT > 0) return;
    s.stormT = 1.1 + s.rnd() * 1.5;
    const cand = [];
    for (let i = 0; i < s.N; i++) {
      if (!s.alive[i] || s.fin[i] || s.zone[i] !== 1) continue;
      const b = s.idx[i];
      for (const r of m.storm) if (b >= r[0] && b <= r[1]) { cand.push(i); break; }
    }
    if (!cand.length) return;
    const banned = cand.filter(i => s.noWin[i] && (!s.ejected[i] || s.t - s.ejT[i] > 2.5));
    const t = banned.length && s.rnd() < 0.75 ? banned[Math.floor(s.rnd() * banned.length)] : cand[Math.floor(s.rnd() * cand.length)];
    const x = s.px[t] + (s.rnd() - 0.5) * 1.2, y = s.py[t] - 0.3, z = s.pz[t] + (s.rnd() - 0.5) * 1.2;
    const hit = strike(s, x, y, z, STORM_R, STORM_POWER, s.rnd);
    s.strikes.push({ x, y, z, hit, t: s.raceT });
  }
  function openGate(s) { s.gateOpen = true; s.raceOn = true; }
  // підсумковий порядок: фінішери за часом, далі — хто далі проїхав, далі — вибулі (останній вибулий вище)
  function standings(s) {
    const out = s.finishOrder.filter(i => !s.noWin[i]).concat(s.finishOrder.filter(i => s.noWin[i]));
    const rest = [];
    for (let i = 0; i < s.N; i++) if (s.alive[i] && !s.fin[i]) rest.push(i);
    rest.sort((a, b) => s.prog[b] - s.prog[a]);
    return out.concat(rest, s.eliminated.slice().reverse());
  }
  root.MB2Core = { jetOn, swingAt, loadMap, createSim, step, openGate, standings, pegsAt, strike, R, DT };
})(typeof window !== 'undefined' ? window : globalThis);
