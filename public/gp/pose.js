/* ══════════════════════════════════════════════════════════════
   pose.js — «тіло» машини: кивки й крени кузова на підвісці, осідання під притиском, оберти коліс.
   Body рахує одну машину крок за кроком (у пілота — щокадру), buildPose — увесь запис наперед, livePose — запис, що росте.
   Для запису далі все — чиста функція часу: at(t, i, out). Тому сповільнення й стрибки в часі безпечні,
   а камери, ефекти й рендер бачать ту саму машину.
   out: усе, що дає rec.at(…), + heave (м), pitch (рад, + ніс униз), roll (рад, + лівий бік угору), spinF, spinR (рад), lock, slip.
   ══════════════════════════════════════════════════════════════ */
const R0 = 0.36, { sin, cos, min, max, abs, floor } = Math;

export class Body {
  constructor(T, i = 0) { this.T = T; this.q0 = i * 7.13; this.seed = (i * 7919 + 13) % 1000 / 1000; this.reset(); }
  reset() { this.heave = this.vh = this.pitch = this.vp = this.roll = this.vr = this.spinF = this.spinR = 0; }
  // v — швидкість, S і d — місце на трасі, a і k — прискорення вздовж і впоперек, fl — прапорці (1 буксує, 2 блокування, 8 поза трасою)
  step(dt, v, S, d, a, k, fl) {
    const { T, q0, seed } = this, s = ((S % T.L) + T.L) % T.L, i = T.idx(s), kw = d > 0 ? T.kerbL[i] : T.kerbR[i], ad = abs(d) + 0.8; v = abs(v);
    const q = v / 90, kb = (kw && ad > T.half && ad < T.half + 1.7 ? 1 : 0) * min(1, v / 25), grass = fl & 8 ? min(1, v / 20) : 0;
    // нерівності: функція місця на трасі, а не випадок — однакові для всіх, хто тут проїде
    const rn = (sin(S * 0.71 + d) + 0.6 * sin(S * 1.93 + d * 2.1 + q0) + 0.4 * sin(S * 4.7 + q0)) * 0.0016 * min(1, v / 30), kn = kb * (sin(S * 4.19) * 0.010 + 0.012), gn = grass * (sin(S * 1.3 + seed * 6) * 0.018 + sin(S * 3.1) * 0.010);
    const th = -0.021 * q * q + rn + kn + gn, tp = max(-0.012, min(0.017, -a * 0.00038)) - 0.0035 * q * q + (sin(S * 0.9 + q0) * 0.0009 + gn * 0.35) * min(1, v / 25), tr = max(-0.018, min(0.018, k * 0.00032)) + (sin(S * 1.21 + q0) * 0.0008 + kn * 0.5 * (d > 0 ? 1 : -1)) * min(1, v / 25);
    const m = max(1, Math.ceil(dt * 119)), e = dt / m, w = 34, c = 2 * 0.42 * w;
    for (let u = 0; u < m; u++) { this.vh += ((th - this.heave) * w * w - this.vh * c) * e; this.heave += this.vh * e; this.vp += ((tp - this.pitch) * w * w * 0.55 - this.vp * c * 0.7) * e; this.pitch += this.vp * e; this.vr += ((tr - this.roll) * w * w * 0.6 - this.vr * c * 0.75) * e; this.roll += this.vr * e; }
    this.spinF += v / R0 * dt * (fl & 2 ? 0.04 : 1); this.spinR += v / R0 * dt * (fl & 1 ? 1.35 : 1) + (fl & 1 && v < 25 ? (25 - v) / R0 * dt * 0.6 : 0); return this;
  }
}

// точка в осях машини (x ліворуч, y угору, z уперед) → світ, з нахилами кузова
export const toWorld = (o, x, y, z, out = {}) => { y -= 0.25; let c = cos(o.pitch), s = sin(o.pitch), a = c * y - s * z, b = s * y + c * z; y = a; z = b; c = cos(o.roll); s = sin(o.roll); a = c * x - s * y; b = s * x + c * y; x = a; y = b + 0.25 + o.heave; c = cos(o.yaw); s = sin(o.yaw); out.x = o.x + x * c + z * s; out.y = y; out.z = o.z - x * s + z * c; return out; };

// запис, що росте: cap — скільки кадрів уміститься; extend() дораховує все нове (кадри [зроблено, rec.frames))
export function livePose(T, rec, cap = rec.frames) {
  const n = rec.n, dt = 1 / rec.hz, mk = () => new Float32Array(cap * n), H = mk(), P = mk(), R = mk(), WF = mk(), WR = mk(), B = Array.from({ length: n }, (_, i) => new Body(T, i)); let done = 0;
  const extend = () => { for (; done < rec.frames; done++) for (let i = 0; i < n; i++) { const k = done * n + i, b = B[i]; b.step(dt, rec.V[k], rec.S[k], rec.D[k], rec.A[k], rec.K[k], rec.FLG[k]); H[k] = max(-0.035, b.heave); P[k] = b.pitch; R[k] = b.roll; WF[k] = b.spinF; WR[k] = b.spinR; } }; extend();
  const at = (t, i, o = {}) => { rec.at(t, i, o); const F = done, x = max(0, min(F - 1.001, t * rec.hz)), f = floor(x), k = x - f, a = f * n + i, b = F > 1 ? a + n : a, l = A => A[a] + (A[b] - A[a]) * k; o.heave = l(H); o.pitch = l(P); o.roll = l(R); o.spinF = l(WF); o.spinR = l(WR); o.lock = o.flg & 2 ? 1 : 0; o.slip = o.flg & 1 ? 1 : 0; return o; };
  return { at, world: toWorld, extend };
}
export const buildPose = (T, rec) => livePose(T, rec);
