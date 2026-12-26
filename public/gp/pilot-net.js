/* ══════════════════════════════════════════════════════════════
   pilot-net.js — мережа й час на сторінці пілота. Без DOM і three: ті самі функції ганяють перевірки в node.

   createLink    сокет: сам перепідключається, помічає «мертве» з'єднання, на локалці вміє вдавати поганий зв'язок
   createClock   годинник сервера: медіана найшвидших відповідей на ping, далі — лише повільний дрейф, без стрибків
   createGame    заїзд на цій сторінці
     Своя машина рахується тут-таки, 60 тактів на секунду, без жодної затримки; на сервер ідуть самі натискання (6 байтів на такт).
     Сервер рахує те саме тим самим drive.js. Двічі на секунду він показує свій стан: однаковий — добре; ні (або прийшов resync) —
     беремо його, доганяємо «зараз» запам'ятованими натисканнями, а різницю на екрані ховаємо плавно.
     Чужі машини: знімок завжди з минулого (дорога туди й назад), тому кожну ведемо вперед до «зараз» уздовж траси — за її педалями,
     швидкістю й гоночною лінією; похибка прогнозу розчиняється ~150 мс, без ривків.
   Заїзд без сервера (?solo=1) — pilot-solo.js

   Такти: стан машини з номером k — на мить k/60 с від t0; керування такту k веде її з k у k + 1.
   ══════════════════════════════════════════════════════════════ */
import { dmgRead } from './drive.js';
const { min, max, abs, floor, round, hypot, sin, cos, atan2, exp, PI } = Math, PI2 = PI * 2;
const cl = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - PI2 * round(a / PI2);
export const HZ = 60, CAR = 19;                     // такти на секунду; байтів на машину в знімку [1]
const OUT_SHOW = 1.1;                                // с: стільки розбита машина ще тане на очах
const F_OFF = 8, F_FIN = 32, F_WALL = 128;
const GTOP = [0, 26, 36, 46, 56, 65.5, 75, 85.5, 101];

// ═════════════════════════════════════════════════════════════
//  СОКЕТ
// ═════════════════════════════════════════════════════════════
export function createLink({ url, hello, onJson, onBin, onUp = () => {}, lag = 0, jit = 0, spike = 0 }) {
  let ws = null, dead = false, tries = 0, timer = 0, seen = 0, born = 0, up = false; const now = () => performance.now();
  // штучна затримка (лише перевірки): черга зберігає порядок, як у TCP; spike — раз на кілька секунд усе завмирає на стільки мс
  const queue = () => { let at = 0, stall = 0, next = now() + 3000 + Math.random() * 3000; return lag || jit || spike ? f => { const t = now(); if (spike && t > next) { stall = t + spike; next = t + 4000 + Math.random() * 5000; } at = max(at, t + lag / 2 + Math.random() * jit, stall); setTimeout(f, at - t); } : f => f(); }, out = queue(), inp = queue();
  const raw = d => { if (!up) return false; out(() => { if (ws && ws.readyState === 1) try { ws.send(d); } catch (e) { /* закривається */ } }); return true; };
  function open() {
    clearTimeout(timer); if (dead || (ws && ws.readyState < 2)) return; let w; try { w = new WebSocket(url()); } catch (e) { again(); return; } ws = w; w.binaryType = 'arraybuffer'; born = now();
    w.onopen = () => { if (ws !== w) return; seen = now(); up = true; onUp(true); send(hello()); };
    w.onmessage = e => inp(() => { if (ws !== w) return; seen = now(); tries = 0; if (typeof e.data === 'string') { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && m.t === 'bye') { w.onclose = w.onmessage = w.onopen = null; try { w.close(); } catch (x) { /* ок */ } lost(m.c); return; } onJson(m); } else onBin(new DataView(e.data)); });
    w.onclose = e => { if (ws === w) lost(e.code); };
  }
  function lost(code) { ws = null; up = false; if (code === 4001) dead = true; onUp(false, code); if (!dead) again(); }
  function again() { clearTimeout(timer); timer = setTimeout(open, min(3000, 200 * 1.8 ** tries++) * (0.8 + Math.random() * 0.4)); }
  function drop() { const w = ws; if (!w) return; w.onclose = w.onmessage = w.onopen = null; try { w.close(); } catch (e) { /* ок */ } lost(0); }
  // раз на секунду: сервер відповідає на кожен ping, тож тиша понад 4,5 с — це мертве з'єднання (телефон перейшов з Wi-Fi на мобільну мережу)
  const check = (lim = 4500) => { if (!ws) return; if (up ? now() - seen > lim : now() - born > 7000) drop(); };
  const send = o => raw(JSON.stringify(o)), wake = () => { tries = 0; if (!ws) open(); else check(2500); };
  return { open, send, bin: raw, check, wake, close() { dead = true; clearTimeout(timer); if (ws) try { ws.close(); } catch (e) { /* ок */ } }, get up() { return up; }, get dead() { return dead; }, drop,
    get quiet() { return up ? now() - seen : 1e9; },                    // мс, відколи сервер мовчить
    revive() { dead = false; tries = 0; open(); } };                     // «Играть здесь»: забираємо гру назад з іншої вкладки
}

// ═════════════════════════════════════════════════════════════
//  ГОДИННИК СЕРВЕРА
// ═════════════════════════════════════════════════════════════
export function createClock(now = () => performance.now()) {
  const Q = []; let off = 0, goal = 0, ok = false, at = 0, rtt = 0, calm = false, jumps = 0;
  const mid = a => { a.sort((p, q) => p - q); const m = a.length >> 1; return a.length & 1 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const pull = t => { const dt = cl(t - at, 0, 1000); if (t > at) at = t; const m = dt * 0.004; off += cl(goal - off, -m, m); };   // повзе не швидше за 4 мс на секунду: на оці це 0,4 % швидкості
  return {
    // c — наш час відправлення, s — час сервера. Найшвидші відповіді найточніші: черги немає ні туди, ні назад
    pong(c, s) { const t = now(), r = t - c; if (!(r >= 0 && r < 9000)) return; Q.push({ r, o: s + r / 2 - t }); if (Q.length > 20) Q.shift(); rtt = mid(Q.slice(-5).map(q => q.r)); pull(t);
      goal = mid(Q.slice().sort((p, q) => p.r - q.r).slice(0, max(1, Math.ceil(Q.length * 0.4))).map(q => q.o)); if (!ok || !calm || abs(goal - off) > 90) { if (ok && calm) jumps++; off = goal; at = t; } ok = true; },
    get(t = now()) { pull(t); return t + off; },
    calm(b) { calm = b; },                         // їдемо — жодних стрибків; стоїмо — одразу точний час
    reset() { Q.length = 0; ok = false; }, get ok() { return ok; }, get rtt() { return rtt; }, get err() { return goal - off; }, get jumps() { return jumps; }, get n() { return Q.length; } };
}

// ═════════════════════════════════════════════════════════════
//  МІСЦЕ НА ТРАСІ ⇄ СВІТ
// ═════════════════════════════════════════════════════════════
export function createRoad(T) {
  const { N, L, ds, x: X, z: Z, tx, tz, nx, nz, psi, kap } = T, R = { s: 0, d: 0, j: 0 }, o1 = {};
  // кубічна крива між метровими вузлами: на 300 км/год злам у вузлі вже видно
  const at = (S, d, o) => { const f = (S - L * floor(S / L)) / ds; let j = f | 0; if (j >= N) j = N - 1; const k = j + 1 === N ? 0 : j + 1, u = f - j, u2 = u * u, u3 = u2 * u, w1 = 3 * u2 - 2 * u3, w0 = 1 - w1, e0 = (u3 - 2 * u2 + u) * ds, e1 = (u3 - u2) * ds, p = psi[j] + wrap(psi[k] - psi[j]) * u; o.psi = p; o.kap = kap[j] + (kap[k] - kap[j]) * u; o.j = j; o.x = w0 * X[j] + w1 * X[k] + e0 * tx[j] + e1 * tx[k] + cos(p) * d; o.z = w0 * Z[j] + w1 * Z[k] + e0 * tz[j] + e1 * tz[k] - sin(p) * d; return o; };
  // найближче місце до (x, z): від підказки j — кроками, без неї — перебором; далі дві поправки до часток міліметра
  const proj = (x, z, j = -1) => {
    if (j < 0) { let b = 1e18; for (let i = 0; i < N; i += 2) { const q = (x - X[i]) ** 2 + (z - Z[i]) ** 2; if (q < b) { b = q; j = i; } } }
    let u = 0, d = 0; for (let k = 0; k < 160; k++) { const a = x - X[j], b = z - Z[j]; d = a * nx[j] + b * nz[j]; u = (a * tx[j] + b * tz[j]) / max(0.25, 1 - kap[j] * d); if (u > 0.5 * ds) j = j + 1 === N ? 0 : j + 1; else if (u < -0.5 * ds) j = j ? j - 1 : N - 1; else break; }
    let s = j * ds + cl(u, -ds, ds); for (let k = 0; k < 2; k++) { at(s, 0, o1); const a = x - o1.x, b = z - o1.z, c = cos(o1.psi), q = sin(o1.psi); d = a * c - b * q; s += cl((a * q + b * c) / max(0.25, 1 - o1.kap * d), -1, 1); }
    R.s = s - L * floor(s / L); R.d = d; R.j = j; return R; };
  return { at, proj, idx: s => { const i = floor((s - L * floor(s / L)) / ds); return i >= N ? N - 1 : i; } };
}

// ═════════════════════════════════════════════════════════════
//  ЗАЇЗД
//  Кермо в нас лише після resync (з нього сторінка починає вести машину) і доки не прийшов auto: далі її веде сервер, а ми малюємо, як чужу.
// ═════════════════════════════════════════════════════════════
const HN = 512, HM = HN - 1, LATE = 120;            // пам'ять натискань, тактів (8,5 с); відстали більше ніж на LATE — самі не доганяємо, чекаємо resync
export const CFG = { TAU: 0.065, VTAU: 0.065, WD: 0.96, RR: 0.8, RD: 0.94, LN: 1, AF: 0.965 };   // розчинення похибки (чужі, своя), с; бічний рух: згасання, частка від обертання, її згасання; вага гоночної лінії; згасання «зайвого» прискорення
const NUM = ['x', 'z', 'S', 'd', 'v', 'steer', 'thr', 'brk', 'rpm', 'a', 'k'], NF = NUM.length;
const mkPose = () => ({ x: 0, z: 0, yaw: 0, S: 0, d: 0, v: 0, steer: 0, thr: 0, brk: 0, rpm: 0, a: 0, k: 0, gear: 1, flg: 0, lap: 1, dF: 0, dS: 0, pull: 1, dead: false, fade: 1 });
const copy = (a, b) => { for (let i = 0; i < NF; i++) a[NUM[i]] = b[NUM[i]]; a.yaw = b.yaw; a.gear = b.gear; a.flg = b.flg; a.lap = b.lap; a.dF = b.dF; a.dS = b.dS; a.pull = b.pull; a.dead = b.dead; return a; };

export function createGame(T, D, { send = () => true, sync = () => {} } = {}) {
  const SZ = D.SZ, IN = D.IN || 6, L = T.L, N = T.N, road = createRoad(T), HS = new Float64Array(HN * SZ), HI = new Uint8Array(HN * IN), HT = new Int32Array(HN).fill(-1), q = {}, inp = {}, tmp = new Float64Array(SZ), o1 = {}, p1 = mkPose(), p2 = mkPose();
  const st = { cmp: 0, bad: 0, fix: 0, fixMax: 0, resync: 0, lost: 0, hop: 0, ticks: 0, snaps: 0, late: 0, sent: 0, drift: 0, auto: 0 };
  let A = mkPose(), B = mkPose(), sent = 0, askT = -1e9, clk = 0, l0 = 0; const VE = { x: 0, z: 0, y: 0 };

  // лінія й межа швидкості — для прогнозу чужих; LS, LC — нахил і кривина лінії відносно дороги, LA — найменша швидкість, до якої тут гальмують
  const LD = D.line.d, LV = D.line.v, LS = new Float32Array(N), LC = new Float32Array(N), LA = Float32Array.from(LV);
  for (let i = 0; i < N; i++) { const a = LD[(i + N - 1) % N], b = LD[(i + 1) % N]; LS[i] = (b - a) / (2 * T.ds); LC[i] = (b - 2 * LD[i] + a) / (T.ds * T.ds); }
  for (let p = 0; p < 2; p++) for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; LA[i] = LV[i] <= LV[j] ? LV[i] : LA[j]; }

  // ── початок і кінець заїзду ──
  function begin(m) {
    const s = g.ses; if (s && s.id === m.id && s.kind === m.kind && s.t0 === m.t0 && g.you === m.you && s.cast.length === m.cast.length) { g.ses = m; return false; }   // те саме після перепідключення — їдемо далі
    g.ses = m; g.you = m.you; g.n = m.cast.length; g.res = null; g.over = false; g.fins = []; g.outs = []; g.best = m.cast.map((_, i) => (m.best && m.best[i]) || 0); g.last = g.mine = 0; g.cut = true; g.K = 0; g.F = -1; g.al = g.H = 0; g.own = false; g.why = 'wait'; HT.fill(-1); sent = 0; l0 = 0; VE.x = VE.z = VE.y = 0;
    g.car = m.you >= 0 ? D.spawn(m.you, { go: m.tGo | 0, laps: m.kind === 'race' ? m.laps | 0 : 0 }) : null; g.cars = m.cast.map((_, i) => mkOther(i, m)); marks(m); return true;
  }
  function end() { g.ses = null; g.car = null; g.cars = []; g.you = -1; g.n = 0; g.res = null; g.own = false; }

  // ── своя машина ──
  function fromCar(P) { const c = g.car; for (let i = 0; i < NF; i++) P[NUM[i]] = c[NUM[i]]; P.yaw = c.yaw; P.gear = c.gear; P.flg = c.flg; P.lap = c.lap; P.dF = c.dF; P.dS = c.dS; P.pull = c.pull; P.dead = c.dead > 0; }
  const AUTO = { raw: { steer: 0, thr: 1, brk: 0, reset: 0 }, opt: { steer: 1, brake: true, thr: true } };   // пропущені такти: допомога веде дорогою сама
  // один такт. again — переграємо минуле: керування беремо запам'ятоване, а де його немає — допомога
  function own(ctl, again) {
    const c = g.car, k = c.tick, h = k & HM, o = h * IN, S0 = c.S, x0 = c.cross; D.save(c, HS, h * SZ);
    if (!(again && HT[h] === k)) { const u = again || !ctl ? AUTO : ctl; inp.tow = inp.push = inp.hold = inp.reset = inp.ers = 0; D.assist(c, u.raw, u.opt, inp); u.raw.reset = 0; if (k >= g.ses.tGo) D.env(c, around(c), inp); D.pack(inp, HI, o); HT[h] = k; }
    D.unpack(HI, o, q); D.step(c, q);
    if (S0 < 0 && c.S >= 0 && !l0) l0 = k + S0 / (S0 - c.S);                                                   // перший перетин лінії: у практиці звідси міряємо перше коло
    if (c.cross !== x0) { g.last = (g.ses.kind === 'race' || floor(c.top / L) > 1 || !l0 ? c.lapT : c.cross - l0) / HZ; if (!g.mine || g.last < g.mine) g.mine = g.last; }
  }
  function stepOwn(ctl) {
    const t = A; A = B; B = t; own(ctl, false); fromCar(B); st.ticks++;
    if (hypot(B.x - A.x, B.z - A.z) > abs(A.v) / 30 + 1.2) { copy(A, B); VE.x = VE.z = VE.y = 0; g.cut = true; st.hop++; }   // повернули на дорогу — між тактами не ведемо
    if (g.car.fin > 0) letGo('fin'); else if (g.car.out > 0) letGo('out');
                                                                           // фініш: далі машину котить автопілот сервера
  }
  // хто поруч — там, де їх намальовано
  function around(c) { const R = g.near; R.length = 0; for (const o of g.cars) if (o.on && !o.me && !o.out) { const b = o.B, m = b.S - c.S - L * round((b.S - c.S) / L); if (m < 70 && m > -70) { const e = o.nb; e.S = c.S + m; e.d = b.d; e.v = b.v; R.push(e); } } return R; }

  const ask = () => { if (clk - askT > 1000 || clk < askT) { askT = clk; sync(); } };
  // стан від сервера: стати в нього й догнати «зараз» тими самими натисканнями
  function adopt(S9, hard) {
    const c = g.car, tick = S9[0] | 0, to = g.K, seen = at(g.you, p1); D.load(c, S9, 0); if (hard) sent = tick;
    if (to - tick > LATE) { g.own = false; g.why = 'sleep'; ask(); return 0; } g.own = true; g.why = ''; fromCar(B); copy(A, B); while (c.tick < to && !(c.fin > 0) && !(c.out > 0)) { copy(A, B); own(null, true); fromCar(B); }
    // видима різниця лишається на екрані й тане
    VE.x = VE.z = VE.y = 0; const w = at(g.you, p2), e = seen ? hypot(p1.x - w.x, p1.z - w.z) : 1e9; if (e > 9) g.cut = true; else { VE.x = p1.x - w.x; VE.z = p1.z - w.z; VE.y = wrap(p1.yaw - w.yaw); st.fixMax = max(st.fixMax, e); } if (c.fin > 0) letGo('fin'); else if (c.out > 0) letGo('out'); return e;
  }
  // віддаємо кермо: далі ця машина малюється, як чужа, — з того місця, де її видно
  function letGo(why) {
    const o = g.cars[g.you], c = g.car; if (g.own && o && c) { const { x, z, y } = VE; flush(); g.own = false; o.on = false; take(o, c.tick, c.x, c.z, c.yaw, c.vx, c.vz, c.r, c.steer / 0.36, c.thr, c.brk, c.flg, c.lap, c.S); o.dF = c.dF; o.dS = c.dS; o.pull = c.pull; o.dead = c.dead > 0; copy(o.A, A); copy(o.B, B); for (const Q of [o.A, o.B]) { Q.x += x; Q.z += z; Q.yaw += y; } }
    g.own = false; g.why = why; VE.x = VE.z = VE.y = 0;
  }
  // двічі на секунду сервер показує свій стан: звіряємо з тим, що самі нарахували на той самий такт
  const KY = D.FLD.indexOf('yaw'), KI = ['x', 'z', 'vx', 'vz', 'r', 'yaw'].map(f => D.FLD.indexOf(f));
  function compare(tick, S9) {
    const c = g.car; if (!c || !g.ses || !g.own) return;
    const h = tick & HM; let ref = tmp, o = 0; if (c.tick === tick) D.save(c, tmp, 0); else if (HT[h] === tick && c.tick > tick) { ref = HS; o = h * SZ; } else { st.late++; return; }
    let m = 0; for (const k of KI) { const e = abs(k === KY ? wrap(ref[o + k] - S9[k]) : ref[o + k] - S9[k]); if (!(e <= m)) m = e; } st.cmp++; st.drift = max(st.drift, m); if (m < 0.004) return; st.bad++; st.fix = adopt(S9, false);
  }

  // ── чужі машини: P — прогноз на такт p, e… — похибка, що тане; A і B — намальоване на такти K − 1 і K ──
  function mkOther(i, m) {
    const p = T.grid(i), P = { S: p.s - L, d: p.d, v: 0, w: 0, vs: 0, th: 0, be: 0, a: 0, f: 0, ln: 0, rr: 0, yr: 0, u: 0, wd: 0, wild: false };
    const o = { i, me: i === m.you, on: m.kind === 'race', k: -1, p: 0, j: -1, v: 0, a: 0, a0: 0, q: 0.95, st: 0, thr: 0, brk: 1, flg: 0, lap: 1, dF: 0, dS: 0, pull: 1, dead: false, out: 0, P, A: mkPose(), B: mkPose(), nb: { i, S: 0, d: 0, v: 0 }, eS: 0, eS1: 0, ed: 0, ed1: 0, ey: 0, ey1: 0 }; place(o, o.B); copy(o.A, o.B); return o;
  }
  // прогноз на такт уперед (o.p — такт, з якого йдемо): педалі, межа швидкості попереду, кермо, гоночна лінія
  const { aBrk, aTrc, power, drag } = D;
  function adv(P, o) {
    const k = o.p++; if (k < g.ses.tGo || o.k < 0) { P.v = P.vs = P.w = P.a = P.u = P.wd = 0; return; }
    const f = (P.S - L * floor(P.S / L)) / T.ds; let j = f | 0; if (j >= N) j = N - 1; const j1 = j + 1 === N ? 0 : j + 1, u = f - j, kp = T.kap[j] + (T.kap[j1] - T.kap[j]) * u, v = P.v, qk = max(0.3, 1 - kp * P.d); let dS, w;
    if (o.dead) { P.v = max(0, P.v - (6 + 0.02 * P.v * P.v * 0.1) / HZ); P.a = -6; P.w *= 0.96; P.th *= 0.96; P.yr *= 0.95; P.be += P.yr / HZ * 0.6; dS = P.v / qk / HZ; w = P.w; }   // розбита: котиться й стає
    else if (P.wild) { P.a = 0; P.vs *= 0.985; P.w *= 0.97; P.v = hypot(P.vs, P.w); dS = P.vs / qk / HZ; w = P.w; P.be += (P.yr - kp * dS * HZ) / HZ; P.yr *= 0.97; }   // крутиться чи летить боком — котиться за інерцією
    else {
      let a; if (o.flg & (F_OFF | F_WALL)) a = o.a * P.f;
      else {
        const lim = (LV[j] + (LV[j1] - LV[j]) * u) * o.q, dr = drag(v), up = min(power(v), aTrc(v));
        if (o.brk > 0.07) { const lo = LA[j] * o.q; a = v > lo ? max(-o.brk * aBrk(v) - dr, (lo - v) * 30) : -dr * 0.5; } else if (v > lim) a = max(-aBrk(v) - dr, (lim - v) * 25); else a = min(o.thr > 0.05 ? o.thr * up - dr : -dr, (lim - v) * 25);
        a += o.a0 * P.f;                                                                                          // чого модель не знає (буксир, занос) — з останніх знімків
      }
      P.a = a; P.v = max(0, v + a / HZ); dS = P.v * cos(P.th) / qk / HZ; P.w = (P.w + P.v * P.rr * CFG.RR / HZ) * CFG.WD; P.rr *= CFG.RD; w = P.w + (LS[j] + (LS[j1] - LS[j]) * u) * P.ln * dS * HZ; P.th = atan2(w, max(2, dS * HZ * qk)); P.be *= 0.985;   // сама лінія веде по повороту, відхилення від неї тане
    }
    P.f *= CFG.AF; P.S += dS; P.d = cl(P.d + w / HZ, 0.9 - T.faceR[j], T.faceL[j] - 0.9); P.u = dS * HZ; P.wd = w;
  }
  function place(o, Q) {   // прогноз + похибка → поза на екрані
    const P = o.P, v = P.v; Q.S = P.S + o.eS; Q.d = P.d + o.ed; road.at(Q.S, Q.d, o1); Q.x = o1.x; Q.z = o1.z; Q.v = v; Q.yaw = o1.psi + P.th + P.be + o.ey; Q.a = P.a; const r = P.wild ? 0 : o1.kap * v + P.rr; Q.k = v * r;
    Q.steer = v > 6 && !P.wild ? cl(atan2(3.4 * r, v) - P.be * 0.6 + o.st * 0.02, -0.36, 0.36) : o.st * 0.3; Q.thr = o.thr; Q.brk = o.brk; Q.flg = o.flg; Q.lap = o.lap; Q.dF = o.dF; Q.dS = o.dS; Q.pull = o.pull; Q.dead = o.dead; let G = 1; while (G < 8 && v > GTOP[G] * 0.955) G++; Q.gear = G; Q.rpm = v < 3 ? o.thr * 0.65 : cl((v / GTOP[G] * 12500 - 4000) / 8500, 0, 1);
  }
  let wE = 0, EE = 0; const damp = (o, e, e1) => { const c = o[e1] + wE * o[e]; o[e] = (o[e] + c / HZ) * EE; o[e1] = (o[e1] - wE * c / HZ) * EE; }, calm = o => { o.eS = o.eS1 = o.ed = o.ed1 = o.ey = o.ey1 = 0; };
  function stepOther(o, to) { const t = o.A; o.A = o.B; o.B = t; while (o.p < to) adv(o.P, o); wE = 1 / CFG.TAU; EE = exp(-wE / HZ); damp(o, 'eS', 'eS1'); damp(o, 'ed', 'ed1'); damp(o, 'ey', 'ey1'); place(o, o.B); }

  const goOut = i => { const o = g.cars[i]; if (o && !o.out) { o.out = g.t || 1e-3; if (o.me && g.own) letGo('out'); else if (o.me) g.why = 'out'; } if (!g.outs.includes(i)) g.outs.push(i); };
  // машина o на такт k була ось така → новий прогноз на «зараз»; намальоване лишається на місці, різниця йде в похибку
  function take(o, k, x, z, yaw, vx, vz, r, steer, thr, brk, fl, lap, Sx) {
    const P = o.P, was = o.on && o.k >= 0, dk = k - o.k, v = hypot(vx, vz), m = road.proj(x, z, was ? o.j : -1), s = m.s, d = m.d; o.j = m.j; road.at(s, 0, o1); const psi = o1.psi, kp = o1.kap, qk = max(0.3, 1 - kp * d), cs = cos(psi), sn = sin(psi), vs = vx * sn + vz * cs, vd = vx * cs - vz * sn, bd = wrap(yaw - psi), wild = v > 3 && (vs < 0.6 * v || abs(wrap(bd - atan2(vd, vs))) > 0.7), fw = !wild && v > 3;
    // номер кола: найближчий до того, де машину вже бачимо; уперше — за полем lap і решіткою
    let S; if (Sx !== undefined) S = Sx; else if (was) S = s + L * round((P.S - s) / L); else { S = (max(1, lap) - 1) * L + s; if (lap <= 1 && s > L * 0.5 && (k - g.ses.tGo) / HZ * 90 < s) S -= L; if (fl & F_FIN && s < L * 0.6) S += L; }
    // виміряне прискорення і «характер»: на скільки швидше чи повільніше за розрахункову межу їде ця людина
    if (was && dk > 0 && dk < 24) o.a = o.a * 0.4 + (v - o.v) * HZ / dk * 0.6; else o.a = 0; o.k = o.p = k; o.v = v; o.st = steer; o.thr = thr; o.brk = brk; o.flg = fl; o.lap = lap; const j = road.idx(s), good = fw && !(fl & (F_OFF | F_WALL));
    o.a0 = was && good && dk < 24 && brk < 0.07 && thr > 0.6 ? cl(o.a - (thr * min(power(v), aTrc(v)) - drag(v)), -9, 9) * 0.5 : 0; if (good) { const rt = v / LV[j]; if (rt > o.q) o.q = min(1.12, o.q + (rt - o.q) * 0.5); else if (brk > 0.1) o.q = max(0.8, o.q + (rt - o.q) * 0.12); }
    const S0 = P.S + o.eS, d0 = P.d + o.ed, u0 = P.u + o.eS1, w0 = P.wd + o.ed1, y0 = o.B.yaw, uS = vs / qk; P.S = S; P.d = d; P.v = v; P.vs = vs; P.f = 1; P.a = 0; P.wild = wild; P.th = fw ? atan2(vd, vs) : 0; P.be = wrap(bd - P.th); P.yr = r; P.ln = fw ? CFG.LN * cl(1.25 - abs(d - LD[j]) * 0.12, 0.35, 1) : 0; P.w = vd - LS[j] * uS * P.ln; P.rr = fw ? r - (kp + LC[j] * P.ln) * uS : 0; P.u = uS; P.wd = vd;
    for (let t = 0; o.p < g.K && t < 150; t++) adv(P, o); if (o.p < g.K) o.p = g.K;
    const eS = S0 - P.S, ed = d0 - P.d; if (!was || abs(eS) > 14 + v * 0.25 || abs(ed) > 9) { calm(o); o.on = true; place(o, o.B); copy(o.A, o.B); }
    else { o.eS = eS; o.ed = ed; o.eS1 = cl(u0 - P.u, -30, 30); o.ed1 = cl(w0 - P.wd, -9, 9); road.at(P.S + eS, P.d + ed, o1); o.ey = wrap(y0 - (o1.psi + P.th + P.be)); }
  }
  function snap(dv) {
    const H = dv.getUint32(1, true), n = dv.getUint8(5); if (!g.ses) return; st.snaps++; g.H = H;
    for (let c = 0, p = 6; c < n && p + CAR <= dv.byteLength; c++, p += CAR) {
      const o = g.cars[dv.getUint8(p)], k = H - dv.getUint8(p + 1), tb = dv.getUint8(p + 15); if (!o || (o.me && g.own) || o.k >= k) continue;
      take(o, k, dv.getInt16(p + 2, true) / 50, dv.getInt16(p + 4, true) / 50, dv.getUint16(p + 6, true) * PI2 / 65536, dv.getInt16(p + 8, true) / 300, dv.getInt16(p + 10, true) / 300, dv.getInt16(p + 12, true) / 8000, dv.getInt8(p + 14) / 127, (tb >> 4) / 15, (tb & 15) / 15, dv.getUint8(p + 16), dv.getUint8(p + 17) & 127); dmgRead(dv.getUint8(p + 18), o); if (dv.getUint8(p + 17) & 128) goOut(o.i);
    }
    for (const o of g.cars) if (o.on && o.k >= 0 && H - o.k > 120 && !(o.me && (g.own || g.why === 'sleep'))) { o.on = false; o.k = -1; }   // про неї давно не чути, а про інших чути — її на трасі більше немає
  }

  // ── повідомлення ──
  const S9 = new Float64Array(SZ);
  function json(m) {
    switch (m.t) {
      case 'session': return begin(m);
      case 'resync': if (!g.ses || !g.car || !m.st || g.over) return; for (let i = 0; i < SZ; i++) S9[i] = +m.st[i] || 0; S9[0] = m.tick; st.resync++; adopt(S9, true); return;
      case 'auto': if (!g.ses || !m.on) return; st.auto++; if (m.why === 'over') g.over = true; if (m.why === 'out') goOut(g.you); else if (m.why !== 'lost') letGo(m.why || 'fin'); else if (!g.own) ask(); return;   // 'lost' — сервер нас не чув; щойно дійдуть натискання, поверне кермо сам
      case 'ev': for (const e of m.e || []) { if (e.type === 'finish' && e.a >= 0 && !g.fins.includes(e.a)) g.fins.push(e.a); else if (e.type === 'laptime' && e.a >= 0 && (!g.best[e.a] || e.time < g.best[e.a])) g.best[e.a] = e.time; else if (e.type === 'out') goOut(e.a); } return;
      case 'result': g.res = m; g.over = true; return;
      default:
    }
  }
  function bin(dv) { const t = dv.getUint8(0); if (t === 1) snap(dv); else if (t === 4 && dv.byteLength >= 5 + SZ * 8) { for (let i = 0; i < SZ; i++) S9[i] = dv.getFloat64(5 + i * 8, true); compare(dv.getUint32(1, true), S9); } }

  // ── кадр: ms — час сервера, ctl — що натиснуто: { raw, opt } ──
  function frame(ms, ctl, dt = 1 / 60) {
    if (!g.ses) return false; const F = (ms - g.ses.t0) * HZ / 1000, to = max(0, floor(F) + 1), c = g.car; g.F = F; g.t = F / HZ; clk = ms;
    if (to - g.K > 150 || g.K - to > 30) {   // вкладка спала: чужі — одразу на свої місця, свою чекаємо з resync
      g.K = to; g.cut = true; for (const o of g.cars) if (o.on && o.k >= 0) { if (to - o.p > 150) { if (!o.me) { o.on = false; o.k = -1; } } else { calm(o); while (o.p < to) adv(o.P, o); place(o, o.B); copy(o.A, o.B); } }
    }
    if (c && g.own && (to - c.tick > LATE || c.tick - to > 30)) { letGo('sleep'); st.lost++; } if (c && !g.own && g.why === 'sleep') ask();
    while (g.K < to) { if (c && g.own) while (g.own && c.tick <= g.K) stepOwn(ctl); g.K++; for (const o of g.cars) if (o.on && !(o.me && g.own)) stepOther(o, g.K); }
    g.al = cl(F - (g.K - 1), 0, 1); const z = exp(-dt / CFG.VTAU); VE.x *= z; VE.z *= z; VE.y *= z; if (c && c.tick - sent >= 3) flush(); if (F >= 0) mark(); return true;
  }
  // керування — пачкою, ~20 разів на секунду: [2][u32 перший такт][u8 n] n × IN. Немає зв'язку — лишається в пам'яті й піде після нього
  function flush() {
    const c = g.car; if (!c || !g.own) return; if (c.tick - sent > HN - 8) sent = c.tick - HN + 8;
    while (sent < c.tick) { const n = min(120, c.tick - sent), b = new Uint8Array(6 + n * IN); b[0] = 2; new DataView(b.buffer).setUint32(1, sent, true); b[5] = n; for (let i = 0; i < n; i++) { const o = ((sent + i) & HM) * IN; for (let k = 0; k < IN; k++) b[6 + i * IN + k] = HI[o + k]; } if (send(b) === false) return; st.sent += b.length; sent += n; }
  }
  // поза машини i на мить кадру; null — її не видно
  function at(i, o = {}) {
    const w = g.cars[i]; if (!w) return null; const me = w.me && g.own; if (!me && !w.on) return null; const a = me ? A : w.A, b = me ? B : w.B, u = g.al; for (let k = 0; k < NF; k++) { const f = NUM[k]; o[f] = a[f] + (b[f] - a[f]) * u; } o.yaw = a.yaw + wrap(b.yaw - a.yaw) * u; o.gear = b.gear; o.flg = b.flg; o.lap = b.lap; o.dF = b.dF; o.dS = b.dS; o.pull = b.pull; o.dead = b.dead; o.fade = 1; if (w.out && !me) { o.fade = 1 - (g.t - w.out) / OUT_SHOW; if (o.fade <= 0) return null; } if (me) { o.x += VE.x; o.z += VE.z; o.yaw += VE.y; } return o;
  }
  // час кола, що триває, с (NaN — ще не почалось)
  const lapNow = () => { const c = g.car; if (!c || !(g.own || g.why === 'fin')) return NaN; if (c.fin > 0) return g.last; return max(0, (g.F - (c.lap > 1 || g.ses.kind === 'race' ? c.cross : l0 || NaN)) / HZ); };

  // ═══ МІСЦЯ Й ВІДСТАВАННЯ: коли хто проїхав кожні 10 м ═══
  const MS = 10, M0 = 20; let MK = [], MI = [], mT = -1, order = [], keyS = new Float64Array(0);
  function marks(m) { const len = M0 + Math.ceil((m.kind === 'race' ? m.laps + 0.5 : 1) * L / MS) + 8; MK = m.cast.map(() => new Float32Array(len).fill(NaN)); MI = m.cast.map(() => -1); order = m.cast.map((_, i) => i); keyS = new Float64Array(m.cast.length); mT = -1; }
  const Bof = i => { const w = g.cars[i]; return w.me && g.own ? B : w.B; };
  function mark() {   // раз на такт досить: мить перетину відмітки — лінійно за швидкістю
    if (g.K === mT || g.ses.kind !== 'race') return; mT = g.K; const t = g.K / HZ;
    for (let i = 0; i < g.n; i++) { const w = g.cars[i]; if (!w.on && !(w.me && g.own)) continue; const b = Bof(i), a = MK[i], x = b.S / MS + M0, m = min(a.length - 1, floor(x)); if (m > MI[i]) { for (let j = max(0, MI[i] + 1, m - 30); j <= m; j++) a[j] = t - (x - j) * MS / max(1, b.v); MI[i] = m; } }
  }
  const when = (i, S) => { const a = MK[i], x = S / MS + M0, j = floor(x); return j < 0 || j + 1 >= a.length ? NaN : a[j] + (a[j + 1] - a[j]) * (x - j); };
  // на скільки секунд машина j попереду машини i
  const gap = (i, j) => { const b = Bof(i), S = b.S, dS = Bof(j).S - S, w = when(j, S); return dS > 1.5 && w === w && S > 40 ? max(0, g.K / HZ - w) : max(0, dS) / max(14, b.v); };
  // гонка: хто фінішував — за порядком фінішу, решта — за дистанцією; практика — за найкращим колом
  function places() {
    const race = g.ses.kind === 'race'; for (let i = 0; i < g.n; i++) { const f = g.fins.indexOf(i); keyS[i] = race ? (f >= 0 ? 1e9 - f : g.outs.includes(i) ? Bof(i).S - 1e7 : Bof(i).S) : g.best[i] ? 1e6 - g.best[i] : -i; }
    for (let p = 1; p < g.n; p++) { const i = order[p]; let k = p - 1; while (k >= 0 && keyS[order[k]] < keyS[i]) { order[k + 1] = order[k]; k--; } order[k + 1] = i; } return order;
  }

  const g = { T, D, road, st, ses: null, you: -1, n: 0, K: 0, F: 0, al: 0, t: 0, H: 0, car: null, cars: [], own: false, why: '', over: false, cut: false, res: null, fins: [], outs: [], best: [], last: 0, mine: 0, near: [], begin, end, json, bin, frame, at, places, gap, lapNow }; return g;
}
