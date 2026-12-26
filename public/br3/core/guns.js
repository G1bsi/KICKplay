/* core/guns.js — руки бійця: приціл, постріл, віддача, перезарядка, зміна зброї, ліки, гранати; політ куль і гранат (SPEC 3.3, 4, 9.7). Без DOM, THREE, годинника; однакові входи — однакові біти.
   stepSelf(s, inp, tick, W, Y, doors, out) — ЦІЛИЙ такт бійця: stepBody → stepGun → s.lastB. Його кличуть і сервер, і передбачення сторінки.
   stepGun(s, inp, tick, W, Y, doors, out) →
     out.shots[] — {g, shotNo, ox,oy,oz, dx,dy,dz (вісь ствола), ang (розкид, рад), supp, yaw, pit}; дробини: for k < GUNS[g].n → spreadDir(shotSeed, id, shotNo, k, [dx,dy,dz], ang, out3)
     out.kickY, out.kickP — частина віддачі, яку треба ДОДАТИ ДО ПРИЦІЛУ гравця (решта в s.recY/recP і сама повертається); out.thrown — null | {kind 1 граната 2 дим, x..vz};  out.healed — що дочитано 0 бинт 1 аптечка 2 напій | −1
     out.stab — почався удар кулаком (s.shotNo — його номер: парні й непарні різні), out.cut — кулак дотягнувся: суддя шукає, кого зачепило
     out.dry — клацнуло порожнє;  out.reload — почав перезаряджати;  out.swap — почав міняти зброю;  out.use — натиснуто USE
   gunLine(s, out6) — початок і напрям ствола З віддачею, коливанням і поправкою ZERO: єдине місце, де це рахують.   throwLine(s, kind, n) + nadeStep(n, Y, doors) — той самий політ гранати для сервера й дуги на екрані.
   makeBullets(Y) → { add(shot, by, rewindTicks, pen), step(tick, S, hist, doors, onHit, onWall), n }  — onHit(by, id, zone, dist, g, pen, x, y, z), onWall(by, g, x, y, z, m, dist) */
import { DT, TAU, sin, cos, clamp, hash } from './num.js'; import { BODY, MOVE, GUNS, ZERO, RECOIL, SPREAD, SWAY, HEAL, NADE, SMOKE, SOFT, AMMO, FALL, FIST } from './rules.js'; import { stepBody, stanceF, byStance, camH, gunH } from './move.js'; import { hitBody } from './ray.js';
/* час рук, тіків: дістати зброю [за номером], узяти річ, висмикнути чеку, кинути, коли граната покидає руку; early — клік трохи зарано не губиться */
export const HAND = { draw: [0, 10, 12, 14, 14, 14, 17, FIST.draw], pick: 10, pull: 8, toss: 10, letGo: 6, early: 6, calm: 10, scope: 3 };
const fa = v => Math.round(v * 65536) / 65536, fd = v => (v < 0 ? -Math.floor(-v * 65536) : Math.floor(v * 65536)) / 65536, BACK = .8824969025845955;            // BACK = e^(−1/8): віддача вертається зі сталою 8 тіків; fd округлює до нуля, інакше хвіст не згасає ніколи

export const gunOf = s => s.guns[s.slot], scoped = q => !!q && (q.g === 6 || !!q.x3);
/* що краще випити чи замотати: −1 нічого */
export const bestHeal = s => { const [b, m, d] = s.heal, h = s.hp; if (h < 100 && m > 0 && (h <= 45 || h > 75 || !b)) return 1; if (h < 75 && b > 0) return 0; if (d > 0 && s.boostT <= 0) return 2; return -1; };
export const canHeal = (s, k) => s.heal[k] > 0 && (k === 0 ? s.hp < 75 : k === 1 ? s.hp < 100 : s.boostT <= 0 || s.hp < 100);
/* «наступна»: між двома довгими; одна довга — пістолет */
export const nextSlot = s => { const g = s.guns, i = s.slot; if (i === 0) return g[1] ? 1 : g[2] ? 2 : 0; if (i === 1) return g[0] ? 0 : g[2] ? 2 : 1; return g[0] ? 0 : g[1] ? 1 : 2; };
/* що в руках для показу й мережі: 1…6 зброя, 7 ніж, 0 нічого */
export const inHand = s => { const q = s.guns[s.slot]; return q ? q.g : s.slot === FIST.slot ? FIST.g : 0; };
export const speedXZ = s => Math.sqrt(s.vx * s.vx + s.vz * s.vz);

export function gunLine(s, o) { const q = gunOf(s), g = q ? q.g : 1, sy = sin(s.yaw), cy = cos(s.yaw), a = BODY.side + MOVE.lean * s.lean, y = s.yaw + s.recY + s.swY, p = s.pitch + s.recP + s.swP + ZERO[g], c = cos(p);
  o[0] = s.x - cy * a + sy * .10; o[1] = s.y + gunH(s) + s.rise; o[2] = s.z + sy * a + cy * .10; o[3] = sin(y) * c; o[4] = sin(p); o[5] = cos(y) * c; return o; }
/* розкид: рівномірний круг радіуса angle навколо осі */
export function spreadDir(seed, id, shotNo, k, d, angle, o) { const n = id * 256 + shotNo, r = angle * Math.sqrt(hash(seed, n, k * 2)), f = TAU * hash(seed, n, k * 2 + 1), l = Math.sqrt(d[0] * d[0] + d[2] * d[2]) || 1, rx = -d[2] / l, rz = d[0] / l, a = cos(f) * r, b = sin(f) * r, ux = -rz * d[1], uy = rz * d[0] - rx * d[2], uz = rx * d[1];
  const x = d[0] + rx * a + ux * b, y = d[1] + uy * b, z = d[2] + rz * a + uz * b, m = Math.sqrt(x * x + y * y + z * z); o[0] = x / m; o[1] = y / m; o[2] = z / m; return o; }
export const spreadNow = s => { const q = gunOf(s); if (!q) return 0; const G = GUNS[q.g], v = speedXZ(s), f = stanceF(s); let a = G.hip + (G.aim - G.hip) * s.aimT; a += SPREAD.move * (v < MOVE.jog ? v / MOVE.jog : 1); if (v > MOVE.jog + .1) a += SPREAD.sprint * clamp((v - MOVE.jog) / (MOVE.sprint - MOVE.jog), 0, 1); if (s.air) a += SPREAD.air; return a * (f <= 1 ? 1 + (SPREAD.crouch - 1) * f : SPREAD.crouch + (SPREAD.prone - SPREAD.crouch) * (f - 1)); };
/* множник віддачі */
const kick = (s, q) => { const f = stanceF(s); let k = RECOIL.hipK + (1 - RECOIL.hipK) * s.aimT; k *= f <= 1 ? 1 + (RECOIL.crouch - 1) * f : RECOIL.crouch + (RECOIL.prone - RECOIL.crouch) * (f - 1); if (q.grip) k *= RECOIL.grip; if (s.dev === 'phone') k *= RECOIL.phone; return k; };
/* коливання ствола: вісімка 0,25 Гц; після довгого бігу — ще й задишка 0,45 Гц; у прицілі SPRINT затримує подих на 3 с (витрачає той самий запас, що й біг) */
const sway = (s, q, tick, hold) => { const f = stanceF(s), A = SWAY.aim, base = byStance(A, f) * (.35 + .65 * s.aimT) * (scoped(q) ? SWAY.scoped : 1) * (s.dev === 'phone' ? .5 : 1) * (hold ? .2 : 1), t = tick * DT, w = TAU * SWAY.hz, ph = s.id * 1.7, k = clamp((s.sprintT - SWAY.tiredAfter * 30) / 60, 0, 1) * (SWAY.tired - 1) * base;
  s.swY = base * sin(w * t + ph) + k * sin(w * 1.8 * t + ph * 2); s.swP = base * .7 * sin(w * 2 * t + ph + 1) + k * .8 * cos(w * 1.8 * t + ph); };
/* ствол і стіна: ближче .60 м — зброя піднята, стріляти не можна; лінза бачить понад край, а ствол ні — піднімається сам до .10 м */
const L6 = [0, 0, 0, 0, 0, 0], muzzle = (s, Y, doors) => { s.rise = 0; s.blocked = 0; gunLine(s, L6); const far = 2.4, d = Y.ray(L6[0], L6[1], L6[2], L6[3], L6[4], L6[5], far, doors, null); if (d >= far) return; const up = camH(s) + .02 - gunH(s);
  if (Y.ray(L6[0], L6[1] + up, L6[2], L6[3], L6[4], L6[5], far, doors, null) >= far) for (const h of [.05, .10]) if (Y.ray(L6[0], L6[1] + h, L6[2], L6[3], L6[4], L6[5], far, doors, null) >= far) { s.rise = h; return; }
  if (d < BODY.muzzle) s.blocked = 1; };

const end = s => { s.act = s.actT = s.actN = s.actK = 0; };
export const startSwap = (s, slot, out) => { const q = s.guns[slot]; if ((!q && slot !== FIST.slot) || (slot === s.slot && s.act !== 6)) return false; const n = HAND.draw[q ? q.g : FIST.g]; s.act = 6; s.actT = s.actN = n; s.actK = slot; if (out) out.swap = 1; return true; };
export const startReload = (s, out) => { const q = gunOf(s); if (!q || q.mag >= GUNS[q.g].mag || s.ammo[GUNS[q.g].cal] <= 0) return false; s.act = 1; s.actT = s.actN = GUNS[q.g].rel; s.actK = q.g; if (out) out.reload = 1; return true; };
export const startHeal = (s, k) => { if (!canHeal(s, k)) return false; const t = [HEAL.band, HEAL.med, HEAL.drink][k].t; s.act = 2; s.actT = s.actN = t; s.actK = k; return true; };

export function stepGun(s, inp, tick, W, Y, doors, out) {
  out.shots.length = 0; out.kickY = out.kickP = 0; out.thrown = null; out.healed = -1; out.dry = out.reload = out.swap = out.use = out.stab = out.cut = 0;
  const b = inp.b, edge = b & ~s.lastB, down = s.aimT; if (s.cool > -120) s.cool--;
  let q = gunOf(s), G = q ? GUNS[q.g] : GUNS[1]; const since = G.tick - s.cool;
  if (since > RECOIL.hold && (s.recP !== 0 || s.recY !== 0)) { s.recP = fd(s.recP * BACK); s.recY = fd(s.recY * BACK); } if (since > HAND.calm) s.burst = 0;
  if (edge & 1 && s.cool > 0 && s.cool <= HAND.early) s.trig = 1;
  if (s.air === 2 || s.act === 3 || s.act === 4) { s.aimT = fa(s.aimT > .2 ? s.aimT - .2 : 0); s.blocked = 0; s.rise = 0; s.trig = 0; s.swY = s.swP = 0; return; }
  if (edge & 128) out.use = 1;

  /* ── що роблять руки ── */
  const slot = edge & 57344 || (b & 57344) !== (s.lastB & 57344) ? b >> 13 : 0;                         // нове число в полі = нове натискання
  if (slot && s.act !== 5) { const now = s.act === 6 ? s.actK : s.slot, to = slot === 4 ? nextSlot(s) : slot === 5 ? (now !== FIST.slot ? FIST.slot : s.slot !== FIST.slot ? s.slot : nextSlot(s)) : slot - 1; if (to !== now && (to === FIST.slot || s.guns[to])) startSwap(s, to, out); }     // 5 — сховати зброю, а з порожніми руками — дістати назад
  if (edge & 3072 && (s.act < 3 || s.act === 7)) { const k = edge & 1024 && s.gren > 0 ? 1 : edge & 2048 && s.smoke > 0 ? 2 : 0; if (k) { s.act = 5; s.actK = k; s.actT = s.actN = HAND.pull + HAND.toss; } }
  if (edge & 4096 && s.act === 0) { const k = bestHeal(s); if (k >= 0) startHeal(s, k); }
  if (edge & 64 && s.act === 0) startReload(s, out);
  if (s.act === 2 && edge & 5) end(s);                                                                  // постріл чи біг кидають бинт
  if (s.act === 1 && G.id === 'shotgun' && edge & 1 && q.mag > 0) { end(s); s.trig = 1; }                // дріб досилає по одному: можна перервати пострілом

  /* граната: тримати й відпустити — кидок; короткий дотик — граната в руці з дугою: кидає постріл, а та сама кнопка, приціл, перезарядка чи вибір зброї ховають її назад. actK + 4 — «дістали дотиком, чекаємо», + 8 — уже кидаємо */
  if (s.act === 5) { const bit = (s.actK & 3) === 1 ? 1024 : 2048, held = b & bit, fresh = s.actT === s.actN, back = s.actK & 4 && edge & (3072 | 66) && !(edge & 1); if (s.actK & 4 && edge & 1) s.actK += 4; else if (!held && !fresh && s.actT > HAND.toss && s.actK < 4) s.actK |= 4;
    if (slot || back) end(s); else if (s.actT > HAND.toss || s.actT < HAND.toss || !held && !(s.actK & 4)) { s.actT--; if (s.actT === HAND.letGo) { if ((s.actK & 3) === 1) s.gren = 0; else s.smoke = 0; throwLine(s, s.actK & 3, NEW, Y, doors); out.thrown = NEW; } if (s.actT <= 0) end(s); } }
  else if (s.act) { s.actT--;
    if (s.act === 6 && s.actT === s.actN >> 1 && s.slot !== s.actK) { s.slot = s.actK; s.cool = 0; s.burst = 0; s.trig = 0; s.aimT = 0; }
    if (s.actT <= 0) { if (s.act === 1) { const cal = G.cal; if (G.id === 'shotgun') { q.mag++; s.ammo[cal]--; if (q.mag < G.mag && s.ammo[cal] > 0) s.actT = s.actN; else end(s); } else { const n = Math.min(G.mag - q.mag, s.ammo[cal]); q.mag += n; s.ammo[cal] -= n; end(s); } }
      else { if (s.act === 2) { s.heal[s.actK]--; out.healed = s.actK; } end(s); } } }
  q = gunOf(s); G = q ? GUNS[q.g] : GUNS[1];

  /* ── приціл ── */
  const free = s.act === 0 && s.raise <= 0 && !(s.stT > 0 && (s.stance === 2 || s.stF === 2)), want = b & 2 && free && q ? 1 : 0, look = b & 3 || s.trig || ((tick + s.id) & 3) === 0;
  const steady = want && b & 4 && scoped(q) && s.aimT > .5 && s.sprintT < 180; if (steady) s.sprintT = s.sprintT < 250 ? s.sprintT + 4 : 255;
  sway(s, q, tick, steady); if (look) muzzle(s, Y, doors);
  { const n = G.ads + (q && q.x3 ? HAND.scope : 0), k = 1 / n; s.aimT = fa(want && !s.blocked ? (s.aimT + k > 1 - 1e-4 ? 1 : s.aimT + k) : (s.aimT - k * 1.4 > 1e-4 ? s.aimT - k * 1.4 : 0)); }

  /* ── ніж: клік — удар, тримати — удари один за одним; другий клік одразу слідом нічого не додає. Біг і сходження з прицілу удару не тримають */
  if (s.slot === FIST.slot) { if (s.act === 0) { if (s.cool === FIST.tick - FIST.hit) out.cut = 1; if ((b & 1 || s.trig) && s.cool <= 0 && !(s.stT > 0 && (s.stance === 2 || s.stF === 2))) { s.trig = 0; s.cool = FIST.tick; s.shotNo = s.shotNo + 1 & 255; out.stab = 1; } } if (!(b & 1) && s.cool <= 0) s.trig = 0; return; }

  /* ── постріл ── */
  if (edge & 1) s.trig = 1; const pull = G.auto ? b & 1 : s.trig;
  if (pull && q && s.act === 0) {
    if (q.mag <= 0) { if (s.cool <= 0) { s.trig = 0; if (!startReload(s, out) && edge & 1) { out.dry = 1; const i = s.guns.findIndex((w, k) => k !== s.slot && w && (w.mag > 0 || s.ammo[GUNS[w.g].cal] > 0)); if (i >= 0) startSwap(s, i, out); } } }
    else if (s.cool <= 0 && free && !s.blocked) { s.trig = 0; gunLine(s, L6); const p = out.pool[0], ang = spreadNow(s); p.g = q.g; p.shotNo = s.shotNo; p.ox = L6[0] + WAS.x - s.x; p.oy = L6[1] + WAS.y - s.y + WAS.h - gunH(s); p.oz = L6[2] + WAS.z - s.z; p.dx = L6[3]; p.dy = L6[4]; p.dz = L6[5]; if (Y.ray(p.ox, p.oy, p.oz, p.dx, p.dy, p.dz, BODY.muzzle, doors, null) < BODY.muzzle) { p.ox = L6[0]; p.oy = L6[1]; p.oz = L6[2]; }   /* на початку такту ствол ще впирався — тоді звідти, де він уже вільний */ p.ang = ang; p.supp = q.supp ? 1 : 0; p.yaw = s.yaw + s.recY + s.swY; p.pit = s.pitch + s.recP + s.swP + ZERO[q.g]; out.shots.push(p);
      const n = s.burst, K = kick(s, q) * (n >= RECOIL.burst ? RECOIL.after : 1), nz = 1 + RECOIL.noise * (2 * hash(s.id, s.shotNo, 7) - 1), up = G.up * K * nz, sd = G.side * K * (sin(.55 * n + q.g) + RECOIL.noise * (2 * hash(s.id, s.shotNo, 9) - 1));
      s.recP = fa(s.recP + up * RECOIL.back); s.recY = fa(s.recY + sd * RECOIL.back); out.kickP = up * (1 - RECOIL.back); out.kickY = sd * (1 - RECOIL.back); if (s.recP > .5) s.recP = .5;
      q.mag--; s.cool = G.tick; s.shotNo = s.shotNo + 1 & 255; if (s.burst < 255) s.burst++; } }
  if (!(b & 1) && s.cool <= 0) s.trig = 0;
}

/* Куля виходить звідти, де боєць був НА ПОЧАТКУ такту: саме це місце показує екран у мить натиску (картинка йде між тактами). Інакше на бігу вбік вона лягала на 15 см убік від хрестика */
const WAS = { x: 0, y: 0, z: 0, h: 0 };
export function stepSelf(s, inp, tick, W, Y, doors, out) { WAS.x = s.x; WAS.y = s.y; WAS.z = s.z; WAS.h = gunH(s); stepBody(s, inp, W, Y, doors, out); stepGun(s, inp, tick, W, Y, doors, out); s.lastB = inp.b; }

/* ── граната: старт із руки (не крізь стіну) і один такт польоту з відскоками ── */
const NEW = { kind: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rest: 0 }, hit = {};
export function throwLine(s, kind, n, Y, doors) { const p = clamp(s.pitch + .12, -1.4, 1.35), sy = sin(s.yaw), cy = cos(s.yaw), c = cos(p), f = stanceF(s), y = s.y + byStance(BODY.cam, f) - .06, a = .16 + MOVE.lean * s.lean, v = NADE.v * (f > 1.4 ? .75 : 1); let x = s.x - cy * a, z = s.z + sy * a, r = .42; const dx = sy * c, dy = sin(p), dz = cy * c;
  if (Y) { const w = Y.ray(s.x, y, s.z, -cy, 0, sy, .3, doors, null); if (w < .3) { x = s.x; z = s.z; } const d = Y.ray(x, y, z, dx, dy, dz, r + .08, doors, null) - .08; if (d < r) r = d > 0 ? d : 0; }
  n.kind = kind; n.x = x + dx * r; n.y = y + dy * r; n.z = z + dz * r; n.vx = dx * v + s.vx * .5; n.vy = dy * v; n.vz = dz * v + s.vz * .5; n.rest = 0; return n; }
export function nadeStep(n, Y, doors) { if (n.rest) return 0; n.vy -= MOVE.g * DT; let left = DT, hits = 0;
  for (let k = 0; k < 4 && left > 1e-5; k++) { const v = Math.sqrt(n.vx * n.vx + n.vy * n.vy + n.vz * n.vz); if (v < .05) { n.rest = 1; break; } const L = v * left, dx = n.vx / v, dy = n.vy / v, dz = n.vz / v, t = Y.ray(n.x, n.y, n.z, dx, dy, dz, L + .05, doors, hit); if (t >= L + .05) { n.x += dx * L; n.y += dy * L; n.z += dz * L; break; }
    const go = t > .045 ? t - .045 : 0; n.x += dx * go; n.y += dy * go; n.z += dz * go; left -= go / v; hits++; const vn = n.vx * hit.nx + n.vy * hit.ny + n.vz * hit.nz; if (vn >= 0) { n.x += hit.nx * .02; n.y += hit.ny * .02; n.z += hit.nz * .02; continue; }
    const e = (1 + NADE.bounce) * vn, soft = hit.ground ? .62 : .8; n.vx = (n.vx - e * hit.nx) * soft; n.vy -= e * hit.ny; n.vz = (n.vz - e * hit.nz) * soft; if (hit.ny > .6 && n.vx * n.vx + n.vy * n.vy + n.vz * n.vz < .8) { n.rest = 1; n.vx = n.vy = n.vz = 0; break; } }
  if (n.y < Y.W.hAt(n.x, n.z)) n.y = Y.W.hAt(n.x, n.z) + .04; return hits; }

/* ── кулі: пул без виділень; один відрізок за такт; спершу світ, тоді бійці на тому місці, де їх бачив стрілець ── */
export function makeBullets(Y, cap = 1024) { const F = (n = cap) => new Float64Array(n), x = F(), y = F(), z = F(), vx = F(), vy = F(), vz = F(), len = F(), pen = F(), back = F(), g = new Uint8Array(cap), by = new Int16Array(cap), no = new Uint8Array(cap), wall = {}, H = { x: 0, y: 0, z: 0, yaw: 0, stance: 0, lean: 0, ok: false }; let n = 0;
  const B = { get n() { return n; }, x, y, z, vx, vy, vz, g, by, clear() { n = 0; },
    add(s, who, rewind = 0, p = 1) { if (n >= cap) return; const i = n++, v = GUNS[s.g].v; x[i] = s.ox; y[i] = s.oy; z[i] = s.oz; vx[i] = s.dx * v; vy[i] = s.dy * v; vz[i] = s.dz * v; len[i] = 0; pen[i] = p; back[i] = rewind; g[i] = s.g; by[i] = who; no[i] = s.shotNo; },
    step(tick, S, hist, doors, onHit, onWall) { let k = 0;
      for (let i = 0; i < n; i++) { const ex = vx[i] * DT, ey = vy[i] * DT - MOVE.g * DT * DT / 2, ez = vz[i] * DT, L = Math.sqrt(ex * ex + ey * ey + ez * ez), dx = ex / L, dy = ey / L, dz = ez / L, ox = x[i], oy = y[i], oz = z[i]; let t = Y.bullet(ox, oy, oz, dx, dy, dz, L, doors, onWall ? wall : null), who = -1, zone = 0; const w = t; let ns = Y.soft.n;
        const rw = back[i], mx = ox + dx * L * .5, mz = oz + dz * L * .5, R = L * .5 + 1.2;
        for (let j = 0; j < S.length; j++) { const s = S[j]; if (!s.alive || j === by[i]) continue; const qx = s.x - mx, qz = s.z - mz, rr = R + rw * .32; if (qx * qx + qz * qz > rr * rr) continue; let b = s; if (rw > 0) { hist(j, tick - rw, H); if (!H.ok) continue; b = H; } else { H.x = s.x; H.y = s.y; H.z = s.z; H.yaw = s.yaw; H.lean = s.lean; H.stance = stanceF(s); b = H; }
          const px = b.x - ox, py = b.y + .9 - oy, pz = b.z - oz, u = clamp(px * dx + py * dy + pz * dz, 0, L), cx = px - dx * u, cy = py - dy * u, cz = pz - dz * u; if (cx * cx + cy * cy + cz * cz > 1.6) continue; const h = hitBody(b, ox, oy, oz, dx, dy, dz, t); if (h >= 0 && h < t) { t = h; who = j; zone = hitBody.zone; } }
        let p = pen[i]; for (let q = 0; q < ns; q++) { if (Y.soft.t[q] < t) { p *= SOFT; if (onWall) onWall(by[i], g[i], ox + dx * Y.soft.t[q], oy + dy * Y.soft.t[q], oz + dz * Y.soft.t[q], null, len[i] + Y.soft.t[q], Y.soft.i[q]); } }
        if (who >= 0) { onHit(by[i], who, zone, len[i] + t, g[i], p, ox + dx * t, oy + dy * t, oz + dz * t, no[i]); continue; }
        if (w < L) { if (onWall) onWall(by[i], g[i], ox + dx * w, oy + dy * w, oz + dz * w, wall, len[i] + w, -1); continue; }
        const l = len[i] + L; if (l > 700 || p < .1 || oy + ey < -4) continue;
        x[k] = ox + ex; y[k] = oy + ey; z[k] = oz + ez; vx[k] = vx[i]; vy[k] = vy[i] - MOVE.g * DT; vz[k] = vz[i]; len[k] = l; pen[k] = p; back[k] = rw; g[k] = g[i]; by[k] = by[i]; no[k] = no[i]; k++; }
      n = k; } };
  return B; }
/* шкода кулі до броні: зона 0 кінцівки, 1 тулуб, 2 голова */
export const bulletDamage = (g, zone, dist, pen = 1) => { const G = GUNS[g]; return (zone === 2 ? G.h : zone === 1 ? G.b : G.l) * FALL(g, dist) * pen; };
