// Egg Guys 2 — боти: ідуть віссю траси, дивляться на пів секунди вперед, чекають, стрибають. Дають лише те саме, що й гравець, — кнопки.
import { hash, clamp, wrap, TAU } from './num.js';
import { groundAt, along, danger, sweep, surfVel } from './world.js';
const O = {}, V = new Float64Array(3);
export function think(G, e) {
  const I = e.inp, W = G.W, T = G.tick; if ((T + e.i * 3) % 5) { I.b &= ~2; if (I.b & 1 && e.vy < 1) I.b = 0; return; }
  if (W.tiles.length) return hop(G, e); if (W.segs.length) return arena(G, e); if (W.drum) return drum(G, e); if (W.walls.length) return walls(G, e); if (W.maze && maze(G, e)) return;
  const r = (k, a) => hash(G.seed + e.i * 131, k, a), sk = e.skill, per = Math.floor((T + e.i * 17) / 95), look = 3.4 + sk * 1.6; let b = 0;
  along(W, Math.min(W.len, e.prog + look), O); const lane = (r(1, per) * 2 - 1) * Math.max(0, O.w - 1) * (.55 + .4 * r(2, 0)); let tx = O.x - O.dz * lane, tz = O.z + O.dx * lane;
  if (e.goal) { tx = e.goal[0]; tz = e.goal[1]; }
  // Ряд дверей: обирає прохід навмання, об глухий іде пробувати інший; уважні біжать у вже вибитий
  let door = false; if (W.rows) for (const R of W.rows) { const f = (R.p[0] - e.x) * R.d[0] + (R.p[2] - e.z) * R.d[2]; if (f < (R.id ? 1 : -.4) || f > 9 || Math.abs(e.y - R.p[1]) > 2.5) continue;
    if (R.id) { if (e.lane !== R.id) { e.lane = R.id; let m = 1e9; R.at.forEach((a, i) => { const d = Math.hypot(a.p[0] - e.x, a.p[2] - e.z) + r(20 + i, 0) * 7; if (d < m) { m = d; e.lp = i; } }); } tx = R.at[e.lp].p[0]; tz = R.at[e.lp].p[2]; break; } door = true;
    if (e.row !== R) { e.row = R; e.pick = Math.floor(r(9, 0) * R.at.length); e.tried = 0; } if (e.stuck > 4 && f < 2.2) { e.tried |= 1 << e.pick; e.stuck = 0; let k = 1 + Math.floor(r(10, T >> 4) * (R.at.length - 1)); for (let i = 0; i < R.at.length; i++, k++) if (!(e.tried >> (e.pick + k) % R.at.length & 1)) break; e.pick = (e.pick + k) % R.at.length; e.back = T + 24; }
    if (r(11, per) < .35 + sk * .6) { let m = 1e9; R.at.forEach((a, i) => { if (a.st >= 0 && W.st[a.st].k > 0) { const d = Math.hypot(a.p[0] - e.x, a.p[2] - e.z) + r(12 + i, 0) * 2; if (d < m) { m = d; e.pick = i; } } }); }
    const a = R.at[e.pick].p, sx = -R.d[2], sz = R.d[0], off = (a[0] - e.x) * sx + (a[2] - e.z) * sz, k = f < 2.6 && Math.abs(off) > .75 ? -1.5 : 2.4; tx = a[0] + R.d[0] * (T < (e.back || 0) ? -3 : k); tz = a[2] + R.d[2] * (T < (e.back || 0) ? -3 : k); break; }
  if (W.goal && e.prog > W.len - 7) { const g = W.goal.p.n * 12, gy = W.X[g + 1] - e.y; tx = W.X[g] + (r(13, 0) - .5); tz = W.X[g + 2] + (r(14, 0) - .5); if (Math.hypot(tx - e.x, tz - e.z) < 2.4 && gy > 1.2 && gy < 3.1 && r(15, T >> 4) < .3 + .5 * sk) b |= 1; }
  let dx = tx - e.x, dz = tz - e.z, l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; let go = .84 + .16 * sk;
  if (e.gr >= 0) {
    const v = 7 * go, hz = [.18, .36, .54]; let bad = 0; for (const t of hz) if (danger(W, e.x + dx * v * t, e.y + .7, e.z + dz * v * t, .62, W.t + t)) { bad = t; break; }
    if (bad && r(3, T >> 5) < .45 + sk * .55) { let stay = false; for (const t of hz) if (danger(W, e.x, e.y + .7, e.z, .6, W.t + t)) stay = true; if (!stay && r(4, per) < .75) go = 0; else { let ok = false; for (const s of [1, -1]) { const a = s * 1.15, x = dx * Math.cos(a) - dz * Math.sin(a), z = dx * Math.sin(a) + dz * Math.cos(a), g = groundAt(W, e.x + x * 1.8, e.y + 1, e.z + z * 1.8, 2.4); if (g && !danger(W, e.x + x * 2, e.y + .7, e.z + z * 2, .6, W.t + .3)) { dx = x; dz = z; ok = true; break; } } if (!ok || r(5, T >> 4) < .5) b |= 1; } }
    if (go > 0) { const a = groundAt(W, e.x + dx * 1.05, e.y + 1.1, e.z + dz * 1.05, 2.6), c = sweep(W, e.x, e.y + .75, e.z, dx, 0, dz, 1.3, .3) < .9; if (!a || c && !door && !(b & 1)) b |= 1; if (c && !door && e.stuck > 5) { const a2 = (r(6, T >> 5) < .5 ? 1 : -1) * 1.5, x = dx; dx = dx * Math.cos(a2) - dz * Math.sin(a2); dz = x * Math.sin(a2) + dz * Math.cos(a2); } }
  } else if (e.st === 1) { if (I.b & 1 && e.vy > 0) b |= 1; if (e.vy < -3 && e.dcd <= 0 && !groundAt(W, e.x + e.vx * .2, e.y + .6, e.z + e.vz * .2, 4) && r(7, per) < .3 + sk * .7) b |= 2; }
  const mv = Math.hypot(e.x - (e.lx || 0), e.z - (e.lz || 0)); e.stuck = mv < .22 && go > 0 ? (e.stuck || 0) + 1 : Math.max(0, (e.stuck || 0) - 2); e.lx = e.x; e.lz = e.z;
  if (e.st < 2 && e.pcd <= 0 && r(8, T >> 6) < .06) b |= 4; I.yaw = 0; I.mx = dx * go; I.mz = -dz * go; I.b = b;
}
// Поле плиток: іти на цілу сусідню, де довкола більше цілих; уміліші бачать далі й менше товчуться
function hop(G, e) {
  const I = e.inp, W = G.W, T = G.tick, r = (k, a) => hash(G.seed + e.i * 131, k, a), sk = e.skill, ok = t => !W.st[t.st].k; let b = 0;
  const near = (y0, y1, live) => { let m = 1e9, c = null; for (const t of W.tiles) { if (t.p[1] > y1 || t.p[1] < y0 || live && !ok(t)) continue; const d = (t.p[0] - e.x) ** 2 + (t.p[2] - e.z) ** 2; if (d < m) { m = d; c = t; } } return c; };
  if (e.gr < 0) { if (e.st !== 1) return; const t = e.vy < 0 && (!e.tg || !ok(e.tg) || e.tg.p[1] > e.y + .3) ? near(e.y - 8, e.y + .2, true) : e.tg; if (t) { e.tg = t; const dx = t.p[0] - e.x, dz = t.p[2] - e.z, l = Math.hypot(dx, dz) || 1, k = Math.min(1, l / 1.2); I.yaw = 0; I.mx = dx / l * k; I.mz = -dz / l * k; } I.b = I.b & 1 && e.vy > 0 ? 1 : 0; return; }
  const cur = near(e.y - 1, e.y + 1, false), at = e.tg && Math.hypot(e.tg.p[0] - e.x, e.tg.p[2] - e.z) < .75; if (!cur) return;
  const kc = W.st[cur.st].k; if (at && (!kc || (T - kc) / 60 < .12 + .26 * sk)) { I.mx = I.mz = 0; I.b = 0; return; }      // постояти, доки плитка ще тримає
  if (!e.tg || at || !ok(e.tg) || Math.abs(e.tg.p[1] - e.y) > 1 || r(3, T >> 5) < .04) {
    let best = null, bs = -1e9; for (const t of cur.nb) { if (!ok(t)) continue; let f = 0; for (const n of t.nb) if (ok(n)) f++; const dx = t.p[0] - e.x, dz = t.p[2] - e.z, l = Math.hypot(dx, dz) || 1; let s = (f <= 1 ? -3 : f >= 5 ? 2 : f * .5) * (.3 + sk) + r(4 + t.q * 7 + t.r, T >> 4) * (3.2 - 2 * sk) + (dx * e.vx + dz * e.vz) / l * .14; for (const o of G.eggs) if (o !== e && o.st < 8 && Math.abs(o.y - e.y) < 1.5 && Math.hypot(o.x - t.p[0], o.z - t.p[2]) < 1.8) s -= .9; if (s > bs) { bs = s; best = t; } }
    if (!best) { let m = 1e9; for (const t of W.tiles) if (ok(t) && Math.abs(t.p[1] - e.y) < 1) { const d = Math.hypot(t.p[0] - e.x, t.p[2] - e.z); if (d > 1 && d < m) { m = d; best = t; } } if (best && m < 7.5) b |= 1; }
    e.tg = best;
  }
  if (e.tg) { const dx = e.tg.p[0] - e.x, dz = e.tg.p[2] - e.z, l = Math.hypot(dx, dz) || 1; I.mx = dx / l; I.mz = -dz / l; if (!groundAt(W, e.x + dx / l * .9, e.y + 1, e.z + dz / l * .9, 2)) b |= 1; } else { I.mx = I.mz = 0; if (e.gr >= 0) b |= 1; }
  if (e.pcd <= 0 && r(8, T >> 6) < .08) b |= 4; I.yaw = 0; I.b = b;
}
// Арена: тримати свій радіус на цілому секторі, з того, що тремтить, іти кільцем на сусідній; стрибати перед нижньою балкою (не завжди вчасно)
function arena(G, e) {
  const I = e.inp, W = G.W, T = G.tick, S = W.segs, r = (k, a) => hash(G.seed + e.i * 131, k, a), sk = e.skill, A = Math.atan2(-e.x, -e.z), R = Math.hypot(e.x, e.z) || 1, ok = p => !W.st[p.st].k, per = Math.floor((T + e.i * 17) / 120); let b = 0, best = null, m = 1e9;
  for (const p of S) if (ok(p)) { const d = Math.max(0, Math.abs(wrap(p.a0 - A)) - p.half * .55); if (d < m - 1e-6) { m = d; best = p; } }
  const cur = S.find(p => Math.abs(wrap(p.a0 - A)) <= p.half + .02), k = cur ? W.st[cur.st].k : 1, late = cur && k && (T - k) / 60 < .25 + .6 * (1 - sk); let ta = 0, go = .25;
  if (best && (!cur || k) && !late) { ta = wrap(best.a0 - A); go = 1; } else if (cur) { ta = wrap(cur.a0 + (r(1, per) - .5) * cur.half * 1.3 - A) * .8; if (Math.abs(ta) * R < .6) ta = 0; }
  const R0 = S[0].R0, R1 = S[0].R1, tr = R0 + (R1 - R0) * (.34 + .36 * r(2, per)), rad = clamp((tr - R) / 2, -1, 1) * (go === 1 ? .4 : .5), tn = clamp(ta * R / 1.6, -1, 1) * go, s = Math.sin(A), c = Math.cos(A);
  let dx = -c * tn - s * rad, dz = s * tn - c * rad;
  if (e.gr >= 0) { const v = 4; let hit = 0; for (const t of [.1, .17, .24]) if (danger(W, e.x + dx * v * t, e.y + .55, e.z + dz * v * t, .42, W.t + t)) { hit = 1; break; } if (hit && r(3, T >> 5) > .008 + .05 * (1 - sk)) b |= 1; if (!groundAt(W, e.x + dx * 1.1, e.y + 1, e.z + dz * 1.1, 2)) { if (go === 1) b |= 1; else dx = dz = 0; } } else if (e.st === 1 && I.b & 1 && e.vy > 0 && (r(5, T >> 6) < .3 || !danger(W, e.x, e.y + 1.9, e.z, .7, W.t + .22))) b |= 1;
  if (e.pcd <= 0 && r(8, T >> 6) < .03) b |= 4; I.yaw = 0; I.mx = dx; I.mz = -dz; I.b = b;
}
// Барабани: бігти проти обертання, діру чи стінку попереду обходити вбік або перестрибувати
function drum(G, e) {
  const I = e.inp, W = G.W, T = G.tick, r = (k, a) => hash(G.seed + e.i * 131, k, a), sk = e.skill; let b = 0, dx = 0, dz = 0; const vs = e.gr >= 0 ? e.gvz : (e.lv || 0); if (e.gr >= 0) e.lv = vs;
  const up = vs > 0 ? -1 : 1, sp = Math.abs(vs), tz = up * (1.4 * r(1, 0) - 1); dz = clamp((tz - e.z) / 1.2, -1, 1) - vs / 7.5; const X = W.pieces.reduce ? W.half || (W.half = Math.max(...W.spawn.map(s => s.w / 2 + 1))) : 14;
  const free = (x, f) => { if (Math.abs(x) > X - .6) return false; const z = clamp(e.z + up * f, -7.6, 7.6), y = Math.sqrt(W.drum * W.drum - z * z) - W.drum, g = groundAt(W, x, y + 1.5, z, 2.2); return g && g.y < y + .5; };
  if (e.gr >= 0) { const see = 2.6 + sp * .9 + 1.4 * sk; if (!free(e.x, see) || !free(e.x, see * .6)) { let o = 0; for (const s of r(2, T >> 6) < .5 ? [1.8, -1.8, 3.6, -3.6, 5.2, -5.2] : [-1.8, 1.8, -3.6, 3.6, -5.2, 5.2]) if (free(e.x + s, see) && free(e.x + s, .5)) { o = s; break; } if (o && r(3, T >> 5) < .72 + .28 * sk) dx = Math.sign(o); if (!free(e.x, 1.05) && e.z * up < 2.6) { b |= 1; dz = up; } } }
  if (e.gr >= 0 && dz * up < 0 && (!free(e.x, -1.6) || !free(e.x, -.8))) dz = 0;      // позаду щойно перестрибнута діра — не вертатись у неї
  if (e.gr < 0 && e.st === 1) { const zl = clamp(e.z + e.vz * .3, -7.6, 7.6), over = Math.abs(e.z) > 5 && e.z * up > 0; dz = over ? -up : e.vy < 3 && free(e.x, (zl - e.z) * up) && free(e.x, .2) ? clamp((tz - zl) / 2, -1, 1) : up; if (I.b & 1 && e.vy > 0) b |= 1; }
  if (Math.abs(e.x) > X - 1.2) dx = -Math.sign(e.x); const l = Math.hypot(dx, dz); if (l > 1) { dx /= l; dz /= l; } if (e.pcd <= 0 && r(8, T >> 6) < .04) b |= 4; I.yaw = 0; I.mx = dx; I.mz = -dz; I.b = b;
}
// Стіни: побачити наступну, вибрати найближчий просвіт (низьку — перестрибнути)
function walls(G, e) {
  const I = e.inp, W = G.W, T = G.tick, r = (k, a) => hash(G.seed + e.i * 131, k, a), sk = e.skill; let b = 0, row = null, m = 1e9; W.walls.forEach((w, i) => { const j = w.p.n * 12, d = e.z - W.X[j + 2]; if (d > -1 && d < m && W.X[j + 1] > -1) { m = d; row = w; row.id = i; } });
  let tx = e.x, tz = -1.5 + 4 * (r(1, 0) - .35); if (row && m < 9 + 12 * sk) { const n = row.cells.length; let q = 1e9; row.cells.forEach((k, j) => { if (k === 2) return; const x = (j - (n - 1) / 2) * row.cw, c = Math.abs(x - e.x) + (k ? 4 + 5 * r(5, row.id) : 0) + r(6 + j, row.id + (T >> 8)) * (5 - 3.5 * sk); if (c < q) { q = c; tx = x + (r(7, row.id) - .5) * 1.7; e.low = k; } }); if (e.low && m < 2.9 && m > .4) { b |= 1; tz = e.z - 3; } }
  let dx = clamp((tx - e.x) / .8, -1, 1), dz = clamp((tz - e.z) / 1.5, -1, 1); const l = Math.hypot(dx, dz); if (l > 1) { dx /= l; dz /= l; } if (e.gr < 0 && I.b & 1 && e.vy > 0) b |= 1; if (e.stuck > 6) b |= 1; const mv = Math.abs(e.x - (e.lx || 0)); e.stuck = Math.abs(tx - e.x) > 1 && mv < .15 ? (e.stuck || 0) + 1 : 0; e.lx = e.x;
  if (e.pcd <= 0 && r(8, T >> 6) < .06) b |= 4; I.yaw = 0; I.mx = dx; I.mz = -dz; I.b = b;
}
// Захований шлях: по відкритому йти слідом, на межі сміливіші пробують навмання
function maze(G, e) {
  const I = e.inp, M = G.W.maze, T = G.tick, r = (k, a) => hash(G.seed + e.i * 131, k, a), W = G.W; if (e.z < M.z1 + .4 || e.z > M.z0 + 9) return false; if (e.gr < 0) { I.b = 0; return true; }
  const i = Math.floor(e.x / M.S + M.GX / 2), j = Math.floor((M.z0 - e.z) / M.S), brave = r(1, T >> 5) < .10 + .25 * r(2, 0); let t = null, idx = -1; if (j >= 0) idx = M.way.findIndex(p => p.i === i && p.j === j);
  const pick = L => { const o = L.filter(c => c && !W.st[c.st].k && !(c.w >= 0 && c.w < M.D)); return o.length ? o[Math.floor(r(3, T >> 5) * o.length)] : null; }, cell = (a, c) => a >= 0 && a < M.GX && c >= 0 && c < M.GZ ? M.cells[c * M.GX + a] : null;
  if (e.try && T < e.tryT) t = e.try; else { e.try = null;
    if (j < 0) { if (M.D >= 0) t = Math.abs(e.x - M.way[0].x) > .8 && e.z < M.z0 + 1.6 ? { x: M.way[0].x, z: M.z0 + 1.6 } : Math.abs(e.x - M.way[0].x) > .8 ? { x: M.way[0].x, z: M.z0 + 1.8 } : M.way[0]; else if (brave) { t = pick(Array.from({ length: M.GX }, (_, a) => cell(a, 0)).filter(c => Math.abs(c.x - e.x) < 4)); if (t) { e.try = t; e.tryT = T + 50; } } else t = { x: e.x, z: M.z0 + 1.2 + 2 * r(4, 0) }; }
    else if (idx === M.way.length - 1) t = { x: M.way[idx].x, z: M.z1 - 2 }; else if (idx >= 0 && idx < M.D) t = M.way[idx + 1]; else if (idx >= 0 && brave) { t = pick([cell(i, j + 1), cell(i, j + 1), cell(i - 1, j), cell(i + 1, j)]); if (t) { e.try = t; e.tryT = T + 40; } } else if (idx >= 0) t = M.way[idx]; else t = { x: e.x, z: e.z - 2 }; }
  let dx = 0, dz = 0; if (t) { dx = t.x - e.x; dz = t.z - e.z; const l = Math.hypot(dx, dz) || 1, k = Math.min(1, l / .5) * .92; dx = dx / l * k; dz = dz / l * k; } I.yaw = 0; I.mx = dx; I.mz = -dz; I.b = e.pcd <= 0 && r(8, T >> 6) < .012 ? 4 : 0; return true;
}
