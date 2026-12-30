/* view/solo.js — матч цілком у сторінці (?solo=1): той самий суддя core/match.js, що й на сервері, без мережі. Для гри без суперників-людей, перевірок і пристрілки.
   const src = await createSolo({ W, cell, bots, seed, speed, at: [x, z, yaw°] | null, phone, god, brain })
   Віддає game.js те саме, що й view/net.js: A, B, alpha (свій боєць на двох останніх тактах), R (чужі), items, doors, zone(), події через E. */
import { DT, HZ, qYaw, qPit, uYaw, uPit, hash } from '../core/num.js'; import { TIME, EVENTS, GUNS } from '../core/rules.js'; import { makeMatch } from '../core/match.js'; import { gunLine, inHand } from '../core/guns.js'; import { canTake } from '../core/loot.js'; import { vault } from '../core/move.js';
import { createRemote } from './remote.js';
const { min, max, floor, atan2, sin, cos, PI } = Math, nap = () => new Promise(r => setTimeout(r));
const NAMES = ['ночной_гость', 'Лёха77', 'marmelad', 'Каштан', 'zebra_x', 'дядя_Коля', 'Пломбир', 'sosed', 'Чайка', 'Fenix', 'барсук', 'mango_ua', 'Серый', 'Капитан', 'yozhik', 'Пират', 'Марсель', 'kompot', 'Туман', 'Вьюга', 'ракушка', 'Гном', 'dynamo_1', 'Сова', 'pelmen', 'Кедр', 'северный', 'Шмель', 'luna', 'Арбуз'];
/* дороги для ШІ — одні на карту; рахуються шматочками, щоб смуга завантаження не стояла */
let NAV = null; export const ways = W => NAV || (NAV = steps(W)); async function steps(W) { const { makeNavSteps } = await import('../core/nav.js'), g = makeNavSteps(W); let r, t = performance.now(); while (!(r = g.next()).done) if (performance.now() - t > 12) { await nap(); t = performance.now(); } return r.value; }

export async function createSolo({ W, cell = 14, bots = 60, seed = (Math.random() * 1e9) | 0, speed = 1, at = null, phone = false, nick = 'Ты', plat = 'kick', brain = true, people = .4, events = true, god = false, area = null, list = null }) {
  let ai = null; if (brain) try { const [nav, { makeBrain }] = await Promise.all([ways(W), import('../core/brain.js')]); ai = M => makeBrain(M, nav, seed); } catch (e) { console.error('ШІ', e.stack || e); }
  const M = makeMatch({ W, seed, speed, fill: 0, test: true, events, brain: ai, area }), me = M.add({ nick, plat, kind: 1, cell, dev: phone ? 'phone' : 'pc' });
  if (list) for (const q of list) { if (M.add({ nick: q.nick, plat: q.plat, kind: q.kind, cell: q.cell }) < 0) break; } else for (let i = 1; i <= bots; i++) { const p = hash(seed, i, 3) < people; if (M.add({ nick: p ? NAMES[(i * 7 + seed) % NAMES.length] + (i > 29 ? i : '') : 'Бот-' + i, plat: p ? ['kick', 'twitch', 'youtube'][i % 3] : '', kind: p ? 0 : 2, cell: at && i < 4 ? cell : -1 }) < 0) break; }
  M.begin(); const s = M.S[me], o = M.outs[me], R = createRemote(), A = {}, B = {}, inp = { b: 0, mv: 0, yaw: 0, pitch: 0 }, KEYS = Object.keys(s).filter(k => typeof s[k] === 'number' || typeof s[k] === 'boolean'), snap = (q, p) => { for (let i = 0; i < KEYS.length; i++) q[KEYS[i]] = p[KEYS[i]]; q.guns = p.guns; q.ammo = p.ammo; q.heal = p.heal; };
  let acc = 0, E = null, ver = 1; const zs = {};
  if (at) { while (M.tick < 451) M.step(); s.x = at[0]; s.z = at[1]; s.y = M.Y.floor(at[0], at[1], W.hAt(at[0], at[1]) + .3, .4); s.vx = s.vy = s.vz = 0; s.air = 0; s.landT = 0; s.hp = 100; s.alive = true; }
  snap(A, s); snap(B, s);
  function put() { const t = M.tick * DT; for (const q of M.S) { if (q.id === me || !q.alive) continue; R.put(q.id, t, q.x, q.y, q.z, q.yaw + q.recY, q.pitch + q.recP, q.stance, q.air, q.aimT > .5 || q.inp.b & 2 ? 1 : 0, q.act, q.lean, inHand(q), q.helm, q.vest, q.bag); } }
  function tick(yaw, pitch, K) {
    snap(A, B); const q = K.take(), was = s.alive; inp.b = q.b; inp.mv = q.mv; inp.yaw = qYaw(yaw); inp.pitch = qPit(pitch); if (was) { M.input(me, inp, max(0, M.tick - 1 + src.alpha) * 4); if (god) s.hp = 1000; }
    M.step(); if (toss && (!s.alive || M.tick > toss.till || s.guns[toss.n] !== toss.gun || M.drop(me, toss.n))) { toss = null; ver++; } if (pend && (!s.alive || M.tick > pend.till || grab(pend.id))) pend = null; if (god && s.alive) s.hp = 100; snap(B, s); put();
    if (s.alive) { if (o.kickY || o.kickP) E.kick(o.kickY, o.kickP); if (o.vault) E.vault(); if (o.jump) E.jump(); if (o.land > .25 && !o.landed) E.fell(o.land); if (o.dry) E.dry(); }
    for (const e of M.ev) ev(e); }
  const dirTo = (x, z) => atan2(x - s.x, z - s.z);
  function ev(e) { const i = e[1]; switch (e[0]) {
    case 'shot': E.shot(i, e[2], e[3], uYaw(e[4]), uPit(e[5]), e[6], M.tick * DT, M.outs[i].shots.length ? M.outs[i].shots[0].ang : 0); break;
    case 'stab': E.stab(i, e[2]); break;
    case 'hit': if (e[2] === me) { const a = i >= 0 ? M.S[i] : null; E.hitMe(a ? dirTo(a.x, a.z) : s.yaw, e[4], e[3]); } else if (i === me) E.hit(e[2], e[3], !!e[5], e[4]); else E.hurt(e[2]); break;
    case 'die': { const by = e[2]; E.die(i, by < 0 ? -1 : by, e[3], e[4], by === -1 ? 'zone' : by === -2 ? 'shell' : by === -3 ? 'fall' : by === -4 ? 'left' : e[3] === 7 ? 'nade' : ''); break; }
    case 'door': E.door(i, e[2]); break; case 'throw': E.threw(i, e[2], e[3], e[4], e[5], e[6], e[7], e[8]); break; case 'boom': E.boom(i, e[2], e[3], e[4]); break; case 'item': ver++; break; case 'land': E.land(i); break; case 'heal': E.healed(i); break;
    case 'shellwarn': E.warn(i, e[2], max(0, (e[3] - M.tick) / HZ), EVENTS.shell.r); break; case 'crate': E.crate(i, e[3], e[4], max(0, (e[5] - M.tick) / HZ)); break; case 'over': E.over(M.result.winner === me); break; } }
  /* руки ще зайняті (дістає зброю) — натискання не губиться: беремо, щойно звільняться */
  let pend = null, toss = null; function grab(i) { const it = M.items.get(i), k = it ? it.k : 0, n = it ? it.n : 0; if (!M.take(me, i)) return !it; ver++; E.took(k, n); return true; }
  const src = {
    solo: true, me, M, R, A, B, alpha: 0, seed: M.shotSeed, S0: s, eye: -1, net: '', items: M.items, doors: M.doors, get self() { return s; }, get t() { return (M.tick - 1 + src.alpha) * DT; }, get alive() { return M.alive; }, get phase() { return M.phase; }, get itemsVer() { return ver; },
    living: () => { const L = []; for (const k of [0, 2]) for (const q of M.S) if (q.alive && q.id !== me && q.kind === k) L.push(q.id); return L; }, place: () => s.place || M.alive + 1,
    yaw0: at ? (at[2] || 0) * PI / 180 : atan2(cell % 10 * 100 + 50 - s.x, floor(cell / 10) * 100 + 50 - s.z), pitch0: at ? 0 : -.55,
    begin(e) { E = e; put(); if (!at) E.canopy(); }, frame(dt, yaw, pitch, K, e) { E = e; acc = min(acc + dt, .2); while (acc >= DT && E) { tick(yaw, pitch, K); acc -= DT; } src.alpha = acc / DT; }, end() { E = null; },
    line(q) { return gunLine(s, q); }, seen(i, q) { const p = M.S[i], g = p.guns[p.slot]; q.hp = p.hp; q.boost = p.boostT; q.vest = p.vest; q.vestP = p.vestP; q.helm = p.helm; q.helmP = p.helmP; q.g = inHand(p); q.mag = g ? g.mag : 0; q.ammo = g ? p.ammo[GUNS[g.g].cal] : 0; }, name: i => M.S[i] ? M.S[i].nick : '', mark: i => { const q = M.S[i]; return !q ? 0 : q.kind === 2 ? 2 : q.kind === 0 ? 3 : q.dev === 'phone' ? 1 : 0; }, canTake: it => canTake(s, it.k, it), canVault: () => vault(s, M.Y, sin(s.yaw), cos(s.yaw), true),
    take(i) { if (grab(i)) return true; pend = { id: i, till: M.tick + 24 }; return false; }, drop(n) { toss = M.drop(me, n) || !s.guns[n] ? null : { n, gun: s.guns[n], till: M.tick + 45 }; ver++; }, useHeal(k) { M.useHeal(me, k); },
    zone(t, q) { M.zone.at(t, zs); q.on = t > TIME.drop; q.x = zs.x; q.z = zs.z; q.r = zs.r; q.k = zs.k; q.nx = zs.nx; q.nz = zs.nz; q.nr = zs.nr; q.known = zs.known; q.closing = zs.closing; q.left = q.on ? max(0, (zs.closing ? zs.t2 : zs.t1) - t) : -1; return q; } };
  return src;
}
