/* core/loot.js — що де лежить і хто що може взяти (SPEC 4 «Loot», 9.8). Без DOM і THREE.
   rollLoot(W, seed, perCell:Uint8Array(100)) → [{id — номер у W.points, k — номер у ITEMS, n, on, gun?}]   зерно знає лише сервер
   canTake(s, k) → 0 ні (повно або гірше), 1 так (бракує чи краще — телефон бере сам), 2 лише замість того, що в руках
   take(s, item) → {n — скільки взято, drop: [{k, n, gun?, p?}] — що лягло на землю} | null;   dropOf(s, slot) → що викинути зі слота Tab;   bodyLoot(s) → речі вбитого: зброя окремо, решта в мішку {k:26, bag}
   gunItem(g) → {g, mag, dot, x3, grip, supp};   gunWorth(q) — наскільки зброя добра для ШІ та автопідбирання
   Місця в будинках дає план (e.points); поки їх нема, ensurePoints(W) розставляє запасні з вузлів плану — однаково на сервері й сторінці. */
import { rng, cellIdx, hash, sin, cos, TAU } from './num.js'; import { GUNS, AMMO, LOOT, ITEMS, WEAR, WEARH, HEAL } from './rules.js';
const K = {}; ITEMS.forEach((n, i) => { if (n) K[n] = i; }); export { K as KI };
export const isGun = k => k >= 1 && k <= 6, isLong = k => k >= 2 && k <= 6, isAmmo = k => k >= 7 && k <= 9;
export const gunItem = (g, mag = GUNS[g].mag) => ({ g, mag, dot: g >= 2 && g <= 4 ? 1 : 0, x3: 0, grip: 0, supp: 0 });
export const gunWorth = q => q ? [0, 1, 4, 7, 6, 3, 6.5][q.g] + q.dot * .4 + q.x3 * .5 + q.grip * .3 + q.supp * .3 : 0;
/* які насадки куди стають */
export const FITS = { dot: [2, 3, 4], x3: [3, 4], grip: [2, 3], supp: [1, 2, 3, 4] };

/* номери місць < 8192: далі йдуть номери викинутих речей (мережа). Тож у будинку не більше per·2+4 запасних місць, у клітинці — RES */
const RES = 40;
export function ensurePoints(W) { if (W.points.some(p => p.b >= 0)) return W.points; const have = W.points.length;
  for (const b of W.B) { const e = b.e, L = []; for (const n of e.nodes) { if (n.st || e.open.some(o => o.k === n.k && Math.abs(o.x - n.x) < .7 && Math.abs(o.z - n.z) < .7 && o.type !== 'W')) continue; L.push([hash(b.i, n.cx * 64 + n.cz, n.k + 20), n]); } L.sort((p, q) => p[0] - q[0]);
    const hall = hallOf(e), max = (LOOT.per[b.type] || 3) * 2 + 4; let inHall = 0; const put = n => { const lx = n.x + (hash(b.i, n.cx * 64 + n.cz, n.k) - .5) * .5, lz = n.z + (hash(b.i, n.cz * 64 + n.cx, n.k + 9) - .5) * .5; W.points.push({ x: b.x + b.c * lx + b.s * lz, y: b.y + n.y, z: b.z - b.s * lx + b.c * lz, yaw: hash(b.i, W.points.length, 3) * TAU, b: b.i, room: n.r, kind: 0 }); };
    const first = L.filter(q => hall && q[1].k === 0 && q[1].r === hall.r).slice(0, 5); for (const q of first) { put(q[1]); inHall++; } for (const q of L) { if (inHall >= max) break; if (!first.includes(q)) { put(q[1]); inHall++; } } }
  W.pointsMade = W.points.length - have; return W.points; }

/* кімната за вхідними дверима: там лежить перша зброя, її видно з порога */
const hallOf = e => { for (const o of e.open) if ((o.type === 'D' || o.type === 'A') && o.k === 0 && (o.a === '.' || o.b === '.')) return { r: o.a === '.' ? o.b : o.a, x: o.x, z: o.z }; return null; };
const pickW = (R, T) => { let a = 0; for (const k in T) a += T[k]; let q = R() * a; for (const k in T) { q -= T[k]; if (q < 0) return k; } return Object.keys(T)[0]; };

/* зброя, якої ще ніхто не брав: до повного магазину лежить ще один у запас (30/30). Запас віддається раз, першому, хто підняв */
export const fresh = k => { const q = gunItem(k); q.spare = GUNS[k].mag; return q; };
const spare = (s, q) => { if (!q || !q.spare) return; const c = GUNS[q.g].cal; s.ammo[c] += Math.max(0, Math.min(q.spare, AMMO.cap[s.bag][c] - s.ammo[c])); q.spare = 0; };
export function rollLoot(W, seed, perCell) { ensurePoints(W); const R = rng(Math.imul(seed | 0, 0x85EBCA6B) ^ 0x10075EED), P = W.points, out = [], used = new Uint8Array(P.length), cell = p => cellIdx(p.x, p.z), long = new Uint8Array(100), all = new Uint8Array(100);
  const put = (i, k, n = 1, gun = null) => { used[i] = 1; const it = { id: i, k, n, on: true }; if (isGun(k)) it.gun = gun || fresh(k); out.push(it); const c = cell(P[i]); all[c]++; if (isLong(k)) long[c]++; return it; };
  const gunK = () => K[pickW(R, LOOT.gun)], pack = g => { const c = GUNS[g].cal; return [K['ammo' + c], AMMO.pack[c]]; };
  const near = (L, i) => { let b = -1, bd = 1e9; for (const j of L) { if (used[j]) continue; const dx = P[j].x - P[i].x, dy = (P[j].y - P[i].y) * 3, dz = P[j].z - P[i].z, d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; b = j; } } return b; };
  const some = guns => { let k = pickW(R, LOOT.rest), n = 1; if (k === 'ammo') { const g = guns.length && R() < .65 ? guns[Math.floor(R() * guns.length)] : gunK(), q = pack(g); return [q[0], q[1]]; } return [K[k], n]; };
  /* будинки */
  const by = W.B.map(() => []), out2 = []; for (let i = 0; i < P.length; i++) { const p = P[i]; if (p.b >= 0 && p.kind < 2) by[p.b].push(i); else if (p.kind === 2) out2.push(i); }
  for (const b of W.B) { const L = by[b.i]; if (!L.length) continue; let left = Math.min(LOOT.per[b.type] || 3, L.length); const guns = [], hall = hallOf(b.e), room = hall ? L.filter(i => P[i].room === hall.r && P[i].y < b.y + 1.6) : L, first = room.length ? room : L;
    let at = -1, bd = -1; for (const i of first) { const dx = hall ? P[i].x - (b.x + b.c * hall.x + b.s * hall.z) : 0, dz = hall ? P[i].z - (b.z - b.s * hall.x + b.c * hall.z) : 0, d = Math.sqrt(dx * dx + dz * dz), q = (d > 1.2 && d < 7 ? 2 : 0) + R(); if (q > bd) { bd = q; at = i; } }
    const gun = (i, g) => { put(i, g); guns.push(g); left--; const j = near(L, i); if (j >= 0 && left > 0) { const q = pack(g); put(j, q[0], q[1]); left--; } };
    gun(at, gunK()); for (let q = 0; q < (LOOT.second[b.type] || 0) && left > 1; q++) { const f = L.filter(i => !used[i]); if (f.length) gun(f[Math.floor(R() * f.length)], gunK()); }
    while (left > 0) { const f = L.filter(i => !used[i]); if (!f.length) break; const q = some(guns); put(f[Math.floor(R() * f.length)], q[0], q[1]); left--; } }
  /* гнізда просто неба: кожна третя — зброя, поряд набої; порожніх немає */
  { const seen = new Uint8Array(100); for (const i of out2) { const c = cell(P[i]), q = seen[c]++; if (q % 3 === 0) { const g = gunK(); put(i, g); } else if (q % 3 === 1) { const g = out.length ? (out.slice().reverse().find(o => isLong(o.k) && cell(P[o.id]) === c) || { k: 3 }).k : 3, a = pack(g); put(i, a[0], a[1]); } else { const a = some([]); put(i, a[0], a[1]); } } }
  /* у кожній клітинці ≥ 2 довгі й ≥ 6 речей, а зброї — на 20 % більше за тих, хто туди сідає. Коли в одну клітинку сіла юрба, місць на все не стане: тоді спершу зброя, набої — на що лишиться */
  if (W.reserveOf) for (let c = 0; c < 100; c++) { if (W.cell[c] && !W.cell[c].land) continue; const want = Math.max(LOOT.gunsPerCell, Math.ceil(LOOT.gunsPerSoldier * (perCell ? perCell[c] : 0))), res = W.reserveOf(c, R, used); let q = 0, packs = res.length - (want - long[c]); while (long[c] < want && q < res.length) { const g = gunK(); put(res[q++], g); if (packs-- > 0 && q < res.length) { const a = pack(g); put(res[q++], a[0], a[1]); } } while (all[c] < LOOT.perCell && q < res.length) { const a = some([]); put(res[q++], a[0], a[1]); } }
  return out; }
/* запасні місця клітинки: спершу вільні точки в будинках, далі kind 3 із карти, а як їх мало — додані біля місць висадки (однаково на сервері й сторінці) */
export function addReserve(W, Y) { if (W.reserveOf) return; ensurePoints(W); const P = W.points, L = Array.from({ length: 100 }, () => []), home = Array.from({ length: 100 }, () => []); for (let i = 0; i < P.length; i++) { const c = cellIdx(P[i].x, P[i].z); if (P[i].kind === 3) L[c].push(i); else if (P[i].b >= 0) home[c].push(i); }
  for (let c = 0; c < 100; c++) { const q = W.cell[c]; if (!q || !q.land || L[c].length >= RES) continue; const add = (x, z) => { if (L[c].length >= RES || P.length >= 8100 || x < 6 || z < 6 || x > 994 || z > 994 || cellIdx(x, z) !== c) return; const h = W.hAt(x, z); if (h < .3 || W.buildingAt(x, z, .6) >= 0 || !Y.free(x, z, h + .1, 1.6, .5)) return; L[c].push(P.length); P.push({ x, y: h, z, yaw: hash(c, P.length, 5) * TAU, b: -1, room: '', kind: 3 }); };
    if (q.reserve) for (const r of q.reserve) add(r[0], r[1]); for (let k = 0; k < 5 && L[c].length < RES; k++) for (const s of q.spawns) { const a = hash(c, k, s[0] | 0) * TAU, d = 3.5 + hash(c, k, s[1] | 0) * 9; add(s[0] + Math.round(sin(a) * d * 100) / 100, s[1] + Math.round(cos(a) * d * 100) / 100); } }
  const mix = (a, R) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  W.reserveOf = (c, R, used) => [...mix(home[c].filter(i => !used[i]), R), ...mix(L[c].filter(i => !used[i]), R)]; }

/* ── хто що може взяти ── */
const slots = s => HEAL.slots[s.bag], healN = s => s.heal[0] + s.heal[1] + s.heal[2];
const spot = (s, f) => { const F = FITS[f]; for (const i of [s.slot, 0, 1, 2]) { const q = s.guns[i]; if (q && F.includes(q.g) && !q[f]) return q; } return null; };   // насадка сама стає на ту зброю, де її бракує
export function canTake(s, k, item = null) { if (k <= 0) return 0; if (k === 1) return s.guns[2] ? 0 : 1; if (k <= 6) { if (s.guns[0] && s.guns[1]) return 2; const q = s.guns[0] || s.guns[1]; return q && q.g === k ? 2 : 1; }
  if (k <= 9) return s.ammo[k - 7] < AMMO.cap[s.bag][k - 7] ? 1 : 0; if (k <= 12) return healN(s) < slots(s) ? 1 : k === 11 && s.heal[0] > 0 ? 2 : 0;
  if (k <= 15) { const l = k - 12, p = item && item.p !== undefined ? item.p : WEARH[l]; return l > s.helm || (l === s.helm && p > s.helmP + 5) ? 1 : 0; } if (k <= 17) { const l = k - 14, p = item && item.p !== undefined ? item.p : WEAR[l]; return l > s.vest || (l === s.vest && p > s.vestP + 5) ? 1 : 0; } if (k <= 19) return k - 17 > s.bag ? 1 : 0;
  if (k <= 23) return spot(s, ITEMS[k]) ? 1 : 0; if (k === 24) return s.gren ? 0 : 1; if (k === 25) return s.smoke ? 0 : 1;
  if (k === 26 && item && item.bag) { for (const b of item.bag) if (canTake(s, b.k, b) === 1) return 1; return 0; } return 0; }
export function take(s, it) { const k = it.k, c = canTake(s, k, it), drop = []; if (!c) return null; let n = it.n || 1; spare(s, it.gun);
  if (k === 1) { s.guns[2] = it.gun || gunItem(1); }
  else if (k <= 6) { let i = !s.guns[0] ? 0 : !s.guns[1] ? 1 : s.slot < 2 ? s.slot : gunWorth(s.guns[0]) <= gunWorth(s.guns[1]) ? 0 : 1; const old = s.guns[i]; if (old) drop.push({ k: old.g, n: 1, gun: old }); s.guns[i] = it.gun || gunItem(k); return { n: 1, drop, slot: i }; }
  else if (k <= 9) { const q = k - 7, room = AMMO.cap[s.bag][q] - s.ammo[q]; n = Math.min(n, room); s.ammo[q] += n; }
  else if (k <= 12) { if (healN(s) >= slots(s)) { s.heal[0]--; drop.push({ k: 10, n: 1 }); } s.heal[k - 10]++; n = 1; }
  else if (k <= 15) { if (s.helm) drop.push({ k: 12 + s.helm, n: 1, p: s.helmP }); s.helm = k - 12; s.helmP = it.p !== undefined ? it.p : WEARH[s.helm]; }
  else if (k <= 17) { if (s.vest > 1) drop.push({ k: 14 + s.vest, n: 1, p: s.vestP }); s.vest = k - 14; s.vestP = it.p !== undefined ? it.p : WEAR[s.vest]; }
  else if (k <= 19) { if (s.bag) drop.push({ k: 17 + s.bag, n: 1 }); s.bag = k - 17; }
  else if (k <= 23) { spot(s, ITEMS[k])[ITEMS[k]] = 1; } else if (k === 24) s.gren = 1; else if (k === 25) s.smoke = 1;
  else if (k === 26) { const rest = []; let got = 0; for (const b of it.bag) { if (canTake(s, b.k, b) !== 1) { rest.push(b); continue; } const r = take(s, b); got++; for (const d of r.drop) rest.push(d); if (r.n < b.n) rest.push({ ...b, n: b.n - r.n }); } it.bag = rest; return { n: got, drop, left: rest.length }; }
  return { n, drop }; }
/* викинути: 0, 1 довгі, 2 пістолет, 3–5 набої, 6 бинт, 7 аптечка, 8 напій, 9 граната, 10 дим */
export function dropOf(s, i) { if (i < 3) { const q = s.guns[i]; if (!q) return null; s.guns[i] = null; return { k: q.g, n: 1, gun: q }; } if (i < 6) { const c = i - 3, n = Math.min(s.ammo[c], AMMO.pack[c]); if (!n) return null; s.ammo[c] -= n; return { k: 7 + c, n }; } if (i < 9) { if (!s.heal[i - 6]) return null; s.heal[i - 6]--; return { k: 10 + i - 6, n: 1 }; } if (i === 9 && s.gren) { s.gren = 0; return { k: 24, n: 1 }; } if (i === 10 && s.smoke) { s.smoke = 0; return { k: 25, n: 1 }; } return null; }
export function bodyLoot(s) { const L = [], bag = []; for (let i = 0; i < 2; i++) if (s.guns[i]) L.push({ k: s.guns[i].g, n: 1, gun: s.guns[i] }); for (let c = 0; c < 3; c++) if (s.ammo[c]) bag.push({ k: 7 + c, n: s.ammo[c] }); for (let h = 0; h < 3; h++) for (let q = 0; q < s.heal[h]; q++) bag.push({ k: 10 + h, n: 1 });
  if (s.helm && s.helmP > 0) bag.push({ k: 12 + s.helm, n: 1, p: s.helmP }); if (s.vest > 1) bag.push({ k: 14 + s.vest, n: 1, p: s.vestP }); if (s.bag) bag.push({ k: 17 + s.bag, n: 1 }); if (s.gren) bag.push({ k: 24, n: 1 }); if (s.smoke) bag.push({ k: 25, n: 1 }); if (bag.length) L.push({ k: 26, n: bag.length, bag }); return L; }
