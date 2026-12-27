// Egg Guys 2 — фізика яйця. Дві кулі на осі тіла; стоїть — рухається як персонаж, збите — котиться як тверде тіло.
import { DT, TAU, clamp, wrap, qAxis, qMul, qRot } from './num.js';
import { cellAt, dist, far, surfVel, groundAt } from './world.js';
export const ST = { RUN: 0, AIR: 1, DIVE: 2, BELLY: 3, TUMBLE: 4, GETUP: 5, STAGGER: 6, CLIMB: 7, SPAWN: 8, DONE: 9, OUT: 10 };
export const M = { H: 1.4, C: .66, R0: .45, O0: -.21, R1: .36, O1: .36, RUN: 7.5, ACC: 60, DEC: 54, AIR: 27, JUMP: 10.1, GUP: 27, GDN: 36, VMAX: 26, COY: .1, BUF: .12, DIVE: 11.5, DIVEUP: 3.8, DIVECD: .8, BELLY: 15, GETUP: .4, ROLLUP: .35, TMIN: .7, PCD: .9, STAG: .25, CLIMB: .35, CLH: 1.1 };
const N = new Float64Array(3), S = new Float64Array(3), A = new Float64Array(3), Q = new Float64Array(4), Q2 = new Float64Array(4), CON = { g: -1, t: -1, nx: 0, ny: 1, nz: 0, wall: 0, wx: 0, wz: 0, wi: -1 };
const upright = st => st <= 1 || st === 6 || st >= 8;
export function newEgg(i, seat) { return { i, id: seat.id, nick: seat.nick, bot: !!seat.bot, skill: seat.skill ?? .6, look: seat.look || 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, st: 1, stT: 0, gr: -1, gn: 1, gx: 0, gz: 0, gvx: 0, gvy: 0, gvz: 0, qx: 0, qy: 0, qz: 0, qw: 1, wx: 0, wy: 0, wz: 0, coy: 0, slip: 0, gw: 0, buf: 0, dcd: 0, pcd: 0, cut: 0, hurt: 0, trap: 0, cx: 0, cy: 0, cz: 0, chk: -1, prog: 0, best: 0, done: 0, out: 0, wait: 0, pb: 0, inp: { mx: 0, mz: 0, yaw: 0, b: 0 } }; }

export function setState(e, st) { e.st = st; e.stT = 0; }
// Перекинути: імпульс (vx,vy,vz) додається, яйце починає котитись
export function knock(e, vx, vy, vz, spin = 1) {
  if (e.st >= 8) return; if (upright(e.st)) { qAxis(Q, 0, 1, 0, e.yaw); e.qx = Q[0]; e.qy = Q[1]; e.qz = Q[2]; e.qw = Q[3]; }
  e.vx = vx; e.vy = vy; e.vz = vz; const h = Math.hypot(vx, vz); e.wx = vz * 1.1 * spin; e.wz = -vx * 1.1 * spin; e.wy = ((e.i * 7 % 5) - 2) * .8; if (h < .5) e.wx += 3; setState(e, ST.TUMBLE); e.gr = -1; e.coy = 0;
}
function gravity(e, k = 1) { e.vy -= (e.vy > 0 ? (e.cut ? M.GUP * 1.9 : M.GUP) : M.GDN) * k * DT; if (e.vy < -M.VMAX) e.vy = -M.VMAX; }
function tiltQ(e, pitch) { qAxis(Q, 0, 1, 0, e.yaw); qAxis(Q2, 1, 0, 0, -pitch); qMul(Q, Q, Q2); e.qx = Q[0]; e.qy = Q[1]; e.qz = Q[2]; e.qw = Q[3]; }
function steer(e, wx, wz, wl, k) {                                   // керування: швидкість відносно опори тягнеться до бажаної
  const slip = e.gr >= 0 ? e.slip : 0; let ux = e.vx - e.gvx, uz = e.vz - e.gvz, sp = M.RUN; if (e.gr >= 0) { const up = -(wx * e.gx + wz * e.gz); if (up > 0) sp *= 1 - .42 * up; }
  let tx = wx * sp, tz = wz * sp, a = e.gr >= 0 ? (wl > .05 ? M.ACC : M.DEC) : M.AIR; a *= k * (1 - .88 * slip);
  if (e.gr < 0) { if (wl < .05) { a = 5 * k; tx = tz = 0; } else { const v = Math.hypot(ux, uz); if (v > sp) { const d = (ux * wx + uz * wz) / (v * wl); if (d > .2) { tx = wx / wl * v * .985; tz = wz / wl * v * .985; a *= .55; } } } }
  const dx = tx - ux, dz = tz - uz, d = Math.hypot(dx, dz), m = a * DT; if (d <= m) { ux = tx; uz = tz; } else { ux += dx / d * m; uz += dz / d * m; } e.vx = ux + e.gvx; e.vz = uz + e.gvz;
}
function face(e, wx, wz, wl, rate) { if (wl > .05) e.yaw = wrap(e.yaw + clamp(wrap(Math.atan2(-wx, -wz) - e.yaw), -rate * DT, rate * DT)); }

export function stepEgg(G, e) {
  const W = G.W, I = e.inp, st = e.st; if (st >= 9) return; e.stT += DT; if (e.dcd > 0) e.dcd -= DT; if (e.pcd > 0) e.pcd -= DT; if (e.hurt > 0) e.hurt -= DT;
  if (st === ST.SPAWN) return;
  const c = Math.cos(I.yaw), s = Math.sin(I.yaw), free = G.phase === 'run' || G.phase === 'over'; let wx = I.mx * c - I.mz * s, wz = -I.mx * s - I.mz * c, wl = Math.hypot(wx, wz); if (wl > 1) { wx /= wl; wz /= wl; wl = 1; } if (!free || e.trap) wx = wz = wl = 0;
  const hit = I.b & ~e.pb; e.pb = I.b; if (free && hit & 1) e.buf = M.BUF; else if (e.buf > 0) e.buf -= DT; if (e.coy > 0 && e.gr < 0) e.coy -= DT; // стрибок завжди однаковий: короткий дотик не вкорочує його
  switch (st) {
    case ST.RUN: case ST.AIR: case ST.STAGGER: {
      const k = st === ST.STAGGER ? .35 : 1; steer(e, wx, wz, wl, k); face(e, wx, wz, wl, (e.gr >= 0 ? 15 : 9) * k); if (e.gr >= 0) e.yaw += e.gw * DT;
      if (st === ST.STAGGER && e.stT > M.STAG) setState(e, e.gr >= 0 ? ST.RUN : ST.AIR);
      if (e.buf > 0 && e.coy > 0 && e.st !== ST.STAGGER) { e.vy = Math.max(0, e.gvy) + M.JUMP; e.buf = e.coy = 0; e.gr = -1; e.cut = 0; e.jmp = 1; setState(e, ST.AIR); G.ev('jump', e.i, -1, e.x, e.y, e.z, 1); }
      else if (free && hit & 2 && e.dcd <= 0 && !e.trap) { const f = wl > .05 ? Math.atan2(-wx, -wz) : e.yaw, ux = -Math.sin(f), uz = -Math.cos(f), al = Math.max(0, (e.vx - e.gvx) * ux + (e.vz - e.gvz) * uz); e.yaw = f; const v = Math.max(M.DIVE, Math.min(al + 3, 15)); e.vx = e.gvx + ux * v; e.vz = e.gvz + uz * v; e.vy = Math.max(e.vy * .4, 0) + M.DIVEUP; e.dcd = M.DIVECD; e.gr = -1; e.coy = 0; e.cut = 0; setState(e, ST.DIVE); G.ev('dive', e.i, -1, e.x, e.y, e.z, 1); }
      if (e.gr < 0) gravity(e); break;
    }
    case ST.DIVE: tiltQ(e, Math.min(1.42, e.stT * 11)); steer(e, wx * .5, wz * .5, 0, .2); gravity(e); if (e.gr >= 0) { setState(e, ST.BELLY); G.ev('belly', e.i, -1, e.x, e.y, e.z, 1); } break;
    case ST.BELLY: {
      tiltQ(e, 1.42); let ux = e.vx - e.gvx, uz = e.vz - e.gvz; const v = Math.hypot(ux, uz), f = e.gr >= 0 ? M.BELLY * (1 - .85 * e.slip) * DT : 0, m = v > f ? (v - f) / v : 0; ux *= m; uz *= m; if (e.gr >= 0) { ux += e.gx * 16 * DT; uz += e.gz * 16 * DT; } e.vx = ux + e.gvx; e.vz = uz + e.gvz; gravity(e, e.gr >= 0 ? 0 : 1);
      if (e.gr >= 0 && (v < 3 || e.stT > .5 && Math.hypot(e.gx, e.gz) < .3) || e.stT > 1.6) setState(e, ST.GETUP); break;
    }
    case ST.GETUP: {
      const T = e.roll ? M.ROLLUP : M.GETUP, k = clamp(e.stT / T, 0, 1); steer(e, wx * .25, wz * .25, wl, .6); gravity(e, e.gr >= 0 ? 0 : 1); qAxis(Q, 0, 1, 0, e.yaw); let d = Q[0] * e.qx + Q[1] * e.qy + Q[2] * e.qz + Q[3] * e.qw, f = Math.min(1, DT / Math.max(DT, T - e.stT + DT) * 1.6); if (d < 0) f = -f;
      const a = Math.abs(f); e.qx = e.qx * (1 - a) + Q[0] * f; e.qy = e.qy * (1 - a) + Q[1] * f; e.qz = e.qz * (1 - a) + Q[2] * f; e.qw = e.qw * (1 - a) + Q[3] * f; const l = Math.hypot(e.qx, e.qy, e.qz, e.qw) || 1; e.qx /= l; e.qy /= l; e.qz /= l; e.qw /= l;
      if (k >= 1) { e.roll = 0; setState(e, e.gr >= 0 ? ST.RUN : ST.AIR); G.ev('getup', e.i, -1, e.x, e.y, e.z, 1); } break;
    }
    case ST.TUMBLE: {
      gravity(e, .9); const v = Math.hypot(e.vx - e.gvx, e.vz - e.gvz); if (e.gr >= 0) { const f = v > .01 ? Math.max(0, v - 3.2 * DT) / v : 0; e.vx = e.gvx + (e.vx - e.gvx) * f; e.vz = e.gvz + (e.vz - e.gvz) * f; } const w = 1 - 1.3 * DT; e.wx *= w; e.wy *= w; e.wz *= w;
      Q[0] = e.wx * DT / 2; Q[1] = e.wy * DT / 2; Q[2] = e.wz * DT / 2; Q[3] = 1; Q2[0] = e.qx; Q2[1] = e.qy; Q2[2] = e.qz; Q2[3] = e.qw; qMul(Q, Q, Q2); const l = Math.hypot(Q[0], Q[1], Q[2], Q[3]); e.qx = Q[0] / l; e.qy = Q[1] / l; e.qz = Q[2] / l; e.qw = Q[3] / l;
      if (e.gr >= 0 && (e.stT > M.TMIN && v < 3.4 || e.stT > 2.2)) { qRot(A, [e.qx, e.qy, e.qz, e.qw], 0, 0, -1); if (v > 1) e.yaw = Math.atan2(-(e.vx - e.gvx), -(e.vz - e.gvz)); else if (Math.hypot(A[0], A[2]) > .2) e.yaw = Math.atan2(-A[0], -A[2]); e.roll = 1; setState(e, ST.GETUP); } break;
    }
    case ST.CLIMB: { const k = Math.min(1, e.stT / M.CLIMB), up = Math.min(1, k * 1.5), fw = Math.max(0, (k - .45) / .55); e.y = e.cy0 + (e.cy - e.cy0) * up * (2 - up); e.x = e.cx0 + (e.cx - e.cx0) * fw; e.z = e.cz0 + (e.cz - e.cz0) * fw; e.vx = e.vz = e.vy = 0; if (k >= 1) { e.vx = -Math.sin(e.yaw) * 3; e.vz = -Math.cos(e.yaw) * 3; setState(e, ST.AIR); e.coy = M.COY; } return; }
  }
  const steps = Math.hypot(e.vx, e.vy, e.vz) > 14 ? 2 : 1, was = e.gr, vy0 = e.vy; if (e.gr >= 0 && e.st !== ST.TUMBLE) e.vy = e.gvy - (e.gx * (e.vx - e.gvx) + e.gz * (e.vz - e.gvz)) / e.gn;
  CON.g = CON.t = -1; CON.wall = 0; for (let k = 0; k < steps; k++) { e.x += e.vx * DT / steps; e.y += e.vy * DT / steps; e.z += e.vz * DT / steps; collide(G, e); }
  if (CON.g < 0 && CON.t < 0 && was >= 0 && e.gr >= 0 && e.st !== ST.TUMBLE) snap(G, e);
  if (CON.g < 0 && CON.t >= 0 && !e.trap) doom(G, e, CON.t);
  if (CON.g >= 0) {
    const p = W.pieces[CON.g]; surfVel(W, CON.g, e.x, e.y, e.z, S); let gx = S[0], gy = S[1], gz = S[2]; if (p.belt) { gx += p.belt[0]; gz += p.belt[2]; }
    if (e.st !== ST.TUMBLE && was >= 0) { e.vx += gx - e.gvx; e.vz += gz - e.gvz; } e.gvx = gx; e.gvy = gy; e.gvz = gz; e.gw = p.mv && p.mv.t === 'spin' && p.mv.ax[1] > .9 ? p.mv.w : 0; e.slip = p.slip; e.gn = CON.ny; e.gx = CON.nx; e.gz = CON.nz; e.gr = CON.g; e.coy = M.COY; e.jmp = e.trap = 0;
    if (was < 0 && upright(e.st)) { if (vy0 < -4) G.ev('land', e.i, -1, e.x, e.y, e.z, -vy0); if (e.st === ST.AIR) setState(e, ST.RUN); }
  } else { if (e.gr >= 0) { e.gr = -1; if (e.st === ST.RUN) setState(e, ST.AIR); } e.gvx *= .97; e.gvz *= .97; e.gvy = 0; e.gx = e.gz = 0; e.gn = 1; e.slip = 0; e.gw = 0; if (CON.wall && e.st === ST.AIR && wl > .3 && !e.trap) climb(G, e, wx / wl, wz / wl); }
  // затиснуло в щілині (ні опори, ні руху третину секунди) — яйце саме вистрибує туди, куди тягне гравець
  if (e.gr >= 0 || e.st === ST.CLIMB || !free || !(Math.abs(e.x - e.ax) + Math.abs(e.y - e.ay) + Math.abs(e.z - e.az) < .15)) { e.ax = e.x; e.ay = e.y; e.az = e.z; e.wed = 0; }
  else if (++e.wed > 20) { e.wed = 0; const f = wl > .05 ? Math.atan2(-wx, -wz) : e.yaw; e.vx = -Math.sin(f) * 2.5; e.vz = -Math.cos(f) * 2.5; e.vy = M.JUMP * .9; e.yaw = f; setState(e, ST.AIR); G.ev('jump', e.i, -1, e.x, e.y, e.z, 1); }
}
// стало на несправжню плитку: вона зникає, а яйце вже падає — без кроку вбік, стрибка й нирка до самого відродження
function doom(G, e, i) {
  e.trap = 1; e.buf = e.coy = 0; e.vx *= .3; e.vz *= .3; e.vy = Math.min(e.vy, -2.5); e.gr = -1; if (e.st === ST.RUN || e.st === ST.STAGGER) setState(e, ST.AIR); if (G.W.trap) G.W.trap(i, e);
}
function axis(e) { if (upright(e.st)) { A[0] = 0; A[1] = 1; A[2] = 0; } else { Q[0] = e.qx; Q[1] = e.qy; Q[2] = e.qz; Q[3] = e.qw; qRot(A, Q, 0, 1, 0); } }
function collide(G, e) {
  const W = G.W, L = cellAt(W, e.x, e.z), tum = e.st === ST.TUMBLE; if (!L.length) return; axis(e); const ax = A[0], ay = A[1], az = A[2];
  for (let it = 0; it < 3; it++) {
    let any = false;
    for (let q = 0; q < L.length; q++) {
      const i = L[q]; if (W.off[i] || far(W, i, e.x, e.y + M.C, e.z, .75)) continue; const p = W.pieces[i]; if (p.trap && e.trap) continue;
      for (let k = 0; k < 2; k++) {
        const o = k ? M.O1 : M.O0, r = k ? M.R1 : M.R0, sx = e.x + ax * o, sy = e.y + M.C + ay * o, sz = e.z + az * o, d = dist(W, i, sx, sy, sz, N) - r; if (d >= 0) continue; if (p.trap && N[1] > .72) { CON.t = i; continue; } any = true; const nx = N[0], ny = N[1], nz = N[2];
        const walk = ny > (e.trap ? .9999 : .72); if (walk && !tum) e.y -= d / ny; else { e.x -= nx * d; e.y -= ny * d; e.z -= nz * d; }
        const px = sx - nx * r, py = sy - ny * r, pz = sz - nz * r; surfVel(W, i, px, py, pz, S); if (p.belt) { S[0] += p.belt[0]; S[2] += p.belt[2]; }
        const pn = S[0] * nx + S[1] * ny + S[2] * nz, rel = e.vx * nx + e.vy * ny + e.vz * nz - pn;
        if (walk && (!tum || CON.g < 0)) { CON.g = i; CON.nx = nx; CON.ny = ny; CON.nz = nz; if (W.touch) W.touch(i, e); } else if (Math.abs(ny) < .5) { CON.wall = 1; CON.wx = nx; CON.wz = nz; CON.wi = i; }
        if (p.pad && walk && e.vy < 6) { e.vx = p.pad[0] || e.vx; e.vy = p.pad[1]; e.vz = p.pad[2] || e.vz; e.gr = CON.g = -1; e.coy = 0; e.cut = 0; e.jmp = 0; if (e.st !== ST.TUMBLE) setState(e, ST.AIR); G.ev('pad', e.i, i, px, py, pz, p.pad[1]); return; }
        if (p.door && rel < -3.2 && !walk) { const s = W.st[p.st]; if (!s.k) { s.k = G.tick; s.x = -nx * 5; s.z = -nz * 5; W.off[i] = 1; e.vx *= .72; e.vz *= .72; G.ev('door', e.i, i, px, py, pz, -rel); continue; } }
        if (p.hit && e.hurt <= 0 && (pn > 1.6 || rel < -7.6 && !walk)) {
          const f = Math.max(pn, 0), hard = p.hit === 2 && (f > 2.4 || rel < -7.6); e.hurt = .45; G.ev('bonk', e.i, i, px, py, pz, Math.max(f, -rel), nx, ny, nz);
          if (hard) { const v = clamp(f * 1.25 + 3, 6, 15); knock(e, e.vx * .25 + nx * v, Math.max(ny * v, 0) + 6.4, e.vz * .25 + nz * v); return; } e.vx += nx * (f + 3); e.vz += nz * (f + 3); if (upright(e.st)) setState(e, ST.STAGGER); continue;
        }
        if (p.kick && rel < 0 && !walk) { const b = p.kick + Math.max(0, pn); e.vx += nx * (b - rel - pn); e.vz += nz * (b - rel - pn); e.vy = Math.max(e.vy, 3.2); G.ev('kick', e.i, i, px, py, pz, b, nx, ny, nz); if (upright(e.st)) { setState(e, ST.STAGGER); e.gr = -1; } continue; }
        if (rel >= 0) continue;
        if (!tum) { if (walk && e.st !== ST.DIVE) { e.vy = S[1]; } else { e.vx -= nx * rel; e.vy -= ny * rel; e.vz -= nz * rel; if (e.st === ST.DIVE && !walk && Math.abs(ny) < .5 && rel < -7) { G.ev('bonk', e.i, i, px, py, pz, -rel, nx, ny, nz); knock(e, e.vx * .4 + nx * 4, 3.5, e.vz * .4 + nz * 4, .6); return; } } continue; }
        const rx = px - e.x, ry = py - e.y - M.C, rz = pz - e.z; let cx = e.vx + e.wy * rz - e.wz * ry - S[0], cy = e.vy + e.wz * rx - e.wx * rz - S[1], cz = e.vz + e.wx * ry - e.wy * rx - S[2]; const vn = cx * nx + cy * ny + cz * nz; if (vn >= 0) continue;
        const II = 8, ox = ry * nz - rz * ny, oy = rz * nx - rx * nz, oz = rx * ny - ry * nx, j = -(1 + (vn < -1.6 ? .35 : 0)) * vn / (1 + II * (ox * ox + oy * oy + oz * oz)); let fx = nx * j, fy = ny * j, fz = nz * j;
        cx -= nx * vn; cy -= ny * vn; cz -= nz * vn; const vt = Math.hypot(cx, cy, cz); if (vt > 1e-4) { const tx = cx / vt, ty = cy / vt, tz = cz / vt, ux = ry * tz - rz * ty, uy = rz * tx - rx * tz, uz = rx * ty - ry * tx, f = Math.min(.45 * j + .02, vt / (1 + II * (ux * ux + uy * uy + uz * uz))); fx -= tx * f; fy -= ty * f; fz -= tz * f; }
        e.vx += fx; e.vy += fy; e.vz += fz; e.wx += II * (ry * fz - rz * fy); e.wy += II * (rz * fx - rx * fz); e.wz += II * (rx * fy - ry * fx); if (vn < -5) G.ev('bump', e.i, i, px, py, pz, -vn);
      }
    }
    if (!any) break;
  }
}
function snap(G, e) {                                                // біг униз схилом: притиснути до опори, якщо вона поруч
  const W = G.W, L = cellAt(W, e.x, e.z); axis(e); let b = .26, k = -1, nx = 0, ny = 1, nz = 0; const x = e.x + A[0] * M.O0, y = e.y + M.C + A[1] * M.O0, z = e.z + A[2] * M.O0;
  for (let q = 0; q < L.length; q++) { const i = L[q]; if (W.off[i] || far(W, i, x, y, z, .75)) continue; const d = dist(W, i, x, y, z, N) - M.R0; if (N[1] > .72 && d / N[1] < b) { b = d / N[1]; k = i; nx = N[0]; ny = N[1]; nz = N[2]; } }
  if (k >= 0 && W.pieces[k].trap) CON.t = k; else if (k >= 0) { e.y -= b; CON.g = k; CON.nx = nx; CON.ny = ny; CON.nz = nz; if (W.touch) W.touch(k, e); }
}
function climb(G, e, wx, wz) {                                       // уперся в край плити — підтягнувся
  if (CON.wx * wx + CON.wz * wz > -.55 || e.vy > 5 || G.W.pieces[CON.wi].hit || G.W.pieces[CON.wi].kick) return; const x = e.x - CON.wx * .72, z = e.z - CON.wz * .72, g = groundAt(G.W, x, e.y + M.CLH + .5, z, 1.5); if (!g || g.ny < .8 || g.y > e.y + M.CLH || g.y < e.y + .12) return; const y = g.y, pc = G.W.pieces[g.piece]; if (pc.hit || pc.kick || pc.mv && pc.mv.t !== 'tilt' && pc.mv.t !== 'tile') return; if (groundAt(G.W, x, y + 1.7, z, 1.2)) return;
  e.cx0 = e.x; e.cy0 = e.y; e.cz0 = e.z; e.cx = x; e.cy = y + .01; e.cz = z; e.yaw = Math.atan2(CON.wx, CON.wz); setState(e, ST.CLIMB); G.ev('climb', e.i, -1, e.x, e.y, e.z, 1);
}
