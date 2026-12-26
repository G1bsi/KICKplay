/* ══════════════════════════════════════════════════════════════
   eggs-host.js — «Egg Guys» у панелі стрімера: плитка режиму й повноекранне вікно з грою (/assets/eggs/index.html?host=1).
   Сама гра, лобі й правила — у public/eggs/index.html; реле для глядачів — ws-eggs.js.
   Переможець (лише живий глядач, не бот) приходить звідти повідомленням і йде в addWinner.
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
// На сайті плитка є лише там, де сервер прислав newModes (тестовий профіль TEST_CHANNELS або NEW_MODES=all); на локалці — завжди.
const addTile = () => { if (typeof GAME_MODES === 'undefined' || GAME_MODES.find(m => m.id === 'eggs')) return false; GAME_MODES.push({ id: 'eggs', icon: '🥚', label: 'Чипи Гайс' }); return true; };
if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) addTile();
window.kpEggsAllow = () => { if (addTile() && window.kpBuildModeTiles) window.kpBuildModeTiles(); };
let ov = null, fr = null;
// нова гра (eggs2, поки без глядачів по мережі); ?eggs2=0 в адресі повертає стару
const NEW = new URLSearchParams(location.search).get('eggs2') !== '0';
// навели на картку режиму чи вибрали її — тихо докачуємо в кеш браузера three для гри, щоб вікно відкрилось одразу (саму гру не запускаємо: вона відкриває лобі глядачам)
let warmed = false;
if (window.KPWarm) KPWarm.on('eggs', () => {
  if (warmed || NEW) return; warmed = true;
  const B = 'https://cdn.jsdelivr.net/npm/three@0.170.0/', J = 'examples/jsm/', P = J + 'postprocessing/', S = J + 'shaders/';
  for (const f of ['build/three.module.js', P + 'EffectComposer.js', P + 'RenderPass.js', P + 'GTAOPass.js', P + 'UnrealBloomPass.js', P + 'OutputPass.js', P + 'ShaderPass.js', P + 'MaskPass.js', P + 'Pass.js',
    S + 'CopyShader.js', S + 'PoissonDenoiseShader.js', S + 'GTAOShader.js', S + 'LuminosityHighPassShader.js', S + 'OutputShader.js', J + 'math/SimplexNoise.js']) {
    const l = document.createElement('link'); l.rel = 'prefetch'; l.as = 'script'; l.crossOrigin = 'anonymous'; l.href = B + f; document.head.appendChild(l);
  }
});
function startEggs() {
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'eggs-overlay'; ov.style.cssText = 'position:fixed;inset:0;z-index:9000;background:#bfe6ff;display:none';
    document.body.appendChild(ov);
  }
  if (!fr) {
    fr = document.createElement('iframe'); fr.title = 'Чипи Гайс'; fr.allow = 'autoplay; fullscreen; clipboard-write'; fr.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0';
    const only = window.KPDuo && KPDuo.only ? KPDuo.only() : null; fr.src = (NEW ? '/assets/eggs2/host.html?host=1' : '/assets/eggs/index.html?host=1') + (only ? '&only=' + only : ''); ov.insertBefore(fr, ov.firstChild);
    fr.onload = () => { try { fr.contentWindow.focus(); } catch (e) { /* ок */ } };
  }
  ov.style.display = 'block'; if (typeof phase !== 'undefined') phase = 'idle';
}
function closeEggsOverlay() {
  if (fr) {
    let g = null; try { g = fr.contentWindow.EGGS; } catch (e) { /* ок */ }
    if (g && g.SH && !confirm('Шоу ещё идёт. Закрыть игру для всех зрителей?')) return;
    try { if (g) g.netClose(); } catch (e) { /* ок */ }
    const f = fr; fr = null; setTimeout(() => f.remove(), 150);   // дати сторінці сказати глядачам, що гру закрито
  }
  if (ov) ov.style.display = 'none'; if (typeof phase !== 'undefined' && typeof gameMode !== 'undefined' && gameMode === 'eggs') phase = 'idle';
}
addEventListener('message', e => {
  if (e.origin !== location.origin || !fr || e.source !== fr.contentWindow || !e.data) return;
  if (e.data.eggs === 'close') return closeEggsOverlay();
  if (e.data.eggs !== 'winner') return;
  if (typeof isBlacklisted === 'function' && isBlacklisted(String(e.data.nick))) return;   // заблокували, поки йшло шоу
  try { if (typeof addWinner === 'function') addWinner(String(e.data.nick).slice(0, 60), { quiet: true }); } catch (err) { console.warn('[eggs] addWinner', err); }
});
window.startEggs = startEggs; window.closeEggsOverlay = closeEggsOverlay;
})();
