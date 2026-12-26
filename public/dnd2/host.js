/* ══════════════════════════════════════════════════════════════
   dnd2/host.js — «Нищий кейс» у новому вигляді (dnd2.js) замість dnd.js.
   Вмикається localStorage kp_dnd2 = '1' або адресою ?dnd2=1 (?dnd2=0 — старий, навіть якщо запам'ятали новий). Вимкнений — нічого не робить і не качає.
   Підключати після «сплячого» рядка dnd.js: увімкнений забирає цей рядок, щоб стара студія не вантажилась поруч. Не запустилось — вмикається старий dnd.js із нуля.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const V = '20261225f', DIR = '/assets/dnd2/', Q = '?v=' + V, want = /[?&]dnd2=(\w+)/.exec(location.search), on = want ? want[1] === '1' : (() => { try { return localStorage.getItem('kp_dnd2') === '1'; } catch (e) { return false; } })();
  if (!on) return; window.KP_DND2 = true;
  const nap = document.querySelector('script.kp-later[data-mode="dnd"]'), OLD = nap ? nap.getAttribute('src') : '/assets/dnd.js'; if (nap) nap.remove();
  let mod = null, modP = null, bad = false, oldP = null; const early = window.__dnd2files = new Map(), names = [];
  const FILES = ['back.webp', 'lay.webp', 'case.webp', 'lm.webp', 'env.webp', 'kit.bin'];
  function load() {
    if (modP) return modP;
    for (const f of ['dnd2.js', 'stage.js']) { const l = document.createElement('link'); l.rel = 'modulepreload'; l.href = DIR + f + Q; document.head.appendChild(l); }
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = DIR + 'dnd2.css' + Q; const css = new Promise((ok, no) => { l.onload = ok; l.onerror = no; }); document.head.appendChild(l);
    if (!/[?&]dnd2flat=1/.test(location.search)) for (const f of FILES) { const p = fetch(DIR + f + Q); p.catch(() => early.delete(f)); early.set(f, p); }
    return (modP = Promise.all([import(DIR + 'dnd2.js' + Q), css]).then(([m]) => { mod = m; for (const u of names.splice(0)) m.chat(u); return m; }, e => { modP = null; early.clear(); throw e; }));
  }
  const me = { startDnd: start, closeDndOverlay: close, dndChat: chat };
  function old() { return oldP || (oldP = new Promise((ok, no) => { if (mod) mod.dispose(); const s = document.createElement('script'); s.src = OLD; s.onload = () => ok(); s.onerror = () => { oldP = null; no(new Error('dnd.js')); }; document.body.appendChild(s); })); }   // dnd.js сам займе window.startDnd та інші
  async function fall(e) { console.warn('[dnd2] новий вигляд не запустився — вмикаю старий', e); bad = true; await old(); if (window.startDnd !== start) return window.startDnd(); }
  async function start() { if (bad) return fall('ще раз'); let m; try { m = await load(); } catch (e) { return fall(e); } return m.start(); }
  function close(q) { if (mod) mod.close(q); }
  function chat(u, c) { if (mod) mod.chat(u, c); else if (u) { const i = names.indexOf(u); if (i >= 0) names.splice(i, 1); names.push(u); if (names.length > 300) names.shift(); } }
  Object.assign(window, me); Object.defineProperty(window, '__dnd', { configurable: true, get: () => mod && mod.api, set(v) { Object.defineProperty(window, '__dnd', { value: v, writable: true, configurable: true }); } });
  const warm = () => { if (!bad) load().then(m => m.preload()).catch(e => console.warn('[dnd2] прогрів', e)); };
  // навели на картку режиму, вибрали її або навели на СТАРТ — двір збирається у фоні, і гра відкривається одразу
  let t = 0; const tile = e => e.target && e.target.closest && e.target.closest('.mode-tile[data-mode="dnd"]'), grid = document.getElementById('mode-grid'), cur = () => { try { return gameMode; } catch (e) { return ''; } }, calm = () => { try { return phase === 'idle' || phase === 'done'; } catch (e) { return true; } };
  if (grid) { grid.addEventListener('pointerover', e => { clearTimeout(t); if (tile(e)) t = setTimeout(() => calm() && warm(), 90); }, { passive: true }); for (const ev of ['focusin', 'click']) grid.addEventListener(ev, e => { if (tile(e) && calm()) warm(); }); }
  for (const s of document.querySelectorAll('.hero-start')) for (const ev of ['pointerenter', 'focus']) s.addEventListener(ev, () => { if (cur() === 'dnd' && calm()) warm(); }, { passive: true });
})();
