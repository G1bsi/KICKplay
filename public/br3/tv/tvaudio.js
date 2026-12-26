/* tv/tvaudio.js — звук трансляції (сторінка стріму). Рушій той самий, що й у гравця (view/audio.js, лише записані файли); тут — де стоять вуха, що головне, а що тло, склейки й рівна гучність.
   const T = createTvAudio({ W, Y });                 T.A — сам рушій: його дати екрану мапи як G.audio (view/show.js сам грає «Зону», ракети, приземлення, переможця)
   T.unlock() — на перший клік чи клавішу (OBS дозволяє звук і так)   T.load() — поки на екрані мапа: усі файли й усі вузли наперед, тоді перший постріл без ривка
   T.scene('map' | 'fight' | 'over')   T.volume(0…1)   T.pause(bool)   T.mute(bool) — стрімер грає сам, у гри свій звук   T.win() — раз, коли показано переможця   T.dispose()
   Щокадру, ПІСЛЯ режисера:  T.frame(V, shot)         V — SPEC 11.1 (rows — УСІ живі), shot = {kind, id, id2} або null; kind 'map' — уся карта, 'replay' — повтор (shot.rate)
   Двері (крізь відчинені чути) — із V.doors; T.doors = R.door — коли в сторінки є сам читач
   Далі події цього кадру:   T.event(E, o)            рядок читача core/wire.js у ту мить, коли його видно;   T.impact(x,y,z, mat) — влучання з fx;   T.hand(подія, me) — рухи рук, якщо сторінка їх має
   Очима бійця чуємо його вухами. Камера ззовні має два вуха. Тихе й близьке (кроки, перезарядка, одяг, двері, падіння, влучання) чує сама камера N — зі справжнього місця, тож дрон і довгий об'єктив кроків не чують.
   Постріли й вибухи чує мікрофон M біля того, кого показують (6–12 м на лінії до камери, у тій самій кімнаті), бік — як на екрані; інакше постріл запізнювався б за картинкою й тонув у відстані. Вільна камера чує все сама, мікрофон у неї на собі.
   Показаний бій — на повну, решта острова — тихіше й далі. Стрибок в інше місце: старе згасає за 0,2 с, тло перетікає, а постріли, що саме летять до нового місця, прилітають вчасно. Тиху сцену підтягує звукорежисер ride(), але ззовні — лише коли є бій: самі далекі кроки він не піднімає.
   Вихід: −16 LUFS за весь матч, піки не вище −1 дБ (міряє tools/br3_test_tvsound.mjs). */
import { createAudio } from '../view/audio.js'; import { EV, EW } from '../core/wire.js'; import { GUNS, FIST } from '../core/rules.js';
const { min, max, abs, sqrt, sin, cos, exp, floor, log10, tanh, hypot } = Math, cl = (v, a, b) => v < a ? a : v > b ? b : v, sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, amp = d => 10 ** (d / 20), AIR = 343;
const lift = (f, a, b, c) => f <= 1 ? a + (b - a) * f : b + (c - b) * (f - 1), headY = f => lift(f, 1.5, .94, .32), gunY = f => lift(f, 1.42, .86, .26);
/* стискачі браузера самі додають гучність; FIX повертає її на місце (міряє тест, рядок «стискачі») */
export const CHAIN = { glue: { threshold: -16, knee: 10, ratio: 2.2, attack: .02, release: .22 }, lim: { threshold: -7, knee: 4, ratio: 16, attack: .001, release: .09 }, fixGlue: .661, fixLim: .691, drive: 4.15, top: .885 };
/* звукорежисер: до якої гучності тягне (LUFS на вході ланцюга), наскільки може підняти й притишити, дБ; швидкість угору й униз, дБ/с */
export const RIDE = { aim: -28, up: 4, down: 4, k: .45, rise: 1.5, fall: 9 }, BED = .5, WALL = .45, MAPS = -4;       // MAPS — екран мапи спокійніший за бій, дБ; BED, WALL — тло місця й стіна зони проти гри: у глядача стріму вони не сміють накрити бій

export function createTvAudio({ W = null, Y = null, base = '/assets/sfx/', ctx = null, man = null } = {}) {
  let AC = null, IN = null, LP = null, RG = null, VOL = null, AN = null, vol = .8, muted = false, scene = '', slow = false, wide = false;
  const A = createAudio(base, { W, Y, ctx, man, to: chain, most: 24 }), buf = new Float32Array(2048);
  /* переможця мапи оголошують двоє — екран мапи й сторінка: звучить один раз */
  { const ui = A.ui, st = A.stage; let w = -9e9; const once = () => { const n = performance.now(), ok = n - w > 2500; if (ok) w = n; return ok; }; A.ui = (n, ...q) => { if (n !== 'br-win' || once()) ui(n, ...q); }; A.stage = (e, ...q) => { if (e !== 'win' || once()) st(e, ...q); }; }
  const gain = v => { const n = AC.createGain(); n.gain.value = v; return n; }, press = q => { const n = AC.createDynamicsCompressor(); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k].value = q[k]; return n; }, glide = (p, v, tau) => p.setTargetAtTime(v, AC.currentTime, tau);
  /* рушій → (повтор і мапа: глухіше) → звукорежисер → м'який стискач → обмежувач → стеля → гучність */
  function chain(c) {
    AC = c; const C = CHAIN, top = AC.createWaveShaper(), N = 4097, cv = new Float32Array(N), K = .7; for (let i = 0; i < N; i++) { const x = (i / (N - 1) * 2 - 1) * 2, a = abs(x), S = C.top - K; cv[i] = a < K ? x : (x < 0 ? -1 : 1) * (K + S * tanh((a - K) / S)); } top.curve = cv;
    IN = gain(1); LP = AC.createBiquadFilter(); LP.type = 'lowpass'; LP.frequency.value = 20000; LP.Q.value = -3; RG = gain(1); const glue = press(C.glue), g1 = gain(C.fixGlue * C.drive), lim = press(C.lim), g2 = gain(C.fixLim * .5), hp = AC.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110; VOL = gain(vol); AN = AC.createAnalyser(); AN.fftSize = 2048;
    IN.connect(LP); LP.connect(RG); RG.connect(glue); glue.connect(g1); g1.connect(lim); lim.connect(g2); g2.connect(top); top.connect(VOL); VOL.connect(AC.destination); LP.connect(hp); hp.connect(AN); return IN; }

  /* ── звукорежисер: повільно вирівнює сцени, склейок і пострілів не чує ── */
  let rideT = 0, level = -40, ride = 0; const R = { level: -40, gain: 0 };
  function rider() { const t = AC.currentTime, dt = t - rideT; if (dt < .05) return; rideT = t; if (dt > 1) return; AN.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < 2048; i += 2) s += buf[i] * buf[i]; const L = -.691 + 10 * log10(max(1e-9, s / 512));
    if (L > -62) level += (L - level) * (1 - exp(-dt / (L > level ? .9 : 3.2))); const Q = RIDE, to = slow || wide ? ride : cl((Q.aim - level) * Q.k, -Q.down, self >= 0 || V && abs(V.t - loudT) < 3 ? Q.up : 0), d = to - ride; ride += d > 0 ? min(d, Q.rise * dt) : max(d, -Q.fall * dt); R.level = level; R.gain = ride; glide(RG.gain, amp(ride), .06); }

  /* ── де вуха ── */
  const M = { x: 500, y: 60, z: 500, yaw: 0 }, N = { x: 500, y: 900, z: 500, yaw: 0 }, idx = new Int16Array(256).fill(-1), px = new Float32Array(256), py = new Float32Array(256), pz = new Float32Array(256), pst = new Float32Array(256), foe = new Float64Array(256).fill(-99);
  let V = null, rows = null, t = 0, self = -1, a = -1, b = -1, kind = '', L = 0, Lto = 0, rayT = 0, first = true, focusT = -99, loudT = -99, backT = -99, zoneT = 0, nr = -1, planeT = 0, air = 0, handT = -99, actS = 0, actP = 0, sx = 0, sy = 0, sz = 0, lost = false; const me = { g: 0, act: 0, actK: 0 };
  /* недавні постріли й вибухи: після стрибка вухо чує ті, що саме летять до нього */
  const NR = 96, ring = new Float64Array(NR * 9); let rn = 0;
  const doors = () => T.doors || V && V.doors || null, kindAt = (x, z, y) => W ? W.floorKind(x, z, y + .1) : 0, shown = i => i >= 0 && (i === a || i === b);
  A.wall = (x, y, z, e = M) => Y && !Y.sees(e.x, e.y, e.z, x, y, z, doors(), null) ? 1 : 0;
  function micAt(cut, dt) {
    const c = V.cam; M.yaw = c.yaw; if (self >= 0) { M.x = c.x; M.y = c.y; M.z = c.z; return; }
    const o = a >= 0 ? idx[a] : -1; if (o >= 0) { sx = rows[o]; sz = rows[o + 2]; sy = rows[o + 1] + headY(rows[o + 8]); lost = false; } else if (cut) lost = true;
    let dx = c.x - sx, dy = c.y - sy, dz = c.z - sz, d = hypot(dx, dy, dz); if (lost || d < .5) { M.x = c.x; M.y = c.y; M.z = c.z; return; }
    dx /= d; dy /= d; dz /= d; rayT -= dt; if (cut || rayT < 0) { rayT = .12; const w = min(d, 6.5 + min(5.5, d * .045)), h = Y ? Y.ray(sx, sy, sz, dx, dy, dz, w, doors(), null) : w; Lto = h < w ? max(.35, h - .35) : w; if (cut) L = Lto; }
    L += (Lto - L) * (1 - exp(-dt / .2)); const l = min(L, d); M.x = sx + dx * l; M.y = sy + dy * l; M.z = sz + dz * l; }
  /* тло: чужий бій тихіший, а поки стріляють у кадрі — ще тихіший */
  const back = (i, x, z) => { if (shown(i) || t - foe[i] < 4) return 1; const d = hypot(x - M.x, z - M.z); if (d < 25) return 1; return 1 - sm(20, 90, d) * (t - focusT < 2.5 ? .82 : .62); };
  function remember(t0, k, g, x, y, z, supp, i) { const o = rn++ % NR * 9; ring[o] = t0; ring[o + 1] = k; ring[o + 2] = g; ring[o + 3] = x; ring[o + 4] = y; ring[o + 5] = z; ring[o + 6] = supp; ring[o + 7] = i; }
  function inFlight() { for (let i = max(0, rn - NR); i < rn; i++) { const o = i % NR * 9, late = t - ring[o]; if (late < .01 || late > 2) continue; const x = ring[o + 3], y = ring[o + 4], z = ring[o + 5], d = hypot(x - M.x, y - M.y, z - M.z); if (d / AIR < late + .02) continue; if (ring[o + 1] === 0) A.shot(ring[o + 2], x, y, z, ring[o + 6], false, back(ring[o + 7], x, z), late); else A.boom(x, y, z, ring[o + 2], late); } }

  /* ── картинка: повтор — нижче й глухіше, мапа — той самий бій за склом ── */
  function look() { const f = slow ? 1700 : wide ? 2600 : 20000; if (!AC) return; glide(LP.frequency, f, f < 9000 ? .05 : .09); glide(IN.gain, wide ? .85 : 1, .08); A.pace(slow ? .62 : 1); }

  const T = {
    A, doors: null, get mic() { return M; }, get ride() { return R; }, get dbg() { return { AC, IN, LP, RG, VOL, back, get level() { return level; }, get L() { return L; }, get a() { return a; }, get b() { return b; } }; },
    unlock() { A.unlock(); }, load() { A.master(1); A.unlock(); return A.load(true); }, volume(v) { vol = cl(v, 0, 1); if (VOL && !muted) glide(VOL.gain, vol, .03); }, get level() { return vol; },
    pause(v) { A.paused(!!v); }, mute(v) { v = !!v; if (v === muted) return; muted = v; if (VOL) glide(VOL.gain, v ? 0 : vol, .06); if (v) { A.quiet(); bed(0); } else { first = true; if (scene === 'map') bed(0); } }, get muted() { return muted; },
    scene(s) { if (s === scene) return; const was = scene; scene = s; first = true; rn = 0; focusT = -99; foe.fill(-99); if (was === 'fight' || was === 'over') { A.cut(.12); A.quiet(); } slow = wide = false; look(); if (muted) return; if (s === 'map') { ride = MAPS; if (RG) glide(RG.gain, amp(MAPS), .4); bed(0); A.zone(0, false); A.loop('wind', 0, .4); planeT = 0; A.loop('plane', 0, 1); } if (s === 'fight') { nr = -1; planeT = 0; A.ui('chute', .7); level = -26; ride = 0; } },
    win() { if (!muted) A.stage('win', 1); },
    frame(v, shot = null) {
      V = v; rows = v.rows; const tn = v.t, dt = min(.1, max(0, v.dt || 1 / 60)), jump = tn < t - .3 || tn > t + 2; t = tn; for (let i = 0; i < 256; i++) idx[i] = -1; for (let i = 0; i < v.n; i++) { const q = v.ids[i], o = i * 20; idx[q] = o; px[q] = rows[o]; py[q] = rows[o + 1]; pz[q] = rows[o + 2]; pst[q] = rows[o + 8]; }
      if (muted || !A.context) { A.listen(N); return; }
      const w = v.mode === 'map' || !!shot && shot.kind === 'map', sl = !!shot && shot.kind === 'replay', s2 = !w && v.selfId >= 0 ? v.selfId : -1, own = !!shot && shot.kind === 'free', na = w ? a : s2 >= 0 ? s2 : !own && shot && shot.id >= 0 ? shot.id : -1, cut = first || v.cut || na !== a && !w || s2 !== self && !w || w !== wide;
      const cam = v.cam, hop = first || s2 !== self || hypot(cam.x - N.x, cam.y - N.y, cam.z - N.z) > 4 ? .03 : 0; N.x = cam.x; N.y = cam.y; N.z = cam.z; N.yaw = cam.yaw;
      if (jump) { rn = 0; foe.fill(-99); focusT = -99; } if (w !== wide || sl !== slow) { wide = w; slow = sl; look(); }
      if (w) { if (cut) A.cut(0, .03); self = -1; } else { a = na; b = !own && shot && shot.id2 >= 0 ? shot.id2 : -1; self = s2; kind = shot ? shot.kind : ''; const ox = M.x, oy = M.y, oz = M.z; micAt(cut, dt); if (cut) { const far = first || jump || hypot(M.x - ox, M.y - oy, M.z - oz) > 45; A.cut(far ? .07 : 0, hop); actS = -1; if (far) { focusT = -99; if (!first && !jump) inFlight(); } } }
      const near = first ? .2 : cut ? .35 : 1.2; first = false; A.listen(N, 0, self >= 0 ? null : M); A.steps(rows, v.ids, v.n, self, kindAt); hands(); let am = slow ? .75 : 1;
      /* чотири рази на секунду — тло, вітер під парашутом, стіна зони, літак */
      if (cut || (zoneT -= dt) < 0) { zoneT = .25; A.place(am * BED, near); const o = a >= 0 ? idx[a] : -1; air = o >= 0 && rows[o + 9] === 2 ? 1 : 0; if (self < 0) A.loop('wind', 0, .4); const z = v.zone; if (z && z.on) { const d = z.r - hypot(N.x - z.x, N.z - z.z); A.zone(cl(1 - abs(d) / 45, 0, 1) * (W ? 1 - sm(40, 120, N.y - W.hAt(N.x, N.z)) : 1) * am * WALL, self >= 0 && d < 0); if (z.nr !== nr) { if (nr >= 0 && z.nr < nr - .5) A.ui('start', .8, 1.2); nr = z.nr; } } else A.zone(0, false); A.loop('plane', planeT > 0 ? .8 * min(1, planeT / 5) : 0, .8); }
      if (planeT > 0) planeT -= dt; rider(); },
    /* одна подія — рядок читача: [код, поля…, такт] */
    event(E, o) {
      if (muted || !V) return; const i = E[o + 1];
      switch (E[o]) {
        case EV.SHOT: { const g = E[o + 2], supp = E[o + 4], x = px[i], y = py[i] + gunY(pst[i]), z = pz[i], own = i === self, t0 = min(t, E[o + EW - 1] / 30); if (!GUNS[g] || x === 0 && z === 0) return; if (own || shown(i)) { focusT = t; if (!own) A.under(supp ? .7 : .45, .18, .3); } else aimed(i, x, y, z, E[o + 6], E[o + 7], g);
          if (!own) remember(t0, 0, g, x, y, z, supp, i); const k = back(i, x, z); if (k < .9) { if (t - backT < .06) return; backT = t; } loudT = t; A.shot(g, x, y, z, supp, own, k); if (own) { if (g === 6) A.ui('sbolt', 1, 1, .42); if (g === 5) A.ui('pump', 1, 1, .26); } else if (g > 4) { const d2 = (x - N.x) ** 2 + (z - N.z) ** 2; if (d2 < 256) A.at(g === 5 ? 'pump' : 'sbolt', x, y, z, 1.6, { wait: g === 5 ? .3 : .46 }); } return; }
        case EV.STAB: { const x = px[i], z = pz[i]; if (x === 0 && z === 0) return; if (i === self) { handT = t; A.hand('slash', null); } else A.at('cloth', x, py[i] + 1.2, z, 2, { rate: 1.3, range: 14 }); return; }
        case EV.DMG: { const id = E[o + 2], zone = E[o + 3], dead = E[o + 4], d = E[o + 5], helm = zone === 2 && idx[id] >= 0 && rows[idx[id] + 15] & 3; if (shown(i) || shown(id)) { if (i < 256) foe[i] = t; foe[id] = t; } if (id === self) A.hurt(d, zone, helm); else if ((px[id] - N.x) ** 2 + (pz[id] - N.z) ** 2 < 1600) A.at(helm ? 'hit-helmet' : 'hit-body', px[id], py[id] + 1.2, pz[id], helm ? .8 : 1); if (i === self && id !== i) { A.ui('mark', zone === 2 ? .8 : .65, zone === 2 ? 1.18 : 1); if (dead) A.ui('kill', .8, 1, .05); } return; }
        case EV.DIE: { const x = px[i], y = py[i], z = pz[i]; if ((x - N.x) ** 2 + (z - N.z) ** 2 > 3600) return; if (i === self) A.ui('death', .9); else A.at('death', x, y + 1, z, .7, { range: 55 }); A.at('land', x, y + .3, z, .7, { rate: .92, range: 50, wait: .55 }); A.at('gear', x, y + .3, z, 3, { range: 40, wait: .6 }); return; }
        case EV.DOOR: { const d = W && W.doors[i]; if (d) A.door(d.x, d.y + 1, d.z, E[o + 2]); return; }
        case EV.THROW: if (i >= 0) A.nade(i === self, E[o + 2], E[o + 3], E[o + 4], E[o + 5], E[o + 6], E[o + 7], E[o + 8], doors()); return;
        case EV.BOOM: { const x = E[o + 2], y = E[o + 3], z = E[o + 4], k = i; if (E[o + 5] > 1) return; if (k === 2) A.smoke(x, y, z); else if (k === 3) A.crate(x, y, z); else { if (hypot(x - M.x, z - M.z) < 40) focusT = t; loudT = t; remember(t, 1, k, x, y, z, 0, -1); A.boom(x, y, z, k); } return; }
        case EV.LAND: if (i === self) A.land(1.8); else if (idx[i] >= 0) A.land(1.8, px[i], py[i], pz[i]); return;
        case EV.HEAL: if (i === self) A.ui('pick', .7, .92); return;
        case EV.WARN: if (hypot(E[o + 1] - M.x, E[o + 2] - M.z) < 220) A.ui('warn', .9); return;
        case EV.CRATE: if (hypot(E[o + 2] - M.x, E[o + 3] - M.z) < 350) planeT = 9; return;
      } },
    impact(x, y, z, mat) { if (muted || wide) return; const q = hypot(x - N.x, y - N.y, z - N.z); if (q < 50 && q > .6) A.impact(x, y, z, mat); },
    hand(e, m = null) { if (muted || self < 0) return; handT = t; A.hand(e, m); },
    stats() { return { ...A.stats(), level: +level.toFixed(1), ride: +ride.toFixed(1) }; }, dispose() { A.dispose(); } };
  /* куля повз того, кого показують; а хто цілить у нього — той у цьому бою */
  function aimed(i, x, y, z, yaw, pitch, g) { const c = cos(pitch), dx = sin(yaw) * c, dy = sin(pitch), dz = cos(yaw) * c; for (const q of [a, b]) if (q >= 0 && idx[q] >= 0) { const rx = px[q] - x, ry = py[q] + 1.1 - y, rz = pz[q] - z, m = rx * dx + ry * dy + rz * dz; if (m > 2 && m < 400 && hypot(rx - dx * m, ry - dy * m, rz - dz * m) < 2 + m * .03) foe[i] = t; }
    const m = (N.x - x) * dx + (N.y - y) * dy + (N.z - z) * dz; if (m < 6 || m > 350) return; const ex = x + dx * m - N.x, ey = y + dy * m - N.y, ez = z + dz * m - N.z, d = hypot(ex, ey, ez); if (d < 9) A.pass(ex, ey, ez, d, m / GUNS[g].v, GUNS[g].v); }
  /* руки показаного бійця: сторінка без подій рук чує перезарядку й ліки з його рядка */
  const HAND_AT = [null, [[.16, 'magout'], [.6, 'magin'], [.86, 'bolt']], [[.03, 'take'], [.3, 'wrap'], [.55, 'wrap'], [.8, 'tear']], null, null, [[.12, 'pin']], [[.05, 'swap'], [.55, 'ready']], [[.35, 'grab']]], SHELL = [[.55, 'shell']];
  function hands() { if (self < 0 || idx[self] < 0) { actS = 0; return; } const o = idx[self], k = rows[o + 10], u = rows[o + 11]; if (k !== actS || u < actP - .3) { actP = actS < 0 ? u : 0; actS = k; } const L = k === 1 && rows[o + 12] === 5 ? SHELL : HAND_AT[k]; if (L && t - handT > 2) { me.g = rows[o + 12]; me.act = k; for (const q of L) if (actP < q[0] && u >= q[0] && !(me.g === FIST.g && k === 6 && q[1] === 'ready')) A.hand(q[1], me); } actP = u; }
  function bed(v) { A.loop('amb-forest', 0, .8); A.loop('amb-field', .5 * v, 1); A.loop('amb-shore', .6 * v, 1); A.loop('wind', .12 * v, 1); }
  return T;
}
