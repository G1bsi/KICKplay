/* render/example.js — взірець частини сцени: тюки соломи й стовпи з W.obj. Скопіюй і заміни своїм (пояснення — ENGINE.md). */
import { mat, castMat } from './glsl.js';
import { Flock } from './worldlod.js';
const T3 = window.THREE;
export function createExample({ W, phone }) {
  const VS = `in vec3 position, normal; in vec2 uv; in vec4 aI, aJ; out vec3 vP, vN; out vec2 vU; flat out float vR;
    void main() { vP = place(position, aI, aJ.x); vN = rotY(normal, aI.w); vU = uv; vR = aJ.z; gl_Position = projectionMatrix * (viewMatrix * vec4(vP, 1.)); }`;
  const M = mat({ vs: VS, uniforms: { uCol: { value: new T3.Vector3(.50, .38, .19) } }, fs: `in vec3 vP, vN; in vec2 vU; flat in float vR; uniform vec3 uCol; layout(location = 0) out vec4 o;
    void main() { vec3 N = normalize(vN), c = uCol * (.75 + .5 * vnoise(vU * vec2(90., 14.) + vR * 50.));     // колір поверхні, лінійний
      float foot = smoothstep(0., .5, vP.y - hgt(vP.xz)); c *= .55 + .45 * foot;                              // біля землі темніше й брудніше
      o = outc(fog(lit(c, vP, N, .9, .7 + .3 * foot), vP)); }` }), D = castMat({ vs: VS });
  const O = W.obj, pick = k => { const a = []; for (let i = 0; i < O.n; i++) if (O.kind[i] === k) a.push(i); return a; }, col = (a, f) => Float32Array.from(a, i => O[f][i]), group = new T3.Group(), cast = new T3.Group(), F = [];
  for (const [kind, r, h, seg] of [[11, .78, 1.45, 24], [14, .14, 8, 10]]) {
    const id = pick(kind); if (!id.length) continue; const geo = s => new T3.CylinderGeometry(r, r, h + .3, s).translate(0, h / 2 - .15, 0);
    const f = new Flock({ name: 'example' + kind, n: id.length, x: col(id, 'x'), y: col(id, 'y'), z: col(id, 'z'), yaw: col(id, 'yaw'), scale: col(id, 'scale'), r, h, lods: [{ geo: geo(seg), mat: M, cast: D, far: phone ? 20 : 40 }, { geo: geo(6), mat: M, cast: D, far: 700 }] });
    group.add(f.group); cast.add(f.cast); F.push(f); }
  return { name: 'example', order: 30, group, cast, near: null, update(V, view) { for (const f of F) f.cull(view); }, dispose() { F.forEach(f => f.dispose()); M.dispose(); D.dispose(); } };
}
