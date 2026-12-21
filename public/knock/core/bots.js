// Боти: біжать по точках своєї лінії й дивляться на кілька кроків уперед — провалля перестрибують, перед маятником
// чекають, вертушку перестрибують, у ворота б'ються ривком. Уміння (skill 0…1) — як часто бот помиляється.
// Рішення ухвалюються 20 разів на секунду (кожен третій крок, боти по черзі), між ними кнопки тримаються.

import { K, hazardAt } from './sim.js';
import { clamp } from './util.js';

const tmp = {};

export function makeBot(sim, p, rand) {
  const L = sim.L, r = rand();
  // лінію бот обирає ближчу до свого місця на старті, але не завжди
  const lanes = Object.keys(L.paths);
  let lane = lanes[Math.floor(rand() * lanes.length)];
  if (rand() < 0.6) lane = lanes.reduce((a, b) => Math.abs(L.lanes[b] - p.x) < Math.abs(L.lanes[a] - p.x) ? b : a);
  const skill = 0.45 + 0.55 * r;
  p.spd = 0.78 + 0.19 * skill * (0.6 + 0.4 * rand());
  return { lane, path: L.paths[lane], i: 0, off: (rand() * 2 - 1) * 0.8, skill, delay: 0.05 + rand() * 0.45, jump: 0, dive: 0,
    lastZ: p.z, stuck: 0, haz: -1, blind: false, wait: false, gateCd: 0, rand };
}

export function botThink(sim, p, b) {
  const inp = p.in, L = sim.L;
  if (p.done) { inp.mx = inp.mz = 0; inp.jump = inp.dive = false; return; }
  if (b.jump > 0) b.jump--; if (b.dive > 0) b.dive--;
  inp.jump = b.jump > 0; inp.dive = b.dive > 0;
  if ((sim.tick + p.i) % 3) return;
  if (sim.t < b.delay) return;
  const dt = K.DT * 3, path = b.path;
  b.gateCd -= dt;

  // потрібна точка шляху
  while (b.i > 0 && path[b.i - 1].z > p.z + 0.5) b.i--;
  while (b.i < path.length - 1 && p.z > path[b.i].z - 0.7) b.i++;
  const wp = path[b.i];
  let tx = wp.x + b.off * wp.w, tz = wp.z, go = 1;

  const hz = L.hazards;
  // ворота: якщо в стіні попереду вже є діра — туди
  let wallZ = 1e9, hole = null, gate = null;
  for (let n = 0; n < hz.length; n++) {
    const h = hz[n]; if (h.type !== 'gate') continue;
    const dz = h.z - p.z; if (dz < -0.5 || dz > 14 || Math.abs(h.x - wp.x) > 5 || Math.abs(h.x - p.x) > 6) continue;   // лише ворота своєї лінії
    if (dz < wallZ - 0.5) { wallZ = dz; hole = null; gate = null; }
    if (dz > wallZ + 0.5) continue;
    if (!h.solid.alive) { if (!hole || Math.abs(h.x - p.x) < Math.abs(hole.x - p.x)) hole = h; }
    else if (!gate || Math.abs(h.x - p.x) < Math.abs(gate.x - p.x)) gate = h;
  }
  if (hole) { tx = hole.x + b.off * 0.6; tz = Math.max(tz, hole.z + 1); if (p.z < hole.z - 0.2) tz = hole.z + 1.5; }
  else if (gate) { tx = gate.x + b.off * 0.5; tz = gate.z + 1.5; }

  // ведемо бота вздовж відрізка шляху: ціль — точка на 3 м попереду, тож знос убік (вітер, поштовхи) він виправляє одразу
  if (!hole && !gate && b.i > 0 && tz - p.z > 3) {
    const a = path[b.i - 1], k = clamp((p.z + 3 - a.z) / (wp.z - a.z || 1), 0, 1);
    tx = a.x + b.off * a.w + (tx - a.x - b.off * a.w) * k; tz = p.z + 3;
  }
  let dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1;
  let mx = dx / d, mz = dz / d;
  const sp = Math.hypot(p.vx, p.vz), fx = sp > 2 ? p.vx / sp : mx, fz = sp > 2 ? p.vz / sp : mz;

  b.wait = false;
  for (let n = 0; n < hz.length; n++) {
    const h = hz[n];
    if (h.type === 'pend') {
      const az = h.z - p.z; if (az < 0.3 || az > 5 || Math.abs(h.x - p.x) > 7) continue;
      if (b.haz !== n) { b.haz = n; b.blind = b.rand() > 0.55 + b.skill * 0.45; }   // неуважний бот біжить навмання
      if (b.blind || az < 1.95) continue;   // ближче вже не загальмувати — лише вперед
      // чи буде куля на моїй доріжці, поки я пробігаю під нею
      const v = Math.max(p.vz, 5), t0 = (az - 1.6) / v, t1 = (az + 1.6) / v;
      for (let k = 0; k <= 4; k++) {
        hazardAt(h, sim.t + t0 + (t1 - t0) * k / 4, tmp);
        if (Math.abs(tmp.bx - p.x) < 2.1 && tmp.by < p.y + 2.8) { go = 0; b.wait = true; break; }
      }
    } else if (h.type === 'fan') {
      if (Math.abs(h.z - p.z) < h.d / 2 + 1 && Math.abs(h.x - p.x) < h.w / 2) { mx -= h.fx * (0.25 + 0.25 * b.skill); const q = Math.hypot(mx, mz); mx /= q; mz /= q; }   // підрулює проти вітру
    } else if (h.type === 'spin') {
      const ax = p.x - h.x, az = p.z - h.z, r = Math.hypot(ax, az);
      if (r > h.len + 0.7 || r < 0.6 || !p.onGround) continue;
      // через скільки часу балка дійде до бота (балка двобічна — період π)
      const w = h.speed - (ax * p.vz - az * p.vx) / (r * r);   // з поправкою на те, що бот сам оббігає вісь
      if (Math.abs(w) < 0.3) continue;
      let da = (Math.atan2(az, ax) - h.a) * Math.sign(w); da = ((da % Math.PI) + Math.PI) % Math.PI;
      const t = da / Math.abs(w);
      if (t > 0.07 && t < 0.3 && b.rand() < 0.55 + b.skill * 0.45) b.jump = 4;
    }
  }

  if (p.state === 'run' && p.onGround && go) {
    // провалля або сходинка попереду
    const g = sim.groundY(p.x + fx * 1.15, p.z + fz * 1.15, p.y + 1.8);
    if (g < p.y - 4) { if (sp > 3.5) b.jump = 5; }   // нижча плита чи батут — не провалля, туди можна просто зійти
    else if (g > p.y + 0.45) b.jump = 5;
    // ривок у ворота
    if (gate && !hole && b.gateCd <= 0 && gate.z - p.z < 3.2 && gate.z - p.z > 1 && sp > 5 && Math.abs(gate.x - p.x) < 1.2) {
      if (b.rand() < 0.35 + b.skill * 0.4) b.dive = 3; b.gateCd = 1.2;
    }
  } else if (p.state === 'air' && p.vy < -1 && p.diveCd <= 0) {
    // у польоті: куди приземлюсь? якщо в порожнечу — ривок рятує
    const yT = p.gy, a = p.vy, c = p.y - yT;
    if (c > -0.5) {
      const tf = (a + Math.sqrt(a * a + 2 * K.G * Math.max(c, 0))) / K.G;
      const lx = p.x + p.vx * tf, lz = p.z + p.vz * tf;
      if (sim.groundY(lx, lz, p.y + 0.5, 0.1) < yT - 4 && sim.groundY(p.x, p.z, p.y + 0.5) < yT - 4 && b.rand() < b.skill) b.dive = 3;
    }
  }

  // застряг — стрибок і трохи вбік
  if (!b.wait && p.state === 'run') {
    b.stuck += dt;
    if (Math.abs(p.z - b.lastZ) > 0.6) { b.lastZ = p.z; b.stuck = 0; }
    else if (b.stuck > 1.3) { b.stuck = 0; b.off = clamp(b.off + (b.rand() - 0.5) * 1.2, -0.9, 0.9); b.jump = 5; }
  } else b.stuck = 0;

  inp.mx = mx * go; inp.mz = mz * go;
  inp.jump = b.jump > 0; inp.dive = b.dive > 0;
}
