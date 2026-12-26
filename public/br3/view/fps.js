/* br3/view/fps.js — лічильник кадрів у кутку: /br3?…&fps=1. Лише щоб перевіряти на справжніх телефонах і слабких комп'ютерах: без цього слова в адресі гра файла не вантажить.
   Рядок 1: кадрів за секунду зараз · найгірша секунда за хвилину · найдовший кадр за 5 с (мс). Рядок 2: розмір картинки, яку малює відеокарта · сходинка якості (лёгкая — телефонна сцена) · мс відеокарти, якщо браузер їх дає */
export function show(game) {
  const e = document.createElement('div'); e.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99999;padding:5px 9px;background:rgba(0,0,0,.78);color:#fff;font:600 13px/1.4 ui-monospace,Consolas,monospace;white-space:pre;pointer-events:none;border-radius:5px'; document.body.append(e);
  const long = [], sec = []; let n = 0, t0 = performance.now(), last = t0;
  const tick = t => { requestAnimationFrame(tick); const d = t - last; last = t; if (document.hidden || d > 2000) { n = 0; t0 = t; return; } n++; long.push([t, d]); while (long.length && t - long[0][0] > 5000) long.shift(); if (t - t0 < 1000) return;
    const f = n * 1000 / (t - t0); n = 0; t0 = t; const G = game(), S = G && (G.S || G.stage), c = document.querySelector('canvas'); if (S) { sec.push(f); if (sec.length > 60) sec.shift(); } let m = 0; for (const q of long) if (q[1] > m) m = q[1];
    const s = S && S.stats, w = S && S.post ? [S.post.rw, S.post.rh] : c ? [c.width, c.height] : [0, 0]; e.textContent = `${f.toFixed(0)} к/с   худшая ${sec.length ? Math.min(...sec).toFixed(0) : '—'}   пауза ${m.toFixed(0)} мс\n${w[0]}×${w[1]}   ${s ? (s.q < 0 ? 'лёгкая' : 'качество ' + s.q) : ''}${s && s.gpu ? '   видео ' + s.gpu.toFixed(1) + ' мс' : ''}`; };
  requestAnimationFrame(tick);
}
