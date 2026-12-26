// Egg Guys 2 — усі яйця одним викликом: спільна сітка, 10 кісток на яйце в текстурі, поза рахується тут. Гри не змінює.
import { lin } from './mats.js';
const { sin, cos, abs, hypot, min, max, exp, PI } = Math, MAXN = 128, NB = 10, D = PI / 180, TW = 32;
const V = o => o.HEAD + o.FRAME + `uniform bool uDep; layout(location=0) in vec3 aP; layout(location=1) in uvec2 aS; layout(location=2) in vec3 aN; layout(location=3) in uint aM; layout(location=4) in vec2 aU; uniform sampler2D uBones, uPal; out vec3 vP, vN, vC; out vec2 vU; flat out ivec4 vI; flat out float vF;
void main(){ int g = gl_InstanceID, b = int(aS.y) * 3, s = int(aS.x); vec4 A = texelFetch(uBones, ivec2(30, g), 0), B = texelFetch(uBones, ivec2(31, g), 0); vec3 p = aP * 2.; float bl = A.w;
  if (s >= 1 && s <= 3) { if (s > 1) p.xz += B.xy * .022; p.z = mix(p.z, .985, bl * .92); }
  vec4 l = vec4(p, 1.), r0 = texelFetch(uBones, ivec2(b, g), 0), r1 = texelFetch(uBones, ivec2(b + 1, g), 0), r2 = texelFetch(uBones, ivec2(b + 2, g), 0);
  vP = vec3(dot(r0, l), dot(r1, l), dot(r2, l)); vN = vec3(dot(r0.xyz, aN), dot(r1.xyz, aN), dot(r2.xyz, aN)); vU = aU; int P = int(A.x); vI = ivec4(s, P, int(A.y), 0); vF = B.w;
  int m[15] = int[15](0, -1, -1, -1, -1, -1, 11, 0, 4, 5, 6, 7, 8, 9, 10); vC = s == 1 || s == 3 ? vec3(1.) : s == 2 ? vec3(.033, .0144, .05) : s == 4 ? vec3(.102, .006, .03) : s == 5 ? vec3(1., .195, .238) : texelFetch(uPal, ivec2(m[s], P), 0).rgb; if (s == 7) vC = mix(vC, vec3(1., .16, .21), .5);
  gl_Position = (uDep ? uSh : uVP) * vec4(vP, 1.); if (B.z > .5 || aM == 1u && A.z < .5 || aM == 2u && A.z > .5) gl_Position = vec4(3., 3., 3., 1.); }`;
const F = o => o.HEAD + o.FRAME + o.LIGHT + `uniform highp sampler2DArray uCoat; uniform sampler2D uPal; in vec3 vP, vN, vC; in vec2 vU; flat in ivec4 vI; flat in float vF; out vec4 o;
void main(){ vec3 a = vC; int s = vI.x; if (s == 0) { vec3 m = texture(uCoat, vec3(vU.x, 1. - vU.y, float(vI.z))).rgb; a = texelFetch(uPal, ivec2(0, vI.y), 0).rgb * max(0., 1. - m.r - m.g - m.b) + texelFetch(uPal, ivec2(1, vI.y), 0).rgb * m.r + texelFetch(uPal, ivec2(2, vI.y), 0).rgb * m.g + texelFetch(uPal, ivec2(3, vI.y), 0).rgb * m.b; }
  float r = s >= 1 && s <= 3 ? .16 : s == 13 ? .22 : .34; vec3 N = normalize(vN), V = normalize(uCam.xyz - vP); vec3 c = s == 3 ? vec3(1.2) : shade(a, N, V, vP, r, .45); o = vec4(finish(mix(c, vec3(1.3), vF), vP), 1.); }`;

export async function createEggs(gl, o) {
  const base = new URL('../data/', import.meta.url), [bin, img] = await Promise.all([fetch(new URL('hero.bin', base)).then(r => r.arrayBuffer()), fetch(new URL('coats.webp', base)).then(r => r.blob()).then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))]);
  const jl = new DataView(bin).getUint32(0, true), I = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, jl))), vo = 4 + jl, io = vo + I.nv * 16, va = gl.createVertexArray(), vb = gl.createBuffer(), eb = gl.createBuffer(); gl.bindVertexArray(va);
  gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(bin, vo, I.nv * 16), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(bin, io, I.nt * 6), gl.STATIC_DRAW); for (let i = 0; i < 5; i++) gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(0, 3, gl.SHORT, true, 16, 0); gl.vertexAttribIPointer(1, 2, gl.UNSIGNED_BYTE, 16, 6); gl.vertexAttribPointer(2, 3, gl.BYTE, true, 16, 8); gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_BYTE, 16, 11); gl.vertexAttribPointer(4, 2, gl.UNSIGNED_SHORT, true, 16, 12); gl.bindVertexArray(null);
  const tex = (u, t, f) => { const x = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(t, x); f(); return x; }, par = (t, a, b) => { gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, a); gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, b); };
  const X = new Float32Array(TW * 4 * MAXN); const bt = tex(2, gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, TW, MAXN); par(gl.TEXTURE_2D, gl.NEAREST, gl.NEAREST); });
  tex(3, gl.TEXTURE_2D_ARRAY, () => { const w = img.width, h = img.height / I.pats.length, c = new OffscreenCanvas(w, img.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, w, img.height).data, T = gl.TEXTURE_2D_ARRAY; gl.texImage3D(T, 0, gl.RGBA8, w, h, I.pats.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(d.buffer)); gl.generateMipmap(T); par(T, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); const e = gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(T, e.TEXTURE_MAX_ANISOTROPY_EXT, 4); });
  tex(4, gl.TEXTURE_2D, () => { const n = I.pals.length, P = new Float32Array(12 * n * 4); I.pals.forEach((p, j) => p.forEach((h, i) => P.set([...lin(h), 1], (j * 12 + i) * 4))); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 12, n, 0, gl.RGBA, gl.FLOAT, P); par(gl.TEXTURE_2D, gl.NEAREST, gl.NEAREST); });
  const pr = o.program(gl, V(o), F(o), o.TX), pd = o.program(gl, V(o), o.DF, o.TX); pr.done(); pd.done(); gl.useProgram(pd); gl.uniform1i(pd.u('uDep'), 1);

  let n = 0, C = [];
  // поза: руки (плече 3, передпліччя 3) ×2, ноги (стегно 3, нахил черевика) ×2; сторона 0 — +X героя
  const T = new Float64Array(20), G = new Float64Array(12), Bm = new Float64Array(12), KN = I.kn;
  const set = (a, b, c, d, e, f, g) => { for (let i = 0; i < 6; i++) { T[i] = a[i]; T[6 + i] = b[i]; } T[12] = c[0]; T[13] = c[1]; T[14] = c[2]; T[15] = d; T[16] = e[0]; T[17] = e[1]; T[18] = e[2]; T[19] = f; };
  const arm = [0, 0, 0, 0, 0, 0], ar2 = [0, 0, 0, 0, 0, 0], lg = [0, 0, 0], lg2 = [0, 0, 0], A6 = (o, a, b, c, d, e, f) => { o[0] = a; o[1] = b; o[2] = c; o[3] = d; o[4] = e; o[5] = f; return o; }, L3 = (o, a, b, c) => { o[0] = a; o[1] = b; o[2] = c; return o; };
  function pose(e, q, t, v) {
    const s = sin(q.ph), c = cos(q.ph), k = min(1, v / 7.5);
    if (e.pcd > .62) return set(A6(arm, .45, -.8, .1, .05, -1, .15), A6(ar2, .45, -.8, .1, .05, -1, .15), L3(lg, .1, -.4, -.9), 0, L3(lg2, .1, .5, -.8), 30);
    switch (e.st) {
      case 1: case 7: return set(A6(arm, .75, -.05, .7 + .1 * s, .3, -.1, 1), A6(ar2, .8, -.05, .65 - .1 * s, .4, -.15, .95), L3(lg, .25, -.5, -.75), -10, L3(lg2, .22, .4, -.85), 36);
      case 2: case 3: return set(A6(arm, .42, -.1, 1, .1, -.12, 1), A6(ar2, .42, -.1, 1, .1, -.12, 1), L3(lg, .16, .1 + .2 * sin(t * 18), -1), 50, L3(lg2, .12, .1 - .2 * sin(t * 18), -1), 50);
      case 4: return set(A6(arm, .8, -.3 * s, .5 * c, .7, -.4, .5 * s), A6(ar2, .8, .3 * s, -.5 * c, .7, -.4, -.5 * s), L3(lg, .4, -.5 * c, -.7), 20 * s, L3(lg2, .4, .5 * c, -.7), -20 * s);
      case 5: return set(A6(arm, .7, -.4, -.5, .3, -.6, -.6), A6(ar2, .7, -.4, -.5, .3, -.6, -.6), L3(lg, .3, -.4, -.7), 0, L3(lg2, .3, -.1, -.8), 0);
      case 6: return set(A6(arm, .9, -.2 * s, .3, .7, -.4, .6), A6(ar2, .9, .2 * s, .4, .7, -.4, .5), L3(lg, .3, -.5 * s, -.8), 0, L3(lg2, .3, .5 * s, -.8), 0);
      case 9: return set(A6(arm, .6, -.2, .8, .1, -.2, 1), A6(ar2, .6, -.2, .8, .1, -.2, 1), L3(lg, .12, 0, -1), 0, L3(lg2, .12, 0, -1), 0);
    }
    const w = .06 * sin(t * 2.2 + e.i); if (v < .6) return set(A6(arm, .8, -.1, -.55 + w, .4, -.5, -.35), A6(ar2, .8, -.1, -.55 - w, .4, -.5, -.35), L3(lg, .1, -.02, -1), 0, L3(lg2, .1, -.02, -1), 0);
    set(A6(arm, .7, .6 * s * k, -.35, .3, -.55 + .55 * s, .1 - .5 * s), A6(ar2, .7, -.6 * s * k, -.35, .3, -.55 - .55 * s, .1 + .5 * s), L3(lg, .06, -.85 * s * k, -.72), s > 0 ? -20 * s * k : -62 * s * k, L3(lg2, .06, .85 * s * k, -.72), s < 0 ? 20 * s * k : 62 * s * k);
  }
  // кістка: стовпці x y z і початок (простір героя) → рядки текстури через матрицю яйця G
  function put(row, b, x0, x1, x2, y0, y1, y2, z0, z1, z2, a, c, d) { const j = (row * TW + b * 3) * 4; for (let r = 0; r < 3; r++) { const p = G[r * 4], q = G[r * 4 + 1], s = G[r * 4 + 2], k = j + r * 4; X[k] = p * x0 + q * x1 + s * x2; X[k + 1] = p * y0 + q * y1 + s * y2; X[k + 2] = p * z0 + q * z1 + s * z2; X[k + 3] = p * a + q * c + s * d + G[r * 4 + 3]; } }
  function frame(row, b, z0, z1, z2, y0, y1, y2, a, c, d, sc = 1) { let x0 = y1 * z2 - y2 * z1, x1 = y2 * z0 - y0 * z2, x2 = y0 * z1 - y1 * z0, l = hypot(x0, x1, x2); if (l < 1e-5) { x0 = 1; x1 = x2 = 0; l = 1; } x0 *= sc / l; x1 *= sc / l; x2 *= sc / l; put(row, b, x0, x1, x2, z1 * x2 - z2 * x1, z2 * x0 - z0 * x2, z0 * x1 - z1 * x0, z0 * sc, z1 * sc, z2 * sc, a, c, d); }
  return { info: I,
    update(list, a, t, dt) {
      n = min(MAXN, list.length); for (let r = 0; r < n; r++) {
        const e = list[r], q = C[e.i] ||= { ph: e.i * 1.7, P: new Float64Array(20), s: 0, sv: 0, vy: 0, lean: 0, roll: 0, yaw: e.yaw, key: 0, st: -1, bl: 0, lx: 0, ly: 0, new: 1 }, L = (r * TW + 30) * 4, hide = e.st === 8 || e.st === 10 || e.st === 9 && e.stT > .95 || e.gone;
        X[L] = e.pal ?? e.i % I.pals.length; X[L + 1] = e.pat ?? (e.i * 7 + 3) % I.pats.length; X[L + 6] = hide ? 1 : 0; if (hide) { q.new = 1; continue; }
        const vx = e.vx - e.gvx, vz = e.vz - e.gvz, v = hypot(vx, vz), k = 1 - exp(-dt * (e.st === 4 ? 12 : 20)); q.ph += dt * (e.st === 0 ? 4 + v * 1.55 : 14); q.key += dt * (1.5 + v * 1.4); pose(e, q, t, v); if (q.new) { q.P.set(T); q.yaw = e.yaw; } else for (let i = 0; i < 20; i++) q.P[i] += (T[i] - q.P[i]) * k;
        // пружне тіло: сплющується на приземленні, витягується в стрибку
        if (q.st !== e.st) { if (e.st === 0 && q.st === 1 || e.st === 3 || e.st === 6) q.sv -= min(5.5, 1.2 + abs(q.vy) * .32); if (e.st === 1 && e.vy > 5) q.sv += 3.4; if (e.st === 4) q.sv -= 4; q.st = e.st; } q.vy = e.vy; q.sv += (-q.s * 420 - q.sv * 17) * dt; q.s = max(-.3, min(.25, q.s + q.sv * dt)); const s0 = e.st === 9 ? min(1, max(.01, (.95 - e.stT) / .25)) : 1, y0 = 1 + q.s + (e.st === 1 ? min(.07, abs(e.vy) * .006) : 0), sy = y0 * s0, sx = s0 / Math.sqrt(y0);
        const al = a, x = e.px + (e.x - e.px) * al, z = e.pz + (e.z - e.pz) * al, dy = e.yaw - q.yaw, dw = dy - 2 * PI * Math.round(dy / (2 * PI)); q.yaw += dw * (1 - exp(-dt * 22)); const up = e.st <= 1 || e.st >= 6, bob = e.st === 0 && v > .6 ? abs(cos(q.ph)) * .075 * min(1, v / 7) : 0, y = e.py + (e.y - e.py) * al + bob;
        let q0, q1, q2, q3; if (up) { const fw = -(vx * sin(q.yaw) + vz * cos(q.yaw)); q.lean += ((e.st === 0 ? fw * .024 : e.st === 1 ? .10 - e.vy * .012 : 0) - q.lean) * min(1, dt * 12); q.roll += ((e.st === 0 ? dw * 1.1 : 0) + (e.st === 6 ? .2 * sin(t * 26) : 0) + (e.st === 0 && v > .6 ? .07 * sin(q.ph) : 0) - q.roll) * min(1, dt * 14); const a = q.yaw / 2, b = -q.lean / 2, c = max(-.3, min(.3, q.roll)) / 2, A = sin(a), B = cos(a), E = sin(b), H = cos(b), M = sin(c), N = cos(c), u0 = B * E, u1 = A * H, u2 = -A * E, u3 = B * H; q0 = u0 * N + u1 * M; q1 = u1 * N - u0 * M; q2 = u2 * N + u3 * M; q3 = u3 * N - u2 * M; }
        else { let s = e.pqx * e.qx + e.pqy * e.qy + e.pqz * e.qz + e.pqw * e.qw < 0 ? -1 : 1; q0 = e.pqx * s * (1 - al) + e.qx * al; q1 = e.pqy * s * (1 - al) + e.qy * al; q2 = e.pqz * s * (1 - al) + e.qz * al; q3 = e.pqw * s * (1 - al) + e.qw * al; const l = hypot(q0, q1, q2, q3) || 1; q0 /= l; q1 /= l; q2 /= l; q3 /= l; }
        // G = зсув · оберт · стиск довкола центра · (x, y, z) героя → (−x, z, y)
        const R = [1 - 2 * (q1 * q1 + q2 * q2), 2 * (q0 * q1 - q2 * q3), 2 * (q0 * q2 + q1 * q3), 2 * (q0 * q1 + q2 * q3), 1 - 2 * (q0 * q0 + q2 * q2), 2 * (q1 * q2 - q0 * q3), 2 * (q0 * q2 - q1 * q3), 2 * (q1 * q2 + q0 * q3), 1 - 2 * (q0 * q0 + q1 * q1)], cy = up ? 0 : .66, O = [x, y + cy, z]; for (let i = 0; i < 3; i++) { G[i * 4] = -R[i * 3] * sx; G[i * 4 + 1] = R[i * 3 + 2] * sx; G[i * 4 + 2] = R[i * 3 + 1] * sy; G[i * 4 + 3] = O[i] - R[i * 3 + 1] * sy * cy; }
        put(r, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0); { const c = cos(q.key), s = sin(q.key), l = hypot(KN[1], KN[2]); const Xx = [-1, 0, 0], Yy = [0, -KN[2] / l, KN[1] / l]; put(r, 1, Xx[0] * c + Yy[0] * s, Yy[1] * s, Yy[2] * s, -s * Xx[0], Yy[1] * c, Yy[2] * c, KN[0], KN[1], KN[2], I.key[0], I.key[1], I.key[2]); }
        const P = q.P; for (let h = 0; h < 2; h++) { const g = h ? -1 : 1, o = h * 6, m = 12 + h * 4; let u0 = P[o] * g, u1 = P[o + 1], u2 = P[o + 2], l = hypot(u0, u1, u2) || 1; u0 /= l; u1 /= l; u2 /= l; let f0 = P[o + 3] * g, f1 = P[o + 4], f2 = P[o + 5]; l = hypot(f0, f1, f2) || 1; f0 /= l; f1 /= l; f2 /= l; const s0 = I.sh[0] * g, s1 = I.sh[1], s2 = I.sh[2];
          frame(r, 2 + h, u0, u1, u2, -g * .55, -.8, 0, s0, s1, s2); frame(r, 4 + h, f0, f1, f2, g * .55, .8, 0, s0 + u0 * I.up, s1 + u1 * I.up, s2 + u2 * I.up); let t0 = P[m] * g, t1 = P[m + 1], t2 = P[m + 2]; l = hypot(t0, t1, t2) || 1; t0 /= l; t1 /= l; t2 /= l; const H = I.hip, h0 = H[0] * g; frame(r, 6 + h, t0, t1, t2, 0, -1, 0, h0, H[1], H[2]);
          const a = -P[m + 3] * D, ca = cos(a), sa = sin(a), cz = cos(9 * D), sz = sin(9 * D) * g; put(r, 8 + h, cz, sz, 0, -sz * ca, cz * ca, sa, sz * sa, -cz * sa, ca, h0 + t0 * I.th, H[1] + t1 * I.th, H[2] + t2 * I.th); }
        X[L + 2] = e.st >= 1 && e.st <= 7 && e.st !== 5 || e.st === 0 && v > 12 ? 1 : 0; X[L + 3] = 0; /* моргання прибрано: сплющені очі виглядали погано */ const gx = e.lookx || .6 * sin(t * .7 + e.i * 2.1), gy = .3 * sin(t * .5 + e.i); q.lx += ((v > 2 ? 0 : gx) - q.lx) * min(1, dt * 7); q.ly += (gy - q.ly) * min(1, dt * 7); X[L + 4] = q.lx; X[L + 5] = q.ly; X[L + 7] = e.hurt > .36 && e.st !== 1 ? min(.5, (e.hurt - .36) * 5) : 0; q.new = 0;
      }
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, bt); if (n) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TW, n, gl.RGBA, gl.FLOAT, X);
    },
    draw(dep) { if (!n) return; gl.useProgram(dep ? pd : pr); gl.bindVertexArray(va); gl.drawElementsInstanced(gl.TRIANGLES, I.nt * 3, gl.UNSIGNED_SHORT, 0, n); gl.bindVertexArray(null); }, tris: I.nt
  };
}
