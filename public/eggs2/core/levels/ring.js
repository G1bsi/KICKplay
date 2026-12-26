// Рівень 5: арена-кільце. Нижня балка — стрибай, верхня карає зайвий стрибок; балки розганяються, сектори підлоги по черзі падають.
export default { id: 'ring', kind: 'last', theme: 'park', hint: 'Прыгай через балку!', time: 120, keep: .6, killY: -9, fluid: { y: -7, look: 'syrup' }, build(B) {
  const R = B.rnd, N = 9, R0 = 3.4, R1 = 11.5 + Math.min(100, B.n) * .055, T = Math.PI * 2, ord = Array.from({ length: N }, (_, i) => i); for (let i = N - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [ord[i], ord[j]] = [ord[j], ord[i]]; }
  for (let i = 0; i < 12; i++) B.at(0, 0, 0, i / 12 * T, b => b.spawn(0, 0, -(R0 + R1) / 2 - .3, 3.6, (R1 - R0) * .78));
  ord.forEach((a, i) => B.seg(0, 0, 0, R0, R1, T / N / 2 - .012, a / N * T, i < N - 3 ? 14 + i * 6 : 1e9, { m: ['floorA', 'floorB', 'floorC'][a % 3], pt: ['tri', 'waves', 'dots'][a % 3], ps: 2 }));
  // середина: башта, на яку не залізти
  B.cyl(0, 1.2, 0, R0 - .15, 5, { m: 'post', pt: 'stripes', ps: 1.6, e: .4 }); B.sph(0, 4.1, 0, 2.2, { m: 'gold' });
  const arm = (y, L, w, up, wmax, ph, n, m) => { for (let i = 0; i < n; i++) { const a = ph + i / n * T; B.cap(Math.cos(a) * (R0 + L) / 2, y, -Math.sin(a) * (R0 + L) / 2, .32, L - R0 + 1, { m, pt: 'stripes', ps: 1.4, q: B.LAYX(a), hit: 2, mv: { t: 'spin', c: [0, 0, 0], ax: [0, 1, 0], w, ph: 0, up, wmax, del: 3 } }); } };
  arm(.55, R1 + .3, .5, .02, 2.1, Math.PI / 4, 2, 'danger'); arm(2.85, R1 + .3, -.5, .012, 1.2, 0, 1, 'danger2');
  const D = R1 + 11; for (let i = 0; i < 12; i++) { const a = i / 12 * T; B.cap(Math.cos(a) * D, -4, Math.sin(a) * D, .7, 7, { m: 'post', pt: 'stripes', ps: 1.4 }); B.sph(Math.cos(a) * D, 0, Math.sin(a) * D, 1.05, { m: 'gold' }); B.cap(Math.cos(a + T / 24) * D * .966, -2.2, Math.sin(a + T / 24) * D * .966, .42, D * .5, { m: 'rail', pt: 'stripes', ps: 1.4, q: B.LAY(-a - T / 24) }); }
  for (let i = 0; i < 16; i++) { const a = i / 16 * T, d = D + 6 + R() * 14, r = 1.1 + R() * 1.5, x = Math.cos(a) * d, z = Math.sin(a) * d, y = 2 + R() * 14, mv = { t: 'slide', d: [0, 1.4, 0], per: 5 + R() * 3, ph: R() }; B.sph(x, y, z, r, { m: 'prop' + (1 + i % 4), pt: ['stripes', 'dots', 'star', 'none'][i % 4], ps: r, ghost: true, mv }); B.cap(x, y - r - 1.5, z, .05, 3, { m: 'white', ghost: true, mv }); }
} };
