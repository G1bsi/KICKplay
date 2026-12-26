/* ══════════════════════════════════════════════════════════════
   render/steady.js — спокійна картинка: згладжування в часі (лише ПК; телефон малює просто на екран).
   Листок, травинка, шов, відблиск бувають дрібніші за піксель: самі чотири проби кадру ловлять їх через раз — і в русі дрібнота миготить. Тому:
     begin()  перед сценою зсуває проєкцію на частку пікселя, щокадру по-іншому (8 місць по колу); end() повертає її на місце;
     go()     після зведення світла збирає кадри докупи: шукає ту саму точку в попередній картинці й додає до неї 1/12 нового кадру. Далі — легка гострота, щоб різкість лишилась така, як була.
   Де ця точка була кадр тому: світ — глибина + рух камери; бійці — свій зсув і поворот кожного (V.rows; хто їде сам, каже альфа, MOVER у glsl.js: бійці, куполи, гільзи); руки й зброя — рух кістки зброї в руках.
   Хвостів за рухомим немає з двох причин: стара барва не може вийти за межі того, що довкола пікселя зараз (дев'ять сусідів), а місце, з якого щойно зійшов боєць чи ствол (раніше все там було ближче), береться лише з нового кадру.
   Що швидше їде картинка, то більша частка нового кадру: у русі миготіння не видно, а розмиття видно. Дим, спалахи й трасери (fx.draw) малюються після, гострими; сліди куль і тінь диму (fx.ground) — до, вони частина поверхні. Кадр після стрибка камери (cut) — без історії.
   Зерно тіней (glsl.js turn()) і прозорого листя теж іде по колу з цих восьми кадрів і складається в рівний тон.
   Вимкнути для порівняння: look=steady:0 в адресі або LOOK.stage.post.look.steady = 0
   ══════════════════════════════════════════════════════════════ */
import { G, pass, rt } from './glsl.js'; import { PB, B_ITEM, B_ITEM2 } from './arms.js';
const T3 = window.THREE, NM = 16, { sin, cos, tan, abs, hypot, PI } = Math, TN = tan(31 * PI / 180);

const STILL = `uniform sampler2D uT, uD, uH; uniform vec4 uS, uK, uK2, uPr, uPn, uM[${NM}], uMD[${NM}]; uniform float uW[9]; uniform mat3 uWA, uNA, uQA, uBA; uniform vec3 uWB, uNB; uniform int uN; layout(location = 0) out vec4 o;
float zOf(float d) { d = d * 2. - 1.; return d < -.84 ? uPn.w / ((d + .92) * 12.5 + uPn.z) : uPr.w / (d + uPr.z); }
vec3 ycc(vec3 c) { return vec3(dot(c, vec3(.25, .5, .25)), dot(c, vec3(.5, 0., -.5)), dot(c, vec3(-.25, .5, -.25))); }
vec3 rgb(vec3 c) { float t = c.x - c.z; return vec3(t + c.y, c.x + c.z, t - c.y); }
// бікубічна вибірка (Катмулл — Ром) п'ятьма звертаннями: стара картинка не розмивається від того, що її щокадру зсувають
vec4 cat(vec2 s) { vec2 t = floor(s - .5) + .5, f = s - t, f2 = f * f, f3 = f2 * f, w0 = -.5 * f3 + f2 - .5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1., w2 = -1.5 * f3 + 2. * f2 + .5 * f, w3 = .5 * f3 - .5 * f2, w = w1 + w2, l = uS.xy - .5, a = clamp(t - 1., vec2(.5), l) * uS.zw, c = clamp(t + w2 / w, vec2(.5), l) * uS.zw, d = clamp(t + 2., vec2(.5), l) * uS.zw;
  float A = w.x * w0.y, B = w0.x * w.y, C = w.x * w.y, D = w3.x * w.y, E = w.x * w3.y; vec4 m = textureLod(uH, c, 0.); vec3 q = textureLod(uH, vec2(c.x, a.y), 0.).rgb * A + textureLod(uH, vec2(a.x, c.y), 0.).rgb * B + m.rgb * C + textureLod(uH, vec2(d.x, c.y), 0.).rgb * D + textureLod(uH, vec2(c.x, d.y), 0.).rgb * E; return vec4(max(q / (A + B + C + D + E), 0.), m.a); }
void main() { ivec2 p = ivec2(gl_FragCoord.xy), m = ivec2(uS.xy) - 1; vec3 c = vec3(0), a = c, b = c, lo = vec3(9), hi = -lo; float dn = 1., df = 0., mk = 0.;
  for (int k = 0; k < 9; k++) { ivec2 q = clamp(p + ivec2(k % 3, k / 3) - 1, ivec2(0), m); vec4 t = texelFetch(uT, q, 0); vec3 s = ycc(t.rgb); float d = texelFetch(uD, q, 0).r; c += s * uW[k]; a += s; b += s * s; lo = min(lo, s); hi = max(hi, s); if (d < dn) { dn = d; mk = t.a; } df = max(df, d); }
  float zf = min(zOf(df), 6e4); if (uK.x > .5) { o = vec4(texelFetch(uT, p, 0).rgb, zf); return; }
  vec2 n = gl_FragCoord.xy / uS.xy * 2. - 1., h; float z = zOf(dn), al = uK.z; vec3 q = vec3(n * z, z), w;
  if (dn < .08) { w = uNA * q + uNB; al = uK2.y; }
  else { w = uWA * q + uWB; if (mk > 1.02) { al = uK2.x; vec3 P = uBA * q; float e = 30.; int j = -1; for (int i = 0; i < uN; i++) { vec3 d = P - uM[i].xyz; float l = dot(d.xz, d.xz); if (l < e && d.y > -.7 && d.y < 9. && l < (d.y > 2.4 ? 30. : 3.)) { e = l; j = i; } } if (j < 0) al = .3; else { vec3 L = P - uM[j].xyz; float s = sin(uM[j].w), k = cos(uM[j].w); w = uQA * (vec3(k * L.x + s * L.z, L.y, k * L.z - s * L.x) + uMD[j].xyz); } } }
  h = (w.xy / max(w.z, 1e-3) * .5 + .5) * uS.xy; al = mix(al, uK.w, sqrt(sat(length(h - gl_FragCoord.xy) / uK2.w - uK2.z)));
  vec4 H = cat(h); vec3 g = ycc(H.rgb); a /= 9.; vec3 v = sqrt(max(b / 9. - a * a, 0.)) * uK.y, l = max(a - v, lo), u = min(a + v, hi), e = (u - l) * .5 + 1e-4, r = g - (u + l) * .5; float k = max(abs(r.x) / e.x, max(abs(r.y) / e.y, abs(r.z) / e.z)); if (k > 1.) g = (u + l) * .5 + r / k;
  bool lost = h.x < 0. || h.y < 0. || h.x > uS.x || h.y > uS.y || w.z <= 0. || H.a < w.z * .95 - .02; o = vec4(max(rgb(lost ? c : mix(g, c, al)), 0.), zf); }`;
/* гострота за чотирма сусідами (спосіб RCAS): підсилює край рівно настільки, щоб не вийти за найтемніше й найсвітліше поруч, — облямівок не буває */
const CRISP = `uniform sampler2D uT; uniform vec4 uS; uniform float uA; layout(location = 0) out vec4 o; ivec2 M; vec3 t(ivec2 p) { return sqrt(max(texelFetch(uT, clamp(p, ivec2(0), M), 0).rgb, 0.)); }
void main() { ivec2 p = ivec2(gl_FragCoord.xy); M = ivec2(uS.xy) - 1; vec3 e = t(p), b = t(p + ivec2(0, 1)), d = t(p - ivec2(1, 0)), f = t(p + ivec2(1, 0)), h = t(p - ivec2(0, 1)), lo = min(min(b, d), min(f, h)), hi = max(max(b, d), max(f, h)), x = lo / (4. * hi + 1e-4), y = (1. - hi) / min(4. * lo - 4., -1e-4), q = max(-x, y); float k = max(-.1875, min(max(q.r, max(q.g, q.b)), 0.)) * uA; vec3 c = max((k * (b + d + f + h) + e) / (4. * k + 1.), 0.); o = vec4(c * c, 1.); }`;
export const STEADY = [STILL, CRISP];

const JX = [0], JY = [0]; for (let i = 1; i <= 8; i++) { const r = b => { let f = 1, x = 0, k = i; while (k) { f /= b; x += f * (k % b); k = k / b | 0; } return x - .5; }; JX.push(r(2)); JY.push(r(3)); }
/* C = A · B, матриці 3×3 рядками (Float64Array 9) */
const mul = (C, A, B) => { for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return C; }, app = (o, A, x, y, z) => { for (let i = 0; i < 3; i++) o[i] = A[i * 3] * x + A[i * 3 + 1] * y + A[i * 3 + 2] * z; return o; }, rot = (C, x, y, z, w) => { C[0] = 1 - 2 * (y * y + z * z); C[1] = 2 * (x * y - z * w); C[2] = 2 * (x * z + y * w); C[3] = 2 * (x * y + z * w); C[4] = 1 - 2 * (x * x + z * z); C[5] = 2 * (y * z - x * w); C[6] = 2 * (x * z - y * w); C[7] = 2 * (y * z + x * w); C[8] = 1 - 2 * (x * x + y * y); return C; }, tr = (C, A) => { for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] = A[j * 3 + i]; return C; }, M = () => new Float64Array(9), set = (u, m) => u.value.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
/* стан камери й рук одного кадру: очі, осі камери, проєкції (B: піксель·z → світ; Q: світ → піксель·z; те саме для рук) */
const shot = () => ({ x: 0, y: 0, z: 0, B: M(), Q: M(), NB: M(), NQ: M(), R: M(), t: new Float64Array(3), g: -1 });
export class Steady {
  constructor(renderer, look) { const N = () => ({ value: null }), V4 = () => ({ value: new T3.Vector4() }), F = v => ({ value: v }), A3 = () => F(new T3.Matrix3()), V3 = () => F(new T3.Vector3()); this.r = renderer; this.look = look; this.j = this.k = this.i = this.f = 0; this.fresh = true; this.a = shot(); this.b = shot(); this.n = 0; this.md = new Float64Array(NM); this.P = new Float64Array(256 * 5).fill(-9); this.m1 = M(); this.m2 = M(); this.m3 = M(); this.v = new Float64Array(3);
    this.p = { still: pass(STILL, { uT: N(), uD: N(), uH: N(), uS: V4(), uK: V4(), uK2: V4(), uPr: V4(), uPn: V4(), uW: F(new Float32Array(9)), uM: F(new Float32Array(NM * 4)), uMD: F(new Float32Array(NM * 4)), uN: F(0), uWA: A3(), uNA: A3(), uQA: A3(), uBA: A3(), uWB: V3(), uNB: V3() }), crisp: pass(CRISP, { uT: N(), uS: V4(), uA: F(.5) }) }; this.T = null; }
  size(W, H) { this.free(); this.T = [0, 1].map(() => rt(W, H)); this.W = W; this.H = H; this.i = 0; this.fresh = true; }
  use(rw, rh) { if (this.T) for (const t of this.T) t.viewport.set(0, 0, rw, rh); this.rw = rw; this.rh = rh; this.fresh = true; }
  get on() { return this.look.steady > 0; }
  /* перед малюванням сцени: near — проєкція рук (G.uNP), parts — частини сцени (рух зброї бере в 'hands') */
  begin(V, cam, near, parts, cut) { let hands = null; for (let i = 0; i < parts.length; i++) if (parts[i].name === 'hands') hands = parts[i]; const a = cam.projectionMatrix.elements, b = near.elements, k = this.k = G.uPxR.value.y = cut || this.fresh || !this.on ? 0 : this.j = this.j % 8 + 1; if (cut) this.fresh = true; if (this.on) this.pose(V, cam, near, hands); this.a8 = a[8]; this.a9 = a[9]; this.b8 = b[8]; this.b9 = b[9]; const x = JX[k] * 2 / this.rw, y = JY[k] * 2 / this.rh; a[8] -= x; a[9] -= y; b[8] -= x; b[9] -= y; }
  end(cam, near) { const a = cam.projectionMatrix.elements, b = near.elements; a[8] = this.a8; a[9] = this.a9; b[8] = this.b8; b[9] = this.b9; }
  pose(V, cam, near, hands) {
    const q = this.b; this.b = this.a; this.a = q; const o = this.b, e = cam.matrixWorld.elements, p = cam.projectionMatrix.elements, n = near.elements; q.x = e[12]; q.y = e[13]; q.z = e[14];
    // x = (n.x + p8)·z / p0: зсув центра проєкції (у грі нуль) — у третьому стовпці
    for (let i = 0; i < 3; i++) { const R = e[i], U = e[4 + i], D = -e[8 + i]; q.B[i * 3] = R / p[0]; q.B[i * 3 + 1] = U / p[5]; q.B[i * 3 + 2] = D + R * p[8] / p[0] + U * p[9] / p[5]; q.Q[i] = R * p[0] - D * p[8]; q.Q[3 + i] = U * p[5] - D * p[9]; q.Q[6 + i] = D; }
    { const A = hands && hands.A, k = A ? TN / A.tan : 1, X = A ? A.dir[0] * (1 - k) : 0, Y = A ? A.dir[1] * (1 - k) : 0, B = q.NB, Q = q.NQ; B.fill(0); Q.fill(0); B[0] = 1 / (n[0] * k); B[2] = (n[8] / n[0] - X) / k; B[4] = 1 / (n[5] * k); B[5] = (n[9] / n[5] - Y) / k; B[8] = -1; Q[0] = n[0] * k; Q[2] = -(n[0] * X - n[8]); Q[4] = n[5] * k; Q[5] = -(n[5] * Y - n[9]); Q[8] = -1;
      const b = A && (A.gun ? PB : A.item ? B_ITEM : -1); q.g = A && b >= 0 ? A.gun * 100 + b : -1; if (q.g >= 0) { const g = A.B, s = b * 8; rot(q.R, g[s], g[s + 1], g[s + 2], g[s + 3]); q.t[0] = g[s + 4]; q.t[1] = g[s + 5]; q.t[2] = g[s + 6]; } }
    /* бійці, що зрушили від минулого кадру: до шістнадцяти найближчих */
    const R = V.rows, I = V.ids, P = this.P, U = this.p.still.uniforms, m = U.uM.value, d = U.uMD.value, L = this.md, f = ++this.f, fx = -e[8], fz = -e[10]; let c = 0; for (let i = 0; i < V.n; i++) { const s = i * 20, w = ((I ? I[i] : i) & 255) * 5, x = R[s], y = R[s + 1], z = R[s + 2], a = R[s + 3], dx = P[w] - x, dy = P[w + 1] - y, dz = P[w + 2] - z; let da = P[w + 3] - a; const was = P[w + 4] === f - 1; P[w] = x; P[w + 1] = y; P[w + 2] = z; P[w + 3] = a; P[w + 4] = f; if (!was) continue; da -= Math.round(da / (2 * PI)) * 2 * PI; const mv = abs(dx) + abs(dy) + abs(dz); if (mv > 4 || mv < 2e-4 && abs(da) < 5e-4) continue; const X = x - q.x, Z = z - q.z, l = X * X + Z * Z; if (l > 6e4 || l > 9 && X * fx + Z * fz < 0) continue;
      let j = c; if (c < NM) c++; else { if (L[NM - 1] <= l) continue; j = NM - 1; } while (j > 0 && L[j - 1] > l) { L[j] = L[j - 1]; for (let t = 0; t < 4; t++) { m[j * 4 + t] = m[j * 4 - 4 + t]; d[j * 4 + t] = d[j * 4 - 4 + t]; } j--; } L[j] = l; m[j * 4] = X; m[j * 4 + 1] = y - q.y; m[j * 4 + 2] = Z; m[j * 4 + 3] = da; d[j * 4] = x + dx - o.x; d[j * 4 + 1] = y + dy - o.y; d[j * 4 + 2] = z + dz - o.z; }
    U.uN.value = c;
  }
  /* кадр lin (стиснуте світло) + глибина → нова історія → знову lin, вже спокійний. pr — uniform-и глибини з post.js */
  go(lin, depth, pr, draw) {
    if (!this.on) { this.fresh = true; return; } const q = this.a, o = this.fresh ? this.a : this.b, s = this.p.still.uniforms, k = this.k, L = this.look, n = this.i ^ 1, { m1, m2, m3, v } = this;
    set(s.uBA, q.B); set(s.uQA, o.Q); set(s.uWA, mul(m1, o.Q, q.B)); app(v, o.Q, q.x - o.x, q.y - o.y, q.z - o.z); s.uWB.value.set(v[0], v[1], v[2]);
    if (q.g >= 0 && q.g === o.g) { mul(m1, o.R, tr(m2, q.R)); app(v, m1, q.t[0], q.t[1], q.t[2]); const x = o.t[0] - v[0], y = o.t[1] - v[1], z = o.t[2] - v[2]; mul(m2, o.NQ, m1); set(s.uNA, mul(m3, m2, q.NB)); app(v, o.NQ, x, y, z); s.uNB.value.set(v[0], v[1], v[2]); } else { set(s.uNA, mul(m3, o.NQ, q.NB)); s.uNB.value.set(0, 0, 0); }
    { const W = s.uW.value; let t = 0; for (let i = 0; i < 9; i++) { const a = i % 3 - 1 - JX[k], b = (i / 3 | 0) - 1 - JY[k]; t += W[i] = Math.exp(-L.steadyK * (a * a + b * b)); } for (let i = 0; i < 9; i++) W[i] /= t; }
    s.uT.value = lin.texture; s.uD.value = depth; s.uH.value = this.T[this.i].texture; s.uS.value.set(this.rw, this.rh, 1 / this.W, 1 / this.H); s.uK.value.set(this.fresh ? 1 : 0, L.steadyG, L.steadyA[0], L.steadyA[1]); s.uK2.value.set(L.steadyA[2], L.steadyA[3], L.steadyV[0], L.steadyV[1]); s.uPr.value.copy(pr.uPr.value); s.uPn.value.copy(pr.uPn.value);
    const R = this.r, keep = R.autoClear; R.autoClear = false; draw(R, this.p.still, this.T[n]); this.i = n; const c = this.p.crisp.uniforms; c.uT.value = this.T[n].texture; c.uS.value.copy(s.uS.value); c.uA.value = L.crisp; draw(R, this.p.crisp, lin); R.autoClear = keep; this.fresh = false;
  }
  free() { if (this.T) this.T.forEach(t => t.dispose()); this.T = null; }
  dispose() { this.free(); this.p.still.dispose(); this.p.crisp.dispose(); }
}
