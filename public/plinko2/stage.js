/* ══════════════════════════════════════════════════════════════
   plinko2/stage.js — сцена «Плинко»: дошка в сталевій рамі, кілочки, таблички з іксами, скидач і шарик. WebGL2, без three.js.
   Правил і часу не знає: гра (plinko2.js) пише стан у stage.board[k], сцена малює його одним кадром.
   Одиниці — ті самі, що у фізиці (phys.js): x праворуч, y вгору, z — від дошки до глядача; дошка лежить у z = 0.
   Світло дошки, рами й тіні кілочків запечені в Blender (blender/plinko2_board.py → board.webp), відблиски — справжні:
   кімната перед дошкою (room.webp) + лампа + сама дошка у відбитті. Два поля — два вікна в одному полотні.
   ══════════════════════════════════════════════════════════════ */
const VER = new URL(import.meta.url).search;      // ?v= — той самий для всіх частин
const [{ context, Programs, bitmap, textureA, texture, buffer, Timer, soon, fence }, { PEGS, X0, X1, SLOTS, SW, SLOT_H, TOP, slotX }] = await Promise.all([import('./gl.js' + VER), import('./phys.js' + VER)]);

const BASE = new URL('.', import.meta.url).href;
export const BALL = .38, PIN = .09;                                  // видимі радіуси: разом рівно стільки, скільки у фізиці (.34 + .13)
export const FRAME = { l: -9.3, r: 9.3, b: -2.5, t: 26.05 };         // зовнішній край рами
export const TAG = { w: .84, h: 1.36, y: -1.25, z: 1.02, r: .15 };   // таблички: один ряд невеликих закруглених жетонів, кожен рівно під своєю лункою (так попросив власник)
export const NAME = { x0: -8.9, x1: 8.9, y0: 24.52, y1: 25.86 };     // балка з ніком
const TEXT = { cols: 8, rows: 3, w: 152, h: Math.round(152 * TAG.h / TAG.w / 4) * 4 };                   // клітинки з написами табличок (по 16 на поле, остання — «?»)
const NW = 1536, NH = Math.round(NW * (NAME.y1 - NAME.y0) / (NAME.x1 - NAME.x0));
const MAP = { x0: -9.6, x1: 9.6, y0: -2.8, y1: 26.35 };              // що накриває board.webp
const BACK = { x0: -30, x1: 30, y0: -5.6, y1: 28.15, z: -2.2 };      // стіна позаду
const LAMP = [0, 38, 30], LAMP_R = 6;
const f = v => (Number.isInteger(v) ? v + '.' : String(v)), v2 = (a, b) => 'vec2(' + f(a) + ',' + f(b) + ')';

// ══ шейдери ══
const VCOM = `
uniform vec4 uCam; uniform vec3 uEye; uniform vec2 uZ;
vec4 proj(vec3 p) { float w = (uEye.z - p.z) / uEye.z; return vec4(((p.xy - uEye.xy) + (uEye.xy - uCam.xy) * w) * uCam.zw, uZ.x + uZ.y * w, w); }
`;
const FCOM = `
uniform vec3 uEye; uniform sampler2D tBoard, tRoom; uniform vec4 uLight;      // uLight: лампа 0…1, кімната 0…1, загальна яскравість, —
layout(location=0) out vec4 o;
const vec3 LAMP = vec3(${LAMP.map(f)}); const float LR = ${f(LAMP_R)}; const vec3 WARM = vec3(1., .80, .56);
vec3 tone(vec3 c) { c *= uLight.z; c = max(vec3(0.), c - .002); c = (c * (6.2 * c + .5)) / (c * (6.2 * c + 1.7) + .06); return c; }       // плівкова крива, вже з гамою
vec3 lin(vec3 c) { c = c * c * (.305 * c + .6952) + c * .0125; return c; }
vec2 buv(vec2 p) { return vec2((p.x - ${f(MAP.x0)}) / ${f(MAP.x1 - MAP.x0)}, 1. - (p.y - (${f(MAP.y0)})) / ${f(MAP.y1 - MAP.y0)}); }
vec3 board(vec2 p, float lod) { return lin(textureLod(tBoard, buv(p), lod).rgb) * 1.6 * mix(.25, 1., uLight.x); }
vec3 room(vec3 d, float r) { vec2 p = d.xy / (1. + max(d.z, 0.)) * .5; vec3 c = textureLod(tRoom, vec2(.5 + p.x, .5 - p.y), r * 5.).rgb; return c * c * c * 6. * uLight.y; }
// що видно в напрямку d із точки P: кімната перед дошкою або сама дошка
vec3 around(vec3 P, vec3 d, float r) {
  vec3 a = room(d, r); if (d.z > .1) return a;
  float t = max(P.z, .02) / max(-d.z, .06); vec3 b = board(P.xy + d.xy * t, clamp(log2(1. + t * 14. * (.12 + r)), 0., 6.));
  return mix(b, a, smoothstep(-.1, .1, d.z));
}
// лампа — м'який диск над дошкою: r — шорсткість, що розмиває відблиск
float lamp(vec3 P, vec3 d, float r) { vec3 L = LAMP - P; float t = dot(L, d); if (t <= 0.) return 0.; float q = length(L - d * t), R = LR + r * r * t * 1.6; return smoothstep(R, R * (.75 - r * .6), q) * LR * LR / (R * R); }
float falloff(vec3 P) { return 41. / length(LAMP - P); }
vec3 metal(vec3 P, vec3 N, vec3 V, vec3 F0, float r, float ao) {
  vec3 R = reflect(-V, N); float k = pow(1. - max(dot(N, V), 0.), 5.) * (1. - r);
  return (F0 + (1. - F0) * k) * (around(P, R, r) * ao + WARM * lamp(P, R, r) * 26. * uLight.x);
}
vec3 matte(vec3 P, vec3 N, vec3 c, float ao) { vec3 L = normalize(LAMP - P); return c * (WARM * max(dot(N, L), 0.) * falloff(P) * 1.7 * uLight.x + room(normalize(N + vec3(0., 0., .4)), 1.) * 1.1 * ao + .015 * ao); }
`;
const SH = {
  back: [VCOM + `layout(location=0) in vec2 a; out vec2 vP; void main() { vP = mix(${v2(-60, -60)}, ${v2(60, 80)}, a); gl_Position = proj(vec3(vP, ${f(BACK.z)})); }`,
    FCOM + `uniform sampler2D tBack; uniform float uFlip; uniform vec3 uSeam; in vec2 vP; void main() { vec2 u = (vec2(vP.x * uFlip, vP.y) - ${v2(BACK.x0, BACK.y0)}) / ${v2(BACK.x1 - BACK.x0, BACK.y1 - BACK.y0)}; vec3 c = texture(tBack, vec2(u.x, 1. - u.y)).rgb; vec2 q = (vP - vec2(0., 15.)) / vec2(30., 25.); o = vec4(tone(lin(c) * vec3(1.06, 1., .93) * mix(1.45, .28, smoothstep(.05, 1.15, length(q))) * mix(.2, 1., uLight.x) * mix(1., .12 + .88 * smoothstep(0., uSeam.y, abs(gl_FragCoord.x - uSeam.x)), uSeam.z)), 1.); }`],
  board: [VCOM + `layout(location=0) in vec2 a; out vec2 vP; void main() { vP = mix(${v2(FRAME.l, FRAME.b)}, ${v2(FRAME.r, FRAME.t)}, a); gl_Position = proj(vec3(vP, 0.)); }`,
    FCOM + `in vec2 vP; uniform vec4 uBall; uniform vec3 uTint; uniform float uSlots[${SLOTS}];
    void main() {
      vec3 P = vec3(vP, 0.), c = lin(texture(tBoard, buv(vP)).rgb) * 1.6 * mix(.25, 1., uLight.x);
      if (uBall.w > 0.) {                                                        // тінь і затінення від шарика — рахуємо точно, без карт тіней
        vec3 L = LAMP - P, m = uBall.xyz - P; float l = length(L); L /= l; float t = dot(m, L), d = length(m - L * t), pen = .02 + max(t, 0.) * LR / l, r = uBall.w, q = dot(m, m);
        float s = t > 0. ? smoothstep(r + pen, r - pen, d) : 0., a = r * r / q * m.z / sqrt(q);
        c *= (1. - .80 * s) * (1. - .75 * a); c += uTint * a * .05 * uLight.x;
      }
      float k = floor((vP.x - ${f(X0)}) / ${f(SW)}); if (vP.y < ${f(SLOT_H)} && vP.y > 0. && k >= 0. && k < ${f(SLOTS)}) c *= 1. + uSlots[int(k)] * (1. - vP.y / ${f(SLOT_H)} * .75) * 2.6;
      o = vec4(tone(c), 1.);
    }`],
  // рама, рейка, перегородки, стрижні, скидач: m — матеріал, для скидача ще зсув uMove і розкриті губки uJaw
  solid: [VCOM + `layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=2) in float m; uniform vec2 uMove; out vec3 vP, vN; flat out float vM;
    void main() { vec3 p = a; vN = n; vM = m; if (m > 6.5) { float s = m > 7.5 ? 1. : -1., an = uMove.y * s, c = cos(an), z = sin(an); vec2 h = vec2(s * .62, 23.62), q = p.xy - h; p.xy = h + vec2(c * q.x - z * q.y, z * q.x + c * q.y); vN.xy = vec2(c * n.x - z * n.y, z * n.x + c * n.y); } if (m > 5.5) p.x += uMove.x; vP = p; gl_Position = proj(p); }`,
    FCOM + `in vec3 vP, vN; flat in float vM;
    void main() {
      vec3 N = normalize(vN), V = normalize(uEye - vP), c; float ao = clamp(.35 + vP.z * .8, 0., 1.);
      if (vM < .5) { c = N.z > .985 ? lin(texture(tBoard, buv(vP.xy)).rgb) * 1.6 * mix(.25, 1., uLight.x) : metal(vP, N, V, vec3(.20, .195, .19), .42, ao) + matte(vP, N, vec3(.02), ao); }   // рама: лице запечене, боки — воронована сталь
      else if (vM < 1.5) c = metal(vP, N, V, vec3(.72, .71, .69), .26, ao) + matte(vP, normalize(N + vec3(0., .35, .25)), vec3(.24, .238, .23), ao);                                              // шліфована сталь
      else if (vM < 2.5) c = matte(vP, N, vec3(.018, .017, .016), ao) + metal(vP, N, V, vec3(.03), .5, ao);           // гума
      else c = metal(vP, N, V, vec3(.62, .61, .60), .3, ao);
      o = vec4(tone(c), 1.);
    }`],
  // кілочки й відбійники: i — місце, b — прогин і дзвін після удару
  pins: [VCOM + `layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=4) in vec2 i; layout(location=5) in vec3 b; out vec3 vP, vN; out float vG;
    void main() { vec3 p = a; p.xy += b.xy * a.z * a.z; vN = normalize(vec3(n.xy, n.z - dot(n.xy, b.xy) * 2. * a.z)); p.xy += i; vP = p; vG = b.z; gl_Position = proj(p); }`,
    FCOM + `in vec3 vP, vN; in float vG; uniform float uRub;
    void main() {
      vec3 N = normalize(vN), V = normalize(uEye - vP), c; float ao = clamp(.22 + vP.z * 1.1, 0., 1.);
      if (uRub > .5) { c = matte(vP, N, vec3(.022, .020, .019), ao) + metal(vP, N, V, vec3(.035), .45, ao); }
      else { c = metal(vP, N, V, vec3(.74, .73, .71), .30, ao); c = mix(c, vec3(dot(c, vec3(.3, .5, .2))) * vec3(1.04, 1., .95), .6) + matte(vP, N, vec3(.25, .25, .245), ao); }
      o = vec4(tone(c * (1. + vG * 1.2)), 1.);
    }`],
  // таблички: t0 — місце й оберт, t1 — клітинка напису, фарба, підсвітка
  tags: [VCOM + `layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=4) in vec4 t0; layout(location=5) in vec4 t1; layout(location=6) in vec2 t2; out vec3 vP, vN; out vec2 vU; flat out vec4 vT; flat out float vF;
    void main() { float c = cos(t0.w), s = sin(t0.w); vec3 p = vec3(a.x, a.y * c - a.z * s, a.y * s + a.z * c); vN = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c); vF = a.z > 0. ? 1. : -1.; vU = vec2(a.x / ${f(TAG.w)} + .5, .5 - a.y / ${f(TAG.h)} * vF); vT = t1; p.xy *= t2.x; p += t0.xyz; p.z += abs(s) * ${f(TAG.h / 2 - .1)} + t2.y; vP = p; gl_Position = proj(p); }`,
    FCOM + `uniform sampler2D tText; uniform vec3 uTint; in vec3 vP, vN; in vec2 vU; flat in vec4 vT; flat in float vF;
    void main() {
      vec2 cell = vF > 0. ? vT.xy : vec2(0., ${f(TEXT.rows - 1)}), S = vec2(${f(TEXT.cols)}, ${f(TEXT.rows)}), u = clamp(vU, .01, .99); u = (u + cell) / S; vec2 e = vec2(1.5 / ${f(TEXT.cols * TEXT.w)}, 1.5 / ${f(TEXT.rows * TEXT.h)});
      float ink = texture(tText, u, -.8).r; vec2 g = vec2(texture(tText, u + vec2(e.x, 0.)).r - texture(tText, u - vec2(e.x, 0.)).r, texture(tText, u - vec2(0., e.y)).r - texture(tText, u + vec2(0., e.y)).r);
      bool flat_ = abs(normalize(vN).z) > .8 || length(vN) < .1; vec3 N = normalize(vN), V = normalize(uEye - vP), c;
      N = normalize(N + vec3(g * .55, 0.) * vF);                                                                                  // цифри витиснуті
      vec3 paint = vec3(.60, .575, .53), in_ = vec3(.012); float kind = vF > 0. ? vT.z : 3.;
      if (kind > 2.5) { paint = vec3(.115, .112, .108); in_ = vec3(.34, .33, .31); } else if (kind > 1.5) { paint = uTint * .85; in_ = vec3(.012); if (dot(uTint, vec3(.3, .6, .1)) < .25) in_ = vec3(.92, .9, .86); } else if (kind > .5) { paint = vec3(.66, .34, .035); }
      c = matte(vP, N, mix(paint, in_, ink), 1.) * 1.25 + metal(vP, N, V, vec3(.05) + (kind < .5 ? .10 * (1. - ink) : 0.), .34, 1.) * .8;
      o = vec4(tone(c * max(0., 1. + vT.w)), 1.);
    }`],
  // нік на балці — фарбою по металу
  name: [VCOM + `layout(location=0) in vec2 a; uniform float uRow; out vec2 vU; out vec3 vP; void main() { vP = vec3(mix(${v2(NAME.x0, NAME.y0)}, ${v2(NAME.x1, NAME.y1)}, a), 1.055); vU = vec2(a.x, (uRow + 1. - a.y) * .5); gl_Position = proj(vP); }`,
    FCOM + `uniform sampler2D tName; in vec2 vU; in vec3 vP; void main() { vec4 t = texture(tName, vU); if (t.a < .004) discard; vec3 c = lin(t.rgb / max(t.a, .01)) * mix(.18, 1.9, uLight.x); o = vec4(tone(c), t.a); }`],
  ball: [VCOM + `layout(location=0) in vec3 a; uniform vec4 uBall; uniform vec4 uRot; out vec3 vP, vN, vO; vec3 rot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
    void main() { vN = rot(uRot, a); vO = a; vP = uBall.xyz + vN * uBall.w; gl_Position = proj(vP); }`,
    FCOM + `uniform vec3 uTint; in vec3 vP, vN, vO;
    void main() {
      vec3 N = normalize(vN), V = normalize(uEye - vP), O = normalize(vO), R = reflect(-V, N); float nv = max(dot(N, V), 0.), F = .045 + .955 * pow(1. - nv, 5.);
      float h = abs(O.y), w = fwidth(O.y) * .8, band = max(smoothstep(.20 + w, .20 - w, h), smoothstep(.93 - w, .93 + w, h)), seam = max(smoothstep(.035 + w, .015, abs(h - .20)), smoothstep(.022 + w, .008, abs(h - .93)));
      float ao = mix(.35, 1., smoothstep(-.9, .5, N.z)), sun = lamp(vP, R, .06);
      vec3 L = normalize(LAMP - vP); vec3 enamel = uTint * (WARM * smoothstep(-.35, 1., dot(N, L)) * smoothstep(-.35, 1., dot(N, L)) * falloff(vP) * 1.75 * uLight.x + room(normalize(N + vec3(0., 0., .3)), 1.) * .9 * ao) + (F + .03) * around(vP, R, .05) * 1.5 + WARM * sun * 14. * uLight.x * (F + .02);
      vec3 steel = metal(vP, N, V, vec3(.80, .79, .77), .16, ao) + matte(vP, N, vec3(.12), ao);
      vec3 c = mix(enamel, steel, band) * (1. - .85 * seam); o = vec4(tone(c), 1.);
    }`],
};

// ══ геометрія ══
class Mesh {
  constructor() { this.v = []; this.i = []; }
  vert(p, n, m) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], m || 0); return this.v.length / 7 - 1; }
  // брусок із заокругленими ребрами r
  box(x0, x1, y0, y1, z0, z1, r, m) {
    const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], e = r * .42;
    for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
      const u = (ax + 1) % 3, w = (ax + 2) % 3, g = a => [-h[a], -h[a] + e, -h[a] + r, h[a] - r, h[a] - e, h[a]], U = g(u), W = g(w), b = this.v.length / 7;
      for (const q of W) for (const t of U) {
        const p = [0, 0, 0]; p[ax] = s * h[ax]; p[u] = t; p[w] = q; const k = p.map((v, i) => Math.max(-h[i] + r, Math.min(h[i] - r, v))), d = p.map((v, i) => v - k[i]), l = Math.hypot(...d) || 1, n = d.map(v => v / l);
        this.vert(k.map((v, i) => v + n[i] * r + c[i]), n, m);
      }
      for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { const a = b + j * 6 + i; if (s > 0) this.i.push(a, a + 1, a + 7, a, a + 7, a + 6); else this.i.push(a, a + 7, a + 1, a, a + 6, a + 7); }
    }
    return this;
  }
  // жетон: закруглений прямокутник w×h, пів-товщина d, кути R, фаска e
  plate(w, h, d, R, e) {
    const n = 7, ring = (q, z, nz) => { const b = this.v.length / 7, k = Math.sqrt(1 - nz * nz); for (let c = 0; c < 4; c++) for (let i = 0; i < n; i++) { const a = (c + i / (n - 1)) * Math.PI / 2, x = Math.cos(a), y = Math.sin(a); this.vert([(c % 3 ? -1 : 1) * (w / 2 - R) + x * (R - q), (c < 2 ? 1 : -1) * (h / 2 - R) + y * (R - q), z], [x * k, y * k, nz], 0); } return b; };
    const N = n * 4, fan = (s) => { const c = this.vert([0, 0, s * d], [0, 0, s], 0), b = ring(e, s * d, s); for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (s > 0) this.i.push(c, b + i, b + j); else this.i.push(c, b + j, b + i); } };
    fan(1); fan(-1); const L = [ring(e, d, 1), ring(e * .3, d - e * .3, .7), ring(0, d - e, 0), ring(0, e - d, 0), ring(e * .3, e * .3 - d, -.7), ring(e, -d, -1)];
    for (let k = 0; k < 5; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, a = L[k] + i, b = L[k] + j, c = L[k + 1] + i, q = L[k + 1] + j; this.i.push(a, c, q, a, q, b); }
    return this;
  }
  // тіло обертання: профіль [радіус, висота]; axis: 'z' (кілочок) або 'x'/'y' (стрижень); at — місце; half — лише півколо
  lathe(prof, seg, axis, at, m) {
    const b = this.v.length / 7, n = prof.length, N = prof.map((p, i) => { const a = prof[Math.max(0, i - 1)], c = prof[Math.min(n - 1, i + 1)], x = c[1] - a[1], y = a[0] - c[0], l = Math.hypot(x, y) || 1; return [x / l, y / l]; });
    for (let j = 0; j < n; j++) for (let i = 0; i <= seg; i++) {
      const t = i / seg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), P = (r, z) => (axis === 'z' ? [c * r, s * r, z] : axis === 'x' ? [z, c * r, s * r] : [s * r, z, c * r]);
      this.vert(P(prof[j][0], prof[j][1]).map((v, k) => v + at[k]), P(N[j][0], N[j][1]), m);
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < seg; i++) { const a = b + j * (seg + 1) + i, c = a + seg + 1; this.i.push(a, a + 1, c + 1, a, c + 1, c); }
    return this;
  }
}
const dome = (r, z, k, n = 5) => { const a = []; for (let i = 0; i <= n; i++) { const t = i / n * Math.PI / 2; a.push([Math.max(1e-4, r * Math.cos(t)), z + k * Math.sin(t)]); } return a; };

// знаки платформ — прості фігури фарбою
function badge(g, kind, x, y, h) {
  g.save(); g.translate(x - h / 2, y - h / 2); g.scale(h / 20, h / 20);
  if (kind === 'youtube') { g.fillStyle = '#f03a2e'; g.beginPath(); g.roundRect(-3, 1.5, 26, 17, 4.6); g.fill(); g.fillStyle = '#f2ede3'; g.fill(new Path2D('M7.4 5.9v8.2l7-4.1z')); }
  else if (kind === 'twitch') { g.fillStyle = '#9b6bff'; g.fill(new Path2D('M3.6 0 1 3.4V17h4.6v3h2.6l3-3h3.7L19 12.9V0zM16.9 11.9l-2.8 2.8h-4l-2.4 2.4v-2.4H4.2V2h12.7zM14.4 5v5.2h-2V5zM10 5v5.2H8V5z'), 'evenodd'); }
  else { g.fillStyle = '#58e51f'; g.fill(new Path2D('M1.5 0h6v4.4h2V2.2h2.2V0h6.8v6.6h-2.2v2.2h-2.2v2.4h2.2v2.2h2.2V20h-6.8v-2.2H9.500v-2.200h-2V20h-6z')); }
  g.restore();
}

export const spec = { FRAME, TAG, NAME, MAP, BACK, LAMP, LAMP_R, PIN, BALL };         // ті самі числа бере Blender (tools/plinko2_spec.mjs)

export async function createStage() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), gl = context(canvas), units = { tBoard: 0, tRoom: 1, tBack: 2, tText: 3, tName: 4 }, P = new Programs(gl, units, {}), prog = {};
  const pics = Promise.all(['board', 'room', 'back'].map(n => bitmap(BASE + n + '.webp' + VER)));
  for (const k in SH) prog[k] = P.add(k, SH[k][0], SH[k][1]);
  await soon();

  // ── буфери ──
  const vao = (bind) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); bind(); gl.bindVertexArray(null); return v; };
  const at = (loc, n, stride, off, div) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, off); if (div) gl.vertexAttribDivisor(loc, div); };
  const quad = buffer(gl, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])), vQuad = vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, quad); at(0, 2, 8, 0); });
  function mesh(m, extra) {
    const vb = buffer(gl, new Float32Array(m.v)), v = vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, vb); at(0, 3, 28, 0); at(1, 3, 28, 12); at(2, 1, 28, 24); if (extra) extra(); buffer(gl, new Uint16Array(m.i), gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); });
    return { v, n: m.i.length };
  }
  const F = FRAME, rig = new Mesh();
  // рама: два стояки, верхня балка, нижній фартух; лице запечене, боки рахує шейдер
  rig.box(F.l, X0 - .04, F.b, F.t, -.4, 1.05, .07, 0).box(X1 + .04, F.r, F.b, F.t, -.4, 1.05, .07, 0).box(X0 - .1, X1 + .1, TOP + .36, F.t, -.4, 1.05, .07, 0).box(X0 - .1, X1 + .1, F.b, 0, -.4, .8, .05, 0);
  for (let k = 1; k < SLOTS; k++) rig.box(X0 + k * SW - .04, X0 + k * SW + .04, 0, SLOT_H + .04, 0, .86, .035, 1);
  const fixed = mesh(rig); await soon();
  const car = new Mesh();
  car.lathe([[.075, X0], [.075, X1]], 12, 'x', [0, 24.02, .5], 1);
  car.box(-.78, .78, 23.66, 24.3, .12, .95, .08, 6).lathe([[.17, .9], [.17, .99], ...dome(.13, 1.0, .03, 2)], 16, 'z', [-.45, 23.98, 0], 6).lathe([[.17, .9], [.17, .99], ...dome(.13, 1.0, .03, 2)], 16, 'z', [.45, 23.98, 0], 6);
  car.box(-.52, -.41, 22.78, 23.76, .24, .76, .04, 7).box(.41, .52, 22.78, 23.76, .24, .76, .04, 8);
  const cart = mesh(car);
  // кілочки
  const pins = PEGS.map((p, i) => i).filter(i => !PEGS[i].r), bumps = PEGS.map((p, i) => i).filter(i => PEGS[i].r), pinAt = new Int16Array(PEGS.length); pins.forEach((i, k) => { pinAt[i] = k; }); bumps.forEach((i, k) => { pinAt[i] = k; });
  function herd(m, list) {
    const pos = buffer(gl, new Float32Array(list.flatMap(i => [PEGS[i].x, PEGS[i].y]))), data = new Float32Array(list.length * 3), dyn = buffer(gl, data, gl.DYNAMIC_DRAW);
    return { ...mesh(m, () => { gl.bindBuffer(gl.ARRAY_BUFFER, pos); at(4, 2, 8, 0, 1); gl.bindBuffer(gl.ARRAY_BUFFER, dyn); at(5, 3, 12, 0, 1); }), data, dyn, count: list.length };
  }
  const pinM = herd(new Mesh().lathe([[PIN * 1.7, 0], [PIN * 1.7, .05], [PIN * 1.05, .075], [PIN, .1], [PIN, .84], ...dome(PIN, .84, .07)], 14, 'z', [0, 0, 0]), pins), bumpM = herd(new Mesh().lathe([[.41, 0], [.41, .62], ...dome(.41, .62, .1, 4).slice(1, 4), [.2, .70], [.2, .76], ...dome(.17, .77, .05, 2)], 28, 'z', [0, 0, 0]), bumps);
  // таблички
  const tagD = new Float32Array(SLOTS * 10), tagB = buffer(gl, tagD, gl.DYNAMIC_DRAW), tags = mesh(new Mesh().plate(TAG.w, TAG.h, .055, TAG.r, .035), () => { gl.bindBuffer(gl.ARRAY_BUFFER, tagB); at(4, 4, 40, 0, 1); at(5, 4, 40, 16, 1); at(6, 2, 40, 32, 1); });
  const S = new Mesh(); { const a = 40, b = 24; for (let j = 0; j <= b; j++) for (let i = 0; i <= a; i++) { const t = i / a * Math.PI * 2, u = j / b * Math.PI; S.vert([Math.sin(u) * Math.cos(t), Math.cos(u), Math.sin(u) * Math.sin(t)], [0, 0, 0]); } for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) { const q = j * (a + 1) + i, w = q + a + 1; S.i.push(q, q + 1, w + 1, q, w + 1, w); } }
  const ballM = mesh(S); await soon();

  // ── картинки й написи ──
  const [board, room, back] = await pics, rest = soon;
  await textureA(gl, 0, { img: board, mips: true, aniso: 4 }, rest); await textureA(gl, 1, { img: room, mips: true }, rest); await textureA(gl, 2, { img: back }, rest);
  const font = (w, px) => w + ' ' + px + "px Oswald, 'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif";
  if (document.fonts) await Promise.race([Promise.all([document.fonts.load(font(700, 40), 'x0'), document.fonts.load(font(600, 40), 'Аа')]).catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true }); };
  const tx = cv(TEXT.w, TEXT.h), nx = cv(NW, NH), texts = [];
  for (let k = 0; k < 2; k++) { texts[k] = texture(gl, 3, { w: TEXT.w * TEXT.cols, h: TEXT.h * TEXT.rows, fmt: 'rgba', mips: true, aniso: 4 }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3); }
  const names = texture(gl, 4, { w: NW, h: NH * 2, fmt: 'rgba', mips: true, aniso: 4 }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 2);
  let staleT = [true, true], staleN = true;
  function cell(k, i, str, scale) {   // напис таблички i поля k: біле — фарба в літерах
    const g = tx, w = TEXT.w, h = TEXT.h; g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    // усі числа однакові заввишки й своїх пропорцій: x менший, цифри більші; тризначні трохи стиснуті. DOUBLE стоїть уздовж
    const size = (s, tall) => { g.font = font(700, 200); return 200 * tall / g.measureText('0').actualBoundingBoxAscent; }, wide = w * .87;
    const line = (parts, y, tall) => {
      const L = parts.map(([s, q]) => { const px = size(s, tall * q); g.font = font(700, px); return { s, px, w: g.measureText(s).width }; }), W = L.reduce((q, l) => q + l.w, 0), sx = Math.min(1, wide / W); let x = -W / 2;
      g.save(); g.translate(w / 2, y + tall / 2); g.scale(sx, 1); g.textAlign = 'left'; g.lineWidth = w * .022; for (const l of L) { g.font = font(700, l.px); g.strokeText(l.s, x, 0); g.fillText(l.s, x, 0); x += l.w; } g.restore();
    };
    const num = /^x(\d+)$/.exec(str);
    if (num) line([['x', .62], [num[1], 1]], h / 2, w * .77);
    else if (str === 'DOUBLE') { const tall = w * .52; g.font = font(700, size('0', tall)); const q = Math.min(1, h * .86 / g.measureText(str).width); g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); g.scale(q, Math.min(1, q * 1.15)); g.lineWidth = w * .022; g.strokeText(str, 0, tall / 2); g.fillText(str, 0, tall / 2); g.restore(); }
    else line([[str, 1]], h / 2, w * .52);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texts[k].t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, (i % TEXT.cols) * w, Math.floor(i / TEXT.cols) * h, gl.RGBA, gl.UNSIGNED_BYTE, g.canvas); staleT[k] = true;
  }
  for (let k = 0; k < 2; k++) cell(k, TEXT.cols * (TEXT.rows - 1), '?', .8);

  P.ready && await P.ready();
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const timer = new Timer(gl), sl = new Float32Array(SLOTS);
  const mk = () => ({
    cam: { x: 0, y: 11.3, h: 15, ex: 0, ey: 0 }, view: { x: 0, y: 0, w: 1, h: 1 }, tint: [.1, .5, .05], lamp: 1, bright: 1,
    pins: new Float32Array(PEGS.length * 3), ball: { on: false, x: 0, y: 0, z: .5, q: [0, 0, 0, 1] }, cart: { x: 0, jaw: 0 },
    tags: Array.from({ length: SLOTS }, () => ({ turn: Math.PI, kind: 0, lit: 0, dy: 0, dz: 0, size: 1 })), slots: new Float32Array(SLOTS),
  });
  const stage = { canvas, gl, timer, board: [mk(), mk()], n: 1, width: 0, height: 0, post: null };
  stage.reset = k => { const b = mk(); b.view = stage.board[k].view; b.cam = stage.board[k].cam; stage.board[k] = b; return b; };
  stage.label = (k, i, str) => cell(k, i, str);                       // i — номер лунки
  /* нік на балці; повертає, де місце для аватарки (одиниці сцени) */
  stage.name = (k, nick, o = {}) => {
    const g = nx, mid = NH / 2; g.clearRect(0, 0, NW, NH); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.direction = 'ltr';
    // знак платформи — ліворуч, на сталому місці: нік біжить, а він стоїть
    const left = o.icon ? NH * 1.75 : 0; if (o.icon) badge(g, o.icon, NH * 1.12, mid, NH * .66);
    const av = o.avatar ? NH * .98 : 0, free = NW - (o.icon ? left + 85 : 170); let px = 96; g.font = font(600, px); let w = nick ? g.measureText(nick).width : 0;
    if (w > free - av) { px *= (free - av) / w; g.font = font(600, px); w = free - av; }
    let cap = o.caption || '', cw = 0; if (cap) { g.font = font(500, 52); cw = g.measureText(cap).width + 34; if (cw + av + w > free) { cap = ''; cw = 0; } }
    let x = Math.max(left + 15, (NW - w - cw - av) / 2); if (cap) { g.fillStyle = 'rgba(220,212,198,.72)'; g.fillText(cap, x, mid + 19); x += cw; }
    const ax = x + av * .42; x += av; g.font = font(600, px); g.fillStyle = o.dim ? 'rgba(242,237,227,.8)' : '#f2ede3'; if (nick) g.fillText(nick, x, mid + px * .37);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, names.t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, k * NH, gl.RGBA, gl.UNSIGNED_BYTE, g.canvas); staleN = true;
    const u = (NAME.x1 - NAME.x0) / NW; return { x: NAME.x0 + ax * u, y: (NAME.y0 + NAME.y1) / 2, d: NH * .84 * u, w: w * u };
  };
  stage.resize = (w, h, dpr) => {
    const k = Math.min(dpr || 1, 2, Math.sqrt(3.9e6 / Math.max(1, w * h))), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)); stage.width = w; stage.height = h; stage.scale = k;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  };
  // точка сцени → пікселі сторінки (для аватарки); камера — та сама, якою намальовано кадр
  stage.at = (k, x, y, z) => { const { cam: c, view: v } = stage.board[k], D = c.h * EYE, w = (D - z) / D, ex = c.x + c.ex, ey = c.y + c.ey, a = v.w / v.h; return { x: v.x + v.w * (.5 + ((x - ex) / w + ex - c.x) / (a * c.h) / 2), y: v.y + v.h * (.5 - ((y - ey) / w + ey - c.y) / c.h / 2), s: v.h / 2 / c.h / w }; };
  const EYE = 4.1;                                                     // відстань камери — у пів-висотах кадру (кут ≈ 27°)

  let only = null, mute = false;                                       // пробний кадр малює по одному шейдеру
  const strip = () => { if (!mute) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
  function draw(k) {
    const b = stage.board[k], c = b.cam, v = b.view, a = v.w / v.h, D = c.h * EYE, wn = (D - 3) / D, wf = (D + 4) / D, A = -2 / (1 / wn - 1 / wf), B = 1 - A / wf, s = stage.scale;
    const X = Math.round(v.x * s), Y = Math.round((stage.height - v.y - v.h) * s), W = Math.round(v.w * s), H = Math.round(v.h * s); gl.viewport(X, Y, W, H); gl.scissor(X, Y, W, H);
    const use = p => { mute = !!only && p !== only; gl.useProgram(p.p); const u = p.u; if (u.uCam) gl.uniform4f(u.uCam, c.x, c.y, 1 / (a * c.h), 1 / c.h); if (u.uEye) gl.uniform3f(u.uEye, c.x + c.ex, c.y + c.ey, D); if (u.uZ) gl.uniform2f(u.uZ, A, B); if (u.uLight) gl.uniform4f(u.uLight, b.lamp, .55 + .45 * b.lamp, b.bright, 0); return u; };
    const el = (m, n) => { if (mute) return; gl.bindVertexArray(m.v); if (n) gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, n); else gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); };
    let u;
    // спереду назад: відеокарта не фарбує те, що закрите
    u = use(prog.tags); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texts[k].t); gl.uniform3fv(u.uTint, b.tint);
    for (let i = 0; i < SLOTS; i++) { const t = b.tags[i], o = i * 10; tagD[o] = slotX(i); tagD[o + 1] = TAG.y + t.dy; tagD[o + 2] = TAG.z; tagD[o + 3] = t.turn; tagD[o + 4] = i % TEXT.cols; tagD[o + 5] = Math.floor(i / TEXT.cols); tagD[o + 6] = t.kind; tagD[o + 7] = t.lit; tagD[o + 8] = t.size; tagD[o + 9] = t.dz; }
    gl.bindBuffer(gl.ARRAY_BUFFER, tagB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, tagD); el(tags, SLOTS);
    if (b.ball.on) { u = use(prog.ball); gl.uniform4f(u.uBall, b.ball.x, b.ball.y, b.ball.z, BALL); gl.uniform4fv(u.uRot, b.ball.q); gl.uniform3fv(u.uTint, b.tint); el(ballM); }
    u = use(prog.solid); gl.uniform2f(u.uMove, 0, 0); el(fixed); gl.uniform2f(u.uMove, b.cart.x, b.cart.jaw); el(cart);
    u = use(prog.pins); for (let i = 0; i < PEGS.length; i++) { const d = PEGS[i].r ? bumpM.data : pinM.data, o = pinAt[i] * 3; d[o] = b.pins[i * 3]; d[o + 1] = b.pins[i * 3 + 1]; d[o + 2] = b.pins[i * 3 + 2]; }
    for (const [m, r] of [[pinM, 0], [bumpM, 1]]) { gl.uniform1f(u.uRub, r); gl.bindBuffer(gl.ARRAY_BUFFER, m.dyn); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.data); el(m, m.count); }
    u = use(prog.board); if (b.ball.on) gl.uniform4f(u.uBall, b.ball.x, b.ball.y, b.ball.z, BALL); else gl.uniform4f(u.uBall, 0, 0, 0, 0); gl.uniform3fv(u.uTint, b.tint); sl.set(b.slots); gl.uniform1fv(u.uSlots, sl); gl.bindVertexArray(vQuad); strip();
    u = use(prog.back); gl.uniform1f(u.uFlip, k ? -1 : 1); gl.uniform3f(u.uSeam, k ? X : X + W, W * .24, stage.n > 1 ? 1 : 0); strip();
    gl.enable(gl.BLEND); u = use(prog.name); gl.uniform1f(u.uRow, k); strip(); gl.disable(gl.BLEND);
  }
  /* стійка між двома полями — темна сталь, як рами: смужки по пікселю, самими лише очищеннями. Градієнт у CSS Chrome збирав би 110 мс на першому ж кадрі гри */
  const STEEL = [[0, 5, 4, 4], [.07, 5, 4, 4], [.08, 88, 81, 73], [.15, 74, 68, 61], [.26, 42, 38, 35], [.5, 26, 23, 21], [.74, 42, 38, 35], [.85, 74, 68, 61], [.92, 88, 81, 73], [.93, 5, 4, 4], [1, 5, 4, 4]];
  function post({ x, y, w, h }) {
    const s = stage.scale, side = w > h, n = Math.max(1, Math.round((side ? h : w) * s)), X = Math.round(x * s), Y = Math.round((stage.height - y - h) * s), L = Math.round((side ? w : h) * s);
    for (let i = 0; i < n; i++) { const t = (i + .5) / n, j = STEEL.findIndex(q => q[0] >= t), a = STEEL[j - 1], b = STEEL[j], k = (t - a[0]) / (b[0] - a[0]), c = q => (a[q] + (b[q] - a[q]) * k) / 255; gl.clearColor(c(1), c(2), c(3), 1); if (side) gl.scissor(X, Y + i, L, 1); else gl.scissor(X + i, Y, 1, L); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.clearColor(0, 0, 0, 0);
  }
  stage.frame = () => {
    timer.poll(); timer.begin(); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (let k = 0; k < stage.n; k++) if (staleT[k]) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texts[k].t); gl.generateMipmap(gl.TEXTURE_2D); staleT[k] = false; }
    if (staleN) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, names.t); gl.generateMipmap(gl.TEXTURE_2D); staleN = false; }
    gl.enable(gl.SCISSOR_TEST); for (let k = 0; k < stage.n; k++) draw(k); if (stage.post) post(stage.post); gl.disable(gl.SCISSOR_TEST); gl.bindVertexArray(null); timer.end();
  };
  // пробний кадр: драйвер доробляє шейдери саме тут, а не на першому живому кадрі
  stage.resize(64, 64, 1); stage.n = 2; for (const b of stage.board) { b.view = { x: 0, y: 0, w: 64, h: 64 }; b.ball.on = true; } for (const k in SH) { only = prog[k]; stage.frame(); await fence(gl); await soon(); } only = null; for (const b of stage.board) b.ball.on = false; stage.n = 1;
  stage.lost = () => gl.isContextLost();
  stage.free = () => { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); };
  return stage;
}
