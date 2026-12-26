/* ══════════════════════════════════════════════════════════════
   livery.js — лівреї болідів: основна фарба — функція в шейдері (LIVERY_GLSL), написи, номери й логотипи — наліпки з атласу.
   Модель (blender/gp_car.py) бере таблицю DECALS звідси ж, тож розмітка атласу й uv на кузові завжди збігаються.

   LIVERY_GLSL: void livery(vec3 p, vec3 n, float zone, int team, out vec3 color, out float metal, out float rough)
     p — точка кузова в осях машини (метри: +Z уперед, +Y угору, +X лівий бік), n — нормаль у тих самих осях, zone — номер зони з car.json,
     color — ЛІНІЙНИЙ RGB, metal/rough — нижній шар фарби (лак зверху кладе рендер). uTeam[команда·4 + 0…3] — кольори c1…c4 (лінійні).
     Шолом (зона 10) розфарбовується лише за нормаллю n, тож p для нього може бути в будь-яких осях.
   paintTeam(ctx, W, H, team) — полотно 2048×1536 (або пропорційно менше): спонсори команди, боковина шини.
   paintPersonal(ctx, W, H, { nick, num, team }) — полотно 2048×512: нік і номер. Тло всюди прозоре.
   ══════════════════════════════════════════════════════════════ */
import { TEAMS, BRANDS } from './brands.js';

/* назва: [x, y, w, h — пікселі спільного атласу 2048×2048 (0…1535 — команда, 1536…2047 — особисте), ширина й висота в метрах, особиста?] */
export const DECALS = /*{decals*/{
  "pod": [24, 80, 1240, 248, 0.80, 0.16, 0],
  "chassis": [1288, 80, 736, 160, 0.46, 0.10, 0],
  "nose": [1288, 264, 736, 123, 0.443, 0.074, 0],
  "rwend": [24, 352, 560, 320, 0.35, 0.20, 0],
  "cover": [608, 352, 656, 120, 0.41, 0.075, 0],
  "fwflap": [608, 496, 656, 82, 0.44, 0.055, 0],
  "fwend": [1288, 411, 400, 160, 0.25, 0.10, 0],
  "airbox": [1712, 411, 312, 104, 0.165, 0.055, 0],
  "mirror": [1712, 539, 312, 78, 0.15, 0.0375, 0],
  "rwmain": [608, 602, 1080, 86, 0.70, 0.056, 0],
  "helmside": [24, 700, 320, 128, 0.115, 0.046, 0],
  "helmtop": [368, 712, 400, 72, 0.15, 0.027, 0],
  "tyre": [24, 860, 2000, 152, 0.9425, 0.0716, 0],
  "nickrw": [24, 1560, 1320, 140, 0.80, 0.085, 1],
  "nickcover": [24, 1724, 1320, 264, 0.85, 0.17, 1],
  "num": [1368, 1560, 400, 320, 0.20, 0.16, 1],
  "nickside": [1368, 1904, 656, 84, 0.42, 0.0538, 1]
}/*}*/;

/* кольори навісних частин за командою (0…3 — c1…c4): основна площина переднього крила · закрилки · його кінцеві пластини · заднє крило · його пластини · гало · дзеркала · верхній закрилок */
const WING = ['00010011', '10110022', '20110211', '00110011', '10001120', '21010110', '00210221', '00101321', '20120221', '10210022'];

export const LIVERY_GLSL = `
uniform vec3 uTeam[40];
// край завширшки піксель (1 там, де d > 0) і смуга між a та b (точна частка пікселя — тонкі лінії не мерехтять здалеку)
float lvE(float d, float w) { return clamp(d / w + .5, 0., 1.); }
float lvB(float v, float a, float b, float w) { return clamp((v - a) / w + .5, 0., 1.) - clamp((v - b) / w + .5, 0., 1.); }
float lvS(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }      // smoothstep, що дозволяє a > b
// «талія» борту: від кінчика носа над понтоном до хвоста
float lvWaist(float z) { float q = max(.9 - z, 0.); return mix(.545, .19, smoothstep(1.15, 2.75, z)) - .020 * q * q; }
float lvStair(vec2 q) { q = floor(q); float k = q.x + min(q.y, 5.); return k < -10.5 || (k < -9.5 && mod(q.y, 2.) < .5 && q.y < 5.) ? 1. : 0.; }
// растрова крапка: r — радіус у частках клітинки (0 — порожньо, .75 — суцільно)
float lvDot(vec2 q, float r, float w) {
#ifdef CALM
  return clamp(3.1416 * r * r, 0., 1.);   // спокійна картинка телефона: рівний перехід замість крапок
#endif
  return mix(clamp((r - length(fract(q) - .5)) / w + .5, 0., 1.), clamp(3.1416 * r * r, 0., 1.), smoothstep(.45, 1.1, w)); }
void livery(vec3 p, vec3 n, float zone, int team, out vec3 color, out float metal, out float rough) {
  vec3 f = fwidth(p) + 1e-5, A = uTeam[team * 4], B = uTeam[team * 4 + 1], C = uTeam[team * 4 + 2], D = uTeam[team * 4 + 3];
  float ax = abs(p.x), z = p.z, y = p.y, wy = f.y + f.z * .3, wz = f.z + f.y * .8, k, m; int zi = int(zone + .5); color = A; metal = 0.; rough = .34;
  if (zi > 2 && zi < 10) {                                   // крила, гало, дзеркала: колір — два біти на зону (таблиця WING), верхній закрилок — окремо
    const int W[10] = int[10](${WING.map(s => [...s].reduce((a, c, i) => a | +c << i * 2, 0)).join(', ')});
    int t = W[team]; if (zi == 4 && z < 2.50 - .16 * ax + .078 * ax * ax) t >>= 14; else t >>= (zi - 3) * 2; color = uTeam[team * 4 + (t & 3)];
  } else if (zi == 10) {                                     // шолом: візерунок — лише за нормаллю (не залежить від того, де стоїть голова): світла маківка, темний низ, тонкий обідок; два крої
    const int H[10] = int[10](1, 2, 1, 1, 2, 1, 2, 2, 1, 2); vec3 h = n * vec3(.120, .125, .148), g = fwidth(h) + 1e-5, a = uTeam[team * 4 + H[team]], b = team == 1 ? B : team == 8 ? C : D; bool even = (team & 1) == 0; float w = g.y + g.z;
    k = even ? h.y - .020 + h.z * .42 : -h.z * .8 - h.y * .75 + .030; color = mix(a, b, lvE(-k, w)); color = mix(color, team == 9 || team == 3 ? vec3(.9) : B, lvB(k, -.018, -.008, w)); if (even && h.y > .02) color = mix(color, b, lvE(min(.017 - abs(h.x), .052 - h.z - abs(h.x)), g.x + g.z)); metal = .1; rough = .3;
  } else if (zi > 11) { const int T[10] = int[10](1, 2, 1, 1, 2, 1, 2, 1, 1, 2); color = uTeam[team * 4 + T[team]]; if (zi == 12) { k = length(p.yz); if (k < .06) { color = k < .0348 ? color * .85 + .02 : vec3(.46, .46, .47); metal = .85; rough = .30; } } }      // обідок ковпака колеса, анодована гайка з алюмінієвою маточиною (p — від центра колеса) і дрібні деталі
  else if (zi == 11) { color = D; rough = .5; }
  else if (team == 0) {                                      // навскіс: антрацитовий перед, жовтий зад, смуги, що розганяються
    k = z + (y - .45) * .85; m = lvE(.16 - k, wz) + lvB(k, .205, .250, wz) + lvB(k, .298, .322, wz) + lvB(k, .370, .381, wz) + lvE(z - 2.735, f.z); color = mix(A, B, min(m, 1.)); rough = mix(.42, .32, min(m, 1.));
  } else if (team == 1) {                                    // двоколірний по талії з червоною ниткою
    k = y - lvWaist(z); color = mix(B, A, lvE(k, wy)); color = mix(color, C, lvB(k, 0., .020, wy)); k = -1.485 - z - (y - .76) * .5; color = mix(color, B, lvE(k, wz)); color = mix(color, C, lvB(k, -.030, 0., wz)); color = mix(color, B, lvE(z - 2.80, f.z));
  } else if (team == 2) {                                    // широка біла смуга по осі: ніс, забірник, хребет плавника; чорний низ
    float t = 1.032 + .093 * z - y; m = zi == 2 ? lvE(.085 - t, f.y) : zi == 0 ? lvE(.072 - ax, f.x) * step(-.2, n.y) : 0.; float q = zi == 2 ? lvB(t, .097, .108, f.y) : zi == 0 ? lvB(ax, .083, .092, f.x) * step(-.2, n.y) : 0.;
    color = mix(A, B, m); color = mix(color, C, max(q, lvE(mix(.215, .0, smoothstep(1.2, 1.9, z)) - y, f.y)));
  } else if (team == 3) {                                    // майже чорний: неонова нитка по талії та піксельні сходинки на хвості
    vec2 q = vec2(z, y) * 10., d = f.zy * 2.5; m = .25 * (lvStair(q + d * vec2(1., .4)) + lvStair(q + d * vec2(-.4, 1.)) + lvStair(q - d * vec2(1., .4)) + lvStair(q - d * vec2(-.4, 1.)));
    k = y - lvWaist(z); m = max(m, lvB(k, -.006, .006, wy) * lvE(2.62 - z, f.z)); m = max(m, lvB(k, -.024, -.020, wy) * lvE(1.70 - z, f.z)); if (zi == 1) m = max(m, lvE(z - .405, f.z)); if (zi == 2) m = max(m, lvE(z + .302, f.z) * lvE(y - .722, f.y)); color = mix(A, B, m); rough = mix(.44, .30, m);
  } else if (team == 4) {                                    // хвиля
    k = y - lvWaist(z) + .02 - .04 * cos((z - .4) * 1.9) * lvS(2.7, 1.3, z) + .06 * lvS(-.5, -1.2, z) - .24 * lvS(-1.25, -1.95, z); color = mix(B, A, lvE(k, wy)); color = mix(color, C, lvB(k, -.026, 0., wy));
  } else if (team == 5) {                                    // білий ніс розсипається растром у бірюзу; хвіст понтона — навпаки
    vec2 q = vec2(z + y - ax, z - y + ax) * 11.4; float w = (f.x + f.y + f.z) * 9.; m = lvDot(q, .76 * lvS(2.20, 1.32, z), w); if (zi == 1) m *= 1. - lvDot(q + .5, .76 * lvS(-.68, -1.45, z), w); if (zi == 2) m *= 1. - lvE(-1.485 - z - (y - .76) * .5, wz); color = mix(B, A, m);
  } else if (team == 6) {                                    // клин від носа до понтона, обірваний зубцями; хвіст так само
    k = y - lvWaist(z); float t = abs(fract(y * 5.2) * 2. - 1.); m = lvE(-k, wy) * lvE(k + .262 * lvS(2.25, .3, z), wy) * lvE(z + .86 - .16 * t, wz); m = max(m, zi == 2 ? lvE(-1.49 - z + .07 * t, wz) : 0.); vec3 g = mix(C, B, lvS(1.9, -.3, z)); color = mix(A, g, m); metal = .45 * (1. - m) + .15; rough = .32;
  } else if (team == 7) {                                    // класика: подвійна золота нитка, кільце на носі, золоті губи забірників
    k = y - lvWaist(z); m = lvB(k, -.008, .008, wy) + lvB(k, -.027, -.021, wy) + lvB(z, 2.690, 2.735, f.z) + lvB(z, 2.752, 2.760, f.z) + (zi == 1 ? lvE(z - .405, f.z) : zi == 2 ? lvE(z + .302, f.z) * lvE(y - .722, f.y) + lvB(z, -1.470, -1.452, f.z) + lvB(z, -1.494, -1.486, f.z) : 0.); m = min(m, 1.); color = mix(mix(D, A, lvE(y - .20 * step(z, 1.6), f.y)), B, m); metal = mix(.35, .85, m); rough = mix(.32, .28, m);
  } else if (team == 8) {                                    // шеврони вістрям уперед; синій хвіст
    k = z + .95 * (ax + .5 - y); if (zi == 0) color = mix(A, B, lvB(k, 1.90, 2.14, wz) + lvB(k, 1.70, 1.82, wz) + lvB(k, 1.58, 1.64, wz)); if (zi == 1) color = mix(A, B, lvE(z - .405, f.z)); if (zi == 2) { k = -1.44 - z - .8 * abs(y - .70); color = mix(A, C, lvE(k, wz)); color = mix(color, B, lvB(k, -.034, 0., wz)); }
  } else {                                                   // срібний метал і темний «горизонт планети» з блакитною атмосферою
    k = length(vec2(z + .2, y + 2.19)) - 2.72; color = mix(C, A, smoothstep(-.01, .085, k)); color = mix(color, B, lvE(-k, wy)); metal = .8 * smoothstep(0., .08, k); rough = .30;
  }
}
`;

/* колір написів за командою: 0…3 — c1…c4, w — білий. Порядок ключів — KEYS (останні три — нік на задньому крилі, на капоті, на борту й гало) */
const KEYS = ['pod', 'chassis', 'nose', 'rwend', 'cover', 'fwflap', 'fwend', 'airbox', 'mirror', 'rwmain', 'helm', 'nickrw', 'nickcover', 'nickside'];
const INK = ['01110010003001', '00111001000011', '11111001000211', '11212331333311', 'ww1w111111111w', '22222222222222', '33w11331w3w3ww', '1w10w0010101ww', '22222222w02w2w', 'w11111111w1w11'];
// номер стоїть і на носі, і на плавнику (різне тло), тому завжди з товстою обвідкою: [літери, обвідка]; у класичній лівреї — на білому крузі
const NUM = ['w3', '2w', '2w', 'w3', 'w1', '02', 'w3', '', 'w2', 'w1'];
const pick = (t, c) => (c === 'w' ? '#ffffff' : [t.c1, t.c2, t.c3, t.c4][+c]), ink = (t, key) => pick(t, (INK[t.pattern] || INK[0])[KEYS.indexOf(key)] || 'w');
const lum = h => { const n = parseInt(h.slice(1), 16), g = v => Math.pow(v / 255, 2.2); return 0.2126 * g(n >> 16) + 0.7152 * g(n >> 8 & 255) + 0.0722 * g(n & 255); };

/* напис, вписаний у прямокутник за справжніми межами літер: o.slant — нахил, o.edge/o.ew — обвідка (колір, частка висоти), o.sx — найбільше розтягування вшир */
function fit(c, txt, font, x, y, w, h, o = {}) {
  c.save(); c.font = font; if ('letterSpacing' in c) c.letterSpacing = (o.track || 0) + 'px'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; const m = c.measureText(txt), L = m.actualBoundingBoxLeft, a = Math.max(m.actualBoundingBoxAscent, 1), d = Math.max(m.actualBoundingBoxDescent, 0), tw = Math.max(L + m.actualBoundingBoxRight, 1), th = a + d, sl = o.slant || 0, e = o.edge ? (o.ew || 0.09) * 100 : 0;
  const ky = Math.min(h / (th + e), w / (tw + th * sl + e)), kx = Math.min(ky * (o.sx || 1), w / (tw + th * sl + e)), W = (tw + th * sl) * kx; c.translate(x + (w - W) * (o.align == null ? 0.5 : o.align), y + h / 2 + (a - d) / 2 * ky); c.transform(kx, 0, -sl * kx, ky, 0, 0); c.translate(L + d * sl, 0);
  c.lineJoin = 'round'; c.miterLimit = 3; if (o.edge) { c.strokeStyle = o.edge; c.lineWidth = e; c.strokeText(txt, 0, 0); } c.fillStyle = o.color; c.fillText(txt, 0, 0); c.restore();
}
const brand = id => BRANDS[id] || Object.values(BRANDS)[0];      // якщо логотип перейменують — кузов не лишиться порожнім
const OSW = '700 100px Oswald, "Arial Narrow", Impact, sans-serif';

export function paintTeam(ctx, W, H, team) {
  const t = typeof team === 'number' ? TEAMS[team] : team, S = t.sponsors, at = (k, id, px = 0.03, py = 0.06, o = {}) => { const [x, y, w, h] = DECALS[k]; brand(id).draw(ctx, x + w * px, y + h * py, w * (1 - 2 * px), h * (1 - 2 * py), { color: ink(t, k), mono: true, ...o }); };
  ctx.save(); ctx.scale(W / 2048, H / 1536);
  at('pod', S[0], 0.02, 0.05); at('chassis', S[1], 0.02, 0.08); at('nose', S[3], 0.02, 0.06); at('rwend', S[3], 0.05, 0.27); at('cover', S[2]); at('fwflap', S[0], 0.02, 0.05); at('fwend', S[1], 0.03, 0.2); at('airbox', S[1]); at('mirror', S[2]); at('rwmain', S[2], 0.02, 0.05);
  { const [x, y, w, h] = DECALS.rwend; fit(ctx, t.name.toUpperCase(), OSW, x + w * 0.05, y + h * 0.80, w * 0.9, h * 0.15, { color: ink(t, 'rwend'), track: 6 }); }       // під логотипом — назва команди
  { const [x, y, w, h] = DECALS.helmside, [a, b, d, e] = DECALS.helmtop, o = { color: ink(t, 'helm'), mono: true }; brand(S[0]).draw(ctx, x + 8, y + 26, w - 16, h - 52, o); brand('kickplay').draw(ctx, a + 8, b + 5, d - 16, e - 10, o); }
  tyre(ctx, ['#ff2f2b', '#ffd21f', '#f3f3f1'][t.pattern % 3], ['SOFT', 'MEDIUM', 'HARD'][t.pattern % 3]); ctx.restore();
}

/* боковина слика (пів кола; на колесі повторюється двічі): дуга кольору суміші, марка й дрібне маркування */
function tyre(c, col, name) {
  const [x, y, w, h] = DECALS.tyre, m = x + w / 2, by = y + h * 0.60; c.save(); c.globalAlpha = 0.94; c.fillStyle = col; const L = 330; for (const [a, b] of [[x, m - L], [m + L, x + w]]) { c.fillRect(a, by - 7, b - a, 14); c.globalAlpha = 0.55; c.fillRect(a, by + 17, b - a, 3); c.globalAlpha = 0.94; }
  brand('kickplay').draw(c, m - L + 24, y + h * 0.26, 2 * L - 48, h * 0.62, { color: col, mono: true }); c.globalAlpha = 0.72;
  for (const s of [-1, 1]) { fit(c, 'SLICK  R18', OSW, m + s * 640 - 105, y + h * 0.20, 210, h * 0.19, { color: '#e6e4df', track: 8 }); fit(c, name, OSW, m + s * 860 - 70, y + h * 0.20, 140, h * 0.19, { color: '#e6e4df', track: 8 }); } c.restore();
}

export function paintPersonal(ctx, W, H, { nick, num, team }) {
  const t = typeof team === 'number' ? TEAMS[team] : team, txt = String(nick == null ? '' : nick).trim().toUpperCase() || 'PILOT'; ctx.save(); ctx.scale(W / 2048, H / 512); ctx.translate(0, -1536);
  const edge = col => (lum(col) > 0.32 ? (lum(t.c4) < 0.05 ? t.c4 : '#0b0c0e') : '#ffffff');
  for (const [k, o] of [['nickrw', { slant: 0.12, sx: 1.25 }], ['nickcover', { slant: 0.16, sx: 1.12 }], ['nickside', { slant: 0.10, sx: 1.2, edge: 1, ew: 0.10 }]]) { const [x, y, w, h] = DECALS[k], col = ink(t, k), soft = lum(col) > 0.32; fit(ctx, txt, OSW, x + 6, y + 5, w - 12, h - 10, { color: col, track: 3, ...o, edge: o.edge && soft ? edge(col) : 0 }); }
  { const [x, y, w, h] = DECALS.num, s = String(num); if (t.pattern === 7) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, h * 0.485, 0, 7); ctx.fill(); fit(ctx, s, OSW, x + w * 0.24, y + h * 0.24, w * 0.52, h * 0.52, { color: t.c1 }); }
    else fit(ctx, s, OSW, x + 8, y + 8, w - 16, h - 16, { color: pick(t, NUM[t.pattern][0]), edge: pick(t, NUM[t.pattern][1]), ew: 0.17, slant: 0.14, track: 4 }); }
  ctx.restore();
}
