/* tools/rev2_test.mjs — перевірка нового «Револьвера» (public/revolver2): правила, ритм, ніки, закриття будь-якої миті, сайт, кнопка ×2.
   node tools/rev2_test.mjs            — усе;   … rules flow demo close site speed start   — лише названі розділи (speed — кнопка ×2; start — швидкість запуску й кадри);
     --flat        замість справжньої сцени — пласка заглушка (tools/rev2_flat.mjs), відеокарта не потрібна
     --stage <адреса модуля>   інша сцена (чернетки з робочої теки: REV2_WORK=… → /work/…)
     --pics <тека> зберегти знімки;   --games 100000   скільки ігор проганяти без екрана
   Браузер — невидимий Chrome із tools/br3_cdp.mjs (спільна черга). У грі час прискорено вчетверо так само, як це робить кнопка ×2 сайту.
   Код виходу 1, якщо хоч щось не так. */
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { spawn } from 'child_process'; import { fileURLToPath, pathToFileURL } from 'url';
import { serve } from './rev2_serve.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), A = process.argv.slice(2), opt = (k, d) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; }, flat = A.includes('--flat');
const pics = opt('pics', ''), GAMES = +opt('games', 100000), only = A.filter((a, i) => !a.startsWith('--') && !['--pics', '--games', '--stage'].includes(A[i - 1])), wants = s => !only.length || only.includes(s);
const sleep = ms => new Promise(r => setTimeout(r, ms)), secs = t => ((Date.now() - t) / 1000).toFixed(1) + ' с';
let bad = 0, good = 0; const ok = (c, text, more = '') => { if (c) good++; else bad++; if (!c || process.env.V) console.log((c ? '  так  ' : '  НІ   ') + text + (more !== '' ? '  — ' + more : '')); return c; };
const R = await import(pathToFileURL(path.join(HERE, '../public/revolver2/rev2.js')).href);

/* ══ 1. Правила без екрана: той самий код гри, що й у браузері ══ */
if (wants('rules')) {
  const t = Date.now(), CHI = { 1: 10.83, 2: 13.82, 3: 16.27, 4: 18.47, 5: 20.52 };       // межі χ² для p = 0,001
  for (const n of [2, 3, 4, 5, 6]) {
    const N = Math.round(GAMES / 5), names = Array.from({ length: n }, (_, i) => 'гравець' + i), win = new Array(n).fill(0), first = new Array(n).fill(0); let args = 0, twice = 0;
    const need = Array.from({ length: n - 1 }, (_, i) => n - i).join();
    for (let g = 0; g < N; g++) { const a = [], r = R.simulate(names, m => { a.push(m); return crypto.randomInt(m); }); win[r.seat]++; first[r.outs[0]]++; if (a.join() !== need) args++; if (new Set([...r.outs, r.seat]).size !== n || r.winner !== names[r.seat]) twice++; }
    const chi = a => a.reduce((s, v) => s + (v - N / n) ** 2 / (N / n), 0);
    ok(!args, n + ' людей: рівно ' + (n - 1) + ' викликів випадку, по одному на постріл, від ' + n + ' живих до 2', args); ok(!twice, n + ' людей: ніхто не вибуває двічі, переможець — той, хто лишився', twice);
    ok(chi(win) < CHI[n - 1], n + ' людей: шанс виграти однаковий для кожної камори', 'χ² ' + chi(win).toFixed(1) + ' · ' + win.map(v => (v / N * 100).toFixed(1)).join(' ')); ok(chi(first) < CHI[n - 1], n + ' людей: шанс вибути першим однаковий', 'χ² ' + chi(first).toFixed(1));
  }
  // той самий випадок → той самий результат, що й у старому режимі (killIdx → splice)
  let same = 0; for (let g = 0; g < 2000; g++) { const n = 2 + g % 5, seq = Array.from({ length: n - 1 }, (_, i) => crypto.randomInt(n - i)), left = Array.from({ length: n }, (_, i) => i); for (const k of seq) left.splice(k, 1); let j = 0; if (R.simulate(left.length ? Array.from({ length: n }, (_, i) => 'p' + i) : [], () => seq[j++]).seat === left[0]) same++; }
  ok(same === 2000, 'ті самі випадкові числа дають того самого переможця, що й старий режим', same + '/2000');
  let threw = false; try { R.simulate(['a', 'b'], () => 2); } catch { threw = true; } ok(threw, 'число поза межами не приймається мовчки');
  console.log('правила: ' + GAMES + ' ігор за ' + secs(t));
}

/* ══ 2. Ритм і звук без екрана: час, порядок, збіг звуку з рухом ══ */
if (wants('flow')) {
  const run = (n, fps, seed = 7) => {
    let s = seed; const rnd = m => (s = (s * 1103515245 + 12345) % 2147483648) % m, log = [], G = {}; let clock = 0, notch = 0;
    const note = (...a) => log.push([clock, ...a]);
    const st = { spin: v => { notch = -v / (Math.PI / 3); note('spin', notch); }, crane: v => { G.crane = v; }, hammer: v => { G.ham = v; note('ham', v); }, trigger() {}, round: (i, on) => note('round', i, on), seat: (i, v) => { G.seat = v; }, fire: i => note('fire', i, notch, G.ham) };
    const g = new R.Gun(0, Array.from({ length: n }, (_, i) => 'p' + i), { st, ui: { show() {}, under: i => note('under', i), out: i => note('out', i), gone: i => note('gone', i) }, snd: (c, v) => note('snd', c, notch, v, G.ham, G.seat), random: m => { note('random', m, notch); return rnd(m); }, onOut: (k, name) => note('onOut', name), shared: { shut() {} } });
    const q = new R.Seq(g.play()), dt = 1 / fps; while (!q.done) { clock += dt; q.step(dt); g.step(dt); if (clock > 200) throw new Error('гра не закінчується'); }
    return { log, clock, seat: q.value.i };
  };
  for (const n of [2, 3, 6]) {
    const a = run(n, 60), b = run(n, 30), c = run(n, 144), fires = a.log.filter(x => x[1] === 'fire');
    ok(Math.abs(a.clock - b.clock) < .15 && Math.abs(a.clock - c.clock) < .15 && a.seat === b.seat, n + ' людей: темп не залежить від частоти кадрів', [a, b, c].map(x => x.clock.toFixed(2)).join(' / ') + ' с');
    ok(fires.length === n - 1, n + ' людей: пострілів ' + (n - 1));
    ok(fires.every(f => (((Math.round(f[3]) - f[2]) % 6) + 6) % 6 === 0 && Math.abs(f[3] - Math.round(f[3])) < .01), n + ' людей: у мить пострілу під курком саме та камора');
    ok(a.log.filter(x => x[1] === 'snd' && x[2] === 'shot').every((x, i) => x[0] === fires[i][0]), n + ' людей: звук пострілу — у тому самому кадрі, що й спалах');
    const cock = a.log.filter(x => x[1] === 'snd' && x[2] === 'cock'); ok(cock.length === n - 1 && cock.every(x => x[5] === 1), n + ' людей: курок клацає рівно тоді, коли став на бойовий взвод');
    ok(!a.log.some(x => x[1] === 'round' && !x[3]), n + ' людей: патрони з барабана ніхто не виймає — вибулий іде вперед пострілом');
    let last = 0, back = 0; for (const x of a.log) if (x[1] === 'spin') { if (x[2] < last - .04) back++; last = x[2]; } ok(!back && last > 14 * (n - 1), n + ' людей: барабан ніколи не стрибає назад, кут лише росте', 'дійшов до ' + last.toFixed(0) + ' зубців');
    ok(a.clock - fires[n - 2][0] < .9, n + ' людей: від останнього пострілу до плаката менше секунди', (a.clock - fires[n - 2][0]).toFixed(2) + ' с');
    let still = true; for (let i = 0; i < a.log.length; i++) if (a.log[i][1] === 'random') { const next = a.log.slice(i).find(x => x[1] === 'snd'); if (Math.abs(a.log[i][3] - Math.round(a.log[i][3])) > .001 || !next) still = false; } ok(still, n + ' людей: хто вибуває, вирішено до початку прокруту');
    if (n === 6) console.log('ритм (6 людей): уся гра ' + a.clock.toFixed(1) + ' с');
  }
  /* порядок пострілу — той самий, що в старому режимі (revolver3d.js, play і fire): прокрут 1,7 с на 3 оберти й докрут однією кривою 1−(1−t)^3,6, за перші 0,26 с курок на взводі,
     став → 0,26 с спокою → курок падає 0,09 с → постріл; далі барабан не рухається 1,32 с. Крок 1 мс, тож похибка — мілісекунди. Однаково для кожного пострілу й будь-якої кількості людей */
  const beats = new Set(), ways = new Set(), wrong = []; let curve = 0, shots = 0;
  for (const n of [2, 3, 4, 5, 6]) for (const seed of [7, 91, 5003]) {
    const { log } = run(n, 1000, seed), snd = c => log.filter(x => x[1] === 'snd' && x[2] === c), S = snd('spin'), Z = snd('stop'), F = log.filter(x => x[1] === 'fire'), R_ = log.filter(x => x[1] === 'random'), gone = log.filter(x => x[1] === 'gone'), und = log.filter(x => x[1] === 'under' && x[2] >= 0);
    F.forEach((f, i) => { shots++; const t0 = S[i][0], from = S[i][3], to = Z[i][3], way = to - from, no = (c, w) => { if (!c && wrong.length < 9) wrong.push([n, seed, i, w]); }; ways.add(Math.round(way));
      beats.add([Z[i][0] - t0, f[0] - Z[i][0], S[i + 1] ? S[i + 1][0] - f[0] : 1.32].map(v => (Math.round(v * 100) / 100).toFixed(2)).join(' + '));
      no(R_[i][0] <= t0 && Math.abs(R_[i][3] - from) < 1e-6, 'кого — вирішено до прокруту'); no(way > 17.99 && way < 23.01 && Math.abs(way - Math.round(way)) < 1e-6, 'три оберти й докрут, а не ' + way.toFixed(2));
      for (const x of log) if (x[1] === 'spin' && x[0] > t0 && x[0] <= Z[i][0]) curve = Math.max(curve, Math.abs(x[2] - (from + way * (1 - (1 - Math.min(1, (x[0] - t0) / 1.7)) ** 3.6))));
      const ham = log.filter(x => x[1] === 'ham' && x[0] > t0 && x[0] < f[0]); no(ham.filter(x => x[0] < t0 + .262).every((x, j, a) => !j || x[2] >= a[j - 1][2]) && ham.some(x => x[2] === 1 && x[0] <= t0 + .263) && !ham.some(x => x[0] > t0 + .263 && x[0] < Z[i][0] + .259 && x[2] !== 1), 'курок зведено за 0,26 с і тримається');
      no(!log.some(x => x[1] === 'spin' && x[0] > Z[i][0] && x[0] < (S[i + 1] ? S[i + 1][0] : 1e9) && Math.abs(x[2] - to) > 1e-6), 'після зупинки барабан стоїть до наступного прокруту'); if (S[i + 1]) no(Math.abs(S[i + 1][3] - to) < 1e-6, 'новий прокрут — з того самого місця');
      no(und[i][2] === f[2] && und[i][0] === Z[i][0], 'хто під курком, видно в мить зупинки'); no(gone[i][2] === f[2] && Math.abs(gone[i][0] - f[0] - .32) < .003, 'нік гасне, щойно патрон пішов'); });
  }
  ok(!wrong.length, 'кожен постріл — за порядком старого режиму', shots + ' пострілів ' + JSON.stringify(wrong)); ok(beats.size === 1 && beats.has('1.70 + 0.35 + 1.32'), 'темп однаковий завжди: прокрут, від зупинки до пострілу, спокій', [...beats].join(' | ')); ok(curve < .06, 'прокрут — одна плавна крива, без зубців і ривків', 'найбільше відхилення ' + curve.toFixed(3) + ' камори'); ok([...ways].every(w => w >= 18 && w <= 23) && ways.size > 3, 'докрут залежить лише від того, кого обрано', [...ways].sort().join(' '));
  console.log('порядок: ' + shots + ' пострілів, ' + [...beats].join(' | ') + ' с');
  // ніки: два розміри, скорочення цілими знаками
  const w = (s, px) => R.letters(s).length * px * .5;
  ok(R.fitNick('katya', 100, 20, 15, w).join() === 'katya,20', 'короткий нік — великий'); ok(R.fitNick('GlebusMaximu', 100, 20, 15, w).join() === 'GlebusMaximu,15', 'довший — менший');
  const cut = R.fitNick('👨‍👩‍👧‍👦🔥🐺Волк Одиночка 2005', 60, 20, 15, w); ok(cut[0].endsWith('…') && w(cut[0], 15) <= 60 && cut[0].startsWith('👨‍👩‍👧‍👦🔥🐺'), 'задовгий ріжеться цілими знаками', cut[0]);
  ok(R.tidy('\u202Eevil\u202C') === 'evil' && R.tidy('\u3164') === '—' && R.tidy('  a \n b ') === 'a b', 'невидимі й керівні знаки не ламають рядок');
}

/* ══ спільне для браузера ══ */
const { launch } = await import('./br3_cdp.mjs');
const at = async (b, sel) => { const p = await b.eval(`await (async()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;await Promise.race([Promise.all(e.getAnimations().map(a=>a.finished)).catch(()=>{}),new Promise(r=>setTimeout(r,900))]);const r=e.getBoundingClientRect();return r.width?[r.x+r.width/2,r.y+r.height/2]:null})()`); if (!p) throw new Error('немає на екрані: ' + sel); return p; };
const move = (b, x, y) => b.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
const press = async (b, x, y, n = 1) => { for (const type of ['mousePressed', 'mouseReleased']) await b.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: n }); };
const click = async (b, sel, times = 1) => { const [x, y] = await at(b, sel); await move(b, x, y); for (let i = 1; i <= times; i++) await press(b, x, y, i); };
const until = async (b, js, ms = 60000) => { const t = Date.now(); for (;;) { if (await b.eval('!!(' + js + ')').catch(() => false)) return true; if (Date.now() - t > ms) throw new Error('не дочекався: ' + js + '\n' + b.logs.slice(-6).join('\n')); await sleep(12); } };
const shot = async (b, name) => { if (pics) { fs.mkdirSync(pics, { recursive: true }); await b.shot(path.join(pics, name + '.png')); } };
const errors = b => b.logs.filter(l => /^EXCEPTION|^error/.test(l));
// час гри ×N: так само, як kpspeed.js — підміна часу кадру; крім того рахуємо кадри, щоб бачити, що після закриття роботи нуль
const FAST = n => `(()=>{const raf=requestAnimationFrame.bind(window);let v=0,l=0;window.__speed=${n};window.__rafs=0;window.requestAnimationFrame=f=>raf(t=>{window.__rafs++;if(t!==l){v+=(t-l)*(l?window.__speed:0);l=t}f(v+1000)})})();`;
const demoUrl = (s, q = '') => `http://localhost:${s.port}/assets/revolver2/demo.html?${flat ? 'stage=/tools/rev2_flat.mjs&' : opt('stage', '') ? 'stage=' + opt('stage', '') + '&' : ''}${q}`;
const GAME = `(window.demo&&demo.m.session()||null)`;

async function open(q = '', o = {}) {
  const s = await serve(), b = await launch({ w: o.w || 1600, h: o.h || 900, args: o.args || [], solo: !!o.solo });
  if (o.before) await b.cmd('Page.addScriptToEvaluateOnNewDocument', { source: o.before });
  if (o.speed !== 1) await b.cmd('Page.addScriptToEvaluateOnNewDocument', { source: FAST(o.speed || 4) });
  await b.goto(demoUrl(s, q), 'window.READY'); return { s, b, end: async () => { await b.close(); await s.close(); } };
}
// що на екрані після гри: смужки на денцях (хто вибув, хто лишився), переможець, чи влазять підписи
const LOOK = `(()=>{const q=s=>[...document.querySelectorAll(s)],W=innerWidth,H=innerHeight,over=q('.r2-nick').filter(e=>e.firstChild.scrollWidth>e.clientWidth+2).map(e=>e.textContent),
  w=q('.r2-win.on').map(e=>{const r=e.firstChild.getBoundingClientRect();return {t:e.textContent,in:r.left>=0&&r.right<=W+1&&r.bottom<=H,px:parseFloat(getComputedStyle(e).fontSize)}});
  return {over,win:w,out:q('.r2-nick.gone').length,live:q('.r2-nick.win').length,all:q('.r2-nick').length,after:q('.r2-after button').length}})()`;

// щокадру, від заряджання до кінця, зокрема весь прокрут: (1) кожна смужка їде зі СВОЄЮ каморою — торкається її денця або стоїть впритул, місце взято з того самого кадру сцени; (2) поки барабан стоїть і зброю не підкидає, жодна не зрушує ні на піксель;
// (3) жодні дві не лежать одна на одній; (4) поки камера стоїть, усі смужки на екрані; (5) кут барабана не стрибає назад. game — вираз гри (сторінка показу або сайт)
const WATCHER = game => `(()=>{const D=window.__sides={n:0,bad:[],still:0,max:0,who:'',lap:[],back:0,ride:0,off:0,step:0,v:0,hid:0},at=new Map(),ang=[],tm=[],hit=new Set(),f=()=>{const g=${game};if(!g||g.phase==='done'||D.stop)return;requestAnimationFrame(f);
  g.sides.forEach((s,k)=>{const q=g.guns[k];if(ang[k]!==undefined){if(q.at<ang[k]-1e-6)D.back++;D.step=Math.max(D.step,q.at-ang[k]);if(!k&&g.clock>tm[k])D.v=(q.at-ang[k])/(g.clock-tm[k])}ang[k]=q.at;tm[k]=g.clock;const gun=g.st.gun(k),still=q.still&&!gun.kick,box=[],T={};
    for(const m of s.men){const e=m.tag;if(e.style.visibility!=='visible'){at.delete(e);if(g.phase==='play')D.hid++;continue}const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2,p=at.get(e),key=innerWidth+'x'+innerHeight+(q.ajar>.5);box.push([m,b]);
      if(!still||!m.set)at.delete(e);else if(p&&p[2]===key){D.still++;const d=Math.hypot(x-p[0],y-p[1]);if(d>D.max){D.max=Math.round(d*100)/100;D.who=m.text+' '+g.phase+' '+g.clock.toFixed(2)}}else at.set(e,[x,y,key]);   /* m.set — останній кадр руху вже намальовано (сцена малює не кожен кадр монітора) */
      gun.anchor(m.i,T);D.n++;if(!q.still)D.ride++;const far=Math.hypot(Math.max(b.x-T.x,0,T.x-b.right),Math.max(b.y-T.y,0,T.y-b.bottom))/T.r;D.off=Math.max(D.off,Math.round(far*100)/100);if(far>1.3&&D.bad.length<9)D.bad.push([k,m.text,m.st,+q.at.toFixed(2),+far.toFixed(2),Math.round(T.r),g.phase])}
    for(let i=0;i<box.length;i++)for(let j=0;j<i;j++){const a=box[i][1],b=box[j][1],w=Math.min(a.right,b.right)-Math.max(a.x,b.x),h=Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y),id=box[i][0].text+' / '+box[j][0].text;if(w>1&&h>1&&!hit.has(id)){hit.add(id);D.lap.push([id,Math.round(w),Math.round(h),g.phase,+q.at.toFixed(2)])}}})};requestAnimationFrame(f)})()`;
const judge = (name, w) => { ok(w.n > 20 && w.ride > 20 && !w.bad.length, name + ': ніки весь час при своїх каморах, зокрема весь прокрут', w.n + ' замірів, на ходу ' + w.ride + ', найдалі ' + w.off + ' радіуса денця; ' + JSON.stringify(w.bad.slice(0, 3))); ok(w.still > 30 && w.max <= .05, name + ': поки барабан стоїть (заряджання, очікування, пауза перед пострілом і після), ніки нерухомі', w.still + ' замірів, найбільший зсув ' + w.max + ' px ' + w.who);
  ok(!w.hid, name + ': під час гри ніки не зникають', w.hid); ok(!w.lap.length, name + ': два ніки ніколи не лежать один на одному', JSON.stringify(w.lap.slice(0, 4))); ok(!w.back, name + ': барабан не стрибає назад', w.back); };

/* ══ 3. Сторінка показу: справжня миша, 2 / 3 / 6 людей, дві платформи, довгі ніки ══ */
if (wants('demo')) {
  const t = Date.now(), { b, s, end } = await open();
  try {
    ok(![...s.sent.keys()].some(k => /rev2|stage|gun|kpsfx/.test(k)), 'сторінка показу: до першого кліку гра нічого не качає', [...s.sent.keys()].join(' '));
    for (const [btn, n] of [['6', 6], ['3', 3], ['2', 2], ['duo', 10], ['long', 6]]) {
      await click(b, `#bar [data-g="${btn}"]`); await until(b, `window.demo&&demo.kind==='${btn}'&&demo.m.session()`); await b.eval(WATCHER('demo.m.session()')); await until(b, `document.querySelector('.r2-go')`); await sleep(350); await shot(b, 'gra_' + btn + '_0gotovo');
      ok(await b.eval(`document.querySelectorAll('.r2-nick').length`) === n, btn + ': у кожного, хто грає, є своя смужка');
      await click(b, '.r2-go', btn === '6' ? 2 : 1);                     // подвійний клік — одна гра
      await until(b, 'demo.out.length'); await shot(b, 'gra_' + btn + '_1postril');
      await until(b, 'demo.done', 90000); judge(btn, await b.eval('__sides')); await sleep(300); await shot(b, 'gra_' + btn + '_2peremozhec');
      const r = await b.eval(`({sides:demo.sides.map(s=>s.names),out:demo.out,done:demo.done})`), v = await b.eval(LOOK), two = r.sides.length > 1;
      ok(r.done.names.length === r.sides.length && r.done.names.every((w, k) => r.sides[k].includes(w) && !r.out.some(o => o[0] === k && o[1] === w)), btn + ': переможець — той, хто лишився', r.done.names.join(', '));
      ok(r.out.length === n - r.sides.length && r.done.winners.every((w, k) => w.name === r.done.names[k] && w.side === (two ? ['main', 'yt'][k] : null) && w.source === 'demo' && 'proof' in w), btn + ': кожного вибулого названо один раз, результат несе сторону й джерело випадку');
      ok(v.out === n - r.sides.length && v.live === r.sides.length, btn + ': смужки знають, хто вибув і хто лишився', JSON.stringify([v.out, v.live])); ok(!v.over.length, btn + ': жоден нік не вилазить за свою смужку', JSON.stringify(v.over));
      ok(v.win.length === r.sides.length && v.win.every(w => w.in && w.px >= 22), btn + ': нік переможця великий і весь на екрані', v.win.map(w => w.t + ' ' + w.px + 'px').join(' · ')); ok(v.after === 2, btn + ': після гри є «Ещё раз» і «Завершить»'); await click(b, '#poster button + button'); await sleep(60); await shot(b, 'gra_' + btn + '_3pislya');
    }
    await click(b, '.r2-after button'); await until(b, `!demo.done&&document.querySelector('.r2-go')`); ok(true, '«Ещё раз» починає нову гру з повним барабаном'); ok(await b.eval(`document.querySelectorAll('.r2-nick').length===6&&!document.querySelector('.r2-nick.gone,.r2-nick.shot,.r2-win.on')`), '«Ещё раз»: слідів минулої гри немає');
    await click(b, '.r2-x'); ok(await b.eval(`!${GAME}&&!document.getElementById('game').childElementCount`), '«✕» закриває');
    ok(!errors(b).length, 'без помилок у консолі', errors(b).slice(0, 3).join(' | '));
  } catch (e) { ok(false, 'показ: ' + e.message); } finally { await end(); }
  console.log('показ: ' + secs(t));
}

/* ══ 4. Закриття на кожному етапі, повторний старт під час завантаження, розмір вікна, схована вкладка, втрата відеокарти ══ */
if (wants('close')) {
  const t = Date.now(), { b, end } = await open('', { speed: 3 });
  try {
    await b.eval(`start('6'),stop()`); await sleep(700); ok(await b.eval(`!${GAME}&&!document.getElementById('game').childElementCount`), 'закрили, поки вантажилось: на екрані нічого');
    const steps = [['лампа щойно загорілась', `${GAME}&&${GAME}.frames>0`], ['патрони сідають', `document.querySelectorAll('.r2-nick').length===6&&${GAME}.sides[0].men.filter(m=>m.on).length===3`], ['чекає на кнопку', `document.querySelector('.r2-go')`], ['барабан крутиться', `!${GAME}.guns[0].still&&${GAME}.guns[0].ham===1`, 1], ['під курком, перед пострілом', `document.querySelector('.r2-nick.under')&&${GAME}.guns[0].still`, 1],
      ['щойно вистрілив', 'demo.out.length===1', 1], ['патрон пішов, нік погас', `demo.out.length===1&&document.querySelector('.r2-nick.gone')`, 1], ['останні двоє', `${GAME}.guns[0].left.length===2&&!${GAME}.guns[0].still`, 1], ['останній постріл щойно пролунав', 'demo.out.length===5', 1], ['після гри', 'demo.done', 1]];
    for (const [name, when, go] of steps) {
      await b.eval(`start('6')`); if (go) { await until(b, `document.querySelector('.r2-go')`); await click(b, '.r2-go'); } await until(b, when);
      await b.eval(`stop()`); const n = await b.eval('__rafs'); await sleep(260); const v = await b.eval(`({live:!!${GAME},left:document.getElementById('game').childElementCount,raf:__rafs-${n},done:!!demo.done})`);
      ok(!v.live && !v.left && v.raf <= 1, 'закрили, коли ' + name + ': екран чистий, кадрів нуль', JSON.stringify(v)); if (name !== 'після гри') ok(!v.done, 'закрили, коли ' + name + ': переможця не записано');
    }
    // два старти поспіль, поки перший ще вантажиться
    await b.eval(`demo.m.closeRevolver(true)`); await b.eval(`start('6'),new Promise(r=>setTimeout(r,30)).then(()=>{start('3')})`); await until(b, `document.querySelector('.r2-go')`); ok(await b.eval(`document.querySelectorAll('.r2-nick').length===3&&document.querySelectorAll('.rev2').length===1`), 'другий старт під час завантаження: на екрані лише друга гра');
    await click(b, '.r2-go'); await until(b, 'demo.done'); ok(await b.eval('demo.out.length') === 2, 'другий старт під час завантаження: пострілів стільки, скільки треба');
    // навели, поки грав би один револьвер, а стартувало два: сцена та сама, вдруге не будується
    if (flat) { const v = await b.eval(`await (async()=>{demo.m.closeRevolver(true);await new Promise(r=>setTimeout(r,60));const n=window.__stages,F=await import('/tools/rev2_flat.mjs');F.createStage.slow=60;demo.m.preload({guns:1,make:F.createStage});await new Promise(r=>setTimeout(r,20));start('duo');return n})()`); await until(b, `document.querySelector('.r2-go')`); const w = await b.eval(`({n:window.__stages,guns:${GAME}.st.guns,nicks:document.querySelectorAll('.r2-tags .r2-nick').length})`); ok(w.n === v + 1 && w.guns === 2 && w.nicks === 10, 'готували один револьвер, а стартувало два: сцену створено один раз', JSON.stringify([v, w])); await b.eval(`stop(),import('/tools/rev2_flat.mjs').then(F=>{F.createStage.slow=5})`); }
    // ще одна гра просто поверх тієї, що йде
    await b.eval(`start('6')`); await until(b, `document.querySelector('.r2-go')`); await click(b, '.r2-go'); await until(b, 'demo.out.length===2'); await b.eval(`start('duo')`); await until(b, `document.querySelector('.r2-go')&&document.querySelectorAll('.r2-nick').length===10`); ok(await b.eval(`document.querySelectorAll('.rev2').length===1&&document.querySelectorAll('.r2-plat').length===2`), 'нова гра посеред старої: стара обірвалась начисто');
    // розмір вікна посеред гри
    await click(b, '.r2-go'); for (const [w, h] of [[1280, 720], [900, 700], [390, 780], [2560, 1080], [1600, 900]]) { await b.size(w, h); await sleep(260); const v = await b.eval(`(()=>{const c=document.querySelector('.r2-cv').getBoundingClientRect();return {c:[c.width,c.height],v:(${LOOK})}})()`); ok(Math.abs(v.c[0] - w) < 2 && Math.abs(v.c[1] - h) < 2 && !v.v.over.length, 'вікно ' + w + '×' + h + ': сцена й підписи підлаштувались', JSON.stringify(v)); await shot(b, 'vikno_' + w + 'x' + h); }
    // вкладку сховали: кадрів немає, гра стоїть; повернулись — іде далі з того самого місця
    await b.eval(`start('6')`); await until(b, `document.querySelector('.r2-go')`); await click(b, '.r2-go'); await until(b, 'demo.out.length===1');
    const c0 = await b.eval(`(()=>{window.__raf0=window.requestAnimationFrame;window.__held=[];window.requestAnimationFrame=f=>{__held.push(f);return 1};return ${GAME}.clock})()`); await sleep(2500);
    const c1 = await b.eval(`(()=>{const c=${GAME}.clock;document.dispatchEvent(new Event('visibilitychange'));window.requestAnimationFrame=__raf0;__held.splice(0).forEach(f=>requestAnimationFrame(f));return c})()`); await sleep(120); const c2 = await b.eval(`${GAME}.clock`);
    ok(c1 - c0 < .2 && c2 - c1 < 1, 'схована вкладка: гра стоїть і продовжується без стрибка', [c0, c1, c2].map(v => v.toFixed(2)).join(' → ')); await until(b, 'demo.done'); ok(await b.eval('demo.out.length') === 5, 'схована вкладка: усі постріли на місці');
    // відеокарта «зникла» посеред гри: картинки немає, а переможець є
    await b.eval(`start('3')`); await until(b, `document.querySelector('.r2-go')`); await click(b, '.r2-go'); await until(b, `!${GAME}.guns[0].still`); await b.eval(`(()=>{const c=document.querySelector('.r2-cv'),g=c.getContext('webgl2'),x=g&&g.getExtension('WEBGL_lose_context');if(x)x.loseContext()})()`); await until(b, 'demo.done'); ok(await b.eval('demo.done.names.length') === 1, 'відеокарта зникла посеред гри: переможця однаково визначено');
    ok(!errors(b).length, 'без помилок у консолі', errors(b).slice(0, 3).join(' | '));
  } catch (e) { ok(false, 'закриття: ' + e.message); } finally { await end(); }
  console.log('закриття й перезапуски: ' + secs(t));
}

/* ══ 5. Сайт: справжня сторінка, host.js підкладає перевірка, запис переможця — заглушка ══ */
async function site() {
  const V = /const V = '(\w+)'/.exec(fs.readFileSync(path.join(HERE, '../public/revolver2/host.js'), 'utf8'))[1];
  const port = 4380 + Math.floor(Math.random() * 15), pr = spawn(process.execPath, [path.join(HERE, 'preview.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  const U = `http://localhost:${port}/`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(U)).ok) break; } catch { /* ще стартує */ } await sleep(100); }
  // зовнішні запити (random.org, аватарки) перевірка відповідає сама: швидко й назовні нічого не йде
  const visit = async ({ flag = true, before = '', speed = 4, dead = false, solo = false } = {}) => {
    const b = await launch({ w: 1600, h: 900, solo });
    await b.cmd('Network.enable'); await b.cmd('Network.setBlockedURLs', { urls: ['*/api/avatar/*', '*/api/userinfo/*'] }); const ws = b.cmd; await ws('Page.addScriptToEvaluateOnNewDocument', { source: `${flag ? `localStorage.setItem('kp_rev2','1');` : `localStorage.removeItem('kp_rev2');`}
      (()=>{const f=window.fetch.bind(window),J=o=>new Response(JSON.stringify(o),{headers:{'Content-Type':'application/json'}});window.__gets=[];window.fetch=(u,o)=>{const s=String(u&&u.url||u);window.__gets.push(s);if(s.includes('/api/random/perm')){const n=+new URL(s,location).searchParams.get('n'),a=Array.from({length:n},(_,i)=>i);for(let i=n-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return new Promise(r=>setTimeout(()=>r(J({order:a,source:'random.org',proof:{url:'https://example.test/proof',serial:7}})),window.__slow||60))}if(/\\/api\\/(userinfo|avatar)\\//.test(s))return Promise.resolve(new Response('{}',{status:404}));return f(u,o)}})();${before}` });
    if (speed !== 1) await ws('Page.addScriptToEvaluateOnNewDocument', { source: FAST(speed) });
    await b.goto(U, `typeof startGame==='function'&&typeof KPDuo==='object'`); await until(b, 'state.participants.length>10');
    // --flat: замість справжньої сцени — заглушка (карта імпорту)
    if (flat) await b.eval(`(()=>{const s=document.createElement('script');s.type='importmap';s.textContent=JSON.stringify({imports:{[location.origin+'/assets/revolver2/stage.js?v=${V}']:'data:text/javascript;base64,${(dead ? Buffer.from('export async function createStage(){throw new Error("no webgl2")}') : fs.readFileSync(path.join(HERE, 'rev2_flat.mjs'))).toString('base64')}'}});document.head.appendChild(s)})()`);
    await b.eval(`(()=>{window.__won=[];window.addWinner=(name,opt)=>{__won.push([name,opt||null])};window.__old=0;const o=window.runRevolver;window.runRevolver=function(){__old++;return o.apply(this,arguments)};return new Promise(ok=>{const s=document.createElement('script');s.src='/assets/revolver2/host.js';s.onload=ok;document.body.appendChild(s)})})()`);
    return b;
  };
  return { visit, stop: () => pr.kill() };
}
if (wants('site')) {
  const t = Date.now(), { visit, stop } = await site(), NOW = `__rev2()`;
  const got = `performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname).filter(p=>p.startsWith('/assets/revolver2/')&&!p.endsWith('host.js'))`;
  const RUN = `(document.querySelector('#revolver-overlay .rev2')&&true)`;
  try {
    let b = await visit();
    try {
      await sleep(1500); ok((await b.eval(got)).length === 0, 'сайт: доки не навели на картку, новий режим не качає нічого', (await b.eval(got)).join(' '));
      const [x, y] = await at(b, '.mode-tile[data-mode="revolver"]'); await move(b, x - 3, y - 3); await move(b, x, y); await sleep(700); ok((await b.eval(got)).some(p => p.endsWith('rev2.js')), 'сайт: навели на картку — почав готуватись', (await b.eval(got)).join(' '));
      await click(b, '.mode-tile[data-mode="revolver"]'); await b.eval(`KPDuo.set(false)`); await sleep(200);
      await click(b, '.hero-start', 2); await until(b, `document.querySelector('#revolver-overlay .r2-go')`); await sleep(300); await shot(b, 'sait_1gotovo');
      ok(await b.eval(`phase==='racing'&&document.querySelectorAll('.r2-nick').length===6&&document.querySelectorAll('.rev2').length===1&&!document.getElementById('revolver-frame').getClientRects().length&&!document.getElementById('revolver-overlay-hint').getClientRects().length`), 'сайт: подвійний СТАРТ — одна гра на шістьох, старої розмітки не видно');
      await click(b, '.r2-go'); await until(b, '__won.length', 90000); await shot(b, 'sait_2peremozhec');
      const v = await b.eval(`({won:__won,phase,out:document.querySelectorAll('.r2-nick.gone').length,win:document.querySelector('.r2-win.on').textContent,parts:state.participants.includes(__won[0][0]),old:__old,src:lastRollSource,after:[...document.querySelectorAll('.r2-after button')].map(e=>e.textContent)})`);
      ok(v.won.length === 1 && v.parts && v.won[0][1] && v.won[0][1].side === null && v.phase === 'done' && v.out === 5 && v.old === 0, 'сайт: переможця записано один раз тим самим викликом, що й раніше', JSON.stringify(v)); ok(v.after.join() === 'Ещё раз,Завершить', 'сайт: кнопки після гри', v.after.join());
      // «Ещё раз»: random.org ще думає, а револьвер уже на столі
      await b.eval('__slow=900'); await click(b, '.r2-after button'); await sleep(350); ok(await b.eval(`(${NOW}).frames>0&&!document.querySelector('.r2-nick,.r2-win.on')&&phase!=='racing'`), 'сайт: «Ещё раз» — сцена на екрані, поки random.org ще набирає людей'); await until(b, `document.querySelector('.r2-go')`); ok(await b.eval(`phase==='racing'&&document.querySelectorAll('.rev2').length===1&&document.querySelectorAll('.r2-tags .r2-nick').length===6`), 'сайт: «Ещё раз» — нова гра');
      // хрестик перепитує; «Остаться» — гра йде; «Выйти» — закрито
      await click(b, '.r2-go'); await until(b, `document.querySelector('.r2-nick.shot,.r2-nick.gone')`); await click(b, '.r2-x'); await until(b, `document.querySelector('#kp-exit.on')`); await sleep(250); await click(b, '.kp-exit-stay'); await until(b, `document.querySelectorAll('.r2-nick.shot,.r2-nick.gone').length>1`); ok(true, 'сайт: «✕» перепитує, «Остаться» — гра триває');
      await click(b, '.r2-x'); await until(b, `document.querySelector('#kp-exit.on')`); await sleep(250); await click(b, '.kp-exit-go'); await sleep(200); const c = await b.eval(`({phase,vis:document.getElementById('revolver-overlay').className,root:document.querySelectorAll('.rev2-root').length,won:__won.length})`); ok(c.phase === 'idle' && !c.vis && !c.root && c.won === 1, 'сайт: «Выйти» посеред гри — панель чиста, нікого не записано', JSON.stringify(c));
      // закрили, поки random.org ще відповідає
      await b.eval('__slow=600'); await click(b, '.hero-start'); await sleep(150); ok(await b.eval(`(${NOW}).frames>0&&revPicking`), 'сайт: СТАРТ — сцена на екрані ще до відповіді random.org'); await b.eval(`closeRevolverOverlay()`); await sleep(1100); ok(await b.eval(`phase==='idle'&&!${RUN}&&!document.getElementById('revolver-overlay').classList.contains('visible')`), 'сайт: закрили, поки набирали людей, — гра не відкривається сама');
      // дві платформи: два револьвери, два переможці, кожен зі своєю стороною
      await b.eval(`__slow=60,__won.length=0,KPDuo.set(true)`); await click(b, '.hero-start'); await until(b, `document.querySelector('.r2-go')`); await sleep(300); await shot(b, 'sait_3dvi_platformy');
      ok(await b.eval(`[...document.querySelectorAll('.r2-plat')].map(e=>e.textContent).join()==='Kick,YouTube'`), 'сайт: два револьвери підписані Kick і YouTube');
      await click(b, '.r2-go'); await until(b, '__won.length>1', 90000); await sleep(700); await shot(b, 'sait_4dva_peremozhci'); const d = await b.eval(`({won:__won,yt:state.ytPlayers,card:document.getElementById('winner-announce').classList.contains('duo'),cards:KPDuo.cards.map(c=>[c.name,c.side]),proof:document.querySelectorAll('.duo-stage a.wa-source').length})`), yt = new Set(d.yt);
      ok(d.won.length === 2 && d.won[0][1].side === 'main' && d.won[1][1].side === 'yt' && !yt.has(d.won[0][0]) && yt.has(d.won[1][0]) && d.won.every(w => w[1].quiet), 'сайт: записано двох, кожен зі свого списку', JSON.stringify(d.won)); ok(d.card && d.cards.length === 2 && d.proof === 2, 'сайт: картка на двох, у кожного своя перевірка random.org');
      // «Рерол Kick» — лише один револьвер
      await b.eval(`KPDuo.reroll('main')`); await until(b, `document.querySelector('.r2-go')&&document.querySelectorAll('.r2-nick').length&&document.querySelectorAll('.r2-plat').length<2`); ok(true, 'сайт: «Рерол Kick» — один револьвер'); await b.eval(`setGameMode('roulette')`); await sleep(200); ok(await b.eval(`!${RUN}&&phase==='idle'`), 'сайт: інший режим закриває гру');
      ok(!errors(b).length, 'сайт: без помилок у консолі', errors(b).slice(0, 4).join(' | '));
    } finally { await b.close(); }
    // прапорець вимкнений: жодного сліду
    b = await visit({ flag: false }); try { const [x, y] = await at(b, '.mode-tile[data-mode="revolver"]'); await move(b, x - 3, y); await move(b, x, y); await sleep(600); ok((await b.eval(got)).length === 0 && !(await b.eval('window.KP_REV2')), 'сайт: без ?rev=2 host.js нічого не робить'); } finally { await b.close(); }
    // машина без WebGL 2: грає старий режим
    b = await visit({ before: `(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t){return /^webgl/.test(t)?null:g.apply(this,arguments)}})();`, speed: 1, dead: true }); try { await click(b, '.mode-tile[data-mode="revolver"]'); await b.eval(`KPDuo.set(false)`); await sleep(200); await click(b, '.hero-start'); await until(b, '__old>0', 8000); await until(b, `getComputedStyle(document.getElementById('revolver-overlay-controls')).display!=='none'&&document.querySelectorAll('.rev-chamber').length===6`, 15000); ok(await b.eval(`__old===1&&!${RUN}`), 'сайт: без WebGL 2 грає старий режим'); } finally { await b.close(); }
  } catch (e) { ok(false, 'сайт: ' + e.message); } finally { stop(); }
  console.log('сайт: ' + secs(t));
}

/* ══ 6. Кнопка ×2 сайту: справжня сторінка, справжній kpspeed.js, справжня миша. Швидко, повільно, раз увімкнули — раз вимкнули, на кожному етапі,
   один револьвер і два, під плакатом і після нього, «Ещё раз» із уже ввімкненою кнопкою ══ */
if (wants('speed')) {
  const t = Date.now(), { visit, stop } = await site();
  // звуки: скільки їх грає одразу (годинник звуку ×2 не прискорює); прокрут — окремий <audio>, один на постріл, і замовкає разом із барабаном
  const HEAR = `(()=>{const S=window.__snd={n:0,most:0,list:[],spin:[]},P=AudioBufferSourceNode.prototype,o=P.start;P.start=function(w,off,d){const t=this.context.currentTime;S.n++;S.list=S.list.filter(e=>e>t);const len=(this.buffer?this.buffer.duration-(off||0):0);S.list.push(t+(len>1?.3:Math.min(len,.12)));S.most=Math.max(S.most,S.list.length);return o.apply(this,arguments)};
    const M=HTMLMediaElement.prototype,p=M.play;M.play=function(){if(/rev-spin/.test(this.src))S.spin.push([this,this.playbackRate,KPSpeed.speed]);return p.apply(this,arguments)}})();`;
  const G = `(window.__rev2&&__rev2())`, x2 = b => b.eval(`(()=>{const e=document.querySelector('#kp-speed.show');if(!e)return null;const r=e.getBoundingClientRect();return r.width?[r.x+r.width/2,r.y+r.height/2]:null})()`).then(async p => { if (p) { await move(b, ...p); await press(b, ...p); } return !!p; });
  const STAGE = `(()=>{const g=${G};if(!g)return '-';const q=g.guns[0];if(!q||g.phase==='load')return 'заряджання';if(g.phase!=='play')return g.phase;return !q.still?(window.__sides&&__sides.v<3&&q.ham===1?'повільно':'прокрут'):q.ham>.5?'курок':'пауза'})()`;
  const game = async (b, name, { gap = 0, plan = null, two = false, keep = false }) => {   // plan: { етап: скільки разів натиснути }; gap — тиснути весь час через стільки мс
    const n0 = await b.eval('__won.length'); if (await b.eval(`!!document.querySelector('.rev2-root .r2-after button')`)) await click(b, '.rev2-root .r2-after button'); else await click(b, '.hero-start');
    await until(b, `${G}&&${G}.frames>0&&${G}.phase!=='done'`); await b.eval(WATCHER('__rev2()')); let n = 0, went = false; const seen = {}, t0 = Date.now(), did = {};
    while (Date.now() - t0 < 70000) {
      if (await b.eval(`__won.length>${n0}`)) break; const st = await b.eval(STAGE); seen[st] = 1;
      if (st === 'ready' && !went) { if (plan && plan.ready && !did.ready) { did.ready = 1; for (let i = 0; i < plan.ready; i++) { if (await x2(b)) n++; await sleep(40); } } went = true; await click(b, '.r2-go'); continue; }
      if (plan && plan[st] && !did[st]) { did[st] = 1; for (let i = 0; i < plan[st]; i++) { if (await x2(b)) n++; await sleep(40); } }
      if (gap) { if (await x2(b)) n++; await sleep(gap); } else await sleep(15);
    }
    await sleep(120); const v = await b.eval(`({won:__won.length-${n0},phase:${G}&&${G}.phase,broken:!!(${G}&&${G}.broken),out:${G}.guns.map(g=>g.outs.length),nicks:${G}.guns.map(g=>g.names.length),speed:KPSpeed.speed,w:__sides,big:[...document.querySelectorAll('.r2-win.on')].map(e=>e.textContent),winners:__won.slice(${n0}).map(w=>w[0])})`);
    ok(v.won === (two ? 2 : 1) && v.phase === 'done' && !v.broken && v.out.every((o, k) => o === v.nicks[k] - 1) && v.big.join() === v.winners.join(), name + ': дійшла до кінця, переможця записано один раз', n + ' натискань, ' + ((Date.now() - t0) / 1000).toFixed(1) + ' с, ' + JSON.stringify([v.out, v.big])); judge(name, v.w); if (process.env.V) console.log('     етапи: ' + Object.keys(seen).join(', ') + '; найбільший крок за кадр ' + v.w.step.toFixed(2) + ' камори');
    if (!keep) { await b.eval('KPSpeed.set(false)'); } return n;
  };
  try {
    const b = await visit({ speed: 1, before: HEAR });
    try {
      await click(b, '.mode-tile[data-mode="revolver"]'); await b.eval('KPDuo.set(false)'); await sleep(400);
      ok(await b.eval(`[...document.querySelectorAll('.r2-drill, .r2-drill *')].every(e=>getComputedStyle(e).pointerEvents==='none')`), 'поки режим готується, невидима репетиція не перехоплює кліків по сайту');
      await game(b, '×2 швидко (кожні 60 мс)', { gap: 60 }); await shot(b, 'x2_a'); await game(b, '×2 повільно (кожні 700 мс)', { gap: 700 });
      await game(b, '×2 раз увімкнули під час заряджання', { plan: { 'заряджання': 1 }, keep: true }); ok(await b.eval(`document.querySelector('#kp-speed').classList.contains('on')`), '×2 лишилась натиснутою після гри');
      await game(b, '«Ещё раз» із уже ввімкненою ×2, вимкнули на прокруті', { plan: { 'прокрут': 1 } });
      await game(b, '×2 тричі на кожному етапі', { plan: { 'заряджання': 3, ready: 3, 'прокрут': 3, 'повільно': 3, 'курок': 3, 'пауза': 3 } });
      const a = await b.eval(`({n:__snd.n,most:__snd.most,spin:__snd.spin.length,rate:Math.max(...__snd.spin.map(s=>Math.abs(s[1]-s[2]/1.7))),on:__snd.spin.filter(s=>!s[0].paused).length})`); ok(a.spin === 25 && a.rate < .001 && !a.on, '×2: на кожен постріл один звук прокруту, швидкість — як у барабана, після гри тихо', JSON.stringify(a)); ok(a.n > 100 && a.most <= 7, '×2: звуки не нагромаджуються', 'щонайбільше ' + a.most + ' одразу, усього ' + a.n);
      await b.eval('__won.length=0,KPDuo.set(true)'); await b.eval('closeRevolverOverlay()'); await sleep(200);
      await game(b, 'два револьвери, ×2 кожні 250 мс', { gap: 250, two: true }); await sleep(500);
      // під плакатом сайту й після нього: кнопку тиснуть, поки картка відкрита, закривають картку — гра на місці
      ok(await b.eval(`document.getElementById('winner-announce').classList.contains('visible')&&KPSpeed.speed===1`), 'плакат сайту відкрито одразу після останнього пострілу, під ним швидкість звичайна'); await sleep(900); const c0 = await b.eval(`${G}.ticks`); await sleep(700); const c1 = await b.eval(`${G}.ticks`); ok(c1 - c0 <= 1, 'під плакатом сцена не малюється', String(c1 - c0));
      await b.eval('KPSpeed.set(true),closeAnnounce()'); await sleep(700); for (let i = 0; i < 6; i++) { await x2(b); await sleep(70); } await shot(b, 'x2_pislya_plakata'); ok(await b.eval(`document.querySelectorAll('.r2-win.on').length===2&&document.querySelectorAll('.r2-after button').length>1&&${G}.phase==='done'`), 'плакат закрили, ×2 тиснуть далі: на екрані обидва переможці й кнопки');
      await game(b, 'два револьвери, «Ещё раз» із ×2', { plan: { 'повільно': 5 }, two: true });
      ok(!errors(b).length, '×2: без помилок у консолі', errors(b).slice(0, 4).join(' | '));
    } catch (e) { await shot(b, 'x2_vpalo'); ok(false, '×2: ' + e.message, JSON.stringify(await b.eval(`({phase,mode:gameMode,revPicking,ov:document.getElementById('revolver-overlay').className,old:__old,won:__won.length,r:!!__rev2()})`).catch(x => x.message)) + b.logs.slice(-6).join(' | ')); } finally { await b.close(); }
  } catch (e) { ok(false, '×2: ' + e.message); } finally { stop(); }
  console.log('кнопка ×2: ' + secs(t));
}

/* ══ 7. Запуск: від кліку до живої картинки, кадри, байти. Мережа 50 Мбіт/с із затримкою 40 мс; профіль браузера щоразу новий — кеш шейдерів порожній ══
   Нічого не прискорено. --solo — чекати, поки інші перевірки звільнять відеокарту (для чесних чисел) */
if (wants('start')) {
  const t = Date.now(), solo = A.includes('--solo'), NET = { offline: false, latency: 40, downloadThroughput: 50e6 / 8, uploadThroughput: 20e6 / 8 };
  const WATCH = `(()=>{const M=window.__m={t0:0,live:0,gaps:[],long:[],reset(){this.t0=this.live=0;this.gaps=[];this.long=[]}},now=performance.now.bind(performance),raf=requestAnimationFrame.bind(window);
    M.now=now;M.game=()=>window.demo?demo.m.session():window.__rev2&&__rev2();
    addEventListener('click',e=>{if(!M.t0&&e.target.closest('.hero-start,#bar button'))M.t0=now()},true);
    new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(M.t0&&e.startTime+e.duration>M.t0)M.long.push([Math.round(e.startTime-M.t0),Math.round(e.duration)])})).observe({entryTypes:['longtask']});
    let p=0;const f=()=>{raf(f);const n=now();if(M.t0){if(p>M.t0)M.gaps.push([Math.round(p-M.t0),+(n-p).toFixed(1)]);if(!M.live){const s=M.game();if(s&&s.frames>0)M.live=n-M.t0}}p=n};raf(f)})();`;
  const bytes = `performance.getEntriesByType('resource').filter(e=>/revolver2/.test(e.name)&&!/host\.js/.test(e.name)).map(e=>[new URL(e.name).pathname.split('/').pop(),e.encodedBodySize])`;
  const read = async (b, after = 3000) => { await until(b, '__m.live', 30000); await sleep(after); return b.eval(`(()=>{const M=__m,w=M.gaps.filter(g=>g[0]>=M.live-5&&g[0]<M.live+3000);return {live:Math.round(M.live),worst:Math.max(0,...w.map(g=>g[1])),at:(w.find(g=>g[1]===Math.max(...w.map(x=>x[1])))||[0])[0],load:Math.max(0,...M.gaps.filter(g=>g[0]<M.live).map(g=>g[1])),long:M.long.filter(l=>l[0]<M.live+3000)}})()`); };
  const say = (name, r, max) => { ok(r.live <= max, name + ': жива картинка за ' + r.live + ' мс (межа ' + max + ')'); ok(r.worst <= 50, name + ': найдовший кадр перших трьох секунд ' + r.worst + ' мс (на ' + r.at + ' мс)', 'довгі завдання: ' + JSON.stringify(r.long)); console.log('  ' + name + ': ' + JSON.stringify(r)); };
  const s = await serve();
  try {
    for (const hover of [false, true]) {
      const b = await launch({ w: 1600, h: 900, solo });
      try {
        await b.cmd('Page.addScriptToEvaluateOnNewDocument', { source: WATCH }); await b.cmd('Network.enable'); await b.cmd('Network.emulateNetworkConditions', NET); await b.goto(demoUrl(s), 'window.READY'); await sleep(300);
        const [x, y] = await at(b, '#bar [data-g="6"]'); if (hover) { await move(b, x - 60, y + 60); await move(b, x, y); await sleep(1500); }
        await press(b, x, y); say(hover ? 'показ, навели заздалегідь' : 'показ, перший візит без наведення', await read(b), hover ? 300 : 1000);
        if (!hover) { const f = await b.eval(bytes), sum = f.reduce((q, v) => q + v[1], 0); ok(sum <= 900 * 1024, 'усе своє мережею: ' + (sum / 1024).toFixed(0) + ' КБ (межа 900)'); console.log('  ' + f.map(v => v[0] + ' ' + (v[1] / 1024).toFixed(1)).join(' · ')); }
        // ще раз — та сама сцена; потім сторінка наново — з кешу
        await b.eval('stop(),__m.reset()'); await sleep(300); await press(b, x, y); say('показ, ще раз', await read(b), 300);
        if (!hover) { await b.goto(demoUrl(s, 'x=2'), 'window.READY'); await sleep(300); await press(b, x, y); say('показ, повторний візит без наведення', await read(b), 1000); }
        // уся гра в справжньому часі: перший постріл, дим, переможець — без пауз; скрипт на кадр і робота відеокарти
        await until(b, `document.querySelector('.r2-go')`); await b.eval('__m.gaps.length=0,__m.t0=__m.now(),__m.g=__m.game(),__m.g.ms=__m.g.ticks=0'); await click(b, '.r2-go'); await until(b, 'demo.done', 60000);
        const g = await b.eval(`(()=>{const M=__m,g=M.g,S=g.st.stats||{};return {gaps:M.gaps.filter(v=>v[1]>34),n:M.gaps.length,ms:g.ms/g.ticks,tris:S.tris,calls:S.calls,gpu:S.gpu,cpu:S.cpu,px:S.px}})()`);
        ok(!g.gaps.some(v => v[1] > 50), 'уся гра без пауз: довших за 50 мс кадрів немає', JSON.stringify(g.gaps)); console.log('  гра: скрипт ' + g.ms.toFixed(2) + ' мс/кадр, сцена ' + JSON.stringify({ tris: g.tris, calls: g.calls, gpu: g.gpu, cpu: g.cpu, px: g.px }) + ', кадри понад 34 мс: ' + JSON.stringify(g.gaps)); ok(g.ms <= .8, 'скрипт на кадр ' + g.ms.toFixed(2) + ' мс (межа 0,8)');
      } finally { await b.close(); }
    }
    // справжня сторінка сайту: вибрали режим (картку навели й клацнули), трохи згодом — СТАРТ; random.org відповідає за 0,4 с
    if (!flat) {
      const { visit, stop } = await site();
      try {
        const b = await visit({ before: WATCH + 'window.__slow=400;', speed: 1, solo });
        try {
          await b.cmd('Network.emulateNetworkConditions', NET); const zero = await b.eval(bytes); ok(!zero.length, 'сайт: до наведення новий режим не качає нічого', JSON.stringify(zero));
          await b.eval('__m.t0=__m.now()'); await click(b, '.mode-tile[data-mode="revolver"]'); await b.eval('KPDuo.set(false)'); await sleep(2500); const w = await b.eval('({long:__m.long,gap:Math.max(...__m.gaps.map(g=>g[1]))})'); console.log('  сайт, готується після наведення: найдовший кадр ' + w.gap + ' мс, довгі завдання ' + JSON.stringify(w.long));
          await b.eval('__m.reset()'); await click(b, '.hero-start'); say('сайт, СТАРТ після вибору режиму', await read(b), 300);
          await until(b, `document.querySelector('.r2-go')`); await b.eval('closeRevolverOverlay(),__m.reset()'); await sleep(400); await click(b, '.hero-start'); say('сайт, СТАРТ ще раз', await read(b), 300);
        } finally { await b.close(); }
      } finally { stop(); }
    }
  } catch (e) { ok(false, 'запуск: ' + e.message); } finally { await s.close(); }
  console.log('запуск: ' + secs(t));
}

console.log((bad ? 'НЕ ВСЕ: ' : 'усе гаразд: ') + good + ' перевірок пройдено' + (bad ? ', ' + bad + ' — ні' : ''));
process.exit(bad ? 1 : 0);
