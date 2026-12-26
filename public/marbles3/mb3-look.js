/* ══════════════════════════════════════════════════════════════
   Шарики 3 — вигляд: матеріали траси із запеченим світлом, скляні й лаковані кульки,
   небо-панорама й хмари, рухомі деталі. Фізики тут немає.
   Світло траси порахував Blender (maps/<карта>.light.webp): м'які тіні, відбите світло, затінені кути.
   Наживо рахуємо лише тінь кульок і рухомих деталей — тому й красивіше, і легше.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z), lin = h => new THREE.Color(h).convertSRGBToLinear();
  const TOP = 2.4;   // межа картинки світла (tools/mb3_light.py)

  // спільне для всіх шейдерів: небо, туман, лінії зі згладжуванням
  const COMMON = `
    uniform sampler2D uSky, uNoise; uniform vec3 uSunD, uSunC, uFogC, uFogL; uniform vec3 uFog; uniform vec3 uCam; uniform float uSkyK, uT; uniform vec4 uHole; uniform vec3 uMistA, uMistB;
    #define TAU 6.2831853
    vec3 sky(vec3 d, float lod) { vec2 q = vec2(atan(d.z, d.x) / TAU + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.14159265); vec3 c = textureLod(uSky, q, lod).rgb; return pow(c, vec3(2.35, 2.12, 1.98)) * uSkyK; }
    float ln(float d, float w) { float f = max(fwidth(d), 1e-4); return clamp((w * 0.5 - abs(d)) / f + 0.5, 0.0, 1.0) * min(1.0, w / f); }          // лінія завширшки w
    float st(float e, float x) { float f = max(fwidth(x), 1e-4); return clamp((x - e) / f + 0.5, 0.0, 1.0); }                                         // межа
    float rep(float x, float p) { return abs(fract(x / p + 0.5) - 0.5) * p; }                                                                       // відстань до найближчої лінії сітки з кроком p
    float gridln(float x, float p, float w) { float f = max(fwidth(x), 1e-4), d = rep(x, p); return clamp((w * 0.5 - d) / f + 0.5, 0.0, 1.0) * min(1.0, w / f); }
    float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec3 fogged(vec3 c, vec3 p) { float d = distance(p, uCam); float f = 1.0 - exp(-d * uFog.x) ; float low = clamp((uFog.y - p.y) * uFog.z, 0.0, 1.0); vec3 v = normalize(p - uCam); vec3 fc = mix(uFogC, uFogL, pow(max(dot(v, uSunD), 0.0), 6.0)); return mix(c, fc, max(f, low * low)); }
    // усе, що довкола траси: небо, а нижче обрію — туман (рівний колір і повільні клуби). Ним же закінчуються опори, тож стику не видно
    vec3 bg(vec3 d) { float t = smoothstep(0.13, -0.03, d.y); vec3 c = t < 0.999 ? sky(vec3(d.x, max(d.y, 0.006), d.z), 0.0) : vec3(0.0); if (t <= 0.0) return c;
      vec3 m = mix(uMistA, uMistB, smoothstep(0.02, -0.8, d.y)); float k = smoothstep(-0.05, -0.4, d.y);
      if (k > 0.0) { vec2 p = uCam.xz + d.xz * (46.0 / max(-d.y, 0.05)); float n = texture2D(uNoise, p * 0.0041 + vec2(uT * 0.0016, 0.0)).r * 0.65 + texture2D(uNoise, p.yx * 0.0093 - vec2(0.0, uT * 0.0023)).g * 0.35; m = mix(m, uMistA, k * smoothstep(0.42, 0.72, n) * 0.55); }
      m += uFogL * pow(max(dot(d, uSunD), 0.0), 5.0) * 0.12; return mix(c, m, t); }
    // «вікно» до лідера: перешкода між ним і камерою розчиняється навколо нього (uHole: де він, наскільки відкрито)
    void hole(vec3 p, float m) { if (uHole.w < 0.01) return; vec3 a = uHole.xyz - uCam; float L = length(a); a /= L; vec3 q = p - uCam; float s = dot(q, a); if (s > L - m) return;
      float k = length(q - a * s) / (max(s, 0.6) / L) / (uHole.w * 2.5); if (smoothstep(0.62, 1.0, k) < fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) * 0.98 + 0.01) discard; }`;

  // жива тінь — лише від того, що ближче 2,7 м над поверхнею: кульки з верхнього витка не кидають плям крізь дно на нижній
  const LIVE = `float liveShadow() {
      #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
        if (!receiveShadow) return 1.0; DirectionalLightShadow d = directionalLightShadows[0]; vec4 c = vDirectionalShadowCoord[0]; float a = getShadow(directionalShadowMap[0], d.shadowMapSize, d.shadowIntensity, d.shadowBias, d.shadowRadius, c);
        if (a < 0.999) { c.z -= 0.021 * c.w; a = 1.0 - (1.0 - a) * smoothstep(0.75, 1.0, getShadow(directionalShadowMap[0], d.shadowMapSize, d.shadowIntensity, d.shadowBias, d.shadowRadius, c)); } return a;
      #else
        return 1.0;
      #endif
    }`;

  const TRACK_VS = `
    attribute vec4 trk; attribute vec2 uvl; varying vec3 vP, vN; varying vec4 vT; varying vec2 vL;
    #include <common>
    #include <shadowmap_pars_vertex>
    void main() {
      #include <beginnormal_vertex>
      #include <defaultnormal_vertex>
      vec4 worldPosition = modelMatrix * vec4(position, 1.0); vP = worldPosition.xyz; vN = mat3(modelMatrix) * normal; vT = trk; vL = uvl;
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
      #include <shadowmap_vertex>
    }`;
  // surf() кожного матеріалу задає: колір, блиск (0…1), різкість відбиття (рівень картинки неба), власне світіння
  const TRACK_FS = surf => `
    varying vec3 vP, vN; varying vec4 vT; varying vec2 vL; uniform sampler2D uLight; uniform vec3 uShade;
    #include <common>
    #include <packing>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    ${LIVE}
    ${COMMON}
    struct S { vec3 c; float f0; float lod; vec3 e; float al; vec3 n; float mn; };
    ${surf}
    void main() {
      S s; s.f0 = 0.04; s.lod = 4.0; s.e = vec3(0.0); s.al = 1.0; s.mn = 0.06; s.n = normalize(vN); if (!gl_FrontFacing) s.n = -s.n; surf(s);
      vec3 L = texture2D(uLight, vL).rgb; L = max(L * L * ${TOP.toFixed(2)}, vec3(0.85, 0.95, 1.1) * s.mn);
      float sun = smoothstep(0.55, 1.25, dot(L, vec3(0.333)));
      #ifdef RECV
        L *= mix(uShade, vec3(1.0), liveShadow());
      #endif
      vec3 V = normalize(uCam - vP); float nv = max(dot(s.n, V), 0.0), F = s.f0 + (1.0 - s.f0) * pow(1.0 - nv, 5.0) * (1.0 - s.lod * 0.11);
      vec3 R = reflect(-V, s.n), H = normalize(V + uSunD); float gl = exp2(9.5 - s.lod * 1.15);
      vec3 o = s.c * L * (1.0 - F) + (sky(R, s.lod) * F) * min(1.0, 0.25 + dot(L, vec3(0.4))) + uSunC * pow(max(dot(s.n, H), 0.0), gl) * (gl + 2.0) * 0.012 * F * 6.0 * sun + s.e;
      hole(vP, 1.25); o = fogged(o, vP);
      #ifdef FADE
        gl_FragColor = vec4(o, s.al);
      #else
        if (s.al < 0.999) o = mix(bg(-V), o, s.al); gl_FragColor = vec4(o, 1.0);
      #endif
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;

  // ── поверхні: «Спиральные башни» — місто над хмарами: світлий камінь, кобальтова кераміка, тонка латунь ──
  const STONE = `vec3 stone(vec2 p, vec3 a, vec3 b) { float n = texture2D(uNoise, p * 0.11).r * 0.6 + texture2D(uNoise, p * 0.47 + 0.3).g * 0.4; return mix(a, b, smoothstep(0.25, 0.8, n)); }`;
  const SURF = {
    towers: {
      in: STONE + `void surf(inout S s) { float d = vT.z - abs(vT.y), a = vT.y;
        // дно: плити вперев'язку, у кожної свій відтінок
        float row = floor(a / 1.5 + 0.5), sx = vT.x + mod(row, 2.0) * 1.3; vec2 id = vec2(floor(sx / 2.6), row);
        vec3 fl = stone(vec2(vT.x, a) + h1(id) * 9.0, vec3(0.33, 0.275, 0.205), vec3(0.52, 0.45, 0.355)) * (0.86 + 0.22 * h1(id + 3.0));
        float j = max(gridln(sx, 2.6, 0.045), gridln(a + 0.75, 1.5, 0.045)); fl *= 1.0 - 0.42 * j;
        // стінка: кобальтова плитка з тонким світлим швом, угорі латунна нитка
        vec2 ti = vec2(floor(vT.x / 0.65), floor(d / 0.5)); float jt = max(gridln(vT.x, 0.65, 0.035), gridln(d, 0.5, 0.035));
        vec3 wl = mix(vec3(0.012, 0.045, 0.2), vec3(0.02, 0.085, 0.33), h1(ti)); wl = mix(wl, vec3(0.16, 0.2, 0.3), jt * 0.8);
        float w = 1.0 - st(uWall, d), g = max(ln(d - uWall - 0.1, 0.07), ln(d - 0.16, 0.07));
        s.c = mix(mix(fl, wl, w), vec3(0.55, 0.38, 0.15), g); s.f0 = mix(mix(0.035, 0.07, w), 0.45, g); s.lod = mix(mix(4.6, 2.2, w), 2.8, g) + jt * w; }`,
      lip: `void surf(inout S s) { s.c = vec3(0.6, 0.58, 0.54); s.f0 = 0.05; s.lod = 3.0; }`,
      out: `void surf(inout S s) { float a = abs(vT.y); s.c = mix(vec3(0.012, 0.04, 0.17), vec3(0.02, 0.06, 0.24), step(0.5, fract(vT.x / 8.0))); float g = ln(vT.z - a - 0.35, 0.09); s.c = mix(s.c, vec3(0.55, 0.38, 0.15), g); s.f0 = mix(0.06, 0.4, g); s.lod = 2.0; }`,
      rib: `void surf(inout S s) { s.c = vec3(0.5, 0.35, 0.14); s.f0 = 0.4; s.lod = 3.0; }`,
      nose: `void surf(inout S s) { s.c = vec3(0.016, 0.065, 0.27); s.f0 = 0.07; s.lod = 2.2; }`,
      metal: `void surf(inout S s) { s.c = vec3(0.3, 0.2, 0.075); s.f0 = 0.55; s.lod = 2.6; }`,
      gate: `uniform float uGate; void surf(inout S s) { s.c = vec3(0.02, 0.07, 0.27); s.f0 = 0.06; s.lod = 2.5; s.al = uGate; }`,
      stone: STONE + `void surf(inout S s) { float y = vP.y, r = floor(y / 0.9), hx = vT.w > 9.5 ? dot(vP.xz, vec2(-s.n.z, s.n.x)) : vT.x, x = hx + mod(r, 2.0) * 0.8; vec2 id = vec2(floor(x / 1.6), r); float j = max(gridln(y, 0.9, 0.05), gridln(x, 1.6, 0.05));
        s.c = stone(vec2(hx, y) + h1(id) * 5.0, vec3(0.34, 0.29, 0.23), vec3(0.53, 0.47, 0.39)) * (0.86 + 0.2 * h1(id)) * (1.0 - 0.4 * j); s.lod = 5.0; s.al = 1.0 - smoothstep(30.0, 58.0, vT.z); }`,
      bowl: STONE + `void surf(inout S s) { float d = vT.z - vT.y, an = vT.x / 22.0, n = 48.0; vec2 id = vec2(floor(an / TAU * n), floor(vT.y / 2.2)); float j = max(gridln(an * n / TAU, 1.0, 0.02), gridln(vT.y, 2.2, 0.05));
        s.c = stone(vec2(vP.x, vP.z) + h1(id) * 7.0, vec3(0.33, 0.275, 0.205), vec3(0.52, 0.45, 0.355)) * (0.86 + 0.22 * h1(id)) * (1.0 - 0.4 * j); float b = 1.0 - st(1.6, abs(d - 4.4)); s.c = mix(s.c, vec3(0.018, 0.07, 0.28), b * (1.0 - j)); s.f0 = 0.04 + 0.03 * b; s.lod = 4.4 - 1.8 * b; }`,
      dome: `void surf(inout S s) { float an = vT.x / 3.4, k = gridln(an / TAU * 12.0, 1.0, 0.07); s.c = mix(vec3(0.012, 0.05, 0.24), vec3(0.45, 0.31, 0.12), k); s.f0 = mix(0.07, 0.45, k); s.lod = 2.0; }`,
      finish: STONE + `void surf(inout S s) { vec2 p = vT.xy, id = floor(p / 1.6); float q = mod(id.x + id.y, 2.0), j = max(gridln(p.x, 1.6, 0.04), gridln(p.y, 1.6, 0.04)); s.c = mix(stone(p, vec3(0.5, 0.46, 0.4), vec3(0.68, 0.64, 0.57)), vec3(0.018, 0.07, 0.28), q) * (1.0 - 0.4 * j); s.f0 = 0.05; s.lod = 3.2; }`,
      wall: `void surf(inout S s) { s.c = vec3(0.018, 0.07, 0.28); s.f0 = 0.07; s.lod = 2.2; }`,
      glow: `void surf(inout S s) { s.c = vec3(0.0); s.e = vec3(2.5, 1.35, 0.42); s.f0 = 0.0; }`,
    },
    // «Неоновый каскад» — нічне місто: чорний лак, тонка світна нитка в кромці; колір нитки міняється від старту до фінішу
    neon: (() => {
      const LED = `vec3 led(float s) { float t = clamp(s / 410.0, 0.0, 1.0); return t < 0.5 ? mix(vec3(0.02, 0.5, 1.0), vec3(0.3, 0.12, 1.0), t * 2.0) : mix(vec3(0.3, 0.12, 1.0), vec3(1.0, 0.05, 0.42), t * 2.0 - 1.0); }
        vec3 plate(vec2 p) { float n = texture2D(uNoise, p * 0.09).r; return mix(vec3(0.075, 0.085, 0.13), vec3(0.13, 0.145, 0.205), n); }`;
      return {
        in: LED + `void surf(inout S s) { float d = vT.z - abs(vT.y), a = vT.y; vec2 id = vec2(floor(vT.x / 4.0), floor(a / 2.0 + 0.5));
          s.c = plate(vec2(vT.x, a)) * (0.8 + 0.45 * h1(id)); float j = max(gridln(vT.x, 4.0, 0.04), gridln(a + 1.0, 2.0, 0.035)); s.c *= 1.0 - 0.6 * j; s.f0 = 0.05; s.lod = 1.1 + 2.0 * j + 1.6 * texture2D(uNoise, vec2(vT.x, a) * 0.05).g;
          float w = uWall; float g = ln(d - w, 0.05), tk = gridln(vT.x, 2.0, 0.09) * (1.0 - st(0.34, abs(d - w - 0.42))); s.e = led(vT.x) * (g * 1.0 + tk * 0.45); }`,
        lip: LED + `void surf(inout S s) { s.c = vec3(0.03, 0.035, 0.05); s.f0 = 0.08; s.lod = 1.8; float on = vT.w > 0.5 ? 1.0 - st(0.15, abs(vT.y - 0.5)) : 0.0; if (vT.z > 1.5) on = 0.0; vec3 c = led(vT.x); s.e = c * 1.25 * on; }`,
        out: LED + `void surf(inout S s) { float a = abs(vT.y); s.c = plate(vT.xy) * (0.75 + 0.5 * step(0.5, fract(vT.x / 8.0))); s.f0 = 0.07; s.lod = 1.6; s.e = led(vT.x) * ln(vT.z - a - 0.5, 0.07) * 0.8; }`,
        rib: `void surf(inout S s) { s.c = vec3(0.05, 0.055, 0.075); s.f0 = 0.35; s.lod = 2.4; }`,
        rail: `void surf(inout S s) { s.c = vec3(0.02, 0.05, 0.08); s.e = vec3(0.05, 0.42, 0.8); s.f0 = 0.06; s.lod = 2.0; }`,
        nose: `void surf(inout S s) { s.c = vec3(0.03, 0.035, 0.05); s.f0 = 0.08; s.lod = 1.8; }`,
        metal: `void surf(inout S s) { s.c = vec3(0.09, 0.1, 0.13); s.f0 = 0.5; s.lod = 2.0; }`,
        gate: `uniform float uGate; void surf(inout S s) { s.c = vec3(0.03, 0.036, 0.055); s.f0 = 0.07; s.lod = 1.6; s.al = uGate; float g = max(gridln(vT.x, 2.0, 0.04), gridln(vT.y, 2.0, 0.04)); s.e = vec3(0.02, 0.5, 1.0) * g * 0.35; }`,
        stone: `void surf(inout S s) { s.c = vec3(0.04, 0.045, 0.062) * (0.8 + 0.4 * h1(floor(vec2(vP.y / 3.0, vT.w)))) * (1.0 - 0.6 * gridln(vP.y, 3.0, 0.08)); s.f0 = 0.08; s.lod = 2.4; s.al = 1.0 - smoothstep(26.0, 56.0, vT.z); }`,
        tower: `void surf(inout S s) { vec2 p = vec2(vT.x / 1.05, vP.y / 1.15), id = floor(p), f = fract(p); float w = step(0.12, f.x) * step(f.x, 0.88) * step(0.2, f.y) * step(f.y, 0.78), on = step(0.62, h1(id)), side = step(abs(s.n.y), 0.5); vec2 fw = fwidth(p); float sm = clamp(1.4 - max(fw.x, fw.y) * 2.0, 0.0, 1.0); w = mix(0.44, w, sm); on = mix(0.38, on, sm);
          s.c = mix(vec3(0.03, 0.034, 0.05), vec3(0.01, 0.012, 0.02), w); s.f0 = mix(0.06, 0.14, w); s.lod = mix(2.6, 0.8, w); s.e = mix(vec3(1.0, 0.62, 0.28), vec3(0.5, 0.75, 1.0), step(0.7, h1(id + 9.0))) * w * on * side * (0.3 + 0.75 * h1(id + 4.0)); s.al = smoothstep(-36.0, -6.0, vP.y); }`,
        bowl: LED + `void surf(inout S s) { float a = vT.x / TAU / 17.0 * 32.0; s.c = plate(vP.xz) * (0.8 + 0.4 * h1(vec2(floor(a), floor(vT.y / 2.4)))); float j = max(gridln(a, 1.0, 0.02), gridln(vT.y, 2.4, 0.05)); s.c *= 1.0 - 0.6 * j; s.f0 = 0.05; s.lod = 1.4 + 2.0 * j; s.e = led(0.0) * (ln(vT.y - 6.0, 0.07) + ln(vT.y - 11.0, 0.07)) * 1.2; }`,
        finish: LED + `void surf(inout S s) { float r = length(vP.xz - vec2(0.0, 223.061)), an = atan(vP.z - 223.061, vP.x), ring = floor(r / 1.6), n = max(6.0, floor(TAU * (ring + 0.5) / 1.0)), q = mod(floor((an / TAU + 0.5) * n) + ring, 2.0); float j = gridln(r, 1.6, 0.05), fw = fwidth(r);
          vec2 g = vP.xz - vec2(0.0, 223.061); float ch = mod(floor(g.x / 1.5) + floor(g.y / 1.5), 2.0), k = 1.0 - st(7.2, r); s.c = mix(plate(g), mix(vec3(0.03, 0.036, 0.055), vec3(0.55, 0.57, 0.62), ch), k); s.f0 = 0.055; s.lod = 1.5; s.e = vec3(1.0, 0.05, 0.42) * (ln(r - 7.35, 0.1) * 1.8 + ln(vT.y - 11.2, 0.07) * 1.2); }`,
        glow: LED + `void surf(inout S s) { s.c = vec3(0.0); s.f0 = 0.0; s.e = led(vP.y > 16.0 ? 150.0 : vP.y > 3.0 ? 260.0 : 360.0) * 2.2; }`,
      };
    })(),
    // «Зима» — санна траса в горах: бірюзовий лід, сніг на кромках, жолоб із соснових колод
    winter1: (() => {
      const N = `float nz(vec2 p) { return texture2D(uNoise, p).r; } float nz2(vec2 p) { return texture2D(uNoise, p).g; }
        vec3 snow(vec2 p) { return mix(vec3(0.66, 0.72, 0.8), vec3(0.84, 0.86, 0.88), smoothstep(0.3, 0.7, nz(p * 0.23) * 0.6 + nz2(p * 0.9) * 0.4)); }
        // лід: глибина з двох шарів, білі тріщини, подряпини від кульок
        vec3 ice(vec2 p, out float fr) { float a = nz(p * 0.045), b = nz2(p * 0.11 + 0.37), fw = max(length(fwidth(p)), 1e-3); vec3 c = mix(vec3(0.004, 0.105, 0.135), vec3(0.02, 0.3, 0.33), smoothstep(0.25, 0.75, a * 0.65 + b * 0.35));
          float k1 = abs(nz(p * 0.05 + 0.13) - 0.5), k2 = abs(nz2(p * 0.083 + 0.61) - 0.5), cr = max(1.0 - smoothstep(0.0, 0.006 + fw * 0.05, k1), 0.7 * (1.0 - smoothstep(0.0, 0.004 + fw * 0.04, k2))) * smoothstep(0.35, 0.62, b); fr = smoothstep(0.62, 0.8, nz(p * 0.17 + 0.5)); return mix(mix(c, vec3(0.45, 0.68, 0.72), cr * 0.55), vec3(0.5, 0.68, 0.72), fr * 0.28); }`;
      return {
        in: N + `float tri(float x, float p) { return abs(fract(x / p) - 0.5) * p; }
          void surf(inout S s) { float d = vT.z - abs(vT.y), a = vT.y, x = vT.x; vec2 p = vec2(x, a); float fr; vec3 c = ice(p, fr); float sc = gridln(a + 0.35 * sin(x * 0.21) + 0.2 * nz(p * 0.02), 0.62, 0.016) * 0.09; c += sc; s.f0 = 0.055; s.lod = 1.3 + fr * 2.2;
            if (vT.w > 11.5) { c = snow(p) * 0.97; s.lod = 5.0; s.f0 = 0.03; }
            else if (vT.w > 10.5) { // в'язаний візерунок: ромби, зубці, крапки
              float v = mod(x, 6.4), w = 0.0; vec2 st2 = vec2(a / 0.2, x / 0.2);
              float r1 = tri(a, 2.4) + abs(v - 1.3); w = max(w, max(1.0 - st(0.13, abs(r1 - 1.0)), 1.0 - st(0.28, r1)));
              w = max(w, 1.0 - st(0.1, abs(v - 3.1 - (tri(a, 1.2) - 0.3)))); w = max(w, 1.0 - st(0.1, abs(v - 3.6 - (tri(a, 1.2) - 0.3))));
              w = max(w, 1.0 - st(0.16, length(vec2(tri(a, 0.8), v - 4.4)))); float tr = 5.95 - v; w = max(w, step(4.75, v) * step(v, 5.95) * (1.0 - st(0.0, tri(a, 1.6) - 0.62 * (v - 4.75) / 1.2))); w = max(w, ln(v - 6.2, 0.08));
              float far = clamp(1.3 - length(fwidth(st2)) * 1.2, 0.0, 1.0), kn = abs(fract(st2.y + abs(fract(st2.x) - 0.5) * 0.9) - 0.5) * 2.0; c = mix(vec3(0.012, 0.085, 0.14), vec3(0.7, 0.72, 0.72), w) * mix(0.86, 0.68 + 0.36 * kn, far); s.lod = 5.0; s.f0 = 0.03; }
            else { float b = d + (nz(p * 0.21) - 0.5) * 0.7 + (nz2(p * 0.6) - 0.5) * 0.3, k = 1.0 - smoothstep(0.32, 0.46 + fwidth(d), b); c = mix(c, snow(p), k); s.lod = mix(s.lod, 5.0, k); }
            s.c = c; }`,
        lip: N + `void surf(inout S s) { s.c = snow(vP.xz) * 1.02; s.f0 = 0.03; s.lod = 5.0; }`,
        out: N + `void surf(inout S s) { float a = vT.y, r = floor(a / 0.42), g = nz(vec2(vT.x * 0.035 + r * 0.31, a * 0.9)); float cut = floor(vT.x / 6.0 + h1(vec2(r, 1.0))); s.c = mix(vec3(0.085, 0.043, 0.022), vec3(0.24, 0.135, 0.068), g * 0.75 + 0.25 * h1(vec2(r, cut))); s.c *= 1.0 - 0.7 * gridln(a, 0.42, 0.05); s.f0 = 0.035; s.lod = 4.6; }`,
        rib: N + `void surf(inout S s) { s.c = mix(vec3(0.06, 0.03, 0.016), vec3(0.15, 0.08, 0.04), nz(vP.xy * 0.4)); s.lod = 4.6; }`,
        nose: N + `void surf(inout S s) { float fr; s.c = ice(vec2(vT.x, vP.y), fr); s.f0 = 0.055; s.lod = 1.5; }`,
        metal: `void surf(inout S s) { s.c = vec3(0.12, 0.065, 0.034); s.f0 = 0.05; s.lod = 4.0; }`,
        wood: N + `void surf(inout S s) { float g = nz(vec2(vP.y * 0.05, (vP.x + vP.z) * 0.7)); s.c = mix(vec3(0.07, 0.036, 0.019), vec3(0.19, 0.105, 0.053), g); if (s.n.y > 0.6) s.c = snow(vP.xz); s.lod = 4.6; s.al = 1.0 - smoothstep(22.0, 46.0, vT.z); }`,
        gate: `uniform float uGate; void surf(inout S s) { s.c = vec3(0.13, 0.072, 0.037) * (1.0 - 0.6 * gridln(vT.x, 0.8, 0.05)); s.lod = 4.4; s.al = uGate; }`,
        bowl: N + `void surf(inout S s) { float fr; s.c = ice(vec2(vT.x, vT.y), fr); s.f0 = 0.055; s.lod = 1.4 + fr * 2.0; float d = vT.z - vT.y + (nz(vP.xz * 0.2) - 0.5) * 1.2, k = 1.0 - smoothstep(0.5, 0.75, d); s.c = mix(s.c, snow(vP.xz), k); s.lod = mix(s.lod, 5.0, k); }`,
        finish: N + `void surf(inout S s) { float fr; vec2 g = vT.w > 10.0 ? vT.xy + 40.0 : vT.xy; vec3 c = ice(g, fr); if (vT.w < 10.0) { float q = mod(floor(vT.x / 1.375 + 40.0) + floor(vT.y / 1.375 + 40.0), 2.0); c = mix(c, vec3(0.6, 0.66, 0.68), q * 0.85); } s.c = c; s.f0 = 0.055; s.lod = 1.4 + fr * 2.0; }`,
        wall: `void surf(inout S s) { s.c = vec3(0.01, 0.16, 0.2); s.f0 = 0.055; s.lod = 1.6; }`,
        glow: `void surf(inout S s) { s.c = vec3(0.7, 0.42, 0.06); s.e = vec3(1.1, 0.62, 0.08); s.f0 = 0.0; }`,
        snow: N + `void surf(inout S s) { s.c = snow(vP.xz + vP.y); s.f0 = 0.03; s.lod = 5.0; }`,
        rock: N + `void surf(inout S s) { float n = nz(vP.xz * 0.05 + vP.y * 0.03) * 0.6 + nz2(vP.xy * 0.13) * 0.4; s.c = mix(vec3(0.045, 0.055, 0.07), vec3(0.17, 0.19, 0.22), n); s.c = mix(s.c, vec3(0.72, 0.77, 0.83), smoothstep(-0.25, 0.1, s.n.y + (n - 0.5) * 0.8)); s.lod = 4.8; }`,
        crystal: N + `void surf(inout S s) { float n = nz(vP.xy * 0.09 + vP.z * 0.05); s.c = mix(vec3(0.02, 0.24, 0.3), vec3(0.16, 0.55, 0.6), n); s.f0 = 0.08; s.lod = 0.8; s.c = mix(s.c, vec3(0.78, 0.82, 0.86), smoothstep(0.75, 0.95, s.n.y)); }`,
        pin: N + `void surf(inout S s) { s.c = s.n.y > 0.72 ? vec3(0.8, 0.82, 0.84) : vec3(0.72, 0.73, 0.73); s.f0 = 0.05; s.lod = 2.4; }`,
        tree: N + `void surf(inout S s) { float k = smoothstep(0.52, 0.62, nz(vP.xz * 0.55 + vP.y * 0.21) * 0.8 + nz2(vP.xz * 1.7 + vP.y) * 0.25 + s.n.y * 0.22 - 0.1); s.c = mix(mix(vec3(0.012, 0.06, 0.035), vec3(0.03, 0.12, 0.06), nz2(vP.xy * 0.8)), snow(vP.xz), k); s.lod = 5.0; s.mn = 0.55; }`,
        // сніжинка на шайбі: вісь — середина, vT.x — кут, vT.y — відстань від краю
        flake: `void surf(inout S s) { float r = 1.86 - vT.y, a = mod(vT.x, TAU / 6.0) - TAU / 12.0; vec2 q = r * vec2(cos(a), abs(sin(a))); float w = 1.0 - st(0.09, q.y); w *= 1.0 - st(1.6, q.x); for (int i = 0; i < 2; i++) { float c = i < 1 ? 0.62 : 1.08, l = i < 1 ? 0.42 : 0.34; vec2 e = q - vec2(c, 0.0); float t = clamp(dot(e, vec2(0.6, 0.8)), 0.0, l); w = max(w, 1.0 - st(0.075, length(e - vec2(0.6, 0.8) * t))); } s.c = mix(vec3(0.02, 0.27, 0.33), vec3(0.82, 0.85, 0.88), w); s.f0 = 0.06; s.lod = mix(1.0, 5.0, w); }`,
      };
    })(),
  };

  // «Порт» — вечірня гавань: темне рифлене дно, помаранчева клепана сталь, біла труба кромки
  SURF.port = (() => {
    const N = `vec3 paint(vec2 p, vec3 c) { float n = texture2D(uNoise, p * 0.07).r, m = texture2D(uNoise, p * 0.33 + 0.2).g; return c * (0.8 + 0.4 * n) * (1.0 - 0.22 * smoothstep(0.62, 0.8, m)); }
      const vec3 ORG = vec3(0.6, 0.115, 0.012), WHT = vec3(0.66, 0.62, 0.54), COAL = vec3(0.085, 0.092, 0.104);`;
    return {
      in: N + `void surf(inout S s) { float d = vT.z - abs(vT.y), a = vT.y, x = vT.x, fw = fwidth(x); vec2 id = vec2(floor(x / 3.0), floor(a / 2.0 + 0.5));
        // дно: сталеві листи з рифленням, біла смуга по краях; перед кожним гребенем — «зебра»
        vec2 r = vec2(x + a, x - a) / 0.34, g = abs(fract(r) - 0.5); float near = clamp(1.2 - fw * 5.0, 0.0, 1.0), dm = step(0.33, max(g.x, g.y)) * step(min(g.x, g.y), 0.12) * step(0.5, fract((floor(r.x) + floor(r.y)) * 0.5));
        vec3 fl = paint(vec2(x, a), COAL) * (0.85 + 0.35 * h1(id)) * (1.0 + 0.5 * dm * near); float j = max(gridln(x, 3.0, 0.045), gridln(a + 1.0, 2.0, 0.035)); fl *= 1.0 - 0.55 * j;
        float edge = ln(d - uWall - 0.42, 0.1); fl = mix(fl, WHT * 0.85, edge);
        if (x > 182.0 && x < 278.0) { float u = mod(x - 182.5, 16.0) - 6.75; fl = mix(fl, WHT, (1.0 - st(0.62, abs(u))) * step(0.5, fract(a / 1.3 + 0.25)) * 0.9); }
        // борт: помаранчеві листи, шви й заклепки
        vec2 q = vec2(mod(x, 3.0) - 1.5, d); float w = 1.0 - st(uWall, d), jw = gridln(x, 3.0, 0.05), rv = 1.0 - st(0.055, length(vec2(abs(abs(q.x) - 1.32), mod(d, 0.42) - 0.21)));
        vec3 wl = paint(vec2(x, d), ORG) * (0.88 + 0.22 * h1(vec2(floor(x / 3.0), 7.0))) * (1.0 - 0.55 * jw) * (1.0 + 0.35 * rv * near);
        s.c = mix(fl, wl, w); s.f0 = mix(0.045, 0.06, w); s.lod = mix(3.6, 2.4, w) + jw; }`,
      lip: N + `void surf(inout S s) { s.c = paint(vP.xz, WHT) * 0.95; s.f0 = 0.05; s.lod = 2.4; }`,
      out: N + `void surf(inout S s) { float a = abs(vT.y); s.c = paint(vT.xy, ORG) * (0.72 + 0.2 * h1(vec2(floor(vT.x / 6.0), 2.0))) * (1.0 - 0.5 * gridln(vT.x, 6.0, 0.05)); s.c = mix(s.c, COAL, 1.0 - st(1.2, a)); s.f0 = 0.055; s.lod = 2.8; }`,
      rib: N + `void surf(inout S s) { s.c = COAL * 1.1; s.f0 = 0.07; s.lod = 3.0; }`,
      nose: N + `void surf(inout S s) { s.c = paint(vP.xz, ORG); s.f0 = 0.055; s.lod = 2.4; }`,
      metal: N + `void surf(inout S s) { s.c = COAL * 1.6; s.f0 = 0.12; s.lod = 2.8; }`,
      wood: N + `void surf(inout S s) { s.c = paint(vec2(vP.y, vP.x + vP.z), ORG) * 0.7 * (1.0 - 0.5 * gridln(vP.y, 5.0, 0.08)); s.f0 = 0.05; s.lod = 3.2; s.al = 1.0 - smoothstep(18.0, 42.0, vT.z); }`,
      gate: N + `uniform float uGate; void surf(inout S s) { s.c = paint(vT.xy, COAL) * (1.0 - 0.5 * max(gridln(vT.x, 2.0, 0.05), gridln(vT.y, 2.0, 0.05))); s.lod = 3.4; s.al = uGate; }`,
      bowl: N + `void surf(inout S s) { float a = vT.x / TAU / 22.0 * 40.0; s.c = paint(vP.xz, ORG) * (0.85 + 0.25 * h1(vec2(floor(a), floor(vT.y / 3.0)))) * (1.0 - 0.5 * max(gridln(a, 1.0, 0.02), gridln(vT.y, 3.0, 0.05))); s.c = mix(s.c, WHT, max(ln(vT.y - 9.0, 0.16), ln(vT.y - 18.0, 0.16)) * 0.9); s.f0 = 0.055; s.lod = 2.6; }`,
      finish: N + `void surf(inout S s) { vec2 p = vT.xy, id = floor(p / 1.6); float q = mod(id.x + id.y, 2.0); s.c = paint(p, mix(WHT, COAL * 0.8, q)); s.f0 = 0.045; s.lod = 3.0; }`,
      wall: N + `void surf(inout S s) { s.c = paint(vP.xz + vP.y, ORG); s.f0 = 0.055; s.lod = 2.4; }`,
      buoy: N + `void surf(inout S s) { float y = vT.y; s.c = paint(vP.xz, y > 0.62 && y < 1.06 ? WHT : vec3(0.5, 0.03, 0.018)); s.f0 = 0.055; s.lod = 2.0; }`,
      tower: N + `void surf(inout S s) { float y = vP.y - 106.0, k = step(0.5, fract(y / 13.0)); s.c = paint(vec2(vT.x, y), mix(WHT, vec3(0.42, 0.03, 0.02), k)); s.f0 = 0.045; s.lod = 3.4; s.al = 1.0 - smoothstep(24.0, 54.0, vT.z); }`,
      glow: `void surf(inout S s) { s.c = vec3(0.5, 0.3, 0.12); s.e = vec3(2.1, 1.25, 0.5); s.f0 = 0.0; }`,
    };
  })();
  SURF.neon.glip = SURF.neon.lip;
  // «Зима» — санна траса в синю годину: темний лід, снігові вали, тепле світло ліхтарів і вікон
  SURF.winter = (() => {
    const N = `float nz(vec2 p) { return texture2D(uNoise, p).r; } float nz2(vec2 p) { return texture2D(uNoise, p).g; }
      vec3 snow(vec2 p) { float n = nz(p * 0.21) * 0.6 + nz2(p * 0.83) * 0.4; return mix(vec3(0.60, 0.68, 0.80), vec3(0.86, 0.89, 0.93), smoothstep(0.28, 0.72, n)); }
      vec3 ice(vec2 p) { float n = nz(p * 0.05) * 0.6 + nz2(p * 0.12) * 0.4; vec3 c = mix(vec3(0.018, 0.062, 0.12), vec3(0.05, 0.155, 0.25), smoothstep(0.25, 0.75, n)); float fw = max(length(fwidth(p)), 1e-3), k = abs(nz2(p * 0.07 + 0.3) - 0.5); return mix(c, vec3(0.36, 0.52, 0.64), (1.0 - smoothstep(0.0, 0.005 + fw * 0.045, k)) * smoothstep(0.4, 0.65, nz(p * 0.09)) * 0.45); }
      vec3 plank(vec2 p, float w) { float r = floor(p.y / w), g = nz(vec2(p.x * 0.05 + r * 0.37, p.y * 1.1)); return mix(vec3(0.055, 0.026, 0.014), vec3(0.17, 0.085, 0.042), g * 0.7 + 0.3 * h1(vec2(r, 3.0))) * (1.0 - 0.7 * gridln(p.y, w, 0.05)); }`;
    return {
      in: N + `void surf(inout S s) { float d = vT.z - abs(vT.y), a = vT.y, x = vT.x; vec2 p = vec2(x, a); vec3 c = ice(p); s.f0 = 0.055; s.lod = 1.7 + 1.5 * nz(p * 0.13);
          float lk = smoothstep(uLake.x - 20.0, uLake.x - 9.0, x) * (1.0 - smoothstep(uLake.y + 9.0, uLake.y + 16.0, x)) * step(vT.w, 11.0); if (lk > 0.0) { vec3 c0 = c; // озеро: чорний лід і кола для керлінгу
            c *= 0.8; for (int i = 0; i < 2; i++) { vec2 q = vec2(x - (i < 1 ? uLake.x : uLake.y), a); float r = length(q); c = mix(c, vec3(0.34, 0.035, 0.03), (1.0 - st(4.6, r)) * st(3.2, r) * 0.8); c = mix(c, vec3(0.62, 0.7, 0.78), max((1.0 - st(1.5, r)) * 0.8, ln(r - 6.4, 0.12))); } c = mix(c, vec3(0.6, 0.7, 0.8), smoothstep(0.62, 0.78, nz(p * 0.06 + 0.2)) * 0.35); c = mix(c0, c, lk); }
          else if (vT.w > 12.5) { c = mix(snow(p) * 0.92, ice(p), smoothstep(0.52, 0.62, nz(p * 0.06)) * 0.7); s.lod = 4.6; s.f0 = 0.035; }                     // яр: снігова каша
          else if (vT.w > 11.5) { c = plank(vec2(a, x), 0.42) * 1.35; s.lod = 3.8; s.f0 = 0.04; float n = nz(p * 0.3); c = mix(c, snow(p), smoothstep(0.6, 0.72, n) * 0.7); }   // міст: дошки
          else c += gridln(a + 0.3 * sin(x * 0.19), 0.7, 0.018) * 0.05;
          float b = d + (nz(p * 0.2) - 0.5) * 0.9 + (nz2(p * 0.55) - 0.5) * 0.35, k = 1.0 - smoothstep(0.55, 0.8 + fwidth(d), b); k = mix(k, 1.0 - smoothstep(1.2, 1.8, b), lk); c = mix(c, snow(p), k); s.lod = mix(s.lod, 5.0, k); s.c = c; }`,
      lip: N + `void surf(inout S s) { s.c = snow(vP.xz); s.f0 = 0.03; s.lod = 5.0; }`,
      out: N + `void surf(inout S s) { float a = vT.z - abs(vT.y); s.c = plank(vT.xy, 0.46); s.c = mix(s.c, snow(vT.xy), 1.0 - smoothstep(0.5, 0.8, a + (nz(vT.xy * 0.2) - 0.5) * 1.6)); s.f0 = 0.035; s.lod = 4.4; }`,
      rib: N + `void surf(inout S s) { s.c = mix(vec3(0.04, 0.019, 0.011), vec3(0.1, 0.05, 0.026), nz(vP.xy * 0.4)); s.lod = 4.4; }`,
      nose: `void surf(inout S s) { s.c = vec3(0.1, 0.05, 0.026); s.lod = 4.4; }`,
      metal: `void surf(inout S s) { s.c = vec3(0.03, 0.032, 0.04); s.f0 = 0.09; s.lod = 3.0; }`,
      wood: N + `void surf(inout S s) { float g = nz(vec2(vP.y * 0.05, (vP.x + vP.z) * 0.7)); s.c = mix(vec3(0.045, 0.021, 0.012), vec3(0.13, 0.066, 0.034), g); if (s.n.y > 0.6) s.c = snow(vP.xz); s.lod = 4.6; s.al = 1.0 - smoothstep(18.0, 40.0, vT.z); }`,
      house: N + `void surf(inout S s) { float hx = dot(vP.xz, vec2(-s.n.z, s.n.x)); s.c = plank(vec2(hx, vP.y), 0.34) * 1.5; s.lod = 4.6; }`,
      win: `void surf(inout S s) { vec2 q = vec2(vT.x, vT.y); float f = max(ln(q.x, 0.09), ln(q.y, 0.09)); s.c = vec3(0.03, 0.015, 0.008); s.e = vec3(1.3, 0.37, 0.04) * (0.75 + 0.35 * smoothstep(0.9, -0.6, q.y)) * (1.0 - f); s.f0 = 0.02; }`,
      gate: N + `uniform float uGate; void surf(inout S s) { s.c = plank(vT.xy, 0.8); s.lod = 4.4; s.al = uGate; }`,
      bowl: N + `void surf(inout S s) { s.c = ice(vec2(vT.x, vT.y)); s.f0 = 0.055; s.lod = 1.8; float d = vT.z - vT.y + (nz(vP.xz * 0.2) - 0.5) * 1.6, k = 1.0 - smoothstep(0.9, 1.3, d); s.c = mix(s.c, snow(vP.xz), k); s.lod = mix(s.lod, 5.0, k); }`,
      finish: N + `void surf(inout S s) { vec2 p = vP.xz; float q = mod(floor(p.x / 1.5 + 40.0) + floor(p.y / 1.5 + 40.0), 2.0); s.c = mix(ice(p) * 0.9, vec3(0.62, 0.68, 0.74), q * 0.9); s.f0 = 0.055; s.lod = 1.9; }`,
      wall: N + `void surf(inout S s) { s.c = plank(vec2(vP.x + vP.z, vP.y), 0.4); s.lod = 4.4; }`,
      glow: `void surf(inout S s) { s.c = vec3(0.5, 0.25, 0.06); s.e = vec3(1.45, 0.36, 0.03); s.f0 = 0.0; }`,
      snow: N + `void surf(inout S s) { s.c = snow(vP.xz + vP.y); s.f0 = 0.03; s.lod = 5.0; }`,
      rock: N + `void surf(inout S s) { float n = nz(vP.xz * 0.05 + vP.y * 0.03) * 0.6 + nz2(vP.xy * 0.13) * 0.4; s.c = mix(vec3(0.03, 0.036, 0.05), vec3(0.12, 0.135, 0.165), n); s.c = mix(s.c, snow(vP.xz), smoothstep(-0.2, 0.15, s.n.y + (n - 0.5) * 0.9)); s.lod = 4.8; s.al = 1.0 - smoothstep(6.0, 26.0, vT.z + (n - 0.5) * 6.0); }`,
      crystal: N + `void surf(inout S s) { float n = nz(vP.xy * 0.09 + vP.z * 0.05); s.c = mix(vec3(0.05, 0.2, 0.36), vec3(0.24, 0.5, 0.68), n); s.f0 = 0.08; s.lod = 1.0; s.mn = 0.3; s.c = mix(s.c, snow(vP.xz), smoothstep(0.6, 0.9, s.n.y)); }`,
      tree: N + `void surf(inout S s) { float n = nz(vP.xz * 0.5 + vP.y * 0.3), k = smoothstep(0.42, 0.95, s.n.y * 0.95 + (n - 0.5) * 0.9 + 0.12); s.c = mix(mix(vec3(0.018, 0.058, 0.055), vec3(0.04, 0.1, 0.085), nz2(vP.xy * 0.8)), snow(vP.xz), k * 0.8); s.lod = 5.0; }`,
    };
  })();

  const LOOK = {
    port: { sun: [-0.62, 0.42, -0.38], sunC: [1.0, 0.66, 0.38], fogC: 0xa8788a, fogL: 0xffc088, fog: [0.00045, -200, 0.01], shade: [0.42, 0.44, 0.6], expo: 1.0, bloom: [0.3, 0.35], skyK: 1.0, mist: [[0.56, 0.37, 0.35], [0.13, 0.155, 0.26]], wall: 1.05, ballAmb: [0.72, 0.68, 0.86], floorC: [0.4, 0.34, 0.32], glass: [0.85, 0.85, 0.9], glip: [0.9, 0.9, 0.92],
      peg: { c: [0.42, 0.02, 0.03], lod: 2 }, cap: { c: [0.72, 0.7, 0.66], lod: 3 }, spin: { c: [0.7, 0.66, 0.58], lod: 2 }, boost: { c: [1.0, 0.5, 0.04] } },
    towers: { sun: [0.42, 0.72, 0.55], sunC: [1.0, 0.86, 0.68], fogC: 0x8fb2e4, fogL: 0xffe6c2, fog: [0.0011, -40, 0.02], shade: [0.42, 0.5, 0.66], expo: 0.92, bloom: [0.35, 0.35], skyK: 1.0, mist: [[0.60, 0.70, 0.86], [0.24, 0.38, 0.68]], wall: 1.05, ballAmb: [0.55, 0.66, 0.85], floorC: [0.6, 0.55, 0.48], glass: [0.75, 0.88, 1.0], glip: [0.85, 0.95, 1.0],
      peg: { c: [0.42, 0.02, 0.03], lod: 2 }, cap: { c: [0.72, 0.7, 0.66], lod: 3 }, spin: { c: [0.5, 0.025, 0.03], lod: 2 } },
    neon: { sun: [-0.45, 0.78, 0.43], sunC: [0.62, 0.72, 1.0], fogC: 0x0b1024, fogL: 0x1a1a3a, fog: [0.0014, -40, 0.02], shade: [0.3, 0.32, 0.42], expo: 1.12, bloom: [0.42, 0.45], skyK: 1.0, mist: [[0.04, 0.018, 0.09], [0.008, 0.007, 0.026]], wall: 0.75, ballAmb: [1.15, 1.2, 1.5], floorC: [0.3, 0.32, 0.42], glass: [0.3, 0.5, 0.9], glip: [0.25, 0.6, 1.0],
      peg: { c: [0.16, 0.17, 0.22], lod: 1.4, f0: 0.08 }, cap: { c: [0.02, 0.02, 0.03], e: [0.8, 0.02, 0.3], lod: 2 }, stop: { c: [0.035, 0.04, 0.07], lod: 1, f0: 0.1 }, ring: { c: [0.02, 0.02, 0.03], e: [0.0, 0.55, 0.85], lod: 2 }, boost: { c: [0.06, 0.8, 1.35], add: 1 } },
    winter: { sun: [0.5, 0.42, -0.62], sunC: [0.55, 0.66, 1.0], fogC: 0x4a628e, fogL: 0x7d86a8, fog: [0.0013, -400, 0.01], shade: [0.42, 0.46, 0.62], expo: 1.02, bloom: [0.34, 0.45], skyK: 1.0, mist: [[0.10, 0.15, 0.31], [0.028, 0.052, 0.13]], wall: 1.0, ballAmb: [0.95, 1.05, 1.35], floorC: [0.36, 0.42, 0.55], glass: [0.7, 0.85, 1.0], glip: [0.85, 0.95, 1.0], stops: 1, lake: [344.5, 380.5],
      peg: { c: [0.42, 0.02, 0.03], lod: 2 }, cap: { c: [0.8, 0.8, 0.8], lod: 4 }, stop: { c: [0.085, 0.04, 0.022], lod: 4 }, ring: { c: [0.3, 0.12, 0.02], e: [1.1, 0.27, 0.025], lod: 2 } },
    winter1: { sun: [-0.5, 0.56, 0.52], sunC: [1.0, 0.88, 0.72], fogC: 0xb4c8dc, fogL: 0xf4e3cc, fog: [0.0011, -70, 0.016], shade: [0.45, 0.56, 0.74], expo: 0.86, bloom: [0, 0.3], skyK: 1.0, mist: [[0.55, 0.66, 0.8], [0.25, 0.38, 0.6]], wall: 1.0, ballAmb: [0.62, 0.74, 0.92], floorC: [0.4, 0.55, 0.6], glass: [0.8, 0.92, 1.0], glip: [0.85, 0.95, 1.0],
      peg: { c: [0.7, 0.72, 0.75], lod: 4 }, cap: { c: [0.8, 0.8, 0.8], lod: 4 }, boost: { c: [1.0, 0.42, 0.02] } },
  };

  let shared = null;
  function base() {
    if (shared) return shared;
    // шум: один раз, 256×256, два незалежні канали хмаристого шуму
    const n = 256, d = new Uint8Array(n * n * 4), rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    for (let ch = 0; ch < 2; ch++) { const acc = new Float32Array(n * n); let amp = 0.5, sum = 0; for (let f = 4; f <= 128; f *= 2) { const g = Float32Array.from({ length: f * f }, rnd); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n * f, v = y / n * f, i = u | 0, j = v | 0, a = u - i, b = v - j, sa = a * a * (3 - 2 * a), sb = b * b * (3 - 2 * b), i1 = (i + 1) % f, j1 = (j + 1) % f; acc[y * n + x] += amp * ((g[j * f + i] * (1 - sa) + g[j * f + i1] * sa) * (1 - sb) + (g[j1 * f + i] * (1 - sa) + g[j1 * f + i1] * sa) * sb); } sum += amp; amp *= 0.55; } for (let i = 0; i < n * n; i++) d[i * 4 + ch] = Math.min(255, acc[i] / sum * 255); }
    const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    const U = { uSky: { value: null }, uNoise: { value: t }, uSunD: { value: V3(0, 1, 0) }, uSunC: { value: V3(1, 1, 1) }, uFogC: { value: V3() }, uFogL: { value: V3() }, uFog: { value: V3() }, uCam: { value: V3() }, uSkyK: { value: 1 }, uT: { value: 0 }, uHole: { value: new THREE.Vector4() }, uMistA: { value: V3() }, uMistB: { value: V3() }, uShade: { value: V3() }, uLight: { value: null } };
    return (shared = { U });
  }
  function texture(img, o) {
    const t = new THREE.Texture(img); t.flipY = false; t.minFilter = o && o.mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = !!(o && o.mip); if (o && o.wrap) t.wrapS = THREE.RepeatWrapping; if (o && o.rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; if (o && o.aniso) t.anisotropy = o.aniso; t.needsUpdate = true; return t;
  }
  const own = (extra) => { const U = base().U, u = THREE.UniformsUtils.clone(THREE.UniformsLib.lights); return Object.assign(u, U, extra || {}); };

  // траса: частини з mb3-geo.js → сітки
  function track(id, geo, imgs) {
    const L = LOOK[id], root = new THREE.Group(), light = texture(imgs.light); let gate = null; const res = { root, light };
    const mk = (mat, x) => { const m = new THREE.ShaderMaterial(Object.assign({ uniforms: own({ uLight: { value: light }, uWall: { value: L.wall }, uGate: { value: 1 }, uLake: { value: new THREE.Vector2(...(L.lake || [0, 0])) }, uZ: { value: Array.from({ length: 12 }, (_, i) => (imgs.map && imgs.map.raw.zones || [])[i] || 1e6) }, uZone: { value: new THREE.Vector4(...(imgs.map && imgs.map.raw.zones || [0, 0, 0, 0]).slice(0, 4)) } }), vertexShader: TRACK_VS, fragmentShader: TRACK_FS('uniform float uWall; uniform vec2 uLake; uniform vec4 uZone; uniform float uZ[12]; int zone(float s) { int z = 0; for (int i = 0; i < 12; i++) if (s > uZ[i]) z++; return z; }\n' + SURF[id][mat]), lights: true, defines: { RECV: 1 } }, x || {})); return m; };
    for (const p of geo.parts) {
      const g0 = { position: new THREE.BufferAttribute(p.P, 3), normal: new THREE.BufferAttribute(p.N, 4, true), trk: new THREE.BufferAttribute(p.A, 4), uvl: new THREE.BufferAttribute(p.L, 2, true) }, idx = p.I;
      let m; if (p.mat === 'glass' || p.mat === 'glip' && !SURF[id].glip) m = glassMat(p.mat === 'glip' ? L.glip : L.glass, p.mat === 'glip' ? 0.42 : 0.05); else m = mk(p.mat, p.mat === 'gate' ? { transparent: true, defines: { RECV: 1, FADE: 1 } } : null);
      for (const r of p.runs) { const g = new THREE.BufferGeometry(); for (const k in g0) g.setAttribute(k, g0[k]); g.setIndex(new THREE.BufferAttribute(idx.subarray(r.from, r.from + r.n), 1)); g.boundingSphere = new THREE.Sphere(V3(...r.c), r.r + 0.01); const o = new THREE.Mesh(g, m); o.name = p.mat; o.matrixAutoUpdate = p.mat === 'gate'; o.castShadow = false; o.receiveShadow = true; if (p.mat === 'glass' || p.mat === 'glip') o.renderOrder = 5; root.add(o); if (p.mat === 'gate') gate = o; }
    }
    if (gate) { gate.userData.y0 = 0; Object.defineProperty(gate.material, 'opacity', { get() { return this.uniforms.uGate.value; }, set(v) { if (this.uniforms) this.uniforms.uGate.value = v; }, configurable: true }); }
    res.gate = gate; return res;
  }
  function glassMat(c, a) {
    return new THREE.ShaderMaterial({ uniforms: Object.assign({ uCol: { value: V3(...c) }, uA: { value: a } }, base().U), transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      vertexShader: 'varying vec3 vP, vN; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vP, vN; uniform vec3 uCol; uniform float uA; ${COMMON} void main() { hole(vP, 1.25); vec3 V = normalize(uCam - vP), n = normalize(vN); if (dot(n, V) < 0.0) n = -n; float F = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0); vec3 r = sky(reflect(-V, n), 1.0); float a = clamp(uA + F * 0.8, 0.0, 0.92); gl_FragColor = vec4(fogged(mix(uCol * 0.75, r, F / a), vP), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  }
  // небо — панорама, та сама, що й у відбиттях
  function skyDome() {
    const m = new THREE.ShaderMaterial({ uniforms: base().U, side: THREE.BackSide, depthWrite: false, depthTest: false, vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 vD; ${COMMON} void main() { gl_FragColor = vec4(bg(normalize(vD)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    const o = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), m); o.frustumCulled = false; o.renderOrder = -10; return o;
  }
  function apply(id, sky) {
    const L = LOOK[id], U = base().U; U.uSunD.value.set(...L.sun).normalize(); U.uSunC.value.set(...L.sunC); const f = lin(L.fogC), g = lin(L.fogL); U.uFogC.value.set(f.r, f.g, f.b); U.uFogL.value.set(g.r, g.g, g.b); U.uFog.value.set(...L.fog); U.uShade.value.set(...L.shade); U.uMistA.value.set(...L.mist[0]); U.uMistB.value.set(...L.mist[1]); U.uSkyK.value = L.skyK; if (sky) U.uSky.value = sky; return L;
  }

  // ── кульки ── шість візерунків, два кольори, лак із чітким відбиттям неба й підлоги; світло — із картинки світла під кулькою
  const BALL_VS = `
    attribute vec3 col; attribute vec4 inf; attribute float pat; uniform sampler2D uLight; varying vec3 vP, vN, vO, vC, vI; varying float vK;
    #include <common>
    #include <shadowmap_pars_vertex>
    void main() {
      vec3 objectNormal = normal; vec3 transformedNormal = normalize(mat3(viewMatrix) * mat3(instanceMatrix) * normal);
      vec4 worldPosition = instanceMatrix * vec4(position, 1.0); vP = worldPosition.xyz; vN = mat3(instanceMatrix) * normal; vO = normal; vC = col; vK = pat;
      vec3 l = textureLod(uLight, inf.xy, 0.0).rgb; vI = inf.z > 0.5 ? l * l * ${TOP.toFixed(2)} : vec3(1.35, 1.25, 1.15);
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
      #include <shadowmap_vertex>
    }`;
  const BALL_FS = `
    varying vec3 vP, vN, vO, vC, vI; varying float vK; uniform vec3 uShade, uAmb, uFloor;
    #include <common>
    #include <packing>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    ${LIVE}
    ${COMMON}
    float pattern(vec3 o, float k) {
      float la = asin(clamp(o.y, -1.0, 1.0)), lo = atan(o.z, o.x);
      if (k < 0.5) return max(1.0 - st(0.17, abs(o.y)), ln(abs(o.y) - 0.34, 0.05));                                                                // пояс і дві тонкі лінії
      if (k < 1.5) { float q = lo * 3.0 / TAU + la * 0.75, d = abs(fract(q) - 0.5) - 0.13, f = max(length(dFdx(o)) + length(dFdy(o)), 1e-3); return clamp(0.5 - d / f * 0.9, 0.0, 1.0); }   // закручені пелюстки
      if (k < 2.5) return st(0.9, max(max(abs(o.x), abs(o.y)), abs(o.z)));                                                                           // шість круглих плям
      if (k < 3.5) { float d = abs(o.y - 0.32 * sin(lo * 3.0)); return max(1.0 - st(0.11, d), ln(d - 0.22, 0.045)); }                             // хвиляста стрічка
      if (k < 4.5) return max(1.0 - st(0.1, abs(o.x)), 1.0 - st(0.1, abs(o.z)));                                                                     // дві перехрещені стрічки
      return max(st(0.62, abs(o.y)), ln(abs(o.y) - 0.5, 0.05));                                                                                      // світлі полюси
    }
    void main() {
      vec3 n = normalize(vN), V = normalize(uCam - vP), o = normalize(vO); float nv = max(dot(n, V), 0.0);
      float p = pattern(o, vK);
      // тіло — кольорове скло: у глибині темніше, до краю насиченіше; стрічка — біла емаль
      float dp = pow(nv, 1.5); vec3 deep = vC * mix(1.0, 0.72, dp), c = mix(deep, vec3(0.8, 0.78, 0.74), p);
      float sh = liveShadow(), sunV = smoothstep(0.55, 1.2, dot(vI, vec3(0.333))) * sh, nl = max(dot(n, uSunD), 0.0);
      // світло: небо згори, відбите від підлоги — знизу, сонце; край ледь просвічує, як у скла
      vec3 up = mix(max(vI * uFloor * 0.75, uAmb * uFloor * 0.62), max(vI * 0.7, uAmb * 0.84), n.y * 0.5 + 0.5), L = up + uSunC * nl * sunV * 1.15;
      vec3 rim = vC * pow(1.0 - nv, 2.5) * (0.35 + 0.65 * sunV * max(dot(-n, uSunD) * 0.5 + 0.5, 0.0)) * (1.0 - p * 0.7) * vI * 0.8;
      vec3 R = reflect(-V, n); float F = 0.085 + 0.7 * pow(1.0 - nv, 4.0);
      vec3 rf = mix(vI * uFloor * 0.7, sky(R, 0.6), smoothstep(-0.4, 0.4, R.y));
      float hs = max(dot(R, uSunD), 0.0); vec3 sp = uSunC * (smoothstep(0.9965, 0.9985, hs) * 3.2 + pow(hs, 46.0) * 0.4) * max(sunV, 0.12);
      vec3 q = c * L * (1.0 - F * 0.7) + rim + rf * F + sp;
      hole(vP, 3.2); gl_FragColor = vec4(fogged(q, vP), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  function ballMat() { return new THREE.ShaderMaterial({ uniforms: own({ uLight: { value: null }, uAmb: { value: V3(0.6, 0.7, 0.9) }, uFloor: { value: V3(0.6, 0.55, 0.5) } }), vertexShader: BALL_VS, fragmentShader: BALL_FS, lights: true }); }

  // рухомі деталі (кілки, балки): просте світло без запікання
  function propMat(o) {
    return new THREE.ShaderMaterial({ uniforms: own({ uCol: { value: V3(...o.c) }, uF: { value: o.f0 || 0.05 }, uLod: { value: o.lod || 2 }, uAmb: { value: V3(...(o.amb || [0.6, 0.7, 0.9])) }, uFloor: { value: V3(...(o.floor || [0.6, 0.55, 0.5])) }, uE: { value: V3(...(o.e || [0, 0, 0])) } }), lights: true, vertexShader: `varying vec3 vP, vN, vO; varying float vB;
        #include <common>
        #include <shadowmap_pars_vertex>
        void main() { mat4 M = modelMatrix; vO = position;
        #ifdef USE_INSTANCING
          M = modelMatrix * instanceMatrix;
        #endif
          vB = 1.0;
        #ifdef USE_INSTANCING_COLOR
          vB = instanceColor.r;
        #endif
          vN = normalize(mat3(M) * normal); vec3 transformedNormal = mat3(viewMatrix) * vN; vec4 worldPosition = M * vec4(position, 1.0); vP = worldPosition.xyz; gl_Position = projectionMatrix * viewMatrix * worldPosition;
          #include <shadowmap_vertex>
        }`,
      fragmentShader: `varying vec3 vP, vN, vO; varying float vB; uniform vec3 uCol, uAmb, uFloor, uE; uniform float uF, uLod;
        #include <common>
        #include <packing>
        #include <lights_pars_begin>
        #include <shadowmap_pars_fragment>
        #include <shadowmask_pars_fragment>
    ${LIVE}
        ${COMMON}
        ${o.fn || ''}
        void main() { hole(vP, 1.25); vec3 n = normalize(vN), V = normalize(uCam - vP), col = uCol, em = uE * vB; float lod = uLod; { ${o.fs || ''} } float nv = max(dot(n, V), 0.0), F = uF + (1.0 - uF) * pow(1.0 - nv, 5.0) * 0.6; vec3 L = mix(uFloor * 0.7, uAmb, n.y * 0.5 + 0.5) + uSunC * max(dot(n, uSunD), 0.0) * 1.3 * liveShadow();
          vec3 R = reflect(-V, n); vec3 q = col * L * (1.0 - F) + sky(R, lod) * F + uSunC * pow(max(dot(R, uSunD), 0.0), 90.0) * 0.8 + em; gl_FragColor = vec4(fogged(q, vP), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
  }
  window.MB3Look = { LOOK, SURF, track, ballMat, propMat, skyDome, apply, texture, base, glassMat, COMMON, lin, TOP };
})();
