/* ws-br3.js — сервер «Батл Рояль 3» (SPEC 10, 12.1): кімнати, лобі з картою, клітинки й коди з чату, матч, «кому що видно», передача бійця між людиною і ШІ, голосування, результат.
   Судить лише сервер: зі сторінок приходять тільки кнопки й погляд, кожне число обрізається, кожне повідомлення має межу довжини й частоти. Помилка в одній кімнаті інших не чіпає (safe).

     const br3 = createBr3Relay({ server, hostRoom(req) → id | null, playerRoom(req) → id, isBanned(room, nick), ignore(room, nick), dev });
     br3.chatCode(room, nick, text, plat)   кожен рядок чату: спершу клітинка («E5», «е5», «!e-5»), потім код «!1234»; true — рядок використано
     br3.isOpen(room)   br3.hasHost(room)   br3.stats(room)   br3.stop()
   dev додає rooms, clock, load(), core(); для перевірок ще speed (час іде швидше) і core (замість справжнього ядра — підставне: { W, Y, match(o) → M }).

   Хід кімнати: map → final → lock (3 с) → drop → fight → over (25 с) → map; paused — не довше 120 с. Зупинений або зламаний матч вертається у final з тими самими людьми.
     map    острів — на екрані стрімера, глядачі лише пишуть клітинки в чат і дивляться стрім: посилання ще не діє, кодів немає. Карту веде сторінка стріму (core/lobby.js: зона, ракети, хто вибув);
            сервер проціджує чат (бани, платформа, чат-боти) і передає їй клітинки, а ще береже її знімок (save), щоб перезавантажена сторінка нічого не втратила.
     final  стрімер відкрив фінал: сервер отримав площу й список бійців, роздає коди, впізнає людей за рядком «!1234» у чаті й показує, хто вже зайшов. За решту зіграє ШІ. Починає стрімер (cfg.auto — само, коли зайшли всі; cfg.timer — за стільки секунд)
   Текстові повідомлення — SPEC 10.5; двійкові — лише через core/wire.js. Доповнення й зміни до SPEC:
     від стріму hello{role:'host', match, tick} — після обриву продовжити запис із місця, де він урвався · save{seq, zone:[x,y,w,h], stage, locked, list:[[nick,plat,kind,cell,out]]} — знімок карти · final{area:{x,y,w,h}|null, list:[{nick,plat,kind,cell}], fill} (kind 0 глядач · 2 бот · 3 сам стрімер; без list — усі, хто писав у чат)
                back (назад до карти) · start{test} · stop (зупинити матч → final) · again / new (нова карта) · sync
     стріму    picks{s, list:[[nick,plat,cell]]} — клітинки з чату, s — номер останньої (його й вертати в save.seq) · unpick{nick,plat} (прогнали) · final{area, list:[[nick,plat,kind,cell]], cut} — кого прийнято · lobby{phase, left, n, in, rdy, all, here} — here: по символу на бійця списку: 0 ще не зайшов · 1 зайшов · 2 гру завантажено · 3, 4 те саме з телефону · 9 бот
                vote{…} · dead{…} · names[[id, nick, mark, plat, kind, cell]] · result{…, seed, check}
     гравцеві  phase{p, left, why, tick0, tick} — кожному в кімнаті, навіть без коду (tick0 — час сервера, мс, у такт 0: після паузи чи затримки процесу він зсувається) · lobby{phase, left, n, in, rdy, zone, cells, me, fin} · seat{…, area, living, dead, kills} · watch{id, why} (чиїми очима дивимось, −1 — нічиїми) · ctl{on, why: ok|afk|lost|leave|load|dead} (хто керує)
                old{v} (сторінка застаріла — перезавантажитись) · vote{kind: crate|shell, cells, n, until, won?} · order{cell, ok} (відповідь на наказ)
     від гравця ready — у final: гру завантажено; у бою: хочу керувати

   Частини без сокетів, їх же ганяють перевірки: makeEyes (видимість і знімки глядачів), makeTape (запис для сторінки стріму), makeQueue (черга вводу), makeJudge (лічильники чесності). */
import { WebSocketServer } from 'ws'; import crypto from 'crypto'; import fs from 'fs'; import net from 'net'; import path from 'path'; import { fileURLToPath } from 'url'; import { performance } from 'perf_hooks';
import { HZ, TAU, PI, sin, cos, wrap, clamp, uYaw, uPit, parseCell, cellIdx, cellName } from './public/br3/core/num.js';
import { TIME, GUNS, MOVE, BODY, CAP, EVENTS, SMOKE, areaOf } from './public/br3/core/rules.js';
import { byStance, stanceF, gunH } from './public/br3/core/move.js';
import { VER, EV, FLAG, DROPPED, makeQuant, makeView, makeHostView, putHead, putOwn, putEv, evSize, putStock, putSelf, putDoors, putHostHead, putPack, packLen, makeInput, readInput } from './public/br3/core/wire.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url)), MAP_FILE = path.join(ROOT, 'public/br3/data/map.bin');
const { min, max, abs, floor, round, sqrt } = Math;

/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════
   КОМУ ЩО ВИДНО (SPEC 10.3). Схованого суперника сторінка не отримує ніколи, тож показати його крізь стіну нічому.
   Погляд — 5 разів на секунду на глядача: ближче 30 м і під парашутом — завжди; до 350 м — якщо вільний хоч один промінь (голова, груди, плечі, ноги; те саме з місць, де обидва будуть за 0,4 с — щоб
   суперник не «вистрибував» із-за рогу); пам'ять — 1 с. Глядачі одного бійця ділять один пакет.
     const E = makeEyes({ M, W, Y });  f = E.open(id);  щотакту після M.step(): E.events(M.ev); E.tick();  у такт знімка: n = E.encode(f, buf, step)
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════ */
export const SEE = { near: 30, far: 350, close: 40, calm: 100, mem: 30, every: 6, rest: 12, ahead: .4, goods: 45, snd: .45, trace: 60 };
const NEVER = -1e6, NEAR2 = SEE.near ** 2, FAR2 = SEE.far ** 2, CLOSE2 = SEE.close ** 2, pen = n => ({ b: new Uint8Array(n), n: 0 });
const room4 = (p, n) => p.n + n <= p.b.length;

/* речі за місцем: у будинку — весь будинок разом, надворі — клітинками; одне на карту */
const STOCK = new WeakMap();
function stockOf(W) { let q = STOCK.get(W); if (q) return q; const house = W.B.map(() => []), out = Array.from({ length: 100 }, () => []); W.points.forEach((p, i) => { if (i < DROPPED) (p.b >= 0 ? house[p.b] : out[cellIdx(p.x, p.z)]).push(i); }); STOCK.set(W, q = { house, out, r: W.B.map(b => b.e && b.e.hw ? min(b.e.hw, b.e.hd) : 4) }); return q; }

export function makeEyes({ M, W, Y }) {
  const S = M.S, f64 = n => new Float64Array(n), X = f64(CAP), H = f64(CAP), Z = f64(CAP), sn = f64(CAP), cs = f64(CAP), up = new Uint8Array(CAP), fly = new Uint8Array(CAP);
  const L0 = f64(CAP * 3), D0 = f64(CAP * 3), L1 = f64(CAP * 3), D1 = f64(CAP * 3), mind = Y.memo ? Y.memo(CAP) : null;              // об'єктив і голова: зараз · за 0,4 с
  const Q = makeQuant(), F = [], stock = stockOf(W), drops = new Map(), ord = new Uint8Array(CAP), key = f64(CAP), zo = {}, fog = [], E = { W, Q, F, rays: 0, get quick() { return mind ? mind.quick : 0; }, looks: 0, zo, drops };
  for (const [id, it] of M.items) if (id >= DROPPED) drops.set(id, it);

  function place(i, x, y, z, st, le, L, D) { const s = sn[i], c = cs[i], k = i * 3, rx = -c * le * MOVE.lean, rz = s * le * MOVE.lean, b = st > 1 ? st - 1 : 0;
    L[k] = x + rx + s * .12; L[k + 1] = y + byStance(BODY.cam, st); L[k + 2] = z + rz + c * .12; D[k] = x + rx + s * .8 * b; D[k + 1] = y + (st <= 1 ? 1.66 - .66 * st : 1 - .73 * b); D[k + 2] = z + rz + c * .8 * b; }
  /* де боєць буде за 0,4 с: до стіни, з урахуванням сходів, постави й нахилу, які вже натиснуто */
  function ahead(s) { const i = s.id, v = sqrt(s.vx * s.vx + s.vz * s.vz), b = s.inp ? s.inp.b : 0; let x = s.x, y = s.y, z = s.z;
    if (v > .3) { const ux = s.vx / v, uz = s.vz / v, d = min(v * SEE.ahead, Y.ray(x, y + .8, z, ux, 0, uz, v * SEE.ahead + .3, M.doors, null) - .3); if (d > 0) { x += ux * d; z += uz * d; y = Y.floor(x, z, s.y, 1.5); if (s.air) y = max(y, s.y + s.vy * SEE.ahead - .78); } }
    place(i, x, y, z, b & 16 ? 2 : b & 8 ? 1 : 0, (b & 512 ? 1 : 0) - (b & 256 ? 1 : 0), L1, D1); }

  /* промені від глядача i до цілі j: 0 голова · 1 обидва за 0,4 с · 2 груди · 3, 4 плечі · 5 ноги · 6 я за 0,4 с · 7 він за 0,4 с */
  function free(i, j, k) { E.rays++; const a = i * 3, h = j * 3, L = k === 1 || k === 6 ? L1 : L0; let x, y, z;
    if (k === 0 || k === 6) { x = D0[h]; y = D0[h + 1]; z = D0[h + 2]; } else if (k === 1 || k === 7) { x = D1[h]; y = D1[h + 1]; z = D1[h + 2]; }
    else { const st = stanceF(S[j]), lie = st > 1.4; x = X[j]; z = Z[j]; if (k === 2) y = H[j] + (lie ? .22 : st > .5 ? .66 : 1.15); else if (k === 5) { y = H[j] + (lie ? .16 : .3); if (lie) { x -= sn[j] * .75; z -= cs[j] * .75; } } else { const dx = x - L0[a], dz = z - L0[a + 2], d = sqrt(dx * dx + dz * dz) || 1, q = k === 3 ? .23 : -.23; x -= dz / d * q; z += dx / d * q; y = H[j] + (lie ? .22 : st > .5 ? .8 : 1.38); } }
    return mind ? mind.free(i, j, L[a], L[a + 1], L[a + 2], x, y, z, M.doors, M.smokes) : Y.sees(L[a], L[a + 1], L[a + 2], x, y, z, M.doors, M.smokes); }

  /* Хто вже видимий — підтверджуємо раз на 12 тактів. Хто схований — шукаємо 5 разів на секунду лише поблизу й перед очима; далеко, збоку й за спиною рідше, а хто ховається вже понад 3 с — ще рідше:
     погляд дивиться на 0,4 с уперед, тож боєць однаково з'являється ще до того, як вийде з-за рогу (перевіряє br3_test_wire see: «видно прямо, а на сторінці ще нема») */
  function look(f) { const i = f.id, t = M.tick, { seen, how, real } = f, x = X[i], z = Z[i], ax = sn[i], az = cs[i], zoom = S[i].aimT > .3; let fight = false, nb = 0; f.n++; f.now = false; E.looks++;
    for (let j = 0; j < S.length; j++) { if (j === i || !up[j]) continue; const dx = X[j] - x, dz = Z[j] - z, d2 = dx * dx + dz * dz; if (d2 > FAR2) { seen[j] = NEVER; continue; }
      let ok = d2 < NEAR2 || fly[j] === 1; if (!ok) { const a = t - seen[j], far = d2 > 25600; let n = f.n; if (a < SEE.rest) { if (d2 < CLOSE2 && t - real[j] < SEE.rest) fight = true; continue; }
        if (a > SEE.mem && d2 > 2500) { const e = dx * ax + dz * az, d = sqrt(d2); let w = zoom && e > d * .95 ? 1 : e > d * .5 ? (far ? 2 : 1) : e > d * .1 ? (far ? 3 : 2) : far ? 4 : 2; if (a > 90 && w < 4 && d2 > 6400 && !(zoom && e > d * .95)) w++; if (w > 1) { if ((n + j) % w) continue; n = (n + j) / w; } }
        /* спершу — як бачили востаннє; далі голова й «за мить», потім решта по колу. Здалеку частини тіла зливаються: вистачає одного-двох променів по колу */
        const h = how[j]; ok = free(i, j, h); for (let q = 0, m = far ? 0 : 2; q < m && !ok; q++) if (q !== h && free(i, j, q)) { ok = true; how[j] = q; }
        if (!ok) for (let q = 0, m = d2 < 6400 ? 6 : 2, c = far ? 8 : 6, o = far ? 0 : 2; q < m && !ok; q++) { const k = o + (n + q * (far ? 3 : 1)) % c; if (k !== h && free(i, j, k)) { ok = true; how[j] = k; } } if (ok) { real[j] = t; if (d2 < CLOSE2) fight = true; } }
      else if (d2 >= NEAR2) real[j] = t; else if (d2 < CLOSE2) { if (t - real[j] < SEE.rest) fight = true; else ord[nb++] = j; }
      if (ok) { if (t - seen[j] > SEE.mem) { f.first[j] = t; if (!f.V.on[j]) f.due = min(f.due, t); } seen[j] = t; } }
    /* хто ближче 30 м, того шлемо й крізь стіну, але повна частота потрібна лише для того, кого справді видно: питаємо, коли досі нікого не знайшли, по два промені */
    for (let q = 0; q < nb && !fight; q++) { const j = ord[q], h = how[j]; let k = h; if (free(i, j, h) || free(i, j, k = (f.n + j) % 6)) { how[j] = k; real[j] = t; fight = true; if (f.calm) f.due = min(f.due, t); } } }

  /* речі, до яких глядач підійшов: будинок цілком, коли до його стіни 45 м; викинуте й надворі — поштучно */
  function goods(f) { const x = X[f.id], z = Z[f.id]; if (abs(x - f.gx) < 2 && abs(z - f.gz) < 2) return; f.gx = x; f.gz = z; const B = W.B, p = f.stock, R = SEE.goods;
    for (let b = 0; b < B.length; b++) { if (f.kb[b]) continue; const dx = B[b].x - x, dz = B[b].z - z, r = R + stock.r[b]; if (dx * dx + dz * dz > r * r) continue; const l = stock.house[b]; if (!room4(p, l.length * 4 + 1)) { f.gx = NEVER; return; } f.kb[b] = 1; for (const id of l) { const it = M.items.get(id); if (it && it.k) { if (!p.n) p.b[p.n++] = 6; p.n = putStock(p.b, p.n, id, it.k, it.n); } } }
    for (let c = max(0, floor((z - R) / 100)), c1 = min(9, floor((z + R) / 100)); c <= c1; c++) for (let q = max(0, floor((x - R) / 100)), q1 = min(9, floor((x + R) / 100)); q <= q1; q++) for (const id of stock.out[c * 10 + q]) { const w = W.points[id], dx = w.x - x, dz = w.z - z; if (dx * dx + dz * dz > R * R || f.kp.has(id)) continue; const it = M.items.get(id); if (!it || !it.k) continue; if (!room4(p, 5)) { f.gx = NEVER; continue; } f.kp.add(id); if (!p.n) p.b[p.n++] = 6; p.n = putStock(p.b, p.n, id, it.k, it.n); }
    for (const it of drops.values()) { const dx = it.x - x, dz = it.z - z; if (dx * dx + dz * dz < R * R && !f.kp.has(it.id)) { f.kp.add(it.id); put(f, true, EV.ITEM, it.id, it.k, it.n, it.x, it.y, it.z); } } }
  const knows = (f, id) => id < DROPPED && W.points[id] && W.points[id].b >= 0 ? f.kb[W.points[id].b] === 1 : f.kp.has(id);

  /* подія в кишеню глядача до найближчого знімка: hard — губити не можна, soft — під завалом зв'язку можна */
  function put(f, hard, code, a, b, c, d, e, g, h, i) { const p = hard ? f.hard : f.soft; if (!room4(p, evSize(code))) { if (hard) f.over = true; return; } p.n = putEv(p.b, p.n, code, a, b, c, d, e, g, h, i); }
  E.all = (code, a, b, c, d) => { for (const f of F) put(f, true, code, a, b, c, d); };

  /* влучили в мене, влучив я, рвонуло поруч — знімок негайно, черги не чекає. Частоти бій сам не міняє: віддачу сторінка рахує сама, а суперника або видно, або ні */
  const heat = (f, t) => { f.due = min(f.due, t); };
  /* постріл несе, скільки тактів тому він був; коли саме піде знімок, наперед не відомо, тож це число дописує encode */
  const fired = (f, code, a, b, c, d, e, g, h, i) => { const p = f.soft, o = p.n; put(f, false, code, a, b, c, d, e, g, h, i); if (p.n > o) { f.lo[f.nl] = o + (code === EV.SHOT ? 2 : 1); f.lt[f.nl++] = M.tick; } };
  const o3 = [0, 0, 0];
  E.events = ev => { const t = M.tick; for (const e of ev) if (e[0] === 'boom' && e[1] === 2) fog.push({ x: e[2], y: e[3], z: e[4], t }); while (fog.length && t - fog[0].t > SMOKE.life * HZ) fog.shift(); if (!F.length) { for (const e of ev) if (e[0] === 'item') item(e); return; }
    for (const e of ev) switch (e[0]) {
      case 'shot': { const id = e[1], s = S[id], g = e[2], supp = e[6] ? 1 : 0, yaw = uYaw(e[4]), pit = uPit(e[5]), hear = GUNS[g].hear * (supp ? SEE.snd : 1), ox = s.x, oy = s.y + gunH(s), oz = s.z, q = cos(pit), dx = sin(yaw) * q, dy = sin(pit), dz = cos(yaw) * q; let len = -1;
        for (const f of F) { const w = f.id; if (w === id) { if (f.show) fired(f, EV.SHOT, id, g, 0, supp, e[3], yaw, pit); continue; } if (f.V.on[id]) { fired(f, EV.SHOT, id, g, 0, supp, e[3], yaw, pit); continue; }
          const wx = X[w] - ox, wy = H[w] + 1.2 - oy, wz = Z[w] - oz, d2 = wx * wx + wz * wz; if (d2 <= hear * hear) { const d = sqrt(d2); put(f, false, EV.SND, g, supp, Math.atan2(-wx, -wz), supp && d > 60 ? -1 : d); }
          let k = wx * dx + wy * dy + wz * dz; if (k < 4 || k > 700) continue; if (len < 0) len = Y.ray(ox, oy, oz, dx, dy, dz, 700, M.doors, null); if (k > len) k = len; o3[0] = ox + dx * k; o3[1] = oy + dy * k; o3[2] = oz + dz * k; const px = X[w] - o3[0], py = H[w] + 1.2 - o3[1], pz = Z[w] - o3[2]; if (px * px + py * py + pz * pz < SEE.trace * SEE.trace) fired(f, EV.TRACE, g, 0, supp, o3[0], o3[1], o3[2], yaw, pit); } break; }
      case 'stab': for (const f of F) if (f.id === e[1] ? f.show : f.V.on[e[1]]) put(f, false, EV.STAB, e[1], e[2]); break;
      case 'hit': { const by = e[1], id = e[2]; for (const f of F) { if (f.id === id) { heat(f, t); const a = by >= 0 && by !== id ? S[by] : f.boom; put(f, true, EV.HITME, a ? Math.atan2(a.x - X[id], a.z - Z[id]) : 0, e[4], e[3]); } else if (f.id === by) heat(f, t), put(f, true, EV.HIT, id, e[3], e[5], e[6] ?? S[by].shotNo); else if (f.V.on[id]) put(f, false, EV.HURT, id, e[3]); } break; }
      case 'die': for (const f of F) put(f, true, EV.DIE, e[1], e[2], e[3], e[4]); break;
      case 'door': { const d = W.doors[e[1]]; for (const f of F) { put(f, true, EV.DOOR, e[1], e[2]); if (d && abs(d.x - X[f.id]) < 40 && abs(d.z - Z[f.id]) < 40) f.now = true; } break; }
      case 'throw': for (const f of F) { const w = f.id, dx = e[3] - X[w], dz = e[5] - Z[w], d2 = dx * dx + dz * dz, me = w === e[1], vis = me || f.V.on[e[1]]; if (me && !f.show) continue; if (vis ? d2 < 14400 : d2 < 2025) put(f, true, EV.THROW, vis ? e[1] : -1, e[2], e[3], e[4], e[5], e[6], e[7], e[8]); } break;
      case 'boom': for (const f of F) { const dx = e[2] - X[f.id], dz = e[4] - Z[f.id], d2 = dx * dx + dz * dz; if (d2 < 250000) { put(f, true, EV.BOOM, e[1], e[2], e[3], e[4]); if (d2 < 3600) heat(f, t); if (d2 < 400 && e[1] < 2) f.boom = { x: e[2], z: e[4] }; } } break;
      case 'item': item(e); break;
      case 'land': case 'heal': { const c = e[0] === 'land' ? EV.LAND : EV.HEAL; for (const f of F) if (f.V.on[e[1]]) put(f, false, c, e[1]); break; } } };
  function item(e) { const id = e[1], k = e[2]; if (id >= DROPPED) { if (k) drops.set(id, { id, k, n: e[3], x: e[4], y: e[5], z: e[6] }); else drops.delete(id); }
    for (const f of F) { if (!k) { if (knows(f, id)) { put(f, true, EV.ITEM, id, 0); if (id >= DROPPED) f.kp.delete(id); } } else if (id < DROPPED) { if (knows(f, id)) put(f, true, EV.ITEM, id, k, e[3]); } else { const dx = e[4] - X[f.id], dz = e[6] - Z[f.id]; if (dx * dx + dz * dz < 2025) { f.kp.add(id); put(f, true, EV.ITEM, id, k, e[3], e[4], e[5], e[6]); } } } }

  /* раз на такт, після M.step(): де хто є; третина бійців — «де буде»; чия черга — той дивиться */
  const spots = t => { for (let k = 0; k < S.length; k++) { const s = S[k], i = s.id; up[i] = s.alive ? 1 : 0; fly[i] = s.air === 2 ? 1 : 0; X[i] = s.x; H[i] = s.y; Z[i] = s.z; sn[i] = sin(s.yaw); cs[i] = cos(s.yaw); if (F.length) { place(i, s.x, s.y, s.z, stanceF(s), s.lean, L0, D0); if (s.alive && (t + i) % 3 === 0) ahead(s); } } };
  E.tick = () => { const t = M.tick; spots(t);
    for (const f of F) { if (f.b !== undefined) { const b = S[f.id].inp ? S[f.id].inp.b & 792 : 0; if (b !== f.b) { f.b = b; ahead(S[f.id]); f.now = true; } }   // встає чи вихиляється — дивимось одразу, не чекаючи черги
      if (f.now || (t + f.id) % SEE.every === 0) { if (f.now) ahead(S[f.id]); const g = f.fresh || (t + f.id * 5) % 24 < SEE.every; look(f); if (g) { if (f.fresh) f.gx = NEVER; f.fresh = false; goods(f); } } } };
  /* Перший погляд і перший список речей — ще під час відліку, по одному глядачу: інакше перший такт робив би це одразу за всіх (сто гравців — 20 мс). До першого такту ніхто не рухається, тож побачене те саме */
  let ready = false;
  E.first = f => { if (!f.fresh || M.tick) return; f.fresh = false; if (!ready) { ready = true; spots(0); } ahead(S[f.id]); const d = f.due; look(f); f.due = d; f.gx = NEVER; goods(f); };
  E.quant = () => { if (Q.tick !== M.tick) Q.take(S, M.tick, W.hAt); };

  E.open = id => { const f = { id, V: makeView(), seen: new Int32Array(CAP).fill(NEVER), real: new Int32Array(CAP).fill(NEVER), gx: NEVER, gz: 0, first: new Int32Array(CAP), how: new Uint8Array(CAP), n: id, k: id, b: 0, hard: pen(4096), soft: pen(1024), stock: pen(4096), kb: new Uint8Array(W.B.length), kp: new Set(), now: true, fresh: true, over: false, boom: null, step: 2, calm: false, lo: new Uint16Array(256), lt: new Int32Array(256), nl: 0, show: false, ai: false, ack: 0, lead: 0, due: 0, at: -1, subs: new Set() }; for (const s of fog) put(f, true, EV.BOOM, 2, s.x, s.y, s.z, (M.tick - s.t) / HZ); F.push(f); return f; };
  E.close = f => { const k = F.indexOf(f); if (k >= 0) F.splice(k, 1); };

  /* знімок глядачеві f; повертає довжину. show — додати його самого й точний приціл (дивляться його очима або за нього грає ШІ).
     Частота — за тим, що відбувається: видно когось ближче 40 м (у прицілі — в півтора раза, з оптикою вчетверо далі) — 15 разів на секунду; перед очима когось видно до 100 м — 10; решта (далеко, за спиною, за стіною, нікого) — 7,5.
     Сторінка знає крок із шапки й лише тримає картинку на 33–66 мс далі в минулому, а запис у сокет — найдорожче, що робить сервер. З'явився новий, вийшов з-за стіни той, хто поруч, влучили, мене поправили — знімок іде в той самий такт, черги не чекає */
  E.encode = (f, b, step) => { E.quant(); const t = M.tick, V = f.V, me = S[f.id], seen = f.seen, g = me.guns[me.slot], x = X[f.id], z = Z[f.id]; const real = f.real; let n = 0, fl = 0, close = 1e9, front = 1e9;
    if (zo.r !== undefined) { let dx = x - zo.x, dz = z - zo.z; if (dx * dx + dz * dz <= zo.r * zo.r) fl |= FLAG.INSIDE; if (zo.known) { dx = x - zo.nx; dz = z - zo.nz; if (dx * dx + dz * dz <= zo.nr * zo.nr) fl |= FLAG.NEXT; } }
    if (f.ai) fl |= FLAG.AI; if (me.boostT > 0) fl |= FLAG.BOOST; if (me.blocked) fl |= FLAG.BLOCKED; if (me.hp < 71 && me.heal[0] + me.heal[1] > 0 && me.act !== 2) fl |= FLAG.HEAL;
    let o = putOwn(b, putHead(b, 0, t, f.lead, step, f.ack), me, g ? GUNS[g.g].cal : -1, fl);
    const aim = me.aimT > .3, lens = !g ? 1 : g.g === 6 ? .22 : g.x3 ? .3 : .66, ax = sn[f.id], az = cs[f.id]; for (let j = 0; j < S.length; j++) { if (j === f.id) continue; if (up[j] && t - seen[j] <= SEE.mem) { const dx = X[j] - x, dz = Z[j] - z, d = sqrt(dx * dx + dz * dz); key[j] = aim && dx * ax + dz * az > d * .993 ? d * lens : d; if (t - real[j] <= SEE.rest && key[j] < front) { if (key[j] < close) close = key[j]; if (dx * ax + dz * az > d * .34) front = key[j]; } ord[n++] = j; } else if (V.drop(j) && up[j]) put(f, true, EV.OUT, j); }
    if (n > 12) for (let a = 1; a < n; a++) { const j = ord[a], w = key[j]; let c = a - 1; while (c >= 0 && key[ord[c]] > w) { ord[c + 1] = ord[c]; c--; } ord[c + 1] = j; }
    if (f.show && up[f.id]) { o = V.put(Q, f.id, b, o); o = putEv(b, o, EV.LOOK, me.yaw, me.pitch); } else if (V.on[f.id]) V.drop(f.id);
    f.k++; for (let q = 0; q < n; q++) { const j = ord[q]; o = V.put(Q, j, b, o, q < 12 || (q < 24 ? (f.k + j) % 3 === 0 : (f.k + j) % 6 === 0)); }
    const h = f.hard, s = f.soft; for (let q = 0; q < f.nl; q++) s.b[f.lo[q]] |= min(3, t - f.lt[q]) << 3; f.nl = 0; for (let q = 0; q < h.n; q++) b[o++] = h.b[q]; for (let q = 0; q < s.n; q++) b[o++] = s.b[q]; h.n = s.n = 0; f.at = t; f.step = b[4] = close < SEE.close ? step : front < SEE.calm ? step + 1 : step + 2; f.calm = f.step > step; return o; };
  /* хто долучається до чужого потоку: все, що цей потік уже знає, одним знімком і одним списком речей */
  E.key = (f, b, step) => { const me = S[f.id], g = me.guns[me.slot]; let o = putOwn(b, putHead(b, 0, f.at, 0, step, 0), me, g ? GUNS[g.g].cal : -1, 0); o = f.V.key(b, o); for (const id of f.kp) { const it = id >= DROPPED && drops.get(id); if (it) o = putEv(b, o, EV.ITEM, id, it.k, it.n, it.x, it.y, it.z); } for (const s of fog) o = putEv(b, o, EV.BOOM, 2, s.x, s.y, s.z, (M.tick - s.t) / HZ); return o; };
  E.known = (f, b) => { let o = 0; b[o++] = 6; for (let q = 0; q < W.B.length; q++) if (f.kb[q]) for (const id of stock.house[q]) { const it = M.items.get(id); if (it && it.k) o = putStock(b, o, id, it.k, it.n); } for (const id of f.kp) if (id < DROPPED) { const it = M.items.get(id); if (it && it.k) o = putStock(b, o, id, it.k, it.n); } return o; };
  E.pos = (i, k) => k === 0 ? X[i] : k === 1 ? H[i] : Z[i]; E.free = free; E.place = place;
  return E; }

/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════
   ЗАПИС ДЛЯ СТОРІНКИ СТРІМУ: усі живі, 15 разів на секунду, точні події. Останні 60 с лежать у пам'яті: перезавантажена сторінка отримує їх пачкою.
   Кожні 10 с — «ключ»: повний стан, від якого починається ланцюжок різниць.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════ */
export function makeTape({ M, E }) { const H = makeHostView(), KEY = 150, KEEP = 900, HOLD = 4, T = { fr: [], tk: [], keys: [], base: 0, due: 0, bytes: 0, lost: 0 }, S = M.S, hAt = E.W.hAt;
  /* кадр виходить на чотири знімки пізніше (0,27 с): тоді вже видно, хто біжить рівно, і його проміжні стани не шлемо (makeHostView). Сторінка стріму й так показує бій із запізненням */
  const ring = Array.from({ length: HOLD + 1 }, () => ({ q: makeQuant(), p: pen(16384) })), next = []; let p = ring[0].p, n = 0;
  const put = (code, a, b, c, d, e, f, g, h) => { if (room4(p, evSize(code))) p.n = putEv(p.b, p.n, code, a, b, c, d, e, f, g, h); else T.lost++; };
  T.events = ev => { const t = M.tick; for (const e of ev) switch (e[0]) {
    case 'shot': put(EV.SHOT, e[1], e[2], clamp(T.due - t, 0, 3), e[6] ? 1 : 0, e[3], uYaw(e[4]), uPit(e[5])); break; case 'stab': put(EV.STAB, e[1], e[2]); break; case 'hit': put(EV.DMG, e[1], e[2], e[3], e[5], e[4]); break; case 'die': put(EV.DIE, e[1], e[2], e[3], e[4]); break; case 'door': put(EV.DOOR, e[1], e[2]); break;
    case 'throw': put(EV.THROW, e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8]); break; case 'boom': put(EV.BOOM, e[1], e[2], e[3], e[4]); break; case 'item': put(EV.ITEM, e[1], e[2], e[3], e[4], e[5], e[6]); break; case 'land': put(EV.LAND, e[1]); break; case 'heal': put(EV.HEAL, e[1]); break;
    case 'shellwarn': put(EV.WARN, e[1], e[2], (e[3] - t) / HZ); break; case 'crate': put(EV.CRATE, e[1], e[3], e[4], (e[5] - t) / HZ); break; case 'order': put(EV.ORDER, e[1], e[2]); break; } };
  T.mark = (id, m) => put(EV.KIND, id, m);
  T.rec = b => { ring[n % (HOLD + 1)].q.take(S, M.tick, hAt); n++; const w = ring[n % (HOLD + 1)]; let m = null; if (n > HOLD) m = emit(b, w); p = w.p; p.n = 0; return m; };
  function emit(b, w) { const i = T.base + T.fr.length, Q = w.q; if (i % KEY === 0) T.keys.push({ i, m: Buffer.from(b.subarray(0, H.key(b, putHostHead(b, 0, T.fr.length ? T.tk[T.tk.length - 1] : 0)))) }); for (let k = 0; k < HOLD; k++) next[k] = ring[(n + 1 + k) % (HOLD + 1)].q;
    let o = putHostHead(b, 0, Q.tick); for (let k = 0; k < S.length; k++) o = H.put(Q, S[k].id, b, o, next, HOLD); const e = w.p; for (let q = 0; q < e.n; q++) b[o++] = e.b[q]; const m = Buffer.from(b.subarray(0, o)); T.fr.push(m); T.tk.push(Q.tick); T.bytes += o;
    if (T.fr.length > KEEP + KEY) { const c = T.keys[1].i - T.base; T.fr.splice(0, c); T.tk.splice(0, c); T.keys.shift(); T.base += c; } return m; }
  /* з якого кадру продовжувати: сторінка знає такт останнього — далі ті самі різниці; інакше −1 (від найстарішого ключа) */
  T.find = tick => { const k = T.tk.indexOf(tick); return k < 0 ? -1 : T.base + k + 1; };
  return T; }

/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════
   ЧЕРГА ВВОДУ. Сервер виконує кожен такт гравця щонайбільше раз і по порядку, у середньому один за один свій такт — швидше за час рухатись неможливо.
   Усе тримається на номері такту, який сторінка дала вводу. label росте рівно на 1 за такт сервера; last — до якого номера життя бійця вже остаточне.
   Ввід запізнився — боєць поки рухається навмання (6 тактів так само, далі стоїть): це здогад, match.js пам'ятає стан до нього (M.guess). Справжні вводи прийшли не пізніше ніж за BANK тактів — здогад скасовується, пропущене проживається за раз (M.late):
   сторінка передбачила саме це, тож у гравця нічого не смикається. Пізніше — здогад уже став правдою (M.settle), а старі вводи викидаємо; натиснуті в них кнопки переходять у наступний.
   owe — скільки останніх тактів лише здогад. lead — найменший запас за час від минулого знімка; менше нуля — скільки разів вводу забракло.
   c = q.turn(такт) → скільки вводів прожити зараз (0 — здогад, він у q.in), далі c разів q.next(такт) → ввід; його номер — q.last.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════ */
const EDGE = 1 | 32 | 64 | 128 | 1024 | 2048 | 4096, SLOTB = 57344;
/* стільки тактів (0,43 с) чекаємо на запізнілий увід людини: повтор загубленого пакета вкладається майже завжди. Більше — ні: хто навмисне притримує пакети, той виграв би схований крок */
export const BANK = 13;
export function makeQueue() { const N = 64, tk = new Float64Array(N), qb = new Uint16Array(N), qm = new Uint8Array(N), qy = new Uint16Array(N), qp = new Int16Array(N), qs = new Uint16Array(N);
  let h = 0, hi = 0, pb = 0, carry = 0, slot = 0, wait = 0, gone = false, wmin = 99, wn = 0, fat = 0, low = 99, lm = 0, ly = 0, lp = 0, lb = 0;
  const q = { n: 0, in: { b: 0, mv: 0, yaw: 0, pitch: 0 }, last: 0, owe: 0, lost: 0, back: 0, label: 0, dirty: false, moved: 0, starved: 0, dropped: 0 };
  q.reset = (label, tick, yaw = 0, pitch = 0) => { q.n = h = 0; hi = q.last = q.label = label; q.owe = q.lost = q.back = carry = slot = pb = wait = wn = fat = 0; gone = false; wmin = low = 99; q.moved = tick; q.dirty = false; q.in.b = q.in.mv = 0; q.in.yaw = yaw; q.in.pitch = pitch; };
  const drop = n => { for (; n > 0 && q.n; n--) { const b = qb[h]; carry |= b & ~pb & EDGE; if (b & SLOTB && (b & SLOTB) !== (pb & SLOTB)) slot = b & SLOTB; pb = b; if (tk[h] > q.last) q.last = tk[h]; h = h + 1 & N - 1; q.n--; q.dropped++; } q.dirty = true; }, skip = () => { q.owe = 0; if (q.last > q.label) q.label = q.last; };
  q.push = (m, tick) => { let got = 0; for (let k = 0; k < m.n; k++) { const t = m.first + k; if (t <= hi) continue; if (q.n === N) drop(1); const i = h + q.n & N - 1; tk[i] = hi = t; qb[i] = m.b[k]; qm[i] = m.mv[k]; qy[i] = m.yaw[k]; qp[i] = m.pitch[k]; qs[i] = m.seenQ - 4 * (m.n - 1 - k); q.n++; got++; if (m.b[k] !== lb || m.mv[k] !== lm || m.yaw[k] !== ly || m.pitch[k] !== lp) { lb = m.b[k]; lm = m.mv[k]; ly = m.yaw[k]; lp = m.pitch[k]; q.moved = tick; } } return got; };
  q.same = m => { for (let k = 0; k < m.n; k++) if (m.b[k] !== lb || m.mv[k] !== lm || m.yaw[k] !== ly || m.pitch[k] !== lp) return false; return true; };
  /* Номери стрибнули вперед (сторінка завмирала) — до 6 тактів чекаємо, щоб запас уводу не зник, далі стрибаємо й ми. Запас, більший за 8 тактів 10 с поспіль, — зайва затримка: по одному викидаємо (сторінка й сама сповільнюється після затику сервера, тож не поспішаємо) */
  q.turn = tick => { if (q.n > 45) { drop(q.n - 6); skip(); } while (q.n && tk[h] <= q.last) drop(1); const want = q.label + 1;
    if (q.n && tk[h] > want) { if (tk[h] - want > 6 || ++wait > 6) q.label = tk[h] - 1; } else wait = 0;
    if (q.n && tk[h] <= q.label + 1) { const to = ++q.label; let c = 0; while (c < q.n && c < 16 && tk[h + c & N - 1] <= to) c++; q.owe = to - tk[h + c - 1 & N - 1]; const left = q.n - c; if (q.lost) { q.lost = 0; q.dirty = true; } gone = false; wait = 0;
      if (left < wmin) wmin = left; if (++wn >= 60) { if (wmin > 8 && ++fat > 5) { drop(1); skip(); } else if (wmin <= 8) fat = 0; wn = 0; wmin = 99; } if (left < low) low = left; return c; }
    const u = q.in; q.label++; q.lost++; q.starved++; if (q.owe < BANK && !gone) q.owe++; else { gone = true; q.owe = 0; q.last = q.label; } low = low < 0 ? low - 1 : -1; if (q.lost > 6) { u.b = pb & 24; u.mv = 0; } else u.b = pb & 798; return 0; };
  q.next = tick => { const u = q.in, b = qb[h]; u.b = b | carry | (b & SLOTB ? 0 : slot); u.mv = qm[h]; u.yaw = qy[h]; u.pitch = qp[h]; const d = tick * 4 - qs[h] & 65535; q.back = d > 32767 ? 0 : d; pb = b; carry = slot = 0; q.last = tk[h]; h = h + 1 & N - 1; q.n--; return u; };
  q.lead = () => { const v = low === 99 ? q.n : low; low = 99; return v; };
  return q; }

/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════
   ЧЕСНІСТЬ (SPEC 10.6): сервер і так не вірить жодному влучанню зі сторінки; тут лише рахуємо те, що видає програму-помічника, і показуємо стримеру біля переможця. Нікого не банимо самі.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════ */
export function makeJudge() { const A = Array.from({ length: CAP }, () => ({ shots: 0, got: 0, hits: 0, heads: 0, far: 0, farHits: 0, snap: 0, snapHead: 0, snapT: -99, re: [], yaw: 0, n: 0 }));
  return { A,
    input(id, u, tick) { const a = A[id], y = u.yaw, d = abs((y - a.yaw << 16) >> 16) / 65536 * TAU; a.yaw = y; if (a.n++ && d > .35) { a.snap++; a.snapT = tick; } },
    shot(id) { A[id].shots++; }, got(id) { A[id].got++; },   // got — влучання бійця, хто б ним не керував (для підсумку); hits — лише рукою людини (для перевірки на чесність)
    hit(id, zone, dist, tick, first) { const a = A[id]; a.hits++; if (zone === 2) { a.heads++; if (tick - a.snapT < 5) a.snapHead++; } if (dist > 25) a.farHits++; if (first > 0 && tick - first < 45 && a.re.length < 64) a.re.push(tick - first); },
    verdict(id) { const a = A[id], why = [], re = a.re.slice().sort((p, q) => p - q), m = re.length ? re[re.length >> 1] / HZ : 0; if (a.shots > 40 && a.hits / a.shots > .8) why.push('попаданий ' + round(a.hits / a.shots * 100) + '%'); if (a.hits > 14 && a.heads / a.hits > .6) why.push('в голову ' + round(a.heads / a.hits * 100) + '%'); if (a.snapHead > 5) why.push('рывки точно в голову: ' + a.snapHead); if (re.length > 5 && m < .17) why.push('реакция ' + m.toFixed(2) + ' с');
      return { ok: !why.length, why: why.join(', '), shots: a.shots, hits: a.hits, heads: a.heads, react: +m.toFixed(2) }; } }; }

/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════
   ЯДРО МАТЧУ: карта, промені й дороги — одні на процес, вантажаться при першому відкритті гри (не на старті сайту), частинами, щоб інші ігри не завмирали
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════ */
let CORE = null;
const breath = () => new Promise(r => setImmediate(r));
export function loadCore() { return CORE ||= (async () => { const at = f => import('./public/br3/core/' + f), [{ loadWorld }, { makeRay }, { makeMatch }] = await Promise.all([at('world.js'), at('ray.js'), at('match.js')]), buf = await fs.promises.readFile(MAP_FILE); await breath(); const W = loadWorld(buf); await breath(); const Y = makeRay(W); await breath(); if (Y.prep) Y.prep(); await breath();
  let nav = null, brain = null; try { const n = await at('nav.js'); brain = await at('brain.js'); if (n.makeNavSteps) { const g = n.makeNavSteps(W); let q; while (!(q = g.next()).done) await breath(); nav = q.value; } else nav = n.makeNav(W); } catch (e) { console.log('br3: ШІ не піднявся —', e.message); brain = null; }
  return { W, Y, mute: !brain, match: o => makeMatch({ ...o, W, Y, brain: brain ? M => brain.makeBrain(M, nav, o.seed) : null }) }; })().catch(e => { CORE = null; throw e; }); }

/* Репетиція. Перший матч процесу біжить непрогрітим кодом: перший такт 15 мс замість 2, а весь бій у півтора раза дорожчий. Тож одразу після завантаження карти, поки чат ще вибирає клітинки, граємо сам на сам
   50 секунд маленького бою з п'ятнадцятьма глядачами — потроху: попрацювали 2 мс, учетверо довше відпочили. Почався справжній матч — репетицію кидаємо: далі гріє він. Раз на процес, назовні нічого не видно */
const REHEARSED = new WeakSet();
export async function rehearse(C, quit = () => false) { if (C.mute !== false || REHEARSED.has(C.W)) return 0; REHEARSED.add(C.W); const M = C.match({ seed: 7, speed: 1, fill: 100, test: true, events: true, area: { x: 3, y: 3, w: 4, h: 4 } }), b = new Uint8Array(16384); for (let i = 0; i < 60; i++) M.add({ nick: 'r' + i, plat: 'kick', kind: 0, cell: 33 + i % 4 + i % 3 * 10 });
  M.begin(); const E = makeEyes({ M, W: C.W, Y: M.Y || C.Y }), T = makeTape({ M, E }); for (let i = 0; i < 100; i += 7) E.open(i); let sum = 0; while (M.tick < 1500 && M.phase !== 'over' && !quit()) { const t = performance.now(); let ms = 0; do { M.step(); M.zone.at(M.tick / HZ, E.zo); E.tick(); if (M.ev.length) { E.events(M.ev); T.events(M.ev); } if (T.due <= M.tick) { T.rec(b); T.due = M.tick + 2; }
      for (let k = E.F.length - 1; k >= 0; k--) { const f = E.F[k]; if (!M.S[f.id].alive) E.close(f); else if (f.due <= M.tick) { f.stock.n = 0; E.encode(f, b, 2); f.due = M.tick + f.step; } } ms = performance.now() - t; } while (ms < 2); sum += ms; await new Promise(r => { const h = setTimeout(r, max(4, ms * 4)); if (h.unref) h.unref(); }); }
  /* початок матчу (розкласти речі, перший погляд, перші думки ШІ) у кожному матчі буває раз, тож сам не розігріється ніколи: граємо його ще чотири рази, шматками */
  const rest = () => new Promise(r => { const h = setTimeout(r, 40); if (h.unref) h.unref(); }), part = async f => { const t = performance.now(); f(); sum += performance.now() - t; await rest(); };
  for (let k = 0; k < 4 && !quit(); k++) { const m = C.match({ seed: 11 + k, speed: 1, fill: 100, test: true, events: true }); for (let i = 0; i < 80; i++) m.add({ nick: 'r' + i, plat: 'kick', kind: 0, cell: (i * 37 + 11) % 100 }); await part(() => m.begin()); if (quit()) break; const e = makeEyes({ M: m, W: C.W, Y: m.Y || C.Y }); for (let i = 0; i < 100; i++) e.open(i).due = 1 + (i & 3); for (let a = 0; a < 100 && !quit(); a += 25) await part(() => { for (let i = a; i < a + 25; i++) e.first(e.F[i]); });
    for (let q = 0; q < 4 && !quit(); q++) await part(() => { m.step(); m.zone.at(m.tick / HZ, e.zo); e.tick(); for (const f of e.F) if (f.due <= m.tick) { f.stock.n = 0; e.encode(f, b, 2); f.due = m.tick + f.step; } }); }
  return sum; }

/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════
   ПРИЙМАННЯ ВВОДУ. Сто гравців — це 1500 крихітних пакетів на секунду, і на кожен Node виділяє 64 КБ пам'яті, будує буфер, штовхає його в потік, а бібліотека ws розбирає; усе разом коштує більше за сам бій.
   Тому сокет гравця читає в один спільний буфер (той самий механізм, що й опція onread у net.connect), і кадр вводу розбираємо на місці. Усе інше (текст, ping, обрізок, довгий кадр) іде звичайною дорогою.
   Для вже прийнятого сокета Node такої опції не дає, тож вмикаємо її самі; чи вона справді працює в цій версії Node, один раз на процес питає probe() на справжньому сокеті: не так — лишається звичайна дорога (BR3_PLAIN=1 — лишити її навмисне)
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════ */
const POT = Buffer.allocUnsafeSlow(65536);                                // один на всі сокети: хто читає, бере з нього числа одразу й нічого собі не лишає
function tap(s, got) { const h = s._handle, q = Object.getOwnPropertySymbols(s), key = n => q.find(k => k.description === n), buf = key('kBuffer'), cb = key('kBufferCb'), gen = key('kBufferGen'); if (!h || typeof h.useUserBuffer !== 'function' || s.encrypted || !buf || !cb || !gen || s[buf] || s[cb] || s[gen]) return false; s[cb] = got; s[gen] = null; s[buf] = POT; h.useUserBuffer(POT); return true; }
let TAP = null;
export const probe = () => TAP ||= new Promise(ok => { if (process.env.BR3_PLAIN) { ok(false); return; } let c = null, srv = null, n0 = 0, text = ''; const done = v => { clearTimeout(t); try { if (c) c.destroy(); if (srv) srv.close(); } catch { /* ок */ } ok(v); }, t = setTimeout(done, 3000, false); if (t.unref) t.unref();
  try { srv = net.createServer(s => { s.on('error', () => done(false)); s.on('data', d => { text += d; }); s.on('end', () => done(n0 === 3 && text === 'решта')); if (!tap(s, (n, b) => { if (b === POT && n === 3 && b[0] === 7 && b[2] === 9) { n0 += n; c.end('решта'); return true; } return s.push(Buffer.from(b.subarray(0, n))); })) { done(false); return; } c.write(Buffer.from([7, 8, 9])); });
    srv.on('error', () => done(false)); srv.listen(0, '127.0.0.1', () => { c = net.connect(srv.address().port, '127.0.0.1'); c.on('error', () => done(false)); }); if (srv.unref) srv.unref(); } catch { done(false); } });

const DTM = 1000 / HZ, STALL_MS = 250, CODE_TTL_MS = 20 * 60000, HOST_GRACE_MS = 15000, RESULT_MS = 10 * 60000, PAUSE_MS = 120000, TOKEN_TTL_MS = 12 * 3600000;
const MAX_CODES = 900, MAX_GUESTS = 300, MAX_SOCKETS = 2000, MAX_TOKENS = 5000, MAX_PICKS = 20000, MAX_LIST = 20480, ALL_IN_MS = 10000, TRIES = 6, HOST_BUF = 256 * 1024, PLAYER_BUF = 16 * 1024;
const LOAD = [300, 400, 500];                                             // мс роботи на секунду: 10 знімків замість 15 · нові гравці чекають, грає ШІ · другий великий матч не почати

export function createBr3Relay({ server, hostRoom, playerRoom, isBanned = () => false, ignore = () => false, dev = false, speed = 1, core = null }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024, perMessageDeflate: false }), rooms = new Map(), live = new Set(), rid = id => typeof id === 'string' && id ? id.toLowerCase().slice(0, 64) : 'main';
  const T0 = Date.now(), P0 = performance.now(), clock = () => T0 + (performance.now() - P0) * speed;   // рівний годинник: переведення системного часу матчу не зламає
  const B = new Uint8Array(65536), IN = makeInput(), load = core ? async () => core : loadCore, log = (r, e) => { if (r.bad++ < 5) console.log('br3 [' + r.id + ']', e && e.stack || e); };
  const room = id => { id = rid(id); let r = rooms.get(id); if (!r) rooms.set(id, r = { id, open: false, only: null, host: null, hostGone: 0, socks: new Set(), players: new Map(), tokens: new Map(), codes: new Map(), phase: 'map', cfg: { timer: 0, auto: false, tempo: 1, fill: 60, events: true }, picks: new Map(), seq: 0, sent: 0, pickT: null, save: null, fin: null, tries: new Map(), me: null, tickets: new Map(), until: 0, lobT: null, lobAt: 0, g: null, res: null, wait: null, bad: 0, out: 0, cells: new Uint16Array(100) }); return r; };
  /* помилка гасне у своїй кімнаті; якщо матч сиплеться три секунди поспіль — закриваємо лише його */
  const safe = (r, fn) => { try { return fn(); } catch (e) { log(r, e); if (r.g && ++r.g.bad > 90) { try { endGame(r, 'Матч остановлен: внутренняя ошибка.'); } catch (x) { log(r, x); r.g = null; r.phase = 'map'; r.fin = null; live.delete(r); } } } };

  /* ── витрати: скільки мілісекунд роботи на секунду, середнє за 5 с ── */
  const cost = { ms: new Float64Array(5), k: 0, at: performance.now(), avg: 0, total: 0 };
  const spend = ms => { cost.ms[cost.k] += ms; cost.total += ms; };
  const meter = () => { const t = performance.now(), s = (t - cost.at) / 1000; if (s < .95) return; cost.at = t; cost.ms[cost.k] /= s; cost.avg = cost.ms.reduce((a, b) => a + b, 0) / 5; cost.k = (cost.k + 1) % 5; cost.ms[cost.k] = 0; };
  const valve = () => cost.avg > LOAD[2] ? 3 : cost.avg > LOAD[1] ? 2 : cost.avg > LOAD[0] ? 1 : 0;

  /* ── надсилання. Двійкове — готовим кадром WebSocket в одному буфері: один запис у сокет замість двох (дешевше на третину) ── */
  const up = ws => !!ws && ws.readyState === 1, buffered = ws => ws.bufferedAmount || 0;
  const head = (n, op) => { const h = n < 126 ? 2 : n < 65536 ? 4 : 10, m = Buffer.allocUnsafe(h + n); m[0] = 128 | op; if (h === 2) m[1] = n; else if (h === 4) { m[1] = 126; m[2] = n >> 8; m[3] = n; } else { m[1] = 127; m.writeBigUInt64BE(BigInt(n), 2); } return m; };
  function frame(b, n) { const m = head(n, 2), h = m.length - n; if (n < 128) for (let k = 0; k < n; k++) m[h + k] = b[k]; else m.set(n === b.length ? b : b.subarray(0, n), h); return m; }
  const text = s => { const n = Buffer.byteLength(s), m = head(n, 1); m.write(s, m.length - n); return m; };
  /* кілька готових кадрів в одному буфері — один запис: кожен запис у сокет коштує однаково, хоч 40 байтів, хоч 400 */
  const glue = (...a) => { let n = 0; for (const m of a) if (m) n += m.length; const w = Buffer.allocUnsafe(n); n = 0; for (const m of a) if (m) { w.set(m, n); n += m.length; } return w; };
  /* post — лист, який може зачекати до 4 тактів: іде ПЕРЕД наступним повідомленням цьому ж сокету, тим самим записом. mailed — відправити, якщо наступного не буде */
  const post = (ws, m) => { if (up(ws)) ws._mail = ws._mail ? glue(ws._mail, m) : m; }, mailed = (r, ws) => { if (ws && ws._mail) { const m = ws._mail; ws._mail = null; bin(r, ws, m); } };
  const bin = (r, ws, m) => { if (!up(ws)) return; if (ws._mail) { m = glue(ws._mail, m); ws._mail = null; } try { const s = ws._socket; if (s && s.writable) s.write(m); r.out += m.length; ws._out = (ws._out || 0) + m.length; ws._msgs = (ws._msgs || 0) + 1; } catch { /* сокет помер */ } };
  const raw = (r, ws, s) => { if (up(ws)) bin(r, ws, text(s)); }, send = (r, ws, o) => raw(r, ws, JSON.stringify(o));
  const err = (r, m) => send(r, r.host, { t: 'err', m }), toAll = (r, o) => { const m = text(JSON.stringify(o)); for (const p of r.players.values()) bin(r, p.ws, m); }, bye = (ws, code, why) => { try { if (ws.readyState === 1) ws.send('{"t":"bye","c":' + code + '}'); ws.close(code, why); } catch { /* ок */ } };   // код закриття дорогою через Cloudflare губиться (доходить 1005), тож причину кажемо ще й повідомленням bye

  /* ── люди. Ключ — платформа:нік малими: однаковий нік на різних платформах — різні люди ── */
  const PLAT = { __proto__: null, youtube: 'youtube', yt: 'youtube', twitch: 'twitch' }, platOf = v => typeof v === 'string' && PLAT[v] || 'kick', str = v => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '', keyOf = (nick, plat) => plat + ':' + str(nick).trim().toLowerCase(), clean = n => str(n).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2066-\u2069]/g, '').trim().slice(0, 40);
  const allowed = (r, plat) => !r.only || (r.only === 'yt') === (plat === 'youtube'), banned = (r, nick) => { try { return !!isBanned(r.id, nick); } catch { return false; } }, online = p => !!(p && up(p.ws));
  const soldier = (r, p) => r.g && p.id >= 0 ? r.g.M.S[p.id] : null, alive = (r, p) => { const s = soldier(r, p); return !!(s && s.alive); };

  /* код — лише коли посилання вже діє. Фіналіст зайде завжди: межа гостей (MAX_GUESTS) його не стосується */
  function giveCode(r, ws) { if (ws._code || !r.open || r.phase === 'map') return; let c = null; if (r.codes.size < MAX_CODES) for (let i = 0; i < 300 && !c; i++) { const x = String(crypto.randomInt(1000, 10000)); if (!r.codes.has(x)) c = x; } if (!c) { if (!ws._full) { ws._full = true; send(r, ws, { t: 'full' }); } return; } ws._full = false; r.codes.set(c, { ws, at: Date.now() }); ws._code = c; send(r, ws, { t: 'code', code: c }); }
  const dropCode = (r, ws) => { if (ws._code) { r.codes.delete(ws._code); ws._code = null; } };
  function admit(r, ws) { if (ws._p) return; const w = ws._token && r.tokens.get(ws._token); if (w && (w.host || (allowed(r, w.plat) && !banned(r, w.nick) && roomFor(r, keyOf(w.nick, w.plat))))) { w.at = Date.now(); bind(r, ws, w.nick, w.plat, ws._token, w.host); } else giveCode(r, ws); }
  /* гість — людина не з фіналу: може прийти подивитись, але місць для таких обмаль */
  const roomFor = (r, key) => { if (r.fin && r.fin.by.has(key) || r.g && r.g.ids.has(key) || r.players.has(key)) return true; let n = 0; for (const k of r.players.keys()) if (!(r.fin && r.fin.by.has(k)) && !(r.g && r.g.ids.has(k))) n++; return n < MAX_GUESTS; };
  function newToken(r, nick, plat, host = false) { const k = keyOf(nick, plat); for (const [t, w] of r.tokens) if (keyOf(w.nick, w.plat) === k && !!w.host === host) r.tokens.delete(t); if (r.tokens.size >= MAX_TOKENS) r.tokens.delete(r.tokens.keys().next().value); const t = crypto.randomBytes(16).toString('hex'); r.tokens.set(t, { nick, plat, host, at: Date.now() }); return t; }
  function bind(r, ws, nick, plat, token, host = false) { const key = host ? 'host:' : keyOf(nick, plat); let p = r.players.get(key);
    if (p && p.ws && p.ws !== ws) { const old = p.ws; detach(r, p); p.ws = null; if (p.ctl) release(r, p, 'load'); old._p = null; bye(old, 4001, 'opened elsewhere'); }   // один нік — один пристрій: останній відкритий
    if (!p) r.players.set(key, p = { key, nick, plat, host, ws: null, id: -1, dev: 'pc', ctl: false, want: false, afk: false, why: '', q: makeQueue(), f: null, view: -1, own: 0, next: 0, self: 0, inv: 0, invAt: 0, junk: 0, ord: 0, refused: false, loaded: false });
    p.ws = ws; p.dev = ws._dev; ws._p = p; ws._token = token; fit(ws); dropCode(r, ws); p.want = p.loaded = false;
    if (r.g) p.id = r.g.ids.get(key) ?? -1; send(r, ws, { t: 'bound', nick: p.nick, plat, token, host: host || undefined, v: VER }); lobbyTo(r, ws); if (r.g) enter(r, p); lobby(r); return p; }
  function gone(r, p) { if (p.ctl) release(r, p, 'lost'); detach(r, p); p.ws = null; p.want = false; if (!alive(r, p)) r.players.delete(p.key); lobby(r); }   // боєць лишається в грі: веде ШІ, поки людина не повернеться

  /* ── чат. HIDDEN — невидимі знаки, які розширення дописують, щоб чат не вважав рядок повтором ── */
  const HIDDEN = /[\u0000-\u001f\u00ad\u034f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufe00-\ufe0f\ufeff\u{e0000}-\u{e01ef}]/gu;
  function chatCode(roomId, nick, text, plat) { if (typeof nick !== 'string' || typeof text !== 'string' || text.length > 200) return false; const r = rooms.get(rid(roomId)); if (!r || !r.open) return false; text = text.replace(HIDDEN, ''); const cell = text.length < 13 ? parseCell(text) : -1, m = cell < 0 && r.codes.size ? /!\s?(\d{4})(?!\d)/.exec(text) : null; if (cell < 0 && !m) return false;
    try { if (ignore(r.id, nick)) return false; } catch { return false; } nick = clean(nick); if (!nick) return false; plat = platOf(plat); const key = keyOf(nick, plat);
    return !!safe(r, () => { if (cell >= 0) { if (!allowed(r, plat) || banned(r, nick)) return false; return choose(r, key, nick, plat, cell); }
      const c = r.codes.get(m[1]); if (!c) { missed(r, key); return false; } if (!up(c.ws)) { r.codes.delete(m[1]); return false; } const q = r.tries.get(key); if (q && q.n >= TRIES) return false; if (banned(r, nick)) { send(r, c.ws, { t: 'denied', nick, why: 'ban' }); return false; } if (!allowed(r, plat)) { send(r, c.ws, { t: 'denied', nick, why: 'plat', only: r.only }); return false; } if (!roomFor(r, key)) { send(r, c.ws, { t: 'full' }); return false; }
      bind(r, c.ws, nick, plat, newToken(r, nick, plat)); return true; }); }
  /* хто вгадує чужі коди навмання, за хвилину встигне шість разів */
  function missed(r, key) { const q = r.tries.get(key); if (q) q.n++; else if (r.tries.size < 5000) r.tries.set(key, { n: 1, at: Date.now() }); }

  /* клітинка з чату: на карті — вибір місця (вирішує сторінка стріму), у матчі — голос, якщо саме йде голосування за цю клітинку (голосує весь чат, і живі теж), інакше — наказ своєму бійцю, якого веде ШІ. У фіналі місця вже роздано */
  function choose(r, key, nick, plat, cell) { if (r.phase === 'map') return setPick(r, key, nick, plat, cell); const g = r.g, id = g ? g.ids.get(key) ?? -1 : -1, s = id >= 0 ? g.M.S[id] : null; if (g && g.vote && g.vote.cells.includes(cell)) return vote(r, key, cell); return s && s.alive ? order(r, s, cell) : false; }
  function setPick(r, key, nick, plat, cell) { let q = r.picks.get(key); if (q && q.cell === cell) return false; if (!q) { if (r.picks.size >= MAX_PICKS) return false; r.picks.set(key, q = { key, nick, plat, cell, seq: 0 }); } q.cell = cell; q.seq = ++r.seq; if (!r.pickT) { r.pickT = setTimeout(() => { r.pickT = null; safe(r, () => sendPicks(r)); }, 100); if (r.pickT.unref) r.pickT.unref(); } return true; }
  /* усе, чого сторінка стріму ще не бачила. Нічого не губиться: немає сторінки — почекає, прийде з hello */
  function sendPicks(r) { if (!up(r.host) || r.phase !== 'map' || r.sent >= r.seq) return; const L = []; for (const q of r.picks.values()) if (q.seq > r.sent) L.push(q); L.sort((a, b) => a.seq - b.seq); r.sent = r.seq; send(r, r.host, { t: 'picks', s: r.seq, list: L.map(q => [q.nick, q.plat, q.cell]) }); lobby(r); }
  function order(r, s, cell) { const g = r.g, t = g.M.tick; if (s.human || g.M.phase !== 'fight' && g.M.phase !== 'drop' || t - (g.ord.get(s.id) ?? NEVER) < TIME.order * HZ || g.M.inside && !g.M.inside(cell)) return false; const ok = g.M.order(s.id, cell) !== false; if (ok) g.ord.set(s.id, t); return ok; }

  /* ── голосування всього чату: де впаде ящик, куди вдарить обстріл ── */
  function vote(r, key, cell) { const v = r.g && r.g.vote; if (!v || !v.cells.includes(cell)) return false; if (v.by.get(key) === cell) return false; v.by.set(key, cell); v.soon = true; return true; }
  const tally = v => { const n = v.cells.map(() => 0); for (const c of v.by.values()) n[v.cells.indexOf(c)]++; return n; };
  const voteMsg = (r, v) => ({ t: 'vote', kind: v.kind, cells: v.cells, n: tally(v), until: round(r.g.tick0 + v.end * DTM) });
  function votes(r, g) { const M = g.M, t = M.tick; if (g.vote) { const v = g.vote; if (v.soon && t - v.at > 15) { v.soon = false; v.at = t; tell(r, voteMsg(r, v)); } if (t < v.end && M.phase === 'fight') return; g.vote = null; const n = tally(v), m = max(...n), c = m > 0 ? v.cells[n.indexOf(m)] : -1, ok = c >= 0 && !!(M.aim && M.aim(v.kind, c)); tell(r, { t: 'vote', kind: v.kind, cells: v.cells, n, until: 0, won: ok ? c : -1 }); return; }
    if (!g.cfg.events || !M.aim || M.phase !== 'fight' || t % 15 || M.area && M.area.n <= 3) return; for (const e of PLAN) { if (M.area && e.t <= M.zone.plan(TIME.drop + .01) + 15) continue; const T = round((M.zone.real ? M.zone.real(e.t) : e.t / (M.speed || 1)) * HZ), end = T - 3 * HZ, id = e.kind + e.t; if (g.eyes.zo.k > EVENTS[e.kind].lastStage - 1) continue; if (t < end - 28 * HZ || t >= end - 5 * HZ || g.voted.has(id)) continue; g.voted.add(id); const cells = spots(g, e.kind); if (cells.length < 2) continue; g.vote = { kind: e.kind, cells, by: new Map(), end, at: t, soon: false }; tell(r, voteMsg(r, g.vote)); return; } }
  const PLAN = [...EVENTS.crate.t.map(t => ({ kind: 'crate', t })), ...EVENTS.shell.t.map(t => ({ kind: 'shell', t }))];   // час за темпом ×1; справжній дає M.zone.real
  function spots(g, kind) { const z = g.eyes.zo, a = []; for (let c = 0; c < 100; c++) { if (!g.W.cell[c] || !g.W.cell[c].land || g.M.inside && !g.M.inside(c)) continue; const x = c % 10 * 100 + 50, k = floor(c / 10) * 100 + 50, d = Math.hypot(x - z.x, k - z.z), n = z.known ? Math.hypot(x - z.nx, k - z.nz) : d; if (kind === 'crate' ? n < (z.known ? z.nr : z.r) : d < z.r && n > 60) a.push([crypto.randomInt(1e6) + (kind === 'crate' ? 0 : n < z.nr ? -5e5 : 0), c]); } return a.sort((p, q) => p[0] - q[0]).slice(0, 3).map(q => q[1]); }
  const tell = (r, o) => { const s = JSON.stringify(o); raw(r, r.host, s); for (const p of r.players.values()) if (!alive(r, p)) raw(r, p.ws, s); };

  /* ── карта: сторінка стріму — господиня, тут лише знімок на випадок перезавантаження ── */
  const word = v => typeof v === 'string' ? clean(v) : '', cellNo = v => typeof v === 'string' ? parseCell(v) : Number.isInteger(v) && v >= 0 && v < 100 ? v : -1, num = v => typeof v === 'number' ? v : typeof v === 'string' && v ? Number(v) : NaN, whole = (v, a, b) => { v = num(v); return Number.isFinite(v) ? clamp(floor(v), a, b) : a; };   // об'єкт замість числа теж не страшний
  /* людей на карті буває й кілька тисяч, а повідомлення — до 64 КБ: великий список приходить шматками (i з n), і знімок міняється лише тоді, коли дійшли всі */
  function save(r, m) { if (r.phase !== 'map') return; const z = Array.isArray(m.zone) ? m.zone : [], w = whole(z[2] ?? 10, 1, 10), h = whole(z[3] ?? 10, 1, 10), parts = whole(m.n, 1, 60), part = whole(m.i, 0, 59); let L = []; for (const q of Array.isArray(m.list) ? m.list.slice(0, MAX_LIST) : []) if (Array.isArray(q)) { const n = word(q[0]), c = cellNo(q[3]); if (n && c >= 0) L.push([n, q[1] ? platOf(q[1]) : '', whole(q[2], 0, 3), c, whole(q[4], 0, 99)]); } if (parts > 1) { if (!part) r.part = []; if (!r.part || part && r.part.k !== part - 1) return; r.part.push(...L); r.part.k = part; if (part < parts - 1) return; L = r.part.slice(0, MAX_LIST); } r.part = null; r.save = { seq: whole(m.seq, 0, r.seq), zone: [whole(z[0], 0, 10 - w), whole(z[1], 0, 10 - h), w, h], stage: whole(m.stage, 0, 99), locked: !!m.locked, list: L }; }

  /* ── фінал: площа й бійці, яких лишила карта. Без списку — усі, хто писав у чат */
  function openFinal(r, m) { if (r.phase !== 'map' && r.phase !== 'final') { err(r, 'Матч уже идёт.'); return false; } const q0 = m.area && typeof m.area === 'object' ? m.area : null, A = q0 && areaOf({ x: whole(q0.x, 0, 9), y: whole(q0.y, 0, 9), w: whole(q0.w ?? 10, 1, 10), h: whole(q0.h ?? 10, 1, 10) }), area = A ? { x: A.x, y: A.y, w: A.w, h: A.h } : null, own = !Array.isArray(m.list), by = new Map(), L = own ? [...(r.me ? [{ ...r.me, kind: 3 }] : []), ...[...r.picks.values()].filter(q => !r.me || String(q.nick).toLowerCase() !== r.id)] : m.list; let cut = 0, bots = 0;
    for (const q of L.slice(0, own ? MAX_PICKS + 1 : MAX_LIST)) { const o = Array.isArray(q) ? { nick: q[0], plat: q[1], kind: q[2], cell: q[3] } : q || {}, nick = word(o.nick), cell = cellNo(o.cell), kind = o.kind === 2 || o.kind === 3 ? o.kind : 0, plat = kind ? '' : platOf(o.plat), key = kind === 3 ? 'host:' : kind === 2 ? 'bot:' + bots++ : keyOf(nick, plat);
      if (!nick || cell < 0 || by.size >= CAP || by.has(key) || area && !inArea(area, cell) || !kind && (!allowed(r, plat) || banned(r, nick))) { cut++; continue; } by.set(key, { key, nick, plat, kind, cell }); }
    if (!by.size) { err(r, 'На карте ещё никого нет.'); return false; } r.fin = { area, by, cut, fill: m.fill === undefined ? own ? r.cfg.fill : 0 : whole(m.fill, 0, CAP) }; r.phase = 'final'; r.until = r.cfg.timer ? clock() + r.cfg.timer * 1000 : 0; load().catch(e => log(r, e)); phase(r); send(r, r.host, finMsg(r)); if (by.has('host:')) ticket(r, by.get('host:').nick); for (const ws of r.socks) if (!ws._p) admit(r, ws); lobby(r); return true; }
  const inArea = (a, c) => { const x = c % 10, y = floor(c / 10); return x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h; }, areaArr = a => a ? [a.x, a.y, a.w, a.h] : null;
  const finMsg = r => ({ t: 'final', area: areaArr(r.fin.area), list: [...r.fin.by.values()].map(q => [q.nick, q.plat, q.kind, q.cell]), cut: r.fin.cut });
  /* назад до карти: коди більше не діють, хто вже зайшов — лишається */
  function toMap(r) { if (r.phase !== 'final') return; r.phase = 'map'; r.fin = null; r.until = 0; for (const ws of r.socks) dropCode(r, ws); phase(r); lobby(r); sendPicks(r); }
  /* чиста карта: нова гра */
  function fresh(r) { r.phase = 'map'; r.picks.clear(); r.sent = r.seq; r.save = r.fin = r.me = r.wait = null; r.until = 0; for (const ws of r.socks) dropCode(r, ws); }
  function strike(r, key, nick, plat) { const was = r.picks.delete(key), f = !r.g && r.fin && r.fin.by.delete(key); if (r.save) (r.save.gone ||= new Set()).add(key); if (was || f) send(r, r.host, { t: 'unpick', nick, plat }); if (f) send(r, r.host, finMsg(r)); if (was || f) lobby(r); }

  /* хто вже зайшов: 0 ні · 1 тут · 2 гру завантажено · +2 — з телефону · 9 бот */
  const here = (r, q) => { if (q.kind === 2) return 9; const p = r.players.get(q.key); return online(p) ? (p.loaded ? 2 : 1) + (p.dev === 'phone' ? 2 : 0) : 0; };
  function roll(r) { const o = { n: 0, in: 0, rdy: 0, all: 0, here: '' }; r.cells.fill(0); if (r.fin) for (const q of r.fin.by.values()) { const h = here(r, q); r.cells[q.cell]++; o.all++; o.here += h; if (q.kind === 2) continue; o.n++; if (h) o.in++; if (h && !(h & 1)) o.rdy++; } return o; }
  function lobbyBase(r) { const o = roll(r), s = '{"t":"lobby","phase":"' + r.phase + '","left":' + (r.until ? max(0, round(r.until - clock())) : -1) + ',"online":' + r.players.size; if (!r.fin) return { s, host: ',"n":' + r.picks.size + '}' }; return { s: s + ',"n":' + o.n + ',"in":' + o.in + ',"rdy":' + o.rdy, host: ',"all":' + o.all + ',"here":"' + o.here + '"}', page: ',"zone":' + JSON.stringify(areaArr(r.fin.area)) + ',"cells":[' + r.cells.join() + ']' }; }
  function lobbyMe(r, ws) { const p = ws._p, q = p && r.fin && r.fin.by.get(p.key); return ',"me":' + (q ? q.cell : -1) + ',"fin":' + (q ? 1 : 0) + '}'; }
  const lobbyTo = (r, ws) => { const b = lobbyBase(r); raw(r, ws, b.s + (b.page || '') + lobbyMe(r, ws)); };
  function lobby(r) { if (!r.open || r.lobT) return; r.lobT = setTimeout(() => { r.lobT = null; if (!r.open) return; r.lobAt = Date.now(); safe(r, () => { const b = lobbyBase(r); raw(r, r.host, b.s + b.host); if (r.phase === 'final' || r.phase === 'lock') { const s = b.s + b.page; for (const ws of r.socks) raw(r, ws, s + lobbyMe(r, ws)); if (r.phase === 'final' && r.cfg.auto && !r.until) { const o = roll(r); if (o.n > 1 && o.rdy === o.n) { r.until = clock() + ALL_IN_MS; phase(r, 'all'); } } } }); }, max(0, r.lobAt + 500 - Date.now())); if (r.lobT.unref) r.lobT.unref(); }
  const phase = (r, why, calm) => { const g = r.g, o = { t: 'phase', p: r.phase, left: r.until ? max(0, round(r.until - clock())) : g && g.pauseEnd ? max(0, round(g.pauseEnd - clock())) : -1, why, ...(g ? { tick0: round(g.tick0), tick: g.M.tick } : {}) }; const s = text(JSON.stringify(o)); bin(r, r.host, s); for (const ws of r.socks) if (calm && ws._p && ws._p.f) post(ws, s); else bin(r, ws, s); };   // calm — посеред бою: їде разом зі знімком
  function ticket(r, nick) { const k = crypto.randomBytes(12).toString('hex'); r.tickets.clear(); r.tickets.set(k, nick); send(r, r.host, { t: 'ticket', k }); }

  /* ═════════ матч ═════════ */
  const markOf = s => s.kind === 2 ? 2 : s.human ? (s.dev === 'phone' ? 1 : 0) : 3;                      // 0 ПК · 1 телефон · 2 бот · 3 боєць глядача, грає ШІ
  function start(r, test) { if (r.phase === 'map' && !openFinal(r, {})) return; if (r.phase !== 'final') return err(r, 'Матч уже идёт.'); if (r.wait) return; const n = r.fin.by.size; let people = 0; for (const q of r.fin.by.values()) if (!q.kind) people++;
    if (max(n, r.fin.fill) < 2) return err(r, 'Для боя нужно хотя бы двое. Добавьте ботов или вернитесь к карте.'); if (!test && people < 2) return err(r, people ? 'В финале только один зритель. Нужно хотя бы двое — или запустите пробу без приза.' : 'В финале нет зрителей. Можно запустить пробу без приза.');
    if (valve() > 2 && max(n, r.fin.fill) > 40 && [...live].some(q => q !== r && q.g.M.alive > 40)) return err(r, 'Сервер сейчас занят другим большим матчем. Попробуйте через пару минут или уменьшите число ботов.');
    r.phase = 'lock'; r.until = clock() + TIME.lock * 1000; const w = r.wait = { test }, fail = (m = 'Не удалось загрузить карту. Попробуйте ещё раз.') => { r.wait = null; r.phase = 'final'; r.until = 0; err(r, m); phase(r); lobby(r); }; phase(r); lobby(r);
    load().then(C => { if (C.mute && !dev) throw new Error('бійці без ШІ стояли б стовпами — матч не починаємо'); return C; }).then(C => { if (!r.open || r.phase !== 'lock' || r.wait !== w) return; if (max(r.fin.by.size, r.fin.fill) < 2) return fail('Для боя нужно хотя бы двое.'); try { build(r, C, test); r.wait = null; } catch (e) { log(r, e); r.wait = null; if (r.g) endGame(r, 'Не удалось начать матч. Попробуйте ещё раз.'); else fail(); } }, e => { log(r, e); if (r.wait === w && r.phase === 'lock') fail(); }); }

  function build(r, C, test) { const p0 = performance.now(); r.until = max(r.until, clock() + 1000 * speed); const seed = crypto.randomInt(1, 2 ** 31 - 1), id = Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), f = r.fin, c = r.cfg, M = C.match({ seed, speed: c.tempo, fill: f.fill, test: !!test, events: c.events, area: f.area }), ids = new Map(), who = [];
    for (const q of f.by.values()) { if (!q.kind && banned(r, q.nick)) continue; const i = M.add({ nick: q.nick, plat: q.plat, kind: q.kind, cell: q.cell, dev: q.kind === 3 ? 'pc' : '' }); if (i < 0) break; if (q.kind !== 2) { ids.set(q.key, i); who[i] = { key: q.key, nick: q.nick, plat: q.plat, host: q.kind === 3 }; } }
    M.begin(); const eyes = makeEyes({ M, W: C.W, Y: M.Y || C.Y }), g = r.g = { id, seed, M, C, W: C.W, eyes, tape: makeTape({ M, E: eyes }), judge: makeJudge(), ids, who, test: !!(test || M.test), cfg: { ...c }, tick0: r.until, due: r.until, step: 2, ctl: new Set(), after: [], ord: new Map(), vote: null, voted: new Set(), dead: [], zk: -2, heard: 0, pauseEnd: 0, bad: 0, over: 0, longest: 0, took: Object.assign(new Float32Array(1024), { n: 0 }), cur: 0, hostReset: true, people: who.filter(q => q && !q.host).length, born: performance.now() };
    for (const p of r.players.values()) { p.id = ids.get(p.key) ?? -1; p.ctl = p.want = p.afk = false; p.view = -1; p.next = 0; } zone(r, g, true); hostMatch(r); live.add(r); lobby(r); wake(); g.built = performance.now() - p0; spend(g.built); seatAll(r, g); }
  /* Сто людей сідають у матч не одним шматком (це 20–30 мс, коли стоїть увесь сайт), а по дванадцять за оберт циклу подій; тоді — перші погляди. Усе це під час відліку. Хто встиг сісти сам (перезайшов), того вдруге не саджаємо */
  function seatAll(r, g) { const line = [...r.players.values()], go = () => { if (r.g !== g) return; const p0 = performance.now(); safe(r, () => { for (let n = 0; n < 12 && line.length; n++) { const p = line.shift(); if (p.met !== g.id && r.players.get(p.key) === p && online(p)) enter(r, p); }
    if (!line.length && !g.M.tick) for (let n = 0, k = 0; k < g.eyes.F.length && n < 12; k++) if (g.eyes.F[k].fresh) { g.eyes.first(g.eyes.F[k]); n++; } }); const ms = performance.now() - p0; if (ms > g.built) g.built = ms; spend(ms); if (line.length || !g.M.tick && g.eyes.F.some(f => f.fresh)) setImmediate(go); }; go(); }

  const names = g => g.names ||= text(JSON.stringify({ t: 'names', list: g.M.S.map(s => [s.id, s.nick, markOf(s)]) }));   // готовий кадр: один на всіх
  /* сторінці стріму — матч цілком: імена й речі; далі — запис (tape) */
  function hostMatch(r) { const g = r.g; if (!g || !r.host) return; send(r, r.host, { t: 'match', id: g.id, crc: g.W.crc, test: g.test, shotSeed: g.M.shotSeed, tick0: round(g.tick0), tick: g.M.tick, zoneAll: false, area: areaArr(g.M.area), names: g.M.S.map(s => [s.id, s.nick, markOf(s), s.plat, s.kind, s.cell]), items: [...g.M.items.values()].map(i => i.id < DROPPED ? [i.id, i.k, i.n] : [i.id, i.k, i.n, +i.x.toFixed(2), +i.y.toFixed(2), +i.z.toFixed(2)]), doors: Buffer.from(B.subarray(0, putDoors(B, 0, g.M.doors))).toString('base64'), dead: g.dead }); send(r, r.host, zoneMsg(g)); if (g.vote) send(r, r.host, voteMsg(r, g.vote)); }
  const zoneMsg = g => { const z = g.eyes.zo, M = g.M, st = M.zone && M.zone.stages ? M.zone.stages[max(0, z.k | 0)] : null; if (!st || g.zk < 0) return { t: 'zone', k: -1, c0: st ? st.c0 : [500, 500], r0: st ? st.r0 : ZR0, t1: st ? st.t0 : TIME.drop }; return { t: 'zone', k: z.k, c0: st.c0, r0: st.r0, c1: st.c1, r1: st.r1, t1: st.t1, t2: st.t2, dmg: st.dmg }; };
  const ZR0 = 760;
  function zone(r, g, first) { const M = g.M, z = g.eyes.zo; if (!M.zone) return; M.zone.at(M.tick / HZ, z); const k = z.known ? z.k * 2 + (z.closing ? 1 : 0) : -1; if (k === g.zk && !g.zoneDirty) return; g.zk = k; g.zoneDirty = false; g.zoneAt = M.tick; if (!first) { const s = text(JSON.stringify(zoneMsg(g))); bin(r, r.host, s); for (const p of r.players.values()) if (p.f) post(p.ws, s); else bin(r, p.ws, s); } }

  /* людина на зв'язку: її боєць, імена, зона; хто без бійця — лише лічильник і голосування */
  function enter(r, p) { const g = r.g, s = soldier(r, p); p.met = g.id; post(p.ws, text(JSON.stringify({ t: 'seat', id: p.id, match: g.id, test: g.test || undefined, crc: g.W.crc, tick0: round(g.tick0), tick: g.M.tick, hz: HZ, shotSeed: g.M.shotSeed, kind: s ? s.kind : -1, cell: s ? s.cell : -1, alive: !!(s && s.alive), place: s && !s.alive ? s.place : undefined, phase: r.phase, area: areaArr(g.M.area), living: g.M.alive, dead: g.dead.map(d => d[0]), kills: s ? s.kills : 0, ...(s && !s.alive ? { ...lived(g, s.id), by: (g.dead.find(d => d[0] === s.id) || [])[2] } : null) }))); post(p.ws, names(g)); post(p.ws, text(JSON.stringify(zoneMsg(g)))); for (const m of g.say || []) if (m.tick > g.M.tick) post(p.ws, text(JSON.stringify(m))); p.inv = 0; if (s && s.alive) attach(r, p, p.id); else if (g.vote) send(r, p.ws, voteMsg(r, g.vote)); mailed(r, p.ws); }

  /* ── очі: чий потік отримує сторінка ── */
  function detach(r, p) { const f = p.f; p.f = null; p.view = -1; if (!f) return; f.subs.delete(p); if (!f.subs.size && r.g) r.g.eyes.close(f); }
  function attach(r, p, id) { const g = r.g; if (p.f && p.view === id) return; detach(r, p); let f = g.eyes.F.find(q => q.id === id); p.view = id; if (!f) { f = g.eyes.open(id); f.due = g.M.tick + 1 + (id & (g.M.tick ? 1 : 3)); }   // на старті — на чотири такти: у небі всі мають крок 4, і з двох тактів знімки щоразу йшли б юрбою
     p.f = f; f.subs.add(p); bin(r, p.ws, frame(B, putDoors(B, 0, g.M.doors))); if (f.at >= 0) join(r, g, p, f); if (g.idle && live.has(r)) wake(); }
  function join(r, g, p, f) { let n = g.eyes.known(f, B); if (n > 1) bin(r, p.ws, frame(B, n)); n = g.eyes.key(f, B, g.step); bin(r, p.ws, frame(B, n)); }
  const watch = (r, p, id, why) => { if (id < 0) detach(r, p); else attach(r, p, id); send(r, p.ws, { t: 'watch', id, why }); };

  /* ── хто керує: людина чи ШІ ── */
  function marked(g, s) { const m = markOf(s); g.names = null; g.eyes.all(EV.KIND, s.id, m); g.tape.mark(s.id, m); }
  /* узяти не вийшло: сторінка гравця йде на кілька тактів попереду, або руки ще зайняті — 0,8 с пробуємо далі, щоб натискання не губилось */
  /* «Выбросить», поки боєць ще дістає іншу зброю: прохання чекає, доки звільняться руки. Лише та сама зброя, що була в руках під час кліку */
  function retoss(p, g) { const q = p.toss, s = g.M.S[p.id]; if (q.g !== g || !s || !s.alive || g.M.tick > q.till || s.guns[q.n] !== q.gun) p.toss = null; else if (g.M.drop(p.id, q.n)) { p.toss = null; p.q.dirty = true; } }
  function regrab(p, g) { const q = p.grab, s = g.M.S[p.id]; if (q.g !== g || !s || !s.alive || g.M.tick > q.till || !g.M.items.has(q.id)) p.grab = null; else if (g.M.take(p.id, q.id)) { p.grab = null; p.q.dirty = true; } }
  function take(r, p) { const g = r.g, s = soldier(r, p); if (!s || !s.alive || p.ctl) return false; s.human = true; s.dev = p.dev; if (s.kind !== 3) g.M.setKind(p.id, 1, p.dev); p.ctl = true; p.afk = false; p.why = ''; g.ctl.add(p); p.self = 0; marked(g, s); send(r, p.ws, { t: 'ctl', on: true, why: 'ok' }); return true; }
  function release(r, p, why) { const g = r.g, s = soldier(r, p); p.ctl = false; p.why = why; if (!g) return; g.ctl.delete(p); if (!s) return; s.human = false; if (s.alive && s.kind === 1) g.M.setKind(p.id, 0, ''); if (s.alive) marked(g, s); send(r, p.ws, { t: 'ctl', on: false, why }); }
  function onInput(r, p, d, n) { const g = r.g; if (!g || p.id < 0 || !p.want || r.phase === 'paused' || r.phase === 'lock' || !readInput(d, n, IN)) { p.junk++; return; }
    if (!p.ctl) { if (p.afk && p.q.same(IN)) return; if (!alive(r, p)) return; if (valve() > 1 && !p.had) { if (!p.refused) { p.refused = true; send(r, p.ws, { t: 'ctl', on: false, why: 'load' }); } return; } p.q.reset(IN.first - 1, g.M.tick); p.had = true; take(r, p); g.judge.A[p.id].yaw = IN.yaw[0]; p.q.dirty = true; }
    p.q.push(IN, g.M.tick); }

  /* ═════════ один такт кімнати ═════════ */
  function step(r) { const g = r.g, M = g.M, E = g.eyes, t = M.tick + 1;
    for (const p of g.ctl) { const q = p.q; let c = q.turn(t); if (q.lost > TIME.lost * HZ) { release(r, p, 'lost'); continue; } if (t - q.moved > TIME.afk * HZ) { p.afk = true; release(r, p, 'afk'); continue; }
      if (!c) { if (q.owe && M.guess) M.guess(p.id, q.in); else { if (M.settle) M.settle(p.id); M.input(p.id, q.in, t * 4 - q.back, q.last); } continue; }
      for (; c > 1; c--) { const u = q.next(t); g.judge.input(p.id, u, t); if (M.late) M.late(p.id, u, t * 4 - q.back, q.last); } const u = q.next(t); g.judge.input(p.id, u, t); M.input(p.id, u, t * 4 - q.back, q.last); }
    if (M.ev.length > g.heard) heard(r, g, M.ev.slice(g.heard));   // узяли, викинули, наказ — сталося між тактами; наступний такт цей список очистить
    M.step(); for (const p of g.ctl) { if (p.grab) regrab(p, g); if (p.toss) retoss(p, g); } zone(r, g, false); E.tick(); if (M.ev.length) heard(r, g, M.ev); g.heard = M.ev.length;
    if (g.after.length) sequels(r, g); votes(r, g);
    /* знімки: половина глядачів на парних тактах, половина на непарних — робота рівна, без піків */
    if (g.tape.due <= M.tick) { g.tape.rec(B); g.tape.due = M.tick + g.step; pump(r, g); }
    for (const p of g.ctl) if (p.q.dirty && p.f && p.f.calm && p.f.id === p.id && M.tick - p.f.at > 1) p.f.due = M.tick;                              // сервер прожив такт інакше, ніж сторінка: поправка не чекає спокійного знімка
    for (let k = E.F.length - 1; k >= 0; k--) { const f = E.F[k]; if (f.due <= M.tick) flush(r, g, f); }
    if (M.phase !== r.phase && (M.phase === 'fight' || M.phase === 'over') && r.phase !== 'paused') { r.phase = M.phase; if (r.phase === 'over') finish(r, g); else phase(r, undefined, true); }
    if (M.tick % HZ === 0) second(r, g); }

  function flush(r, g, f) { const M = g.M, E = g.eyes; let boss = null; for (const p of f.subs) { if (p.id === f.id && p.ctl) boss = p; if (buffered(p.ws) > PLAYER_BUF) { if (f.subs.size === 1) { f.due = M.tick + g.step; if (f.over) { try { p.ws.terminate(); } catch { /* ок */ } } return; } f.subs.delete(p); p.f = null; g.slow = g.slow || new Map(); g.slow.set(p, f.id); } }
    const q = boss && boss.q; f.ai = !boss; f.show = !boss || f.subs.size > 1; f.ack = q ? q.label & 65535 : 0; f.lead = q ? q.lead() : 0; const st = f.stock, stock = st.n > 1 ? frame(st.b, st.n) : null; st.n = 0; const n = E.encode(f, B, g.step); f.at = M.tick; f.due = M.tick + f.step; const m = frame(B, n);
    for (const p of f.subs) { const me = p === boss, s = me ? M.S[p.id] : null, self = s && s.alive && !q.lost && (q.dirty ? M.tick - p.self > 2 : M.tick - p.self >= HZ / 2), own = self ? frame(B, putSelf(B, 0, s, q.last)) : null; if (self) { p.self = M.tick; q.dirty = false; } const bag = p.id === f.id ? inv(p, M.S[p.id]) : null; bin(r, p.ws, stock || own || bag ? glue(stock, m, own, bag) : m); } }

  /* рюкзак — коли змінився (крім набоїв у магазині, які щотакту є в знімку): готовий кадр, який іде разом зі знімком, або null */
  function inv(p, s) { let h = s.slot + 1; const w = v => { h = Math.imul(h, 31) + (v | 0) | 0; }; for (let k = 0; k < 3; k++) { const g = s.guns[k]; if (!g) { w(7); continue; } w(g.g); if (k !== s.slot) w(g.mag); w((g.dot ? 1 : 0) | (g.x3 ? 2 : 0) | (g.grip ? 4 : 0) | (g.supp ? 8 : 0)); } const c = s.guns[s.slot] ? GUNS[s.guns[s.slot].g].cal : -1; for (let k = 0; k < 3; k++) { if (k !== c) w(s.ammo[k]); w(s.heal[k]); } w(s.vest); w(s.helm); w(s.bag); w(s.gren); w(s.smoke); if (!h) h = 1; if (h === p.inv) return null; p.inv = h;
    return text(JSON.stringify({ t: 'inv', slot: s.slot, guns: s.guns.map(g => g && { g: g.g, mag: g.mag, dot: g.dot ? 1 : 0, x3: g.x3 ? 1 : 0, grip: g.grip ? 1 : 0, supp: g.supp ? 1 : 0 }), ammo: s.ammo, heal: s.heal, vest: s.vest, helm: s.helm, bag: s.bag, gren: s.gren, smoke: s.smoke })); }

  /* підсумок бійця: скільки прожив (с), пострілів, влучань. Рахує сервер — сторінку могли перезавантажити посеред бою */
  const lived = (g, id) => { const d = g.dead.find(q => q[0] === id), a = g.judge.A[id]; return { sec: round((d ? d[5] : g.M.tick) / HZ), shots: a.shots, hits: a.got }; };
  const heard = (r, g, ev) => { g.eyes.events(ev); g.tape.events(ev); happened(r, g, ev); };
  /* події матчу, які стосуються кімнати */
  function happened(r, g, ev) { const M = g.M, S = M.S; for (const e of ev) switch (e[0]) {
    case 'shot': g.judge.shot(e[1]); break;
    case 'hit': { const by = e[1], id = e[2]; for (const p of g.ctl) if (p.id === id) p.q.dirty = true; if (e[7]) break; if (by >= 0) g.judge.got(by); if (by >= 0 && S[by].human) { const f = g.eyes.F.find(q => q.id === by); g.judge.hit(by, e[3], Math.hypot(S[by].x - S[id].x, S[by].z - S[id].z), M.tick, f ? f.first[id] : 0); } break; }
    case 'die': { const id = e[1], by = e[2], s = S[id], w = g.who[id]; g.dead.push([id, s.place, by, e[3], round(e[4] || 0), M.tick]); if (w) { const p = r.players.get(w.key); if (p) { if (p.ctl) release(r, p, 'dead'); p.want = false; send(r, p.ws, { t: 'dead', place: s.place, by, g: e[3], dist: round(e[4] || 0), kills: s.kills, ...lived(g, id) }); if (g.vote) send(r, p.ws, voteMsg(r, g.vote)); } } for (const f of g.eyes.F) if (f.id === id) for (const p of f.subs) { const own = p.id === id || g.after.some(a => a.p === p && a.k); g.after = g.after.filter(a => a.p !== p); g.after.push({ p, id, by, own, t: M.tick + 45, k: 0 }); } break; }
    case 'shellwarn': say(r, g, { t: 'warn', x: round(e[1]), z: round(e[2]), r: EVENTS.shell.r, tick: e[3] }); break;
    case 'crate': say(r, g, { t: 'crate', id: e[1], cell: e[2], x: round(e[3]), z: round(e[4]), tick: e[5] }); break;
    case 'stage': if (g.zoneAt !== M.tick) g.zoneDirty = true; break; } }
  const say = (r, g, m) => { (g.say = (g.say || []).filter(q => q.tick > g.M.tick)).push(m); send(r, r.host, m); toAll(r, m); };
  /* після смерті: 1,5 с власна камера, 6 с очима вбивці, далі легка сторінка. Хто просто дивився — переходить до переможця сутички */
  function sequels(r, g) { const t = g.M.tick, S = g.M.S; g.after = g.after.filter(a => { if (a.t > t) return true; const p = a.p; if (!online(p) || p.view !== (a.k ? a.to : a.id)) return false; if (a.k) { watch(r, p, -1, 'end'); return false; } const to = a.by >= 0 && S[a.by].alive ? a.by : a.own ? -1 : anyone(g); watch(r, p, to, 'killer'); if (to < 0 || !a.own) return false; a.k = 1; a.to = to; a.t = t + 6 * HZ; return true; }); }
  function anyone(g) { let best = -1, m = -1; for (const s of g.M.S) if (s.alive) { const f = g.eyes.F.find(q => q.id === s.id), v = (f ? 40 + f.subs.size : 0) + (s.human ? 20 : 0) + (s.kind !== 2 ? 10 : 0) + s.kills; if (v > m) { m = v; best = s.id; } } return best; }

  function second(r, g) { const M = g.M, z = g.eyes.zo, st = M.zone && M.zone.stages ? M.zone.stages[max(0, z.k | 0)] : null, left = st ? max(0, round((z.closing ? st.t2 : st.t1) - M.tick / HZ)) : -1, s = JSON.stringify({ t: 'mini', alive: M.alive, people: M.people, left, tick: M.tick }); let mini = null; for (const p of r.players.values()) if (!p.f && online(p)) bin(r, p.ws, mini ||= text(s));
    if (g.slow) { for (const [p, id] of g.slow) if (!online(p)) g.slow.delete(p); else if (buffered(p.ws) < 1024) { g.slow.delete(p); if (!p.f && M.S[id].alive) attach(r, p, id); } if (!g.slow.size) g.slow = null; } const v = valve(); g.step = v ? 3 : 2; }

  /* запис стріму: шле рівно з того місця, де сторінка спинилась, не швидше за її зв'язок */
  function pump(r, g) { const ws = r.host, T = g.tape; if (!up(ws)) return; const end = T.base + T.fr.length; if (!T.fr.length) return; if (g.hostReset || g.cur < T.base) { g.hostReset = false; const k = T.keys[0]; g.cur = k.i; if (k.i || T.fr.length > 1) bin(r, ws, frame(k.m, k.m.length)); } while (g.cur < end && buffered(ws) < HOST_BUF) { const n = end - g.cur; if (n === 1) { const m = T.fr[g.cur - T.base]; bin(r, ws, frame(m, m.length)); g.cur++; break; } const a = []; let len = 1; while (g.cur < end && a.length < 150) { const m = T.fr[g.cur - T.base]; if (len + 2 + m.length > 60000) break; a.push(m); len += 2 + m.length; g.cur++; } bin(r, ws, frame(B, putPack(B, 0, a))); } }

  /* ── кінець матчу ── */
  function finish(r, g) { const M = g.M, R = M.result; g.over = clock() + TIME.over * 1000; r.until = g.over; let w = null; const list = R ? R.order : [];
    if (!g.test) for (const id of list) { const q = g.who[id]; if (q && (q.host || !banned(r, q.nick))) { w = { id, q }; break; } }   // стример теж може виграти: тоді приз нікому не йде
    const c = w ? g.judge.verdict(w.id) : null; r.res = { t: 'result', at: Date.now(), match: g.id, race: 'br3-' + g.id, test: g.test, winner: w ? { id: w.id, nick: w.q.nick, plat: w.q.plat, ...(w.q.host ? { host: true } : null) } : null, why: R ? R.why : 'stop', order: list, stats: M.S.map(s => { const a = g.judge.A[s.id]; return [s.id, s.place, s.kills, round(s.dealt || 0), a.shots, a.got]; }), check: c, seed: g.seed, tick: M.tick, proof: w ? 'матч #' + g.id + ' · людей ' + g.people + ' · последний живой' : '' };
    send(r, r.host, r.res); toAll(r, { t: 'end', nick: w ? w.q.nick : '', plat: w ? w.q.plat : '', place: 1, id: w ? w.id : -1, test: g.test || undefined }); phase(r); }
  /* догравали до кінця — нова карта; зупинили або зламалось — знову фінал із тими самими людьми */
  function endGame(r, why, stop) { const g = r.g; if (!g) return; live.delete(r); for (const p of [...r.players.values()]) { p.ctl = p.want = p.afk = p.had = p.refused = false; detach(r, p); p.id = -1; if (!online(p)) r.players.delete(p.key); } g.eyes.F.length = 0; g.ctl.clear(); g.after.length = 0; r.g = null; if ((why || stop) && r.phase !== 'over' && r.fin) { r.phase = 'final'; r.until = 0; for (const ws of r.socks) if (!ws._p) admit(r, ws); } else fresh(r); if (why) err(r, why); phase(r, why || stop ? 'stop' : undefined); if (r.fin) send(r, r.host, finMsg(r)); lobby(r); }

  /* ═════════ час: один ланцюжок таймерів на всі матчі ═════════ */
  let timer = null, stood = false, halted = false, warmed = null;
  /* Поки за матчем не стежить жодна людина (грають лише боти чату), такти рахуємо пачками по 15: стрім показує бій на 7 секунд пізніше, тож різниці не видно, а процесор прокидається двічі на секунду замість 30 і працює
     з теплими кешами — матч удвічі дешевший. Пачка йде по чотири такти, між ними — сокети й інші ігри. Щойно хтось підключився — wake(): одразу наздоганяємо й далі по такту.
     slept — чекали пачкою, owe — скільки ще разів можна наздоганяти, не вважаючи це відставанням */
  const IDLE = 14 * DTM, alone = r => r.phase !== 'lock' && !r.g.eyes.F.length && !r.g.ctl.size, wake = () => { if (timer === 1) return; clearTimeout(timer); timer = null; arm(); };
  function arm() { if (timer || !live.size) return; const now = clock(); let next = now + 1000, owe = false; for (const r of live) { const g = r.g; if (!g || g.pauseEnd) continue; g.idle = alone(r); if (g.owe) owe = true; else if (g.idle) g.slept = true; next = min(next, g.due + (g.idle && !g.owe ? IDLE : 0)); } if (owe && next <= now) { timer = 1; setImmediate(() => { timer = null; beat(); }); return; } timer = setTimeout(beat, clamp((next - now) / speed, 1, 1000)); }
  function beat() { timer = null; const p0 = performance.now(), now = clock(); if (!stood) for (const r of live) if (r.g && !r.g.pauseEnd && now - r.g.due > STALL_MS * speed + (r.g.slept || r.g.owe ? IDLE : 0)) { stood = true; break; } if (stood && !beat.again) { beat.again = true; timer = 1; setImmediate(() => { timer = null; beat(); }); return; } beat.again = stood = false;   // процес стояв: спершу дочитуємо сокети, щоб не карати гравців за чужу паузу
    for (const r of [...live]) safe(r, () => turn(r, now)); spend(performance.now() - p0); arm(); }
  function turn(r, now) { const g = r.g; if (!g) { live.delete(r); return; } if (r.phase === 'over' && now >= g.over) { endGame(r); return; } if (g.pauseEnd) { if (now >= g.pauseEnd) pause(r, false); return; } if (r.phase === 'lock') { if (now < g.due) return; r.phase = 'drop'; r.until = 0; g.tick0 = g.due; phase(r); }
    if (g.slept && now >= g.due) { g.slept = false; g.owe = 20; } let n = 0; const top = speed > 1 ? 12 : 4; while (g === r.g && now >= g.due && n < top) { const p0 = performance.now(); g.due += DTM; n++; try { step(r); g.bad = 0; } catch (e) { log(r, e); if (++g.bad > 90 || r.bad > 2000) { endGame(r, 'Матч остановлен: внутренняя ошибка.'); return; } } const ms = performance.now() - p0; g.took[g.took.n++ & 1023] = ms; if (ms > g.longest) g.longest = ms; }
    if (g.owe) { if (now >= g.due && --g.owe) return; g.owe = 0; } if (g === r.g && now - g.due > DTM) { const d = now - g.due; g.due = now; g.tick0 += d; g.slip = (g.slip || 0) + d; phase(r, 'slip'); } }
  function pause(r, on) { const g = r.g; if (!g) return; if (on) { if (g.pauseEnd || (r.phase !== 'fight' && r.phase !== 'drop')) return; g.was = r.phase; g.pausedAt = clock(); g.pauseEnd = g.pausedAt + PAUSE_MS; r.phase = 'paused'; phase(r); return; } if (!g.pauseEnd) return; const d = clock() - g.pausedAt; g.pauseEnd = 0; g.due += d; g.tick0 += d; r.phase = g.was; for (const p of g.ctl) { if (g.M.settle) g.M.settle(p.id); p.q.reset(p.q.label, g.M.tick, p.q.in.yaw, p.q.in.pitch); p.q.dirty = true; } phase(r); if (timer) wake(); }

  /* ═════════ кімната ═════════ */
  function openRoom(r, on) { if (r.open === on) return; if (r.g) endGame(r); r.open = on; fresh(r); r.tickets.clear(); r.tries.clear(); r.lobAt = 0; if (on) { r.bad = 0; warmed = load().then(C => rehearse(C, () => halted || live.size > 0)).catch(e => log(r, e)); }
    for (const ws of [...r.socks]) { if (on) { if (!ws._p) admit(r, ws); if (!ws._p) lobbyTo(r, ws); send(r, ws, { t: 'phase', p: r.phase, left: -1 }); } else { dropCode(r, ws); ws._p = null; send(r, ws, { t: 'closed' }); } } if (!on) { r.players.clear(); r.codes.clear(); r.res = null; clearTimeout(r.lobT); clearTimeout(r.pickT); r.lobT = r.pickT = null; send(r, r.host, { t: 'closed' }); } }
  function setCfg(r, c) { if (!c || typeof c !== 'object') return; const o = r.cfg, num = (v, a, b, d) => v === null || v === '' || typeof v === 'object' || !Number.isFinite(+v) ? d : clamp(+v, a, b); if (c.timer !== undefined) o.timer = round(num(c.timer, 0, 600, o.timer)); if (o.timer && o.timer < 10) o.timer = 10; if (c.tempo !== undefined) o.tempo = round(num(c.tempo, .8, 1.2, o.tempo) * 10) / 10; if (c.fill !== undefined) o.fill = round(num(c.fill, 0, 100, o.fill)); if (c.events !== undefined) o.events = !!c.events; if (c.auto !== undefined) o.auto = !!c.auto; }
  function setOnly(r, v) { r.only = v === 'yt' || v === 'main' ? v : null; for (const q of [...r.picks.values(), ...(r.fin && !r.g ? r.fin.by.values() : [])]) if (!q.kind && !allowed(r, q.plat)) strike(r, q.key, q.nick, q.plat); for (const p of [...r.players.values()]) if (!p.host && !allowed(r, p.plat) && !alive(r, p)) expel(r, p, 'plat'); }
  function expel(r, p, why) { const ws = p.ws; if (p.ctl) release(r, p, 'ban'); detach(r, p); r.players.delete(p.key); if (ws) { ws._p = null; ws._token = ''; send(r, ws, { t: 'denied', nick: p.nick, why, only: why === 'plat' ? r.only : undefined }); giveCode(r, ws); } }
  function again(r) { r.res = null; if (r.phase === 'over') endGame(r); else if (r.phase === 'map' || r.phase === 'final') { fresh(r); phase(r); lobby(r); } }

  function onHost(r, m) { const g = r.g, M = g && g.M; switch (m.t) {
      case 'open': if (!r.g) setCfg(r, m.cfg); if (m.only !== undefined || !r.open) setOnly(r, m.only); openRoom(r, true); lobby(r); return;
      case 'close': openRoom(r, false); return; case 'ping': send(r, r.host, { t: 'pong', c: typeof m.c === 'number' ? m.c : 0, s: clock() }); return; case 'sync': hosted(r, r.host, m); return; default: if (!r.open) return; }
    switch (m.t) {
      case 'cfg': { const was = r.cfg.timer; setCfg(r, m.cfg || m); if (r.phase === 'final' && r.cfg.timer !== was) r.until = r.cfg.timer ? clock() + r.cfg.timer * 1000 : 0; send(r, r.host, { t: 'cfg', cfg: r.cfg }); lobby(r); return; }
      case 'only': setOnly(r, m.only); lobby(r); return;
      case 'save': save(r, m); return;
      case 'final': openFinal(r, m); return;
      case 'back': toMap(r); return;
      case 'start': start(r, !!m.test); return;
      case 'more': if (r.phase === 'final') { const s = clamp(Number.isFinite(num(m.s)) ? num(m.s) : 30, 5, 300) * 1000; r.until = min((r.until || clock()) + s, clock() + 600000); phase(r); lobby(r); } return;
      case 'pause': pause(r, !!m.on); return;
      case 'again': case 'new': again(r); return;
      case 'stop': if (g) endGame(r, '', true); else if (r.phase === 'lock') { r.phase = 'final'; r.until = 0; r.wait = null; phase(r, 'stop'); lobby(r); } return;
      case 'fast': if (M && r.phase === 'fight' && M.fast) { M.fast(); g.zoneDirty = true; } return;
      case 'shell': if (M && r.phase === 'fight' && Number.isFinite(num(m.x)) && Number.isFinite(num(m.z))) { if (M.shell(clamp(num(m.x), 0, 1000), clamp(num(m.z), 0, 1000)) === false) err(r, 'Сюда или сейчас нельзя: один обстрел за матч, до третьего круга, не ближе 60 м к центру следующего.'); } return;
      case 'crate': { const c = cellNo(m.cell); if (M && r.phase === 'fight' && c >= 0 && M.crate(c) === false) err(r, 'Ящик можно сбросить один раз за матч и только внутри следующего круга.'); return; }
      case 'kick': if (M) { const id = Number.isInteger(m.id) ? m.id : g.ids.get(keyOf(clean(m.nick), platOf(m.plat))) ?? -1; if (M.S[id] && M.S[id].alive) M.remove(id); } else if (word(m.nick)) strike(r, keyOf(word(m.nick), platOf(m.plat)), word(m.nick), platOf(m.plat)); return;
      /* стрімер грає сам: на карті місце просто запам'ятовуємо, у фіналі додаємо до списку, у бою — новий квиток на того самого бійця */
      case 'me': { const s = g && g.ids.has('host:') ? g.M.S[g.ids.get('host:')] : null, calm = !g && (r.phase === 'map' || r.phase === 'final'), f = calm && r.fin; if (m.cell === null || m.cell === -1) { if (calm) { r.me = null; if (f && f.by.delete('host:')) send(r, r.host, finMsg(r)); lobby(r); } return; } if (s && s.alive) return ticket(r, s.nick); const c = cellNo(m.cell); if (!calm || c < 0 || f && f.area && !inArea(f.area, c) || f && !f.by.has('host:') && f.by.size >= CAP) return err(r, 'Место в матче можно занять только до старта и внутри зоны.');
        const q = { key: 'host:', cell: c, nick: word(m.nick).slice(0, 25) || 'Стример', plat: '', kind: 3 }; r.me = q; if (f) { for (const [k, p] of f.by) if (!p.kind && String(p.nick).toLowerCase() === r.id) f.by.delete(k); f.by.set('host:', q); send(r, r.host, finMsg(r)); } lobby(r); ticket(r, q.nick); return; }
      default: } }
  function hosted(r, ws, m = {}) { const g = r.g; if (r.save && r.save.gone) { const out = r.save.gone; r.save.gone = null; r.save.list = r.save.list.filter(q => q[2] || !out.has(keyOf(q[0], q[1]))); } if (r.res && Date.now() - r.res.at > RESULT_MS) r.res = null; send(r, ws, { t: 'hosted', room: r.id, v: VER, open: r.open, phase: r.phase, cfg: r.cfg, only: r.only, left: r.until ? max(0, round(r.until - clock())) : -1, now: clock(), map: r.save, me: r.me ? r.me.cell : -1, match: g ? g.id : null, result: r.res || undefined }); r.sent = r.save ? r.save.seq : 0; if (r.open) { const b = lobbyBase(r); if (r.fin) send(r, ws, finMsg(r)); raw(r, ws, b.s + b.host); sendPicks(r); }
    if (!g) return; const k = m.match === g.id && Number.isFinite(m.tick) ? g.tape.find(m.tick) : -1; if (k >= 0) { g.cur = k; g.hostReset = false; send(r, ws, zoneMsg(g)); } else { g.hostReset = true; hostMatch(r); } phase(r); pump(r, g); }

  function onPlayer(r, ws, m) { if (m.t === 'ping') { send(r, ws, { t: 'pong', c: typeof m.c === 'number' && Number.isFinite(m.c) ? m.c : 0, s: clock() }); return; } const p = ws._p; if (!p || !r.open) return; const g = r.g, s = soldier(r, p), on = !!(s && s.alive), id = Number.isInteger(m.id) ? m.id : -9;
    switch (m.t) {
      case 'pick': { const c = cellNo(m.cell); if (c < 0 || p.host || !on || p.ctl) return; send(r, ws, { t: 'order', cell: c, ok: order(r, s, c) }); return; }
      case 'ready': if (on) { p.want = true; p.afk = false; p.refused = false; p.q.reset(0, g.M.tick); if (p.view !== p.id) attach(r, p, p.id); bin(r, ws, frame(B, putSelf(B, 0, s, g.M.tick))); } else if (!g && !p.loaded) { p.loaded = true; lobby(r); } return;
      case 'leave': p.want = false; if (p.ctl) release(r, p, 'leave'); return;
      case 'take': if (on && p.ctl && id >= 0 && id < 65536 && g.M.items.has(id)) { p.grab = null; if (g.M.take(p.id, id)) p.q.dirty = true; else p.grab = { id, till: g.M.tick + 24, g }; } return;
      case 'bag': { const it = on && p.ctl ? g.M.items.get(id) : null; if (it && Math.abs(it.x - s.x) < 8 && Math.abs(it.z - s.z) < 8) send(r, ws, { t: 'bag', id, p: it.p, bag: it.bag ? it.bag.map(b => [b.k, b.n, b.p]) : undefined }); return; }
      case 'drop': if (on && p.ctl && (id === -9 ? Number.isInteger(m.slot) : true)) { const q = m.slot | 0; if (q >= 0 && q < 16) { p.toss = null; if (g.M.drop(p.id, q)) p.q.dirty = true; else if (q < 2 && s && s.alive && !s.air && s.guns[q]) p.toss = { n: q, gun: s.guns[q], till: g.M.tick + 45, g }; } } return;
      case 'heal': if (on && p.ctl && Number.isInteger(m.k) && m.k >= 0 && m.k < 3 && g.M.useHeal(p.id, m.k)) p.q.dirty = true; return;
      case 'watch': if (!g || on || (id !== -1 && !free(p, 400))) return; { const to = id === -1 ? -1 : g.M.S[id] && g.M.S[id].alive ? id : anyone(g); g.after = g.after.filter(a => a.p !== p); watch(r, p, to, 'asked'); } return;
      case 'vote': { const c = cellNo(m.cell); if (g && !on && c >= 0) vote(r, p.key, c); return; }
      case 'sync': if (free(p, 900)) { lobbyTo(r, ws); if (g) { const w = p.want; detach(r, p); enter(r, p); p.want = w; } } return;
      default: } }
  const free = (p, ms) => { const t = Date.now(); if (t < p.next) return false; p.next = t + ms; return true; };

  /* ═════════ сокети ═════════ */
  const onUp = (req, socket, head) => { if ((req.url || '').split('?')[0] !== '/ws/br3') return; if (wss.clients.size >= MAX_SOCKETS) { socket.destroy(); return; } wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req)); }; server.on('upgrade', onUp);
  /* до 45 повідомлень/с і запас на ривок після паузи зв'язку; хто далеко за межею — від'єднуємо */
  const toll = ws => { if (ws._role === 'host') return true; const now = Date.now(); ws._cr = min(160, ws._cr + (now - ws._crAt) * .045 * speed); ws._crAt = now; if (ws._cr < 1) { if (++ws._over > 2000) try { ws.terminate(); } catch { /* ок */ } return false; } ws._cr--; return true; };
  const packet = (ws, d, n) => { const r = ws._room; if (r && ws._p && n < 65 && d[0] === 2) safe(r, () => onInput(r, ws._p, d, n)); };
  /* короткий шлях вводу (див. probe). Кадр: FIN + двійковий, з маскою, до 64 байтів, цілий, і бібліотека саме на межі кадрів; решту чанка, хоч би що там було, віддаємо їй */
  const PK = new Uint8Array(64); let short = false;
  function fit(ws) { const s = ws._socket, R = ws._receiver; if (!short || ws._fit || !(s instanceof net.Socket) || !R) return; ws._fit = 1; setImmediate(() => { if (ws.readyState !== 1) return; if (R._state !== 0 || R._bufferedBytes !== 0 || R._fragmented !== 0 || s.readableLength !== 0) { ws._fit = 0; return; }   // бібліотека посеред кадру: спробуємо з наступним пакетом
    tap(s, (n, b) => { const p0 = performance.now(); let o = 0; while (n - o > 6 && b[o] === 130 && b[o + 1] > 128 && b[o + 1] <= 192 && ws.readyState === 1 && R._state === 0 && R._bufferedBytes === 0 && R._fragmented === 0 && s.readableLength === 0) { const l = b[o + 1] - 128, a = o + 6; if (a + l > n) break; for (let k = 0; k < l; k++) PK[k] = b[a + k] ^ b[o + 2 + (k & 3)]; o = a + l; if (toll(ws)) packet(ws, PK, l); }
      spend(performance.now() - p0); return o === n || s.push(Buffer.from(b.subarray(o, n))); }) && (ws._fit = 2); }); }
  wss.on('connection', (ws, req) => { ws._alive = true; if (!short && ws._socket instanceof net.Socket) probe().then(v => { short = v; }); ws._cr = 160; ws._crAt = Date.now(); ws._over = 0; ws._born = Date.now(); ws._dev = 'pc'; ws._token = ''; ws.on('pong', () => { ws._alive = true; }); ws.on('error', () => { /* close прибере */ });
    ws.on('message', (d, isBin) => { const r = ws._room, p0 = performance.now();
      if (!toll(ws)) return; if (isBin) { packet(ws, d, d.length); if (ws._p) fit(ws); spend(performance.now() - p0); return; }
      if (d.length > (ws._role === 'host' ? 131072 : 512)) return;   // список фіналу: 250 ніків по 40 знаків — до 50 КБ
      let m; try { m = JSON.parse(d); } catch { return; } if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      if (m.t === 'hello') { if (!r) hello(ws, req, m); return; } if (!r) return; if (ws._role === 'host') { if (ws === r.host) safe(r, () => onHost(r, m)); } else safe(r, () => onPlayer(r, ws, m)); spend(performance.now() - p0); });
    ws.on('close', () => { const r = ws._room; if (!r) return; if (ws._role === 'host') { if (r.host === ws) { r.host = null; r.hostGone = Date.now(); } return; } r.socks.delete(ws); dropCode(r, ws); const p = ws._p; ws._p = null; if (p && p.ws === ws) safe(r, () => gone(r, p)); }); });
  function hello(ws, req, m) { let id = null; if (m.role === 'host') { try { id = hostRoom(req); } catch { /* немає прав */ } if (!id) { bye(ws, 4003, 'unauthorized'); return; } const r = room(id); ws._role = 'host'; ws._room = r; if (r.host && r.host !== ws) { const old = r.host; r.host = null; bye(old, 4002, 'taken'); } r.host = ws; r.hostGone = 0; safe(r, () => hosted(r, ws, m)); return; }
    try { id = playerRoom(req); } catch { /* невідома адреса */ } if (!id) { bye(ws, 4003, 'no room'); return; } const r = room(id); ws._role = 'player'; ws._room = r; ws._dev = m.dev === 'phone' ? 'phone' : 'pc'; r.socks.add(ws); if (m.v !== undefined && m.v !== VER) send(r, ws, { t: 'old', v: VER }); ws._token = typeof m.token === 'string' ? m.token.slice(0, 64) : '';
    if (!r.open) { send(r, ws, { t: 'closed' }); return; } safe(r, () => { const k = typeof m.ticket === 'string' && r.tickets.get(m.ticket); if (k) { r.tickets.delete(m.ticket); bind(r, ws, k, '', newToken(r, k, '', true), true); return; } admit(r, ws); if (!ws._p) lobbyTo(r, ws); }); }

  /* ═════════ прибирання: коди, прогнані, таймер лобі, порожні кімнати ═════════ */
  function tidy(r, now) { if (r.open && !r.host && r.hostGone && now - r.hostGone > HOST_GRACE_MS && !r.g && !r.res) { r.hostGone = 0; openRoom(r, false); }
    if (r.open && !r.host && r.hostGone && r.res && now - max(r.hostGone, r.res.at) > RESULT_MS && !r.g) { r.hostGone = 0; openRoom(r, false); }
    for (const [c, q] of r.codes) if (now - q.at > CODE_TTL_MS || q.ws.readyState > 1) { r.codes.delete(c); q.ws._code = null; if (up(q.ws) && r.open) giveCode(r, q.ws); } for (const [t, w] of r.tokens) if (now - w.at > TOKEN_TTL_MS && !r.players.has(keyOf(w.nick, w.plat))) r.tokens.delete(t);
    for (const q of [...r.picks.values(), ...(r.fin && !r.g ? r.fin.by.values() : [])]) if (!q.kind && banned(r, q.nick)) strike(r, q.key, q.nick, q.plat); for (const [k, q] of r.tries) if (now - q.at > 60000) r.tries.delete(k); if (r.open && r.phase !== 'map') for (const ws of r.socks) if (!ws._p && !ws._code) giveCode(r, ws); for (const p of [...r.players.values()]) if (!p.host && banned(r, p.nick)) expel(r, p, 'ban');
    if (r.g) for (const s of r.g.M.S) if (s.alive && s.kind < 2 && banned(r, s.nick)) { s.human = false; r.g.M.setKind(s.id, 2, ''); r.g.ids.delete(keyOf(s.nick, s.plat)); r.g.who[s.id] = null; marked(r.g, s); }
    if (r.host) send(r, r.host, { t: 'stats', ms: round(cost.avg), kbs: +((r.out - (r.out0 || 0)) / 2048).toFixed(1), players: r.players.size, ctl: r.g ? r.g.ctl.size : 0, eyes: r.g ? r.g.eyes.F.length : 0, longest: r.g ? +r.g.longest.toFixed(1) : 0 }); r.out0 = r.out;
    if (!r.open && !r.host && !r.socks.size) rooms.delete(r.id); }
  const sweep = setInterval(() => { const now = Date.now(); for (const r of [...rooms.values()]) safe(r, () => tidy(r, now)); for (const ws of wss.clients) if (!ws._room && now - ws._born > 10000) try { ws.terminate(); } catch { /* ок */ } }, 2000 / min(speed, 4));
  const tock = setInterval(() => { meter(); const now = clock(); for (const r of rooms.values()) if (r.open && r.phase === 'final' && r.until && now >= r.until) safe(r, () => { r.until = 0; start(r, false); if (r.phase === 'final') { phase(r, 'few'); lobby(r); } }); }, 250);
  const ping = setInterval(() => { for (const ws of wss.clients) { if (!ws._alive) { try { ws.terminate(); } catch { /* ок */ } continue; } ws._alive = false; try { ws.ping(); } catch { /* ок */ } } }, 30000);
  for (const t of [sweep, tock, ping]) if (t.unref) t.unref();
  const get = id => rooms.get(rid(id));
  return { chatCode, isOpen: id => { const r = get(id); return !!(r && r.open); }, hasHost: id => { const r = get(id); return !!(r && r.open && r.host); },
    stats: id => { const r = get(id); return r ? { open: r.open, phase: r.phase, players: r.players.size, picks: r.picks.size, finalists: r.fin ? r.fin.by.size : 0, alive: r.g ? r.g.M.alive : 0, tick: r.g ? r.g.M.tick : 0, bytesOut: r.out, ms: round(cost.avg), longest: r.g ? r.g.longest : 0, bad: r.bad } : null; },
    stop() { halted = true; clearInterval(sweep); clearInterval(tock); clearInterval(ping); if (timer && timer !== 1) clearTimeout(timer); timer = 1; live.clear(); server.off('upgrade', onUp); for (const r of rooms.values()) { clearTimeout(r.lobT); clearTimeout(r.pickT); r.g = null; } rooms.clear(); for (const ws of wss.clients) try { ws.terminate(); } catch { /* ок */ } wss.close(); },
    ...(dev ? { rooms, live, clock, cost, valve, load, wss, warm: () => warmed } : {}) }; }
