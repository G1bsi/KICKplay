/* render/arms_feel.js — вага зброї в руках від першої особи: усе, що додається до пози. Чиста математика, без THREE і DOM, без виділення пам'яті в кадрі.
   SWAY — рух голови бійця за кадр (пише view/bodycam.js, читає render/arms.js у тому ж кадрі): n — лічильник кадрів, yawV, pitV — рад/с (ліворуч, угору +), fwd, right, up — м/с, lean −1…1, aS — прицілювання 0…1, k — «качка» з налаштувань: 0 — зброя майже не ходить, 1 — як задумано.
   aimEase(q, aT, dt) — плавне прицілювання: q = { s, p } — стан;  сервер веде aimT рівно, а рука рушає м'яко й приходить трохи раніше за нього.
   const F = createFeel();   F.step(o, H, W, g, aS, dt)  → o[6]: x, y, z (м), yaw, pitch, roll (°) — додаток до пози;   F.kick(g, n, supp, aS) — постріл;   F.jolt(x, y, z, yaw, pitch, roll) — удар по зброї (швидкості: м/с, °/с);   F.reset() */
const { sin, cos, exp, abs, min, max, tanh, PI, ceil, floor, pow } = Math, TAU = PI * 2, cl = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const SWAY = { n: 0, yawV: 0, pitV: 0, fwd: 0, right: 0, up: 0, lean: 0, aS: 0, k: 1 };

const AIM_IN = .84;                                                                 // яка частка серверного часу прицілювання йде на рух
const ease = u => { u = cl(u, 0, 1); return u * u * u * (u * (6 * u - 15) + 10); };
export function aimEase(q, aT, dt) { if (q.p == null) { q.p = aT; q.s = aT >= 1 ? 1 : aT <= 0 ? 0 : ease(aT); q.d = 1; } if (aT > q.p + 1e-6) q.d = 1; else if (aT < q.p - 1e-6) q.d = -1; q.p = aT; const t = q.d > 0 ? ease(pow(aT, .85) / AIM_IN) : 1 - ease(pow(1 - aT, .85) / AIM_IN); q.s += (t - q.s) * (1 - exp(-dt / .018)); if (abs(t - q.s) < 2e-4) q.s = t; return q.s; }

/* віддача моделі: назад, угору (м), дулом угору, убік, крен (°), частота, згасання;  прицільна: частки назад, угору, кутів, крену */
export const KICK = [null,
  { b: .016, u: .0075, p: 6.4, y: .9, r: 1.6, w: 30, z: .56, ab: .55, au: .30, aa: .10, ar: .5 },      // пістолет: підкидає в зап'ястку
  { b: .0080, u: .0016, p: .95, y: .40, r: .9, w: 42, z: .56, ab: .75, au: .5, aa: .14, ar: .5 },      // ПП: дрібно й часто
  { b: .0145, u: .0034, p: 1.8, y: .50, r: 1.3, w: 36, z: .54, ab: .65, au: .4, aa: .12, ar: .45 },    // автомат
  { b: .020, u: .0055, p: 2.7, y: .60, r: 1.9, w: 31, z: .58, ab: .6, au: .35, aa: .10, ar: .45 },     // карабін
  { b: .040, u: .013, p: 7.6, y: .9, r: 3.6, w: 21, z: .62, ab: .55, au: .3, aa: .10, ar: .45 },       // дробовик: важко й повільно
  { b: .046, u: .012, p: 6.4, y: .7, r: 3.2, w: 20, z: .64, ab: .5, au: .25, aa: .08, ar: .4 }];       // снайперська
/* одна хвиля просідання на крок: швидко вниз після удару ноги, повільніше вгору */
const dip = u => { u -= floor(u); return pow(sin(PI * pow(u, .72)), 1.7); };

export function createFeel() {
  const N = 22, X = new Float64Array(N), V = new Float64Array(N), TG = new Float64Array(5), I = 5, K = 10, J = 16;       // 0…4 відставання в повороті (yaw, pitch, roll, x, z) · 5…9 інерція (x, y, z, pitch, roll) · 10…15 віддача · 16…21 удари
  let amp = 0, crawl = 0, air = 0, ry = 0, rp = 0, lf = 0, lr = 0, lu = 0, ll = 0, t = 0, ok = false, kw = 37, kz = .56, kb = 0, ks = 0; const LIM = [.030, .038, .052, 7, 5];
  const F = { X, V, reset() { X.fill(0); V.fill(0); amp = crawl = air = ry = rp = kb = ks = 0; ok = false; },
    jolt(x, y, z, a, b, c) { V[J] += x; V[J + 1] += y; V[J + 2] += z; V[J + 3] += a; V[J + 4] += b; V[J + 5] += c; },
    kick(g, n, supp, aS) { const k = KICK[g]; if (!k) return; const s = supp ? .82 : 1, r1 = sin(n * 12.9898 + g * 7.1) * 43758.5453, a = (r1 - floor(r1)) * 2 - 1, r2 = sin(n * 78.233 + g) * 12543.31, b = (r2 - floor(r2)) * 2 - 1, q = 2.02 * k.w * s, A = mix(1, k.aa, aS); kw = k.w; kz = k.z; kb = min(kb + k.b * .30, k.b * .9);
      V[K] += q * k.b * .10 * a * mix(1, .3, aS); V[K + 1] -= q * k.b * mix(1, k.ab, aS); V[K + 2] += q * k.u * mix(1, k.au, aS); V[K + 3] += q * k.y * (a * .8 + .25) * A; V[K + 4] += q * k.p * (1 + .12 * b) * A; V[K + 5] -= q * k.r * (.7 + .5 * b) * mix(1, k.ar, aS); if (g > 4) { V[J + 1] -= .10; V[J + 2] -= .05; } },
    step(o, H, W, g, aS, dt) {
      t += dt; const v = H.speed || 0, spr = cl(H.sprint || 0, 0, 1), stn = H.stance || 0, prone = sm(1.2, 2, stn), low = sm(.2, 1, stn), gnd = !(H.air > 0), hip = 1 - aS, k1 = 1 - (g === 6 ? .95 : .90) * aS, ph = H.phase || 0;
      amp += ((gnd && v > .3 ? min(1, pow(v / 4.7, .7)) : 0) - amp) * (1 - exp(-dt / (v > .3 ? .11 : .15))); if (amp < 1e-4) amp = 0; crawl += ((prone > .5 && v > .1 ? 1 : 0) - crawl) * (1 - exp(-dt / .2)); air += ((gnd ? 0 : 1) - air) * (1 - exp(-dt / .10));
      // ── цілі: куди зброю відносить поворот і рух боком ──
      if (W) { ry += (cl(W.yawV, -14, 14) - ry) * (1 - exp(-dt / .022)); rp += (cl(W.pitV, -12, 12) - rp) * (1 - exp(-dt / .022)); const a = tanh(ry * .34), b = tanh(rp * .36), s = cl(W.right / 4.7, -1.2, 1.2); TG[0] = -3.0 * a * k1; TG[1] = -2.4 * b * k1; TG[2] = (-2.4 * a + 2.6 * s * (1 - .4 * spr)) * k1; TG[3] = (.013 * a - .005 * s) * k1; TG[4] = -.010 * b * k1; } else { TG[0] = TG[1] = 0; TG[2] = (H.cant || 0) * 57.3; TG[3] = H.lagX || 0; TG[4] = H.lagY || 0; }
      // ── інерція: зміна швидкості тіла штовхає зброю в другий бік ──
      if (W) { if (ok) { const df = cl(W.fwd - lf, -4, 4), dr = cl(W.right - lr, -4, 4), du = cl(W.up - lu, -5, 5) * (W.up > lu ? 1.7 : 1), dl = cl(W.lean - ll, -.4, .4), q = k1 * .9 + .1; V[I] -= (dr * .050 + dl * .22) * q; V[I + 1] -= df * .060 * q; V[I + 2] -= (du * .105 + abs(dl) * .06) * q; V[I + 3] += (df * 6.5 - du * 11) * q; V[I + 4] += (dr * 7.5 + dl * 34) * q; } lf = W.fwd; lr = W.right; lu = W.up; ll = W.lean; ok = true; } else ok = false;
      let n = max(1, ceil(dt / .0042)), h = dt / n; while (n--) {
        for (let i = 0; i < 5; i++) { const w = 13.5; V[i] += ((TG[i] - X[i]) * w * w - 2 * .56 * w * V[i]) * h; X[i] += V[i] * h; }
        for (let i = I; i < K; i++) { const w = i === 7 || i === 8 ? 12.5 : 11.5; V[i] += (-X[i] * w * w - 2 * .52 * w * V[i]) * h; X[i] += V[i] * h; }
        for (let i = K; i < J; i++) { V[i] += (-X[i] * kw * kw - 2 * kz * kw * V[i]) * h; X[i] += V[i] * h; }
        for (let i = J; i < N; i++) { const w = i < J + 3 ? 27 : 25; V[i] += (-X[i] * w * w - 2 * .40 * w * V[i]) * h; X[i] += V[i] * h; } }
      kb *= exp(-dt / .16); ks += (kb - ks) * (1 - exp(-dt / .035)); const kq = mix(1, .35, aS);      // черга: зброя поволі влягається в плече й підводиться
      const soft = i => LIM[i] * tanh(X[I + i] / LIM[i]);
      // ── крок: вісімка, прив'язана до фази справжніх кроків ──
      const th = TAU * ph, d2 = dip(2 * ph - .07), A = amp * (1 - spr) * mix(1, .13, aS) * mix(1, .72, low) * (1 - prone), R = amp * spr * hip, C = crawl * mix(1, .4, aS), s0 = sin(th - .35), s1 = sin(th - .75), c2 = cos(2 * th - .9);
      // спринт: довга зброя лежить упоперек — широко йде вбік разом із плечима, двічі за коло підскакує, трохи перекочується; пістолет ходить із рукою вперед-назад
      const kk = SWAY.k * .85 + .15, a_ = A * kk, r = (g === 1 ? 0 : R) * kk, p = (g === 1 ? R : 0) * kk, c = C;
      o[0] = a_ * .0100 * s0 + r * .0360 * s0 + p * .012 * s0 + c * .016 * s0; o[1] = a_ * .0034 * c2 + r * .0110 * c2 - p * .026 * s0 + c * .014 * c2; o[2] = -a_ * .0102 * (d2 - .30) - r * .0260 * (d2 - .30) - p * (.022 * (d2 - .30) + .012 * s0) - c * .007 * d2;
      o[3] = a_ * .95 * s1 - r * 5.0 * s1 + p * 4 * s1 + c * 2.6 * s1; o[4] = -a_ * .78 * (d2 - .4) + r * (2.4 * (d2 - .4) + 1.6 * s1) - p * 5 * s1 - c * .6 * d2; o[5] = a_ * 1.5 * sin(th - .15) + r * 5.5 * s0 + p * 5 * s0 + c * 3.4 * s0;
      // ── стоїмо: дихання й живе тремтіння м'язів ──
      const br = H.breath || 0, L = (1 - .55 * amp) * mix(1, .16, aS), q = (1 - .75 * amp) * mix(1, .12, aS);
      o[0] += q * (.0012 * sin(t * .83 + 1) + .0006 * sin(t * 1.93)); o[1] -= L * .0010 * br; o[2] += L * .0026 * br + q * .0009 * sin(t * 1.21 + .6); o[3] += q * (.17 * sin(t * .71) + .07 * sin(t * 1.57 + 2)); o[4] += L * .34 * br + q * .10 * sin(t * 1.03 + 1.7); o[5] += q * (.36 * sin(t * .57 + 2) + .14 * sin(t * 1.37)) - L * .16 * br;
      // ── разом ──
      o[0] += X[3] + soft(0); o[1] += soft(1); o[2] += X[4] + soft(2) + air * .004 * hip; o[3] += X[0]; o[4] += X[1] + soft(3) + air * 1.2 * hip; o[5] += X[2] + soft(4);
      const m = hip * .55 + .45; o[0] += X[K] + X[J] * m; o[1] += max(X[K + 1] - ks * kq, -.080) + X[J + 1] * m; o[2] += X[K + 2] + X[J + 2] * m; o[3] += X[K + 3] + X[J + 3] * m; o[4] += X[K + 4] + X[J + 4] * m + ks * 70 * kq * hip; o[5] += X[K + 5] + X[J + 5] * m; return o;
    } };
  return F;
}
