// Перевірка «Толкучки» без браузера: повний матч ботів (за замовчуванням 100) — чи проходять рівень, скільки падають
// і скільки коштує один крок фізики.   node tools/knock-sim.mjs [гравців] [seed]
import { Game, ST } from '../public/knock/core/game.js';
import { race1 } from '../public/knock/core/levels/race1.js';
import { K } from '../public/knock/core/sim.js';

const total = +process.argv[2] || 100, seed = +process.argv[3] || 12345;
let steps = 0, ms = 0;
const g = new Game({ pool: [race1], seed, on: (e, d) => {
  if (e === 'map') console.log(`\n── ${d.phase.label}: ${d.map.name}, гравців ${d.n}, проходить ${d.qualify}${d.fallback ? ' (карта-заглушка)' : ''}`);
  if (e === 'results') {
    const s = g.sim, ps = s.players, fin = ps.filter(p => p.done);
    const lanes = {}; g.bots.forEach((b, i) => { if (b) { const l = lanes[b.lane] ||= { n: 0, fin: 0 }; l.n++; if (ps[i].done) l.fin++; } });
    console.log(`   час ${d.time.toFixed(1)} с (${d.why}); фінішували ${fin.length}; перший ${fin.length ? Math.min(...fin.map(p => p.finT)).toFixed(1) : '—'} с; ` +
      `падінь на гравця ${(ps.reduce((a, p) => a + p.falls, 0) / ps.length).toFixed(2)}, ударів ${(ps.reduce((a, p) => a + p.hits, 0) / ps.length).toFixed(2)}`);
    console.log('   лінії (стартували/фінішували): ' + Object.entries(lanes).map(([k, v]) => `${k} ${v.n}/${v.fin}`).join(', ') +
      `; найдальший із тих, хто не встиг: z=${Math.max(0, ...ps.filter(p => !p.done).map(p => p.z)).toFixed(0)}, найближчий: z=${Math.min(...ps.map(p => p.done ? 999 : p.z)).toFixed(0)}`);
    if (d.winner) console.log(`   ПЕРЕМОЖЕЦЬ: ${d.winner.name}`);
  }
} });
g.start({ total });
const t0 = performance.now();
for (let i = 0; i < 60 * 60 * 20 && !(g.state === ST.LOBBY); i++) {
  const a = performance.now(); g.update(K.DT); if (g.state === ST.PLAY) { ms += performance.now() - a; steps++; }
}
console.log(`\nкроків ${steps}, у середньому ${(ms / steps).toFixed(3)} мс на крок (${total} гравців на старті); весь матч порахувався за ${((performance.now() - t0) / 1000).toFixed(1)} с`);
