/* tools/br3_pose_lib.mjs — спільне для tools/br3_pose.mjs: дерева гри (жива чи чернетка), поза з rig.js, суглоби, міри. Без браузера.
     const T = await tree(null | 'тека чи файл', 'мітка')     T.rig, T.skel, T.gait, T.gun, T.show, T.clips — модулі саме того дерева; чого в теці немає — береться з живої гри
     const R = poseAt(T, випадок, с)                           R.out — 25 кісток, R.row — рядок V.rows
     const J = joints(T, R.out, 0, зброя)                      точки тіла й зброї в осях бійця: +X ліворуч, +Y угору, +Z уперед, метри
     const M = measures(J)                                     кути й сантиметри для таблиць */
import { registerHooks } from 'node:module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
export const HERE = path.dirname(fileURLToPath(import.meta.url)), LIVE = path.resolve(HERE, '../public/br3'), WORK = 'E:/KICKplay-work/br3';
const { sin, cos, atan2, asin, acos, hypot, max, min, abs, PI, sqrt } = Math; export const RAD = PI / 180;

/* ── дерева: ?tree=мітка в адресі модуля; відносні import усередині нього йдуть у те саме дерево, а відсутній файл — у живе ── */
const TREES = new Map(), LOGIC = new Map();
const find = (dir, rel) => { if (!dir) return null; const base = path.basename(rel); for (const f of [path.join(dir, 'public/br3', rel), path.join(dir, rel), path.join(dir, base)]) if (fs.existsSync(f)) return f; return null; };
const locate = (tag, rel) => { const t = TREES.get(tag); return (t.file && path.basename(t.file) === path.basename(rel) ? t.file : null) || find(t.dir, rel) || path.join(LIVE, rel); };
const addr = (tag, rel) => { const f = locate(tag, rel), u = pathToFileURL(f).href + '?tree=' + encodeURIComponent(tag); LOGIC.set(u, rel); return u; };
registerHooks({ resolve(spec, ctx, next) {
  const p = ctx.parentURL || '', i = p.indexOf('?tree='); if (i < 0 || !/^\.\.?\//.test(spec)) return next(spec, ctx);
  const tag = decodeURIComponent(p.slice(i + 6)), rel = path.posix.join(path.posix.dirname(LOGIC.get(p) || 'render/x.js'), spec); return { url: addr(tag, rel), format: 'module', shortCircuit: true };
} });
export async function tree(root = null, tag = null) {
  const key = tag || (root ? path.resolve(root) : 'live'); if (TREES.has(key)) return TREES.get(key).T; const f = root ? path.resolve(root) : null, isFile = f && fs.existsSync(f) && fs.statSync(f).isFile(); if (f && !fs.existsSync(f)) throw new Error('немає дерева ' + f);
  const rec = { dir: isFile ? null : f, file: isFile ? f : null }; TREES.set(key, rec); const im = r => import(addr(key, r)), T = { tag: key, root: f, file: r => locate(key, r) };
  [T.skel, T.gun, T.gait, T.rig, T.show, T.clipm] = await Promise.all(['skel', 'gunspec', 'gait', 'rig', 'shows', 'clips'].map(n => im(`render/${n}.js`))); try { T.table = fs.existsSync(locate(key, 'render/stance.js')) ? await im('render/stance.js') : null; } catch (e) { T.table = null; T.tableError = e; }
  T.items = fs.existsSync(locate(key, 'render/items.js')) ? await im('render/items.js').then(m => Object.assign(m.ITEMS, { fingers: m.fingers })) : null; T.own = ['rig', 'gait', 'skel', 'gunspec', 'shows', 'stance'].filter(n => { const g = locate(key, `render/${n}.js`); return !path.resolve(g).startsWith(LIVE); }); const b = fs.readFileSync(LIVE + '/data/clips.bin'); T.clips = T.clipm.readClips(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); return rec.T = T;
}

/* ── випадок → рядок: show (shows.js) і поправки gun, aim, st, pitch, lean, act, at, hu, fl; at — секунда ── */
export const caseRow = (T, o) => { const S = o.show && T.show.SHOW[o.show] ? T.show.SHOW[o.show]() : { dur: 2, pre: o.rest ? 8 : 2.5, f: () => T.show.row({}) }, f = t => { const r = S.f(t); if (o.gun != null && r[12] !== 0) r[12] = o.gun; if (o.gun === 0) r[12] = 0; if (o.aim != null) r[13] = o.aim; if (o.st != null) r[8] = o.st; if (o.pitch != null) r[4] = o.pitch * RAD; if (o.lean != null) r[14] = o.lean; if (o.act != null) r[10] = o.act; if (o.actT != null) r[11] = o.actT; if (o.ready) r[18] = 1; r[15] = (o.helm ?? 2) + 4 * (o.vest ?? 2) + 16 * (o.bag ?? 1) + (r[15] & 192); r[16] = (o.fit ?? 0) + 4 * 7; return r; }; return { ...S, f }; };
export function poseAt(T, o, sec = null) { const S = caseRow(T, o), rig = T.rig.createRig({ n: 1, clips: T.clips }), out = new Float32Array(T.skel.NB * T.skel.BS), dt = 1 / 60, end = sec ?? o.t ?? min(.8, S.dur * .5); let r = null; for (let t = -S.pre; ; t += dt) { const u = min(t, end); r = S.f(u); rig.pose(0, r, 0, dt, true, out, 0); if (u >= end - 1e-9) break; } return { out, row: r, S, rig, X: rig.X && rig.X.slice(), items: T.items }; }

/* мить руху, де score(out, рядок, t) найменший: compare --show без --t сам шукає кадр, схожий на фото */
export function bestMoment(T, o, score) { const S = caseRow(T, o), rig = T.rig.createRig({ n: 1, clips: T.clips }), out = new Float32Array(T.skel.NB * T.skel.BS), dt = 1 / 60; let b = { e: 1e9 }; for (let t = -S.pre; t <= S.dur + 1e-6; t += dt) { const r = S.f(t); rig.pose(0, r, 0, dt, true, out, 0); if (t < -1e-6) continue; const e = score(out, r, t); if (e < b.e) b = { e, t, out: out.slice(), row: Float32Array.from(r), S, rig }; } return b; }

/* ── точки: суглоби скелета; решта — точки сітки (зміряно на L0), прив'язані до кістки в позі спокою. eye — між очима (як rig.bone('eye')), eyeR — праве око, яким цілять; neck — ямка між ключицями, nape — нижній хребець шиї ззаду, c7 — суглоб шиї ── */
export const EYE = [0, 1.685, .10];                                                                         // як rig.bone('eye')
const PIN = { eye: ['head', ...EYE], eyeR: ['head', -.032, 1.685, .098], helmetTop: ['head', 0, 1.838, -.01], chin: ['head', 0, 1.567, .100], neck: ['chest', 0, 1.462, .048], nape: ['neck', 0, 1.508, -.105], c7: ['neck', 0, 1.490, -.030], headC: ['head', 0, 1.675, .005], toeL: ['toeL', .187, .022, .240], toeR: ['toeR', -.187, .022, .240], heelL: ['footL', .139, .012, -.066], heelR: ['footR', -.139, .012, -.066] };
const BONE = { hip: 'thigh', knee: 'shin', ankle: 'foot', shoulder: 'arm', elbow: 'fore', wrist: 'hand', clav: 'clav' };
export const at3 = (o, e, x, y, z) => { const a = o[e], q = o[e + 1], c = o[e + 2], w = o[e + 3], tx = 2 * (q * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - q * x); return [x + w * tx + q * tz - c * ty + o[e + 4], y + w * ty + c * tx - a * tz + o[e + 5], z + w * tz + a * ty - q * tx + o[e + 6]]; };
export const dir3 = (o, e, x, y, z) => { const a = o[e], q = o[e + 1], c = o[e + 2], w = o[e + 3], tx = 2 * (q * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - q * x); return [x + w * tx + q * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - q * tx]; };
export function joints(T, out, oo = 0, gun = 3) {
  const { BI, BS, R0, GUN, HAND } = T.skel, G = T.gun.GUN[gun] || null, J = {}, b = (n, x, y, z) => at3(out, oo + BI[n] * BS, x, y, z), r = n => { const i = BI[n] * 3; return b(n, R0[i], R0[i + 1], R0[i + 2]); };
  for (const k in PIN) J[k] = b(...PIN[k]); for (const k in BONE) for (const s of 'LR') J[k + s] = r(BONE[k] + s); for (const k of ['hips', 'spine', 'chest', 'head']) J[k] = r(k);
  if (G) { const e = oo + GUN * BS; J.gun = at3(out, e, 0, 0, 0); J.muzzle = at3(out, e, 0, 0, G.len); J.gripR = at3(out, e, 0, G.grip[0], G.grip[1]); if (G.butt) J.butt = at3(out, e, 0, G.butt[0], G.butt[1]); J.sight = at3(out, e, 0, T.gun.SIGHT, G.rear); J.fwd = dir3(out, e, 0, 0, 1); J.up = dir3(out, e, 0, 1, 0); }
  for (const s of [0, 1]) { const H = HAND[s], i = H * 3, B0 = T.skel.B0, h = H * 9, f = [B0[h], B0[h + 1], B0[h + 2]], n = [B0[h + 6], B0[h + 7], B0[h + 8]], p = [0, 1, 2].map(k => R0[i + k] + f[k] * .080 + n[k] * .028); J[s ? 'palmR' : 'palmL'] = at3(out, oo + H * BS, ...p); J[s ? 'handDirR' : 'handDirL'] = dir3(out, oo + H * BS, ...f); } J.handL = J.palmL;
  for (const k of ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'clavR', 'footL', 'footR']) { const e = oo + BI[k] * BS, f = dir3(out, e, 0, 0, 1), u = dir3(out, e, 0, 1, 0), l = dir3(out, e, 1, 0, 0); J['q_' + k] = { yaw: (abs(f[1]) > .7 ? atan2(-l[2], l[0]) : atan2(f[0], f[2])) / RAD, lean: -asin(max(-1, min(1, f[1]))) / RAD, roll: atan2(l[1], u[1]) / RAD, u, f, l }; }
  return J;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len = a => hypot(a[0], a[1], a[2]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], ang = (a, b) => acos(max(-1, min(1, dot(a, b) / (len(a) * len(b) || 1)))) / RAD;
export const V3 = { sub, len, dot, mid, ang };
/* ── міри в просторі: [назва, одиниця, число]. Нахили — уперед +, крен — верхом праворуч + (як qe у skel.js), підйом плеча: 0 — рука висить, 90 — уперед чи вбік на рівні плеча; «eye … sight line» — праве око ── */
export function measures(J) {
  const hip = mid(J.hipL, J.hipR), sh = mid(J.shoulderL, J.shoulderR), lean = (a, b) => atan2(b[2] - a[2], b[1] - a[1]) / RAD, M = {}, put = (k, v, u = '°') => { M[k] = { v, u }; }, DN = [0, -1, 0];
  put('trunk lean (hips→neck)', lean(hip, J.c7)); put('lower back lean', lean(hip, J.chest)); put('upper back lean', lean(J.chest, J.c7)); put('neck lean', lean(J.c7, J.head)); put('head down', J.q_head.lean); put('head roll', J.q_head.roll); put('pelvis yaw', J.q_hips.yaw); put('chest yaw', J.q_chest.yaw); put('chest roll', J.q_chest.roll);
  for (const s of 'RL') { const u = sub(J['elbow' + s], J['shoulder' + s]), f = sub(J['wrist' + s], J['elbow' + s]); put(`upper arm ${s} raised`, ang(u, DN)); put(`upper arm ${s} out`, atan2((s === 'L' ? 1 : -1) * u[0], hypot(u[1], u[2])) / RAD); put(`elbow ${s} open`, 180 - ang(u, f)); put(`elbow ${s} below shoulder`, (J['shoulder' + s][1] - J['elbow' + s][1]) * 100, 'cm'); put(`shoulder ${s} up`, (J['shoulder' + s][1] - J.c7[1]) * 100, 'cm'); put(`wrist ${s} bent`, ang(f, J['handDir' + s])); }
  if (J.fwd) { const d = sub(J.eyeR, J.sight), a = dot(d, J.fwd), p = [d[0] - J.fwd[0] * a, d[1] - J.fwd[1] * a, d[2] - J.fwd[2] * a]; put('barrel pitch', asin(J.fwd[1]) / RAD); put('eye above sight line', p[1] * 100, 'cm'); put('eye left of sight line', p[0] * 100, 'cm'); put('eye behind rear sight', -a * 100, 'cm'); put('barrel height', J.gun[1] * 100, 'cm'); if (J.butt) { const b = sub(J.butt, J.shoulderR); put('butt fwd of shoulder joint', b[2] * 100, 'cm'); put('butt above shoulder joint', b[1] * 100, 'cm'); put('butt left of shoulder joint', b[0] * 100, 'cm'); } }
  put('eye height', J.eye[1] * 100, 'cm'); put('eye forward', J.eye[2] * 100, 'cm'); put('eye left', J.eye[0] * 100, 'cm'); put('helmet top', J.helmetTop[1] * 100, 'cm'); put('hips height', J.hips[1] * 100, 'cm'); put('hips forward', J.hips[2] * 100, 'cm');
  for (const s of 'LR') { const u = sub(J['knee' + s], J['hip' + s]), f = sub(J['ankle' + s], J['knee' + s]); put(`thigh ${s} forward`, atan2(u[2], -u[1]) / RAD); put(`knee ${s} bend`, ang(u, f)); put(`foot ${s} fwd`, J['ankle' + s][2] * 100, 'cm'); put(`foot ${s} side`, J['ankle' + s][0] * 100 * (s === 'L' ? 1 : -1), 'cm'); put(`foot ${s} out`, J['q_foot' + s].yaw * (s === 'L' ? 1 : -1)); }
  const mf = mid(J.ankleL, J.ankleR); put('feet apart fore-aft (L ahead)', (J.ankleL[2] - J.ankleR[2]) * 100, 'cm'); put('feet apart sideways', (J.ankleL[0] - J.ankleR[0]) * 100, 'cm'); put('hips ahead of mid feet', (hip[2] - mf[2]) * 100, 'cm'); put('eye ahead of hips', (J.eye[2] - hip[2]) * 100, 'cm');
  if (J.fwd) { put('eye above barrel', (J.eyeR[1] - J.gun[1]) * 100, 'cm'); put('trigger ahead of R shoulder', (J.gun[2] - J.shoulderR[2]) * 100, 'cm'); const h = sub(J.palmL, J.gripR); put('left hand ahead of right', dot(h, J.fwd) * 100, 'cm'); }
  return M;
}
/* межі сервера (core/ray.js hitBody): куля голови, тулуб, ноги; st 0…2 */
export const ZONES = st => { const k = min(1, st), z = st > 1 ? 1 - (st - 1) * .8 : 1; return st > 1.4 ? { rod: [-.85, .65, .22, .22], head: [0, .27, .80, .13] } : { legs: [0, (.85 - .40 * k) * z, .24], torso: [(.85 - .40 * k) * z, (1.50 - .60 * k) * z, .27 + .01 * k], head: [0, (1.66 - .66 * k) * z, 0, .13] }; };
export const LENS = [1.50, .94, .32], BARREL = [1.42, .86, .26], TALL = [1.79, 1.12, .40];
