// Egg Guys 2 — звук: готові згенеровані файли public/sfx/eg-*.mp3. Далекі події тихіші й збоку, однакові підряд не накладаються, разом — не більше 14.
const FILES = { jump: ['jump'], dive: ['dive'], bump: ['bump1', 'bump2'], hit: ['hit1', 'hit2'], shove: ['shove1', 'shove2'], knock: ['knock'], tile: ['tile1', 'tile2'], drop: ['drop1', 'drop2'], door: ['door1', 'door2'], beep: ['beep'], go: ['go'], good: ['good'], bad: ['bad'], tick: ['tick'], pick: ['pick'] };
const LOUD = 2.1, GAP = { jump: 90, dive: 110, bump: 130, hit: 140, shove: 160, knock: 160, tile: 80, drop: 140, door: 110 }, FAR = 26;
// подія гри → [звук, гучність, швидкість]
const MAP = { jump: ['jump', .32], dive: ['dive', .4], land: ['bump', .16, 1.25], belly: ['bump', .3], bonk: ['hit', .75], kick: ['bump', .7, .85], bump: ['bump', .35], push: ['shove', .6], pad: ['jump', .7, .75], door: ['door', .75], tile: ['tile', .4], seg: ['knock', .7, .8], climb: ['jump', .25, 1.3], splash: ['drop', .7], check: ['go', .3, 1.3] };
export function createSound(key = 'eggs2-sound') {
  let ctx = null, out = null, muted = false, live = 0, loaded = false; const buf = new Map(), last = {}, was = []; try { muted = localStorage.getItem(key) === '0'; } catch { /* без сховища */ }
  function load() { if (loaded || !ctx) return; loaded = true; for (const L of Object.values(FILES)) for (const n of L) fetch('/assets/sfx/eg-' + n + '.mp3?v=1').then(r => r.ok ? r.arrayBuffer() : Promise.reject()).then(b => ctx.decodeAudioData(b)).then(b => buf.set(n, b)).catch(() => {}); }
  function wake() { if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; ctx = new A(); out = ctx.createGain(); out.gain.value = muted ? 0 : LOUD; const q = ctx.createDynamicsCompressor(); q.threshold.value = -12; q.ratio.value = 6; q.attack.value = .003; q.release.value = .18; out.connect(q); q.connect(ctx.destination); } if (ctx.state !== 'running') ctx.resume().catch(() => {}); load(); }
  for (const e of ['pointerdown', 'touchend', 'keydown', 'click']) addEventListener(e, wake, { capture: true, passive: true });
  const A = {
    wake, get muted() { return muted; }, n: 0, get ctx() { return ctx; }, get ready() { return buf.size; },
    mute(m) { muted = m; if (out) out.gain.value = m ? 0 : LOUD; try { localStorage.setItem(key, m ? '0' : '1'); } catch { /* ок */ } },
    play(k, vol = .7, rate = 1, pan = 0) {
      if (!ctx || muted || ctx.state !== 'running' || live > 13 || vol < .02) return; const t = performance.now(); if (GAP[k] && t - (last[k] || 0) < GAP[k]) return; const L = FILES[k], b = buf.get(L[Math.random() * L.length | 0]); if (!b) return; last[k] = t;
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; s.playbackRate.value = rate * (GAP[k] ? .94 + Math.random() * .12 : 1); g.gain.value = vol; s.connect(g); if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(out); } else g.connect(out); live++; A.n++; s.onended = () => { live--; }; s.start();
    },
    // подія в точці світу; cam — { p, q } з кадру, my — свій герой: його чути повністю
    at(k, x, y, z, cam, my) { const m = MAP[k]; if (!m) return; if (my) return A.play(m[0], m[1], m[2]); const dx = x - cam.f[0], dy = y - cam.f[1], dz = z - cam.f[2], d = Math.hypot(dx, dy, dz); if (d > FAR) return; const c = Math.cos(cam.q[0]), s = Math.sin(cam.q[0]); A.play(m[0], m[1] * .65 * (1 - d / FAR) ** 1.5, m[2], Math.max(-.7, Math.min(.7, (dx * c - dz * s) / 14))); },
    // події такту там, де рахується вся гра (стрімер) або лише свій герой (глядач)
    events(L, me, cam) { if (cam) for (const v of L) if (MAP[v.k]) A.at(v.k, v.x, v.y, v.z, cam, v.i === me); },
    // чужі герої на телефоні приходять знімками: удар, пірнання й падіння чути зі зміни стану
    watch(E, me, cam) { if (cam) E.forEach((e, i) => { const o = was[i]; was[i] = e.st; if (i === me || o === undefined || o === e.st || o > 7) return; if (e.st === 4) A.at('bonk', e.x, e.y, e.z, cam); else if (e.st === 2) A.at('dive', e.x, e.y, e.z, cam); else if (e.st === 8 || e.st === 10) A.at('splash', e.x, e.y, e.z, cam); }); },
    reset() { was.length = 0; }
  };
  return A;
}
