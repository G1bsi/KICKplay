// Egg Guys 2 — яйця між собою: мʼяко розштовхуються, збивають з розгону, підскакують на головах, штовхають руками.
import { DT, clamp } from './num.js';
import { ST, setState, knock } from './egg.js';
const C = 1.3, HN = 4096, head = new Int32Array(HN), next = new Int32Array(256), h = (a, b) => (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & HN - 1;
const solid = e => e.st < 8 && e.st !== ST.CLIMB;
export function crowd(G) {
  const E = G.eggs, n = E.length; head.fill(-1);
  for (let i = 0; i < n; i++) { const e = E[i]; if (!solid(e)) continue; const k = h(Math.floor(e.x / C), Math.floor(e.z / C)); next[i] = head[k]; head[k] = i; }
  for (let i = 0; i < n; i++) {
    const a = E[i]; if (!solid(a)) continue; const cx = Math.floor(a.x / C), cz = Math.floor(a.z / C);
    for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (let j = head[h(cx + u, cz + v)]; j >= 0; j = next[j]) {
      if (j <= i) continue; const b = E[j]; if (Math.floor(b.x / C) !== cx + u || Math.floor(b.z / C) !== cz + v) continue; const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z; if (dy > 1.25 || dy < -1.25) continue; const d2 = dx * dx + dz * dz; if (d2 > .8464) continue;
      const d = Math.sqrt(d2) || .001, nx = dx / d, nz = dz / d, top = dy > 0 ? b : a, low = dy > 0 ? a : b;
      if (Math.abs(dy) > .85 && top.vy < low.vy - 1.5) { top.vy = 7.2; top.cut = 0; top.gr = -1; if (top.st === ST.BELLY) setState(top, ST.DIVE); if (low.st < 2) { setState(low, ST.STAGGER); low.vx *= .4; low.vz *= .4; } G.ev('bump', top.i, low.i, low.x, low.y + 1.4, low.z, 6); continue; }
      const p = (.92 - d) * .38; a.x -= nx * p; a.z -= nz * p; b.x += nx * p; b.z += nz * p; const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz; if (rel >= 0) continue; const f = -rel * .5; a.vx -= nx * f; a.vz -= nz * f; b.vx += nx * f; b.vz += nz * f;
      if (rel < -5.5) { const va = a.vx * nx + a.vz * nz + f, s = -rel; G.ev('bump', a.i, b.i, (a.x + b.x) / 2, a.y + .7, (a.z + b.z) / 2, s); for (const [e, o, q] of va > s * .5 ? [[b, a, 1]] : [[a, b, -1]]) { if (e.st >= 2 && e.st !== 6 || e.hurt > 0) continue; if ((o.st === ST.DIVE || o.st === ST.TUMBLE) && s > 8) { e.hurt = .6; knock(e, nx * q * s * .62, 3.4, nz * q * s * .62); } else { e.hurt = .35; setState(e, ST.STAGGER); } } }
    }
  }
}
// Поштовх руками: найближче яйце попереду
export function push(G, a) {
  if (a.pcd > 0 || a.st > 1) return; a.pcd = .9; const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw); let b = null, best = 1.85; for (const e of G.eggs) { if (e === a || !solid(e)) continue; const dx = e.x - a.x, dz = e.z - a.z, d = Math.hypot(dx, dz); if (d < best && Math.abs(e.y - a.y) < 1 && (dx * fx + dz * fz) / (d || 1) > .72) { b = e; best = d; } }
  G.ev('push', a.i, b ? b.i : -1, a.x + fx, a.y + .8, a.z + fz, 1); if (!b || b.hurt > .3) return; b.hurt = .5; if (b.gr < 0 || b.st === ST.STAGGER) knock(b, b.vx * .3 + fx * 8, 3.2, b.vz * .3 + fz * 8); else { b.vx += fx * 7.5; b.vz += fz * 7.5; b.vy = 2.5; b.gr = -1; b.coy = 0; setState(b, ST.STAGGER); }
}
