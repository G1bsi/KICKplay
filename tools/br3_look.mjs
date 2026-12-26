/* tools/br3_look.mjs — знімки сторінки look.html у невидимому Chrome (сам реєструє шлях /br3/look на власному сервері).
   node tools/br3_look.mjs "view=3&only=houses" C:/…/x.jpg [--w 1600] [--h 900] [--eval "js"] [--phone] [--ms 0] [--solo] [--clip x,y,w,h,scale]
   Багато знімків за один запуск (сторінка вантажиться ОДИН раз, камера переставляється — швидко):
     node tools/br3_look.mjs --multi "3,4,462:14.9:205:0:0" C:/…/prefix_ --q "only=terrain,houses"      → prefix_0.jpg, prefix_1.jpg…   (номер виду або x:y:z:yaw:pitch у градусах; y=~ — на висоті очей)
   Друкує помилки сторінки; код 1, якщо був виняток. */
import { serve } from './br3_serve.mjs'; import { launch } from './br3_cdp.mjs';
const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; }, has = k => a.includes('--' + k), sleep = ms => new Promise(r => setTimeout(r, ms));
const phone = has('phone'), w = +opt('w', phone ? 812 : 1600), h = +opt('h', phone ? 375 : 900), s = await serve({ port: 0 }); s.route('/br3/look', (q, r) => { r.writeHead(302, { Location: '/assets/br3/look.html' + (q.url.includes('?') ? q.url.slice(q.url.indexOf('?')) : '') }); r.end(); });
const b = await launch({ w, h, solo: has('solo') }); let bad = 0; if (phone) await b.size(w, h, true, 2);
const errs = () => { const L = b.logs.filter(l => /^EXCEPTION|^error|^warning|^LOG|part|шейдер/i.test(l) && !/favicon/.test(l) && !(/X3595|X4000/.test(l) && !/error X/.test(l))); if (L.length) console.log([...new Set(L)].slice(0, 30).join('\n').slice(0, 9000)); if (L.some(l => /^EXCEPTION|^error/.test(l))) bad++; };
try {
  const m = opt('multi'), base = `http://localhost:${s.port}/assets/br3/look.html?hud=0&${phone ? 'phone=1&' : ''}`; const clip = opt('clip') ? opt('clip').split(',').map(Number) : null, t0 = Date.now();
  if (m) { const out = a.find((x, i) => i > a.indexOf('--multi') + 1 && !x.startsWith('--') && a[i - 1] !== '--q' && a[i - 1] !== '--eval'); await b.goto(base + 'still=1&' + (opt('q') || ''), 'window.READY', +opt('timeout', 90000)); let k = 0; for (const v of m.split(',')) { const r = await b.eval(`await LOOK.go(${JSON.stringify(v)})`); if (opt("eval")) console.log(JSON.stringify(await b.eval("await (async () => (" + opt("eval") + "))()"))); const f = out + (k++) + '.jpg'; await b.shot(f, clip); console.log('знімок', f, r ? JSON.stringify(r) : ''); } }
  else { const q = (a[0] || '').replace(/^.*\?/, ''), out = a[1] && !a[1].startsWith('--') ? a[1] : null; await b.goto(base + (has('live') ? '' : 'still=1&') + q, 'window.READY', +opt('timeout', 90000)); if (opt("eval")) console.log(JSON.stringify(await b.eval("await (async () => (" + opt("eval") + "))()"))); if (opt("ms")) await sleep(+opt('ms')); if (out) { await b.shot(out, clip); console.log('знімок', out); } }
  console.log('час', ((Date.now() - t0) / 1000).toFixed(1) + ' с'); errs();
} catch (e) { bad++; console.log('ПОМИЛКА', e.message); errs(); } finally { await b.close(); await s.close(); }
process.exit(bad ? 1 : 0);
