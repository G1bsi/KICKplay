/* ══════════════════════════════════════════════════════════════
   kpwarm.js — тихий прогрів 3D-режимів, щоб гра відкривалась одразу й перші кадри не завмирали.
     KPWarm.on(режим, fn) — навели на картку режиму, вибрали її або навели на «СТАРТ» — викликати fn (один раз за наведення);
     KPWarm.gpu({ renderer, scene, camera, composer, targets, frame, alive }) — скласти всі шейдери сцени паралельно, не спиняючи сторінку
       (без цього браузер складає їх по одному в першому ж кадрі: «Нищий кейс» так завмирав на 4–5 с), залити текстури порціями,
       а наприкінці намалювати один справжній кадр. targets — буфери, у які сцену малюють (дзеркало, сяйво): для кожного свої шейдери.
     KPWarm.env(renderer, pm => pm.fromScene(…)) — карта відбиттів для металу, теж без зупинки сторінки.
   Підключати після three.js і app.js, до скриптів режимів. Сам нічого не качає.
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const later = window.requestIdleCallback ? () => new Promise(r => requestIdleCallback(() => r(), { timeout: 50 })) : () => new Promise(r => setTimeout(r, 0));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function on(mode, fn) {
    const tile = e => e.target && e.target.closest && e.target.closest('.mode-tile[data-mode="' + mode + '"]'), idle = () => typeof phase === 'undefined' || phase === 'idle' || phase === 'done';
    const go = () => { if (idle()) fn(); };
    let t = 0;
    const bind = () => {
      const grid = document.getElementById('mode-grid'), start = document.querySelector('.hero-start');
      if (grid) {
        grid.addEventListener('pointerover', e => { clearTimeout(t); if (tile(e)) t = setTimeout(go, 120); }, { passive: true });
        grid.addEventListener('focusin', e => { if (tile(e)) go(); });
        grid.addEventListener('click', e => { if (tile(e)) go(); });
      }
      const T = grid && grid.querySelector('.mode-tile[data-mode="' + mode + '"]'); if (T && T.matches(':hover')) t = setTimeout(go, 120);   // скрипт режиму приїхав саме через це наведення
      if (start) for (const ev of ['pointerenter', 'focus']) start.addEventListener(ev, () => { if (typeof gameMode !== 'undefined' && gameMode === mode) go(); }, { passive: true });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
  }

  // роботу дробимо: не більше ~8 мс поспіль, далі віддаємо кадр сторінці
  function pacer() { let t = performance.now(); return async () => { if (performance.now() - t > 8) { await later(); t = performance.now(); } }; }

  async function gpu(o) {
    const r = o.renderer, scene = o.scene, cam = o.camera, alive = o.alive || (() => true), T = window.THREE, step = pacer();
    if (typeof r.compile !== 'function' || !r.info || !r.info.programs) { if (o.frame) o.frame(); return; }
    scene.updateMatrixWorld(true);
    const objs = [], seen = new Set(), tex = new Set();
    scene.traverse(q => {
      if (!(q.isMesh || q.isPoints || q.isLine || q.isSprite) || !q.material) return;
      const ms = [].concat(q.material), key = ms.map(m => m.uuid).join() + (q.receiveShadow ? 1 : 0) + (q.isInstancedMesh ? 1 : 0);
      for (const m of ms) for (const k in m) { const t = m[k]; if (t && t.isTexture && !t.isRenderTargetTexture && t.image) tex.add(t); }
      if (!seen.has(key)) { seen.add(key); objs.push(q); }
    });
    const was = r.getRenderTarget(), into = (rt, sc, c, base) => { r.setRenderTarget(rt || null); try { r.compile(sc, c, base); } catch (e) { console.warn('[warm]', e); } r.setRenderTarget(was); };
    for (const rt of o.targets || [null]) for (const q of objs) { into(rt, { traverse: f => f(q), traverseVisible() {} }, cam, scene); await step(); if (!alive()) return; }
    // шейдери сяйва
    if (o.composer) {
      const quad = new T.Mesh(), oc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), one = (m, rt) => { if (m) { quad.material = m; into(rt, quad, oc); } };
      for (const p of o.composer.passes) {
        const fq = p._fsQuad || p.fsQuad; if (!fq || !fq._mesh) continue; quad.geometry = fq._mesh.geometry;   // та сама форма, що й у проходу: інша — інший шейдер
        if (p.separableBlurMaterials) { one(p.materialHighPassFilter, p.renderTargetBright); for (const m of p.separableBlurMaterials) one(m, p.renderTargetsHorizontal[0]); one(p.compositeMaterial, p.renderTargetsHorizontal[0]); one(p.blendMaterial, o.composer.readBuffer); }
        else if (p.material && p.uniforms) one(p.material, null);
        await step();
      }
    }
    if (r.initTexture) for (const t of tex) { const im = t.image; if (im.width || im.videoWidth || (im.data && im.data.length)) { try { r.initTexture(t); } catch (e) { /* намалюється в кадрі */ } } await step(); if (!alive()) return; }
    for (const t0 = Date.now(); Date.now() - t0 < 20000 && r.info.programs.some(p => p.isReady && !p.isReady());) await sleep(20);
    if (!alive()) return;
    await later();
    // один справжній кадр; у ньому — все, навіть те, що зараз поза екраном: форми теж заливаються заздалегідь
    if (o.frame) { const cut = []; scene.traverse(q => { if (q.frustumCulled) { cut.push(q); q.frustumCulled = false; } }); try { o.frame(); } finally { for (const q of cut) q.frustumCulled = true; } }
  }
  // карта відбиттів (PMREM). Її шейдер відеокарта складає ~0,2 с, і three чекає на нього стоячи. Тож спершу — «сухий» прохід: ті самі матеріали лише
  // віддаються на складання, далі чекаємо, не спиняючи сторінку, і тоді рахуємо по-справжньому. make — pm => pm.fromScene(…) або pm.fromEquirectangular(…)
  async function env(r, make) {
    const pm = new window.THREE.PMREMGenerator(r);
    try {
      if (typeof pm._renderCube === 'function' && pm._boxMesh && pm._cubeCamera && r.info && r.info.programs) {
        pm._renderCube = function (target, lod, material) { const was = r.getRenderTarget(); r.setRenderTarget(target); this._boxMesh.material = material; try { r.compile(this._boxMesh, this._cubeCamera.children[0]); } finally { r.setRenderTarget(was); } };
        try { make(pm).dispose(); } catch (e) { console.warn('[warm]', e); }
        delete pm._renderCube;
        for (const t0 = Date.now(); Date.now() - t0 < 5000 && r.info.programs.some(p => p.isReady && !p.isReady());) await sleep(16);
      }
      return make(pm).texture;
    } finally { pm.dispose(); }
  }
  window.KPWarm = { on, gpu, env, later };
})();
