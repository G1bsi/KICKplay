// Турнірна сітка на будь-яку кількість учасників (1…100).
//   • великий матч: 100 → 50 → 25 → 10 → 1; якщо людей менше — починаємо з тієї фази, до якої вони дотягують;
//   • мале лобі (2–8): ніхто не вилітає, 3–5 раундів на очки за місце (перемагає сума);
//   • один гравець — просто забіг.

export const POINTS = [10, 7, 5, 4, 3, 2, 1, 1];

// фаза, з якої починає n живих: скільки проходить далі і який тип карти потрібен
export function phase(n) {
  if (n > 50) return { key: 'r1', label: 'Мясорубка', types: ['race'], out: Math.ceil(n / 2) };
  if (n > 25) return { key: 'r2', label: 'Отбор', types: ['survival', 'hunt', 'race'], out: Math.ceil(n / 2) };
  if (n > 12) return { key: 'r3', label: 'Полуфинал', types: ['hunt', 'survival', 'race'], out: Math.min(10, Math.max(2, Math.round(n * 0.4))) };
  return { key: 'final', label: 'Финал', types: ['final', 'race'], out: 1 };
}

// режим матчу за кількістю учасників на старті
export function matchMode(n) {
  if (n <= 1) return { mode: 'solo', rounds: 1 };
  if (n <= 8) return { mode: 'points', rounds: n <= 4 ? 3 : n <= 6 ? 4 : 5 };
  return { mode: 'knockout' };
}

// командні раунди можливі лише коли живі діляться на 2 або 3 рівні команди
export function teamSizes(n) { return [2, 3].filter(k => n >= k * 2 && n % k === 0); }

// карта для раунду: потрібний тип і щоб кількість людей підходила; нема такої — найближча (fallback: true)
export function pickMap(pool, types, n, rand = Math.random) {
  for (const t of types) {
    const ok = pool.filter(m => m.type === t && n >= m.min && n <= m.max);
    if (ok.length) return { map: ok[Math.floor(rand() * ok.length)], fallback: t !== types[0] };
  }
  const any = pool.slice().sort((a, b) => dist(a, n) - dist(b, n))[0];
  return { map: any, fallback: true };
}
const dist = (m, n) => n < m.min ? m.min - n : n > m.max ? n - m.max : 0;
