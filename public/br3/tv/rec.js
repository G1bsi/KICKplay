/* ══════════════════════════════════════════════════════════════
   tv/rec.js — запис матчу, що росте наживо: його пише сервер, а показ іде за ним на 7 с позаду. Тому режисер знає ці 7 секунд наперед, а рух можна згладити «з майбутнього» —
   рівніше, ніж будь-що намальоване наживо. Без DOM і three: той самий файл у сторінці стріму й у перевірках.

   const rec = createRec({ W, Y })                  W — loadWorld(...) після addReserve(W, Y), інакше номери запасних речей ні на що не вказують
     rec.match(m)  rec.json(m)  rec.bin(Uint8Array)  усе, що прийшло сокетом /ws/br3, просто сюди: JSON (match можна й через json), двійкове — у bin (кадри HOST і пачки PACK)
     rec.id, rec.tick                                для повторного привітання: hello{ role:'host', match: rec.id, tick: rec.tick }
     rec.edge   до якої секунди матчу відомо ВСЕ;   rec.over — секунда, коли матч вирішився, або −1;   rec.result — повідомлення result
   Час усюди — секунди матчу (такт / 30), t може йти як завгодно, і назад теж (повтори): усе — чиста функція часу.
     rec.rows(t, rows, ids) → n                      рядки V.rows (SPEC 11.1) для render/soldiers.js: живі й ті, хто впав не давніше 3 с
     rec.pos(id, t, o) → bool                        x y z yaw pitch vx vz stance aim lean air act gun hp (o — свій об'єкт); false — його ще або вже нема
     rec.eyes(id, t, st, me) → bool                  те саме очима бійця: st — вхід view/bodycam.js, me — руки V.self. Ствол у мить кожного пострілу дивиться рівно туди, куди полетіла куля
     rec.events(t0, t1, cb)                          події з t0 < t ≤ t1 за часом: cb(код EV.*, t, E, o) — рядок E[o] код, E[o + 1 …] поля, останнє — такт: точно як у core/wire.js
     rec.play(t0, t1, on)                            ті самі події викликами on.shot die hurt door threw boom land healed warn crate stage — назви й аргументи як в E із view/game.js; назад у часі й через стрибок понад 1 с — нічого
     rec.shots(id, t0, t1, cb)                       постріли одного бійця: cb(t, yaw, pitch, g, supp, номер)
     rec.view(t, V)                                  увесь світ кадру: V.t rows ids n doors items smokes crates zone (V.cam має бути вже свіжою: речі беруться довкола неї)
     rec.zone(t, q)  rec.doors(t, out)  rec.smokes(t, out)  rec.alive(t)  rec.people(t)  rec.kills(id, t)  rec.dieAt[id]  rec.hp(id, t)  rec.gun(id, t)  rec.way(id) → Float32Array x,z кожні 1,5 с
     rec.names[id] = { id, nick, plat, kind, mark, cell }     rec.dead — [{ t, id, by, g, dist, x, y, z }] за часом     rec.stages — кола зони, які вже оголошено
     rec.drops [{ id, x, z, y, t0, t1 }] — вантажі     rec.shells [{ x, z, t0, t1, t2 }] — обстріли (попередження, початок, кінець)

   const clock = createClock(rec, { delay: 7 })      годинник показу:  t = clock.step(dt)   іде за сервером, наздоганяє не швидше ніж на 6 %, коли даних нема — чекає;   clock.pause(bool)

   Як це влаштовано. Кадри сервера (15/с, хто біжить рівно — рідше, хто стоїть — зовсім ні) розкладаються на рівні вузли по 1/15 с; положення й кути згладжено симетрично (отже, без запізнення),
   між вузлами — плавна крива. Поза, приціл і нахил переходять стільки, скільки в судді, і рівно тоді: ознака «цілиться» вмикається на половині підйому зброї, тож підйом починаємо на пів ходу раніше.
   ══════════════════════════════════════════════════════════════ */
import { makeReader, eachPack, MSG, EV, EW, CHUTE, DROPPED } from '../core/wire.js';
import { FIST, GUNS, ZERO, SMOKE, HEAL, MOVE, TIME, EVENTS, zoneU } from '../core/rules.js'; import { HAND } from '../core/guns.js'; import { dropH } from '../core/move.js';
const { min, max, abs, floor, sin, cos, exp, sqrt, PI } = Math, TAU = PI * 2, wrap = a => a - TAU * floor((a + PI) / TAU), cl = (v, a, b) => v < a ? a : v > b ? b : v, ss = x => { x = cl(x, 0, 1); return x * x * (3 - 2 * x); };
export const KH = 15, TK = 2, BODY = 3;                                                        // вузлів на секунду, тактів на вузол, скільки секунд лежить тіло
const RN = 32, LAG = 4, QUIET = 16;                                                            // кільце сирих вузлів; на стільки вузлів готове відстає від сирого; за стільки тактів мовчання точно відомо, що боєць стоїть
const STRIDE = (v, s) => s > 1.5 ? 1.15 : s > .5 ? 1.3 + .45 * cl(v / 2.4, 0, 1) : v < 2.6 ? 1.2 + .5 * cl(v / 2.4, 0, 1) : v < 4.7 ? 1.75 + 1.4 * (v - 2.6) / 2.1 : 3.15 + .65 * cl((v - 4.7) / 1.6, 0, 1);   // як stride у view/bodycam.js
const box = (bits, o, k, k0, n, w) => { let s = 0; const a = k - w, b = k + w; for (let j = a; j <= b; j++) s += bits[o + (j < k0 ? k0 : j > n ? n : j)] ? (j === a || j === b ? .5 : 1) : 0; return s / (2 * w); };

export function createRec(o) { const W = o.W || o;
  const R = makeReader(W.hAt, W.doors.length), rec = { id: null, tick: 0, edge: 0, result: null, over: -1, test: false, seed: 0, area: null, n: 0, who: [], dead: [], dieAt: new Float64Array(256), drops: [], shells: [], stages: [], smokeL: [], reader: R, ver: 0 };
  let N = 0, CAP = 0, X, Y, Z, YA, PT, PH, ST, AM, LN, ACT, GUN, GEAR, HP, AIR, BA, BL, BS, A0, A1;                       // [id · CAP + вузол]
  const k0 = new Int32Array(256), rn = new Int32Array(256), bn = new Int32Array(256), lt = new Int32Array(256), last = new Float64Array(256 * 6), now = new Uint8Array(256 * 8), raw = new Float64Array(256 * RN * 5);
  // події: рядки по EW чисел за часом; коди HOST із core/wire.js
  let E = new Float64Array(EW * 4096), ne = 0; const ET = i => E[i * EW + EW - 1] / 30;
  const sh = Array.from({ length: 256 }, () => ({ t: [], y: [], p: [], g: [], u: [], n: [] })), hurt = Array.from({ length: 256 }, () => []), full = Array.from({ length: 256 }, () => []), kl = Array.from({ length: 256 }, () => []), sb = Array.from({ length: 256 }, () => ({ t: [], n: [] }));      // sb — удари кулаком

  function begin(m) {
    rec.id = m.id; rec.test = !!m.test; rec.seed = m.shotSeed || 0; rec.area = m.area ? { x: m.area[0], y: m.area[1], w: m.area[2], h: m.area[3] } : null; rec.result = null; rec.over = -1; rec.tick = 0; rec.edge = 0; rec.ver++; R.reset(); ne = 0;
    N = m.names.length; rec.n = N; rec.names = rec.who = m.names.map(([id, nick, mark, plat, kind, cell]) => ({ id, nick, plat: plat || '', kind, mark, cell, marks: [] })); rec.dead.length = rec.drops.length = rec.shells.length = rec.stages.length = rec.smokeL.length = 0; rec.dieAt.fill(Infinity);
    const cap = 700 * KH, Q = N * cap; if (!X || Q > X.length) { X = new Float32Array(Q); Y = new Float32Array(Q); Z = new Float32Array(Q); YA = new Float32Array(Q); PT = new Float32Array(Q); PH = new Float32Array(Q); ST = new Float32Array(Q); AM = new Float32Array(Q); LN = new Float32Array(Q); ACT = new Uint8Array(Q); GUN = new Uint8Array(Q); GEAR = new Uint8Array(Q); HP = new Uint8Array(Q); AIR = new Uint8Array(Q); BA = new Uint8Array(Q); BL = new Int8Array(Q); BS = new Uint8Array(Q); A0 = new Uint16Array(Q); A1 = new Uint16Array(Q); } else { A0.fill(0); A1.fill(0); }
    CAP = cap; k0.fill(-1); rn.fill(0); bn.fill(0); for (const s of sh) for (const k in s) s[k].length = 0; for (const s of sb) s.t.length = s.n.length = 0; for (const a of [hurt, full, kl]) for (const l of a) l.length = 0;
    // двері: стан на початку запису; речі: місце кожної й що там лежить
    D0.fill(0); if (m.doors) { const b = typeof m.doors === 'string' ? Uint8Array.from(atob(m.doors), c => c.charCodeAt(0)) : m.doors; for (let i = 0; i < D0.length; i++) D0[i] = b[1 + (i >> 2)] >> (i & 3) * 2 & 3; } DL.fill(-1); dn = da = 0; moved.length = 0; fresh = true;
    slot.clear(); inn = ia = sn = 0; for (const q of m.items || []) put(q[0], q[1], q[2], q[3], q[4], q[5]);
    for (const d of m.dead || []) { const t = d[5] / 30; rec.dieAt[d[0]] = t; rec.dead.push({ t, id: d[0], by: d[2], g: d[3], dist: d[4], x: NaN, y: NaN, z: NaN }); if (d[2] >= 0 && d[2] !== d[0]) kl[d[2]].push(t); } }

  /* ── кадр → сирі вузли. Між R.since і тактом кадру боєць рухався рівно, до R.since стояв; поза, зброя й здоров'я міняються саме в кадрі ── */
  const rawAt = (id, k, u, B) => { const q = (id * RN + (k & RN - 1)) * 5, a = id * 6; for (let f = 0; f < 5; f++) raw[q + f] = u >= 0 ? last[a + f] + (B[f] - last[a + f]) * u : last[a + f]; };
  const flat = (id, k) => { const o = id * CAP + k, q = id * 8, s = now[q], act = now[q + 1]; ACT[o] = act; GUN[o] = now[q + 2]; GEAR[o] = now[q + 3]; HP[o] = now[q + 4]; AIR[o] = now[q + 5] ? k * TK < CHUTE ? 2 : lt[id] < CHUTE ? 0 : 1 : 0; BA[o] = now[q + 6]; BL[o] = now[q + 7] - 1; BS[o] = s; const p = k > k0[id]; if (!act) { A0[o] = 0; if (p && ACT[o - 1]) shut(id, k); } else if (p && ACT[o - 1] === act) A0[o] = A0[o - 1]; else { if (p && ACT[o - 1]) shut(id, k); A0[o] = k; } };
  const shut = (id, k) => { const b = id * CAP, a = A0[b + k - 1]; for (let j = a; j < k; j++) A1[b + j] = k; if (ACT[b + a] === 1) { const g = GUN[b + a], L = GUNS[g] ? GUNS[g].rel / TK : 30; if (g === 5 || k - a > L * .85) full[id].push(k / KH); } };                       // дія скінчилась на вузлі k: тепер відома її справжня довжина
  const B5 = [0, 0, 0, 0, 0];
  function hold(id, upto) { let k = rn[id]; for (; k * TK <= upto && k < CAP; k++) { rawAt(id, k, -1); flat(id, k); } rn[id] = k; }
  function state(id) { const at = R.at[id], a = id * 6, q = id * 8, up = R.air[id] && at < CHUTE; B5[0] = R.x[id]; B5[2] = R.z[id]; B5[1] = up ? max(W.hAt(B5[0], B5[2]), W.deckAt(B5[0], B5[2])) + dropH(at) : R.y[id]; B5[4] = R.pitch[id];
    if (k0[id] < 0) { k0[id] = rn[id] = Math.ceil(at / TK); bn[id] = k0[id]; B5[3] = wrap(R.yaw[id]); } else { B5[3] = last[a + 3] + wrap(R.yaw[id] - last[a + 3]); const s = max(lt[id], R.since[id]); hold(id, s); const T = at - s, far = abs(B5[0] - last[a]) + abs(B5[2] - last[a + 2]) > 4 + T * .5; let k = rn[id]; for (; k * TK < at && k < CAP; k++) { rawAt(id, k, far ? -1 : (k * TK - s) / T, B5); flat(id, k); } rn[id] = k; }
    for (let f = 0; f < 5; f++) last[a + f] = B5[f]; lt[id] = at; now[q] = R.stance[id]; now[q + 1] = R.act[id]; now[q + 2] = R.gun[id]; now[q + 3] = R.helm[id] + 4 * R.vest[id] + 16 * R.bag[id]; now[q + 4] = R.hp[id]; now[q + 5] = R.air[id]; now[q + 6] = R.aim[id]; now[q + 7] = R.lean[id] + 1; }

  /* ── сирі вузли → готові: місце — вікном 7 вузлів, кути — 5 (у прицілі 3), кроки — за пройденим шляхом ── */
  const K7 = [.02, .11, .22, .30, .22, .11, .02], K5 = [.0625, .25, .375, .25, .0625], K3 = [.25, .5, .25];
  function bake(id, to) { const o = id * CAP, a0 = k0[id], top = rn[id] - 1, q = id * RN;
    for (let k = bn[id]; k <= to; k++) { const i = o + k, pick = (f, K, h) => { let s = 0; for (let j = -h; j <= h; j++) { let m = k + j; if (m < a0) m = a0; else if (m > top) m = top; if (k - m > RN - LAG - 2) m = k; s += K[j + h] * raw[(q + (m & RN - 1)) * 5 + f]; } return s; }, g = GUN[i], aim = BA[i];
      X[i] = pick(0, K7, 3); Y[i] = pick(1, K7, 3); Z[i] = pick(2, K7, 3); YA[i] = aim ? pick(3, K3, 1) : pick(3, K5, 2); PT[i] = aim ? pick(4, K3, 1) : pick(4, K5, 2);
      AM[i] = box(BA, o, k, a0, top, cl(Math.round((g && GUNS[g] ? GUNS[g].ads : 8) / 2 / TK), 1, LAG)); { let s = 0; for (let j = -2; j <= 2; j++) { const m = cl(k + j, a0, top); s += BL[o + m] * (j === -2 || j === 2 ? .5 : 1); } LN[i] = s / 4; }
      if (k === a0) { PH[i] = 0; ST[i] = BS[i]; } else { const vx = X[i] - X[i - 1], vz = Z[i] - Z[i - 1], d = sqrt(vx * vx + vz * vz); PH[i] = PH[i - 1] + (AIR[i] || d < .01 ? 0 : d / STRIDE(d * KH, ST[i - 1])); const w = BS[i] - ST[i - 1], m = 1 / KH / .28; ST[i] = ST[i - 1] + (w > m ? m : w < -m ? -m : w); } }
    if (to >= bn[id]) bn[id] = to + 1; }

  /* ── події кадру: у спільний список за часом (постріл міг статись на 1–3 такти раніше за сусідів) ── */
  function take() { const L = R.ev; for (let o = 0; o < R.ne * EW; o += EW) { const t = L[o + EW - 1] / 30, c = L[o]; if (ne * EW + EW > E.length) { const b = new Float64Array(E.length * 2); b.set(E); E = b; } let i = ne; while (i > 0 && ET(i - 1) > t) i--; if (i < ne) E.copyWithin((i + 1) * EW, i * EW, ne * EW); for (let f = 0; f < EW - 1; f++) E[i * EW + f] = L[o + f]; E[i * EW + EW - 1] = L[o + EW - 1]; ne++; const a = L[o + 1], b = L[o + 2];
      switch (c) {
        case EV.SHOT: { const s = sh[a]; let j = s.t.length; while (j > 0 && s.t[j - 1] > t) j--; s.t.splice(j, 0, t); s.y.splice(j, 0, L[o + 6]); s.p.splice(j, 0, L[o + 7]); s.g.splice(j, 0, b); s.u.splice(j, 0, L[o + 4]); s.n.splice(j, 0, L[o + 5]); break; }
        case EV.STAB: { const s = sb[a]; if (s) { s.t.push(t); s.n.push(b); } break; }
        case EV.DMG: if (hurt[b]) hurt[b].push(t); break;
        case EV.DIE: { rec.dieAt[a] = t; const q = a * 6; let k = rec.dead.find(d => d.id === a); if (!k) { rec.dead.push(k = { t, id: a, by: b, g: L[o + 3], dist: L[o + 4], x: 0, y: 0, z: 0 }); if (b >= 0 && b !== a) kl[b].push(t); } k.t = t; k.x = last[q]; k.y = last[q + 1]; k.z = last[q + 2]; hold(a, L[o + EW - 1]); break; }
        case EV.DOOR: door(t, a, b); break; case EV.ITEM: thing(t, a, b, L[o + 3], L[o + 4], L[o + 5], L[o + 6]); break; case EV.KIND: { const w = rec.who[a]; if (w) { w.marks.push([t, b]); w.mark = b; } break; }
        case EV.BOOM: if (a === 2) rec.smokeL.push({ t: t - L[o + 5], x: b, y: L[o + 3], z: L[o + 4] }); break;
        case EV.WARN: rec.shells.push({ x: a, z: b, t0: t, t1: t + L[o + 3], t2: t + L[o + 3] + EVENTS.shell.dur }); break;
        case EV.CRATE: rec.drops.push({ id: a, x: b, z: L[o + 3], y: W.floorAt(b, L[o + 3], 400, 400), t0: t, t1: t + L[o + 4] }); break; } } }

  /* ── двері й речі: журнал змін, який можна гортати в обидва боки ── */
  const ND = W.doors.length, D0 = new Uint8Array(ND), DL = new Int32Array(ND), DT = [], DD = [], DS = [], DP = []; let dn = 0, da = 0, fresh = true; const moved = [];   // DL — остання застосована зміна дверей
  const door = (t, d, s) => { let p = -1; for (let i = dn - 1; i >= 0; i--) if (DD[i] === d) { p = i; break; } DT[dn] = t; DD[dn] = d; DS[dn] = s; DP[dn] = p; dn++; }, leaf = s => s === 2 ? 1 : s === 1 ? -1 : 0;
  rec.doors = (t, out) => { if (fresh) { fresh = false; for (let i = 0; i < ND; i++) out[i] = leaf(D0[i]); } moved.length = 0; while (da < dn && DT[da] <= t) { DL[DD[da]] = da; moved.push(DD[da]); da++; } while (da > 0 && DT[da - 1] > t) { da--; DL[DD[da]] = DP[da]; moved.push(DD[da]); } for (let i = da - 1; i >= 0 && t - DT[i] < .5; i--) moved.push(DD[i]);
    for (let j = 0; j < moved.length; j++) { const d = moved[j], i = DL[d]; if (i < 0) { out[d] = leaf(D0[d]); continue; } const a = leaf(DP[i] < 0 ? D0[d] : DS[DP[i]]); out[d] = a + (leaf(DS[i]) - a) * ss((t - DT[i]) / .34); } return out; };
  /* чи відчинено (0|1|2) — для променів режисера; свій курсор, щоб не заважати показу */
  rec.doorBits = () => { const o = Uint8Array.from(D0); let a = 0; return t => { while (a < dn && DT[a] <= t) o[DD[a]] = DS[a], a++; while (a > 0 && DT[a - 1] > t) { a--; o[DD[a]] = DP[a] < 0 ? D0[DD[a]] : DS[DP[a]]; } return o; }; };
  let D1 = null; rec.doors01 = t => (D1 && D1.v === rec.ver ? D1 : (D1 = Object.assign(rec.doorBits(), { v: rec.ver })))(t);
  const slot = new Map(), sk = [], sN = [], sx = [], sy = [], sz = [], si = [], IT = [], IS = [], IK = [], IN = [], PK = [], PN = []; let sn = 0, inn = 0, ia = 0;
  function put(id, k, n, x, y, z) { let s = slot.get(id); if (s === undefined) { s = sn++; slot.set(id, s); const p = id < DROPPED ? W.points[id] : null; sx[s] = p ? p.x : x; sy[s] = p ? p.y : y; sz[s] = p ? p.z : z; si[s] = id; sk[s] = 0; sN[s] = 0; } sk[s] = k; sN[s] = n; return s; }
  function thing(t, id, k, n, x, y, z) { let s = slot.get(id); if (s === undefined) { if (!k) return; s = put(id, 0, 0, x, y, z); } IT[inn] = t; IS[inn] = s; IK[inn] = k; IN[inn] = n; inn++; }
  const things = t => { let c = 0; while (ia < inn && IT[ia] <= t) { const s = IS[ia]; PK[ia] = sk[s]; PN[ia] = sN[s]; sk[s] = IK[ia]; sN[s] = IN[ia]; ia++; c++; } while (ia > 0 && IT[ia - 1] > t) { ia--; const s = IS[ia]; sk[s] = PK[ia]; sN[s] = PN[ia]; c++; } return c; };
  let ix = 1e9, iz = 1e9, iv = -1; function items(t, V) { const c = V.cam, I = V.items; if (!I) return; if (!things(t) && iv === rec.ver && (c.x - ix) ** 2 + (c.z - iz) ** 2 < 16) return; ix = c.x; iz = c.z; iv = rec.ver; let n = 0; const top = I.k.length; for (let s = 0; s < sn && n < top; s++) { if (!sk[s]) continue; const dx = sx[s] - ix, dz = sz[s] - iz; if (dx * dx + dz * dz > 2025 || !(sx[s] === sx[s])) continue; I.k[n] = sk[s]; I.x[n] = sx[s]; I.y[n] = sy[s]; I.z[n] = sz[s]; I.yaw[n] = si[s] * 2.399 % TAU; if (I.tick) I.tick[n] = 0; n++; } I.n = n; }

  /* ── повідомлення сервера ── */
  function grow() { const e = floor((R.tick - QUIET) / TK), to = e - LAG; for (let i = 0; i < N; i++) { if (k0[i] < 0) continue; const die = rec.dieAt[i], lim = die < Infinity ? min(e, floor(die * KH)) : e; hold(i, lim * TK); const b = min(rn[i] - 1, die < Infinity && lim < e ? rn[i] - 1 : to); if (b >= bn[i]) bake(i, b); } rec.edge = max(0, to / KH); rec.tick = R.tick; }
  function frame(b) { if (R.read(b) !== MSG.HOST) return; for (let q = 0; q < R.n; q++) state(R.ids[q]); if (R.ne) take(); }
  rec.bin = b => { if (!rec.id && rec.id !== 0) return; if (b[0] === MSG.PACK) eachPack(b, frame); else frame(b); grow(); };
  rec.match = begin; rec.json = m => { switch (m.t) { case 'match': begin(m); break; case 'zone': { const k = m.k < 0 ? 0 : m.k + 1; rec.stages[k] = m; break; } case 'result': rec.result = m; rec.over = m.tick ? m.tick / 30 : R.tick / 30; break; case 'names': for (const [id, nick, mark] of m.list || []) if (rec.who[id]) { rec.who[id].nick = nick; rec.who[id].mark = mark; } break; } };
  /* сервер замовк після кінця матчу: останні кадри вже не прийдуть, тож дочитуємо те, що є */
  rec.finish = () => { if (rec.id == null) return; R.tick += QUIET + LAG * TK + 2; grow(); };

  /* ── вибірка в мить t ── */
  const has = id => id >= 0 && id < N && k0[id] >= 0 && bn[id] > k0[id];
  const herm = (A, i, u, a, b) => { const p0 = A[i], p1 = A[i + b], m0 = a ? (p1 - A[i - 1]) / 2 : p1 - p0, m1 = b ? (A[i + 1 + (i + 2 <= HI ? 1 : 0)] - p0) / 2 : 0, u2 = u * u, u3 = u2 * u; return b ? (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * p1 + (u3 - u2) * m1 : p0; }; let HI = 0;   // HI — останній готовий вузол цього бійця
  const S = { i: 0, u: 0, a: 0, b: 0, k: 0 };
  const seek = (id, t) => { const o = id * CAP, d = rec.dieAt[id]; if (d < t) t = d; let f = t * KH; const lo = k0[id], hi = bn[id] - 1; f = f < lo ? lo : f > hi ? hi : f; const k = min(floor(f), hi); HI = o + hi; S.k = k; S.i = o + k; S.u = f - k; S.a = k > lo ? 1 : 0; S.b = k < hi ? 1 : 0; return S.i; };
  const mixA = (A, i, u, b) => b ? A[i] + (A[i + 1] - A[i]) * u : A[i], velo = (A, i, a, b) => { const l = a ? i - 1 : i, r = i + b; return r > l ? (A[r] - A[l]) / (r - l) * KH : 0; };
  const nominal = (act, g, long) => act === 1 ? (GUNS[g] ? GUNS[g].rel : 60) / 30 : act === 2 ? (long ? HEAL.med.t : HEAL.band.t) / 30 : act === 3 ? MOVE.vault / 30 : act === 4 ? MOVE.window / 30 : act === 7 ? HAND.pick / 30 : act === 6 ? (HAND.draw[g] || 14) / 30 : .5;
  /* частка дії 0…1: коли вона дійшла до кінця — за справжньою довжиною; дробовик заряджає по набою, підбирання йдуть одне за одним */
  const actAt = (i, k, t) => { const act = ACT[i]; if (!act) return 0; const a = A0[i], b = A1[i], g = GUN[i], q = t - a / KH, real = b ? (b - a) / KH : 0; let L = nominal(act, g, real > 3.4); if (act === 5) { const n = (HAND.pull + HAND.toss) / 30, w = min(HAND.pull / 30, q); return cl(real ? max(w, n - real + q) / n : w / n, 0, 1); } if (act === 1 && g === 5 || act === 7) { const f = q / L; return b && real - q < .02 ? 1 : f - floor(f); } if (real && (act > 2 || real > L * .9)) L = real; return cl(q / L, 0, 1); };
  const after = (l, t) => { let a = 0, b = l.length; while (a < b) { const m = a + b >> 1; if (l[m] <= t) a = m + 1; else b = m; } return a; };                          // скільки елементів ≤ t
  rec.has = (id, t) => has(id) && t >= k0[id] / KH && t < rec.dieAt[id]; rec.last = id => has(id) ? (bn[id] - 1) / KH : -1;
  rec.pos = (id, t, o) => { if (!has(id)) return false; const i = seek(id, t), { u, a, b } = S; o.x = herm(X, i, u, a, b); o.y = herm(Y, i, u, a, b); o.z = herm(Z, i, u, a, b); o.yaw = herm(YA, i, u, a, b); o.pitch = herm(PT, i, u, a, b); const v0 = velo(X, i, a, b), w0 = velo(Z, i, a, b); if (b) { const c = i + 2 <= HI ? 1 : 0; o.vx = v0 + (velo(X, i + 1, 1, c) - v0) * u; o.vz = w0 + (velo(Z, i + 1, 1, c) - w0) * u; } else { o.vx = v0; o.vz = w0; } o.stance = mixA(ST, i, u, b); o.aim = mixA(AM, i, u, b); o.lean = mixA(LN, i, u, b); o.air = AIR[i]; o.act = ACT[i]; o.gun = GUN[i]; o.hp = HP[i]; o.gear = GEAR[i]; o.dead = t - rec.dieAt[id]; if (o.dead >= 0) o.vx = o.vz = 0; return t >= k0[id] / KH && !(o.dead > BODY); };
  /* швидкий погляд режисера: лише місце, без згладжування */
  rec.xyz = (id, t, o) => { if (!has(id)) return false; const i = seek(id, t), { u, b } = S; o.x = mixA(X, i, u, b); o.y = mixA(Y, i, u, b); o.z = mixA(Z, i, u, b); o.yaw = mixA(YA, i, u, b); o.pitch = mixA(PT, i, u, b); o.stance = ST[i]; o.aim = AM[i]; o.gun = GUN[i]; o.act = ACT[i]; o.air = AIR[i]; o.hp = HP[i]; return true; };
  rec.hp = (id, t) => has(id) ? t >= rec.dieAt[id] ? 0 : HP[seek(id, t)] : 0; rec.gun = (id, t) => has(id) ? GUN[seek(id, t)] : 0;
  const P = { x: 0, y: 0, z: 0 };
  rec.rows = (t, rows, ids) => { let n = 0; for (let id = 0; id < N; id++) { const die = rec.dieAt[id]; if (!has(id) || t < k0[id] / KH || t - die > BODY) continue; if (!rec.pos(id, t, P)) continue; const o = n * 20, i = S.i, k = S.k, sn = sin(P.yaw), c = cos(P.yaw), dead = t >= die, s = sh[id].t, j = after(s, t), h = after(hurt[id], t);
    rows[o] = P.x; rows[o + 1] = P.y; rows[o + 2] = P.z; rows[o + 3] = wrap(P.yaw); rows[o + 4] = P.pitch; rows[o + 5] = P.vx * sn + P.vz * c; rows[o + 6] = -P.vx * c + P.vz * sn; const ph = mixA(PH, i, S.u, S.b); rows[o + 7] = ph - floor(ph); rows[o + 8] = P.stance; rows[o + 9] = dead ? 0 : AIR[i]; rows[o + 10] = dead ? 0 : ACT[i]; rows[o + 11] = dead ? 0 : actAt(i, k, t); rows[o + 12] = GUN[i]; const kn = GUN[i] === FIST.g ? after(sb[id].t, t) : -1; rows[o + 13] = kn < 0 ? P.aim : kn ? sb[id].n[kn - 1] & 1 : 0; rows[o + 14] = P.lean; rows[o + 15] = GEAR[i] + (dead ? 0 : 64 * sort(id, i, t)); rows[o + 16] = (id * 7 & 3) + 4 * (id % 25); rows[o + 17] = dead ? t - die : -1; rows[o + 18] = kn > 0 ? min(99, t - sb[id].t[kn - 1]) : j && kn < 0 ? min(99, t - s[j - 1]) : 99; rows[o + 19] = h ? min(99, t - hurt[id][h - 1]) : 99; ids[n++] = id; } return n; };

  /* ── очі бійця ── */
  const Q = {}, kick = { y: 0, p: 0 };
  /* на скільки ствол відхилився від прицілу (віддача, коливання): у мить пострілу відомо точно, між пострілами — плавно, після останнього — гасне, як віддача в судді */
  function barrel(id, t, yaw, pitch, out) { const s = sh[id], j = after(s.t, t), err = i => { const g = s.g[i]; rec.pos(id, s.t[i], Q); out.a = wrap(s.y[i] - Q.yaw); out.b = s.p[i] - ZERO[g] - Q.pitch; }; let y = 0, p = 0; if (j) { err(j - 1); const d = t - s.t[j - 1]; let w = exp(-d / .27); y = out.a; p = out.b; if (j < s.t.length && s.t[j] - s.t[j - 1] < .7) { err(j); const u = ss(d / (s.t[j] - s.t[j - 1])); y += (out.a - y) * u; p += (out.b - p) * u; w = 1; } y *= w; p *= w; } if (j < s.t.length && s.t[j] - t < .22 && !(j && s.t[j] - s.t[j - 1] < .7)) { const u = ss(1 - (s.t[j] - t) / .22); err(j); y += (out.a - y) * u; p += (out.b - p) * u; } out.y = cl(y, -.3, .3); out.p = cl(p, -.3, .3); return out; }
  rec.barrel = (id, t, o) => { rec.pos(id, t, Q); return barrel(id, t, 0, 0, o); };
  rec.eyes = (id, t, st, me) => { if (!rec.pos(id, t, P)) return false; const i = S.i, k = S.k, act = P.dead >= 0 ? 0 : ACT[i], at = actAt(i, k, t), g = GUN[i], sn = sin(P.yaw), c = cos(P.yaw), s = sh[id], j = after(s.t, t), ph = mixA(PH, i, S.u, S.b); barrel(id, t, 0, 0, kick);
    st.x = P.x; st.y = P.y; st.z = P.z; st.yaw = wrap(P.yaw); st.pitch = P.pitch; st.dY = kick.y; st.dP = kick.p; st.gx = NaN; st.fwd = P.vx * sn + P.vz * c; st.right = -P.vx * c + P.vz * sn; const v = sqrt(P.vx * P.vx + P.vz * P.vz); st.sprint = st.fwd > 5.2 && !act ? 1 : 0; st.stance = P.stance; st.lean = P.lean; st.air = AIR[i]; st.aimT = P.aim; st.g = g; st.x3 = false; st.act = act; st.actT = at; st.dead = P.dead >= 0 ? P.dead : -1; st.lookY = st.lookP = 0; if (act === 3 || act === 4) st.fwd = st.right = 0; st.phase = ph - floor(ph);
    if (me) { me.g = g; me.dot = me.x3 = me.grip = 0; me.supp = j && s.g[j - 1] === g ? s.u[j - 1] : 0; me.aimT = P.aim; me.act = act; me.actT = at; me.actK = act === 2 && A1[i] && A1[i] - A0[i] > 3.4 * KH ? 1 : 0; me.speed = v; me.stance = P.stance; me.air = AIR[i]; me.bag = GEAR[i] >> 4; me.helm = GEAR[i] & 3; me.hide = P.dead >= 0; me.nade = act === 5 ? thrown(id, t) : 0; me.flash = me.shotT = j ? min(9, t - s.t[j - 1]) : 9; me.swapT = act === 6 ? at : 1; me.blocked = 0;
      if (g && GUNS[g]) { let n = 0, from = -1; const f = full[id], q = after(f, t); if (q) from = f[q - 1]; for (let z = j - 1; z >= 0 && s.g[z] === g && s.t[z] > from; z--) n++; me.mag = cl(GUNS[g].mag - n % (GUNS[g].mag + 1), 0, GUNS[g].mag); me.chamber = me.mag > 0 ? 1 : 0; } else me.mag = 0; if (g === FIST.g) { const n = after(sb[id].t, t); me.flash = me.shotT = n ? min(9, t - sb[id].t[n - 1]) : 9; me.kickN = n ? sb[id].n[n - 1] : 0; me.aimT = st.aimT = 0; } } return true; };
  /* що в руці (rig.js, r[15] >> 6): 2 — димова чи напій, 1 — аптечка, 0 — граната, бинт. Напій від бинта відрізняє здоров'я: бинт вище 75 не береться */
  const sort = (id, i, t) => { const act = ACT[i]; if (act === 5) return thrown(id, t) === 2 ? 2 : 0; if (act !== 2) return 0; const l = A1[i] ? (A1[i] - A0[i]) / KH : 0; return l > 3.4 ? 1 : HP[i] >= HEAL.band.max ? 2 : 0; };
  const thrown = (id, t) => { for (let i = find(t - .8); i < ne && ET(i) < t + .8; i++) if (E[i * EW] === EV.THROW && E[i * EW + 1] === id) return E[i * EW + 2]; return 1; };
  rec.shots = (id, t0, t1, cb) => { const s = sh[id]; for (let j = after(s.t, t0); j < s.t.length && s.t[j] <= t1; j++) cb(s.t[j], s.y[j], s.p[j], s.g[j], s.u[j], s.n[j]); }; rec.shotN = (id, t0, t1) => after(sh[id].t, t1) - after(sh[id].t, t0); rec.hurts = (id, t0, t1) => after(hurt[id], t1) - after(hurt[id], t0); rec.lastShot = (id, t) => { const j = after(sh[id].t, t); return j ? sh[id].t[j - 1] : -99; }; rec.nextShot = (id, t) => { const j = after(sh[id].t, t); return j < sh[id].t.length ? sh[id].t[j] : Infinity; };

  /* ── події й лічильники ── */
  const find = t => { let a = 0, b = ne; while (a < b) { const m = a + b >> 1; if (ET(m) <= t) a = m + 1; else b = m; } return a; };
  rec.events = (t0, t1, cb) => { for (let i = find(t0); i < ne; i++) { const t = ET(i); if (t > t1) break; cb(E[i * EW], t, E, i * EW); } }; rec.count = () => ne; rec.each = (i, cb) => { for (; i < ne; i++) cb(E[i * EW], ET(i), E, i * EW); return ne; };
  rec.alive = t => { let n = N; for (let i = 0; i < N; i++) if (rec.dieAt[i] <= t) n--; return n; }; rec.people = t => { let n = 0; for (let i = 0; i < N; i++) if (rec.who[i].kind !== 2 && rec.dieAt[i] > t) n++; return n; }; rec.kills = (id, t) => kl[id] ? after(kl[id], t) : 0;
  rec.markAt = (id, t) => { const w = rec.who[id]; if (!w) return 0; let m = w.marks.length ? null : w.mark; for (const [q, v] of w.marks) { if (q <= t) m = v; } return m == null ? w.kind === 2 ? 2 : 3 : m; };

  rec.way = id => { if (!has(id)) return new Float32Array(0); const L = []; const e = min(rec.last(id), rec.dieAt[id]); for (let t = k0[id] / KH; t < e; t += 1.5) { const i = seek(id, t); L.push(X[i], Z[i]); } const i = seek(id, e); L.push(X[i], Z[i]); return Float32Array.from(L); };
  const WHY = ['left', 'fall', 'shell', 'zone'], none = () => {};
  rec.play = (a, b, on) => { if (!(b > a) || b - a > 1) return; const c = rec.circle(a, b); if (c && on.stage) on.stage(c.k); rec.events(a, b, (k, t, L, o) => { switch (k) {
    case EV.SHOT: (on.shot || none)(L[o + 1], L[o + 2], L[o + 5], L[o + 6], L[o + 7], L[o + 4], t, 0); break; case EV.STAB: (on.stab || none)(L[o + 1], L[o + 2], t); break; case EV.DIE: (on.die || none)(L[o + 1], L[o + 2] < 0 ? -1 : L[o + 2], L[o + 3], L[o + 4], L[o + 2] < 0 ? WHY[L[o + 2] + 4] : L[o + 3] === 7 ? 'nade' : ''); break; case EV.DMG: (on.hurt || none)(L[o + 2], L[o + 1], L[o + 3], L[o + 5], L[o + 4]); break;
    case EV.DOOR: (on.door || none)(L[o + 1], L[o + 2]); break; case EV.THROW: (on.threw || none)(L[o + 1], L[o + 2], L[o + 3], L[o + 4], L[o + 5], L[o + 6], L[o + 7], L[o + 8]); break; case EV.BOOM: (on.boom || none)(L[o + 1], L[o + 2], L[o + 3], L[o + 4], L[o + 5]); break;
    case EV.LAND: (on.land || none)(L[o + 1]); break; case EV.HEAL: (on.healed || none)(L[o + 1]); break; case EV.WARN: (on.warn || none)(L[o + 1], L[o + 2], L[o + 3]); break; case EV.CRATE: (on.crate || none)(L[o + 1], L[o + 2], L[o + 3], L[o + 4]); break; } }); };

  /* ── світ довкола ── */
  const Z0 = {}; rec.zone = (t, q = Z0) => { const L = rec.stages; let z = null; for (let k = L.length - 1; k > 0 && !z; k--) { if (!L[k]) continue; let p = k - 1; while (p > 0 && !L[p]) p--; const from = p > 0 ? L[p].t2 : TIME.drop; if (t >= from - 1e-6) z = L[k]; }
    if (!z) { const f = L[0] || L.find(Boolean); q.k = -1; q.on = false; q.known = q.next = q.closing = false; q.x = q.nx = f ? f.c0[0] : 500; q.z = q.nz = f ? f.c0[1] : 500; q.r = q.nr = f ? f.r0 : 760; q.left = -1; return q; }
    const u = zoneU(t - z.t1, z.t2 - z.t1); q.k = z.k; q.on = q.known = q.next = true; q.x = z.c0[0] + (z.c1[0] - z.c0[0]) * u; q.z = z.c0[1] + (z.c1[1] - z.c0[1]) * u; q.r = z.r0 + (z.r1 - z.r0) * u; q.nx = z.c1[0]; q.nz = z.c1[1]; q.nr = z.r1; q.closing = t >= z.t1 && t < z.t2; q.left = max(0, (q.closing ? z.t2 : z.t1) - t); q.dmg = z.dmg; return q; };
  /* коли на мапі з'явиться нове коло: [час, коло] у (t0, t1] */
  rec.circle = (t0, t1) => { const L = rec.stages; for (let k = 1; k < L.length; k++) { if (!L[k]) continue; const from = L[k - 1] && k > 1 ? L[k - 1].t2 : TIME.drop; if (from > t0 && from <= t1) return { t: from, k: L[k].k, z: L[k] }; } return null; };
  const SM = Array.from({ length: 24 }, () => ({ x: 0, y: 0, z: 0, r: 0, a: 0, t0: 0 }));
  rec.smokes = (t, out) => { let n = 0; for (const q of rec.smokeL) { const a = t - q.t; if (a < 0 || a > SMOKE.life || n >= SM.length) continue; const m = SM[n]; m.x = q.x; m.y = q.y + 1.1; m.z = q.z; m.t0 = q.t; m.r = SMOKE.r * ss((a + .2) / SMOKE.grow); m.a = ss((a + .1) / .35) * (1 - ss((a - SMOKE.life + 3) / 3)); out[n++] = m; } out.length = n; return out; };
  const CR = Array.from({ length: 8 }, () => ({ id: 0, x: 0, y: 0, z: 0, yaw: 0, open: false, chute: 0 }));
  rec.crates = (t, out) => { let n = 0; for (const d of rec.drops) { if (t < d.t0 || n >= CR.length) continue; const c = CR[n], a = max(0, d.t1 - t); c.id = d.id; c.x = d.x; c.z = d.z; c.y = d.y + 100 * a / max(1, d.t1 - d.t0); c.yaw = d.id * 1.7; c.chute = a > .15 ? 1 : 0; c.open = a <= 0; out[n++] = c; } out.length = n; return out; };
  rec.view = (t, V) => { V.t = t; V.n = rec.rows(t, V.rows, V.ids); rec.doors(t, V.doors); items(t, V); if (V.zone) rec.zone(t, V.zone); if (V.smokes) rec.smokes(t, V.smokes); if (V.crates) rec.crates(t, V.crates); return V; };
  return rec; }

/* ── годинник показу ── */
export function createClock(rec, { delay = 7, rush = .06 } = {}) { const want = delay - (QUIET + LAG * TK) / 30, C = { t: -1, rate: 1, wait: false, held: false, fill: true, pause: v => { C.held = !!v; }, reset: () => { C.t = -1; C.wait = false; seen = null; } }; let seen = null, gap = want;
  /* бажаний запас — want секунд до краю відомого. Край росте стрибками (кадр за кадром), тож дивимось на повільне середнє */
  C.step = dt => { if (rec.id !== seen) { seen = rec.id; C.t = -1; } if (rec.id == null) return -1; if (C.t < 0) { if (rec.edge <= 0) return -1; C.t = max(0, rec.edge - want); C.t = rec.edge < want + 2 ? 0 : C.t; gap = rec.edge - C.t; C.fill = gap < want - .3; }
    if (C.fill && rec.over < 0) { C.rate = 0; C.wait = true; gap = rec.edge - C.t; if (gap < want - .1) return C.t; C.fill = false; }                                    // перші секунди збираємо запас: показ стоїть на нулі, а не повзе
    if (C.held) { C.wait = true; return C.t; } gap += (rec.edge - C.t - gap) * min(1, dt / .8); let r = 1; const lead = rec.edge - C.t;
    if (rec.over < 0) { r = 1 + cl((gap - want) * .08, -rush, rush); if (lead < 1.2) r = max(0, min(r, (lead - .15) / 1.05)); }                                                        // даних обмаль — сповільнюємось до зупинки, а не стрибаємо
    C.wait = r < .2; C.rate = r; C.t += dt * r; return C.t; };
  return C; }
