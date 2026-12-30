/* core/rules.js — УСІ числа гри. Іншого місця для чисел немає. Час: с, якщо не сказано «тіків» (1/30 с). */
import { clamp } from './num.js';
export const TIME = { map: 120, lock: 3, drop: 15, over: 25, end: 563, grace: 35, body: 3, afk: 20, lost: 3, order: 20 };
export const DROP = { h: 110, v1: 8, t1: 12.5, v2: 4, steer: 6 };                                    // висота над землею: 110 − 8t до t1, далі 4 м/с
export const BODY = { r: .30, h: [1.79, 1.12, .40], cam: [1.50, .94, .32], gun: [1.42, .86, .26], side: .10, muzzle: .60, step: .40, head: .13, sight: .066 };   // [стоячи, навпочіпки, лежачи]
export const MOVE = { jog: 4.7, sprint: 6.3, crouch: 2.4, aim: 2.4, prone: .9, heal: 2.3, back: .8, wade: .5, acc: 28, dec: 36, air: 6, g: 9.8, jump: 3.45, sprintCone: .60, raise: 7,
  stance: [[0, 8, 22], [8, 0, 16], [26, 18, 0]],                                                       // тіків на зміну постави [з][в]
  vaultLo: .45, vaultHi: 1.35, vault: 17, window: 24, vaultReach: .75, vaultRun: .55, vaultUp: 5, early: 14, ahead: .33, lean: .30, leanA: .21, leanT: 6, fall0: 4, fallK: 12, hurt: .85, hurtT: 8, slope: .90 };
export const CAP = 200, HP = 100, CUT = [0, .30, .40, .50], WEAR = [0, 80, 110, 150], WEARH = [0, 50, 70, 90];     // частка, яку знімає броня; скільки вона вбирає
/* зброя: tick — тіків між пострілами; auto; mag; rel — тіків на перезарядку (дробовик: на набій); b/h/l — шкода тулуб/голова/кінцівки; n — дробин; v — м/с; f — [повна до, найменша від, множник];
   zero — м; ads — тіків до прицілювання; hip/aim — розкид, рад; up/side — віддача на постріл, рад; cal — калібр 0 дрібний, 1 гвинтівковий, 2 дріб */
export const GUNS = [null,
  { id: 'pistol',  ui: 'Пистолет',    tick: 6,  auto: 0, mag: 15, rel: 48, b: 23, h: 52,  l: 17, n: 1, v: 340, f: [20, 60, .6],    zero: 60,  ads: 6,  hip: .010, aim: .0012, up: .0140, side: .0030, cal: 0, hear: 260 },
  { id: 'smg',     ui: 'ПП',          tick: 2,  auto: 1, mag: 30, rel: 60, b: 15, h: 33,  l: 12,  n: 1, v: 380, f: [25, 80, .6],    zero: 60,  ads: 7,  hip: .009, aim: .0014, up: .0040, side: .0030, cal: 0, hear: 300 },
  { id: 'rifle',   ui: 'Автомат',     tick: 3,  auto: 1, mag: 30, rel: 72, b: 21, h: 48,  l: 16, n: 1, v: 600, f: [70, 200, .75],  zero: 60,  ads: 8,  hip: .010, aim: .0009, up: .0068, side: .0036, cal: 1, hear: 450 },
  { id: 'carbine', ui: 'Карабин',     tick: 8,  auto: 0, mag: 15, rel: 78, b: 38, h: 90,  l: 28, n: 1, v: 680, f: [110, 260, .8],  zero: 120, ads: 10, hip: .014, aim: .0006, up: .0175, side: .0045, cal: 1, hear: 500 },
  { id: 'shotgun', ui: 'Дробовик',    tick: 30, auto: 0, mag: 5,  rel: 17, b: 13, h: 19,  l: 9,  n: 8, v: 340, f: [8, 30, .3],     zero: 20,  ads: 8,  hip: .034, aim: .0270, up: .0430, side: .0080, cal: 2, hear: 450 },
  { id: 'sniper',  ui: 'Снайперская', tick: 45, auto: 0, mag: 5,  rel: 96, b: 105, h: 220, l: 65, n: 1, v: 760, f: [999, 1000, 1],  zero: 120, ads: 13, hip: .045, aim: .0003, up: .0520, side: .0060, cal: 1, hear: 600 }];
/* ніж: є в кожного від старту, у сумці місця не займає — «слот» 3 (клавіша X). g — чим його видно в мережі й на бійцеві (1…6 — GUNS), kill — «чим» у події die (7 граната, 8 снаряд). tick — тіків між ударами, hit — від замаху до дотику, reach — від очей до тіла, м;
   b/l — тулуб і кінцівки спереду (два удари), h/back — голова й спина (один, хоч би яка броня); behind — косинус: удар у спину, коли жертва дивиться від мене не далі ніж на 60° */
/* порожні руки (клавіша X): run і jog — у скільки разів швидше, ніж зі зброєю; удари b/l/h/back — до броні */
export const FIST = { slot: 3, g: 7, kill: 9, ui: 'Кулаки', tick: 13, hit: 4, draw: 16, reach: 1.6, b: 20, l: 14, h: 24, back: 24, behind: .5, run: 1.15, jog: 1.1 };
export const AMMO = { ui: ['9 мм', 'Винтовочные', 'Дробь'], pack: [30, 30, 10], cap: [[90, 120, 20], [120, 180, 30], [150, 240, 40]] };   // cap[рюкзак][калібр]
export const RECOIL = { burst: 5, after: .62, hipK: 1.25, crouch: .85, prone: .70, grip: .80, phone: .65, noise: .15, hold: 4, back: .60, tau: 8 };   // після burst пострілів підйом ×after; за hold тіків тиші вертається back частки зі сталою tau тіків
export const SPREAD = { move: .004, sprint: .020, air: .050, crouch: .8, prone: .6 }, SWAY = { aim: [.0021, .0014, .0005], hz: .25, tired: 3, tiredAfter: 6, scoped: .5 };
export const FALL = (g, d) => { const f = GUNS[g].f; return 1 + (f[2] - 1) * clamp((d - f[0]) / (f[1] - f[0]), 0, 1); };
export const ZERO = GUNS.map(g => g ? (BODY.sight + 4.9 * (g.zero / g.v) ** 2) / g.zero : 0);            // кут, на який ствол піднято над лінією прицілювання, рад
export const HEAL = { band: { t: 90, hp: 20, max: 75 }, med: { t: 180, hp: 100, max: 100 }, drink: { t: 90, rate: 1, dur: 30 }, slots: [4, 7, 10] };
export const NADE = { fuse: 105, v: 15, r0: 2, r1: 8, dmg: 90, wall: .2, bounce: .35 }, SMOKE = { r: 5, grow: 2, life: 18 }, SOFT = .6;   // SOFT — шкода крізь двері й тонкий паркан
/* зона: [очікування, рух, радіус після, шкода/с, найбільший зсув центра] */
export const ZONE = { r0: 760, soft: 3, small: { under: 40, wait: 45, close: 110 }, tempo: [.8, 1, 1.2], run: 4.5, look: 5, first: 330, side: [.62, .62, .55, .53, .47, .36, 0], st: [[70, 135, 400, .8, 390], [22, 80, 235, 1.5, 290], [16, 60, 135, 2.5, 205], [14, 45, 75, 4, 60], [12, 32, 38, 6, 0], [10, 24, 16, 9, 0], [8, 20, 0, 14, 0]] };   // рішення власника 30.12.2026: маленька зона не їздить — коло 135 → 75 лягає цілком усередині попереднього, а з 75 м стискається на місці (зсув 0)
    // останнє число — найбільший зсув середини; зсув завжди не менший за side × нього (підібрано так, щоб середина лишалась у наступному колі не частіше за випадкову точку), тож середина кола НЕ безпечніша за край (слово власника: «ставати в центр» не має працювати); first — перше коло на всій карті; run — край стіни ніколи не швидший за біг (4,7 м/с): якщо коло далеко, рух довший за таблицю, а очікування на стільки ж коротше, але не менше за look секунд
/* площа бою n×n клітинок, яку стрімер лишив на карті перед стартом (10 — уся карта). wait — скільки секунд до першого звуження, grace — до якої секунди ніхто не нападає першим, long — з якою довгою зброєю всі починають */
export const AREA = { 1: { wait: 28, grace: 17 }, 2: { wait: 20, grace: 18 }, 3: { wait: 20, grace: 20 }, 5: { wait: 35, grace: 25 }, 7: { wait: 50, grace: 30 } };
export const areaOf = a => { if (!a) return null; const c = (v, m) => Math.max(1, Math.min(10, (v ?? m ?? 10) | 0)), w = c(a.w, a.n), h = c(a.h, a.n); if (w * h >= 100) return null; const x = Math.max(0, Math.min(10 - w, a.x | 0)), y = Math.max(0, Math.min(10 - h, a.y | 0)), q = Math.sqrt(w * h), n = [1, 2, 3, 5, 7].reduce((b, k) => Math.abs(k - q) < Math.abs(b - q) ? k : b, 1); return { x, y, w, h, n, cx: (x + w / 2) * 100, cz: (y + h / 2) * 100, r: Math.hypot(w, h) * 51 + 10 }; };   // {x, y — ліва верхня клітинка, w × h клітинок (або n × n)} → ще n — рядок AREA, cx, cz — середина, r — перше коло; null — уся карта
export const zoneU = (q, C) => { const w = Math.min(ZONE.soft, C / 2), v = 1 / (C - w); return q <= 0 ? 0 : q >= C ? 1 : q < w ? v * q * q / (2 * w) : q > C - w ? 1 - v * (C - q) * (C - q) / (2 * w) : v * (q - w / 2); };   // м'який старт і зупинка
export const EVENTS = { shell: { t: [150, 265, 350], r: 55, warn: 10, n: 16, dur: 16, dmg: 90, r0: 2, r1: 7, lastStage: 3 }, crate: { t: [180, 340], fly: 25, lastStage: 4 } };
/* лут: перша річ у будинку — завжди довга зброя з пачкою набоїв; решта за вагами */
export const LOOT = { per: { hut: 3, garage: 3, cottage: 5, shop: 7, house2: 8, barn: 5, barrack: 8, hall: 8, block3: 16 }, second: { block3: 2, hall: 1, barrack: 1, shop: 1 }, gun: { rifle: 32, smg: 28, shotgun: 18, carbine: 16, sniper: 6 },
  rest: { ammo: 22, band: 15, med: 7, drink: 7, helm1: 10, helm2: 5, vest2: 6, bag1: 6, bag2: 2, dot: 0, x3: 3, grip: 3, supp: 2, gren: 4, smoke: 3 }, near: 45, perCell: 6, gunsPerCell: 2, gunsPerSoldier: 1.2, bag: 60 };
export const ITEMS = ['', 'pistol', 'smg', 'rifle', 'carbine', 'shotgun', 'sniper', 'ammo0', 'ammo1', 'ammo2', 'band', 'med', 'drink', 'helm1', 'helm2', 'helm3', 'vest2', 'vest3', 'bag1', 'bag2', 'dot', 'x3', 'grip', 'supp', 'gren', 'smoke', 'deadbag', 'crate'];   // номер у мережі = індекс; 1…6 збігаються з GUNS
export const START = { gun: 1, mag: 15, ammo: [30, 0, 0], vest: 1, helm: 0, bag: 0, gren: 1, smoke: 0, band: 1, med: 0, drink: 0 };
/* ШІ */
export const AI = { person: .70, filler: [.40, .55], fill: 60, miss: 1.55, soft: 1.3, react: [.32, .70], side: .60, notice: [[20, .33], [100, 1.6]], see: 115, scoped: 240, fov: 2.1, turn: 3.8, settle: [.10, .28], burst: [2, 5], gap: [.45, .95], scope: [.85, 1.6], onOne: 1, hit: [[10, .31], [30, .22], [60, .12], [100, .04]],
  pace: [[0, 1], [15, 1], [45, .97], [85, .88], [220, .64], [322, .42], [398, .26], [457, .15], [501, .08], [535, .04], [563, .01]] };
