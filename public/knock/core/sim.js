// Фізика раунду. Кожен гравець — одна вертикальна капсула (радіус R, висота H); руки, ноги й «ганчіркове» падіння
// малює клієнт (view/chars.js) і на розрахунок вони не впливають. Крок фіксований — 60 разів на секунду.
// Стани гравця: run — на землі, air — у повітрі, dive — ривок, prone — 0,4 с на животі після ривка,
// rag — відлетів від удару й не керує (0,5–1,2 с), getup — підводиться.

import { clamp, rng, smooth } from './util.js';

export const K = {
  R: 0.42, H: 1.25, STEP: 0.4, DT: 1 / 60,
  G: 28, VMAX: 7.6, ACC: 55, DEC: 42, AIR: 20, TURN: 14,
  JUMP: 10.2, COYOTE: 0.1, JBUF: 0.12,
  DIVE: 11.5, DIVE_UP: 4.6, DIVE_CD: 0.9, PRONE: 0.4,
  RAG_MIN: 0.5, RAG_MAX: 1.2, GETUP: 0.26,
  SOFT_T0: 6, SOFT_T1: 9,      // перші секунди раунду гравці не блокують одне одного
};

// верх брили під точкою (похила — top на початку по Z, top1 наприкінці)
export function topAt(s, z) {
  if (s.top1 === undefined) return s.top;
  return s.top + (s.top1 - s.top) * clamp((z - (s.z - s.d / 2)) / s.d, 0, 1);
}

// положення рухомої перешкоди в мить t (сек від старту раунду) — однакове в ядрі й у картинці
export function hazardAt(h, t, o = h) {
  if (h.type === 'pend') {
    const w = Math.PI * 2 / h.period, ph = w * t + h.phase * Math.PI * 2;
    const a = h.amp * Math.sin(ph), da = h.amp * Math.cos(ph) * w;
    o.a = a; o.bx = h.x + h.len * Math.sin(a); o.by = h.y - h.len * Math.cos(a);
    o.bvx = h.len * Math.cos(a) * da; o.bvy = h.len * Math.sin(a) * da;
  } else if (h.type === 'spin') {
    o.a = h.phase + h.speed * t;
  }
  return o;
}

export class Sim {
  // qualify — скільки перших проходить далі; time — ліміт раунду, сек
  constructor(level, { seed = 1, qualify = 1, time } = {}) {
    this.level = level; this.L = level.build();
    this.rand = rng(seed); this.qualify = qualify; this.time = time || level.time || 150;
    this.t = 0; this.tick = 0; this.players = []; this.nFin = 0; this.over = false; this.why = null; this.ev = [];
    for (const s of this.L.solids) s.bot = Math.max(s.top, s.top1 ?? s.top) - s.h;
    // сітка брил 4×4 м
    this.grid = new Map(); this.qid = 0; this.q = [];
    for (const s of this.L.solids) {
      for (let ix = Math.floor((s.x - s.w / 2 - 1) / 4); ix <= Math.floor((s.x + s.w / 2 + 1) / 4); ix++)
        for (let iz = Math.floor((s.z - s.d / 2 - 1) / 4); iz <= Math.floor((s.z + s.d / 2 + 1) / 4); iz++) {
          const k = (ix + 512) * 4096 + iz + 512; let c = this.grid.get(k); if (!c) this.grid.set(k, c = []); c.push(s);
        }
    }
    for (const h of this.L.hazards) hazardAt(h, 0);
  }

  add({ id, name, bot = false, skin = 0 }) {
    const i = this.players.length, sp = this.L.spawns[i % this.L.spawns.length];
    const p = {
      i, id, name, bot, skin, x: sp.x, y: 0, z: sp.z, vx: 0, vy: 0, vz: 0, yaw: 0, lx: sp.x, ly: 0, lz: sp.z,
      state: 'run', ts: 0, onGround: true, coyote: 0, jbuf: 0, jHeld: false, dHeld: false, diveCd: 0, inv: 0, shove: 0,
      in: { mx: 0, mz: 0, jump: false, dive: false }, spd: 1, cp: 0, falls: 0, hits: 0,
      done: false, place: 0, finT: 0, park: null, gy: 0,
    };
    this.players.push(p); return p;
  }

  // брили біля точки (без повторів)
  near(x, z, r) {
    const q = this.q; q.length = 0; const id = ++this.qid;
    const x0 = Math.floor((x - r) / 4), x1 = Math.floor((x + r) / 4), z0 = Math.floor((z - r) / 4), z1 = Math.floor((z + r) / 4);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const c = this.grid.get((ix + 512) * 4096 + iz + 512); if (!c) continue;
      for (let n = 0; n < c.length; n++) { const s = c[n]; if (s._q !== id) { s._q = id; q.push(s); } }
    }
    return q;
  }

  // найвища підлога під точкою, не вища за yFrom; нема — −Infinity
  groundY(x, z, yFrom, pad = 0) {
    let g = -Infinity; const q = this.near(x, z, pad + 0.01);
    for (let n = 0; n < q.length; n++) {
      const s = q[n]; if (!s.alive) continue;
      if (Math.abs(x - s.x) > s.w / 2 + pad || Math.abs(z - s.z) > s.d / 2 + pad) continue;
      const top = topAt(s, z); if (top <= yFrom && top > g) g = top;
    }
    return g;
  }

  // удар: гравець на якийсь час втрачає керування й відлітає
  knock(p, vx, vy, vz, power) {
    if (p.inv > 0 || p.done) return false;
    p.state = 'rag'; p.ts = clamp(K.RAG_MIN + power * 0.055, K.RAG_MIN, K.RAG_MAX);
    p.vx = vx; p.vy = vy; p.vz = vz; p.onGround = false; p.inv = p.ts + 0.35; p.hits++;
    this.ev.push({ k: 'hit', i: p.i, x: p.x, y: p.y + 0.6, z: p.z, v: power });
    return true;
  }

  respawn(p) {
    const c = this.L.cps[p.cp];
    p.x = c.x + (this.rand() - 0.5) * c.w * 0.8; p.z = c.z + (this.rand() - 0.5) * 1.2; p.y = c.y + 2.6;
    p.lx = p.x; p.ly = p.y; p.lz = p.z; p.vx = p.vy = p.vz = 0; p.state = 'air'; p.onGround = false; p.inv = 1; p.falls++; p.warp = true;
    this.ev.push({ k: 'respawn', i: p.i, x: p.x, y: p.y, z: p.z });
  }

  finish(p) {
    p.done = true; p.place = ++this.nFin; p.finT = this.t; p.state = 'run'; p.onGround = true; p.vy = 0;
    const n = p.place - 1, pk = this.L.park;
    p.park = { x: pk.x - pk.w / 2 + 0.9 + (n % 8) * ((pk.w - 1.8) / 7), z: pk.z - pk.d / 2 - 2.2 + Math.floor(n / 8) * 1.35 };
    this.ev.push({ k: 'fin', i: p.i, x: p.x, y: p.y, z: p.z, v: p.place });
    if (this.nFin >= this.qualify) { this.over = true; this.why = 'full'; }
  }

  // місця: спершу хто фінішував, далі — хто далі пробіг
  order() { return this.players.slice().sort((a, b) => (a.done ? a.place : 1e6 - a.z) - (b.done ? b.place : 1e6 - b.z)); }

  step() {
    if (this.over) return;
    const dt = K.DT; this.t += dt; this.tick++;
    const L = this.L, hz = L.hazards, ps = this.players;
    for (let n = 0; n < hz.length; n++) hazardAt(hz[n], this.t);
    for (let n = 0; n < ps.length; n++) this.stepPlayer(ps[n], dt);
    this.collidePlayers();
    if (!this.over && this.t >= this.time) { this.over = true; this.why = 'time'; }
  }

  stepPlayer(p, dt) {
    p.lx = p.x; p.ly = p.y; p.lz = p.z;
    const L = this.L, inp = p.in;
    if (p.done) {   // після фінішу — сам відбігає на своє місце за аркою і нікому не заважає
      const dx = p.park.x - p.x, dz = p.park.z - p.z, d = Math.hypot(dx, dz);
      if (d > 0.15) { const v = Math.min(6.5, d * 5); p.vx = dx / d * v; p.vz = dz / d * v; p.yaw = Math.atan2(dx, dz); }
      else { p.vx = p.vz = 0; p.yaw = Math.PI; }
      p.x += p.vx * dt; p.z += p.vz * dt; p.y = L.finishY; return;
    }
    p.inv -= dt; p.coyote -= dt; p.jbuf -= dt; p.diveCd -= dt; p.shove -= dt;
    if (p.state === 'rag') { p.ts -= dt; if (p.ts <= 0 && p.onGround) { p.state = 'getup'; p.ts = K.GETUP; } }
    else if (p.state === 'prone') { p.ts -= dt; if (p.ts <= 0) p.state = 'run'; }
    else if (p.state === 'getup') { p.ts -= dt; if (p.ts <= 0) p.state = p.onGround ? 'run' : 'air'; }
    const ctl = p.state === 'run' || p.state === 'air';

    let mx = inp.mx, mz = inp.mz; const m = Math.hypot(mx, mz);
    if (m > 1) { mx /= m; mz /= m; }
    if (ctl) {
      // розгін до потрібної швидкості: на землі різко, у повітрі мляво; без кнопок на землі — гальмування з невеликим заносом
      if (p.onGround || m > 0.05) {
        const tvx = mx * K.VMAX * p.spd, tvz = mz * K.VMAX * p.spd;
        const a = (p.onGround ? (m > 0.05 ? K.ACC : K.DEC) : K.AIR) * dt;
        const dx = tvx - p.vx, dz = tvz - p.vz, d = Math.hypot(dx, dz);
        if (d <= a) { p.vx = tvx; p.vz = tvz; } else { p.vx += dx / d * a; p.vz += dz / d * a; }
      }
      if (m > 0.1) {
        let da = Math.atan2(mx, mz) - p.yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
        p.yaw += clamp(da, -K.TURN * dt, K.TURN * dt);
      }
      if (inp.jump && !p.jHeld) p.jbuf = K.JBUF;
      if (p.jbuf > 0 && (p.onGround || p.coyote > 0)) {
        p.vy = K.JUMP; p.onGround = false; p.coyote = 0; p.jbuf = 0; p.state = 'air'; p.rise = true;
        this.ev.push({ k: 'jump', i: p.i, x: p.x, y: p.y, z: p.z });
      }
      if (p.rise && !inp.jump && p.vy > 4) p.vy -= 46 * dt;   // відпустив прижок раніше — стрибок нижчий
      if (inp.dive && !p.dHeld && p.diveCd <= 0) {
        let dx = Math.sin(p.yaw), dz = Math.cos(p.yaw);
        if (m > 0.3) { dx = mx / Math.hypot(mx, mz); dz = mz / Math.hypot(mx, mz); p.yaw = Math.atan2(dx, dz); }
        const sp = clamp(Math.max(p.vx * dx + p.vz * dz, 0) + 3.5, 9.5, K.DIVE);
        p.vx = dx * sp; p.vz = dz * sp; p.vy = p.onGround ? K.DIVE_UP : Math.max(p.vy, 2.6);
        p.onGround = false; p.state = 'dive'; p.diveCd = K.DIVE_CD; p.rise = false;
        this.ev.push({ k: 'dive', i: p.i, x: p.x, y: p.y, z: p.z });
      }
    } else if (p.onGround) {
      const f = (p.state === 'prone' ? 13 : p.state === 'getup' ? 30 : 9) * dt, v = Math.hypot(p.vx, p.vz);
      if (v <= f) p.vx = p.vz = 0; else { p.vx *= (v - f) / v; p.vz *= (v - f) / v; }
    }
    p.jHeld = inp.jump; p.dHeld = inp.dive;

    const y0 = p.y, wasGround = p.onGround;
    if (!p.onGround) { p.vy -= K.G * dt; if (p.vy < -32) p.vy = -32; if (p.vy <= 0) p.rise = false; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;

    // вітер зносить убік (на бігу теж: доводиться підрулювати)
    const hz = L.hazards;
    for (let n = 0; n < hz.length; n++) {
      const h = hz[n]; if (h.type !== 'fan') continue;
      if (Math.abs(p.z - h.z) < h.d / 2 && Math.abs(p.x - h.x) < h.w / 2 && p.y > h.y - 0.6 && p.y < h.y + h.h)
        p.x += h.fx * h.force * (p.onGround ? 1 : 1.3) * dt;
    }

    // стіни: коло проти прямокутника в плані
    const q = this.near(p.x, p.z, K.R + 0.05), R = K.R;
    for (let n = 0; n < q.length; n++) {
      const s = q[n]; if (!s.alive) continue;
      if (topAt(s, p.z) <= p.y + K.STEP || s.bot >= p.y + K.H) continue;
      const hx = s.w / 2, hzz = s.d / 2, dx = p.x - s.x, dz = p.z - s.z;
      const ox = dx - clamp(dx, -hx, hx), oz = dz - clamp(dz, -hzz, hzz), d2 = ox * ox + oz * oz;
      if (d2 >= R * R) continue;
      let nx, nz, pen;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); nx = ox / d; nz = oz / d; pen = R - d; }
      else { const px = hx - Math.abs(dx), pz = hzz - Math.abs(dz); if (px < pz) { nx = dx < 0 ? -1 : 1; nz = 0; pen = px + R; } else { nx = 0; nz = dz < 0 ? -1 : 1; pen = pz + R; } }
      p.x += nx * pen; p.z += nz * pen;
      const vn = p.vx * nx + p.vz * nz;
      if (vn < 0) {
        p.vx -= vn * nx; p.vz -= vn * nz;
        if (s.kind === 'gate') this.ram(p, s, -vn, nx, nz);
      }
    }

    // підлога
    let g = -Infinity, gs = null; const rr = R * 0.55;
    for (let n = 0; n < q.length; n++) {
      const s = q[n]; if (!s.alive) continue;
      if (Math.abs(p.x - s.x) > s.w / 2 + rr || Math.abs(p.z - s.z) > s.d / 2 + rr) continue;
      const top = topAt(s, p.z);
      if (top <= y0 + K.STEP + 0.001 && top > g) { g = top; gs = s; }
    }
    if (p.vy <= 0 && p.y <= g + (wasGround ? 0.36 : 0)) {
      const hit = -p.vy; p.y = g; p.gy = g;
      if (gs.kind === 'tramp') {
        p.vy = gs.bounce; p.onGround = false; p.rise = false; if (p.state === 'run' || p.state === 'dive') p.state = 'air';   // після батута знову керуєш
        this.ev.push({ k: 'boing', i: p.i, x: p.x, y: p.y, z: p.z });
      } else if (p.state === 'rag' && hit > 5) {
        p.vy = hit * 0.42; p.vx *= 0.72; p.vz *= 0.72; p.onGround = false;
        this.ev.push({ k: 'thud', i: p.i, x: p.x, y: p.y, z: p.z, v: hit });
      } else {
        p.vy = 0;
        if (!p.onGround) {
          p.onGround = true;
          if (p.state === 'dive') { p.state = 'prone'; p.ts = K.PRONE; }
          else if (p.state === 'air') p.state = 'run';
          this.ev.push({ k: 'land', i: p.i, x: p.x, y: p.y, z: p.z, v: hit });
        }
      }
    } else if (p.onGround) { p.onGround = false; p.coyote = K.COYOTE; if (p.state === 'run') p.state = 'air'; }

    // рухомі перешкоди
    for (let n = 0; n < hz.length; n++) {
      const h = hz[n], dz = p.z - h.z;
      if (h.type === 'pend') {
        if (dz > 2 || dz < -2) continue;
        const dx = p.x - h.bx, cy = clamp(h.by, p.y + R, p.y + K.H - R), dy = cy - h.by, rs = h.r + R, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rs * rs) continue;
        const d = Math.sqrt(d2) || 0.01, sp = Math.hypot(h.bvx, h.bvy);
        if (sp > 2.5) this.knock(p, h.bvx * 0.5 + dx / d * 2.5, 5.2 + sp * 0.12, dz / d * 4 + 1.5, sp);
        else { p.x += dx / d * (rs - d); p.z += dz / d * (rs - d); }
      } else if (h.type === 'spin') {
        if (dz > h.len + 1 || dz < -h.len - 1) continue;
        const dx = p.x - h.x, d = Math.hypot(dx, dz);
        if (d < 0.55 + R && p.y < h.y + 0.9) { const k = (0.55 + R - d) / (d || 0.01); p.x += dx * k; p.z += dz * k; continue; }   // стовпчик посередині
        if (p.y >= h.y + h.r || p.y + K.H <= h.y - h.r) continue;
        const ca = Math.cos(h.a), sa = Math.sin(h.a), al = dx * ca + dz * sa;
        if (Math.abs(al) > h.len + R * 0.5) continue;
        const pr = -dx * sa + dz * ca; if (Math.abs(pr) >= h.r + R) continue;
        const v = h.speed * al, av = Math.abs(v);
        if (av > 1.6) this.knock(p, -sa * v * 0.95 + ca * Math.sign(al) * 1.5, 5 + av * 0.22, ca * v * 0.95 + sa * Math.sign(al) * 1.5, av * 1.1);
        else { const s = (pr < 0 ? -1 : 1) * (h.r + R - Math.abs(pr)); p.x += -sa * s; p.z += ca * s; }
      }
    }

    // контрольні точки, фініш, падіння
    if (p.onGround) {
      const cps = L.cps, cur = cps[p.cp];
      for (let n = 0; n < cps.length; n++) {
        const c = cps[n];
        if (c.z > cur.z && p.z >= c.z - 1 && p.z <= c.z + 7 && Math.abs(p.x - c.x) < c.w / 2 + 0.6 && Math.abs(p.y - c.y) < 1) p.cp = n;
      }
    }
    if (p.z >= L.finishZ && p.y >= L.finishY - 0.7 && Math.abs(p.x) < 6.2) { if (!this.over) this.finish(p); }   // місця вже розібрано — зайвих не рахуємо
    else if (p.y < L.killY) this.respawn(p);
  }

  // гравець урізався у пінні ворота: розгін і ривок їх «мнуть», натовп виламує швидше
  ram(p, s, into, nx, nz) {
    const dmg = p.state === 'dive' ? into * 1.6 : into > 2.5 ? into * 0.5 : 0;
    if (!dmg) return;
    s.hp -= dmg; p.vx += nx * into * 0.45; p.vz += nz * into * 0.45;
    if (s.hp <= 0) { s.alive = false; this.ev.push({ k: 'gate', i: p.i, x: s.x, y: s.top / 2, z: s.z, s }); }
    else this.ev.push({ k: 'ram', i: p.i, x: p.x, y: p.y + 0.6, z: p.z, v: into, s });
  }

  // гравці між собою: м'яке розштовхування; перші секунди раунду — майже крізь одне одного (щоб 100 тіл не стали корком)
  collidePlayers() {
    const ps = this.players, n = ps.length, D = K.R * 2 * 0.92, soft = this.soft();
    const kp = 0.5 * (0.05 + 0.95 * soft);
    for (let i = 0; i < n; i++) {
      const a = ps[i]; if (a.done) continue;
      for (let j = i + 1; j < n; j++) {
        const b = ps[j], dz = b.z - a.z; if (dz > D || dz < -D || b.done) continue;
        const dx = b.x - a.x; if (dx > D || dx < -D) continue;
        const dy = b.y - a.y; if (dy > K.H * 0.85 || dy < -K.H * 0.85) continue;
        const d2 = dx * dx + dz * dz; if (d2 >= D * D) continue;
        const d = Math.sqrt(d2) || 0.001, nx = d2 > 1e-6 ? dx / d : 1, nz = d2 > 1e-6 ? dz / d : 0, push = (D - d) * kp;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rv < 0) { const imp = rv * 0.5 * soft; a.vx += nx * imp; a.vz += nz * imp; b.vx -= nx * imp; b.vz -= nz * imp; }
        if (soft > 0.5) {   // ривок у когось — відштовхує його
          if (a.state === 'dive' && b.shove <= 0 && b.state !== 'rag') { b.vx += a.vx * 0.4; b.vz += a.vz * 0.4; b.shove = 0.5; }
          else if (b.state === 'dive' && a.shove <= 0 && a.state !== 'rag') { a.vx += b.vx * 0.4; a.vz += b.vz * 0.4; a.shove = 0.5; }
        }
      }
    }
  }

  // 0 — гравці проходять одне крізь одного, 1 — повне зіткнення
  soft() { return smooth((this.t - K.SOFT_T0) / (K.SOFT_T1 - K.SOFT_T0)); }
}
