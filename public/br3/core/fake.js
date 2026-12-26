/* core/fake.js — підставні дані, щоб кожен модуль працював до готовності решти: маленький світ, рядки бійців для рендера, матч для HUD. У грі не вантажиться. */
import { makeWorld, HN, KIND } from './world.js'; import { plan } from './plans.js'; import { rng, TAU } from './num.js';
/* 200 м рівної землі посеред нуля: один house2, кам'яна стінка, десять стовбурів */
export function fakeWorld({ y = 5 } = {}) {
  const H = new Float32Array(HN * HN).fill(y), house = (type, x, z, yaw, i, mir = 0) => ({ i, type, x, z, y: y + .14, yaw, c: Math.cos(yaw), s: Math.sin(yaw), mir, skin: 0, roof: 0, e: plan(type, mir) }), L = [];
  L.push([9, 512, 480, .4, 1]); const R = rng(3); for (let i = 0; i < 10; i++) L.push([i % 3, 470 + R() * 60, 520 + R() * 40, R() * TAU, 1]);
  const n = L.length, O = { n, kind: Uint8Array.from(L, l => l[0]), var: new Uint8Array(n), x: Float32Array.from(L, l => l[1]), y: new Float32Array(n).fill(y), z: Float32Array.from(L, l => l[2]), yaw: Float32Array.from(L, l => l[3]), scale: new Float32Array(n).fill(1) };
  return makeWorld({ H, B: [house('house2', 500, 500, 0, 0)], obj: O, J: { cells: Array.from({ length: 100 }, (_, i) => ({ land: 1, spawns: Array.from({ length: 36 }, (_, k) => [i % 10 * 100 + 10 + (k % 6) * 15, (i / 10 | 0) * 100 + 10 + (k / 6 | 0) * 15]) })), final: [[500, 500]] } });
}
/* рядки бійців (SPEC 11.1) по колах довкола точки: ходьба, біг, навпочіпки, лежачи, приціл, постріл, смерть */
export function fakeRows(t, n, out, { x = 462, z = 205, W = null, r0 = 6 } = {}) {
  for (let i = 0; i < n; i++) { const o = i * 20, k = i % 8, r = r0 + (i / 8 | 0) * 4 + (k % 3), v = [0, 1.6, 4.7, 6.3, 2.4, .9, 1.4, 0][k], a = i * 2.4 + t * v / r, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
    out[o] = px; out[o + 1] = W ? W.floorAt(px, pz, W.hAt(px, pz) + .3) : 0; out[o + 2] = pz; out[o + 3] = a + Math.PI / 2; out[o + 4] = Math.sin(t * .7 + i) * .12; out[o + 5] = v; out[o + 6] = 0; out[o + 7] = t * v * .62 % 1; out[o + 8] = k === 4 ? 1 : k === 5 ? 2 : 0; out[o + 9] = 0; out[o + 10] = 0; out[o + 11] = 0;
    out[o + 12] = 3; out[o + 13] = k === 0 || k === 6 ? 1 : 0; out[o + 14] = 0; out[o + 15] = (i % 4) + 4 * (1 + i % 3) + 16 * (i % 2); out[o + 16] = (i % 4) + 4 * (i * 37 % 64); out[o + 17] = -1; out[o + 18] = k === 0 ? t * 3 % 1 * .4 : 9; out[o + 19] = 9; }
  return n;
}
/* дверцята, предмети, зона — порожній стан кадру V */
export function fakeV(W, { x = 462, y = null, z = 205, yaw = 0, pitch = 0, mode = 'eyes' } = {}) {
  return { t: 0, dt: 1 / 60, cut: false, mode, cam: { x, y: y ?? W.hAt(x, z) + 1.5, z, yaw, pitch, roll: 0 }, lens: { a: .875, k: .22, soft: 0, fringe: 0, vig: 0, grain: 0, shear: 0, scope: 0 }, exp: null, rows: new Float32Array(100 * 20), n: 0, self: null, selfId: -1, doors: new Float32Array(W.doors.length), items: { n: 0, k: new Uint8Array(1400), x: new Float32Array(1400), y: new Float32Array(1400), z: new Float32Array(1400), yaw: new Float32Array(1400), tick: new Uint8Array(1400) }, zone: { on: false, x: 500, z: 500, r: 760, nx: 500, nz: 500, nr: 400, next: false }, smokes: [], plane: null, crates: [], cutB: -1, cutT: 0, cutFloor: 9 };
}
export const KINDS = KIND;
