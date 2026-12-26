/* view/sounds.js — список звуків гри: гучність, висота, дальність, пріоритет, запасний старий файл. Самі файли — public/sfx/br3-<ім'я>.mp3, їх опис — data/sfx.json (обидва пише tools/br3_sfx.mjs). Грає все це view/audio.js.
   Рядок:  v — гучність у дБ відносно власного пострілу автомата (0) · p — розкид висоти ± · g — розкид гучності ± дБ · r — чутно до, м · ref — до цієї відстані, м, майже не тихне
           b — шина · q — пріоритет (голосів мало: витісняють найнижчий) · m — скільки разом · s — скільки йде в луну кімнати · air — за скільки метрів глухне втричі
           f — чужий файл замість свого · old — [старий файл(и), висота, глухість 0…1, ± дБ], поки нового нема · gap — не частіше ніж раз на стільки секунд · loop · rest — вантажити після старту (телефон не вантажить; must — вантажить, коли знадобиться)
   Гучність міняти тут: файли вже зведено до однакової. */
export const OWN = 0, SHOT = 1, STEP = 2, WORLD = 3, UI = 4, AMB = 5;
const S4 = ['br-step1', 'br-step2', 'br-step3', 'br-step4'];
export const SND = {
  // ── постріли зблизька: власний і чужий ближче ніж 60–90 м ──
  pistol: { v: -2.5, p: .025, g: .8, ref: 40, b: SHOT, q: 9, m: 5, s: .5, air: 140, old: ['br-shot', 1.22] },
  smg: { v: -3.5, p: .025, g: .8, ref: 40, b: SHOT, q: 9, m: 6, s: .5, air: 140, old: ['br-shot', 1.12] },
  rifle: { v: 0, p: .02, g: .8, ref: 40, b: SHOT, q: 9, m: 6, s: .5, air: 140, old: ['br-shot', .94] },
  carbine: { v: 1, p: .02, g: .6, ref: 42, b: SHOT, q: 9, m: 4, s: .5, air: 140, old: ['br-shot2', .96] },
  shotgun: { v: 1.5, p: .02, g: .6, ref: 40, b: SHOT, q: 9, m: 4, s: .5, air: 130, old: ['br-shotgun', .92] },
  sniper: { v: 2.5, p: .015, g: .5, ref: 46, b: SHOT, q: 9, m: 3, s: .5, air: 150, old: ['br-sniper', .94] },
  supp: { v: -10, p: .03, g: 1, ref: 26, b: SHOT, q: 7, m: 6, s: .35, air: 95, old: ['br-shot', 1.1, .2] },
  // ── ті самі постріли здалеку й луна під власним ──
  'far-light': { v: -7, p: .05, g: .9, ref: 110, b: SHOT, q: 5, m: 6, s: .2, air: 330, old: ['br-shot', 1.02, .26, -2] },
  'far-rifle': { v: -4.5, p: .05, g: .9, ref: 140, b: SHOT, q: 5, m: 8, s: .2, air: 330, old: ['br-shot2', .84, .22, -2] },
  'far-heavy': { v: -3, p: .04, g: .8, ref: 160, b: SHOT, q: 5, m: 5, s: .2, air: 360, old: ['br-sniper', .8, .2, -2] },
  'tail-field': { v: -12, p: .05, g: 1, b: OWN, q: 5, m: 2, s: 0 },
  'tail-room': { v: -7, p: .05, g: 1, b: OWN, q: 6, m: 2, s: 0 },
  // ── руки зі зброєю ──
  'mag-out': { v: -18, r: 16, ref: 3, b: OWN, q: 6, m: 2, s: .2, old: ['br-magout', 1] },
  'mag-in': { v: -16, r: 16, ref: 3, b: OWN, q: 6, m: 2, s: .2, old: ['br-magin', 1] },
  bolt: { v: -15, r: 16, ref: 3, b: OWN, q: 6, m: 2, s: .2, old: ['br-boltact', 1.05] },
  slide: { v: -17, r: 16, ref: 3, b: OWN, q: 6, m: 2, s: .2, old: ['br-boltact', 1.35] },
  shell: { v: -18, p: .04, r: 16, ref: 3, b: OWN, q: 6, m: 2, s: .2, old: ['br-magin', 1.35] },
  pump: { v: -12, gap: .3, r: 24, ref: 4, b: OWN, q: 6, m: 2, s: .25, old: ['br-pump', 1] },
  sbolt: { v: -12, gap: .5, r: 24, ref: 4, b: OWN, q: 6, m: 2, s: .25, old: ['br-bolt', 1] },
  dry: { v: -17, r: 10, ref: 3, b: OWN, q: 6, m: 2, s: .15, old: ['br-empty', 1] },
  cloth: { v: -26, p: .07, g: 2, r: 12, ref: 2.5, b: OWN, q: 2, m: 3, s: .1, old: ['br-ads', 1] },
  gear: { v: -26, p: .07, g: 2.5, r: 20, ref: 4, b: OWN, q: 2, m: 6, s: .15, old: ['br-ads', .66, .5] },
  // ── кроки: чужі — рівень на 1 м; власні тихіші (OWNSTEP) ──
  'step-grass': { v: -8.5, p: .06, g: 1.5, r: 34, ref: 8, b: STEP, q: 7, m: 10, s: .1, old: [S4, .94, .5] },
  'step-soil': { v: -8, p: .06, g: 1.5, r: 34, ref: 8, b: STEP, q: 7, m: 10, s: .15, old: [S4, 1.02, .7] },
  'step-stone': { v: -7.5, p: .05, g: 1.5, r: 36, ref: 8, b: STEP, q: 7, m: 10, s: .4, old: [S4, 1.18] },
  'step-wood': { v: -7, p: .05, g: 1.5, r: 36, ref: 8, b: STEP, q: 7, m: 10, s: .4, old: [S4, .8, .6] },
  'step-water': { v: -7, p: .07, g: 1.5, r: 38, ref: 8, b: STEP, q: 7, m: 8, s: .1, old: [S4, .68, .6] },
  land: { v: -9, r: 36, ref: 7, b: STEP, q: 7, m: 3, s: .3, old: ['br-jland', 1] },
  palm: { v: -13, p: .05, r: 24, ref: 4, b: OWN, q: 6, m: 2, s: .3, old: ['br-step3', .72, .5] },
  // ── кулі ──
  crack: { v: -4, p: .06, g: 1.5, r: 16, ref: 5, b: SHOT, q: 8, m: 4, s: .15, old: ['br-whiz', 1.7] },
  whiz: { v: -9, p: .09, g: 1.5, r: 9, ref: 2.5, b: SHOT, q: 7, m: 3, s: .1, old: ['br-whiz', 1] },
  'hit-wood': { v: -9, p: .08, g: 2, r: 46, ref: 5, q: 4, m: 4, old: ['br-step3', 1.35] },
  'hit-stone': { v: -8, p: .08, g: 2, r: 46, ref: 5, q: 4, m: 4, old: ['br-step3', 1.75] },
  'hit-metal': { v: -9, p: .07, g: 2, r: 60, ref: 6, q: 4, m: 3, old: ['br-clink', 1.25] },
  'hit-soil': { v: -11, p: .09, g: 2, r: 40, ref: 5, q: 4, m: 4, s: .05, old: ['br-step2', 1.2, .5] },
  'hit-glass': { v: -9, p: .05, g: 1, r: 46, ref: 6, q: 5, m: 2, old: ['br-clink', 1.7] },
  'hit-body': { v: -10, p: .07, g: 1.5, r: 36, ref: 5, q: 5, m: 3, old: ['br-hurt', 1.05] },
  'hit-helmet': { v: -8, p: .04, g: 1, r: 40, ref: 6, q: 6, m: 2, old: ['br-clink', .92] },
  punch: { v: -6, p: .06, g: 1.2, r: 26, ref: 4, b: OWN, q: 8, m: 3, s: .15, old: ['br-hurt', .92] },
  swing: { v: -15, p: .07, g: 1.5, r: 14, ref: 3, b: OWN, q: 6, m: 3, s: .1, old: ['br-ads', 1.3] },
  hurt: { f: 'hit-body', v: -5, p: .05, g: 1, b: OWN, q: 8, m: 2, s: .1, old: ['br-hurt', .96] },
  // ── позначки й тіло ──
  mark: { v: -16, p: .02, g: .5, b: UI, q: 8, m: 3, s: 0, old: ['br-hit', 1] },
  kill: { v: -12, p: 0, g: 0, b: UI, q: 9, m: 2, s: 0, old: ['br-kill', 1] },
  tick: { f: 'mark', v: -26, p: .02, g: 0, b: UI, q: 5, m: 2, s: 0, old: ['br-empty', 1.3] },
  heart: { v: -17, p: .01, g: .5, b: UI, q: 6, m: 1, s: 0, old: ['br-heart', 1] },
  death: { v: -11, p: .04, r: 45, ref: 6, b: STEP, q: 7, m: 2, s: .25, old: ['br-death', 1] },
  // ── гранати ──
  pin: { v: -18, r: 16, ref: 3, b: OWN, q: 7, m: 2, s: .15, old: ['br-pin', 1] },
  bounce: { v: -12, p: .06, g: 1, r: 42, ref: 5, b: STEP, q: 7, m: 5, s: .35, old: ['br-clink', .62, .4] },
  'boom-near': { v: 5, p: .03, g: .5, ref: 30, b: SHOT, q: 9, m: 4, s: .5, air: 150, old: ['br-boom', 1] },
  'boom-far': { v: 0, p: .05, g: 1, ref: 90, b: SHOT, q: 8, m: 4, s: .2, air: 420, old: ['br-boom', .76, .16] },
  smoke: { v: -11, p: .03, r: 50, ref: 6, q: 5, m: 2, s: .2, rest: 1, old: ['br-magout', .55, .8] },
  // ── лікування ──
  bandage: { v: -20, p: .05, r: 12, ref: 3, b: OWN, q: 5, m: 2, s: .15, old: ['br-ads', .88] },
  medkit: { v: -18, p: .02, r: 12, ref: 3, b: OWN, q: 5, m: 2, s: .15, old: [['br-ads', 'br-pin', 'br-pin'], 1.1] },
  drink: { v: -18, p: .02, r: 12, ref: 3, b: OWN, q: 5, m: 2, s: .15, old: [['br-empty', 'br-ads', 'br-ads'], .9] },
  // ── двері й речі ──
  'door-open': { v: -9, p: .05, r: 28, ref: 4, b: STEP, q: 6, m: 3, s: .4, old: ['br-boltact', .55] },
  'door-shut': { v: -8, p: .05, r: 28, ref: 4, b: STEP, q: 6, m: 3, s: .4, old: ['br-boltact', .47] },
  pick: { v: -19, p: .06, r: 12, ref: 3, b: OWN, q: 5, m: 2, s: .15, old: ['br-magin', .92] },
  armour: { v: -16, p: .03, r: 14, ref: 3, b: OWN, q: 5, m: 2, s: .15, old: ['br-ads', .8, 1, 3] },
  // ── повітря, зона, місце (петлі: v — рівень постійного звуку) ──
  chute: { v: -7, p: .02, b: OWN, q: 7, m: 1, s: 0, old: ['br-chute', 1] },
  wind: { v: -28, b: AMB, loop: 1, old: null },
  plane: { v: -15, b: AMB, loop: 1, rest: 1, old: ['br-plane', 1] },
  'zone-wall': { v: -13, b: AMB, loop: 1, rest: 1, old: ['br-storm', 1] },
  'zone-in': { v: -14, b: AMB, loop: 1, rest: 1, must: 1, old: ['br-storm', 1.22] },
  'amb-forest': { v: -39, b: AMB, loop: 1, rest: 1, old: ['br-amb', 1] },
  'amb-field': { v: -40, b: AMB, loop: 1, rest: 1, old: ['br-amb', 1] },
  'amb-shore': { v: -38, b: AMB, loop: 1, rest: 1, old: null },
  // ── знаки ──
  start: { v: -12, p: 0, g: 0, b: UI, q: 8, m: 2, s: 0, old: ['br-beep', 1] },
  warn: { f: 'start', v: -11, p: 0, g: 0, b: UI, q: 8, m: 1, s: 0, old: ['br-siren', 1] },
  win: { v: -10, p: 0, g: 0, b: UI, q: 9, m: 1, s: 0, rest: 1, old: ['br-win', 1] },
};
/* зброя за номером GUNS: свій файл, дальній файл і його висота, глушник [висота, ± дБ], луна ± дБ */
export const GUN = [null, { near: 'pistol', far: 'far-light', fr: 1.05, supp: [1.24, -2], tail: -4 }, { near: 'smg', far: 'far-light', fr: .97, supp: [1.12, -1.5], tail: -5 }, { near: 'rifle', far: 'far-rifle', fr: 1.02, supp: [1, 0], tail: 0 }, { near: 'carbine', far: 'far-rifle', fr: .9, supp: [.9, 1], tail: 1 }, { near: 'shotgun', far: 'far-heavy', fr: 1.12, supp: [.82, 2], tail: 1 }, { near: 'sniper', far: 'far-heavy', fr: .95, supp: [.76, 3], tail: 3 }];
/* поверхня W.floorKind → крок, висота, ± дБ:  луг, стерня, пшениця, ліс, ґрунт, асфальт, двір, берег, бетон, вода, дерево, цемент, метал */
export const FEET = [['step-grass', 1, 0], ['step-grass', 1.06, .5], ['step-grass', .95, 1.5], ['step-grass', .92, 0], ['step-soil', 1, 0], ['step-stone', .97, -1], ['step-soil', 1.04, 0], ['step-soil', .94, 0], ['step-stone', 1, 0], ['step-water', 1, 0], ['step-wood', 1, 0], ['step-stone', 1.05, 0], ['step-stone', 1.16, 2]];
export const HARD = [0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1, 1, 1];                                 // на цьому гільза й граната дзвенять
/* матеріал влучання (core/ray.js + 8 скло, 9 тіло) → звук, висота, ± дБ */
export const HITS = [['hit-stone', 1.05, -1], ['hit-wood', 1, 0], ['hit-metal', 1, 0], ['hit-stone', .96, 0], ['hit-soil', 1, 0], ['hit-soil', 1.18, -4], ['step-water', 1.25, -2], ['cloth', 1.3, 8], ['hit-glass', 1, 0], ['hit-body', 1, 0]];
/* рух рук (render/arms.js, події A.events) → [звук, ± дБ, висота, номер шматка]; зброя міняє механіку: див. MECH */
export const HAND = {
  magout: [['mag-out', 0, 1]], magin: [['mag-in', 0, 1]], bolt: [['bolt', 0, 1]], pump: [['pump', -2, 1]], shell: [['shell', 0, 1]], grab: [['cloth', -5, 1.15]], take: [['cloth', 0, 1]], stow: [['cloth', -1, .92]], toss: [['cloth', 0, .88]], drop: [['cloth', -1, .9]],
  pin: [['pin', 0, 1]], throw: [['cloth', 4, 1.12], ['gear', 2, 1.1]], tear: [['armour', -6, 1.28]], wrap: [['bandage', 0, 1]], press: [['bandage', -3, .9]], open: [['medkit', 0, 1, 0]], cap: [['medkit', 0, 1, 1]], stab: [['medkit', 0, 1, 2]], can: [['drink', 0, 1, 0]], gulp: [['drink', 0, 1, 1]], push: [['palm', -7, 1.1]],
  plant: [['palm', 0, 1], ['cloth', 2, .95]], swing: [['gear', 2, 1]], swap: [['cloth', 2, 1], ['gear', 3, 1]], ready: [['bolt', -9, 1.1]], slash: [['swing', 0, 1]], bare: [['cloth', 2, 1.15]],
  /* інші назви тих самих рухів */
  hand: 'plant', palm: 'plant', sill: 'plant', reach: 'take', rack: 'bolt', charge: 'bolt', slide: 'bolt', latch: 'bolt', draw: 'ready', raise: 'ready', holster: 'swap', lower: 'swap', legs: 'swing', kick: 'swing', drink: 'gulp', cut: 'tear', zip: 'open' };
export const MECH = { 1: { 'mag-out': ['mag-out', 1.24, -1.5], 'mag-in': ['mag-in', 1.24, -1], bolt: ['slide', 1, 0] }, 2: { 'mag-out': ['mag-out', 1.1, 0], 'mag-in': ['mag-in', 1.1, 0], bolt: ['bolt', 1.12, -1] }, 4: { 'mag-out': ['mag-out', .94, 0], 'mag-in': ['mag-in', .94, .5], bolt: ['bolt', .92, 1] }, 5: { bolt: ['pump', 1, -1], 'mag-in': ['shell', 1, 0] }, 6: { 'mag-out': ['mag-out', .9, 0], 'mag-in': ['mag-in', .9, .5], bolt: ['sbolt', 1, 0] } };
/* чужі дії поруч: дія → [частка дії, звук, ± дБ до власного, м] */
export const DEEDS = [null, [[.22, 'mag-out', 6, 16], [.7, 'mag-in', 6, 18]], [[.15, 'bandage', 5, 12], [.42, 'bandage', 5, 12], [.7, 'bandage', 5, 12]], [[.12, 'palm', 3, 24], [.3, 'gear', 8, 16], [.9, 'step', 0, 28]], [[.12, 'palm', 3, 24], [.3, 'gear', 8, 16], [.9, 'step', 0, 28]], [[.12, 'pin', 7, 18]], [[.25, 'gear', 6, 12]], [[.4, 'pick', 5, 12]]];
/* екран мапи в стрімера (view/show.js): подія → [звук, ± дБ, висота, пауза] */
export const STAGE = { pick: [], spin: [['mark', -9, .9, 0]], cut: [['start', -9, .8, 0]], drop: [], rockets: [['start', -11, 1.15, 0]], fly: [['whiz', -13, .42, 0]], hit: [['boom-far', -13, 1, 0]], out: [], final: [['start', -8, 1, 0]], win: [['win', -6, 1, 0]] };
/* старі назви з гри → [новий звук, гучність і висота, які були звичайними] */
export const ALIAS = { 'br-ads': ['cloth', .24, 1], 'br-magin': ['mag-in', .46, 1], 'br-magout': ['mag-out', .42, 1], 'br-boltact': ['bolt', .38, 1.05], 'br-bolt': ['sbolt', .42, 1], 'br-pump': ['pump', .46, 1], 'br-empty': ['dry', .5, 1], 'br-pin': ['pin', .42, 1], 'br-hurt': ['hurt', .6, 1], 'br-hit': ['mark', .36, 1], 'br-kill': ['kill', .55, 1], 'br-death': ['death', .5, 1], 'br-heart': ['heart', .5, 1], 'br-crate': ['land', .4, 1.4], 'br-boom': ['boom-near', 1.5, 1], 'br-jland': ['land', .6, 1], 'br-chute': ['chute', .7, 1], 'br-step2': ['step-soil', .9, 1], 'br-step3': ['step-soil', .9, 1], 'br-clink': ['hit-metal', .3, 1.3], 'br-whiz': ['whiz', .42, 1], 'br-beep': ['start', .48, 1], 'br-siren': ['warn', .3, 1], 'br-win': ['win', .5, 1], 'br-storm': ['zone-wall', .27, 1], 'br-plane': ['plane', .3, 1] };
/* старі файли: [початок звуку, довжина, множник гучності] — рахує tools/br3_sfx.mjs --old */
export const OLD = { 'br-ads': [.030, .458, 2.868], 'br-amb': [0, 26.4, 2.2], 'br-beep': [0, .061, .75], 'br-bolt': [.031, .473, 1.34], 'br-boltact': [.002, .415, 1.175], 'br-boom': [0, 1.502, 1.253], 'br-chute': [0, .833, .966], 'br-clink': [.030, .342, 1.17], 'br-death': [0, .672, .681], 'br-empty': [.069, .131, 1.385], 'br-heart': [.040, .496, .724], 'br-hit': [0, .394, .735], 'br-hurt': [.037, .418, 1.064], 'br-jland': [.043, .3, 1.185], 'br-kill': [0, .402, .803], 'br-magin': [.035, .235, 1.36], 'br-magout': [.031, .229, 1.192], 'br-pin': [.037, .104, 1.526], 'br-plane': [.009, 3.983, 1.571], 'br-pump': [0, .427, .556], 'br-shot': [0, .535, .824], 'br-shot2': [0, .792, .807], 'br-shotgun': [0, .492, .524], 'br-siren': [0, 2.473, .493], 'br-sniper': [0, 1.073, .96], 'br-step1': [.016, .325, 1.031], 'br-step2': [.036, .289, 1.501], 'br-step3': [.016, .287, .987], 'br-step4': [.029, .307, 1.012], 'br-storm': [0, 9.4, 2.373], 'br-whiz': [.036, .343, .985], 'br-win': [0, 2.717, .793] };
