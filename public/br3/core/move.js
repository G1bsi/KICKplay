/* core/move.js — рух бійця, один такт (SPEC 3.1, 9.7). Той самий файл рахує сервер, сторінка гравця (передбачення) і тести; однакові входи дають однакові біти.
   const s = makeSoldier({ id, x, y, z, … }), out = makeOut();   stepBody(s, inp, W, Y, doors, out);
   inp = { b: біти BTN, mv: напрям 0…63 за годинниковою (0 вперед, 16 праворуч) + сила 1…3 у бітах 6–7, yaw: qYaw, pitch: qPit }
   out.touch — двері, на які йде тіло (відчинити) | −1;  out.land — висота падіння, м | 0;  out.landed — 1, коли торкнувся землі після парашута;  out.step — 1 на кожен крок;  out.rise — на скільки стрибнула опора (камера згладжує)
   Нове натискання = біт є зараз і не було в s.lastB; s.lastB оновлює той, хто викликає, ПІСЛЯ stepBody і stepGun (робить stepSelf у guns.js).
   Увесь стан, від якого залежить наступний такт, — у SELF_F32, SELF_U8, SELF_U16: саме це сервер шле гравцеві на звірку. */
import { DT, TAU, sin, cos, clamp, uYaw, uPit } from './num.js'; import { BODY, MOVE, DROP, FIST } from './rules.js';
export const BTN = { FIRE: 1, AIM: 2, SPRINT: 4, CROUCH: 8, PRONE: 16, JUMP: 32, RELOAD: 64, USE: 128, LEANL: 256, LEANR: 512, GREN: 1024, SMOKE: 2048, HEAL: 4096, SLOT: 57344 }, SLOTS = 13;   // SLOT: b >> 13 → 0 нічого, 1 A, 2 B, 3 пістолет, 4 наступна
export const ACT = { NONE: 0, RELOAD: 1, HEAL: 2, VAULT: 3, CLIMB: 4, THROW: 5, SWAP: 6, PICK: 7 };
export const DROPT = 450;                                                                             // тіків під парашутом
/* УСЕ, від чого залежить наступний такт stepBody + stepGun: сервер шле це гравцеві, скопійоване в чистий об'єкт дає ті самі біти. Дроби кратні 1/4096 (кути 1/65536) — у f32 влазять без втрат; fallY — сантиметри (i16) */
export const SELF_F32 = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'lean', 'aimT', 'recY', 'recP', 'dep', 'phase'], SELF_U8 = ['stance', 'stF', 'stT', 'act', 'actK', 'slot', 'shotNo', 'air', 'burst', 'trig', 'raise', 'sprintT', 'hurtT', 'blocked', 'jumpT', 'vS', 'vR', 'vD'], SELF_I8 = ['cool'], SELF_U16 = ['actT', 'actN', 'lastB', 'landT', 'boostT'], SELF_CM = ['fallY', 'vY0', 'vY1'];
export const SELF = [...SELF_F32, ...SELF_U8, ...SELF_I8, ...SELF_U16, ...SELF_CM, 'rise', 'hp', 'cell', 'gren', 'smoke'];   // і ще масиви guns, ammo, heal (повідомлення inv); id, dev — сталі
const fx = v => Math.round(v * 4096) / 4096, cm = v => Math.round(v * 100) / 100, WADE0 = .15, WADE1 = .5, SEA = -1.05, NOSTANCE = [9, .60, .20];   // SEA — невидимий край шельфу; глибше .20 не лягти, глибше .60 не сісти

/* Усі поля — тут, в одному порядку: додане десь пізніше поле робить бійцеві власну форму об'єкта, і тоді кожен доступ до s.x утричі дорожчий (100 бійців × 30 разів на секунду).
   goal, goalT — наказ глядача; fightT — тік останнього пострілу чи влучання; kickY, kickP — віддача цього такту, яку додає до прицілу той, хто цілиться; hp0, hit0, hitT, killer — для чесного порядку смертей в одному такті */
class Soldier { constructor() { this.id = 0; this.nick = ''; this.plat = ''; this.key = ''; this.kind = 2; this.dev = ''; this.cell = 0; this.goal = -1; this.goalT = -1; this.human = false; this.alive = true;
  this.x = 0; this.y = 0; this.z = 0; this.vx = 0; this.vy = 0; this.vz = 0; this.px = 0; this.pz = 0; this.nx = 0; this.nz = 0; this.yaw = 0; this.pitch = 0; this.recY = 0; this.recP = 0; this.swY = 0; this.swP = 0; this.lean = 0; this.aimT = 0; this.dep = 0; this.phase = 0; this.rise = 0; this.fallY = 0; this.hp = 100; this.hp0 = 100; this.hit0 = 100; this.vestP = 80; this.helmP = 0; this.dealt = 0; this.kickY = 0; this.kickP = 0; this.seen = 0;
  this.stance = 0; this.stF = 0; this.stT = 0; this.air = 0; this.landT = 0; this.water = 0; this.sprintT = 0; this.raise = 0; this.hurtT = 0; this.act = 0; this.actT = 0; this.actN = 0; this.actK = 0; this.slot = 2; this.cool = 0; this.shotNo = 0; this.burst = 0; this.trig = 0; this.blocked = 0; this.lastB = 0; this.seq = 0; this.vest = 1; this.helm = 0; this.bag = 0; this.boostT = 0; this.gren = 0; this.smoke = 0; this.jumpT = 0; this.vS = 0; this.vR = 0; this.vD = 0; this.vY0 = 0; this.vY1 = 0;
  this.kills = 0; this.place = 0; this.dieT = -1; this.hitT = -1; this.fightT = -1e6; this.lastBy = -1; this.killer = null; this.guns = [null, null, null]; this.ammo = [0, 0, 0]; this.heal = [0, 0, 0]; this.inp = { b: 0, mv: 0, yaw: 0, pitch: 0 }; } }
{ const w = new Soldier(); for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'px', 'pz', 'nx', 'nz', 'yaw', 'pitch', 'recY', 'recP', 'swY', 'swP', 'lean', 'aimT', 'dep', 'phase', 'rise', 'fallY', 'hp', 'hp0', 'hit0', 'vestP', 'helmP', 'dealt', 'kickY', 'kickP', 'seen', 'vY0', 'vY1']) w[k] = .5; }   // ці поля дробові: форма об'єкта одразу правильна
export function makeSoldier(o) { const s = new Soldier(); if (o) for (const k in o) s[k] = o[k]; return s; }
export const makeOut = () => ({ touch: -1, land: 0, landed: 0, step: 0, rise: 0, jump: 0, vault: 0, shots: [], pool: [{ g: 1, shotNo: 0, ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 1, ang: 0, supp: 0 }], thrown: null, healed: -1, kickY: 0, kickP: 0, dry: 0, reload: 0, swap: 0, use: 0, stab: 0, cut: 0 });

/* плавна постава 0…2 (для висоти ствола, лінзи, влучання) і висоти з таблиць BODY.
   Крізь вікно й через перешкоду лізуть зігнувшись: інакше очі й голова йшли б крізь стіну над вікном */
export const stanceF = s => { let f = s.stance; if (s.stT) { const k = s.stT / (MOVE.stance[s.stF][s.stance] || 1); f += (s.stF - f) * k * k * (3 - 2 * k); } if (s.act !== 3 && s.act !== 4) return f; const n = s.actN * .34, k = Math.min(1, (s.actN - s.actT) / n, s.actT / n), b = k * k * (3 - 2 * k); return b > f ? b : f; };
export const byStance = (T, f) => f <= 1 ? T[0] + (T[1] - T[0]) * f : T[1] + (T[2] - T[1]) * (f - 1);
export const camH = s => byStance(BODY.cam, stanceF(s)), gunH = s => byStance(BODY.gun, stanceF(s)), headH = s => byStance(BODY.h, stanceF(s));
/* висота над землею на такті спуску n (0…450) */
export const dropH = n => { const t = n * DT; return t <= DROP.t1 ? DROP.h - DROP.v1 * t : Math.max(0, DROP.h - DROP.v1 * DROP.t1 - DROP.v2 * (t - DROP.t1)); };

const C = { d: 0, x: 0, z: 0 }, n3 = [0, 1, 0];
const seal = s => { s.x = fx(s.x); s.y = fx(s.y); s.z = fx(s.z); s.vx = fx(s.vx); s.vy = fx(s.vy); s.vz = fx(s.vz); s.lean = fx(s.lean); s.dep = fx(s.dep); s.phase = fx(s.phase); };
/* схил піднімає голову в стелю (берег під мостом): низька стеля — стіна; ковзаємо вздовж схилу, а не вгору */
const rise = (s, Y, h) => { const f = Y.floor(s.x, s.z, s.y, BODY.step); return f <= s.y || Y.ceil(s.x, s.z, BODY.r - .02, s.y + h - .05, f + h) >= f + h ? f : f <= s.y + .001 ? s.y : 1e9; };   // міліметровий горбик не спиняє, але й не піднімає
const stoop = (s, Y, W) => { const dx = s.x - s.px, dz = s.z - s.pz, h = Y.height(s); W.nAt(s.px, s.pz, n3); const l = Math.sqrt(n3[0] * n3[0] + n3[2] * n3[2]);
  if (l > .02) { const tx = -n3[2] / l, tz = n3[0] / l, d = dx * tx + dz * tz, v = s.vx * tx + s.vz * tz; s.x = s.px + tx * d; s.z = s.pz + tz * d; if (Y.free(s.x, s.z, s.y + BODY.step, h - BODY.step - .003, BODY.r - .004)) { const f = rise(s, Y, h); if (f < 1e8) { s.vx = tx * v; s.vz = tz * v; return f; } } }
  s.x = s.px; s.z = s.pz; s.vx = s.vz = 0; const g = rise(s, Y, h); return g < 1e8 ? g : s.y; };
/* приземлився під низькою стелею (у повітрі тіло нижче) — сідає */
const duck = (s, Y) => { if (s.stance === 0 && !Y.free(s.x, s.z, s.y + BODY.step, BODY.h[0] - BODY.step, BODY.r - .02)) { s.stF = 0; s.stance = 1; s.stT = MOVE.stance[0][1]; } };
/* край світу: рамка острова й шельф — ковзаємо вздовж ізобати, а не впираємось */
const coast = (s, W) => { s.x = clamp(s.x, 2, 998); s.z = clamp(s.z, 2, 998); const h = W.hAt(s.x, s.z); if (h >= SEA || s.y > .4) return; const h0 = W.hAt(s.px, s.pz); if (h >= h0) return;   // з глибини до берега — завжди можна
  W.nAt(s.px, s.pz, n3); const l = Math.sqrt(n3[0] * n3[0] + n3[2] * n3[2]); if (l > 1e-4) { const tx = -n3[2] / l, tz = n3[0] / l, d = (s.x - s.px) * tx + (s.z - s.pz) * tz, v = s.vx * tx + s.vz * tz, x = s.px + tx * d, z = s.pz + tz * d; if (W.hAt(x, z) >= (h0 < SEA ? h0 - .004 : SEA)) { s.x = x; s.z = z; s.vx = tx * v; s.vz = tz * v; return; } } s.x = s.px; s.z = s.pz; s.vx = s.vz = 0; };

export function stepBody(s, inp, W, Y, doors, out) {
  out.touch = -1; out.land = 0; out.landed = 0; out.step = 0; out.rise = 0; out.jump = 0; out.vault = 0;
  const b = inp.b, edge = b & ~s.lastB; s.yaw = uYaw(inp.yaw); s.pitch = uPit(inp.pitch); s.px = s.x; s.pz = s.z;
  if (s.hurtT > 0) s.hurtT--; if (s.stT > 0) s.stT--; if (s.landT > 0) s.landT--;
  if (s.air === 2) return chute(s, inp, W, Y, out);
  if (s.act === 3 || s.act === 4) return over(s, Y, out);
  const mv = inp.mv, str = mv >> 6, an = (mv & 63) / 64 * TAU, sy = sin(s.yaw), cy = cos(s.yaw); let wx = 0, wz = 0, ca = 1;
  if (str) { ca = cos(an); const q = sin(an); wx = sy * ca - cy * q; wz = cy * ca + sy * q; }

  /* постава: у воді не лягти й не сісти, під низьким не встати */
  if (!s.stT && !s.air) { const dep = s.dep; let want = b & 16 ? 2 : b & 8 ? 1 : 0; while (want > 0 && dep > NOSTANCE[want]) want--; if (want !== s.stance && (want > s.stance || Y.free(s.x, s.z, s.y + BODY.step, BODY.h[want] - BODY.step, BODY.r - .1))) { s.stF = s.stance; s.stance = want; s.stT = MOVE.stance[s.stF][want]; } }

  /* стрибок, перелаз, вікно — одна клавіша; дивимось туди, куди йдемо, а стоячи — туди, куди дивимось.
     Натиснуте трохи зарано пам'ятаємо MOVE.early тактів і до кінця стрибка, а тримане — поки тримають: щойно дістане до краю (і зі стрибка теж), перелазить. Край уже близько — не підстрибує перед ним, а стрибок винен (64): відвернувся — стрибає */
  { let j = edge & 32 ? MOVE.early + (s.air ? 0 : 64) : s.jumpT; if (j && !(edge & 32)) j = (j & 63) > 1 ? j - 1 : b & 32 || s.air ? 1 : 0;
    if (j && s.stance < 2 && s.act !== 5) { const e = edge & 32, ux = str ? wx : sy, uz = str ? wz : cy; if ((e || str) && vault(s, Y, ux, uz)) { const act = s.act; s.jumpT = 0; s.sprintT = 0; over(s, Y, out); out.vault = act; return; }
      if (j & 64 && !s.air && !(str && vault(s, Y, ux, uz, true, MOVE.ahead))) { if (s.stance === 0 && !s.stT && !s.landT) { s.air = 1; s.vy = MOVE.jump; s.fallY = cm(s.y); out.jump = 1; if (s.act === 2) s.act = s.actT = 0; j &= 63; } else if ((j & 63) < MOVE.early - 5) j &= 63; } }
    s.jumpT = j; }

  /* бажана швидкість */
  const st = s.stance, tr = s.stT > 0, low = tr && s.stF > st ? s.stF : st, off = an > TAU / 2 ? TAU - an : an;
  const run = (b & 4) && str === 3 && off <= MOVE.sprintCone && low === 0 && !tr && !(b & 3) && (s.act === 0 || s.act === 6 || s.act === 7) && !s.landT && (s.air ? s.sprintT > 0 : !s.water);
  const free = s.slot === FIST.slot; let v = run ? free ? MOVE.sprint * FIST.run : MOVE.sprint : low === 2 ? MOVE.prone : low === 1 ? MOVE.crouch : free ? MOVE.jog * FIST.jog : MOVE.jog;
  if (run) { if (s.sprintT < 255) s.sprintT++; s.raise = MOVE.raise; } else { s.sprintT = s.sprintT > 2 ? s.sprintT - 2 : 0; if (s.raise > 0) s.raise--; }
  if (b & 2 && v > MOVE.aim && s.act !== 2 && s.act !== 5) v = MOVE.aim; if (s.act === 2 && v > MOVE.heal) v = MOVE.heal;
  if (ca < 0) v *= 1 + (1 - MOVE.back) * ca; v *= str / 3; if (s.hurtT > 0) v *= MOVE.hurt; if (s.landT > 0) v *= .6;
  if (s.dep > WADE0) v *= 1 - (1 - MOVE.wade) * clamp((s.dep - WADE0) / (WADE1 - WADE0), 0, 1);
  if (!s.air || str) { const dx = wx * v - s.vx, dz = wz * v - s.vz, d = Math.sqrt(dx * dx + dz * dz), a = (s.air ? MOVE.air : v * v >= s.vx * s.vx + s.vz * s.vz ? MOVE.acc : MOVE.dec) * DT; if (d <= a) { s.vx = wx * v; s.vz = wz * v; } else { s.vx += dx / d * a; s.vz += dz / d * a; } }

  /* уперед, із твердого назовні */
  s.x += s.vx * DT + s.nx; s.z += s.vz * DT + s.nz; s.nx = s.nz = 0; coast(s, W); const leave = Y.push(s) === 2; if (st === 2 && !leave) stretch(s, Y, sy, cy);   // leave — тіло саме виходить із твердого: ні ноги лежачого, ні низька дошка над ним не тягнуть його назад

  /* вгору-вниз */
  if (s.air) { const y0 = s.y, h = Y.height(s), fall = s.vy * DT - MOVE.g * DT * DT / 2; let y1 = y0 + fall, f = Y.floor(s.x, s.z, y0 > y1 ? y0 : y1, .12, .36), land = y1 <= f && s.vy <= 0; if (y1 < f) y1 = f; else if (!land && y1 < y0) { const q = Y.slot(s.x, s.z, y1 + .12, y0 + .12, y0 + h); if (q > -1e8) { y1 = f = q; land = true; } }
    if (y1 > y0) { const c = Y.ceil(s.x, s.z, BODY.r - .03, y0 + h - .06, y1 + h); if (c < y1 + h) { if (f > c - h) { s.x = s.px; s.z = s.pz; s.vx = s.vz = 0; if (s.vy > 0) s.vy = 0; y1 = y0 + (fall < 0 ? fall : 0); f = Y.floor(s.x, s.z, y0, .02); land = y1 <= f; if (land) y1 = f; } else { y1 = y0 > c - h ? y0 : c - h; s.vy = 0; } } }   // земля не заштовхує в стелю: повертаємось на крок
    s.vy -= MOVE.g * DT; s.y = y1; if (land) { const d = s.fallY - f; s.air = 0; s.vy = 0; s.dep = Y.kind === -1 && f < 0 ? -f : 0; out.land = d > .02 ? d : .02; s.landT = d > 2.2 ? 9 : d > .9 ? 5 : 3; duck(s, Y); } else if (y1 > s.fallY) s.fallY = cm(y1); }
  else { let f = Y.floor(s.x, s.z, s.y, BODY.step); if (f > s.y && !leave) { const h = Y.height(s); if (Y.ceil(s.x, s.z, BODY.r - .02, s.y + h - .05, f + h, st < 2) < f + h) f = stoop(s, Y, W); }
    const dy = s.y - f, foot = dy > .1 && dy <= .42 && Y.pushAt(s.x, s.z, BODY.r - .003, f + BODY.step, s.y + BODY.step, C) > .003;                        // нижче тіло вперлося б у те, з чого сходить (ліжко з вузьким уступом)
    if (dy <= .42 && !foot) { out.rise = f - s.y; s.y = f; s.dep = Y.kind === -1 && f < 0 ? -f : 0; }
    else if (Y.edge(s.x, s.z, s.y, C) > .01) { const k = C.d < .11 ? C.d : .11, x = s.x + C.x * k, z = s.z + C.z * k; if (Y.free(x, z, s.y + BODY.step, Y.height(s) - BODY.step - .003, BODY.r - .004) && Y.floor(x, z, s.y, BODY.step) < s.y + .001) { s.x = x; s.z = z; } }   // центр за краєм, тіло ще на ньому: з'їжджає, а не провалюється крізь ріг; нема куди — стоїть на краю щілини
    else if (Y.slot(s.x, s.z, -1e9, s.y, s.y + Y.height(s) - .003) < 0) { s.air = 1; s.vy = 0; s.fallY = cm(s.y); } }                                    // унизу щілина, вужча за тіло: стоїть на її краях
  s.water = s.dep > .3 ? 1 : 0; if (s.dep > NOSTANCE[s.stance] && !s.stT) { s.stF = s.stance; s.stance--; s.stT = MOVE.stance[s.stF][s.stance]; }

  /* нахил: далі стіни не вихилитись */
  { let q = low < 2 && !s.air && !run ? (b & 512 ? 1 : 0) - (b & 256 ? 1 : 0) : 0; if (q) { const d = Y.ray(s.x, s.y + camH(s), s.z, -cy * q, 0, sy * q, .62, doors, null), m = clamp((d - .20) / MOVE.lean, 0, 1); q *= m; } const k = 1 / MOVE.leanT; s.lean = q > s.lean + k ? s.lean + k : q < s.lean - k ? s.lean - k : q; }

  const sp = Math.sqrt(s.vx * s.vx + s.vz * s.vz); if (!s.air && sp > .4) { const L = st === 2 ? .7 : st === 1 ? .85 : .62 + .13 * sp, p = s.phase + sp * DT / L; s.phase = p - Math.floor(p); if (p >= 1) out.step = 1; }   // фаза одного кроку
  if (sp > .3) out.touch = Y.door(s.x, s.z, s.y, s.vx, s.vz, doors);
  seal(s);
}

/* лежачий: ноги й голова теж не заходять у стіни — м'яко посуває все тіло (у тісному кутку поступається циліндрові тіла) */
function stretch(s, Y, sy, cy) { for (const [l, r] of LIE) { if (Y.pushAt(s.x + sy * l, s.z + cy * l, r, s.y + .3, s.y + .42, C) > .01) { const k = C.d < .05 ? C.d : .05; s.x += C.x * k; s.z += C.z * k; } } Y.push(s); }
const LIE = [[-.70, .16], [.62, .16]];

/* ── перелаз: шукає перешкоду .45–1.35 м попереду (що швидше біжить, то далі дістає), пробує трохи довернути (вікно не обов'язково навпроти), перевіряє місце перед нею, над нею й за нею.
   Далі все йде за формулою від номера такту: уперед — крива, що починається з тієї швидкості, з якою біг, і кінчається тією, з якою побіжить (vS — обидва нахили); угору — до vR, униз — від vD (частки часу, 1/250); у глибину — ноги звисають на 1,3 м;
   vx, vz — середня швидкість, vY0 → fallY → vY1 — висота на старті, над краєм і в кінці. Усе це є в SELF, тож сервер і гравець рахують одне. ── */
const TURN = [0, .1, -.1, .2, -.2, .3, -.3, .42, -.42, .54, -.54];
/* останні початки перелазів для вигляду від першої особи (де край, на який спирається рука): x, y, z, dx, dz, край, дальній край, верх, підлога за ним, дія, шлях, швидкість на старті, тактів, нахили кривої a і c, 1 — далі падіння, постава, рука: ліворуч від шляху, висота, глибина за краєм. На рух не впливає */
export const LEDGES = { n: 0, w: 20, a: new Float64Array(16 * 20), Y: null };   // Y — світ, у якому лізуть: лише щоб голова у вигляді не зайшла в сусідню стіну
/* крива шляху 0…1 з нахилами a на початку й c у кінці */
export const vaultWay = (u, a, c) => u * (a + u * (3 - 2 * a - c + u * (a + c - 2)));
const when = (d, a, c) => { let lo = 0, hi = 1; for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (vaultWay(m, a, c) < d) lo = m; else hi = m; } return Math.round(clamp(lo, .02, 1) * 250); };
/* звідки міряти висоту: зі стрибка — від землі під ногами, інакше стрибок відчиняв би нові висоти. Хто падає здалеку, за край не хапається (паркан не рятує від падіння) */
const base = (s, Y) => { if (!s.air) return s.y; const g = Y.floor(s.x, s.z, s.y, .12); return s.air === 1 && s.fallY - g < 1.25 && s.y - g < .85 && s.vy > -5 ? g : -1e9; };
export function vault(s, Y, ux, uz, test = false, ahead = 0) { const g = base(s, Y); if (g < -1e8) return false; const v = Math.max(0, s.vx * ux + s.vz * uz), far = MOVE.vaultReach + MOVE.vaultRun * clamp((v - 1) / (MOVE.sprint - 1), 0, 1) + v * ahead, mid = far / 2 + .1, lo = Math.max(g + MOVE.vaultLo - .04, s.y + .05), hi = g + MOVE.vaultHi + .02;
  if (Y.free(s.x + ux * mid, s.z + uz * mid, lo, hi - lo, mid)) return false;                              // довкола порожньо — далі не шукаємо
  return hop(s, Y, ux, uz, test, far, g, lo, hi) || onto(s, Y, ux, uz, test, far, g, lo, hi); }
const sill = (s, Y, dx, dz, e, q, top) => Y.floor(s.x + dx * e - dz * q, s.z + dz * e + dx * q, top, .1) > top - .2;   // залазимо лише на те, на чому є де стояти: не на паркан
/* підлога, для якої шпара до 14 см між двома меблями — не яма */
const soil = (Y, x, z, y, up) => { const f = Y.floor(x, z, y, up), g = Math.min(Y.floor(x + .07, z + .07, y, up), Y.floor(x - .07, z + .07, y, up), Y.floor(x + .07, z - .07, y, up), Y.floor(x - .07, z - .07, y, up)); return g > f ? g : f; };
/* справжня опора: 14 × 14 см під центром, а не край стовпчика чи паркан завтовшки 10 см */
const firm = (Y, x, z, y, f) => { f -= .1; return Y.floor(x + .07, z + .07, y, 0) > f && Y.floor(x - .07, z + .07, y, 0) > f && Y.floor(x + .07, z - .07, y, 0) > f && Y.floor(x - .07, z - .07, y, 0) > f; };
/* перший край на промені: крок 8 см, далі ділимо навпіл до сантиметра. Вертає відстань | −1; Y.over у ній — верх речі */
const brink = (s, Y, dx, dz, from, far, lo, hi) => { for (let t = from; ; t += .08) { if (t > far) t = far; if (Y.over(s.x + dx * t, s.z + dz * t, lo, hi) > -1e8) { let a = t - .08, b = t; if (t > from) for (let k = 0; k < 3; k++) { const m = (a + b) / 2; if (Y.over(s.x + dx * m, s.z + dz * m, lo, hi) > -1e8) b = m; else a = m; } return b; } if (t >= far) return -1; } };
/* до краю далі ніж на крок — тіло мусить пройти туди, не зачепивши одвірка чи рогу */
const clearTo = (s, Y, dx, dz, t, g) => { for (let q = t - .32; q > .15; q -= .3) if (!Y.free(s.x + dx * q, s.z + dz * q, Math.max(g, s.y) + BODY.step, BODY.h[1] - BODY.step, .26)) return false; return true; };
const slim = (s, Y, dx, dz, t, top, air) => Y.free(s.x + dx * t, s.z + dz * t, top + .06, air - .02, .21);
const HAND = [.24, .17, .30, .10, 0];
/* початок; actK = 1 — униз понад 1,6 м: у кінці падає, а не спускається. Де в кінці не стати на повний зріст (навіс за вікном, плита над сходами), сідає одразу, поки лізе, і лишається присівши: інакше опинився б головою в твердому.
   e — весь шлях, tf і tb — ближній і дальній краї, top — верх (для «нагору» tb = 9: не спускається) */
function begin(s, Y, act, dx, dz, e, tf, tb, top, g) { const x = s.x + dx * e, z = s.z + dz * e, f = soil(Y, x, z, top + .05, 0), air = top + .05 - f >= 1.6, lo = air ? top + .17 : f + BODY.step, hi = air ? top + 1.55 : f + BODY.h[0];
  if (!s.stance && !Y.free(x, z, lo, hi - lo - .003, BODY.r - .02)) { const [a, b] = [MOVE.stance[0][1], MOVE.stance[1][0]]; s.stT = s.stT && s.stF === 1 ? Math.max(1, Math.round((1 - s.stT / b) * a)) : a; s.stF = 0; s.stance = 1; }
  const v0 = Math.max(0, s.vx * dx + s.vz * dz), q = clamp((v0 - 1) / (MOVE.sprint - 1), 0, 1), low = clamp((.85 - top + g) / .4, 0, 1), wide = tb < 8 ? clamp((tb - tf - .3) / .8, 0, 1) : 0, n = act === 4 ? Math.round(MOVE.window + 2 - 3 * q + 3 * wide) : Math.round(MOVE.vault + 1 - q - 2 * low + 5 * wide), T = n * DT, v1 = act === 4 ? clamp(v0 * .62, 1.6, 3.8) : clamp(v0 * .8, 1.9, 5), a = Math.min(14, Math.round(v0 * (act === 4 ? .84 - .14 * q : 1) * T / e * 5)), c = Math.min(14, Math.max(2, Math.round(v1 * T / e * 5)));
  s.vS = a | c << 4; s.vR = Math.max(62, when((tf - .10) / e, a / 5, c / 5)); s.vD = tb < 8 ? Math.max(s.vR + 5, when((tb + .08) / e, a / 5, c / 5)) : 250; s.vY0 = cm(s.y); s.vY1 = cm(air ? Math.max(top - 1.30, f + .30) : f); s.fallY = cm(top + .04);
  s.act = act; s.actN = s.actT = n; s.actK = air ? 1 : 0; s.vx = dx * e / T; s.vz = dz * e / T; s.vy = 0; s.air = 0; s.lean = 0;
  LEDGES.Y = Y; { const o = (LEDGES.n++ & 15) * 20, L = LEDGES.a; L[o] = s.x; L[o + 1] = s.y; L[o + 2] = s.z; L[o + 3] = dx; L[o + 4] = dz; L[o + 5] = tf; L[o + 6] = tb < 8 ? tb : e; L[o + 7] = top; L[o + 8] = f; L[o + 9] = act; L[o + 10] = e; L[o + 11] = v0; L[o + 12] = n; L[o + 13] = a / 5; L[o + 14] = c / 5; L[o + 15] = air ? 1 : 0; L[o + 16] = s.stance;
    /* куди лягає ліва долоня: на той самий верх, не на одвірок і не повз край */
    const w = tb < 8 ? Math.min(v0 < 2 ? .20 : .13, (tb - tf) * (v0 < 2 ? .72 : .5)) : v0 < 2 ? .18 : .11; let hq = .20, hy = top; for (const q of HAND) { const h = Y.over(s.x + dx * (tf + w) + dz * q, s.z + dz * (tf + w) - dx * q, top - .3, top + .4); if (h > top - .14 && h < top + .06) { hq = q; hy = h; break; } } L[o + 17] = hq; L[o + 18] = hy; L[o + 19] = w; } return true; }
/* перелізти нікуди (за річчю стіна чи інша річ) — залазить нагору й стоїть: ліжко, стіл, ящик під стіною. Заодно це вихід із кожної кишені між меблями */
function onto(s, Y, ux, uz, test, far, g, lo, hi) { const air = BODY.h[1];
  for (const a of TURN) { const c = cos(a), q = sin(a), dx = ux * c + uz * q, dz = uz * c - ux * q, tf = brink(s, Y, dx, dz, .16, Math.max(MOVE.vaultReach, far * (1 - .8 * Math.abs(a))), lo, hi); if (tf < 0) continue; const top = Y.over(s.x + dx * tf, s.z + dz * tf, lo, hi); if (top > hi || !clearTo(s, Y, dx, dz, tf, g)) continue;
    for (let e = tf + .08; e < tf + .7; e += .1) { let x = s.x + dx * e, z = s.z + dz * e; if (Y.over(x, z, lo, hi) > hi) break; for (let k = 0; k < 4 && Y.pushAt(x, z, BODY.r, top + .04, top + .04 + air, C) > .002; k++) { x += C.x * (C.d + .001); z += C.z * (C.d + .001); }
      const f = Y.floor(x, z, top + .05, 0), mx = x - s.x, mz = z - s.z, d2 = mx * mx + mz * mz; if (f < top - .06 || d2 < .03 || d2 > (tf + 1) * (tf + 1) || !firm(Y, x, z, top + .05, top) || !Y.free(x, z, top + .04, air + .015, BODY.r - .002) || !Y.free(s.x + mx * .5, s.z + mz * .5, top + .04, air + .015, .2)) continue;
      if (test) return true; const d = Math.sqrt(d2); return begin(s, Y, 3, mx / d, mz / d, d, Math.min(tf, d), 9, top, g); } }
  return false; }
function hop(s, Y, ux, uz, test, far, g, lo, hi) { const air = BODY.h[1];
  for (const a of TURN) { const c = cos(a), q = sin(a), dx = ux * c + uz * q, dz = uz * c - ux * q, tf = brink(s, Y, dx, dz, .28, Math.max(MOVE.vaultReach, far * (1 - .8 * Math.abs(a))), lo, hi); if (tf < 0) continue; let top = Y.over(s.x + dx * tf, s.z + dz * tf, lo, hi), tb = tf, t, wall = top > hi; if (wall || !clearTo(s, Y, dx, dz, tf, g)) continue;
    for (t = tf + .05; t < tf + 1.25; t += .05) { const h = Y.over(s.x + dx * t, s.z + dz * t, lo, hi); if (h < -1e8) { if (t - tb > .11) break; continue; } if (h > hi) { wall = true; break; } tb = t; if (h > top) top = h; }
    const deep = tb - tf > 1.05 || wall, m = deep ? tf + .4 : (tf + tb) / 2; if (wall && tb - tf < .75) continue;
    const mx = s.x + dx * m, mz = s.z + dz * m; if (!Y.free(mx, mz, top + .04, air + .015, .27)) continue; const lid = (Y.over(mx, mz, lo, hi), Y.lid), win = !deep && lid < top + 1.75;
    /* куди стане: стовп від землі (з висоти — від колін того, хто повис) до верху вільний — не в сусідній паркан і не в поруччя. Хто біжить, приземляється далі: на вільному й рівному */
    const v = Math.max(0, s.vx * dx + s.vz * dz), more = deep ? 0 : clamp((v - 1.5) / 4.8, 0, 1) * (win ? .2 : .6); let e = -1, f0 = 0; for (let k = 0, q = deep ? tf + .42 : tb + .38; k < (deep ? 1 : 9); k++, q += .1) { const lx = s.x + dx * q, lz = s.z + dz * q, f = Y.floor(lx, lz, top + .05, 0), y = Math.max(f + BODY.step, top - 1.25), good = (e < 0 || Math.abs(f - f0) < .12) && Y.free(lx, lz, y, top + .055 + air - y, BODY.r - .002) && firm(Y, lx, lz, top + .05, f); if (good) { if (e < 0) f0 = f; e = q; if (q - tb > .37 + more) break; } else if (e > 0 || k > 2) break; }
    if (e < 0 || (deep && !(sill(s, Y, dx, dz, e, .2, top) && sill(s, Y, dx, dz, e, -.2, top) && sill(s, Y, dx, dz, e + .2, 0, top)))) continue;
    /* навскіс плече не зачепить одвірка чи рогу: вільно й над ближнім, і над дальнім краєм */
    if (!slim(s, Y, dx, dz, tf - .08, top, air) || (!deep && !slim(s, Y, dx, dz, tb + .08, top, air))) continue;
    return test || begin(s, Y, win ? 4 : 3, dx, dz, e, tf, deep ? 9 : tb, top, g); }
  return false; }
/* один такт: місце й висота прямо з формули. Угору — м'яко, униз — із розгоном; хто падає в глибину, той спускає ноги за край і відпускає його вже зі швидкістю падіння */
function over(s, Y, out) { const n = s.actN, p = n - s.actT, u = (p + 1) / n, a = (s.vS & 15) / 5, c = (s.vS >> 4) / 5, w = (vaultWay(u, a, c) - vaultWay(p / n, a, c)) * n * DT, r = s.vR / 250, d = s.vD / 250; s.x += s.vx * w; s.z += s.vz * w; s.actT--;
  if (u < r) { const k = u / r; s.y = s.vY0 + (s.fallY - s.vY0) * k * k * (3 - 2 * k); } else if (u <= d) s.y = s.fallY; else if (s.actK) { const t = (1 - d) * n * DT, h = s.fallY - s.vY1; s.y = s.fallY - h * vaultWay((u - d) / (1 - d), 0, Math.min(3, MOVE.g * t * t / h)); } else { const k = (u - d) / (1 - d); s.y = s.fallY + (s.vY1 - s.fallY) * k * k * (2 - k); }
  { const h = Y.W.hAt(s.x, s.z); if (s.y < h) s.y = h; }                                              // схил угору: ноги не під землею
  if (s.actT <= 0) { const K = s.actK, f = soil(Y, s.x, s.z, s.y, .06), v = Math.sqrt(s.vx * s.vx + s.vz * s.vz) * c; s.vx *= c; s.vz *= c; s.act = s.actT = s.actN = s.actK = 0; if (K || s.y - f > .1) { s.air = 1; s.vy = K ? -MOVE.g * (1 - d) * n * DT : -1.2; if (!K) s.fallY = cm(s.y); } else { s.y = f; s.air = 0; s.landT = v > 3.4 ? 1 : v > 2.4 ? 2 : 3; s.dep = Y.kind === -1 && f < 0 ? -f : 0; out.land = .02; duck(s, Y); } s.raise = MOVE.vaultUp; }
  seal(s); }

/* ── парашут: висота йде за розкладом (торкається рівно на такті 450), кермо до 6 м/с, вітер не пускає за 3 м від краю клітинки. Він же зносить із води (від 60 м), з дахів (від 30 м, щоб устигнути до гребеня)
   і з усього твердого внизу (останні 14 м). Нижче 7 м по землі вже йде «тінь» — тіло, що там стане: вона впирається в речі, як звичайний боєць, тож ніхто не сідає крізь дах чи в дрова ── */
const GH = { x: 0, y: 0, z: 0, px: 0, pz: 0, vx: 0, vz: 0, air: 0, stance: 0, stT: 0 }, SHORE = [5, 10, 17, 26, 38];
const under = (W, x, z) => { const h = W.hAt(x, z), d = W.deckAt(x, z); return d > h ? d : h; };                       // на міст теж можна сісти
function chute(s, inp, W, Y, out) { const n = DROPT - s.landT, left = s.landT, mv = inp.mv, str = mv >> 6, an = (mv & 63) / 64 * TAU, sy = sin(s.yaw), cy = cos(s.yaw); let wx = 0, wz = 0, acc = 6;   // landT уже зменшено: n — такт, на якому опинимось
  if (str) { const c = cos(an), q = sin(an), v = DROP.steer * str / 3; wx = (sy * c - cy * q) * v; wz = (cy * c + sy * q) * v; }
  const h = dropH(n), cx = s.cell % 10 * 100, cz = Math.floor(s.cell / 10) * 100, x0 = s.x, z0 = s.z; let g = under(W, x0, z0);
  const blow = (nx, nz, v) => { const d = wx * nx + wz * nz; if (d < v) { wx += nx * (v - d); wz += nz * (v - d); } };                       // уздовж вітру — не повільніше за v, упоперек кермо вільне
  if (h < 60 && g < .4) { let bx = 0, bz = 0; for (let k = 0; k < SHORE.length && !bx && !bz; k++) for (let i = 0; i < 12; i++) { const a = i * TAU / 12, x = x0 + sin(a) * SHORE[k], z = z0 + cos(a) * SHORE[k]; if (x > cx + 4 && x < cx + 96 && z > cz + 4 && z < cz + 96 && under(W, x, z) > .5) { bx += sin(a); bz += cos(a); } } const l = Math.sqrt(bx * bx + bz * bz); if (l > .01) { acc = 9; blow(bx / l, bz / l, clamp((60 - h) / 25, .3, 1) * 5.5); } }
  if (h < 30) { const i = W.buildingAt(x0, z0, 1.2); if (i >= 0) { const b = W.B[i], px = x0 - b.x, pz = z0 - b.z, lx = b.c * px - b.s * pz, lz = b.s * px + b.c * pz, top = b.e.top + 3, tau = left * DT - (top < 10 ? top / 4 : 2.5 + (top - 10) / 8); let nx = 0, nz = 0, e = 0, best = 1e9;
    for (let k = 0; k < 4; k++) { const ux = k === 0 ? 1 : k === 1 ? -1 : 0, uz = k === 2 ? 1 : k === 3 ? -1 : 0, d = k < 2 ? b.e.hw + 1.3 - ux * lx : b.e.hd + 1.3 - uz * lz, qx = b.c * ux + b.s * uz, qz = -b.s * ux + b.c * uz, x = x0 + qx * d, z = z0 + qz * d, m = x < cx + 3.2 || x > cx + 96.8 || z < cz + 3.2 || z > cz + 96.8 ? d + 200 : d; if (m < best) { best = m; e = d; nx = qx; nz = qz; } }   // найближчий бік, за яким ще своя клітинка: дім стоїть і на її межі
    acc = 14; blow(nx, nz, clamp(e / (tau > .4 ? tau : .4), 1.5, 8)); } }
  if (h < 14 && left > 0 && Y.pushAt(x0, z0, .85, g + BODY.step, s.y + 1.8, C) > .02) { const tau = left * DT - .35; acc = 14; blow(C.x, C.z, clamp(C.d / (tau > .25 ? tau : .25), 1.2, 7)); }
  { const dx = wx - s.vx, dz = wz - s.vz, d = Math.sqrt(dx * dx + dz * dz), a = acc * DT; if (d <= a) { s.vx = wx; s.vz = wz; } else { s.vx += dx / d * a; s.vz += dz / d * a; } }
  const lim = (v, d) => { const m = Math.sqrt(2 * 7 * Math.max(0, d)); return v > m ? m : v; }; s.vx = s.vx > 0 ? lim(s.vx, cx + 97 - s.x) : -lim(-s.vx, s.x - cx - 3); s.vz = s.vz > 0 ? lim(s.vz, cz + 97 - s.z) : -lim(-s.vz, s.z - cz - 3);
  if (g < -.9) { W.nAt(s.x, s.z, n3); const l = Math.sqrt(n3[0] * n3[0] + n3[2] * n3[2]); if (l > 1e-3) { const vn = (s.vx * n3[0] + s.vz * n3[2]) / l; if (vn > 0) { s.vx -= vn * n3[0] / l; s.vz -= vn * n3[2] / l; } } }   // далі шельфу — ні
  s.x = clamp(s.x + s.vx * DT, cx + 2, cx + 98); s.z = clamp(s.z + s.vz * DT, cz + 2, cz + 98);
  if (h < 7) { GH.x = s.x; GH.z = s.z; GH.px = x0; GH.pz = z0; GH.y = under(W, s.x, s.z); GH.vx = s.vx; GH.vz = s.vz; if (Y.push(GH)) { s.x = GH.x; s.z = GH.z; s.vx = GH.vx; s.vz = GH.vz; } } g = under(W, s.x, s.z);
  const y0 = s.y, e = y0 - g - dropH(n - 1), y1 = y0 - (dropH(n - 1) - h) - e * (left < 30 ? 1 / (left + 1) : .035); s.y = left <= 0 ? g : Math.max(y1, g + .02); s.vy = (s.y - y0) / DT; s.fallY = cm(s.y);
  if (left <= 0) { s.air = 0; s.vy = 0; s.y = Y.floor(s.x, s.z, g + .1, .4); s.dep = Y.kind === -1 && s.y < 0 ? -s.y : 0; s.vx *= .5; s.vz *= .5; s.landT = 8; out.landed = 1; }
  seal(s); }
/* поставити під парашут: зерно висадки в клітинці */
export function startDrop(s, W, x, z, cell) { s.cell = cell; s.x = fx(x); s.z = fx(z); s.y = fx(W.hAt(x, z) + DROP.h); s.vx = s.vy = s.vz = 0; s.air = 2; s.landT = DROPT; s.stance = s.stF = s.stT = 0; s.act = s.actT = 0; s.fallY = 0; s.dep = 0; }
