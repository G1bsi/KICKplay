/* ══════════════════════════════════════════════════════════════
   line.js — гоночна лінія: найменша кривина в межах полотна (Σ w·κ² → min за умови |d| ≤ LIM), пізній апекс.
   Квадратична задача з обмеженнями, метод внутрішньої точки, п'ятидіагональна матриця. Без DOM: читають sim.js і drive.js.
   step — крок сітки в метрах: 1 — точно (≈150 мс), 4 — у 10 разів швидше й досить для гри.
   Повертає Float64Array(N/step): зміщення d кожної точки кола.
   ══════════════════════════════════════════════════════════════ */
export const LIM = 5.35;                                         // межа гоночної траєкторії від осі: колеса — по білу лінію
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapD = (q, L) => { while (q > L / 2) q -= L; while (q < -L / 2) q += L; return q; };

export function raceLine(T, step = 1) {
  const N = step === 1 ? T.N : Math.round(T.N / step), ds = T.L / N, ext = Math.round(420 / step), M = N + 2 * ext, F = () => new Float64Array(M), k = F(), w = F(), e = F(), d = F();
  const far = new Float64Array(N).fill(1e9), ew = new Float64Array(N);
  for (const c of T.corners) for (let i = 0; i < N; i++) {
    const q = wrapD(i * ds - c.apex, T.L); far[i] = Math.min(far[i], Math.max(0, Math.abs(q) - c.len / 2));
    if (q > 0 && q < c.len / 2 + 30) ew[i] = Math.max(ew[i], 0.6 * Math.min(1, q / 12, (c.len / 2 + 30 - q) / 20));   // вихід важливіший за вхід — пізній апекс
  }
  for (let i = 0; i < M; i++) { const q = ((i - ext) % N + N) % N, f = step === 1 ? q : q * ds / T.ds, a = Math.min(T.N - 1, Math.floor(f)), u = f - a; k[i] = u ? T.kap[a] + (T.kap[(a + 1) % T.N] - T.kap[a]) * u : T.kap[a]; w[i] = 1 + ew[q]; e[i] = 4e-8 * clamp((far[q] - 60) / 80, 0, 1) + 1e-10; }
  const H0 = F(), H1 = F(), H2 = F(), g = F(), P = F(), L1 = F(), L2 = F(), x = F(), zl = F(), zu = F(), r = F(), i2 = 1 / (ds * ds);
  for (let outer = 0; outer < 4; outer++) {
    H0.fill(0); H1.fill(0); H2.fill(0); g.fill(0);
    for (let i = 1; i < M - 1; i++) {
      const q = 1 - k[i] * d[i], W = w[i] / (q * q * q), b = -2 * i2 - k[i] * k[i];
      H0[i - 1] += W * i2 * i2; H0[i] += W * b * b; H0[i + 1] += W * i2 * i2; H1[i - 1] += W * i2 * b; H1[i] += W * b * i2; H2[i - 1] += W * i2 * i2;
      g[i - 1] += W * i2 * k[i]; g[i] += W * b * k[i]; g[i + 1] += W * i2 * k[i];
    }
    for (let i = 0; i < M; i++) { H0[i] += e[i]; g[i] -= e[i] * 3; }          // на прямих лінію легенько тягне до d = 3
    let mu = outer ? 1e-6 : 1e-3; for (let i = 0; i < M; i++) { d[i] = clamp(d[i], -LIM + 0.05, LIM - 0.05); zl[i] = mu / (d[i] + LIM); zu[i] = mu / (LIM - d[i]); }
    for (let it = 0; it < 40; it++) {
      for (let i = 0; i < M; i++) {
        let h = H0[i] * d[i]; if (i > 0) h += H1[i - 1] * d[i - 1]; if (i > 1) h += H2[i - 2] * d[i - 2]; if (i < M - 1) h += H1[i] * d[i + 1]; if (i < M - 2) h += H2[i] * d[i + 2];
        const sl = d[i] + LIM, su = LIM - d[i]; r[i] = -(h + g[i]) + mu / sl - mu / su; P[i] = H0[i] + zl[i] / sl + zu[i] / su;
      }
      for (let i = 0; i < M; i++) {   // розклад LDLᵀ п'ятидіагональної матриці
        let p = P[i], o = H1[i]; if (i > 0) { p -= P[i - 1] * L1[i - 1] * L1[i - 1]; o -= P[i - 1] * L1[i - 1] * L2[i - 1]; } if (i > 1) p -= P[i - 2] * L2[i - 2] * L2[i - 2];
        P[i] = p; L1[i] = o / p; L2[i] = H2[i] / p;
        x[i] = r[i] - (i > 0 ? L1[i - 1] * x[i - 1] : 0) - (i > 1 ? L2[i - 2] * x[i - 2] : 0);
      }
      for (let i = M - 1; i >= 0; i--) x[i] = x[i] / P[i] - (i < M - 1 ? L1[i] * x[i + 1] : 0) - (i < M - 2 ? L2[i] * x[i + 2] : 0);
      let sp = 1, sd = 1, mx = 0;
      for (let i = 0; i < M; i++) {
        const sl = d[i] + LIM, su = LIM - d[i], dl = mu / sl - zl[i] - zl[i] / sl * x[i], du = mu / su - zu[i] + zu[i] / su * x[i];
        if (x[i] < 0) sp = Math.min(sp, -0.995 * sl / x[i]); else if (x[i] > 0) sp = Math.min(sp, 0.995 * su / x[i]);
        if (dl < 0) sd = Math.min(sd, -0.995 * zl[i] / dl); if (du < 0) sd = Math.min(sd, -0.995 * zu[i] / du);
      }
      for (let i = 0; i < M; i++) { const sl = d[i] + LIM, su = LIM - d[i], dl = mu / sl - zl[i] - zl[i] / sl * x[i], du = mu / su - zu[i] + zu[i] / su * x[i]; zl[i] += sd * dl; zu[i] += sd * du; }
      for (let i = 0; i < M; i++) { d[i] += sp * x[i]; mx = Math.max(mx, Math.abs(x[i])); }
      if (mu < 1.1e-9 && mx < 1e-3) break; if (sp > 0.6) mu = Math.max(1e-9, mu * 0.2);
    }
  }
  const o = d.slice(ext, ext + N); const B = Math.round(300 / step); for (let i = 0; i < B; i++) { const k = sm(0, B, i); o[i] = d[ext + N + i] * (1 - k) + d[ext + i] * k; } return o;   // шов на лінії старту: дві копії кола плавно зливаються
}
