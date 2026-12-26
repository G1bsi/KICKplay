/* tools/rev2_serve.mjs — маленький сервер для перевірок «Револьвера»: /assets/* → public/*, /tools/* → tools/*, стиснення gzip — як у bot.js.
   node tools/rev2_serve.mjs [порт]   → http://localhost:<порт>/assets/revolver2/demo.html
   З коду: const s = await serve(); s.port; s.sent (адреса → байти мережею); await s.close(); */
import http from 'http'; import fs from 'fs'; import path from 'path'; import zlib from 'zlib'; import { fileURLToPath } from 'url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), WORK = process.env.REV2_WORK ? path.resolve(process.env.REV2_WORK) : '',   // /work/* — робоча тека (чернетки сцени), лише якщо її вказано
  OVER = process.env.REV2_OVER ? path.resolve(process.env.REV2_OVER) : '';                                                                    // файли звідси віддаємо замість однойменних у public/revolver2 — перевірити знімок так, ніби він уже на місці
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', mp3: 'audio/mpeg', glb: 'model/gltf-binary', bin: 'application/octet-stream' };
export async function serve(port = 0) {
  const sent = new Map(), srv = http.createServer((q, r) => {
    const P = decodeURIComponent(q.url.split('?')[0]), rel = P.startsWith('/assets/') ? 'public/' + P.slice(8) : P.startsWith('/tools/') ? P.slice(1) : P === '/' ? 'public/revolver2/demo.html' : null, W = P.startsWith('/work/') && WORK, top = W || ROOT, f = W ? path.join(W, P.slice(6)) : rel && path.join(ROOT, rel);
    let b = null; if (OVER && P.startsWith('/assets/revolver2/')) try { b = fs.readFileSync(path.join(OVER, path.basename(P))); } catch { /* немає */ }
    if (!b) try { if (f && f.startsWith(top)) b = fs.readFileSync(f); } catch { /* немає */ }
    if (!b) { r.writeHead(404); return r.end('404 ' + P); }
    const ext = P.split('.').pop().toLowerCase(), h = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    if (/gzip/.test(q.headers['accept-encoding'] || '') && b.length > 1024) { const z = zlib.gzipSync(b, { level: 8 }); if (z.length < b.length * .97) { b = z; h['Content-Encoding'] = 'gzip'; } }   // як у bot.js: лише коли справді менше
    h['Content-Length'] = b.length; sent.set(P, (sent.get(P) || 0) + b.length); r.writeHead(200, h); r.end(b);
  });
  await new Promise((ok, no) => { srv.once('error', no); srv.listen(port, '127.0.0.1', ok); });
  return { port: srv.address().port, sent, close: () => new Promise(r => { srv.closeAllConnections(); srv.close(r); }) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) serve(+process.argv[2] || 4377).then(s => console.log('http://localhost:' + s.port + '/assets/revolver2/demo.html'));
