/* view/controls.js — чим грає людина: миша й клавіатура або пальці. Про правила гри не знає: віддає натиснуті кнопки (біти Input, SPEC 9.5) і поворот прицілу.
   const K = createControls(el, { phone, onKey, onLock, nolock });
   щокадру:  const r = K.read(dt)    r.dYaw, r.dPitch — на скільки повернути приціл (рад), r.lookY, r.lookP — озирання (Alt або «око»), r.b, r.mv — стан кнопок
   щотакту:  const q = K.take()      { b, mv } для Input; короткі натискання між тактами не губляться: кожне доживає до найближчого такту
   K.prompt({ use, swap })           є що взяти чи відчинити → E діє, а не нахиляє; є зброя на землі → F міняє саме її
   K.zoom = k (0…1)                  у прицілі миша повільніша;   K.help = { slow, y, p, fire } — допомога телефону (рахує game.js)
   K.set(cfg)  K.show(назва, bool)  K.badge(назва, текст)  K.vibrate(мс)  K.lock()  K.locked  K.reset()  K.turn(бік)  K.destroy()
   onKey: 'map' 'bag' 'dot' 'esc' 'take' 'menu';   onLock(bool) — мишу захоплено чи відпущено. Перше Esc лише звільняє мишу. */
const { abs, min, max, sqrt, atan2, PI, exp, round, floor } = Math, cl = (v, a, b) => v < a ? a : v > b ? b : v, TAU = PI * 2;
export const BIT = { FIRE: 1, AIM: 2, SPRINT: 4, CROUCH: 8, PRONE: 16, JUMP: 32, RELOAD: 64, USE: 128, LEAN_L: 256, LEAN_R: 512, GRENADE: 1024, SMOKE: 2048, HEAL: 4096 };
export const packMv = (fwd, right) => { const m = min(1, sqrt(fwd * fwd + right * right)); if (m < .12) return 0; const a = round(atan2(right, fwd) / TAU * 64) & 63, s = m > .84 ? 3 : m > .5 ? 2 : 1; return a | s << 6; };
const SVG = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`, P = d => `<path d="${d}"/>`;
const ICON = {
  fire: '<g transform="rotate(42 12 12)"><path class="f" d="M8.700 10.200c0-3.600 1.700-6.500 3.300-8.200 1.600 1.700 3.300 4.600 3.300 8.200v1.300H8.700z"/><path d="M9 14.300h6v6.200H9zM8.200 22h7.600"/></g>', aim: '<circle cx="12" cy="12" r="8.400"/><circle class="f" cx="12" cy="12" r="1.700"/>' + P('M12 1.800v4M12 18.200v4M1.800 12h4M18.200 12h4'),
  jump: P('M12 19.500V5.500M6 11l6-6 6 6'), vault: P('M3 20.500h6.500v-7H20M20 13.500v7') + P('M5 8.500c4-5 9.500-5 13.500-.500M18.800 3.800v4.500h-4.500'), crouch: '<circle class="f" cx="14.500" cy="5" r="2.300"/>' + P('M13 9.500 7.500 12.500l5 3-1.500 5M9.500 14 5 20.500'), prone: '<circle class="f" cx="19" cy="13.500" r="2.300"/>' + P('M15.500 15 4 17.500M9.500 16.500 12.500 20M2.500 20.500h19'),
  reload: P('M19.500 12a7.500 7.500 0 1 1-2.400-5.500M18 2.800v4.200h-4.200') + P('M10 9.200h4v6l-1 1.200h-3z'), grenade: '<circle cx="11.500" cy="14.500" r="6"/>' + P('M9.500 8.500v-3h4v3M13.500 6.200l4.500 1.300-1.500 4.500'), smoke: P('M9 10.500h6v10H9zM10.500 10.500v-3h3v3') + P('M5 6.500a2.300 2.300 0 0 1 2-3.500 3.200 3.200 0 0 1 5.500-.300 2.800 2.800 0 0 1 4.700 1.500 2 2 0 0 1 1 3'),
  fists: P('M5 10.500V8.200a1.900 1.900 0 0 1 3.800 0v2.300M8.800 8V6.400a1.900 1.900 0 0 1 3.800 0v3.800M12.600 7.200a1.900 1.900 0 0 1 3.800 0v3M16.400 8.700a1.700 1.700 0 0 1 3.400 0v5.200c0 4-2.700 6.800-6.700 6.800h-1.500c-3.900 0-6.600-2.700-6.600-6.400v-1.900a1.800 1.800 0 0 1 1.800-1.800h5a1.800 1.800 0 0 1 0 3.600H9.600'),
  heal: P('M9 3.500h6V9h5.500v6H15v5.500H9V15H3.500V9H9z'), eye: P('M2.500 12S6 5.800 12 5.800 21.500 12 21.500 12 18 18.200 12 18.200 2.500 12 2.500 12z') + '<circle class="f" cx="12" cy="12" r="2.700"/>', menu: P('M4 7h16M4 12h16M4 17h16'), swap: P('M4 8.500h14.500M14.500 4.500l4 4-4 4M20 15.500H5.500M9.500 11.500l-4 4 4 4') };
/* кнопки телефону: [назва, біт, підпис для озвучення]  місця — у hud.css (.tb-…) */
const TB = [['fire', 1, 'Огонь'], ['fire2', 1, 'Огонь'], ['aim', 2, 'Прицел'], ['jump', 32, 'Прыжок'], ['crouch', 0, 'Присесть'], ['reload', 64, 'Перезарядка'], ['grenade', 1024, 'Граната'], ['smoke', 2048, 'Дым'], ['heal', 4096, 'Лечение'], ['fists', 0, 'Убрать оружие'], ['swap', 0, 'Сменить оружие'], ['eye', 0, 'Осмотреться'], ['menu', 0, 'Меню']];
const MOVE = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 's', ShiftRight: 's' };
const OWN = new Set([...Object.keys(MOVE), 'KeyC', 'KeyZ', 'Space', 'KeyR', 'KeyF', 'KeyE', 'KeyQ', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyG', 'KeyT', 'KeyH', 'KeyX', 'AltLeft', 'AltRight', 'KeyM', 'Tab', 'KeyV']);

export function createControls(el, { phone = false, onKey = () => {}, onLock = () => {}, onWheel = () => {}, nolock = false } = {}) {
  const off = [], on = (t, e, f, o) => { t.addEventListener(e, f, o); off.push(() => t.removeEventListener(e, f, o)); };
  const cfg = { sens: 1, adsSens: 1, invert: false, aimToggle: false, sprintToggle: false, vibro: true, touchSens: 1, left: false };
  const R = { b: 0, mv: 0, dYaw: 0, dPitch: 0, lookY: 0, lookP: 0 }, Q = { b: 0, mv: 0 }, held = new Set(), slots = [], help = { slow: 1, y: 0, p: 0, fire: false };
  let latch = 0, crouch = false, prone = false, aim = false, sprint = false, mb = 0, dx = 0, dy = 0, fx = 0, fy = 0, lookY = 0, lookP = 0, free = false, eKind = '', use = false, swap = false, locked = false, active = false, side = 0, zoom = 1, slotGap = 0, lastMx = 0, skip = 0;
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || ''), press = b => { latch |= b; }, stand = () => { const w = crouch || prone; crouch = prone = false; return w; };
  const setSlot = n => { if (slots.length < 3) slots.push(n); };

  // ── клавіатура (коди клавіш: розкладка не важлива) ──
  on(window, 'keydown', e => {
    if (e.ctrlKey || e.metaKey || typing(e)) return; const c = e.code; if (c === 'Escape') { if (!e.repeat) onKey('esc'); return; } if (!active || !OWN.has(c)) return; e.preventDefault(); if (e.repeat) return; held.add(c);
    switch (c) {
      case 'KeyC': if (prone) { prone = false; crouch = true; } else crouch = !crouch; break;
      case 'KeyZ': prone = !prone; crouch = false; break;
      case 'Space': press(BIT.JUMP); stand(); break;
      case 'KeyR': press(BIT.RELOAD); break;
      case 'KeyF': if (swap) onKey('take'); else setSlot(4); break;
      case 'KeyE': eKind = use ? 'use' : 'lean'; if (use) { press(BIT.USE); onKey('use'); } break;
      case 'Digit1': case 'Digit2': case 'Digit3': setSlot(+c[5]); break;
      case 'KeyX': setSlot(5); break;                                              // ніж; ще раз — назад зброя (рахує core/guns.js)
      case 'KeyG': press(BIT.GRENADE); break; case 'KeyT': press(BIT.SMOKE); break;
      case 'KeyH': case 'Digit4': press(BIT.HEAL); break;
      case 'KeyM': onKey('map'); break; case 'Tab': onKey('bag'); break; case 'KeyV': onKey('dot'); break;
      case 'ShiftLeft': case 'ShiftRight': if (cfg.sprintToggle) sprint = !sprint; break;
    }
  });
  on(window, 'keyup', e => { if (e.code === 'KeyE') eKind = ''; if (e.code.startsWith('Alt')) e.preventDefault(); held.delete(e.code); });
  const clear = () => { held.clear(); mb = 0; eKind = ''; free = false; help.fire = false; for (const k in F) F[k] = null; S.id = L.id = E.id = null; S.x = S.y = 0; S.run = false; S.lock = false; aim = aim && cfg.aimToggle; if (tl) paint(); };
  on(window, 'blur', () => clear()); on(document, 'visibilitychange', () => { if (document.hidden) clear(); });

  // ── миша ──
  /* active вмикає лише бій (game.js play): на карті згори миша — звичайний курсор, клік по клітинці її не забирає */
  const isLock = () => nolock || document.pointerLockElement === el;
  let wantT = 0; const lock = () => { if (phone || nolock || isLock() || !active) return; const t0 = performance.now(); clearTimeout(wantT);
    const go = () => { if (isLock() || !active) return; let p; try { p = el.requestPointerLock({ unadjustedMovement: true }); } catch { try { p = el.requestPointerLock(); } catch { /* немає */ } } if (p && p.catch) p.catch(err => { if (isLock()) return; if (err && err.name === 'NotSupportedError') { try { const r = el.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch { /* ок */ } } else if (performance.now() - t0 < 1700) wantT = setTimeout(go, 220); else onLock(false, true); }); else if (!p) wantT = setTimeout(() => { if (!isLock()) onLock(false, true); }, 1700); }; go(); };   // після Esc браузер не віддає мишу ще ~1,3 с — пробуємо ще
  if (!phone) {
    on(document, 'pointerlockchange', () => { const l = isLock(); if (l === locked) return; locked = l; skip = 2; if (!l) clear(); onLock(l); }); if (nolock) locked = true;
    on(el, 'mousedown', e => { if (!active) return; if (!isLock()) { if (e.target.closest && e.target.closest('button,input,a,[data-ui]')) return; lock(); return; } e.preventDefault(); if (e.button === 0) { mb |= 1; press(BIT.FIRE); } if (e.button === 2) { if (cfg.aimToggle) aim = !aim; else mb |= 2; press(cfg.aimToggle ? 0 : BIT.AIM); } });
    on(window, 'mouseup', e => { if (e.button === 0) mb &= ~1; if (e.button === 2) mb &= ~2; });
    on(window, 'mousemove', e => { if (!active || !isLock()) return; if (skip > 0) { skip--; return; } const mx = e.movementX || 0, my = e.movementY || 0; if (abs(mx) > 260 && abs(mx) > 6 * abs(lastMx) + 60) { lastMx = mx; return; } lastMx = mx; if (held.has('AltLeft') || held.has('AltRight')) { fx += mx; fy += my; } else { dx += mx; dy += my; } });   // відомий збій Chrome: поодинокий стрибок на пів екрана — пропускаємо
    on(el, 'contextmenu', e => e.preventDefault()); let wh = 0, whT = 0; on(window, 'wheel', e => { if (!active || !isLock()) return; e.preventDefault(); const d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode ? 300 : 1); if (wh * d < 0 || e.timeStamp - whT > 400) wh = 0; whT = e.timeStamp; wh += d; if (abs(wh) >= 50) { onWheel(wh < 0 ? 1 : -1); wh = 0; } }, { passive: false });      // одна засічка колеса — один крок
  }

  // ── пальці ──
  const F = {}, S = { id: null, x0: 0, y0: 0, x: 0, y: 0, run: false, lock: false, t: 0 }, L = { id: null, x: 0, y: 0 }, E = { id: null, x: 0, y: 0 }; let tl = null, stick = null, knob = null, B = {}, qx = 0, qy = 0, moving = 0, crT = 0, lW = 812;
  const at = e => { const w = innerWidth, h = innerHeight, x = e.clientX - w / 2, y = e.clientY - h / 2; return side ? { x: side * y + h / 2, y: -side * x + w / 2, w: h, h: w } : { x: e.clientX, y: e.clientY, w, h }; };   // точка в осях гри, навіть коли всю гру намальовано боком
  function paint() { if (!tl) return; for (const k in B) B[k].classList.toggle('on', F[k] != null || (k === 'crouch' && (crouch || prone)) || (k === 'aim' && aim) || (k === 'eye' && E.id !== null)); B.crouch.classList.toggle('pr', prone); stick.classList.toggle('on', S.id !== null || S.lock); stick.classList.toggle('run', S.run || S.lock); }
  if (phone) {
    tl = document.createElement('div'); tl.className = 'touch'; tl.innerHTML = '<div class="tb-stick"><i></i><b></b></div>' + TB.map(([k, , t]) => `<button class="tb tb-${k}" data-k="${k}" aria-label="${t}" type="button">${k === 'crouch' ? '<u>' + SVG(ICON.crouch) + '</u><s>' + SVG(ICON.prone) + '</s>' : k === 'jump' ? '<u>' + SVG(ICON.jump) + '</u><s>' + SVG(ICON.vault) + '</s>' : SVG(ICON[k === 'fire2' ? 'fire' : k])}<em></em></button>`).join(''); tl.hidden = true; el.append(tl);
    stick = tl.querySelector('.tb-stick'); knob = stick.querySelector('i'); for (const b of tl.querySelectorAll('.tb')) B[b.dataset.k] = b;
    const look = (o, p) => { const gx = p.x - o.x, gy = p.y - o.y; o.x = p.x; o.y = p.y; lW = p.w; return [gx, gy]; };
    on(tl, 'pointerdown', e => {
      if (!active) return; e.preventDefault(); const p = at(e), k = e.target.closest('.tb')?.dataset.k; try { tl.setPointerCapture(e.pointerId); } catch { /* ок */ }
      if (k) { if (k === 'menu') { onKey('menu'); return; } if (k === 'swap') { if (swap) onKey('take'); else setSlot(4); K.vibrate(8); return; } if (k === 'fists') { setSlot(5); K.vibrate(8); return; } F[k] = e.pointerId; const t = TB.find(q => q[0] === k); if (t[1]) press(t[1]); if (S.lock && /^(fire2?|aim|grenade|smoke|heal|reload|crouch)$/.test(k)) S.lock = S.run = false; if (k === 'jump') stand(); if (k === 'aim') { if (cfg.aimToggle) { aim = !aim; latch &= ~BIT.AIM; } }
        if (k === 'crouch') { crT = performance.now(); } if (k === 'fire') { L.id2 = e.pointerId; L.x2 = p.x; L.y2 = p.y; } if (k === 'eye') { E.id = e.pointerId; E.x = p.x; E.y = p.y; } K.vibrate(6); paint(); return; }
      const left = cfg.left ? p.x > p.w * .6 : p.x < p.w * .4; if (left && S.id === null) { S.id = e.pointerId; S.x0 = cl(p.x, p.h * .13, p.w - p.h * .13); S.y0 = cl(p.y, p.h * .13, p.h * .87); S.x = S.y = 0; S.lock = false; S.run = false; S.t = 0; stick.style.left = S.x0 + 'px'; stick.style.top = S.y0 + 'px'; knob.style.transform = ''; paint(); } else if (!left && L.id === null) { L.id = e.pointerId; L.x = p.x; L.y = p.y; }
    });
    on(tl, 'pointermove', e => {
      const id = e.pointerId, p = at(e); if (id === S.id) { const r = p.h * .11; let x = (p.x - S.x0) / r, y = (p.y - S.y0) / r; const l = sqrt(x * x + y * y); if (l > 1) { x /= l; y /= l; if (l > 1.6) { S.x0 = p.x - x * r * 1.6; S.y0 = p.y - y * r * 1.6; stick.style.left = S.x0 + 'px'; stick.style.top = S.y0 + 'px'; } } S.x = x; S.y = y; const run = y < -.80 && abs(x) < .55 && l > .92; if (run !== S.run) { S.run = run; S.t = 0; paint(); } knob.style.transform = `translate(${(x * r).toFixed(1)}px,${(y * r).toFixed(1)}px)`; return; }
      let g = null; if (id === L.id) g = look(L, p); else if (id === L.id2) { g = [p.x - L.x2, p.y - L.y2]; L.x2 = p.x; L.y2 = p.y; lW = p.w; } if (g) { qx += g[0]; qy += g[1]; moving = .12; return; } if (id === E.id) { g = look(E, p); fx += g[0] * 2.4; fy += g[1] * 2.4; }
    });
    const end = e => { const id = e.pointerId; if (id === S.id) { S.id = null; S.x = S.y = 0; if (!S.lock) S.run = false; } if (id === L.id) L.id = null; if (id === L.id2) L.id2 = null; if (id === E.id) E.id = null; for (const k in F) if (F[k] === id) { F[k] = null; if (k === 'crouch' && e.type === 'pointerup') { if (performance.now() - crT < 350) { if (prone) { prone = false; crouch = true; } else crouch = !crouch; } } } paint(); };
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) on(tl, n, end); on(tl, 'contextmenu', e => e.preventDefault()); on(tl, 'touchstart', e => e.preventDefault(), { passive: false }); on(tl, 'touchmove', e => e.preventDefault(), { passive: false });
  }

  function bits() {
    let b = 0, f = 0, r = 0; const h = c => held.has(c), ax = h('KeyW') || h('ArrowUp'); if (active) {
      f = (ax ? 1 : 0) - (h('KeyS') || h('ArrowDown') ? 1 : 0); r = (h('KeyD') || h('ArrowRight') ? 1 : 0) - (h('KeyA') || h('ArrowLeft') ? 1 : 0); if (S.id !== null) { f = -S.y; r = S.x; } else if (S.lock) { f = 1; r = 0; }
      if (mb & 1 || F.fire != null || F.fire2 != null || help.fire) b |= BIT.FIRE; if (mb & 2 || aim || (F.aim != null && !cfg.aimToggle)) b |= BIT.AIM; if ((h('ShiftLeft') || h('ShiftRight')) && !cfg.sprintToggle || sprint && f > 0 || S.run || S.lock) b |= BIT.SPRINT; if (sprint && f <= 0) sprint = false;
      if (crouch) b |= BIT.CROUCH; if (prone) b |= BIT.PRONE; if (h('KeyQ')) b |= BIT.LEAN_L; if (h('KeyE') && eKind === 'lean') b |= BIT.LEAN_R; if (h('KeyE') && eKind === 'use') b |= BIT.USE; if (h('KeyG') || F.grenade != null) b |= BIT.GRENADE; if (h('KeyT') || F.smoke != null) b |= BIT.SMOKE;
      if (h('Space') || F.jump != null) b |= BIT.JUMP; if (h('KeyR') || F.reload != null) b |= BIT.RELOAD; if (h('KeyH') || h('Digit4') || F.heal != null) b |= BIT.HEAL; if (help.lean) b |= help.lean < 0 ? BIT.LEAN_L : BIT.LEAN_R; }
    R.b = b; R.mv = packMv(f, r); R.fwd = f; R.right = r; return b;
  }
  const K = {
    R, help, read(dt) {
      let y = 0, p = 0; if (phone) {
        if (S.run && !S.lock && S.id !== null) { S.t += dt; if (S.t > .5) { S.lock = true; K.vibrate(14); paint(); } } if (F.crouch != null && !prone && performance.now() - crT > 350) { prone = true; crouch = false; K.vibrate(14); paint(); }
        const k = 1 - exp(-dt / .016), gx = qx * k, gy = qy * k, d = 110 * PI / 180 / (lW / 2) * cfg.touchSens * zoom * help.slow; qx -= gx; qy -= gy; y = -gx * d; p = -gy * d * .85; moving = max(0, moving - dt); if (moving > 0 && help.slow < 1) { y += help.y * dt; p += help.p * dt; } fx *= 1; }
      else { const d = .0022 * cfg.sens * zoom; y = -dx * d; p = -dy * d; dx = dy = 0; }
      R.dYaw = y; R.dPitch = cfg.invert ? -p : p; free = held.has('AltLeft') || held.has('AltRight') || E.id !== null; const fd = .0026; lookY = cl(lookY - fx * fd, -1.75, 1.75); lookP = cl(lookP - fy * fd, -.75, .75); fx = fy = 0; if (!free) { const e = exp(-dt / .07); lookY *= e; lookP *= e; if (abs(lookY) < 1e-4) lookY = 0; if (abs(lookP) < 1e-4) lookP = 0; } R.lookY = lookY; R.lookP = lookP; bits(); return R; },
    take() { let b = bits() | latch; latch = 0; if (slotGap > 0) slotGap--; else if (slots.length) { b |= slots.shift() << 13; slotGap = 1; } Q.b = b; Q.mv = R.mv; return Q; },
    prompt(o) { use = !!o.use; swap = !!o.swap; }, set(o) { Object.assign(cfg, o); if (!cfg.aimToggle) aim = false; if (tl) tl.classList.toggle('lefty', !!cfg.left); }, cfg,
    show(k, v) { const b = B[k]; if (b && b.hidden === !!v) b.hidden = !v; }, mark(k, v) { const b = B[k]; if (b && b.classList.contains('hot') !== !!v) b.classList.toggle('hot', !!v); }, badge(k, t) { const b = B[k]; if (b && b._t !== t) { b._t = t; b.lastElementChild.textContent = t; } },
    vibrate(ms) { if (cfg.vibro && phone && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* ок */ } }, lock, unlock() { clearTimeout(wantT); if (document.pointerLockElement === el) document.exitPointerLock(); },
    get locked() { return phone || isLock(); }, get touching() { return moving > 0; }, get free() { return free; }, get any() { return held.size > 0 || mb > 0 || S.id !== null || L.id !== null || dx !== 0 || dy !== 0; }, get zoom() { return zoom; }, set zoom(v) { zoom = v; },
    get active() { return active; }, set active(v) { if (active === v) return; active = v; clear(); latch = 0; dx = dy = fx = fy = qx = qy = 0; if (tl) tl.hidden = !v; },
    stance(n) { crouch = n === 1; prone = n === 2; paint(); }, reset() { crouch = prone = aim = sprint = false; latch = 0; slots.length = 0; lookY = lookP = 0; clear(); }, turn(s) { side = s; }, look(y, p) { dx -= y / .0022; dy -= p / .0022; },
    destroy() { clearTimeout(wantT); off.forEach(f => f()); if (tl) tl.remove(); K.unlock(); } };
  if (tl) paint(); return K;
}
