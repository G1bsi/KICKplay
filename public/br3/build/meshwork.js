/* build/meshwork.js — робітник (Worker): рахує поза головним потоком усе, чому не треба ні DOM, ні відеокарти, щоб екран завантаження не завмирав. Запускає його build/pool.js; там же й запасний шлях — ті самі функції на сторінці.
   Запит { id, name, args } → відповідь { id, r } або { id, err }; окремо й раз на робітника { map } — байти карти: острів він розкладає сам. JOBS: назва → функція (args, W); модулі беруться, коли треба.
   Сітки будинків — у шапці build/house.js; меблів може не бути. */
const NEED = { props: 1, light: 1, water: 1 };   // цим роботам треба острів
let FM = null, ready = null; const furniture = () => ready ||= import('./furniture.js').then(m => { FM = m; }, () => {});
export const JOBS = {
  made: async ({ url }) => (await import('./made.js')).made(url),
  house: async ({ type }) => { const [{ houseMesh, capMesh }] = await Promise.all([import('./house.js'), furniture()]), o = { type, h0: houseMesh(type, 0), h1: houseMesh(type, 1), cap: capMesh(type), f0: null, f1: null }; if (FM) try { o.f0 = FM.furnitureMesh(type, 0); o.f1 = FM.furnitureMesh(type, 1); } catch (e) { o.bad = 'меблі ' + type + ': ' + e.message; } return o; },
  light: async ({ bin }, W) => { const { setLight, lightAtlas } = await import('./lightgrid.js'); if (bin) try { setLight(W, bin); } catch { } return lightAtlas(W); },
  props: async ({ phone, guns }, W) => { const [{ packProps }, { readG }] = await Promise.all([import('./props.js'), import('../render/gfile.js')]); let F = null; if (guns) try { F = readG(guns); } catch { } return packProps({ phone, guns: F, W }); },
  water: async (a, W) => (await import('./water.js')).waterJob(a, W),
  plants: async a => (await import('./plantwork.js')).plantJob(a),
  leaf: async a => (await import('./plantwork.js')).leafJob(a),
  cut: async a => (await import('./plantwork.js')).cutJob(a),
  contour: async a => (await import('./plantwork.js')).contourJob(a),
  detail: async () => (await import('./micro.js')).detailData(),
  cloth: async () => (await import('./micro.js')).clothData(),
};
export const run = (name, args, W) => JOBS[name](args, W);
/* буфери відповіді віддаємо, а не копіюємо */
function buffers(v, S, d = 0) { if (!v || typeof v !== 'object' || d > 6) return S; if (ArrayBuffer.isView(v)) S.add(v.buffer); else if (Array.isArray(v)) { if (v.length && typeof v[0] === 'object') for (const x of v) buffers(x, S, d + 1); } else for (const k in v) buffers(v[k], S, d + 1); return S; }
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) { let W = null; self.onmessage = async e => { const { id, name, args } = e.data; if (e.data.map) { const b = e.data.map; W = import('../core/world.js').then(m => m.loadWorld(b)); W.catch(() => {}); return; } try { const r = await run(name, args, NEED[name] && W ? await W : null); self.postMessage({ id, r }, [...buffers(r, new Set())]); } catch (x) { self.postMessage({ id, err: String(x && x.message || x) }); } }; }
