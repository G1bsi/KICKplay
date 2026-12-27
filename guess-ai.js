// ШІ для «Угадайки» (guess.js): підказки до слова й малюнок лініями. Ключі — змінні на Render, вистачить будь-якого одного; без ключів гра працює, просто без підказок ШІ:
//   GROQ_API_KEY        безкоштовно, близько 100 слів на день на всіх стрімерів (console.groq.com)
//   OPENROUTER_API_KEY  безкоштовно, близько 50 на день (openrouter.ai)
//   ANTHROPIC_API_KEY   Claude, платно; лише він уміє «Рисунок»
// Якщо ключів кілька, питаємо по черзі: Claude → Groq → OpenRouter, доки хтось не відповість.
// Пакет @anthropic-ai/sdk підвантажуємо лише з ключем і лише за потреби: якщо його нема, сайт усе одно стартує.
const SCHEMA = { type: 'object', properties: { hints: { type: 'array', items: { type: 'string' } } }, required: ['hints'], additionalProperties: false };
const SYSTEM = `Ты пишешь подсказки для игры на стриме: ведущий загадал слово или фразу, зрители чата угадывают.
Напиши ровно 5 подсказок на русском, от самой туманной к самой понятной: первая только намекает, по пятой угадает почти каждый.
Каждая подсказка — одно короткое предложение до 80 знаков, точное по факту и понятное на слух.
Не называй само слово, его формы, однокоренные слова, перевод, буквы и количество букв.
Подсказки видит весь стрим: без мата, оскорблений, политики и пошлости, даже если само слово такое.
Если слово бывает в нескольких значениях, бери самое известное. Если ты его не знаешь, верни пустой список.`;

const COLORS = { black: '#23202e', gray: '#8d8a99', white: '#ffffff', red: '#e5383b', orange: '#f77f00', yellow: '#ffcb2e', green: '#2f9e44', lightgreen: '#8ed15f', blue: '#1c6dd0', lightblue: '#7cc6f2', purple: '#8a4fd0', pink: '#f58ab4', brown: '#8a5a34', beige: '#f3d3a6' };
const PIC = { type: 'object', properties: { strokes: { type: 'array', items: { type: 'object', properties: { d: { type: 'string' }, color: { type: 'string', enum: Object.keys(COLORS) }, width: { type: 'number' }, fill: { type: 'string', enum: ['none', ...Object.keys(COLORS)] } }, required: ['d', 'color', 'width', 'fill'], additionalProperties: false } } }, required: ['strokes'], additionalProperties: false };
const DRAW = `Ты рисуешь для игры на стриме, как в Gartic Phone: ведущий загадал слово, а зрители смотрят, как рисунок появляется линия за линией, и угадывают.
Нарисуй загаданное на листе 120 на 90 (x вправо, y вниз, 0,0 — левый верхний угол), предмет крупно, поля не меньше 6.
Рисунок — это от 15 до 45 линий по порядку. Линия: d — путь SVG с абсолютными командами M, L, C, Q, Z; color — цвет линии; width — толщина от 0.6 до 4; fill — заливка замкнутой фигуры или none. Поздние линии ложатся поверх ранних.
Стиль — уверенный рисунок маркером: чёрный контур, сочная заливка, плавные кривые, правильные пропорции, узнаваемый силуэт. Продумай координаты так, чтобы части соединялись.
Порядок для игры: сначала фон и общие формы, самые узнаваемые детали в конце, чтобы угадать сразу было трудно, а по готовому рисунку легко.
Абстрактное слово изобрази понятной сценой или предметом. Никаких букв, цифр и надписей.
Рисунок видит весь стрим: без наготы, крови, оскорблений и символов ненависти. Если слово можно нарисовать только так или ты его не знаешь, верни пустой список.`;
// з відповіді беремо лише те, що справді є лінією: у сторінку ці рядки йдуть як атрибути SVG
export function strokes(list) {
  return (Array.isArray(list) ? list : []).filter(s => s && /^\s*M[MLHVCSQTAZmlhvcsqtaz\d\s.,-]{4,1600}$/.test(s.d) && COLORS[s.color]).slice(0, 70)
    .map(s => ({ d: s.d.trim(), c: COLORS[s.color], w: Math.max(0.4, Math.min(6, +s.width || 1)), f: COLORS[s.fill] || '' }));
}

// підказка не має видавати відповідь: ні цілого слова, ні його основи
export function safe(word, list) {
  const n = s => String(s).toLowerCase().replace(/ё/g, 'е'), roots = n(word).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2).map(w => w.length > 5 ? w.slice(0, -2) : w.length > 4 ? w.slice(0, -1) : w);
  return (Array.isArray(list) ? list : []).map(h => String(h).replace(/\s+/g, ' ').trim()).filter(h => h && h.length <= 140 && !n(h).split(/[^\p{L}\p{N}]+/u).some(w => roots.some(r => w.startsWith(r)))).slice(0, 5);
}

const FREE = [
  { name: 'Groq', key: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', body: { model: 'openai/gpt-oss-120b', reasoning_effort: 'low', max_completion_tokens: 1500 } },
  { name: 'OpenRouter', key: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions', body: { models: ['z-ai/glm-5.3:free', 'google/gemma-4-31b-it:free', 'openrouter/free'], reasoning: { effort: 'low' }, max_tokens: 2500 } },
];
// відповідь безкоштовних моделей — просто текст: дістаємо з нього перший список у { }
export function parse(text) { const s = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, ''), a = s.indexOf('{'), b = s.lastIndexOf('}'); try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } }

export function createAI({ apiKey, free = {}, urls = {}, model = 'claude-opus-5-6', baseURL, perHour = 40, perHourPic = 20, log = console.log }) {
  const others = FREE.filter(p => free[p.key]); if (!apiKey && !others.length) return null;
  const used = new Map(); let ready = null;   // скільки запитів за годину зробив кожен стрімер: рахунок один на всіх
  const load = () => ready || (ready = import('@anthropic-ai/sdk').then(({ default: Anthropic }) => ({ Anthropic, client: new Anthropic({ apiKey, timeout: 90000, maxRetries: 1, ...(baseURL ? { baseURL } : {}) }) })).catch(e => { ready = null; throw e; }));
  function spend(what, channel, limit) {
    const t = Date.now(), key = what + channel, l = (used.get(key) || []).filter(x => t - x < 3600e3); if (l.length >= limit) { log(`[ШІ ${what} ${channel}] ліміт ${limit} на годину`); return false; }
    l.push(t); used.set(key, l); return true;
  }
  async function askFree(p, channel, word) {
    const t = Date.now();
    try {
      const r = await fetch(urls[p.key] || p.url, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + free[p.key] },
        body: JSON.stringify({ ...p.body, messages: [{ role: 'system', content: SYSTEM + '\nОтветь только JSON вида {"hints": ["…", "…", "…", "…", "…"]}, без пояснений.' }, { role: 'user', content: 'Загадано: ' + JSON.stringify(word) }] }) });
      if (!r.ok) { log(`[ШІ підказки ${channel}] ${p.name}: ${r.status === 401 ? 'неправильний ключ' : r.status === 429 ? 'ліміт на сьогодні чи на хвилину' : 'помилка ' + r.status}`); return []; }
      const l = safe(word, (parse((await r.json()).choices?.[0]?.message?.content) || {}).hints); log(`[ШІ підказки ${channel}] ${p.name}: ${l.length} за ${((Date.now() - t) / 1000).toFixed(1)} с`); return l;
    } catch (e) { log(`[ШІ підказки ${channel}] ${p.name}: ${e.name === 'TimeoutError' ? 'не відповів за 20 с' : e.message}`); return []; }
  }
  async function ask(what, channel, word, { system, schema, effort, max }) {
    const t = Date.now(); let A = null;
    try {
      const { Anthropic, client } = await load(); A = Anthropic;
      const r = await client.beta.messages.create({
        model, max_tokens: max, system,
        output_config: { effort, format: { type: 'json_schema', schema } },
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',   // якщо модель відмовилась, той самий запит робить запасна
        messages: [{ role: 'user', content: 'Загадано: ' + JSON.stringify(word) }],
      });
      if (r.stop_reason !== 'end_turn') { log(`[ШІ ${what} ${channel}] без відповіді: ${r.stop_reason}`); return null; }
      log(`[ШІ ${what} ${channel}] готово за ${((Date.now() - t) / 1000).toFixed(1)} с, токенів ${r.usage.input_tokens} + ${r.usage.output_tokens}`);
      return JSON.parse(r.content.filter(b => b.type === 'text').map(b => b.text).join(''));
    } catch (e) {
      const why = !A ? 'пакет не встановлено' : e instanceof A.AuthenticationError ? 'неправильний ANTHROPIC_API_KEY' : e instanceof A.RateLimitError ? 'забагато запитів' : e instanceof A.APIError ? 'помилка API ' + (e.status || '') + ' ' + String(e.message).slice(0, 160) : e.message;
      log(`[ШІ ${what} ${channel}] ${why}`); return null;
    }
  }
  return {
    hints: async (channel, word) => {
      if (!spend('підказки', channel, perHour)) return []; let l = [];
      if (apiKey) { const r = await ask('підказки', channel, word, { system: SYSTEM, schema: SCHEMA, effort: 'low', max: 4000 }); if (r) l = safe(word, r.hints); }
      for (const p of others) { if (l.length) break; l = await askFree(p, channel, word); }
      return l;
    },
    draw: !apiKey ? null : async (channel, word) => { if (!spend('малюнок', channel, perHourPic)) return []; const r = await ask('малюнок', channel, word, { system: DRAW, schema: PIC, effort: 'medium', max: 16000 }); return r ? strokes(r.strokes) : []; },
  };
}
