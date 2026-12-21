// Автомат станів матчу:
//   LOBBY → MAP_PICK → COUNTDOWN → PLAY → RESULTS → (MAP_PICK наступного раунду | VICTORY) → LOBBY
// Без DOM: про все, що сталося, повідомляє через on(подія, дані) — картинка й інтерфейс лише слухають.

import { Sim, K } from './sim.js';
import { makeBot, botThink } from './bots.js';
import { phase, matchMode, pickMap, POINTS } from './bracket.js';
import { rng } from './util.js';

export const ST = { LOBBY: 'LOBBY', MAP_PICK: 'MAP_PICK', COUNTDOWN: 'COUNTDOWN', PLAY: 'PLAY', RESULTS: 'RESULTS', VICTORY: 'VICTORY' };
const T = { MAP_PICK: 2.6, COUNTDOWN: 3, RESULTS: 4.6, VICTORY: 7 };

// простий автомат: стан = { enter, update, exit }
export class FSM {
  constructor(states, on) { this.states = states; this.on = on; this.name = null; this.t = 0; }
  go(name, arg) {
    const prev = this.name; if (prev) this.states[prev].exit?.();
    this.name = name; this.t = 0; this.on?.('state', { name, prev });
    this.states[name].enter?.(arg);
  }
  update(dt) { this.t += dt; this.states[this.name].update?.(dt); }
}

const NAMES = ['Пончик', 'Зефир', 'Кекс', 'Бублик', 'Ириска', 'Пряник', 'Вафля', 'Батон', 'Сырок', 'Пломбир', 'Крендель', 'Мармелад',
  'Котлета', 'Пельмень', 'Шпрот', 'Хомяк', 'Енот', 'Барсук', 'Тюлень', 'Сурок', 'Ёжик', 'Суслик', 'Пингвин', 'Капибара'];

export class Game {
  constructor({ pool, on = () => {}, seed = Date.now() >>> 0 }) {
    this.pool = pool; this.on = on; this.seed = seed; this.rand = rng(seed);
    this.roster = []; this.sim = null; this.bots = []; this.round = 0; this.acc = 0; this.simMs = 0;
    this.fsm = new FSM({
      [ST.LOBBY]: {},
      [ST.MAP_PICK]: { enter: () => this.pick(), update: () => { if (this.fsm.t >= T.MAP_PICK) this.fsm.go(ST.COUNTDOWN); } },
      [ST.COUNTDOWN]: {
        enter: () => { this.cnt = 4; },
        update: () => {
          const left = Math.ceil(T.COUNTDOWN - this.fsm.t);
          if (left !== this.cnt && left > 0) { this.cnt = left; this.on('count', left); }
          if (this.fsm.t >= T.COUNTDOWN) this.fsm.go(ST.PLAY);
        },
      },
      [ST.PLAY]: { enter: () => { this.acc = 0; this.hurry = false; this.on('go'); }, update: dt => this.play(dt) },
      [ST.RESULTS]: {
        enter: () => this.results(),
        update: () => { if (this.fsm.t >= T.RESULTS) this.winner ? this.fsm.go(ST.VICTORY) : (this.round++, this.fsm.go(ST.MAP_PICK)); },
      },
      [ST.VICTORY]: { enter: () => this.on('victory', this.winner), update: () => { if (this.fsm.t >= T.VICTORY) this.fsm.go(ST.LOBBY); } },
    }, on);
    this.fsm.go(ST.LOBBY);
  }
  get state() { return this.fsm.name; }

  // учасники: люди + боти до total (людей може бути 0 — фон меню й автотести)
  start({ total = 100, humans = [] } = {}) {
    total = Math.max(1, Math.min(100, total | 0, Math.max(total, humans.length)));
    this.roster = [];
    humans.slice(0, total).forEach((h, i) => this.roster.push({ id: h.id || 'h' + i, name: h.name || 'Игрок', bot: false, skin: h.skin ?? Math.floor(this.rand() * 1e6), alive: true, pts: 0 }));
    for (let i = this.roster.length; i < total; i++)
      this.roster.push({ id: 'b' + i, name: NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + (Math.floor(i / NAMES.length) + 1) : ''), bot: true, skin: Math.floor(this.rand() * 1e6), alive: true, pts: 0 });
    this.match = matchMode(total); this.round = 0; this.winner = null;
    this.fsm.go(ST.MAP_PICK);
  }
  toLobby() { this.sim = null; this.fsm.go(ST.LOBBY); }

  pick() {
    const alive = this.roster.filter(r => r.alive), n = alive.length, m = this.match;
    const ph = m.mode === 'knockout' ? phase(n) : { key: m.mode, label: m.mode === 'solo' ? 'Забег' : `Раунд ${this.round + 1} из ${m.rounds}`, types: ['race'], out: n };
    const { map, fallback } = pickMap(this.pool, ph.types, n, this.rand);
    this.ph = ph; this.map = map;
    const sim = this.sim = new Sim(map, { seed: (this.seed + this.round * 7919) >>> 0, qualify: Math.min(ph.out, n) });
    // місця на старті: по центру, рядами; хто де — жеребом
    const order = alive.slice(); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const rows = Math.ceil(n / 25), cols = Math.ceil(n / rows), sp = sim.L.spawns; this.bots = [];
    order.forEach((r, k) => {
      const p = sim.add(r), s = sp[Math.floor(k / cols) * 25 + 12 - Math.floor(cols / 2) + (k % cols)] || sp[k];
      p.x = p.lx = s.x; p.z = p.lz = s.z; r.p = p;
      this.bots.push(r.bot ? makeBot(sim, p, sim.rand) : null);
    });
    this.on('map', { map, phase: ph, n, qualify: sim.qualify, round: this.round, mode: m.mode, fallback });
  }

  play(dt) {
    const sim = this.sim, t0 = perf();
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= K.DT && !sim.over) {
      this.acc -= K.DT;
      for (let i = 0; i < sim.players.length; i++) if (this.bots[i]) botThink(sim, sim.players[i], this.bots[i]);
      sim.step();
      // у грі на очки не чекаємо останніх вічно: після першого фінішу лишається пів хвилини
      if (this.match.mode === 'points' && sim.nFin === 1 && !this.capped) { this.capped = true; sim.time = Math.min(sim.time, sim.t + 30); }
    }
    this.simMs += (perf() - t0 - this.simMs) * 0.05;
    if (!this.hurry && sim.time - sim.t <= 15) { this.hurry = true; this.on('hurry'); }
    if (sim.over) this.fsm.go(ST.RESULTS);
  }

  results() {
    const sim = this.sim, order = sim.order(), m = this.match; this.capped = false;
    const rows = order.map((p, k) => ({ id: p.id, name: p.name, bot: p.bot, place: k + 1, done: p.done, time: p.done ? p.finT : null }));
    const by = id => this.roster.find(r => r.id === id);
    let passed = [], out = [];
    if (m.mode === 'points') {
      rows.forEach((r, k) => { r.add = POINTS[k] || 0; const e = by(r.id); e.pts += r.add; r.pts = e.pts; });
      passed = rows.map(r => r.id);
      if (this.round + 1 >= m.rounds) this.winner = this.roster.slice().sort((a, b) => b.pts - a.pts)[0];
    } else {
      passed = rows.slice(0, sim.qualify).map(r => r.id); out = rows.slice(sim.qualify).map(r => r.id);
      out.forEach(id => { by(id).alive = false; });
      if (this.ph.key === 'final' || m.mode === 'solo' || passed.length <= 1) this.winner = by(passed[0]);
    }
    this.on('results', { rows, passed, out, phase: this.ph, mode: m.mode, winner: this.winner, why: sim.why, time: sim.t });
  }

  update(dt) { this.fsm.update(dt); }
}
const perf = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
