// Чипи Гайс — керування: клавіші й мишка або джойстик і кнопки на екрані (#st #kn #bj #bd #bp). on() — чи зараз керуємо яйцем.
// Телефон: джойстик з'являється там, де торкнувся палець; праворуч (і з кнопки «Прыжок») — камера. Камера сама м'яко заходить за спину, коли її не чіпають.
export function createPad({ cv, touch, on, grabKey = false }) {
  const $ = i => document.getElementById(i), keys = {}, P = { yaw: 0, pit: .4, look: -1e9 }, { max, min, hypot, sin, cos, atan2, exp, PI } = Math; let tap = 0, sx = 0, sz = 0, qx = 0, qy = 0, want = grabKey && !touch, ours = false, letGo = () => {};
  const clear = () => { for (const k in keys) keys[k] = 0; tap = sx = sz = qx = qy = 0; letGo(); };
  // мишка: клік по грі бере її завжди; клавіша — лише якщо ми самі її відпустили (голосування) або ще не брали. Вийшов через Esc — чекаємо на клік
  const grab = () => { if (document.pointerLockElement === cv || !cv.requestPointerLock) return; try { const p = cv.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* браузер ще не дозволяє — візьмемо наступним кліком */ } };
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === cv) want = ours = false; else { want = ours; ours = false; } }); document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) clear(); });
  const turn = (dx, dy, k) => { P.yaw -= dx * k; P.pit = max(-.15, min(1.1, P.pit + dy * k * .75)); P.look = performance.now(); };
  addEventListener('keydown', e => { if (e.repeat) return; keys[e.code] = 1; if (!on()) return; if (want && !/^(Escape|Control|Alt|Meta|Tab|F\d)/.test(e.code) && !e.ctrlKey && !e.altKey && !e.metaKey) grab(); if (e.code === 'Space') { e.preventDefault(); tap |= 1; } if (e.code.startsWith('Shift')) tap |= 2; if (e.code === 'KeyE') tap |= 4; }); addEventListener('keyup', e => { keys[e.code] = 0; }); addEventListener('blur', clear);
  cv.addEventListener('mousedown', () => { if (touch || !on()) return; if (document.pointerLockElement !== cv) grab(); else tap |= 4; }); addEventListener('mousemove', e => { if (document.pointerLockElement === cv) turn(e.movementX, e.movementY, .0027); });
  if (touch) {
    let id = -1, lk = -1, lx = 0, ly = 0, ox = 0, oy = 0; const st = $('st'), kn = $('kn'), R = () => st.offsetWidth / 2 || 66;
    const put = () => { const r = R(); st.style.left = ox - r + 'px'; st.style.top = oy - r + 'px'; st.style.bottom = 'auto'; }, mv = t => { const r = R() * .82; let x = t.clientX - ox, y = t.clientY - oy, l = hypot(x, y); if (l > r * 1.35) { const k = 1 - r * 1.35 / l; ox += x * k; oy += y * k; put(); x = t.clientX - ox; y = t.clientY - oy; l = hypot(x, y); }      // палець поїхав далі — джойстик їде за ним
      const v = min(1, max(0, l / r - .14) / .56), d = l || 1; sx = x / d * v; sz = -y / d * v; const q = min(l, r) / d; kn.style.transform = `translate(${x * q}px,${y * q}px)`; }, free = () => { id = -1; sx = sz = 0; kn.style.transform = ''; st.style.left = st.style.top = st.style.bottom = ''; };
    addEventListener('touchstart', e => { if (on()) for (const t of e.changedTouches) { const b = t.target.closest && t.target.closest('button'); if (b && b.id !== 'bj') continue; if (!b && t.clientX < innerWidth * .45 && id < 0) { id = t.identifier; const r = R(); ox = max(r * .8, t.clientX); oy = min(innerHeight - r * .8, max(r * .8, t.clientY)); put(); mv(t); } else if (lk < 0) { lk = t.identifier; lx = t.clientX; ly = t.clientY; } } });
    addEventListener('touchmove', e => { if (!on()) return; e.preventDefault(); for (const t of e.changedTouches) { if (t.identifier === id) mv(t); else if (t.identifier === lk) { qx += t.clientX - lx; qy += t.clientY - ly; lx = t.clientX; ly = t.clientY; P.look = performance.now(); } } }, { passive: false });
    const up = e => { for (const t of e.changedTouches) { if (t.identifier === id) free(); if (t.identifier === lk) lk = -1; } if (!e.touches.length) { free(); lk = -1; keys.Space = 0; } }; addEventListener('touchend', up); addEventListener('touchcancel', up); letGo = () => { free(); lk = -1; };
    for (const [b, v] of [['bj', 1], ['bd', 2], ['bp', 4]]) { $(b).addEventListener('touchstart', e => { e.preventDefault(); tap |= v; if (v === 1) keys.Space = 1; }, { passive: false }); $(b).addEventListener('touchend', () => { if (v === 1) keys.Space = 0; }); }
  }
  // раз на кадр: e — своє яйце (або null). Пальцеву камеру згладжує; коли камеру не чіпають, веде її за спину тим швидше, чим швидше біжиш убік. Назустріч камері — не крутить
  P.step = (dt, e) => {
    if (qx || qy) { const k = 1 - exp(-dt / .025), x = qx * k, y = qy * k; qx = Math.abs(qx - x) < .05 ? 0 : qx - x; qy = Math.abs(qy - y) < .05 ? 0 : qy - y; const t = P.look; turn(x, y, 5 / max(innerWidth, innerHeight)); P.look = t; }
    if (!e || e.st > 1 || !touch && document.pointerLockElement === cv) return; const w = min(1, max(0, (performance.now() - P.look - 700) / 600)); if (w <= 0) return;
    const vx = e.vx - (e.gvx || 0), vz = e.vz - (e.gvz || 0), v = hypot(vx, vz); if (v < 1.5 || !(keys.KeyW || keys.ArrowUp || keys.KeyA || keys.KeyD || keys.ArrowLeft || keys.ArrowRight || sx || sz)) return; const d = atan2(-vx, -vz) - P.yaw; P.yaw += sin(d) * min(1, v / 7.5) * w * dt * (touch ? 1.5 : 1.2); P.pit += (.4 - P.pit) * min(1, dt * .8) * w;
  };
  // напрям у світі для одного такту
  P.key = () => { let x = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + sx, z = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + sz; const l = hypot(x, z); if (l > 1) { x /= l; z /= l; } const c = cos(P.yaw), s = sin(P.yaw), b = tap | (keys.Space ? 1 : 0); tap = 0; return { x: x * c - z * s, z: x * s + z * c, b }; };
  P.idle = () => { tap = 0; };
  // відпустити все: натиснуті клавіші, джойстик і мишку — щоб на голосуванні одразу був звичайний курсор, без Esc
  P.release = () => { clear(); if (document.pointerLockElement === cv) { ours = true; document.exitPointerLock(); } }; return P;
}
