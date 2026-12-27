// Скопіювати текст. Спершу — звичайний спосіб браузера; він відмовляє, коли сторінка без https, у вікні без фокусу чи без дозволу, — тоді старий: виділити й скопіювати. Повертає, чи вийшло.
export async function copyText(text) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* пробуємо інакше */ }
  const was = document.activeElement, t = document.createElement('textarea'); t.value = text; t.readOnly = true; t.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0'; document.body.append(t); t.focus({ preventScroll: true }); t.select(); t.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* не дав */ } t.remove(); if (was && was.focus) was.focus({ preventScroll: true }); return ok;
}
