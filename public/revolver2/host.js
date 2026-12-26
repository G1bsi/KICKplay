/* ══════════════════════════════════════════════════════════════
   host.js — новий «Револьвер» (rev2.js) на сайті замість revolver3d.js.
   Вмикається лише адресою ?rev=2 або localStorage kp_rev2 = '1' (?rev=1 — старий, навіть якщо запам'ятали новий).
   Вимкнений — нічого не робить і не качає; увімкнений — качає, лише коли навели на картку режиму чи відкрили його.
   Підключати після revolver3d.js: він підміняє window.runRevolver, а тут підміна поверх нього. Немає WebGL 2 або щось
   не завантажилось — грає старий режим. Набір людей (random.org), запис переможця й картка — як і були: app.js, duo.js.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const V = '20261225210000', DIR = '/assets/revolver2/';
  const want = /[?&]rev=(\w+)/.exec(location.search), on = want ? want[1] === '2' : (() => { try { return localStorage.getItem('kp_rev2') === '1'; } catch (e) { return false; } })();
  if (!on || typeof window.runRevolver !== 'function') return;
  window.KP_REV2 = true;                                  // revolver3d.js за цим прапорцем не качає свою модель усім підряд

  const $ = id => document.getElementById(id), old = { start: window.startRevolverGame, run: window.runRevolver, close: window.closeRevolverOverlay };
  let mod = null, modP = null, bad = typeof WebGL2RenderingContext === 'undefined', root = null, cur = null;      // bad — ця машина грає старий режим; cur — гра на екрані: { my, args, give }
  // код і файли сцени качаємо всі одразу, а не ланцюжком «файл за файлом»: на звичайній мережі це пів секунди різниці
  const FILES = 'rev2.css stage.js gl.js shaders.js gun.glb gun.json stage_a.json env_a.webp back_a.webp table_c.webp table_n.webp fx.webp'.split(' ');
  const early = window.__rev2files = new Map();      // моделі й картинки качаємо самі, сцена забирає готові відповіді: через <link rel=preload> такий самий fetch, поки файл їде, у Chrome інколи обривається
  function load() {
    if (modP) return modP;
    for (const f of FILES) { const js = f.endsWith('.js'), css = f.endsWith('.css'); if (!js && !css) { const u = new URL(DIR + f + '?v=' + V, location.href).href, p = fetch(u); p.catch(() => {}); early.set(u, p); continue; } const l = document.createElement('link'); l.rel = js ? 'modulepreload' : 'preload'; if (css) l.as = 'style'; l.href = DIR + f + '?v=' + V; document.head.appendChild(l); }
    return (modP = import(DIR + 'rev2.js?v=' + V).then(m => (mod = m), e => { modP = null; throw e; }));
  }

  // ── навели на картку режиму (чи на СТАРТ, коли він уже вибраний) — готуємо все, щоб гра відкрилась миттєво ──
  const tile = e => e.target && e.target.closest && e.target.closest('.mode-tile[data-mode="revolver"]'), grid = $('mode-grid'), start = document.querySelector('.hero-start');
  // скільки буде револьверів — рахуємо тихо: KPDuo.sides() ще й показує підказку, коли одній платформі бракує людей
  const guess = () => { try { const s = KPDuo.both() && KPDuo.split(state.participants); return s && s.main.length > 1 && s.yt.length > 1 ? 2 : 1; } catch (e) { return 1; } };
  let hover = 0;
  const warm = () => { if (!bad && phase === 'idle' && !cur) load().then(m => { if (!cur) m.preload({ guns: guess() }); }).catch(() => {}); };
  if (grid) {
    grid.addEventListener('pointerover', e => { clearTimeout(hover); if (tile(e)) hover = setTimeout(warm, 90); }, { passive: true });
    grid.addEventListener('focusin', e => { if (tile(e)) warm(); });
    grid.addEventListener('click', e => { if (tile(e)) warm(); });
  }
  if (start) for (const ev of ['pointerenter', 'focus']) start.addEventListener(ev, () => { if (gameMode === 'revolver') warm(); }, { passive: true });

  const ICO = '<svg class="kp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
  const box = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };
  function clear() { cur = null; if (root) { root.remove(); root = null; } $('revolver-overlay').classList.remove('rev2on'); }

  // ── гра на екрані одразу; люди сядуть у камори, щойно random.org їх набере (me.give) ──
  function show(my, n) {
    const ov = $('revolver-overlay'), me = cur = { my, args: null, give: null }, prev = root, sides = new Promise(ok => { me.give = ok; });
    ov.classList.remove('rev3d', 'revduo'); ov.classList.add('visible', 'rev2on'); $('revolver-overlay-controls').style.display = 'none';
    const mine = root = box('rev2-root', ''); mine.style.cssText = 'position:absolute;inset:0;z-index:3;background:#060505'; ov.appendChild(mine);   // стилі ще в дорозі, а старої розмітки вже не видно
    load().then(m => {
      if (my !== revRun) return null;
      const game = m.openRevolver({
        root: mine, guns: n, sides, random: secureRandomInt, alive: () => my === revRun,
        // хрестик і «Завершить» перепитують (kpconfirm.js шукає їх за onclick)
        close: box('', '<button type="button" title="Закрыть" onclick="closeRevolverOverlay()">Закрыть</button>').firstChild,
        after: box('r2-after', '<button type="button" onclick="startRevolverGame()">' + ICO + 'Ещё раз</button>' + (KPDuo.both() ? KPDuo.rerollBtns('') : '') + '<button type="button" onclick="closeRevolverOverlay()">Завершить</button>'),
        covered: () => $('winner-announce').classList.contains('visible'),
        onDone(names, winners) {
          phase = 'done';
          if (winners.length > 1) KPDuo.finish(winners.map(w => ({ name: w.name, side: w.side, source: w.source, proof: w.proof })));
          else addWinner(names[0], { side: winners[0].side });
        },
      });
      if (prev) prev.remove();
      return game;
    }).catch(e => {
      mine.remove(); if (my !== revRun) return;
      console.warn('[revolver2] новий режим не запустився — граємо старий', e);
      bad = true; clear();
      if (me.args) old.run.apply(null, me.args); else $('revolver-overlay').classList.remove('visible');   // людей ще набирають — старий режим відкриється сам
    });
    return me;
  }

  // startRevolverGame() (app.js) перевіряє, чи є кому грати, і чесно набирає людей — а сцена тим часом уже оживає
  window.startRevolverGame = function () {
    const was = revPicking, r = old.start.apply(this, arguments);
    if (bad || was || !revPicking) return r;
    const my = revRun; let n = 1; try { n = KPDuo.sides({ min: 2, elig: 2 }).length > 1 ? 2 : 1; } catch (e) { /* один */ }
    const me = show(my, n);
    return r.catch(e => { if (cur === me && my === revRun) window.closeRevolverOverlay(); throw e; });
  };
  // люди набрані: sides — [{ side, names, source, proof }]
  window.runRevolver = async function (qualifiers, sides) {
    if (bad) return old.run(qualifiers, sides);
    const list = sides && sides.length ? sides : [{ side: null, names: qualifiers }], my = revRun;
    phase = 'racing';
    const me = cur && cur.my === my ? cur : show(my, list.length);
    me.args = [qualifiers, sides];
    me.give(list.map(s => ({ side: s.side, names: s.names, source: s.source, proof: s.proof, tag: list.length > 1 ? KPDuo.tag(s.side) : '' })));
  };
  window.__rev2 = () => mod && mod.session();               // гра на екрані — для перевірок і відладки з консолі
  window.closeRevolverOverlay = function () {
    const r = old.close.apply(this, arguments);           // revRun++ — гра чи завантаження, що йшли, вже нікому не потрібні
    if (mod) mod.closeRevolver();
    clear(); return r;
  };
})();
