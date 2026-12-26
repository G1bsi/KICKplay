/* Шарики 3 — рухоме на нових картах: диски, маятники, барабани, пара гейзерів, іскри, лампочки.
   Кути й потужність беруться з тих самих формул, що й у фізиці (mb2-core.js, liveStep), тож показ не розходиться з рухом. */
(function () {
  const V = (x, y, z) => new THREE.Vector3(x, y, z); let R = null;
  // частинки: усе рахує вершинний шейдер (місце = початок + напрям·час), процесор не чіпає жодної
  const PV = `attribute vec3 dir; attribute vec4 par; uniform float uT, uH; uniform float uJ[8]; uniform vec3 uCam, uBox; varying float vA; varying float vR; varying float vL;
    void main() { float k = fract(uT / par.x + par.y); vec3 p = position + dir * k * par.x; vL = k; vR = par.y * 40.0;
      #ifdef BOXED
        p = position + dir * uT + 0.8 * vec3(sin(uT * 0.7 + par.y * 9.0), 0.0, cos(uT * 0.6 + par.y * 7.0)); p = mod(p - uCam, uBox) - uBox * 0.5 + uCam; vA = 0.55 + 0.45 * sin(uT * 3.0 + par.y * 40.0); float sz = par.z;
      #else
        p.x += sin(k * 3.0 + par.y * 20.0) * k * par.z * 0.5; p.y -= dir.y * par.x * k * k * 0.4; int j = int(par.w); vA = smoothstep(0.0, 0.12, k) * (1.0 - k) * (j < 0 ? 1.0 : uJ[j]); float sz = par.z * (0.45 + 1.3 * k);
      #endif
      vec4 m = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = min(uH * sz / max(0.1, -m.z), 420.0); vA *= smoothstep(1.5, 5.0, -m.z); if (vA < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`;
  const PF = `uniform vec3 uC; uniform float uA; varying float vA, vR, vL; uniform sampler2D uNoise;
    void main() { vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0, a = max(0.0, 1.0 - r); 
      #ifdef BOXED
        a = a * a;
      #else
        float n = texture2D(uNoise, gl_PointCoord * 0.16 + vec2(vR, vR * 0.7 + vL * 0.05)).r; a = smoothstep(0.0, 0.75, a) * smoothstep(0.28, 0.75, n + a * 0.25);
      #endif
      gl_FragColor = vec4(uC, a * vA * uA);
      #include <colorspace_fragment>
    }`;
  function points(list, o) {
    const n = list.length, g = new THREE.BufferGeometry(), P = new Float32Array(n * 3), D = new Float32Array(n * 3), A = new Float32Array(n * 4);
    list.forEach((e, i) => { P.set(e.p, i * 3); D.set(e.d, i * 3); A.set([e.life || 1, Math.random(), e.size, e.j == null ? -1 : e.j], i * 4); });
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('dir', new THREE.BufferAttribute(D, 3)); g.setAttribute('par', new THREE.BufferAttribute(A, 4));
    const U = MB3Look.base().U, m = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uH: { value: 900 }, uJ: { value: R.J }, uCam: U.uCam, uNoise: U.uNoise, uBox: { value: V(...(o.box || [1, 1, 1])) }, uC: { value: V(...o.c) }, uA: { value: o.a == null ? 1 : o.a } }, defines: o.box ? { BOXED: 1 } : {}, vertexShader: PV, fragmentShader: PF, transparent: true, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending });
    const x = new THREE.Points(g, m); x.frustumCulled = false; x.renderOrder = o.order || 6; R.root.add(x); R.pts.push(m); return x;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const basis = (x, y, z) => new THREE.Matrix4().makeBasis(V(...x), V(...y), V(...z)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
  const mesh = (geo, mat, sh) => { const m = new THREE.Mesh(geo, mat); m.castShadow = sh !== 0; m.receiveShadow = true; return m; };
  const box = (points, box, o) => { const L = []; for (let i = 0; i < points; i++) L.push({ p: box.map(b => Math.random() * b), d: o.d(), size: rnd(...o.size), life: 1 }); return L; };

  function build(G, id, map, prop) {
    if (R) { G.scene.remove(R.root); R.root.traverse(o => { if (o.geometry) o.geometry.dispose(); }); R.pts.forEach(m => m.dispose()); }
    R = { id, root: new THREE.Group(), J: new Float32Array(8), pts: [], discs: [], bumps: [], swings: [], rolls: [], t: 0, L: map.live, own: !!MB3Look.LOOK[id].bump3d }; G.scene.add(R.root);
    const look = MB3Look.LOOK[id], kit = { R, G, map, prop, mesh, points, box, rnd, basis, cross, nrm, V };
    let jn = 0; map.live.forEach((p, q) => {
      if (p.k === 'disc') { const g = new THREE.Group(), e = nrm(cross(Math.abs(p.u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], p.u)), z = cross(e, p.u); g.position.set(...p.c); const base = basis(e, p.u, z), in1 = (look.disc3d || disc3d)(kit, p, q); g.add(in1); g.quaternion.setFromRotationMatrix(base); R.root.add(g); R.discs.push({ o: in1, q }); }
      if (p.k === 'bump') { const o = p.i * 3, e = [map.fr[o], map.fr[o + 1], map.fr[o + 2]], g = new THREE.Group(); g.position.set(...p.c); g.quaternion.setFromRotationMatrix(basis(e, p.u, cross(e, p.u))); const x = (look.bump3d || bump3d)(kit, p); g.add(x); if (x.base) g.add(x.base); R.root.add(g); R.bumps.push({ o: x, q }); }
      if (p.k === 'swing' && look.swing3d) { const g = new THREE.Group(); g.position.set(...p.c); g.quaternion.setFromRotationMatrix(basis(p.d, p.u, cross(p.d, p.u))); const o = look.swing3d(kit, p, q); g.add(o); R.root.add(g); R.swings.push({ o, p }); }
      if (p.k === 'roll' && look.roll3d) { const o = look.roll3d(kit, p, q); if (o) { const i = Math.round((p.a + p.b) / 2) * 3, f = k => [map[k][i], map[k][i + 1], map[k][i + 2]], g = new THREE.Group(), W = map.W[i / 3], c = f('fp'), u = f('fu'); g.position.set(c[0] + u[0] * W, c[1] + u[1] * W, c[2] + u[2] * W); g.quaternion.setFromRotationMatrix(basis(f('fr'), u, cross(f('fr'), u))); g.add(o); R.root.add(g); R.rolls.push({ o, q }); } }
      if (p.k === 'jet') { p.jn = jn++; if (look.jet3d) look.jet3d(kit, p, p.jn); }
    });
    if (look.live3d) look.live3d(kit);
  }
  function disc3d(k, p) { const c = 0.07, L = [[0, 0.03], [p.r - c, 0.03], [p.r, 0.03 - c], [p.r, -0.5]], g = new THREE.LatheGeometry(L.map(v => new THREE.Vector2(v[0], v[1])).reverse(), 56); g.computeVertexNormals(); return k.mesh(g, k.prop('disc'), 0); }
  // коло на підлозі, що лягає за вигином траси (у власних осях пристрою)
  function onFloor(map, p, r0, r1, h) {
    const N = 64, M = 4, P = [], I = [], o = p.i * 3, e = [map.fr[o], map.fr[o + 1], map.fr[o + 2]], inv = new THREE.Matrix4().makeBasis(V(...e), V(...p.u), V(...cross(e, p.u))).setPosition(...p.c).invert(), v = V(), c = V(...p.c), x0 = c.clone().sub(V(map.fp[o], map.fp[o + 1], map.fp[o + 2])).dot(V(...e));
    for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) { const a = i / N * 2 * Math.PI, r = r0 + (r1 - r0) * j / M, x = x0 + r * Math.cos(a), f = p.i + r * Math.sin(a) / map.ds, q = Math.floor(f), t = f - q, A = q * 3, B = A + 3, k = (n, z) => map[n][A + z] * (1 - t) + map[n][B + z] * t; v.set(...[0, 1, 2].map(z => k('fp', z) + k('fr', z) * x + k('fu', z) * h)).applyMatrix4(inv); P.push(v.x, v.y, v.z); if (j && i) { const w = j * (N + 1) + i; I.push(w, w - N - 2, w - 1, w, w - N - 1, w - N - 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const n = g.attributes.normal; if (n.getY(0) < 0) { for (let i = 0; i < I.length; i += 3) { const w = I[i]; I[i] = I[i + 1]; I[i + 1] = w; } g.setIndex(I); g.computeVertexNormals(); } return g;
  }
  // обертовий відбійник: пелюстковий барабан рівно за обрисом фізики, лампа зверху, коло на підлозі
  function bump3d(k, p) {
    const sh = new THREE.Shape(), N = 72; for (let i = 0; i <= N; i++) { const a = i / N * 2 * Math.PI, r = p.r - 0.06 + p.a * Math.cos(p.n * a); sh[i ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a)); }
    const g = new THREE.ExtrudeGeometry(sh, { depth: p.h - 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 3, curveSegments: 1 }); g.rotateX(-Math.PI / 2); g.translate(0, 0.02, 0);
    const m = k.mesh(g, k.prop('bumpBody')), lamp = k.mesh(new THREE.SphereGeometry(0.5, 24, 10, 0, 6.2832, 0, 1.5708), k.prop('bumpLamp'), 0); lamp.position.y = p.h; m.add(lamp);
    m.base = k.mesh(onFloor(k.map, p, 1.2, p.r + p.a + 0.6, 0.05), k.prop('bumpBase'), 0); return m;
  }
  function update(G, S, dt, t) {
    if (!R || !S || R.L !== S.map.live) return; R.t += dt; t = Math.max(0, t);
    for (const d of R.discs) d.o.rotation.y = S.liveW[d.q] * t;
    for (const b of R.bumps) { const h = Math.max(0, 1 - (t - S.liveHit[b.q]) / 0.28), e = 1 + 0.12 * h * h; b.o.rotation.y = S.liveW[b.q] * t; b.o.scale.set(e, 1, e); if (!R.own) b.o.children[0].scale.setScalar(1 + 0.5 * h); }
    for (const s of R.swings) s.o.rotation.z = MB2Core.swingAt(s.p, t);
    for (const r of R.rolls) r.o.rotation.z = S.liveW[r.q] * t;
    R.L.forEach((p, q) => { if (p.k !== 'jet') return; const on = S.gateOpen ? MB2Core.jetOn(S, q, t) : 0, w = on > 0 ? 1 : 0; R.J[p.jn] += (w - R.J[p.jn]) * (1 - Math.exp(-dt * (w ? 26 : 2.4))); });
    for (const m of R.pts) { m.uniforms.uT.value = R.t; m.uniforms.uH.value = G.renderer.domElement.height * 0.9; }
    if (R.tick) R.tick(dt, t);
  }
  window.MB3Live = { build, update, get state() { return R; } };
})();
