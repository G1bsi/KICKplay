// Egg Guys 2 — сторона глядача: своє яйце рухається одразу (передбачення), стан від стрімера його лише поправляє; решта яєць — за знімками, продовжені до «зараз».
import { createGame } from '../core/rules.js'; import { groundAt, advance, progress } from '../core/world.js'; import { ALL } from '../core/levels/index.js';
import { REC, OWN, EVERY, getRec, getOwn, getWorld, tilts, putKeys, ackOf, unRound, unTick } from './wire.js';
const HN = 160, LIM = 15, SOLID = 9, SOFT = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'st', 'stT', 'coy', 'buf', 'dcd', 'pcd', 'hurt', 'cut', 'jmp', 'roll', 'pb', 'trap', 'chk', 'gvx', 'gvz'];
export function createPlayer({ send, now = () => performance.now() }) {
  let G = null, me = null, T = [], r = -1, R = [], hist = [], keys = [], out = [], base = null, lead = 7, frac = 0, off = [0, 0, 0], fresh = false, nn = 0, got = 0, dl = []; const need = [], NW = 100; const st = { fix: 0, err: 0, snaps: 0, mrg: 0, jump: 0 };
  const copy = e => { const c = { ...e }; delete c.inp; return c; }, snap = () => { hist[(G.tick + 1000) % HN] = { k: G.tick, e: copy(me) }; };
  // решта яєць у такт t: останній запис + швидкість, далі ніж на LIM тактів не вгадуємо. Такти йдуть поспіль — продовжуємо з місця, куди яйце вже зсунула штовханина (q.p, q.u):
  // у судді сусід від поштовху відступає, тож і тут не має стояти, як стовп, інакше моє яйце щоразу «відкидає» назад
  function others(t) { for (const q of R) { if (!q) continue; const e = q.e, n = t - q.k, d = Math.max(-6, Math.min(LIM, n)) / 60, on = q.t === t - 1 && n > 0; let vx = q.vx, vz = q.vz; if (on) { const ax = n > LIM ? 0 : vx, az = n > LIM ? 0 : vz, dx = ax - q.u[0], dz = az - q.u[1], l = Math.hypot(dx, dz), k = l > 1 ? 1 / l : 1; vx = q.u[0] + dx * k; vz = q.u[1] + dz * k; } e.vx = vx; e.vy = q.vy; e.vz = vz; e.x = on ? q.p[0] + vx / 60 : q.x + vx * d; e.y = q.y + q.vy * d - (q.st === 1 && d > 0 ? 15 * d * d : 0); e.z = on ? q.p[1] + vz / 60 : q.z + vz * d; e.yaw = q.yaw; e.st = n > SOLID && q.st < 8 ? 7 : q.st; e.hurt = q.hurt; e.gr = q.gr; } }
  // після такту: запамʼятати, куди зсунуло; show — додати залишок поправки, який ще тане (зіткнення рахуються без нього)
  function settle() { for (const q of R) if (q) { const e = q.e; q.t = G.tick; q.p[0] = e.x; q.p[1] = e.z; q.u[0] = e.vx; q.u[1] = e.vz; } }
  function show() { for (const q of R) if (q) { const e = q.e; e.st = q.st; e.x += q.o[0]; e.y += q.o[1]; e.z += q.o[2]; } }
  function floor() { for (const q of R) if (q && q.st < 2 && me && Math.abs(q.e.x - me.x) + Math.abs(q.e.z - me.z) < 16) { const g = groundAt(G.W, q.e.x, q.e.y + 1, q.e.z, 1.05); if (g && g.y > q.e.y && g.ny > .7 && !G.W.pieces[g.piece].trap) q.e.y = g.y; } }
  function put(k) { const q = keys[(k + 1000) % HN]; const I = me.inp; if (q && q.k === k) { I.mx = q.x / 127; I.mz = q.z / 127; I.b = q.b; } else I.b &= 1; I.yaw = 0; }
  const N = {
    st, get G() { return G; }, get r() { return r; }, get me() { return me; }, get off() { return off; }, get R() { return R; }, get lead() { return lead; }, i: -1,
    round(m, nick) {
      const l = ALL[m.lvl]; if (!l) return; r = m.r; G = createGame({ level: { ...l, keep: m.keep }, seed: m.seed, auth: false, seats: m.seats.map(s => ({ nick: s[0], id: s[1], look: s[1], bot: !!s[2] })) }); T = tilts(G.W); const low = String(nick).toLowerCase(); me = G.eggs.find(e => e.nick.toLowerCase() === low) || null; N.i = me ? me.i : -1;
      G.tick = m.tick; G.t = m.tick / 60; G.phase = m.ph; G.place.push(...m.place); for (const [i, k, x, z] of m.w) Object.assign(G.W.st[i], { k, x, z }); if (G.W.maze) G.W.maze.D = m.D; for (const i of m.out) { G.eggs[i].st = 10; G.left--; } advance(G.W, G.t, true);
      R = G.eggs.map(e => e === me ? null : { e, k: -1e9, x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0, yaw: e.yaw, st: e.st, hurt: 0, gr: 0, o: [0, 0, 0], p: [0, 0], u: [0, 0], t: -1e9 }); hist = []; keys = []; out = []; base = null; dl = []; frac = 0; off = [0, 0, 0]; fresh = true; return G;
    },
    events(m) { if (!G || m.r !== r) return; for (const [k, t, a, b, x, z] of m.e) { if (k === 'tile' || k === 'door') Object.assign(G.W.st[a], { k: b, x, z }); else if (k === 'step') G.W.maze.D = b; else if (k === 'finish') { G.place.push(a); } else if (k === 'out') { G.eggs[a].st = 10; G.eggs[a].out = t; if (R[a]) R[a].st = 10; G.left--; } else if (k === 'over') { G.phase = 'over'; for (const p of G.W.pieces) if (p.tile) p.till = 1e9; } } },
    bin(buf) {
      const b = new DataView(buf); if (b.getUint8(0) !== 1) return; const u = b.getUint32(1, true), H = unTick(u); if (++got % 3 === 0) send(ackOf(u)); if (!G) return; if (unRound(u) !== (r & 255)) return; st.snaps++;
      const t = now() * .06, d = base === null ? 0 : H - (base + t); base = base === null || Math.abs(d) > 60 ? H - t : base + d * (d > 0 ? .4 : .02);
      dl.push(d); if (dl.length > 12) dl.shift(); const slip = Math.max(...dl); if (dl.length === 12 && slip < -4) { base += slip; dl = []; nn = 0; }      // гра в стрімера стояла: «зараз» відстало назавжди, а не на мить
      const n = b.getUint8(5); const L = []; let o = 6; for (let i = 0; i < n; i++, o += REC) { const c = getRec(b, o), q = R[c.i]; if (!q || H <= q.k) continue; const ox = q.e.x, oy = q.e.y, oz = q.e.z, dk = (H - q.k) / 60, jump = q.k < -1e8 || dk > .7 || Math.hypot(c.x - q.x, c.y - q.y, c.z - q.z) > 3.5; if (jump || c.st === 8 || c.st === 10) { q.vx = q.vy = q.vz = 0; } else { q.vx = (c.x - q.x) / dk; q.vy = (c.y - q.y) / dk; q.vz = (c.z - q.z) / dk; } Object.assign(q, { k: H, t: -1e9, x: c.x, y: c.y, z: c.z, yaw: c.yaw, st: c.st, hurt: c.hurt, gr: c.gr }); q.o[0] = q.o[1] = q.o[2] = 0; q.e.stT = c.stT; L.push(q, ox, oy, oz, jump); }
      const wo = o, has = b.getUint8(wo + 1 + b.getUint8(wo)), T1 = G.tick; let redo = false; if (!me || !has) getWorld(b, wo, T, G.W); else redo = own(H, getOwn(b, wo + 2 + b.getUint8(wo)), () => getWorld(b, wo, T, G.W));
      // нові записи — у «зараз»; показане місце не стрибає, різниця тане за кілька кадрів
      if (!redo) { const S = R; R = []; for (let i = 0; i < L.length; i += 5) R.push(L[i]); others(T1); settle(); R = S; } else for (const q of R) if (q && !L.includes(q)) { q.e.x += q.o[0]; q.e.y += q.o[1]; q.e.z += q.o[2]; }
      for (let i = 0; i < L.length; i += 5) { const q = L[i], e = q.e; if (L[i + 4]) continue; q.o[0] = L[i + 1] - e.x; q.o[1] = L[i + 2] - e.y; q.o[2] = L[i + 3] - e.z; e.x = L[i + 1]; e.y = L[i + 2]; e.z = L[i + 3]; }
    },
    // раз на кадр: скільки тактів прожити; key() → { x, z, b } напрям у світі
    frame(dt, key, each = () => {}) {
      if (!G || base === null) return 0; const goal = base + now() * .06 + lead; if (fresh || Math.abs(goal - G.tick) > 45) { if (!fresh) st.jump++; fresh = false; G.tick = Math.floor(goal) - 1; frac = 0; }
      const behind = goal - G.tick - frac - dt * 60; if (behind > 6) frac = goal - G.tick;      // сторінка підвисла: наздогнати одразу, інакше ще секунду-дві кожне натискання запізнюється
      else frac += dt * 60 * (1 + Math.max(-.12, Math.min(.12, behind / 30))); let n = 0;
      while (frac >= 1 && n++ < 48) { frac--; const k = G.tick + 1, q = key(), e = { k, at: goal - lead, x: Math.round(q.x * 127), z: Math.round(q.z * 127), b: q.b }; for (const p of R) if (p) for (let i = 0; i < 3; i++) p.o[i] *= .86; for (let i = 0; i < 3; i++) off[i] *= .87; if (me) { keys[(k + 1000) % HN] = e; put(k); G.solo(me, others); settle(); snap(); if (me.st < 9) out.push(e); if (out.length >= EVERY) { send(putKeys(r, out)); out = []; } } else { G.solo({ st: 9 }, others); settle(); } floor(); show(); each(G); }
      return frac;
    }
  };
  // випередження: скільки тактів справді йшло натискання до судді — видно з кожного знімка (запас mrg), і це не залежить від нинішнього lead, тож він не розгойдується.
  // Беремо майже найгірше за останні ~5 с; тактів, яких сторінка вчасно не прожила (зависла, була у фоні), не рахуємо
  function steer(H, m) {
    const a = keys[(H + 1000) % HN], z = keys[(H + m + 1000) % HN], y = keys[(H + m + 1003) % HN]; if (!a || a.k !== H || !z || z.k !== H + m || !y || y.k !== H + m + 3 || y.at - z.at > 9) return;
    need[nn++ % NW] = H - a.at - m; const n = Math.min(nn, NW), s = need.slice(0, n).sort((p, q) => q - p), to = Math.max(3, Math.min(40, s[n < 20 ? 0 : n * .04 | 0] + 1)); lead = to > lead ? Math.min(to, lead + 2) : Math.max(to, lead - .15);
  }
  function own(H, w, world) {
    if (w.mrg < 127 && w.st < 9) { st.mrg = w.mrg; steer(H, w.mrg); }
    const h = hist[(H + 1000) % HN], ok = h && h.k === H, a = ok ? h.e : me, err = ok ? Math.hypot(a.x - w.x, a.y - w.y, a.z - w.z) : 9; if (ok && err < .03 && a.st === w.st && Math.abs(a.vx - w.vx) + Math.abs(a.vz - w.vz) < .25) return false;
    st.fix++; st.err = Math.max(st.err * .99, err); const T1 = G.tick, ox = me.x + off[0], oy = me.y + off[1], oz = me.z + off[2], I = me.inp, far = err > 4 || w.st >= 8 !== me.st >= 8;
    if (ok) Object.assign(me, a); for (const k of SOFT) me[k] = w[k]; me.inp = I; me.wx = w.wx || me.wx; me.wz = w.wz || me.wz; if (!w.on) me.gr = -1; else if (me.gr < 0) { G.tick = H; advance(G.W, H / 60, true); const g = groundAt(G.W, w.x, w.y + .5, w.z, 1); me.gr = g ? g.piece : 0; me.slip = G.W.pieces[me.gr].slip || 0; } if (w.st === 7 && (!ok || a.st !== 7)) { me.cx0 = me.cx = w.x; me.cy0 = me.cy = w.y; me.cz0 = me.cz = w.z; } me.prog = progress(G.W, me.x, me.z);
    const redo = T1 > H && T1 - H < 60; if (redo) { G.tick = H; world(); advance(G.W, H / 60, true); while (G.tick < T1) { put(G.tick + 1); G.solo(me, others); settle(); snap(); } floor(); } G.events.length = 0; if (far) off = [0, 0, 0]; else off = [ox - me.x, oy - me.y, oz - me.z]; return redo;
  }
  return N;
}
