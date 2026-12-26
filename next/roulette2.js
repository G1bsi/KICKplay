/* ══════════════════════════════════════════════════════════════
   Рулетка «Дефолт» у новому вигляді: canvas-барабан замість CSS-стрічки.
   Переможця, як і раніше, обирає rollInt (random.org, фолбек — crypto) серед тих,
   хто ще не випадав; тут лише показ:
   • картки з аватаркою Kick (або кольоровою літерою), cover-flow до центру;
   • розмиття на швидкості, клацання щоразу, як картка проходить під стрілкою;
   • зупинка «на волосинку» (випадкове місце в межах картки) і доводка в центр;
   • переможець — золота картка з променями й конфеті.
   Звуки — файли ElevenLabs (sfx/rl-*.mp3, kpsfx.js). Без canvas 2D лишається стара стрічка.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const orig = { start: window.startRoulette, hide: window.hideRouletteOverlay };
  const CW = 168, GAP = 16, STEP = CW + GAP, CH = 212;     // картка, крок, висота (CSS-пікселі)
  const N = 72, WIN = 62;                                  // довжина стрічки й місце переможця

  // ── аватарки: той самий ендпоінт, що й у списку учасників (браузер уже має їх у кеші) ──
  const AV = new Map();
  function avatar(name) {
    const k = kpPlatNow() + ':' + String(name).toLowerCase();   // KICK і TWITCH — окремо: тезки на різних платформах — різні люди
    let a = AV.get(k);
    if (!a) {
      a = { img: new Image(), ok: false }; a.img.decoding = 'async';
      a.img.onload = () => {   // розкодовуємо заздалегідь: інакше перший показ аватарки гальмує кадр
        if (!(a.img.naturalWidth > 0)) return;
        const plain = () => (a.img.decode ? a.img.decode().catch(() => {}) : Promise.resolve());
        // великий оригінал відеокарта приймала б посеред кадру — зменшуємо до потрібного у фоні
        (window.createImageBitmap ? createImageBitmap(a.img, { resizeWidth: 192, resizeHeight: 192, resizeQuality: 'high' }).then(b => { a.pic = b; }, plain) : plain()).then(() => { a.ok = true; });
      };
      a.img.src = kpAvUrl(name);
      AV.set(k, a);
    }
    return a;
  }
  function hueOf(s) { let h = 2166136261; s = String(s).toLowerCase(); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 360; }

  // ── звук (ElevenLabs, sfx/rl-*.mp3 через KPS): клацання під стрілкою, «вжух» на старті, удар-дзвін на зупинці ──
  const sndAt = {};   // два барабани стартують і стають разом — «вжух» і дзвін граємо один раз
  const snd = (n, v, r) => { const t = performance.now(); if (n !== 'rl-tick' && t - (sndAt[n] || -1e9) < 60) return; sndAt[n] = t; if (window.KPS) KPS.play(n, v, r); };
  function ac() { return window.KPS ? KPS.ctx() : null; }
  function tick(speed) { snd('rl-tick', 0.45, 0.9 + Math.min(1, speed / 3000) * 0.35); }
  function whoosh(dur) { snd('rl-whoosh', 0.55, Math.max(0.75, Math.min(1.35, 1.9 / dur))); }
  function lock() { snd('rl-win', 0.8); }

  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function fitText(c, text, maxW, size, weight, font) {
    let fs = size; c.font = weight + ' ' + fs + 'px ' + font;
    const w0 = c.measureText(text).width; if (w0 > maxW) { fs = Math.max(11, Math.min(size, Math.ceil(size * maxW / w0) + 1)); c.font = weight + ' ' + fs + 'px ' + font; }   // одразу майже влучно, далі — як було
    while (c.measureText(text).width > maxW && fs > 11) { fs -= 1; c.font = weight + ' ' + fs + 'px ' + font; }
    return fs;
  }

  // картка малюється один раз у власну картинку, а в кадрі лише їде й масштабується цілою: якщо писати нік у кожному кадрі,
  // розмір літер стрибає по цілому пікселю, а самі літери липнуть до піксельної сітки — ніки «дьоргаються»
  const PAD = 34, SPR = new Map(), STAMP = new Map();
  // розмиті тіні — найдорожче в canvas, а тут вони завжди однакові: кожну малюємо раз і далі ставимо готовою
  function stamp(key, w, h, res, draw) {
    key += '|' + res; let cv = STAMP.get(key);
    if (!cv) { cv = document.createElement('canvas'); cv.width = Math.ceil(w * res); cv.height = Math.ceil(h * res); const c = cv.getContext('2d'); c.setTransform(res, 0, 0, res, 0, 0); draw(c, res); if (STAMP.size > 40) STAMP.clear(); STAMP.set(key, cv); }
    return cv;
  }
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => SPR.clear());   // шрифт довантажився — перемалювати
  function paintCard(c, name, cx, cy, win, av, bk) {   // bk — тінь canvas не масштабує сама
    const sc = 1, w = CW, h = CH, x = cx - w / 2, y = cy - h / 2, hue = hueOf(name);
    c.save();
    // тінь і тіло
    if (!win) {
      const W = CW + PAD * 2, H = CH + PAD * 2;
      c.drawImage(stamp('card' + bk, W, H, c.getTransform().a, (s, k) => { s.shadowColor = 'rgba(0,0,0,.55)'; s.shadowBlur = 18 * bk; s.shadowOffsetY = 8 * bk; s.shadowOffsetX = 1e4; s.fillStyle = '#000'; rr(s, PAD - 1e4 / k, PAD, w, h, 18); s.fill(); }), x - PAD, y - PAD, W, H);
    }
    rr(c, x, y, w, h, 18 * sc);
    const g = c.createLinearGradient(x, y, x, y + h);
    if (win) { g.addColorStop(0, '#ffe48a'); g.addColorStop(0.5, '#ffc93d'); g.addColorStop(1, '#ff9f1c'); }
    else { g.addColorStop(0, 'hsl(' + hue + ',38%,20%)'); g.addColorStop(1, 'hsl(' + hue + ',30%,10%)'); }
    c.fillStyle = g; c.fill();
    // скляний відблиск і рамка
    const gl = c.createLinearGradient(x, y, x, y + h * 0.5); gl.addColorStop(0, 'rgba(255,255,255,' + (win ? 0.35 : 0.10) + ')'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    rr(c, x, y, w, h * 0.5, 18 * sc); c.fillStyle = gl; c.fill();
    rr(c, x + 0.5, y + 0.5, w - 1, h - 1, 18 * sc); c.lineWidth = win ? 2.5 * sc : 1; c.strokeStyle = win ? 'rgba(255,255,255,.75)' : 'hsla(' + hue + ',80%,70%,.22)'; c.stroke();
    // аватарка
    const r = 46 * sc, ay = y + h * 0.40;
    c.save(); c.beginPath(); c.arc(cx, ay, r, 0, Math.PI * 2); c.closePath();
    if (av.ok) { c.clip(); c.drawImage(av.pic || av.img, cx - r, ay - r, r * 2, r * 2); }
    else {
      const ag = c.createLinearGradient(cx - r, ay - r, cx + r, ay + r); ag.addColorStop(0, 'hsl(' + hue + ',75%,58%)'); ag.addColorStop(1, 'hsl(' + ((hue + 40) % 360) + ',70%,42%)');
      c.fillStyle = ag; c.fill();
      c.fillStyle = 'rgba(255,255,255,.95)'; c.font = '800 ' + Math.round(40 * sc) + 'px Unbounded, Manrope, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(((String(name).match(/[\p{L}\p{N}]/u) || ['?'])[0]).toUpperCase(), cx, ay + 2 * sc);
    }
    c.restore();
    c.beginPath(); c.arc(cx, ay, r + 2 * sc, 0, Math.PI * 2); c.lineWidth = 3 * sc; c.strokeStyle = win ? '#fff6d6' : 'hsla(' + hue + ',90%,70%,.55)'; c.stroke();
    // нік
    c.fillStyle = win ? '#2b1a00' : '#f4f3ff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    fitText(c, String(name), w - 22 * sc, Math.round(19 * sc), 800, 'Manrope, sans-serif');
    c.fillText(String(name), cx, y + h * 0.80);
    c.restore();
  }
  let fresh = 2;
  function sprite(name, win, dpr) {
    const av = avatar(name), res = Math.min(2, dpr * 1.5), key = (win ? '*' : '') + name;
    let s = SPR.get(key);
    if (s && s.res === res && (s.ok === av.ok || fresh <= 0)) { SPR.delete(key); SPR.set(key, s); return s.cv; }   // найсвіжіші — в кінці
    if (s) fresh--;   // аватарка доїхала: перемальовуємо по дві картки за кадр, а не всі разом
    const cv = (s && s.cv) || document.createElement('canvas'), c = cv.getContext('2d');
    cv.width = Math.round((CW + PAD * 2) * res); cv.height = Math.round((CH + PAD * 2) * res);
    c.setTransform(res, 0, 0, res, 0, 0);
    paintCard(c, name, PAD + CW / 2, PAD + CH / 2, win, av, res / dpr);
    SPR.delete(key); SPR.set(key, { cv, ok: av.ok, res });
    if (SPR.size > 140) SPR.delete(SPR.keys().next().value);
    return cv;
  }
  function drawCard(c, name, cx, cy, sc, alpha, win, glowK, dpr) {
    c.globalAlpha = alpha;
    if (win) {   // сяйво переможця пульсує — його малюємо щокадру, під карткою
      const G = 52, w = (CW + G * 2) * sc, h = (CH + G * 2) * sc;
      c.globalAlpha = alpha * (0.55 + 0.35 * glowK);
      c.drawImage(stamp('glow', CW + G * 2, CH + G * 2, 1, s => { s.shadowColor = 'rgb(255,201,61)'; s.shadowBlur = 40 / dpr; s.fillStyle = '#ffc93d'; rr(s, G + 1, G + 1, CW - 2, CH - 2, 18); s.fill(); }), cx - w / 2, cy - h / 2, w, h);
      c.globalAlpha = alpha;
    }
    const W = (CW + PAD * 2) * sc, H = (CH + PAD * 2) * sc;
    c.drawImage(sprite(name, win, dpr), cx - W / 2, cy - H / 2, W, H);
    c.globalAlpha = 1;
  }

  // стрілка зі сяйвом: промінь і два трикутники, кожен намальований раз
  function drawPointer(c, mid, H, kick, col, won, dpr) {
    const G = 20, glow = s => { s.shadowColor = col; s.shadowBlur = 16; s.fillStyle = col; }, tri = up => stamp('tri' + col + up, 26 + G * 2, 18 + G * 2, dpr, s => { glow(s); s.beginPath(); s.moveTo(G, G + (up ? 0 : 18)); s.lineTo(G + 26, G + (up ? 0 : 18)); s.lineTo(G + 13, G + (up ? 18 : 0)); s.closePath(); s.fill(); });
    if (!won) c.drawImage(stamp('beam' + col + H, 2 + G * 2, H, dpr, s => { glow(s); const lg = s.createLinearGradient(0, 12, 0, H - 12); lg.addColorStop(0, col); lg.addColorStop(0.5, 'rgba(83,252,24,.25)'); lg.addColorStop(1, col); s.fillStyle = lg; s.fillRect(G, 14, 2, H - 28); }), mid - 1 - G, 0, 2 + G * 2, H);
    c.drawImage(tri(true), mid - 13 - G, 4 + kick - G, 26 + G * 2, 18 + G * 2); c.drawImage(tri(false), mid - 13 - G, H - 22 - kick - G, 26 + G * 2, 18 + G * 2);
  }

  function shuffle(deck) { for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } return deck; }

  // ── барабан: їх може бути два одночасно (Kick і YouTube окремо — duo.js), у кожного свій стан S ──
  const reels = [];
  function makeReel(hostId) {
  let S = null, token = 0;
  function ensureStage() {
    const ov = document.getElementById('roulette-overlay');
    let host = document.getElementById(hostId);
    if (!host) {   // звичайний барабан; доріжки для двох створює duoStage()
      host = document.createElement('div'); host.id = hostId;
      ov.insertBefore(host, document.getElementById('roulette-overlay-controls'));
    }
    let cv = host.querySelector('canvas');
    if (!cv) { cv = document.createElement('canvas'); host.appendChild(cv); }
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    S = S || { parts: [], items: [] };
    Object.assign(S, { ov, host, cv, ctx });
    resize();
    return S;
  }
  function resize() {
    if (!S) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = S.host.clientWidth || 1000, h = S.host.clientHeight || 300;
    const z = Math.min(1, h / 262);   // низька доріжка — усе трохи менше, щоб картка влізла
    S.w = w / z; S.h = h / z; S.dpr = dpr * z;
    S.cv.width = Math.round(w * dpr); S.cv.height = Math.round(h * dpr);
    S.cv.style.width = w + 'px'; S.cv.style.height = h + 'px';
  }
  // ── кадр ──
  function frame(now, even) {
    if (even != null) now = even;   // рівний час кадру (kpspeed.js)
    // прихований барабан (одиночний під час подвійного прокруту й навпаки) не малюємо — зайве навантаження
    if (!S || !S.ov.classList.contains('visible') || !S.ov.classList.contains('rl2') || S.ov.classList.contains('rl2duo') !== (hostId !== 'rl2-stage')) { if (S) S.raf = 0; return; }
    S.raf = requestAnimationFrame(frame);
    const c = S.ctx, W = S.w, H = S.h, mid = W / 2, cy = H / 2 + 6; fresh = 2;
    c.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); c.clearRect(0, 0, W, H);

    // рух: позиція стрічки x (у пікселях від початку) за кривою
    let x = S.x, speed = 0;
    if (S.free) {                                            // розгін, поки чекаємо результат random.org
      const f = S.free, dt = Math.max(0, Math.min(0.05, (now - (S.lastT || now)) / 1000));
      f.v = Math.min(f.vmax, f.v + f.acc * dt); x += f.v * dt; speed = f.v;
      ensureItems(Math.ceil((x + W) / STEP) + 12);
    } else if (S.anim) {
      const a = S.anim, k = Math.max(0, Math.min(1, (now - a.t0) / a.ms));
      const e = a.p === 'io' ? k * k * (3 - 2 * k) : 1 - Math.pow(1 - k, a.p || 4.2);   // плавне гальмування ('io' — м'яка доводка в центр)
      x = a.from + (a.to - a.from) * e;
      speed = Math.abs(x - S.x) / Math.max(1, now - (S.lastT || now)) * 1000;
      if (k >= 1) { S.anim = null; a.done(); }
    }
    const dtF = Math.max(0, Math.min(0.05, (now - (S.lastT || now)) / 1000));
    S.lastT = now; S.x = x; S.speed = speed;

    // клацання: індекс картки під стрілкою змінився
    const under = Math.floor((x + STEP / 2) / STEP);
    if (S.under !== undefined && under !== S.under && (S.anim || S.free)) {
      if (now - (S.lastTick || 0) > 28) { tick(speed); S.lastTick = now; S.ptrKick = 1; }
    }
    S.under = under;

    // світло під стрілкою
    const spot = c.createRadialGradient(mid, cy, 10, mid, cy, 260);
    spot.addColorStop(0, S.won ? 'rgba(255,201,61,.22)' : 'rgba(83,252,24,.12)'); spot.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = spot; c.fillRect(0, 0, W, H);

    // промені за переможцем
    if (S.won) {
      const t = now / 1000, k = Math.min(1, (now - S.won) / 600);
      c.save(); c.translate(mid, cy); c.rotate(t * 0.35); c.globalAlpha = 0.35 * k;
      for (let i = 0; i < 14; i++) { c.rotate(Math.PI * 2 / 14); c.beginPath(); c.moveTo(0, 0); c.lineTo(-40, -H); c.lineTo(40, -H); c.closePath(); c.fillStyle = i % 2 ? 'rgba(255,201,61,.55)' : 'rgba(255,240,190,.35)'; c.fill(); }
      c.restore();
    }

    // картки: cover-flow — менші й тьмяніші до країв, легка дуга
    const blur = S.slow ? 0 : Math.min(10, speed / 380);   // у «Дефолті» ніки мають читатися весь прокрут
    const first = Math.max(0, Math.floor((x - mid) / STEP) - 1), last = Math.min(S.items.length - 1, Math.ceil((x + mid) / STEP) + 1);
    const order = [];
    for (let i = first; i <= last; i++) order.push(i);
    // картки, що от-от виїдуть праворуч, готуємо заздалегідь (аватарка — ще раніше), щоб показ не гальмував кадр
    for (let i = last + 1; i <= Math.min(S.items.length - 1, last + 10); i++) { avatar(S.items[i]); if (i === last + 1 + (S.pre = ((S.pre || 0) + 1) % 3)) sprite(S.items[i], false, S.dpr); }
    order.sort((a, b) => Math.abs(b * STEP - x) - Math.abs(a * STEP - x));     // центральні — зверху
    for (const i of order) {
      const dx = i * STEP - x, n = Math.min(1, Math.abs(dx) / (mid + STEP));
      const isWin = S.won && i === S.win;
      let sc = 1 - 0.22 * n * n, al = 1 - (S.slow ? 0.45 : 0.75) * n * n;
      if (S.won) { if (isWin) sc *= 1 + 0.16 * Math.min(1, (now - S.won) / 450); else al *= 0.35; }
      if (blur > 0.6 && !isWin) c.filter = 'blur(' + blur.toFixed(1) + 'px)';
      drawCard(c, S.items[i], mid + dx * (1 - 0.06 * n), cy + 14 * n * n, sc, al, isWin, 0.5 + 0.5 * Math.sin(now / 220), S.dpr);
      c.filter = 'none';
    }

    // стрілка: тонкий промінь + два трикутники, «підстрибує» на клацанні
    S.ptrKick = Math.max(0, (S.ptrKick || 0) - 7.2 * dtF);
    const col = S.won ? '#ffc93d' : '#53fc18', kick = S.ptrKick * 5;
    drawPointer(c, mid, H, kick, col, !!S.won, S.dpr);

    // затінення країв
    const fl = c.createLinearGradient(0, 0, W, 0);
    fl.addColorStop(0, 'rgba(7,7,12,1)'); fl.addColorStop(0.12, 'rgba(7,7,12,0)'); fl.addColorStop(0.88, 'rgba(7,7,12,0)'); fl.addColorStop(1, 'rgba(7,7,12,1)');
    c.fillStyle = fl; c.fillRect(0, 0, W, H);

    // конфеті
    for (let i = S.parts.length - 1; i >= 0; i--) {
      const p = S.parts[i]; p.vy += 900 * dtF; p.vx *= Math.pow(0.55, dtF);
      p.x += p.vx * dtF; p.y += p.vy * dtF; p.r += p.vr * dtF; p.life -= dtF;
      if (p.life <= 0 || p.y > H + 30) { S.parts.splice(i, 1); continue; }
      c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.globalAlpha = Math.min(1, p.life * 1.5);
      c.fillStyle = p.c; c.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2 * (0.4 + 0.6 * Math.abs(Math.sin(p.r * 2)))); c.restore();
    }
  }
  function burst(n) {
    const COLS = ['#ffc93d', '#ffe48a', '#53fc18', '#9dff6b', '#8b5cf6', '#ff4d6a', '#ffffff', '#4fb0ff'];
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1, v = 380 + Math.random() * 520;
      S.parts.push({ x: S.w / 2 + (Math.random() - 0.5) * 80, y: S.h / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6, vr: (Math.random() - 0.5) * 16, s: 7 + Math.random() * 7, c: COLS[i % COLS.length], life: 1.6 + Math.random() * 1.2 });
    }
  }
  // відлік — від останнього показаного кадру: інакше на стику розгону й гальмування стрічка на мить завмирала
  const move = (to, ms, p) => new Promise(done => { S.anim = { from: S.x, to, ms, p, t0: Math.max(S.lastT || 0, performance.now() - 60), done }; });
  function ensureItems(n) { while (S.items.length < n) S.items.push(S.pick()); }

  // ── прокрут барабана — і для «Дефолту», і для інших режимів (window.rouletteSpin) ──
  // slow — повільний прокрут «Дефолту»: без розмиття, ніки йдуть колодою (по колу, без випадкових повторів), зупинка біля краю картки.
  // opts: pool — хто крутиться у стрічці; pick() — async, повертає переможця (ролл random.org); fast; hint — підпис згори.
  // Повертає переможця (або null, якщо прокрут перервали). Переможця НЕ записує — це робить той, хто викликав.
  async function spin(opts) {
    const fast = !!opts.fast, slow = !!opts.slow && !fast;
    const overlay = document.getElementById('roulette-overlay'); curtain();
    overlay.classList.add('visible', 'rl2'); if (!opts.duo) overlay.classList.remove('rl2duo');
    if (!ensureStage()) { overlay.classList.remove('rl2'); return opts.pick(); }   // без canvas — просто ролл
    const my = ++token;
    const hint = document.getElementById('roulette-overlay-hint'), controls = document.getElementById('roulette-overlay-controls');
    controls.style.display = 'none'; hint.textContent = opts.hint || 'Крутим барабан...';
    ac();   // AudioContext — у межах жесту кліку, поки браузер дозволяє

    // барабан стартує одразу повною стрічкою й розганяється, поки чекаємо random.org;
    // гальмування рахуємо від поточної швидкості, коли переможець уже відомий (без «завислого» першого кадру)
    const pool = opts.pool;
    const rnd = () => pool[Math.floor(Math.random() * pool.length)];
    let deck = [];
    const deal = () => {
      if (!deck.length) {
        const a = ahead; ahead = null;
        deck = a && a.pool.length === pool.length && a.pool.every((n, i) => n === pool[i]) ? a.deck : shuffle(pool.slice());
        const n = deck.length - 1, prev = S.items[S.items.length - 1];
        if (n > 0 && deck[n] === prev) [deck[n], deck[0]] = [deck[0], deck[n]];   // на стику колод — не той самий нік двічі поспіль
      }
      return deck.pop();
    };
    S.slow = slow; S.pick = slow ? deal : rnd; S.items = []; S.parts = []; S.won = 0; S.anim = null; S.win = -1;
    S.x = (slow ? Math.floor(S.w / 2 / STEP) : 8) * STEP; S.under = undefined; S.lastT = performance.now();
    ensureItems(40);
    for (const nm of new Set(S.items)) avatar(nm);
    S.free = { v: 0, vmax: fast ? 3400 : slow ? 1500 : 2700, acc: fast ? 9000 : slow ? 2200 : 5200 }; S.t0spin = performance.now();
    whoosh(fast ? 1.3 : 2.4);
    if (!S.raf) S.raf = requestAnimationFrame(frame);

    const winner = await opts.pick();                              // ролл через random.org
    if (my !== token || !winner) return null;
    // невеличкий мінімум розгону, щоб навіть миттєва відповідь виглядала як прокрут
    const minSpin = fast ? 250 : slow ? 2000 : 700, waited = performance.now() - (S.t0spin || 0);
    S.t0spin = 0;
    await new Promise(r => setTimeout(r, Math.max(0, minSpin - waited)));
    if (my !== token) return null;

    const P = 3, v = Math.max(400, S.free.v);                      // px/с у момент переходу на гальмування
    const decel = fast ? 1900 : slow ? 6600 : 5000;
    const WINi = Math.round((S.x + v * decel / 1000 / P) / STEP);
    S.win = WINi; ensureItems(WINi + 6);
    if (slow) {                                                    // міняємо місцями з ще не показаною карткою переможця, щоб ніхто не зник зі стрічки
      const from = Math.ceil((S.x + S.w / 2) / STEP) + 1;
      for (let j = from; j < S.items.length; j++) if (S.items[j] === winner) { S.items[j] = S.items[WINi]; break; }
    }
    S.items[WINi] = winner; avatar(winner);
    // сусіди переможця — не він сам (щоб не здавалось, що «випав двічі»)
    for (const j of [WINi - 2, WINi - 1, WINi + 1, WINi + 2]) if (S.items[j] === winner && pool.length > 1) { let o; do { o = rnd(); } while (o === winner); S.items[j] = o; }
    for (let j = WINi - 6; j <= WINi + 6; j++) avatar(S.items[j]);

    // зупинка не в центрі картки, а в випадковому місці (аж до самого краю) — інтрига «чи перескочить?»
    // slow: або ледь переповзла на переможця, або ледь не проскочила його; стрілка завжди на картці, не в щілині між ніками
    const side = Math.random() < 0.5 ? -1 : 1;
    const edge = side * (slow ? 0.32 + Math.random() * 0.10 : 0.18 + Math.random() * 0.26) * CW;
    const target = WINi * STEP + edge, ms = Math.max(fast ? 900 : 2500, (target - S.x) * P * 1000 / v);
    S.free = null;
    await move(target, ms, P);
    if (my !== token) return null;
    await new Promise(r => setTimeout(r, fast ? 240 : slow ? 500 : 380));
    if (my !== token) return null;
    await move(WINi * STEP, fast ? 400 : slow ? 850 : 520, 'io');                     // доводка точно в центр
    if (my !== token) return null;

    S.won = S.lastT; lock(); burst(fast ? 110 : 140);
    return winner;
  }
  function stop() { token++; if (S) { S.anim = null; S.free = null; S.parts = []; S.won = 0; } }
  // репетиція (rehearse): те саме полотно справжнього розміру, на ньому — картки й стрілка (напівпрозору зменшену картку відеокарта вперше збирала 40 мс — це й був ривок на старті); гра потім усе одно починає з чистого
  const prep = gold => {
    const s = S && gold ? S : ensureStage(); if (!s || s.raf) return; const c = s.ctx, x = s.w / 2, y = s.h / 2; c.setTransform(s.dpr, 0, 0, s.dpr, 0, 0); c.clearRect(0, 0, s.w, s.h);
    if (!gold) { for (const [k, sc, al] of [[0, 1, 1], [1, .95, .9], [2, .85, .7]]) drawCard(c, 'Kick', x + k * STEP + .3, y, sc, al, false, 0, s.dpr); drawPointer(c, x, s.h, 0, '#53fc18', false, s.dpr); return; }
    // мить переможця: промені, золота картка із сяйвом, конфеті
    c.save(); c.translate(x, y); c.rotate(.35); c.globalAlpha = .3; for (const q of ['rgba(255,201,61,.55)', 'rgba(255,240,190,.35)']) { c.rotate(.45); c.beginPath(); c.moveTo(0, 0); c.lineTo(-40, -s.h); c.lineTo(40, -s.h); c.closePath(); c.fillStyle = q; c.fill(); } c.restore();
    drawCard(c, 'Kick', x + STEP, y, .95, .3, false, 0, s.dpr); drawCard(c, 'Kick', x, y, 1.1, 1, true, .5, s.dpr); drawPointer(c, x, s.h, 2, '#ffc93d', true, s.dpr);
    for (const al of [1, .6]) { c.save(); c.translate(x + 90, y); c.rotate(.7); c.globalAlpha = al; c.fillStyle = '#53fc18'; c.fillRect(-5, -3, 10, 4); c.restore(); }
  };
  // колода наперед (навели на СТАРТ): перші картки намальовано до кліку, по одній за кадр
  let ahead = null;
  function deal0(pool) {
    const same = a => a && a.pool.length === pool.length && a.pool.every((n, i) => n === pool[i]); if (same(ahead) || !pool.length) return [];
    const deck = shuffle(pool.slice()); ahead = { pool: pool.slice(), deck }; return deck.slice(-11).reverse().map(n => () => sprite(n, false, S ? S.dpr : Math.min(2, window.devicePixelRatio || 1)));
  }
  const reel = { spin, stop, resize, prep, deal0 };
  reels.push(reel);
  return reel;
  }
  window.addEventListener('resize', () => { const ov = document.getElementById('roulette-overlay'); if (ov && ov.classList.contains('rl2')) reels.forEach(x => x.resize()); });
  const one = makeReel('rl2-stage'), spin = opts => one.spin(opts);
  let duo = null;
  // дві доріжки одна над одною: Kick і YouTube
  function duoStage(quiet) {
    const ov = document.getElementById('roulette-overlay');
    let box = document.getElementById('rl2-duo');
    if (!box) { box = document.createElement('div'); box.id = 'rl2-duo'; ov.insertBefore(box, document.getElementById('roulette-overlay-controls')); }
    if (!duo) { box.innerHTML = ['main', 'yt'].map(k => '<div class="rl2-lane" id="rl2-' + k + '"><div class="rl2-tag"></div></div>').join(''); duo = { main: makeReel('rl2-main'), yt: makeReel('rl2-yt') }; }
    for (const k of ['main', 'yt']) box.querySelector('#rl2-' + k + ' .rl2-tag').innerHTML = KPDuo.tag(k);
    if (!quiet) { curtain(); ov.classList.add('visible', 'rl2', 'rl2duo'); }
    return duo;
  }

  // ── підміна startRoulette («Дефолт») ──
  async function startRoulette2(fast) {
    const no = 'Все участники уже выпадали. Сбросьте розыгрыш и проведите новую регистрацию.';
    if (!state.participants.length) return alert('Нет участников');
    // уже випадали й заблоковані виграти не можуть, але у стрічці є
    const sides = KPDuo.sides({ min: 1, drawn: true });
    if (!sides.length || !sides[0].elig.length) return alert(sides.length ? no : KPDuo.why(1));
    if (!ensureStageProbe()) return orig.start(fast);
    phase = 'racing';
    dockSides(KPDuo.both(), sides.length > 1);
    const hint = document.getElementById('roulette-overlay-hint'), controls = document.getElementById('roulette-overlay-controls');
    if (sides.length > 1) {   // Kick і YouTube — два барабани одночасно
      const D = duoStage();
      const res = await Promise.all(sides.map(s => {
        let info = null;
        return D[s.key].spin({ duo: true, pool: s.all, fast, slow: true, pick: async () => { info = await KPDuo.roll(() => rollInt(s.elig.length)); return s.elig[info.v]; } })
          .then(name => name && { name, side: s.key, source: info.source, proof: info.proof });
      }));
      if (res.some(x => !x)) return;   // закрили посеред прокруту
      hint.innerHTML = '🎉 Победители: <b>' + res.map(x => escapeHtml(x.name)).join('</b> и <b>') + '</b>';
      controls.style.display = 'flex';
      phase = 'done';
      KPDuo.finish(res);
      return;
    }
    const s = sides[0];
    const winner = await spin({ pool: s.all, pick: async () => s.elig[await rollInt(s.elig.length)], fast, slow: true });
    if (!winner) return;
    hint.innerHTML = '🎉 Победитель: <b>' + escapeHtml(winner) + '</b>';
    controls.style.display = 'flex';
    phase = 'done';
    addWinner(winner, { side: s.key });
  }
  // після двох барабанів у панелі — ще й рерол лише однієї сторони
  function dockSides(on, two) {
    const c = document.getElementById('roulette-overlay-controls');
    c.querySelectorAll('.duo-dock').forEach(b => b.remove());
    c.classList.toggle('duo', two);   // двоє переможців — «В блеклист» є на картці кожного
    if (on) c.firstElementChild.insertAdjacentHTML('afterend', KPDuo.rerollBtns('kp-dock-btn duo-dock'));
  }
  /* репетиція вікна: фон, рамки доріжок, тіні й підпис Chrome уперше малює 40–70 мс — саме на старті. Поки сторінка спокійно стоїть,
     показуємо справжнє вікно на кілька кадрів майже прозорим (кліки проходять крізь нього); класу visible немає, тож гра не починається */
  let undo = null;
  function curtain() { if (undo) { undo(); undo = null; } }
  function rehearse(two) {
    const ov = document.getElementById('roulette-overlay'), hint = document.getElementById('roulette-overlay-hint'), dock = document.getElementById('roulette-overlay-controls'); if (undo || !ov || !hint || !dock || ov.className || phase !== 'idle') return;
    const was = hint.innerHTML, box = ov.getAttribute('style'), dis = dock.style.display; undo = () => { hint.innerHTML = was; dock.style.display = dis; ov.inert = false; if (box === null) ov.removeAttribute('style'); else ov.setAttribute('style', box); if (!ov.classList.contains('visible')) ov.classList.remove('rl2', 'rl2duo'); };
    ov.style.cssText += ';display:flex;opacity:.01;pointer-events:none'; ov.inert = true; ov.classList.add('rl2'); ov.classList.toggle('rl2duo', two); hint.textContent = 'Крутим барабан...';
    const all = two ? Object.values(duoStage(true)) : [one]; for (const r of all) r.prep();
    let n = 0; const f = () => { if (!undo) return; n++; if (n === 3) { for (const r of all) r.prep(true); hint.innerHTML = '🎉 Победители: <b>Kick</b> и <b>YouTube</b>'; dock.style.display = 'flex'; } if (n < 7) requestAnimationFrame(f); else curtain(); }; requestAnimationFrame(f);
  }
  // чи є canvas 2D (інакше «Дефолт» — стара стрічка зі своїм addWinner)
  function ensureStageProbe() { try { return !!document.createElement('canvas').getContext('2d'); } catch (e) { return false; } }

  function hide2() {
    reels.forEach(x => x.stop());
    const ov = document.getElementById('roulette-overlay');
    if (ov) ov.classList.remove('rl2', 'rl2duo');
    return orig.hide.apply(this, arguments);
  }

  // Перший малюнок у canvas коштував 160 мс, тіні й градієнти — ще 180: відеокарта готує для них програми. Робимо це, поки сторінка
  // спокійно стоїть, крихітним невидимим полотном, по одному кроку за раз; тоді СТАРТ іде без завмирань
  const bench = () => { const cv = document.createElement('canvas'); cv.width = 236; cv.height = 280; cv.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1'; document.body.appendChild(cv); return cv; };
  let warmed = false;
  function warm() {
    if (warmed) return; warmed = true;
    try { if (document.fonts) { document.fonts.load('800 19px Manrope', 'Аa'); document.fonts.load('800 40px Unbounded', 'Аa'); } } catch (e) {}
    const cv = bench();
    const c = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1), lg = (a, b) => { const g = c.createLinearGradient(0, 0, 236, 0); g.addColorStop(0, a); g.addColorStop(.12, b); g.addColorStop(.88, b); g.addColorStop(1, a); return g; };
    const steps = [() => { c.fillStyle = '#111'; c.fillRect(0, 0, 236, 280); }, () => drawCard(c, 'Kick', 118, 140, .9, .8, false, 0, dpr), () => drawCard(c, 'Kick', 118, 140, 1, 1, true, .5, dpr),
      () => { drawPointer(c, 118, 280, 1.3, '#53fc18', false, dpr); drawPointer(c, 118, 280, 1.3, '#ffc93d', true, dpr); },
      () => { const g = c.createRadialGradient(118, 140, 10, 118, 140, 120); g.addColorStop(0, 'rgba(83,252,24,.12)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 236, 280); c.fillStyle = lg('rgba(7,7,12,1)', 'rgba(7,7,12,0)'); c.fillRect(0, 0, 236, 280); },
      () => { c.save(); c.translate(118, 140); c.rotate(.35); c.globalAlpha = .35; c.beginPath(); c.moveTo(0, 0); c.lineTo(-40, -200); c.lineTo(40, -200); c.closePath(); c.fillStyle = 'rgba(255,201,61,.55)'; c.fill(); c.fillRect(-4, -2, 8, 4); c.restore(); }, () => cv.remove(), () => rehearse(false), () => {}, () => rehearse(true)];
    const next = () => { const f = steps.shift(); if (!f) return; try { f(); } catch (e) {} setTimeout(() => requestAnimationFrame(next), 60); }; next();
  }
  // навели на СТАРТ «Дефолту» — перші картки малюємо зараз, по одній за кадр: усі разом на старті коштували 40–60 мс
  let drawing = false;
  function early() {
    if (drawing || typeof gameMode === 'undefined' || gameMode !== 'roulette' || phase !== 'idle' || !state.participants.length) return;
    try {
      const sides = KPDuo.sides({ min: 1, drawn: true }), two = sides.length > 1; if (!sides.length || two && !duo) return;
      const jobs = sides.map(s => (two ? duo[s.key] : one).deal0(s.all)), q = []; for (let i = 0; i < 11; i++) for (const j of jobs) if (j[i]) q.push(j[i]); if (!q.length) return;
      // самого sprite() мало: Chrome лише записує малюнок, а справді малює, коли картинку вперше ставлять на видиме полотно, — ставимо на крихітне
      drawing = true; const cv = bench(), c = cv.getContext('2d'), f = () => { const L = phase === 'idle' ? q.splice(0, 2) : []; if (!L.length) { drawing = false; requestAnimationFrame(() => cv.remove()); return; } for (const k of L) c.drawImage(k(), 0, 0, 236, 280); requestAnimationFrame(f); }; requestAnimationFrame(f);
    } catch (e) { drawing = false; }
  }
  const go = document.querySelector('.hero-start'); if (go) { for (const ev of ['pointerenter', 'focus']) go.addEventListener(ev, early, { passive: true }); go.addEventListener('pointerdown', () => { if (typeof gameMode !== 'undefined' && gameMode === 'roulette') ac(); }, { passive: true }); }      // звук прокидається на натиску, а не в кадрі старту
  const calm = () => (window.requestIdleCallback ? requestIdleCallback(warm, { timeout: 4000 }) : setTimeout(warm, 1500));
  if (document.readyState === 'complete') calm(); else window.addEventListener('load', calm);

  if (typeof orig.start === 'function') {
    window.startRoulette = startRoulette2;
    window.hideRouletteOverlay = hide2;
    window.rouletteSpin = spin;
  }
})();
