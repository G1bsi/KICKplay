/* Спільна гучність сайту: одне число на всі режими. Усе, що грає сторінка (Web Audio і <audio>), виходить тихішим у LOUD разів;
   повзунки гучності всередині режимів працюють як завжди. Підключається першим скриптом у <head>, ще до звуків.
   Міняєш LOUD — підніми ?v= у сторінках (файл із версією браузер тримає рік). */
(() => {
  const LOUD = 0.4;                                  // 1 — як було; 0.4 ≈ −8 дБ
  const AC = window.AudioContext || window.webkitAudioContext, B = window.BaseAudioContext || AC, OUT = new WeakMap();
  try {
    const d = AC && (Object.getOwnPropertyDescriptor(AC.prototype, 'destination') || Object.getOwnPropertyDescriptor(B.prototype, 'destination'));
    // лише для живого контексту: OfflineAudioContext (розкодування) не чіпаємо
    if (d && d.get) Object.defineProperty(AC.prototype, 'destination', { configurable: true, enumerable: true, get() {
      let g = OUT.get(this); if (!g) { g = this.createGain(); g.gain.value = LOUD; g.connect(d.get.call(this)); OUT.set(this, g); } return g;
    } });
  } catch (e) { /* звук лишиться гучнішим */ }
  try {
    const P = HTMLMediaElement.prototype, v = Object.getOwnPropertyDescriptor(P, 'volume'), play = P.play, SET = new WeakMap();
    const own = el => SET.has(el) ? SET.get(el) : 1;   // гучність, яку просив код
    Object.defineProperty(P, 'volume', { configurable: true, enumerable: true, get() { return own(this); }, set(x) { v.set.call(this, x * LOUD); SET.set(this, +x); } });
    P.play = function () { try { v.set.call(this, own(this) * LOUD); } catch (e) { /* ок */ } return play.apply(this, arguments); };
  } catch (e) { /* ок */ }
})();
