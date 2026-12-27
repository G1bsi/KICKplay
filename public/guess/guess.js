/* «Угадайка» — вікно гри в панелі. Стрімер загадує слово або число, перемагає перший у чаті, хто його написав. «Рисунок» — слово, яке малює ШІ.
   Усе рахує сервер (guess.js у корені): сюди приходять маска слова чи діапазон, підказки й спроби, а сама відповідь — лише в кінці.
   Стан: null — загадування, далі phase (prep, поки ШІ малює →) play → check (чекаємо YouTube) → done. */
(function () {
  const addTile = () => { if (typeof GAME_MODES === 'undefined' || GAME_MODES.find(m => m.id === 'guess')) return false; GAME_MODES.push({ id: 'guess', icon: '❓', label: 'Угадайка' }); return true; };
  // поки сховано на прохання власника (27.12.2026): плитка є лише з ?guess=1 в адресі; показати всім — прибрати SHOW
  const SHOW = /[?&]guess=1\b/.test(location.search); if (SHOW) addTile();
  window.kpGuessAllow = () => { if (SHOW && addTile() && window.kpBuildModeTiles) window.kpBuildModeTiles(); };

  const KEY = 'guess_cfg', MINE = 'guess_id', set = { kind: 'word', lo: 1, hi: 1000, ai: true };
  try { Object.assign(set, JSON.parse(localStorage.getItem(KEY))); } catch (e) { /* без сховища */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch (e) { /* без сховища */ } };
  const mine = v => { try { if (v !== undefined) sessionStorage.setItem(MINE, v); return sessionStorage.getItem(MINE) || ''; } catch (e) { return ''; } };   // гру почала саме ця вкладка — вона й записує переможця
  const el = (tag, cls, text, to) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; if (to) to.appendChild(e); return e; };
  const post = async (what, body) => { const r = await fetch('/api/guess/' + what, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); return r.json().catch(() => ({ err: 'Сервер не ответил' })); };
  const hue = s => { let h = 2166136261; for (const c of String(s).toLowerCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 360; };
  const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c;
  const sfx = (n, v, r) => { if (window.KPS) KPS.play(n, v, r); };

  let ov = null, U = {}, g = null, drawn = '', ai = false, art = false, busy = false, clock = 0, lanes = [], fail = '', told = '', wonAt = 0;

  function open() {
    if (ov) return; ov = el('div'); ov.id = 'guess-overlay';
    const top = el('div', 'gs-top', null, ov); el('b', 'gs-name', 'Угадайка', top); U.stat = el('span', 'gs-stat', '', top);
    const x = el('button', 'gs-x', null, top); x.type = 'button'; x.title = 'Закрыть'; x.setAttribute('aria-label', 'Закрыть'); x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; x.onclick = ask;
    U.main = el('div', 'gs-main', null, ov); document.body.appendChild(ov); clock = setInterval(tick, 500);
    if (window.KPS) ['ch-flip', 'pl-pick', 'dnd-drumroll', 'dnd-nodeal'].forEach(n => KPS.load && KPS.load(n));
  }
  function closeGuessOverlay() { if (!ov) return; clearInterval(clock); cancelAnimationFrame(pen.raf); ov.remove(); ov = null; U = {}; drawn = ''; g = null; phase = 'idle'; post('close').catch(() => {}); }
  function ask() { if (g && g.phase !== 'done' && !confirm('Закрыть игру? Победителя не будет.')) return; closeGuessOverlay(); }

  async function startGuess() {
    if (ov) { if (g && g.phase !== 'done') return; g = null; drawn = ''; return draw(); }
    open(); draw();
    try { const j = await (await fetch('/api/guess/state')).json(); ai = !!j.ai; art = !!j.draw; if (!ov) return; if (j.g && j.g.phase !== 'done') { mine(j.g.id); take(j.g, []); } else { drawn = ''; draw(); } } catch (e) { /* лишаємось на загадуванні */ }
  }

  // ── загадування ──
  function vSetup() {
    if (set.kind === 'pic' && !art) set.kind = 'word';
    const f = el('form', 'gs-set', null, U.main); f.autocomplete = 'off'; el('h1', '', 'Загадай, пусть чат угадывает', f);
    const seg = el('div', 'gs-seg', null, f); for (const [k, t] of [['word', 'Слово'], ['num', 'Число'], ...(art ? [['pic', 'Рисунок']] : [])]) { const b = el('button', set.kind === k ? 'on' : '', t, seg); b.type = 'button'; b.onclick = () => { if (set.kind === k) return; set.kind = k; keep(); drawn = ''; draw(); }; }
    const num = set.kind === 'num', pic = set.kind === 'pic'; let lo, hi, hint;
    if (num) { const r = el('div', 'gs-row', null, f); lo = field(r, 'От', set.lo); hi = field(r, 'До', set.hi); }
    const ans = field(f, num ? 'Загаданное число' : pic ? 'Что нарисовать' : 'Загаданное слово', '', true); ans.placeholder = num ? 'Например, 427' : 'Например, жираф'; ans.maxLength = num ? 12 : 32;
    el('p', 'gs-tip', pic ? 'На стриме видно только точки. ИИ нарисует это слово, а чат угадает' : 'На стриме видно только точки', f);
    if (!num && !pic) {
      hint = field(f, 'Своя подсказка', ''); hint.placeholder = 'Необязательно, её увидят сразу'; hint.maxLength = 120;
      if (ai) { const l = el('label', 'gs-ai', null, f), c = el('input', '', null, l); c.type = 'checkbox'; c.checked = set.ai; c.onchange = () => { set.ai = c.checked; keep(); }; el('i', '', null, l); el('span', '', 'ИИ напишет ещё 5 подсказок', l); }
    }
    const err = el('p', 'gs-err', fail, f); fail = ''; err.setAttribute('role', 'alert'); const go = el('button', 'btn-gold gs-go', 'Начать', f); go.type = 'submit';
    f.onsubmit = async e => {
      e.preventDefault(); if (busy) return; busy = true; go.disabled = true; err.textContent = '';
      if (num) { set.lo = lo.value.trim(); set.hi = hi.value.trim(); keep(); }
      const r = await post('start', { kind: set.kind, answer: ans.value, lo: num ? lo.value : 0, hi: num ? hi.value : 0, hint: hint ? hint.value : '', ai: ai && set.ai, only: window.KPDuo ? KPDuo.only() : null }).catch(() => ({ err: 'Нет связи с сервером' }));
      busy = false; if (!ov) return; if (!r.ok) { go.disabled = false; err.textContent = r.err || 'Не получилось начать'; ans.focus(); return; }
      mine(r.g.id); told = ''; take(r.g, []);
    };
    ans.focus();
  }
  function field(to, name, val, secret) { const l = el('label', 'gs-f', null, to); el('span', '', name, l); const i = el('input', secret ? 'gs-secret' : '', null, l); i.type = 'text'; i.value = val; i.autocomplete = 'off'; i.spellcheck = false; i.setAttribute('autocapitalize', 'off'); if (secret) i.name = 'g' + Math.random().toString(36).slice(2); return i; }

  // ── гра ──
  function vPlay() {
    const m = U.main; m.classList.add('k-' + g.kind); U.head = el('p', 'gs-head', '', m);
    if (g.kind === 'pic') { const p = el('div', 'gs-paper', null, m); U.svg = document.createElementNS(NS, 'svg'); U.svg.setAttribute('viewBox', '0 0 120 90'); U.svg.setAttribute('role', 'img'); U.svg.setAttribute('aria-label', 'Рисунок'); p.appendChild(U.svg); U.pen = el('i', 'gs-pen', null, p); U.pen.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M2 38l3-11L29 3a5 5 0 0 1 8 8L13 35z" fill="#ffc93d"/><path d="M2 38l3-11 8 8z" fill="#23202e"/></svg>'; U.pen.hidden = true; } U.goal = el('div', g.kind === 'num' ? 'gs-num' : 'gs-word', null, m);
    if (g.kind === 'num') { U.big = el('div', 'gs-range', null, U.goal); U.line = el('div', 'gs-line', null, U.goal); U.zone = el('i', 'gs-zone', null, U.line); U.l0 = el('span', 'gs-l0', '', U.line); U.l1 = el('span', 'gs-l1', '', U.line); }
    else {
      // слова не рвемо між рядками: кожне — окрема група плиток
      let w = el('div', 'gs-w', null, U.goal); U.tiles = g.mask.map(c => { if (c && !/[\p{L}\p{N}]/u.test(c)) { if (c === ' ') w = el('div', 'gs-w', null, U.goal); else el('span', 'gs-sep', c, w); return null; } const t = el('span', 'gs-t', null, w); t._c = ''; el('b', '', '', t); return t; });
      U.goal.style.setProperty('--n', Math.max(...g.mask.map(c => c || '•').join('').split(' ').map(s => s.length)));
    }
    U.hints = el('div', 'gs-hints', null, m); U.sky = el('div', 'gs-sky', null, m); U.sky.setAttribute('aria-hidden', 'true'); U.win = el('div', 'gs-win', null, m); U.win.hidden = true; U.btn = el('div', 'gs-btns', null, m);
    U.bText = btn('', 'btn-gold', () => hint('text')); U.bOpen = btn(g.kind === 'num' ? 'Сузить диапазон' : 'Открыть букву', 'btn-dark', () => hint('open'));
    U.bStop = btn('Показать ответ', 'btn-dark', () => { if (confirm('Показать ответ и закончить без победителя?')) post('stop'); });
    U.bAgain = btn('Загадать ещё', 'btn-gold', () => { if (typeof closeAnnounce === 'function') closeAnnounce(); startGuess(); }); U.bClose = btn('Закрыть', 'btn-dark', closeGuessOverlay);
  }
  const btn = (t, c, f) => { const b = el('button', c, t, U.btn); b.type = 'button'; b.onclick = f; return b; };
  async function hint(what) { if (busy) return; busy = true; try { await post('hint', { what }); } catch (e) { /* стан прийде сам */ } busy = false; }

  function draw() {
    if (!ov) return; const key = g ? g.id : 'set' + set.kind + ai;
    if (key !== drawn) { drawn = key; U.main.textContent = ''; U.main.className = 'gs-main'; U.stat.textContent = ''; wonAt = 0; if (g) vPlay(); else { phase = 'idle'; return vSetup(); } }
    if (!g) return; const done = g.phase === 'done', play = g.phase === 'play'; ov.dataset.st = g.phase; phase = done ? 'done' : 'racing';
    U.head.textContent = done ? (g.winner ? '' : 'Никто не угадал') : g.phase === 'check' ? (g.wait > 1500 ? 'Есть верный ответ! Проверяем, не был ли YouTube быстрее' : 'Есть верный ответ!') : g.phase === 'prep' ? 'ИИ придумывает рисунок…' : g.kind === 'pic' ? 'Что это? Напиши слово в чат' : g.kind === 'num' ? 'Напиши число в чат' : 'Напиши слово в чат';
    U.stat.textContent = g.n ? g.n.toLocaleString('ru-RU') + ' ' + plural(g.n, 'попытка', 'попытки', 'попыток') + ', ' + g.people.toLocaleString('ru-RU') + ' ' + plural(g.people, 'зритель', 'зрителя', 'зрителей') : 'Одна попытка раз в 3 секунды';
    if (g.kind === 'num') {
      const w = g.hi - g.lo || 1; U.big.textContent = done ? g.answer : g.a.toLocaleString('ru-RU') + ' – ' + g.b.toLocaleString('ru-RU'); U.big.classList.toggle('hit', done);
      U.zone.style.left = (g.a - g.lo) / w * 100 + '%'; U.zone.style.right = (g.hi - g.b) / w * 100 + '%'; U.l0.textContent = g.lo.toLocaleString('ru-RU'); U.l1.textContent = g.hi.toLocaleString('ru-RU');
      if (done && !U.pin) { U.pin = el('i', 'gs-pin', null, U.line); U.pin.style.left = (g.answer - g.lo) / w * 100 + '%'; } if (!done) U.pin = null;
    } else { let k = 0; U.tiles.forEach((t, i) => { const c = g.mask[i]; if (!t || !c || t._c === c) return; t._c = c; t.style.setProperty('--d', k++ * 70 + 'ms'); t.firstChild.textContent = c; t.classList.add('on'); }); if (k) sfx('ch-flip', 0.5); }
    while (U.hints.children.length < g.hints.length) { el('p', '', g.hints[U.hints.children.length], U.hints); sfx('pl-pick', 0.4); }
    U.bText.hidden = !play || g.kind !== 'word' || g.ai === 'off'; U.bText.disabled = !g.more; U.bText.textContent = g.ai === 'wait' ? 'ИИ пишет подсказки…' : g.more ? 'Подсказка (ещё ' + g.more + ')' : g.ai === 'fail' ? 'ИИ не ответил' : 'Подсказок больше нет';
    U.bOpen.hidden = !play; U.bOpen.disabled = !g.can; U.bStop.hidden = !play; U.bAgain.hidden = U.bClose.hidden = !done;
    if (done) finish();
  }
  // кінець: переможець великими літерами, запис одразу, а картка — коли відповідь уже побачили
  function finish() {
    if (wonAt) return; wonAt = Date.now(); U.sky.classList.add('off'); if (!g.winner) return sfx('dnd-nodeal', 0.5);
    const w = g.winner, id = g.id; U.win.hidden = false; const a = el('div', 'gs-ava', null, U.win); a.style.setProperty('--h', hue(w.nick)); el('span', '', (w.nick.match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase(), a);
    const i = new Image(); i.alt = ''; i.onload = () => a.appendChild(i); i.src = '/api/avatar/' + encodeURIComponent(w.nick) + '?p=' + w.plat; const t = el('div', '', null, U.win); el('b', '', w.nick, t); el('span', '', 'первым написал ответ через ' + (g.sec < 60 ? g.sec + ' с' : Math.floor(g.sec / 60) + ' мин ' + g.sec % 60 + ' с'), t);
    if (told === id || mine() !== id) return; told = id; mine('');
    const roll = () => { lastRollSource = 'chat'; lastRollProof = null; }; roll(); const show = addWinner(w.nick, { side: w.plat === 'youtube' ? 'yt' : 'main', later: true });
    setTimeout(() => { roll(); if (show) show(); }, 3200);   // і якщо вікно вже закрили — таймер відповіді має піти
  }
  function tick() { if (g && g.phase === 'check' && g.wait > 0) g.wait = Math.max(0, g.wait - 500); }

  // спроби летять знизу вгору; на прямій чисел лишається слід
  function fly(f, i) {
    // доріжки: наступна картка йде туди, де попередня вже від'їхала; вільних нема — лишається тільки в лічильнику
    const pic = g.kind === 'pic', W = ov.clientWidth, n = Math.max(2, Math.floor(W / (g.kind === 'word' ? 215 : 172))), t = performance.now(), gap = 74 / (ov.clientHeight * (pic ? 0.9 / 7500 : 0.62 / 5200)), edge = pic ? (W - U.svg.clientWidth) / 2 : W, side = [...Array(n).keys()].filter(k => !pic || Math.min(k + 1, n - k) * W / n <= edge + 24);
    const free = side.filter(k => !(lanes[k] > t)); if (g.kind === 'num') dot(f); if (!free.length) return;
    const lane = free[Math.random() * free.length | 0]; lanes[lane] = t + gap + i * 45; const c = el('div', 'gs-c', null, U.sky);
    c.style.cssText = '--h:' + hue(f.nick) + ';left:' + (lane + 0.5) / n * 100 + '%;animation-delay:' + i * 45 + 'ms'; el('b', '', f.text, c); el('span', '', f.nick, c); c.onanimationend = () => c.remove();
  }
  function dot(f) {
    { const d = el('i', 'gs-dot', null, U.line); d.style.left = (f.text - g.lo) / (g.hi - g.lo || 1) * 100 + '%'; const all = U.line.querySelectorAll('.gs-dot'); if (all.length > 160) all[0].remove(); }
  }
  // ── малюнок: сервер шле лінії по одній, тут вони ведуться олівцем ──
  const NS = 'http://www.w3.org/2000/svg', pen = { q: [], cur: null, raf: 0 };
  function lines(list, now) {
    if (!U.svg) return; for (const s of list) {
      const p = document.createElementNS(NS, 'path'); for (const [k, v] of [['d', s.d], ['stroke', s.c], ['stroke-width', s.w], ['fill', s.f || 'none'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) p.setAttribute(k, v);
      U.svg.appendChild(p); if (now) continue; const len = p.getTotalLength() || 1; p.style.cssText = 'visibility:hidden;fill-opacity:0;stroke-dasharray:' + len + ' ' + (len + 5) + ';stroke-dashoffset:' + len; pen.q.push({ p, len });
    }
    if (!pen.raf) pen.raf = requestAnimationFrame(trace);
  }
  function trace(t) {
    pen.raf = 0; if (!ov || !U.svg) { pen.q = []; pen.cur = null; return; }
    if (!pen.cur) { pen.cur = pen.q.shift(); if (!pen.cur) { U.pen.hidden = true; return; } pen.cur.t0 = t; pen.cur.p.style.visibility = ''; }
    const c = pen.cur, ms = Math.max(60, (g ? g.step : 800) * 0.82 / (1 + pen.q.length * 1.5)), k = Math.min(1, (t - c.t0) / ms); c.p.style.strokeDashoffset = c.len * (1 - k);
    const a = c.p.getPointAtLength(c.len * k), b = U.svg.getBoundingClientRect(); U.pen.hidden = false; U.pen.style.transform = 'translate(' + a.x / 120 * b.width + 'px,' + a.y / 90 * b.height + 'px)';
    if (k === 1) { c.p.style.cssText = 'transition:fill-opacity .25s'; pen.cur = null; }
    pen.raf = requestAnimationFrame(trace);
  }
  function take(s, feed) { const other = !g || g.id !== s.id; g = s; if (other) { pen.q = []; pen.cur = null; lanes = []; } draw(); if (s.pic) lines(s.pic, true); if (g && g.phase === 'play' && U.sky && !document.hidden) feed.forEach(fly); }

  window.guessEvent = e => { if (ov && g && e.fail === g.id) { fail = e.err; g = null; drawn = ''; return draw(); } if (!ov || !e.g || !g || e.g.id !== g.id) return; if (g.phase !== 'check' && e.g.phase === 'check') sfx('dnd-drumroll', 0.35); take(e.g, e.feed || []); if (e.pic) lines(e.pic); };
  // панель оновили посеред гри — повертаємось у неї
  addEventListener('load', () => setTimeout(async () => {
    const id = mine(); if (!id || ov) return;
    try { const j = await (await fetch('/api/guess/state')).json(); if (!j.g || j.g.id !== id || ov) return; window.kpGuessAllow(); setGameMode('guess'); ai = !!j.ai; art = !!j.draw; open(); take(j.g, []); } catch (e) { /* почнуть заново */ }
  }, 600));
  addEventListener('keydown', e => { if (e.key === 'Escape' && ov && !document.getElementById('winner-announce').classList.contains('visible')) ask(); });
  window.guessBusy = () => !!ov && !!g && g.phase !== 'done';
  window.startGuess = startGuess; window.closeGuessOverlay = closeGuessOverlay;
})();
