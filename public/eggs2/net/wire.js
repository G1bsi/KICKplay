// Egg Guys 2 — двійкові записи. Розміри (REC, OWN) і місце x, z у REC знає реле ws-eggs.js: змінювати лише разом із ним.
import { TAU } from '../core/num.js';
export const REC = 10, OWN = 36, EVERY = 3, WIRE = 1;
const tk = s => Math.max(0, Math.min(255, Math.round(s * 60))), i16 = x => Math.max(-32767, Math.min(32767, Math.round(x)));
export const packTick = (r, t) => ((r & 255) << 24 | (t + 1000) & 0xffffff) >>> 0, unRound = u => u >>> 24, unTick = u => (u & 0xffffff) - 1000;
export function putRec(b, o, e) { b.setUint8(o, e.i); b.setInt16(o + 1, i16(e.x * 100), true); b.setInt16(o + 3, i16(e.y * 100), true); b.setInt16(o + 5, i16(e.z * 100), true); b.setUint8(o + 7, Math.round(e.yaw / TAU * 256) & 255); b.setUint8(o + 8, e.st | (e.gr >= 0 ? 16 : 0) | (e.hurt > .36 ? 32 : 0)); b.setUint8(o + 9, tk(Math.min(4, e.stT))); }
export const getRec = (b, o) => ({ i: b.getUint8(o), x: b.getInt16(o + 1, true) / 100, y: b.getInt16(o + 3, true) / 100, z: b.getInt16(o + 5, true) / 100, yaw: b.getUint8(o + 7) / 256 * TAU, st: b.getUint8(o + 8) & 15, gr: b.getUint8(o + 8) & 16 ? 0 : -1, hurt: b.getUint8(o + 8) & 32 ? .45 : 0, stT: b.getUint8(o + 9) / 60 });
export function putOwn(b, o, e, mrg) {
  b.setFloat32(o, e.x, true); b.setFloat32(o + 4, e.y, true); b.setFloat32(o + 8, e.z, true); b.setInt16(o + 12, i16(e.vx * 1000), true); b.setInt16(o + 14, i16(e.vy * 1000), true); b.setInt16(o + 16, i16(e.vz * 1000), true); b.setInt16(o + 18, i16(e.yaw * 10000), true);
  b.setUint8(o + 20, e.st); b.setUint8(o + 21, tk(e.stT)); b.setUint8(o + 22, Math.min(15, tk(Math.max(0, e.coy))) | Math.min(15, tk(Math.max(0, e.buf))) << 4); b.setUint8(o + 23, tk(Math.max(0, e.dcd))); b.setUint8(o + 24, tk(Math.max(0, e.pcd))); b.setUint8(o + 25, tk(Math.max(0, e.hurt)));
  b.setUint8(o + 26, (e.cut ? 1 : 0) | (e.jmp ? 2 : 0) | (e.roll ? 4 : 0) | (e.gr >= 0 ? 8 : 0) | (e.pb & 7) << 4 | (e.trap ? 128 : 0)); b.setInt8(o + 27, e.chk); b.setInt8(o + 28, Math.max(-127, Math.min(127, mrg))); b.setInt8(o + 29, Math.max(-127, Math.min(127, Math.round(e.wx * 4)))); b.setInt8(o + 30, Math.max(-127, Math.min(127, Math.round(e.wz * 4)))); b.setUint8(o + 31, 0); b.setInt16(o + 32, i16(e.gvx * 500), true); b.setInt16(o + 34, i16(e.gvz * 500), true);
}
export function getOwn(b, o) {
  const q = b.getUint8(o + 22), f = b.getUint8(o + 26), g = k => b.getUint8(o + k) / 60;
  return { x: b.getFloat32(o, true), y: b.getFloat32(o + 4, true), z: b.getFloat32(o + 8, true), vx: b.getInt16(o + 12, true) / 1000, vy: b.getInt16(o + 14, true) / 1000, vz: b.getInt16(o + 16, true) / 1000, yaw: b.getInt16(o + 18, true) / 10000, st: b.getUint8(o + 20), stT: g(21), coy: (q & 15) / 60, buf: (q >> 4) / 60, dcd: g(23), pcd: g(24), hurt: g(25), cut: f & 1, jmp: f >> 1 & 1, roll: f >> 2 & 1, on: f >> 3 & 1, pb: f >> 4 & 7, trap: f >> 7 & 1, chk: b.getInt8(o + 27), mrg: b.getInt8(o + 28), wx: b.getInt8(o + 29) / 4, wz: b.getInt8(o + 30) / 4, gvx: b.getInt16(o + 32, true) / 500, gvz: b.getInt16(o + 34, true) / 500 };
}
// що змінилось у світі не від часу: гойдалки
export const tilts = W => W.pieces.filter(p => p.tilt).slice(0, 63);
export function putWorld(b, o, L, W) { b.setUint8(o++, L.length * 4); for (const p of L) { const s = W.st[p.st]; b.setInt16(o, i16(s.a * 20000), true); b.setInt16(o + 2, i16(s.v * 3000), true); o += 4; } return o; }
export function getWorld(b, o, L, W) { const n = b.getUint8(o++) / 4; for (let i = 0; i < n && i < L.length; i++) { const s = W.st[L[i].st]; s.a = b.getInt16(o + i * 4, true) / 20000; s.v = b.getInt16(o + i * 4 + 2, true) / 3000; } return o + n * 4; }
// черга в дорозі: отримувач підтверджує знімки, відправник не шле нових, поки старі явно застрягли, — інакше вузький канал накопичує секунди відставання
export function flow(now) {
  let q = [], rt = 1e9, at = -1e9, on = false; const F = { get rt() { return rt; }, sent(u) { at = now(); q.push([u, at]); if (q.length > 200) q.shift(); }, ack(u) { const i = q.findIndex(x => x[0] === u); if (i < 0) return; const d = now() - q[i][1]; on = true; rt = d < rt ? d : rt + (d - rt) * .02; q = q.slice(i + 1); }, get busy() { const t = now(); return on && q.length > 0 && t - q[0][1] > Math.min(rt, 400) + 240 && t - at < 1000; }, clear() { q = []; } }; return F;
}
export function ackOf(u) { const b = new DataView(new ArrayBuffer(5)); b.setUint8(0, 4); b.setUint32(1, u, true); return b.buffer; }
// натискання: напрям уже у світі (кут камери врахував глядач), 3 байти на такт
export function putKeys(r, L) { const b = new DataView(new ArrayBuffer(6 + L.length * 3)); b.setUint8(0, 2); b.setUint32(1, packTick(r, L[0].k), true); b.setUint8(5, L.length); L.forEach((q, i) => { b.setInt8(6 + i * 3, q.x); b.setInt8(7 + i * 3, q.z); b.setUint8(8 + i * 3, q.b); }); return b.buffer; }
