/* ══════════════════════════════════════════════════════════════
   hud.js — телевізійна графіка гонки: DOM/CSS поверх WebGL (стилі — hud.css), полотно 2D — лише мінікарта.

   createHud(root, { T, rec, pilots, teams, laps, pool, brand? }) → { update(t, view), cast(pilots), resize(), destroy() }
     view = { focus: машина на камері або −1, cam: 'onboard'|'rear'|…, slow: bool, — далі необов'язкове (назви — як у director.at):
              other?: друга машина в кадрі — підказка для плашки битви,  results?: bool — підсумки за командою, а не за часом (плита закриває кадр через 0,52…0,78 с після true),
              replay?: bool — показуємо минуле: таблиця, годинник і повідомлення лишаються «наживо», підпис, битва, телеметрія й карта — за картинкою,
              telemetry?: bool — примусово показати/сховати телеметрію (інакше — за назвою камери) }
     cast(pilots) — склад змінився на ходу (місце дісталося іншому або боту);  pilots[i].bot — позначка «БОТ».
   Запис буває готовий (усе відомо наперед) і живий: rec.live === true — frames, events, finishT, best, lapBest ростуть під час гонки, наприкінці over = true.
   Живу картинку показують на кілька секунд пізніше за дані, тому прапор, фінішерів, переможця й найкращі кола беремо лише ті, що вже сталися НА ЕКРАНІ (мить z), — код для обох видів один.
   Приз розігрують люди: переможець — перша машина без bot.  rec.order (необов'язково) — повний підсумок сервера разом із тими, хто не доїхав; без нього решта — за відстанню.
   rec.kind === 'practice' — вільна практика: таблиця найкращих кіл rec.lapBest[i] (Infinity — ще немає); без решітки, світлофора, розривів, прапора й підсумків.
   Усе, що можна, виводиться прямо з часу t (таблиця, круг, фаза показу), тому стрибок у часі просто «доганяє» стан;
   пам'ять мають лише черга повідомлень і стрілки. Тривалість плашок — за справжнім годинником (у сповільненні вони не розтягуються).
   Розміри — у «пікселях полотна 1080p» (--u). Ніки ставимо лише через textContent.
   ══════════════════════════════════════════════════════════════ */

const cl = (x, a, b) => (x < a ? a : x > b ? b : x);
const el = (cls, par, txt, tag = 'div') => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; if (par) par.append(e); return e; };
const svg = (par, box, body) => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); e.setAttribute('viewBox', box); e.setAttribute('aria-hidden', 'true'); e.innerHTML = body; par.append(e); return e; };   // лише сталі значки
const pad2 = x => (x < 10 ? '0' : '') + x;
const fGap = x => (x < 59.9995 ? '+' + x.toFixed(3) : '+' + Math.floor(x / 60) + ':' + pad2(Math.floor(x % 60)) + '.' + Math.floor(x * 10 % 10));
const fTime = (x, d = 3) => { const p = 10 ** d, q = Math.round(x * p), m = Math.floor(q / p / 60), s = q / p - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(d); };
const fInt = x => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');   // 12 840 — нерозривний пробіл
const many = (k, a, b, c) => (k % 10 === 1 && k % 100 !== 11 ? a : k % 10 > 1 && k % 10 < 5 && (k % 100 < 12 || k % 100 > 14) ? b : c);   // 1 бот, 2 бота, 5 ботов
const K_MARK = '<path d="M0 0h2v2h1V1h1V0h2v1H5v1H4v2h1v1h1v1H4V5H3V4H2v2H0z"/>';    // піксельна «К» з логотипа

/* колір смужки команди: читається на графіті й не зливається з іншими командами (c1 буває майже чорним) */
const rgb = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255), lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = h => { const [r, g, b] = rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const lab = h => { const [r, g, b] = rgb(h).map(lin), l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0815 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b); return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]; };
export function teamColors(teams) {
  const cand = teams.map(t => { const c = [t.c1, t.c2, t.c3].filter(q => /^#[0-9a-f]{6}$/i.test(q || '') && lum(q) > 0.11); return c.length ? c : ['#9aa3ab']; }), pick = cand.map(c => c[0]), L = {}, lb = c => L[c] || (L[c] = lab(c));
  const dist = (a, b) => { const p = lb(a), q = lb(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  for (let r = 0; r < 3; r++) cand.forEach((cs, i) => { let best = -1; cs.forEach((c, k) => { let m = 0.2; pick.forEach((q, j) => { if (j !== i) m = Math.min(m, dist(c, q)); }); m -= k * 0.035; if (m > best) { best = m; pick[i] = c; } }); });
  return pick;
}

const INT_GAP = 3;                       // через скільки секунд після старту вмикаються інтервали
const TELE = /onboard|rear|cockpit|nose|helmet|halo|tcam|wing/;
const R_IDLE = 0, R_FOCUS = 1, R_BATTLE = 2;
const INC = { off: 'ВЫЛЕТ С ТРАССЫ', spin: 'РАЗВОРОТ', hit: 'УДАР О СТЕНУ', crash: 'АВАРИЯ', out: 'ВЫБЫЛ' };   // пригоди живої гонки

export function createHud(root, { T, rec, pilots, teams = [], laps = rec.laps || 2, pool = 0, dns = [], brand = 'KICKplay' } = {}) {
  const n = rec.n, nA = n + dns.length, hz = rec.hz || 60, L = rec.L || T.L, LIVE = !!rec.live, PR = rec.kind === 'practice', tGo = PR ? 0 : rec.tGo, tOn = PR ? [] : rec.tOn || [tGo - 5], tGrid = PR ? -0.05 : Math.max(1.2, tOn[0] - 1.6);
  const finT = i => (rec.finishT ? rec.finishT[i] : 0), ok = i => finT(i) > tGo && finT(i) < Infinity;                    // чи доїхала машина — можливо, ще не на екрані
  const tcol = teamColors(teams), team = i => teams[pilots[i].team] || teams.find(q => q.id === pilots[i].team) || { name: '', c1: '#9aa3ab' }, nick = i => String(pilots[i].nick || '—'), bot = i => !!pilots[i].bot;
  let col = [], men = true; const roles = () => { col = pilots.map((_, i) => tcol[teams.indexOf(team(i))] || '#9aa3ab'); men = pilots.some(p => !p.bot); }, prize = i => rec.winner != null ? i === rec.winner : LIVE ? !men : !men || !bot(i); roles();   // самі боти в заїзді — тоді й «переможець» серед них
  // коли показати підсумки, якщо режисер не керує цим сам. Живий запис: гонку закрито (over) і на екрані вже фінішував останній, а якщо хтось не доїхав — вийшов відведений йому час
  let tOver = -1; const resAt = (() => { const ends = () => { let a = Infinity, b = 0, all = true; for (let i = 0; i < n; i++) if (ok(i)) { a = Math.min(a, finT(i)); b = Math.max(b, finT(i)); } else all = false; return { a, b, all }; };
    if (!LIVE) { const { a, b } = ends(), v = a < Infinity ? Math.min(b + 1.4, Math.max(a + 5, rec.dur - 6)) : Infinity; return () => v; }
    return () => { if (PR || !rec.over) return Infinity; if (tOver < 0) tOver = (rec.frames - 1) / hz; const { b, all } = ends(); return Math.min(all ? b + 1.4 : Math.max(b + 1.4, tOver), (rec.frames - 2) / hz); }; })();

  // ── стилі: під'єднуємо самі, якщо сторінка цього не зробила; доки вони не діють, графіка схована (у DOM уже є підсумки — переможець не має блимнути) ──
  const H = el('gh', null); H.lang = 'ru'; H.setAttribute('aria-hidden', 'true');       // lang="ru" обов'язковий: без нього шрифт малює болгарські форми літер
  root.append(H); const styled = () => !!getComputedStyle(H).getPropertyValue('--ac'); let bare = !styled();
  if (bare) { H.style.cssText = 'visibility:hidden;position:absolute;inset:0;overflow:hidden'; if (!document.querySelector('link[href*="gp/hud.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('./hud.css', import.meta.url).href + new URL(import.meta.url).search; document.head.append(l); } }

  /* дрібні помічники з пам'яттю: у DOM пишемо лише те, що змінилося */
  const wp = e => ({ e, v: false }), tog = (o, v) => { if (o.v !== v) { o.v = v; o.e.classList.toggle('on', v); } };
  const tx = (par, cls, tag, s = '') => { const e = el(cls, par, null, tag), q = document.createTextNode(s); e.append(q); return { e, q, s }; }, put = (o, s) => { if (o.s !== s) { o.s = s; o.q.data = s; } };
  const bar = e => ({ e, x: -1 }), sx = (o, x) => { if (Math.abs(o.x - x) > 0.004) { o.x = x; o.e.style.transform = 'scaleX(' + x.toFixed(3) + ')'; } };
  const U = x => 'calc(' + (+x.toFixed(2)) + '*var(--u))';

  /* ширини ніків у em: звичайний, вузький і широкий кегль — вимірюємо раз (і ще раз, коли довантажаться шрифти) */
  let WD = [], WB = 1, WG = 3.3, WN = 6;                                             // ще ширини: «БОТ», «+88.888», «не финишировал»
  const measure = () => { const m = el('gh-ms', H), sp = pilots.map((p, i) => ['', 'x', 'd'].map(c => el(c, m, nick(i), 'span'))), [b, g, d] = ['БОТ', '+88.888', 'не финишировал'].map(q => el('', m, q, 'span').offsetWidth / 100); WD = sp.map(q => q.map(s => s.offsetWidth / 100)); WB = b + 0.12; WG = g; WN = d; m.remove(); }, tag = (i, fs) => (bot(i) ? WB * fs * 0.6 + 21 : 0);
  // нік у рядок шириною max: спершу звичайний кегль, далі вузький, далі трохи менший; що й так не влізло — три крапки
  const fit = (e, i, fs, max, min = 0.8, mark = true) => { max = (max - (mark ? tag(i, fs) : 0)) / 1.012; const [c, x] = WD[i], a = c * fs <= max; e.classList.toggle('x', !a); e.style.fontSize = U(a || x * fs <= max ? fs : Math.max(fs * min, max / x)); };
  // ім'я переможця не обрізаємо ніколи: після розрахунку звіряємо зі справжньою шириною до часток пікселя (scrollWidth округлює, а трикрапка з'являється вже від них) і дотискаємо
  const fitD = (e, i, fs, max, min) => { const [, x, d] = WD[i], s = Math.min(fs, max / d), a = s >= min; e.classList.toggle('d', a); e.classList.toggle('x', !a); let q = a ? s : Math.min(fs * 1.22, max / x); e.style.fontSize = U(q); const g = document.createRange(); g.selectNodeContents(e); for (let k = 0; k < 6; k++) { const w = g.getBoundingClientRect().width, b = e.getBoundingClientRect().width - 1; if (w <= b || b <= 0) break; q *= Math.min(0.996, b / w); e.style.fontSize = U(q); } };

  // ═══ таблиця позицій ═══
  const tw = wp(el('gh-tw wp', H)), th = el('gh-th', tw.e); svg(th, '0 0 6 6', K_MARK); el('d', th, brand, 'b'); el('d', th, 'GP', 'em');
  const tl = el('gh-tl', tw.e), lapB = tx(tl, '', 'b', 'КРУГ 1/' + laps), lapI = tx(tl, '', 'i'), rs = el('gh-rs', tw.e);
  const ps = Array.from({ length: n }, (_, p) => { return el(p ? 'gh-ps' : 'gh-ps p1', rs, p + 1); });
  const row = pilots.map(() => { const e = el('gh-rw', rs); el('gh-br', e, null, 'i'); const nk = el('nk', e, null, 'span'); el('gh-mk', e, null, 'i'); return { e, nk, v: tx(e, 'gh-vl', 'span'), c: '' }; });
  const out = dns.map(p => { const a = el('gh-ps', rs, '–'), e = el('gh-rw dns', rs); el('gh-br', e, null, 'i'); el('nk', e, p.nick, 'span'); el('gh-vl', e, 'DNS', 'span'); return { a, e }; });      // кого обрали, але на старт вони не вийшли
  const slot = new Int16Array(n).fill(-1), disp = new Int16Array(n), tgt = new Int16Array(n), nxt = new Int16Array(n), since = new Float64Array(n * n),   // since[i·n + j] — з якої миті i попереду j
     arr = new Float64Array(n), dir = new Int8Array(n), LB = new Float64Array(n).fill(Infinity); let lbBest = Infinity, lbNew = true;   // LB — найкращі кола практики, вже показані на екрані

  // ═══ стартова решітка ═══
  const gr = wp(el('gh-gr', H)), gh = wp(el('gh-gh wp', gr.e)), gs = wp(el('gh-gs wp', gr.e)); { el('d', gh.e, 'СТАРТОВАЯ РЕШЁТКА', 'b'); svg(gh.e, '0 0 6 6', K_MARK); }
  { const g = gs.e, B = x => el('', g, x, 'b'), who = pilots.filter(p => !p.bot).length, bots = n - who;
    if (LIVE) { if (who) { B(who); g.append(many(who, ' зритель', ' зрителя', ' зрителей') + ' за рулём'); } else g.append('За рулём только боты'); if (who && bots) { g.append(' и '); B(bots); g.append(many(bots, ' бот', ' бота', ' ботов')); } if (who && pool > who) { g.append(' — случайный выбор из '); B(fInt(pool)); } if (dns.length) { g.append(' · DNS: '); B(dns.length); } }
    else if (pool > n) { g.append('Случайно выбраны '); B(n); g.append(' из '); B(fInt(pool)); g.append(pool % 10 === 1 && pool % 100 !== 11 ? ' участника' : ' участников'); } else g.append('На старте все участники — ' + n); }
  const gc = el('gh-gc', gr.e), order0 = new Int16Array(n).map((_, i) => i);          // живий запис: номер машини — це й місце на решітці
  if (!LIVE) { const b = Math.min(...rec.POS.subarray(0, n)); for (let i = 0; i < n; i++) order0[rec.POS[i] - b] = i; }
  const gi = PR ? [] : [...order0].map((i, p) => { const e = el('gh-g wp', gc); e.style.setProperty('--dl', (0.12 + p * 0.035).toFixed(3) + 's'); el('', e, p + 1, 'b'); el('gh-br', e, null, 'i'); return { o: wp(e), nk: el('nk', e, null, 'span'), i }; });
  const paint = () => { row.forEach((r, i) => { r.e.style.setProperty('--c', col[i]); r.nk.textContent = nick(i); }); gi.forEach(q => { q.o.e.style.setProperty('--c', col[q.i]); q.nk.textContent = nick(q.i); q.o.e.classList.toggle('bot', bot(q.i)); }); }; paint();

  // ═══ верх кадру ═══
  const tp = el('gh-tp', H), lt = wp(el('gh-lt wp', tp)), lamp = tOn.map(() => { const e = el('', lt.e); el('', e, null, 'i'); el('', e, null, 'i'); return wp(e); }), go = wp(el('gh-go wp d', tp, 'СТАРТ'));
  const nt = wp(el('gh-nt wp', tp)), nh = el('gh-nh', nt.e), nhL = tx(nh, '', 'b'), nhR = tx(nh, '', 'i'), nb = el('gh-nb', nt.e);
  const nr = ['a', 'b'].map(q => { const e = el('gh-nr ' + q, nb); el('gh-br', e, null, 'i'); return { e, nk: el('nk', e, null, 'span') }; }), np = ['a', 'b'].map(q => tx(nb, 'gh-np ' + q, 'b')), nv = tx(nb, 'gh-nv', 'b'), nf = el('gh-nf d', nt.e, 'ПОСЛЕДНИЙ КРУГ');
  const ff = wp(el('gh-ff wp', tp)); el('gh-ck', ff.e, null, 'i'); el('d', ff.e, 'ФИНИШ', 'b'); el('gh-ck', ff.e, null, 'i');
  const fw = wp(el('gh-fw wp', tp)), fwh = el('gh-nh', fw.e), fwL = tx(fwh, '', 'b'), fwR = tx(fwh, '', 'i'), fwb = el('gh-fb', fw.e); el('gh-br', fwb, null, 'i'); const fwn = el('nk', fwb, null, 'span');

  // ═══ низ кадру: підпис, битва, телеметрія ═══
  const lo = el('gh-lo', H), bx = wp(el('gh-bx wp', lo)), cp = el('gh-cp', bx.e), cpP = tx(cp, '', 'b'); el('', cp, null, 'i'); const cpt = el('', cp), cpN = el('nk', cpt), cpS = el('gh-ct', cpt), cpU = tx(cpS, '', 'b'), cpT = tx(cpS, '', 'span');
  const bt = el('gh-bt', bx.e), bl = el('gh-bl', bt), bp = ['a', 'b'].map(q => tx(bl, 'gh-bp ' + q, 'b')), br = [0, 1].map(() => { const e = el('gh-bn', bl); el('gh-br', e, null, 'i'); return { e, nk: el('nk', e, null, 'span') }; });
  const bg = el('gh-bg', bt); el('', bg, 'РАЗРЫВ', 'i'); const bgV = tx(bg, '', 'b'), bgB = bar(el('', el('gh-bb', bg), null, 'i'));
  const te = wp(el('gh-te wp wr', H)), tr = el('gh-tr', te.e), trC = bar(el('', tr, null, 'i')), t1 = el('gh-t1', te.e), tV = tx(t1, '', 'b'); el('', t1, 'км/ч', 'i'); const t2 = el('gh-t2', te.e), tG = tx(t2, '', 'b'); el('', t2, 'передача', 'i');
  const tW = svg(te.e, '0 0 64 64', '<circle class="a" cx="32" cy="32" r="27"/><path class="b" d="M7 28h50v7H38l-3.500 22h-5L26 35H7z"/><path class="c" d="M25.500 5.800a27 27 0 0 1 13 0"/>'); tW.classList.add('gh-t4'); let tWd = 0;
  const t3 = el('gh-t3', te.e), pedal = (q, c) => { const e = el('', t3, q, 'span'); return bar(el('', el(c, e), null, 'i')); }, tT = pedal('ГАЗ', ''), tB = pedal('ТОРМОЗ', 'br');

  // ═══ мінікарта ═══
  const mp = wp(el('gh-mp wp wr', H)), cv = document.createElement('canvas'), cx = cv.getContext('2d'); mp.e.append(cv); let M = null;

  // ═══ покриття, температура, годинник гонки ═══
  const wx = wp(el('gh-wx wp wr', H)), w1 = el('gh-w1', wx.e); svg(w1, '0 0 24 24', '<path d="M5 15a7 7 0 0 1 14 0z"/><path d="M1 18h22v2H1zM11 2h2v4h-2zM3.2 5.8l1.5-1.4 2.6 2.7-1.5 1.4zM20.8 5.8l-1.5-1.4-2.6 2.7 1.5 1.4z"/>'); el('', w1, 'СУХО', 'b'); const wc = tx(w1, '', 'em', '0:00');
  const w2 = el('gh-w2', wx.e); [['воздух', '24°'], ['трасса', '33°']].forEach(([a, b]) => { const e = el('', w2, a, 'span'); el('', e, b, 'b'); });
  const sl = wp(el('gh-sl wp wr', H)); svg(sl.e, '0 0 20 20', '<path class="r" d="M9 3v14L1 10zM18 3v14l-8-7z"/><path class="s" d="M2 3h4v14H2zM9 3l9 7-9 7z"/>'); const slT = tx(sl.e, '', 'b', 'ПОВТОР');

  // ═══ фініш: шахова шторка й підсумки ═══
  const sw = el('gh-sw', H), stg = el('gh-st', H); el('', stg, null, 'i'); el('', stg, null, 'i'); svg(stg, '0 0 6 6', K_MARK); el('d', stg, brand, 'b'); el('d', stg, 'GP', 'em');
  const re = wp(el('gh-re', H)), rl = wp(el('gh-rl', re.e)), rh = wp(el('gh-rh wp', rl.e)); el('', rh.e, 'РЕЗУЛЬТАТЫ', 'b'); el('', rh.e, laps === 1 ? '1 круг' : laps + (laps < 5 ? ' круга' : ' кругов'), 'i');
  const rd = []; const rr = PR ? [] : Array.from({ length: n }, (_, p) => { const e = el('gh-rr wp', rl.e); e.style.setProperty('--dl', (0.05 + p * 0.026).toFixed(3) + 's'); el('', e, p + 1, 'b'); el('gh-br', e, null, 'i'); return { o: wp(e), nk: el('nk', e, null, 'span'), v: tx(e, 'gh-vl', 'span') }; });
  dns.forEach((p, k) => { const e = el('gh-rr wp dn', rl.e); e.style.setProperty('--dl', (0.05 + (n + k) * 0.026).toFixed(3) + 's'); el('', e, '–', 'b'); el('gh-br', e, null, 'i'); el('nk', e, p.nick, 'span'); el('gh-vl', e, 'DNS', 'span'); rd.push(wp(e)); });
  const rw = wp(el('gh-rp wp', re.e)); el('gh-rc gh-ck', rw.e); const r1 = el('gh-r1', rw.e), r1L = tx(r1, '', 'b'), r1R = tx(r1, '', 'i'), rnN = el('nk', el('gh-r2', rw.e), null, 'span'), r3 = el('gh-r3', rw.e), ra = el('gh-ct', r3), raN = tx(ra, '', 'b'), raT = tx(ra, '', 'span'), rb = el('gh-rt', r3), rbL = tx(rb, '', 'i'), rbV = tx(rb, '', 'b');
  // найкраще коло: у гонці на 2 кола воно завжди фінішне (перше — з місця), тож окремого повідомлення по ходу не буде — згадуємо тут
  const r4 = el('gh-r4', rw.e); el('', r4, 'ЛУЧШИЙ КРУГ', 'i'); el('gh-br', r4, null, 'i'); const r4n = el('nk', r4, null, 'span'), r4v = tx(r4, '', 'b');

  // ═══ розкладка під розмір вікна ═══
  let u = 1, rowH = 37, W = 0, Hh = 0, rq = 48, lw = 480, rp0 = 900;
  function layout() {
    W = H.clientWidth || root.clientWidth || innerWidth; Hh = H.clientHeight || root.clientHeight || innerHeight; if (!W || !Hh) return;
    u = Math.min(Hh / 1080, W / 1400); measure();
    const vw = W / u, vh = Hh / u, mx = vw * 0.04, my = vh * 0.04;
    rowH = Math.max(12, Math.floor(Math.min(42, (vh - 2 * my - 102 - 118 - 34) / nA) * u)); const fs = rowH / u * 0.755;
    // ширина колонки ніків — під найдовший нік цього заїзду
    let c = 150; WD.forEach(([a, x], i) => { c = Math.max(c, (a * fs <= 214 ? a * fs : Math.min(x * fs, 262)) + tag(i, fs)); }); c += 2; const wV = PR ? Math.max(100, WG * fs * 0.83 + 16) : Math.max(78, WG * fs * 0.83 + 2), wT = 46 + 24 + c + 25 + wV + 12;
    const S = H.style; S.setProperty('--u', u + 'px'); S.setProperty('--mx', Math.round(mx * u) + 'px'); S.setProperty('--my', Math.round(my * u) + 'px'); S.setProperty('--n', nA); S.setProperty('--row', rowH + 'px'); S.setProperty('--tw', Math.round(wT * u) + 'px'); S.setProperty('--vw', U(wV));
    ps.forEach((e, p) => { e.style.top = p * rowH + 'px'; }); out.forEach((q, k) => { q.a.style.top = (n + k) * rowH + 'px'; q.e.style.transform = 'translateY(' + (n + k) * rowH + 'px)'; }); row.forEach((r, i) => { fit(r.nk, i, fs, c, 0.86); if (slot[i] >= 0) place(i); });
    // решітка: два ряди в шаховому порядку, як розмітка на асфальті
    const gr2 = Math.ceil(n / 2), g = Math.min(72, (vh - 2 * my - 150) / (gr2 + 0.42)), g0 = Math.round(g * u); H.style.setProperty('--gs', (g0 - Math.max(3, Math.round(6 * u))) + 'px'); gc.style.height = Math.round(g0 * (gr2 + 0.4)) + 'px';
    gi.forEach((q, p) => { q.o.e.style.top = Math.round(((p >> 1) + (p & 1 ? 0.4 : 0)) * g0) + 'px'; q.o.e.style[p & 1 ? 'right' : 'left'] = '0'; fit(q.nk, q.i, g * 0.6, 390, 0.7); }); gr.e.style.top = Math.round((Hh - gr.e.offsetHeight) / 2) + 'px';   // цілий піксель: інакше текст панелі розмитий
    // вільне місце вгорі між таблицею і годинником
    const a = mx + wT + 20, b = vw - mx - 316 - 20, half = Math.min(vw / 2 - a, b - vw / 2), cxm = half >= 280 ? vw / 2 : (a + b) / 2, k = Math.min(1, (b - a) / 560); tp.style.left = Math.round(cxm * u) + 'px'; tp.style.transform = k < 1 ? 'scale(' + k.toFixed(3) + ')' : '';
    // підсумки
    rq = Math.min(48, (vh - 2 * my - 62) / nA); S.setProperty('--rq', Math.floor(rq * u) + 'px'); lw = vw > 1700 ? 480 : 430; S.setProperty('--lw', Math.round(lw * u) + 'px'); rp0 = vw - 2 * mx - lw - 14 - 96;
    if (fwS) fillWin(); if (resC >= 0) fillRes(curT); if (cur) fillNote(cur); if (mode) fillBox(); mapLayout(); vt = -9;
  }

  function mapLayout() {
    const d = Math.min(2, window.devicePixelRatio || 1), w = 316 * u, h = 132 * u, b = T.bounds, k = Math.min((w - 40 * u) / (b.x1 - b.x0), (h - 36 * u) / (b.z1 - b.z0)), ox = w / 2 - (b.x0 + b.x1) / 2 * k, oz = h / 2 - (b.z0 + b.z1) / 2 * k;
    cv.width = Math.round(w * d); cv.height = Math.round(h * d); const bgc = document.createElement('canvas'); bgc.width = cv.width; bgc.height = cv.height; const c = bgc.getContext('2d'); c.scale(d, d); c.lineJoin = 'round';
    c.beginPath(); for (let i = 0; i < T.N; i += 4) c.lineTo(ox + T.x[i] * k, oz + T.z[i] * k); c.closePath(); c.strokeStyle = '#8f979e'; c.lineWidth = 3.4 * u; c.stroke();
    // лінія старту-фінішу
    c.save(); c.translate(ox + T.x[0] * k, oz + T.z[0] * k); c.rotate(Math.atan2(T.tz[0], T.tx[0])); c.fillStyle = '#f4f6f7'; c.fillRect(-1.75 * u, -10 * u, 3.5 * u, 20 * u); c.restore();
    M = { d, k, ox, oz, bgc }; mt = -9;
  }
  const dot = (i, a, f, r, ring, rw2) => {   // точка машини; ring — колір обідка
    if (outed(i)) return;
    const s = ((rec.S[a + i] + (rec.S[a + n + i] - rec.S[a + i]) * f) % L + L) % L / L * T.N, j = Math.floor(s) % T.N, q = (j + 1) % T.N, m = s - Math.floor(s), x = M.ox + (T.x[j] + (T.x[q] - T.x[j]) * m) * M.k, y = M.oz + (T.z[j] + (T.z[q] - T.z[j]) * m) * M.k;
    cx.beginPath(); cx.arc(x, y, (r + rw2) * u, 0, 6.2832); cx.fillStyle = ring; cx.fill(); cx.beginPath(); cx.arc(x, y, r * u, 0, 6.2832); cx.fillStyle = col[i]; cx.fill();
  };
  function drawMap(a, f, focus) {
    if (!M) return; cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, cv.width, cv.height); cx.drawImage(M.bgc, 0, 0); cx.setTransform(M.d, 0, 0, M.d, 0, 0);
    let ld = disp[0]; if (rpA >= 0) for (let i = 0; i < n; i++) if (pos(i) === 0) ld = i;
    for (let p = n - 1; p >= 0; p--) if (disp[p] !== focus && disp[p] !== ld) dot(disp[p], a, f, 4.6, '#15181b', 1.4);
    if (ld !== focus && !(PR && LB[ld] === Infinity)) dot(ld, a, f, 6, accent, 2.6); else if (ld !== focus) dot(ld, a, f, 4.6, '#15181b', 1.4); if (focus >= 0) dot(focus, a, f, 6.6, '#ffffff', 3);
  }

  // ═══ стан ═══
  let accent = '#53fc18', clk = 0, rt0 = null, lastT = null, tMax = -1e9, vt = -9, mt = -9, st = -9, gt = -9, lapS = '', finC = -1, goC = -1, dead = false, resC = -1, rpA = -1, pb = 1, winC = -1, fwS = '', fwT = 0, rsK = '';
  const pos = i => (rpA < 0 || PR ? slot[i] : rec.POS[rpA + i] - pb);                    // місце для картинки: у повторі — на той момент, наживо — як у таблиці
  const place = i => { row[i].e.style.transform = 'translateY(' + slot[i] * rowH + 'px)'; };
  const cls = i => { const r = row[i], c = 'gh-rw' + (i === hot ? ' f' : '') + (slot[i] === 0 && !(PR && LB[i] === Infinity) ? ' ld' : '') + (bot(i) ? ' bot' : '') + (outed(i) ? ' ot' : finished(i) ? ' fn' : dir[i] > 0 ? ' up' : dir[i] < 0 && !PR ? ' dn' : '') + (mvT[i] > clk ? ' mv' : ''); if (c !== r.c) { r.c = c; r.e.className = c; } };
  const mvT = new Float64Array(n), finished = i => ok(i) && finT(i) <= curT; let curT = 0, hot = -1, hotP = -1;

  // хто вже фінішував на екрані: перший (fi, tF), перший із тих, хто бореться за приз (wn, tP), і скільки їх усього (nF)
  let nF = 0, fi = -1, tF = Infinity, wn = -1, tP = Infinity;
  const scan = z => { nF = 0; fi = wn = -1; tF = tP = Infinity; if (!PR) for (let i = 0; i < n; i++) { const q = finT(i); if (!(q <= z) || !ok(i)) continue; nF++; if (q < tF) { tF = q; fi = i; } if (q < tP && prize(i)) { tP = q; wn = i; } } };
  // нові найкращі кола практики; дані випереджають картинку, тож коло, про яке подія ще попереду, поки не показуємо
  function laps_(z, quiet) {
    const B = rec.lapBest, EV = rec.events || []; if (!B) return; for (let i = 0; i < n; i++) { const q = B[i] > 0 ? +B[i] : Infinity; if (q === LB[i]) continue; if (q < LB[i]) { let k = EV.length - 1; while (k >= 0 && EV[k].t > z && EV[k].a !== i) k--; if (k >= 0 && EV[k].t > z) continue; } LB[i] = q; lbNew = true; if (q < lbBest && !quiet) { for (let k = Q.length; k--;) if (Q[k].type === 'fastest') Q.splice(k, 1); Q.push({ type: 'fastest', a: i, time: q, pr: 45, ttl: 6, dur: 4.2, born: clk }); } lbBest = Math.min(lbBest, q); }
    if (lbNew) { lbBest = Infinity; for (let i = 0; i < n; i++) lbBest = Math.min(lbBest, LB[i]); }
  }
  /* місця на мить запису (nxt): у практиці — за найкращим колом; рядок живого запису може ще бути порожній — тоді за пройденою відстанню, на старті це порядок решітки */
  const ALL = 2 ** n - 1, idx = pilots.map((_, i) => i);
  function ranks(az) {
    if (PR) { if (!lbNew) return; lbNew = false; idx.sort((x, y) => LB[x] - LB[y] || x - y).forEach((i, p) => { nxt[i] = p; }); return; }
    let b = 99, m = 0; for (let i = 0; i < n; i++) b = Math.min(b, rec.POS[az + i]); for (let i = 0; i < n; i++) m |= 1 << (nxt[i] = rec.POS[az + i] - b); if (m === ALL) { pb = b; return; }
    idx.sort((x, y) => rec.S[az + y] - rec.S[az + x] || x - y).forEach((i, p) => { nxt[i] = p; });
  }
  function applyOrder(anim) {   // disp → рядки
    for (let p = 0; p < n; p++) { const i = disp[p]; if (slot[i] === p) continue; if (anim && slot[i] >= 0) { dir[i] = p < slot[i] ? 1 : -1; arr[i] = clk + 2; if (dir[i] > 0) mvT[i] = clk + 0.34; } slot[i] = p; place(i); }
    vt = -9; marks();
  }
  /* двоє міняються рядками, щойно новий порядок протримався 0,25 с; відлік у кожної пари свій — метушня в хвості не затримує лідерів, а колесо в колесо рядки не миготять */
  function order(az, jump, anim) {
    let moved = false; ranks(az); for (let i = 0; i < n; i++) if (nxt[i] !== tgt[i]) moved = true;
    if (jump) { tgt.set(nxt); since.fill(-9); for (let i = 0; i < n; i++) disp[tgt[i]] = i; applyOrder(false); return; }
    if (moved) { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (nxt[i] < nxt[j] && tgt[i] > tgt[j]) since[i * n + j] = clk; tgt.set(nxt); }
    let ch = false; for (let k = 0, more = true; more && k < n; k++) { more = false; for (let p = 0; p < n - 1; p++) { const a = disp[p], b = disp[p + 1]; if (tgt[b] < tgt[a] && clk - since[b * n + a] >= 0.25) { disp[p] = b; disp[p + 1] = a; more = ch = true; } } }
    if (ch) applyOrder(anim);
  }
  const marks = () => { for (let i = 0; i < n; i++) { if (dir[i] && arr[i] < clk) dir[i] = 0; cls(i); } const p = hot >= 0 ? slot[hot] : -1; if (p !== hotP) { if (hotP >= 0) ps[hotP].classList.remove('f'); if (p >= 0) ps[p].classList.add('f'); hotP = p; } };

  function values(t, a) {
    if (PR) { for (let i = 0; i < n; i++) put(row[i].v, LB[i] < Infinity ? fTime(LB[i]) : '—'); return; }
    const run = t >= tGo + INT_GAP, flag = t >= tF, last = lapNow >= laps && laps > 1;
    for (let p = 0; p < n; p++) { const i = disp[p], q = row[i]; let s = ''; if (p === 0) s = flag ? fTime(tF - tGo, 1) : t >= tGo ? 'ЛИДЕР' : ''; else if (outed(i)) s = 'выбыл'; else if (run) { if (finished(i)) s = fGap(Math.max(0, finT(i) - tF)); else { const x = (last || flag ? rec.GAP : rec.INT)[a + i] || 0; s = x > 0 || !flag ? fGap(Math.max(0, x)) : ''; } } put(q.v, s); }
    put(lapI, !run ? '' : last || flag ? 'от лидера' : 'интервал');
  }

  // ═══ повідомлення: черга з пріоритетами, на екрані завжди щонайбільше одне ═══
  const outed = i => !!rec.outT && rec.outT[i] <= curT, broke = new Set();   // broke — про кого вже сказали «авария»: коли його машину приберуть, удруге не оголошуємо
  const seen = new Set(), Q = []; let ei = 0, cur = null, curEnd = 0, freeAt = 0, ovAt = -99, inAt = -99, ldA = -1; const pairT = new Map(), carT = new Map();
  const lapTime = e => e.time ?? e.lapT ?? e.v ?? e.lt ?? (rec.best && rec.best.car === e.a ? rec.best.t : null);
  const flagBy = t => { for (let i = 0; i < n; i++) if (ok(i) && finT(i) <= t) return true; return false; };   // чи до миті t уже хтось фінішує (дані можуть знати це наперед — беремо лише щоб не починати зайвого)
  function push(e, focus) {
    if (seen.has(e)) return; seen.add(e); const q = { type: e.type, a: e.a, b: e.b, pos: e.pos, born: clk, e };
    if (e.type === 'crash' || e.type === 'out') { if (PR || (e.type === 'out' && broke.has(e.a))) return; broke.add(e.a); if (e.b == null && e.by != null && e.by !== e.a && pilots[e.by]) { q.type = 'ko'; q.b = e.a; q.a = e.by; } q.pr = (q.type === 'ko' ? 66 : 48) - (bot(e.a) ? 14 : 0) + (e.a === focus ? 6 : 0); q.ttl = 5; q.dur = q.type === 'ko' ? 4 : 3; }
    else if (INC[e.type]) { const p = slot[e.a], mine = e.a === focus; if (!(mine || (!PR && p < (e.type === 'spin' ? 5 : 3))) || e.t < tGo + 3) return; q.pr = (e.type === 'spin' ? 24 : 16) - p + (mine ? 8 : 0); q.ttl = 1.6; q.dur = 2.6; }   // пригоди — лише про перших і машину в кадрі
    else if (PR) return;
    else if (e.type === 'overtake') { if (!(e.pos <= 10) || e.b == null || e.t < tGo + 6) return; const mine = e.a === focus || e.b === focus; q.pr = 20 - e.pos + (mine ? 12 : 0); q.ttl = mine ? 5 : 2.6; q.dur = 3.4; if (e.pos === 1) return; }
    else if (e.type === 'lead') { if (e.t < tGo + 2.5) return; q.pr = 60; q.ttl = 6; q.dur = 4; }
    else if (e.type === 'fastest') { q.time = lapTime(e); if (q.time == null || flagBy(e.t + 1)) return; q.pr = 45; q.ttl = 9; q.dur = 4.4; for (let k = Q.length; k--;) if (Q[k].type === 'fastest') Q.splice(k, 1); }
    else if (e.type === 'final') { if (laps < 2) return; q.pr = 80; q.ttl = 8; q.dur = 3.6; } else return;
    Q.push(q);
  }
  // чи повідомлення правдиве просто зараз (таблиця переставляє рядки із затримкою 0,25 с, тому перші секунди просто чекаємо);
  // того самого лідера двічі поспіль не оголошуємо, ту саму пару — не частіше ніж раз на 12 с (для місць 2–3 — раз на 6 с)
  const pk = q => Math.min(q.a, q.b) * 32 + Math.max(q.a, q.b), news = q => (q.type === 'crash' || q.type === 'out' ? true : INC[q.type] ? clk - inAt > 7 && clk - (carT.get(q.a) ?? -99) > 15 : q.type === 'lead' ? q.a !== ldA : q.type === 'overtake' ? clk - (pairT.get(pk(q)) ?? -99) > (q.pos <= 3 ? 6 : 12) : true);
  const true_ = q => (q.type === 'overtake' ? slot[q.a] < slot[q.b] && slot[q.a] < 10 : q.type === 'lead' ? slot[q.a] === 0 : PR && q.type === 'fastest' ? q.time <= lbBest : true), alive = q => clk - q.born <= q.ttl && (true_(q) || clk - q.born < 1.2);
  const place1 = q => put(np[0], PR && LB[q.a] === Infinity ? '–' : '' + (slot[q.a] + 1));
  function fillNote(q) {
    const c = 'gh-nt wp ' + (INC[q.type] ? 'inc' : q.type) + (q.type === 'overtake' && !q.swap ? ' sw' : '') + (nt.v ? ' on' : ''); if (nt.e.className !== c) nt.e.className = c;
    if (q.type === 'final') return;
    put(nhL, q.type === 'ko' ? 'ВЫБИЛ ИЗ ГОНКИ' : q.type === 'overtake' ? 'ОБГОН' : q.type === 'lead' ? 'НОВЫЙ ЛИДЕР' : 'ЛУЧШИЙ КРУГ'); put(nhR, q.type === 'overtake' ? 'за ' + q.p1 + '-е место' : q.type === 'lead' ? 'круг ' + lapNow + '/' + laps : '');
    const set = (r, i, fs, max) => { r.nk.textContent = nick(i); r.e.style.setProperty('--c', col[i]); r.e.classList.toggle('bot', bot(i)); fit(r.nk, i, fs, max); };
    if (INC[q.type]) { put(nv, INC[q.type]); place1(q); set(nr[0], q.a, 36, 560 - 64 - 50 - nv.e.offsetWidth / u); return; }
    if (q.type === 'ko') { set(nr[0], q.a, 38, 440); set(nr[1], q.b, 38, 440); put(np[0], '' + (slot[q.a] + 1)); put(np[1], '×'); return; }
    if (q.type === 'overtake') { set(nr[0], q.a, 38, 440); set(nr[1], q.b, 38, 440); put(np[0], '' + q.p1); put(np[1], '' + (q.p1 + 1)); } else { set(nr[0], q.a, 48, q.type === 'lead' ? 430 : 336); put(np[0], '1'); put(nv, q.type === 'fastest' ? fTime(q.time) : ''); }
  }
  function notes(t, focus, free) {
    if (cur && (clk >= curEnd || !free)) { tog(nt, false); cur = null; freeAt = clk + 0.42; }
    if (cur && INC[cur.type]) place1(cur);
    if (cur) { if (true_(cur)) cur.no = 0; else if (!cur.no) cur.no = clk; if (cur.no && clk - cur.no > 0.3 && clk - curEnd + cur.dur > 1.5) { tog(nt, false); cur = null; freeAt = clk + 0.3; } }   // уже відбився назад — плашка не сперечається з таблицею
    for (let k = Q.length; k--;) if (!alive(Q[k])) Q.splice(k, 1);
    if (!free) return;
    if (cur) { const f = cur.type === 'final'; if (clk - curEnd + cur.dur > (f ? 1.8 : 1.3) && Q.some(q => q.pr > (f ? 50 : cur.pr + 15) && true_(q) && news(q))) { tog(nt, false); cur = null; freeAt = clk + 0.3; } if (cur && cur.swap && clk >= cur.swap) { cur.swap = 0; nt.e.classList.add('sw'); } return; }
    if (clk < freeAt || !Q.length) return;
    Q.sort((x, y) => y.pr - x.pr || y.born - x.born); const k = Q.findIndex(q => true_(q) && news(q) && (q.type !== 'overtake' || q.pr > 26 || q.pos <= 3 || clk - ovAt > 7)); if (k < 0) return; const q = Q.splice(k, 1)[0];
    if (q.type === 'overtake') { ovAt = clk; pairT.set(pk(q), clk); q.p1 = slot[q.a] + 1; q.swap = clk + 0.75; } else if (q.type === 'lead') ldA = q.a; else if (INC[q.type]) { inAt = clk; carT.set(q.a, clk); } cur = q; curEnd = clk + q.dur; nt.v = false; fillNote(q); tog(nt, true);
  }

  // ═══ підпис машини на камері ↔ битва ═══
  const BT = LIVE ? [] : (rec.events || []).filter(e => e.type === 'battle' && e.b != null); let mode = R_IDLE, cf = -1, opAt = 0, rival = -1, modeT = 0, swp = null, swT = 0, bgx = 0, bpT = -1;
  const gapOf = (f, r, a) => { const I = rec.INT[a + r]; if (pos(r) === pos(f) + 1 && I > 0) return I; const s = rec.S[a + f] - rec.S[a + r]; return Math.max(0, s / Math.max(8, rec.V[a + r])); };
  // битва в живому записі (подій про неї немає): сусіди тримаються ближче 0,8 с півтори секунди до цієї миті й стільки ж після — дані випереджають картинку
  const near = (o, i, a) => { let c = 0, m = 0; for (let k = -2; k <= 2; k++) { const q = a + Math.round(k * 0.75 * hz) * n; if (q < 0 || q >= rec.frames * n) continue; m++; const d = rec.POS[q + o] - rec.POS[q + i]; if (Math.abs(d) === 1 && rec.INT[q + (d > 0 ? o : i)] < 0.8) c++; } return m > 2 && c >= m - 1; };
  function battle(t, i, a, other) {   // суперник для битви: поруч у таблиці, подія ще триває (або режисер показує саме цю пару); за рівних — той, хто попереду
    let best = -1, g = 0.9; const see = (o, lim) => { if (o === i || Math.abs(pos(o) - pos(i)) !== 1) return; let q = (pos(o) < pos(i) ? gapOf(o, i, a) - 0.1 : gapOf(i, o, a)) - lim; if (o === rival && mode === R_BATTLE) q -= 0.25; if (q < g) { g = q; best = o; } };
    if (other >= 0 && other < n) see(other, 0.3); for (const e of BT) { if (e.t > t) break; if (t <= (e.t1 || e.t + 3) + 0.5 && (e.a === i || e.b === i)) see(e.a === i ? e.b : e.a, 0); }
    if (LIVE) for (let o = 0; o < n; o++) if (Math.abs(pos(o) - pos(i)) === 1 && near(o, i, a)) see(o, 0); return best;
  }
  function fillBox() {
    if (mode === R_FOCUS) { cp.style.setProperty('--c', col[cf]); cp.style.setProperty('--ci', lum(col[cf]) > 0.3 ? '#0c0f11' : '#fff'); cpN.textContent = nick(cf); fit(cpN, cf, 58, 420, 0.7, false); cpS.classList.toggle('bot', bot(cf)); put(cpU, '' + pilots[cf].num); put(cpT, team(cf).name || ''); }
    else if (mode === R_BATTLE) [cf, rival].forEach((i, k) => { br[k].e.style.setProperty('--c', col[i]); br[k].nk.textContent = nick(i); br[k].e.classList.toggle('bot', bot(i)); fit(br[k].nk, i, 38, 300, 0.75); br[k].e.classList.toggle('me', !k); });
    bx.e.classList.toggle('b', mode === R_BATTLE);
  }
  function box(t, focus, show, a, tele, other) {
    if (focus !== cf) { cf = focus; bx.e.classList.add('now'); tog(bx, false); tog(te, false); mode = R_IDLE; rival = -1; opAt = clk + 0.24; }   // монтажний стик: чужий підпис прибираємо одразу
    if (!show || cf < 0) { tog(bx, false); tog(te, false); mode = R_IDLE; if (opAt < clk + 0.2) opAt = clk + 0.2; return; }
    if (clk < opAt) return;
    if (clk - modeT > (mode === R_BATTLE ? 2.4 : 1.6) || mode === R_IDLE) { const r = !PR && t > tGo + 5 && t < tF ? battle(t, cf, a, other) : -1, m = r >= 0 ? R_BATTLE : R_FOCUS; if (m !== mode || (m === R_BATTLE && r !== rival)) { if (bx.v) { tog(bx, false); opAt = clk + 0.24; mode = R_IDLE; modeT = -9; return; } mode = m; rival = r; modeT = clk; bgx = 0.5; fillBox(); swp = null; bx.e.classList.remove('now'); tog(bx, true); } }
    tog(te, tele);
    if (mode === R_FOCUS) put(cpP, PR && LB[cf] === Infinity ? '–' : '' + (pos(cf) + 1));
    else if (mode === R_BATTLE) { const up = pos(cf) < pos(rival); if (up !== swp && (swp == null || clk - swT > 0.4)) { bl.classList.toggle('an', swp != null); swp = up; swT = clk; br[0].e.style.transform = up ? '' : 'translateY(100%)'; br[1].e.style.transform = up ? 'translateY(100%)' : ''; bpT = -1; } const p = pos(swp ? cf : rival) * 32 + pos(swp ? rival : cf); if (p !== bpT) { bpT = p; put(bp[0], '' + ((p >> 5) + 1)); put(bp[1], '' + ((p & 31) + 1)); } }
  }
  function boxFrame(a, f) {   // щокадру: лише transform і рідкі зміни цифр
    if (mode === R_BATTLE && bx.v) { const g = pos(cf) < pos(rival) ? gapOf(cf, rival, a) : gapOf(rival, cf, a); bgx += (cl(g, 0, 1) - bgx) * 0.15; sx(bgB, bgx); if (clk - gt >= 0.125) { gt = clk; put(bgV, g < 9.995 ? g.toFixed(2) : g.toFixed(1)); } }
    if (te.v && cf >= 0) {
      const l = A => A[a + cf] + (A[a + n + cf] - A[a + cf]) * f; if (clk - st >= 0.08) { st = clk; put(tV, '' + Math.round(l(rec.V) * 3.6)); } const g = rec.GEAR[a + cf]; put(tG, g ? '' + g : 'N');
      sx(trC, 1 - cl(l(rec.RPM), 0, 1)); sx(tT, cl(l(rec.THR), 0, 1)); sx(tB, cl(l(rec.BRK), 0, 1)); const w = Math.round(cl(l(rec.STEER) * -420, -170, 170)); if (w !== tWd) { tWd = w; tW.style.transform = 'rotate(' + w + 'deg)'; }
    }
  }

  // ═══ фініш: тексти ставимо аж у мить показу ═══
  function fillWin() {   // 'w' — переможець розіграшу на фініші;  'b' — першим приїхав бот, а люди ще в дорозі
    const w = fwS === 'w', q = nF ? 1 + pilots.reduce((s, _, i) => s + (ok(i) && finT(i) < tP ? 1 : 0), 0) : 1; fwb.classList.toggle('m', !w);
    put(fwL, !w ? 'ПЕРВЫМ ПРИЕХАЛ БОТ' : q > 1 ? 'ПОБЕДИТЕЛЬ РОЗЫГРЫША' : 'ПОБЕДИТЕЛЬ'); put(fwR, !w ? '' : q > 1 ? q + '-е место' : fTime(tP - tGo));
    if (w) { fwb.style.setProperty('--c', col[wn]); fwn.textContent = nick(wn); fitD(fwn, wn, 58, 490, 44); } else { fwn.className = 'nk'; fwn.style.fontSize = ''; fwn.textContent = 'Приз — первому зрителю на финише'; }
  }
  const perm = o => o && o.length === n && new Set(o).size === n && Array.from(o).every(i => i >= 0 && i < n);
  function classify(z) {   // підсумковий порядок: хто фінішував — за часом, решта — за відстанню на мить, коли гонку закрили
    if (rec.over && perm(rec.order)) return Array.from(rec.order); const f = [], s = [], a = Math.floor(cl((tOver >= 0 ? tOver : z) * hz, 0, Math.max(0, rec.frames - 1))) * n; for (let i = 0; i < n; i++) (finished(i) ? f : s).push(i);
    return f.sort((x, y) => finT(x) - finT(y)).concat(s.sort((x, y) => rec.S[a + y] - rec.S[a + x]));
  }
  function fillRes(z) {
    const o = classify(z), w = o.find(prize) ?? o[0], p = o.indexOf(w), wf = finished(w), t0 = nF ? tF : 0; rsK = nF + '/' + !!rec.over;
    o.forEach((i, k) => { const q = rr[k], e = q.o.e, dn = !finished(i); e.style.setProperty('--c', col[i]); q.nk.textContent = nick(i); for (const [c, v] of [['w', i === w], ['bot', bot(i)], ['dn', dn && LIVE]]) e.classList.toggle(c, v); put(q.v, dn ? (!LIVE ? 'СХОД' : outed(i) ? 'выбыл' : rec.over ? 'не финишировал' : 'на трассе') : k ? fGap(Math.max(0, finT(i) - t0)) : fTime(finT(i) - tGo, 1)); fit(q.nk, i, rq * 0.73, lw - 56 - 30 - (dn && LIVE ? WN * rq * 0.73 * 0.62 + 14 : 114), 0.66); });
    rw.e.style.setProperty('--c', col[w]); rw.e.style.setProperty('--ci', lum(col[w]) > 0.3 ? '#0c0f11' : '#fff'); put(r1L, p && men ? 'ПОБЕДИТЕЛЬ РОЗЫГРЫША' : 'ПОБЕДИТЕЛЬ'); put(r1R, p && men && rp0 > 900 ? 'боты в розыгрыше не участвуют' : ''); rnN.textContent = nick(w); fitD(rnN, w, 148, rp0, 82);
    put(raN, '' + (pilots[w].num ?? '')); put(raT, team(w).name || ''); put(rbL, wf ? (p ? (p + 1) + '-е место, время' : 'время гонки') : (p + 1) + '-е место, ' + (outed(w) ? 'проехал дальше всех' : 'не финишировал')); put(rbV, wf ? fTime(finT(w) - tGo) : '');
    const B = rec.best, c = B ? B.car ?? B.i : -1, b = n > 2 && B && B.t > 0 && B.t < Infinity && !!pilots[c]; r4.style.display = b ? '' : 'none'; if (b) { r4.style.setProperty('--c', col[c]); r4n.textContent = nick(c); fit(r4n, c, 38, rp0 - 200 - 130, 0.7, false); put(r4v, fTime(B.t)); }
  }

  // ═══ кадр ═══
  let lapNow = 1, drawn = false, slR = null;
  function update(t, view = {}) {
    if (dead) return; if (bare) { if (!styled()) return; bare = false; H.style.cssText = ''; layout(); theme(); }
    const now = view.rt != null ? view.rt : performance.now() / 1000; let dr = rt0 == null ? 0 : now - rt0; rt0 = now; clk += dr > 0 ? Math.min(dr, 0.25) : 0;
    // у повторі картинка показує минуле (t), а таблиця, годинник і повідомлення тримаються останньої побаченої миті (z)
    const rp = !!view.replay && t < tMax, z = rp ? tMax : t, fr = x => cl(x * hz, 0, Math.max(0, rec.frames - 1.001)), f0 = Math.floor(fr(t)), f = fr(t) - f0, a = f0 * n, az = rp ? Math.floor(fr(z)) * n : a; rpA = rp ? a : -1; curT = z;
    const jump = lastT == null || z < lastT - 0.3 || z > lastT + 1.2, focus = view.focus >= 0 && view.focus < n ? view.focus : -1;
    const EV = rec.events || []; scan(z); if (PR) laps_(z, jump);
    // — порядок у таблиці —
    if (jump) { tw.e.classList.add('nt'); dir.fill(0); mvT.fill(0); drawn = true; } else if (drawn) { tw.e.classList.remove('nt'); drawn = false; }
    order(az, jump, z > tGo);
    lapNow = cl(Math.floor((rec.S[az + disp[0]] || 0) / L) + 1, 1, laps);
    // — стрибок у часі: пропущені події не програємо —
    if (jump) { ei = 0; while (ei < EV.length && EV[ei].t <= z) ei++; Q.length = 0; ldA = -1; pairT.clear(); carT.clear(); if (cur) { tog(nt, false); cur = null; } freeAt = clk + 0.5; fwT = 0; goC = z >= tGo ? clk - (z - tGo) : -1; finC = z >= tF ? clk - (z - tF) : -1; winC = z >= tP ? clk - (z - tP) : -1; if (!view.results) resC = -1; vt = -9; }
    const race = PR || (z >= tGo && z < tF), fin1 = !PR && (view.results != null ? !!view.results : z >= resAt()); if (z < tGo || PR) goC = -1; else if (goC < 0) goC = clk; if (z < tF) finC = -1; else if (finC < 0) { finC = clk; once(sw); } if (z < tP) winC = -1; else if (winC < 0) winC = clk;
    for (; ei < EV.length && EV[ei].t <= z; ei++) if (race) push(EV[ei], focus);
    const slow = !!view.slow, rep = view.replay != null ? !!view.replay : t < tMax - 1.5; if (t > tMax) tMax = t;

    // — фази — (підсумки: з перебивкою; без неї — лише коли перемотали одразу в кінець)
    if (!fin1) resC = -1; else if (resC < 0) { const hard = lastT == null || (jump && view.results == null); resC = hard ? clk - 9 : clk; fillRes(z); if (!hard) once(stg); } lastT = z; const rc = resC < 0 ? -1 : clk - resC, res = rc >= 0.55;
    const gridOn = !PR && z >= 0.3 && z < tGrid && !res, live = z >= tGrid + 0.35 && !res, ge = goC < 0 ? -1 : clk - goC, fe = finC < 0 ? -1 : clk - finC;
    if (gridOn !== gr.v) { gr.v = gridOn; tog(gh, gridOn); tog(gs, gridOn); for (const q of gi) tog(q.o, gridOn); }
    tog(tw, live); tog(mp, live); tog(wx, live || (gridOn && W / u > 1560)); tog(lt, !PR && live && z >= tOn[0] - 0.95 && z < tGo + 0.12); for (let k = 0; k < lamp.length; k++) tog(lamp[k], z >= tOn[k] && z < tGo);
    tog(go, !res && ge >= 0.06 && ge < 1.5); { const o = !res && fe >= 0.42 && fe < 2.1; if (o !== ff.v) { ff.e.classList.toggle('now', o); tog(ff, o); } }
    { const we = winC < 0 ? -1 : clk - winC, s = res || fe < 2.35 ? '' : wn >= 0 ? (wn === fi || we >= 0.5 ? 'w' : fwS) : 'b'; if (s !== fwS) { if (fw.v) fwT = clk + 0.26; fwS = s; tog(fw, false); } if (s && !fw.v && clk >= fwT) { fillWin(); tog(fw, true); } }
    if (resC >= 0 && LIVE && rsK !== nF + '/' + !!rec.over) fillRes(z);
    { const o = rc >= 0.82; if (o !== re.v) { tog(re, o); tog(rl, o); tog(rh, o); for (const q of rr) tog(q.o, o); for (const q of rd) tog(q, o); tog(rw, o); } }

    // — таблиця —
    if (hot !== (live ? focus : -1)) { hot = live ? focus : -1; marks(); }
    if (clk - vt >= 0.25) { vt = clk; values(z, az); marks(); const s = PR ? 'pr' : z >= tF ? 'f' : lapNow >= laps && laps > 1 ? 'l' : ''; if (s !== lapS) { lapS = s; tl.className = 'gh-tl' + (s ? ' ' + s : ''); } put(lapB, PR ? 'СВОБОДНАЯ ПРАКТИКА' : s === 'f' ? 'ФИНИШ' : s === 'l' ? 'ПОСЛЕДНИЙ КРУГ' : 'КРУГ ' + lapNow + '/' + laps); put(wc, fTime(cl(z - tGo, 0, tF - tGo), 0)); }
    if (slow || rep) { put(slT, rep ? 'ПОВТОР' : 'ЗАМЕДЛЕННО'); if (rep !== slR) { slR = rep; sl.e.classList.toggle('rp', rep); } } tog(sl, (slow || rep) && live);

    notes(z, focus, race && !rp && (PR || ge > 1.9) && !res);
    // підпис переможця після фінішу забирає плашка «ПОБЕДИТЕЛЬ» угорі — двічі те саме ім'я не показуємо
    box(t, focus, live && t >= tGo + 1.2 && !(fwS === 'w' && focus === wn), a, live && (view.telemetry != null ? !!view.telemetry : TELE.test(view.cam || '')), view.other); boxFrame(a, f);
    if (mp.v && clk - mt >= 0.031) { mt = clk; drawMap(a, f, focus); }
  }
  function once(e) { e.classList.remove('go'); void e.offsetWidth; e.classList.add('go'); }   // одноразова анімація з початку

  // ═══ запуск, розмір, прибирання ═══
  const theme = () => { accent = getComputedStyle(H).getPropertyValue('--ac').trim() || accent; mt = -9; }, mo = new MutationObserver(theme); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-plat', 'class'] });
  const ro = new ResizeObserver(() => { if (H.clientWidth !== W || H.clientHeight !== Hh) layout(); }); ro.observe(H);
  layout(); theme();
  if (document.fonts) { const s = pilots.map((_, i) => nick(i)).join('') + 'КРУГ0123'; Promise.all(['750 20px "Sofia Sans Condensed"', '750 20px "Sofia Sans Extra Condensed"', '800 20px Unbounded'].map(q => document.fonts.load(q, s).catch(() => 0))).then(() => { if (!dead) { layout(); theme(); } }); }
  // склад змінився: імена, кольори команд, позначки; у практиці разом з ним прийде й новий lapBest
  const cast = p => { if (dead || !p || p.length !== n) return; pilots = p; roles(); paint(); layout(); marks(); mode = R_IDLE; cf = -1; };
  return { update, cast, resize: layout, destroy() { dead = true; ro.disconnect(); mo.disconnect(); H.remove(); }, el: H };
}
