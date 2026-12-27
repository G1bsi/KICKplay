// Чат YouTube для мультистріму: стрімер веде трансляцію і на Kick, і на YouTube — повідомлення з YouTube
// йдуть у ту саму обробку, що й Kick (реєстрація в розіграші, відповідь переможця, коди /play і Egg Guys, чат у панелі).
//
// Офіційний YouTube Data API v3 (ключ — змінна YOUTUBE_API_KEY на Render, можна кілька через кому):
//   • поточну трансляцію шукаємо без квоти — сторінка https://www.youtube.com/@канал/live;
//   • videos.list (1 одиниця) дає liveChatId, liveChatMessages.list (5 одиниць) — нові повідомлення.
// Денна квота ключа — 10 000 одиниць (платного тарифу в Google немає), тому чат читаємо лише коли це потрібно: йде
// реєстрація або чекаємо відповідь переможця. Щоб набір не чекав на підключення, ефір і його чат знаходимо ЗАЗДАЛЕГІДЬ
// (сторінка /live — без квоти, videos.list — 1 одиниця на ефір): коли стрімер тисне «Регистрация», читання починається одразу,
// і зараховується все, що написано від тієї миті (за часом повідомлення), а не від першого опитування.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function createYouTubeChat({ handle, keys, onMessage, busy, log = console.log }) {
  const st = { handle, state: 'idle', live: false, videoId: null, msgs: 0, lastMsgAt: 0, error: null, quotaUntil: 0 };
  let keyIdx = 0, stopped = false;
  const key = () => keys[keyIdx % keys.length];

  async function api(path, params) {
    for (let tries = 0; tries < keys.length; tries++) {
      const u = 'https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams({ ...params, key: key() });
      const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      let reason = j?.error?.errors?.[0]?.reason || ('http ' + r.status);
      if (/API key not valid|API_KEY_INVALID/i.test(JSON.stringify(j))) reason = 'неверный YOUTUBE_API_KEY';
      else if (/has not been used|SERVICE_DISABLED|accessNotConfigured/i.test(JSON.stringify(j))) reason = 'в Google Cloud не включён YouTube Data API v3';
      if (/quota|rateLimit|dailyLimit/i.test(reason) && keys.length > 1) { keyIdx++; continue; }   // наступний ключ
      const e = new Error(reason); e.reason = reason; e.status = r.status; throw e;
    }
    const e = new Error('quotaExceeded'); e.reason = 'quotaExceeded'; throw e;
  }

  // id поточної трансляції каналу або null (сторінка /live веде на ефір, якщо він іде)
  async function findLive() {
    const path = /^UC[\w-]{20,}$/.test(handle) ? 'channel/' + handle : (handle.startsWith('@') ? handle : '@' + handle);
    const r = await fetch('https://www.youtube.com/' + path + '/live', {
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.8', Cookie: 'CONSENT=YES+1; SOCS=CAI' },
      signal: AbortSignal.timeout(15000),
    });
    const html = r.ok ? await r.text() : '';
    // діагностика для /healthz: що віддав YouTube серверу (без ключів)
    const canonAny = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1] || null;
    st.page = { status: r.status, url: String(r.url || '').slice(0, 120), len: html.length, canonical: canonAny && canonAny.slice(0, 80),
      liveNow: /"isLiveNow":true/.test(html), bot: /not a bot|unusual traffic|consent\.youtube/i.test(html + r.url), at: Date.now() };
    const canon = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/);
    if (canon && st.page.liveNow) { st.via = 'page'; return canon[1]; }   // сторінка прямо каже: ефір іде
    // сторінка «ефіру нема» або не відкрилась: дата-центрам (Render) YouTube часто віддає заглушку / перевірку «не бот»,
    // тому перепитуємо API (2 од.), але не частіше ніж раз на 3 хв — квота
    if (!keys.length) return null;
    // поки йде набір, а ефіру не видно — перепитуємо частіше (ефір міг початися щойно): першу хвилину раз на 20 с, далі раз на хвилину (2 од.)
    if (Date.now() - apiAt < (wasBusy ? (Date.now() - since < 60000 ? 20000 : 60000) : 180000)) return apiLast;
    apiAt = Date.now(); st.via = 'api';
    apiLast = await findLiveApi();
    st.apiLive = !!apiLast;
    return apiLast;
  }
  let apiAt = 0, apiLast = null;

  // запасний пошук через API: останні відео з «завантажень» каналу (1 од.) + чи є серед них ефір, що йде (1 од.)
  let uploads = null;
  async function findLiveApi() {
    if (!uploads) {
      const q = /^UC[\w-]{20,}$/.test(handle) ? { id: handle } : { forHandle: handle.startsWith('@') ? handle : '@' + handle };
      const c = await api('channels', { part: 'contentDetails', ...q });
      uploads = c.items?.[0]?.contentDetails?.relatedPlaylists?.uploads || null;
      if (!uploads) return null;
    }
    const pl = await api('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: '5' });
    const ids = (pl.items || []).map(i => i.contentDetails?.videoId).filter(Boolean);
    if (!ids.length) return null;
    const v = await api('videos', { part: 'liveStreamingDetails,snippet', id: ids.join(',') });
    const live = (v.items || []).find(x => x.snippet?.liveBroadcastContent === 'live' && x.liveStreamingDetails?.activeLiveChatId);
    return live ? live.id : null;
  }

  // як часто питати чат (мс): API сам радить мінімум (pollingIntervalMillis), більше — економимо квоту
  function interval(apiMin) {
    const b = busy();   // 2 — реєстрація / чекаємо відповідь; 1 — відкрита панель; 0 — нікого
    const fresh = b >= 2 && Date.now() - since < 30000;   // перші пів хвилини набору — частіше: список наповнюється на очах
    return Math.max(apiMin || 0, fresh ? 2500 : b >= 2 ? 6000 : b === 1 ? 15000 : 60000);
  }

  // коли почався набір (або очікування відповіді переможця): від цієї миті зараховуємо повідомлення
  let since = 0, wasBusy = false;
  function isBusy() {
    const b = busy();
    if (b && !wasBusy) { since = Date.now(); if (!warm.chatId) apiAt = 0; }   // набір почався, а ефіру ще не знайдено — питаємо API одразу, не чекаючи черги
    wasBusy = !!b; return b;
  }
  // мить старту ловимо окремим таймером: основний цикл може саме чекати відповіді YouTube, а помилка тут — це чиїсь незараховані повідомлення
  const watch = setInterval(isBusy, 250); if (watch.unref) watch.unref();
  // чат ефіру, знайдений заздалегідь: { vid, chatId, at }
  let warm = { vid: null, chatId: null, at: 0 };
  async function chatOf(vid) {
    if (warm.vid === vid && warm.chatId) return warm.chatId;
    const v = await api('videos', { part: 'liveStreamingDetails', id: vid });
    warm = { vid, chatId: v.items?.[0]?.liveStreamingDetails?.activeLiveChatId || null, at: Date.now() };
    return warm.chatId;
  }
  // поза набором ефір усе одно перевіряємо раз на хвилину — сторінка /live квоти не їсть; панель показує «эфир идёт» зеленим.
  // Заодно тримаємо напоготові чат цього ефіру, щоб набір почав читати його одразу
  let probedAt = 0;
  async function probe() {
    if (Date.now() - probedAt < 60000) return;   // API всередині findLive сам обмежений раз на 3 хв
    probedAt = Date.now();
    try {
      const vid = await findLive(); st.live = !!vid;
      if (vid) { await chatOf(vid); warm.at = Date.now(); } else warm.at = 0;   // чат того самого ефіру пам'ятаємо — вдруге квоту на нього не витрачаємо
    } catch (e) { /* мережа — спробуємо за хвилину */ }
  }
  const seen = new Set();   // id оброблених повідомлень — щоб на стику двох наборів нічого не зарахувати двічі

  async function loop() {
    while (!stopped) {
      try {
        if (Date.now() < st.quotaUntil) { st.state = 'quota'; await sleep(60000); continue; }
        if (!isBusy()) { st.state = 'sleep'; await probe(); await sleep(500); continue; }   // набору нема — чат не читаємо (квота ціла), лише тримаємо ефір напоготові
        st.state = 'search';
        const vid = warm.vid && warm.chatId && Date.now() - warm.at < 90000 ? warm.vid : await findLive();
        if (!vid) { st.live = false; st.videoId = null; st.state = 'offline'; await sleep(Date.now() - since < 60000 ? 10000 : 30000); continue; }
        const chatId = await chatOf(vid);
        if (!chatId) { st.live = false; st.state = 'offline'; await sleep(Date.now() - since < 60000 ? 10000 : 30000); continue; }
        if (st.videoId !== vid) log(`[YT ${handle}] Ефір ${vid} — читаю чат`);
        st.live = true; st.videoId = vid; st.state = 'live'; st.error = null;
        let page = null, cutFor = -1;   // cutFor — для якого набору старі повідомлення вже відсіяно
        while (!stopped) {
          // набір закрився — пауза; коли відкриється знову, зараховуємо лише написане від тієї миті: старі повідомлення не реєструємо (як на Kick)
          if (!isBusy()) {
            st.state = 'sleep'; probedAt = Date.now();
            while (!stopped && !isBusy()) { await probe(); await sleep(500); }
            page = null;
            if (!st.live || warm.vid !== vid) break;   // ефір закінчився або почався інший, поки спали — шукаємо заново
            st.state = 'live'; continue;
          }
          const j = await api('liveChat/messages', { liveChatId: chatId, part: 'snippet,authorDetails', maxResults: '200', ...(page ? { pageToken: page } : {}) });
          // перша сторінка — це й історія до початку набору; те саме, якщо набір закрили й одразу відкрили знову, поки ми чекали між опитуваннями:
          // беремо лише написане вже після старту (запас 1,5 с на різницю годинників)
          const cut = !page || cutFor !== since ? since - 1500 : 0; cutFor = since;
          page = j.nextPageToken || page; warm.at = Date.now();
          for (const m of j.items || []) {
            const sn = m.snippet || {}, a = m.authorDetails || {};
            if (cut && !(Date.parse(sn.publishedAt) >= cut)) continue;
            if (m.id) { if (seen.has(m.id)) continue; seen.add(m.id); if (seen.size > 3000) seen.delete(seen.values().next().value); }
            if (sn.type !== 'textMessageEvent' && sn.type !== 'superChatEvent') continue;
            const text = String(sn.displayMessage || sn.textMessageDetails?.messageText || '').trim();
            if (!text || !a.displayName) continue;
            st.msgs++; st.lastMsgAt = Date.now();
            try { onMessage({ name: a.displayName.replace(/^@/, ''), text, at: Date.parse(sn.publishedAt) || 0, member: !!a.isChatSponsor, mod: !!a.isChatModerator, owner: !!a.isChatOwner, avatar: a.profileImageUrl || '' }); }
            catch (e) { log(`[YT ${handle}] помилка обробки: ` + e.message); }
          }
          await sleep(interval(j.pollingIntervalMillis));
        }
      } catch (e) {
        st.error = e.reason || e.message;
        if (/quota|dailyLimit/i.test(st.error)) { st.quotaUntil = Date.now() + 30 * 60000; log(`[YT ${handle}] Закінчилась квота ключа — пауза 30 хв`); }
        else if (/liveChatEnded|liveChatNotFound|liveChatDisabled/i.test(st.error)) { st.live = false; st.state = 'offline'; warm = { vid: null, chatId: null, at: 0 }; apiAt = 0; await sleep(wasBusy ? 5000 : 30000); continue; }   // ефір закінчився — шукаємо новий
        else log(`[YT ${handle}] ` + st.error);
        st.state = 'error'; await sleep(20000);
      }
    }
  }
  loop();
  return { status: () => ({ ...st }), stop() { stopped = true; clearInterval(watch); } };
}
