/* ── сумісність коду, написаного під three r128, з новою версією ──
   Вставляється в кінець public/vendor/three-r187.js (tools/build_three.py). Мета — щоб усі режими виглядали
   й поводились як на r128 без переписування кожного:
   - кольори «як є», без авто-перерахунку sRGB (r128 не мав керування кольором);
   - старі encoding / outputEncoding → нові colorSpace / outputColorSpace; рендерер за замовчуванням виводить лінійно, як r128;
   - «старе» світло: r155+ прибрав режим, у якому сила всіх ламп множилась на π, і змінив згасання точкових ламп — повертаємо обидва;
   - InstancedMesh сам перераховує межу інстансів, коли вони рухаються (інакше нова версія відсікає їх за першою межею);
   - EffectComposer (сяйво) пише кадр уже з тоновою кривою й у sRGB — як r128, де світіння рахувалось у «видимих» яскравостях. */
(function (T) {
  'use strict';
  const B = Object.assign({}, T);   // оригінальні класи (підкласи нижче їх розширюють)

  // ── кольори й кодування ──
  T.ColorManagement.enabled = false;
  T.LinearEncoding = 3000; T.sRGBEncoding = 3001;
  Object.defineProperty(T.Texture.prototype, 'encoding', { configurable: true,
    get() { return this.colorSpace === T.SRGBColorSpace ? 3001 : 3000; },
    set(e) { this.colorSpace = e === 3001 ? T.SRGBColorSpace : T.NoColorSpace; } });
  Object.defineProperty(B.WebGLRenderer.prototype, 'outputEncoding', { configurable: true,
    get() { return this.outputColorSpace === T.SRGBColorSpace ? 3001 : 3000; },
    set(e) { this.outputColorSpace = e === 3001 ? T.SRGBColorSpace : T.LinearSRGBColorSpace; } });
  T.WebGLRenderer = class WebGLRenderer extends B.WebGLRenderer {
    constructor(p) { super(p); this.outputColorSpace = T.LinearSRGBColorSpace; }   // r128 за замовчуванням не кодував вихід
  };

  // ── шейдери: старі назви шматків і «старе» світло ──
  const C = T.ShaderChunk;
  C.encodings_fragment = C.colorspace_fragment;
  C.encodings_pars_fragment = C.colorspace_pars_fragment;
  const patch = (key, from, to) => {
    if (C[key].indexOf(from) < 0) { console.warn('[three-compat] не знайдено в ' + key + ': ' + from.slice(0, 60)); return; }
    C[key] = C[key].split(from).join(to);
  };
  const L = 'lights_pars_begin';
  patch(L, 'vec3 irradiance = ambientLightColor;', 'vec3 irradiance = ambientLightColor * PI;');
  patch(L, 'vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );', 'vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight ) * PI;');
  patch(L, 'light.color = directionalLight.color;', 'light.color = directionalLight.color * PI;');
  patch(L, 'light.color = pointLight.color;', 'light.color = pointLight.color * PI;');
  patch(L, 'light.color = spotLight.color * spotAttenuation;', 'light.color = spotLight.color * PI * spotAttenuation;');
  // згасання як у r128: лінійно до distance (з показником decay), без distance — без згасання
  patch(L, 'float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );',
    'if ( cutoffDistance > 0.0 && decayExponent > 0.0 ) return pow( saturate( - lightDistance / cutoffDistance + 1.0 ), decayExponent );\n\treturn 1.0;\n\tfloat distanceFalloff = 1.0;');
  T.PointLight = class PointLight extends B.PointLight {
    constructor(color, intensity, distance, decay = 1) { super(color, intensity, distance, decay); }   // r128: decay за замовчуванням 1
  };
  T.SpotLight = class SpotLight extends B.SpotLight {
    constructor(color, intensity, distance, angle, penumbra, decay = 1) { super(color, intensity, distance, angle, penumbra, decay); }
  };

  // ── матеріали: прапорці, яких більше немає (skinning, morphTargets), тихо пропускаємо ──
  const setValues = T.Material.prototype.setValues;
  T.Material.prototype.setValues = function (v) {
    if (v && ('skinning' in v || 'morphTargets' in v || 'morphNormals' in v)) { v = Object.assign({}, v); delete v.skinning; delete v.morphTargets; delete v.morphNormals; }
    return setValues.call(this, v);
  };

  // ── дрібне API, що зникло ──
  if (!T.Quaternion.slerp) T.Quaternion.slerp = (qa, qb, qm, t) => qm.slerpQuaternions(qa, qb, t);

  // ── InstancedMesh: межа інстансів рахується наново, щойно матриці або кількість змінились ──
  // (нова версія рахує її один раз; режими, що додають інстанси пізніше або рухають їх, інакше «зникали» б за кадром)
  const _m = new T.Matrix4(), _s = new T.Sphere();
  T.InstancedMesh = class InstancedMesh extends B.InstancedMesh {
    constructor(geometry, material, count) {
      super(geometry, material, count);
      let own = null, auto = null, key = '';
      Object.defineProperty(this, 'boundingSphere', { configurable: true, enumerable: true,
        get: () => {
          if (own) return own;
          const g = this.geometry, k = this.instanceMatrix.version + '/' + this.count + '/' + g.uuid + '/' + (g.boundingSphere ? 1 : 0);
          if (!auto || k !== key) {
            if (!g.boundingSphere) g.computeBoundingSphere();
            key = this.instanceMatrix.version + '/' + this.count + '/' + g.uuid + '/1';
            auto = auto || new T.Sphere(); auto.makeEmpty();
            for (let i = 0; i < this.count; i++) { this.getMatrixAt(i, _m); _s.copy(g.boundingSphere).applyMatrix4(_m); auto.union(_s); }
          }
          return auto;
        },
        set: v => { own = v; } });
    }
  };

  // ── сяйво: кадр у буфері вже з тоновою кривою й у sRGB (як r128), а на екран — сирою копією ──
  if (B.EffectComposer && T.ShaderPass && T.CopyShader) {
    const flag = c => { for (const rt of [c.renderTarget1, c.renderTarget2]) if (rt) rt.isXRRenderTarget = true; };
    T.EffectComposer = class EffectComposer extends B.EffectComposer {
      constructor(renderer, rt) {
        super(renderer, rt); flag(this);
        this._legacyOut = new T.ShaderPass(T.CopyShader); super.addPass(this._legacyOut);
      }
      addPass(pass) {
        const i = this.passes.indexOf(this._legacyOut); if (i >= 0) this.passes.splice(i, 1);
        super.addPass(pass); this.passes.push(this._legacyOut);
      }
      reset(rt) { super.reset(rt); flag(this); }
    };
  }
})(window.THREE);
