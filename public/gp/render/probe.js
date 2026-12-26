/* render/probe.js — навколишній світ для відблисків на лаку: кубмапа довкола головної машини.
   За кадр перемальовуємо одну-дві грані (сцена без машин і глядачів), mip-рівні дають розмиті відбиття для шорстких матеріалів. */
import { G } from './glsl.js';
const T3 = window.THREE;
export class Probe {
  constructor(renderer, size = 192) {
    this.r = renderer; this.t = new T3.WebGLCubeRenderTarget(size, { type: T3.HalfFloatType, generateMipmaps: true, minFilter: T3.LinearMipmapLinearFilter, magFilter: T3.LinearFilter, depthBuffer: true }); this.cc = new T3.CubeCamera(0.4, 4000, this.t); this.cc.coordinateSystem = renderer.coordinateSystem; this.cc.updateCoordinateSystem(); this.k = 0; this.ready = false; this.L = Math.log2(size) - 1;
  }
  // scene — що видно у відблисках; pos — де стоїть машина; all — намалювати всі грані одразу (зміна кадру)
  update(scene, pos, all, per = 1) {
    const r = this.r, cc = this.cc, old = G.uRaw.value, au = r.autoClear; cc.position.copy(pos); cc.updateMatrixWorld(true); G.uRaw.value = 1; r.autoClear = true; const n = all || !this.ready ? 6 : per;
    for (let i = 0; i < n; i++) { const f = n === 6 ? i : this.k = (this.k + 1) % 6; this.t.texture.generateMipmaps = i === n - 1; r.setRenderTarget(this.t, f); r.render(scene, cc.children[f]); }
    r.setRenderTarget(null); r.autoClear = au; G.uRaw.value = old; G.uEnv.value = this.t.texture; this.ready = true;
  }
  dispose() { this.t.dispose(); }
}
