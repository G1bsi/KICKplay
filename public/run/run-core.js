/* ══════════════════════════════════════════════════════════════
   run-core.js — «Забег»: рівні, рух бігуна й боти. Без three і DOM: один код у сторінки гравця, у панелі
   стрімера (боти, перевірка) і в перевірках через node.
   Усе, що рухається на рівні, — чиста функція часу t (секунди від старту раунду), тож у всіх гравців перешкоди
   стоять однаково без жодного пересилання. Рівень збирається з seed — щоразу інший порядок ділянок.
   Осі: y — вгору, забіг іде в +z. Гравець — стовпчик радіусом RAD і висотою HGT, p.y — рівень ніг.
   ══════════════════════════════════════════════════════════════ */
(function (root) {
'use strict';
const TAU = Math.PI * 2, RAD = 0.42, HGT = 1.2, STEP = 0.36;
const GRAV = 24, JUMP = 9.2, RUN = 7.2, SLIDE = 11.5, SLIDE_T = 0.5, SLIDE_CD = 0.75, WATER = -2.2;
const ST = { IDLE: 0, RUN: 1, AIR: 2, SLIDE: 3, STUN: 4, OUT: 5 };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const wrap = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ── положення рухомих частин у момент t ──
// поршень: стоїть сховавшись → різко виїжджає → тримає → ховається (0…1)
function pushWave(u) { u -= Math.floor(u); return u < 0.46 ? 0 : u < 0.54 ? (u - 0.46) / 0.08 : u < 0.74 ? 1 : u < 0.94 ? 1 - (u - 0.74) / 0.2 : 0; }
// крижина, що тоне: tl = [[попередження, пішла вниз, повернулась], …]; → [наскільки опустилась, попередження 0…1]
const SINK = 4.6;
function sinkAt(tl, t) {
  for (let i = 0; i < tl.length; i++) {
    const q = tl[i]; if (t < q[0]) return [0, 0]; if (t >= q[2]) continue;
    if (t < q[1]) return [0, (t - q[0]) / (q[1] - q[0])];
    return [SINK * Math.min(1, (t - q[1]) / 0.5, (q[2] - t) / 0.5), 0];
  }
  return [0, 0];
}
function pose(s, t, o) {
  o.x = s.x; o.y = s.y; o.z = s.z; o.yaw = s.yaw || 0; o.on = true; o.warn = 0;
  const m = s.mv;
  if (m) { const v = m.push ? pushWave(t / m.T + m.p) * m.a : Math.sin((t / m.T + m.p) * TAU) * m.a; o[m.ax] += v; }
  if (s.spin) o.yaw += s.spin * t;
  if (s.tl) { const q = sinkAt(s.tl, t); o.y -= q[0]; o.warn = q[1]; o.on = q[0] < SINK - 0.05; }
  return o;
}
const barTime = (b, t) => Math.max(0, t - (b.from || 0) - (b.hold || 0));   // hold — спершу стоїть нерухомо (дає розбігтись на старті)
const barAngle = (b, t) => { const u = barTime(b, t); return b.p + b.w * u + (b.acc || 0) * 0.5 * u * u * Math.sign(b.w); };
const barOn = (b, t) => t >= (b.from || 0);
function pendPos(h, t, o) { const a = Math.sin((t / h.T + h.p) * TAU) * h.amp; o.x = h.x + Math.sin(a) * h.L; o.y = h.y - Math.cos(a) * h.L; o.z = h.z; o.a = a; return o; }
// сніжна куля: котиться зі схилу від z1 (верх) до z0; на краях «виростає» й тане
function rollPos(h, t, o) {
  let u = t / h.T + h.p; u -= Math.floor(u);
  o.z = h.z1 + (h.z0 - h.z1) * u; const k = clamp((o.z - h.rz0) / (h.rz1 - h.rz0), 0, 1);
  o.y = h.y0 + (h.y1 - h.y0) * k + h.r; o.x = h.x; o.k = clamp(Math.min(u / 0.05, (1 - u) / 0.04), 0, 1); o.u = u; return o;
}

// ── верх поверхні та межі у локальних координатах ──
const topAt = (s, lz) => s.k === 'ramp' ? s.y0 - s.y + (s.y1 - s.y0) * clamp((lz + s.d / 2) / s.d, 0, 1) : 0;
function inside(s, lx, lz, m) { return s.k === 'disc' ? lx * lx + lz * lz <= (s.r + m) * (s.r + m) : Math.abs(lx) <= s.w / 2 + m && Math.abs(lz) <= s.d / 2 + m; }
const reach = s => s.k === 'disc' ? s.r : Math.hypot(s.w, s.d) / 2;
const _a = {}, _b = {}, _h = {}, _h2 = {};

function player(x, y, z, yaw) { return { x, y, z, vx: 0, vy: 0, vz: 0, yaw: yaw || 0, gr: -1, coy: 0, jb: 0, stun: 0, sl: 0, scd: 0, inv: 0, st: 0, cp: 0, ev: 0, cvx: 0, cvz: 0 }; }
const EV = { JUMP: 1, LAND: 2, HIT: 4, SLIDE: 8, FALL: 16, FIN: 32, PAD: 64, CP: 128 };

function knock(p, nx, nz, sp, up) {
  const l = Math.hypot(nx, nz) || 1; p.vx = nx / l * sp; p.vz = nz / l * sp; p.vy = up; p.stun = 0.75; p.sl = 0; p.gr = -1; p.coy = 0; p.inv = 0.4; p.ev |= EV.HIT;
}
/* крок руху. inp = { mx, mz (напрям бігу у світі, довжина ≤ 1), jump, slide (натиснуто щойно) }, near — сусіди [{x,y,z}] для легкого штовхання */
function step(p, inp, dt, t, L, near) {
  p.ev = 0; p.inv = Math.max(0, p.inv - dt); p.scd = Math.max(0, p.scd - dt);
  const S = L.solids;
  // їдемо разом із крижиною, на якій стоїмо
  if (p.gr >= 0) {
    const s = S[p.gr];
    if (s.mv || s.spin || s.tl) {
      pose(s, t - dt, _a); pose(s, t, _b); const dy = _b.yaw - _a.yaw, c = Math.cos(dy), n = Math.sin(dy), dx = p.x - _a.x, dz = p.z - _a.z;
      const nx = _b.x + dx * c + dz * n, nz = _b.z - dx * n + dz * c; p.cvx = (nx - p.x) / dt; p.cvz = (nz - p.z) / dt;
      p.x = nx; p.z = nz; p.y += _b.y - _a.y; p.yaw += dy;
    } else p.cvx = p.cvz = 0;
  }
  // керування
  let mx = inp.mx || 0, mz = inp.mz || 0; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  if (inp.jump) p.jb = 0.13; else p.jb = Math.max(0, p.jb - dt);
  p.coy = p.gr >= 0 ? 0.1 : Math.max(0, p.coy - dt);
  if (p.stun > 0) { p.stun -= dt; const f = Math.exp(-dt * (p.gr >= 0 ? 4 : 0.4)); p.vx *= f; p.vz *= f; }
  else {
    if (inp.slide && p.sl <= 0 && p.scd <= 0) {   // ковзання на пузі: ривок уперед, у повітрі — довший стрибок
      let dx = mx, dz = mz; if (ml < 0.2) { dx = Math.sin(p.yaw); dz = Math.cos(p.yaw); } else { dx /= Math.min(1, ml) || 1; dz /= Math.min(1, ml) || 1; }
      p.vx = dx * SLIDE; p.vz = dz * SLIDE; p.sl = SLIDE_T; p.scd = SLIDE_CD + SLIDE_T; if (p.gr < 0) p.vy = Math.max(p.vy, 2.6); p.ev |= EV.SLIDE;
    }
    if (p.sl > 0) {
      if (p.gr >= 0) p.sl -= dt; else p.sl = Math.max(p.sl - dt * 0.2, 0.12);
      const sp = Math.hypot(p.vx, p.vz), k = 1 - Math.exp(-dt * 1.6); p.vx += (mx * sp - p.vx) * k * ml; p.vz += (mz * sp - p.vz) * k * ml;
      if (p.gr >= 0) { const f = Math.exp(-dt * 0.5); p.vx *= f; p.vz *= f; }
    } else {
      const slope = p.gr >= 0 && S[p.gr].k === 'ramp' ? (S[p.gr].y1 - S[p.gr].y0) / S[p.gr].d : 0;
      const tx = mx * RUN, tz = mz * (RUN - slope * 5), ac = (p.gr >= 0 ? 48 : 17) * dt, dx = tx - p.vx, dz = tz - p.vz, d = Math.hypot(dx, dz);
      if (d <= ac) { p.vx = tx; p.vz = tz; } else { p.vx += dx / d * ac; p.vz += dz / d * ac; }
    }
    if (p.jb > 0 && p.coy > 0) { p.vy = JUMP; p.jb = 0; p.coy = 0; if (p.gr >= 0) { p.vx += p.cvx; p.vz += p.cvz; p.y += 0.02; } p.gr = -1; p.sl = 0; p.ev |= EV.JUMP; }
  }
  if (p.gr < 0) p.vy -= GRAV * dt; else p.vy = 0;
  const was = p.gr, py = p.y;
  p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  if (near) for (let i = 0; i < near.length; i++) { const q = near[i], dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz); if (d < 0.78 && d > 0.001 && Math.abs(p.y - q.y) < 1) { const k = Math.min(0.06, (0.78 - d) * 0.3) / d; p.x += dx * k; p.z += dz * k; } }
  // поверхні й стінки
  let best = -1e9, gi = -1; p.gr = -1;
  for (let i = 0; i < S.length; i++) {
    const s = S[i], R = s.rc + RAD + (s.mv ? Math.abs(s.mv.a) : 0); if (Math.abs(p.z - s.z) > R || Math.abs(p.x - s.x) > R) continue;
    pose(s, t, _a); if (!_a.on) continue;
    const c = Math.cos(_a.yaw), n = Math.sin(_a.yaw), dx = p.x - _a.x, dz = p.z - _a.z, lx = dx * c - dz * n, lz = dx * n + dz * c;
    const top = _a.y + topAt(s, lz), bot = _a.y - s.h + (s.k === 'ramp' ? Math.min(0, topAt(s, lz)) : 0);
    const snap = was >= 0 && p.vy <= 0 ? 0.3 : 0;   // униз схилом — не відриваємось від льоду
    if (inside(s, lx, lz, 0.12) && p.vy <= 0.01 && p.y <= top + snap + 0.001 && Math.max(p.y, py) >= top - STEP - 0.05) { if (top > best) { best = top; gi = i; } continue; }
    if (p.y < top - STEP && p.y + HGT > bot) {
      if (inside(s, lx, lz, 0.1) && p.vy > 0 && p.y + HGT - bot < 0.45) { p.y = bot - HGT; p.vy = 0; continue; }   // головою об низ
      let nx, nz, pen;
      if (s.k === 'disc') { const d = Math.hypot(lx, lz) || 0.001; pen = s.r + RAD - d; nx = lx / d; nz = lz / d; }
      else {
        const hx = s.w / 2, hz = s.d / 2, qx = clamp(lx, -hx, hx), qz = clamp(lz, -hz, hz), ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
        if (d > 0.0001) { pen = RAD - d; nx = ex / d; nz = ez / d; }
        else { const px = hx - Math.abs(lx), pz = hz - Math.abs(lz); if (px < pz) { nx = lx < 0 ? -1 : 1; nz = 0; pen = px + RAD; } else { nx = 0; nz = lz < 0 ? -1 : 1; pen = pz + RAD; } }
      }
      if (pen > 0) {
        const wx = nx * c + nz * n, wz = -nx * n + nz * c; p.x += wx * pen; p.z += wz * pen;
        let sv = 0; if (s.mv && s.mv.ax !== 'y') { pose(s, t - dt, _b); sv = ((_a.x - _b.x) * wx + (_a.z - _b.z) * wz) / dt; }
        const vn = p.vx * wx + p.vz * wz; if (vn < sv) { p.vx += (sv - vn) * wx; p.vz += (sv - vn) * wz; }
        if (sv > 6 && p.inv <= 0) knock(p, wx, wz, Math.min(13, sv * 0.8), 5.5);
      }
    }
  }
  if (gi >= 0) { p.y = best; if (was < 0) { if (p.vy < -3) p.ev |= EV.LAND; if (p.sl > 0) p.sl = Math.min(p.sl, 0.3); } p.vy = 0; p.gr = gi; }
  hazards(p, t, dt, L);
  // пружні подушки
  for (const q of L.pads) if (p.gr >= 0 && Math.abs(p.y - q.y) < 0.4 && Math.hypot(p.x - q.x, p.z - q.z) < q.r + 0.1) { p.vy = q.v; p.y += 0.05; p.gr = -1; p.coy = 0; p.sl = 0; p.ev |= EV.PAD; }
  // контрольні точки, фініш, вода
  if (p.gr >= 0) for (let i = p.cp + 1; i < L.cps.length; i++) if (p.z >= L.cps[i].z - 1.5 && p.y > L.cps[i].y - 1) { p.cp = i; p.ev |= EV.CP; }
  if (L.fin != null && p.gr >= 0 && p.z >= L.fin) p.ev |= EV.FIN;
  if (p.y < WATER) p.ev |= EV.FALL;
  // куди дивиться і що робить
  const sp = Math.hypot(p.vx, p.vz);
  if (p.stun <= 0 && (ml > 0.15 || p.sl > 0) && sp > 0.4) p.yaw += wrap(Math.atan2(p.vx, p.vz) - p.yaw) * Math.min(1, dt * 14);
  p.st = p.stun > 0 ? ST.STUN : p.sl > 0 ? ST.SLIDE : p.gr < 0 ? ST.AIR : ml > 0.15 && sp > 0.8 ? ST.RUN : ST.IDLE;
}
function hazards(p, t, dt, L) {
  const cy = p.y + HGT * 0.5;
  for (const b of L.bars) {   // балки, що обертаються: низьку — перестрибнути
    if (!barOn(b, t) || Math.abs(p.z - b.z) > b.len + 1 || Math.abs(p.x - b.x) > b.len + 1 || p.y > b.y + b.r || p.y + HGT < b.y - b.r) continue;
    const a = barAngle(b, t), go = barTime(b, t), w = b.w + (b.acc || 0) * go * Math.sign(b.w);
    for (let k = 0; k < b.arms; k++) {
      const an = a + k * TAU / b.arms, ux = Math.sin(an), uz = Math.cos(an), dx = p.x - b.x, dz = p.z - b.z, m = clamp(dx * ux + dz * uz, 0, b.len);
      const ex = dx - ux * m, ez = dz - uz * m, d = Math.hypot(ex, ez), R = b.r + RAD; if (d >= R) continue;
      // обертання +w веде кінець балки в бік (uz, −ux)
      const sx = uz * Math.sign(w), sz = -ux * Math.sign(w), q = R - d; p.x += sx * q; p.z += sz * q;
      if (p.inv <= 0 && go > 0) knock(p, sx + ux * 0.35, sz + uz * 0.35, clamp(Math.abs(w) * m * 1.15, 6, 13), 6);
    }
  }
  for (const h of L.pends) { if (Math.abs(p.z - h.z) > h.r + 1) continue; pendPos(h, t, _h); ball(p, _h, h.r, cy, t, dt, () => { pendPos(h, t - dt, _h2); return [(_h.x - _h2.x) / dt, 0]; }); }
  for (const h of L.rolls) { if (Math.abs(p.x - h.x) > h.r + 1) continue; rollPos(h, t, _h); if (_h.k > 0.7) ball(p, _h, h.r, cy, t, dt, () => [0, (h.z0 - h.z1) / h.T]); }
  for (const b of L.bumps) {   // пружні тумби
    const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz) || 0.001; if (d >= b.r + RAD || p.y > b.y + b.h || p.y + HGT < b.y) continue;
    p.x = b.x + dx / d * (b.r + RAD); p.z = b.z + dz / d * (b.r + RAD); if (p.inv <= 0) { knock(p, dx, dz, 8, 4.5); p.stun = 0.3; }
  }
}
function ball(p, h, r, cy, t, dt, vel) {
  const dx = p.x - h.x, dy = cy - h.y, dz = p.z - h.z, d = Math.hypot(dx, dy * 0.8, dz), R = r + RAD; if (d >= R) return;
  const v = vel(), hd = Math.hypot(dx, dz) || 0.001; p.x += dx / hd * (R - d); p.z += dz / hd * (R - d);
  if (p.inv <= 0) knock(p, dx / hd * 4 + v[0], dz / hd * 4 + v[1], clamp(5 + Math.hypot(v[0], v[1]) * 0.8, 7, 14), 6);
}
function respawn(p, L, rnd) { const c = L.cps[Math.min(p.cp, L.cps.length - 1)], cp = p.cp; Object.assign(p, player(c.x + ((rnd ? rnd() : Math.random()) - 0.5) * c.w, c.y + 0.6, c.z, 0)); p.cp = cp; p.inv = 0.6; }

// ══ РІВНІ ══
function level(kind) { return { kind, solids: [], bars: [], pends: [], rolls: [], bumps: [], pads: [], cps: [], secs: [], fin: null, spawns: null, len: 0 }; }
const box = (L, o) => { const s = Object.assign({ k: 'box', h: 1.2 }, o); s.rc = reach(s); L.solids.push(s); return s; };
const disc = (L, o) => box(L, Object.assign({ k: 'disc' }, o));
function ramp(L, x, z0, z1, y0, y1, w) { const s = { k: 'ramp', x, z: (z0 + z1) / 2, y: Math.min(y0, y1), y0, y1, w, d: z1 - z0, h: 1.2 }; s.rc = reach(s); L.solids.push(s); return s; }

// ділянки забігу: додають частини від (z, y) і повертають новий кінець
const SECTIONS = {
  // крижини, що їздять туди-сюди
  floes(L, c, R) { c.z += 1.9; for (let r = 0; r < 4; r++) { const T = 4.2 + R() * 1.8, p = R(); for (const x of [-4.1, 4.1]) box(L, { x, y: c.y, z: c.z + 2.1, w: 5.4, d: 4.2, mat: 'move', mv: { ax: 'x', a: 2.3, T, p: p + (r & 1 ? 0.5 : 0) } }); c.z += 4.2 + 1.9; } },
  // балки-вертушки на широкій крижині
  spin(L, c, R) { const d = 25; box(L, { x: 0, y: c.y, z: c.z + d / 2, w: 14, d }); for (let i = 0; i < 3; i++) { const z = c.z + 4.6 + i * 7.9, x = (i & 1 ? 1 : -1) * (1 + R() * 1.4), w = (1.25 + R() * 0.5 + i * 0.12) * (R() < 0.5 ? -1 : 1); box(L, { x, y: c.y + 1.5, z, w: 0.9, d: 0.9, h: 1.5, mat: 'post' }); L.bars.push({ x, y: c.y + 0.62, z, len: 5.8, r: 0.26, w, p: R() * TAU, arms: 2 }); } c.z += d; },
  // підйом, яким котяться снігові кулі
  hill(L, c, R) { const d = 27, y1 = c.y + 6.5; ramp(L, 0, c.z, c.z + d, c.y, y1, 13); box(L, { x: 0, y: y1, z: c.z + d + 2.5, w: 13, d: 5 });
    [-4.3, 0, 4.3].forEach(x => { const T = 5.6 + R() * 1.6, p = R(); for (let k = 0; k < 2; k++) L.rolls.push({ x, z0: c.z - 1, z1: c.z + d + 1.5, rz0: c.z, rz1: c.z + d, y0: c.y, y1, r: 1.1 + R() * 0.15, T, p: p + k / 2 + (k ? (R() - 0.5) * 0.2 : 0) }); });
    c.z += d + 5; c.y = y1; },
  // вузький міст під маятниками
  pend(L, c, R) { const d = 26, T = 2.7 + R() * 0.5; box(L, { x: 0, y: c.y, z: c.z + d / 2, w: 5, d }); for (let i = 0; i < 4; i++) L.pends.push({ x: 0, y: c.y + 8.4, z: c.z + 4.4 + i * 5.8, L: 7.1, r: 1.05, amp: 0.95, T, p: i * 0.21 + R() * 0.08 }); c.z += d; },
  // пружні подушки під крижаною стіною
  wall(L, c, R) { const d = 11, y1 = c.y + 4.2; box(L, { x: 0, y: c.y, z: c.z + d / 2, w: 14, d }); for (const x of [-5.2, -2.6, 0, 2.6, 5.2]) L.pads.push({ x, y: c.y, z: c.z + d - 2.6, r: 0.95, v: 15.6 });
    L.bumps.push({ x: -2.6 + R() * 5.2, y: c.y, z: c.z + 3.2, r: 0.8, h: 1.3 }); c.z += d; c.y = y1; box(L, { x: 0, y: y1, z: c.z + 5, w: 14, d: 10, h: 5.4 }); c.z += 10; },
  // каруселі
  discs(L, c, R) { let x = 0; c.z += 1.3; for (let i = 0; i < 3; i++) { const r = 4.3, w = (0.65 + R() * 0.35) * (i & 1 ? -1 : 1); disc(L, { x, y: c.y, z: c.z + r, r, w: r * 2, d: r * 2, spin: w, mat: 'move' }); L.bumps.push({ x, y: c.y, z: c.z + r, r: 0.75, h: 1.3 }); c.z += r * 2 + 1.5; x = i === 0 ? (R() < 0.5 ? -2.4 : 2.4) : 0; } c.z += -0.2; },
  // поршні, що спихають у воду
  push(L, c, R) { const d = 27; box(L, { x: 0, y: c.y, z: c.z + d / 2, w: 9, d }); for (let i = 0; i < 5; i++) { const s = i & 1 ? 1 : -1; box(L, { x: s * 7.6, y: c.y + 1.7, z: c.z + 3.6 + i * 5, w: 6, d: 2.5, h: 1.6, mat: 'push', mv: { ax: 'x', a: -s * 6.2, T: 3.1 + R() * 0.9, p: R(), push: true } }); } c.z += d; },
};
const SEC_NAME = { floes: 'Качели', spin: 'Вертушки', hill: 'Горка с мячами', pend: 'Маятники', wall: 'Стена с батутами', discs: 'Карусели', push: 'Поршни' };

function race(seed, n) {
  const R = rng(seed), L = level('race'), c = { z: 0, y: 0 };
  const sw = clamp(12 + n * 0.16, 14, 26);
  box(L, { x: 0, y: 0, z: -7, w: sw, d: 18, mat: 'start' });   // старт: z −16 … 2
  c.z = 2; L.cps.push({ x: 0, y: 0, z: -5, w: 8 });
  const names = Object.keys(SECTIONS); for (let i = names.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [names[i], names[j]] = [names[j], names[i]]; }
  for (const nm of names.slice(0, 5)) {
    L.secs.push({ name: SEC_NAME[nm], z: c.z }); SECTIONS[nm](L, c, R);
    box(L, { x: 0, y: c.y, z: c.z + 3, w: 13, d: 6, mat: 'check' }); L.cps.push({ x: 0, y: c.y, z: c.z + 3, w: 9 }); c.z += 6;
  }
  // фінальний спуск на пузі до води і фінішна крижина
  const dy = c.y + 0, d = Math.max(18, dy * 3.2); L.secs.push({ name: 'Финишный спуск', z: c.z }); ramp(L, 0, c.z, c.z + d, c.y, 0, 12); c.z += d; c.y = 0;
  for (let i = 0; i < 3; i++) L.bumps.push({ x: (i - 1) * 3.1, y: dy * 0.45, z: c.z - d * 0.45 + (i & 1 ? 2 : 0), r: 0.7, h: 1.5 });
  box(L, { x: 0, y: 0, z: c.z + 8, w: 18, d: 16, mat: 'start' }); L.fin = c.z + 4; L.len = L.fin;
  L.spawn = i => ({ x: ((i % Math.floor(sw / 1.25)) + 0.5) * 1.25 - sw / 2 + 0.2, y: 0, z: -2 - (Math.floor(i / Math.floor(sw / 1.25)) % 11) * 1.25 });
  L.title = 'Полоса препятствий'; L.hint = 'Добеги до финиша первым. Упал в воду — вернёшься к последнему флажку'; L.time = 150;
  return L;
}
// льдины, що тонуть за розкладом (seed), → вибуває той, хто впав
function floeField(L, R, side, round, size, waves, hard) {
  const tiles = [], half = (side - 1) / 2;
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) { const gx = i - half, gz = j - half, q = round ? Math.hypot(gx, gz) : Math.max(Math.abs(gx), Math.abs(gz)); if (round && q > half + 0.35) continue; tiles.push(Object.assign(box(L, { x: gx * size, y: 0, z: gz * size, w: size - 0.14, d: size - 0.14, h: 1, mat: 'tile', tl: [] }), { q, gx, gz })); }
  let t = 5, ring = half + 1;
  for (let k = 0; k < waves; k++) {
    const warn = Math.max(0.85, 2.0 - k * 0.1), down = 2.5, calm = Math.max(0.35, 1.3 - k * 0.08), frac = Math.min(0.88, hard + k * 0.04), last = k === waves - 1;
    const shrink = k >= 5 && (k - 5) % 3 === 0 && ring > 1.6; if (shrink) ring -= 1;
    const live = tiles.filter(s => !s.dead); let safe = 0;
    for (const s of live) {
      const gone = last || (shrink && s.q > ring - 0.35);
      if (gone) { s.tl.push([t, t + warn + 0.4, 1e9]); s.dead = true; } else if (R() < frac) s.tl.push([t, t + warn, t + warn + down]); else safe++;
    }
    if (!last && safe < 2) { const a = live.filter(s => !s.dead); for (let i = 0; i < 2 && a.length; i++) { const s = a.splice((R() * a.length) | 0, 1)[0]; if (s.tl.length && s.tl[s.tl.length - 1][0] === t) s.tl.pop(); } }
    t += warn + down + calm;
  }
  L.endT = t; L.half = (half + 0.5) * size;
  L.spawn = (i, n) => { const a = tiles.filter(s => s.q > 1.2), s = a[(i * 7 + 3) % a.length], k = Math.floor(i / a.length); return { x: s.x + (k % 2 ? 0.8 : -0.8) * (n > a.length ? 1 : 0), y: 0, z: s.z + (Math.floor(k / 2) % 2 ? 0.8 : -0.8) * (n > a.length ? 1 : 0) }; };
  return tiles;
}
function floes(seed, n) {
  const R = rng(seed), L = level('floes'); floeField(L, R, clamp(Math.round(5.5 + Math.sqrt(n) * 0.6), 7, 11), false, 3.5, 20, 0.44);
  L.cps.push({ x: 0, y: 0, z: 0, w: 4 }); L.title = 'Шаткий пол'; L.hint = 'Покрасневшая плитка сейчас уйдёт под воду. Упал — выбыл'; L.time = L.endT; return L;
}
function final(seed) {
  const R = rng(seed), L = level('final'); const t = floeField(L, R, 7, true, 3.5, 18, 0.22);
  for (const s of t) if (s.q < 0.1) { s.tl = []; s.mat = 'start'; }   // серце крижини тримає вісь і тоне останнім
  const heart = t.find(s => s.q < 0.1); heart.tl.push([L.endT - 4, L.endT - 2, 1e9]);
  box(L, { x: 0, y: 1.6, z: 0, w: 1.1, d: 1.1, h: 1.6, mat: 'post', tl: [[L.endT - 4, L.endT - 2, 1e9]] });
  L.bars.push({ x: 0, y: 0.6, z: 0, len: L.half + 0.4, r: 0.27, w: 0.95 * (R() < 0.5 ? -1 : 1), acc: 0.016, p: R() * TAU, arms: 1, hold: 3.5 });
  L.bars.push({ x: 0, y: 0.6, z: 0, len: L.half + 0.4, r: 0.27, w: -0.7 * Math.sign(L.bars[0].w), acc: 0.012, p: R() * TAU, arms: 1, from: 28, hold: 1.5 });
  L.cps.push({ x: 0, y: 0, z: 0, w: 4 }); L.title = 'Последний остров'; L.hint = 'Прыгай через валики и не упади. Последний на ногах забирает приз'; L.time = L.endT; return L;
}
// майданчик, поки чекаємо старту: побігати й освоїти керування
function lobby() {
  const L = level('lobby'); box(L, { x: 0, y: 0, z: 0, w: 34, d: 34, mat: 'start' });
  disc(L, { x: -9, y: 0.5, z: 8, r: 4.2, w: 8.4, d: 8.4, h: 0.5, spin: 0.8, mat: 'move' }); L.pads.push({ x: 8, y: 0, z: 3, r: 1, v: 15.6 });
  box(L, { x: 8, y: 4, z: 9.5, w: 9, d: 8, h: 4 }); ramp(L, 8, -13, -3, 0, 2.6, 5); box(L, { x: 8, y: 2.6, z: -1.4, w: 5, d: 3.2, h: 2.6 });
  box(L, { x: -8, y: 1.5, z: -8, w: 0.9, d: 0.9, h: 1.5, mat: 'post' }); L.bars.push({ x: -8, y: 0.62, z: -8, len: 5.4, r: 0.26, w: 1.1, p: 0, arms: 2 });
  for (const [x, z] of [[0, 13], [2.5, 11], [-2.5, 11]]) L.bumps.push({ x, y: 0, z, r: 0.75, h: 1.3 });
  L.cps.push({ x: 0, y: 0, z: 0, w: 8 }); L.spawn = i => { const a = i * 2.4, r = 2 + (i % 9) * 0.6; return { x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r }; };
  L.title = 'Разминка'; L.hint = ''; L.time = 1e9; return L;
}
const build = (kind, seed, n) => kind === 'race' ? race(seed, n) : kind === 'floes' ? floes(seed, n) : kind === 'final' ? final(seed) : lobby();

// план гри за кількістю гравців: [рівень, скільки проходить далі]
function plan(n) {
  if (n <= 3) return [['race', 1]];
  if (n <= 9) return [['race', Math.max(2, Math.ceil(n * 0.6))], ['final', 1]];
  const a = Math.ceil(n * 0.55); return [['race', a], ['floes', Math.max(3, Math.min(14, Math.ceil(a * 0.45)))], ['final', 1]];
}

// ══ БОТИ (для перевірок і щоб показати гру без людей) ══
function support(L, x, z, y, t) {   // найвища опора під точкою не вище y + STEP
  let b = -1, by = -1e9; for (let i = 0; i < L.solids.length; i++) { const s = L.solids[i]; if (Math.abs(z - s.z) > s.rc + 7 || s.mat === 'push') continue; pose(s, t, _a); if (!_a.on) continue; const c = Math.cos(_a.yaw), n = Math.sin(_a.yaw), dx = x - _a.x, dz = z - _a.z, lx = dx * c - dz * n, lz = dx * n + dz * c; if (!inside(s, lx, lz, 0)) continue; const top = _a.y + topAt(s, lz); if (top <= y + STEP && top > y - 3 && top > by) { by = top; b = i; } } return b;
}
function tileSafe(s, t, react) { for (const q of s.tl || []) if (t > q[0] + react && t < q[2]) return false; return true; }   // бот, як і людина, бачить небезпеку лише коли крижина вже почервоніла
function bot(p, L, t, b, rnd) {
  const I = { mx: 0, mz: 0, jump: false, slide: false }; if (t < 0) return I;
  if (b.lane == null) { b.lane = (rnd() - 0.5) * 7; b.skill = 0.45 + rnd() * 0.55; b.lag = rnd() * 0.5; b.cp = 0; } if (t < b.lag) return I;
  const barJump = () => { for (const h of L.bars) { if (!barOn(h, t) || p.gr < 0) continue; const a = barAngle(h, t + 0.2), w = Math.sign(h.w); for (let k = 0; k < h.arms; k++) { const an = a + k * TAU / h.arms, ux = Math.sin(an), uz = Math.cos(an), dx = p.x - h.x, dz = p.z - h.z, m = dx * ux + dz * uz; if (m < 0 || m > h.len + 0.4) continue; const side = (dx * uz - dz * ux) * w, r = 0.75 + 0.35 * Math.min(2.5, Math.abs(h.w) * m * 0.25); if (side > -0.2 && side < r && rnd() < 0.2 + b.skill * 0.35) return true; } } return false; };
  if (L.kind === 'race') {
    if (p.cp !== b.cp) { b.cp = p.cp; b.lane = (rnd() - 0.5) * 7; }
    if (b.bz == null || p.z > b.bz + 1) { b.bz = p.z; b.bt = t; }   // давно не просуваємось — стрибаємо навмання
    const stuck = t - b.bt > 5;
    let tx = b.lane, tz = p.z + 4;
    const pad = L.pads.filter(q => q.z > p.z - 1.2 && q.z - p.z < 9 && Math.abs(q.y - p.y) < 1).sort((a, c) => Math.abs(a.x - p.x) - Math.abs(c.x - p.x))[0];
    if (pad) { tx = pad.x; if (Math.abs(p.z - pad.z) < 3) tz = pad.z + 0.4; }
    // куди ступати: найближча опора попереду (з запасом на її рух)
    let ahead = null, bd = 1e9; const cur = p.gr >= 0 ? L.solids[p.gr] : null;
    for (const s of L.solids) { if (s === cur || s.mat === 'push' || s.mat === 'post' || s.z - s.d / 2 < p.z - 1.5 || s.z - s.d / 2 > p.z + 7) continue; pose(s, t + 0.45, _b); if (_b.y > p.y + 1.6) continue; const d = Math.max(0, s.z - s.d / 2 - p.z) * 2 + Math.max(0, Math.abs(_b.x - p.x) - s.w / 2); if (d < bd) { bd = d; ahead = { x: _b.x, w: s.w, z: s.z, disc: s.k === 'disc' }; } }
    if (ahead && !pad) { const m = ahead.disc ? ahead.w * 0.22 : ahead.w / 2 - 0.9; tx = clamp(tx, ahead.x - m, ahead.x + m); }
    for (const q of L.bumps) if (q.z > p.z - 0.5 && q.z - p.z < 3.5 && Math.abs(q.x - p.x) < 1.3) tx = q.x + (p.x >= q.x ? 2 : -2);
    // снігова куля в нашому ряду — відходимо в проміжок між рядами
    for (const h of L.rolls) { if (Math.abs(h.x - p.x) > h.r + 0.75) continue; rollPos(h, t, _h); if (_h.z > p.z - 1 && _h.z - p.z < 5 + b.skill * 5) { const side = p.x >= h.x ? 1 : -1; tx = h.x + side * (Math.abs(h.x + side * 2.1) > 6 ? -2.1 : 2.1); tz = p.z + 1.5; } }
    if (cur && cur.w <= 9.1 && !ahead) tx = clamp(tx, cur.x - cur.w / 2 + 0.9, cur.x + cur.w / 2 - 0.9);
    const dx = tx - p.x, dz = Math.max(0.6, tz - p.z), l = Math.hypot(dx, dz) || 1; I.mx = dx / l; I.mz = dz / l;
    if (p.gr >= 0) {
      const here = support(L, p.x + I.mx * 0.95, p.z + I.mz * 0.95, p.y, t);
      if (here < 0 && !pad) { const far = [2.6, 3.6, 4.6].some(d => support(L, p.x + I.mx * d, p.z + I.mz * d, p.y, t + d / RUN) >= 0); if (far) I.jump = true; else { I.mx = clamp(dx, -1, 1); I.mz = -0.1; } }
      else if (barJump()) I.jump = true;
      // маятник / поршень: чекаємо, якщо він буде на шляху саме тоді, коли ми там пробігатимемо
      const wary = b.skill > 0.6 || Math.sin(t * 0.7 + b.lane * 9) > -0.4;
      for (const h of L.pends) if (h.z - p.z < 2.7 && h.z - p.z > 1.5) for (let q = 0.12; q < 0.62; q += 0.12) { pendPos(h, t + q, _h); if (Math.abs(_h.x - p.x) < 1.7 && wary) I.mx = I.mz = 0; }
      for (const s of L.solids) if (s.mat === 'push' && s.z - p.z > 1.7 && s.z - p.z < 2.8) for (let q = 0; q < 0.75; q += 0.12) if (pushWave((t + q) / s.mv.T + s.mv.p) > 0.1 && wary) I.mx = I.mz = 0;
      if (stuck && rnd() < 0.03) { I.jump = true; I.mx = (rnd() - 0.5) * 0.8; I.mz = 1; if (rnd() < 0.5) I.slide = true; b.bt = t - 3; }
      if (!pad && ahead == null && rnd() < 0.004) I.slide = true;
    }
    return I;
  }
  // виживання: тримаємось крижини, яка не тоне
  const cur = p.gr >= 0 ? L.solids[p.gr] : b.goal;
  if (b.next == null || t > b.next) {
    b.next = t + 0.22 + rnd() * (0.7 - b.skill * 0.45);
    let g = null, bs = 1e9; for (const s of L.solids) { if (s.mat === 'post' || !s.tl) continue; const d = Math.hypot(s.x - p.x, s.z - p.z); if (d > 12) continue; const ok = tileSafe(s, t, 0.25 + (1 - b.skill) * 0.9), c = d + (ok ? 0 : 30) + rnd() * 2 * (1.2 - b.skill); if (c < bs) { bs = c; g = s; } } b.goal = g; b.ox = (rnd() - 0.5) * 1.8; b.oz = (rnd() - 0.5) * 1.8;
  }
  if (b.goal) {
    const dx = b.goal.x + b.ox - p.x, dz = b.goal.z + b.oz - p.z, d = Math.hypot(dx, dz); if (d > 0.35) { I.mx = dx / d; I.mz = dz / d; }
    if (p.gr >= 0 && d > 1 && support(L, p.x + I.mx * 0.9, p.z + I.mz * 0.9, p.y, t + 0.1) < 0) I.jump = true;
  }
  if (barJump()) I.jump = true;
  return I;
}

const api = { TAU, RAD, HGT, RUN, SLIDE, WATER, ST, EV, SINK, clamp, wrap, rng, pose, sinkAt, barAngle, barOn, pendPos, rollPos, player, step, respawn, build, plan, bot, support, topAt };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RUN = api;
})(typeof window !== 'undefined' ? window : globalThis);
