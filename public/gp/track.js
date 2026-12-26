/* ══════════════════════════════════════════════════════════════
   track.js — власна траса нічної гонки: геометрія, відбійники, бордюри, щогли, трибуни.
   Чисте ядро без DOM і three: його читають симуляція (sim.js, тести в node), рендер, HUD (мінікарта).

   Осі: метри, Y угору, полотно — площина y = 0.
   s — відстань уздовж руху від лінії старту-фінішу, 0…L.
   d — зміщення вбік від осі полотна: d > 0 — ЛІВОРУЧ за рухом, d < 0 — праворуч.
   ψ (psi) — курс: напрямок руху = (sin ψ, cos ψ) у (x, z); ліва нормаль = (cos ψ, −sin ψ).
   kap — кривина dψ/ds: > 0 — поворот ліворуч, < 0 — праворуч. Внутрішній бік повороту — d зі знаком kap.
   Коло йде за годинниковою стрілкою, якщо дивитися згори (x праворуч, z униз).
   ══════════════════════════════════════════════════════════════ */

// ламана (x, z) і радіус скруглення кута — «конструктор» траси
const POLY = [
  [392, 0, 30],      // T1  правий, найважче гальмування
  [352, 118, 60],    // T2  лівий
  [446, 232, 22],    // T3  правий — шпилька
  [262, 250, 90],    // T4  правий швидкий
  [130, 160, 46],    // T5  лівий
  [48, 268, 42],     // T6  правий — вихід на задню пряму
  [-430, 292, 30],   // T7  правий після задньої прямої
  [-410, 168, 34],   // T8  лівий
  [-492, 108, 30],   // T9  правий
  [-484, 0, 44],     // T10 правий — вихід на головну пряму
];
export const HALF = 6.5;                 // пів ширини полотна між білими лініями
export const START_X = 70;               // де на головній прямій стоїть лінія старту-фінішу
export const GRID_STEP = 8, GRID_D = 3;  // решітка: крок між місцями вздовж і зміщення двох колонок

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function buildTrack() {
  // 1. ламана зі скругленнями → щільні точки (крок ~0,25 м)
  const n = POLY.length, raw = [];
  for (let i = 0; i < n; i++) {
    const [px, pz] = POLY[(i - 1 + n) % n], [cx, cz, r] = POLY[i], [qx, qz] = POLY[(i + 1) % n];
    let ax = px - cx, az = pz - cz, bx = qx - cx, bz = qz - cz; const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); ax /= la; az /= la; bx /= lb; bz /= lb;
    const ang = Math.acos(Math.max(-1, Math.min(1, ax * bx + az * bz))), t = r / Math.tan(ang / 2);   // дотичні точки дуги
    const s0x = cx + ax * t, s0z = cz + az * t, s1x = cx + bx * t, s1z = cz + bz * t;
    let mx = ax + bx, mz = az + bz; const lm = Math.hypot(mx, mz); mx /= lm; mz /= lm; const h = r / Math.sin(ang / 2), ox = cx + mx * h, oz = cz + mz * h;
    let a0 = Math.atan2(s0z - oz, s0x - ox), a1 = Math.atan2(s1z - oz, s1x - ox), da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    if (raw.length) { const p = raw[raw.length - 1], l = Math.hypot(s0x - p[0], s0z - p[1]), k = Math.max(1, Math.round(l * 4)); for (let j = 1; j < k; j++) raw.push([p[0] + (s0x - p[0]) * j / k, p[1] + (s0z - p[1]) * j / k]); }
    const k = Math.max(2, Math.round(Math.abs(da) * r * 4)); for (let j = 0; j <= k; j++) { const a = a0 + da * j / k; raw.push([ox + Math.cos(a) * r, oz + Math.sin(a) * r]); }
  }
  { const p = raw[raw.length - 1], q = raw[0], l = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.round(l * 4); for (let j = 1; j < k; j++) raw.push([p[0] + (q[0] - p[0]) * j / k, p[1] + (q[1] - p[1]) * j / k]); }

  const resample = (P, step) => {   // рівний крок по замкненій кривій
    const m = P.length, cum = [0]; for (let i = 1; i <= m; i++) { const a = P[i - 1], b = P[i % m]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    // довжина кола — до мікрона: останні цифри Math.sin у різних браузерів різні, а від L рахує фізика (сервер і сторінка мають збігатись)
    const L = Math.round(cum[m] * 1e6) / 1e6, N = Math.round(L / step), ds = L / N, X = new Float64Array(N), Z = new Float64Array(N); let j = 0;
    for (let k = 0; k < N; k++) { const s = k * ds; while (cum[j + 1] < s) j++; const f = (s - cum[j]) / (cum[j + 1] - cum[j]), a = P[j], b = P[(j + 1) % m]; X[k] = a[0] + (b[0] - a[0]) * f; Z[k] = a[1] + (b[1] - a[1]) * f; }
    return { X, Z, N, L, ds };
  };
  // 2. перехідні криві: гаусове згладжування положень (кривина наростає плавно, як у справжніх поворотах)
  let R = resample(raw, 1); {
    const sig = 7, rad = 22, w = []; let sum = 0; for (let k = -rad; k <= rad; k++) { const g = Math.exp(-k * k / (2 * sig * sig)); w.push(g); sum += g; }
    const P = []; for (let i = 0; i < R.N; i++) { let x = 0, z = 0; for (let k = -rad; k <= rad; k++) { const q = (i + k + R.N) % R.N, g = w[k + rad] / sum; x += R.X[q] * g; z += R.Z[q] * g; } P.push([x, z]); }
    R = resample(P, 1);
  }
  // 3. s = 0 — лінія старту-фінішу
  const { N, L, ds } = R; let best = 0, bd = 1e9; for (let i = 0; i < N; i++) { const q = Math.hypot(R.X[i] - START_X, R.Z[i]); if (q < bd) { bd = q; best = i; } }
  const F = () => new Float32Array(N), x = F(), z = F(), tx = F(), tz = F(), nx = F(), nz = F(), psi = F(), kap = F();
  for (let i = 0; i < N; i++) { x[i] = R.X[(i + best) % N]; z[i] = R.Z[(i + best) % N]; }
  for (let i = 0; i < N; i++) { const a = (i - 1 + N) % N, b = (i + 1) % N, dx = x[b] - x[a], dz = z[b] - z[a], l = Math.hypot(dx, dz); tx[i] = dx / l; tz[i] = dz / l; nx[i] = tz[i]; nz[i] = -tx[i]; psi[i] = Math.atan2(tx[i], tz[i]); }
  { const k0 = F(); for (let i = 0; i < N; i++) { let q = psi[(i + 2) % N] - psi[(i - 2 + N) % N]; while (q > Math.PI) q -= 2 * Math.PI; while (q < -Math.PI) q += 2 * Math.PI; k0[i] = q / (4 * ds); }
    for (let i = 0; i < N; i++) { let q = 0; for (let k = -3; k <= 3; k++) q += k0[(i + k + N) % N]; kap[i] = q / 7; } }

  // 4. повороти: відрізки, де кривина помітна
  const corners = []; {
    let i0 = -1; const on = i => Math.abs(kap[((i % N) + N) % N]) > 1 / 260; let st = 0; while (on(st)) st++;
    for (let q = st; q <= st + N; q++) {
      const flip = i0 >= 0 && on(q) && Math.sign(kap[q % N]) !== Math.sign(kap[i0 % N]);
      if ((!on(q) || flip) && i0 >= 0) { if (q - i0 > 12) { let ap = i0, m = 0; for (let k = i0; k < q; k++) if (Math.abs(kap[k % N]) > m) { m = Math.abs(kap[k % N]); ap = k; } corners.push({ s0: i0 % N * ds, s1: q % N * ds, apex: ap % N * ds, len: (q - i0) * ds, dir: Math.sign(kap[ap % N]), r: 1 / m }); } i0 = -1; }
      if (on(q) && i0 < 0) i0 = q;
    }
    corners.sort((a, b) => a.apex - b.apex); corners.forEach((c, k) => { c.n = k + 1; });
  }

  // 5. відбійники: відстань від осі до стіни ліворуч і праворуч (обидві додатні)
  const wallL = F().fill(12.5), wallR = F().fill(12.5), ds2 = (a, b) => { let q = a - b; while (q > L / 2) q -= L; while (q < -L / 2) q += L; return q; };
  for (const c of corners) {   // зовні повороту — зона вильоту, найширша там, куди винесе машину
    const out = c.dir > 0 ? wallR : wallL, inn = c.dir > 0 ? wallL : wallR, sharp = Math.min(1, 34 / c.r), wide = 9 + 17 * sharp;
    for (let i = 0; i < N; i++) { const q = ds2(i * ds, c.apex), a = -c.len / 2 - 18, b = c.len / 2 + 34; out[i] = Math.max(out[i], 12.5 + wide * sm(a - 42, a + 14, q) * (1 - sm(b - 10, b + 62, q))); const k = sm(-c.len / 2 - 36, -c.len / 2 + 8, q) * (1 - sm(c.len / 2 - 8, c.len / 2 + 36, q)); inn[i] += (10.5 - inn[i]) * k; }
  }
  const straight = (x0, x1, f) => { for (let i = 0; i < N; i++) if (Math.abs(z[i]) < 6 && tx[i] > 0.9) { const k = sm(x0 - 40, x0, x[i]) * (1 - sm(x1, x1 + 40, x[i])); if (k > 0) f(i, k); } };
  straight(-330, 268, (i, k) => { wallL[i] += (10.2 - wallL[i]) * k; });          // головна трибуна — впритул
  straight(-300, 252, (i, k) => { wallR[i] += (9.6 - wallR[i]) * k; });           // стінка піт-лейна
  const soft = A => { const B = A.slice(); for (let i = 0; i < N; i++) { let q = 0; for (let k = -10; k <= 10; k++) q += B[(i + k + N) % N]; A[i] = q / 21; } }; for (let k = 0; k < 2; k++) { soft(wallL); soft(wallR); }
  // лице огорожі: перед стіною на вильотах стоять пінні блоки (1.74 м) й шини (2.09 м) — машина має впиратись у них, а не в бетон за ними. Ділянки — ті самі, що в PLAN (world.js)
  const face = (W, Z, sg) => {   // лінію стіни зсуваємо по її нормалі: де стіна йде навскіс, лице зміщується ще й уздовж траси
    const A = W.slice(); for (const [a, b, dep] of Z) { let p0 = null; for (let q = a - 6; q <= b + 6; q += ds / 4) {
      const f = q / ds, i = Math.floor(f), j = (i + 1) % N, u = f - i, w = W[i] + (W[j] - W[i]) * u, D = dep * Math.max(0, Math.min((q - a + 6) / 6, (b + 6 - q) / 6, 1)), sl = (W[(i + 2) % N] - W[(i - 1 + N) % N]) / (3 * ds), g = 1 - kap[i] * sg * w, l = Math.hypot(g, sl), t = D * sl / l, d = w - D * g / l + sg * kap[i] * t * t / (2 * g), s = q + t / (1 - kap[i] * sg * d);
      if (p0) { const [s0, d0] = p0, lo = Math.min(s0, s), hi = Math.max(s0, s); for (let k = Math.ceil(lo / ds); k * ds <= hi; k++) { const v = hi - lo > 1e-9 ? d0 + (d - d0) * (k * ds - s0) / (s - s0) : d; if (v < A[k]) A[k] = v; } } p0 = [s, d];
    } } return A; };
  const faceL = face(wallL, [[290, 372, 1.74], [500, 596, 2.09], [1410, 1502, 1.74], [1626, 1712, 2.09]], 1), faceR = face(wallR, [[782, 936, 2.09], [1488, 1628, 2.09]], -1);

  // 6. бордюри: апекс зсередини, вхід і вихід іззовні; 0 — немає, 1 — є
  const kerbL = new Uint8Array(N), kerbR = new Uint8Array(N);
  for (const c of corners) {
    const inn = c.dir > 0 ? kerbL : kerbR, out = c.dir > 0 ? kerbR : kerbL, L2 = c.len / 2;
    for (let i = 0; i < N; i++) { const q = ds2(i * ds, c.apex); if (Math.abs(q) < Math.min(L2 + 4, 34)) inn[i] = 1; if (q > L2 * 0.55 && q < L2 + 42) out[i] = 1; if (q < -L2 - 2 && q > -L2 - 26) out[i] = 1; }
  }

  // 7. щогли освітлення: обабіч у шаховому порядку, за відбійником
  const at = (s, d) => { const f = ((s / ds) % N + N) % N, i = Math.floor(f), j = (i + 1) % N, k = f - i, X = x[i] + (x[j] - x[i]) * k, Z = z[i] + (z[j] - z[i]) * k; let a = psi[i], b = psi[j] - a; while (b > Math.PI) b -= 2 * Math.PI; while (b < -Math.PI) b += 2 * Math.PI; a += b * k; return { x: X + Math.cos(a) * d, z: Z - Math.sin(a) * d, psi: a }; };
  const lights = [], STEP = 26; { const m = Math.round(L / STEP) & ~1; for (let k = 0; k < m; k++) { const s = (k + 0.5) * L / m, i = Math.floor(s / ds) % N, left = k % 2 === 0, d = left ? wallL[i] + 3.2 : -(wallR[i] + 3.2), p = at(s, d); lights.push({ s, d, x: p.x, z: p.z, psi: p.psi, side: left ? 1 : -1, h: 19 }); } }
  // щогла не повинна стояти на іншій ділянці траси
  const free = q => { for (let i = 0; i < N; i += 2) { const D = Math.hypot(q.x - x[i], q.z - z[i]); if (D < Math.min(wallL[i], wallR[i]) + 1.5) return false; } return true; };
  const masts = lights.filter(free);

  // 8. великі споруди: місце вздовж траси (s0…s1), бік (1 — ліворуч) і відстань переднього краю від осі
  const sOfX = X => { let b = 0, m = 1e9; for (let i = 0; i < N; i++) if (Math.abs(z[i]) < 6 && tx[i] > 0.9) { const q = Math.abs(x[i] - X); if (q < m) { m = q; b = i; } } return b * ds; };
  const c1 = corners.find(c => c.apex > sOfX(300) % L) || corners[0];
  const stands = [
    { id: 'main', s0: sOfX(-250), s1: sOfX(230), side: 1, d: 15.5, rows: 22, roof: true },        // головна трибуна навпроти боксів
    { id: 't1', s0: c1.apex - 10, s1: c1.apex + 46, side: 1, d: 44, rows: 16, roof: false },      // за першим поворотом
    { id: 'back', s0: 0, s1: 0, side: -1, d: 18, rows: 12, roof: false },                         // уздовж задньої прямої — нижче
  ];
  { let b0 = 0, b1 = 0; for (let i = 0; i < N; i++) { if (z[i] > 262 && tx[i] < -0.9) { if (!b0 && x[i] < -120) b0 = i * ds; if (x[i] > -300) b1 = i * ds; } } Object.assign(stands[2], { s0: b0, s1: b1 }); }
  const pit = { s0: sOfX(-210), s1: sOfX(190), side: -1, wall: 9.6, lane0: 11, lane1: 21, front: 23, depth: 16, h: 9.5 };   // піт-лейн між стінкою і боксами
  const grid = k => ({ s: L - (6 + k * GRID_STEP), d: k % 2 ? -GRID_D : GRID_D });                // k-те місце решітки (0 — поул), s уже в межах кола

  return { L, N, ds, x, z, tx, tz, nx, nz, psi, kap, half: HALF, corners, wallL, wallR, faceL, faceR, kerbL, kerbR, lights: masts, stands, pit, grid, at, sOfX,
    idx: s => { const i = Math.floor(((s % L) + L) % L / ds); return i >= N ? N - 1 : i; },
    // найближча точка траси: { s, d } для довільного (x, z)
    project: (X, Z) => { let b = 0, m = 1e18; for (let i = 0; i < N; i++) { const q = (X - x[i]) ** 2 + (Z - z[i]) ** 2; if (q < m) { m = q; b = i; } } return { s: b * ds, d: (X - x[b]) * nx[b] + (Z - z[b]) * nz[b] }; },
    bounds: { x0: Math.min(...x), x1: Math.max(...x), z0: Math.min(...z), z1: Math.max(...z) } };
}
