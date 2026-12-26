/* tools/rev2_stage_shot.mjs — знімки сцени револьвера у невидимому Chrome (черга спільна, br3_cdp.mjs).
     node tools/rev2_stage_shot.mjs [--q "set=a&cam=main"] [--w 1600 --h 900] [--log] [--solo]  "js" вихід.png  ["js" вихід.png …]
   «js» виконується на сторінці перед знімком (await працює); '-' замість файлу — надрукувати значення виразу. */
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url'; import { launch } from './br3_cdp.mjs';
const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public'), WORK = 'E:/KICKplay-work/rev2/work/stage';
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css', json: 'application/json', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', glb: 'model/gltf-binary', mp3: 'audio/mpeg' };
export function serve() {
  return new Promise(ok => { const s = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = p.startsWith('/assets/') ? path.join(PUB, p.slice(8)) : p.startsWith('/work/') ? path.join(WORK, p.slice(6)) : p === '/dev' ? path.join(WORK, 'dev.html') : null; if (!f || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404); return r.end('немає ' + p); } r.writeHead(200, { 'Content-Type': MIME[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(r); }); s.listen(0, '127.0.0.1', () => ok({ port: s.address().port, close: () => { s.closeAllConnections(); s.close(); } })); });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); if (i < 0) return d; const v = a[i + 1]; a.splice(i, 2); return v; }, has = k => { const i = a.indexOf('--' + k); if (i < 0) return false; a.splice(i, 1); return true; };
  const q = opt('q', ''), w = +opt('w', 1600), h = +opt('h', 900), log = has('log'), solo = has('solo'), s = await serve(), b = await launch({ w, h, solo }); let bad = 0;
  try {
    await b.goto('http://127.0.0.1:' + s.port + '/dev?' + q, 'window.READY', 40000);
    for (let i = 0; i < a.length; i += 2) { const v = await b.eval(a[i]); if (a[i + 1] === '-' || !a[i + 1]) console.log(typeof v === 'string' ? v : JSON.stringify(v)); else { fs.mkdirSync(path.dirname(a[i + 1]), { recursive: true }); await b.shot(a[i + 1]); console.log(a[i + 1]); } }
  } catch (e) { bad = 1; console.log('ПОМИЛКА', e.message.slice(0, 1800)); }
  const L = b.logs.filter(x => log || /EXCEPTION|error|warn|GL/i.test(x)); if (L.length) console.log([...new Set(L)].slice(0, 14).join('\n').slice(0, 5000));
  await b.close(); s.close(); process.exit(bad);
}
