/* KPS — короткі звуки з файлів (public/sfx/*.mp3, згенеровано ElevenLabs) через WebAudio.
   Буфер декодується один раз; кожне відтворення — новий BufferSource, тож часті клацання
   (стрілка рулетки, кілочки Плинко) накладаються без затримок, а rate міняє висоту. */
(function () {
  const V = '20261211c';
  let AC = null;
  const BUF = {}, LOAD = {};
  function ctx() {
    try {
      if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
    } catch (e) {}
    return AC;
  }
  // декодуємо офлайн-контекстом — можна ще до першого кліку (звичайний AudioContext до жесту «спить»)
  let OFF = null;
  function decoder() {
    try { if (!OFF) OFF = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100); } catch (e) {}
    return OFF;
  }
  function load(n) {
    if (LOAD[n]) return LOAD[n];
    LOAD[n] = fetch('/assets/sfx/' + n + '.mp3?v=' + V)
      .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(ab => new Promise((res, rej) => { const d = decoder() || ctx(); d.decodeAudioData(ab, res, rej); }))
      .then(b => (BUF[n] = b))
      .catch(() => { delete LOAD[n]; return null; });
    return LOAD[n];
  }
  // play(name, гучність 0..1, швидкість/висота, панорама -1..1 (ліворуч/праворуч))
  function play(n, vol, rate, pan) {
    const b = BUF[n];
    if (!b) { load(n); return; }
    const a = ctx(); if (!a) return;
    try {
      const s = a.createBufferSource(), g = a.createGain();
      s.buffer = b; if (rate) s.playbackRate.value = rate;
      g.gain.value = vol == null ? 1 : vol;
      s.connect(g);
      if (pan && a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(a.destination); }
      else g.connect(a.destination);
      s.start();
    } catch (e) {}
  }
  // loop(name, гучність, довжина петлі в секундах) — фон, що грає по колу; повертає { set(гучність, плавність), stop() }.
  // Файл петлі: [петля][перші 0.4 с петлі ще раз], грається відрізок 0.1 … 0.1+len — так шов не чути навіть із паузою mp3-кодека.
  function loop(n, vol, len) {
    const h = { g: null, s: null, vol: vol || 0, dead: false,
      set(v, t) { h.vol = v; if (h.g) { try { const a = ctx(); h.g.gain.cancelScheduledValues(a.currentTime); h.g.gain.setTargetAtTime(v, a.currentTime, t || 0.3); } catch (e) {} } },
      stop() { h.dead = true; try { if (h.s) h.s.stop(); } catch (e) {} h.s = null; } };
    load(n).then(b => {
      if (!b || h.dead) return; const a = ctx(); if (!a) return;
      try {
        const s = a.createBufferSource(), g = a.createGain();
        s.buffer = b; s.loop = true; if (len && b.duration > len + 0.15) { s.loopStart = 0.1; s.loopEnd = 0.1 + len; }
        g.gain.value = h.vol; s.connect(g); g.connect(a.destination); s.start(); h.s = s; h.g = g;
      } catch (e) {}
    });
    return h;
  }
  // одразу — лише звуки «Дефолта» (він вибраний при відкритті); «Плинко» бере свої, коли його навели чи вибрали (kpWarmMode в app.js)
  ['rl-tick', 'rl-whoosh', 'rl-win'].forEach(load);
  window.KPS = { ctx, load, play, loop };
})();
