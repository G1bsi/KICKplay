/* Шарики 3 — вигляд карт «Вулкан», «Кухня», «Луна-парк»: поверхні й світло (спільні шейдери — у mb3-look.js, рухоме — у mb3-live.js). */
(function () {
  const { SURF, LOOK } = MB3Look;
  const NZ = `float nz(vec2 p) { return texture2D(uNoise, p).r; } float nz2(vec2 p) { return texture2D(uNoise, p).g; }
      vec3 hexa(vec2 p) { const vec2 r = vec2(1.0, 1.7320508); vec2 a = mod(p, r) - r * 0.5, b = mod(p - r * 0.5, r) - r * 0.5, g = dot(a, a) < dot(b, b) ? a : b; vec2 q = abs(g); return vec3(0.5 - max(dot(q, r * 0.5), q.x), p - g); }`;

  // ── «Порт»: обертові відбійники в кольорах маяка ──
  Object.assign(LOOK.port, {
    bumpBody: { c: [0.62, 0.58, 0.5], lod: 1.6, f0: 0.06, fs: `float a = atan(vO.z, vO.x), k = st(0.0, sin(a * 3.0 + (vO.y > 1.49 ? 0.0 : vO.y * 2.4))); col = mix(col, vec3(0.52, 0.016, 0.012), k); if (vO.y > 1.49) { float r = length(vO.xz); col = mix(col, vec3(0.6, 0.56, 0.48), 1.0 - st(0.78, r)); } else col *= 0.75 + 0.25 * smoothstep(0.0, 0.5, vO.y);` },
    bumpLamp: { c: [0.5, 0.3, 0.1], e: [1.9, 1.0, 0.3], lod: 2 },
    bumpBase: { c: [0.05, 0.055, 0.065], lod: 3.5, fs: `float r = length(vO.xz), a = atan(vO.z, vO.x); col = mix(col, vec3(0.75, 0.45, 0.03), st(2.12, r) * st(0.0, sin(a * 16.0)));` },
  });

  // ── «Вулкан» ── базальт шестигранниками, розпечені шви, лава з темною кіркою
  const LAVA = `vec3 lava(vec2 p, float sp) { vec2 w = vec2(nz(p * 0.031 + uT * 0.0021 * sp), nz2(p * 0.027 - uT * 0.0017 * sp)) - 0.5; float n = nz(p * 0.045 + w * 0.35) * 0.6 + nz2(p * 0.13 + w * 0.5) * 0.4, k = abs(n - 0.5) * 2.0; vec3 c = mix(vec3(1.9, 0.62, 0.07), vec3(1.4, 0.24, 0.015), smoothstep(0.01, 0.1, k)); return mix(c, vec3(0.13, 0.017, 0.006), smoothstep(0.07, 0.3, k) * 0.95); }`;
  SURF.volcano = (() => {
    const N = NZ + LAVA + `
      vec3 basalt(vec2 p, float h) { float n = nz(p * 0.13) * 0.55 + nz2(p * 0.41) * 0.45; return mix(vec3(0.052, 0.047, 0.058), vec3(0.155, 0.142, 0.158), n * 0.75 + h * 0.3 - 0.05); }
      vec3 ash(vec2 p) { float n = nz(p * 0.17) * 0.6 + nz2(p * 0.7) * 0.4; return mix(vec3(0.2, 0.172, 0.165), vec3(0.4, 0.355, 0.33), smoothstep(0.25, 0.75, n)); }
      vec3 plank(vec2 p, float w) { float r = floor(p.y / w), g = nz(vec2(p.x * 0.05 + r * 0.37, p.y * 1.1)); return mix(vec3(0.07, 0.04, 0.026), vec3(0.21, 0.125, 0.076), g * 0.6 + 0.4 * h1(vec2(r, 3.0))) * (1.0 - 0.85 * gridln(p.y, w, 0.07)); }`;
    return {
      in: N + `void surf(inout S s) { float d = vT.z - abs(vT.y), a = vT.y, x = vT.x; vec2 p = vec2(x, a);
          if (vT.w < 1.0 && x > uZone.x && x < uZone.y) { s.c = plank(vec2(a, x), 0.62) * 1.25; s.c *= 1.0 - 0.6 * max(ln(abs(a) - vT.z * 0.55, 0.12), 0.0); s.lod = 4.2; s.f0 = 0.035; float g = gridln(x, 0.62, 0.07); s.e = vec3(1.1, 0.22, 0.02) * g * 0.35 * smoothstep(0.35, 0.7, nz(vec2(x, a) * 0.02 + uT * 0.003)); return; }   // міст: дошки, крізь щілини світить лава
          vec3 h = hexa(p / 1.5); float id = h1(floor(h.yz * 7.0 + 0.5)), fw = max(length(fwidth(p)), 1e-3); vec3 c = basalt(p + id * 7.0, id) * (0.82 + 0.36 * id); float jt = 1.0 - smoothstep(0.012, 0.03 + fw * 0.5, h.x);
          // шви: здебільшого темні, а там, де порода ще гаряча, — світяться й повільно пригасають
          float hot = smoothstep(0.54, 0.68, nz(p * 0.021 + 0.13) * 0.7 + nz2(p * 0.05) * 0.3 + 0.03 * sin(uT * 0.7 + x * 0.05)); hot *= vT.w > 12.5 ? 1.6 : 1.0;
          c = mix(c, c * 0.35, jt); s.e = vec3(1.55, 0.33, 0.025) * jt * hot * min(1.0, 0.05 / fw + 0.25); c += vec3(0.16, 0.03, 0.004) * hot * (1.0 - smoothstep(0.0, 0.16, h.x)); 
          float k = 1.0 - smoothstep(0.35, 0.75, d + (nz(p * 0.3) - 0.5) * 0.7); c = mix(c, ash(p), k); s.c = c; s.f0 = 0.05; s.mn = 0.24; s.lod = mix(2.7 + id, 5.0, k); }`,
      lip: N + `void surf(inout S s) { s.c = ash(vP.xz + vP.y) * 1.15; s.lod = 5.0; s.f0 = 0.03; }`,
      out: N + `void surf(inout S s) { vec3 h = hexa(vT.xy / 1.9); s.c = basalt(vT.xy + h.yz, h1(floor(h.yz * 7.0 + 0.5))) * (0.55 + 0.45 * smoothstep(0.0, 0.05, h.x)); s.lod = 4.4; }`,
      rib: N + `void surf(inout S s) { s.c = basalt(vP.xz + vP.y, 0.4) * 1.1; s.lod = 4.4; }`,
      nose: N + `void surf(inout S s) { s.c = basalt(vP.xz, 0.5); s.lod = 4.4; }`,
      metal: `void surf(inout S s) { s.c = vec3(0.05, 0.045, 0.05); s.f0 = 0.12; s.lod = 3.0; }`,
      rope: N + `void surf(inout S s) { s.c = vec3(0.2, 0.13, 0.08) * (0.7 + 0.5 * nz(vP.xy)); s.lod = 5.0; }`,
      gate: N + `uniform float uGate; void surf(inout S s) { vec3 h = hexa(vT.xy / 1.6); s.c = basalt(vT.xy, h1(floor(h.yz * 7.0 + 0.5))) * (0.5 + 0.5 * smoothstep(0.0, 0.05, h.x)); s.lod = 4.0; s.al = uGate; }`,
      bowl: N + `void surf(inout S s) { vec2 p = vec2(vT.x, vT.y); vec3 h = hexa(p / 2.0); float id = h1(floor(h.yz * 7.0 + 0.5)), jt = 1.0 - smoothstep(0.012, 0.045, h.x), hot = smoothstep(0.5, 0.66, nz(vP.xz * 0.024 + 0.4)); s.c = mix(basalt(p + id * 5.0, id) * 1.15, vec3(0.03), jt * 0.7); s.e = vec3(1.5, 0.32, 0.025) * jt * hot * 0.8; s.lod = 3.4; }`,
      finish: N + `void surf(inout S s) { vec2 p = vP.xz; float q = mod(floor(p.x / 1.5 + 400.0) + floor(p.y / 1.5 + 400.0), 2.0); s.c = mix(basalt(p, 0.3), ash(p) * 1.5, q); s.f0 = 0.05; s.lod = 3.0; }`,
      wall: N + `void surf(inout S s) { s.c = basalt(vP.xz, 0.4); s.lod = 4.4; }`,
      // скеля: верхівки в попелі, боки зі стиками; нижче — жар від лави й туман
      rock: N + `void surf(inout S s) { float t = s.n.y > 0.5 ? 1.0 : 0.0, n = nz(vec2(vT.x, vP.y) * 0.09) * 0.6 + nz2(vP.xz * 0.21 + vP.y * 0.1) * 0.4; s.c = mix(mix(vec3(0.045, 0.04, 0.052), vec3(0.15, 0.135, 0.15), n), ash(vP.xz) * 0.7, t * 0.75); s.c *= 1.0 - 0.45 * (1.0 - t) * gridln(vP.y + 3.0 * h1(floor(vec2(vT.x, 0.0))), 3.1, 0.07); s.c = mix(s.c, vec3(0.3, 0.06, 0.02), smoothstep(5.0, 24.0, vT.z) * 0.6); s.lod = 4.6; s.al = 1.0 - smoothstep(9.0, 27.0, vT.z + (n - 0.5) * 6.0); }`,
      glow: N + `void surf(inout S s) { float n = nz(vP.xz * 0.21 + uT * 0.004); s.c = vec3(0.1, 0.03, 0.01); s.c = vec3(0.0); s.e = mix(vec3(1.25, 0.2, 0.012), vec3(1.7, 0.5, 0.05), smoothstep(0.35, 0.7, n)); s.f0 = 0.0; }`,
      vent: N + `void surf(inout S s) { float r = vT.y / vT.z; s.c = vec3(0.0); s.e = mix(vec3(1.7, 0.55, 0.06), vec3(1.0, 0.13, 0.008), smoothstep(0.2, 0.9, r + 0.3 * (nz(vP.xz * 0.3 + uT * 0.01) - 0.5))); s.f0 = 0.0; }`,
      lava: N + `void surf(inout S s) { s.c = vec3(0.02); s.f0 = 0.03; s.lod = 3.0; s.e = lava(vP.xz * 0.9, 1.0) * 0.8; if (vT.w < 10.0) { s.al = 1.0 - smoothstep(0.55, 0.98, vT.y / vT.z + (nz(vP.xz * 0.03) - 0.5) * 0.5); } }`,
      fall: N + `void surf(inout S s) { vec2 p = vT.w > 5.5 ? vP.xz : vec2(vT.x, vP.y + uT * 3.2); s.c = vec3(0.02); s.f0 = 0.0; s.e = lava(p * vec2(2.2, 0.5), 2.0); if (vT.w < 5.5) s.e *= 1.0 - 0.75 * smoothstep(0.55, 1.0, abs(vT.x) / 0.5 + (nz(vP.xy * 0.4) - 0.5)), s.al = 1.0 - smoothstep(-1.0, 7.5, vT.y); }`,
    };
  })();
  LOOK.volcano = { sun: [0.5, 0.40, 0.62], sunC: [1.0, 0.62, 0.44], fogC: 0x6a3f48, fogL: 0xd07a4c, fog: [0.0012, -400, 0.01], shade: [0.45, 0.42, 0.55], expo: 1.08, bloom: [0.36, 0.5], skyK: 1.0, mist: [[0.20, 0.085, 0.10], [0.115, 0.026, 0.024]], wall: 1.0, ballAmb: [1.05, 0.95, 1.12], floorC: [0.42, 0.34, 0.33], glass: [0.95, 0.8, 0.75], glip: [1.0, 0.85, 0.8], stops: 1, pegSeg: 6,
    peg: { c: [0.2, 0.18, 0.19], lod: 4 }, cap: { c: [0.3, 0.27, 0.26], lod: 4 }, stop: { c: [0.085, 0.077, 0.088], lod: 4 }, ring: { c: [0.1, 0.03, 0.01], e: [1.15, 0.2, 0.014], lod: 3 },
    disc: { c: [0.17, 0.15, 0.15], lod: 4, fs: `float r = length(vO.xz), a = atan(vO.z, vO.x), sg = floor(a / 0.7853982), la = (fract(a / 0.7853982) - 0.5) * 0.7853982; vec2 q = r * vec2(cos(la), sin(la)); float n = texture2D(uNoise, vO.xz * 0.11).r; col *= 0.65 + 0.6 * n + 0.18 * mod(sg, 2.0); if (vO.y > 0.0) { float g = max(gridln(q.y + q.x * 0.35, 0.62, 0.09), ln(r - 1.05, 0.12)); col *= 1.0 - 0.62 * g; col = mix(col, vec3(0.09, 0.08, 0.085), ln(abs(la) - 0.3927, 0.03)); }` },
    jet3d(k, p, j) { const L = []; for (let i = 0; i < 46; i++) { const a = k.rnd(0, 6.28), r = k.rnd(0, 0.8); L.push({ p: [p.c[0] + Math.cos(a) * r, p.c[1] + 0.2, p.c[2] + Math.sin(a) * r], d: [p.v[0] * 0.22 + k.rnd(-0.8, 0.8), k.rnd(6, 11), p.v[2] * 0.22 + k.rnd(-0.8, 0.8)], life: k.rnd(0.7, 1.3), size: k.rnd(1.6, 3.4), j }); } k.points(L, { c: [0.62, 0.42, 0.36], a: 0.42 });
      const W = []; for (let i = 0; i < 7; i++) W.push({ p: [p.c[0], p.c[1] + 0.2, p.c[2]], d: [k.rnd(-0.3, 0.3), k.rnd(1, 1.8), k.rnd(-0.3, 0.3)], life: k.rnd(2, 3.4), size: k.rnd(1.2, 2.2) }); k.points(W, { c: [0.5, 0.34, 0.31], a: 0.22 }); },
    live3d(k) { k.points(k.box(620, [90, 60, 90], { d: () => [k.rnd(-0.5, 0.9), k.rnd(0.9, 2.4), k.rnd(-0.6, 0.6)], size: [0.10, 0.24] }), { box: [90, 60, 90], c: [2.2, 0.62, 0.08], add: 1 });
      const m = k.map, S = []; for (let i = 90; i < m.n; i += 34) { const g = i % 68 ? 1 : -1, W = m.W[i] + k.rnd(5, 9), o = i * 3; for (let q = 0; q < 3; q++) S.push({ p: [m.fp[o] + m.fr[o] * W * g, m.fp[o + 1] - 5, m.fp[o + 2] + m.fr[o + 2] * W * g], d: [0.5, k.rnd(0.8, 1.5), k.rnd(-0.3, 0.3)], life: k.rnd(6, 10), size: k.rnd(5, 9) }); } k.points(S, { c: [0.30, 0.17, 0.18], a: 0.30 }); },
  };

  // ── «Кухня» ── ранкове сонце з вікна; кожна ділянка траси — інша річ зі столу (zone() рахує, котра)
  SURF.kitchen = (() => {
    const N = NZ + `
      vec3 wood(vec2 p, vec3 a, vec3 b) { float g = nz(vec2(p.x * 0.018, p.y * 0.33)) * 0.65 + nz2(vec2(p.x * 0.05, p.y * 1.3)) * 0.35; return mix(a, b, smoothstep(0.28, 0.74, g)); }
      vec3 steel(vec2 p) { float g = nz(vec2(p.x * 0.012, p.y * 1.7)) * 0.6 + nz2(p * 0.09) * 0.4; return mix(vec3(0.34, 0.36, 0.385), vec3(0.6, 0.625, 0.65), g); }
      vec3 bookC(float k) { return k < 0.5 ? vec3(0.36, 0.045, 0.035) : k < 1.5 ? vec3(0.03, 0.12, 0.24) : k < 2.5 ? vec3(0.5, 0.27, 0.05) : k < 3.5 ? vec3(0.05, 0.2, 0.13) : vec3(0.4, 0.09, 0.12); }
      const vec3 WD0 = vec3(0.26, 0.13, 0.055), WD1 = vec3(0.56, 0.33, 0.165);`;
    return {
      in: N + `void surf(inout S s) { float d = vT.z - abs(vT.y), a = vT.y, x = vT.x, fw = max(fwidth(x), fwidth(a)); vec2 p = vec2(x, a); int z = zone(x); s.mn = 0.2;
          if (z == 0) { float q = (x - 14.0) / 9.0, id = floor(max(q, 0.0)), f = fract(q) * 9.0; bool step_ = q > 0.0 && f > 6.35 && f < 8.85;                // книжки: обкладинка з тисненням, сходинка — обріз сторінок
            vec3 c = bookC(mod(id, 5.0)) * (0.86 + 0.3 * nz(p * 0.4)); vec2 r = vec2(abs(f - 3.2) - 2.6, abs(a) - 3.0); float fr = max(r.x, r.y); if (q > 0.0) c = mix(c, vec3(0.72, 0.5, 0.17), max(ln(fr, 0.1), ln(fr + 0.32, 0.05)) * 0.85);
            if (step_) { c = vec3(0.8, 0.74, 0.6) * (0.72 + 0.32 * h1(vec2(floor(x * 14.0), id))) ; } s.c = c; s.f0 = 0.035; s.lod = 4.0; }
          else if (z == 1) { float g = cos(a * 5.6), n = nz(p * 0.08); s.c = mix(vec3(0.78, 0.47, 0.13), vec3(0.9, 0.62, 0.22), n) * (0.88 + 0.13 * g * clamp(0.18 / fw, 0.0, 1.0)); s.f0 = 0.045; s.lod = 3.0; }                      // макаронина з рубчиками
          else if (z == 2) { vec2 c = abs(fract(p / 1.55) - 0.5) * 1.55; float r = max(c.x, c.y), w = smoothstep(0.42, 0.62, r), n = nz(p * 0.13) * 0.6 + nz2(p * 0.5) * 0.4; s.c = mix(vec3(0.42, 0.185, 0.045), vec3(0.8, 0.49, 0.17), w) * (0.74 + 0.5 * n); float bv = smoothstep(0.36, 0.5, r) * (1.0 - smoothstep(0.55, 0.66, r)); vec2 sg = c.x > c.y ? vec2(sign(fract(x / 1.55) - 0.5), 0.0) : vec2(0.0, sign(fract(a / 1.55) - 0.5)); s.c *= 1.0 + bv * dot(sg, vec2(-0.28, 0.3)); 
            float sy = smoothstep(0.6, 0.68, nz(p * 0.03 + 0.31) * 0.75 + nz2(p * 0.11) * 0.25); s.c = mix(s.c, vec3(0.34, 0.1, 0.012), sy * 0.8); s.lod = mix(4.4, 0.8, sy); s.f0 = mix(0.03, 0.06, sy); }                                                       // вафля, подекуди сироп
          else if (z == 3) { s.c = steel(p) * 0.9; s.f0 = 0.3; s.lod = 3.0; float dp = smoothstep(uZ[2] + 17.0, uZ[2] + 19.5, x) * (1.0 - smoothstep(uZ[2] + 28.5, uZ[2] + 30.5, x)); float co = abs(fract(a / 1.25) - 0.5) * 1.25, w = 1.0 - smoothstep(0.1, 0.17 + fw, abs(co - 0.12 * sin(x * 4.2) - 0.2)); s.c = mix(s.c, vec3(0.1, 0.09, 0.09), dp * 0.75); s.e = vec3(1.0, 0.17, 0.012) * w * dp * step(abs(a), 3.6) * (0.85 + 0.15 * sin(uT * 2.0)); }   // тостер: спіралі світяться
          else if (z == 4) { vec2 g = step(0.5, fract(p / 2.6)); float n = 0.93 + 0.09 * sin(x * 24.0) * clamp(0.02 / fw, 0.0, 1.0) + 0.08 * (nz(p * 0.6) - 0.5); s.c = mix(vec3(0.86, 0.83, 0.77), vec3(0.62, 0.05, 0.045), (g.x + g.y) * 0.5) * n; s.lod = 5.0; s.f0 = 0.03; }   // скатертина в клітинку
          else if (z == 5 || z == 9) { s.c = wood(p, WD0, WD1) * (0.9 + 0.16 * h1(vec2(floor(a / 2.1), 1.0))) * (1.0 - 0.6 * gridln(a, 2.1, 0.05)); s.lod = 3.2; s.f0 = 0.045; }
          else if (z == 6) { s.c = steel(p); s.f0 = 0.34; s.lod = 2.4; float w = smoothstep(1.7, 0.9, abs(a + 0.35 * sin(x * 0.4))), r = nz(vec2(x * 0.05 - uT * 0.32, a * 0.2)); s.c = mix(s.c, vec3(0.5, 0.68, 0.76) * (0.75 + 0.6 * smoothstep(0.5, 0.75, r)), w * 0.6); s.lod = mix(2.4, 0.6, w); }   // стік із цівкою води
          else if (z == 7) { s.c = wood(p.yx * vec2(1.0, 0.9), vec3(0.4, 0.23, 0.1), vec3(0.72, 0.48, 0.26)) * (0.92 + 0.14 * h1(vec2(floor(x / 3.4), 5.0))) * (1.0 - 0.5 * gridln(x, 3.4, 0.05)); float k = nz(vec2(x * 0.7 + a * 0.5, a * 0.03 + x * 0.02)); s.c *= 1.0 - 0.18 * smoothstep(0.66, 0.72, k); s.lod = 4.0; }
          else { s.c = steel(p.yx); s.f0 = 0.34; s.lod = 2.6; vec2 q = vec2(x / 1.5, a / 1.3 + 0.5 * step(0.5, fract(x / 3.0))); vec2 c = (fract(q) - 0.5) * vec2(1.5, 1.3); float r = length(c * vec2(1.0, 1.7)); float nr = clamp(1.4 - fw * 5.0, 0.0, 1.0); s.c = mix(s.c, vec3(0.06, 0.065, 0.075), (1.0 - smoothstep(0.24, 0.3 + fw, r)) * step(-0.05, c.x + 0.24) * (0.4 + 0.6 * nr)); s.c += 0.25 * smoothstep(0.24, 0.32, r) * (1.0 - smoothstep(0.32, 0.46, r)) * step(0.0, c.x) * nr; }   // тертка
          float j = 0.0; for (int i = 0; i < 9; i++) j = max(j, ln(x - uZ[i], 0.16)); s.c *= 1.0 - 0.6 * j; }`,
      lip: N + `void surf(inout S s) { int z = zone(vT.x); vec2 p = vP.xz; s.lod = 3.0; s.f0 = 0.05; if (z == 0) s.c = bookC(mod(floor(max((vT.x - 14.0) / 9.0, 0.0)), 5.0)) * 1.15; else if (z == 1) s.c = vec3(0.92, 0.66, 0.27); else if (z == 2) s.c = vec3(0.7, 0.4, 0.13) * (0.8 + 0.4 * nz(p * 0.2)); else if (z == 3) { s.c = vec3(0.32, 0.56, 0.47); s.lod = 1.2; } else if (z == 4) s.c = vec3(0.88, 0.85, 0.8); else if (z == 5 || z == 7 || z == 9) s.c = wood(vec2(vT.x, vT.y), WD0, WD1) * 1.15; else { s.c = vec3(0.6, 0.63, 0.66); s.f0 = 0.4; s.lod = 1.6; } }`,
      out: N + `void surf(inout S s) { int z = zone(vT.x); vec2 p = vT.xy; s.lod = 4.0; s.f0 = 0.035; if (z == 0) s.c = vec3(0.72, 0.65, 0.52) * (0.8 + 0.25 * h1(vec2(floor(vP.y * 9.0), 1.0))); else if (z == 1) s.c = vec3(0.8, 0.5, 0.16) * (0.9 + 0.1 * cos(p.y * 5.0)); else if (z == 2) s.c = vec3(0.55, 0.28, 0.08); else if (z == 3) { s.c = vec3(0.3, 0.53, 0.45); s.lod = 1.6; } else if (z == 4) s.c = vec3(0.82, 0.79, 0.73); else if (z == 5 || z == 7 || z == 9) s.c = wood(p, WD0, WD1) * 0.85; else { s.c = steel(p) * 0.9; s.f0 = 0.3; s.lod = 2.6; } }`,
      metal: N + `void surf(inout S s) { s.c = vec3(0.6, 0.62, 0.64); s.f0 = 0.4; s.lod = 1.6; }`,
      gate: N + `uniform float uGate; void surf(inout S s) { s.c = wood(vT.xy, WD0, WD1) * (1.0 - 0.6 * gridln(vT.y, 2.4, 0.05)); s.lod = 3.6; s.al = uGate; }`,
      // стартова миска: емаль кольору вершків із синім обідком
      bowl: N + `void surf(inout S s) { float y = vT.y, a = vT.x / 22.0; s.c = mix(vec3(0.8, 0.76, 0.67), vec3(0.88, 0.85, 0.78), nz(vP.xz * 0.05)); float b = max(ln(y - 3.0, 0.5), ln(y - 4.2, 0.14)); vec2 q = vec2(fract(a / TAU * 18.0) - 0.5, (y - 9.5) / 3.6); float ptl = 1.0 - smoothstep(0.30, 0.32, length(q * vec2(1.0, 0.8)) + 0.05 * cos(atan(q.y, q.x) * 5.0)); b = max(b, ptl * 0.9 * st(0.1, length(q * vec2(1.0, 0.8)))); s.c = mix(s.c, vec3(0.04, 0.12, 0.34), b * 0.85); s.f0 = 0.05; s.lod = 1.3; }`,
      sink: N + `void surf(inout S s) { vec2 q = vP.xz; float y = vT.z - vT.y, a = vT.x / 11.0, w = nz(vec2(a * 0.32 + y * 0.035 - uT * 0.06, y * 0.045 + uT * 0.02)); s.c = steel(vec2(vT.x, vT.y)) * 0.95; s.f0 = 0.34; s.lod = 2.2; float k = smoothstep(0.1, 1.2, y); s.c = mix(s.c, vec3(0.42, 0.62, 0.7) * (0.7 + 0.75 * smoothstep(0.48, 0.74, w)), 0.5 * k); s.lod = mix(2.2, 0.7, k * 0.8); s.c *= smoothstep(-0.5, 2.6, vT.y) * 0.75 + 0.25; }`,
      // дно миски: молоко, пластівці й кукурудзяні кільця
      finish: N + `void surf(inout S s) { vec2 p = vP.xz; float r = length(vT.xy); s.c = vec3(0.88, 0.86, 0.81) * (0.95 + 0.07 * nz(p * 0.1)); vec2 q = p / 1.9, id = floor(q), c = fract(q) - 0.5 - 0.22 * (vec2(h1(id), h1(id + 9.0)) - 0.5); float t = length(c), n = h1(id + 3.0); if (n > 0.45) { float rg = 1.0 - smoothstep(0.075, 0.095, abs(t - 0.2)); vec3 cc = n > 0.8 ? vec3(0.75, 0.13, 0.06) : n > 0.62 ? vec3(0.85, 0.5, 0.08) : vec3(0.15, 0.36, 0.55); s.c = mix(s.c, s.c * 0.72, (1.0 - smoothstep(0.08, 0.17, abs(length(c - 0.04) - 0.2))) * 0.8); s.c = mix(s.c, cc * (0.85 + 0.35 * smoothstep(0.09, 0.0, abs(t - 0.2))), rg); } s.f0 = 0.05; s.lod = 1.4; }`,
      thing: N + `const vec3 PAL[22] = vec3[22](vec3(0.82, 0.79, 0.73), vec3(0.035, 0.12, 0.33), vec3(0.42, 0.02, 0.03), vec3(0.85, 0.31, 0.03), vec3(0.88, 0.66, 0.08), vec3(0.45, 0.25, 0.115), vec3(0.6, 0.62, 0.64), vec3(0.86, 0.84, 0.79), vec3(0.86, 0.57, 0.13), vec3(0.09, 0.26, 0.05), vec3(0.58, 0.075, 0.035), vec3(0.8, 0.72, 0.56), vec3(0.75, 0.36, 0.035), vec3(0.09, 0.038, 0.018), vec3(0.3, 0.55, 0.46), vec3(0.2, 0.42, 0.62), vec3(0.6, 0.7, 0.7), vec3(0.7), vec3(0.9), vec3(0.86, 0.83, 0.77), vec3(0.8), vec3(0.8));
        void surf(inout S s) { int k = int(vT.w - 19.5); vec2 p = vec2(vT.x, vP.y); vec3 c = PAL[k]; s.lod = 1.6; s.f0 = 0.05; float n = nz(vP.xz * 0.12 + vP.y * 0.07);
          if (k == 0 || k == 1 || k == 14) { float y = vT.z; vec3 al = k == 0 ? vec3(0.05, 0.15, 0.4) : vec3(0.85, 0.82, 0.76); c = mix(c, al, max(ln(y - 1.1, 0.34), ln(y - 1.75, 0.1)) * 0.9); }
          else if (k == 3 || k == 4) { c *= 0.88 + 0.25 * nz2(vP.xz * 0.9 + vP.y * 0.8); s.lod = 2.8; }
          else if (k == 5) { c = wood(p.yx, WD0, WD1); s.lod = 4.0; }
          else if (k == 6) { c = mix(vec3(0.5, 0.52, 0.55), vec3(0.72, 0.74, 0.76), n); s.f0 = 0.36; s.lod = 3.0; s.mn = 0.25; }
          else if (k == 7) { c *= 0.9 + 0.14 * nz2(vP.xz * 1.9 + vP.y * 1.7); s.lod = 5.0; s.mn = 0.2; }
          else if (k == 9) { c = mix(vec3(0.045, 0.16, 0.03), vec3(0.16, 0.36, 0.07), n) * (0.8 + 0.5 * nz2(vP.xz * 0.9 + vP.y * 0.7)); s.lod = 4.5; }
          else if (k == 2 || k == 12) { c *= 0.75 + 0.6 * n; s.lod = 0.8; if (vT.z > 5.0 && vT.z < 9.0) { c = vec3(0.86, 0.82, 0.73) * (1.0 - 0.75 * max(ln(vT.z - 5.5, 0.12), ln(vT.z - 8.5, 0.12))); s.lod = 4.6; } }
          else if (k == 17) { vec2 g = step(0.5, fract(vP.xz / 0.9)); c = mix(vec3(0.85, 0.82, 0.76), vec3(0.6, 0.05, 0.04), (g.x + g.y) * 0.5); s.lod = 5.0; }
          else if (k == 18) { c = mix(vec3(0.9, 0.87, 0.86), vec3(0.9, 0.62, 0.66), step(0.5, fract(vT.y / 0.5 + vT.x * 0.25))); s.lod = 4.6; s.mn = 0.3; }                          // зефір
          else if (k == 19) { c = mix(c, vec3(0.04, 0.12, 0.34), step(0.0, sin(vT.x * 2.0 + vT.y * 2.2)) * step(0.35, vT.y) * step(vT.y, 1.75)); }
          else if (k == 20) { float r = length(vP.xz); vec2 g = step(0.5, fract(vP.xz / 3.4)); c = mix(vec3(0.84, 0.81, 0.74), vec3(0.17, 0.36, 0.55), (g.x + g.y) * 0.5) * (0.92 + 0.12 * nz2(vP.xz * 0.8)); s.lod = 5.0; s.al = 1.0 - smoothstep(0.62, 0.98, vT.y / 24.0); }
          s.c = c; if (k != 20) s.al = 1.0 - smoothstep(9.0, 25.0, vT.z); }`,
    };
  })();
  LOOK.kitchen = { sun: [0.55, 0.60, -0.58], sunC: [1.0, 0.86, 0.64], fogC: 0xe9dcc6, fogL: 0xfff0cc, fog: [0.0016, -400, 0.01], shade: [0.55, 0.55, 0.62], expo: 0.86, bloom: [0.22, 0.4], skyK: 1.0, mist: [[0.80, 0.72, 0.58], [0.60, 0.50, 0.375]], wall: 1.0, ballAmb: [0.78, 0.76, 0.78], floorC: [0.66, 0.54, 0.4], glass: [0.9, 0.92, 0.95], glip: [0.95, 0.95, 0.95], stops: 1, holes: ['drain'],
    pegBody: [[[0.72, 0], [0.98, 0.2], [1, 0.5], [0.86, 0.8], [0.5, 0.97], [0, 1]], [[0.16, -0.05], [0.42, -0.02], [0.5, 0.09], [0.36, 0.04], [0.16, 0.0]]],
    peg: { c: [0.05, 0.06, 0.2], lod: 2 }, cap: { c: [0.05, 0.06, 0.2], lod: 3 }, stop: { c: [0.045, 0.055, 0.2], lod: 2.6, f0: 0.05, fs: `float n = texture2D(uNoise, vO.xz * 0.6 + vO.y * 0.2).r; col = mix(vec3(0.03, 0.03, 0.12), vec3(0.15, 0.2, 0.42), smoothstep(0.3, 0.75, n));` }, ring: { c: [0.02, 0.02, 0.07], lod: 4 },
    disc: { c: [0.8, 0.77, 0.71], lod: 0.9, f0: 0.06, fs: `float r = length(vO.xz), a = atan(vO.z, vO.x); vec3 b = vec3(0.03, 0.11, 0.33); float q = max(ln(r - uRim + 0.5, 0.26), ln(r - uRim + 0.95, 0.07)); float f = fract(a / TAU * 7.0) - 0.5; vec2 e = vec2(f * TAU / 7.0 * r, r - uRim * 0.62); float pt = length(e * vec2(1.0, 0.62)); q = max(q, 1.0 - smoothstep(0.5, 0.54, pt + 0.12 * cos(atan(e.y, e.x) * 5.0))); q = max(q, ln(r - uRim * 0.2, 0.12)); col = mix(col, b, q * 0.9); if (abs(a) < 0.08 && r > uRim * 0.2 && r < uRim - 1.0) col = mix(col, vec3(0.62, 0.08, 0.05), 0.9); col *= 1.0 - 0.13 * smoothstep(uRim - 1.6, uRim - 1.15, r) * (1.0 - smoothstep(uRim - 1.1, uRim - 0.9, r));` },
    disc3d(k, p) { const c = 0.09, L = [[0, 0.04], [p.r - c, 0.04], [p.r, 0.04 - c], [p.r - 0.5, -0.6]], g = new THREE.LatheGeometry(L.map(v => new THREE.Vector2(v[0], v[1])).reverse(), 64); g.computeVertexNormals(); const o = LOOK.kitchen.disc, m = MB3Look.propMat(Object.assign({ amb: LOOK.kitchen.ballAmb, floor: LOOK.kitchen.floorC }, o, { fs: o.fs.replace(/uRim/g, p.r.toFixed(3)) })); k.R.pts.push({ dispose() { m.dispose(); }, uniforms: { uT: {}, uH: {} } }); return k.mesh(g, m, 0); },
    toast: { c: [0.62, 0.33, 0.11], lod: 5, fs: `float n = texture2D(uNoise, vO.xy * 0.13).r * 0.6 + texture2D(uNoise, vO.xy * 0.5).g * 0.4; float e = max(abs(vO.x) / 2.5, abs(vO.y - 2.2) / 2.3); col = mix(vec3(0.74, 0.47, 0.19), vec3(0.42, 0.19, 0.055), smoothstep(0.72, 0.95, e + (n - 0.5) * 0.5)) * (0.75 + 0.5 * n);` },
    jet3d(k, p, j) {
      const m = k.map, i = p.i, o = i * 3, l = Math.hypot(m.ft[o], m.ft[o + 2]), t = [m.ft[o] / l, 0, m.ft[o + 2] / l], s = [-t[2], 0, t[0]], sh = new THREE.Shape(); sh.moveTo(-2.1, 0); sh.lineTo(2.1, 0); sh.lineTo(2.1, 3.2); sh.bezierCurveTo(3.0, 3.6, 2.7, 4.9, 1.5, 4.7); sh.bezierCurveTo(0.6, 4.9, -0.6, 4.9, -1.5, 4.7); sh.bezierCurveTo(-2.7, 4.9, -3.0, 3.6, -2.1, 3.2); sh.lineTo(-2.1, 0);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.66, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 2, curveSegments: 8 }); g.translate(0, 0, -0.33); const T = [];
      for (const e of [-1, 1]) { const x = k.mesh(g, k.prop('toast')), W = m.W[i] + 2.2; x.position.set(m.fp[o] + s[0] * e * W, p.c[1] + 0.15, m.fp[o + 2] + s[2] * e * W); x.quaternion.setFromRotationMatrix(k.basis(t, [0, 1, 0], s)); x.userData.y = x.position.y; k.R.root.add(x); T.push(x); }
      k.R.tick = () => { const J = k.R.J[j]; T.forEach((x, q) => { x.position.y = x.userData.y - 1.2 + 4.2 * J; x.rotation.z += 0; }); };
      const L = []; for (let q = 0; q < 26; q++) { const e = q % 2 ? 1 : -1, W = m.W[i] + 2.2; L.push({ p: [m.fp[o] + s[0] * e * W + t[0] * k.rnd(-2, 2), p.c[1] + 3.4, m.fp[o + 2] + s[2] * e * W + t[2] * k.rnd(-2, 2)], d: [k.rnd(-0.4, 0.4), k.rnd(2, 4), k.rnd(-0.4, 0.4)], life: k.rnd(0.9, 1.6), size: k.rnd(1.4, 2.6), j }); } k.points(L, { c: [0.95, 0.9, 0.82], a: 0.4 });
    },
    live3d(k) { k.points(k.box(260, [80, 50, 80], { d: () => [k.rnd(-0.25, 0.25), k.rnd(-0.18, 0.12), k.rnd(-0.25, 0.25)], size: [0.07, 0.15] }), { box: [80, 50, 80], c: [1.5, 1.25, 0.85], a: 0.8 }); },
  };

  // ── «Луна-парк» ── сутінки; фарбоване дерево, смугасті тенти, теплі лампочки вздовж бортів
  SURF.park = (() => {
    const N = NZ + `
      const vec3 CR = vec3(0.80, 0.70, 0.52), CH = vec3(0.46, 0.028, 0.045), TL = vec3(0.03, 0.27, 0.27), MU = vec3(0.78, 0.40, 0.05), NG = vec3(0.045, 0.05, 0.14), GD = vec3(0.72, 0.45, 0.13), BULB = vec3(1.0, 0.47, 0.13);
      vec3 paint(vec3 c, vec2 p) { float n = nz(p * 0.11) * 0.6 + nz2(p * 0.42) * 0.4; return c * (0.78 + 0.4 * n) * (1.0 - 0.45 * gridln(p.y, 1.55, 0.045)); }
      float bulbs(float x, float y, float step_, float r) { vec2 q = vec2((fract(x / step_) - 0.5) * step_, y); float id = floor(x / step_), tw = 0.72 + 0.28 * sin(uT * 4.0 - id * 1.05); float f = max(fwidth(x), 0.001); return (1.0 - smoothstep(r - f, r + f, length(q))) * tw; }`;
    return {
      in: N + `void surf(inout S s) { float a = vT.y, x = vT.x, d = vT.z - abs(a); vec2 p = vec2(x, a); int z = zone(x); s.mn = 0.2; s.lod = 3.0; s.f0 = 0.05; vec3 c;
          float wallY = abs(a);
          if (z == 0) c = mix(CR, CH, st(0.0, sin(x * 1.9)));
          else if (z == 1) { float ch = st(0.0, sin((x - abs(a) * 0.9) * 0.9)); c = mix(TL, TL * 1.9 + vec3(0.03, 0.05, 0.04), ch); c = mix(c, CR, ln(abs(a) - 3.1, 0.22)); }                                    // гірка: шеврони вперед
          else if (z == 2 || z == 3) { vec2 q = vec2(x - (uZ[1] + 26.0), a); float an = atan(q.y, q.x), r = length(q); c = mix(CR, MU, st(0.0, sin(an * 12.0))); c = mix(c, CH, ln(r - 9.6, 0.5)); if (z == 3 && x > uZ[2] + 14.0) c = mix(CR, CH, st(0.0, sin(a * 2.4))); }
          else if (z == 4) c = mix(TL, CR, st(0.0, sin(a * 2.2 + 0.35 * sin(x * 0.5))));
          else if (z == 5) c = mix(CR, CH, st(0.0, sin(x * 0.8 + a * 0.8)));
          else if (z == 6) { c = mix(MU, CR, st(0.0, sin(x * 0.9))); }
          else if (z == 7) { vec2 q = floor(vec2(x + a, x - a) / 3.1); c = mix(CR, TL * 1.7, mod(q.x + q.y, 2.0)); }
          else if (z == 8) { vec2 q = floor(p / 1.6); c = mix(CR * 0.95, NG * 0.7, mod(q.x + q.y, 2.0)); s.lod = 1.4; s.f0 = 0.07; }
          else if (z == 9) { float w = st(0.0, sin(a * 1.75)); c = mix(CH, MU, w); }
          else { vec2 q = floor(p / 1.25); c = mix(CR, CH, mod(q.x + q.y, 2.0)); }
          s.c = paint(c, p);
          float hw = vT.z, b = 0.0; if (z != 6 && d < 1.3) { b = bulbs(x, d - 0.62, 1.15, 0.15); s.c = mix(s.c, NG, ln(d - 0.62, 0.62) * 0.9); s.c = mix(s.c, vec3(0.0), b); }
          s.e = BULB * b * 1.9; float j = 0.0; for (int i = 0; i < 10; i++) j = max(j, ln(x - uZ[i], 0.2)); s.c = mix(s.c, GD * 0.6, j); }`,
      lip: N + `void surf(inout S s) { int z = zone(vT.x); s.c = (z == 1 || z == 7 ? CR : z == 5 || z == 9 ? MU : z == 4 ? CR : z == 8 ? GD : CH * 1.2) * (0.85 + 0.25 * nz(vP.xz * 0.2)); s.lod = 1.6; s.f0 = 0.06; }`,
      out: N + `void surf(inout S s) { int z = zone(vT.x); vec2 p = vT.xy; vec3 c = z == 1 ? CH : z == 4 || z == 9 ? TL : z == 5 || z == 7 ? NG * 1.6 : CH; float sc = abs(sin(p.x * 1.36)); c = mix(CR, c, st(0.62 - 0.5 * sc, abs(p.y) * 0.8)); s.c = c * (0.8 + 0.35 * nz(p * 0.13)); s.lod = 3.4; s.f0 = 0.045; }`,
      metal: N + `void surf(inout S s) { s.c = GD; s.f0 = 0.3; s.lod = 2.0; }`,
      gate: N + `uniform float uGate; void surf(inout S s) { s.c = mix(CR, CH, st(0.0, sin((vT.x + vT.y) * 2.4))); s.lod = 3.0; s.al = uGate; }`,
      bowl: N + `void surf(inout S s) { float a = vT.x / 22.0, w = st(0.0, sin(a * 24.0)); s.c = mix(CR, CH, w) * (0.82 + 0.3 * nz(vP.xz * 0.07)); float r = max(ln(vT.y - 6.2, 0.24), ln(vT.y - 1.2, 0.2)); s.c = mix(s.c, GD, r); s.lod = 4.0; s.f0 = 0.04; }`,
      bulb: N + `void surf(inout S s) { float tw = 0.7 + 0.3 * sin(uT * 3.2 + dot(floor(vP * 0.9), vec3(1.7, 2.3, 3.1))); s.c = vec3(0.1, 0.05, 0.02); s.e = vec3(1.0, 0.5, 0.12) * 1.45 * tw; s.lod = 3.0; }`,
      // дно кошика: мішень для кілець
      finish: N + `void surf(inout S s) { vec2 p = vP.xz; float r = vT.y, an = vT.x / 9.5, k = mod(floor(r / 1.6), 2.0); vec3 c = mix(CR, CH, k); c = mix(MU, c, st(1.6, r)); c = mix(c, GD, ln(r - 1.6, 0.2)); s.c = paint(c, vec2(p.x, p.y)); s.lod = 2.6; }`,
      thing: N + `const vec3 PAL[12] = vec3[12](CR, CH, TL, MU, NG, vec3(0.30, 0.15, 0.065), GD, CH, TL, MU, vec3(1.0, 0.64, 0.34), CH);
        void surf(inout S s) { int k = int(vT.w - 19.5); vec3 c = PAL[k]; s.lod = 2.4; s.f0 = 0.05; float n = nz(vP.xz * 0.12 + vP.y * 0.07);
          if (k == 0 || k == 5) { c *= 0.75 + 0.4 * n; s.lod = 3.6; }
          else if (k == 1 || k == 2 || k == 3) { s.lod = 1.3; }
          else if (k == 6) { s.f0 = 0.35; s.lod = 1.8; }
          else if (k == 7 || k == 8 || k == 9) { float a = vT.x; c = mix(CR, c, st(0.0, sin(a * 1.75))) * (0.85 + 0.25 * n); s.lod = 4.5; s.mn = 0.18; }     // тент: смуги від верхівки
          else if (k == 10) { c *= 0.72 + 0.5 * nz2(vP.xz * 0.9 + vP.y * 0.8); s.lod = 5.0; s.mn = 0.5; }
          else if (k == 11) { float r = length(vT.xy), an = atan(vT.y, vT.x); c = mix(CR, CH, st(0.0, sin(an * 3.0 + r * 4.2))); s.lod = 0.9; }                       // льодяник
          s.c = c; if (k >= 7 && k <= 9) s.e = c * vec3(0.34, 0.2, 0.1) * smoothstep(9.0, 1.0, vT.z) * 0.9; s.al = 1.0 - smoothstep(9.0, 26.0, vT.z); }`,
    };
  })();
  const CUP = ['vec3(0.46, 0.028, 0.045)', 'vec3(0.03, 0.27, 0.27)', 'vec3(0.78, 0.40, 0.05)'], DISCP = `float r = length(vO.xz), a = atan(vO.z, vO.x); vec3 CR = vec3(0.80, 0.70, 0.52), CH = vec3(0.46, 0.028, 0.045), MU = vec3(0.78, 0.40, 0.05), GD = vec3(0.72, 0.45, 0.13);`;
  LOOK.park = { sun: [-0.62, 0.42, -0.55], sunC: [1.0, 0.60, 0.44], fogC: 0x3a3358, fogL: 0xc86a58, fog: [0.0013, -400, 0.01], shade: [0.36, 0.36, 0.6], expo: 1.12, bloom: [0.42, 0.5], skyK: 1.0, mist: [[0.30, 0.13, 0.20], [0.055, 0.045, 0.13]], wall: 1.0, ballAmb: [1.0, 0.9, 1.05], floorC: [0.55, 0.42, 0.34], glass: [0.9, 0.8, 0.85], glip: [1.0, 0.75, 0.5], stops: 1, pegSeg: 6, holes: ['barrel', 'ship', 'cups', 'carousel', 'last'],
    peg: { c: [0.4, 0.4, 0.45], lod: 1 }, cap: { c: [0.7, 0.45, 0.13], lod: 2 }, stop: { c: [0.16, 0.17, 0.24], lod: 0.6, f0: 0.62 }, ring: { c: [0.5, 0.25, 0.08], e: [1.5, 0.72, 0.2], lod: 2 },
    disc: { c: [0.8, 0.7, 0.52], lod: 2.4, f0: 0.05, fs: DISCP + `float n = texture2D(uNoise, vO.xz * 0.13).r; col = mix(CR, CH, st(0.0, sin(a * 12.0))); col = mix(col, MU, max(st(uRim - 1.5, r) * (1.0 - st(uRim - 0.75, r)), 1.0 - st(3.6, r))); col *= 0.78 + 0.4 * n; col = mix(col, GD, max(ln(r - uRim + 0.12, 0.24), ln(r - uRim + 1.5, 0.12))); vec2 q = vec2((fract(a / TAU * 40.0) - 0.5) * TAU / 40.0 * r, r - uRim + 1.1); float b = 1.0 - smoothstep(0.17, 0.21, length(q)); em += vec3(1.0, 0.56, 0.2) * 2.4 * b * (0.6 + 0.4 * sin(uT * 5.0 + floor(a / TAU * 40.0) * 1.57));` },
    saucer: { c: [0.8, 0.7, 0.52], lod: 1.0, f0: 0.06, fs: DISCP + `vec3 K = vO.y > -9.0 ? uTint : CH; col = mix(CR, K, max(max(ln(r - uRim + 0.3, 0.32), ln(r - uRim + 0.85, 0.1)), st(0.55, sin(a * 8.0)) * st(1.45, r) * (1.0 - st(uRim - 1.0, r))));` },
    disc3d(k, p) { const c = 0.09, L = [[0, 0.04], [p.r - c, 0.04], [p.r, 0.04 - c], [p.r - 0.4, -0.6]], g = new THREE.LatheGeometry(L.map(v => new THREE.Vector2(v[0], v[1])).reverse(), 72); g.computeVertexNormals(); const o = p.r > 5 ? LOOK.park.disc : LOOK.park.saucer, m = MB3Look.propMat(Object.assign({ amb: LOOK.park.ballAmb, floor: LOOK.park.floorC }, o, { fs: o.fs.replace(/uRim/g, p.r.toFixed(3)).replace(/uTint/g, CUP[p.i % 3]) })); k.R.pts.push({ dispose() { m.dispose(); }, uniforms: { uT: {}, uH: {} } }); return k.mesh(g, m, 0); },
    gold: { c: [0.72, 0.45, 0.13], f0: 0.4, lod: 1.6 }, cream: { c: [0.8, 0.72, 0.56], lod: 1.6, f0: 0.05 }, tea: { c: [0.16, 0.05, 0.015], lod: 0.6 }, lamp: { c: [0.2, 0.1, 0.03], e: [2.6, 1.45, 0.52], lod: 3 },
    horse: { c: [0.82, 0.75, 0.62], lod: 1.4, f0: 0.05, fs: `if (vO.y > 0.72 && vO.y < 1.12 && abs(vO.x) < 0.3) col = vec3(0.46, 0.028, 0.045); if (vO.x > 0.36 && vO.y > 0.95 && vO.x - vO.y * 0.5 < 0.02) col = vec3(0.72, 0.4, 0.06); if (vO.y < 0.13) col = vec3(0.12, 0.06, 0.03);` },
    core: { c: [0.8, 0.7, 0.52], lod: 2.4, fs: `float a = atan(vO.z, vO.x); col = mix(vec3(0.46, 0.028, 0.045), vec3(0.80, 0.70, 0.52), st(0.0, sin(a * 12.0)));` },
    cup0: { c: [0.8, 0.7, 0.52], lod: 0.9, f0: 0.06, fs: `float a = atan(vO.z, vO.x); col = mix(vec3(0.46, 0.028, 0.045), vec3(0.8, 0.7, 0.52), max(st(0.0, sin(a * 7.0)) * step(vO.y, 0.92), ln(vO.y - 0.98, 0.1)));` },
    cup1: { c: [0.8, 0.7, 0.52], lod: 0.9, f0: 0.06, fs: `float a = atan(vO.z, vO.x); col = mix(vec3(0.03, 0.27, 0.27), vec3(0.8, 0.7, 0.52), max(st(0.0, sin(a * 7.0)) * step(vO.y, 0.92), ln(vO.y - 0.98, 0.1)));` },
    cup2: { c: [0.8, 0.7, 0.52], lod: 0.9, f0: 0.06, fs: `float a = atan(vO.z, vO.x); col = mix(vec3(0.78, 0.40, 0.05), vec3(0.8, 0.7, 0.52), max(st(0.0, sin(a * 7.0)) * step(vO.y, 0.92), ln(vO.y - 0.98, 0.1)));` },
    // осердя каруселі з кіньми та чашки
    bump3d(k, p) {
      const G = new THREE.Group(), add = (g, mat, sh) => { const x = k.mesh(g, k.prop(mat), sh); G.add(x); return x; }, L = (a, n) => { const g = new THREE.LatheGeometry(a.map(v => new THREE.Vector2(v[0], v[1])), n || 32); g.computeVertexNormals(); return g; };
      if (p.r < 2) { const r = p.r; add(L([[0.35, 0.02], [r * 0.62, 0.1], [r * 0.9, 0.55], [r, 1.1], [r, p.h], [r - 0.12, p.h + 0.03], [r - 0.16, 1.05], [0.01, 1.0]]), 'cup' + p.i % 3); const t = add(new THREE.CircleGeometry(r - 0.15, 28), 'tea', 0); t.rotation.x = -Math.PI / 2; t.position.y = 1.08; const h = add(new THREE.TorusGeometry(0.34, 0.1, 8, 18, Math.PI * 1.15), 'gold'); h.rotation.z = -Math.PI * 0.55; h.position.set(r - 0.02, 0.72, 0); return G; }
      add(L([[2.75, 0], [2.8, 0.06], [2.8, 0.3], [2.6, 0.38], [0.01, 0.38]], 48), 'core'); add(L([[1.0, 0.3], [1.0, 2.7], [1.35, 2.9], [0.01, 2.95]], 24), 'core'); add(L([[2.75, 2.75], [2.8, 3.05], [1.3, 3.75], [0.05, 4.2]], 48), 'core'); const tp = add(new THREE.SphereGeometry(0.22, 14, 10), 'gold'); tp.position.y = 4.3;
      const S = new THREE.Shape([[-0.62, 0.02], [-0.5, 0.02], [-0.42, 0.42], [-0.3, 0.6], [0.12, 0.6], [0.3, 0.42], [0.5, 0.2], [0.58, 0.26], [0.42, 0.56], [0.38, 0.8], [0.5, 1.02], [0.72, 1.16], [0.84, 1.08], [0.9, 1.18], [0.7, 1.4], [0.56, 1.52], [0.5, 1.42], [0.36, 1.36], [0.22, 1.1], [0.1, 1.0], [-0.3, 1.02], [-0.5, 0.98], [-0.78, 0.7], [-0.86, 0.34], [-0.74, 0.44], [-0.62, 0.72], [-0.56, 0.5]].map(v => new THREE.Vector2(...v)));
      const hg = new THREE.ExtrudeGeometry(S, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 }); hg.translate(0, 0, -0.1);
      G.horses = []; for (let q = 0; q < 6; q++) { const a = q * Math.PI / 3, g = new THREE.Group(), r = 2.3; g.position.set(Math.cos(a) * r, 0, -Math.sin(a) * r); g.rotation.y = a + Math.PI / 2; const h = k.mesh(hg, k.prop('horse')), pl = k.mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.5, 6), k.prop('gold')); pl.position.y = 1.55; g.add(h, pl); G.add(g); G.horses.push(h); }
      const bg = new THREE.SphereGeometry(0.1, 8, 6), im = new THREE.InstancedMesh(bg, k.prop('lamp'), 24), M = new THREE.Matrix4(); for (let q = 0; q < 24; q++) { const a = q / 24 * 2 * Math.PI; im.setMatrixAt(q, M.makeTranslation(Math.cos(a) * 2.84, 2.95, Math.sin(a) * 2.84)); } G.add(im); k.R.horses = G.horses; return G;
    },
    // корабель-маятник: дерев'яний корпус уздовж дороги, гойдається поперек
    hull: { c: [0.46, 0.028, 0.045], lod: 1.8, f0: 0.05, fs: `float h = vO.y - uKeel(vO.z); col = vec3(0.46, 0.028, 0.045); col = mix(col, vec3(0.80, 0.70, 0.52), max(ln(h - 1.35, 0.24), ln(h - 0.75, 0.1))); if (h > 1.75) col = vec3(0.72, 0.45, 0.13); col *= 1.0 - 0.35 * gridln(h, 0.42, 0.03); float b = 1.0 - smoothstep(0.09, 0.12, length(vec2((fract(vO.z / 0.7) - 0.5) * 0.7, h - 1.06))); em += vec3(1.0, 0.56, 0.2) * 2.2 * b;` },
    deck: { c: [0.30, 0.15, 0.065], lod: 4 },
    swing3d(k, p) {
      const G = new THREE.Group(), Z = p.hl + p.r + 0.1, R = p.r, N = 40, M = 14, P = [], I = [], keel = z => -p.L - R + 1.5 * Math.pow(Math.abs(z) / Z, 3.2), half = z => R * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z) / Z, 2.6)), 0.5) + 0.02;
      for (let i = 0; i <= N; i++) { const z = (i / N * 2 - 1) * Z, w = half(z), y = keel(z); for (let j = 0; j <= M; j++) { const a = (j / M - 0.5) * Math.PI, e = Math.sin(a), h = 1 - Math.cos(a); P.push(e * w, y + (Math.abs(e) > 0.98 ? 2.0 : h * 1.5 * Math.min(1, w)) , z); if (i && j) { const c = i * (M + 1) + j; I.push(c, c - M - 2, c - 1, c, c - M - 1, c - M - 2); } } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const hm = MB3Look.propMat(Object.assign({ amb: LOOK.park.ballAmb, floor: LOOK.park.floorC }, LOOK.park.hull, { fs: LOOK.park.hull.fs.replace('uKeel(vO.z)', `(${(-p.L - R).toFixed(3)} + 1.5 * pow(abs(vO.z) / ${Z.toFixed(3)}, 3.2))`) })); hm.side = THREE.DoubleSide; k.R.pts.push({ dispose() { hm.dispose(); }, uniforms: { uT: {}, uH: {} } }); G.add(k.mesh(g, hm));
      const D = [], J = []; for (let i = 0; i <= N; i++) { const z = (i / N * 2 - 1) * Z, w = half(z) * 0.97; for (const e of [-1, 1]) D.push(e * w, keel(z) + 1.55, z); if (i) { const c = i * 2; J.push(c - 2, c, c - 1, c - 1, c, c + 1); } } const d = new THREE.BufferGeometry(); d.setAttribute('position', new THREE.Float32BufferAttribute(D, 3)); d.setIndex(J); d.computeVertexNormals(); if (d.attributes.normal.getY(20) < 0) { for (let i = 0; i < J.length; i += 3) { const w = J[i]; J[i] = J[i + 1]; J[i + 1] = w; } d.setIndex(J); d.computeVertexNormals(); } G.add(k.mesh(d, k.prop('deck')));
      for (let q = -2; q <= 2; q++) { const s = k.mesh(new THREE.BoxGeometry(2 * half(q * 1.3) * 0.9, 0.12, 0.4), k.prop('cream')); s.position.set(0, keel(q * 1.3) + 1.85, q * 1.3); G.add(s); }
      for (const e of [-1, 1]) { const z = e * p.hl * 0.92, y = keel(z) + 1.8; for (const s of [-1, 1]) { const a = k.V(s * half(z) * 0.95, y, z), b = k.V(0, 0, z * 0.55), l = a.distanceTo(b), c = k.mesh(new THREE.CylinderGeometry(0.08, 0.08, l, 8), k.prop('gold')); c.position.copy(a).add(b).multiplyScalar(0.5); c.quaternion.setFromUnitVectors(k.V(0, 1, 0), b.clone().sub(a).normalize()); G.add(c); } const f = k.mesh(new THREE.SphereGeometry(0.34, 16, 12), k.prop('gold')); f.position.set(0, keel(e * Z) + 2.15, e * (Z - 0.05)); G.add(f); }
      return G;
    },
    // бочка: дальня половина — фарбована зсередини, ближня до камери — скляна зі смугами-ребрами
    drum: { c: [0.8, 0.7, 0.52], lod: 2.4, f0: 0.05, fs: `float a = atan(vO.y, vO.x), k = fract(a / TAU * 5.0 + vO.z * 0.075); col = k < 0.34 ? vec3(0.46, 0.028, 0.045) : k < 0.67 ? vec3(0.80, 0.70, 0.52) : vec3(0.03, 0.27, 0.27); col *= 0.42 + 0.2 * texture2D(uNoise, vec2(a * 0.5, vO.z * 0.1)).r; float e = 0.0; e = max(e, gridln(k - 0.003, 0.3333, 0.035)); vec2 q = vec2((fract(vO.z / 1.3) - 0.5) * 1.3, (fract((a / TAU * 5.0 + vO.z * 0.075) * 3.0 + 0.5) - 0.5) / 15.0 * TAU * 3.7); col = mix(col, vec3(0.72, 0.45, 0.13), e * 0.8); em += vec3(1.0, 0.56, 0.2) * 1.8 * (1.0 - smoothstep(0.1, 0.14, length(q)));` },
    roll3d(k, p) {
      const m = k.map, i = Math.round((p.a + p.b) / 2), W = m.W[i], L = (p.b - p.a + 2) * m.ds, G = new THREE.Group(), g = new THREE.CylinderGeometry(W - 0.05, W - 0.05, L, 72, 1, true); g.rotateX(Math.PI / 2); const n = g.attributes.normal, I = g.index.array; for (let q = 0; q < n.count; q++) n.setXYZ(q, -n.getX(q), -n.getY(q), -n.getZ(q)); for (let q = 0; q < I.length; q += 3) { const w = I[q]; I[q] = I[q + 1]; I[q + 1] = w; }
      G.add(k.mesh(g, k.prop('drum'), 0)); const s = new THREE.CylinderGeometry(W + 0.1, W + 0.1, L, 64, 1, true); s.rotateX(Math.PI / 2); const gm = new THREE.MeshBasicMaterial({ color: 0xffd9b8, transparent: true, opacity: 0.05, depthWrite: false }); k.R.pts.push({ dispose() { gm.dispose(); }, uniforms: { uT: {}, uH: {} } }); const gl = k.mesh(s, gm, 0); gl.renderOrder = 5; G.add(gl);
      for (let q = 0; q < 5; q++) { const a = q / 5 * 2 * Math.PI, x = k.mesh(new THREE.BoxGeometry(0.1, 0.1, L), k.prop('gold'), 0); x.position.set(Math.cos(a) * (W + 0.14), Math.sin(a) * (W + 0.14), 0); G.add(x); } return G;
    },
    live3d(k) {
      // оглядове колесо за карусельним майданчиком
      const G = new THREE.Group(), R = 17, m = k.map, c = [104, m.fp[m.raw.parts.ship[0] * 3 + 1] + 7, 100], W = new THREE.Group(); G.position.set(...c); G.rotation.y = -0.25; G.add(W); const M = new THREE.Matrix4(), Q = new THREE.Quaternion();
      for (const e of [-1.3, 1.3]) { for (const r of [R, R * 0.72]) { const t = k.mesh(new THREE.TorusGeometry(r, 0.16, 6, 72), k.prop('cream'), 0); t.rotation.y = Math.PI / 2; t.position.x = e; W.add(t); } }
      const sp = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.09, R, 6), k.prop('cream'), 24); for (let q = 0; q < 24; q++) { const a = (q >> 1) / 12 * 2 * Math.PI, e = q % 2 ? 1.3 : -1.3; Q.setFromAxisAngle(k.V(1, 0, 0), a); M.compose(k.V(e, Math.cos(a) * R / 2, Math.sin(a) * R / 2), Q, k.V(1, 1, 1)); sp.setMatrixAt(q, M); } sp.frustumCulled = false; W.add(sp);
      const lb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 8, 6), k.prop('lamp'), 144); for (let q = 0; q < 144; q++) { let r = R + 0.1, a = q / 72 * 2 * Math.PI; if (q >= 72) { const s = q - 72; a = Math.floor(s / 6) / 12 * 2 * Math.PI; r = R * (0.2 + 0.13 * (s % 6)); } lb.setMatrixAt(q, M.makeTranslation(-1.5, Math.cos(a) * r, Math.sin(a) * r)); } lb.frustumCulled = false; W.add(lb);
      const cab = []; for (let q = 0; q < 12; q++) { const g = new THREE.Group(), a = (q + 0.5) / 12 * 2 * Math.PI, b = k.mesh(new THREE.LatheGeometry([[0.05, -2.6], [0.9, -2.5], [1.15, -1.7], [1.1, -1.5]].map(v => new THREE.Vector2(...v)), 18), k.prop('cup' + q % 3), 0), t = k.mesh(new THREE.ConeGeometry(1.3, 0.7, 18), k.prop('cup' + q % 3), 0); t.position.y = -0.25; g.position.set(0, Math.cos(a) * R, Math.sin(a) * R); const s = k.mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), k.prop('gold'), 0); s.position.y = -1.1; g.add(b, t, s); W.add(g); cab.push(g); }
      for (const e of [-1, 1]) for (const g of [-1, 1]) { const a = k.V(e * 2.2, 0, 0), b = k.V(e * 3.4, -34, g * 13), l = a.distanceTo(b), x = k.mesh(new THREE.CylinderGeometry(0.28, 0.28, l, 8), k.prop('cream'), 0); x.position.copy(a).add(b).multiplyScalar(0.5); x.quaternion.setFromUnitVectors(k.V(0, 1, 0), a.clone().sub(b).normalize()); G.add(x); } const ax = k.mesh(new THREE.CylinderGeometry(0.9, 0.9, 4.8, 18), k.prop('gold'), 0); ax.rotation.z = Math.PI / 2; G.add(ax); k.R.root.add(G);
      k.R.tick = () => { W.rotation.x = k.R.t * 0.1; for (const g of cab) g.rotation.x = -W.rotation.x; if (k.R.horses) k.R.horses.forEach((h, q) => { h.position.y = 0.52 + 0.24 * Math.sin(k.R.t * 2.6 + q * 2.1); }); };
      k.points(k.box(150, [80, 50, 80], { d: () => [k.rnd(-0.3, 0.3), k.rnd(0.1, 0.4), k.rnd(-0.3, 0.3)], size: [0.08, 0.17] }), { box: [80, 50, 80], c: [1.5, 0.85, 0.35], a: 0.7, add: 1 });
    },
  };
})();
