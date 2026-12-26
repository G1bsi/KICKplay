/* ══════════════════════════════════════════════════════════════
   dnd2/dnd2.js — «Нищий кейс» у новому вигляді. Правила, тексти, темп і звуки — ті самі, що в public/dnd.js (genValues, calcOffer, хід гри
   перенесені без змін): 10 кейсів, банкір після 4-го й 7-го, фінал на двох. Гравець — ролл random.org серед допущених, суми тасує crypto.
   Вигляд: stage.js (3D) або flat.js (без відеокарти). Підключає host.js. Дошка, картки, кнопки — DOM (dnd2.css).
   ══════════════════════════════════════════════════════════════ */
const RINGS = 2, RING_MS = 1100, N = 10, CUR = ' ₽', LS_KEY = 'dnd_settings', BANK_AT = [4, 7], LAST = N - 2, BANK_K = [[0, 0.22], [4, 0.38], [7, 0.7], [8, 0.92]];
const DIR = new URL('.', import.meta.url).pathname, V = new URL(import.meta.url).searchParams.get('v') || '1', files = window.__dnd2files || new Map();
const get = n => { let p = files.get(n); if (!p) { p = fetch(DIR + n + "?v=" + V); files.set(n, p); p.catch(() => files.delete(n)); } return p.then(r => { if (!r.ok) throw new Error(n + ' ' + r.status); return r.clone(); }); };
let D = null, S = null, token = 0, stageP = null;      // D — сцена (3D чи плоска), S — стан партії

const $ = id => document.getElementById(id);
const rnd = () => (typeof secureRandomInt === 'function' ? secureRandomInt(1e9) / 1e9 : Math.random());
const wait = ms => new Promise(r => setTimeout(r, ms));
const fmt = v => Math.round(v).toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
const money = v => fmt(v) + CUR;
const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'));
function shuffled(a) { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
const caseWord = n => n === 1 ? 'кейс' : n <= 4 ? 'кейса' : 'кейсов';
const setPhase = v => { try { phase = v; } catch (e) { /* сторінка без app.js */ } };

// ── суми ──
function loadCfg() { let c = { min: 2000, max: 50000 }; try { Object.assign(c, JSON.parse(localStorage.getItem(LS_KEY)) || {}); } catch (e) { /* приватний режим */ } return c; }
function saveCfg(c) { try { localStorage.setItem(LS_KEY, JSON.stringify(c)); } catch (e) { /* — */ } }
function readCfg() {
  const num = id => parseInt(String(($(id) || {}).value || '').replace(/[^\d]/g, ''), 10), c = loadCfg(); let lo = num('dnd-min'), hi = num('dnd-max');
  if (!(lo >= 1)) lo = c.min; if (!(hi >= 1)) hi = c.max; if (hi < lo) [lo, hi] = [hi, lo]; if (hi - lo < 15) hi = lo + 15;
  c.min = lo; c.max = hi; if ($('dnd-min')) $('dnd-min').value = lo; if ($('dnd-max')) $('dnd-max').value = hi; saveCfg(c); return c;
}
function niceStep(x) { if (x <= 1) return 1; const p = Math.pow(10, Math.floor(Math.log10(x))); for (const m of [5, 2, 1]) if (m * p <= x) return m * p; return p; }
export function genValues(c) {
  const step = niceStep((c.max - c.min) / 60), r = v => Math.round(v / step) * step, mid = r(c.min + (c.max - c.min) * 0.5), all0 = [], h = N / 2;
  for (let i = 0; i < h; i++) all0.push(r(c.min + (mid - c.min) * Math.pow(i / (h - 1), 0.7)));
  for (let i = 0; i < h; i++) all0.push(r(mid + (c.max - mid) * Math.pow(i / (h - 1), 1.3)));
  let all = [...new Set(all0.map(v => Math.max(step, v)))].sort((a, b) => a - b), guard = 0;
  while (all.length < N && guard++ < 40) { let bg = 0, bi = 0; for (let i = 0; i < all.length - 1; i++) { const g = all[i + 1] - all[i]; if (g > bg) { bg = g; bi = i; } } const nv = r((all[bi] + all[bi + 1]) / 2); if (all.includes(nv)) break; all.splice(bi + 1, 0, nv); }
  while (all.length < N) all.push(all[all.length - 1] + step);
  return all.slice(0, N);
}
function roundOffer(x) { const st = x < 100 ? 1 : x < 1000 ? 10 : x < 100000 ? 100 : 1000; return Math.max(st, Math.round(x / st) * st); }

// ── звук: ті самі файли public/sfx/dnd-*.mp3 і тема банкіра петлею ──
const SFX = {}, VOL = { tick: 0.25, open: 0.8, good: 0.7, bad: 0.75, whoosh: 0.6, ring: 0.85, offer: 0.75, nodeal: 0.75, deal: 0.8, drumroll: 0.6, win: 0.85 }, SFXV = { open: '20261126' };
function sfxLoad() { if (SFX.tick) return; for (const n of Object.keys(VOL)) { const a = new Audio('/assets/sfx/dnd-' + n + '.mp3?v=' + (SFXV[n] || '20261125')); a.preload = 'auto'; SFX[n] = a; } }
const VOLS = (() => { const v = { a: 0.8 }; try { const o = JSON.parse(localStorage.getItem('dnd_volume')) || {}; if (o.a >= 0) v.a = o.a; } catch (e) { /* — */ } return v; })();
const saveVols = () => { try { localStorage.setItem('dnd_volume', JSON.stringify({ a: VOLS.a })); } catch (e) { /* — */ } };
function sfx(n, vol) { const a = SFX[n]; if (!a || VOLS.a <= 0.001) return null; const c = a.cloneNode(); c.volume = Math.min(1, (vol == null ? 1 : vol) * VOL[n] * VOLS.a); c.play().catch(() => {}); return c; }
const sndStop = c => { if (c) { try { c.pause(); } catch (e) { /* — */ } } };
const TH = { ctx: null, buf: null, src: null, gain: null, p: null }, MUS = { bed: 0.22, bank: 0.5, hush: 0.06 };
function themeLoad() {
  if (TH.p) return TH.p;
  TH.p = (async () => { TH.ctx = TH.ctx || new (window.AudioContext || window.webkitAudioContext)(); const ab = await (await fetch('/assets/sfx/dnd-banker-theme.ogg?v=20261125')).arrayBuffer(); TH.buf = await new Promise((ok, no) => TH.ctx.decodeAudioData(ab, ok, no)); })().catch(e => { console.warn('[dnd2] тема банкіра не завантажилась', e); TH.p = null; });
  return TH.p;
}
async function themePlay(vol) {
  await themeLoad(); if (!TH.buf) return; const ov = $('dnd-overlay'); if (!ov || !ov.classList.contains('visible')) return;   // гру закрили, поки трек вантажився
  if (TH.src) return themeVol(vol == null ? MUS.bed : vol);
  TH.level = vol == null ? MUS.bed : vol; const c = TH.ctx; if (c.state === 'suspended') try { await c.resume(); } catch (e) { /* — */ }
  if (TH.src || !ov.classList.contains('visible')) return;
  const g = c.createGain(), src = c.createBufferSource(); src.buffer = TH.buf; src.loop = true; src.connect(g); g.connect(c.destination);
  g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(Math.max(0.0001, TH.level * VOLS.a), c.currentTime + 1.5); src.start(); TH.src = src; TH.gain = g;
}
function themeVol(v, t) { TH.level = v; if (!TH.src || !TH.gain) return; const c = TH.ctx, g = TH.gain.gain; try { g.cancelScheduledValues(c.currentTime); g.setValueAtTime(Math.max(0.0001, g.value), c.currentTime); g.exponentialRampToValueAtTime(Math.max(0.0001, v * VOLS.a), c.currentTime + (t == null ? 0.8 : t)); } catch (e) { /* — */ } }
function themeStop(fade) { if (!TH.src) return; const c = TH.ctx, g = TH.gain, src = TH.src, f = fade == null ? 1.2 : fade; TH.src = null; TH.gain = null; try { g.gain.cancelScheduledValues(c.currentTime); g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), c.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + f); src.stop(c.currentTime + f + 0.05); } catch (e) { /* — */ } }

// ── розмітка ──
const svg = d => '<svg class="kp-ico" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>', ICO = {
  phone: svg('<path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'), ok: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), no: svg('<path d="M6 6l12 12M18 6L6 18"/>'), keep: svg('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2"/>'),
  swap: svg('<path d="M4 8h13l-3-3M20 16H7l3 3"/>'), again: svg('<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/>'), user: svg('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>') };
const btn = (cls, id, ico, t, on) => '<button type="button" class="d2-btn ' + cls + '"' + (id ? ' id="' + id + '"' : '') + (on ? ' onclick="' + on + '"' : '') + '>' + (ico || '') + '<span>' + t + '</span></button>';
function ensureDom() {
  if ($('dnd-overlay')) return; const c = loadCfg(), ov = document.createElement('div'); ov.id = 'dnd-overlay'; ov.className = 'd2';
  ov.innerHTML = '<div class="d2-stage" id="dnd-stage"></div>' +
    '<div class="d2-board d2-l" id="dnd-board-l"></div><div class="d2-board d2-r" id="dnd-board-r"></div>' +
    '<div class="d2-top"><div class="d2-who" id="dnd-who"><div class="d2-av" id="dnd-av"><span></span><img alt=""></div><div class="d2-who-b"><div class="d2-who-k">Играет</div><div class="d2-who-n" id="dnd-who-n">…</div><div class="kp-winfo kp-winfo-sm" id="dnd-winfo"></div></div></div>' +
      '<div class="d2-offers" id="dnd-offers"></div><div class="d2-chat" id="dnd-chat"></div></div>' +
    '<div class="d2-panel" id="dnd-panel"><div class="d2-panel-t">Суммы в кейсах</div><div class="d2-panel-s">' + N + ' кейсов от мин. до макс.</div><div class="d2-range"><label><span>от</span><input id="dnd-min" type="text" inputmode="numeric" value="' + c.min + '"></label><label><span>до</span><input id="dnd-max" type="text" inputmode="numeric" value="' + c.max + '"></label></div></div>' +
    '<div class="d2-foot"><div class="d2-say" id="dnd-say"><div class="d2-say-t" id="dnd-say-t"></div><div class="d2-say-s" id="dnd-say-s"></div></div><div class="d2-ctrl" id="dnd-ctrl"></div></div>' +
    '<div class="d2-offer" id="dnd-offer"></div><div class="d2-result" id="dnd-result"></div>' +
    '<div class="d2-vol" id="dnd-vol"><button id="dnd-vol-b" type="button" title="Звук"></button><div class="d2-vol-p"><input type="range" id="dnd-vol-a" min="0" max="100" aria-label="Громкость"><b id="dnd-vol-al"></b></div></div>';
  document.body.appendChild(ov);
  const SPK = on => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/>' + (on ? '<path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>' : '<path d="M17 9l5 6M22 9l-5 6"/>') + '</svg>';
  const volUi = () => { const v = Math.round(VOLS.a * 100); $('dnd-vol-a').value = v; $('dnd-vol-al').textContent = v + '%'; $('dnd-vol-a').style.setProperty('--p', v + '%'); $('dnd-vol-b').innerHTML = SPK(VOLS.a > 0); };
  volUi(); $('dnd-vol-b').onclick = () => $('dnd-vol').classList.toggle('open');
  $('dnd-vol-a').addEventListener('input', e => { VOLS.a = e.target.value / 100; saveVols(); volUi(); if (TH.src) themeVol(TH.level, 0.15); }); $('dnd-vol-a').addEventListener('change', () => sfx('tick', 3));
  const onCfg = () => { readCfg(); if (S && S.state === 'choose' && !S.busy) { S.values = genValues(readCfg()); dealValues(); renderBoard(true); } }; for (const id of ['dnd-min', 'dnd-max']) $(id).addEventListener('change', onCfg);
  const at = ev => { const q = $('dnd-stage').getBoundingClientRect(); return D ? D.pick(ev.clientX - q.left, ev.clientY - q.top) : 0; }, st = $('dnd-stage');
  st.addEventListener('pointerdown', ev => { if (!S) return; const n = at(ev); if (n) onCase(n); });
  st.addEventListener('pointermove', ev => { const n = S ? at(ev) : 0, h = n && clickable(n) ? n : 0; if (D) D.hover(h); st.style.cursor = h ? 'pointer' : 'default'; }); st.addEventListener('pointerleave', () => { if (D) D.hover(0); });
  window.addEventListener('resize', () => { if (ov.classList.contains('visible')) resize(); });
}
function resize() { if (!D) return; const L = D.resize(), ov = $('dnd-overlay'); ov.classList.toggle('d2-low', !!L.low); ov.style.setProperty('--sb', L.bottom + 'px'); }
function setCtrl(html) { const c = $('dnd-ctrl'); c.innerHTML = html; c.classList.toggle('on', !!html); }
function say(t, s) { if (t) { $('dnd-say-t').textContent = t; $('dnd-say-s').innerHTML = s || ''; } $('dnd-say').classList.toggle('show', !!t); }

// ── табло ──
function renderBoard(pop) {
  const sorted = S.values.slice().sort((a, b) => a - b), gone = new Set(); for (let n = 1; n <= N; n++) if (S.cases[n].open) gone.add(S.cases[n].v);
  const remain = sorted.filter(v => !gone.has(v)).length, len = money(sorted[N - 1]).length; $('dnd-overlay').style.setProperty('--fit', Math.min(1, 8.6 / len).toFixed(3));
  for (const [id, part] of [['dnd-board-l', sorted.slice(0, N / 2)], ['dnd-board-r', sorted.slice(N / 2)]]) {
    const box = $(id); if (box.children.length !== part.length) box.innerHTML = part.map((_, i) => '<div class="d2-tag" style="--r:' + [-1.4, .9, -.6, 1.3, -.9][i] + 'deg"><span></span><svg viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M6 24C40 12 70 30 104 17S168 26 195 13L150 27C110 31 70 22 22 31"/></svg></div>').join('');
    part.forEach((v, i) => { const el = box.children[i]; el.querySelector('span').textContent = money(v); el.dataset.v = v; el.classList.toggle('gone', gone.has(v)); el.classList.toggle('last', !gone.has(v) && remain <= 2); el.classList.remove('hit'); if (pop) { el.classList.remove('pop'); void el.offsetWidth; el.style.animationDelay = (i * 40 + (id === 'dnd-board-r' ? 160 : 0)) + 'ms'; el.classList.add('pop'); } });
  }
}
function crossOut(v) {
  for (const id of ['dnd-board-l', 'dnd-board-r']) for (const el of $(id).children) if (+el.dataset.v === v && !el.classList.contains('gone')) { el.classList.remove('pop'); el.classList.add('gone', 'hit'); setTimeout(() => el.classList.remove('hit'), 900); break; }
  const left = document.querySelectorAll('#dnd-overlay .d2-tag:not(.gone)'); if (left.length <= 2) left.forEach(e => { e.classList.remove('pop'); e.classList.add('last'); });
}
function renderOffers() { const list = S.offers.filter(x => !x.open); $('dnd-offers').innerHTML = list.length ? '<span>Банкир:</span>' + list.map(x => '<b class="' + (x.taken ? 'taken' : '') + '">' + fmt(x.v) + '</b>').join('') : ''; }   // поточна пропозиція — лише на картці

// ── сцена: 3D, а як не вийшло — плоска з тих самих картинок ──
let flatOnly = typeof WebGL2RenderingContext === 'undefined' || /[?&]dnd2flat=1/.test(location.search);
function ensureStage() {
  if (!stageP) stageP = (async () => {
    ensureDom(); const host = $('dnd-stage'); let d = null;
    if (!flatOnly) try { const m = await import('./stage.js?v=' + V); d = await m.create(host, get); await d.warm(); d.cv.addEventListener('webglcontextlost', e => { e.preventDefault(); lostGpu(); }); } catch (e) { console.warn('[dnd2] 3D не вийшло — вмикаємо плоский вигляд', e); if (d) d.dispose(); d = null; host.textContent = ''; flatOnly = true; }
    if (!d) d = await (await import('./flat.js?v=' + V)).create(host, get);
    D = d; D.can(n => clickable(n)); return d;
  })().catch(e => { stageP = null; throw e; });
  return stageP;
}
// відеокарту забрали посеред партії: та сама партія триває на плоскій сцені з тими самими відкритими кейсами
async function lostGpu() {
  if (!D || D.kind !== '3d') return; const old = D; old.S.lost = true; flatOnly = true; console.warn('[dnd2] відеокарта пропала — плоский вигляд'); const vis = $('dnd-overlay').classList.contains('visible'); old.stop();
  try { const d = await (await import('./flat.js?v=' + V)).create($('dnd-stage'), get); D = d; stageP = Promise.resolve(d); d.can(n => clickable(n)); old.dispose(); if (vis) { resize(); if (S) d.restore(Object.assign({}, S, { sum: k => [money(S.cases[k].v), rankOf(k) >= 0.5] })); if (S && S.lines) d.screen(...S.lines); d.start(); } } catch (e) { console.warn('[dnd2]', e); }
}
async function prepScene() { try { sfxLoad(); themeLoad(); await ensureStage(); D.reset(); return true; } catch (e) { console.warn('[dnd2] сцена не завантажилась', e); return false; } }
export function preload() { sfxLoad(); const ua = navigator.userActivation; if (!ua || ua.hasBeenActive) themeLoad(); return ensureStage(); }
const screen = (lines, accent) => { if (S) S.lines = [lines, accent]; if (D) D.screen(lines, accent); };

// ── хто грає ──
async function pickPlayer(pool) {
  const drawPool = typeof blEligible === 'function' && blEligible(pool).length ? blEligible(pool) : pool, pick = async () => (await rollPick(drawPool, 1, 'Нищий кейс: кто играет (из ' + drawPool.length + ')'))[0];
  return typeof window.rouletteSpin === 'function' ? window.rouletteSpin({ pool, pick, slow: true }) : pick();
}
async function afterSpin(player, sceneP, my) {
  const hint = $('roulette-overlay-hint'); if (hint) hint.innerHTML = '🎉 Играет: <b>' + esc(player) + '</b>';
  const t0 = performance.now(), ready = await Promise.race([sceneP, wait(30).then(() => 'wait')]); let ok = ready;
  if (ready === 'wait') { if (hint) hint.innerHTML += ' · загружаем студию…'; ok = await sceneP; }
  await wait(Math.max(0, 2000 - (performance.now() - t0))); if (my !== token) return false;
  if (typeof hideRouletteOverlay === 'function') hideRouletteOverlay(); return ok;
}
function setPlayer(player) { S.player = player; $('dnd-who-n').textContent = player; $('dnd-who-n').title = player; $('dnd-who-n').style.setProperty('--nf', Math.max(.74, Math.min(1, 15 / player.length)).toFixed(2)); if (window.kpWinnerInfo) kpWinnerInfo($('dnd-winfo'), player); if (window.WC) WC.avatar($('dnd-av'), player); }
const norm = n => String(n || '').trim().replace(/^@+/, '').toLowerCase(), CHATTERS = [];
function poolNow() { const drawn = new Set(winnersHistory.map(w => norm(w.name))); return KPDuo.pool().filter(p => !drawn.has(norm(p))); }
function ensureChooser() {
  if ($('dnd-start')) return; const m = document.createElement('div'); m.id = 'dnd-start'; m.className = 'd2-start';
  m.innerHTML = '<div class="d2-start-card" role="dialog" aria-label="Кто играет"><button class="d2-x" id="dnd-start-x" type="button" aria-label="Закрыть">' + ICO.no + '</button><div class="d2-start-t">Кто играет в «Нищий кейс»?</div>' +
    '<div class="d2-start-row"><input id="dnd-start-nick" type="text" list="dnd-start-list" autocomplete="off" spellcheck="false" placeholder="Ник игрока">' + btn('d2-yes', 'dnd-start-go', ICO.ok, 'Играть') + '</div><datalist id="dnd-start-list"></datalist><div class="d2-start-or"><span>или</span></div>' +
    '<button class="d2-btn d2-plain d2-roll" id="dnd-start-roll" type="button">' + ICO.again + '<span id="dnd-start-roll-t"></span></button></div>';
  document.body.appendChild(m);
  const go = () => { const nick = String($('dnd-start-nick').value || '').trim().replace(/^@+/, ''); if (!nick) { $('dnd-start-nick').focus(); $('dnd-start-nick').classList.add('err'); setTimeout(() => $('dnd-start-nick').classList.remove('err'), 500); return; } closeChooser(); m._pick({ player: nick }); };
  $('dnd-start-go').onclick = go; $('dnd-start-nick').addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') { closeChooser(); m._pick(null); } });
  $('dnd-start-roll').onclick = () => { if ($('dnd-start-roll').disabled) return; closeChooser(); m._pick({ roll: true }); }; $('dnd-start-x').onclick = () => { closeChooser(); m._pick(null); };
}
function closeChooser() { const m = $('dnd-start'); if (m) m.classList.remove('show'); }
function askPlayer() {
  ensureChooser();
  return new Promise(res => {
    const m = $('dnd-start'), pool = poolNow(); m._pick = res; const list = [...new Set([...CHATTERS.slice().reverse(), ...state.participants])].slice(0, 300);
    $('dnd-start-list').innerHTML = list.map(n => '<option value="' + esc(n) + '"></option>').join(''); $('dnd-start-nick').value = ''; const rb = $('dnd-start-roll'); rb.disabled = !pool.length;
    $('dnd-start-roll-t').textContent = pool.length ? 'Рулетка среди участников' + KPDuo.suffix() + ' (' + pool.length + ')' : 'Рулетка — нет участников'; m.classList.add('show'); setTimeout(() => $('dnd-start-nick').focus(), 50);
  });
}
const sorry = () => { alert('Не удалось загрузить сцену «Нищий кейс» — обнови страницу'); setPhase('idle'); };
export async function start() {
  ensureDom(); ensureStage().catch(() => {});
  const choice = await askPlayer(); if (!choice) return;
  const ov = $('dnd-overlay'); ov.classList.remove('visible'); if (D) D.stop(); $('dnd-result').classList.remove('show'); $('dnd-offer').classList.remove('show'); $('dnd-panel').classList.remove('off'); themeStop(0.4);
  const my = ++token; setPhase('racing'); setCtrl(''); say(''); clearChat(); S = null;
  const sceneP = prepScene(); let player = choice.player; const pool = poolNow();
  if (choice.roll) { player = await pickPlayer(pool); if (my !== token || !player) return; const ok = await afterSpin(player, sceneP, my); if (my !== token) return; if (!ok) return sorry(); }
  else { const ok = await sceneP; if (my !== token) return; if (!ok) return sorry(); }
  S = { state: 'choose', values: genValues(readCfg()), cases: {}, mine: 0, offers: [], busy: false, pool, manual: !choice.roll };
  ov.classList.add('visible'); resize(); D.reset(); dealValues(); renderBoard(true); renderOffers(); setPlayer(player); toChoose(); D.start(); themePlay(MUS.bed); sfx('good', 0.8); warmCards();
}
// картки банкіра й виграшу один раз малюються невидимими, поки глядач дивиться на кейси, — щоб потім виїхали без ривка
function warmCards() {
  const o = $('dnd-offer'), r = $('dnd-result'); o.innerHTML = offerHtml(S.values[N - 1], S.values[N - 1], 1); r.innerHTML = resultHtml(S.values[N - 1]); gold(o.querySelector('.d2-offer-v'), money(S.values[N - 1]), money(S.values[N - 1]));
  setTimeout(() => { for (const e of [o, r]) e.classList.add('pre'); setTimeout(() => { for (const e of [o, r]) e.classList.remove('pre'); }, 400); }, 300);
}
function dealValues() { const sh = shuffled(S.values); for (let n = 1; n <= N; n++) S.cases[n] = { v: sh[n - 1], open: false }; }
const openedCount = () => { let k = 0; for (let n = 1; n <= N; n++) if (S.cases[n].open && n !== S.mine) k++; return k; };
const closedOthers = () => { const a = []; for (let n = 1; n <= N; n++) if (!S.cases[n].open && n !== S.mine) a.push(n); return a; };
const rankOf = n => S.values.slice().sort((a, b) => a - b).indexOf(S.cases[n].v) / (N - 1);
const CLOSE = btn('d2-plain', '', '', 'Закрыть', 'closeDndOverlay()');

function toChoose() {
  S.state = 'choose'; D.flash('#ffc45a', 900); screen([{ t: 'ВЫБЕРИ' }, { t: 'СВОЙ КЕЙС' }]);
  say('Выбери свой кейс', '<b>' + esc(S.player) + '</b> называет номер <b>1–' + N + '</b> — этот кейс будет его до конца игры');
  setCtrl(btn('d2-plain', 'dnd-reroll', ICO.user, 'Другой игрок') + CLOSE);
  $('dnd-reroll').onclick = async () => {
    if (!S || S.state !== 'choose' || S.busy) return; const my = token; S.busy = true; const choice = await askPlayer(); if (my !== token || !S) return; if (!choice) { S.busy = false; return; }
    let player = choice.player;
    if (choice.roll) {
      const rest = poolNow().filter(p => norm(p) !== norm(S.player)); if (!rest.length) { S.busy = false; return; } setCtrl(''); say(''); $('dnd-overlay').classList.remove('visible'); D.stop();
      player = await pickPlayer(rest); if (my !== token || !player) return; await afterSpin(player, Promise.resolve(true), my); if (my !== token) return; $('dnd-overlay').classList.add('visible'); resize(); D.start();
    }
    clearChat(); setPlayer(player); sfx('good', 0.8); S.manual = !choice.roll; S.busy = false; toChoose();
  };
}
const clickable = n => !!S && !S.busy && !!S.cases[n] && (S.state === 'choose' || (S.state === 'open' && n !== S.mine && !S.cases[n].open));
export async function onCase(n) { if (!S || S.busy || !S.cases[n]) return; if (S.state === 'choose') return chooseMine(n); if (S.state !== 'open' || n === S.mine || S.cases[n].open) return; openOne(n); }
async function chooseMine(n) {
  const my = token; S.busy = true; S.mine = n; $('dnd-panel').classList.add('off'); D.hover(0); say('Кейс №' + n + ' — твой', ''); setCtrl('');
  D.toMine(1400, true); sfx('whoosh'); await D.fly(n, 0, 1500); if (my !== token) return;
  D.flash('#ffc45a', 700); sfx('good', 0.7); await wait(700); if (my !== token) return; await D.home(1200); if (my !== token) return; S.state = 'open'; S.busy = false; promptOpen();
}
function promptOpen() {
  const op = openedCount(), next = BANK_AT.find(t => t > op) || LAST, left = next - op; screen([{ t: 'ОТКРОЙ' }, { t: left + ' ' + caseWord(left).toUpperCase() }]);
  say((op === 0 || BANK_AT.includes(op) ? 'Открой ' : 'Открой ещё ') + left + ' ' + caseWord(left), '<b>' + esc(S.player) + '</b> называет номера — открываем по одному');
  setCtrl(btn('d2-plain', 'dnd-bank', ICO.phone, 'Банкир') + CLOSE); $('dnd-bank').onclick = () => { if (S && S.state === 'open' && !S.busy && openedCount() > 0) banker(); };
}
async function openOne(n) {
  const my = token; S.busy = true; setCtrl(''); D.hover(0); S.cases[n].open = true; say('Кейс №' + n, ''); D.light(n, 0.45); await D.lean(n, 650); if (my !== token) return;
  const rank = rankOf(n), val = S.cases[n].v, bad = rank >= 0.5; D.prep(n, money(val), bad); await D.shake(n, 420); if (my !== token) return; sfx('open'); await D.open(n, 950); if (my !== token) return;
  // велика сума з гри — погано для гравця (червоний), мала — добре (зелений)
  if (bad) { sfx('bad'); D.flash('#ff2418', 900); } else { sfx('good'); D.flash('#22e060', 900); D.burst(n, ['#35f08a', '#a8ffcf', '#ffffff'], 40, 0.8); }
  say(''); crossOut(val); await wait(1700); if (my !== token) return; D.light(n, 0); D.spent(n); const op = openedCount();
  if (op >= LAST) { await D.home(600); if (my !== token) return; S.busy = false; return final(); } if (BANK_AT.includes(op)) { S.busy = false; return banker(); }
  await D.home(600); if (my !== token) return; S.busy = false; promptOpen();
}
// Пропозиція банкіра — та сама формула, що в dnd.js (там і пояснення): між найменшою й найбільшою сумою, частка росте з раундом, випадковість ±3%
function kOf(op) { for (let i = 1; i < BANK_K.length; i++) if (op <= BANK_K[i][0]) { const [a, ka] = BANK_K[i - 1], [b, kb] = BANK_K[i]; return ka + (kb - ka) * (op - a) / (b - a); } return BANK_K[BANK_K.length - 1][1]; }
function calcOffer() {
  const rem = []; for (let n = 1; n <= N; n++) if (!S.cases[n].open) rem.push(S.cases[n].v); const mean = rem.reduce((a, b) => a + b, 0) / rem.length, geo = Math.exp(rem.reduce((a, b) => a + Math.log(Math.max(1, b)), 0) / rem.length), fair = 0.65 * mean + 0.35 * geo, lo = Math.min(...rem), hi = Math.max(...rem), k = Math.min(0.97, kOf(openedCount()));
  let offer = lo + Math.max(0, fair - lo) * k * (1 + (rnd() * 0.06 - 0.03)); offer = Math.min(hi * 0.97, offer); let v = roundOffer(offer); const step = v < 1000 ? 10 : v < 100000 ? 100 : 1000;
  if (v <= lo) v = lo + step * Math.max(1, Math.round((hi - lo) * 0.05 / step)); if (v >= hi) v = Math.max(lo + step, hi - step); return { v, mean, pct: Math.round(v / mean * 100) };
}
const offerHtml = (offer, mean, prev) => '<div class="d2-offer-k">' + ICO.phone + 'Банкир предлагает</div><div class="d2-offer-v" style="--n:' + money(offer).length + '"><canvas></canvas></div><div class="d2-offer-m"><span>в среднем в кейсах <b>' + money(mean) + '</b></span>' + (prev ? '<span class="' + (offer >= prev ? 'up' : 'down') + '">' + (offer >= prev ? '▲ +' : '▼ −') + fmt(Math.abs(offer - prev)) + ' к прошлому</span>' : '') + '</div><div class="d2-offer-s"><b>' + esc(S.player) + '</b>: забрать деньги или играть дальше?</div>';
const resultHtml = amount => '<i class="d2-tp a"></i><i class="d2-tp b"></i><div class="d2-res-k"><b>' + esc(S.player) + '</b> выигрывает</div><div class="d2-res-v" style="--n:' + money(amount).length + '">' + money(amount) + '</div>';
// золота сума на звичайному полотні: той самий напис через background-clip спиняв відеокарту на 0,2 с, коли картка виїжджала
function gold(el, text, widest) {
  const c = el.firstElementChild, x = c.getContext('2d', { willReadFrequently: true }), cs = getComputedStyle(el), fs = parseFloat(cs.fontSize), z = Math.min(2, devicePixelRatio || 1), font = '800 ' + fs + 'px ' + cs.fontFamily;
  if (c.dataset.w !== widest + fs) { c.dataset.w = widest + fs; x.font = font; const w = Math.ceil(x.measureText(widest).width * 1.04) + 4, h = Math.ceil(fs); c.width = w * z; c.height = h * z; c.style.width = w + 'px'; c.style.height = h + 'px'; }
  x.setTransform(z, 0, 0, z, 0, 0); const w = c.width / z, h = c.height / z, g = x.createLinearGradient(0, h * .1, 0, h * .9); g.addColorStop(0, '#fffbe9'); g.addColorStop(.48, '#ffd873'); g.addColorStop(1, '#c98a24'); x.clearRect(0, 0, w, h); x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = g;
  const m = x.measureText('0'), dy = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2; x.fillText(text, w / 2, h / 2 + dy); el.setAttribute('aria-label', text);
}
async function banker() {
  const my = token; S.busy = true; S.state = 'banker'; setCtrl(''); const calc = calcOffer(), offer = calc.v; S.offer = offer; const prev = S.offers.length ? S.offers[S.offers.length - 1].v : 0;
  say('Звонит банкир…', ''); themeVol(MUS.bank, 1.2); screen([{ t: 'ЗВОНИТ' }, { t: 'БАНКИР' }], '#c40f12'); D.toPhone(1100);
  for (let k = 0; k < RINGS; k++) { D.ring(900); D.flash('#ff2018', 900); sfx('ring'); await wait(RING_MS); if (my !== token) return; }
  S.offers.push({ v: offer, open: true }); screen([{ t: 'ЗАБРАТЬ' }, { t: 'ИЛИ', small: 1 }, { t: 'ИГРАТЬ?' }], '#c40f12'); say(''); const box = $('dnd-offer');
  box.innerHTML = offerHtml(offer, calc.mean, prev);
  box.classList.add('show'); D.home(1000); D.dimAll(0.55); const vEl = box.querySelector('.d2-offer-v'), t0 = performance.now(), DUR = 1300;
  while (true) { const k = Math.min(1, (performance.now() - t0) / DUR), e = 1 - Math.pow(1 - k, 3); gold(vEl, money(k >= 1 ? offer : roundOffer(Math.max(1, offer * e))), money(offer)); if (k >= 1) break; await wait(50); if (my !== token) return; }
  vEl.classList.add('tick'); await wait(200); if (my !== token) return; S.busy = false; say('');
  setCtrl(btn('d2-yes', 'dnd-yes', ICO.ok, 'Забрать') + btn('d2-no', 'dnd-no', ICO.no, 'Играть дальше')); $('dnd-yes').onclick = () => decide(true); $('dnd-no').onclick = () => decide(false);
}
export async function decide(deal) {
  if (!S || S.state !== 'banker' || S.busy) return; const my = token; S.busy = true; setCtrl(''); $('dnd-offer').classList.remove('show'); D.dimAll(1); if (S.offers.length) { S.offers[S.offers.length - 1].open = false; renderOffers(); } themeVol(deal ? MUS.hush : MUS.bed, deal ? 0.6 : 1.2);
  if (!deal) { sfx('nodeal'); D.flash('#5fc6ff', 600); say('Играем дальше!', 'банкир остался ни с чем'); await wait(900); if (my !== token) return; S.state = 'open'; S.busy = false; if (openedCount() >= LAST) return final(); promptOpen(); return; }
  S.offers[S.offers.length - 1].taken = true; renderOffers(); S.state = 'done'; sfx('deal'); say('Забираю!', 'а что было в твоём кейсе?'); await wait(1200); if (my !== token) return;
  const n = S.mine; themeVol(MUS.hush, 0.5); const roll = sfx('drumroll'); await D.toMine(1100); if (my !== token) return sndStop(roll); await wait(1200); sndStop(roll); if (my !== token) return;
  plate(n); sfx('open'); await D.open(n, 950); if (my !== token) return; say(S.cases[n].v > S.offer ? 'Банкир тебя переиграл' : 'Ты переиграл банкира!', ''); await wait(1700); if (my !== token) return;
  const rest = closedOthers();
  if (rest.length) {
    say('А что было в остальных кейсах?', ''); await D.home(900); if (my !== token) return; rest.forEach(k => D.prep(k, money(S.cases[k].v), rankOf(k) >= 0.5));
    for (let i = 0; i < rest.length; i++) { const k = rest[i]; S.cases[k].open = true; sfx('open'); D.open(k, 700); crossOut(S.cases[k].v); await wait(260); if (my !== token) return; }
    await wait(2200); if (my !== token) return;
  }
  finish(S.offer);
}
async function final() {
  S.state = 'final'; themeVol(0.38, 1.2); const other = closedOthers()[0]; S.other = other; D.flash('#ffb347', 900); screen([{ t: 'ОСТАВИТЬ' }, { t: 'ИЛИ', small: 1 }, { t: 'ПОМЕНЯТЬ?' }]);
  say('Финал: осталось 2 кейса', '<b>' + esc(S.player) + '</b>: <b>оставить</b> свой №' + S.mine + ' или <b>поменять</b> на №' + other + '?');
  setCtrl(btn('d2-yes', 'dnd-keep', ICO.keep, 'Оставить №' + S.mine) + btn('d2-swap', 'dnd-swap', ICO.swap, 'Поменять на №' + other)); $('dnd-keep').onclick = () => finalPick(false); $('dnd-swap').onclick = () => finalPick(true);
}
const plate = n => { S.plate = [n, money(S.cases[n].v)]; D.plate(...S.plate); };
export async function finalPick(swap) {
  if (!S || S.state !== 'final' || S.busy) return; const my = token; S.busy = true; setCtrl(''); let mine = S.mine, other = S.other;
  if (swap) { say('Меняемся!', 'кейс №' + other + ' едет на подиум'); sfx('nodeal', 0.8); sfx('whoosh'); sfx('whoosh'); D.toBoth(1300); const old = mine; mine = S.mine = other; other = S.other = old; S.swapped = true; await D.swap(old, mine, 1600); if (my !== token) return; }
  else say('Оставляю свой!', '');
  await wait(500); if (my !== token) return; say('');
  // напруга — лише на своєму кейсі: поки він закритий, у ньому може бути будь-яка з двох сум
  themeVol(MUS.hush, 0.5); const roll = sfx('drumroll'); await D.toMine(1100); if (my !== token) return sndStop(roll); await wait(1600); sndStop(roll); if (my !== token) return;
  plate(mine); sfx('open'); await D.open(mine, 1000); if (my !== token) return; S.state = 'done'; S.cases[other].open = true; sfx('open'); D.open(other, 800); crossOut(S.cases[other].v); await wait(1800); if (my !== token) return; finish(S.cases[mine].v);
}
function finish(amount) {
  D.home(1200); themeStop(2.2); const my = token; S.state = 'done'; S.win = amount; sfx('win'); D.flash('#ffc23d', 2400); screen([{ t: 'ПОБЕДА!', acc: 1 }]); D.burst(0, ['#ffc93d', '#ffe48a', '#d9a066', '#b98048', '#ffffff', '#c4472f'], 120, 1.15); say(''); const res = $('dnd-result');
  res.innerHTML = resultHtml(amount);
  setTimeout(() => { if (my === token && S) res.classList.add('show'); }, 950);
  setTimeout(() => { if (my !== token || !S) return; addWinner(S.player); setPhase('done'); setCtrl(btn('d2-yes', '', ICO.again, 'Ещё раз', 'startDnd()') + CLOSE); }, 1800);
}

// ── що пише гравець ──
function clearChat() { const c = $('dnd-chat'); if (c) c.innerHTML = ''; }
export function chat(user, content) {
  if (!user) return; const k = CHATTERS.indexOf(user); if (k >= 0) CHATTERS.splice(k, 1); CHATTERS.push(user); if (CHATTERS.length > 300) CHATTERS.shift();
  if (content == null || !S || !S.player || norm(user) !== norm(S.player)) return; const ov = $('dnd-overlay'), box = $('dnd-chat'); if (!ov || !box || !ov.classList.contains('visible')) return;
  const el = document.createElement('div'); el.className = 'd2-msg dnd-msg'; el.innerHTML = typeof parseChatContent === 'function' ? parseChatContent(String(content)) : esc(content); box.appendChild(el); while (box.children.length > 3) box.removeChild(box.firstElementChild);
  const fade = () => { if (el.matches(':hover')) return setTimeout(fade, 1000); el.classList.add('out'); setTimeout(() => el.remove(), 600); }; setTimeout(fade, 15000);
}
export function close(silent) {
  closeChooser(); clearChat(); themeStop(0.4); token++; const ov = $('dnd-overlay'); if (ov) ov.classList.remove('visible'); for (const id of ['dnd-result', 'dnd-offer', 'dnd-say']) if ($(id)) $(id).classList.remove('show');
  S = null; if (D) D.stop(); if (!silent && (typeof phase === 'undefined' || phase !== 'idle')) { setPhase('idle'); if (typeof resetGameUI === 'function') resetGameUI(); }
}
// старий режим забирає місце: наша розмітка геть, бо в неї ті самі id
export function dispose() { token++; themeStop(0.1); S = null; try { if (D) D.dispose(); } catch (e) { /* — */ } D = null; stageP = null; for (const id of ['dnd-overlay', 'dnd-start']) if ($(id)) $(id).remove(); }
export const api = { get S() { return S; }, get R() { return D; }, get themeOn() { return !!TH.src; }, onCase, decide, finalPick, genValues, calcOffer, chatters: CHATTERS, v2: true };
