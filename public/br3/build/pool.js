/* build/pool.js — робітники (Worker) на час завантаження: чиста лічба (моделі, світло кімнат, рослини, вода) іде поруч зі сторінкою, тож екран завантаження не завмирає, а сцена готова раніше.
     world({ map, W, phone })   — map: ArrayBuffer карти, обіцянка або функція, що її дає (робітник розкладає острів сам: копія W була б важча); W — той самий острів на сторінці, для запасного шляху
     await job(назва, що)       — робота зі списку JOBS у build/meshwork.js; відповідь — звичайні об'єкти й типізовані масиви (передаються без копіювання)
     await one(назва, що)       — те саме, але вдруге віддає вже готове: можна замовити наперед, ще до сцени
     ahead({ base, ver, phone }) — замовити все відоме наперед, щойно є карта: поки відкривається відеокарта, моделі вже рахуються
     close()                    — після прогріву: робітників і готове відпускаємо
   Не запустився, помилився чи мовчить довше 30 с — та сама функція рахує на сторінці: повільніше, але гра буде. На телефоні робітників троє, на ПК — до чотирьох. */
const NEED = { props: 1, light: 1, water: 1 }, PLACE = { made: 0, props: 0, light: 1, water: 1, plants: 2 }, FIRST = { leaf: 1, cut: 1, contour: 1 }, now = () => performance.now(); let list = null, Q = [], memo = new Map(), id = 0, map = null, W = null, gotW, onW = new Promise(r => { gotW = r; }), phone = false, shut = false;
export const stat = [];   // [назва, старт, кінець, хто] — для перевірок
export function world(o) { if (o.phone !== undefined) phone = !!o.phone; if (o.map && !map) map = o.map; if (o.W) { W = o.W; gotW(W); } }
const buffer = async () => { if (typeof map === 'function') map = map(); if (!map) throw new Error('нема карти'); return map; };
/* у замовленні може бути обіцянка (файл ще їде): робітник уже зайнятий під цю роботу й тим часом розкладає острів */
const full = async a => { const r = {}; for (const k in a) r[k] = await a[k]; return r; };
async function here(q) { const t = now(); try { const { run } = await import('./meshwork.js'), r = await run(q.name, await full(q.args), NEED[q.name] ? W || await onW : null); stat.push([q.name, t, now(), 'сторінка']); q.ok(r); } catch (e) { q.no(e); } }
function hire() {
  if (list) return; const n = typeof Worker === 'undefined' ? 0 : Math.max(1, Math.min(phone ? 3 : 4, (navigator.hardwareConcurrency || 2) - 1)); list = [];
  for (let i = 0; i < n; i++) try { const w = new Worker(new URL('../build/meshwork.js', import.meta.url), { type: 'module' }), u = { i, w, q: null, t: 0, map: false }; list.push(u); w.onmessage = e => { const q = u.q, m = e.data; if (!q || m.id !== q.id) return; clearTimeout(u.t); u.q = null; stat.push([q.name, q.at, now(), 'робітник ' + i]); if (m.err) { console.warn('робітник', q.name, m.err); here(q); } else q.ok(m.r); pump(); }; w.onerror = e => { if (e.preventDefault) e.preventDefault(); fire(u, e.message); }; } catch (e) { break; }
}
function fire(u, why) { clearTimeout(u.t); const k = list ? list.indexOf(u) : -1; if (k >= 0) list.splice(k, 1); u.w.terminate(); const q = u.q; u.q = null; if (q) { console.warn('робітник', q.name, why || ''); here(q); } pump(); }
function pump() {
  if (!list) return; if (!Q.length) { if (shut && !list.some(u => u.q)) { for (const u of list) u.w.terminate(); list = null; } return; } if (!list.length) { for (const q of Q.splice(0)) here(q); return; }
  for (const u of list) { if (u.q || !Q.length) continue; const n = list.length; let k = Q.findIndex(q => PLACE[q.name] !== undefined && PLACE[q.name] % n === u.i % n); if (k < 0) k = Q.findIndex(q => PLACE[q.name] === undefined); if (k < 0) k = Q.findIndex(q => u.map || !NEED[q.name]); if (k < 0) continue; const q = Q.splice(k, 1)[0]; u.q = q; q.at = now(); send(u, q); }
}
async function send(u, q) { try { const m = { id: q.id, name: q.name, args: null }; if (NEED[q.name] && !u.map) { const map = await buffer(); u.map = true; u.w.postMessage({ map }); } m.args = await full(q.args); if (u.q !== q) return; u.t = setTimeout(() => fire(u, 'мовчить'), 30000); u.w.postMessage(m); } catch (e) { fire(u, e.message); } }
export const job = (name, args = {}) => new Promise((ok, no) => { shut = false; Q[FIRST[name] ? 'unshift' : 'push']({ id: ++id, name, args, ok, no, at: 0 }); hire(); pump(); });
export function one(name, args = {}) { const k = name + (args.phone ? ' легка' : '') + (args.type || ''); let p = memo.get(k); if (!p) { memo.set(k, p = job(name, args)); p.catch(() => memo.delete(k)); } return p; }
export function close() { shut = true; memo.clear(); pump(); }
/* готове лежить у файлі (tools/br3_made.mjs): беремо його, а не вдалося — рахуємо, як завжди */
const fromFile = (name, args, url) => { const k = name + (args.phone ? ' легка' : ''); if (memo.has(k)) return; const p = job('made', { url }).catch(e => { console.warn('готове', name, e.message); return job(name, args); }); memo.set(k, p); p.catch(() => memo.delete(k)); };
/* ready('ao-lite') — готове, пораховане відеокартою ще в tools/br3_made.mjs (затінення речей, рівні листя для телефона); нема — null, і частина сцени порахує сама. BR3_KEEP — сам цей інструмент: йому потрібні свіжі відповіді */
export const ready = n => (window.BR3_KEEP ? null : memo.get('made' + n) || null), KEEP = (n, v) => { if (window.BR3_KEEP) window.BR3_KEEP[n] = v; };
export const HOUSES = ['block3', 'hall', 'house2', 'barrack', 'barn', 'shop', 'cottage', 'hut', 'garage'];   // усі типи будинків острова, найдовші першими
export async function ahead({ base = '/assets/br3/', ver = '', phone = false }) {
  const { grab } = await import('../render/files.js'), bin = f => grab(base + 'data/' + f + ver, 'buf').catch(() => null); phone = !!phone;
  const dir = new URL(base + 'data/', location.href).href, F = phone ? { props: 'props-lite', light: 'light', water: 'water-lite', plants: 'plants-lite' } : { light: 'light' };
  if (phone && !window.BR3_KEEP) for (const n of ['ao-lite', 'leaf-lite']) one('made', { type: n, url: dir + 'made-' + n + '.bin' + ver }).catch(() => {});
  for (const [n, a] of [['props', { phone, guns: bin('guns-w.bin') }], ['light', { bin: bin('light.bin') }], ['plants', { phone }], ...(phone ? [] : [['cloth'], ['detail']]), ['water', { phone }], ...HOUSES.map(type => ['house', { type }])]) if (F[n]) fromFile(n, a, dir + 'made-' + F[n] + '.bin' + ver); else one(n, a).catch(() => {});
}
