/* core/lobby.js — карта ДО бою (задум власника): острів згори на екрані стрімера, чат пише клітинки, стрімер звужує зону й будь-коли відкриває фінал на тому, що лишилось — від однієї клітинки до всієї карти.
   Спільне для сервера (ws-br3.js) і гри без сервера (view/show.js, view/lobby.js). Без DOM і таймерів: хто й коли тисне — вирішує той, хто викликає.
   «Стояти в центрі» не допомагає: кожне звуження ділить зону прямою лінією навпіл і лишає випадкову половину — де лінія, байдуже, у КОЖНОЇ клітинки рівно 1/2. А ракети летять по випадковому живому бійцю: де натовп, там і небезпечніше.
     На карті людей скільки завгодно (CROWD — запобіжник), у бій поміщається FIGHT: зайвих відсіює жереб — L.pick(FIGHT).
     const L = makeLobby({ rnd, cap });   L.zone {x, y, w, h} — прямокутник у клітинках (стовпець і рядок лівої верхньої);   L.stage — скільки разів звужено;   L.locked — вхід закрито (після першого звуження)
     L.put(ключ, {nick, plat, kind, cell}) → 'in' новий · 'move' перейшов · 'same' · 'zone' клітинка поза зоною · 'locked' вхід закрито · 'dead' уже вибув · 'full' · 'bad'
     L.narrow() → {from, to, dead, out: [бійці]} | null     100 клітинок → 50 → 25 → 10–15 → … → 1; на мертвій половині всі вибувають. Якщо на одній половині жодної людини (kind 2 — бот, не рахується) — лишається та, де люди є
     L.strike() → {x, y, w, h, hit: [бійці]} | null         ракети по 2×2 або 3×3 довкола випадкового живого: хто там стоїть, вибуває ОДРАЗУ, без попередження — у глядачів різна затримка стріму (слово власника); усіх до одного не вбиває (null)
     L.live() · L.n() · L.counts(Uint16Array(100)) · L.kill(список) · L.remove(ключ) · L.area() → {x, y, w, h} | null (уся карта) для makeMatch · L.pick(скільки) → хто йде в бій · L.reset() */
export const CROWD = 20000, FIGHT = 200, fightOf = z => Math.min(FIGHT, z.w * z.h * 100);   // CROWD — лише запобіжник пам'яті: для стрімера карта без ліміту (рішення власника 26.12.2026); у бою до 200, на одній клітинці — сотня
export const inZone = (z, c) => { const x = c % 10, y = c / 10 | 0; return x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h; };
export const minutes = z => { const q = Math.sqrt(z.w * z.h), T = [[1, 1.5], [2, 2.5], [3, 4], [5, 5.5], [7, 6], [10, 9]]; for (let i = 1; i < T.length; i++) if (q <= T[i][0]) return T[i - 1][1] + (T[i][1] - T[i - 1][1]) * Math.max(0, q - T[i - 1][0]) / (T[i][0] - T[i - 1][0]); return 9; };   // скільки приблизно триває бій на такій площі
export const zoneName = z => z.w * z.h >= 100 ? 'Весь остров' : z.w * z.h === 1 ? 'Клетка ' + 'ABCDEFGHIJ'[z.x] + (z.y + 1) : `Зона ${z.w}×${z.h}`;
export function makeLobby({ rnd = Math.random, cap = CROWD } = {}) {
  const P = new Map(), rng = (a, b) => a + Math.min(b - a, Math.floor(rnd() * (b - a + 1)));
  const folk = all => { const m = all.filter(p => p.kind !== 2); return m.length ? m : all; };   // приз може взяти лише людина, тож серед ботів останню людину карта не вбиває
  const L = { P, cap, zone: { x: 0, y: 0, w: 10, h: 10 }, stage: 0, locked: false,
    live: () => [...P.values()].filter(p => p.alive), n: () => { let k = 0; for (const p of P.values()) if (p.alive) k++; return k; },
    counts(o = new Uint16Array(100)) { o.fill(0); for (const p of P.values()) if (p.alive && p.cell >= 0) o[p.cell]++; return o; },
    put(key, o) { const c = o.cell; if (!Number.isInteger(c) || c < 0 || c > 99) return 'bad'; const p = P.get(key); if (p) { if (!p.alive) return 'dead'; if (!inZone(L.zone, c)) return 'zone'; if (p.cell === c) return 'same'; p.cell = c; return 'move'; }
      if (L.locked) return 'locked'; if (L.n() >= cap) return 'full'; P.set(key, { key, nick: String(o.nick || ''), plat: o.plat || '', kind: o.kind | 0, cell: c, alive: true, out: 0 }); return 'in'; },
    /* лінія впоперек довшої сторони (у квадрата — навмання), біля середини; половину вибирає монета, а не її розмір — тому шанс клітинки не залежить від місця */
    narrow() { const z = L.zone; if (z.w * z.h < 2) return null; const v = z.w === z.h ? rnd() < .5 : z.w > z.h, len = v ? z.w : z.h; let a = len % 2 ? (rnd() < .5 ? len - 1 : len + 1) / 2 : len / 2; if (len > 7) a += rng(-1, 1);
      const A = v ? { x: z.x, y: z.y, w: a, h: z.h } : { x: z.x, y: z.y, w: z.w, h: a }, B = v ? { x: z.x + a, y: z.y, w: len - a, h: z.h } : { x: z.x, y: z.y + a, w: z.w, h: len - a }; let to = rnd() < .5 ? A : B; const all = L.live();
      if (all.length && !folk(all).some(p => inZone(to, p.cell))) to = to === A ? B : A; const dead = to === A ? B : A, out = all.filter(p => !inZone(to, p.cell)); L.zone = to; L.stage++; L.locked = true; L.kill(out); return { from: z, to, dead, out }; },
    strike() { const z = L.zone, all = L.live(), m = Math.min(z.w, z.h); if (m < 2 || z.w * z.h < 6 || all.length < 2) return null;
      for (let k = 0; k < 60; k++) { const n = m > 3 && rnd() < .5 ? 3 : 2, c = all[rng(0, all.length - 1)].cell, px = c % 10, py = c / 10 | 0, at = (p, a, s) => rng(Math.max(a, p - n + 1), Math.min(a + s - n, p)), q = { x: at(px, z.x, z.w), y: at(py, z.y, z.h), w: n, h: n }, hit = all.filter(p => inZone(q, p.cell)); if (folk(all).some(p => !inZone(q, p.cell))) { L.locked = true; L.kill(hit); return { ...q, hit }; } } return null; },
    /* жереб у кожного свій і один на всю карту: «Назад к карте» й знову «Финал» нікого не перетасовує. Стрімер і той, хто пише з цього екрана, — завжди, боти поступаються людям */
    pick(n) { const a = L.live(); if (a.length <= n) return a; const rank = p => p.kind === 2 ? 3 : p.auto ? 2 : p.kind ? 0 : 1;   // auto — учасник розіграшу, який сам клітинки не писав
      for (const p of a) if (p.lot === undefined) p.lot = rnd(); return a.sort((p, q) => rank(p) - rank(q) || p.lot - q.lot).slice(0, n); },
    kill(list) { for (const p of list) { p.alive = false; p.out = L.stage || 1; } }, remove: key => P.delete(key), area: () => L.zone.w * L.zone.h >= 100 ? null : { ...L.zone },
    reset() { P.clear(); L.zone = { x: 0, y: 0, w: 10, h: 10 }; L.stage = 0; L.locked = false; } };
  return L; }
