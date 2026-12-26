/* view/shots.js — видимий політ куль на сторінці: слід, місце влучання в стіну чи землю і його звук тоді, коли куля туди долетіла. Нічого не вирішує: шкоду рахує лише суддя.
   const F = createShots({ Y, fx: () => stage.fx, onLand(x, y, z, mat, dist) });
   F.fire(ox, oy, oz, yaw, pitch, g, id, shotNo, t, doors, seed, ang, body, tracer) → де впала перша куля {x,y,z,d,mat,body}
        yaw, pitch — вісь ствола з віддачею, ang — розкид (рад): дробини розкидає та сама spreadDir, що й у судді;  body(ox..dz, max) → відстань до бійця | −1 | null;  tracer: true, false, null — кожна третя
   F.step(t)   щокадру: звуки влучань, час яких настав.   Пул сталий: 64 звуки; самі сліди малює fx за часом події. */
import { GUNS, MOVE } from '../core/rules.js'; import { spreadDir } from '../core/guns.js';
const { sin, cos, sqrt } = Math, NQ = 64, STEP = 1 / 30;
export function createShots({ Y, fx, onLand = () => {} }) {
  const Q = Array.from({ length: NQ }, () => ({ on: false, t: 0, x: 0, y: 0, z: 0, mat: 0, d: 0 })), d3 = [0, 0, 0], a3 = [0, 0, 0], o3 = [0, 0, 0], hit = { mat: 0, nx: 0, ny: 1, nz: 0, door: -1 }, res = { x: 0, y: 0, z: 0, d: 0, mat: 0, body: false }; let qi = 0;
  return {
    fire(ox, oy, oz, yaw, pitch, g, id, shotNo, t, doors = null, seed = 0, ang = 0, body = null, tracer = null) {
      const G = GUNS[g]; if (!G) return res; const f = fx(), c = cos(pitch); a3[0] = sin(yaw) * c; a3[1] = sin(pitch); a3[2] = cos(yaw) * c; o3[0] = ox; o3[1] = oy; o3[2] = oz;
      for (let k = 0; k < G.n; k++) {
        if (ang > 0) spreadDir(seed, id, shotNo, k, a3, ang, d3); else { d3[0] = a3[0]; d3[1] = a3[1]; d3[2] = a3[2]; } let x = ox, y = oy, z = oz, vx = d3[0] * G.v, vy = d3[1] * G.v, vz = d3[2] * G.v, far = 0, T = 0, end = false, isBody = false; const max = G.n > 1 ? 60 : 420;
        while (far < max) { const nvy = vy - MOVE.g * STEP, dx = vx * STEP, dy = (vy + nvy) / 2 * STEP, dz = vz * STEP, L = sqrt(dx * dx + dy * dy + dz * dz), ux = dx / L, uy = dy / L, uz = dz / L; let w = Y.bullet(x, y, z, ux, uy, uz, L, doors, hit); const ns = Y.soft.n; if (body) { const b = body(x, y, z, ux, uy, uz, w); if (b >= 0 && b < w) { w = b; isBody = true; } }
          if (f) for (let q = 0; q < ns && q < 2; q++) { const u = Y.soft.t[q]; if (u < w) f.impact(x + ux * u, y + uy * u, z + uz * u, -ux, -uy, -uz, 1, t + T + STEP * u / L, G.cal, true); }   // двері, штахети: тріски, а куля летить далі
          if (w < L) { x += ux * w; y += uy * w; z += uz * w; T += STEP * w / L; far += w; end = true; break; } x += dx; y += dy; z += dz; vy = nvy; T += STEP; far += L; }
        if (f && !k) f.bullet(o3, d3, G.v, t, far, tracer);
        if (end && f) { if (isBody) f.blood(x, y, z, d3, t + T); else f.impact(x, y, z, hit.nx, hit.ny, hit.nz, hit.mat, t + T, G.cal, hit.door >= 0); }
        if (!k) { if (end) { const q = Q[qi = (qi + 1) % NQ]; q.on = true; q.t = t + T; q.x = x; q.y = y; q.z = z; q.mat = isBody ? 9 : hit.mat; q.d = far; } res.x = x; res.y = y; res.z = z; res.d = far; res.mat = hit.mat; res.body = isBody; }
      } return res; },
    step(t) { for (let i = 0; i < NQ; i++) { const q = Q[i]; if (q.on && q.t <= t) { q.on = false; onLand(q.x, q.y, q.z, q.mat, q.d); } } },
    clear() { for (const q of Q) q.on = false; } };
}
