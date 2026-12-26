/* ══════════════════════════════════════════════════════════════
   stake2/host.js — новий «Крейзи» (stake2.js) на сайті замість stake.js.
   Вмикається лише адресою ?stake2=1 або localStorage kp_stake2 = '1' (?stake2=0 — старий, навіть якщо запам'ятали новий).
   Вимкнений — нічого не робить і не качає; увімкнений — качає, лише коли навели на картку режиму чи відкрили його.
   Підключати після stake.js: він додає картку режиму (лише дозволеним каналам) і window.startStake, а тут підміна поверх нього.
   Немає WebGL 2 або щось не завантажилось — грає старий режим із тим самим гравцем.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const V = '20261225c', DIR = '/assets/stake2/', want = /[?&]stake2=(\w+)/.exec(location.search), on = want ? want[1] === '1' : (() => { try { return localStorage.getItem('kp_stake2') === '1'; } catch (e) { return false; } })();
  if (!on || typeof window.startStake !== 'function') return;
  window.KP_STAKE2 = true;                                // stake.js за цим прапорцем не готує свою сцену
  const old = { start: window.startStake, close: window.closeStakeOverlay, chat: window.stakeChat, api: window.__stake }; let mod = null, modP = null, bad = typeof WebGL2RenderingContext === 'undefined';
  // код і файли сцени качаємо всі одразу, а не ланцюжком «файл за файлом»
  const FILES = 'stake2.css rules.js scene.js gl.js shaders.js kit.bin penguin.chm env.webp curtain.webp light.webp wood.webp tick.webp light.json'.split(' '), early = window.__st2files = new Map(), Q = '?v=' + V;
  function load() {
    if (modP) return modP; let css = null;
    for (const f of FILES) { if (f.endsWith('.js')) { const l = document.createElement('link'); l.rel = 'modulepreload'; l.href = DIR + f; document.head.appendChild(l); } else if (f.endsWith('.css')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = DIR + f + Q; css = new Promise((ok, no) => { l.onload = ok; l.onerror = no; }); document.head.appendChild(l); } else { const p = fetch(DIR + f + Q); p.catch(() => {}); early.set(f, p); } }
    return (modP = Promise.all([import(DIR + 'stake2.js' + Q), css]).then(([m]) => (mod = m), e => { modP = null; early.clear(); throw e; }));
  }
  const fall = (e, who) => { console.warn('[stake2] новий режим не запустився — граємо старий', e); bad = true; if (mod) mod.dispose(); return old.start(who); };
  const warm = () => { if (!bad) load().then(m => m.preload()).catch(() => {}); };
  // змінні app.js (let/const) модулю не видно — передаємо їх звідси
  const G = { state: () => state, winnersHistory: () => winnersHistory, KPDuo: () => KPDuo, blEligible: () => blEligible, rollPick: () => rollPick, gameMode: () => gameMode, hideRouletteOverlay: () => hideRouletteOverlay, parseChatContent: () => parseChatContent, WC: () => WC };
  window.__st2host = { get: n => { try { return G[n] ? G[n]() : undefined; } catch (e) { return undefined; } }, phase: v => { try { phase = v; } catch (e) { /* сторінка без app.js */ } } };
  // ── навели на картку режиму (чи на СТАРТ, коли він уже вибраний) — готуємо все, щоб гра відкрилась миттєво ──
  const tile = e => e.target && e.target.closest && e.target.closest('.mode-tile[data-mode="stake"]'), grid = document.getElementById('mode-grid'); let hover = 0;
  if (grid) { grid.addEventListener('pointerover', e => { clearTimeout(hover); if (tile(e)) hover = setTimeout(warm, 90); }, { passive: true }); grid.addEventListener('focusin', e => { if (tile(e)) warm(); }); grid.addEventListener('click', e => { if (tile(e)) warm(); }); }
  const cur = () => { try { return gameMode; } catch (e) { return ''; } }; for (const s of document.querySelectorAll('.hero-start')) for (const ev of ['pointerenter', 'focus']) s.addEventListener(ev, () => { if (cur() === 'stake') warm(); }, { passive: true });

  window.startStake = async function (who) { if (bad) return old.start(who); let m; try { m = await load(); } catch (e) { return fall(e, who); } try { return await m.start(who); } catch (e) { return fall(e, e && e.player || who); } };
  window.closeStakeOverlay = function () { if (bad) return old.close(); if (mod) mod.close(); else old.close(); };
  window.stakeChat = function (u, c) { old.chat(u, c); if (mod && !bad) mod.chat(u, c); else if (!bad) (window.__st2chat = window.__st2chat || []).push(u); };
  Object.defineProperty(window, '__stake', { configurable: true, get: () => (bad || !mod ? old.api : mod.api) });
})();
