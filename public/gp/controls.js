/* ══════════════════════════════════════════════════════════════
   controls.js — чим їде людина: клавіатура, геймпад, телефон. Про фізику нічого не знає: віддає «сирі» бажання, решту робить D.assist.

   createControls({ el: { arrows, wheel, brake, gas, boost }, onKey, onTilt }) → { raw, read(dt), src, back, rumble(), clear(), destroy(), mode(m), tilt }
     raw = { steer −1…1 (> 0 — ліворуч; клавіші й стрілки дають рівно −1, 0, 1), thr, brk 0…1, ers, reset };  read() викликати щокадру
     mode('tilt' | 'wheel' | 'arrows') — чим кермує телефон
       tilt    — повертаєш телефон, як кермо (датчик нахилу). tilt.ask() — попросити дозвіл (iPhone: лише у відповідь на дотик), tilt.state: 'off' | 'ask' | 'on' | 'none',
                 tilt.sens 0…1 — чутливість, tilt.level() — «оце рівно», tilt.a — кут зараз, рад
       wheel   — кермо на екрані: береш пальцем і крутиш;  arrows — дві кнопки
     Педалі: натиснув — на повну; зведеш палець до нижнього краю — слабше. Кнопка бусту на екрані сама й газує: двома кнопками одним пальцем не натиснеш.
     onKey('cam' | 'set' | 'next' | 'prev') — кнопки, що не стосуються машини;  back — тримають «озирнутись»
   ══════════════════════════════════════════════════════════════ */
const { min, max, abs, sign, PI } = Math, cl = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - 2 * PI * Math.round(a / 2 / PI);
const KEYS = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'g', KeyW: 'g', ArrowDown: 'b', KeyS: 'b', Space: 'e', ShiftLeft: 'e', ShiftRight: 'e', KeyQ: 'q', KeyB: 'q' }, ONCE = { KeyC: 'cam', KeyR: 'reset', Escape: 'set' };
const LOCK = 1.9;                                                             // рад: скільки крутити екранне кермо до упору

export function createControls({ el, onKey = () => {}, onTilt = () => {} }) {
  const raw = { steer: 0, thr: 0, brk: 0, ers: 0, reset: 0 }, held = new Set(), off = [], on = (t, e, f, o) => { t.addEventListener(e, f, o); off.push(() => t.removeEventListener(e, f, o)); }, act = k => { if (k === 'reset') raw.reset = 1; else onKey(k); }; let src = 'key', back = false, md = 'arrows', side = 0, held90 = 0;                      // side: гру намальовано боком: 1 — верх телефона ліворуч, −1 — праворуч
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '');
  on(window, 'keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey || (typing(e) && e.code !== 'Escape')) return; if (KEYS[e.code]) { if (e.target.tagName !== 'BUTTON' || e.code !== 'Space') e.preventDefault(); if (!e.repeat) { const k = KEYS[e.code]; if (k === 'l') onKey('prev'); else if (k === 'r') onKey('next'); } held.add(e.code); src = 'key'; } else if (ONCE[e.code] && !e.repeat) act(ONCE[e.code]); });
  on(window, 'keyup', e => held.delete(e.code)); const clear = () => { held.clear(); for (const k in P) P[k] = null; wa = 0; raw.steer = raw.thr = raw.brk = raw.ers = 0; paint(); }; on(window, 'blur', () => clear()); on(document, 'visibilitychange', () => { if (document.hidden) clear(); });

  // ── пальці: який палець що тримає і наскільки натиснуто ──
  const P = { arrows: null, wheel: null, brake: null, gas: null, boost: null }, F = { brake: 0, gas: 0 }; let ar = 0, wa = 0, w0 = 0, shown = '';
  // точка всередині елемента в його власних осях (від лівого верхнього кута), навіть коли всю гру повернуто
  const at = (e, q) => { const b = q.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2, w = side ? b.height : b.width, h = side ? b.width : b.height; return { x: (side ? side * y : x), y: (side ? -side * x : y), w, h }; };
  const aim = e => { ar = at(e, el.arrows).x < 0 ? 1 : -1; };
  const ang = e => { const b = at(e, el.wheel); return Math.atan2(b.x, -b.y); };
  const foot = k => e => { const b = at(e, el[k]); F[k] = cl(0.25 + 0.75 * (b.h / 2 - b.y) / (b.h * 0.55), 0.25, 1); };
  function paint() {
    const s = [P.arrows !== null ? ar : 0, P.brake !== null ? F.brake.toFixed(2) : 0, P.gas !== null ? F.gas.toFixed(2) : 0, P.boost !== null, wa.toFixed(2)].join(); if (s === shown) return; shown = s;
    el.arrows.classList.toggle('l', P.arrows !== null && ar > 0); el.arrows.classList.toggle('r', P.arrows !== null && ar < 0); for (const k of ['brake', 'gas']) { el[k].classList.toggle('on', P[k] !== null); el[k].style.setProperty('--f', P[k] !== null ? F[k].toFixed(2) : 0); } el.boost.classList.toggle('on', P.boost !== null); el.wheel.style.setProperty('--a', (-wa).toFixed(3) + 'rad');
  }
  const pad = (k, down, move) => { const q = el[k]; on(q, 'pointerdown', e => { e.preventDefault(); P[k] = e.pointerId; src = 'touch'; try { q.setPointerCapture(e.pointerId); } catch (x) { /* ок */ } if (down) down(e); paint(); }); if (move) on(q, 'pointermove', e => { if (P[k] === e.pointerId) { move(e); paint(); } }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) on(q, n, e => { if (P[k] === e.pointerId) { P[k] = null; paint(); } }); on(q, 'contextmenu', e => e.preventDefault()); on(q, 'touchstart', e => e.preventDefault(), { passive: false }); };
  pad('arrows', aim, aim); pad('wheel', e => { w0 = ang(e); }, e => { const a = ang(e); wa = cl(wa - wrap(a - w0), -LOCK, LOCK); w0 = a; }); pad('brake', foot('brake'), foot('brake')); pad('gas', foot('gas'), foot('gas')); pad('boost');

  // ── нахил: де «верх» відносно екрана. Рахуємо з кутів beta і gamma (вони однакові на iPhone й Android), тому нахил на себе чи від себе не заважає ──
  const DO = window.DeviceOrientationEvent, tilt = { state: !DO ? 'none' : typeof DO.requestPermission === 'function' ? 'ask' : 'off', sens: 0.5, zero: 0, a: 0, at: 0,
    level() { tilt.zero = cl(tilt.raw || 0, -0.6, 0.6); }, raw: 0,
    ask() { if (tilt.state !== 'ask') { listen(); return Promise.resolve(tilt.state); } return DO.requestPermission().then(r => { if (r !== 'granted') set('none'); else if (tilt.state === 'ask') { tilt.state = 'off'; wait(); listen(); onTilt('off'); } return tilt.state; }).catch(() => tilt.state); } };
  const set = s => { if (tilt.state !== s) { tilt.state = s; onTilt(s); } }; let hears = false;
  const turn = e => {
    if (e.beta == null || e.gamma == null) return; const b = e.beta * PI / 180, g = e.gamma * PI / 180, ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), o = held90 ? held90 * PI / 2 : (typeof window.orientation === 'number' ? window.orientation : screen.orientation ? screen.orientation.angle : 0) * PI / 180;
    tilt.up = ux;
    tilt.raw = Math.asin(cl(ux * Math.cos(o) - uy * Math.sin(o), -1, 1)); tilt.at = performance.now(); set('on');
  };
  const wait = () => setTimeout(() => { if (tilt.state === 'off') set('none'); }, 2500);                                     // датчика немає — подій не буде
  function listen() { if (hears || !DO || tilt.state === 'none') return; hears = true; on(window, 'deviceorientation', turn); if (tilt.state === 'off') wait(); }   // Android шле нахил і без дозволу, iPhone мовчить, доки не дозволять
  function lean() { const full = 0.72 - 0.44 * tilt.sens, a = tilt.raw - tilt.zero, m = abs(a) - 0.022; tilt.a = a; return m <= 0 ? 0 : sign(a) * min(1, (m / (full - 0.022)) ** 1.12); }                      // повне кермо: 41° … 16°, звичайно — 29°

  // ── геймпад (стандартна розкладка): лівий стік, RT — газ, LT — гальмо, A — буст, B — на дорогу, Y — камера, LB/RB — озирнутись ──
  const was = []; let pd = null;
  function pads() {
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p && p.connected && p.mapping === 'standard') : null; pd = g; if (!g) return null; const v = k => g.buttons[k] ? g.buttons[k].value : 0, x = g.axes[0] || 0, dz = 0.07, dp = (v(14) > 0.5) - (v(15) > 0.5), o = { steer: dp || (abs(x) < dz ? 0 : -sign(x) * ((abs(x) - dz) / (1 - dz)) ** 1.4), thr: v(7), brk: v(6), ers: v(0) > 0.5, back: v(4) > 0.5 || v(5) > 0.5 };
    for (const [k, a] of [[1, 'reset'], [3, 'cam'], [9, 'set'], [14, 'prev'], [15, 'next']]) { const p = v(k) > 0.5; if (p && !was[k]) act(a); was[k] = p; } if (o.steer || o.thr > 0.05 || o.brk > 0.05) src = 'pad'; return o;
  }
  function read(dt = 1 / 60) {
    const d = c => [...held].some(k => KEYS[k] === c), g = pads(), k = d('l') - d('r'); if (P.wheel === null && wa) { wa *= Math.exp(-dt / 0.055); if (abs(wa) < 0.01) wa = 0; paint(); }   // відпустив — кермо саме стає рівно
    let t = 0; if (md === 'tilt') { if (tilt.state === 'on' && performance.now() - tilt.at < 1500) t = lean(); } else if (md === 'wheel') t = cl(wa / LOCK, -1, 1); if (P.arrows !== null) t = ar;
    raw.steer = k || (g && g.steer ? cl(g.steer, -1, 1) : t); raw.thr = max(d('g') ? 1 : 0, P.gas !== null ? F.gas : 0, P.boost !== null ? 1 : 0, g ? g.thr : 0); raw.brk = max(d('b') ? 1 : 0, P.brake !== null ? F.brake : 0, g ? g.brk : 0); raw.ers = d('e') || P.boost !== null || (g && g.ers) ? 1 : 0; back = d('q') || !!(g && g.back); return raw;
  }
  const rumble = (p, ms = 120) => { try { if (src === 'pad' && pd && pd.vibrationActuator) pd.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: min(1, p), weakMagnitude: min(1, p * 0.7) }); else if (src === 'touch' && navigator.vibrate) navigator.vibrate(ms * 0.5); } catch (e) { /* ок */ } };
  return { raw, read, rumble, clear, tilt, turn(s, h) { side = s; held90 = h; }, mode(m) { md = m; if (m === 'tilt') listen(); P.arrows = P.wheel = null; wa = 0; paint(); }, get steerBy() { return md; }, get src() { return src; }, get back() { return back; }, destroy() { off.forEach(f => f()); } };
}
