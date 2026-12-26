/* render/gmesh.js — читає сітки BR3G (SPEC 11.4, пише tools/br3_meshkit.mjs) у буфери three.
     const F = readG(arrayBuffer)            F.J — JSON файла, F.m[ім'я] = { n, P, N, U, B, M, I } — звичайні масиви
     merge([m1, [m2, { mask, bone }]…])      кілька сіток → одна (mask і bone підміняють відповідні байти)
     levels([[m1, [m2, {…}]…], […]…])        те саме для рівнів деталізації: усі вершини в одному буфері (спільні не дублюються), .L — індекси кожного рівня
     const g = geometry(m, instanced?)       BufferGeometry з атрибутами  position (м) · aN xyz (−1…1) · aU 0…1 · aB (кістка0, кістка1, вага 0…255, маска) · aM (тінь 0…255, матеріал) */
import { readG } from './gfile.js';
export { readG };
const T3 = window.THREE;
export function merge(list) {
  let n = 0, t = 0; const L = list.map(e => Array.isArray(e) ? e : [e, {}]); for (const [m] of L) { n += m.n; t += m.I.length; }
  const o = { n, P: new Float32Array(n * 3), N: new Int8Array(n * 4), U: new Uint16Array(n * 2), B: new Uint8Array(n * 4), M: new Uint8Array(n * 4), I: n > 65535 ? new Uint32Array(t) : new Uint16Array(t) }; let a = 0, b = 0;
  for (const [m, s] of L) { o.P.set(m.P, a * 3); o.N.set(m.N, a * 4); o.U.set(m.U, a * 2); o.B.set(m.B, a * 4); o.M.set(m.M, a * 4); if (s.mask != null || s.bone || s.mat != null) for (let i = 0; i < m.n; i++) { const c = (a + i) * 4; if (s.mask != null) o.B[c + 3] = s.mask; if (s.bone) { o.B[c] = o.B[c + 1] = s.bone(m.B[i * 4]); o.B[c + 2] = 255; } if (s.mat != null) o.M[c + 1] = s.mat; } for (let i = 0; i < m.I.length; i++) o.I[b + i] = m.I[i] + a; a += m.n; b += m.I.length; }
  return o;
}
export function levels(list) {
  const seen = new Map(), all = [], at = list.map(L => L.map(e => { const [m] = Array.isArray(e) ? e : [e], k = m.P.buffer; let r = seen.get(k); if (!r) { r = { e, i: all.length, n: m.n }; seen.set(k, r); all.push(r); } else if (m.n > r.n) { r.n = m.n; r.e = e; } return [r, m]; }));
  const o = merge(all.map(r => { const e = Array.isArray(r.e) ? r.e : [r.e, {}]; return [{ ...e[0], I: [] }, e[1]]; })), off = []; let a = 0; for (const r of all) { off.push(a); a += r.n; }
  o.L = at.map(L => { let t = 0; for (const [, m] of L) t += m.I.length; const I = o.n > 65535 ? new Uint32Array(t) : new Uint16Array(t); let b = 0; for (const [r, m] of L) { const s = off[r.i]; for (let i = 0; i < m.I.length; i++) I[b + i] = m.I[i] + s; b += m.I.length; } return I; }); return o;
}
export function geometry(m, inst = false) {
  const g = inst ? new T3.InstancedBufferGeometry() : new T3.BufferGeometry(), A = (n, a, k, norm) => g.setAttribute(n, new T3.BufferAttribute(a, k, norm));
  A('position', m.P, 3, false); A('aN', m.N, 4, true); A('aU', m.U, 2, true); A('aB', m.B, 4, false); A('aM', m.M, 4, false); g.setIndex(new T3.BufferAttribute(m.I, 1)); g.boundingSphere = new T3.Sphere(new T3.Vector3(), 1e6); return g;
}
/* та сама геометрія ще раз (спільні буфери), зі своїм списком екземплярів і, коли треба, своїми індексами */
export const share = (g, index = g.index) => { const q = new T3.InstancedBufferGeometry(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setIndex(index); q.boundingSphere = g.boundingSphere; return q; };
