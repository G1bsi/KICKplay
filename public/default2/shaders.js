/* default2/shaders.js — уся картинка барабана. Одиниці: ширина таблички 1.25, вісь барабана — y, глядач на +z.
   Прохід 1 (у проміжну картинку зі згладжуванням): ніша, барабан, таблички, штирі. Прохід 2 (на екран): змаз уздовж справжнього шляху
   по циліндру, відбиток у підлозі, тональна крива. Далі поверх, уже без змазу: балка, указівник, знята табличка переможця. */
const COMMON = `
layout(std140) uniform Lane {
  vec4 cam;    // фокус px, центр x px, горизонт y px (знизу), висота ока
  vec4 view;   // ширина px, висота px, відстань ока, z переднього краю підлоги
  vec4 dim;    // висота таблички, верх верхнього кільця, низ нижнього, підлога
  vec4 rad;    // радіус табличок, радіус кілець, кут кроку, низ балки
  vec4 rot;    // кут барабана, змаз (радіани), час, світло на барабані 0..1
  vec4 disc;   // аватарка: y, радіус; нік: y, висота
  vec4 acc;    // колір платформи (лінійний), 1
  vec4 win;    // знята табличка: y, z, масштаб тіні, 0..1 наскільки знята
  vec4 tng;    // зсув кінчика язичка, z балки, рядок карти світла, довжина язичка
};
const float NEAR = 1., FAR = 40., W = 1.25;
uniform sampler2D uLight, uGrit, uWood;
vec4 proj(vec3 p) { float d = view.z - p.z; return vec4((2. * cam.y / view.x - 1.) * d + 2. * cam.x / view.x * p.x, (2. * cam.z / view.y - 1.) * d + 2. * cam.x / view.y * (p.y - cam.w), ((FAR + NEAR) * d - 2. * FAR * NEAR) / (FAR - NEAR), d); }
float sat(float x) { return clamp(x, 0., 1.); }
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
`;
const LIGHT = `
/* розсіяне світло — з карти, яку порахував Cycles (blender/default2_light.py): воно стоїть, а барабан під ним крутиться */
vec3 lm(float u, float row, float a, float b) { return texture(uLight, vec2(clamp(u, .002, .998), (clamp(row, a + .5, b - .5) + tng.z * 256.) / 512.)).rgb; }
vec3 lFace(vec3 p) { return lm(atan(p.x, p.z) / 3.14159265 + .5, (p.y - dim.z) / (dim.y - dim.z) * 64., 0., 64.); }
vec3 lTop(vec3 p) { return lm(atan(p.x, p.z) / 6.2831853 + .5, 64. + length(p.xz) / rad.y * 64., 64., 128.); }
vec3 lFloor(vec3 p) { return lm(p.x / 18. + .5, 128. + (p.z + 5.6) / (view.w + 5.6) * 64., 128., 192.); }
vec3 lWall(vec3 p) { return lm(p.x / 18. + .5, 192. + (p.y - dim.w) / (rad.w + .3 - dim.w) * 32., 192., 224.); }
vec3 lEdge(vec3 p) { return lm(p.x / 18. + .5, 240. + (p.y - dim.w) / 1.2 * 16., 224., 240.); }
vec3 lBeam(vec3 p) { return lm(p.x / 18. + .5, 240. + (p.y - rad.w) / 1.2 * 16., 240., 256.); }
/* що відбивається в металі й емалі: темна студія з м'якими світними панелями; чим шорсткіша поверхня, тим розмитіші краї */
float panel(vec2 q, vec2 c, vec2 h, float w) { vec2 a = smoothstep(-w, w, h - abs(q - c)); return a.x * a.y; }
vec3 env(vec3 r, float rough) {
  float az = atan(r.x, r.z), el = asin(clamp(r.y, -1., 1.)), w = .05 + rough * 1.15; vec2 q = vec2(az, el);
  vec3 c = mix(vec3(.018, .019, .022), vec3(.05, .052, .058), smoothstep(-.4, 1.2, el));
  c += vec3(1., .95, .88) * 2.6 * panel(q, vec2(0., .86), vec2(.95, .2), w);              // довга лампа над барабаном
  c += vec3(.86, .93, 1.) * 1.7 * panel(q, vec2(-1.12, .22), vec2(.2, .62), w);           // вузькі панелі з боків: табличка, повертаючись, ловить їх
  c += vec3(1., .96, .9) * 1.35 * panel(q, vec2(1.18, .2), vec2(.17, .6), w);
  return c;
}
vec3 fres(vec3 f0, float nv, float rough) { float k = pow(1. - nv, 5.); return f0 + (max(vec3(1. - rough), f0) - f0) * k; }
vec3 tone(vec3 c) { c *= 1.22; c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14); return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }
vec4 enc(vec3 c) { return vec4(sqrt(clamp(c * .25, 0., 1.)), 1.); }
vec3 dec(vec3 c) { return c * c * 4.; }
`;
const OUT = `out vec4 o; uniform float uOut; void put(vec3 c) { o = uOut > .5 ? vec4(tone(c) + (hash(gl_FragCoord.xy) - .5) / 255., 1.) : enc(c); }\n`;

export const PLATE_VS = COMMON + `
in vec4 aP; in vec3 aN; uniform vec4 uAt; uniform vec3 uPose;   // uAt: кут, y, z (радіус), масштаб; uPose: нахил x, поворот y, —
out vec3 vP, vN; out vec2 vL; out float vZ;
void main() {
  vec3 p = vec3(aP.x, aP.w * dim.x * .5 + aP.y, aP.z); vL = p.xy; vZ = p.z; vec3 n = aN;
  p *= uAt.w; float a = uPose.x; p.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.yz; n.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * n.yz;
  a = uAt.x + uPose.y; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a)); p.xz = R * p.xz; n.xz = R * n.xz;
  p += vec3(sin(uAt.x) * uAt.z, uAt.y, cos(uAt.x) * uAt.z); vP = p; vN = n; gl_Position = proj(p);
}`;
export const PLATE_FS = COMMON + LIGHT + OUT + `
in vec3 vP, vN; in vec2 vL; in float vZ; uniform sampler2D uNick, uAva; uniform vec4 uSee;   // uSee: аватарка 0..1, підсвітка, чіткість (зсув рівня), номер
vec4 nick(vec2 uv) { vec2 dx = dFdx(uv), dy = dFdy(uv); float b = uSee.z;                       // чотири проби на піксель: літери без драбинок і без мила
  return .25 * (texture(uNick, uv + dx * .125 + dy * .375, b) + texture(uNick, uv - dx * .125 - dy * .375, b) + texture(uNick, uv + dx * .375 - dy * .125, b) + texture(uNick, uv - dx * .375 + dy * .125, b)); }
float hex(vec2 p, float r) { p = abs(p); return max(p.x * .866 + p.y * .5, p.y) - r; }
void main() {
  vec3 n = normalize(vN), v = normalize(vec3(0., cam.w, view.z) - vP); float H = dim.x, px = fwidth(vL.x) * .75;
  vec2 h = vec2(W, H) * .5; vec4 g = texture(uGrit, vL * .42 + vec2(uSee.w * .37, uSee.w * .61)), g2 = texture(uGrit, vL * 1.7 + vec2(uSee.w * .13, .2));
  float edge = min(h.x - abs(vL.x), h.y - abs(vL.y)), front = step(-.002, vZ);
  vec3 alb = vec3(.030, .0315, .035) * (.92 + .16 * g.b), f0 = vec3(.04); float rough = .33 + .20 * g.g, ao = 1.;
  // дрібна нерівність емалі
  vec3 T = normalize(cross(vec3(0., 1., 0.), n) + 1e-5), B = cross(n, T); vec2 bump = (g2.rg - .5) * .035;
  // потерті краї: з-під емалі світиться алюміній
  float chip = texture(uGrit, vL * .9 + uSee.w * .29).a, wear = max(smoothstep(.0085, .0045, edge + (g2.a - .5) * .006) * .8, smoothstep(.62, .80, chip) * smoothstep(.030, .010, edge + (g2.a - .5) * .03));
  // гніздо аватарки: канавка й кант
  vec2 q = vL - vec2(0., disc.x); float d = length(q), r = disc.y, s = d - r; vec2 dir = q / max(d, 1e-4);
  float groove = smoothstep(.024, .012, abs(s - .016)), rim = smoothstep(px, -px, abs(s - .034) - .006);
  bump += dir * (smoothstep(.030, .020, s) - smoothstep(.012, .002, s)) * 0. - dir * groove * sign(s - .016) * .9 * smoothstep(0., .008, abs(s - .016));
  ao *= 1. - .75 * groove;
  // переможець: канавку довкола аватарки заливає емаль кольору платформи — коло замикається, поки табличка підпливає
  float inl = uSee.y * smoothstep(.0125 + px, .0125 - px, abs(s - .015)) * smoothstep(-.02, .02, win.w * 1.04 - .5 - atan(q.x, q.y) / 6.2831853); alb = mix(alb, acc.rgb * .70, inl); ao = mix(ao, 1., inl);
  // чотири гвинти по кутах
  vec2 c = abs(vL) - (h - .085); vec2 sc = c * sign(vL); float sd = length(c), scr = smoothstep(px, -px, sd - .030); float a = uSee.w * 1.7 + sign(vL.x) * 1.1 + sign(vL.y) * 2.3; vec2 rp = mat2(cos(a), sin(a), -sin(a), cos(a)) * sc;
  float hx = smoothstep(px, -px, hex(rp, .0135)); ao *= mix(1., .55, smoothstep(.046, .030, sd) * (1. - scr)); bump += normalize(sc + 1e-5) * smoothstep(.018, .030, sd) * scr * .55;
  float metal = max(wear, scr); alb = mix(alb, vec3(.0), metal); f0 = mix(f0, vec3(.50, .50, .51) * (.75 + .5 * g.b), metal); rough = mix(rough, .36 + .2 * g.g, metal); ao *= mix(1., .10, hx * scr);
  n = normalize(n + (T * bump.x + B * bump.y) * front);
  // аватарка й нік — фарба по емалі
  float in1 = smoothstep(px, -px, s) * front; vec2 au = q / r * .5; vec3 av = mix(vec3(.22), texture(uAva, vec2(.5 + au.x, .5 - au.y)).rgb, uSee.x); alb = mix(alb, pow(av, vec3(2.2)) * .92, in1); rough = mix(rough, .33 + .1 * g.g, in1); ao = mix(ao, 1., in1 * .6); ao *= 1. - .62 * in1 * smoothstep(r * .30, 0., -s + (q.y / r) * r * .0 + max(0., -q.y) * .9) * smoothstep(-.3, .9, dir.y);
  vec2 nu = vec2(vL.x / (W - .11) + .5, .5 - (vL.y - disc.z) / disc.w); vec2 inb = step(abs(nu - .5), vec2(.5)); vec4 ink = nick(nu) * inb.x * inb.y * front * uSee.x; if (ink.a > .001) { vec3 ic = pow(ink.rgb / ink.a, vec3(2.2)); float k = ink.a * (.965 + .035 * g.r); alb = mix(alb, ic * .90, k); f0 = mix(f0, vec3(.04), k); }
  // світло
  float nv = sat(dot(n, v)) + 1e-3; vec3 E = lFace(mix(vP, vec3(vP.x * .6, (vP.y - win.x) * .7, rad.x), uSee.y)) * (1. + .9 * clamp(n.y, -.6, .8)) * (1. + .25 * uSee.y) * mix(1., .10, (1. - front) * (1. - uSee.y));
  float up = win.w > 0. && uSee.y < .5 ? 1. : 0.;
  float gap = smoothstep(.0, .11, h.y - vL.y) * smoothstep(0., .05, h.y + vL.y) ; ao *= mix(1., gap * .75 + .25, 1. - uSee.y * win.w);
  vec3 R = reflect(-v, n), F = fres(f0, nv, rough); vec3 spec = (env(R, rough) * F * (1. - .45 * rough) + E * f0 * .30 * metal) * mix(ao, 1., .25) * mix(1., .12, (1. - front) * (1. - uSee.y));
  float lv = mix(rot.w, 1., uSee.y);
  vec3 col = (alb * E * ao + spec) * lv;
  put(col);
}`;

export const BODY_VS = COMMON + `
in vec4 aP; in vec3 aN; in vec2 aU; uniform vec4 uKind;     // x: 0 — кільця й кришка, 1 — штирі, 2 — нерухоме (ніша, балка), 3 — язичок
out vec3 vP, vN; out vec2 vL; out vec3 vQ;
void main() {
  vec3 p = vec3(aP.x, aP.w * dim.x * .5 + aP.y, aP.z), n = aN; float k = uKind.x; vQ = p; vL = aU;
  if (k == 1.) { float a = (float(gl_InstanceID) + .5) * rad.z - rot.x; p += vec3(sin(a) * rad.x, dim.y, cos(a) * rad.x); vQ = vec3(aP.xyz); }
  else if (k == 2.) { if (aP.w > 4.) p.y = rad.w + aP.y; else if (aP.w < -4.) p.y = dim.w + aP.y; if (aU.y > 8.) { p.z += aU.y > 80. ? view.w : tng.y; vL.y = aU.y > 80. ? aU.y - 100. : aU.y - 10.; } }
  else if (k == 3.) { float L = tng.w, t = -aP.y, b = tng.x * 1.34, a = b / L; p = vec3(aP.x - b * t * t * (1.5 - .5 * t), -t * L + .5 * a * a * t * t * L, aP.z); vQ.y = -t * L; n.xy = mat2(cos(a * t), -sin(a * t), sin(a * t), cos(a * t)) * n.xy; p.y += rad.w - .10; p.z += rad.x; }
  vP = p; vN = n; gl_Position = proj(p);
}`;
export const BODY_FS = COMMON + LIGHT + OUT + `
in vec3 vP, vN, vQ; in vec2 vL; uniform vec4 uKind;
float disc2(float id) { return 1. - (vP.y - rad.w) - (tng.z < .5 ? .35 : 1. - win.z); }      // друга сцена: балка нижнього барабана — та сама дошка, що полиця верхнього
// точений метал: риски йдуть уздовж t, тому відблиск розтягується впоперек них
vec3 turned(vec3 n, vec3 t, vec3 v, float rough, vec3 f0, float spread) { vec3 b = normalize(cross(n, t)), c = vec3(0.); float nv = sat(dot(n, v)) + 1e-3; for (int i = -2; i <= 2; i++) { vec3 m = normalize(n + b * float(i) * spread); c += env(reflect(-v, m), rough); } return c * .2 * fres(f0, nv, rough); }
void main() {
  vec3 n = normalize(vN), v = normalize(vec3(0., cam.w, view.z) - vP), col; float k = uKind.x, lv = rot.w;
  if (k == 0.) {
    float th = atan(vP.x, vP.z) + rot.x, r = length(vP.xz), ao = vL.x, ring = vL.y; bool flat_ = n.y > .5; vec3 t = normalize(vec3(vP.z, 0., -vP.x)); vec4 g = texture(uGrit, flat_ ? vec2(th * 1.1, r * .9) : vec2(th * 2., vP.y * .8));
    vec3 L = flat_ ? lTop(vP) : lFace(vP); float cham = step(.2, abs(n.y)) * step(abs(n.y), .9), lathe_ = flat_ ? sin(r * 190.) * .5 + .5 : sin(vP.y * 420.) * .5 + .5;
    vec3 f0 = mix(vec3(.17, .17, .18), vec3(.19, .19, .20), ring) * (.8 + .4 * g.b), alb = vec3(.02); float rough = .34 + .16 * g.g; f0 = mix(f0, vec3(.62, .61, .60), cham * ring); if (flat_ && ring < .5) f0 = vec3(.40, .39, .38) * (.75 + .5 * g.b);
    if (flat_ && ring < .5) {      // кришка: точена алюмінієва чаша — радіальні ребра, болти
      float s1 = abs(fract(th / rad.z) - .5) * rad.z * r, rib = smoothstep(.030, .016, abs(s1 - .0)); vec2 bp = vec2(s1, r - 4.05); float bolt = length(bp), px = fwidth(r) + .002; ao *= 1. - .6 * smoothstep(.095, .06, bolt) * step(.055, bolt); f0 *= 1. - .55 * smoothstep(1.9, 1.95, r) * smoothstep(3.75, 3.7, r) * smoothstep(.0, .03, s1 - .06); }
    if (!flat_ && ring > .5) {     // поділки, як на оправі об'єктива: довга — проти кожного штиря
      float q = (th / rad.z + .5) * 10., id = floor(q + .5), dx = abs(q - id) * rad.z * r * .1, m = mod(id, 10.), len = m < .5 ? .105 : abs(m - 5.) < .5 ? .070 : .042, yy = dim.y - .032 - vP.y, px = fwidth(vP.y) * .8, w = m < .5 ? .0085 : .0055, tick = smoothstep(w + px, w - px, dx) * smoothstep(len + px, len - px, yy) * smoothstep(-px, px, yy) * step(0., vP.y);
      alb = mix(alb, vec3(.78, .76, .72), tick); f0 *= 1. - .8 * tick; ao *= 1. - .55 * step(vP.y, 0.) * smoothstep(.012, .006, abs(vP.y - dim.z - .11)); }
    col = (turned(n, t, v, rough, f0, .04 + .10 * lathe_) + L * (alb + f0 * (flat_ ? .34 : .16))) * ao;
  } else if (k == 1.) { vec3 f0 = vec3(.66, .65, .64); vec3 L = lTop(vP); col = (env(reflect(-v, n), .18) * fres(f0, sat(dot(n, v)) + 1e-3, .18) * .9 + L * f0 * .22 * sat(.55 + n.z * .5 + n.y * .4)) * mix(.3, 1., sat(vQ.y / .09)); }
  else if (k == 2.) {
    float id = vL.y, ao = vL.x; vec3 L = id < .5 ? lFloor(vP) : id < 1.5 ? lEdge(vP) : id < 2.5 ? lWall(vP) : id < 3.5 ? lBeam(vP) : lFace(vec3(vP.x, dim.y - .02, rad.y)) * vec3(.8); vec3 alb, f0 = vec3(.04); float rough;
    if (id < 1.5 || id > 2.5 && id < 3.5) {      // полиця й балка: горіх; волокно йде вздовж, торець продовжує верх
      float down = id < .5 ? (view.w - vP.z) : id < 1.5 ? -(dim.w - vP.y) : disc2(id); vec2 uv = vec2(vP.x * .25 + (id > 2.5 && tng.z < .5 ? .43 : .0), down); vec4 w = texture(uWood, uv); alb = pow(w.rgb, vec3(2.2)) * (id > 2.5 ? .62 : .92); alb *= mix(1., .82, w.a); rough = .26 + .55 * w.a; n = normalize(n + (vec3(texture(uWood, uv + vec2(0., .004)).g) - w.g) * vec3(0., 1., 0.) * .5);
    } else if (id < 2.5) { vec4 g = texture(uGrit, vP.xy * .16), g2 = texture(uGrit, vP.xy * .7); alb = vec3(.30, .285, .26) * (.90 + .20 * g.b) * (.95 + .1 * g2.b); rough = .8; n = normalize(n + vec3(g2.rg - .5, 0.) * .25); }
    else { vec4 g = texture(uGrit, vP.xy * .9); alb = vec3(.022); f0 = vec3(.20) * (.8 + .4 * g.b); rough = .36 + .14 * g.g; vec2 q = vP.xy - vec2(0., rad.w - .075); float d = length(q), px = fwidth(vP.x), s = smoothstep(px, -px, d - .036) * step(rad.x, vP.z), sl = smoothstep(px, -px, abs(q.x * .5 + q.y * .866) - .006) * s; f0 = mix(f0, vec3(.55), s) * (1. - .9 * sl); ao *= 1. - .6 * smoothstep(.055, .036, d) * (1. - s) * step(rad.x, vP.z); }
    float nv = sat(dot(n, v)) + 1e-3; col = (alb * L + env(reflect(-v, n), rough) * fres(f0, nv, rough) * (id > 1.5 && id < 2.5 ? .0 : .55) + L * f0 * .25 * step(.1, f0.x)) * ao; lv = mix(lv, 1., .12);
  } else { float tip = smoothstep(-tng.w * .60, -tng.w * .615, vQ.y); vec4 g = texture(uGrit, vQ.xy * 1.3); vec3 f0 = mix(vec3(.60, .59, .58), vec3(.05), tip); float rough = mix(.26, .34, tip) + .12 * g.g; vec3 L = lFace(vec3(vP.x, dim.y - .02, rad.y));
    col = env(reflect(-v, n), rough) * fres(f0, sat(dot(n, v)) + 1e-3, rough) + L * (f0 * .2 * (1. - tip) + acc.rgb * .72 * tip) * (.6 + .4 * n.z); lv = mix(1., rot.w, .6); }
  put(col * lv);
}`;

export const POST_VS = `void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.), 0., 1.); }`;
export const POST_FS = COMMON + LIGHT + `
out vec4 o; uniform sampler2D uScene; uniform vec4 uRect, uShade; uniform float uDark;     // uRect: зсув смуги у великій картинці (px), її повний розмір; uShade, uDark — тінь від знятої таблички: центр, півширина, піввисота
vec3 at(vec2 px) { return dec(texture(uScene, (clamp(px, vec2(.5), view.xy - .5) + uRect.xy) / uRect.zw).rgb); }
vec2 grain(vec2 p) { uvec2 q = uvec2(p) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13; return vec2(n & 65535u, n >> 16) / 65535.; }       // шум без візерунка: рівний сітчастий видно на дошці
vec2 toPx(vec3 p) { float d = view.z - p.z; return vec2(cam.y + cam.x * p.x / d, cam.z + cam.x * (p.y - cam.w) / d); }
float cyl(vec2 d, float r) { float a = dot(d, d), b = view.z * d.y, c = view.z * view.z - r * r, D = b * b - a * c; return D < 0. ? -1. : (-b - sqrt(D)) / a; }   // d = (x, z) променя з ока
void main() {
  vec2 p = gl_FragCoord.xy - uRect.xy; vec3 rd = vec3((p.x - cam.y) / cam.x, (p.y - cam.z) / cam.x, -1.); vec3 c; float jit = hash(gl_FragCoord.xy + fract(rot.z * 7.) * 61.);
  float t = cyl(rd.xz, rad.x), y = cam.w + rd.y * t, tf = rd.y < 0. ? (dim.w - cam.w) / rd.y : 1e9; float R = rad.x; vec3 h = vec3(0.); bool on = false;
  if (t > 0. && y > dim.z && y < dim.y + .17) { h = vec3(rd.x * t, y, view.z - t); on = true; }
  else if (rd.y < 0.) { float tt = (dim.y - cam.w) / rd.y; vec3 q = vec3(rd.x * tt, dim.y, view.z - tt); if (tt > 0. && length(q.xz) < rad.y) { h = q; on = true; } }
  float bl = rot.y;
  float smear = bl * length(h.xz) * cam.x / (view.z - h.z);
  if (on && smear > .6) {                      // змаз: середнє вздовж дуги, якою точка пройшла за час витримки
    int N = clamp(int(smear * .42) + 5, 6, 22); float da = bl / float(N), a0 = (jit - float(N) * .5) * da; mat2 M0 = mat2(cos(a0), -sin(a0), sin(a0), cos(a0)), M = mat2(cos(da), -sin(da), sin(da), cos(da)); vec2 q = M0 * h.xz; c = vec3(0.); float w = 0.;
    for (int i = 0; i < N; i++) { float vis = step(rad.x * rad.x / view.z - .05, q.y); if (h.y > dim.y - .001 && h.y < dim.y + .001) vis = 1.; c += at(toPx(vec3(q.x, h.y, q.y))) * vis; w += vis; q = M * q; }
    c = w > 0. ? c / w : at(p);
  } else if (!on && tf < 1e8 && view.z - tf < view.w && view.z - tf > -rad.x) {      // підлога: матовий відбиток барабана
    c = at(p); vec3 f = vec3(rd.x * tf, dim.w, view.z - tf); vec3 r2 = vec3(rd.x, -rd.y, -1.); float tc = cyl(rd.xz, rad.y), yy = dim.w - rd.y * (tc - tf), lim = rad.y / sqrt(max(1e-3, view.z * view.z - rad.y * rad.y)), side = smoothstep(1., .86, abs(rd.x) / lim);
    if (tc > tf) { float rise = yy - dim.w, far = tc - tf; vec3 s = vec3(0.); float w = 0.; vec2 j2 = grain(gl_FragCoord.xy); for (int i = 0; i < 12; i++) { float u = (float(i) + j2.x) / 12. - .5, k = fract(float(i) * .618 + j2.y) - .5, th = atan(rd.x * tc, view.z - tc) + k * .16 * far + u * bl, y2 = yy + u * .75 * far; if (y2 > dim.z && y2 < dim.y) { s += at(toPx(vec3(sin(th) * rad.y, y2, cos(th) * rad.y))); } w += 1.; }
      float nv = abs(rd.y) / length(rd); c += s / w * (.05 + .95 * pow(1. - nv, 4.)) * .70 * side * exp(-far * .55); }
  } else c = at(p);
  if (uDark > 0.) { vec2 q = abs(p - uShade.xy) - uShade.zw; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.); c *= 1. - uDark * (1. - smoothstep(-.12, .55, d / uShade.w)); }
  vec2 s = p / view.xy - .5; c *= 1. - .35 * smoothstep(.34, .60, abs(s.x));
  o = vec4(tone(c) + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`;
