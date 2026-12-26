/* ══════════════════════════════════════════════════════════════
   plinko2/host.js — нова «Плинко» (plinko2.js) на сайті замість public/plinko.js.
   Вмикається лише адресою ?plinko2=1 або localStorage kp_plinko2 = '1' (?plinko2=0 — старий режим, навіть якщо запам'ятали новий).
   Вимкнений — нічого не робить і не качає; увімкнений — качає, лише коли навели на картку режиму чи відкрили його.
   Підключати після plinko.js і duo.js: підміняє startPlinko / closePlinkoOverlay. Немає WebGL 2 або щось не завантажилось — грає старий режим.
   Хто кидає (random.org), запис переможця й картка — як і були: app.js, duo.js.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const V = '20261225011500', DIR = '/assets/plinko2/', want = /[?&]plinko2=(\w+)/.exec(location.search);
  const on = want ? want[1] === '1' : (() => { try { return localStorage.getItem('kp_plinko2') === '1'; } catch (e) { return false; } })();
  if (!on || typeof window.startPlinko !== 'function') return;

  const $ = id => document.getElementById(id), old = { start: window.startPlinko, close: window.closePlinkoOverlay };
  let mod = null, modP = null, bad = typeof WebGL2RenderingContext === 'undefined', run = 0, ov = null;
  const FILES = 'plinko2.css stage.js gl.js phys.js board.webp room.webp back.webp'.split(' ');
  const early = window.__pl2files = new Map();      // картинки качаємо самі, сцена забирає готові відповіді: через <link rel=preload> такий самий fetch, поки файл їде, у Chrome інколи обривається
  function load() {   // усе одразу, а не ланцюжком «файл за файлом»
    if (modP) return modP;
    const css = new Promise(ok => { for (const f of FILES) { const js = f.endsWith('.js'), st = f.endsWith('.css'); if (!js && !st) { const u = new URL(DIR + f + '?v=' + V, location.href).href, p = fetch(u); p.catch(() => {}); early.set(u, p); continue; } const l = document.createElement('link'); l.rel = st ? 'stylesheet' : 'modulepreload'; if (st) l.onload = l.onerror = ok; l.href = DIR + f + '?v=' + V; document.head.appendChild(l); } });
    return (modP = Promise.all([import(DIR + 'plinko2.js?v=' + V), css]).then(r => (mod = r[0]), e => { modP = null; throw e; }));
  }
  // навели на картку режиму (чи на СТАРТ, коли він уже вибраний) — готуємо сцену
  const tile = e => e.target && e.target.closest && e.target.closest('.mode-tile[data-mode="plinko"]'), grid = $('mode-grid'), start = document.querySelector('.hero-start');
  let hover = 0; const warm = () => { if (!bad && phase === 'idle') load().then(m => m.preload()).then(() => { window.__pl2.ready = () => true; }).catch(() => {}); };
  if (grid) {
    grid.addEventListener('pointerover', e => { clearTimeout(hover); if (tile(e)) hover = setTimeout(warm, 90); }, { passive: true });
    grid.addEventListener('focusin', e => { if (tile(e)) warm(); }); grid.addEventListener('click', e => { if (tile(e)) warm(); });
  }
  if (start) for (const ev of ['pointerenter', 'focus']) start.addEventListener(ev, () => { if (gameMode === 'plinko') warm(); }, { passive: true });

  // коло — кривими, а не командою «a»: дугу Chrome на відеокарті вперше малює до 60 мс, криві — 5 мс (заміряно)
  const LOOP = 'M20 12C20 16.42 16.42 20 12 20C7.58 20 4 16.42 4 12C4 7.58 7.58 4 12 4C14.2 4 16.2 4.9 17.66 6.34';
  const ICO = '<svg class="kp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="' + LOOP + '"/><path d="M20 4v5h-5"/></svg>';
  const box = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };
  const TINT = { kick: [.045, .40, .012], twitch: [.17, .05, .62], youtube: [.60, .022, .012] };            // шарик і найбільший ікс — кольору платформи
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k === 'x' ? 'plinko_bet_x' : 'plinko_bet')); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k === 'x' ? 'plinko_bet_x' : 'plinko_bet', JSON.stringify(v)); } catch (e) { /* приватний режим */ } } };
  function fallback(e) { console.warn('[plinko2] новий режим не запустився — граємо старий', e); bad = true; run++; if (ov) { ov.remove(); ov = null; } if (mod) mod.closePlinko(); return old.start(); }

  window.startPlinko = async function () {
    if (bad) return old.start();
    if (!state.participants.length) return alert('Нет участников');
    const sides = KPDuo.sides({ min: 1, drawn: true });
    if (!sides.length || !sides[0].elig.length) return alert('Все участники уже выигрывали. Сбросьте розыгрыш и проведите новую регистрацию.');
    const my = ++run, two = sides.length > 1, info = []; phase = 'racing';
    if (!ov) { ov = document.createElement('div'); ov.id = 'plinko-overlay'; ov.style.background = '#060505'; document.body.appendChild(ov); } ov.className = 'p2on visible';
    const drawn = new Set(winnersHistory.map(w => String(w.name).toLowerCase()));
    let m; try { m = await load(); } catch (e) { return my === run ? fallback(e) : undefined; }
    if (my !== run) return;
    try {
      await m.openPlinko({
        root: ov, store, random: () => secureRandomInt(1e9) / 1e9, alive: () => my === run, tint: s => TINT[KPDuo.plat(s || 'main')] || TINT.kick,
        // тіньовий бан: у переборі ніків крутяться всі, кидає — лише допущений
        sides: sides.map((s, i) => ({ side: s.key, pool: s.all.filter(n => !drawn.has(String(n).toLowerCase())), icon: s.key ? KPDuo.plat(s.key) : '',
          pick: async () => { const r = info[i] = await KPDuo.roll(() => rollPick(s.elig, 1, 'Плинко: кто бросает шарик (из ' + s.elig.length + ')')); return r.v[0]; } })),
        avatar: n => '/api/avatar/' + encodeURIComponent(n), covered: () => $('winner-announce').classList.contains('visible'),
        // хрестик і «Закрыть» перепитують (kpconfirm.js шукає їх за onclick)
        close: box('', '<button type="button" title="Закрыть" onclick="closePlinkoOverlay()">Закрыть</button>').firstChild,
        after: box('p2-after', '<button type="button" onclick="startPlinko()">' + ICO + 'Ещё раз</button>' + (KPDuo.both() ? KPDuo.rerollBtns('').split('M20 12a8 8 0 1 1-2.34-5.66').join(LOOP) : '') + '<button type="button" onclick="closePlinkoOverlay()">Закрыть</button>'),
        onDone(res) {
          phase = 'done';
          if (res.length > 1) KPDuo.finish(res.map((x, i) => ({ name: x.name, prize: x.prize, side: x.side, source: info[i].source, proof: info[i].proof })));
          else { window.WA_PRIZE = res[0].prize; addWinner(res[0].name, { side: res[0].side }); }
        },
        onError(e) { console.warn('[plinko2]', e); if (my === run) window.closePlinkoOverlay(); },
      });
    } catch (e) { if (my === run) fallback(e); }
  };
  window.closePlinkoOverlay = function (silent) {
    if (!ov) return old.close(silent);
    run++; ov.classList.remove('visible'); if (mod) mod.closePlinko();
    if (!silent && phase !== 'idle') { phase = 'idle'; resetGameUI(); }
  };
  window.__pl2 = () => mod && mod.session();               // гра на екрані — для перевірок і відладки з консолі
})();
