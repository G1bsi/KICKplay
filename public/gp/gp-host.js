/* ══════════════════════════════════════════════════════════════
   gp-host.js — режим «Гран-при» у панелі: сторінка гонки (public/gp/index.html) поверх панелі в iframe.
   Машинами керують глядачі, гонку рахує сервер (ws-gp.js). Панель робить дві речі: чесно обирає пілотів (rollPick → random.org,
   без заблокованих, з фільтром платформи) і записує переможця — першу живу людину на фініші.
   Записуємо одразу, а картку, чат і час на відповідь запускаємо, коли глядачі вже побачили підсумки (addWinner … later).
   Повідомлення між панеллю та сторінкою описані на початку public/gp/shell.js.
   ══════════════════════════════════════════════════════════════ */
(function () {
  // На сайті плитка є лише там, де сервер прислав newModes (тестовий профіль TEST_CHANNELS або NEW_MODES=all); на локалці — завжди.
  const addTile = () => { if (typeof GAME_MODES === 'undefined' || GAME_MODES.find(m => m.id === 'gp')) return false; GAME_MODES.push({ id: 'gp', icon: '🏎️', label: 'Гран-при' }); return true; };
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) addTile();
  window.kpGpAllow = () => { if (addTile() && window.kpBuildModeTiles) window.kpBuildModeTiles(); };
  const $ = id => document.getElementById(id), low = s => String(s).toLowerCase(), KEY = 'gp_cfg2', MEM = 'gp_live', LIM = { n: [2, 20], laps: [1, 5] }, set = { n: 20, laps: 3, from: 'all' };

  // ── налаштування (хто їде, пілоти, кола) обирають на першому екрані гонки; браузер пам'ятає вибір ──
  function take(o) { if (o && typeof o === 'object') { for (const k in LIM) if (Number.isInteger(o[k])) set[k] = Math.max(LIM[k][0], Math.min(LIM[k][1], o[k])); if (o.from === 'link' || o.from === 'all') set.from = o.from; } }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch (e) { /* без сховища */ } };
  try { take(JSON.parse(localStorage.getItem(KEY))); } catch (e) { take(); }
  // «Только YouTube» показує сама сторінка гонки — плашка панелі (duo.js) лягла б поверх
  document.head.appendChild(document.createElement('style')).textContent = 'body:has(> #gp-overlay) > #duo-only { display: none !important }';

  // ── сторінка гонки ──
  let cur = null;                                          // { ov, fr, side, … } — вікно, яке зараз відкрите
  // кого й яким роллом обрали та яку гонку вже записано: пам'ятаємо й після перезавантаження панелі, бо сервер гонку ще тримає
  let mem = { picked: {}, race: '' }; try { mem = { ...mem, ...JSON.parse(sessionStorage.getItem(MEM)) }; } catch (e) { /* без сховища */ }
  const save = () => { try { sessionStorage.setItem(MEM, JSON.stringify(mem)); } catch (e) { /* без сховища */ } };
  const post = (me, m) => { if (me.fr.contentWindow) me.fr.contentWindow.postMessage(m, location.origin); }, cardOn = () => $('winner-announce').classList.contains('visible');

  function startGp() {
    if (cur) { if (cardOn()) closeAnnounce(); return post(cur, { gp: 'again' }); }   // уже відкрито: подвійний СТАРТ нічого не змінить, рерол — ще одна гонка
    const ov = document.createElement('div'), fr = document.createElement('iframe'), me = cur = { ov, fr, side: KPDuo.only() }; ov.id = 'gp-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:var(--z-overlay,9990);background:#0d0f11';                    // під карткою переможця (--z-announce)
    fr.title = 'Гран-при'; fr.allow = 'autoplay; fullscreen; clipboard-write'; fr.style.cssText = 'width:100%;height:100%;border:0;display:block;color-scheme:dark'; fr.src = '/assets/gp/index.html?host=1';
    me.wd = setTimeout(() => { if (cur === me && !me.ready) { closeGpOverlay(); alert('Гран-при: страница гонки не загрузилась'); } }, 25000);
    me.poll = setInterval(() => { const n = KPDuo.pool().length; if (me.ready && n !== me.n) post(me, { gp: 'pool', n: me.n = n }); }, 1500);   // поки лобі відкрите, люди далі реєструються в чаті
    ov.appendChild(fr); document.body.appendChild(ov);
  }
  // обрати пілотів: з тих, хто на сторінці, або з усіх учасників розіграшу
  async function pick(me, q) {
    const all = q.from === 'all', skip = new Set(q.not || []), ban = n => typeof isBlacklisted === 'function' && isBlacklisted(n);
    const list = (all ? KPDuo.pool().map(nick => ({ nick, plat: me.side ? KPDuo.plat(me.side) : kpPlatform(nick) })) : q.names).filter(p => p.nick && !skip.has(low(p.nick)) && !ban(p.nick)), n = Math.min(Math.max(1, q.n | 0), list.length);
    if (!n) return post(me, { gp: 'pilots', id: q.id, err: skip.size ? 'Больше некого выбрать' : 'Некого выбрать: подходящих участников нет' });
    const r = await KPDuo.roll(() => rollPick(list, n, 'Гран-при' + KPDuo.suffix() + ': пилоты из ' + list.length + (all ? ' участников розыгрыша' : ' зрителей, зашедших по ссылке'))); if (cur !== me) return;   // закрили, поки чекали random.org
    if (!skip.size) mem.picked = {}; for (const p of r.v) mem.picked[low(p.nick)] = { nick: p.nick, plat: p.plat, source: r.source, proof: r.proof }; save();
    post(me, { gp: 'pilots', id: q.id, pilots: r.v, pool: list.length });
  }
  // одну гонку записуємо один раз; ролл — той, що дав цій людині місце
  function win(me, d) {
    if (d.race && d.race === mem.race) return; const p = mem.picked[low(d.nick)] || { nick: String(d.nick).slice(0, 60), plat: d.plat, source: 'link', proof: null }; mem.race = d.race; save(); phase = 'done';
    const roll = () => { lastRollSource = p.source; lastRollProof = p.proof; }; roll(); const show = addWinner(p.nick, { side: p.plat === 'youtube' ? 'yt' : 'main', later: true }); me.card = () => { roll(); show(); };
  }
  const card = me => { const f = me.card; me.card = null; if (f) f(); };
  function closeGpOverlay() {
    const me = cur; if (!me) return; cur = null; clearTimeout(me.wd); clearInterval(me.poll); card(me);
    post(me, { gp: 'bye' }); me.ov.style.visibility = 'hidden'; setTimeout(() => me.ov.remove(), 200);                 // дати сторінці сказати серверу, що гру закрито; разом з iframe зникає й гонка
    if (me.full && document.fullscreenElement) document.exitFullscreen().catch(() => {}); phase = 'idle';
  }
  // повний екран — уся панель, а не iframe: інакше картка переможця лишилася б під гонкою
  function full(me) { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else { me.full = true; document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } }

  window.addEventListener('message', e => {
    const me = cur, d = e.data; if (e.origin !== location.origin || !me || e.source !== me.fr.contentWindow || !d) return;
    switch (d.gp) {
      case 'ready': me.ready = true; clearTimeout(me.wd); me.fr.contentWindow.focus(); post(me, { gp: 'init', set: { ...set }, only: me.side, main: KPDuo.plat('main'), pool: me.n = KPDuo.pool().length }); break;
      case 'set': take(d.set); keep(); break;
      case 'pick': pick(me, d).catch(x => { console.warn('[gp]', x); post(me, { gp: 'pilots', id: d.id, err: 'Не получилось выбрать пилотов — попробуйте ещё раз' }); }); break;
      case 'live': phase = d.on ? 'racing' : 'idle'; break;   // у лобі панель живе як завжди: список учасників оновлюється
      case 'winner': win(me, d); break;
      case 'card': card(me); break;
      case 'full': full(me); break;
      case 'close': closeGpOverlay(); break;
      case 'error': console.warn('[gp]', d.text); break;
      default:
    }
  });
  // Esc, коли фокус лишився в панелі (після картки переможця): вирішує сторінка — спитати чи закрити
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && cur && !cardOn()) post(cur, { gp: 'esc' }); });

  window.startGp = startGp; window.closeGpOverlay = closeGpOverlay;
})();
