/* tools/br3_cdp.mjs — окремий невидимий Chrome з відеокартою для знімків і перевірок (видимий браузер не чіпаємо).
   Бібліотека:  import { launch } from './cdp.mjs';  const b = await launch({ w: 1600, h: 900 });
     await b.goto(url, 'window.READY')  — відкрити й чекати, поки вираз стане істинним (до 60 с)
     await b.eval('js')                 — виконати (await працює), повертає JSON-значення
     await b.shot('C:/…/x.png')         — знімок сторінки;   b.logs — рядки консолі й помилки;   await b.close()
   Одночасно не більше трьох браузерів на всі процеси: черга в теці тимчасових файлів; launch({ solo: true }) чекає, поки не лишиться жодного іншого (для замірів швидкості). */
import { spawn } from 'child_process'; import fs from 'fs'; import path from 'path'; import os from 'os';
const EXE = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* не більше чотирьох браузерів одночасно (відеопам'ять одна на всіх): чекаємо вільного місця; місце померлого або завислого понад 260 с процесу забираємо */
const SLOTS = 3, SDIR = process.env.BR3_SLOTS || path.join(os.tmpdir(), 'br3shot-slots');
const grab = f => { try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); process.on('exit', () => { try { if (fs.readFileSync(f, 'utf8') === String(process.pid)) fs.unlinkSync(f); } catch {} }); return true; } catch { return false; } };
const stale = f => { try { const pid = +fs.readFileSync(f, 'utf8'), age = Date.now() - fs.statSync(f).mtimeMs; let alive = true; try { process.kill(pid, 0); } catch { alive = false; } if ((!alive && age > 1500) || age > 260000) fs.unlinkSync(f); } catch {} };
/* черга за часом приходу: хто чекає, той має квиток (файл w<pid>_<n>, усередині — коли прийшов). Замір solo бере замок, лише коли старших за нього нема, звичайний прогін — коли нема старшого звичайного.
   Без квитків заміри передавали замок один одному, і звичайні тести не дочікувались місця по сім хвилин */
let tn = 0; function ticket(solo, t0) { const me = 'w' + process.pid + '_' + ++tn + (solo ? 's' : 'n'), f = path.join(SDIR, me), drop = () => { try { fs.unlinkSync(f); } catch {} }; try { fs.writeFileSync(f, String(t0)); } catch {} process.on('exit', drop);
  return { drop, first() { let L = []; try { L = fs.readdirSync(SDIR); } catch {} for (const q of L) { const m = /^w(\d+)_\d+([sn])$/.exec(q); if (!m || q === me || !solo && m[2] === 's') continue; const p = path.join(SDIR, q); let t = 0; try { t = +fs.readFileSync(p, 'utf8'); } catch { continue; } if (!t || Date.now() - t > 420000) continue; try { process.kill(+m[1], 0); } catch { try { fs.unlinkSync(p); } catch {} continue; } if (t < t0 || t === t0 && q < me) return false; } return true; } }; }
export async function slot(solo) { fs.mkdirSync(SDIR, { recursive: true }); const t0 = Date.now(), T = ticket(solo, t0); try { return await seat(solo, t0, T); } finally { T.drop(); } }
async function seat(solo, t0, T) {
  const excl = path.join(SDIR, 'solo');
  if (solo) { while (!(T.first() && grab(excl))) { stale(excl); if (Date.now() - t0 > 400000) throw new Error('немає вільного місця для браузера'); await sleep(200); } for (;;) { let busy = 0; for (let k = 0; k < SLOTS; k++) { const f = path.join(SDIR, 's' + k); stale(f); if (fs.existsSync(f)) busy++; } if (!busy) return excl; if (Date.now() - t0 > 400000) throw new Error('інші браузери не закрилися'); await sleep(200); } }
  for (;;) { stale(excl); if (fs.existsSync(excl)) { if (Date.now() - t0 > 400000) throw new Error('довго йде замір швидкості'); await sleep(300); continue; }
    if (T.first()) for (let k = 0; k < SLOTS; k++) { const f = path.join(SDIR, 's' + k); try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); process.on('exit', () => { try { if (fs.readFileSync(f, 'utf8') === String(process.pid)) fs.unlinkSync(f); } catch {} }); return f; } catch {}
      try { const pid = +fs.readFileSync(f, 'utf8'), age = Date.now() - fs.statSync(f).mtimeMs; let alive = true; try { process.kill(pid, 0); } catch { alive = false; } if ((!alive && age > 1500) || age > 260000) fs.unlinkSync(f); } catch {} }
    if (Date.now() - t0 > 400000) throw new Error('немає вільного місця для браузера'); await sleep(150 + Math.random() * 200);
  }
}
/* профілі, що лишилися від зупинених силою прогонів: старші за годину й без живого Chrome (він тримає lockfile відкритим, тому стерти його не можна) */
function sweep() { const T = os.tmpdir(); try { for (const d of fs.readdirSync(T)) { if (!/^br3shot-[A-Za-z0-9]{6}$/.test(d)) continue; const p = path.join(T, d); try { const st = fs.lstatSync(p); if (!st.isDirectory() || Date.now() - st.birthtimeMs < 3600e3) continue; try { fs.unlinkSync(path.join(p, 'lockfile')); } catch (e) { if (e.code !== 'ENOENT') continue; } fs.rmSync(p, { recursive: true, force: true }); } catch {} } } catch {} }
export async function launch({ w = 1600, h = 900, args = [], solo = false } = {}) {
  const sl = await slot(solo);
  sweep();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'br3shot-'));
  const pr = spawn(EXE, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required', '--window-size=' + w + ',' + h, ...args, 'about:blank'], { stdio: 'ignore' });
  let port = 0; for (let i = 0; i < 200 && !port; i++) { await sleep(50); try { port = +fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
  let tgt; for (let i = 0; i < 100 && !tgt; i++) { try { tgt = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find(t => t.type === 'page'); } catch {} if (!tgt) await sleep(50); }
  const ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const wait = new Map(), logs = []; let onload = null;
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const q = wait.get(m.id); wait.delete(m.id); m.error ? q[1](new Error(m.error.message)) : q[0](m.result); return; }
    if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ': ' + m.params.args.map(a => a.value !== undefined ? (typeof a.value === 'object' ? JSON.stringify(a.value) : a.value) : a.description || a.type).join(' '));
    if (m.method === 'Runtime.exceptionThrown') { const x = m.params.exceptionDetails; logs.push('EXCEPTION: ' + (x.exception && x.exception.description || x.text) + ' @' + (x.url || '') + ':' + (x.lineNumber + 1)); }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push('LOG: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
    if (m.method === 'Debugger.paused') logs.push('СТЕК: ' + m.params.callFrames.slice(0, 12).map(f => f.functionName + '@' + f.url.split('/').pop() + ':' + (f.location.lineNumber + 1) + ':' + f.location.columnNumber).join(' < '));
    if (m.method === 'Page.loadEventFired' && onload) onload(); };
  // Node рве з'єднання, коли відповідь більша за 4 МБ (великий PNG): раніше скрипт після цього мовчки чекав вічно й тримав місце в черзі — тепер помилка
  let gone = ''; ws.onclose = () => { gone = 'з\'єднання з браузером обірвано (знімок PNG понад 4 МБ? бери .jpg або шматок clip)'; for (const q of wait.values()) q[1](new Error(gone)); wait.clear(); };
  const cmd = (method, params = {}) => { const p = new Promise((r, j) => { if (gone) return j(new Error(gone)); const k = ++id; wait.set(k, [r, j]); ws.send(JSON.stringify({ id: k, method, params })); }); p.catch(() => {}); return p; };
  await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Log.enable'); await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  const b = { logs, cmd, pid: pr.pid,
    size: (W, H, mobile = false, dpr = 1) => cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: dpr, mobile }),
    async eval(js) { const r = await cmd('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true, replMode: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text); return r.result.value; },
    async goto(url, until, ms = 60000) { const p = new Promise(r => { onload = r; }); await cmd('Page.navigate', { url }); await Promise.race([p, sleep(20000)]); if (until) { const t = Date.now(); for (;;) { let v = false; try { v = await b.eval('!!(' + until + ')'); } catch {} if (v) break; if (Date.now() - t > ms) throw new Error('не дочекався: ' + until + '\n' + logs.slice(-12).join('\n')); await sleep(60); } } },
    async shot(file, clip) { const r = await cmd('Page.captureScreenshot', { format: /\.jpe?g$/i.test(file) ? 'jpeg' : 'png', ...(clip ? { clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3], scale: clip[4] || 1 } } : {}), ...(/\.jpe?g$/i.test(file) ? { quality: 88 } : {}) }); fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); },
    async close() { try { await Promise.race([cmd('Browser.close'), sleep(1500)]); } catch {} try { ws.close(); } catch {} try { pr.kill(); } catch {} try { fs.unlinkSync(sl); } catch {} await sleep(300); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} } };
  return b;
}
