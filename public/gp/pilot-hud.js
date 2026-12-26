/* ══════════════════════════════════════════════════════════════
   pilot-hud.js — приладова графіка того, хто їде сам (стилі — pilot-hud.css). Спокійніша за ефірну: водій дивиться на дорогу.

   createPilotHud(root, { T, n, laps, cast, you, touch, tGo? }) → { update(t, st), notice(text, kind), resize(), destroy() }
     st = { kind, car: {v, gear, rpm, S, lap, flg…}, order: [i…] (від першого до останнього), gapF, gapB, aheadI, behindI, best, last, cur, lit 0…5, go, cars: [{x, z, i, S?}…], wrong, help: {brake}, ping, fps?, left?, result?,
            ers 0…1 | null (заряд бусту), boost, out (вибув), watch (за ким дивимось) }; car.dF, car.dS, car.pull, car.dead — пошкодження
       result = { order: [i…], times: [с від нульового такту | null — за номером машини], bestI? };  cars[].S (необов'язково) — тоді розриви видно в усіх рядках, а не лише в сусідів
     tGo — мить старту в секундах того ж t (якщо не дали, запам'ятовуємо, коли st.go стало true): потрібна лише для часу гонки на фінішній картці
     notice kind: 'info' | 'good' | 'warn' | 'bad' | 'net' (слабкий зв'язок — маленька позначка під картою)
   Під великими пальцями (низ ліворуч 38 % × 45 %, праворуч 22 % × 45 %) нічого немає.  У DOM пишемо лише те, що змінилося; ніки — тільки textContent.
   ══════════════════════════════════════════════════════════════ */
import { teamColors } from './hud.js';
import { TEAMS } from './brands.js';

const cl = (x, a, b) => (x < a ? a : x > b ? b : x);
const el = (cls, par, txt, tag = 'div') => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; if (par) par.append(e); return e; };
const fTime = (x, d = 3) => { const p = 10 ** d, q = Math.round(x * p), m = Math.floor(q / p / 60), s = q / p - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(d); };
const good = x => x > 0 && x < Infinity, ROWS = 6;

export function createPilotHud(root, { T, n = 0, laps = 3, cast = [], you = 0, touch = false, tGo = null } = {}) {
  n = n || cast.length; const tc = teamColors(TEAMS), col = i => tc[cast[i] && cast[i].team] || '#9aa3ab', nick = i => String((cast[i] && cast[i].nick) || '—'), bot = i => !!(cast[i] && cast[i].bot), L = T.L;
  const H = el('ph' + (touch ? ' tch' : ''), root); H.lang = 'ru'; H.setAttribute('aria-hidden', 'true');
  const tx = (par, cls, tag = 'b', s = '') => { const e = el(cls, par, null, tag), q = document.createTextNode(s); e.append(q); return { e, q, s }; }, put = (o, s) => { if (o.s !== s) { o.s = s; o.q.data = s; } };
  const wp = e => ({ e, v: false }), tog = (o, v) => { v = !!v; if (o.v !== v) { o.v = v; o.e.classList.toggle('on', v); } }, cls = (o, c, v) => { v = !!v; if (o[c] !== v) { o[c] = v; o.e.classList.toggle(c, v); } };

  // ── ліворуч угорі: місце, коло, час і коротка таблиця ──
  const lf = el('ph-l', H), pl = el('ph-p', lf), pb = { e: el('ph-pb', pl) }; el('', pb.e, 'P', 'i'); const pN = tx(pb.e, ''); el('', pb.e, '/' + n, 'i'); const pr = { e: el('ph-pr', pl) }, lapT = tx(pr.e, ''), curT = tx(pr.e, '', 'i');
  const rows = Array.from({ length: Math.min(ROWS, n) }, () => { const e = el('ph-r', lf), p = tx(e, ''); const br = el('', e, null, 'i'), nk = el('nk', e, null, 'span'), v = tx(e, '', 'em'); return { e, p, br, nk, v, i: -1, me: false }; });
  const pt = { e: el('ph-t', lf) }, pv = ['ЛУЧШИЙ КРУГ', 'ПРЕДЫДУЩИЙ', 'СЕЙЧАС'].map(q => { const e = el('', pt.e); el('', e, q, 'i'); return tx(e, ''); });   // практика: замість таблиці — свої часи
  // ── праворуч угорі: карта, зв'язок ──
  const rt = el('ph-m', H), cv = document.createElement('canvas'), cx = cv.getContext('2d'), bg = document.createElement('canvas'); rt.append(bg, cv); const net = wp(el('ph-net', H, 'Слабая связь'));
  // ── низ посередині: швидкість, передача, оберти, допомога з гальмом ──
  const sp = el('ph-s', H), hb = wp(el('ph-hb', sp, 'ТОРМОЗ')), rv = el('ph-rv', sp), rc = el('', rv, null, 'i'), sv = tx(sp, 'v'), su = el('', sp, 'км/ч', 'i'), sg = tx(sp, 'g'); let rx = -1, ex = -1, dk = '';
  const eb = { e: el('ph-eb', sp) }, ec = el('', eb.e, null, 'i'); el('', eb.e, 'БУСТ', 'b');
  // схема машини: з'являється, коли щось зламано; червоніє те, що пошкоджено
  const dm = wp(el('ph-dm', H)); dm.e.innerHTML = '<svg viewBox="0 0 40 84"><path data-k="wl" d="M4 5h15v7H4z"/><path data-k="wr" d="M21 5h15v7H21z"/><path d="M17 13h6l3 26 4 10v16l-5 9H15l-5-9V49l4-10zM8 75h24v5H8z"/><path data-k="fl" d="M3 18h8v16H3z"/><path data-k="fr" d="M29 18h8v16h-8z"/><path data-k="rl" d="M2 55h9v18H2z"/><path data-k="rr" d="M29 55h9v18h-9z"/></svg>'; const dp = {}; for (const q of dm.e.querySelectorAll('[data-k]')) dp[q.dataset.k] = q; const hue = x => x < 0.08 ? '#c9d0d5' : x < 0.4 ? '#f3c623' : x < 0.75 ? '#ff8a1f' : '#ff2a1c';
  const wt = wp(el('ph-wt', H)), wtN = tx(wt.e, ''); el('', wt.e, touch ? 'коснись экрана: другая машина' : '← →  другая машина', 'i');
  // ── середина вгорі: повідомлення, світлофор, «ВПЕРЁД!», «РАЗВЕРНИСЬ» ──
  const top = el('ph-c', H), nt = wp(el('ph-nt', top)), nT = tx(nt.e, ''), lp = wp(el('ph-lp', top)), lL = tx(lp.e, '', 'i'), lV = tx(lp.e, ''), lD = tx(lp.e, '', 'em'); const mid = el('ph-k', H), lt = wp(el('ph-lt', mid)), lamp = [0, 1, 2, 3, 4].map(() => wp(el('', lt.e, null, 'i'))), go = wp(el('ph-go d', mid, 'ВПЕРЁД!')), wr = wp(el('ph-wr', mid)); wr.e.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 21V9a5.500 5.500 0 0 1 11 0v5h3.500L16 20.500 10.500 14H14V9a1.500 1.500 0 0 0-3 0v12z"/></svg>'; el('', wr.e, 'РАЗВЕРНИСЬ', 'b');
  // ── фінішна картка ──
  const fc = wp(el('ph-f', H)); el('ph-ck', fc.e); const fH = tx(fc.e, 'd h'), fb = el('b', fc.e), fP = tx(fb, 'p d'), fi = el('', fb), fS = [0, 1, 2].map(() => { const e = el('', fi); return { e, a: tx(e, '', 'i'), b: tx(e, '') }; });

  // ═══ розмір: на телефоні все помітно більше відносно екрана, ніж на моніторі ═══
  let u = 1, W = 0, Hh = 0, M = null, clk = 0, last = 0, dead = false;
  function resize() {
    W = H.clientWidth || innerWidth; Hh = H.clientHeight || innerHeight; if (!W || !Hh) return; u = Math.min(Hh / 360, 0.495 + 0.001348 * Hh, W / 600); H.style.setProperty('--u', u.toFixed(4) + 'px'); const d = Math.min(2, devicePixelRatio || 1), w = 150 * u, h = 62 * u, b = T.bounds, k = Math.min((w - 18 * u) / (b.x1 - b.x0), (h - 16 * u) / (b.z1 - b.z0));
    for (const c of [cv, bg]) { c.width = Math.round(w * d); c.height = Math.round(h * d); } M = { d, k, ox: w / 2 - (b.x0 + b.x1) / 2 * k, oz: h / 2 - (b.z0 + b.z1) / 2 * k }; const c = bg.getContext('2d'); c.scale(d, d); c.lineJoin = 'round'; c.beginPath(); for (let i = 0; i < T.N; i += 4) c.lineTo(M.ox + T.x[i] * k, M.oz + T.z[i] * k); c.closePath(); c.strokeStyle = '#8f979e'; c.lineWidth = 2 * u; c.stroke();
    c.translate(M.ox + T.x[0] * k, M.oz + T.z[0] * k); c.rotate(Math.atan2(T.tz[0], T.tx[0])); c.fillStyle = '#f4f6f7'; c.fillRect(-u, -5 * u, 2 * u, 10 * u); mt = -9;
  }
  function map(cars) {
    if (!M) return; cx.setTransform(M.d, 0, 0, M.d, 0, 0); cx.clearRect(0, 0, 151 * u, 63 * u); let me = null; const dot = (c, r, a, b, w) => { const x = M.ox + c.x * M.k, y = M.oz + c.z * M.k; cx.fillStyle = b; cx.beginPath(); cx.arc(x, y, (r + w) * u, 0, 6.2832); cx.fill(); cx.fillStyle = a; cx.beginPath(); cx.arc(x, y, r * u, 0, 6.2832); cx.fill(); };
    for (const c of cars) if (c.i === you) me = c; else dot(c, 2.3, '#c9d0d5', '#15181b', 0.8); if (me) dot(me, 3.6, accent, '#ffffff', 1.6);
  }

  // ═══ таблиця: лідер, двоє попереду, ти, двоє позаду — завжди однакова кількість рядків ═══
  const SG = new Float64Array(n), sees = new Uint8Array(n); let outAt = 0, rowsAt = -9, pos = -1, flash = null;
  function table(st, p, race) {
    const O = st.order, m = rows.length, w = Math.min(n, 5), a = cl(p - 2, 0, n - w), v = Math.max(18, st.car.v || 0); sees.fill(0); if (st.cars) for (const c of st.cars) if (c.S === c.S && c.S != null) { SG[c.i] = c.S; sees[c.i] = 1; } if (st.car.S != null) { SG[you] = st.car.S; sees[you] = 1; }
    for (let k = 0; k < m; k++) { const q = a > 0 && m > w ? (k ? a + k - 1 : 0) : a + k, i = O[q], r = rows[k]; if (i == null) continue; if (r.i !== i) { r.i = i; r.nk.textContent = nick(i); r.nk.classList.toggle('x', nick(i).length > 13); r.br.style.background = col(i); cls(r, 'me', i === you); } cls(r, 'cut', k === 1 && a > 1); put(r.p, '' + (q + 1));
      let g = null; if (race && i !== you) { if (i === st.aheadI && st.gapF != null) g = st.gapF; else if (i === st.behindI && st.gapB != null) g = -st.gapB; else if (sees[i] && sees[you]) g = (SG[i] - SG[you]) / v; } put(r.v, g == null ? '' : (g > 0 ? '+' : '−') + (Math.abs(g) < 99.95 ? Math.abs(g).toFixed(1) : '99')); }
  }

  // ═══ повідомлення ═══
  const TTL = { info: 2.6, good: 3, warn: 3, bad: 3.4 }; let nEnd = 0, netEnd = 0, lpEnd = 0, prev = null, lastLap = false, goAt = -1, go0 = tGo, bad = 0, helpT = 0, mt = -9, spT = -9, accent = '#53fc18', cardK = '';
  function notice(text, kind = 'info') { if (dead) return; if (kind === 'net') { netEnd = clk + 3; return; } if (!TTL[kind]) kind = 'info'; put(nT, String(text)); nt.e.className = 'ph-nt ' + kind + (nt.v ? ' on' : ''); nEnd = clk + TTL[kind]; tog(nt, true); }
  function lapDone(st, lap) { const x = st.last, b = prev; lpEnd = clk + 4; const rec = good(st.best) && x <= st.best + 1e-4, all = good(st.top) && x <= st.top + 1e-4; put(lL, all ? 'ЛУЧШИЙ КРУГ ЗАЕЗДА' : rec && b != null ? 'ТВОЙ ЛУЧШИЙ КРУГ' : 'КРУГ ' + Math.max(1, lap - 1)); put(lV, fTime(x)); put(lD, rec || !good(st.best) ? '' : '+' + (x - st.best).toFixed(3)); lp.e.className = 'ph-lp' + (all ? ' all' : rec ? ' rec' : '') + (lp.v ? ' on' : ''); tog(lp, true); }

  // ═══ фініш ═══
  function card(st, p) {   // без result — попередня: місце вже відоме, підсумок ще їде
    const R = st.result, O = R && R.order || st.order, win = (R && R.winner !== undefined ? R.winner : O.find(i => !bot(i))) ?? O[0], q = Math.max(0, O.indexOf(you)), won = win === you, gone = !!st.out && !good(R && R.times ? R.times[you] : null), my = R && R.times ? R.times[you] : null, k = [!!R, q, won, my].join(); if (k === cardK) return; cardK = k; const tw = R && R.times && O.length ? R.times[O[0]] : null, line = (j, a, b) => { fS[j].e.style.display = a ? '' : 'none'; put(fS[j].a, a || ''); put(fS[j].b, b || ''); };
    fc.e.classList.toggle('won', won && !!R); fc.e.classList.toggle('dnf', !!R && !won && !good(my)); put(fH, R ? (won ? 'ТЫ ВЫИГРАЛ!' : good(my) ? 'ФИНИШ' : gone ? 'ТЫ ВЫБЫЛ' : 'НЕ ФИНИШИРОВАЛ') : won ? 'ТЫ ПЕРВЫЙ!' : 'ФИНИШ'); put(fP, (q + 1) + '-е'); if (!R) { line(0, 'место из ' + n); line(1, 'ждём остальных'); line(2); return; }
    line(0, 'место из ' + n); line(1, good(my) ? (go0 != null ? 'время' : '') : '', good(my) && go0 != null ? fTime(my - go0) : ''); if (won && gone) { line(1, 'проехал дальше всех людей'); line(2, 'боты приз не получают'); } else if (won && q) line(2, 'боты приз не получают'); else if (won) line(2, R.bestI === you ? 'лучший круг' : '', R.bestI === you && good(st.best) ? fTime(st.best) : ''); else line(2, 'победил', nick(win) + (good(my) && good(tw) && q ? '  +' + (my - tw).toFixed(3) : ''));
  }

  function outCard(st, p) { const k = 'out' + p; if (k === cardK) return; cardK = k; const line = (j, a, b) => { fS[j].e.style.display = a ? '' : 'none'; put(fS[j].a, a || ''); put(fS[j].b, b || ''); }; fc.e.classList.remove('won'); fc.e.classList.add('dnf'); put(fH, 'ТЫ ВЫБЫЛ'); put(fP, (p + 1) + '-е'); line(0, 'место из ' + n); line(1, 'гонка продолжается'); line(2); }
  // ═══ кадр ═══
  function update(t, st) {
    if (dead || !st || !st.car) return; const now = performance.now() / 1000; clk += last ? Math.min(0.25, now - last) : 0; last = now; const c = st.car, race = st.kind !== 'practice', O = st.order || [], lap = cl(c.lap || 1, 1, laps), fin = race && !!((c.flg & 32) || st.result); let p = O.indexOf(you); if (p < 0) p = 0;
    if (p !== pos) { put(pN, '' + (p + 1)); if (pos >= 0 && (!race || go.v || st.go)) { if (flash) flash.cancel(); flash = pb.e.animate([{ background: p < pos ? accent : '#d8382b' }, { background: p < pos ? accent : '#d8382b', offset: 0.45 }, {}], 900); } pos = p; rowsAt = -9; }
    if (clk - rowsAt >= 0.25) { rowsAt = clk; if (race && O.length) table(st, p, st.go && !fin); if (race) { put(lapT, 'КРУГ ' + lap + '/' + laps); cls(pr, 'fin', lap === laps && laps > 1); } else { put(lapT, 'ПРАКТИКА'); put(pv[0], good(st.best) ? fTime(st.best) : '—'); put(pv[1], good(st.last) ? fTime(st.last) : '—'); } H.classList.toggle('prac', !race); }
    if (clk - spT >= 0.085) { spT = clk; put(sv, '' + Math.round(Math.abs(c.v || 0) * 3.6)); put(sg, c.gear > 0 ? '' + c.gear : c.gear < 0 ? 'R' : 'N'); const s = fin ? '' : race ? (good(st.cur) ? fTime(st.cur, 1) : '') : st.left != null ? 'ещё ' + fTime(Math.max(0, Math.ceil(st.left)), 0) : ''; put(curT, s); if (!race) put(pv[2], good(st.cur) ? fTime(st.cur, 1) : '—'); }
    { const e = st.ers == null ? 1 : st.ers; if (Math.abs(e - ex) > 0.008) { ex = e; ec.style.transform = 'scaleX(' + e.toFixed(3) + ')'; cls(eb, 'low', e < 0.05); } cls(eb, 'go', st.boost); const f = c.dF || 0, q = c.dS || 0, k = [f.toFixed(1), q.toFixed(1), c.pull].join(); if (k !== dk) { dk = k; const L = c.pull > 0; dp.wl.style.fill = hue(L || f > 0.8 ? f : f * 0.5); dp.wr.style.fill = hue(!L || f > 0.8 ? f : f * 0.5); dp.fl.style.fill = hue(L ? q : 0); dp.fr.style.fill = hue(L ? 0 : q); dp.rl.style.fill = hue(L ? q * 0.6 : 0); dp.rr.style.fill = hue(L ? 0 : q * 0.6); } tog(dm, (f > 0.08 || q > 0.08) && !fin && !st.watch); }
    const x = 1 - cl(c.rpm || 0, 0, 1); if (Math.abs(x - rx) > 0.012) { rx = x; rc.style.transform = 'scaleX(' + x.toFixed(3) + ')'; }
    { const h = st.help && st.help.brake || 0; if (h > 0.12) helpT = clk + 0.25; tog(hb, helpT > clk && !fin); }
    // старт
    const lit = race && !st.go ? st.lit || 0 : 0; tog(lt, race && !st.go && lit > 0); for (let k = 0; k < 5; k++) tog(lamp[k], k < lit); if (st.go && race) { if (goAt < 0) { goAt = (tGo != null ? t - tGo < 1 : pos >= 0 && lap <= 1 && (c.S == null || c.S < 40)) ? clk : -99; if (go0 == null && goAt >= 0) go0 = t; } } else goAt = -1; tog(go, goAt >= 0 && clk - goAt < 1.3);
    if (race && !lastLap && lap === laps && laps > 1 && !fin && st.go) { lastLap = true; notice('ПОСЛЕДНИЙ КРУГ', 'good'); }
    if (good(st.last) && st.last !== prev) { if (!fin) lapDone(st, c.lap || 1); prev = st.last; }
    tog(wr, st.wrong && !fin); tog(nt, clk < nEnd && !fin); tog(lp, clk < lpEnd && !fin && !(nt.v && clk < nEnd && Hh < 330));
    { const g = st.ping; if (g > 300) bad = Math.min(2, bad + 0.02); else if (!(g > 200)) bad = Math.max(0, bad - 0.02); tog(net, clk < netEnd || bad > (net.v ? 0.4 : 1.2)); }
    const out = !!st.out; H.classList.toggle('out', out); tog(wt, !!st.watch && !st.result); if (st.watch) put(wtN, st.watch); if (fin) card(st, p); else if (out) { outCard(st, p); if (!outAt) outAt = clk; } else outAt = 0; tog(fc, fin || (out && clk - outAt > 0.8 && clk - outAt < 5)); if (st.cars && clk - mt >= 0.066) { mt = clk; map(st.cars); }
  }

  const theme = () => { accent = getComputedStyle(H).getPropertyValue('--ac').trim() || accent; }, mo = new MutationObserver(theme); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-plat', 'class'] }); const ro = new ResizeObserver(() => { if (H.clientWidth !== W || H.clientHeight !== Hh) resize(); }); ro.observe(H); resize(); theme();
  return { update, notice, resize, el: H, destroy() { dead = true; mo.disconnect(); ro.disconnect(); H.remove(); } };
}
