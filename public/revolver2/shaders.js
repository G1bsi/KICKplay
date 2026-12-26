/* revolver2/shaders.js — усі шейдери сцени револьвера. Світло рахується в лінійному просторі, наприкінці кожного шейдера outc():
   віньєтка, плівкова крива, дизер — тож окремого проходу на весь екран немає.
   Осі: X — до дула, Y — вгору, Z — праворуч від стрільця; одиниця = 1 см. */

// ── дані кадру: Scene — на кожну половину екрана, Gun — на кожен револьвер ──
const BLOCKS = `
layout(std140) uniform Scene {
  mat4 uVP;
  vec4 uEye;            // око; w — час, с
  vec4 uR, uU, uF;      // камера: праворуч (w — tan півкута по ширині), вгору (w — по висоті), уперед (w — відстань фокуса)
  vec4 uScr;            // ліва й нижня межа вікна, ширина й висота, пікселі
  vec4 uLamp;           // лампа над столом; w — радіус світної частини
  vec4 uAxis;           // вісь плафона; w — косинус краю променя
  vec4 uLampC;          // колір × сила; w — густина серпанку
  vec4 uFl;             // дуло; w — спалах зараз 0…1
  vec4 uFlC;            // колір спалаху; w — скільки спалаху повертає кімната
  vec4 uMix;            // відблиски, розсіяне світло, фон, експозиція
  vec4 uCool;           // додаткове холодне світло ззаду: напрямок; w — сила
  vec4 uTab;            // стіл: рівень, край ближній, край дальній, півширина
  vec4 uSH[9];          // розсіяне світло кімнати
  vec4 uHz;             // промінь у повітрі: наскільки вище лампи його вершина, косинус розхилу
  vec4 uCard[21];       // 7 щитів світла для відблисків на зброї: напрямок + м'якість краю; бік (x, z) + пів-розміри; колір
};
layout(std140) uniform Gun {
  mat4 uLVP;            // тінь лампи
  vec4 uTile;           // ділянка в карті м'якої тіні (зсув, розмір)
  vec4 uCap[6];         // 3 капсули (ствол, рама, руків'я): кінець A + радіус, кінець B
  vec4 uX[14];          // на кожну кістку: x — скільки світла доходить (патрон у глибині каналу темнішає)
  vec4 uB[42];          // матриці 3×4
};
`;

const COMMON = `
#define PI 3.14159265
#define uCoc 1.15   /* отвір об'єктива, см: скільки боке */
float sat(float x) { return clamp(x, 0., 1.); }
float sq(float x) { return x * x; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
`;

// ── світло лампи: сила за кутом від осі плафона й відстанню ──
const LAMP = `
float lampCone(vec3 toP) { float c = dot(toP, uAxis.xyz); return smoothstep(uAxis.w - .10, uAxis.w + .13, c) * .97 + .03 * sat(c * 2.); }
vec3 lampE(vec3 P) { vec3 d = P - uLamp.xyz; float d2 = dot(d, d); return uLampC.rgb * lampCone(d * inversesqrt(d2)) * (2500. / max(d2, 60.)); }   // 1 на відстані 50 см
`;

const FRAG = COMMON + LAMP + `
uniform samplerCube uEnv; uniform sampler2D uNoise;
// плівкова крива (AgX): м'які світлі місця, глибокі тіні; віддає вже готові для екрана числа
vec3 tone(vec3 c) {
  c = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104) * c;
  c = clamp((log2(max(c, 1e-6)) + 12.47393) / 16.5, 0., 1.);
  vec3 a = c * c, b = a * a; c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + .4298 * a + .1191 * c - .00232;
  c = pow(max(c, 0.), vec3(1.32)); float l = dot(c, vec3(.2126, .7152, .0722)); c = l + (c - l) * 1.28;
  return mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116) * c;
}
vec3 fin(vec3 c) {
  vec2 q = (gl_FragCoord.xy - uScr.xy) / uScr.zw * 2. - 1.; c *= uMix.w * (1. - .34 * smoothstep(.35, 2., dot(q, q)));
  return tone(c) + (ign(gl_FragCoord.xy) - .5) / 220.;
}
// світлий промінь лампи в повітрі: скільки світла розсіює серпанок на шляху від ока до точки (точний інтеграл усередині конуса)
vec3 haze(vec3 D, float T) {
  vec3 q = uEye.xyz - uLamp.xyz + uAxis.xyz * uHz.x; float c = uHz.y, c2 = c * c, da = dot(D, uAxis.xyz), qa = dot(q, uAxis.xyz), qd = dot(q, D);
  float A = da * da - c2, B = da * qa - c2 * qd, C = qa * qa - c2 * dot(q, q), S = B * B - A * C; if (S <= 0. || uLampC.w <= 0.) return vec3(0);
  S = sqrt(S); float a = (-B + S) / A, b = (-B - S) / A, t0 = min(a, b), t1 = max(a, b); if (A > 0.) { t0 = t1; t1 = T; }
  if (qa + .5 * (t0 + t1) * da < 0.) return vec3(0); float e0 = uHz.x + 2.5 - qa; if (da > 1e-4) t0 = max(t0, e0 / da); else if (da < -1e-4) t1 = min(t1, e0 / da);   // над краєм плафона променя нема
  t0 = max(t0, 0.); t1 = min(t1, T); if (t1 <= t0) return vec3(0);
  float h = max(sqrt(max(dot(q, q) - qd * qd, 0.)), 5.), I = (atan((t1 + qd) / h) - atan((t0 + qd) / h)) / h, w = (t1 - t0) / h;
  vec3 M = uEye.xyz + D * (.5 * (t0 + t1)); float n = texture(uNoise, M.xy * .011 + vec2(uEye.w * .004, -uEye.w * .007)).r + texture(uNoise, M.zy * .023 - vec2(uEye.w * .006, uEye.w * .011)).r;
  return uLampC.rgb * (I * uLampC.w * w / (w + .55) * (.35 + .65 * n));
}
float lod(float r) { return 4. * pow(sat((r - .08) / .92), .625); }
vec3 shE(vec3 n) { return max(uSH[0].rgb * .282095 + uSH[1].rgb * (.488603 * n.y) + uSH[2].rgb * (.488603 * n.z) + uSH[3].rgb * (.488603 * n.x) + uSH[4].rgb * (1.092548 * n.x * n.y) + uSH[5].rgb * (1.092548 * n.y * n.z)
  + uSH[6].rgb * (.315392 * (3. * n.z * n.z - 1.)) + uSH[7].rgb * (1.092548 * n.x * n.z) + uSH[8].rgb * (.546274 * (n.x * n.x - n.y * n.y)), 0.); }
vec3 envF(vec3 f0, float r, float nv) { vec4 k = r * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); float a = min(k.x * k.x, exp2(-9.28 * nv)) * k.x + k.y; vec2 ab = vec2(-1.04, 1.04) * a + k.zw; return f0 * ab.x + ab.y; }
// відблиск світла з розміром: rad/d — кутовий радіус джерела
vec3 ggx(vec3 N, vec3 V, vec3 L, float nv, float a, float wide, vec3 f0) {
  float nl = dot(N, L); if (nl <= 0.) return vec3(0); vec3 H = normalize(V + L); float nh = sat(dot(N, H)), vh = sat(dot(V, H)), a2 = a * a, w = sat(a + wide * .5), d = a2 / (PI * sq(nh * nh * (a2 - 1.) + 1.));
  return (f0 + (1. - f0) * exp2((-5.55473 * vh - 6.98316) * vh)) * (d * sq(a / w) * .25 / mix(2. * nl * nv, nl + nv, a) * 2. * nl);
}
// студійні щити: м'які прямокутники довкола зброї; що шорсткіша поверхня, то ширший і слабший відблиск
vec3 rig(vec3 R, float a) {
  vec3 c = vec3(0);
  for (int i = 0; i < 21; i += 3) {
    vec4 Z = uCard[i], B = uCard[i + 1]; float z = dot(R, Z.xyz); if (z < .12) continue; vec3 X = vec3(B.x, 0., B.y); vec2 p = abs(vec2(dot(R, X), dot(R, cross(Z.xyz, X)))) / z, w = vec2(Z.w + a * 3.), h = B.zw, f = smoothstep(vec2(0), vec2(1), (h + .5 * w - p) / min(w, 2. * h)) * min(vec2(1), 2. * h / w);
    c += uCard[i + 2].rgb * (f.x * f.y);
  }
  return c;
}
vec3 toward(vec3 L, vec3 R, float rad) { vec3 c = dot(L, R) * R - L; return L + c * sat(rad * inversesqrt(max(dot(c, c), 1e-4))); }   // найближча до відбитого променя точка джерела
`;

const BONES = `
vec3 bonP(int b, vec3 p) { vec4 q = vec4(p, 1.); return vec3(dot(uB[b * 3], q), dot(uB[b * 3 + 1], q), dot(uB[b * 3 + 2], q)); }
vec3 bonN(int b, vec3 n) { return vec3(dot(uB[b * 3].xyz, n), dot(uB[b * 3 + 1].xyz, n), dot(uB[b * 3 + 2].xyz, n)); }
`;

// ══ зброя й патрони: один шейдер, частини — «кістки» ══
const GUN_VS = BLOCKS + BONES + `
layout(location = 0) in vec3 aP; layout(location = 1) in vec4 aN; layout(location = 2) in vec2 aT; layout(location = 3) in uint aB;
uniform int uBase; out vec3 vP, vN; out vec2 vT; flat out float vX;
void main() { int b = int(aB) + uBase + gl_InstanceID; vP = bonP(b, aP); vN = bonN(b, aN.xyz); vT = aT; vX = uX[b].x; gl_Position = uVP * vec4(vP, 1.); }`;

// освітлення металу й дерева: лампа з тінню, вікно, кімната, спалах
const LIT = `
uniform sampler2DShadow uShad; uniform vec4 uShT;   // ділянка карти тіні: зсув x, масштаб x, розмір текселя
float shadow(vec3 P, vec3 N) {
  vec4 q = uLVP * vec4(P + N * .10, 1.); vec3 s = q.xyz / q.w * .5 + .5; if (s.x < .01 || s.x > .99 || s.y < .01 || s.y > .99) return 1.; s.z -= .0007;
  float e = uShT.z * 1.7, r = ign(gl_FragCoord.xy) * 6.283, c = cos(r) * e, n = sin(r) * e; vec2 u = vec2(s.x * uShT.y + uShT.x, s.y), k = vec2(uShT.y, 1.);
  return (texture(uShad, vec3(u + vec2(c, n) * k, s.z)) + texture(uShad, vec3(u - vec2(c, n) * k, s.z)) + texture(uShad, vec3(u + vec2(-n, c) * .55 * k, s.z)) + texture(uShad, vec3(u - vec2(-n, c) * .55 * k, s.z))) * .25;
}
vec3 lit(vec3 P, vec3 N, vec3 Ng, vec3 V, vec3 alb, float metal, float rough, float ao) {
  float nv = max(dot(N, V), .02); vec3 f0 = mix(vec3(.04), alb, metal), dif = alb * (1. - metal), c;
  vec3 dx = dFdx(N), dy = dFdy(N); float a = rough * rough; a = sqrt(sat(a * a + min(.25 * (dot(dx, dx) + dot(dy, dy)), .08)));   // дрібні ребра не миготять
  vec3 R = reflect(-V, N), L = uLamp.xyz - P; float d = length(L), sh = shadow(P, Ng); vec3 E = lampE(P) * sh, Lr = normalize(toward(L, R, uLamp.w));
  c = dif * E * (sat(dot(N, L) / d) / 1.) + E * ggx(N, V, Lr, nv, a, uLamp.w / d, f0) * PI;
  float so = sat(pow(nv + ao, exp2(-16. * a - 1.)) - 1. + ao);   // відблиски не світяться в щілинах
  vec3 e = textureLod(uEnv, R, lod(sqrt(a))).rgb, cr = rig(R, a); float under = sat(.5 + R.y * 1.6 + .35);
  c += (e * (uMix.x * under) + cr) * envF(f0, sqrt(a), nv) * so + dif * shE(N) * (ao * uMix.y);
  c += uCool.w * vec3(.5, .74, 1.) * ggx(N, V, normalize(uCool.xyz), nv, max(a, .12), .3, f0) * (so * PI);
  if (uFl.w > .001) {   // спалах: світло від дула й відсвіт усієї кімнати
    vec3 F = uFl.xyz - P; float f2 = dot(F, F), fd = sqrt(f2); vec3 fe = uFlC.rgb * (uFl.w * 420. / max(f2, 9.));
    c += fe * (dif * sat(dot(N, F) / fd) + ggx(N, V, normalize(toward(F, R, 3.)), nv, max(a, .1), 3. / fd, f0) * PI) + uFlC.rgb * uFl.w * uFlC.w * (dif * .5 + envF(f0, sqrt(a), nv) * (.35 + .65 * sat(R.x + .4))) * so;
  }
  return c;
}`;

const GUN_FS = BLOCKS + FRAG + LIT + `
in vec3 vP, vN; in vec2 vT; flat in float vX; layout(location = 0) out vec4 o;
uniform sampler2D uCol, uOrm, uNrm; uniform vec4 uMat, uTint; uniform bool uBrass;   // uMat: метал, шорсткість, сила нормалей, є карти; uBrass — патрони
void main() {
  vec3 Ng = normalize(vN), N = Ng, V = normalize(uEye.xyz - vP), alb = uTint.rgb; float metal = uMat.x, rough = uMat.y, ao = uTint.w;
  if (uMat.w > .5) {
    vec4 m = texture(uOrm, vT); alb *= texture(uCol, vT).rgb; ao = m.r; rough *= m.g; metal *= m.b;
    vec3 n = (texture(uNrm, vT).xyz * 255. - 128.) / 127.; n.xy *= uMat.z; n.z = max(n.z, .05);
    vec3 px = dFdx(vP), py = dFdy(vP); vec2 tx = dFdx(vT), ty = dFdy(vT); vec3 cy = cross(py, N), cx = cross(N, px), T = cy * tx.x + cx * ty.x, B = cy * tx.y + cx * ty.y; float k = max(dot(T, T), dot(B, B));
    if (k > 0.) { k = inversesqrt(k); N = normalize(T * (k * n.x) - B * (k * n.y) + N * n.z); }
  }
  vec3 c = lit(vP, N, Ng, V, alb, metal, clamp(rough, .1, 1.), ao); if (uBrass) c *= vX;
  float d = distance(uEye.xyz, vP); c += haze(-V, d); o = vec4(fin(c), 1.);
}`;

// ══ лампа: колір (корінь), затінення, метал, шорсткість і світіння — у вершинах ══
const SOLID_VS = BLOCKS + `
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN; layout(location = 2) in vec4 aC; layout(location = 3) in vec4 aM;
uniform mat4 uSway; out vec3 vP, vN; out vec4 vC, vM;
void main() { vP = (uSway * vec4(aP, 1.)).xyz; vN = mat3(uSway) * aN; vC = aC; vM = aM; gl_Position = uVP * vec4(vP, 1.); }`;
const SOLID_FS = BLOCKS + FRAG + LIT + `
in vec3 vP, vN; in vec4 vC, vM; layout(location = 0) out vec4 o;
void main() {
  vec3 N = normalize(vN), V = normalize(uEye.xyz - vP); if (dot(N, V) < 0.) N = -N; vec3 alb = vC.rgb * vC.rgb;
  float n = texture(uNoise, vP.xy * .09 + vP.zy * .07).r; vec3 c = vec3(0);
  if (vM.z < .5) c = lit(vP, N, N, V, alb * (.75 + .5 * n), vM.x, sat(vM.y * (.75 + .5 * n)), vC.a);
  c += uLampC.rgb * (vM.z * vM.z * 7.); c += haze(-V, distance(uEye.xyz, vP)); o = vec4(fin(c), 1.);
}`;

// ══ барабан у русі: тіло обертання, а на ньому — точне середнє за дугу, яку барабан пройшов за цей кадр ══
// Сталь (долики, пази, зірка) — з карти «кут 60° × рядок», у якій наперед пораховано сім ширин розмиття; камори й денця — формулою: яка частка дуги потрапляє в коло.
const SPIN_VS = BLOCKS + `
layout(location = 0) in vec3 aP; layout(location = 1) in vec4 aQ;   // x, радіус, кут; нормаль (уздовж осі, від осі), рядок карти, вид: 0 — бік, 1 — торець, 2 — денця
uniform mat4 uSway; uniform vec4 uSpin; out vec3 vP; out vec4 vQ; flat out float vK; out float vR;
void main() { float c = cos(aP.z), s = sin(aP.z); vP = (uSway * vec4(aP.x, aP.y * c, aP.y * s, 1.)).xyz; vQ = vec4(aP.z, aQ.xyz); vK = aQ.w; vR = aP.y; gl_Position = uVP * vec4(vP, 1.); gl_Position.z -= 4e-5 * gl_Position.w; }`;
const SPIN_FS = BLOCKS + FRAG + LIT + `
in vec3 vP; in vec4 vQ; flat in float vK; in float vR; layout(location = 0) out vec4 o; uniform sampler2D uSpun; uniform mat4 uSway; uniform vec4 uSpin, uRing, uBr, uBr2, uPr;   // uSpin: кут, дуга зі знаком, заряджені камори (біти), непрозорість; uRing: коло камор, радіуси фланця, капсуля й камори; uBr/uBr2/uPr: латунь, капсуль; uBr2: метал, шорсткість латуні, фаза смуг, їх сила
float F(float x, float a) { float k = floor(x / 6.2831853); return k * 2. * a + min(x - k * 6.2831853, 2. * a); }
float part(float a0, float a1, float c, float a) { return a <= 0. ? 0. : (F(a1 - c + a, a) - F(a0 - c + a, a)) / (a1 - a0); }   // яка частка дуги a0…a1 лежить у проміжку c ± a
float half_(float r, float R) { float d = uRing.x; return abs(r - d) >= R ? 0. : acos(clamp((r * r + d * d - R * R) / (2. * r * d), -1., 1.)); }
vec4 lay(float l, vec2 q, float map) { return texture(uSpun, vec2(q.x, (l * 96. + map * 672. + clamp(q.y, .5, 95.5)) / 1344.)); }
void main() {
  float px = length(vec2(dFdx(vQ.x), dFdy(vQ.x))), f0 = vQ.x - uSpin.x, a0 = f0 + min(uSpin.y, 0.) - px * .5, a1 = f0 + max(uSpin.y, 0.) + px * .5, w = a1 - a0, r = vR;
  vec3 X = uSway[0].xyz, R = normalize(uSway[1].xyz * cos(vQ.x) + uSway[2].xyz * sin(vQ.x)), Th = cross(X, R), V = normalize(uEye.xyz - vP), N, alb; float metal, rough, ao = 1., al = uSpin.w, dark = 1.;
  float str = 1. + uBr2.w * (texture(uNoise, vec2((vQ.x - uBr2.z) * .15915494, vQ.w * .021 + vK * .3)).r - .5) * 2.6;   // ледь помітні смуги: видно напрям, навіть коли дуга дорівнює кроку камор
  if (vK > 1.5) {
    float b = 0., p = 0., ah = half_(r, uRing.y), ap = half_(r, uRing.z); int bits = int(uSpin.z + .5);
    for (int j = 0; j < 6; j++) if (((bits >> j) & 1) == 1) { float c = float(j) * 1.04719755; b += part(a0, a1, c, ah); p += part(a0, a1, c, ap); }
    if (b < .004) discard; p = min(p / b, 1.); b = min(b, 1.); al *= b; N = -X; alb = mix(uBr.rgb, uPr.rgb, p); metal = mix(uBr2.x, uPr.w, p); rough = uBr2.y; dark = 1. - .10 * smoothstep(.0, .5, 1. - b);
  } else {
    float lv = clamp(log2(max(w * 61.1155, 1.)), 0., 6.), l0 = floor(lv), k = lv - l0; vec2 q = vec2((a0 + a1) * .5 / 1.04719755, vQ.w); vec4 A = mix(lay(l0, q, 0.), lay(min(l0 + 1., 6.), q, 0.), k), B = mix(lay(l0, q, 1.), lay(min(l0 + 1., 6.), q, 1.), k);
    alb = A.rgb * A.rgb; ao = A.a; rough = B.r; metal = B.a; vec2 t = B.gb * 2. - 1.; float n0 = sqrt(max(1. - t.y * t.y, .05)); N = normalize((vK > .5 ? R * t.y - X * n0 : R * n0 + X * t.y) + Th * t.x);
    if (vK > .5) { float h = 0., ah = half_(r, uRing.w); int bits = int(uSpin.z + .5); if (ah > 0.) for (int j = 0; j < 6; j++) if (((bits >> j) & 1) == 0) h += part(a0, a1, float(j) * 1.04719755, ah); dark = 1. - .97 * min(h, 1.); }
  }
  vec3 c = lit(vP, N, N, V, alb * str, metal, clamp(rough, .1, 1.), ao) * dark; c += haze(-V, distance(uEye.xyz, vP)); o = vec4(fin(c), 1.) * al;
}`;

// ══ стіл ══ (осі столу: a — від глядача до вікна, b — праворуч; повернуті разом із кімнатою)
const TABLE_VS = BLOCKS + `
uniform vec4 uTabR; out vec3 vP; out vec2 vQ;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1); vQ = vec2(mix(uTab.y - 6., uTab.z + 60., q.x), mix(-uTab.w - 40., uTab.w + 40., q.y)); vP = vec3(vQ.x * uTabR.x - vQ.y * uTabR.y, uTab.x, vQ.x * uTabR.y + vQ.y * uTabR.x); gl_Position = uVP * vec4(vP, 1.); }`;
const TABLE_FS = BLOCKS + FRAG + `
in vec3 vP; in vec2 vQ; layout(location = 0) out vec4 o; uniform sampler2D uTabC, uTabN, uSoft; uniform vec4 uTabR, uTabT, uTabK, uRoom, uMoon, uMoonC, uWin, uFoot;   // uTabT: масштаб і зсув розгортки; uTabK: відтінок дерева, сила відбиття; uFoot: основа підставки (x, z, радіус); uRoom: півширина кімнати; uMoon: місяць в осях столу; uWin: вікно (ліво, право, низ, верх)
float capO(vec3 P, vec3 D, vec4 a, vec3 b, float rough) {   // наскільки капсула затуляє промінь (м'який конус)
  vec3 ab = b - a.xyz, ap = P - a.xyz; float dd = dot(D, ab), abab = dot(ab, ab), s = dot(D, ap), e = dot(ab, ap), k = abab - dd * dd, t = max((dd * e - s * abab) / max(k, 1e-3), 0.), u = sat((e + t * dd) / abab);
  t = max(dot(a.xyz + ab * u - P, D), 0.); float r = length(P + D * t - a.xyz - ab * u), w = .35 + t * rough * .9; return smoothstep(a.w - w, a.w + w, r);
}
float bars(float x, float n, float w, float s) { x *= n; float d = abs(x - floor(x + .5)) / n; return smoothstep(w - s, w + s, d); }
float moon(vec3 L) {   // квадрати місячного світла: промінь крізь раму вікна
  float t = (uRoom.y - vQ.x) / (uMoon.x - vQ.x); vec2 h = vec2(vQ.y, vP.y) + vec2(uMoon.z - vQ.y, uMoon.y - vP.y) * t, q = (h - uWin.xz) / (uWin.yw - uWin.xz), e = min(q, 1. - q) * (uWin.yw - uWin.xz);
  return smoothstep(-3., 5., min(e.x, e.y)) * mix(.25, 1., bars(q.x, 6., .006, .011)) * mix(.25, 1., bars(q.y, 4., .008, .017));
}
void main() {
  vec3 E0 = vP - uEye.xyz; float d = length(E0); vec3 V = -E0 / d;
  float coc = uScr.w / uU.w * .5 * uCoc * abs(1. / uF.w - 1. / d), bias = log2(1. + coc * .12);   // дальній бік столу — не у фокусі
  vec2 pe = vec2(min(uTab.z - vQ.x, vQ.x - uTab.y), uTab.w - abs(vQ.y)) / max(fwidth(vQ), 1e-4), ea = smoothstep(-.5, .5, pe / max(coc * 1.4, 1.2)); float al = ea.x * ea.y; if (al < .004) discard;
  bool tn = uTabR.z > .5; vec2 uv = (tn ? vec2(vQ.y, -vQ.x) : vQ) * uTabT.xy + uTabT.zw; vec3 alb = texture(uTabC, uv, bias).rgb * uTabK.rgb; vec4 nr = texture(uTabN, uv, bias); vec2 n2 = (nr.xy * 2. - 1.) * exp2(-bias * .7); if (tn) n2 = vec2(-n2.y, n2.x); n2 = vec2(n2.x * uTabR.x - n2.y * uTabR.y, n2.x * uTabR.y + n2.y * uTabR.x);
  vec3 N = normalize(vec3(n2.x, 1., n2.y)); float rough = clamp(nr.z + bias * .03, .12, 1.), gp = smoothstep(.003, .014, alb.g);   // gp: у щілинах між дошками нема чому блищати
 
  vec2 q = (vP.xz - uTile.xy) * uTile.zw; vec2 so = vec2(1); if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.) { vec2 e = min(q, 1. - q); so = mix(vec2(1), texture(uSoft, vec2(q.x * uRoom.w + uRoom.z, q.y)).rg, smoothstep(0., .06, min(e.x, e.y))); }
  vec3 L = uLamp.xyz - vP; float ld = length(L); vec3 Ln = L / ld; float fr = max(length(vP.xz - uFoot.xy) - uFoot.z, 0.), ca = 1. - .62 * exp(-fr * 1.7) - .18 * exp(-fr * .45);
  vec3 R = reflect(-V, N); R.y = abs(R.y); float nv = max(dot(N, V), .05), a = rough * rough, occ = capO(vP, R, uCap[0], uCap[1].xyz, rough) * capO(vP, R, uCap[2], uCap[3].xyz, rough) * capO(vP, R, uCap[4], uCap[5].xyz, rough);
  vec3 E = lampE(vP) * so.r, c = alb * E * sat(dot(N, Ln)) + alb * shE(vec3(0, 1, 0)) * (so.g * ca * uMix.y);
  c += E * ggx(N, V, normalize(toward(L, R, uLamp.w)), nv, a, uLamp.w / ld, vec3(.04)) * (PI * gp);
  if (uMoonC.w > .001) {
    vec3 M = normalize(vec3(uCool.xyz)); float ms = moon(M) * capO(vP, M, uCap[0], uCap[1].xyz, .07) * capO(vP, M, uCap[2], uCap[3].xyz, .07) * capO(vP, M, uCap[4], uCap[5].xyz, .07) * ca;
    c += uMoonC.rgb * (uCool.w * ms) * (alb * sat(dot(N, M)) + ggx(N, V, M, nv, max(a, .05), .05, vec3(.04)) * (PI * gp));
  }
  // відбиття кімнати: промінь доводимо до стін, щоб вікно «їхало» по лаку разом із камерою
  vec3 bmin = vec3(-uRoom.x), bmax = vec3(uRoom.x), t3 = max((bmax - vP) / R, (bmin - vP) / R); vec3 Rb = vP + R * min(min(t3.x, t3.y), t3.z);
  c += textureLod(uEnv, Rb, lod(rough)).rgb * envF(vec3(.04), rough, nv) * (occ * ca * gp * uMix.x * uTabK.w);
  if (uFl.w > .001) { vec3 F = uFl.xyz - vP; float f2 = dot(F, F), fd = sqrt(f2); vec3 fe = uFlC.rgb * (uFl.w * 1500. / max(f2, 60.)); c += fe * (alb * sat(dot(N, F) / fd) * ca + ggx(N, V, F / fd, nv, max(a, .06), 3. / fd, vec3(.04)) * PI) + uFlC.rgb * uFl.w * uFlC.w * alb * 1.6; }
  c += haze(-V, d); o = vec4(fin(c) * al, al);
}`;

// ══ фон: розмита кімната (панорама), під час спалаху — та сама кімната у світлі пострілу ══
const BACK_VS = BLOCKS + `
out vec3 vD; void main() { vec2 q = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1.; vD = uF.xyz + uR.xyz * (q.x * uR.w) + uU.xyz * (q.y * uU.w); gl_Position = vec4(q, 1., 1.); }`;
const BACK_FS = BLOCKS + FRAG + `
in vec3 vD; layout(location = 0) out vec4 o; uniform sampler2D uBack; uniform vec4 uArc, uArcB;   // межі панорами: азимут і висота; uArcB: розмиття, що вже є в картинці
vec3 pic(vec2 u, float h) { vec3 c = textureLod(uBack, vec2(u.x, (clamp(u.y, .006, .994) + h) * .5), 0.).rgb; return c * c * c; }
void main() {
  vec3 D = normalize(vD); vec2 a = vec2(atan(D.z, D.x), asin(D.y)), u = vec2((a.x - uArc.x) / uArc.y, (uArc.z - a.y) / uArc.w);
  float in_ = smoothstep(0., .04, min(min(u.x, 1. - u.x), min(u.y, 1. - u.y))), rad = sqrt(max(sq(.5 * uCoc / uF.w) - sq(uArcB.x), 0.)); vec2 k = rad / uArc.yw; vec3 c = vec3(0), f = vec3(0);
  for (int i = 0; i < 12; i++) { float r = sqrt((float(i) + .5) / 12.), t = float(i) * 2.39996; vec2 q = u + vec2(cos(t), sin(t)) * r * k; c += pic(q, 0.); if (uFl.w > .001) f += pic(q, 1.); }
  c = c * (4. / 12. * uMix.z * in_) + f * (4. / 12. * uFl.w * in_ * uFlC.w * 4.5);
  c += haze(D, 260.); o = vec4(fin(c), 1.);
}`;

// ══ вогні міста за вікном: кружальця боке; розмір — від відстані фокуса, тож на великому плані вони більші ══
const BOKEH_VS = BLOCKS + COMMON + `
uniform vec4 uCity; out vec2 vU; flat out vec3 vC; flat out vec3 vK;   // uCity: межі азимута, глибина вулиць нижче обрію, сила
void main() {
  float i = float(gl_InstanceID), a = hash(i + .37), b = hash(i + 11.3), c = hash(i + 23.9), e = hash(i + 41.7), rad = .5 * uCoc / uF.w; vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  float az = mix(uCity.x + rad * .5, uCity.y - rad * .5, fract(a + i * .618034)), el = i < 9. ? .30 * b * b + .01 : -uCity.z * pow(b, 1.7) + .012; vec3 D = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
  vec3 col = c < .50 ? vec3(1., .58, .25) : c < .74 ? vec3(1., .80, .54) : c < .92 ? vec3(.60, .78, 1.) : vec3(.62, .30, .13);
  float p = (.10 + .90 * e * e * e) * (1. + .10 * sin(uEye.w * (.6 + a) + i)), px = max(rad / uU.w * uScr.w * .5, .8); vec4 g = uVP * vec4(uEye.xyz + D * 300., 1.); g.xy += q * (px + 1.) / uScr.zw * 2. * g.w; g.z = g.w;
  vU = q * (px + 1.) / px; vK = vec3(px, g.xy / g.w); vC = col * (p * uCity.w * uMix.z / (1. + px * px * .0006)); gl_Position = g;
}`;
const BOKEH_FS = BLOCKS + `in vec2 vU; flat in vec3 vC; flat in vec3 vK; layout(location = 0) out vec4 o;
void main() { float r = length(vU), w = 1.2 / vK.x, r2 = length(vU + vK.yz * .22), a = smoothstep(1. + w, 1. - w, r) * smoothstep(1.10 + w, 1.10 - w * 2., r2); if (a <= 0.) discard; vec3 c = vC * (a * (.70 + .42 * smoothstep(.55, 1., r))); c = c / (1. + dot(c, vec3(.30))); o = vec4(c * uMix.w, 0.); }`;

// ══ дим, спалах, іскри: усі спрайти одним викликом (передмножена прозорість: a = 0 — додавання світла) ══
const FX_VS = BLOCKS + COMMON + LAMP + `
layout(location = 0) in vec4 aA; layout(location = 1) in vec4 aB_; layout(location = 2) in vec4 aC;   // центр + розмір; поворот, непрозорість, вид, кадр; для іскор — напрямок і довжина; інакше колір
out vec2 vU; out vec4 vC; flat out vec3 vK; out vec3 vP;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vec3 p = aA.xyz; float kind = aB_.z; vC = vec4(0); vU = q;
  if (kind > 2.5) {   // іскра: риска вздовж руху
    vec3 d = aC.xyz, v = p - uEye.xyz, s = normalize(cross(d, v)); p += d * (q.x * aC.w) + s * (q.y * aA.w); vC = vec4(1., .62, .26, 0.) * aB_.y;
  } else {
    float c = cos(aB_.x), s = sin(aB_.x); vec2 r = vec2(q.x * c - q.y * s, q.x * s + q.y * c) * aA.w; p += uR.xyz * r.x + uU.xyz * r.y;
    if (kind < .5) { vec3 l = lampE(aA.xyz) * .55 + uSH[0].rgb * (.3 * uMix.y) + vec3(.5, .74, 1.) * (.10 * uMix.x) + uFlC.rgb * (uFl.w * 160. / max(dot(uFl.xyz - aA.xyz, uFl.xyz - aA.xyz), 40.)); vC = vec4(l * aC.x, aB_.y); }
    else vC = vec4(aC.rgb, 0.) * aB_.y;
  }
  vK = vec3(kind, aB_.w, aA.w); vP = p; gl_Position = uVP * vec4(p, 1.);
}`;
const FX_FS = BLOCKS + FRAG + `
in vec2 vU; in vec4 vC; flat in vec3 vK; in vec3 vP; layout(location = 0) out vec4 o; uniform sampler2D uFx;   // клітинки 4×2: 0–3 дим, 4–6 спалах, 7 — м'яка пляма
float cell(float f, vec2 u) { u = clamp(u * .5 + .5, .012, .988); return texture(uFx, (vec2(mod(f, 4.), floor(f / 4.)) + u) * vec2(.25, .5)).r; }
void main() {
  if (vK.x < .5) {
    float f = vK.y, a = mix(cell(floor(f), vU), cell(mod(floor(f) + 1., 4.), vU), fract(f)); a *= a * vC.a;
    a *= sat((vP.y - uTab.x) / 3.); if (a < .002) discard; vec3 c = vC.rgb; o = vec4(fin(c) * a, a);
  } else if (vK.x > 2.5) { float a = exp(-vU.y * vU.y * 4.) * (1. - vU.x * vU.x); o = vec4(vC.rgb * (a * 1.6), 0.); }
  else { float a = cell(vK.y, vU); if (vK.x > 1.5) a *= smoothstep(0., 22., vP.y - uTab.x); vec3 c = vC.rgb * a; o = vec4(c / (1. + dot(c, vec3(.12))), 0.); }
}`;

// ══ пилинки у світлі лампи: без буферів, усе з номера вершини ══
const DUST_VS = BLOCKS + COMMON + LAMP + `
out vec3 vC; void main() {
  float i = float(gl_VertexID), t = uEye.w; vec3 s = vec3(hash(i + .13), hash(i + 7.7), hash(i + 19.1));
  vec3 p = fract(s + vec3(.006 * sin(i) , -.004 - .004 * s.x, .006 * cos(i * 1.7)) * t) * vec3(76., 46., 60.) + vec3(-20., uTab.x + 2., -30.); p += vec3(sin(t * .31 + i), sin(t * .23 + i * 2.), cos(t * .27 + i * 3.)) * .8;
  vec4 c = uVP * vec4(p, 1.); float z = c.w, blur = abs(1. - uF.w / z); gl_Position = c; float r = uScr.w * (.0024 + .008 * blur * step(8., z)); gl_PointSize = clamp(r * 2., 3., 26.);
  float tw = .55 + .45 * sin(t * (1.2 + s.y * 2.) + i * 5.); vC = lampE(p) * (tw * .16 / (1. + r * r * .16)) * smoothstep(6., 14., z);
}`;
const DUST_FS = BLOCKS + `in vec3 vC; layout(location = 0) out vec4 o; void main() { vec2 q = gl_PointCoord * 2. - 1.; float a = 1. - dot(q, q); if (a <= 0.) discard; o = vec4(vC * a * uMix.w, 0.); }`;

// ══ тінь: глибина з лампи → м'яка тінь і затінення на столі (мала карта в координатах столу) ══
const DEPTH_VS = BLOCKS + BONES + `layout(location = 0) in vec3 aP; layout(location = 3) in uint aB; uniform int uBase; void main() { gl_Position = uLVP * vec4(bonP(int(aB) + uBase + gl_InstanceID, aP), 1.); }`;
const DEPTH_FS = `void main() {}`;
const SOFT_VS = `out vec2 vU; void main() { vec2 q = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vU = q; gl_Position = vec4(q * 2. - 1., 0., 1.); }`;
const SOFT_FS = BLOCKS + COMMON + `
in vec2 vU; layout(location = 0) out vec4 o; uniform sampler2D uDep; uniform vec4 uShT, uNF;   // uNF: ближня, дальня межа карти, радіус лампи
float lin(float z) { return uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
void main() {
  vec3 P = vec3(uTile.x + vU.x / uTile.z, uTab.x, uTile.y + vU.y / uTile.w); vec4 q = uLVP * vec4(P, 1.); vec2 s = q.xy / q.w * .5 + .5; float d = q.w, k = .5 * uLVP[0].x / d;
  float rot = ign(gl_FragCoord.xy) * 6.283, bl = 0., bn = 0., R = uNF.z * .30 * length(vec3(uLVP[0].x, uLVP[1].x, uLVP[2].x)) / d * .5;
  #define TAP(r_, a_) vec2(cos(a_), sin(a_)) * (r_)
  for (int i = 0; i < 24; i++) { float f = (float(i) + .5) / 24.; vec2 u = s + TAP(sqrt(f) * R * 1.6, float(i) * 2.39996 + rot); float z = lin(texture(uDep, vec2(clamp(u.x, .002, .998) * uShT.y + uShT.x, u.y)).r); if (z < d - .5) { bl += z; bn += 1.; } }
  float vis = 1., ao = 1.;
  if (bn > 0.) { bl /= bn; float w = max(uNF.z * (d - bl) / bl, .25) * length(vec3(uLVP[0].x, uLVP[1].x, uLVP[2].x)) / d * .5, h = 0.;
    for (int i = 0; i < 48; i++) { float f = (float(i) + .5) / 48.; vec2 u = s + TAP(sqrt(f) * w, float(i) * 2.39996 + rot); float z = lin(texture(uDep, vec2(clamp(u.x, .002, .998) * uShT.y + uShT.x, u.y)).r); h += step(d - .5, z); }
    vis = h / 48.; }
  // розсіяне світло: зброя затуляє частину кімнати — широка м'яка пляма, що щільнішає там, де до столу близько
  float o1 = 0., W = 9. * length(vec3(uLVP[0].x, uLVP[1].x, uLVP[2].x)) / d * .5;
  for (int i = 0; i < 40; i++) { float f = (float(i) + .5) / 40., rr = f; vec2 u = s + TAP(rr * W, float(i) * 2.39996 + rot); float z = lin(texture(uDep, vec2(clamp(u.x, .002, .998) * uShT.y + uShT.x, u.y)).r), h = max(d - z, 0.), g = rr * 9.; o1 += h > .3 ? h * h / (h * h + g * g + 2.) * exp(-h * .10) : 0.; }
  ao = 1. - sat(o1 / 40. * 1.25); o = vec4(vis, ao, 0., 1.);
}`;

export const SRC = {
  gun: [GUN_VS, GUN_FS], solid: [SOLID_VS, SOLID_FS], spin: [SPIN_VS, SPIN_FS], table: [TABLE_VS, TABLE_FS], back: [BACK_VS, BACK_FS], bokeh: [BOKEH_VS, BOKEH_FS], fx: [FX_VS, FX_FS], dust: [DUST_VS, DUST_FS], depth: [DEPTH_VS, DEPTH_FS], soft: [SOFT_VS, SOFT_FS],
};
