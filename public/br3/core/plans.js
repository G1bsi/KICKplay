/* core/plans.js — плани будинків літерами (клітинка 1,25 м): єдине джерело для стін, колізій, дверей, вікон, луту, шляхів ботів і світла (SPEC, розділ 6 і додаток D). Без DOM і THREE. */
import { furnish } from './furn.js';   // меблі, їхні колізії й місця для здобичі
export const Q = 1.25, FH = 3.0, TE = 0.14, TI = 0.07, SLAB = 0.2;   // клітинка, поверх, півтовщина зовнішньої та внутрішньої стіни, плита
const P = s => s.trim().split('\n').map(r => r.trim());
/* літери = кімнати; '.' надворі; '#' сходи нагору (належать кімнаті h або a); '_' отвір над сходами; '~' порожнеча всередині (другий світ): на межі з кімнатою — поруччя
   o: [поверх, x, z, бік N|E|S|W, тип]  D двері з полотном, O проріз без полотна, W вікно (лізуть), A ворота на всю ширину без полотна
   st: [поверх, x, z, n, dir]  сходи вздовж x у рядку z, n клітинок, dir +1 — підйом у бік +x */
const H3 = k => P(`aaaabbbbccccdddd
aaaabbbbccccdddd
aaaabbbbccccdddd
hhhhhhhhhhhhhhhh
${k === 0 ? 'hh###hhhhhhhhhhh' : k === 1 ? 'hh___hhhhh###hhh' : 'hhhhhhhhhh___hhh'}
eeeeffffggggiiii
eeeeffffggggiiii
eeeeffffggggiiii`);
export const PLAN = {
  hut:     { roof: 'g', f: [P(`aaaaa\naaaaa\naaaaa\naaaaa`)], o: [[0,2,3,'S','D'],[0,0,1,'W','W'],[0,4,1,'E','W'],[0,1,0,'N','W']] },
  garage:  { roof: 's', f: [P(`aaaa\naaaa\naaaa\naaaa\naaaa`)], o: [[0,1,4,'S','A'],[0,2,4,'S','A'],[0,2,0,'N','D'],[0,0,2,'W','W']] },
  cottage: { roof: 'g', f: [P(`aaaabbbb\naaaabbbb\naaaabbbb\nccccdddd\nccccdddd\nccccdddd`)],
    o: [[0,1,5,'S','D'],[0,6,0,'N','D'],[0,1,2,'S','O'],[0,3,1,'E','O'],[0,6,2,'S','D'],[0,3,4,'E','D'],[0,0,1,'W','W'],[0,2,0,'N','W'],[0,7,1,'E','W'],[0,7,4,'E','W'],[0,5,5,'S','W'],[0,0,4,'W','W']] },
  shop:    { roof: 'f', f: [P(`bbbbcccc\nbbbbcccc\nbbbbcccc\naaaaaaaa\naaaaaaaa\naaaaaaaa`)],
    o: [[0,3,5,'S','D'],[0,1,5,'S','W'],[0,5,5,'S','W'],[0,6,5,'S','W'],[0,0,4,'W','W'],[0,7,4,'E','W'],[0,1,2,'S','D'],[0,6,2,'S','D'],[0,3,1,'E','O'],[0,1,0,'N','D'],[0,6,0,'N','W'],[0,7,1,'E','W'],[0,0,1,'W','W']] },
  house2:  { roof: 'g', f: [P(`aaaabbbb\naaaabbbb\naaaabbbb\nhhhhhhhh\nhh###hhh\nccccdddd\nccccdddd\nccccdddd`), P(`eeeeffff\neeeeffff\neeeeffff\ngggggggg\ngg___ggg\niiiijjjj\niiiijjjj\niiiijjjj`)],
    st: [[0,2,4,3,1]], o: [[0,0,3,'W','D'],[0,7,3,'E','D'],[0,1,2,'S','O'],[0,6,2,'S','D'],[0,1,5,'N','D'],[0,6,5,'N','O'],[0,3,1,'E','D'],[0,3,6,'E','D'],[0,0,1,'W','W'],[0,1,0,'N','W'],[0,6,0,'N','W'],[0,7,1,'E','W'],[0,0,6,'W','W'],[0,1,7,'S','W'],[0,6,7,'S','W'],[0,7,6,'E','W'],
      [1,1,2,'S','D'],[1,6,2,'S','D'],[1,1,5,'N','D'],[1,6,5,'N','D'],[1,3,1,'E','O'],[1,3,6,'E','O'],[1,0,1,'W','W'],[1,1,0,'N','W'],[1,6,0,'N','W'],[1,7,1,'E','W'],[1,0,6,'W','W'],[1,1,7,'S','W'],[1,6,7,'S','W'],[1,7,6,'E','W'],[1,0,3,'W','W'],[1,7,3,'E','W']] },
  barrack: { roof: 'g', f: [P(`aaaabbbbccccdddd\naaaabbbbccccdddd\naaaabbbbccccdddd\nhhhhhhhhhhhhhhhh\nhhhhhhhhhhhhhhhh`)],
    o: [[0,0,3,'W','D'],[0,15,3,'E','D'],[0,7,4,'S','D'],[0,1,2,'S','D'],[0,5,2,'S','O'],[0,9,2,'S','D'],[0,13,2,'S','O'],[0,3,1,'E','O'],[0,7,1,'E','D'],[0,11,1,'E','O'],...[1,5,9,13].map(x => [0,x,0,'N','W']),...[2,5,10,13].map(x => [0,x,4,'S','W']),[0,0,1,'W','W'],[0,15,1,'E','W']] },
  block3:  { roof: 'f', f: [H3(0), H3(1), H3(2)], st: [[0,2,4,3,1],[1,10,4,3,-1]],
    o: [0,1,2].flatMap(k => [[k,0,3,'W',k ? 'W' : 'D'],[k,15,3,'E',k ? 'W' : 'D'],[k,1,2,'S','D'],[k,5,2,'S','O'],[k,9,2,'S','D'],[k,13,2,'S','O'],[k,1,5,'N','O'],[k,5,5,'N','D'],[k,9,5,'N','O'],[k,13,5,'N','D'],[k,3,1,'E','O'],[k,11,1,'E','O'],[k,3,6,'E','O'],[k,11,6,'E','O'],...[1,6,9,14].flatMap(x => [[k,x,0,'N','W'],[k,x,7,'S','W']]),[k,0,1,'W','W'],[k,0,6,'W','W'],[k,15,1,'E','W'],[k,15,6,'E','W']]) },
  barn:    { roof: 'g', f: [P(`aaaaaaaaaaaa\naaaaaaaaaaaa\naaaaaaaaaaaa\naaaaaaaaaaaa\naaaaaaaaaaaa\naaaaa###aaaa\naaaaaaaaaaaa`), P(`~~~~~~~~bbbb\n~~~~~~~~bbbb\n~~~~~~~~bbbb\n~~~~~~~~bbbb\n~~~~~~~~bbbb\n~~~~~___bbbb\n~~~~~~~~bbbb`)],
    st: [[0,5,5,3,1]], o: [[0,0,2,'W','A'],[0,0,3,'W','A'],[0,0,4,'W','A'],[0,11,2,'E','A'],[0,11,3,'E','A'],[0,11,4,'E','A'],[0,4,0,'N','D'],[0,2,6,'S','W'],[0,8,0,'N','W'],[1,11,3,'E','W'],[1,9,0,'N','W'],[1,9,6,'S','W']] },
  hall:    { roof: 'f', f: [P(`aaaaaaaaaaaaaaaabbbb\naaaaaaaaaaaaaaaabbbb\naaaaaaaaaaaaaaaabbbb\naaaaaaaaaaaaaaaabbbb\naaaaaaaaaaaaaaaabbbb\naaaaaaaaaaaaaaaacccc\naaaaaaaaaaaaaaaacccc\naaaaaaaaaaaaaaaacccc\naaaaaaaa###aaaaacccc\naaaaaaaaaaaaaaaacccc`), P(`~~~~~~~~~~~~~~ggdddd\n~~~~~~~~~~~~~~ggdddd\n~~~~~~~~~~~~~~ggdddd\n~~~~~~~~~~~~~~ggdddd\n~~~~~~~~~~~~~~ggdddd\n~~~~~~~~~~~~~~ggeeee\n~~~~~~~~~~~~~~ggeeee\n~~~~~~~~~~~~~~ggeeee\n~~~~~~~~___gggggeeee\n~~~~~~~~~~~~~~ggeeee`)],
    st: [[0,8,8,3,1]], o: [[0,0,4,'W','A'],[0,0,5,'W','A'],[0,0,6,'W','A'],[0,4,9,'S','A'],[0,5,9,'S','A'],[0,4,0,'N','D'],[0,15,2,'E','D'],[0,15,7,'E','D'],[0,17,4,'S','O'],[0,19,2,'E','D'],[0,17,0,'N','W'],[0,19,7,'E','W'],[0,17,9,'S','W'],[0,10,0,'N','W'],[0,13,9,'S','W'],[0,0,1,'W','W'],[1,15,2,'E','D'],[1,15,7,'E','D'],[1,17,4,'S','O'],[1,19,2,'E','W'],[1,17,0,'N','W'],[1,19,7,'E','W'],[1,17,9,'S','W'],[1,5,0,'N','W'],[1,9,0,'N','W']] },
};
const SIDE = { N: [0, -1, 'h', 0, 0], S: [0, 1, 'h', 0, 1], W: [-1, 0, 'v', 0, 0], E: [1, 0, 'v', 1, 0] };
/* коробки [cx,cy,cz,hx,hy,hz,kind]: 1 стіна, 2 плита, 3 дах-плита, 4 меблі, 5 поруччя, 6 сходи (сходинка-коробка для променів) */
export function expand(name) {
  const t = PLAN[name], D = t.f[0].length, W = t.f[0][0].length, B = [], ramps = [], open = [], nodes = [], ox = -W * Q / 2, oz = -D * Q / 2, NF = t.f.length;
  const at = (k, x, z) => { if (x < 0 || z < 0 || x >= W || z >= D) return '.'; const c = t.f[k][z][x]; if (c !== '#' && c !== '_') return c; for (const [a, b] of [[0, -1], [0, 1]]) { const q = t.f[k][z + b]?.[x]; if (q && q !== '#' && q !== '_' && q !== '.') return q; } return 'h'; };
  t.f.forEach((pl, k) => { const y0 = k * FH, H = FH - SLAB, op = new Map();
    for (const o of t.o) if (o[0] === k) { const s = SIDE[o[3]]; op.set(s[2] + (o[1] + s[3]) + ',' + (o[2] + s[4]), o[4]); open.push({ k, type: o[4], x: ox + (o[1] + .5 + s[0] * .5) * Q, z: oz + (o[2] + .5 + s[1] * .5) * Q, y: y0, dir: s[2], a: at(k, o[1], o[2]), b: at(k, o[1] + s[0], o[2] + s[1]), used: false }); }
    const kind = (a, b) => a === b ? 0 : (a === '~' && b !== '.') || (b === '~' && a !== '.') ? 5 : (a === '.' || b === '.') ? 1 : 2;
    const edge = (dir, l, m) => { const a = dir === 'h' ? at(k, m, l - 1) : at(k, l - 1, m), b = dir === 'h' ? at(k, m, l) : at(k, l, m), e = kind(a, b);
      if (e === 5 && dir === 'v') { const hole = x => x >= 0 && x < W && pl[m][x] === '_'; if (hole(l - 1) !== hole(l)) return 0; }   // торець сходів угорі відкритий: решту поручнів ставить цикл t.st
      return e; };
    const wall = (dir, a0, a1, line, lo, hi, th, e0, e1, kd) => { const c0 = a0 * Q - e0, c1 = a1 * Q + e1, c = (c0 + c1) / 2, h = (c1 - c0) / 2; if (dir === 'h') B.push([ox + c, y0 + (lo + hi) / 2, oz + line * Q, h, (hi - lo) / 2, th, kd]); else B.push([ox + line * Q, y0 + (lo + hi) / 2, oz + c, th, (hi - lo) / 2, h, kd]); };
    for (const dir of ['h', 'v']) { const L = dir === 'h' ? D : W, M = dir === 'h' ? W : D, X = dir === 'h' ? 'v' : 'h';
      const join = (l, m) => { let q = 0; for (const s of [l - 1, l]) { if (s < 0 || s >= (dir === 'h' ? D : W)) continue; const e = m >= 0 && m <= M ? edge(X, m, s) : 0; q = Math.max(q, e === 1 ? TE : e === 2 ? TI : 0); } return q; };
      for (let l = 0; l <= L; l++) { let run = -1, rt = 0; for (let m = 0; m <= M; m++) { const e = m < M ? edge(dir, l, m) : 0, o = e ? op.get(dir + (dir === 'h' ? m + ',' + l : l + ',' + m)) : null, solid = e && !o ? e : 0;
        if (run >= 0 && solid !== rt) { if (rt === 5) wall(dir, run, m, l, 0, 1.05, .04, 0, 0, 5); else wall(dir, run, m, l, 0, H, rt === 1 ? TE : TI, op.has(dir + (dir === 'h' ? (run - 1) + ',' + l : l + ',' + (run - 1))) ? 0 : join(l, run), o ? 0 : join(l, m), 1); run = -1; }
        if (solid && run < 0) { run = m; rt = solid; }
        const th = e === 1 ? TE : TI; if (o) { open.find(q => q.k === k && q.dir === dir && Math.abs((dir === 'h' ? q.z - oz : q.x - ox) - l * Q) < .01 && Math.abs((dir === 'h' ? q.x - ox : q.z - oz) - (m + .5) * Q) < .01).used = true; }
        if (o === 'D' || o === 'O') wall(dir, m, m + 1, l, 2.10, H, th, 0, 0, 1); if (o === 'W') { wall(dir, m, m + 1, l, 0, .92, th, 0, 0, 1); wall(dir, m, m + 1, l, 2.10, H, th, 0, 0, 1); } if (o === 'A') wall(dir, m, m + 1, l, 2.6, H, th, 0, 0, 1); } } }
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) { const c = pl[z][x]; if (c !== '_' && c !== '~' && c !== '.') nodes.push({ k, x: ox + (x + .5) * Q, z: oz + (z + .5) * Q, y: y0, r: at(k, x, z), cx: x, cz: z, st: c === '#' }); }
    // плита над поверхом: смугами по рядках (повз '_' і '~' верхнього поверху)
    const up = t.f[k + 1], ty = y0 + H + SLAB / 2; if (!up) B.push([0, ty, 0, W * Q / 2 + TE, SLAB / 2, D * Q / 2 + TE, 3]); else for (let z = 0; z < D; z++) { let r = -1; for (let x = 0; x <= W; x++) { const s = x < W && up[z][x] !== '_' && up[z][x] !== '~'; if (s && r < 0) r = x; if (!s && r >= 0) { B.push([ox + (r + x) / 2 * Q, ty, oz + (z + .5) * Q, (x - r) / 2 * Q, SLAB / 2, Q / 2, 2]); r = -1; } } }
    if (up) for (const q of [-1, 1]) { B.push([0, ty, q * D * Q / 2, W * Q / 2 + TE, SLAB / 2, TE, 1]); B.push([q * W * Q / 2, ty, 0, TE, SLAB / 2, D * Q / 2 + TE, 1]); }   // пояс між поверхами: без нього куля й погляд пролітали крізь стіну на висоті плити
    for (const [sk, sx, sz, n, dir] of t.st || []) if (sk === k) { ramps.push({ x0: ox + sx * Q, x1: ox + (sx + n) * Q, z0: oz + sz * Q, z1: oz + (sz + 1) * Q, y0, y1: y0 + FH, dir });
      const y1 = y0 + FH, X0 = ox + sx * Q, X1 = X0 + n * Q, zc = oz + (sz + .5) * Q; for (const s of [-1, 1]) { if (at(k + 1, sx, sz + s) !== '~' || 1) B.push([(X0 + X1) / 2, y1 + .525, zc + s * (Q / 2 + .0), n * Q / 2, .525, .04, 5]); } B.push([dir > 0 ? X0 : X1, y1 + .525, zc, .04, .525, Q / 2, 5]); } });
  const rooms = {}; for (const n of nodes) (rooms[n.k + n.r] ||= []).push(n);
  return furnish({ name, B, ramps, nodes, open, rooms, hw: W * Q / 2 + TE, hd: D * Q / 2 + TE, top: NF * FH, W, D, NF, letterAt: (k, x, z, raw) => raw ? t.f[k]?.[z]?.[x] ?? '.' : t.f[k] ? at(k, x, z) : '.' }, { Q, FH, TE, TI });
}
export function audit(name) { const e = expand(name), bad = []; for (const o of e.open) if (!o.used) bad.push('проріз не на стіні ' + JSON.stringify([o.k, o.x, o.z, o.type]));
  const ray = (a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; for (const q of e.B) { if (q[6] === 5 || q[6] === 4 && q[7] === 4) continue; let t0 = 0, t1 = 1, ok = true; for (let i = 0; i < 3; i++) { const p = a[i] - q[i], h = q[i + 3]; if (Math.abs(d[i]) < 1e-9) { if (Math.abs(p) > h) { ok = false; break; } continue; } let u = (-h - p) / d[i], v = (h - p) / d[i]; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 > t1) { ok = false; break; } } if (ok) return false; } return true; };
  let hidden = 0, pts = 0, area = 0; for (const k in e.rooms) { const R = e.rooms[k], xs = R.map(n => n.cx), zs = R.map(n => n.cz), w = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) + 1, fl = +k[0], r = k.slice(1); area += R.length * Q * Q; if (R.length < 9 && r !== 'g') bad.push(k + ' мала ' + R.length); if (w < 2) bad.push(k + ' вузька'); const ex = e.open.filter(o => o.k === fl && (o.a === r || o.b === r)); let n = ex.length; if (PLAN[name].f[fl].some((row, z) => [...row].some((c, x) => c === '~' && [[1,0],[-1,0],[0,1],[0,-1]].some(([a, b]) => e.nodes.some(q => q.k === fl && q.r === r && q.cx === x + a && q.cz === z + b))))) n++; if (e.ramps.length && (r === 'h' || r === 'g' || r === 'b' && name === 'barn')) n++; if (n < 2) bad.push(k + ' виходів ' + n);
    for (const q of R) { if (q.st || e.B.some(b => b[6] === 4 && Math.abs(b[0] - q.x) < b[3] + .3 && Math.abs(b[2] - q.z) < b[5] + .3 && Math.abs(b[1] - b[4] - q.y) < .3)) continue; pts++; if (!ex.some(o => ray([o.x, o.y + 1.5, o.z], [q.x, q.y + .35, q.z])) && !R.some(z => !z.st && Math.hypot(z.x - q.x, z.z - q.z) > 2 && ex.some(o => Math.hypot(o.x - z.x, o.z - z.z) < 1.3) && ray([z.x, z.y + 1.5, z.z], [q.x, q.y + .35, q.z]))) hidden++; } }
  // ширина прорізів: найвужче місце між коробками стін на висоті 1 м
  let minDoor = 9; for (const o of e.open) if (o.type !== 'W') { let lo = -9, hi = 9; for (const q of e.B) { if (q[6] !== 1 || q[1] - q[4] > o.y + 1 || q[1] + q[4] < o.y + 1) continue; const [u, hu, v, hv, U, V] = o.dir === 'h' ? [q[0], q[3], q[2], q[5], o.x, o.z] : [q[2], q[5], q[0], q[3], o.z, o.x]; if (Math.abs(v - V) > hv + .05) continue; if (u + hu <= U && u + hu > U + lo) lo = u + hu - U; if (u - hu >= U && u - hu < U + hi) hi = u - hu - U; } minDoor = Math.min(minDoor, hi - lo); }
  return { name, 'м': `${(e.W * Q).toFixed(2)}x${(e.D * Q).toFixed(2)}`, 'пов': e.NF, 'кімнат': Object.keys(e.rooms).length, 'коробок': e.B.length, 'вузлів': e.nodes.length, 'площа': Math.round(area), 'двері_м': +minDoor.toFixed(2), 'приховано': hidden + '/' + pts, bad }; }

export const TYPES = ['hut', 'garage', 'cottage', 'shop', 'house2', 'barrack', 'block3', 'barn', 'hall'];   // номер типу в map.bin
/* план із кешем; mir = 1 — дзеркало по x (двері й сходи теж) */
const CACHE = new Map();
export function plan(name, mir = 0) { const key = name + (mir ? '~' : ''); let e = CACHE.get(key); if (e) return e; e = expand(name); e.mir = mir ? 1 : 0; const t = PLAN[name];
  if (mir) { for (const b of e.B) b[0] = -b[0]; for (const r of e.ramps) { [r.x0, r.x1] = [-r.x1, -r.x0]; r.dir = -r.dir; } for (const n of e.nodes) { n.x = -n.x; n.cx = e.W - 1 - n.cx; } for (const o of e.open) o.x = -o.x; for (const L of [e.furn, e.points, e.look, e.mid]) for (const o of L) { o.x = -o.x; if (o.yaw !== undefined) o.yaw = -o.yaw; if (o.id) o.fx = 1 - o.fx; } const la = e.letterAt; e.letterAt = (k, x, z, raw) => la(k, e.W - 1 - x, z, raw); }
  e.letter = (k, cx, cz) => { if (k < 0 || k >= e.NF || cx < 0 || cz < 0 || cx >= e.W || cz >= e.D) return '.'; return t.f[k][cz][mir ? e.W - 1 - cx : cx]; };   // сира літера плану
  e.floorHere = (k, lx, lz) => { const c = e.letter(k, Math.floor(lx / Q + e.W / 2), Math.floor(lz / Q + e.D / 2)); return c !== '.' && c !== '_' && c !== '~'; };
  CACHE.set(key, e); return e; }
