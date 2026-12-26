/* ══════════════════════════════════════════════════════════════
   default2/host.js — новий «Дефолт» (барабан із табличками) на сайті замість roulette2.js.
   Вмикається лише адресою ?default2=1 або localStorage kp_default2 = '1' (?default2=0 — старий, навіть якщо запам'ятали новий).
   Вимкнений — нічого не робить і не качає; увімкнений — качає, лише коли навели на картку режиму чи на СТАРТ.
   Підключати після roulette2.js і duo.js: підміна поверх startRoulette, hideRouletteOverlay і rouletteSpin (ним обирають гравця
   «Крейзи» й «Нищий кейс»). Немає WebGL 2 або щось не завантажилось — грає старий режим.
   Хто грає (KPDuo.sides), хто виграв (rollInt, random.org), запис і картка переможця — той самий код сайту, що й був.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const V = '20261224214355', DIR = '/assets/default2/';
  const want = /[?&]default2=(\w+)/.exec(location.search), on = want ? want[1] !== '0' : (() => { try { return localStorage.getItem('kp_default2') === '1'; } catch (e) { return false; } })();
  if (!on || typeof window.startRoulette !== 'function') return;
  const $ = id => document.getElementById(id), old = { start: window.startRoulette, hide: window.hideRouletteOverlay, spin: window.rouletteSpin };
  let mod = null, modP = null, bad = typeof WebGL2RenderingContext === 'undefined', root = null, game = null, run = 0;       // bad — ця машина грає старий режим; run — номер прокруту: новий або закриття скасовує попередній

  const CODE = 'default2.js scene.js shaders.js gl.js motion.js'.split(' '), PICS = 'light.webp grit.webp wood.webp'.split(' ');      // усе одразу, а не ланцюжком «файл за файлом»
  function load() {
    if (modP) return modP;
    // спершу код: поки їдуть картинки, відеокарта вже збирає шейдери. Високий пріоритет — бо сайт у цей час догружає у фоні старі режими
    const link = (rel, href) => { const l = document.createElement('link'); l.rel = rel; l.fetchPriority = 'high'; l.href = DIR + href; document.head.appendChild(l); }, pics = {};
    for (const f of CODE) link('modulepreload', f + (f === 'default2.js' ? '?v=' + V : '')); link('stylesheet', 'default2.css?v=' + V);
    for (const f of PICS) (pics[f] = fetch(DIR + f + '?v=' + V, { priority: 'high' }).then(r => { if (!r.ok) throw new Error(r.status + ' ' + f); return r.blob(); })).catch(() => {});      // звичайним fetch і один раз: чому не preload, написано в gl.js (bitmap)
    return (modP = import(DIR + 'default2.js?v=' + V).then(m => { m.give(pics); return (mod = m); }, e => { modP = null; throw e; }));
  }
  // ── навели на картку режиму (чи на СТАРТ, коли він уже вибраний) — готуємо все, щоб гра відкрилась миттєво ──
  const tile = e => e.target && e.target.closest && e.target.closest('.mode-tile[data-mode="roulette"]'), grid = $('mode-grid'), startBtn = document.querySelector('.hero-start');
  const warm = () => { if (!bad && phase === 'idle' && !game) load().then(m => { if (!game) return m.preload({ lanes: guess() }); }).catch(() => {}); };
  const guess = () => { try { return KPDuo.both() ? 2 : 1; } catch (e) { return 1; } };
  let hover = 0;
  if (grid) {
    grid.addEventListener('pointerover', e => { clearTimeout(hover); if (tile(e)) hover = setTimeout(warm, 90); }, { passive: true });
    grid.addEventListener('focusin', e => { if (tile(e)) warm(); }); grid.addEventListener('click', e => { if (tile(e)) warm(); });
  }
  if (startBtn) for (const ev of ['pointerenter', 'focus']) startBtn.addEventListener(ev, () => { if (gameMode === 'roulette') warm(); }, { passive: true });

  const COLOR = { kick: '#53fc18', youtube: '#ff2f2f', twitch: '#9146ff' };
  const lane = (key, tagged) => { const p = key && window.KPDuo ? KPDuo.plat(key) : (typeof state !== 'undefined' && state.platform === 'twitch' ? 'twitch' : 'kick'); return { key: key || 'one', color: COLOR[p] || COLOR.kick, tag: tagged ? KPDuo.tag(key) : '' }; };
  const covered = () => { const w = $('winner-announce'); return !!w && w.classList.contains('visible'); };

  // сцена на екрані; та сама гра лишається для реролу — барабан рушає з того місця, де стояв
  async function show(lanes) {
    const ov = $('roulette-overlay'); ov.classList.remove('rl2', 'rl2duo'); ov.classList.add('visible', 'df2on'); $('roulette-overlay-controls').style.display = 'none';
    if (!root) { root = document.createElement('div'); root.className = 'df2-root'; root.style.cssText = 'position:absolute;inset:0;z-index:1;background:#060606'; ov.prepend(root); }
    if (game && !game.dead) { game.lanes(lanes); return game; }
    const my = root, m = await load(); if (my !== root) return null;
    const x = document.createElement('button'); x.type = 'button'; x.title = 'Закрыть'; x.textContent = 'Закрыть'; x.setAttribute('onclick', 'closeRouletteOverlay()');       // за onclick хрестик знаходить kpconfirm.js і перепитує
    game = m.openDrums({ root, lanes, covered, close: x, url: n => '/api/avatar/' + encodeURIComponent(n) + '?img=1', onLayout: () => { for (const k of ['--beam', '--foot']) ov.style.setProperty(k, my.style.getPropertyValue(k)); } });
    await game.ready; return my === root ? game : null;
  }
  function drop() { if (game) game.close(); game = null; if (root) root.remove(); root = null; $('roulette-overlay').classList.remove('df2on'); $('roulette-overlay-hint').classList.remove('df2-quiet'); }
  function fail(e) { console.warn('[default2] новий барабан не запустився — грає старий', e); bad = true; drop(); $('roulette-overlay').classList.remove('visible'); }

  // після двох барабанів у панелі — ще й рерол лише однієї сторони (як у roulette2.js)
  function dock(both, two) { const c = $('roulette-overlay-controls'); c.querySelectorAll('.duo-dock').forEach(b => b.remove()); c.classList.toggle('duo', two); if (both) c.firstElementChild.insertAdjacentHTML('afterend', KPDuo.rerollBtns('kp-dock-btn duo-dock')); }

  window.startRoulette = async function (fast) {
    if (bad) return old.start(fast);
    if (!state.participants.length) return alert('Нет участников');
    const sides = KPDuo.sides({ min: 1, drawn: true });              // уже випадали й заблоковані виграти не можуть, але на барабані є
    if (!sides.length || !sides[0].elig.length) return alert(sides.length ? 'Все участники уже выпадали. Сбросьте розыгрыш и проведите новую регистрацию.' : KPDuo.why(1));
    const my = ++run, two = sides.length > 1, hint = $('roulette-overlay-hint'); phase = 'racing'; dock(KPDuo.both(), two); hint.textContent = ''; hint.classList.add('df2-quiet');
    const rolls = sides.map(s => { let info = null; const p = (two ? KPDuo.roll(() => rollInt(s.elig.length)).then(r => { info = r; return s.elig[r.v]; }) : rollInt(s.elig.length).then(i => s.elig[i])); p.catch(() => {}); return { p, info: () => info }; });       // випадок питаємо одразу, поки сцена з'являється
    let g; try { g = await show(sides.map(s => lane(s.key, two))); } catch (e) { fail(e); return my === run ? old.start(fast) : undefined; }
    if (!g || my !== run) return;
    let names; try { names = await Promise.all(sides.map((s, k) => g.spin(k, { pool: s.all, fast: !!fast, slow: !fast, pick: () => rolls[k].p }))); } catch (e) { if (my === run) window.closeRouletteOverlay(); throw e; }
    if (my !== run || names.some(n => !n)) return;                 // закрили посеред прокруту або вже йде новий
    hint.textContent = (two ? 'Победители: ' : 'Победитель: ') + names.join(' и '); $('roulette-overlay-controls').style.display = 'flex'; phase = 'done';
    if (two) KPDuo.finish(names.map((name, k) => ({ name, side: sides[k].key, source: rolls[k].info().source, proof: rolls[k].info().proof }))); else addWinner(names[0], { side: sides[0].key });
  };
  // тим самим барабаном обирають гравця інші режими (stake.js, dnd.js): opts — { pool, pick, hint, fast }
  window.rouletteSpin = async function (opts) {
    if (bad) return old.spin(opts);
    const my = ++run, hint = $('roulette-overlay-hint'); dock(false, false); hint.classList.remove('df2-quiet'); hint.textContent = opts.hint || ''; const roll = Promise.resolve(opts.pick()); roll.catch(() => {});
    let g; try { g = await show([lane(null, false)]); } catch (e) { fail(e); return my === run ? old.spin({ ...opts, pick: () => roll }) : null; }
    if (!g || my !== run) return null;
    const name = await g.spin(0, { pool: opts.pool, fast: !!opts.fast, slow: !!opts.slow, pick: () => roll }); return my === run ? name : null;
  };
  window.hideRouletteOverlay = function () { run++; drop(); return old.hide.apply(this, arguments); };
  window.__default2 = () => game;                                  // гра на екрані — для перевірок і консолі
})();
