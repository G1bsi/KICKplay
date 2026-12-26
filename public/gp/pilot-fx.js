/* ══════════════════════════════════════════════════════════════
   pilot-fx.js — дим, іскри, пил і звук на сторінці пілота. Ті самі Fx і createAudio, що й на трансляції:
   ведемо маленький власний запис руху (30 Гц) із того, що намальовано, і ефекти читають його, ніби це запис гонки.

   const E = createPilotFx({ T, stage, n, laps, kind, tOn, tGo, you, t, sound }) — на кожен заїзд; tOn, tGo, t — секунди від початку заїзду
     E.before(t, cars, dt)      щокадру до stage.render; cars[i] — стан машини або null
     E.fx                        → stage.render({ …, fx: E.fx, tSky: E.t, tFx: E.t })
     E.after(cam, cut)           після stage.render — звук;  E.finish() — ти перетнув лінію;  E.volume(0…1);  E.destroy()
   ══════════════════════════════════════════════════════════════ */
import { createLiveRec } from './liverec.js';
import { livePose } from './pose.js';
import { Fx, warmFx } from './render/fx.js';
import { createAudio } from './audio.js';

const { floor, max } = Math, HZ = 30;
// під заставкою: зібрати шейдери ефектів, щоб перший кадр заїзду не чекав на них (createStage({ early: warmLiveFx })). На телефоні ефектів немає
export async function warmLiveFx(s) { if (s.q < 0) return () => {}; const rec = createLiveRec(s.T, { n: 2, cap: HZ, kind: 'practice' }); return warmFx(s, { rec, pose: livePose(s.T, rec, HZ) }); }
export function createPilotFx({ T, stage, n, laps = 3, kind = 'race', tOn = [], tGo = 0, you, t: t0 = 0, sound = true }) {
  const cap = (kind === 'race' ? 90 + laps * 75 : 240) * HZ, on = stage.q >= 0; let rec, pose, fx = null, base = 0, K = -1, vol = 0.8, dead = false, ctx = null, snd = null; const D0 = new Float64Array(n), Y0 = new Float64Array(n), lock = new Uint8Array(n), C = {}, live = [], view = { rate: 1, cam: 'onboard', focus: you, shot: 0 };
  if (sound) try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* без звуку */ } const wake = () => { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); }; for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, wake);
  function open(t) {   // новий запис від миті t (практика довга — починаємо спочатку)
    if (snd) snd.destroy(); if (fx) fx.dispose(); base = max(0, floor(t * HZ)); K = -1; const b = base / HZ, on2 = tOn.map(x => x - b), go = tGo - b; rec = createLiveRec(T, { n, laps, kind, tOn: on2, tGo: go, hz: HZ, cap, seed: 1 + (you + 1) * 77 }); pose = livePose(T, rec, on ? cap : 2);
    if (kind === 'race') { for (const x of on2) if (x > 0) rec.addEvents([{ t: x, type: 'lights' }]); if (go > 0) rec.addEvents([{ t: go, type: 'go' }]); } fx = on ? new Fx({ T, rec, pose, mounts: stage.mounts, quality: stage.q }) : null;
    snd = ctx ? createAudio({ T, rec, pose: { at }, dir: { shots: [] }, fx, ctx, voices: on ? 5 : 3 }) : null; if (snd) snd.setVolume(vol);
  }
  const at = (t, i, o) => { const c = live[i]; if (c) { o.x = c.x; o.z = c.z; o.yaw = c.yaw; o.v = c.v; o.rpm = c.rpm || 0; o.thr = c.thr || 0; } else { o.x = o.z = 1e5; o.yaw = o.v = o.rpm = o.thr = 0; } return o; };
  open(t0);
  return { get fx() { return fx; }, get rec() { return rec; }, get t() { return view.t || 0; }, get sound() { return snd; },
    before(t, cars, dt) {
      if (dead) return; t = max(0, t); if (rec.full || t < base / HZ - 0.5) open(t); const u = view.t = t - base / HZ, k = floor(u * HZ) + 1; for (let i = 0; i < n; i++) live[i] = cars[i];
      if (k > K) { const h = k / HZ - u, d = max(dt, 1e-3); K = k; rec.push(k, i => { const c = cars[i]; if (!c) { const g = T.grid(i); return Object.assign(C, { S: g.s - T.L, d: g.d, v: 0, yaw: T.psi[T.idx(g.s)], a: 0, k: 0, steer: 0, thr: 0, brk: 0, rpm: 0, gear: 1, flg: 0, dF: 0, dS: 0, pull: 1, dead: 0 }); } const vd = c.v < 1 ? 0 : (c.d - D0[i]) / d, vy = (c.yaw - Y0[i]) / d; return Object.assign(C, { S: c.S + c.v * h, d: c.d + (Math.abs(vd) < 40 ? vd * h : 0), v: c.v, yaw: c.yaw + (Math.abs(vy) < 6 ? vy * h : 0), a: c.a || 0, k: c.k || 0, steer: c.steer || 0, thr: c.thr || 0, brk: c.brk || 0, rpm: c.rpm || 0, gear: c.gear || 1, flg: c.flg || 0, dF: c.dF || 0, dS: c.dS || 0, pull: c.pull, dead: c.dead ? 1 : 0 }); });
        if (on) { pose.extend(); fx.extend(2); } }
      for (let i = 0; i < n; i++) { const c = cars[i]; if (!c) continue; D0[i] = c.d; Y0[i] = c.yaw; const l = c.flg & 2 && c.v > 15 ? 1 : 0; if (l && !lock[i]) rec.addEvents([{ t: u, type: 'lock', a: i }]); lock[i] = l; }   // гальма заблокувались — вереск гуми
    },
    after(cam, cut) { if (!snd || dead) return; Object.assign(view, { cut, x: cam.x, y: cam.y, z: cam.z, lx: cam.lx, ly: cam.ly, lz: cam.lz }); snd.update(view.t, view, stage.cam); },
    event(e) { if (e.a !== you && !live[e.a]) return; rec.addEvents([{ t: (view.t || 0) + 0.01, type: e.type, a: e.a, q: e.q }]); },   // удар чи аварія — для звуку
    focus(i) { view.focus = i; }, finish() { rec.addEvents([{ t: (view.t || 0) + 0.02, type: 'flag', a: you }]); }, volume(v) { vol = v; if (snd) snd.setVolume(v); wake(); },
    destroy() { dead = true; for (const e of ['pointerdown', 'keydown', 'touchend']) removeEventListener(e, wake); if (snd) snd.destroy(); if (fx) fx.dispose(); if (ctx) ctx.close().catch(() => {}); } };
}
