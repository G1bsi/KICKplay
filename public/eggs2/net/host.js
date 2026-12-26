// Egg Guys 2 — сторона стрімера в мережі. Усю гру рахує вона; глядачі шлють лише натискання, позначені тактом.
import { REC, OWN, EVERY, putRec, putOwn, putWorld, tilts, packTick, flow, unRound, unTick } from './wire.js';
const KEEP = ['tile', 'door', 'step', 'finish', 'out', 'over'];
export function createHost({ send, onList = () => {}, now = () => performance.now() }) {
  const F = flow(now);                 // канал стрімера ще й стрім вивозить: забитий — знімок пропускаємо, а не ставимо в чергу
  const P = new Map(); let G = null, r = 0, info = null, T = [], ev = [], end = null, poll = null, onVote = null;      // P: id глядача → { id, nick, on, e, buf, new, mrg, last }
  const cast = m => send(JSON.stringify({ t: 'all', m })), to = (id, m) => send(JSON.stringify({ t: 'to', id, m })), low = s => String(s).toLowerCase();
  const evs = () => { if (ev.length) { cast({ t: 'ev', r, e: ev }); ev = []; } };
  const state = () => ({ ...info, tick: G.tick, ph: G.phase, w: G.W.st.map((s, i) => s.k ? [i, s.k, s.x || 0, s.z || 0] : 0).filter(Boolean), D: G.W.maze ? G.W.maze.D : 0, place: G.place, out: G.eggs.filter(e => e.st === 10).map(e => e.i), end });
  const ballot = () => ({ t: 'vote', ids: poll.ids, ms: Math.max(0, poll.end - Date.now()), dur: poll.dur, n: poll.n });
  function seat(p) { p.e = null; if (!G) return; const e = G.eggs.find(e => low(e.nick) === low(p.nick) && !e.host); if (e) { p.e = e; e.bot = false; e.live = true; e.inp.mx = e.inp.mz = e.inp.b = 0; p.buf.clear(); p.new = -1e9; p.mrg = 127; p.raw = p.miss = 0; } }
  const H = {
    P, get G() { return G; }, get live() { return [...P.values()].filter(p => p.on); }, cast,
    json(m) {
      if (m.t === 'hosted') { F.clear(); for (const p of P.values()) p.on = false; for (const [id, nick] of m.list || []) H.json({ t: 'add', id, nick }); }
      if (m.t === 'add') { let p = P.get(m.id); if (!p) P.set(m.id, p = { id: m.id, nick: m.nick, buf: new Map(), new: -1e9, mrg: 127, last: [0, 0, 0], raw: 0, miss: 0 }); p.nick = m.nick; p.on = true; seat(p); to(p.id, poll ? ballot() : G ? state() : { t: 'wait' }); onList(); }
      if (m.t === 'v') H.pick(m.c, m.p);
      if (m.t === 'left') { const p = P.get(m.id); if (p) { p.on = false; if (p.e) { p.e.live = false; p.e.inp.mx = p.e.inp.mz = p.e.inp.b = 0; p.e = null; } } onList(); }
    },
    bin(buf) {
      const b = new DataView(buf); let o = 1; if (b.getUint8(0) === 4) F.ack(b.getUint32(1, true)); if (b.getUint8(0) !== 2) return;
      while (o + 3 <= b.byteLength) { const id = b.getUint16(o, true), l = b.getUint8(o + 2), q = o + 3; o = q + l; const p = P.get(id); if (!p || !p.e || !G || l < 9 || o > b.byteLength || unRound(b.getUint32(q + 1, true)) !== (r & 255)) continue; const k = unTick(b.getUint32(q + 1, true)), n = Math.min(b.getUint8(q + 5), (l - 6) / 3 | 0); for (let i = 0; i < n; i++) { const t = k + i, B = b.getUint8(q + 8 + i * 3) & 7, hit = B & ~p.raw; p.raw = B; if (t <= G.tick) { if (G.tick - t < 24) p.miss |= hit; continue; } if (t > G.tick + 90) continue; p.buf.set(t, [b.getInt8(q + 6 + i * 3), b.getInt8(q + 7 + i * 3), B]); } if (k + n - 1 > p.new && k + n - 1 < G.tick + 90) p.new = k + n - 1; }
    },
    // голосування: картинки бачать усі, голос один від людини, зі своєї сторінки (рахує реле); was — попередній її вибір, якщо передумала
    vote(ids, dur, f) { poll = { ids, dur, end: Date.now() + dur, n: ids.map(() => 0), at: 0 }; onVote = f; send(JSON.stringify({ t: 'vote', n: ids.length })); cast(ballot()); },
    pick(c, was) { if (!poll || !(poll.n[c] >= 0)) return; if (poll.n[was] > 0) poll.n[was]--; poll.n[c]++; onVote(poll.n); if (!poll.at) { const q = poll; q.at = setTimeout(() => { q.at = 0; if (poll === q) cast({ t: 'votes', n: q.n }); }, 250); } },
    voted(w) { if (!poll) return null; const n = poll.n; clearTimeout(poll.at); poll = null; send(JSON.stringify({ t: 'vote', n: 0 })); if (w === undefined) { const m = Math.max(...n), T = n.map((v, i) => i).filter(i => n[i] === m); w = T[Math.random() * T.length | 0]; } if (w >= 0) { cast({ t: 'votes', n }); cast({ t: 'voted', w }); } return w; },
    round(g, m) { G = g; T = tilts(g.W); r++; ev = []; end = null; info = { t: 'round', r, lvl: m.level.id, keep: m.keep, seed: g.seed, no: m.no, hint: m.level.hint, seats: g.eggs.map(e => [e.nick, e.id, e.bot ? 1 : 0]) }; for (const p of P.values()) { p.e = null; if (p.on) seat(p); } cast(state()); },
    before() { for (const p of P.values()) if (p.e) { const k = G.tick + 1, q = p.buf.get(k); p.buf.delete(k); if (p.new > -1e8) p.mrg = Math.min(p.mrg, p.new - k); if (q) p.last = q; else p.last = [p.last[0], p.last[1], p.last[2] & 1]; if (p.e.st < 9) G.input(p.e.i, p.last[0] / 127, p.last[1] / 127, 0, p.last[2] | p.miss); p.miss = 0; if (p.buf.size > 120) p.buf.clear(); } },
    after() {
      for (const v of G.events) if (KEEP.includes(v.k)) { if (v.k === 'tile' || v.k === 'door') { const s = G.W.pieces[v.j].st, q = G.W.st[s]; ev.push([v.k, G.tick, s, q.k, +(q.x || 0).toFixed(3), +(q.z || 0).toFixed(3)]); } else ev.push([v.k, G.tick, v.i, v.v]); }
      if (G.tick % EVERY) return; evs(); const L = G.eggs.filter(e => e.st !== 10), own = [...P.values()].filter(p => p.on && p.e); if (!H.live.length || F.busy) return;
      const b = new DataView(new ArrayBuffer(6 + L.length * REC + 1 + T.length * 4 + 1 + own.length * (2 + OWN))); b.setUint8(0, 1); b.setUint32(1, packTick(r, G.tick), true); b.setUint8(5, L.length); let o = 6; for (const e of L) { putRec(b, o, e); o += REC; } o = putWorld(b, o, T, G.W); b.setUint8(o++, own.length); for (const p of own) { b.setUint16(o, p.id, true); putOwn(b, o + 2, p.e, p.mrg); p.mrg = 127; o += 2 + OWN; } send(b.buffer); F.sent(b.getUint32(1, true));
    },
    end(pass, of) { evs(); end = { pass, of }; cast({ t: 'end', r, ...end }); }, win(nick, id) { evs(); cast({ t: 'win', nick, id }); }, lobby() { H.voted(-1); G = null; for (const p of P.values()) p.e = null; cast({ t: 'wait' }); }
  };
  return H;
}
