/* ══════════════════════════════════════════════════════════════
   stake2.js — «Крейзи» (id stake), нова версія з нуля: хід гри, кнопки й картки. Малює scene.js, правила — rules.js.

   Хід: гравець (переможець рулетки серед учасників або вписаний нік) отримує банк (типово 5 000) і розкладає його весь
   між чотирма білетами: «x2» і три бонуси. Пінгвін крутить колесо ОДИН раз.
     • x2 (12 секторів із 30, 40 %) — ставка на це поле подвоюється;
     • бонус (по 6 секторів, 20 %) — грається міні-гра, ставка на це поле множиться на її результат;
     • ставки на інші поля згорають. Те, що вийшло, — приз гравця.
   Керує лише стрімер: клік по білету ставить фішку, правий клік (або Shift+клік) знімає.
   Звуки — готові файли через KPS.play (kpsfx.js). Підключає host.js; старий режим (stake.js) — запасний.
   ══════════════════════════════════════════════════════════════ */
const V = new URL(import.meta.url).searchParams.get('v') || '1', DIR = new URL('.', import.meta.url).href;
import * as R from './rules.js';
import * as Scene from './scene.js';
import { soon, ok as okRes } from './gl.js';
const { FIELDS, F, SEG, WHEEL, TOWER, FL, HL, HL_MAX, RANKS, SUITS, RULES, FIRST } = R, { xs } = Scene;

const wait = ms => new Promise(r => setTimeout(r, ms)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = t => t * t * (3 - 2 * t), LIN = t => t;
const fmt = v => (Math.round(v * 100) / 100).toLocaleString('ru-RU').replace(/[\u00a0\u202f]/g, ' ');
const G = globalThis, glob = n => { const h = G.__st2host; const v = h && h.get(n); return v === undefined ? G[n] : v; };                 // змінні app.js оголошені через let — у window їх немає, їх дає host.js
const esc = s => (typeof G.escapeHtml === 'function' ? G.escapeHtml(s) : String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'));
const norm = n => String(n || '').trim().replace(/^@+/, '').toLowerCase();
const sfx = (n, vol, rate) => { try { if (G.KPS) G.KPS.play(n, vol == null ? .6 : vol, rate || 1); } catch (e) {} };
const SOUNDS = 'pl-pick br-step1 br-step2 br-step3 rl-whoosh br-land rl-tick pl-double pl-big dnd-tick ch-flip pl-win rl-win pl-peg'.split(' ');
const setPhase = v => { if (G.__st2host) G.__st2host.phase(v); };

const CHIPS = [100, 500, 1000], BANK_KEY = 'stake_bank', BANK_DEF = 5000, CHATTERS = (G.__st2chat || []).slice(-300);
let S = null, st = null, stP = null, token = 0, raf = 0, tweens = [], el = {}, root = null, dlg = null, lastAdded = null, want = false, wheelRot = 0, killT = 0, H = { k: 0, to: 0 };   // H — чи опущені білети (під час спіну кнопок знизу немає)

// ══ розмітка ══
const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
function dom() {
  if (root) return;
  root = document.createElement('div'); root.id = 'stake-overlay'; root.className = 's2-overlay';                 // id старий: за ним kpspeed.js вмикає ×2
  root.innerHTML = '<canvas class="s2-canvas" data-e="cv"></canvas><div class="s2-fade" data-e="fade"></div>' +
    '<div class="s2-left"><button class="s2-x" type="button" onclick="closeStakeOverlay()" aria-label="Закрыть">' + X + '</button>' +
      '<div class="s2-bank" data-e="bank"><label>Банк<input data-e="bin" type="number" min="100" step="100" inputmode="numeric"></label><i></i><span>Осталось разложить</span><b data-e="left">0</b></div></div>' +
    '<div class="s2-top"><div class="s2-who" data-e="who"><div class="s2-av" data-e="av"></div><div class="s2-who-t"><div class="s2-who-k">Играет</div><div class="s2-who-n" data-e="nick"></div><div class="kp-winfo" data-e="winfo"></div></div></div><div class="s2-chat" data-e="chat"></div></div>' +
    '<div class="s2-info" data-e="info"><span data-e="infoT"></span><b data-e="infoV"></b></div><div class="s2-rules" data-e="rules"></div>' +
    '<div class="s2-bar" data-e="bar"><div class="s2-tools" data-e="tools"></div><div class="s2-ctrl" data-e="ctrl"></div></div>' +
    '<div class="s2-result" data-e="result"><div class="s2-card"><div class="s2-card-k" data-e="resK"></div><div class="s2-card-v" data-e="resV"></div><div class="s2-card-s" data-e="resS"></div><div class="s2-card-b" data-e="resB"></div></div></div>';
  document.body.appendChild(root); root.querySelectorAll('[data-e]').forEach(n => { el[n.dataset.e] = n; });
  dlg = document.createElement('div'); dlg.id = 'stake-start'; dlg.className = 's2-start';
  dlg.innerHTML = '<div class="s2-start-card" role="dialog" aria-label="Кто играет"><button class="s2-x" data-d="x" type="button" aria-label="Закрыть">' + X + '</button><div class="s2-start-t">Кто играет в «Крейзи»?</div>' +
    '<div class="s2-start-row"><input data-d="nick" type="text" list="s2-start-list" autocomplete="off" spellcheck="false" placeholder="Ник игрока"><button class="s2-btn s2-go" data-d="go" type="button">Играть</button></div><datalist id="s2-start-list"></datalist>' +
    '<div class="s2-start-or"><span>или</span></div><button class="s2-btn s2-ghost" data-d="roll" type="button"></button></div>';
  document.body.appendChild(dlg);
  // ставки й двері — на полотні
  const cv = el.cv, at = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, can = () => st && S && S.state === 'bet';
  cv.addEventListener('pointermove', e => { if (!st) return; const p = at(e); st.hover = can() ? st.ticketAt(...p) : null; st.hotDoor = S && S.door ? st.doorAt(...p) : -1; const c = st.hover || st.hotDoor >= 0 ? 'pointer' : ''; if (cv.style.cursor !== c) cv.style.cursor = c; }, { passive: true });
  cv.addEventListener('pointerleave', () => { if (st) { st.hover = null; st.hotDoor = -1; } });
  cv.addEventListener('click', e => { if (!st || !S) return; const p = at(e); if (S.door) { const d = st.doorAt(...p); if (d >= 0) S.door(d); return; } const t = can() && st.ticketAt(...p); if (t) bet(t.k, e.shiftKey ? '-' : '+'); });
  cv.addEventListener('contextmenu', e => { e.preventDefault(); const t = can() && st.ticketAt(...at(e)); if (t) bet(t.k, '-'); });
  el.tools.addEventListener('click', onTools); addEventListener('resize', () => layout(true));
  el.bin.onchange = () => setBank(el.bin.value); el.bin.onkeydown = e => { if (e.key === 'Enter') el.bin.blur(); };
  if (G.ResizeObserver) { const ro = new ResizeObserver(() => layout(true)); ro.observe(el.who); ro.observe(el.bar); ro.observe(el.rules); }
}
const setCtrl = h => { el.ctrl.innerHTML = h || ''; }, visible = () => root && root.classList.contains('visible');

// ══ сцена: збирається раз, живе ще кілька хвилин після закриття й звільняється ══
export function preload() {
  dom(); clearTimeout(killT); if (stP) return stP; if (G.KPS && G.KPS.load) for (const n of SOUNDS) G.KPS.load(n);        // інакше перший клік мовчить: файл лише починає вантажитись
  const files = G.__st2files, my = stP = (async () => {
    const f = document.fonts && document.fonts.load ? Promise.race([document.fonts.load('800 40px "Unbounded"', 'x2 БАШНЯ 0123456789'), wait(1500)]).catch(() => {}) : 0;
    const s = await Scene.createStage({ canvas: el.cv, base: DIR, ver: V, files }); await f; s.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (st === s || stP === my) lost(s); }, { once: true });
    s.drawIcons(); s.drawSigns(); FIELDS.forEach((x, i) => s.drawTicket(i, x.name, x.share, '')); await soon();
    if (!want) {              // гравця ще не вибрано — є час прогріти все
    s.resize(320, 180, 1); s.hud = [0, 1, 2, 3].map(i => ({ x: 40 + i * 80, y: 150, w: 70 })); s.tk.forEach(k => { k.chips = [{ h: 0, a: 0, jx: 0 }]; }); s.cards = [{ x: 0, ry: 0, s: 1, layer: 0 }, { x: 1, ry: 3.14, s: 1, layer: 0 }];
    for (const n of ['tower', 'dice', 'cards', 'main']) { if (want) break; s.name = n; s.render(performance.now()); await s.fence(); }       // усі чотири сцени — раз у маленькому кадрі: далі драйверу нема чого доробляти
    s.resize(innerWidth, innerHeight, ratio(innerWidth * innerHeight)); s.hud = null; s.pad = { l: 8, r: 8, t: 8, b: innerHeight * .28 }; s.name = 'main'; for (let i = 0; i < 2 && !want; i++) { s.render(performance.now()); await s.fence(); }       // пам'ять під повний екран — теж заздалегідь
    if (root && !visible() && !want) {      // панелі теж малюємо раз майже прозорими: перші літери й рамки — робота для відеокарти
      el.nick.textContent = 'Игрок'; el.av.innerHTML = '<span>K</span>'; el.winfo.innerHTML = '<div class="wa-ic"><span>Аккаунт</span><b>01.02.2024 · 2 г. 10 мес.</b></div><div class="wa-ic warn"><b>Не отслеживает</b></div>'; info('Башня', 'x3 = 3 600'); el.rules.innerHTML = '<b>Башня</b><p>' + RULES.tower.join('</p><p>') + '</p>';
      el.tools.innerHTML = '<button class="s2-chip on">500</button><button class="s2-btn s2-ghost s2-sm">Поровну</button>'; setCtrl('<button class="s2-btn s2-go">Крутить колесо</button>'); root.classList.add('s2-warm'); for (let i = 0; i < 3 && !want; i++) await new Promise(k => { const t = setTimeout(k, 100); requestAnimationFrame(() => { clearTimeout(t); k(); }); });
      if (root) { root.classList.remove('s2-warm'); el.rules.innerHTML = el.tools.innerHTML = el.winfo.innerHTML = ''; info('', ''); setCtrl(''); }
    } }
    s.tk.forEach(k => { k.chips = []; }); s.cards = []; s.stats.ready = Math.round(performance.now()); st = s; return s;
  })();
  my.catch(() => { if (stP === my) stP = null; }); return my;
}
function lost(s) {                                              // відеокарта забрала картинку: наступний старт збере її наново
  s.dead = true; if (st === s) { st = null; stP = null; } const c = el.cv.cloneNode(); console.warn('[stake2] відеокарта забрала сцену');
  if (visible()) G.closeStakeOverlay(); unbuild(); void c;
}
function unbuild() { if (raf) cancelAnimationFrame(raf); raf = 0; if (root) root.remove(); if (dlg) dlg.remove(); root = dlg = null; el = {}; }
export function dispose() { want = false; clearTimeout(killT); token++; S = null; const s = st; st = null; stP = null; unbuild(); if (s) s.kill(); }

// ══ розкладка: білети й кнопки знизу, решта екрана — сцені ══
let LB = null; const ratio = px => Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.8e6 / px));         // точок на піксель: не більше 3,8 млн на кадр
function layout(measure) {
  if (!st || !visible()) return; const W = root.clientWidth, Hh = root.clientHeight; if (!W || !Hh) return; const phone = W < 760 && Hh > W;
  if (measure || !LB) { const o = root.getBoundingClientRect().top, who = el.who.getBoundingClientRect(), bank = el.bank.getBoundingClientRect(), bar = el.bar.getBoundingClientRect(), ru = el.rules.getBoundingClientRect(); LB = { who: who.bottom - o, whoL: who.left, bank: bank.bottom - o, barB: Hh - (bar.bottom - o), z: el.bar.currentCSSZoom || 1, barH: Math.max(48, S && S.state === 'bet' ? bar.height : 48), ru: ru.width ? [ru.right, ru.top - o, ru.height] : null }; root.style.setProperty('--who', Math.round(LB.who) + 'px'); fitInfo(W, phone); }
  st.resize(W, Hh, ratio(W * Hh) * (S && S.lowres || 1));
  // білети: на широкому екрані в ряд, на телефоні 2 × 2
  const q = 1 / Scene.PLATE, up = LB.barB + (S && S.barH || LB.barH) + 14, down = phone ? 78 : 16, b = up + (down - up) * smooth(H.k); let tw, rows;
  if (phone) { tw = Math.min(190, (W - 30) / 2); rows = 2; const g = 8, th = tw * q; st.hud = [0, 1, 2, 3].map(i => ({ x: W / 2 + (i % 2 - .5) * (tw + g), y: Hh - b - th / 2 - (i < 2 ? th + g : 0), w: tw })); }
  else { const g = clamp(W * .0138, 10, 34); tw = Math.min(272 * clamp(Math.min(W / 1600, Hh / 900), .62, 2.2), (W - 32 - 3 * g) / 4); rows = 1; const th = tw * q; st.hud = [0, 1, 2, 3].map(i => ({ x: W / 2 + (i - 1.5) * (tw + g), y: Hh - b - th / 2, w: tw })); }
  const main = st.name === 'main'; if (!main) st.hud = null;
  const barTop = LB.barB + LB.z * 48 + 14;
  st.pad = main ? { l: 8, r: 8, t: phone ? LB.bank + 6 : 8, b: b + tw * q * rows + (rows - 1) * 8 } : phone ? { l: 8, r: 8, t: LB.who + 110, b: (LB.ru ? Hh - LB.ru[1] : barTop) + 8 } : { l: LB.ru ? LB.ru[0] + 12 : 12, r: 14, t: LB.z * (st.name === 'dice' ? 60 : 78), b: barTop };
}
// плашка бонусу по центру вільного місця, але не під карткою гравця
function fitInfo(W, phone) { const i = el.info; i.style.left = i.style.top = ''; if (!i.classList.contains('show')) return; if (phone) { i.style.top = Math.round(LB.who + 10) + 'px'; return; } const z = i.currentCSSZoom || 1, w = i.getBoundingClientRect().width, l = LB.ru ? LB.ru[0] + 12 : 70, c = clamp(W / 2, l + w / 2, LB.whoL - 14 - w / 2); if (LB.whoL - l < w + 14) { i.style.top = Math.round((LB.who + 8) / z) + 'px'; return; } i.style.left = Math.round(c / z) + 'px'; }

// ══ рух ══
const tween = (ms, fn, ease) => new Promise(res => { if (!st || !raf) return res(); tweens.push({ t0: performance.now(), ms, fn, ease: ease || smooth, res }); });
let lastT = 0, slow = 0, rot0 = null, flapV = 0, touch0 = false, tickAt = 0, tickVol = .05;
function frame(now) {
  raf = requestAnimationFrame(frame); if (!st || !visible()) return;
  const raw = now - (lastT || now), dt = Math.min(.05, Math.max(0, raw / 1000)); lastT = now;
  const list = tweens; tweens = []; for (const w of list) { const k = clamp((now - w.t0) / w.ms, 0, 1); try { w.fn(w.ease(k), k); } catch (e) { console.warn('[stake2] рух', e); } if (k >= 1) w.res(); else tweens.push(w); }
  if (H.k !== H.to) { const d = dt / .5; H.k = H.k < H.to ? Math.min(H.to, H.k + d) : Math.max(H.to, H.k - d); layout(); }
  st.blur = st.spinning && rot0 != null ? Math.min(.9, Math.abs(wheelRot - rot0) * Math.PI / 180 * .85) : 0; flapStep(dt, now); st.wheel = wheelRot;
  // білети: під мишкою трохи підіймається; після спіну світиться той, що випав
  for (const t of st.tk) { const hit = S && S.hit, up = st.hover === t ? 1 : hit === t.k ? 1 : 0, dm = hit && hit !== t.k ? 1 : 0, a = Math.min(1, dt * 14); t.lift += (up - t.lift) * a; t.dim += (dm * .82 - t.dim) * Math.min(1, dt * 7); for (const c of t.chips) if (c.h > 0) { c.v = (c.v || 0) + dt * 26; c.h = Math.max(0, c.h - c.v * dt); } }
  if (S && S.hitDim != null) st.dim += (S.hitDim - st.dim) * Math.min(1, dt * 8);
  st.floors.forEach((f, i) => { const w = st.floorNow === i ? 1 : 0; f.lit += (w - f.lit) * Math.min(1, dt * 9); });
  st.render(now);
  if (raw > 30 && raw < 200 && !document.hidden) { if (++slow > 50 && S && (S.lowres || 1) > .6) { S.lowres = (S.lowres || 1) * .8; slow = 0; layout(); } } else if (slow > 0) slow -= .5;     // слабка машина — менше точок, а не ривки
}
// язичок як фізичне тіло: пружина тягне його вниз, кілочки штовхають і не проходять крізь нього; з кінчика — клац і відскок
function flapStep(dt, now) {
  const r0 = rot0 == null ? wheelRot : rot0, r1 = wheelRot; rot0 = wheelRot; const N = 6, h = dt / N, da = 360 / SEG; let touch = false; if (!h) return;
  for (let s = 1; s <= N; s++) {
    const rot = r0 + (r1 - r0) * s / N, prev = st.flap; flapV += (-FL.K * st.flap - FL.C * flapV) * h; st.flap += flapV * h; const i0 = Math.round(-rot / da);
    for (let i = i0 - 2; i <= i0 + 2; i++) {
      const th = (i * da + rot) * Math.PI / 180, qx = FL.rp * Math.sin(th), qy = FL.rp * Math.cos(th) - FL.piv, d = Math.hypot(qx, qy), beta = Math.atan2(qx, -qy); let del;
      if (d <= FL.L) del = Math.asin(Math.min(1, FL.eff / d)); else { const c = (d * d + FL.L * FL.L - FL.eff * FL.eff) / (2 * d * FL.L); if (c >= 1) continue; del = Math.acos(Math.max(-1, c)); }
      if (prev >= beta) { const lo = beta + del; if (st.flap < lo) { flapV = Math.min(FL.vMax, (lo - prev) / h); st.flap = lo; touch = true; } }
      else { const hi = beta - del; if (st.flap > hi) { flapV = Math.max(-FL.vMax, (hi - prev) / h); st.flap = hi; touch = true; } }
    }
  }
  if (touch0 && !touch && st.spinning && now - tickAt > 60) { tickAt = now; sfx('rl-tick', tickVol || .05, .62 + Math.min(.2, Math.abs(flapV) * .01)); }
  touch0 = touch; st.flap = clamp(st.flap, -FL.aMax, FL.aMax);
}
// ── пінгвін: рухається лише цілим — перевальцем, присідом, стрибком і нахилом ──
const pgReset = () => { Object.assign(st.pg, { dx: 0, jump: 0, sq: 0, lean: 0, reach: 0, turn: 0 }); };
async function penguinPull(my) {
  const pg = st.pg; pgReset(); const step = Math.max(.3, st.SETS.main.pg.x - (R.WR + 1.15));
  for (let i = 0; i < 3; i++) { const a = pg.dx, b = -step * (i + 1) / 3; sfx('br-step' + (1 + i % 4), .35); await tween(190, k => { pg.dx = a + (b - a) * k; pg.jump = Math.sin(k * Math.PI) * .16; pg.lean = (i % 2 ? 1 : -1) * .12 * Math.sin(k * Math.PI); pg.turn = .3 * (i + k) / 3; }); if (my !== token) return; }
  await tween(200, k => { pg.sq = k; pg.reach = k * .5; }); if (my !== token) return; sfx('rl-whoosh', .22);
  await tween(300, k => { pg.sq = 1 - k * 1.5; pg.jump = k * .95; pg.reach = .5 + k * .5; pg.lean = .2 * k; }, t => 1 - (1 - t) * (1 - t));
}
async function penguinBack(my) {
  const pg = st.pg, j0 = pg.jump, d0 = pg.dx; await tween(260, k => { pg.jump = j0 * (1 - k * k); pg.reach = 1 - k * .8; pg.sq = -.5 + k * 1.3; pg.lean = .2 * (1 - k); }); if (my !== token) return;
  sfx('br-land', .4); await tween(220, k => { pg.sq = .8 * (1 - k); pg.reach = .2 * (1 - k); });
  for (let i = 0; i < 3 && my === token; i++) { const a = pg.dx, b = d0 * (1 - (i + 1) / 3); await tween(200, k => { pg.dx = a + (b - a) * k; pg.jump = Math.sin(k * Math.PI) * .14; pg.lean = (i % 2 ? -1 : 1) * .1 * Math.sin(k * Math.PI); pg.turn = .3 * (1 - (i + k) / 3); }); }
}
async function penguinReact(my, good) {
  const pg = st.pg; if (good) for (let i = 0; i < 3 && my === token; i++) await tween(300, k => { pg.jump = Math.sin(k * Math.PI) * .55; pg.reach = Math.sin(k * Math.PI) * .7; pg.sq = -.3 * Math.sin(k * Math.PI); });
  else await tween(500, k => { pg.lean = -.16 * k; pg.sq = .35 * k; });
}

// ══ хто грає ══
const poolNow = () => { const drawn = new Set((glob('winnersHistory') || []).map(w => norm(w.name))), D = glob('KPDuo'); return D ? D.pool().filter(p => !drawn.has(norm(p))) : []; };
function askPlayer() {
  return new Promise(res => {
    const d = {}; dlg.querySelectorAll('[data-d]').forEach(n => { d[n.dataset.d] = n; }); const pool = poolNow(), nick = d.nick, done = v => { dlg.classList.remove('show'); res(v); }, D = glob('KPDuo'), state = glob('state');
    dlg.querySelector('datalist').innerHTML = [...new Set([...CHATTERS.slice().reverse(), ...((state && state.participants) || [])])].slice(0, 300).map(n => '<option value="' + esc(n) + '"></option>').join('');
    nick.value = ''; d.roll.disabled = !pool.length; d.roll.textContent = pool.length ? 'Рулетка среди участников' + D.suffix() + ' (' + pool.length + ')' : 'Рулетка — нет участников';
    const go = () => { const n = String(nick.value || '').trim().replace(/^@+/, ''); if (!n) { nick.focus(); nick.classList.add('err'); setTimeout(() => nick.classList.remove('err'), 500); return; } done({ player: n }); };
    d.go.onclick = go; nick.onkeydown = e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') done(null); }; d.roll.onclick = () => { if (!d.roll.disabled) done({ roll: true }); }; d.x.onclick = () => done(null); dlg.cancel = () => done(null);
    dlg.classList.add('show'); setTimeout(() => nick.focus(), 50); setTimeout(() => sfx('pl-pick', 0), 160);      // звукова карта відкривається до 0,2 с — хай це буде тут, а не на першій фішці
  });
}
async function pickPlayer(pool) {
  const bl = glob('blEligible'), rp = glob('rollPick'), list = typeof bl === 'function' && bl(pool).length ? bl(pool) : pool, pick = async () => (typeof rp === 'function' ? (await rp(list, 1, 'Крейзи: кто играет (из ' + list.length + ')'))[0] : list[R.rnd(list.length)]);
  return typeof G.rouletteSpin === 'function' ? G.rouletteSpin({ pool, pick, slow: true })      /* точно та сама рулетка, що в «Дефолті» */ : pick();
}
function setPlayer(p) {
  el.nick.textContent = p; el.nick.title = p; el.av.innerHTML = '<span>' + esc((p[0] || '?').toUpperCase()) + '</span>'; const W = glob('WC');
  if (W && W.avatar) { try { W.avatar(el.av, p); } catch (e) {} } el.winfo.innerHTML = ''; if (G.kpWinnerInfo) G.kpWinnerInfo(el.winfo, p);
}

// ══ ставки ══
const placed = () => FIELDS.reduce((a, f) => a + S.bets[f.k], 0);
function renderBets() {
  const left = S.bank - placed(), lock = S.state !== 'bet'; el.left.textContent = fmt(left); el.bank.classList.toggle('zero', left === 0); el.bank.classList.toggle('hide', lock);
  st.tk.forEach((t, i) => {
    const v = S.bets[t.k], key = v ? fmt(v) : ''; if (t.key !== key) { t.key = key; st.drawTicket(i, F[t.k].name, F[t.k].share, key); }
    const n = !v ? 0 : clamp(Math.round(v / (S.bank / 20)), 1, 20); while (t.chips.length > n) t.chips.pop(); for (let j = 0; t.chips.length < n; j++) t.chips.push({ h: .55 + j * .16, a: Math.random() * 6.28, jx: Math.random() * 2 - 1 });
  });
  const chips = lock ? '' : CHIPS.map(c => '<button type="button" class="s2-chip' + (S.chip === c ? ' on' : '') + '" data-chip="' + c + '">' + fmt(c) + '</button>').join('') + '<button type="button" class="s2-chip' + (S.chip === 'all' ? ' on' : '') + '" data-chip="all">всё</button>';
  el.tools.innerHTML = lock ? '' : '<div class="s2-chips">' + chips + '</div><button type="button" class="s2-btn s2-ghost s2-sm" data-t="even">Поровну</button><button type="button" class="s2-btn s2-ghost s2-sm" data-t="clear">Сброс</button>';
  if (!lock) { setCtrl('<button class="s2-btn s2-go s2-spin" type="button"' + (left === 0 ? '' : ' disabled') + '>Крутить колесо</button>'); el.ctrl.firstChild.onclick = spin; }
}
// новий банк під час розкладки: ставки, що вже лежать, лишаються, якщо вміщаються; інакше скидаються
function setBank(v) {
  if (!S || S.state !== 'bet') return; const b = Math.max(100, Math.round((+v || BANK_DEF) / 100) * 100); S.bank = b; el.bin.value = b; try { localStorage.setItem(BANK_KEY, String(b)); } catch (e) {}
  if (placed() > b) for (const f of FIELDS) S.bets[f.k] = 0; renderBets();
}
function bet(k, a) {
  if (!S || S.state !== 'bet') return; const left = S.bank - placed(), chip = S.chip === 'all' ? Infinity : S.chip;
  if (a === '+') { const v = Math.min(chip, left); if (v <= 0) return; S.bets[k] += v; sfx('pl-pick', .5); } else { const v = Math.min(chip, S.bets[k]); if (v <= 0) return; S.bets[k] -= v; sfx('pl-pick', .4, .75); } renderBets();
}
function onTools(e) {
  if (!S || S.state !== 'bet') return; const c = e.target.closest('[data-chip]'); if (c) { S.chip = c.dataset.chip === 'all' ? 'all' : +c.dataset.chip; renderBets(); return; } const t = e.target.closest('[data-t]'); if (!t) return;
  if (t.dataset.t === 'clear') for (const f of FIELDS) S.bets[f.k] = 0; else { const q = Math.floor(S.bank / 4 / 100) * 100; for (const f of FIELDS) S.bets[f.k] = q; S.bets.x2 += S.bank - q * 4; } sfx('pl-pick', .5); renderBets();
}

// ══ колесо ══
async function spin() {
  if (!S || S.state !== 'bet' || S.bank - placed() !== 0) return; const my = token; S.state = 'spin'; st.hover = null; el.cv.style.cursor = ''; renderBets(); setCtrl(''); H.to = 1;
  const { idx, back, target } = R.planSpin();                    // результат відомий до того, як колесо рушить
  await penguinPull(my); if (my !== token) return; const from = wheelRot, to = Math.ceil(from / 360) * 360 + 360 * 5 + target;
  st.spinning = true; st.hit = -1; st.dim = 0; tickVol = .03; penguinBack(my); st.zoom = 0;
  // камера плавно наїжджає на верх колеса, коли воно сповільнюється (42…72 % часу), і тримає крупний план до зупинки
  await tween(8200, (k, t) => { wheelRot = from + (to - from) * k; st.zoom = smooth(clamp((t - .42) / .3, 0, 1)); tickVol = .03 + .05 * k; }, t => 1 - Math.pow(1 - t, 3.4)); if (my !== token) return;
  if (back) { await wait(380); if (my !== token) return; const b0 = wheelRot; await tween(900, k => { wheelRot = b0 - back * k; }, t => 1 - Math.pow(1 - t, 2.2)); if (my !== token) return; }
  const dd = R.settle(wheelRot, idx); if (dd) { await wait(220); if (my !== token) return; const w0 = wheelRot; await tween(650, k => { wheelRot = w0 + dd * k; }, t => 1 - Math.pow(1 - t, 2.4)); if (my !== token) return; }
  st.spinning = false; wheelRot %= 360; rot0 = wheelRot; const k = WHEEL[idx], stake = S.bets[k]; S.hit = k; st.hit = idx; S.hitDim = 1; renderBets(); penguinReact(my, stake > 0);
  if (stake > 0 && R.RULES[k]) warmBonus();
  await wait(1300); if (my !== token) return; await tween(750, z => { st.zoom = 1 - z; S.hitDim = 1 - .55 * z; }); if (my !== token) return; st.zoom = 0;
  if (k === 'x2') { if (stake > 0) { sfx('pl-double', .7); await wait(1500); if (my !== token) return; return finish(stake * 2, 'x2 · ставка ' + fmt(stake)); } await wait(1700); if (my !== token) return; return finish(0, 'выпало x2 — ставки не было'); }
  if (stake <= 0) { await wait(1900); if (my !== token) return; return finish(0, 'выпал бонус «' + F[k].name + '» — ставки не было'); }
  sfx('pl-big', .7); await wait(1400); if (my !== token) return; S.state = 'bonus';
  const mult = await (k === 'tower' ? playTower : k === 'dice' ? playDice : playCards)(my, stake); if (my !== token || mult == null) return; await wait(2400); if (my !== token) return;
  finish(stake * mult, mult ? '«' + F[k].name + '» ' + xs(mult) + ' · ставка ' + fmt(stake) : 'бонус «' + F[k].name + '» — ставка ' + fmt(stake) + ' сгорела');
}

// ══ бонуси ══
const info = (t, v) => { el.infoT.textContent = t; el.infoV.textContent = v; if (LB) fitInfo(root.clientWidth, root.clientWidth < 760 && root.clientHeight > root.clientWidth); };
function setStage(name) {
  const rl = RULES[name]; el.rules.innerHTML = rl ? '<b>' + esc(F[name].name) + '</b>' + rl.map(t => '<p>' + esc(t) + '</p>').join('') : ''; el.rules.classList.toggle('show', !!rl); root.classList.toggle('bonus', !!rl); root.classList.toggle('cards', name === 'cards'); el.info.classList.toggle('show', !!rl); if (rl) info(F[name].name, FIRST[name]);
  st.name = name; if (S) S.door = null; st.hotDoor = -1; pgReset(); layout(true);
}
async function toStage(name, ready) { el.fade.classList.add('on'); await Promise.all([wait(380), ready]); const my = token; if (!S || !st) return; setStage(name); await wait(80); if (my !== token) return; el.fade.classList.remove('on'); await wait(380); }
function warmBonus() { if (G.KPS && G.KPS.load) G.KPS.load('dnd-deal'); }

// ── «Башня»: 6 поверхів, 3 двері, за одною бомба; забрати можна після будь-якого поверху ──
async function playTower(my, stake) {
  st.floors.forEach(f => { f.door = [0, 0, 0]; f.shake = [0, 0, 0]; f.what = [0, 0, 0]; f.done = 0; f.lit = 0; }); st.floorNow = 0; await toStage('tower'); if (my !== token) return null;
  return new Promise(res => {
    let fl = 0, mult = 0, busy = false;
    const upd = () => {
      st.floorNow = fl; info('Башня', mult ? xs(mult) + ' = ' + fmt(stake * mult) : 'первый этаж'); setCtrl(fl > 0 ? '<button class="s2-btn s2-go" type="button">Забрать ' + xs(mult) + '</button>' : '');
      if (fl > 0) el.ctrl.firstChild.onclick = () => { if (busy || my !== token) return; busy = true; S.door = null; st.hotDoor = -1; st.floorNow = -1; sfx('dnd-deal', .7); setCtrl(''); penguinReact(my, true); res(mult); };
      S.door = onDoor;
    };
    const onDoor = async pick => {
      if (busy || my !== token) return; busy = true; S.door = null; st.hotDoor = -1; el.cv.style.cursor = ''; setCtrl(''); const f = st.floors[fl], trap = R.pickTrap(); f.what = [0, 1, 2].map(i => i === trap ? 2 : 1);
      sfx('dnd-tick', .6); await tween(650, k => { f.shake[pick] = Math.sin(k * Math.PI * 5) * .07; }); if (my !== token) return res(null); f.shake[pick] = 0;
      sfx('ch-flip', .6); const open = t => 1 - Math.pow(1 - t, 3); await tween(420, k => { f.door[pick] = 1.8 * k; }, open); tween(420, k => { for (let i = 0; i < 3; i++) if (i !== pick) f.door[i] = 1.8 * k; }, open); if (my !== token) return res(null);
      if (pick === trap) { info('Башня', 'x0'); penguinReact(my, false); return res(0); }
      mult = TOWER[fl]; f.done = 1; fl++; info('Башня', xs(mult) + ' = ' + fmt(stake * mult));
      if (fl >= TOWER.length) { st.floorNow = -1; sfx('pl-win', .7); penguinReact(my, true); return res(mult); }
      await wait(800); if (my !== token) return res(null); busy = false; upd();
    };
    upd();
  });
}
// ── «Кубики»: один підкид; число й сам кидок пораховані до показу — щоб розставити цифри, а не підкручувати політ ──
async function playDice(my, stake) {
  const [a, b] = R.throwDice(), D = st.dice; let pr = null;
  await toStage('dice', R.prepRoll(a, b, soon).then(p => { pr = p; st.skin = 0; if (p) D.forEach((d, i) => { d.p = p.starts[i].p.slice(); d.q = p.starts[i].q.slice(); d.o = p.offs[i]; }); else D.forEach((d, i) => { d.p = [i ? .8 : -.8, R.DIE_UP, .3]; d.o = [0, 0, 0, 1]; d.q = R.dieQuat(i ? b : a); }); })); if (my !== token) return null;
  return new Promise(res => {
    info('Кубики', 'бросок'); setCtrl('<button class="s2-btn s2-go" type="button">Подбросить кубики</button>');
    el.ctrl.firstChild.onclick = async () => {
      setCtrl(''); if (my !== token) return; const mult = R.diceMult(a, b); if (pr) await bounce(pr, D); if (my !== token) return res(null);
      info('Кубики', mult ? xs(mult) + ' = ' + fmt(stake * mult) : 'x0'); if (mult) { if (a === b) sfx('pl-double', .7); else if (mult >= 5) sfx('pl-win', .7); } penguinReact(my, mult >= 4); res(mult);
    };
  });
}
async function bounce(pr, D) {
  const roll = pr.roll, U = R.DIE_UP; sfx('rl-whoosh', .4, 1.3); await tween(200, k => { const d = Math.sin(k * Math.PI * .5) * .25; st.skin = -d; D.forEach(m => { m.p[1] = U - d; }); });       // шкіра барабана «заряджається»
  const fr = roll.fr, N = fr.length, end = roll.bs.map(q => R.flatQ(q.q)); let dip = 0, last = 0;
  await tween(N / 60 * 1000 + 160, k => {
    const f = Math.min(N - 1, k * (N + 10)), over = Math.max(0, k * (N + 10) - (N - 1)) / 10, i0 = Math.min(N - 1, Math.floor(f)), i1 = Math.min(N - 1, i0 + 1), u = f - i0;
    D.forEach((m, d) => { const A = fr[i0][d], B = fr[i1][d]; for (let i = 0; i < 3; i++) m.p[i] = A[i] + (B[i] - A[i]) * u; m.q = R.qSlerp(A.slice(3), B.slice(3), u); if (over > 0) { const kk = Math.min(1, over); m.q = R.qSlerp(m.q, end[d], kk); m.p[1] += (U - m.p[1]) * kk; } });
    const e = roll.evs[i0] || { floor: 0, hit: 0 }, now = performance.now(), hj = Math.max(e.floor, e.hit); if (e.floor > .6) dip = Math.max(dip, Math.min(.14, e.floor * .02)); if (hj > 1.2 && now - last > 70) { last = now; sfx('pl-peg', Math.min(.7, .15 + hj * .05), .55 + Math.random() * .25); }
    dip *= .85; st.skin = (e.mem || 0) - dip;
  }, LIN); st.skin = 0; D.forEach((m, d) => { m.q = end[d]; m.p[1] = U; });
}
// ── «Выше-ниже»: «выше или равно» / «ниже или равно»; множники кроків перемножуються, максимум x10 — тоді бонус закінчується сам ──
const imgs = new Map(), cardImg = (r, s) => { const k = r + '_' + s; let p = imgs.get(k); if (!p) { p = okRes(fetch(DIR + 'cards/' + k + '.webp?v=' + V)).then(q => q.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'none' })); p.catch(() => imgs.delete(k)); imgs.set(k, p); } return p; };
function drawn(c) {                                            // проста намальована карта — поки справжня ще в дорозі
  const q = document.createElement('canvas'), x = q.getContext('2d'); q.width = 256; q.height = 512; x.fillStyle = '#f7f3ea'; x.fillRect(0, 0, 256, 512); x.scale(1, 512 / 368); x.fillStyle = c.s === 1 || c.s === 2 ? '#c4122a' : '#15151c'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const f of [0, 1]) { x.save(); if (f) { x.translate(256, 368); x.rotate(Math.PI); } x.font = '800 46px "Unbounded", sans-serif'; x.fillText(RANKS[c.r], 40, 40); x.font = '46px serif'; x.fillText(SUITS[c.s], 40, 88); x.restore(); } x.font = '150px serif'; x.fillText(SUITS[c.s], 128, 190); return q;
}
let layer = 0; function newCard(c, x, up) { const m = { x, y: 0, z: 0, ry: up ? 0 : Math.PI, rz: 0, s: 1, layer: layer = (layer + 1) % 6 }; if (c) face(m, c); st.cards.push(m); return m; }
function face(m, c) { const s = st, late = setTimeout(() => { if (!m.face && st === s) s.setCard(m.layer, drawn(c)); }, 350); cardImg(c.r, c.s).then(im => { clearTimeout(late); m.face = 1; if (st === s && s.cards.includes(m)) s.setCard(m.layer, im); }, () => {}); }
async function playCards(my, stake) {
  st.cards = []; st.rung = 0; let cur = R.firstCard(), step = 0, tot = 1, busy = false; const X0 = Scene.CARD.cur, X1 = Scene.CARD.next, trail = []; let mCur = newCard(cur, X0, true), mNext = newCard(null, X1, false);
  await toStage('cards', Promise.race([cardImg(cur.r, cur.s).catch(() => {}), wait(900)])); if (my !== token) return null;
  return new Promise(res => {
    const show = () => { st.rung = R.rung(tot); info('Выше-ниже', step ? xs(tot) + ' = ' + fmt(stake * tot) : 'первая карта'); };
    const offer = () => {
      const btn = (g, t) => { const o = R.odds(cur.r, g); return '<button class="s2-btn s2-go" type="button" data-g="' + g + '">' + t + ' ' + xs(o.m) + ' · ' + Math.round(o.p * 100) + '%</button>'; };
      setCtrl(btn('hi', 'Выше ▲') + btn('lo', 'Ниже ▼') + (step ? '<button class="s2-btn s2-ghost" type="button" data-take>Забрать ' + xs(tot) + '</button>' : '')); el.ctrl.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => guess(b.dataset.g); });
      const t = el.ctrl.querySelector('[data-take]'); if (t) t.onclick = () => { if (busy || my !== token) return; busy = true; setCtrl(''); sfx('dnd-deal', .7); penguinReact(my, true); res(tot); };
    };
    const guess = async g => {
      if (busy || my !== token) return; const gm = R.odds(cur.r, g).m; busy = true; setCtrl(''); sfx('dnd-tick', .6); const nx = R.nextCard(); face(mNext, nx);
      await tween(450, k => { mNext.y = Math.sin(k * Math.PI) * .25; }); if (my !== token) return res(null); sfx('ch-flip', .6); await tween(480, k => { mNext.ry = Math.PI * (1 - k); mNext.z = Math.sin(k * Math.PI) * .45; }); if (my !== token) return res(null); mNext.ry = 0; mNext.z = 0;
      await wait(500); if (my !== token) return res(null);
      if (!R.guessOk(g, cur.r, nx.r)) { tween(500, k => { mNext.rz = Math.sin(k * Math.PI * 4) * .08 * (1 - k); }); info('Выше-ниже', 'x0'); penguinReact(my, false); return res(0); }
      step++; tot = R.climb(tot, gm); show(); trail.unshift(mCur); const old = trail.length > 3 ? trail.pop() : null, from = trail.map(m => [m.x, m.s, m.z]), ox = old ? old.x : 0;      // розкрита стає поточною, попередня йде в ряд ліворуч (не більше трьох)
      await tween(450, k => { trail.forEach((m, i) => { m.x = from[i][0] + (-2.32 - i * .50 - from[i][0]) * k; m.s = from[i][1] + (.6 - from[i][1]) * k; m.z = from[i][2] + (-.03 * (i + 1) - from[i][2]) * k; }); mNext.x = X1 + (X0 - X1) * k; if (old) { old.s = Math.max(.01, .6 * (1 - k)); old.x = ox - .4 * k; } });
      if (old) st.cards.splice(st.cards.indexOf(old), 1); if (my !== token) return res(null); mCur = mNext; cur = nx;
      if (tot >= HL_MAX) { sfx('pl-win', .7); penguinReact(my, true); return res(HL_MAX); }
      mNext = newCard(null, 5.2, false); await tween(350, k => { mNext.x = 5.2 + (X1 - 5.2) * k; }); if (my !== token) return res(null); busy = false; offer();
    };
    show(); offer();
  });
}

// ══ підсумок ══
function finish(win, how) {
  if (!S) return; S.state = 'done'; S.win = win; setCtrl(''); const profit = win - S.bank, again = S.player;
  el.resK.innerHTML = win > 0 ? '<b>' + esc(S.player) + '</b> выигрывает' : '<b>' + esc(S.player) + '</b> — без выигрыша'; el.resV.textContent = win > 0 ? fmt(win) : '0'; el.resV.classList.toggle('lose', win <= 0);
  el.resS.textContent = how + (win > 0 ? ' · банк был ' + fmt(S.bank) + (profit >= 0 ? ' (+' + fmt(profit) + ')' : ' (−' + fmt(-profit) + ')') : '');
  el.resB.innerHTML = '<button class="s2-btn s2-go" type="button">Ещё спин</button><button class="s2-btn s2-ghost" type="button" onclick="startStake()">Другой игрок</button><button class="s2-btn s2-ghost" type="button" onclick="closeStakeOverlay()">Закрыть</button>'; el.resB.firstChild.onclick = () => G.startStake(again);
  el.result.classList.add('show'); if (win > S.bank) sfx('rl-win', .7); setPhase('idle');
  if (norm(S.player) !== lastAdded) { lastAdded = norm(S.player); try { if (typeof G.addWinner === 'function') G.addWinner(S.player); } catch (e) { console.warn('[stake2] addWinner', e); } }     // у переможці — один раз за гравця
}

// ══ старт і закриття ══
// кидає помилку { player }, якщо сцена не зібралась: host.js тоді відкриє старий режим із тим самим гравцем
export async function start(samePlayer) {
  dom(); clearTimeout(killT); const same = typeof samePlayer === 'string' && samePlayer; const sceneP = preload(); sceneP.catch(() => {});
  if (dlg.cancel && dlg.classList.contains('show')) dlg.cancel(); const choice = same ? { player: same } : await askPlayer(); if (!choice) { if (!visible()) sleep(); return; } if (!same) lastAdded = null;
  const my = ++token; if (!same) root.classList.remove('visible'); setPhase('racing'); let player = choice.player;
  if (choice.roll) {
    player = await pickPlayer(poolNow()); if (my !== token || !player) { setPhase('idle'); return; } const hint = document.getElementById('roulette-overlay-hint'); if (hint) hint.innerHTML = '🎉 Играет: <b>' + esc(player) + '</b>'; await wait(2000); if (my !== token) return; const hide = glob('hideRouletteOverlay'); if (typeof hide === 'function') hide();
  }
  want = true; let s; try { s = await sceneP; } catch (e) { if (my !== token) return; e.player = player; throw e; } if (my !== token || s.dead) return;
  tweens = []; el.result.classList.remove('show'); el.fade.classList.remove('on'); el.chat.innerHTML = ''; st.spinning = false; st.hit = -1; st.dim = 0; st.zoom = 0; st.floorNow = -1; H.k = H.to = 0; LB = null;
  let bank = BANK_DEF; try { bank = +localStorage.getItem(BANK_KEY) || BANK_DEF; } catch (e) {}
  S = { state: 'bet', player, bank, bets: { x2: 0, tower: 0, dice: 0, cards: 0 }, chip: bank >= 2000 ? 500 : 100, hit: null, win: 0, door: null, hitDim: null, lowres: S && S.lowres }; st.tk.forEach(t => { t.lift = 0; t.dim = 0; }); el.bin.value = bank; setPlayer(player);
  root.classList.add('visible'); renderBets(); setStage('main'); rot0 = null; lastT = 0; st.render(performance.now()); if (!raf) raf = requestAnimationFrame(frame);
}
const sleep = () => { clearTimeout(killT); killT = setTimeout(() => { if (!S && !visible() && dlg && !dlg.classList.contains('show')) dispose(); }, 240000); };      // чотири хвилини ніхто не грає — звільняємо відеопам'ять
export function close() {
  token++; want = false; S = null; tweens = []; if (raf) { cancelAnimationFrame(raf); raf = 0; } if (!root) return; if (dlg.cancel && dlg.classList.contains('show')) dlg.cancel(); dlg.classList.remove('show'); root.classList.remove('visible'); el.result.classList.remove('show'); setCtrl(''); if (st) { st.spinning = false; }
  if (glob('gameMode') === 'stake') setPhase('idle'); sleep();
}
// повідомлення гравця з чату — бульбашками біля картки «Играет»; клік копіює
export function chat(user, content) {
  if (!user) return; const k = CHATTERS.indexOf(user); if (k >= 0) CHATTERS.splice(k, 1); CHATTERS.push(user); if (CHATTERS.length > 300) CHATTERS.shift(); if (!S || !S.player || norm(user) !== norm(S.player) || !visible()) return;
  const m = document.createElement('div'), parse = glob('parseChatContent'); m.className = 's2-msg'; m.innerHTML = typeof parse === 'function' ? parse(String(content)) : esc(content); m.title = 'Нажми, чтобы скопировать';
  m.addEventListener('click', () => { if (String(getSelection()).trim()) return; if (navigator.clipboard) navigator.clipboard.writeText(String(content)).then(() => { m.classList.add('copied'); setTimeout(() => m.classList.remove('copied'), 1200); }, () => {}); });
  el.chat.appendChild(m); while (el.chat.children.length > 3) el.chat.firstElementChild.remove(); const fade = () => { if (m.matches(':hover')) return setTimeout(fade, 1000); m.classList.add('out'); setTimeout(() => m.remove(), 600); }; setTimeout(fade, 15000);
}
export const api = { get S() { return S; }, get R() { return st; }, WHEEL, bet, spin, setBank, TOWER, HL };
