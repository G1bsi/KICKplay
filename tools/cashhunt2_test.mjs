/* tools/cashhunt2_test.mjs — перевірка нового Cash Hunt (public/cashhunt2): розкладка, цілі ігри справжньою мишею, закриття будь-якої миті, розміри, сайт, ×2, вага й кадри.
   node tools/cashhunt2_test.mjs            — усе;   … rules game close sizes pass site speed start frames   — лише названі розділи (кожен до хвилини, не рахуючи черги на браузер)
     --pics <тека> зберегти знімки;   --solo  заміри без інших браузерів поряд (start, frames)
   Браузер — невидимий Chrome із tools/br3_cdp.mjs (спільна черга). Сайт — tools/preview.mjs; рядки для index.html і cashhunt3d.js підставляє перевірка (ті самі, що в requests/lead.md).
   Код виходу 1, якщо хоч щось не так. */
import fs from 'fs'; import path from 'path'; import http from 'http'; import zlib from 'zlib'; import { spawn } from 'child_process'; import { fileURLToPath, pathToFileURL } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..'), A = process.argv.slice(2), opt = (k, d) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; }, solo = A.includes('--solo');
const pics = opt('pics', ''), only = A.filter((a, i) => !a.startsWith('--') && A[i - 1] !== '--pics'), wants = s => !only.length || only.includes(s);
const sleep = ms => new Promise(r => setTimeout(r, ms)), secs = t => ((Date.now() - t) / 1000).toFixed(1) + ' с';
let bad = 0, good = 0; const ok = (c, text, more = '') => { if (c) good++; else bad++; if (!c || process.env.V) console.log((c ? '  так  ' : '  НІ   ') + text + (more !== '' ? '  — ' + more : '')); return c; };

/* ══ рядки, які чекають на господаря файлів сайту: перевіряємо саме їх ══ */
const VER = /const V = '(\w+)'/.exec(fs.readFileSync(path.join(ROOT, 'public/cashhunt2/host.js'), 'utf8'))[1];
export const LINES = { index: [/(<script src="\/assets\/duo\.js[^>]*><\/script>)/, `$1\n<script src="/assets/cashhunt2/host.js?v=${VER}"></script>`], old: [/setTimeout\(\(\) => \{ loadGLB\(\)/, "setTimeout(() => { if (window.KP_CASHHUNT2) return; loadGLB()"],
  snd: [/(for \(const n of \['flip', 'reel'[^\n]*\})/, "addEventListener('load', () => { if (!window.KP_CASHHUNT2) $1 });"] };

/* ══ 1. Розкладка й ніки без екрана ══ */
if (wants('rules')) {
  const t = Date.now(), S = await import(pathToFileURL(path.join(ROOT, 'public/cashhunt2/scene.js')).href), boxes = { '16:9': { x0: -7.3, x1: 7.3, y0: 1.43, y1: 8.98 }, 'телефон': { x0: -2.1, x1: 2.1, y0: 1.9, y1: 8.98 }, '21:9': { x0: -10.4, x1: 10.4, y0: 1.43, y1: 8.98 } };
  for (const [k, B] of Object.entries(boxes)) { let lap = 0, out = 0, lost = 0, thin = 0;
    for (let n = 1; n <= 1500; n += n < 200 ? 1 : 37) { const g = S.arrange(n, B); let sum = 0, y = 1e9; for (const r of g.rows) { sum += r.n; if (r.n > 1 && r.px < g.w) lap++; if (y - r.y < g.h + g.gap * .5) lap++; y = r.y; const x = r.x + (r.n - 1) * r.px; if (r.x - g.w / 2 < B.x0 - .01 || x + g.w / 2 > B.x1 + .01 || r.y > B.y1 + .3 || r.y - g.gap - g.h < B.y0 - .3) out++; } if (sum !== n || g.rows.reduce((s, r) => (r.from === s ? s + r.n : NaN), 0) !== n) lost++; if (g.w / g.h > 2.45 || g.w / g.h < 1.55) thin++; }
    ok(!lap, k + ': мішені не лежать одна на одній, 1…1500 людей', lap); ok(!out, k + ': усі мішені на стіні', out); ok(!lost, k + ': у кожного своя мішень', lost); ok(!thin, k + ': мішені не бувають вузькими чи задовгими', thin); }
  ok(S.tidy('‮evil‬') === 'evil' && S.tidy('ㅤ') === '—' && S.tidy('  a \n b ') === 'a b', 'невидимі й керівні знаки не ламають нік'); ok(S.letters('👨‍👩‍👧‍👦🔥').length === 2, 'емодзі не розриваються'); ok(S.splitNick('SuperMegaUltraPlayer_2005').join('|') === 'SuperMegaUltra|Player_2005', 'довгий нік рветься на межі слів', S.splitNick('SuperMegaUltraPlayer_2005').join('|'));
  console.log('розкладка: ' + secs(t));
}

/* ══ спільне для браузера ══ */
const { launch } = await import('./br3_cdp.mjs');
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', webp: 'image/webp', mp3: 'audio/mpeg', png: 'image/png', svg: 'image/svg+xml' };
const pack = (q, r, P, b, type) => { const h = { 'Content-Type': type, 'Cache-Control': 'max-age=60' }; if (/gzip/.test(q.headers['accept-encoding'] || '') && b.length > 1024) { const z = zlib.gzipSync(b, { level: 8 }); if (z.length < b.length * .97) { b = z; h['Content-Encoding'] = 'gzip'; } } h['Content-Length'] = b.length; r.writeHead(200, h); r.end(b); return b.length; };   // стиснення — як у bot.js
// маленький сервер: /assets/* → public/*; усе інше (коли є up) — від tools/preview.mjs, з нашими рядками всередині
async function serve(up = 0) {
  const s = { sent: new Map(), slow: 0, fail: 0, asked: 0, none: false }, srv = http.createServer((q, r) => {
    const P = decodeURIComponent(q.url.split('?')[0]), note = n => s.sent.set(P, (s.sent.get(P) || 0) + n);
    if (P.startsWith('/assets/')) { let b = null; const f = path.join(ROOT, 'public', P.slice(8)); try { if (f.startsWith(path.join(ROOT, 'public'))) b = fs.readFileSync(f); } catch { /* немає */ } if (!b || (s.none && /cashhunt2\/(scene|gl)\.js/.test(P))) { r.writeHead(404); return r.end('404 ' + P); }
      if (up && P === '/assets/cashhunt3d.js') { const t = b.toString(); let v = t; if (!/KP_CASHHUNT2/.test(t)) for (const k of ['old', 'snd']) { const z = v.replace(...LINES[k]); ok(z !== v, 'рядок для cashhunt3d.js підходить (' + k + ')'); v = z; } b = Buffer.from(v); } return note(pack(q, r, P, b, MIME[P.split('.').pop().toLowerCase()] || 'application/octet-stream')); }
    if (!up) { r.writeHead(204); return r.end(); }
    const raf = /\/api\/raffle\/(start|reroll)$/.test(P), go = () => { const x = http.request({ host: 'localhost', port: up, path: q.url, method: q.method, headers: { ...q.headers, 'accept-encoding': 'identity' } }, a => { if (P !== '/') { r.writeHead(a.statusCode, a.headers); return a.pipe(r); } const c = []; a.on('data', d => c.push(d)); a.on('end', () => { let t = Buffer.concat(c).toString(); if (!t.includes('cashhunt2/host.js')) { const v = t.replace(...LINES.index); ok(v !== t, 'рядок для index.html підходить'); t = v; } note(pack(q, r, P, Buffer.from(t), 'text/html; charset=utf-8')); }); }); x.on('error', () => { try { r.writeHead(502); r.end(); } catch { /* закрито */ } }); q.pipe(x); };
    if (raf) { s.asked++; if (s.fail) return setTimeout(() => { r.writeHead(400, { 'Content-Type': 'application/json' }); r.end('{"error":"Нет участников"}'); }, s.slow); return void setTimeout(go, s.slow); } go();
  });
  await new Promise((y, n) => { srv.once('error', n); srv.listen(0, y); }); s.port = srv.address().port; s.close = () => new Promise(y => { srv.closeAllConnections(); srv.close(y); }); return s;
}
const FAST = n => `(()=>{const raf=requestAnimationFrame.bind(window);let v=0,l=0;window.__speed=${n};window.__rafs=0;window.requestAnimationFrame=f=>raf(t=>{window.__rafs++;if(t!==l){v+=(t-l)*(l?window.__speed:0);l=t}f(v+1000)})})();`;
const move = (b, x, y) => b.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
const press = async (b, x, y, n = 1) => { for (const type of ['mousePressed', 'mouseReleased']) await b.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: n }); };
const at = async (b, sel) => { const p = await b.eval(`await (async()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;await Promise.race([Promise.all(e.getAnimations().map(a=>a.finished)).catch(()=>{}),new Promise(r=>setTimeout(r,900))]);const r=e.getBoundingClientRect();return r.width?[r.x+r.width/2,r.y+r.height/2]:null})()`); if (!p) throw new Error('немає на екрані: ' + sel); return p; };
const click = async (b, sel, times = 1) => { const [x, y] = await at(b, sel); await move(b, x, y); for (let i = 1; i <= times; i++) await press(b, x, y, i); };
const until = async (b, js, ms = 45000) => { const t = Date.now(); for (;;) { if (await b.eval('!!(' + js + ')').catch(() => false)) return true; if (Date.now() - t > ms) throw new Error('не дочекався: ' + js + '\n' + b.logs.slice(-6).join('\n')); await sleep(15); } };
const shot = async (b, name) => { if (pics) { fs.mkdirSync(pics, { recursive: true }); await b.shot(path.join(pics, name + '.jpg')); } };
const errors = b => b.logs.filter(l => /^EXCEPTION|^error/.test(l));
async function open(o = {}) {
  const s = await serve(), b = await launch({ w: o.w || 1600, h: o.h || 900, args: o.args || [], solo: !!o.solo }); if (o.before) await b.cmd('Page.addScriptToEvaluateOnNewDocument', { source: o.before });
  if (o.speed !== 1) await b.cmd('Page.addScriptToEvaluateOnNewDocument', { source: FAST(o.speed || 3) }); await b.goto(`http://localhost:${s.port}/assets/cashhunt2/demo.html`, 'window.READY'); return { s, b, end: async () => { await b.close(); await s.close(); } };
}
// де на екрані мішень i (центр) і межі всіх мішеней: чи не лежать одна на одній, чи не заходять за край
const SPOT = (g, i) => `(()=>{const s=${g}.st,c=s.center(${i}),p=s.spotOf(c.x,c.y,c.z+.03),r=s.canvas.getBoundingClientRect();return [p.x+r.x,p.y+r.y]})()`;
const BOXES = g => `(()=>{const s=${g}.st,q=s.g,R=[];let lap=0,out=0;for(let i=0;i<s.n;i++){const c=s.center(i),a=s.spotOf(c.x-q.w/2,c.y+q.h/2,c.z),b=s.spotOf(c.x+q.w/2,c.y-q.h/2,c.z);R.push([a.x,a.y,b.x,b.y]);if(a.x<-1||a.y<-1||b.x>s.W+1||b.y>s.H+1)out++}for(let i=0;i<R.length;i++)for(let j=0;j<i;j++)if(Math.min(R[i][2],R[j][2])-Math.max(R[i][0],R[j][0])>.5&&Math.min(R[i][3],R[j][3])-Math.max(R[i][1],R[j][1])>.5)lap++;return {n:s.n,lap,out,w:R[0][2]-R[0][0],h:R[0][3]-R[0][1]}})()`;
const aimAt = async (b, g, i) => { const [x, y] = await b.eval(SPOT(g, i)); await move(b, x - 25, y - 8); await move(b, x, y); await until(b, `${g}.st.hot===${i}`, 4000); return [x, y]; };

/* ══ 2. Цілі ігри на сторінці показу: справжня миша, 130 / 12 / 3 / 400 людей, довгі ніки, дві платформи, талісман ══ */
if (wants('game')) {
  const t = Date.now(), { b, s, end } = await open({ speed: 5 });
  try {
    ok(![...s.sent.keys()].some(k => /game\.js|scene|\.chm|webp|kpsfx/.test(k)), 'до першого кліку гра нічого не качає', [...s.sent.keys()].join(' '));
    for (const [kind, n, pick] of [['130', 130, 71], ['12', 12, 11], ['3', 3, 0], ['long', 30, 3], ['400', 400, 399], ['duo', 90, 45]]) {
      await click(b, `#bar [data-g="${kind}"]`); await until(b, `window.demo&&demo.kind==='${kind}'&&demo.h&&demo.h.st&&demo.h.st.n===${n}&&demo.phase==='intro'`); await until(b, `demo.h.st.tNames`); await sleep(120); await shot(b, 'gra_' + kind + '_0niky');
      if (kind === '400') { await until(b, 'demo.h.passing'); ok(await b.eval('demo.h.st.cam.f>1.4'), '400: спершу камера зблизька — ніки можна прочитати'); await press(b, 800, 450); await until(b, `demo.h.st.cam.f<1.001`, 3000); ok(true, '400: клік пропускає проїзд'); }
      await until(b, `demo.phase==='selecting'`); const v = await b.eval(BOXES('demo.h')); ok(!v.lap && !v.out && v.n === n, kind + ': мішені стали рівно, кожна на своєму місці', JSON.stringify(v)); ok(await b.eval(`demo.h.st.rows.every(r=>!r.off||Math.abs(r.off%r.L)<1e-3)`), kind + ': ряди зупинились точно');
      const [x, y] = await aimAt(b, 'demo.h', pick); await shot(b, 'gra_' + kind + '_1prytsil'); ok(await b.eval(`document.querySelector('.c2-sight').classList.contains('hot')&&getComputedStyle(document.querySelector('.c2-view')).cursor==='none'`), kind + ': приціл на мішені, системного курсора немає');
      await press(b, x, y); await press(b, x + 3, y); await until(b, 'demo.won.length', 20000); await until(b, `demo.phase==='done'`); await sleep(120); await shot(b, 'gra_' + kind + '_2peremozhec');
      const r = await b.eval(`({won:demo.won,cell:demo.cells[${pick}],win:demo.h.st.win&&demo.h.st.win.name,btn:[...document.querySelectorAll('.c2-ctl button')].map(e=>e.textContent)})`); ok(r.won.length === 1 && r.won[0] === r.cell, kind + ': виграв той, у чию мішень влучили (подвійний клік — один постріл)', JSON.stringify(r)); ok(r.btn.join().endsWith('Рерол,Закрыть') && r.btn.length === (kind === 'duo' ? 3 : 2), kind + ': кнопки після гри', r.btn.join());
      if (kind === '12') { await click(b, '.c2-ctl button'); await until(b, `demo.phase==='intro'`); await until(b, `demo.phase==='selecting'`); ok(await b.eval('demo.h.st.gone===-1&&!demo.h.st.win&&!demo.won.length'), 'рерол: мішень переможця повернулась на рейку'); const q = await aimAt(b, 'demo.h', 5); await press(b, ...q); await until(b, 'demo.won.length'); ok(await b.eval('demo.won[0]===demo.cells[5]'), 'рерол: знову чесно'); await until(b, `demo.phase==='done'`); }
      if (kind === 'duo') { await click(b, '.c2-ctl button'); await until(b, `demo.phase==='selecting'&&demo.h.st.n===38`); const q = await aimAt(b, 'demo.h', 20); await press(b, ...q); await until(b, `demo.won.length&&demo.phase==='done'`); ok(await b.eval(`demo.won.at(-1)===demo.cells[20]&&/YT$/.test(demo.won.at(-1))`), 'друга платформа: своє табло, свій переможець'); }
    }
    // талісман: постріл розносить його, за мить приходить інший; переможця це не чіпає
    await click(b, '#bar [data-g="12"]'); await until(b, `demo.phase==='selecting'&&demo.h.st.toy&&!demo.h.st.toy.busy`); const k0 = await b.eval('demo.h.st.toy.kind'), p = await b.eval(`(()=>{const s=demo.h.st,q=s.toy.place,p=s.spotOf(q.x,q.y+q.h*.5,q.z);return [p.x,p.y]})()`); await move(b, ...p); await press(b, ...p); await until(b, 'demo.h.st.debris.length'); await shot(b, 'gra_talisman'); await until(b, `demo.h.st.toy&&!demo.h.st.toy.busy`); ok(await b.eval(`demo.h.st.toy.kind!=='${k0}'&&!demo.won.length&&demo.phase==='selecting'`), 'талісман розлетівся, прийшов інший, гра чекає на вибір');
    ok(!errors(b).length, 'без помилок у консолі', errors(b).slice(0, 3).join(' | '));
  } catch (e) { ok(false, 'ігри: ' + e.message); } finally { await end(); }
  console.log('ігри: ' + secs(t));
}

/* ══ 3. Закриття на кожному кроці, нова гра поверх старої, схована вкладка, «зникла» відеокарта ══ */
if (wants('close')) {
  const t = Date.now(), { b, end } = await open({ speed: 3 }), CLEAN = `!document.getElementById('game').childElementCount&&!document.getElementById('game').className`;
  try {
    await b.eval(`start('130').then(()=>{}),0`); await sleep(5); await b.eval('stop()'); await sleep(500); ok(await b.eval(CLEAN + '||!document.querySelector(".c2-canvas")'), 'закрили, поки вантажилось'); await b.eval('stop()');
    const go = async () => { const q = await aimAt(b, 'demo.h', 4); await press(b, ...q); };
    for (const [name, when, act] of [['видно ніки', `demo.h&&demo.h.st&&demo.h.st.tNames&&demo.phase==='intro'`], ['ряди їдуть', `demo.h&&demo.h.st&&demo.h.st.rows.some(r=>r.run&&Math.abs(r.v)>3)`], ['чекає на вибір', `demo.phase==='selecting'`], ['щойно вистрілили', `demo.h.firing`, 1], ['мішень летить', `demo.h.st.win`, 1], ['після гри', `demo.phase==='done'`, 1]]) {
      await b.eval(`start('12')`); if (act) { await until(b, `demo.phase==='selecting'`); await go(); } await until(b, when); await b.eval('stop()'); const n = await b.eval('__rafs'); await sleep(250); const v = await b.eval(`({clean:${CLEAN},raf:__rafs-${n},won:demo.won.length})`); ok(v.clean && v.raf <= 1, 'закрили, коли ' + name + ': екран чистий, кадрів нуль', JSON.stringify(v)); if (name !== 'після гри') ok(!v.won, 'закрили, коли ' + name + ': переможця не записано');
    }
    for (const [name, when] of [['поки ніки на екрані', `demo.h.st.tNames&&demo.phase==='intro'`], ['поки ряди їдуть', `demo.h.st.rows.some(r=>r.run)`], ['посеред пострілу', `demo.h.st.win`]]) { await b.eval(`start('12')`); if (/постр/.test(name)) { await until(b, `demo.phase==='selecting'&&demo.h.st.n===12`); await go(); } await until(b, `demo.h&&demo.h.st&&` + when); await b.eval(`start('3')`); await until(b, `demo.phase==='selecting'&&demo.h.st.n===3`); ok(await b.eval(`!demo.h.st.win&&demo.h.st.gone===-1&&demo.h.st.others==null&&document.querySelectorAll('.c2-canvas').length===1`), 'нова гра ' + name + ': від старої нічого не лишилось'); }
    // вкладку сховали: гра стоїть; повернулись — без стрибка далі
    await b.eval(`start('12')`); await until(b, `demo.h.st.rows.some(r=>r.run)`); const c0 = await b.eval(`(()=>{window.__r0=window.requestAnimationFrame;window.__held=[];window.requestAnimationFrame=f=>{__held.push(f);return 1};return demo.h.st.t})()`); await sleep(1800); const c1 = await b.eval(`(()=>{const c=demo.h.st.t;window.requestAnimationFrame=__r0;__held.splice(0).forEach(f=>requestAnimationFrame(f));return c})()`); await sleep(100); const c2 = await b.eval('demo.h.st.t'); ok(c1 - c0 < .3 && c2 - c1 < 1, 'схована вкладка: гра стоїть і йде далі без стрибка', [c0, c1, c2].map(v => v.toFixed(2)).join(' → ')); await until(b, `demo.phase==='selecting'`);
    // відеокарта скинула сцену — гра каже про це господареві (на сайті він відкриє старе табло)
    await b.eval(`demo.h.st.canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`); await until(b, 'demo.error', 4000); ok(true, 'відеокарта скинула сцену: про це сказано'); await b.eval('stop()'); await b.eval(`start('3')`); await until(b, `demo.phase==='selecting'&&demo.h.st.n===3`); ok(true, 'після цього нова гра йде на новій сцені');
    ok(!errors(b).filter(l => !/скинула/.test(l)).length, 'без помилок у консолі', errors(b).slice(0, 3).join(' | '));
  } catch (e) { ok(false, 'закриття: ' + e.message); } finally { await end(); }
  console.log('закриття: ' + secs(t));
}

/* ══ 4. Розміри вікна від телефона до 2560×1440, зміна посеред гри, тач ══ */
if (wants('sizes')) {
  const t = Date.now(), { b, end } = await open({ speed: 4 });
  try {
    for (const [w, h, kind] of [[390, 780, '130'], [768, 1024, '130'], [1280, 720, '130'], [2560, 1440, '130'], [2560, 1080, '130'], [390, 780, 'long'], [1280, 720, 'long'], [900, 420, '12']]) {
      await b.size(w, h); await b.eval(`start('${kind}')`); await until(b, `demo.h&&demo.h.st&&demo.h.st.W===${w}&&demo.h.st.tNames&&demo.phase==='intro'&&demo.h.st.n===${kind === 'long' ? 30 : +kind}`); await sleep(160); await shot(b, `vikno_${w}x${h}_${kind}_0`);
      const near = await b.eval(`({f:demo.h.st.cam.f,w:demo.h.st.g.w/demo.h.st.V*demo.h.st.W})`); ok(near.f * near.w >= 80, `${w}×${h}, ${kind}: мішень із ніком завширшки ${Math.round(near.f * near.w)} px`); await until(b, `demo.phase==='selecting'`, 60000); await sleep(100); const v = await b.eval(BOXES('demo.h')); ok(!v.lap && !v.out, `${w}×${h}, ${kind}: усі мішені на екрані`, JSON.stringify(v)); await shot(b, `vikno_${w}x${h}_${kind}_1`); await b.eval('stop()');
    }
    // посеред гри вікно змінюється: приціл і мішені лишаються разом
    await b.size(1600, 900); await b.eval(`start('130')`); await until(b, `demo.h&&demo.h.st&&demo.h.st.rows.some(r=>r.run)`); await b.size(1100, 800); await sleep(100); await b.size(1500, 700); await until(b, `demo.phase==='selecting'`); await b.size(1280, 720); await sleep(200); const q = await aimAt(b, 'demo.h', 77); await press(b, ...q); await until(b, 'demo.won.length'); ok(await b.eval('demo.won[0]===demo.cells[77]&&demo.h.st.W===1280'), 'вікно міняли посеред гри: постріл влучає туди, куди показує приціл'); await b.eval('stop()');
    // палець: перший дотик — прицілитись, постріл — кнопкою
    await b.size(390, 780, true); await b.cmd('Emulation.setTouchEmulationEnabled', { enabled: true }); await b.eval(`start('12')`); await until(b, `demo.phase==='selecting'`); const tap = async (x, y) => { await b.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await b.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    await tap(...await b.eval(SPOT('demo.h', 2))); await until(b, `document.querySelector('.c2-fire')`, 4000); await tap(...await b.eval(SPOT('demo.h', 7))); await sleep(200); ok(await b.eval(`demo.phase==='selecting'&&demo.h.lock.i===7`), 'палець: дотик лише прицілюється, ціль можна змінити'); await shot(b, 'palec'); await tap(...await at(b, '.c2-fire')); await until(b, 'demo.won.length'); ok(await b.eval('demo.won[0]===demo.cells[7]'), 'палець: кнопка «Выстрел» стріляє');
    ok(!errors(b).length, 'без помилок у консолі', errors(b).slice(0, 3).join(' | '));
  } catch (e) { ok(false, 'розміри: ' + e.message); } finally { await end(); }
  console.log('розміри: ' + secs(t));
}

/* ══ 5. Сайт ══ */
async function site() {
  const port = 4403, pr = spawn(process.execPath, [path.join(HERE, 'preview.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' }); for (let i = 0; i < 80; i++) { try { if ((await fetch(`http://localhost:${port}/`)).ok) break; } catch { /* ще стартує */ } await sleep(100); }
  const s = await serve(port), visit = async ({ flag = true, before = '', speed = 3, noGL = false, solo = false } = {}) => {
    const b = await launch({ w: 1600, h: 900, solo }); await b.cmd('Network.enable'); await b.cmd('Network.setBlockedURLs', { urls: ['*/api/avatar/*', '*/api/userinfo/*'] });
    await b.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `try{${flag ? `localStorage.setItem('kp_cashhunt2','1')` : `localStorage.removeItem('kp_cashhunt2')`}}catch(e){}${noGL ? ';delete window.WebGL2RenderingContext;' : ''};window.__alerts=[];window.alert=t=>__alerts.push(String(t));${before}` }); if (speed !== 1) await b.cmd('Page.addScriptToEvaluateOnNewDocument', { source: FAST(speed) });
    await b.goto(`http://localhost:${s.port}/`, `typeof startGame==='function'&&typeof KPDuo==='object'`); await until(b, 'state.participants.length>10'); await b.eval(`window.__won=[];window.addWinner=n=>{__won.push(n)};KPDuo.finish=l=>{__won.push(...l.map(x=>x.name))};KPDuo.set(false)`); return b; };
  return { s, visit, stop: async () => { pr.kill(); await s.close(); } };
}
const G = '__ch2()', MINE = `performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname).filter(p=>/cashhunt2\\/(?!host)|models\\/cashhunt|sfx\\/ch-/.test(p))`;
if (wants('pass')) {   // камера зблизька: кожен нік бодай раз видно цілим, у кадрі й не під хрестиком
  const t = Date.now(), { b, end } = await open({ speed: 2 });
  try {
    for (const [w, h, k] of [[390, 780, 200], [1024, 768, 130], [1280, 720, 400], [1600, 900, 1000]]) {
      await b.size(w, h); await b.eval(`start('${k}')`);
      const r = await b.eval(`await (async()=>{for(let i=0;i<900&&!(window.demo&&demo.h&&demo.h.passing&&demo.h.st.n===${k}&&demo.h.st.W===${w});i++)await new Promise(r=>setTimeout(r,10));const g=demo.h,s=g.st;if(!g.passing)return null;const seen=new Uint8Array(s.n),x=[...document.querySelectorAll('button')].map(e=>e.getBoundingClientRect()).find(r=>r.width&&r.width<70&&r.left>innerWidth*.6&&r.top<90);
while(g.passing){const G=s.g;for(let i=0;i<s.n;i++){if(seen[i])continue;const c=s.center(i),a=s.spotOf(c.x-G.w*.45,c.y+G.h*.43,c.z),d=s.spotOf(c.x+G.w*.45,c.y-G.h*.43,c.z);if(a.x<0||d.x>s.W||a.y<0||d.y>s.H)continue;if(x&&d.x>x.left&&a.x<x.right&&a.y<x.bottom&&d.y>x.top)continue;seen[i]=1}await new Promise(r=>requestAnimationFrame(r))}return {x:!!x,miss:[...seen].filter(v=>!v).length}})()`);
      ok(r && r.x && r.miss === 0, `${w}×${h}, ${k} людей: камера показала зблизька всі ніки`, JSON.stringify(r));
    }
  } catch (e) { ok(false, 'прохід: ' + e.message); } finally { await end(); }
  console.log('прохід зблизька: ' + secs(t));
}
if (wants('site')) {
  const t = Date.now(), { s, visit, stop } = await site();
  try {
    let b = await visit();
    try {
      await sleep(1200); ok(!(await b.eval(MINE)).length, 'сайт: доки не навели на картку, Cash Hunt не качає нічого', (await b.eval(MINE)).join(' ')); const [x, y] = await at(b, '.mode-tile[data-mode="cashhunt"]'); await move(b, x - 3, y - 3); await move(b, x, y); await sleep(700); ok((await b.eval(MINE)).some(p => /game\.js/.test(p)), 'сайт: навели на картку — почав готуватись');
      await click(b, '.mode-tile[data-mode="cashhunt"]'); s.slow = 400; await click(b, '.hero-start'); await sleep(200); ok(await b.eval(`${G}&&${G}.st&&${G}.st.n===state.participants.length&&!currentGame`), 'сайт: ніки на екрані ще до відповіді сервера'); await until(b, `phase==='selecting'`);
      ok(await b.eval(`document.querySelectorAll('.c2').length===1&&!document.getElementById('cashhunt-area').getClientRects().length&&document.getElementById('cashhunt-crosshair').getClientRects().length===0&&currentGame.cells.length===${G}.st.n`), 'сайт: одна сцена, старого табла не видно'); let q = await aimAt(b, G, 33); await press(b, ...q); await until(b, `phase==='done'`); await shot(b, 'sait_1');
      const v = await b.eval(`({won:__won,cell:currentGame.cells[33],btn:[...document.querySelectorAll('.c2-ctl button')].map(e=>e.textContent)})`); ok(v.won.length === 1 && v.won[0] === v.cell && s.asked === 1, 'сайт: переможець — із клітинки сервера, записаний один раз', JSON.stringify(v)); ok(v.btn.join() === 'Рерол,Закрыть', 'сайт: ті самі кнопки', v.btn.join());
      await click(b, '.c2-ctl button'); await until(b, `phase==='intro'`); await until(b, `phase==='selecting'`); ok(s.asked === 2, 'сайт: рерол питає сервер'); await click(b, '.c2-x'); await until(b, `document.querySelector('#kp-exit.on')`); await sleep(250); await click(b, '.kp-exit-stay'); await sleep(150); ok(await b.eval(`phase==='selecting'&&!!${G}`), 'сайт: «✕» перепитує, «Остаться» — гра триває'); await click(b, '.c2-x'); await until(b, `document.querySelector('#kp-exit.on')`); await sleep(250); await click(b, '.kp-exit-go'); await sleep(200);
      ok(await b.eval(`phase==='idle'&&!${G}&&!document.querySelector('.c2')&&!document.getElementById('cashhunt-overlay').className.trim()&&__won.length===1`), 'сайт: «Выйти» — панель чиста', await b.eval(`document.getElementById('cashhunt-overlay').className+'|'+phase`));
      s.slow = 900; await click(b, '.hero-start'); await sleep(250); await b.eval('closeCashhuntOverlay()'); await sleep(1300); ok(await b.eval(`phase==='idle'&&!${G}&&!document.getElementById('cashhunt-overlay').classList.contains('visible')`), 'сайт: закрили до відповіді сервера — гра не відкривається сама');
      s.slow = 0; s.fail = 1; await click(b, '.hero-start'); await until(b, '__alerts.length'); await sleep(100); ok(await b.eval(`phase==='idle'&&!${G}&&__alerts[0]==='Нет участников'`), 'сайт: сервер відмовив — ті самі слова, екран чистий', await b.eval('__alerts.join()')); s.fail = 0;
      // сервер думає довго: ряди їдуть, доки не відповість
      s.slow = 3500; await click(b, '.hero-start'); await until(b, `${G}&&${G}.st&&${G}.st.rows.some(r=>r.run)`); await sleep(1300); ok(await b.eval(`phase==='intro'&&${G}.st.rows.every(r=>r.run)`), 'сайт: сервер довго думає — ряди їдуть далі'); await until(b, `phase==='selecting'`); s.slow = 0;
      // поки грали, прийшли нові люди: рерол із новим списком
      await b.eval(`(()=>{const f=window.fetch;window.fetch=async(u,o)=>{const r=await f(u,o);if(!/raffle\\/reroll/.test(u))return r;const j=await r.json();j.game.cells.splice(3,0,'НовийГравець');return new Response(JSON.stringify(j))}})()`); await b.eval('reroll()'); await until(b, `currentGame.cells.includes('НовийГравець')&&phase==='selecting'`); ok(await b.eval(`${G}.st.n===currentGame.cells.length`), 'сайт: список змінився — ніки показано наново'); q = await aimAt(b, G, 3); await press(b, ...q); await until(b, '__won.length>1'); ok(await b.eval(`__won.at(-1)==='НовийГравець'`), 'сайт: новий гравець може виграти'); await b.eval('closeCashhuntOverlay()');
      // дві платформи: спершу табло Kick, потім YouTube
      await b.eval('__won.length=0,KPDuo.set(true)'); const need = await b.eval(`(()=>{const p=KPDuo.sides({min:1});return p.map(x=>x.all.length)})()`); await click(b, '.hero-start'); await until(b, `phase==='selecting'`); ok(await b.eval(`${G}.st.n===${need[0]}&&!!document.querySelector('#ch-side .duo-tag')`), 'дві платформи: перше табло — лише Kick', JSON.stringify(need)); await shot(b, 'sait_2duo'); q = await aimAt(b, G, 9); await press(b, ...q); await until(b, `phase==='done'`); await click(b, '.c2-ctl .ch-next'); await until(b, `phase==='selecting'&&${G}.st.n===${need[1]}`); q = await aimAt(b, G, 9); await press(b, ...q); await until(b, `phase==='done'`); ok(await b.eval(`(()=>{const y=new Set(state.ytPlayers);return __won.length===2&&!y.has(__won[0])&&y.has(__won[1])&&!document.querySelector('.ch-next')})()`), 'дві платформи: по переможцю на кожній', await b.eval('__won.join()'));
      await b.eval(`setGameMode('roulette')`); ok(await b.eval(`!${G}&&!document.querySelector('.c2')`), 'сайт: змінили режим — сцени немає'); ok(!errors(b).length, 'сайт: без помилок', errors(b).slice(0, 3).join(' | '));
    } finally { await b.close(); }
  } catch (e) { ok(false, 'сайт: ' + e.message); } finally { await stop(); }
  console.log('сайт: ' + secs(t));
}
if (wants('site') || wants('old')) {   // без прапорця і без WebGL 2 — старий режим
  const t = Date.now(), { s, visit, stop } = await site();
  try {
    let b = await visit({ flag: false }); try { ok(await b.eval(`!window.KP_CASHHUNT2&&typeof __ch2==='undefined'`), 'без прапорця: нового немає'); await b.eval(`setGameMode('cashhunt')`); await click(b, '.hero-start'); await until(b, `document.getElementById('cashhunt-overlay').classList.contains('ch3d')||document.querySelector('#cashhunt-grid .cell')`); ok(!(await b.eval(MINE)).some(p => /cashhunt2/.test(p)), 'без прапорця: грає старий, нове не качається'); } finally { await b.close(); }
    b = await visit({ noGL: true }); try { await b.eval(`setGameMode('cashhunt')`); await click(b, '.hero-start'); await until(b, `document.querySelector('#cashhunt-grid .cell')||document.getElementById('cashhunt-overlay').classList.contains('ch3d')`); ok(await b.eval(`!document.querySelector('.c2')&&currentGame.cells.length>10`), 'без WebGL 2: старий режим'); } finally { await b.close(); }
    s.none = true; b = await visit(); try { await b.eval(`setGameMode('cashhunt')`); await click(b, '.hero-start'); await until(b, `currentGame&&!document.querySelector('.c2')&&document.getElementById('cashhunt-overlay').classList.contains('visible')&&(document.querySelector('#cashhunt-grid .cell')||document.getElementById('cashhunt-overlay').classList.contains('ch3d'))`); ok(true, 'файли не завантажились: та сама роздача на старому таблі'); } finally { await b.close(); s.none = false; }
  } catch (e) { ok(false, 'старий режим: ' + e.message); } finally { await stop(); }
  console.log('запасний шлях: ' + secs(t));
}

/* ══ 6. Кнопка ×2 — справжній kpspeed.js, багато натискань у кожній частині гри ══ */
if (wants('speed')) {
  const t = Date.now(), { visit, stop } = await site();
  try {
    const b = await visit({ speed: 1, before: `window.__t=[];(()=>{const w=()=>{requestAnimationFrame(w);const g=window.__ch2&&__ch2();if(!g||!g.st||!g.st.rows)return;const o=g.st.rows.map(r=>r.off||0);if(window.__po&&window.__pr===g.st.rows)o.forEach((v,i)=>{const L=g.st.rows[i].L,d=Math.abs(v-__po[i]);if(g.st.rows[i].run&&d>L*.3)__t.push([i,+d.toFixed(2)])});window.__po=o;window.__pr=g.st.rows};requestAnimationFrame(w)})();` });
    try {
      await b.eval(`setGameMode('cashhunt')`); await click(b, '.hero-start'); await until(b, `${G}&&${G}.st`); let n = 0; const T = Date.now(), tap = async ms => { await click(b, '#kp-speed'); n++; await sleep(ms); };
      while (!(await b.eval(`phase==='selecting'`))) { await tap(40 + n % 5 * 50); if (Date.now() - T > 30000) break; } ok(n > 8, '×2 натиснуто під час показу й бігу рядів ' + n + ' разів'); ok(await b.eval(`phase==='selecting'&&${G}.st.rows.every(r=>!r.off||Math.abs(r.off%r.L)<1e-3)`), '×2: ряди стали рівно на свої місця'); ok(!(await b.eval('__t.length')), '×2: ряди не стрибали', await b.eval('JSON.stringify(__t.slice(0,4))'));
      const q = await aimAt(b, G, 40); await press(b, ...q); for (let i = 0; i < 12; i++) await tap(90); await until(b, `phase==='done'`); ok(await b.eval(`__won.length===1&&__won[0]===currentGame.cells[40]`), '×2 під час пострілу й польоту мішені: переможець той самий'); ok(!errors(b).length, '×2: без помилок', errors(b).slice(0, 3).join(' | '));
    } finally { await b.close(); }
  } catch (e) { ok(false, '×2: ' + e.message); } finally { await stop(); }
  console.log('×2: ' + secs(t));
}

/* ══ 7. Старт і кадри: справжній час, мережа 50 Мбіт/с, чистий профіль (порожній кеш шейдерів) ══ */
const NET = { offline: false, latency: 40, downloadThroughput: 50e6 / 8, uploadThroughput: 20e6 / 8 };
const WATCH = `(()=>{const M=window.__m={t0:0,live:0,gaps:[],long:[],cpu:[],reset(){this.t0=this.live=0;this.gaps=[];this.long=[]}},now=performance.now.bind(performance),raf=requestAnimationFrame.bind(window);M.now=now;M.game=()=>window.demo&&demo.h&&!demo.h.shut?demo.h:window.__ch2&&__ch2();
  addEventListener('click',e=>{if(!M.t0&&e.target.closest('.hero-start,#bar button'))M.t0=now()},true);new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(M.t0&&e.startTime+e.duration>M.t0)M.long.push([Math.round(e.startTime-M.t0),Math.round(e.duration)])})).observe({entryTypes:['longtask']});
  let p=0;const f=()=>{raf(f);const n=now(),g=M.game(),s=g&&g.st;if(M.t0){if(p>M.t0)M.gaps.push([Math.round(p-M.t0),+(n-p).toFixed(1)]);if(!M.live&&s&&s.n&&s.tNames&&s.lamps>.25&&s.canvas.isConnected)M.live=n-M.t0;if(s&&!s.__w){s.__w=1;for(const k of['step','draw']){const o=s[k];s[k]=function(){const a=now(),r=o.apply(this,arguments);M.cpu.push(now()-a);return r}}}}p=n};raf(f)})();`;
const read = async (b, after = 2500) => { await until(b, '__m.live', 30000); await sleep(after); return b.eval(`(()=>{const M=__m,w=M.gaps.filter(g=>g[0]>=M.live-3&&g[0]<M.live+${after});return {live:Math.round(M.live),load:Math.max(0,...M.gaps.filter(g=>g[0]<M.live-3).map(g=>g[1])),worst:Math.max(0,...w.map(g=>g[1])),at:(w.find(g=>g[1]===Math.max(...w.map(x=>x[1])))||[0])[0],long:M.long.filter(l=>l[0]<M.live+${after})}})()`); };
// live — коли видно ніки, load — найдовша пауза до того (темний екран), worst — найдовший кадр після
const say = (name, r, max) => { ok(r.live <= max, name + ': ніки видно за ' + r.live + ' мс (межа ' + max + ')'); ok(r.worst <= 50, name + ': найдовший кадр ' + r.worst + ' мс (на ' + r.at + ' мс)'); console.log('  ' + name + ': ' + JSON.stringify(r)); };
if (wants('start')) {
  const t = Date.now(), { s, visit, stop } = await site();
  try {
    for (const hover of [false, true]) { const b = await visit({ before: WATCH, speed: 1, solo }); try { await b.eval(`setGameMode('cashhunt')`); await sleep(5000); /* за 3,5 с після відкриття сайт сам прогріває моделі старих режимів — це не наша пауза */ await b.cmd('Network.emulateNetworkConditions', NET); s.slow = 350; s.sent.clear(); if (hover) { await move(b, 700, 500); await move(b, ...await at(b, '.mode-tile[data-mode="cashhunt"]')); await sleep(2200); console.log('  під час підготовки: ' + JSON.stringify(await b.eval('__m.long'))); await click(b, '.hero-start'); } else await b.eval(`__m.t0=__m.now();startGame()`);
      say(hover ? 'сайт, навели заздалегідь' : 'сайт, без наведення', await read(b), hover ? 300 : 1000);
      if (!hover) { await sleep(1500); const f = [...s.sent].filter(([k]) => /cashhunt|sfx\/ch-/.test(k)), sum = f.reduce((a, v) => a + v[1], 0); ok(sum <= 900 * 1024, 'весь режим мережею: ' + (sum / 1024).toFixed(0) + ' КБ (межа 900)'); console.log('  ' + (sum / 1024).toFixed(0) + ' КБ: ' + f.map(v => v[0].split('/').pop() + ' ' + (v[1] / 1024).toFixed(1)).join(' · ')); }
      await b.eval('closeCashhuntOverlay(),__m.reset()'); await sleep(300); await click(b, '.hero-start'); say('ще раз', await read(b, 1500), 300); } finally { await b.close(); } }
  } catch (e) { ok(false, 'старт: ' + e.message); } finally { await stop(); }
  console.log('старт: ' + secs(t));
}
// кадр малюємо пачками по вісім: у спокої відеокарта знижує частоту, і той самий кадр «коштує» втричі більше; перші пів секунди — розгін, їх не рахуємо
const BURST = `await (async()=>{const s=demo.h.st,T=s.timer,L=[],old=T.log;T.start([]);for(let k=0;k<80;k++){if(k===40)T.log=L;for(let i=0;i<8;i++)s.draw();await new Promise(r=>setTimeout(r,12));T.poll()}T.log=null;L.sort((a,b)=>a-b);return [+L[L.length>>1].toFixed(2),+L[Math.floor(L.length*.9)].toFixed(2)]})()`;
if (wants('frames')) {
  const t = Date.now(), { b, end } = await open({ speed: 1, before: WATCH, solo });
  try {
    for (const kind of ['130', '400']) {
      await click(b, `#bar [data-g="${kind}"]`); await until(b, `demo.phase==='intro'&&demo.h.st&&demo.h.st.n===${kind}`); if (kind === '400') { await until(b, 'demo.h.passing'); await sleep(900); await press(b, 800, 450); } await until(b, `demo.phase==='selecting'`); const q = await aimAt(b, 'demo.h', 60), burst = async () => (await b.eval(BURST)); const g1 = await burst(); await b.eval('__m.pause=__m.now()-__m.t0'); for (let i = 0; i < 20; i++) { await move(b, 300 + i * 50, 300 + i * 12); await sleep(16); } await move(b, ...q); await sleep(120); await press(b, ...q); await until(b, `demo.phase==='done'`); await sleep(600);
      const v = await b.eval(`(()=>{const M=__m,s=a=>[...a].sort((x,y)=>x-y),p=(a,k)=>+(s(a)[Math.floor(a.length*k)]||0).toFixed(2),half=[];for(let i=0;i+1<M.cpu.length;i+=2)half.push(M.cpu[i]+M.cpu[i+1]);const r={frames:M.gaps.length,load:Math.max(0,...M.gaps.filter(g=>g[0]<M.live-3).map(g=>g[1])),worst:Math.max(...M.gaps.filter(g=>g[0]>=M.live-3).map(g=>g[1])),over34:M.gaps.filter(g=>g[1]>34),cpu:[p(half,.5),p(half,.95)]};M.reset();M.cpu.length=0;return r})()`), g2 = await burst(); await b.eval('__m.reset()'); v.gpu = { vybir: g1, peremozhec: g2 }; console.log('  ' + kind + ' людей, 1600×900, уся гра: ' + JSON.stringify(v));
      ok(v.worst <= 50, kind + ': за всю гру найдовший кадр ' + v.worst + ' мс'); ok(Math.max(g1[0], g2[0]) <= 1.2, kind + ': відеокарта на повних обертах ' + g1[0] + ' / ' + g2[0] + ' мс на кадр (вибір / переможець), межа 1,2'); ok(v.cpu[0] <= 1, kind + ': скрипт ' + v.cpu.join(' / ') + ' мс на кадр, межа 1');
    }
  } catch (e) { ok(false, 'кадри: ' + e.message); } finally { await end(); }
  console.log('кадри: ' + secs(t));
}
console.log((bad ? 'НЕ ВСЕ: ' : 'усе гаразд: ') + good + ' перевірок пройдено' + (bad ? ', ' + bad + ' — ні' : '')); process.exit(bad ? 1 : 0);
