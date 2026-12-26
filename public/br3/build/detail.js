/* ══════════════════════════════════════════════════════════════
   build/detail.js — дрібна фактура для погляду впритул (0,3–2 м): піщинки й пори, волокна дерева, рябь і подряпини фарби, ворс паперу.
   Рахується раз при завантаженні; файла немає — 0 КБ. Навіщо: стіна 2,4 м на 1024 пікселі — це 2,3 мм на піксель, і з півметра вона замилена, хоч якою різкою є картинка.
     import { detail } from '../build/detail.js';
     const DT = detail(R, T.info);                    // T = await ctx.tex.layers('walls.webp'); викликати до Stage.warm(); текстура одна на всю гру
     mat({ …, uniforms: { …, ...DT.uniforms }, fsHead: DT.glsl + …, fs: … })
     у шейдері, після вибірки нахилу s = n.xy * 2. − 1. :   detail(шар, vU, fp, s, колір, шорсткість);
       шар — номер шару walls.webp (float), vU — uv у МЕТРАХ (v уздовж волокон), fp — метрів поверхні на піксель (sqrt(max(dot(dFdx(vU),dFdx(vU)), dot(dFdy(vU),dFdy(vU))))),
       s, колір (лінійний), шорсткість — inout. Далі ~1,5 м (fp > 2,4 мм) не робить нічого: одна вибірка лише поруч.
   Вид і сила для кожного шару — у tex/layers.json: "detail": [вид, сила]; вид 0 — камінь, тиньк, цегла, 1 — дерево, 2 — фарба по металу, 3 — папір, побілка, олійна фарба на стіні.
   ══════════════════════════════════════════════════════════════ */
import { one } from './pool.js';
const T3 = window.THREE, KIND = { planks: [1, 1], planksp: [1, .7], floor: [1, .5], wood: [1, .3], oldwood: [1, 1], pwood: [1, .2], corr: [2, .8], barrel: [2, 1], wallpaper: [3, 1], paint2: [3, 1.2], lino: [0, .45] }, SCALE = [[3.1, 3.1], [3.9, 1.9], [3.4, 3.4], [2.9, 2.9]];
const N = 512;                                             // самі числа рахує build/micro.js
const GLSL = n => `uniform sampler2DArray uDet; uniform vec4 uDetK[${n}];
void detail(float lay, vec2 m, float fp, inout vec2 s, inout vec3 c, inout float rough) { float k = 1. - smoothstep(.0009, .0024, fp); if (k <= 0.) return; vec4 q = uDetK[int(lay + .5)]; vec4 a = texture(uDet, vec3(m * q.yz, q.x)); k *= q.w; bool fine = q.x > 1.5;
  s += (a.xy * 2. - 1.) * k * (fine ? .34 : .75); float z = (a.z - .5) * k; c *= 1. + z * (fine ? .10 : .60); rough = clamp(rough - z * .25, .05, 1.); }
`;
function build(D) {
  const t = new T3.DataArrayTexture(D, N, N, 4); t.format = T3.RGBAFormat; t.type = T3.UnsignedByteType; t.wrapS = t.wrapT = T3.RepeatWrapping; t.magFilter = T3.LinearFilter; t.minFilter = T3.LinearMipmapLinearFilter; t.anisotropy = 4; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const NK = 24; export const DETAIL = GLSL(NK);             // шарів стін зараз 18; місце з запасом, щоб текст шейдера не залежав від файла й збирався наперед (render/early.js)
let tex = null;                                            // одна текстура на всю гру
export async function detail(R, info) {
  tex = tex || build(await one('detail')); const L = info && info.length ? info : [{}], K = L.map(q => { const d = q.detail || KIND[q.name] || [0, .9]; return new T3.Vector4(d[0], ...SCALE[d[0]], d[1]); }); while (K.length < NK) K.push(K[0]);
  return { glsl: K.length > NK ? GLSL(K.length) : DETAIL, uniforms: { uDet: { value: tex }, uDetK: { value: K } } };
}
