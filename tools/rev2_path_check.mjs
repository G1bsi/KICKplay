/* tools/rev2_path_check.mjs — чи не проходить патрон крізь метал: на вході в камору і після пострілу, коли він іде вперед каналом камори й ствола. Рухає СПРАВЖНЮ сцену (stage.js) кроками по 5 мс і щокроку міряє
   відстань від тіла патрона (циліндр із фланцем, куля звужується) до поверхні револьвера: трикутники gun.glb, посіяні точками через 0,1 см,
   у тих самих положеннях, що й на екрані (віддача, курок, спуск, барабан, кран), до підставки й сусідніх патронів.
     node tools/rev2_path_check.mjs [--guns 1|2] [--rounds 3]      від'ємне число — ріже метал */
import { serve } from './rev2_stage_shot.mjs'; import { launch } from './br3_cdp.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; }, only = opt('guns', ''), ROUNDS = +opt('rounds', 3);

async function inPage(N, ROUNDS) {
  const G = await import('/assets/revolver2/gl.js'), J = await (await fetch('/assets/revolver2/gun.json')).json(), M = G.glb(await (await fetch('/assets/revolver2/gun.glb')).arrayBuffer()), S = window.S, STEP = .1, TY = J.butt[1];
  // точки поверхні кожної частини
  const PARTS = { FRAME: [], CRANE: [], CYL: [], STAR: [], HAMMER: [], TRIGGER: [] }, known = n => { for (let d = n; d; d = M.nodes[d.parent]) { const k = (d.name || '').replace(/_.*$/, ''); if (PARTS[k]) return k; if (k === 'ROUND' || k === 'CASE') return null; } return null; };
  for (const n of Object.values(M.nodes)) { const k = n.prims.length && known(n); if (!k) continue; for (const p of n.prims) { const w = n.world, P = p.pos, I = p.idx, v = i => [w[0] * P[i * 3] + w[4] * P[i * 3 + 1] + w[8] * P[i * 3 + 2] + w[12], w[1] * P[i * 3] + w[5] * P[i * 3 + 1] + w[9] * P[i * 3 + 2] + w[13], w[2] * P[i * 3] + w[6] * P[i * 3 + 1] + w[10] * P[i * 3 + 2] + w[14]];
    for (let t = 0; t < I.length; t += 3) { const A = v(I[t]), B = v(I[t + 1]), C = v(I[t + 2]), L = Math.max(Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]), Math.hypot(C[0] - B[0], C[1] - B[1], C[2] - B[2]), Math.hypot(A[0] - C[0], A[1] - C[1], A[2] - C[2])), m = Math.max(1, Math.ceil(L / STEP)); for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) { const e = i / m, f = j / m, g = 1 - e - f; PARTS[k].push(A[0] * e + B[0] * f + C[0] * g, A[1] * e + B[1] * f + C[1] * g, A[2] * e + B[2] * f + C[2] * g); } } } }
  // підставка: стрижень, основа
  const rest = J.rest, st = []; for (let y = TY + .5; y < rest[1] - .4; y += .1) for (let q = 0; q < 8; q++) st.push(rest[0] + .2 * Math.cos(q * .785), y, .2 * Math.sin(q * .785)); for (let r = .3; r <= 2.05; r += .1) for (let q = 0; q < 40; q++) st.push(rest[0] + r * Math.cos(q * .157), TY + .5 - .33 * (r / 2.05) ** 3, r * Math.sin(q * .157)); PARTS.STAND = st;
  for (const k in PARTS) PARTS[k] = Float32Array.from(PARTS[k]);
  const lay = []; for (let x = 0; x <= J.round.caseL; x += .12) for (let q = 0; q < 24; q++) lay.push(x, J.caseR * Math.cos(q * .2618), J.caseR * Math.sin(q * .2618)); const LAY = Float32Array.from(lay);
  const { mul, rotZ } = G, inv = m => { const o = new Float32Array(16); for (let j = 0; j < 3; j++) { const q = m[j * 4] ** 2 + m[j * 4 + 1] ** 2 + m[j * 4 + 2] ** 2; for (let i = 0; i < 3; i++) o[i * 4 + j] = m[j * 4 + i] / q; }   /* після пострілу патрон вужчий — масштаб теж обертаємо */ for (let j = 0; j < 3; j++) o[12 + j] = -(o[j] * m[12] + o[4 + j] * m[13] + o[8 + j] * m[14]); o[15] = 1; return o; };
  const bones = g => { const H = J.hammer, ha = H.rest + (H.cocked - H.rest) * g.ham, h = rotZ(new Float32Array(16), ha, H.pin[0], H.pin[1]), tr = rotZ(new Float32Array(16), J.trigger.max * g.trig, J.trigger.pin[0], J.trigger.pin[1]); return { FRAME: g.m, CRANE: g.cr, CYL: g.cyl, STAR: g.cyl, HAMMER: mul(new Float32Array(16), g.m, h), TRIGGER: mul(new Float32Array(16), g.m, tr), STAND: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }; };
  // відстань від точки до тіла: L — довжина, live — із кулею (звужується від шийки до кінчика)
  const sdf = (x, y, z, live) => { const r = Math.hypot(y, z), box = (x0, x1, R) => { const dx = Math.max(x0 - x, x - x1), dr = r - R; return Math.min(Math.max(dx, dr), 0) + Math.hypot(Math.max(dx, 0), Math.max(dr, 0)); }; let d = Math.min(box(0, J.round.rimT, J.headR), box(0, J.round.caseL, J.caseR)); if (live) { const u = (x - J.round.caseL) / (J.round.length - J.round.caseL); d = Math.min(d, box(J.round.caseL, J.round.caseL + .5, .6), box(J.round.caseL + .5, J.round.length - .25, .46 - .16 * Math.max(0, u - .5)), box(J.round.length - .3, J.round.length, .2)); } return d; };
  const near = (m, part, pm, live, skip) => { const I = mul(new Float32Array(16), inv(m), pm), P = PARTS[part] || LAY; let best = 9; for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; const X = I[0] * x + I[4] * y + I[8] * z + I[12]; if (X < -2 || X > 6.6) continue; const Y = I[1] * x + I[5] * y + I[9] * z + I[13]; if (Y > 2.8 || Y < -2.8) continue; const Z = I[2] * x + I[6] * y + I[10] * z + I[14]; if (Z > 2.8 || Z < -2.8) continue; if (skip && skip(x, y, z)) continue; const d = sdf(X, Y, Z, live); if (d < best) best = d; } return best; };
  const out = [], res = (o, part, d, t) => { if (!(part in o) || d < o[part][0]) o[part] = [d, t]; };
  const step = dt => S.frame(dt), wait = (s, f) => { const n = Math.round(s / .005); for (let i = 1; i <= n; i++) { if (f) f(i / n); step(.005); } };
  S.setGuns(N); S.camera('main', 0); S.light('on', 0); S.force = true;
  for (let k = 0; k < N; k++) for (let rd = 0; rd < ROUNDS; rd++) {
    const g = S.gun(k), W = S.W[k]; g.reset(); wait(.02);
    // ── заряджання: барабан відкинутий, патрони один за одним ──
    g.crane(1); g.hammer(.4); wait(.05);
    for (let i = 0; i < 6; i++) { const o = {}, c = W.ch[i], hole = (x, y, z) => Math.hypot(y - J.RC * Math.cos(i * Math.PI / 3), z - J.RC * Math.sin(i * Math.PI / 3)) < J.headR + .12; g.round(i, true); g.seat(i, 0); let t = 0;
      wait(.3, q => { g.seat(i, q < .55 ? .72 * (q / .55 < .5 ? 2 * (q / .55) ** 2 : 1 - 2 * (1 - q / .55) ** 2) : .72 + .28 * ((q - .55) / .45) ** 1.7); });
      g.seat(i, 0); g.round(i, false); step(.005); g.round(i, true); g.seat(i, 0);
      wait(.3, q => { if (t) { const B = bones(W); for (const p of ['FRAME', 'CRANE', 'HAMMER', 'TRIGGER', 'STAND']) res(o, p, near(c.m, p, B[p], true), t); res(o, 'CYL', near(c.m, 'CYL', B.CYL, true, hole), t); for (const e of W.ch) if (e !== c && e.st) { const d = near(c.m, 'x', e.m, true); res(o, 'сусід', d, t); }
        const b = inv(W.cyl), L = mul(new Float32Array(16), b, c.m), tip = [L[12] + L[0] * J.len, L[13] + L[1] * J.len, L[14] + L[2] * J.len], cy = J.RC * Math.cos(i * Math.PI / 3), cz = J.RC * Math.sin(i * Math.PI / 3), ent = -(L[12] - .17) / (L[0] || 1); if (tip[0] > .17 && ent < J.len) { const e = Math.hypot(L[13] + L[1] * ent - cy, L[14] + L[2] * ent - cz), rr = ent < J.round.caseL ? J.caseR : ent < J.round.caseL + .5 ? .6 : .3; res(o, 'край камори', .66 - rr - e, t); } }
        g.seat(i, q < .55 ? .72 * (q / .55 < .5 ? 2 * (q / .55) ** 2 : 1 - 2 * (1 - q / .55) ** 2) : .72 + .28 * ((q - .55) / .45) ** 1.7); t += .005; });
      g.seat(i, 1); step(.005); if (!rd) out.push({ what: 'заряд', N, k, i, o }); }
    wait(.3, q => g.crane(1 - q)); g.crane(0); wait(.1);
    // ── п'ять пострілів: курок падає, зброю підкидає, патрон іде вперед, доки не зникне в стволі ──
    for (let n = 0; n < 5; n++) { const id = (n * [1, 5][rd % 2] + rd) % 6, ch = W.ch[id], o = {}; let t = 0, deep = 0; g.spin(-id * Math.PI / 3); g.hammer(1); wait(.1); g.hammer(-.2); g.trigger(1); g.fire(id);
      for (let s = 0; s < 200 && ch.st; s++) { step(.005); t += .005; if (!ch.st) break; const B = bones(W); for (const p of ['FRAME', 'CRANE', 'CYL', 'STAR', 'HAMMER', 'TRIGGER', 'STAND']) res(o, p, near(ch.m, p, B[p], true), t); for (const e of W.ch) if (e !== ch && e.st) res(o, 'сусід', near(ch.m, 'x', e.m, true), t); deep = mul(new Float32Array(16), inv(W.m), ch.m)[12]; }
      g.trigger(0); g.hammer(0); wait(.7); out.push({ what: 'постріл', N, k, i: id, n, o, gone: ch.st ? 9 : t, deep }); }
  }
  return out;
}
const s = await serve(), b = await launch({ w: 1600, h: 900 }); let bad = 0;
try { for (const N of only ? [+only] : [1, 2]) { await b.goto('http://127.0.0.1:' + s.port + '/dev?set=a&assets=0&gun=pub&cam=main&guns=' + N, 'window.READY', 40000); const R = await b.eval('await (' + inPage.toString() + ')(' + N + ',' + ROUNDS + ')'), all = {};
  for (const r of R) { const key = r.what; all[key] = all[key] || {}; for (const p in r.o) if (!(p in all[key]) || r.o[p][0] < all[key][p][0]) all[key][p] = [...r.o[p], 'k' + r.k + ' i' + r.i + (r.n !== undefined ? ' №' + r.n : '')]; if (r.gone !== undefined) { all[key].gone = Math.max(all[key].gone || 0, r.gone); all[key].deep = Math.min(all[key].deep ?? 99, r.deep); } }
  for (const w in all) { console.log('── ' + N + ' рев. · ' + w + (all[w].gone ? ' · зник за ' + all[w].gone.toFixed(2) + ' с, на глибині ' + all[w].deep.toFixed(1) + ' см' : '')); for (const p in all[w]) if (Array.isArray(all[w][p])) { const [d, t, who] = all[w][p], lim = p === 'HAMMER' && w === 'постріл' ? -.03 : p === 'STAR' || p === 'сусід' || p === 'край камори' ? -.03 : 0, no = d < lim;   /* бойок торкається капсуля — це і є удар */
      if (no) bad++; console.log((no ? '  РІЖЕ ' : '  ok   ') + p.padEnd(12) + (d >= 9 ? 'далеко' : d.toFixed(2) + ' см') + '   t=' + t.toFixed(3) + '  ' + who); } if (all[w].gone && (all[w].gone > .32 || all[w].deep < 10)) bad++; } } } catch (e) { bad = 1; console.log('ПОМИЛКА', e.message.slice(0, 1500)); }
if (b.logs.some(x => /EXCEPTION|GL_|INVALID/.test(x))) console.log(b.logs.slice(0, 5).join('\n').slice(0, 1500));
await b.close(); s.close(); console.log(bad ? 'НЕ ПРОЙДЕНО: ' + bad : 'УСЕ ПРОЙДЕНО'); process.exit(bad ? 1 : 0);
