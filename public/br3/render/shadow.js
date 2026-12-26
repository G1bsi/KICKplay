/* ══════════════════════════════════════════════════════════════
   render/shadow.js — сонячні тіні br3.
   Проєкція коса, вздовж сонця, просто на площину землі: X = x − y·Sx/Sy, Z = z − y·Sz/Sy, глибина = висота. Тексель — квадрат на землі, сітка карти стоїть на місці (центр квадрата прив'язано до текселів), тож тіні не миготять.
     Stage.bakeStatic()     — одна карта 4096² всього острова з груп cast усіх частин; малюється раз, у warm()
     два рухомі квадрати (16 м і 64 м) довкола точки уваги; у них малюються ті самі групи cast
     погляд згори (карта стрімера, кадри з неба): замість двох латок — один квадрат на все, що видно в кадрі (cover), а з висоти, де він не різкіший за карту острова, — сама карта (off)
     власна карта рук і зброї (part.nearCast): квадрат 1,6 м, тексель 1,6 мм; у світові квадрати вона не потрапляє
   Матеріали тіні — castMat() із glsl.js: вершинний шейдер бере projectionMatrix · viewMatrix, як і в основному кадрі.
   ══════════════════════════════════════════════════════════════ */
import { G, SUN } from './glsl.js';
const T3 = window.THREE, SX = SUN.x / SUN.y, SZ = SUN.z / SUN.y;
export const Y0 = -3, Y1 = 64;                                           // межі висот на острові (щогла 46 м стоїть на пагорбі — її верх обрізає depthClamp: див. top)

// світ → кліп: квадрат [x0, x0+s]×[z0, z0+s] на площині y = 0, глибина −1 угорі (top) … +1 внизу (bot)
export function oblique(x0, z0, s, top, bot, out, sx = SX, sz = SZ) { const k = 2 / s, d = 2 / (top - bot); return out.set(k, -sx * k, 0, -x0 * k - 1, 0, -sz * k, k, -z0 * k - 1, 0, -d, 0, top * d - 1, 0, 0, 0, 1); }
export function depthTarget(w, h) { const t = new T3.WebGLRenderTarget(w, h, { type: T3.UnsignedByteType, format: T3.RedFormat, minFilter: T3.NearestFilter, magFilter: T3.NearestFilter, generateMipmaps: false }); t.depthTexture = new T3.DepthTexture(w, h, T3.UnsignedIntType); t.depthTexture.compareFunction = T3.LessEqualCompare; t.depthTexture.minFilter = t.depthTexture.magFilter = T3.LinearFilter; return t; }
// камера, що не рахує матриць сама
export function rawCam() { const c = new T3.Camera(); c.matrixAutoUpdate = false; c.matrixWorldAutoUpdate = false; return c; }

export class Shadows {
  constructor(R, { stat = 4096, dyn = 2048, near = 16 } = {}) {
    this.R = R; this.S = stat; this.D = dyn; this.top = 90; this.bot = -4; this.stat = depthTarget(stat, stat); this.dyn = depthTarget(dyn * 2, dyn); this.scene = new T3.Scene(); this.scene.matrixWorldAutoUpdate = false; this.cam = rawCam(); this.vp = [0, 1, 2, 3].map(() => new T3.Matrix4()); this.sz = [near, 64, 0, 1.6]; this.own = null; this.ownScene = new T3.Scene(); this.ownScene.matrixWorldAutoUpdate = false; this.fr = 0; this.cc = new T3.Color();
    G.uSS.value = this.stat.depthTexture; G.uDS.value = this.dyn.depthTexture;
    // острів 1000 м + місце, куди сонце «зсуває» високі точки
    const a = -8, s = 1072; G.uSSM.value.set(a, a - 46, 1 / s, 1 / s); G.uSSD.value.set(this.top, 1 / stat, 1 / (this.top - this.bot), 0); oblique(a, a - 46, s, this.top, this.bot, this.vp[2]);
  }
  pass(k, draw) { const { R } = this, cl = R.getClearColor(this.cc), ca = R.getClearAlpha(), au = R.autoClear, t = k === 3 ? this.own : k === 2 ? this.stat : this.dyn; R.setClearColor(0xffffff, 1); R.autoClear = false; if (k < 2) { t.viewport.set(k * this.D, 0, this.D, this.D); t.scissor.set(k * this.D, 0, this.D, this.D); t.scissorTest = true; } R.setRenderTarget(t); R.clear(true, true, false); this.cam.projectionMatrix.copy(this.vp[k]); draw(k === 3 ? this.ownScene : this.scene, this.cam); R.setRenderTarget(null); R.autoClear = au; R.setClearColor(cl, ca); }
  // центр квадрата k — точка уваги (x, y, z); зсув кроком у 8 текселів
  // дно — завжди під землею острова: з парашута земля лежала нижче дна, і айфон (глибина з комою, порівняння не обрізається до 1) малював увесь квадрат темним, а ПК губив у ньому тіні
  fit(k, x, y, z) { const s = this.sz[k], q = s / this.D * 8, X = Math.round((x - y * SX) / q) * q - s / 2, Z = Math.round((z - y * SZ) / q) * q - s / 2, top = y + (k ? 60 : 40), bot = Math.min(y - (k ? 24 : 12), this.bot); oblique(X, Z, s, top, bot, this.vp[k]); this.next = this.next || [[], []]; const n = this.next[k]; n[0] = X; n[1] = Z; n[2] = top; n[3] = bot; }
  /* квадрат на весь кадр: (x0, z0)…(x1, z1) — видима земля на площині сонця. Сторона — сходинками ×1,25 із запасом, і поки кадр у ньому, він стоїть: тіні не ворушаться, а нерухомий світ не перемальовується.
     → 0 — вистачає карти острова, 1 — квадрат той самий, 2 — новий, малювати */
  cover(x0, z0, x1, z1, fresh) { const c = this.cov || (this.cov = { s: 0, x: 0, z: 0 }), need = Math.max(x1 - x0, z1 - z0); if (need > (c.s ? 470 : 430)) { c.s = 0; return 0; } if (!fresh && c.s && need > c.s * .56 && x0 >= c.x && z0 >= c.z && x1 <= c.x + c.s && z1 <= c.z + c.s) return 1;
    const s = 64 * 1.25 ** Math.max(0, Math.ceil(Math.log(need * 1.1 / 64) / Math.log(1.25))), q = s / this.D * 8; c.s = s; c.x = Math.round(((x0 + x1 - s) / 2) / q) * q; c.z = Math.round(((z0 + z1 - s) / 2) / q) * q; return 2; }
  fitCover() { const c = this.cov, n = (this.next = this.next || [[], []])[1]; oblique(c.x, c.z, c.s, this.top, this.bot, this.vp[1]); n[0] = c.x; n[1] = c.z; n[2] = this.top; n[3] = this.bot; }
  useCover() { const n = this.next[1], s = this.cov.s; G.uDSM.value[0].set(1e6, 1e6, 1, 1); G.uDSM.value[1].set(n[0], n[1], 1 / s, 1 / s); G.uDSD.value[1].set(n[2], 1 / this.D, 1 / (n[2] - n[3]), Math.max(.03, .4 * s / this.D)); G.uDSOn.value = 1; }
  // після малювання квадрата — віддати його матеріалам
  use(k) { const n = this.next[k], s = this.sz[k]; G.uDSM.value[k].set(n[0], n[1], 1 / s, 1 / s); G.uDSD.value[k].set(n[2], 1 / this.D, 1 / (n[2] - n[3]), k ? .03 : .012); G.uDSOn.value = 1; }
  // руки: центр — трохи попереду очей
  near(x, y, z) { if (!this.own) { this.own = depthTarget(1024, 1024); G.uNS.value = this.own.depthTexture; } const s = 1.6, q = s / 1024 * 4, X = Math.round((x - y * SX) / q) * q - s / 2, Z = Math.round((z - y * SZ) / q) * q - s / 2, top = y + .9, bot = y - .9; oblique(X, Z, s, top, bot, this.vp[3]); G.uNSM.value.set(X, Z, 1 / s, 1 / s); G.uNSD.value.set(top, 1 / 1024, 1 / (top - bot), 1); }
  dispose() { this.stat.dispose(); this.dyn.dispose(); if (this.own) this.own.dispose(); }
}
