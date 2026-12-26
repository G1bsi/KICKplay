/* Шарики 3 — вмикач. Стоїть замість рядків mb2-core.js і mb2.js в index.html.
   За замовчуванням вантажить теперішні Шарики; ?marbles3=1 (або localStorage kp_marbles3='1') — нові; ?marbles3=0 — вимкнути.
   Нові потребують WebGL2 і нової three; якщо їх нема — чесно лишаються теперішні. */
(function () {
  var on = false, v = '20261225k', m = /[?&]marbles3=([01])/.exec(location.search);
  try { if (m) localStorage.setItem('kp_marbles3', m[1]); on = localStorage.getItem('kp_marbles3') === '1'; } catch (e) { on = !!m && m[1] === '1'; }
  if (on) { try { var c = document.createElement('canvas').getContext('webgl2'); on = !!c && typeof createImageBitmap === 'function' && !!window.THREE && +THREE.REVISION > 180; if (c) { var x = c.getExtension('WEBGL_lose_context'); x && x.loseContext(); } } catch (e) { on = false; } }
  window.KP_MARBLES3 = on; window.KP_MARBLES3_V = v;
  var L = on ? ['marbles3/mb2-core.js', 'marbles3/mb3-geo.js', 'marbles3/mb3-specs.js', 'marbles3/mb3-specs2.js', 'marbles3/mb3-map.js', 'marbles3/mb3-look.js', 'marbles3/mb3-look2.js', 'marbles3/mb3-live.js', 'marbles3/mb3.js'] : ['marbles2/mb2-core.js', 'marbles2/mb2.js'];
  if (on) document.write('<link rel="stylesheet" href="/assets/marbles3/mb3.css?v=' + v + '">');
  document.write(L.map(function (s) { return '<script src="/assets/' + s + '?v=' + (on ? v : s.indexOf('core') > 0 ? '20261216a' : '20261225b') + '"><\/script>'; }).join(''));
})();
