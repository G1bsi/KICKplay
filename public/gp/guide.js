/* ══════════════════════════════════════════════════════════════
   guide.js — підказка траєкторії на асфальті: стрілки гоночної лінії попереду машини. Зелено — газ, жовто — досить, червоно — гальмуй.
   Колір рахуємо з власної швидкості: чи встигне машина скинути зайве до того місця (D.line — ідеальна лінія й швидкість на ній).

   createGuide({ T, D, stage }) → { update(car | null, dt), destroy() }
   ══════════════════════════════════════════════════════════════ */
const HEAD = 'precision highp float; precision highp int;\n';                      // glsl.js сюди не тягнемо: він чекає на THREE, а сторінка вантажить його пізніше
const N = 34, STEP = 4, FIRST = 9;                                             // стрілок, метрів між ними, перша попереду носа
export function createGuide({ T, D, stage }) {
  const T3 = window.THREE, LD = D.line.d, LV = D.line.v, g = new T3.InstancedBufferGeometry(), w = 0.62, t = 0.55, h = 0.5;
  g.setAttribute('position', new T3.BufferAttribute(new Float32Array([-w, 0, 0, 0, h, 0, -w, t, 0, 0, h + t, 0, w, 0, 0, w, t, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3, 1, 4, 3, 3, 4, 5]);
  const A = new T3.InstancedBufferAttribute(new Float32Array(N * 4), 4), B = new T3.InstancedBufferAttribute(new Float32Array(N * 2), 2); A.setUsage(T3.DynamicDrawUsage); B.setUsage(T3.DynamicDrawUsage); g.setAttribute('aP', A); g.setAttribute('aC', B); g.instanceCount = 0;
  const m = new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, transparent: true, depthWrite: false, side: T3.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    vertexShader: HEAD + `uniform mat4 viewMatrix, projectionMatrix; in vec3 position; in vec4 aP; in vec2 aC; out vec4 vC; void main() { float s = sin(aP.z), c = cos(aP.z); vec2 p = position.xy; vec3 P = vec3(aP.x + p.x * c + p.y * s, .018, aP.y - p.x * s + p.y * c); float q = aC.x; vec3 k = q < .5 ? mix(vec3(.05, .75, .10), vec3(1., .62, .02), smoothstep(.12, .5, q)) : mix(vec3(1., .62, .02), vec3(1., .045, .02), smoothstep(.5, .85, q)); vC = vec4(k * 1.15, aC.y); gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.)); }`,
    fragmentShader: HEAD + `in vec4 vC; layout(location = 0) out vec4 o; void main() { o = vec4(vC.rgb, vC.a); }` });
  const q = new T3.Mesh(g, m); q.frustumCulled = false; q.matrixAutoUpdate = false; q.renderOrder = 7; q.name = 'guide'; stage.cars.group.add(q); const S = new Float32Array(N); let on = 0;
  return {
    update(c, dt = 1 / 60) {
      on += ((c ? 1 : 0) - on) * Math.min(1, dt * 5); if (!c || on < 0.02) { g.instanceCount = 0; return; } const s0 = Math.ceil((c.S + FIRST) / STEP) * STEP, v = Math.max(5, c.v), a = A.array, b = B.array; let need = 0;
      for (let k = 0; k < N; k++) {
        const s = s0 + k * STEP, r = ((s % T.L) + T.L) % T.L, i = T.idx(r), p = T.at(r, LD[i]), n = T.at((r + 2) % T.L, LD[T.idx((r + 2) % T.L)]), dist = s - c.S - 3, vl = LV[i] * 0.985; a[k * 4] = p.x; a[k * 4 + 1] = p.z; a[k * 4 + 2] = Math.atan2(n.x - p.x, n.z - p.z);
        const brake = v > vl ? (v * v - vl * vl) / (2 * Math.max(3, dist)) : 0, cap = 0.82 * (18 + 0.0039 * ((v + vl) / 2) ** 2 + 0.00113 * v * v); need = Math.max(need * 0.985, brake / cap); const j = ((s / STEP % N) + N) % N; if (k > N - 3) S[j] = Math.min(1, need * 0.75); S[j] += (Math.min(1, Math.max(0, need * 0.75)) - S[j]) * Math.min(1, dt * 14);
        b[k * 2] = S[j]; b[k * 2 + 1] = on * 0.62 * Math.min(1, k / 2 + 0.2) * Math.min(1, (N - k) / 10); }
      g.instanceCount = N; A.needsUpdate = B.needsUpdate = true;
    },
    destroy() { stage.cars.group.remove(q); g.dispose(); m.dispose(); } };
}
