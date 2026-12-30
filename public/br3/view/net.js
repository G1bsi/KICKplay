/* view/net.js — матч на сервері очима однієї сторінки: приймає знімки й події, веде свого бійця наперед (predict.js), чужих показує трохи позаду (remote.js), шле ввід (SPEC 10, 11.5).
   const src = await createNet({ link, clock, W, seat, phone, S: G })      віддає game.js те саме, що view/solo.js: A, B, alpha, R, items, doors, zone(), події через E
   play.js передає сюди src.json(повідомлення) і src.bin(байти). Усе, що прийшло до begin(), не потрібне: begin просить сервер почати потік заново («sync»).

   Три годинники, усі в тактах сервера (30/с):
     sv()  зараз на сервері;   vt — момент, який намальовано: позаду рівно настільки, щоб наступний знімок уже встиг прийти (≈ 0,1 с, росте разом із тремтінням зв'язку, та не далі 0,3 с: рідкісний повтор пакета краще домалювати за інерцією, ніж весь час стріляти в минуле);
     tc    свій такт: біжить попереду, щоб натиснуте дійшло до сервера саме на свій такт (сервер підказує запасом R.lead, див. steer).
   go — ведемо бійця самі;  auto — за мене грає ШІ (відійшов, зник зв'язок): тоді дивимось його очима, а перший же рух миші чи клавіша повертає керування. */
import { HZ, DT, qYaw, qPit, clamp } from '../core/num.js'; import { TIME, EVENTS, GUNS, zoneU } from '../core/rules.js'; import { makeReader, eachPack, packInput, EV, EW, MSG, CHUTE, DROPPED } from '../core/wire.js'; import { gunLine } from '../core/guns.js'; import { addReserve, canTake } from '../core/loot.js'; import { vault } from '../core/move.js';
import { createRemote } from './remote.js'; import { createPredict } from './predict.js';
const DTM = 1000 / HZ, { floor, round, max, min, abs, sin, cos, atan2 } = Math, NLATE = 48, NNEED = 160;

export async function createNet({ link, clock, W, seat, phone = false, S }) {
  const Y = S.Y; addReserve(W, Y); const me = seat.id, R = makeReader(W.hAt, W.doors.length), V = createRemote(), doors = new Uint8Array(W.doors.length), P = createPredict({ W, Y, doors, id: max(0, me), cell: seat.cell, dev: phone ? 'phone' : 'pc' }), s = P.s, items = new Map(), now = () => performance.now();
  const made = new Float64Array(256), need = new Float64Array(NNEED), needAt = new Float64Array(NNEED).fill(-1e9), pick = new Float64Array(NNEED), names = [], marks = new Uint8Array(256), dead = new Uint8Array(256), life = new Uint16Array(256), lastT = new Float64Array(256).fill(-1), late = new Float64Array(NLATE).fill(2), sorted = new Float64Array(NLATE), IN = Array.from({ length: 8 }, () => ({ b: 0, mv: 0, yaw: 0, pitch: 0 })), LIST = [], DOOR = new Map();
  let E = null, tick0 = seat.tick0, phase = seat.phase, hold = Infinity, eye = -1, go = false, ctl = false, auto = false, wish = -2, wishAt = 0, vt = -1, D = 3.5, tc = 0, early = -99, lag = 0, hung = 0, gap = 2, rt = 0, nNeed = 0, nLate = 0, snapAt = 0, frameAt = 0, thaw = 0, sent = 0, ver = 1, total = 0, gone = 0, exact = -1, place = seat.place || 0, ask = null, askAt = 0, syncAt = 0, streamed = false, seen = false, Z = { k: -1, c0: [500, 500], r0: 760, t1: TIME.drop };
  const sv = () => min(hold, (clock.get() - tick0) / DTM), want = () => sv() + (early > -99 ? early + lag : rt / 2 / DTM + 4), why = by => by === -1 ? 'zone' : by === -2 ? 'shell' : by === -3 ? 'fall' : by === -4 ? 'left' : '';
  P.touched = i => { DOOR.set(i, now()); if (E) E.door(i, doors[i]); };

  /* ── приймання ── */
  function bin(buf) { if (!E) return; const u = new Uint8Array(buf); if (u[0] === MSG.DOORS) fresh(); else if (!streamed) return; const t = R.read(u); if (t === MSG.PACK) eachPack(u, m => got(R.read(m))); else got(t); }
  /* новий потік (вхід, повернення зв'язку, чужі очі) завжди починається з дверей: старе забуваємо, інакше на карті лишились би привиди */
  function fresh() { R.reset(); V.clear(); items.clear(); lastT.fill(-1); DOOR.clear(); streamed = true; ver++; }
  function got(t) { if (t === MSG.SNAP) snap(); else if (t === MSG.SELF) self(); else if (t === MSG.ITEMS) events(); else if (t === MSG.DOORS) doors.set(R.door); }
  function snap() {
    const t = R.tick, T = t * DT, own = R.own, mine = eye < 0; snapAt = now(); seen = true; const g0 = gap; if (R.n > 0 || nLate < 4) gap = min(R.step, 3); late[nLate++ % NLATE] = sv() - t; if (nLate < 4 || nLate % 8 === 0 || gap !== g0) { sorted.set(late); sorted.sort(); D = clamp(sorted[NLATE - 5] + gap + .4, 2.5, 9); }
    const w = mine ? me : eye, L = R.look.on; for (let k = 0; k < R.n; k++) { const i = R.ids[k]; if (i === me && go && mine) continue; if (R.since[i] < 0) { V.gone(i); life[i]++; } else if (R.since[i] * DT > lastT[i] + 1e-3) V.still(i, R.since[i] * DT); put(i, T, L && i === w); }
    if (L && w >= 0 && R.on[w] && lastT[w] < T && !(w === me && go)) put(w, T, true);                              // стоїть, але цілиться: точний приціл іде щоразу
    if (mine && me >= 0) { s.hp = own.hp; s.vestP = own.vest; s.helmP = own.helm; if (!go) { s.act = own.act; s.slot = own.slot; s.boostT = own.boost ? max(1, s.boostT) : 0; const g = s.guns[s.slot]; if (g) { g.mag = own.mag; s.ammo[GUNS[g.g].cal] = own.ammo; } if (R.on[me]) { s.x = R.x[me]; s.y = R.y[me]; s.z = R.z[me]; s.air = R.air[me] ? (t < CHUTE ? 2 : 1) : 0; s.stance = R.stance[me]; s.yaw = L ? R.look.yaw : R.yaw[me]; s.pitch = L ? R.look.pitch : R.pitch[me]; } } }
    if (go && ctl) steer(); events(); }
  /* Запас уводу: на скільки тактів наперед бігти, щоб натиснуте встигало рівно на свій такт. Кожен знімок каже, який мій ввід сервер щойно виконав (R.ack) і скільки ще чекало за ним (R.lead; менше нуля — вводу бракувало, сервер здогадувався за мене),
     а коли я той ввід зробив, пам'ятає made. Звідси need — на скільки раніше треба було його зробити, щоб він прийшов без жодного зайвого такту. Випередок — стільки, скільки вистачило б майже завжди за останні 8 с: рідкісне запізнення сервер переживе сам (черга в ws-br3.js),
     а зайвий запас — це затримка кожного пострілу. Нічого не накопичується: сплеск чи затик минув — і випередок сам вертається. lag — різниця номерів мого такту й такту сервера: він на саму потребу не впливає */
  function steer() { const t = now(), k = P.t - (P.t - R.ack & 65535), m = made[k & 255]; if (P.t - k > 250 || k < 1 || !m) return; lag = k - R.tick; hung = R.lead < 0 ? hung - R.lead : 0; const i = nNeed++ % NNEED; need[i] = R.tick - (m - tick0) / DTM + (hung || -R.lead); needAt[i] = t; if (R.lead >= 0 && nNeed % 5) return;
    let n = 0; for (let q = 0; q < NNEED; q++) if (t - needAt[q] < 8000) pick[n++] = need[q]; if (n < 12) return; const s = pick.subarray(0, n).sort(), e = n - 1; early = min(max(s[floor(e * .85)] + .4, s[floor(e * .97)] - 6), s[e >> 1] + 5); }
  function put(i, T, sharp) { V.put(i, T, R.x[i], R.y[i], R.z[i], sharp ? R.look.yaw : R.yaw[i], sharp ? R.look.pitch : R.pitch[i], R.stance[i], R.air[i] ? (R.tick < CHUTE ? 2 : 1) : 0, R.aim[i], R.act[i], R.lean[i], R.gun[i], R.helm[i], R.vest[i], R.bag[i]); lastT[i] = T; }
  /* події: своє — негайно, чуже — тоді, коли на екрані настане та мить (постріл видно разом зі стрільцем) */
  function events() { const v = R.ev; for (let q = 0; q < R.ne; q++) { const o = q * EW, c = v[o], i = v[o + 1]; switch (c) {
    case EV.ITEM: item(i, v[o + 2], v[o + 3], v[o + 4], v[o + 5], v[o + 6]); break; case EV.DOOR: { const was = doors[i]; DOOR.delete(i); doors[i] = v[o + 2]; if (was !== doors[i]) E.door(i, doors[i]); break; } case EV.KIND: marks[i] = v[o + 2]; break; case EV.LOOK: break;
    case EV.HITME: if (eye < 0) E.hitMe(v[o + 1], v[o + 2], v[o + 3]); else later(v, o); break; case EV.HIT: if (eye < 0) E.hit(i, v[o + 2], v[o + 3]); break; case EV.SND: E.heard(i, v[o + 3], v[o + 4] < 0 ? 100 : v[o + 4], v[o + 2]); break;
    case EV.DIE: if (!dead[i]) { dead[i] = 1; gone++; if (exact > 0) exact--; } if (i === me) { fire(v.slice(o, o + EW)); s.alive = go = auto = false; } else later(v, o); break;
    case EV.SHOT: case EV.STAB: case EV.THROW: if (i !== me || !go) later(v, o); break; case EV.OUT: { const e = later(v, o); e[2] = life[i]; break; } default: later(v, o); } } }
  const later = (v, o) => { const e = v.slice(o, o + EW); V.push(e[EW - 1] * DT, e); return e; };
  const fire = e => { const i = e[1]; switch (e[0]) {
    case EV.SHOT: E.shot(i, e[2], e[5], e[6], e[7], e[4], vt * DT, 0); break; case EV.STAB: E.stab(i, e[2]); break; case EV.TRACE: E.trace(e[1], e[3], e[4], e[5], e[6], e[7], e[8]); break; case EV.THROW: E.threw(i, e[2], e[3], e[4], e[5], e[6], e[7], e[8]); break; case EV.BOOM: E.boom(i, e[2], e[3], e[4], e[5]); break;
    case EV.DIE: E.die(i, e[2] < 0 ? -1 : e[2], e[3], e[4], e[3] === 7 && e[2] >= 0 ? 'nade' : why(e[2])); break; case EV.OUT: if (life[i] === e[2]) V.gone(i); break; case EV.LAND: E.land(i); break; case EV.HEAL: E.healed(i); break; case EV.HURT: E.hurt(i); break; case EV.HITME: E.hitMe(e[1], e[2], e[3]); break; } };
  function item(id, k, n, x, y, z) { const mine = ask && ask.id === id; if (mine) { if (!k || k !== ask.k) E.took(ask.k, ask.n); else if (n < ask.n) E.took(k, k === 26 ? 1 : ask.n - n); ask = null; } if (!k) items.delete(id); else { let it = items.get(id); if (!it) items.set(id, it = { id, k, n, x: 0, y: 0, z: 0 }); if (mine || it.n !== n) { it.bag = undefined; it.q = 0; } it.k = k; it.n = n; const p = x === x ? null : W.points[id]; if (p) { it.x = p.x; it.y = p.y; it.z = p.z; } else if (x === x) { it.x = x; it.y = y; it.z = z; } else items.delete(id); } ver++; }

  /* хто вже вибув і скільки живих — якщо сервер сказав при вході (після обриву або для того, хто прийшов дивитись посеред матчу) */
  function known(m) { if (Array.isArray(m.dead)) for (const i of m.dead) if (i !== me && !dead[i]) { dead[i] = 1; gone++; } if (m.living >= 0) exact = m.living; if (m.kills > 0 && E) E.kills(m.kills); }

  /* ── звірка ── */
  function self() { if (me < 0 || dead[me]) return; if (go) { P.check(R.self); return; } const first = !s.x && !s.z; P.set(R.self, 0); rt = clock.rtt; early = -99; needAt.fill(-1e9); made.fill(0); tc = want(); P.t = sent = floor(tc) - 1; go = true; if (auto) { auto = false; E.ai(false); }
    if (first && s.air === 2) E.aim(atan2(seat.cell % 10 * 100 + 50 - s.x, floor(seat.cell / 10) * 100 + 50 - s.z), -.55); else E.aim(R.self.yaw, R.self.pitch); if (s.air === 2) E.canopy(); }
  function lost(w) { ctl = false; if (dead[me] || w === 'dead') return; if (go || !auto) { go = false; auto = true; askAt = now() + 300; E.ai(true); } }

  /* ── свій такт ── */
  const post = t => { const n = min(8, t - sent); if (n < 1) return; LIST.length = 0; for (let k = t - n + 1; k <= t; k++) LIST.push(IN[k & 7]); link.bin(packInput(t - n + 1, max(0, round(vt * 4)), LIST, n, 0)); sent = t; };
  function tick(t, yaw, pitch, K) {
    made[t & 255] = clock.get(); const q = K.take(), u = IN[t & 7]; u.b = q.b; u.mv = q.mv; u.yaw = qYaw(yaw); u.pitch = qPit(pitch); const o = P.step(t, u);
    if (t % 2 === 0) post(t);
    if (o.kickY || o.kickP) E.kick(o.kickY, o.kickP); if (o.vault) E.vault(); if (o.jump) E.jump(); if (o.landed || o.land > .5) E.land(me); if (o.land > .25 && !o.landed) E.fell(o.land); if (o.dry) E.dry(); if (o.stab) E.stab(me, s.shotNo); if (o.healed >= 0) E.healed(me);
    if (o.shots.length) { const h = o.shots[0]; E.shot(me, h.g, h.shotNo, h.yaw, h.pit, h.supp, vt * DT, h.ang); } if (o.thrown) { const h = o.thrown; E.threw(me, h.kind, h.x, h.y, h.z, h.vx, h.vy, h.vz); } }

  const src = {
    net: '', solo: false, me, R: V, A: P.A, B: P.B, P, seed: seat.shotSeed, S0: s, items, doors, own: R.own, get ex() { return P.ex; }, get ey() { return P.ey; }, get ez() { return P.ez; }, get alpha() { return P.alpha; }, get self() { return s; }, get t() { return vt * DT; }, get auto() { return auto; }, get ok() { return seen && (go || auto || eye >= 0 || dead[me] === 1); }, get eye() { return eye; }, set eye(v) { eye = v; },
    get alive() { return exact >= 0 ? exact : max(0, total - gone); }, get phase() { return phase; }, get itemsVer() { return ver; }, bin, yaw0: 0, pitch0: 0, info: () => ({ sv: sv(), vt, D, tc, ahead: want() - sv() - rt / 2 / DTM - lag, lag, lead: R.lead, rtt: clock.rtt, go, ctl, auto, eye, stat: P.stat, bad: R.bad, on: R.on.reduce((a, b) => a + b, 0) }),
    living: () => { const L = []; for (const k of [0, 1]) for (let i = 0; i < names.length; i++) if (names[i] !== undefined && !dead[i] && i !== me && (marks[i] === 2) === !!k) L.push(i); return L; }, place: () => place || src.alive + 1,
    begin(e) { E = e; known(seat); clock.calm(true); syncAt = now() + 1600; link.send({ t: 'sync' }); }, end() { E = null; clock.calm(false); },
    json(m) { if (!E) return; switch (m.t) {
      case 'seat': tick0 = m.tick0; phase = m.phase; hold = m.phase === 'paused' ? m.tick : Infinity; eye = -1; if (m.place) place = m.place; known(m); ctl = false; if (go) go = false; if (m.alive && me >= 0) link.send({ t: 'ready' }); break;
      case 'names': total = m.list.length; for (const [i, n, k] of m.list) { names[i] = n; marks[i] = k; } break; case 'zone': Z = m; break; case 'mini': exact = m.alive; break; case 'bag': { const it = items.get(m.id); if (it) { if (m.p !== undefined) it.p = m.p; if (m.bag) it.bag = m.bag.map(([k, n, p]) => ({ k, n, p })); } break; }
      case 'warn': E.warn(m.x, m.z, max(0, (m.tick - sv()) / HZ), m.r || EVENTS.shell.r); break; case 'crate': E.crate(m.id, m.x, m.z, max(0, (m.tick - sv()) / HZ)); break;
      case 'phase': if (m.tick0 !== undefined) tick0 = m.tick0; hold = m.p === 'paused' ? m.tick : Infinity; if (m.p !== 'paused') phase = m.p; E.pause(m.p === 'paused'); break;
      case 'ctl': if (m.on) { ctl = true; } else lost(m.why); break; case 'inv': s.vest = m.vest; s.helm = m.helm; s.bag = m.bag; if (!go) { s.slot = m.slot; s.gren = m.gren; s.smoke = m.smoke; for (let k = 0; k < 3; k++) { s.guns[k] = m.guns[k]; s.ammo[k] = m.ammo[k]; s.heal[k] = m.heal[k]; } } break;
      case 'watch': eye = m.id; wish = -2; if (m.id >= 0) go = auto = false; E.eyes(m.id, m.why); break; case 'dead': place = m.place; s.kills = m.kills; break; case 'end': E.over(m.id === me && me >= 0, m.nick); break; } },
    frame(dt, yaw, pitch, K, e) {
      E = e; const t = now(), rd = frameAt ? clamp((t - frameAt) / 1000, dt, 1) : dt; frameAt = t; if (!clock.ok) return; const n = sv(), goal = n - D; if (!streamed && t > syncAt) { syncAt = t + 1600; link.send({ t: 'sync' }); }
      /* обидва годинники йдуть за справжнім часом (rd), а не за обрізаним кроком кадру: інакше після завмирання сторінки чужі ще секунди були б у зайвому минулому, а мої вводи — запізнілими. Сервер завмирав (tick0 зсунувся, обігнали дані) — гальмуємо: чужі на мить повільніші, зате не стрибають */
      /* щойно завмирали: чи йшов тим часом сервер, ще не знаємо (на одному комп'ютері завмирають обидва), тож наздоганяємо лише до того, що вже прийшло, і не швидше ніж у півтора раза — чужі пробіжать пропущене, а не стрибнуть */
      if (rd > dt + .03) thaw = t + 1000;
      const off = goal - vt, have = min(goal, R.tick + 1) - vt;
      if (vt < 0 || off < -12 || (t < thaw ? have : off) > 12) vt = goal; else vt += hold < Infinity ? clamp(off, 0, dt * HZ) : dt * HZ * (1 + (off < -1 ? max(vt > R.tick ? -.6 : -.15, off * .2) : off > 1 && t < thaw ? clamp(have * .3, 0, .5) : clamp(off * .067, -.05, .05)));
      const mute = t - snapAt > 1500; src.net = !link.up ? 'Нет связи' : seen && mute ? 'Плохая связь' : '';
      if (go && eye < 0 && hold === Infinity && phase !== 'lock') { const w = want(), d = w - tc; if (d > 15) tc = w; else tc += rd * HZ * (1 + (d < -2 ? -min(.35, .05 + .01 * (-d - 2)) : clamp(d * .4, -.05, .08))); if (mute && link.quiet > 1500) tc = min(tc, P.t + 1); else { if (tc - P.t > 9) { post(P.t); P.t = sent = floor(tc) - 2; }   /* завмирали понад 0,3 с: ті такти пропускаємо, але вже прожитий і ще не надісланий — дошлемо, інакше сервер його не знатиме й посуне мене на крок */
        for (let k = 0; k < 9 && P.t + 1 <= tc && go; k++) tick(P.t + 1, yaw, pitch, K); } P.alpha = clamp(tc - P.t, 0, 1); P.fade(dt); }
      else { const r = K.R; K.take(); if (auto && eye < 0 && t > askAt && (r.dYaw || r.dPitch || r.mv || r.b)) { askAt = t + 1200; link.send({ t: 'ready' }); } }
      if (wish > -2 && t > wishAt) { wishAt = t + 1000; link.send(wish >= 0 ? { t: 'watch', id: wish } : { t: 'watch' }); }
      if (DOOR.size) for (const [i, q] of DOOR) if (t - q > 900) { DOOR.delete(i); if (doors[i] !== R.door[i]) doors[i] = R.door[i]; }                                  // сервер не підтвердив — повертаємо, як у нього
      V.events(vt * DT, fire); },
    line: q => gunLine(s, q), seen(i, q) { const w = R.own; q.hp = w.hp; q.boost = w.boost; q.vest = R.vest[i]; q.vestP = w.vest; q.helm = R.helm[i]; q.helmP = w.helm; q.g = R.gun[i]; q.mag = w.mag; q.ammo = w.ammo; }, name: i => names[i] || '', mark: i => marks[i], canTake: it => canTake(s, it.k, it), canVault: () => vault(s, Y, sin(s.yaw), cos(s.yaw), true),
    /* що в мішку вбитого й наскільки зношена викинута броня, видно лише серверу: підійшов — питаємо раз, інакше гра пропонувала б пусте або мовчала б про потрібне */
    peek(it) { if (it.id < DROPPED || !(it.k === 26 ? !it.bag : it.k > 12 && it.k < 18 && it.p === undefined) || now() < (it.q || 0)) return; it.q = now() + 1500; link.send({ t: 'bag', id: it.id }); },
    take(id) { const it = items.get(id); if (!it || !go) return false; ask = { id, k: it.k, n: it.n }; link.send({ t: 'take', id }); return true; }, drop(n) { link.send({ t: 'drop', slot: n }); }, useHeal(k) { link.send({ t: 'heal', k }); }, watch() {}, look(i) { wish = i; wishAt = 0; },                                     // −1 — будь-кого цікавого
    zone(t, q) { const z = Z; q.k = z.k; q.on = z.k >= 0; q.known = q.on; if (!q.on) { q.x = q.nx = z.c0[0]; q.z = q.nz = z.c0[1]; q.r = q.nr = z.r0; q.closing = false; q.left = -1; return q; } const u = zoneU(t - z.t1, z.t2 - z.t1); q.x = z.c0[0] + (z.c1[0] - z.c0[0]) * u; q.z = z.c0[1] + (z.c1[1] - z.c0[1]) * u; q.r = z.r0 + (z.r1 - z.r0) * u; q.nx = z.c1[0]; q.nz = z.c1[1]; q.nr = z.r1; q.closing = t >= z.t1 && t < z.t2; q.left = max(0, (q.closing ? z.t2 : z.t1) - t); return q; } };
  return src;
}
