/* render/early.js — шейдери заздалегідь. Програму драйвер збирає 0,05–2,5 с, але у власних потоках і багато водночас; довго лише тоді, коли сторінка просить щойно подану негайно: тоді стоїть усе.
     Частина сцени віддає два списки: bakes(E) — програми, якими щось пече під час завантаження, looks(E) — матеріали кадру. Тексти ті самі сталі, що й далі в частині, тож three знаходить уже зібрану програму за текстом.
       export const bakes = E => { E.pass(NOISE); E.pass(MACRO, { common: true }); E.raw(vs, fs); }, looks = E => { E.mat({ vs: VS, fs: FS, fsHead }); E.cast({ vs: VS }); };       E.lite — телефон
     prime(R, parts)               — createStage подає все одразу, щойно є відеокарта: карта острова й моделі ще їдуть, а драйвер уже працює;
     await early(R, назва, список) — дочекатися своїх програм, не зупиняючи сторінку; список, якого ще не подавали, подається тут. Кличте перед першим draw(…);
     done(R)                       — після прогріву пробні матеріали не потрібні: програми тримають справжні.
   Новий шейдер у частині? Допишіть його сюди ж, інакше він збереться пізно; перевірка — work/loadtime/late.mjs. */
import { mat, castMat, pass, LITE } from './glsl.js';
const T3 = window.THREE, KIT = new WeakMap(), geo = new T3.BufferGeometry().setAttribute('position', new T3.BufferAttribute(new Float32Array(9), 3)), cam = new T3.Camera(), nap = () => new Promise(r => setTimeout(r, 5));
const kit = R => { let k = KIT.get(R); if (!k) KIT.set(R, k = { jobs: new Map(), mats: [] }); return k; };
/* усі частини сцени; hands показ стрімера не бере */
export const PARTS = { terrain: () => import('./terrain.js'), water: () => import('./water.js'), houses: () => import('./houses.js'), props: () => import('./props.js'), decals: () => import('./decals.js'), plants: () => import('./plants.js'), grass: () => import('./grass.js'), soldiers: () => import('./soldiers.js'), hands: () => import('./hands.js'), fx: () => import('./fx.js') };

export function submit(R, mats) { const s = new T3.Scene(), t = R.getRenderTarget(); s.matrixWorldAutoUpdate = false; for (const m of mats) s.add(new T3.Mesh(geo, m)); R.compile(s, cam); R.setRenderTarget(t); }
/* чи зібрано програми цих матеріалів: лише питаємо, нікого не чекаючи */
export async function ready(R, mats) { const L = mats.filter(m => m && !m.isReady), go = m => { const p = R.properties.get(m).currentProgram; return !p || p.isReady(); }; while (!L.every(go)) await nap(); }
export function early(R, key, list) {
  const k = kit(R); let j = k.jobs.get(key); if (j) return j; if (!list) return Promise.resolve();
  const L = [], put = m => { L.push(m); }; list({ lite: LITE.on, R, mat: o => put(mat(o)), cast: o => put(castMat(o)), pass: (fs, o) => put(pass(fs, {}, o)), raw: (vs, fs, o) => put(new T3.RawShaderMaterial({ glslVersion: T3.GLSL3, vertexShader: vs, fragmentShader: fs, ...o })), add: put });
  submit(R, L); k.mats.push(...L); j = ready(R, L); k.jobs.set(key, j); return j;
}
/* parts: { назва: модуль } — спершу все, чим печуть (його чекають), тоді матеріали кадру */
export function prime(R, parts) { for (const w of ['bakes', 'looks']) for (const n in parts) if (parts[n] && parts[n][w]) try { early(R, n + ' ' + w, parts[n][w]); } catch (e) { console.warn('шейдери наперед', n, e.message); } }
export function done(R) { const k = KIT.get(R); if (k) { for (const m of k.mats) m.dispose(); k.mats.length = 0; k.jobs.clear(); } }
