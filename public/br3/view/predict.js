/* view/predict.js — свій боєць на сторінці гравця: рухається тією самою спільною логікою, що й суддя (stepSelf), у ту ж мить, коли натиснуто клавішу. Сервер лише звіряє (SPEC 10.5, 11.5).
   const P = createPredict({ W, Y, doors, id, cell, dev });      doors — спільний масив сторінки: свої двері відчиняються одразу, не чекаючи відповіді
   P.set(self, t)            стан із сервера беремо як є: початок гри, повернення зв'язку;  далі такти йдуть від t
   перший P.step після P.set сам добігає ті такти, що минули, поки стан летів сюди: за бійця ще грав ШІ, тож вважаємо, що він рухався далі так само (інакше картинка починалась би на 5–9 тактів позаду й за мить стрибала)
   P.step(t, inp) → out      свій такт t (номери йдуть підряд; пропуск уперед можна);  P.A, P.B — боєць до і після нього, P.s — живий стан
   P.check(self) → bool      звірка: стан сервера після МОГО такту self.tick проти того, що я тоді передбачив. Біт у біт — нічого не робимо; ні — беремо серверне й переграємо решту натиснутого
   P.fade(dt)                P.ex, P.ey, P.ez — на скільки картинка ще відстає від правди (м): гасне за ~65 мс, тож виправлення не смикає; понад 2 м — чесний стрибок (P.cut)
   P.stat                    { n звірок, miss розбіжностей, jumps — картинку зсунуло більш ніж на 5 см, max }
   Без DOM і three; під час гри нічого не створює. */
import { HZ, sin, cos, qYaw, qPit } from '../core/num.js'; import { HEAL } from '../core/rules.js'; import { makeSoldier, makeOut } from '../core/move.js'; import { stepSelf } from '../core/guns.js'; import { applySelf } from '../core/wire.js';
/* що звіряємо: усе, з чого складається рух і стрільба; рюкзак — окремо, його міняє сервер (узяв, викинув). hurtT — у мене влучили, тож біг повільніший: дізнаємось одразу, а не аж коли розійдуться метри */
const F = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'lean', 'stance', 'air', 'landT', 'sprintT', 'act', 'actK', 'actT', 'aimT', 'recY', 'recP', 'slot', 'shotNo', 'cool', 'burst', 'trig', 'blocked', 'phase', 'dep', 'gren', 'smoke', 'hurtT'], NF = F.length, NB = 12, LOG = 128, N = LOG - 1;
const bits = g => g ? g.g & 7 | (g.dot ? 8 : 0) | (g.x3 ? 16 : 0) | (g.grip ? 32 : 0) | (g.supp ? 64 : 0) : 0, lerp = (a, b, k) => a + (b - a) * k;

export function createPredict({ W, Y, doors, id = 0, cell = 0, dev = 'pc' }) {
  const s = makeSoldier({ id, cell, dev, kind: 1, guns: [null, null, null] }), out = makeOut(), tmp = makeOut(), A = {}, B = {}, KEYS = Object.keys(s).filter(k => typeof s[k] === 'number' || typeof s[k] === 'boolean');
  const H = new Float64Array(LOG * NF), G = new Int16Array(LOG * NB), T = new Int32Array(LOG).fill(-1), inB = new Uint16Array(LOG), inM = new Uint8Array(LOG), inY = new Float64Array(LOG), inP = new Float64Array(LOG), q = { b: 0, mv: 0, yaw: 0, pitch: 0 }, stat = { n: 0, miss: 0, jumps: 0, max: 0, bag: 0, by: {} };
  const copy = (to, from) => { for (let i = 0; i < KEYS.length; i++) to[KEYS[i]] = from[KEYS[i]]; to.guns = from.guns; to.ammo = from.ammo; to.heal = from.heal; };
  const keep = t => { const i = t & N; T[i] = t; for (let k = 0, o = i * NF; k < NF; k++) H[o + k] = +s[F[k]]; const o = i * NB; for (let k = 0; k < 3; k++) { G[o + k] = bits(s.guns[k]); G[o + 3 + k] = s.guns[k] ? s.guns[k].mag : 0; G[o + 6 + k] = s.ammo[k]; G[o + 9 + k] = s.heal[k]; } };
  /* наслідки такту, які в судді рахує match.js: двері та напій. Під час переграваня USE вдруге не натискаємо */
  const swing = i => { if (doors[i]) return; const d = W.doors[i]; doors[i] = sin(d.yaw) * (s.x - d.x) + cos(d.yaw) * (s.z - d.z) > 0 ? 2 : 1; P.touched(i); };
  const use = () => { let b = -1, bd = 1.7; for (const d of W.doors) { const dx = d.x - s.x, dz = d.z - s.z, dy = d.y - s.y; if (dx > 1.8 || dx < -1.8 || dz > 1.8 || dz < -1.8 || dy > 1.2 || dy < -1.2) continue; const l = Math.sqrt(dx * dx + dz * dz); if (l < bd && (l < .5 || (dx * sin(s.yaw) + dz * cos(s.yaw)) / l > .35)) { bd = l; b = d.i; } } if (b < 0) return; if (doors[b]) { doors[b] = 0; P.touched(b); } else swing(b); };
  const after = (o, live) => { if (o.touch >= 0) swing(o.touch); if (live && o.use) use(); if (o.healed === 2) s.boostT = HEAL.drink.dur * HZ; if (s.boostT > 0) s.boostT--; };
  /* такти a…b-1, яких сторінка не застала: той самий напрям і швидкість */
  const pave = (a, b) => { const v = Math.sqrt(s.vx * s.vx + s.vz * s.vz), k = 64 / (2 * Math.PI); q.yaw = qYaw(s.yaw); q.pitch = qPit(s.pitch); q.mv = v > .5 ? 192 | Math.round(Math.atan2(s.vz * sin(s.yaw) - s.vx * cos(s.yaw), s.vx * sin(s.yaw) + s.vz * cos(s.yaw)) * k + 64) & 63 : 0; q.b = (s.stance > 1 ? 16 : s.stance ? 8 : 0) | (v > 5 && !s.air ? 4 : 0);
    for (let t = a; t < b; t++) { const i = t & N; inB[i] = q.b; inM[i] = q.mv; inY[i] = q.yaw; inP[i] = q.pitch; stepSelf(s, q, t, W, Y, doors, tmp); after(tmp, false); keep(t); } copy(A, s); copy(B, s); };
  let from = -1;
  const P = {
    s, A, B, out, stat, alpha: 0, t: -1, ex: 0, ey: 0, ez: 0, cut: true, touched() {},
    set(m, t) { from = m.tick; applySelf(m, s); s.alive = true; T.fill(-1); P.t = t; P.ex = P.ey = P.ez = 0; P.cut = true; copy(A, s); copy(B, s); },
    step(t, inp) { if (from >= 0) { if (t - from > 1 && t - from < 45) pave(from + 1, t); from = -1; } const i = t & N; copy(A, B); inB[i] = inp.b; inM[i] = inp.mv; inY[i] = inp.yaw; inP[i] = inp.pitch; stepSelf(s, inp, t, W, Y, doors, out); after(out, true); P.t = t; keep(t); copy(B, s); return out; },
    check(m) {
      const L = m.tick, i = L & N; stat.n++; let eq = T[i] === L, bag = false; const known = eq; if (eq) { const o = i * NF; for (let k = 0; k < NF && eq; k++) if (H[o + k] !== +m[F[k]]) { eq = false; stat.by[F[k]] = (stat.by[F[k]] || 0) + 1; } const g = i * NB; for (let k = 0; k < 3; k++) if (G[g + k] !== m.gun[k] || G[g + 3 + k] !== m.mags[k] || G[g + 6 + k] !== m.ammo[k] || G[g + 9 + k] !== m.heal[k]) bag = true; } if (eq && !bag) return true;
      if (eq) stat.bag++; else if (known) stat.miss++; const a = P.alpha, ox = lerp(A.x, B.x, a) + P.ex, oy = lerp(A.y, B.y, a) + P.ey, oz = lerp(A.z, B.z, a) + P.ez, hp = s.hp;
      applySelf(m, s); s.hp = hp; copy(A, s); copy(B, s); for (let t = L + 1; t <= P.t; t++) { const j = t & N; if (inY[j] === undefined || T[j] !== t) continue; q.b = inB[j]; q.mv = inM[j]; q.yaw = inY[j]; q.pitch = inP[j]; if (t === P.t) copy(A, s); stepSelf(s, q, t, W, Y, doors, tmp); after(tmp, false); keep(t); } copy(B, s);
      const ex = ox - lerp(A.x, B.x, a), ey = oy - lerp(A.y, B.y, a), ez = oz - lerp(A.z, B.z, a), d = Math.sqrt(ex * ex + ey * ey + ez * ez), was = Math.sqrt(P.ex * P.ex + P.ey * P.ey + P.ez * P.ez); if (d - was > .05 && known) stat.jumps++; if (d > stat.max && known) stat.max = d; if (d > 2) { P.ex = P.ey = P.ez = 0; P.cut = true; } else { P.ex = ex; P.ey = ey; P.ez = ez; } return false; },
    /* для перевірок: чим саме розійшлися */
    diff(m) { const i = m.tick & N; if (T[i] !== m.tick) return null; const r = {}; F.forEach((f, k) => { if (H[i * NF + k] !== +m[f]) r[f] = [H[i * NF + k], +m[f]]; }); return r; },
    fade(dt) { const k = Math.exp(-dt / .065); P.ex *= k; P.ey *= k; P.ez *= k; } };
  return P;
}
