/* core/wire.js — мова сервера й сторінок: усі двійкові повідомлення в обидва боки (SPEC 10). Без DOM, three і node — той самий файл скрізь. Байти руками більше ніхто не розбирає.
   Перший байт — тип (MSG), далі від молодшого байта до старшого. На повідомлення не створюється жодного об'єкта: усе лежить у сталих масивах.

   ── СТОРІНКА ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
   const R = makeReader(W.hAt, W.doors.length);      R.reset() — після кожного (пере)під'єднання (сторінка стріму — лише коли прийшло 'match': без нього сервер продовжує запис із того самого кадру)
   const type = R.read(new Uint8Array(ev.data));     0 — зіпсоване або незнайоме, інакше MSG.*
   SNAP  R.tick   такт сервера (30/с), якому належить знімок;  R.prev — такт попереднього знімка;  R.step — тактів між знімками (2; 3 — ворог не ближче 40 м; 4 — нікого поруч; під навантаженням ще +1)
         R.ack    останній СВІЙ такт вводу, який сервер уже виконав (його стан — у SELF);  R.lead — скільки своїх вводів чекало в черзі сервера в найгіршу мить від минулого знімка
                  (менше нуля — стільки тактів сервер вигадав сам). Тримати 1–2: менше — годинник вводу трохи прискорити (до 2 %), більше 3 — сповільнити
         R.own    { hp, vest, helm (запас міцності), mag, ammo (до зброї в руках), act, slot, inside, next (у наступному колі), ai (за мене грає ШІ), boost, blocked, needHeal }
         R.n, R.ids[k]     чиї записи прийшли саме цього разу. Стан бійця id: R.on[id] видно · R.x y z yaw pitch (м, рад) · R.stance 0|1|2 · R.air · R.aim · R.act · R.lean −1|0|1 · R.gun · R.helm · R.vest · R.bag
         R.since[id]       від якого такту рухати попередній стан до нового (до R.tick, рівномірно); раніше боєць стояв. −1 — щойно з'явився: не тягнути зі старого місця.
                           Хто стоїть, того не шлемо зовсім: «давно без записів» — це нормально, а «зник» приходить подією OUT
         R.look   { on, yaw, pitch }   точний приціл того, чиїми очима дивимось (або мій, коли грає ШІ)
   HOST  те саме для сторінки стріму: усі живі, R.hp[id], точні yaw, pitch. Хто біжить рівно, про того запис мовчить до чотирьох кадрів, а далі шле кінець прямої:
         тож малювати не ближче ніж за 12 тактів (0,4 с) до R.tick — тоді між R.since[id] і R.at[id] усе вже відоме
   SELF  R.self   ПОВНИЙ стан свого бійця після такту R.self.tick (СВІЙ такт вводу): усе, від чого залежить stepSelf, разом зі зброєю, набоями й ліками. applySelf(R.self, s) — і далі ті самі входи дають ті самі біти
   ITEMS, DOORS   приходять рядками ITEM і масивом R.door[i] = 0 зачинено | 1 відчинено | 2 відчинено в інший бік (його ж міняють події DOOR)
   PACK  кілька повідомлень разом: eachPack(u8, one => R.read(one))
   Події R.ev — рядки по EW чисел, R.ne штук:  for (let o = 0; o < R.ne * EW; o += EW) switch (R.ev[o]) …      останнє число рядка (o + EW − 1) — такт події
         SHOT id g ago supp shotNo yaw pitch · SND g supp dir dist(−1 — напрям невідомий, dir теж умовний) · HITME dir dmg zone · HIT id zone killed shotNo(граната й обстріл — 0) · DIE id by g dist (by −1 зона, −2 обстріл, −3 падіння, −4 вийшов)
         DOOR i open(0|1|2) · THROW id(−1 — не видно хто) kind x y z vx vy vz · BOOM kind x y z age (вік, с: дим міг стояти ще до того, як ми його побачили) · ITEM id k n x y z (k 0 — забрали; x = NaN — місце W.points[id]) · OUT id · LAND id · HEAL id
         LOOK yaw pitch · TRACE g ago supp x y z yaw pitch (куля пройшла поруч, стрільця не видно) · HURT id zone · STAB id no (замах кулаком) · лише стріму: DMG by id zone killed dmg · WARN x z s · CRATE id x z s · ORDER id cell · KIND id kind
         напрями dir і yaw — рад, 0 = +z, за годинниковою до +x
   Ввід: link.bin(packInput(first, seenQ, list, n)) — n (1…8) останніх вводів {b, mv, yaw, pitch}; first — свій такт першого з них; seenQ — час, яким намальовано суперників на ОСТАННЬОМУ вводі, 4 × такти сервера

   ── СЕРВЕР ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
   Q = makeQuant(); Q.take(M.S, M.tick, W.hAt)  раз на знімок — усі бійці цілими числами.   V = makeView() — що вже знає один глядач.   Усі put* пишуть у буфер b від місця o й повертають нове місце.
   putHead, putOwn, V.put(Q, id, b, o, due), V.drop(id), V.key(b, o), putEv(b, o, код, …поля рядка), putSelf, putItem, putDoors, readInput(b, len, into) → bool
   Стрім: H = makeHostView(); H.put(Q, id, b, o, next, n), H.key(b, o)      next — n наступних станів (makeQuant): хто біжить рівно, того шлемо не щоразу, а лише там, де пряма ламається */
import { PI, TAU, PMAX, uPos, qPos, uYaw, qYaw, uPit, qPit } from './num.js';
import { SELF_F32, SELF_U8, SELF_I8, SELF_U16, SELF_CM } from './move.js'; import { FIST } from './rules.js';

export const VER = 3;                                                     // версія мови: стара сторінка після оновлення сервера має перезавантажитись
export const MSG = { SNAP: 1, INPUT: 2, HOST: 3, SELF: 4, ITEMS: 6, DOORS: 7, PACK: 8 };
export const EV = { SHOT: 104, SND: 105, HITME: 106, HIT: 107, DIE: 108, DOOR: 109, THROW: 110, BOOM: 111, ITEM: 112, OUT: 113, LAND: 114, HEAL: 115, WARN: 116, CRATE: 117, ORDER: 118, KIND: 119, LOOK: 120, TRACE: 121, HURT: 122, DMG: 123, STAB: 124 };
export const EW = 10, CHUTE = 450, DROPPED = 8192;                        // чисел у рядку події; до цього такту всі «в повітрі» — під парашутами; номери речей від DROPPED — викинуті, з місцем у повідомленні
const ID = 250, EMAX = 512, DY = .05, DYC = .5;                           // бійців не більше 250; номер від 100 займає два байти: 100 або 228 (різниця), тоді сам номер; висота над землею: 5 см, під парашутом 50 см
const round = Math.round, floor = Math.floor;

/* ── поля подій. Кожна літера — одне значення рядка (великі розкладаються на кілька):
   b байт · k байт зі знаком для кодів (−1…−6, бо номери бійців не більші за 249) · i −128…127 · w u16 · p місце u16 (1,5 см) · c висота i16, см · y кут u16 · a нахил ствола i16 · d напрям u8 · v швидкість i8 × 0,15 м/с · t відстань u8 × 3 м (255 — невідомо → −1)
   G зброя + 8·тактів тому + 32·глушник · H зброя + 8·глушник · Z зона + 4·насмерть · D двері + 16384·стан · s вік, 0,1 с */
const SCH = []; SCH[104] = 'bGbya'; SCH[105] = 'Hdt'; SCH[106] = 'dbb'; SCH[107] = 'bZb'; SCH[108] = 'bkbb'; SCH[109] = 'D'; SCH[110] = 'kbpcpvvv'; SCH[111] = 'bpcps'; SCH[113] = SCH[114] = SCH[115] = 'b'; SCH[116] = 'ppb'; SCH[117] = 'kppb'; SCH[118] = SCH[119] = 'bb'; SCH[120] = 'ya'; SCH[121] = 'Gpcpya'; SCH[122] = SCH[124] = 'bb'; SCH[123] = 'kbZb';
const LEN = { b: 1, k: 1, i: 1, w: 2, p: 2, c: 2, y: 2, a: 2, d: 1, v: 1, t: 1, G: 1, H: 1, Z: 1, D: 2, s: 1 };
const SIZE = []; for (const c in SCH) SIZE[c] = [...SCH[c]].reduce((n, q) => n + LEN[q], 1);
const A = new Float64Array(EW), i16 = v => v << 16 >> 16, cap8 = v => v < 0 ? 0 : v > 255 ? 255 : round(v), cap7 = v => v < -127 ? -127 : v > 127 ? 127 : round(v), cm16 = v => { v = round(v * 100); return v < -32768 ? -32768 : v > 32767 ? 32767 : v; };

/* подія в буфер; поля — у тому самому порядку й одиницях, у яких їх віддає читач */
export function putEv(b, o, code, a0, a1, a2, a3, a4, a5, a6, a7) {
  if (code === 112) return putItem(b, o, a0, a1, a2, a3, a4, a5);
  A[0] = a0; A[1] = a1; A[2] = a2; A[3] = a3; A[4] = a4; A[5] = a5; A[6] = a6; A[7] = a7; const s = SCH[code]; b[o++] = code;
  for (let k = 0, q = 0; k < s.length; k++) { const v = A[q++]; let w; switch (s.charCodeAt(k)) {
    case 98: b[o++] = cap8(v); break; case 107: b[o++] = v < 0 ? 256 + v : v; break; case 105: b[o++] = cap7(v); break; case 119: b[o++] = v; b[o++] = v >> 8; break;
    case 112: w = qPos(v); b[o++] = w; b[o++] = w >> 8; break; case 99: w = cm16(v); b[o++] = w; b[o++] = w >> 8; break; case 121: w = qYaw(v); b[o++] = w; b[o++] = w >> 8; break; case 97: w = qPit(v); b[o++] = w; b[o++] = w >> 8; break;
    case 100: b[o++] = round(v / TAU * 256); break; case 118: b[o++] = cap7(v / .15); break; case 116: b[o++] = v < 0 ? 255 : v > 762 ? 254 : round(v / 3); break;
    case 71: b[o++] = v & 7 | (A[q] & 3) << 3 | (A[q + 1] ? 32 : 0); q += 2; break; case 72: b[o++] = v & 7 | (A[q++] ? 8 : 0); break; case 90: b[o++] = v & 3 | (A[q++] ? 4 : 0); break; case 68: w = v & 16383 | (A[q++] & 3) << 14; b[o++] = w; b[o++] = w >> 8; break; case 115: b[o++] = cap8(v * 10); break; } }
  return o; }
/* річ на підлозі: [код] u16 номер, u8 вид, а для викинутих (≥ 8192), яких ще не забрали, — кількість і місце. У повідомленні ITEMS речі йдуть без коду, по 4 байти */
export function putItem(b, o, id, k, n, x, y, z) { b[o++] = 112; b[o++] = id; b[o++] = id >> 8; b[o++] = k; if (id >= DROPPED && k > 0) { let w = qPos(x); b[o++] = w; b[o++] = w >> 8; w = cm16(y); b[o++] = w; b[o++] = w >> 8; w = qPos(z); b[o++] = w; b[o++] = w >> 8; b[o++] = cap8(n); } else if (k > 0) b[o++] = cap8(n); return o; }
export const evSize = code => code === 112 ? 11 : SIZE[code];
export function putStock(b, o, id, k, n) { b[o++] = id; b[o++] = id >> 8; b[o++] = k; b[o++] = cap8(n); return o; }   // рядок повідомлення ITEMS (перед першим — байт 6)

/* ── ввід: u8 2 | u32 перший такт | u16 seenQ | u8 n | n × (u16 b, u8 mv, u16 yaw, i16 pitch) ── */
export function packInput(first, seenQ, list, n = list.length, from = list.length - n) { const b = new Uint8Array(8 + 7 * n); b[0] = 2; b[1] = first; b[2] = first >> 8; b[3] = first >> 16; b[4] = first >> 24; b[5] = seenQ; b[6] = seenQ >> 8; b[7] = n;
  for (let k = 0, o = 8; k < n; k++) { const q = list[from + k]; b[o++] = q.b; b[o++] = q.b >> 8; b[o++] = q.mv; b[o++] = q.yaw; b[o++] = q.yaw >> 8; b[o++] = q.pitch; b[o++] = q.pitch >> 8; } return b; }
export const makeInput = () => ({ first: 0, seenQ: 0, n: 0, b: new Uint16Array(8), mv: new Uint8Array(8), yaw: new Uint16Array(8), pitch: new Int16Array(8) });
const PQ = qPit(PMAX);
/* розбір на сервері: довжина має збігтися точно, кожне поле — у межах, які розуміє ядро; інакше false */
export function readInput(b, len, m) { if (len < 15 || b[0] !== 2) return false; const n = b[7]; if (n < 1 || n > 8 || len !== 8 + 7 * n) return false; m.first = (b[1] | b[2] << 8 | b[3] << 16 | b[4] << 24) >>> 0; m.seenQ = b[5] | b[6] << 8; m.n = n;
  for (let k = 0, o = 8; k < n; k++, o += 7) { let q = b[o] | b[o + 1] << 8; if (q >> 13 > 5) q &= 8191; const mv = b[o + 2], p = i16(b[o + 5] | b[o + 6] << 8); m.b[k] = q; m.mv[k] = mv >> 6 ? mv : 0; m.yaw[k] = b[o + 3] | b[o + 4] << 8; m.pitch[k] = p < -PQ ? -PQ : p > PQ ? PQ : p; } return true; }

/* ── шапка знімка (15 Б): u8 1 | u16 такт | i8 запас вводу | u8 тактів між знімками | u16 останній виконаний ввід | свій стан 8 Б ── */
export function putHead(b, o, tick, lead, step, ack) { b[o++] = 1; b[o++] = tick; b[o++] = tick >> 8; b[o++] = lead < -127 ? -127 : lead > 127 ? 127 : lead; b[o++] = step; b[o++] = ack; b[o++] = ack >> 8; return o; }
export const FLAG = { INSIDE: 1, NEXT: 2, AI: 4, BOOST: 8, BLOCKED: 16, HEAL: 32 };
const gunOf = s => s.guns[s.slot] || null, hpOf = s => s.hp <= 0 ? 0 : s.hp > 255 ? 255 : Math.ceil(s.hp);
export function putOwn(b, o, s, cal, flags) { const g = gunOf(s), a = g && cal >= 0 ? s.ammo[cal] | 0 : 0; b[o++] = hpOf(s); b[o++] = cap8(s.vestP / 2); b[o++] = cap8(s.helmP / 2); b[o++] = g ? g.mag : 0; b[o++] = a; b[o++] = a >> 8; b[o++] = s.act & 15 | s.slot << 4; b[o++] = flags; return o; }

/* ── усі бійці цілими числами, раз на знімок ── */
export function makeQuant(N = ID) { const Q = { tick: 0, on: new Uint8Array(N), x: new Uint16Array(N), z: new Uint16Array(N), dy: new Uint8Array(N), yaw: new Uint8Array(N), pit: new Uint8Array(N), pose: new Uint8Array(N), gear: new Uint8Array(N), yaw16: new Uint16Array(N), pit16: new Int16Array(N), hp: new Uint8Array(N) };
  Q.take = (S, tick, hAt) => { Q.tick = tick; Q.on.fill(0); for (let k = 0; k < S.length; k++) { const s = S[k], i = s.id; if (!s.alive || i >= N) continue; const x = qPos(s.x), z = qPos(s.z), air = s.air ? 3 : s.stance, g = gunOf(s), y16 = qYaw(s.yaw), p16 = qPit(s.pitch);
    Q.on[i] = 1; Q.x[i] = x; Q.z[i] = z; Q.dy[i] = cap8((s.y - hAt(uPos(x), uPos(z))) / (air === 3 && tick < CHUTE ? DYC : DY)); Q.yaw16[i] = y16; Q.pit16[i] = p16; Q.yaw[i] = y16 + 128 >> 8; Q.pit[i] = p16 * 127.5 / 32767 + 128;
    Q.pose[i] = air | (s.aimT > .5 ? 4 : 0) | (s.act & 7) << 3 | (s.lean < -.35 ? 64 : 0) | (s.lean > .35 ? 128 : 0); Q.gear[i] = (g ? g.g : s.slot === FIST.slot ? FIST.g : 0) | (s.helm & 3) << 3 | (s.vest & 3) << 5 | (s.bag ? 128 : 0); Q.hp[i] = hpOf(s); } };
  return Q; }

/* ── пам'ять одного глядача. Запис бійця: повний (10 Б): id, u16 x, u16 z, u8 dy, u8 yaw, u8 pitch, u8 pose, u8 gear;
   різниця (4 Б): 128 + id, u8 (dx + 64)·2 + ще, i8 dz, u8 yaw; «ще» додає dy, pitch, pose, gear (8 Б). Різниця — від останнього НАДІСЛАНОГО: TCP нічого не губить.
   dz = −128 — позначка «до минулого знімка він стояв» (справжній dz — наступним байтом): того, хто не змінився, шлемо ще раз і замовкаємо, а рух після тиші не має розтягтись на весь час мовчання ── */
export function makeView(N = ID) { const on = new Uint8Array(N), still = new Uint8Array(N), X = new Uint16Array(N), Z = new Uint16Array(N), D = new Uint8Array(N), Y = new Uint8Array(N), P = new Uint8Array(N), S = new Uint8Array(N), G = new Uint8Array(N);
  const full = (b, o, i) => { if (i > 99) b[o++] = 100; b[o++] = i; b[o++] = X[i]; b[o++] = X[i] >> 8; b[o++] = Z[i]; b[o++] = Z[i] >> 8; b[o++] = D[i]; b[o++] = Y[i]; b[o++] = P[i]; b[o++] = S[i]; b[o++] = G[i]; return o; };
  return { on,
    /* due = false — черга цього бійця ще не настала: пишемо, лише якщо він щойно рушив */
    put(Q, i, b, o, due = true) { const x = Q.x[i], z = Q.z[i], y = Q.yaw[i];
      if (on[i]) { const dx = x - X[i], dz = z - Z[i], more = Q.dy[i] !== D[i] || Q.pit[i] !== P[i] || Q.pose[i] !== S[i] || Q.gear[i] !== G[i]; let hold = false;
        if (!dx && !dz && !more && y === Y[i]) { if (!due || still[i] === 2) return o; if (still[i] === 1) { still[i] = 2; return o; } still[i] = 1; } else { if (!due && still[i] !== 2) return o; hold = still[i] === 2; still[i] = 0; }
        if (dx > -65 && dx < 64 && dz > -128 && dz < 128) { X[i] = x; Z[i] = z; Y[i] = y; if (i > 99) { b[o++] = 228; b[o++] = i; } else b[o++] = 128 | i; b[o++] = dx + 64 << 1 | more; if (hold) b[o++] = 128; b[o++] = dz; b[o++] = y; if (more) { b[o++] = D[i] = Q.dy[i]; b[o++] = P[i] = Q.pit[i]; b[o++] = S[i] = Q.pose[i]; b[o++] = G[i] = Q.gear[i]; } return o; } }
      on[i] = 1; still[i] = 0; X[i] = x; Z[i] = z; Y[i] = y; D[i] = Q.dy[i]; P[i] = Q.pit[i]; S[i] = Q.pose[i]; G[i] = Q.gear[i]; return full(b, o, i); },
    drop(i) { const was = on[i]; on[i] = still[i] = 0; return was; },
    /* усе, що глядач уже знає, повними записами: для того, хто долучається до спільного потоку (далі йому годяться ті самі різниці) */
    key(b, o) { for (let i = 0; i < N; i++) if (on[i]) o = full(b, o, i); return o; } }; }

/* ── повний стан свого бійця: u8 4 | u32 свій такт | поля SELF_* | u16 yaw | i16 pitch | u8 підйом ствола, см | f32 здоров'я | 3 × набої | 3 × ліки | гранати | 3 × (зброя з насадками, набоїв у ній) ── */
const F = new Float32Array(1), FB = new Uint8Array(F.buffer);
export const SELF_LEN = 27 + SELF_F32.length * 4 + SELF_U8.length + SELF_I8.length + SELF_U16.length * 2 + SELF_CM.length * 2;
const gunBits = g => g ? g.g & 7 | (g.dot ? 8 : 0) | (g.x3 ? 16 : 0) | (g.grip ? 32 : 0) | (g.supp ? 64 : 0) : 0;
export function putSelf(b, o, s, tick) { b[o++] = 4; b[o++] = tick; b[o++] = tick >> 8; b[o++] = tick >> 16; b[o++] = tick >> 24; for (let k = 0; k < SELF_F32.length; k++) { F[0] = s[SELF_F32[k]]; b[o++] = FB[0]; b[o++] = FB[1]; b[o++] = FB[2]; b[o++] = FB[3]; }
  for (let k = 0; k < SELF_U8.length; k++) b[o++] = cap8(+s[SELF_U8[k]] || 0); for (let k = 0; k < SELF_I8.length; k++) b[o++] = cap7(s[SELF_I8[k]]); let v; for (let k = 0; k < SELF_U16.length; k++) { v = s[SELF_U16[k]]; b[o++] = v; b[o++] = v >> 8; } for (let k = 0; k < SELF_CM.length; k++) { v = cm16(s[SELF_CM[k]]); b[o++] = v; b[o++] = v >> 8; }
  v = qYaw(s.yaw); b[o++] = v; b[o++] = v >> 8; v = qPit(s.pitch); b[o++] = v; b[o++] = v >> 8; b[o++] = cap8(s.rise * 100); F[0] = s.hp; b[o++] = FB[0]; b[o++] = FB[1]; b[o++] = FB[2]; b[o++] = FB[3];
  for (let k = 0; k < 3; k++) b[o++] = cap8(s.ammo[k]); for (let k = 0; k < 3; k++) b[o++] = cap8(s.heal[k]); b[o++] = s.gren & 15 | (s.smoke & 15) << 4; for (let k = 0; k < 3; k++) { const g = s.guns[k]; b[o++] = gunBits(g); b[o++] = g ? g.mag : 0; } return o; }
function readSelf(b, s) { let o = 5; s.tick = (b[1] | b[2] << 8 | b[3] << 16 | b[4] << 24) >>> 0; for (let k = 0; k < SELF_F32.length; k++) { FB[0] = b[o++]; FB[1] = b[o++]; FB[2] = b[o++]; FB[3] = b[o++]; s[SELF_F32[k]] = F[0]; } for (let k = 0; k < SELF_U8.length; k++) s[SELF_U8[k]] = b[o++]; for (let k = 0; k < SELF_I8.length; k++) s[SELF_I8[k]] = b[o++] << 24 >> 24;
  for (let k = 0; k < SELF_U16.length; k++, o += 2) s[SELF_U16[k]] = b[o] | b[o + 1] << 8; for (let k = 0; k < SELF_CM.length; k++, o += 2) s[SELF_CM[k]] = i16(b[o] | b[o + 1] << 8) / 100; s.yaw = uYaw(b[o] | b[o + 1] << 8); s.pitch = uPit(i16(b[o + 2] | b[o + 3] << 8)); s.rise = b[o + 4] / 100; o += 5; FB[0] = b[o++]; FB[1] = b[o++]; FB[2] = b[o++]; FB[3] = b[o++]; s.hp = F[0];
  for (let k = 0; k < 3; k++) s.ammo[k] = b[o++]; for (let k = 0; k < 3; k++) s.heal[k] = b[o++]; s.gren = b[o] & 15; s.smoke = b[o++] >> 4; for (let k = 0; k < 3; k++) { s.gun[k] = b[o++]; s.mags[k] = b[o++]; } }
/* перенести стан зі звірки (R.self) у свого бійця */
export function applySelf(m, s) { for (let k = 0; k < SELF_F32.length; k++) s[SELF_F32[k]] = m[SELF_F32[k]]; for (let k = 0; k < SELF_U8.length; k++) s[SELF_U8[k]] = m[SELF_U8[k]]; for (let k = 0; k < SELF_I8.length; k++) s[SELF_I8[k]] = m[SELF_I8[k]]; for (let k = 0; k < SELF_U16.length; k++) s[SELF_U16[k]] = m[SELF_U16[k]]; for (let k = 0; k < SELF_CM.length; k++) s[SELF_CM[k]] = m[SELF_CM[k]]; s.yaw = m.yaw; s.pitch = m.pitch; s.rise = m.rise; s.hp = m.hp; s.gren = m.gren; s.smoke = m.smoke;
  for (let k = 0; k < 3; k++) { s.ammo[k] = m.ammo[k]; s.heal[k] = m.heal[k]; const c = m.gun[k]; if (!c) { s.guns[k] = null; continue; } const g = s.guns[k] || (s.guns[k] = { g: 0, mag: 0, dot: 0, x3: 0, grip: 0, supp: 0 }); g.g = c & 7; g.dot = c >> 3 & 1; g.x3 = c >> 4 & 1; g.grip = c >> 5 & 1; g.supp = c >> 6 & 1; g.mag = m.mags[k]; } }

/* ── двері: u8 7 | по два біти на двері ── */
export function putDoors(b, o, doors) { b[o++] = 7; for (let i = 0; i < doors.length; i += 4) { let v = 0; for (let k = 0; k < 4 && i + k < doors.length; k++) v |= (doors[i + k] & 3) << k * 2; b[o++] = v; } return o; }

/* ── сторінка стріму: u8 3 | u32 такт | записи | події. Повний (13 Б): id, u16 x, u16 z, u8 dy, u16 yaw, i16 pitch, u8 pose, u8 gear, u8 hp;
   різниця (6 Б): 128 + id, u8 (dx + 64)·2 + ще, i8 dz, i8 dyaw, i8 dpitch, u8 hp; «ще» — dy, pose, gear (9 Б). Кути — кроками 2π/4096 від того, що сторінка вже має, тож похибка не накопичується ── */
const KA = 16, KP = 32, TX = 4, TD = 2, TA = 91, TP = 182;                    // T* — наскільки пропущений кадр може відходити від прямої: 6 см · 10 см висоти · 0,5°, а хто не цілиться — 2° (озирається на бігу)
export function makeHostView(N = ID) { const on = new Uint8Array(N), still = new Uint8Array(N), wait = new Uint8Array(N), at = new Int32Array(N), X = new Uint16Array(N), Z = new Uint16Array(N), D = new Uint8Array(N), Y = new Uint16Array(N), P = new Int16Array(N), S = new Uint8Array(N), G = new Uint8Array(N), H = new Uint8Array(N);
  const full = (b, o, i) => { if (i > 99) b[o++] = 100; b[o++] = i; b[o++] = X[i]; b[o++] = X[i] >> 8; b[o++] = Z[i]; b[o++] = Z[i] >> 8; b[o++] = D[i]; b[o++] = Y[i]; b[o++] = Y[i] >> 8; b[o++] = P[i]; b[o++] = P[i] >> 8; b[o++] = S[i]; b[o++] = G[i]; b[o++] = H[i]; return o; };
  const off = (v, a, b, u, t) => { v -= a + (b - a) * u; return v > t || v < -t; }, same = (Q, i) => Q.pose[i] === S[i] && Q.gear[i] === G[i] && Q.hp[i] === H[i];
  /* скільки кадрів після цього ще можна помовчати: усі пропущені лежать на прямій від надісланого до наступного, а поза, зброя, здоров'я не міняються */
  function reach(Q, i, F, n) { if (!same(Q, i)) return 0; let k = 0; while (k < n && F[k].on[i] && (k === 0 || same(F[k - 1], i))) k++; for (; k > 0; k--) { const e = F[k - 1], dx = e.x[i] - X[i], dz = e.z[i] - Z[i], ya = i16(e.yaw16[i] - Y[i]), pa = e.pit16[i] - P[i], T = e.tick - at[i]; if (dx < -64 || dx > 63 || dz < -127 || dz > 127 || ya > 2032 || ya < -2032 || pa > 4064 || pa < -4064) continue; let bad = false; const w = S[i] & 4 ? 1 : 4;
      for (let q = 0; q < k && !bad; q++) { const m = q ? F[q - 1] : Q, u = (m.tick - at[i]) / T; bad = off(m.x[i] - X[i], 0, dx, u, TX) || off(m.z[i] - Z[i], 0, dz, u, TX) || off(m.dy[i], D[i], e.dy[i], u, TD) || off(i16(m.yaw16[i] - Y[i]), 0, ya, u, TA * w) || off(m.pit16[i] - P[i], 0, pa, u, TP * w); } if (!bad) return k; } return 0; }
  return { on,
    put(Q, i, b, o, F = null, n = 0) { if (!Q.on[i]) { on[i] = wait[i] = 0; return o; } const x = Q.x[i], z = Q.z[i];
      if (on[i]) { const now = wait[i] === 1; if (wait[i] && --wait[i]) return o; const dx = x - X[i], dz = z - Z[i], ya = round(i16(Q.yaw16[i] - Y[i]) / KA), pa = round((Q.pit16[i] - P[i]) / KP), more = Q.dy[i] !== D[i] || Q.pose[i] !== S[i] || Q.gear[i] !== G[i]; let hold = false;
        if (!dx && !dz && !ya && !pa && !more && Q.hp[i] === H[i]) { if (still[i]) { still[i] = 2; return o; } still[i] = 1; } else { if (F && !now && still[i] < 2) { const k = reach(Q, i, F, n); if (k) { wait[i] = k; return o; } } hold = still[i] === 2; still[i] = 0; }
        if (dx > -65 && dx < 64 && dz > -128 && dz < 128 && ya > -128 && ya < 128 && pa > -128 && pa < 128) { at[i] = Q.tick; X[i] = x; Z[i] = z; Y[i] += ya * KA; P[i] += pa * KP; if (i > 99) { b[o++] = 228; b[o++] = i; } else b[o++] = 128 | i; b[o++] = dx + 64 << 1 | more; if (hold) b[o++] = 128; b[o++] = dz; b[o++] = ya; b[o++] = pa; b[o++] = H[i] = Q.hp[i]; if (more) { b[o++] = D[i] = Q.dy[i]; b[o++] = S[i] = Q.pose[i]; b[o++] = G[i] = Q.gear[i]; } return o; } }
      on[i] = 1; still[i] = wait[i] = 0; at[i] = Q.tick; X[i] = x; Z[i] = z; D[i] = Q.dy[i]; Y[i] = Q.yaw16[i]; P[i] = Q.pit16[i]; S[i] = Q.pose[i]; G[i] = Q.gear[i]; H[i] = Q.hp[i]; return full(b, o, i); },
    drop(i) { on[i] = still[i] = wait[i] = 0; },
    key(b, o) { for (let i = 0; i < N; i++) if (on[i]) o = full(b, o, i); return o; } }; }
export function putHostHead(b, o, tick) { b[o++] = 3; b[o++] = tick; b[o++] = tick >> 8; b[o++] = tick >> 16; b[o++] = tick >> 24; return o; }

/* ── пачка: u8 8 | (u16 довжина | байти)… ── */
export const packLen = list => list.reduce((n, m) => n + 2 + m.length, 1);
export function putPack(b, o, list) { b[o++] = 8; for (const m of list) { b[o++] = m.length; b[o++] = m.length >> 8; b.set(m, o); o += m.length; } return o; }
export function eachPack(b, f) { let n = 0; for (let o = 1; o + 2 <= b.length;) { const l = b[o] | b[o + 1] << 8; o += 2; if (!l || o + l > b.length) break; f(b.subarray(o, o + l)); o += l; n++; } return n; }

/* ── читач сторінки ── */
export function makeReader(hAt, nDoors = 0) { const N = 256, f64 = () => new Float64Array(N), u8 = () => new Uint8Array(N), i32 = () => new Int32Array(N);
  const R = { tick: 0, prev: 0, step: 2, ack: 0, lead: 0, n: 0, ids: u8(), on: u8(), x: f64(), y: f64(), z: f64(), yaw: f64(), pitch: f64(), stance: u8(), air: u8(), aim: u8(), act: u8(), lean: new Int8Array(N), gun: u8(), helm: u8(), vest: u8(), bag: u8(), hp: u8(), at: i32(), since: i32(),
    own: { hp: 0, vest: 0, helm: 0, mag: 0, ammo: 0, act: 0, slot: 0, inside: 0, next: 0, ai: 0, boost: 0, blocked: 0, needHeal: 0 }, look: { on: 0, yaw: 0, pitch: 0 }, self: { tick: 0, yaw: 0, pitch: 0, rise: 0, hp: 0, gren: 0, smoke: 0, ammo: [0, 0, 0], heal: [0, 0, 0], gun: [0, 0, 0], mags: [0, 0, 0] }, door: new Uint8Array(nDoors), ev: new Float64Array(EMAX * EW), ne: 0, lost: 0, bad: 0 };
  for (const L of [SELF_F32, SELF_U8, SELF_I8, SELF_U16, SELF_CM]) for (const k of L) R.self[k] = 0;
  const X = new Uint16Array(N), Z = new Uint16Array(N), DYq = u8(), PO = u8(), YA = new Uint16Array(N), PA = new Int16Array(N); let first = true;
  R.reset = () => { first = true; R.on.fill(0); R.n = R.ne = 0; R.look.on = 0; R.at.fill(-1); R.since.fill(-1); };
  const pose = (i, v) => { PO[i] = v; const s = v & 3; R.air[i] = s === 3 ? 1 : 0; R.stance[i] = s === 3 ? 0 : s; R.aim[i] = v >> 2 & 1; R.act[i] = v >> 3 & 7; R.lean[i] = (v >> 7 & 1) - (v >> 6 & 1); }, gear = (i, v) => { R.gun[i] = v & 7; R.helm[i] = v >> 3 & 3; R.vest[i] = v >> 5 & 3; R.bag[i] = v >> 7; };
  const place = i => { const x = uPos(X[i]), z = uPos(Z[i]); R.x[i] = x; R.z[i] = z; R.y[i] = hAt(x, z) + DYq[i] * ((PO[i] & 3) === 3 && R.tick < CHUTE ? DYC : DY); };
  const mark = (i, hold) => { R.since[i] = !R.on[i] ? -1 : hold ? R.prev : R.at[i]; R.at[i] = R.tick; R.on[i] = 1; R.ids[R.n++] = i; };
  const advance = t => { R.prev = first ? t : R.tick; R.tick = t; first = false; R.n = R.ne = 0; };

  /* одна подія → рядок; повертає нове місце або −1, коли байтів не вистачило */
  function event(b, o, end, ago = 0) { const c = b[o]; let e = R.ne * EW; const E = R.ev, keep = R.ne < EMAX;
    if (c === 112) { if (o + 4 > end) return -1; const id = b[o + 1] | b[o + 2] << 8, k = b[o + 3], far = id >= DROPPED; o += 4; let n = 0, x = NaN, y = NaN, z = NaN; if (k) { if (o + (far ? 7 : 1) > end) return -1; if (far) { x = uPos(b[o] | b[o + 1] << 8); y = i16(b[o + 2] | b[o + 3] << 8) / 100; z = uPos(b[o + 4] | b[o + 5] << 8); o += 6; } n = b[o++]; }
      if (keep) { E[e] = 112; E[e + 1] = id; E[e + 2] = k; E[e + 3] = n; E[e + 4] = x; E[e + 5] = y; E[e + 6] = z; E[e + 7] = E[e + 8] = 0; E[e + 9] = R.tick; R.ne++; } else R.lost++; return o; }
    const s = SCH[c]; if (!s || o + SIZE[c] > end) return -1; o++; for (let k = 0; k < EW; k++) A[k] = 0; let q = 0;
    for (let k = 0; k < s.length; k++) { const v = b[o++]; switch (s.charCodeAt(k)) {
      case 98: A[q++] = v; break; case 107: A[q++] = v > 249 ? v - 256 : v; break; case 105: A[q++] = v << 24 >> 24; break; case 119: A[q++] = v | b[o++] << 8; break; case 112: A[q++] = uPos(v | b[o++] << 8); break; case 99: A[q++] = i16(v | b[o++] << 8) / 100; break; case 121: A[q++] = uYaw(v | b[o++] << 8); break; case 97: A[q++] = uPit(i16(v | b[o++] << 8)); break;
      case 100: A[q++] = v / 256 * TAU; break; case 118: A[q++] = (v << 24 >> 24) * .15; break; case 116: A[q++] = v === 255 ? -1 : v * 3; break; case 71: A[q++] = v & 7; A[q++] = ago = v >> 3 & 3; A[q++] = v >> 5 & 1; break; case 72: A[q++] = v & 7; A[q++] = v >> 3 & 1; break; case 90: A[q++] = v & 3; A[q++] = v >> 2 & 1; break; case 68: { const w = v | b[o++] << 8; A[q++] = w & 16383; A[q++] = w >> 14; break; } case 115: A[q++] = v / 10; } }
    if (c === 109) { if (A[0] < R.door.length) R.door[A[0]] = A[1]; } else if (c === 113 || c === 108) { const i = A[0]; if (i < N) R.on[i] = 0; } else if (c === 120) { R.look.on = 1; R.look.yaw = A[0]; R.look.pitch = A[1]; }
    if (keep) { E[e++] = c; for (let k = 0; k < EW - 2; k++) E[e++] = A[k]; E[e] = R.tick - ago; R.ne++; } else R.lost++; return o; }

  function snap(b, end) { if (end < 15) return 0; const t = b[1] | b[2] << 8; advance(first ? t : R.tick + i16(t - R.tick)); R.lead = b[3] << 24 >> 24; R.step = b[4]; R.ack = b[5] | b[6] << 8; R.look.on = 0;
    const w = R.own, f = b[14]; w.hp = b[7]; w.vest = b[8] * 2; w.helm = b[9] * 2; w.mag = b[10]; w.ammo = b[11] | b[12] << 8; w.act = b[13] & 15; w.slot = b[13] >> 4; w.inside = f & 1; w.next = f >> 1 & 1; w.ai = f >> 2 & 1; w.boost = f >> 3 & 1; w.blocked = f >> 4 & 1; w.needHeal = f >> 5 & 1;
    let o = 15; while (o < end) { let c = b[o]; if (c >= 104 && c < 128) { o = event(b, o, end); if (o < 0) return 0; continue; } let dif = c > 127; if (c === 100 || c === 228) { if (++o >= end) return 0; c = b[o]; if (c < 100 || c >= ID) return 0; } else if (dif) c -= 128;
      if (!dif) { if (c >= ID || o + 10 > end || R.n >= N) return 0; X[c] = b[o + 1] | b[o + 2] << 8; Z[c] = b[o + 3] | b[o + 4] << 8; DYq[c] = b[o + 5]; R.yaw[c] = b[o + 6] / 256 * TAU; R.pitch[c] = (b[o + 7] - 127.5) / 255 * PI; pose(c, b[o + 8]); gear(c, b[o + 9]); o += 10; mark(c, R.on[c] && R.tick - R.at[c] > 14); place(c); continue; }
      const i = c; if (i >= ID || o + 4 > end || R.n >= N || !R.on[i]) return 0; const m = b[o + 1]; let dz = b[o + 2] << 24 >> 24, hold = false; if (dz === -128) { hold = true; o++; if (o + 4 > end) return 0; dz = b[o + 2] << 24 >> 24; }
      X[i] += (m >> 1) - 64; Z[i] += dz; R.yaw[i] = b[o + 3] / 256 * TAU; o += 4; if (m & 1) { if (o + 4 > end) return 0; DYq[i] = b[o]; R.pitch[i] = (b[o + 1] - 127.5) / 255 * PI; pose(i, b[o + 2]); gear(i, b[o + 3]); o += 4; } mark(i, hold); place(i); }
    return 1; }

  function host(b, end) { if (end < 5) return 0; advance((b[1] | b[2] << 8 | b[3] << 16 | b[4] << 24) >>> 0);
    let o = 5; while (o < end) { let c = b[o]; if (c >= 104 && c < 128) { o = event(b, o, end); if (o < 0) return 0; continue; } let dif = c > 127; if (c === 100 || c === 228) { if (++o >= end) return 0; c = b[o]; if (c < 100 || c >= ID) return 0; } else if (dif) c -= 128;
      if (!dif) { if (c >= ID || o + 13 > end || R.n >= N) return 0; X[c] = b[o + 1] | b[o + 2] << 8; Z[c] = b[o + 3] | b[o + 4] << 8; DYq[c] = b[o + 5]; YA[c] = b[o + 6] | b[o + 7] << 8; PA[c] = b[o + 8] | b[o + 9] << 8; pose(c, b[o + 10]); gear(c, b[o + 11]); R.hp[c] = b[o + 12]; o += 13; mark(c, R.on[c] && R.tick - R.at[c] > 14); R.yaw[c] = uYaw(YA[c]); R.pitch[c] = uPit(PA[c]); place(c); continue; }
      const i = c; if (i >= ID || o + 6 > end || R.n >= N || !R.on[i]) return 0; const m = b[o + 1]; let dz = b[o + 2] << 24 >> 24, hold = false; if (dz === -128) { hold = true; o++; if (o + 6 > end) return 0; dz = b[o + 2] << 24 >> 24; }
      X[i] += (m >> 1) - 64; Z[i] += dz; YA[i] += (b[o + 3] << 24 >> 24) * KA; PA[i] += (b[o + 4] << 24 >> 24) * KP; R.hp[i] = b[o + 5]; o += 6; if (m & 1) { if (o + 3 > end) return 0; DYq[i] = b[o]; pose(i, b[o + 1]); gear(i, b[o + 2]); o += 3; } mark(i, hold); R.yaw[i] = uYaw(YA[i]); R.pitch[i] = uPit(PA[i]); place(i); }
    return 3; }

  function items(b, end) { R.ne = 0; for (let o = 1; o + 4 <= end; o += 4) { if (R.ne >= EMAX) { R.lost++; continue; } const e = R.ne++ * EW, E = R.ev; E[e] = 112; E[e + 1] = b[o] | b[o + 1] << 8; E[e + 2] = b[o + 2]; E[e + 3] = b[o + 3]; E[e + 4] = E[e + 5] = E[e + 6] = NaN; E[e + 7] = E[e + 8] = 0; E[e + 9] = R.tick; } return 6; }
  function doors(b, end) { for (let i = 0; i < R.door.length; i++) { const o = 1 + (i >> 2); R.door[i] = o < end ? b[o] >> (i & 3) * 2 & 3 : 0; } R.ne = 0; return 7; }

  R.read = b => { const n = b.length; let t = 0; if (n) switch (b[0]) { case 1: t = snap(b, n); break; case 3: t = host(b, n); break; case 4: if (n === SELF_LEN) { readSelf(b, R.self); t = 4; } break; case 6: t = items(b, n); break; case 7: t = doors(b, n); break; case 8: t = 8; } if (!t) R.bad++; return t; };
  R.reset(); return R; }
