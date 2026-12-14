/* Підключення three.js на всіх сторінках. За замовчуванням — нова версія r187 одним файлом (public/vendor/three-r187.js,
   збирає tools/build_three.py; у ній же шар сумісності з кодом під r128). ?three=old у адресі — запасна стара r128,
   якщо в якомусь режимі нова раптом поведеться не так. Підключати синхронно, до скриптів режимів. */
(function () {
  var old = /[?&]three=old\b/.test(location.search);
  var src = old
    ? ['https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js',
       '/assets/vendor/GLTFLoader.js', '/assets/vendor/SkeletonUtils.js']
    : ['/assets/vendor/three-r187.js?v=20261216a'];
  document.write(src.map(function (s) { return '<script src="' + s + '"><\/script>'; }).join(''));
})();
