/* view/bodycam.js — камера на грудях бійця (SPEC 3.3–3.5). Без DOM і THREE: та сама функція дає «очі» гравцеві, стріму й тестам.
   const C = createBodyCam({ phone });  C.set({ style: 'full' | 'soft' | 'fps', power: 0…100, fov: 80…103 });   fps — звичайна камера: жорстко за прицілом, без викривлення й нахилів (основна; бодікам вимкнено, view/cfg.js BODYCAM)
   щокадру:  C.step(dt, st, out)       різкий перехід (інший боєць, телепорт):  C.cut()
   події:    C.shot(kick)  C.hit(звідки, частка 0…1)  C.land(висота падіння)  C.blast(звідки, відстань)

   st  = { x,y,z ступні · yaw,pitch куди цілить людина · dY,dP віддача й коливання ствола (додаються до прицілу) · gx,gy,gz початок лінії ствола (gunLine) або gx = NaN ·
           lookY,lookP озирання (Alt) · fwd,right швидкість уперед і праворуч, м/с · sprint 0|1 · stance 0…2 плавно · lean −1…1 · air 0|1|2 · aimT 0…1 · g зброя · x3 · act, actT 0…1 · dead с | −1 }
   out = { cam:{x,y,z,yaw,pitch,roll}, lens:{a,k,soft,fringe,vig,grain,shear,scope}, offY,offP, lagX,lagY,lagZ,cant, phase, foot, breath, tired }

   Головне правило: рух камери НІКОЛИ не рухає ствол. Ствол = приціл + віддача + коливання (рахує ядро), камера доганяє його з запізненням у межах вільної зони.
   offY, offP — напрям ствола у просторі камери (yaw ліворуч +, pitch угору +): руки малюють рівно за ними, тож намальований ствол дивиться туди, куди полетить куля.
   lag*, cant — важкість зброї: зсув і нахил моделі без зміни напряму ствола.
   Нічого випадкового: усе — функція фази кроку, швидкості, пострілів і влучань. */
import { BODY } from '../core/rules.js'; import { SWAY, aimEase } from '../render/arms_feel.js';
import { createVaultCam } from './vaultcam.js';
const { sin, cos, exp, abs, min, max, sqrt, tanh, atan2, asin, PI } = Math, D = PI / 180, TAU = PI * 2, cl = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, wrap = a => a - TAU * Math.floor((a + PI) / TAU);
/* вільна зона ствола: [по горизонталі°, по вертикалі°, за скільки секунд камера доганяє]  від стегна, у прицілі */
export const FREE = { full: [[6, 4, .30], [1, .7, .10]], soft: [[2.5, 1.5, .18], [.5, .35, .08]] };
/* об'єктив: тангенс кута t(s) = a·s·(1 + k·s²), s = 1 — бічний край кадру 16:9 */
export const LENS = { hip: [.900, .233], iron: [.601, .08], x3: [.300, 0], sniper: [.225, 0], phoneHip: [.810, 0], phoneAim: [.577, 0], soft: [.900, 0], softAim: [.601, 0], fpsAim: [.660, 0] };   // fps: кут огляду вибирає гравець (set fov), прямий об'єктив
export const EXPO = { lo: -1, hi: 1.3, open: .9, close: .5 };                       // SPEC 3.5: межі в ступенях, секунди
/* довжина повного кроку (ліва + права нога), м */
export const stride = (v, stance) => stance > 1.5 ? 1.15 : stance > .5 ? mix(1.3, 1.75, cl(v / 2.4, 0, 1)) : v < 2.6 ? mix(1.2, 1.7, cl(v / 2.4, 0, 1)) : v < 4.7 ? mix(1.75, 3.15, (v - 2.6) / 2.1) : mix(3.15, 3.8, cl((v - 4.7) / 1.6, 0, 1));
export const stepPhase = (ph, v, stance, dt) => { ph += v * dt / stride(v, stance); return ph - Math.floor(ph); };
const FWD = .12;                                                                     // лінза на грудях: перед віссю тіла, м
const NI = 16;                                                                       // одночасних поштовхів
const FPS = { step: .22, push: .55, shot: .4, hit: .9, land: 1.25, blast: 1.1, lean: 4.5 };          // звичайна камера: частка руху тіла, поштовхів і нахил у вихилянні, °

export function createBodyCam({ phone = false } = {}) {
  let style = phone ? 'soft' : 'full', power = phone ? .4 : .7, warp = !phone, rollK = 1, hipA = 1;
  // куди дивиться камера без трусу, її швидкість; крок; дихання; крен у повороті; важкість зброї
  let cy = 0, cp = 0, vy = 0, vp = 0, ready = false, ph = 0, br = 0, tired = 0, runT = 0, turn = 0, turnV = 0, amp = 0, run = 0, foot = 0, pYaw = 0, pPit = 0, impY0 = 0, t = 0, chuteT = 0, dir = 1, lastG = 0, dSide = 1, pAy = 0, pAp = 0, pEye = 0; const AQ = { p: null, s: 0, d: 1 };
  const L = new Float64Array(8);                                                     // пружини: lagX v lagY v lagZ v cant v
  // поштовхи: час, підйом, повернення, кути (pitch, yaw, roll), просідання, період коливання (0 — без)
  const I = Array.from({ length: NI }, () => ({ t: 9, a: 0, r: 0, p: 0, y: 0, z: 0, h: 0, w: 0 })); let ii = 0;
  const push = (a, r, p, y, z, h = 0, w = 0, f = 1) => { if (style === 'fps') { p *= f; y *= f; z *= f; h *= f; } const q = I[ii = (ii + 1) % NI]; q.t = 0; q.a = a; q.r = r; q.p = p; q.y = y; q.z = z; q.h = h; q.w = w; };
  const spring = (i, target, w, zeta, dt) => { let x = L[i] - target, v = L[i + 1]; const n = Math.ceil(dt / .008), h = dt / n; for (let k = 0; k < n; k++) { v += (-w * w * x - 2 * zeta * w * v) * h; x += v * h; } L[i] = x + target; L[i + 1] = v; return L[i]; };
  const VC = createVaultCam();                                                       // перелаз: голова й місце руки (view/vaultcam.js)
  let relY = 0;                                                                      // куди дивиться камера зараз (для напряму влучань)

  const C = {
    set(o) { if (o.style) style = o.style === 'soft' || o.style === 'fps' ? o.style : 'full'; if (o.power != null) power = cl(o.power / 100, 0, 1); if (o.sway != null) SWAY.k = cl(o.sway / 100, 0, 1); if (style === 'fps') power = FPS.step * SWAY.k; if (o.fov) hipA = Math.tan(cl(o.fov, 60, 110) * D / 2); warp = style === 'full' && !(o.warp === false || (phone && o.warp !== true)); rollK = style === 'full' ? 1 : 0; if (o.warp === true && style === 'full') warp = true; },
    cut() { ready = false; AQ.p = null; for (const q of I) q.t = 9; L.fill(0); turn = turnV = 0; amp = 0; VC.cut(); },
    shot(kick) { dir = -dir; push(.018, .09, .40 * kick / D, .05 * dir, .10 * dir, 0, 0, FPS.shot); L[5] -= min(1.1, 26 * kick); L[3] += min(.5, 9 * kick); },          // 40 % підкидання ствола, назад за 90 мс
    hit(from, k = 1) { const a = wrap(from - relY), s = sin(a), c = cos(a); k = .45 + .55 * cl(k, 0, 1); push(.045, .135, 2.1 * c * k, -1.3 * s * k, -1.9 * s * k, .012, 0, FPS.hit); },   // від стрільця: спереду — відкидає назад, збоку — нахиляє
    land(h = 1) { const k = cl(.35 + h * .4, .35, 1); push(.09, .26, -3 * k, 0, .25 * k, .065 * k, 0, FPS.land); L[3] -= .55 * k; },
    vault() {},                                                                      // голову через край веде vaultcam.js
    blast(from, d) { const k = cl(1 - d / 25, 0, 1); if (k <= 0) return; const a = wrap(from - relY); push(.03, .19, 1.5 * k * cos(a), .7 * k * sin(a), -1.2 * k * sin(a) || .6 * k, .01 * k, .11, FPS.blast); },
    jerk(k = 1) { push(.10, .45, -3 * k, 0, 0, .05 * k); },                          // купол розкрився
    get style() { return style; }, get base() { return phone ? LENS.phoneHip[0] : style === 'fps' ? hipA : LENS.hip[0]; }, get power() { return Math.round(power * 100); }, get phase() { return ph; },

    step(dt, st, out) {
      dt = cl(dt, 1e-4, .1); t += dt; const rigid = style === 'fps', F = FREE[style] || FREE.soft, aT = cl(st.aimT, 0, 1), aS = aimEase(AQ, aT, dt), P = power, dead = st.dead >= 0, stn = st.stance, v = sqrt(st.fwd * st.fwd + st.right * st.right), gnd = st.air === 0 && !dead;

      const LN = st.lean * (.25 + .75 * abs(st.lean) * (3 - 2 * abs(st.lean)));      // ядро веде нахил рівно; голова рушає й спиняється м'яко
      // ── ствол і вільна зона ──
      const bY = st.yaw + st.dY, bP = cl(st.pitch + st.dP, -1.54, 1.54);
      const si = Math.floor(min(1, stn)), sf = stn - si, eyeH = mix(BODY.cam[si], BODY.cam[si + 1], sf); if (!ready) { cy = bY; cp = bP; vy = vp = 0; pYaw = bY; pPit = bP; pAy = st.yaw; pAp = st.pitch; pEye = st.y + eyeH; ready = true; }
      const WY = mix(F[0][0], F[1][0], aS) * D, WP = mix(F[0][1], F[1][1], aS) * D, w = 2 / mix(F[0][2], F[1][2], aS), e = exp(-w * dt);
      { let x = wrap(cy - bY), q = (vy + w * x) * dt; vy = (vy - w * q) * e; x = (x + q) * e; const u = abs(x) / WY; if (u > .7) { const n = .7 + .3 * tanh((u - .7) / .3), x1 = (x < 0 ? -1 : 1) * WY * n; vy = cl(vy - (x - x1) * w * .5, -1.15 * w * WY, 1.15 * w * WY); x = x1; } cy = bY + x; }   // пружина без коливань; біля краю зони тягнемо камеру за стволом, після ривка вона трохи перелітає
      { let x = cp - bP, q = (vp + w * x) * dt; vp = (vp - w * q) * e; x = (x + q) * e; const u = abs(x) / WP; if (u > .7) { const n = .7 + .3 * tanh((u - .7) / .3), x1 = (x < 0 ? -1 : 1) * WP * n; vp = cl(vp - (x - x1) * w * .5, -1.15 * w * WP, 1.15 * w * WP); x = x1; } cp = bP + x; }
      if (rigid) { cy = bY; cp = bP; vy = vp = 0; }                                       // звичайна камера дивиться рівно туди, куди ствол
      const rateY = cl(wrap(bY - pYaw) / dt, -20, 20), rateP = cl((bP - pPit) / dt, -20, 20); pYaw = bY; pPit = bP;

      // ── рух голови для рук (render/arms.js у цьому ж кадрі): поворот прицілу, хід тіла, висота очей ──
      SWAY.n++; SWAY.yawV = wrap(st.yaw - pAy) / dt; SWAY.pitV = (st.pitch - pAp) / dt; SWAY.up = cl((st.y + eyeH - pEye) / dt, -20, 20); SWAY.fwd = st.fwd; SWAY.right = st.right; SWAY.lean = st.lean; SWAY.aS = aS; pAy = st.yaw; pAp = st.pitch; pEye = st.y + eyeH;

      // ── крок: фаза йде від пройденого шляху, тож звук кроку, камера й руки завжди разом ──
      const moving = gnd && v > .15 && st.act !== 3 && st.act !== 4, p0 = ph; foot = 0; if (moving) { ph = stepPhase(ph, v, stn, dt); if ((p0 < .5) !== (ph < .5)) foot = ph < .5 ? 1 : 2; }
      amp += ((moving ? 1 : 0) - amp) * (1 - exp(-dt / (moving ? .12 : .16))); run += ((st.sprint && moving ? 1 : 0) - run) * (1 - exp(-dt / .18));
      const vk = cl(v / 4.7, 0, 1), lowK = stn > 1.5 ? .55 : stn > .5 ? .55 : 1, A = amp * P * lowK * (1 - .65 * aS), h2 = ph * 2 % 1, s1 = sin(TAU * ph), c2 = cos(TAU * h2);
      const down = mix(.022, .038, run) * max(vk, .25), roll1 = mix(.5, 1.1, run) * vk, heel = h2 < .36 ? sin(PI * h2 / .36) ** 2 : 0;
      let ox = (mix(.009, .013, run) * vk) * s1 * A, oy = -down * (.5 - .5 * c2) * A, aP = -.35 * max(vk, .3) * heel * A, aY = mix(.22, .5, run) * vk * sin(TAU * ph + .7) * A, aR = roll1 * s1 * A * rollK;

      // ── дихання: після 6 с спринту — важке ──
      runT = st.sprint && moving ? min(12, runT + dt) : max(0, runT - dt * 1.4); tired += ((runT > 6 ? 1 : 0) - tired) * (1 - exp(-dt / 1.2)); br += mix(.25, .45, tired) * dt; br -= Math.floor(br); const bs = sin(TAU * br), bA = mix(.25, .60, tired) * (1 - .6 * aS) * P / .7;
      if (!dead) { aP += bA * bs * min(P * 1.4, 1); oy += .003 * bs * P; }

      // ── крен у поворот ──
      { const target = cl(rateY / 3.4, -1, 1) * 1.8 * (1 - .7 * aS) - cl(st.right / 4.7, -1, 1) * .3 * (gnd ? 1 : 0), W = 2 / .25 * 1.7, q = turn - target, z = (turnV + W * q) * dt, E = exp(-W * dt); turnV = (turnV - W * z) * E; turn = target + (q + z) * E; aR += turn * P * rollK; }

      // ── поштовхи: свій постріл, влучання, приземлення, вибух ──
      let iY = 0, iP = 0, iR = 0, iH = 0; for (let k = 0; k < NI; k++) { const q = I[k]; if (q.t > q.a + q.r) continue; q.t += dt; let u = q.t < q.a ? sin(PI / 2 * q.t / q.a) ** 2 : 1 - sm(0, q.r, q.t - q.a); iH += q.h * u; if (q.w) u *= cos(TAU * q.t / q.w); iP += q.p * u; iY += q.y * u; iR += q.z * u; }
      { const q = rigid ? FPS.push : P; aP += iP * q; aY += iY * q; aR += iR * q * (rigid ? .6 : rollK); oy -= iH * q; }
      const shear = style === 'full' && warp ? cl((iY - impY0) * P * D / dt * .012 / 1.8, -.006, .006) : 0; impY0 = iY;                                       // хвиля «рухомого затвора»: 12 мс на кадр, лише від ривків

      // ── парашут: повільне гойдання ──
      const ch = st.air === 2 ? 1 : 0; chuteT += (ch - chuteT) * (1 - exp(-dt / .4)); if (chuteT > .01) { aR += 1.2 * sin(t * 1.38) * chuteT * P * rollK; aP += .8 * sin(t * 1.9 + 1) * chuteT * P; ox += .03 * sin(t * 1.38) * chuteT; }
      aR += rigid ? 0 : -2.2 * LN * rollK * min(1, P * 1.5);
      aR = 2.5 * tanh(aR / 2.5) - (rigid ? FPS.lean * LN : 0);                                                         // обрій завжди майже рівний: разом не більше 2,5°

      // ── лінза в просторі: груди → лінія прицілювання ──
      const H = eyeH, Hg = mix(BODY.gun[si], BODY.gun[si + 1], sf), sy = sin(cy), cyw = cos(cy), rx = -cyw, rz = sy;
      let X = st.x + sy * FWD + rx * .30 * LN, Y = st.y + H - .02 * abs(LN), Z = st.z + cyw * FWD + rz * .30 * LN;
      VC.step(dt, st, st.y + H); if (VC.on) { VC.lens(st.y + H, cy, X, Z); X += VC.x; Y += VC.y - st.y - H; Z += VC.z; }                 // перелаз: голова йде за краєм
      if (aS > 0) { const sb = sin(bY), cb = cos(bY), sp = sin(bP), cp1 = cos(bP), k = isNaN(st.gx), gx = k ? st.x - cb * (.10 + .3 * st.lean) + sb * .10 : st.gx, gy = k ? st.y + Hg : st.gy, gz = k ? st.z + sb * (.10 + .3 * st.lean) + cb * .10 : st.gz, S = BODY.sight, f = .02;   // лінія прицілювання: паралельно стволу, на S вище
        X = mix(X, gx - sb * sp * S + sb * cp1 * f, aS); Y = mix(Y, gy + cp1 * S + sp * f, aS); Z = mix(Z, gz - cb * sp * S + cb * cp1 * f, aS); }
      X += rx * ox; Z += rz * ox; Y += oy;
      let yaw = cy + aY * D + st.lookY, pit = cp + aP * D + st.lookP, roll = aR * D; if (VC.on) { pit += VC.pit; roll += VC.roll; } pit = cl(pit, -1.55, 1.55);      // озирання (Alt) додається до прицілу: далі, ніж прямо під ноги, голова не перекидається

      // ── смерть: камера падає на землю боком ──
      if (dead) { if (st.dead < dt * 1.5) dSide = rateY > 0 ? -1 : 1; const q = min(1, st.dead / .62), f = q * q, b = st.dead > .62 ? exp(-(st.dead - .62) / .12) * abs(sin((st.dead - .62) * 17)) * .06 : 0; Y = mix(Y, st.y + .16, f) + b; roll = mix(roll, dSide * (rigid ? .62 : 1.18), sm(0, 1, f)); pit = mix(pit, .10, f); X += rx * dSide * -.35 * f; Z += rz * dSide * -.35 * f; }

      // ── важкість зброї: модель відстає й трохи перелітає, напрям ствола незмінний ──
      const aim1 = 1 - .85 * aS; spring(0, cl(rateY * .010, -.030, .030) * aim1 - st.right * .0022 * aim1, 15, .55, dt); spring(2, cl(-rateP * .008, -.022, .022) * aim1 - oy * .55 * aim1, 15, .55, dt); spring(4, -.012 * vk * aim1, 17, .6, dt); spring(6, cl(rateY * .035, -.09, .09) * aim1 + s1 * .012 * amp * vk * aim1, 13, .5, dt);
      const lk = rigid ? .7 : 1; out.lagX = (L[0] + s1 * .010 * amp * vk * aim1) * lk; out.lagY = L[2] * lk; out.lagZ = cl(L[4], -.05, .02) * lk; out.cant = L[6] * lk;

      // ── ствол у просторі камери ──
      const c = out.cam; c.x = X; c.y = Y; c.z = Z; c.yaw = wrap(yaw); c.pitch = pit; c.roll = roll; relY = c.yaw;
      { const dx = sin(bY) * cos(bP), dy = sin(bP), dz = cos(bY) * cos(bP), a = sin(c.yaw), b = cos(c.yaw), r = -b * dx + a * dz, f0 = a * dx + b * dz, sp = sin(pit), cp1 = cos(pit), f = f0 * cp1 + dy * sp, u = dy * cp1 - f0 * sp, cr = cos(roll), sr = sin(roll), r1 = r * cr + u * sr, u1 = u * cr - r * sr; out.offY = atan2(-r1, f); out.offP = asin(cl(u1, -1, 1)); }

      // ── об'єктив ──
      const g = st.g, H0 = phone ? LENS.phoneHip : rigid ? [hipA, 0] : warp ? LENS.hip : LENS.soft, zoom = g === 6 ? LENS.sniper : st.x3 ? LENS.x3 : phone ? LENS.phoneAim : rigid ? LENS.fpsAim : warp ? LENS.iron : LENS.softAim, l = out.lens, sc = g === 6 || st.x3 ? 1 : 0;
      l.a = exp(mix(Math.log(H0[0]), Math.log(zoom[0]), aS)); l.k = warp ? mix(H0[1], zoom[1], aS) : 0; l.scope = sc * sm(.55, .98, aT); l.soft = style === 'full' ? 1 : .4; l.fringe = style === 'full' ? .0015 : .0006; l.vig = .20; l.grain = .006; l.shear = shear; if (rigid) { l.soft = l.fringe = l.grain = 0; l.vig = .05; }
      VC.mark(c, l.a);
      out.phase = ph; out.foot = foot; out.breath = bs * mix(.4, 1, tired); out.tired = tired; return out;
    } };
  C.set({ style, power: power * 100 }); return C;
}
export const makeOut = () => ({ cam: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, lens: { a: .9, k: .233, soft: 0, fringe: 0, vig: 0, grain: 0, shear: 0, scope: 0 }, offY: 0, offP: 0, lagX: 0, lagY: 0, lagZ: 0, cant: 0, phase: 0, foot: 0, breath: 0, tired: 0 });
export const makeState = () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, dY: 0, dP: 0, gx: NaN, gy: 0, gz: 0, lookY: 0, lookP: 0, fwd: 0, right: 0, sprint: 0, stance: 0, lean: 0, air: 0, aimT: 0, g: 3, x3: false, act: 0, actT: 0, dead: -1 });
/* точка екрана для напряму в просторі камери: та сама формула, що малює об'єктив. s — у частках пів ширини 16:9 (для сіток і тестів без рендера) */
export function lensPoint(a, k, x, y, z, out) { const tx = x / -z, ty = y / -z, tt = sqrt(tx * tx + ty * ty); let s = tt / a; if (k > 0 && tt > 0) for (let i = 0; i < 5; i++) { const f = a * s * (1 + k * s * s) - tt, d = a * (1 + 3 * k * s * s); s -= f / d; } const q = tt > 1e-9 ? s / tt : 1 / a; out.x = tx * q; out.y = ty * q; out.on = z < 0; return out; }
