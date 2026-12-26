/* ══════════════════════════════════════════════════════════════
   stage.js — сцена гонки: завантаження, світ, машини, світло, кадр. Нічого не знає про гонку: їй кажуть, де стоять машини й звідки дивитися.
   Одна й та сама сцена — для ефіру стрімера (main.js), для того, хто за кермом (pilot.js), і для показового заїзду в лобі.

   createStage({ canvas, T, cast, quality, calm, progress, dev }) → stage
     cast — [{ nick, plat, num, team, bot, slot }], індекс = номер машини в заїзді; slot — постійне місце її наліпок у пам'яті
     quality — 'auto' | −1 (телефон) | 0…3
     calm — спокійна картинка для малого екрана телефона (менше дрібниць, м'якший контраст); діє лише разом із телефонною якістю
     stage.setCast(cast)              нові імена, номери, команди (перемальовує лише те, що змінилось)
     stage.row(i)                     стан машини для малювання: x, z, yaw, v, steer, thr, brk, flg, heave, pitch, roll, spinF, spinR, show, noHead
     stage.put(i, car, dt)            те саме зі стану drive.js: заповнює row, сама рахує підвіску й оберти коліс
     stage.render({ cam, t, dt, … })  кадр. cam — { x, y, z, lx, ly, lz, roll, fov, near } і, за бажанням, оптика (dist, fstop, shutter, exposure, heat, fade)
     stage.tune()                     виміряти відеокарту й вибрати якість ('auto'); stage.watch(dt, cut) — знижувати її в разі потреби
   ══════════════════════════════════════════════════════════════ */
import { buildTrack } from './track.js';
import { TEAMS, BRANDS, ATLAS_ROWS, paintBoards } from './brands.js';
import { Body } from './pose.js';
import { loadCar } from './carload.js';
import { worldSteps, LAYERS } from './world.js';
import * as LV from './livery.js';
import { G, pass, draw, rt, collectMats, warm, settle, setLite } from './render/glsl.js';
import { loadSky } from './render/sky.js';
import { bakeStatic, CarShadow } from './render/shadow.js';
import { buildGround, trackData, readRubber, logoMask, GB } from './render/ground.js';
import { lampGround, lampVerts } from './render/lamps.js';
import { worldMaterials, buildWorldGroup } from './render/worldmat.js';
import { Cars, MAXC } from './render/cars.js';
import { splitWorld, lodWorld } from './render/worldlod.js';
import { layerTexture, stripTexture, normalTexture, canvas as mkCanvas, image, strip, maxAniso } from './render/layers.js';
import { Probe } from './render/probe.js';
import { GpuTime } from './render/gputime.js';
import { Post } from './render/post.js';

const T3 = window.THREE, BASE = '/assets/gp/', V = '?v=20261224b', nap = (ms = 0) => new Promise(r => setTimeout(r, ms)), { PI, min, max, tan, hypot } = Math;
const FONTS = ['800 40px Unbounded', '700 40px Oswald', 'italic 700 40px Oswald', '800 40px Manrope', 'italic 800 40px Manrope', '700 40px "JetBrains Mono"'];
const CAP = { '-1': 1280, 0: 1600, 1: 1920, 2: 1920, 3: 2560 };                  // найбільша ширина полотна за якістю
const QK = [0.67, 0.85, 1, 1];   // частка точок полотна, яку справді рахуємо (k з QS у post.js)
const LX = [-0.15, -0.95, 0.012];   // легка картинка: експозиція (log2) за сонцем і проти сонця, рівень чорного проти сонця — знято з повної картинки (тест lite.mjs)
export const lin = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255].map(q => Math.pow(q / 255, 2.2)); };
export const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || ''));
// вбудовані й телефонні відеокарти — одразу легка картинка: повна там не встигає
export const weakGpu = () => { try { const c = document.createElement('canvas'), g = c.getContext('webgl2'), x = g.getExtension('WEBGL_debug_renderer_info'), n = String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)); const l = g.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); return /Intel(?!.*Arc)|SwiftShader|llvmpipe|Basic Render|Mali|Adreno|PowerVR|Radeon\(TM\) (Vega \d+ )?Graphics/i.test(n); } catch (e) { return false; } };
export { TEAMS, MAXC };
// спокійна картинка: дрібниці зникають у стільки разів раніше — крім табличок на стінках (дистанція до гальмування, номери поворотів)
const CALM_LOD = 2.6, byWall = (T, k) => { const S = new Set(), g = (x, z) => Math.floor(x / 3) * 4096 + Math.floor(z / 3); for (let i = 0; i < T.N; i++) for (const d of [T.wallL[i], -T.wallR[i]]) for (const e of [-1.5, 0, 1.5]) S.add(g(T.x[i] + T.nx[i] * (d + e), T.z[i] + T.nz[i] * (d + e))); return (x, y, z, w, h, l) => { if (h > 4 && h < 4.25 && w < 0.8 && l < 0.8) return -1; if (h < 0.06 && w + l > 3 && (Math.abs(y - 2.93) < 0.04 || Math.abs(y - 4.08) < 0.04)) return -1; return y > 1 && y < 4 && S.has(g(x, z)) ? k : 1; }; };   // −1: стійки й троси сітки огорожі — часті тонкі лінії, що рябіють; лишається легка вуаль
// довгу роботу, порізану на шматочки (function*), виконуємо по кілька мілісекунд, щоб сторінка не завмирала; on() === false — кинути
export async function soft(g, on = () => true, ms = 7) { let t = performance.now(); for (;;) { if (!on()) return null; const r = g.next(); if (r.done) return r.value; if (performance.now() - t > ms) { await nap(); t = performance.now(); } } }

/* Цикл кадрів: на швидких моніторах малюємо кожен другий-четвертий кадр (top — межа, кадрів на секунду), щоб не вантажити відеокарту даремно — у стрімера поряд працює OBS */
export function createLoop(f, top = 80) {
  const hz = []; let raf = 0, rl = 0, nR = 0, every = 1, last = 0, on = false;
  const go = now => { if (!on) return; raf = requestAnimationFrame(go); const d = now - rl; rl = now; if (d > 2 && d < 40) { hz.push(d); if (hz.length > 40) hz.shift(); } if (++nR % 30 === 0 && hz.length > 20) every = max(1, Math.floor(1000 / top / hz.slice().sort((a, b) => a - b)[hz.length >> 1] + 0.35)); if (nR % every) return; const dt = last ? min(0.25, (now - last) / 1000) : 1 / 60; last = now; f(dt, now); };
  return { start() { if (on) return; on = true; last = 0; raf = requestAnimationFrame(go); }, stop() { on = false; cancelAnimationFrame(raf); }, get on() { return on; } };
}

/* early(мала сцена) — те, що сторінка хоче зібрати ще під час завантаження (шейдери ефектів): отримує { T, R, q, mounts, warmUp }, повертає обіцянку функції,
   яку сцена викличе наприкінці, коли якість уже вибрано */
/* Перша поява градієнта чи обведеної лінії у верстці коштує відеопроцесу Chrome 70–250 мс: він саме тоді збирає програму, і гра завмирала — на першому гальмуванні (телеметрія) й на фініші (шашки).
   Програма окрема для кожної пари «градієнт + чи є поруч крива», тому невидимих зразків два, кожен своїм шаром: самі градієнти й градієнти разом із кермом із телеметрії. Стоять, доки сцена вантажиться. */
function warmCss() {
  const c = a => `rgba(${a},.01)`, B = c('0,0,0'), W = c('255,255,255'), st = `fill="none" stroke="${W}" stroke-width="`, wheel = r => `<svg viewBox="0 0 64 64" style="position:absolute;inset:0;width:62px;height:62px;transform:rotate(${r}deg)"><circle cx="32" cy="32" r="27" ${st}5.5"/><path d="M7 28h50v7H38l-3.5 22h-5L26 35H7z" fill="${W}"/><path d="M25.5 5.8a27 27 0 0 1 13 0" ${st}9"/></svg>`;
  const grads = `conic-gradient(${B} 25%,${W} 0 50%,${B} 0 75%,${W} 0) 0 0/8px 8px|linear-gradient(90deg,${W} 80%,${B} 80%)|repeating-linear-gradient(90deg,transparent 0 3px,${B} 3px 4px)`.split('|').map((g, k) => [0, 1].map(q => `<b style="position:absolute;left:${k * 14}px;top:${q * 8}px;width:12px;height:6px;border-radius:${q}px;background:${g}"></b>`).join('')).join('');   // рівний прямокутник і зі згладженим краєм — теж різні програми
  const solid = '<b style="position:absolute;left:0;top:0;width:4px;height:4px;background:conic-gradient(#0b0d0f 25%,#0c0e10 0 50%,#0b0d0f 0 75%,#0c0e10 0) 0 0/4px 4px"></b>';   // непрозорі шашки шторки: чотири темні точки в кутку
  const E = [solid + grads, grads + wheel(0) + wheel(7)].map(h => { const e = document.createElement('i'); e.style.cssText = 'position:fixed;left:0;top:0;width:62px;height:62px;z-index:2147483647;pointer-events:none;will-change:transform'; e.innerHTML = h; document.body.append(e); return e; }); return () => E.forEach(e => e.remove());
}
export async function createStage({ canvas, T = buildTrack(), cast = [], quality = 'auto', calm = false, progress = () => {}, dev = false, early = null }) {
  const unwarm = warmCss(), t0 = performance.now(), TM = {}, lap = k => { TM[k] = Math.round(performance.now() - t0); }, STEPS = 13; let done = 0; const step = txt => { done++; progress(min(0.98, done / STEPS), txt); return nap(); };
  const auto = quality === 'auto', phone = auto ? isPhone() || weakGpu() : +quality < 0, q0 = phone ? -1 : auto ? 2 : max(0, min(3, +quality || 0)); calm = !!(calm && phone);
  const R = new T3.WebGLRenderer({ canvas, antialias: phone, alpha: false, powerPreference: 'high-performance', stencil: false, depth: phone }); setLite(phone, calm); maxAniso(calm ? 2 : phone ? 4 : 16); R.toneMapping = T3.NoToneMapping; R.outputColorSpace = T3.LinearSRGBColorSpace; R.info.autoReset = false; R.setPixelRatio(1); R.setClearColor(0x000000, 1);
  // усе, що можна, — паралельно. ground_c_s.webp — та сама земля, шари зменшено вдвічі (512 px): на екрані телефона дрібніше однаково не видно, а важить утричі менше
  const files = { gc: strip(BASE + 'tex/ground_c' + (phone ? '_s' : '') + '.webp' + V), gn: phone ? null : image(BASE + 'tex/ground_n.webp' + V), rb: image(BASE + 'tex/rubber.png' + V), wt: strip(BASE + 'tex/world.webp' + V, false), cr: image(BASE + 'tex/crowd.webp' + V), cs: image(BASE + 'tex/carshadow.webp' + V), car: loadCar(BASE, V, phone ? 'car-lite' : 'car') }; Object.values(files).forEach(p => p && p.catch(() => {}));
  const fonts = Promise.race([Promise.all(FONTS.map(f => document.fonts.load(f, 'AБ1').catch(() => {}))), nap(4000)]);
  // шейдери, яким не потрібні файли, збираються у відеодрайвері, поки ті їдуть мережею; світ будуємо теж не чекаючи на небо
  let q = q0; const post = phone ? null : new Post(R, { w: canvas.clientWidth || 1280, h: canvas.clientHeight || 720, quality: max(0, q) }), shadow = new CarShadow(q >= 2 ? 2048 : 1024), probe = phone ? null : new Probe(R, q >= 2 ? 192 : 128), warmOnly = o => warm(R, collectMats(o));
  const tvp = pass('uniform sampler2D uT; layout(location = 0) out vec4 o; void main() { vec3 c = max(textureLod(uT, vUv, 0.).rgb, 0.) * .85; c = c * (1. + c / 9.) / (1. + c); o = vec4(pow(c, vec3(1. / 2.2)), 1.); }', { uT: { value: null } });
  const ahead = [warmOnly([post, probe, shadow, phone ? null : tvp]).then(() => post && post.prime(R))], late = early ? early({ T, R, q, mounts: {}, warmUp: warmOnly }) : null, sky0 = loadSky(R, BASE + 'tex/', V); for (const p of [...ahead, late, sky0]) if (p) p.catch(() => {});
  const TW = q0 >= 2 ? 2048 : phone && isPhone() ? 512 : 1024, team = layerTexture(R, TW, TW * 0.75, TEAMS.length, { premul: true, aniso: 8 }), pers = layerTexture(R, TW, TW / 4, MAXC, { premul: true, aniso: 8 }), cst = new T3.Texture(); cst.flipY = false; cst.colorSpace = T3.NoColorSpace;
  // найбільший шейдер — фарба боліда: збираємо його, щойно приїхала модель
  const carsP = Promise.all([files.car, files.cs]).then(async ([model, im]) => {
    cst.image = im; cst.needsUpdate = true; const cars = new Cars(model, { glsl: LV.LIVERY_GLSL, uniforms: { uTeam: { value: TEAMS.flatMap(t => [t.c1, t.c2, t.c3, t.c4 || t.c1].map(c => new T3.Vector3(...lin(c)))) } } }, { team: team.t, personal: pers.t, shadow: cst });
    await warmOnly([phone ? cars.depth : cars]); return [model, cars];
  }); carsP.catch(() => {});
  const world = await soft(worldSteps(T, { quality: q0 > 0 ? 1 : 0 })), solid = world.meshes; if (phone) world.meshes = await soft(splitWorld(solid, 110, calm ? byWall(T, CALM_LOD) : null)); lap('світ'); await step('Трибуны'); const sky = await sky0; lap('небо'); await step('Вечернее небо');
  const wtex = await stripTexture(R, await files.wt, LAYERS.length); await step('Текстуры');
  await fonts; const ads = layerTexture(R, 2048, 256, ATLAS_ROWS, { wrapS: T3.RepeatWrapping, aniso: 16 }); { const c = mkCanvas(2048, 256 * ATLAS_ROWS); paintBoards(c.getContext('2d'), c.width, c.height); const o = mkCanvas(2048, 256), x = o.getContext('2d'); for (let k = 0; k < ATLAS_ROWS; k++) { x.clearRect(0, 0, 2048, 256); x.drawImage(c, 0, k * 256, 2048, 256, 0, 0, 2048, 256); ads.put(k, o); } ads.done(); } lap('реклама'); await step('Реклама');
  const crt = new T3.Texture(await files.cr); crt.flipY = false; crt.colorSpace = T3.NoColorSpace; crt.generateMipmaps = true; crt.minFilter = T3.LinearMipmapLinearFilter; crt.anisotropy = 4; crt.needsUpdate = true;
  const tv = rt(640, 360, { type: T3.UnsignedByteType }), mats = worldMaterials({ tex: wtex, ads: ads.t, crowd: crt, tv: tv.texture }), WG = buildWorldGroup(world, mats, lampVerts); ahead.push(warmOnly([WG.group, sky.dome])); lap('сітки'); await step('Прожекторы');
  if (phone) WG.occluders = solid.filter(m => m.kind !== 'lamp').map(m => ({ geometry: m.geometry, fence: m.kind === 'fence', leaf: m.kind === 'foliage' }));   // тінь печемо з цілих сіток
  const shd = bakeStatic(R, WG.occluders, GB, { leafTex: wtex, ...(phone ? { gw: 4096, gh: 2048, w: 3072, h: 1024 } : q0 < 2 ? { gw: 4096, gh: 2048, w: 4096, h: 1536 } : {}) }); lap('тіні'); await step('Свет и тени');
  const gct = await stripTexture(R, await files.gc, 4), ground = buildGround(T, gct, phone ? gct : await normalTexture(R, await files.gn, 3), trackData(T, readRubber(T, await files.rb)), shd, logoMask((c, x, y, w, h) => BRANDS.kickplay.draw(c, x, y, w, h, { color: '#fff', mono: true })), lampGround(world.lamps, GB), world.ground); ahead.push(warmOnly([ground.group])); lap('земля'); await step('Асфальт');

  // ── машини: наліпки команд (спільні) й гонщиків (на кожне місце свої) ──
  const cT = mkCanvas(TW, TW * 0.75), cP = mkCanvas(TW, TW / 4), xT = cT.getContext('2d', { willReadFrequently: true }), xP = cP.getContext('2d', { willReadFrequently: true }), inT = new Set(), inP = []; await step('Болиды');
  const paint = (x, c, f) => { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.save(); f(); x.restore(); };
  let CA = [], job = 0; const rows = Array.from({ length: MAXC }, (_, k) => ({ id: k, i: k, team: 0, x: 0, z: 0, yaw: 0, v: 0, steer: 0, thr: 0, brk: 0, flg: 0, heave: 0, pitch: 0, roll: 0, spinF: 0, spinR: 0, show: false, noHead: false, vis: false, size: 0 })), bodies = Array.from({ length: MAXC }, (_, i) => new Body(T, i));
  async function setCast(list, calm = true) {   // calm — малюємо потроху, щоб картинка не завмирала
    const my = ++job; CA = list.slice(0, MAXC); let dT = false, dP = false; rows.forEach((r, k) => { const c = CA[k]; r.show = !!c; if (c) { r.i = c.slot == null ? k : c.slot; r.team = c.team; r.first = true; } });
    if (calm) { await nap(); if (my !== job) return; }
    for (const c of CA) if (!inT.has(c.team)) { inT.add(c.team); paint(xT, cT, () => LV.paintTeam(xT, cT.width, cT.height, TEAMS[c.team])); team.put(c.team, cT); dT = true; if (calm) await nap(ready ? 10 : 0); }
    if (dT) team.done(); if (my !== job) return;
    for (let k = 0; k < CA.length; k++) { const c = CA[k], s = c.slot == null ? k : c.slot, key = [c.nick, c.num, c.team, c.plat].join('|'); if (inP[s] === key) continue; inP[s] = key; paint(xP, cP, () => LV.paintPersonal(xP, cP.width, cP.height, { ...c, team: TEAMS[c.team] })); pers.put(s, cP); dP = true; if (calm) { await nap(ready ? 10 : 0); if (my !== job) { pers.done(); return; } } } if (dP) pers.done();
  }
  let ready = false;   // під час завантаження пауз не робимо
  await setCast(cast); ready = true; lap('наліпки'); await step('Имена на машинах');
  const [model, cars] = await carsP, scene = new T3.Scene(), env = new T3.Scene(), dome2 = sky.dome.clone(); scene.add(ground.group, WG.group, cars.group, sky.dome); lap('машини'); await step('Моторы');

  const gt = new GpuTime(R, dev);
  const warmUp = async o => { const M = collectMats([scene, phone ? cars.depth : cars, post, probe, shadow, phone ? null : tvp, ...(o || [])]); await warm(R, M); return M.size; }; await Promise.all(ahead); TM.шейдерів = await warmUp(); lap('шейдери'); await step('Последние приготовления');

  // ═══ кадр ═══
  const cam = new T3.PerspectiveCamera(30, 16 / 9, 0.3, 7000), PV = new T3.Matrix4(), VP = new T3.Matrix4(), look = new T3.Vector3(), up = new T3.Vector3(), Z = new T3.Vector3(), P = new T3.Vector3(), FR = new T3.Frustum(), SPH = new T3.Sphere(new T3.Vector3(), 3), pool = Array.from({ length: MAXC }, () => new T3.Vector3()), act = [], near = [], far = [], pn = [], pf = [], ids = []; let first = true, slim = false, nf = 0, dead = false, w = 0;
  const aimCam = o => { cam.fov = o.fov || 50; cam.near = max(0.05, o.near || 0.3); cam.far = 7000; cam.aspect = canvas.width / canvas.height; cam.position.set(o.x, o.y, o.z); look.set(o.lx, o.ly, o.lz); up.set(0, 1, 0); if (o.roll) { Z.copy(look).sub(cam.position).normalize(); up.applyAxisAngle(Z, o.roll); } cam.up.copy(up); cam.lookAt(look); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); VP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); };
  const lod = r => !r.vis ? -1 : q < 0 ? (r.size > 0.3 ? 1 : 2) : r.size > (q ? 0.16 : 0.3) ? 0 : r.size > 0.035 ? 1 : 2;
  // стан машини з drive.js (S, d, x, z, yaw, v, a, k, steer, thr, brk, flg) → те, що малюємо
  function put(i, c, dt) { const r = rows[i], b = bodies[i]; if (r.first || Math.abs(c.S - (b.S0 === undefined ? c.S : b.S0)) > 12) r.first = true; b.S0 = c.S; if (dt > 0) b.step(min(dt, 0.1), c.v, c.S, c.d, c.a || 0, c.k || 0, c.flg | 0); r.x = c.x; r.z = c.z; r.yaw = c.yaw; r.v = c.v; r.steer = c.steer; r.thr = c.thr; r.brk = c.brk; r.flg = c.flg | 0; r.dF = c.dF; r.dS = c.dS; r.pull = c.pull; r.dead = !!c.dead; r.fade = c.fade; r.heave = max(-0.035, b.heave); r.pitch = b.pitch; r.roll = b.roll; r.spinF = b.spinF; r.spinR = b.spinR; return r; }

  /* o: cam, t (час гонки), dt (скільки гоночного часу минуло), w (час показу), cut, rate, focus (номер машини або −1), lit (скільки червоних вогнів), cheer (0…1), go (чи вже стартували), fx, own (попередні положення задає викликач) */
  function render(o) {
    const V = o.cam, t = o.t, dt = max(1e-4, o.dt || 1 / 60), rate = o.rate == null ? 1 : o.rate, cut = first || !!o.cut, focus = o.focus == null ? -1 : o.focus, n = CA.length; w = o.w == null ? t : o.w; R.info.reset(); G.uTime.value = t; aimCam(V); if (cut) PV.copy(VP); FR.setFromProjectionMatrix(VP); const kf = tan(cam.fov * PI / 360) * 2;
    act.length = near.length = far.length = pn.length = pf.length = ids.length = 0; let lead = null;
    for (let k = 0; k < n; k++) {
      const r = rows[k]; if (!r.show || r.fade <= 0) { r.vis = false; r.size = 0; continue; } if (!o.own) { if (r.first || cut) { r.px = r.x; r.pz = r.z; r.pyaw = r.yaw; } else { r.px = r.lx; r.pz = r.lz; r.pyaw = r.lyaw; } r.lx = r.x; r.lz = r.z; r.lyaw = r.yaw; r.first = false; }
      const h = o.go !== false && r.brk > 0.5 && r.v > 20 ? 0.2 : 0.12; r.light = (r.thr < 0.05 && r.v > 40) || r.flg & 32 ? ((t * 4.2 + k * 0.13) % 1 < 0.5 ? 1 : 0.05) : h; r.brake = min(1, r.brk * r.v / 62);
      SPH.center.set(r.x, 0.5, r.z); r.vis = FR.intersectsSphere(SPH); r.size = 5.6 / max(1, SPH.center.distanceTo(cam.position)) / kf; act.push(r); if (r.vis && (!lead || r.size > lead.size)) lead = r;   // size — яку частку висоти кадру займає машина
    }
    cars.update(act, lod); if (phone) { if (dev) gt.begin('кадр'); return lite(o, V, focus, lead, cut); }
    // тіні: ближній квадрат — головна машина й сусіди, дальній — усі помітні
    const c0 = focus >= 0 && rows[focus].show && (!lead || rows[focus].size > lead.size * 0.4) ? rows[focus] : lead || act[0]; gt.begin('тіні');
    if (c0) {
      near.push(c0); for (const r of act) { const d = hypot(r.x - c0.x, r.z - c0.z); if (r !== c0 && near.length < 5 && d < 11 && (r.vis || r.id === focus)) near.push(r); if (r === c0 || (r.size > 0.008 && d < 260)) far.push(r); }
      let m = 0; for (const r of near) pn.push(pool[m++].set(r.x, 0.5, r.z)); for (const r of far) { if (m < MAXC) pf.push(pool[m++].set(r.x, 0.5, r.z)); else pf.push(new T3.Vector3(r.x, 0.5, r.z)); ids.push(r.i); }
      for (const r of near) if (!far.includes(r)) ids.push(r.i);
      shadow.fit(0, pn); shadow.fit(1, pf); cars.shadowRows(ids); shadow.render(R, cars.shadowScene, M => { cars.depth.uniforms.uVP.value.copy(M); cars.depth.uniformsNeedUpdate = true; }); cars.restoreRows();
      // відблиски: довкола головної машини, без глядачів і сіток
      gt.mark('відблиски'); env.add(ground.group, WG.group, dome2); for (const m of WG.group.children) if (m.userData.kind === 'crowd' || m.userData.kind === 'fence') { m.userData.v = m.visible; m.visible = false; } probe.update(env, P.set(c0.x, 0.85, c0.z), cut, 1); for (const m of WG.group.children) if (m.userData.v !== undefined) { m.visible = m.userData.v; delete m.userData.v; } scene.add(ground.group, WG.group);
    }
    mats.U.uStart.value = o.lit || 0; mats.U.uCheer.value = o.cheer == null ? 0.16 : o.cheer;
    // основний прохід, швидкості машин, ефекти, фінальна картинка
    gt.mark('сцена'); R.setRenderTarget(post.hdr); R.clear(true, true, false); R.render(scene, cam); gt.mark('швидкості');
    cars.vel.uniforms.uPVP.value.copy(PV); post.renderVel(R, cars.velScene, cam);
    gt.mark('зведення'); post.resolve(R); gt.mark('ефекти'); if (o.fx) o.fx.render(R, { target: post.lin, depth: post.depth, camera: cam, t: o.tFx === undefined ? t : o.tFx, dt, rate, focus, w: post.rw, h: post.rh, prevViewProj: PV, cut, tSky: o.tSky === undefined ? t : o.tSky });
    gt.mark('фінал'); post.finish(R, { camera: cam, prevViewProj: PV, rate, shutter: V.shutter || 0.55, focusDist: V.dist || 30, fstop: V.fstop, exposure: V.exposure || 0, heat: V.heat || 0, time: w, fade: V.fade || 0, cut, sunDir: G.uSunDir.value }, null);
    // великі екрани показують те саме, що й ефір (із запізненням на кадр, 30 разів на секунду)
    if ((nf++ & 1) === 0) { gt.mark('екрани'); tvp.uniforms.uT.value = post.lin.texture; draw(R, tvp, tv); mats.U.uTVOn.value = 1; }
    gt.end(); PV.copy(VP); first = false;
  }

  // телефон: один прохід просто на екран; тінь — лише від машин поруч, решті досить контактної плями
  let ex = 0; function lite(o, V, focus, lead, cut) {
    const c0 = focus >= 0 && rows[focus].show ? rows[focus] : lead || act[0]; if (c0) { near.push(c0); for (const r of act) if (r !== c0 && near.length < 4 && r.vis && hypot(r.x - c0.x, r.z - c0.z) < 9) near.push(r); let m = 0; for (const r of near) { pn.push(pool[m++].set(r.x, 0.5, r.z)); ids.push(r.i); } shadow.fit(0, pn); cars.shadowRows(ids); shadow.render(R, cars.shadowScene, M => { cars.depth.uniforms.uVP.value.copy(M); cars.depth.uniformsNeedUpdate = true; }, 1); cars.restoreRows(); }
    cam.getWorldDirection(P); const a = max(0, P.dot(G.uSunDir.value)), f = min(1, max(0, (a - 0.1) / 0.75)), k = f * f * (3 - 2 * f), e = LX[0] + (LX[1] - LX[0]) * min(1, max(0, (P.dot(G.uSunDir.value) + 0.2) / 1.1)); ex = cut ? e : ex + (e - ex) * (1 - Math.exp(-(o.dt || 0.016) / 0.35)); const g = Math.pow(2, ex + (V.exposure || 0)) * (1 - (V.fade || 0)); G.uExpo.value.set(g * (1 - 0.05 * k), g, g * (1 + 0.1 * k), LX[2] * k);
    mats.U.uStart.value = o.lit || 0; mats.U.uCheer.value = o.cheer == null ? 0.16 : o.cheer; lodWorld(WG.group, cam, (slim ? 0.0075 : 0.0042) * (calm ? CALM_LOD : 1) * Math.tan(cam.fov * PI / 360) * 1.7, slim ? 120 : 240); R.setRenderTarget(null); R.clear(true, true, false); R.render(scene, cam); if (o.fx) o.fx.render(R, { target: null, depth: null, camera: cam, t: o.tFx === undefined ? o.t : o.tFx, dt: o.dt, rate: 1, focus, w: canvas.width, h: canvas.height, cut }); gt.end(); PV.copy(VP); first = false;
  }

  // ── розмір і якість ──
  const resize = () => { const cw = canvas.clientWidth || 1280, ch = canvas.clientHeight || 720, k = min(window.devicePixelRatio || 1, phone ? 2 : q >= 2 ? 1.5 : 1), cap = min(1, (slim ? 960 : CAP[q]) / (cw * k)), W2 = Math.round(cw * k * cap), H2 = Math.round(ch * k * cap); if (canvas.width !== W2 || canvas.height !== H2) R.setSize(W2, H2, false); if (post) post.resize(W2, H2, max(0, q)); first = true; }; resize();
  const ms = []; let want = -2, warn = 0, chk = 0, good = 0, hold = 5, rose = -1e9, best = 2; const setQ = v => { q = max(phone ? -1 : 0, min(3, v)); want = -2; warn = 0; ms.length = 0; resize(); };
  // міряємо відеокарту на важких кадрах (ще під заставкою): низька камера за купою машин у різних місцях кола
  async function tune() {
    const keep = rows.map(r => [r.show, r.x, r.z, r.yaw, r.team, r.i]), had = CA; if (!CA.length) { CA = Array.from({ length: MAXC }, (_, i) => ({ slot: i, team: i % TEAMS.length })); } const n = CA.length, o = { t: 1, dt: 1 / 60, rate: 1, focus: 0, go: true };
    const view = s => { for (let k = 0; k < n; k++) { const p = T.at((s + 8 + k * 7) % T.L, k % 2 ? 2.6 : -2.6), r = rows[k]; r.show = true; r.x = p.x; r.z = p.z; r.yaw = p.psi; r.first = true; } const a = T.at((s + T.L - 1) % T.L, -2), b = T.at((s + 30) % T.L, 0); o.cam = { x: a.x, y: 1.5, z: a.z, lx: b.x, ly: 0.8, lz: b.z, fov: 46 }; };
    // кадри шлемо підряд, відповіді таймера збираємо разом наприкінці: чекати на кожну — секунда заставки ні на що. Кожен вид — двічі, рахуємо другий кадр (перший після стрибка камери важчий)
    const shot = async s => { view(s); for (let k = 0; k < 2; k++) { first = k === 0; o.t += 1 / 60; render(o); R.getContext().flush(); await nap(); } };
    const run = async S => { gt.poll(); gt.clear(); for (const s of S) { await shot(s); while (gt.poll()); } for (let k = 0; k < 150 && gt.live.length; k++) { await nap(4); gt.poll(); } const A = Object.values(gt.sum)[0] || [], M = A.filter((_, i) => i & 1).sort((x, y) => x - y); return M.length ? M[Math.floor((M.length - 1) * 0.8)] : 0; };
    await shot(40); await settle(R); let g = 0;   // перші кадри важчі за звичайні (драйвер докомпільовує шейдери): їх не міряємо
    if (auto && !phone && gt.ok) for (let k = 0, was = 0; k < 7; k++) {   // відеокарта прокидається з ощадного режиму під навантаженням, десяті секунди: тому міряємо підряд, без пауз, доки не стане добре або доки числа не вляжуться
      const m = await run([2262, 330, 700, 1225, 1560, 2010]); g = g && m ? min(g, m) : g || m; if (g < 11) break; if (k > 2 && was && Math.abs(m - was) < was * 0.07) { if (k > 5) break; k = 5; await nap(350); } was = m; }   // вляглось погано — може, відеокарту саме зайняв хтось інший: перевіримо ще раз за мить
    const big = min(2560, (canvas.clientWidth || 1280) * min(1.5, window.devicePixelRatio || 1)) / canvas.width; TM.відеокарта = +g.toFixed(1); if (g > 24) setQ(0); else if (g > 11.5) setQ(1); else if (g && big > 1.15 && g * big * big * 1.25 < 7.5) setQ(3); best = max(2, q);
    CA = had; keep.forEach((k, i) => { const r = rows[i]; [r.show, r.x, r.z, r.yaw, r.team, r.i] = k; r.first = true; }); first = true; lap('проба');
  }
  // якість міняємо на зміні плану (cut) — непомітно; лишилось погано — одразу. Відеокарту міг на хвилину зайняти хтось інший (запис, інша гра), тому, щойно є запас, підіймаємо назад; якщо після підйому знову важко — наступна спроба вдвічі пізніше.
  // На найнижчу (розмиту) сходинку — лише коли справді не встигає: понад 24 мс
  const watch = (dt, cut) => { if (phone) { if (slim || !auto || cut || dt > 0.2) return; ms.push(dt * 1000); if (ms.length > 150) { const a = ms.sort((x, y) => x - y)[90]; ms.length = 0; warn = a > 24 ? warn + 1 : 0; if (warn > 1) { slim = true; resize(); } } return; } const g = gt.ok ? gt.poll() : dt * 1000; if (g) { ms.push(g); if (ms.length > 90) ms.shift(); } if (!auto) return; if (++chk % 45 === 0 && ms.length >= 60) { const a = ms.slice().sort((x, y) => x - y)[Math.floor(ms.length * 0.7)], lim = gt.ok ? 14 : 23; warn = a > lim ? warn + 1 : 0; const nx = min(q + 1, 3), px = k => (CAP[k] * QK[k]) ** 2, room = gt.ok && q < best && a * px(nx) / px(q) < 10.5; good = room ? good + 1 : 0; if (warn >= 2) { want = a > 24 ? max(0, q - 2) : max(1, q - 1); if (want >= q) want = -2; } else if (good >= hold && !warn) want = nx; } if (want >= 0 && (cut || warn > 6 || good > hold + 12)) { const now = performance.now(); if (want > q) rose = now; else if (now - rose < 30000) hold = min(80, hold * 2); good = 0; setQ(want); } };

  await tune(); if (late) await (await late)(q); progress(1, 'Готово'); lap('разом'); if (dev) console.log(JSON.stringify(TM));
  unwarm();
  return { T, R, TM, G, scene, calm, get slim() { return slim; },  cam, cars, post, mats, WG, ground, gt, rows, bodies, model, mounts: model.meta.mounts || {}, TEAMS, phone, get q() { return q; }, get cast() { return CA; }, get w() { return w; },
    setQ, setCast, put, row: i => rows[i], body: i => bodies[i], render, warmUp, resize, watch, cut() { first = true; },
    destroy() { if (dead) return; dead = true; try { if (post) post.dispose(); if (probe) probe.dispose(); } catch (e) { /* ок */ } R.dispose(); try { R.forceContextLoss(); } catch (e) { /* ок */ } } };
}
